import { DEBUG_MODE } from '../config.js';
import { createSequenceScope, wait, isAbortError } from '../core/motion.js';
import { createWorkshopBoard, BOARD } from '../learning/workshop-board.js';
import { holdWidgetImages } from '../learning/workshop-widgets.js';
import { createTriangleCanvas } from '../learning/triangle-canvas.js';
import { createLearningFlow } from '../learning/learning-flow.js';
import { createDebugPanel } from '../learning/debug-panel.js';
import { LEARNING_COPY } from '../learning/learning-content.js';

/**
 * The Triangle Workshop: after the opening on the site (js/screens/intro-screen.js) the site gives way to the
 * worktable, the blueprint unrolls with "Let's take a closer look!" and the lesson runs on it (js/learning/). When
 * "Build the bridge" is pressed the sheet and the table fade and the site comes straight back, the camera pulling
 * out over it; the scene carries on (`learningNext`: the crane's how-to-play in the game). One lesson, the same in
 * the game and on its own (bug sheet L-02).
 *
 * `progress` (js/learning/progress-store.js) keeps the screen the learner is on, so a reload carries on there; the
 * screen opens on a saved screen when given one (`enter({ lesson })`), straight on the table.
 *
 * URL options: ?lesson=L07 begins at that screen; ?qa=1 exposes window.__learning for the play-through;
 * ?debug=1 or ?dev=1 adds the review panel (the D key shows and hides it then; never without one of them).
 */
export function createLearningScreen({ els, audio, voice, camera, triangles, feedback, builder, fx, gameState, screenManager, progress = null, learningNext = 'how-to-play' }) {
  const scope = createSequenceScope();
  const params = new URLSearchParams(location.search);
  const startLesson = params.get('lesson');
  const qa = params.get('qa') === '1' || DEBUG_MODE;
  const debug = params.get('debug') === '1' || params.get('dev') === '1';          // the review aid: screen list, Back / Next, no auto-advance
  let board = null;
  let canvas = null;
  let flow = null;
  let debugPanel = null;
  let onKey = null;
  let backdrop = null;

  /** The world cross-fades to the worktable: the canal, crane and yard go, the table comes. */
  async function enterWorkshop({ settle = false } = {}) {
    els.crane.classList.add('is-away');
    els.platform.classList.add('is-away');
    if (backdrop) return;
    backdrop = new Image();
    backdrop.className = 'learning-backdrop';
    backdrop.src = BOARD.backdrop;
    backdrop.alt = '';
    backdrop.draggable = false;
    els.workshop.prepend(backdrop);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (settle) backdrop.classList.add('is-settling');
    backdrop.classList.add('is-on');
    await wait(settle ? 1200 : 900, scope.signal);
  }
  /** The lesson is done: the sheet and the table fade off the site, which is back under them (crane, yard, cab). */
  async function leaveWorkshop(signal) {
    els.crane.classList.remove('is-away');
    els.platform.classList.remove('is-away');
    builder.show();
    triangles.showIntroPile();
    const fading = [board?.root, backdrop].filter(Boolean).map((el) => el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 800, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => {}));
    await camera.focus({ x: 960, y: 560, scale: 1.12, duration: 0 }).catch(() => {});
    camera.reset(1400, signal).catch(() => {});
    await Promise.all(fading);
    board?.destroy();
    board = null;
    canvas = null;
    backdrop?.remove();
    backdrop = null;
  }

  async function run(resumeAt = null) {
    const { signal } = scope;
    const lessonStart = resumeAt ?? startLesson;
    try {
      camera.reset(600).catch(() => {});
      builder.show();
      await triangles.clearIntroPile();                         // the yard empties as the scene changes
      builder.hide();                                           // he climbs down from the cab...
      audio.setMusicMode?.('workshop');                         // softer music under the narration
      board = createWorkshopBoard({ hostEl: els.workshop, voice, audio });
      board.root.classList.add('is-lowered');
      canvas = createTriangleCanvas({ host: board.stageEl, width: BOARD.canvas.width, height: BOARD.canvas.height, audio });
      // ...the site gives way to the worktable, the rolled blueprint lies there and unrolls.
      await enterWorkshop({ settle: !lessonStart });
      board.ready();
      await board.rise({ signal });
      // I05: the last line of the opening, on the sheet (a resumed or review jump goes straight to its screen).
      if (!lessonStart) {
        await board.narrate(LEARNING_COPY.intro[LEARNING_COPY.intro.length - 1]).finished;
        await wait(200, signal);
      }
      flow = createLearningFlow({ board, canvas, audio, fx, gameState, qa, manual: debug });
      flow.onChange(() => { if (flow?.current) progress?.save({ stage: 'lesson', lesson: flow.current.id }); });
      if (debug) {
        debugPanel = createDebugPanel({ hostEl: els.hud, flow });
        // The review aid only: the D key shows / hides the screen list with Back and Next.
        onKey = (event) => {
          if (event.key !== 'd' && event.key !== 'D') return;
          if (event.target && /input|textarea|select/i.test(event.target.tagName)) return;
          if (debugPanel) { debugPanel.destroy(); debugPanel = null; flow?.setManual(false); }
          else if (flow) { debugPanel = createDebugPanel({ hostEl: els.hud, flow }); flow.setManual(true); }
        };
        window.addEventListener('keydown', onKey);
      }
      const completed = await flow.run(lessonStart);
      if (!completed) return;
      // "Build the bridge": the lesson is done; a reload now goes on to the crane.
      progress?.save({ stage: 'crane', task: 0 });
      audio.setMusicMode?.('site');
      await leaveWorkshop(signal);
      builder.cheer();
      await wait(900, signal);
      if (screenManager.currentName === 'learning') screenManager.go(learningNext);
    } catch (error) {
      if (!isAbortError(error)) console.error('[learning]', error);
    }
  }

  return {
    /** `lesson`: open on that screen (a saved place). */
    async enter(payload) {
      holdWidgetImages();
      run(payload?.lesson ?? null);
    },
    async exit() {
      scope.cancel();
      flow?.stop();
      flow = null;
      debugPanel?.destroy();
      debugPanel = null;
      if (onKey) { window.removeEventListener('keydown', onKey); onKey = null; }
      board?.destroy();
      board = null;
      canvas = null;
      audio.setMusicMode?.('site');
      backdrop?.remove();
      backdrop = null;
      els.crane.classList.remove('is-away');
      els.platform.classList.remove('is-away');
      builder.show();
      await feedback.hideBubble();
      if (!triangles.pileItems().length) triangles.showIntroPile();
      voice.stop();
    },
  };
}
