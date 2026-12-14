import { COPY } from '../data/copy.js';
import { wait, playClassAnimation, createSequenceScope } from '../core/motion.js';
import { createCtaButton } from './screen-helpers.js';
import { zoomToCab } from './story-screens.js';
import { createTownLife } from '../gameplay/town-life.js';

/** PDF p18 "Excellent work!" state, then the side-view celebration (bug sheet C2-12: no road-level shots). */
export function createCompletionScreen({ els, audio, voice, camera, crane, claw, bridge, feedback, fx, input, triangles, builder, levelEngine, screenManager }) {
  const scope = createSequenceScope();
  const copy = COPY.completion;
  let overlay = null;
  const town = createTownLife({ bridgeEl: els.bridge, fx, audio });

  /** BRIDGE BUILT! in the title's wordmark (the subline as its amber tag); the replay key in the centre. */
  function buildOverlay() {
    overlay = document.createElement('section');
    overlay.className = 'completion';
    overlay.setAttribute('aria-label', `${copy.headline} ${copy.subline}`);
    overlay.innerHTML = `
      <h2 class="completion__sign title-mark"><span class="title-mark__name">${copy.headline}</span><span class="title-mark__sub">${copy.subline}</span></h2>`;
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
      // The ending (bug sheet C2-12), all in the side view: BRIDGE BUILT! and GREAT WORK, ENGINEER! go up, a light
      // shower of confetti, and a car drives across the finished bridge; then the town keeps using it.
      buildOverlay();
      const bannerEl = overlay.querySelector('.completion__sign');
      playClassAnimation(bannerEl, 'is-entering', 800);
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
