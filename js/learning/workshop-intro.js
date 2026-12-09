import { wait, prefersReducedMotion } from '../core/motion.js';

/**
 * The crew's huddle at the site worktable, as short cutscenes on the stage (1920 × 1080 stage px).
 *
 * The way in (playWorkshopIntro):
 *   1. the huddle: one painted scene (Figma AI, assets/images/huddle/scene.webp): the title's crew trio at the site
 *      worktable on the quay, the builder pointing at the blueprint, the navy truss bridge across the canal; they
 *      talk the plan through (LEARNING_COPY.huddle), one speech bubble at a time over each speaker's head, while
 *      the camera eases in;
 *   2. the push: the camera moves in on the blueprint (a flat 2D move, no tilt of the picture), and the top-down
 *      worktable backdrop takes over under it;
 *   3. hand-off: the caller lays the rolled blueprint on the table and unrolls it (workshop-board.js).
 * The way out (playWorkshopOutro), the same moves played back: the blueprint has rolled up; the drone comes back
 * down from over the table to the huddle; the builder says the plan is ready and it is time to build; the drone
 * then flies on toward the bridge behind them and hands over to the site, where the camera pulls back out.
 * A Skip button ends either at once. Reduced motion: a still of the huddle, then a cross-fade.
 */
export const INTRO_IMAGES = ['assets/images/huddle/scene.webp'];

const HUDDLE_MS = 5200;
const ARC_MS = 2600;
const BACK_MS = 2400;                     // the outro's way back down to eye level
const ON_TO_SITE_MS = 1900;               // the outro's push on toward the bridge
/** A drone pose of the rig (perspective, height, tilt, roll, zoom); one function list, so poses blend smoothly. */
const pose = (y, tilt, roll, zoom, x = 0) => `perspective(1800px) translate(${x}px, ${y}px) rotateX(${tilt}deg) rotateZ(${roll}deg) scale(${zoom})`;
const EYE_LEVEL = pose(0, 0, 0, 1.05);
// In on the blueprint (scene px 958, 788 at stage scale): flat pushes, the plan ending mid-screen.
const RISING = pose(-150, 0, 0, 1.4, 2);
const OVERHEAD = pose(-257, 0, 0, 1.9, 4);
/** The bridge in the huddle art (stage px) and how close the drone gets to it: the push puts it mid-screen.
 *  The rig scales about 50% 72% (ws-intro__rig), so the shift that brings BRIDGE to the centre follows. */
const BRIDGE = { x: 933, y: 168, zoom: 2.2 };
const ORIGIN = { x: 960, y: 0.72 * 1080 };
const AT_BRIDGE = pose(540 - ORIGIN.y - BRIDGE.zoom * (BRIDGE.y - ORIGIN.y), 0, 0, BRIDGE.zoom, 960 - ORIGIN.x - BRIDGE.zoom * (BRIDGE.x - ORIGIN.x));
/** The outro's push-in while the builder speaks. */
const TALK_ZOOM = 1.1;
/** The huddle's talkers and their bubbles (stage px in the scene at zoom 1). Each bubble sits in the sky above the
 *  heads (its body no lower than `bottom`) and its tail comes down past the helmet and ends ON the speaker's mouth
 *  (`tip`: the corner of the smile, or the cheek right at it), clear of the eyes, so it is clear who speaks. */
const SPEAKERS = Object.freeze({
  builder: { tip: { x: 1030, y: 366 }, bottom: 160, tail: { at: 0.12, lean: -1 } },
  left: { tip: { x: 496, y: 435 }, bottom: 200, tail: { at: 0.88, lean: -1 } },
  right: { tip: { x: 1306, y: 442 }, bottom: 178, tail: { at: 0.88, lean: 1 } },
});
/** One speaker's bubble options at `zoom`. */
const bubbleAt = (who, zoom) => ({
  anchor: atZoom(who.tip, zoom),
  tail: { ...who.tail, bottom: atZoom({ x: 0, y: who.bottom }, zoom).y },
  className: 'speech-bubble--huddle',
});
/** The camera eases in this far, at a steady rate, while they talk. */
const TALK_PUSH = { zoom: 1.06, ms: 14000 };
/** Where a point of the scene is at `zoom` (the rig scales about ORIGIN). */
const atZoom = (p, zoom) => ({ x: Math.round(ORIGIN.x + zoom * (p.x - ORIGIN.x)), y: Math.round(ORIGIN.y + zoom * (p.y - ORIGIN.y)) });

/** The huddle layer: the site, the crew round the table, a Skip button. `beforeEl`: mount it before this child of
 *  `hostEl` (the outro sits on the stage, out of the camera's reach, under the HUD and the speech bubble). */
function mountHuddle({ hostEl, beforeEl = null, audio, signal, className = '' }) {
  const layer = document.createElement('div');
  layer.className = `ws-intro ${className}`.trim();
  layer.innerHTML = `
    <div class="ws-intro__rig">
      <img class="ws-intro__site" src="assets/images/huddle/scene.webp" alt="" draggable="false">
    </div>
    <button type="button" class="ws-intro__skip">Skip <span aria-hidden="true">›</span></button>`;
  hostEl.insertBefore(layer, beforeEl);
  const rig = layer.querySelector('.ws-intro__rig');
  const skip = new AbortController();
  const huddle = {
    layer, rig, skipped: false,
    signal: anySignal([signal, skip.signal]),
    animations: [],
    /** Plays keyframes on an element, held at the end; resolves when done. */
    run(el, frames, options) {
      const a = el.animate(frames, { fill: 'forwards', ...options });
      huddle.animations.push(a);
      return a.finished;
    },
    /** Rejects when the scene is skipped or cancelled (race it with a long move). */
    aborted: null,
    cleanup() {
      huddle.animations.forEach((a) => a.cancel());
      layer.remove();
    },
  };
  huddle.aborted = new Promise((_, reject) => huddle.signal.addEventListener('abort', () => reject(new DOMException('skip', 'AbortError')), { once: true }));
  huddle.aborted.catch(() => {});
  layer.querySelector('.ws-intro__skip').addEventListener('click', () => {
    huddle.skipped = true;
    audio?.play?.('uiTap');
    skip.abort();
  }, { once: true });
  return huddle;
}

/**
 *   lines        the huddle's talk ([{ speaker: 'builder' | 'left' | 'right', text }]);
 *   say(text, { anchor, speaker, tail })  shows one line in a speech bubble (resolves when spoken and gone);
 *   hush()       stops the talk at once (Skip);
 *   onOverhead() the drone is over the table: put the worktable under the cutscene.
 */
export async function playWorkshopIntro({ hostEl, audio, signal, lines = [], say, hush, onOverhead }) {
  const huddle = mountHuddle({ hostEl, audio, signal });
  const { layer, rig, run } = huddle;
  const both = huddle.signal;
  const reduced = prefersReducedMotion();
  let overhead = null;
  try {
    await wait(30, both);
    layer.classList.add('is-on');
    audio?.play?.('whoosh');
    // 1. The huddle: they talk the plan through, a bubble at a time, while the camera eases in at a steady rate
    //    (so each bubble's tail points at the speaker where he is right then).
    const talking = lines.length && say;
    const push = reduced ? null : rig.animate([{ transform: pose(0, 0, 0, 1) }, { transform: pose(0, 0, 0, TALK_PUSH.zoom) }],
      { duration: talking ? TALK_PUSH.ms : HUDDLE_MS, easing: talking ? 'linear' : 'ease-in-out', fill: 'forwards' });
    if (push) huddle.animations.push(push);
    const zoomNow = () => (push ? 1 + (TALK_PUSH.zoom - 1) * Math.min(1, (push.currentTime ?? 0) / push.effect.getTiming().duration) : 1);
    if (talking) {
      await Promise.race([wait(reduced ? 300 : 700, both), huddle.aborted]);
      for (const { speaker, text } of lines) {
        const who = SPEAKERS[speaker] ?? SPEAKERS.builder;
        await Promise.race([say(text, { ...bubbleAt(who, zoomNow()), speaker: speaker === 'builder' ? 'builder' : 'crew' }), huddle.aborted]);
        await Promise.race([wait(220, both), huddle.aborted]);
      }
    } else {
      await wait(reduced ? 1600 : HUDDLE_MS, both);
    }
    if (!reduced) {
      // 2. The push: in on the blueprint, from wherever the talk left the camera. Halfway in, the top-down table is
      //    already under the cutscene (settling in), and the cutscene fades off it: one continuous move.
      const from = pose(0, 0, 0, zoomNow());
      push.pause();
      audio?.play?.('whoosh');
      layer.classList.add('is-flying');
      const arc = run(rig, [
        { transform: from, filter: 'blur(0px)' },
        { transform: RISING, filter: 'blur(0px)', offset: 0.45 },
        { transform: OVERHEAD, filter: 'blur(3px)' },
      ], { duration: ARC_MS, easing: 'cubic-bezier(0.45, 0.05, 0.3, 1)' });
      await Promise.race([wait(ARC_MS * 0.42, both), huddle.aborted]);
      overhead = onOverhead?.({ settle: true });
      layer.classList.add('is-leaving');
      await Promise.race([arc, huddle.aborted]);
    }
  } catch (error) {
    hush?.();                                          // Skip (or leaving): the talk stops at once
    if (!huddle.skipped && signal?.aborted) {
      huddle.cleanup();
      throw error;
    }
  }
  // 3. Overhead: the worktable is under us (or, after Skip / reduced motion, cross-fades in now).
  if (!overhead) {
    layer.classList.add('is-leaving');
    overhead = onOverhead?.({ settle: false });
  }
  await overhead;
  huddle.cleanup();
}

/**
 * After the lesson (the blueprint already rolled up on the table top): back down to the huddle, the builder's
 * line, then on to the bridge and the site. Mounted on `hostEl` before `beforeEl` (the stage, under the HUD), so the
 * caller's camera can move the site under it.
 *   tableEl     the worktable backdrop: it tilts away as the drone comes back down;
 *   onCovered() the huddle covers the stage: take the table away and set the site up under it (camera zoomed in);
 *   say(text, options) the builder's line in a speech bubble (resolves when spoken); hush() stops it (Skip);
 *   onSite()    the huddle starts to fade off the site: pull the camera back out.
 */
export async function playWorkshopOutro({ hostEl, beforeEl, tableEl, audio, signal, line, say, hush, onCovered, onSite }) {
  const huddle = mountHuddle({ hostEl, beforeEl, audio, signal, className: 'ws-intro--outro' });
  const { layer, rig, run } = huddle;
  const both = huddle.signal;
  const reduced = prefersReducedMotion();
  let covered = null;
  let sited = false;
  const toSite = () => {
    if (sited) return;
    sited = true;
    layer.classList.add('is-leaving');
    onSite?.();
  };
  try {
    rig.style.transform = reduced ? EYE_LEVEL : OVERHEAD;
    await wait(30, both);
    layer.classList.add('is-on');                     // fades in over the table top
    if (!reduced) {
      // 1. Back out: the push played backwards, the table top easing away under the huddle as it fades in.
      audio?.play?.('whoosh');
      tableEl?.animate([{ transform: 'none', filter: 'none' }, { transform: 'scale(0.86)', filter: 'blur(4px)' }],
        { duration: 1200, easing: 'cubic-bezier(0.6, 0, 0.8, 0.4)', fill: 'forwards' });
      const back = run(rig, [
        { transform: OVERHEAD, filter: 'blur(3px)' },
        { transform: RISING, filter: 'blur(0px)', offset: 0.55 },
        { transform: EYE_LEVEL, filter: 'blur(0px)' },
      ], { duration: BACK_MS, easing: 'cubic-bezier(0.25, 0.6, 0.3, 1)' });
      await Promise.race([wait(1100, both), huddle.aborted]);
      covered = onCovered?.();
      await Promise.race([back, huddle.aborted]);
    } else {
      await wait(800, both);
      covered = onCovered?.();
    }
    await covered;
    // 2. The plan is done: a slow push-in while the builder says so.
    //    A steady push, so the tail is put on his mouth where it is when the bubble comes.
    const talk = reduced ? null : rig.animate([{ transform: EYE_LEVEL }, { transform: pose(0, 0, 0, TALK_ZOOM) }],
      { duration: 5200, easing: 'linear', fill: 'forwards' });
    if (talk) huddle.animations.push(talk);
    const zoomNow = () => (talk ? 1.05 + (TALK_ZOOM - 1.05) * Math.min(1, (talk.currentTime ?? 0) / 5200) : 1);
    await Promise.race([wait(500, both), huddle.aborted]);
    await Promise.race([say?.(line, { ...bubbleAt(SPEAKERS.builder, zoomNow()), speaker: 'builder' }), huddle.aborted]);
    await Promise.race([wait(400, both), huddle.aborted]);
    // 3. On to the bridge: the drone pushes in toward the bridge behind them; halfway, the huddle fades off the
    //    site and the caller's camera pulls back out from its bridge (zoom in, zoom out: one move).
    if (!reduced) {
      audio?.play?.('whoosh');
      layer.classList.add('is-flying');
      const from = pose(0, 0, 0, zoomNow());
      talk.pause();
      const push = run(rig, [
        { transform: from, filter: 'blur(0px)' },
        { transform: AT_BRIDGE, filter: 'blur(2px)' },
      ], { duration: ON_TO_SITE_MS, easing: 'cubic-bezier(0.55, 0, 0.7, 0.45)' });
      await Promise.race([wait(ON_TO_SITE_MS * 0.4, both), huddle.aborted]);
      toSite();
      await Promise.race([push, huddle.aborted]);
    }
  } catch (error) {
    if (!huddle.skipped && signal?.aborted) {
      hush?.();
      huddle.cleanup();
      throw error;
    }
    hush?.();                                          // Skip: the line stops, straight on to the site
  }
  if (!covered) covered = onCovered?.();
  await covered;
  toSite();
  await wait(1100);                                    // the fade (ws-intro.is-leaving)
  huddle.cleanup();
}

function anySignal(signals) {
  const controller = new AbortController();
  for (const s of signals) {
    if (!s) continue;
    if (s.aborted) { controller.abort(); break; }
    s.addEventListener('abort', () => controller.abort(), { once: true });
  }
  return controller.signal;
}
