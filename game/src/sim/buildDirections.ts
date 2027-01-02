import { axisDegrees, moduleAxisDegrees } from './blockAxis.ts'
import { registerDocumentCache } from './documentCaches.ts'
import { diffCellArrays } from './solidCellIndex.ts'
import type { Cell, Module } from './types.ts'

const MAX_INCREMENTAL_MODULES = 512

const cellAxisCountsCache = new WeakMap<readonly Cell[], { len: number; counts: Int32Array }>()
const moduleAxisCountsCache = new WeakMap<readonly Module[], { len: number; counts: Int32Array }>()
let lastCellCounts: { cells: readonly Cell[]; len: number; counts: Int32Array } | null = null
let lastModuleCounts: { modules: readonly Module[]; len: number; counts: Int32Array } | null = null

function cellAxisCounts(cells: readonly Cell[]): Int32Array {
  if (cells.length < 256) {
    const counts = new Int32Array(90)
    for (const c of cells) if (c.fill === 'solid') counts[axisDegrees(c.axis ?? 0)]++
    return counts
  }
  const hit = cellAxisCountsCache.get(cells)
  if (hit && hit.len === cells.length) return hit.counts
  let counts: Int32Array
  if (lastCellCounts && lastCellCounts.cells.length === lastCellCounts.len && lastCellCounts.len > 0) {
    const diff = diffCellArrays(lastCellCounts.cells, cells)
    if (diff) {
      let changed = false
      for (const c of diff.removed) if (c.fill === 'solid') { changed = true; break }
      if (!changed) for (const c of diff.added) if (c.fill === 'solid') { changed = true; break }
      if (!changed) {
        counts = lastCellCounts.counts
      } else {
        counts = lastCellCounts.counts.slice()
        for (const c of diff.removed) if (c.fill === 'solid') counts[axisDegrees(c.axis ?? 0)]--
        for (const c of diff.added) if (c.fill === 'solid') counts[axisDegrees(c.axis ?? 0)]++
      }
      cellAxisCountsCache.set(cells, { len: cells.length, counts })
      lastCellCounts = { cells, len: cells.length, counts }
      return counts
    }
  }
  counts = new Int32Array(90)
  for (const c of cells) if (c.fill === 'solid') counts[axisDegrees(c.axis ?? 0)]++
  cellAxisCountsCache.set(cells, { len: cells.length, counts })
  lastCellCounts = { cells, len: cells.length, counts }
  return counts
}

function moduleAxisCounts(modules: readonly Module[]): Int32Array {
  if (modules.length < 256) {
    const counts = new Int32Array(90)
    for (const m of modules) counts[moduleAxisDegrees(m)]++
    return counts
  }
  const hit = moduleAxisCountsCache.get(modules)
  if (hit && hit.len === modules.length) return hit.counts
  let counts: Int32Array
  if (lastModuleCounts && lastModuleCounts.modules.length === lastModuleCounts.len && lastModuleCounts.len > 0 &&
      Math.abs(lastModuleCounts.modules.length - modules.length) <= MAX_INCREMENTAL_MODULES) {
    const prev = lastModuleCounts.modules
    const common = Math.min(prev.length, modules.length)
    let prefix = 0, suffix = 0
    while (prefix < common && prev[prefix] === modules[prefix]) prefix++
    while (suffix < common - prefix && prev[prev.length - 1 - suffix] === modules[modules.length - 1 - suffix]) suffix++
    const pEnd = prev.length - suffix
    const nEnd = modules.length - suffix
    if (pEnd - prefix + (nEnd - prefix) <= MAX_INCREMENTAL_MODULES) {
      if (pEnd === prefix && nEnd === prefix) {
        counts = lastModuleCounts.counts
      } else {
        counts = lastModuleCounts.counts.slice()
        for (let i = prefix; i < pEnd; i++) counts[moduleAxisDegrees(prev[i])]--
        for (let i = prefix; i < nEnd; i++) counts[moduleAxisDegrees(modules[i])]++
      }
      moduleAxisCountsCache.set(modules, { len: modules.length, counts })
      lastModuleCounts = { modules, len: modules.length, counts }
      return counts
    }
  }
  counts = new Int32Array(90)
  for (const m of modules) counts[moduleAxisDegrees(m)]++
  moduleAxisCountsCache.set(modules, { len: modules.length, counts })
  lastModuleCounts = { modules, len: modules.length, counts }
  return counts
}

/** Read the native frames from the document, including saves predating the
 * direction picker. Quarter turns all share the same construction grid. */
export function stationDirections(cells: readonly Cell[], modules: readonly Module[]) {
  const cc = cellAxisCounts(cells)
  const mc = moduleAxisCounts(modules)
  const out: number[] = []
  for (let a = 0; a < 90; a++) {
    if (cc[a] > 0 || mc[a] > 0) out.push(a)
  }
  return out
}

export function nextDirection(angles: readonly number[], current: number, reverse = false) {
  const order = reverse ? [...angles].reverse() : angles
  return order.find(a=>reverse ? a<current : a>current) ?? order[0] ?? current
}

registerDocumentCache((cells, modules, liveCells, liveModules) => {
  if (cells !== liveCells) cellAxisCountsCache.delete(cells)
  if (modules !== liveModules) moduleAxisCountsCache.delete(modules)
})
