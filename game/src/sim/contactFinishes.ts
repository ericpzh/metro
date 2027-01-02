import { slopePatchesExposeFace, type RampSurfacePatch } from './rampSurface.ts'
import { solidCellsInBounds } from './solidCellIndex.ts'
import {
  cutInnerFaces,
  cutRectangles,
  halfCornerMask,
  packKey,
  planTriangleCorner,
  shapeOf,
  triangleSlopeFace,
  wallShapeBounds,
  type Cell,
  type CellShape,
  type Face,
} from './types.ts'

const neighbours: ReadonlyArray<[Face, number, number, number]> = [
  ['e', 1, 0, 0], ['w', -1, 0, 0], ['n', 0, 1, 0],
  ['s', 0, -1, 0], ['top', 0, 0, 1], ['bottom', 0, 0, -1],
]
const key = (x: number, y: number, z: number) => `${x},${y},${z}`
type Point = [number, number, number]

/** A convex piece contains this point in its own unit cell. */
export function shapeContains(shape: CellShape | null, [x, y, z]: Point): boolean {
  if (!shape) return true
  if (shape.kind === 'triangle') {
    if (shape.triangle === 'plan') {
      const [cx, cy] = planTriangleCorner(shape.side)
      return Math.abs(x - cx) + Math.abs(y - cy) <= 1
    }
    const height = shape.side === 'n' ? y : shape.side === 's' ? 1 - y : shape.side === 'e' ? x : 1 - x
    return shape.triangle === 'upper' ? z <= height : z >= 1 - height
  }
  if (shape.kind === 'cuts') {
    if (z < -1e-9 || z > 1 + 1e-9 || x < -1e-9 || x > 1 + 1e-9 || y < -1e-9 || y > 1 + 1e-9) return false
    // A cut fills whole quarters; a point on a quarter line belongs to either side.
    const side = y >= 0.5 ? (x >= 0.5 ? 'e' : 'n') : (x >= 0.5 ? 's' : 'w')
    return (shape.mask & halfCornerMask(side)) !== 0
  }
  const b = wallShapeBounds(shape)!
  return x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1
}

/** The corners of every quarter a compound cut presents on one cell boundary. */
function cutBoundaryFace(mask: number, face: Face): Point[] {
  const points: Point[] = []
  const push = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void => {
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) points.push([x, y, z])
  }
  for (const r of cutRectangles(mask)) {
    if (face === 'top' || face === 'bottom') {
      const z = face === 'top' ? 1 : 0
      push(r.x0, r.x1, r.y0, r.y1, z, z)
    } else if (face === 'n' && r.y1 === 1) push(r.x0, r.x1, 1, 1, 0, 1)
    else if (face === 's' && r.y0 === 0) push(r.x0, r.x1, 0, 0, 0, 1)
    else if (face === 'e' && r.x1 === 1) push(1, 1, r.y0, r.y1, 0, 1)
    else if (face === 'w' && r.x0 === 0) push(0, 0, r.y0, r.y1, 0, 1)
  }
  return points
}

/** Vertices of the piece's actual face on the cell boundary; inset/slope faces have none. */
export function boundaryFace(shape: CellShape | null, face: Face): Point[] {
  if (shape?.kind === 'triangle' && triangleSlopeFace(shape.triangle, shape.side) === face) return []
  if (shape?.kind === 'cuts') return cutBoundaryFace(shape.mask, face)
  const b = wallShapeBounds(shape) ?? { x0: 0, x1: 1, y0: 0, y1: 1 }
  if ((face === 'e' && b.x1 < 1) || (face === 'w' && b.x0 > 0) ||
      (face === 'n' && b.y1 < 1) || (face === 's' && b.y0 > 0)) return []
  const xs = face === 'e' ? [1] : face === 'w' ? [0] : [b.x0, b.x1]
  const ys = face === 'n' ? [1] : face === 's' ? [0] : [b.y0, b.y1]
  const zs = face === 'top' ? [1] : face === 'bottom' ? [0] : [0, 1]
  const points: Point[] = []
  for (const x of xs) for (const y of ys) for (const z of zs) {
    const point: Point = [x, y, z]
    if (shapeContains(shape, point)) points.push(point)
  }
  // A wedge's zero-area edge is not a paintable face.
  return points.length >= 3 ? points : []
}

/**
 * Whether a slope-cut neighbour lowers the shared vertical boundary edge of
 * `shape` below full height (`< 1 - 1e-8`), leaving part of `face` visible.
 */
export function slopeCutExposesBoundary(
  shape: CellShape | null,
  face: Face,
  patches: readonly RampSurfacePatch[] | undefined,
): boolean {
  if (face === 'top' || face === 'bottom' || !patches || patches.length === 0) return false
  if (!shape) return slopePatchesExposeFace(patches, face, 0, 1)
  const points = boundaryFace(shape, face)
  if (points.length === 0) return false
  const alongX = face === 'n' || face === 's'
  let minT = Infinity
  let maxT = -Infinity
  for (const p of points) {
    const t = alongX ? p[0] : p[1]
    if (t < minT) minT = t
    if (t > maxT) maxT = t
  }
  return slopePatchesExposeFace(patches, face, minT, maxT)
}

/** Whether the adjacent convex block covers the whole boundary face. */
export function contactFaceCovered(
  shape: CellShape | null,
  neighbour: CellShape | null,
  face: Face,
  neighbourSlopePatches?: readonly RampSurfacePatch[],
): boolean {
  // A compound cut may paint an inner half-cell face in the same slot as its
  // boundary face. That inner surface is never covered by the neighbour, so the
  // slot's finish must survive even when the boundary part is fully hidden.
  if (shape?.kind === 'cuts' && cutInnerFaces(shape.mask).includes(face)) return false
  if (neighbourSlopePatches && slopeCutExposesBoundary(shape, face, neighbourSlopePatches)) return false
  const direction = neighbours.find(([name]) => name === face)!
  const [, dx, dy, dz] = direction
  const points = boundaryFace(shape, face)
  return points.length > 0 && points.every(([x, y, z]) => shapeContains(neighbour, [x - dx, y - dy, z - dz]))
}

type SlopePatchMap = ReadonlyMap<number, { axis: 'x' | 'y'; lo: number; hi: number; base?: number; patches?: readonly RampSurfacePatch[] }>

function patchesOfCut(cut: { axis: 'x' | 'y'; lo: number; hi: number; base?: number; patches?: readonly RampSurfacePatch[] } | undefined): readonly RampSurfacePatch[] | undefined {
  if (!cut) return undefined
  if (cut.patches) return cut.patches
  return [{ axis: cut.axis, lo: cut.lo, hi: cut.hi, ...(cut.base !== undefined ? { base: cut.base } : {}), x0: 0, x1: 1, y0: 0, y1: 1 }]
}

const cleanedCells = new WeakSet<readonly Cell[]>()
const cleanedSlopes = new WeakMap<readonly Cell[], SlopePatchMap | undefined>()
const MAX_INCREMENTAL_CONTACT_CHANGES = 512

const packable = (n: number): boolean => Number.isInteger(n) && n >= -4094 && n <= 4093

/** Collect added or modified cells relative to a clean previous snapshot, or
 * null when the edit is too large/scattered for a bounded local pass. */
function collectChangedCells(previous: readonly Cell[], next: readonly Cell[]): Cell[] | null {
  if (Math.abs(previous.length - next.length) > MAX_INCREMENTAL_CONTACT_CHANGES) return null
  const common = Math.min(previous.length, next.length)
  let prefix = 0, suffix = 0
  while (prefix < common && previous[prefix] === next[prefix]) prefix++
  while (suffix < common - prefix && previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix++
  const pEnd = previous.length - suffix
  const nEnd = next.length - suffix
  if (pEnd - prefix + (nEnd - prefix) <= MAX_INCREMENTAL_CONTACT_CHANGES) {
    return next.slice(prefix, nEnd)
  }
  const added: Cell[] = []
  let i = prefix, j = prefix, ops = 0
  while (i < pEnd && j < nEnd) {
    const a = previous[i], b = next[j]
    if (a === b) { i++; j++; continue }
    if (++ops > MAX_INCREMENTAL_CONTACT_CHANGES) return null
    if (a.x === b.x && a.y === b.y && a.z === b.z) {
      added.push(b); i++; j++
    } else if (i + 1 < pEnd && previous[i + 1] === b) {
      i++
    } else if (j + 1 < nEnd && a === next[j + 1]) {
      added.push(b); j++
    } else {
      return null
    }
  }
  if (pEnd - i + (nEnd - j) + ops > MAX_INCREMENTAL_CONTACT_CHANGES) return null
  for (; j < nEnd; j++) added.push(next[j])
  return added
}

/** Clear wholly covered solid faces; suspended ceilings and slope-exposed walls retain finishes. */
export function clearContactFinishes(cells: Cell[], previousCells?: readonly Cell[], slopeCuts?: SlopePatchMap): Cell[] {
  const prevSlopes = previousCells ? cleanedSlopes.get(previousCells) : undefined
  const sameSlopes = !slopeCuts ? !prevSlopes : slopeCuts === prevSlopes
  if (cleanedCells.has(cells) && cleanedSlopes.get(cells) === slopeCuts) return cells
  if (previousCells && cleanedCells.has(previousCells) && sameSlopes) {
    const touched = collectChangedCells(previousCells, cells)
    if (touched !== null) {
      if (touched.length === 0) {
        cleanedCells.add(cells)
        return cells
      }
      if (touched.every(c => packable(c.x) && packable(c.y) && packable(c.z))) {
        const candidates = new Set<number>()
        const probes = new Set<number>()
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity
        for (const c of touched) {
          const cx = c.x, cy = c.y, cz = c.z
          if (cx - 2 < minX) minX = cx - 2
          if (cx + 2 > maxX) maxX = cx + 2
          if (cy - 2 < minY) minY = cy - 2
          if (cy + 2 > maxY) maxY = cy + 2
          if (cz - 2 < minZ) minZ = cz - 2
          if (cz + 2 > maxZ) maxZ = cz + 2
          const ck = packKey(cx, cy, cz)
          candidates.add(ck)
          probes.add(ck)
          for (const [, dx, dy, dz] of neighbours) {
            const nx = cx + dx, ny = cy + dy, nz = cz + dz
            const nk = packKey(nx, ny, nz)
            candidates.add(nk)
            probes.add(nk)
            for (const [, dx2, dy2, dz2] of neighbours) {
              probes.add(packKey(nx + dx2, ny + dy2, nz + dz2))
            }
          }
        }
        const solids = new Map<number, CellShape | null>()
        const checkCells: Cell[] = []
        for (const c of solidCellsInBounds(cells, { x0: minX, x1: maxX, y0: minY, y1: maxY, z0: minZ, z1: maxZ + 1 })) {
          if (c.x < minX || c.x > maxX || c.y < minY || c.y > maxY || c.z < minZ || c.z > maxZ) continue
          // A planned face follows its polygon. Grid adjacency alone cannot
          // establish contact on either side of a rotated or clipped block.
          if (c.plan || c.fill !== 'solid' || c.tags?.includes('suspended-ceiling')) continue
          const k = packKey(c.x, c.y, c.z)
          if (!probes.has(k)) continue
          solids.set(k, shapeOf(c))
          if (c.finish && candidates.has(k)) checkCells.push(c)
        }
        const replacements = new Map<Cell, Cell>()
        for (const c of checkCells) {
          const shape = solids.get(packKey(c.x, c.y, c.z))!
          let finish = c.finish!
          for (const [face, dx, dy, dz] of neighbours) {
            if (finish[face] === undefined) continue
            const neighbourKey = packKey(c.x + dx, c.y + dy, c.z + dz)
            if (!solids.has(neighbourKey)) continue
            const cut = slopeCuts?.get(neighbourKey)
            if (!contactFaceCovered(shape, solids.get(neighbourKey)!, face, patchesOfCut(cut))) continue
            if (finish === c.finish) finish = { ...finish }
            delete finish[face]
          }
          if (finish === c.finish) continue
          if (Object.keys(finish).length) replacements.set(c, { ...c, finish })
          else {
            const { finish: _removed, ...withoutFinish } = c
            replacements.set(c, withoutFinish)
          }
        }
        let out: Cell[] | undefined
        if (replacements.size > 0) {
          out = cells.slice()
          let left = replacements.size
          for (let i = 0; i < out.length && left > 0; i++) {
            const rep = replacements.get(out[i])
            if (rep !== undefined) {
              out[i] = rep
              left--
            }
          }
        }
        const final = out ?? cells
        cleanedCells.add(final)
        cleanedSlopes.set(final, slopeCuts)
        return final
      }
    }
  }
  // Leave one course for neighbour probes. Imported coordinates outside the
  // packed grid still need exact, non-aliasing keys.
  const canPack = (n: number): boolean => Number.isInteger(n) && n >= -4095 && n <= 4094
  const keyOf = cells.every(c => canPack(c.x) && canPack(c.y) && canPack(c.z)) ? packKey : key
  const solids = new Map<number | string, CellShape | null>()
  for (const c of cells) if (!c.plan && c.fill === 'solid' && !c.tags?.includes('suspended-ceiling')) solids.set(keyOf(c.x, c.y, c.z), shapeOf(c))
  let out: Cell[] | undefined
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]
    if (c.plan || c.fill !== 'solid' || !c.finish || c.tags?.includes('suspended-ceiling')) continue
    const shape = solids.get(keyOf(c.x, c.y, c.z))!
    let finish = c.finish
    for (const [face, dx, dy, dz] of neighbours) {
      if (finish[face] === undefined) continue
      const nx = c.x + dx, ny = c.y + dy, nz = c.z + dz
      const neighbourKey = keyOf(nx, ny, nz)
      if (!solids.has(neighbourKey)) continue
      const cut = slopeCuts && canPack(nx) && canPack(ny) && canPack(nz) ? slopeCuts.get(packKey(nx, ny, nz)) : undefined
      if (!contactFaceCovered(shape, solids.get(neighbourKey)!, face, patchesOfCut(cut))) continue
      if (finish === c.finish) finish = { ...finish }
      delete finish[face]
    }
    if (finish === c.finish) continue
    out ??= cells.slice()
    if (Object.keys(finish).length) out[i] = { ...c, finish }
    else {
      const { finish: _removed, ...withoutFinish } = c
      out[i] = withoutFinish
    }
  }
  const final = out ?? cells
  cleanedCells.add(final)
  cleanedSlopes.set(final, slopeCuts)
  return final
}
