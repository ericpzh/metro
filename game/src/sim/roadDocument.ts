// Authored road graph (§4.1/§9.5). Nodes are owned by endpoint references, never
// independent orphan objects. Rectangle surfaces remain the render/placement adapter.
import type { Module } from './types.ts'
import {
  isRoadAngled,
  roadFrame,
  roadLayout,
  roadLocalCoords,
  roadRoundCoord,
  roadsideOf,
  roadTotalWidth,
  type Road,
  type RoadsideKind,
} from './roads.ts'
import { ROAD_NODE_SNAP_RADIUS } from './constants.ts'
import { registerDocumentCache } from './documentCaches.ts'

export type RoadPosition = [number,number]
export interface RoadNode { id:string; x:number; y:number; z:number; segments:string[] }
export interface RoadSegment { road:Road; sourceId:string; from:string; to:string }
export interface RoadDocument { modules:Module[]; nodes:Map<string,RoadNode>; segments:RoadSegment[]; byId:Map<string,RoadSegment> }
const cache=new WeakMap<readonly Module[],RoadDocument>()
export const roadNodeId=(p:RoadPosition,z:number)=>`road-node:${z}:${p[0]}:${p[1]}`
export function roadEndpoints(r:Road):[RoadPosition,RoadPosition] {
  const valid=(p:unknown):p is RoadPosition=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)
  if(valid(r.cfg.from)&&valid(r.cfg.to)) return [r.cfg.from,r.cfg.to]
  const {acrossX,width,length}=roadLayout(r),inset=Math.min(width/2,length/2)
  return acrossX?[[r.x+width/2,r.y+inset],[r.x+width/2,r.y+length-inset]]:
    [[r.x+inset,r.y+width/2],[r.x+length-inset,r.y+width/2]]
}
/** Segment with a shared cap at each node. Supports both legacy 0°/90° axis-aligned roads
 * and arbitrary-angle roads (preserving exact legacy output for axis-aligned inputs). */
export function roadBetween(
  from:RoadPosition,
  to:RoadPosition,
  z:number,
  width:number,
  direction:Road['cfg']['direction'],
  reverse:boolean,
  id:string,
  autoFixtures=true,
  roadside:RoadsideKind='none',
  axis=0,
  hoverRot=0,
):Road {
  const rs=roadsideOf(roadside),total=roadTotalWidth(width,rs)
  const dx=to[0]-from[0],dy=to[1]-from[1],len=Math.hypot(dx,dy)
  const normAxis=((Math.round(axis)%90)+90)%90
  const cardinal=len>1e-6
    ? (Math.abs(dx)<=1e-6||Math.abs(dy)<=1e-6)
    : normAxis===0
  if(cardinal) {
    const vertical=len>1e-6 ? Math.abs(dx)<=1e-6 : (hoverRot%2===0)
    const half=total/2,odd=(total&1)!==0
    const x=vertical?Math.floor(from[0]-half+(odd?0.5:0)):Math.floor(Math.min(from[0],to[0])-half)
    const y=vertical?Math.floor(Math.min(from[1],to[1])-half):Math.floor(from[1]-half+(odd?0.5:0))
    const w=vertical?(odd?total:Math.ceil(from[0]+half)-x):Math.ceil(Math.max(from[0],to[0])+half)-x
    const d=vertical?Math.ceil(Math.max(from[1],to[1])+half)-y:(odd?total:Math.ceil(from[1]+half)-y)
    return {id,type:'road',x,y,z,w,d,
      rot:(vertical?0:1)+(reverse?2:0),cfg:{direction,from:[...from],to:[...to],...(autoFixtures===false?{autoFixtures:false}:{}),...(rs!=='none'?{roadside:rs}:{})}}
  }
  const fPt:RoadPosition=[roadRoundCoord(from[0]),roadRoundCoord(from[1])]
  const tPt:RoadPosition=[roadRoundCoord(to[0]),roadRoundCoord(to[1])]
  const rdx=tPt[0]-fPt[0],rdy=tPt[1]-fPt[1],rLen=Math.hypot(rdx,rdy)
  let ux:number,uy:number,angleDeg:number
  if(rLen>1e-6) {
    ux=rdx/rLen;uy=rdy/rLen
    angleDeg=roadRoundCoord(((Math.atan2(uy,ux)*180/Math.PI)%360+360)%360)
  } else {
    angleDeg=roadRoundCoord(((normAxis+(hoverRot%2===0?90:0))%360+360)%360)
    const rad=angleDeg*Math.PI/180
    ux=Math.cos(rad);uy=Math.sin(rad)
  }
  const wx=uy,wy=-ux,half=total/2
  const sx=fPt[0]-ux*half,sy=fPt[1]-uy*half
  const ex=tPt[0]+ux*half,ey=tPt[1]+uy*half
  const xs=[sx-wx*half,sx+wx*half,ex-wx*half,ex+wx*half]
  const ys=[sy-wy*half,sy+wy*half,ey-wy*half,ey+wy*half]
  const x=Math.floor(Math.min(...xs)),y=Math.floor(Math.min(...ys))
  const w=Math.max(1,Math.ceil(Math.max(...xs))-x),d=Math.max(1,Math.ceil(Math.max(...ys))-y)
  return {
    id,type:'road',x,y,z,w,d,
    rot:reverse?2:0,
    cfg:{
      direction,
      from:fPt,
      to:tPt,
      width:total,
      ...(rLen<=1e-6?{angle:angleDeg}:{}),
      ...(autoFixtures===false?{autoFixtures:false}:{}),
      ...(rs!=='none'?{roadside:rs}:{}),
    },
  }
}
const between=(n:number,a:number,b:number)=>n>=Math.min(a,b)-1e-6&&n<=Math.max(a,b)+1e-6
const nearPos=(a:RoadPosition,b:RoadPosition,eps=1e-3)=>Math.hypot(a[0]-b[0],a[1]-b[1])<=eps
export function getRoadDocument(modules:readonly Module[]):RoadDocument {
  const held=cache.get(modules);if(held)return held
  const roads:Road[]=[],nonRoads:Module[]=[],ids=new Set<string>()
  for(const m of modules){ids.add(m.id);if(m.type==='road')roads.push(m);else nonRoads.push(m)}
  const ends=roads.map(roadEndpoints),cuts=ends.map(([a,b])=>[a,b])
  const add=(i:number,p:RoadPosition)=>{if(!cuts[i].some(q=>nearPos(q,p,1e-3)))cuts[i].push(p)}
  for(let i=0;i<roads.length;i++)for(let j=i+1;j<roads.length;j++) {
    if(roads[i].z!==roads[j].z)continue
    const [a,b]=ends[i],[c,d]=ends[j]
    const iAligned=Math.abs(a[0]-b[0])<=1e-6||Math.abs(a[1]-b[1])<=1e-6
    const jAligned=Math.abs(c[0]-d[0])<=1e-6||Math.abs(c[1]-d[1])<=1e-6
    if(iAligned&&jAligned) {
      const v=Math.abs(a[0]-b[0])<=1e-6,w=Math.abs(c[0]-d[0])<=1e-6
      if(v!==w) {
        const p:RoadPosition=v?[a[0],c[1]]:[c[0],a[1]]
        if(between(p[0],a[0],b[0])&&between(p[1],a[1],b[1])&&between(p[0],c[0],d[0])&&between(p[1],c[1],d[1])) {add(i,p);add(j,p)}
      } else if(v?Math.abs(a[0]-c[0])<=1e-6:Math.abs(a[1]-c[1])<=1e-6) {
        for(const p of ends[j])if(between(p[0],a[0],b[0])&&between(p[1],a[1],b[1]))add(i,p)
        for(const p of ends[i])if(between(p[0],c[0],d[0])&&between(p[1],c[1],d[1]))add(j,p)
      }
      continue
    }
    // General 2D segment-segment intersection & collinear overlap for angled roads.
    const rx=b[0]-a[0],ry=b[1]-a[1],sx=d[0]-c[0],sy=d[1]-c[1]
    const rLen=Math.hypot(rx,ry),sLen=Math.hypot(sx,sy)
    if(rLen<1e-6||sLen<1e-6)continue
    const denom=rx*sy-ry*sx
    const qpx=c[0]-a[0],qpy=c[1]-a[1]
    if(Math.abs(denom)>1e-6*rLen*sLen) {
      const t=(qpx*sy-qpy*sx)/denom
      const u=(qpx*ry-qpy*rx)/denom
      if(t>=-1e-4&&t<=1+1e-4&&u>=-1e-4&&u<=1+1e-4) {
        let p:RoadPosition
        if(t<=1e-3)p=[a[0],a[1]]
        else if(t>=1-1e-3)p=[b[0],b[1]]
        else if(u<=1e-3)p=[c[0],c[1]]
        else if(u>=1-1e-3)p=[d[0],d[1]]
        else p=[roadRoundCoord(a[0]+t*rx),roadRoundCoord(a[1]+t*ry)]
        add(i,p);add(j,p)
      }
    } else if(Math.abs(qpx*ry-qpy*rx)<=1e-3*rLen) {
      // Collinear angled segments: split at interior endpoints.
      const onSeg=(p:RoadPosition,s0:RoadPosition,dx:number,dy:number,len:number)=>{
        const proj=((p[0]-s0[0])*dx+(p[1]-s0[1])*dy)/(len*len)
        return proj>=-1e-4&&proj<=1+1e-4
      }
      for(const p of ends[j])if(onSeg(p,a,rx,ry,rLen))add(i,p)
      for(const p of ends[i])if(onSeg(p,c,sx,sy,sLen))add(j,p)
    }
  }
  const nodes=new Map<string,RoadNode>(),segments:RoadSegment[]=[],result:Module[]=nonRoads,seen=new Set<string>()
  const attach=(p:RoadPosition,z:number,id:string)=> {
    // Merge into an existing node within 1 mm so angled intersection points stay unified.
    for(const existing of nodes.values()) {
      if(existing.z===z&&nearPos([existing.x,existing.y],p,1e-3)) {
        if(!existing.segments.includes(id))existing.segments.push(id)
        return existing.id
      }
    }
    const key=roadNodeId(p,z),node=nodes.get(key)??{id:key,x:p[0],y:p[1],z,segments:[]}
    if(!node.segments.includes(id))node.segments.push(id)
    nodes.set(key,node);return key
  }
  roads.forEach((r,i)=> {
    const layout=roadLayout(r),{aligned,acrossX,width}=layout
    let points:RoadPosition[]
    if(aligned) {
      const axis=acrossX?1:0
      points=cuts[i].sort((a,b)=>a[axis]-b[axis])
    } else {
      const [a,b]=ends[i],dx=b[0]-a[0],dy=b[1]-a[1]
      points=cuts[i].sort((p,q)=>((p[0]-a[0])*dx+(p[1]-a[1])*dy)-((q[0]-a[0])*dx+(q[1]-a[1])*dy))
    }
    if(points.length===2&&nearPos(points[0],points[1],1e-4))points.pop()
    for(let part=0;part<Math.max(1,points.length-1);part++) {
      const from=points[part],to=points[part+1]??from
      const sigEnds=r.cfg.direction==='two-way'&&(from[0]>to[0]||(from[0]===to[0]&&from[1]>to[1]))?[to,from]:[from,to]
      const signature=JSON.stringify([r.z,sigEnds[0],sigEnds[1],width,r.cfg.direction,r.cfg.direction==='one-way'?r.rot??0:0,roadsideOf(r.cfg.roadside)])
      if(seen.has(signature))continue
      seen.add(signature)
      let id=r.id
      if(part>0) {let suffix=part;while(ids.has(`${r.id}-segment-${suffix}`))suffix++;id=`${r.id}-segment-${suffix}`;ids.add(id)}
      const same=r.cfg.from&&r.cfg.to&&points.length===2&&nearPos(r.cfg.from,from,1e-4)&&nearPos(r.cfg.to,to,1e-4)
      let road:Road
      if(same) {
        road=r
      } else if(aligned) {
        const axis=acrossX?1:0
        // Keep the old road's exterior edges exactly; only interior nodes gain
        // overlapping caps. Width, finishes and traffic direction are unchanged.
        const lo=part===0?(acrossX?r.y:r.x):Math.floor(from[axis]-width/2)
        const hi=part===points.length-2||points.length===1?(acrossX?r.y+r.d:r.x+r.w):Math.ceil(to[axis]+width/2)
        road={...r,id,x:acrossX?r.x:lo,y:acrossX?lo:r.y,w:acrossX?r.w:hi-lo,d:acrossX?hi-lo:r.d,cfg:{...r.cfg,from:[...from],to:[...to],...(r.cfg.removedFixtures?.length?{removedFixtures:[...r.cfg.removedFixtures]}:{})}}
      } else {
        const built=roadBetween(from,to,r.z,layout.carriageWidth,r.cfg.direction,(r.rot??0)>=2,id,r.cfg.autoFixtures!==false,layout.roadside)
        road={
          ...built,
          cfg:{
            ...built.cfg,
            width,
            ...(r.cfg.removedFixtures?.length?{removedFixtures:[...r.cfg.removedFixtures]}:{}),
          },
        }
      }
      result.push(road);segments.push({road,sourceId:r.id,from:attach(from,r.z,id),to:attach(to,r.z,id)})
    }
  })
  const graph={modules:result,nodes,segments,byId:new Map(segments.map(s=>[s.road.id,s]))};cache.set(modules,graph);return graph
}

export function roadSnap(graph:RoadDocument,p:RoadPosition,z:number,radius=ROAD_NODE_SNAP_RADIUS,visible:(s:RoadSegment)=>boolean=()=>true):{point:RoadPosition;road?:Road;node?:RoadNode} {
  let best=radius,found:RoadNode|undefined
  for(const node of graph.nodes.values()) {
    if(node.z!==z)continue
    if(!node.segments.some(id=>visible(graph.byId.get(id)!)))continue
    const distance=Math.hypot(p[0]-node.x,p[1]-node.y)
    if(distance<=best){best=distance;found=node}
  }
  if(found)return {point:[found.x,found.y],node:found,road:found.segments.map(id=>graph.byId.get(id)!).find(visible)?.road}
  let projection:RoadPosition|undefined,road:Road|undefined,projectBest=Infinity
  for(const segment of graph.segments) {
    if(!visible(segment))continue
    const r=segment.road;if(r.z!==z)continue
    const [a,b]=roadEndpoints(r)
    let q:RoadPosition
    if(!isRoadAngled(r)) {
      const vertical=Math.abs(a[0]-b[0])<=1e-6,axis=vertical?1:0
      const along=Math.max(Math.min(a[axis],b[axis]),Math.min(Math.max(a[axis],b[axis]),Math.round(p[axis]*2)/2))
      q=vertical?[a[0],along]:[along,a[1]]
    } else {
      const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy)
      if(len<1e-6){q=[a[0],a[1]]}
      else {
        const ux=dx/len,uy=dy/len
        const rawProj=(p[0]-a[0])*ux+(p[1]-a[1])*uy
        const proj=Math.max(0,Math.min(len,Math.round(rawProj*2)/2))
        q=[roadRoundCoord(a[0]+ux*proj),roadRoundCoord(a[1]+uy*proj)]
      }
    }
    const distance=Math.hypot(q[0]-p[0],q[1]-p[1])
    if(distance<=Math.max(radius,roadLayout(r).width/2+.5)&&distance<projectBest){projectBest=distance;projection=q;road=r}
  }
  return {point:projection??p,road}
}

/** Prefer a segment body over a shared cap when the pointer is near a node. */
export function roadSegmentAt(graph:RoadDocument,p:RoadPosition,z:number,sourceId?:string):RoadSegment|undefined {
  let best=Infinity,result:RoadSegment|undefined
  for(const segment of graph.segments) {
    const r=segment.road
    if(r.z!==z || (sourceId&&segment.sourceId!==sourceId&&r.id!==sourceId))continue
    if(p[0]<r.x||p[0]>=r.x+r.w||p[1]<r.y||p[1]>=r.y+r.d)continue
    const f=roadFrame(r)
    if(f.aligned) {
      const [a,b]=roadEndpoints(r),axis=f.acrossX?1:0,other=1-axis
      const outside=Math.max(Math.min(a[axis],b[axis])-p[axis],0,p[axis]-Math.max(a[axis],b[axis]))
      const distance=Math.abs(p[other]-a[other])+outside*2
      if(distance<best){best=distance;result=segment}
    } else {
      const [across,along]=roadLocalCoords(f,p[0],p[1])
      if(across<0||across>=f.width||along<0||along>=f.length)continue
      const lo=Math.min(f.fromAlong,f.toAlong),hi=Math.max(f.fromAlong,f.toAlong)
      const outside=Math.max(lo-along,0,along-hi)
      const distance=Math.abs(across-f.width*0.5)+outside*2
      if(distance<best){best=distance;result=segment}
    }
  }
  return result
}

registerDocumentCache((_cells, modules, _liveCells, liveModules) => {
  if (modules !== liveModules) cache.delete(modules)
})
