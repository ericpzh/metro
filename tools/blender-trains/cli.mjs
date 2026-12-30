#!/usr/bin/env node
/**
 * Direct agentic & developer CLI for the Blender 5.3 train modeling pipeline.
 *
 * Commands:
 *   status                                                      Show Blender 5.3 status, migrated .blend & staged counts
 *   import-all  [--overwrite] [--stock A] [--jobs 4]            Migrate promoted Unity train GLBs -> blender/trains/
 *   import-part <slug> [--overwrite]                            Migrate one train part GLB -> blender/trains/
 *   inspect     <slug-or-blend>                                 Headless JSON geometry/door/material/hardpoint audit
 *   export      (<slug> | --stock A | --all) [--tiers high,balanced,low] [--render] [--jobs 4]
 *   render      (<slug> | --stock A | --all) [--jobs 4]         Render studio Eevee views for staged gallery
 *   promote     [<slug>...] [--dry-run]                         Promote validated GLBs to Unity (preserving .meta GUIDs)
 *   exec        <slug-or-blend> (--script <py> | --expr <py>) [--save]
 */

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, renameSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join, relative, resolve } from 'node:path';
import {
  PY_DIR,
  REPO_ROOT,
  STAGING_MANIFEST_PATH,
  STAGING_ROOT,
  detectBlender,
  findTrainPart,
  getAllTrainParts,
  getStatus,
  runBlenderPythonAsync,
  runBlenderPythonSync,
  sha256File,
} from './catalog.mjs';
import { promoteParts } from './promote.mjs';

const require = createRequire(import.meta.url);
const validator = require(resolve(REPO_ROOT, 'tools/unity-assets/node_modules/gltf-validator'));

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
  if (flags.formations) {
    return all.filter(p => p.kind !== 'mark');
  }
  if (flags.cars) {
    return all.filter(p => p.kind === 'cab' || p.kind === 'mid');
  }
  const query = flags.part || pos[0];
  if (!query) return [];
  const p = findTrainPart(query);
  if (!p) throw new Error(`Unknown train part "${query}". Example slugs: train-a-cab-lead, train-a-mid, pantograph`);
  return [p];
}

function resolveBlendPath(arg) {
  if (!arg) throw new Error('Expected a train part slug (e.g. train-a-cab-lead) or path to a .blend file');
  if (existsSync(resolve(arg))) return resolve(arg);
  const part = findTrainPart(arg);
  if (part && existsSync(part.blendPath)) return part.blendPath;
  throw new Error(`Train .blend not found for "${arg}"`);
}

function loadStagingManifest() {
  if (existsSync(STAGING_MANIFEST_PATH)) {
    try { return JSON.parse(readFileSync(STAGING_MANIFEST_PATH, 'utf8')); } catch { /* ignore */ }
  }
  return { schemaVersion: 1, updatedAt: '', parts: {} };
}

function writeStagingGallery(manifest) {
  const dataJson = JSON.stringify(manifest).replace(/</g, '\\u003c');
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Blender Train Staging Gallery</title>
<style>
  :root { --bg:#0f1217; --card:#171c24; --border:#272f3d; --text:#e8edf5; --muted:#97a3b6; --ok:#3ad29f; --warn:#f5b942; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:system-ui,-apple-system,Segoe UI,sans-serif; background:var(--bg); color:var(--text); }
  header { position:sticky; top:0; z-index:10; background:rgba(15,18,23,0.95); border-bottom:1px solid var(--border); padding:12px 16px; display:flex; flex-wrap:wrap; gap:10px; align-items:center; }
  h1 { margin:0; font-size:16px; }
  button.chip { background:#1d2430; color:var(--muted); border:1px solid var(--border); border-radius:999px; padding:4px 10px; font-size:12px; cursor:pointer; }
  button.chip.active { background:#4da3ff; color:#08111f; border-color:#4da3ff; font-weight:600; }
  main { padding:16px; display:grid; grid-template-columns:repeat(auto-fill, minmax(340px, 1fr)); gap:14px; }
  .card { background:var(--card); border:1px solid var(--border); border-radius:8px; overflow:hidden; display:flex; flex-direction:column; }
  .imgs { display:grid; grid-template-columns:1fr 1fr; gap:2px; background:#090b0f; }
  .imgs img { width:100%; aspect-ratio:16/10; object-fit:cover; display:block; cursor:pointer; }
  .meta { padding:10px 12px; font-size:12px; display:flex; flex-direction:column; gap:6px; }
  .title { font-weight:600; font-size:14px; display:flex; justify-content:space-between; }
  .badge { font-size:11px; padding:2px 6px; border-radius:4px; background:#232b3a; color:#c4d0e0; }
  .badge.ok { background:#14362a; color:var(--ok); }
  .rows { display:flex; flex-wrap:wrap; gap:6px; color:var(--muted); }
  dialog { background:var(--card); border:1px solid var(--border); border-radius:8px; padding:8px; max-width:94vw; max-height:94vh; }
  dialog::backdrop { background:rgba(0,0,0,0.82); }
  dialog img { max-width:90vw; max-height:86vh; display:block; }
</style>
</head>
<body>
<header>
  <h1>Blender 5.3 Train Staging</h1>
  <div id="filters" style="display:flex;gap:6px;flex-wrap:wrap;"></div>
  <span id="summary" style="margin-left:auto;font-size:12px;color:var(--muted);"></span>
</header>
<main id="grid"></main>
<dialog id="dlg" onclick="this.close()"><img id="dlgImg" src="" alt="" /></dialog>
<script>
const MANIFEST = ${dataJson};
let activeStock = 'ALL';
const items = Object.values(MANIFEST.parts || {}).sort((a,b) => a.slug.localeCompare(b.slug));
const stocks = ['ALL', 'A', 'B', 'C', 'D', 'L', 'SHARED'];
function renderFilters() {
  const el = document.getElementById('filters');
  el.innerHTML = '';
  for (const s of stocks) {
    const b = document.createElement('button');
    b.className = 'chip' + (activeStock === s ? ' active' : '');
    b.textContent = s;
    b.onclick = () => { activeStock = s; renderFilters(); render(); };
    el.appendChild(b);
  }
}
function render() {
  const list = items.filter(it => activeStock === 'ALL' || (activeStock === 'SHARED' ? !it.stock : it.stock === activeStock));
  document.getElementById('summary').textContent = list.length + ' / ' + items.length + ' staged parts · updated ' + (MANIFEST.updatedAt || '');
  const grid = document.getElementById('grid');
  grid.innerHTML = '';
  for (const it of list) {
    const card = document.createElement('div');
    card.className = 'card';
    const renders = Object.entries(it.renders || {});
    const imgsHtml = renders.length
      ? '<div class="imgs">' + renders.map(([k, rel]) => '<img src="' + encodeURI(rel) + '?v=' + encodeURIComponent(MANIFEST.updatedAt) + '" title="' + k + '" onclick="openImg(this.src)" />').join('') + '</div>'
      : '';
    const vOk = Object.values(it.validation || {}).every(v => (v.errors||0) === 0 && (v.warnings||0) === 0);
    const tris = ['ultra','high','balanced','low'].filter(t => it.tiers?.[t]).map(t => t + ': ' + it.tiers[t].triangles + 't').join(' · ');
    card.innerHTML = imgsHtml + '<div class="meta">' +
      '<div class="title"><span>' + it.slug + '</span><span class="badge ' + (vOk ? 'ok' : '') + '">' + (vOk ? 'glTF OK' : 'CHECK') + '</span></div>' +
      '<div class="rows">' + tris + '</div>' +
      '<div class="rows">kind=' + it.kind + (it.tiers?.high?.doors ? ' · doors=' + it.tiers.high.doors : '') + ' · clips=' + (it.tiers?.high?.clips?.join(',') || 'none') + '</div>' +
    '</div>';
    grid.appendChild(card);
  }
}
window.openImg = (src) => { document.getElementById('dlgImg').src = src; document.getElementById('dlg').showModal(); };
renderFilters();
render();
</script>
</body>
</html>`;
  writeFileSync(join(STAGING_ROOT, 'index.html'), html);
}

async function validateGlb(glbPath, uri) {
  const bytes = new Uint8Array(readFileSync(glbPath));
  const report = await validator.validateBytes(bytes, { uri });
  writeFileSync(glbPath.replace(/\.glb$/i, '.validation.json'), JSON.stringify(report, null, 2) + '\n');
  return {
    errors: report.issues.numErrors,
    warnings: report.issues.numWarnings,
    infos: report.issues.numInfos,
    hints: report.issues.numHints,
  };
}

async function applyHighPreset(part, info) {
  const { simplifyHigh } = await import('./high.mjs');
  const source = readFileSync(info.glb);
  const candidate = info.glb + '.' + process.pid + '.tmp';
  try {
    for (const scale of [1, .8, .6]) {
      const result = await simplifyHigh(source, part.stock, scale);
      const changed = [...new Set(Object.keys(result.parts).map(n => n.split('.')[0]))];
      if (!changed.length) break;
      writeFileSync(candidate, result.bytes);
      const check = await runBlenderPythonAsync(join(PY_DIR, 'high_check.py'), [
        info.glb, candidate, part.kind, part.stock, part.lamp || 'none', changed.join('|'),
      ]);
      if (check.triangles !== result.after) throw Error(part.slug + ': incorrect High triangle count');
      const worst = Math.max(...Object.values(check.views));
      console.error('  ' + part.slug + ' High scale=' + scale + ' worst=' + worst.toFixed(4) + '%');
      if (!(worst <= 1)) continue;
      renameSync(candidate, info.glb);
      info.triangles = result.after;
      info.bytes = result.bytes.length;
      info.highPreset = { targetPercent: 1, originalTriangles: result.before, originalBytes: source.length,
        scale, views: check.views };
      return;
    }
    console.warn(part.slug + ': keeping lossless High, no reduction qualified');
  } finally {
    rmSync(candidate, { force: true });
  }
}

async function main() {
  const [cmd = 'status', ...rest] = process.argv.slice(2);
  const { pos, flags } = parseFlags(rest);
  const jobs = Math.max(1, Number(flags.jobs || 4) || 4);

  switch (cmd) {
    case 'status': {
      console.log(JSON.stringify(getStatus(), null, 2));
      return;
    }

    case 'import-part':
    case 'import-all': {
      const targets = cmd === 'import-all'
        ? selectParts([], { all: !flags.stock, stock: flags.stock })
        : selectParts(pos, flags);
      if (targets.length === 0) {
        throw new Error('Usage: import-all [--stock A] [--overwrite] [--jobs 4]  OR  import-part <slug> [--overwrite]');
      }
      const overwrite = Boolean(flags.overwrite);
      const todo = targets.filter(p => overwrite || !existsSync(p.blendPath));
      const skipped = targets.length - todo.length;
      const results = await runPool(todo, jobs, async part => {
        if (!existsSync(part.unityGlbPath)) {
          return { ok: false, slug: part.slug, error: `Missing source GLB: ${part.unityGlbPath}` };
        }
        const pyArgs = [
          '--glb', part.unityGlbPath,
          '--out', part.blendPath,
          '--id', part.id,
          '--slug', part.slug,
          '--kind', part.kind,
        ];
        if (part.stock) pyArgs.push('--stock', part.stock);
        if (part.lamp) pyArgs.push('--lamp', part.lamp);
        const res = await runBlenderPythonAsync(join(PY_DIR, 'import_parts.py'), pyArgs);
        console.error(`  imported ${part.slug.padEnd(22)} ${String(res.triangles).padStart(7)}t  doors=${res.doors}  mats=${res.materials.length}`);
        return res;
      });
      const failed = results.filter(r => !r.ok);
      console.log(JSON.stringify({
        ok: failed.length === 0,
        imported: results.length - failed.length,
        skipped,
        failed: failed.length,
        results,
      }, null, 2));
      if (failed.length > 0) process.exitCode = 1;
      return;
    }

    case 'inspect': {
      const blendPath = resolveBlendPath(flags.blend || pos[0]);
      const res = runBlenderPythonSync(join(PY_DIR, 'inspect_blend.py'), ['--blend', blendPath]);
      console.log(JSON.stringify(res, null, 2));
      if (!res.ok) process.exitCode = 1;
      return;
    }

    case 'export':
    case 'render': {
      const targets = selectParts(pos, flags);
      if (targets.length === 0) {
        throw new Error('Usage: export (<slug> | --stock A | --formations | --all) [--tiers high,balanced,low] [--render] [--jobs 4]');
      }
      const tiers = flags.tiers ? String(flags.tiers) : 'high,balanced,low';
      const doRender = cmd === 'render' || Boolean(flags.render);
      mkdirSync(STAGING_ROOT, { recursive: true });

      const results = await runPool(targets, jobs, async part => {
        if (!existsSync(part.blendPath)) {
          throw new Error(`Missing .blend for ${part.slug}: ${part.blendPath}. Run import-all first.`);
        }
        const pyArgs = ['--blend', part.blendPath, '--out-root', STAGING_ROOT, '--tiers', tiers];
        if (doRender) pyArgs.push('--render');
        if (flags['render-width']) pyArgs.push('--render-width', flags['render-width']);
        if (flags['render-height']) pyArgs.push('--render-height', flags['render-height']);
        const res = await runBlenderPythonAsync(join(PY_DIR, 'export_part.py'), pyArgs);
        if (res.tiers.high && ['cab', 'mid'].includes(part.kind)) {
          // Preserve the losslessly packed Blender export as the Ultra tier before applying High optimization.
          const ultraDir = join(STAGING_ROOT, 'ultra');
          mkdirSync(ultraDir, { recursive: true });
          const ultraGlb = join(ultraDir, part.file);
          copyFileSync(res.tiers.high.glb, ultraGlb);
          res.tiers.ultra = { ...res.tiers.high, glb: ultraGlb };
          if (!flags['lossless-high']) {
            await applyHighPreset(part, res.tiers.high);
          }
        }

        const validation = {};
        for (const [tier, info] of Object.entries(res.tiers)) {
          const v = await validateGlb(info.glb, part.file);
          info.sha256 = sha256File(info.glb);
          validation[tier] = v;
        }
        const relRenders = {};
        for (const [k, absPath] of Object.entries(res.renders || {})) {
          relRenders[k] = relative(STAGING_ROOT, absPath).replace(/\\/g, '/');
        }
        const errs = Object.values(validation).reduce((s, v) => s + v.errors, 0);
        const warns = Object.values(validation).reduce((s, v) => s + v.warnings, 0);
        console.error(
          `  exported ${part.slug.padEnd(22)} ` +
          `${res.tiers.ultra ? `U=${res.tiers.ultra.triangles}t ` : ''}` +
          `H=${res.tiers.high?.triangles ?? '-'}t B=${res.tiers.balanced?.triangles ?? '-'}t L=${res.tiers.low?.triangles ?? '-'}t ` +
          `gltf=${errs}e/${warns}w`
        );
        return {
          ...res,
          renders: relRenders,
          validation,
          ok: errs === 0 && warns === 0,
        };
      });

      const manifest = loadStagingManifest();
      for (const r of results) {
        const prev = manifest.parts[r.slug] || {};
        manifest.parts[r.slug] = {
          slug: r.slug,
          id: r.id,
          file: r.file,
          kind: r.kind,
          stock: r.stock,
          lamp: r.lamp,
          tiers: { ...(prev.tiers || {}), ...r.tiers },
          validation: { ...(prev.validation || {}), ...r.validation },
          renders: Object.keys(r.renders).length ? r.renders : (prev.renders || {}),
          updatedAt: new Date().toISOString(),
        };
      }
      manifest.updatedAt = new Date().toISOString();
      writeFileSync(STAGING_MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');
      writeStagingGallery(manifest);

      const failed = results.filter(r => !r.ok);
      console.log(JSON.stringify({
        ok: failed.length === 0,
        count: results.length,
        failed: failed.length,
        stagingRoot: STAGING_ROOT,
        gallery: join(STAGING_ROOT, 'index.html'),
        results: results.map(r => ({
          slug: r.slug,
          ok: r.ok,
          validation: r.validation,
          tiers: Object.fromEntries(Object.entries(r.tiers).map(([t, i]) => [t, { triangles: i.triangles, bytes: i.bytes, doors: i.doors, clips: i.clips }])),
        })),
      }, null, 2));
      if (failed.length > 0) process.exitCode = 1;
      return;
    }

    case 'optimize': {
      const targets = selectParts(pos, flags);
      if (targets.length === 0) {
        throw new Error('Usage: optimize (<slug> | --stock A | --cars | --formations) [--ratio-scale 1.0] [--dry-run] [--jobs 4]');
      }
      const dryRun = Boolean(flags['dry-run']);
      const losslessOnly = Boolean(flags['lossless-only'] || flags.lossless);
      const ratioScale = flags['ratio-scale'] ? String(flags['ratio-scale']) : '1.0';
      const results = await runPool(targets, jobs, async part => {
        if (!existsSync(part.blendPath)) {
          throw new Error(`Missing .blend for ${part.slug}: ${part.blendPath}`);
        }
        const pyArgs = ['--blend', part.blendPath, '--ratio-scale', ratioScale];
        if (losslessOnly) pyArgs.push('--lossless-only');
        if (dryRun) pyArgs.push('--dry-run');
        else pyArgs.push('--save');
        const res = await runBlenderPythonAsync(join(PY_DIR, 'optimize_train_meshes.py'), pyArgs);
        console.error(
          `  optimized ${part.slug.padEnd(22)} ` +
          `${String(res.before_tris).padStart(7)} -> ${String(res.after_tris).padStart(7)}t ` +
          `(-${res.removed_tris}t, -${res.reduction_pct.toFixed(1)}%)  (${res.elapsed_s}s)`
        );
        return res;
      });
      const before = results.reduce((s, r) => s + r.before_tris, 0);
      const after = results.reduce((s, r) => s + r.after_tris, 0);
      console.log(JSON.stringify({
        ok: true,
        dryRun,
        count: results.length,
        beforeTriangles: before,
        afterTriangles: after,
        removedTriangles: before - after,
        reductionPct: before > 0 ? Number((((before - after) / before) * 100).toFixed(2)) : 0,
        parts: results.map(r => ({
          slug: r.slug,
          before: r.before_tris,
          after: r.after_tris,
          removed: r.removed_tris,
          reductionPct: r.reduction_pct,
        })),
      }, null, 2));
      return;
    }

    case 'cull-hidden': {
      const targets = selectParts(pos, flags);
      if (targets.length === 0) {
        throw new Error('Usage: cull-hidden (<slug> | --stock A | --cars | --formations) [--dry-run] [--jobs 4]');
      }
      const dryRun = Boolean(flags['dry-run']);
      const results = await runPool(targets, jobs, async part => {
        if (!existsSync(part.blendPath)) {
          throw new Error(`Missing .blend for ${part.slug}: ${part.blendPath}`);
        }
        const pyArgs = ['--blend', part.blendPath];
        if (dryRun) pyArgs.push('--dry-run');
        else pyArgs.push('--save');
        const res = await runBlenderPythonAsync(join(PY_DIR, 'cull_hidden_faces.py'), pyArgs);
        console.error(
          `  culled ${part.slug.padEnd(22)} ` +
          `${String(res.before_tris).padStart(7)} -> ${String(res.after_tris).padStart(7)}t ` +
          `(-${res.removed_tris}t, -${res.reduction_pct.toFixed(1)}%)  (${res.elapsed_s}s)`
        );
        return res;
      });
      const before = results.reduce((s, r) => s + r.before_tris, 0);
      const after = results.reduce((s, r) => s + r.after_tris, 0);
      console.log(JSON.stringify({
        ok: true,
        dryRun,
        count: results.length,
        beforeTriangles: before,
        afterTriangles: after,
        removedTriangles: before - after,
        reductionPct: before > 0 ? Number((((before - after) / before) * 100).toFixed(2)) : 0,
        parts: results.map(r => ({
          slug: r.slug,
          before: r.before_tris,
          after: r.after_tris,
          removed: r.removed_tris,
          reductionPct: r.reduction_pct,
        })),
      }, null, 2));
      return;
    }

    case 'promote': {
      const slugs = pos.length > 0 ? pos : (flags.stock ? selectParts([], flags).map(p => p.slug) : null);
      const res = promoteParts(slugs, { dryRun: Boolean(flags['dry-run']) });
      console.log(JSON.stringify(res, null, 2));
      return;
    }

    case 'exec': {
      const blendPath = resolveBlendPath(pos[0]);
      const info = detectBlender();
      if (!info.available) throw new Error(info.error);
      const bArgs = ['--background', '--factory-startup', blendPath];
      if (flags.script) {
        bArgs.push('--python', resolve(flags.script));
      } else if (flags.expr) {
        const expr = flags.save
          ? `${flags.expr}\nimport bpy; bpy.ops.wm.save_as_mainfile(filepath=bpy.data.filepath, compress=True)`
          : flags.expr;
        bArgs.push('--python-expr', expr);
      } else {
        throw new Error('Usage: exec <slug-or-blend> (--script <py> | --expr "<py>") [--save]');
      }
      const out = execFileSync(info.executable, bArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
      process.stdout.write(out);
      return;
    }

    default:
      throw new Error(`Unknown command "${cmd}". Expected: status, import-all, import-part, inspect, export, render, promote, exec`);
  }
}

main().catch(err => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
