#!/usr/bin/env node
/**
 * Sync Blender 5.3 train models into the Web game (`game/public/trains/`):
 *   - Exports all 31 formation parts (5 stocks × 6 parts + shared pantograph)
 *     across High / Balanced / Low tiers as Z-up, material-merged, Draco-compressed GLBs.
 *   - Copies Three.js's local glTF Draco WASM decoder into `game/public/draco/`.
 *   - Writes `game/public/trains/manifest.json` with exact roof-well X offsets and byte budgets.
 *
 * Usage:
 *   node tools/blender-trains/sync-web.mjs [--stock A] [--tiers high,balanced,low] [--jobs 4]
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  PY_DIR,
  REPO_ROOT,
  detectBlender,
  getAllTrainParts,
  runBlenderPythonAsync,
} from './catalog.mjs';

const WEB_TRAINS_ROOT = resolve(REPO_ROOT, 'game', 'public', 'trains');
const WEB_DRACO_ROOT = resolve(REPO_ROOT, 'game', 'public', 'draco');
const THREE_DRACO_SRC = resolve(REPO_ROOT, 'game', 'node_modules', 'three', 'examples', 'jsm', 'libs', 'draco', 'gltf');
const WORKER_LIMIT_BYTES = 25 * 1024 * 1024;

function parseArgs(argv) {
  const opts = { stock: null, tiers: 'high,balanced,low', jobs: 4, slugs: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--stock') opts.stock = String(argv[++i] || '').toUpperCase();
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
    if (!existsSync(src)) throw new Error(`Missing Three.js Draco decoder file: ${src}`);
    copyFileSync(src, join(WEB_DRACO_ROOT, file));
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

  let parts = getAllTrainParts().filter(p => p.kind !== 'mark');
  if (opts.slugs.length) {
    const wanted = new Set(opts.slugs.map(s => s.toLowerCase()));
    parts = parts.filter(p => wanted.has(p.slug) || wanted.has(p.id.toLowerCase()));
  } else if (opts.stock) {
    parts = parts.filter(p => p.stock === opts.stock || p.kind === 'pantograph' || p.kind === 'collector-shoe');
  }

  copyDracoDecoder();
  mkdirSync(WEB_TRAINS_ROOT, { recursive: true });

  const scriptPath = join(PY_DIR, 'export_web_part.py');
  console.log(`Exporting ${parts.length} Web Draco train parts (tiers=${opts.tiers}, jobs=${opts.jobs})...`);

  const results = await runPool(parts, opts.jobs, async part => {
    const res = await runBlenderPythonAsync(scriptPath, [
      '--blend', part.blendPath,
      '--out-root', WEB_TRAINS_ROOT,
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
    console.log(`  ${part.slug.padEnd(20)} H=${kb(h).padStart(7)} (${h?.meshes ?? '-'}m)  B=${kb(b).padStart(7)}  L=${kb(l).padStart(7)}`);
    return res;
  });

  const manifestPath = join(WEB_TRAINS_ROOT, 'manifest.json');
  // A targeted cab export must not remove untouched car and roof entries.
  const previous = (opts.slugs.length || opts.stock) && existsSync(manifestPath)
    ? JSON.parse(readFileSync(manifestPath, 'utf8')).parts : {};
  const manifest = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    blenderVersion: blender.version,
    draco: true,
    zUp: true,
    parts: previous,
    totalsBytes: { high: 0, balanced: 0, low: 0 },
  };
  for (const r of results) {
    manifest.parts[r.slug] = {
      id: r.id,
      slug: r.slug,
      file: r.file,
      kind: r.kind,
      stock: r.stock,
      lamp: r.lamp,
      roofWellX: r.roofWellX,
      tiers: Object.fromEntries(
        Object.entries(r.tiers).map(([t, info]) => {
          return [t, { bytes: info.bytes, meshes: info.meshes, triangles: info.triangles, doors: info.doors }];
        }),
      ),
    };
  }

  for (const part of Object.values(manifest.parts)) {
    for (const [tier, info] of Object.entries(part.tiers)) manifest.totalsBytes[tier] += info.bytes;
  }
  const tmpManifest = `${manifestPath}.${process.pid}.tmp`;
  writeFileSync(tmpManifest, JSON.stringify(manifest, null, 2) + '\n');
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      renameSync(tmpManifest, manifestPath);
      break;
    } catch (err) {
      if (attempt === 7) throw err;
      await new Promise(r => setTimeout(r, 120 * (attempt + 1)));
    }
  }
  console.log('\nTotals:');
  for (const t of ['high', 'balanced', 'low']) {
    console.log(`  ${t.padEnd(9)}: ${(manifest.totalsBytes[t] / 1048576).toFixed(2)} MiB`);
  }
}

main().catch(err => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
