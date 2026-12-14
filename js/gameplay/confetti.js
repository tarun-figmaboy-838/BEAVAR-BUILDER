/**
 * Spot confetti for the title (title-screen.js, title-sign.js): paper bits, dots and stars thrown out of one point,
 * falling under gravity. Web Animations on plain elements, so it costs nothing when idle; skipped under reduced
 * motion. Styles: .confetti-bit in styles/gameplay.css.
 */
import { prefersReducedMotion } from '../core/motion.js';

// The game's colours: gold and navy first, then the bright pops the title uses.
const COLORS = ['#ffc83d', '#ffb000', '#2d69ad', '#ffffff', '#43c06b', '#ff7a3d', '#3aa6ff', '#ff5fa2'];
const SHAPES = ['confetti-bit--paper', 'confetti-bit--paper', 'confetti-bit--dot', 'confetti-bit--star'];
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

function piece(host, x, y, { colors = COLORS, size = 1 } = {}) {
  const el = document.createElement('i');
  const shape = pick(SHAPES);
  el.className = `confetti-bit ${shape}`;
  const paper = shape === 'confetti-bit--paper';
  const w = (paper ? rand(9, 14) : rand(10, 16)) * size;
  const h = (paper ? rand(15, 22) : w) * (paper ? size : 1);
  el.style.cssText = `left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;background:${pick(colors)}`;
  host.appendChild(el);
  return el;
}

/** Spot confetti out of one point of `hostEl`. `up` biases the throw upward (0 = all round, 1 = a fountain). */
export function burst(hostEl, [x, y], { count = 22, spread = 150, up = 0.55, colors, size = 1, duration = 950 } = {}) {
  if (prefersReducedMotion() || !hostEl) return;
  for (let i = 0; i < count; i += 1) {
    const el = piece(hostEl, x, y, { colors, size });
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
