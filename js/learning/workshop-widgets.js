/**
 * The blueprint's widgets: buttons, name tags, the praise chip, answer options (a row or a column whose chosen
 * answer becomes a tag), the multi-select grid, the sorting board, the labelling board, the bridge drawing and
 * the ghost hand. Each returns plain DOM plus a small API; the flow (learning-flow.js) decides when they appear.
 * All are CSS and SVG (no images). Before an answer every option looks the same: no colour, size or motion
 * gives the answer away.
 */
import { buildTriangleFigure, drawTriangleGroup, CARD_ARC_RADIUS } from './triangle-figure.js';
import { svgEl } from './triangle-draw.js';
import { playClassAnimation, prefersReducedMotion } from '../core/motion.js';

/**
 * Every image the lesson's widgets paint (styles/learning.css and the tape), preloaded while the title and the hook
 * play: a pill, card or tray never shows up without its art, and the red / green answer pills are ready before the
 * first tap (they blinked blank while they loaded).
 */
export const WIDGET_IMAGES = ['btn-uiPrimary', 'btn-uiNav', 'btn-uiSuccess', 'btn-uiDanger', 'card-frame-v2', 'sort-bin', 'tape-case']
  .map((name) => `assets/images/workshop/${name}.webp`);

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

/* ---------- Buttons ---------- */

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

/** "Great job!" / "Amazing work!": the praise for an answer the learner found on their own. */
export function createPraise({ overlayEl, text, at }) {
  const chip = element('div', 'ws-praise', escapeHtml(text));   // words only: no tick icon
  const { center = false, ...where } = at ?? {};
  place(chip, where);
  if (center) chip.classList.add('ws-praise--centred');
  overlayEl.appendChild(chip);
  enter(chip, 'is-entering', 560);
  return { element: chip, remove: () => leave(chip) };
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
    const button = element('button', `ws-option ws-interactive${option.length > 14 ? ' ws-option--long' : ''}`, `<span class="ws-option__text">${escapeHtml(option)}</span>`);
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
    /** The right answer stays as a tag; the other options leave and it slides to where they were. */
    async keepAsTag(option, { tone } = {}) {
      const button = find(option);
      if (!button) return null;
      const others = buttons.filter((b) => b !== button);
      await Promise.all(others.map((b) => leave(b, 300)));
      const before = button.getBoundingClientRect();
      const tag = element('div', `ws-tag ws-tag--${tone ?? 'plain'}`, escapeHtml(option));
      tag.dataset.option = option;
      button.replaceWith(tag);
      root.classList.add('is-settled');
      await flipFrom(tag, before, 420);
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
    /** Takes a tag in (from wherever it is now, smoothly). */
    async adopt(tag) {
      const before = tag.getBoundingClientRect();
      dock.appendChild(tag);
      await flipFrom(tag, before, 520);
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

/* ---------- Sorting: every triangle on view at once, three trays below ---------- */

/** Where the bench cards and the trays sit (overlay px); pure, so the tests can check what stands over what. */
export function sortLayout(cardCount, binCount, width = 1560) {
  const CARD = 318;
  const GAP = 40;
  const TRAY = 440;                          // the bin art's shape: 440 x 189
  const TRAY_GAP = 56;
  const rowLeft = Math.round((width - (cardCount * CARD + (cardCount - 1) * GAP)) / 2);
  const traysLeft = Math.round((width - (binCount * TRAY + (binCount - 1) * TRAY_GAP)) / 2);
  return {
    card: CARD,
    tray: TRAY,
    cards: Array.from({ length: cardCount }, (_, i) => ({ left: rowLeft + i * (CARD + GAP), top: 28 })),
    trays: Array.from({ length: binCount }, (_, i) => ({ left: traysLeft + i * (TRAY + TRAY_GAP), top: 436 })),
  };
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
 * Four cards on the bench, in a fixed order that never lines up with the trays (the card above a tray is never
 * its answer); a card is dragged (or tapped, then its tray tapped) into a tray. A right drop sinks in with a
 * stamp; a wrong one is shown red and goes back to its own place.
 */
export function createSortBoard({ overlayEl, cards, bins, audio, onDrop, onAllSorted }) {
  const root = element('div', 'ws-sort');
  let enabled = true;
  let selected = null;
  const sorted = new Set();
  const layout = sortLayout(cards.length, bins.length);
  const CARD = layout.card;

  const trays = bins.map((bin, index) => {
    const tray = element('button', 'ws-tray ws-interactive', `<span class="ws-tray__slots"></span><span class="ws-tray__label">${escapeHtml(bin.label)}</span>`);
    tray.type = 'button';
    tray.dataset.bin = bin.id;
    tray.style.setProperty('--i', String(index));
    tray.setAttribute('aria-label', `${bin.label} tray`);
    place(tray, { ...layout.trays[index], width: layout.tray });
    tray.addEventListener('click', () => { if (enabled && selected) drop(selected, bin.id); });
    root.appendChild(tray);
    return tray;
  });
  const trayOf = (id) => trays.find((t) => t.dataset.bin === id);

  const cardEls = cards.map((card, index) => {
    const node = element('button', 'ws-sort-card ws-interactive');
    node.type = 'button';
    node.dataset.card = card.id;
    node.style.setProperty('--i', String(index));
    node.setAttribute('aria-label', `Triangle ${card.id}`);
    const figure = buildTriangleFigure(card.spec, { width: CARD - 52, height: CARD - 48, pad: 6, labels: 'sides', ticks: true, stroke: 5, labelSize: 23 });
    node.append(figure.svg);
    place(node, { ...layout.cards[index], width: CARD, height: CARD });
    makeDraggable(node, {
      hostEl: overlayEl,
      enabled: () => enabled && !sorted.has(card.id),
      onStart: () => { node.classList.add('is-dragging'); audio?.play('vertexPick'); },
      onMove: (dx, dy, event) => {
        node.style.translate = `${dx}px ${dy}px`;
        const over = trayUnder(node, event);
        trays.forEach((t) => t.classList.toggle('is-over', t === over));
      },
      onEnd: (moved, event) => {
        node.classList.remove('is-dragging');
        const over = moved ? trayUnder(node, event) : null;
        trays.forEach((t) => t.classList.remove('is-over'));
        if (over) { drop(card.id, over.dataset.bin); return; }
        node.style.translate = '';
        if (!moved) select(card.id);
      },
    });
    root.appendChild(node);
    return node;
  });
  const cardEl = (id) => cardEls.find((c) => c.dataset.card === id);

  /**
   * The tray a dragged card is dropped in: the one under the finger, else the one the card covers most (at least a
   * fifth of the card over it). Not the card's centre: a big card held by its top can cover a tray while its centre
   * is still above it, and it bounced home (user: "when i drag card bounce back?").
   */
  function trayUnder(node, event = null) {
    if (event) {
      const hit = trays.find((t) => { const b = t.getBoundingClientRect(); return event.clientX > b.left && event.clientX < b.right && event.clientY > b.top - 30 && event.clientY < b.bottom; });
      if (hit) return hit;
    }
    const r = node.getBoundingClientRect();
    let best = null;
    let bestArea = r.width * r.height * 0.2;
    for (const t of trays) {
      const b = t.getBoundingClientRect();
      const area = Math.max(0, Math.min(r.right, b.right) - Math.max(r.left, b.left)) * Math.max(0, Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top));
      if (area > bestArea) { best = t; bestArea = area; }
    }
    return best;
  }
  function select(id) {
    if (!enabled || sorted.has(id)) return;
    audio?.play('uiTap');
    selected = selected === id ? null : id;
    cardEls.forEach((c) => c.classList.toggle('is-selected', c.dataset.card === selected));
    root.classList.toggle('is-choosing', Boolean(selected));
  }
  /** Settles card `id` into tray `binId` (its slot in the tray's row of small cards). */
  function settle(id, binId) {
    const node = cardEl(id);
    const tray = trayOf(binId);
    sorted.add(id);
    node.classList.remove('is-selected', 'is-dragging');
    // The cards in a bin sit centred in it: one card in the middle; when the next arrives they make room side by side.
    const inBin = [...sorted].filter((c) => cards.find((x) => x.id === c)?.answer === binId);
    const inTray = inBin.length - 1;
    const total = cards.filter((x) => x.answer === binId).length;
    const t = boxIn(overlayEl, tray);
    const rowLeft = t.left + (t.width - (inBin.length * 104 + (inBin.length - 1) * 14)) / 2;
    node.style.translate = '';
    node.classList.add('is-sorted');
    inBin.forEach((c, n) => place(cardEl(c), { left: Math.round(rowLeft + n * 118), top: Math.round(t.top + 14), width: 104, height: 104 }));
    node.disabled = true;
    tray.classList.add('is-receiving');
    setTimeout(() => tray.classList.remove('is-receiving'), 520);
    // The bin is full: its gold plate shines and the bin glows for good.
    if (inTray + 1 === total) setTimeout(() => { tray.classList.add('is-complete'); audio?.play('sparkle'); }, reduced() ? 0 : 420);
  }
  function drop(id, binId) {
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
    // Wrong: the tray shows red for a moment and the card goes home.
    audio?.play('softNo');
    const tray = trayOf(binId);
    tray.classList.add('is-wrong');
    node.classList.add('is-wrong');
    setTimeout(() => { tray.classList.remove('is-wrong'); node.classList.remove('is-wrong'); }, reduced() ? 0 : 700);
    node.classList.add('is-returning');
    node.style.translate = '';
    setTimeout(() => node.classList.remove('is-returning'), 460);
    return false;
  }

  overlayEl.appendChild(root);
  // The deal (ws-deal 620 ms, 120 ms apart) and the bins rising (460 ms from 300 ms, 90 ms apart) run to their end.
  const dealMs = Math.max(620 + (cards.length - 1) * 120, 300 + (bins.length - 1) * 90 + 460) + 60;
  const entered = enter(root, 'is-entering', reduced() ? 0 : dealMs);
  return {
    element: root,
    entered,
    get sorted() { return new Set(sorted); },
    setEnabled(value) { enabled = Boolean(value); root.classList.toggle('is-locked', !enabled); },
    /** Help: card `id` is carried into its tray for the learner. */
    async assist(id, binId, { hand } = {}) {
      const node = cardEl(id);
      const from = boxIn(overlayEl, node);
      const to = boxIn(overlayEl, trayOf(binId));
      if (hand) await hand.drag([from.cx, from.cy], [to.cx, to.cy - 20]);
      audio?.play('stamp');
      settle(id, binId);
      if (sorted.size === cards.length) onAllSorted?.();
    },
    /** For the ghost hand: from the first unsorted card to its own tray (overlay px), and its figure. */
    ghostPath() {
      const card = cards.find((c) => !sorted.has(c.id));
      if (!card) return null;
      const a = boxIn(overlayEl, cardEl(card.id));
      const b = boxIn(overlayEl, trayOf(bins.find((x) => x.id !== card.answer).id));   // shows the gesture, never the answer
      return { figure: cardEl(card.id).querySelector('svg'), from: [a.cx, a.cy], to: [b.cx, b.cy - 20] };
    },
    /** The QA play-through's targets, in client px. */
    targets() {
      const centre = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
      return {
        cards: cards.filter((c) => !sorted.has(c.id)).map((c) => ({ id: c.id, answer: c.answer, ...centre(cardEl(c.id)) })),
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
    const node = element('button', 'ws-tag ws-tag--loose ws-interactive', escapeHtml(tag.text));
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
 * laid out at 0.9 with its deck at y 356 at the top of the sheet, over a shallow canal, so the plan is the bridge the
 * learner will build; the recap's cards are collected in a row under it (`setScale` makes room for the handoff).
 *
 * Every member is cut at the joints on it, so the plan can be drawn either way and never draws a piece twice:
 * stage by stage in the game's build order (`draw`), or kind by kind as the recap names them (`drawKind`, each
 * kind's own triangles pencilled in), then `drawRest` for the members no triangle owns. `explain(kind)` writes a
 * kind's reason on one of its triangles, where it stands in the bridge: its lengths (the equilateral panels are
 * 21 m a side, so every length is whole metres) or its angles.
 */
// The plan's top sits at y 4; at 0.96 it ends at 383 with the recap's cards under it (398-622, clear of the paper's
// taped corners). For the handoff it eases to 0.77 (ends at 308) and the cards move up to 322, so the call to action
// takes its usual place at the foot (556).
export const BRIDGE_PLAN = Object.freeze({ top: 4, scale: 0.96, bottom: 383, cardsTop: 398, roomy: { scale: 0.74, cardsTop: 304 } });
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
  const notes = svgEl('g', { class: 'ws-bridge__notes' });
  svg.append(ground, fills, members, nodes, notes);
  // Scaled about the stage's top-left so the plan's top sits at BRIDGE_PLAN.top (the truss's top chord is at y 31).
  const view = { s: 1, tx: 0, ty: 0 };
  function setView(k) {
    Object.assign(view, { s: k, tx: 780 * (1 - k), ty: BRIDGE_PLAN.top - 31 * k });
    svg.style.transformOrigin = '0 0';
    svg.style.transform = `translate(${view.tx.toFixed(1)}px, ${view.ty.toFixed(1)}px) scale(${k})`;
  }
  setView(BRIDGE_PLAN.scale);
  overlayEl.appendChild(svg);
  const toOverlay = ([x, y]) => [view.tx + x * view.s, view.ty + y * view.s];

  const wait = (ms) => new Promise((r) => setTimeout(r, reduced() ? 0 : ms));
  const setNode = (name) => nodeEls[name].classList.add('is-set');
  /** Pencils the pieces in, one after another (a piece already drawn is skipped); its joints are set as it starts. */
  async function pencil(list, { audio, ms }) {
    const todo = list.filter((p) => !p.drawn);
    for (const p of todo) {
      p.drawn = true;
      p.line.style.opacity = '';
      p.ends.forEach(setNode);
      if (reduced()) { p.line.style.strokeDashoffset = '0'; continue; }
      p.line.animate([{ strokeDashoffset: p.length }, { strokeDashoffset: 0 }], { duration: ms * 1.6, easing: 'ease-in-out', fill: 'forwards' });
      audio?.play('pencil', { seconds: ms / 1000 });
      await wait(ms);
    }
    await wait(todo.length ? ms * 1.6 : 0);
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
    drawKind: (kind, { audio, ms = 190 } = {}) => pencil(panelPieces(groupOf(kind)), { audio, ms }),
    /** The members no triangle owns (the verticals, the struts to the end posts): the frame is complete. */
    drawRest: ({ audio, ms = 130 } = {}) => pencil([...pieces.values()], { audio, ms }),
    focus,
    /** Eases the plan to scale k about the top of the sheet. */
    async setScale(k, { ms = 700 } = {}) {
      svg.style.transition = reduced() || !ms ? 'none' : `transform ${ms}ms cubic-bezier(0.3, 0.9, 0.3, 1)`;
      setView(k);
      await wait(ms);
      svg.style.transition = '';
    },
    /** The middle of the triangle a kind is explained on, on the overlay (where its card is made). */
    pointOf: (kind) => toOverlay(centroidOf(explained(groupOf(kind)))),
    /**
     * The reason, written on the kind's triangle in the bridge: tick marks and lengths in metres, or the corner marks
     * and degrees (the lesson's own figure style; the bridge's members are the triangle's sides). `reveal` shows the
     * marks, then the values one by one; `fade` takes them away. One kind's notes at a time.
     */
    explain(kind) {
      notes.replaceChildren();
      const byAngles = ANGLE_KINDS.includes(kind);
      const drawn = drawTriangleGroup(explained(groupOf(kind)), {
        labels: byAngles ? 'angles' : 'sides', ticks: !byAngles, arcs: byAngles, square: true,
        stroke: 7, labelSize: 30, radius: 46, pxPerCm: PX_PER_M, unit: 'm', className: `ws-bridge__note ws-bridge__note--${kind}`,
      });
      notes.appendChild(drawn.group);
      const marks = [...drawn.group.querySelectorAll('.ws-figure__marks > *, .ws-figure__tick')];
      const values = [...drawn.group.querySelectorAll('.ws-figure__label')];
      [...marks, ...values].forEach((el) => el.classList.add('ws-note-part'));
      return {
        async reveal({ audio, gapMs = 240 } = {}) {
          marks.forEach((el) => el.classList.add('is-shown'));
          for (const el of values) {
            if (!drawn.group.isConnected) return;
            el.classList.add('is-shown');
            audio?.play('bloop');
            await wait(gapMs);
          }
        },
        fade() {
          if (!drawn.group.isConnected) return;
          drawn.group.classList.add('is-fading');
          setTimeout(() => drawn.group.remove(), reduced() ? 0 : 360);
        },
      };
    },
    remove: () => leave(svg, 400),
  };
}

/* ---------- The recap: the cards collected in a row under the bridge plan ---------- */
/**
 * "Let's summarise what we learned": a row of six places across the sheet under the plan. Once a kind has been
 * explained on the bridge, its card (figure and name plate) is made on that triangle and flies down into its place. A card
 * can be lit (the one in focus; the others step back) and, once `tappable`, tapped to see its explanation again.
 * Cards 232 x 224.
 */
export function createRecapBoard({ overlayEl, items, top = BRIDGE_PLAN.cardsTop, onTap = null }) {
  const root = element('div', 'ws-recap');
  const W = 232;
  const H = 224;
  const GAP = 16;
  const left0 = Math.round((1560 - (items.length * W + (items.length - 1) * GAP)) / 2);
  const box = (index) => ({ left: left0 + index * (W + GAP), top, width: W, height: H });
  const cards = items.map((item, index) => {
    const card = element('button', `ws-recap-card ws-recap-card--${item.tone}`);
    card.type = 'button';
    card.disabled = true;
    card.dataset.kind = item.tone;
    card.setAttribute('aria-label', `${item.name}. ${item.text}`);
    // The figure and its name: the rule itself is said, and written on the bridge, so the card keeps the room for
    // a big figure.
    const figure = buildTriangleFigure(item.spec, {
      width: W - 44, height: 144, pad: 2, labels: item.labels, ticks: item.labels === 'sides', arcs: item.labels === 'angles',
      square: true, stroke: 4, labelSize: 19, radius: 24,
    });
    figure.svg.classList.add('ws-recap-card__figure');
    const name = element('span', 'ws-tag ws-recap-card__name', `<i class="ws-recap-card__swatch"></i>${escapeHtml(item.name)}`);
    card.append(figure.svg, name);
    place(card, box(index));
    card.hidden = true;
    card.addEventListener('click', () => { if (!card.disabled) { squashCard(card); onTap?.(index); } });
    root.appendChild(card);
    return card;
  });
  const squashCard = (card) => playClassAnimation(card, 'is-tapped', 300);
  overlayEl.appendChild(root);
  return {
    element: root,
    cards,
    /**
     * Card i is made at `from` (overlay px, the middle of its triangle on the bridge) and flies in an arc down into
     * its slot; resolves as it lands.
     */
    async collect(i, from) {
      const card = cards[i];
      const b = box(i);
      card.hidden = false;
      card.classList.add('is-collected');
      if (reduced()) return;
      const dx = from[0] - (b.left + W / 2);
      const dy = from[1] - (b.top + H / 2);
      const anim = card.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(0.2)`, opacity: 0 },
        { transform: `translate(${dx}px, ${dy}px) scale(0.5)`, opacity: 1, offset: 0.2 },
        { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 70}px) scale(0.8) rotate(-4deg)`, opacity: 1, offset: 0.6 },
        { transform: 'none', opacity: 1 },
      ], { duration: 760, easing: 'cubic-bezier(0.45, 0, 0.25, 1)' });
      await anim.finished.catch(() => {});
      playClassAnimation(card, 'is-landed', 420);
    },
    /** Every card in its slot at once (the handoff entered on its own). */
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
    /** The row moves up to y `to` (the handoff makes room for its call to action). */
    async moveTo(to, { ms = 700 } = {}) {
      root.style.transition = reduced() || !ms ? 'none' : `transform ${ms}ms cubic-bezier(0.3, 0.9, 0.3, 1)`;
      root.style.transform = `translateY(${to - top}px)`;
      await new Promise((r) => setTimeout(r, reduced() ? 0 : ms));
      root.style.transition = '';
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
