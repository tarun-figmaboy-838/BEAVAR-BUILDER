import { createTube, createGusset, svgElement, TUBE_PALETTES } from './svg-tubes.js';
import { FRAME_EVIDENCE } from '../data/triangles.js';
import { layoutFrameLabels, frameMarks, BASELINE_DROP } from './frame-labels.js';

/**
 * Builds a triangle frame as SVG from exact vertices: three navy riveted girders with bolted corner
 * plates (the same parts the bridge is made of), and what the frame says about itself: its measurements
 * (side lengths or angles) and the notation that goes with them (equal-side ticks, angle arcs, the
 * right-angle square). Measurements and notation come from the frame's own `evidence` and `marks`
 * (data/triangles.js), the same data its answer is checked against; where each mark and each number goes
 * is worked out in frame-labels.js, which keeps every number clear of the steel, the marks and the others.
 */
export const FRAME_PAD = 24;   // room around the vertices for tube thickness, plates and shadow
const PAD = FRAME_PAD;
const TUBE_WIDTH = 16;

const fixed = (n) => n.toFixed(1);
const pathOf = (points) => points.map((p) => p.map(fixed).join(',')).join(' ');

/** Every mark is drawn twice: a navy edge under a white line, so it reads on steel, sky and water alike. */
function inked(group, name, attributes, className) {
  group.appendChild(svgElement(name, { ...attributes, class: `${className} frame__ink-edge` }));
  group.appendChild(svgElement(name, { ...attributes, class: `${className} frame__ink` }));
}

/**
 * A frame's geometry in element pixels, with no drawing (the tests measure the same numbers):
 * { width, height, localVertices, centroid, grabX, grabY, baseOffset, bridgeScale }.
 */
export function frameGeometry(definition, scale = 1) {
  const scaled = definition.vertices.map(([x, y]) => [x * scale, y * scale]);
  const minX = Math.min(...scaled.map((p) => p[0]));
  const minY = Math.min(...scaled.map((p) => p[1]));
  const maxX = Math.max(...scaled.map((p) => p[0]));
  const maxY = Math.max(...scaled.map((p) => p[1]));
  const local = scaled.map(([x, y]) => [x - minX + PAD, y - minY + PAD]);
  const width = Math.round(maxX - minX + PAD * 2);
  const height = Math.round(maxY - minY + PAD * 2);
  const top = local.reduce((best, p) => (p[1] < best[1] - 0.5 || (Math.abs(p[1] - best[1]) <= 0.5 && p[0] < best[0]) ? p : best), local[0]);
  return {
    width,
    height,
    localVertices: local,
    grabX: top[0] / width,
    grabY: top[1],
    centroid: [(local[0][0] + local[1][0] + local[2][0]) / 3, (local[0][1] + local[1][1] + local[2][1]) / 3],
    baseOffset: maxY - minY + PAD,   // element top → the line the frame stands on
    // How large the frame is drawn on stage when it is its panel's own size (1 / fit of the yard size).
    bridgeScale: definition.fit ? 1 / (definition.fit * scale) : 1,
  };
}

/**
 * Returns { svg, ...frameGeometry } in element pixels.
 * `scale` sizes the shape; tube thickness stays constant so every frame matches the bridge beams.
 * `evidence` false leaves the measurements and notation off (the frames lying in the yard before play).
 */
export function buildFrameSvg(definition, { scale = 1, evidence = FRAME_EVIDENCE } = {}) {
  const geometry = frameGeometry(definition, scale);
  const { width, height, localVertices: local } = geometry;

  const svg = svgElement('svg', { class: 'frame', width, height, viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true' });
  for (let i = 0; i < 3; i += 1) {
    const [x1, y1] = local[i];
    const [x2, y2] = local[(i + 1) % 3];
    svg.appendChild(createTube(x1, y1, x2, y2, { width: TUBE_WIDTH, palette: TUBE_PALETTES.paint, className: 'frame__beam' }).group);
  }
  const shown = evidence && definition.evidence ? definition : null;
  const drawn = shown ? frameMarks(local, shown.marks, shown.evidence) : null;
  if (drawn) {
    // Corner marks lie on the steel, under the corner plates.
    const ink = svgElement('g', { class: 'frame__marks' });
    for (const arc of drawn.arcs) {
      inked(ink, 'path', { d: `M ${fixed(arc.from[0])} ${fixed(arc.from[1])} A ${arc.radius} ${arc.radius} 0 0 ${arc.sweep} ${fixed(arc.to[0])} ${fixed(arc.to[1])}` }, 'frame__arc');
    }
    if (drawn.square) inked(ink, 'polyline', { points: pathOf(drawn.square.path) }, 'frame__square');
    svg.appendChild(ink);
  }
  for (const [x, y] of local) {
    const plate = createGusset(x, y, { radius: 13 });
    plate.setAttribute('class', 'truss-node frame__plate is-built is-instant is-bolted');
    svg.appendChild(plate);
  }
  if (drawn) {
    // Ticks cross the girders, so they are drawn over the steel; the numbers are the top layer.
    const over = svgElement('g', { class: 'frame__marks' });
    for (const [p, q] of drawn.ticks) inked(over, 'line', { x1: fixed(p[0]), y1: fixed(p[1]), x2: fixed(q[0]), y2: fixed(q[1]) }, 'frame__tick');
    svg.appendChild(over);
    const labels = svgElement('g', { class: 'frame__labels' });
    for (const label of layoutFrameLabels(local, shown.evidence, shown.marks)) {
      const text = svgElement('text', { x: fixed(label.x), y: fixed(label.y + BASELINE_DROP), class: `frame__label frame__label--${label.kind}` });
      text.textContent = label.text;
      labels.appendChild(text);
    }
    svg.appendChild(labels);
  }

  return { svg, ...geometry };
}
