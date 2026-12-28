#!/usr/bin/env node
/**
 * Blender 5.3 Exit Modeling Pipeline CLI (`tools/blender-exits/cli.mjs`).
 *
 * Commands:
 *   status
 *   import-all [--city <city>] [--overwrite] [--jobs 4]
 *   upgrade    [--all | --city <city> | <slug...>] [--jobs 4]
 *   export     [--all | --city <city> | <slug...>] [--tiers high,balanced,low] [--render] [--jobs 4]
 *   promote    [--dry-run] [<slug...>]
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import {
  PY_DIR,
  REPO_ROOT,
  STAGING_MANIFEST_PATH,
  STAGING_ROOT,
  detectBlender,
  findExitPart,
  getAllExitParts,
  getStatus,
  runBlenderPythonAsync,
} from './catalog.mjs';
import { promoteParts } from './promote.mjs';

const require = createRequire(import.meta.url);
let validator = null;
function getValidator() {
  if (!validator) {
    validator = require(resolve(REPO_ROOT, 'tools', 'unity-assets', 'node_modules', 'gltf-validator'));
  }
  return validator;
}

async function validateGlb(glbPath) {
  const bytes = readFileSync(glbPath);
  const report = await getValidator().validateBytes(new Uint8Array(bytes));
  const issues = report.issues || {};
  return {
    errors: issues.numErrors || 0,
    warnings: issues.numWarnings || 0,
    infos: issues.numInfos || 0,
    hints: issues.numHints || 0,
    messages: (issues.messages || []).filter(m => m.severity <= 1),
  };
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

function selectTargets(args) {
  const flags = { city: null, all: false, overwrite: false, render: false, dryRun: false, tiers: 'high,balanced,low', jobs: 4 };
  const slugs = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--city') flags.city = String(args[++i] || '').toLowerCase();
    else if (a === '--all') flags.all = true;
    else if (a === '--overwrite') flags.overwrite = true;
    else if (a === '--render') flags.render = true;
    else if (a === '--dry-run') flags.dryRun = true;
    else if (a === '--tiers') flags.tiers = String(args[++i] || 'high,balanced,low');
    else if (a === '--jobs') flags.jobs = Math.max(1, Number(args[++i]) || 4);
    else if (!a.startsWith('--')) slugs.push(a);
  }
  let parts = getAllExitParts();
  if (slugs.length > 0) {
    parts = slugs.map(q => {
      const p = findExitPart(q);
      if (!p) throw new Error(`Unknown exit part: ${q}`);
      return p;
    });
  } else if (flags.city) {
    parts = parts.filter(p => p.city === flags.city);
  }
  return { parts, flags };
}

async function cmdImportAll(args) {
  const { parts, flags } = selectTargets(args);
  const scriptPath = join(PY_DIR, 'import_parts.py');
  let skipped = 0;
  const todo = parts.filter(p => {
    if (!flags.overwrite && existsSync(p.blendPath)) { skipped++; return false; }
    return true;
  });
  console.log(`Importing ${todo.length} exit GLBs into blender/exits/ (${skipped} existing skipped, jobs=${flags.jobs})...`);
  const results = await runPool(todo, flags.jobs, async part => {
    const res = await runBlenderPythonAsync(scriptPath, [
      '--glb', part.unityGlbPath,
      '--out', part.blendPath,
      '--id', part.id,
      '--slug', part.slug,
      '--city', part.city,
      '--kind', part.kind,
      '--bays', String(part.bays),
      '--covered', part.covered ? '1' : '0',
      '--pad-free', part.padFree ? '1' : '0',
      '--flat-roof', part.flatRoof ? '1' : '0',
      '--glass-roof', part.glassRoof ? '1' : '0',
    ]);
    console.log(`  imported ${part.slug.padEnd(26)} meshes=${String(res.meshes).padStart(3)} tris=${String(res.triangles).padStart(5)}`);
    return res;
  });
  return { ok: true, imported: results.length, skipped };
}

async function cmdUpgrade(args) {
  const { parts, flags } = selectTargets(args);
  const scriptPath = join(PY_DIR, 'upgrade_exits.py');
  console.log(`Upgrading ${parts.length} exit .blend models in Blender 5.3 (jobs=${flags.jobs})...`);
  const results = await runPool(parts, flags.jobs, async part => {
    const res = await runBlenderPythonAsync(scriptPath, ['--save'], { blendFile: part.blendPath });
    console.log(`  upgraded ${part.slug.padEnd(26)} meshes ${String(res.beforeMeshes).padStart(3)} -> ${String(res.afterMeshes).padStart(3)} | tris ${String(res.beforeTris).padStart(5)} -> ${String(res.afterTris).padStart(5)} | eave=${res.eave?.action}`);
    return res;
  });
  return { ok: true, upgraded: results.length, results };
}

async function cmdExport(args) {
  const { parts, flags } = selectTargets(args);
  const scriptPath = join(PY_DIR, 'export_part.py');
  mkdirSync(STAGING_ROOT, { recursive: true });

  let manifest = { schemaVersion: 1, updatedAt: '', blenderVersion: detectBlender().version, parts: {} };
  if (existsSync(STAGING_MANIFEST_PATH)) {
    try { manifest = JSON.parse(readFileSync(STAGING_MANIFEST_PATH, 'utf8')); manifest.parts ??= {}; } catch { /* fresh */ }
  }

  console.log(`Exporting ${parts.length} Blender exits (tiers=${flags.tiers}, jobs=${flags.jobs})...`);
  let totalErrors = 0;
  let totalWarnings = 0;

  const results = await runPool(parts, flags.jobs, async part => {
    const cliArgs = ['--blend', part.blendPath, '--out-root', STAGING_ROOT, '--tiers', flags.tiers];
    if (flags.render) {
      cliArgs.push('--render', '--render-dir', join(STAGING_ROOT, 'renders', part.slug));
    }
    const res = await runBlenderPythonAsync(scriptPath, cliArgs);
    const validation = {};
    for (const [tier, info] of Object.entries(res.tiers || {})) {
      const v = await validateGlb(info.glb);
      validation[tier] = v;
      totalErrors += v.errors;
      totalWarnings += v.warnings;
      writeFileSync(info.glb.replace(/\.glb$/i, '.validation.json'), JSON.stringify(v, null, 2) + '\n');
    }
    const h = res.tiers?.high;
    const b = res.tiers?.balanced;
    const l = res.tiers?.low;
    const ratio = (h && l && h.triangles > 0) ? `${((l.triangles / h.triangles) * 100).toFixed(1)}%` : '-';
    const errSum = Object.values(validation).reduce((s, v) => s + v.errors + v.warnings, 0);
    console.log(`  exported ${part.slug.padEnd(26)} H=${String(h?.triangles ?? '-').padStart(5)}t (${String(h?.meshes ?? '-').padStart(2)}m) B=${String(b?.triangles ?? '-').padStart(5)}t L=${String(l?.triangles ?? '-').padStart(4)}t (${ratio.padStart(5)}) val=${errSum === 0 ? 'OK' : errSum + ' issues'}`);
    manifest.parts[part.slug] = { ...res, validation };
    return { ...res, validation };
  });

  manifest.updatedAt = new Date().toISOString();
  writeFileSync(STAGING_MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');
  if (totalErrors > 0 || totalWarnings > 0) {
    throw new Error(`gltf-validator reported ${totalErrors} errors, ${totalWarnings} warnings across exported exits.`);
  }
  return { ok: true, exported: results.length, totalErrors, totalWarnings };
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === 'status') {
    console.log(JSON.stringify(getStatus(), null, 2));
    return;
  }
  if (cmd === 'import-all') { await cmdImportAll(rest); return; }
  if (cmd === 'upgrade') { await cmdUpgrade(rest); return; }
  if (cmd === 'export') { await cmdExport(rest); return; }
  if (cmd === 'promote') {
    const { parts, flags } = selectTargets(rest);
    const res = promoteParts(rest.some(a => !a.startsWith('--')) ? parts.map(p => p.slug) : null, { dryRun: flags.dryRun });
    console.log(JSON.stringify({ ok: res.ok, count: res.count, manifestPath: res.manifestPath, nextStep: res.nextStep }, null, 2));
    return;
  }
  throw new Error(`Unknown command: ${cmd}`);
}

main().catch(err => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
