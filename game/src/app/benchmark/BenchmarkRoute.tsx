import { useEffect, useLayoutEffect, useState, type MouseEvent } from 'react'
import * as THREE from 'three'
import type { UpscalingMode } from '../../render/upscaling.ts'
import type { Language } from '../../sim/i18n.ts'
import { App } from '../App.tsx'
import { useStore } from '../store.ts'
import { benchmarkRoutingDiagnostic, prepareBenchmarkWorker } from '../store/slices/SimSlice.ts'
import { setLanguage, useLanguage } from '../i18n.ts'
import { benchmarkLanguagePath } from '../languageRoute.ts'
import { EXAMPLE_STATION_IDS, type ExampleStationId } from '../../data/reference-station.ts'
import { normalizeSkyStyle, type SkyStyle } from '../../sim/skyStyles.ts'
import {
  CameraTourDriver,
  NIGHT_BENCHMARK_SKY_STYLE,
  NIGHT_BENCHMARK_TIME_OF_DAY_SEC,
  cameraTourPlanFor,
  type TourLevelSwitchRecord,
} from './benchmarkCameraTour.ts'
import { summarizeFrameIntervals } from './benchmarkStats.ts'
import { BENCHMARK_COPY, benchmarkCopy } from './benchmarkCopy.ts'
import { FrameTimeChart } from './FrameTimeChart.tsx'
import './benchmark.css'

type Backend = 'ts' | 'wasm'
const local = import.meta.env?.MODE === 'wasm-experiment' && typeof location !== 'undefined' && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
type Quality = 'low' | 'balanced' | 'high'
type View = 'regular' | 'explode' | 'tour' | 'night'
const isView = (value: string | null): value is View =>
  value === 'regular' || value === 'explode' || value === 'tour' || value === 'night'
const parseNightSky = (): SkyStyle => {
  const raw = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('sky') : null
  return raw ? normalizeSkyStyle(raw) : NIGHT_BENCHMARK_SKY_STYLE
}
type Phase = 'setup' | 'preparing' | 'running' | 'result' | 'error'
interface FrameSample { at: number; interval: number; tick: number }
interface ArrivalSample { at: number; tick: number }
interface ResourceSample { at: number; cpu: number | null; gpu: number | null; ram: number | null }
interface Result {
  station: string
  stationId: ExampleStationId
  backend: Backend
  wasmSearches: number
  ticks: number
  activeLevel: number
  quality: Quality
  upscalingMode: UpscalingMode
  view: View
  frames: FrameSample[]
  arrivals: ArrivalSample[]
  levelSwitches: TourLevelSwitchRecord[]
  resources: ResourceSample[]
  stats: NonNullable<ReturnType<typeof summarizeFrameIntervals>>
  browser: string
  gpu: string
  cpuCores: number | null
  memoryGb: number | null
  viewport: string
  pixelRatio: number
  cells: number
  modules: number
}

const DURATION_MS = 30_000
const SPEED = 16
const LOCKED_GAME_EVENTS = [
  'click', 'dblclick', 'auxclick', 'contextmenu', 'pointerdown', 'pointerup', 'pointermove',
  'pointercancel', 'mousedown', 'mouseup', 'mousemove', 'wheel', 'touchstart', 'touchmove',
  'touchend', 'keydown', 'keyup',
] as const

function stationLabel(id: ExampleStationId, language: string): string {
  const copy = BENCHMARK_COPY[language === 'en' ? 'en' : 'zh']
  return copy[id]
}
function browserLabel(userAgent: string): string {
  if (/Edg\/(\d+)/.test(userAgent)) return `Edge ${userAgent.match(/Edg\/(\d+)/)?.[1]}`
  if (/Chrome\/(\d+)/.test(userAgent)) return `Chrome ${userAgent.match(/Chrome\/(\d+)/)?.[1]}`
  if (/Firefox\/(\d+)/.test(userAgent)) return `Firefox ${userAgent.match(/Firefox\/(\d+)/)?.[1]}`
  if (/Version\/(\d+).*Safari/.test(userAgent)) return `Safari ${userAgent.match(/Version\/(\d+)/)?.[1]}`
  return 'Browser'
}

function viewLabel(view: View, copy: ReturnType<typeof benchmarkCopy>): string {
  return view === 'explode' ? copy.explode : view === 'tour' ? copy.tour : view === 'night' ? copy.night : copy.normal
}

function sceneFor(view: View): {
  framesRendered: number
  zoomBy: (factor: number) => void
  orbitBy: (dxPx: number, dyPx: number) => void
  panByScreenFraction: (rightFraction: number, forwardFraction: number) => void
  setPreset: (name: 'iso' | 'plan' | 'front' | 'side' | 'custom') => void
  setLevel: (z: number, ghost: boolean) => void
  frame: () => void
  setViewDirection: (direction: THREE.Vector3, useOrtho: boolean) => void
  captureEditorView?: () => { position: THREE.Vector3; target: THREE.Vector3 }
  renderer: { domElement: HTMLCanvasElement; getContext: () => WebGLRenderingContext | WebGL2RenderingContext; render: (scene: THREE.Scene, camera: THREE.Camera) => void }
} | null {
  const host = window as typeof window & { __benchmarkScene?: typeof window.__scene }
  return (view === 'explode' ? host.__benchmarkScene : window.__scene) ?? null
}

function waitUntil(predicate: () => boolean, timeoutMs: number, message: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = performance.now()
    const poll = (): void => {
      if (predicate()) { resolve(); return }
      if (performance.now() - started > timeoutMs) { reject(new Error(message)); return }
      window.setTimeout(poll, 100)
    }
    poll()
  })
}

function graphPath(frames: FrameSample[], width: number, height: number): string {
  if (!frames.length) return ''
  const maxFps = 60
  return frames.map((frame, index) => {
    const x = Math.min(width, Math.max(0, frame.at / DURATION_MS * width))
    const fps = Math.min(maxFps, 1000 / frame.interval)
    const y = height - fps / maxFps * height
    return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
  }).join(' ')
}

function resourcePath(samples: ResourceSample[], metric: 'cpu' | 'gpu' | 'ram', width: number, height: number, max: number): string {
  let hasPoint = false
  return samples.flatMap(sample => {
    const value = sample[metric]
    if (value === null) return []
    const x = Math.min(width, Math.max(0, sample.at / DURATION_MS * width))
    const y = height - Math.min(max, Math.max(0, value)) / max * height
    const command = hasPoint ? 'L' : 'M'
    hasPoint = true
    return [`${command}${x.toFixed(1)},${y.toFixed(1)}`]
  }).join(' ')
}

function ResourceChart({ result, copy }: { result: Result; copy: ReturnType<typeof benchmarkCopy> }): React.ReactElement {
  const width = 1000, height = 240, viewHeight = 320
  const ramValues = result.resources.flatMap(sample => sample.ram === null ? [] : [sample.ram])
  const maxRam = Math.max(256, Math.ceil(Math.max(0, ...ramValues) / 256) * 256)
  const paths = {
    cpu: resourcePath(result.resources, 'cpu', width, height, 100),
    gpu: resourcePath(result.resources, 'gpu', width, height, 100),
    ram: resourcePath(result.resources, 'ram', width, height, maxRam),
  }
  return <div className="benchmarkChartWrap benchmarkResourceChartWrap">
    <svg className="benchmarkChart" viewBox={`0 0 ${width + 75} ${viewHeight}`} role="img" aria-label={copy.resourceChart}>
      {[0, 25, 50, 75, 100].map(value => {
        const y = height - value / 100 * height
        return <g key={value}><line x1="0" x2={width} y1={y} y2={y} className="benchmarkGrid"/><text x="-12" y={y + 4} className="benchmarkAxis" textAnchor="end">{value}%</text><text x={width + 12} y={y + 4} className="benchmarkAxis">{Math.round(maxRam * value / 100)} MB</text></g>
      })}
      {[0, 5, 10, 15, 20, 25, 30].map(seconds => <text key={seconds} x={seconds / 30 * width} y={height + 25} className="benchmarkAxis" textAnchor={seconds === 0 ? 'start' : seconds === 30 ? 'end' : 'middle'}>{seconds}{copy.secShort}</text>)}
      {paths.cpu && <path d={paths.cpu} className="benchmarkResourceLine benchmarkCpuLine"/>}
      {paths.gpu && <path d={paths.gpu} className="benchmarkResourceLine benchmarkGpuLine"/>}
      {paths.ram && <path d={paths.ram} className="benchmarkResourceLine benchmarkRamLine"/>}
      <text x="0" y="-12" className="benchmarkAxisTitle">{copy.resourcePercent}</text>
      <text x={width} y="-12" className="benchmarkAxisTitle" textAnchor="end">{copy.ramMb}</text>
      <text x={width / 2} y={height + 65} className="benchmarkAxisTitle" textAnchor="middle">{copy.secondsWall}</text>
    </svg>
    <div className="benchmarkResourceLegend"><span className="benchmarkCpuKey">{copy.cpuUsage}</span><span className="benchmarkGpuKey">{copy.gpuUsage}</span><span className="benchmarkRamKey">{copy.ramUsage}</span></div>
    <div className="benchmarkChartNote">{copy.resourceNote}</div>
  </div>
}

function BenchmarkChart({ result, copy }: { result: Result; copy: ReturnType<typeof benchmarkCopy> }): React.ReactElement {
  const width = 1000, height = 280, viewHeight = 360
  const path = graphPath(result.frames, width, height)
  return <div className="benchmarkChartWrap">
    <svg className="benchmarkChart" viewBox={`0 0 ${width} ${viewHeight}`} role="img" aria-label={copy.fpsChart}>
      {[0, 15, 30, 45, 60].map((fps) => {
        const y = height - fps / 60 * height
        return <g key={fps}><line x1="0" x2={width} y1={y} y2={y} className="benchmarkGrid"/><text x="-12" y={y + 4} className="benchmarkAxis" textAnchor="end">{fps}</text></g>
      })}
      {[0, 5, 10, 15, 20, 25, 30].map((seconds) => <text key={seconds} x={seconds / 30 * width} y={height + 25} className="benchmarkAxis" textAnchor={seconds === 0 ? 'start' : seconds === 30 ? 'end' : 'middle'}>{seconds}{copy.secShort}</text>)}
      {path && <path d={path} className="benchmarkLine"><title>{copy.capped}</title></path>}
      {result.arrivals.map(({ at, tick }, index) => {
        const x = at / DURATION_MS * width
        return <g key={`${tick}-${index}`}><line x1={x} x2={x} y1="0" y2={height} className="benchmarkArrival"/><text x={Math.min(width - 42, x + 4)} y={14 + (index % 2) * 14} className="benchmarkArrivalLabel">{copy.tick} {tick}</text></g>
      })}
      {result.levelSwitches.map(({ at, level, key }, index) => {
        const x = Math.min(width, Math.max(0, at / DURATION_MS * width))
        return <g key={`lvl-${at}-${level}-${index}`}><line x1={x} x2={x} y1="0" y2={height} className="benchmarkLevelSwitch"/><text x={Math.min(width - 56, x + 4)} y={height - 6 - (index % 2) * 13} className="benchmarkLevelSwitchLabel">{key} {level}m</text></g>
      })}
      <text x="0" y="-12" className="benchmarkAxisTitle">FPS</text>
      <text x={width / 2} y={height + 65} className="benchmarkAxisTitle" textAnchor="middle">{copy.secondsWall}</text>
    </svg>
    <div className="benchmarkChartNote">{result.levelSwitches.length > 0 ? copy.tourChartNote : copy.chartNote}</div>
  </div>
}

export function BenchmarkRoute(): React.ReactElement {
  const language = useLanguage()
  const copy = benchmarkCopy(language)
  const [backend, setBackend] = useState<Backend>(() => local && new URLSearchParams(location.search).get('sim') === 'wasm' ? 'wasm' : 'ts')
  const [stationId, setStationId] = useState<ExampleStationId>('tianhe')
  const [quality, setQuality] = useState<Quality>('low')
  const [upscalingMode, setUpscalingMode] = useState<UpscalingMode>('native')
  const detailLabels: Record<Quality, string> = { low: copy.detailLow, balanced: copy.detailBalanced, high: copy.detailHigh }
  const fsrLabels: Record<UpscalingMode, string> = { native: copy.fsrOff, ultra: copy.fsrUltra, quality: copy.fsrQuality, balanced: copy.fsrBalanced, performance: copy.fsrPerformance }
  const [view, setView] = useState<View>(() => {
    const param = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('view') : null
    return isView(param) ? param : 'regular'
  })
  const [phase, setPhase] = useState<Phase>('setup')
  const [remaining, setRemaining] = useState(30)
  const [loadingProgress, setLoadingProgress] = useState(0)
  const [loadingStep, setLoadingStep] = useState('')
  const [appMounted, setAppMounted] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState('')
  const controlsLocked = phase === 'preparing' || phase === 'running'

  useLayoutEffect(() => {
    document.body.dataset.metroBenchmarkActive = 'true'
    window.dispatchEvent(new CustomEvent('metro:benchmark-mode', { detail: { active: true } }))
    return () => {
      delete document.body.dataset.metroBenchmarkActive
      window.dispatchEvent(new CustomEvent('metro:benchmark-mode', { detail: { active: false } }))
    }
  }, [])

  useEffect(() => {
    if (!controlsLocked) {
      delete document.body.dataset.metroBenchmarkLocked
      return
    }
    document.body.dataset.metroBenchmarkLocked = 'true'
    const block = (event: Event): void => {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    for (const type of LOCKED_GAME_EVENTS) window.addEventListener(type, block, { capture: true, passive: false })
    return () => {
      delete document.body.dataset.metroBenchmarkLocked
      for (const type of LOCKED_GAME_EVENTS) window.removeEventListener(type, block, true)
    }
  }, [controlsLocked])

  const begin = async (): Promise<void> => {
    const savedUpscalingMode = useStore.getState().upscalingMode
    setError('')
    setResult(null)
    setRemaining(30)
    setPhase('preparing')
    setAppMounted(false)
    setLoadingProgress(4)
    setLoadingStep(copy.booting)
    document.body.dataset.metroBenchmarkLocked = 'true'
    // The benchmark choice owns this run; apply it without changing the player's saved preference.
    useStore.setState({ graphicsQuality: quality, upscalingMode })
    window.__scene?.keys.clear()
    window.__benchmarkScene?.keys.clear()
    // Paint the loading screen before loading the station and mounting the game.
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    const store = useStore.getState()
    store.setPlaying(false)
    setLoadingStep(copy.loadingStation)
    setLoadingProgress(18)
    prepareBenchmarkWorker(backend)
    store.loadReference(stationId)
    // Apply benchmark preset flags after `loadReference` resets per-station state.
    const loadedStore = useStore.getState()
    loadedStore.setSpeed(SPEED)
    loadedStore.setExplodedView(view === 'explode')
    loadedStore.setHideUI((view === 'regular' && stationId === 'tanwei') || view === 'night')
    loadedStore.setHideGround(view === 'regular' && stationId === 'zoo')
    loadedStore.setGhostOther(true)
    // The Regular preset fixes the storey each demo is measured at: the Zoo
    // platform and the Tianhe Park concourse. Tanwei keeps its opening level.
    // The Camera tour and Night presets open on each station's scripted starting storey.
    const tourPlan = view === 'tour' || view === 'night' ? cameraTourPlanFor(stationId, view) : null
    if (tourPlan) useStore.getState().setActiveZ(tourPlan.initialLevel)
    else if (view === 'regular' && stationId === 'zoo') useStore.getState().setActiveZ(-15)
    else if (view === 'regular' && stationId === 'tianhe') useStore.getState().setActiveZ(-5)
    try {
      await waitUntil(() => !!window.__metro?.getState().metrics, 90_000, copy.setupError)
      if (backend === 'wasm') {
        await waitUntil(() => {
          const routing = benchmarkRoutingDiagnostic()
          return routing?.status === 'fallback' || routing?.backend === 'wasm'
        }, 30_000, copy.wasmError)
        const routing = benchmarkRoutingDiagnostic()
        if (routing?.status === 'fallback') throw new Error(routing.reason ?? copy.wasmError)
      }
      setLoadingStep(copy.preparingScene)
      setLoadingProgress(48)
      setAppMounted(true)
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      if (view === 'explode') {
        await waitUntil(() => document.querySelector('.explodedViewer')?.getAttribute('data-ready') === 'true' && !!sceneFor(view), 60_000, copy.explodedError)
      } else {
        await waitUntil(() => {
          const scene = sceneFor(view) as unknown as {
            framesRendered: number
            isStationReady?: () => boolean
            ctx?: { stationData?: { cells?: unknown[] } }
          } | null
          const station = window.__metro?.getState().station
          return !!scene && (scene.isStationReady?.() ?? true) && scene.framesRendered > 1 && !!station && scene.ctx?.stationData?.cells?.length === station.cells.length
        }, 90_000, copy.stationError)
      }
      setLoadingProgress(78)
      setLoadingStep(copy.settling)
      if (view === 'night') {
        const currentStore = useStore.getState()
        currentStore.setSkyStyle(parseNightSky())
        currentStore.seekToTimeOfDay(NIGHT_BENCHMARK_TIME_OF_DAY_SEC)
      }
      const scene = sceneFor(view)
      if (!scene) throw new Error(copy.rendererError)
      if (view === 'regular') {
        // Camera zoom factors scale distance/frustum. 2/3 distance gives the
        // requested 50% closer preset without changing the game's camera state.
        if (stationId === 'zoo') scene.setViewDirection(new THREE.Vector3(-1, 1, 1), false)
        scene.zoomBy(2 / 3)
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      } else if (tourPlan) {
        if (tourPlan.initialDirection) {
          scene.setViewDirection(new THREE.Vector3(...tourPlan.initialDirection), false)
        } else {
          scene.setPreset('iso')
        }
        scene.setLevel(tourPlan.initialLevel, true)
        scene.frame()
        scene.zoomBy(tourPlan.initialZoom)
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      }
      // Wait for deferred Blender train GLBs, parked consist creation, Hide UI
      // batch sync, and KHR_parallel_shader_compile programs to finish before
      // starting the timed playback window.
      await (scene as unknown as { waitForBenchmarkReady?: () => Promise<void> }).waitForBenchmarkReady?.()
      await new Promise((resolve) => window.setTimeout(resolve, 400))
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      setLoadingProgress(100)
      setPhase('running')
      const frames: FrameSample[] = []
      const arrivals: ArrivalSample[] = []
      const levelSwitches: TourLevelSwitchRecord[] = []
      const resources: ResourceSample[] = []
      const capturedPose = tourPlan ? scene.captureEditorView?.() : undefined
      const tourDriver = tourPlan
        ? new CameraTourDriver(
            stationId,
            capturedPose
              ? {
                  centerX: capturedPose.target.x,
                  centerY: capturedPose.target.y,
                  initialDistance: capturedPose.position.distanceTo(capturedPose.target),
                }
              : undefined,
            view === 'night' ? 'night' : 'tour',
          )
        : null
      const gl = scene.renderer.getContext() as WebGL2RenderingContext
      const timerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2')
      const pendingGpu: WebGLQuery[] = []
      let gpuMs = 0
      let cpuMs = 0
      const originalRender = scene.renderer.render
      scene.renderer.render = function (...args: Parameters<typeof originalRender>): ReturnType<typeof originalRender> {
        const query = timerExt && pendingGpu.length < 16 ? gl.createQuery() : null
        const startedRender = performance.now()
        if (query) gl.beginQuery(timerExt.TIME_ELAPSED_EXT, query)
        try { return originalRender.apply(this, args) }
        finally {
          cpuMs += performance.now() - startedRender
          if (query) { gl.endQuery(timerExt!.TIME_ELAPSED_EXT); pendingGpu.push(query) }
        }
      }
      const pollGpu = (): void => {
        if (!timerExt) return
        const disjoint = gl.getParameter(timerExt.GPU_DISJOINT_EXT) as boolean
        for (let i = pendingGpu.length - 1; i >= 0; i--) {
          const query = pendingGpu[i]
          if (disjoint || gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
            if (!disjoint) gpuMs += Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6
            gl.deleteQuery(query)
            pendingGpu.splice(i, 1)
          }
        }
      }
      const memoryApi = performance as Performance & { memory?: { usedJSHeapSize?: number } }
      let lastSubmitted = performance.now()
      let submittedCount = scene.framesRendered
      let lastArrivals = window.__metro!.getState().metrics?.trainArrivals ?? 0
      let displayedSecond = 30
      const started = performance.now()
      const storeApi = window.__metro!
      const initialSearches = benchmarkRoutingDiagnostic()?.searches ?? 0
      const initialTick = storeApi.getState().metrics?.tick ?? 0
      storeApi.getState().setPlaying(true)
      await new Promise<void>((resolve) => {
        const sample = (): void => {
          const now = performance.now()
          pollGpu()
          const metrics = storeApi.getState().metrics
          if (scene.framesRendered !== submittedCount) {
            frames.push({ at: now - started, interval: now - lastSubmitted, tick: metrics?.tick ?? 0 })
            lastSubmitted = now
            submittedCount = scene.framesRendered
          }
          const count = metrics?.trainArrivals ?? lastArrivals
          if (count > lastArrivals) arrivals.push({ at: now - started, tick: metrics?.tick ?? 0 })
          lastArrivals = count
          const elapsed = now - started
          if (tourDriver) {
            const move = tourDriver.advance(elapsed)
            for (const step of move.levelSteps) {
              storeApi.getState().setActiveZ(step.level)
              scene.setLevel(step.level, true)
              scene.frame()
              levelSwitches.push({ at: elapsed, level: step.level, key: step.key })
            }
            if (Math.abs(move.orbitDx) > 1e-5 || Math.abs(move.orbitDy) > 1e-5) {
              scene.orbitBy(move.orbitDx, move.orbitDy)
            }
            if (Math.abs(move.zoomFactor - 1) > 1e-6) {
              scene.zoomBy(move.zoomFactor)
            }
            if (Math.abs(move.panRightFrac) > 1e-6 || Math.abs(move.panForwardFrac) > 1e-6) {
              scene.panByScreenFraction(move.panRightFrac, move.panForwardFrac)
            }
          }
          if (elapsed >= resources.length * 1000 + 1000 || resources.length === 0 && elapsed >= 1000) {
            const intervalMs = Math.min(1000, elapsed - (resources.length * 1000))
            resources.push({ at: elapsed, cpu: Math.min(100, cpuMs / Math.max(1, intervalMs) * 100), gpu: timerExt ? Math.min(100, gpuMs / Math.max(1, intervalMs) * 100) : null, ram: Number.isFinite(memoryApi.memory?.usedJSHeapSize) ? memoryApi.memory!.usedJSHeapSize! / (1024 * 1024) : null })
            cpuMs = 0
            gpuMs = 0
          }
          const nextSecond = Math.max(0, Math.ceil((DURATION_MS - elapsed) / 1000))
          if (nextSecond !== displayedSecond) {
            displayedSecond = nextSecond
            setRemaining(nextSecond)
          }
          if (elapsed >= DURATION_MS) resolve()
          else requestAnimationFrame(sample)
        }
        requestAnimationFrame(sample)
      })
      const routing = benchmarkRoutingDiagnostic()
      const finalTick = storeApi.getState().metrics?.tick ?? initialTick
      storeApi.getState().setPlaying(false)
      // Let completed asynchronous timer queries return before restoring the renderer.
      const drainStarted = performance.now()
      while (pendingGpu.length && performance.now() - drainStarted < 250) {
        pollGpu()
        if (pendingGpu.length) await new Promise(resolve => window.setTimeout(resolve, 10))
      }
      scene.renderer.render = originalRender
      pendingGpu.forEach(query => gl.deleteQuery(query))
      const intervals = frames.slice(1).map((frame) => frame.interval)
      const stats = summarizeFrameIntervals(intervals)
      if (!stats) throw new Error(copy.noFramesError)
      const debug = gl.getExtension('WEBGL_debug_renderer_info') as { UNMASKED_RENDERER_WEBGL: number } | null
      const gpu = debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER))
      const canvas = scene.renderer.domElement
      const current = storeApi.getState()
      const wasmSearches = (routing?.searches ?? 0) - initialSearches
      if (backend === 'wasm' && (routing?.backend !== 'wasm' || wasmSearches <= 0)) {
        throw new Error(routing?.reason ?? copy.wasmError)
      }
      setResult({ backend, wasmSearches, ticks: finalTick - initialTick, station: current.station.name, stationId, activeLevel: current.activeZ, quality, upscalingMode, view, frames, arrivals, resources, stats, levelSwitches,
        browser: navigator.userAgent, gpu, cpuCores: navigator.hardwareConcurrency || null,
        memoryGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null,
        viewport: `${canvas.clientWidth} × ${canvas.clientHeight}`, pixelRatio: window.devicePixelRatio,
        cells: current.station.cells.length, modules: current.station.modules.length })
      setPhase('result')
    } catch (cause) {
      useStore.getState().setPlaying(false)
      setError(cause instanceof Error ? cause.message : String(cause))
      setPhase('error')
    } finally {
      useStore.setState({ upscalingMode: savedUpscalingMode })
    }
  }

  const retry = (): void => {
    useStore.getState().setPlaying(false)
    useStore.getState().setExplodedView(false)
    setResult(null)
    setPhase('setup')
  }

  const nextLanguage: Language = language === 'en' ? 'zh-CN' : 'en'
  const languagePath = benchmarkLanguagePath(location.pathname, nextLanguage)
  const toggleLanguage = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
    event.preventDefault()
    setLanguage(nextLanguage)
    window.history.replaceState(null, '', `${languagePath}${location.search}${location.hash}`)
  }

  return <>
    {appMounted && (phase === 'preparing' || phase === 'running') && <App />}
    {phase !== 'preparing' && phase !== 'running' && <nav className="benchmarkLocale"><a href={languagePath} onClick={toggleLanguage}>{copy.language}</a></nav>}
    {phase === 'setup' && <main className="benchmarkPage"><section className="benchmarkSetup">
      <div className="benchmarkEyebrow">{copy.eyebrow}</div>
      <h1>{copy.title}</h1>
      <p>{copy.intro}</p>
      {local && <fieldset><legend>{copy.backend}</legend><div className="benchmarkChoices">
        <button type="button" aria-pressed={backend === 'ts'} onClick={() => setBackend('ts')}>TypeScript</button>
        <button type="button" aria-pressed={backend === 'wasm'} onClick={() => setBackend('wasm')}>WebAssembly</button>
      </div></fieldset>}
      <fieldset><legend>{copy.station}</legend>
        <div className="benchmarkChoices benchmarkStations" role="group" aria-label={copy.station}>
          {EXAMPLE_STATION_IDS.map(id => (
            <button key={id} type="button" data-station={id} aria-pressed={stationId === id} onClick={() => setStationId(id)}>{copy[id]}</button>
          ))}
        </div>
      </fieldset>
      <fieldset><legend>{copy.modelDetail}</legend><div className="benchmarkChoices">
        <button type="button" aria-pressed={quality === 'low'} onClick={() => setQuality('low')}>{copy.detailLow}</button>
        <button type="button" aria-pressed={quality === 'balanced'} onClick={() => setQuality('balanced')}>{copy.detailBalanced}</button>
        <button type="button" aria-pressed={quality === 'high'} onClick={() => setQuality('high')}>{copy.detailHigh}</button>
      </div></fieldset>
      <fieldset><legend>{copy.fsr}</legend>
        <div className="benchmarkChoices benchmarkFsrModes" role="group" aria-label={copy.fsr}>
          {(['ultra', 'quality', 'balanced', 'performance', 'native'] as const).map(mode => <button key={mode} type="button" aria-pressed={upscalingMode === mode} onClick={() => setUpscalingMode(mode)}>{fsrLabels[mode]}</button>)}
        </div>
      </fieldset>
      <fieldset><legend>{copy.view}</legend><div className="benchmarkChoices">
        <button type="button" data-view="regular" aria-pressed={view === 'regular'} onClick={() => setView('regular')}>{copy.normal}</button>
        <button type="button" data-view="explode" aria-pressed={view === 'explode'} onClick={() => setView('explode')}>{copy.explode}</button>
        <button type="button" data-view="tour" aria-pressed={view === 'tour'} onClick={() => setView('tour')}>{copy.tour}</button>
        <button type="button" data-view="night" aria-pressed={view === 'night'} onClick={() => setView('night')}>{copy.night}</button>
      </div></fieldset>
      <button className="benchmarkStart" type="button" onClick={() => void begin()}>{copy.start}</button>
      <small>{copy.keepVisible}</small>
    </section></main>}
    {phase === 'preparing' && <section className="benchmarkLoadingScreen" role="status" aria-live="polite">
      <div className="benchmarkLoadingCard">
        <div className="benchmarkEyebrow">{copy.preparing}</div>
        <h1>{copy[stationId]}</h1>
        <p>{loadingStep || copy.loading}</p>
        <div className="benchmarkProgressTrack" role="progressbar" aria-label={copy.preparing} aria-valuemin={0} aria-valuemax={100} aria-valuenow={loadingProgress}>
          <span style={{ width: `${loadingProgress}%` }}/>
        </div>
        <div className="benchmarkLoadingMeta"><span>{loadingProgress}%</span><span>{copy.controlsLocked}</span></div>
      </div>
    </section>}
    {phase === 'running' && <aside className="benchmarkHud"><div><b>{copy.running}</b><span>{`${remaining}${copy.seconds} · ${copy[stationId]} · ${detailLabels[quality]} · ${copy.fsr}: ${fsrLabels[upscalingMode]} · ${viewLabel(view, copy)} · ${copy.controlsLocked}`}</span></div></aside>}
    {(phase === 'error' || phase === 'result') && <main className="benchmarkPage benchmarkResultsPage">
      {phase === 'error' ? <section className="benchmarkSetup"><h1>{copy.couldNotFinish}</h1><p role="alert">{error}</p><button type="button" className="benchmarkStart" onClick={retry}>{copy.back}</button></section> : result && <article className="benchmarkResult">
        <header className="benchmarkResultHeader"><div><div className="benchmarkEyebrow">{copy.first30}</div><h1>{stationLabel(result.stationId, language)}</h1><p>{detailLabels[result.quality]} · {copy.fsr}: {fsrLabels[result.upscalingMode]} · 16× · {browserLabel(result.browser)} / {result.gpu}</p></div><button type="button" onClick={retry}>{copy.again}</button></header>
        <div className="benchmarkMetricRow"><div><span>{copy.average}</span><strong>{result.stats.averageFps.toFixed(2)}</strong></div><div><span>{copy.low1}</span><strong>{result.stats.onePercentLowFps.toFixed(2)}</strong></div><div><span>{copy.worst}</span><strong>{result.stats.worstFrameMs.toFixed(0)} <small>ms</small></strong></div><div><span>{copy.view}</span><strong>{viewLabel(result.view, copy)}</strong></div></div>
        <BenchmarkChart result={result} copy={copy}/>
        <section className="benchmarkFrameTimeSection"><h2>{copy.frameTimeTitle}</h2><FrameTimeChart frames={result.frames} arrivals={result.arrivals} stats={result.stats} copy={copy} levelSwitches={result.levelSwitches}/></section>
        <section className="benchmarkResourceSection"><h2>{copy.resourceUsage}</h2><ResourceChart result={result} copy={copy}/></section>
        <section className="benchmarkHardware"><h2>{copy.hardware}</h2><dl>
          <div><dt>{copy.browser}</dt><dd>{result.browser}</dd></div><div><dt>{copy.gpu}</dt><dd>{result.gpu}</dd></div>
          <div><dt>{copy.cores}</dt><dd>{result.cpuCores ?? copy.unavailable}</dd></div><div><dt>{copy.memory}</dt><dd>{result.memoryGb ? `${result.memoryGb} GB` : copy.unavailable}</dd></div>
          <div><dt>{copy.viewport}</dt><dd>{result.viewport} {copy.dpr} {result.pixelRatio.toFixed(2)}</dd></div><div><dt>{copy.geometry}</dt><dd>{result.cells.toLocaleString()} {copy.cells} · {result.modules.toLocaleString()} {copy.modules}</dd></div>
          <div><dt>{copy.run}</dt><dd>{stationLabel(result.stationId, language)} · {detailLabels[result.quality]} · {copy.fsr}: {fsrLabels[result.upscalingMode]} · {viewLabel(result.view, copy)} · {result.view === 'tour' ? `${copy.tourMoves} · ` : result.view === 'night' ? `${copy.nightMoves} · ` : `${copy.level} ${result.activeLevel} m · ${result.view === 'regular' ? `${copy.zoom} · ` : ''}`}16× · 30{copy.secShort}</dd></div>
          <div><dt>{copy.backend}</dt><dd>{result.backend === 'wasm' ? 'WebAssembly' : 'TypeScript'} · {result.wasmSearches.toLocaleString()} {copy.wasmSearches} · {result.ticks.toLocaleString()} {copy.tick}</dd></div>
          <div><dt>{copy.samples}</dt><dd>{Math.max(0, result.frames.length - 1).toLocaleString()} {copy.intervals} · {result.arrivals.length} {copy.arrivals}{result.levelSwitches.length > 0 ? ` · ${result.levelSwitches.length} ${copy.levelSwitches}` : ''}</dd></div>
        </dl><p>{copy.intervalInfo}</p></section>
      </article>}
    </main>}
  </>
}
