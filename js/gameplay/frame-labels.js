/**
 * Where a frame's marks and measurements go (pure geometry, no DOM: the tests lay out the very same things).
 *
 * Marks stand where a mark belongs: an equal-side tick across the middle of its girder, an arc in its corner,
 * the square in the right angle. Each number then takes its own clear place beside what it measures: a length
 * beside the middle of its side (outside a slanted side, inside a level one), an angle beside its own arc
 * (inside the corner when the corner is wide enough to hold it, otherwise just outside the girder, level with
 * the arc). A number never touches steel, a corner plate, a mark or another number: every place is checked
 * against all of them, and the nearest clear place wins.
 */
export const LABEL_SIZE = 22;             // px, at the frame's own scale
export const BEAM_HALF = 10.5;            // half a girder's drawn depth (16 px tube × 1.25 art scale, and its edge)
export const PLATE_RADIUS = 15;           // the bolted corner plate
export const ARC_RADIUS = 30;
export const NARROW_ARC_RADIUS = 46;      // a narrow corner's arc is drawn further out, beyond its corner plate
export const SQUARE_SIZE = 24;
export const TICK_HALF = 13;              // half a tick's length, across its girder
export const TICK_GAP = 9;                // between the ticks of one side
/** Free space a number keeps (px): `ideal` from steel and marks, never under `least`; `apart` from another number. */
export const CLEARANCE = Object.freeze({ ideal: 6, least: 3, apart: 8 });
/** How far to each side of the frame's middle its numbers may reach: half a slot in the yard, so neighbours never meet. */
export const LABEL_REACH = 156;

const NARROW_DEG = 40;
const INK_HALF = 4;                       // half the drawn width of a tick, arc or square (with its navy edge)
const HALO = 3;                           // the white edge around a number
const CLAW = Object.freeze({ half: 84, below: 30 });   // where the crane's jaws close around the top corner
const FOOT_ROOM = 12;                     // a number may hang this far below the line the frame stands on

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const unit = (v) => {
  const length = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / length, v[1] / length];
};
const centroidOf = (points) => [(points[0][0] + points[1][0] + points[2][0]) / 3, (points[0][1] + points[1][1] + points[2][1]) / 3];

/* The widest of the UI font stack (bold Avenir Next), in em: on a narrower system font the numbers only get more room. */
const ADVANCE = { '.': 0.36, ' ': 0.25, m: 0.98, '°': 0.44 };
const DIGIT = 0.7;
const GLYPH_HEIGHT = 0.73;
/** How far below a number's centre its text baseline is (the figures stand on the baseline, 0.73 em tall). */
export const BASELINE_DROP = LABEL_SIZE * 0.355;

/** The box a number takes, white edge included (half sizes, px). */
export function labelBox(text, size = LABEL_SIZE) {
  const em = [...text].reduce((sum, ch) => sum + (ADVANCE[ch] ?? DIGIT), 0);
  return { halfW: (em * size) / 2 + HALO, halfH: (GLYPH_HEIGHT * size) / 2 + HALO };
}

/** The gap between two boxes (negative: they overlap). */
const apart = (a, b) => Math.max(Math.abs(a.x - b.x) - a.halfW - b.halfW, Math.abs(a.y - b.y) - a.halfH - b.halfH);
export const labelGap = apart;

/* ---------- distances from a box ---------- */
function pointToSegment(p, a, b) {
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / (ab[0] * ab[0] + ab[1] * ab[1] || 1)));
  return Math.hypot(p[0] - a[0] - ab[0] * t, p[1] - a[1] - ab[1] * t);
}
function pointToBox(p, box) {
  return Math.hypot(Math.max(0, Math.abs(p[0] - box.x) - box.halfW), Math.max(0, Math.abs(p[1] - box.y) - box.halfH));
}
function segmentCrossesBox(a, b, box) {
  // Liang-Barsky: is any part of a→b inside the box?
  let t0 = 0;
  let t1 = 1;
  const d = sub(b, a);
  const edges = [[-d[0], a[0] - (box.x - box.halfW)], [d[0], box.x + box.halfW - a[0]], [-d[1], a[1] - (box.y - box.halfH)], [d[1], box.y + box.halfH - a[1]]];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
      if (t0 > t1) return false;
    }
  }
  return true;
}
function segmentToBox(a, b, box) {
  if (segmentCrossesBox(a, b, box)) return 0;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => [box.x + sx * box.halfW, box.y + sy * box.halfH]);
  return Math.min(...corners.map((corner) => pointToSegment(corner, a, b)), pointToBox(a, box), pointToBox(b, box));
}

/* ---------- the marks (what is drawn, and so what a number must keep clear of) ---------- */
/**
 * A frame's notation, for its `marks` (data/triangles.js) on corners `points`:
 * { ticks: [[p, q]], arcs: [{ index, radius, from, to, sweep, path }], square: { index, path } | null }.
 * `path` is the mark as a polyline; frame-shapes.js draws exactly these.
 */
export function frameMarks(points, marks = {}, evidence = null) {
  const ticks = [];
  (marks.ticks ?? []).forEach((count, i) => {
    const a = points[i];
    const b = points[(i + 1) % 3];
    const along = unit(sub(b, a));
    const normal = [-along[1], along[0]];
    const middle = mul(add(a, b), 0.5);
    for (let k = 0; k < count; k += 1) {
      const centre = add(middle, mul(along, (k - (count - 1) / 2) * TICK_GAP));
      ticks.push([add(centre, mul(normal, TICK_HALF)), sub(centre, mul(normal, TICK_HALF))]);
    }
  });
  const degrees = evidence?.degrees ?? [];
  const arcs = (marks.arcs ?? []).map((index) => {
    const vertex = points[index];
    const u = unit(sub(points[(index + 1) % 3], vertex));
    const v = unit(sub(points[(index + 2) % 3], vertex));
    const radius = degrees[index] < NARROW_DEG ? NARROW_ARC_RADIUS : ARC_RADIUS;
    const start = Math.atan2(u[1], u[0]);
    const turn = Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);
    const steps = Math.max(2, Math.ceil(Math.abs(turn) / 0.14));
    const path = Array.from({ length: steps + 1 }, (_, k) => [vertex[0] + radius * Math.cos(start + (turn * k) / steps), vertex[1] + radius * Math.sin(start + (turn * k) / steps)]);
    return { index, radius, from: add(vertex, mul(u, radius)), to: add(vertex, mul(v, radius)), sweep: turn > 0 ? 1 : 0, path };
  });
  let square = null;
  if (marks.square !== undefined) {
    const vertex = points[marks.square];
    const u = mul(unit(sub(points[(marks.square + 1) % 3], vertex)), SQUARE_SIZE);
    const v = mul(unit(sub(points[(marks.square + 2) % 3], vertex)), SQUARE_SIZE);
    square = { index: marks.square, path: [add(vertex, u), add(add(vertex, u), v), add(vertex, v)] };
  }
  return { ticks, arcs, square };
}

/** Everything drawn on the frame, as shapes with a half width: girders, corner plates and marks. */
function drawnShapes(points, drawn) {
  const lines = [];
  for (let i = 0; i < 3; i += 1) lines.push({ a: points[i], b: points[(i + 1) % 3], half: BEAM_HALF });
  for (const [p, q] of drawn.ticks) lines.push({ a: p, b: q, half: INK_HALF });
  for (const path of [...drawn.arcs.map((arc) => arc.path), ...(drawn.square ? [drawn.square.path] : [])]) {
    for (let k = 0; k + 1 < path.length; k += 1) lines.push({ a: path[k], b: path[k + 1], half: INK_HALF });
  }
  return { lines, plates: points.map((centre) => ({ centre, radius: PLATE_RADIUS })) };
}

/** The free space around a box: its distance to the nearest girder, plate or mark (negative: it is on one). */
function clearSpace(box, shapes) {
  let least = Infinity;
  for (const line of shapes.lines) least = Math.min(least, segmentToBox(line.a, line.b, box) - line.half);
  for (const plate of shapes.plates) least = Math.min(least, pointToBox(plate.centre, box) - plate.radius);
  return least;
}

/* ---------- the places a number may take ---------- */
const support = (box, direction) => Math.abs(direction[0]) * box.halfW + Math.abs(direction[1]) * box.halfH;

function outwardNormal(a, b, centre) {
  const along = unit(sub(b, a));
  const normal = [-along[1], along[0]];
  const middle = mul(add(a, b), 0.5);
  return (middle[0] - centre[0]) * normal[0] + (middle[1] - centre[1]) * normal[1] < 0 ? mul(normal, -1) : normal;
}

function insideTriangle(p, [a, b, c]) {
  const cross = (o, q, r) => (q[0] - o[0]) * (r[1] - o[1]) - (q[1] - o[1]) * (r[0] - o[0]);
  const signs = [cross(a, b, p), cross(b, c, p), cross(c, a, p)];
  return signs.every((v) => v >= 0) || signs.every((v) => v <= 0);
}

/** A length: beside the middle of its side. Outside a slanted side, inside a level one (under a level top the
 *  crane's jaws work, under a level base is the ground); a little further out, or along, only if it must. */
function sidePlaces(points, texts) {
  const centre = centroidOf(points);
  return texts.map((text, i) => {
    const a = points[i];
    const b = points[(i + 1) % 3];
    const along = unit(sub(b, a));
    const out = outwardNormal(a, b, centre);
    const middle = mul(add(a, b), 0.5);
    const box = labelBox(text);
    const level = Math.abs(out[0]) < 0.15;
    const places = [];
    for (const face of [1, -1]) {
      for (const shift of [0, -14, 14, -28, 28]) {
        for (const extra of [0, 3, 6, 9, 12, 16, 20]) {
          const at = add(add(middle, mul(along, shift)), mul(out, face * (BEAM_HALF + CLEARANCE.ideal + support(box, out) + extra)));
          places.push({ x: at[0], y: at[1], ...box, cost: ((face === 1) === level ? 40 : 0) + Math.abs(shift) * 1.2 + extra });
        }
      }
    }
    return { kind: 'side', index: i, text, places };
  });
}

/** An angle: beside its own arc (or square). Inside the corner on the bisector; or just outside one of the
 *  corner's two girders, level with the arc; or beyond the corner itself. The nearest clear place to the mark wins. */
function anglePlaces(points, texts, degrees, drawn) {
  const centre = centroidOf(points);
  return texts.map((text, i) => {
    const vertex = points[i];
    const next = points[(i + 1) % 3];
    const previous = points[(i + 2) % 3];
    const u = unit(sub(next, vertex));
    const v = unit(sub(previous, vertex));
    const bisector = unit(add(u, v));
    const box = labelBox(text);
    const arc = drawn.arcs.find((mark) => mark.index === i);
    const radius = arc ? arc.radius : SQUARE_SIZE * Math.SQRT2;
    const mark = add(vertex, mul(bisector, radius));          // the middle of the arc, or the square's far corner
    const places = [];
    const place = (at, bias) => places.push({ x: at[0], y: at[1], ...box, cost: bias + pointToBox(mark, { x: at[0], y: at[1], ...box }) });
    // inside, on the bisector (never past the far girder: a number stays in its own corner)
    for (let d = radius + 8; d <= radius + 110; d += 2) {
      const at = add(vertex, mul(bisector, d));
      if (insideTriangle(at, points)) place(at, 0);
    }
    // outside a girder, level with the arc
    for (const [toward, other] of [[u, next], [v, previous]]) {
      const out = outwardNormal(vertex, other, centre);
      for (const along of [radius - 8, radius, radius + 8, radius + 16, radius + 26]) {
        for (const extra of [0, 3, 6, 10]) {
          place(add(add(vertex, mul(toward, along)), mul(out, BEAM_HALF + CLEARANCE.ideal + support(box, out) + extra)), 10);
        }
      }
    }
    // beyond the corner: straight out of it, or beside its plate
    for (const extra of [0, 4, 8]) {
      place(sub(vertex, mul(bisector, PLATE_RADIUS + CLEARANCE.ideal + support(box, bisector) + extra)), 18);
      for (const side of [-1, 1]) {
        for (const rise of [-6, 0, 6]) place([vertex[0] + side * (PLATE_RADIUS + CLEARANCE.ideal + box.halfW + extra), vertex[1] + rise], 18);
      }
    }
    return { kind: 'angle', index: i, text, places, degrees: degrees[i] };
  });
}

/**
 * The labels of a frame whose corners are `points` (element px), for its `evidence` and `marks`
 * (data/triangles.js): [{ kind: 'side' | 'angle', index, text, x, y, halfW, halfH, clear }], x / y the
 * number's centre, `clear` its free space from the nearest steel or mark.
 */
export function layoutFrameLabels(points, evidence, marks = {}) {
  if (!evidence) return [];
  const drawn = frameMarks(points, marks, evidence);
  const shapes = drawnShapes(points, drawn);
  const wanted = evidence.property === 'sides' ? sidePlaces(points, evidence.labels) : anglePlaces(points, evidence.labels, evidence.degrees, drawn);

  const xs = points.map((p) => p[0]);
  const middleX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const foot = Math.max(...points.map((p) => p[1]));
  const grab = points[0];                                     // the top corner, where the jaws close (data/triangles.js)
  const allowed = (box) => Math.abs(box.x - middleX) + box.halfW <= LABEL_REACH && box.y + box.halfH <= foot + FOOT_ROOM;
  const underJaws = (box) => Math.abs(box.x - grab[0]) - box.halfW < CLAW.half && box.y - box.halfH < grab[1] + CLAW.below;

  const lists = wanted.map((label) => {
    const rated = label.places.filter(allowed).map((box) => {
      const clear = clearSpace(box, shapes);
      const short = Math.max(0, CLEARANCE.ideal - clear);
      return { ...box, clear, cost: box.cost + short * 6 + (underJaws(box) ? 60 : 0) };
    });
    const clean = rated.filter((box) => box.clear >= CLEARANCE.least);
    // Never without a number: if nothing is clean (no real frame gets here; the tests check), the clearest place.
    const usable = clean.length ? clean : rated.sort((p, q) => q.clear - p.clear).slice(0, 1);
    return usable.sort((p, q) => p.cost - q.cost).slice(0, 48);
  });

  // The cheapest combination in which no two numbers come close to each other.
  let best = null;
  const pick = [];
  const search = (k, cost) => {
    if (best && cost >= best.cost) return;
    if (k === lists.length) {
      best = { cost, boxes: [...pick] };
      return;
    }
    for (const box of lists[k]) {
      const crowding = pick.reduce((sum, other) => sum + (apart(box, other) < CLEARANCE.apart ? 1000 : 0), 0);
      pick.push(box);
      search(k + 1, cost + box.cost + crowding);
      pick.pop();
    }
  };
  search(0, 0);

  return wanted.map(({ kind, index, text }, i) => {
    const { x, y, halfW, halfH, clear } = best.boxes[i];
    return { kind, index, text, x, y, halfW, halfH, clear };
  });
}
