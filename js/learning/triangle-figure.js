/**
 * Static triangle figures (recall rows, checkpoint cards, the inspection board, the labelling task):
 * the same geometry as the live canvas, drawn once from a spec. Side lengths, angles, ticks and the
 * right-angle square are all computed from the shape, never typed in.
 *
 * drawTriangleGroup draws into an SVG <g> at given corners (the live canvas uses it for its example rows);
 * buildTriangleFigure fits a spec into a box and wraps the group in its own <svg> (cards).
 */
import { cmPointsFromSpec, layoutFromSpec, measure, formatDeg, PX_PER_CM } from './triangle-model.js';
import { svgEl, fmt, sideLabelPoint, arcPath, squarePoints, tickSegment, outwardNormal, cornerFrame, valueHues } from './triangle-draw.js';

const MAX_SCALE = PX_PER_CM * 0.78;     // small shapes are never blown up past this

/**
 * Where an angle's value sits inside its corner: its text box keeps the SAME small gap from the arc (or the square)
 * in every corner, and stays clear of both sides. It sits on the bisector when it fits there; in a narrow corner
 * (a low 60° between the base and a slope) it slides round the arc towards the roomier side until it fits, rather
 * than being pushed out along the bisector and floating away from its arc (user: "74 look perfect but 28 look
 * far"). Only if no place round the arc fits does it move outwards. `text` sets the box's width.
 */
export function insideLabelPoint(vertices, i, { radius, fontSize, text = '00°' }) {
  const { u, w, theta, bisector } = cornerFrame(vertices, i);
  const hw = text.length * fontSize * 0.29 + 2;
  const hh = fontSize * 0.5;
  const arcGap = radius > 0 ? fontSize * 0.3 : 0;
  const sideGap = fontSize * 0.12;                     // with the glyphs' own margin, clear of the side's stroke
  const inward = (dir, other) => { const n = [-dir[1], dir[0]]; return n[0] * other[0] + n[1] * other[1] > 0 ? n : [-n[0], -n[1]]; };
  const normals = [inward(u, w), inward(w, u)];
  const corners = [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]];
  const offArc = (cx, cy) => Math.hypot(Math.max(0, Math.abs(cx) - hw), Math.max(0, Math.abs(cy) - hh)) >= radius + arcGap;
  const inside = (cx, cy) => normals.every((n) => Math.min(...corners.map(([ox, oy]) => (cx + ox) * n[0] + (cy + oy) * n[1])) >= sideGap);
  // The nearest point along a ray where the box keeps its gap from the arc (the box is tested, not its centre).
  const reach = (dir, ok) => {
    let lo = 0;
    let hi = (radius + fontSize) * 10;
    for (let step = 0; step < 28; step += 1) {
      const mid = (lo + hi) / 2;
      if (ok(dir[0] * mid, dir[1] * mid)) hi = mid; else lo = mid;
    }
    return [dir[0] * hi, dir[1] * hi];
  };
  const base = Math.atan2(bisector[1], bisector[0]);
  const limit = theta / 2 - 0.05;
  const STEP = Math.PI / 90;                           // 2°
  for (let k = 0; k * STEP <= limit; k += 1) {
    for (const sign of k === 0 ? [1] : [1, -1]) {
      const phi = base + sign * k * STEP;
      const [cx, cy] = reach([Math.cos(phi), Math.sin(phi)], offArc);
      if (inside(cx, cy)) return [vertices[i][0] + cx, vertices[i][1] + cy];
    }
  }
  const [cx, cy] = reach(bisector, (x, y) => offArc(x, y) && inside(x, y));
  return [vertices[i][0] + cx, vertices[i][1] + cy];
}

/**
 * Small or flat triangles can put two angle values on top of each other (a 60° beside the 90° of a short right
 * triangle, the 40° under a shallow 110°). Then the larger angle's value moves just outside its corner: above an
 * upper corner, or level with a lower corner beside it (never down into the name tag under the figure).
 * `points` is updated in place.
 */
/** Whether a value's box (half-size hw x hh, centred on `at`) lies inside the triangle, clear of all three sides. */
function boxInTriangle(vertices, at, hw, hh) {
  const [cx, cy] = vertices.reduce(([x, y], p) => [x + p[0] / 3, y + p[1] / 3], [0, 0]);
  for (let i = 0; i < 3; i += 1) {
    const a = vertices[i];
    const b = vertices[(i + 1) % 3];
    let n = [a[1] - b[1], b[0] - a[0]];
    const len = Math.hypot(n[0], n[1]) || 1;
    n = [n[0] / len, n[1] / len];
    if ((cx - a[0]) * n[0] + (cy - a[1]) * n[1] < 0) n = [-n[0], -n[1]];           // the side's inward normal
    const reach = Math.abs(n[0]) * hw + Math.abs(n[1]) * hh;                          // the box's extent towards it
    if ((at[0] - a[0]) * n[0] + (at[1] - a[1]) * n[1] < reach + 1) return false;
  }
  return true;
}

/** Just outside corner i: above an upper corner, under a lower corner (leaning outwards, so the shape keeps the
 *  card's width: beside it, a flat triangle's values took half the card), out past a side corner. */
function outsideLabelPoint(vertices, i, text, fontSize) {
  const { bisector } = cornerFrame(vertices, i);
  const w = text.length * fontSize * 0.29 + 3;
  const h = fontSize * 0.5 + 2;
  const [vx, vy] = vertices[i];
  if (bisector[1] < -0.2) return [vx + (bisector[0] > 0 ? -1 : 1) * w * 0.55, vy + h + 6];
  return [vx - bisector[0] * (w + 10), vy - bisector[1] * (h + 12)];
}

function placeClearOfEachOther(vertices, points, texts, degrees, fontSize) {
  const half = (i) => [texts[i].length * fontSize * 0.29 + 3, fontSize * 0.5 + 2];
  const overlap = (i, j) => {
    const [wi, hi] = half(i);
    const [wj, hj] = half(j);
    return Math.abs(points[i][0] - points[j][0]) < wi + wj && Math.abs(points[i][1] - points[j][1]) < hi + hj;
  };
  for (const [i, j] of [[0, 1], [1, 2], [0, 2]]) {
    if (!overlap(i, j)) continue;
    const k = degrees[i] >= degrees[j] ? i : j;
    const { bisector } = cornerFrame(vertices, k);
    const [w, h] = half(k);
    const [vx, vy] = vertices[k];
    if (bisector[1] < -0.2) {
      // a lower corner (its inside opens upward), so outside is below it: stay level and step out sideways
      const side = bisector[0] > 0 ? -1 : 1;
      points[k] = [vx + side * (w + 14), vy - h * 0.2];
    } else {
      // an upper or side corner: straight out past the vertex (the bisector points inside)
      points[k] = [vx - bisector[0] * (w + 10), vy - bisector[1] * (h + 12)];
    }
  }
}

/**
 * Draws a triangle at `vertices` (px) into a new <g>.
 * Options: labels 'sides' | 'angles' | 'both' | null; ticks; arcs (corner wedges); square (the right-angle mark);
 * stroke (line width); labelSize; radius (corner mark size); pxPerCm (the px per unit the lengths are read in);
 * unit (the lengths' unit: 'cm', or 'm' on the bridge plan);
 * highlight: 'equal' | 'right' | 'obtuse' | 'acute' (the defining sides / angles drawn stronger).
 */
/**
 * A corner's arc keeps one size against its lines, as on the live triangle (a 70 px arc on a 10 px line): a thick
 * line on a small arc swallowed a narrow corner's mark (QA: a 30° arc showed as a sliver).
 */
const ARC_PER_STROKE = 7;
/** One arc size for every card's figure (the picks, the label boards): fixed, the same in every corner and card. */
export const CARD_ARC_RADIUS = 48;
const markRadius = (radius, stroke) => Math.max(radius, stroke * ARC_PER_STROKE);

export function drawTriangleGroup(vertices, { labels = null, ticks = false, arcs = false, square = true, stroke = 6, labelSize = 22, radius: baseRadius = 34, pxPerCm = PX_PER_CM, unit = 'cm', highlight = null, className = '' } = {}) {
  const radius = markRadius(baseRadius, stroke);
  const m = measure(vertices, pxPerCm);
  const g = svgEl('g', { class: `ws-figure-group ${className}`.trim() });
  const angleHue = valueHues(m.shownDeg);
  const sideHue = valueHues(m.shownCm);
  const showAngles = labels === 'angles' || labels === 'both';

  // Layered as the live triangle: every side's pale rim first, then the corner marks, then every side's ink. A side's
  // rim drawn over its neighbour's ink cut a pale seam into each joint, and rims over the marks parted the slice
  // and its arc from the lines; now the slice and the arc run right up to the ink.
  const rims = svgEl('g', { class: 'ws-figure__sides ws-figure__rims' });
  const sides = svgEl('g', { class: 'ws-figure__sides' });
  for (let i = 0; i < 3; i += 1) {
    const [x1, y1] = vertices[i];
    const [x2, y2] = vertices[(i + 1) % 3];
    const attrs = { x1: fmt(x1), y1: fmt(y1), x2: fmt(x2), y2: fmt(y2), 'data-index': i };
    const strong = highlight === 'equal' && m.equalSides[i];
    rims.appendChild(svgEl('line', { ...attrs, class: 'ws-figure__edge', style: `stroke-width:${fmt(stroke + 3)}` }));
    sides.appendChild(svgEl('line', { ...attrs, class: `ws-figure__body${strong ? ' is-strong' : ''}`, style: `stroke-width:${fmt(stroke)}` }));
  }
  g.appendChild(rims);

  // Corner marks over the rims, UNDER the ink: a slice rimmed by its arc, or the right-angle square.
  const corners = svgEl('g', { class: 'ws-figure__marks' });
  for (let i = 0; i < 3; i += 1) {
    const isRight = m.rightAt === i;
    const strong = (highlight === 'right' && isRight) || (highlight === 'obtuse' && m.obtuseAt === i) || highlight === 'acute';
    const tint = `ws-corner--${m.obtuseAt === i ? 'obtuse' : angleHue[i]}${strong ? ' is-strong' : ''}`;
    if (square && isRight && (arcs || showAngles)) {
      const sq = squarePoints(vertices, i, radius * 0.72).split(' ');
      corners.appendChild(svgEl('path', { d: `M ${fmt(vertices[i][0])} ${fmt(vertices[i][1])} L ${sq.join(' L ')} Z`, class: `ws-figure__wedge ${tint}` }));
      corners.appendChild(svgEl('polyline', { points: sq.join(' '), class: `ws-figure__square ${tint}` }));
    } else if (arcs) {
      const arc = arcPath(vertices, i, radius);
      corners.appendChild(svgEl('path', { d: `M ${fmt(vertices[i][0])} ${fmt(vertices[i][1])} L ${arc.slice(2)} Z`, class: `ws-figure__wedge ${tint}` }));
      corners.appendChild(svgEl('path', { d: arc, class: `ws-figure__arc ${tint}` }));
    }
  }
  g.appendChild(corners);
  g.appendChild(sides);

  const marks = svgEl('g', { class: 'ws-figure__ticks' });
  if (ticks) {
    m.equalSides.forEach((equal, i) => {
      if (equal) marks.appendChild(svgEl('line', { ...tickSegment(vertices, i, Math.max(7, stroke * 1.3)), class: 'ws-figure__tick', style: `stroke-width:${fmt(Math.max(2.5, stroke * 0.55))}` }));
    });
  }
  g.appendChild(marks);
  for (let i = 0; i < 3; i += 1) {
    const [x, y] = vertices[i];
    g.appendChild(svgEl('circle', { cx: fmt(x), cy: fmt(y), r: fmt(Math.max(3.5, stroke * 0.75)), class: 'ws-figure__node' }));
  }
  for (const { kind, i, text, at: [x, y] } of labelLayout(vertices, m, { labels, arcs, square, stroke, labelSize, radius, unit })) {
    const tint = kind === 'side' ? `ws-figure__label--side ws-sidehue--${sideHue[i]}` : `ws-figure__label--angle ws-corner--${m.obtuseAt === i ? 'obtuse' : angleHue[i]}`;
    g.appendChild(svgEl('text', { x: fmt(x), y: fmt(y), 'data-index': i, class: `ws-figure__label ${tint}`, style: `font-size:${labelSize}px` }, [document.createTextNode(text)]));
  }
  return { group: g, vertices, measured: m };
}

/**
 * The values a figure shows and where they sit (shared by the drawing and by the fit, so a card is sized to what
 * is really on it). Side lengths: clear of the line and its tick whichever way the side runs (the gap grows by half
 * the text's extent along the side's normal: its width on an upright side, its height on a flat one). Angles:
 * inside the corner, along its bisector (QA row 25).
 */
function labelLayout(vertices, m, { labels, arcs, square, stroke, labelSize, radius: baseRadius, unit = 'cm' }) {
  const radius = markRadius(baseRadius, stroke);   // the arc the drawing really uses, so a value clears it
  const out = [];
  if (labels === 'sides' || labels === 'both') {
    for (let i = 0; i < 3; i += 1) {
      const text = unit === 'cm' ? m.shownCm[i] : m.shownCm[i].replace(/cm$/, unit);   // a plan's lengths read in metres
      const n = outwardNormal(vertices, i);
      const gap = stroke + 8 + Math.abs(n[0]) * (text.length * labelSize * 0.29) + Math.abs(n[1]) * (labelSize * 0.55);
      out.push({ kind: 'side', i, text, at: sideLabelPoint(vertices, i, gap) });
    }
  }
  if (labels === 'angles' || labels === 'both') {
    const texts = [0, 1, 2].map((i) => formatDeg(m.shownDeg[i]));
    const points = [0, 1, 2].map((i) => insideLabelPoint(vertices, i, { radius: (arcs || (square && m.rightAt === i)) ? radius : 0, fontSize: labelSize, text: texts[i] }));
    // A flat or small figure can leave no room inside a corner: its value would cross the far side or drift off
    // towards another corner (a 30° beside a shallow 120°). That value sits just outside its own corner instead.
    for (let i = 0; i < 3; i += 1) {
      if (!boxInTriangle(vertices, points[i], texts[i].length * labelSize * 0.29 + 2, labelSize * 0.5)) points[i] = outsideLabelPoint(vertices, i, texts[i], labelSize);
    }
    placeClearOfEachOther(vertices, points, texts, m.shownDeg, labelSize);
    for (let i = 0; i < 3; i += 1) out.push({ kind: 'angle', i, text: texts[i], at: points[i] });
  }
  return out;
}

/** The box of everything a figure draws: its corners (with their dots and the lines' pale rims) and its values. */
function figureBox(vertices, m, opts) {
  const r = Math.max(3.5, opts.stroke * 0.75) + 2;
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const grow = (x, y, hw, hh) => { box.x0 = Math.min(box.x0, x - hw); box.x1 = Math.max(box.x1, x + hw); box.y0 = Math.min(box.y0, y - hh); box.y1 = Math.max(box.y1, y + hh); };
  for (const [x, y] of vertices) grow(x, y, r, r);
  for (const { text, at: [x, y] } of labelLayout(vertices, m, opts)) grow(x, y, text.length * opts.labelSize * 0.29 + 4, opts.labelSize * 0.5 + 4);
  return box;
}

/** A spec placed at a given size: corners in px around (cx, cy), and the scale used. */
export function placeSpec(spec, { cx, cy, pxPerCm }) {
  return layoutFromSpec(spec, { cx, cy, pxPerCm });
}

/** The scale that fits a spec into a box of `width` x `height` px with `pad` px around it. */
export function fitScale(spec, width, height, pad) {
  const pts = cmPointsFromSpec(spec);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const spanX = Math.max(...xs) - Math.min(...xs);
  const spanY = Math.max(...ys) - Math.min(...ys);
  return Math.min(MAX_SCALE, (width - pad * 2) / spanX, (height - pad * 2) / spanY);
}

/**
 * Figures side by side at ONE scale (so their lengths compare), every base on one line: the biggest scale at which
 * the row, its values included, fits `width` x `height` with `gap` px between neighbours (measured from what each
 * figure really draws, not a fixed pad: a length beside a slanted side mostly sits over its own base). Returns the
 * scale, the row's height and every figure's corners, the row's box running from (0, 0), centred in `width`.
 * `stroke(s)` is the line width at scale s. Options as drawTriangleGroup.
 */
export function fitRow(specs, { width, height, gap = 48, maxScale = Infinity, stroke = () => 6, ...options }) {
  const opts = { labels: null, arcs: false, square: true, labelSize: 22, radius: 34, ...options };
  const lay = (s) => {
    const figures = specs.map((spec) => {
      const pts = placeSpec(spec, { cx: 0, cy: 0, pxPerCm: s });
      const base = Math.max(...pts.map((p) => p[1]));
      const vertices = pts.map(([x, y]) => [x, y - base]);
      return { vertices, box: figureBox(vertices, measure(vertices, s), { ...opts, stroke: stroke(s) }) };
    });
    const w = figures.reduce((sum, f) => sum + f.box.x1 - f.box.x0, 0) + gap * (figures.length - 1);
    const y0 = Math.min(...figures.map((f) => f.box.y0));
    return { figures, w, h: Math.max(...figures.map((f) => f.box.y1)) - y0, y0 };
  };
  // Every extent is (a part that grows with the scale) + (the values' fixed size): two probes solve for the scale.
  let s = 40;
  for (let pass = 0; pass < 4; pass += 1) {
    const a = lay(s);
    const b = lay(s * 1.1);
    const pw = (b.w - a.w) / (0.1 * s);
    const ph = (b.h - a.h) / (0.1 * s);
    s = Math.min(maxScale, (width - (a.w - pw * s)) / pw, (height - (a.h - ph * s)) / ph);
  }
  const row = lay(s);
  let x = (width - row.w) / 2;
  const figures = row.figures.map((f) => {
    const dx = x - f.box.x0;
    x += f.box.x1 - f.box.x0 + gap;
    const vertices = f.vertices.map(([vx, vy]) => [vx + dx, vy - row.y0]);
    const xs = vertices.map((p) => p[0]);
    return { vertices, cx: (Math.min(...xs) + Math.max(...xs)) / 2 };
  });
  return { scale: s, height: row.h, figures };
}

/** A figure fitted into its own <svg> of width x height (cards). Options as drawTriangleGroup, plus pad. */
export function buildTriangleFigure(spec, { width = 260, height = 200, pad = 34, maxScale = MAX_SCALE, ...options } = {}) {
  // `pad` is the margin round everything drawn. The values stick out of the shape by a fixed number of px whatever
  // its scale, so the shape takes all the room they leave (a flat triangle is not shrunk for labels it has not got
  // on top), and shape and values together are centred in the box.
  const opts = { labels: null, arcs: false, square: true, stroke: 6, labelSize: 22, radius: 34, ...options };
  const labelPad = opts.labels === 'sides' || opts.labels === 'both' ? pad + opts.labelSize * 1.6 : pad;
  let scale = Math.min(maxScale, fitScale(spec, width, height, labelPad));   // a first guess: the passes refine it
  let vertices = placeSpec(spec, { cx: width / 2, cy: height / 2, pxPerCm: scale });
  for (let pass = 0; pass < 3; pass += 1) {
    const xs = vertices.map((p) => p[0]);
    const ys = vertices.map((p) => p[1]);
    const box = figureBox(vertices, measure(vertices, scale), opts);
    const spanX = (Math.max(...xs) - Math.min(...xs)) / scale;
    const spanY = (Math.max(...ys) - Math.min(...ys)) / scale;
    const outX = (Math.min(...xs) - box.x0) + (box.x1 - Math.max(...xs));
    const outY = (Math.min(...ys) - box.y0) + (box.y1 - Math.max(...ys));
    scale = Math.min(maxScale, (width - 2 * pad - outX) / spanX, (height - 2 * pad - outY) / spanY);
    vertices = placeSpec(spec, { cx: width / 2, cy: height / 2, pxPerCm: scale });
  }
  const box = figureBox(vertices, measure(vertices, scale), opts);
  const shift = [width / 2 - (box.x0 + box.x1) / 2, height / 2 - (box.y0 + box.y1) / 2];
  vertices = vertices.map(([x, y]) => [x + shift[0], y + shift[1]]);
  const svg = svgEl('svg', { class: 'ws-figure', viewBox: `0 0 ${width} ${height}`, width, height, 'aria-hidden': 'true' });
  const drawn = drawTriangleGroup(vertices, { ...options, pxPerCm: scale });
  svg.appendChild(drawn.group);
  return { svg, vertices, measured: drawn.measured, scale };
}
