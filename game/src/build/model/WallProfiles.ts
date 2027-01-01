import { polygonBounds, polygonArea, subtractConvex, type PlanPoint, type PlanPolygon } from '../../sim/blockPlans.ts'
import { packKey, type Cell } from '../../sim/types.ts'

export interface RimEdge {
  a: PlanPoint
  b: PlanPoint
  exterior: boolean
}

// Offset the actual perimeter, including the bits left after overlap clipping.
// A concave corner needs the space between the two offset ends filled up to
// their intersection. Convex corners instead have two overlapping strips.
export function wallProfiles(edges: RimEdge[]) {
  const at = new Map<string, RimEdge[]>()
  const key = ([x,y]: PlanPoint) => Math.round(x*1e5) + ',' + Math.round(y*1e5)
  for (const edge of edges) {
    for (const p of [edge.a, edge.b]) {
      const k = key(p)
      const list = at.get(k)
      if (list) list.push(edge)
      else at.set(k, [edge])
    }
  }
  // A probe into the exterior flood can miss the short tip of a deep notch.
  // Follow the connected boundary but never jump to a separate interior hole.
  const queue = edges.filter(e => e.exterior)
  for (const e of queue) for (const p of [e.a,e.b]) {
    for (const other of at.get(key(p))!) {
      if (other.exterior) continue
      other.exterior = true
      queue.push(other)
    }
  }

  const buckets = new Map<number, PlanPolygon[]>()
  function visit(poly: PlanPolygon, apply: (k:number)=>void) {
    const [x0,y0,x1,y1] = polygonBounds(poly)
    for(let x=Math.floor(x0); x<Math.ceil(x1); x++)
      for(let y=Math.floor(y0); y<Math.ceil(y1); y++) apply(packKey(x,y,0))
  }
  function add(poly: PlanPolygon) {
    visit(poly,k=>{
      const list = buckets.get(k)
      if (list) list.push(poly)
      else buckets.set(k,[poly])
    })
  }
  function inward({a,b}: RimEdge): PlanPoint {
    const dx=b[0]-a[0], dy=b[1]-a[1], l=Math.hypot(dx,dy)
    return [-dy/l,dx/l]
  }
  for (const edge of edges) {
    if (!edge.exterior) continue
    const {a,b}=edge
    const [x,y]=inward(edge)
    const inner: PlanPoint = [b[0]+x,b[1]+y]
    add([a,b,inner,[a[0]+x,a[1]+y]])
    const next = at.get(key(b))!.find(e=>e!==edge && e.exterior && key(e.a)===key(b))
    if (!next) continue
    const [u,v]=inward(next)
    if (x*v-y*u >= -1e-6) continue
    const far: PlanPoint = [b[0]+u,b[1]+v]
    const dot = x*u+y*v
    // Bevel very acute notches so the mitre cannot spike across a room.
    if (dot < -.875) add([b,far,inner])
    else add([b,far,[b[0]+(x+u)/(1+dot), b[1]+(y+v)/(1+dot)],inner])
  }

  // Partition the ring by the original floor footprints. This keeps one
  // editable, paintable owner per column even where a mitre spans two grids.
  return (cell: Cell, polys: PlanPolygon[]): Cell | undefined => {
    const parts: PlanPolygon[]=[]
    let whole=true
    for (const poly of polys) {
      const nearby = new Set<PlanPolygon>()
      visit(poly,k=>buckets.get(k)?.forEach(strip=>nearby.add(strip)))
      let left=[poly]
      for (const strip of nearby) {
        left=left.flatMap(p=>subtractConvex(p,strip,parts))
        if (!left.length) break
      }
      if (left.some(p=>polygonArea(p)>1e-7)) whole=false
    }
    if (!parts.length) return
    if (whole) return cell
    return { ...cell, plan:cell.plan ?? [0,0,1,0,1,1,0,1],
      patches:parts.map(poly=>poly.flatMap(([x,y])=>[x-cell.x,y-cell.y])) }
  }
}
