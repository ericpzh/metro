import { axisStep, orientedCell, type Tile } from '../../sim/blockAxis.ts'
import { cellWorldPolygons, joinBlockPlans, plannedCells, polygonArea, type PlanPoint, type PlanPolygon } from '../../sim/blockPlans.ts'
import { blockIndex } from '../../sim/blockIndex.ts'
import { firstAuthoredCell, solidCellsInBounds } from '../../sim/solidCellIndex.ts'
import { packKey, shapeOf, type Cell } from '../../sim/types.ts'
import { blockReason } from '../validation.ts'
import type { StationState } from './State.ts'
import { addWalls, storeyWallRun, WALL } from './Walls.ts'

type Point = PlanPoint
const dot = (a:Point,b:Point) => a[0]*b[0]+a[1]*b[1]
const add = (p:Point,d:Point,t:number):Point => [p[0]+t*d[0],p[1]+t*d[1]]
const normal = ([x,y]:Point):Point => [-y,x]
// Use the stored face, including walls saved before the grid origin changed.
const centre = (c:Cell):Point => c.plan
  ? [c.x+(c.plan[0]+c.plan[4])/2,c.y+(c.plan[1]+c.plan[5])/2]
  : [c.x+.5,c.y+.5]
const key = (c:Cell) => packKey(c.x,c.y,c.z)
const fullWall = (c:Cell) => c.fill==='solid' && !c.planUv && !shapeOf(c) &&
  (c.tags?.includes('wall') || c.tags?.includes('auto-wall'))

/** Trim a course to the inside of a joint plane. Only the free end may
 * grow, and its two corners are cut independently by the same plane. */
function cut(c:Cell, dir:Point, point:Point, n:Point, extend:boolean):Cell {
  const mid=centre(c)
  const distance=(p:Point)=>dot(p,n)-dot(point,n)
  const paths: number[][]=[]
  const polys=cellWorldPolygons(c)
  if (!extend && polys.every(poly=>poly.every(p=>distance(p)<=1e-8))) return c
  for (let poly of polys) {
    if (extend && !c.patches) {
      poly=poly.map(p=>dot(p,dir)-dot(mid,dir)>.49 ? add(p,dir,Math.max(0,-distance(p)/dot(dir,n))) : p)
    }
    const kept:PlanPolygon=[]
    let a=poly.at(-1)!
    for (const b of poly) {
      const da=distance(a),db=distance(b)
      if (da*db<0 && Math.abs(da)>1e-8 && Math.abs(db)>1e-8) {
        const t=da/(da-db)
        kept.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t])
      }
      if (db<=1e-8) kept.push(b)
      a=b
    }
    if (polygonArea(kept)>1e-7) paths.push(kept.flatMap(([x,y])=>[x-c.x,y-c.y]))
  }
  return {...c, plan:c.plan??[0,0,1,0,1,1,0,1], patches:paths}
}

interface Joint {
  point:Point
  plane:Point
  score:number
  tip?:Cell
  away:Point
  step?:[number,number]
}

/** A through wall supplies its near face. At a free end the bisector
 * of the two runs gives a common mitre for both inside and outside faces. */
function findJoint(end:Cell,dir:Point,walls:Map<number,Cell>):Joint|undefined {
  const p=centre(end)
  let best:Joint|undefined
  for (let i=-3;i<=3;i++) for(let j=-3;j<=3;j++) {
    const c=walls.get(packKey(end.x+i,end.y+j,end.z))
    if(!c || c.patches || (c.axis??0)===(end.axis??0)) continue
    const a=c.axis??0, q=centre(c)
    const neighbour=(u:number,v:number)=>{
      const [x,y]=axisStep(c.x,c.y,end.z,a,u,v)
      const other=walls.get(packKey(x,y,end.z))
      return other && (other.axis??0)===a ? other : undefined
    }
    for (const [u,v] of [[1,0],[0,1]]) {
      const plus=neighbour(u,v),minus=neighbour(-u,-v)
      const next=plus??minus
      if(!next) continue
      const w=add(centre(next),q,-1)
      let plane=normal(w)
      if(dot(plane,dir)<0) plane=add([0,0],plane,-1)
      const approach=dot(dir,plane)
      if(approach<1e-6) continue
      const t=dot(add(q,p,-1),plane)/approach
      const intersection=add(p,dir,t)
      const along=dot(add(intersection,q,-1),w)
      if(plus && minus) {
        // Only one containing course along the existing straight run.
        const distance=t-.5/approach
        if(Math.abs(along)>.501 || (distance< -1.4 && Math.abs(t)>.75) || distance>1.25) continue
        if (approach<.24 && distance>0) continue
        const score=Math.abs(distance-.5)
        if(!best || (!best.tip && score<best.score)) best={point:add(p,dir,distance),plane,score,away:w}
      } else if(c.tags?.includes('wall') && !neighbour(v,u) && !neighbour(-v,-u)) {
        if(Math.abs(along+.5)>1.5 || Math.abs(t-.5)>1.25 || dot(w,dir)<-.82) continue
        const score=Math.hypot(along+.5,t-.5)
        if(!best?.tip || score<best.score) best={point:intersection,plane:add(dir,w,1),score,tip:c,away:w,step:plus?[u,v]:[-u,-v]}
      }
    }
  }
  return best
}

function planManualWall(state: StationState, bases: Tile[], axis: number) {
  const stroke = storeyWallRun(bases, state.levelBase, state.storeyHeight, state.floors)
  if (stroke.length === 0) return null
  const level = blockIndex(state.cells, state.modules)
  const seen = new Set<number>()
  const fresh = new Map<number, Cell>()
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity
  let blocked = 0
  for (const [x, y, z] of stroke) {
    if (x < minX) minX = x; if (x > maxX) maxX = x
    if (y < minY) minY = y; if (y > maxY) maxY = y
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z
    const k = packKey(x, y, z)
    if (seen.has(k)) continue
    seen.add(k)
    if (!blockReason(state.cells, state.modules, x, y, z, level, axis).ok) {
      blocked++
      continue
    }
    if (level.solid.has(`${x},${y},${z}`)) continue
    const tile: Cell = { ...orientedCell(x, y, z, axis), tags: [WALL] }
    fresh.set(k, tile)
  }
  if (fresh.size === 0) return { stroke, fresh, changed: new Map<number, Cell>(), originalChanged: new Map<number, Cell>(), blocked }
  // Gather existing walls only inside a tight ±10 XY neighborhood around the stroke.
  const walls = new Map<number, Cell>()
  for (const c of solidCellsInBounds(state.cells, {
    x0: minX - 10, x1: maxX + 10,
    y0: minY - 10, y1: maxY + 10,
    z0: minZ, z1: maxZ + 1,
  })) {
    if (fullWall(c)) walls.set(key(c), c)
  }
  const records = new Map<number, Cell>()
  const rows = new Map<number, Cell[]>()
  for (const p of stroke) {
    const k = packKey(...p)
    const tile = fresh.get(k) ?? orientedCell(...p, axis)
    records.set(k, tile)
    let row = rows.get(tile.z)
    if (!row) rows.set(tile.z, row = [])
    row.push(tile)
  }
  const changed = new Map<number, Cell>()
  const originalChanged = new Map<number, Cell>()
  for (const row of rows.values()) {
    if (!row.some(c => fresh.has(key(c)))) continue
    const runs = row.length > 1 ? [row, row.slice().reverse()] : []
    if (row.length === 1) {
      // One click extending a wall inherits its direction from the sole neighbour.
      const c = row[0]
      const adjacent: Cell[] = []
      for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const [x, y] = axisStep(c.x, c.y, c.z, axis, u, v)
        const other = walls.get(packKey(x, y, c.z))
        if (other && (other.axis ?? 0) === axis) adjacent.push(other)
      }
      if (adjacent.length === 1) runs.push([c, adjacent[0]])
    }
    for (const run of runs) {
      // A stroke may share several addresses with the approached wall.
      // Never extend across a refused cell or a gap in the drag.
      const firstFree = run.findIndex(c => fresh.has(key(c)))
      if (firstFree < 0 || run.slice(0, firstFree).some(c => !walls.has(key(c)))) continue
      const dir = add(centre(run[0]), centre(run[1]), -1)
      const joint = findJoint(run[0], dir, walls)
      if (!joint) continue
      const { point, plane, tip, away, step } = joint
      for (const c of run) {
        const tile = records.get(key(c))
        if (!tile) break
        const fitted = cut(tile, dir, point, plane, c === run[0])
        if (fitted === tile) break
        records.set(key(c), fitted)
        if (fresh.has(key(c))) fresh.set(key(c), fitted)
      }
      if (tip && step) {
        const outward = add([0, 0], away, -1), n = add([0, 0], plane, -1)
        for (let i = 0; i < 4; i++) {
          const [x, y] = axisStep(tip.x, tip.y, tip.z, tip.axis, i * step[0], i * step[1])
          const old = walls.get(packKey(x, y, tip.z))
          if (!old || old.patches || (old.axis ?? 0) !== (tip.axis ?? 0)) break
          const fitted = cut(old, outward, point, n, i === 0)
          if (fitted === old) break
          const ok = key(old)
          changed.set(ok, fitted)
          originalChanged.set(ok, old)
        }
      }
    }
  }
  // A mitre may cut away the entire old tip. Reuse its freed address
  // so deleting the adjacent new column cannot also erase this one.
  for (const [k, old] of changed) {
    const part = records.get(k)
    if (old.patches?.length === 0 && part && part.patches?.length !== 0) {
      fresh.set(k, { ...part, tags: [WALL] })
    }
  }
  const fixed = changed.size === 0 ? state.cells : state.cells.map(c => changed.get(key(c)) ?? c)
  joinBlockPlans(fixed, [...fresh.values()], stroke, axis, records)
  return { stroke, fresh, changed, originalChanged, blocked }
}

/** Lightweight preview delta for the G tool without cloning the full station cell array. */
export function manualWallPreview(state: StationState, bases: Tile[], axis: number): { tiles: Cell[]; hidden: Set<Cell> } {
  const plan = planManualWall(state, bases, axis)
  if (!plan || plan.fresh.size === 0) return { tiles: [], hidden: new Set() }
  let anyActive = false
  for (const c of plan.fresh.values()) {
    if (c.patches?.length !== 0) { anyActive = true; break }
  }
  if (!anyActive) return { tiles: [], hidden: new Set() }
  const tiles: Cell[] = []
  const hidden = new Set<Cell>()
  for (const [k, old] of plan.originalChanged) {
    hidden.add(old)
    const replacement = plan.fresh.get(k) ?? plan.changed.get(k)
    if (replacement && replacement.patches?.length !== 0 && replacement.fill === 'solid') tiles.push(replacement)
  }
  for (const [k, tile] of plan.fresh) {
    if (plan.originalChanged.has(k)) continue
    if (tile.patches?.length === 0 || tile.fill !== 'solid') continue
    const prev = firstAuthoredCell(state.cells, tile.x, tile.y, tile.z)
    if (prev) hidden.add(prev)
    tiles.push(tile)
  }
  return { tiles, hidden }
}

/** The G tool uses this same detached result for preview and release. */
export function manualWall(state: StationState, bases: Tile[], axis: number) {
  if (!axis && !plannedCells(state.cells)?.size) return addWalls(state, bases)
  const plan = planManualWall(state, bases, axis)
  if (!plan || plan.fresh.size === 0) return { state, changed: 0, blocked: plan?.blocked ?? 0 }
  let activeCount = 0
  for (const c of plan.fresh.values()) {
    if (c.patches?.length !== 0) activeCount++
  }
  if (activeCount === 0) return { state, changed: 0, blocked: plan.blocked }
  const result = addWalls(state, bases)
  if (!result.changed) return result
  const cells = result.state.cells.flatMap(c => {
    const replacement = plan.fresh.get(key(c)) ?? plan.changed.get(key(c))
    return replacement?.patches?.length === 0 ? [] : [replacement ?? c]
  })
  return { ...result, state: { ...result.state, cells } }
}
