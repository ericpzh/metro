import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { messages } from '../src/i18n/messages.js';
import {
  buildStaticTrainCatalog,
  collectR2AssetEntries,
  versionForSha256,
} from '../../tools/studio-deploy.mjs';

function makeMockEnv(r2Map = new Map()) {
  const seenAssets = [];
  return {
    seenAssets,
    env: {
      ASSET_PREFIX: '/studio',
      ASSETS: {
        async fetch(req) {
          const u = new URL(req.url);
          seenAssets.push(u.pathname);
          return new Response(`ASSET:${u.pathname}`, { status: 200 });
        },
      },
      STUDIO_ASSETS: {
        async head(key) {
          const item = r2Map.get(key);
          if (!item) return null;
          return {
            size: item.bytes.length,
            httpEtag: item.etag,
            httpMetadata: { contentType: item.contentType },
          };
        },
        async get(key, opts) {
          const item = r2Map.get(key);
          if (!item) return null;
          if (opts?.onlyIf?.get?.('if-none-match') === item.etag) {
            return {
              size: item.bytes.length,
              httpEtag: item.etag,
              httpMetadata: { contentType: item.contentType },
            };
          }
          return {
            body: item.bytes,
            size: item.bytes.length,
            httpEtag: item.etag,
            httpMetadata: { contentType: item.contentType },
            range: { offset: 0, length: item.bytes.length },
          };
        },
      },
    },
  };
}

test('studio worker redirects bare /studio and friendly tab aliases', async () => {
  const { env } = makeMockEnv();

  const cases = [
    ['https://stationdesigner.com/studio', 'https://stationdesigner.com/studio/'],
    ['https://stationdesigner.com/studio/index.html', 'https://stationdesigner.com/studio/'],
    ['https://stationdesigner.com/studio/en', 'https://stationdesigner.com/studio/en/'],
    ['https://stationdesigner.com/studio/en/index.html', 'https://stationdesigner.com/studio/en/'],
    ['https://stationdesigner.com/studio/people', 'https://stationdesigner.com/studio/'],
    ['https://stationdesigner.com/studio/en/people', 'https://stationdesigner.com/studio/en/'],
    ['https://stationdesigner.com/studio/trains', 'https://stationdesigner.com/studio/trains.html'],
    ['https://stationdesigner.com/studio/en/trains', 'https://stationdesigner.com/studio/en/trains.html'],
    ['https://stationdesigner.com/studio/sounds/', 'https://stationdesigner.com/studio/sounds.html'],
    ['https://stationdesigner.com/studio/en/sounds/', 'https://stationdesigner.com/studio/en/sounds.html'],
  ];

  for (const [input, expected] of cases) {
    const res = await worker.fetch(new Request(input), env);
    assert.equal(res.status, 308, `Expected 308 for ${input}`);
    assert.equal(res.headers.get('location'), expected);
  }
});

test('studio worker serves People as default at /studio/, /studio/en/, and workers.dev root', async () => {
  const { env, seenAssets } = makeMockEnv();

  const r1 = await worker.fetch(new Request('https://stationdesigner.com/studio/'), env);
  assert.equal(r1.status, 200);
  assert.equal(await r1.text(), 'ASSET:/anime-people.html');

  const rEn = await worker.fetch(new Request('https://stationdesigner.com/studio/en/'), env);
  assert.equal(rEn.status, 200);
  assert.equal(await rEn.text(), 'ASSET:/anime-people.html');

  const rEnTrains = await worker.fetch(new Request('https://stationdesigner.com/studio/en/trains.html'), env);
  assert.equal(rEnTrains.status, 200);
  assert.equal(await rEnTrains.text(), 'ASSET:/trains.html');

  const r2 = await worker.fetch(new Request('https://metro-studio.example.workers.dev/'), env);
  assert.equal(r2.status, 200);
  assert.equal(await r2.text(), 'ASSET:/anime-people.html');

  const r3 = await worker.fetch(new Request('https://stationdesigner.com/studio/trains.html'), env);
  assert.equal(r3.status, 200);
  assert.equal(await r3.text(), 'ASSET:/trains.html');

  assert.deepEqual(seenAssets, ['/anime-people.html', '/anime-people.html', '/trains.html', '/anime-people.html', '/trains.html']);
});

test('studio worker serves R2 assets with proper headers, HEAD, 304, and rejects traversal', async () => {
  const r2 = new Map([
    [
      'anime-people/manifest.json',
      { bytes: Buffer.from('{"ok":true}'), etag: '"m1"', contentType: 'application/json; charset=utf-8' },
    ],
    [
      'train-unity-models/train-a-cab-lead.glb',
      { bytes: Buffer.from('glTF'), etag: '"t1"', contentType: 'application/octet-stream' },
    ],
    [
      'train-unity-tiers/low/train-a-cab-lead.glb',
      { bytes: Buffer.from('glTF-low'), etag: '"t1l"', contentType: 'application/octet-stream' },
    ],
    [
      'train-previews/train-a-mid/three-quarter.png',
      { bytes: Buffer.from('PNGDATA'), etag: '"p1"', contentType: 'image/png' },
    ],
  ]);
  const { env } = makeMockEnv(r2);

  const resJson = await worker.fetch(
    new Request('https://stationdesigner.com/studio/anime-people/manifest.json'),
    env,
  );
  assert.equal(resJson.status, 200);
  assert.equal(resJson.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(resJson.headers.get('etag'), '"m1"');
  assert.equal(await resJson.text(), '{"ok":true}');

  const resGlb = await worker.fetch(
    new Request('https://stationdesigner.com/studio/train-unity-models/train-a-cab-lead.glb?v=123'),
    env,
  );
  assert.equal(resGlb.status, 200);
  assert.equal(resGlb.headers.get('content-type'), 'model/gltf-binary');
  assert.equal(resGlb.headers.get('cache-control'), 'public, max-age=31536000, immutable');

  const resTierGlb = await worker.fetch(
    new Request('https://stationdesigner.com/studio/en/train-unity-tiers/low/train-a-cab-lead.glb?v=456'),
    env,
  );
  assert.equal(resTierGlb.status, 200);
  assert.equal(resTierGlb.headers.get('content-type'), 'model/gltf-binary');
  assert.equal(resTierGlb.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal(await resTierGlb.text(), 'glTF-low');

  const resPreview = await worker.fetch(
    new Request('https://stationdesigner.com/studio/en/train-previews/train-a-mid/three-quarter.png'),
    env,
  );
  assert.equal(resPreview.status, 200);
  assert.equal(resPreview.headers.get('content-type'), 'image/png');
  assert.equal(await resPreview.text(), 'PNGDATA');

  const resHead = await worker.fetch(
    new Request('https://stationdesigner.com/studio/train-unity-models/train-a-cab-lead.glb', { method: 'HEAD' }),
    env,
  );
  assert.equal(resHead.status, 200);
  assert.equal(resHead.headers.get('content-length'), '4');

  const res304 = await worker.fetch(
    new Request('https://stationdesigner.com/studio/anime-people/manifest.json', {
      headers: { 'If-None-Match': '"m1"' },
    }),
    env,
  );
  assert.equal(res304.status, 304);

  const res404 = await worker.fetch(
    new Request('https://stationdesigner.com/studio/anime-people/missing.bin'),
    env,
  );
  assert.equal(res404.status, 404);

  const resTraversal = await worker.fetch(
    new Request('https://stationdesigner.com/studio/anime-people/bad%5Ckey.txt'),
    env,
  );
  assert.equal(resTraversal.status, 400);
});

test('studio worker namespaces edge cache key by R2 version', async () => {
  const seenKeys = [];
  const prevCaches = globalThis.caches;
  const store = new Map();
  globalThis.caches = {
    default: {
      async match(req) {
        seenKeys.push({ op: 'match', url: req.url });
        return store.get(req.url) || undefined;
      },
      async put(req, res) {
        seenKeys.push({ op: 'put', url: req.url });
        store.set(req.url, res);
      },
    },
  };
  try {
    const r2 = new Map([
      [
        'train-unity-models/train-a-cab-lead.glb',
        { bytes: Buffer.from('NEWDATA'), etag: '"new1"', contentType: 'model/gltf-binary' },
      ],
    ]);
    const { env } = makeMockEnv(r2);
    env.R2_VERSIONS = { 'train-unity-models/train-a-cab-lead.glb': 'deadbeef1234' };

    // Plant a stale unversioned entry in edge cache
    store.set('https://studio-r2-cache.internal/train-unity-models/train-a-cab-lead.glb', new Response('OLD'));

    const resUnversioned = await worker.fetch(
      new Request('https://stationdesigner.com/studio/train-unity-models/train-a-cab-lead.glb'),
      env,
    );
    assert.equal(resUnversioned.status, 200);
    assert.equal(await resUnversioned.text(), 'NEWDATA');
    assert.equal(resUnversioned.headers.get('cache-control'), 'public, max-age=86400, s-maxage=604800');
    assert.ok(seenKeys.some(e => e.op === 'match' && e.url.endsWith('?v=deadbeef1234')));

    const resVersioned = await worker.fetch(
      new Request('https://stationdesigner.com/studio/train-unity-models/train-a-cab-lead.glb?v=cafebabe5678'),
      env,
    );
    assert.equal(resVersioned.status, 200);
    assert.equal(resVersioned.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.ok(seenKeys.some(e => e.op === 'match' && e.url.endsWith('?v=cafebabe5678')));
  } finally {
    globalThis.caches = prevCaches;
  }
});

test('studio deploy helpers enumerate static train catalog and R2 assets', () => {
  assert.equal(versionForSha256('b277ec0d05db89e614ed92c00fa251529c0702a4c8b0575d7e6beac5b05783b6'), 'b277ec0d05db');
  const catalog = buildStaticTrainCatalog({
    'train-unity-models/train-a-cab-lead.glb': 'b277ec0d05db',
    'train-unity-tiers/balanced/train-a-cab-lead.glb': 'ccc222ddd333',
    'train-unity-tiers/low/train-a-cab-lead.glb': 'eee444fff555',
    'train-previews/train-a-cab-lead/three-quarter.png': 'aaa111bbb222',
  });
  assert.equal(catalog.hosted, true);
  assert.equal(Object.keys(catalog.stocks).length, 5);
  assert.equal(catalog.parts.length, 35);
  const lead = catalog.parts.find(p => p.slug === 'train-a-cab-lead');
  assert.equal(lead.version, 'b277ec0d05db');
  assert.equal(lead.hasUnityBalanced, true);
  assert.equal(lead.hasUnityLow, true);
  assert.equal(lead.tierVersions?.balanced, 'ccc222ddd333');
  assert.equal(lead.tierVersions?.low, 'eee444fff555');
  assert.equal(lead.renderVersions['three-quarter'], 'aaa111bbb222');

  const r2Entries = collectR2AssetEntries();
  assert.ok(r2Entries.some(e => e.key === 'anime-people/manifest.json'));
  assert.ok(r2Entries.some(e => e.key === 'train-unity-models/train-a-cab-lead.glb'));
  assert.ok(r2Entries.some(e => e.key === 'train-unity-tiers/balanced/train-a-cab-lead.glb'));
  assert.ok(r2Entries.some(e => e.key === 'train-unity-tiers/low/train-a-cab-lead.glb'));
});

test('studio messages catalogue provides non-empty zh and en entries', () => {
  const keys = Object.keys(messages);
  assert.ok(keys.length > 200);
  for (const key of keys) {
    const entry = messages[key];
    assert.equal(typeof entry?.zh, 'string', `Missing zh for ${key}`);
    assert.equal(typeof entry?.en, 'string', `Missing en for ${key}`);
    assert.ok(entry.zh.length > 0, `Empty zh for ${key}`);
    assert.ok(entry.en.length > 0, `Empty en for ${key}`);
  }
});
