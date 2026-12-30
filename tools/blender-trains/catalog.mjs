import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
export const REPO_ROOT = resolve(HERE, '..', '..');
export const PY_DIR = resolve(HERE, 'py');
export const BLENDER_TRAINS_ROOT = resolve(REPO_ROOT, 'blender', 'trains');
export const STAGING_ROOT = resolve(REPO_ROOT, '.preview', 'blender-trains');
export const STAGING_MANIFEST_PATH = resolve(STAGING_ROOT, 'manifest.json');
export const UNITY_MODELS_DIR = resolve(REPO_ROOT, 'unity', 'Assets', 'StationDesigner', 'Generated', 'Models');
export const UNITY_TIERS_EXPORT_DIR = resolve(REPO_ROOT, 'unity', 'Build', 'model-tiers');
export const PROMOTED_MANIFEST_PATH = resolve(REPO_ROOT, 'unity', 'asset-recipes', 'blender-trains-promoted.json');
export const WIKI_REF_ROOT = resolve(REPO_ROOT, '.preview', 'wiki-train-ref');

const JSON_MARKER = 'METRO_BLENDER_JSON:';

/** Exact mirror of game/src/sim/stock.ts + TrainConsist.cs. */
export const STOCK_SPECS = {
  A: {
    cls: 'A', width: 3.0, length: 22.0, height: 3.8, doorsPerSide: 5,
    cabExtension: 1.8, doorWidth: 1.4, roofShoulder: 2.73, roofCrown: 3.15,
  },
  B: {
    cls: 'B', width: 2.8, length: 19.5, height: 3.8, doorsPerSide: 4,
    cabExtension: 1.8, doorWidth: 1.3, roofShoulder: 2.73, roofCrown: 3.15,
  },
  C: {
    cls: 'C', width: 2.6, length: 19.0, height: 3.6, doorsPerSide: 4,
    cabExtension: 1.8, doorWidth: 1.2, roofShoulder: 2.73, roofCrown: 3.15,
  },
  D: {
    cls: 'D', width: 3.3, length: 20.1, height: 3.8, doorsPerSide: 4,
    cabDoorsPerSide: 4, cabLength: 4.6, cabExtension: 0.0,
    doorWidth: 1.4, singleEndDoorWidth: 0.8, roofShoulder: 2.63, roofCrown: 3.25,
  },
  L: {
    cls: 'L', width: 2.8, length: 16.8, height: 3.6, doorsPerSide: 3,
    cabDoorInset: 2.0, cabExtension: 1.8, doorWidth: 1.4, roofShoulder: 2.73, roofCrown: 3.15,
  },
};

export const STOCK_CLASSES = ['A', 'B', 'C', 'D', 'L'];

/** All 31 modular formation parts + 4 city train marks = 35 train GLB parts. */
export function getAllTrainParts() {
  const parts = [];
  for (const stock of STOCK_CLASSES) {
    const s = stock.toLowerCase();
    const folder = `type-${s}`;
    parts.push(
      {
        slug: `train-${s}-cab-lead`,
        id: `Train${stock}CabLead`,
        stock,
        kind: 'cab',
        lamp: 'head',
        file: `train-${s}-cab-lead.glb`,
        folder,
        blendRel: `${folder}/train-${s}-cab-lead.blend`,
      },
      {
        slug: `train-${s}-cab-trail`,
        id: `Train${stock}CabTrail`,
        stock,
        kind: 'cab',
        lamp: 'tail',
        file: `train-${s}-cab-trail.glb`,
        folder,
        blendRel: `${folder}/train-${s}-cab-trail.blend`,
      },
      {
        slug: `train-${s}-mid`,
        id: `Train${stock}Mid`,
        stock,
        kind: 'mid',
        lamp: null,
        file: `train-${s}-mid.glb`,
        folder,
        blendRel: `${folder}/train-${s}-mid.blend`,
      },
      {
        slug: `train-${s}-roof-plain`,
        id: `Train${stock}RoofPlain`,
        stock,
        kind: 'roof-plain',
        lamp: null,
        file: `train-${s}-roof-plain.glb`,
        folder,
        blendRel: `${folder}/train-${s}-roof-plain.blend`,
      },
      {
        slug: `train-${s}-roof-well`,
        id: `Train${stock}RoofWell`,
        stock,
        kind: 'roof-well',
        lamp: null,
        file: `train-${s}-roof-well.glb`,
        folder,
        blendRel: `${folder}/train-${s}-roof-well.blend`,
      },
      {
        slug: `train-${s}-gangway`,
        id: `Train${stock}Gangway`,
        stock,
        kind: 'gangway',
        lamp: null,
        file: `train-${s}-gangway.glb`,
        folder,
        blendRel: `${folder}/train-${s}-gangway.blend`,
      },
    );
  }
  parts.push({
    slug: 'pantograph',
    id: 'TrainPantograph',
    stock: null,
    kind: 'pantograph',
    lamp: null,
    file: 'pantograph.glb',
    folder: 'shared',
    blendRel: 'shared/pantograph.blend',
  });
  parts.push({
    slug: 'collector-shoe',
    id: 'TrainCollectorShoe',
    stock: null,
    kind: 'collector-shoe',
    lamp: null,
    file: 'collector-shoe.glb',
    folder: 'shared',
    blendRel: 'shared/collector-shoe.blend',
  });
  for (const city of ['beijing', 'chongqing', 'guangzhou', 'nanjing']) {
    const cap = city[0].toUpperCase() + city.slice(1);
    parts.push({
      slug: `train-mark-${city}`,
      id: `TrainMark${cap}`,
      stock: null,
      kind: 'mark',
      lamp: null,
      file: `train-mark-${city}.glb`,
      folder: 'shared',
      blendRel: `shared/train-mark-${city}.blend`,
    });
  }
  return parts.map(p => ({
    ...p,
    blendPath: resolve(BLENDER_TRAINS_ROOT, p.blendRel),
    unityGlbPath: resolve(UNITY_MODELS_DIR, p.file),
  }));
}

export function findTrainPart(query) {
  const q = String(query || '').trim().toLowerCase().replace(/\.blend$|\.glb$/i, '');
  const parts = getAllTrainParts();
  return parts.find(p => p.slug === q || p.id.toLowerCase() === q) || null;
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
    } catch {
      // try next candidate
    }
  }

  cachedBlender = {
    available: false,
    executable: null,
    version: null,
    error: 'Blender executable not found. Install Blender 5.3+ or set METRO_BLENDER_EXE.',
  };
  return cachedBlender;
}

export function runBlenderPythonSync(scriptPath, scriptArgs = [], options = {}) {
  const info = detectBlender();
  if (!info.available) throw new Error(info.error);

  const args = ['--background', '--factory-startup'];
  if (options.blendFile) args.push(resolve(options.blendFile));
  args.push('--python', resolve(scriptPath));
  if (scriptArgs.length > 0) {
    args.push('--', ...scriptArgs.map(String));
  }

  const out = execFileSync(info.executable, args, {
    encoding: 'utf8',
    timeout: options.timeoutMs ?? 300000,
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });

  const lines = out.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const idx = lines[i].indexOf(JSON_MARKER);
    if (idx !== -1) {
      return JSON.parse(lines[i].slice(idx + JSON_MARKER.length));
    }
  }
  throw new Error(`Blender script did not emit ${JSON_MARKER}.\nOutput tail:\n${lines.slice(-30).join('\n')}`);
}

export function runBlenderPythonAsync(scriptPath, scriptArgs = [], options = {}) {
  const info = detectBlender();
  if (!info.available) return Promise.reject(new Error(info.error));

  const args = ['--background', '--factory-startup'];
  if (options.blendFile) args.push(resolve(options.blendFile));
  args.push('--python', resolve(scriptPath));
  if (scriptArgs.length > 0) {
    args.push('--', ...scriptArgs.map(String));
  }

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
  const parts = getAllTrainParts();
  const existingBlends = parts.filter(p => existsSync(p.blendPath));
  const stagedUltra = parts.filter(p => existsSync(join(STAGING_ROOT, 'ultra', p.file)));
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

  let wikiRefCount = 0;
  const wikiManifest = join(WIKI_REF_ROOT, 'manifest.json');
  if (existsSync(wikiManifest)) {
    try {
      const m = JSON.parse(readFileSync(wikiManifest, 'utf8'));
      wikiRefCount = m.totalDownloaded || 0;
    } catch { /* ignore */ }
  }

  return {
    blender,
    repoRoot: REPO_ROOT,
    blenderTrainsRoot: BLENDER_TRAINS_ROOT,
    stagingRoot: STAGING_ROOT,
    totalParts: parts.length,
    formationParts: parts.filter(p => p.kind !== 'mark').length,
    markParts: parts.filter(p => p.kind === 'mark').length,
    migratedBlends: existingBlends.length,
    missingBlends: parts.filter(p => !existsSync(p.blendPath)).map(p => p.slug),
    staged: {
      ultra: stagedUltra.length,
      high: stagedHigh.length,
      balanced: stagedBalanced.length,
      low: stagedLow.length,
    },
    promotedParts: promotedCount,
    wikiRefImages: wikiRefCount,
  };
}
