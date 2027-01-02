import { packKey, type Cell } from './types.ts'
import { registerDocumentCache } from './documentCaches.ts'

interface Bounds { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }
const SIZE = 16
const MAX_INCREMENTAL_CELL_CHANGES = 512
const indexes = new WeakMap<readonly Cell[], Map<number, Cell[]>>()
const solidKeys = new WeakMap<readonly Cell[], Set<number>>()
let lastIndexed: { cells: readonly Cell[]; index: Map<number, Cell[]> } | null = null

function bucketKey(x: number, y: number, z: number): number {
  return packKey(Math.floor(x / SIZE), Math.floor(y / SIZE), z)
}

/** Collect removed and added Cell records between two immutable snapshots when
 * the edit is small/bounded; returns null for large or scattered edits. */
export function diffCellArrays(
  previous: readonly Cell[],
  next: readonly Cell[],
  maxChanges = MAX_INCREMENTAL_CELL_CHANGES,
): { removed: Cell[]; added: Cell[] } | null {
  if (previous === next) return { removed: [], added: [] }
  if (Math.abs(previous.length - next.length) > maxChanges) return null
  const common = Math.min(previous.length, next.length)
  let prefix = 0, suffix = 0
  while (prefix < common && previous[prefix] === next[prefix]) prefix++
  while (suffix < common - prefix && previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix++
  const pEnd = previous.length - suffix
  const nEnd = next.length - suffix
  if (pEnd - prefix + (nEnd - prefix) <= maxChanges) {
    return {
      removed: previous.slice(prefix, pEnd),
      added: next.slice(prefix, nEnd),
    }
  }
  const removed: Cell[] = []
  const added: Cell[] = []
  let i = prefix, j = prefix, ops = 0
  while (i < pEnd && j < nEnd) {
    const a = previous[i], b = next[j]
    if (a === b) { i++; j++; continue }
    if (++ops > maxChanges) return null
    if (a.x === b.x && a.y === b.y && a.z === b.z) {
      removed.push(a); added.push(b); i++; j++
    } else if (i + 1 < pEnd && previous[i + 1] === b) {
      removed.push(a); i++
    } else if (j + 1 < nEnd && a === next[j + 1]) {
      added.push(b); j++
    } else {
      return null
    }
  }
  if (pEnd - i + (nEnd - j) + ops > maxChanges) return null
  for (; i < pEnd; i++) removed.push(previous[i])
  for (; j < nEnd; j++) added.push(next[j])
  return { removed, added }
}

export function solidCellKeySet(cells: readonly Cell[]): Set<number> {
  let keys = solidKeys.get(cells)
  if (!keys) {
    keys = new Set<number>()
    for (const cell of cells) {
      if (cell.fill === 'solid') keys.add(packKey(cell.x, cell.y, cell.z))
    }
    solidKeys.set(cells, keys)
  }
  return keys
}

function indexOf(cells: readonly Cell[]): Map<number, Cell[]> {
  let index = indexes.get(cells)
  if (index) return index
  if (lastIndexed && lastIndexed.cells.length > 0 && cells.length > 0) {
    const diff = diffCellArrays(lastIndexed.cells, cells)
    if (diff) {
      if (diff.removed.length === 0 && diff.added.length === 0) {
        index = lastIndexed.index
      } else {
        // Shallow-copy the ~2k bucket map and COW only the touched buckets.
        index = new Map(lastIndexed.index)
        const owned = new Set<number>()
        for (const c of diff.removed) {
          const bk = bucketKey(c.x, c.y, c.z)
          let bucket = index.get(bk)
          if (!bucket) continue
          if (!owned.has(bk)) {
            bucket = bucket.slice()
            index.set(bk, bucket)
            owned.add(bk)
          }
          const idx = bucket.indexOf(c)
          if (idx >= 0) {
            bucket.splice(idx, 1)
            if (bucket.length === 0) index.delete(bk)
          }
        }
        for (const c of diff.added) {
          const bk = bucketKey(c.x, c.y, c.z)
          let bucket = index.get(bk)
          if (!bucket) {
            bucket = [c]
            index.set(bk, bucket)
            owned.add(bk)
          } else {
            if (!owned.has(bk)) {
              bucket = bucket.slice()
              index.set(bk, bucket)
              owned.add(bk)
            }
            bucket.push(c)
          }
        }
      }
      indexes.set(cells, index)
      lastIndexed = { cells, index }
      return index
    }
  }
  index = new Map()
  for (const cell of cells) {
    const key = bucketKey(cell.x, cell.y, cell.z)
    let bucket = index.get(key)
    if (!bucket) index.set(key, bucket = [])
    bucket.push(cell)
  }
  indexes.set(cells, index)
  lastIndexed = { cells, index }
  return index
}

/** First authored record at a coordinate, even when a legacy duplicate follows. */
export function firstAuthoredCell(cells: readonly Cell[], x: number, y: number, z: number): Cell | undefined {
  const matches = (c: Cell): boolean => c.x === x && c.y === y && c.z === z
  if (cells.length < 512) return cells.find(matches)
  return indexOf(cells).get(bucketKey(x, y, z))?.find(matches)
}

/** Exact authored occupancy, including fractional legacy probe positions. */
export function hasAuthoredSolid(cells: readonly Cell[], x: number, y: number, z: number): boolean {
  const matches = (c: Cell): boolean => c.x === x && c.y === y && c.z === z
  if (cells.length < 512) return cells.some(c => c.fill === 'solid' && matches(c))
  return indexOf(cells).get(bucketKey(x, y, z))?.some(c => c.fill === 'solid' && matches(c)) ?? false
}

/** Immutable cells own a horizontal bucket index per metre of height (§4.3).
 * Roof slabs query only courses they intersect, rather than every floor below. */
export function* solidCellsInBounds(cells: readonly Cell[], box: Bounds): Iterable<Cell> {
  const index = indexOf(cells)
  const x0 = Math.floor((box.x0 - 2.5) / SIZE), x1 = Math.ceil((box.x1 + 2.5) / SIZE) - 1
  const y0 = Math.floor((box.y0 - 2.5) / SIZE), y1 = Math.ceil((box.y1 + 2.5) / SIZE) - 1
  const z0 = Math.floor(box.z0), z1 = Math.ceil(box.z1) - 1
  // Broad imported slabs should not enumerate a huge empty coordinate range.
  if ((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > cells.length) {
    for (const cell of cells) if (cell.fill === 'solid') yield cell
    return
  }
  for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const bucket = index.get(packKey(x, y, z))
    if (bucket) for (const cell of bucket) if (cell.fill === 'solid') yield cell
  }
}

registerDocumentCache((cells, _modules, liveCells) => {
  if (cells !== liveCells) {
    indexes.delete(cells)
    solidKeys.delete(cells)
  }
})
