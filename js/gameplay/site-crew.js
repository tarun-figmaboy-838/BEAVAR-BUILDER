import { createSpriteActor } from '../core/sprite-actor.js';
import { wait, prefersReducedMotion } from '../core/motion.js';
import { BRIDGE_GEOMETRY } from '../data/bridge-geometry.js';

/**
 * The site crew on the bridge deck: two workers who fit every frame the crane sets down, the way a real
 * steel crew does. They wait near the ends of the deck; when a frame lands they hurry over to it. The welder
 * kneels at its left foot, drops his visor and welds the rising girder to its gusset plate (a flickering arc,
 * sparks spraying, the bead glowing as it cools); the fitter tightens the bolts on its right foot with a big
 * wrench; then the welder gives a thumbs-up and they walk back to their posts. A frame that does not fit: the
 * weld spits and will not take, and they get off the bridge (onto the quays) before it sways and falls.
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
const SPEED = 300;                                 // stage px per second: they hurry over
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

  function make(who) {
    const spec = WORKERS[who];
    const shadow = document.createElement('div');
    shadow.className = 'site-worker-shadow';
    Object.assign(shadow.style, { left: `${POSTS[who]}px`, top: `${GROUND}px` });
    layerEl.appendChild(shadow);
    const actor = createSpriteActor({
      hostEl: layerEl, className: `site-worker site-worker--${who}`, sheets: spec.sheets, poses: spec.poses,
      start: 'stand', size: CELL, x: POSTS[who] - CELL / 2, y: GROUND - FEET * CELL,
    });
    return { who, spec, actor, shadow, x: POSTS[who] - CELL / 2 };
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

  /**
   * The welder: kneels left of the frame's left foot, where the girder rising from it meets the torch's height,
   * and welds it to the plate. `passes` 2: a good weld and a thumbs-up; 1: it spits and will not take.
   */
  async function weld(worker, [fx0, fy0], [ax, ay], passes, signal) {
    const tipY = GROUND - (FEET - TORCH[1]) * CELL;
    const t = Math.max(0, Math.min(1, (fy0 - tipY) / Math.max(1, fy0 - ay)));
    const seamX = fx0 + (ax - fx0) * t;
    await walkTo(worker, seamX + 1 - TORCH[0] * CELL, signal);
    pose(worker, 'kneel', { left: false });
    await wait(380, signal);
    const good = passes > 1;
    for (let i = 0; i < passes; i += 1) {
      const ms = good ? 1150 : 720;
      pose(worker, 'weld', { left: false });
      fx.arc?.(seamX, tipY, { ms, sputter: !good });
      audio.play('weld', { duration: ms / 1000, sputter: !good });
      await wait(ms, signal);
      pose(worker, 'kneel', { left: false });
      await wait(good ? 240 : 420, signal);
    }
    if (good) {
      pose(worker, 'done', { left: false });
      await wait(650, signal);
    }
  }

  /** The wrench hand: stands right of the frame's right foot and tightens the bolt on its rising beam. */
  async function tighten(worker, [rx, ry], [ax, ay], turns, signal) {
    const jawY = GROUND - (FEET - JAW[1]) * CELL;
    const t = Math.max(0, Math.min(1, (ry - jawY) / Math.max(1, ry - ay)));
    const beamX = rx + (ax - rx) * t;                 // the beam rising from the right foot, at the jaw's height
    const left = beamX + 3 - JAW[0] * CELL;
    await walkTo(worker, left, signal);
    pose(worker, 'turn', { left: true });
    await wait(turns * 840, signal);
    pose(worker, 'done', { left: true });
    audio.play('bolt');
    await wait(260, signal);
  }

  return {
    /** The crew takes up their posts on the deck (gameplay starts). */
    show() {
      for (const who of Object.keys(WORKERS)) {
        if (crew[who]) continue;
        crew[who] = make(who);
        pose(crew[who], 'stand', { left: who === 'wrench' });       // both face the middle of the bridge
      }
    },
    hide() {
      for (const who of Object.keys(crew)) {
        crew[who].actor.destroy();
        crew[who].shadow.remove();
        delete crew[who];
      }
    },
    /**
     * A frame stands on the deck at `corners` (stage px): they come and fit it. `hits`: 2 for a frame that fits
     * (two weld passes, a thumbs-up), 1 for one that will not (the weld spits). Resolves when both have finished.
     */
    async fit(corners, { hits = 2, signal } = {}) {
      if (!crew.welder || !crew.wrench) return;
      const feet = [...corners].sort((a, b) => b[1] - a[1]).slice(0, 2).sort((a, b) => a[0] - b[0]);
      const apex = corners.find((p) => !feet.includes(p)) ?? corners[0];
      await Promise.all([
        weld(crew.welder, feet[0], apex, hits, signal),
        tighten(crew.wrench, feet[1], apex, Math.max(1, hits - 1), signal),
      ]);
    },
    /** Back to their posts on the deck, then they stand facing the middle again. */
    async toPosts({ signal } = {}) {
      await Promise.all(Object.values(crew).map(async (worker) => {
        await walkTo(worker, POSTS[worker.who] - CELL / 2, signal);
        pose(worker, 'stand', { left: worker.who === 'wrench' });
      }));
    },
    /** Off the bridge onto the quays (before a wrong frame brings the truss down). */
    async clearDeck({ signal } = {}) {
      await Promise.all(Object.values(crew).map(async (worker) => {
        await walkTo(worker, QUAYS[worker.who] - CELL / 2, signal);
        pose(worker, 'stand', { left: worker.who === 'wrench' });
      }));
    },
  };
}
