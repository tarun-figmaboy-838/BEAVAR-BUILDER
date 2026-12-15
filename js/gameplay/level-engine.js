import { LEVELS, LEVEL_COUNT, OPTION_GROUPS } from '../data/levels.js';
import { TRIANGLES, frameAnswers } from '../data/triangles.js';
import { COPY } from '../data/copy.js';
import { CRANE_LAYOUT, PLATFORM_LAYOUT, WATER_LINE_Y } from '../data/layout.js';
import { BRIDGE_GEOMETRY } from '../data/bridge-geometry.js';
import { CRANE_STATES } from './crane-controller.js';
import { BRIDGE_DEPTH } from './placement-controller.js';
import { depthScale, frontToScreen, screenToFront } from './depth-projection.js';
import { createSequenceScope, wait, isAbortError, prefersReducedMotion } from '../core/motion.js';
import { debugLog } from '../core/debug-overlay.js';

const INVITE_AFTER_MS = 3500;
const HINT_AFTER_MS = 5000;          // a step's hint appears once the learner has stayed on that step this long
const CLAW_HALF_WIDTH = 26;          // the open jaws reach this far either side of the cable
/** The close-up on the bridge once a frame is on the hook (the yard view before it is the wide shot): placed so
 *  that the raised hook, the frame, the spot and (after the drop) the whole grown frame stay clear of the task
 *  strip, which is fixed at the top of the screen. */
const LOAD_SHOT = Object.freeze({ y: 465, scale: 1.45 });
/** The fit: every frame being fastened in view. One frame: the same shot it was dropped in; several: the camera pulls back. */
const FIT_SHOT = Object.freeze({ y: LOAD_SHOT.y, maxScale: LOAD_SHOT.scale, room: 520 });

/**
 * One engine runs all six tasks from data:
 *   question → LEFT / RIGHT over a frame, DOWN toward its top corner → PICK (the claw closes on it and lifts)
 *   → the yard clears away, the camera frames the bridge and the crane swings the load out over the deck
 *   → LEFT / RIGHT over the glowing spot, DOWN until the frame stands on the deck → DROP
 *   → the right frame: it comes up to its panel's size where it stands, then the crew fasten it (and every other
 *     frame of that triangle), and the stage is built;
 *     a wrong frame: it alone goes into the canal, the reason is given, and the same task is asked again.
 *     Nothing that has been built is ever taken down.
 *
 * Two predicates decide everything the player can do (placement-controller.js): `pickState` lights a frame and
 * enables PICK together; `placeState` turns the spot and DROP green together. DROP works the whole time a frame
 * hangs over the bridge: pressed away from the spot, the frame drops onto the deck where it is, then floats back up
 * to the hook so the player can try again (the user's rule: the crane never carries it to the spot by itself).
 * A wrong frame never undoes the bridge: the same task is asked again.
 */
export function createLevelEngine({ gameState, crane, claw, triangles, bridge, placement, feedback, camera, input, audio, voice, builder, crew, fx = null, ghost = null, onComplete }) {
  const scope = createSequenceScope();
  let currentLevelIndex = 0;
  let nextStart = 0;                 // the task the next begin() opens on (a saved game, or ?dev=1)
  let currentGroup = null;
  let busy = false;
  let active = false;
  let inviteTimer = 0;
  let hintTimer = 0;
  let phase = null;                       // the step the learner is on (a key of COPY.hints), or null
  let homeTrip = Promise.resolve();       // the empty hook's flight back to the yard after a placement
  let placeReady = false;                 // the carried frame can be set down on the spot (spot and DROP are green)
  let followingLoad = false;              // the camera is framing the load on its way to the spot

  const currentLevel = () => LEVELS[currentLevelIndex];
  const inputLocked = () => gameState.get().isInputLocked;
  const reduced = () => prefersReducedMotion();

  /* ---- Camera shots (the world layer moves; the page never scrolls) ---- */
  const cameraShots = {
    /** PICK: a very small lean toward the frame being grabbed. */
    focusTrianglePlatform(grab) {
      return camera.focus({ x: grab.x, y: grab.y + 120, scale: 1.1, pull: 0.3, duration: 620, signal: scope.signal });
    },
    /**
     * After the pick the bridge, far off while the player chose, comes close: the camera pushes in on the deck
     * and follows the load along it (leaning a little toward the spot), so hook, frame and spot stay in view.
     */
    followLoad(socket, smooth = 0.35) {
      const { x, depth } = crane.position;
      const loadX = frontToScreen({ x, y: 0, z: depth }).x;
      camera.track({ x: loadX * 0.6 + socket.x * 0.4, y: LOAD_SHOT.y, scale: LOAD_SHOT.scale, smooth });
    },
    /** DROP on the spot: the camera centres on it at the same distance, so the only thing that grows is the frame. */
    focusBridgeTarget(socket, { duration = 700 } = {}) {
      return camera.focus({ x: socket.x, y: LOAD_SHOT.y, scale: LOAD_SHOT.scale, duration, signal: scope.signal });
    },
    /** FIT: every frame of the stage in view while the crew fasten them, as close as that allows. */
    watchFit(frames) {
      const xs = frames.flat().map(([x]) => x);
      const left = Math.min(...xs);
      const right = Math.max(...xs);
      const scale = Math.max(1, Math.min(FIT_SHOT.maxScale, 1920 / (right - left + FIT_SHOT.room)));
      camera.track({ x: (left + right) / 2, y: scale > 1.1 ? FIT_SHOT.y : 500, scale, smooth: 0.45 });
    },
    resetCamera(duration = 700) {
      return camera.reset(duration, scope.signal);
    },
  };
  const fireAndForget = (promise) => promise.catch(() => {});

  /* ---- The step the learner is on, and its hint ---- */
  function setPhase(next) {
    if (next === phase) return;
    phase = next;
    clearTimeout(hintTimer);
    feedback.setHint(null);
    stopGhost();
    armHint(next);
  }
  /** The step's hint (and the ghost hand) after HINT_AFTER_MS without a touch: every press or release of a direction
   *  starts the wait again, and nothing shows while a key is held (the learner is busy, not stuck). */
  function armHint(step) {
    clearTimeout(hintTimer);
    if (!step || !COPY.hints[step]) return;
    hintTimer = setTimeout(() => {
      if (phase !== step || !active || busy) return;
      if (steering) { armHint(step); return; }
      feedback.setHint(COPY.hints[step]);
      showGhost(step);
    }, HINT_AFTER_MS);
  }

  /* ---- The ghost hand: with the step's hint, a see-through hand shows the control to use (js/gameplay/ghost-hand.js) ---- */
  let ghostTimer = 0;
  let steering = false;                 // a direction is held down right now
  const GHOST_EVERY_MS = 4500;          // shown again while the learner stays on the step
  const keyEl = (direction) => document.querySelector(`.dpad__key[data-direction="${direction}"]`);
  /** The key a step needs: which way to move (towards the nearest frame, or the glowing spot), up or down, or the action. */
  function ghostTarget(step) {
    const position = crane.position;
    if (step === 'pick' || step === 'drop') return { el: document.getElementById('action-button'), hold: false };
    if (step === 'lower') return { el: keyEl('down'), hold: true };
    if (step === 'raise') return { el: keyEl('up'), hold: true };
    if (step === 'position') {
      const xs = triangles.allOptions().map((option) => triangles.grabPointOf(option).x);
      if (!xs.length) return null;
      const nearest = xs.reduce((a, b) => (Math.abs(b - position.x) < Math.abs(a - position.x) ? b : a));
      return { el: keyEl(nearest < position.x ? 'left' : 'right'), hold: true };
    }
    const place = releasable();
    if (!place) return null;
    if (step === 'align') return { el: keyEl(place.dx > 0 ? 'left' : 'right'), hold: true };
    if (step === 'lowerFrame') return { el: keyEl(place.dy >= 0 ? 'down' : 'up'), hold: true };
    return null;
  }
  function showGhost(step) {
    clearTimeout(ghostTimer);
    if (!ghost || phase !== step || !active || busy) return;
    const shown = ghostTarget(step);
    if (shown?.el) ghost.show(shown.el, { hold: shown.hold });
    ghostTimer = setTimeout(() => showGhost(step), GHOST_EVERY_MS);
  }
  function stopGhost() {
    clearTimeout(ghostTimer);
    ghost?.stop();
  }
  /** The action button was pressed before it could do anything: say what to do first, and show the control, at once. */
  function hintNow() {
    if (!active || busy || !phase || !COPY.hints[phase]) return;
    clearTimeout(hintTimer);
    feedback.setHint(COPY.hints[phase]);
    showGhost(phase);
  }

  function lockInput() {
    gameState.update({ isInputLocked: true });
    input.setEnabled(false);
    input.setActionState({ mode: crane.carried ? 'drop' : 'pick', enabled: false });
    input.invite(false);
    clearTimeout(inviteTimer);
    setPhase(null);
    crane.lock();
  }

  function unlockInput() {
    crane.unlock();
    input.setEnabled(true);
    gameState.update({ isInputLocked: false });
    syncUi();
  }

  /** If the learner has not touched the crane a few seconds into a task, the side keys invite them. */
  function scheduleInvite() {
    clearTimeout(inviteTimer);
    inviteTimer = setTimeout(() => {
      const state = gameState.get();
      if (active && !state.isInputLocked && !crane.carried && !state.hoveredOptionId) input.invite(true);
    }, INVITE_AFTER_MS);
  }

  /** The frame PICK would lift now, or null: the one predicate behind the highlight and the PICK button. */
  function pickable() {
    const state = gameState.get();
    if (!active || busy || state.isInputLocked || crane.isBusy || crane.carried) return null;
    return placement.pickState(crane.position);
  }

  /** What DROP would do now, or null when the frame cannot be let go: the one predicate behind the green spot
   *  and the DROP button. `ready`: it would be set down on the spot where it is; otherwise the crane first takes it
   *  onto the spot (anywhere over the bridge). */
  function releasable() {
    const state = gameState.get();
    const carried = crane.carried;
    if (!active || busy || state.isInputLocked || crane.isBusy || !carried || state.craneState !== CRANE_STATES.CARRYING) return null;
    const place = placement.placeState(carried, crane.position);
    return place.overBridge ? place : null;
  }

  /** Everything the player sees about what the crane can do follows the two predicates, every time it moves. */
  function syncUi() {
    const carried = crane.carried;
    const pick = pickable();
    const place = releasable();
    const pickReady = Boolean(pick?.option) && gameState.get().craneState === CRANE_STATES.ALIGNED_WITH_TRIANGLE;
    const ready = Boolean(place?.ready);
    input.setActionState({ mode: carried ? 'drop' : 'pick', enabled: pickReady || Boolean(place), ready });
    if (triangles.setHovered(pickReady ? pick.option.id : null)) audio.play('bloop');
    bridge.setSocketArmed(Boolean(carried));
    if (!busy && !gameState.get().isInputLocked) {
      // Like a real target: the spot turns green (with a chime) the moment the frame can be set down on it.
      if (ready !== placeReady) {
        placeReady = ready;
        bridge.setSocketAligned(ready);
        if (ready) audio.play('ding');
      }
      bridge.setSocketLanding(ready);
    }
    if (pick) setPhase(pickReady ? 'pick' : pick.over ? (pick.gap < 0 ? 'raise' : 'lower') : 'position');
    else if (place) setPhase(place.ready ? 'drop' : place.overSpot ? 'lowerFrame' : 'align');
    else setPhase(null);
  }

  /** What is below the claw (world claw-top y): in the yard, the top edge of a frame or the plate; out over the
   *  bridge with a frame, the deck it would stand on. */
  function floorAt(x, carried, depth) {
    if (carried) {
      if (depth < BRIDGE_DEPTH || !placement.activeStage) return CRANE_LAYOUT.maxY;   // (the crane keeps a lifted load clear of the yard)
      const seat = placement.bridgeTarget(carried, depthScale(depth));
      return screenToFront({ x: seat.x, y: seat.y, z: depth }).y;
    }
    if (depth > 0.05) return CRANE_LAYOUT.maxY;                              // the empty hook over the bridge is only ever scripted
    const onPlate = x > PLATFORM_LAYOUT.deckLeft - 20 && x < PLATFORM_LAYOUT.deckRight + 20;
    let lowest = onPlate ? PLATFORM_LAYOUT.baseY - CRANE_LAYOUT.clawHeight + 4 : CRANE_LAYOUT.maxY;
    for (const option of triangles.allOptions()) {
      const top = triangles.topEdgeAt(option, x, CLAW_HALF_WIDTH);
      if (top !== null) lowest = Math.min(lowest, top - CRANE_LAYOUT.gripOffsetY + 6);
    }
    return lowest;
  }

  gameState.subscribe((state, patch) => {
    if (followingLoad && ('craneX' in patch || 'craneDepth' in patch) && placement.activeStage) cameraShots.followLoad(placement.activeStage.socket);
    if ('craneState' in patch || 'hoveredOptionId' in patch || 'craneX' in patch || 'hoistY' in patch || 'craneDepth' in patch || 'craneBusy' in patch) syncUi();
  });
  crane.setHoverResolver((position) => ({ option: active && !busy ? placement.pickState(position).option : null }));
  crane.setFloorResolver(floorAt);
  input.on('axis', (axis) => {
    steering = Boolean(axis.x || axis.y);  // (a lock releases every key, so this is never left on)
    if (inputLocked()) return;
    crane.setAxis(axis);
    if (steering) {
      input.invite(false);
      clearTimeout(inviteTimer);
      stopGhost();                        // the learner is at it: the hand goes (it comes back if they stay stuck)
    }
    if (phase) armHint(phase);            // the hint and the hand wait for a quiet spell again
  });
  input.on('pick', () => { stopGhost(); beginPickupSequence(); });
  input.on('drop', () => { stopGhost(); releaseLoad(); });
  input.on('blocked', () => hintNow());

  async function startLevel(index, { firstEntry = false } = {}) {
    const level = LEVELS[index];
    currentLevelIndex = index;
    gameState.update({ currentLevelIndex: index, activeSocketId: level.bridgeStage, transition: 'level:start' });
    placement.setActiveStage(level.bridgeStage);
    if (!placement.activeStage) console.error(`[level] task ${level.id}: unknown bridge stage "${level.bridgeStage}"`);
    const groupChanged = currentGroup !== level.optionGroup;
    currentGroup = level.optionGroup;
    followingLoad = false;
    placeReady = false;
    fireAndForget(cameraShots.resetCamera(900));
    await triangles.showPlatform();
    feedback.setInstruction(level.instruction, { swap: !firstEntry, focus: level.focus });
    feedback.pushInstruction();
    await triangles.showOptions(OPTION_GROUPS[level.optionGroup], { refreshAll: groupChanged });
    bridge.showSocket(level.bridgeStage);
    await homeTrip;                                       // the hook is back over the yard before play resumes
    gameState.update({ transition: null });
    unlockInput();
    scheduleInvite();
    debugLog('level', `task ${level.id} started; correct = ${level.correctTriangleId}`);
  }

  /** PICK: the claw closes on the frame and lifts it; the yard clears away, the camera frames the bridge and the
   *  crane swings the load out over the deck; then the player lines it up and lowers it. */
  async function beginPickupSequence() {
    const option = pickable()?.option;
    if (!option || crane.state !== CRANE_STATES.ALIGNED_WITH_TRIANGLE) return;
    busy = true;
    input.setEnabled(false);                              // arrows rest while the claw works
    input.setActionState({ mode: 'pick', enabled: false });
    input.invite(false);
    clearTimeout(inviteTimer);
    setPhase(null);
    try {
      const grab = triangles.grabPointOf(option);
      triangles.lift(option);
      triangles.nudgePlatform();
      triangles.focusOn(option);
      fireAndForget(cameraShots.focusTrianglePlatform(grab));
      try {
        await crane.pickUp(option, { grab, signal: scope.signal });
      } finally {
        triangles.clearFocus();
      }
      builder.nod();
      // The other frames and the platform leave; only the bridge and the load remain.
      triangles.hidePlatform();
      followingLoad = true;
      cameraShots.followLoad(placement.activeStage.socket, 0.5);     // a slow push-in (about 1.6 s), then it tracks
      await crane.carryToBridge({ signal: scope.signal });
    } catch (error) {
      if (!isAbortError(error)) await recover(error);
    } finally {
      busy = false;
      if (active && !inputLocked()) input.setEnabled(true);
    }
    syncUi();
  }

  /** DROP: on the spot, the frame is set down and judged; anywhere else, the claw lets it go and it falls into the
   *  canal (the user's rule: the player sees it was the wrong place), and the same task starts again with that frame
   *  back in the yard. One press does one thing: the controls are locked until it has played. */
  async function releaseLoad() {
    const place = releasable();
    if (!place) return;
    const carried = crane.carried;
    busy = true;
    lockInput();
    followingLoad = false;
    try {
      if (place.ready) await placeOnBridge(carried);
      else await missSpot();
    } catch (error) {
      if (!isAbortError(error)) await recover(error);
    } finally {
      busy = false;
    }
    syncUi();
  }

  /** Let go away from the glowing spot: the frame drops into the water with a splash, nothing is built or judged,
   *  and the task starts again (what is built stays built). */
  async function missSpot() {
    gameState.update({ transition: 'level:miss' });
    const signal = scope.signal;
    const released = await crane.letGo({ signal });
    if (!released) throw new Error('the crane could not let the frame go');
    triangles.placeInWorld(released.option, released.left, released.top, released.scale);
    bridge.setSocketAligned(false);
    builder.worry();
    feedback.setHint(COPY.hints.missedSpot);
    const sinking = sinkFrame(released.option);
    await crane.liftAway({ signal });
    homeTrip = crane.returnHome({ signal }).catch(() => {});
    await sinking;
    await wait(reduced() ? 0 : 500, signal);
    await cameraShots.resetCamera(500);
    await startLevel(currentLevelIndex);
  }

  /** The frame is on its spot: it is set down and judged. */
  async function placeOnBridge(option) {
    const level = currentLevel();
    const socket = placement.activeStage.socket;
    const target = (scale) => placement.bridgeTarget(option, scale);
    const steps = {
      signal: scope.signal,
      onPhase(step) {
        if (step === 'align') bridge.setSocketAligned(true);
        if (step === 'lower') {
          bridge.setSocketLanding(true);
          fireAndForget(cameraShots.focusBridgeTarget(socket));
        }
        if (step === 'place') {
          bridge.lockSocket();                                // green lock-in burst under the frame
          audio.play('bolt');
        }
      },
    };
    const released = await crane.placeOnSpot(target, steps);
    if (!released) throw new Error('the crane could not set the frame down');
    triangles.placeInWorld(option, released.left, released.top, released.scale);
    await triangles.seat(option);
    bridge.hideSocket();
    placeReady = false;
    if (frameAnswers(option.id, level)) await handleCorrect(option, level);
    else await handleIncorrect(option, level);
  }

  /** The frame alone goes into the canal, with a splash where it meets the water. */
  async function sinkFrame(option) {
    const left = parseFloat(option.element.style.left) || 0;
    const top = parseFloat(option.element.style.top) || 0;
    const scale = option.placedScale ?? 1;
    const x = left + option.centroid[0] * scale;
    const falling = triangles.dropIntoWater(option, { fall: Math.max(260, WATER_LINE_Y + 40 - top) });
    await wait(reduced() ? 0 : 430, scope.signal);
    fx?.splash(x, WATER_LINE_Y + 10);
    audio.play('splash');
    await falling;
  }

  /**
   * The right frame, in the order of the bug sheet (C2-10): it is seated → it comes up to its panel's size where
   * it stands (one uniform scale about the spot, foot on the deck) → every other place this triangle appears in
   * the bridge gets its own frame of that size → the crew, who only come out now, fasten every one (their places
   * are worked out from the frames' final corners), each becoming part of the bridge as it is done → the success,
   * once → the rest of the stage → the checkpoint → the next task.
   */
  async function handleCorrect(option, level) {
    gameState.update({ transition: 'level:install' });
    const stageId = level.bridgeStage;
    const signal = scope.signal;
    const frames = bridge.panelsOf(stageId);
    const spot = placement.activeStage.socket;
    // It is in: the chime climbs a step with every task done.
    audio.play('correct', { pitch: 2 ** ((2 * currentLevelIndex) / 12) });
    builder.cheer();
    claw.relief();
    cameraShots.watchFit(frames);
    // The hook lets go, rises and swings away first, so the frame never grows into it.
    await crane.liftAway({ signal });
    homeTrip = crane.returnHome({ signal }).catch(() => {});
    await triangles.growInWorld(option, { origin: [spot.x, BRIDGE_GEOMETRY.deckY], scale: option.bridgeScale ?? option.placedScale ?? 1, signal });
    await bridge.standCopies(stageId, { scale: option.placedScale ?? 1, signal });
    triangles.release(option);
    const lock = (index) => bridge.lockPanel(stageId, index, { element: index === 0 ? option.element : null, signal });
    if (crew) await crew.fasten(frames, { signal, onFastened: lock });
    else await Promise.all(frames.map((_, index) => lock(index)));
    // The work is done and checked: the success, once.
    voice.say(COPY.feedback.correct, { speaker: 'narrator' });
    audio.play('pop');
    if (fx && frames.length) {
      const [cx, cy] = [0, 1].map((k) => frames[0].reduce((sum, point) => sum + point[k], 0) / frames[0].length);
      fx.burst(cx, cy);
      setTimeout(() => audio.play('sparkle'), 380);
    }
    if (crew) fireAndForget(crew.toPosts({ signal }));
    await camera.focus({ x: 960, y: 540, scale: 1.08, pull: 0.55, duration: 700, signal });
    await bridge.constructStage(stageId, { signal });
    bridge.settlePanels(stageId);
    audio.play('tada');
    // The checkpoint: this task is built, and stays built whatever happens next.
    gameState.update({ bridgeProgress: currentLevelIndex + 1 });
    await wait(380, signal);
    if (currentLevelIndex === LEVEL_COUNT - 1) {
      active = false;
      await homeTrip;
      gameState.update({ transition: null, completed: true });
      await onComplete();
      return;
    }
    await cameraShots.resetCamera(600);
    await startLevel(currentLevelIndex + 1);
  }

  /** Why this frame is not the one asked for, read from its own measurements (the same data it was judged on). */
  function reasonFor(option, level) {
    const frame = TRIANGLES[option.id];
    const observe = COPY.feedback.observe[frame?.kind];
    const need = COPY.feedback.need[level.correctTriangleId];
    return [COPY.feedback.incorrect, observe?.(frame.evidence.labels), need].filter(Boolean);
  }

  /**
   * A wrong frame. The bridge is not touched: every panel already installed stays. Only this frame is rejected
   * (it shakes on the spot and goes into the canal), the reason is given in two short lines, and the same task
   * is asked again from its checkpoint.
   */
  async function handleIncorrect(option, level) {
    gameState.update({ transition: 'level:wrong' });
    const signal = scope.signal;
    audio.play('incorrect');
    builder.worry();
    crane.alarm(true);
    const explained = feedback.explain(reasonFor(option, level), signal);
    explained.catch(() => {});                              // (a cancelled explanation is reported by the awaits below)
    await triangles.rejectShake(option);
    camera.shake(5, 300);
    await claw.react();
    await crane.liftAway({ signal });
    homeTrip = crane.returnHome({ signal }).catch(() => {});
    await sinkFrame(option);
    crane.alarm(false);
    await explained;
    await cameraShots.resetCamera(500);
    await startLevel(currentLevelIndex);
  }

  /** An unexpected failure must never leave the learner stuck: clear the hook and restart this task. What has
   *  been built stays built. */
  async function recover(error) {
    console.error('[level] recovering from an unexpected error:', error);
    try {
      followingLoad = false;
      lockInput();
      crane.alarm(false);
      crane.discardCargo();
      crane.teleport(CRANE_LAYOUT.homeX);
      triangles.clearFocus();
      bridge.setSocketAligned(false);
      crew?.hide();                                        // off the bridge
      crew?.show();
      currentGroup = null;                                 // rebuild the yard's frames
      homeTrip = Promise.resolve();
      busy = false;
      await startLevel(currentLevelIndex);
    } catch (again) {
      console.error('[level] recovery failed:', again);
    }
  }

  return {
    get currentLevel() {
      return currentLevel();
    },
    get isBusy() {
      return busy;
    },
    /** The step the learner is on (a key of COPY.hints), or null while a sequence plays. */
    get phase() {
      return phase;
    },
    /** The next begin() opens on task `index` (0-based), with the tasks before it already built: a saved game
     *  (Continue), or ?dev=1. */
    startFrom(index) {
      nextStart = Math.max(0, Math.min(LEVEL_COUNT - 1, Math.floor(index) || 0));
    },
    async begin() {
      active = true;
      busy = false;
      crew?.show();
      const at = nextStart;
      nextStart = 0;
      for (let i = 0; i < at; i += 1) await bridge.constructStage(LEVELS[i].bridgeStage, { instant: true });
      if (at > 0) gameState.update({ bridgeProgress: at });
      await startLevel(at, { firstEntry: true });
    },
    /** Full reset for "Build it again": cancels sequences, clears the yard and the bridge. */
    async resetAll() {
      scope.cancel();
      active = false;
      busy = false;
      voice.stop();
      audio.stopAllLoops();
      crane.alarm(false);
      lockInput();
      crane.discardCargo();
      crane.teleport(CRANE_LAYOUT.homeX);
      homeTrip = Promise.resolve();
      triangles.clearFocus();
      await triangles.clearOptions();
      await triangles.showPlatform();      // back for the next build (the ending rolls it away)
      bridge.reset();
      bridge.hideSocket();
      crew?.hide();
      currentGroup = null;
      currentLevelIndex = 0;
      placeReady = false;
      gameState.update({ bridgeProgress: 0, currentLevelIndex: 0, carriedTriangleId: null, hoveredOptionId: null, completed: false, transition: null });
    },
  };
}
