import { DEBUG_MODE, SKIP_TO_END_BUTTON, LEARNING_SECTION, DEV_MODE } from './config.js';
import { STAGE } from './data/layout.js';
import { LEVELS } from './data/levels.js';
import { createGameState } from './core/game-state.js';
import { createGameLoop } from './core/game-loop.js';
import { preloadImages } from './core/asset-loader.js';
import { createAudioManager } from './core/audio-manager.js';
import { createVoiceManager } from './core/voice-manager.js';
import { createCameraController } from './core/camera-controller.js';
import { createInputManager } from './core/input-manager.js';
import { createScreenManager } from './core/screen-manager.js';
import { createDebugOverlay } from './core/debug-overlay.js';
import { buildCraneDom, createCraneController } from './gameplay/crane-controller.js';
import { createClawController } from './gameplay/claw-controller.js';
import { createTriangleController } from './gameplay/triangle-controller.js';
import { createBridgeController } from './gameplay/bridge-controller.js';
import { createPlacementController } from './gameplay/placement-controller.js';
import { createFeedbackController } from './gameplay/feedback-controller.js';
import { createConstructionFx } from './gameplay/construction-fx.js';
import { createLevelEngine } from './gameplay/level-engine.js';
import { buildEnvironment } from './gameplay/environment.js';
import { buildWildlife } from './gameplay/wildlife.js';
import { createBuilderCharacter, BUILDER_FRAME_SOURCES } from './gameplay/builder-character.js';
import { CRANE_RIG } from './data/layout.js';
import { createTitleScreen, TITLE_IMAGES } from './screens/title-screen.js';
import { TOWN_LIFE_IMAGES } from './gameplay/town-life.js';
import { STEEL_IMAGES } from './gameplay/svg-tubes.js';
import { createSiteCrew, CREW_IMAGES } from './gameplay/site-crew.js';
import { createIntroScreen } from './screens/intro-screen.js';
import { createHowToPlayScreen } from './screens/how-to-play-screen.js';
import { createGameplayScreen } from './screens/gameplay-screen.js';
import { createCompletionScreen } from './screens/completion-screen.js';
import { createLearningScreen } from './screens/learning-screen.js';
import { createProgressStore } from './learning/progress-store.js';
import { LEARNING_SCREENS } from './learning/learning-content.js';
import { BOARD } from './learning/workshop-board.js';
import { WIDGET_IMAGES } from './learning/workshop-widgets.js';

// The canal backdrop is the page's own <img> (the production build serves it as AVIF with a WebP
// fallback through <picture>), so boot waits on that element instead of fetching it a second time.
const CRITICAL_IMAGES = [
  ...TITLE_IMAGES,                 // the start screen: the site art, the logo, Play, the crew
  'assets/images/bridge/yard-platform-v2.png',
  'assets/images/ui/ctl-key-yellow.png',
  'assets/images/ui/ctl-action-orange.png',
  'assets/images/ui/ctl-action-green.png',
  'assets/images/ui/ctl-action-grey.png',
  'assets/images/ui/round-amber.png',
  'assets/images/ui/round-navy.png',
  'assets/images/bridge/pier-v2.png',
  'assets/images/bridge/deck-tile-v2.png',
  'assets/images/bridge/pier-front.png',
  CRANE_RIG.cabin.src,
  CRANE_RIG.cabin.frontSrc,
  CRANE_RIG.tower.mastSrc,
  CRANE_RIG.tower.baseSrc,
  CRANE_RIG.jibTile.src,
  CRANE_RIG.jibTip.src,
  ...BUILDER_FRAME_SOURCES,
  CRANE_RIG.trolley.src,
  'assets/images/crane-kit/jib-underside-v2.png',
  ...CRANE_RIG.claw.states.map((state) => state.src),
  'assets/images/crane-kit/cable-tile-v2.png',
  'assets/images/crane/bolt.png',
  'assets/images/fx/sparkle-cluster.png',
  'assets/images/fx/sparkle-big.png',
  'assets/images/fx/ripple-1.png',
  'assets/images/fx/ripple-2.png',
  ...STEEL_IMAGES,
].map((src) => ({ key: src, src }));

/** Not drawn before Play: fetched while the title plays; a screen that shows them waits for them when it opens
 *  (never for long: a stalled picture is let go after a retry, see preloadImages). */
const LATER_IMAGES = [
  ...CREW_IMAGES,
  ...TOWN_LIFE_IMAGES,
  ...(LEARNING_SECTION ? [BOARD.backdrop, ...WIDGET_IMAGES] : []),
].map((src) => ({ key: src, src }));

function queryElements() {
  const byId = (id) => document.getElementById(id);
  return {
    viewport: byId('viewport'), stage: byId('stage'), world: byId('world'), shake: byId('shake'),
    water: byId('water'), bridge: byId('bridge'), placed: byId('placed'), crew: byId('crew'), platform: byId('platform'),
    crane: byId('crane'), fx: byId('fx'), workshop: byId('workshop'), hud: byId('hud'), overlays: byId('overlays'),
    controls: byId('controls'), mute: byId('mute'), debug: byId('debug'), loader: byId('loader'),
  };
}

function whenImageReady(image, timeoutMs = 12000) {
  if (!image || (image.complete && image.naturalWidth)) return Promise.resolve();
  return new Promise((resolve) => {
    setTimeout(resolve, timeoutMs);          // a stalled backdrop never holds the game (it shows when it lands)
    image.addEventListener('load', resolve, { once: true });
    image.addEventListener('error', () => {
      console.error('[assets] required asset failed to load:', image.currentSrc || image.src);
      resolve();
    }, { once: true });
  });
}

let stageScale = 1;
/** A direction key is 112 stage px: on a small screen the controls grow so it stays about 44 CSS px across
 *  (never more than 1.3x: beyond that the pad would cover the yard's first frame). */
const KEY_STAGE_PX = 112;
const MIN_TARGET_CSS_PX = 44;
function fitStage(stageEl) {
  const scale = Math.min(window.innerWidth / STAGE.width, window.innerHeight / STAGE.height);
  stageScale = scale;
  stageEl.style.setProperty('--stage-scale', scale.toFixed(4));
  stageEl.style.setProperty('--control-boost', Math.min(1.3, Math.max(1, MIN_TARGET_CSS_PX / (KEY_STAGE_PX * scale))).toFixed(3));
}

/** Waits until no screen change is running (a jump made during one would be dropped). */
async function settled(screenManager) {
  while (screenManager.isTransitioning) await new Promise((resolve) => setTimeout(resolve, 50));
}

/** ?dev=1 (config SKIP_TO_END_BUTTON): build the whole bridge at once and play the ending. */
async function skipToEnd({ audio, voice, bridge, gameState, levelEngine, screenManager }) {
  if (screenManager.currentName === 'complete') return;
  audio.unlock();
  audio.startMusic();
  voice.unlock?.();
  voice.stop();
  await levelEngine.resetAll();
  for (const level of LEVELS) await bridge.constructStage(level.bridgeStage, { instant: true });
  gameState.update({ completed: true, bridgeProgress: LEVELS.length });
  await settled(screenManager);
  await screenManager.go('complete');
}

function wireSkipToEnd(context) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'dev-skip';
  button.textContent = 'Skip to end ⏭';
  let busy = false;
  button.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    try { await skipToEnd(context); } finally { busy = false; }
  });
  context.els.hud.appendChild(button);
}

/**
 * ?dev=1: the developer panel at the foot of the stage. The list jumps to a screen or a task; Back / Next step one
 * task. Tasks and the ending jump in place (the tasks before are built at once); the story screens reload the page
 * and open after Play (sound needs that first tap).
 */
const DEV_SCREENS = [
  ['title', 'Title'],
  ['intro', 'Opening'],
  ...(LEARNING_SECTION ? [['learning', 'Triangle Workshop']] : []),
  ['how-to-play', 'How to play'],
];
function wireDevPanel(context) {
  const { els, audio, voice, levelEngine, screenManager, gameState } = context;
  const params = new URLSearchParams(location.search);
  const task = Number(params.get('task'));
  if (task >= 1 && task <= LEVELS.length) levelEngine.startFrom(task - 1);

  const panel = document.createElement('div');
  panel.className = 'dev-panel';
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', 'Developer tools');
  const options = [
    ...DEV_SCREENS.map(([value, label]) => `<option value="screen:${value}">${label}</option>`),
    ...LEVELS.map((level, i) => `<option value="task:${i}">Task ${i + 1}: ${level.correctTriangleId}</option>`),
    '<option value="complete">Ending</option>',
  ];
  panel.innerHTML = `<span class="dev-panel__tag">DEV</span>
    <button type="button" class="dev-panel__btn" data-act="back" aria-label="Previous task">◀</button>
    <select class="dev-panel__select" aria-label="Jump to">${options.join('')}</select>
    <button type="button" class="dev-panel__btn" data-act="next" aria-label="Next task">▶</button>`;
  const select = panel.querySelector('select');
  const show = () => {
    const name = screenManager.currentName;
    select.value = name === 'gameplay' ? `task:${gameState.get().currentLevelIndex}` : name === 'complete' ? 'complete' : `screen:${name}`;
    panel.classList.toggle('is-raised', name === 'learning');          // above the workshop's own screen list
  };
  gameState.subscribe(show);

  let busy = false;
  const jump = async (value) => {
    if (busy || !value) return;
    busy = true;
    try {
      if (value.startsWith('screen:')) {
        const name = value.slice(7);
        const url = new URLSearchParams({ dev: '1' });
        if (name !== 'title') url.set('start', name);
        location.search = url.toString();
        return;
      }
      if (value === 'complete') { await skipToEnd(context); return; }
      const index = Number(value.slice(5));
      audio.unlock();
      voice.unlock?.();
      voice.stop();
      await settled(screenManager);
      await levelEngine.resetAll();
      levelEngine.startFrom(index);
      await screenManager.go('gameplay');
    } finally {
      busy = false;
      show();
    }
  };
  select.addEventListener('change', () => jump(select.value));
  const step = (delta) => {
    const now = screenManager.currentName === 'gameplay' ? gameState.get().currentLevelIndex : delta > 0 ? -1 : LEVELS.length;
    const index = now + delta;
    if (index >= 0 && index < LEVELS.length) jump(`task:${index}`);
  };
  panel.querySelector('[data-act="back"]').addEventListener('click', () => step(-1));
  panel.querySelector('[data-act="next"]').addEventListener('click', () => step(1));
  els.hud.appendChild(panel);
  show();
}

/**
 * The frame never scrolls (bug sheet L-05). The viewport and the stage clip their content, but a browser still
 * scrolls a clipping box to bring a focused control into view (a review jump, a Tab press), and the stage then sat
 * 371 px up with its top cut off. Any such scroll is undone at once; CSS overflow: clip stops it where supported.
 */
function pinFrame(...frames) {
  for (const frame of frames) {
    frame.addEventListener('scroll', () => { if (frame.scrollTop || frame.scrollLeft) { frame.scrollTop = 0; frame.scrollLeft = 0; } }, { passive: true });
  }
}

function wireMuteButton(button, audio, voice) {
  const render = () => {
    button.classList.toggle('is-muted', audio.muted);
    button.setAttribute('aria-pressed', String(audio.muted));
    button.setAttribute('aria-label', audio.muted ? 'Unmute sound' : 'Mute sound');
  };
  button.addEventListener('click', (event) => {
    if (event.detail > 0) button.blur();
    audio.unlock();
    const muted = audio.toggleMuted();
    voice.setMuted(muted);
    if (!muted) audio.play('uiTap');
    render();
  });
  voice.setMuted(audio.muted);
  render();
}

async function boot() {
  const els = queryElements();
  fitStage(els.stage);
  pinFrame(els.viewport, els.stage);
  window.addEventListener('resize', () => fitStage(els.stage));
  // iOS reports the new size a moment after rotating; refit once it has settled.
  window.addEventListener('orientationchange', () => setTimeout(() => fitStage(els.stage), 300));

  const loaderFill = els.loader.querySelector('.loader__fill');
  const [{ missing }] = await Promise.all([
    preloadImages(CRITICAL_IMAGES, (progress) => {
      loaderFill.style.width = `${Math.round(progress * 100)}%`;
    }),
    whenImageReady(els.stage.querySelector('.backdrop img')),
  ]);
  if (missing.size) console.error('[assets] required assets failed to load:', [...missing]);
  const laterImages = preloadImages(LATER_IMAGES).then(({ missing: lost }) => {
    if (lost.size) console.error('[assets] assets failed to load:', [...lost]);
  });
  // Every screen after the title opens once its pictures are in (or let go): the title never waits for them.
  const afterLater = (screen) => ({ ...screen, async enter(payload) { await laterImages; return screen.enter(payload); } });

  const craneDom = buildCraneDom(els.crane, els.platform);
  buildEnvironment({ waterLayer: els.water });
  buildWildlife({ bridgeEl: els.bridge });

  const gameState = createGameState();
  const audio = createAudioManager();
  const voice = createVoiceManager({ audio });
  const loop = createGameLoop();
  const camera = createCameraController({ worldEl: els.world, shakeEl: els.shake });
  const input = createInputManager({ controlsEl: els.controls, audio });
  const fx = createConstructionFx({ fxLayer: els.fx });
  const claw = createClawController({ clawEl: els.crane.querySelector('.claw') });
  const crane = createCraneController({ craneEl: els.crane, dom: craneDom, claw, gameState, audio });
  const triangles = createTriangleController({ platformEl: els.platform, placedLayerEl: els.placed });
  const bridge = createBridgeController({ bridgeEl: els.bridge, fxEl: els.fx, fx, audio });
  // CSS px per stage px, so the crane's reach is never fussier on a small screen than on a large one.
  const placement = createPlacementController({ triangles, cssScale: () => stageScale });
  // The crew stand on the road deck, so the near truss's girders pass in front of them (the bottom chord hides
  // their boots) while the far truss and the deck stay behind: their layer sits inside the bridge, under the front truss.
  els.bridge.insertBefore(els.crew, els.bridge.querySelector('.truss:not(.truss--back)'));
  const crew = createSiteCrew({ layerEl: els.crew, fx, audio });
  const builder = createBuilderCharacter({ hostEl: els.crane });
  input.on('axis', (axis) => builder.setAxis(axis));
  input.on('demo-axis', (axis) => builder.setAxis(axis));
  gameState.subscribe((state) => builder.setGameState(state));
  const feedback = createFeedbackController({ hudEl: els.hud, overlaysEl: els.overlays, voice, builder });
  const screenManager = createScreenManager({ gameState, onError: (error) => console.error('[screen]', error) });
  // Where the learner got to (bug sheet L-02): the lesson screen, then each crane task once it is built; a reload
  // carries on from there, and the finished bridge clears it.
  const progress = createProgressStore({ lessonIds: LEARNING_SCREENS.map((screen) => screen.id), taskCount: LEVELS.length });
  const levelEngine = createLevelEngine({
    gameState, crane, claw, triangles, bridge, placement, feedback, camera, input, audio, voice, builder, crew, fx,
    onCheckpoint: (next) => progress.save({ stage: 'crane', task: next }),
    onComplete: () => { progress.clear(); return screenManager.go('complete'); },
  });

  // ?start=learning (or any screen name) goes there straight from Play: a review aid and the QA entry point.
  const urlStart = new URLSearchParams(location.search).get('start');
  /** Where Play goes: a review start; else the saved place (the lesson screen, or the crane task with the tasks
   *  before it built; task 1 opens with how to play); else the opening. Asked at the tap. */
  const startScreen = () => {
    if (urlStart) return { name: urlStart };
    const saved = progress.load();
    if (saved?.stage === 'lesson' && LEARNING_SECTION) return { name: 'learning', payload: { lesson: saved.lesson } };
    if (saved?.stage === 'crane') {
      levelEngine.startFrom(saved.task);
      return { name: saved.task > 0 ? 'gameplay' : 'how-to-play' };
    }
    return { name: LEARNING_SECTION ? 'intro' : 'how-to-play' };
  };
  const context = { els, gameState, audio, voice, camera, input, fx, claw, crane, triangles, bridge, placement, feedback, builder, crew, screenManager, levelEngine, progress, startScreen };
  screenManager.register('title', createTitleScreen(context));
  screenManager.register('intro', afterLater(createIntroScreen({ ...context, nextScreen: LEARNING_SECTION ? 'learning' : 'how-to-play' })));
  screenManager.register('learning', afterLater(createLearningScreen(context)));
  screenManager.register('how-to-play', afterLater(createHowToPlayScreen(context)));
  screenManager.register('gameplay', afterLater(createGameplayScreen(context)));
  screenManager.register('complete', afterLater(createCompletionScreen(context)));

  loop.add(crane.update);
  loop.add(camera.update);
  loop.start();
  document.addEventListener('visibilitychange', () => {
    audio.setMusicPaused(document.hidden);
    if (document.hidden) {
      input.releaseAll();
      audio.stopAllLoops();
      voice.stop();
    }
  });
  wireMuteButton(els.mute, audio, voice);
  if (DEV_MODE && SKIP_TO_END_BUTTON) wireSkipToEnd({ els, audio, voice, bridge, gameState, levelEngine, screenManager });
  if (DEV_MODE) wireDevPanel({ els, audio, voice, bridge, gameState, levelEngine, screenManager });
  els.stage.addEventListener('pointerdown', () => audio.unlock(), { passive: true });

  createDebugOverlay({
    element: els.debug,
    gameState,
    getExtra: () => {
      const level = LEVELS[gameState.get().currentLevelIndex];
      return { correctAnswer: level?.correctTriangleId, bridgeStage: level?.bridgeStage, socketXY: JSON.stringify(bridge.socketFor(level?.bridgeStage)) };
    },
  });
  if (DEBUG_MODE) window.__bridgeGame = context;

  els.loader.classList.add('is-done');
  setTimeout(() => els.loader.remove(), 500);
  await screenManager.go('title');
}

boot().catch((error) => {
  console.error('[boot]', error);
  const text = document.querySelector('.loader__text');
  if (text) text.textContent = 'Something went wrong while loading the game. Please reload the page.';
});
