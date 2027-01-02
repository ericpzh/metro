// The 移动 controller: its tile picks up equipment on the first click and drops
// it on the next. An already-carried piece owns the pointer from either this tool
// or the 信息 card flow (GAME-SPEC §9.5).

import { isCompactAcUnit } from '../../sim/acUnits.ts'
import { axisTile } from '../../sim/blockAxis.ts'
import { firstAuthoredCell } from '../../sim/solidCellIndex.ts'
import { aimBracketSign, aimWallMountedFace, calligraphyOnPillar, curtainStackHostTopZ, isCeilingHung, isCurtainStackHost, isFloorCurtain, isWallMounted, moveCandidate, moveDropReason, placementColliders, snapCurtainToStack, wallDecorAnchorZ, wallFaceOf } from '../../sim/placement.ts'
import type { Module, Vec3i } from '../../sim/types.ts'
import { useStore } from '../store.ts'
import { ToolController } from './ToolController.ts'
import type { PointerInfo } from './ToolContext.ts'
import { boothSignHit } from './boothSignHit.ts'
import { moduleAim } from './moduleAim.ts'

/**
 * The id a carried piece (移动) wears as a ghost. A translated piece must not mint
 * into the caches keyed by a *placed* module's id — a 指示牌's printed plate and a
 * 电视's station plate are looked up by id, and a preview owns only what it made
 * itself (`SceneRenderer.setModulePreview`).
 */
const MOVE_GHOST_ID = 'move-preview'

export class MoveController extends ToolController {
  readonly tool = 'move' as const

  onDown(info: PointerInfo): void {
    const st = useStore.getState()
    // In the 移动 tool, the first click picks up the equipment under the pointer;
    // a later click drops it. This is the select-then-move flow in one gesture.
    if (!st.moveDraft) {
      if (info.button !== 0) return
      const id = this.ctx.pickModule(info.clientX, info.clientY)
      if (!id) return
      info.preventDefault()
      st.liftModule(id)
      const hit = info.hit
      if (useStore.getState().moveDraft && hit) {
        this.ctx.hover.current = { cell: hit.cell, place: hit.place, solid: hit.solid, moduleId: hit.moduleId, point: [hit.point[0], hit.point[1], hit.point[2]] }
        this.refreshHover()
      }
      return
    }
    // A right press puts the piece back where it came from (the card's 取消).
    if (info.button === 2) {
      info.preventDefault()
      st.cancelMove()
      this.clearPreview()
      return
    }
    // A left press drops it at the pointer — aimed from the press itself, so a
    // touch that never saw a pointer move still lands where it was tapped.
    const hit = this.signHit(info)
    if (hit) {
      this.ctx.hover.current = {
        cell: hit.cell,
        place: hit.place,
        solid: hit.solid,
        moduleId: hit.moduleId,
        point: [hit.point[0], hit.point[1], hit.point[2]],
      }
      this.refreshHover()
    }
    info.preventDefault()
    st.confirmMove()
    if (!useStore.getState().moveDraft) this.clearPreview()
  }

  onMove(info: PointerInfo): void {
    // While a piece is in the air every move only aims it. Nothing else
    // the pointer could do — selecting, building, painting — happens until it is
    // dropped or put back.
    const scene = this.ctx.scene()
    const hit = this.signHit(info)
    if (!scene) return
    if (!useStore.getState().moveDraft) {
      const id = this.pickModuleAt(info)
      const mod = id ? useStore.getState().station.modules.find((m) => m.id === id) : undefined
      scene.setHoverHighlight?.(null)
      scene.setModulePreview(mod ?? null, false, 0x168cff)
      scene.setCursor(null)
      return
    }
    scene.setHoverHighlight?.(null)
    if (!hit) return
    this.ctx.hover.current = { cell: hit.cell, place: hit.place, solid: hit.solid, moduleId: hit.moduleId, point: [hit.point[0], hit.point[1], hit.point[2]] }
    this.refreshHover()
  }

  // The drop commits on press; the release owns nothing.
  onUp(_info: PointerInfo): void {}

  private signHit(info: PointerInfo) {
    const st = useStore.getState()
    const mod = st.moveDraft?.module
    const scene = this.ctx.scene()
    return scene && mod?.type === 'sign' && mod.cfg.mount === 'wall'
      ? boothSignHit(scene, st.station.modules, info.clientX, info.clientY, info.hit)
      : info.hit
  }

  /**
   * The cell a carried piece is aimed at: the floor block under the pointer, or —
   * for a wall panel, the cell in front of that wall (`wallMountStandCell`), and
   * for a hung fitting, the floor under the ceiling slab (`ceilingMountStandCell`)
   * — exactly as a fresh placement resolves the same hover.
   */
  private moveAnchorAt(h: { cell: [number, number, number]; place: [number, number, number]; solid: boolean; point?: [number, number, number?] }): Vec3i {
    const st = useStore.getState()
    const d = st.moveDraft
    const [x, y, z] = d ? moduleAim(st.station, d.module, h) : h.cell
    const axis = d?.module.axis ?? (d && !isWallMounted(d.module) ? st.buildAxis : 0)
    if (axis && h.point && d && !isWallMounted(d.module)) {
      const [ax, ay] = axisTile(axis, h.point[0], h.point[1], z)
      return { x: ax, y: ay, z }
    }
    return { x, y, z }
  }

  /** Drop the lift's ghost, cursor and highlight. The piece itself is untouched. */
  clearPreview(): void {
    this.ctx.scene()?.setModulePreview(null)
    this.ctx.scene()?.setCollisionHighlight(null)
    this.ctx.scene()?.setHoverHighlight?.(null)
    this.ctx.scene()?.setCursor(null)
  }

  /**
   * Rebuild a carried piece's ghost where it is aimed. The piece is *not* in the
   * drawn station while it is in the air (`moveDraft`), so this translucent copy —
   * the same one a fresh placement shows — is the whole read of "in the hand".
   *
   * With no hover (the pointer is off the canvas, or on the 信息 card reaching for
   * 确认) the piece stays parked where it was last aimed, so the card still has
   * something to drop. Everything the ghost shows is pushed back into the draft
   * (`aimMove`), including the exact module it would place, so the 确认 and the commit
   * cannot disagree with what is on screen.
   */
  override refreshHover(): void {
    const scene = this.ctx.scene()
    const st = useStore.getState()
    const d = st.moveDraft
    if (!scene || !d) return
    const h = this.ctx.hover.current
    const at = h ? this.moveAnchorAt(h) : d.at
    if (!at) {
      this.clearPreview()
      st.aimMove(null, null, '')
      return
    }
    // The piece is rebuilt from the **document's** copy every time, so a board
    // edited, or an undo taken, while it is in the air shows up under the pointer
    // instead of a lift-time snapshot — its `cfg` is the live one; only the cell
    // and the rotation are the player's aim.
    let current = st.station.modules.find((m) => m.id === d.module.id) ?? d.module
    let rot = d.rot
    // A turn that came from a **named block face** under the pointer, rather than from
    // the piece's carried rotation, is the pointer's answer: a 地面出入口 is a shallow
    // sign on the block it was aimed at, and its `cfg.mountZ` names that course, so the
    // camera must not re-aim it at a neighbour (`autofaceWallMount`'s ranking would).
    let aimedAtBlock = false
    if (h && current.type === 'ac-unit' && isCompactAcUnit(current.cfg)) {
      const sideHit = h.solid && (h.cell[0] !== h.place[0] || h.cell[1] !== h.place[1])
      if (sideHit) {
        current = { ...current, cfg: { variant: 'compact', mount: 'wall' } }
      } else {
        const align = current.cfg.align
        current = { ...current, cfg: { variant: 'compact', ...(align ? { align } : {}) } }
      }
    }
    if (h && ((current.type === 'exit' && current.cfg.style === 'doorway') || ((current.type === 'tunnel-fixture' || current.type === 'ac-unit') && isWallMounted(current)))) {
      const backing = st.station.cells.find((c) => c.fill === 'solid'
        && c.x === h.cell[0] && c.y === h.cell[1] && c.z === h.cell[2])
      if (backing) {
        if (current.type === 'exit' && current.cfg.style === 'doorway') {
          // A ground exit is supported by the exact block face under the pointer.
          // Carrying the old mountZ offset makes a higher target snap one course up.
          current = { ...current, cfg: { ...current.cfg, mountZ: current.z + (backing.z - at.z) } }
        }
        const dx = backing.x - at.x
        const dy = backing.y - at.y
        // A step to a **neighbouring** cell names the face the panel hangs on; a hit
        // on the piece's own cell (a floor top) names no face at all.
        aimedAtBlock = Math.abs(dx) + Math.abs(dy) === 1
        if (dx === 0 && dy === -1) rot = 0
        else if (dx === 1 && dy === 0) rot = 1
        else if (dx === 0 && dy === 1) rot = 2
        else if (dx === -1 && dy === 0) rot = 3
      }
    }
    if (current.type === 'calligraphy' && current.cfg.pillarId) {
      const { pillarId: _pillarId, ...cfg } = current.cfg
      current = { ...current, cfg }
    }
    const host = h ? st.station.modules.find(m => m.id === h.moduleId) : undefined
    const bracket = current.type === 'sign' && current.cfg.mount === 'bracket' ? current : null
    const wallBacking = h ? firstAuthoredCell(st.station.cells, ...h.cell) : undefined
    const pillarCandidate = h && bracket
      ? aimBracketSign(bracket, h.cell, h.place, h.point, host, wallBacking, st.station.modules)
      : h ? calligraphyOnPillar(current, host, h.point) : null
    const wallFaceCandidate = (() => {
      if (!h || bracket || pillarCandidate || !isWallMounted(current)) return null
      let aligned: Module = current.type === 'exit' && current.cfg.style === 'doorway'
        ? { ...current, x: at.x, y: at.y, z: at.z, rot, cfg: { ...current.cfg, mountZ: h.cell[2] } }
        : { ...current, x: at.x, y: at.y, z: at.z, rot }
      if (!(current.type === 'exit' && current.cfg.style === 'doorway') && h.point?.[2] !== undefined && (h.cell[0] !== h.place[0] || h.cell[1] !== h.place[1])
        && current.type !== 'urinal' && current.type !== 'tvm' && !(current.type === 'sign' && current.cfg.boothId)) {
        aligned = { ...aligned, z: wallDecorAnchorZ(aligned, h.cell[2]) }
      }
      return aimWallMountedFace(st.station.cells, aligned, h.cell, h.place, h.point, wallBacking, host, st.station.modules)
    })()
    const stackHost = h && isFloorCurtain(current)
      ? st.station.modules.find(m => m.id === h.moduleId && m.id !== current.id && isCurtainStackHost(m)
        && curtainStackHostTopZ(m) === at.z)
      : undefined
    const stackCandidate = stackHost && isFloorCurtain(current) && isCurtainStackHost(stackHost)
      ? snapCurtainToStack({ ...current, rot }, stackHost, [at.x, at.y], st.station.modules, st.station.cells)
      : null
    const { module: candidate, reason } = bracket && !pillarCandidate
      ? { module: d.candidate ?? bracket, reason: 'wall' }
      : pillarCandidate
      ? { module: pillarCandidate, reason: moveDropReason(st.station.cells, st.station.modules, pillarCandidate) }
      : wallFaceCandidate
      ? { module: wallFaceCandidate, reason: moveDropReason(st.station.cells, st.station.modules, wallFaceCandidate) }
      : stackCandidate
      ? { module: stackCandidate, reason: moveDropReason(st.station.cells, st.station.modules, stackCandidate) }
      : h || !d.candidate
      ? moveCandidate(st.station.cells, st.station.modules, current, at, rot, h?.point ? [h.point[0], h.point[1]] : undefined, aimedAtBlock ? undefined : this.facing(), st.station.lines, !isWallMounted(current) ? st.buildAxis : 0)
      : { module: d.candidate, reason: d.reason }
    // A ghost carries a private id: a 指示牌's printed plate and a 电视's station
    // plate are cached per module id, and a preview must never mint into the copy a
    // placed piece owns (`setModulePreview` disposes what its ghost created).
    // A wall panel or a hung fitting lives on its surface: the ghost is the
    // highlight, never a floor cell.
    scene.setCursor(isWallMounted(candidate) || isCeilingHung(candidate) ? null : [at.x, at.y, at.z], reason === '')
    scene.setModulePreview({ ...candidate, id: MOVE_GHOST_ID }, reason !== '')
    scene.setCollisionHighlight(reason === '' ? null : placementColliders(st.station.modules, candidate, st.station.cells).map((m) => m.id))
    const reportedAt = (candidate.type === 'calligraphy' || bracket || wallFaceOf(candidate)) ? { x: candidate.x, y: candidate.y, z: candidate.z } : at
    st.aimMove(reportedAt, candidate, reason)
  }
}
