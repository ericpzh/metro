import test from 'node:test';
import assert from 'node:assert/strict';
import { createStudioViewTracker, resolveStudioStatsApiUrl } from '../src/studio-stats.js';

test('resolveStudioStatsApiUrl matches dev, production apex, explicit env override, and unknown hosts', () => {
  assert.equal(resolveStudioStatsApiUrl({ dev: true, hostname: '127.0.0.1' }), 'http://127.0.0.1:5176/stats/api');
  assert.equal(resolveStudioStatsApiUrl({ dev: false, hostname: 'localhost' }), 'http://127.0.0.1:5176/stats/api');
  assert.equal(resolveStudioStatsApiUrl({ dev: false, hostname: 'stationdesigner.com' }), '/stats/api');
  assert.equal(resolveStudioStatsApiUrl({ dev: false, hostname: 'preview.workers.dev' }), null);
  assert.equal(resolveStudioStatsApiUrl({ envUrl: 'https://custom.example/stats/api/', dev: false, hostname: 'other' }), 'https://custom.example/stats/api');
  assert.equal(resolveStudioStatsApiUrl({ envUrl: '', dev: true, hostname: 'localhost' }), null);
});

test('createStudioViewTracker debounces, deduplicates per slot, and only sends changed models', async () => {
  const calls = [];
  let scheduled = null;
  const tracker = createStudioViewTracker({
    apiUrl: 'http://127.0.0.1:5176/stats/api',
    debounceMs: 500,
    setTimeoutImpl: fn => {
      scheduled = fn;
      return 1;
    },
    clearTimeoutImpl: () => {
      scheduled = null;
    },
    fetchImpl: async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body), method: init.method, keepalive: init.keepalive });
      return { ok: true };
    },
  });

  // Rapid scrubbing through outfits before timer fires: only final outfit + hair are sent.
  tracker.track([
    { slot: 'hair', category: 'hair', modelId: 'F01' },
    { slot: 'garment', category: 'outfit', modelId: 'hoodie-jeans' },
  ]);
  tracker.track([
    { slot: 'hair', category: 'hair', modelId: 'F01' },
    { slot: 'garment', category: 'outfit', modelId: 'trench-coat' },
  ]);
  assert.equal(calls.length, 0);
  assert.ok(scheduled);
  await tracker.flush();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:5176/stats/api/v1/studio/view');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].keepalive, true);
  assert.deepEqual(calls[0].body, {
    views: [
      { category: 'hair', modelId: 'F01' },
      { category: 'outfit', modelId: 'trench-coat' },
    ],
  });

  // Changing only hair color / action re-tracks the same hair + outfit -> no duplicate POST.
  tracker.track([
    { slot: 'hair', category: 'hair', modelId: 'F01' },
    { slot: 'garment', category: 'outfit', modelId: 'trench-coat' },
  ]);
  await tracker.flush();
  assert.equal(calls.length, 1);

  // Switching to staff uniform with the same hair -> only staff uniform is sent.
  tracker.track([
    { slot: 'hair', category: 'hair', modelId: 'F01' },
    { slot: 'garment', category: 'staff', modelId: 'guangzhou-attendant' },
  ]);
  await tracker.flush();
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].body, {
    views: [{ category: 'staff', modelId: 'guangzhou-attendant' }],
  });
});

test('createStudioViewTracker ignores invalid items and swallows network errors', async () => {
  let attempted = 0;
  const tracker = createStudioViewTracker({
    apiUrl: '/stats/api',
    debounceMs: 0,
    fetchImpl: async () => {
      attempted += 1;
      throw new Error('offline');
    },
  });

  tracker.track([{ category: 'invalid', modelId: 'foo' }, { category: 'train', modelId: '../bad' }]);
  assert.equal(attempted, 0);

  tracker.track([{ slot: 'train', category: 'train', modelId: 'A-consist' }]);
  tracker.track([{ slot: 'vehicle', category: 'vehicle', modelId: 'mpv' }]);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(attempted, 2);
});
