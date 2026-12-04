// CctvMonitorSystem — maps placed `monitor` screens (12-pane control-room walls and
// 1-pane ceiling platform monitors) to the actual 3D field of view of station `cctv`
// cameras using lazy, amortized low-resolution offscreen snapshots (zero steady-state
// GPU cost when no monitor is in view).

import * as THREE from 'three'
import {
  assignMonitorCctvs,
  MONITOR_WALL_COLS,
  MONITOR_WALL_ROWS,
  type CctvCameraPose,
  type MonitorAssignment,
} from '../../../sim/monitors.ts'
import { hangCeilingLocal } from '../../../sim/placement.ts'
import { t } from '../../../sim/i18n.ts'
import type { Module, StationData } from '../../../sim/types.ts'
import { SceneSystem, type SceneContext } from './SceneSystem.ts'
import type { LevelSystem } from './LevelSystem.ts'
import type { ModuleSystem } from './ModuleSystem.ts'
import type { ChunkSystem } from './ChunkSystem.ts'
import type { CrowdSystem } from './CrowdSystem.ts'
import type { TrainSystem } from './TrainSystem.ts'
import type { RoadTrafficSystem } from './RoadTrafficSystem.ts'

const WALL_TILE_W = 256
const WALL_TILE_H = 128
const CEIL_TILE_W = 384
const CEIL_TILE_H = 256
const SCRATCH_RT_W = CEIL_TILE_W
const SCRATCH_RT_H = CEIL_TILE_H
const MONITOR_MAX_VIEW_DIST = 42
const STROBE_FRAME_INTERVAL = 14
const MAX_BURST_TILES_PER_FRAME = 12
const WALL_FOV_DEG = 58
const CEIL_FOV_DEG = 52
const CCTV_NEAR = 0.22
const CCTV_FAR = 45
const OUTDOOR_SKY_COLOR = new THREE.Color(0x9ac1e4)
const UNDERGROUND_CLEAR_COLOR = new THREE.Color(0x0b0f16)

// Offscreen WebGLRenderTarget readback yields linear RGB bytes; map to sRGB once for CanvasTexture.
const LINEAR_TO_SRGB = (() => {
  const lut = new Uint8Array(256)
  for (let i = 0; i < 256; i++) {
    const u = i / 255
    const s = u <= 0.0031308 ? 12.92 * u : 1.055 * Math.pow(u, 1 / 2.4) - 0.055
    lut[i] = Math.min(255, Math.max(0, Math.round(s * 255)))
  }
  return lut
})()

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
  /** Per-slot dirty flag (true = needs capture on next visible opportunity). */
  dirty: boolean[]
  /** World bounding sphere center + radius for fast visibility gating. */
  center: THREE.Vector3
  radius: number
  strobeCursor: number
}

export class CctvMonitorSystem extends SceneSystem {
  level!: LevelSystem
  modules!: ModuleSystem
  chunks!: ChunkSystem
  crowd!: CrowdSystem
  trains!: TrainSystem
  roads!: RoadTrafficSystem

  private monitors = new Map<string, MonitorRuntime>()
  private pageOffsets = new Map<string, number>()
  private catalog: CctvCameraPose[] = []
  private byCameraId = new Map<string, CctvCameraPose>()
  private assignments = new Map<string, MonitorAssignment>()

  private renderTarget: THREE.WebGLRenderTarget | null = null
  private pixelBuf: Uint8Array | null = null
  private tileCanvas: HTMLCanvasElement | null = null
  private tileCtx: CanvasRenderingContext2D | null = null
  private tileImage: ImageData | null = null
  private readonly captureCam = new THREE.PerspectiveCamera(WALL_FOV_DEG, 2, CCTV_NEAR, CCTV_FAR)
  private readonly frustum = new THREE.Frustum()
  private readonly projScreen = new THREE.Matrix4()
  private readonly sphere = new THREE.Sphere()
  private readonly lookTarget = new THREE.Vector3()
  private frameCounter = 0
  private enabled = true

  constructor(ctx: SceneContext) {
    super(ctx)
    this.captureCam.up.set(0, 0, 1)
  }

  get hasMonitors(): boolean { return this.monitors.size > 0 }
  get cameraCount(): number { return this.catalog.length }

  setEnabled(on: boolean): void {
    this.enabled = on
  }

  getCameraPose(moduleId: string): CctvCameraPose | null {
    return this.byCameraId.get(moduleId) ?? null
  }

  getMonitorAssignment(monitorId: string): MonitorAssignment | null {
    return this.assignments.get(monitorId) ?? null
  }

  getMonitorPrimaryCamera(monitorId: string): CctvCameraPose | null {
    const a = this.assignments.get(monitorId)
    if (!a) return null
    for (let i = 0; i < a.slots.length; i++) {
      if (a.slots[i]) return a.slots[i]!
    }
    return null
  }

  /** Advance or rewind a monitor's camera bank/slot page. Returns true if changed. */
  cycleMonitorPage(monitorId: string, delta = 1): boolean {
    const existing = this.assignments.get(monitorId)
    if (!existing || existing.pageCount <= 1) return false
    const next = ((existing.page + delta) % existing.pageCount + existing.pageCount) % existing.pageCount
    this.pageOffsets.set(monitorId, next)
    const data = this.ctx.stationData
    if (data) this.recomputeAssignments(data, monitorId)
    return true
  }

  /** Mark every bound monitor pane dirty so it re-snapshots when next in view. */
  refreshAll(): void {
    for (const mon of this.monitors.values()) {
      for (let i = 0; i < mon.dirty.length; i++) {
        mon.dirty[i] = true
        mon.capturedIds[i] = null
      }
    }
  }

  /**
   * Bind placed `monitor` roots after `ModuleSystem.buildModules` and before `LevelSystem.applyLevel`.
   * When the station has at least one CCTV, hides the decorative vector shapes (`monitor-view-*` /
   * `low-planar-artwork`) and mounts one clean textured `monitor-cctv-screen` quad per monitor.
   */
  syncMonitors(data: StationData): void {
    if (typeof document === 'undefined' || !this.enabled) return
    const { catalog, byMonitor } = assignMonitorCctvs(data, this.pageOffsets)
    this.catalog = catalog
    this.byCameraId.clear()
    for (const cam of catalog) this.byCameraId.set(cam.moduleId, cam)
    this.assignments = byMonitor

    // Prune stale page offsets for removed monitors.
    for (const id of [...this.pageOffsets.keys()]) {
      if (!byMonitor.has(id)) this.pageOffsets.delete(id)
    }

    const activeIds = new Set<string>()
    const hasCctvs = catalog.length > 0

    for (const root of this.modules.moduleMeshes.children) {
      if (root.userData.moduleType !== 'monitor') continue
      const mod = root.userData.module as Extract<Module, { type: 'monitor' }> | undefined
      if (!mod) continue
      const assignment = byMonitor.get(mod.id)
      if (!assignment || !hasCctvs) {
        this.restoreDecorativeScreen(root)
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
      this.attachScreenToRoot(runtime, root, mod, data)
      // Mark slots dirty whenever the station document changed (architecture/edits) or assignment shifted.
      for (let i = 0; i < runtime.dirty.length; i++) {
        runtime.dirty[i] = true
      }
      this.paintStandbyPlaceholders(runtime)
    }

    for (const [id, runtime] of [...this.monitors]) {
      if (activeIds.has(id)) continue
      this.disposeMonitor(runtime)
      this.monitors.delete(id)
    }
  }

  private recomputeAssignments(data: StationData, targetMonitorId?: string): void {
    const { catalog, byMonitor } = assignMonitorCctvs(data, this.pageOffsets)
    this.catalog = catalog
    this.byCameraId.clear()
    for (const cam of catalog) this.byCameraId.set(cam.moduleId, cam)
    this.assignments = byMonitor
    for (const [id, runtime] of this.monitors) {
      if (targetMonitorId && id !== targetMonitorId) continue
      const next = byMonitor.get(id)
      if (!next) continue
      runtime.assignment = next
      for (let i = 0; i < runtime.dirty.length; i++) {
        const wantId = next.slots[i]?.moduleId ?? null
        if (runtime.capturedIds[i] !== wantId) {
          runtime.dirty[i] = true
          runtime.capturedIds[i] = null
        }
      }
      this.paintStandbyPlaceholders(runtime)
    }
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
  ): void {
    // Hide the static decorative vector shapes so only the crisp CCTV quad renders (and batches skip them).
    for (const child of root.children) {
      if (child.name.startsWith('monitor-view-') || child.name === 'low-planar-artwork') {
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
    } else {
      mesh.visible = true
      mesh.material = runtime.material
      mesh.userData.base = runtime.material
    }
    runtime.root = root
    runtime.screenMesh = mesh
    root.updateWorldMatrix(true, false)
    mesh.updateWorldMatrix(true, false)
    mesh.getWorldPosition(runtime.center)
  }

  private restoreDecorativeScreen(root: THREE.Object3D): void {
    for (const child of [...root.children]) {
      if (child.name === 'monitor-cctv-screen') {
        if (child instanceof THREE.Mesh) child.geometry.dispose()
        root.remove(child)
      } else if (child.name.startsWith('monitor-view-') || child.name === 'low-planar-artwork') {
        child.visible = true
      }
    }
  }

  /** Draw standby/unassigned tiles and subtle placeholder frames for not-yet-captured panes. */
  private paintStandbyPlaceholders(runtime: MonitorRuntime): void {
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
   * Called in `SceneRenderer.animate` right before `crowd.renderAgents(now, mainCam)`.
   * Returns true if any monitor texture updated (so demand-rendering knows to repaint).
   */
  update(renderer: THREE.WebGLRenderer, mainCamera: THREE.Camera, now: number, standalone: boolean): boolean {
    if (!this.enabled || standalone || this.monitors.size === 0 || this.catalog.length === 0) return false
    if (typeof document === 'undefined') return false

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

    // 1. Collect dirty (initial / post-edit / paged) slots on visible monitors.
    const inPlaceDirty: Array<{ mon: MonitorRuntime; slot: number; cam: CctvCameraPose }> = []
    const fullOpaqueDirty: Array<{ mon: MonitorRuntime; slot: number; cam: CctvCameraPose }> = []
    for (const mon of visibleMonitors) {
      for (let i = 0; i < mon.dirty.length; i++) {
        if (!mon.dirty[i]) continue
        const cam = mon.assignment.slots[i]
        if (!cam) { mon.dirty[i] = false; continue }
        if (straightOpaqueNow || (canCaptureSameStoreyInPlace && cam.storeyBandZ === activeBand)) {
          inPlaceDirty.push({ mon, slot: i, cam })
        } else {
          fullOpaqueDirty.push({ mon, slot: i, cam })
        }
      }
    }

    let updated = false

    // Capture in-place dirty slots first (zero visibility toggle).
    if (inPlaceDirty.length > 0) {
      const count = Math.min(inPlaceDirty.length, MAX_BURST_TILES_PER_FRAME)
      this.withCaptureEnvironment(renderer, false, () => {
        for (let i = 0; i < count; i++) {
          const item = inPlaceDirty[i]!
          this.captureOneTile(renderer, item.mon, item.slot, item.cam, now)
        }
      })
      updated = true
    }

    // Capture cross-storey / sliced dirty slots in one grouped full-opaque burst.
    if (!updated && fullOpaqueDirty.length > 0) {
      const count = Math.min(fullOpaqueDirty.length, MAX_BURST_TILES_PER_FRAME)
      this.withCaptureEnvironment(renderer, true, () => {
        for (let i = 0; i < count; i++) {
          const item = fullOpaqueDirty[i]!
          this.captureOneTile(renderer, item.mon, item.slot, item.cam, now)
        }
      })
      updated = true
    }

    // 2. Amortized security-cam strobe: 1 tile every STROBE_FRAME_INTERVAL frames while looking
    // at a monitor, ONLY for cameras on currently opaque storeys (0 visibility toggle!).
    if (!updated && this.frameCounter % STROBE_FRAME_INTERVAL === 0) {
      for (const mon of visibleMonitors) {
        const total = mon.assignment.slots.length
        for (let step = 0; step < total; step++) {
          const idx = (mon.strobeCursor + step) % total
          const cam = mon.assignment.slots[idx]
          if (!cam) continue
          const isOpaqueNow = straightOpaqueNow || (canCaptureSameStoreyInPlace && cam.storeyBandZ === activeBand)
          if (!isOpaqueNow) continue
          mon.strobeCursor = (idx + 1) % total
          this.withCaptureEnvironment(renderer, false, () => {
            this.captureOneTile(renderer, mon, idx, cam, now)
          })
          updated = true
          break
        }
        if (updated) break
      }
    }

    return updated
  }

  /** True if any visible monitor still has uncaptured dirty slots waiting for next frame burst. */
  hasPendingBursts(): boolean {
    for (const mon of this.monitors.values()) {
      if (!mon.root?.visible) continue
      for (let i = 0; i < mon.dirty.length; i++) {
        if (mon.dirty[i] && mon.assignment.slots[i]) return true
      }
    }
    return false
  }

  private ensureScratch(): boolean {
    if (this.renderTarget && this.pixelBuf && this.tileCanvas && this.tileCtx && this.tileImage) return true
    if (typeof document === 'undefined') return false
    this.renderTarget = new THREE.WebGLRenderTarget(SCRATCH_RT_W, SCRATCH_RT_H, {
      depthBuffer: true,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    })
    this.pixelBuf = new Uint8Array(SCRATCH_RT_W * SCRATCH_RT_H * 4)
    this.tileCanvas = document.createElement('canvas')
    this.tileCanvas.width = SCRATCH_RT_W
    this.tileCanvas.height = SCRATCH_RT_H
    this.tileCtx = this.tileCanvas.getContext('2d')
    if (!this.tileCtx) return false
    this.tileImage = this.tileCtx.createImageData(SCRATCH_RT_W, SCRATCH_RT_H)
    return true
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
      child === this.crowd.agentsLow ||
      child === this.crowd.blobs ||
      child.userData.stationStaff === true
    ) return true
    for (const group of this.chunks.levelGroups.values()) {
      if (child === group) return true
    }
    return false
  }

  private withCaptureEnvironment(renderer: THREE.WebGLRenderer, forceFullOpaque: boolean, run: () => void): void {
    if (!this.ensureScratch()) return
    const prevTarget = renderer.getRenderTarget()
    const prevClearColor = new THREE.Color()
    renderer.getClearColor(prevClearColor)
    const prevClearAlpha = renderer.getClearAlpha()
    const prevLocalClipping = renderer.localClippingEnabled

    // Temporarily hide all non-world editor furniture (grid, cursor, ghosts, selection,
    // section sheet, route lines, density/zone overlays) using a clean world-root allowlist.
    const hiddenEditorChildren: THREE.Object3D[] = []
    for (const child of this.ctx.scene.children) {
      if (!child.visible || this.isWorldSceneChild(child)) continue
      child.visible = false
      hiddenEditorChildren.push(child)
    }

    const prevHideUI = this.ctx.hideUI
    const prevCutaway = this.ctx.cutaway
    const prevHideWalls = this.ctx.hideWalls
    const prevAutoCeiling = this.ctx.autoCeiling
    const prevHideRoof = this.ctx.hideRoof
    const prevHideGround = this.ctx.hideGround
    let toggledVisibility = false

    try {
      if (forceFullOpaque && (!prevHideUI || prevCutaway || prevHideWalls || prevAutoCeiling || prevHideRoof || prevHideGround)) {
        this.ctx.hideUI = true
        this.ctx.cutaway = false
        this.ctx.hideWalls = false
        this.ctx.autoCeiling = false
        this.ctx.hideRoof = false
        this.ctx.hideGround = false
        this.level.applyLevel()
        toggledVisibility = true
      }
      renderer.localClippingEnabled = false
      renderer.setClearColor(0x0b0f16, 1)
      run()
    } finally {
      renderer.setRenderTarget(prevTarget)
      renderer.setClearColor(prevClearColor, prevClearAlpha)
      renderer.localClippingEnabled = prevLocalClipping

      if (toggledVisibility) {
        this.ctx.hideUI = prevHideUI
        this.ctx.cutaway = prevCutaway
        this.ctx.hideWalls = prevHideWalls
        this.ctx.autoCeiling = prevAutoCeiling
        this.ctx.hideRoof = prevHideRoof
        this.ctx.hideGround = prevHideGround
        this.level.applyLevel()
      }

      for (const child of hiddenEditorChildren) child.visible = true
    }
  }

  private captureOneTile(
    renderer: THREE.WebGLRenderer,
    mon: MonitorRuntime,
    slotIndex: number,
    cam: CctvCameraPose,
    now: number,
  ): void {
    const rt = this.renderTarget!
    const w = mon.tileW
    const h = mon.tileH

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

    // Pack visible passengers inside this CCTV's frustum (main frame immediately re-packs for mainCamera).
    this.crowd.renderAgents(now, this.captureCam, true)
    this.modules.batches.updateDetail(this.captureCam, h)
    this.modules.surfaces.updateDetail(this.captureCam, h)

    const levelBase = this.ctx.stationData?.levelBase ?? 0
    renderer.setClearColor(cam.storeyBandZ >= levelBase ? OUTDOOR_SKY_COLOR : UNDERGROUND_CLEAR_COLOR, 1)
    rt.viewport.set(0, 0, w, h)
    rt.scissor.set(0, 0, w, h)
    rt.scissorTest = true
    renderer.setRenderTarget(rt)
    renderer.clear(true, true, false)
    this.modules.batches.withHiddenSources(this.captureCam, () => {
      this.modules.moduleMeshes.withVisibleRoots(() => {
        renderer.render(this.ctx.scene, this.captureCam)
      })
    })
    rt.scissorTest = false

    const buf = this.pixelBuf!
    renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf)
    this.blitPixelsWithHud(mon, slotIndex, cam, buf, w, h)
    mon.dirty[slotIndex] = false
    mon.capturedIds[slotIndex] = cam.moduleId
    mon.texture.needsUpdate = true
  }

  /** Flip GL pixels top-down, apply crisp CCTV grade + scanlines, and stamp HUD badge + clock. */
  private blitPixelsWithHud(
    mon: MonitorRuntime,
    slotIndex: number,
    cam: CctvCameraPose,
    pixels: Uint8Array,
    w: number,
    h: number,
  ): void {
    const img = this.tileImage!
    const dst = img.data
    const stride = SCRATCH_RT_W * 4
    const invW = 1 / w
    const invH = 1 / h

    for (let y = 0; y < h; y++) {
      const srcRow = (h - 1 - y) * w * 4
      const dstRow = y * stride
      const scan = (y & 1) === 0 ? 1.0 : 0.93
      const ny = (y * invH - 0.5) * 2
      const ny2 = ny * ny
      for (let x = 0; x < w; x++) {
        const s = srcRow + x * 4
        const d = dstRow + x * 4
        const nx = (x * invW - 0.5) * 2
        const vig = Math.max(0.74, 1.0 - 0.16 * (nx * nx + ny2)) * scan
        const r = LINEAR_TO_SRGB[pixels[s]!]!
        const g = LINEAR_TO_SRGB[pixels[s + 1]!]!
        const b = LINEAR_TO_SRGB[pixels[s + 2]!]!
        const luma = 0.299 * r + 0.587 * g + 0.114 * b
        // Subtle cool security-monitor desaturation + contrast lift (retains line & signage colour).
        const rr = (luma * 0.18 + r * 0.82) * 0.96 * vig
        const gg = (luma * 0.14 + g * 0.86) * 1.02 * vig
        const bb = (luma * 0.14 + b * 0.86) * 1.04 * vig
        dst[d] = rr > 255 ? 255 : rr
        dst[d + 1] = gg > 255 ? 255 : gg
        dst[d + 2] = bb > 255 ? 255 : bb
        dst[d + 3] = 255
      }
    }

    const tCtx = this.tileCtx!
    tCtx.putImageData(img, 0, 0, 0, 0, w, h)

    const col = slotIndex % mon.cols
    const row = Math.floor(slotIndex / mon.cols)
    const ox = col * w
    const oy = row * h
    const g = mon.context
    g.drawImage(this.tileCanvas!, 0, 0, w, h, ox, oy, w, h)

    // Thin dark bezel separating panes on multi-pane walls.
    g.strokeStyle = '#04070a'
    g.lineWidth = mon.isWall ? 3 : 4
    g.strokeRect(ox + 1.5, oy + 1.5, w - 3, h - 3)

    // Top-left camera HUD pill: `CAM-01 · B2`
    const fontSize = mon.isWall ? 11 : 14
    g.font = `700 ${fontSize}px ui-monospace, Consolas, monospace`
    const tag = `${cam.label} · ${cam.floorCode}`
    const tw = Math.ceil(g.measureText(tag).width)
    const padX = 5
    const barH = fontSize + 6
    g.fillStyle = 'rgba(6, 11, 16, 0.72)'
    g.fillRect(ox + 5, oy + 5, tw + padX * 2, barH)
    g.fillStyle = '#d4f3f6'
    g.textBaseline = 'middle'
    g.fillText(tag, ox + 5 + padX, oy + 5 + barH * 0.5 + 0.5)

    // Top-right live status dot + bottom-right station clock
    g.fillStyle = '#3be880'
    g.beginPath()
    g.arc(ox + w - 11, oy + 12, mon.isWall ? 3 : 4, 0, Math.PI * 2)
    g.fill()

    if (this.ctx.clockText) {
      const clock = this.ctx.clockText
      const cw = Math.ceil(g.measureText(clock).width)
      g.fillStyle = 'rgba(6, 11, 16, 0.68)'
      g.fillRect(ox + w - cw - padX * 2 - 5, oy + h - barH - 5, cw + padX * 2, barH)
      g.fillStyle = '#a8d8de'
      g.fillText(clock, ox + w - cw - padX - 5, oy + h - barH * 0.5 - 4.5)
    }
    g.textBaseline = 'alphabetic'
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
    for (const mon of this.monitors.values()) this.disposeMonitor(mon)
    this.monitors.clear()
    this.pageOffsets.clear()
    this.catalog = []
    this.byCameraId.clear()
    this.assignments.clear()
    this.renderTarget?.dispose()
    this.renderTarget = null
    this.pixelBuf = null
    this.tileCanvas = null
    this.tileCtx = null
    this.tileImage = null
  }
}
