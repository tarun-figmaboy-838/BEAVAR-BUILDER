import { LEVELS, LEVEL_COUNT, OPTION_GROUPS } from '../data/levels.js';
import { COPY } from '../data/copy.js';
import { CRANE_LAYOUT, PLATFORM_LAYOUT } from '../data/layout.js';
import { CRANE_STATES } from './crane-controller.js';
import { depthScale, screenToFront } from './depth-projection.js';
import { createSequenceScope, wait, isAbortError } from '../core/motion.js';
import { debugLog } from '../core/debug-overlay.js';

const INVITE_AFTER_MS = 3500;
const CLAW_HALF_WIDTH = 26;          // the open jaws reach this far either side of the cable
/** The close-up on the bridge once a frame is on the hook (the yard view before it is the wide shot). */
const LOAD_SHOT = Object.freeze({ y: 570, scale: 1.55 });
const FIT_SHOT = Object.freeze({ y: 600, scale: 1.6 });          // the deck at the frame, the welder and fitter at work

/**
 * One engine runs all six levels from data:
 *   question → LEFT / RIGHT over a frame, DOWN until the claw is on its top corner → PICK (grip, lift)
 *   → the yard clears away, the camera frames the bridge and the crane swings the load out over the deck
 *   → LEFT / RIGHT over the glowing spot, DOWN until the frame stands on the deck → DROP (seat, release)
 *   → consequence.
 * The action button reads PICK while the hook is empty (live only with the claw lowered onto a frame) and
 * flips to DROP once a frame is on the hook (live only with it lowered onto the spot).
 */
export function createLevelEngine({ gameState, crane, claw, triangles, bridge, placement, feedback, camera, input, audio, voice, builder, crew, fx = null, onComplete }) {
  const scope = createSequenceScope();
  let currentLevelIndex = 0;
  let nextStart = 0;                 // ?dev=1 jumps: the task the next begin() opens on
  let currentGroup = null;
  let busy = false;
  let active = false;
  let inviteTimer = 0;
  let homeTrip = Promise.resolve();       // the empty hook's flight back to the yard after a placement
  let overSpot = false;                   // the carried frame is right over the target spot
  let followingLoad = false;              // the camera is framing the load on its way to the spot

  const currentLevel = () => LEVELS[currentLevelIndex];
  const inputLocked = () => gameState.get().isInputLocked;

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
      camera.track({ x: crane.position.x * 0.7 + socket.x * 0.3, y: LOAD_SHOT.y, scale: LOAD_SHOT.scale, smooth });
    },
    /** DROP: a touch closer on the spot as the frame is seated. */
    focusBridgeTarget(socket, { duration = 700 } = {}) {
      return camera.focus({ x: socket.x, y: LOAD_SHOT.y + 20, scale: LOAD_SHOT.scale + 0.12, duration, signal: scope.signal });
    },
    /** FIT: the camera stays close on the frame while the crew weld and bolt it (deck and both of them in view). */
    watchFit(corners) {
      const x = corners.reduce((sum, [cx]) => sum + cx, 0) / corners.length;
      camera.track({ x, y: FIT_SHOT.y, scale: FIT_SHOT.scale, smooth: 0.45 });
    },
    resetCamera(duration = 700) {
      return camera.reset(duration, scope.signal);
    },
  };
  const fireAndForget = (promise) => promise.catch(() => {});

  function lockInput() {
    gameState.update({ isInputLocked: true });
    input.setEnabled(false);
    input.setActionState({ mode: crane.carried ? 'drop' : 'pick', enabled: false });
    input.invite(false);
    clearTimeout(inviteTimer);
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

  /** The action button follows the claw: PICK once it is lowered onto a frame, DROP once the frame on it is
   *  lowered onto the glowing spot. */
  function syncUi() {
    const state = gameState.get();
    const carried = crane.carried;
    const canAct = active && !busy && !state.isInputLocked && !crane.isBusy;
    const pickReady = canAct && !carried && state.craneState === CRANE_STATES.ALIGNED_WITH_TRIANGLE && crane.resting;
    const dropReady = canAct && Boolean(carried) && state.craneState === CRANE_STATES.CARRYING && crane.resting
      && placement.isOverSpot(carried, crane.position.x, crane.position.depth);
    input.setActionState({ mode: carried ? 'drop' : 'pick', enabled: pickReady || dropReady });
    if (triangles.setHovered(carried ? null : state.hoveredOptionId)) audio.play('bloop');
    bridge.setSocketArmed(Boolean(carried));
    // Like a real target: the spot turns green (with a chime) the moment the carried frame is right over it.
    if (!busy && !state.isInputLocked) {
      const over = placement.isOverSpot(carried, crane.position.x, crane.position.depth);
      if (over !== overSpot) {
        overSpot = over;
        bridge.setSocketAligned(over);
        if (over) audio.play('ding');
      }
      bridge.setSocketLanding(over && crane.resting);
    }
  }

  /** What is below the claw (world claw-top y): in the yard, the top edge of a frame or the plate; out over the
   *  bridge with a frame, the deck it would stand on. */
  function floorAt(x, carried, depth) {
    if (carried) {
      if (depth < 0.95 || !placement.activeStage) return CRANE_LAYOUT.maxY;   // (the crane keeps a lifted load clear of the yard)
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
    if (followingLoad && 'craneX' in patch && placement.activeStage) cameraShots.followLoad(placement.activeStage.socket);
    if ('craneState' in patch || 'hoveredOptionId' in patch || 'craneX' in patch || 'hoistY' in patch || 'craneDepth' in patch || 'craneBusy' in patch) syncUi();
  });
  crane.setHoverResolver((x, carried, depth) => placement.resolveHover(x, carried, depth));
  crane.setFloorResolver(floorAt);
  input.on('axis', (axis) => {
    if (inputLocked()) return;
    crane.setAxis(axis);
    if (axis.x || axis.y) {
      input.invite(false);
      clearTimeout(inviteTimer);
    }
  });
  input.on('pick', () => beginPickupSequence());
  input.on('drop', () => transportTriangleToBridge());

  async function startLevel(index, { firstEntry = false } = {}) {
    const level = LEVELS[index];
    currentLevelIndex = index;
    gameState.update({ currentLevelIndex: index, activeSocketId: level.bridgeStage, transition: 'level:start' });
    placement.setActiveStage(level.bridgeStage);
    if (!placement.activeStage) console.error(`[level] task ${level.id}: unknown bridge stage "${level.bridgeStage}"`);
    const groupChanged = currentGroup !== level.optionGroup;
    currentGroup = level.optionGroup;
    followingLoad = false;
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

  /** PICK: grip and lift the frame; the yard clears away, the camera frames the bridge and the crane swings the
   *  load out over the deck; then the player lines it up and lowers it (DROP goes live on the spot). */
  async function beginPickupSequence() {
    if (!active || busy || inputLocked() || crane.isBusy || crane.carried || crane.state !== CRANE_STATES.ALIGNED_WITH_TRIANGLE || !crane.resting) return;
    const { option } = placement.resolveHover(crane.position.x, null);
    if (!option) return;
    busy = true;
    input.setEnabled(false);                              // arrows rest while the claw works
    input.setActionState({ mode: 'pick', enabled: false });
    input.invite(false);
    clearTimeout(inviteTimer);
    try {
      const grab = triangles.grabPointOf(option);
      triangles.lift(option);
      triangles.nudgePlatform();
      triangles.focusOn(option);
      fireAndForget(cameraShots.focusTrianglePlatform(grab));
      try {
        await crane.pickUp({ ...option, grabStageX: grab.x, grabStageY: grab.y }, { signal: scope.signal });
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

  /** DROP: the frame is lowered onto the spot: it is seated and released, then the result plays. */
  async function transportTriangleToBridge() {
    const carried = crane.carried;
    if (!active || busy || inputLocked() || crane.isBusy || !carried || crane.state !== CRANE_STATES.CARRYING
      || !crane.resting || !placement.isOverSpot(carried, crane.position.x, crane.position.depth)) return;
    busy = true;
    followingLoad = false;
    lockInput();
    try {
      await placeOnBridge(carried);
    } catch (error) {
      if (!isAbortError(error)) await recover(error);
    } finally {
      busy = false;
    }
    syncUi();
  }

  async function placeOnBridge(option) {
    const level = currentLevel();
    const socket = placement.activeStage.socket;
    const released = await crane.placeOnSpot((scale) => placement.bridgeTarget(option, scale), {
      signal: scope.signal,
      onPhase(phase) {
        if (phase === 'align') bridge.setSocketAligned(true);
        if (phase === 'lower') {
          bridge.setSocketLanding(true);
          fireAndForget(cameraShots.focusBridgeTarget(socket));
        }
        if (phase === 'place') {
          bridge.lockSocket();                                // green lock-in burst under the frame
          audio.play('bolt');
        }
      },
    });
    if (!released) throw new Error('the crane could not carry the frame to the bridge');
    triangles.placeInWorld(option, released.left, released.top, released.scale);
    await triangles.seat(option);
    bridge.hideSocket();
    overSpot = false;
    const corners = droppedCorners(option);
    if (placement.isCorrect(option.id, level)) await handleCorrect(option, level, corners);
    else await handleIncorrect(option, corners);
  }

  /** The frame's corners where it stands on the deck (stage px), as the bridge reads them (absorbFrame). */
  function droppedCorners(option) {
    const left = parseFloat(option.element.style.left) || 0;
    const top = parseFloat(option.element.style.top) || 0;
    const scale = option.placedScale ?? 1;
    return option.localVertices.map(([x, y]) => [left + x * scale, top + y * scale]);
  }

  /** Correct: relief → the hook flies home while the site crew fits the frame → it becomes the bridge →
   *  the crew walks back to their posts as the stage is built → settle → next task. */
  async function handleCorrect(option, level, corners) {
    gameState.update({ transition: 'level:construct' });
    // The right frame: confetti pops out of it on the deck, and the chime climbs a step with every task done.
    audio.play('correct', { pitch: 2 ** ((2 * currentLevelIndex) / 12) });
    audio.play('pop');
    if (fx && corners?.length) {
      const cx = corners.reduce((sum, [x]) => sum + x, 0) / corners.length;
      const cy = corners.reduce((sum, [, y]) => sum + y, 0) / corners.length;
      fx.burst(cx, cy);
      setTimeout(() => audio.play('sparkle'), 380);
    }
    builder.cheer();
    voice.say(COPY.feedback.correct, { speaker: 'narrator' });
    claw.relief();
    // (a cancelled fit is not an error here: the next await on the same signal stops the sequence)
    const fitting = crew ? crew.fit(corners, { hits: 2, signal: scope.signal }).catch(() => {}) : Promise.resolve();
    cameraShots.watchFit(corners);
    await crane.liftAway({ signal: scope.signal });
    homeTrip = crane.returnHome({ signal: scope.signal }).catch(() => {});
    await fitting;                                         // the weld and the bolts, seen up close
    await camera.focus({ x: 960, y: 540, scale: 1.1, pull: 0.55, duration: 800, signal: scope.signal });
    triangles.release(option);
    await bridge.absorbFrame(option, level.bridgeStage, scope.signal);
    if (crew) fireAndForget(crew.toPosts({ signal: scope.signal }));
    await bridge.constructStage(level.bridgeStage, { signal: scope.signal });
    audio.play('tada');
    gameState.update({ bridgeProgress: currentLevelIndex + 1 });
    await wait(380, scope.signal);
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

  /** PDF rule: a wrong frame makes the whole bridge sway, collapse, and construction restarts. The crew try
   *  to fit it first (one blow: it will not take), then get off the bridge before it comes down. */
  async function handleIncorrect(option, corners) {
    gameState.update({ transition: 'level:collapse' });
    cameraShots.watchFit(corners);                         // up close: the weld spits and will not take
    if (crew) await crew.fit(corners, { hits: 1, signal: scope.signal });
    if (crew) fireAndForget(crew.clearDeck({ signal: scope.signal }));
    audio.play('incorrect');
    setTimeout(() => audio.play('wahwah'), 350);
    builder.worry();
    crane.alarm(true);
    voice.say(COPY.feedback.incorrect, { speaker: 'narrator' });
    await triangles.rejectShake(option);
    camera.shake(7, 340);
    await claw.react();
    await crane.liftAway({ signal: scope.signal });
    homeTrip = crane.returnHome({ signal: scope.signal }).catch(() => {});
    await camera.focus({ x: 960, y: 540, scale: 1, duration: 520, signal: scope.signal });
    const falling = wait(bridge.builtCount ? 1900 : 300, scope.signal).then(() => triangles.dropIntoWater(option));
    await bridge.collapse({ signal: scope.signal });
    await falling;
    crane.alarm(false);
    gameState.update({ bridgeProgress: 0 });
    if (crew) fireAndForget(crew.toPosts({ signal: scope.signal }));      // back on the deck for the rebuild
    await cameraShots.resetCamera(500);
    await startLevel(0);
  }

  /** An unexpected failure must never leave the learner stuck: clear the hook and restart this task. */
  async function recover(error) {
    console.error('[level] recovering from an unexpected error:', error);
    try {
      followingLoad = false;
      lockInput();
      crane.discardCargo();
      crane.teleport(CRANE_LAYOUT.homeX);
      triangles.clearFocus();
      bridge.setSocketAligned(false);
      crew?.hide();                                        // back at their posts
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
    /** ?dev=1: the next begin() opens on task `index` (0-based), with the tasks before it already built. */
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
      crew?.hide();
      currentGroup = null;
      currentLevelIndex = 0;
      gameState.update({ bridgeProgress: 0, currentLevelIndex: 0, carriedTriangleId: null, hoveredOptionId: null, completed: false, transition: null });
    },
  };
}

