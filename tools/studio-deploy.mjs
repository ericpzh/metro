#!/usr/bin/env node
/**
 * Build & Cloudflare R2 asset sync helper for https://stationdesigner.com/studio/
 *
 * Usage:
 *   node tools/studio-deploy.mjs --build
 *   node tools/studio-deploy.mjs --create-bucket [--bucket stationdesigner-studio-assets]
 *   node tools/studio-deploy.mjs --sync-r2 [--dry-run] [--force] [--bucket <name>] [--concurrency 4]
 */
import { createHash } from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  PROMOTED_MANIFEST_PATH,
  STAGING_ROOT,
  STOCK_SPECS,
  UNITY_MODELS_DIR,
  UNITY_TIERS_EXPORT_DIR,
  getAllTrainParts,
} from './blender-trains/catalog.mjs';

const execFileAsync = promisify(execFile);
const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO_ROOT = resolve(HERE, '..');
const MODEL_DIR = resolve(REPO_ROOT, 'model');
const MODEL_DIST = resolve(MODEL_DIR, 'dist');
const STUDIO_DIST = resolve(MODEL_DIR, 'dist-studio');
const R2_VERSIONS_PATH = resolve(MODEL_DIR, 'worker', 'r2-versions.json');
const ANIME_PUBLIC = resolve(MODEL_DIR, 'public', 'anime-people');
const VEHICLE_MODELS_PUBLIC = resolve(MODEL_DIR, 'public', 'vehicle-models');
const SYNC_CACHE_PATH = resolve(REPO_ROOT, '.preview', 'studio-r2-sync-cache.json');
const DEFAULT_BUCKET = 'stationdesigner-studio-assets';

const MIME = {
  '.bin': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

function parseArgs(argv) {
  const args = {
    build: false,
    syncR2: false,
    createBucket: false,
    dryRun: false,
    force: false,
    skipVite: false,
    bucket: DEFAULT_BUCKET,
    concurrency: 4,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--build') args.build = true;
    else if (a === '--sync-r2') args.syncR2 = true;
    else if (a === '--create-bucket') args.createBucket = true;
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--force') args.force = true;
    else if (a === '--skip-vite') args.skipVite = true;
    else if (a === '--bucket' && argv[i + 1]) args.bucket = argv[++i];
    else if (a === '--concurrency' && argv[i + 1]) args.concurrency = Math.max(1, Number(argv[++i]) || 4);
  }
  return args;
}

function walkFiles(root) {
  const out = [];
  if (!existsSync(root)) return out;
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) out.push(full);
    }
  }
  out.sort();
  return out;
}

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

export function versionForSha256(sha256) {
  return sha256 ? String(sha256).slice(0, 12) : '';
}

export function loadR2Versions() {
  if (!existsSync(R2_VERSIONS_PATH)) return {};
  try {
    const parsed = JSON.parse(readFileSync(R2_VERSIONS_PATH, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeR2Versions(versions) {
  const sorted = {};
  for (const key of Object.keys(versions).sort()) {
    sorted[key] = versions[key];
  }
  mkdirSync(dirname(R2_VERSIONS_PATH), { recursive: true });
  writeFileSync(R2_VERSIONS_PATH, JSON.stringify(sorted, null, 2) + '\n', 'utf8');
}

export function buildStaticTrainCatalog(r2Versions = loadR2Versions()) {
  let promotedParts = {};
  if (existsSync(PROMOTED_MANIFEST_PATH)) {
    try {
      promotedParts = JSON.parse(readFileSync(PROMOTED_MANIFEST_PATH, 'utf8'))?.parts || {};
    } catch {
      promotedParts = {};
    }
  }
  const parts = getAllTrainParts().map(p => {
    const renders = {
      'three-quarter': `${p.slug}/three-quarter.png`,
      side: `${p.slug}/side.png`,
    };
    const renderVersions = {};
    for (const [view, rel] of Object.entries(renders)) {
      const v = r2Versions[`train-previews/${rel}`];
      if (v) renderVersions[view] = v;
    }
    const glbVersion = r2Versions[`train-unity-models/${p.file}`];
    const ultraPath = resolve(UNITY_TIERS_EXPORT_DIR, 'ultra', p.file);
    const balancedPath = resolve(UNITY_TIERS_EXPORT_DIR, 'balanced', p.file);
    const lowPath = resolve(UNITY_TIERS_EXPORT_DIR, 'low', p.file);
    const stagedUltraPath = resolve(STAGING_ROOT, 'ultra', p.file);
    const stagedBalancedPath = resolve(STAGING_ROOT, 'balanced', p.file);
    const stagedLowPath = resolve(STAGING_ROOT, 'low', p.file);
    const tierVersions = {};
    for (const tier of ['ultra', 'balanced', 'low']) {
      const v = r2Versions[`train-unity-tiers/${tier}/${p.file}`];
      if (v) tierVersions[tier] = v;
    }
    // Cloudflare Workers Builds runs on a fresh checkout where gitignored
    // unity/Build/model-tiers and .preview/blender-trains do not exist; derive
    // hosted tier availability from tracked model/worker/r2-versions.json too.
    const hasUnityUltra = Boolean(tierVersions.ultra) || existsSync(ultraPath) || existsSync(stagedUltraPath);
    const hasUnityBalanced = Boolean(tierVersions.balanced) || existsSync(balancedPath) || existsSync(stagedBalancedPath);
    const hasUnityLow = Boolean(tierVersions.low) || existsSync(lowPath) || existsSync(stagedLowPath);
    return {
      slug: p.slug,
      id: p.id,
      stock: p.stock,
      kind: p.kind,
      lamp: p.lamp,
      file: p.file,
      folder: p.folder,
      blendRel: p.blendRel,
      hasUnityGlb: existsSync(p.unityGlbPath),
      hasUnityUltra,
      hasUnityBalanced,
      hasUnityLow,
      ...(glbVersion ? { version: glbVersion } : {}),
      ...(Object.keys(tierVersions).length ? { tierVersions } : {}),
      renders,
      ...(Object.keys(renderVersions).length ? { renderVersions } : {}),
    };
  });
  return {
    hosted: true,
    stocks: STOCK_SPECS,
    parts,
    promoted: { parts: promotedParts },
  };
}

export function collectR2AssetEntries() {
  const entries = [];

  for (const full of walkFiles(ANIME_PUBLIC)) {
    const rel = relative(ANIME_PUBLIC, full).split('\\').join('/');
    entries.push({
      key: `anime-people/${rel}`,
      filePath: full,
      size: statSync(full).size,
      contentType: MIME[extname(full).toLowerCase()] || 'application/octet-stream',
    });
  }

  for (const full of walkFiles(VEHICLE_MODELS_PUBLIC)) {
    const rel = relative(VEHICLE_MODELS_PUBLIC, full).split('\\').join('/');
    entries.push({
      key: `vehicle-models/${rel}`,
      filePath: full,
      size: statSync(full).size,
      contentType: MIME[extname(full).toLowerCase()] || 'application/octet-stream',
    });
  }

  const rendersRoot = resolve(STAGING_ROOT, 'renders');
  for (const part of getAllTrainParts()) {
    const full = resolve(UNITY_MODELS_DIR, part.file);
    if (existsSync(full)) {
      entries.push({
        key: `train-unity-models/${part.file}`,
        filePath: full,
        size: statSync(full).size,
        contentType: 'model/gltf-binary',
      });
    }
    for (const tier of ['ultra', 'balanced', 'low']) {
      const unityTier = resolve(UNITY_TIERS_EXPORT_DIR, tier, part.file);
      const stagedTier = resolve(STAGING_ROOT, tier, part.file);
      const tierFile = existsSync(unityTier) ? unityTier : (existsSync(stagedTier) ? stagedTier : null);
      if (tierFile) {
        entries.push({
          key: `train-unity-tiers/${tier}/${part.file}`,
          filePath: tierFile,
          size: statSync(tierFile).size,
          contentType: 'model/gltf-binary',
        });
      }
    }
    for (const view of ['three-quarter.png', 'side.png']) {
      const renderFile = resolve(rendersRoot, part.slug, view);
      if (!existsSync(renderFile)) continue;
      entries.push({
        key: `train-previews/${part.slug}/${view}`,
        filePath: renderFile,
        size: statSync(renderFile).size,
        contentType: 'image/png',
      });
    }
  }

  entries.sort((a, b) => a.key.localeCompare(b.key));
  return entries;
}

function runViteBuildModel() {
  const viteCli = resolve(MODEL_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  execFileSync(process.execPath, [viteCli, 'build'], {
    cwd: MODEL_DIR,
    stdio: 'inherit',
    env: { ...process.env, VITE_STUDIO_HOSTED: '1' },
  });
}

function wranglerCli() {
  return resolve(REPO_ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
}

function buildStudioDist(skipVite) {
  if (!skipVite) runViteBuildModel();
  if (!existsSync(MODEL_DIST)) {
    throw new Error(`Missing ${MODEL_DIST}. Run npm run build:model first.`);
  }

  rmSync(STUDIO_DIST, { recursive: true, force: true });
  mkdirSync(STUDIO_DIST, { recursive: true });

  // Copy everything in model/dist EXCEPT anime-people/ and vehicle-models/ (which are served from R2)
  for (const entry of readdirSync(MODEL_DIST, { withFileTypes: true })) {
    if (entry.name === 'anime-people' || entry.name === 'vehicle-models') continue;
    cpSync(join(MODEL_DIST, entry.name), join(STUDIO_DIST, entry.name), { recursive: true });
  }

  const r2Versions = loadR2Versions();

  // Write static R2 version map for hosted clients (anime-people)
  writeFileSync(
    join(STUDIO_DIST, 'r2-versions.json'),
    JSON.stringify(r2Versions, null, 2) + '\n',
    'utf8',
  );

  // Write static train catalog for hosted read-only mode
  const trainCatalog = buildStaticTrainCatalog(r2Versions);
  writeFileSync(
    join(STUDIO_DIST, 'train-catalog.json'),
    JSON.stringify(trainCatalog, null, 2) + '\n',
    'utf8',
  );

  const workerFiles = walkFiles(STUDIO_DIST);
  const workerBytes = workerFiles.reduce((s, f) => s + statSync(f).size, 0);
  const r2Entries = collectR2AssetEntries();
  const r2Bytes = r2Entries.reduce((s, e) => s + e.size, 0);

  console.log(
    `Studio build ready: ${STUDIO_DIST}\n`
    + `  Worker Static Assets: ${workerFiles.length} files (${(workerBytes / 1024 / 1024).toFixed(2)} MB)\n`
    + `  R2 Studio Assets:     ${r2Entries.length} files (${(r2Bytes / 1024 / 1024).toFixed(1)} MB) `
    + `[${trainCatalog.parts.filter(p => p.hasUnityGlb).length}/${trainCatalog.parts.length} train GLBs]`,
  );
}

function createR2Bucket(bucket) {
  execFileSync(process.execPath, [wranglerCli(), 'r2', 'bucket', 'create', bucket], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
}

async function syncR2Assets({ bucket, dryRun, force, concurrency }) {
  const entries = collectR2AssetEntries();
  let cache = {};
  if (existsSync(SYNC_CACHE_PATH)) {
    try {
      cache = JSON.parse(readFileSync(SYNC_CACHE_PATH, 'utf8'));
    } catch {
      cache = {};
    }
  }
  const bucketCache = cache[bucket] || (cache[bucket] = {});
  const r2Versions = loadR2Versions();

  const toUpload = [];
  for (const entry of entries) {
    const hash = sha256File(entry.filePath);
    const prev = bucketCache[entry.key];
    if (!force && prev && prev.sha256 === hash && prev.size === entry.size) continue;
    toUpload.push({ ...entry, sha256: hash });
  }

  const totalBytes = toUpload.reduce((s, e) => s + e.size, 0);
  console.log(
    `R2 sync -> bucket "${bucket}": ${toUpload.length} / ${entries.length} files to upload `
    + `(${(totalBytes / 1024 / 1024).toFixed(1)} MB)` + (dryRun ? ' [DRY RUN]' : ''),
  );
  if (dryRun || toUpload.length === 0) return;

  const cli = wranglerCli();
  let nextIndex = 0;
  let completed = 0;
  let versionUpdates = 0;

  async function uploadWithRetry(item, maxAttempts = 4) {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await execFileAsync(
          process.execPath,
          [
            cli,
            'r2',
            'object',
            'put',
            `${bucket}/${item.key}`,
            '--file',
            item.filePath,
            '--content-type',
            item.contentType,
            '--remote',
          ],
          { cwd: REPO_ROOT, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
        );
        return;
      } catch (err) {
        if (attempt === maxAttempts) throw err;
        await new Promise(r => setTimeout(r, 800 * attempt));
      }
    }
  }

  function persistState() {
    mkdirSync(dirname(SYNC_CACHE_PATH), { recursive: true });
    writeFileSync(SYNC_CACHE_PATH, JSON.stringify(cache, null, 2) + '\n', 'utf8');
    if (versionUpdates > 0) writeR2Versions(r2Versions);
  }

  async function worker() {
    while (true) {
      const idx = nextIndex++;
      if (idx >= toUpload.length) return;
      const item = toUpload[idx];
      await uploadWithRetry(item);
      bucketCache[item.key] = { sha256: item.sha256, size: item.size };
      const nextVersion = versionForSha256(item.sha256);
      if (r2Versions[item.key] !== nextVersion) {
        r2Versions[item.key] = nextVersion;
        versionUpdates++;
      }
      completed++;
      if (completed % 25 === 0 || completed === toUpload.length) {
        persistState();
        console.log(`  Uploaded ${completed}/${toUpload.length} (${item.key})`);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, toUpload.length) }, () => worker()));
  persistState();
  console.log(
    `R2 sync complete: ${completed} objects uploaded to "${bucket}" `
    + `(${versionUpdates} version(s) updated in model/worker/r2-versions.json).`,
  );
  if (versionUpdates > 0) {
    console.log('Run `npm run deploy:studio` to publish the updated versions.');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.build && !args.syncR2 && !args.createBucket) {
    console.error('Usage: node tools/studio-deploy.mjs [--build] [--create-bucket] [--sync-r2] [--dry-run]');
    process.exit(1);
  }
  if (args.build) buildStudioDist(args.skipVite);
  if (args.createBucket) createR2Bucket(args.bucket);
  if (args.syncR2) await syncR2Assets(args);
}
