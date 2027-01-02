import { msg } from '../../sim/i18n.ts'
import { axisAddress, axisTile, moduleAxisDegrees, orientedModuleAnchor } from '../../sim/blockAxis.ts'
import {
  parkingArrangementFromPaletteId,
  parkingArrangementSpec,
  parkingLotFromDrag,
  parkingLotLinesEnabled,
  parkingModuleWorldBounds,
  parkedVehiclesOnParkingLots,
  planParkingLotVehicles,
} from '../../sim/parkingLot.ts'
import { equipmentRefusalNotice } from '../../sim/placement.ts'
import { trackOriginForCentre } from '../../sim/track.ts'
import type { Module } from '../../sim/types.ts'
import { checkModulePlacements } from '../../build/validation.ts'
import { useStore } from '../store.ts'
import { rectCells } from './geometry/cells.ts'
import { isMoved } from './geometry/pointer.ts'
import { ToolController } from './ToolController.ts'
import type { PointerInfo } from './ToolContext.ts'

let seedCounter = (Date.now() & 0x7fffffff) || 1
function nextParkingSeed(): number {
  seedCounter = ((Math.imul(seedCounter, 1664525) + 1013904223) >>> 0) || 1
  return seedCounter
}

let hoverSeed = 0x3b71c5a3

function defaultLotAt(
  cell: readonly [number, number, number],
  id: string,
): Extract<Module, { type: 'parking-lot' }> {
  const st = useStore.getState()
  const arr = parkingArrangementFromPaletteId(st.moduleType)
  const spec = parkingArrangementSpec(arr)
  const rot = st.moduleRot
  const axis = st.buildAxis
  const lines = st.parkingLines && spec.supportsLines
  const [u, v] = axis ? axisAddress(axis, [cell[0], cell[1], cell[2]], true) : [cell[0], cell[1]]
  const [ou, ov] = trackOriginForCentre(rot, u, v, spec.defaultW, spec.defaultD)
  const [wx, wy] = axis ? axisAddress(axis, [ou, ov, cell[2]]) : [ou, ov]
  const loc = axis ? orientedModuleAnchor(wx, wy, axis) : { x: wx, y: wy }
  return {
    id,
    type: 'parking-lot',
    ...loc,
    z: cell[2],
    w: spec.defaultW,
    d: spec.defaultD,
    rot,
    cfg: { arrangement: arr, ...(lines ? {} : { lines: false }) },
  }
}

function parkingLotsInRect(
  modules: readonly Module[],
  anchor: readonly [number, number, number],
  target: readonly [number, number, number],
  axis = 0,
): Array<Extract<Module, { type: 'parking-lot' }>> {
  const z = anchor[2]
  const a = axis ? axisAddress(axis, [...anchor], true) : anchor
  const b = axis ? axisAddress(axis, [...target], true) : target
  const minX = Math.min(a[0], b[0])
  const maxX = Math.max(a[0], b[0]) + 1
  const minY = Math.min(a[1], b[1])
  const maxY = Math.max(a[1], b[1]) + 1
  const out: Array<Extract<Module, { type: 'parking-lot' }>> = []
  for (const mod of modules) {
    if (mod.type !== 'parking-lot' || mod.z !== z || moduleAxisDegrees(mod) !== axis) continue
    if (!axis) {
      const box = parkingModuleWorldBounds(mod)
      if (box.x0 < maxX && box.x1 > minX && box.y0 < maxY && box.y1 > minY) out.push(mod)
    } else {
      const [mx, my] = axisAddress(axis, [mod.x, mod.y, z], true)
      if (mx >= minX && mx < maxX && my >= minY && my < maxY) out.push(mod)
    }
  }
  return out
}

/**
 * Street decor parking lot tool (`parking-lot-*`):
 * - Click places one arrangement bay (`3×5` perpendicular, `6×3` parallel, `5×5` 45° angled,
 *   `3×2` bike/moped, or `1×1` plain asphalt) plus optional random parked vehicle(s).
 * - Left-drag stretches any `W × D` rectangle with realistic rows, driving aisles, optional
 *   thermoplastic stall lines (`Tab`), and randomly generated `parked-vehicle` modules (`Shift+Tab`),
 *   committing the lot and vehicles in one undo frame.
 * - Right-click / right-drag removes parking lots in one undo frame.
 */
export class ParkingLotTool extends ToolController {
  readonly tool = 'module' as const

  onDown(info: PointerInfo): void {
    const hit = info.hit
    if (!hit || !this.ctx.scene()) return
    info.preventDefault()
    const st = useStore.getState()
    const pickedId = this.pickModuleAt(info)
    const picked = pickedId ? st.station.modules.find((m) => m.id === pickedId) : undefined
    const eraseAxis = picked?.type === 'parking-lot' ? moduleAxisDegrees(picked) : st.buildAxis
    const axis = info.button === 2 ? eraseAxis : st.buildAxis
    const anchor: [number, number, number] = info.button === 2 && picked?.type === 'parking-lot'
      ? [picked.x, picked.y, picked.z]
      : (axis && hit.point ? axisTile(axis, hit.point[0], hit.point[1], hit.cell[2]) : hit.cell)
    const seed = info.button === 2 ? 0 : nextParkingSeed()
    hoverSeed = seed || hoverSeed
    this.ctx.drag.current = {
      active: true,
      parkingLot: true,
      eraseAxis,
      parkingSeed: seed,
      parkingTarget: anchor,
      button: info.button,
      mode: info.button === 2 ? 'remove' : 'add',
      anchor,
      z: anchor[2],
      shift: false,
      sx: info.clientX,
      sy: info.clientY,
      downTime: performance.now(),
    }
    if (info.pointerType === 'touch') {
      this.onUp(info)
      return
    }
    this.draw(anchor, anchor, seed, info.button === 2, false)
  }

  onMove(info: PointerInfo): void {
    const hit = info.hit
    if (!hit) return
    const drag = this.ctx.drag.current
    const st = useStore.getState()
    const scene = this.ctx.scene()
    if (!scene) return
    if (drag?.parkingLot) {
      const axis = drag.mode === 'add' ? st.buildAxis : drag.eraseAxis ?? 0
      const moved = isMoved(drag, info)
      const target: [number, number, number] = moved
        ? (axis && hit.point ? axisTile(axis, hit.point[0], hit.point[1], drag.z) : [hit.cell[0], hit.cell[1], drag.z])
        : drag.anchor
      drag.parkingTarget = target
      const dragged = moved && (target[0] !== drag.anchor[0] || target[1] !== drag.anchor[1])
      const la = axis ? axisAddress(axis, drag.anchor, true) : drag.anchor
      const lb = axis ? axisAddress(axis, target, true) : target
      const spanX = Math.abs(lb[0] - la[0]) + 1
      const spanY = Math.abs(lb[1] - la[1]) + 1
      const count = spanX * spanY
      const seed = drag.parkingSeed ?? 1
      const removing = drag.mode === 'remove'
      const over = !removing && this.multiPlace.check(count)
      const key = [...drag.anchor, ...target, drag.z, st.moduleType, st.moduleRot, st.parkingLines, st.parkingVehicleDensity, seed, drag.mode, axis, st.stationEpoch].join(':')
      if (over) {
        scene.setCursor(target, false)
        this.multiPlace.deferRefusal(scene, key, () => {
          if (this.ctx.drag.current !== drag) return
          const refused = rectCells(la, lb, drag.z, false).map((c) => (axis ? axisAddress(axis, c) : c))
          this.multiPlace.refuse(this.ctx.scene(), refused, target)
        })
      } else if (dragged && count > 1) {
        this.multiPlace.setNotice(false)
        scene.setCursor(target, true)
        this.multiPlace.deferPreview(scene, key, () => {
          if (this.ctx.drag.current !== drag) return
          this.draw(drag.anchor, target, seed, removing, true)
        })
      } else {
        this.multiPlace.setNotice(false)
        this.cancelPreview()
        this.draw(drag.anchor, target, seed, removing, dragged)
      }
      if (dragged) {
        this.ctx.showMeasure(info.clientX, info.clientY, `${spanX} × ${spanY} m`)
      } else {
        const spec = parkingArrangementSpec(parkingArrangementFromPaletteId(st.moduleType))
        this.ctx.showMeasure(info.clientX, info.clientY, `${spec.defaultW} × ${spec.defaultD} m`)
      }
      return
    }
    const cell: [number, number, number] = st.buildAxis && hit.point ? axisTile(st.buildAxis, hit.point[0], hit.point[1], hit.cell[2]) : hit.cell
    this.ctx.hover.current = { cell, place: hit.place, solid: hit.solid }
    this.draw(cell, cell, hoverSeed, false, false)
  }

  override refreshHover(): void {
    const drag = this.ctx.drag.current
    if (drag?.parkingLot) {
      const target = drag.parkingTarget ?? drag.anchor
      const dragged = target[0] !== drag.anchor[0] || target[1] !== drag.anchor[1]
      this.draw(drag.anchor, target, drag.parkingSeed ?? 1, drag.mode === 'remove', dragged)
    } else if (this.ctx.hover.current) {
      this.draw(this.ctx.hover.current.cell, this.ctx.hover.current.cell, hoverSeed, false, false)
    }
  }

  private buildLotAndVehicles(
    anchor: readonly [number, number, number],
    target: readonly [number, number, number],
    seed: number,
    dragged: boolean,
    lotId: string,
    vehicleId: (i: number) => string,
  ): { lot: Extract<Module, { type: 'parking-lot' }>; vehicles: Array<Extract<Module, { type: 'parked-vehicle' }>> } {
    const st = useStore.getState()
    const arr = parkingArrangementFromPaletteId(st.moduleType)
    const lot = dragged
      ? parkingLotFromDrag(anchor, target, st.moduleRot, arr, st.parkingLines, lotId, st.buildAxis)
      : defaultLotAt(anchor, lotId)
    const vehicles = planParkingLotVehicles(lot, st.parkingVehicleDensity, seed, vehicleId)
    return { lot, vehicles }
  }

  private draw(
    anchor: readonly [number, number, number],
    target: readonly [number, number, number],
    seed: number,
    removing: boolean,
    dragged: boolean,
  ): void {
    const scene = this.ctx.scene()
    if (!scene) return
    const st = useStore.getState()
    scene.setGhost([], 'add')
    scene.setCursor(null)
    if (removing) {
      const victims = parkingLotsInRect(st.station.modules, anchor, target, this.ctx.drag.current?.eraseAxis)
      const vehicles = parkedVehiclesOnParkingLots(st.station.modules, victims)
      scene.setModulePreview(victims.length ? [...victims, ...vehicles] : null, true)
      scene.setCollisionHighlight(null)
      return
    }
    const { lot, vehicles } = this.buildLotAndVehicles(
      anchor,
      target,
      seed,
      dragged,
      'parking-lot-preview',
      (i) => `parking-vehicle-preview-${i}`,
    )
    const lotCheck = checkModulePlacements(st.station, [{ id: lot.id, module: lot, layer: true }])
    if (lotCheck.refused.size > 0) {
      scene.setModulePreview([lot, ...vehicles], true)
      scene.setCollisionHighlight(lotCheck.colliderIds.length ? lotCheck.colliderIds : null)
      return
    }
    const withLot = { ...st.station, modules: [...st.station.modules, lot] }
    const vehCheck = vehicles.length
      ? checkModulePlacements(withLot, vehicles.map((module) => ({ id: module.id, module, layer: true })))
      : null
    const acceptedVehicles = vehCheck ? vehicles.filter((v) => !vehCheck.refused.has(v.id)) : vehicles
    scene.setModulePreview([lot, ...acceptedVehicles], false)
    scene.setCollisionHighlight(null)
  }

  onUp(info: PointerInfo): void {
    const drag = this.ctx.drag.current
    if (!drag?.parkingLot) return
    this.cancelPreview()
    const st = useStore.getState()
    const axis = drag.mode === 'add' ? st.buildAxis : drag.eraseAxis ?? 0
    const moved = isMoved(drag, info)
    const target: [number, number, number] = moved && info.hit
      ? (axis && info.hit.point ? axisTile(axis, info.hit.point[0], info.hit.point[1], drag.z) : [info.hit.cell[0], info.hit.cell[1], drag.z])
      : drag.parkingTarget ?? drag.anchor
    const a = axis ? axisAddress(axis, drag.anchor, true) : drag.anchor
    const b = axis ? axisAddress(axis, target, true) : target
    const spanX = Math.abs(b[0] - a[0]) + 1
    const spanY = Math.abs(b[1] - a[1]) + 1
    const count = spanX * spanY
    if (drag.mode === 'add' && this.multiPlace.check(count)) {
      this.multiPlace.refuse(this.ctx.scene(), rectCells(a, b, drag.z, false).map((p) => (axis ? axisAddress(axis, p) : p)), target)
      this.ctx.drag.current = null
      this.ctx.clearMeasure()
      return
    }
    this.multiPlace.setNotice(false)
    const seed = drag.parkingSeed ?? 1
    this.ctx.drag.current = null
    this.ctx.clearMeasure()
    const scene = this.ctx.scene()
    scene?.setModulePreview(null)
    scene?.setCollisionHighlight(null)
    scene?.setCursor(null)

    if (drag.mode === 'remove') {
      const victims = parkingLotsInRect(st.station.modules, drag.anchor, target, axis)
      if (victims.length === 0) {
        st.setNotice(msg('no_parking_lot_to_remove'))
        return
      }
      const vehicles = parkedVehiclesOnParkingLots(st.station.modules, victims)
      const victimIds = new Set([...victims.map((m) => m.id), ...vehicles.map((m) => m.id)])
      st.commit({ ...st.station, modules: st.station.modules.filter((m) => !victimIds.has(m.id)) })
      return
    }

    const taken = new Set(st.station.modules.map((m) => m.id))
    let lotSuffix = st.station.modules.length + 1
    while (taken.has(`parking-lot-${lotSuffix}`)) lotSuffix++
    const lotId = `parking-lot-${lotSuffix}`
    taken.add(lotId)

    let vehSuffix = st.station.modules.length + 1
    const nextVehId = () => {
      while (taken.has(`parked-vehicle-${vehSuffix}`)) vehSuffix++
      const id = `parked-vehicle-${vehSuffix++}`
      taken.add(id)
      return id
    }

    const dragged = moved && (target[0] !== drag.anchor[0] || target[1] !== drag.anchor[1])
    const { lot, vehicles } = this.buildLotAndVehicles(drag.anchor, target, seed, dragged, lotId, nextVehId)
    const lotCheck = checkModulePlacements(st.station, [{ id: lot.id, module: lot, layer: true }])
    if (lotCheck.refused.size > 0) {
      const reason = lotCheck.refused.values().next().value as Parameters<typeof equipmentRefusalNotice>[0] | undefined
      if (reason) {
        st.setNotice(equipmentRefusalNotice(reason, st.station.modules.filter((m) => lotCheck.colliderIds.includes(m.id))))
      } else {
        st.setNotice(msg('cannot_place_parking_lot_here'))
      }
      return
    }

    const withLot = { ...st.station, modules: [...st.station.modules, lot] }
    const vehCheck = vehicles.length
      ? checkModulePlacements(withLot, vehicles.map((module) => ({ id: module.id, module, layer: true })))
      : null
    const acceptedVehicles = vehCheck ? vehicles.filter((v) => !vehCheck.refused.has(v.id)) : vehicles
    st.commit({ ...st.station, modules: [...st.station.modules, lot, ...acceptedVehicles] })
    hoverSeed = nextParkingSeed()
  }
}

export { parkingLotLinesEnabled }
