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
export const STAFF_SRC_DIR = resolve(BLENDER_PROJECT_ROOT, 'staff');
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

export const ADULT_ONLY_OUTFITS = new Set([
  'navy-suit',
  'charcoal-suit',
  'beige-blazer',
  'street-suit',
  'street-trench',
]);

export const STREETWEAR_BAG_COLORS = Object.freeze({
  'street-trench': '#5c4334',
  'street-suit': '#3b3c42',
  'street-field': '#6b5842',
  'street-cardigan': '#7a5540',
  'street-denim': '#3d4a5e',
  'street-vest': '#4c4743',
  'street-rain': '#7c4f38',
  'street-breton': '#354861',
  'street-hoodie': '#5a4d54',
  'street-bomber': '#3c4452',
});

function listStaffBlendFiles(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const roleDir of readdirSync(dir).sort()) {
    const rolePath = join(dir, roleDir);
    if (!statSync(rolePath).isDirectory()) continue;
    for (const f of readdirSync(rolePath).filter(n => n.toLowerCase().endsWith('.blend')).sort()) {
      const full = join(rolePath, f);
      const st = statSync(full);
      const id = basename(f, '.blend');
      const m = /^([a-z0-9-]+)-([a-z0-9]+)-(woman|man)$/i.exec(id);
      out.push({
        name: f,
        id,
        role: m ? m[2].toLowerCase() : roleDir.toLowerCase(),
        city: m ? m[1].toLowerCase() : null,
        body: m ? m[3].toLowerCase() : null,
        staffId: m ? `${m[1].toLowerCase()}-${m[2].toLowerCase()}` : null,
        relPath: `blender/anime-people/staff/${roleDir}/${f}`,
        path: full,
        sizeBytes: st.size,
        mtimeMs: st.mtimeMs,
      });
    }
  }
  return out;
}

export function loadStagingManifest() {
  if (!existsSync(STAGING_MANIFEST_PATH)) {
    return { schemaVersion: 1, updatedAt: null, blenderVersion: null, hairs: {}, outfits: {}, staff: {} };
  }
  try {
    const data = JSON.parse(readFileSync(STAGING_MANIFEST_PATH, 'utf8'));
    return {
      schemaVersion: data.schemaVersion ?? 1,
      updatedAt: data.updatedAt ?? null,
      blenderVersion: data.blenderVersion ?? null,
      hairs: data.hairs ?? {},
      outfits: data.outfits ?? {},
      staff: data.staff ?? {},
    };
  } catch {
    return { schemaVersion: 1, updatedAt: null, blenderVersion: null, hairs: {}, outfits: {}, staff: {} };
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
  const staffSources = listStaffBlendFiles(STAFF_SRC_DIR);
  const staffPairIds = new Set(staffSources.map(s => s.staffId).filter(Boolean));
  const staging = loadStagingManifest();
  const refData = loadReferenceCompareData();

  return {
    blender,
    templatesReady: templates.every(t => t.exists),
    templates,
    sourceCounts: {
      hairs: hairSources.length,
      outfits: outfitSources.length,
      staff: staffSources.length,
      staffPairs: staffPairIds.size,
    },
    stagedCounts: {
      hairs: Object.keys(staging.hairs).length,
      outfits: Object.keys(staging.outfits).length,
      staff: Object.keys(staging.staff).length,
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
  const staffSourceMap = new Map();
  for (const sf of listStaffBlendFiles(STAFF_SRC_DIR)) {
    if (!sf.staffId || !sf.body) continue;
    const rec = staffSourceMap.get(sf.staffId) ?? {};
    rec[sf.body] = sf.relPath;
    staffSourceMap.set(sf.staffId, rec);
  }

  const refMaleHairs = new Map((refData?.maleHairs ?? []).map(h => [h.idx, h]));
  const refFemaleHairs = new Map((refData?.femaleHairs ?? []).map(h => [h.idx, h]));
  const refOutfits = new Map((refData?.allCurrentOutfits ?? []).map(o => [o.id, o]));
  const refSwapsByOutId = new Map((refData?.outfitSwaps ?? []).map(s => [s.outId, s]));

  const vQuery = staging.updatedAt ? `?v=${encodeURIComponent(staging.updatedAt)}` : '';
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
              ? `/blender-staging/${staged.atlas}${vQuery}`
              : null,
            renders: Object.fromEntries(
              Object.entries(staged.renders ?? {}).map(([body, angles]) => [
                body,
                Object.fromEntries(
                  Object.entries(angles).map(([ang, rel]) => [
                    ang,
                    `/blender-staging/${rel}${vQuery}`,
                  ])
                ),
              ])
            ),
            variants: Object.fromEntries(
              Object.entries(staged.variants ?? {}).map(([k, v]) => [
                k,
                {
                  ...v,
                  meshUrl: `/blender-staging/${v.mesh}${vQuery}`,
                  atlasUrl: v.atlas
                    ? `/blender-staging/${v.atlas}${vQuery}`
                    : (staged.atlas
                      ? `/blender-staging/${staged.atlas}${vQuery}`
                      : null),
                  glbUrl: `/blender-staging/${v.glb}${vQuery}`,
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
    const swapBodies = Array.isArray(swap?.inBodies) ? swap.inBodies : [];
    const adultOnly = ADULT_ONLY_OUTFITS.has(def.id);
    const blenderBodies = ['woman', 'man', 'boy', 'girl'].filter(b =>
      (bodies.includes(b) || swapBodies.includes(b))
      && !(adultOnly && (b === 'boy' || b === 'girl'))
    );
    const blenderSupportsBags = true;
    const blenderBagColorHex = (def.bagColorHex && def.bagColorHex.toLowerCase() !== '#ffffff')
      ? def.bagColorHex
      : (STREETWEAR_BAG_COLORS[def.id] ?? '#5e5045');
    const hasSeatedDrape = Boolean(
      staged && Object.values(staged.variants ?? {}).some(v => v.hasSeatedDrape)
    );

    return {
      id: def.id,
      label: def.label,
      kind: def.kind,
      bodies,
      blenderBodies,
      adultOnly,
      supportsBags: Boolean(def.supportsBags),
      blenderSupportsBags,
      bagColorHex: def.bagColorHex ?? '#ffffff',
      blenderBagColorHex,
      hasHat: Boolean(def.hasHat),
      hasSeatedDrape,
      action: ref?.action || (swap ? 'swap' : 'keep'),
      sampleBody: (adultOnly && (ref?.sampleBody === 'boy' || ref?.sampleBody === 'girl'))
        ? (blenderBodies[0] || 'woman')
        : (ref?.sampleBody || blenderBodies[0] || 'woman'),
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
              ? `/blender-staging/${staged.atlas}${vQuery}`
              : null,
            renders: Object.fromEntries(
              Object.entries(staged.renders ?? {}).map(([body, angles]) => [
                body,
                Object.fromEntries(
                  Object.entries(angles).map(([ang, rel]) => [
                    ang,
                    `/blender-staging/${rel}${vQuery}`,
                  ])
                ),
              ])
            ),
            variants: Object.fromEntries(
              Object.entries(staged.variants ?? {}).map(([k, v]) => [
                k,
                {
                  ...v,
                  meshUrl: `/blender-staging/${v.mesh}${vQuery}`,
                  atlasUrl: `/blender-staging/${v.atlas}${vQuery}`,
                  glbUrl: `/blender-staging/${v.glb}${vQuery}`,
                },
              ])
            ),
          }
        : null,
    };
  });

  const staff = [];
  for (const city of (gameManifest?.cities ?? [])) {
    for (const roleDef of (gameManifest?.staffRoles ?? [])) {
      const role = roleDef.key;
      const id = `${city}-${role}`;
      const info = gameManifest?.staffCities?.[city]?.[role] ?? null;
      const srcs = staffSourceMap.get(id) ?? {};
      const staged = staging.staff?.[id] ?? null;
      staff.push({
        id,
        city,
        role,
        roleLabel: roleDef.label,
        hasHat: Boolean(info?.hasHat),
        hat: info?.hat || 'None',
        bodies: ['woman', 'man'],
        sourceBlends: {
          woman: srcs.woman ?? null,
          man: srcs.man ?? null,
        },
        sourceBlend: srcs.woman ?? srcs.man ?? null,
        blender: staged
          ? {
              ...staged,
              updatedAt: staging.updatedAt,
              renders: Object.fromEntries(
                Object.entries(staged.renders ?? {}).map(([body, angles]) => [
                  body,
                  Object.fromEntries(
                    Object.entries(angles).map(([ang, rel]) => [
                      ang,
                      `/blender-staging/${rel}${vQuery}`,
                    ])
                  ),
                ])
              ),
              variants: Object.fromEntries(
                Object.entries(staged.variants ?? {}).map(([k, v]) => [
                  k,
                  {
                    ...v,
                    meshUrl: `/blender-staging/${v.mesh}${vQuery}`,
                    atlasUrl: `/blender-staging/${v.atlas}${vQuery}`,
                    glbUrl: `/blender-staging/${v.glb}${vQuery}`,
                  },
                ])
              ),
            }
          : null,
      });
    }
  }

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

  // Map each of the 4 structural upgrade diagnostics to its live latest staged Blender 5.3 render + 3D test pose
  const diagBlenderMap = [
    {
      url: pickHairRender('F01', 'woman', 'three-quarter'),
      cap: 'Latest Blender 5.3 · F01 Silk curtains (multi-layer strands, 2048 px dye-safe ink atlas)',
      load: { kind: 'hair', code: 'F01', body: 'woman', btnLabel: 'View Blender 3D' },
    },
    {
      url: pickOutfitRender('burgundy-sand', 'man', 'three-quarter'),
      cap: 'Latest Blender 5.3 · Autumn Academia (3D rolled collar, knit vest & welded sleeves)',
      load: { kind: 'outfit', outfitId: 'burgundy-sand', body: 'man', btnLabel: 'View Blender 3D' },
    },
    {
      url: pickOutfitRender('blouse-skirt', 'woman', 'three-quarter'),
      cap: 'Latest Blender 5.3 · Footwear variety (Mary Janes, loafers, Oxfords, boots, sandals) + ANPM v2 SeatedDrape',
      load: { kind: 'outfit', outfitId: 'blouse-skirt', body: 'girl', actionId: 'Sit', time: 4.0, bagId: 'purse-left', btnLabel: 'Test Seated Skirt 3D' },
    },
    {
      url: pickOutfitRender('street-rain', 'woman', 'three-quarter'),
      cap: 'Latest Blender 5.3 · All 35 outfits decoupled for 11 modular bags + adult-only suits + SeatedDrape',
      load: { kind: 'outfit', outfitId: 'street-rain', body: 'woman', bagId: 'daypack', actionId: 'Walk', btnLabel: 'Test Streetwear + Bag 3D' },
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

  const pickPhase3Render = (subPath) => {
    const abs = resolve(STAGING_ROOT, 'renders', 'phase3', subPath);
    return existsSync(abs) ? `/blender-staging/renders/phase3/${subPath}${vQuery}` : null;
  };
  const outfitById = new Map(outfits.map(o => [o.id, o]));

  const phase3SeatedList = [
    { outfitId: 'blouse-skirt', body: 'girl', style: 'Long pleated midi skirt (girl · bench drape)' },
    { outfitId: 'blouse-skirt', body: 'woman', style: 'Long pleated midi skirt (woman · bench drape)' },
    { outfitId: 'street-cardigan', body: 'girl', style: 'Knife-pleated collegiate midi (girl · bench drape)' },
    { outfitId: 'street-cardigan', body: 'woman', style: 'Knife-pleated collegiate midi (woman · bench drape)' },
    { outfitId: 'street-rain', body: 'woman', style: 'Two-tier autumn lace skirt (knee wrap)' },
    { outfitId: 'sage-stone', body: 'woman', style: 'Asymmetric tech wrap skirt (lap drape)' },
    { outfitId: 'rose-slate-skirt', body: 'woman', style: 'One-piece summer sundress (flush lap drape)' },
    { outfitId: 'burgundy-sand', body: 'woman', style: 'Preppy pleated mini skirt (flush thigh drape)' },
    { outfitId: 'tee-skirt', body: 'woman', style: 'Classic skater skirt (flush thigh drape)' },
    { outfitId: 'blue-navy-skirt', body: 'woman', style: 'Navy tartan knife-pleat skirt (flush thigh drape)' },
    { outfitId: 'navy-sand', body: 'woman', style: 'Cropped denim skirt (flush thigh drape)' },
    { outfitId: 'olive-charcoal', body: 'woman', style: 'Dark pleated street skirt (flush thigh drape)' },
  ].map(item => {
    const o = outfitById.get(item.outfitId);
    return {
      ...item,
      label: o?.label ?? item.outfitId,
      hasSeatedDrape: Boolean(o?.blender?.variants?.[item.body]?.hasSeatedDrape),
      previewUrl: pickPhase3Render(`seated/${item.outfitId}-${item.body}.png`)
        || pickOutfitRender(item.outfitId, item.body, 'three-quarter'),
      standingUrl: pickOutfitRender(item.outfitId, item.body, 'three-quarter'),
    };
  });

  const phase3FootwearList = [
    {
      outfitId: 'casual-shirt',
      body: 'man',
      beforeStyle: 'White low-top sneakers',
      afterStyle: 'Cognac-chestnut suede Derby loafers + dark dress socks',
    },
    {
      outfitId: 'blue-navy-skirt',
      body: 'woman',
      beforeStyle: 'White canvas sneakers',
      afterStyle: 'Deep-navy Mary Jane strap loafers (3D instep strap) + striped crew socks',
    },
    {
      outfitId: 'stripe',
      body: 'woman',
      beforeStyle: 'White court sneakers',
      afterStyle: 'Walnut-olive outdoor trail ankle boots (lug sole + gold laces)',
    },
    {
      outfitId: 'street-denim',
      body: 'man',
      beforeStyle: 'Plain cream sneakers',
      afterStyle: 'Honey-wheat nubuck work boots (padded collar + gum lug sole)',
    },
    {
      outfitId: 'street-vest',
      body: 'woman',
      beforeStyle: 'Off-white street sneakers',
      afterStyle: 'Espresso-burgundy Chelsea ankle boots (elastic side gores + lug sole)',
    },
  ].map(item => {
    const o = outfitById.get(item.outfitId);
    return {
      ...item,
      label: o?.label ?? item.outfitId,
      closeupUrl: pickPhase3Render(`footwear/${item.outfitId}-${item.body}.png`),
      fullUrl: pickOutfitRender(item.outfitId, item.body, 'three-quarter'),
    };
  });

  const phase3BagsList = [
    { outfitId: 'street-rain', body: 'woman', bagId: 'daypack', bagLabel: 'Daypack (Cognac)', note: 'Layer-5 clearance over knit autumn coat & collar scarf' },
    { outfitId: 'street-trench', body: 'man', bagId: 'crossbody-left', bagLabel: 'Crossbody (Walnut)', note: 'Strap rides cleanly outside open trench lapels' },
    { outfitId: 'street-cardigan', body: 'woman', bagId: 'handbag-left', bagLabel: 'Handbag (Chestnut)', note: 'Articulated hand grip + wrist-aligned carry' },
    { outfitId: 'street-denim', body: 'man', bagId: 'shoulder-left', bagLabel: 'Shoulder bag (Slate-Indigo)', note: 'Clears layered hoodie & denim jacket shoulder' },
    { outfitId: 'street-vest', body: 'woman', bagId: 'hiking', bagLabel: 'Hiking pack (Charcoal-Taupe)', note: 'Pack clears padded burgundy puffer vest' },
    { outfitId: 'street-bomber', body: 'man', bagId: 'daypack', bagLabel: 'Daypack (Midnight Navy)', note: 'Harmonized navy pack on quilted bomber' },
  ].map(item => {
    const o = outfitById.get(item.outfitId);
    return {
      ...item,
      label: o?.label ?? item.outfitId,
      bagColorHex: o?.blenderBagColorHex ?? '#5e5045',
      previewUrl: pickPhase3Render(`bags/${item.outfitId}-${item.bagId}.png`)
        || pickOutfitRender(item.outfitId, item.body, 'three-quarter'),
    };
  });

  const phase3AdultOnlySuits = [...ADULT_ONLY_OUTFITS].map(id => {
    const o = outfitById.get(id);
    return {
      outfitId: id,
      label: o?.label ?? id,
      kind: o?.kind ?? 'daywear',
      allowedBodies: o?.blenderBodies ?? ['woman', 'man'],
      excludedBodies: ['boy', 'girl'],
      womanUrl: pickOutfitRender(id, 'woman', 'three-quarter'),
      manUrl: pickOutfitRender(id, 'man', 'three-quarter'),
    };
  });

  const phase3 = {
    counts: {
      seatedOutfits: outfits.filter(o => o.hasSeatedDrape).length,
      seatedCards: phase3SeatedList.length,
      footwearUpgrades: phase3FootwearList.length,
      decoupledStreetwear: outfits.filter(o => o.kind === 'streetwear' && o.blenderSupportsBags).length,
      totalBagOutfits: outfits.filter(o => o.blenderSupportsBags).length,
      adultOnlySuits: phase3AdultOnlySuits.length,
    },
    seatedDrape: phase3SeatedList,
    footwearUpgrades: phase3FootwearList,
    bagDecoupling: phase3BagsList,
    adultOnlySuits: phase3AdultOnlySuits,
  };

  return {
    status: getBlenderStatus(),
    femaleHairs,
    maleHairs,
    outfits,
    outfitSwaps: outfits.filter(o => o.swap !== null),
    staff,
    diagnostics,
    phase3,
  };
}
