// The 材质 (paint) tool: press a face or roof, drag a rectangle on its plane; a
// stair's walking surface paints as one piece. The brush's own `pick` overlay
// lifts a finish back into it; the 工具 folder's 吸取 (`P`) is the eyedropper
// players reach for — it lifts equipment as well as finishes. Moved verbatim
// from app/Viewport.tsx (GAME-SPEC §8: 材质 paint tools).

import { eraseFaces, faceFinish, fillVolume, paintFaces, paintRoofModules, paintRoofSurface, paintStairSurface, paintPillarSurface, paintBridgeSurface, paintTrackSurface, paintTunnelCasing, roofsInRect, surfaceRegion, volumeFaces, type StationState, type SurfaceRegionResult, type VolumeFaceTarget } from '../../build/model.ts'
import { MAX_PAINT_CELLS } from '../../sim/constants.ts'
import { DEFAULT_ROOF_FINISH, ROOF_THICKNESS, TRUSS_ROOF_BASE } from '../../sim/structures.ts'
import { DEFAULT_MATERIAL, finishDef } from '../../sim/finishes.ts'
import { hasRoundTunnel } from '../../sim/tunnel.ts'
import type { Face, FinishId, Module } from '../../sim/types.ts'
import type { SceneRenderer } from '../../render/scene.ts'
import { useStore } from '../store.ts'
import { dominantFace, faceTargets, planeCellCount, planeCells } from './geometry/faces.ts'
import { isMoved, LONG_PRESS_MS } from './geometry/pointer.ts'
import { ToolController } from './ToolController.ts'
import type { PaintDrag, PointerInfo } from './ToolContext.ts'

type RoofModule = Extract<Module, { type: 'roof' }>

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
  if (!m.cfg.finish) return m
  const cfg = { ...m.cfg }
  delete cfg.finish
  return { ...m, cfg }
}

export class PaintTool extends ToolController {
  readonly tool = 'paint' as const
  private surfaceCache: { station: StationState; key: string; result: SurfaceRegionResult } | null = null
  private volumeCache: { station: StationState; key: string; targets: VolumeFaceTarget[] } | null = null
  private lastHover: NonNullable<PointerInfo['hit']> | null = null

  clearHover(): void {
    this.lastHover = null
  }

  private cachedSurface(station: StationState, cell: [number, number, number], face: Face): SurfaceRegionResult {
    const key = `${cell[0]},${cell[1]},${cell[2]}:${face}`
    if (this.surfaceCache && this.surfaceCache.station === station && this.surfaceCache.key === key) {
      return this.surfaceCache.result
    }
    const result = surfaceRegion(station, cell[0], cell[1], cell[2], face)
    this.surfaceCache = { station, key, result }
    return result
  }

  private cachedVolume(station: StationState, cell: [number, number, number]): VolumeFaceTarget[] {
    const key = `${cell[0]},${cell[1]},${cell[2]}`
    if (this.volumeCache && this.volumeCache.station === station && this.volumeCache.key === key) {
      return this.volumeCache.targets
    }
    const targets = volumeFaces(station, cell[0], cell[1], cell[2])
    this.volumeCache = { station, key, targets }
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
      scene.clearFaceGhost()
      return
    }
    const face = dominantFace(hit.normal)
    if (st.paintMode === 'volume') {
      const vol = this.cachedVolume(st.station, hit.cell)
      if (vol.length > 0 && typeof scene.setMultiFaceGhost === 'function') {
        scene.setMultiFaceGhost(vol, paintColour(0, st.paintFinish))
      } else {
        scene.setFaceGhost(faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.()), face, paintColour(2, st.paintFinish))
      }
    } else if (st.paintMode === 'surface') {
      const { cells, overLimit } = this.cachedSurface(st.station, hit.cell, face)
      if (overLimit) {
        scene.setFaceGhost(faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.()), face, paintColour(2, st.paintFinish))
      } else {
        scene.setFaceGhost(
          cells.length > 0 ? cells : faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.()),
          face,
          paintColour(0, st.paintFinish),
        )
      }
    } else {
      scene.setFaceGhost(faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.()), face, paintColour(0, st.paintFinish))
    }
  }

  override refreshHover(): void {
    const scene = this.ctx.scene()
    const hit = this.lastHover
    if (!scene || !hit || this.ctx.paint?.current?.active) return
    const st = useStore.getState()
    if (st.tool !== 'paint') return
    this.renderHoverFace(scene, st, hit)
  }

  onDown(info: PointerInfo): void {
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
      if (st.paintMode === 'pick') {
        st.setPaintFinish(stair.cfg.tunnelFinish ?? DEFAULT_MATERIAL)
        st.resumePaintMode()
        return
      }
      const next = paintTunnelCasing(st.station, stair.id, info.button === 2 ? null : st.paintFinish)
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
      const next = paintTrackSurface(st.station, stair.id, face, info.button === 2 ? null : st.paintFinish)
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
      if (st.paintMode === 'pick') {
        st.setPaintFinish(stair.cfg.finish ?? DEFAULT_ROOF_FINISH)
        st.resumePaintMode()
        return
      }
      if (info.pointerType === 'touch' || !this.ctx.paint) {
        const next = paintRoofSurface(st.station, stair.id, info.button === 2 ? null : st.paintFinish, st.paintMode === 'surface')
        if (next !== st.station) st.commit(next)
        return
      }
      this.ctx.paint.current = {
        active: true,
        button: info.button,
        face: 'top',
        anchor: [stair.x, stair.y, stair.z],
        roofId: stair.id,
        ...(stair.cfg.variant ? { roofVariant: stair.cfg.variant } : {}),
        ...(stair.cfg.plateSnap ? { roofPlateSnap: stair.cfg.plateSnap } : {}),
        sx: info.clientX,
        sy: info.clientY,
        downTime: performance.now(),
      }
      scene.clearFaceGhost?.()
      scene.setModulePreview?.([previewRoof(stair)], info.button === 2, info.button === 2 ? undefined : finishDef(st.paintFinish).tint)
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
      st.setPaintFinish(faceFinish(st.station.cells, hit.cell[0], hit.cell[1], hit.cell[2], face))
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
      sx: info.clientX,
      sy: info.clientY,
      downTime: performance.now(),
    }
    if (info.button !== 2 && st.paintMode === 'volume') {
      const vol = this.cachedVolume(st.station, hit.cell)
      if (vol.length > 0 && typeof scene.setMultiFaceGhost === 'function') {
        scene.setMultiFaceGhost(vol, paintColour(0, st.paintFinish))
      } else {
        scene.setFaceGhost(faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.()), face, paintColour(2, st.paintFinish))
      }
    } else if (info.button !== 2 && st.paintMode === 'surface') {
      const { cells, overLimit } = this.cachedSurface(st.station, hit.cell, face)
      if (overLimit) {
        this.multiPlace.setNotice(true)
        scene.setFaceGhost(faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.()), face, paintColour(2, st.paintFinish))
      } else {
        this.multiPlace.setNotice(false)
        scene.setFaceGhost(
          cells.length > 0 ? cells : faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.()),
          face,
          paintColour(0, st.paintFinish),
        )
      }
    } else {
      scene.setFaceGhost(faceTargets([hit.cell], face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.()), face, paintColour(info.button, st.paintFinish))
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
      return
    }
    // Over a stair/roof/pillar/track the brush finishes the **piece**, not the
    // floor the ray found under it: the piece itself is ghosted as the target,
    // and no cell face is previewed (that would point at the wrong thing).
    const stairId = this.pickModuleAt(info)
    const stair = stairId ? st.station.modules.find((m) => m.id === stairId) : undefined
    if (stair && (stair.type === 'stair' || stair.type === 'roof' || stair.type === 'pillar' || stair.type === 'track')) {
      this.lastHover = null
      scene.clearFaceGhost()
      scene.setModulePreview(stair.type === 'track' && hasRoundTunnel(stair) ? null : stair, false)
      scene.setCursor([stair.x, stair.y, stair.z], true)
      return
    }
    scene.setModulePreview(null)
    if (!hit) {
      this.lastHover = null
      return
    }
    this.lastHover = hit
    if (p?.active) {
      // The rectangle runs to the cell under the pointer, on the anchor plane.
      if (planeCellCount(p.anchor, hit.cell, p.face) > MAX_PAINT_CELLS) {
        this.multiPlace.setNotice(true)
        scene.setFaceGhost(faceTargets([p.anchor], p.face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.()), p.face, paintColour(2, st.paintFinish))
        scene.setCursor(hit.cell, true)
        return
      }
      this.multiPlace.setNotice(false)
      const key = [...p.anchor, ...hit.cell, p.face, p.button, st.paintFinish].join(':')
      this.multiPlace.deferPreview(scene, key, () => {
        if (this.ctx.paint.current !== p) return
        const cells = planeCells(p.anchor, hit.cell, p.face)
        scene.setFaceGhost(faceTargets(cells, p.face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.()), p.face, paintColour(p.button, st.paintFinish))
      })
    } else {
      this.renderHoverFace(scene, st, hit)
    }
    scene.setCursor(hit.cell, true)
  }

  onUp(info: PointerInfo): void {
    this.cancelPreview()
    const p = this.ctx.paint?.current ?? null
    if (this.ctx.paint) this.ctx.paint.current = null
    if (p?.active && p.roofId) {
      this.ctx.scene()?.setModulePreview?.(null)
      const st = useStore.getState()
      const rect = performance.now() - p.downTime >= LONG_PRESS_MS && isMoved(p, info)
      const finish = p.button === 2 ? null : st.paintFinish
      let next = st.station
      if (!rect) {
        next = paintRoofSurface(st.station, p.roofId, finish, st.paintMode === 'surface')
      } else {
        const anchorRoof = st.station.modules.find((m): m is RoofModule => m.id === p.roofId && m.type === 'roof')
        if (anchorRoof) {
          const target = this.resolveRoofTarget(this.ctx.scene(), info, p, st.station.modules)
          const targets = roofsInRect(st.station.modules, anchorRoof, [p.anchor[0], p.anchor[1]], [target[0], target[1]])
          next = paintRoofModules(st.station, targets.map((m) => m.id), finish)
        }
      }
      if (next !== st.station) st.commit(next)
      return
    }
    if (p?.active) {
      this.ctx.scene()?.clearFaceGhost()
      const hit = info.hit
      const rect = performance.now() - p.downTime >= LONG_PRESS_MS && isMoved(p, info)
      const end = hit ? hit.cell : p.anchor
      if (rect && planeCellCount(p.anchor, end, p.face) > MAX_PAINT_CELLS) {
        this.multiPlace.setNotice(true)
        return
      }
      const st = useStore.getState()
      if (p.button !== 2 && !rect && st.paintMode === 'surface') {
        const { cells: flood, overLimit } = this.cachedSurface(st.station, p.anchor, p.face)
        if (overLimit) {
          this.multiPlace.setNotice(true)
          return
        }
        this.multiPlace.setNotice(false)
        if (flood.length === 0) return
        const next = paintFaces(st.station, flood, p.face, st.paintFinish)
        if (next !== st.station) st.commit(next)
        return
      }
      this.multiPlace.setNotice(false)
      const cells = rect ? planeCells(p.anchor, end, p.face) : [p.anchor]
      const targets = faceTargets(cells, p.face, this.ctx.solids(), this.ctx.thins(), this.ctx.slopes?.())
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
