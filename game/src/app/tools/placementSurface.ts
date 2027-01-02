import { exitFloorAt } from '../../sim/exits.ts'
import { curtainStackCell, curtainStackHostTopZ, flatRoofFloorZ, isCeilingHung, isCurtainStackHost, isFloorCurtain, isOutdoorSurface, isWallMounted } from '../../sim/placement.ts'
import type { Module, StationData } from '../../sim/types.ts'
import type { PickResult } from '../../render/scene.ts'
import { canPlaceWithoutFloorHit } from './placementInput.ts'

/** Preserve the visible surface's column instead of the terrain behind it.
 * A hanger's attachment anchor is its base, not the air cell inside its beam,
 * a street finish is a tile 0.1 m thick whose drawn top face steps one cell
 * above its own anchor, a flat thin roof supports floor-standing pieces on
 * top of its slab like ground, and a floor-standing 玻璃幕墙 stacks the next
 * curtain directly on top of its head rail so players can build full facade grids.
 * Support, rod alignment and collision remain the equipment validator's job. */
export function placementSurface(
  station: Pick<StationData, 'modules'>,
  piece: Module | string,
  hit: PickResult | null,
): PickResult | null {
  if (!hit) return null
  if (!hit.moduleId) {
    if (!hit.solid && hit.groundPlane) {
      const airMount = typeof piece === 'string'
        ? canPlaceWithoutFloorHit(piece)
        : isWallMounted(piece) || isCeilingHung(piece)
      if (!airMount && !exitFloorAt(station.modules, hit.cell[0], hit.cell[1], hit.cell[2])) {
        return hit.groundPlane
      }
    }
    return hit
  }
  const host = station.modules.find(m => m.id === hit.moduleId)
  if (!host) return hit
  // Only the top face steps a cell above the tile; a side hit keeps the usual
  // neighbour placement so pushing a finish against a wall still works.
  if ((isOutdoorSurface(host) || host.type === 'parking-lot') && hit.normal?.[2] === 1) {
    const cell: [number, number, number] = [hit.cell[0], hit.cell[1], host.z]
    return { ...hit, cell, place: cell }
  }
  if (host.type === 'roof' && !host.cfg.variant && (hit.normal?.[2] ?? 0) > 0.5) {
    const floorZ = flatRoofFloorZ(host)
    const cx = Math.floor(hit.point[0]), cy = Math.floor(hit.point[1])
    const cell: [number, number, number] = [cx, cy, floorZ]
    return { ...hit, cell, place: [cx, cy, floorZ + 1], solid: true }
  }
  const wantsCurtain = piece === 'curtain-wall' || (typeof piece !== 'string' && isFloorCurtain(piece))
  if (wantsCurtain && isCurtainStackHost(host) && (typeof piece === 'string' || piece.id !== host.id)) {
    const [cx, cy] = curtainStackCell(host, hit.point)
    const stackZ = curtainStackHostTopZ(host)
    const cell: [number, number, number] = [cx, cy, stackZ]
    return { ...hit, cell, place: cell, solid: true }
  }
  const type = typeof piece === 'string' ? piece : piece.type
  if (host.type !== 'hanger' || !isCeilingHung(typeof piece === 'string' ? { type } : piece)
    || !['tv', 'tv-double', 'clock', 'clock-digital', 'clock-countdown', 'cctv', 'cctv-ptz', 'cctv-dome', 'sign', 'sign-ceiling', 'light', 'light-circular', 'light-rectangular', 'vent', 'monitor', 'monitor-ceiling'].includes(type)) return hit
  const cell: [number, number, number] = [Math.floor(hit.point[0]), Math.floor(hit.point[1]), host.z]
  return { ...hit, cell, place: [cell[0], cell[1], cell[2] + 1] }
}
