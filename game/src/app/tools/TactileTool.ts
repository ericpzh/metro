import { msg } from '../../sim/i18n.ts'
import { axisAddress, moduleAxisDegrees, axisTile, orientedModuleAnchor } from '../../sim/blockAxis.ts'
import { addEquipment, createModule, fenceRotForLine, nextModuleId, removeModule, tactileVariantForPalette } from '../../build/model.ts'
import { checkModulePlacements } from '../../build/validation.ts'
import { tactileAt } from '../../sim/floorDecor.ts'
import { resolveToolModuleAlign } from '../../sim/moduleAlign.ts'
import { equipmentReason, equipmentRefusalNotice, placementColliders } from '../../sim/placement.ts'
import type { Module } from '../../sim/types.ts'
import { useStore } from '../store.ts'
import { dragCellCount, straightLineCells } from './geometry/cells.ts'
import { isMoved, LONG_PRESS_MS } from './geometry/pointer.ts'
import { ToolController } from './ToolController.ts'
import type { PointerInfo } from './ToolContext.ts'

/** Tactile tiles use the fence's straight-run gesture and one edit per release (§9.5). */
export class TactileTool extends ToolController {
  readonly tool = 'module' as const

  onDown(info: PointerInfo, pickedModuleId?: string): void {
    if (!info.hit) return
    const st = useStore.getState()
    const removing = st.tool === 'delete' || info.button === 2
    const pickedId = pickedModuleId ?? this.pickModuleAt(info)
    const picked = st.station.modules.find((m) => m.id === pickedId)
    const old = picked?.type === 'tactile' ? picked
      : (tactileAt(st.station.modules, info.hit.cell[0], info.hit.cell[1], info.hit.cell[2], undefined, st.buildAxis)
        ?? tactileAt(st.station.modules, ...info.hit.cell))
    if (removing && old?.type !== 'tactile') {
      st.setNotice(msg('no_tactile_paving_to_remove_here'))
      return
    }
    if (!removing && !info.hit.solid) {
      st.setNotice(equipmentRefusalNotice('floor'))
      return
    }
    info.preventDefault()
    const anchor: [number, number, number] = removing && old
      ? [old.x, old.y, old.z]
      : (st.buildAxis && info.hit.point ? axisTile(st.buildAxis, info.hit.point[0], info.hit.point[1], info.hit.cell[2]) : info.hit.cell)
    this.ctx.drag.current = {
      active: true, tactile: true, button: info.button, mode: removing ? 'remove' : 'add',
      eraseAxis: old ? moduleAxisDegrees(old) : st.buildAxis,
      anchor, z: anchor[2], shift: true, sx: info.clientX, sy: info.clientY, downTime: performance.now(),
      tileType: removing && old?.type === 'tactile' ? `tactile-${old.cfg.variant}` : st.moduleType,
    }
    this.draw([anchor])
  }

  onMove(info: PointerInfo): void {
    if (!info.hit) return
    const drag = this.ctx.drag.current
    if (drag?.tactile) {
      const dragging = (drag.mode === 'remove' || performance.now() - drag.downTime >= LONG_PRESS_MS) && isMoved(drag, info)
      const st = useStore.getState()
      const axis = drag.mode === 'add' ? st.buildAxis : drag.eraseAxis ?? 0
      const target: [number, number, number] = axis && info.hit.point
        ? axisTile(axis, info.hit.point[0], info.hit.point[1], drag.z)
        : [info.hit.cell[0], info.hit.cell[1], drag.z]
      const count = dragging ? dragCellCount(axis ? axisAddress(axis, drag.anchor, true) : drag.anchor, axis ? axisAddress(axis, target, true) : target, true) : 1
      const over = drag.mode === 'add' && this.multiPlace.check(count)
      const scene = this.ctx.scene()
      if (!scene) return
      scene?.setCursor(dragging ? target : drag.anchor, !over)
      const key = [...drag.anchor, ...target, drag.z, drag.tileType, drag.mode, st.moduleRot, st.tactileColour, st.moduleAlign, axis, st.stationEpoch].join(':')
      if (over) {
        this.multiPlace.deferRefusal(scene, key, () => {
          if (this.ctx.drag.current !== drag) return
          this.multiPlace.refuse(this.ctx.scene(), this.cells(info), dragging ? target : drag.anchor)
        })
      } else if (count > 1) {
        this.multiPlace.deferPreview(scene, key, () => {
          if (this.ctx.drag.current === drag) this.draw(this.cells(info))
        })
      } else {
        this.cancelPreview()
        this.draw([drag.anchor])
      }
    } else {
      this.cancelPreview()
      const st = useStore.getState()
      const cell = st.buildAxis && info.hit.point ? axisTile(st.buildAxis, info.hit.point[0], info.hit.point[1], info.hit.cell[2]) : info.hit.cell
      this.ctx.hover.current = { cell, place: info.hit.place, solid: info.hit.solid }
      this.draw([cell])
    }
  }

  override refreshHover(): void {
    const d = this.ctx.drag.current
    if (d?.tactile) this.draw(d.tileCells ?? [d.anchor])
    else if (this.ctx.hover.current) this.draw([this.ctx.hover.current.cell])
  }

  private cells(info: PointerInfo): Array<[number, number, number]> {
    const d = this.ctx.drag.current!
    const st = useStore.getState()
    const axis = d.mode === 'add' ? st.buildAxis : d.eraseAxis ?? 0
    if (!((d.mode === 'remove' || performance.now() - d.downTime >= LONG_PRESS_MS) && isMoved(d, info))) return [d.anchor]
    const target = info.hit
      ? (axis && info.hit.point ? axisTile(axis, info.hit.point[0], info.hit.point[1], d.z) : [info.hit.cell[0], info.hit.cell[1], d.z] as [number, number, number])
      : d.anchor
    if (!axis) return straightLineCells(d.anchor, target, d.z)
    return straightLineCells(axisAddress(axis, d.anchor, true), axisAddress(axis, target, true), d.z).map(c => axisAddress(axis, c))
  }

  private candidates(cells: Array<[number, number, number]>): Module[] {
    const st = useStore.getState()
    const d = this.ctx.drag.current
    const type = d?.tileType ?? st.moduleType
    const variant = tactileVariantForPalette(type)
    const axis = d?.mode === 'remove' ? d.eraseAxis ?? 0 : st.buildAxis
    const lineCells = axis ? cells.map(c => axisAddress(axis, c, true)) : cells
    const lineRot = fenceRotForLine(lineCells)
    const rot = lineRot === null ? st.moduleRot : (st.moduleRot % 2 === lineRot % 2 ? st.moduleRot : lineRot)
    const moduleAlign = resolveToolModuleAlign(type, st.moduleAlign)
    return cells.flatMap(([x, y, z]) => {
      if (d?.mode === 'remove') {
        const old = tactileAt(st.station.modules, x, y, z, variant, axis)
        return old ? [old] : []
      }
      if (tactileAt(st.station.modules, x, y, z, undefined, axis)) return []
      const m = createModule(type, x, y, z, `tactile-preview-${x}-${y}`, rot, undefined, 'up', 'lane', [], undefined, { tactileColour: st.tactileColour, moduleAlign })
      if (!m) return []
      return [axis ? { ...m, ...orientedModuleAnchor(x, y, axis) } : m]
    })
  }

  private draw(cells: Array<[number, number, number]>): void {
    if (this.ctx.drag.current?.tactile) this.ctx.drag.current.tileCells = cells
    const scene = this.ctx.scene()
    if (!scene) return
    const mods = this.candidates(cells)
    const removing = this.ctx.drag.current?.mode === 'remove'
    const check = checkModulePlacements(useStore.getState().station, mods.map((module) => ({ id: module.id, module })))
    scene.setGhost([], removing ? 'remove' : 'add')
    scene.setModulePreview(mods, removing || check.refused.size > 0)
    scene.setCollisionHighlight(removing ? null : check.colliderIds)
    scene.setCursor(null)
  }

  onUp(info: PointerInfo): void {
    const d = this.ctx.drag.current
    if (!d?.tactile) return
    this.cancelPreview()
    const target = info.hit?.cell ?? d.anchor
    const dragging = (d.mode === 'remove' || performance.now() - d.downTime >= LONG_PRESS_MS) && isMoved(d, info)
    const count = dragging ? dragCellCount(d.anchor, [target[0], target[1], d.z], true) : 1
    if (d.mode === 'add' && this.multiPlace.check(count)) {
      const refused = this.cells(info)
      this.ctx.drag.current = null
      this.multiPlace.refuse(this.ctx.scene(), refused, dragging ? [target[0], target[1], d.z] : d.anchor)
      return
    }
    this.multiPlace.setNotice(false)
    const mods = this.candidates(this.cells(info))
    this.ctx.drag.current = null
    const scene = this.ctx.scene()
    scene?.setModulePreview(null)
    scene?.setCollisionHighlight(null)
    scene?.setCursor(null)
    const st = useStore.getState()
    let next = st.station
    let why = ''
    let removed = 0
    for (const mod of mods) {
      if (d.mode === 'remove') {
        next = removeModule(next, mod.id)
        removed++
        continue
      }
      const check = checkModulePlacements(next, [{ id: mod.id, module: mod }])
      if (check.refused.size) {
        why ||= equipmentRefusalNotice(equipmentReason(next.cells, next.modules, mod), placementColliders(next.modules, mod, next.cells))
        continue
      }
      next = addEquipment(next, { ...mod, id: nextModuleId(next.modules, 'tactile') })
    }
    if (next !== st.station) { st.commit(next); if (d.mode === 'remove') st.select(null) }
    if (why) st.setNotice(why)
    else if (next === st.station) st.setNotice(d.mode === 'remove' && removed === 0 ? msg('no_tactile_paving_to_remove_here') : msg('cannot_place_tactile_paving_here_choose_another_location'))
  }
}
