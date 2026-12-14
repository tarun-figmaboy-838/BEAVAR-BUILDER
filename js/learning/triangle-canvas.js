/**
 * The workshop's live triangle, drawn as SVG on the blueprint card from exact corners: side lengths, angle
 * arcs, ticks and the right-angle square are computed from the shape every frame. Corners can be dragged
 * (pointer capture, touch, a wide invisible hit area); while a goal is set, a corner near a position that
 * makes the goal true snaps onto it.
 *
 * Everything sits under one camera (`.ws-camera`): moving or zooming it frames the shape for a screen
 * without ever changing a corner, a length or an angle. The construction tools (a tape measure along a
 * side, a protractor on a corner) are drawn to the same scale, so what they read is what the labels say.
 */
import { measure, formatDeg, constrainVertex, snapVertex, goalMet, solutionFor, vec, PX_PER_CM } from './triangle-model.js';
import { svgEl, fmt, sideLabelPoint, arcPath, squarePoints, tickSegment, cornerFrame, outwardNormal, centroid, valueHues } from './triangle-draw.js';
import { drawTriangleGroup, insideLabelPoint } from './triangle-figure.js';
import { createDraftingPen } from './drafting-pen.js';
import { tween, easings, wait, prefersReducedMotion, playClassAnimation } from '../core/motion.js';

const VERTEX_HIT_RADIUS = 46;
const DEFAULT_VISIBLE = Object.freeze({ sides: true, vertices: true, sideLabels: false, angleArcs: false, angleLabels: false, ticks: false, square: false, questionMarks: false });

/** Every corner mark is the same size, big enough to read at a glance. */
const CORNER_RADIUS = 70;
/** How long the light takes to run along one side / round one corner: slow enough to follow (user: "look fast"). */
const TRACE_SIDE_MS = 600;
const TRACE_CORNER_MS = 500;
/** The right-angle square: the same share of the corner as on the card figures. */
const SQUARE = CORNER_RADIUS * 0.72;
const ANGLE_FONT = 30;
/** How far each side's fine construction line runs on past its corners. */
const OVERSHOOT = 26;
/** Dimension lines: the gap kept round the value, arrowheads, and where the extension lines start and stop. */
const DIM = Object.freeze({ gap: 8, halfHeight: 19, head: 13, headHalf: 4.5, extFrom: 9, extPast: 9 });
const normaliseSet = (value) => (value === true ? [0, 1, 2] : Array.isArray(value) ? value : []);
let clipCount = 0;

export function createTriangleCanvas({ host, width, height, audio }) {
  const svg = svgEl('svg', { class: 'ws-canvas', viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true' });
  host.appendChild(svg);
  const defs = svgEl('defs');
  svg.appendChild(defs);
  // The tools' materials: the tape's yellow steel, the protractor's clear acrylic.
  const gradient = (id, stops, attrs) => {
    const g = svgEl('linearGradient', { id, ...attrs });
    stops.forEach(([offset, color]) => g.appendChild(svgEl('stop', { offset, 'stop-color': color })));
    defs.appendChild(g);
  };
  gradient('ws-tape-steel', [['0', '#ffe680'], ['0.45', '#f7c936'], ['1', '#dba01c']], { x1: 0, y1: 0, x2: 0, y2: 1 });
  gradient('ws-acrylic', [['0', 'rgba(214, 240, 255, 0.78)'], ['1', 'rgba(150, 205, 240, 0.42)']], { x1: 0, y1: 0, x2: 1, y2: 1 });
  const cam = svgEl('g', { class: 'ws-camera' });
  const figLayer = svgEl('g', { class: 'ws-figures' });
  const tri = svgEl('g', { class: 'ws-tri' });
  // The sides' pale halos lie under the corner marks, so a corner's fill and arc run right up to the side's ink
  // (a halo on top cut a gap between them); the marks still sit UNDER the sides' ink (QA row 20).
  const haloLayer = svgEl('g', { class: 'ws-halos' });
  const markLayer = svgEl('g', { class: 'ws-marks' });
  const sideLayer = svgEl('g', { class: 'ws-sides' });
  const dimLayer = svgEl('g', { class: 'ws-dims' });           // dimension lines: under the values they carry
  const labelLayer = svgEl('g', { class: 'ws-labels' });
  const toolLayer = svgEl('g', { class: 'ws-tools' });
  const fxLayer = svgEl('g', { class: 'ws-fx' });
  tri.append(haloLayer, markLayer, sideLayer, dimLayer, labelLayer);
  cam.append(figLayer, tri, toolLayer, fxLayer);
  svg.appendChild(cam);

  const sides = [0, 1, 2].map((i) => {
    const group = svgEl('g', { class: 'ws-side', 'data-index': i });
    const edge = svgEl('line', { class: 'ws-side__edge' });
    const over = svgEl('line', { class: 'ws-side__over' });         // the draughtsman's overshoot past both corners
    const body = svgEl('line', { class: 'ws-side__body' });
    const tick = svgEl('line', { class: 'ws-tick' });
    group.append(body, tick);
    sideLayer.appendChild(group);
    // The halo's own group wears the side's classes and tone (hidden, emphasis, pulse...), whoever sets them.
    const halo = svgEl('g', { class: 'ws-side', 'data-index': i });
    halo.append(edge, over);
    haloLayer.appendChild(halo);
    const mirror = () => {
      halo.setAttribute('class', group.getAttribute('class'));
      if (group.dataset.tone) halo.dataset.tone = group.dataset.tone; else delete halo.dataset.tone;
    };
    new MutationObserver(mirror).observe(group, { attributes: true, attributeFilter: ['class', 'data-tone'] });
    return { group, edge, over, body, tick };
  });
  const angles = [0, 1, 2].map((i) => {
    const mark = svgEl('g', { class: 'ws-angle ws-angle--mark', 'data-index': i });
    const wedge = svgEl('path', { class: 'ws-angle__wedge' });
    const arc = svgEl('path', { class: 'ws-angle__arc' });
    const square = svgEl('polyline', { class: 'ws-angle__square' });
    mark.append(wedge, arc, square);
    markLayer.appendChild(mark);
    const group = svgEl('g', { class: 'ws-angle ws-angle--value', 'data-index': i });
    const label = svgEl('text', { class: 'ws-angle__label' });
    const query = svgEl('text', { class: 'ws-angle__query' }, [document.createTextNode('?')]);
    group.append(label, query);
    labelLayer.appendChild(group);
    return { group, mark, wedge, arc, square, label, query };
  });
  const sideLabels = [0, 1, 2].map((i) => {
    const group = svgEl('g', { class: 'ws-side-label', 'data-index': i });
    const text = svgEl('text', { class: 'ws-side-label__text' });
    group.append(text);
    labelLayer.appendChild(group);
    // Its dimension line, in its own layer (under every value); it wears the value's state (hidden, pop, emphasis).
    const dim = svgEl('g', { class: 'ws-dim', 'data-index': i });
    const ext = svgEl('path', { class: 'ws-dim__ext' });
    const line = svgEl('path', { class: 'ws-dim__line' });
    const heads = svgEl('path', { class: 'ws-dim__head' });
    dim.append(ext, line, heads);
    dimLayer.appendChild(dim);
    const mirror = () => dim.setAttribute('class', group.getAttribute('class').replace('ws-side-label', 'ws-dim'));
    new MutationObserver(mirror).observe(group, { attributes: true, attributeFilter: ['class'] });
    return { group, text, dim, ext, line, heads };
  });
  const vertices = [0, 1, 2].map((i) => {
    const group = svgEl('g', { class: 'ws-vertex', 'data-index': i });
    const hit = svgEl('circle', { class: 'ws-vertex__hit', r: VERTEX_HIT_RADIUS });
    const point = svgEl('g', { class: 'ws-vertex__point' });      // the dot that breathes / pulses as one piece
    const plate = svgEl('circle', { class: 'ws-vertex__plate', r: 11 });
    const bolt = svgEl('circle', { class: 'ws-vertex__bolt', r: 4 });
    point.append(plate, bolt);
    group.append(hit, point);
    tri.appendChild(group);
    return { group, hit, point, plate, bolt };
  });

  let points = [[width / 2, 120], [width / 2 - 180, 420], [width / 2 + 180, 420]];
  let visible = { ...DEFAULT_VISIBLE, sides: false, vertices: false };     // nothing until a screen places its triangle
  let pxPerCm = PX_PER_CM;              // bigger on the measuring screens (setZoom), 1 cm stays 1 cm
  let measured = measure(points, pxPerCm);
  let drag = { enabled: false, goal: null, bounds: null, silentSnaps: false, onChange: null, onRelease: null, onPick: null };
  let active = null;      // the drag in progress
  let lastSnap = null;
  let hint = null;
  let camera = { tx: 0, ty: 0, k: 1 };
  let figures = [];
  const chips = [];
  const reduced = () => prefersReducedMotion();
  // The pencil stays under the narration banner (the strip over the sheet): it leans over near the top.
  const banner = () => svg.closest('.workshop')?.querySelector('.ws-narration:not([hidden])')?.getBoundingClientRect() ?? null;
  const pen = createDraftingPen(toolLayer, { reduced, avoid: banner });

  const setHidden = (element, hidden) => element.classList.toggle('ws-hidden', hidden);
  const inSet = (value, i) => value === true || (Array.isArray(value) && value.includes(i));
  const angleClass = (a, cls, on) => { a.group.classList.toggle(cls, on); a.mark.classList.toggle(cls, on); };

  /* ---------- Drawing ---------- */
  /** Corner i's arc at radius r, trimmed to the space between the two sides. */
  function cornerArc(pts, i, r = CORNER_RADIUS, fraction = 1) {
    const { u, w, theta } = cornerFrame(pts, i);
    const v = pts[i];
    const sign = vec.cross(u, w) > 0 ? 1 : -1;
    const trim = Math.min(theta * 0.3, Math.asin(Math.min(0.9, 8 / r)));
    const a0 = trim;
    const a1 = trim + (theta - 2 * trim) * fraction;
    const dir = (a) => [u[0] * Math.cos(a) - sign * u[1] * Math.sin(a), sign * u[0] * Math.sin(a) + u[1] * Math.cos(a)];
    const p0 = vec.add(v, vec.mul(dir(a0), r));
    const p1 = vec.add(v, vec.mul(dir(a1), r));
    return `M ${fmt(p0[0])} ${fmt(p0[1])} A ${r} ${r} 0 0 ${sign > 0 ? 1 : 0} ${fmt(p1[0])} ${fmt(p1[1])}`;
  }
  /** Where corner i's value goes: inside the triangle, along the corner's bisector, past its mark. */
  const cornerLabelPoint = (pts, i, text) => insideLabelPoint(pts, i, { radius: CORNER_RADIUS, fontSize: ANGLE_FONT, text });
  /** The filled slice of corner i: from the vertex out to the arc and back (the arc may be partly swept). */
  function wedgePath(pts, i, radius = CORNER_RADIUS, fraction = 1) {
    const v = pts[i];
    return `M ${fmt(v[0])} ${fmt(v[1])} L ${arcPath(pts, i, radius, fraction).slice(2)} Z`;
  }

  /**
   * A side's dimension line, the way an engineer gives a length: extension lines out from both corners, a fine
   * line parallel to the side through the value, broken where the value is written, an arrowhead at each end.
   */
  function drawDimension(label, a, b, normal, centre, halfWidth) {
    const along = vec.unit(vec.sub(b, a));
    const length = vec.length(vec.sub(b, a));
    const offset = vec.dot(vec.sub(centre, a), normal);              // the value's own distance from the side
    const start = vec.add(a, vec.mul(normal, offset));
    const at = (t) => vec.add(start, vec.mul(along, t));
    const mid = vec.dot(vec.sub(centre, start), along);
    const reach = Math.min(halfWidth / Math.max(1e-3, Math.abs(along[0])), DIM.halfHeight / Math.max(1e-3, Math.abs(along[1]))) + DIM.gap;
    const pieces = [];
    if (mid - reach > DIM.head + 4) pieces.push([at(0), at(mid - reach)]);
    if (mid + reach < length - DIM.head - 4) pieces.push([at(mid + reach), at(length)]);
    label.line.setAttribute('d', pieces.map(([p, q]) => `M ${fmt(p[0])} ${fmt(p[1])} L ${fmt(q[0])} ${fmt(q[1])}`).join(' '));
    const ext = (p) => {
      const from = vec.add(p, vec.mul(normal, DIM.extFrom));
      const to = vec.add(p, vec.mul(normal, offset + Math.sign(offset) * DIM.extPast));
      return `M ${fmt(from[0])} ${fmt(from[1])} L ${fmt(to[0])} ${fmt(to[1])}`;
    };
    label.ext.setAttribute('d', `${ext(a)} ${ext(b)}`);
    const head = (tip, dir) => {
      const base = vec.add(tip, vec.mul(dir, DIM.head));
      const p = vec.add(base, vec.mul(normal, DIM.headHalf));
      const q = vec.sub(base, vec.mul(normal, DIM.headHalf));
      return `M ${fmt(tip[0])} ${fmt(tip[1])} L ${fmt(p[0])} ${fmt(p[1])} L ${fmt(q[0])} ${fmt(q[1])} Z`;
    };
    label.heads.setAttribute('d', pieces.length ? `${head(at(0), along)} ${head(at(length), vec.mul(along, -1))}` : '');
  }

  /** Positions every element from the current corners; cheap enough to run on every pointer move. */
  function render() {
    measured = measure(points, pxPerCm);
    const angleHue = valueHues(measured.shownDeg);                // equal angles (as shown) share a colour
    const sideHue = valueHues(measured.shownCm);                  // equal lengths share a colour
    for (let i = 0; i < 3; i += 1) {
      const [x1, y1] = points[i];
      const [x2, y2] = points[(i + 1) % 3];
      const s = sides[i];
      for (const line of [s.edge, s.body]) {
        line.setAttribute('x1', fmt(x1)); line.setAttribute('y1', fmt(y1));
        line.setAttribute('x2', fmt(x2)); line.setAttribute('y2', fmt(y2));
      }
      const along = vec.unit([x2 - x1, y2 - y1]);
      s.over.setAttribute('x1', fmt(x1 - along[0] * OVERSHOOT)); s.over.setAttribute('y1', fmt(y1 - along[1] * OVERSHOOT));
      s.over.setAttribute('x2', fmt(x2 + along[0] * OVERSHOOT)); s.over.setAttribute('y2', fmt(y2 + along[1] * OVERSHOOT));
      const tick = tickSegment(points, i, 13);
      for (const [key, value] of Object.entries(tick)) s.tick.setAttribute(key, value);
      setHidden(s.group, !visible.sides);
      setHidden(s.tick, !(visible.ticks && measured.equalSides[i]));

      const v = vertices[i];
      v.group.setAttribute('transform', `translate(${fmt(points[i][0])} ${fmt(points[i][1])})`);
      setHidden(v.group, !visible.vertices);

      const a = angles[i];
      const isRight = measured.rightAt === i;
      a.arc.setAttribute('d', cornerArc(points, i));
      a.wedge.setAttribute('d', wedgePath(points, i));
      a.square.setAttribute('points', squarePoints(points, i, SQUARE));
      const showArc = inSet(visible.angleArcs, i);
      const showSquare = (visible.square || showArc) && isRight;      // a right angle is marked with its square, never a curve
      if (showSquare) {
        const [p1, p2, p3] = squarePoints(points, i, SQUARE).split(' ');
        a.wedge.setAttribute('d', `M ${fmt(points[i][0])} ${fmt(points[i][1])} L ${p1} L ${p2} L ${p3} Z`);
      }
      setHidden(a.arc, !showArc || showSquare);
      setHidden(a.wedge, !showArc && !showSquare);
      setHidden(a.square, !showSquare);
      a.label.textContent = formatDeg(measured.shownDeg[i]);
      const [lx, ly] = cornerLabelPoint(points, i, a.label.textContent);
      for (const t of [a.label, a.query]) { t.setAttribute('x', fmt(lx)); t.setAttribute('y', fmt(ly)); }
      setHidden(a.label, !inSet(visible.angleLabels, i));
      setHidden(a.query, !inSet(visible.questionMarks, i) || inSet(visible.angleLabels, i));
      a.group.dataset.hue = String(angleHue[i]);
      a.mark.dataset.hue = String(angleHue[i]);
      angleClass(a, 'is-right', isRight);
      angleClass(a, 'is-obtuse', measured.obtuseAt === i);

      const l = sideLabels[i];
      l.group.dataset.hue = String(sideHue[i]);
      l.text.textContent = measured.shownCm[i];
      // The number sits clear of the line and its equal-side tick whichever way the side runs: its edge nearest
      // the line stays 34 px off it, and a longer or shorter number ("4.9 cm" -> "5 cm" in a drag) only grows or
      // shrinks sideways from that edge (it never hops up or down the slope).
      const normal = outwardNormal(points, i);
      const half = l.text.textContent.length * 10.8;                  // half the number's width (34 px type)
      const nx = Math.abs(normal[0]);
      const gap = 34 + Math.abs(normal[1]) * 20 + nx * (1 - nx) * half;
      const [px, py] = sideLabelPoint(points, i, gap);
      const sx = px + normal[0] * half;
      const sy = py;
      l.text.setAttribute('x', fmt(sx)); l.text.setAttribute('y', fmt(sy));
      drawDimension(l, points[i], points[(i + 1) % 3], normal, [sx, sy], half);
      setHidden(l.group, !inSet(visible.sideLabels, i));
    }
    tri.dataset.bySides = measured.bySides;
    tri.dataset.byAngles = measured.byAngles;
  }

  /* ---------- Camera: frames the shape, never changes it ---------- */
  function applyCamera() {
    cam.setAttribute('transform', `translate(${fmt(camera.tx)} ${fmt(camera.ty)}) scale(${camera.k.toFixed(4)})`);
  }
  async function moveCamera(target, { duration = 1000, signal, ease = easings.inOutCubic } = {}) {
    const from = { ...camera };
    const to = { tx: target.tx ?? 0, ty: target.ty ?? 0, k: target.k ?? 1 };
    if (reduced() || duration <= 0 || (Math.abs(to.k - from.k) < 1e-4 && Math.hypot(to.tx - from.tx, to.ty - from.ty) < 0.5)) {
      camera = to;
      applyCamera();
      return;
    }
    await tween({ duration, ease, signal, onUpdate: (t) => {
      // Zoom in log space so the move reads as one even push.
      const k = Math.exp(Math.log(from.k) + (Math.log(to.k) - Math.log(from.k)) * t);
      const s = Math.abs(to.k - from.k) < 1e-4 ? t : (k - from.k) / (to.k - from.k);
      camera = { k, tx: from.tx + (to.tx - from.tx) * s, ty: from.ty + (to.ty - from.ty) * s };
      applyCamera();
    } });
    camera = to;
    applyCamera();
  }
  const toView = (p) => [p[0] * camera.k + camera.tx, p[1] * camera.k + camera.ty];
  const fromView = (p) => [(p[0] - camera.tx) / camera.k, (p[1] - camera.ty) / camera.k];
  /** The camera that shows `box` (world px) as large as fits in `room` (view px), never zooming in past `maxK`. */
  function cameraToFit(box, room, maxK = 1) {
    const k = Math.min(maxK, room.w / Math.max(1, box.w), room.h / Math.max(1, box.h));
    return { k, tx: room.x + room.w / 2 - k * (box.x + box.w / 2), ty: room.y + room.h / 2 - k * (box.y + box.h / 2) };
  }
  /** The camera that lays the figure (corners `fromPts`) exactly over `toPts` (both world px; same shape, any scale). */
  function cameraOnto(fromPts, toPts) {
    const k = vec.dist(toPts[0], toPts[1]) / Math.max(1e-6, vec.dist(fromPts[0], fromPts[1]));
    const [cx, cy] = centroid(fromPts);
    const [tx, ty] = centroid(toPts);
    return { k, tx: tx - k * cx, ty: ty - k * cy };
  }

  /* ---------- Pointer mapping (through the stage scale, the world transform and the camera) ---------- */
  function toSvg(clientX, clientY) {
    const matrix = cam.getScreenCTM();
    if (!matrix) return [clientX, clientY];
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return [point.x, point.y];
  }
  function toClient(x, y) {
    const matrix = cam.getScreenCTM();
    if (!matrix) return { x, y };
    const point = new DOMPoint(x, y).matrixTransform(matrix);
    return { x: point.x, y: point.y };
  }
  /** The drag bounds in world px: the given view rectangle seen through the camera. */
  function worldBounds(view) {
    const [left, top] = fromView([view.left, view.top]);
    const [right, bottom] = fromView([view.right, view.bottom]);
    return { left, top, right, bottom };
  }

  /* ---------- Dragging ---------- */
  function onPointerDown(index, event) {
    if (!drag.enabled || active) return;
    event.preventDefault();
    const group = vertices[index].group;
    try { group.setPointerCapture(event.pointerId); } catch { /* older browsers */ }
    const pointer = toSvg(event.clientX, event.clientY);
    active = { index, pointerId: event.pointerId, offset: vec.sub(points[index], pointer), moved: false, from: [...points[index]] };
    group.classList.add('is-dragging');
    svg.classList.add('is-dragging');
    clearHint();
    audio?.play('vertexPick');
    drag.onPick?.(index);
  }
  function onPointerMove(event) {
    if (!active || event.pointerId !== active.pointerId) return;
    event.preventDefault();
    const bounds = drag.bounds ? worldBounds(drag.bounds) : null;
    const wanted = vec.add(toSvg(event.clientX, event.clientY), active.offset);
    const constrained = constrainVertex(active.index, wanted, points, bounds);
    const { point, snapped } = snapVertex(drag.goal, active.index, constrained, points);
    const settled = constrainVertex(active.index, point, points, bounds);
    points = points.map((p, i) => (i === active.index ? settled : p));
    if (vec.dist(settled, active.from) > 4) active.moved = true;
    render();
    if (snapped !== lastSnap) {
      lastSnap = snapped;
      if (snapped && !drag.silentSnaps) {
        audio?.play(snapped === 'equal' || snapped === 'equilateral' ? 'snapEqual' : 'snapRight');
        sparkleAt(points[active.index], { count: 5 });
      }
      tri.classList.toggle('is-snapped', Boolean(snapped));
    }
    drag.onChange?.(measured, { snapped, goalMet: goalMet(drag.goal, measured) });
  }
  function endDrag(event) {
    if (!active || (event && event.pointerId !== active.pointerId)) return;
    const { index, moved, from } = active;
    vertices[index].group.classList.remove('is-dragging');
    svg.classList.remove('is-dragging');
    tri.classList.remove('is-snapped');
    active = null;
    lastSnap = null;
    // A gesture the device broke off (pointercancel: a system swipe, a call, a palm; or the capture lost without a
    // pointerup) is not the learner's try (bug sheet L-04): the corner goes back where it was and nothing is counted.
    const cancelled = Boolean(event) && event.type !== 'pointerup';
    if (cancelled && moved) {
      points = points.map((p, i) => (i === index ? from : p));
      render();
    }
    // Released by the pointer (not cancelled by the screen): one completed attempt, unless the device cancelled it.
    if (event) drag.onRelease?.(measured, { moved, cancelled, goalMet: !cancelled && goalMet(drag.goal, measured), index });
  }
  vertices.forEach((v, index) => {
    v.group.addEventListener('pointerdown', (event) => onPointerDown(index, event));
    v.group.addEventListener('pointermove', onPointerMove);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) v.group.addEventListener(type, endDrag);
  });
  svg.addEventListener('contextmenu', (event) => event.preventDefault());

  /* ---------- Hints ---------- */
  function clearHint() {
    hint?.remove();
    hint = null;
    for (const v of vertices) v.group.classList.remove('is-hinted');
    for (const a of angles) a.group.classList.remove('is-hinted');
  }
  function currentBounds() { return drag.bounds ? worldBounds(drag.bounds) : null; }
  /** Which way corner `index` should go: towards the nearest position that meets the goal. */
  function hintDirection(index) {
    const from = points[index];
    const target = solutionFor(drag.goal, index, points, currentBounds());
    const away = vec.sub(target, from);
    return { from, target, dir: vec.length(away) > 24 ? vec.unit(away) : vec.mul(outwardNormal(points, (index + 1) % 3), 1) };
  }
  /** Where the ghost hand should carry corner i (view px): from the corner, the way the hint arrow points. */
  function ghostPath(index) {
    if (!drag.goal) return null;
    const { from, dir } = hintDirection(index);
    return [toView(from), toView(vec.add(from, vec.mul(dir, 120)))];
  }
  function showHint(index) {
    clearHint();
    const from = points[index];
    const { dir } = hintDirection(index);
    const start = vec.add(from, vec.mul(dir, 30));
    const shaftEnd = vec.add(from, vec.mul(dir, 66));
    const ghost = vec.add(from, vec.mul(dir, 102));
    const n = vec.perp(dir);
    const base = vec.add(from, vec.mul(dir, 64));
    const head = [vec.add(from, vec.mul(dir, 84)), vec.add(base, vec.mul(n, 10)), vec.sub(base, vec.mul(n, 10))].map((p) => `${fmt(p[0])},${fmt(p[1])}`).join(' ');
    const group = svgEl('g', { class: 'ws-hint' });
    group.append(
      svgEl('line', { class: 'ws-hint__line', x1: fmt(start[0]), y1: fmt(start[1]), x2: fmt(shaftEnd[0]), y2: fmt(shaftEnd[1]) }),
      svgEl('polygon', { class: 'ws-hint__arrow', points: head }),
      svgEl('circle', { class: 'ws-hint__ghost', cx: fmt(ghost[0]), cy: fmt(ghost[1]), r: 11 }),
    );
    fxLayer.appendChild(group);
    hint = group;
    vertices.forEach((v, i) => v.group.classList.toggle('is-hinted', i === index));
    // The arrow and its ghost go first: if they cross this corner's value, the value steps back until the drag
    // starts (it is back, and live, as soon as the corner moves).
    const text = angles[index].label.textContent;
    const [lx, ly] = cornerLabelPoint(points, index, text);
    const hw = text.length * ANGLE_FONT * 0.29 + 16;
    const hh = ANGLE_FONT * 0.5 + 16;
    const crossed = Array.from({ length: 13 }, (_, k) => vec.add(from, vec.mul(dir, 30 + k * 7.6)))
      .some(([x, y]) => Math.abs(x - lx) < hw && Math.abs(y - ly) < hh);
    angles.forEach((a, i) => a.group.classList.toggle('is-hinted', crossed && i === index));
  }

  /* ---------- Small effects ---------- */
  function clearChips() {
    chips.splice(0).forEach((chip) => chip.remove());
  }
  /** A bold number beside side i (the "1, 2, 3" count of PDF L02): text alone, no tag behind it. */
  function showCountChip(index, text) {
    const [x, y] = sideLabelPoint(points, index, 46);
    const group = svgEl('g', { class: 'ws-coin', transform: `translate(${fmt(x)} ${fmt(y)})` });
    group.append(svgEl('text', { class: 'ws-coin__text', y: 1 }, [document.createTextNode(text)]));
    fxLayer.appendChild(group);
    chips.push(group);
    return playClassAnimation(group, 'is-pop', 500);
  }
  /** True when the corners run clockwise on screen (y down: a positive signed area). */
  const isClockwise = () => {
    const [p, q, r] = points;
    return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0;
  };
  /** Sides or corners in clockwise order on screen, starting from the top-most corner. */
  function clockwise(indices, { corners = false } = {}) {
    const cw = isClockwise();
    const top = points.reduce((best, p, i) => (p[1] < points[best][1] ? i : best), 0);
    // side i joins corner i to i+1: clockwise from the top means the side that leaves the top corner going clockwise.
    const startSide = cw ? top : (top + 2) % 3;
    const order = corners ? [0, 1, 2].map((n) => (cw ? top + n : top - n + 3) % 3) : [0, 1, 2].map((n) => (cw ? startSide + n : startSide - n + 3) % 3);
    return order.filter((i) => indices.includes(i));
  }
  /**
   * The light: every highlight runs a light along the named part, ONE AT A TIME, in the order asked (clockwise when
   * several are named at once). A part already lit, or waiting for its turn, is not lit again, and its number gives
   * one small pop as its own light starts (never a second pop, never a flash of the line). A new emphasis cancels the
   * lights still waiting but lets the running one finish; a new screen (clearTools) removes everything.
   * (User: "tracing animation look randomly play and duplicate flashing".)
   */
  let lightsFreeAt = 0;                 // when the last queued light ends
  let runningUntil = 0;                 // when the light now running ends
  const lightKeys = new Map();          // part -> when its light ends
  const lightTimers = new Set();
  function queueLight(key, duration, run) {
    if (reduced()) return;
    const now = performance.now();
    const keys = Array.isArray(key) ? key : [key];
    if (keys.every((k) => (lightKeys.get(k) ?? 0) > now)) return;
    const start = Math.max(now, lightsFreeAt);
    lightsFreeAt = start + duration;
    keys.forEach((k) => lightKeys.set(k, lightsFreeAt));
    const timer = setTimeout(() => {
      lightTimers.delete(timer);
      runningUntil = performance.now() + duration;
      run();
    }, start - now);
    lightTimers.add(timer);
  }
  const lightPending = (key) => (lightKeys.get(key) ?? 0) > performance.now();
  function cancelLights({ all = false } = {}) {
    lightTimers.forEach((timer) => clearTimeout(timer));
    lightTimers.clear();
    lightKeys.clear();
    if (all) {
      runningUntil = 0;
      fxLayer.querySelectorAll('.ws-trace').forEach((el) => el.remove());
    }
    lightsFreeAt = Math.max(runningUntil, 0);
  }
  /** A light runs along side i, clockwise round the triangle (a named side); its length pops as it starts. */
  function traceSide(index, { duration = TRACE_SIDE_MS } = {}) {
    queueLight(`side${index}`, duration, () => {
      const [a, b] = isClockwise() ? [points[index], points[(index + 1) % 3]] : [points[(index + 1) % 3], points[index]];
      runTrace(svgEl('line', { class: 'ws-trace', x1: fmt(a[0]), y1: fmt(a[1]), x2: fmt(b[0]), y2: fmt(b[1]), pathLength: 1 }), duration);
      playClassAnimation(sideLabels[index].group, 'is-pulse', 700);
    });
  }
  /** One light along several sides AT ONCE (a pair of equal sides, or all three): they read as one group, and the
   *  group is never cut short by the next word's light (one side of a pair lit, the other not, read as random). */
  function traceSidesTogether(indices, { duration = TRACE_SIDE_MS } = {}) {
    if (!indices.length) return;
    queueLight(indices.map((i) => `side${i}`), duration, () => {
      for (const index of indices) {
        const [a, b] = isClockwise() ? [points[index], points[(index + 1) % 3]] : [points[(index + 1) % 3], points[index]];
        runTrace(svgEl('line', { class: 'ws-trace', x1: fmt(a[0]), y1: fmt(a[1]), x2: fmt(b[0]), y2: fmt(b[1]), pathLength: 1 }), duration);
        playClassAnimation(sideLabels[index].group, 'is-pulse', 700);
      }
    });
  }
  /** The same light round the mark of corner i (along the square's two edges on a right angle); its value pops. */
  function traceAngle(index, { duration = TRACE_CORNER_MS } = {}) {
    queueLight(`angle${index}`, duration, () => {
      let d = cornerArc(points, index);
      if (measured.rightAt === index) {
        const [p, q, r] = squarePoints(points, index, SQUARE).split(' ');
        d = `M ${p} L ${q} L ${r}`;
      }
      runTrace(svgEl('path', { class: 'ws-trace', d, pathLength: 1 }), duration);
      playClassAnimation(angles[index].group, 'is-pulse', 700);
    });
  }
  function runTrace(el, duration) {
    el.style.strokeDasharray = '1 1';
    el.style.strokeDashoffset = '1';
    fxLayer.appendChild(el);
    const anim = el.animate?.([{ strokeDashoffset: 1, opacity: 1 }, { strokeDashoffset: 0, opacity: 1, offset: 0.7 }, { strokeDashoffset: 0, opacity: 0 }],
      { duration, easing: 'cubic-bezier(0.35, 0, 0.35, 1)', fill: 'both' });
    (anim?.finished ?? Promise.resolve()).catch(() => {}).finally(() => el.remove());
  }
  /** A few small sparks at a point (a snap, a success). */
  function sparkleAt([x, y], { count = 6 } = {}) {
    if (reduced()) return;
    const group = svgEl('g', { class: 'ws-sparks', transform: `translate(${fmt(x)} ${fmt(y)})` });
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const distance = 26 + Math.random() * 18;
      const dot = svgEl('circle', { class: 'ws-spark', r: 3 + Math.random() * 2 });
      dot.style.setProperty('--dx', `${(Math.cos(angle) * distance).toFixed(1)}px`);
      dot.style.setProperty('--dy', `${(Math.sin(angle) * distance).toFixed(1)}px`);
      group.appendChild(dot);
    }
    fxLayer.appendChild(group);
    setTimeout(() => group.remove(), 700);
  }

  /** Where (x, y) of `el`'s own user space lies in the tool layer (the live shape and the figures share the camera). */
  function inToolLayer(el, x, y) {
    const m = toolLayer.getScreenCTM()?.inverse().multiply(el.getScreenCTM() ?? toolLayer.getScreenCTM());
    return m ? [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f] : [x, y];
  }
  /** Draws `lines` (SVG lines on one side) in with a pencil stroke from their first point; the pencil's lead rides
   *  the stroke's end. The caller hides the pencil when its drawing is done. */
  async function penLine(lines, length, { duration, signal }) {
    for (const line of lines) { line.style.strokeDasharray = `${fmt(length)} ${fmt(length)}`; line.style.strokeDashoffset = fmt(length); }
    const end = (name) => Number(lines[0].getAttribute(name));
    const from = inToolLayer(lines[0], end('x1'), end('y1'));
    const to = inToolLayer(lines[0], end('x2'), end('y2'));
    const penAt = (t) => pen.moveTo(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, 1 / camera.k);
    penAt(0);
    pen.show();
    audio?.play('pencil', { seconds: duration / 1000 });
    await tween({ duration: reduced() ? 0 : duration, ease: easings.inOutCubic, signal, onUpdate: (t) => {
      for (const line of lines) line.style.strokeDashoffset = fmt(length * (1 - t));
      penAt(t);
    } });
    for (const line of lines) { line.style.strokeDasharray = ''; line.style.strokeDashoffset = ''; }
  }

  /** PDF L01: the triangle is drawn corner → side → corner … and closes. */
  async function drawIn({ signal } = {}) {
    visible = { ...DEFAULT_VISIBLE };
    render();
    tri.classList.add('is-drawing');
    for (const s of sides) setHidden(s.group, true);
    for (const v of vertices) setHidden(v.group, true);
    try {
      for (let i = 0; i < 3; i += 1) {
        const v = vertices[i];
        setHidden(v.group, false);
        playClassAnimation(v.group, 'is-pop', 420);
        audio?.play('bolt');
        await wait(reduced() ? 0 : 200, signal);
        const s = sides[i];
        s.tick.classList.add('ws-hidden');
        setHidden(s.group, false);
        await penLine([s.edge, s.body], measured.px[i], { duration: Math.min(900, Math.max(550, measured.px[i] * 1.4)), signal });
        await wait(reduced() ? 0 : 120, signal);
      }
    } finally {
      pen.hide();
    }
    tri.classList.remove('is-drawing');
    render();
    audio?.play('clank', { variant: 1 });
  }

  /** Slide the corners to new positions (only for a shown example, never between screens). */
  async function morphTo(target, { duration = 800, ease = easings.inOutCubic, signal } = {}) {
    const from = points.map((p) => [...p]);
    if (reduced() || duration <= 0) {
      points = target.map((p) => [...p]);
      render();
      return;
    }
    await tween({ duration, ease, signal, onUpdate: (t) => {
      points = from.map((p, i) => [p[0] + (target[i][0] - p[0]) * t, p[1] + (target[i][1] - p[1]) * t]);
      render();
    } });
    points = target.map((p) => [...p]);
    render();
  }

  /* ---------- The tape measure (PDF L04, QA row 04) ---------- */
  /**
   * A construction tape measure is laid along side i: its case sits at one end, the blade runs out beside the
   * side to its far corner with a tick every half centimetre and a number every centimetre (drawn at the
   * lesson's scale, so the blade reads the side's true length), locks, holds, and reels back; only then does the
   * length pop out of the side.
   */
  async function measureSide(index, { signal } = {}) {
    const a = points[index];
    const b = points[(index + 1) % 3];
    const [start, end] = b[0] < a[0] - 1 ? [b, a] : [a, b];            // read left to right
    const dir = vec.unit(vec.sub(end, start));
    const length = vec.dist(start, end);
    const n = outwardNormal(points, index);
    const s = vec.dot(n, vec.perp(dir)) >= 0 ? 1 : -1;                  // which side of the blade's line is outside
    const OFFSET = 16;                                                   // a strip of paper between the side and the blade (the length only shows once the tape has gone)
    const BLADE = 24;                                                    // a hand tool's blade: about 0.45 of the case
    const GAP = 15;                                                      // the case's slot sits this far before the zero mark, clear of the corner's dot
    const TUCK = 6;                                                      // the blade starts inside the case, so it always runs out of the slot
    const angle = (Math.atan2(dir[1], dir[0]) * 180) / Math.PI;
    const origin = vec.add(start, vec.mul(n, OFFSET));
    const clipId = `ws-tape-clip-${(clipCount += 1)}`;
    const clip = svgEl('clipPath', { id: clipId });
    const clipRect = svgEl('rect', { x: -GAP - TUCK, y: -200, width: 0, height: 400 });
    clip.appendChild(clipRect);
    defs.appendChild(clip);
    const group = svgEl('g', { class: 'ws-tape', transform: `translate(${fmt(origin[0])} ${fmt(origin[1])}) rotate(${fmt(angle)})` });
    const y0 = s > 0 ? 0 : -BLADE;
    const blade = svgEl('g', { 'clip-path': `url(#${clipId})` });
    blade.appendChild(svgEl('rect', { class: 'ws-tape__blade', x: -GAP - TUCK, y: y0, width: fmt(length + GAP + TUCK + 4), height: BLADE, rx: 2 }));
    blade.appendChild(svgEl('rect', { class: 'ws-tape__shine', x: -GAP - TUCK, y: fmt(y0 + 3), width: fmt(length + GAP + TUCK + 4), height: 4, rx: 2 }));   // the steel's bright edge
    // As on a real tape, the hook end is 0 and the numbers count up towards the case: 1 next to the hook, the side's
    // length read at the case. The marks are printed on the blade, so they travel out with the hook (setOut).
    const marks = svgEl('g', { class: 'ws-tape__marks' });
    const cms = Math.floor(length / pxPerCm + 1e-6);
    for (let h = 1; h <= cms * 2 + 1; h += 1) {
      const x = length - (h * pxPerCm) / 2;
      if (x < -0.5) break;
      const long = h % 2 === 0;
      const len = long ? 11 : 6;
      marks.appendChild(svgEl('line', { class: 'ws-tape__tick', x1: fmt(x), x2: fmt(x), y1: 0, y2: fmt(s * len) }));
      if (long) marks.appendChild(svgEl('text', { class: 'ws-tape__num', x: fmt(x + 3), y: fmt(s * (BLADE - 8)), 'text-anchor': 'start' }, [document.createTextNode(String(h / 2))]));
    }
    marks.appendChild(svgEl('line', { class: 'ws-tape__zero', x1: fmt(length - 1), x2: fmt(length - 1), y1: 0, y2: fmt(s * BLADE) }));
    blade.appendChild(marks);
    const hook = svgEl('rect', { class: 'ws-tape__hook', x: -3, y: fmt(s > 0 ? -6 : -BLADE), width: 7, height: BLADE + 6, rx: 1.5 });
    // The case (Figma art, workshop/tape-case.webp, 237 x 240): its flat right edge (35-90 % down) is the slot. The
    // blade's outer edge sits at 90 % down, its whole width on that flat edge, and the blade starts TUCK px inside
    // the case (drawn over it), so the blade always comes out of the case, never beside it.
    const CASE_H = 54;                                                   // a hand tool: smaller than the corner's lengths
    const CASE_W = (CASE_H * 237) / 240;
    const caseGroup = svgEl('g', { class: 'ws-tape__case', transform: `translate(${-GAP} ${fmt(y0 + BLADE)})` });
    caseGroup.appendChild(svgEl('image', { class: 'ws-tape__art', href: 'assets/images/workshop/tape-case.webp', x: fmt(-CASE_W + 1), y: fmt(-CASE_H * 0.9), width: fmt(CASE_W), height: fmt(CASE_H) }));
    group.append(blade, hook, caseGroup);
    toolLayer.appendChild(group);
    const setOut = (w) => {
      clipRect.setAttribute('width', fmt(w + GAP + TUCK + 2));
      hook.setAttribute('x', fmt(w - 3));
      marks.setAttribute('transform', `translate(${fmt(w - length)} 0)`);
    };
    setOut(0);
    sides[index].group.classList.add('is-measuring');
    await playClassAnimation(group, 'is-arriving', reduced() ? 0 : 300);
    // Pulled out at an even pace (a soft start and a soft stop, no long crawl at the end that reads as stuck).
    audio?.play('tapeOut', { seconds: 0.95 });
    await tween({ duration: reduced() ? 0 : 950, ease: easings.mechanical, signal, onUpdate: (t) => setOut(length * t) });   // t runs 0..1: the blade's px out
    setOut(length);
    audio?.play('tapeLock');
    group.classList.add('is-locked');
    await wait(reduced() ? 0 : 450, signal);                          // the reading is held on the blade at the corner
    audio?.play('tapeIn');
    await tween({ duration: reduced() ? 0 : 450, ease: easings.mechanical, signal, onUpdate: (t) => setOut(length * (1 - t)) });
    group.classList.add('is-leaving');
    await wait(reduced() ? 0 : 200, signal);
    group.remove();
    clip.remove();
    // Only once the tape has gone does the length pop out of the side (the tool and the number never share the side).
    sides[index].group.classList.remove('is-measuring');
    visible.sideLabels = [...new Set([...normaliseSet(visible.sideLabels), index])];
    render();
    audio?.play('measure');
    playClassAnimation(sideLabels[index].group, 'is-pop', 600);       // the length pops in beside the side
    await wait(reduced() ? 0 : 400, signal);
  }

  /* ---------- The protractor (PDF L11, QA row 16) ---------- */
  /**
   * A protractor is set on corner i: its centre on the vertex, its zero line along one side and its half-disc
   * over the inside of the angle (on a lower corner the zero line is the base, so it never hangs below the shape).
   * It is a hand tool, about a sixth of the shorter side. A pointer sweeps from 0 along the scale to the other side
   * (the scale is the reading) while the corner's arc grows with it, the same way round; the protractor lifts off and
   * only then does the value pop into its place in the corner: the tool and the number are never there together.
   */
  async function measureAngle(index, { signal } = {}) {
    const V = points[index];
    const frame = cornerFrame(points, index);
    const { theta } = frame;
    // Zero line: whichever side leaves the half-disc most upright (the other side is then inside the sweep).
    const e2Of = (u, w) => vec.unit(vec.sub(w, vec.mul(u, vec.dot(u, w))));
    const [u, w] = e2Of(frame.u, frame.w)[1] <= e2Of(frame.w, frame.u)[1] ? [frame.u, frame.w] : [frame.w, frame.u];
    const e2 = e2Of(u, w);
    const adjacent = Math.min(measured.px[index], measured.px[(index + 2) % 3]);
    const R = Math.max(72, Math.min(90, adjacent * 0.17));            // a hand tool: about a sixth of the shorter side
    const at = (phi, r) => vec.add(V, vec.add(vec.mul(u, Math.cos(phi) * r), vec.mul(e2, Math.sin(phi) * r)));
    const sweep = vec.cross(u, e2) > 0 ? 1 : 0;
    const P = (p) => `${fmt(p[0])} ${fmt(p[1])}`;
    const group = svgEl('g', { class: 'ws-protractor' });
    const disc = `M ${P(at(0, R))} A ${R} ${R} 0 0 ${sweep} ${P(at(Math.PI, R))} Z`;
    const inner = R * 0.5;
    group.appendChild(svgEl('path', { class: 'ws-protractor__body', d: disc }));
    group.appendChild(svgEl('path', { class: 'ws-protractor__window', d: `M ${P(at(0, inner))} A ${inner} ${inner} 0 0 ${sweep} ${P(at(Math.PI, inner))}` }));
    for (let deg = 0; deg <= 180; deg += 5) {
      const phi = (deg * Math.PI) / 180;
      const len = deg % 30 === 0 ? 12 : deg % 10 === 0 ? 8 : 5;
      const p = at(phi, R - 1);
      const q = at(phi, R - 1 - len);
      group.appendChild(svgEl('line', { class: `ws-protractor__tick${deg % 10 === 0 ? ' is-major' : ''}`, x1: fmt(p[0]), y1: fmt(p[1]), x2: fmt(q[0]), y2: fmt(q[1]) }));
      if (deg % 30 === 0 && deg > 0 && deg < 180) {
        const t = at(phi, R - 23);
        group.appendChild(svgEl('text', { class: 'ws-protractor__num', x: fmt(t[0]), y: fmt(t[1]) }, [document.createTextNode(String(deg))]));
      }
    }
    const base0 = at(0, R + 6);
    const base1 = at(Math.PI, R + 6);
    group.appendChild(svgEl('line', { class: 'ws-protractor__base', x1: fmt(base0[0]), y1: fmt(base0[1]), x2: fmt(base1[0]), y2: fmt(base1[1]) }));
    // Clear acrylic: a glare along the rim, then the centre pin.
    group.appendChild(svgEl('path', { class: 'ws-protractor__glare', d: `M ${P(at(0.35, R - 6))} A ${R - 6} ${R - 6} 0 0 ${sweep} ${P(at(1.15, R - 6))}` }));
    group.appendChild(svgEl('circle', { class: 'ws-protractor__centre', cx: fmt(V[0]), cy: fmt(V[1]), r: 6 }));
    const needle = svgEl('line', { class: 'ws-protractor__needle', x1: fmt(V[0]), y1: fmt(V[1]) });
    group.append(needle);
    toolLayer.appendChild(group);

    const a = angles[index];
    const setPose = (spin, lift) => {
      const off = vec.mul(vec.add(u, e2), -lift);
      group.setAttribute('transform', `translate(${fmt(off[0])} ${fmt(off[1])}) rotate(${fmt(spin)} ${fmt(V[0])} ${fmt(V[1])})`);
    };
    // The corner's own arc and fill are drawn WITH the needle, from the side the zero line lies on (the same way
    // round), so the mark grows as the angle is read (user: "the arc drew come late and not sync").
    const fromU = u === frame.u;
    const markPts = fromU ? points : points.map((p, k) => (k === (index + 1) % 3 ? points[(index + 2) % 3] : k === (index + 2) % 3 ? points[(index + 1) % 3] : p));
    const setReading = (phi) => {
      const tip = at(phi, R + 10);
      needle.setAttribute('x2', fmt(tip[0])); needle.setAttribute('y2', fmt(tip[1]));
      const f = Math.max(0.02, Math.min(1, phi / theta));
      a.arc.setAttribute('d', cornerArc(markPts, index, CORNER_RADIUS, f));
      a.wedge.setAttribute('d', wedgePath(markPts, index, CORNER_RADIUS, f));
    };
    const rest = at(0, R + 10);                                      // the needle starts on the zero line (never unset)
    needle.setAttribute('x2', fmt(rest[0])); needle.setAttribute('y2', fmt(rest[1]));
    angleClass(a, 'is-measuring', true);                             // the corner's "?" fades as the protractor comes
    // Set onto the corner: it comes in turned and lifted, then settles with its zero line on the first side.
    audio?.play('protractorSlide');
    if (reduced()) setPose(0, 0);
    else {
      await tween({ duration: 550, ease: easings.outCubic, signal, onUpdate: (t) => {
        group.style.opacity = String(Math.min(1, t * 2));
        setPose((sweep ? -1 : 1) * 22 * (1 - t), 46 * (1 - t));
      } });
    }
    setPose(0, 0);
    audio?.play('tapeLock');
    await wait(reduced() ? 0 : 200, signal);
    // The needle sweeps from 0 to the other side and the corner's arc grows with it: the scale is the reading
    // (no number beside it).
    setReading(0);
    setHidden(a.arc, false);
    setHidden(a.wedge, false);
    audio?.play('protractorSweep', { seconds: 1.1 });
    await tween({ duration: reduced() ? 0 : 1100, ease: easings.inOutCubic, signal, onUpdate: (t) => setReading(theta * t) });
    setReading(theta);
    a.arc.setAttribute('d', cornerArc(points, index, CORNER_RADIUS));
    a.wedge.setAttribute('d', wedgePath(points, index, CORNER_RADIUS));
    await wait(reduced() ? 0 : 500, signal);                          // the reading is held on the scale
    // Lift it off: the arc it drew stays.
    await tween({ duration: reduced() ? 0 : 400, ease: (t) => t * t * t, signal, onUpdate: (t) => {
      group.style.opacity = String(1 - t);
      setPose(0, 36 * t);
    } });
    group.remove();
    angleClass(a, 'is-measuring', false);
    // Only once the protractor has gone does the value pop into its corner (the tool and the number never overlap).
    visible.angleArcs = [...new Set([...normaliseSet(visible.angleArcs), index])];
    visible.angleLabels = [...new Set([...normaliseSet(visible.angleLabels), index])];
    render();                                         // the corner keeps its mark and value from now on
    audio?.play('measure');
    playClassAnimation(a.label, 'is-pop', 520);
    await wait(reduced() ? 0 : 400, signal);
  }

  /* ---------- The 90° reference (PDF L13): a dashed square corner laid over an angle to compare ---------- */
  async function compare90(index, { signal, holdMs = 900 } = {}) {
    const V = points[index];
    const { u, w } = cornerFrame(points, index);
    const e2 = vec.unit(vec.sub(w, vec.mul(u, vec.dot(u, w))));
    const R = CORNER_RADIUS * 1.55;
    const p1 = vec.add(V, vec.mul(u, R));
    const p2 = vec.add(V, vec.mul(e2, R));
    const s = SQUARE * 0.6;
    const q1 = vec.add(V, vec.mul(u, s));
    const q2 = vec.add(q1, vec.mul(e2, s));
    const q3 = vec.add(V, vec.mul(e2, s));
    const at = vec.add(V, vec.add(vec.mul(e2, R + 26), vec.mul(u, 18)));
    const P = (p) => `${fmt(p[0])} ${fmt(p[1])}`;
    const group = svgEl('g', { class: 'ws-ref90' });
    group.append(
      svgEl('path', { class: 'ws-ref90__rays', d: `M ${P(p1)} L ${P(V)} L ${P(p2)}` }),
      svgEl('path', { class: 'ws-ref90__square', d: `M ${P(q1)} L ${P(q2)} L ${P(q3)}` }),
      svgEl('text', { class: 'ws-ref90__text', x: fmt(at[0]), y: fmt(at[1]) }, [document.createTextNode('90°')]),
    );
    fxLayer.appendChild(group);
    try {
      await playClassAnimation(group, 'is-entering', reduced() ? 0 : 420);
      await wait(reduced() ? 0 : holdMs, signal);
      group.classList.add('is-leaving');
      await wait(reduced() ? 0 : 300, signal);
    } finally {
      group.remove();
    }
  }

  /* ---------- Example rows: several triangles drawn on the card (L03, recalls, T01) ---------- */
  /**
   * Draws each item ({ vertices, pxPerCm, labels, ticks, arcs, square, highlight }) into the figure layer, one
   * after another with the pencil when `draw` is set. Returns the drawn figures.
   */
  async function showFigures(items, { draw = true, signal, gapMs = 260, speed = 1 } = {}) {
    clearFigures();
    figures = items.map((item) => {
      const drawn = drawTriangleGroup(item.vertices, { stroke: item.stroke ?? 7, labelSize: item.labelSize ?? 26, radius: item.radius ?? 40, ...item });
      drawn.group.classList.add('ws-example');
      if (draw) drawn.group.classList.add('is-pending');
      figLayer.appendChild(drawn.group);
      return { ...drawn, item };
    });
    if (!draw) return figures;
    // Every side starts undrawn; the pen then draws them figure by figure, side by side.
    for (const figure of figures) {
      for (const line of figure.group.querySelectorAll('.ws-figure__sides line')) {
        const i = Number(line.getAttribute('data-index'));
        const length = vec.dist(figure.vertices[i], figure.vertices[(i + 1) % 3]);
        line.style.strokeDasharray = `${fmt(length)} ${fmt(length)}`;
        line.style.strokeDashoffset = fmt(length);
      }
    }
    for (const figure of figures) {
      const g = figure.group;
      g.classList.remove('is-pending');
      g.classList.add('is-drawing');
      const lines = [...g.querySelectorAll('.ws-figure__sides line')];
      for (let i = 0; i < 3; i += 1) {
        const pair = lines.filter((line) => line.getAttribute('data-index') === String(i));
        const a = figure.vertices[i];
        const b = figure.vertices[(i + 1) % 3];
        // one steady pen speed, side after side with no break (a long side takes longer, as drawn by hand)
        const length = vec.dist(a, b);
        try {
          await penLine(pair, length, { duration: Math.min(800, Math.max(420, length * 1.5)) / speed, signal });
        } catch (error) {
          pen.hide();
          throw error;
        }
      }
      pen.hide();                // lifted between figures, set down again at the next one's first corner
      g.classList.remove('is-drawing');
      g.classList.add('is-drawn');
      audio?.play('clank', { variant: 1 });
      await wait(reduced() ? 0 : Math.max(gapMs, 250), signal);
    }
    return figures;
  }
  function clearFigures() {
    pen.hide();
    figLayer.replaceChildren();
    figures = [];
  }

  render();
  applyCamera();

  return {
    get points() { return points.map((p) => [...p]); },
    get measured() { return measured; },
    setPoints(next) {
      points = next.map((p) => [...p]);
      render();
    },
    /** Which parts show: sides, vertices, sideLabels, angleArcs, angleLabels (true | [indices]), ticks, square, questionMarks. */
    setVisible(next, { merge = true, instant = false } = {}) {
      visible = merge ? { ...visible, ...next } : { ...DEFAULT_VISIBLE, ...next };
      if (instant) tri.classList.add('is-instant');      // no fade: nothing of the old shape lingers
      render();
      if (instant) requestAnimationFrame(() => requestAnimationFrame(() => tri.classList.remove('is-instant')));
    },
    get visible() { return { ...visible }; },
    setTone(index, tone) {
      for (const el of [sides[index].group, sideLabels[index].group]) {
        if (tone) el.dataset.tone = tone;
        else delete el.dataset.tone;
      }
    },
    /** The shape's scale: 1 cm = PX_PER_CM × zoom px (the measuring screens show it bigger). */
    setZoom(zoom = 1) {
      pxPerCm = PX_PER_CM * zoom;
      render();
    },
    get pxPerCm() { return pxPerCm; },
    get basePxPerCm() { return PX_PER_CM; },
    /* Camera */
    get camera() { return { ...camera }; },
    moveCamera,
    setCamera(target) { camera = { tx: target.tx ?? 0, ty: target.ty ?? 0, k: target.k ?? 1 }; applyCamera(); },
    cameraToFit,
    cameraOnto,
    toView,
    fromView,
    /** Removes any tool or trace left by a screen that was skipped mid-measure. */
    clearTools() {
      pen.hide();
      toolLayer.replaceChildren();
      cancelLights({ all: true });
      defs.querySelectorAll("clipPath").forEach((el) => el.remove());   // the tape's clips only: the steel gradient stays (without it the blade drew transparent)
    },
    clearTones() {
      for (const el of [...sides, ...sideLabels]) delete el.group.dataset.tone;
    },
    /** Names some sides: they stand out, the others step back, and a light runs along each named one. */
    /** The lights' timing, so the flow waits for one to finish before the next starts. */
    traceMs: Object.freeze({ side: TRACE_SIDE_MS, corner: TRACE_CORNER_MS }),
    /** `together`: one light along all of them at once (a group named in one word: "isosceles", "scalene"). */
    emphasiseSides(indices, { together = false } = {}) {
      sides.forEach((s, i) => s.group.classList.toggle('is-emphasis', indices.includes(i)));
      sideLabels.forEach((l, i) => l.group.classList.toggle('is-emphasis', indices.includes(i)));
      tri.classList.toggle('is-focusing', indices.length > 0);
      if (together) traceSidesTogether(indices);
      else clockwise(indices).forEach((i) => traceSide(i));     // queued: one after another, clockwise
    },
    emphasiseAngles(indices) {
      angles.forEach((a, i) => angleClass(a, 'is-emphasis', indices.includes(i)));
      tri.classList.toggle('is-focusing', indices.length > 0);
      clockwise(indices, { corners: true }).forEach((i) => traceAngle(i));
    },
    clearEmphasis() {
      cancelLights();                                   // the lights still waiting go; the running one finishes
      for (const s of sides) s.group.classList.remove('is-emphasis');
      for (const l of sideLabels) l.group.classList.remove('is-emphasis');
      for (const a of angles) angleClass(a, 'is-emphasis', false);
      tri.classList.remove('is-focusing');
    },
    /** Light side i (queued; its length pops as its light starts). No flash of the line. */
    pulseSide: (i) => traceSide(i),
    /** A length's pop: none of its own if its side's light is lit or waiting (it pops with the light). */
    pulseSideLabel: (i) => (lightPending(`side${i}`) ? undefined : playClassAnimation(sideLabels[i].group, 'is-pulse', 700)),
    /** Light corner i (queued; its value pops as its light starts). No flash of the arc. */
    pulseAngle: (i) => traceAngle(i),
    /** The question marks in the corners pop in one after another. */
    async popQuestionMarks({ signal } = {}) {
      for (const i of [0, 2, 1]) {
        visible.questionMarks = [...new Set([...normaliseSet(visible.questionMarks), i])];
        render();
        playClassAnimation(angles[i].query, 'is-pop', 520);
        audio?.play('bloop');
        await wait(reduced() ? 0 : 340, signal);
      }
    },
    /** The whole triangle fades from the card (a new example is about to be drawn). */
    async fadeOut({ signal } = {}) {
      if (!visible.sides && !visible.vertices) return;
      visible = { ...DEFAULT_VISIBLE, sides: false, vertices: false };
      render();
      await wait(reduced() ? 0 : 340, signal);
    },
    drawIn,
    morphTo,
    measureSide,
    measureAngle,
    compare90,
    showFigures,
    clearFigures,
    get figures() { return figures; },
    /** Fades the example rows' labels and every figure but `keep` (the camera is about to move into it). */
    focusFigure(keep) {
      figures.forEach((f, i) => f.group.classList.toggle('is-receding', i !== keep));
      figures[keep]?.group.classList.add('is-focus');
    },
    showHint,
    ghostPath,
    clearHint,
    showCountChip,
    clearChips,
    sparkleVertices: () => points.forEach((p) => sparkleAt(p, { count: 4 })),
    sparkleVertex: (i) => sparkleAt(points[i], { count: 8 }),
    /** Corner `i` in view px (the overlay's coordinates). */
    vertexView: (i) => toView(points[i]),
    /** Dragging: enabled, goal ('isosceles' | 'equilateral' | 'right' | 'obtuse'), bounds (view px), callbacks. */
    setDrag(next) {
      drag = { ...drag, ...next };
      if (!drag.bounds) drag.bounds = { left: 50, top: 50, right: width - 50, bottom: height - 40 };
      svg.classList.toggle('is-draggable', Boolean(drag.enabled));
      if (!drag.enabled && active) endDrag(null);
    },
    get isDragging() { return Boolean(active); },
    /**
     * The help after two misses: corner `index` (or, if it cannot, another) is carried to a position that meets
     * the goal (the same snap a drag would make), `onPoint` follows it in view px. Returns the corner moved, or -1.
     */
    async demonstrate(goal, index, { signal, duration = 1700, onPoint = null } = {}) {
      const bounds = currentBounds();
      const order = [index, ...[0, 1, 2].filter((i) => i !== index)];
      for (const i of order) {
        const wanted = solutionFor(goal, i, points, bounds);
        const constrained = constrainVertex(i, wanted, points, bounds);
        const snapped = snapVertex(goal, i, constrained, points).point;
        const final = constrainVertex(i, snapped, points, bounds);
        const trial = points.map((p, k) => (k === i ? final : p));
        if (!goalMet(goal, measure(trial, pxPerCm))) continue;
        const from = [...points[i]];
        vertices[i].group.classList.add('is-dragging');
        onPoint?.(toView(from), 'start');
        await wait(reduced() ? 0 : 500, signal);
        await tween({ duration: reduced() ? 0 : duration, ease: easings.inOutCubic, signal, onUpdate: (t) => {
          points = points.map((p, k) => (k === i ? [from[0] + (final[0] - from[0]) * t, from[1] + (final[1] - from[1]) * t] : p));
          render();
          onPoint?.(toView(points[i]), 'move');
        } });
        points = trial;
        render();
        vertices[i].group.classList.remove('is-dragging');
        audio?.play(goal === 'isosceles' || goal === 'equilateral' ? 'snapEqual' : 'snapRight');
        onPoint?.(toView(points[i]), 'end');
        return i;
      }
      return -1;
    },
    toClient,
    /** The goal position for corner `index` (world px), for the QA play-through. */
    solutionFor: (goal, index) => solutionFor(goal, index, points, currentBounds()),
    centroid: () => centroid(points),
    outwardNormal: (i) => outwardNormal(points, i),
    /** The triangle's bounding box in world px, grown by `margin` for its labels. */
    box(margin = 0, pts = points) {
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      return { x: Math.min(...xs) - margin, y: Math.min(...ys) - margin, w: Math.max(...xs) - Math.min(...xs) + margin * 2, h: Math.max(...ys) - Math.min(...ys) + margin * 2 };
    },
  };
}
