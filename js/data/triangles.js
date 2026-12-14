/**
 * The option frames. Each task's correct frame is an exact small copy (a similar triangle) of the
 * bridge panel it fits (same shape, same orientation, only smaller): once it has been dropped on its spot it
 * comes up to the panel's own size where it stands, and only then is it fastened. Vertices are computed from the bridge geometry, in stage px at option size, first vertex =
 * the top corner the claw grabs. The maths tests classify these same numbers.
 *
 * One model for everything a frame says about itself (bug sheet C2-04): `evidence` holds the measurements
 * written on the frame (side lengths in metres for the side tasks, angles in degrees for the angle tasks),
 * `marks` the notation drawn with them (equal-side ticks, angle arcs, the right-angle square) and `kind` the
 * classification the answer is checked against. All three are derived from the vertices, and the classification
 * is read from the values as they are displayed, so a frame can never show numbers that contradict its answer.
 * A frame never carries its type's name.
 */
import { BRIDGE_GEOMETRY, stageById } from './bridge-geometry.js';
import { LEVELS, OPTION_GROUPS } from './levels.js';

/** Measurements and notation on the yard frames (false: plain steel girders, as before the 14 Dec 2026 sheet). */
export const FRAME_EVIDENCE = true;

const OPTION_BOX = Object.freeze({ width: 300, height: 210 });
/** The bridge's scale: the big Warren triangles (bottom-chord panel B1-B2) are 8 m a side. */
const PX_PER_METRE = Math.hypot(BRIDGE_GEOMETRY.nodes.B2[0] - BRIDGE_GEOMETRY.nodes.B1[0], BRIDGE_GEOMETRY.nodes.B2[1] - BRIDGE_GEOMETRY.nodes.B1[1]) / 8;

const length = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function cornerAngles(points) {
  return points.map((vertex, i) => {
    const a = points[(i + 1) % 3];
    const b = points[(i + 2) % 3];
    const u = [a[0] - vertex[0], a[1] - vertex[1]];
    const v = [b[0] - vertex[0], b[1] - vertex[1]];
    return (Math.acos((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v))) * 180) / Math.PI;
  });
}

/** Whole degrees that still add up to exactly 180 (the largest remainders get the spare degrees). */
export function wholeDegrees(angles) {
  const floors = angles.map((a) => Math.floor(a + 1e-9));
  let spare = 180 - floors.reduce((sum, a) => sum + a, 0);
  const order = angles.map((a, i) => [a - floors[i], i]).sort((p, q) => q[0] - p[0]);
  for (const [, i] of order) {
    if (spare <= 0) break;
    floors[i] += 1;
    spare -= 1;
  }
  return floors;
}

/** "8 m", "7.2 m": the length as it is written on the frame. */
export const formatLength = (metres) => `${Number.isInteger(metres) ? metres : metres.toFixed(1)} m`;
export const formatAngle = (degrees) => `${degrees}°`;

/** The type by sides, from the lengths as displayed (tenths of a metre). */
export function kindBySides(lengths) {
  const [a, b, c] = lengths;
  const pairs = [a === b, b === c, c === a].filter(Boolean).length;
  return pairs === 3 ? 'equilateral' : pairs === 1 ? 'isosceles' : 'scalene';
}

/** The type by angles, from the angles as displayed (whole degrees). */
export function kindByAngles(degrees) {
  const largest = Math.max(...degrees);
  return largest === 90 ? 'right' : largest > 90 ? 'obtuse' : 'acute';
}

/**
 * Turn a panel into its option frame: the very same shape and orientation, only smaller, so after the
 * drop it can grow into place without turning or changing shape. Returns the frame's vertices, the
 * panel's own corners in the same order (the measurements are taken on the panel, at full precision) and
 * `fit`: frame px per panel px (dropped on its spot, the frame grows to 1 / fit of its yard size).
 */
function frameFromPanel(points) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const scale = Math.min(OPTION_BOX.width / (Math.max(...xs) - Math.min(...xs)), OPTION_BOX.height / (Math.max(...ys) - Math.min(...ys)));
  const placed = points.map(([x, y]) => [Math.round((x - Math.min(...xs)) * scale * 100) / 100, Math.round((y - Math.min(...ys)) * scale * 100) / 100]);
  // top corner first (ties: the leftmost), keeping the winding
  const topIndex = placed.reduce((best, p, i) => (p[1] < placed[best][1] - 0.01 || (Math.abs(p[1] - placed[best][1]) <= 0.01 && p[0] < placed[best][0]) ? i : best), 0);
  const order = [0, 1, 2].map((k) => (topIndex + k) % 3);
  return { vertices: order.map((k) => placed[k]), panel: order.map((k) => points[k]), fit: scale };
}

/**
 * What a frame shows: for the side tasks its three lengths (side i runs from vertex i to vertex i + 1), for the
 * angle tasks its three angles (angle i is at vertex i). Rounded once, to the precision that is displayed
 * (a tenth of a metre, a whole degree); equality and 90° are judged on those displayed values.
 */
function evidenceFor(group, panel) {
  if (group === 'sides') {
    const lengths = [0, 1, 2].map((i) => Math.round((length(panel[i], panel[(i + 1) % 3]) / PX_PER_METRE) * 10) / 10);
    return Object.freeze({ property: 'sides', lengths: Object.freeze(lengths), labels: Object.freeze(lengths.map(formatLength)), kind: kindBySides(lengths) });
  }
  const degrees = wholeDegrees(cornerAngles(panel));
  return Object.freeze({ property: 'angles', degrees: Object.freeze(degrees), labels: Object.freeze(degrees.map(formatAngle)), kind: kindByAngles(degrees) });
}

/** The notation that goes with the evidence: every displayed length has its own number of ticks, so equal sides
 *  carry the same ticks and unequal sides different ones (user: "use marking to show equal and not equal"); the
 *  shared length takes one tick, the others two and three, shortest first. An arc in every corner, the square in
 *  the 90° corner. */
function marksFor(evidence) {
  if (evidence.property === 'sides') {
    const { lengths } = evidence;
    const count = (value) => lengths.filter((other) => other === value).length;
    const order = [...new Set(lengths)].sort((a, b) => count(b) - count(a) || a - b);
    return { ticks: lengths.map((value) => order.indexOf(value) + 1) };
  }
  const square = evidence.degrees.indexOf(90);
  return square >= 0 ? { square, arcs: [0, 1, 2].filter((i) => i !== square) } : { arcs: [0, 1, 2] };
}

function panelFor(id) {
  const level = LEVELS.find((l) => l.correctTriangleId === id);
  const stage = level && stageById(level.bridgeStage);
  return stage ? stage.panels[0].map((name) => BRIDGE_GEOMETRY.nodes[name]) : null;
}

const ALL_IDS = [...OPTION_GROUPS.sides, ...OPTION_GROUPS.angles];

export const TRIANGLES = Object.freeze(Object.fromEntries(ALL_IDS.map((id) => {
  const { vertices, panel, fit } = frameFromPanel(panelFor(id));
  const evidence = evidenceFor(OPTION_GROUPS.sides.includes(id) ? 'sides' : 'angles', panel);
  return [id, Object.freeze({ id, vertices, fit, evidence, kind: evidence.kind, marks: Object.freeze(marksFor(evidence)) })];
})));

/** Is frame `id` the triangle `level` asks for? Judged from the frame's own displayed evidence. */
export function frameAnswers(id, level) {
  return TRIANGLES[id]?.kind === level.correctTriangleId;
}

/** Decorative frames lying in the yard during the intro screens (PDF p4-6 show five frames). */
export const INTRO_PILE = Object.freeze(['scalene', 'acute', 'right', 'isosceles', 'equilateral']);
