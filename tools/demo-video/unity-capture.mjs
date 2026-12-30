// Deterministic offline Unity 6 (.exe) capture client & scene choreography for Station Designer.
// Drives MetroStation.exe (-metroVideoPort <port> -metroSimSync) over loopback JSON-RPC and
// writes locked-FPS H.264 takes directly via Unity's offscreen RenderTexture -> FFmpeg pipe.
import { execFileSync, spawn } from 'node:child_process'
import { createConnection, createServer } from 'node:net'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { serialize } from '../../game/src/persistence/save.ts'
import { ui } from '../../web/src/i18n.js'
import { stageDocument } from './fixtures.mjs'
import {
  authoredState,
  authoredCamera,
  emptyAuthoredState,
  authoredFrameSteps,
  authoredWallRuns,
  authoredSteps,
  authoredSchedule,
  authoredLabel,
  modulePalette,
  validateAuthoredReplay,
} from './authored-layout.mjs'
import { exportDemoSave } from './save.mjs'

const zooDemo = JSON.parse(readFileSync(resolve('game/src/data/demo-station.json'), 'utf8'))
const tanweiDemo = JSON.parse(readFileSync(resolve('game/src/data/tanwei-station.json'), 'utf8'))

const cinematicUiCss = `
body[data-video-locale="zh"] .stationNameEnglish { display:none!important }
body[data-video-locale] .bottombar>.metric:nth-last-child(2) { display:none!important }
body[data-video-cube] .viewNavShell { transform:scale(1.7);transform-origin:top right;z-index:8;transition:none!important }
body[data-video-locale] .viewOrthoBtn { display:none!important }
`

const platformFlyPath = { x: -13.55, fromY: -54, toY: 12, z: -6.8, lookX: -17.8, lookAhead: 18, minX: -15, maxX: -5 }
const concourseFlyPath = { x: 11.7, fromY: -92, toY: -39, z: -1.8, lookX: 11.7, lookAhead: 18, minX: 0, maxX: 25 }
const sectionCfg = { anchor: [50, -120, -8], from: 0, to: 98, target: [55, -83, -7], camera: [6, -200, 42] }

async function findFreePort() {
  return new Promise((ok, bad) => {
    const srv = createServer()
    srv.once('error', bad)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(err => (err ? bad(err) : ok(port)))
    })
  })
}

export function resolveUnityExe(explicitPath = '') {
  if (explicitPath) {
    const full = resolve(explicitPath)
    if (!existsSync(full)) throw new Error(`Unity executable not found: ${full}`)
    return full
  }
  const candidates = [
    resolve('.preview/unity/video-player/windows-Release/MetroStation.exe'),
    resolve('.preview/unity/video-player/windows-Development/MetroStation.exe'),
    resolve('.preview/unity/StationDesigner.exe'),
  ]
  for (const c of candidates) if (existsSync(c)) return c
  throw new Error('No Unity Windows executable found. Run: node tools/unity-desktop/build-windows.mjs --no-bundle --out .preview/unity/video-player')
}

export async function connectUnityCapture({ exePath, language, width, height, output, fullscreen4k = false }) {
  const port = await findFreePort()
  const logPath = resolve(output, `unity-video-${language}-${process.pid}.log`)
  const route = language === 'en' ? '/game/en/zoo' : '/game/zoo'
  const args = ['-metroVideoPort', String(port), '-metroSimSync', '-metroRoute', route, '-logFile', logPath]

  console.log(`[unity-video] Launching ${exePath} (port ${port}, route ${route})…`)
  const proc = spawn(exePath, args, {
    stdio: ['ignore', 'ignore', 'ignore'],
    windowsHide: false,
  })
  let exited = false
  let exitCode = null
  proc.once('exit', code => { exited = true; exitCode = code })

  let socket = null
  const deadline = Date.now() + 60000
  while (Date.now() < deadline) {
    if (exited) throw new Error(`Unity player exited early (code ${exitCode}). Log: ${logPath}`)
    try {
      socket = await new Promise((ok, bad) => {
        const s = createConnection({ host: '127.0.0.1', port })
        s.setNoDelay(true)
        s.once('connect', () => ok(s))
        s.once('error', err => { s.destroy(); bad(err) })
      })
      break
    } catch {
      await sleep(250)
    }
  }
  if (!socket) {
    try { proc.kill() } catch {}
    throw new Error(`Timed out connecting to Unity video host on 127.0.0.1:${port}. Log: ${logPath}`)
  }

  let nextId = 1
  const pending = new Map()
  let buffer = ''
  socket.setEncoding('utf8')
  socket.on('data', chunk => {
    buffer += chunk
    let nl
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim()
      buffer = buffer.slice(nl + 1)
      if (!line) continue
      let msg
      try { msg = JSON.parse(line) } catch { continue }
      const entry = pending.get(msg.id)
      if (!entry) continue
      pending.delete(msg.id)
      clearTimeout(entry.timer)
      if (msg.ok) entry.ok(msg.result)
      else entry.bad(new Error(msg.error || 'Unity RPC error'))
    }
  })
  socket.on('close', () => {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer)
      entry.bad(new Error(`Unity video socket closed unexpectedly. Log: ${logPath}`))
    }
    pending.clear()
  })

  const call = (method, params = {}, timeoutMs = 180000) => new Promise((ok, bad) => {
    if (exited) return bad(new Error(`Unity exited before ${method} (code ${exitCode})`))
    const id = String(nextId++)
    const timer = setTimeout(() => {
      pending.delete(id)
      bad(new Error(`Unity RPC timeout after ${timeoutMs}ms: ${method}`))
    }, timeoutMs)
    pending.set(id, { ok, bad, timer })
    socket.write(JSON.stringify({ id, method, params }) + '\n')
  })

  let readyInfo
  try {
    readyInfo = await call('waitReady', { uiWidth: width, uiHeight: height, timeoutSeconds: 60 }, 70000)
    if (fullscreen4k) {
      const script = fileURLToPath(new URL('./fullscreen-4k.ps1', import.meta.url))
      const report = execFileSync('powershell.exe', [
        '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-PlayerProcessId', String(proc.pid),
      ], { encoding: 'utf8', windowsHide: true, timeout: 20000 })
      console.log(report.trim())
    }
  } catch (error) {
    socket.destroy()
    if (!exited) proc.kill()
    throw error
  }
  console.log(`[unity-video] Ready: ${readyInfo.gpu} (${readyInfo.gpuApi}), Unity ${readyInfo.unityVersion}`)

  // Pre-install Blueprint theme, mute live in-game audio, and dismiss tutorial in the offscreen React UI once.
  await call('ui.eval', {
    code: `(() => {
      try {
        localStorage.setItem('metro-game.tutorial.v1', JSON.stringify({ step: 0, hidden: true }));
        localStorage.setItem('metro-game.audio', JSON.stringify({ master: 0, effects: 0, ambient: 0, music: 0 }));
      } catch {}
      document.body.dataset.videoLocale = ${JSON.stringify(language)};
      let style = document.getElementById('video-presentation');
      if (!style) { style = document.createElement('style'); style.id = 'video-presentation'; document.head.append(style); }
      style.textContent = ${JSON.stringify(cinematicUiCss)};
      document.querySelector('.tutorialActions .ghost')?.click();
      return { lang: document.documentElement.lang, theme: document.documentElement.dataset.uiTheme };
    })()`,
  })

  async function ensureBlueprintTheme() {
    for (let i = 0; i < 3; i++) {
      const theme = await call('ui.eval', { code: `document.documentElement.dataset.uiTheme` })
      if (theme === 'blueprint') return
      await call('ui.eval', {
        code: `new Promise(r => { [...document.querySelectorAll('button.settingsAction')].at(-1)?.click(); requestAnimationFrame(() => requestAnimationFrame(() => r(document.documentElement.dataset.uiTheme))); })`,
      })
    }
  }

  async function ensureUiLocale() {
    const want = language === 'en' ? 'en' : 'zh-CN'
    for (let i = 0; i < 3; i++) {
      const cur = await call('ui.eval', { code: `document.documentElement.lang` })
      if (cur === want) return
      await call('ui.eval', {
        code: `new Promise(r => {
          const btn = [...document.querySelectorAll('button.settingsAction')].find(b => /切换语言|Switch language/i.test(b.title || b.getAttribute('aria-label') || '') || /English|中文/.test(b.textContent || ''));
          btn?.click();
          requestAnimationFrame(() => requestAnimationFrame(() => r(document.documentElement.lang)));
        })`,
      })
    }
    const finalLang = await call('ui.eval', { code: `document.documentElement.lang` })
    if (finalLang !== want) throw new Error(`Unity UI language remained ${finalLang} (expected ${want})`)
  }

  return {
    readyInfo,
    call,
    ensureBlueprintTheme,
    ensureUiLocale,
    async close() {
      try { await call('quit', {}, 5000) } catch {}
      try { socket.destroy() } catch {}
      for (let i = 0; i < 20 && !exited; i++) await sleep(100)
      if (!exited) { try { proc.kill() } catch {} }
    },
  }
}

function authoredPoseAt(t) {
  const mix = (a, b) => a + (b - a) * t
  const { from, to, fov, westwardPan = 0, westwardPanFrom = 0 } = authoredCamera
  const degrees = mix(from.azimuth, to.azimuth)
  const a = degrees * Math.PI / 180
  const batchPhase = Math.max(0, Math.min(1, (t - 0.19) / 0.38))
  const batchFraming = Math.sin(Math.PI * batchPhase) ** 2
  const r = mix(from.radius, to.radius) + 7 * batchFraming
  const target = from.target.map((v, i) => mix(v, to.target[i]))
  const panPhase = Math.max(0, (t - westwardPanFrom) / (1 - westwardPanFrom))
  target[0] -= westwardPan * Math.sin(Math.PI * panPhase) ** 2
  const fencePhase = Math.max(0, Math.min(1, (t - 0.45) / 0.29))
  const nextFov = fov + 7 * Math.sin(Math.PI * fencePhase) ** 2
  const framePhase = Math.max(0, Math.min(1, t / 0.20))
  const frameLift = 15 * Math.sin(Math.PI * framePhase) ** 2
  const position = [
    target[0] + Math.sin(a) * r,
    target[1] + Math.cos(a) * r,
    target[2] + mix(from.height, to.height) + frameLift,
  ]
  return { progress: t, degrees, position, target, fov: nextFov }
}

function buildAuthoredTimeline(captureSeconds, language) {
  validateAuthoredReplay()
  const [floor, wall, deck, ...other] = authoredFrameSteps()
  const wallRuns = authoredWallRuns(wall.cells)
  const schedule = authoredSchedule(captureSeconds)
  const height = authoredState.storeyHeight - 1
  const phases = ui[language].video.buildPhases

  // Build an ordered list of timed operations in source seconds [0, captureSeconds].
  // Each op either updates preview ghosts or commits a new state snapshot + emits events.
  const ops = []
  let state = emptyAuthoredState()
  const stripFinish = cell => {
    if (!cell.finish) return cell
    const { finish: _finish, ...rest } = cell
    return rest
  }
  const wallColumns = new Map()
  const colCells = ([x, y, z]) => Array.from({ length: height }, (_, i) => [x, y, z + i])
  const solidColumn = ([x, y, z]) =>
    Array.from({ length: height }, (_, i) => ({ x, y, z: z + i, fill: 'solid' }))

  // 0.5 s: floor
  state = { ...state, cells: [...floor.cells] }
  ops.push({
    at: 0.5,
    kind: 'commit',
    state: structuredClone(state),
    card: phases.floor,
    event: { action: 'frame-built', cells: floor.cells.length },
  })

  // 5.0 s: wall card
  ops.push({ at: 5.0, kind: 'card', card: phases.wall })

  // Wall build & carve runs with progressive column ghosts!
  for (let i = 0; i < wallRuns.length; i++) {
    const step = wallRuns[i]
    const t0 = 7.0 + 3.2 * i
    const remove = step.kind === 'wall-carve'
    const cols = step.columns
    const previewSpan = Math.min(2.2, Math.max(0.6, cols.length * 0.12))
    const subSteps = Math.min(6, Math.max(1, cols.length))
    for (let s = 1; s <= subSteps; s++) {
      const count = Math.max(1, Math.round((cols.length * s) / subSteps))
      const previewCells = cols.slice(0, count).flatMap(colCells)
      ops.push({
        at: t0 + (previewSpan * (s - 1)) / subSteps,
        kind: 'previewCells',
        previewKind: remove ? 'erase' : 'wall',
        cells: previewCells,
      })
    }
    for (const col of cols) {
      const key = `${col[0]},${col[1]}`
      if (remove) wallColumns.delete(key)
      else wallColumns.set(key, solidColumn(col))
    }
    const curWalls = [...wallColumns.values()].flat()
    state = { ...state, cells: [...floor.cells, ...curWalls] }
    ops.push({
      at: t0 + previewSpan,
      kind: 'commit',
      state: structuredClone(state),
      event: {
        action: step.kind,
        gesture: cols.length === 1 ? 'native-pointer-click' : 'native-pointer-drag',
        columns: cols,
      },
    })
  }

  // 24.8 s: bare concrete lintels + upper landing deck (before painting wall & deck finishes)
  const bareDeck = deck.cells.map(stripFinish)
  state = { ...state, cells: [...floor.cells, ...wall.cells.map(stripFinish), ...bareDeck] }
  ops.push({
    at: 24.8,
    kind: 'commit',
    state: structuredClone(state),
    card: phases.deck,
    event: { action: 'frame-built', cells: deck.cells.length },
  })

  // 27.2..29.4 s: color walls & deck with saved finishes (west wall -> north wall -> east wall + deck)
  state = {
    ...state,
    cells: [...floor.cells, ...wall.cells.map(c => (c.x === 0 ? c : stripFinish(c))), ...bareDeck],
  }
  ops.push({
    at: 27.2,
    kind: 'commit',
    state: structuredClone(state),
    card: phases.materials,
  })
  state = {
    ...state,
    cells: [...floor.cells, ...wall.cells.map(c => (c.x === 0 || c.y === 10 ? c : stripFinish(c))), ...bareDeck],
  }
  ops.push({
    at: 28.3,
    kind: 'commit',
    state: structuredClone(state),
  })
  state = { ...state, cells: [...floor.cells, ...wall.cells, ...deck.cells] }
  ops.push({
    at: 29.4,
    kind: 'commit',
    state: structuredClone(state),
    event: { action: 'materials-applied', cells: wall.cells.length + deck.cells.length },
  })

  // 31..47 s: frame modules (roads, exits, glass, paving rectangles, lawn overrides)
  for (let i = 0; i < other.length; i++) {
    const step = other[i]
    const t0 = 31.0 + (i * 16.0) / other.length
    const isRect = step.kind === 'rectangle'
    const isOverride = step.kind === 'surface-override'
    if (isRect) {
      const previewSpan = 1.0
      const sub = Math.min(4, Math.max(1, step.modules.length))
      for (let s = 1; s <= sub; s++) {
        const count = Math.max(1, Math.round((step.modules.length * s) / sub))
        ops.push({
          at: t0 + (previewSpan * (s - 1)) / sub,
          kind: 'previewModules',
          modules: step.modules.slice(0, count),
        })
      }
      state = { ...state, modules: [...state.modules, ...step.modules] }
      ops.push({
        at: t0 + previewSpan,
        kind: 'commit',
        state: structuredClone(state),
        event: { action: 'frame-dragged', moduleIds: step.modules.map(m => m.id), gesture: 'native-pointer-drag' },
      })
    } else if (isOverride) {
      ops.push({ at: t0, kind: 'previewModules', modules: step.modules })
      state = { ...state, modules: [...state.modules.filter(m => m.id !== step.replaces), ...step.modules] }
      ops.push({
        at: t0 + 0.35,
        kind: 'commit',
        state: structuredClone(state),
        event: { action: 'surface-overridden', moduleIds: step.modules.map(m => m.id), gesture: 'native-pointer-click' },
      })
    } else {
      state = { ...state, modules: [...state.modules, ...step.modules] }
      ops.push({
        at: t0,
        kind: 'commit',
        state: structuredClone(state),
        event: { action: 'frame-built', moduleIds: step.modules.map(m => m.id) },
      })
    }
  }

  // Equipment schedule (48..164 s)
  let previousBatch
  for (const { step, when, duration } of schedule) {
    const m = step.modules[0]
    const card = !step.batch || step.batch !== previousBatch
      ? (step.batch
        ? ui[language].video.placementGroups[step.batch]
        : step.kind === 'extend'
          ? ui[language].video.extendLift
          : authoredLabel(step, language))
      : null

    if (card) ops.push({ at: when, kind: 'card', card })

    const previewDur = step.kind === 'drag'
      ? Math.min(duration * 0.72, Math.max(0.45, step.modules.length * 0.14))
      : step.kind === 'extend'
        ? Math.min(duration * 0.45, 0.9)
        : duration * 0.28

    if (step.kind === 'drag') {
      const sub = Math.min(6, Math.max(1, step.modules.length))
      for (let s = 1; s <= sub; s++) {
        const count = Math.max(1, Math.round((step.modules.length * s) / sub))
        ops.push({
          at: when + (previewDur * (s - 1)) / sub,
          kind: 'previewModules',
          modules: step.modules.slice(0, count),
        })
      }
      state = { ...state, modules: [...state.modules, ...step.modules] }
    } else if (step.kind === 'extend') {
      ops.push({ at: when, kind: 'previewModules', modules: [m] })
      state = { ...state, modules: state.modules.map(n => (n.id === m.id ? m : n)) }
    } else {
      ops.push({ at: when, kind: 'previewModules', modules: step.modules })
      state = { ...state, modules: [...state.modules, ...step.modules] }
    }

    const action = step.kind === 'extend' ? 'lift-extended' : step.kind === 'drag' ? 'run-dragged' : 'interior-placed'
    const event = {
      action,
      batch: step.batch,
      east: step.east,
      moduleIds: step.modules.map(x => x.id),
      catalogueId: modulePalette(m),
      gesture: step.kind === 'drag' ? 'native-pointer-drag' : step.kind === 'extend' ? 'native-pointer-click' : 'native-preview-and-commit',
      validation: 'accepted',
    }
    if (!step.batch || step.batch !== previousBatch) event.file = 'place.wav'
    const needsArtwork = step.modules.some(x => ['sign', 'calligraphy', 'exit', 'guidepost', 'psd'].includes(x.type))
    ops.push({
      at: when + previewDur,
      kind: 'commit',
      state: structuredClone(state),
      waitArtwork: needsArtwork,
      event,
    })
    previousBatch = step.batch
  }

  // Final exact authored save + completion card
  ops.push({
    at: captureSeconds - authoredCamera.endingHoldSeconds + 0.2,
    kind: 'commit',
    state: structuredClone(authoredState),
    waitArtwork: true,
    card: ui[language].video.placementComplete,
  })

  ops.sort((a, b) => a.at - b.at)
  return ops
}

async function captureAuthoredUnity(client, shot, directory, settings, output) {
  const { width, height, fps, language } = settings
  const ops = buildAuthoredTimeline(shot.captureSeconds, language)
  const trimSource = (shot.trimStart ?? 0) * shot.playbackRate
  const totalFrames = Math.round(shot.seconds * fps)
  const events = []
  const motion = []

  // Open empty authored stage and configure camera & presentation.
  await client.call('openDocument', {
    document: serialize(emptyAuthoredState()),
    sourceId: 'authored-empty',
    waitArtwork: false,
    publishToUi: false,
  })
  await client.call('setPresentation', {
    quality: 'ultra',
    upscaling: 'native',
    activeLevel: 1,
    hideGround: false,
    hideWalls: false,
    hideRoof: false,
    autoCeiling: false,
    showLevels: false,
    hideUi: true,
    cutaway: false,
    gridVisible: false,
    voidColor: '#f4f3ed',
    hideUiCanvas: true,
  })

  const pose0 = authoredPoseAt(0)
  await client.call('setCamera', {
    position: pose0.position,
    target: pose0.target,
    fov: pose0.fov,
    ortho: false,
    aspect: width / height,
  })
  const fixture = await client.call('query')
  await client.call('capture.still', { path: resolve(directory, 'before.png'), width, height, compositeUi: false })

  await client.call('capture.start', {
    outputMp4: resolve(directory, 'raw.mp4'),
    width,
    height,
    fps,
    crf: 16,
    compositeUi: false,
  })

  let opIdx = 0
  let lastState = null
  const applyOp = async op => {
    if (op.card) {
      events.push({ at: op.at / shot.playbackRate, sourceAt: op.at, action: 'build-card', card: op.card })
    }
    if (op.kind === 'previewCells') {
      await client.call('setPreview', { kind: op.previewKind, cells: op.cells })
    } else if (op.kind === 'previewModules') {
      await client.call('setPreview', { modules: op.modules })
    } else if (op.kind === 'commit') {
      await client.call('setPreview', { clear: true })
      await client.call('openDocument', {
        document: serialize(op.state),
        sourceId: 'authored-step',
        waitArtwork: !!op.waitArtwork,
        publishToUi: !!op.waitArtwork,
      })
      await client.call('setPresentation', {
        activeLevel: 1,
        hideGround: false,
        hideWalls: false,
        hideRoof: false,
        autoCeiling: false,
        showLevels: false,
        hideUi: true,
        cutaway: false,
        gridVisible: false,
        voidColor: '#f4f3ed',
        hideUiCanvas: true,
      })
      lastState = op.state
      if (op.event) {
        events.push({ at: op.at / shot.playbackRate, sourceAt: op.at, ...op.event })
      }
    }
  }

  // Fast-apply all ops strictly before trimSource (the first 1s delivered = 8s source),
  // collapsing commits to only the latest state before trimSource for speed while keeping all card events!
  let preCommitOp = null
  while (opIdx < ops.length && ops[opIdx].at <= trimSource) {
    const op = ops[opIdx++]
    if (op.card) events.push({ at: op.at / shot.playbackRate, sourceAt: op.at, action: 'build-card', card: op.card })
    if (op.event) events.push({ at: op.at / shot.playbackRate, sourceAt: op.at, ...op.event })
    if (op.kind === 'commit') preCommitOp = op
  }
  if (preCommitOp) {
    await client.call('openDocument', {
      document: serialize(preCommitOp.state),
      sourceId: 'authored-pretrim',
      waitArtwork: false,
      publishToUi: false,
    })
    await client.call('setPresentation', {
      activeLevel: 1,
      hideGround: false,
      hideWalls: false,
      hideRoof: false,
      autoCeiling: false,
      showLevels: false,
      hideUi: true,
      cutaway: false,
      gridVisible: false,
      voidColor: '#f4f3ed',
      hideUiCanvas: true,
    })
    lastState = preCommitOp.state
  }

  for (let i = 0; i < totalFrames; i++) {
    const tDeliv = (shot.trimStart ?? 0) + i / fps
    const tSource = tDeliv * shot.playbackRate
    while (opIdx < ops.length && ops[opIdx].at <= tSource + 1e-6) {
      await applyOp(ops[opIdx++])
    }
    const progress = Math.max(0, Math.min(1, tSource / shot.captureSeconds))
    const pose = authoredPoseAt(progress)
    await client.call('capture.frame', {
      simDeltaSeconds: 0,
      camera: { position: pose.position, target: pose.target, fov: pose.fov, ortho: false },
      compositeUi: false,
    })
    if (i % 10 === 0 || i === totalFrames - 1) {
      motion.push({ progress, degrees: pose.degrees, camera: pose.position, target: pose.target, fov: pose.fov })
    }
  }

  while (opIdx < ops.length) {
    await applyOp(ops[opIdx++])
  }

  const recording = await client.call('capture.finish')
  await client.call('setPreview', { clear: true })
  await client.call('capture.still', { path: resolve(directory, 'after.png'), width, height, compositeUi: false })
  exportDemoSave(authoredState, output, language)

  const afterQuery = await client.call('query')
  if (afterQuery.errors?.length) throw new Error(`Unity errors in ${shot.id}: ${afterQuery.errors.join('; ')}`)

  return {
    fixture: { ...fixture, stage: shot.stage ?? null, theme: settings.theme, engine: 'unity' },
    recording,
    motion,
    events,
    errors: afterQuery.errors ?? [],
  }
}

export async function captureUnityShot(client, shot, directory, settings, { output, bridgeStartX } = {}) {
  mkdirSync(directory, { recursive: true })
  await client.call('clearErrors')
  const { width, height, fps, language } = settings
  const totalFrames = Math.round(shot.seconds * fps)

  if (shot.kind === 'placement') {
    return captureAuthoredUnity(client, shot, directory, settings, output)
  }

  // 1. Load station / stage document
  const showUi = ['cube', 'demand'].includes(shot.kind)
  let openedInfo = null
  if (shot.station === 'empty') {
    const doc = stageDocument(shot, shot.stationName, ui[language].nav.brand)
    const raw = serialize(doc)
    writeFileSync(resolve(directory, 'stage.json'), JSON.stringify({
      name: doc.name, nameEn: doc.nameEn, seed: doc.seed, storeyHeight: doc.storeyHeight,
      levelBase: doc.levelBase, cityStyle: doc.cityStyle, cells: doc.cells, modules: doc.modules, lines: doc.lines,
    }, null, 2))
    openedInfo = await client.call('openDocument', {
      document: raw,
      sourceId: shot.id,
      waitArtwork: true,
      publishToUi: false,
    })
  } else {
    openedInfo = await client.call('openDemo', { id: shot.station, waitArtwork: true, publishToUi: showUi })
  }

  if (showUi) {
    // Wait for WebView2 React UI to finish adopting the loaded station before setting view state,
    // so an async adopt() can never overwrite activeLevel back to the station's openingLevel.
    await client.call('ui.eval', {
      code: `new Promise((ok, bad) => {
        const deadline = performance.now() + 20000;
        const expectedName = ${JSON.stringify(openedInfo?.station ?? '')};
        const expectedCells = ${JSON.stringify(openedInfo?.cells ?? 0)};
        const check = () => {
          const s = window.__metro?.getState?.();
          if (s?.station && (!expectedName || s.station.name === expectedName) && (!expectedCells || s.station.cells?.length === expectedCells)) {
            return requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))));
          }
          if (performance.now() > deadline) return bad(new Error('UI did not adopt ' + expectedName));
          requestAnimationFrame(check);
        };
        check();
      })`,
    })
    await client.ensureBlueprintTheme()
    await client.ensureUiLocale()
  }

  // 2. Scene-specific setup, warmup, framing & capture
  const events = []
  let motion = null
  let recording = null
  let fixture = null

  if (shot.view === 'exterior') {
    await client.call('setPresentation', {
      quality: 'ultra', upscaling: 'native', theme: 'blueprint',
      activeLevel: 10, hideUi: true, hideGround: false, hideRoof: false, hideWalls: false,
      autoCeiling: false, showLevels: false, cutaway: false, gridVisible: false,
      voidColor: '#f4f3ed', hideUiCanvas: true,
    })
    await client.call('setCamera', { target: [12, 2, 8], position: [44, -36, 80], fov: 55, ortho: false, aspect: width / height })
    await client.call('simFastForward', { minSimSeconds: 315, maxSimSeconds: 325, stepSimSeconds: 2, pauseAfter: false })
    fixture = await client.call('query')
    await client.call('capture.still', { path: resolve(directory, 'before.png'), width, height, compositeUi: false })
    await client.call('capture.start', { outputMp4: resolve(directory, 'raw.mp4'), width, height, fps, crf: 16, compositeUi: false })
    const batch = await client.call('capture.batch', {
      frames: totalFrames, simDeltaPerFrame: 4.0 / fps, mode: 'orbit',
      angle: shot.orbit, zoomEnd: shot.zoomEnd ?? 0.975,
    })
    recording = await client.call('capture.finish')
    motion = batch.motion
    await client.call('capture.still', { path: resolve(directory, 'after.png'), width, height, compositeUi: false })
  } else if (shot.view === 'exploded') {
    const zoo = shot.station === 'zoo'
    await client.call('setPresentation', {
      quality: 'ultra', upscaling: 'native', theme: 'blueprint',
      hideUi: false, gridVisible: false, hideUiCanvas: true,
    })
    await client.call('simFastForward', { minSimSeconds: 315, maxSimSeconds: 325, stepSimSeconds: 2, pauseAfter: false })
    const floors = zoo
      ? [
          { level: -20, visible: true, walls: true, dxFrac: 0.045, dyFrac: -0.015 },
          { level: -15, visible: true, walls: true, dxFrac: 0.05, dyFrac: 0 },
          { level: -10, visible: true, walls: true, dxFrac: -0.32, dyFrac: -0.095 },
          { level: -5, visible: false, walls: true },
          { level: 0, visible: false, walls: true },
        ]
      : [
          { level: -10, visible: true, walls: true, dxFrac: 0.07, dyFrac: -0.12 },
          { level: -5, visible: false, walls: true },
          { level: 0, visible: true, walls: true, dxFrac: -0.02, dyFrac: -0.015 },
          { level: 5, visible: true, walls: true, dxFrac: -0.08, dyFrac: -0.035 },
          { level: 10, visible: true, walls: true, dxFrac: -0.055, dyFrac: -0.02 },
        ]
    await client.call('setExploded', {
      open: true, theme: 'studio', voidColor: '#f4f3ed', width, height,
      floors, fitXDiv: zoo ? 2.62 : 2.72, fitYDiv: zoo ? 2.16 : 2.25,
    })
    // StationExplodedView.Open pauses the simulation; resume so offline stepping animates crowds, escalators & trains.
    await client.call('bridge', { type: 'sim.play', payload: { playing: true } })
    fixture = await client.call('query')
    await client.call('capture.still', { path: resolve(directory, 'before.png'), width, height, compositeUi: false })
    await client.call('capture.start', { outputMp4: resolve(directory, 'raw.mp4'), width, height, fps, crf: 16, compositeUi: false })
    const batch = await client.call('capture.batch', {
      frames: totalFrames, simDeltaPerFrame: 4.0 / fps, mode: 'explodedOrbit',
      angle: shot.orbit, zoomEnd: 0.975,
    })
    recording = await client.call('capture.finish')
    motion = batch.motion
    const afterExplodedQ = await client.call('query')
    if (!((afterExplodedQ.simTime ?? 0) > (fixture.simTime ?? 0) + 1)) {
      throw new Error(`${shot.id}: simulation did not advance during exploded view (${fixture.simTime} -> ${afterExplodedQ.simTime})`)
    }
    await client.call('capture.still', { path: resolve(directory, 'after.png'), width, height, compositeUi: false })
    await client.call('setExploded', { open: false })
  } else if (shot.view === 'platform') {
    const zoo = shot.station === 'zoo'
    const activeZ = zoo ? -15 : 11
    const trackZ = zoo ? -15 : 11
    const srcStation = zoo ? zooDemo : tanweiDemo
    const track = srcStation.modules.find(m => m.type === 'track' && !m.cfg?.tunnel && !m.cfg?.bridge && m.z === trackZ)
    if (!track) throw new Error(`No platform track at z=${trackZ} in ${shot.station}`)
    await client.call('setPresentation', {
      quality: 'ultra', upscaling: 'native', activeLevel: activeZ,
      hideUi: false, showLevels: false, hideRoof: true, hideGround: true,
      hideWalls: false, autoCeiling: true, cutaway: false, gridVisible: false,
      voidColor: '#f4f3ed', hideUiCanvas: true,
    })
    const ff = await client.call('simFastForward', {
      minPopulation: 150, openDoorZ: trackZ, openDoorMinDwell: zoo ? 4 : 5, maxSimSeconds: 1200, stepSimSeconds: 1, pauseAfter: false,
    })
    if (!ff.matched) throw new Error(`${shot.id}: did not reach train with open doors (pop=${ff.population})`)
    const x = track.x + 42, y = track.y + 4
    await client.call('setCamera', {
      target: [x, y, track.z + 1.6],
      position: [x + 30, y + 34, track.z + 21],
      fov: 45, ortho: false, aspect: width / height,
    })
    fixture = await client.call('query')
    await client.call('capture.still', { path: resolve(directory, 'before.png'), width, height, compositeUi: false })
    await client.call('capture.start', { outputMp4: resolve(directory, 'raw.mp4'), width, height, fps, crf: 16, compositeUi: false })
    const batch = await client.call('capture.batch', {
      frames: totalFrames, simDeltaPerFrame: 4.0 / fps, mode: 'orbit',
      angle: shot.orbit, zoomEnd: 0.975,
    })
    recording = await client.call('capture.finish')
    motion = batch.motion
    await client.call('capture.still', { path: resolve(directory, 'after.png'), width, height, compositeUi: false })
  } else if (shot.view === 'flythrough') {
    const platform = shot.level === -10
    const path = platform ? platformFlyPath : concourseFlyPath
    await client.call('setPresentation', {
      quality: 'ultra', upscaling: 'native', activeLevel: shot.level,
      hideWalls: false, hideRoof: false, hideGround: platform, hideUi: true,
      autoCeiling: false, showLevels: false, cutaway: false, gridVisible: false,
      voidColor: '#f4f3ed', hideUiCanvas: true,
    })
    await client.call('setCamera', {
      position: [path.x, path.fromY, path.z],
      target: [path.lookX, path.fromY + path.lookAhead, path.z - 0.5],
      fov: platform ? 58 : 72, ortho: false, aspect: width / height,
    })
    const ffParams = platform
      ? {
          openDoorZ: -10, openDoorXMin: -22, openDoorXMax: -15,
          openDoorYCenter: -12, openDoorYTol: 10, openDoorMinDwell: 16,
          boxMinPassengers: 8,
          passengerBox: { minX: path.minX, maxX: path.maxX, minY: path.fromY, maxY: path.toY + path.lookAhead, z: -9, zTol: 1.2 },
          stepSimSeconds: 1, maxSimSeconds: 1800, pauseAfter: false,
        }
      : {
          minSimSeconds: 120,
          boxMinPassengers: 8,
          passengerBox: { minX: path.minX, maxX: path.maxX, minY: path.fromY, maxY: path.toY + path.lookAhead, z: -4, zTol: 1.2 },
          stepSimSeconds: 2, maxSimSeconds: 1800, pauseAfter: false,
        }
    const ff = await client.call('simFastForward', ffParams)
    if (!ff.matched) throw new Error(`${shot.id}: Tianhe flythrough warmup did not match (${JSON.stringify(ff)})`)
    fixture = await client.call('query')
    await client.call('capture.still', { path: resolve(directory, 'before.png'), width, height, compositeUi: false })
    await client.call('capture.start', { outputMp4: resolve(directory, 'raw.mp4'), width, height, fps, crf: 16, compositeUi: false })
    const batch = await client.call('capture.batch', {
      frames: totalFrames,
      simDeltaPerFrame: (shot.playbackRate * shot.simSpeed) / fps,
      mode: 'flythrough',
      level: shot.level,
      ...path,
    })
    recording = await client.call('capture.finish')
    motion = batch.motion
    const ev = batch.evidence
    if (ev.simSeconds <= 0 || !ev.walkingPassengers || (platform && ev.trainTravel < 3)) {
      throw new Error(`Tianhe fly-through missing live movement: ${JSON.stringify(ev)}`)
    }
    events.push({ at: 0, sourceAt: 0, action: 'tianhe-flythrough', level: shot.level, simSpeed: shot.simSpeed, ...ev })
    await client.call('capture.still', { path: resolve(directory, 'after.png'), width, height, compositeUi: false })
  } else if (shot.kind === 'section') {
    await client.call('setPresentation', {
      quality: 'ultra', upscaling: 'native', hideUi: false,
      cutaway: true, hideGround: true, hideRoof: true, hideWalls: false,
      sectionSurface: false, showLevels: false, gridVisible: false,
      voidColor: '#f4f3ed', hideUiCanvas: true,
    })
    // Unity's StationSectionPlane keeps dot(Normal, p - Point) <= 0 (opposite Web's >= 0),
    // so azimuth=180 with offsetSign=-1 sweeps Point.y from -120 to -22 keeping y >= Point.y.
    await client.call('setSection', {
      cutaway: true, anchor: sectionCfg.anchor, azimuth: 180, offset: -sectionCfg.from, hideSurface: true,
    })
    await client.call('setCamera', {
      target: sectionCfg.target, position: sectionCfg.camera, fov: 44, ortho: false, aspect: width / height,
    })
    fixture = await client.call('query')
    await client.call('capture.still', { path: resolve(directory, 'before.png'), width, height, compositeUi: false })
    await client.call('capture.start', { outputMp4: resolve(directory, 'raw.mp4'), width, height, fps, crf: 16, compositeUi: false })
    const batch = await client.call('capture.batch', {
      frames: totalFrames, simDeltaPerFrame: 0, mode: 'section',
      fromOffset: sectionCfg.from, toOffset: sectionCfg.to, offsetSign: -1,
      westPan: 42, camYScale: 0.82, targetYScale: 0.72, camZDrop: 7,
    })
    recording = await client.call('capture.finish')
    motion = batch.motion
    await client.call('capture.still', { path: resolve(directory, 'after.png'), width, height, compositeUi: false })
  } else if (shot.kind === 'cube') {
    const uiScale = Math.max(1, width / 2560)
    await client.call('setPresentation', {
      quality: 'ultra', upscaling: 'native', theme: 'blueprint',
      activeLevel: -15, hideWalls: false, hideGround: true, hideRoof: true,
      autoCeiling: true, showLevels: false, hideUi: false, cutaway: false,
      gridVisible: false, voidColor: '#f4f3ed', hideUiCanvas: true,
      uiWidth: width, uiHeight: height, uiScale, publishToUi: true,
    })
    await client.call('setCamera', {
      target: [68, 15, -12], position: [120, -55, 45], fov: 45, ortho: false,
      aspect: width / height, publishToUi: true,
    })
    const cubeCenter = await client.call('ui.eval', {
      code: `new Promise(r => {
        document.body.setAttribute('data-video-cube', '');
        const s = window.__metro?.getState?.();
        s?.setTimePanel?.(false);
        s?.setActiveZ?.(-15);
        s?.setGhostOther?.(false);
        s?.setHideWalls?.(false);
        s?.setHideGround?.(true);
        s?.setHideRoof?.(true);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const el = document.querySelector('.viewCubeStage svg');
          const rc = el?.getBoundingClientRect();
          r(rc ? { x: rc.x + rc.width / 2, y: rc.y + rc.height / 2 } : null);
        }));
      })`,
    })
    if (!cubeCenter) throw new Error('ViewCube SVG missing in Unity React UI')
    fixture = await client.call('query')
    await client.call('capture.still', { path: resolve(directory, 'before.png'), width, height, compositeUi: true, syncUi: true, rafs: 2 })
    await client.call('capture.start', { outputMp4: resolve(directory, 'raw.mp4'), width, height, fps, crf: 16, compositeUi: true })

    // MetroEditorWebView divides raw mouse coordinates by rasterScale (uiScale), so scale CSS coords up.
    const mx = x => x * uiScale
    const my = y => y * uiScale
    const dragStart = 0.25
    const dragDuration = shot.seconds - 0.85
    let pressed = false
    let released = false
    for (let i = 0; i < totalFrames; i++) {
      const tSec = i / fps
      if (!pressed && tSec >= dragStart) {
        await client.call('ui.mouse', { ev: 'move', x: mx(cubeCenter.x), y: my(cubeCenter.y), button: 'none', buttons: 0, waitMs: 12, waitFrames: 1 })
        await client.call('ui.mouse', { ev: 'down', x: mx(cubeCenter.x), y: my(cubeCenter.y), button: 'left', buttons: 1, clicks: 1, waitMs: 16, waitFrames: 2 })
        pressed = true
      } else if (pressed && !released) {
        if (tSec <= dragStart + dragDuration) {
          const u = Math.max(0, Math.min(1, (tSec - dragStart) / dragDuration))
          const ease = u * u * (3 - 2 * u)
          await client.call('ui.mouse', {
            ev: 'move',
            x: mx(cubeCenter.x - 155 * ease),
            y: my(cubeCenter.y + 55 * ease),
            button: 'left', buttons: 1, waitCameraChange: true, waitFrames: 1,
          })
        } else {
          await client.call('ui.mouse', {
            ev: 'up',
            x: mx(cubeCenter.x - 155),
            y: my(cubeCenter.y + 55),
            button: 'left', buttons: 0, clicks: 1, waitMs: 16, waitFrames: 2,
          })
          released = true
        }
      }
      await client.call('capture.frame', { simDeltaSeconds: 0, compositeUi: true, syncUi: true, syncUiRafs: 1 })
    }
    if (pressed && !released) {
      await client.call('ui.mouse', { ev: 'up', x: mx(cubeCenter.x - 155), y: my(cubeCenter.y + 55), button: 'left', buttons: 0, clicks: 1, waitFrames: 2 })
    }
    recording = await client.call('capture.finish')
    const afterQ = await client.call('query')
    if (afterQ.ortho) throw new Error('The view cube left perspective during Unity recording')
    const camMoved = Math.hypot(
      afterQ.camera[0] - fixture.camera[0],
      afterQ.camera[1] - fixture.camera[1],
      afterQ.camera[2] - fixture.camera[2],
    )
    if (!(camMoved > 5)) throw new Error(`08-cube ViewCube drag did not orbit camera (moved ${camMoved.toFixed(2)} m)`)
    events.push({ at: dragStart, sourceAt: dragStart, action: 'view-cube-orbit' })
    await client.call('capture.still', { path: resolve(directory, 'after.png'), width, height, compositeUi: true, syncUi: true, rafs: 2 })
    await client.call('ui.eval', { code: `document.body.removeAttribute('data-video-cube'); true` })
  } else if (shot.kind === 'demand') {
    const uiScale = Math.max(1, width / 2560)
    await client.call('setPresentation', {
      quality: 'ultra', upscaling: 'native', theme: 'blueprint',
      activeLevel: -5, hideWalls: false, hideGround: true, hideRoof: true,
      autoCeiling: true, showLevels: false, hideUi: false, cutaway: false,
      gridVisible: false, voidColor: '#a8aaa8', hideUiCanvas: true,
      uiWidth: width, uiHeight: height, uiScale, publishToUi: true,
    })
    await client.call('setCamera', {
      target: [-2, -44, -4], position: [27, -96, 32], fov: 46, ortho: false,
      aspect: width / height, publishToUi: true,
    })
    const ff = await client.call('simFastForward', {
      minSimTime: 23730, tianheConcourseMinVisible: 45, maxSimSeconds: 2800, stepSimSeconds: 2, pauseAfter: false,
    })
    if (!ff.matched) throw new Error(`09-demand warmup did not reach 06:34:00 with >= 45 visible passengers (${JSON.stringify(ff)})`)

    const sliderInfo = await client.call('ui.eval', {
      code: `new Promise(r => {
        window.__videoDemandPreview = true;
        const s = window.__metro?.getState?.();
        s?.setActiveZ?.(-5);
        s?.setGhostOther?.(false);
        s?.setHideWalls?.(false);
        s?.setHideGround?.(true);
        s?.setHideRoof?.(true);
        s?.setTimePanel?.(true);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const e = document.querySelector('.knob input[type=range]');
          const rc = e?.getBoundingClientRect();
          const demand = Object.values(window.__metro?.getState?.().station?.demand ?? {}).map(v => v.amPeak);
          r(rc ? { x: rc.x, y: rc.y, w: rc.width, h: rc.height, value: Number(e.value), demand } : null);
        }));
      })`,
    })
    if (!sliderInfo) throw new Error('Demand slider missing in Unity React UI')
    fixture = { ...(await client.call('query')), concoursePassengers: ff.visibleConcourse }
    await client.call('capture.still', { path: resolve(directory, 'before.png'), width, height, compositeUi: true, syncUi: true, rafs: 2 })
    await client.call('capture.start', { outputMp4: resolve(directory, 'raw.mp4'), width, height, fps, crf: 16, compositeUi: true })

    const mx = x => x * uiScale
    const my = y => y * uiScale
    const startP = { x: sliderInfo.x + sliderInfo.w * 0.58, y: sliderInfo.y + sliderInfo.h / 2 }
    const dragStart = 0.35
    const dragEnd = 0.35 + 15 / 16
    let pressed = false
    let released = false
    for (let i = 0; i < totalFrames; i++) {
      const tDeliv = i / fps
      if (!pressed && tDeliv >= dragStart) {
        await client.call('ui.mouse', { ev: 'move', x: mx(startP.x), y: my(startP.y), button: 'none', buttons: 0, waitFrames: 1 })
        await client.call('ui.mouse', { ev: 'down', x: mx(startP.x), y: my(startP.y), button: 'left', buttons: 1, clicks: 1, waitFrames: 1 })
        pressed = true
      } else if (pressed && !released) {
        if (tDeliv <= dragEnd) {
          const u = Math.max(0, Math.min(1, (tDeliv - dragStart) / (dragEnd - dragStart)))
          await client.call('ui.mouse', {
            ev: 'move', x: mx(startP.x + sliderInfo.w * 0.22 * u), y: my(startP.y),
            button: 'left', buttons: 1, waitFrames: 1,
          })
        } else {
          await client.call('ui.mouse', {
            ev: 'up', x: mx(startP.x + sliderInfo.w * 0.22), y: my(startP.y),
            button: 'left', buttons: 0, clicks: 1, waitFrames: 1,
          })
          events.push({ at: tDeliv, sourceAt: tDeliv * shot.playbackRate, file: 'select.wav' })
          released = true
        }
      }
      await client.call('capture.frame', {
        simDeltaSeconds: i > 0 ? shot.playbackRate / fps : 0,
        compositeUi: true, syncUi: true, syncUiRafs: 1,
      })
    }
    if (pressed && !released) {
      await client.call('ui.mouse', { ev: 'up', x: mx(startP.x + sliderInfo.w * 0.22), y: my(startP.y), button: 'left', buttons: 0, clicks: 1, waitFrames: 1 })
    }
    recording = await client.call('capture.finish')
    const preview = await client.call('ui.eval', {
      code: `(() => {
        const e = document.querySelector('.knob input[type=range]');
        const demand = Object.values(window.__metro?.getState?.().station?.demand ?? {}).map(v => v.amPeak);
        window.__metro?.getState?.().setTimePanel?.(false);
        window.__videoDemandPreview = false;
        return { slider: e ? Number(e.value) : null, demand };
      })()`,
    })
    if (preview.slider == null || Math.abs(preview.slider - sliderInfo.value) < 0.01) {
      throw new Error(`09-demand slider did not move (${sliderInfo.value} -> ${preview.slider})`)
    }
    if (JSON.stringify(preview.demand) !== JSON.stringify(sliderInfo.demand)) {
      throw new Error('Demand preview changed the station demand')
    }
    events.push({
      at: shot.seconds, sourceAt: shot.captureSeconds,
      action: 'demand-curve-preview', value: preview.slider, stationDemand: preview.demand,
    })
    await client.call('capture.still', { path: resolve(directory, 'after.png'), width, height, compositeUi: true, syncUi: true, rafs: 2 })
  } else if (shot.stage === 'city') {
    const cityDoc = stageDocument(shot, shot.stationName, ui[language].nav.brand)
    const platformTrack = cityDoc.modules.find(m => m.type === 'track' && !m.cfg?.bridge && !m.cfg?.tunnel)
    const activeZ = platformTrack ? Math.max(0, platformTrack.z) : 0
    await client.call('setPresentation', {
      quality: 'ultra', upscaling: 'native', activeLevel: activeZ,
      hideUi: true, hideGround: false, hideRoof: false, hideWalls: false,
      autoCeiling: false, showLevels: false, cutaway: false, gridVisible: false,
      voidColor: '#f4f3ed', hideUiCanvas: true,
    })
    const citySimSpeed = 2.0
    const cityIdx = Math.max(0, (shot.montageIndex ?? 1) - 1)
    const citySimOffset = 1.0 + cityIdx * shot.seconds * citySimSpeed
    if (platformTrack) {
      const ff = await client.call('simFastForward', {
        openDoorZ: platformTrack.z, openDoorMinDwell: 0, maxSimSeconds: 600, stepSimSeconds: 1, pauseAfter: false,
      })
      if (!ff.matched) throw new Error(`${shot.id}: city-showcase train did not open doors at z=${platformTrack.z}`)
      await client.call('simFastForward', {
        minSimSeconds: citySimOffset, maxSimSeconds: citySimOffset + 5, stepSimSeconds: 0.2, pauseAfter: false,
      })
    } else {
      await client.call('simFastForward', {
        minSimSeconds: 30 + citySimOffset, maxSimSeconds: 35 + citySimOffset, stepSimSeconds: 0.2, pauseAfter: false,
      })
    }
    const center = [-1, -2.5, 2.5], radius = 25.5, heightOff = 9.8
    const a0 = shot.spin.from * Math.PI / 180
    await client.call('setCamera', {
      target: center,
      position: [center[0] + Math.sin(a0) * radius, center[1] + Math.cos(a0) * radius, center[2] + heightOff],
      fov: 46, ortho: false, aspect: width / height,
    })
    fixture = { ...(await client.call('query')), orbit: { center, radius, height: heightOff, from: shot.spin.from, to: shot.spin.to, follow: false } }
    await client.call('capture.still', { path: resolve(directory, 'before.png'), width, height, compositeUi: false })
    await client.call('capture.start', { outputMp4: resolve(directory, 'raw.mp4'), width, height, fps, crf: 16, compositeUi: false })
    const batch = await client.call('capture.batch', {
      frames: totalFrames, simDeltaPerFrame: citySimSpeed / fps, mode: 'spin',
      center, radius, height: heightOff, fromDeg: shot.spin.from, toDeg: shot.spin.to,
    })
    recording = await client.call('capture.finish')
    motion = batch.motion
    await client.call('capture.still', { path: resolve(directory, 'after.png'), width, height, compositeUi: false })
  } else if (shot.stage === 'bridge') {
    await client.call('setPresentation', {
      quality: 'ultra', upscaling: 'native', activeLevel: 15,
      hideUi: false, hideGround: false, hideRoof: false, hideWalls: false,
      showLevels: false, cutaway: false, gridVisible: false,
      voidColor: '#f4f3ed', hideUiCanvas: true,
    })
    const ff1 = await client.call('simFastForward', { waitBridgeDoorsOpen: true, stepSimSeconds: 1.0, maxSimSeconds: 300, pauseAfter: false })
    if (!ff1.matched) throw new Error(`${shot.id}: bridge train did not open doors`)
    const ff2 = await client.call('simFastForward', { waitBridgeDoorsClosed: true, stepSimSeconds: 0.25, maxSimSeconds: 120, pauseAfter: false })
    if (!ff2.matched) throw new Error(`${shot.id}: bridge train did not close doors to depart`)
    const targetNoseX = bridgeStartX ?? 140
    const ff3 = await client.call('simFastForward', { bridgeNoseMinX: targetNoseX, stepSimSeconds: 0.05, maxSimSeconds: 120, pauseAfter: false })
    if (!ff3.matched) throw new Error(`${shot.id}: bridge train nose did not reach x=${targetNoseX}`)

    const activeTrain = (ff3.trains ?? []).find(t => t.visible && t.nose)
    if (!activeTrain) throw new Error(`${shot.id}: visible bridge train missing nose`)
    const nose = activeTrain.nose
    const radius = 28, heightOff = 12
    const a0 = shot.spin.from * Math.PI / 180
    await client.call('setCamera', {
      target: nose,
      position: [nose[0] + Math.sin(a0) * radius, nose[1] + Math.cos(a0) * radius, nose[2] + heightOff],
      fov: 55, ortho: false, aspect: width / height,
    })
    fixture = { ...(await client.call('query')), orbit: { center: nose, radius, height: heightOff, from: shot.spin.from, to: shot.spin.to, follow: true } }
    await client.call('capture.still', { path: resolve(directory, 'before.png'), width, height, compositeUi: false })
    await client.call('capture.start', { outputMp4: resolve(directory, 'raw.mp4'), width, height, fps, crf: 16, compositeUi: false })
    const batch = await client.call('capture.batch', {
      frames: totalFrames, simDeltaPerFrame: 1.0 / fps, mode: 'bridgeFollow',
      radius, height: heightOff, fromDeg: shot.spin.from, toDeg: shot.spin.to,
    })
    recording = await client.call('capture.finish')
    motion = batch.motion
    await client.call('capture.still', { path: resolve(directory, 'after.png'), width, height, compositeUi: false })
  } else {
    throw new Error(`Unsupported Unity capture shot: ${shot.id} (${shot.kind}/${shot.view})`)
  }

  const afterQuery = await client.call('query')
  if (afterQuery.errors?.length) {
    throw new Error(`Unity errors in ${shot.id}: ${afterQuery.errors.join('; ')}`)
  }

  return {
    fixture: { ...fixture, stage: shot.stage ?? null, theme: settings.theme, engine: 'unity' },
    recording,
    motion,
    events,
    errors: afterQuery.errors ?? [],
  }
}
