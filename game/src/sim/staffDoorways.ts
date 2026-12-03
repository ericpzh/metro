import { doorSpec } from './doors.ts'
import { rotateLocal } from './track.ts'
import type { Module } from './types.ts'

type Room = Extract<Module, { type: 'shop' }>
type Door = Extract<Module, { type: 'door' }>
type Side = 'w' | 'e' | 's' | 'n'
type XY = readonly [number, number]

interface Doorway {
  key: string
  x: number
  y: number
  rot: number
  width: number
  cells: XY[]
}

export function standingDoorway(mod: Door): Pick<Doorway, 'key' | 'cells'> {
  const width = mod.w > 0 ? mod.w : doorSpec(mod.cfg.variant).w
  return { key: mod.id, cells: Array.from({ length: width }, (_, i) => {
    const [dx, dy] = rotateLocal(mod.rot, i, 0)
    return [mod.x + dx, mod.y + dy]
  }) }
}

/** Share the same contiguous openings between the room model and the graph. */
export function roomDoorways(mod: Room): Doorway[] {
  const x0 = mod.x, y0 = mod.y, x1 = x0 + mod.w - 1, y1 = y0 + mod.h - 1
  const coords = new Map<Side, Set<number>>()
  for (const [x, y] of mod.cfg.door ?? []) {
    const side = x === x0 ? 'w' : x === x1 ? 'e' : y === y0 ? 's' : y === y1 ? 'n' : undefined
    if (!side) continue
    const set = coords.get(side) ?? new Set<number>()
    set.add(side === 'w' || side === 'e' ? y : x)
    coords.set(side, set)
  }
  const openings: Doorway[] = []
  const rotations: Record<Side, number> = { s: 0, e: 1, n: 2, w: 3 }
  for (const [side, positions] of coords) {
    const ordered = [...positions].sort((a, b) => a - b)
    for (let i = 0; i < ordered.length;) {
      const start = ordered[i++]
      let end = start + 1
      while (ordered[i] === end) { i++; end++ }
      const alongX = side === 's' || side === 'n'
      const middle = (start + end) / 2
      const edge = side === 's' ? y0 : side === 'n' ? y1 + 1 : side === 'w' ? x0 : x1 + 1
      const inner = side === 'n' || side === 'e' ? edge - 1 : edge
      openings.push({
        key: `${mod.id}:${side}:${start}`, x: alongX ? middle : edge, y: alongX ? edge : middle,
        rot: rotations[side], width: end - start,
        cells: Array.from({ length: end - start }, (_, j) => alongX ? [start + j, inner] : [inner, start + j]),
      })
    }
  }
  return openings
}
