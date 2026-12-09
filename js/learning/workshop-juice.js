/**
 * The lesson's celebrations, kept small and on the spot (research: effects that point at the thing learned help;
 * long decorative ones distract). Everything is Web Animations on plain elements in the board's overlay, so it costs
 * nothing when idle and is skipped under reduced motion.
 *
 *   burst(overlayEl, [x, y])   spot confetti: paper bits, dots and stars thrown out of one point, falling under gravity
 *   rain(overlayEl)            a checkpoint's confetti shower from the top of the board, gone before it reaches the foot
 *   squash(el)                 a press-and-spring on one element (a right answer, a landed card)
 *   streakPitch()              a rising pitch for right answers in a row (reset by a miss)
 */
import { prefersReducedMotion } from '../core/motion.js';

const reduced = () => prefersReducedMotion();
// The game's colours: gold and navy first, then the bright pops the title uses.
const COLORS = ['#ffc83d', '#ffb000', '#2d69ad', '#ffffff', '#43c06b', '#ff7a3d', '#3aa6ff', '#ff5fa2'];
const SHAPES = ['ws-bit--paper', 'ws-bit--paper', 'ws-bit--dot', 'ws-bit--star'];
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

function piece(host, x, y, { colors = COLORS, size = 1 } = {}) {
  const el = document.createElement('i');
  const shape = pick(SHAPES);
  el.className = `ws-bit ${shape}`;
  const w = (shape === 'ws-bit--paper' ? rand(9, 14) : rand(10, 16)) * size;
  const h = (shape === 'ws-bit--paper' ? rand(15, 22) : w) * (shape === 'ws-bit--paper' ? size : 1);
  el.style.cssText = `left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;background:${pick(colors)}`;
  host.appendChild(el);
  return el;
}

/** Spot confetti out of one overlay point. `up` biases the throw upward (0 = all round, 1 = a fountain). */
export function burst(overlayEl, [x, y], { count = 22, spread = 150, up = 0.55, colors, size = 1, duration = 950 } = {}) {
  if (reduced() || !overlayEl) return;
  for (let i = 0; i < count; i += 1) {
    const el = piece(overlayEl, x, y, { colors, size });
    const angle = -Math.PI / 2 + rand(-Math.PI, Math.PI) * (1 - up * 0.55);
    const dist = spread * rand(0.45, 1.1);
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist;
    const spin = rand(-540, 540);
    const ms = duration * rand(0.75, 1.2);
    el.animate([
      { transform: 'translate(-50%, -50%) scale(0.3) rotate(0deg)', opacity: 1 },
      { transform: `translate(calc(-50% + ${(dx * 0.85).toFixed(1)}px), calc(-50% + ${(dy * 0.85).toFixed(1)}px)) scale(1) rotate(${(spin * 0.5).toFixed(0)}deg)`, opacity: 1, offset: 0.35 },
      { transform: `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${(dy + spread * 0.9).toFixed(1)}px)) scale(0.7) rotate(${spin.toFixed(0)}deg)`, opacity: 0 },
    ], { duration: ms, easing: 'cubic-bezier(0.15, 0.75, 0.35, 1)', fill: 'forwards' }).onfinish = () => el.remove();
  }
}

/** Spot confetti centred on an element of the overlay. */
export function burstOn(overlayEl, el, options) {
  if (!el || !overlayEl) return;
  const o = overlayEl.getBoundingClientRect();
  const k = o.width / overlayEl.offsetWidth || 1;
  const r = el.getBoundingClientRect();
  burst(overlayEl, [(r.left + r.width / 2 - o.left) / k, (r.top + r.height / 2 - o.top) / k], options);
}

/** A checkpoint's shower: confetti falls from above the board and fades out before the foot, where the words are. */
export function rain(overlayEl, { count = 70, width = overlayEl?.offsetWidth || 1560, fadeBy = 470, duration = 2200 } = {}) {
  if (reduced() || !overlayEl) return;
  for (let i = 0; i < count; i += 1) {
    const x = rand(20, width - 20);
    const el = piece(overlayEl, x, -30);
    const drift = rand(-90, 90);
    const spin = rand(-720, 720);
    const delay = rand(0, 650);
    el.style.opacity = '0';
    el.animate([
      { transform: 'translate(-50%, 0) rotate(0deg)', opacity: 1 },
      { transform: `translate(calc(-50% + ${(drift * 0.6).toFixed(1)}px), ${(fadeBy * 0.7).toFixed(0)}px) rotate(${(spin * 0.7).toFixed(0)}deg)`, opacity: 1, offset: 0.7 },
      { transform: `translate(calc(-50% + ${drift.toFixed(1)}px), ${fadeBy}px) rotate(${spin.toFixed(0)}deg)`, opacity: 0 },
    ], { duration: duration * rand(0.8, 1.15), delay, easing: 'cubic-bezier(0.3, 0.1, 0.6, 1)', fill: 'forwards' }).onfinish = () => el.remove();
  }
}

/** A right answer's spring: squashes, stretches past, settles (the `scale` property: the element's transform is left alone). */
export function squash(el, { amount = 1 } = {}) {
  if (reduced() || !el?.animate) return;
  const a = 0.1 * amount;
  el.animate([
    { scale: '1 1' }, { scale: `${1 + a} ${1 - a}`, offset: 0.25 }, { scale: `${1 - a * 0.6} ${1 + a * 0.7}`, offset: 0.55 }, { scale: '1 1' },
  ], { duration: 420, easing: 'ease-out' });
}

/** Right answers in a row climb two semitones each (up to seven steps); a miss starts again at the bottom. */
export function createStreak() {
  let run = 0;
  return {
    hit() { run = Math.min(run + 1, 7); return 2 ** ((2 * (run - 1)) / 12); },
    miss() { run = 0; },
    get run() { return run; },
  };
}
