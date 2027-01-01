import { axisDegrees, moduleAxisDegrees } from './blockAxis.ts'
import type { Cell, Module } from './types.ts'

/** Read the native frames from the document, including saves predating the
 * direction picker. Quarter turns all share the same construction grid. */
export function stationDirections(cells: readonly Cell[], modules: readonly Module[]) {
  const axes = new Set<number>()
  for (const c of cells) if (c.fill === 'solid') axes.add(axisDegrees(c.axis ?? 0))
  for (const m of modules) axes.add(moduleAxisDegrees(m))
  return [...axes].sort((a,b)=>a-b)
}

export function nextDirection(angles: readonly number[], current: number, reverse = false) {
  const order = reverse ? [...angles].reverse() : angles
  return order.find(a=>reverse ? a<current : a>current) ?? order[0] ?? current
}
