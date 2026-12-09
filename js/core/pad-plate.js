/**
 * The crane controls' art: the direction pad's rendered steel panel, the keys' arrow and the action key's claw icons
 * (the icons and labels stay live vector/text over the rendered buttons).
 * Geometry (stage px): the pad is SIZE square, each arm ARM wide, so every key (KEY px) sits in its arm with an even margin, KEY_OFFSET from the centre.
 */
export const PAD = Object.freeze({
  SIZE: 360,
  ARM: 94,              // the inner well of each arm, inside the navy rim
  KEY: 84,
  KEY_OFFSET: 104,      // key centre from the pad centre: the cap centred in its arm's well
  HUB: 34,              // hub radius
  OUTER_RADIUS: 24,     // rounded outer corners
  INNER_RADIUS: 16,     // filleted inside corners
});

/** The direction pad's panel: a rendered graphite steel cross with a navy bevelled rim (assets/images/ui). Its arms
 *  hold the keys with an even margin; its shadow is a CSS drop-shadow on the element that holds it. */
export const PAD_PLATE_SRC = 'assets/images/ui/dpad-plate.png';
export function padPlateArt() {
  return `<img src="${PAD_PLATE_SRC}" alt="" draggable="false" aria-hidden="true">`;
}

/** A key's arrow (points up; CSS turns it for the other keys). */
export const ARROW_ICON = '<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false"><path d="M20 6 33 20H25V33H15V20H7Z" fill="currentColor" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/></svg>';

/** The action key's icons: PICK, the claw closed on a frame; DROP, the claw open and the frame going down. */
const CLAW_HEAD = '<path d="M24 3v9"/><rect x="16" y="12" width="16" height="7" rx="2" fill="currentColor"/>';
export const CLAW_ICONS = Object.freeze({
  pick: `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">${CLAW_HEAD}<path d="M19 19c-7 5-7 13 0 18"/><path d="M29 19c7 5 7 13 0 18"/><path d="M24 25l5 9H19Z" stroke-width="3"/></g></svg>`,
  drop: `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">${CLAW_HEAD}<path d="M19 19c-8 2-11 8-10 14"/><path d="M29 19c8 2 11 8 10 14"/><path d="M24 32l6 10H18Z" stroke-width="3"/></g></svg>`,
});
