/**
 * City wildlife around the site, pure ambience (no input, no sound, off under reduced motion):
 *  - a dog on each bank's walkway, trotting away into the distance and back, sniffing at each end;
 *  - a mallard family paddling across the far canal behind the bridge, and a pair on the near water now and then;
 *  - the odd fish leaping out of the near water with a splash.
 * Perspective: a point on the water or the quays at screen row y is drawn at depth(y) times its size on the bridge's
 * road (y 665, where the crew stand at their nominal size); everything recedes toward the vanishing point (960, 486).
 * The far animals live in a layer under the bridge (they pass behind deck and truss), the near ones above it.
 */
import { prefersReducedMotion } from '../core/motion.js';

const HORIZON = 486;
const VANISH_X = 960;
const ROAD = 665;
const depth = (y) => (y - HORIZON) / (ROAD - HORIZON);

/** Frame sizes of the strips (art px) and the animals' sizes on the bridge's road (stage px). Full literal paths:
 *  tools/build_dist.py finds every PNG named in the code and ships it as WebP. */
const ART = Object.freeze({
  dogAway: { src: 'assets/images/wildlife/dog-away.png', w: 118, h: 141, frames: 4 },
  dogToward: { src: 'assets/images/wildlife/dog-toward.png', w: 110, h: 157, frames: 4 },
  duck: { src: 'assets/images/wildlife/duck.png', w: 129, h: 71, frames: 2 },
  duckling: { src: 'assets/images/wildlife/duckling.png', w: 100, h: 62, frames: 1 },
  fish: { src: 'assets/images/wildlife/fish.png', w: 98, h: 122, frames: 1 },
});
const SIZE = Object.freeze({ dog: 66 / 141, duck: 62 / 129, duckling: 31 / 100, fish: 42 / 122 });

/** The walkway path (left bank; the right bank is its mirror image): along the quay toward the vanishing point. */
const WALK = Object.freeze({ nearY: 612, farY: 547, nearX: 300, seconds: 13, stepMs: 140 });
const FAR_WATER = Object.freeze({ y: 608, left: 650, right: 1270, speed: 26 });
const NEAR_WATER = Object.freeze({ y: 778, left: 250, right: 1670, speed: 26 });
const PIERS = [345, 960, 1575];

const random = (min, max) => min + Math.random() * (max - min);

function sprite(layer, art, className) {
  const el = document.createElement('div');
  el.className = `wl ${className}`;
  Object.assign(el.style, {
    width: `${art.w}px`, height: `${art.h}px`,
    backgroundImage: `url("${art.src}")`, backgroundSize: `${art.frames * 100}% 100%`,
  });
  layer.appendChild(el);
  return el;
}

/** Bottom-centre anchor at (x, y), uniform scale k, mirrored when flip. */
function place(el, art, x, y, k, flip = false) {
  el.style.transform = `translate(${(x - art.w / 2).toFixed(1)}px, ${(y - art.h).toFixed(1)}px) scale(${(flip ? -k : k).toFixed(4)}, ${k.toFixed(4)})`;
}

function frame(el, art, index) {
  el.style.backgroundPosition = art.frames > 1 ? `${(index / (art.frames - 1)) * 100}% 0` : '0 0';
}

/** A dog on one bank: away (three-quarter back view) to the far end, a sniff, back (front view), a sniff, and so on. */
function createDog(layer, side, startAway) {
  const el = sprite(layer, ART.dogAway, 'wl-dog');
  const zNear = 1 / depth(WALK.nearY);
  const zFar = 1 / depth(WALK.farY);
  const slope = (WALK.nearX - VANISH_X) / (WALK.nearY - HORIZON);
  let away = startAway;
  let progress = startAway ? 0 : 1;          // 0 = near end, 1 = far end
  let pauseUntil = 0;
  let art = null;
  return (now, dt) => {
    if (now >= pauseUntil) {
      progress += (away ? 1 : -1) * dt / (WALK.seconds * 1000);
      if (progress >= 1 || progress <= 0) {
        progress = Math.min(1, Math.max(0, progress));
        away = !away;
        pauseUntil = now + random(1400, 3200);
      }
    }
    const z = zNear + (zFar - zNear) * progress;
    const d = 1 / z;
    const y = HORIZON + d * (ROAD - HORIZON);
    const x = VANISH_X + side * Math.abs(slope) * (y - HORIZON);
    const next = away ? ART.dogAway : ART.dogToward;
    if (next !== art) {
      art = next;
      Object.assign(el.style, { width: `${art.w}px`, height: `${art.h}px`, backgroundImage: `url("${art.src}")`, backgroundSize: `${art.frames * 100}% 100%` });
    }
    const walking = now >= pauseUntil;
    frame(el, art, walking ? Math.floor(now / WALK.stepMs) % art.frames : 0);
    // Both strips are cut at one scale, so one size factor keeps the dog the same size when he turns round.
    // The art heads up-right (away) and down-left (toward): right for the left bank, mirrored for the right bank.
    place(el, art, x, y, SIZE.dog * d, side > 0);
  };
}

/**
 * A mallard and her ducklings in a line, paddling from bank to bank on one row of water, resting at each side.
 * They fade in and out at the banks (as if from behind the quay corners).
 */
function createDuckFamily(layer, water, ducklings, { restMs = [3000, 6000], startLeft = true, firstDelay = 0 } = {}) {
  const d = depth(water.y);
  const mother = sprite(layer, ART.duck, 'wl-duck');
  const young = Array.from({ length: ducklings }, () => sprite(layer, ART.duckling, 'wl-duck wl-duck--young'));
  const spacing = 52 * d;
  let goingRight = startLeft;
  let x = startLeft ? water.left : water.right;
  let restUntil = performance.now() + firstDelay;
  let quackUntil = 0;
  let nextQuack = performance.now() + random(3000, 7000);
  const fade = (px) => Math.max(0, Math.min(1, Math.min(px - water.left + 40, water.right + 40 - px) / 60));
  return (now, dt) => {
    if (now >= restUntil) {
      x += (goingRight ? 1 : -1) * water.speed * d * dt / 1000;
      const end = goingRight ? water.right + (ducklings + 1) * spacing : water.left - (ducklings + 1) * spacing;
      if (goingRight ? x >= end : x <= end) {
        goingRight = !goingRight;
        restUntil = now + random(...restMs);
      }
    }
    if (now >= nextQuack) { quackUntil = now + 320; nextQuack = now + random(4000, 9000); }
    const flip = !goingRight;
    const bob = Math.sin(now / 420) * 0.9 * d;
    mother.style.opacity = fade(x).toFixed(2);
    frame(mother, ART.duck, now < quackUntil ? 1 : 0);
    place(mother, ART.duck, x, water.y + bob, SIZE.duck * d, flip);
    young.forEach((el, i) => {
      const yx = x - (goingRight ? 1 : -1) * spacing * (i + 1);
      const ybob = Math.sin(now / 300 + i * 1.7) * 0.8 * d;
      el.style.opacity = fade(yx).toFixed(2);
      place(el, ART.duckling, yx, water.y + ybob, SIZE.duckling * d, flip);
    });
  };
}

/** A ring spreading on the water and a few drops. */
function splash(layer, x, y, d) {
  const ring = document.createElement('i');
  ring.className = 'wl-ring';
  Object.assign(ring.style, { left: `${x}px`, top: `${y}px`, width: `${46 * d}px`, height: `${12 * d}px` });
  layer.appendChild(ring);
  setTimeout(() => ring.remove(), 900);
  for (let i = 0; i < 4; i += 1) {
    const drop = document.createElement('i');
    drop.className = 'fx-drop wl-drop';
    drop.style.left = `${x + random(-10, 10) * d}px`;
    drop.style.top = `${y - 4}px`;
    drop.style.setProperty('--dx', `${random(-18, 18) * d}px`);
    layer.appendChild(drop);
    setTimeout(() => drop.remove(), 800);
  }
}

/** Every so often a fish leaps out of the near water: up in an arc, over, and back in. */
function scheduleFish(layer) {
  const leap = () => {
    if (!document.hidden && layer.isConnected) {
      let x;
      do { x = random(300, 1620); } while (PIERS.some((px) => Math.abs(px - x) < 80));
      const y = random(772, 860);
      const d = depth(y);
      const k = SIZE.fish * d;
      const dir = Math.random() < 0.5 ? 1 : -1;
      const el = sprite(layer, ART.fish, 'wl-fish');
      const reach = 64 * d * dir;
      const rise = 74 * d;
      const at = (dx, dy, deg, opacity) => ({
        transform: `translate(${(x + dx - ART.fish.w / 2).toFixed(1)}px, ${(y + dy - ART.fish.h / 2).toFixed(1)}px) rotate(${deg * dir}deg) scale(${(k * dir).toFixed(4)}, ${k.toFixed(4)})`,
        opacity,
      });
      el.style.transformOrigin = '50% 50%';
      const ms = 820;
      el.animate([at(0, 10 * d, -40, 0), at(reach * 0.2, -rise * 0.7, -25, 1), at(reach * 0.5, -rise, 5, 1), at(reach * 0.8, -rise * 0.65, 35, 1), at(reach, 8 * d, 55, 0)],
        { duration: ms, easing: 'linear' }).onfinish = () => el.remove();
      splash(layer, x, y, d);
      setTimeout(() => splash(layer, x + reach, y, d), ms - 80);
    }
    setTimeout(leap, random(6000, 13000));
  };
  setTimeout(leap, random(2500, 5000));
}

export function buildWildlife({ bridgeEl }) {
  if (prefersReducedMotion()) return;
  const far = document.createElement('div');
  far.className = 'wildlife wildlife--far';
  far.setAttribute('aria-hidden', 'true');
  const near = document.createElement('div');
  near.className = 'wildlife wildlife--near';
  near.setAttribute('aria-hidden', 'true');
  bridgeEl.before(far);
  bridgeEl.after(near);

  const actors = [
    createDog(far, -1, true),
    createDog(far, 1, false),
    createDuckFamily(far, FAR_WATER, 3, { startLeft: true }),
    createDuckFamily(near, NEAR_WATER, 1, { startLeft: false, restMs: [18000, 32000], firstDelay: 9000 }),
  ];
  scheduleFish(near);
  let last = performance.now();
  const tick = (now) => {
    const dt = Math.min(100, now - last);
    last = now;
    if (!document.hidden) actors.forEach((step) => step(now, dt));
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
