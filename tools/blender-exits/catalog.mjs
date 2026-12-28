import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
export const REPO_ROOT = resolve(HERE, '..', '..');
export const PY_DIR = resolve(HERE, 'py');
export const BLENDER_EXITS_ROOT = resolve(REPO_ROOT, 'blender', 'exits');
export const STAGING_ROOT = resolve(REPO_ROOT, '.preview', 'blender-exits');
export const STAGING_MANIFEST_PATH = resolve(STAGING_ROOT, 'manifest.json');
export const UNITY_MODELS_DIR = resolve(REPO_ROOT, 'unity', 'Assets', 'StationDesigner', 'Generated', 'Models');
export const UNITY_TIERS_EXPORT_DIR = resolve(REPO_ROOT, 'unity', 'Build', 'model-tiers');
export const PROMOTED_MANIFEST_PATH = resolve(REPO_ROOT, 'unity', 'asset-recipes', 'blender-exits-promoted.json');
export const WEB_EXITS_ROOT = resolve(REPO_ROOT, 'game', 'public', 'exits');

const JSON_MARKER = 'METRO_BLENDER_JSON:';

const DEDICATED_CITIES = [
  { city: 'guangzhou', cap: 'Guangzhou', flatRoof: false },
  { city: 'shenzhen', cap: 'Shenzhen', flatRoof: false },
  { city: 'shanghai', cap: 'Shanghai', flatRoof: false },
  { city: 'beijing', cap: 'Beijing', flatRoof: true },
  { city: 'chengdu', cap: 'Chengdu', flatRoof: false },
  { city: 'chongqing', cap: 'Chongqing', flatRoof: false },
  { city: 'wuhan', cap: 'Wuhan', flatRoof: true },
  { city: 'nanjing', cap: 'Nanjing', flatRoof: false },
];

const REFERENCE_CITIES = [
  { city: 'tianjin', cap: 'Tianjin', flatRoof: true, glassRoof: false },
  { city: 'hangzhou', cap: 'Hangzhou', flatRoof: true, glassRoof: true },
  { city: 'xian', cap: 'Xian', flatRoof: true, glassRoof: false },
  { city: 'zhengzhou', cap: 'Zhengzhou', flatRoof: true, glassRoof: false },
];

/** All 30 Blender-managed exit head-house & city canopy models. */
export function getAllExitParts() {
  const parts = [
    { slug: 'exit', id: 'Exit', city: 'guangzhou', bays: 2, covered: true, padFree: true, flatRoof: false, glassRoof: false, kind: 'standard', folder: 'standard' },
    { slug: 'exit-covered-1', id: 'ExitCovered1', city: 'guangzhou', bays: 1, covered: true, padFree: true, flatRoof: false, glassRoof: false, kind: 'standard', folder: 'standard' },
    { slug: 'exit-covered-3', id: 'ExitCovered3', city: 'guangzhou', bays: 3, covered: true, padFree: true, flatRoof: false, glassRoof: false, kind: 'standard', folder: 'standard' },
    { slug: 'exit-uncovered-1', id: 'ExitUncovered1', city: 'guangzhou', bays: 1, covered: false, padFree: true, flatRoof: false, glassRoof: false, kind: 'uncovered', folder: 'standard' },
    { slug: 'exit-uncovered-2', id: 'ExitUncovered2', city: 'guangzhou', bays: 2, covered: false, padFree: true, flatRoof: false, glassRoof: false, kind: 'uncovered', folder: 'standard' },
    { slug: 'exit-uncovered-3', id: 'ExitUncovered3', city: 'guangzhou', bays: 3, covered: false, padFree: true, flatRoof: false, glassRoof: false, kind: 'uncovered', folder: 'standard' },
  ];

  for (const c of DEDICATED_CITIES) {
    parts.push({
      slug: `city-exit-${c.city}`,
      id: `CityExit${c.cap}`,
      city: c.city,
      bays: 2,
      covered: true,
      padFree: false,
      flatRoof: c.flatRoof,
      glassRoof: false,
      kind: 'city',
      folder: 'cities',
    });
  }

  for (const c of REFERENCE_CITIES) {
    for (const bays of [1, 2, 3, 4]) {
      parts.push({
        slug: `city-exit-${c.city}-${bays}`,
        id: `CityExit${c.cap}${bays}`,
        city: c.city,
        bays,
        covered: true,
        padFree: false,
        flatRoof: c.flatRoof,
        glassRoof: c.glassRoof,
        kind: 'reference',
        folder: 'reference',
      });
    }
  }

  return parts.map(p => ({
    ...p,
    file: `${p.slug}.glb`,
    blendRel: `${p.folder}/${p.slug}.blend`,
    blendPath: resolve(BLENDER_EXITS_ROOT, `${p.folder}/${p.slug}.blend`),
    unityGlbPath: resolve(UNITY_MODELS_DIR, `${p.slug}.glb`),
  }));
}

export function findExitPart(query) {
  const q = String(query || '').trim().toLowerCase().replace(/\.blend$|\.glb$/i, '');
  return getAllExitParts().find(p => p.slug === q || p.id.toLowerCase() === q) || null;
}

let cachedBlender = null;

export function detectBlender(forceRefresh = false) {
  if (cachedBlender && !forceRefresh) return cachedBlender;

  const candidates = [];
  if (process.env.METRO_BLENDER_EXE) candidates.push(process.env.METRO_BLENDER_EXE);
  if (process.platform === 'win32') {
    const base = 'C:\\Program Files\\Blender Foundation';
    if (existsSync(base)) {
      const dirs = readdirSync(base)
        .filter(name => /^Blender\s+\d/i.test(name))
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      for (const d of dirs) {
        const exe = join(base, d, 'blender.exe');
        if (existsSync(exe)) candidates.push(exe);
      }
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Blender.app/Contents/MacOS/Blender');
  }
  candidates.push('blender');

  for (const exe of candidates) {
    try {
      const out = execFileSync(exe, ['--version'], {
        encoding: 'utf8',
        timeout: 10000,
        windowsHide: true,
      });
      const match = /Blender\s+([^\r\n]+)/i.exec(out);
      cachedBlender = {
        available: true,
        executable: exe,
        version: match ? match[1].trim() : out.trim().split(/\r?\n/)[0],
      };
      return cachedBlender;
    } catch { /* next */ }
  }

  cachedBlender = {
    available: false,
    executable: null,
    version: null,
    error: 'Blender executable not found. Install Blender 5.3+ or set METRO_BLENDER_EXE.',
  };
  return cachedBlender;
}

export function runBlenderPythonAsync(scriptPath, scriptArgs = [], options = {}) {
  const info = detectBlender();
  if (!info.available) return Promise.reject(new Error(info.error));

  const args = ['--background', '--factory-startup'];
  if (options.blendFile) args.push(resolve(options.blendFile));
  args.push('--python', resolve(scriptPath));
  if (scriptArgs.length > 0) args.push('--', ...scriptArgs.map(String));

  return new Promise((ok, bad) => {
    const child = spawn(info.executable, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });
    child.on('error', bad);
    child.on('close', code => {
      const lines = stdout.split(/\r?\n/);
      for (let i = lines.length - 1; i >= 0; i--) {
        const idx = lines[i].indexOf(JSON_MARKER);
        if (idx !== -1) {
          try {
            ok(JSON.parse(lines[i].slice(idx + JSON_MARKER.length)));
            return;
          } catch (err) {
            bad(err);
            return;
          }
        }
      }
      bad(new Error(`Blender exited with code ${code}.\n${(stderr || stdout).slice(-2500)}`));
    });
  });
}

export function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

export function getStatus() {
  const blender = detectBlender();
  const parts = getAllExitParts();
  const existingBlends = parts.filter(p => existsSync(p.blendPath));
  const stagedHigh = parts.filter(p => existsSync(join(STAGING_ROOT, 'high', p.file)));
  const stagedBalanced = parts.filter(p => existsSync(join(STAGING_ROOT, 'balanced', p.file)));
  const stagedLow = parts.filter(p => existsSync(join(STAGING_ROOT, 'low', p.file)));

  let promotedCount = 0;
  if (existsSync(PROMOTED_MANIFEST_PATH)) {
    try {
      const m = JSON.parse(readFileSync(PROMOTED_MANIFEST_PATH, 'utf8'));
      promotedCount = Object.keys(m.parts || {}).length;
    } catch { /* ignore */ }
  }

  return {
    blender,
    repoRoot: REPO_ROOT,
    blenderExitsRoot: BLENDER_EXITS_ROOT,
    stagingRoot: STAGING_ROOT,
    totalParts: parts.length,
    migratedBlends: existingBlends.length,
    missingBlends: parts.filter(p => !existsSync(p.blendPath)).map(p => p.slug),
    staged: { high: stagedHigh.length, balanced: stagedBalanced.length, low: stagedLow.length },
    promotedParts: promotedCount,
  };
}
