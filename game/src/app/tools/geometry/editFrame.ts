import { axisAddress, orientedCell, type Tile } from '../../../sim/blockAxis.ts'
import { plannedCells } from '../../../sim/blockPlans.ts'
import { packKey, type Cell } from '../../../sim/types.ts'
import { rectCells, verticalRectCells, type VerticalFace } from './cells.ts'

/** Drag in the grid picked on press even if the user has since changed +X. */
export function editFrame(cells:readonly Cell[],anchor:Tile,target:Tile) {
  const plans=plannedCells(cells)
  const host=plans?.get(packKey(...anchor))
  const axis=host?.axis ?? 0
  if (host?.plan && plans) {
    // Fitted decks have uneven columns and their own origin. A world-grid
    // address alone cannot tell which side of the dragged edge a tile is on.
    const manual=orientedCell(...anchor,axis).plan ?? [0,0,1,0,1,1,0,1]
    if (host.plan.some((v,i)=>Math.abs(v-manual[i])>1e-6)) {
      const p=host.plan, yaw=Math.atan2(p[3]-p[1],p[2]-p[0])
      const c=Math.cos(yaw), s=Math.sin(yaw)
      const ox=anchor[0]+(p[0]+p[4])/2, oy=anchor[1]+(p[1]+p[5])/2
      const local=([x,y,z]:Tile):Tile=>{
        const shape=plans.get(packKey(x,y,z))?.plan
        const dx=x+(shape ? (shape[0]+shape[4])/2 : .5)-ox
        const dy=y+(shape ? (shape[1]+shape[5])/2 : .5)-oy
        return [Math.round(c*dx+s*dy),Math.round(c*dy-s*dx),z]
      }
      const a:Tile=[0,0,anchor[2]], b=local(target)
      const world=(points:Tile[])=>{
        if (points.length===1 && anchor.every((v,i)=>v===target[i])) return [anchor]
        const wanted=new Set(points.map(v=>v.join()))
        const found:Tile[]=[]
        for(const {x,y,z,fill} of cells) {
          if (fill==='solid' && wanted.has(local([x,y,z]).join())) found.push([x,y,z])
        }
        return found
      }
      return {a,b,axis,world,dx:Math.abs(b[0])+1,dy:Math.abs(b[1])+1,
        rectangle:(z:number,line:boolean)=>world(rectCells(a,b,z,line)),
        vertical:(face:VerticalFace,line:boolean)=>world(verticalRectCells(a,b,face,line))}
    }
  }
  const a=axis ? axisAddress(axis,anchor,true) : anchor
  const b=axis ? axisAddress(axis,target,true) : target
  const world=(points:Tile[])=>axis ? points.map(c=>axisAddress(axis,c)) : points
  return {a,b,axis,world,dx:Math.abs(a[0]-b[0])+1,dy:Math.abs(a[1]-b[1])+1,
    rectangle:(z:number,line:boolean)=>world(rectCells(a,b,z,line)),
    vertical:(face:VerticalFace,line:boolean)=>world(verticalRectCells(a,b,face,line))}
}
