import { editFrame } from './geometry/editFrame.ts'
import { stationPlanIndex } from '../../sim/blockPlans.ts'
// The 材质 (paint) tool: press a face or roof, drag a rectangle on its plane; a
// stair's walking surface paints as one piece. The brush's own `pick` overlay
// lifts a finish back into it; the 工具 folder's 吸取 (`P`) is the eyedropper
// players reach for — it lifts equipment as well as finishes. Moved verbatim
// from app/Viewport.tsx (GAME-SPEC §8: 材质 paint tools).

import {
  cellKey,
  connectedRoofs,
  eraseFaces,
  eraseGroundFaces,
  faceFinish,
  fillVolume,
  groundFaceFinish,
  groundFacePresent,
  groundFaceRectTargets,
  paintFaces,
  paintGroundFaces,
  paintSurfaceMixed,
  paintRoofModules,
  paintRoofSurface,
  paintStairSurface,
  paintPillarSurface,
  paintBridgeSurface,
  paintTrackSurface,
  paintTunnelCasing,
  roofsInRect,
  surfaceRegion,
  surfaceRegionProgressive,
  volumeFaces,
  volumeFacesProgressive,
  type StationState,
  type SurfaceRegionResult,
  type VolumeFaceTarget,
} from '../../build/model.ts'
import type { FromPaintPreviewWorker, ToPaintPreviewWorker } from './paintPreviewWorker.ts'
import { MAX_PAINT_CELLS } from '../../sim/constants.ts'
import { GROUND_Z } from '../../sim/ground.ts'
import { buildGroundFaceField, groundFaceTargetKey, type GroundFaceField } from '../../sim/groundFaces.ts'
import { msg } from '../../sim/i18n.ts'
import { DEFAULT_ROOF_FINISH, ROOF_THICKNESS, TRUSS_ROOF_BASE } from '../../sim/structures.ts'
import { DEFAULT_MATERIAL, finishDef } from '../../sim/finishes.ts'
import { hasRoundTunnel, tunnelBounds } from '../../sim/tunnel.ts'
import { rotateLocal } from '../../sim/track.ts'
import type { Face, FinishId, GroundFaceTarget, Module } from '../../sim/types.ts'
import type { SceneRenderer } from '../../render/scene.ts'
import { useStore } from '../store.ts'
import { dominantFace, faceTargets, planeCellCount, planeCells, planeDimensions } from './geometry/faces.ts'
import { isMoved, LONG_PRESS_MS } from './geometry/pointer.ts'
import { ToolController } from './ToolController.ts'
import type { PaintDrag, PointerInfo } from './ToolContext.ts'

type RoofModule = Extract<Module, { type: 'roof' }>

interface ProgressivePaintJob {
  jobId: number
  station: StationState
  mode: 'surface' | 'volume'
  cell: [number, number, number]
  face: Face
  anchorGroundFace?: GroundFaceTarget
  key: string
  colour: number
  scene: SceneRenderer
  accumulatedCells: Array<[number, number, number]>
  accumulatedGroundFaces: GroundFaceTarget[]
  accumulatedTargets: VolumeFaceTarget[]
  loadedCellSet: Set<string>
  loadedGroundFaceSet: Set<string>
  pendingSurfaceBatches: Array<{ cells: Array<[number, number, number]>; groundFaces?: GroundFaceTarget[] }>
  pendingVolumeBatches: VolumeFaceTarget[][]
  completed: boolean
  overLimit: boolean
  anchorExposed: boolean
  valid: boolean
  cancelled: boolean
}

/** Preview colour: the brush's own tint, or a warning red when erasing. */
function paintColour(button: number, finish: FinishId): number {
  return button === 2 ? 0xff7a7a : finishDef(finish).tint
}

/** World elevation of a roof's horizontal drag plane, matching `RoofModel` / `placement.ts`. */
function roofPlaneZ(z: number, variant?: string, plateSnap?: 'lower' | 'upper'): number {
  if (!variant) {
    if (plateSnap === 'lower') return z + 0.125
    if (plateSnap === 'upper') return z + 0.875
    return z + 1 + TRUSS_ROOF_BASE + ROOF_THICKNESS / 2
  }
  return variant === 'canopy' ? z + 5 : z + 6
}

/** Normalize a roof module for instanced ghost preview so mixed finishes still batch cleanly. */
function previewRoof(m: RoofModule): RoofModule {
  if (!m.cfg.finish && !m.cfg.bottomFinish) return m
  const cfg = { ...m.cfg }
  delete cfg.finish
  delete cfg.bottomFinish
  return { ...m, cfg }
}

/** Flat thin roofs allow independent underside materialization; pitched variants have one finish. */
function roofTargetFace(roof: RoofModule, normal?: [number, number, number]): 'top' | 'bottom' {
  return !roof.cfg.variant && dominantFace(normal ?? [0, 0, 1]) === 'bottom' ? 'bottom' : 'top'
}

/** Exterior paint bounds for a non-bridge track (round tunnel casing or concrete track bed). */
function trackPaintBounds(track: Extract<Module, { type: 'track' }>, modules: readonly Module[]) {
  if (hasRoundTunnel(track)) return tunnelBounds(track, modules)
  const d = track.d ?? 1
  const [ax, ay] = rotateLocal(track.rot, -0.5, -0.5)
  const [bx, by] = rotateLocal(track.rot, track.w - 0.5, d - 0.5)
  return {
    x0: track.x + 0.5 + Math.min(ax, bx),
    y0: track.y + 0.5 + Math.min(ay, by),
    z0: track.z - 1,
    x1: track.x + 0.5 + Math.max(ax, bx),
    y1: track.y + 0.5 + Math.max(ay, by),
    z1: track.z,
  }
}

export class PaintTool extends ToolController {
  readonly tool = 'paint' as const
  private surfaceCache: {
    station: StationState
    face: Face
    anchorKey: string
    cellSet: Set<string>
    groundFaceSet: Set<string>
    result: SurfaceRegionResult
  } | null = null
  private volumeCache: {
    station: StationState
    anchorKey: string
    cellSet: Set<string>
    targets: VolumeFaceTarget[]
  } | null = null
  private renderedHover: {
    station: StationState
    mode: 'surface' | 'volume'
    face: Face
    colour: number
    overLimit?: boolean
    cellSet: Set<string>
    groundFaceSet?: Set<string>
  } | null = null
  private lastHover: NonNullable<PointerInfo['hit']> | null = null
  private lastTrackHover: { trackId: string; face: Face } | null = null
  private lastRoofHover: { roofId: string; face: 'top' | 'bottom' } | null = null
  private roofSurfaceCache: {
    station: StationState
    anchorId: string
    idSet: Set<string>
    roofs: RoofModule[]
  } | null = null
  private previewWorker: Worker | null = null
  private syncedStation: StationState | null = null
  private syncedStationGen = 0
  private nextJobId = 1
  private activeJob: ProgressivePaintJob | null = null
  private pumpHandle: number | null = null
  private pumpUsesTimeout = false

  clearHover(): void {
    this.lastHover = null
    this.lastTrackHover = null
    this.lastRoofHover = null
    this.renderedHover = null
    this.cancelProgressiveJob()
  }

  private cancelProgressiveJob(): void {
    if (this.activeJob) {
      this.activeJob.cancelled = true
      this.activeJob = null
    }
    if (this.pumpHandle !== null) {
      if (this.pumpUsesTimeout) clearTimeout(this.pumpHandle)
      else if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.pumpHandle)
      this.pumpHandle = null
    }
  }

  private ensurePreviewWorker(): Worker | null {
    if (typeof Worker === 'undefined') return null
    if (this.previewWorker) return this.previewWorker
    const w = new Worker(new URL('./paintPreviewWorker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (ev: MessageEvent<FromPaintPreviewWorker>) => {
      this.handleWorkerMessage(ev.data)
    }
    this.previewWorker = w
    return w
  }

  private groundFieldFor(station: StationState, z: number, face: Face): GroundFaceField | null {
    if (z !== GROUND_Z || (face !== 'top' && face !== 'bottom')) return null
    return buildGroundFaceField(station.cells, station.modules, station.floors, station.levelBase, station.storeyHeight)
  }

  private startProgressiveJob(
    scene: SceneRenderer,
    station: StationState,
    mode: 'surface' | 'volume',
    cell: [number, number, number],
    face: Face,
    key: string,
    colour: number,
    initialCells: Array<[number, number, number]>,
    initialTargets: VolumeFaceTarget[],
    hitPoint?: [number, number],
    anchorGroundFace?: GroundFaceTarget,
  ): void {
    this.cancelProgressiveJob()
    const job: ProgressivePaintJob = {
      jobId: this.nextJobId++,
      station,
      mode,
      cell,
      face,
      ...(anchorGroundFace ? { anchorGroundFace } : {}),
      key,
      colour,
      scene,
      accumulatedCells: initialCells.slice(),
      accumulatedGroundFaces: anchorGroundFace ? [anchorGroundFace] : [],
      accumulatedTargets: initialTargets.slice(),
      loadedCellSet: anchorGroundFace ? new Set() : new Set([cellKey(cell[0], cell[1], cell[2])]),
      loadedGroundFaceSet: anchorGroundFace ? new Set([groundFaceTargetKey(anchorGroundFace)]) : new Set(),
      pendingSurfaceBatches: [],
      pendingVolumeBatches: [],
      completed: false,
      overLimit: false,
      anchorExposed: false,
      valid: false,
      cancelled: false,
    }
    this.activeJob = job
    const worker = this.ensurePreviewWorker()
    if (worker) {
      if (this.syncedStation !== station) {
        this.syncedStation = station
        this.syncedStationGen++
        const syncMsg: ToPaintPreviewWorker = { type: 'sync', stationGen: this.syncedStationGen, station }
        worker.postMessage(syncMsg)
      }
      const searchMsg: ToPaintPreviewWorker = {
        type: 'search',
        jobId: job.jobId,
        stationGen: this.syncedStationGen,
        mode,
        cell,
        face,
        ...(hitPoint ? { hitPoint } : {}),
        ...(anchorGroundFace ? { anchorGroundFace } : {}),
      }
      worker.postMessage(searchMsg)
      return
    }
    // Non-browser fallback (Node tests): run asynchronously off the current call stack
    // so callers still observe the immediate 1-cell preview followed by progressive batches.
    setTimeout(() => {
      if (job.cancelled || this.activeJob !== job) return
      const [x, y, z] = cell
      if (mode === 'surface') {
        const res = surfaceRegionProgressive(
          station,
          x,
          y,
          z,
          face,
          (batch, gfBatch) => {
            if (!job.cancelled) {
              this.handleWorkerMessage({
                type: 'batch',
                jobId: job.jobId,
                mode: 'surface',
                cells: batch,
                ...(gfBatch && gfBatch.length > 0 ? { groundFaces: gfBatch } : {}),
              })
            }
          },
          () => job.cancelled,
          undefined,
          hitPoint,
          anchorGroundFace,
        )
        this.handleWorkerMessage({
          type: 'done',
          jobId: job.jobId,
          mode: 'surface',
          overLimit: res.overLimit,
          anchorExposed: res.anchorExposed,
        })
      } else {
        const res = volumeFacesProgressive(
          station,
          x,
          y,
          z,
          face,
          (batch) => {
            if (!job.cancelled) {
              this.handleWorkerMessage({ type: 'batch', jobId: job.jobId, mode: 'volume', targets: batch })
            }
          },
          () => job.cancelled,
        )
        this.handleWorkerMessage({ type: 'done', jobId: job.jobId, mode: 'volume', valid: res.valid })
      }
    }, 0)
  }

  private handleWorkerMessage(msg: FromPaintPreviewWorker): void {
    const job = this.activeJob
    if (!job || job.cancelled || msg.jobId !== job.jobId) return
    if (msg.type === 'batch') {
      if (msg.mode === 'surface' && (msg.cells.length > 0 || (msg.groundFaces && msg.groundFaces.length > 0))) {
        job.pendingSurfaceBatches.push({ cells: msg.cells, groundFaces: msg.groundFaces })
      } else if (msg.mode === 'volume' && msg.targets.length > 0) {
        job.pendingVolumeBatches.push(msg.targets)
      }
    } else if (msg.type === 'done') {
      job.completed = true
      if (msg.mode === 'surface') {
        job.overLimit = msg.overLimit
        job.anchorExposed = msg.anchorExposed
      } else {
        job.valid = msg.valid
      }
    }
    this.schedulePump()
  }

  private schedulePump(): void {
    if (this.pumpHandle !== null || !this.activeJob) return
    if (typeof requestAnimationFrame === 'function') {
      this.pumpUsesTimeout = false
      this.pumpHandle = requestAnimationFrame(() => {
        this.pumpHandle = null
        this.pumpProgressiveBatch()
      })
    } else {
      this.pumpUsesTimeout = true
      this.pumpHandle = setTimeout(() => {
        this.pumpHandle = null
        this.pumpProgressiveBatch()
      }, 0) as unknown as number
    }
  }

  private pumpProgressiveBatch(): void {
    const job = this.activeJob
    if (!job || job.cancelled) return
    const st = useStore.getState()
    if (st.tool !== 'paint' || st.station !== job.station || this.ctx.paint?.current?.active) {
      this.cancelProgressiveJob()
      return
    }
    if (job.mode === 'surface') {
      const batch = job.pendingSurfaceBatches.shift()
      if (batch) {
        if (batch.cells.length > 0) {
          job.accumulatedCells.push(...batch.cells)
          for (const [bx, by, bz] of batch.cells) job.loadedCellSet.add(cellKey(bx, by, bz))
        }
        if (batch.groundFaces && batch.groundFaces.length > 0) {
          job.accumulatedGroundFaces.push(...batch.groundFaces)
          for (const gf of batch.groundFaces) job.loadedGroundFaceSet.add(groundFaceTargetKey(gf))
        }
        if (typeof job.scene.appendFaceGhost === 'function') {
          job.scene.appendFaceGhost(batch.cells, job.face, job.colour, false, batch.groundFaces)
        } else {
          job.scene.setFaceGhost(job.accumulatedCells, job.face, job.colour, false, job.accumulatedGroundFaces)
        }
        if (job.pendingSurfaceBatches.length > 0 || job.completed) this.schedulePump()
        return
      }
      if (!job.completed) return
      this.activeJob = null
      const anchorKey = job.anchorGroundFace
        ? `gf:${groundFaceTargetKey(job.anchorGroundFace)}`
        : cellKey(job.cell[0], job.cell[1], job.cell[2])
      if (job.overLimit) {
        const red = paintColour(2, st.paintFinish)
        const exploredCells = job.accumulatedCells.length > 0 || job.accumulatedGroundFaces.length > 0
          ? job.accumulatedCells
          : (job.anchorGroundFace ? [] : faceTargets([job.cell], job.face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.(), stationPlanIndex(job.station.cells), this.groundFieldFor(job.station, job.cell[2], job.face)))
        const exploredGF = job.accumulatedGroundFaces.length > 0
          ? job.accumulatedGroundFaces
          : (job.anchorGroundFace ? [job.anchorGroundFace] : [])
        this.surfaceCache = {
          station: job.station,
          face: job.face,
          anchorKey,
          cellSet: job.loadedCellSet,
          groundFaceSet: job.loadedGroundFaceSet,
          result: { cells: exploredCells, ...(exploredGF.length > 0 ? { groundFaces: exploredGF } : {}), overLimit: true },
        }
        job.scene.setFaceGhost(exploredCells, job.face, red, false, exploredGF.length > 0 ? exploredGF : undefined)
        this.renderedHover = exploredCells.length > 0 || exploredGF.length > 0
          ? { station: job.station, mode: 'surface', face: job.face, colour: red, overLimit: true, cellSet: job.loadedCellSet, groundFaceSet: job.loadedGroundFaceSet }
          : null
      } else {
        const resultCells = job.anchorExposed ? job.accumulatedCells : []
        const resultGF = job.anchorExposed ? job.accumulatedGroundFaces : []
        const cellSet = job.anchorExposed ? job.loadedCellSet : new Set<string>()
        const groundFaceSet = job.anchorExposed ? job.loadedGroundFaceSet : new Set<string>()
        this.surfaceCache = {
          station: job.station,
          face: job.face,
          anchorKey,
          cellSet,
          groundFaceSet,
          result: { cells: resultCells, ...(resultGF.length > 0 ? { groundFaces: resultGF } : {}), overLimit: false },
        }
        this.renderedHover = job.anchorExposed
          ? { station: job.station, mode: 'surface', face: job.face, colour: job.colour, cellSet, groundFaceSet }
          : null
      }
      return
    }
    // Volume mode
    const batch = job.pendingVolumeBatches.shift()
    if (batch) {
      job.accumulatedTargets.push(...batch)
      for (const t of batch) job.loadedCellSet.add(cellKey(t.cell[0], t.cell[1], t.cell[2]))
      if (typeof job.scene.appendMultiFaceGhost === 'function') {
        job.scene.appendMultiFaceGhost(batch, job.colour)
      } else if (typeof job.scene.setMultiFaceGhost === 'function') {
        job.scene.setMultiFaceGhost(job.accumulatedTargets, job.colour)
      }
      if (job.pendingVolumeBatches.length > 0 || job.completed) this.schedulePump()
      return
    }
    if (!job.completed) return
    this.activeJob = null
    const anchorKey = cellKey(job.cell[0], job.cell[1], job.cell[2])
    if (!job.valid) {
      this.renderedHover = null
      this.volumeCache = { station: job.station, anchorKey, cellSet: new Set(), targets: [] }
      job.scene.setFaceGhost(
        faceTargets([job.cell], job.face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.(), stationPlanIndex(job.station.cells)),
        job.face,
        paintColour(2, st.paintFinish),
      )
    } else {
      this.volumeCache = {
        station: job.station,
        anchorKey,
        cellSet: job.loadedCellSet,
        targets: job.accumulatedTargets,
      }
      this.renderedHover = {
        station: job.station,
        mode: 'volume',
        face: job.face,
        colour: job.colour,
        cellSet: job.loadedCellSet,
      }
    }
  }

  private cachedSurface(
    station: StationState,
    cell: [number, number, number],
    face: Face,
    hitPoint?: [number, number],
    anchorGroundFace?: GroundFaceTarget,
  ): SurfaceRegionResult {
    const ck = anchorGroundFace ? `gf:${groundFaceTargetKey(anchorGroundFace)}` : cellKey(cell[0], cell[1], cell[2])
    const gfk = anchorGroundFace ? groundFaceTargetKey(anchorGroundFace) : null
    if (
      this.surfaceCache
      && this.surfaceCache.station === station
      && this.surfaceCache.face === face
      && (this.surfaceCache.anchorKey === ck || (gfk ? this.surfaceCache.groundFaceSet.has(gfk) : this.surfaceCache.cellSet.has(ck)))
    ) {
      return this.surfaceCache.result
    }
    const result = surfaceRegion(station, cell[0], cell[1], cell[2], face, undefined, hitPoint, anchorGroundFace)
    const cellSet = new Set<string>()
    for (const [cx, cy, cz] of result.cells) cellSet.add(cellKey(cx, cy, cz))
    const groundFaceSet = new Set<string>()
    if (result.groundFaces) for (const gf of result.groundFaces) groundFaceSet.add(groundFaceTargetKey(gf))
    this.surfaceCache = { station, face, anchorKey: ck, cellSet, groundFaceSet, result }
    return result
  }

  private cachedVolume(station: StationState, cell: [number, number, number]): VolumeFaceTarget[] {
    const ck = cellKey(cell[0], cell[1], cell[2])
    if (
      this.volumeCache
      && this.volumeCache.station === station
      && (this.volumeCache.anchorKey === ck || (this.volumeCache.targets.length > 0 && this.volumeCache.cellSet.has(ck)))
    ) {
      return this.volumeCache.targets
    }
    const targets = volumeFaces(station, cell[0], cell[1], cell[2])
    const cellSet = new Set<string>()
    for (const t of targets) cellSet.add(cellKey(t.cell[0], t.cell[1], t.cell[2]))
    this.volumeCache = { station, anchorKey: ck, cellSet, targets }
    return targets
  }

  private resolveRoofTarget(
    scene: SceneRenderer | null,
    info: PointerInfo,
    p: PaintDrag,
    modules: readonly Module[],
  ): [number, number, number] {
    const pickedId = this.pickModuleAt(info)
    const picked = pickedId ? modules.find((m) => m.id === pickedId) : undefined
    if (
      picked?.type === 'roof'
      && picked.z === p.anchor[2]
      && Boolean(picked.cfg.variant) === Boolean(p.roofVariant)
      && (picked.cfg.variant || (picked.cfg.plateSnap ?? '') === (p.roofPlateSnap ?? ''))
    ) {
      return [picked.x, picked.y, p.anchor[2]]
    }
    if (typeof scene?.pickHorizontalPlane === 'function') {
      const planeZ = roofPlaneZ(p.anchor[2], p.roofVariant, p.roofPlateSnap)
      const projected = scene.pickHorizontalPlane(info.clientX, info.clientY, planeZ, p.anchor[2])
      if (projected) return [projected.cell[0], projected.cell[1], p.anchor[2]]
    }
    if (info.hit) return [info.hit.cell[0], info.hit.cell[1], p.anchor[2]]
    return p.anchor
  }

  private renderHoverFace(
    scene: SceneRenderer,
    st: ReturnType<typeof useStore.getState>,
    hit: NonNullable<PointerInfo['hit']>,
  ): void {
    if (st.paintMode === 'pick' || !hit.solid) {
      this.renderedHover = null
      this.cancelProgressiveJob()
      scene.clearFaceGhost()
      return
    }
    const face = dominantFace(hit.normal)
    const colour = paintColour(0, st.paintFinish)
    const gf = hit.groundFace
    if (gf) {
      const gfk = groundFaceTargetKey(gf)
      if (st.paintMode === 'volume') {
        this.renderedHover = null
        this.cancelProgressiveJob()
        if (groundFacePresent(st.station, gf)) {
          scene.setFaceGhost([], face, paintColour(2, st.paintFinish), false, [gf])
        } else {
          scene.clearFaceGhost()
        }
        return
      }
      if (st.paintMode === 'surface') {
        const key = `gf:${gfk}`
        if (
          this.activeJob
          && this.activeJob.mode === 'surface'
          && this.activeJob.station === st.station
          && this.activeJob.face === face
          && this.activeJob.loadedGroundFaceSet.has(gfk)
        ) {
          if (this.activeJob.colour !== colour) {
            this.activeJob.colour = colour
            scene.setFaceGhost(
              this.activeJob.accumulatedCells,
              face,
              colour,
              false,
              this.activeJob.accumulatedGroundFaces,
            )
          }
          return
        }
        if (
          this.renderedHover
          && this.renderedHover.mode === 'surface'
          && this.renderedHover.station === st.station
          && this.renderedHover.face === face
          && (this.renderedHover.overLimit || this.renderedHover.colour === colour)
          && this.renderedHover.groundFaceSet?.has(gfk)
        ) {
          return
        }
        if (
          this.surfaceCache
          && this.surfaceCache.station === st.station
          && this.surfaceCache.face === face
          && (this.surfaceCache.anchorKey === key || this.surfaceCache.groundFaceSet.has(gfk))
        ) {
          this.cancelProgressiveJob()
          const { cells, groundFaces, overLimit } = this.surfaceCache.result
          const hasAny = cells.length > 0 || (groundFaces && groundFaces.length > 0)
          if (overLimit) {
            const red = paintColour(2, st.paintFinish)
            const expGF = groundFaces && groundFaces.length > 0 ? groundFaces : [gf]
            scene.setFaceGhost(cells, face, red, false, expGF)
            this.renderedHover = {
              station: st.station,
              mode: 'surface',
              face,
              colour: red,
              overLimit: true,
              cellSet: this.surfaceCache.cellSet,
              groundFaceSet: this.surfaceCache.groundFaceSet,
            }
          } else {
            scene.setFaceGhost(
              cells,
              face,
              colour,
              false,
              hasAny ? groundFaces : (groundFacePresent(st.station, gf) ? [gf] : undefined),
            )
            this.renderedHover = hasAny
              ? {
                station: st.station,
                mode: 'surface',
                face,
                colour,
                cellSet: this.surfaceCache.cellSet,
                groundFaceSet: this.surfaceCache.groundFaceSet,
              }
              : null
          }
          return
        }
        this.renderedHover = null
        if (groundFacePresent(st.station, gf)) {
          scene.setFaceGhost([], face, colour, false, [gf])
          const hp: [number, number] | undefined = hit.point ? [hit.point[0], hit.point[1]] : undefined
          this.startProgressiveJob(scene, st.station, 'surface', hit.cell, face, key, colour, [], [], hp, gf)
        } else {
          this.cancelProgressiveJob()
          scene.clearFaceGhost()
        }
        return
      }
      this.renderedHover = null
      this.cancelProgressiveJob()
      if (groundFacePresent(st.station, gf)) {
        scene.setFaceGhost([], face, colour, false, [gf])
      } else {
        scene.clearFaceGhost()
      }
      return
    }
    const ck = cellKey(hit.cell[0], hit.cell[1], hit.cell[2])
    const gfField = this.groundFieldFor(st.station, hit.cell[2], face)
    if (st.paintMode === 'volume') {
      const key = `${ck}:${face}`
      if (this.activeJob && this.activeJob.mode === 'volume' && this.activeJob.station === st.station && this.activeJob.loadedCellSet.has(ck)) {
        if (this.activeJob.colour !== colour) {
          this.activeJob.colour = colour
          if (typeof scene.setMultiFaceGhost === 'function') {
            scene.setMultiFaceGhost(this.activeJob.accumulatedTargets, colour)
          }
        }
        return
      }
      if (
        this.renderedHover
        && this.renderedHover.mode === 'volume'
        && this.renderedHover.station === st.station
        && this.renderedHover.colour === colour
        && this.renderedHover.cellSet.has(ck)
      ) {
        return
      }
      if (
        this.volumeCache
        && this.volumeCache.station === st.station
        && (this.volumeCache.anchorKey === ck || (this.volumeCache.targets.length > 0 && this.volumeCache.cellSet.has(ck)))
      ) {
        this.cancelProgressiveJob()
        const vol = this.volumeCache.targets
        if (vol.length > 0 && typeof scene.setMultiFaceGhost === 'function') {
          scene.setMultiFaceGhost(vol, colour)
          this.renderedHover = {
            station: st.station,
            mode: 'volume',
            face,
            colour,
            cellSet: this.volumeCache.cellSet,
          }
        } else {
          this.renderedHover = null
          scene.setFaceGhost(faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.(), stationPlanIndex(st.station.cells)), face, paintColour(2, st.paintFinish))
        }
        return
      }
      this.renderedHover = null
      const initialTarget: VolumeFaceTarget = { cell: hit.cell, face }
      if (typeof scene.setMultiFaceGhost === 'function') {
        scene.setMultiFaceGhost([initialTarget], colour)
      } else {
        scene.setFaceGhost(faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.(), stationPlanIndex(st.station.cells)), face, colour)
      }
      this.startProgressiveJob(scene, st.station, 'volume', hit.cell, face, key, colour, [], [initialTarget])
    } else if (st.paintMode === 'surface') {
      const key = `${ck}:${face}`
      if (
        this.activeJob
        && this.activeJob.mode === 'surface'
        && this.activeJob.station === st.station
        && this.activeJob.face === face
        && this.activeJob.loadedCellSet.has(ck)
      ) {
        if (this.activeJob.colour !== colour) {
          this.activeJob.colour = colour
          scene.setFaceGhost(
            this.activeJob.accumulatedCells,
            face,
            colour,
            false,
            this.activeJob.accumulatedGroundFaces.length > 0 ? this.activeJob.accumulatedGroundFaces : undefined,
          )
        }
        return
      }
      if (
        this.renderedHover
        && this.renderedHover.mode === 'surface'
        && this.renderedHover.station === st.station
        && this.renderedHover.face === face
        && (this.renderedHover.overLimit || this.renderedHover.colour === colour)
        && this.renderedHover.cellSet.has(ck)
      ) {
        return
      }
      if (
        this.surfaceCache
        && this.surfaceCache.station === st.station
        && this.surfaceCache.face === face
        && (this.surfaceCache.anchorKey === ck || this.surfaceCache.cellSet.has(ck))
      ) {
        this.cancelProgressiveJob()
        const { cells, groundFaces, overLimit } = this.surfaceCache.result
        if (overLimit) {
          const red = paintColour(2, st.paintFinish)
          const exploredCells = cells.length > 0 || (groundFaces && groundFaces.length > 0)
            ? cells
            : faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.(), stationPlanIndex(st.station.cells), gfField)
          scene.setFaceGhost(exploredCells, face, red, false, groundFaces)
          this.renderedHover = exploredCells.length > 0 || (groundFaces && groundFaces.length > 0)
            ? { station: st.station, mode: 'surface', face, colour: red, overLimit: true, cellSet: this.surfaceCache.cellSet, groundFaceSet: this.surfaceCache.groundFaceSet }
            : null
        } else {
          scene.setFaceGhost(
            cells.length > 0 || (groundFaces && groundFaces.length > 0)
              ? cells
              : faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.(), stationPlanIndex(st.station.cells), gfField),
            face,
            colour,
            false,
            groundFaces,
          )
          this.renderedHover = cells.length > 0 || (groundFaces && groundFaces.length > 0)
            ? { station: st.station, mode: 'surface', face, colour, cellSet: this.surfaceCache.cellSet, groundFaceSet: this.surfaceCache.groundFaceSet }
            : null
        }
        return
      }
      this.renderedHover = null
      const initial = faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.(), stationPlanIndex(st.station.cells), gfField)
      scene.setFaceGhost(initial, face, colour)
      if (initial.length > 0) {
        const hp: [number, number] | undefined = hit.point ? [hit.point[0], hit.point[1]] : undefined
        this.startProgressiveJob(scene, st.station, 'surface', hit.cell, face, key, colour, initial, [], hp)
      } else {
        this.cancelProgressiveJob()
      }
    } else {
      this.renderedHover = null
      this.cancelProgressiveJob()
      scene.setFaceGhost(faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.(), stationPlanIndex(st.station.cells), gfField), face, colour)
    }
  }

  private renderTrackHover(
    scene: SceneRenderer,
    st: ReturnType<typeof useStore.getState>,
    track: Extract<Module, { type: 'track' }>,
    face: Face,
  ): void {
    scene.setModulePreview(null)
    if (st.paintMode === 'pick') {
      scene.clearFaceGhost()
      return
    }
    const targetFace = st.paintMode === 'volume' ? null : face
    const colour = paintColour(0,st.paintFinish)
    if (!hasRoundTunnel(track) && (track.diversion || !Number.isInteger(track.rot ?? 0))) {
      scene.setTrackFaceGhost(track,targetFace,colour)
    } else scene.setBoxFaceGhost?.(trackPaintBounds(track, st.station.modules),targetFace,colour)
  }

  private cachedRoofSurface(station: StationState, roof: RoofModule): RoofModule[] {
    if (
      this.roofSurfaceCache
      && this.roofSurfaceCache.station === station
      && (this.roofSurfaceCache.anchorId === roof.id || this.roofSurfaceCache.idSet.has(roof.id))
    ) {
      return this.roofSurfaceCache.roofs
    }
    const roofs = connectedRoofs(station.modules, roof)
    const idSet = new Set<string>()
    for (const m of roofs) idSet.add(m.id)
    this.roofSurfaceCache = { station, anchorId: roof.id, idSet, roofs }
    return roofs
  }

  private renderRoofHover(
    scene: SceneRenderer,
    st: ReturnType<typeof useStore.getState>,
    roof: RoofModule,
  ): void {
    scene.clearFaceGhost?.()
    if (st.paintMode === 'pick') {
      scene.setModulePreview?.(previewRoof(roof), false)
      return
    }
    const targets = st.paintMode === 'surface' ? this.cachedRoofSurface(st.station, roof) : [roof]
    scene.setModulePreview?.(targets.map(previewRoof), false, finishDef(st.paintFinish).tint)
  }

  override refreshHover(): void {
    const scene = this.ctx.scene()
    if (!scene || this.ctx.paint?.current?.active) return
    const st = useStore.getState()
    if (st.tool !== 'paint') return
    if (this.lastTrackHover) {
      const track = st.station.modules.find((m) => m.id === this.lastTrackHover!.trackId)
      if (track?.type === 'track' && !track.cfg.bridge) {
        this.renderTrackHover(scene, st, track, this.lastTrackHover.face)
        return
      }
      this.lastTrackHover = null
    }
    if (this.lastRoofHover) {
      const roof = st.station.modules.find((m): m is RoofModule => m.id === this.lastRoofHover!.roofId && m.type === 'roof')
      if (roof) {
        this.renderRoofHover(scene, st, roof)
        return
      }
      this.lastRoofHover = null
    }
    const hit = this.lastHover
    if (!hit) return
    this.renderHoverFace(scene, st, hit)
  }

  onDown(info: PointerInfo): void {
    this.renderedHover = null
    this.cancelProgressiveJob()
    const scene = this.ctx.scene()
    if (!scene) return
    const st = useStore.getState()
    // A stair's walking surface is the **piece**, not the floor it stands on: the
    // pointer lands on treads, which no cell owns (and the flights run over a
    // carved well), so the brush resolves the stair before anything that needs the
    // cell the ray hit — its treads, risers and half-landing are one material.
    const moduleSurfacePick = this.ctx.pickModuleSurface
    const moduleHit = moduleSurfacePick?.(info.clientX, info.clientY) ?? null
    const pickedId = moduleSurfacePick ? moduleHit?.moduleId ?? null : this.pickModuleAt(info)
    const stair = pickedId ? st.station.modules.find((m) => m.id === pickedId) : undefined
    if (stair?.type === 'track' && hasRoundTunnel(stair)) {
      info.preventDefault()
      const face = dominantFace(moduleHit?.normal ?? info.hit?.normal ?? [0, 0, 1])
      if (st.paintMode === 'pick') {
        st.setPaintFinish(stair.cfg.surfaceFinishes?.[face] ?? stair.cfg.tunnelFinish ?? DEFAULT_MATERIAL)
        st.resumePaintMode()
        return
      }
      const next = info.button === 2
        ? paintTunnelCasing(st.station, stair.id, null, face)
        : st.paintMode === 'volume'
          ? paintTunnelCasing(st.station, stair.id, st.paintFinish)
          : paintTunnelCasing(st.station, stair.id, st.paintFinish, face)
      if (next !== st.station) st.commit(next)
      return
    }
    if (stair?.type === 'track' && stair.cfg.bridge) {
      info.preventDefault()
      if (st.paintMode === 'pick') {
        st.setPaintFinish(stair.cfg.bridgeFinish ?? DEFAULT_MATERIAL)
        st.resumePaintMode()
        return
      }
      const next = paintBridgeSurface(st.station, stair.id, info.button === 2 ? null : st.paintFinish)
      if (next !== st.station) st.commit(next)
      return
    }
    if (stair?.type === 'track') {
      info.preventDefault()
      const face = dominantFace(moduleHit?.normal ?? info.hit?.normal ?? [0, 0, 1])
      if (st.paintMode === 'pick') {
        st.setPaintFinish(stair.cfg.surfaceFinishes?.[face] ?? 'floor.concrete')
        st.resumePaintMode()
        return
      }
      const next = info.button === 2
        ? paintTrackSurface(st.station, stair.id, face, null)
        : st.paintMode === 'volume'
          ? paintTrackSurface(st.station, stair.id, undefined, st.paintFinish)
          : paintTrackSurface(st.station, stair.id, face, st.paintFinish)
      if (next !== st.station) st.commit(next)
      return
    }
    if (stair?.type === 'pillar') {
      info.preventDefault()
      if (st.paintMode === 'pick') {
        st.setPaintFinish(stair.cfg.finish ?? (stair.cfg.size === 'thick' ? DEFAULT_MATERIAL : 'ceil.steel'))
        st.resumePaintMode()
        return
      }
      const next = paintPillarSurface(st.station, stair.id, info.button === 2 ? null : st.paintFinish)
      if (next !== st.station) st.commit(next)
      return
    }
    if (stair?.type === 'roof') {
      info.preventDefault()
      const roofFace = roofTargetFace(stair, moduleHit?.normal ?? info.hit?.normal)
      if (st.paintMode === 'pick') {
        const lifted = roofFace === 'bottom'
          ? (stair.cfg.bottomFinish ?? stair.cfg.finish ?? DEFAULT_ROOF_FINISH)
          : (stair.cfg.finish ?? DEFAULT_ROOF_FINISH)
        st.setPaintFinish(lifted)
        st.resumePaintMode()
        return
      }
      if (info.pointerType === 'touch' || !this.ctx.paint) {
        const targetFace = info.button !== 2 && st.paintMode === 'volume' ? 'both' : roofFace
        const next = paintRoofSurface(
          st.station,
          stair.id,
          info.button === 2 ? null : st.paintFinish,
          info.button !== 2 && st.paintMode === 'surface',
          targetFace,
        )
        if (next !== st.station) st.commit(next)
        return
      }
      this.ctx.paint.current = {
        active: true,
        button: info.button,
        face: roofFace,
        anchor: [stair.x, stair.y, stair.z],
        roofId: stair.id,
        roofFace,
        ...(stair.cfg.variant ? { roofVariant: stair.cfg.variant } : {}),
        ...(stair.cfg.plateSnap ? { roofPlateSnap: stair.cfg.plateSnap } : {}),
        sx: info.clientX,
        sy: info.clientY,
        downTime: performance.now(),
      }
      scene.clearFaceGhost?.()
      const previewTargets = info.button !== 2 && st.paintMode === 'surface'
        ? this.cachedRoofSurface(st.station, stair)
        : [stair]
      scene.setModulePreview?.(
        previewTargets.map(previewRoof),
        info.button === 2,
        info.button === 2 ? undefined : finishDef(st.paintFinish).tint,
      )
      if (info.button === 2 || st.paintMode === 'single') {
        this.ctx.showMeasure?.(info.clientX, info.clientY, msg('length_1_m_width_1_m'))
      }
      return
    }
    if (stair && stair.type === 'stair') {
      if (st.paintMode === 'pick') {
        st.setPaintFinish(stair.cfg.finish ?? faceFinish(st.station.cells, stair.from.x, stair.from.y, stair.from.z, 'top'))
        // 取色 is momentary, exactly as it is over a floor cell.
        st.resumePaintMode()
        return
      }
      // One press is the whole gesture: a stair has one walking surface, so
      // nothing is held open for a drag. Right-click hands it back to the floor.
      info.preventDefault()
      const next = paintStairSurface(st.station, stair.id, info.button === 2 ? null : st.paintFinish)
      if (next !== st.station) st.commit(next)
      return
    }
    const hit = info.hit
    if (!hit) return
    if (!hit.solid) return
    const face = dominantFace(hit.normal)
    if (st.paintMode === 'pick') {
      const lifted = hit.groundFace
        ? groundFaceFinish(st.station, hit.groundFace)
        : faceFinish(st.station.cells, hit.cell[0], hit.cell[1], hit.cell[2], face)
      st.setPaintFinish(lifted)
      // 取色 is momentary: hand the brush back in the `N`/`M` mode it was entered
      // with, so eyedropping a whole-surface brush does not drop it to 单块.
      st.resumePaintMode()
      return
    }
    // Press holds the anchor face; release paints it, or the dragged rectangle.
    info.preventDefault()
    this.ctx.paint.current = {
      active: true,
      button: info.button,
      face,
      anchor: hit.cell,
      ...(hit.point ? { anchorPoint: [hit.point[0], hit.point[1]] as [number, number] } : {}),
      ...(hit.groundFace ? { anchorGroundFace: hit.groundFace } : {}),
      sx: info.clientX,
      sy: info.clientY,
      downTime: performance.now(),
    }
    if (hit.groundFace) {
      const gf = hit.groundFace
      if (info.button !== 2 && st.paintMode === 'volume') {
        if (groundFacePresent(st.station, gf)) scene.setFaceGhost([], face, paintColour(2, st.paintFinish), false, [gf])
        else scene.clearFaceGhost()
      } else if (info.button !== 2 && st.paintMode === 'surface') {
        const hp: [number, number] | undefined = hit.point ? [hit.point[0], hit.point[1]] : undefined
        const { cells, groundFaces, overLimit } = this.cachedSurface(st.station, hit.cell, face, hp, gf)
        if (overLimit) {
          this.multiPlace.setNotice(true, MAX_PAINT_CELLS)
          scene.setFaceGhost(cells, face, paintColour(2, st.paintFinish), false, groundFaces && groundFaces.length > 0 ? groundFaces : [gf])
        } else {
          this.multiPlace.setNotice(false, MAX_PAINT_CELLS)
          scene.setFaceGhost(
            cells,
            face,
            paintColour(0, st.paintFinish),
            false,
            groundFaces && groundFaces.length > 0 ? groundFaces : (groundFacePresent(st.station, gf) ? [gf] : undefined),
          )
        }
      } else {
        if (groundFacePresent(st.station, gf)) scene.setFaceGhost([], face, paintColour(info.button, st.paintFinish), false, [gf])
        else scene.clearFaceGhost()
        this.ctx.showMeasure?.(info.clientX, info.clientY, msg('length_1_m_width_1_m'))
      }
      return
    }
    const gfField = this.groundFieldFor(st.station, hit.cell[2], face)
    if (info.button !== 2 && st.paintMode === 'volume') {
      const vol = this.cachedVolume(st.station, hit.cell)
      if (vol.length > 0 && typeof scene.setMultiFaceGhost === 'function') {
        scene.setMultiFaceGhost(vol, paintColour(0, st.paintFinish))
      } else {
        scene.setFaceGhost(faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.(), stationPlanIndex(st.station.cells), gfField), face, paintColour(2, st.paintFinish))
      }
    } else if (info.button !== 2 && st.paintMode === 'surface') {
      const hp: [number, number] | undefined = hit.point ? [hit.point[0], hit.point[1]] : undefined
      const { cells, groundFaces, overLimit } = this.cachedSurface(st.station, hit.cell, face, hp)
      if (overLimit) {
        this.multiPlace.setNotice(true, MAX_PAINT_CELLS)
        const exploredCells = cells.length > 0 || (groundFaces && groundFaces.length > 0)
          ? cells
          : faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.(), stationPlanIndex(st.station.cells), gfField)
        scene.setFaceGhost(exploredCells, face, paintColour(2, st.paintFinish), false, groundFaces)
      } else {
        this.multiPlace.setNotice(false, MAX_PAINT_CELLS)
        scene.setFaceGhost(
          cells.length > 0 || (groundFaces && groundFaces.length > 0)
            ? cells
            : faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.(), stationPlanIndex(st.station.cells), gfField),
          face,
          paintColour(0, st.paintFinish),
          false,
          groundFaces,
        )
      }
    } else {
      scene.setFaceGhost(faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.(), stationPlanIndex(st.station.cells), gfField), face, paintColour(info.button, st.paintFinish))
      this.ctx.showMeasure?.(info.clientX, info.clientY, msg('length_1_m_width_1_m'))
    }
  }

  onMove(info: PointerInfo): void {
    const scene = this.ctx.scene()
    const hit = info.hit
    if (!scene) return
    const st = useStore.getState()
    const p = this.ctx.paint?.current
    if (p?.active && p.roofId) {
      const anchorRoof = st.station.modules.find((m): m is RoofModule => m.id === p.roofId && m.type === 'roof')
      if (!anchorRoof) return
      const target = this.resolveRoofTarget(scene, info, p, st.station.modules)
      const key = ['roof', ...p.anchor, ...target, p.roofVariant ?? '', p.roofPlateSnap ?? '', p.button, st.paintFinish].join(':')
      this.multiPlace.scheduleFrame(key, () => {
        if (this.ctx.paint.current !== p) return
        const targets = roofsInRect(st.station.modules, anchorRoof, [p.anchor[0], p.anchor[1]], [target[0], target[1]])
        scene.clearFaceGhost?.()
        scene.setModulePreview?.(
          targets.map(previewRoof),
          p.button === 2,
          p.button === 2 ? undefined : finishDef(st.paintFinish).tint,
        )
      })
      scene.setCursor?.(target, true)
      const dx = Math.abs(target[0] - p.anchor[0]) + 1
      const dy = Math.abs(target[1] - p.anchor[1]) + 1
      this.ctx.showMeasure?.(info.clientX, info.clientY, msg('length_value_m_width_value_m', dx, dy))
      return
    }
    // Over a stair/roof/pillar/track the brush finishes the **piece**, not the
    // floor the ray found under it: non-bridge tracks highlight the exact face
    // about to change; other pieces ghost the whole piece.
    const moduleSurfacePick = this.ctx.pickModuleSurface
    const moduleHit = moduleSurfacePick?.(info.clientX, info.clientY) ?? null
    const stairId = moduleSurfacePick ? moduleHit?.moduleId ?? null : this.pickModuleAt(info)
    const stair = stairId ? st.station.modules.find((m) => m.id === stairId) : undefined
    if (stair?.type === 'track' && !stair.cfg.bridge) {
      this.renderedHover = null
      this.cancelProgressiveJob()
      this.lastHover = null
      this.lastRoofHover = null
      const face = dominantFace(moduleHit?.normal ?? info.hit?.normal ?? [0, 0, 1])
      this.lastTrackHover = { trackId: stair.id, face }
      this.renderTrackHover(scene, st, stair, face)
      scene.setCursor(stair.diversion || !Number.isInteger(stair.rot ?? 0) ? hit?.cell ?? null : [stair.x, stair.y, stair.z], true)
      return
    }
    this.lastTrackHover = null
    if (stair?.type === 'roof') {
      this.renderedHover = null
      this.cancelProgressiveJob()
      this.lastHover = null
      const roofFace = roofTargetFace(stair, moduleHit?.normal ?? info.hit?.normal)
      this.lastRoofHover = { roofId: stair.id, face: roofFace }
      this.renderRoofHover(scene, st, stair)
      scene.setCursor([stair.x, stair.y, stair.z], true)
      return
    }
    this.lastRoofHover = null
    if (stair && (stair.type === 'stair' || stair.type === 'pillar' || stair.type === 'track')) {
      this.renderedHover = null
      this.cancelProgressiveJob()
      this.lastHover = null
      scene.clearFaceGhost()
      scene.setModulePreview(stair, false)
      scene.setCursor([stair.x, stair.y, stair.z], true)
      return
    }
    scene.setModulePreview(null)
    if (!hit) {
      this.renderedHover = null
      this.cancelProgressiveJob()
      this.lastHover = null
      return
    }
    this.lastHover = hit
    if (p?.active) {
      if (p.anchorGroundFace) {
        const gf = p.anchorGroundFace
        const endPt: [number, number] = hit.point ? [hit.point[0], hit.point[1]] : [hit.cell[0] + 0.5, hit.cell[1] + 0.5]
        const rect = groundFaceRectTargets(st.station, gf, endPt)
        this.ctx.showMeasure?.(info.clientX, info.clientY, msg('length_value_m_width_value_m', rect.dims[0], rect.dims[1]))
        if (rect.overLimit) {
          this.multiPlace.setNotice(true, MAX_PAINT_CELLS)
          scene.setFaceGhost([], p.face, paintColour(2, st.paintFinish), false, [gf])
          scene.setCursor(hit.cell, true)
          return
        }
        this.multiPlace.setNotice(false, MAX_PAINT_CELLS)
        const key = ['gf', gf.face, gf.axis, gf.x, gf.y, Math.round(endPt[0] * 4), Math.round(endPt[1] * 4), p.button, st.paintFinish].join(':')
        this.multiPlace.deferPreview(scene, key, () => {
          if (this.ctx.paint.current !== p) return
          const r = groundFaceRectTargets(st.station, gf, endPt)
          scene.setFaceGhost([], p.face, paintColour(p.button, st.paintFinish), false, r.targets)
        })
        scene.setCursor(hit.cell, true)
        return
      }
      const gfField = this.groundFieldFor(st.station, p.anchor[2], p.face)
      // The rectangle runs to the cell under the pointer, on the anchor plane.
      const frame = editFrame(st.station.cells,p.anchor,hit.cell)
      const [du, dv] = planeDimensions(frame.a,frame.b,p.face)
      this.ctx.showMeasure?.(info.clientX, info.clientY, msg('length_value_m_width_value_m', du, dv))
      if (planeCellCount(frame.a,frame.b,p.face) > MAX_PAINT_CELLS) {
        this.multiPlace.setNotice(true, MAX_PAINT_CELLS)
        scene.setFaceGhost(faceTargets([p.anchor], p.face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.(), stationPlanIndex(st.station.cells), gfField), p.face, paintColour(2, st.paintFinish))
        scene.setCursor(hit.cell, true)
        return
      }
      this.multiPlace.setNotice(false, MAX_PAINT_CELLS)
      const key = [...p.anchor, ...hit.cell, p.face, p.button, st.paintFinish].join(':')
      this.multiPlace.deferPreview(scene, key, () => {
        if (this.ctx.paint.current !== p) return
        const cells = frame.world(planeCells(frame.a,frame.b,p.face))
        scene.setFaceGhost(faceTargets(cells, p.face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.(), stationPlanIndex(st.station.cells), gfField), p.face, paintColour(p.button, st.paintFinish))
      })
    } else {
      this.renderHoverFace(scene, st, hit)
    }
    scene.setCursor(hit.cell, true)
  }

  onUp(info: PointerInfo): void {
    this.renderedHover = null
    this.cancelProgressiveJob()
    this.cancelPreview()
    const p = this.ctx.paint?.current ?? null
    if (this.ctx.paint) this.ctx.paint.current = null
    if (p?.active) this.ctx.clearMeasure?.()
    if (p?.active && p.roofId) {
      this.ctx.scene()?.setModulePreview?.(null)
      const st = useStore.getState()
      const rect = performance.now() - p.downTime >= LONG_PRESS_MS && isMoved(p, info)
      const finish = p.button === 2 ? null : st.paintFinish
      let next = st.station
      if (!rect) {
        const surface = p.button !== 2 && st.paintMode === 'surface'
        const targetFace = p.button !== 2 && st.paintMode === 'volume' ? 'both' : (p.roofFace ?? 'top')
        next = paintRoofSurface(st.station, p.roofId, finish, surface, targetFace)
      } else {
        const anchorRoof = st.station.modules.find((m): m is RoofModule => m.id === p.roofId && m.type === 'roof')
        if (anchorRoof) {
          const target = this.resolveRoofTarget(this.ctx.scene(), info, p, st.station.modules)
          const targets = roofsInRect(st.station.modules, anchorRoof, [p.anchor[0], p.anchor[1]], [target[0], target[1]])
          next = paintRoofModules(st.station, targets.map((m) => m.id), finish, p.roofFace ?? 'top')
        }
      }
      if (next !== st.station) st.commit(next)
      return
    }
    if (p?.active) {
      this.ctx.scene()?.clearFaceGhost()
      const hit = info.hit
      const rect = performance.now() - p.downTime >= LONG_PRESS_MS && isMoved(p, info)
      const st = useStore.getState()
      if (p.anchorGroundFace) {
        const gf = p.anchorGroundFace
        if (p.button !== 2 && !rect && st.paintMode === 'surface') {
          const { cells: flood, groundFaces: floodGF, overLimit } = this.cachedSurface(st.station, p.anchor, p.face, p.anchorPoint, gf)
          if (overLimit) {
            this.multiPlace.setNotice(true, MAX_PAINT_CELLS)
            return
          }
          this.multiPlace.setNotice(false, MAX_PAINT_CELLS)
          if (flood.length === 0 && (!floodGF || floodGF.length === 0)) return
          const next = paintSurfaceMixed(st.station, flood, floodGF ?? [], p.face, st.paintFinish)
          if (next !== st.station) st.commit(next)
          return
        }
        if (p.button !== 2 && !rect && st.paintMode === 'volume') {
          this.multiPlace.setNotice(false, MAX_PAINT_CELLS)
          return
        }
        let targets = [gf]
        if (rect) {
          const endPt: [number, number] = hit?.point
            ? [hit.point[0], hit.point[1]]
            : hit
              ? [hit.cell[0] + 0.5, hit.cell[1] + 0.5]
              : p.anchorPoint ?? [p.anchor[0] + 0.5, p.anchor[1] + 0.5]
          const r = groundFaceRectTargets(st.station, gf, endPt)
          if (r.overLimit) {
            this.multiPlace.setNotice(true, MAX_PAINT_CELLS)
            return
          }
          targets = r.targets
        } else if (!groundFacePresent(st.station, gf)) {
          targets = []
        }
        this.multiPlace.setNotice(false, MAX_PAINT_CELLS)
        if (targets.length === 0) return
        const next = p.button === 2
          ? eraseGroundFaces(st.station, targets)
          : paintGroundFaces(st.station, targets, st.paintFinish)
        if (next !== st.station) st.commit(next)
        return
      }
      const end = hit ? hit.cell : p.anchor
      const frame = editFrame(st.station.cells,p.anchor,end)
      if (rect && planeCellCount(frame.a,frame.b,p.face) > MAX_PAINT_CELLS) {
        this.multiPlace.setNotice(true, MAX_PAINT_CELLS)
        return
      }
      if (p.button !== 2 && !rect && st.paintMode === 'surface') {
        const { cells: flood, groundFaces: floodGF, overLimit } = this.cachedSurface(st.station, p.anchor, p.face, p.anchorPoint)
        if (overLimit) {
          this.multiPlace.setNotice(true, MAX_PAINT_CELLS)
          return
        }
        this.multiPlace.setNotice(false, MAX_PAINT_CELLS)
        if (flood.length === 0 && (!floodGF || floodGF.length === 0)) return
        const next = paintSurfaceMixed(st.station, flood, floodGF ?? [], p.face, st.paintFinish)
        if (next !== st.station) st.commit(next)
        return
      }
      this.multiPlace.setNotice(false, MAX_PAINT_CELLS)
      const gfField = this.groundFieldFor(st.station, p.anchor[2], p.face)
      const cells = rect ? frame.world(planeCells(frame.a,frame.b,p.face)) : [p.anchor]
      const targets = faceTargets(cells, p.face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.(), stationPlanIndex(st.station.cells), gfField)
      if (targets.length === 0) return
      const next =
        p.button === 2
          ? eraseFaces(st.station, targets, p.face)
          : !rect && st.paintMode === 'volume'
            ? fillVolume(st.station, p.anchor[0], p.anchor[1], p.anchor[2], st.paintFinish)
            : paintFaces(st.station, targets, p.face, st.paintFinish)
      if (next !== st.station) st.commit(next)
    }
  }
}
