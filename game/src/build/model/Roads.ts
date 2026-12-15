import type { StationState } from './State.ts'
import type { Road } from '../../sim/roads.ts'
import type { Module } from '../../sim/types.ts'
import { getRoadDocument, roadSegmentAt, type RoadPosition } from '../../sim/roadDocument.ts'

/** One undoable edit materialises segment splits, including legacy road strokes. */
export function addRoadSegment(state:StationState,road:Road):StationState {
  return {...state,modules:getRoadDocument([...state.modules,road]).modules}
}
export function removeRoadSegment(state:StationState,point:RoadPosition,z:number,sourceId?:string):StationState {
  const graph=getRoadDocument(state.modules),segment=roadSegmentAt(graph,point,z,sourceId)
  if(!segment)return state
  return {...state,modules:graph.modules.filter(m=>m.id!==segment.road.id)}
}
/** Remove one auto-generated roadside fixture (street lamp, vehicle signal, or pedestrian signal) from a road. */
export function removeRoadFixture(state:StationState,roadId:string,fixtureKey:string):StationState {
  if(!roadId||!fixtureKey)return state
  const targetId=state.modules.some(m=>m.type==='road'&&m.id===roadId)
    ? roadId
    : getRoadDocument(state.modules).byId.get(roadId)?.sourceId
  if(!targetId)return state
  let changed=false
  const modules=state.modules.map((m):Module=>{
    if(m.type!=='road'||m.id!==targetId)return m
    if(m.cfg.removedFixtures?.includes(fixtureKey))return m
    changed=true
    const removedFixtures=[...new Set([...(m.cfg.removedFixtures??[]),fixtureKey])].sort()
    return {...m,cfg:{...m.cfg,removedFixtures}}
  })
  return changed?{...state,modules}:state
}
