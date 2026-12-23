#!/usr/bin/env node
// Stable Unity URP high-resolution capture bridge, disk cache, and batch CLI
// for the anime-people human preview website (`model/anime-people.html`).
//
// Used BOTH as an importable backend by `model/vite.config.js` (`/api/unity/*`)
// AND as a standalone CLI (`npm run capture:anime-unity`).
//
// Examples:
//   npm run capture:anime-unity -- --all-animations --mode video --resolution 2160x2160 --fps 30
//   npm run capture:anime-unity -- --all-animations --mode still --resolution 4096x4096
//   npm run capture:anime-unity -- --all-outfits --body woman --mode still --resolution 2160x2160
//   npm run capture:anime-unity -- --all-staff --city guangzhou --mode still --resolution 2160x2160

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_ACTIONS, getActionById } from '../model/src/anime-people/actions.js';

export const ROOT = resolve(import.meta.dirname, '..');
export const UNITY_PROJECT = resolve(ROOT, 'unity');
export const CACHE_ROOT = resolve(ROOT, '.preview', 'anime-people-unity');
export const JOBS_DIR = resolve(CACHE_ROOT, '_jobs');
export const MANIFEST_PATH = resolve(ROOT, 'model', 'public', 'anime-people', 'manifest.json');

const RESOLUTION_PRESETS = {
  '2160x2160': { width: 2160, height: 2160, label: '4K Square (2160×2160)' },
  '3840x2160': { width: 3840, height: 2160, label: '4K UHD (3840×2160)' },
  '4096x4096': { width: 4096, height: 4096, label: 'Ultra 4K Still (4096×4096)' },
  '1440x1440': { width: 1440, height: 1440, label: 'QHD Square (1440×1440)' },
  '1080x1080': { width: 1080, height: 1080, label: 'HD Fast (1080×1080)' },
};

function roundNum(v, digits = 3) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

export function buildOrbitAngles(count = 8) {
  const n = Math.max(4, Math.min(36, Math.round(count)));
  return Array.from({ length: n }, (_, i) => {
    const deg = roundNum((360 * i) / n, 1);
    const id = `deg-${String(Math.round(deg)).padStart(3, '0')}`;
    return { id, label: `${Math.round(deg)}°`, azimuthDeg: deg };
  });
}

export function normalizeCaptureRequest(raw = {}) {
  const validModes = ['still', 'turnaround', 'video', 'orbit360', 'orbit360-still'];
  const mode = validModes.includes(raw.mode) ? raw.mode : 'still';
  const isVideoMode = mode === 'video' || mode === 'orbit360';
  const isMultiAngle = mode === 'turnaround' || mode === 'orbit360' || mode === 'orbit360-still';
  const spec = raw.spec ?? {};
  const isStaff = spec.type === 'staff';
  const normSpec = {
    type: isStaff ? 'staff' : 'passenger',
    body: spec.body ?? 'woman',
    cutIndex: Number.isInteger(spec.cutIndex) ? spec.cutIndex : Number(spec.cutIndex ?? 0) || 0,
    hairColor: isStaff ? 'black' : (spec.hairColor ?? 'black'),
    hatCompressed: Boolean(spec.hatCompressed),
    outfitId: isStaff ? null : (spec.outfitId ?? 'cream-navy'),
    bagId: isStaff ? 'none' : (spec.bagId ?? 'none'),
    bagColorHex: isStaff ? '#ffffff' : (spec.bagColorHex ?? '#ffffff'),
    city: isStaff ? (spec.city ?? 'guangzhou') : null,
    role: isStaff ? (spec.role ?? 'security') : null,
  };

  let width = Number(raw.width) || 2160;
  let height = Number(raw.height) || 2160;
  if (isVideoMode) {
    width = Math.min(3840, Math.max(256, Math.floor(width / 2) * 2));
    height = Math.min(2160, Math.max(256, Math.floor(height / 2) * 2));
  } else {
    width = Math.min(4096, Math.max(256, Math.round(width)));
    height = Math.min(4096, Math.max(256, Math.round(height)));
  }

  const fps = Math.min(60, Math.max(12, Math.round(Number(raw.fps) || 30)));
  const crf = Math.min(28, Math.max(10, Math.round(Number(raw.crf) || 14)));
  const msaa = Math.min(4, Math.max(1, Math.round(Number(raw.msaa) || 4)));
  const action = String(raw.action || 'Walk');
  const handSuffix = String(raw.handSuffix || '');
  const showEquipment = raw.showEquipment !== false;
  const sampleTime = isVideoMode ? 0 : roundNum(raw.sampleTime ?? 0, 2);

  const cam = raw.camera ?? {};
  const camMode = !isMultiAngle && cam.mode === 'exact' ? 'exact' : 'angle';
  const normCamera = camMode === 'exact' && Array.isArray(cam.threePosition) && Array.isArray(cam.threeTarget)
    ? {
        mode: 'exact',
        fov: roundNum(cam.fov ?? 35, 2),
        threePosition: cam.threePosition.slice(0, 3).map(v => roundNum(v, 3)),
        threeTarget: cam.threeTarget.slice(0, 3).map(v => roundNum(v, 3)),
      }
    : {
        mode: 'angle',
        azimuthDeg: isMultiAngle ? 0 : roundNum(cam.azimuthDeg ?? 37, 1),
        fov: roundNum(cam.fov ?? 32, 2),
      };

  let normAngles;
  if (isMultiAngle) {
    if (Array.isArray(raw.angles) && raw.angles.length) {
      normAngles = raw.angles.map(a => ({ id: String(a.id), label: String(a.label ?? a.id), azimuthDeg: roundNum(a.azimuthDeg ?? 0, 1) }));
    } else if (mode === 'orbit360') {
      normAngles = buildOrbitAngles(Number(raw.orbitSteps) || 8);
    } else if (mode === 'orbit360-still') {
      normAngles = buildOrbitAngles(Number(raw.orbitSteps) || 12);
    }
  }

  return {
    schema: 1,
    mode,
    spec: normSpec,
    action,
    handSuffix,
    showEquipment,
    sampleTime,
    width,
    height,
    fps: isVideoMode ? fps : undefined,
    crf: isVideoMode ? crf : undefined,
    msaa,
    backgroundHex: String(raw.backgroundHex || '#cadbd8'),
    camera: normCamera,
    ...(normAngles ? { angles: normAngles } : {}),
  };
}

export function computeCaptureKey(normalized) {
  const canonical = JSON.stringify(normalized);
  const hash = createHash('sha256').update(canonical).digest('hex').slice(0, 16);
  const s = normalized.spec;
  const stem = s.type === 'staff'
    ? `staff-${s.city}-${s.role}-${s.body}`
    : `pax-${s.body}-${s.outfitId || 'outfit'}`;
  const safeStem = stem.replace(/[^a-z0-9_-]/gi, '').slice(0, 36);
  const safeAct = normalized.action.replace(/[^a-z0-9_-]/gi, '').slice(0, 24);
  return `${safeStem}_${safeAct}_${normalized.mode}_${normalized.width}x${normalized.height}_${hash}`;
}

export function findUnityEditorExe() {
  if (process.env.METRO_UNITY_EDITOR && existsSync(process.env.METRO_UNITY_EDITOR)) {
    return process.env.METRO_UNITY_EDITOR;
  }
  const versionFile = resolve(UNITY_PROJECT, 'ProjectSettings', 'ProjectVersion.txt');
  let version = '6000.6.12f1';
  if (existsSync(versionFile)) {
    const match = readFileSync(versionFile, 'utf8').match(/m_EditorVersion:\s*(\S+)/);
    if (match) version = match[1];
  }
  const candidates = process.platform === 'win32'
    ? [
        `C:\\Program Files\\Unity\\Hub\\Editor\\${version}\\Editor\\Unity.exe`,
        `C:\\Program Files\\Unity\\Editor\\Unity.exe`,
      ]
    : [
        `/Applications/Unity/Hub/Editor/${version}/Unity.app/Contents/MacOS/Unity`,
      ];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return null;
}

export function hasFfmpeg() {
  const res = spawnSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-version'], {
    stdio: 'ignore',
    timeout: 5000,
    windowsHide: true,
  });
  return res.status === 0;
}

export function detectLiveUnityEditor() {
  const res = process.platform === 'win32'
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'unity', 'status', '--project-path', UNITY_PROJECT, '--json'], {
        cwd: ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 6000,
        windowsHide: true,
      })
    : spawnSync('unity', ['status', '--project-path', UNITY_PROJECT, '--json'], {
        cwd: ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 6000,
        windowsHide: true,
      });
  try {
    const parsed = JSON.parse(res.stdout || '{}');
    const instances = parsed?.data?.instances ?? [];
    return { live: instances.length > 0, reason: instances.length > 0 ? 'Pipeline ready' : 'No running instance' };
  } catch {
    return { live: false, reason: 'Pipeline unreachable' };
  }
}

export function getUnityBackendStatus() {
  const live = detectLiveUnityEditor();
  const exe = findUnityEditorExe();
  const ffmpeg = hasFfmpeg();
  const cached = listCachedCaptures();
  return {
    liveEditor: live.live,
    liveDetail: live.reason,
    batchAvailable: Boolean(exe),
    unityExe: exe,
    ffmpegAvailable: ffmpeg,
    ready: live.live || Boolean(exe),
    cacheCount: cached.length,
    presets: RESOLUTION_PRESETS,
  };
}

function outputForKey(key, mode) {
  mkdirSync(CACHE_ROOT, { recursive: true });
  if (mode === 'video') return resolve(CACHE_ROOT, `${key}.mp4`);
  if (mode === 'turnaround' || mode === 'orbit360' || mode === 'orbit360-still') return resolve(CACHE_ROOT, key);
  return resolve(CACHE_ROOT, `${key}.png`);
}

function metaPathForKey(key) {
  return resolve(CACHE_ROOT, `${key}.meta.json`);
}

function toPublicUrl(fullPath) {
  const rel = fullPath.slice(CACHE_ROOT.length).replace(/^[\\/]+/, '').replace(/\\/g, '/');
  return `./unity-captures/${rel}`;
}

export function readCachedCapture(key) {
  const metaPath = metaPathForKey(key);
  if (!existsSync(metaPath)) return null;
  try {
    const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
    if (meta.mode === 'turnaround' || meta.mode === 'orbit360' || meta.mode === 'orbit360-still') {
      if (!Array.isArray(meta.angles) || !meta.angles.length) return null;
      for (const a of meta.angles) {
        const f = resolve(CACHE_ROOT, a.relPath);
        if (!existsSync(f) || statSync(f).size < 256) return null;
      }
      return meta;
    }
    const file = resolve(CACHE_ROOT, meta.relPath);
    if (!existsSync(file) || statSync(file).size < 256) return null;
    return meta;
  } catch {
    return null;
  }
}

export function listCachedCaptures() {
  if (!existsSync(CACHE_ROOT)) return [];
  const items = [];
  for (const entry of readdirSync(CACHE_ROOT)) {
    if (!entry.endsWith('.meta.json')) continue;
    const key = entry.slice(0, -'.meta.json'.length);
    const meta = readCachedCapture(key);
    if (meta) items.push(meta);
  }
  items.sort((a, b) => (b.capturedAt || '').localeCompare(a.capturedAt || ''));
  return items;
}

function decorateResultMeta(key, normalized, unityRes) {
  const capturedAt = new Date().toISOString();
  if (normalized.mode === 'turnaround' || normalized.mode === 'orbit360' || normalized.mode === 'orbit360-still') {
    const ext = normalized.mode === 'orbit360' ? 'mp4' : 'png';
    const srcAngles = unityRes.angles?.length ? unityRes.angles : (normalized.angles || []);
    const angles = srcAngles.map(a => {
      const fileName = a.path ? basename(a.path) : `${a.id}.${ext}`;
      const relPath = `${key}/${fileName}`;
      return {
        id: a.id,
        label: a.label,
        azimuthDeg: a.azimuthDeg,
        relPath,
        url: toPublicUrl(resolve(CACHE_ROOT, relPath)),
        bytes: a.bytes ?? 0,
      };
    });
    return {
      key,
      capturedAt,
      mode: normalized.mode,
      width: unityRes.width ?? normalized.width,
      height: unityRes.height ?? normalized.height,
      msaa: unityRes.msaa ?? normalized.msaa,
      fps: unityRes.fps ?? normalized.fps,
      frames: unityRes.frames,
      duration: unityRes.duration ?? 0,
      loop: unityRes.loop,
      sampleTime: normalized.sampleTime,
      action: normalized.action,
      handSuffix: normalized.handSuffix,
      showEquipment: normalized.showEquipment,
      spec: normalized.spec,
      camera: normalized.camera,
      bytes: unityRes.bytes ?? angles.reduce((s, a) => s + (a.bytes || 0), 0),
      angles,
      elapsedMs: unityRes.elapsedMs ?? 0,
    };
  }

  const ext = normalized.mode === 'video' ? 'mp4' : 'png';
  const relPath = `${key}.${ext}`;
  return {
    key,
    capturedAt,
    mode: normalized.mode,
    relPath,
    url: toPublicUrl(resolve(CACHE_ROOT, relPath)),
    width: unityRes.width ?? normalized.width,
    height: unityRes.height ?? normalized.height,
    msaa: unityRes.msaa ?? normalized.msaa,
    fps: unityRes.fps ?? normalized.fps,
    frames: unityRes.frames,
    duration: unityRes.duration ?? 0,
    loop: unityRes.loop,
    sampleTime: normalized.sampleTime,
    action: normalized.action,
    handSuffix: normalized.handSuffix,
    showEquipment: normalized.showEquipment,
    spec: normalized.spec,
    camera: normalized.camera,
    bytes: unityRes.bytes ?? 0,
    elapsedMs: unityRes.elapsedMs ?? 0,
  };
}

function runUnityCaptureProcess(requestFile, resultFile, { forceBatch = false } = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const live = !forceBatch && detectLiveUnityEditor().live;
    if (live) {
      const isWin = process.platform === 'win32';
      const cmd = isWin ? 'cmd.exe' : 'unity';
      const args = isWin
        ? ['/d', '/s', '/c', 'unity', 'command', '--project-path', UNITY_PROJECT, '--timeout', '300', '--json', 'metro', 'capture_anime_studio', '--request', requestFile]
        : ['command', '--project-path', UNITY_PROJECT, '--timeout', '300', '--json', 'metro', 'capture_anime_studio', '--request', requestFile];

      const proc = spawn(cmd, args, {
        cwd: ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let stdout = '';
      let stderr = '';
      proc.stdout.on('data', d => { stdout += d.toString(); });
      proc.stderr.on('data', d => { stderr += d.toString(); });
      proc.on('error', rejectPromise);
      proc.on('close', code => {
        if (code !== 0) {
          const detail = (stderr || stdout).trim();
          const excerpt = detail.length > 700 ? detail.slice(0, 500) + ' … ' + detail.slice(-200) : detail;
          return rejectPromise(new Error(`Unity Pipeline command failed (exit ${code}): ${excerpt}`));
        }
        try {
          const parsed = JSON.parse(stdout.trim());
          const payload = parsed?.data?.result ?? parsed?.data ?? parsed;
          if (payload?.status === 'failed' || parsed?.success === false) {
            return rejectPromise(new Error(parsed?.error || payload?.error || 'Unity capture reported failure'));
          }
          resolvePromise(payload);
        } catch (err) {
          rejectPromise(new Error(`Could not parse Unity Pipeline JSON output: ${err.message}\n${stdout.slice(-400)}`));
        }
      });
      return;
    }

    const unityExe = findUnityEditorExe();
    if (!unityExe) {
      return rejectPromise(new Error('Unity Editor is not running and Unity.exe could not be located. Open unity/ in Unity Editor or set METRO_UNITY_EDITOR.'));
    }
    // Clear stale unlocked UnityLockfile (if a previous Editor crashed); a live Editor holds an OS lock so unlink fails harmlessly.
    const lockFile = resolve(UNITY_PROJECT, 'Temp', 'UnityLockfile');
    if (existsSync(lockFile)) {
      try { unlinkSync(lockFile); } catch { }
    }
    const logPath = resolve(JOBS_DIR, `batch-${Date.now()}.log`);
    const proc = spawn(unityExe, [
      '-batchmode',
      '-force-d3d11',
      '-quit',
      '-projectPath', UNITY_PROJECT,
      '-executeMethod', 'Metro.Editor.AnimePeopleStudioCapture.CaptureFromFileBatch',
      '-logFile', logPath,
    ], {
      cwd: ROOT,
      env: {
        ...process.env,
        METRO_ANIME_CAPTURE_REQUEST: requestFile,
        METRO_ANIME_CAPTURE_RESULT: resultFile,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    proc.on('error', rejectPromise);
    proc.on('close', code => {
      if (code !== 0) {
        let excerpt = '';
        if (existsSync(logPath)) {
          excerpt = readFileSync(logPath, 'utf8')
            .split(/\r?\n/)
            .filter(l => /Exception|Error|ANIME_STUDIO_CAPTURE|Another Unity/i.test(l))
            .slice(-12)
            .join('\n');
        }
        return rejectPromise(new Error(`Unity batchmode failed (exit ${code}). ${excerpt || 'See ' + logPath}`));
      }
      if (!existsSync(resultFile)) {
        return rejectPromise(new Error(`Unity batchmode finished without writing result file: ${resultFile}`));
      }
      try {
        resolvePromise(JSON.parse(readFileSync(resultFile, 'utf8')));
      } catch (err) {
        rejectPromise(err);
      }
    });
  });
}

// ------------------------------------------------------------------ Serialized live job queue (for Vite API)

const jobs = new Map();
let activeQueue = Promise.resolve();
let jobSeq = 1;

export function getCaptureJob(id) {
  const job = jobs.get(id);
  if (!job) return null;
  if (job.status === 'running' && job.progressPath && existsSync(job.progressPath)) {
    try {
      job.progress = JSON.parse(readFileSync(job.progressPath, 'utf8'));
    } catch {
      // ignore partial reads
    }
  }
  return {
    id: job.id,
    key: job.key,
    status: job.status,
    cached: job.cached,
    progress: job.progress,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    result: job.result,
    error: job.error,
  };
}

export function enqueueCapture(rawPayload) {
  const normalized = normalizeCaptureRequest(rawPayload);
  const key = computeCaptureKey(normalized);
  const force = Boolean(rawPayload?.force);

  if (!force) {
    const cached = readCachedCapture(key);
    if (cached) {
      return {
        id: `cached-${key}`,
        key,
        status: 'done',
        cached: true,
        progress: { current: 1, total: 1, stage: 'done', message: 'Loaded from cache' },
        result: cached,
      };
    }
  }

  // Deduplicate identical in-flight job.
  for (const existing of jobs.values()) {
    if (existing.key === key && (existing.status === 'queued' || existing.status === 'running')) {
      return getCaptureJob(existing.id);
    }
  }

  mkdirSync(JOBS_DIR, { recursive: true });
  const id = `job-${Date.now()}-${jobSeq++}`;
  const progressPath = resolve(JOBS_DIR, `${id}.progress.json`);
  const requestFile = resolve(JOBS_DIR, `${id}.request.json`);
  const resultFile = resolve(JOBS_DIR, `${id}.result.json`);
  const outputPath = outputForKey(key, normalized.mode);

  const job = {
    id,
    key,
    status: 'queued',
    cached: false,
    progressPath,
    progress: { current: 0, total: 1, stage: 'queued', message: 'Queued for Unity URP...' },
    startedAt: new Date().toISOString(),
    finishedAt: null,
    result: null,
    error: null,
  };
  jobs.set(id, job);

  const unityPayload = {
    ...normalized,
    outputPath,
    progressPath,
  };
  writeFileSync(requestFile, JSON.stringify(unityPayload, null, 2));

  activeQueue = activeQueue.then(async () => {
    job.status = 'running';
    job.progress = { current: 0, total: 1, stage: 'starting', message: 'Connecting to Unity URP...' };
    try {
      const unityRes = await runUnityCaptureProcess(requestFile, resultFile, { forceBatch: Boolean(rawPayload?.forceBatch) });
      const meta = decorateResultMeta(key, normalized, unityRes);
      writeFileSync(metaPathForKey(key), JSON.stringify(meta, null, 2));
      job.result = meta;
      job.status = 'done';
      job.progress = { current: 1, total: 1, stage: 'done', message: 'Capture complete' };
      job.finishedAt = new Date().toISOString();
    } catch (err) {
      job.status = 'error';
      job.error = err instanceof Error ? err.message : String(err);
      job.finishedAt = new Date().toISOString();
    } finally {
      for (const tmp of [progressPath, requestFile, resultFile]) {
        try { if (existsSync(tmp)) unlinkSync(tmp); } catch { }
      }
      // Keep job history bounded.
      if (jobs.size > 60) {
        const oldest = jobs.keys().next().value;
        if (oldest && oldest !== id) jobs.delete(oldest);
      }
    }
  });

  return getCaptureJob(id);
}

// ------------------------------------------------------------------ Standalone Batch CLI

function parseCliArgs(argv) {
  const opts = {
    preset: '',
    allAnimations: false,
    allOutfits: false,
    allStaff: false,
    mode: 'video',
    resolution: '2160x2160',
    fps: 30,
    crf: 14,
    msaa: 4,
    body: 'woman',
    city: 'guangzhou',
    action: 'Walk',
    angle: 37,
    equipment: true,
    force: false,
    batch: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--preset') opts.preset = argv[++i];
    else if (a === '--all-animations') opts.allAnimations = true;
    else if (a === '--all-outfits') opts.allOutfits = true;
    else if (a === '--all-staff') opts.allStaff = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--batch') opts.batch = true;
    else if (a === '--no-equipment') opts.equipment = false;
    else if (a === '--mode') opts.mode = argv[++i];
    else if (a === '--resolution') opts.resolution = argv[++i];
    else if (a === '--fps') opts.fps = Number(argv[++i]);
    else if (a === '--crf') opts.crf = Number(argv[++i]);
    else if (a === '--msaa') opts.msaa = Number(argv[++i]);
    else if (a === '--body') opts.body = argv[++i];
    else if (a === '--city') opts.city = argv[++i];
    else if (a === '--action') opts.action = argv[++i];
    else if (a === '--angle') opts.angle = Number(argv[++i]);
  }
  return opts;
}

export function buildShowcasePayloads(manifest, { width = 2160, height = 2160, crf = 14, msaa = 4 } = {}) {
  const payloads = [];
  const seen = new Set();
  const add = raw => {
    const norm = normalizeCaptureRequest(raw);
    const key = computeCaptureKey(norm);
    if (seen.has(key)) return;
    seen.add(key);
    payloads.push(raw);
  };

  const outfitById = new Map(manifest.outfitDefs.map(o => [o.id, o]));
  const dyedColors = manifest.hairColors.filter(c => c.dyed).map(c => c.key);
  const bags = manifest.bags.filter(b => b !== 'none');

  // 1. ALL 36 animations (with equipment ON where applicable) at 4K Square MP4.
  for (const act of ALL_ACTIONS) {
    const isStaffAct = act.group === 'staff';
    const isIncline = act.id.startsWith('Stairs') || act.id.startsWith('Escalator');
    const fps = act.duration <= 4.5 ? 30 : 24;
    const angle = isIncline ? 55 : 37;
    const fov = isIncline ? 36 : (act.equip ? 35 : 32);

    let spec;
    if (isStaffAct) {
      const role = staffRoleForAction(act.id);
      const info = manifest.staffCities.guangzhou?.[role];
      spec = {
        type: 'staff',
        body: 'woman',
        city: 'guangzhou',
        role,
        cutIndex: 6,
        hairColor: 'black',
        hatCompressed: Boolean(info?.hasHat),
      };
    } else {
      const outfit = outfitById.get('cream-navy') ?? manifest.outfitDefs[0];
      spec = {
        type: 'passenger',
        body: 'woman',
        outfitId: outfit.id,
        bagId: outfit.supportsBags ? 'handbag-left' : 'none',
        bagColorHex: outfit.bagColorHex,
        hatCompressed: Boolean(outfit.hasHat),
        cutIndex: 7,
        hairColor: 'black',
      };
    }

    add({
      mode: 'video',
      width,
      height,
      fps,
      crf,
      msaa,
      spec,
      action: act.id,
      handSuffix: '',
      showEquipment: Boolean(act.equip),
      camera: { mode: 'angle', azimuthDeg: angle, fov },
    });
  }

  // 2. ALL 35 passenger outfits across all 4 bodies (woman, man, boy, girl),
  //    showcasing all 7 hair colors, varied hairstyles, and all bags in Walk 4K MP4.
  const bodyOrder = ['woman', 'man', 'girl', 'boy'];
  manifest.outfitDefs.forEach((o, idx) => {
    const eligibleBodies = bodyOrder.filter(b => o.eligible?.[b]);
    const body = eligibleBodies[idx % eligibleBodies.length] ?? eligibleBodies[0];
    const isChild = body === 'boy' || body === 'girl';
    const hairColor = !isChild && idx < dyedColors.length * 2 && idx % 2 === 1
      ? dyedColors[(idx - 1) / 2 % dyedColors.length]
      : 'black';
    const cutIndex = (idx * 3 + 1) % 10;
    const bagId = o.supportsBags ? bags[idx % bags.length] : 'none';
    add({
      mode: 'video',
      width,
      height,
      fps: 30,
      crf,
      msaa,
      spec: {
        type: 'passenger',
        body,
        outfitId: o.id,
        bagId,
        bagColorHex: o.bagColorHex,
        hatCompressed: Boolean(o.hasHat),
        cutIndex,
        hairColor,
      },
      action: 'Walk',
      handSuffix: '',
      showEquipment: false,
      camera: { mode: 'angle', azimuthDeg: 37, fov: 32 },
    });
  });

  // Extra iconic passenger variants (child skirt Sit drape, dyed streetwear trench Idle, man commuter daypack)
  const extraPax = [
    { body: 'girl', outfitId: 'blouse-skirt', bagId: 'purse-left', cutIndex: 4, hairColor: 'black', action: 'Sit', equip: true },
    { body: 'woman', outfitId: 'street-trench', bagId: 'none', cutIndex: 2, hairColor: 'honey-blonde', action: 'Idle', equip: false },
    { body: 'man', outfitId: 'commuter', bagId: 'daypack', cutIndex: 1, hairColor: 'black', action: 'Walk', equip: false },
    { body: 'boy', outfitId: 'street-field', bagId: 'none', cutIndex: 2, hairColor: 'black', action: 'Walk', equip: false },
  ];
  for (const ex of extraPax) {
    const o = outfitById.get(ex.outfitId);
    if (!o) continue;
    add({
      mode: 'video',
      width,
      height,
      fps: ex.action === 'Sit' ? 24 : 30,
      crf,
      msaa,
      spec: {
        type: 'passenger',
        body: ex.body,
        outfitId: o.id,
        bagId: o.supportsBags ? ex.bagId : 'none',
        bagColorHex: o.bagColorHex,
        hatCompressed: Boolean(o.hasHat),
        cutIndex: ex.cutIndex,
        hairColor: ex.hairColor,
      },
      action: ex.action,
      handSuffix: '',
      showEquipment: ex.equip,
      camera: { mode: 'angle', azimuthDeg: 37, fov: 32 },
    });
  }

  // 3. ALL 12 cities + ALL 7 staff occupations (covering both Woman & Man) in Walk 4K MP4.
  manifest.cities.forEach((city, ci) => {
    const role = manifest.staffRoles[ci % manifest.staffRoles.length].key;
    const body = ci % 2 === 0 ? 'woman' : 'man';
    const info = manifest.staffCities[city]?.[role];
    add({
      mode: 'video',
      width,
      height,
      fps: 30,
      crf,
      msaa,
      spec: {
        type: 'staff',
        body,
        city,
        role,
        cutIndex: body === 'woman' ? 6 : 1,
        hairColor: 'black',
        hatCompressed: Boolean(info?.hasHat),
      },
      action: 'Walk',
      handSuffix: '',
      showEquipment: false,
      camera: { mode: 'angle', azimuthDeg: 37, fov: 32 },
    });
  });

  // Also ensure Guangzhou has ALL 7 roles in BOTH Woman and Man Walk 4K MP4.
  for (const r of manifest.staffRoles) {
    const info = manifest.staffCities.guangzhou?.[r.key];
    for (const body of ['woman', 'man']) {
      add({
        mode: 'video',
        width,
        height,
        fps: 30,
        crf,
        msaa,
        spec: {
          type: 'staff',
          body,
          city: 'guangzhou',
          role: r.key,
          cutIndex: body === 'woman' ? 6 : 1,
          hairColor: 'black',
          hatCompressed: Boolean(info?.hasHat),
        },
        action: 'Walk',
        handSuffix: '',
        showEquipment: false,
        camera: { mode: 'angle', azimuthDeg: 37, fov: 32 },
      });
    }
  }

  return payloads;
}

export function buildOrbitShowcasePayloads(manifest, { width = 2160, height = 2160, crf = 14, msaa = 4, orbitSteps = 8 } = {}) {
  const payloads = [];
  const outfitById = new Map(manifest.outfitDefs.map(o => [o.id, o]));
  const addOrbit = (spec, action, { steps = orbitSteps, fps = 30, equip = false, fov = 32 } = {}) => {
    payloads.push({
      mode: 'orbit360',
      orbitSteps: steps,
      width,
      height,
      fps,
      crf,
      msaa,
      spec,
      action,
      handSuffix: '',
      showEquipment: equip,
      camera: { mode: 'angle', azimuthDeg: 0, fov },
    });
  };

  // Canonical passenger models across all 4 bodies (woman, man, boy, girl) + dyed hair + staff
  const cream = outfitById.get('cream-navy');
  const womanSpec = {
    type: 'passenger', body: 'woman', outfitId: 'cream-navy', bagId: 'handbag-left',
    bagColorHex: cream?.bagColorHex ?? '#99744e', hatCompressed: false, cutIndex: 7, hairColor: 'black',
  };
  const trench = outfitById.get('street-trench');
  const dyedWomanSpec = {
    type: 'passenger', body: 'woman', outfitId: 'street-trench', bagId: 'none',
    bagColorHex: trench?.bagColorHex ?? '#ffffff', hatCompressed: false, cutIndex: 2, hairColor: 'honey-blonde',
  };
  const commuter = outfitById.get('commuter');
  const manSpec = {
    type: 'passenger', body: 'man', outfitId: 'commuter', bagId: 'daypack',
    bagColorHex: commuter?.bagColorHex ?? '#c29b54', hatCompressed: false, cutIndex: 1, hairColor: 'black',
  };
  const skirt = outfitById.get('blouse-skirt');
  const girlSpec = {
    type: 'passenger', body: 'girl', outfitId: 'blouse-skirt', bagId: 'purse-left',
    bagColorHex: skirt?.bagColorHex ?? '#65533f', hatCompressed: false, cutIndex: 4, hairColor: 'black',
  };
  const boyField = outfitById.get('street-field');
  const boySpec = {
    type: 'passenger', body: 'boy', outfitId: 'street-field', bagId: 'none',
    bagColorHex: boyField?.bagColorHex ?? '#ffffff', hatCompressed: false, cutIndex: 2, hairColor: 'black',
  };
  const gzSecSpec = {
    type: 'staff', body: 'woman', city: 'guangzhou', role: 'security', cutIndex: 6, hairColor: 'black',
    hatCompressed: Boolean(manifest.staffCities.guangzhou?.security?.hasHat),
  };
  const gzOfficeSpec = {
    type: 'staff', body: 'woman', city: 'guangzhou', role: 'office', cutIndex: 6, hairColor: 'black',
    hatCompressed: Boolean(manifest.staffCities.guangzhou?.office?.hasHat),
  };
  const shDriverSpec = {
    type: 'staff', body: 'woman', city: 'shanghai', role: 'driver', cutIndex: 6, hairColor: 'black',
    hatCompressed: Boolean(manifest.staffCities.shanghai?.driver?.hasHat),
  };

  // 12-angle smooth 360° orbit for the hero Walk clip + 8-angle 360° orbits for all 4 bodies, dyed hair, staff, and key actions
  addOrbit(womanSpec, 'Walk', { steps: 12, fps: 30, equip: false, fov: 32 });
  addOrbit(womanSpec, 'Idle', { steps: 8, fps: 24, equip: false, fov: 32 });
  addOrbit(womanSpec, 'WalkFast', { steps: 8, fps: 30, equip: false, fov: 32 });
  addOrbit(womanSpec, 'StairsUp', { steps: 8, fps: 24, equip: true, fov: 36 });
  addOrbit(womanSpec, 'Sit', { steps: 8, fps: 24, equip: true, fov: 34 });
  addOrbit(dyedWomanSpec, 'Walk', { steps: 8, fps: 30, equip: false, fov: 32 });
  addOrbit(manSpec, 'Walk', { steps: 8, fps: 30, equip: false, fov: 32 });
  addOrbit(girlSpec, 'Walk', { steps: 8, fps: 30, equip: false, fov: 32 });
  addOrbit(boySpec, 'Walk', { steps: 8, fps: 30, equip: false, fov: 32 });
  addOrbit(gzSecSpec, 'Walk', { steps: 8, fps: 30, equip: false, fov: 32 });
  addOrbit(gzOfficeSpec, 'StaffOffice', { steps: 8, fps: 24, equip: true, fov: 34 });
  addOrbit(shDriverSpec, 'Walk', { steps: 8, fps: 30, equip: false, fov: 32 });

  return payloads;
}

async function runCli() {
  const opts = parseCliArgs(process.argv.slice(2));
  const [wStr, hStr] = String(opts.resolution).split('x');
  const width = Number(wStr) || 2160;
  const height = Number(hStr) || width;

  if (!existsSync(MANIFEST_PATH)) {
    throw new Error(`Missing exported anime-people manifest at ${MANIFEST_PATH}. Run npm run sync:anime-people first.`);
  }
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));

  const requestedPayloads = [];
  if (opts.preset === 'orbit360') {
    requestedPayloads.push(...buildOrbitShowcasePayloads(manifest, { width, height, crf: opts.crf, msaa: opts.msaa }));
  } else if (opts.preset === 'showcase') {
    requestedPayloads.push(...buildShowcasePayloads(manifest, { width, height, crf: opts.crf, msaa: opts.msaa }));
  } else if (opts.allAnimations) {
    for (const act of ALL_ACTIONS) {
      const isStaffAct = act.group === 'staff';
      const spec = isStaffAct
        ? { type: 'staff', body: 'woman', city: opts.city, role: staffRoleForAction(act.id), cutIndex: 6, hairColor: 'black' }
        : { type: 'passenger', body: opts.body, outfitId: 'cream-navy', bagId: 'handbag-left', cutIndex: 7, hairColor: 'black' };
      const sampleTime = act.seated ? 4.5 : act.duration * 0.35;
      requestedPayloads.push({
        mode: opts.mode,
        width,
        height,
        fps: opts.fps,
        crf: opts.crf,
        msaa: opts.msaa,
        spec,
        action: act.id,
        handSuffix: '',
        showEquipment: opts.equipment,
        sampleTime,
        camera: { mode: 'angle', azimuthDeg: opts.angle, fov: 32 },
      });
    }
  } else if (opts.allOutfits) {
    const eligible = manifest.outfitDefs.filter(o => o.eligible?.[opts.body]);
    for (const o of eligible) {
      requestedPayloads.push({
        mode: opts.mode,
        width,
        height,
        fps: opts.fps,
        crf: opts.crf,
        msaa: opts.msaa,
        spec: {
          type: 'passenger',
          body: opts.body,
          outfitId: o.id,
          bagId: o.supportsBags ? 'handbag-left' : 'none',
          bagColorHex: o.bagColorHex,
          hatCompressed: Boolean(o.hasHat),
          cutIndex: 7,
          hairColor: 'black',
        },
        action: opts.action,
        handSuffix: '',
        showEquipment: opts.equipment,
        sampleTime: 0.28,
        camera: { mode: 'angle', azimuthDeg: opts.angle, fov: 32 },
      });
    }
  } else if (opts.allStaff) {
    const cities = opts.city === 'all' ? manifest.cities : [opts.city];
    for (const city of cities) {
      for (const role of manifest.staffRoles) {
        const info = manifest.staffCities[city]?.[role.key];
        for (const body of ['woman', 'man']) {
          requestedPayloads.push({
            mode: opts.mode,
            width,
            height,
            fps: opts.fps,
            crf: opts.crf,
            msaa: opts.msaa,
            spec: {
              type: 'staff',
              body,
              city,
              role: role.key,
              cutIndex: body === 'woman' ? 6 : 1,
              hairColor: 'black',
              hatCompressed: Boolean(info?.hasHat),
            },
            action: opts.action,
            handSuffix: '',
            showEquipment: opts.equipment,
            sampleTime: 0.28,
            camera: { mode: 'angle', azimuthDeg: opts.angle, fov: 32 },
          });
        }
      }
    }
  } else {
    const act = getActionById(opts.action);
    requestedPayloads.push({
      mode: opts.mode,
      width,
      height,
      fps: opts.fps,
      crf: opts.crf,
      msaa: opts.msaa,
      spec: { type: 'passenger', body: opts.body, outfitId: 'cream-navy', bagId: 'handbag-left', cutIndex: 7, hairColor: 'black' },
      action: act.id,
      handSuffix: '',
      showEquipment: opts.equipment,
      sampleTime: act.duration * 0.3,
      camera: { mode: 'angle', azimuthDeg: opts.angle, fov: 32 },
    });
  }

  mkdirSync(JOBS_DIR, { recursive: true });
  const pendingJobs = [];
  let skipped = 0;
  for (const raw of requestedPayloads) {
    const normalized = normalizeCaptureRequest(raw);
    const key = computeCaptureKey(normalized);
    if (!opts.force && readCachedCapture(key)) {
      skipped++;
      continue;
    }
    const outPath = outputForKey(key, normalized.mode);
    // Recover valid pre-rendered MP4/PNG if a previous batch wrote the media file before indexing .meta.json
    const isMulti = normalized.mode === 'turnaround' || normalized.mode === 'orbit360' || normalized.mode === 'orbit360-still';
    if (!opts.force && !isMulti && existsSync(outPath) && statSync(outPath).size > 16384) {
      const recovered = decorateResultMeta(key, normalized, {
        width: normalized.width,
        height: normalized.height,
        msaa: normalized.msaa,
        fps: normalized.fps,
        bytes: statSync(outPath).size,
        duration: getActionById(normalized.action).duration,
        loop: getActionById(normalized.action).loop,
      });
      writeFileSync(metaPathForKey(key), JSON.stringify(recovered, null, 2));
      skipped++;
      continue;
    }
    const metaBase = decorateResultMeta(key, normalized, {
      width: normalized.width,
      height: normalized.height,
      msaa: normalized.msaa,
      fps: normalized.fps,
    });
    pendingJobs.push({
      key,
      normalized,
      unityJob: {
        ...normalized,
        outputPath: outPath,
        metaPath: metaPathForKey(key),
        metaBase,
      },
    });
  }

  console.log(`[capture:anime-unity] Total=${requestedPayloads.length} Cached=${skipped} ToRender=${pendingJobs.length} (${width}x${height}, mode=${opts.mode})`);
  if (pendingJobs.length === 0) {
    console.log('[capture:anime-unity] Everything is already cached! Use --force to re-render.');
    return;
  }

  // If Unity Editor is closed (batchmode), run all pending items in one single Unity launch
  // (reusing the pooled RenderTextures across the entire batch). If live Editor is open, use small
  // chunks so no single Pipeline command runs too long.
  const useLive = !opts.batch && detectLiveUnityEditor().live;
  const chunkSize = useLive ? 6 : pendingJobs.length;
  let rendered = 0;
  const started = Date.now();
  for (let offset = 0; offset < pendingJobs.length; offset += chunkSize) {
    const slice = pendingJobs.slice(offset, offset + chunkSize);
    const batchReqFile = resolve(JOBS_DIR, `cli-batch-${Date.now()}-${offset}.request.json`);
    const batchResFile = resolve(JOBS_DIR, `cli-batch-${Date.now()}-${offset}.result.json`);
    writeFileSync(batchReqFile, JSON.stringify({ jobs: slice.map(j => j.unityJob) }, null, 2));
    try {
      const res = await runUnityCaptureProcess(batchReqFile, batchResFile, { forceBatch: opts.batch });
      const results = res.results || [res];
      for (let i = 0; i < slice.length; i++) {
        const { key, normalized } = slice[i];
        const meta = decorateResultMeta(key, normalized, results[i]);
        writeFileSync(metaPathForKey(key), JSON.stringify(meta, null, 2));
      }
      rendered += slice.length;
      console.log(`[capture:anime-unity] Progress ${rendered}/${pendingJobs.length} (${((Date.now() - started) / 1000).toFixed(1)}s elapsed)`);
    } finally {
      for (const f of [batchReqFile, batchResFile]) {
        try { if (existsSync(f)) unlinkSync(f); } catch { }
      }
    }
  }
  console.log(`[capture:anime-unity] Done! Captured ${rendered} items into ${CACHE_ROOT} in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
}

function staffRoleForAction(actionId) {
  switch (actionId) {
    case 'StaffScreeningDesk':
    case 'StaffScanner':
    case 'StaffDetector': return 'security';
    case 'StaffTicketBooth':
    case 'StaffHelpDesk': return 'ticketing';
    case 'StaffDriver':
    case 'StaffExpressDriver': return 'driver';
    case 'StaffCheckout':
    case 'StaffCounter': return 'store';
    case 'StaffCabinet':
    case 'StaffInspection': return 'mechanic';
    case 'StaffBin': return 'cleaner';
    default: return 'office';
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch(err => {
    console.error('[capture:anime-unity] FAILED:', err.message);
    process.exit(1);
  });
}
