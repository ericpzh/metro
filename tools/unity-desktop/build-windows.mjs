// Isolated Windows Standalone (.exe) builder for Station Designer.
//
// Syncs unity/ into .preview/unity/win-workspace/project (leaving the live
// Unity Editor untouched), rebuilds MetroEditorWebView
// and game/dist-unity-ui, switches the isolated workspace to Win64, and builds
// MetroStation.exe via unity/scripts/metro-unity.ps1 build-windows.
import { spawn, spawnSync } from 'node:child_process'
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { packWindowsExe } from './pack-windows-exe.mjs'
import { packWindowsMsix } from './pack-windows-msix.mjs'
import { packWindowsSteam } from './pack-windows-steam.mjs'
import { createBuildProgress, createUnityLogTailer } from './build-progress.mjs'

const repo = resolve(import.meta.dirname, '../..')
const unityDir = join(repo, 'unity')
const workspace = join(repo, '.preview/unity/win-workspace')
const projectDir = join(workspace, 'project')

const args = process.argv.slice(2)
let configuration = 'Release'
let outDir = ''
let buildMsix = false
let buildSteam = false
let noBundle = false
let version = ''
let msixIdentity = ''
let devSign = false
let steamConfig = ''
let steamAppId = ''
let steamDepotId = ''
let steamSetLive = ''
let steamDescription = ''
let steamSdkPath = ''
let steamRequireRestart = false
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--configuration' && i + 1 < args.length) configuration = args[++i]
  else if (args[i] === '--out' && i + 1 < args.length) outDir = resolve(repo, args[++i])
  else if (args[i] === '--msix') buildMsix = true
  else if (args[i] === '--steam') buildSteam = true
  else if (args[i] === '--no-bundle') noBundle = true
  else if (args[i] === '--version' && i + 1 < args.length) version = args[++i]
  else if (args[i] === '--identity' && i + 1 < args.length) msixIdentity = args[++i]
  else if (args[i] === '--dev-sign') devSign = true
  else if (args[i] === '--steam-config' && i + 1 < args.length) steamConfig = args[++i]
  else if (args[i] === '--steam-sdk' && i + 1 < args.length) steamSdkPath = args[++i]
  else if (args[i] === '--app-id' && i + 1 < args.length) steamAppId = args[++i]
  else if (args[i] === '--depot-id' && i + 1 < args.length) steamDepotId = args[++i]
  else if (args[i] === '--set-live' && i + 1 < args.length) steamSetLive = args[++i]
  else if (args[i] === '--description' && i + 1 < args.length) steamDescription = args[++i]
  else if (args[i] === '--require-steam-restart') steamRequireRestart = true
  else if (args[i] === '--help' || args[i] === '-h') {
    console.log('Usage: node tools/unity-desktop/build-windows.mjs [--configuration Release|Development] [--out .preview/unity/<dir>] [--msix [--version 1.0.0.0] [--identity <json>] [--dev-sign]] [--steam [--version 0.1.0] [--steam-config <json>] [--app-id <id> --depot-id <id>] [--set-live <branch>] [--require-steam-restart]] [--no-bundle]')
    process.exit(0)
  }
}
if (buildMsix && buildSteam) {
  throw new Error('Cannot combine --msix and --steam in the same invocation.')
}
// Public store builds (Microsoft Store MSIX & Steam depot) skip the portable SFX wrapper.
if (buildMsix || buildSteam) {
  noBundle = true
}

if (!outDir) {
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 17)
  outDir = join(workspace, 'builds', `build-${stamp}`)
}

let activeChild = null
let shuttingDown = false

function killProcessTree(pid) {
  if (!pid) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true })
  } else {
    try { process.kill(-pid, 'SIGTERM') } catch {
      try { process.kill(pid, 'SIGTERM') } catch {}
    }
  }
}

function stopWorkspaceUnityProcesses() {
  if (process.platform === 'win32') {
    const winDir = projectDir.replace(/\//g, '\\').replace(/'/g, "''")
    const posixDir = projectDir.replace(/\\/g, '/').replace(/'/g, "''")
    const ps = [
      `$w = '${winDir}'`,
      `$p = '${posixDir}'`,
      "Get-CimInstance Win32_Process -Filter 'Name = \"Unity.exe\"' -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -and ($_.CommandLine.IndexOf($w, [StringComparison]::OrdinalIgnoreCase) -ge 0 -or $_.CommandLine.IndexOf($p, [StringComparison]::OrdinalIgnoreCase) -ge 0) } | ForEach-Object { taskkill /T /F /PID $_.ProcessId | Out-Null }",
    ].join('; ')
    spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { stdio: 'ignore', windowsHide: true })
  }
  const lockFile = join(projectDir, 'Temp/UnityLockfile')
  try {
    if (existsSync(lockFile)) rmSync(lockFile, { force: true })
  } catch {
    // Ignore if another unrelated process still holds it.
  }
}

function clearStaleWorkspaceLock() {
  const lockFile = join(projectDir, 'Temp/UnityLockfile')
  if (!existsSync(lockFile)) return
  let held = false
  try {
    const fd = openSync(lockFile, 'r+')
    closeSync(fd)
  } catch (err) {
    if (err && (err.code === 'ENOENT')) return
    held = true
  }
  if (held) {
    console.log(`[unity-win] Stopping lingering isolated workspace Unity process(es) and removing lockfile: ${lockFile}`)
    stopWorkspaceUnityProcesses()
  } else {
    console.log(`[unity-win] Removing stale unheld workspace lockfile: ${lockFile}`)
    rmSync(lockFile, { force: true })
  }
  if (existsSync(lockFile)) {
    throw new Error(`Could not remove isolated workspace lockfile: ${lockFile}`)
  }
}

const progress = createBuildProgress({ totalSteps: 5 })

function handleInterrupt(signal) {
  if (shuttingDown) return
  shuttingDown = true
  progress.stop()
  console.log(`\n[unity-win] Interrupted (${signal}); stopping child build processes and releasing workspace lock...`)
  if (activeChild?.pid) {
    killProcessTree(activeChild.pid)
    activeChild = null
  }
  stopWorkspaceUnityProcesses()
  const code = signal === 'SIGINT' ? 130 : signal === 'SIGTERM' ? 143 : 129
  process.exit(code)
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => handleInterrupt(sig))
}

function run(cmd, cmdArgs, label, opts = {}) {
  if (!opts.quiet) console.log(`[unity-win] ${label}...`)
  const { quiet: _quiet, ...spawnOpts } = opts
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(cmd, cmdArgs, {
      cwd: repo,
      stdio: 'inherit',
      shell: false,
      detached: process.platform !== 'win32',
      ...spawnOpts,
    })
    let capturedOut = ''
    let capturedErr = ''
    child.stdout?.on('data', (chunk) => {
      capturedOut += chunk.toString('utf8')
      if (capturedOut.length > 16384) capturedOut = capturedOut.slice(-16384)
    })
    child.stderr?.on('data', (chunk) => {
      capturedErr += chunk.toString('utf8')
      if (capturedErr.length > 16384) capturedErr = capturedErr.slice(-16384)
    })
    activeChild = child
    child.on('error', (err) => {
      if (activeChild === child) activeChild = null
      rejectPromise(err)
    })
    child.on('close', (code, signal) => {
      if (activeChild === child) activeChild = null
      if (shuttingDown) return
      if (signal) return rejectPromise(new Error(`${label} terminated by ${signal}`))
      if ((code ?? 1) !== 0) {
        const tail = [capturedOut.trim(), capturedErr.trim()].filter(Boolean).join('\n')
        return rejectPromise(new Error(`${label} failed with exit code ${code}${tail ? `\n${tail}` : ''}`))
      }
      resolvePromise()
    })
  })
}

function robocopy(src, dst, flags) {
  mkdirSync(dst, { recursive: true })
  const res = spawnSync('robocopy', [src, dst, ...flags, '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/R:2', '/W:1'], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  })
  if (res.error) throw res.error
  if ((res.status ?? 16) >= 8) {
    throw new Error(`robocopy failed (${res.status}) copying ${src} -> ${dst}\n${res.stdout}\n${res.stderr}`)
  }
}

function resolveUnityEditor() {
  if (process.env.METRO_UNITY_EDITOR) return process.env.METRO_UNITY_EDITOR
  const pv = readFileSync(join(unityDir, 'ProjectSettings/ProjectVersion.txt'), 'utf8')
  const match = pv.match(/^m_EditorVersion:\s*(\S+)/m)
  if (!match) throw new Error('Could not read m_EditorVersion from unity/ProjectSettings/ProjectVersion.txt')
  return `C:/Program Files/Unity/Hub/Editor/${match[1]}/Editor/Unity.exe`
}

// 1. Rebuild WebView2 host + React UI bundle so StreamingAssets/MetroUi is always fresh.
progress.setStage(1, 'Building MetroEditorWebView.exe', 0)
await run('dotnet', ['build', join(repo, 'tools/unity-editor-ui/MetroEditorWebView.csproj'), '-c', 'Release'], 'Building MetroEditorWebView.exe')
progress.setStage(2, 'Building React UI bundle', 3)
if (process.platform === 'win32') {
  await run('cmd.exe', ['/d', '/s', '/c', 'npm --prefix game run build:unity-ui'], 'Building React UI bundle (game/dist-unity-ui)')
} else {
  await run('npm', ['--prefix', 'game', 'run', 'build:unity-ui'], 'Building React UI bundle (game/dist-unity-ui)')
}

// 2. Sync unity/ sources into isolated .preview/unity/win-workspace/project.
progress.setStage(3, 'Syncing Unity project sources', 6)
mkdirSync(projectDir, { recursive: true })
for (const sub of ['Assets', 'Packages', 'ProjectSettings', 'asset-recipes']) {
  const src = join(unityDir, sub)
  if (existsSync(src)) robocopy(src, join(projectDir, sub), ['/MIR', '/MT:16'])
}
// StandaloneWindows64 BuildPipeline flips UnityConnectSettings m_Enabled 0 -> 1 inside
// the project copy; pre-normalize it in the isolated workspace so provenance matches.
const connectAsset = join(projectDir, 'ProjectSettings/UnityConnectSettings.asset')
if (existsSync(connectAsset)) {
  const text = readFileSync(connectAsset, 'utf8')
  const normalized = text.replace(/^(\s*m_Enabled:\s*)0\b/m, '$11')
  if (normalized !== text) writeFileSync(connectAsset, normalized, 'utf8')
}
// Configure the isolated Windows player as a resizable 1600x900 windowed app named "Station Designer"
// by Erikaze without modifying unity/ProjectSettings/ProjectSettings.asset in Git.
const playerSettingsAsset = join(projectDir, 'ProjectSettings/ProjectSettings.asset')
if (existsSync(playerSettingsAsset)) {
  const text = readFileSync(playerSettingsAsset, 'utf8')
  let patched = text
    .replace(/^(\s*companyName:\s*).*$/m, '$1Erikaze')
    .replace(/^(\s*productName:\s*).*$/m, '$1Station Designer')
    .replace(/^(\s*defaultScreenWidth:\s*)\d+/m, '$11600')
    .replace(/^(\s*defaultScreenHeight:\s*)\d+/m, '$1900')
    .replace(/^(\s*resizableWindow:\s*)\d+/m, '$11')
    .replace(/^(\s*fullscreenMode:\s*)\d+/m, '$13')
  if (version) {
    patched = patched.replace(/^(\s*bundleVersion:\s*).*$/m, `$1${version}`)
  }
  if (patched !== text) writeFileSync(playerSettingsAsset, patched, 'utf8')
}
if (!existsSync(join(projectDir, 'Library')) && existsSync(join(unityDir, 'Library'))) {
  console.log('[unity-win] Seeding Library cache from unity/Library...')
  robocopy(join(unityDir, 'Library'), join(projectDir, 'Library'), ['/E', '/MT:16'])
}

// 3. Ensure Win64 build target and scene are committed before metro-unity.ps1 snapshots inputs.
clearStaleWorkspaceLock()
const editorExe = resolveUnityEditor()
const targetMarker = join(workspace, 'target-win64.txt')
const needsBootstrap = !existsSync(join(projectDir, 'Assets/StationDesigner/Scenes/StationGameLocal.unity'))
  || !existsSync(join(projectDir, 'Assets/StationDesigner/Generated/RuntimeCatalogue.asset'))
if (needsBootstrap || !existsSync(targetMarker)) {
  const prepLog = join(workspace, 'prepare-win64.log')
  const prepArgs = ['-batchmode', '-nographics', '-quit', '-projectPath', projectDir, '-buildTarget', 'Win64', '-logFile', prepLog]
  if (needsBootstrap) {
    prepArgs.push('-executeMethod', 'Metro.Editor.StationGameScene.Generate')
    await run(editorExe, prepArgs, 'Bootstrapping StationGameLocal on Win64')
  } else {
    await run(editorExe, prepArgs, 'Switching isolated workspace target to Win64')
  }
  writeFileSync(targetMarker, new Date().toISOString())
}

// 4. Build MetroStation.exe via metro-unity.ps1 build-windows (provenance-verified).
clearStaleWorkspaceLock()
const buildWinArgs = [
  '-NoProfile', '-ExecutionPolicy', 'Bypass',
  '-File', join(repo, 'unity/scripts/metro-unity.ps1'),
  'build-windows',
  '-Configuration', configuration,
  '-Scene', 'StationGameLocal',
  '-ProjectPath', projectDir,
  '-OutputDirectory', outDir,
]
const unityBuildLog = join(outDir, `build-windows-EditMode-${configuration}.log`)
progress.setStage(4, `Building MetroStation.exe (${configuration})`, 10, 'starting Unity')
const logTailer = createUnityLogTailer(unityBuildLog, ({ fraction, detail }) => {
  progress.update(10 + fraction * 75, detail)
})
try {
  await run('powershell', buildWinArgs, `Building MetroStation.exe (${configuration})`, { stdio: ['ignore', 'pipe', 'pipe'], quiet: true })
} catch (err) {
  logTailer.close()
  progress.stop()
  throw err
} finally {
  logTailer.close()
}

progress.setStage(5, buildMsix ? 'Packaging MSIX' : buildSteam ? 'Packaging Steam depot' : noBundle ? 'Finalizing raw player' : 'Packaging StationDesigner.exe', 86)

const playerDir = join(outDir, `windows-${configuration}`)
const exePath = join(playerDir, 'MetroStation.exe')
const webViewExe = join(playerDir, 'MetroStation_Data/StreamingAssets/MetroUi/bin/MetroEditorWebView.exe')
const uiManifest = join(playerDir, 'MetroStation_Data/StreamingAssets/MetroUi/ui/.vite/manifest.json')
if (!existsSync(exePath)) throw new Error(`Missing built player: ${exePath}`)
if (!existsSync(webViewExe) || !existsSync(uiManifest)) {
  throw new Error(`Missing staged StreamingAssets/MetroUi in ${playerDir}`)
}

if (buildMsix) {
  const res = await packWindowsMsix(repo, playerDir, '', {
    version: version || undefined,
    identityPath: msixIdentity || undefined,
    devSign,
  })
  const latestMsix = join(repo, '.preview/unity/StationDesigner.msix')
  if (res.outputMsix !== latestMsix) copyFileSync(res.outputMsix, latestMsix)
  progress.finish('MSIX ready')
  console.log(`\n[unity-win] Microsoft Store MSIX ready: ${res.outputMsix}`)
  console.log(`[unity-win] Latest copy:                ${latestMsix}`)
  if (res.devSigned) {
    console.log(`[unity-win] Dev-signed sideload copy:   ${res.devSigned.signedMsix}`)
  }
} else if (buildSteam) {
  const res = await packWindowsSteam(repo, playerDir, '', {
    configPath: steamConfig || undefined,
    steamSdkPath: steamSdkPath || undefined,
    appId: steamAppId || undefined,
    depotId: steamDepotId || undefined,
    setLive: steamSetLive || undefined,
    description: steamDescription || undefined,
    requireSteamRestart: steamRequireRestart || undefined,
    version: version || '0.1.0',
  })
  progress.finish('Steam depot ready')
  console.log(`\n[unity-win] Steam depot ready:     ${res.depotDir}`)
  console.log(`[unity-win] Launch executable:     "${join(res.depotDir, 'MetroStation.exe')}"`)
  console.log(`[unity-win] Steamworks SDK DLL:    ${res.steamSdk ? `bundled (${res.steamSdk.source})` : 'not bundled (DRM-free)'}`)
  console.log(`[unity-win] Steam Cloud Auto-Cloud: WinAppDataLocalLow/Erikaze/Station Designer (*.metro.json)`)
  if (res.vdf) {
    console.log(`[unity-win] SteamPipe App VDF:     ${res.vdf.appVdf}`)
    console.log(`[unity-win] Upload via SteamCMD:   "${res.steamCmdPath}" +login <account> +run_app_build "${res.vdf.appVdf}" +quit`)
  } else {
    console.log('[unity-win] Tip: create steam/steam-config.local.json (see steam/steam-config.example.json) or pass --app-id <id> --depot-id <id> to also generate SteamPipe VDF scripts.')
  }
} else if (!noBundle) {
  // 5. Pack everything (UnityPlayer.dll, Data, self-contained MetroEditorWebView, UI, audio)
  // into ONE standalone single-file StationDesigner.exe.
  const bundledExe = join(outDir, 'StationDesigner.exe')
  await packWindowsExe(repo, playerDir, bundledExe)
  const latestExe = join(repo, '.preview/unity/StationDesigner.exe')
  copyFileSync(bundledExe, latestExe)
  if (process.platform === 'win32') {
    spawnSync('icacls', [latestExe, '/setintegritylevel', 'Medium'], { windowsHide: true })
  }

  progress.finish(`StationDesigner.exe ready`)
  console.log(`\n[unity-win] Single-file standalone executable ready: ${latestExe}`)
  console.log(`[unity-win] Archived copy: ${bundledExe}`)
  console.log(`[unity-win] Run game:      "${latestExe}"`)
  console.log(`[unity-win] Run benchmark: "${latestExe}" -benchmark`)
} else {
  const stagedWebViewBin = join(playerDir, 'MetroStation_Data/StreamingAssets/MetroUi/bin')
  rmSync(stagedWebViewBin, { recursive: true, force: true })
  await run('dotnet', [
    'publish',
    join(repo, 'tools/unity-editor-ui/MetroEditorWebView.csproj'),
    '-c', 'Release',
    '-r', 'win-x64',
    '--self-contained', 'true',
    '-p:DebugType=none',
    '-p:DebugSymbols=false',
    '-o', stagedWebViewBin,
  ], 'Publishing self-contained MetroEditorWebView.exe into raw Windows player')
  if (process.platform === 'win32') {
    for (const exe of [exePath, webViewExe]) {
      if (existsSync(exe)) {
        spawnSync('icacls', [exe, '/setintegritylevel', 'Medium'], { windowsHide: true })
      }
    }
  }
  progress.finish('Raw Windows player ready')
  console.log(`\n[unity-win] Raw Windows player ready: ${playerDir}`)
}
