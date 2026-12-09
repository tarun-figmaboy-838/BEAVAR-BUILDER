/**
 * Preloads raster assets before they are needed. Optional assets may be missing (documented hooks).
 * A request that stalls (slow or flaky mobile data) never holds the game: after `timeoutMs` it is asked for once
 * more, and if it is still not here after a second wait it is let go (counted as `late`; the browser keeps
 * fetching it and the picture appears when it lands). A failed request is retried once before it counts as missing.
 */
export function preloadImages(entries, onProgress, { timeoutMs = 9000 } = {}) {
  const loaded = new Set();
  const missing = new Set();
  const late = new Set();
  let finished = 0;

  const tasks = entries.map(({ key, src, optional = false }) =>
    new Promise((resolve) => {
      let settled = false;
      let tries = 0;
      let timer = 0;
      const done = (outcome) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        finished += 1;
        ({ ok: loaded, late, missing })[outcome].add(key);
        if (outcome === 'missing' && !optional) console.error(`[assets] missing required asset: ${src}`);
        onProgress?.(finished / entries.length, key, outcome !== 'missing');
        resolve();
      };
      const attempt = () => {
        tries += 1;
        const image = new Image();
        image.decoding = 'async';
        image.onload = () => done('ok');
        image.onerror = () => (tries < 2 ? attempt() : done('missing'));
        clearTimeout(timer);
        timer = setTimeout(() => (tries < 2 ? attempt() : done('late')), timeoutMs);
        // a retry asks afresh (the same address would wait on the stalled request)
        image.src = tries > 1 ? `${src}${src.includes('?') ? '&' : '?'}retry=1` : src;
      };
      attempt();
    })
  );

  return Promise.all(tasks).then(() => ({ loaded, missing, late }));
}
