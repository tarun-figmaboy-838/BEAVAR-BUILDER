/**
 * Every learner-facing string. All wording comes from the source deck
 * ("Untitled presentation.pdf", pages 3-19); nothing academic is invented here.
 */
export const COPY = Object.freeze({
  title: {
    eyebrow: 'TRIANGLES',
    headline: 'BRIDGE BUILDER',
    subline: 'Help the builder choose the right frames.',
    start: 'Start',
  },
  screens: {
    howToPlay: {
      code: 'G0.3',
      title: 'How to Play',
      intro: 'Use the crane to pick the triangle we need and place it on the bridge.',
      steps: ['Move the crane', 'Pick the triangle', 'Place it on the bridge'],
      cta: "Let's do a practice round first!",
    },
  },
  /** The opening (js/screens/intro-screen.js): the operator in his cab tells the job, then how to play. */
  opening: Object.freeze([
    "We've got a bridge to build!",
    "We'll use these triangular frames to build it.",
  ]),
  builderName: 'Builder',
  completion: {
    banner: 'Excellent work! Our bridge is complete.',
    headline: 'BRIDGE BUILT!',
    subline: 'Great work, Engineer!',
    builderLine: 'The bridge is complete! Now the people of both towns can visit each other!',
    badge: 'AMAZING JOB!',
    replay: 'Build it again',
  },
  controls: {
    title: 'CRANE CONTROLS',
    pick: 'PICK',
    drop: 'DROP',
    /** What a screen reader says for each control: the keys by what they do to the hook, the action by its state. */
    aria: {
      region: 'Crane controls',
      pad: 'Move the hook',
      up: 'Raise the hook',
      down: 'Lower the hook',
      left: 'Move the hook left',
      right: 'Move the hook right',
      pick: 'Pick up the frame under the hook',
      pickOff: 'Pick up a frame: first move the hook over a frame and lower it',
      drop: 'Place the frame on the bridge',
      dropReady: 'Drop the frame on the glowing spot',
      keyboard: 'Keyboard: the arrow keys or W, A, S, D move the hook. Space picks up or drops.',
    },
  },
  /** One short line for the step the learner is on. It appears on the task strip only when they have stayed on a
   *  step for a while, or pressed the action button before it could do anything. */
  hints: {
    position: 'Move the hook over a frame.',
    lower: 'Lower the hook onto the frame.',
    raise: 'Raise the hook above the frame.',
    pick: 'Press PICK to lift this frame.',
    align: 'Move the frame over the glowing spot.',
    lowerFrame: 'Lower the frame onto the glowing spot.',
    drop: 'Press DROP to place the frame.',
    missedSpot: 'Splash! Drop it on the glowing spot.',
  },
  feedback: {
    correct: 'Great choice!',
    incorrect: 'That frame does not fit.',
    /** Why a frame is not the one asked for, by shape name (the names of the lesson's recap): what this frame is… */
    observe: {
      equilateral: 'This is an equilateral triangle.',
      isosceles: 'This is an isosceles triangle.',
      scalene: 'This is a scalene triangle.',
      acute: 'This is an acute-angled triangle.',
      right: 'This is a right-angled triangle.',
      obtuse: 'This is an obtuse-angled triangle.',
    },
    /** …and what the task needs (by the kind it asks for). */
    need: {
      isosceles: 'We need an isosceles triangle.',
      equilateral: 'We need an equilateral triangle.',
      scalene: 'We need a scalene triangle.',
      acute: 'We need an acute-angled triangle.',
      right: 'We need a right-angled triangle.',
      obtuse: 'We need an obtuse-angled triangle.',
    },
  },
  frames: {
    /** A frame's accessible description: its place in the row and the measurements written on it. */
    describe: (number, evidence) => `Frame ${number}: ${evidence.property === 'sides' ? 'sides' : 'angles'} ${evidence.labels.slice(0, 2).join(', ')} and ${evidence.labels[2]}`,
  },
  progress: (current, total) => `Task ${current} of ${total}`,
});
