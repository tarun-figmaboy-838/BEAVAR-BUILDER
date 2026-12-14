import { createSpriteActor } from '../core/sprite-actor.js';
import { wait, prefersReducedMotion } from '../core/motion.js';
import { BRIDGE_GEOMETRY } from '../data/bridge-geometry.js';

/**
 * The site crew on the bridge deck: two workers who fasten every frame that goes into the bridge, the way a
 * real steel crew does. They stay off the bridge until the right frame has been set down (the installation
 * phase), then step on from the quays and hurry over. The welder kneels where a frame's left girder comes down
 * to the deck, drops his visor and welds it (a flickering arc, sparks spraying, the bead glowing as it cools);
 * the fitter tightens the bolts where its right girder comes down, with a big wrench. A task that puts the
 * same triangle in several places has a frame in each of them, and every one is fastened before it becomes
 * part of the bridge: with one or two frames both of them work on each; with more they share the frames out
 * (the welder takes the left half of the span, the fitter the right). Then a thumbs-up and back to the quays.
 * A wrong frame is never fitted: it goes into the canal and the crew stay where they are.
 *
 * They walk on the road plates, a step behind the slab's front edge where the frames stand, with a soft contact
 * shadow under their boots. Scale: a worker stands about 76 stage px, a truss panel is about four of them (a
 * real panel is 5-8 m, a worker 1.75 m), so the crew never looks bigger than the bridge they build. Sprites: 2 x 2
 * atlases made with Figma AI, boots on one line in every frame.
 */
// Full literal paths: tools/build_dist.py finds every PNG named in the code and ships it as WebP.
const CELL = 88;                                   // sprite cell on stage (px)
const FEET = 0.973;                                // the boots' line in a cell
const GROUND = BRIDGE_GEOMETRY.deckY - 7;          // on the road plates, a step behind the frames' feet
const SPEED = 380;                                 // stage px per second: they hurry over
const WORK_BUDGET_MS = 4800;                       // the time one worker has for all his frames in a task
const WORK_MS = Object.freeze({ min: 760, max: 1300 });
const POSTS = Object.freeze({ welder: 380, wrench: 1540 });                       // waiting on the deck
const QUAYS = Object.freeze({ welder: BRIDGE_GEOMETRY.spanLeft - 80, wrench: BRIDGE_GEOMETRY.spanRight + 80 });   // off the bridge
const TORCH = Object.freeze([0.793, 0.77]);       // the torch tip while he welds (cell share, facing right)
const JAW = Object.freeze([0.05, 0.54]);          // the wrench jaw while he pulls (cell share, facing left)
const SHADOW_X = 0.5;                              // the contact shadow's centre under his boots (cell share)

const WORKERS = Object.freeze({
  welder: {
    sheets: { walk: 'assets/images/crew/welder-walk.png', work: 'assets/images/crew/welder-work.png' },
    faces: { walk: 'right', work: 'right' },       // which way each sheet is drawn
    poses: {
      stand: { sheet: 'walk', frames: [1], ms: 1000 },
      walk: { sheet: 'walk', frames: [0, 1, 2, 3], ms: 110 },
      kneel: { sheet: 'work', frames: [0], ms: 1000 },                      // visor up, eyes on the seam
      weld: { sheet: 'work', frames: [1, 2], durations: [340, 280] },       // visor down, the torch working along it
      done: { sheet: 'work', frames: [3], ms: 1000 },                       // visor up, thumbs-up
    },
  },
  wrench: {
    sheets: { walk: 'assets/images/crew/wrench-walk.png', work: 'assets/images/crew/wrench-work.png' },
    faces: { walk: 'right', work: 'left' },
    poses: {
      stand: { sheet: 'walk', frames: [2], ms: 1000 },
      walk: { sheet: 'walk', frames: [0, 1, 2, 3], ms: 110 },
      turn: { sheet: 'work', frames: [0, 1, 2, 1], durations: [200, 200, 240, 200] },
      done: { sheet: 'work', frames: [3], ms: 1000 },
    },
  },
});

export const CREW_IMAGES = Object.values(WORKERS).flatMap((w) => Object.values(w.sheets));

export function createSiteCrew({ layerEl, fx, audio }) {
  const crew = {};

  let onDuty = false;             // gameplay is on: they come out whenever a frame lands

  function make(who, at = POSTS[who]) {
    const spec = WORKERS[who];
    const shadow = document.createElement('div');
    shadow.className = 'site-worker-shadow';
    Object.assign(shadow.style, { left: `${at}px`, top: `${GROUND}px` });
    layerEl.appendChild(shadow);
    const actor = createSpriteActor({
      hostEl: layerEl, className: `site-worker site-worker--${who}`, sheets: spec.sheets, poses: spec.poses,
      start: 'stand', size: CELL, x: at - CELL / 2, y: GROUND - FEET * CELL,
    });
    return { who, spec, actor, shadow, x: at - CELL / 2, trip: 0 };
  }

  /** Steps onto the bridge from his quay, fading in there (nobody is on the deck before a frame lands). */
  function arrive() {
    if (!onDuty) return;
    for (const who of Object.keys(WORKERS)) {
      if (crew[who]) { crew[who].trip += 1; continue; }        // still walking off: he turns back instead
      crew[who] = make(who, QUAYS[who]);
      for (const el of [crew[who].actor.el, crew[who].shadow]) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
    }
  }

  /** Walks back to his quay and steps off the bridge (fades out), unless a new frame calls him back on the way. */
  async function leave(worker, signal) {
    const trip = ++worker.trip;
    await walkTo(worker, QUAYS[worker.who] - CELL / 2, signal);
    if (worker.trip !== trip || crew[worker.who] !== worker) return;
    const fades = [worker.actor.el, worker.shadow].map((el) => el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: 'ease-in', fill: 'forwards' }).finished);
    await Promise.all(fades).catch(() => {});
    if (worker.trip !== trip || crew[worker.who] !== worker) return;
    worker.actor.destroy();
    worker.shadow.remove();
    delete crew[worker.who];
  }

  /** Puts his cell's left edge at `x`, over `ms` (0: at once); the contact shadow goes with him. */
  function moveCell(worker, x, ms) {
    const sx = `${(x + SHADOW_X * CELL).toFixed(1)}px`;
    if (!ms) {
      worker.actor.el.style.transition = 'none';
      worker.actor.el.style.left = `${x}px`;
      worker.shadow.style.transition = 'none';
      worker.shadow.style.left = sx;
      return;
    }
    worker.actor.moveTo(x, GROUND - FEET * CELL, ms);
    worker.shadow.style.transition = `left ${ms}ms linear`;
    worker.shadow.style.left = sx;
  }

  /** Points him `left` or right for the sheet he is on (each sheet is drawn facing one way). */
  function pose(worker, name, { left }) {
    const sheet = worker.spec.poses[name].sheet;
    worker.actor.face((worker.spec.faces[sheet] === 'left') !== left);
    worker.actor.play(name);
  }

  /** Walks his cell to stage x `x` (cell left), at a steady pace, then stands. */
  async function walkTo(worker, x, signal) {
    const from = parseFloat(getComputedStyle(worker.actor.el).left) || worker.x;
    const distance = Math.abs(x - from);
    worker.x = x;
    if (prefersReducedMotion() || distance < 2) {
      moveCell(worker, x, 0);
      return;
    }
    pose(worker, 'walk', { left: x < from });
    const ms = (distance / SPEED) * 1000;
    moveCell(worker, x, ms);
    await wait(ms, signal);
  }

  const TORCH_Y = GROUND - (FEET - TORCH[1]) * CELL;    // the height the torch works at
  const JAW_Y = GROUND - (FEET - JAW[1]) * CELL;        // the height the wrench jaw closes at

  /** Where a frame's girders cross height `y` (stage x of each crossing; a level girder is never crossed). */
  function crossings(points, y) {
    const xs = [];
    for (let i = 0; i < 3; i += 1) {
      const [ax, ay] = points[i];
      const [bx, by] = points[(i + 1) % 3];
      if (Math.abs(ay - by) < 0.5) continue;
      const t = (y - ay) / (by - ay);
      if (t >= 0 && t <= 1) xs.push(ax + (bx - ax) * t);
    }
    return xs;
  }

  /**
   * Where the two of them work on a frame standing at `points`: on its own steel, at the height of their tools.
   * The seam is where its leftmost girder passes the torch, the bolt where its rightmost girder passes the
   * wrench, so the tools always touch the frame whatever its shape (standing on a side or on a corner).
   */
  function anchorsFor(points) {
    const foot = points.reduce((low, point) => (point[1] > low[1] ? point : low), points[0]);
    const seam = crossings(points, TORCH_Y);
    const bolt = crossings(points, JAW_Y);
    return {
      centre: (points[0][0] + points[1][0] + points[2][0]) / 3,
      seamX: seam.length ? Math.min(...seam) : foot[0],
      boltX: bolt.length ? Math.max(...bolt) : foot[0],
    };
  }

  /** The welder kneels left of the seam, torch tip on it, and runs one bead along it. */
  async function weld(worker, seamX, ms, signal) {
    await walkTo(worker, seamX + 1 - TORCH[0] * CELL, signal);
    pose(worker, 'kneel', { left: false });
    await wait(200, signal);
    pose(worker, 'weld', { left: false });
    fx.arc?.(seamX, TORCH_Y, { ms });
    audio.play('weld', { duration: ms / 1000 });
    await wait(ms, signal);
    pose(worker, 'kneel', { left: false });
    await wait(140, signal);
  }

  /** The fitter stands right of the girder, jaw on its bolt, and pulls the wrench. */
  async function tighten(worker, boltX, ms, signal) {
    await walkTo(worker, boltX + 3 - JAW[0] * CELL, signal);
    pose(worker, 'turn', { left: true });
    await wait(ms, signal);
    audio.play('bolt');
    await wait(140, signal);
  }

  return {
    /** Gameplay starts: the crew are on call, off the bridge until a frame lands (nobody waits on the deck). */
    show() {
      onDuty = true;
    },
    hide() {
      onDuty = false;
      for (const who of Object.keys(crew)) {
        crew[who].actor.destroy();
        crew[who].shadow.remove();
        delete crew[who];
      }
    },
    /**
     * Frames stand in the bridge at `frames` (each: three corners in stage px; the first is the one the crane
     * set down). The crew come and fasten every one of them. `onFastened(index)` is called the moment a frame
     * is done (the bridge locks it in then); what it returns is awaited before this resolves.
     */
    async fasten(frames, { signal, onFastened } = {}) {
      arrive();
      const { welder, wrench } = crew;
      const jobs = frames.map((points, index) => ({ index, ...anchorsFor(points) }));
      if (!welder || !wrench || prefersReducedMotion()) {
        await Promise.all(jobs.map((job) => onFastened?.(job.index)));
        return;
      }
      const leftToRight = [...jobs].sort((a, b) => a.centre - b.centre);
      const together = jobs.length <= 2;
      // One or two frames: both of them work on each (they start at opposite ends and cross over).
      // More: they share the frames out by the half of the span each comes from, so no frame is left out.
      let forWelder = together ? leftToRight : leftToRight.filter((job) => job.centre < 960);
      let forWrench = together ? [...leftToRight].reverse() : leftToRight.filter((job) => job.centre >= 960).reverse();
      if (!forWelder.length) forWelder = [forWrench.pop()];
      if (!forWrench.length) forWrench = [forWelder.pop()];
      const needed = together ? 2 : 1;
      const done = new Map();
      const locks = [];
      const finish = (job) => {
        done.set(job.index, (done.get(job.index) ?? 0) + 1);
        if (done.get(job.index) === needed) locks.push(Promise.resolve(onFastened?.(job.index)));
      };
      const share = (list) => Math.max(WORK_MS.min, Math.min(WORK_MS.max, WORK_BUDGET_MS / list.length));
      await Promise.all([
        (async () => {
          for (const job of forWelder) {
            await weld(welder, job.seamX, share(forWelder), signal);
            finish(job);
          }
          pose(welder, 'done', { left: false });
        })(),
        (async () => {
          for (const job of forWrench) {
            await tighten(wrench, job.boltX, share(forWrench), signal);
            finish(job);
          }
          pose(wrench, 'done', { left: true });
        })(),
      ]);
      await Promise.all(locks);
      await wait(420, signal);                 // the thumbs-up, seen
    },
    /** The work is done: back to their quays and off the bridge until the next frame lands. */
    async toPosts({ signal } = {}) {
      await Promise.all(Object.values(crew).map((worker) => leave(worker, signal)));
    },
  };
}
