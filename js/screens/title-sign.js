import { prefersReducedMotion } from '../core/motion.js';
import { burst } from '../learning/workshop-juice.js';

/**
 * The title sign (Figma AI: BRIDGE BUILDER on a riveted navy girder under a camelback truss) is set down on the bare
 * bridge deck like a steel section lowered far too fast. A slide-whistle fall; the left end hits the deck first (clang),
 * the sign tips and the right end slams down (a bigger clang, dust off the deck, sparks, the view shakes); it squashes,
 * hops and rocks still with a rattle of bolts. A tap on it makes it hop and land again: that tap is also the gesture
 * browsers wait for before any sound, so the clang is heard even where the first drop had to be silent.
 *
 * Only transform and opacity move, timed in ms (Web Animations); `stop()` cancels every animation and timer.
 * With reduced motion the sign simply fades in, and a tap does nothing.
 *
 * Markup: <h1 class="title-mark"> (falls and tips about its bottom-left corner) > .title-mark__body (squashes and rocks
 * about its foot) > img. The scene element hosts the dust puffs and takes the shake.
 */
const FALL_MS = 480;              // from out of view until the left end touches the deck
const TIP_MS = 220;               // the right end coming down after it
const LANDED_MS = FALL_MS + TIP_MS;
const SETTLE_MS = 1500;           // squash, hop, rock, still
const DROP_PX = 640;
const TILT_DEG = -5;              // right end up while it falls
const SPARKS = ['#ffd34d', '#ffe9a6', '#ffffff', '#ffb000'];

/** One transform list for every keyframe, so each step interpolates cleanly. */
const pose = (y = 0, turn = 0, sx = 1, sy = 1) => `translateY(${y}px) rotate(${turn}deg) scale(${sx}, ${sy})`;

export function createTitleSign({ markEl, sceneEl, audio }) {
  const body = markEl.querySelector('.title-mark__body');
  const running = new Set();
  const timers = new Set();
  let busy = false;

  const track = (animation) => {
    running.add(animation);
    const forget = () => running.delete(animation);
    animation.finished.then(forget, forget);
    return animation;
  };
  const later = (ms, run) => {
    const id = setTimeout(() => { timers.delete(id); run(); }, ms);
    timers.add(id);
  };
  const sound = (name, options) => audio?.play?.(name, options);

  /** Where the sign meets the deck (scene px): its two ends and its middle. */
  function feet() {
    const x = markEl.offsetLeft;
    const y = markEl.offsetTop + markEl.offsetHeight - 4;
    const w = markEl.offsetWidth;
    return { left: [x + w * 0.05, y], right: [x + w * 0.95, y], middle: [x + w * 0.5, y] };
  }

  /** Concrete dust kicked off the deck: soft puffs rolling out sideways and up, then gone. */
  function dust([x, y], { count = 6, reach = 120, size = 1 } = {}) {
    for (let i = 0; i < count; i += 1) {
      const puff = document.createElement('span');
      puff.className = 'title-dust';
      puff.style.left = `${x}px`;
      puff.style.top = `${y}px`;
      sceneEl.appendChild(puff);
      const side = i % 2 ? 1 : -1;
      const dx = side * reach * (0.35 + Math.random() * 0.75);
      const dy = -reach * (0.12 + Math.random() * 0.35);
      const grow = size * (1.3 + Math.random() * 1.1);
      const ms = 620 + Math.random() * 380;
      track(puff.animate([
        { transform: 'translate(0, 0) scale(0.35)', opacity: 0.95 },
        { transform: `translate(${dx * 0.7}px, ${dy * 0.6}px) scale(${grow * 0.8})`, opacity: 0.75, offset: 0.4 },
        { transform: `translate(${dx}px, ${dy}px) scale(${grow})`, opacity: 0 },
      ], { duration: ms, easing: 'cubic-bezier(0.15, 0.7, 0.3, 1)', fill: 'forwards' })).finished.then(() => puff.remove(), () => puff.remove());
    }
  }

  /** The view jolts with the impact and settles (scaled a touch so its edges never show). */
  function shake(px) {
    track(sceneEl.animate([
      { transform: 'translate(0, 0) scale(1.012)' },
      { transform: `translate(${-px * 0.6}px, ${px}px) scale(1.012)` },
      { transform: `translate(${px * 0.5}px, ${-px * 0.55}px) scale(1.012)` },
      { transform: `translate(${-px * 0.3}px, ${px * 0.3}px) scale(1.012)` },
      { transform: 'translate(0, 0) scale(1.012)' },
      { transform: 'none' },
    ], { duration: 300, easing: 'ease-out' }));
  }

  /** The landing of the right end: the big clang and everything that comes with it. */
  function slam(strength = 1) {
    const at = feet();
    sound('signClang', { size: strength });
    dust(at.right, { count: 7, reach: 150 * strength, size: strength });
    dust(at.middle, { count: 4, reach: 110 * strength, size: 0.8 * strength });
    burst(sceneEl, at.right, { count: Math.round(9 * strength), spread: 110, up: 0.85, size: 0.55, duration: 650, colors: SPARKS });
    shake(9 * strength);
  }

  return {
    /** The entrance, `delay` ms after the title appears. Resolves when the sign is still. */
    drop({ delay = 300 } = {}) {
      if (prefersReducedMotion()) {
        track(markEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay, fill: 'backwards' }));
        return;
      }
      busy = true;
      track(markEl.animate([
        { transform: `translateY(${-DROP_PX}px) rotate(${TILT_DEG}deg)`, easing: 'cubic-bezier(0.55, 0, 0.9, 0.45)' },   // gravity
        { transform: `translateY(0) rotate(${TILT_DEG}deg)`, offset: FALL_MS / LANDED_MS, easing: 'cubic-bezier(0.6, 0, 1, 0.6)' },
        { transform: 'translateY(0) rotate(0deg)' },
      ], { duration: LANDED_MS, delay, fill: 'backwards' }));
      const k = (ms) => ms / SETTLE_MS;
      track(body.animate([
        { transform: pose(0, 0, 0.97, 1.05) },                                                      // stretched by the fall
        { transform: pose(0, 0, 0.97, 1.05), offset: k(FALL_MS) },
        { transform: pose(0, 0, 1.01, 0.97), offset: k(FALL_MS + 50) },                              // first knock
        { transform: pose(0, 0, 1, 1), offset: k(LANDED_MS) },
        { transform: pose(0, 0, 1.06, 0.86), offset: k(LANDED_MS + 60), easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' },   // squash
        { transform: pose(-30, 0, 0.98, 1.04), offset: k(LANDED_MS + 200), easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)' }, // hop
        { transform: pose(0, 0, 1.03, 0.95), offset: k(LANDED_MS + 320), easing: 'ease-out' },                         // down again
        { transform: pose(0, 1.4, 1, 1), offset: k(LANDED_MS + 420), easing: 'ease-in-out' },                          // rocks
        { transform: pose(0, -1, 1, 1), offset: k(LANDED_MS + 530), easing: 'ease-in-out' },
        { transform: pose(0, 0.5, 1, 1), offset: k(LANDED_MS + 630), easing: 'ease-in-out' },
        { transform: pose(0, -0.2, 1, 1), offset: k(LANDED_MS + 720), easing: 'ease-in-out' },
        { transform: pose(0, 0, 1, 1) },
      ], { duration: SETTLE_MS, delay, fill: 'backwards' }));
      later(delay, () => sound('signFall', { seconds: FALL_MS / 1000 }));
      later(delay + FALL_MS, () => {
        sound('signClang', { size: 0.55 });
        dust(feet().left, { count: 5, reach: 95, size: 0.8 });
        shake(3);
      });
      later(delay + LANDED_MS, () => slam(1));
      later(delay + LANDED_MS + 320, () => sound('signRattle'));
      later(delay + SETTLE_MS, () => { busy = false; });
    },
    /** A tap: the sign hops and lands again, with its clang. */
    hop() {
      if (busy || prefersReducedMotion()) return;
      busy = true;
      audio?.unlock?.();
      track(body.animate([
        { transform: pose(0, 0, 1, 1) },
        { transform: pose(0, 0, 1.05, 0.9), offset: 0.14, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' },      // crouch
        { transform: pose(-70, -2, 0.97, 1.05), offset: 0.46, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)' },  // up
        { transform: pose(0, 0, 1.06, 0.88), offset: 0.7, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' },      // down
        { transform: pose(-10, 0.6, 0.99, 1.02), offset: 0.84, easing: 'ease-in-out' },
        { transform: pose(0, 0, 1, 1) },
      ], { duration: 720 }));
      later(504, () => slam(0.7));
      later(720, () => { busy = false; });
    },
    /** Cancels every animation and timer (Play, or leaving the title). */
    stop() {
      for (const id of timers) clearTimeout(id);
      timers.clear();
      for (const animation of [...running]) animation.cancel();
      running.clear();
      for (const puff of sceneEl.querySelectorAll('.title-dust')) puff.remove();
      busy = true;
    },
  };
}
