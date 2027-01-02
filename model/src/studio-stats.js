/**
 * Anonymous Studio model-view reporting to the Station Designer stats Worker.
 *
 * Mirrors game/src/app/globalStats.ts API resolution:
 *   - VITE_STATS_API_URL override when set
 *   - http://127.0.0.1:5176/stats/api in local dev
 *   - /stats/api on https://stationdesigner.com
 *   - disabled (null) elsewhere
 */

const VALID_CATEGORIES = new Set(['hair', 'outfit', 'staff', 'train', 'vehicle']);
const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const DEFAULT_DEBOUNCE_MS = 600;

function trimSlashes(url) {
  return String(url).trim().replace(/\/+$/, '');
}

export function resolveStudioStatsApiUrl({
  envUrl,
  dev = false,
  hostname = '',
} = {}) {
  if (typeof envUrl === 'string') {
    const clean = trimSlashes(envUrl);
    return clean || null;
  }
  const host = String(hostname || '').toLowerCase();
  if (dev || host === 'localhost' || host === '127.0.0.1') {
    return 'http://127.0.0.1:5176/stats/api';
  }
  if (host === 'stationdesigner.com') {
    return '/stats/api';
  }
  return null;
}

export function runtimeStudioStatsApiUrl() {
  const envUrl = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_STATS_API_URL : undefined;
  const dev = Boolean(typeof import.meta !== 'undefined' && import.meta.env?.DEV);
  const hostname = typeof location !== 'undefined' ? location.hostname : '';
  return resolveStudioStatsApiUrl({ envUrl, dev, hostname });
}

export function createStudioViewTracker({
  apiUrl = runtimeStudioStatsApiUrl(),
  fetchImpl = typeof fetch === 'function' ? (...args) => fetch(...args) : null,
  debounceMs = DEFAULT_DEBOUNCE_MS,
  setTimeoutImpl = (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeoutImpl = id => globalThis.clearTimeout(id),
} = {}) {
  const endpoint = apiUrl ? `${trimSlashes(apiUrl)}/v1/studio/view` : null;
  const lastReportedBySlot = new Map();
  const pendingBySlot = new Map();
  let timer = null;

  function flush() {
    if (timer !== null) {
      clearTimeoutImpl(timer);
      timer = null;
    }
    if (!endpoint || !fetchImpl || pendingBySlot.size === 0) {
      pendingBySlot.clear();
      return Promise.resolve(false);
    }

    const toSend = [];
    const seen = new Set();
    for (const [slot, item] of pendingBySlot.entries()) {
      const key = `${item.category}:${item.modelId}`;
      if (lastReportedBySlot.get(slot) === key) continue;
      lastReportedBySlot.set(slot, key);
      if (seen.has(key)) continue;
      seen.add(key);
      toSend.push({ category: item.category, modelId: item.modelId });
    }
    pendingBySlot.clear();

    if (toSend.length === 0) return Promise.resolve(false);

    return Promise.resolve()
      .then(() => fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ views: toSend }),
        keepalive: true,
      }))
      .then(res => Boolean(res?.ok))
      .catch(() => false);
  }

  function track(views) {
    if (!endpoint || !fetchImpl || !Array.isArray(views) || views.length === 0) return;
    let added = false;
    for (const item of views) {
      if (!item || typeof item !== 'object') continue;
      const category = typeof item.category === 'string' ? item.category.trim() : '';
      const modelId = typeof item.modelId === 'string' ? item.modelId.trim() : '';
      if (!VALID_CATEGORIES.has(category) || !MODEL_ID_RE.test(modelId)) continue;
      const slot = typeof item.slot === 'string' && item.slot ? item.slot : category;
      pendingBySlot.set(slot, { category, modelId });
      added = true;
    }
    if (!added) return;
    if (timer !== null) clearTimeoutImpl(timer);
    if (debounceMs <= 0) {
      void flush();
    } else {
      timer = setTimeoutImpl(() => { void flush(); }, debounceMs);
    }
  }

  function reset() {
    if (timer !== null) {
      clearTimeoutImpl(timer);
      timer = null;
    }
    pendingBySlot.clear();
    lastReportedBySlot.clear();
  }

  return { endpoint, track, flush, reset };
}

let sharedTracker = null;

export function trackStudioModelViews(views) {
  if (!sharedTracker) sharedTracker = createStudioViewTracker();
  sharedTracker.track(views);
}
