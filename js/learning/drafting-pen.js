/**
 * The drafting pencil seen drawing every line the lesson draws by itself (the triangle at L01, the example rows and
 * the bridge plan): its white lead rides the growing end of the line. Drawn in SVG so it stays sharp at any zoom,
 * moved by its transform only, and never shown with reduced motion (the lines then appear at once).
 */
import { svgEl, fmt } from './triangle-draw.js';

const TILT = 32;          // degrees it leans right of upright, as a right hand holds it
const FLATTEST = 78;      // how far it may lean over to stay under the narration banner near the top of the sheet
const LENGTH = 166;       // tip to eraser, with its shadow
const INK = '#10245a';

/** The pencil's outline, upright, lead tip at (0, 0). */
const OUTLINE = 'M0 0 L-12 -34 L-12 -158 Q-12 -164 -6 -164 L6 -164 Q12 -164 12 -158 L12 -34 Z';

function pencilArt() {
  const art = svgEl('g', { class: 'ws-pen__art', transform: `rotate(${TILT})` });
  art.append(
    svgEl('path', { d: 'M-4.5 -11 L-12 -34 L-12 -38 L12 -38 L12 -34 L4.5 -11 Z', fill: '#f3c98f' }),          // sharpened wood
    svgEl('path', { d: 'M0 0 L-4.5 -11 L4.5 -11 Z', fill: '#f4f8ff' }),                                       // the white lead
    svgEl('path', { d: 'M-12 -34 Q-8 -42 -4 -34 L-4 -128 L-12 -128 Z', fill: '#ffd95a' }),                   // three painted facets,
    svgEl('path', { d: 'M-4 -34 Q0 -42 4 -34 L4 -128 L-4 -128 Z', fill: '#f7bd1a' }),                         // lit from the top left
    svgEl('path', { d: 'M4 -34 Q8 -42 12 -34 L12 -128 L4 -128 Z', fill: '#df980b' }),
    svgEl('rect', { x: -10.5, y: -124, width: 3, height: 80, rx: 1.5, fill: '#fff', opacity: 0.55 }),        // gloss
    svgEl('rect', { x: -12, y: -146, width: 24, height: 18, fill: '#1d3b78' }),                               // navy ferrule
    svgEl('rect', { x: -12, y: -141, width: 24, height: 2.5, fill: '#f2c230' }),                              // its gold bands
    svgEl('rect', { x: -12, y: -134.5, width: 24, height: 2.5, fill: '#f2c230' }),
    svgEl('path', { d: 'M-12 -146 L-12 -158 Q-12 -164 -6 -164 L6 -164 Q12 -164 12 -158 L12 -146 Z', fill: '#ef7f86' }),   // eraser
    svgEl('path', { d: OUTLINE, fill: 'none', stroke: INK, 'stroke-width': 2.6, 'stroke-linejoin': 'round' }),
    svgEl('path', { d: 'M-4.5 -11 L4.5 -11 M-12 -128 L12 -128 M-12 -146 L12 -146', fill: 'none', stroke: INK, 'stroke-width': 1.6 }),
  );
  return art;
}

/**
 * A pencil in `parent` (an SVG group or svg). `moveTo(x, y, scale)` puts the lead tip on (x, y) of the parent's user
 * space; `scale` undoes the parent's zoom so the pencil keeps one size on screen. It settles onto the paper as it
 * shows and lifts off as it hides.
 */
export function createDraftingPen(parent, { reduced = () => false, avoid = () => null } = {}) {
  const el = svgEl('g', { class: 'ws-pen', 'aria-hidden': 'true' });
  const lift = svgEl('g', { class: 'ws-pen__lift' });
  // A flat shadow, offset down and right (no blur filter: the pencil moves every frame).
  const shadow = svgEl('path', { d: OUTLINE, transform: `translate(9 10) rotate(${TILT})`, fill: 'rgba(8, 24, 60, 0.28)' });
  const art = pencilArt();
  lift.append(shadow, art);
  el.appendChild(lift);
  let tilt = TILT;
  /** The lean that keeps the pencil under `avoid()` (a screen box, the narration banner), as a hand tilts it. */
  function leanFor(x, y, scale) {
    const box = avoid();
    const m = parent.getScreenCTM?.();
    if (!box || !m) return TILT;
    const tipY = m.b * x + m.d * y + m.f;
    const length = LENGTH * scale * Math.hypot(m.a, m.b);
    const room = tipY - (box.bottom + 12);
    const cos = Math.min(Math.cos((TILT * Math.PI) / 180), Math.max(Math.cos((FLATTEST * Math.PI) / 180), room / Math.max(1, length)));
    return (Math.acos(cos) * 180) / Math.PI;
  }
  return {
    moveTo(x, y, scale = 1) {
      el.setAttribute('transform', `translate(${fmt(x)} ${fmt(y)}) scale(${scale.toFixed(3)})`);
      const next = leanFor(x, y, scale);
      if (Math.abs(next - tilt) > 0.5) {
        tilt = next;
        art.setAttribute('transform', `rotate(${fmt(tilt)})`);
        shadow.setAttribute('transform', `translate(9 10) rotate(${fmt(tilt)})`);
      }
    },
    show() {
      if (reduced()) return;
      if (el.parentNode !== parent) parent.appendChild(el);
      el.classList.add('is-on');
    },
    hide() { el.classList.remove('is-on'); },
  };
}
