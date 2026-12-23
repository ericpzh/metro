#!/usr/bin/env node
// One-command Unity -> Web sync pipeline for the modular anime-people library.
// Updates BOTH the model lab (`model/public/anime-people/`, http://localhost:5175/)
// AND the web game crowd pack (`game/public/anime-crowd/` + `game/src/assets/anime-crowd-meta.ts`,
// http://localhost:5174/).
//
// Usage:
//   npm run sync:anime-people
//   npm run sync:anime-people -- --rebuild-unity   # also rebakes Unity Resources/AnimePeople/ first
//   npm run sync:anime-people -- --skip-compare    # skip re-rendering the 24 1024px URP comparison snapshots
//   npm run sync:anime-people -- --skip-game-bake  # skip baking game/public/anime-crowd/
//   npm run sync:anime-people -- --skip-build      # skip `npm run build:model`
//   npm run sync:anime-people -- --batch           # force Unity batchmode instead of live Editor
//
// Automatically uses the live Unity Editor via Pipeline (`metro-editor.ps1 compile` + `unity command`)
// whenever an Editor is open on `unity/`, otherwise launches Unity batchmode once for the full export.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const UNITY_PROJECT = resolve(ROOT, 'unity');
const LOG_DIR = resolve(ROOT, '.preview', 'unity');
const args = new Set(process.argv.slice(2));

const rebuildUnity = args.has('--rebuild-unity');
const skipCompare = args.has('--skip-compare');
const skipGameBake = args.has('--skip-game-bake');
const skipBuild = args.has('--skip-build');
const forceBatch = args.has('--batch');

function run(cmd, cmdArgs, opts = {}) {
  const res = spawnSync(cmd, cmdArgs, {
    cwd: ROOT,
    stdio: 'inherit',
    windowsHide: true,
    ...opts,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${cmdArgs.join(' ')}`);
  }
}

function runUnityCli(cliArgs) {
  if (process.platform === 'win32') {
    run('cmd.exe', ['/d', '/s', '/c', 'unity', ...cliArgs]);
  } else {
    run('unity', cliArgs);
  }
}

function findUnityEditorExe() {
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
  throw new Error(`Could not locate Unity Editor ${version}. Set METRO_UNITY_EDITOR to Unity.exe.`);
}

function detectLiveEditor() {
  if (forceBatch) return false;
  if (existsSync(resolve(UNITY_PROJECT, 'Temp', 'UnityLockfile'))) return true;
  const res = process.platform === 'win32'
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'unity', 'status', '--project-path', UNITY_PROJECT, '--json'], {
        cwd: ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 10000,
        windowsHide: true,
      })
    : spawnSync('unity', ['status', '--project-path', UNITY_PROJECT, '--json'], {
        cwd: ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 10000,
        windowsHide: true,
      });
  try {
    const parsed = JSON.parse(res.stdout || '{}');
    const instances = parsed?.data?.instances ?? [];
    return instances.length > 0;
  } catch {
    return false;
  }
}

console.log(`[sync:anime-people] rebuildUnity=${rebuildUnity} skipCompare=${skipCompare} skipGameBake=${skipGameBake} skipBuild=${skipBuild}`);

if (detectLiveEditor()) {
  console.log('[sync:anime-people] Live Unity Editor detected — compiling & syncing via Pipeline CLI...');
  if (process.platform === 'win32') {
    run('powershell', [
      '-ExecutionPolicy', 'Bypass',
      '-File', resolve(UNITY_PROJECT, 'scripts', 'metro-editor.ps1'),
      'compile',
    ]);
  }
  if (rebuildUnity) {
    runUnityCli(['command', '--project-path', UNITY_PROJECT, '--timeout', '300', 'metro', 'build_anime_people']);
  }
  runUnityCli(['command', '--project-path', UNITY_PROJECT, '--timeout', '180', 'metro', 'export_anime_people_web']);
  if (!skipCompare) {
    runUnityCli(['command', '--project-path', UNITY_PROJECT, '--timeout', '180', 'metro', 'export_anime_compare_snapshots']);
  }
} else {
  const unityExe = findUnityEditorExe();
  mkdirSync(LOG_DIR, { recursive: true });
  const logFile = resolve(LOG_DIR, 'sync-anime-people-web.log');
  const method = rebuildUnity
    ? (skipCompare ? 'Metro.Editor.AnimePeopleLibraryBuilder.BuildAll' : 'Metro.Editor.AnimePeopleWebExporter.RebuildAndExportAllBatch')
    : (skipCompare ? 'Metro.Editor.AnimePeopleWebExporter.ExportBatch' : 'Metro.Editor.AnimePeopleWebExporter.ExportAllAndCompareBatch');

  const unityArgs = ['-batchmode', '-quit', '-projectPath', UNITY_PROJECT, '-executeMethod', method, '-logFile', logFile];
  if (skipCompare) {
    unityArgs.splice(1, 0, '-nographics');
  } else if (process.platform === 'win32') {
    unityArgs.splice(1, 0, '-force-d3d11');
  }

  console.log(`[sync:anime-people] Running Unity batchmode (${method})...`);
  const res = spawnSync(unityExe, unityArgs, { cwd: ROOT, stdio: 'inherit', windowsHide: true });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    console.error(`[sync:anime-people] Unity batchmode failed (exit ${res.status}). Log: ${logFile}`);
    if (existsSync(logFile)) {
      const lines = readFileSync(logFile, 'utf8').split(/\r?\n/);
      const interesting = lines.filter(l => /error CS|Exception:|ANIME_PEOPLE|ANIME_COMPARE|Another Unity/i.test(l)).slice(-20);
      if (interesting.length) console.error(interesting.join('\n'));
    }
    process.exit(res.status || 1);
  }
  if (rebuildUnity && skipCompare) {
    const exportArgs = ['-batchmode', '-nographics', '-quit', '-projectPath', UNITY_PROJECT, '-executeMethod', 'Metro.Editor.AnimePeopleWebExporter.ExportBatch', '-logFile', logFile];
    run(unityExe, exportArgs);
  }
  if (existsSync(logFile)) {
    const lines = readFileSync(logFile, 'utf8').split(/\r?\n/);
    for (const line of lines.filter(l => /ANIME_PEOPLE_LIBRARY_OK|ANIME_PEOPLE_WEB_EXPORT_OK|ANIME_COMPARE_SNAPSHOTS_OK/.test(l))) {
      console.log('[sync:anime-people]', line.trim());
    }
  }
}

if (!skipGameBake) {
  console.log('[sync:anime-people] Baking web game crowd pack (game/public/anime-crowd/ + anime-crowd-meta.json)...');
  run(process.execPath, [resolve(ROOT, 'tools', 'bake-anime-game-pack.mjs')]);
}

console.log('[sync:anime-people] Running anime-people unit & integrity tests...');
run(process.execPath, ['--test', resolve(ROOT, 'model', 'test', 'anime-people.test.mjs')]);

if (!skipBuild) {
  console.log('[sync:anime-people] Building model/...');
  if (process.platform === 'win32') {
    run('cmd.exe', ['/d', '/s', '/c', 'npm', '--prefix', 'model', 'run', 'build']);
  } else {
    run('npm', ['--prefix', 'model', 'run', 'build']);
  }
}

console.log('[sync:anime-people] Done! Model lab: http://localhost:5175/anime-people & /anime-compare | Game: http://localhost:5174/');
