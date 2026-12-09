import { DEBUG_MODE } from '../config.js';
import { createSequenceScope, wait, isAbortError } from '../core/motion.js';
import { createWorkshopBoard, BOARD } from '../learning/workshop-board.js';
import { createTriangleCanvas } from '../learning/triangle-canvas.js';
import { createLearningFlow } from '../learning/learning-flow.js';
import { createDebugPanel } from '../learning/debug-panel.js';
import { playWorkshopIntro, playWorkshopOutro } from '../learning/workshop-intro.js';
import { LEARNING_COPY } from '../learning/learning-content.js';

/**
 * The Triangle Workshop: the crew's huddle, the drone up to the site's worktable, a blueprint unrolls and the
 * lesson runs on it (js/learning/). At the end the blueprint rolls up, the drone comes back down to the huddle,
 * the builder says the plan is ready and it is time to build, and the drone flies on to the bridge: the site
 * comes back and the camera pulls out over it; the scene carries on (`learningNext`). Same page, same scene.
 *
 * URL options: ?lesson=L07 begins at that screen; ?qa=1 exposes window.__learning for the play-through;
 * ?debug=1 (or the D key) adds the review panel.
 */
export function createLearningScreen({ els, audio, voice, camera, triangles, feedback, builder, fx, gameState, screenManager, learningNext = 'how-to-play' }) {
  const scope = createSequenceScope();
  const params = new URLSearchParams(location.search);
  const startLesson = params.get('lesson');
  const qa = params.get('qa') === '1' || DEBUG_MODE;
  const debug = params.get('debug') === '1' || params.get('dev') === '1';          // TEMPORARY review aid: screen list, Back / Next, no auto-advance
  let board = null;
  let canvas = null;
  let flow = null;
  let debugPanel = null;
  let onKey = null;
  let backdrop = null;

  /** The world cross-fades to the worktable: the canal, crane and yard go, the table comes. */
  async function enterWorkshop({ settle = false, under = false } = {}) {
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
    // Under the cutscene the table is simply there (the cutscene fades off it; after the drone arc the camera
    // also settles onto it); a review jump cross-fades it in.
    if (under) backdrop.classList.add('is-under');
    if (settle) backdrop.classList.add('is-settling');
    backdrop.classList.add('is-on');
    await wait(settle ? 1200 : 900, scope.signal);
  }
  /** Under the outro's huddle: the table goes, the site comes back (crane, yard, its frames), the camera close
   *  on the bridge, ready to pull out. */
  async function backToSite() {
    board?.destroy();
    board = null;
    canvas = null;
    backdrop?.remove();
    backdrop = null;
    els.crane.classList.remove('is-away');
    els.platform.classList.remove('is-away');
    builder.show();
    triangles.showIntroPile();
    await camera.focus({ x: 960, y: 580, scale: 1.7, duration: 0 }).catch(() => {});
  }

  async function run() {
    try {
      camera.reset(600).catch(() => {});
      builder.show();
      await triangles.clearIntroPile();                         // the yard empties as the scene changes
      builder.hide();                                           // he climbs down from the cab...
      audio.setMusicMode?.('workshop');                         // softer music under the narration
      board = createWorkshopBoard({ hostEl: els.workshop, voice, audio });
      board.root.classList.add('is-lowered');
      canvas = createTriangleCanvas({ host: board.stageEl, width: BOARD.canvas.width, height: BOARD.canvas.height, audio });
      if (startLesson) {
        await enterWorkshop();                                  // a review jump: straight to the table
        board.ready();
      } else {
        // ...the crew talk the plan through at the worktable, the camera flies up over them to the table top,
        // and the rolled blueprint lies there, ready (js/learning/workshop-intro.js). The crane and the yard
        // leave as the cutscene comes in, so nothing of the site hangs over it.
        els.crane.classList.add('is-away');
        els.platform.classList.add('is-away');
        await playWorkshopIntro({
          hostEl: els.workshop, audio, signal: scope.signal,
          lines: LEARNING_COPY.huddle,
          say: async (text, options) => {
            const line = feedback.showBubble(text, options);
            await line.finished;
            await feedback.hideBubble();
          },
          hush: () => { voice.stop(); feedback.hideBubble({ instant: true }); },
          onOverhead: async ({ settle }) => {
            await enterWorkshop({ settle, under: true });
            board.ready();
            await wait(settle ? 450 : 200, scope.signal);
          },
        });
      }
      await board.rise({ signal: scope.signal });                // the blueprint unrolls across the table
      flow = createLearningFlow({ board, canvas, audio, fx, gameState, qa, manual: debug });
      if (debug) debugPanel = createDebugPanel({ hostEl: els.hud, flow });
      // TEMPORARY review aid: the D key shows / hides the screen list with Back and Next (same as ?debug=1).
      onKey = (event) => {
        if (event.key !== 'd' && event.key !== 'D') return;
        if (event.target && /input|textarea|select/i.test(event.target.tagName)) return;
        if (debugPanel) { debugPanel.destroy(); debugPanel = null; flow?.setManual(false); }
        else if (flow) { debugPanel = createDebugPanel({ hostEl: els.hud, flow }); flow.setManual(true); }
      };
      window.addEventListener('keydown', onKey);
      const completed = await flow.run(startLesson);
      if (!completed) return;
      // The plan is done: the sheet stays open on the table; the drone comes back down to the crew's huddle,
      // the builder says it is time to build, and the drone flies on to the bridge: the site comes back under it
      // and the camera pulls out over the bridge (js/learning/workshop-intro.js).
      await wait(200, scope.signal);
      await board.lower({ signal: scope.signal });
      await playWorkshopOutro({
        hostEl: els.stage, beforeEl: els.hud, tableEl: backdrop, audio, signal: scope.signal,
        line: LEARNING_COPY.beaver.wrapUp,
        say: async (text, options) => {
          const line = feedback.showBubble(text, options);
          await line.finished;
          await feedback.hideBubble();
        },
        hush: () => { voice.stop(); feedback.hideBubble({ instant: true }); },
        onCovered: backToSite,
        onSite: () => {
          audio.setMusicMode?.('site');
          camera.reset(1800, scope.signal).catch(() => {});
        },
      });
      builder.cheer();
      await wait(1400, scope.signal);
      if (screenManager.currentName === 'learning') screenManager.go(learningNext);
    } catch (error) {
      if (!isAbortError(error)) console.error('[learning]', error);
    }
  }

  return {
    async enter() {
      run();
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
