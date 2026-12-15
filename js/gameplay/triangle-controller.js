import { TRIANGLES, INTRO_PILE } from '../data/triangles.js';
import { COPY } from '../data/copy.js';
import { buildFrameSvg } from './frame-shapes.js';
import { PLATFORM_LAYOUT } from '../data/layout.js';
import { wait, tween, easings, playClassAnimation, prefersReducedMotion } from '../core/motion.js';

/** Renders the option frames on the platform and tracks where each one lives. */
/** The frames fall onto the pontoon from above the screen (CSS option-drop-in); they land this far into it. */
const DROP_MS = 950;
const LAND_AT = 0.62;
const SURFACE_MS = 1100;
const DROP_GAP = 520;      // one by one (the user): the next frame starts falling as the one before lands

/**
 * `onSurface()` fires as the pontoon breaks the water, `onLand(x, y)` as each frame lands on it (stage px): the
 * app adds the splash, the puff and the sounds.
 */
export function createTriangleController({ platformEl, placedLayerEl, onSurface, onLand }) {
  const deck = new Image();
  deck.className = 'platform__deck';
  deck.src = PLATFORM_LAYOUT.src;
  deck.alt = '';
  deck.draggable = false;
  const optionsLayer = document.createElement('div');
  optionsLayer.className = 'platform__options';
  platformEl.append(deck, optionsLayer);

  const options = new Map();
  const pile = [];
  // Frames are not tappable: the crane is driven only with the arrow pad, PICK and DROP.

  /** A frame element plus its geometry: size, corner positions, and the top corner the claw grabs. */
  function buildTriangleElement(definition, scale, { interactive }) {
    const frame = buildFrameSvg(definition, { scale, evidence: interactive });   // only the frames to choose from are measured
    const element = document.createElement('div');
    element.className = interactive ? 'triangle triangle--option' : 'triangle';
    element.style.width = `${frame.width}px`;
    element.style.height = `${frame.height}px`;
    element.appendChild(frame.svg);
    const { svg, ...geometry } = frame;
    return { element, ...geometry };
  }

  function placeAtHome(option) {
    option.element.style.left = `${option.homeCenterX - option.width / 2}px`;
    option.element.style.top = `${option.baseY - option.baseOffset}px`;
  }

  /** Keeps DOM (and tab) order equal to slot order, whichever frame is added back first. */
  function insertInSlotOrder(option) {
    const siblings = [...optionsLayer.querySelectorAll('.triangle--option')].filter((el) => el !== option.element);
    const next = siblings.find((el) => Number(el.dataset.slotIndex) > option.slotIndex);
    optionsLayer.insertBefore(option.element, next ?? null);
  }

  function enter(element, delayMs, option = null) {
    if (prefersReducedMotion()) return;
    element.style.animationDelay = `${delayMs}ms`;
    if (option && onLand) setTimeout(() => onLand(option.homeCenterX, option.baseY), delayMs + DROP_MS * LAND_AT);
    element.classList.add('is-entering');
    // Only the frame's own fall ends it: its joints' bolt animations end first and their animationend bubbles up here,
    // which used to stop the fall halfway and snap every frame onto the deck at once ("all shapes appear suddenly").
    const onEnd = (event) => {
      if (event.target !== element) return;
      element.removeEventListener('animationend', onEnd);
      element.classList.remove('is-entering');
      element.style.animationDelay = '';
    };
    element.addEventListener('animationend', onEnd);
  }

  async function leave(elements) {
    if (!elements.length) return;
    if (!prefersReducedMotion()) {
      elements.forEach((element, index) => {
        element.style.animationDelay = `${index * 60}ms`;
        element.classList.add('is-leaving');
      });
      await wait(400 + elements.length * 60);
    }
    elements.forEach((element) => element.remove());
  }

  /** The pontoon comes up out of the canal (the user: "platform come from inside the water"): put back under the
   *  surface at once, then it rises through it with a splash, overshoots and bobs to rest. Resolves as it settles,
   *  so the frames can start falling onto it. */
  function surface() {
    platformEl.classList.add('is-snapping');
    platformEl.classList.remove('is-away', 'is-receding');
    void platformEl.offsetWidth;                                 // no slide back up from where it went
    platformEl.classList.remove('is-snapping');
    if (prefersReducedMotion()) return Promise.resolve();
    playClassAnimation(platformEl, 'is-surfacing', SURFACE_MS);
    onSurface?.();
    return wait(700);
  }

  function createOption(id, slotIndex) {
    const built = buildTriangleElement(TRIANGLES[id], PLATFORM_LAYOUT.optionScale, { interactive: true });
    built.element.dataset.triangleId = id;
    built.element.dataset.slotIndex = String(slotIndex);
    // What a sighted learner reads on the frame, in words: its place in the row and its measurements.
    built.element.setAttribute('role', 'img');
    built.element.setAttribute('aria-label', COPY.frames.describe(slotIndex + 1, TRIANGLES[id].evidence));
    const option = { id, ...built, slotIndex, homeCenterX: PLATFORM_LAYOUT.slotXs[slotIndex], baseY: PLATFORM_LAYOUT.baseY };
    placeAtHome(option);
    return option;
  }

  return {
    /** Shows the group's options; existing frames in the right slot stay, missing ones drop in. */
    async showOptions(ids, { refreshAll = false } = {}) {
      const stale = [];
      for (const [id, option] of options) {
        const slot = ids.indexOf(id);
        if (refreshAll || slot === -1 || slot !== option.slotIndex || option.element.parentElement !== optionsLayer) {
          stale.push(option.element);
          options.delete(id);
        }
      }
      await leave(stale);
      let added = 0;
      ids.forEach((id, slotIndex) => {
        if (options.has(id)) return;
        const option = createOption(id, slotIndex);
        options.set(id, option);
        insertInSlotOrder(option);
        enter(option.element, added * DROP_GAP, option);       // each falls from the sky and lands with a plonk, one by one
        added += 1;
      });
      if (added && !prefersReducedMotion()) await wait(DROP_MS + (added - 1) * DROP_GAP + 120);
    },
    async clearOptions() {
      const elements = [...options.values()].map((option) => option.element);
      options.clear();
      await leave(elements);
    },
    getOption(id) {
      return options.get(id) ?? null;
    },
    allOptions() {
      return [...options.values()];
    },
    /** Stage-space point the claw must align with: the frame's top vertex at its home slot. */
    grabPointOf(option) {
      return { x: option.homeCenterX - option.width / 2 + option.grabX * option.width, y: option.baseY - option.baseOffset + option.grabY };
    },
    /** The frame's highest point (stage y) under a claw centred at stage x whose jaws reach `reach` px either side,
     *  or null when the claw is clear of it: the claw stops on the frame's top edge. */
    topEdgeAt(option, x, reach = 0) {
      const left = option.homeCenterX - option.width / 2;
      const top = option.baseY - option.baseOffset;
      const points = option.localVertices.map(([vx, vy]) => [left + vx, top + vy]);
      const xs = points.map(([px]) => px);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      if (x < minX - reach || x > maxX + reach) return null;
      let highest = Infinity;
      for (const sample of [x - reach, x, x + reach]) {
        const cx = Math.min(maxX, Math.max(minX, sample));
        points.forEach(([ax, ay], i) => {
          const [bx, by] = points[(i + 1) % points.length];
          if (cx < Math.min(ax, bx) || cx > Math.max(ax, bx)) return;
          highest = Math.min(highest, ax === bx ? Math.min(ay, by) : ay + ((by - ay) * (cx - ax)) / (bx - ax));
        });
      }
      return highest === Infinity ? null : highest;
    },
    /** Returns true when a new frame became the hovered one (for the comic bloop). */
    setHovered(id) {
      let changed = false;
      for (const option of options.values()) {
        const on = option.id === id;
        if (on && !option.element.classList.contains('is-hovered')) changed = true;
        option.element.classList.toggle('is-hovered', on);
      }
      return changed;
    },
    /** Detach from the platform (the crane now owns the element). */
    /** The claw takes the frame: from here on it is bare steel (its ticks and numbers go: they are for choosing). */
    lift(option) {
      option.element.classList.remove('is-hovered');
      option.element.classList.add('is-picked');
    },
    returnToSlot(option) {
      option.element.classList.remove('is-picked');                // back among the choices: its marks again
      option.element.style.transform = '';
      option.placedScale = 1;
      option.element.style.width = `${option.width}px`;
      option.element.style.height = `${option.height}px`;
      option.element.classList.remove('is-scaled');
      placeAtHome(option);
      insertInSlotOrder(option);
      return playClassAnimation(option.element, 'is-returning', 500);
    },
    /** The frame now stands in the world at `scale` (0.6 on the bridge as the crane sets it down; then its panel's own size). */
    placeInWorld(option, left, top, scale = 1) {
      option.placedScale = scale;
      option.element.style.left = `${left}px`;
      option.element.style.top = `${top}px`;
      option.element.style.width = `${option.width * scale}px`;
      option.element.style.height = `${option.height * scale}px`;
      option.element.classList.toggle('is-scaled', scale !== 1);
      placedLayerEl.appendChild(option.element);
    },
    seat: (option) => playClassAnimation(option.element, 'is-seated', 600),
    /**
     * The frame, standing in the world where it was dropped, comes up to `scale` (its panel's own size) about
     * `origin` (stage px): the one point that does not move, the spot it stands on. So its foot stays planted on
     * the deck and it ends exactly on its panel, the same shape the whole way (a uniform scale, nothing turns).
     * Only `transform` is animated; the final size is then written once, so the steel is drawn sharp.
     */
    async growInWorld(option, { origin, scale, signal, duration = 620 }) {
      const from = option.placedScale ?? 1;
      const factor = scale / from;
      const left = parseFloat(option.element.style.left) || 0;
      const top = parseFloat(option.element.style.top) || 0;
      if (Math.abs(factor - 1) > 1e-3 && !prefersReducedMotion()) {
        option.element.style.transformOrigin = `${(origin[0] - left).toFixed(2)}px ${(origin[1] - top).toFixed(2)}px`;
        option.element.classList.add('is-growing');
        try {
          await tween({
            duration,
            ease: easings.outCubic,
            signal,
            onUpdate: (t) => { option.element.style.transform = `scale(${Math.exp(Math.log(factor) * t).toFixed(4)})`; },
          });
        } finally {
          option.element.classList.remove('is-growing');
          option.element.style.transform = '';
          option.element.style.transformOrigin = '';
        }
      }
      this.placeInWorld(option, origin[0] + (left - origin[0]) * factor, origin[1] + (top - origin[1]) * factor, scale);
    },
    rejectShake: (option) => playClassAnimation(option.element, 'is-rejected', 720),
    /** Forget an option whose element now belongs to an animation (it flies into the bridge). */
    release(option) {
      options.delete(option.id);
    },
    async dissolvePlaced(option) {
      await playClassAnimation(option.element, 'is-dissolving', 720);
      option.element.remove();
      options.delete(option.id);
    },
    /** The frame alone falls away into the canal: `fall` stage px down to the water (it fades as it goes under). */
    async dropIntoWater(option, { fall = 460 } = {}) {
      option.element.style.setProperty('--fall', `${Math.round(fall)}px`);
      await playClassAnimation(option.element, 'is-falling', 980);
      option.element.remove();
      options.delete(option.id);
    },
    nudgePlatform: () => playClassAnimation(platformEl, 'is-nudged', 520),
    /** Spotlight one frame: the scene, the platform and the other frames go dark around it. */
    focusOn(option) {
      document.getElementById('focus-dim')?.classList.add('is-on');
      platformEl.classList.add('is-focusing');
      for (const other of options.values()) other.element.classList.toggle('is-focused', other === option);
    },
    clearFocus() {
      document.getElementById('focus-dim')?.classList.remove('is-on');
      platformEl.classList.remove('is-focusing');
      for (const other of options.values()) other.element.classList.remove('is-focused');
    },
    /** The yard slides away once a frame is lifted, so the bridge takes the whole view. */
    hidePlatform({ instant = false } = {}) {
      if (instant) platformEl.classList.add('is-snapping');      // under the water at once (a screen that opens on it surfacing)
      platformEl.classList.add('is-away');
      if (instant) {
        void platformEl.offsetWidth;
        platformEl.classList.remove('is-snapping');
      }
    },
    /** The load heads into the scene: the foreground yard slides out of the bottom of the frame. */
    recedePlatform() {
      platformEl.classList.add('is-receding');
    },
    showPlatform() {
      if (!platformEl.classList.contains('is-away') && !platformEl.classList.contains('is-receding')) return Promise.resolve();
      return surface();
    },
    enterPlatform: () => surface(),

    /* ---- Intro yard: decorative frames lying around (PDF p4-6) ---- */
    showIntroPile() {
      if (pile.length) return;
      INTRO_PILE.forEach((id, index) => {
        const built = buildTriangleElement(TRIANGLES[id], PLATFORM_LAYOUT.pileScale, { interactive: false });
        built.element.classList.add('triangle--pile');
        const item = { id: `pile-${index}`, ...built, homeCenterX: PLATFORM_LAYOUT.pileXs[index], baseY: PLATFORM_LAYOUT.pileBaseY };
        placeAtHome(item);
        optionsLayer.appendChild(item.element);
        pile.push(item);
        enter(item.element, index * DROP_GAP, item);            // each falls onto the pontoon, one by one, as the task frames do
      });
    },
    pileItems() {
      return [...pile];
    },
    async clearIntroPile() {
      const elements = pile.map((item) => item.element);
      pile.length = 0;
      await leave(elements);
    },
    /** Gentle one-after-another focus motion across the yard frames (never all at once). */
    async focusPulseSequence(signal) {
      const elements = pile.length ? pile.map((item) => item.element) : [...options.values()].map((option) => option.element);
      for (const element of elements) {
        playClassAnimation(element, 'is-focus-pulse', 800);
        await wait(prefersReducedMotion() ? 0 : 170, signal);
      }
    },
  };
}
