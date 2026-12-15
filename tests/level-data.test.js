/**
 * Maths QA (release blocker): every task has exactly one correct frame in its option group,
 * the correct frame satisfies the task's rule from measured geometry, and the deck's wording,
 * order and bridge progression are intact.
 */
import { test, assert, report } from './harness.js';
import { LEVELS, OPTION_GROUPS, LEVEL_COUNT } from '../js/data/levels.js';
import { TRIANGLES, frameAnswers, kindBySides, kindByAngles, wholeDegrees } from '../js/data/triangles.js';
import { COPY } from '../js/data/copy.js';
import { RULES, classifyBySides, classifyByAngles, angles } from '../js/data/triangle-geometry.js';
import { BRIDGE_GEOMETRY, stageById } from '../js/data/bridge-geometry.js';
import { PLATFORM_LAYOUT, CRANE_LAYOUT, PIER_LAYOUT, DECK_LAYOUT } from '../js/data/layout.js';
import { frameGeometry } from '../js/gameplay/frame-shapes.js';
import { layoutFrameLabels, frameMarks, labelGap, labelBox, BEAM_HALF, PLATE_RADIUS, TICK_HALF, LABEL_SIZE, LABEL_REACH, CLEARANCE } from '../js/gameplay/frame-labels.js';
import { depthScale, groundY, screenToFront } from '../js/gameplay/depth-projection.js';
import { bridgeSeatTarget, loadOnStage, createPlacementController, BRIDGE_DEPTH } from '../js/gameplay/placement-controller.js';

/** The frame as the crane holds it over the bridge: its yard geometry, drawn at the depth's scale (it has not grown yet). */
function carriedOverBridge(id) {
  return { ...frameGeometry(TRIANGLES[id], PLATFORM_LAYOUT.optionScale), id };
}

/** Where release() stands the frame the crane has seated on `stage`'s spot: its element's corner and drawn scale. */
function seatedOnSpot(frame, stage) {
  const scale = depthScale(1);
  const target = bridgeSeatTarget(frame, stage.socket.x, scale);
  return {
    left: target.x - frame.grabX * frame.width * scale,
    top: target.y + (CRANE_LAYOUT.gripOffsetY - frame.grabY + 2) * scale,
    scale,
  };
}

// Every task names its triangle as the lesson's recap does (task 1: bug sheet C2-04, 14 Dec 2026; tasks 3, 5, 6:
// review of 15 Dec 2026, "use the shape name, not 'two sides equal'").
const PDF_INSTRUCTIONS = [
  'Choose the isosceles triangle.',
  'Choose an equilateral triangle.',
  'Choose a scalene triangle.',
  'Choose an acute-angled triangle.',
  'Choose a right-angled triangle.',
  'Choose an obtuse-angled triangle.',
];

test('six levels, one per triangle type of the PDF p7 legend, in the deck order with the exact PDF wording', () => {
  assert.equal(LEVEL_COUNT, 6);
  assert.deepEqual(LEVELS.map((level) => level.instruction), PDF_INSTRUCTIONS);
  assert.deepEqual(LEVELS.map((level) => level.id), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...new Set(LEVELS.map((level) => level.correctTriangleId))].sort(), ['acute', 'equilateral', 'isosceles', 'obtuse', 'right', 'scalene']);
});

test('correct answers match the deck', () => {
  assert.deepEqual(
    LEVELS.map((level) => level.correctTriangleId),
    ['isosceles', 'equilateral', 'scalene', 'acute', 'right', 'obtuse']
  );
});

test('option groups follow the deck (sides for levels 1-3, angles for levels 4-6), same three frames each', () => {
  assert.deepEqual(LEVELS.slice(0, 3).map((level) => level.optionGroup), ['sides', 'sides', 'sides']);
  assert.deepEqual(LEVELS.slice(3).map((level) => level.optionGroup), ['angles', 'angles', 'angles']);
  assert.deepEqual([...OPTION_GROUPS.sides].sort(), ['equilateral', 'isosceles', 'scalene']);
  assert.deepEqual([...OPTION_GROUPS.angles].sort(), ['acute', 'obtuse', 'right']);
});

test('DROP can seat every correct frame on its spot: the crane reaches it at bridge depth (no clamping)', () => {
  const scale = depthScale(1);
  assert.ok(Math.abs(groundY(1) - BRIDGE_GEOMETRY.deckY) < 0.01 && Math.abs(groundY(0) - PLATFORM_LAYOUT.baseY) < 0.01, 'depth projection lands on the yard (z 0) and the deck (z 1)');
  for (const level of LEVELS) {
    const frame = carriedOverBridge(level.correctTriangleId);
    const target = bridgeSeatTarget(frame, stageById(level.bridgeStage).socket.x, scale);
    // The claw is seen at bridge depth, so the crane's own (front-plane) position is the seat pulled out of the perspective.
    const crane = screenToFront({ x: target.x, y: target.y, z: 1 });
    assert.ok(crane.x >= CRANE_LAYOUT.minX && crane.x <= CRANE_LAYOUT.maxX, `task ${level.id}: trolley x ${crane.x.toFixed(0)} outside the jib (${CRANE_LAYOUT.minX}-${CRANE_LAYOUT.maxX})`);
    assert.ok(crane.y >= CRANE_LAYOUT.restY && crane.y <= CRANE_LAYOUT.maxY, `task ${level.id}: claw y ${crane.y.toFixed(0)} outside the hoist range (${CRANE_LAYOUT.restY}-${CRANE_LAYOUT.maxY})`);
    // …and the frame arrives over the deck with its foot clear of the road, so it has to be lowered on purpose.
    assert.ok(crane.y - CRANE_LAYOUT.restY >= 40, `task ${level.id}: only ${(crane.y - CRANE_LAYOUT.restY).toFixed(0)} px between the raised hook and the seat`);
  }
});

test('on the hook the frame is small; dropped on the spot it grows, about the spot, exactly onto its panel (C2-10)', () => {
  for (const level of LEVELS) {
    const frame = carriedOverBridge(level.correctTriangleId);
    const stage = stageById(level.bridgeStage);
    const seated = seatedOnSpot(frame, stage);
    const panel = stage.panels[0].map((name) => BRIDGE_GEOMETRY.nodes[name]);
    const miss = (left, top, scale) => Math.max(...frame.localVertices.map(([x, y]) => Math.min(...panel.map((p) => Math.hypot(p[0] - (left + x * scale), p[1] - (top + y * scale))))));

    // Hanging and just set down, it is the yard frame seen at the bridge's distance: much smaller than its panel.
    const panelHeight = Math.max(...panel.map((p) => p[1])) - Math.min(...panel.map((p) => p[1]));
    assert.ok(frame.height * seated.scale < panelHeight * 0.5, `task ${level.id}: the frame on the hook is already ${(frame.height * seated.scale).toFixed(0)} px tall (panel ${panelHeight.toFixed(0)})`);
    assert.ok(miss(seated.left, seated.top, seated.scale) > 40, `task ${level.id}: the small frame cannot already be on its panel's corners`);

    // triangle-controller.js growInWorld(): one uniform scale about the point it stands on.
    const origin = [stage.socket.x, BRIDGE_GEOMETRY.deckY];
    const factor = frame.bridgeScale / seated.scale;
    assert.ok(factor > 1.5, `task ${level.id}: growth factor ${factor.toFixed(2)}`);
    const left = origin[0] + (seated.left - origin[0]) * factor;
    const top = origin[1] + (seated.top - origin[1]) * factor;
    assert.ok(miss(left, top, frame.bridgeScale) < 1.5, `task ${level.id}: grown, a corner is ${miss(left, top, frame.bridgeScale).toFixed(1)} px off its panel`);

    // Half-way through the growth its foot is still on the deck and its centroid still over the spot.
    const half = Math.sqrt(factor);
    const midScale = seated.scale * half;
    const midLeft = origin[0] + (seated.left - origin[0]) * half;
    const midTop = origin[1] + (seated.top - origin[1]) * half;
    assert.ok(Math.abs(midTop + frame.baseOffset * midScale - BRIDGE_GEOMETRY.deckY) < 0.01, `task ${level.id}: the foot leaves the deck while it grows`);
    assert.ok(Math.abs(midLeft + frame.centroid[0] * midScale - stage.socket.x) < 0.01, `task ${level.id}: it drifts off the spot while it grows`);
  }
});

test('measured silhouettes classify as their role by sides', () => {
  assert.equal(classifyBySides(TRIANGLES.equilateral.vertices), 'equilateral');
  assert.equal(classifyBySides(TRIANGLES.isosceles.vertices), 'isosceles');
  assert.equal(classifyBySides(TRIANGLES.scalene.vertices), 'scalene');
});

test('measured silhouettes classify as their role by angles', () => {
  assert.equal(classifyByAngles(TRIANGLES.acute.vertices), 'acute');
  assert.equal(classifyByAngles(TRIANGLES.right.vertices), 'right');
  assert.equal(classifyByAngles(TRIANGLES.obtuse.vertices), 'obtuse');
  assert.ok(Math.max(...angles(TRIANGLES.obtuse.vertices)) > 100, 'the obtuse angle must be visually obvious');
});

for (const level of LEVELS) {
  test(`task ${level.id}: exactly one option satisfies "${level.instruction}"`, () => {
    const rule = RULES[level.rule];
    assert.ok(rule, `unknown rule ${level.rule}`);
    const satisfying = OPTION_GROUPS[level.optionGroup].filter((id) => rule(TRIANGLES[id].vertices));
    assert.deepEqual(satisfying, [level.correctTriangleId]);
  });
}

test('every option is drawn from exact vertices, top corner first, with the notation for its group', () => {
  for (const id of [...OPTION_GROUPS.sides, ...OPTION_GROUPS.angles]) {
    const frame = TRIANGLES[id];
    assert.equal(frame.vertices.length, 3, `${id} vertices`);
    assert.equal(frame.vertices[0][1], Math.min(...frame.vertices.map((v) => v[1])), `${id}: first vertex must be the top corner the claw grabs`);
    assert.ok(frame.marks, `${id}: marks`);
  }
  // ticks show equal and unequal: equal sides share a tick count, every other length has its own
  assert.deepEqual(TRIANGLES.equilateral.marks.ticks, [1, 1, 1]);
  assert.deepEqual([...TRIANGLES.isosceles.marks.ticks].sort(), [1, 1, 2]);
  assert.deepEqual([...TRIANGLES.scalene.marks.ticks].sort(), [1, 2, 3]);
  assert.ok(TRIANGLES.right.marks.square !== undefined, 'the right frame has its right-angle square');
  assert.equal(TRIANGLES.acute.marks.square, undefined);
  assert.equal(TRIANGLES.obtuse.marks.square, undefined);
});

test('what a frame shows is what it is judged on: displayed lengths and angles give its own type', () => {
  for (const id of OPTION_GROUPS.sides) {
    const { evidence, kind } = TRIANGLES[id];
    assert.equal(evidence.property, 'sides');
    assert.equal(kindBySides(evidence.lengths), id, `${id}: shows ${evidence.labels.join(' / ')}`);
    assert.equal(kind, id);
    assert.equal(classifyBySides(TRIANGLES[id].vertices), kind, `${id}: the displayed type and the measured shape disagree`);
    assert.ok(evidence.labels.every((label) => /^\d+(\.\d)? m$/.test(label)), `${id}: labels ${evidence.labels}`);
  }
  for (const id of OPTION_GROUPS.angles) {
    const { evidence, kind } = TRIANGLES[id];
    assert.equal(evidence.property, 'angles');
    assert.equal(evidence.degrees.reduce((sum, d) => sum + d, 0), 180, `${id}: the displayed angles add up to ${evidence.degrees}`);
    assert.equal(kindByAngles(evidence.degrees), id, `${id}: shows ${evidence.labels.join(' / ')}`);
    assert.equal(kind, id);
    assert.equal(classifyByAngles(TRIANGLES[id].vertices), kind, `${id}: the displayed type and the measured shape disagree`);
  }
  assert.deepEqual(TRIANGLES.equilateral.evidence.labels, ['8 m', '8 m', '8 m']);
  assert.deepEqual([...TRIANGLES.right.evidence.degrees].sort((a, b) => a - b), [30, 60, 90]);
});

test('the answer check reads the same evidence: exactly one frame answers each task', () => {
  for (const level of LEVELS) {
    const answering = OPTION_GROUPS[level.optionGroup].filter((id) => frameAnswers(id, level));
    assert.deepEqual(answering, [level.correctTriangleId], `task ${level.id}`);
  }
});

test('rounding never contradicts the type: the type is read from the values as displayed', () => {
  assert.equal(kindBySides([5, 5, 7]), 'isosceles');
  assert.equal(kindBySides([5, 5.1, 7]), 'scalene');
  assert.equal(kindBySides([6, 6, 6]), 'equilateral');
  assert.deepEqual(wholeDegrees([59.6, 60.2, 60.2]), [60, 60, 60]);
  assert.deepEqual(wholeDegrees([89.6, 45.2, 45.2]), [90, 45, 45]);
  assert.equal(wholeDegrees([33.4, 33.3, 113.3]).reduce((sum, d) => sum + d, 0), 180);
  assert.equal(kindByAngles([90, 60, 30]), 'right');
  assert.equal(kindByAngles([91, 59, 30]), 'obtuse');
  assert.equal(kindByAngles([89, 61, 30]), 'acute');
});

test('marks and numbers each have their own place: no number touches steel, a plate, a mark or another number', () => {
  const toSegment = (p, a, b) => {
    const ab = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / (ab[0] ** 2 + ab[1] ** 2)));
    return Math.hypot(p[0] - a[0] - ab[0] * t, p[1] - a[1] - ab[1] * t);
  };
  // An independent check: the box's outline, sampled every 2 px, against every drawn line.
  const outline = (box) => {
    const points = [];
    for (let x = -box.halfW; x <= box.halfW; x += 2) points.push([box.x + x, box.y - box.halfH], [box.x + x, box.y + box.halfH]);
    for (let y = -box.halfH; y <= box.halfH; y += 2) points.push([box.x - box.halfW, box.y + y], [box.x + box.halfW, box.y + y]);
    return points;
  };
  const pitch = PLATFORM_LAYOUT.slotXs[1] - PLATFORM_LAYOUT.slotXs[0];
  assert.ok(LABEL_REACH * 2 + CLEARANCE.apart <= pitch, 'two neighbours\' numbers can never meet');
  for (const id of [...OPTION_GROUPS.sides, ...OPTION_GROUPS.angles]) {
    const frame = frameGeometry(TRIANGLES[id], PLATFORM_LAYOUT.optionScale);
    const points = frame.localVertices;
    const { evidence, marks } = TRIANGLES[id];
    const labels = layoutFrameLabels(points, evidence, marks);
    const drawn = frameMarks(points, marks, evidence);
    assert.equal(labels.length, 3, `${id}: three measurements`);
    assert.deepEqual(labels.map((label) => label.text), [...evidence.labels], `${id}: the numbers are the frame's own evidence, in order`);

    // marks only where they belong
    // every side of a side task carries ticks (equal sides the same count, unequal sides different counts); none
    // on an angle task
    if (evidence.property === 'sides') {
      const counts = marks.ticks;
      evidence.lengths.forEach((v, i) => evidence.lengths.forEach((w, k) => assert.equal(counts[i] === counts[k], v === w, `${id}: sides ${i} and ${k} share ticks exactly when they are equal`)));
      assert.equal(drawn.ticks.length, counts.reduce((sum, n) => sum + n, 0), `${id}: every tick drawn`);
    } else assert.equal(drawn.ticks.length, 0, `${id}: no ticks on an angle frame`);
    assert.equal(drawn.arcs.length + (drawn.square ? 1 : 0), evidence.property === 'angles' ? 3 : 0, `${id}: one corner mark per angle`);
    assert.equal(!!drawn.square, evidence.property === 'angles' && evidence.degrees.includes(90), `${id}: the square only in a 90° corner`);
    for (const [p, q] of drawn.ticks) {
      const middle = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const onSide = [0, 1, 2].some((i) => toSegment(middle, points[i], points[(i + 1) % 3]) < 0.01);
      assert.ok(onSide && Math.abs(Math.hypot(p[0] - q[0], p[1] - q[1]) / 2 - TICK_HALF) < 0.01, `${id}: a tick sits across its girder`);
    }

    const lines = [];
    for (let i = 0; i < 3; i += 1) lines.push({ a: points[i], b: points[(i + 1) % 3], half: BEAM_HALF, name: 'a girder' });
    for (const [p, q] of drawn.ticks) lines.push({ a: p, b: q, half: 4, name: 'a tick' });
    for (const arc of drawn.arcs) for (let k = 0; k + 1 < arc.path.length; k += 1) lines.push({ a: arc.path[k], b: arc.path[k + 1], half: 4, name: 'an arc' });
    if (drawn.square) for (let k = 0; k < 2; k += 1) lines.push({ a: drawn.square.path[k], b: drawn.square.path[k + 1], half: 4, name: 'the square' });

    const middleX = (Math.min(...points.map((p) => p[0])) + Math.max(...points.map((p) => p[0]))) / 2;
    for (const label of labels) {
      for (const point of outline(label)) {
        for (const line of lines) {
          const free = toSegment(point, line.a, line.b) - line.half;
          assert.ok(free >= CLEARANCE.least - 0.5, `${id}: "${label.text}" is ${free.toFixed(1)} px from ${line.name}`);
        }
        for (const corner of points) {
          const free = Math.hypot(point[0] - corner[0], point[1] - corner[1]) - PLATE_RADIUS;
          assert.ok(free >= CLEARANCE.least - 0.5, `${id}: "${label.text}" is ${free.toFixed(1)} px from a corner plate`);
        }
      }
      // the centre is never on the steel either (a box could straddle a thin line between two samples)
      for (const line of lines) assert.ok(toSegment([label.x, label.y], line.a, line.b) > line.half, `${id}: "${label.text}" sits on ${line.name}`);
      assert.ok(Math.abs(label.x - middleX) + label.halfW <= LABEL_REACH, `${id}: "${label.text}" reaches into the next frame's slot`);
    }
    // each number belongs, unmistakably, to what it measures: it is nearer to its own side / corner mark than to any other
    const toBox = (point, box) => Math.hypot(Math.max(0, Math.abs(point[0] - box.x) - box.halfW), Math.max(0, Math.abs(point[1] - box.y) - box.halfH));
    const anchors = [0, 1, 2].map((i) => {
      if (evidence.property === 'sides') return [(points[i][0] + points[(i + 1) % 3][0]) / 2, (points[i][1] + points[(i + 1) % 3][1]) / 2];
      const path = drawn.arcs.find((arc) => arc.index === i)?.path ?? drawn.square.path;
      return path[Math.floor(path.length / 2)];
    });
    labels.forEach((label, i) => {
      const own = toBox(anchors[i], label);
      assert.ok(own <= 64, `${id}: "${label.text}" is ${own.toFixed(0)} px from what it measures`);
      anchors.forEach((anchor, k) => {
        if (k !== i) assert.ok(toBox(anchor, label) > own + 6, `${id}: "${label.text}" is as near to another ${evidence.property === 'sides' ? 'side' : 'corner'} as to its own`);
      });
    });
    for (let i = 0; i < 3; i += 1) {
      for (let j = i + 1; j < 3; j += 1) {
        assert.ok(labelGap(labels[i], labels[j]) >= CLEARANCE.apart, `${id}: "${labels[i].text}" and "${labels[j].text}" are ${labelGap(labels[i], labels[j]).toFixed(1)} px apart`);
      }
    }
  }
});

test('the same numbers on any system font: the layout allows for the widest of the UI font stack', () => {
  // bold Avenir Next, measured in the browser at 100 px: figures 70, '.' 36, space 25, 'm' 97.6, '°' 44
  const measured = { '7.2 m': 298.6, '124°': 254, '8 m': 192.6 };
  for (const [text, width] of Object.entries(measured)) {
    const box = labelBox(text);
    assert.ok(box.halfW * 2 >= (width * LABEL_SIZE) / 100, `"${text}": ${(box.halfW * 2).toFixed(1)} px allowed, ${((width * LABEL_SIZE) / 100).toFixed(1)} px drawn`);
  }
});

/* ---- The crane's two predicates (placement-controller.js): one for PICK, one for DROP ---- */
function yard(grabs) {
  const options = grabs.map((grab, slotIndex) => ({ id: `f${slotIndex}`, slotIndex, grab }));
  return { allOptions: () => options, grabPointOf: (option) => option.grab };
}
const hookAt = (x, gripY, depth = 0) => ({ x, y: gripY - CRANE_LAYOUT.gripOffsetY, depth });

test('PICK: a forgiving corridor above the frame\'s top corner, the same at every boundary press', () => {
  const placement = createPlacementController({ triangles: yard([{ x: 600, y: 740 }, { x: 900, y: 740 }, { x: 1200, y: 740 }]) });
  assert.equal(placement.pickState(hookAt(600, 740)).option?.id, 'f0', 'on the corner');
  assert.equal(placement.pickState(hookAt(600, 640)).option?.id, 'f0', '100 px above the corner (the old rule wanted 10 px)');
  assert.equal(placement.pickState(hookAt(655, 660)).option?.id, 'f0', 'off to the side, inside the reach');
  assert.equal(placement.pickState(hookAt(600, 600)).option, null, 'too high: not yet');
  assert.equal(placement.pickState(hookAt(600, 600)).over?.id, 'f0', 'too high, but known to be over it (the hint says: lower)');
  assert.ok(placement.pickState(hookAt(600, 600)).gap > 0);
  assert.equal(placement.pickState(hookAt(680, 740)).option, null, 'beyond the reach sideways');
  assert.equal(placement.pickState(hookAt(600, 800)).option, null, 'far below the corner, beside the frame');
  assert.equal(placement.pickState(hookAt(600, 740, 0.5)).option, null, 'not while the hook is out over the bridge');
  // the same press gives the same answer every time
  const edge = hookAt(660, 630);
  const first = placement.pickState(edge).option?.id ?? null;
  for (let i = 0; i < 50; i += 1) assert.equal(placement.pickState(edge).option?.id ?? null, first);
});

test('PICK never takes a neighbour: between two frames it takes neither, and a tie goes to the lower slot', () => {
  const close = createPlacementController({ triangles: yard([{ x: 600, y: 740 }, { x: 700, y: 740 }]) });
  assert.equal(close.pickState(hookAt(650, 700)).option, null, 'half-way between two close frames');
  assert.equal(close.pickState(hookAt(645, 700)).option, null, 'nearly half-way: still ambiguous');
  assert.equal(close.pickState(hookAt(610, 700)).option?.id, 'f0');
  assert.equal(close.pickState(hookAt(690, 700)).option?.id, 'f1');
  const stacked = createPlacementController({ triangles: yard([{ x: 600, y: 740 }, { x: 600, y: 740 }]) });
  assert.equal(stacked.pickState(hookAt(600, 700)).option, null, 'two corners in the same place: never a guess');
  // the game's own yards: every frame can be picked at its corner, and never from its neighbour's
  for (const group of Object.values(OPTION_GROUPS)) {
    const grabs = group.map((id, slot) => {
      const frame = frameGeometry(TRIANGLES[id], PLATFORM_LAYOUT.optionScale);
      return { x: PLATFORM_LAYOUT.slotXs[slot] - frame.width / 2 + frame.grabX * frame.width, y: PLATFORM_LAYOUT.baseY - frame.baseOffset + frame.grabY };
    });
    const placement = createPlacementController({ triangles: yard(grabs) });
    grabs.forEach((grab, slot) => {
      assert.equal(placement.pickState(hookAt(grab.x, grab.y - 50)).option?.id, `f${slot}`, `${group[slot]} at its corner`);
      for (const dx of [-60, 60]) {
        const picked = placement.pickState(hookAt(grab.x + dx, grab.y - 50)).option?.id;
        assert.ok(picked === undefined || picked === `f${slot}`, `${group[slot]}: ${dx} px off picked ${picked}`);
      }
    });
  }
});

test('a smaller screen is never fussier: the reach has a floor in CSS px', () => {
  const triangles = yard([{ x: 600, y: 740 }]);
  const desktop = createPlacementController({ triangles, cssScale: () => 1 });
  const phone = createPlacementController({ triangles, cssScale: () => 0.3 });
  assert.equal(desktop.pickState(hookAt(668, 700)).option, null);
  assert.equal(phone.pickState(hookAt(668, 700)).option?.id, 'f0', '68 stage px is only 20 px of glass on a phone');
});

test('DROP: the spot is ready only when x, y and depth all agree; anywhere else over the bridge the frame can still be let go', () => {
  const scale = depthScale(1);
  for (const level of LEVELS) {
    const frame = carriedOverBridge(level.correctTriangleId);
    const placement = createPlacementController({ triangles: yard([]) });
    placement.setActiveStage(level.bridgeStage);
    const seat = bridgeSeatTarget(frame, placement.activeStage.socket.x, scale);
    const at = (dx, dy, depth = 1) => {
      const front = screenToFront({ x: seat.x + dx, y: seat.y + dy, z: 1 });
      return placement.placeState(frame, { x: front.x, y: front.y, depth });
    };
    assert.ok(at(0, 0).ready, `task ${level.id}: seated exactly`);
    assert.ok(at(30, -10).ready, `task ${level.id}: a little off, within the tolerance`);
    const high = at(0, -40);
    assert.ok(high.overSpot && !high.onDeck && !high.ready && high.overBridge, `task ${level.id}: over the spot but not lowered: not ready, yet it can be let go`);
    const aside = at(90, 0);
    assert.ok(!aside.overSpot && aside.onDeck && !aside.ready && aside.overBridge, `task ${level.id}: on the deck beside the spot`);
    assert.ok(!at(0, 0, BRIDGE_DEPTH - 0.1).overBridge, `task ${level.id}: still on its way out`);
    // the same pose the crane reports is the pose the predicate measured
    const front = screenToFront({ x: seat.x, y: seat.y, z: 1 });
    const pose = loadOnStage(frame, { x: front.x, y: front.y, depth: 1 });
    assert.ok(Math.abs(pose.centreX - placement.activeStage.socket.x) < 0.01 && Math.abs(pose.footY - BRIDGE_GEOMETRY.deckY) < 0.01);
  }
  assert.ok(!createPlacementController({ triangles: yard([]) }).placeState(null, { x: 0, y: 0, depth: 1 }).overBridge, 'nothing on the hook');
});

test('a wrong frame gets a reason by shape name, for every wrong choice: what it is, and what the task needs', () => {
  const article = (name) => (/^[aeiou]/.test(name) ? 'an' : 'a');
  for (const level of LEVELS) {
    const needed = TRIANGLES[level.correctTriangleId].kind;
    assert.equal(COPY.feedback.need[level.correctTriangleId], `We need ${article(level.focus)} ${level.focus} triangle.`, `task ${level.id}`);
    assert.ok(level.instruction.includes(level.focus), `task ${level.id} says its shape name`);
    for (const id of OPTION_GROUPS[level.optionGroup].filter((other) => !frameAnswers(other, level))) {
      const { kind } = TRIANGLES[id];
      assert.ok(kind !== needed, `${id} is not the ${needed} triangle`);
      assert.ok(/^This is an? [a-z-]+ triangle\.$/.test(COPY.feedback.observe[kind]), `${id}: "${COPY.feedback.observe[kind]}"`);
    }
  }
  assert.equal(COPY.feedback.observe.scalene, 'This is a scalene triangle.');
  assert.equal(COPY.feedback.observe.obtuse, 'This is an obtuse-angled triangle.');
});

test('controls are named by what they do (up raises the hook, down lowers it), and every step has its hint', () => {
  assert.equal(COPY.controls.aria.up, 'Raise the hook');
  assert.equal(COPY.controls.aria.down, 'Lower the hook');
  for (const step of ['position', 'lower', 'raise', 'pick', 'align', 'lowerFrame', 'drop']) assert.ok(COPY.hints[step], `hint for ${step}`);
  // DROP works anywhere over the bridge (the crane takes the frame onto its spot), so no step says it missed.
  assert.ok(!('missed' in COPY.hints), 'no "missed the spot" hint');
});

test('the right-angle square sits on the 90° corner, and the shapes are clearly their type', () => {
  const rightAngles = angles(TRIANGLES.right.vertices);
  assert.ok(Math.abs(rightAngles[TRIANGLES.right.marks.square] - 90) < 1e-6, `right corner is ${rightAngles[TRIANGLES.right.marks.square]}`);
  assert.ok(Math.max(...angles(TRIANGLES.obtuse.vertices)) > 115, 'obtuse angle must be obvious');
  assert.ok(Math.max(...angles(TRIANGLES.acute.vertices)) < 80, 'acute angles must be clearly below 90°');
  assert.ok(Math.max(...angles(TRIANGLES.scalene.vertices)) < 84 || Math.max(...angles(TRIANGLES.scalene.vertices)) > 96, 'the scalene frame must not look right-angled');
  const [a, b, c] = angles(TRIANGLES.equilateral.vertices);
  assert.ok(Math.abs(a - 60) < 0.01 && Math.abs(b - 60) < 0.01 && Math.abs(c - 60) < 0.01, 'equilateral is exact');
});

test('bridge stages exist for every task and together make the full camelback truss', () => {
  const stageIds = LEVELS.map((level) => level.bridgeStage);
  assert.deepEqual(stageIds, ['centre-triangle', 'equal-triangles', 'top-chord', 'end-posts', 'verticals', 'shoulders']);
  const allMembers = new Set();
  for (const id of stageIds) {
    const stage = stageById(id);
    assert.ok(stage, `stage ${id}`);
    for (const [from, to] of stage.members) {
      assert.ok(BRIDGE_GEOMETRY.nodes[from] && BRIDGE_GEOMETRY.nodes[to], `nodes ${from}-${to}`);
      const key = [from, to].sort().join('-');
      assert.ok(!allMembers.has(key), `member ${key} built twice`);
      allMembers.add(key);
    }
    assert.ok(stage.socket.x > BRIDGE_GEOMETRY.spanLeft && stage.socket.x < BRIDGE_GEOMETRY.spanRight, `${id}: drop spot must be on the bridge`);
    assert.ok(stage.panels.length > 0, `${id}: the chosen triangle must appear somewhere on the bridge`);
  }
  assert.equal(allMembers.size, 28);
});

test('every level builds something new, and every node is bolted once', () => {
  for (const level of LEVELS) assert.ok(stageById(level.bridgeStage).members.length > 0, `task ${level.id} adds no beam`);
  const bolts = BRIDGE_GEOMETRY.stages.flatMap((stage) => stage.bolts);
  assert.deepEqual([...bolts].sort(), Object.keys(BRIDGE_GEOMETRY.nodes).sort());
});

test('the truss runs quay to quay on the deck ends, and the piers stand under bottom-chord nodes', () => {
  assert.equal(BRIDGE_GEOMETRY.spanLeft, DECK_LAYOUT.x1);
  assert.equal(BRIDGE_GEOMETRY.spanRight, DECK_LAYOUT.x2);
  const feet = Object.values(BRIDGE_GEOMETRY.nodes).filter(([, y]) => y === BRIDGE_GEOMETRY.deckY).map(([x]) => x);
  for (const x of PIER_LAYOUT.xs) assert.ok(feet.some((f) => Math.abs(f - x) < 0.5), `pier at ${x} is not under a node`);
});

test('every panel edge is a built member (no triangle is highlighted before its beams exist)', () => {
  const { nodes } = BRIDGE_GEOMETRY;
  const onSegment = (a, b, p) => {
    const cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const dot = (p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]);
    return Math.abs(cross) / Math.hypot(b[0] - a[0], b[1] - a[1]) < 1.5 && dot >= -1 && dot <= (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 + 1;
  };
  const built = [];
  for (const stage of BRIDGE_GEOMETRY.stages) {
    built.push(...stage.members.map(([f, t]) => [nodes[f], nodes[t]]));
    for (const panel of stage.panels) {
      const points = panel.map((name) => nodes[name]);
      for (let i = 0; i < 3; i += 1) {
        const a = points[i];
        const b = points[(i + 1) % 3];
        assert.ok(built.some(([p, q]) => onSegment(p, q, a) && onSegment(p, q, b)), `${stage.id}: edge ${panel[i]}-${panel[(i + 1) % 3]} has no beam`);
      }
    }
  }
});

/** Each highlighted panel must really be the triangle type its task asks for. */
const PANEL_RULE_BY_STAGE = {
  'centre-triangle': 'exactlyTwoEqualSides',
  'equal-triangles': 'equilateral',
  'top-chord': 'allSidesDifferent',
  'end-posts': 'acute',
  'verticals': 'rightAngle',
  'shoulders': 'obtuseAngle',
};
for (const [stageId, ruleName] of Object.entries(PANEL_RULE_BY_STAGE)) {
  test(`bridge panels for ${stageId} satisfy "${ruleName}"`, () => {
    for (const panel of stageById(stageId).panels) {
      const vertices = panel.map((name) => BRIDGE_GEOMETRY.nodes[name]);
      assert.ok(RULES[ruleName](vertices), `${panel.join('-')} is not ${ruleName}`);
    }
  });
}

test('each drop spot is under the centre of the panel the frame fits into (drop where it fits)', () => {
  for (const level of LEVELS) {
    const stage = stageById(level.bridgeStage);
    const corners = stage.panels[0].map((name) => BRIDGE_GEOMETRY.nodes[name]);
    const cx = corners.reduce((sum, p) => sum + p[0], 0) / 3;
    assert.ok(Math.abs(stage.socket.x - cx) < 0.6, `task ${level.id}: drop spot x=${stage.socket.x}, panel centre x=${cx.toFixed(1)}`);
  }
});

test('panel colours follow the task: every panel of a step is the chosen triangle type', () => {
  for (const level of LEVELS) assert.equal(stageById(level.bridgeStage).panelType, level.correctTriangleId, `task ${level.id}`);
});

test('each correct frame is an exact smaller copy of its place on the bridge (same shape and orientation)', () => {
  for (const level of LEVELS) {
    const frame = TRIANGLES[level.correctTriangleId].vertices;
    const panel = stageById(level.bridgeStage).panels[0].map((name) => BRIDGE_GEOMETRY.nodes[name]);
    const centre = (t) => [0, 1].map((k) => t.reduce((sum, p) => sum + p[k], 0) / 3);
    const [fx, fy] = centre(frame);
    const [px, py] = centre(panel);
    // some pairing of corners must match by one uniform scale, with no rotation
    const fits = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].some((order) => {
      const target = order.map((k) => panel[k]);
      const scale = Math.hypot(target[0][0] - px, target[0][1] - py) / Math.hypot(frame[0][0] - fx, frame[0][1] - fy);
      return frame.every(([x, y], i) => Math.hypot(px + (x - fx) * scale - target[i][0], py + (y - fy) * scale - target[i][1]) < 1.5);
    });
    assert.ok(fits, `task ${level.id}: the ${level.correctTriangleId} frame is not the shape of its place`);
  }
});

report('level-data');
