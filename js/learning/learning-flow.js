/**
 * Runs the Triangle Workshop from its content map, one screen at a time, on one cancellable timeline.
 *
 * Every screen moves through the same states (ENTERING → NARRATING / DEMONSTRATING → WAITING_FOR_INPUT /
 * INTERACTING → CHECKING → FEEDBACK → REINFORCING → TRANSITIONING); the card's data-state gates pointer input,
 * so only one state ever accepts it and animations never fight a tap. Answers also carry a feedback state
 * (ready → interacting → validating → incorrect → retry … → correct | assisted → transitioning): a wrong answer
 * is spoken to, the third one is shown how (a drag: the second, and why it works), and a helped answer is
 * recorded as helped.
 *
 * One triangle model: the live triangle keeps its corners from screen to screen; the camera frames it for each
 * screen (zooming in or out never changes a corner, a length or an angle). Only the learner's drag, or the help
 * after two misses, moves a corner.
 */
import { LEARNING_SCREENS, LEARNING_COPY, SHAPE_TAGS } from './learning-content.js';
import { layoutFromSpec, goalMet, measure, snapVertex, solutionFor } from './triangle-model.js';
import { fitRow } from './triangle-figure.js';
import { sideLabelPoint, outwardNormal } from './triangle-draw.js';
import {
  createPillButton, createBadge, createOptions, createTagDock,
  createMultiGrid, createSortBoard, createLabelBoard, createBridgeDrawing, createGhostHand, createRecapBoard, BRIDGE_PLAN } from './workshop-widgets.js';
import { createSequenceScope, wait, isAbortError, prefersReducedMotion } from '../core/motion.js';
import { burst, burstOn, rain, squash, createStreak } from './workshop-juice.js';

const VIEW = Object.freeze({ width: 1560, height: 640 });
/** Where each layout frames the shape (view px): room left for the name tag, the answers or the column. */
const ROOM = Object.freeze({
  // Nothing under the shape (drawing, counting, measuring): it takes the whole sheet, centred on the paper (which runs
  // a little past the 640 stage).
  open: { x: 150, y: 16, w: 1260, h: 624 },
  // Big: the shape takes the board, leaving room under it only for its name tag / answers (user: "show diagram big").
  center: { x: 150, y: 16, w: 1260, h: 493 },
  // A drag: the shape takes the sheet down to the foot while it is worked on (nothing goes under it yet); solved, it
  // eases up into \`center\` to leave the lane for its praise / name (the screen after frames it the same way).
  drag: { x: 150, y: 16, w: 1260, h: 588 },
  stack: { x: 150, y: 12, w: 1260, h: 483 },
  side: { x: 24, y: 16, w: 900, h: 612 },
  // A question beside its shape (L19, L20, CFU05): the shape big on the left, the answers stacked on the right; the
  // right answer jumps onto the lane under the shape as its name plate (user: "diagram big on the left side").
  split: { x: 40, y: 12, w: 860, h: 508 },
});
const MAX_ZOOM = 1.6;
/** The answers' lane at the foot of the paper (every question screen, and the CHECK / go buttons: one place). */
const ANSWER_TOP = VIEW.height - 96;          // 84 px pills (the other lessons' size), ending 28 px above the paper's foot
/** The split layout: kept answers (name plates) in a row under the shape; the answers' column on the right, level
 * with the middle of the shape's room. */
const SPLIT = Object.freeze({ plates: { left: 470, top: ANSWER_TOP + 14 }, answersLeft: 1010, middle: 12 + 508 / 2 });
const OPTION_HEIGHT = 84;
const OPTION_GAP = 14;
const LABEL_MARGIN = 62;                   // world px kept round the shape for its lengths (the tape's screen)
const PROTRACTOR_ROOM = 100;               // world px over and beside a corner for the protractor (radius <= 90)
const WORLD_CENTRE = Object.freeze({ cx: 780, cy: 320 });
const DRAG_BOUNDS = Object.freeze({ left: 70, top: 24, right: VIEW.width - 70, bottom: VIEW.height - 70 });
const COLUMN = Object.freeze({ left: 960, top: 96 });   // the answers / tags column beside the shape (side layout)
const SIDE_ORDER = [0, 2, 1];              // left, right, bottom
const CORNER_ORDER = [0, 2, 1];            // top, right, left: clockwise
const FAIL_LIMIT = 3;                      // the third completed wrong try brings the help
const DRAG_FAIL_LIMIT = FAIL_LIMIT;        // a drag too: the third real miss brings the worked answer, shown and explained (L-04)
/** The word of a drag's explanation on which its reason lights up (the equal lengths, the corner). */
const EXPLAIN_CUE = Object.freeze({ isosceles: 'same length', equilateral: 'same length', right: 'square corner', obtuse: 'wider' });
/** A shape that meets each drag goal, if the help cannot find a nearby one (never expected). */
const GOAL_FALLBACK = Object.freeze({
  isosceles: { sides: [5, 6, 5] }, equilateral: { sides: [5, 5, 5] },
  right: { angles: [55, 90, 35], base: 5 }, obtuse: { angles: [110, 40, 30], base: 6 },
});
const TAG_TONE = Object.fromEntries(Object.entries(SHAPE_TAGS).map(([key, text]) => [text, key]));

function abortError() {
  const error = new Error('Sequence cancelled');
  error.name = 'AbortError';
  return error;
}
function withSignal(promise, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(abortError()); return; }
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then((value) => { signal.removeEventListener('abort', onAbort); resolve(value); }, reject);
  });
}
const lines = (value) => (Array.isArray(value) ? value : value ? [value] : []);

export function createLearningFlow({ board, canvas, audio, fx, gameState, qa = false, manual: manualAtStart = false }) {
  let manual = manualAtStart;                // review aid: no auto-advance, every screen waits for Next
  const scope = createSequenceScope();
  let index = 0;
  let stopped = false;
  let pending = null;                        // a debug jump: the screen to run next
  let resolveNext = null;
  const listeners = new Set();
  const notify = () => { for (const fn of listeners) fn(); };
  let current = null;
  let state = 'ENTERING';
  let feedbackState = 'ready';
  let prepared = null;           // how the screen got its triangle: 'kept' (the same one) or 'new' (QA)
  let live = {};                             // widgets of the running screen, for the QA hooks
  let dock = null;                           // the answer tags that carry over L19 → L22
  let plan = null;                           // the recap's bridge plan and its cards, kept by the handoff
  let replays = 0;                           // a tapped card's explanation; a newer tap takes over
  const results = {};                        // per screen: { attempts, assisted, correct }
  const reduced = () => prefersReducedMotion();
  // While a debug jump is pending the signal stays aborted: scope.cancel() hands out a fresh signal at once, so a
  // step that does not stop on abort (a line of narration) would otherwise carry the old screen on with it.
  const ABORTED = (() => { const c = new AbortController(); c.abort(); return c.signal; })();
  const signal = () => (pending !== null ? ABORTED : scope.signal);
  const pause = (ms) => wait(reduced() ? 0 : ms, signal());

  function setState(name) {
    state = name;
    board.setState(name);
    gameState.update({ learningState: name });
  }
  function setFeedback(name) {
    feedbackState = name;
    board.root.dataset.feedback = name;
  }
  function record(screen, patch) {
    results[screen.id] = { attempts: 0, assisted: false, correct: false, ...(results[screen.id] ?? {}), ...patch };
    gameState.update({ learningResults: { ...results } });
  }

  /* ---------- The ghost hand ---------- */
  /**
   * After `firstMs` without a touch it shows the gesture once, then again every few seconds while the learner
   * idles; any touch on the card puts it away for a while. Returns a stop function.
   */
  function ghostGuide(show, { firstMs = 1400, everyMs = 5200, afterTouchMs = 7000 } = {}) {
    stopGhost();
    const hand = createGhostHand({ hostEl: board.overlayEl });
    let timer = 0;
    const schedule = (ms) => { clearTimeout(timer); timer = setTimeout(() => { if (state === 'INTERACTING' || state === 'WAITING_FOR_INPUT') show(hand); schedule(everyMs); }, ms); };
    const onTouch = () => { hand.stop(); schedule(afterTouchMs); };
    board.root.addEventListener('pointerdown', onTouch, true);
    schedule(firstMs);
    live.ghostStop = () => { clearTimeout(timer); board.root.removeEventListener('pointerdown', onTouch, true); hand.remove(); };
    return live.ghostStop;
  }
  function stopGhost() { live.ghostStop?.(); live.ghostStop = null; }
  function overlayPoint(el) {
    const o = board.overlayEl.getBoundingClientRect();
    const k = o.width / board.overlayEl.offsetWidth || 1;
    const r = el.getBoundingClientRect();
    return [(r.left + r.width / 2 - o.left) / k, (r.top + r.height / 2 - o.top) / k];
  }
  const pointAt = (selector) => (hand) => hand.point([...board.overlayEl.querySelectorAll(selector)].filter((el) => !el.disabled).map(overlayPoint));

  async function clearOverlay({ keepDock = false, keep = [] } = {}) {
    stopGhost();
    const children = [...board.overlayEl.children].filter((child) => !(keepDock && dock && child === dock.element) && !keep.includes(child));
    if (!keepDock && dock) dock = null;
    if (children.length) {
      if (!reduced()) {
        children.forEach((child) => child.classList.add('is-leaving'));
        await pause(380).catch(() => {});
      }
      children.forEach((child) => child.remove());
    }
    live = {};
  }

  /* ---------- Framing: the camera, never the corners ---------- */
  const OPEN_KINDS = new Set(['draw', 'count', 'measureSides', 'measureAngles', 'compare90']);
  const roomOf = (screen) => {
    return ROOM[screen.layout] ?? (OPEN_KINDS.has(screen.kind) ? ROOM.open : screen.kind === 'drag' ? ROOM.drag : ROOM.center);
  };
  /** The room of the screen after this one (a zoom into its triangle ends where that screen frames it). */
  const nextScreen = (screen) => LEARNING_SCREENS[LEARNING_SCREENS.indexOf(screen) + 1] ?? screen.next ?? {};
  const nextRoom = (screen) => roomOf(nextScreen(screen));
  /**
   * What the camera frames: the triangle's real ink (its corner dots and its lengths, wherever they sit), not a
   * uniform margin, so the shape fills the room (no empty band over a top corner that has no length above it).
   * A guided corner's target (drags) keeps room for its dot and lengths; the measuring screens keep room for their
   * tools (the protractor's half-disc over a corner, the tape's case past a corner).
   */
  function inkBox(pts, screen) {
    const tri = pts.slice(0, 3);
    const xs = [];
    const ys = [];
    const add = (x, y, hw, hh) => { xs.push(x - hw, x + hw); ys.push(y - hh, y + hh); };
    tri.forEach(([x, y]) => add(x, y, 22, 22));                        // the corner's dot, and its pulse
    for (let i = 0; i < 3; i += 1) {                                   // the length, placed as render() places it ("4.5 cm")
      const n = outwardNormal(tri, i);
      const nx = Math.abs(n[0]);
      const [lx, ly] = sideLabelPoint(tri, i, 34 + Math.abs(n[1]) * 20 + nx * (1 - nx) * 65);
      const cx = lx + n[0] * 65;
      add(cx, ly, 68, 24);
      // Its dimension line ends, and their extension marks, stand out past both corners (they reached the
      // narration banner over a top corner when only the dots were framed).
      const [a, b] = [tri[i], tri[(i + 1) % 3]];
      const off = (cx - a[0]) * n[0] + (ly - a[1]) * n[1] + 9;
      [a, b].forEach(([x, y]) => add(x + n[0] * off, y + n[1] * off, 6, 6));
    }
    pts.slice(3).forEach(([x, y]) => add(x, y, 60, 60));               // a drag's target corner
    if (screen?.kind === 'measureAngles') tri.forEach(([x, y]) => { xs.push(x - PROTRACTOR_ROOM, x + PROTRACTOR_ROOM); ys.push(y - PROTRACTOR_ROOM); });
    if (screen?.kind === 'measureSides') tri.forEach(([x, y]) => add(x, y, LABEL_MARGIN + 24, LABEL_MARGIN));
    // Left and right kept equal about the shape's own middle, so the shape (and what is centred under it) stays
    // centred on the sheet; top and bottom are the real ink (that is where the room was going to waste).
    const mid = (Math.min(...tri.map((p) => p[0])) + Math.max(...tri.map((p) => p[0]))) / 2;
    const half = Math.max(mid - Math.min(...xs), Math.max(...xs) - mid);
    const y = Math.min(...ys);
    return { x: mid - half, y, w: half * 2, h: Math.max(...ys) - y };
  }
  function cameraFor(room, pts = canvas.points, screen = current) {
    return canvas.cameraToFit(inkBox(pts, screen), room, MAX_ZOOM);
  }
  /** A solved drag: the shape eases up into the \`center\` room, leaving the lane under it for what is said of it. */
  async function makeRoomUnder() {
    const to = cameraFor(ROOM.center);
    const at = canvas.camera;
    if (Math.abs(at.k - to.k) < 0.004 && Math.abs(at.tx - to.tx) < 1 && Math.abs(at.ty - to.ty) < 1) return;
    await canvas.moveCamera(to, { duration: 900, signal: signal() });
  }
  /**
   * What the camera must keep in view: the triangle, and on a drag screen also the spot the guided corner has to
   * reach (a kept triangle can be big: the equilateral apex over L07's 6 cm base would sit above the drag area).
   */
  function framed(screen, pts) {
    if (screen.kind !== 'drag' || !screen.goal) return pts;
    const target = solutionFor(screen.goal, screen.hintVertex ?? 0, pts, null);
    return target && Number.isFinite(target[0]) && Number.isFinite(target[1]) ? [...pts, target] : pts;
  }
  /** The live triangle's box on the card (view px). */
  function viewBox() {
    const pts = canvas.points.map((p) => canvas.toView(p));
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys), cx: (Math.min(...xs) + Math.max(...xs)) / 2 };
  }
  function classificationOf(requires) {
    const m = canvas.measured;
    return ['scalene', 'isosceles', 'equilateral'].includes(requires) ? m.bySides : m.byAngles;
  }
  /** What a screen shows of its triangle at the start (classify screens reveal the angles themselves). */
  function startVisibility(screen) {
    const show = { ...(screen.show ?? {}) };
    if (screen.kind === 'classify') { delete show.angleArcs; delete show.angleLabels; delete show.square; }
    if (screen.questionMarks) show.questionMarks = true;
    return { sides: true, vertices: true, ...show };
  }
  async function prepareTriangle(screen) {
    canvas.clearTools();
    canvas.clearTones();
    canvas.clearEmphasis();
    canvas.clearChips();
    canvas.clearHint();
    canvas.setDrag({ enabled: false, goal: null });
    if (!screen.triangle) {
      // A screen of its own figures (rows, cards, boards): the live triangle leaves, the camera rests.
      await canvas.fadeOut({ signal: signal() });
      canvas.clearFigures();
      canvas.setCamera({ k: 1, tx: 0, ty: 0 });
      return;
    }
    const room = roomOf(screen);
    prepared = 'new';
    const shown = canvas.visible.sides;
    // Kept: the triangle on the sheet carries over. A screen that names a class (`requires`) keeps the learner's own
    // shape of that class; any other keeps it only if it IS this screen's triangle (same three lengths): a jump from
    // the review panel must not carry a 74-53-53 triangle into "this triangle is right-angled".
    const sameShape = () => {
      const lengths = (p) => [0, 1, 2].map((i) => Math.hypot(p[(i + 1) % 3][0] - p[i][0], p[(i + 1) % 3][1] - p[i][1])).sort((x, y) => x - y);
      const want = lengths(layoutFromSpec(screen.triangle, { ...WORLD_CENTRE, pxPerCm: canvas.pxPerCm }));
      const have = lengths(canvas.points);
      return want.every((v, i) => Math.abs(v - have[i]) <= Math.max(2, v * 0.02));
    };
    const keepable = screen.keep && shown && (screen.requires ? classificationOf(screen.requires) === screen.requires : sameShape());
    if (keepable) {
      // The same triangle, never reshaped (bug sheet L-03: L08's 5 / 5 / 6 cm stayed 5 / 5 / 6 into L09, where a
      // fallback once eased it into 5 / 5 / 5.3): only the camera moves, framing it and where its goal lies.
      prepared = 'kept';
      canvas.setVisible(startVisibility(screen), { merge: false });
      await canvas.moveCamera(cameraFor(room, framed(screen, canvas.points), screen), { duration: 950, signal: signal() });
      return;
    }
    if (shown || canvas.figures.length) {
      await canvas.fadeOut({ signal: signal() });
      canvas.clearFigures();
    }
    canvas.setZoom(1);
    const pts = layoutFromSpec(screen.triangle, { ...WORLD_CENTRE, pxPerCm: canvas.pxPerCm });
    canvas.setPoints(pts);
    canvas.setCamera(cameraFor(room, framed(screen, pts), screen));
    if (screen.kind === 'draw') {
      canvas.setVisible({ sides: false, vertices: false }, { merge: false, instant: true });
      return;
    }
    if (screen.fresh) {
      // A new example is drawn with the pen, then its measurements appear.
      setState('DEMONSTRATING');
      await canvas.drawIn({ signal: signal() });
    }
    canvas.setVisible(startVisibility(screen), { merge: false });
  }

  /* ---------- Shared beats ---------- */
  /** Speaks a line; `cues` ([{ phrase, run }]) fire on the spoken word; `tone` colours the box (correct / retry). */
  async function narrate(text, options = {}) {
    setState('NARRATING');
    const line = board.narrate(text, options);
    await withSignal(line.finished, signal());
  }
  /** A feedback line: spoken in the box with its tone, without changing the input state. */
  async function say(text, tone) {
    const line = board.narrate(text, { tone });
    await withSignal(line.finished, signal());
  }
  const fire = (fn) => () => { fn().catch(() => {}); };
  async function settle(text = '') {
    setState('REINFORCING');
    if (manual) return;
    await pause(500 + Math.min(900, String(text).length * 12));    // a short beat to read the line (was up to 4.9 s)
    setState('TRANSITIONING');
  }
  async function manualGate() {
    if (!manual) return;
    setState('WAITING_FOR_INPUT');
    notify();
    await withSignal(new Promise((resolve) => { resolveNext = resolve; }), signal());
    resolveNext = null;
    setState('TRANSITIONING');
  }
  /** A tag / praise centred under the live triangle (view px), clear of its lengths. */
  /** Clear of the bottom side's length at the camera's zoom (the lengths scale with it), plus a gap. */
  const belowLabels = (gap = 34) => Math.round(66 * (canvas.camera?.k ?? 1) + gap);
  function underTriangle(offset = belowLabels()) {
    const box = viewBox();
    return { left: Math.round(box.cx), top: Math.round(Math.min(box.bottom + offset, VIEW.height - 52)), center: true };
  }
  function nameTag(text, tone) {
    audio.play('stamp');
    const badge = createBadge({ overlayEl: board.overlayEl, text, tone, at: underTriangle() });
    setTimeout(() => { if (badge.element.isConnected) { burstOn(board.overlayEl, badge.element, { count: 14, spread: 120, colors: ['#ffc83d', '#ffffff', '#2d69ad'] }); audio.play('sparkle'); } }, reduced() ? 0 : 420);
    return badge;
  }

  /* ---------- Celebrations: on the spot, sized to the moment; a helped answer is never cheered ---------- */
  const streak = createStreak();
  /** A right answer the learner found: the chime climbs with the streak, confetti pops where it happened. */
  function cheerAt(point, { big = false, sound = 'correct' } = {}) {
    audio.play(sound, { pitch: streak.hit() });
    audio.play('pop');
    burst(board.overlayEl, point, big ? { count: 34, spread: 200 } : { count: 22, spread: 150 });
  }
  function cheerOn(el, options) {
    if (!el?.isConnected) return;
    squash(el);
    cheerAt(overlayPoint(el), options);
  }
  /** A miss: the streak starts again (the "no" is played by the caller). */
  const missed = () => streak.miss();
  /** A checkpoint passed on the learner's own: a fanfare and a shower over the board, twinkling as it falls. */
  function checkpointCheer() {
    audio.play('fanfare');
    rain(board.overlayEl);
    setTimeout(() => audio.play('sparkle'), reduced() ? 0 : 600);
  }
  const optionEl = (options, text) => [...options.element.querySelectorAll('.ws-option')].find((b) => b.textContent.trim() === text);
  async function pulseLabelsInOrder(indices, gapMs = canvas.traceMs.side + 80) {     // one light at a time
    gapMs = Math.max(gapMs, canvas.traceMs.side + 80);   // each bloop with its own side's light, never ahead of it
    for (const i of indices) {
      canvas.pulseSide(i);
      canvas.pulseSideLabel(i);
      audio.play('bloop');
      await pause(gapMs);
    }
  }
  async function pulseAnglesInOrder(indices, gapMs = canvas.traceMs.corner + 80) {
    gapMs = Math.max(gapMs, canvas.traceMs.corner + 80);
    for (const i of indices) {
      canvas.pulseAngle(i);
      audio.play('bloop');
      await pause(gapMs);
    }
  }
  const equalSideIndices = () => canvas.measured.equalSides.map((equal, i) => (equal ? i : -1)).filter((i) => i >= 0);
  /** Points the learner back at the measurements the answer rests on. */
  async function reinforce(kind) {
    const m = canvas.measured;
    if (kind === 'sides') await pulseLabelsInOrder(SIDE_ORDER);
    else if (kind === 'angles') await pulseAnglesInOrder(CORNER_ORDER);
    else if (kind === 'equalSides') { canvas.emphasiseSides(equalSideIndices(), { together: true }); audio.play('bloop'); await pause(canvas.traceMs.side + 80); }
    else if (kind === 'rightAngle' && m.rightAt >= 0) { canvas.emphasiseAngles([m.rightAt]); await pulseAnglesInOrder([m.rightAt]); }
    else if (kind === 'obtuseAngle' && m.obtuseAt >= 0) { canvas.emphasiseAngles([m.obtuseAt]); await pulseAnglesInOrder([m.obtuseAt]); }
    await pause(200);
    canvas.clearEmphasis();
  }
  const FOOT = ANSWER_TOP;
  async function continueButton({ text = LEARNING_COPY.continue, tone = 'continue', top = FOOT } = {}) {
    await pause(300);
    setState('WAITING_FOR_INPUT');
    let resolvePressed;
    const pressed = new Promise((resolve) => { resolvePressed = resolve; });
    const button = createPillButton({ overlayEl: board.overlayEl, text, tone, at: { center: true, top }, onPress: () => { audio.play('uiTap'); resolvePressed(); } });
    live.continue = button;
    await withSignal(pressed, signal());
    button.pressOnce();
    setState('TRANSITIONING');
    setFeedback('transitioning');
    await button.remove();
    live.continue = null;
  }

  /* ---------- Example rows (L03, recalls, T01): figures drawn side by side on the card ---------- */
  /**
   * Three figures side by side, at one scale (so they compare), standing on one baseline, as big as the sheet lets
   * them: the row (and whatever goes under it, `below`: the name plates, in one line) fills the paper's width or its
   * height (stage y 0 to the foot margin; the paper runs to about 650), whichever is reached first.
   */
  const ROW_AREA = Object.freeze({ left: 36, right: VIEW.width - 36, top: 6, bottom: 628 });
  function rowItems(specs, { labels = null, ticks = false, arcs = false, below = 0 } = {}) {
    const look = { labels, arcs, square: true, labelSize: 26, radius: 40 };
    const strokeAt = (s) => (10 * s) / canvas.basePxPerCm;   // at the zoom it matches the live triangle's 10 px line
    const row = fitRow(specs, {
      width: ROW_AREA.right - ROW_AREA.left, height: ROW_AREA.bottom - ROW_AREA.top - below, gap: 56,
      maxScale: canvas.basePxPerCm * 1.2, stroke: strokeAt, ...look,
    });
    const y = ROW_AREA.top + (ROW_AREA.bottom - ROW_AREA.top - row.height - below) / 2;
    const items = row.figures.map((f) => ({
      vertices: f.vertices.map(([vx, vy]) => [vx + ROW_AREA.left, vy + y]),
      cx: f.cx + ROW_AREA.left,
      pxPerCm: row.scale, ticks, stroke: strokeAt(row.scale), ...look,
    }));
    items.bottom = y + row.height;                         // under the lowest value: where the plates' line starts
    return items;
  }
  /**
   * The camera move into figure `k` that ends exactly where the live triangle (`spec`, about to replace it) will
   * sit in `room`; then the live one takes its place. Same shape, same place: the cut cannot be seen.
   */
  async function zoomIntoFigure(k, spec, room, { duration = 1500, next = null } = {}) {
    const figure = canvas.figures[k];
    const livePts = layoutFromSpec(spec, { ...WORLD_CENTRE, pxPerCm: canvas.basePxPerCm });
    const target = next ? cameraFor(room, framed(next, livePts), next) : cameraFor(room, livePts);   // ends where the next screen frames it
    // The live corners are the figure's, scaled by r and shifted by c: P = r·F + c. Seen through `target`,
    // P lands at target.k·(r·F + c) + target.t, so the end camera is k = target.k·r, t = target.k·c + target.t.
    const r = canvas.basePxPerCm / figure.item.pxPerCm;
    const c = [livePts[0][0] - r * figure.vertices[0][0], livePts[0][1] - r * figure.vertices[0][1]];
    const end = { k: target.k * r, tx: target.k * c[0] + target.tx, ty: target.k * c[1] + target.ty };
    canvas.focusFigure(k);
    await pause(300);                                      // the others fade first, so nothing slides off the card
    audio.play('whoosh');
    await canvas.moveCamera(end, { duration, signal: signal() });
    canvas.setZoom(1);
    canvas.setPoints(livePts);
    canvas.setCamera(target);
    canvas.setVisible({ sides: true, vertices: true }, { merge: false, instant: true });
    canvas.clearFigures();
  }

  /* ---------- Drags: attempts, feedback, the worked answer after three ---------- */
  /**
   * One drag task. A completed release that moved a corner and misses the goal counts as a try (a tap, or a gesture
   * the device cancelled, does not); each miss is spoken to (what to look at) and the way is shown again; the third
   * brings "Let me show you.": the help moves the corner, then the drag screen explains why it works (bug sheet L-04:
   * three tries, as every other task). Returns { assisted, attempts, index } (index: the corner that was moved).
   */
  async function dragTask(screen) {
    const goal = screen.goal;
    const hintVertex = screen.hintVertex ?? 0;
    let failures = 0;
    let hintTimer = 0;
    const showHint = () => { if (!canvas.isDragging) canvas.showHint(hintVertex); };
    if (screen.hintAfterMs) hintTimer = setTimeout(showHint, screen.hintAfterMs);
    else showHint();
    const ghost = () => ghostGuide((hand) => { const path = canvas.ghostPath(hintVertex); if (path && !canvas.isDragging) hand.drag(...path); }, { firstMs: screen.hintAfterMs ? 9000 : 2200 });
    ghost();
    try {
      for (;;) {
        setState('INTERACTING');
        setFeedback('interacting');
        let resolveRelease;
        const released = new Promise((resolve) => { resolveRelease = resolve; });
        canvas.setDrag({
          enabled: true, goal, bounds: DRAG_BOUNDS, silentSnaps: Boolean(screen.silentSnaps),
          onPick: () => { setFeedback('interacting'); },
          onRelease: (m, info) => { if (!info.cancelled && (info.moved || info.goalMet)) resolveRelease(info); },
        });
        const info = await withSignal(released, signal());
        canvas.setDrag({ enabled: false });
        setState('CHECKING');
        setFeedback('validating');
        if (info.goalMet) return { assisted: false, attempts: failures + 1, index: info.index };
        failures += 1;
        record(screen, { attempts: failures });
        setState('FEEDBACK');
        setFeedback('incorrect');
        audio.play('softNo');
        missed();
        if (failures >= DRAG_FAIL_LIMIT) {
          clearTimeout(hintTimer);
          canvas.clearHint();
          stopGhost();
          setFeedback('assisted');
          await say(LEARNING_COPY.feedback.assist, 'assist');
          const hand = createGhostHand({ hostEl: board.overlayEl });
          live.helpHand = hand;
          // The hand keeps hold of the corner when it lets go: the explanation points at it ("I moved this vertex").
          const moved = await canvas.demonstrate(goal, hintVertex, { signal: signal(), onPoint: (p, phase) => hand.follow(p, phase === 'end' ? 'move' : phase) });
          if (moved < 0 || !goalMet(goal, canvas.measured)) {
            await canvas.morphTo(layoutFromSpec(GOAL_FALLBACK[goal], { ...WORLD_CENTRE, pxPerCm: canvas.pxPerCm }), { duration: 900, signal: signal() });
          }
          return { assisted: true, attempts: failures, index: moved < 0 ? hintVertex : moved, hand };
        }
        // What to look at, for this goal (lengths or angles), then the way to go is shown again.
        await say(goal === 'right' || goal === 'obtuse' ? LEARNING_COPY.feedback.angles : LEARNING_COPY.feedback.lengths, 'retry');
        setFeedback('retry');
        if (screen.instruction ?? screen.narration) board.showText(lines(screen.instruction ?? screen.narration).at(-1));
        showHint();
      }
    } finally {
      clearTimeout(hintTimer);
      canvas.setDrag({ enabled: false, goal: null });
      canvas.clearHint();
      stopGhost();
    }
  }
  /** The goal's defining parts light up (the matching sides, the right / obtuse corner). */
  async function showGoal(goal, gapMs = 320) {
    const m = canvas.measured;
    if (goal === 'isosceles' || goal === 'equilateral') {
      canvas.emphasiseSides(equalSideIndices(), { together: true });   // the equal sides lit as one pair
      audio.play('bloop');
      await pause(Math.max(gapMs, canvas.traceMs.side + 80));
    } else if (goal === 'right' && m.rightAt >= 0) {
      canvas.emphasiseAngles([m.rightAt]);
      await pulseAnglesInOrder([m.rightAt], gapMs);
    } else if (goal === 'obtuse' && m.obtuseAt >= 0) {
      canvas.emphasiseAngles([m.obtuseAt]);
      await pulseAnglesInOrder([m.obtuseAt], gapMs);
    }
  }

  /* ---------- Questions: one answer, spoken feedback ---------- */
  /**
   * Waits for the right option. A wrong one turns red, is spoken to and stays out; after three wrong picks the
   * right one is shown. Returns { assisted, attempts }.
   */
  async function answerLoop(screen, question, options) {
    let failures = 0;
    for (;;) {
      setState('WAITING_FOR_INPUT');
      setFeedback('interacting');
      options.setEnabled(true);
      let resolveAnswer;
      const picked = new Promise((resolve) => { resolveAnswer = resolve; });
      live.resolveAnswer = resolveAnswer;
      const option = await withSignal(picked, signal());
      options.setEnabled(false);
      setState('CHECKING');
      setFeedback('validating');
      if (option === question.correct) return { assisted: false, attempts: failures + 1 };
      failures += 1;
      setState('FEEDBACK');
      setFeedback('incorrect');
      audio.play('softNo');
      missed();
      await options.markIncorrect(option);
      if (failures >= FAIL_LIMIT) {
        setFeedback('assisted');
        await say(LEARNING_COPY.feedback.assist, 'assist');
        return { assisted: true, attempts: failures };
      }
      await say(question.wrong ?? LEARNING_COPY.feedback.retry, 'retry');
      setFeedback('retry');
      await reinforce(question.reinforce);
      board.showText(question.prompt);
    }
  }

  /** The sort's cards in a fresh random order every time (user: "i want random so user cant guess"), never the
   *  same answer twice in a row. */
  function dealShuffled(list) {
    for (let tries = 0; tries < 60; tries += 1) {
      const deck = [...list];
      for (let i = deck.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }
      if (deck.every((c, i) => i === 0 || c.answer === undefined || c.answer !== deck[i - 1].answer)) return deck;
    }
    return [...list];
  }

  /* ---------- Screen kinds ---------- */
  const runners = {
    async draw(screen) {
      setState('DEMONSTRATING');
      // The line starts while the last side is drawn, so "triangle." lands as the shape closes (not after a silent
      // drawing); its corners twinkle on that word.
      const drawing = canvas.drawIn({ signal: signal() });
      await pause(1400);
      const spoken = board.narrate(screen.narration, { focus: screen.focus, cues: [{ phrase: 'triangle', run: () => canvas.sparkleVertices() }] });
      setState('NARRATING');
      await withSignal(drawing, signal());
      await withSignal(spoken.finished, signal());
      await settle(screen.narration);
    },

    async count(screen) {
      setState('DEMONSTRATING');
      // One tracing only (user: a first, empty tracing and then a second with numbers read as a double): on "3" the
      // sides are counted, each lit on its own as its number appears, one after another.
      let counting = Promise.resolve();
      const SIDE_MS = canvas.traceMs.side;                      // emphasiseSides runs its light along a side in this time
      const countSides = async () => {
        for (const i of SIDE_ORDER) {
          canvas.emphasiseSides([i]);                           // the side is traced first...
          await pause(SIDE_MS);
          audio.play('bloop');                                  // ...then its number pops as the next side is traced
          canvas.showCountChip(i, String(SIDE_ORDER.indexOf(i) + 1)).catch(() => {});
          await pause(80);
        }
      };
      const spoken = board.narrate(screen.narration, { focus: screen.focus, cues: [
        { phrase: '3', run: () => { counting = countSides(); } },
      ] });
      setState('NARRATING');
      await withSignal(spoken.finished, signal());
      await withSignal(counting, signal());
      await pause(300);
      canvas.clearEmphasis();
      await settle(screen.narration);
      canvas.clearChips();
    },

    /** PDF L03: three different triangles are sketched left to right while "Triangles can be of different types."
     *  is said (quickly: the three are down in about 3 s); on "Let's explore them!" the camera moves into the first. */
    async types(screen) {
      setState('DEMONSTRATING');
      const items = rowItems(screen.figures);
      let resolveExplore;
      const exploreSaid = new Promise((resolve) => { resolveExplore = resolve; });
      const drawing = canvas.showFigures(items, { draw: true, signal: signal(), gapMs: 160, speed: 1.7 });
      await pause(1400);                                     // the first is under way when "Triangles…" begins
      const spoken = board.narrate(screen.narration, { cues: [{ phrase: "Let's explore", run: () => resolveExplore() }] });
      setState('NARRATING');
      // The move into the first starts on "Let's explore them!" (2.8 s into the line), once all three are drawn.
      await withSignal(drawing, signal());
      await withSignal(Promise.race([exploreSaid, spoken.finished]), signal());
      setState('DEMONSTRATING');
      await zoomIntoFigure(0, screen.next.triangle, nextRoom(screen), { next: nextScreen(screen) });
      await withSignal(spoken.finished, signal());
      await settle('');
    },

    async measureSides(screen) {
      setState('DEMONSTRATING');
      // The tape comes out on "measure", while the line is still said (no silent wait for the voice to end).
      let measuring = Promise.resolve();
      const run = async () => {
        for (const i of SIDE_ORDER) {
          await canvas.measureSide(i, { signal: signal() });
          await pause(200);
        }
      };
      let started = false;
      await narrate(screen.narration, { focus: screen.focus, cues: [{ phrase: 'measure', run: () => { started = true; measuring = run(); } }] });
      if (!started) measuring = run();                       // a line without that word still measures
      await withSignal(measuring, signal());
      await settle(screen.narration);
    },

    /** "But what about their angles?": the sides recalled, then the camera moves into the first, with a "?" in each corner. */
    async bridgeAngles(screen) {
      setState('DEMONSTRATING');
      const [first, second] = lines(screen.narration);
      const items = rowItems(screen.figures.map((f) => f.spec), { labels: 'sides', ticks: true });
      const drawing = canvas.showFigures(items, { draw: true, signal: signal(), gapMs: 160, speed: 2 });
      await narrate(first, { focus: 'sides' });
      await withSignal(drawing, signal());
      await zoomIntoFigure(0, screen.next.triangle, nextRoom(screen), { next: nextScreen(screen) });
      let marks = null;
      await narrate(second, { focus: 'angles', cues: [{ phrase: 'angles', run: () => { marks = canvas.popQuestionMarks({ signal: signal() }); } }] });
      marks ??= canvas.popQuestionMarks({ signal: signal() });
      await withSignal(marks, signal());
      await settle('');
    },

    async measureAngles(screen) {
      setState('DEMONSTRATING');
      // The protractor comes on "measure", while the line is still said.
      let measuring = Promise.resolve();
      const run = async () => {
        for (const i of CORNER_ORDER) {
          await canvas.measureAngle(i, { signal: signal() });
          await pause(200);
        }
      };
      let started = false;
      await narrate(screen.narration, { focus: screen.focus, cues: [{ phrase: 'measure', run: () => { started = true; measuring = run(); } }] });
      if (!started) measuring = run();                       // a line without that word still measures
      await withSignal(measuring, signal());
      canvas.setVisible({ questionMarks: false });
      await settle(screen.narration);
    },

    async compare90(screen) {
      setState('DEMONSTRATING');
      // Each corner is laid against a dashed 90° corner: every one is smaller.
      const eachAngle = async () => {
        for (const i of CORNER_ORDER) {
          canvas.emphasiseAngles([i]);
          canvas.pulseAngle(i);
          audio.play('bloop');
          await canvas.compare90(i, { signal: signal(), holdMs: 1000 });
        }
        canvas.clearEmphasis();
      };
      let comparing = Promise.resolve();
      const spoken = board.narrate(screen.narration, { focus: screen.focus, cues: [
        // Only the corner being compared is lit (a light round all three on "acute" ran over the comparisons: lights
        // at corners nobody was looking at).
        { phrase: 'All three angles', run: () => { comparing = eachAngle(); } },
      ] });
      setState('NARRATING');
      await withSignal(spoken.finished, signal());
      await withSignal(comparing, signal()).catch((error) => { if (isAbortError(error)) throw error; });
      await pause(300);
      canvas.clearEmphasis();
      await settle(screen.narration);
    },

    async question(screen) {
      const { question } = screen;
      const options = createOptions({
        overlayEl: board.overlayEl, prompt: question.prompt, options: question.options, audio,
        at: { top: ANSWER_TOP }, layout: 'row',
        onSelect: (option) => live.resolveAnswer?.(option),
      });
      options.setEnabled(false);
      live.options = options;
      await narrate(question.prompt);
      ghostGuide(pointAt('.ws-option'), { firstMs: 7000 });
      const outcome = await answerLoop(screen, question, options);
      stopGhost();
      setState('FEEDBACK');
      setFeedback(outcome.assisted ? 'assisted' : 'correct');
      record(screen, { attempts: outcome.attempts, assisted: outcome.assisted, correct: true });
      options.markCorrect(question.correct);
      if (outcome.assisted) audio.play('snapEqual');
      else cheerOn(optionEl(options, question.correct));
      await pause(300);                                   // the green pill and its confetti are seen before the voice
      await say(question.right ?? LEARNING_COPY.feedback.correct, 'correct');
      await reinforce(question.reinforce);
      await settle('');
      await options.remove();
    },

    async discover(screen) {
      setState('DEMONSTRATING');
      const m = canvas.measured;
      const highlight = async () => {
        if (screen.tones) {
          for (const i of SIDE_ORDER) {
            canvas.setTone(i, screen.tones[SIDE_ORDER.indexOf(i)]);
            canvas.pulseSide(i);
            canvas.pulseSideLabel(i);
            audio.play('bloop');
            await pause(canvas.traceMs.side + 80);
          }
        }
        if (screen.highlightEqual) {
          canvas.emphasiseSides(equalSideIndices(), { together: true });   // the equal sides lit as one group
          audio.play('bloop');
          await pause(canvas.traceMs.side + 80);
        }
        if (screen.highlightAngles) {
          const which = screen.highlightAngles === 'right' ? [m.rightAt] : screen.highlightAngles === 'obtuse' ? [m.obtuseAt] : screen.highlightAngles;
          canvas.emphasiseAngles(which.filter((i) => i >= 0));
          await pulseAnglesInOrder(which.filter((i) => i >= 0));
        }
      };
      const cues = [
        { phrase: screen.cues?.highlight ?? screen.narration.split(' ')[0], run: fire(highlight) },
        { phrase: screen.cues?.name ?? screen.badge.toLowerCase(), run: () => { live.badge ??= nameTag(screen.badge, screen.tone); } },
      ];
      await narrate(screen.narration, { focus: screen.focus, cues });
      live.badge ??= nameTag(screen.badge, screen.tone);
      await settle(screen.narration);
      canvas.clearEmphasis();
    },

    async drag(screen) {
      for (const line of lines(screen.narration)) {
        await narrate(line);
        await pause(200);
      }
      if (screen.instruction) await narrate(screen.instruction);
      const outcome = await dragTask(screen);
      setState('FEEDBACK');
      setFeedback(outcome.assisted ? 'assisted' : 'correct');
      record(screen, { attempts: outcome.attempts, assisted: outcome.assisted, correct: true });
      const success = screen.success ?? {};
      const checkpoint = screen.id.startsWith('CFU');
      let line;
      if (outcome.assisted) {
        // The worked answer: the hand still holds the corner it moved while the why is said; the parts that make
        // it work light up on their words (the equal lengths, the 90° / obtuse corner). Named, never praised.
        if (screen.goal === 'isosceles' || screen.goal === 'equilateral') audio.play('snapEqual');
        const explain = lines(screen.assisted?.explain ?? []);
        if (explain.length) {
          // On the voice's words: "this vertex" sparkles the corner; "same length" / "square corner" / "wider"
          // lights the parts that make it work.
          let lit = Promise.resolve();
          await narrate(explain[0], { tone: 'assist', cues: [
            { phrase: 'this vertex', run: () => { canvas.sparkleVertex(outcome.index); audio.play('bloop'); } },
            { phrase: EXPLAIN_CUE[screen.goal], run: () => { lit = showGoal(screen.goal, 520).catch(() => {}); } },
          ] });
          outcome.hand?.remove();
          await lit;
          for (const more of explain.slice(1)) await narrate(more, { tone: 'assist' });
        } else {
          outcome.hand?.remove();
          await showGoal(screen.goal);
        }
        await makeRoomUnder();
        if (success.badge) live.badge = nameTag(success.badge, success.tone);
        line = screen.assisted?.narration ?? LEARNING_COPY.feedback.correct;
        await narrate(line, { tone: 'correct' });
      } else {
        // Found on their own: confetti pops at the corner they moved, then the reason lights up.
        canvas.sparkleVertices();
        cheerAt(canvas.vertexView(outcome.index ?? 0), { big: checkpoint });
        if (checkpoint) checkpointCheer();
        await Promise.all([showGoal(screen.goal), makeRoomUnder()]);
        if (success.praise) audio.play('chime');           // no praise tag (user: "remove great job tag"): the confetti and chime cheer
        line = success.narration;
        await narrate(line, { tone: 'correct', cues: success.badge ? [{ phrase: success.name ?? success.badge.toLowerCase(), run: () => { live.badge ??= nameTag(success.badge, success.tone); } }] : null });
        if (success.badge) live.badge ??= nameTag(success.badge, success.tone);
      }
      await settle(line);
      canvas.clearEmphasis();
    },

    /** A recap row: the three kinds drawn side by side, each named on its word. */
    async recall(screen) {
      setState('DEMONSTRATING');
      const bySides = screen.by === 'sides';
      const items = rowItems(screen.figures.map((f) => f.spec), bySides ? { labels: 'sides', ticks: true, below: 70 } : { labels: 'angles', arcs: true, below: 70 });
      const drawing = canvas.showFigures(items, { draw: true, signal: signal(), gapMs: 120, speed: 2 });
      const tags = [];
      // The plates go in one line, under the lowest of the figures (their bases are level; a length under a base or an
      // angle in a corner sets how far under).
      const nameFigure = (k) => {
        if (tags[k]) return;
        const f = screen.figures[k];
        audio.play('stamp');                                  // the drawn shapes stay put: only the name tag pops
        tags[k] = createBadge({ overlayEl: board.overlayEl, text: f.name, tone: f.tone, at: { left: Math.round(items[k].cx), top: Math.round(items.bottom + 18), center: true } });
      };
      // Drawn while the line is said (not in silence before it); each is named on its word.
      await narrate(screen.narration, { cues: screen.figures.map((f, k) => ({ phrase: f.cue, run: () => nameFigure(k) })) });
      await withSignal(drawing, signal());
      screen.figures.forEach((_, k) => nameFigure(k));
      await settle(screen.narration);
    },

    /** CFU01: one deck of triangle cards, swiped one by one into three trays below (two cards each); a wrong tray
     *  is spoken to; help after three misses on a card. */
    async sort(screen) {
      setState('DEMONSTRATING');
      const cards = dealShuffled(screen.cards);
      const misses = new Map();
      let failures = 0;
      let busy = false;
      let resolveDone;
      const done = new Promise((resolve) => { resolveDone = resolve; });
      const sorter = createSortBoard({
        overlayEl: board.overlayEl, cards, bins: screen.bins, audio,
        onDrop: (cardId, binId) => {
          const card = screen.cards.find((c) => c.id === cardId);
          const ok = card?.answer === binId;
          if (ok) {
            // The card lands in its bin: a pop of confetti on the bin, the chime a step higher each time in a row.
            setTimeout(() => {
              const tray = board.overlayEl.querySelector(`.ws-tray[data-bin="${binId}"]`);
              if (!tray) return;
              audio.play('chime', { pitch: streak.hit() });
              audio.play('pop');
              burstOn(board.overlayEl, tray, { count: 16, spread: 130 });
            }, reduced() ? 0 : 380);
          } else {
            missed();
            failures += 1;
            misses.set(cardId, (misses.get(cardId) ?? 0) + 1);
            record(screen, { attempts: failures });
            onMiss(card);
          }
          return ok;
        },
        onAllSorted: () => resolveDone(),
      });
      live.sorter = sorter;
      sorter.setEnabled(false);
      // The deal first: a soft card-flick per card as each lands on the deck (ws-deck-deal, 110 ms apart); then the
      // question is asked over the deck; then the cards can be swiped.
      screen.cards.forEach((_, i) => setTimeout(() => audio.play('pop', { pitch: 2 ** ((2 * i) / 12) }), reduced() ? 0 : 380 + i * 110));
      await withSignal(sorter.entered, signal());
      await narrate(screen.narration);
      setState('INTERACTING');
      setFeedback('interacting');
      sorter.setEnabled(true);
      async function onMiss(card) {
        if (busy) return;
        busy = true;
        sorter.setEnabled(false);
        stopGhost();
        try {
          setState('FEEDBACK');
          setFeedback('incorrect');
          if (misses.get(card.id) >= FAIL_LIMIT) {
            setFeedback('assisted');
            record(screen, { assisted: true });
            await say(LEARNING_COPY.feedback.assist, 'assist');
            const hand = createGhostHand({ hostEl: board.overlayEl });
            await sorter.assist(card.id, card.answer, { hand });
            hand.remove();
          } else {
            await say(screen.wrong, 'retry');
            setFeedback('retry');
          }
          board.showText(screen.narration);
          setState('INTERACTING');
          setFeedback('interacting');
          sorter.setEnabled(true);
        } catch (error) {
          if (!isAbortError(error)) console.error('[learning] sort feedback', error);
        } finally {
          busy = false;
        }
      }
      ghostGuide((hand) => { const path = sorter.ghostPath(); if (path && !busy) hand.carry(path.figure, path.from, path.to); }, { firstMs: 3000 });
      await withSignal(done, signal());
      stopGhost();
      while (busy) await pause(100);
      sorter.setEnabled(false);
      setState('FEEDBACK');
      const assisted = results[screen.id]?.assisted ?? false;
      setFeedback(assisted ? 'assisted' : 'correct');
      record(screen, { correct: true });
      await pause(250);
      if (assisted) audio.play('correct');
      else checkpointCheer();
      await narrate(screen.success, { tone: 'correct' });
      await settle(screen.success);
    },

    /** CFU03: pick every acute-angled triangle; CHECK; wrong or missing picks are spoken to; help after three. */
    async multi(screen) {
      setState('DEMONSTRATING');
      let resolveChecked;
      let checked = new Promise((resolve) => { resolveChecked = resolve; });
      // The cards pop in first, then the question is asked over them (as the answer screens), then they can be picked.
      const grid = createMultiGrid({ overlayEl: board.overlayEl, cards: dealShuffled(screen.cards), audio, onChange: (selection) => check.setEnabled(selection.size > 0) });
      grid.setEnabled(false);
      const check = createPillButton({ overlayEl: board.overlayEl, text: LEARNING_COPY.check, tone: 'check', at: { center: true, top: FOOT }, enabled: false, onPress: () => { audio.play('uiTap'); resolveChecked(); } });
      live.grid = grid;
      live.check = check;
      await withSignal(grid.entered, signal());
      await narrate(screen.narration);
      setState('INTERACTING');
      setFeedback('interacting');
      grid.setEnabled(true);
      ghostGuide(pointAt('.ws-pick'), { firstMs: 7000 });
      let failures = 0;
      let assisted = false;
      for (;;) {
        await withSignal(checked, signal());
        setState('CHECKING');
        setFeedback('validating');
        grid.setEnabled(false);
        check.setEnabled(false);
        const picked = [...grid.selection].sort();
        const correct = [...screen.correct].sort();
        if (picked.join() === correct.join()) break;
        failures += 1;
        record(screen, { attempts: failures });
        setState('FEEDBACK');
        setFeedback('incorrect');
        audio.play('softNo');
        missed();
        await grid.shakeWrong(screen.correct);
        if (failures >= FAIL_LIMIT) {
          setFeedback('assisted');
          assisted = true;
          await say(LEARNING_COPY.feedback.assist, 'assist');
          grid.selectOnly(screen.correct);
          audio.play('snapEqual');
          await pause(400);
          break;
        }
        await say(screen.wrong, 'retry');
        setFeedback('retry');
        board.showText(screen.narration);
        checked = new Promise((resolve) => { resolveChecked = resolve; });
        setState('INTERACTING');
        setFeedback('interacting');
        grid.setEnabled(true);
        check.setEnabled(grid.selection.size > 0);
      }
      stopGhost();
      setState('FEEDBACK');
      setFeedback(assisted ? 'assisted' : 'correct');
      record(screen, { attempts: failures + (assisted ? 0 : 1), assisted, correct: true });
      grid.markResult(screen.correct);
      if (assisted) audio.play('correct');
      else {
        // Each right card twinkles in turn, then the checkpoint's shower.
        const picks = screen.correct.map((id) => board.overlayEl.querySelector(`.ws-pick[data-card="${id}"]`)).filter(Boolean);
        picks.forEach((el, n) => setTimeout(() => { audio.play('pop'); burstOn(board.overlayEl, el, { count: 16, spread: 140 }); }, reduced() ? 0 : n * 160));
        audio.play('correct', { pitch: streak.hit() });
        setTimeout(checkpointCheer, reduced() ? 0 : 300 + picks.length * 160);
      }
      await check.remove();
      live.check = null;
      await narrate(screen.success, { tone: 'correct' });
      await settle(screen.success);
    },

    /**
     * L19 / L20 / CFU05: the triangle on the left, the answers in a column on the right. The chosen answer stays
     * as a tag (the others leave); the angles are revealed for the angle question, asked below the first tag.
     */
    async classify(screen) {
      await ensureDock(screen);
      if (screen.narration) await narrate(screen.narration);
      const questions = screen.questions ?? [screen.question];
      const tags = screen.tags ?? [];
      let attempts = 0;
      let assisted = false;
      for (const [q, question] of questions.entries()) {
        const angleStep = (screen.step === 'angles') || Boolean(question.reveal);
        if (angleStep) await revealAngles();
        const split = screen.layout === 'split';
        const column = question.options.length * OPTION_HEIGHT + (question.options.length - 1) * OPTION_GAP;
        const at = split
          ? { left: SPLIT.answersLeft, top: Math.round(SPLIT.middle - column / 2) }
          : { left: COLUMN.left, top: COLUMN.top + dock.tags.length * 84 + (dock.tags.length ? 30 : 0) };
        const options = createOptions({
          overlayEl: board.overlayEl, prompt: question.prompt, options: question.options, audio,
          at, layout: 'column',
          onSelect: (option) => live.resolveAnswer?.(option),
        });
        options.setEnabled(false);
        live.options = options;
        await narrate(question.prompt);
        ghostGuide(pointAt('.ws-option'), { firstMs: 7000 });
        const outcome = await answerLoop(screen, question, options);
        stopGhost();
        setState('FEEDBACK');
        setFeedback(outcome.assisted ? 'assisted' : 'correct');
        attempts += outcome.attempts;
        assisted ||= outcome.assisted;
        record(screen, { attempts, assisted, correct: q === questions.length - 1 });
        options.markCorrect(question.correct);
        if (outcome.assisted) audio.play('snapEqual');
        else cheerOn(optionEl(options, question.correct));
        await pause(300);
        const tone = tags[q]?.tone ?? TAG_TONE[question.correct];
        const from = optionEl(options, question.correct)?.getBoundingClientRect();
        const tag = await options.keepAsTag(question.correct, { tone, slide: !split });
        if (tag && split) {
          // The right answer jumps across onto the lane under the shape: a hop, a squash on landing, a stamp.
          audio.play('whoosh');
          await dock.adopt(tag, { from, jump: true });
          audio.play('stamp');
          if (!reduced()) burstOn(board.overlayEl, tag, { count: 14, spread: 120 });
        } else if (tag) { await dock.adopt(tag); audio.play('stamp'); }
        options.element.remove();
        await say(question.right ?? LEARNING_COPY.feedback.correct, 'correct');
        await reinforce(question.reinforce);
      }
      if (screen.success) {
        const m = canvas.measured;
        const cues = [];
        if (screen.success.cues?.sides) cues.push({ phrase: screen.success.cues.sides, run: () => { canvas.emphasiseSides(m.equalSides.some(Boolean) ? equalSideIndices() : [0, 1, 2], { together: true }); dock.pulse(0); } });
        if (screen.success.cues?.angles) cues.push({ phrase: screen.success.cues.angles, run: () => { canvas.clearEmphasis(); if (m.obtuseAt >= 0) canvas.emphasiseAngles([m.obtuseAt]); else if (m.rightAt >= 0) canvas.emphasiseAngles([m.rightAt]); dock.pulse(1); } });
        if (screen.id.startsWith('CFU') && !assisted) checkpointCheer();
        await narrate(screen.success.narration, { tone: 'correct', cues });
        await pause(300);
        canvas.clearEmphasis();
        await settle(screen.success.narration);
      } else {
        await settle('');
      }
    },

    /** L21 / L22: the two tags move under the triangle; each lights its side or its angle on its word. */
    async dualTags(screen) {
      await ensureDock(screen);
      const box = viewBox();
      await dock.moveTo({ left: Math.round(box.cx), top: Math.round(Math.min(VIEW.height - 58, box.bottom + belowLabels())) }, { row: true });
      const m = canvas.measured;
      await narrate(screen.narration, { focus: screen.focus, cues: [
        { phrase: screen.cues.sides, run: () => { canvas.clearEmphasis(); canvas.emphasiseSides(equalSideIndices(), { together: true }); dock.pulse(0); audio.play('bloop'); } },
        { phrase: screen.cues.angles, run: () => { canvas.clearEmphasis(); if (m.rightAt >= 0) { canvas.emphasiseAngles([m.rightAt]); canvas.pulseAngle(m.rightAt); } dock.pulse(1); audio.play('bloop'); } },
      ] });
      await pause(400);
      canvas.clearEmphasis();
      await settle(screen.narration);
    },

    /** CFU06: two triangles, four tags; each triangle takes one tag for its sides and one for its angles. */
    async label(screen) {
      setState('DEMONSTRATING');
      let failures = 0;
      let busy = false;
      let resolveDone;
      const done = new Promise((resolve) => { resolveDone = resolve; });
      const boardEl = createLabelBoard({
        overlayEl: board.overlayEl, shapes: screen.shapes, tags: screen.tags, audio,
        onPlace: (tagId, shapeId, ok) => {
          if (ok) {
            setTimeout(() => {
              const tag = board.overlayEl.querySelector(`.ws-label-card[data-shape="${shapeId}"] .ws-tag[data-tag="${tagId}"]`);
              audio.play('chime', { pitch: streak.hit() });
              audio.play('pop');
              if (tag) burstOn(board.overlayEl, tag, { count: 14, spread: 120 });
            }, reduced() ? 0 : 420);
          } else { missed(); failures += 1; record(screen, { attempts: failures }); onMiss(); }
        },
        onComplete: () => resolveDone(),
      });
      live.labels = boardEl;
      boardEl.setEnabled(false);
      await withSignal(boardEl.entered, signal());       // the boards and tags in first, then the question over them
      await narrate(screen.narration);
      setState('INTERACTING');
      setFeedback('interacting');
      boardEl.setEnabled(true);
      async function onMiss() {
        if (busy) return;
        busy = true;
        boardEl.setEnabled(false);
        stopGhost();
        try {
          setState('FEEDBACK');
          setFeedback('incorrect');
          if (failures >= FAIL_LIMIT) {
            setFeedback('assisted');
            record(screen, { assisted: true });
            await say(LEARNING_COPY.feedback.assist, 'assist');
            const hand = createGhostHand({ hostEl: board.overlayEl });
            await boardEl.assistAll({ hand });
            hand.remove();
          } else {
            await say(screen.wrong, 'retry');
            setFeedback('retry');
            board.showText(screen.narration);
          }
          setState('INTERACTING');
          setFeedback('interacting');
          boardEl.setEnabled(true);
        } catch (error) {
          if (!isAbortError(error)) console.error('[learning] label feedback', error);
        } finally {
          busy = false;
        }
      }
      ghostGuide((hand) => { const path = boardEl.ghostPath(); if (path && !busy) hand.drag(path.from, path.to); }, { firstMs: 4000 });
      await withSignal(done, signal());
      stopGhost();
      while (busy) await pause(100);
      boardEl.setEnabled(false);
      const assisted = results[screen.id]?.assisted ?? false;
      setState('FEEDBACK');
      setFeedback(assisted ? 'assisted' : 'correct');
      record(screen, { correct: true });
      if (assisted) audio.play('correct');
      else {
        checkpointCheer();
      }
      await narrate(screen.success.narration, { tone: 'correct' });
      await settle(screen.success.narration);
    },

    /**
     * What we learned, kind by kind, each in focus: the sheet blurs and the kind's card stands big in the middle with
     * its example triangle; the name and rule are said and written on the card, the triangle's marks and values
     * appearing one by one; then the triangle jumps out of the card, takes the shape of the kind's triangle in the
     * bridge plan below as it flies and sets there (the kind's other triangles are pencilled in and all light), and the card goes to its place in the row
     * at the top. On the closing line the rest of the frame is drawn and on "both" the row hops. Plan and cards stay
     * for the handoff, where the cards can be tapped to see an explanation again.
     */
    async recap(screen) {
      setState('DEMONSTRATING');
      const view = recapView(screen.items);
      plan = view;
      await narrate(screen.narration);
      for (const i of screen.items.keys()) {
        await explainKind(view, i);
        await pause(250);
      }
      view.bridge.focus(null);
      await narrate(screen.closing, { cues: [
        { phrase: 'classified', run: () => { view.bridge.drawRest({ audio }); } },
        { phrase: 'both', run: () => { view.recap.hop(); audio.play('sparkle'); } },
      ] });
      await settle(screen.closing);                  // plan and cards stay until the next screen clears the board
    },

    /**
     * The handoff, over the recap's plan and cards: the frame is completed, every kind lights in turn on the bridge
     * with its card, then "Build the bridge". While it waits the cards can be tapped to see an explanation again.
     */
    async handoff(screen) {
      setState('DEMONSTRATING');
      const [first, second] = lines(screen.narration);
      let view = plan;
      plan = null;
      let drawing;
      if (view?.bridge.element.isConnected) {
        view.bridge.focus(null);
        view.recap.unlight();
        drawing = view.bridge.drawRest({ audio, ms: 110 });      // a recap left early: its frame is completed first
        // Room for the call to action at the foot: the plan eases a little smaller, up under the cards.
        view.bridge.setScale(BRIDGE_PLAN.roomy.scale, { top: BRIDGE_PLAN.roomy.top });
      } else {
        view = recapView(LEARNING_SCREENS.find((s) => s.kind === 'recap').items);
        view.recap.collectAll();
        view.bridge.setScale(BRIDGE_PLAN.roomy.scale, { top: BRIDGE_PLAN.roomy.top, ms: 0 });
        drawing = view.bridge.draw({ audio, perMemberMs: 110 });
      }
      await narrate(first, { focus: 'triangle frames' });
      await withSignal(drawing, signal());
      // Every kind the lesson taught is in it: each lights in its colour with its card, a pop a step higher.
      for (const [i, item] of view.items.entries()) {
        view.bridge.focus(item.tone);
        view.recap.light(i);
        audio.play('pop');
        audio.play('chime', { pitch: 2 ** ((2 * i) / 12) });
        burst(board.overlayEl, view.bridge.pointOf(item.tone), { count: 10, spread: 80 });
        await pause(350);
      }
      view.bridge.focus(null);
      view.recap.unlight();
      await pause(250);
      await narrate(second, { cues: [{ phrase: 'build', run: () => { audio.play('celebration'); rain(board.overlayEl, { fadeBy: 520 }); } }] });
      record(screen, { correct: true });
      view.recap.setTappable(true);
      await continueButton({ text: screen.cta, tone: 'go', top: FOOT });
      view.recap.setTappable(false);
      replays += 1;
    },
  };

  /** The recap's plan and its row of cards (a tapped card explains its kind again, in focus). */
  function recapView(items) {
    const bridge = createBridgeDrawing({ overlayEl: board.overlayEl });
    const view = { bridge, items, recap: null, replaying: false };
    view.recap = createRecapBoard({ overlayEl: board.overlayEl, items, onTap: (i) => replayKind(view, i) });
    live.bridge = bridge;
    live.recap = view.recap;
    return view;
  }
  /**
   * One kind in focus (see recap). `again`: a collected card tapped: it comes out of its place in the row, the line is
   * said without changing the screen's state (the handoff keeps waiting for its call to action), and its triangle
   * jumps back onto the plan, which already has it.
   */
  async function explainKind(view, i, { again = false } = {}) {
    const item = view.items[i];
    const sig = signal();
    const line = `${item.name}. ${item.text}`;
    const cues = [];
    let explaining = Promise.resolve();
    // The rule is said and written in the narration strip, clear above the blur; the card holds the triangle.
    const card = view.recap.focus(i, { fromRow: again });
    cues.push({ phrase: item.name, run: () => card.showName() });
    cues.push({ phrase: item.text.split(' ')[0], run: () => { explaining = card.showRule({ audio }); } });
    try {
      audio.play('whoosh');
      await withSignal(card.opened, sig);
      if (again) await withSignal(board.narrate(line, { cues, focus: item.name }).finished, sig);
      else await narrate(line, { cues, focus: item.name });
      await withSignal(explaining, sig);
      await pause(again ? 450 : 350);
      audio.play('whoosh');
      await withSignal(card.jump(view.bridge.panel(item.tone).points), sig);
      // Set in its place: a stamp, the kind lights on the plan, a pop of confetti there.
      audio.play('stamp');
      audio.play('chime', { pitch: 2 ** ((2 * i) / 12) });
      view.bridge.focus(item.tone);
      burst(board.overlayEl, view.bridge.pointOf(item.tone), { count: 14, spread: 110 });
      const building = again ? Promise.resolve() : view.bridge.landKind(item.tone, { audio });
      await withSignal(card.toSlot(), sig);
      audio.play('pop');
      await withSignal(building, sig);
    } finally {
      card.dispose();
    }
  }
  /** A collected card tapped (the handoff): its kind explained again, in focus. */
  async function replayKind(view, i) {
    if (view.replaying) return;
    view.replaying = true;
    const back = board.narrationText;
    audio.play('uiTap');
    view.recap.setTappable(false);
    try {
      await explainKind(view, i, { again: true });
    } catch (error) {
      if (!isAbortError(error)) console.error('[learning] recap replay', error);
    } finally {
      view.replaying = false;
      if (!stopped && view.bridge.element.isConnected) {
        view.bridge.focus(null);
        view.recap.setTappable(true);
        board.showText(back);
      }
    }
  }

  /** The tags of L19 → L22: kept across the screens; a debug jump into the middle makes the ones already answered.
   * In the split layout they sit in a row under the shape, where the right answers land. */
  async function ensureDock(screen) {
    const split = screen.layout === 'split';
    if (!dock) {
      dock = createTagDock({ overlayEl: board.overlayEl, at: split ? SPLIT.plates : { left: COLUMN.left, top: COLUMN.top } });
      if (split) dock.element.classList.add('ws-dock--row');
    }
    dock.element.classList.toggle('ws-dock--split', split);
    live.dock = dock;
    const need = screen.kind === 'dualTags' ? screen.tags : screen.step === 'angles' ? [LEARNING_SCREENS.find((s) => s.id === 'L19').question.correct] : [];
    need.forEach((tag, i) => {
      const text = typeof tag === 'string' ? tag : tag.text;
      if (!dock.tags[i]) dock.add(text, typeof tag === 'string' ? TAG_TONE[text] : tag.tone);
    });
  }
  /** The angle marks and values appear corner by corner (for the angle question). */
  async function revealAngles() {
    if (inSet(canvas.visible.angleLabels)) return;
    setState('DEMONSTRATING');
    for (const i of CORNER_ORDER) {
      const v = canvas.visible;
      canvas.setVisible({ angleArcs: [...asList(v.angleArcs), i], angleLabels: [...asList(v.angleLabels), i], square: true });
      canvas.pulseAngle(i);
      audio.play('bloop');
      await pause(400);
    }
  }
  const asList = (value) => (value === true ? [0, 1, 2] : Array.isArray(value) ? value : []);
  const inSet = (value) => value === true || (Array.isArray(value) && value.length === 3);

  async function runScreen(screen) {
    current = screen;
    gameState.update({ learningScreen: screen.id });
    board.cancelCues();
    const keepDock = Boolean(dock) && (screen.kind === 'dualTags' || (screen.kind === 'classify' && screen.step === 'angles'));
    const keepPlan = screen.kind === 'handoff' && Boolean(plan?.bridge.element.isConnected);
    if (!keepPlan) plan = null;
    replays += 1;
    await clearOverlay({ keepDock, keep: keepPlan ? [plan.bridge.element, plan.recap.element] : [] });
    board.clearNarration();
    board.narrationEl.hidden = true;
    setFeedback('ready');
    await prepareTriangle(screen);
    const runner = runners[screen.kind];
    if (!runner) throw new Error(`Unknown learning screen kind: ${screen.kind}`);
    notify();
    await runner.call(runners, screen);
    await manualGate();
  }

  /* ---------- QA hooks (?qa=1 or DEBUG_MODE): read-only state and client-space targets ---------- */
  function installHooks() {
    const client = (point) => canvas.toClient(point[0], point[1]);
    window.__learning = {
      state: () => ({
        id: current?.id ?? null,
        kind: current?.kind ?? null,
        state,
        feedback: feedbackState,
        index,
        total: LEARNING_SCREENS.length,
        narration: board.narrationText,
        tone: board.narrationEl.dataset.tone ?? null,
        badges: [...board.overlayEl.querySelectorAll('.ws-badge')].map((b) => b.textContent),
        tags: [...board.overlayEl.querySelectorAll('.ws-dock .ws-tag')].map((b) => b.textContent),
        praise: [...board.overlayEl.querySelectorAll('.ws-praise')].map((b) => b.textContent),
        measured: canvas.measured,
        points: canvas.points,
        camera: canvas.camera,
        prepared,
        results: JSON.parse(JSON.stringify(results)),
      }),
      dragTarget(vertexIndex) {
        const goal = current?.goal;
        if (!goal) return null;
        const i = vertexIndex ?? current.hintVertex ?? 0;
        return { index: i, from: client(canvas.points[i]), to: client(canvas.solutionFor(goal, i)) };
      },
      /** A short move of corner i that does NOT meet the goal (to test the wrong-try path). */
      missTarget(vertexIndex) {
        const goal = current?.goal;
        if (!goal) return null;
        const i = vertexIndex ?? 0;
        const from = canvas.points[i];
        for (const [dx, dy] of [[-60, 0], [60, 0], [0, -50], [0, 50], [-40, -40], [40, 40], [-110, 30], [110, 30], [0, 90]]) {
          const to = [from[0] + dx, from[1] + dy];
          // judged where the drag would really settle: after the snap, as the canvas does it
          const landed = snapVertex(goal, i, to, canvas.points);
          const trial = canvas.points.map((p, k) => (k === i ? landed.point : p));
          if (!landed.snapped && !goalMet(goal, measure(trial, canvas.pxPerCm))) {
            return { index: i, from: client(from), to: client(to) };
          }
        }
        return null;
      },
      vertexClient: (i) => client(canvas.points[i]),
      sortTargets: () => live.sorter?.targets() ?? null,
      labelTargets: () => live.labels?.targets() ?? null,
      buttons: () => [...board.overlayEl.querySelectorAll('button')].map((b) => { const r = b.getBoundingClientRect(); return { text: b.textContent.trim() || b.getAttribute('aria-label'), option: b.dataset.option ?? b.dataset.card ?? b.dataset.bin ?? b.dataset.tag ?? null, x: r.left + r.width / 2, y: r.top + r.height / 2, disabled: b.disabled, cls: b.className.baseVal ?? b.className }; }),
    };
  }

  return {
    get state() { return state; },
    get current() { return current; },
    get results() { return JSON.parse(JSON.stringify(results)); },
    async run(startId) {
      if (qa) installHooks();
      index = startId ? Math.max(0, LEARNING_SCREENS.findIndex((s) => s.id === startId)) : 0;
      while (index < LEARNING_SCREENS.length && !stopped) {
        const screen = LEARNING_SCREENS[index];
        setState('ENTERING');
        try {
          await runScreen(screen);
        } catch (error) {
          if (stopped) return false;
          if (pending === null && isAbortError(error)) return false;
          if (pending === null) console.error(`[learning] screen ${screen.id} failed; moving on:`, error);
        }
        if (pending !== null) {
          index = pending;
          pending = null;
          continue;
        }
        index += 1;
      }
      notify();
      return !stopped;
    },
    /* ---- Debug navigation (?debug=1): jump anywhere; Next and Back replay a screen from its start ---- */
    get index() { return index; },
    get screens() { return LEARNING_SCREENS; },
    onChange(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    setManual(on) {
      manual = Boolean(on);
      if (!manual) resolveNext?.();
    },
    get manual() { return manual; },
    jumpTo(target) {
      const i = typeof target === 'string' ? LEARNING_SCREENS.findIndex((s) => s.id === target) : target;
      if (i < 0 || i >= LEARNING_SCREENS.length || stopped) return;
      pending = i;
      board.cancelCues();
      board.stopVoice();
      canvas.setDrag({ enabled: false, goal: null });
      scope.cancel();
    },
    next() {
      if (resolveNext) { resolveNext(); return; }
      this.jumpTo(index + 1);
    },
    back() {
      this.jumpTo(Math.max(0, index - 1));
    },
    stop() {
      stopped = true;
      scope.cancel();
      board.cancelCues();
      canvas.setDrag({ enabled: false, goal: null });
      if (window.__learning) delete window.__learning;
    },
  };
}
