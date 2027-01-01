import type { StationState } from '../../../build/model/State.ts'
import type { SceneRenderer } from '../../../render/scene.ts'
import type { Tile } from '../../../sim/blockAxis.ts'
import { cellWorldPolygons, plannedCells, pointInPolygon, polygonsTouchEdge } from '../../../sim/blockPlans.ts'
import { packKey, type Cell } from '../../../sim/types.ts'

/** A clipped column can own disjoint islands on opposite sides of a crossing.
 * Flood only across shared edges within the piece under the original press. */
export function eraseSelection(station: StationState, tiles: Tile[], anchor: Tile, point?: readonly number[]) {
  const plans = plannedCells(station.cells)
  const picked: Cell[] = []
  const kept = new Map<Cell, Cell>()
  if (point && plans?.size) {
    for (const tile of tiles) {
      if (tile[0] !== anchor[0] || tile[1] !== anchor[1]) continue
      const c = plans.get(packKey(...tile))
      if (!c?.patches || c.patches.length < 2 || !(c.tags?.includes('wall') || c.tags?.includes('auto-wall'))) continue
      const parts = cellWorldPolygons(c)
      const start = parts.findIndex(poly => pointInPolygon(point[0], point[1], poly, 1e-5))
      if (start < 0) continue
      const connected = new Set([start])
      for (const i of connected) {
        for (let j=0; j<parts.length; j++) {
          if (!connected.has(j) && polygonsTouchEdge([parts[i]], [parts[j]], 1e-5, 1e-6)) connected.add(j)
        }
      }
      if (connected.size === parts.length) continue
      picked.push({...c, patches:c.patches.filter((_,i)=>connected.has(i))})
      kept.set(c, {...c, patches:c.patches.filter((_,i)=>!connected.has(i))})
    }
  }
  return {
    partial: kept.size > 0,
    preview(scene: SceneRenderer, cursor: Tile, valid = true) {
      if (picked.length) {
        scene.setGhost(tiles, 'remove', undefined, undefined, undefined, 0, undefined, {tiles:picked, hidden:new Set()})
        scene.setCursor(cursor, valid, true, picked.find(c=>packKey(c.x,c.y,c.z)===packKey(...cursor)))
      } else {
        scene.setGhost(tiles, 'remove')
        scene.setCursor(cursor, valid, true)
      }
    },
    apply(remove: (state:StationState, targets:Tile[])=>StationState) {
      if (!kept.size) return remove(station, tiles)
      const remaining = tiles.filter(p=>!kept.has(plans!.get(packKey(...p))!))
      const state = {...station, cells:station.cells.map(c=>kept.get(c)??c)}
      return remaining.length ? remove(state, remaining) : state
    },
  }
}
