/**
 * City wildlife around the site, pure ambience (no input, no sound, off under reduced motion):
 *  - a dog on each bank's walkway, trotting away into the distance and back, pausing at each end;
 *  - a mallard family paddling laps of the far canal behind the bridge, turning round short of the walls, and a
 *    pair on the near water now and then, slipping in and out from behind the stone quay blocks;
 *  - the odd fish leaping out of the near water with a splash;
 *  - a far flock of pigeons crossing the sky now and then;
 *  - two pigeons that live on the crane: they sit on the cab roof and on the jib's lower beam, peck and turn round,
 *    flap off when the trolley comes near or the jib swings out, and land again somewhere safe.
 * Perspective: a point on the water or the quays at screen row y is drawn at depth(y) times its size on the bridge's
 * road (y 665, where the crew stand at their nominal size); everything recedes toward the vanishing point (960, 486).
 * Layers: the far animals and the flock sit over the moving water (its canvas) and under the bridge, so they pass
 * behind deck, piers and truss; the near water's animals sit over the bridge, cut off at the quay blocks' faces; the
 * crane's pigeons are the crane layer's last child, so they sit on the crane and hide with it.
 */
import { prefersReducedMotion } from '../core/motion.js';
import { PIER_LAYOUT } from '../data/layout.js';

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
  /** tools/make_bird_sprites.py: every frame has its anchor (between the feet, or where they would be in flight)
   *  on the same point of the cell, (ax, ay). */
  pigeon: { src: 'assets/images/wildlife/pigeon.png', w: 108, h: 117, frames: 6, ax: 63.6, ay: 112.4 },
});
const SIZE = Object.freeze({ dog: 66 / 141, duck: 62 / 129, duckling: 31 / 100, fish: 42 / 122, pigeon: 0.56 });
const POSE = Object.freeze({ perched: 0, pecking: 1, landing: 2, up: 3, glide: 4, down: 5 });
const FLAP = Object.freeze([POSE.up, POSE.glide, POSE.down, POSE.glide]);

/** The walkway path (left bank; the right bank is its mirror image): along the quay toward the vanishing point. */
const WALK = Object.freeze({ nearY: 612, farY: 547, nearX: 300, seconds: 13, stepMs: 140 });
/** The far canal: laps out along one lane and back along a nearer one, with a tight turn short of each wall. */
const FAR_WATER = Object.freeze({ y: 604, laneGap: 12, left: 692, right: 1228, turnX: 14, speed: 26 });
/** The near water between the stone quay blocks, whose inner faces stand at x 224 and 1696. */
const NEAR_WATER = Object.freeze({ y: 778, left: 224, right: 1696, speed: 26 });
const PIERS = PIER_LAYOUT.xs;
/** Where the crane's pigeons can sit (stage px, the feet's line): the cab roof, and the jib's lower beam. */
const ROOF_Y = 132;
const JIB_Y = 91;
const PERCHES = Object.freeze([
  { x: 92, y: ROOF_Y, jib: false }, { x: 214, y: ROOF_Y, jib: false },
  ...[360, 540, 720, 900, 1080, 1260, 1440, 1620].map((x) => ({ x, y: JIB_Y, jib: true })),
]);
const TROLLEY_SCARE = 230;   // a bird on the jib leaves when the trolley's centre comes this close
const TROLLEY_CLEAR = 330;   // and only lands on the jib this far from it
const FLIGHT_SPEED = 380;    // px per second along the way

const random = (min, max) => min + Math.random() * (max - min);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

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

/** A pigeon at its anchor (x, y), scale k, facing right (face 1) or left (-1), on a pose of the strip. */
function pigeon(layer, className) {
  const el = sprite(layer, ART.pigeon, `wl-bird ${className}`);
  el.style.transformOrigin = `${ART.pigeon.ax}px ${ART.pigeon.ay}px`;
  let shown = -1;
  return {
    el,
    draw(x, y, k, face, pose) {
      el.style.transform = `translate(${(x - ART.pigeon.ax).toFixed(1)}px, ${(y - ART.pigeon.ay).toFixed(1)}px) scale(${(face * k).toFixed(4)}, ${k.toFixed(4)})`;
      if (pose !== shown) { shown = pose; frame(el, ART.pigeon, pose); }
    },
  };
}

/** A dog on one bank: away (three-quarter back view) to the far end, a pause, back (front view), a pause, and so on. */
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

/** A mallard and her ducklings; draw() puts each at its point ({ x, y, dir }) on the water, bobbing. */
function duckFamily(layer, ducklings) {
  const mother = sprite(layer, ART.duck, 'wl-duck');
  const young = Array.from({ length: ducklings }, () => sprite(layer, ART.duckling, 'wl-duck wl-duck--young'));
  let quackUntil = 0;
  let nextQuack = performance.now() + random(3000, 7000);
  return {
    count: ducklings,
    draw(now, lead, trail) {
      if (now >= nextQuack) { quackUntil = now + 320; nextQuack = now + random(4000, 9000); }
      const d = depth(lead.y);
      frame(mother, ART.duck, now < quackUntil ? 1 : 0);
      place(mother, ART.duck, lead.x, lead.y + Math.sin(now / 420) * 0.9 * d, SIZE.duck * d, lead.dir < 0);
      young.forEach((el, i) => {
        const p = trail[i];
        const dy = depth(p.y);
        place(el, ART.duckling, p.x, p.y + Math.sin(now / 300 + i * 1.7) * 0.8 * dy, SIZE.duckling * dy, p.dir < 0);
      });
    },
  };
}

/**
 * The far family's laps: out along the far lane, a tight half-turn short of the wall, back along a nearer lane,
 * a half-turn at the other end, and round again; a rest after each turn. The ducklings follow her own track, so they
 * swing round the turns behind her instead of vanishing into the walls.
 */
function createDuckLaps(layer, water, ducklings) {
  const family = duckFamily(layer, ducklings);
  const ry = water.laneGap / 2;
  const yc = water.y + ry;
  const straight = water.right - water.left;
  const turn = Math.PI * Math.sqrt((water.turnX ** 2 + ry ** 2) / 2);
  const lap = 2 * (straight + turn);
  /** The point s px round the lap (0 = the far lane's left end), with its heading. */
  const at = (s) => {
    let t = ((s % lap) + lap) % lap;
    if (t < straight) return { x: water.left + t, y: water.y, dir: 1 };
    t -= straight;
    if (t < turn) {
      const a = -Math.PI / 2 + Math.PI * (t / turn);
      return { x: water.right + water.turnX * Math.cos(a), y: yc + ry * Math.sin(a), dir: a < 0 ? 1 : -1 };
    }
    t -= turn;
    if (t < straight) return { x: water.right - t, y: water.y + water.laneGap, dir: -1 };
    t -= straight;
    const a = Math.PI / 2 + Math.PI * (t / turn);
    return { x: water.left + water.turnX * Math.cos(a), y: yc + ry * Math.sin(a), dir: a < Math.PI ? -1 : 1 };
  };
  const spacing = 52 * depth(water.y);
  let s = spacing * (ducklings + 1) + 30;
  let restUntil = 0;
  let restAt = straight + turn;              // the end of the next turn
  return (now, dt) => {
    if (now >= restUntil) {
      s += water.speed * depth(water.y) * dt / 1000;
      if (s >= restAt) {
        restUntil = now + random(2500, 6000);
        restAt += straight + turn;
      }
    }
    family.draw(now, at(s), Array.from({ length: ducklings }, (_, i) => at(s - spacing * (i + 1))));
  };
}

/**
 * The near pair: they swim out from behind one quay block, across the canal and in behind the other, wait out of
 * sight, and come back. The layer is cut off at the blocks' faces, so they pass behind the stone.
 */
function createDuckCrossing(layer, water, ducklings, { restMs, firstDelay }) {
  const family = duckFamily(layer, ducklings);
  const d = depth(water.y);
  const spacing = 52 * d;
  const half = (ART.duck.w * SIZE.duck * d) / 2 + 6;
  let dir = -1;
  let x = water.right + half;                  // just out of sight behind the right-hand block
  let restUntil = performance.now() + firstDelay;
  return (now, dt) => {
    if (now >= restUntil) {
      x += dir * water.speed * d * dt / 1000;
      const lastX = x - dir * spacing * ducklings;
      if (dir < 0 ? lastX + half <= water.left : lastX - half >= water.right) {
        dir = -dir;                            // turn round out of sight, and wait
        x = dir > 0 ? water.left - half : water.right + half;
        restUntil = now + random(...restMs);
      }
    }
    const trail = Array.from({ length: ducklings }, (_, i) => ({ x: x - dir * spacing * (i + 1), y: water.y, dir }));
    family.draw(now, { x, y: water.y, dir }, trail);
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

/** Wing beats: each bird has its own beat length and phase, and glides now and then. */
function wings(now, bird) {
  if (now < bird.glideUntil) return POSE.glide;
  if (now >= bird.nextGlide) {
    bird.glideUntil = now + random(450, 1000);
    bird.nextGlide = bird.glideUntil + random(1800, 4200);
  }
  return FLAP[Math.floor((now + bird.phase) / bird.beatMs) % FLAP.length];
}

/** Now and then a small far flock crosses the sky, out of step and loosely spaced, behind the crane and the bridge. */
function createFlock(layer) {
  let birds = [];
  let next = performance.now() + random(4000, 8000);
  const launch = (now) => {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const y = random(150, 300);
    const speed = random(105, 145);
    const k = random(0.17, 0.23);
    return Array.from({ length: Math.floor(random(3, 6)) }, (_, i) => {
      const lag = i === 0 ? 0 : i * random(28, 46);
      return {
        body: pigeon(layer, 'wl-bird--far'),
        x: dir > 0 ? -70 - lag : 1990 + lag,
        y: y + (i === 0 ? 0 : random(-24, 24)),
        dir, speed: speed * random(0.94, 1.06), k: k * random(0.88, 1.1),
        beatMs: random(68, 92), phase: random(0, 400), glideUntil: 0, nextGlide: now + random(800, 3000),
      };
    });
  };
  return (now, dt) => {
    if (!birds.length) {
      if (now >= next) birds = launch(now);
      return;
    }
    birds.forEach((b) => {
      b.x += b.dir * b.speed * dt / 1000;
      const pose = wings(now, b);
      const lift = pose === POSE.glide ? 0 : Math.sin((now + b.phase) / b.beatMs * Math.PI / 2) * 1.5;
      b.body.draw(b.x, b.y + lift, b.k, b.dir, pose);
    });
    const gone = birds.filter((b) => (b.dir > 0 ? b.x > 2000 : b.x < -80));
    if (gone.length === birds.length) {
      birds.forEach((b) => b.body.el.remove());
      birds = [];
      next = now + random(14000, 30000);
    }
  };
}

/**
 * The crane's pigeons. Each sits on a perch (pecking, turning round), leaves when the trolley comes near or the jib
 * swings out over the bridge (or just because, after a while), and flies an arc to a free perch that is safe, or off
 * the screen to come back later. `taken` holds the perches sat on or flown to, so two birds never share one.
 */
function createCranePigeon(layer, taken, craneProbe, startPerch) {
  const body = pigeon(layer, 'wl-bird--crane');
  const k = SIZE.pigeon;
  const bird = { beatMs: 72, phase: random(0, 300), glideUntil: 0, nextGlide: Infinity };
  let mode = 'perched';
  let perch = startPerch;
  let x = PERCHES[perch].x;
  let y = PERCHES[perch].y;
  let face = Math.random() < 0.5 ? 1 : -1;
  let flight = null;
  let peckUntil = 0;
  let nextPeck = 0;
  let nextTurn = 0;
  let leaveAt = 0;
  let returnAt = 0;
  taken.add(perch);

  const crane = () => craneProbe() || { x: Infinity, depth: 0 };
  const safe = (i) => !PERCHES[i].jib || (crane().depth < 0.01 && Math.abs(crane().x - PERCHES[i].x) > TROLLEY_CLEAR);
  const scared = (i) => PERCHES[i].jib && (crane().depth > 0.005 || Math.abs(crane().x - PERCHES[i].x) < TROLLEY_SCARE);
  const choose = (fromX) => {
    const free = PERCHES.map((_, i) => i).filter((i) => !taken.has(i) && safe(i) && Math.abs(PERCHES[i].x - fromX) > 90);
    return free.length ? pick(free) : null;
  };
  const settle = (now) => {
    peckUntil = 0;
    nextPeck = now + random(1500, 4500);
    nextTurn = now + random(4000, 10000);
    leaveAt = now + random(14000, 30000);
  };
  /** An arc from here to (tx, ty), rising above both ends, a little longer for a longer way. */
  const fly = (now, target, tx, ty) => {
    const dist = Math.hypot(tx - x, ty - y);
    flight = {
      x0: x, y0: y, x1: tx, y1: ty, target,
      cx: (x + tx) / 2, cy: Math.max(-30, Math.min(y, ty) - 50 - dist * 0.18),
      t0: now, ms: Math.max(900, (dist * 1.15 / FLIGHT_SPEED) * 1000), replanAt: now + 400,
    };
    mode = 'flying';
  };
  const leave = (now) => {
    taken.delete(perch);
    perch = -1;
    const target = Math.random() < 0.6 ? choose(x) : null;
    if (target !== null) {
      taken.add(target);
      fly(now, target, PERCHES[target].x, PERCHES[target].y);
    } else {
      fly(now, null, x < 960 ? -90 : 2010, random(30, 200));   // off the nearer side of the screen
    }
  };
  settle(performance.now());

  return (now) => {
    if (mode === 'perched') {
      if (scared(perch) || now >= leaveAt) leave(now);
      else {
        if (now >= nextPeck) { peckUntil = now + random(260, 420); nextPeck = now + random(2200, 6000); }
        if (now >= nextTurn) { face = -face; nextTurn = now + random(4000, 11000); }
        body.draw(x, y, k, face, now < peckUntil ? POSE.pecking : POSE.perched);
        return;
      }
    }
    if (mode === 'away') {
      if (now < returnAt) return;
      const target = choose(960);
      if (target === null) { returnAt = now + 3000; return; }
      taken.add(target);
      x = Math.random() < 0.5 ? -90 : 2010;
      y = random(30, 200);
      body.el.style.opacity = '';
      fly(now, target, PERCHES[target].x, PERCHES[target].y);
    }
    // Flying. A perch the trolley has come to is given up for another, from wherever the bird is now.
    const f = flight;
    if (f.target !== null && now >= f.replanAt && !safe(f.target)) {
      taken.delete(f.target);
      const target = choose(x);
      if (target !== null) taken.add(target);
      if (target !== null) fly(now, target, PERCHES[target].x, PERCHES[target].y);
      else fly(now, null, x < 960 ? -90 : 2010, random(30, 200));
      return;
    }
    const t = Math.min(1, (now - f.t0) / f.ms);
    const u = 0.5 - Math.cos(Math.PI * t) / 2;            // eases off the perch and into the landing
    const v = 1 - u;
    x = v * v * f.x0 + 2 * v * u * f.cx + u * u * f.x1;
    y = v * v * f.y0 + 2 * v * u * f.cy + u * u * f.y1;
    const heading = 2 * v * (f.cx - f.x0) + 2 * u * (f.x1 - f.cx);
    if (Math.abs(heading) > 1) face = heading > 0 ? 1 : -1;
    const left = f.ms * (1 - t);
    let pose;
    if (now - f.t0 < 150) pose = POSE.landing;                       // the spring off the perch, wings up
    else if (f.target !== null && left < 260) pose = POSE.landing;  // wings up, feet forward, to land
    else pose = wings(now, bird);
    body.draw(x, y, k, face, pose);
    if (t < 1) return;
    if (f.target !== null) {
      mode = 'perched';
      perch = f.target;
      settle(now);
    } else {
      mode = 'away';
      body.el.style.opacity = '0';
      returnAt = now + random(6000, 16000);
    }
  };
}

/** Builds the wildlife; returns { watchCrane(probe) } to seat the crane's pigeons once the crane is built. */
export function buildWildlife({ bridgeEl }) {
  if (prefersReducedMotion()) return null;
  const layer = (name) => {
    const el = document.createElement('div');
    el.className = `wildlife wildlife--${name}`;
    el.setAttribute('aria-hidden', 'true');
    return el;
  };
  const far = layer('far');
  const near = layer('near');
  bridgeEl.before(far);
  bridgeEl.after(near);

  const actors = [
    createFlock(far),
    createDog(far, -1, true),
    createDog(far, 1, false),
    createDuckLaps(far, FAR_WATER, 3),
    createDuckCrossing(near, NEAR_WATER, 1, { restMs: [18000, 32000], firstDelay: 9000 }),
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

  return {
    /** probe() → the crane's { x, depth } (crane-controller.js position). Call once the crane and its operator are built. */
    watchCrane(craneEl, probe) {
      const perched = layer('crane');
      craneEl.appendChild(perched);
      const taken = new Set();
      actors.push(createCranePigeon(perched, taken, probe, 0), createCranePigeon(perched, taken, probe, 4));
    },
  };
}
