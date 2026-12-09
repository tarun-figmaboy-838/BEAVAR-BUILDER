import { playClassAnimation } from '../core/motion.js';

const ICONS = {
  replay: '<svg class="round-key__icon" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 5a11 11 0 1 1-10.4 7.4" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round"/><path d="M3.2 5.6 5.6 13l7.2-2.6" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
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
