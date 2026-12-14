/**
 * The blueprint's widgets: buttons, name tags, the praise chip, answer options (a row or a column whose chosen
 * answer becomes a tag), the multi-select grid, the sorting board, the labelling board, the bridge drawing and
 * the ghost hand. Each returns plain DOM plus a small API; the flow (learning-flow.js) decides when they appear.
 * All are CSS and SVG (no images). Before an answer every option looks the same: no colour, size or motion
 * gives the answer away.
 */
import { buildTriangleFigure, CARD_ARC_RADIUS } from './triangle-figure.js';
import { svgEl } from './triangle-draw.js';
import { createDraftingPen } from './drafting-pen.js';
import { playClassAnimation, prefersReducedMotion } from '../core/motion.js';

/**
 * Every image the lesson's widgets paint (styles/learning.css and the tape), preloaded while the title and the hook
 * play: a pill, card or tray never shows up without its art, and the red / green answer pills are ready before the
 * first tap (they blinked blank while they loaded).
 */
export const WIDGET_IMAGES = ['btn-uiPrimary', 'btn-uiNav', 'btn-uiSuccess', 'btn-uiDanger', 'sort-bin-orange-v2', 'tape-case']
  .map((name) => `assets/images/workshop/${name}.webp`);
/**
 * The same pictures, held in memory, decoded, for as long as the lesson is open. A preloaded picture nobody holds can
 * be dropped from the memory cache: the first tap then showed the green / red pill blank for a few frames while the
 * browser read it back (filmed at L19 on a resumed lesson).
 */
const held = [];
export function holdWidgetImages() {
  if (held.length || typeof Image === 'undefined') return;
  for (const src of WIDGET_IMAGES) {
    const image = new Image();
    image.src = src;
    image.decode?.().catch(() => {});
    held.push(image);
  }
}

const escapeHtml = (value) => String(value).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const reduced = () => prefersReducedMotion();

function element(tag, className, html = '') {
  const node = document.createElement(tag);
  node.className = className;
  if (html) node.innerHTML = html;
  return node;
}

function place(node, { left, top, right, bottom, width, height } = {}) {
  if (left !== undefined) node.style.left = `${left}px`;
  if (top !== undefined) node.style.top = `${top}px`;
  if (right !== undefined) node.style.right = `${right}px`;
  if (bottom !== undefined) node.style.bottom = `${bottom}px`;
  if (width !== undefined) node.style.width = `${width}px`;
  if (height !== undefined) node.style.height = `${height}px`;
  return node;
}

const enter = (node, name = 'is-entering', ms = 520) => playClassAnimation(node, name, ms);
async function leave(node, ms = 320) {
  if (!node.isConnected) return;
  if (!reduced()) await playClassAnimation(node, 'is-leaving', ms);
  node.remove();
}
/** An element's box in `host` px (the card is scaled on the stage, so client px are divided back). */
function boxIn(host, el) {
  const h = host.getBoundingClientRect();
  const k = h.width / (host.offsetWidth || 1) || 1;
  const r = el.getBoundingClientRect();
  return { left: (r.left - h.left) / k, top: (r.top - h.top) / k, width: r.width / k, height: r.height / k, cx: (r.left + r.width / 2 - h.left) / k, cy: (r.top + r.height / 2 - h.top) / k };
}
/** Moves `el` from where it was (`before`, a client rect) to where it is now, smoothly (FLIP). */
function flipFrom(el, before, ms = 620) {
  if (reduced() || !el.animate) return Promise.resolve();
  const after = el.getBoundingClientRect();
  const host = el.offsetParent ?? el.parentElement;
  const k = host ? host.getBoundingClientRect().width / (host.offsetWidth || 1) || 1 : 1;
  const dx = (before.left - after.left) / k;
  const dy = (before.top - after.top) / k;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return Promise.resolve();
  const anim = el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], { duration: ms, easing: 'cubic-bezier(0.22, 0.9, 0.3, 1)' });
  return anim.finished.catch(() => {});
}

/**
 * Moves `el` from `before` (a client rect) to where it is now in a hop: up in an arc and down, eased along the
 * way, growing a little in the air and shrinking from the button's size to its own; then a squash as it lands.
 * Transform only.
 */
async function jumpFrom(el, before, ms = 720) {
  if (reduced() || !el.animate || !before) return;
  const after = el.getBoundingClientRect();
  const host = el.offsetParent ?? el.parentElement;
  const k = host ? host.getBoundingClientRect().width / (host.offsetWidth || 1) || 1 : 1;
  const dx = (before.left + before.width / 2 - (after.left + after.width / 2)) / k;
  const dy = (before.top + before.height / 2 - (after.top + after.height / 2)) / k;
  const s0 = Math.min(1.5, Math.max(0.7, before.width / (after.width || 1)));
  const lift = Math.max(140, Math.abs(dx) * 0.28);
  const turn = dx > 0 ? 8 : -8;
  const frames = [];
  for (let i = 0; i <= 16; i += 1) {
    const t = i / 16;
    const arc = 4 * t * (1 - t);
    const scale = (s0 + (1 - s0) * t) * (1 + 0.1 * arc);
    frames.push({ offset: t, transform: `translate(${(dx * (1 - t)).toFixed(1)}px, ${(dy * (1 - t) - lift * arc).toFixed(1)}px) rotate(${(turn * arc).toFixed(2)}deg) scale(${scale.toFixed(3)})` });
  }
  el.classList.add('is-jumping');
  await el.animate(frames, { duration: ms, easing: 'cubic-bezier(0.4, 0, 0.3, 1)' }).finished.catch(() => {});
  await el.animate([
    { transform: 'scale(1.18, 0.82)', transformOrigin: '50% 100%' },
    { transform: 'scale(0.94, 1.07)', transformOrigin: '50% 100%' },
    { transform: 'none', transformOrigin: '50% 100%' },
  ], { duration: 300, easing: 'ease-out' }).finished.catch(() => {});
  el.classList.remove('is-jumping');
}

/* ---------- Buttons ---------- */

/** The green and red pills, in an answer from the start and hidden (styles/learning.css .ws-pill): a right or wrong
 * pick only shows one, so no picture is swapped at the tap (a swapped picture showed blank for a frame). */
const STATE_PILLS = '<span class="ws-pill ws-pill--good" aria-hidden="true"></span><span class="ws-pill ws-pill--bad" aria-hidden="true"></span>';

/** A drafting-room button: CHECK (navy), CONTINUE and the final call to action (amber). */
export function createPillButton({ overlayEl, text, tone = 'check', at = {}, onPress, enabled = true }) {
  const button = element('button', `ws-btn ws-btn--${tone} ws-interactive`, `<span class="ws-btn__text">${escapeHtml(text)}</span>`);
  button.type = 'button';
  button.disabled = !enabled;
  place(button, at);
  if (at.center) button.classList.add('ws-btn--center');
  button.addEventListener('click', () => {
    if (button.disabled) return;
    onPress?.();
  });
  overlayEl.appendChild(button);
  enter(button, 'is-entering', 420);
  return {
    element: button,
    setEnabled(value) { button.disabled = !value; },
    pressOnce() { button.disabled = true; button.classList.add('is-pressed'); },
    remove: () => leave(button, 240),
  };
}

/* ---------- Tags and chips ---------- */

/** A shape's name, stamped under it: "Scalene Triangle". */
export function createBadge({ overlayEl, text, tone, at }) {
  const badge = element('div', `ws-badge ws-badge--${tone}`, escapeHtml(text));
  const { center = false, ...where } = at ?? {};
  place(badge, where);
  if (center) badge.classList.add('ws-badge--centred');
  overlayEl.appendChild(badge);
  enter(badge, 'is-entering', 560);
  return { element: badge, remove: () => leave(badge), pulse: () => playClassAnimation(badge, 'is-pulse', 700) };
}

/* ---------- Answers: a row under the shape, or a column beside it ---------- */

/**
 * The options of one question. `layout` 'row' centres them on `at.left` (or the card), 'column' stacks them.
 * A wrong pick turns retry-red, shakes and stays out; the right one turns green and, with `keepAsTag`, becomes
 * the shape's tag while the others leave.
 */
export function createOptions({ overlayEl, prompt, options, audio, onSelect, at = {}, layout = 'row', hostEl = overlayEl }) {
  const root = element('div', `ws-options ws-options--${layout}`);
  root.setAttribute('role', 'radiogroup');
  root.setAttribute('aria-label', prompt);
  place(root, at);
  if (layout === 'row' && at.left === undefined) root.classList.add('ws-options--centred');
  let enabled = true;
  const buttons = options.map((option, index) => {
    const button = element('button', `ws-option ws-interactive${option.length > 14 ? ' ws-option--long' : ''}`, `${STATE_PILLS}<span class="ws-option__text">${escapeHtml(option)}</span>`);
    button.type = 'button';
    button.dataset.option = option;
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', 'false');
    button.style.setProperty('--i', String(index));
    button.addEventListener('click', () => {
      if (!enabled || button.disabled) return;
      audio?.play('uiTap');
      for (const other of buttons) {
        other.classList.toggle('is-selected', other === button);
        other.setAttribute('aria-checked', String(other === button));
      }
      onSelect?.(option, button);
    });
    root.appendChild(button);
    return button;
  });
  hostEl.appendChild(root);
  enter(root, 'is-entering', 560);
  const find = (option) => buttons.find((b) => b.dataset.option === option);
  return {
    element: root,
    buttons,
    setEnabled(value) {
      enabled = Boolean(value);
      root.classList.toggle('is-locked', !enabled);
    },
    async markIncorrect(option) {
      const button = find(option);
      if (!button) return;
      button.classList.remove('is-selected');
      button.classList.add('is-incorrect');
      button.setAttribute('aria-checked', 'false');
      await playClassAnimation(button, 'is-shaking', 520);
      button.disabled = true;                             // a ruled-out answer cannot be picked again
    },
    markCorrect(option) {
      const button = find(option);
      for (const b of buttons) b.classList.remove('is-selected');
      button?.classList.add('is-correct');
      buttons.forEach((b) => { b.disabled = true; });
      return button;
    },
    /** The right answer stays as a tag; the other options leave and it slides to where they were (with `slide`
     * false it stays put, for a dock to take it from where the button was). */
    async keepAsTag(option, { tone, slide = true } = {}) {
      const button = find(option);
      if (!button) return null;
      const others = buttons.filter((b) => b !== button);
      await Promise.all(others.map((b) => leave(b, 300)));
      const before = button.getBoundingClientRect();
      const tag = element('div', `ws-tag ws-tag--${tone ?? 'plain'}`, escapeHtml(option));
      tag.dataset.option = option;
      button.replaceWith(tag);
      root.classList.add('is-settled');
      if (slide) await flipFrom(tag, before, 420);
      return tag;
    },
    remove: () => leave(root),
  };
}

/** The tag stack beside (or under) the shape: answers kept as tags, in the order they were found. */
export function createTagDock({ overlayEl, at = {} }) {
  const dock = element('div', 'ws-dock');
  place(dock, at);
  overlayEl.appendChild(dock);
  return {
    element: dock,
    get tags() { return [...dock.querySelectorAll('.ws-tag')]; },
    /** Takes a tag in (from wherever it is now, smoothly; with `jump`, in a hop from `from`). The tags already
     * in a centred row make room for it, eased. */
    async adopt(tag, { from, jump = false } = {}) {
      const before = from ?? tag.getBoundingClientRect();
      const kept = [...dock.children];
      const was = kept.map((t) => t.getBoundingClientRect());
      dock.appendChild(tag);
      const room = Promise.all(kept.map((t, i) => flipFrom(t, was[i], 420)));
      await (jump ? jumpFrom(tag, before) : flipFrom(tag, before, 520));
      await room;
      return tag;
    },
    /** A tag made directly (a debug jump into the middle of the sequence). */
    add(text, tone) {
      const tag = element('div', `ws-tag ws-tag--${tone ?? 'plain'}`, escapeHtml(text));
      tag.dataset.option = text;
      dock.appendChild(tag);
      enter(tag, 'is-entering', 420);
      return tag;
    },
    /** The whole stack moves to `at` (left/top in overlay px) as a row or a column, smoothly. */
    async moveTo(next, { row = false, ms = 760 } = {}) {
      const tags = [...dock.children];
      const before = tags.map((t) => t.getBoundingClientRect());
      place(dock, next);
      dock.classList.toggle('ws-dock--row', row);
      await Promise.all(tags.map((t, i) => flipFrom(t, before[i], ms)));
    },
    pulse(i) { const tag = dock.children[i]; return tag ? playClassAnimation(tag, 'is-pulse', 700) : Promise.resolve(); },
    remove: () => leave(dock),
  };
}

/* ---------- Multi-select: four cards, pick every one that fits ---------- */

export function createMultiGrid({ overlayEl, cards, audio, onChange }) {
  const root = element('div', 'ws-grid');
  const selection = new Set();
  let enabled = true;
  const buttons = cards.map((card, index) => {
    const button = element('button', 'ws-pick ws-interactive');
    button.type = 'button';
    button.dataset.card = card.id;
    button.setAttribute('aria-pressed', 'false');
    button.style.setProperty('--i', String(index));
    button.setAttribute('aria-label', `Triangle ${card.id}`);
    // Angle values inside the corners, thin lines, room round the figure.
    // Inside the card's frame (24 px): the figure never runs under it.
    // As big as the card allows (no small-shape cap: each card is looked at on its own), one fixed arc size.
    const figure = buildTriangleFigure(card.spec, { width: 302, height: 330, pad: 12, maxScale: Infinity, labels: 'angles', arcs: true, square: true, stroke: 4, labelSize: 24, radius: CARD_ARC_RADIUS });
    button.append(figure.svg);   // picked / right is the card's lift and glow (gold, green): no tick icon
    place(button, { left: 35 + index * 380, top: 92 });
    button.addEventListener('click', () => {
      if (!enabled || button.disabled) return;
      audio?.play('uiTap');
      const on = !selection.has(card.id);
      if (on) selection.add(card.id); else selection.delete(card.id);
      button.classList.toggle('is-selected', on);
      button.setAttribute('aria-pressed', String(on));
      onChange?.(new Set(selection));
    });
    root.appendChild(button);
    return button;
  });
  overlayEl.appendChild(root);
  // The cards pop onto the sheet one after another, each with its pop (ws-card-pop, POP_GAP apart in the CSS); the
  // entrance is held for its whole length, so the last card is never cut off mid-pop.
  const POP_GAP = 170;
  buttons.forEach((_, i) => setTimeout(() => audio?.play('pop', { pitch: 2 ** ((2 * i) / 12) }), reduced() ? 0 : 120 + i * POP_GAP));
  const entered = enter(root, 'is-entering', reduced() ? 0 : 560 + (buttons.length - 1) * POP_GAP + 60);
  return {
    element: root,
    buttons,
    entered,
    get selection() { return new Set(selection); },
    setEnabled(value) { enabled = Boolean(value); root.classList.toggle('is-locked', !enabled); },
    /** After a wrong CHECK: wrong picks shake red and clear (they can be picked again); right picks stay. */
    async shakeWrong(correctIds) {
      const wrong = buttons.filter((b) => selection.has(b.dataset.card) && !correctIds.includes(b.dataset.card));
      wrong.forEach((b) => b.classList.add('is-incorrect'));
      await Promise.all(wrong.map((b) => playClassAnimation(b, 'is-shaking', 520)));
      await new Promise((r) => setTimeout(r, reduced() ? 0 : 380));
      for (const b of wrong) {
        selection.delete(b.dataset.card);
        b.classList.remove('is-selected', 'is-incorrect');
        b.setAttribute('aria-pressed', 'false');
      }
      return wrong.map((b) => b.dataset.card);
    },
    /** Help after three tries: the right cards are picked for the learner. */
    selectOnly(ids) {
      for (const b of buttons) {
        const on = ids.includes(b.dataset.card);
        if (on) selection.add(b.dataset.card); else selection.delete(b.dataset.card);
        b.classList.toggle('is-selected', on);
        b.setAttribute('aria-pressed', String(on));
      }
    },
    markResult(correctIds) {
      for (const b of buttons) {
        const right = correctIds.includes(b.dataset.card);
        b.classList.toggle('is-correct', right);
        b.classList.toggle('is-dimmed', !right);
        b.classList.remove('is-selected');
      }
    },
    remove: () => leave(root),
  };
}

/* ---------- Sorting: a dating-app deck, swiped card by card: left, down or right into the trays round it ---------- */

/**
 * The deck (overlay px): a tall card in the middle, the next two fanned out behind it (each a little lower, smaller
 * and turned the other way, like a hand of cards), the rest waiting unseen. One place for these numbers: the cards'
 * --deck transform and the tests both read them from here.
 */
export const DECK = Object.freeze({
  width: 380, height: 432, top: 8, shown: 3,
  under: Object.freeze([
    Object.freeze({ y: 0, scale: 1, turn: 0 }),
    Object.freeze({ y: 6, scale: 0.97, turn: -5 }),
    Object.freeze({ y: 10, scale: 0.94, turn: 6 }),
  ]),
});
/** The card `depth` down the deck (a fraction rises smoothly toward the top as the card over it is swiped away). */
export function deckPose(depth) {
  const i = Math.max(0, Math.min(DECK.under.length - 1, Math.floor(depth)));
  const j = Math.min(DECK.under.length - 1, i + 1);
  const t = Math.max(0, Math.min(1, depth - i));
  const mix = (k) => DECK.under[i][k] + (DECK.under[j][k] - DECK.under[i][k]) * t;
  return { y: mix('y'), scale: mix('scale'), turn: mix('turn') };
}
export const deckTransform = (pose) => `translateY(${pose.y.toFixed(1)}px) rotate(${pose.turn.toFixed(2)}deg) scale(${pose.scale.toFixed(4)})`;
/** The box the card at `depth` covers (overlay px; turned about its own middle). */
export function deckBox(depth, width = 1560) {
  const pose = deckPose(depth);
  const a = (Math.abs(pose.turn) * Math.PI) / 180;
  const hw = (DECK.width / 2) * pose.scale;
  const hh = (DECK.height / 2) * pose.scale;
  const cx = width / 2;
  const cy = DECK.top + DECK.height / 2 + pose.y;
  const rx = hw * Math.cos(a) + hh * Math.sin(a);
  const ry = hh * Math.cos(a) + hw * Math.sin(a);
  return { left: cx - rx, right: cx + rx, top: cy - ry, bottom: cy + ry };
}

/** Where the deck and the trays sit (overlay px); pure, so the tests can check what stands where. The trays stand
 *  round the deck the way it is swiped: the first on the left, the second below, the third on the right. */
export function sortLayout(cardCount, binCount, width = 1560) {
  const TRAY = 400;
  const TRAY_H = Math.round((TRAY * 189) / 440);       // the bin art's shape: 440 x 189
  const deck = { left: Math.round((width - DECK.width) / 2), top: DECK.top };
  const side = { top: 240, inset: 100 };
  const spots = binCount === 3
    ? [{ left: side.inset, top: side.top }, { left: Math.round((width - TRAY) / 2), top: 466 }, { left: width - side.inset - TRAY, top: side.top }]
    : Array.from({ length: binCount }, (_, i) => ({ left: Math.round((width - (binCount * TRAY + (binCount - 1) * 40)) / 2) + i * (TRAY + 40), top: 466 }));
  return {
    card: { width: DECK.width, height: DECK.height },
    tray: { width: TRAY, height: TRAY_H },
    /** A sorted card, small, lying straight on its tray's floor: the card's own shape, tipped back `tilt` degrees in
     *  `perspective` (so it reads as lying in the tray, not standing in it), wholly between the back and front walls
     *  (user: "why look tilt and not look inside?": no askew turn, never over the rim). */
    slot: { width: 80, height: Math.round((80 * DECK.height) / DECK.width), top: 34, tilt: 56, perspective: 520 },
    deck,
    deckCentre: { x: deck.left + DECK.width / 2, y: deck.top + DECK.height / 2 },
    /** Every card starts in the deck. */
    cards: Array.from({ length: cardCount }, () => ({ ...deck })),
    trays: spots,
    trayCentres: spots.map((t) => ({ x: t.left + TRAY / 2, y: t.top + TRAY_H / 2 })),
  };
}

/** A swipe may miss its tray by this much (radians) and still land there; past it the card comes back. */
const AIM_TOLERANCE = (70 * Math.PI) / 180;
/**
 * The tray a swipe from `from` along (dx, dy) points at: the index of the one whose direction is nearest the
 * swipe's, or -1 (a short nudge, or a swipe toward no tray, such as up). Pure, so the tests can check every
 * direction: left goes to the left tray, straight down to the middle one, right to the right one.
 */
export function aimTray(dx, dy, from, centres, tolerance = AIM_TOLERANCE) {
  if (Math.hypot(dx, dy) < 24) return -1;
  const angle = Math.atan2(dy, dx);
  let best = -1;
  let bestDiff = tolerance;
  centres.forEach((c, i) => {
    let diff = Math.abs(angle - Math.atan2(c.y - from.y, c.x - from.x));
    if (diff > Math.PI) diff = 2 * Math.PI - diff;
    if (diff < bestDiff) { best = i; bestDiff = diff; }
  });
  return best;
}

/** A swipe is a throw when it went this far (overlay px), or left the finger this fast (px per ms) after a nudge. */
const THROW_DISTANCE = 120;
const THROW_SPEED = 0.55;
const THROW_NUDGE = 30;

/**
 * Follows a press on `node` (a swipe) and reports where it went and how fast it was going when let go: the speed
 * over the last tenth of a second. A cancelled press (the browser took the gesture) is reported as such and is
 * never counted as an answer.
 */
function makeSwipeable(node, { hostEl, enabled, onStart, onMove, onEnd }) {
  let drag = null;
  const offset = (event) => ({ dx: (event.clientX - drag.x) / drag.k, dy: (event.clientY - drag.y) / drag.k });
  node.addEventListener('pointerdown', (event) => {
    if (!enabled() || drag) return;
    event.preventDefault();
    try { node.setPointerCapture(event.pointerId); } catch { /* older browsers */ }
    const k = hostEl.getBoundingClientRect().width / (hostEl.offsetWidth || 1) || 1;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, k, moved: false, trail: [{ t: event.timeStamp, dx: 0, dy: 0 }] };
    onStart?.();
  });
  node.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { dx, dy } = offset(event);
    if (Math.hypot(dx, dy) > 6) drag.moved = true;
    drag.trail.push({ t: event.timeStamp, dx, dy });
    while (drag.trail.length > 2 && event.timeStamp - drag.trail[0].t > 100) drag.trail.shift();
    onMove?.(dx, dy, event);
  });
  const end = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { dx, dy } = offset(event);
    const first = drag.trail[0];
    const dt = Math.max(16, event.timeStamp - first.t);
    const swipe = { dx, dy, moved: drag.moved, cancelled: event.type === 'pointercancel', velocity: { x: (dx - first.dx) / dt, y: (dy - first.dy) / dt } };
    drag = null;
    onEnd?.(swipe, event);
  };
  node.addEventListener('pointerup', end);
  node.addEventListener('pointercancel', end);
}

/** A drag (or a tap, then a tap on a tray) carries a card; `toHost` maps client px into the overlay. */
function makeDraggable(node, { hostEl, onStart, onMove, onEnd, enabled }) {
  let drag = null;
  node.addEventListener('pointerdown', (event) => {
    if (!enabled() || drag) return;
    event.preventDefault();
    try { node.setPointerCapture(event.pointerId); } catch { /* older browsers */ }
    const k = hostEl.getBoundingClientRect().width / (hostEl.offsetWidth || 1) || 1;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, k, moved: false };
    onStart?.();
  });
  node.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = (event.clientX - drag.x) / drag.k;
    const dy = (event.clientY - drag.y) / drag.k;
    if (Math.hypot(dx, dy) > 6) drag.moved = true;
    onMove?.(dx, dy, event);
  });
  const end = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { moved } = drag;
    drag = null;
    onEnd?.(moved, event);
  };
  node.addEventListener('pointerup', end);
  node.addEventListener('pointercancel', end);
}

/**
 * The cards wait in one deck in the middle, the trays round it; the learner swipes the top card toward its tray, as
 * cards are swiped in a dating app: left, down or right. It follows the finger, leaning as it goes, a stamp on it
 * names the tray it is heading for, that tray lifts, and the next card rises behind it. Let go with a throw
 * (far enough, or fast enough) and it flies to that tray; a short or aimless swipe springs it back onto the deck.
 * A right tray takes it, small, beside the card already there (two to a tray); a wrong one shakes red and the card
 * comes back. Without swiping: tap a tray (the top card goes there; or tap the card first, then its tray), or use
 * the arrow keys on the card (left, down, right: the tray that way). Every card stands in the same place, so where
 * it stands never gives its answer away.
 */
export function createSortBoard({ overlayEl, cards, bins, audio, onDrop, onAllSorted }) {
  const root = element('div', 'ws-sort');
  let enabled = true;
  let selected = null;
  const sorted = new Set();
  const layout = sortLayout(cards.length, bins.length);
  const CARD = layout.card;
  const SLOT = layout.slot;

  const trays = bins.map((bin, index) => {
    const tray = element('button', 'ws-tray ws-interactive', `<span class="ws-tray__slots"></span><span class="ws-tray__label">${escapeHtml(bin.label)}</span>`);
    tray.type = 'button';
    tray.dataset.bin = bin.id;
    tray.style.setProperty('--i', String(index));
    tray.setAttribute('aria-label', `${bin.label} tray`);
    place(tray, { ...layout.trays[index], ...layout.tray });
    tray.addEventListener('click', () => {
      const id = selected ?? topId();
      if (enabled && id) drop(id, bin.id);
    });
    root.appendChild(tray);
    return tray;
  });
  const trayOf = (id) => trays.find((t) => t.dataset.bin === id);
  /** The tray a swipe (dx, dy from the deck) points at, or null. */
  const aimed = (dx, dy) => trays[aimTray(dx, dy, layout.deckCentre, layout.trayCentres)] ?? null;
  /** The tray under the finger, if the card was carried right onto one. */
  const trayAtPointer = (event) => trays.find((t) => {
    const b = t.getBoundingClientRect();
    return event.clientX > b.left && event.clientX < b.right && event.clientY > b.top - 30 && event.clientY < b.bottom;
  }) ?? null;

  const cardEls = cards.map((card, index) => {
    const node = element('button', 'ws-sort-card ws-interactive', '<span class="ws-sort-card__stamp" aria-hidden="true"></span>');
    node.type = 'button';
    node.dataset.card = card.id;
    // Dealt bottom card first, so the top card lands last, on the top.
    node.style.setProperty('--i', String(cards.length - 1 - index));
    node.setAttribute('aria-label', `Triangle ${card.id}`);
    const figure = buildTriangleFigure(card.spec, { width: CARD.width - 52, height: CARD.height - 48, pad: 6, labels: 'sides', ticks: true, stroke: 5.5, labelSize: 27 });
    node.append(figure.svg);
    place(node, { ...layout.cards[index], ...CARD });
    const stamp = node.querySelector('.ws-sort-card__stamp');
    const lean = (dx) => `${Math.max(-14, Math.min(14, dx * 0.06)).toFixed(2)}deg`;
    makeSwipeable(node, {
      hostEl: overlayEl,
      enabled: () => enabled && card.id === topId(),
      onStart: () => { node.classList.add('is-dragging'); audio?.play('vertexPick'); },
      onMove: (dx, dy, event) => {
        node.style.translate = `${dx}px ${dy}px`;
        node.style.rotate = lean(dx);
        const distance = Math.hypot(dx, dy);
        const over = trayAtPointer(event) ?? (distance > 40 ? aimed(dx, dy) : null);
        trays.forEach((t) => t.classList.toggle('is-over', t === over));
        // The stamp names the tray it is heading for, on the trailing corner (as LIKE / NOPE), stronger as it goes.
        if (over) {
          stamp.textContent = bins.find((x) => x.id === over.dataset.bin)?.label ?? '';
          stamp.dataset.side = dx < -40 ? 'right' : dx > 40 ? 'left' : 'top';
        }
        stamp.style.opacity = over ? Math.min(1, Math.max(0, (distance - 40) / 90)).toFixed(2) : '0';
        // The next card rises toward the top as this one goes.
        rise(Math.min(1, distance / THROW_DISTANCE));
      },
      onEnd: (swipe, event) => {
        node.classList.remove('is-dragging');
        trays.forEach((t) => t.classList.remove('is-over'));
        stamp.style.opacity = '0';
        rise(null);
        if (!swipe.cancelled && swipe.moved) {
          const distance = Math.hypot(swipe.dx, swipe.dy);
          const speed = Math.hypot(swipe.velocity.x, swipe.velocity.y);
          const thrown = distance > THROW_DISTANCE || (speed > THROW_SPEED && distance > THROW_NUDGE);
          // Where it was going when let go: where it is, carried on a little along its speed.
          const target = trayAtPointer(event) ?? (thrown ? aimed(swipe.dx + swipe.velocity.x * 150, swipe.dy + swipe.velocity.y * 150) : null);
          if (target) { drop(card.id, target.dataset.bin); return; }
        }
        backToDeck(node);
        if (!swipe.moved && !swipe.cancelled) select(card.id);
      },
    });
    // The keyboard: Enter picks the card up (then a tray), the arrows send it the way they point.
    node.addEventListener('click', (event) => { if (event.detail === 0) select(card.id); });
    node.addEventListener('keydown', (event) => {
      const way = { ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowRight: [1, 0] }[event.key];
      if (!way || !enabled || card.id !== topId()) return;
      event.preventDefault();
      const tray = aimed(way[0] * 100, way[1] * 100);
      if (tray) drop(card.id, tray.dataset.bin);
    });
    root.appendChild(node);
    return node;
  });
  const cardEl = (id) => cardEls.find((c) => c.dataset.card === id);
  const waiting = () => cards.filter((c) => !sorted.has(c.id));
  function topId() { return waiting()[0]?.id ?? null; }

  /** The card under the top one follows the swipe up toward the top (`p` 0-1), or settles back (null). */
  function rise(p) {
    const next = cardEl(waiting()[1]?.id);
    if (!next) return;
    if (p === null) { next.classList.remove('is-following'); next.style.setProperty('--deck', deckTransform(deckPose(1))); return; }
    next.classList.add('is-following');
    next.style.setProperty('--deck', deckTransform(deckPose(1 - p)));
  }
  /** Lays the waiting cards in the deck: the top one in full, the next two fanned out behind it, the rest unseen. */
  function restack() {
    waiting().forEach((card, depth) => {
      const node = cardEl(card.id);
      const shown = depth < DECK.shown;
      node.classList.remove('is-following');
      node.style.setProperty('--deck', depth ? deckTransform(deckPose(Math.min(depth, DECK.under.length - 1))) : 'none');
      node.style.setProperty('--deck-o', shown ? '1' : '0');
      node.style.zIndex = String(20 - depth);
      node.classList.toggle('is-top', depth === 0);
      node.classList.toggle('is-under', depth > 0);
      node.tabIndex = depth === 0 ? 0 : -1;
      if (depth === 0) node.removeAttribute('aria-hidden'); else node.setAttribute('aria-hidden', 'true');
    });
  }
  /** Springs a card back onto the deck from wherever the finger left it. */
  function backToDeck(node) {
    node.classList.add('is-returning');
    node.style.translate = '';
    node.style.rotate = '';
    setTimeout(() => node.classList.remove('is-returning'), 460);
  }
  function select(id) {
    if (!enabled || sorted.has(id) || id !== topId()) return;
    audio?.play('uiTap');
    selected = selected === id ? null : id;
    cardEls.forEach((c) => c.classList.toggle('is-selected', c.dataset.card === selected));
    root.classList.toggle('is-choosing', Boolean(selected));
  }
  /** Settles card `id` into tray `binId` (its slot in the tray's row of small cards); the deck moves up. */
  function settle(id, binId) {
    const node = cardEl(id);
    const tray = trayOf(binId);
    const hadFocus = document.activeElement === node;
    sorted.add(id);
    node.classList.remove('is-selected', 'is-dragging', 'is-top', 'is-returning');
    // The cards in a bin sit centred in it: one card in the middle; when the next arrives they make room side by side.
    const inBin = [...sorted].filter((c) => cards.find((x) => x.id === c)?.answer === binId);
    const total = cards.filter((x) => x.answer === binId).length;
    const t = boxIn(overlayEl, tray);
    const gap = 16;
    const rowLeft = t.left + (t.width - (inBin.length * SLOT.width + (inBin.length - 1) * gap)) / 2;
    // It flies there from where the swipe let it go: its lean and offset ease out as it shrinks into its slot.
    node.classList.add('is-sorted');
    node.style.translate = '';
    node.style.rotate = '';
    node.style.zIndex = '';
    node.style.setProperty('--deck', 'none');
    node.style.setProperty('--deck-o', '1');
    node.removeAttribute('aria-hidden');
    // Laid down straight on the floor, side by side.
    inBin.forEach((c, n) => {
      const laid = cardEl(c);
      place(laid, { left: Math.round(rowLeft + n * (SLOT.width + gap)), top: Math.round(t.top + SLOT.top), width: SLOT.width, height: SLOT.height });
      laid.style.setProperty('--lay', `perspective(${SLOT.perspective}px) rotateX(${SLOT.tilt}deg)`);
    });
    node.disabled = true;
    restack();
    if (hadFocus) cardEl(topId())?.focus({ preventScroll: true });
    tray.classList.add('is-receiving');
    setTimeout(() => tray.classList.remove('is-receiving'), 520);
    // The bin is full: its gold plate shines and the bin glows for good.
    if (inBin.length === total) setTimeout(() => { tray.classList.add('is-complete'); audio?.play('sparkle'); }, reduced() ? 0 : 420);
  }
  function drop(id, binId) {
    if (id !== topId()) return false;
    selected = null;
    cardEls.forEach((c) => c.classList.remove('is-selected'));
    root.classList.remove('is-choosing');
    const ok = onDrop?.(id, binId);
    const node = cardEl(id);
    if (ok) {
      audio?.play('stamp');
      settle(id, binId);
      if (sorted.size === cards.length) onAllSorted?.();
      return true;
    }
    // Wrong: the tray shows red for a moment and the card springs back onto the deck.
    audio?.play('softNo');
    const tray = trayOf(binId);
    tray.classList.add('is-wrong');
    node.classList.add('is-wrong');
    setTimeout(() => { tray.classList.remove('is-wrong'); node.classList.remove('is-wrong'); }, reduced() ? 0 : 700);
    backToDeck(node);
    return false;
  }

  restack();
  overlayEl.appendChild(root);
  // The deal (ws-deck-deal 620 ms, 110 ms apart) and the bins rising (460 ms from 300 ms, 90 ms apart) run to their end.
  const dealMs = Math.max(620 + (cards.length - 1) * 110, 300 + (bins.length - 1) * 90 + 460) + 60;
  const entered = enter(root, 'is-entering', reduced() ? 0 : dealMs);
  return {
    element: root,
    entered,
    get sorted() { return new Set(sorted); },
    setEnabled(value) { enabled = Boolean(value); root.classList.toggle('is-locked', !enabled); },
    /** Help: card `id` is swiped into its tray for the learner. */
    async assist(id, binId, { hand } = {}) {
      const node = cardEl(id);
      const from = boxIn(overlayEl, node);
      const to = boxIn(overlayEl, trayOf(binId));
      if (hand) await hand.drag([from.cx, from.cy], [to.cx, to.cy - 20]);
      audio?.play('stamp');
      settle(id, binId);
      if (sorted.size === cards.length) onAllSorted?.();
    },
    /** For the ghost hand: a swipe of the top card toward a tray that is not its own (overlay px), and its figure. */
    ghostPath() {
      const card = cards.find((c) => c.id === topId());
      if (!card) return null;
      const a = boxIn(overlayEl, cardEl(card.id));
      const b = boxIn(overlayEl, trayOf(bins.find((x) => x.id !== card.answer).id));   // shows the gesture, never the answer
      return { figure: cardEl(card.id).querySelector('svg'), from: [a.cx, a.cy], to: [b.cx, b.cy - 20] };
    },
    /** The QA play-through's targets, in client px: the top card (the only one that can be swiped) and the trays. */
    targets() {
      const centre = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
      const top = cards.find((c) => c.id === topId());
      return {
        cards: top ? [{ id: top.id, answer: top.answer, ...centre(cardEl(top.id)) }] : [],
        bins: Object.fromEntries(trays.map((t) => [t.dataset.bin, centre(t)])),
      };
    },
    remove: () => leave(root),
  };
}

/* ---------- Labelling: two triangles, four tags, two tags each ---------- */

export function createLabelBoard({ overlayEl, shapes, tags, audio, onPlace, onComplete }) {
  const root = element('div', 'ws-label');
  let enabled = true;
  let selected = null;
  const placed = new Map();          // tag id -> shape id
  const W = 690;
  const H = 496;
  const lefts = [70, 800];
  const boards = shapes.map((shape, index) => {
    const card = element('button', 'ws-label-card ws-interactive');
    card.type = 'button';
    card.dataset.shape = shape.id;
    card.setAttribute('aria-label', `Triangle ${shape.id}`);
    const figure = buildTriangleFigure(shape.spec, { width: W - 56, height: 386, pad: 22, maxScale: 120, labels: 'both', ticks: true, arcs: true, square: true, stroke: 5, labelSize: 25, radius: CARD_ARC_RADIUS });
    const slots = element('div', 'ws-label-card__slots', '<span class="ws-slot" data-by="sides"></span><span class="ws-slot" data-by="angles"></span>');
    card.append(figure.svg, slots);
    place(card, { left: lefts[index], top: 20, width: W, height: H });
    card.addEventListener('click', () => { if (enabled && selected) drop(selected, shape.id); });
    root.appendChild(card);
    return card;
  });
  const boardOf = (id) => boards.find((b) => b.dataset.shape === id);
  const tray = element('div', 'ws-label-tray');
  root.appendChild(tray);
  // The tags are mixed so neither the order nor the position gives a pairing away.
  const order = [tags[2], tags[0], tags[3], tags[1]].filter(Boolean);
  const tagEls = order.map((tag, index) => {
    const node = element('button', 'ws-tag ws-tag--loose ws-interactive', `${STATE_PILLS}${escapeHtml(tag.text)}`);
    node.type = 'button';
    node.dataset.tag = tag.id;
    node.style.setProperty('--i', String(index));
    makeDraggable(node, {
      hostEl: overlayEl,
      enabled: () => enabled && !placed.has(tag.id),
      onStart: () => { node.classList.add('is-dragging'); audio?.play('vertexPick'); },
      onMove: (dx, dy) => {
        node.style.translate = `${dx}px ${dy}px`;
        const over = boardUnder(node);
        boards.forEach((b) => b.classList.toggle('is-over', b === over));
      },
      onEnd: (moved) => {
        node.classList.remove('is-dragging');
        const over = moved ? boardUnder(node) : null;
        boards.forEach((b) => b.classList.remove('is-over'));
        if (over) { drop(tag.id, over.dataset.shape); return; }
        node.style.translate = '';
        if (!moved) select(tag.id);
      },
    });
    tray.appendChild(node);
    return node;
  });
  const tagEl = (id) => tagEls.find((t) => t.dataset.tag === id);
  function boardUnder(node) {
    const r = node.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    return boards.find((b) => { const q = b.getBoundingClientRect(); return cx > q.left && cx < q.right && cy > q.top && cy < q.bottom + 30; }) ?? null;
  }
  function select(id) {
    if (!enabled || placed.has(id)) return;
    audio?.play('uiTap');
    selected = selected === id ? null : id;
    tagEls.forEach((t) => t.classList.toggle('is-selected', t.dataset.tag === selected));
    root.classList.toggle('is-choosing', Boolean(selected));
  }
  async function settle(tagId, shapeId) {
    const node = tagEl(tagId);
    const tag = tags.find((t) => t.id === tagId);
    const slot = boardOf(shapeId).querySelector(`.ws-slot[data-by="${tag.by}"]`);
    placed.set(tagId, shapeId);
    const before = node.getBoundingClientRect();
    node.style.translate = '';
    node.classList.remove('is-selected', 'is-dragging', 'ws-tag--loose');
    node.querySelectorAll('.ws-pill').forEach((pill) => pill.remove());       // a name plate now, not an answer
    node.classList.add('is-placed', `ws-tag--${tagId}`);
    node.disabled = true;
    slot.appendChild(node);
    slot.classList.add('is-filled');
    await flipFrom(node, before, 380);
  }
  function drop(tagId, shapeId) {
    selected = null;
    tagEls.forEach((t) => t.classList.remove('is-selected'));
    root.classList.remove('is-choosing');
    const shape = shapes.find((s) => s.id === shapeId);
    const ok = shape.answers.includes(tagId);
    onPlace?.(tagId, shapeId, ok);
    const node = tagEl(tagId);
    if (ok) {
      audio?.play('stamp');
      settle(tagId, shapeId);
      if (placed.size === tags.length) onComplete?.();
      return;
    }
    audio?.play('softNo');
    const card = boardOf(shapeId);
    card.classList.add('is-wrong');
    node.classList.add('is-wrong');
    setTimeout(() => { card.classList.remove('is-wrong'); node.classList.remove('is-wrong'); }, reduced() ? 0 : 700);
    node.classList.add('is-returning');
    node.style.translate = '';
    setTimeout(() => node.classList.remove('is-returning'), 460);
  }
  overlayEl.appendChild(root);
  const entered = enter(root, 'is-entering', reduced() ? 0 : 460 + (tagEls.length - 1) * 80 + 60);   // ws-rise-in, 80 ms apart
  return {
    element: root,
    entered,
    setEnabled(value) { enabled = Boolean(value); root.classList.toggle('is-locked', !enabled); },
    /** Help: every tag still loose is carried to its triangle. */
    async assistAll({ hand } = {}) {
      for (const tag of tags) {
        if (placed.has(tag.id)) continue;
        const shape = shapes.find((s) => s.answers.includes(tag.id));
        const from = boxIn(overlayEl, tagEl(tag.id));
        const to = boxIn(overlayEl, boardOf(shape.id));
        if (hand) await hand.drag([from.cx, from.cy], [to.cx, to.top + to.height - 40]);
        audio?.play('stamp');
        await settle(tag.id, shape.id);
      }
      if (placed.size === tags.length) onComplete?.();
    },
    ghostPath() {
      const tag = tags.find((t) => !placed.has(t.id));
      if (!tag) return null;
      const a = boxIn(overlayEl, tagEl(tag.id));
      const b = boxIn(overlayEl, boards[0]);
      return { from: [a.cx, a.cy], to: [b.cx, b.cy] };
    },
    targets() {
      const centre = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
      return {
        tags: tags.filter((t) => !placed.has(t.id)).map((t) => ({ id: t.id, ...centre(tagEl(t.id)) })),
        shapes: shapes.map((s) => ({ id: s.id, answers: s.answers, ...centre(boardOf(s.id)) })),
      };
    },
    remove: () => leave(root),
  };
}

/* ---------- The bridge plan: the game's truss drawn on the blueprint, made of the lesson's triangles ---------- */

/**
 * The game's own bridge (js/data/bridge-geometry.js there): a camelback truss quay to quay, 1472 x 357 game px. It is
 * laid out at 0.9 over a shallow canal at the foot of the sheet, so the plan is the bridge the learner will build; the
 * recap's cards are collected in a row over it (`setScale` makes room for the handoff's call to action).
 *
 * Every member is cut at the joints on it, so the plan can be drawn either way and never draws a piece twice:
 * stage by stage in the game's build order (`draw`), or kind by kind as the recap lands them (`landKind`: the
 * triangle that landed at once, the kind's others pencilled in), then `drawRest` for the members no triangle owns.
 * `panel(kind)` is the triangle a kind is explained on, where it stands in the bridge (the equilateral panels are
 * 21 m a side, so every length is whole metres).
 */
// The recap's cards sit in a row at the top of the sheet (8-204); the plan's top chord at y 240 puts its canal floor
// at the paper's foot (635). For the handoff it eases to 0.76 with its top chord at 222 (ending at 522), so the call
// to action takes its usual place at the foot (544).
export const BRIDGE_PLAN = Object.freeze({ top: 240, scale: 1, cardsTop: 8, roomy: Object.freeze({ scale: 0.76, top: 222 }) });
export function createBridgeDrawing({ overlayEl }) {
  const G = { deckY: 672, left: 224, right: 1696, end: 216, equal: 412 };
  const topY = G.deckY - (G.equal * Math.sqrt(3)) / 2;
  const S = 0.9;
  const X = (x) => 780 + (x - (G.left + G.right) / 2) * S;
  const Y = (y) => 356 + (y - G.deckY) * S;
  const centre = (G.left + G.right) / 2;
  const mir = ([x, y]) => [2 * centre - x, y];
  const B0 = [G.left, G.deckY]; const B1 = [G.left + G.end, G.deckY]; const B2 = [B1[0] + G.equal, G.deckY];
  const T0 = [(B0[0] + B1[0]) / 2, G.deckY - 147]; const T1 = [(B1[0] + B2[0]) / 2, topY]; const T2 = [centre, topY];
  const along = ([x1, y1], [x2, y2], x) => [x, y1 + ((x - x1) / (x2 - x1)) * (y2 - y1)];
  const N = {
    B0, B1, B2, B3: mir(B2), B4: mir(B1), B5: mir(B0), T0, T1, T2, T3: mir(T1), T4: mir(T0),
    M0: [T0[0], G.deckY], M1: [T1[0], G.deckY], M2: [T2[0], G.deckY], M3: [mir(T1)[0], G.deckY], M4: [mir(T0)[0], G.deckY],
    P1: along(T0, T1, B1[0]), Q2: [B2[0], topY],
  };
  N.P4 = mir(N.P1); N.Q3 = mir(N.Q2);
  const V = (name) => [X(N[name][0]), Y(N[name][1])];
  // The six tasks in the game's order: members drawn stage by stage, panels named by kind; `explain` is the panel
  // the recap writes the reason on.
  const STAGES = [
    { kind: 'isosceles', members: ['B0-B2', 'B2-B3', 'B3-B5', 'B2-T2', 'T2-B3'], panels: [['B2', 'T2', 'B3']], explain: 0 },
    { kind: 'equilateral', members: ['B1-T1', 'T1-B2', 'B3-T3', 'T3-B4'], panels: [['B1', 'T1', 'B2'], ['B3', 'T3', 'B4']], explain: 0 },
    { kind: 'scalene', members: ['T1-T2'], panels: [['T1', 'B2', 'T2']], explain: 0 },
    { kind: 'acute', members: ['T2-T3', 'B0-T0', 'T0-B1', 'B5-T4', 'T4-B4'], panels: [['T2', 'B3', 'T3'], ['B4', 'T4', 'B5'], ['B0', 'T0', 'B1']], explain: 0 },
    { kind: 'right', members: ['T0-M0', 'T1-M1', 'T2-M2', 'T3-M3', 'T4-M4', 'B2-Q2', 'B3-Q3'], panels: [['M1', 'B2', 'T1'], ['B1', 'M1', 'T1'], ['T3', 'Q3', 'B3'], ['B3', 'M3', 'T3']], explain: 1 },
    { kind: 'obtuse', members: ['P1-T1', 'T0-P1', 'P4-T3', 'T4-P4', 'B1-P1', 'B4-P4'], panels: [['P4', 'B4', 'T3'], ['P1', 'B1', 'T1']], explain: 1 },
  ];
  const svg = svgEl('svg', { class: 'ws-bridge', viewBox: '0 0 1560 640', 'aria-hidden': 'true' });
  const P = (p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
  const deck = Y(G.deckY);
  const xL = X(G.left);
  const xR = X(G.right);
  // The canal: quays at both ends, three piers under B1, the centre and B4, the water between them.
  const ground = svgEl('g', { class: 'ws-bridge__ground' });
  const water = deck + 36;
  const floor = deck + 66;
  let wave = `M ${xL + 20} ${water}`;
  for (let x = xL + 20; x < xR - 20; x += 40) wave += ` q 10 -7 20 0 t 20 0`;
  ground.append(
    svgEl('path', { class: 'ws-bridge__pool', d: `${wave} L ${xR - 20} ${floor} L ${xL + 20} ${floor} Z` }),
    svgEl('path', { class: 'ws-bridge__water', d: wave }),
    svgEl('path', { class: 'ws-bridge__bank', d: `M 36 ${deck + 12} L ${xL + 12} ${deck + 12} L ${xL + 28} ${floor + 4} L 36 ${floor + 4} Z` }),
    svgEl('path', { class: 'ws-bridge__bank', d: `M 1524 ${deck + 12} L ${xR - 12} ${deck + 12} L ${xR - 28} ${floor + 4} L 1524 ${floor + 4} Z` }),
  );
  for (const n of ['B1', 'M2', 'B4']) {
    const x = V(n)[0];
    ground.appendChild(svgEl('rect', { class: 'ws-bridge__pier', x: (x - 18).toFixed(1), y: (deck + 12).toFixed(1), width: 36, height: (floor - deck - 12).toFixed(1), rx: 3 }));
  }
  ground.appendChild(svgEl('rect', { class: 'ws-bridge__slab', x: (xL - 8).toFixed(1), y: (deck + 2).toFixed(1), width: (xR - xL + 16).toFixed(1), height: 11, rx: 3 }));
  const fills = svgEl('g', { class: 'ws-bridge__fills' });
  const groups = STAGES.map((stage) => ({
    ...stage,
    els: stage.panels.map((names) => {
      const el = svgEl('polygon', { class: `ws-bridge__panel ws-bridge__panel--${stage.kind}`, points: names.map((n) => P(V(n))).join(' ') });
      fills.appendChild(el);
      return el;
    }),
  }));
  // Members cut at their joints: the joints on a-b in order from a.
  const names = Object.keys(N);
  function joints(a, b) {
    const [ax, ay] = N[a];
    const dx = N[b][0] - ax;
    const dy = N[b][1] - ay;
    const len2 = dx * dx + dy * dy;
    return names
      .map((n) => ({ n, t: ((N[n][0] - ax) * dx + (N[n][1] - ay) * dy) / len2, off: Math.abs((N[n][0] - ax) * dy - (N[n][1] - ay) * dx) / Math.sqrt(len2) }))
      .filter((j) => j.t > -1e-6 && j.t < 1 + 1e-6 && j.off < 0.5)
      .sort((p, q) => p.t - q.t)
      .map((j) => j.n);
  }
  const members = svgEl('g', { class: 'ws-bridge__members' });
  const pieces = new Map();
  /** The pieces of a-b (made on first use), in drawing order. */
  function piecesOf(a, b) {
    const js = joints(a, b);
    return js.slice(1).map((n, k) => {
      const m = js[k];
      const key = [m, n].sort().join('|');
      if (!pieces.has(key)) {
        const [p, q] = [V(m), V(n)];
        const line = svgEl('line', { class: 'ws-bridge__member', x1: p[0].toFixed(1), y1: p[1].toFixed(1), x2: q[0].toFixed(1), y2: q[1].toFixed(1) });
        const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
        line.style.strokeDasharray = `${length} ${length}`;
        line.style.strokeDashoffset = String(length);
        line.style.opacity = '0';                    // until it is drawn (a round cap would show as a dot)
        members.appendChild(line);
        pieces.set(key, { line, length, ends: [m, n], drawn: false });
      }
      return pieces.get(key);
    });
  }
  const memberIds = STAGES.flatMap((stage) => stage.members);
  memberIds.forEach((id) => piecesOf(...id.split('-')));       // every piece exists from the start, undrawn
  const nodes = svgEl('g', { class: 'ws-bridge__nodes' });
  const nodeEls = {};
  for (const name of names) {
    const [x, y] = V(name);
    nodeEls[name] = svgEl('circle', { class: 'ws-bridge__node', cx: x.toFixed(1), cy: y.toFixed(1), r: 6 });
    nodes.appendChild(nodeEls[name]);
  }
  svg.append(ground, fills, members, nodes);
  // Scaled about the sheet's middle, its top chord (y 31 in the drawing) at `top`.
  const view = { s: 1, tx: 0, ty: 0, top: BRIDGE_PLAN.top };
  function setView(k, top = view.top) {
    Object.assign(view, { s: k, top, tx: 780 * (1 - k), ty: top - 31 * k });
    svg.style.transformOrigin = '0 0';
    svg.style.transform = `translate(${view.tx.toFixed(1)}px, ${view.ty.toFixed(1)}px) scale(${k})`;
  }
  setView(BRIDGE_PLAN.scale, BRIDGE_PLAN.top);
  overlayEl.appendChild(svg);
  const toOverlay = ([x, y]) => [view.tx + x * view.s, view.ty + y * view.s];

  const wait = (ms) => new Promise((r) => setTimeout(r, reduced() ? 0 : ms));
  const setNode = (name) => nodeEls[name].classList.add('is-set');
  // The pencil follows the newest stroke's growing end (strokes overlap a little, so it glides from one to the next
  // rather than jumping), and lifts off a moment after the last one.
  const banner = () => svg.closest('.workshop')?.querySelector('.ws-narration:not([hidden])')?.getBoundingClientRect() ?? null;
  const pen = createDraftingPen(svg, { reduced, avoid: banner });
  const follow = { piece: null, at: null, raf: 0, last: 0, liftTimer: 0 };
  function tipOf(p) {
    const left = parseFloat(getComputedStyle(p.line).strokeDashoffset) || 0;
    const t = Math.min(1, Math.max(0, 1 - left / p.length));
    const [a, b] = p.ends.map(V);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
  function followFrame(now) {
    const target = tipOf(follow.piece);
    const k = Math.min(1, (now - follow.last) / 45);
    follow.last = now;
    follow.at = follow.at ? follow.at.map((v, i) => v + (target[i] - v) * k) : target;
    pen.moveTo(follow.at[0], follow.at[1], 1 / view.s);
    follow.raf = requestAnimationFrame(followFrame);
  }
  function penOnto(p) {
    clearTimeout(follow.liftTimer);
    follow.piece = p;
    if (!follow.raf) {
      follow.last = performance.now();
      follow.at = null;
      followFrame(follow.last);
      pen.show();
    }
  }
  function penOff() {
    clearTimeout(follow.liftTimer);
    follow.liftTimer = setTimeout(() => {
      pen.hide();
      setTimeout(() => { if (!svg.querySelector('.ws-pen.is-on')) { cancelAnimationFrame(follow.raf); follow.raf = 0; } }, 260);
    }, 220);
  }
  /** Pencils the pieces in, one after another (a piece already drawn is skipped); its joints are set as it starts. */
  async function pencil(list, { audio, ms }) {
    const todo = list.filter((p) => !p.drawn);
    for (const p of todo) {
      p.drawn = true;
      p.line.style.opacity = '';
      p.ends.forEach(setNode);
      if (reduced()) { p.line.style.strokeDashoffset = '0'; continue; }
      p.line.animate([{ strokeDashoffset: p.length }, { strokeDashoffset: 0 }], { duration: ms * 1.6, easing: 'ease-in-out', fill: 'forwards' });
      penOnto(p);
      audio?.play('pencil', { seconds: ms / 1000 });
      await wait(ms);
    }
    await wait(todo.length ? ms * 1.6 : 0);
    if (todo.length) penOff();
    for (const p of todo) { p.line.style.strokeDasharray = ''; p.line.style.strokeDashoffset = ''; p.line.getAnimations?.().forEach((a) => a.cancel()); }
    if ([...pieces.values()].every((p) => p.drawn)) svg.classList.add('is-drawn');
  }
  const panelPieces = (g) => g.panels.flatMap(([a, b, c]) => [...piecesOf(a, b), ...piecesOf(b, c), ...piecesOf(c, a)]);
  const groupOf = (kind) => groups.find((g) => g.kind === kind);
  /** Only this kind's panels take their colour (overlapping panels never mix); null clears them all. */
  function focus(kind) {
    groups.forEach((g) => g.els.forEach((el) => el.classList.toggle('is-lit', g.kind === kind)));
    groupOf(kind)?.els.forEach((el) => playClassAnimation(el, 'is-flash', 600));
  }
  const explained = (g) => g.panels[g.explain].map(V);
  const centroidOf = (pts) => pts.reduce((acc, p) => [acc[0] + p[0] / 3, acc[1] + p[1] / 3], [0, 0]);
  const PX_PER_M = (G.equal * S) / 21;
  const ANGLE_KINDS = ['acute', 'right', 'obtuse'];
  return {
    element: svg,
    /** Draws the members stage by stage (the game's build order) with the pen. */
    async draw({ audio, perMemberMs = 120 } = {}) {
      for (const id of memberIds) await pencil(piecesOf(...id.split('-')), { audio, ms: perMemberMs });
    },
    /** One kind's own triangles pencilled in (sides another kind already drew are not drawn again). */
    drawKind: (kind, { audio, ms = 140 } = {}) => pencil(panelPieces(groupOf(kind)), { audio, ms }),
    /** A kind's triangle has landed on its panel: that panel's members are in at once, then the kind's other
     *  triangles are pencilled in. */
    landKind(kind, { audio, ms = 110 } = {}) {
      const g = groupOf(kind);
      const [a, b, c] = g.panels[g.explain];
      for (const p of [...piecesOf(a, b), ...piecesOf(b, c), ...piecesOf(c, a)]) {
        if (p.drawn) continue;
        p.drawn = true;
        Object.assign(p.line.style, { opacity: '', strokeDasharray: '', strokeDashoffset: '' });
        p.ends.forEach(setNode);
      }
      return pencil(panelPieces(g), { audio, ms });
    },
    /** The members no triangle owns (the verticals, the struts to the end posts): the frame is complete. */
    drawRest: ({ audio, ms = 130 } = {}) => pencil([...pieces.values()], { audio, ms }),
    focus,
    /** Eases the plan to scale k, its top chord at `top`. */
    async setScale(k, { top = view.top, ms = 700 } = {}) {
      svg.style.transition = reduced() || !ms ? 'none' : `transform ${ms}ms cubic-bezier(0.3, 0.9, 0.3, 1)`;
      setView(k, top);
      await wait(ms);
      svg.style.transition = '';
    },
    /** The middle of the triangle a kind is explained on, on the overlay (where its card is made). */
    pointOf: (kind) => toOverlay(centroidOf(explained(groupOf(kind)))),
    /** The triangle a kind is explained on, as it stands in the plan now: its corners on the overlay, the px per
     *  metre there, and whether the kind is told by its angles. */
    panel(kind) {
      const g = groupOf(kind);
      return { kind, points: explained(g).map(toOverlay), pxPerMetre: PX_PER_M * view.s, byAngles: ANGLE_KINDS.includes(kind) };
    },
    remove: () => leave(svg, 400),
  };
}

/* ---------- The recap: each kind explained on its own card, in focus; its triangle then sets on the bridge ---------- */
/**
 * "Let's summarise what we learned": a row of six places across the top of the sheet, the bridge plan under it. Each
 * kind in turn comes up in focus (`focus(i)`): the sheet blurs and the kind's card stands big in the middle with its
 * clear example triangle (the lesson's own figure); its name and its rule are written on it as they are said, the
 * triangle's marks and values appearing one by one. Then the triangle jumps out of the card and, as it flies, takes the
 * shape of the kind's triangle in the bridge and sets exactly there; the card goes to its place in the row. A
 * collected card can be lit (the handoff) and, once `tappable`, tapped to see its explanation again: the same focus,
 * coming out of its place in the row.
 */
const RECAP_ROW = Object.freeze({ width: 220, height: 196, gap: 16 });
/** The card in focus: big in the middle of the sheet, its triangle centred over its name (the rule is said and
 *  written in the narration strip, over the blur, as every other line of the lesson). Overlay px. */
const FOCUS = Object.freeze({
  card: Object.freeze({ left: 400, top: 14, width: 760, height: 612 }),
  figure: Object.freeze({ left: 430, top: 40, width: 700, height: 470 }),
  nameTop: 520,                                      // in the card
});
/**
 * A kind's name plate (the recap's cards and the card in focus): a bolted brass plate like the trays' plates and the
 * bridge's gold bolts, the name engraved; nothing else on it (user 2026-12-14: "redesign this tag ... according to the
 * lesson theme"; then "we dont need this icon").
 */
function kindPlateHtml(item, className) {
  return `<span class="ws-kind-plate ${className}">${escapeHtml(item.name)}</span>`;
}
/** A recap item's example triangle, its values in the lesson's own style (lengths with ticks, or angles with arcs). */
function itemFigure(item, box, options) {
  const bySides = item.labels === 'sides';
  return buildTriangleFigure(item.spec, { ...box, labels: item.labels, ticks: bySides, arcs: !bySides, square: true, ...options });
}
/**
 * Which corner of `to` each corner of `from` flies to: of the six ways to pair them, the one that moves them least
 * once both are brought to the same middle and size, so the triangle never turns inside out on its way.
 */
export function pairCorners(from, to) {
  const norm = (pts) => {
    const c = [0, 1].map((k) => pts.reduce((sum, p) => sum + p[k], 0) / 3);
    const r = Math.sqrt(pts.reduce((sum, p) => sum + (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2, 0) / 3) || 1;
    return pts.map((p) => [(p[0] - c[0]) / r, (p[1] - c[1]) / r]);
  };
  const a = norm(from);
  const b = norm(to);
  const orders = [[0, 1, 2], [1, 2, 0], [2, 0, 1], [0, 2, 1], [2, 1, 0], [1, 0, 2]];
  const cost = (o) => o.reduce((sum, j, i) => sum + (a[i][0] - b[j][0]) ** 2 + (a[i][1] - b[j][1]) ** 2, 0);
  const best = orders.reduce((x, y) => (cost(y) < cost(x) ? y : x));
  return best.map((j) => to[j]);
}
/** The transform (origin 0 0 of the overlay) that puts box `to` where box `from` is. */
const boxToBox = (from, to) => {
  const sx = from.width / to.width;
  const sy = from.height / to.height;
  return `translate(${(from.left - to.left * sx).toFixed(1)}px, ${(from.top - to.top * sy).toFixed(1)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
};

export function createRecapBoard({ overlayEl, items, top = BRIDGE_PLAN.cardsTop, onTap = null }) {
  const root = element('div', 'ws-recap');
  const { width: W, height: H, gap: GAP } = RECAP_ROW;
  const left0 = Math.round((1560 - (items.length * W + (items.length - 1) * GAP)) / 2);
  const box = (index) => ({ left: left0 + index * (W + GAP), top, width: W, height: H });
  const cards = items.map((item, index) => {
    const card = element('button', `ws-recap-card ws-recap-card--${item.tone}`);
    card.type = 'button';
    card.disabled = true;
    card.dataset.kind = item.tone;
    card.setAttribute('aria-label', `${item.name}. ${item.text}`);
    // The kind's example triangle and its name (the rule is on the big card while it is explained).
    const figure = itemFigure(item, { width: W - 40, height: 128, pad: 2 }, { stroke: 4, labelSize: 18, radius: 22 });
    figure.svg.classList.add('ws-recap-card__figure');
    card.append(figure.svg);
    card.insertAdjacentHTML('beforeend', kindPlateHtml(item, 'ws-recap-card__name'));
    place(card, box(index));
    card.hidden = true;
    card.addEventListener('click', () => { if (!card.disabled) { squashCard(card); onTap?.(index); } });
    root.appendChild(card);
    return card;
  });
  const squashCard = (card) => playClassAnimation(card, 'is-tapped', 300);
  overlayEl.appendChild(root);

  /**
   * Kind i in focus. The sheet blurs (the narration strip stays clear above it, with the rule) and its card comes up
   * big in the middle: popping up there, or out of its place in the row (`fromRow`). Returns its steps:
   *   showName() / showRule({ audio }) the name on the card, then the triangle's marks and values one by one;
   *   jump(points) the triangle leaps out of the card in an arc, taking the shape of `points` (its place on the plan,
   *   overlay px) as it goes, and sets there as the blur clears; toSlot() the card goes to its place in the row;
   *   dispose() ends it at once (always safe).
   */
  function focus(i, { fromRow = false } = {}) {
    const item = items[i];
    const row = cards[i];
    const layer = element('div', `ws-focus ws-recap-card--${item.tone}`, `<span class="ws-focus__scrim"></span>
      <div class="ws-focus__pane">
        <div class="ws-focus__card">
          ${kindPlateHtml(item, 'ws-focus__name')}
        </div>
      </div>`);
    const pane = layer.querySelector('.ws-focus__pane');
    const cardEl = place(layer.querySelector('.ws-focus__card'), FOCUS.card);
    const nameEl = layer.querySelector('.ws-focus__name');
    nameEl.style.top = `${FOCUS.nameTop}px`;
    // As big as the card allows (no size cap): the diagram is the point of the card in focus.
    const figure = itemFigure(item, { width: FOCUS.figure.width, height: FOCUS.figure.height, pad: 10, maxScale: Infinity }, { stroke: 8, labelSize: 36, radius: 56 });
    figure.svg.classList.add('ws-focus__figure');
    place(figure.svg, FOCUS.figure);
    // The triangle is a solid piece in its kind's colour (as its panels on the plan), so it can be lifted out whole.
    const pointsOf = (pts) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    figure.svg.prepend(svgEl('polygon', { class: 'ws-focus__fill', points: pointsOf(figure.vertices) }));
    const marks = [...figure.svg.querySelectorAll('.ws-figure__marks > *, .ws-figure__tick')];
    const values = [...figure.svg.querySelectorAll('.ws-figure__label')];
    [...marks, ...values].forEach((el) => el.classList.add('ws-note-part'));
    pane.appendChild(figure.svg);
    overlayEl.appendChild(layer);
    if (fromRow) row.classList.add('is-away');
    let disposed = false;
    let slotting = null;
    let flyer = null;                                      // the piece in flight (on the overlay)
    const wait = (ms) => new Promise((r) => setTimeout(r, reduced() ? 0 : ms));
    /** The card shrinks away to its place in the row (begun as the triangle leaves it, so the plan is in view when it lands). */
    const toRow = () => {
      if (!slotting) {
        layer.classList.add('is-closing');
        slotting = reduced() ? Promise.resolve() : pane.animate([{ transform: 'none' }, { transform: boxToBox(box(i), FOCUS.card) }],
          { duration: 640, easing: 'cubic-bezier(0.45, 0, 0.25, 1)', fill: 'forwards' }).finished.catch(() => {});
      }
      return slotting;
    };

    let opened = Promise.resolve();
    requestAnimationFrame(() => layer.classList.add('is-open'));          // the blur fades in (CSS)
    if (!reduced()) {
      const start = fromRow ? { transform: boxToBox(box(i), FOCUS.card), opacity: 1 } : { transform: 'translate(780px, 330px) scale(0.55) translate(-780px, -330px)', opacity: 0 };
      opened = pane.animate([start, { transform: 'none', opacity: 1 }], { duration: fromRow ? 560 : 520, easing: 'cubic-bezier(0.3, 1.25, 0.5, 1)' }).finished.catch(() => {});
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      layer.remove();
      if (flyer && !flyer.getAnimations().length) { flyer.remove(); flyer = null; }   // cut short mid-flight
      row.hidden = false;
      row.classList.remove('is-away');
      row.classList.add('is-collected');
    }
    return {
      opened,
      showName() { nameEl.classList.add('is-shown'); },
      async showRule({ audio, gapMs = 260 } = {}) {
        marks.forEach((el) => el.classList.add('is-shown'));
        for (const el of values) {
          if (disposed) return;
          el.classList.add('is-shown');
          audio?.play('bloop');
          await wait(gapMs);
        }
      },
      async jump(points) {
        layer.classList.add('is-jumping');                 // the blur clears; the marks, values and rule fade (CSS)
        if (reduced() || disposed) return;
        // The piece that flies: the card's triangle, on the overlay; each corner goes to its partner on the plan.
        const from = figure.vertices.map(([x, y]) => [x + FOCUS.figure.left, y + FOCUS.figure.top]);
        const to = pairCorners(from, points);
        // On the overlay itself, not in the focus layer: it outlives the card's trip to the row and fades on its panel.
        flyer = svgEl('svg', { class: `ws-focus__flyer ws-recap-card--${item.tone}`, viewBox: '0 0 1560 640', 'aria-hidden': 'true' });
        flyer.dataset.kind = item.tone;
        const piece = svgEl('polygon', { class: 'ws-focus__piece', points: pointsOf(from) });
        flyer.appendChild(piece);
        overlayEl.appendChild(flyer);
        await wait(180);                                   // its values fade off first
        // The coloured piece lifts out of the drawing: the card keeps its outline and its name, so what goes to the
        // row reads as that kind's card, not an empty frame.
        figure.svg.querySelector('.ws-focus__fill').style.visibility = 'hidden';
        toRow();                                           // the card heads for the row as the triangle heads for the plan
        const ms = 900;
        const t0 = performance.now();
        await new Promise((resolve) => {
          const step = (now) => {
            if (disposed) { resolve(); return; }
            const t = Math.min(1, (now - t0) / ms);
            const e = t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
            const lift = 150 * Math.sin(Math.PI * t);       // up out of the card, over and down onto its place
            piece.setAttribute('points', pointsOf(from.map((p, k) => [p[0] + (to[k][0] - p[0]) * e, p[1] + (to[k][1] - p[1]) * e - lift])));
            if (t < 1) requestAnimationFrame(step); else resolve();
          };
          requestAnimationFrame(step);
        });
        // Set: it gives way to the plan's own triangle, lit beneath it.
        const leaving = flyer;
        leaving.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 360, delay: 140, fill: 'forwards' }).finished
          .catch(() => {}).then(() => { leaving.remove(); if (flyer === leaving) flyer = null; });
      },
      async toSlot() {
        if (disposed) return;
        await toRow();
        dispose();
        playClassAnimation(row, 'is-landed', 420);
      },
      dispose,
    };
  }

  return {
    element: root,
    cards,
    focus,
    /** Every card in its place at once (the handoff entered on its own). */
    collectAll() { cards.forEach((c) => { c.hidden = false; c.classList.add('is-collected'); }); },
    /** Card i takes the focus (the others step back). */
    light(i) {
      root.classList.add('is-focused');
      cards.forEach((c, k) => c.classList.toggle('is-lit', k === i));
    },
    unlight() { root.classList.remove('is-focused'); cards.forEach((c) => c.classList.remove('is-lit')); },
    /** All six hop together, one after another. */
    async hop() {
      cards.forEach((c, k) => setTimeout(() => playClassAnimation(c, 'is-hop', 520), reduced() ? 0 : k * 90));
      await new Promise((r) => setTimeout(r, reduced() ? 0 : cards.length * 90 + 520));
    },
    /** Cards can be tapped to see their explanation again. */
    setTappable(on) { root.classList.toggle('is-tappable', on); cards.forEach((c) => { c.disabled = !on; }); },
    remove: () => leave(root, 400),
  };
}

/* ---------- The ghost hand: shows the gesture after a moment of idling, and carries the help ---------- */
const HAND_SVG = `<svg class="ws-ghost__hand" viewBox="-4 -4 76 90" aria-hidden="true"><path d="M20 7c0-3.6 2.9-6.5 6.5-6.5S33 3.4 33 7v25.5l3.4-1.3c3.2-1.2 6.8.3 8.1 3.4l.3.7 2.7-1c3.2-1.1 6.7.4 8 3.6l.4 1 2-.6c3.3-1 6.8.8 7.8 4.1.2.7.3 1.4.3 2.1V58c0 11.6-9.4 21-21 21h-6.4c-7.8 0-15-4.3-18.6-11.3L2.6 47.4c-1.6-3.1-.4-6.9 2.7-8.5 2.8-1.5 6.2-.7 8.1 1.8L20 49V7z" fill="#F7F1E4" stroke="#233F54" stroke-width="3.2" stroke-linejoin="round"/><path d="M33 33v12M45 35v10M55 38v8" stroke="#233F54" stroke-width="2.6" stroke-linecap="round" opacity=".55"/></svg>`;
export function createGhostHand({ hostEl }) {
  const root = element('div', 'ws-ghost', `<span class="ws-ghost__card"></span><span class="ws-ghost__dot"></span>${HAND_SVG}`);
  const cardEl = root.querySelector('.ws-ghost__card');
  root.hidden = true;
  hostEl.appendChild(root);
  let anim = null;
  const at = ([x, y], extra = {}) => ({ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`, ...extra });
  /** Appear on the first point, press, travel through the rest, hold, fade. */
  function dragFrames(pts) {
    const step = 0.62 / Math.max(1, pts.length - 1);
    const frames = [at(pts[0], { opacity: 0, offset: 0 }), at(pts[0], { opacity: 1, offset: 0.12 }), at(pts[0], { opacity: 1, offset: 0.22 })];
    pts.slice(1).forEach((p, i) => frames.push(at(p, { opacity: 1, offset: 0.22 + step * (i + 1) })));
    frames.push(at(pts[pts.length - 1], { opacity: 1, offset: 0.9 }), at(pts[pts.length - 1], { opacity: 0, offset: 1 }));
    return frames;
  }
  function play(frames, duration, { pressed = false, carrying = false } = {}) {
    anim?.cancel();
    if (reduced()) return Promise.resolve();
    root.hidden = false;
    root.style.transform = '';
    root.classList.toggle('is-dragging', pressed);
    root.classList.toggle('is-carrying', carrying);
    anim = root.animate(frames, { duration, easing: 'ease-in-out', fill: 'forwards' });
    return anim.finished.then(() => { root.hidden = true; }).catch(() => {});
  }
  return {
    element: root,
    /** Press on `from`, carry along `path`, let go at the end. */
    drag(from, ...path) {
      return play(dragFrames([from, ...path]), 1100 + 650 * path.length, { pressed: true });
    },
    /** The same gesture with a small see-through copy of a card (`figure`, an SVG) held above the finger. */
    carry(figure, from, ...path) {
      cardEl.replaceChildren(...(figure ? [figure.cloneNode(true)] : []));
      return play(dragFrames([from, ...path]), 1100 + 650 * path.length, { pressed: true, carrying: true });
    },
    /** Point along the choices one after another (no tap: it never picks one). */
    point(points) {
      if (!points.length) return Promise.resolve();
      const step = 0.8 / points.length;
      const frames = [at(points[0], { opacity: 0, offset: 0 })];
      points.forEach((p, i) => { frames.push(at(p, { opacity: 1, offset: 0.08 + step * i })); frames.push(at([p[0], p[1] + 10], { opacity: 1, offset: 0.08 + step * i + step * 0.45 })); });
      frames.push(at(points[points.length - 1], { opacity: 0, offset: 1 }));
      return play(frames, 900 * points.length + 600);
    },
    /** Follows a point live (the help moving a corner): 'start' shows it pressed, 'end' lets go. */
    follow(point, phase = 'move') {
      anim?.cancel();
      anim = null;
      root.hidden = false;
      root.classList.add('is-dragging');
      root.classList.remove('is-carrying');
      root.style.opacity = '1';
      root.style.transform = `translate(${point[0].toFixed(1)}px, ${point[1].toFixed(1)}px)`;
      if (phase === 'end') setTimeout(() => { root.hidden = true; root.style.opacity = ''; root.classList.remove('is-dragging'); }, reduced() ? 0 : 500);
    },
    stop() { anim?.cancel(); anim = null; root.hidden = true; },
    remove() { this.stop(); root.remove(); },
  };
}
