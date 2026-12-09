/**
 * The Triangle Workshop, screen by screen. Only data lives here: the maths, wording, questions, answers and
 * feedback lines; one flow (js/learning/learning-flow.js) renders and runs every screen from it.
 *
 * Wording follows the source deck ("Triangles.pdf") with the corrections of the screenshot QA sheet
 * (Beaver_Learning_Bug_Sheet, 09 Dec 2026): full definitions on one line, full shape names ("Scalene Triangle"),
 * exact instructions, spoken feedback for right and wrong answers, help after three tries (a drag: the worked
 * answer, shown and explained, after two).
 *
 * Triangle specs (see triangle-model.js): sides [AB, BC, CA] in cm are the deck's left / bottom / right labels;
 * angles [A, B, C] are its top / left / right labels; pts are explicit cm coordinates.
 * The triangle carries over from screen to screen (`keep`), so nothing changes shape by itself: a screen keeps
 * the learner's own triangle when it has the `requires` classification; `fresh: true` clears the card and draws
 * a new example explicitly. `layout` frames the shape with the camera (never by moving its corners).
 */
export const LEARNING_COPY = Object.freeze({
  workshopTitle: 'Triangles',
  beaver: {
    enter: "Let's explore triangles!",
    leave: "You're ready!",
    /** At the crew's huddle after the lesson, the blueprint rolled up: on to the bridge. */
    wrapUp: "The plan is ready. Now let's build the bridge!",
  },
  /** The crew's huddle before the lesson (js/learning/workshop-intro.js): who speaks (builder, left = blue hat,
   *  right = red hat) and what, one bubble at a time. Not in SPOKEN_LINES: the crew are not the beaver's studio voice,
   *  so these are shown at a reading pace (no clip) until each speaker has a recorded voice. */
  huddle: Object.freeze([
    Object.freeze({ speaker: 'builder', text: "Here's the plan for our bridge, team." }),
    Object.freeze({ speaker: 'left', text: "Wow, it's full of triangles!" }),
    Object.freeze({ speaker: 'right', text: 'Are all the triangles the same?' }),
    Object.freeze({ speaker: 'builder', text: "No! Let's study them on the blueprint." }),
  ]),
  check: 'Check',
  continue: 'Continue',
  praise: Object.freeze(['Great job!', 'Amazing work!']),
  feedback: Object.freeze({
    correct: "That's correct!",
    retry: 'Not quite. Try again.',
    assist: 'Let me show you.',
    lengths: 'Not quite. Look at the three lengths again.',
    angles: 'Not quite. Compare each angle with 90°.',
    both: 'Not quite. Check its sides and angles again.',
  }),
});

/** Name tags: the full name under a shape, and the short tag an answer becomes. */
export const SHAPE_NAMES = Object.freeze({
  scalene: 'Scalene Triangle', isosceles: 'Isosceles Triangle', equilateral: 'Equilateral Triangle',
  acute: 'Acute-Angled Triangle', right: 'Right-Angled Triangle', obtuse: 'Obtuse-Angled Triangle',
});
export const SHAPE_TAGS = Object.freeze({
  scalene: 'Scalene', isosceles: 'Isosceles', equilateral: 'Equilateral',
  acute: 'Acute-Angled', right: 'Right-Angled', obtuse: 'Obtuse-Angled',
});

const SCALENE_546 = Object.freeze({ sides: [5, 6, 4] });            // left 5, bottom 6, right 4 (PDF L04)
const EQUILATERAL_5 = Object.freeze({ angles: [60, 60, 60], base: 5 });
const RIGHT_ISOSCELES = Object.freeze({ pts: [[0, 5], [0, 0], [5, 0]] });   // 5 / 5 / 7.1 with the 90° at B (PDF L18)

export const LEARNING_SCREENS = Object.freeze([
  /* ---- Recall ---- */
  { id: 'L01', kind: 'draw', triangle: { sides: [5, 6, 5] }, fresh: true,
    narration: 'This is a triangle.' },
  { id: 'L02', kind: 'count', triangle: { sides: [5, 6, 5] }, keep: true,
    narration: 'A closed shape with 3 straight sides is called a triangle.', focus: '3 straight sides' },
  // Three different triangles are drawn left to right; on "Let's explore them!" the camera moves into the first.
  { id: 'L03', kind: 'types', layout: 'wide',
    figures: [SCALENE_546, { sides: [5.6, 3.6, 5.6] }, { sides: [4.6, 4.6, 4.6] }],
    next: { triangle: SCALENE_546, layout: 'center', zoom: 1.2 },
    narration: "Triangles can be of different types. Let's explore them!" },

  /* ---- Sides ---- */
  { id: 'L04', kind: 'measureSides', zoom: 1.2, triangle: SCALENE_546, keep: true,
    narration: "Let's measure the sides of this triangle.", focus: 'measure the sides' },
  { id: 'L05', kind: 'question', triangle: SCALENE_546, keep: true, layout: 'stack',
    show: { sideLabels: true },
    question: {
      prompt: 'What do you notice about the sides?',
      options: ['All three are different', 'Two sides are equal', 'All three are equal'],
      correct: 'All three are different',
      reinforce: 'sides',
      right: "That's correct! All three sides are different.",
      wrong: LEARNING_COPY.feedback.lengths,
    } },
  { id: 'L06', kind: 'discover', triangle: SCALENE_546, keep: true,
    show: { sideLabels: true }, tones: ['orange', 'green', 'purple'],
    badge: SHAPE_NAMES.scalene, tone: 'scalene', cues: { highlight: 'three unequal sides', name: 'scalene triangle' },
    narration: 'A triangle with three unequal sides is called a scalene triangle.', focus: 'scalene' },
  { id: 'L07', kind: 'drag', triangle: SCALENE_546, keep: true, goal: 'isosceles', hintVertex: 0,
    show: { sideLabels: true, ticks: true },
    narration: 'What if two sides of this triangle were equal?', instruction: 'Drag any vertex to make two sides equal.',
    success: { narration: 'Great job! Now two sides are equal.', praise: 'Great job!' },
    assisted: { explain: 'I moved this vertex until two sides had the same length.', narration: 'Now two sides are equal.' } },
  { id: 'L08', kind: 'discover', triangle: { sides: [5, 6, 5] }, keep: true, requires: 'isosceles',
    show: { sideLabels: true, ticks: true }, highlightEqual: true,
    badge: SHAPE_NAMES.isosceles, tone: 'isosceles', cues: { highlight: 'exactly two equal sides', name: 'isosceles triangle' },
    narration: 'A triangle with exactly two equal sides is called an isosceles triangle.', focus: 'exactly two' },
  { id: 'L09', kind: 'drag', triangle: { pts: [[2.65, 4.24], [0, 0], [5.3, 0]] }, keep: true, requires: 'isosceles', goal: 'equilateral', hintVertex: 0,
    show: { sideLabels: true, ticks: true },
    narration: ['What if all three sides of the triangle were equal?', "Let's find out."],
    instruction: 'Drag a vertex to make all three sides equal.',
    success: { narration: 'Amazing work! All three sides are equal.', praise: 'Amazing work!' },
    assisted: { explain: 'I moved this vertex until all three sides had the same length.', narration: 'Now all three sides are equal.' } },
  { id: 'L10', kind: 'discover', triangle: { sides: [5, 5, 5] }, keep: true, requires: 'equilateral',
    show: { sideLabels: true, ticks: true }, highlightEqual: true,
    badge: SHAPE_NAMES.equilateral, tone: 'equilateral', cues: { highlight: 'all three sides equal', name: 'equilateral triangle' },
    narration: 'A triangle with all three sides equal is called an equilateral triangle.', focus: 'all three sides equal' },

  /* ---- Recall and checkpoints on sides ---- */
  { id: 'R01', kind: 'recall', layout: 'wide', by: 'sides',
    figures: [
      { spec: { sides: [5, 6, 4] }, name: SHAPE_TAGS.scalene, tone: 'scalene', cue: 'scalene' },
      { spec: { sides: [5, 6, 5] }, name: SHAPE_TAGS.isosceles, tone: 'isosceles', cue: 'isosceles' },
      { spec: { sides: [5, 5, 5] }, name: SHAPE_TAGS.equilateral, tone: 'equilateral', cue: 'equilateral' },
    ],
    narration: 'Based on the lengths of its sides, a triangle can be scalene, isosceles or equilateral.' },
  // An inspection board: every triangle is on view at once, in an order that never lines up with the trays.
  { id: 'CFU01', kind: 'sort',
    narration: 'Sort the triangles.',
    // Bench order: no card stands over its own tray (scalene | isosceles | equilateral below).
    cards: [
      { id: 'A', spec: { sides: [5, 7, 5] }, answer: 'isosceles' },
      { id: 'B', spec: { sides: [3, 5, 6] }, answer: 'scalene' },
      { id: 'C', spec: { sides: [6, 6, 6] }, answer: 'equilateral' },
      { id: 'D', spec: { sides: [6, 4, 6] }, answer: 'isosceles' },
    ],
    bins: [{ id: 'scalene', label: SHAPE_TAGS.scalene }, { id: 'isosceles', label: SHAPE_TAGS.isosceles }, { id: 'equilateral', label: SHAPE_TAGS.equilateral }],
    wrong: LEARNING_COPY.feedback.lengths,
    success: 'Great job! You sorted all the triangles.' },
  { id: 'CFU02', kind: 'drag', triangle: SCALENE_546, fresh: true, goal: 'isosceles', hintVertex: 0, hintAfterMs: 20000,
    show: { sideLabels: true, ticks: true },
    narration: 'Drag any vertex to make this an isosceles triangle.',
    success: { badge: SHAPE_NAMES.isosceles, tone: 'isosceles', narration: 'Great! This triangle is isosceles.', highlightEqual: true, name: 'isosceles' },
    assisted: { explain: 'I moved this vertex until two sides had the same length.', narration: 'Two equal sides make it isosceles.' } },

  /* ---- From sides to angles ---- */
  // A callback to the three kinds by sides (lengths only, no angle marks); then "But what about their angles?",
  // the camera moves into the first and a "?" appears in each of its corners.
  { id: 'T01', kind: 'bridgeAngles', layout: 'wide',
    figures: [{ spec: EQUILATERAL_5 }, { spec: { sides: [3.5, 6.5, 4] } }, { spec: { pts: [[0, 4], [0, 0], [4, 0]] } }],
    next: { triangle: EQUILATERAL_5, layout: 'center', zoom: 1.2 },
    narration: ['We learnt about the types of triangles based on their sides.', 'But what about their angles?'] },

  /* ---- Angles ---- */
  { id: 'L11', kind: 'measureAngles', zoom: 1.2, triangle: EQUILATERAL_5, keep: true, questionMarks: true,
    narration: "Let's measure them." },
  { id: 'L12', kind: 'question', triangle: EQUILATERAL_5, keep: true, layout: 'stack',
    show: { angleArcs: true, angleLabels: true },
    question: {
      prompt: 'What do you notice about the angles?',
      options: ['All are acute angles', 'One angle is right angle', 'One angle is obtuse angle'],
      correct: 'All are acute angles',
      reinforce: 'angles',
      right: LEARNING_COPY.feedback.correct,
      wrong: LEARNING_COPY.feedback.angles,
    } },
  { id: 'L13', kind: 'compare90', triangle: EQUILATERAL_5, keep: true,
    show: { angleArcs: true, angleLabels: true },
    narration: 'All three angles are less than 90°. So they are acute angles.', focus: 'less than 90°' },
  { id: 'L14', kind: 'discover', triangle: EQUILATERAL_5, keep: true, requires: 'acute',
    show: { angleArcs: true, angleLabels: true }, highlightAngles: [0, 1, 2],
    badge: SHAPE_NAMES.acute, tone: 'acute', cues: { highlight: '3 acute angles', name: 'acute-angled triangle' },
    narration: 'A triangle which has 3 acute angles is called an acute-angled triangle.', focus: 'acute-angled' },
  // The same triangle the learner has been looking at: its angles change only under the learner's own drag.
  { id: 'L15', kind: 'drag', triangle: EQUILATERAL_5, keep: true, requires: 'acute', goal: 'right', hintVertex: 0,
    show: { angleArcs: true, angleLabels: true, square: true },
    narration: 'Can you make one angle exactly 90°?', instruction: 'Drag a vertex; angles change live.',
    success: { narration: 'Great job! You made a 90° angle.', praise: 'Great job!' },
    assisted: { explain: 'I moved this vertex until one corner became a square corner.', narration: 'Now one angle is 90°.' } },
  { id: 'L16', kind: 'discover', triangle: { angles: [55, 90, 35], base: 5 }, keep: true, requires: 'right',
    show: { angleArcs: true, angleLabels: true, square: true }, highlightAngles: 'right',
    badge: SHAPE_NAMES.right, tone: 'right', cues: { highlight: 'one angle equal to 90°', name: 'right-angled triangle' },
    narration: 'A triangle with one angle equal to 90° is called a right-angled triangle.', focus: 'right-angled' },
  { id: 'L17', kind: 'drag', triangle: { angles: [55, 90, 35], base: 5 }, keep: true, requires: 'right', goal: 'obtuse', hintVertex: 0,
    show: { angleArcs: true, angleLabels: true, square: true },
    narration: 'What if one of the angles was obtuse?', instruction: 'Drag any vertex to make any angle obtuse.',
    success: { narration: 'Great job! That angle is greater than 90°.', praise: 'Great job!' },
    assisted: { explain: 'I moved this vertex until one corner opened wider than 90°.', narration: 'Now one angle is greater than 90°.' } },
  { id: 'L18', kind: 'discover', triangle: { angles: [110, 40, 30], base: 7 }, keep: true, requires: 'obtuse',
    show: { angleArcs: true, angleLabels: true }, highlightAngles: 'obtuse',
    badge: SHAPE_NAMES.obtuse, tone: 'obtuse', cues: { highlight: 'greater than 90°', name: 'obtuse-angled triangle' },
    narration: 'A triangle with one angle greater than 90° is called an obtuse-angled triangle.', focus: 'greater than 90°' },

  /* ---- Recall and checkpoints on angles ---- */
  { id: 'R02', kind: 'recall', layout: 'wide', by: 'angles',
    figures: [
      { spec: { angles: [65, 70, 45], base: 5 }, name: SHAPE_TAGS.acute, tone: 'acute', cue: 'acute-angled' },
      { spec: { angles: [60, 90, 30], base: 4 }, name: SHAPE_TAGS.right, tone: 'right', cue: 'right-angled' },
      { spec: { angles: [110, 40, 30], base: 6 }, name: SHAPE_TAGS.obtuse, tone: 'obtuse', cue: 'obtuse-angled' },
    ],
    narration: 'Based on its angles, a triangle can be acute-angled, right-angled or obtuse-angled.' },
  { id: 'CFU03', kind: 'multi',
    narration: 'Which of these are acute-angled triangles?',
    cards: [
      { id: 'A', spec: { angles: [60, 50, 70], base: 5 } },
      { id: 'B', spec: { angles: [90, 40, 50], base: 6 } },
      { id: 'C', spec: { angles: [100, 40, 40], base: 6 } },
      { id: 'D', spec: { angles: [60, 60, 60], base: 5 } },
    ],
    correct: ['A', 'D'],
    wrong: 'Not quite. An acute-angled triangle has all three angles less than 90°.',
    success: "That's correct! These two have only acute angles." },
  { id: 'CFU04', kind: 'drag', triangle: { angles: [70, 60, 50], base: 5.6 }, fresh: true, goal: 'right', hintVertex: 0, hintAfterMs: 20000,
    show: { angleArcs: true, angleLabels: true, square: true },
    narration: 'Drag any vertex to make this a right-angled triangle.',
    success: { badge: SHAPE_NAMES.right, tone: 'right', narration: "That's correct! A triangle with one 90° angle is a right-angled triangle.", highlightAngles: 'right', name: 'right-angled triangle' },
    assisted: { explain: 'I moved this vertex until one corner became a square corner.', narration: 'One 90° angle makes it right-angled.' } },

  /* ---- Both ---- */
  // A fresh triangle on the left, the answers on the right: sides first (angles hidden), then its angles.
  // The chosen answer stays and the others leave; at L21 the two answers move under the shape as its tags.
  { id: 'L19', kind: 'classify', triangle: RIGHT_ISOSCELES, fresh: true, layout: 'classic', step: 'sides',
    show: { sideLabels: true, ticks: true },
    question: {
      prompt: 'What type of triangle is this by its sides?',
      options: ['Scalene', 'Isosceles', 'Equilateral'],
      correct: 'Isosceles',
      reinforce: 'equalSides',
      right: "That's correct! Two sides are equal.",
      wrong: LEARNING_COPY.feedback.lengths,
    } },
  { id: 'L20', kind: 'classify', triangle: RIGHT_ISOSCELES, keep: true, layout: 'classic', step: 'angles',
    show: { sideLabels: true, ticks: true, angleLabels: true, angleArcs: true, square: true },
    question: {
      prompt: 'What type is this triangle by its angles?',
      options: ['Acute-Angled', 'Right-Angled', 'Obtuse-Angled'],
      correct: 'Right-Angled',
      reinforce: 'rightAngle',
      right: "That's correct! One angle is 90°.",
      wrong: LEARNING_COPY.feedback.angles,
    } },
  { id: 'L21', kind: 'dualTags', layout: 'center', triangle: RIGHT_ISOSCELES, keep: true,
    show: { sideLabels: true, ticks: true, angleLabels: true, angleArcs: true, square: true },
    tags: [{ text: SHAPE_TAGS.isosceles, tone: 'isosceles', by: 'sides' }, { text: SHAPE_TAGS.right, tone: 'right', by: 'angles' }],
    cues: { sides: 'isosceles', angles: 'right-angled' },
    narration: 'This triangle is both isosceles and right-angled.', focus: 'both' },
  { id: 'L22', kind: 'dualTags', layout: 'center', triangle: RIGHT_ISOSCELES, keep: true,
    show: { sideLabels: true, ticks: true, angleLabels: true, angleArcs: true, square: true },
    tags: [{ text: SHAPE_TAGS.isosceles, tone: 'isosceles', by: 'sides' }, { text: SHAPE_TAGS.right, tone: 'right', by: 'angles' }],
    cues: { sides: 'sides', angles: 'angles' },
    narration: 'So a triangle can be classified by both its sides and its angles.', focus: 'both its sides and its angles' },

  /* ---- Checkpoints on both ---- */
  { id: 'CFU05', kind: 'classify', triangle: { sides: [4, 7.5, 5.1] }, fresh: true, layout: 'classic', step: 'both',
    show: { sideLabels: true },
    narration: 'Classify the triangle.',
    questions: [
      { prompt: 'What type of triangle is this by its sides?', options: ['Scalene', 'Isosceles', 'Equilateral'], correct: 'Scalene', reinforce: 'sides', right: LEARNING_COPY.feedback.correct, wrong: LEARNING_COPY.feedback.lengths },
      { prompt: 'What type is this triangle by its angles?', options: ['Acute-Angled', 'Right-Angled', 'Obtuse-Angled'], correct: 'Obtuse-Angled', reinforce: 'obtuseAngle', right: LEARNING_COPY.feedback.correct, wrong: LEARNING_COPY.feedback.angles, reveal: { angleLabels: true, angleArcs: true } },
    ],
    tags: [{ text: SHAPE_TAGS.scalene, tone: 'scalene', by: 'sides' }, { text: SHAPE_TAGS.obtuse, tone: 'obtuse', by: 'angles' }],
    success: { narration: 'Correct! This triangle is scalene and obtuse-angled.', cues: { sides: 'scalene', angles: 'obtuse-angled' } } },
  // Two triangles, four tags: each triangle takes one tag for its sides and one for its angles.
  { id: 'CFU06', kind: 'label',
    narration: 'Label each triangle by its sides and its angles.',
    shapes: [
      { id: 'P', spec: { pts: [[0, 3], [0, 0], [4, 0]] }, answers: ['scalene', 'right'] },
      { id: 'Q', spec: { angles: [120, 30, 30], base: 6.9 }, answers: ['isosceles', 'obtuse'] },
    ],
    tags: [
      { id: 'scalene', text: SHAPE_TAGS.scalene, by: 'sides' },
      { id: 'isosceles', text: SHAPE_TAGS.isosceles, by: 'sides' },
      { id: 'right', text: SHAPE_TAGS.right, by: 'angles' },
      { id: 'obtuse', text: SHAPE_TAGS.obtuse, by: 'angles' },
    ],
    wrong: LEARNING_COPY.feedback.both,
    success: { narration: 'You can classify triangles by sides and angles!', praise: 'Great job!' } },

  /* ---- To the bridge ---- */
  // The lesson hands over to the game: the bridge on the blueprint is built from the triangles just learned.
  /* ---- What we learned (the recap the other lessons end with) ---- */
  { id: 'RECAP', kind: 'recap',
    narration: "Let's summarise what we learned.",
    items: [
      { name: 'Scalene', tone: 'scalene', text: 'All sides are different.', spec: { sides: [5, 6, 4] }, labels: 'sides' },
      { name: 'Isosceles', tone: 'isosceles', text: 'Two sides are equal.', spec: { sides: [5, 6, 5] }, labels: 'sides' },
      { name: 'Equilateral', tone: 'equilateral', text: 'All three sides are equal.', spec: { sides: [5, 5, 5] }, labels: 'sides' },
      // All three angles different, so it is not mistaken for the equilateral card above it.
      { name: 'Acute-angled', tone: 'acute', text: 'All angles are less than 90°.', spec: { angles: [65, 70, 45], base: 5 }, labels: 'angles' },
      { name: 'Right-angled', tone: 'right', text: 'One angle is 90°.', spec: { angles: [60, 90, 30], base: 4 }, labels: 'angles' },
      { name: 'Obtuse-angled', tone: 'obtuse', text: 'One angle is greater than 90°.', spec: { angles: [120, 30, 30], base: 6 }, labels: 'angles' },
    ],
    closing: 'A triangle can be classified by both its sides and its angles.' },
  { id: 'SUMMARY', kind: 'handoff',
    narration: ['Bridges are built from triangle frames.', "Now you know them all. Let's build the bridge!"],
    cta: 'Build the bridge' },
]);

/** Every line the lesson speaks, in order (tools/vo records a clip for each; the player looks clips up by text). */
export const SPOKEN_LINES = Object.freeze((() => {
  const out = [];
  const add = (t) => {
    if (Array.isArray(t)) { t.forEach(add); return; }
    if (typeof t === 'string' && t.trim()) out.push(t.replace(/\s+/g, ' ').trim());
  };
  for (const s of LEARNING_SCREENS) {
    add(s.narration); add(s.instruction);
    for (const q of [s.question, ...(s.questions ?? [])].filter(Boolean)) { add(q.prompt); add(q.right); add(q.wrong); }
    if (typeof s.success === 'string') add(s.success); else add(s.success?.narration);
    add(s.assisted?.explain); add(s.assisted?.narration); add(s.wrong);
    add((s.items ?? []).map((item) => `${item.name}. ${item.text}`)); add(s.closing);
  }
  add(Object.values(LEARNING_COPY.feedback));
  add(LEARNING_COPY.beaver.enter); add(LEARNING_COPY.beaver.leave); add(LEARNING_COPY.beaver.wrapUp);
  return [...new Set(out)];
})());
