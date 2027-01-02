import { axisAddress, axisDegrees, axisTile } from '../../sim/blockAxis.ts'
import { GROUND_Z, groundHoleReader } from '../../sim/ground.ts'
import { clipBrushTilesToFloors } from '../../sim/zoneTiles.ts'
import { msg } from '../../sim/i18n.ts'
// The 分区 tool paints floor labels; ticket and information counters remain
// buildable room modules. Moved verbatim from app/Viewport.tsx (GAME-SPEC §10).
//
// A fare zone is painted on **floor** and nowhere else (§4.5). The brush asks the
// viewport's floor key set (`ToolContext.floors`, built by `zoneFloorKeys`), which
// is the same rule the 分区 map draws with, so what the pointer accepts is exactly
// what the overlay can tint.

import {
  cellKey,
  eraseOrientedZoneTiles,
  facilityAt,
  facilityPlan,
  facilityRect,
  facilityStandZ,
  boothBenchSpots,
  FACILITY_MIN,
  paintOrientedZoneTiles,
  placeFacility,
  removeFacility,
  zoneMapFloorsAt,
  type FacilityKind,
} from '../../build/model.ts'
import { isTrackCell } from '../../sim/placement.ts'
import { ZONE_PAINT_LIST } from '../../sim/zones.ts'
import type { Module } from '../../sim/types.ts'
import { FACILITY_OPTIONS, isEraseBrush, isFacilityBrush, moduleLabel, useStore, type ZoneBrush } from '../store.ts'
import { rectCells } from './geometry/cells.ts'
import { isMoved, LONG_PRESS_MS } from './geometry/pointer.ts'
import { ToolController } from './ToolController.ts'
import type { PointerInfo, ZoneDragState } from './ToolContext.ts'

/** Highlight colour for a facility-room drag. */
function facilityColour(kind: FacilityKind): number {
  return FACILITY_OPTIONS.find((f) => f.id === kind)?.colour ?? 0x7fe4ff
}

/**
 * The eraser's preview colour: the same warning red the 材质 brush erases in
 * (`app/tools/PaintTool.ts`), because it is the same gesture meaning the same
 * thing — this rectangle is having something taken off it.
 */
const ERASE_PREVIEW = 0xff7a7a

/** Preview colour of either brush the zone tool carries: a fare zone or a room. */
function brushColour(brush: ZoneBrush): number {
  if (isEraseBrush(brush)) return ERASE_PREVIEW
  if (isFacilityBrush(brush)) return facilityColour(brush)
  return ZONE_PAINT_LIST.find((z) => z.id === brush)?.colour ?? 0x7fe4ff
}

/** Resolve the pointer hit into the player's current build orientation (`axis`). */
function orientedZoneTile(
  hit: NonNullable<PointerInfo['hit']>,
  axis: number,
  overrideZ?: number,
): [number, number, number] {
  const z = overrideZ ?? hit.cell[2]
  const norm = axisDegrees(axis)
  if (hit.point) {
    return norm
      ? axisTile(norm, hit.point[0], hit.point[1], z)
      : [Math.floor(hit.point[0]), Math.floor(hit.point[1]), z]
  }
  return [hit.cell[0], hit.cell[1], z]
}

/** Rectangle of tiles in the given build orientation (`axis`). */
function orientedZoneRect(
  anchor: [number, number, number],
  target: [number, number, number],
  z: number,
  axis: number,
): Array<[number, number, number]> {
  const norm = axisDegrees(axis)
  if (!norm) return rectCells(anchor, target, z, false)
  const a = axisAddress(norm, anchor, true)
  const b = axisAddress(norm, target, true)
  return rectCells(a, b, z, false).map((c) => axisAddress(norm, c))
}

export class ZoneTool extends ToolController {
  readonly tool = 'zone' as const

  onDown(info: PointerInfo): void {
    const scene = this.ctx.scene()
    const hit = info.hit
    if (!scene || !hit) return
    const st = useStore.getState()
    // A counter remains removable as a module. Everywhere else, right-click is
    // the same floor-label eraser as arming 无分区; zoning should not demolish
    // the floor the label belongs to.
    if (info.button === 2) {
      const fac = hit.solid ? facilityAt(st.station, hit.cell[0], hit.cell[1], hit.cell[2]) : undefined
      if (fac?.type === 'booth') {
        st.commit(removeFacility(st.station, fac.id))
        st.select(null)
        st.setNotice(msg('removed_value', moduleLabel(fac.type, fac.type === 'booth' ? fac.cfg.kind : undefined)))
        return
      }
    }
    info.preventDefault()
    // Zone brushes paint floors; ticket and information brushes build counters.
    // Right-click temporarily arms the existing 无分区 brush, independent of
    // the selected paint or room-color brush.
    const brush: ZoneBrush = info.button === 2 ? 'none' : st.zoneBrush
    // §4.5: a zone belongs to a **floor** cell, so a fare-zone patch may not be
    // started on a wall coping, a ceiling or the earth over a tunnel — the tiles
    // that are solid and are not floor. Such a press paints nothing and says why,
    // rather than opening a drag that would write a label no overlay can draw.
    if (!isFacilityBrush(brush) && !this.ctx.floors().has(cellKey(hit.cell[0], hit.cell[1], hit.cell[2]))) {
      st.setNotice(isEraseBrush(brush) ? msg('zones_can_only_be_erased_on_floors') : msg('zones_can_only_be_painted_on_floors'))
      return
    }
    // §5.7: a room stands on the **block under the pointer**, not on the storey
    // the player is editing — a counter drawn on a raised slab belongs to that
    // slab, and one drawn on open ground still reads the work plane's own level.
    const z = isFacilityBrush(brush) ? facilityStandZ(st.station.cells, hit) : hit.cell[2]
    const axis = axisDegrees(st.buildAxis)
    const anchor: [number, number, number] = isFacilityBrush(brush)
      ? [hit.cell[0], hit.cell[1], z]
      : orientedZoneTile(hit, axis, z)
    this.ctx.zoneDrag.current = {
      active: true,
      button: info.button,
      brush,
      anchor,
      target: anchor,
      z,
      axis,
      sx: info.clientX,
      sy: info.clientY,
      downTime: performance.now(),
    }
    if (isFacilityBrush(brush)) {
      scene.setFaceGhost([anchor], 'top', brushColour(brush), true)
    } else {
      this.showOrientedZoneGhost(scene, st, [anchor], axis, brushColour(brush))
    }
    scene.setCursor(anchor, true)
  }

  onMove(info: PointerInfo): void {
    const scene = this.ctx.scene()
    const hit = info.hit
    if (!scene || !hit) return
    const st = useStore.getState()
    const zd = this.ctx.zoneDrag.current
    if (zd?.active) {
      const target: [number, number, number] = isFacilityBrush(zd.brush)
        ? [hit.cell[0], hit.cell[1], zd.z]
        : orientedZoneTile(hit, zd.axis, zd.z)
      zd.target = target
      const key = [...zd.anchor, ...target, zd.brush, zd.axis, st.facilityRot].join(':')
      if (isFacilityBrush(zd.brush)) {
        // Live highlight of the area about to become a room: the rectangle
        // between the pressed cell and the pointer, merged with any same-type
        // room the drag extends. A different-type clash flags red.
        this.multiPlace.deferPreview(scene, key, () => {
          if (this.ctx.zoneDrag.current === zd) this.showFacilityPreview(zd, target)
        })
        return
      }
      // Tint exactly the walkable floor covered by the rectangle in the current
      // build orientation (`zd.axis`), clipped so it never hangs over walls or void.
      this.multiPlace.deferPreview(scene, key, () => {
        if (this.ctx.zoneDrag.current !== zd) return
        const tiles = orientedZoneRect(zd.anchor, target, zd.z, zd.axis)
        scene.setGhost([], 'remove')
        this.showOrientedZoneGhost(scene, st, tiles, zd.axis, brushColour(zd.brush))
      })
      scene.setCursor(target, true)
      return
    }
    scene.setModulePreview(null)
    // A fare-zone brush hovers as a single tinted floor tile in the current build
    // orientation (`st.buildAxis`) — and only on floor: over a wall coping or a
    // ceiling there is nothing a zone could be painted on, so the ghost goes and
    // the cursor reads refused.
    scene.setGhost([], 'remove')
    const onFloor = hit.solid && this.ctx.floors().has(cellKey(hit.cell[0], hit.cell[1], hit.cell[2]))
    if (onFloor) {
      if (isFacilityBrush(st.zoneBrush)) {
        scene.setFaceGhost([hit.cell], 'top', brushColour(st.zoneBrush), true)
        scene.setCursor(hit.cell, true)
      } else {
        const axis = axisDegrees(st.buildAxis)
        const tile = orientedZoneTile(hit, axis)
        this.showOrientedZoneGhost(scene, st, [tile], axis, brushColour(st.zoneBrush))
        scene.setCursor(tile, true)
      }
    } else {
      scene.clearFaceGhost()
      scene.setCursor(hit.cell, false)
    }
  }

  private showOrientedZoneGhost(
    scene: NonNullable<ReturnType<ZoneTool['ctx']['scene']>>,
    st: ReturnType<typeof useStore.getState>,
    tiles: Array<[number, number, number]>,
    axis: number,
    colour: number,
  ): void {
    if (tiles.length === 0) {
      scene.clearFaceGhost()
      return
    }
    const z = tiles[0]![2]
    const floorKeys = this.ctx.floors()
    const hasOrientedFloor = st.station.cells.some((c) => c.z === z && c.plan !== undefined)
    if ((axis === 0 && !hasOrientedFloor) || typeof scene.setPolygonFaceGhost !== 'function') {
      const floor = tiles.filter(([x, y, tz]) => floorKeys.has(cellKey(x, y, tz)))
      if (floor.length === 0) scene.clearFaceGhost()
      else scene.setFaceGhost(floor, 'top', colour, true)
      return
    }
    const floors = zoneMapFloorsAt(
      st.station.cells,
      z,
      st.station.modules,
      st.station.levelBase,
      st.station.storeyHeight,
      st.station.floors,
    )
    const groundHole = z === GROUND_Z ? groundHoleReader(st.station.cells, st.station.modules) : null
    const virginGround = groundHole
      ? (gx: number, gy: number) => !groundHole(gx, gy) && floorKeys.has(cellKey(gx, gy, GROUND_Z))
      : undefined
    const polys = clipBrushTilesToFloors(floors, axis, tiles, st.station.modules, virginGround, GROUND_Z)
    if (polys.length === 0) scene.clearFaceGhost()
    else scene.setPolygonFaceGhost(polys, colour)
  }

  /** Rebuild the room ghost when R changes its front during a held drag. */
  refreshFacilityPreview(): void {
    const zd = this.ctx.zoneDrag.current
    if (zd?.active && isFacilityBrush(zd.brush)) {
      this.cancelPreview()
      this.showFacilityPreview(zd, zd.target)
    }
  }

  private showFacilityPreview(zd: ZoneDragState, target: [number, number, number]): void {
    const scene = this.ctx.scene()
    if (!scene) return
    const st = useStore.getState()
    const kind = zd.brush as FacilityKind
    const plan = facilityPlan(st.station, kind, facilityRect(zd.anchor, target, zd.z))
    const area = plan.rect
    const cells = rectCells([area.x0, area.y0, area.z], [area.x1, area.y1, area.z], zd.z, false)
    scene.clearFaceGhost()
    const front = st.facilityRot as 0 | 1 | 2 | 3
    const width = area.x1 - area.x0 + 1
    const height = area.y1 - area.y0 + 1
    const modules: Module[] = !plan.boothTooLarge && (zd.brush === 'ticket' || zd.brush === 'info')
      ? [
          { id: 'facility-preview', type: 'booth', x: area.x0, y: area.y0, z: area.z, w: width, h: height, cfg: { kind: zd.brush, stocked: true, front } },
          ...boothBenchSpots(area, front, zd.brush === 'info').map((spot, i): Module => ({ id: `facility-preview-bench-${i}`, type: 'bench', x: spot.x, y: spot.y, z: area.z, rot: spot.rot, cfg: { auto: true, seatOffset: spot.seatOffset } })),
        ]
      : []
    scene.setGhost([], 'remove')
    scene.setModulePreview(modules.length ? modules : null, plan.blockedBy !== null)
    if (!modules.length) scene.setFaceGhost(cells, 'top', plan.blockedBy || plan.boothTooLarge ? 0xff7a7a : facilityColour(kind), true)
    scene.setCursor(target, true)
  }

  onUp(info: PointerInfo): void {
    this.cancelPreview()
    const zd = this.ctx.zoneDrag.current
    this.ctx.zoneDrag.current = null
    if (zd?.active) {
      this.ctx.scene()?.clearFaceGhost()
      this.ctx.scene()?.setModulePreview(null)
      const st = useStore.getState()
      const hit = info.hit
      const target: [number, number, number] = hit
        ? isFacilityBrush(zd.brush)
          ? [hit.cell[0], hit.cell[1], zd.z]
          : orientedZoneTile(hit, zd.axis, zd.z)
        : zd.anchor
      // A deliberate press becomes a rectangle; a quick tap stays one cell.
      const wasRect = performance.now() - zd.downTime >= LONG_PRESS_MS && isMoved(zd, info)
      if (!isFacilityBrush(zd.brush)) {
        // A zone patch in the current build orientation (`zd.axis`): a quick tap is
        // one tile and a deliberate drag a rectangle — or, with **无分区** armed,
        // the very same rectangle erased.
        const erasing = isEraseBrush(zd.brush)
        const tiles = orientedZoneRect(zd.anchor, wasRect ? target : zd.anchor, zd.z, zd.axis)
        const next = erasing
          ? eraseOrientedZoneTiles(st.station, tiles, zd.axis)
          : paintOrientedZoneTiles(st.station, tiles, zd.axis, zd.brush)
        if (next === st.station) {
          if (erasing) st.setNotice(msg('these_cells_have_no_zone'))
          return
        }
        st.commit(next)
        return
      }
      const r = facilityRect(zd.anchor, wasRect ? target : zd.anchor, zd.z)
      // Overlapping another room type is refused; the same type is extended, so
      // the size and rail checks apply to the resulting room, not just the strip
      // the pointer covered.
      const plan = facilityPlan(st.station, zd.brush, r)
      if (plan.blockedBy) {
        st.setNotice(msg('different_room_types_cannot_overlap'))
        return
      }
      if (plan.boothTooLarge) {
        st.setNotice(msg('booth_maximum_size'))
        return
      }
      const area = plan.rect
      const aw = area.x1 - area.x0 + 1
      const ah = area.y1 - area.y0 + 1
      if (aw < FACILITY_MIN || ah < FACILITY_MIN) {
        st.setNotice(msg('room_minimum_is_value_value_current_size_is_value_value_draw_a_l', FACILITY_MIN, FACILITY_MIN, aw, ah))
        return
      }
      // A room may not straddle the rails: its floor must not be a track bed.
      for (let x = area.x0; x <= area.x1; x++) {
        for (let y = area.y0; y <= area.y1; y++) {
          if (isTrackCell(st.station.cells, st.station.modules, x, y, area.z)) {
            st.setNotice(msg('cannot_build_rooms_on_track'))
            return
          }
        }
      }
      const next = placeFacility(st.station, zd.brush, r, undefined, st.facilityRot)
      if (next === st.station) {
        st.setNotice(msg('lay_a_complete_floor_before_drawing_a_room_here'))
        return
      }
      st.commit(next)
      st.select({ kind: 'cell', key: cellKey(area.x0, area.y0, area.z), label: `(${area.x0}, ${area.y0}, ${area.z}) ${aw}×${ah}` })
      const built = zd.brush === 'ticket' ? msg('ticket_booth') : msg('information_desk')
      st.setNotice(plan.merge.length > 0 ? msg('room_expanded_to_the_new_bounds') : msg('built_value_with_counters_around_it_serving_from_outside', built))
    }
  }
}
