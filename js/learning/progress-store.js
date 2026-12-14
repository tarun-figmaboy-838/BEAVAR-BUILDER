/**
 * Where the learner got to, kept on the device (localStorage; nothing leaves it), so a reload, a closed tab or a
 * dropped tablet picks up again: Play goes straight back to the lesson screen they were on, or to the crane task
 * they had reached, its earlier tasks already built (bug sheet L-02). Finishing clears it, so the next Play starts
 * from the beginning. Settings are not kept here (the sound switch keeps its own).
 *
 *   { stage: 'lesson', lesson: 'L07' }      the lesson, on that screen
 *   { stage: 'crane', task: 2 }             the crane game, on that task (0-based); task 0 opens with how to play
 *
 * A storage that cannot be used (private mode, a locked-down browser) only means nothing is resumed.
 */
const KEY = 'bridge-builder.progress.v1';

function safeStorage() {
  try {
    const storage = globalThis.localStorage;
    const probe = `${KEY}.probe`;
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

/** A saved place, checked: anything unreadable or out of range is dropped (`lessonIds`, `taskCount` say what is valid). */
export function readProgress(value, { lessonIds = [], taskCount = Infinity } = {}) {
  if (!value || typeof value !== 'object') return null;
  if (value.stage === 'lesson' && lessonIds.includes(value.lesson)) return { stage: 'lesson', lesson: value.lesson };
  if (value.stage === 'crane' && Number.isInteger(value.task) && value.task >= 0 && value.task < taskCount) return { stage: 'crane', task: value.task };
  return null;
}

export function createProgressStore({ lessonIds = [], taskCount = Infinity, storage = safeStorage() } = {}) {
  let last = null;
  return {
    /** The saved place, or null. */
    load() {
      if (!storage) return null;
      try {
        return readProgress(JSON.parse(storage.getItem(KEY) ?? 'null'), { lessonIds, taskCount });
      } catch {
        return null;
      }
    },
    /** Saves a place (the same place twice is written once). */
    save(place) {
      const checked = readProgress(place, { lessonIds, taskCount });
      if (!storage || !checked) return;
      const text = JSON.stringify(checked);
      if (text === last) return;
      last = text;
      try { storage.setItem(KEY, text); } catch { /* full or locked: nothing is resumed */ }
    },
    clear() {
      last = null;
      try { storage?.removeItem(KEY); } catch { /* nothing to clear */ }
    },
  };
}
