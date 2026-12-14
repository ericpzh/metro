import { floorBand, floorHeightAt, type FloorDef } from '../sim/floors.ts'
import { GROUND_Z, isPaintedGround } from '../sim/ground.ts'
import { packKey, shapeOf, type Cell } from '../sim/types.ts'

const courseNeighbours: ReadonlyArray<readonly [number, number]> = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]

function hasPlainUpperCourse(solid: ReadonlyMap<number, Cell>, x: number, y: number, z: number): boolean {
  for (const [dx, dy] of courseNeighbours) {
    const cell = solid.get(packKey(x + dx, y + dy, z))
    if (cell && !shapeOf(cell) &&
        !cell.tags?.some(t => t === 'wall' || t === 'suspended-ceiling' || t === 'opening-ceiling')) return true
  }
  return false
}

/** Explicit plates and untagged, single-course slabs over usable room space.
 * Classification is view-only: never retag the document or change walkability.
 */
export function ceilingCells(
  cells: readonly Cell[],
  base: number,
  height: number,
  floors?: readonly FloorDef[],
  groundKeys?: ReadonlySet<number>,
): Set<number> {
  const solid = new Map(cells.filter(c => c.fill === 'solid').map(c => [packKey(c.x, c.y, c.z), c]))
  const result = new Set<number>()
  for (const c of cells) {
    if (c.fill !== 'solid') continue
    const key = packKey(c.x, c.y, c.z)
    // Virtual / painted street ground at z = 0 is never a suspended ceiling of an
    // underground storey (even when 1F is raised above 0 m so floorBand(0) < 0).
    if (groundKeys?.has(key) || isPaintedGround(c)) continue
    const floorZ = floorBand(c.z, floors, base, height)
    const bandH = floorHeightAt(floorZ, floors, base, height)
    const minClear = Math.min(3, Math.max(1, bandH - 1))
    // A slab near the editing floor is never an overhead ceiling for that floor,
    // even if an older save or a construction operation gave it a ceiling tag.
    // From below, the ordinary upper-storey slice still hides it.
    // Raised platform floors (Tanwei's z=11 platforms in the 10 m storey)
    // must get the same protection as a slab exactly on the editing plane.
    if (c.z - floorZ < minClear) continue
    if (c.tags?.includes('suspended-ceiling')) {
      result.add(key)
      continue
    }
    // Ramp carving tags the slab over its opening, including the upper floor's
    // own course. That slab is a ceiling from below, but must remain visible
    // when editing its own floor. The ordinary upper-storey slice handles it.
    if (c.tags?.includes('opening-ceiling')) {
      result.add(key)
      continue
    }
    // Never infer untagged street-level ground (z = 0) as an underground ceiling.
    if (c.z === GROUND_Z) continue
    // The course directly below an upper floor remains that floor's lining
    // across stair/opening cells where the block above was removed.
    if (c.z + 1 === floorZ + bandH && hasPlainUpperCourse(solid, c.x, c.y, c.z + 1)) continue
    // An untagged lining beneath an upper floor is still structural blockwork.
    // Promoting it to the ceiling pass exposes upper-floor edges in the active
    // storey after stair edits. Only explicit plates may override stacking.
    const above = solid.get(packKey(c.x, c.y, c.z + 1))
    // Keep editing-grid floors, wall tops and shaped blocks.
    if (shapeOf(c) || c.tags?.includes('wall') || solid.has(packKey(c.x, c.y, c.z - 1)) ||
        above) continue
    const floor = solid.get(packKey(c.x, c.y, floorZ))
    if (!floor || shapeOf(floor) || floor.tags?.some(t => t === 'suspended-ceiling' || t === 'opening-ceiling')) continue
    let clear = true
    for (let z = floorZ + 1; z < c.z; z++) {
      if (solid.has(packKey(c.x, c.y, z))) { clear = false; break }
    }
    if (clear && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) =>
      solid.has(packKey(c.x + dx, c.y + dy, c.z)))) result.add(key)
  }
  return result
}

