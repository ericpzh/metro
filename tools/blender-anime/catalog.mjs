import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
export const REPO_ROOT = resolve(HERE, '..', '..');
export const PY_DIR = resolve(HERE, 'py');
export const BLENDER_PROJECT_ROOT = resolve(REPO_ROOT, 'blender', 'anime-people');
export const TEMPLATES_DIR = resolve(BLENDER_PROJECT_ROOT, 'templates');
export const HAIR_SRC_DIR = resolve(BLENDER_PROJECT_ROOT, 'hair');
export const OUTFIT_SRC_DIR = resolve(BLENDER_PROJECT_ROOT, 'outfits');
export const STAGING_ROOT = resolve(REPO_ROOT, '.preview', 'blender-anime');
export const STAGING_MANIFEST_PATH = resolve(STAGING_ROOT, 'manifest.json');
export const REF_ROOT = resolve(REPO_ROOT, '.preview', 'genshin-human-ref');
export const MODEL_PUBLIC_ROOT = resolve(REPO_ROOT, 'model', 'public', 'anime-people');

const JSON_MARKER = 'METRO_BLENDER_JSON:';

let cachedBlender = null;

/** Locate Blender 5.x (or METRO_BLENDER_EXE override / PATH) and probe its version. */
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

/** Run a Blender Python script headlessly and parse its METRO_BLENDER_JSON payload. */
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
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  });

  const lines = out.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const idx = lines[i].indexOf(JSON_MARKER);
    if (idx !== -1) {
      return JSON.parse(lines[i].slice(idx + JSON_MARKER.length));
    }
  }
  throw new Error(`Blender script did not emit ${JSON_MARKER}.\nOutput tail:\n${lines.slice(-25).join('\n')}`);
}

/** Run a Blender Python script asynchronously (used by Vite API endpoints). */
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
      bad(new Error(`Blender exited with code ${code}.\n${(stderr || stdout).slice(-2000)}`));
    });
  });
}

function listBlendFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(f => f.toLowerCase().endsWith('.blend'))
    .sort()
    .map(f => {
      const full = join(dir, f);
      const st = statSync(full);
      return {
        name: f,
        id: basename(f, '.blend'),
        path: full,
        sizeBytes: st.size,
        mtimeMs: st.mtimeMs,
      };
    });
}

export function loadStagingManifest() {
  if (!existsSync(STAGING_MANIFEST_PATH)) {
    return { schemaVersion: 1, updatedAt: null, blenderVersion: null, hairs: {}, outfits: {} };
  }
  try {
    const data = JSON.parse(readFileSync(STAGING_MANIFEST_PATH, 'utf8'));
    return {
      schemaVersion: data.schemaVersion ?? 1,
      updatedAt: data.updatedAt ?? null,
      blenderVersion: data.blenderVersion ?? null,
      hairs: data.hairs ?? {},
      outfits: data.outfits ?? {},
    };
  } catch {
    return { schemaVersion: 1, updatedAt: null, blenderVersion: null, hairs: {}, outfits: {} };
  }
}

/** Parse optional local reference dataset (.preview/genshin-human-ref/compare-data.js). */
export function loadReferenceCompareData() {
  const jsPath = resolve(REF_ROOT, 'compare-data.js');
  if (!existsSync(jsPath)) return null;
  try {
    const raw = readFileSync(jsPath, 'utf8').trim();
    const eq = raw.indexOf('=');
    if (eq === -1) return null;
    let payload = raw.slice(eq + 1).trim();
    if (payload.endsWith(';')) payload = payload.slice(0, -1).trim();
    return JSON.parse(payload);
  } catch {
    return null;
  }
}

export function getBlenderStatus() {
  const blender = detectBlender();
  const templates = ['woman', 'man', 'boy', 'girl'].map(body => ({
    body,
    path: `blender/anime-people/templates/mannequin-${body}.blend`,
    exists: existsSync(join(TEMPLATES_DIR, `mannequin-${body}.blend`)),
  }));
  const hairSources = listBlendFiles(HAIR_SRC_DIR);
  const outfitSources = listBlendFiles(OUTFIT_SRC_DIR).filter(
    f => !/-(man|woman)$/i.test(f.id)
  );
  const staging = loadStagingManifest();
  const refData = loadReferenceCompareData();

  return {
    blender,
    templatesReady: templates.every(t => t.exists),
    templates,
    sourceCounts: {
      hairs: hairSources.length,
      outfits: outfitSources.length,
    },
    stagedCounts: {
      hairs: Object.keys(staging.hairs).length,
      outfits: Object.keys(staging.outfits).length,
    },
    referenceCompareAvailable: Boolean(refData),
    stagingUpdatedAt: staging.updatedAt,
  };
}

/**
 * Build the unified comparison catalog consumed by /anime-people.html:
 * merges current model/public/anime-people/manifest.json, staged Blender candidates,
 * authored .blend source files, and optional .preview/genshin-human-ref/ references.
 */
export function buildBlenderCatalog() {
  const gameManifestPath = resolve(MODEL_PUBLIC_ROOT, 'manifest.json');
  const gameManifest = existsSync(gameManifestPath)
    ? JSON.parse(readFileSync(gameManifestPath, 'utf8'))
    : null;
  const staging = loadStagingManifest();
  const refData = loadReferenceCompareData();
  const hairSources = new Map(listBlendFiles(HAIR_SRC_DIR).map(f => [f.id.toUpperCase(), f]));
  const outfitSources = new Map(listBlendFiles(OUTFIT_SRC_DIR).map(f => [f.id, f]));

  const refMaleHairs = new Map((refData?.maleHairs ?? []).map(h => [h.idx, h]));
  const refFemaleHairs = new Map((refData?.femaleHairs ?? []).map(h => [h.idx, h]));
  const refOutfits = new Map((refData?.allCurrentOutfits ?? []).map(o => [o.id, o]));
  const refSwapsByOutId = new Map((refData?.outfitSwaps ?? []).map(s => [s.outId, s]));

  const makeHairRow = (sex, idx, label) => {
    const code = `${sex === 'male' ? 'M' : 'F'}${String(idx + 1).padStart(2, '0')}`;
    const ref = sex === 'male' ? refMaleHairs.get(idx) : refFemaleHairs.get(idx);
    const src = hairSources.get(code) ?? null;
    const staged = staging.hairs[code] ?? null;
    return {
      code,
      sex,
      cutIndex: idx,
      label: ref?.label || label,
      gameLabel: label,
      status: ref?.status || 'keep',
      note: ref?.note || '',
      currentImg: ref?.img ? `/ref-assets/${ref.img}` : null,
      refs: (ref?.target ?? []).map(r => ({
        label: r.label,
        url: `/ref-assets/${r.path}`,
      })),
      sourceBlend: src ? `blender/anime-people/hair/${src.name}` : null,
      blender: staged
        ? {
            ...staged,
            updatedAt: staging.updatedAt,
            atlasUrl: staged.atlas
              ? `/blender-staging/${staged.atlas}${staging.updatedAt ? `?v=${encodeURIComponent(staging.updatedAt)}` : ''}`
              : null,
            renders: Object.fromEntries(
              Object.entries(staged.renders ?? {}).map(([body, angles]) => [
                body,
                Object.fromEntries(
                  Object.entries(angles).map(([ang, rel]) => [
                    ang,
                    `/blender-staging/${rel}${staging.updatedAt ? `?v=${encodeURIComponent(staging.updatedAt)}` : ''}`,
                  ])
                ),
              ])
            ),
            variants: Object.fromEntries(
              Object.entries(staged.variants ?? {}).map(([k, v]) => [
                k,
                {
                  ...v,
                  meshUrl: `/blender-staging/${v.mesh}`,
                  atlasUrl: v.atlas
                    ? `/blender-staging/${v.atlas}${staging.updatedAt ? `?v=${encodeURIComponent(staging.updatedAt)}` : ''}`
                    : (staged.atlas
                      ? `/blender-staging/${staged.atlas}${staging.updatedAt ? `?v=${encodeURIComponent(staging.updatedAt)}` : ''}`
                      : null),
                  glbUrl: `/blender-staging/${v.glb}`,
                },
              ])
            ),
          }
        : null,
    };
  };

  const femaleHairs = (gameManifest?.hairLabels?.female ?? []).map((lbl, i) => makeHairRow('female', i, lbl));
  const maleHairs = (gameManifest?.hairLabels?.male ?? []).map((lbl, i) => makeHairRow('male', i, lbl));

  const outfits = (gameManifest?.outfitDefs ?? []).map(def => {
    const ref = refOutfits.get(def.id);
    const swap = refSwapsByOutId.get(def.id) ?? null;
    const src = outfitSources.get(def.id) ?? null;
    const staged = staging.outfits[def.id] ?? null;
    const elig = def.eligible ?? {};
    const bodies = [
      (elig.woman || def.eligibleWoman) && 'woman',
      (elig.man || def.eligibleMan) && 'man',
      (elig.boy || def.eligibleBoy) && 'boy',
      (elig.girl || def.eligibleGirl) && 'girl',
    ].filter(Boolean);

    return {
      id: def.id,
      label: def.label,
      kind: def.kind,
      bodies,
      supportsBags: Boolean(def.supportsBags),
      hasHat: Boolean(def.hasHat),
      action: ref?.action || (swap ? 'swap' : 'keep'),
      sampleBody: ref?.sampleBody || bodies[0] || 'woman',
      currentImg: ref?.img ? `/ref-assets/${ref.img}` : null,
      swap: swap
        ? {
            id: swap.id,
            outReason: swap.outReason,
            inTitle: swap.inTitle,
            inWhy: swap.inWhy,
            inBodies: swap.inBodies,
            refs: (swap.refs ?? []).map(r => ({
              role: r.role,
              label: r.label,
              url: `/ref-assets/${r.path}`,
            })),
          }
        : null,
      sourceBlend: src ? `blender/anime-people/outfits/${src.name}` : null,
      blender: staged
        ? {
            ...staged,
            updatedAt: staging.updatedAt,
            atlasUrl: staged.atlas
              ? `/blender-staging/${staged.atlas}${staging.updatedAt ? `?v=${encodeURIComponent(staging.updatedAt)}` : ''}`
              : null,
            renders: Object.fromEntries(
              Object.entries(staged.renders ?? {}).map(([body, angles]) => [
                body,
                Object.fromEntries(
                  Object.entries(angles).map(([ang, rel]) => [
                    ang,
                    `/blender-staging/${rel}${staging.updatedAt ? `?v=${encodeURIComponent(staging.updatedAt)}` : ''}`,
                  ])
                ),
              ])
            ),
            variants: Object.fromEntries(
              Object.entries(staged.variants ?? {}).map(([k, v]) => [
                k,
                {
                  ...v,
                  meshUrl: `/blender-staging/${v.mesh}${staging.updatedAt ? `?v=${encodeURIComponent(staging.updatedAt)}` : ''}`,
                  atlasUrl: `/blender-staging/${v.atlas}${staging.updatedAt ? `?v=${encodeURIComponent(staging.updatedAt)}` : ''}`,
                  glbUrl: `/blender-staging/${v.glb}`,
                },
              ])
            ),
          }
        : null,
    };
  });

  const vQuery = staging.updatedAt ? `?v=${encodeURIComponent(staging.updatedAt)}` : '';
  const pickHairRender = (code, body = 'woman', angle = 'three-quarter') => {
    const rel = staging.hairs[code]?.renders?.[body]?.[angle]
      || staging.hairs[code]?.renders?.[body]?.front
      || null;
    return rel ? `/blender-staging/${rel}${vQuery}` : null;
  };
  const pickOutfitRender = (id, body = 'woman', angle = 'three-quarter') => {
    const renders = staging.outfits[id]?.renders ?? {};
    const b = renders[body] ? body : Object.keys(renders)[0];
    const rel = b ? (renders[b]?.[angle] || renders[b]?.front || null) : null;
    return rel ? `/blender-staging/${rel}${vQuery}` : null;
  };

  // Map each of the 4 structural upgrade diagnostics to its live latest staged Blender 5.3 render
  const diagBlenderMap = [
    {
      url: pickHairRender('F01', 'woman', 'three-quarter'),
      cap: 'Latest Blender 5.3 · F01 Silk curtains (multi-layer strands, 2048 px dye-safe ink atlas)',
      load: { kind: 'hair', code: 'F01', body: 'woman' },
    },
    {
      url: pickOutfitRender('burgundy-sand', 'man', 'three-quarter'),
      cap: 'Latest Blender 5.3 · Autumn Academia (3D rolled collar, knit vest & welded sleeves)',
      load: { kind: 'outfit', outfitId: 'burgundy-sand', body: 'man' },
    },
    {
      url: pickOutfitRender('blouse-skirt', 'woman', 'three-quarter'),
      cap: 'Latest Blender 5.3 · Blouse & midi skirt (Mary Janes, ribbed crew socks & contact skirt)',
      load: { kind: 'outfit', outfitId: 'blouse-skirt', body: 'woman' },
    },
    {
      url: pickOutfitRender('street-rain', 'woman', 'three-quarter'),
      cap: 'Latest Blender 5.3 · Autumn Veins (bag-compatible layered coat, scarf & high contrast)',
      load: { kind: 'outfit', outfitId: 'street-rain', body: 'woman' },
    },
  ];

  const diagnostics = (refData?.diagnostics ?? []).map((d, idx) => {
    const bl = diagBlenderMap[idx] ?? null;
    return {
      ...d,
      beforeUrl: d.beforeImg ? `/ref-assets/${d.beforeImg}` : null,
      afterUrl: d.afterImg ? `/ref-assets/${d.afterImg}` : null,
      blenderUrl: bl?.url ?? null,
      blenderCap: bl?.cap ?? null,
      blenderLoad: bl?.load ?? null,
    };
  });

  return {
    status: getBlenderStatus(),
    femaleHairs,
    maleHairs,
    outfits,
    outfitSwaps: outfits.filter(o => o.swap !== null),
    diagnostics,
  };
}
