import { BRIDGE_GEOMETRY, stageById, memberId, isChord } from '../data/bridge-geometry.js';
import { DECK_LAYOUT, PIER_LAYOUT } from '../data/layout.js';
import { wait, playClassAnimation, prefersReducedMotion } from '../core/motion.js';
import { createTube, createGusset, gussetDefs, svgElement, TUBE_PALETTES } from './svg-tubes.js';

const MEMBER_WIDTH = 18;          // inner bars: navy steel
const CHORD_WIDTH = 28;           // chords (bottom chord, end posts, shoulders, flat top): chunky navy riveted girders
const FRAME_TUBE_WIDTH = 16;   // the frames' girders at yard size (frame-shapes.js); a frame on the bridge is drawn larger by its own scale
const FRAME_PLATE_RADIUS = 13;
const PANEL_INSET = 11;        // colour plates sit inside the beams, as on PDF p7
const COVERED_FRACTION = 0.5;  // a plate mostly hidden behind later plates fades, so no leftover region reads as a triangle
/** The backdrop's vanishing point (environment.js HORIZON_Y) and the far truss: it stands on the road's far edge
 *  (slab top 652) while this one stands on its near edge (deckY 672), so it is drawn at (652 - 486) / (672 - 486). */
const VANISH = Object.freeze([960, 486]);
const BACK_TRUSS = Object.freeze({ scale: (652 - VANISH[1]) / (BRIDGE_GEOMETRY.deckY - VANISH[1]) });
/** The spot, drawn in CSS so it is crisp at any size: a pool of light on the road, a beam with lit edges and
 *  light flowing up it, bobbing chevrons, rising motes, a pulse across the road; a shockwave and sparks at
 *  touchdown. Gold while it waits, green when the carried frame is right over it. */
const HOTSPOT_MARKUP = '<span class="hotspot__pulse"></span><span class="hotspot__pool"></span>'
  + '<span class="hotspot__column"><span class="hotspot__flow"></span></span>'
  + '<span class="hotspot__chevrons"><i></i><i></i></span>'
  + '<span class="hotspot__motes"><i></i><i></i><i></i><i></i><i></i><i></i></span>'
  + '<span class="hotspot__burst"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>';

/* ---------- Piers: concrete piers standing in the canal under the deck ---------- */
function buildPillar(x) {
  const { src: sideSrc, srcFront, artWidth, artHeight, width, topY, waterY } = PIER_LAYOUT;
  const height = (width * artHeight) / artWidth;
  // A square column: the middle pier is seen head-on; the outer ones show their side face toward the camera's
  // centre line (the art has it on the right; the right-hand pier is mirrored).
  const centre = Math.abs(x - 960) < 1;
  const src = centre ? srcFront : sideSrc;
  const unit = document.createElement('div');
  unit.className = `pillar-unit${!centre && x > 960 ? ' pillar-unit--mirror' : ''}`;
  Object.assign(unit.style, { left: `${x - width / 2}px`, top: `${topY}px`, width: `${width}px`, height: `${height.toFixed(1)}px` });
  unit.style.setProperty('--wet', `${waterY - topY}px`);
  unit.innerHTML = `
    <img class="pillar__reflection motion-ambient" src="${src}" alt="" draggable="false">
    <img class="pillar__body" src="${src}" alt="" draggable="false">`;
  return unit;
}

/* ---------- Deck: the road on a pale concrete slab, one repeating tile ----------
   It runs flush onto the abutments, where the backdrop carries the same slab on across the quays;
   the square piers press up under it. */
function buildDeck(bridgeEl) {
  const { x1, x2, scale: k, art, left, tile, right } = DECK_LAYOUT;
  const top = BRIDGE_GEOMETRY.deckY - (art.stand - art.top) * k;          // the slab's top edge
  const leftW = left.width * k;
  const rightW = right.width * k;
  const middle = x2 - x1 - leftW - rightW;
  const tiles = Math.max(1, Math.round(middle / (tile.width * k)));
  const tileW = middle / tiles;
  const deck = document.createElement('div');
  deck.className = 'deck';
  deck.innerHTML = `
    <img class="deck__piece" src="${left.src}" alt="" draggable="false" style="left:${x1}px;top:${top.toFixed(1)}px;width:${leftW.toFixed(1)}px;height:${(left.height * k).toFixed(1)}px">
    <span class="deck__plates" style="left:${(x1 + leftW).toFixed(1)}px;top:${top.toFixed(1)}px;width:${middle.toFixed(1)}px;height:${(tile.height * k).toFixed(1)}px;background-image:url('${tile.src}');background-size:${tileW.toFixed(2)}px 100%"></span>
    <img class="deck__piece" src="${right.src}" alt="" draggable="false" style="left:${(x2 - rightW).toFixed(1)}px;top:${top.toFixed(1)}px;width:${rightW.toFixed(1)}px;height:${(right.height * k).toFixed(1)}px">`;
  // Its reflection in the canal, compressed like the piers' (same waterline), only over the water between the quays.
  const reflection = deck.cloneNode(true);
  reflection.className = 'deck deck--reflection';
  reflection.style.transformOrigin = `0 ${PIER_LAYOUT.waterY}px`;
  bridgeEl.append(reflection, deck);
  return deck;
}

/** Shrink a triangle toward its incentre so its colour plate sits inside the beams. */
function insetTriangle(points, distance) {
  const [a, b, c] = points;
  const la = Math.hypot(b[0] - c[0], b[1] - c[1]);
  const lb = Math.hypot(a[0] - c[0], a[1] - c[1]);
  const lc = Math.hypot(a[0] - b[0], a[1] - b[1]);
  const perimeter = la + lb + lc;
  const incentre = [(la * a[0] + lb * b[0] + lc * c[0]) / perimeter, (la * a[1] + lb * b[1] + lc * c[1]) / perimeter];
  const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
  const inradius = (2 * area) / perimeter;
  // small or thin triangles keep at least 65% of their size, so every plate stays visible
  const k = (inradius - Math.min(distance, inradius * 0.35)) / inradius;
  return points.map(([x, y]) => [incentre[0] + (x - incentre[0]) * k, incentre[1] + (y - incentre[1]) * k]);
}

function insideTriangle([px, py], [a, b, c]) {
  const sign = (p, q, r) => (p[0] - r[0]) * (q[1] - r[1]) - (q[0] - r[0]) * (p[1] - r[1]);
  const d1 = sign([px, py], a, b);
  const d2 = sign([px, py], b, c);
  const d3 = sign([px, py], c, a);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

/** Share of `panel` hidden behind any of `others` (sampled on a barycentric grid). */
function coveredFraction(panel, others) {
  if (!others.length) return 0;
  const [a, b, c] = panel;
  let hits = 0;
  let total = 0;
  const steps = 18;
  for (let i = 1; i < steps; i += 1) {
    for (let j = 1; i + j < steps; j += 1) {
      const u = i / steps;
      const v = j / steps;
      const point = [a[0] + (b[0] - a[0]) * u + (c[0] - a[0]) * v, a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * v];
      total += 1;
      if (others.some((other) => insideTriangle(point, other))) hits += 1;
    }
  }
  return total ? hits / total : 0;
}

/** True when segment p-q lies along one edge of the triangle (the dropped frame supplies that beam). */
function panelEdgeContains(triangle, p, q) {
  const onSegment = (a, b, point) => {
    const cross = (b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]);
    if (Math.abs(cross) / Math.hypot(b[0] - a[0], b[1] - a[1]) > 1.5) return false;
    const dot = (point[0] - a[0]) * (b[0] - a[0]) + (point[1] - a[1]) * (b[1] - a[1]);
    return dot >= -1 && dot <= (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 + 1;
  };
  return [0, 1, 2].some((i) => {
    const a = triangle[i];
    const b = triangle[(i + 1) % 3];
    return onSegment(a, b, p) && onSegment(a, b, q);
  });
}

/**
 * Pillars, deck, truss (3D steel tubes on the camelback geometry), triangle panels and the hotspot.
 * Construction is an authored sequence, not physics. What is built stays built: a wrong frame never
 * takes any of the bridge down (bug sheet C2-11).
 */
export function createBridgeController({ bridgeEl, fxEl, fx, audio }) {
  const { nodes, stages } = BRIDGE_GEOMETRY;
  const pillars = PIER_LAYOUT.xs.map((x) => {
    const unit = buildPillar(x);
    bridgeEl.appendChild(unit);
    return unit;
  });

  const deck = buildDeck(bridgeEl);
  const svg = svgElement('svg', { class: 'truss', viewBox: '0 0 1920 1080', 'aria-hidden': 'true' });
  svg.appendChild(gussetDefs());
  const root = svgElement('g', { class: 'truss-root', id: 'truss-root' });
  const panelsGroup = svgElement('g', { class: 'truss-panels' });
  const membersGroup = svgElement('g', { class: 'truss-members' });
  const nodesGroup = svgElement('g', { class: 'truss-nodes' });
  const flightLayer = svgElement('g', { class: 'truss-flights' });
  root.append(panelsGroup, membersGroup, nodesGroup);
  svg.append(root, flightLayer);
  bridgeEl.appendChild(svg);
  // A real bridge has two trusses, one on each side of the road. The far one is the same truss (a live <use> copy:
  // it is built, sways and falls with this one), drawn where the road's far edge is: scaled toward the backdrop's
  // vanishing point and in shade, behind the deck so the road hides its feet. Its colour plates stay hidden.
  const back = svgElement('svg', { class: 'truss truss--back', viewBox: '0 0 1920 1080', 'aria-hidden': 'true' });
  const s = BACK_TRUSS.scale;
  back.appendChild(svgElement('use', { href: '#truss-root', style: '--truss-panels: 0', transform: `translate(${(VANISH[0] * (1 - s)).toFixed(2)} ${(VANISH[1] * (1 - s)).toFixed(2)}) scale(${s.toFixed(4)})` }));
  bridgeEl.insertBefore(back, deck);

  const memberEls = new Map();
  const panelEls = new Map();
  for (const stage of stages) {
    for (const [from, to] of stage.members) {
      const outer = isChord(from, to);
      const [x1, y1] = nodes[from];
      const [x2, y2] = nodes[to];
      const { group } = createTube(x1, y1, x2, y2, {
        width: outer ? CHORD_WIDTH : MEMBER_WIDTH,
        palette: outer ? TUBE_PALETTES.paint : TUBE_PALETTES.navy,
        className: outer ? 'member member--chord' : 'member',
        drawable: true,
      });
      group.dataset.id = memberId(from, to);
      group.style.setProperty('--origin-x', `${x1}px`);
      group.style.setProperty('--origin-y', `${y1}px`);
      if (outer) membersGroup.appendChild(group);
      else membersGroup.insertBefore(group, membersGroup.querySelector('.member--chord'));
      memberEls.set(memberId(from, to), group);
    }
    panelEls.set(stage.id, stage.panels.map((names) => {
      const points = names.map((name) => nodes[name]);
      const plate = insetTriangle(points, PANEL_INSET);
      const polygon = svgElement('polygon', { class: `panel panel--${stage.panelType}`, points: plate.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ') });
      panelsGroup.appendChild(polygon);
      const covers = stage.members.filter(([from, to]) => panelEdgeContains(points, nodes[from], nodes[to]));
      return { polygon, points, names, covers };
    }));
  }

  const nodeEls = new Map();
  for (const [name, [x, y]] of Object.entries(nodes)) {
    const gusset = createGusset(x, y);
    gusset.dataset.node = name;
    nodesGroup.appendChild(gusset);
    nodeEls.set(name, gusset);
  }

  function createHotspot(className) {
    const spot = document.createElement('span');
    spot.className = `hotspot ${className}`.trim();
    spot.innerHTML = HOTSPOT_MARKUP;
    return spot;
  }

  // The drop spot only marks the place: it is not tappable (arrow pad, PICK and DROP only).
  const socket = document.createElement('div');
  socket.className = 'hotspot socket';
  socket.setAttribute('aria-hidden', 'true');
  socket.innerHTML = HOTSPOT_MARKUP;
  bridgeEl.appendChild(socket);

  const demoSpots = BRIDGE_GEOMETRY.demoSpots.map(([x]) => {
    const spot = createHotspot('hotspot--demo');
    spot.style.left = `${x}px`;
    spot.style.top = `${BRIDGE_GEOMETRY.deckY}px`;
    bridgeEl.appendChild(spot);
    return spot;
  });


  const builtStages = [];
  const reduced = () => prefersReducedMotion();

  function stageMembers(stage) {
    return stage.members.map(([from, to]) => ({ from, to, element: memberEls.get(memberId(from, to)) }));
  }

  const installed = [];   // panels in the order they were installed

  /** Fade earlier colour plates that are now mostly behind later ones. */
  function refreshCoverage() {
    installed.forEach((panel, index) => {
      const later = installed.slice(index + 1).map((other) => other.points);
      panel.polygon.classList.toggle('is-covered', coveredFraction(panel.points, later) > COVERED_FRACTION);
    });
  }

  /** Lock a panel's beams and corner plates in place, and show its colour plate (PDF p7). */
  function installPanel(panel, { lit = true } = {}) {
    for (const [from, to] of panel.covers) memberEls.get(memberId(from, to)).classList.add('is-instant', 'is-built');
    for (const name of panel.names) nodeEls.get(name).classList.add('is-instant', 'is-built');
    if (!installed.includes(panel)) installed.push(panel);
    panel.polygon.classList.add('is-installed');
    panel.polygon.classList.toggle('is-lit', lit);
    refreshCoverage();
  }

  /** A loose frame standing in the bridge (not yet fastened): three girders and corner plates on `vertices`,
   *  drawn `scale` times the yard frames' steel, so it matches the frame the crane has just set down. */
  function createStandingFrame(vertices, scale) {
    const group = svgElement('g', { class: 'flight-frame' });
    for (let i = 0; i < 3; i += 1) {
      const [x1, y1] = vertices[i];
      const [x2, y2] = vertices[(i + 1) % 3];
      group.appendChild(createTube(x1, y1, x2, y2, { width: FRAME_TUBE_WIDTH * scale, palette: TUBE_PALETTES.paint }).group);
    }
    for (const [x, y] of vertices) {
      const plate = createGusset(x, y, { radius: FRAME_PLATE_RADIUS * scale });
      plate.setAttribute('class', 'truss-node is-built is-instant');
      group.appendChild(plate);
    }
    flightLayer.appendChild(group);
    return group;
  }

  /** The fit: each corner is welded in turn (white-hot flash, shockwave ring, flying sparks) with a hammer clank. */
  async function hammerIntoPlace(corners, signal) {
    for (const [k, [x, y]] of corners.entries()) {
      audio.play('clank', { variant: k });
      fx.weld(x, y);
      await wait(reduced() ? 0 : 110, signal);
    }
    audio.play('bolt');
  }

  const standing = new Map();   // panel → the loose frame standing in it, until the crew have fastened it

  /**
   * The frame the crane set down has come up to its panel's size on panel 0 of its stage. Every other place
   * that triangle appears in the bridge gets its own frame of the same size: each is lowered into its place
   * (one after another) and stands there loose, until the crew have fastened it (lockPanel). Resolves once
   * they all stand. `scale`: the dropped frame's drawn scale, so the copies' steel matches it.
   */
  async function standCopies(stageId, { scale = 1, signal } = {}) {
    const panels = (panelEls.get(stageId) ?? []).slice(1);
    await Promise.all(panels.map(async (panel, k) => {
      if (!reduced()) await wait(k * 140, signal);
      const group = createStandingFrame(panel.points, scale);
      standing.set(panel, group);
      if (reduced()) return;
      audio.play('whoosh');
      // transform and opacity only: it comes down the last stretch onto the deck and settles
      await group.animate([
        { transform: 'translateY(-90px)', opacity: 0 },
        { transform: 'translateY(0)', opacity: 1 },
      ], { duration: 440, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }).finished.catch(() => {});
      const foot = panel.points.reduce((low, point) => (point[1] > low[1] ? point : low), panel.points[0]);
      fx.dust(foot[0], foot[1]);
      audio.play('thud');
    }));
  }

  /**
   * Panel `index` of the stage has been fastened by the crew: its loose frame (`element`: the one the crane set
   * down, for panel 0; a lowered copy for the others) becomes part of the bridge, in the very same place and at
   * the very same size, with a weld flash and a hammer blow at each corner. Nothing moves or grows any more: the
   * frame took its size before the crew touched it.
   */
  async function lockPanel(stageId, index, { element = null, signal } = {}) {
    const panel = panelEls.get(stageId)?.[index];
    if (!panel) return;
    element?.remove();
    standing.get(panel)?.remove();
    standing.delete(panel);
    installPanel(panel);
    if (!reduced()) await hammerIntoPlace(panel.points, signal);
  }

  /** The fresh panels stop glowing (the stage is in). */
  function settlePanels(stageId) {
    for (const panel of panelEls.get(stageId) ?? []) panel.polygon.classList.remove('is-lit');
  }

  async function constructStage(stageId, { signal, instant = false } = {}) {
    const stage = stageById(stageId);
    if (!stage || builtStages.includes(stageId)) return;
    const members = stageMembers(stage).filter(({ element }) => !element.classList.contains('is-built'));
    const plateNodes = [...new Set(stage.members.flat())].filter((name) => !nodeEls.get(name).classList.contains('is-built'));
    if (instant || reduced()) {
      members.forEach(({ element }) => element.classList.add('is-instant', 'is-built'));
      plateNodes.forEach((name) => nodeEls.get(name).classList.add('is-instant', 'is-built'));
      stage.bolts.forEach((name) => nodeEls.get(name).classList.add('is-instant', 'is-built', 'is-bolted'));
      (panelEls.get(stageId) ?? []).forEach((panel) => installPanel(panel, { lit: false }));
      builtStages.push(stageId);
      return;
    }
    audio.startLoop('construction');
    for (const [index, { from, to, element }] of members.entries()) {
      const [x1, y1] = nodes[from];
      const [x2, y2] = nodes[to];
      element.style.setProperty('--draw-ms', `${Math.round(360 + Math.hypot(x2 - x1, y2 - y1) * 0.2)}ms`);
      element.classList.remove('is-instant');
      element.classList.add('is-built', 'is-fresh');
      fx.sparks(x1, y1);
      fx.dust((x1 + x2) / 2, (y1 + y2) / 2);
      audio.play('hammer', { variant: index % 3 });
      for (const name of [from, to]) {
        if (plateNodes.includes(name)) nodeEls.get(name).classList.add('is-built');
      }
      await wait(members.length > 4 ? 190 : 260, signal);
      fx.sparks(x2, y2, { small: true });
    }
    if (members.length) await wait(220, signal);
    else await wait(200, signal);
    for (const name of stage.bolts) {
      nodeEls.get(name).classList.remove('is-instant');
      nodeEls.get(name).classList.add('is-built', 'is-bolted');
      fx.sparks(...nodes[name], { small: true });
      audio.play('bolt');
      await wait(stage.members.length ? 90 : 230, signal);
    }
    audio.stopLoop('construction');
    pillars.forEach((pillar) => playClassAnimation(pillar, 'is-impact', 500));
    audio.play('thud');
    await playClassAnimation(root, 'is-settling', 700);
    members.forEach(({ element }) => element.classList.remove('is-fresh'));
    audio.play('ding');
    builtStages.push(stageId);
  }

  function reset() {
    root.classList.remove('is-settling', 'is-proud');
    for (const element of [...memberEls.values(), ...nodeEls.values()]) {
      element.classList.remove('is-built', 'is-fresh', 'is-instant', 'is-bolted');
    }
    for (const panels of panelEls.values()) panels.forEach(({ polygon }) => polygon.classList.remove('is-lit', 'is-installed', 'is-covered'));
    installed.length = 0;
    standing.clear();
    flightLayer.replaceChildren();
    builtStages.length = 0;
    socket.classList.remove('is-visible', 'is-aligned', 'is-armed');
  }

  return {
    standCopies,
    lockPanel,
    settlePanels,
    constructStage,
    reset,
    /** The corners of every panel of a stage (stage px): panel 0 is where the frame is dropped. */
    panelsOf(stageId) {
      return (panelEls.get(stageId) ?? []).map((panel) => panel.points.map(([x, y]) => [x, y]));
    },
    get builtCount() {
      return builtStages.length;
    },
    socketFor(stageId) {
      return stageById(stageId)?.socket ?? null;
    },
    showSocket(stageId) {
      const point = this.socketFor(stageId);
      if (!point) return;
      socket.style.left = `${point.x}px`;
      socket.style.top = `${BRIDGE_GEOMETRY.deckY}px`;
      socket.classList.remove('is-aligned', 'is-landing', 'is-locked');
      socket.classList.add('is-visible');
    },
    hideSocket() {
      socket.classList.remove('is-visible', 'is-aligned', 'is-armed', 'is-landing', 'is-locked');
    },
    /** Touchdown on the spot: a green lock-in burst under the frame (the spot stays green until it hides),
     *  a puff of dust and a few sparks where it lands. */
    lockSocket() {
      const x = parseFloat(socket.style.left) || 0;
      fx.dust(x, BRIDGE_GEOMETRY.deckY);
      fx.sparks(x, BRIDGE_GEOMETRY.deckY, { small: true });
      socket.classList.add('is-aligned', 'is-landing');
      socket.classList.remove('is-locked');
      void socket.offsetWidth;
      socket.classList.add('is-locked');
    },
    /** The frame is being lowered onto the spot: keep only the landing ring. */
    setSocketLanding(landing) {
      socket.classList.toggle('is-landing', Boolean(landing));
    },
    setSocketAligned(aligned) {
      socket.classList.toggle('is-aligned', Boolean(aligned));
    },
    /** Armed while a frame is carried: the spot brightens and calls the crane over. */
    setSocketArmed(armed) {
      socket.classList.toggle('is-armed', Boolean(armed));
    },
    showDemoSpots() {
      demoSpots.forEach((spot) => spot.classList.add('is-visible'));
    },
    hideDemoSpots() {
      demoSpots.forEach((spot) => spot.classList.remove('is-visible'));
    },
    completeSettle: () => playClassAnimation(root, 'is-proud', 1100),
    impactPillars: () => pillars.forEach((pillar) => playClassAnimation(pillar, 'is-impact', 500)),
  };
}
