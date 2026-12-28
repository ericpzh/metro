#!/usr/bin/env node
/**
 * Sync Blender 5.3 exit models into the Web game (`game/public/exits/`):
 *   - Exports all 30 exit models across High / Balanced / Low tiers as Z-up,
 *     material-merged, Draco-compressed GLBs.
 *   - Ensures Three.js's local Draco WASM decoder exists in `game/public/draco/`.
 *   - Writes `game/public/exits/manifest.json`.
 *
 * Usage:
 *   node tools/blender-exits/sync-web.mjs [--city guangzhou] [--tiers high,balanced,low] [--jobs 4]
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  PY_DIR,
  REPO_ROOT,
  WEB_EXITS_ROOT,
  detectBlender,
  getAllExitParts,
  runBlenderPythonAsync,
} from './catalog.mjs';

const WEB_DRACO_ROOT = resolve(REPO_ROOT, 'game', 'public', 'draco');
const THREE_DRACO_SRC = resolve(REPO_ROOT, 'game', 'node_modules', 'three', 'examples', 'jsm', 'libs', 'draco', 'gltf');
const WORKER_LIMIT_BYTES = 25 * 1024 * 1024;

function parseArgs(argv) {
  const opts = { city: null, tiers: 'high,balanced,low', jobs: 4, slugs: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--city') opts.city = String(argv[++i] || '').toLowerCase();
    else if (a === '--tiers') opts.tiers = String(argv[++i] || 'high,balanced,low');
    else if (a === '--jobs') opts.jobs = Math.max(1, Number(argv[++i]) || 4);
    else if (!a.startsWith('--')) opts.slugs.push(a);
  }
  return opts;
}

function copyDracoDecoder() {
  mkdirSync(WEB_DRACO_ROOT, { recursive: true });
  for (const file of ['draco_decoder.wasm', 'draco_wasm_wrapper.js', 'draco_decoder.js']) {
    const src = join(THREE_DRACO_SRC, file);
    if (existsSync(src)) copyFileSync(src, join(WEB_DRACO_ROOT, file));
  }
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await fn(items[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

async function main() {
  const blender = detectBlender();
  if (!blender.available) throw new Error(blender.error);
  const opts = parseArgs(process.argv.slice(2));

  let parts = getAllExitParts();
  if (opts.slugs.length) {
    const wanted = new Set(opts.slugs.map(s => s.toLowerCase()));
    parts = parts.filter(p => wanted.has(p.slug) || wanted.has(p.id.toLowerCase()));
  } else if (opts.city) {
    parts = parts.filter(p => p.city === opts.city);
  }

  copyDracoDecoder();
  mkdirSync(WEB_EXITS_ROOT, { recursive: true });

  const scriptPath = join(PY_DIR, 'export_web_part.py');
  console.log(`Exporting ${parts.length} Web Draco exit models (tiers=${opts.tiers}, jobs=${opts.jobs})...`);

  const results = await runPool(parts, opts.jobs, async part => {
    const res = await runBlenderPythonAsync(scriptPath, [
      '--blend', part.blendPath,
      '--out-root', WEB_EXITS_ROOT,
      '--tiers', opts.tiers,
    ]);
    for (const [tier, info] of Object.entries(res.tiers || {})) {
      if (info.bytes >= WORKER_LIMIT_BYTES) {
        throw new Error(`${part.slug} [${tier}] is ${(info.bytes / 1048576).toFixed(2)} MiB (>= 25 MiB Cloudflare limit)`);
      }
    }
    const h = res.tiers?.high;
    const b = res.tiers?.balanced;
    const l = res.tiers?.low;
    const kb = x => x ? `${Math.round(x.bytes / 1024)}KB` : '-';
    console.log(`  ${part.slug.padEnd(26)} H=${kb(h).padStart(6)} (${h?.triangles ?? '-'}t/${h?.meshes ?? '-'}m)  B=${kb(b).padStart(6)} (${b?.triangles ?? '-'}t)  L=${kb(l).padStart(6)} (${l?.triangles ?? '-'}t)`);
    return res;
  });

  const manifestPath = join(WEB_EXITS_ROOT, 'manifest.json');
  const existingParts = (opts.slugs.length || opts.city) && existsSync(manifestPath)
    ? (JSON.parse(readFileSync(manifestPath, 'utf8')).parts || {})
    : {};
  const mergedParts = { ...existingParts };
  for (const r of results) {
    mergedParts[r.slug] = {
      id: r.id,
      slug: r.slug,
      file: r.file,
      city: r.city,
      bays: r.bays,
      covered: r.covered,
      thresholdOrigin: r.thresholdOrigin,
      tiers: Object.fromEntries(
        Object.entries(r.tiers).map(([t, info]) => [
          t,
          { bytes: info.bytes, meshes: info.meshes, triangles: info.triangles, bounds: info.bounds },
        ]),
      ),
    };
  }
  const totalsBytes = { high: 0, balanced: 0, low: 0 };
  const sortedParts = {};
  for (const slug of Object.keys(mergedParts).sort()) {
    const entry = mergedParts[slug];
    sortedParts[slug] = entry;
    for (const [t, info] of Object.entries(entry.tiers || {})) {
      totalsBytes[t] = (totalsBytes[t] || 0) + (info.bytes || 0);
    }
  }
  const manifest = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    blenderVersion: blender.version,
    draco: true,
    zUp: true,
    parts: sortedParts,
    totalsBytes,
  };

  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  console.log('\nTotals:');
  for (const t of ['high', 'balanced', 'low']) {
    console.log(`  ${t.padEnd(9)}: ${(manifest.totalsBytes[t] / 1048576).toFixed(2)} MiB`);
  }
}

main().catch(err => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
