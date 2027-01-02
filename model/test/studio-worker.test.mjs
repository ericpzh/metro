import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import worker from '../worker/index.js';
import { messages } from '../src/i18n/messages.js';
import { studioLangHref } from '../src/studio-i18n.js';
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
    ['https://stationdesigner.com/studio/trains', 'https://stationdesigner.com/studio/'],
    ['https://stationdesigner.com/studio/en/trains', 'https://stationdesigner.com/studio/en/'],
    ['https://stationdesigner.com/studio/vehicles', 'https://stationdesigner.com/studio/vehicles.html'],
    ['https://stationdesigner.com/studio/en/vehicles', 'https://stationdesigner.com/studio/en/vehicles.html'],
    ['https://stationdesigner.com/studio/cars/', 'https://stationdesigner.com/studio/vehicles.html'],
    ['https://stationdesigner.com/studio/en/cars/', 'https://stationdesigner.com/studio/en/vehicles.html'],
    ['https://stationdesigner.com/studio/people', 'https://stationdesigner.com/studio/anime-people.html'],
    ['https://stationdesigner.com/studio/en/people', 'https://stationdesigner.com/studio/en/anime-people.html'],
    ['https://stationdesigner.com/studio/sounds/', 'https://stationdesigner.com/studio/sounds.html'],
    ['https://stationdesigner.com/studio/en/sounds/', 'https://stationdesigner.com/studio/en/sounds.html'],
  ];

  for (const [input, expected] of cases) {
    const res = await worker.fetch(new Request(input), env);
    assert.equal(res.status, 308, `Expected 308 for ${input}`);
    assert.equal(res.headers.get('location'), expected);
  }
});

test('studio worker serves Trains as default at /studio/, /studio/en/, and workers.dev root', async () => {
  const { env, seenAssets } = makeMockEnv();

  const r1 = await worker.fetch(new Request('https://stationdesigner.com/studio/'), env);
  assert.equal(r1.status, 200);
  assert.equal(await r1.text(), 'ASSET:/trains.html');

  const rEn = await worker.fetch(new Request('https://stationdesigner.com/studio/en/'), env);
  assert.equal(rEn.status, 200);
  assert.equal(await rEn.text(), 'ASSET:/trains.html');

  const rEnPeople = await worker.fetch(new Request('https://stationdesigner.com/studio/en/anime-people.html'), env);
  assert.equal(rEnPeople.status, 200);
  assert.equal(await rEnPeople.text(), 'ASSET:/anime-people.html');

  const r2 = await worker.fetch(new Request('https://metro-studio.example.workers.dev/'), env);
  assert.equal(r2.status, 200);
  assert.equal(await r2.text(), 'ASSET:/trains.html');

  const r3 = await worker.fetch(new Request('https://stationdesigner.com/studio/anime-people.html'), env);
  assert.equal(r3.status, 200);
  assert.equal(await r3.text(), 'ASSET:/anime-people.html');

  assert.deepEqual(seenAssets, ['/trains.html', '/trains.html', '/anime-people.html', '/trains.html', '/anime-people.html']);
});

test('studio topbar nav puts Trains first as default route and studioLangHref normalizes trains.html to root', () => {
  const pages = [
    ['trains.html', './'],
    ['vehicles.html', './vehicles.html'],
    ['anime-people.html', './anime-people.html'],
    ['sounds.html', './sounds.html'],
  ];
  for (const [file, activeHref] of pages) {
    const html = readFileSync(resolve(import.meta.dirname, '..', file), 'utf8');
    const navMatch = html.match(/<nav>([\s\S]*?)<\/nav>/);
    assert.ok(navMatch, `Expected <nav> in ${file}`);
    const links = [...navMatch[1].matchAll(/<a([^>]*)href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map(m => ({
      active: /\bclass="[^"]*\bactive\b/.test(m[1]),
      href: m[2],
      label: m[3].trim(),
    }));
    assert.deepEqual(
      links.map(l => l.href),
      ['./', './vehicles.html', './anime-people.html', './sounds.html'],
      `Expected Trains, Vehicles, People, Sounds nav order in ${file}`,
    );
    assert.equal(links.find(l => l.active)?.href, activeHref, `Expected ${activeHref} active in ${file}`);
  }

  assert.equal(studioLangHref('en', '/studio/trains.html'), '/studio/en/');
  assert.equal(studioLangHref('zh', '/studio/en/trains.html'), '/studio/');
  assert.equal(studioLangHref('en', '/studio/vehicles.html'), '/studio/en/vehicles.html');
  assert.equal(studioLangHref('zh', '/studio/en/vehicles.html'), '/studio/vehicles.html');
  assert.equal(studioLangHref('en', '/studio/vehicles'), '/studio/en/vehicles.html');
  assert.equal(studioLangHref('en', '/studio/cars/'), '/studio/en/vehicles.html');
  assert.equal(studioLangHref('en', '/studio/anime-people.html'), '/studio/en/anime-people.html');
  assert.equal(studioLangHref('zh', '/studio/en/anime-people.html'), '/studio/anime-people.html');
});

test('studio 3D tabs show persistent WASD/QE movement hint and bind Space pause/resume', () => {
  const cases = [
    ['trains.html', 'src/trains/main.js', 'trains_controls_hint'],
    ['vehicles.html', 'src/vehicles/main.js', 'vehicles_controls_hint'],
    ['anime-people.html', 'src/anime-people/main.js', 'people_controls_hint'],
  ];
  for (const [htmlFile, jsFile, key] of cases) {
    const html = readFileSync(resolve(import.meta.dirname, '..', htmlFile), 'utf8');
    const js = readFileSync(resolve(import.meta.dirname, '..', jsFile), 'utf8');
    assert.match(html, /id="controls-hint"/, `Expected #controls-hint in ${htmlFile}`);
    assert.match(js, new RegExp(`setMsg\\('#controls-hint', '${key}'\\)`), `Expected ${key} wiring in ${jsFile}`);
    assert.match(js, /(?:e\.)?code === 'Space'/, `Expected Space shortcut in ${jsFile}`);
    assert.match(messages[key]?.zh || '', /WASD.*QE/);
    assert.match(messages[key]?.en || '', /WASD.*QE/);
  }
});

test('studio worker serves R2 assets with proper headers, HEAD, 304, and rejects traversal', async () => {
  const r2 = new Map([
    [
      'anime-people/manifest.json',
      { bytes: Buffer.from('{"ok":true}'), etag: '"m1"', contentType: 'application/json; charset=utf-8' },
    ],
    [
      'vehicle-models/ultra/mpv.glb',
      { bytes: Buffer.from('glTF-veh'), etag: '"v1"', contentType: 'model/gltf-binary' },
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

  const resVehGlb = await worker.fetch(
    new Request('https://stationdesigner.com/studio/en/vehicle-models/ultra/mpv.glb?v=789'),
    env,
  );
  assert.equal(resVehGlb.status, 200);
  assert.equal(resVehGlb.headers.get('content-type'), 'model/gltf-binary');
  assert.equal(resVehGlb.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal(await resVehGlb.text(), 'glTF-veh');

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
    'train-unity-tiers/ultra/train-a-cab-lead.glb': 'aaa000bbb111',
    'train-unity-tiers/balanced/train-a-cab-lead.glb': 'ccc222ddd333',
    'train-unity-tiers/low/train-a-cab-lead.glb': 'eee444fff555',
    'train-previews/train-a-cab-lead/three-quarter.png': 'aaa111bbb222',
  });
  assert.equal(catalog.hosted, true);
  assert.equal(Object.keys(catalog.stocks).length, 5);
  assert.equal(catalog.parts.length, 36);
  const lead = catalog.parts.find(p => p.slug === 'train-a-cab-lead');
  assert.equal(lead.version, 'b277ec0d05db');
  assert.equal(lead.hasUnityUltra, true);
  assert.equal(lead.hasUnityBalanced, true);
  assert.equal(lead.hasUnityLow, true);
  assert.equal(lead.tierVersions?.ultra, 'aaa000bbb111');
  assert.equal(lead.tierVersions?.balanced, 'ccc222ddd333');
  assert.equal(lead.tierVersions?.low, 'eee444fff555');
  assert.equal(lead.renderVersions['three-quarter'], 'aaa111bbb222');

  const r2Entries = collectR2AssetEntries();
  assert.ok(r2Entries.some(e => e.key === 'anime-people/manifest.json'));
  assert.ok(r2Entries.some(e => e.key === 'vehicle-models/manifest.json'));
  assert.ok(r2Entries.some(e => e.key === 'vehicle-models/ultra/mpv.glb'));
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
