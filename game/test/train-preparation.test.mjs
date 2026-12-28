import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { readFileSync } from 'node:fs'
import { trainPreparationPoses, trainPreparationFleet } from '../src/render/trainPreparation.ts'
import { TrainSystem } from '../src/render/scene/systems/TrainSystem.ts'
import { SceneContextData } from '../src/render/scene/systems/SceneSystem.ts'
import { createModelMaterials, disposeModelMaterials } from '../src/render/models.ts'
import { referenceStation } from '../src/data/reference-station.ts'
import { World } from '../src/sim/world.ts'
import { STOCK_CLASSES } from '../src/sim/stock.ts'
import { stubCanvas } from './support/stub-canvas.mjs'
import { trainFlags } from '../src/sim/trainFlags.ts'

const appearance = buffer => {
  const counts = new Map()
  for (let i = 0; i < buffer.length; i += 10) {
    const key = [3,4,6,7,8,9].map(offset => buffer[i+offset]).join(':')
    counts.set(key, (counts.get(key) ?? 0)+1)
  }
  return counts
}

test('new platforms reuse bounded spare geometry across yaw and door-side changes',()=>{
  const previous=globalThis.document
  globalThis.document={createElement(){const canvas={width:0,height:0};const {g}=stubCanvas();g.canvas=canvas;canvas.getContext=()=>g;return canvas}}
  const mats=createModelMaterials(),ctx=new SceneContextData(new THREE.Scene(),{},mats,{})
  const trains=new TrainSystem(ctx)
  trains.level={applyGroupLevel(group){group.visible=!group.userData.parked}}
  const fixture=referenceStation(),line={...fixture.lines[0],stock:'B',cars:1}
  const old=fixture.modules.find(m=>m.type==='track')
  const track={...old,id:'first',rot:0,x:0,cfg:{line:line.id,dir:'up'}}
  const base={...fixture,cells:[],lines:[line],modules:[track]}
  try{
    assert.equal(trainPreparationFleet(base,8).length,20,'one actual anchor plus one spare')
    trains.prepareForStation(base)
    const groups=trains.trainGroup.children.slice()
    let builds=0
    const build=trains.createEntry
    trains.createEntry=function(...args){builds++;return build.apply(this,args)}
    const second={...track,id:'second',rot:1,x:25}
    const expanded={...base,modules:[track,second]}
    assert.equal(trainPreparationFleet(expanded,8).length,20,'an extra anchor consumes the spare instead of adding a third copy')
    trains.prepareForStation(expanded)
    assert.equal(builds,0)
    assert.deepEqual(new Set(trains.trainGroup.children),new Set(groups))
    const screened={...expanded,modules:[...expanded.modules,{id:'screen',type:'platform-edge',x:25,y:0,z:0,rot:1,w:1,cfg:{line:line.id,dir:'up',side:'left',from:'second',psd:'full'}}]}
    trains.prepareForStation(screened)
    assert.equal(builds,0,'door-side bits do not change built train geometry')
    const poses=trainPreparationPoses(screened,8)
    trains.setPlaying(false);trains.setTrains(poses)
    assert.equal(builds,0,'both arrivals reuse the prepared fleet')
    const active=[...trains.trainSlots.values()].filter(e=>e.active)
    assert.equal(active.length,2)
    active.forEach((e,i)=>{
      assert.equal(e.group.rotation.z,poses[i*10+8])
      assert.equal(e.group.userData.doorSides,poses[i*10+9]&3)
    })
    trains.prepareForStation({...screened,lines:[{...line,power:'catenary'}]})
    assert.ok(builds>0,'a different power system still prepares different roof geometry')
  }finally{trains.dispose();disposeModelMaterials(mats);globalThis.document=previous}
})

test('prepared demo appearances match every worker service anchor without dispatching or changing the document', () => {
  for (const id of ['zoo','tanwei']) {
    const data = referenceStation(id), original = structuredClone(data)
    const world = new World(data, data.seed)
    const expected = []
    for (const [key, anchor] of world.lineAnchors) {
      const line = world.lineById.get(key.split('|')[0])
      expected.push(anchor.x,anchor.y,anchor.z,anchor.cars,STOCK_CLASSES.indexOf(anchor.stock),0,
        anchor.colour,anchor.dirSign,anchor.yaw,trainFlags(anchor.doorSides,line,data.lines))
    }
    assert.deepEqual(appearance(trainPreparationPoses(data,64)), appearance(new Float32Array(expected)), id)
    assert.equal(world.tick,0); assert.equal(world.trains.length,0)
    assert.deepEqual(data,original)
  }
})

test('station preparation keeps a bounded invisible fleet and first arrivals reuse its exact geometry and rigs', () => {
  const previous = globalThis.document
  globalThis.document = { createElement() { const canvas={width:0,height:0}; const {g}=stubCanvas(); g.canvas=canvas; canvas.getContext=()=>g; return canvas } }
  const mats = createModelMaterials(), ctx = new SceneContextData(new THREE.Scene(), {}, mats, {})
  const trains = new TrainSystem(ctx)
  trains.level = { applyGroupLevel(group) { group.visible = !group.userData.parked } }
  const fixture = referenceStation()
  const line = {...fixture.lines[0],stock:'B',cars:1}
  const track = fixture.modules.find(module=>module.type==='track')
  const data = {...fixture,cells:[],lines:[line],modules:Array.from({length:12},(_,i)=>({...track,id:`track-${i}`,x:i*25,cfg:{line:line.id,dir:'up'}}))}
  try {
    trains.prepareForStation(data)
    const prepared = trains.trainGroup.children.slice()
    assert.equal(prepared.length,8,'opening preparation respects the dormant fleet bound')
    assert.ok(prepared.every(group=>!group.visible && group.userData.parked))
    assert.equal(trains.lastBuffer.length,0,'preparation is not a simulation snapshot')
    const allocations=[]
    for (const group of prepared) group.traverse(object=>{if(object.isMesh)allocations.push([object,object.geometry])})
    let builds=0
    const create = trains.createEntry
    trains.createEntry = function (...args) { builds++; return create.apply(this,args) }
    trains.prepareForStation(data)
    const poses=trainPreparationPoses(data,8)
    for(let i=0;i<poses.length;i+=10) { poses[i]+=100; poses[i+5]=1 }
    trains.setPlaying(false)
    trains.setTrains(poses)
    assert.equal(builds,0,'first dispatch builds no model')
    assert.deepEqual(trains.trainGroup.children,prepared)
    assert.ok(prepared.every(group=>group.visible && !group.userData.parked))
    prepared.forEach((group,i)=>assert.deepEqual(group.position.toArray(),Array.from(poses.subarray(i*10,i*10+3)), 'first paused snapshot supplies the real live position'))
    for(const [mesh,geometry]of allocations)assert.equal(mesh.geometry,geometry)
    trains.setTrains(new Float32Array())
    trains.setPlaying(true)
    for(let i=0;i<poses.length;i+=10) poses[i]+=25
    trains.setTrains(poses)
    assert.equal(builds,0,'repeated services reuse the prepared models')
    prepared.forEach((group,i)=>assert.deepEqual(group.position.toArray(),Array.from(poses.subarray(i*10,i*10+3)), 'a parked service snaps to its new approach even on resume'))
    trains.setTrains(new Float32Array())
    trains.prepareForStation({...data,lines:[{...line,power:'catenary'}]})
    assert.equal(trains.trainGroup.children.length,8,'changed configurations evict old parked models')
    assert.ok(prepared.every(group=>!trains.trainGroup.children.includes(group)))
  } finally { trains.dispose(); disposeModelMaterials(mats); globalThis.document=previous }
})

test('suspended editor retains only the latest train snapshot and applies it when shown', () => {
  const source = readFileSync(new URL('../src/render/scene/SceneRenderer.ts',import.meta.url),'utf8')
  const suspended = source.slice(source.indexOf('setSuspended('),source.indexOf('private lastFrame'))
  assert.match(suspended,/if \(!on && this\.deferredTrains\)/)
  assert.match(suspended,/this\.deferredTrains = null\s*this\.setTrains\(latest\.buffer, latest\.driverRuns\)/)
  const setTrains = source.slice(source.indexOf('  setTrains('),source.indexOf('  setLifts('))
  assert.ok(setTrains.indexOf('if (this.suspended)') < setTrains.indexOf('this.trains.setTrains'))
  assert.match(setTrains,/if \(this\.suspended\) \{ this\.deferredTrains = \{ buffer, driverRuns \}; return \}/)
})

test('Chongqing same-colour lines retain distinct numbered badges through preparation, arrival and city changes',()=>{
  const previous=globalThis.document
  globalThis.document={createElement(){const canvas={width:0,height:0};const {g}=stubCanvas();g.canvas=canvas;canvas.getContext=()=>g;return canvas}}
  const mats=createModelMaterials(),ctx=new SceneContextData(new THREE.Scene(),{},mats,{}),trains=new TrainSystem(ctx)
  trains.level={applyGroupLevel(group){group.visible=!group.userData.parked}}
  const source=referenceStation(),line={...source.lines[0],stock:'B',cars:1,colour:'#123456'}
  const lines=[{...line,id:'4'},{...line,id:'6'}],track=source.modules.find(m=>m.type==='track')
  const data={...source,cityStyle:'chongqing',cells:[],lines,modules:lines.map((l,i)=>({...track,id:'cq-'+i,x:i*30,cfg:{line:l.id,dir:'up'}}))}
  try{
    trains.prepareForStation(data)
    const groups=trains.trainGroup.children.slice(),maps=groups.map(g=>g.userData.chongqingTrainMark.map)
    assert.deepEqual(new Set(groups.map(g=>g.userData.lineId)),new Set(['4','6']))
    assert.deepEqual(new Set(groups.map(g=>g.userData.chongqingTrainMark.userData.badgeKey)),new Set(['4|#123456','6|#123456']))
    trains.setPlaying(false);trains.setTrains(trainPreparationPoses(data,8))
    assert.deepEqual(trains.trainGroup.children,groups)
    trains.repaintPresentation({...data,cityStyle:'guangzhou'})
    assert.ok(groups.every(g=>g.userData.chongqingTrainMark.userData.badgeKey===''))
    trains.repaintPresentation({...data,lines:lines.map(l=>({...l,colour:'#654321'}))})
    groups.forEach((g,i)=>{assert.equal(g.userData.chongqingTrainMark.map,maps[i]);assert.equal(g.userData.chongqingTrainMark.userData.badgeKey,g.userData.lineId+'|#654321')})
    assert.equal(trainFlags(3,{...line,power:'catenary'},[]),7,'legacy/unknown line leaves only the low flags')
    assert.equal(trainFlags(3,lines[1],lines)&7,3);assert.equal(trainFlags(3,lines[1],lines)>>>3,2)
  }finally{trains.dispose();disposeModelMaterials(mats);globalThis.document=previous}
})

test('consecutive approach snapshots advance from exact previous tick without compounding lag', () => {
  const previous = globalThis.document
  globalThis.document = { createElement() { const canvas = { width: 0, height: 0 }; const { g } = stubCanvas(); g.canvas = canvas; canvas.getContext = () => g; return canvas } }
  const mats = createModelMaterials(), ctx = new SceneContextData(new THREE.Scene(), {}, mats, {}), trains = new TrainSystem(ctx)
  trains.level = { applyGroupLevel(group) { group.visible = !group.userData.parked } }
  const pose = (x) => new Float32Array([x, 0, 0, 1, 0, 0, 0xc70541, 1, 0, 1])
  try {
    ctx.stateIntervalMs = 1000
    trains.setPlaying(true)
    // Tick 1: train appears at x = -100.
    ctx.lastStateTime = 1000
    trains.setTrains(pose(-100))
    // Tick 2: train moves to x = -80; render only reaches alpha = 0.5 (x = -90).
    ctx.lastStateTime = 2000
    trains.setTrains(pose(-80))
    trains.updateTrains(2500, 0.5)
    const [entry] = [...trains.trainSlots.values()]
    assert.ok(Math.abs(entry.group.position.x - (-90)) < 1e-4, 'mid-tick render sits at alpha=0.5')
    // Tick 3: train moves to x = -60. `from` must be exact previous tick (-80), not stale -90.
    ctx.lastStateTime = 3000
    trains.setTrains(pose(-60))
    assert.ok(Math.abs(entry.from.x - (-80)) < 1e-4, 'from tracks exact previous tick pose')
    trains.updateTrains(3500, 0.5)
    assert.ok(Math.abs(entry.group.position.x - (-70)) < 1e-4, 'alpha=0.5 aligns 1:1 with CrowdSystem')
  } finally { trains.dispose(); disposeModelMaterials(mats); globalThis.document = previous }
})
