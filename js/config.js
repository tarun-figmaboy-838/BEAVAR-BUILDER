/** Flip to true for the development overlay, categorised logging and the window.__bridgeGame test hooks. */
export const DEBUG_MODE = false;

export const GAME_VERSION = '1.0.0';

/**
 * Draft, switched off: the drone flight over the canal town after Start (js/screens/drone-intro.js,
 * shots in assets/images/drone/). true plays it again; false goes straight from Start to the story.
 */
export const DRONE_INTRO = false;

/** TEMPORARY (review aid): a "Skip to end" button that builds the whole bridge and jumps to the ending. Set false to remove. */
export const SKIP_TO_END_BUTTON = true;

/**
 * ?dev=1 in the URL: the developer tools, hidden from players. A panel at the foot of the stage jumps to any screen or
 * task (Back / Next step through the six tasks), "Skip to end" builds the bridge and plays the ending, and the
 * Triangle Workshop gets its screen list (the same as its ?debug=1). Add &task=3 to open straight on task 3 after Play.
 */
export const DEV_MODE = typeof location !== 'undefined' && new URLSearchParams(location.search).get('dev') === '1';


/**
 * The Triangle Workshop (js/learning/): after "Your help is needed" the operator takes the learner into his
 * workshop on the yard to explore triangles before the crane game. false skips straight to "How to play".
 */
export const LEARNING_SECTION = true;
