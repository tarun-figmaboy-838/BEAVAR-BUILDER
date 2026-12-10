/**
 * The bridge's steel, drawn with painted art (assets/images/kit, Figma AI), not flat vector strokes:
 *   - a beam is a riveted steel girder (flanges, web, a rivet row along each flange) in three parts: a left end,
 *     a middle that repeats the girder's two-rivet tile along any length (an SVG pattern, so the rivets keep
 *     their spacing and never stretch), and a right end; the ends are cut from the same tile, so the rivet rows
 *     run on through them, and they sit under the joint plates;
 *   - a joint is a painted hexagonal gusset plate with seven bolts, a shade lighter than the girders.
 * All the steel is painted navy (the UI's navy): the outer frame and the triangle frames in it, the inner members a
 * shade deeper so the outline of the bridge reads first.
 * The member's exact geometry (node to node) is unchanged, so every triangle is still exactly its type.
 */
export const SVG_NS = 'http://www.w3.org/2000/svg';

/** Beam art in art px: slice height, end widths, the repeating tile's width; boltAt is how far the girder
 *  runs past its joint (hidden under the plate). */
const BEAMS = Object.freeze({
  navy: { l: 'assets/images/kit/beam-navy-l-v2.png', m: 'assets/images/kit/beam-navy-m-v2.png', r: 'assets/images/kit/beam-navy-r-v2.png', h: 158, capL: 128, capR: 128, tile: 128, boltAt: 80, scale: 1.25 },
  inner: { l: 'assets/images/kit/beam-inner-l.png', m: 'assets/images/kit/beam-inner-m.png', r: 'assets/images/kit/beam-inner-r.png', h: 158, capL: 128, capR: 128, tile: 128, boltAt: 80, scale: 1.1 },
});
// The plate art is 240 x 207 inside a 14 px clear margin (268 x 235), so its outline is never cut at the edge.
const JOINT = Object.freeze({ src: 'assets/images/kit/joint-plate-v2.png', width: 268, height: 235, plate: 240 });

export const STEEL_IMAGES = [...Object.values(BEAMS).flatMap((b) => [b.l, b.m, b.r]), JOINT.src];

/** Which painted bar a palette uses (kept as names so callers did not change). */
export const TUBE_PALETTES = Object.freeze({ paint: 'navy', navy: 'inner', steel: 'inner' });

export function svgElement(name, attributes = {}) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function image(href) {
  const element = svgElement('image', { preserveAspectRatio: 'none' });
  element.setAttribute('href', href);
  return element;
}

let patternSeq = 0;

/** Lay the beam along the member from (x1, y1) to (x2, y2): the ends, and the tiled middle between them. */
function placeBeam(tube, x1, y1, x2, y2) {
  const art = BEAMS[tube.art];
  const length = Math.hypot(x2 - x1, y2 - y1) || 1;
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  const h = tube.width * art.scale;
  const s = h / art.h;
  const overhang = art.boltAt * s;                       // the girder runs on under the joint plate
  const capL = art.capL * s;
  const capR = art.capR * s;
  const total = length + overhang * 2;
  const middle = Math.max(0.5, total - capL - capR);
  const y = (-h / 2).toFixed(2);
  const set = (el, x, w) => {
    el.setAttribute('x', x.toFixed(2));
    el.setAttribute('y', y);
    el.setAttribute('width', w.toFixed(2));
    el.setAttribute('height', h.toFixed(2));
  };
  set(tube.left, -overhang, capL);
  set(tube.middle, -overhang + capL - 0.4, middle + 0.8);   // a hair of overlap: no seam between parts
  set(tube.right, -overhang + capL + middle, capR);
  // the tile starts where the left end stops, so the rivet rows run on without a jump
  tube.pattern.setAttribute('x', (-overhang + capL).toFixed(2));
  tube.pattern.setAttribute('y', y);
  tube.pattern.setAttribute('width', (art.tile * s).toFixed(3));
  tube.pattern.setAttribute('height', h.toFixed(2));
  tube.tile.setAttribute('width', (art.tile * s).toFixed(3));
  tube.tile.setAttribute('height', h.toFixed(2));
  tube.place.setAttribute('transform', `translate(${x1.toFixed(1)} ${y1.toFixed(1)}) rotate(${angle.toFixed(2)})`);
  tube.length = length;
}

/**
 * Returns { group, length }. With `drawable`, the beam is drawn in from its start end when its member
 * gets `.is-built` (gameplay.css: .member .tube__draw).
 */
export function createTube(x1, y1, x2, y2, { width = 16, palette = TUBE_PALETTES.paint, className = '', drawable = false } = {}) {
  const art = BEAMS[palette] ? palette : 'navy';
  const group = svgElement('g', { class: `tube tube--${art} ${className}`.trim() });
  const place = svgElement('g', { class: 'tube__place' });
  const draw = svgElement('g', { class: drawable ? 'tube__draw' : 'tube__body' });
  const id = `beam-tile-${(patternSeq += 1)}`;
  const pattern = svgElement('pattern', { id, patternUnits: 'userSpaceOnUse' });
  const tile = image(BEAMS[art].m);
  pattern.appendChild(tile);
  const defs = svgElement('defs');
  defs.appendChild(pattern);
  const left = image(BEAMS[art].l);
  const middle = svgElement('rect', { fill: `url(#${id})` });
  const right = image(BEAMS[art].r);
  draw.append(left, middle, right);
  place.append(defs, draw);
  group.appendChild(place);
  const tube = { group, place, left, middle, right, pattern, tile, art, width, length: 0 };
  placeBeam(tube, x1, y1, x2, y2);
  return tube;
}

/** Move an existing beam's ends (used while a frame flies into the bridge). */
export function moveTube(tube, x1, y1, x2, y2) {
  placeBeam(tube, x1, y1, x2, y2);
}

/** Kept for the SVGs that add it once; the painted joints need no gradients. */
export function gussetDefs() {
  return svgElement('defs');
}

/** A joint: the painted hexagonal steel plate with bolts, centred on (x, y). */
export function createGusset(x, y, { radius = 17 } = {}) {
  const group = svgElement('g', { class: 'truss-node' });
  const w = (radius * 2.3 * JOINT.width) / JOINT.plate;
  const h = (radius * 2.3 * JOINT.height) / JOINT.plate;
  const plate = svgElement('image', { class: 'truss-node__plate', x: (x - w / 2).toFixed(1), y: (y - h / 2).toFixed(1), width: w.toFixed(1), height: h.toFixed(1) });
  plate.setAttribute('href', JOINT.src);
  group.appendChild(plate);
  group.appendChild(svgElement('g', { class: 'truss-node__rivets' }));
  return group;
}
