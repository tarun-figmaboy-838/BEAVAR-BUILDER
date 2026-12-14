/**
 * Preloads raster assets before they are needed. Optional assets may be missing (documented hooks).
 * A picture that is slow (slow or flaky mobile data) never holds the game: after `waitMs` it is let go (counted as
 * `late`; the browser keeps fetching it and the picture appears when it lands). It is never asked for a second time
 * while it is still coming: on Slow 4G that doubled the download (measured 19.6 MB instead of 10 MB) and the page's
 * own <img> would not have used the copy anyway. A request that fails is asked for once more before it counts as missing.
 */
export function preloadImages(entries, onProgress, { waitMs = 18000 } = {}) {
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
        // after a failure the second request asks afresh (the browser may hold on to the failed answer)
        image.src = tries > 1 ? `${src}${src.includes('?') ? '&' : '?'}retry=1` : src;
      };
      timer = setTimeout(() => done('late'), waitMs);
      attempt();
    })
  );

  return Promise.all(tasks).then(() => ({ loaded, missing, late }));
}
