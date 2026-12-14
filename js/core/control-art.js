/**
 * The crane controls' icons, drawn live in SVG. The keys themselves are flat CSS game keys (styles/components.css:
 * a solid face over a darker lip); the icons are solid navy (`--ink`), so they read on every key colour and state.
 * Each icon still carries an edge layer (`.ctl-icon__edge`), which the flat keys do not draw.
 */
/** An outlined icon: each shape twice, a wide navy edge under the white face. */
function outlined(viewBox, shapes) {
  return `<svg viewBox="${viewBox}" aria-hidden="true" focusable="false">
    <g class="ctl-icon__edge">${shapes}</g><g class="ctl-icon__face">${shapes}</g></svg>`;
}

/** A key's arrow (points up; CSS turns it for the other keys). */
export const ARROW_ICON = outlined('0 0 40 40', '<path d="M20 5 34 19.5H26V34H14V19.5H6Z"/>');

/**
 * The action key's icons. PICK: the crane's hook. DROP: the "put it down" arrow, a line arrow coming down onto
 * the deck; the deck line, `.icon-deck`, is drawn only while DROP is ready, so that state is told by more than
 * its colour. A line arrow, never the DOWN key's solid one: DOWN lowers the hook, DROP lets the frame go.
 */
export const ACTION_ICONS = Object.freeze({
  pick: outlined('0 0 48 48', '<circle class="ctl-icon__line" cx="27" cy="7" r="4.5"/><path class="ctl-icon__line" d="M27 11.5v19a9.5 9.5 0 0 1-19 0v-5"/>'),
  drop: outlined('0 0 48 48', '<path class="ctl-icon__line" d="M24 5v27M13.5 22 24 32.5 34.5 22"/><path class="ctl-icon__line icon-deck" d="M8.5 42.5h31"/>'),
});
