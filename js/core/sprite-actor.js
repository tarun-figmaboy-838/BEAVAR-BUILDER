import { prefersReducedMotion } from './motion.js';

/**
 * A character drawn from 2 × 2 sprite atlases (built by tools/sprites.py, every frame aligned), stepped the way
 * the game's operator is: frames swap instantly, a pose is a list of frames with their timings.
 *
 *   poses: { name: { sheet, frames: [0, 1, 2], ms: 140 | durations: [..], once: false, next: 'idle' } }
 *
 * Reduced motion: each pose shows its first frame only.
 */
export function createSpriteActor({ hostEl, className = '', sheets, poses, start = 'idle', size, x, y, flip = false }) {
  const el = document.createElement('div');
  el.className = `sprite-actor ${className}`.trim();
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, { width: `${size}px`, height: `${size}px`, left: `${x}px`, top: `${y}px` });
  if (flip) el.style.scale = '-1 1';
  hostEl.appendChild(el);
  let timer = 0;
  let pose = '';
  let step = 0;
  let alive = true;

  function paint(sheet, frame) {
    el.style.backgroundImage = `url("${sheets[sheet]}")`;
    el.style.backgroundPosition = `${(frame % 2) * 100}% ${Math.floor(frame / 2) * 100}%`;
  }
  function tick() {
    if (!alive) return;
    const p = poses[pose];
    paint(p.sheet, p.frames[step % p.frames.length]);
    const ms = p.durations ? p.durations[step % p.durations.length] : (p.ms ?? 160);
    step += 1;
    if (p.once && step >= p.frames.length) {
      timer = setTimeout(() => play(p.next ?? start), ms);
      return;
    }
    timer = setTimeout(tick, ms);
  }
  function play(name) {
    if (!alive || !poses[name]) return;
    clearTimeout(timer);
    pose = name;
    step = 0;
    if (prefersReducedMotion()) {
      paint(poses[name].sheet, poses[name].frames[0]);
      return;
    }
    tick();
  }
  play(start);
  return {
    el,
    play,
    get pose() { return pose; },
    /** Walks / slides to a stage point over `ms` (a CSS transition on left / top). */
    moveTo(nx, ny, ms) {
      el.style.transition = `left ${ms}ms linear, top ${ms}ms linear`;
      el.style.left = `${nx}px`;
      el.style.top = `${ny}px`;
    },
    face(left) { el.style.scale = left ? '-1 1' : ''; },
    destroy() {
      alive = false;
      clearTimeout(timer);
      el.remove();
    },
  };
}

/** Every sheet of a cast, for preloading. */
export function castSources(cast) {
  return Object.values(cast).flatMap((member) => Object.values(member.sheets));
}
