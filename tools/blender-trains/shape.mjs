#!/usr/bin/env node
/**
 * Train shape regression CLI (Layers 1 & 2: deterministic CPU multi-view raycast + 3D BVH deviation).
 *
 * Commands:
 *   baseline (<slug> | --stock A | --formations | --all) [--tier high] [--jobs 4]
 *   check    (<slug> | --stock A | --formations | --all) [--tier high] [--vs baseline|high]
 *            [--profile strict|optimize|balanced|low] [--write-diffs] [--jobs 4]
 */

import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PY_DIR,
  STAGING_ROOT,
  findTrainPart,
  getAllTrainParts,
  runBlenderPythonAsync,
} from './catalog.mjs';

const BASELINE_ROOT = join(STAGING_ROOT, 'shape-baseline');
const DIFF_ROOT = join(STAGING_ROOT, 'shape-diffs');

function parseFlags(argv) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      pos.push(a);
    }
  }
  return { pos, flags };
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

function selectParts(pos, flags) {
  const all = getAllTrainParts();
  if (flags.all) return all;
  if (flags.stock) {
    const stocks = String(flags.stock).toUpperCase().split(',').filter(Boolean);
    return all.filter(p => stocks.includes(p.stock));
  }
  if (flags.cars) {
    return all.filter(p => p.kind === 'cab' || p.kind === 'mid');
  }
  if (flags.formations || pos.length === 0) {
    return all.filter(p => p.kind !== 'mark');
  }
  const out = [];
  for (const q of pos) {
    const p = findTrainPart(q);
    if (!p) throw new Error(`Unknown train part "${q}"`);
    out.push(p);
  }
  return out;
}

async function cmdBaseline(pos, flags) {
  const tier = String(flags.tier || 'high');
  const jobs = Math.max(1, Number(flags.jobs || 4) || 4);
  const targets = selectParts(pos, flags);
  const npzDir = join(BASELINE_ROOT, 'signatures', tier);
  const glbDir = join(BASELINE_ROOT, 'glbs', tier);
  mkdirSync(npzDir, { recursive: true });
  mkdirSync(glbDir, { recursive: true });

  const results = await runPool(targets, jobs, async part => {
    const srcGlb = join(STAGING_ROOT, tier, part.file);
    if (!existsSync(srcGlb)) {
      throw new Error(`Missing staged GLB: ${srcGlb}. Run npm run blender:trains:export first.`);
    }
    const outNpz = join(npzDir, `${part.slug}.npz`);
    const dstGlb = join(glbDir, part.file);
    copyFileSync(srcGlb, dstGlb);

    const pyArgs = [
      '--mode', 'capture',
      '--slug', part.slug,
      '--kind', part.kind,
      '--glb', srcGlb,
      '--out-npz', outNpz,
    ];
    if (part.stock) pyArgs.push('--stock', part.stock);
    if (part.lamp) pyArgs.push('--lamp', part.lamp);

    const res = await runBlenderPythonAsync(join(PY_DIR, 'shape_check.py'), pyArgs);
    console.error(
      `  baseline ${part.slug.padEnd(22)} ${String(res.triangles).padStart(7)}t  ` +
      `${res.views} views  ${(res.npz_bytes / 1024).toFixed(0)} KB  (${res.elapsed_s}s)`
    );
    return res;
  });

  const totalTris = results.reduce((s, r) => s + r.triangles, 0);
  const totalBytes = results.reduce((s, r) => s + r.npz_bytes, 0);
  const summary = {
    ok: true,
    tier,
    updatedAt: new Date().toISOString(),
    count: results.length,
    totalTriangles: totalTris,
    signatureBytes: totalBytes,
    parts: Object.fromEntries(results.map(r => [r.slug, { triangles: r.triangles, views: r.views, npzBytes: r.npz_bytes }])),
  };
  writeFileSync(join(BASELINE_ROOT, `baseline-${tier}.json`), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
}

async function cmdCheck(pos, flags) {
  const tier = String(flags.tier || 'high');
  const vs = String(flags.vs || (tier === 'high' ? 'baseline' : 'high'));
  const profile = String(flags.profile || (vs === 'baseline' ? 'strict' : tier));
  const jobs = Math.max(1, Number(flags.jobs || 4) || 4);
  const targets = selectParts(pos, flags);

  const results = await runPool(targets, jobs, async part => {
    const candGlb = join(STAGING_ROOT, tier, part.file);
    if (!existsSync(candGlb)) {
      throw new Error(`Missing candidate GLB: ${candGlb}`);
    }
    const pyArgs = [
      '--mode', 'compare',
      '--slug', part.slug,
      '--kind', part.kind,
      '--cand-glb', candGlb,
      '--profile', profile,
      '--diff-dir', join(DIFF_ROOT, `${tier}-vs-${vs}`, part.slug),
    ];
    if (part.stock) pyArgs.push('--stock', part.stock);
    if (part.lamp) pyArgs.push('--lamp', part.lamp);
    if (flags['write-diffs']) pyArgs.push('--write-diffs');

    if (vs === 'baseline' || vs === 'baseline-high') {
      const bTier = vs === 'baseline-high' ? 'high' : tier;
      const bNpz = join(BASELINE_ROOT, 'signatures', bTier, `${part.slug}.npz`);
      const bGlb = join(BASELINE_ROOT, 'glbs', bTier, part.file);
      if (!existsSync(bNpz) && !existsSync(bGlb)) {
        throw new Error(`Missing shape baseline for ${part.slug} [${bTier}]. Run blender:trains:shape:baseline first.`);
      }
      if (existsSync(bNpz)) pyArgs.push('--baseline-npz', bNpz);
      if (existsSync(bGlb)) pyArgs.push('--ref-glb', bGlb);
    } else {
      const refGlb = join(STAGING_ROOT, vs, part.file);
      if (!existsSync(refGlb)) {
        throw new Error(`Missing reference GLB: ${refGlb}`);
      }
      pyArgs.push('--ref-glb', refGlb);
    }

    const res = await runBlenderPythonAsync(join(PY_DIR, 'shape_check.py'), pyArgs);
    const status = res.ok ? 'PASS' : 'FAIL';
    const s = res.summary;
    console.error(
      `  [${status}] ${part.slug.padEnd(22)} ` +
      `${String(res.ref_triangles).padStart(7)} -> ${String(res.cand_triangles).padStart(7)}t ` +
      `(${res.reduction_pct >= 0 ? '-' : '+'}${Math.abs(res.reduction_pct).toFixed(1)}%)  ` +
      `IoU=${s.worst_iou.toFixed(4)}  dBad=${s.worst_depth_bad_pct.toFixed(2)}%  ` +
      `nBad=${s.worst_normal_bad_pct.toFixed(2)}%  mat=${s.worst_mat_match_pct.toFixed(1)}%  ` +
      `3Dmax=${s.surface_max_mm ?? '-'}mm`
    );
    for (const f of res.failures) {
      console.error(`         ! ${f}`);
    }
    return res;
  });

  const failed = results.filter(r => !r.ok);
  const refTotal = results.reduce((s, r) => s + r.ref_triangles, 0);
  const candTotal = results.reduce((s, r) => s + r.cand_triangles, 0);
  const report = {
    ok: failed.length === 0,
    tier,
    vs,
    profile,
    checked: results.length,
    failed: failed.length,
    refTriangles: refTotal,
    candTriangles: candTotal,
    savedTriangles: refTotal - candTotal,
    savedPct: refTotal > 0 ? Number((((refTotal - candTotal) / refTotal) * 100).toFixed(2)) : 0,
    failedSlugs: failed.map(r => ({ slug: r.slug, failures: r.failures, worstNodes: r.surface?.worst_nodes?.slice(0, 3) })),
  };
  writeFileSync(join(STAGING_ROOT, `shape-report-${tier}-vs-${vs}.json`), JSON.stringify({ ...report, parts: results }, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  if (failed.length > 0) process.exitCode = 1;
}

async function main() {
  const [cmd = 'check', ...rest] = process.argv.slice(2);
  const { pos, flags } = parseFlags(rest);
  if (cmd === 'baseline') {
    await cmdBaseline(pos, flags);
  } else if (cmd === 'check') {
    await cmdCheck(pos, flags);
  } else {
    throw new Error(`Unknown command "${cmd}". Expected: baseline | check`);
  }
}

main().catch(err => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
