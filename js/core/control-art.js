/**
 * The crane controls' art: one family of chunky glossy round push buttons (Figma AI, assets/images/ui/ctl-*.png:
 * a domed cap lit from the top, a darker lip under it, a navy outline), with the icons drawn live on top as white
 * shapes with a navy outline, so they read on every cap colour and in every state.
 *   ctl-key-yellow     the four direction keys
 *   ctl-action-orange  PICK, and DROP while the frame is not yet on its spot
 *   ctl-action-green   DROP when the frame stands on the spot (ready)
 *   ctl-action-grey    the action key while there is nothing it can do
 * On every cap the face (the part above the lip) is centred at FACE_Y of the art's height: icons sit there.
 */
export const CONTROL_ART = Object.freeze({
  key: 'assets/images/ui/ctl-key-yellow.png',
  action: 'assets/images/ui/ctl-action-orange.png',
  ready: 'assets/images/ui/ctl-action-green.png',
  off: 'assets/images/ui/ctl-action-grey.png',
});
export const FACE_Y = 0.46;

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
