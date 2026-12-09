/**
 * Maths QA (release blocker): every task has exactly one correct frame in its option group,
 * the correct frame satisfies the task's rule from measured geometry, and the deck's wording,
 * order and bridge progression are intact.
 */
import { test, assert, report } from './harness.js';
import { LEVELS, OPTION_GROUPS, LEVEL_COUNT } from '../js/data/levels.js';
import { TRIANGLES } from '../js/data/triangles.js';
import { RULES, classifyBySides, classifyByAngles, angles } from '../js/data/triangle-geometry.js';
import { BRIDGE_GEOMETRY, stageById } from '../js/data/bridge-geometry.js';
import { PLATFORM_LAYOUT, CRANE_LAYOUT, PIER_LAYOUT, DECK_LAYOUT } from '../js/data/layout.js';
import { FRAME_PAD } from '../js/gameplay/frame-shapes.js';
import { depthScale, groundY, screenToFront } from '../js/gameplay/depth-projection.js';
import { bridgeSeatTarget } from '../js/gameplay/placement-controller.js';

const PDF_INSTRUCTIONS = [
  'Choose a triangle with exactly 2 equal sides.',
  'Choose an equilateral triangle.',
  'Choose a triangle where all 3 sides have different lengths.',
  'Choose an acute-angled triangle.',
  'Choose a triangle with one 90° angle.',
  'Choose a triangle with one angle greater than 90°.',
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
    const vertices = TRIANGLES[level.correctTriangleId].vertices;
    const xs = vertices.map((v) => v[0]);
    const ys = vertices.map((v) => v[1]);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const width = Math.max(...xs) - minX + 2 * FRAME_PAD;
    const top = vertices.reduce((best, v) => (v[1] < best[1] || (v[1] === best[1] && v[0] < best[0]) ? v : best));
    const frame = {
      width,
      grabX: (top[0] - minX + FRAME_PAD) / width,
      grabY: top[1] - minY + FRAME_PAD,
      baseOffset: Math.max(...ys) - minY + FRAME_PAD,
      centroid: [xs.reduce((sum, x) => sum + x, 0) / 3 - minX + FRAME_PAD, 0],
    };
    const target = bridgeSeatTarget(frame, stageById(level.bridgeStage).socket.x, scale);
    // The claw is seen at bridge depth, so the trolley's own (front-plane) x is the seat pulled out of the perspective.
    const trolleyX = screenToFront({ x: target.x, y: target.y, z: 1 }).x;
    assert.ok(trolleyX >= CRANE_LAYOUT.minX && trolleyX <= CRANE_LAYOUT.maxX, `task ${level.id}: trolley x ${trolleyX.toFixed(0)} outside the jib (${CRANE_LAYOUT.minX}-${CRANE_LAYOUT.maxX})`);
    assert.ok(target.y >= CRANE_LAYOUT.restY && target.y <= CRANE_LAYOUT.maxY, `task ${level.id}: claw y ${target.y.toFixed(0)} outside the hoist range`);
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

test('every option is drawn from exact vertices, top corner first, with the PDF marks for its group', () => {
  for (const id of [...OPTION_GROUPS.sides, ...OPTION_GROUPS.angles]) {
    const frame = TRIANGLES[id];
    assert.equal(frame.vertices.length, 3, `${id} vertices`);
    assert.equal(frame.vertices[0][1], Math.min(...frame.vertices.map((v) => v[1])), `${id}: first vertex must be the top corner the claw grabs`);
    assert.ok(frame.marks, `${id}: marks`);
  }
  assert.deepEqual(TRIANGLES.equilateral.marks.ticks, [2, 2, 2]);
  assert.equal(TRIANGLES.isosceles.marks.ticks.filter(Boolean).length, 2);
  assert.equal(new Set(TRIANGLES.scalene.marks.ticks).size, 3);
  assert.ok(TRIANGLES.right.marks.square !== undefined, 'the right frame has its right-angle square');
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
