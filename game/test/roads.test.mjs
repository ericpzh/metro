import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { roadFromDrag, roadLayout, roadInkIntervals, roadContainsPoint, roadMoveClear } from '../src/sim/roads.ts'
import {getRoadNetwork,roadLaneSign,roadEdgePoint} from '../src/sim/roadNetwork.ts'
import {RoadTraffic, roadFollowGap} from '../src/sim/roadTraffic.ts'
import { MOVING_TRAFFIC_VARIANTS, isTwoWheelerVariant } from '../src/sim/parkedVehicles.ts'
import { ROAD_TRAFFIC_SPACING, ROAD_FOLLOW_GAP_BIKE, ROAD_FOLLOW_GAP_MOTOR, ROAD_FOLLOW_GAP_HEAVY, ROAD_FOLLOW_GAP_MIXED } from '../src/sim/constants.ts'
import { equipmentReason, moduleFootprint } from '../src/sim/placement.ts'
import { groundWindow } from '../src/sim/ground.ts'
import { addEquipment, createModule, toState } from '../src/build/model.ts'
import { emptyStation as emptyData } from '../src/data/reference-station.ts'
const emptyStation = () => toState(emptyData())
import { serialize, parse } from '../src/persistence/save.ts'
import { RoadTool } from '../src/app/tools/RoadTool.ts'
import { useStore } from '../src/app/store.ts'
import { RoadModel } from '../src/render/models/pieces/RoadModel.ts'
import { buildModule } from '../src/render/models.ts'
import { roadVehicleParts } from '../src/render/models/pieces/RoadVehicleModel.ts'

const road = (w = 6, d = 40, direction = 'two-way') => ({ id: 'road-a', type: 'road', x: 0, y: 0, z: 0, rot: 0, w, d, cfg: { direction } })
test('road widths derive whole lanes, equal opposing directions, and long-axis drags', () => {
  for (const [width, one, two] of [[3,1,0],[5,1,0],[6,2,2],[9,3,2],[12,4,4],[18,6,6]]) {
    assert.equal(roadLayout(road(width,40,'one-way')).lanes, one)
    assert.equal(roadLayout(road(width)).lanes, two)
  }
  const r = roadFromDrag([39,5,0],[0,0,0],2,'one-way','r')
  assert.deepEqual([r.x,r.y,r.w,r.d,r.rot],[0,0,40,6,3])
  assert.equal(roadLayout(r).lanes,2)
})
test('roads share intersections and allow any height with complete supported floor and 4 m headroom', () => {
  const a = road(), cross = {...road(40,6),id:'b',x:-10,y:10,rot:1}
  assert.equal(equipmentReason([], [a], cross),'')
  assert.equal(equipmentReason([],[],{...a,z:-1}),'road-ground')
  assert.equal(equipmentReason([],[],{...a,z:-5}),'road-ground')
  assert.equal(equipmentReason([],[],{...a,z:4}),'road-ground')
  assert.equal(equipmentReason([{x:2,y:2,z:0,fill:'void'}],[],a),'road-ground')
  assert.equal(equipmentReason([],[],road(5)),'road-width')
  const cells = moduleFootprint(a).map(([x,y])=>({x,y,z:4,fill:'solid'}))
  assert.equal(equipmentReason(cells,[],{...a,z:4}),'')
  // Underground B1 (z = -5): complete floor with 4 m clear headroom below untouched z = 0 street.
  const b1Cells = moduleFootprint(a).map(([x,y])=>({x,y,z:-5,fill:'solid'}))
  assert.equal(equipmentReason(b1Cells,[],{...a,z:-5}),'')
  assert.equal(equipmentReason([...b1Cells,{x:3,y:3,z:-2,fill:'solid'}],[],{...a,z:-5}),'occupied')
  // Shallow underground (z = -2): untouched virtual street at z = 0 blocks 4 m headroom until dug out.
  const shallowCells = moduleFootprint(a).map(([x,y])=>({x,y,z:-2,fill:'solid'}))
  assert.equal(equipmentReason(shallowCells,[],{...a,z:-2}),'occupied')
  const dugStreet = moduleFootprint(a).map(([x,y])=>({x,y,z:0,fill:'void'}))
  assert.equal(equipmentReason([...shallowCells,...dugStreet],[],{...a,z:-2}),'')
  assert.equal(equipmentReason([{x:3,y:3,z:1,fill:'solid'}],[],a),'occupied')
  assert.ok(groundWindow([], [a]).y1 >= 39)
})
test('crossings and T junctions remove all lane and edge ink only on the shared plane', () => {
  const a = road(), cross = {...road(40,6),id:'b',x:-10,y:10,rot:1}
  for (const offset of [.16,2.87,3.13,5.84]) assert.deepEqual(roadInkIntervals(a,[a,cross],offset),[[0,10],[16,40]])
  assert.deepEqual(roadInkIntervals(a,[{...cross,z:4}],3),[[0,40]])
  const t = {...cross,x:3,w:20}
  assert.deepEqual(roadInkIntervals(a,[t],.16),[[0,40]])
  assert.deepEqual(roadInkIntervals(a,[t],5.84),[[0,10],[16,40]])
})
test('ambient traffic is seeded, follows lane directions, stays inside its road and uses the realistic urban vehicle mix', () => {
  const a=road(12,120),kinds=new Set(),variants=new Set(),counts={car:0,bus:0,scooter:0},candidates=1200,n=getRoadNetwork([a])
  for(let lane=0;lane<4;lane++)assert.equal(roadLaneSign(a,lane),lane<2?-1:1)
  for(let seed=0;seed<50;seed++) {
    const traffic=new RoadTraffic(n,seed),same=new RoadTraffic(n,seed)
    traffic.advance(100);same.advance(100);assert.deepEqual(traffic.cars,same.cars)
    for(const c of traffic.cars) {
      kinds.add(c.kind);variants.add(c.variant);counts[c.kind]++
      const e=n.edges[c.edge],[x,y]=roadEdgePoint(e,c.distance/e.length)
      assert.ok(x>=0&&x<=12);assert.ok(y>=c.size/2&&y<=120-c.size/2)
      if (c.kind === 'scooter') {
        assert.equal(e.outerLane, true, 'mixed-road scooters stay on the outer curbside lane')
        assert.equal(c.lateralOffset, 0.72, 'mixed-road scooters hug the right curb')
      } else {
        assert.equal(c.lateralOffset, 0, 'motor vehicles travel centered in their lane')
      }
    }
  }
  assert.equal(kinds.size,3)
  assert.ok(variants.size >= 20, `diverse Blender fleet spawns in traffic (${variants.size}/${MOVING_TRAFFIC_VARIANTS.length})`)
  const spawned=counts.car+counts.bus+counts.scooter
  assert.ok(spawned/candidates >= .45 && spawned/candidates <= .55)
  assert.ok(counts.car/spawned >= .72 && counts.car/spawned <= .88, `passenger+commercial share (${(counts.car/spawned).toFixed(3)})`)
  assert.ok(counts.bus/spawned >= .08 && counts.bus/spawned <= .16, `city bus share (${(counts.bus/spawned).toFixed(3)})`)
  assert.ok(counts.scooter/spawned >= .04 && counts.scooter/spawned <= .13, `curbside two-wheeler share (${(counts.scooter/spawned).toFixed(3)})`)
  for(const kind of kinds) {
    const parts = roadVehicleParts(kind)
    const bounds = new THREE.Box3()
    for(const part of parts) { part.geometry.computeBoundingBox(); bounds.union(part.geometry.boundingBox); part.geometry.dispose();part.material.dispose() }
    assert.ok(bounds.max.z > 1.4 && bounds.max.y-bounds.min.y > 1.5,kind)
  }
})

test('bike-lane roads separate two-wheelers onto tight shoulder lanes and respect road/lane role weights', () => {
  // 1. Dedicated bike-lane road (12 m carriage + 2×2 m bike shoulders = 16 m total)
  const bikeRoad = { id: 'bike-ave', type: 'road', x: 0, y: 0, z: 0, rot: 0, w: 16, d: 120, cfg: { direction: 'two-way', roadside: 'bike-lane' } }
  const net = getRoadNetwork([bikeRoad])
  const bikeEdges = net.edges.filter(e => e.laneKind === 'bike')
  const motorEdges = net.edges.filter(e => e.laneKind !== 'bike')
  assert.equal(bikeEdges.length, 2, 'roadside bike-lane emits 2 shoulder bike edges')
  assert.equal(motorEdges.length, 4, '12 m carriageway keeps 4 motor lanes')

  let bikeCount = 0, mopedCount = 0, bicycleCount = 0, motorScooters = 0, minBikeGap = Infinity, sideBySidePairs = 0
  for (let seed = 0; seed < 30; seed++) {
    const traffic = new RoadTraffic(net, seed)
    traffic.advance(60)
    traffic.advance(75)
    for (const c of traffic.cars) {
      const e = net.edges[c.edge]
      if (e.laneKind === 'bike') {
        bikeCount++
        assert.equal(c.kind, 'scooter', 'bike lane carries only two-wheelers')
        assert.ok(isTwoWheelerVariant(c.variant))
        assert.ok(c.variant.endsWith('-rider'), 'moving two-wheelers always use rider models')
        assert.ok(c.subStream === 0 || c.subStream === 1, 'bike-lane rider belongs to sub-stream 0 or 1')
        assert.ok(Math.abs(c.lateralOffset) >= 0.39 && Math.abs(c.lateralOffset) <= 0.49, `staggered inside 2 m shoulder (${c.lateralOffset})`)
        if (c.variant.startsWith('moped')) mopedCount++
        else bicycleCount++
      } else if (c.kind === 'scooter') {
        motorScooters++
      }
    }
    for (let edgeIdx = 0; edgeIdx < net.edges.length; edgeIdx++) {
      const isBikeEdge = net.edges[edgeIdx].laneKind === 'bike'
      const edgeCars = traffic.cars.filter(c => c.edge === edgeIdx)
      const streams = isBikeEdge ? [0, 1] : [0]
      for (const stream of streams) {
        const cars = edgeCars.filter(c => !isBikeEdge || c.subStream === stream).sort((a, b) => a.distance - b.distance)
        for (let i = 1; i < cars.length; i++) {
          const clearance = cars[i].distance - cars[i - 1].distance - (cars[i].size + cars[i - 1].size) / 2
          const expectedGap = roadFollowGap(cars[i], cars[i - 1])
          assert.ok(clearance >= expectedGap - 1e-6, `clearance ${clearance.toFixed(3)} >= ${expectedGap}`)
          if (isBikeEdge) minBikeGap = Math.min(minBikeGap, clearance)
        }
      }
      if (isBikeEdge) {
        const s0 = edgeCars.filter(c => c.subStream === 0)
        const s1 = edgeCars.filter(c => c.subStream === 1)
        for (const a of s0) for (const b of s1) {
          if (Math.abs(a.distance - b.distance) < (a.size + b.size) / 2) {
            sideBySidePairs++
            assert.ok(Math.abs(a.lateralOffset - b.lateralOffset) >= 0.78 - 1e-6,
              `side-by-side riders keep safe handlebar clearance (${Math.abs(a.lateralOffset - b.lateralOffset).toFixed(3)} m)`)
          }
        }
      }
    }
  }
  assert.equal(motorScooters, 0, 'motor lanes on a bike-lane road spawn 0 scooters')
  assert.ok(bikeCount > 300, `tight bike-lane spacing spawns dense two-wheeler stream (${bikeCount})`)
  assert.ok(sideBySidePairs > 0, `bikes & mopeds ride side-by-side 2-abreast inside the 2 m bike lane (${sideBySidePairs} pairs)`)
  assert.ok(mopedCount / bikeCount > 0.5 && mopedCount / bikeCount < 0.74, `moped share ~62% (${(mopedCount / bikeCount).toFixed(2)})`)
  assert.ok(bicycleCount / bikeCount > 0.26 && bicycleCount / bikeCount < 0.5, `bicycle share ~38% (${(bicycleCount / bikeCount).toFixed(2)})`)
  assert.ok(minBikeGap < ROAD_FOLLOW_GAP_MOTOR, `bikes ride closer than car separation (min gap ${minBikeGap.toFixed(2)} m)`)
  assert.equal(roadFollowGap({ kind: 'scooter', variant: 'moped-rider' }, { kind: 'scooter', variant: 'bicycle-rider' }), ROAD_FOLLOW_GAP_BIKE)
  assert.equal(roadFollowGap({ kind: 'car', variant: 'sedan' }, { kind: 'scooter', variant: 'moped-rider' }), ROAD_FOLLOW_GAP_MIXED)
  assert.equal(roadFollowGap({ kind: 'car', variant: 'sedan' }, { kind: 'car', variant: 'suv' }), ROAD_FOLLOW_GAP_MOTOR)
  assert.equal(roadFollowGap({ kind: 'bus', variant: 'bus-orange' }, { kind: 'car', variant: 'sedan' }), ROAD_FOLLOW_GAP_HEAVY)

  // 2. Narrow 3 m 1-lane street: 0 heavy trucks (flatbed/mixer), <= 8% buses
  const narrow = road(3, 120, 'one-way')
  const narrowNet = getRoadNetwork([narrow])
  let narrowTotal = 0, narrowHeavy = 0, narrowBus = 0
  for (let seed = 0; seed < 80; seed++) {
    const t = new RoadTraffic(narrowNet, seed)
    t.advance(80)
    for (const c of t.cars) {
      narrowTotal++
      if (c.variant === 'mixer' || c.variant.startsWith('flatbed')) narrowHeavy++
      if (c.kind === 'bus') narrowBus++
    }
  }
  assert.equal(narrowHeavy, 0, 'narrow 3 m 1-lane street spawns 0 heavy trucks')
  assert.ok(narrowBus / narrowTotal <= 0.09, `narrow street keeps bus share low (${(narrowBus / narrowTotal).toFixed(3)})`)

  // 3. Wide 18 m two-way arterial (3 lanes/dir): innermost fast lane spawns 0 buses and 0 mixers
  const wide = road(18, 120, 'two-way')
  const wideNet = getRoadNetwork([wide])
  let fastCars = 0, fastBusOrMixer = 0
  for (let seed = 0; seed < 60; seed++) {
    const t = new RoadTraffic(wideNet, seed)
    t.advance(80)
    for (const c of t.cars) {
      const e = wideNet.edges[c.edge]
      if (!e.innerFastLane) continue
      fastCars++
      if (c.kind === 'bus' || c.variant === 'mixer') fastBusOrMixer++
    }
  }
  assert.ok(fastCars > 50)
  assert.equal(fastBusOrMixer, 0, 'innermost fast lane of 3+ lane arterial spawns 0 buses and 0 mixers')
})
test('road model emits textured asphalt, GB 5768.3 markings, curbs, wear, patches and utility covers; saved geometry round trips', () => {
  const a = road(12), white = new THREE.MeshStandardMaterial({color:0xffffff}),owned=[]
  const model = new RoadModel({data:{modules:[a]},mats:{white},owned}).build(a)
  assert.ok(model.children.length>5)
  const yellowMesh = model.children.find(m=>m.material.color.getHex()===0xf7c83c)
  assert.ok(yellowMesh, 'four-lane two-way road emits double solid yellow centreline')
  assert.equal(yellowMesh.geometry.index.count / 3, 4, 'double solid yellow emits two parallel bars (4 tris)')
  assert.ok(model.children.some(m=>m.name==='road-curb'), 'granite curbstones present')
  assert.ok(model.children.some(m=>m.name==='road-wheel-wear'), 'wheel-track wear present')
  assert.ok(model.children.some(m=>m.name==='road-drain-grates'), 'roadside storm drain grates present')
  model.traverse(o => { if (o.isMesh && o.geometry) o.geometry.dispose() })
  for(const material of owned) material.dispose()
  white.dispose()
  const state = addEquipment(emptyStation(),a)
  const result = parse(serialize(state))
  assert.ok(result.ok)
  // A five-metre document stamps its grid on every module on the way in.
  assert.deepEqual(result.state.modules.find(m=>m.id===a.id),toState(state).modules.find(m=>m.id===a.id))
})
test('road auto-populates curbside street lamps and standalone street-lamp builds and round-trips', () => {
  const mat = (hex) => new THREE.MeshStandardMaterial({ color: hex })
  const mats = {
    white: mat(0xffffff),
    steel: mat(0xb7bdc4),
    darkSteel: mat(0x3c434c),
    black: mat(0x1b1e24),
    streetLampPole: mat(0xe4e8ee),
    streetLampHousing: mat(0x282d35),
    lightDiffuser: mat(0xfff8e8),
  }
  const a = road(12, 40)
  const owned = []
  const model = new RoadModel({ data: { modules: [a] }, mats, owned }).build(a)
  assert.ok(model.userData.roadStreetLamps.length >= 2, '40 m arterial road auto-populates curbside street lamps')
  const lampGroups = model.children.filter(c => c.name === 'road-street-lamp')
  assert.equal(lampGroups.length, model.userData.roadStreetLamps.length)
  for (const lp of model.userData.roadStreetLamps) {
    assert.ok(lp.rot === 1 || lp.rot === 3, 'N-S road curbside lamps face inward toward carriageway')
  }
  model.traverse(o => { if (o.isMesh && o.geometry) o.geometry.dispose() })
  for (const material of owned) material.dispose()

  const lampMod = createModule('street-lamp', 3, 4, 0, 'lamp-1', 1)
  assert.equal(lampMod.type, 'street-lamp')
  const lampOwned = []
  const lampObj = buildModule(lampMod, { data: { modules: [lampMod] }, mats, owned: lampOwned })
  assert.ok(lampObj, 'standalone street-lamp builds')
  const bounds = new THREE.Box3().setFromObject(lampObj)
  assert.ok(bounds.max.z - bounds.min.z > 6.5, 'street lamp reaches ~7 m tall')
  lampObj.traverse(o => { if (o.isMesh && o.geometry) o.geometry.dispose() })
  for (const material of lampOwned) material.dispose()
  for (const m of Object.values(mats)) m.dispose()
})
test('road gesture previews without commits, uses one press pick, commits once, undoes and erases', () => {
  const state=emptyStation(),drag={current:null},hover={current:null};let picks=0,preview
  const scene={pickModule:()=>{picks++;return null},setGhost(){},setCursor(){},setModulePreview:m=>{preview=m}}
  useStore.setState({station:state,past:[],future:[],tool:'module',moduleType:'road',moduleRot:0,roadDirection:'two-way',roadWidth:6})
  const tool=new RoadTool({scene:()=>scene,pickModule:()=>{picks++;return null},drag,hover,clearMeasure(){},showMeasure(){}})
  const event=(x,y,button=0)=>({clientX:x,clientY:y,button,buttons:button===2?2:1,shiftKey:false,preventDefault(){},hit:{cell:[x,y,0],place:[x,y,1],solid:true}})
  tool.onDown(event(0,0));tool.onMove(event(5,39));tool.multiPlace.flushPreview()
  assert.equal(picks,1)
  assert.equal(useStore.getState().past.length,0)
  assert.equal(preview[0].d,45)
  tool.onUp(event(5,39))
  assert.equal(useStore.getState().past.length,1)
  assert.equal(useStore.getState().station.modules.length,1)
  tool.onDown(event(0,0,2));tool.onUp(event(5,39,2))
  assert.equal(useStore.getState().station.modules.length,0)
  useStore.getState().undo()
  assert.equal(useStore.getState().station.modules.length,1)
})

test('traffic instances stop while paused, advance with sim snapshots, follow visibility, and dispose', async () => {
  const { RoadTrafficSystem } = await import('../src/render/scene/systems/RoadTrafficSystem.ts')
  const ctx={scene:new THREE.Scene(),stationData:{modules:[road(12,120)],seed:42},lastStateTime:0,stateIntervalMs:1000,activeZ:0,ghost:false,hideGround:false,cutaway:false}
  const root=new THREE.Group();root.userData.moduleId='road-a'
  const roots=new Set([root])
  const traffic=new RoadTrafficSystem(ctx)
  traffic.setSimTime(100);traffic.update(1000,roots)
  const meshes=ctx.scene.children[0].children.slice()
  assert.ok(meshes.some(m=>m.count>0))
  const mesh=meshes.find(m=>m.count>0),first=Array.from(mesh.instanceMatrix.array),version=mesh.instanceMatrix.version
  traffic.update(2000,roots)
  assert.equal(mesh.instanceMatrix.version,version,'paused buffers stay unchanged')
  traffic.setSimTime(101);traffic.update(1000,roots)
  assert.notDeepEqual(Array.from(mesh.instanceMatrix.array),first)
  assert.ok(meshes.every(m=>m.count<=192))
  ctx.hideGround=true;traffic.update(1000,roots)
  assert.equal(ctx.scene.children[0].visible,false,'隐藏地面 hides the ambient traffic draw')
  ctx.hideGround=false;traffic.update(1000,roots)
  assert.equal(ctx.scene.children[0].visible,true,'ambient traffic returns with the ground')
  root.visible=false;traffic.update(1000,roots)
  assert.ok(meshes.every(m=>m.count===0))
  let disposed=0;for(const m of meshes)m.addEventListener('dispose',()=>disposed++)
  traffic.dispose();assert.equal(disposed,meshes.length);assert.equal(ctx.scene.children.length,0)
})

test('road controls reverse flow and picker rotations stay finite', () => {
  useStore.setState({moduleType:'road',moduleRot:0,roadDirection:'two-way',roadWidth:6})
  const s=useStore.getState()
  s.rotateModule();assert.equal(useStore.getState().moduleRot,2)
  s.setModuleRot(1);assert.equal(useStore.getState().moduleRot,1)
  s.rotateModule();assert.equal(useStore.getState().moduleRot,3)
  s.toggleRoadDirection();assert.equal(useStore.getState().roadDirection,'one-way')
  s.toggleRoadDirection();assert.equal(useStore.getState().roadDirection,'two-way')
})

test('R and Tab immediately refresh the held road preview and release matches it', () => {
  const drag={current:null},hover={current:null};let preview
  const scene={setGhost(){},setCursor(){},setModulePreview:m=>{preview=m}}
  useStore.setState({station:emptyStation(),past:[],future:[],tool:'module',moduleType:'road',moduleRot:0,roadDirection:'two-way',roadWidth:6})
  const tool=new RoadTool({scene:()=>scene,pickModule:()=>null,drag,hover,clearMeasure(){},showMeasure(){}})
  const event=(x,y)=>({clientX:x,clientY:y,button:0,buttons:1,shiftKey:false,preventDefault(){},hit:{cell:[x,y,0],place:[x,y,1],solid:true}})
  tool.onDown(event(0,0));tool.onMove(event(5,19));tool.multiPlace.flushPreview()
  assert.deepEqual([preview[0].w,preview[0].d],[6,25])
  useStore.getState().rotateModule();tool.refreshHover()
  assert.deepEqual([preview[0].w,preview[0].d],[6,25])
  useStore.getState().toggleRoadDirection();tool.refreshHover()
  assert.equal(preview[0].cfg.direction,'one-way')
  const expected={...preview[0]};tool.onUp(event(5,19))
  assert.deepEqual({...useStore.getState().station.modules[0],id:expected.id},expected)
  useStore.setState({tool:'block'});preview=null;tool.refreshHover();assert.equal(preview,null)
})
test('multi-lane road traffic is staggered across lanes', () => {
  const a = road(12, 120), n = getRoadNetwork([a])
  const traffic = new RoadTraffic(n, 42)
  traffic.advance(0)
  const byLane = new Map()
  for (const c of traffic.cars) {
    const e = n.edges[c.edge]
    if (!byLane.has(e.lane)) byLane.set(e.lane, [])
    byLane.get(e.lane).push(c.distance)
  }
  const lanes = [...byLane.keys()].filter((l) => byLane.get(l).length > 0)
  assert.ok(lanes.length >= 2, 'a multi-lane road carries traffic on several lanes')
  const phases = lanes.map((l) => [...new Set(byLane.get(l).map((d) => Math.round((d % ROAD_TRAFFIC_SPACING) * 10)))].sort().join(','))
  assert.ok(phases.some((p, i) => i > 0 && p !== phases[0]), 'seeded cars are not aligned across lanes')
  // Boundary spawns are also staggered over ticks rather than all at once.
  const before = traffic.cars.length
  const seen = new Set()
  for (let tick = 1; tick <= 200; tick++) {
    traffic.advance(tick / 10)
    const spawned = traffic.cars.filter((c) => c.distance === 5)
    if (spawned.length) seen.add(spawned.map((c) => n.edges[c.edge].lane).sort().join(','))
  }
  assert.ok(seen.size > 1, 'boundary spawns do not all land on the same tick')
})
test('vehicle paint is chromatic and all exterior surfaces write opaque depth', () => {
  for(const kind of ['car','bus','bike','scooter']) for(const {geometry,material} of roadVehicleParts(kind)) {
    if (material.name === 'paint') assert.ok(material.color.getHSL({}).s > .5)
    assert.equal(material.opacity,1);assert.equal(material.transparent,false);assert.equal(material.depthWrite,true)
    geometry.dispose();material.dispose()
  }
})
test('roads remove walking nodes on their own floor and swept moves cannot enter or cross them', async () => {
  const {buildGraph,cellKey}=await import('../src/sim/station.ts')
  const a=road(6,20),data={...emptyData(),modules:[a]}
  const g=buildGraph(data)
  for(const [x,y] of moduleFootprint(a)) assert.equal(g.nodeIndex.has(cellKey(x,y,0)),false)
  assert.ok(g.nodeIndex.has(cellKey(-1,0,0)))
  assert.ok(g.nodeIndex.has(cellKey(6,0,0)))
  for(const [x,y,nx,ny] of [[-1,5,7,5],[-.1,-.1,.1,.1],[-.5,5,.5,5]]) assert.equal(roadMoveClear([a],x,y,nx,ny,0),false)
  assert.equal(roadMoveClear([a],-1,5,7,5,4),true)
  assert.equal(roadMoveClear([a],-1,5,-1,10,0),true)
  const elevated=moduleFootprint(a).map(([x,y])=>({x,y,z:4,fill:'solid'}))
  const above=buildGraph({...data,cells:elevated})
  assert.ok(above.nodeIndex.has(cellKey(1,1,4)))
  assert.equal(roadContainsPoint([a],1,1,0),true)
})
test('crowd pressure cannot push onto a road; paving beneath existing walkers relocates them', async () => {
  const {World}=await import('../src/sim/world.ts')
  const a=road(6,20),w=new World({...emptyData(),modules:[a]},42)
  const agent=w.pool.spawn({origin:'',stops:[],dest:''},-.1,5.5,1,0)
  for(let i=0;i<30;i++)w.tryMove(agent,.2,5.5,true)
  assert.ok(agent.x<0)
  w.tryMove(agent,6.5,5.5,true);assert.ok(agent.x<0,'no tunnelling across a road')
  const inside=w.pool.spawn({origin:'',stops:[],dest:''},2.5,5.5,1,0)
  w.rebuild()
  assert.equal(roadContainsPoint([a],inside.x,inside.y,0),false)
})

test('the real ghost cache invalidates on road extent, rotation and direction changes', async () => {
  const {moduleGhostKey}=await import('../src/render/moduleGhostKey.ts')
  const a=road(),key=moduleGhostKey(a)
  for(const b of [{...a,w:12},{...a,d:41},{...a,rot:1},{...a,cfg:{direction:'one-way'}}]) assert.notEqual(key,moduleGhostKey(b))
})

test('GB 5768.3 road planner generates Chinese lane markings, solid approaches, warning diamonds, guide arcs, T-junction clips and municipal street details', async () => {
  const { planRoadDetails, ROAD_DASH_LEN, ROAD_STOP_LINE_WIDTH, ROAD_CROSSWALK_BAR_WIDTH } = await import('../src/sim/roadDetails.ts')
  const { roadArrowPolygons, roadArrowMarking, roadWarningDiamondMarking } = await import('../src/render/models/pieces/RoadArrowMarking.ts')

  // 1. Wide 4-lane × 4-lane crossroads + 2-lane T-stem + long 2-lane straight road.
  const ns = { id: 'ns', type: 'road', x: 0, y: -45, z: 0, rot: 0, w: 12, d: 102, cfg: { direction: 'two-way' } }
  const ew = { id: 'ew', type: 'road', x: -45, y: 0, z: 0, rot: 1, w: 102, d: 12, cfg: { direction: 'two-way' } }
  const stem = { id: 'stem', type: 'road', x: 28, y: -40, z: 0, rot: 0, w: 6, d: 46, cfg: { direction: 'two-way' } }
  const modules = [ns, ew, stem]
  const network = getRoadNetwork(modules)

  const nsPlan = planRoadDetails(ns, modules, network)
  const ewPlan = planRoadDetails(ew, modules, network)
  const stemPlan = planRoadDetails(stem, modules, network)

  // 4-lane two-way uses double solid yellow centreline (two distinct offsets around width/2 = 6).
  const nsYellowOffsets = [...new Set(nsPlan.yellowStrips.map(s => +s.across.toFixed(2)))].sort((a, b) => a - b)
  assert.deepEqual(nsYellowOffsets, [5.86, 6.14], '4-lane road uses GB 5768.3 double yellow centreline')

  // 2-lane two-way stem uses single yellow centreline at width/2 = 3, with solid approach + dashed mid-block on long stretches.
  const stemYellowOffsets = [...new Set(stemPlan.yellowStrips.map(s => +s.across.toFixed(2)))]
  assert.deepEqual(stemYellowOffsets, [3], '2-lane road uses single yellow centreline')
  const longTwoLane = { id: 'long2', type: 'road', x: 0, y: 0, z: 0, rot: 0, w: 6, d: 70, cfg: { direction: 'two-way' } }
  const long2Plan = planRoadDetails(longTwoLane, [longTwoLane], getRoadNetwork([longTwoLane]))
  assert.ok(long2Plan.yellowStrips.length >= 8, 'long 2-lane open run emits 2m/4m dashed single yellow line')
  assert.ok(long2Plan.yellowStrips.every(s => s.hi - s.lo <= ROAD_DASH_LEN + 0.01), 'mid-block dashes match GB 5768.3 2 m dash length')

  // Same-direction lane dividers on ns: arriving halves have solid 导向车道线 (> 5 m), departing halves stay 2 m dashes.
  const lane3Strips = nsPlan.whiteStrips.filter(s => Math.abs(s.across - 9) < 0.05)
  assert.ok(lane3Strips.some(s => s.hi - s.lo >= 6), 'arriving half switches to solid white 导向车道线 before stop line')
  assert.ok(lane3Strips.some(s => s.hi - s.lo <= ROAD_DASH_LEN + 0.05), 'mid-block / departing stretches use 2 m white dashes')

  // Bold stop lines (36 cm), zebra bars (42 cm), repeat arrows, crosswalk warning diamonds ◇, and wide-junction 路口导向线.
  assert.ok(nsPlan.stopLines.every(s => Math.abs(s.drawDepth - ROAD_STOP_LINE_WIDTH) < 1e-6))
  assert.ok(nsPlan.crosswalks.every(cw => cw.stripes.every(st => Math.abs(st.width - ROAD_CROSSWALK_BAR_WIDTH) < 1e-6)))
  assert.ok(nsPlan.arrows.some(a => !a.primary), 'long approaches paint a second upstream repeat directional arrow')
  assert.ok(nsPlan.diamonds.length >= 4, 'long controlled approaches paint GB 5768.3 ◇ crosswalk advance warning diamonds')
  assert.ok(nsPlan.guideArcs.length >= 16, 'wide 12 m × 12 m boulevard junction emits curved dashed 路口导向线 guide arcs')
  assert.equal(ewPlan.guideArcs.length, 0, 'horizontal road does not duplicate junction guide arcs owned by vertical road')

  // Half-depth T-junction clips ALL interior centrelines of `ew` across x = 28..34 (local 73..79), while keeping north edge intact.
  const ewYellowInT = ewPlan.yellowStrips.filter(s => s.hi > 73.1 && s.lo < 78.9)
  assert.equal(ewYellowInT.length, 0, 'both double-yellow bars clip cleanly across the full T-junction box')
  const ewNorthEdgeInT = ewPlan.whiteStrips.filter(s => Math.abs(s.across - 11.74) < 0.05 && s.hi > 74 && s.lo < 78)
  assert.ok(ewNorthEdgeInT.length > 0, 'continuous far-side carriageway edge line stays unbroken across the back of a T-junction')

  // Curbs, crosswalk barrier-free ramps, approach yellow-black no-parking curbs, wear, patches, cracks, manholes and storm drains.
  assert.ok(nsPlan.curbs.some(c => c.kind === 'granite'), 'segmented granite curbstones emitted')
  assert.ok(nsPlan.curbs.some(c => c.kind === 'ramp'), 'barrier-free dropped curb ramps emitted at crosswalk mouths')
  assert.ok(nsPlan.curbs.some(c => c.kind === 'no-parking-yellow') && nsPlan.curbs.some(c => c.kind === 'no-parking-black'), 'yellow-black no-parking approach curbs emitted')
  assert.ok(nsPlan.wheelTracks.length >= 8 && nsPlan.brakingPads.length >= 4, 'wheel tracks and stop-line braking wear emitted')
  assert.ok(nsPlan.patches.some(p => p.kind === 'concrete') || ewPlan.patches.some(p => p.kind === 'concrete'), 'concrete utility repair patches emitted')
  assert.ok(nsPlan.patches.some(p => p.kind === 'asphalt') || ewPlan.patches.some(p => p.kind === 'asphalt'), 'asphalt mill-and-fill patches emitted')
  assert.ok(nsPlan.cracks.length + ewPlan.cracks.length > 0, 'tar-sealed cracks (沥青灌缝) emitted')
  assert.ok(nsPlan.manholes.length + ewPlan.manholes.length + stemPlan.manholes.length >= 3, 'municipal utility covers emitted')
  assert.ok(nsPlan.drainGrates.length >= 6, 'roadside gutter stormwater drain grates emitted')

  // All 7 GB 5768.3 arrow movement combinations & ◇ diamond produce upward +Z normals.
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff })
  for (const turns of [['straight'], ['left'], ['right'], ['left', 'right'], ['left', 'straight'], ['right', 'straight'], ['left', 'straight', 'right']]) {
    assert.ok(roadArrowPolygons(turns).length >= 1)
    const mesh = roadArrowMarking(white, turns, 0, 0, 0, true, 1, 1)
    const normals = mesh.geometry.getAttribute('normal')
    assert.ok(normals.count >= 9)
    for (let i = 0; i < normals.count; i++) assert.ok(normals.getZ(i) > 0.99, `arrow ${turns.join('+')} faces +Z`)
    mesh.geometry.dispose()
  }
  const diamond = roadWarningDiamondMarking(white, 0, 0, 0, true, 1, 1)
  const dNorm = diamond.geometry.getAttribute('normal')
  assert.equal(dNorm.count, 24)
  for (let i = 0; i < dNorm.count; i++) assert.ok(dNorm.getZ(i) > 0.99, 'warning diamond faces +Z')
  diamond.geometry.dispose()
  white.dispose()
})

test('road surface overlays use hollow tar borders and monotonic polygonOffset to prevent distant WebGL Z-fighting', async () => {
  const { planRoadDetails } = await import('../src/sim/roadDetails.ts')
  const { roadPoint } = await import('../src/sim/roads.ts')
  const a = road(12, 120, 'two-way')
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff })
  const owned = []
  const model = new RoadModel({ data: { modules: [a] }, mats: { white }, owned }).build(a)
  const byName = new Map(model.children.map(c => [c.name, c]))

  // Base deck and 3D curbs stay un-offset; stacked horizontal decals step polygonOffsetUnits monotonically.
  assert.equal(byName.get('road-deck').material.polygonOffset, false)
  assert.equal(byName.get('road-curb').material.polygonOffset, false)
  const layers = [
    ['road-wheel-wear', -1],
    ['road-wheel-wear-core', -3],
    ['road-brake-wear', -5],
    ['road-asphalt-patches', -7],
    ['road-concrete-patches', -9],
    ['road-tar-seams', -11],
    ['road-drain-grates', -13],
    ['road-markings-white', -15],
    ['road-markings-yellow', -15],
  ]
  for (const [name, expectedUnits] of layers) {
    const mesh = byName.get(name)
    if (!mesh) continue
    assert.equal(mesh.material.polygonOffset, true, `${name} enables polygonOffset`)
    assert.equal(mesh.material.polygonOffsetFactor, -1, `${name} uses slope factor -1`)
    assert.equal(mesh.material.polygonOffsetUnits, expectedUnits, `${name} polygonOffsetUnits`)
  }

  // Hollow border check: no tar-seam triangle covers the interior off-centre area of any patch.
  const tarMesh = byName.get('road-tar-seams')
  assert.ok(tarMesh, 'road-tar-seams emitted')
  const pos = tarMesh.geometry.getAttribute('position')
  const idx = tarMesh.geometry.index
  const triContainsXY = (ti, px, py) => {
    const i0 = idx.getX(ti * 3), i1 = idx.getX(ti * 3 + 1), i2 = idx.getX(ti * 3 + 2)
    const ax = pos.getX(i0), ay = pos.getY(i0)
    const bx = pos.getX(i1), by = pos.getY(i1)
    const cx = pos.getX(i2), cy = pos.getY(i2)
    const s1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax)
    const s2 = (cx - bx) * (py - by) - (cy - by) * (px - bx)
    const s3 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx)
    return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)
  }
  const triCount = idx.count / 3
  const plan = planRoadDetails(a, [a], getRoadNetwork([a]))
  assert.ok(plan.patches.length > 0, 'road emits repair patches')
  for (const p of plan.patches) {
    // Sample off the centreline so wide concrete trench expansion joints are avoided.
    const [sx, sy] = roadPoint(a, p.across + p.acrossSize * 0.25, p.along + p.alongSize * 0.25)
    let covered = false
    for (let t = 0; t < triCount; t++) {
      if (triContainsXY(t, sx, sy)) { covered = true; break }
    }
    assert.equal(covered, false, `patch (${p.kind}) interior is not backed by a solid tar quad`)
  }

  for (const child of model.children) child.geometry?.dispose?.()
  for (const material of owned) material.dispose()
  white.dispose()
})

test('hideGround hides only 0 m roads while keeping underground and elevated roads visible, and RoadTool places at z = -5', async () => {
  const { LevelSystem } = await import('../src/render/scene/systems/LevelSystem.ts')
  const ctx = {
    activeZ: -5, levelBase: 0, storeyHeight: 5,
    ghost: true, autoCeiling: false, hideWalls: false, hideGround: true, hideRoof: false, hideUI: false, cutaway: false,
    levelKey: '',
  }
  const levels = new LevelSystem(ctx)
  const makeRoadRoot = (z) => {
    const g = new THREE.Group()
    g.userData.moduleType = 'road'
    g.userData.module = { ...road(), z }
    g.userData.ground = z === 0
    g.userData.levelZs = [z]
    return g
  }
  const grade = makeRoadRoot(0)
  const underground = makeRoadRoot(-5)
  const elevated = makeRoadRoot(5)
  levels.applyGroupLevel(grade, 'module')
  levels.applyGroupLevel(underground, 'module')
  levels.applyGroupLevel(elevated, 'module')
  assert.equal(grade.visible, false, '0 m road hides when hideGround is on')
  assert.equal(underground.visible, true, 'underground z = -5 road stays visible when hideGround is on')
  assert.equal(elevated.visible, true, 'elevated z = 5 road stays visible when hideGround is on')

  // RoadTool end-to-end commit on an underground z = -5 floor slab.
  const floorCells = []
  for (let x = -4; x <= 10; x++) for (let y = -4; y <= 14; y++) floorCells.push({ x, y, z: -5, fill: 'solid' })
  const state = { ...emptyStation(), cells: floorCells }
  const drag = { current: null }, hover = { current: null }
  const scene = { pickModule: () => null, setGhost() {}, setCursor() {}, setModulePreview() {} }
  useStore.setState({ station: state, past: [], future: [], tool: 'module', moduleType: 'road', moduleRot: 0, roadDirection: 'two-way', roadWidth: 6 })
  const tool = new RoadTool({ scene: () => scene, pickModule: () => null, drag, hover, clearMeasure() {}, showMeasure() {} })
  const ev = (x, y) => ({ clientX: x, clientY: y, button: 0, buttons: 1, shiftKey: false, preventDefault() {}, hit: { cell: [x, y, -5], place: [x, y, -4], solid: true, point: [x, y] } })
  tool.onDown(ev(0, 0)); tool.onMove(ev(0, 10)); tool.onUp(ev(0, 10))
  const placed = useStore.getState().station.modules.find((m) => m.type === 'road')
  assert.ok(placed, 'RoadTool commits a road on a supported z = -5 floor')
  assert.equal(placed.z, -5)
})

test('individual auto-generated road fixtures (street lamps, vehicle & pedestrian signals) are deletable, undoable, and survive save/reload', async () => {
  const { planRoadDetails } = await import('../src/sim/roadDetails.ts')
  const { getRoadDocument } = await import('../src/sim/roadDocument.ts')
  const { removeRoadFixture } = await import('../src/build/model.ts')
  const { serialize, parse } = await import('../src/persistence/save.ts')
  const { DeleteTool } = await import('../src/app/tools/DeleteTool.ts')
  const { SelectTool } = await import('../src/app/tools/SelectTool.ts')

  // Cross two 12 m two-way arterial roads so the N-S road has street lamps, vehicle signals, and pedestrian signals.
  const ns = { id: 'road-ns', type: 'road', x: 0, y: -30, z: 0, w: 12, d: 72, rot: 0, cfg: { direction: 'two-way', from: [6, -24], to: [6, 36] } }
  const ew = { id: 'road-ew', type: 'road', x: -24, y: 0, z: 0, w: 60, d: 12, rot: 1, cfg: { direction: 'two-way', from: [-18, 6], to: [30, 6] } }
  const mods = [ns, ew]
  const net = getRoadNetwork(mods)
  const initialPlan = planRoadDetails(ns, mods, net)
  assert.ok(initialPlan.streetLamps.length >= 2, 'arterial road auto-generates street lamps')
  assert.equal(initialPlan.signals.length, 2, 'intersection auto-generates 2 vehicle signals on N-S road')
  assert.equal(initialPlan.pedestrianSignals.length, 4, 'intersection auto-generates 4 pedestrian signals on N-S road')

  const mat = (color) => new THREE.MeshStandardMaterial({ color })
  const mats = {
    white: mat(0xffffff),
    steel: mat(0xb7bdc4),
    darkSteel: mat(0x3c434c),
    black: mat(0x1b1e24),
    streetLampPole: mat(0xe4e8ee),
    streetLampHousing: mat(0x282d35),
    lightDiffuser: mat(0xfff8e8),
  }
  const owned = []
  const built = new RoadModel({ data: { modules: mods }, mats, owned }).build(ns)
  const lampGroup = built.children.find(c => c.name === 'road-street-lamp')
  const sigGroup = built.children.find(c => c.name === 'road-traffic-light')
  const pedGroup = built.children.find(c => c.name === 'road-pedestrian-light')
  assert.ok(lampGroup?.userData?.roadFixture?.key, 'street lamp carries roadFixture metadata')
  assert.ok(sigGroup?.userData?.roadFixture?.key?.startsWith('sig:'), 'vehicle signal carries stable sig: fixture key')
  assert.ok(pedGroup?.userData?.roadFixture?.key?.startsWith('ped:'), 'pedestrian signal carries stable ped: fixture key')

  // Deleting one vehicle signal must NOT cause a street lamp to spawn in its place.
  const removedSigKey = sigGroup.userData.roadFixture.key
  const removedLampKey = lampGroup.userData.roadFixture.key
  const removedPedKey = pedGroup.userData.roadFixture.key
  let st = { ...emptyStation(), modules: mods }
  st = removeRoadFixture(st, ns.id, removedSigKey)
  const afterSigRoad = st.modules.find(m => m.id === ns.id)
  const planAfterSig = planRoadDetails(afterSigRoad, st.modules, getRoadNetwork(st.modules))
  assert.equal(planAfterSig.signals.length, initialPlan.signals.length - 1, 'exactly one vehicle signal removed')
  assert.equal(planAfterSig.streetLamps.length, initialPlan.streetLamps.length, 'deleting a signal does not spawn a street lamp in its keepout')

  // Remove a street lamp and a pedestrian signal as well, then verify save/parse roundtrip and RoadModel rebuild.
  st = removeRoadFixture(st, ns.id, removedLampKey)
  st = removeRoadFixture(st, ns.id, removedPedKey)
  const saved = serialize(st)
  const loaded = parse(saved)
  assert.equal(loaded.ok, true, 'save with road cfg.removedFixtures parses cleanly')
  const reloadedNs = loaded.state.modules.find(m => m.id === ns.id)
  assert.deepEqual(reloadedNs.cfg.removedFixtures, [removedLampKey, removedPedKey, removedSigKey].sort())
  const reloadedPlan = planRoadDetails(reloadedNs, loaded.state.modules, getRoadNetwork(loaded.state.modules))
  assert.equal(reloadedPlan.signals.length, initialPlan.signals.length - 1)
  assert.equal(reloadedPlan.pedestrianSignals.length, initialPlan.pedestrianSignals.length - 1)
  assert.equal(reloadedPlan.streetLamps.length, initialPlan.streetLamps.length - 1)

  // Splitting a road via getRoadDocument preserves removedFixtures on split segments.
  const doc = getRoadDocument(loaded.state.modules)
  const nsSegments = doc.segments.filter(s => s.sourceId === ns.id)
  assert.ok(nsSegments.length >= 2, 'crossing splits N-S road into segments')
  for (const seg of nsSegments) {
    assert.deepEqual(seg.road.cfg.removedFixtures, reloadedNs.cfg.removedFixtures)
  }

  // DeleteTool & SelectTool target individual road fixtures without deleting the road, and Undo restores them.
  let preview = null
  const fixtureHit = lampGroup.userData.roadFixture
  const scene = {
    pickModule: () => ns.id,
    pickModuleHit: () => ({ moduleId: ns.id, point: [0, 0, 1], roadFixture: fixtureHit }),
    isModuleVisible: () => true,
    setGhost() {},
    setCursor() {},
    setCollisionHighlight() {},
    setHoverHighlight() {},
    setModulePreview: (m) => { preview = m },
    setRoadNodePreview() {},
  }
  const drag = { current: null }, hover = { current: null }
  useStore.setState({ station: { ...emptyStation(), modules: mods }, past: [], future: [], tool: 'delete' })
  const delTool = new DeleteTool({ scene: () => scene, pickModule: () => ns.id, drag, hover, clearMeasure() {}, showMeasure() {} })
  const ev = (button = 0) => ({ clientX: 10, clientY: 10, button, buttons: button === 2 ? 2 : 1, shiftKey: false, preventDefault() {}, hit: { cell: [0, 0, 0], place: [0, 0, 1], solid: true, point: [0, 0, 1] } })
  delTool.onMove(ev(0))
  assert.equal(preview?.type, 'street-lamp', 'DeleteTool hover previews only the targeted street lamp')
  delTool.onDown(ev(0)); delTool.onUp(ev(0))
  assert.equal(useStore.getState().station.modules.length, 2, 'road stays intact when deleting a single lamp')
  assert.deepEqual(useStore.getState().station.modules.find(m => m.id === ns.id).cfg.removedFixtures, [removedLampKey])
  useStore.getState().undo()
  assert.equal(useStore.getState().station.modules.find(m => m.id === ns.id).cfg.removedFixtures, undefined, 'undo restores the deleted street lamp')

  // SelectTool right-click also removes only the targeted fixture.
  useStore.setState({ tool: 'select' })
  const selTool = new SelectTool({ scene: () => scene, pickModule: () => ns.id, drag, hover, clearMeasure() {}, showMeasure() {} })
  selTool.onMove(ev(0))
  assert.equal(preview?.type, 'street-lamp', 'SelectTool hover highlights only the targeted street lamp')
  selTool.onDown(ev(2))
  assert.equal(useStore.getState().station.modules.length, 2, 'SelectTool right-click keeps the road intact')
  assert.deepEqual(useStore.getState().station.modules.find(m => m.id === ns.id).cfg.removedFixtures, [removedLampKey])

  built.traverse(o => { if (o.isMesh && o.geometry) o.geometry.dispose() })
  for (const material of owned) material.dispose()
  for (const m of Object.values(mats)) m.dispose()
})

test('road autoFixtures toggle suppresses traffic lights and street lamps, and odd lane widths stay exact', async () => {
  const { planRoadDetails } = await import('../src/sim/roadDetails.ts')
  const { getRoadDocument, roadBetween } = await import('../src/sim/roadDocument.ts')

  // Odd widths: 1-lane (3 m) and 3-lane (9 m) one-way roads keep exact widths on integer nodes.
  const oneLane = roadBetween([10, 0], [10, 40], 0, 3, 'one-way', false, 'road-1lane')
  assert.equal(oneLane.w, 3, '1-lane one-way road is exactly 3 m wide')
  assert.equal(roadLayout(oneLane).lanes, 1)
  assert.equal(oneLane.cfg.autoFixtures, undefined, 'default autoFixtures omits flag')

  const threeLane = roadBetween([0, 20], [40, 20], 0, 9, 'one-way', false, 'road-3lane', false)
  assert.equal(threeLane.d, 9, '3-lane one-way road is exactly 9 m wide')
  assert.equal(roadLayout(threeLane).lanes, 3)
  assert.equal(threeLane.cfg.autoFixtures, false, 'disabled autoFixtures persists false')

  // Crossing of two roads: default generates signals & street lamps; autoFixtures: false suppresses all of them.
  const nsOn = roadBetween([0, -30], [0, 30], 0, 6, 'two-way', false, 'ns-on', true)
  const ewOn = roadBetween([-30, 0], [30, 0], 0, 6, 'two-way', false, 'ew-on', true)
  const netOn = getRoadNetwork([nsOn, ewOn])
  const planOn = planRoadDetails(nsOn, [nsOn, ewOn], netOn)
  assert.ok(planOn.signals.length > 0, 'default road generates vehicle signals')
  assert.ok(planOn.pedestrianSignals.length > 0, 'default road generates pedestrian signals')
  assert.ok(planOn.streetLamps.length > 0, 'default road generates street lamps')

  const nsOff = roadBetween([0, -30], [0, 30], 0, 6, 'two-way', false, 'ns-off', false)
  const ewOff = roadBetween([-30, 0], [30, 0], 0, 6, 'two-way', false, 'ew-off', false)
  const netOff = getRoadNetwork([nsOff, ewOff])
  const planOff = planRoadDetails(nsOff, [nsOff, ewOff], netOff)
  assert.equal(planOff.signals.length, 0, 'autoFixtures: false suppresses vehicle signals')
  assert.equal(planOff.pedestrianSignals.length, 0, 'autoFixtures: false suppresses pedestrian signals')
  assert.equal(planOff.streetLamps.length, 0, 'autoFixtures: false suppresses street lamps')
  assert.ok(planOff.crosswalks.length > 0, 'surface crosswalk markings stay intact')
  assert.ok(planOff.stopLines.length > 0, 'surface stop lines stay intact')

  // Split segments and save/reload preserve autoFixtures: false.
  const graph = getRoadDocument([nsOff, ewOff])
  for (const seg of graph.segments) {
    assert.equal(seg.road.cfg.autoFixtures, false, 'split road segment preserves autoFixtures: false')
  }
  const saved = parse(serialize({ ...emptyStation(), modules: [nsOff, ewOff] }))
  assert.ok(saved.ok)
  assert.equal(saved.state.modules.find(m => m.id === 'ns-off')?.cfg.autoFixtures, false)
})
