/**
 * The truss: a camelback truss, the classic steel road bridge (one of the standard truss types): Warren triangles
 * along the span, a five-sided top chord (end posts, sloped shoulders, a flat top over the middle) and verticals.
 * It runs quay to quay on the deck's ends, so the bridge visibly bears on the land at both ends, with the three piers
 * under bottom-chord nodes. Its panels hold all six triangle types the tasks ask for (PDF p7 legend, task order and
 * wording PDF p11-18), each exactly its type:
 *   isosceles    the tall centre triangle B2-T2-B3
 *   equilateral  the two big Warren triangles beside it (their height is base × √3 / 2, so they are exact)
 *   scalene      the two triangles under the flat top, between the centre and the equilateral ones
 *   acute        the end triangles standing on the quays
 *   right        the 30-60-90 halves the verticals cut from the equilateral and scalene triangles
 *   obtuse       where the verticals over B1 / B4 meet the sloped shoulders (90° + the shoulder's slope)
 *
 * Each stage lists:
 *   members  beams the crew builds; chords (thicker girders) are in CHORDS
 *   bolts    joints that receive bolted gusset plates (every node once, when it first appears)
 *   panelType  the triangle type those panels are, coloured as in the PDF p7 legend
 *   panels   the triangles of the chosen type that appear in the bridge ("all the places where the
 *            chosen triangle appears on the bridge will be added simultaneously", PDF p10)
 *   socket   the drop spot: under the centre of the first panel, where the frame fits (computed below)
 */
const DECK_Y = 672;                                     // where frames stand on the deck's road
const SPAN = Object.freeze({ left: 224, right: 1696 });        // the deck's ends on the quays (DECK_LAYOUT.x1 / x2)
const CENTRE = (SPAN.left + SPAN.right) / 2;
const END_PANEL = 216;                                  // bottom-chord panels: end, equilateral, centre (the centre is what is left)
const EQUAL_PANEL = 412;
const TOP_Y = DECK_Y - (EQUAL_PANEL * Math.sqrt(3)) / 2;   // the flat top: the equilateral triangles' apexes (rise 356.8)
const END_TOP_Y = DECK_Y - 147;                          // the end triangles' apexes: low enough that the shoulders slope 34°

const round = (n) => Math.round(n * 10) / 10;
const mirror = ([x, y]) => [round(2 * CENTRE - x), y];
const along = ([x1, y1], [x2, y2], x) => [x, round(y1 + ((x - x1) / (x2 - x1)) * (y2 - y1))];

const B0 = [SPAN.left, DECK_Y];
const B1 = [SPAN.left + END_PANEL, DECK_Y];
const B2 = [B1[0] + EQUAL_PANEL, DECK_Y];
const T0 = [(B0[0] + B1[0]) / 2, END_TOP_Y];
const T1 = [(B1[0] + B2[0]) / 2, round(TOP_Y)];
const T2 = [CENTRE, round(TOP_Y)];

const NODES = Object.freeze({
  B0, B1, B2, B3: mirror(B2), B4: mirror(B1), B5: mirror(B0),
  T0, T1, T2, T3: mirror(T1), T4: mirror(T0),
  M0: [T0[0], DECK_Y], M1: [T1[0], DECK_Y], M2: [T2[0], DECK_Y], M3: [mirror(T1)[0], DECK_Y], M4: [mirror(T0)[0], DECK_Y],
  P1: along(T0, T1, B1[0]), P4: mirror(along(T0, T1, B1[0])),
  Q2: [B2[0], round(TOP_Y)], Q3: [mirror(B2)[0], round(TOP_Y)],
});

/** The chords: bottom chord, end posts, shoulders and flat top, drawn as the thicker girders. */
const CHORDS = new Set(['B0-B2', 'B2-B3', 'B3-B5', 'B0-T0', 'B5-T4', 'T0-P1', 'P1-T1', 'T4-P4', 'P4-T3', 'T1-T2', 'T2-T3']);

/** The drop spot of each step is the centre of the first panel the chosen frame fills: drop where it fits. */
function withSockets(stages) {
  return Object.freeze(stages.map((stage) => {
    const corners = stage.panels[0].map((name) => NODES[name]);
    const x = corners.reduce((sum, p) => sum + p[0], 0) / 3;
    const y = corners.reduce((sum, p) => sum + p[1], 0) / 3;
    return Object.freeze({ ...stage, socket: Object.freeze({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }) });
  }));
}

export const BRIDGE_GEOMETRY = Object.freeze({
  deckY: DECK_Y,
  apex: T2,                 // the top of the centre triangle
  spanLeft: SPAN.left,
  spanRight: SPAN.right,

  nodes: NODES,
  stages: withSockets([
    {
      id: 'centre-triangle',   // task 1: the bottom chord and the tall centre triangle
      panelType: 'isosceles',
      members: [['B0', 'B2'], ['B2', 'B3'], ['B3', 'B5'], ['B2', 'T2'], ['T2', 'B3']],
      bolts: ['B0', 'B2', 'T2', 'B3', 'B5'],
      panels: [['B2', 'T2', 'B3']],
    },
    {
      id: 'equal-triangles',   // task 2: the two big Warren triangles beside it
      panelType: 'equilateral',
      members: [['B1', 'T1'], ['T1', 'B2'], ['B3', 'T3'], ['T3', 'B4']],
      bolts: ['B1', 'T1', 'T3', 'B4'],
      panels: [['B1', 'T1', 'B2'], ['B3', 'T3', 'B4']],
    },
    {
      id: 'top-chord',   // task 3: the flat top's left half closes the triangle between the left pair
      panelType: 'scalene',
      members: [['T1', 'T2']],
      bolts: [],
      panels: [['T1', 'B2', 'T2']],
    },
    {
      id: 'end-posts',   // task 4: the flat top's right half and the end triangles on the quays (all acute)
      panelType: 'acute',
      members: [['T2', 'T3'], ['B0', 'T0'], ['T0', 'B1'], ['B5', 'T4'], ['T4', 'B4']],
      bolts: ['T0', 'T4'],
      // The drop spot is the acute triangle under the right half of the flat top: the crane cannot reach the
      // ends (at the bridge's depth its reach is only the middle of the span), so the end triangles go up with it.
      panels: [['T2', 'B3', 'T3'], ['B4', 'T4', 'B5'], ['B0', 'T0', 'B1']],
    },
    {
      id: 'verticals',   // task 5: a vertical under every top node and over the centre triangle's feet
      panelType: 'right',
      members: [['T0', 'M0'], ['T1', 'M1'], ['T2', 'M2'], ['T3', 'M3'], ['T4', 'M4'], ['B2', 'Q2'], ['B3', 'Q3']],
      bolts: ['M0', 'M1', 'M2', 'M3', 'M4', 'Q2', 'Q3'],
      panels: [['M1', 'B2', 'T1'], ['B1', 'M1', 'T1'], ['T1', 'Q2', 'B2'], ['T3', 'Q3', 'B3'], ['B3', 'M3', 'T3'], ['M3', 'B4', 'T3']],
    },
    {
      id: 'shoulders',   // task 6: the sloped shoulders and the verticals under them finish the camelback
      panelType: 'obtuse',
      members: [['P1', 'T1'], ['T0', 'P1'], ['P4', 'T3'], ['T4', 'P4'], ['B1', 'P1'], ['B4', 'P4']],
      bolts: ['P1', 'P4'],
      panels: [['P4', 'B4', 'T3'], ['P1', 'B1', 'T1']],   // drop on the right: the left shoulder is past the jib's reach
    },
  ]),
  /** Hotspots on the How-to-Play screen (PDF p6 marks three spots on the deck). */
  demoSpots: Object.freeze([[690, 580], [960, 560], [1230, 580]]),
});

export function stageById(stageId) {
  return BRIDGE_GEOMETRY.stages.find((stage) => stage.id === stageId) ?? null;
}

export function memberId(from, to) {
  return `${from}-${to}`;
}

/** Chords are the thicker girders (bottom chord, end posts, shoulders, flat top). */
export function isChord(from, to) {
  return CHORDS.has(memberId(from, to)) || CHORDS.has(memberId(to, from));
}
