import { wait, prefersReducedMotion } from '../core/motion.js';

/**
 * The crew's huddle at the site worktable, as short cutscenes on the stage (1920 × 1080 stage px).
 *
 * The way in (playWorkshopIntro):
 *   1. the huddle: one painted scene (Figma AI, assets/images/huddle/scene.webp): the title's crew trio at the site
 *      worktable on the quay, the builder pointing at the blueprint, the navy truss bridge across the canal;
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
/** The builder's line comes from his mouth (stage px, at the huddle's push-in). */
const BUILDER_MOUTH = { x: 958, y: 371 };
const TALK_ZOOM = 1.1;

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

export async function playWorkshopIntro({ hostEl, audio, signal, onOverhead }) {
  const huddle = mountHuddle({ hostEl, audio, signal });
  const { layer, rig, run } = huddle;
  const both = huddle.signal;
  const reduced = prefersReducedMotion();
  let overhead = null;
  try {
    await wait(30, both);
    layer.classList.add('is-on');
    audio?.play?.('whoosh');
    if (reduced) {
      await wait(1600, both);
    } else {
      // 1. The huddle: a slow push-in while they talk the plan through.
      run(rig, [{ transform: pose(0, 0, 0, 1) }, { transform: EYE_LEVEL }], { duration: HUDDLE_MS, easing: 'ease-in-out' });
      await wait(HUDDLE_MS, both);
      // 2. The push: in on the blueprint. Halfway in, the top-down table is already under the cutscene (settling
      //    in), and the cutscene fades off it: one continuous move, never an empty frame.
      audio?.play?.('whoosh');
      layer.classList.add('is-flying');
      const arc = run(rig, [
        { transform: EYE_LEVEL, filter: 'blur(0px)' },
        { transform: RISING, filter: 'blur(0px)', offset: 0.45 },
        { transform: OVERHEAD, filter: 'blur(3px)' },
      ], { duration: ARC_MS, easing: 'cubic-bezier(0.45, 0.05, 0.3, 1)' });
      await Promise.race([wait(ARC_MS * 0.42, both), huddle.aborted]);
      overhead = onOverhead?.({ settle: true });
      layer.classList.add('is-leaving');
      await Promise.race([arc, huddle.aborted]);
    }
  } catch (error) {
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
 *   say(text, anchor) the builder's line in a speech bubble (resolves when spoken); hush() stops it (Skip);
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
    if (!reduced) run(rig, [{ transform: EYE_LEVEL }, { transform: pose(0, 0, 0, TALK_ZOOM) }], { duration: 5200, easing: 'ease-in-out' });
    const mouth = reduced ? BUILDER_MOUTH : {
      x: ORIGIN.x + TALK_ZOOM * (BUILDER_MOUTH.x - ORIGIN.x), y: ORIGIN.y + TALK_ZOOM * (BUILDER_MOUTH.y - ORIGIN.y),
    };
    await Promise.race([wait(500, both), huddle.aborted]);
    await Promise.race([say?.(line, mouth), huddle.aborted]);
    await Promise.race([wait(400, both), huddle.aborted]);
    // 3. On to the bridge: the drone pushes in toward the bridge behind them; halfway, the huddle fades off the
    //    site and the caller's camera pulls back out from its bridge (zoom in, zoom out: one move).
    if (!reduced) {
      audio?.play?.('whoosh');
      layer.classList.add('is-flying');
      const push = run(rig, [
        { transform: pose(0, 0, 0, TALK_ZOOM), filter: 'blur(0px)' },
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
