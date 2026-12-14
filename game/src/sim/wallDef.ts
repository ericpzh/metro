import { STOREY_HEIGHT } from './constants.ts'
import { isWallBlock, packKey } from './types.ts'
import type { Cell } from './types.ts'

/**
 * 隐藏墙壁 wall definition, shared by the editor view, the exploded view and
 * (as `StationWallRules`) the Unity runtime. A cell is a wall when it is
 *
 *  - tagged as one (`wall`, `auto-wall`, 半墙, 三角, and every `tunnel-shell:`
 *    block of a bored tunnel), or
 *  - part of a **full-height vertical slice**: every cell from 1 m above its
 *    storey's slab to the top of the storey is solid, however the blocks are
 *    built (whole block, 三角, 半墙, thin or tinted block).
 *
 * Round tunnel casings are module geometry and are tagged `wall` where they are
 * built (`TunnelModel.buildRoundTunnel`).
 */
export function isFullStoreyColumn(
  solid: ReadonlySet<number>,
  x: number,
  y: number,
  bandZ: number,
  bandHeight = STOREY_HEIGHT,
): boolean {
  const h = bandHeight > 0 ? bandHeight : STOREY_HEIGHT
  for (let dz = 1; dz < h; dz++) if (!solid.has(packKey(x, y, bandZ + dz))) return false
  return true
}

/** Packed keys of every tagged wall cell of a document. */
export function taggedWallKeys(cells: readonly Cell[]): Set<number> {
  const out = new Set<number>()
  for (const c of cells) if (c.fill === 'solid' && isWallBlock(c)) out.add(packKey(c.x, c.y, c.z))
  return out
}
