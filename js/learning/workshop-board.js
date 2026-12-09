/**
 * The blueprint on the worktable: the narration strip at the top (sized to its words, the whole line at once),
 * the drawing surface with the live triangle and the screen's widgets. Everything written on it is live text,
 * revealed word by word with the voice. The blueprint unrolls when the lesson opens and rolls away at the end.
 */
import { LEARNING_COPY } from './learning-content.js';
import { revealWords } from '../gameplay/feedback-controller.js';
import { playClassAnimation, wait, prefersReducedMotion } from '../core/motion.js';
import { VO_WORD_TIMES } from '../data/vo-word-times.js';

/** Stage-space geometry of the card and its parts. */
export const BOARD = Object.freeze({
  left: 112, top: 104, width: 1600, height: 820,
  /** The construction-site worktable the blueprint lies on (generated art, lossless). */
  backdrop: 'assets/images/workshop/worktable.webp',
  /** The drawing surface inside the card (below the narration strip), in card px. */
  surface: Object.freeze({ left: 20, top: 150, width: 1560, height: 640 }),
  canvas: Object.freeze({ width: 1560, height: 640 }),
});

const READING_MS_PER_CHARACTER = 58;         // a reading pace for lines without a clip (a clip sets its own)

/** When each word of `text` appears: the clip's measured word times, or an even pace. */
function wordDelays(text, spoken, typingMs) {
  const words = text.split(' ');
  const times = spoken.clipId ? VO_WORD_TIMES[spoken.clipId] : null;
  const synced = Array.isArray(times) && times.length === words.length;
  const step = words.length > 1 ? Math.max(40, Math.min(220, (typingMs - 300) / (words.length - 1))) : 0;
  return words.map((_, i) => Math.round(synced ? times[i] / (spoken.rate ?? 1) : i * step));
}
/** The index of the word where `phrase` begins in `text` (case and trailing punctuation ignored), or -1. */
function phraseIndex(text, phrase) {
  const clean = (w) => w.toLowerCase().replace(/[.,!?;:]+$/, '');
  const words = text.split(' ').map(clean);
  const wanted = phrase.split(' ').map(clean);
  for (let i = 0; i + wanted.length <= words.length; i += 1) {
    if (wanted.every((w, k) => words[i + k] === w)) return i;
  }
  return -1;
}

/** Keep in step with ws-unroll / ws-rollup in styles/learning.css. */
const OPEN_MS = 1000;                  // the sheet unrolling across the table (ws-unroll, ws-roll; paperUnfold lands at 1 s)
const TAPE_MS = 560;                   // the four tapes pressed on, one after another (ws-tape-on)

export function createWorkshopBoard({ hostEl, voice, audio }) {
  const root = document.createElement('div');
  root.className = 'workshop';
  root.dataset.state = 'ENTERING';
  root.setAttribute('aria-label', LEARNING_COPY.workshopTitle);
  root.innerHTML = `
    <div class="workshop__card">
      <div class="workshop__paper" aria-hidden="true"><span class="workshop__tape workshop__tape--tl"></span><span class="workshop__tape workshop__tape--tr"></span><span class="workshop__tape workshop__tape--bl"></span><span class="workshop__tape workshop__tape--br"></span></div>
      <div class="ws-narration" role="status" aria-live="polite" hidden>
        <p class="ws-narration__text"></p>
      </div>
      <div class="workshop__surface">
        <div class="ws-stage"></div>
        <div class="ws-overlay"></div>
      </div>
    </div>
    <span class="workshop__roll" aria-hidden="true"></span>
`;
  hostEl.appendChild(root);

  const stageEl = root.querySelector('.ws-stage');
  const overlayEl = root.querySelector('.ws-overlay');
  const narrationEl = root.querySelector('.ws-narration');
  const textEl = root.querySelector('.ws-narration__text');

  const reduced = () => prefersReducedMotion();
  let cueTimers = [];
  let currentLine = '';
  const cancelCues = () => { cueTimers.forEach(clearTimeout); cueTimers = []; };
  /** Runs each cue when its phrase is spoken (the words appear at the same moment). */
  function scheduleCues(text, spoken, typingMs, cues) {
    cancelCues();
    if (!cues?.length) return;
    const delays = wordDelays(text, spoken, typingMs);
    const start = () => {
      for (const cue of cues) {
        const index = phraseIndex(text, cue.phrase);
        const at = reduced() ? 0 : index >= 0 ? delays[index] : 0;
        cueTimers.push(setTimeout(() => { try { cue.run(); } catch (error) { console.error('[learning] cue', error); } }, at));
      }
    };
    (spoken.started ?? Promise.resolve()).then(start);
  }
  function setTone(tone) {
    if (tone) narrationEl.dataset.tone = tone;
    else delete narrationEl.dataset.tone;
  }

  return {
    root, stageEl, overlayEl, narrationEl,
    cancelCues,
    /** The intro's last shot: the blueprint lies rolled up at the table's left edge. */
    ready() {
      root.classList.remove('is-lowered');
      root.classList.add('is-ready');
    },
    /** The blueprint unrolls across the table behind its roll (the paper flutters and lands), then is taped down. */
    async rise({ signal } = {}) {
      root.classList.remove('is-lowered');
      root.classList.add('is-ready');
      await new Promise((resolve) => requestAnimationFrame(resolve));
      root.classList.remove('is-ready');
      root.classList.add('is-opening');
      audio?.play('paperUnfold');
      await wait(reduced() ? 0 : OPEN_MS, signal).catch(() => {});
      root.classList.remove('is-opening');
      root.classList.add('is-taping');
      audio?.play('stamp');
      await wait(reduced() ? 0 : TAPE_MS, signal).catch(() => {});
      root.classList.remove('is-taping');
      root.classList.add('is-up');
    },
    /** The lesson is done: the sheet stays open on the table while the huddle comes back over it (the outro). */
    async lower({ signal } = {}) {
      await wait(reduced() ? 0 : 200, signal).catch(() => {});
    },
    setState(name) {
      root.dataset.state = name;
    },
    /**
     * The teaching line, whole (it wraps when long, never split into parts): the words appear at the voice's
     * pace and each cue ({ phrase, run }) fires on its spoken word. `focus` words take the key-word style;
     * `tone` ('correct' | 'retry' | 'assist') marks a feedback line.
     */
    narrate(text, { focus = null, cues = null, tone = null } = {}) {
      narrationEl.hidden = false;
      setTone(tone);
      playClassAnimation(narrationEl, 'is-swapping', 360);
      const spoken = voice.say(text, { speaker: 'builder' });
      const typingMs = spoken.spoke ? Math.max(300, (spoken.seconds - 0.35) * 1000) : Math.min(4200, text.length * READING_MS_PER_CHARACTER);
      currentLine = text;
      const typed = revealWords(textEl, text, typingMs, focus, { times: spoken.clipId ? VO_WORD_TIMES[spoken.clipId] : null, rate: spoken.rate ?? 1, started: spoken.started });
      scheduleCues(text, spoken, typingMs, cues);
      return { finished: Promise.all([spoken.finished, typed]).then(() => undefined), seconds: spoken.seconds };
    },
    /** Puts a line back in the strip without saying it again (the instruction after a feedback line). */
    showText(text) {
      if (!text) return;
      narrationEl.hidden = false;
      setTone(null);
      currentLine = text;
      textEl.textContent = text;
      playClassAnimation(narrationEl, 'is-swapping', 360);
    },
    /** The line on screen, as plain text (for the QA hooks). */
    get narrationText() {
      return currentLine || (textEl.querySelector('.visually-hidden')?.textContent ?? textEl.textContent);
    },
    stopVoice() {
      voice.stop();
    },
    clearNarration() {
      currentLine = '';
      textEl.textContent = '';
      setTone(null);
    },
    hideNarration() {
      narrationEl.hidden = true;
    },
    destroy() {
      root.remove();
    },
  };
}
