// CctvMonitorSystem — maps placed `monitor` screens (12-pane control-room walls and
// 1-pane ceiling platform monitors) to the actual 3D field of view of station `cctv`
// cameras using a fully asynchronous, non-blocking pipeline:
//
// 1. Station edits never run CCTV catalog assignment or rendering synchronously:
//    `syncMonitors()` debounces and offloads `assignMonitorCctvsFromInputs()` to a
//    background Web Worker (`cctvWorker.ts`) using only compact CCTV/monitor metadata.
// 2. Offscreen captures never call `LevelSystem.applyLevel()` or mutate `ctx.hideUI`
//    or `EquipmentBatches`: same-storey cameras render in-place; cross-storey/sliced
//    cameras use a lightweight local visibility override scoped strictly to the camera's
//    storey band and `CCTV_FAR` radius.
// 3. GPU readback uses WebGL2 async PBOs (`PIXEL_PACK_BUFFER` + `fenceSync`) polled
//    with 0-timeout `clientWaitSync`, and transfers raw pixels zero-copy to `cctvWorker`
//    for off-thread linear->sRGB grading, scanlines, vignette, and OffscreenCanvas HUD
//    compositing (`ImageBitmap` blit back to the monitor `CanvasTexture`).

import * as THREE from 'three'
import {
  assignMonitorCctvsFromInputs,
  MONITOR_WALL_COLS,
  MONITOR_WALL_ROWS,
  type CctvCameraPose,
  type CctvModule,
  type MonitorAssignment,
  type MonitorModule,
} from '../../../sim/monitors.ts'
import { hangCeilingLocal } from '../../../sim/placement.ts'
import { hasAuthoredSolid } from '../../../sim/solidCellIndex.ts'
import { rotateLocal } from '../../../sim/track.ts'
import { STOREY_HEIGHT, normalizeLevelBase } from '../../../sim/constants.ts'
import { floorHeightAt, floorTopAt } from '../../../sim/floors.ts'
import { packKey, type Module, type StationData } from '../../../sim/types.ts'
import { t } from '../../../sim/i18n.ts'
import { BATCH_SOURCE_LAYER } from '../../batchGeometry.ts'
import { isSurfaceObject } from './renderable.ts'
import { SceneSystem, type SceneContext } from './SceneSystem.ts'
import type { LevelSystem } from './LevelSystem.ts'
import type { ModuleSystem } from './ModuleSystem.ts'
import type { ChunkSystem } from './ChunkSystem.ts'
import type { CrowdSystem } from './CrowdSystem.ts'
import type { TrainSystem } from './TrainSystem.ts'
import type { RoadTrafficSystem } from './RoadTrafficSystem.ts'
import {
  drawCctvHud,
  gradeCctvPixels,
  type CctvWorkerRequest,
  type CctvWorkerResponse,
} from './cctvWorker.ts'

const WALL_TILE_W = 256
const WALL_TILE_H = 128
const CEIL_TILE_W = 384
const CEIL_TILE_H = 256
const SCRATCH_RT_W = CEIL_TILE_W
const SCRATCH_RT_H = CEIL_TILE_H
const MONITOR_MAX_VIEW_DIST = 42
const STROBE_FRAME_INTERVAL = 14
const EDIT_COOLDOWN_MS = 220
const SYNC_DEBOUNCE_MS = 120
const WALL_FOV_DEG = 58
const CEIL_FOV_DEG = 52
const CCTV_NEAR = 0.22
const CCTV_FAR = 45
const OUTDOOR_SKY_COLOR = new THREE.Color(0x9ac1e4)
const UNDERGROUND_CLEAR_COLOR = new THREE.Color(0x0b0f16)

interface MonitorRuntime {
  readonly id: string
  readonly isWall: boolean
  readonly cols: number
  readonly rows: number
  readonly tileW: number
  readonly tileH: number
  readonly canvas: HTMLCanvasElement
  readonly context: CanvasRenderingContext2D
  readonly texture: THREE.CanvasTexture
  readonly material: THREE.MeshBasicMaterial
  root: THREE.Object3D | null
  screenMesh: THREE.Mesh | null
  assignment: MonitorAssignment
  /** Per-slot camera ID already painted, or null if dirty/uncaptured. */
  capturedIds: Array<string | null>
  /** Per-slot dirty flag (true = needs capture on next async opportunity). */
  dirty: boolean[]
  /** Per-slot in-flight flag (PBO readback or worker grading currently running). */
  inFlight: boolean[]
  /** World bounding sphere center + radius for fast visibility gating. */
  center: THREE.Vector3
  radius: number
  strobeCursor: number
}

interface CompilableProgram {
  isReady?: () => boolean
}

interface PendingPboReadback {
  pbo: WebGLBuffer
  sync: WebGLSync
  gl: WebGL2RenderingContext
  monitorId: string
  slotIndex: number
  cam: CctvCameraPose
  clockText: string
  isWall: boolean
  w: number
  h: number
}

export class CctvMonitorSystem extends SceneSystem {
  level!: LevelSystem
  modules!: ModuleSystem
  chunks!: ChunkSystem
  crowd!: CrowdSystem
  trains!: TrainSystem
  roads!: RoadTrafficSystem
  /** Optional callback wired by SceneRenderer to request a repaint when async work finishes. */
  onTextureUpdated: (() => void) | null = null

  private monitors = new Map<string, MonitorRuntime>()
  private catalog: CctvCameraPose[] = []
  /** Lazily indexed module roots per storey band for fast local cross-storey CCTV capture. */
  private rootsByBand = new Map<number, THREE.Object3D[]>()
  private rootsBandIndexDirty = true

  private renderTarget: THREE.WebGLRenderTarget | null = null
  private pbo: WebGLBuffer | null = null
  private pboGl: WebGL2RenderingContext | null = null
  private pendingReadback: PendingPboReadback | null = null
  private fallbackTileCanvas: HTMLCanvasElement | null = null
  private fallbackTileCtx: CanvasRenderingContext2D | null = null

  private readonly captureCam = new THREE.PerspectiveCamera(WALL_FOV_DEG, 2, CCTV_NEAR, CCTV_FAR)
  private readonly frustum = new THREE.Frustum()
  private readonly projScreen = new THREE.Matrix4()
  private readonly captureFrustum = new THREE.Frustum()
  private readonly captureProjScreen = new THREE.Matrix4()
  private readonly sphere = new THREE.Sphere()
  private readonly lookTarget = new THREE.Vector3()
  private compiledCctvMaterials = new WeakMap<THREE.Object3D, THREE.Material | THREE.Material[]>()
  private readonly pendingPrograms = new Set<CompilableProgram>()
  private frameCounter = 0
  private enabled = true
  private disposed = false

  // Async worker & debounce state
  private worker: Worker | null = null
  private workerInitTried = false
  private assignJobId = 0
  private gradeJobId = 0
  private pendingSyncData: StationData | null = null
  private syncTimer: ReturnType<typeof setTimeout> | null = null
  private cooldownTimer: ReturnType<typeof setTimeout> | null = null
  private syncIdleId: number | null = null
  private lastEditTime = 0
  private hasCompletedInitialSync = false

  constructor(ctx: SceneContext) {
    super(ctx)
    this.captureCam.up.set(0, 0, 1)
  }

  get hasMonitors(): boolean { return this.monitors.size > 0 }
  get cameraCount(): number { return this.catalog.length }

  setEnabled(on: boolean): void {
    this.enabled = on
  }

  /** Reset cached offscreen-RT shader precompile tracking (e.g. when active night light count changes). */
  invalidateCompiledPrograms(): void {
    this.compiledCctvMaterials = new WeakMap()
    this.pendingPrograms.clear()
  }

  /** Mark every bound monitor pane dirty so it re-snapshots asynchronously when next in view. */
  refreshAll(): void {
    this.lastEditTime = performance.now()
    for (const mon of this.monitors.values()) {
      for (let i = 0; i < mon.dirty.length; i++) {
        mon.dirty[i] = true
        mon.capturedIds[i] = null
      }
    }
  }

  /**
   * Schedule an asynchronous monitor catalog sync after `ModuleSystem.buildModules`.
   * Never blocks the edit commit or render frame — all catalog extraction and assignment
   * runs after a debounce/idle yield in the background `cctvWorker`.
   */
  syncMonitors(data: StationData): void {
    if (typeof document === 'undefined' || !this.enabled || this.disposed) return
    this.pendingSyncData = data
    this.rootsBandIndexDirty = true
    this.lastEditTime = performance.now()
    this.scheduleAsyncSync()
  }

  private scheduleAsyncSync(): void {
    if (this.syncTimer !== null) {
      clearTimeout(this.syncTimer)
      this.syncTimer = null
    }
    if (this.cooldownTimer !== null) {
      clearTimeout(this.cooldownTimer)
      this.cooldownTimer = null
    }
    if (this.syncIdleId !== null && typeof cancelIdleCallback === 'function') {
      cancelIdleCallback(this.syncIdleId)
      this.syncIdleId = null
    }
    const delay = this.hasCompletedInitialSync ? SYNC_DEBOUNCE_MS : 0
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null
      if (this.disposed) return
      const run = (): void => {
        this.syncIdleId = null
        if (this.disposed) return
        const data = this.pendingSyncData
        if (!data || data !== this.ctx.stationData) return
        this.dispatchAssignJob(data)
      }
      if (typeof requestIdleCallback === 'function') {
        this.syncIdleId = requestIdleCallback(run, { timeout: 500 })
      } else {
        run()
      }
    }, delay)
  }

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker
    if (this.workerInitTried || typeof Worker === 'undefined') return null
    this.workerInitTried = true
    try {
      const w = new Worker(new URL('./cctvWorker.ts', import.meta.url), { type: 'module' })
      w.onmessage = (ev: MessageEvent<CctvWorkerResponse>) => this.handleWorkerMessage(ev.data)
      w.onerror = () => {
        // Fall back gracefully if worker fails to load in a restricted environment.
        this.worker?.terminate()
        this.worker = null
      }
      this.worker = w
      return w
    } catch {
      return null
    }
  }

  /** Extract only compact CCTV + monitor metadata and dispatch catalog assignment off-thread. */
  private dispatchAssignJob(data: StationData): void {
    if (!this.enabled || this.disposed) return
    const cctvs: CctvModule[] = []
    const monitors: MonitorModule[] = []
    const mods = data.modules
    for (let i = 0; i < mods.length; i++) {
      const mod = mods[i]!
      if (mod.type === 'cctv') cctvs.push(mod)
      else if (mod.type === 'monitor') monitors.push(mod)
    }

    const jobId = ++this.assignJobId

    // Fast exit if no monitors exist in the station at all.
    if (monitors.length === 0) {
      this.applyAssignResult(jobId, [], [])
      return
    }

    const storeyHeight = data.storeyHeight ?? STOREY_HEIGHT
    const levelBase = normalizeLevelBase(data.levelBase, storeyHeight)

    // Precompute only each CCTV's ceiling local offset and the 3 forward sightline solid keys
    // via WeakMap-cached O(1) indexes (~0.05 ms for 72 CCTVs) so the worker never clones 150k cells.
    const ceilingLocals: Array<[string, number]> = []
    const solidKeyList: number[] = []
    const seenKeys = new Set<number>()
    for (let i = 0; i < cctvs.length; i++) {
      const mod = cctvs[i]!
      const variant = mod.cfg.variant === 'post' || mod.cfg.variant === 'ptz' || mod.cfg.variant === 'dome'
        ? mod.cfg.variant
        : 'bullet'
      const fallbackLocal = floorHeightAt(mod.z, data.floors, levelBase, storeyHeight) - 1
      const ceiling = variant === 'post' ? 4 : hangCeilingLocal(mod, data.cells, data.modules, fallbackLocal)
      ceilingLocals.push([mod.id, ceiling])
      const underside = mod.z + 1 + ceiling
      const downPitch = variant === 'bullet' ? 0.21 : 0.28
      const advance = variant === 'dome' ? 0.24 : 0.26
      const baseZ = variant === 'bullet'
        ? underside - 0.37 - 0.17 * Math.sin(downPitch)
        : variant === 'dome'
          ? underside - 0.173
          : underside - 0.49
      const checkZ = Math.floor(baseZ - advance * Math.sin(downPitch))
      const [rawFx, rawFy] = rotateLocal(mod.rot, 0, -1)
      const fx = rawFx || 0
      const fy = rawFy || 0
      for (let step = 1; step <= 3; step++) {
        const cx = mod.x + fx * step
        const cy = mod.y + fy * step
        if (hasAuthoredSolid(data.cells, cx, cy, checkZ)) {
          const k = packKey(cx, cy, checkZ)
          if (!seenKeys.has(k)) {
            seenKeys.add(k)
            solidKeyList.push(k)
          }
        }
      }
    }

    const solidKeys = new Float64Array(solidKeyList)
    const worker = this.ensureWorker()
    if (worker) {
      const msg: CctvWorkerRequest = {
        type: 'assign',
        jobId,
        levelBase,
        storeyHeight,
        floors: data.floors,
        cctvs,
        monitors,
        solidKeys,
        ceilingLocals,
      }
      worker.postMessage(msg, [solidKeys.buffer])
      return
    }

    // Async microtask fallback when Worker is unavailable.
    queueMicrotask(() => {
      if (this.disposed || jobId !== this.assignJobId) return
      const solidSet = new Set<number>(solidKeyList)
      const { catalog, byMonitor } = assignMonitorCctvsFromInputs({
        cctvs,
        monitors,
        levelBase,
        storeyHeight,
        floors: data.floors,
        solidKeys: solidSet,
        ceilingLocals: new Map(ceilingLocals),
      })
      this.applyAssignResult(jobId, catalog, [...byMonitor.entries()])
    })
  }

  private handleWorkerMessage(res: CctvWorkerResponse): void {
    if (this.disposed) return
    if (res.type === 'assignResult') {
      this.applyAssignResult(res.jobId, res.catalog, res.assignments)
      return
    }
    if (res.type === 'gradeResult') {
      this.applyGradeResult(res)
    }
  }

  private applyAssignResult(
    jobId: number,
    catalog: CctvCameraPose[],
    assignments: Array<[string, MonitorAssignment]>,
  ): void {
    if (this.disposed || jobId !== this.assignJobId) return
    const data = this.ctx.stationData
    if (!data) return

    this.hasCompletedInitialSync = true
    this.catalog = catalog
    const byMonitor = new Map<string, MonitorAssignment>(assignments)
    const activeIds = new Set<string>()
    const hasCctvs = catalog.length > 0
    const changedRoots = new Set<THREE.Object3D>()
    let needsRender = false

    for (const root of this.modules.moduleMeshes.children) {
      if (root.userData.moduleType !== 'monitor') continue
      const mod = root.userData.module as Extract<Module, { type: 'monitor' }> | undefined
      if (!mod) continue
      const assignment = byMonitor.get(mod.id)
      if (!assignment || !hasCctvs) {
        if (this.restoreDecorativeScreen(root)) {
          changedRoots.add(root)
          needsRender = true
        }
        continue
      }
      activeIds.add(mod.id)
      let runtime = this.monitors.get(mod.id)
      const isWall = assignment.mount === 'wall'
      if (runtime && runtime.isWall !== isWall) {
        this.disposeMonitor(runtime)
        this.monitors.delete(mod.id)
        runtime = undefined
      }
      if (!runtime) {
        runtime = this.createMonitorRuntime(mod.id, assignment)
        this.monitors.set(mod.id, runtime)
      } else {
        runtime.assignment = assignment
      }
      if (this.attachScreenToRoot(runtime, root, mod, data)) {
        changedRoots.add(root)
        needsRender = true
      }
      // Mark slots dirty lazily (will be captured 1 tile at a time after edit cooldown).
      for (let i = 0; i < runtime.dirty.length; i++) {
        runtime.dirty[i] = true
      }
      if (this.paintStandbyPlaceholders(runtime)) needsRender = true
    }

    // Update ONLY the monitor roots whose `cctvMode` transitioned via local delta (~0.5 ms),
    // never invalidating the whole station's 76k-module EquipmentBatches cache.
    if (changedRoots.size > 0) {
      for (const root of changedRoots) this.level?.applyGroupLevel(root, 'module')
      this.modules.syncChangedEquipmentRoots(changedRoots)
    }

    for (const [id, runtime] of [...this.monitors]) {
      if (activeIds.has(id)) continue
      this.disposeMonitor(runtime)
      this.monitors.delete(id)
    }

    if (needsRender || this.monitors.size > 0) this.onTextureUpdated?.()
  }

  private applyGradeResult(res: Extract<CctvWorkerResponse, { type: 'gradeResult' }>): void {
    const mon = this.monitors.get(res.monitorId)
    if (!mon || res.slotIndex < 0 || res.slotIndex >= mon.dirty.length) {
      res.bitmap?.close()
      return
    }
    mon.inFlight[res.slotIndex] = false

    const col = res.slotIndex % mon.cols
    const row = Math.floor(res.slotIndex / mon.cols)
    const ox = col * res.w
    const oy = row * res.h
    const g = mon.context

    if (res.bitmap) {
      g.drawImage(res.bitmap, 0, 0, res.w, res.h, ox, oy, res.w, res.h)
      res.bitmap.close()
    } else if (res.gradedPixels) {
      const ctx = this.ensureFallbackTileCtx(res.w, res.h)
      if (ctx && this.fallbackTileCanvas) {
        const img = new ImageData(new Uint8ClampedArray(res.gradedPixels), res.w, res.h)
        ctx.putImageData(img, 0, 0)
        g.drawImage(this.fallbackTileCanvas, 0, 0, res.w, res.h, ox, oy, res.w, res.h)
        drawCctvHud(g, ox, oy, res.w, res.h, res.isWall, res.label, res.floorCode, res.clockText)
      }
    }

    mon.dirty[res.slotIndex] = false
    mon.capturedIds[res.slotIndex] = res.camModuleId
    mon.texture.needsUpdate = true
    this.onTextureUpdated?.()
  }

  private ensureFallbackTileCtx(w: number, h: number): CanvasRenderingContext2D | null {
    if (typeof document === 'undefined') return null
    if (!this.fallbackTileCanvas || this.fallbackTileCanvas.width !== w || this.fallbackTileCanvas.height !== h) {
      this.fallbackTileCanvas = document.createElement('canvas')
      this.fallbackTileCanvas.width = w
      this.fallbackTileCanvas.height = h
      this.fallbackTileCtx = this.fallbackTileCanvas.getContext('2d')
    }
    return this.fallbackTileCtx
  }

  private createMonitorRuntime(id: string, assignment: MonitorAssignment): MonitorRuntime {
    const isWall = assignment.mount === 'wall'
    const cols = isWall ? MONITOR_WALL_COLS : 1
    const rows = isWall ? MONITOR_WALL_ROWS : 1
    const tileW = isWall ? WALL_TILE_W : CEIL_TILE_W
    const tileH = isWall ? WALL_TILE_H : CEIL_TILE_H
    const canvas = document.createElement('canvas')
    canvas.width = cols * tileW
    canvas.height = rows * tileH
    const context = canvas.getContext('2d')!
    context.fillStyle = '#070b10'
    context.fillRect(0, 0, canvas.width, canvas.height)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.minFilter = THREE.LinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.generateMipmaps = false
    const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false })
    const slotCount = cols * rows
    return {
      id,
      isWall,
      cols,
      rows,
      tileW,
      tileH,
      canvas,
      context,
      texture,
      material,
      root: null,
      screenMesh: null,
      assignment,
      capturedIds: new Array<string | null>(slotCount).fill(null),
      dirty: new Array<boolean>(slotCount).fill(true),
      inFlight: new Array<boolean>(slotCount).fill(false),
      center: new THREE.Vector3(),
      radius: isWall ? 2.2 : 0.8,
      strobeCursor: 0,
    }
  }

  private attachScreenToRoot(
    runtime: MonitorRuntime,
    root: THREE.Object3D,
    mod: Extract<Module, { type: 'monitor' }>,
    data: StationData,
  ): boolean {
    let changed = root.userData.cctvMode !== true
    root.userData.cctvMode = true
    // Hide the static decorative vector shapes so only the crisp CCTV quad renders (and batches skip them).
    for (const child of root.children) {
      if (child.name.startsWith('monitor-view-') || child.name === 'low-planar-artwork') {
        if (child.visible) changed = true
        child.visible = false
      }
    }
    let mesh = root.children.find((c): c is THREE.Mesh => c instanceof THREE.Mesh && c.name === 'monitor-cctv-screen')
    if (!mesh) {
      const wall = mod.cfg.mount === 'wall'
      const width = wall ? 3 : 0.96
      const height = wall ? 2 : 0.72
      const screenW = wall ? width - 0.04 : width - 0.16
      const screenH = wall ? height - 0.04 : height - 0.18
      const ceiling = hangCeilingLocal(mod, data.cells, data.modules)
      const z = wall ? 1.5 : ceiling - 0.9
      const y = wall ? -0.40 : 0
      const geo = new THREE.PlaneGeometry(screenW, screenH)
      mesh = new THREE.Mesh(geo, runtime.material)
      mesh.name = 'monitor-cctv-screen'
      mesh.userData.monitorScreen = true
      mesh.userData.base = runtime.material
      mesh.rotation.order = 'ZXY'
      mesh.rotation.x = Math.PI / 2
      if (wall) mesh.rotation.z = Math.PI
      mesh.position.set(0, y + (wall ? 0.107 : -0.107), z)
      root.add(mesh)
      changed = true
    } else {
      if (!mesh.visible) changed = true
      mesh.visible = true
      mesh.material = runtime.material
      mesh.userData.base = runtime.material
    }
    runtime.root = root
    runtime.screenMesh = mesh
    root.updateWorldMatrix(true, false)
    mesh.updateWorldMatrix(true, false)
    mesh.getWorldPosition(runtime.center)
    return changed
  }

  private restoreDecorativeScreen(root: THREE.Object3D): boolean {
    let changed = root.userData.cctvMode === true
    root.userData.cctvMode = false
    for (const child of [...root.children]) {
      if (child.name === 'monitor-cctv-screen') {
        if (child instanceof THREE.Mesh) child.geometry.dispose()
        root.remove(child)
        changed = true
      } else if (child.name.startsWith('monitor-view-') || child.name === 'low-planar-artwork') {
        if (!child.visible) changed = true
        child.visible = true
      }
    }
    return changed
  }

  /** Draw standby/unassigned tiles and subtle placeholder frames for not-yet-captured panes. */
  private paintStandbyPlaceholders(runtime: MonitorRuntime): boolean {
    const { context: g, cols, tileW, tileH, assignment } = runtime
    const total = assignment.slots.length
    let changed = false
    for (let i = 0; i < total; i++) {
      const cam = assignment.slots[i]
      if (cam && runtime.capturedIds[i] === cam.moduleId) continue
      const col = i % cols
      const row = Math.floor(i / cols)
      const ox = col * tileW
      const oy = row * tileH
      this.drawStandbyTile(g, ox, oy, tileW, tileH, cam)
      if (!cam) {
        runtime.dirty[i] = false
        runtime.capturedIds[i] = null
      }
      changed = true
    }
    if (changed) runtime.texture.needsUpdate = true
    return changed
  }

  private drawStandbyTile(
    g: CanvasRenderingContext2D,
    ox: number, oy: number, w: number, h: number,
    cam: CctvCameraPose | null,
  ): void {
    g.fillStyle = '#080e14'
    g.fillRect(ox, oy, w, h)
    // Subtle dark grid lines
    g.strokeStyle = 'rgba(114, 153, 148, 0.14)'
    g.lineWidth = 1
    for (let x = ox + 24; x < ox + w; x += 24) {
      g.beginPath(); g.moveTo(x, oy); g.lineTo(x, oy + h); g.stroke()
    }
    for (let y = oy + 24; y < oy + h; y += 24) {
      g.beginPath(); g.moveTo(ox, y); g.lineTo(ox + w, y); g.stroke()
    }
    // Outer pane bezel
    g.strokeStyle = '#030507'
    g.lineWidth = 3
    g.strokeRect(ox + 1.5, oy + 1.5, w - 3, h - 3)

    g.fillStyle = 'rgba(139, 212, 220, 0.72)'
    g.font = `600 ${Math.max(10, Math.round(h * 0.105))}px ui-monospace, Consolas, monospace`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    const text = cam ? `${cam.label} · ${cam.floorCode}` : t('cctv_standby')
    g.fillText(text, ox + w * 0.5, oy + h * 0.5)
    g.textAlign = 'left'
    g.textBaseline = 'alphabetic'
  }

  /**
   * Non-blocking per-frame step called in `SceneRenderer.animate`.
   * 1. Polls any in-flight WebGL2 async PBO readback with 0 ms timeout and dispatches raw
   *    pixels to `cctvWorker` for off-thread grading + HUD compositing.
   * 2. After edit cooldown, enqueues at most ONE visible dirty/strobe tile per frame
   *    without ever calling `LevelSystem.applyLevel()` or rebuilding `EquipmentBatches`.
   */
  update(renderer: THREE.WebGLRenderer, mainCamera: THREE.Camera, now: number, standalone: boolean): boolean {
    if (!this.enabled || standalone || this.disposed) return false
    if (typeof document === 'undefined') return false

    // 1. Always poll in-flight async PBO readback first (0-timeout, non-blocking).
    if (this.pendingReadback) {
      this.pollPendingReadback()
      // Keep render loop ticking while PBO DMA is still completing.
      if (this.pendingReadback) return true
    }

    // 1b. Poll in-flight KHR_parallel_shader_compile programs for the offscreen CCTV RT.
    // Never call renderer.render() while background FXC/GLSL compilation is still running.
    if (this.pollPendingPrograms()) return true

    if (this.monitors.size === 0 || this.catalog.length === 0) return false

    // Never compete with an edit commit frame — wait until edits settle.
    const elapsedSinceEdit = now - this.lastEditTime
    if (elapsedSinceEdit < EDIT_COOLDOWN_MS) {
      if (this.hasPendingBursts() && this.cooldownTimer === null) {
        const waitMs = Math.max(16, Math.ceil(EDIT_COOLDOWN_MS - elapsedSinceEdit) + 16)
        this.cooldownTimer = setTimeout(() => {
          this.cooldownTimer = null
          if (!this.disposed) this.onTextureUpdated?.()
        }, waitMs)
      }
      return false
    }

    this.frameCounter++
    this.projScreen.multiplyMatrices(mainCamera.projectionMatrix, mainCamera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.projScreen)
    const camPos = mainCamera.position

    // Find monitors currently visible and close enough for the player to read.
    const visibleMonitors: MonitorRuntime[] = []
    for (const mon of this.monitors.values()) {
      if (!mon.root || !mon.root.visible || !mon.screenMesh || !mon.screenMesh.visible) continue
      const distSq = camPos.distanceToSquared(mon.center)
      if (distSq > MONITOR_MAX_VIEW_DIST * MONITOR_MAX_VIEW_DIST) continue
      this.sphere.set(mon.center, mon.radius)
      if (!this.frustum.intersectsSphere(this.sphere)) continue
      visibleMonitors.push(mon)
    }

    if (visibleMonitors.length === 0) return false

    const straightOpaqueNow = this.ctx.hideUI && !this.ctx.cutaway && !this.ctx.hideWalls && !this.ctx.autoCeiling
    const activeBand = this.ctx.activeZ
    const canCaptureSameStoreyInPlace = !this.ctx.cutaway && !this.ctx.hideWalls && !this.ctx.autoCeiling

    // 2. Pick at most ONE dirty slot on visible monitors (prioritizing same-storey in-place).
    let nextDirty: { mon: MonitorRuntime; slot: number; cam: CctvCameraPose; needsLocalOverride: boolean } | null = null
    for (const mon of visibleMonitors) {
      for (let i = 0; i < mon.dirty.length; i++) {
        if (!mon.dirty[i] || mon.inFlight[i]) continue
        const cam = mon.assignment.slots[i]
        if (!cam) { mon.dirty[i] = false; continue }
        const inPlace = straightOpaqueNow || (canCaptureSameStoreyInPlace && cam.storeyBandZ === activeBand)
        if (inPlace) {
          nextDirty = { mon, slot: i, cam, needsLocalOverride: false }
          break
        }
        if (!nextDirty) {
          nextDirty = { mon, slot: i, cam, needsLocalOverride: true }
        }
      }
      if (nextDirty && !nextDirty.needsLocalOverride) break
    }

    if (nextDirty) {
      this.enqueueOneTile(renderer, nextDirty.mon, nextDirty.slot, nextDirty.cam, nextDirty.needsLocalOverride, now)
      return true
    }

    // 3. Amortized security-cam strobe: 1 tile every STROBE_FRAME_INTERVAL frames while looking
    // at a monitor, ONLY for cameras on currently opaque storeys (0 visibility override!).
    if (this.frameCounter % STROBE_FRAME_INTERVAL === 0) {
      for (const mon of visibleMonitors) {
        const total = mon.assignment.slots.length
        for (let step = 0; step < total; step++) {
          const idx = (mon.strobeCursor + step) % total
          if (mon.inFlight[idx]) continue
          const cam = mon.assignment.slots[idx]
          if (!cam) continue
          const isOpaqueNow = straightOpaqueNow || (canCaptureSameStoreyInPlace && cam.storeyBandZ === activeBand)
          if (!isOpaqueNow) continue
          mon.strobeCursor = (idx + 1) % total
          this.enqueueOneTile(renderer, mon, idx, cam, false, now)
          return true
        }
      }
    }

    return false
  }

  /** True if any visible monitor still has uncaptured dirty slots ready to capture or an in-flight readback. */
  hasPendingBursts(): boolean {
    if (this.pendingReadback || this.pendingPrograms.size > 0) return true
    if (performance.now() - this.lastEditTime < EDIT_COOLDOWN_MS) return false
    for (const mon of this.monitors.values()) {
      if (!mon.root?.visible) continue
      for (let i = 0; i < mon.dirty.length; i++) {
        if ((mon.dirty[i] || mon.inFlight[i]) && mon.assignment.slots[i]) return true
      }
    }
    return false
  }

  private ensureScratch(): boolean {
    if (this.renderTarget) return true
    if (typeof document === 'undefined') return false
    this.renderTarget = new THREE.WebGLRenderTarget(SCRATCH_RT_W, SCRATCH_RT_H, {
      depthBuffer: true,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    })
    return true
  }

  private ensurePbo(gl: WebGL2RenderingContext): WebGLBuffer | null {
    if (this.pbo && this.pboGl === gl) return this.pbo
    const buf = gl.createBuffer()
    if (!buf) return null
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf)
    gl.bufferData(gl.PIXEL_PACK_BUFFER, SCRATCH_RT_W * SCRATCH_RT_H * 4, gl.STREAM_READ)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    this.pbo = buf
    this.pboGl = gl
    return buf
  }

  private ensureRootsBandIndex(): void {
    if (!this.rootsBandIndexDirty) return
    this.rootsBandIndexDirty = false
    this.rootsByBand.clear()
    const children = this.modules.moduleMeshes.children
    for (let i = 0; i < children.length; i++) {
      const root = children[i]!
      const levelZs = root.userData.levelZs as number[] | undefined
      const lz = root.userData.levelZ as number | undefined
      if (Array.isArray(levelZs) && levelZs.length > 0) {
        for (let j = 0; j < levelZs.length; j++) {
          const band = levelZs[j]!
          let list = this.rootsByBand.get(band)
          if (!list) { list = []; this.rootsByBand.set(band, list) }
          list.push(root)
        }
      } else if (lz !== undefined) {
        let list = this.rootsByBand.get(lz)
        if (!list) { list = []; this.rootsByBand.set(lz, list) }
        list.push(root)
      }
    }
  }

  private isWorldSceneChild(child: THREE.Object3D): boolean {
    if (child instanceof THREE.Light) return true
    if (
      child === this.modules.moduleMeshes ||
      child === this.modules.batches.root ||
      child === this.modules.surfaces.root ||
      child === this.trains.trainGroup ||
      child === this.roads.root ||
      child === this.crowd.agents ||
      child === this.crowd.agentHairs ||
      child === this.crowd.agentBags ||
      child === this.crowd.farAgents ||
      child === this.crowd.farAgentHairs ||
      child === this.crowd.blobs ||
      child.userData.stationStaff === true
    ) return true
    for (const group of this.chunks.levelGroups.values()) {
      if (child === group) return true
    }
    return false
  }

  /**
   * Render one CCTV tile into `this.renderTarget` and start an async WebGL2 PBO readback
   * (zero `LevelSystem.applyLevel()`, zero `EquipmentBatches` rebuild, zero GPU sync stall).
   */
  private enqueueOneTile(
    renderer: THREE.WebGLRenderer,
    mon: MonitorRuntime,
    slotIndex: number,
    cam: CctvCameraPose,
    needsLocalOverride: boolean,
    now: number,
  ): void {
    if (!this.ensureScratch()) return
    const rt = this.renderTarget!
    const w = mon.tileW
    const h = mon.tileH

    const prevTarget = renderer.getRenderTarget()
    const prevClearColor = new THREE.Color()
    renderer.getClearColor(prevClearColor)
    const prevClearAlpha = renderer.getClearAlpha()
    const prevLocalClipping = renderer.localClippingEnabled

    // Temporarily hide all non-world editor furniture (grid, cursor, ghosts, selection, etc.).
    const hiddenEditorChildren: THREE.Object3D[] = []
    for (const child of this.ctx.scene.children) {
      if (!child.visible || this.isWorldSceneChild(child)) continue
      child.visible = false
      hiddenEditorChildren.push(child)
    }

    // Local visibility/material restore list for cross-storey or sliced captures (zero applyLevel).
    const savedVis: Array<{ obj: THREE.Object3D; visible: boolean }> = []
    const savedMats: Array<{ mesh: THREE.Mesh | THREE.LineSegments; material: THREE.Material | THREE.Material[] }> = []
    const prevBatchesRootVis = this.modules.batches.root.visible
    let usedLocalOverride = false

    try {
      if (needsLocalOverride) {
        usedLocalOverride = true
        this.applyLocalStoreyOverride(cam, savedVis, savedMats)
      }

      this.captureCam.fov = mon.isWall ? WALL_FOV_DEG : CEIL_FOV_DEG
      this.captureCam.aspect = w / h
      this.captureCam.near = CCTV_NEAR
      this.captureCam.far = CCTV_FAR
      this.captureCam.position.set(cam.eye[0], cam.eye[1], cam.eye[2])
      this.lookTarget.set(
        cam.eye[0] + cam.forward[0],
        cam.eye[1] + cam.forward[1],
        cam.eye[2] + cam.forward[2],
      )
      this.captureCam.lookAt(this.lookTarget)
      this.captureCam.updateProjectionMatrix()
      this.captureCam.updateMatrixWorld(true)

      // Pack visible passengers inside this CCTV's frustum without mutating main-camera LOD state.
      this.crowd.renderAgents(now, this.captureCam, true, true)
      if (!usedLocalOverride) {
        this.modules.batches.updateDetail(this.captureCam, h)
      }
      this.modules.surfaces.updateDetail(this.captureCam)

      const levelBase = this.ctx.stationData?.levelBase ?? 0
      renderer.localClippingEnabled = false
      renderer.setClearColor(cam.storeyBandZ >= levelBase ? OUTDOOR_SKY_COLOR : UNDERGROUND_CLEAR_COLOR, 1)
      rt.viewport.set(0, 0, w, h)
      rt.scissor.set(0, 0, w, h)
      rt.scissorTest = true
      renderer.setRenderTarget(rt)
      renderer.clear(true, true, false)

      if (usedLocalOverride) {
        // Render directly from unbatched source meshes on layer 0 + BATCH_SOURCE_LAYER.
        this.captureCam.layers.enable(BATCH_SOURCE_LAYER)
        if (this.precompileCaptureView(renderer)) return
        renderer.render(this.ctx.scene, this.captureCam)
      } else {
        let deferredForCompile = false
        this.modules.batches.withHiddenSources(this.captureCam, () => {
          this.modules.moduleMeshes.withVisibleRoots(() => {
            if (this.precompileCaptureView(renderer)) {
              deferredForCompile = true
              return
            }
            renderer.render(this.ctx.scene, this.captureCam)
          })
        })
        if (deferredForCompile) return
      }
      rt.scissorTest = false

      mon.inFlight[slotIndex] = true
      this.startAsyncReadback(renderer, rt, mon, slotIndex, cam, w, h)
    } finally {
      if (usedLocalOverride) {
        this.captureCam.layers.disable(BATCH_SOURCE_LAYER)
        this.modules.batches.root.visible = prevBatchesRootVis
        for (let i = savedMats.length - 1; i >= 0; i--) {
          const entry = savedMats[i]!
          entry.mesh.material = entry.material
        }
        for (let i = savedVis.length - 1; i >= 0; i--) {
          const entry = savedVis[i]!
          entry.obj.visible = entry.visible
        }
      }
      renderer.setRenderTarget(prevTarget)
      renderer.setClearColor(prevClearColor, prevClearAlpha)
      renderer.localClippingEnabled = prevLocalClipping
      for (const child of hiddenEditorChildren) child.visible = true
    }
  }

  private pollPendingPrograms(): boolean {
    if (this.pendingPrograms.size === 0) return false
    for (const program of this.pendingPrograms) {
      if (typeof program.isReady !== 'function' || program.isReady()) {
        this.pendingPrograms.delete(program)
      }
    }
    return this.pendingPrograms.size > 0
  }

  /**
   * Kick off non-blocking `KHR_parallel_shader_compile` for any visible objects in
   * `captureCam` whose offscreen-RT shader program has not been compiled yet.
   * Returns `true` if background compilation is still running and `renderer.render()`
   * must be deferred to a subsequent frame to avoid blocking in `getProgramInfoLog()`.
   */
  private precompileCaptureView(renderer: THREE.WebGLRenderer): boolean {
    if (!renderer.extensions?.get('KHR_parallel_shader_compile')) return false
    this.captureProjScreen.multiplyMatrices(this.captureCam.projectionMatrix, this.captureCam.matrixWorldInverse)
    this.captureFrustum.setFromProjectionMatrix(this.captureProjScreen)

    const uncompiled: THREE.Object3D[] = []
    this.ctx.scene.traverseVisible((obj) => {
      const renderable = obj as THREE.Mesh & { isPoints?: boolean; isLine?: boolean; isSprite?: boolean; isInstancedMesh?: boolean; isBatchedMesh?: boolean }
      if (!(renderable.isMesh || renderable.isPoints || renderable.isLine || renderable.isSprite)) return
      if (!obj.layers.test(this.captureCam.layers)) return
      const mat = renderable.material
      if (!mat || this.compiledCctvMaterials.get(obj) === mat) return
      if (
        !renderable.isInstancedMesh &&
        !renderable.isBatchedMesh &&
        obj.frustumCulled &&
        renderable.geometry?.boundingSphere &&
        !this.captureFrustum.intersectsObject(obj)
      ) return
      uncompiled.push(obj)
    })

    if (uncompiled.length === 0) return false

    const existingPrograms = new Set<CompilableProgram>((renderer.info.programs ?? []) as CompilableProgram[])
    const subsetProxy = {
      traverse(cb: (o: THREE.Object3D) => void) {
        for (let i = 0; i < uncompiled.length; i++) cb(uncompiled[i]!)
      },
      traverseVisible() {},
    } as unknown as THREE.Object3D

    renderer.compile(subsetProxy, this.captureCam, this.ctx.scene)
    for (let i = 0; i < uncompiled.length; i++) {
      const obj = uncompiled[i]!
      this.compiledCctvMaterials.set(obj, (obj as THREE.Mesh).material)
    }

    const allPrograms = (renderer.info.programs ?? []) as CompilableProgram[]
    for (let i = 0; i < allPrograms.length; i++) {
      const prog = allPrograms[i]!
      if (existingPrograms.has(prog)) continue
      if (typeof prog.isReady === 'function' && !prog.isReady()) {
        this.pendingPrograms.add(prog)
      }
    }
    return this.pendingPrograms.size > 0
  }

  /**
   * Lightweight local override for a single cross-storey / sliced CCTV camera:
   * hides `batches.root` (1 boolean flip, zero rebuild) and temporarily reveals only
   * the camera's storey chunk meshes and nearby module roots within `CCTV_FAR`.
   */
  private applyLocalStoreyOverride(
    cam: CctvCameraPose,
    savedVis: Array<{ obj: THREE.Object3D; visible: boolean }>,
    savedMats: Array<{ mesh: THREE.Mesh | THREE.LineSegments; material: THREE.Material | THREE.Material[] }>,
  ): void {
    this.modules.batches.root.visible = false
    const storeyHeight = this.ctx.stationData?.storeyHeight ?? STOREY_HEIGHT
    const levelBase = this.ctx.stationData?.levelBase ?? 0
    const floors = this.ctx.stationData?.floors
    const targetBand = cam.storeyBandZ
    const aboveBand = floorTopAt(targetBand, floors, levelBase, storeyHeight)

    // Reveal chunk meshes on targetBand (and ceiling/floor slab on aboveBand) with base materials.
    for (const band of [targetBand, aboveBand]) {
      const group = this.chunks.levelGroups.get(band)
      if (!group) continue
      if (!group.visible) {
        savedVis.push({ obj: group, visible: group.visible })
        group.visible = true
      }
      for (const child of group.children) {
        const mesh = child as THREE.Mesh
        if (!mesh.isMesh) continue
        if (!mesh.visible) {
          savedVis.push({ obj: mesh, visible: mesh.visible })
          mesh.visible = true
        }
        const base = (this.chunks.outlineSet.has(mesh) ? mesh.userData.baseMaterial : mesh.userData.base) as THREE.Material | THREE.Material[] | undefined
        if (base && mesh.material !== base) {
          savedMats.push({ mesh, material: mesh.material })
          mesh.material = base
        }
      }
    }

    // Reveal only nearby module roots on targetBand within CCTV_FAR + margin.
    this.ensureRootsBandIndex()
    const bandRoots = this.rootsByBand.get(targetBand)
    if (bandRoots) {
      const ex = cam.eye[0]
      const ey = cam.eye[1]
      const maxDistSq = (CCTV_FAR + 6) * (CCTV_FAR + 6)
      for (let i = 0; i < bandRoots.length; i++) {
        const root = bandRoots[i]!
        if (root.userData.contactBlobKey !== undefined || root.userData.surfaceTile === true) continue
        const dx = root.position.x - ex
        const dy = root.position.y - ey
        if (dx * dx + dy * dy > maxDistSq) continue
        if (!root.visible) {
          savedVis.push({ obj: root, visible: root.visible })
          root.visible = true
        }
        root.traverse((o) => {
          if (!isSurfaceObject(o)) return
          const base = o.userData.base as THREE.Material | THREE.Material[] | undefined
          if (base && o.material !== base) {
            savedMats.push({ mesh: o as THREE.Mesh | THREE.LineSegments, material: o.material })
            o.material = base
          }
        })
      }
    }

    // Reveal active trains on targetBand.
    for (const train of this.trains.trainGroup.children) {
      if (train.userData.parked === true) continue
      const zs = train.userData.levelZs as number[] | undefined
      const lz = train.userData.levelZ as number | undefined
      const onBand = zs ? zs.includes(targetBand) : lz === targetBand
      if (!onBand) continue
      if (!train.visible) {
        savedVis.push({ obj: train, visible: train.visible })
        train.visible = true
      }
      train.traverse((o) => {
        if (!isSurfaceObject(o)) return
        const base = o.userData.base as THREE.Material | THREE.Material[] | undefined
        if (base && o.material !== base) {
          savedMats.push({ mesh: o as THREE.Mesh | THREE.LineSegments, material: o.material })
          o.material = base
        }
      })
    }
  }

  /**
   * Initiate a non-blocking WebGL2 PBO readback into `PIXEL_PACK_BUFFER` + `fenceSync`.
   * Falls back to `readRenderTargetPixels` + async worker grading on WebGL1.
   */
  private startAsyncReadback(
    renderer: THREE.WebGLRenderer,
    rt: THREE.WebGLRenderTarget,
    mon: MonitorRuntime,
    slotIndex: number,
    cam: CctvCameraPose,
    w: number,
    h: number,
  ): void {
    const gl = renderer.getContext()
    const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext
    if (isWebGL2) {
      const pbo = this.ensurePbo(gl)
      if (pbo) {
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo)
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0)
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
        if (sync) {
          gl.flush()
          this.pendingReadback = {
            pbo,
            sync,
            gl,
            monitorId: mon.id,
            slotIndex,
            cam,
            clockText: this.ctx.clockText || '',
            isWall: mon.isWall,
            w,
            h,
          }
          return
        }
      }
    }

    // Fallback when WebGL2 PBO/fenceSync is unavailable.
    const buf = new Uint8Array(w * h * 4)
    renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf)
    this.dispatchGradeJob(mon.id, slotIndex, cam, this.ctx.clockText || '', mon.isWall, w, h, buf)
  }

  private pollPendingReadback(): void {
    const pending = this.pendingReadback
    if (!pending) return
    const { gl, sync, pbo, w, h } = pending
    const status = gl.clientWaitSync(sync, 0, 0)
    if (status === gl.TIMEOUT_EXPIRED) return

    gl.deleteSync(sync)
    this.pendingReadback = null

    if (status === gl.WAIT_FAILED) {
      const mon = this.monitors.get(pending.monitorId)
      if (mon) mon.inFlight[pending.slotIndex] = false
      return
    }

    const buf = new Uint8Array(w * h * 4)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo)
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, buf)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)

    this.dispatchGradeJob(
      pending.monitorId,
      pending.slotIndex,
      pending.cam,
      pending.clockText,
      pending.isWall,
      w,
      h,
      buf,
    )
  }

  private dispatchGradeJob(
    monitorId: string,
    slotIndex: number,
    cam: CctvCameraPose,
    clockText: string,
    isWall: boolean,
    w: number,
    h: number,
    pixels: Uint8Array,
  ): void {
    const jobId = ++this.gradeJobId
    const worker = this.ensureWorker()
    if (worker) {
      const msg: CctvWorkerRequest = {
        type: 'grade',
        jobId,
        monitorId,
        slotIndex,
        camModuleId: cam.moduleId,
        label: cam.label,
        floorCode: cam.floorCode,
        clockText,
        isWall,
        w,
        h,
        pixels,
      }
      worker.postMessage(msg, [pixels.buffer])
      return
    }

    // Async microtask fallback when Worker is unavailable.
    queueMicrotask(() => {
      if (this.disposed) return
      const gradedPixels = gradeCctvPixels(pixels, w, h)
      this.applyGradeResult({
        type: 'gradeResult',
        jobId,
        monitorId,
        slotIndex,
        camModuleId: cam.moduleId,
        label: cam.label,
        floorCode: cam.floorCode,
        clockText,
        isWall,
        w,
        h,
        gradedPixels,
      })
    })
  }

  private disposeMonitor(mon: MonitorRuntime): void {
    if (mon.screenMesh && mon.root) {
      mon.screenMesh.geometry.dispose()
      mon.root.remove(mon.screenMesh)
    }
    mon.material.dispose()
    mon.texture.dispose()
  }

  dispose(): void {
    this.disposed = true
    if (this.syncTimer !== null) {
      clearTimeout(this.syncTimer)
      this.syncTimer = null
    }
    if (this.cooldownTimer !== null) {
      clearTimeout(this.cooldownTimer)
      this.cooldownTimer = null
    }
    if (this.syncIdleId !== null && typeof cancelIdleCallback === 'function') {
      cancelIdleCallback(this.syncIdleId)
      this.syncIdleId = null
    }
    if (this.pendingReadback) {
      this.pendingReadback.gl.deleteSync(this.pendingReadback.sync)
      this.pendingReadback = null
    }
    if (this.pbo && this.pboGl) {
      this.pboGl.deleteBuffer(this.pbo)
      this.pbo = null
      this.pboGl = null
    }
    if (this.worker) {
      this.worker.terminate()
      this.worker = null
    }
    for (const mon of this.monitors.values()) this.disposeMonitor(mon)
    this.monitors.clear()
    this.rootsByBand.clear()
    this.catalog = []
    this.pendingSyncData = null
    this.invalidateCompiledPrograms()
    this.renderTarget?.dispose()
    this.renderTarget = null
    this.fallbackTileCanvas = null
    this.fallbackTileCtx = null
  }
}
