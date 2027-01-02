import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {getRoadNetwork,roadEdgePoint,roadSignal,roadSignalDisplay,nearestRoadJunction,roadLaneSign,roadEdgeMovements,roadJunctionSides,VEHICLE_GREEN_FLASH_SECONDS,PEDESTRIAN_GREEN_FLASH_SECONDS} from '../src/sim/roadNetwork.ts'
import {TRAFFIC_LIGHT_VARIANTS,trafficLightPaletteId,trafficLightSpec,roadApproachTrafficLightVariant} from '../src/sim/trafficLights.ts'
import {RoadTrafficSystem} from '../src/render/scene/systems/RoadTrafficSystem.ts'
import {roadLaneMovements,roadDriverLaneOrder} from '../src/sim/roadLaneMovements.ts'
import {roadHash,roadLayout,roadPoint} from '../src/sim/roads.ts'
import {roadArrowMarking} from '../src/render/models/pieces/RoadArrowMarking.ts'
import {RoadTraffic, roadFollowGap} from '../src/sim/roadTraffic.ts'
import {ROAD_TRAFFIC_CAPACITY,ROAD_FOLLOW_GAP} from '../src/sim/constants.ts'
import {TrafficLightModel} from '../src/render/models/pieces/TrafficLightModel.ts'
import {RoadModel} from '../src/render/models/pieces/RoadModel.ts'
import {createModule,addEquipment,toState} from '../src/build/model.ts'
import {emptyStation} from '../src/data/reference-station.ts'
import {serialize,parse} from '../src/persistence/save.ts'
import {equipmentReason} from '../src/sim/placement.ts'
const a={id:'a',type:'road',x:0,y:-40,z:0,rot:0,w:6,d:86,cfg:{direction:'two-way'}}
const b={...a,id:'b',x:-40,y:0,w:86,d:6,rot:1}

test('crossroads derive directed lanes, continuous turn connectors and boundary-only entries',()=>{
  const n=getRoadNetwork([a,b])
  assert.equal(n.junctions.length,1);assert.equal(n.entries.length,4)
  const turns=n.edges.filter(e=>e.control)
  assert.equal(turns.length,8)
  for(const e of n.edges) for(const next of e.next) assert.deepEqual(e.end,n.edges[next].start)
  for(const e of turns) {
    const p=roadEdgePoint(e,.5)
    assert.ok(p[0]>=0&&p[0]<=6&&p[1]>=0&&p[1]<=6)
    assert.equal(e.next.length,1)
  }
  const t=getRoadNetwork([a,{...b,w:46}])
  assert.equal(t.entries.length,3)
  const halfT=getRoadNetwork([a,{...b,w:43}])
  assert.equal(halfT.entries.length,3)
  const entry=halfT.edges[halfT.entries.find(i=>halfT.edges[i].road.id==='b')]
  assert.equal(entry.next.length,2,'a T ending at the centre can turn into either receiving direction')
  assert.equal(getRoadNetwork([a,{...b,z:4}]).junctions.length,0)
  const clustered=getRoadNetwork([a,b,{...b,id:'c',y:5}])
  assert.equal(clustered.junctions.length,1,'touching crossing rectangles share one reservation and signal phase')
  for(const e of clustered.edges)for(const next of e.next)assert.deepEqual(e.end,clustered.edges[next].start)
  const one=getRoadNetwork([{...a,cfg:{direction:'one-way'}},b])
  assert.ok(one.edges.filter(e=>e.road.id==='a').every(e=>e.sign===1))
})

test('topology cache does no work on repeated reads; parallel seams and duplicate paving share one queue',()=>{
  let scans=0
  const modules=new Proxy([a,b],{get(target,key,receiver){if(key==='filter')scans++;return Reflect.get(target,key,receiver)}})
  const n=getRoadNetwork(modules)
  for(let i=0;i<1000;i++)assert.equal(getRoadNetwork(modules),n)
  assert.equal(scans,1,'no document filtering or pair search per frame')
  assert.equal(getRoadNetwork([...modules]),n,'decor edits preserve traffic topology and live cars')
  getRoadNetwork([{...a,id:'thumbnail'}])
  assert.equal(getRoadNetwork([...modules]),n,'a palette thumbnail cannot evict the live topology')
  assert.notEqual(getRoadNetwork([a,{...b,w:90}]),n)
  const joined=getRoadNetwork([{...a,d:40},{...a,id:'extension',y:0,d:46},a])
  assert.equal(joined.edges.length,2);assert.equal(joined.entries.length,2)
  assert.ok(joined.edges.every(e=>e.length===86))
  for(let i=0;i<9;i++)getRoadNetwork([{...a,id:`cache-${i}`}])
  assert.notEqual(getRoadNetwork([...modules]),n,'strong topology history is bounded and evicts old entries')
  assert.equal(getRoadNetwork(modules),n,'immutable document caches retain their own live topology')
})

test('signals give a four-lane road 20 seconds and a one-lane road the 8-second minimum',()=>{
  const j=getRoadNetwork([{...a,w:12},{...b,d:3,cfg:{direction:'one-way'}}]).junctions[0]
  const offset=roadHash(j.id)%28
  for(const start of [-44,0,44]) {
    const phases=[...Array(44)].map((_,local)=>{
      const time=start+local-offset
      return [roadSignal(j,true,time),roadSignal(j,false,time)]
    })
    assert.deepEqual(phases,[
      ...Array(20).fill(['green','red']),...Array(3).fill(['amber','red']),...Array(5).fill(['red','red']),
      ...Array(8).fill(['red','green']),...Array(3).fill(['red','amber']),...Array(5).fill(['red','red']),
    ])
  }
})

test('metered arrivals let every green clear its queue at a mixed-width T and crossroads',()=>{
  const main={...a,y:-140,d:280,w:12,cfg:{direction:'one-way'}}
  for(const side of [{...b,x:-100,w:106},{...b,x:-100,w:210}]) {
    const network=getRoadNetwork([main,side]), junction=network.junctions[0]
    const traffic=new RoadTraffic(network,42)
    const approaches=new Set(network.edges.filter(e=>e.junction<0&&e.next.some(i=>network.edges[i].junction>=0)))
    let crossings=0
    traffic.advance(0)
    for(let tick=1;tick<=12000;tick++) {
      const time=tick/10
      traffic.advance(time)
      const stopped=traffic.cars.filter(c=>approaches.has(network.edges[c.edge])&&c.edge===c.previousEdge&&c.distance===c.previousDistance)
      assert.ok(stopped.length<=7,'only a short queue forms while the crossing works through arrivals')
      for(const axis of [true,false]) {
        if(roadSignal(junction,axis,time)==='amber'&&roadSignal(junction,axis,(tick-1)/10)==='green') {
          assert.ok(stopped.every(c=>network.edges[c.edge].axis!==axis),`queue left at the end of green at ${time}s`)
        }
      }
      crossings+=traffic.cars.filter(c=>network.edges[c.edge].junction>=0&&c.edge!==c.previousEdge).length
    }
    assert.ok(crossings>100,'traffic keeps flowing through the junction')
  }
})

test('seeded network traffic turns, queues without overlap, reserves each junction and stays bounded',()=>{
  const n=getRoadNetwork([a,b]),traffic=new RoadTraffic(n,42),other=new RoadTraffic(n,42)
  let turns=0,waits=0
  traffic.advance(0);other.advance(0)
  for(let tick=1;tick<=2400;tick++) {
    const old=new Map(traffic.cars.map(c=>[c.id,[c.edge,c.distance]]))
    traffic.advance(tick/10);other.advance(tick/10)
    assert.deepEqual(traffic.cars,other.cars)
    assert.ok(traffic.cars.length<=ROAD_TRAFFIC_CAPACITY)
    const junctionCars=traffic.cars.filter(c=>n.edges[c.edge].junction>=0)
    assert.ok(junctionCars.length<=1,'conflicting turns never share the crossing')
    turns+=junctionCars.filter(c=>n.edges[c.edge].control).length
    for(const c of traffic.cars) {
      const before=old.get(c.id)
      if(before&&before[0]===c.edge&&before[1]===c.distance)waits++
    }
    for(let edge=0;edge<n.edges.length;edge++) {
      const cars=traffic.cars.filter(c=>c.edge===edge).sort((x,y)=>x.distance-y.distance)
      for(let i=1;i<cars.length;i++) assert.ok(cars[i].distance-cars[i-1].distance>=(cars[i].size+cars[i-1].size)/2+roadFollowGap(cars[i],cars[i-1])-1e-6,'same-lane bodies retain a following gap')
    }
  }
  assert.ok(turns>0);assert.ok(waits>0)
  const paused=structuredClone(traffic.cars);traffic.advance(240);assert.deepEqual(traffic.cars,paused)
  traffic.advance(1000000);assert.ok(traffic.cars.length<=ROAD_TRAFFIC_CAPACITY)
  traffic.advance(0);other.advance(0);assert.deepEqual(traffic.cars,other.cars)
  const saturated=new RoadTraffic(getRoadNetwork([{...a,w:120,d:2000}]),42)
  saturated.advance(0);assert.equal(saturated.cars.length,ROAD_TRAFFIC_CAPACITY,`a large road cannot grow instance or simulation work beyond ${ROAD_TRAFFIC_CAPACITY} cars`)
  saturated.advance(1);assert.ok(saturated.cars.length<=ROAD_TRAFFIC_CAPACITY)
})

test('bike-lane crossroads route bikes across green without locking motor junctions', () => {
  const ns = { id: 'ns', type: 'road', x: 0, y: -40, z: 0, rot: 0, w: 10, d: 90, cfg: { direction: 'two-way', roadside: 'bike-lane' } }
  const ew = { id: 'ew', type: 'road', x: -40, y: 0, z: 0, rot: 1, w: 90, d: 10, cfg: { direction: 'two-way', roadside: 'bike-lane' } }
  const net = getRoadNetwork([ns, ew])
  const bikeConnectors = net.edges.filter(e => e.junction >= 0 && e.laneKind === 'bike')
  const motorConnectors = net.edges.filter(e => e.junction >= 0 && e.laneKind !== 'bike')
  assert.ok(bikeConnectors.length >= 4, 'bike lanes connect across the crossroads')
  assert.ok(motorConnectors.length >= 4, 'motor lanes stay independently connected')
  const traffic = new RoadTraffic(net, 11)
  let bikeCrossed = 0
  for (let tick = 1; tick <= 600; tick++) {
    traffic.advance(tick / 10)
    const motorInJunction = traffic.cars.filter(c => net.edges[c.edge].junction >= 0 && net.edges[c.edge].laneKind !== 'bike')
    assert.ok(motorInJunction.length <= 1, 'exclusive motor junction lock still holds')
    for (const c of traffic.cars) {
      if (net.edges[c.edge].junction >= 0 && net.edges[c.edge].laneKind === 'bike') {
        bikeCrossed++
        assert.equal(c.held, -1, 'bikes never acquire exclusive motor junction locks')
      }
    }
  }
  assert.ok(bikeCrossed > 0, 'bike-lane riders cross the intersection on green')
})

test('road junctions generate roadside poles and zebra ink; traffic-light decor places, saves and picks',()=>{
  const white=new THREE.MeshStandardMaterial({color:'white'}),darkSteel=new THREE.MeshStandardMaterial(),steel=darkSteel,black=darkSteel,ledGreen=darkSteel
  const mats={white,darkSteel,steel,black,ledGreen},owned=[]
  const ctx={data:{modules:[a,b]},mats,owned}
  const g=new RoadModel(ctx).build(a)
  assert.equal(g.userData.roadSignals.length,2)
  assert.ok(g.children.some(o=>o.name==='road-crosswalk'))
  for(const light of g.children.filter(o=>o.name==='road-traffic-light')) assert.ok(light.position.x<0||light.position.x>6,'pole stands beside pavement')
  const mod=createModule('traffic-light',10,10,0,'light')
  assert.equal(equipmentReason([],[],mod),'')
  const model=new TrafficLightModel(ctx).build(mod),box=new THREE.Box3().setFromObject(model)
  assert.ok(box.max.z-box.min.z>=3.45&&box.max.z-box.min.z<=3.51)
  const state=addEquipment(toState(emptyStation()),mod),saved=parse(serialize(state))
  assert.ok(saved.ok);assert.equal(saved.state.modules[0].type,'traffic-light')
  for(const root of [g,model])root.traverse(o=>o.geometry?.dispose())
  for(const m of new Set([...Object.values(mats),...owned]))m.dispose()
})

test('generated signal lenses face every incoming approach in all four road rotations',()=>{
  const darkSteel=new THREE.MeshStandardMaterial(),white=new THREE.MeshStandardMaterial()
  const mats={white,darkSteel,steel:darkSteel,black:darkSteel,ledGreen:darkSteel},owned=[]
  for(let rot=0;rot<4;rot++) {
    const vertical=rot%2===0
    const main={...a,id:'main',rot,x:vertical?0:-40,y:vertical?-40:0,w:vertical?6:86,d:vertical?86:6}
    const cross={...b,id:'cross',rot:vertical?1:0,x:vertical?-40:0,y:vertical?0:-40,w:vertical?86:6,d:vertical?6:86}
    const modules=[main,cross],network=getRoadNetwork(modules),expected=[]
    const seen=new Set()
    for(const edge of network.edges) {
      if(edge.junction>=0)continue
      const connector=edge.next.map(i=>network.edges[i]).find(next=>next.junction>=0)
      if(!connector)continue
      const key=`${connector.junction}:${edge.axis}:${edge.sign}`
      if(seen.has(key))continue
      seen.add(key)
      expected.push(edge.axis?new THREE.Vector3(0,-edge.sign,0):new THREE.Vector3(-edge.sign,0,0))
    }
    const actual=modules.flatMap(road=>new RoadModel({data:{modules},mats,owned}).build(road).children
      .filter(o=>o.name==='road-traffic-light')
      .map(light=>new THREE.Vector3(0,-1,0).applyQuaternion(light.quaternion)))
    assert.equal(actual.length,expected.length,`rotation ${rot}: one signal per incoming approach`)
    const remaining=[...actual]
    for(const direction of expected) {
      const index=remaining.findIndex(v=>v.distanceTo(direction)<1e-6)
      assert.notEqual(index,-1,`rotation ${rot}: signal faces ${direction.toArray()}`)
      remaining.splice(index,1)
    }
  }
  for(const m of new Set([white,darkSteel,...owned]))m.dispose()
})

test('a bus spanning short road links retains and releases every junction reservation',()=>{
  const n=getRoadNetwork([a,b,{...b,id:'nearby-crossing',y:12}]),traffic=new RoadTraffic(n,42)
  traffic.advance(0)
  for(let tick=1;tick<1800;tick++) {
    traffic.advance(tick/10)
    for(const [junction,id] of traffic.locks) {
      const owner=traffic.cars.find(c=>c.id===id)
      assert.ok(owner&&(owner.held===junction||owner.tails.some(t=>t.junction===junction)), 'no orphaned lock when the front enters another junction before the tail clears')
    }
  }
})

test('two-way lanes keep right-hand traffic at all four rotations; one-way half turns reverse',()=>{
  for(let rot=0;rot<4;rot++) {
    const r={...a,rot,w:rot%2?86:12,d:rot%2?12:86},layout=roadLayout(r)
    const centre=roadPoint(r,layout.width/2,layout.length/2)
    for(let lane=0;lane<layout.lanes;lane++) {
      const sign=roadLaneSign(r,lane),p=roadPoint(r,(lane+.5)*layout.laneWidth,layout.length/2)
      const right=layout.acrossX?[sign,0]:[0,-sign]
      assert.ok((p[0]-centre[0])*right[0]+(p[1]-centre[1])*right[1]>0,'each driver occupies the right half of the yellow centreline')
    }
    const one={...r,cfg:{direction:'one-way'}}
    assert.equal(roadLaneSign(one,0),rot>=2?-1:1)
  }
  assert.equal(getRoadNetwork([{...a,d:40,rot:0},{...a,id:'half-turn',y:0,d:46,rot:2}]).edges.length,2,'opposite drawing rotations share a continuous two-way road')
})

test('lane permissions give outer lanes turns, all lanes straight, and share odd T middle lanes',()=>{
  const all=['left','straight','right']
  assert.deepEqual(roadLaneMovements(0,1,all),all)
  assert.deepEqual(roadLaneMovements(0,3,all),['left','straight'])
  assert.deepEqual(roadLaneMovements(1,3,all),['straight'])
  assert.deepEqual(roadLaneMovements(2,3,all),['straight','right'])
  for(let index=0;index<4;index++) assert.deepEqual(roadLaneMovements(index,4,['left','right']),index<2?['left']:['right'])
  assert.deepEqual(roadLaneMovements(1,3,['left','right']),['left','right'])
  for(let index=0;index<3;index++)assert.deepEqual(roadLaneMovements(index,3,['right']),['right'])
})

test('the actual crossing and T connectors enforce the arrows for every incoming lane',()=>{
  for(let rot=0;rot<4;rot++) for(const t of [false,true]) {
    const axis=rot%2===0
    const main={...a,id:'main',rot,x:axis?0:-40,y:axis?-40:0,w:axis?18:(t?40:86),d:axis?(t?40:86):18}
    // A T stem terminates at the near edge of the cross street, with overlap.
    if(t) {if(axis)main.d=49;else main.w=49}
    const cross={...a,id:'cross',rot:axis?1:0,x:axis?-40:0,y:axis?0:-40,w:axis?98:18,d:axis?18:98}
    const network=getRoadNetwork([main,cross])
    const approach=network.edges.filter(e=>e.junction<0&&e.road.id==='main'&&e.sign===1&&e.next.some(n=>network.edges[n].junction>=0))
      .sort((l,r)=>(l.lane-r.lane)*roadDriverLaneOrder(axis,1))
    assert.equal(approach.length,3)
    for(let i=0;i<3;i++) {
      const expected=t?(i===0?['left']:i===1?['left','right']:['right']):(i===0?['left','straight']:i===1?['straight']:['right','straight'])
      assert.deepEqual([...roadEdgeMovements(network,approach[i])].sort(),[...expected].sort())
    }
  }
})

test('a junction crosses every arm it meets, one-way or two-way, while stop lines and poles stay on arrivals',()=>{
  const white=new THREE.MeshStandardMaterial({color:'white'}),darkSteel=new THREE.MeshStandardMaterial(),mats={white,darkSteel,steel:darkSteel,black:darkSteel,ledGreen:darkSteel},owned=[]
  const crosswalksOf=(modules,id)=>new RoadModel({data:{modules},mats,owned}).build(modules.find(m=>m.id===id)).userData
  const bands=(userData)=>userData.roadCrosswalks.map(c=>+c.along.toFixed(2)).sort((l,r)=>l-r)
  // Eastbound one-way street through x 0..40 with a stem at x 17..23 whose own one-way
  // traffic leaves the junction northward, so no lane of it ever arrives.
  const oneWay=[{id:'main',type:'road',z:0,x:0,y:0,w:40,d:6,rot:1,cfg:{direction:'one-way'}},
    {id:'stem',type:'road',z:0,x:17,y:-40,w:6,d:43,rot:2,cfg:{direction:'one-way'}}]
  const oneWayNetwork=getRoadNetwork(oneWay), arms=roadJunctionSides(oneWayNetwork)
  for(const time of [0,15,30,45]) {
    assert.equal(roadSignal(oneWayNetwork.junctions[0],false,time),'green')
    assert.equal(roadSignal(oneWayNetwork.junctions[0],true,time),'red')
  }
  assert.deepEqual(arms.map(s=>[s.road,s.axis,s.out]).sort(),[['main',false,-1],['main',false,1],['stem',true,-1]]
    .sort(),'a T junction has one crossing per side: both sides of the through street and the stem mouth')
  const main=crosswalksOf(oneWay,'main'),stem=crosswalksOf(oneWay,'stem')
  assert.deepEqual(bands(main),[15.2,24.8],'a one-way street is crossed on both sides of the junction, not only the arriving side')
  assert.deepEqual(bands(stem),[-1.8],'the stem is crossed at its mouth although traffic only leaves by it')
  for(const band of main.roadCrosswalks) {
    assert.equal(band.across,0);assert.equal(band.width,6,'a band spans the whole carriageway')
    assert.ok(band.along<17||band.along>23,'no zebra ink inside the junction')
  }
  assert.equal(main.roadStopLines.length,1,'a stop line still faces the one arriving side')
  assert.equal(main.roadSignals.length,1)
  assert.equal(stem.roadStopLines.length,0,'an arm nothing arrives along has no stop line or pole')
  assert.equal(stem.roadSignals.length,0)
  // The two-way crossroads keeps the same crossing set it always had: one band per side.
  const twoWay=[{...oneWay[0],cfg:{direction:'two-way'}},{...oneWay[1],y:-40,d:80,rot:0,cfg:{direction:'two-way'}}]
  assert.deepEqual(bands(crosswalksOf(twoWay,'main')),[15.2,24.8])
  assert.deepEqual(bands(crosswalksOf(twoWay,'stem')),[-1.8,7.8])
  assert.equal(crosswalksOf(twoWay,'main').roadStopLines.length,2)
  assert.equal(crosswalksOf(twoWay,'stem').roadSignals.length,2)
  // A shared node between two widths of one street is a lane merge, not an intersection.
  const merge=[{id:'narrow',type:'road',z:0,x:0,y:0,w:20,d:6,rot:1,cfg:{direction:'one-way'}},
    {id:'wide',type:'road',z:0,x:20,y:0,w:20,d:12,rot:1,cfg:{direction:'one-way'}}]
  assert.ok(getRoadNetwork(merge).junctions.every(j=>j.uncontrolled))
  assert.equal(crosswalksOf(merge,'narrow').roadCrosswalks.length,0)
  assert.equal(crosswalksOf(merge,'wide').roadCrosswalks.length,0)
  for(const material of new Set([white,darkSteel,...owned]))material.dispose()
})

test('preview arrows show each lane direction without rebuilding topology; stop lines cover incoming halves only',()=>{
  const white=new THREE.MeshStandardMaterial({color:'white'}),darkSteel=new THREE.MeshStandardMaterial(),mats={white,darkSteel,steel:darkSteel,black:darkSteel,ledGreen:darkSteel},owned=[]
  for(let rot=0;rot<4;rot++) {
    const axis=rot%2===0,r={...a,id:'main',rot,x:axis?0:-40,y:axis?-40:0,w:axis?12:86,d:axis?86:12}
    const cross={...b,id:'cross',rot:axis?1:0,x:axis?-40:0,y:axis?0:-40,w:axis?86:6,d:axis?6:86}
    const modules=[r,cross]
    const model=new RoadModel({data:{modules},mats,owned}).build(r)
    assert.equal(model.userData.roadStopLines.length,2)
    for(const stop of model.userData.roadStopLines) {
      assert.equal(stop.width,6,'each stop line spans two incoming 3 m lanes')
      const offset=stop.across-(axis?r.x:r.y)
      assert.equal(offset,axis?(stop.sign>0?9:3):(stop.sign>0?3:9))
    }
    assert.equal(model.userData.roadArrows.length,4)
    for(const arrow of model.userData.roadArrows)assert.ok(arrow.turns.includes('straight'))
    const noTopology=new Proxy(modules,{get(target,key,receiver){if(key==='filter')throw Error('preview must not prepare topology');return Reflect.get(target,key,receiver)}})
    const preview=new RoadModel({data:{modules:noTopology},mats,owned,preview:true}).build(r)
    assert.equal(preview.userData.roadArrows.length,4)
    for(const arrow of preview.userData.roadArrows)assert.equal(arrow.sign,roadLaneSign(r,arrow.lane))
    for(const root of [model,preview])root.traverse(o=>o.geometry?.dispose())
  }
  const arrow=roadArrowMarking(white,['left','straight','right'],0,0,0,true,1)
  arrow.geometry.computeBoundingBox()
  assert.ok(arrow.geometry.boundingBox.min.x<-1&&arrow.geometry.boundingBox.max.x>1)
  assert.ok(arrow.geometry.boundingBox.max.y>=1.49)
  const normals=arrow.geometry.getAttribute('normal')
  for(let i=0;i<normals.count;i++)assert.ok(normals.getZ(i)>.99,'paint faces upward on every branch')
  arrow.geometry.dispose()
  for(const material of new Set([white,darkSteel,...owned]))material.dispose()
})

test('Chinese vehicle and pedestrian signal displays count down every phase and flash green before transition',()=>{
  const j=getRoadNetwork([{...a,w:12},{...b,d:3,cfg:{direction:'one-way'}}]).junctions[0]
  const offset=roadHash(j.id)%28
  // Vehicle N-S (20 s green, 3 s amber, 5 s clear + 8 s cross green + 3 s cross amber + 5 s clear = 21 s red)
  const sample=(axis,localSec,role='vehicle')=>roadSignalDisplay(j,axis,localSec-offset,role,true)
  assert.deepEqual(sample(true,0.2,'vehicle'),{phase:'green',countdown:20,flashing:false,lit:true})
  assert.deepEqual(sample(true,16.8,'vehicle'),{phase:'green',countdown:4,flashing:false,lit:true})
  assert.deepEqual(sample(true,17.2,'vehicle'),{phase:'green',countdown:3,flashing:true,lit:true})
  assert.deepEqual(sample(true,17.7,'vehicle'),{phase:'green',countdown:3,flashing:true,lit:false})
  assert.deepEqual(sample(true,19.2,'vehicle'),{phase:'green',countdown:1,flashing:true,lit:true})
  assert.deepEqual(sample(true,20.2,'vehicle'),{phase:'amber',countdown:3,flashing:false,lit:true})
  assert.deepEqual(sample(true,22.2,'vehicle'),{phase:'amber',countdown:1,flashing:false,lit:true})
  assert.deepEqual(sample(true,23.2,'vehicle'),{phase:'red',countdown:21,flashing:false,lit:true})
  assert.deepEqual(sample(true,43.2,'vehicle'),{phase:'red',countdown:1,flashing:false,lit:true})
  assert.equal(VEHICLE_GREEN_FLASH_SECONDS,3)
  assert.equal(PEDESTRIAN_GREEN_FLASH_SECONDS,4)
  // Pedestrian signal flashes green for the final 4 s, never shows amber, and turns solid red during vehicle amber + clearance
  assert.deepEqual(sample(true,15.2,'pedestrian'),{phase:'green',countdown:5,flashing:false,lit:true})
  assert.deepEqual(sample(true,16.2,'pedestrian'),{phase:'green',countdown:4,flashing:true,lit:true})
  assert.deepEqual(sample(true,16.7,'pedestrian'),{phase:'green',countdown:4,flashing:true,lit:false})
  assert.deepEqual(sample(true,20.2,'pedestrian'),{phase:'red',countdown:24,flashing:false,lit:true})
  assert.deepEqual(sample(true,43.2,'pedestrian'),{phase:'red',countdown:1,flashing:false,lit:true})
  for(let t=0;t<44;t++) assert.notEqual(sample(true,t+0.2,'pedestrian').phase,'amber')
  // Approach width -> Chinese cantilever arm mapping
  assert.equal(roadApproachTrafficLightVariant(3),'arm-3')
  assert.equal(roadApproachTrafficLightVariant(6),'arm-6')
  assert.equal(roadApproachTrafficLightVariant(9),'arm-9')
  assert.equal(roadApproachTrafficLightVariant(12),'arm-12')
  assert.equal(roadApproachTrafficLightVariant(15),'arm-12')
})

test('all six Chinese traffic light variants build, round-trip, equip intersections with cantilevers and pedestrian poles, and animate live',()=>{
  const white=new THREE.MeshStandardMaterial({color:'white'}),darkSteel=new THREE.MeshStandardMaterial()
  const mats={white,darkSteel,steel:darkSteel,black:darkSteel,ledGreen:darkSteel},owned=[]
  for(const variant of TRAFFIC_LIGHT_VARIANTS) {
    const pid=trafficLightPaletteId(variant)
    const mod=createModule(pid,12,14,0,`tl-${variant}`,0)
    assert.equal(mod.type,'traffic-light')
    assert.equal(mod.cfg.variant,variant==='pole'?undefined:variant)
    assert.equal(equipmentReason([],[],mod),'')
    const built=new TrafficLightModel({data:{modules:[mod]},mats,owned}).build(mod)
    const box=new THREE.Box3().setFromObject(built)
    const spec=trafficLightSpec(variant)
    assert.ok(Math.abs((box.max.z-box.min.z)-spec.height)<0.05,`${variant} height matches ${spec.height}m`)
    if(spec.armLength>0) {
      assert.ok(box.min.x-built.position.x<=-spec.armLength+0.15,`${variant} cantilever extends ${spec.armLength}m over -X`)
    }
    assert.ok(built.userData.standaloneTrafficSignal,`${variant} registers standalone signal metadata`)
    assert.ok(built.userData.standaloneTrafficSignal.countdowns.length>=1,`${variant} carries countdown display mesh`)
    if(variant==='pedestrian') {
      assert.ok(built.userData.standaloneTrafficSignal.pedRed,'pedestrian carries standing red icon')
      assert.ok(built.userData.standaloneTrafficSignal.pedGreen,'pedestrian carries walking green icon')
    } else {
      assert.ok(built.userData.standaloneTrafficSignal.lenses.length>=3,`${variant} carries RGB lenses`)
    }
    const saved=parse(serialize(addEquipment(toState(emptyStation()),mod)))
    assert.ok(saved.ok)
    assert.equal(saved.state.modules[0].cfg.variant,variant==='pole'?undefined:variant)
    built.traverse(o=>o.geometry?.dispose())
  }

  // Wide boulevard crossing (12 m N-S x 6 m E-W): cantilever arms + paired pedestrian signals
  const wideNs={...a,id:'ns12',w:12}, ew6={...b,id:'ew6',d:6}
  const modules=[wideNs,ew6]
  const nsModel=new RoadModel({data:{modules},mats,owned}).build(wideNs)
  assert.equal(nsModel.userData.roadSignals.length,2,'two vehicle approaches on 12 m N-S road')
  assert.equal(nsModel.userData.roadPedestrianSignals.length,4,'paired pedestrian lights on both crosswalk sides')
  assert.ok(nsModel.userData.roadPedestrianSignals.every(s=>s.role==='pedestrian'&&s.axis===false&&s.pedRed&&s.pedGreen&&s.countdowns.length===1))
  const vehLights=nsModel.children.filter(o=>o.name==='road-traffic-light')
  assert.equal(vehLights.length,2)
  for(const vl of vehLights) {
    const box=new THREE.Box3().setFromObject(vl)
    assert.ok(box.max.z-box.min.z>6.0,'6 m two-lane approach spawns cantilever gantry (> 6 m tall)')
    assert.equal(vl.userData.standaloneTrafficSignal,undefined,'road signal is not double-registered as standalone')
  }

  // Live RoadTrafficSystem animates standalone traffic lights even with zero roads, and syncs near controlled junctions
  const standalonePole=createModule('traffic-light-arm-6',2,2,0,'st-arm6',0)
  const standalonePed=createModule('traffic-light-pedestrian',3,2,0,'st-ped',1)
  const poleGroup=new TrafficLightModel({data:{modules:[standalonePole]},mats,owned}).build(standalonePole)
  const pedGroup=new TrafficLightModel({data:{modules:[standalonePed]},mats,owned}).build(standalonePed)
  const scene=new THREE.Scene()
  const trafficSys=new RoadTrafficSystem({
    scene,stationData:{modules:[standalonePole,standalonePed],seed:7},
    lastStateTime:0,stateIntervalMs:1000,activeZ:0,ghost:false,hideGround:false,cutaway:false,
  })
  const roots=new Set([poleGroup,pedGroup])
  trafficSys.setSimTime(0.2);trafficSys.update(1000,roots)
  const lenses=poleGroup.userData.standaloneTrafficSignal.lenses
  const greenMatAt0=lenses.find(l=>l.name.startsWith('traffic-lens-2')).material
  const redMatAt0=lenses.find(l=>l.name.startsWith('traffic-lens-0')).material
  assert.notEqual(greenMatAt0,redMatAt0,'standalone arm-6 lights green at t=0.2s while red stays unlit')
  trafficSys.setSimTime(10.7);trafficSys.update(1000,roots) // 12 s green -> t=10.7s is flashing-green OFF half-second
  assert.equal(lenses.find(l=>l.name.startsWith('traffic-lens-2')).material,redMatAt0,'flashing green blinks off on second half-second')
  trafficSys.setSimTime(13.2);trafficSys.update(1000,roots) // amber phase
  assert.notEqual(lenses.find(l=>l.name.startsWith('traffic-lens-1')).material,redMatAt0,'amber lens lights during amber phase')
  // Nearest controlled junction lookup
  const near=nearestRoadJunction(getRoadNetwork(modules),10,10,0)
  assert.ok(near,'controlled junction within 24 m is found')
  assert.equal(nearestRoadJunction(getRoadNetwork(modules),100,100,0),null,'far junction beyond 24 m returns null')

  trafficSys.dispose()
  for(const root of [nsModel,poleGroup,pedGroup])root.traverse(o=>o.geometry?.dispose())
  for(const material of new Set([white,darkSteel,...owned]))material.dispose()
})
