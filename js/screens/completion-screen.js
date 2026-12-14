import { COPY } from '../data/copy.js';
import { wait, playClassAnimation, createSequenceScope, prefersReducedMotion } from '../core/motion.js';
import { createCtaButton } from './screen-helpers.js';
import { zoomToCab } from './story-screens.js';
import { createTownLife } from '../gameplay/town-life.js';

/** The ending's art (Figma AI): the sign hung on the jib and the replay disc. app.js fetches them while the title
 *  plays, so the ending never waits for them. */
const ENDING_SIGN = 'assets/images/ui/ending-sign-v1.webp';
export const ENDING_IMAGES = Object.freeze([ENDING_SIGN, 'assets/images/ui/round-button-v1.webp']);
/** The sign's fall (ms) before it slams onto the jib: 46% of `ending-sign-drop` (animations.css, 1000 ms). */
const ENDING_SIGN_FALL_MS = 460;

/** PDF p18 "Excellent work!" state, then the side-view celebration (bug sheet C2-12: no road-level shots). */
export function createCompletionScreen({ els, audio, voice, camera, crane, claw, bridge, feedback, fx, input, triangles, builder, levelEngine, screenManager }) {
  const scope = createSequenceScope();
  const copy = COPY.completion;
  let overlay = null;
  const town = createTownLife({ bridgeEl: els.bridge, fx, audio });

  /** The BRIDGE BUILT! sign (the title sign's letter girder) on the jib; the replay key in the centre. The headline
   *  is in the art, so the picture carries it as its text; the subline is only spoken. */
  function buildOverlay() {
    overlay = document.createElement('section');
    overlay.className = 'completion';
    overlay.setAttribute('aria-label', `${copy.headline} ${copy.subline}`);
    overlay.innerHTML = `
      <h2 class="completion__sign ending-sign"><img class="ending-sign__art" src="${ENDING_SIGN}" alt="${copy.headline}" width="1433" height="328" decoding="async"></h2>`;
    els.overlays.appendChild(overlay);
  }

  return {
    async enter() {
      const visit = scope.signal;          // this visit's (the scope hands out a fresh one after cancel)
      input.setEnabled(false);
      bridge.hideSocket();
      els.controls.hidden = true;
      triangles.clearOptions();
      triangles.hidePlatform();          // the yard platform rolls away: the ending is about the bridge
      const banner = feedback.setInstruction(copy.banner, { swap: true, complete: true });
      claw.relief();
      crane.parkAway({ signal: scope.signal }).catch(() => {});
      await camera.focus({ x: 960, y: 520, scale: 1.12, pull: 0.6, duration: 1200, signal: scope.signal });
      await bridge.completeSettle();
      audio.play('ding');
      await banner;
      await wait(400, scope.signal);
      await camera.focus({ x: 960, y: 540, scale: 1, duration: 1600, signal: scope.signal });

      feedback.hideInstruction();
      // The operator cheers in his cab, says the PDF line, then we pull back to the finished bridge.
      builder.cheer();
      const anchor = await zoomToCab({ camera, builder, signal: scope.signal }).catch(() => null);
      const builderLine = feedback.showBubble(copy.builderLine, { anchor });
      await builderLine.finished;
      await feedback.hideBubble();
      builder.cheer();
      await camera.reset(1600, scope.signal).catch(() => {});
      // The ending (bug sheet C2-12), all in the side view: the BRIDGE BUILT! sign drops onto the jib (the title's
      // slide whistle, then its clang), a light shower of confetti as it lands, and a car drives across the
      // finished bridge; then the town keeps using it.
      buildOverlay();
      const signEl = overlay.querySelector('.completion__sign');
      const still = prefersReducedMotion();
      if (!still) audio.play('signFall', { seconds: ENDING_SIGN_FALL_MS / 1000 });
      playClassAnimation(signEl, 'is-entering', 1100);
      await wait(still ? 0 : ENDING_SIGN_FALL_MS, scope.signal);
      audio.play('signClang', { size: 0.8 });
      fx.confetti(40);
      audio.play('celebration');
      const crossing = town.crossCar();
      const headline = voice.say(`${copy.headline} ${copy.subline}`, { speaker: 'narrator' });
      await headline.finished;
      crossing.then(() => { if (!visit.aborted) town.startTraffic(); });

      createCtaButton({
        overlaysEl: overlay,
        audio,
        icon: 'replay',
        label: copy.replay,
        onPress: async () => {
          await levelEngine.resetAll();
          screenManager.go('gameplay');
        },
      }).classList.add('completion__replay');
    },
    async exit() {
      scope.cancel();
      town.stop();
      builder.show();
      await feedback.hideBubble();
      fx.clear();
      feedback.hideInstruction();
      overlay?.remove();
      overlay = null;
    },
  };
}
