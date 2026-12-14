import { prefersReducedMotion } from '../core/motion.js';

/** The lesson's hand (js/learning/workshop-widgets.js in the lesson), so both show a hint the same way. */
const HAND_SVG = `<svg class="ghost-hand__svg" viewBox="-4 -4 76 90" aria-hidden="true"><path d="M20 7c0-3.6 2.9-6.5 6.5-6.5S33 3.4 33 7v25.5l3.4-1.3c3.2-1.2 6.8.3 8.1 3.4l.3.7 2.7-1c3.2-1.1 6.7.4 8 3.6l.4 1 2-.6c3.3-1 6.8.8 7.8 4.1.2.7.3 1.4.3 2.1V58c0 11.6-9.4 21-21 21h-6.4c-7.8 0-15-4.3-18.6-11.3L2.6 47.4c-1.6-3.1-.4-6.9 2.7-8.5 2.8-1.5 6.2-.7 8.1 1.8L20 49V7z" fill="#F7F1E4" stroke="#233F54" stroke-width="3.2" stroke-linejoin="round"/><path d="M33 33v12M45 35v10M55 38v8" stroke="#233F54" stroke-width="2.6" stroke-linecap="round" opacity=".55"/></svg>`;

/**
 * The ghost hand: a see-through hand that shows which control to use. It comes in over the key, presses it (a tap
 * for PICK or DROP; a press held for a move, as the crane needs), then lifts away. While its finger is down, the
 * key's cap goes down too. It never presses anything for real: it is drawn over the control and takes no input.
 */
export function createGhostHand() {
  const root = document.createElement('div');
  root.className = 'ghost-hand';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = HAND_SVG;
  let anim = null;
  let target = null;
  let timers = [];

  function stop() {
    anim?.cancel();
    anim = null;
    timers.forEach(clearTimeout);
    timers = [];
    target?.classList.remove('is-ghost-target', 'is-ghost-press');
    target = null;
    root.remove();
  }

  /** Show the gesture once on `el`: `hold` keeps the finger down (a move), else two taps (PICK, DROP). */
  function show(el, { hold = false } = {}) {
    stop();
    if (!el || prefersReducedMotion()) return;
    target = el;
    el.classList.add('is-ghost-target');
    el.appendChild(root);
    const away = { transform: 'translate(46px, 60px) scale(1.06)', opacity: 0 };
    const over = { transform: 'translate(0, 0) scale(1)', opacity: 0.92 };
    const down = { transform: 'translate(0, 6px) scale(0.94)', opacity: 0.92 };
    const frames = hold
      ? [{ ...away, offset: 0 }, { ...over, offset: 0.18 }, { ...down, offset: 0.26 }, { ...down, offset: 0.78 }, { ...over, offset: 0.84 }, { ...away, offset: 1 }]
      : [{ ...away, offset: 0 }, { ...over, offset: 0.2 }, { ...down, offset: 0.28 }, { ...over, offset: 0.38 }, { ...down, offset: 0.5 }, { ...over, offset: 0.6 }, { ...away, offset: 1 }];
    const duration = hold ? 2200 : 1800;
    const presses = hold ? [[0.26, 0.78]] : [[0.28, 0.38], [0.5, 0.6]];
    presses.forEach(([on, off]) => {
      timers.push(setTimeout(() => el.classList.add('is-ghost-press'), on * duration));
      timers.push(setTimeout(() => el.classList.remove('is-ghost-press'), off * duration));
    });
    anim = root.animate(frames, { duration, easing: 'ease-in-out', fill: 'forwards' });
    anim.finished.then(() => { if (target === el) stop(); }).catch(() => {});
  }

  return { show, stop };
}
