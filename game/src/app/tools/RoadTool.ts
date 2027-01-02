import { msg } from '../../sim/i18n.ts'
import { isRoadAngled, roadLayout, roadRoundCoord, roadTotalWidth, type Road } from '../../sim/roads.ts'
import { getRoadDocument, roadBetween, roadEndpoints, roadSnap, roadSegmentAt, type RoadPosition, type RoadSegment } from '../../sim/roadDocument.ts'
import { getRoadNetwork } from '../../sim/roadNetwork.ts'
import {
  parkingLotRoadNodes,
  parkingNodeRoadEndpoint,
  snapParkingLotNode,
  snapRoadHoverToParkingLots,
  snapRoadSegmentToParkingLots,
} from '../../sim/parkingLot.ts'
import { planRoadsideParkedVehicles } from '../../sim/roadDetails.ts'
import { equipmentReason, equipmentRefusalNotice } from '../../sim/placement.ts'
import { MAX_DRAG_CELLS, ROAD_NODE_SNAP_RADIUS } from '../../sim/constants.ts'
import { rectCells } from './geometry/cells.ts'
import { addRoadSegment, nextModuleId } from '../../build/model.ts'
import { checkModulePlacements } from '../../build/validation.ts'
import type { RoadFixtureHit } from '../../render/scene/systems/CameraSystem.ts'
import { useStore } from '../store.ts'
import { ToolController } from './ToolController.ts'
import type { PointerInfo } from './ToolContext.ts'

function snapToBuildAxisGrid(p: RoadPosition, axis: number): RoadPosition {
  if (!axis) return [Math.round(p[0]), Math.round(p[1])]
  const rad = (axis * Math.PI) / 180
  const c = Math.cos(rad), s = Math.sin(rad)
  const u = Math.round(p[0] * c + p[1] * s)
  const v = Math.round(-p[0] * s + p[1] * c)
  return [roadRoundCoord(u * c - v * s), roadRoundCoord(u * s + v * c)]
}

function intersectRayWithRoadCenterline(
  origin: RoadPosition,
  dirX: number,
  dirY: number,
  road: Road,
  nearPoint: RoadPosition,
  maxDrift = 3.0,
): RoadPosition | null {
  const [a, b] = roadEndpoints(road)
  const sx = b[0] - a[0], sy = b[1] - a[1]
  const denom = dirX * sy - dirY * sx
  if (Math.abs(denom) < 1e-4) return null
  const qpx = a[0] - origin[0], qpy = a[1] - origin[1]
  const t = (qpx * sy - qpy * sx) / denom
  const u = (qpx * dirY - qpy * dirX) / denom
  if (u < -1e-4 || u > 1 + 1e-4 || Math.abs(t) < 0.5) return null
  const px = roadRoundCoord(origin[0] + t * dirX)
  const py = roadRoundCoord(origin[1] + t * dirY)
  if (Math.hypot(px - nearPoint[0], py - nearPoint[1]) > maxDrift) return null
  return [px, py]
}

/** Drag a centreline between nodes; preview never splits or commits the document. */
export class RoadTool extends ToolController {
  readonly tool = 'module' as const
  private shown=(segment:RoadSegment):boolean=>this.ctx.scene()?.isModuleVisible?.(segment.sourceId)??true
  previewDelete(info:PointerInfo,pickedId:string|null,roadFixture?:RoadFixtureHit):void {
    if(!info.hit)return
    if(roadFixture&&(this.ctx.scene()?.isModuleVisible?.(roadFixture.roadId)??true)) {
      this.ctx.scene()?.setModulePreview(roadFixture.module,true)
      this.ctx.scene()?.setGhost([], 'remove');this.ctx.scene()?.setCursor(null)
      return
    }
    const p:RoadPosition=[info.hit.point?.[0]??info.hit.cell[0],info.hit.point?.[1]??info.hit.cell[1]]
    const segment=roadSegmentAt(getRoadDocument(useStore.getState().station.modules),p,info.hit.cell[2],pickedId??undefined)
    this.ctx.scene()?.setModulePreview(segment&&this.shown(segment)?segment.road:null,true)
    this.ctx.scene()?.setGhost([], 'remove');this.ctx.scene()?.setCursor(null)
  }
  beginDelete(info:PointerInfo,pickedId:string|null,roadFixture?:RoadFixtureHit):void { this.begin(info,pickedId,true,roadFixture) }
  onDown(info:PointerInfo):void { if(info.hit)this.begin(info,this.pickModuleAt(info),info.button===2,info.button===2?this.pickRoadFixtureAt(info):undefined) }
  private begin(info:PointerInfo,pickedId:string|null,remove:boolean,roadFixture?:RoadFixtureHit):void {
    if(!info.hit)return
    info.preventDefault()
    const s=useStore.getState(),picked=s.station.modules.find(m=>m.id===pickedId&&m.type==='road')
    const z=picked?.z??info.hit.cell[2],graph=getRoadDocument(s.station.modules),p:RoadPosition=[info.hit.point?.[0]??info.hit.cell[0],info.hit.point?.[1]??info.hit.cell[1]]
    if(remove&&roadFixture&&(this.ctx.scene()?.isModuleVisible?.(roadFixture.roadId)??true)) {
      this.ctx.drag.current={active:true,road:true,button:info.button,mode:'remove',anchor:[Math.floor(roadFixture.module.x),Math.floor(roadFixture.module.y),z],
        roadFixture,z,shift:false,sx:info.clientX,sy:info.clientY,downTime:performance.now()}
      this.onMove(info)
      return
    }
    // Snapping moves the start point only. Width (Tab) and traffic direction
    // (Shift+Tab) are the player's settings for the road being drawn, so landing on
    // an existing node or body never rewrites them — a branch off a node keeps the
    // width the player chose rather than whichever incident arm the graph listed first.
    const snapQuery:RoadPosition=s.buildAxis?p:[Math.round(p[0]),Math.round(p[1])]
    const snap=roadSnap(graph,snapQuery,z,ROAD_NODE_SNAP_RADIUS,this.shown)
    const lotNode=snapParkingLotNode(s.station.modules,p,z,ROAD_NODE_SNAP_RADIUS,(lot)=>this.ctx.scene()?.isModuleVisible?.(lot.id)??true)
    const roadNodeDist=snap.node?Math.hypot(p[0]-snap.node.x,p[1]-snap.node.y):Infinity
    const lotNodeDist=lotNode?Math.hypot(p[0]-lotNode.x,p[1]-lotNode.y):Infinity
    const start:RoadPosition=lotNode&&lotNodeDist<roadNodeDist
      ? [lotNode.x,lotNode.y]
      : (snap.node||snap.road?snap.point:snapToBuildAxisGrid(p,s.buildAxis))
    const segment=remove?roadSegmentAt(graph,p,z,pickedId??undefined):undefined
    if(remove&&(!segment||!this.shown(segment))){s.setNotice(msg('no_road_to_remove'));return}
    this.ctx.drag.current={active:true,road:true,button:info.button,mode:remove?'remove':'add',anchor:[start[0],start[1],z],roadStart:start,
      roadRemoveId:segment?.road.id,z,shift:false,sx:info.clientX,sy:info.clientY,downTime:performance.now()}
    this.onMove(info)
  }
  onMove(info:PointerInfo):void {
    if(!info.hit)return
    this.ctx.hover.current={cell:info.hit.cell,place:info.hit.place,solid:info.hit.solid,point:[info.hit.point?.[0]??info.hit.cell[0],info.hit.point?.[1]??info.hit.cell[1]]}
    const d=this.ctx.drag.current
    if(d?.road){d.lx=info.clientX;d.ly=info.clientY}
    if(d?.road&&d.mode==='add'){
      const s=useStore.getState(),raw=this.ctx.hover.current.point??[this.ctx.hover.current.cell[0],this.ctx.hover.current.cell[1]]
      const road=this.candidate('road-preview'),count=road?roadLayout(road).width*roadLayout(road).length:1
      const over=this.multiPlace.check(count),scene=this.ctx.scene()
      if(!scene)return
      const key=[...d.roadStart!,Math.round(raw[0]*2),Math.round(raw[1]*2),d.z,s.roadWidth,s.roadDirection,s.roadAutoFixtures,s.roadRoadside,s.moduleRot,s.buildAxis,s.stationEpoch].join(':')
      if(over){
        this.multiPlace.deferRefusal(scene,key,()=>{
          if(this.ctx.drag.current!==d)return
          const cells=road?rectCells([road.x,road.y,road.z],[road.x+road.w-1,road.y+road.d-1,road.z],road.z,false):[]
          this.multiPlace.refuse(this.ctx.scene(),cells,road?.cfg.to?[road.cfg.to[0],road.cfg.to[1],road.z]:d.anchor)
        })
      }else{
        scene.setCursor(road?.cfg.to?[road.cfg.to[0],road.cfg.to[1],road.z]:d.anchor,true)
        if(road&&roadLayout(road).length<=1){this.cancelPreview();this.draw()}
        else this.multiPlace.deferPreview(scene,key,()=>{if(this.ctx.drag.current===d)this.draw()})
      }
    }else this.draw()
    if(!d)this.ctx.showMeasure(info.clientX,info.clientY,msg('road_node_hint'))
  }
  override refreshHover():void {
    const s=useStore.getState()
    if(s.tool==='module'&&s.moduleType==='road'&&this.ctx.hover.current)this.draw()
  }
  private candidate(id:string):Road|null {
    const s=useStore.getState(),d=this.ctx.drag.current,hover=this.ctx.hover.current
    if(!hover)return null
    const z=d?.road?d.z:hover.cell[2],graph=getRoadDocument(s.station.modules)
    const raw:RoadPosition=[hover.point?.[0]??hover.cell[0],hover.point?.[1]??hover.cell[1]]
    const axis=s.buildAxis??0
    const snapQuery:RoadPosition=axis?raw:[Math.round(raw[0]),Math.round(raw[1])]
    const snap=roadSnap(graph,snapQuery,z,ROAD_NODE_SNAP_RADIUS,this.shown)
    const lotVisible=(lot:{id:string})=>this.ctx.scene()?.isModuleVisible?.(lot.id)??true
    const targetLotNode=snapParkingLotNode(s.station.modules,raw,z,ROAD_NODE_SNAP_RADIUS,lotVisible)
    const roadNodeDist=snap.node?Math.hypot(raw[0]-snap.node.x,raw[1]-snap.node.y):Infinity
    const lotNodeDist=targetLotNode?Math.hypot(raw[0]-targetLotNode.x,raw[1]-targetLotNode.y):Infinity
    const defaultPoint=snap.node||snap.road?snap.point:snapToBuildAxisGrid(raw,axis)
    const start=d?.roadStart??defaultPoint
    const totalW=roadTotalWidth(s.roadWidth,s.roadRoadside)
    if(!d?.road) {
      const lotHover=(!snap.node||lotNodeDist<roadNodeDist)?snapRoadHoverToParkingLots(s.station.modules,z,raw,totalW,axis,s.moduleRot):null
      const hoverStart=lotHover?lotHover.point:start
      const hoverRot=lotHover?.hoverRot!==undefined?lotHover.hoverRot:s.moduleRot
      return roadBetween(hoverStart,hoverStart,z,s.roadWidth,s.roadDirection,s.moduleRot>=2,id,s.roadAutoFixtures,s.roadRoadside,axis,hoverRot)
    }
    const target=defaultPoint
    const startIsNode=!![...graph.nodes.values()].find(n=>n.z===z&&Math.hypot(n.x-start[0],n.y-start[1])<0.05)
    const startLotNode=startIsNode?null:snapParkingLotNode(s.station.modules,start,z,0.25,lotVisible)

    // Direct node-to-node snap onto a parking-lot node dot from ANY road or build orientation.
    if(targetLotNode && lotNodeDist<=roadNodeDist && Math.hypot(targetLotNode.x-start[0],targetLotNode.y-start[1])>=1) {
      const dx=targetLotNode.x-start[0],dy=targetLotNode.y-start[1],dLen=Math.hypot(dx,dy)||1
      // Outward direction from the parking lot back toward `start`.
      const outX=-dx/dLen,outY=-dy/dLen
      const endPt=parkingNodeRoadEndpoint(targetLotNode,outX,outY,totalW)
      const startPt=startLotNode?parkingNodeRoadEndpoint(startLotNode,dx/dLen,dy/dLen,totalW):start
      const fdx=endPt[0]-startPt[0],fdy=endPt[1]-startPt[1]
      const cardinal=Math.abs(fdx)<=1e-6||Math.abs(fdy)<=1e-6
      const reverse=cardinal
        ? ((Math.abs(fdx)<=1e-6?fdy<0:fdx<0)!==(s.moduleRot>=2))
        : (s.moduleRot>=2)
      return roadBetween(startPt,endPt,z,s.roadWidth,s.roadDirection,reverse,id,s.roadAutoFixtures,s.roadRoadside,axis,s.moduleRot)
    }

    // Direct node-to-node snap across angles (e.g. connecting a 0° road endpoint to a 25° road endpoint).
    const directNodeConnect=Boolean(
      snap.node
      && Math.hypot(snap.point[0]-start[0],snap.point[1]-start[1])>=1
      && (axis!==0
        || (snap.road && isRoadAngled(snap.road))
        || (startIsNode && Math.hypot(raw[0]-snap.node.x,raw[1]-snap.node.y)<=1.25)
        || !!startLotNode),
    )
    if(directNodeConnect) {
      const dx=snap.point[0]-start[0],dy=snap.point[1]-start[1],dLen=Math.hypot(dx,dy)||1
      const startPt=startLotNode?parkingNodeRoadEndpoint(startLotNode,dx/dLen,dy/dLen,totalW):start
      const fdx=snap.point[0]-startPt[0],fdy=snap.point[1]-startPt[1]
      const cardinal=Math.abs(fdx)<=1e-6||Math.abs(fdy)<=1e-6
      const reverse=cardinal
        ? ((Math.abs(fdx)<=1e-6?fdy<0:fdx<0)!==(s.moduleRot>=2))
        : (s.moduleRot>=2)
      return roadBetween(startPt,snap.point,z,s.roadWidth,s.roadDirection,reverse,id,s.roadAutoFixtures,s.roadRoadside,axis,s.moduleRot)
    }
    if(axis===0) {
      const vertical=Math.abs(target[1]-start[1])>=Math.abs(target[0]-start[0])
      let end:RoadPosition=vertical?[start[0],target[1]]:[target[0],start[1]]
      if(snap.road&&isRoadAngled(snap.road)) {
        const hit=intersectRayWithRoadCenterline(start,vertical?0:1,vertical?1:0,snap.road,snap.point)
        if(hit)end=hit
      }
      if(startLotNode) {
        const dirX=vertical?0:(end[0]>=start[0]?1:-1)
        const dirY=vertical?(end[1]>=start[1]?1:-1):0
        const sPt=parkingNodeRoadEndpoint(startLotNode,dirX,dirY,totalW)
        const ePt:RoadPosition=vertical?[sPt[0],end[1]]:[end[0],sPt[1]]
        const reverse=(vertical?ePt[1]<sPt[1]:ePt[0]<sPt[0])!==(s.moduleRot>=2)
        return roadBetween(sPt,ePt,z,s.roadWidth,s.roadDirection,reverse,id,s.roadAutoFixtures,s.roadRoadside,0,s.moduleRot)
      }
      const startOnRoad=startIsNode||!!roadSegmentAt(graph,start,z)
      const snapped=snapRoadSegmentToParkingLots(s.station.modules,z,start,end,totalW,startOnRoad)
      const reverse=(vertical?snapped.end[1]<snapped.start[1]:snapped.end[0]<snapped.start[0])!==(s.moduleRot>=2)
      return roadBetween(snapped.start,snapped.end,z,s.roadWidth,s.roadDirection,reverse,id,s.roadAutoFixtures,s.roadRoadside,0,s.moduleRot)
    }
    // Constrain drag along the two orthogonal axes of `buildAxis`.
    const rad=(axis*Math.PI)/180,c=Math.cos(rad),sn=Math.sin(rad)
    const ux=c,uy=sn,vx=-sn,vy=c
    const dx=target[0]-start[0],dy=target[1]-start[1]
    const projU=dx*ux+dy*uy,projV=dx*vx+dy*vy
    const useV=Math.abs(projV)>=Math.abs(projU)
    const dirX=useV?vx:ux,dirY=useV?vy:uy
    const rawLen=useV?projV:projU
    const outSign=rawLen>=0?1:-1
    const startPt=startLotNode?parkingNodeRoadEndpoint(startLotNode,dirX*outSign,dirY*outSign,totalW):start
    let end:RoadPosition
    const roadHit=snap.road?intersectRayWithRoadCenterline(startPt,dirX,dirY,snap.road,snap.point):null
    if(roadHit) {
      end=roadHit
    } else {
      const len=Math.round((target[0]-startPt[0])*dirX+(target[1]-startPt[1])*dirY)
      end=[roadRoundCoord(startPt[0]+dirX*len),roadRoundCoord(startPt[1]+dirY*len)]
    }
    const reverse=s.moduleRot>=2
    return roadBetween(startPt,end,z,s.roadWidth,s.roadDirection,reverse,id,s.roadAutoFixtures,s.roadRoadside,axis,s.moduleRot)
  }
  private draw():void {
    const s=useStore.getState(),d=this.ctx.drag.current,scene=this.ctx.scene(),graph=getRoadDocument(s.station.modules)
    if(d?.mode==='remove'&&d.road&&d.roadFixture) {
      scene?.setGhost([], 'remove');scene?.setCursor(null)
      scene?.setModulePreview(d.roadFixture.module,true)
      scene?.setRoadNodePreview?.([])
      return
    }
    let r:Road|undefined
    if(d?.mode==='remove'&&d.road)r=graph.segments.find(segment=>segment.road.id===d.roadRemoveId)?.road
    else r=this.candidate('road-preview')??undefined
    scene?.setGhost([], 'add');scene?.setCursor(null)
    scene?.setModulePreview(r?[r]:null,d?.mode==='remove'||!!(r&&equipmentReason(s.station.cells,s.station.modules,r)))
    const nodeZ=d?.z??this.ctx.hover.current?.cell[2]??0
    const roadHandles=[...graph.nodes.values()].filter(n=>n.z===nodeZ&&n.segments.some(id=>this.shown(graph.byId.get(id)!)))
    const parkingHandles=parkingLotRoadNodes(s.station.modules,nodeZ,(lot)=>this.ctx.scene()?.isModuleVisible?.(lot.id)??true)
    scene?.setRoadNodePreview?.([...roadHandles,...parkingHandles],r?.cfg.from,r?.cfg.to,r?.z)
    if(d?.road&&r) {
      const layout=roadLayout(r)
      const measureW=layout.aligned?r.w:Math.round(layout.width)
      const measureD=layout.aligned?r.d:Math.round(layout.length)
      this.ctx.showMeasure(d.lx??d.sx,d.ly??d.sy,msg('road_measure',measureW,measureD,layout.lanes))
    }
  }
  onUp(info:PointerInfo):void {
    const d=this.ctx.drag.current;if(!d?.road)return
    this.cancelPreview()
    if(info.hit)this.ctx.hover.current={cell:info.hit.cell,place:info.hit.place,solid:info.hit.solid,point:[info.hit.point?.[0]??info.hit.cell[0],info.hit.point?.[1]??info.hit.cell[1]]}
    const s=useStore.getState(),r=this.candidate(nextModuleId(s.station.modules,'road'))
    this.ctx.drag.current=null;this.ctx.clearMeasure();this.ctx.scene()?.setModulePreview(null)
    if(d.mode==='remove') {
      if(d.roadFixture) { this.removeRoadFixtureHit(d.roadFixture); return }
      const graph=getRoadDocument(s.station.modules)
      if(graph.segments.some(segment=>segment.road.id===d.roadRemoveId))s.commit({...s.station,modules:graph.modules.filter(m=>m.id!==d.roadRemoveId)})
      else s.setNotice(msg('no_road_to_remove'))
      return
    }
    if(!r||!r.cfg.from||!r.cfg.to||Math.hypot(r.cfg.to[0]-r.cfg.from[0],r.cfg.to[1]-r.cfg.from[1])<1){s.setNotice(msg('road_nodes_distinct'));return}
    const layout=roadLayout(r),count=layout.width*layout.length
    if(count>MAX_DRAG_CELLS){this.multiPlace.setNotice(true);return}
    this.multiPlace.setNotice(false)
    const why=equipmentReason(s.station.cells,s.station.modules,r)
    if(why)s.setNotice(equipmentRefusalNotice(why))
    else {
      const next = addRoadSegment(s.station, r)
      if (r.cfg.roadside === 'parking') {
        const taken = new Set(next.modules.map((m) => m.id))
        let serial = next.modules.length + 1
        const nextId = () => {
          while (taken.has(`parked-vehicle-${serial}`)) serial++
          const id = `parked-vehicle-${serial++}`
          taken.add(id)
          return id
        }
        const seed = ((Date.now() ^ (r.x * 73856093) ^ (r.y * 19349663)) & 0x7fffffff) || 1
        const parked = planRoadsideParkedVehicles(r, next.modules, getRoadNetwork(next.modules), seed, nextId)
        const check = parked.length
          ? checkModulePlacements(next, parked.map((module) => ({ id: module.id, module, layer: true })))
          : null
        const accepted = check ? parked.filter((m) => !check.refused.has(m.id)) : parked
        s.commit(accepted.length ? { ...next, modules: [...next.modules, ...accepted] } : next)
      } else {
        s.commit(next)
      }
    }
  }
}
