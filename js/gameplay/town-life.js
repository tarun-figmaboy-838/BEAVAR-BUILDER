import { BRIDGE_GEOMETRY } from '../data/bridge-geometry.js';
import { prefersReducedMotion } from '../core/motion.js';

/**
 * The ending (bug sheet C2-12), side view: a car crosses the finished bridge first, then the animal town uses it:
 * a car, a scooter, a bicycle and walkers crossing both ways on the deck road. Everything moves on the
 * road between the deck and the truss, so the truss bars pass in front of it, as on a real through-truss.
 * Sprites: assets/images/celebration (the 3D cast, generated in Figma for this game; cut by their alpha).
 */
const ROAD_Y = BRIDGE_GEOMETRY.deckY - 4;          // wheels and feet on the road surface (slab top 652 to front edge 672), lanes 668 / 662
const ENTER_X = -260;
const EXIT_X = 2180;

/** Each traveller: sprite, height on screen (px), speed (px/s), the way it bounces, its lane. */
const TRAVELLERS = Object.freeze({
  // The 3D cast (one Figma sheet): the car is a 4-frame strip, its hubcaps turning (`cycleMs` one loop);
  // the others are single pictures that ride, sway or step as they go (gameplay.css townie--ride/pedal/walk).
  car: { src: 'assets/images/celebration/car-side.png', frames: 4, ratio: 471 / 292, cycleMs: 320, height: 107, speed: 360, bob: 'cycle' },
  scooter: { src: 'assets/images/celebration/scooter-side.png', ratio: 328 / 333, height: 107, speed: 300, bob: 'ride' },
  cyclist: { src: 'assets/images/celebration/cyclist-side.png', ratio: 361 / 336, height: 107, speed: 210, bob: 'pedal' },
  walkers: { src: 'assets/images/celebration/hedgehogs-side.png', ratio: 317 / 343, height: 99, speed: 120, bob: 'walk' },
});
/** Who crosses, which way, in turn (the near lane goes right, the far lane comes back left). */
const TRAFFIC = Object.freeze([
  ['car', 1], ['cyclist', -1], ['scooter', 1], ['walkers', -1], ['cyclist', 1], ['car', -1], ['walkers', 1], ['scooter', -1],
]);
export const TOWN_LIFE_IMAGES = [...Object.values(TRAVELLERS).map((t) => t.src)];

export function createTownLife({ bridgeEl, fx, audio }) {
  const layer = document.createElement('div');
  layer.className = 'town-life';
  layer.setAttribute('aria-hidden', 'true');
  bridgeEl.insertBefore(layer, bridgeEl.querySelector('svg.truss'));
  let running = false;
  let trafficTimer = 0;
  let turn = 0;

  /** A sprite standing on the road at x, facing `dir` (1 right, -1 left). Returns { el, moveTo }. */
  function sprite({ src, height, bob, frames, ratio, cycleMs = 600 }, x, dir, lane = 0) {
    const el = document.createElement('div');
    el.className = `townie townie--${bob}${lane ? ' townie--far' : ''}`;
    el.style.setProperty('--h', `${height}px`);
    el.style.left = '0px';
    el.style.top = `${ROAD_Y - (lane ? 6 : 0)}px`;
    el.style.transform = `translateX(${x}px)`;
    el.innerHTML = frames
      // A real walk cycle: the frames of a strip, stepped through (gameplay.css .walk-strip).
      ? `<span class="townie__face" style="--dir:${dir}"><span class="walk-strip" style="background-image:url('${src}');width:${(height * ratio).toFixed(1)}px;height:${height}px;--cycle:${cycleMs}ms"></span></span>`
      : `<span class="townie__face" style="--dir:${dir}"><img src="${src}" alt="" draggable="false"></span>`;
    layer.appendChild(el);
    const moveTo = (toX, speed) => new Promise((resolve) => {
      const from = new DOMMatrixReadOnly(getComputedStyle(el).transform).m41;
      const ms = (Math.abs(toX - from) / speed) * 1000;
      el.classList.add('is-moving');
      const animation = el.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${toX}px)` }], { duration: ms, easing: 'linear', fill: 'forwards' });
      animation.onfinish = () => {
        el.style.transform = `translateX(${toX}px)`;
        animation.cancel();
        el.classList.remove('is-moving');
        resolve();
      };
      animation.oncancel = () => resolve();
    });
    return { el, moveTo };
  }


  function spawnTraveller() {
    if (!running) return;
    const [kind, dir] = TRAFFIC[turn % TRAFFIC.length];
    turn += 1;
    const traveller = TRAVELLERS[kind];
    const startX = dir > 0 ? ENTER_X : EXIT_X;
    const endX = dir > 0 ? EXIT_X : ENTER_X;
    const { el, moveTo } = sprite(traveller, startX, dir, dir < 0 ? 1 : 0);
    moveTo(endX, traveller.speed).then(() => el.remove());
    const cue = { car: 'horn', cyclist: 'bell', scooter: 'scooter' }[kind];
    if (cue && turn % 2) setTimeout(() => running && audio.play(cue), 900);
    trafficTimer = setTimeout(spawnTraveller, 1700 + Math.random() * 900);
  }

  return {
    /** One car drives across the finished bridge, left to right on the near lane, with a toot halfway (the ending,
     *  bug sheet C2-12). Resolves when it has crossed; at once with reduced motion. */
    crossCar() {
      if (prefersReducedMotion()) return Promise.resolve();
      const car = TRAVELLERS.car;
      const { el, moveTo } = sprite(car, ENTER_X, 1, 0);
      const toot = setTimeout(() => audio.play('horn'), 2400);
      return moveTo(EXIT_X, car.speed).then(() => { clearTimeout(toot); el.remove(); });
    },
    /** The town crosses the new bridge, both ways, until stop(). */
    startTraffic() {
      if (running || prefersReducedMotion()) return;
      running = true;
      spawnTraveller();
    },
    stop() {
      running = false;
      clearTimeout(trafficTimer);
      layer.replaceChildren();
    },
  };
}
