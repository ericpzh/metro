import { exitFloorAt } from '../../sim/exits.ts'
import { createModule, type ModuleBuildSettings } from '../../build/model.ts'
import { hangerCells } from '../../sim/hangers.ts'
import { isCompactAcUnit } from '../../sim/acUnits.ts'
import { ceilingMountStandCell, wallDecorAnchorZ, hungCeilingAim, isCeilingHung, isWallMounted, wallMountFollowsCourse, wallMountStandCell } from '../../sim/placement.ts'
import type { Module, StationData } from '../../sim/types.ts'
import { isDualSurfaceType, isWallMountedType } from '../store/catalog.ts'
import type { HoverTile } from './ToolContext.ts'

/** The same surface anchor for a fresh palette piece and a carried module.
 * This only resolves aim; equipmentReason owns the support/refusal verdict. */
export function moduleAim(
  station: Pick<StationData, 'cells' | 'modules' | 'levelBase' | 'storeyHeight'>,
  piece: Module | string,
  hit: Pick<HoverTile, 'cell' | 'place' | 'solid' | 'point'>,
  settings?: ModuleBuildSettings,
): [number, number, number] {
  const type = typeof piece === 'string' ? piece : piece.type
  const mount = typeof piece === 'string' ? { type } : piece
  const side = hit.cell[0] !== hit.place[0] || hit.cell[1] !== hit.place[1]
  const dualAc = (typeof piece === 'string' && isDualSurfaceType(type)) ||
    (typeof piece !== 'string' && piece.type === 'ac-unit' && isCompactAcUnit(piece.cfg))
  if (dualAc && side && hit.solid) {
    return [hit.place[0], hit.place[1], hit.cell[2] - 1]
  }
  const wall = dualAc ? false : (typeof piece === 'string' ? isWallMountedType(type) : isWallMounted(piece))
  if (wall) {
    const draft = typeof piece === 'string' ? createModule(piece, 0, 0, 0, 'aim', 0, undefined, 'up', 'lane', [], undefined, settings) : piece
    if (side && draft?.type === 'light' && isWallMounted(draft))
      return [hit.place[0], hit.place[1], wallDecorAnchorZ(draft, hit.cell[2])]
    if (side && hit.point?.[2] !== undefined && draft && isWallMounted(draft) && ['sign', 'billboard', 'calligraphy', 'linemap', 'glass', 'mirror', 'monitor', 'tunnel-fixture'].includes(draft.type)) {
      return [hit.place[0], hit.place[1], wallDecorAnchorZ(draft, hit.cell[2])]
    }
    const doorway = typeof piece === 'string' ? type.startsWith('exit-doorway-') : piece.type === 'exit' && piece.cfg.style === 'doorway'
    return wallMountStandCell(station.cells, hit.cell, hit.place, doorway,
      station.levelBase, wallMountFollowsCourse(mount), station.storeyHeight, station.modules)
  }
  if (isCeilingHung(mount)) {
    const stand = ceilingMountStandCell(hit.cell, hit.place, station.levelBase, station.cells, station.storeyHeight, station.modules)
    // A beam uses the actual floor anchor, which may sit between storey grid
    // lines. Resolve it before the general slab/empty-column ceiling aim;
    // equipmentReason still checks rod alignment and support at this anchor.
    const hangerProp = ['tv', 'tv-double', 'clock', 'clock-digital', 'clock-countdown', 'cctv', 'cctv-ptz', 'cctv-dome', 'sign', 'sign-ceiling', 'light', 'light-circular', 'light-rectangular', 'vent', 'monitor', 'monitor-ceiling'].includes(type)
    if (hangerProp && station.modules.some(m => m.type === 'hanger' && m.z === stand[2]
      && hangerCells(m).some(([x, y]) => x === stand[0] && y === stand[1]))) return stand
    return type.startsWith('hanger')
      ? stand
      : hungCeilingAim(hit.cell, hit.place, station.levelBase, station.cells, station.modules, station.storeyHeight)
  }
  return hit.solid || exitFloorAt(station.modules, ...hit.cell) ? hit.cell : hit.place
}
