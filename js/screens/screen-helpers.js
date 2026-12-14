import { playClassAnimation } from '../core/motion.js';

const ICONS = {
  // A round arrow coming back to its start: the ring runs from the top, round the right and the bottom, and
  // stops short at the upper left; a solid arrowhead at the top points back along it (to the left).
  replay: '<svg class="round-key__icon" viewBox="0 0 100 100" aria-hidden="true"><path d="M50 26A27 27 0 1 1 24.6 43.8" fill="none" stroke="currentColor" stroke-width="13" stroke-linecap="round"/><path d="M32 26 53 12.5V39.5Z" fill="currentColor" stroke="currentColor" stroke-width="5" stroke-linejoin="round"/></svg>',
};

/** A round key like the title's Play (no text: `label` is only its accessible name), e.g. replay on the completion screen. */
export function createCtaButton({ overlaysEl, audio, label, icon = 'replay', onPress }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `round-key round-key--${icon}`;
  button.setAttribute('aria-label', label);
  button.innerHTML = ICONS[icon] ?? '';
  let pressed = false;
  button.addEventListener('click', () => {
    if (pressed) return;
    pressed = true;
    audio.unlock();
    audio.play('uiTap');
    onPress();
  });
  overlaysEl.appendChild(button);
  playClassAnimation(button, 'is-entering', 600);
  button.focus({ preventScroll: true });
  return button;
}
