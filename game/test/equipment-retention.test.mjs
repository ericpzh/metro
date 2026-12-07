import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createModule } from '../src/build/model.ts'
import { emptyStation } from '../src/data/reference-station.ts'
import { isCosmeticStationEdit } from '../src/sim/cosmeticEdit.ts'
import { retainedModuleIds, isEquipmentModelEdit } from '../src/render/moduleDependencies.ts'
import { changedCellRecords } from '../src/render/cellChanges.ts'
import { ModulePreviewDocument } from '../src/render/modulePreviewDocument.ts'
import { modelNeighbours } from '../src/render/modelNeighbours.ts'
import { ModuleSystem } from '../src/render/scene/systems/ModuleSystem.ts'
import { GhostSystem } from '../src/render/scene/systems/GhostSystem.ts'
import { SceneContextData, blobRadius } from '../src/render/scene/systems/SceneSystem.ts'
import { CITY_STYLE_IDS } from '../src/sim/cityStyles.ts'
import { buildModule, createModelMaterials, disposeModelMaterials, disposeObject } from '../src/render/models.ts'
import { stubCanvas } from './support/stub-canvas.mjs'
import { StationGeometry } from '../src/app/stationGeometry.ts'
import { PlateSystem } from '../src/render/scene/systems/PlateSystem.ts'
import { signBoardsPanel } from '../src/sim/sign.ts'
import { defaultLine } from '../src/build/rail.ts'
import { LevelSystem } from '../src/render/scene/systems/LevelSystem.ts'
import { SINGLE_MODEL_OPTIONS } from './support/palette-models.mjs'
import { isCeilingHung, isWallMounted } from '../src/sim/placement.ts'
import { SHELF_VARIANTS } from '../src/sim/shelves.ts'

const equipment = ['bench', 'tvm', 'vending', 'gate', 'fence', 'ac-unit', 'electrical-cabinet', 'pillar', 'hanger-post', 'roof-canopy']

test('doors and activity furniture retain chunk/tool inputs while preserving functional routing edits',()=>{
  const before=station([]),cache=new StationGeometry(),prepared=cache.resolve(before)
  for(const type of ['door-glass-1','shelf-white-tall','cubicle','sink']){
    const mod=createModule(type,0,0,0,type),after={...before,modules:[mod]}
    assert.equal(isEquipmentModelEdit(before,after),true,type)
    assert.equal(isCosmeticStationEdit(before,after),false,`${type} still changes pedestrian routing`)
    assert.equal(cache.resolve(after),prepared)
    assert.equal(cache.resolve(before),prepared)
  }
})

test('large remote tunnel edits prepare each dependent model envelope once',()=>{
  const stair=createModule('stair-left180',0,0,0,'stair'),from=stair.from
  let reads=0
  Object.defineProperty(stair,'from',{enumerable:true,get(){reads++;return from}})
  const before=station([stair,createModule('clock',0,0,0,'clock'),createModule('bench',2,2,0,'bench')])
  const changed=Array.from({length:2048},(_,i)=>({x:100+Math.floor(i/8),y:100+i%8,z:1,fill:'solid'}))
  const after={...before,cells:[...before.cells,...changed],modules:[...before.modules,createModule('bridge',100,100,5,'tunnel')]}
  assert.deepEqual([...retainedModuleIds(before,after)].sort(),['bench','clock','stair'])
  assert.ok(reads<100,`a remote edit must not recalculate a stair envelope for each changed cell: ${reads}`)
  assert.equal(retainedModuleIds(before,{...after,cells:[...after.cells,{x:0,y:0,z:1,fill:'solid'}]}).has('stair'),false,'a nearby changed cell still invalidates the model')
})

test('cloned duplicate cell records do not invent remote model invalidation',()=>{
  const ceiling={x:0,y:0,z:5,fill:'solid',finish:{top:'tile'}}
  const duplicate={x:0,y:0,z:5,fill:'solid'}
  const before=station([createModule('clock',0,0,0,'clock'),{id:'booth',type:'booth',x:10,y:0,z:0,rot:0,w:2,h:2,cfg:{kind:'ticket'}}])
  before.cells.push(ceiling,duplicate)
  const after={...before,cells:structuredClone(before.cells),modules:[...before.modules,createModule('stair-straight',70,70,0,'ramp')]}
  assert.deepEqual([...retainedModuleIds(before,after)].sort(),['booth','clock'])
  assert.deepEqual(changedCellRecords(before.cells,before.cells),[])
  assert.deepEqual(changedCellRecords(before.cells,after.cells),[])
  const changed={...ceiling,finish:{top:'floor.concrete'}}
  assert.deepEqual(changedCellRecords([ceiling,duplicate],[changed,duplicate]),[ceiling,duplicate,changed,duplicate])
  assert.deepEqual(changedCellRecords([ceiling,duplicate],[duplicate]),[ceiling,duplicate,duplicate])
  assert.deepEqual(changedCellRecords([ceiling,duplicate],[duplicate,ceiling]),[ceiling,duplicate,duplicate,ceiling])
  assert.deepEqual(changedCellRecords([ceiling],[]),[ceiling])
  assert.deepEqual(changedCellRecords([],[ceiling]),[ceiling])
  assert.equal(retainedModuleIds(before,{...after,cells:after.cells.map((c,i)=>i===after.cells.length-2?changed:c)}).has('clock'),false,'a real change to any duplicate still invalidates dependent models')
})

test('structural commits reuse retained activity discovery and keep live rigs coherent',()=>withDrawing(({modules})=>{
  const before=station(['sink','door-wood-1','cubicle','bench'].map((type,i)=>createModule(type,i*4,0,0,`m${i}`)))
  modules.buildModules(before,new Set())
  const sinks=[...modules.crowd.activitySinks],doors=[...modules.crowd.swingDoors]
  assert.equal(sinks.length,1)
  assert.ok(doors.length>=2)
  doors[0].open=.6
  const roots=modules.moduleMeshes.children.filter(g=>g.userData.moduleId)
  let discoveries=0
  for(const root of roots){const walk=root.traverse.bind(root);root.traverse=(...args)=>{discoveries++;return walk(...args)}}
  const ramp=createModule('stair-straight',70,70,0,'ramp')
  const after={...before,modules:[...before.modules,ramp]}
  modules.buildModules(after,new Set(),true)
  assert.equal(discoveries,0,'retained roots do not repeat activity tree discovery')
  assert.deepEqual(modules.crowd.activitySinks,sinks)
  assert.deepEqual(modules.crowd.swingDoors,doors)
  assert.equal(modules.crowd.swingDoors[0].open,.6)
  modules.buildModules({...after,modules:after.modules.filter(m=>m.id!=='m0'&&m.id!=='m1')},new Set(),true)
  assert.equal(modules.crowd.activitySinks.length,0,'removed roots leave the live registry')
  assert.equal(modules.crowd.swingDoors.length,1,'only the retained cubicle door stays registered')
}))

test('unchanged cell-edit models retain dressed batch/detail state until the view changes',()=>withDrawing(({modules,ctx})=>{
  const before=station([createModule('bench',0,0,0,'bench')])
  modules.buildModules(before,new Set());modules.syncBatches()
  const roots=[...modules.moduleMeshes.children],sync=modules.batches.sync.bind(modules.batches)
  let synchronisations=0
  modules.batches.sync=(...args)=>{synchronisations++;return sync(...args)}
  const after={...before,cells:[...before.cells,{x:25,y:25,z:-4,fill:'solid'}]}
  modules.buildModules(after,new Set(),true);modules.syncBatches()
  assert.deepEqual(modules.moduleMeshes.children,roots)
  assert.equal(synchronisations,0,'cell geometry alone does not walk unchanged equipment detail/batches')
  ctx.graphicsQuality='low';modules.syncBatches()
  assert.equal(synchronisations,1,'a quality change still restores and reapplies source detail')
}))

test('local equipment additions never detach retained module roots or contact shadows', () => withDrawing(({ modules }) => {
  const before = station(Array.from({length:127},(_,i)=>createModule('bench',i%16,Math.floor(i/16),0,'old-'+i)))
  modules.buildModules(before,new Set())
  const retained=[...modules.moduleMeshes.children]
  let detached=0
  const onRemoved=()=>detached++
  for(const root of retained)root.addEventListener('removed',onRemoved)
  const after={...before,modules:[...before.modules,createModule('bench',20,20,0,'new')]}
  modules.buildModules(after,new Set(),true)
  assert.equal(detached,0,'retention must preserve scene parent membership, not just object identity')
  assert.ok(retained.every(root=>root.parent===modules.moduleMeshes))
  for(const root of retained)root.removeEventListener('removed',onRemoved)
}))
function station(modules) {
  return { ...emptyStation(), modules, cells: [{ x: -30, y: -30, z: 0, fill: 'solid' }, { x: 100, y: 100, z: 0, fill: 'solid' }] }
}

test('remote cell edits retain equipment styling, registries and batch discovery; ground-band changes do not', () => withDrawing(({ modules, ctx }) => {
  const before = station([createModule('bench', 0, 0, 0, 'bench'), createModule('gate', 4, 0, 0, 'gate')])
  modules.buildModules(before, new Set())
  const roots = modules.moduleMeshes.children.slice(), wings = modules.crowd.gateWings.slice()
  let invalidations = 0
  const invalidate = modules.batches.invalidateViews.bind(modules.batches)
  modules.batches.invalidateViews = (...args) => { invalidations++; return invalidate(...args) }
  const after = { ...before, cells: [...before.cells, { x: 200, y: 200, z: 0, fill: 'solid' }] }
  modules.buildModules(after, new Set(), true)
  assert.equal(invalidations, 0, 'remote cells cannot invalidate retained equipment batch views')
  assert.deepEqual(modules.moduleMeshes.children, roots)
  assert.ok(roots.every(root => modules.retainedLevelRoots.has(root)))
  assert.deepEqual(modules.crowd.gateWings, wings)
  ctx.groundOf.set('0,0', 5)
  modules.buildModules({ ...after, cells: [...after.cells, { x: 0, y: 0, z: 5, fill: 'solid' }] }, new Set(), true)
  assert.equal(invalidations, 1, 'changed support bands must refresh equipment visibility and contact shadows')
  assert.equal(modules.retainedLevelRoots.has(roots.find(root => root.userData.moduleId === 'bench')), false)
  assert.ok(modules.retainedLevelRoots.has(roots.find(root => root.userData.moduleId === 'gate')))
}))

test('append-only placement preserves animation and fence registries without duplicates', () => withDrawing(({ modules }) => {
  const before = station(['gate','clock','fence','escalator','walkway'].map((type,i)=>createModule(type,i*10,0,0,`rig-${i}`)))
  modules.buildModules(before,new Set())
  const registries=()=>[modules.crowd.gateWings,modules.clocks.clockRigs,modules.fenceGroups,
    modules.lifts.escalatorRolls,modules.lifts.liftRigs,modules.lifts.liftPickMeshes,modules.trains.psdGroups]
  const previous=registries().map(entries=>[...entries])
  assert.ok(previous[0].length&&previous[1].length&&previous[2].length)
  let data=before
  for(let i=0;i<3;i++){
    data={...data,modules:[...data.modules,createModule('bench',60+i*2,60,0,`new-${i}`)]}
    modules.buildModules(data,new Set(),true)
    registries().forEach((entries,i)=>assert.deepEqual(entries,previous[i]))
  }
}))

test('ground-only tool occupancy refresh preserves thin indexes and matches a fresh preparation',()=>{
  const cache=new StationGeometry(),before={...emptyStation(),cells:[{x:0,y:0,z:-5,fill:'solid'}],modules:[]}
  const prepared=cache.resolve(before)
  const after={...before,modules:[createModule('bench',24,20,0,'edge')]}
  const expanded=cache.resolve(after),fresh=new StationGeometry().resolve(after)
  assert.notEqual(expanded,prepared)
  assert.equal(expanded.thins,prepared.thins)
  assert.deepEqual(expanded,fresh)
  assert.equal(cache.resolve(before).thins,prepared.thins)
})

test('every palette placement/deletion retains remote models of its own type', async () => {
  const MODULE_OPTIONS = SINGLE_MODEL_OPTIONS
  const catalogue = MODULE_OPTIONS.map(option => createModule(option.id, 60, 60, 0, `remote-${option.id}`))
  for (const option of MODULE_OPTIONS) {
    const remote = createModule(option.id, 60, 60, 0, 'remote')
    const added = createModule(option.id, 0, 0, 0, 'added')
    assert.ok(remote && added, option.id)
    const before = station([remote]), after = { ...before, modules: [remote, added] }
    assert.equal(retainedModuleIds(before, after).has('remote'), true, `${option.id}: placement retains remote sibling`)
    assert.equal(retainedModuleIds(after, before).has('remote'), true, `${option.id}: deletion retains remote sibling`)
    const mixed = station(catalogue), placed = { ...mixed, modules: [...catalogue, added] }
    assert.equal(retainedModuleIds(mixed, placed).size, catalogue.length, `${option.id}: keeps the entire remote catalogue`)
    assert.equal(retainedModuleIds(placed, mixed).size, catalogue.length, `${option.id}: deletion keeps the remote catalogue`)
  }
})

test('equipment edits reuse prepared tool occupancy; structural edits and ground expansion invalidate it', () => {
  const cache = new StationGeometry(), before = station([])
  const prepared = cache.resolve(before)
  assert.equal(cache.resolve({ ...before }), prepared, 'render-only updates retain prepared sets')
  for (const type of [...equipment, 'walkway', 'psd-end', 'road']) {
    const data = { ...before, modules: [createModule(type, 0, 0, 0, 'added')] }
    assert.equal(cache.resolve(data), prepared, `${type} reuses every map-wide occupancy allocation`)
    assert.equal(cache.resolve(before), prepared, `${type} undo also retains prepared sets`)
  }
  for (const data of [{ ...before, cells: [...before.cells, { x: 2, y: 2, z: 0, fill: 'solid' }] },
    { ...before, modules: [createModule('bench', 5000, 0, 0, 'far')] },
    { ...before, modules: [createModule('stair-straight', 0, 0, 0, 'stairs')] }]) {
    assert.notEqual(cache.resolve(data), prepared, 'map geometry changes rebuild occupancy')
    cache.resolve(before)
  }
})

test('ordinary equipment edits retain 1024 unrelated models while functional edits still rebuild routes', () => {
  const before = station(Array.from({ length: 1024 }, (_, i) => createModule('bench', i % 32, Math.floor(i / 32), 0, 'old-' + i)))
  for (const type of equipment) {
    const mod = createModule(type, 60, 60, 0, 'added')
    assert.ok(mod, type)
    const after = { ...before, modules: [...before.modules, mod] }
    assert.equal(retainedModuleIds(before, after).size, 1024, `${type} addition keeps all unrelated models`)
    assert.equal(retainedModuleIds(after, before).size, 1024, `${type} deletion keeps all unrelated models`)
    assert.equal(isEquipmentModelEdit(before, after), true, `${type} changes no chunks inside the existing ground window`)
    assert.equal(isCosmeticStationEdit(before, after), false, `${type} still reaches simulation routing`)
    const moved = { ...after, modules: [...before.modules, { ...mod, x: 70 }] }
    assert.equal(retainedModuleIds(after, moved).size, 1024, `${type} movement replaces only the moved model`)
  }
  const future = { ...before, modules: [...before.modules, { id: 'unknown', type: 'future', x: 0, y: 0, z: 0, cfg: {} }] }
  assert.equal(retainedModuleIds(before, future).size, 0, 'future model dependencies must be declared first')
  assert.equal(isEquipmentModelEdit(before, future), false)
  for (const after of [{ ...before, name: 'renamed' }, { ...before, cells: [] },
    { ...before, modules: [...before.modules, createModule('bench', 5000, 0, 0, 'far')] }]) {
    assert.equal(isEquipmentModelEdit(before, after), false, 'station fields, cells and street-window expansion keep their full path')
  }
})

test('coupled equipment rebuilds only dependent neighbours in both edit directions', () => {
  const far = createModule('bench', 90, 90, 0, 'far')
  const cases = [
    [createModule('fence', 0, 0, 0, 'old'), createModule('fence', 1, 0, 0, 'new')],
    [createModule('fence', 0, 0, 0, 'old'), createModule('gate', 1, 0, 0, 'new')],
    [createModule('cubicle', 0, 0, 0, 'old'), createModule('cubicle', 1, 0, 0, 'new')],
    [createModule('tv', 0, 0, 0, 'old', 0), createModule('tv', 0, 0, 0, 'new', 2)],
    [createModule('tactile-guide', 0, 0, 0, 'old'), createModule('tactile-guide', 1, 0, 0, 'new')],
    [{ id: 'old', type: 'glass', x: 0, y: 0, z: 0, rot: 0, w: 1, cfg: { variant: '1x4', curtainHeight: 2 } }, createModule('door', 0, 0, 0, 'new')],
    [{ id: 'old', type: 'glass', x: 0, y: 0, z: 0, rot: 1, w: 1, cfg: { variant: '1x4', curtainHeight: 2 } },
      { id: 'new', type: 'glass', x: 0, y: 0, z: 0, rot: 0, w: 1, cfg: { variant: '1x4', curtainHeight: 2 } }],
    [createModule('tv', 0, 0, 0, 'old'), createModule('hanger-post', 0, 0, 0, 'new')],
  ]
  for (const [old, added] of cases) {
    const before = station([old, far]), after = { ...before, modules: [old, far, added] }
    assert.deepEqual([...retainedModuleIds(before, after)], ['far'], `${old.type}/${added.type}: refresh the dependent model`)
    assert.deepEqual([...retainedModuleIds(after, before)], ['far'], `${old.type}/${added.type}: deletion restores the neighbour geometry`)
  }
  const fence = createModule('fence', 0, -1, 0, 'end'), ramp = createModule('escalator', 0, 0, 0, 'ramp')
  const remoteFence = createModule('fence', 50, 50, 0, 'remote')
  const before = station([fence, remoteFence, far]), after = { ...before, modules: [...before.modules, ramp] }
  assert.deepEqual([...retainedModuleIds(before, after)], ['remote', 'far'], 'a new ramp landing updates only adjacent fence connections')
  const removed = { ...after, cells: [...after.cells, { x: 60, y: 60, z: 2, fill: 'solid' }] }
  assert.equal(retainedModuleIds(after, removed).has('far'), true, 'combined structural/cell edits retain independent remote equipment')
})

test('structural dependencies invalidate changed inputs without rebuilding independent furniture', () => {
  const bench = createModule('bench', 90, 90, 0, 'far')
  const track = { id: 'track', type: 'track', x: 0, y: 0, z: 0, w: 8, d: 3, rot: 0, cfg: { line: '1' } }
  const edge = { id: 'edge', type: 'platform-edge', x: 0, y: 3, z: 0, w: 8, rot: 0, cfg: { line: '1', from: 'track', psd: 'full', side: 'right' } }
  const exit = createModule('exit-covered-2', 0, 0, 0, 'exit')
  const cases = [
    [track, edge], [edge, track],
    [{ id: 'end', type: 'psd-end', x: 0, y: 3, z: 0, rot: 0, cfg: { corner: 'edge', psd: 'full' } }, edge],
    [createModule('pillar', 0, 0, 0, 'pillar'), { ...track, z: createModule('pillar', 0, 0, 0, 'pillar').cfg.height, cfg: { ...track.cfg, bridge: true } }],
    [createModule('hanger-roof', 0, 0, 0, 'hanger'), createModule('roof-canopy', 0, 0, 0, 'roof')],
    [createModule('tv', 0, 0, -10, 'light'), { ...track, z: -5 }],
    [createModule('sidewalk', 0, 0, 0, 'surface'), exit],
    [createModule('lift', 0, 0, 0, 'lift'), createModule('stair-straight', 0, 0, 0, 'stair')],
    [exit, createModule('stair-straight', 0, 0, 0, 'stair')],
    [{ ...createModule('guidepost', 0, 0, 0, 'guide'), cfg: { exitId: 'exit' } }, exit],
  ]
  for (const [dependent, added] of cases) {
    assert.ok(dependent && added)
    const before = station([dependent, bench]), after = { ...before, modules: [...before.modules, added] }
    assert.equal(retainedModuleIds(before, after).has(dependent.id), false, `${dependent.type} reads ${added.type}`)
    assert.equal(retainedModuleIds(before, after).has('far'), true, `${added.type} keeps independent remote furniture`)
  }
})

test('a combined module and cell edit rebuilds only cell-dependent models', () => {
  const near = createModule('stair-straight', 0, 0, 0, 'near')
  const far = createModule('stair-straight', 40, 40, 0, 'far')
  const bench = createModule('bench', 0, 5, 0, 'bench')
  const before = station([near, far, bench])
  const after = { ...before, modules: [...before.modules, createModule('bench', 20, 20, 0, 'added')],
    cells: [...before.cells, { x: 1, y: 0, z: 0, fill: 'solid' }] }
  const retained = retainedModuleIds(before, after)
  assert.equal(retained.has('near'), false, 'a changed cell inside a stair envelope rebuilds its model')
  assert.equal(retained.has('far'), true, 'a remote stair keeps its model')
  assert.equal(retained.has('bench'), true, 'an ordinary bench reads its own footprint, not the cell')
  assert.equal(retained.has('added'), false, 'the added model still builds')
})

function withDrawing(run) {
  const previous = globalThis.document
  globalThis.document = { createElement() { const node = { width: 512, height: 256 }, { g } = stubCanvas(); g.canvas = node; node.getContext = () => g; return node } }
  const mats = createModelMaterials(), blob = new THREE.MeshBasicMaterial()
  const ctx = new SceneContextData(new THREE.Scene(), { blob, finish: () => mats.white, owns: () => false }, mats, null)
  const modules = new ModuleSystem(ctx)
  modules.ghost = { clearFencePreview() {} }
  modules.plates = { retainTvPlates() {}, retainSignPlates() {}, retainDecorPlates() {}, clearTvPlates() {}, clearSignPlates() {}, clearDecorPlates() {}, ownsTexture: () => false, adScreens: [], tvScreens: [] }
  modules.trains = { psdGroups: [] }; modules.lifts = { escalatorRolls: [], liftRigs: [], liftPickMeshes: [] }
  modules.clocks = { clockRigs: [] }; modules.crowd = { gateWings: [], swingDoors: [], activitySinks: [] }
  try { run({ mats, ctx, modules }) }
  finally { modules.clearModules(); modules.batches.clear(); disposeModelMaterials(mats); blob.dispose(); globalThis.document = previous }
}

test('structural edits leave remote sign pixels intact; changed boards and lines repaint', () => withDrawing(({ ctx }) => {
  const front = [{ id: 'text', kind: 'text', text: 'East', x: 0, y: .35, scale: 1, side: 'both' }]
  const sign = createModule('sign-ceiling', 0, 0, 0, 'sign')
  sign.cfg = { ...sign.cfg, front, back: [] }
  const data = station([sign]), plates = new PlateSystem(ctx)
  ctx.stationData = data
  const material = plates.makeSignPlate(sign.id, front, 'left', signBoardsPanel({ front, back: [] }))
  const version = material.map.version
  const placed = { ...data, modules: [sign, createModule('stair-straight', 60, 60, 0, 'stairs')] }
  ctx.stationData = placed
  plates.redrawSignPlates(data)
  assert.equal(material.map.version, version, 'placing structure does not upload every sign texture')
  const edited = { ...placed, modules: [{ ...sign, cfg: { ...sign.cfg, front: [{ ...front[0], text: 'West' }] } }, placed.modules[1]] }
  ctx.stationData = edited
  plates.redrawSignPlates(placed)
  assert.equal(material.map.version, version + 1, 'changed board repaints its retained texture')
  ctx.stationData = { ...edited, lines: [{ id: '1', color: '#ff0000' }] }
  plates.redrawSignPlates(edited)
  assert.equal(material.map.version, version + 1, 'a text-only sign does not upload for an unrelated line edit')
  plates.clearSignPlates()
}))

test('metadata repaint retains model geometry, TV allocations and unrelated line pixels', () => withDrawing(({ctx,modules}) => {
  const plates = new PlateSystem(ctx)
  modules.plates = plates
  const edge=id=>({id:'edge'+id,type:'platform-edge',x:0,y:Number(id)*5,z:0,w:16,cfg:{line:id,side:'left',dir:'up',name:'Platform',psd:'full'}})
  const before={...station([edge('1'),edge('2'),createModule('bench',30,0,0,'bench'),createModule('exit',0,0,0,'exit')].filter(Boolean)),lines:[defaultLine('1','up'),defaultLine('2','up')]}
  ctx.stationData=before;modules.buildModules(before,new Set())
  const roots=new Map(modules.moduleMeshes.children.filter(g=>g.userData.moduleId).map(g=>[g.userData.moduleId,g]))
  const geometry=[];for(const root of roots.values())root.traverse(m=>{if(m.isMesh)geometry.push([m,m.geometry])})
  const maps=id=>{const out=new Set();roots.get(id).traverse(m=>{if(m.isMesh)for(const mat of Array.isArray(m.material)?m.material:[m.material])if(mat.map)out.add(mat.map)});return [...out]}
  const first=maps('edge1').map(map=>[map,map.version]), other=maps('edge2').map(map=>[map,map.version])
  plates.retainTvPlates(before)
  const texture=plates.makeTvPlate('tv',0,0), version=texture.version
  const after={...before,lines:before.lines.map(l=>l.id==='1'?{...l,upTerminus:'New destination'}:l)}
  ctx.stationData=after
  const keep=modules.repaintPresentation(after,modules.presentationKeepIds(after))
  assert.equal(keep.size,after.modules.length,'all artwork updates retain their source model')
  modules.updatePopulationData(after)
  for(const [id,root] of roots)assert.equal(modules.moduleMeshes.children.find(g=>g.userData.moduleId===id),root)
  for(const [mesh,buffer] of geometry)assert.equal(mesh.geometry,buffer)
  assert.ok(first.some(([map,v])=>map.version>v),'changed line headers repaint')
  assert.ok(other.every(([map,v])=>map.version===v),'other line headers retain their pixels')
  plates.retainTvPlates({...after,modules:[...after.modules,{id:'tv',type:'tv',x:0,y:0,z:0,cfg:{}}]})
  assert.equal(plates.tvPlates.get('tv'),texture,'metadata preserves texture identity')
  assert.equal(texture.version,version)
  plates.clearTvPlates()
}))

test('real ModuleSystem preserves remote geometry and owned material allocations across equipment edits', () => withDrawing(({ modules }) => {
  const before = station([createModule('tvm', 0, 0, 0, 'machine'), createModule('cubicle', 10, 0, 0, 'cubicle')])
  modules.buildModules(before, new Set())
  const roots = modules.moduleMeshes.children.filter(g => g.userData.moduleId)
  let released = 0
  for (const root of roots) {
    root.traverse(o => { if (o.isMesh) o.geometry.addEventListener('dispose', () => released++) })
    for (const mat of root.userData.ownedMaterials) mat.addEventListener('dispose', () => released++)
  }
  for (const type of equipment) {
    const added = { ...before, modules: [...before.modules, createModule(type, 60, 60, 0, 'added')] }
    // Booth/roof/gates use the same real build factory; this is not a mock of retention.
    modules.buildModules(added, new Set(), true)
    for (const root of roots) assert.ok(modules.moduleMeshes.children.includes(root), `${type} keeps the existing machine and cubicle`)
    assert.equal(released, 0)
    modules.buildModules(before, new Set(), true)
  }
}))

test('equipment replacements retain complete track inputs until a cell edit invalidates them',()=>withDrawing(({modules})=>{
  const guide=createModule('guidepost',0,0,0,'guide'),bench=createModule('bench',1,0,0,'bench')
  const before={...station([guide,bench]),cells:[{x:4,y:4,z:0,fill:'solid',finish:{top:'floor.track'}}]}
  const build=modules.buildModel.bind(modules),inputs=[]
  modules.buildModel=(mod,ctx)=>{inputs.push(ctx.trackCells);return build(mod,ctx)}
  modules.buildModules(before,new Set())
  const prepared=inputs[0]
  assert.ok(prepared.has('4,4,0'))
  inputs.length=0
  const moved={...before,modules:[guide,{...bench,x:2}]}
  modules.buildModules(moved,new Set(),true)
  assert.ok(inputs.length)
  assert.ok(inputs.every(input=>input===prepared),'moving equipment does not re-enumerate unchanged rail beds')
  const changed={...moved,cells:[...moved.cells,{x:5,y:4,z:0,fill:'solid',finish:{top:'floor.track'}}]}
  modules.buildModules(changed,new Set(),true)
  inputs.length=0
  modules.buildModules({...changed,modules:[guide,{...bench,x:3}]},new Set(),true)
  assert.ok(inputs.every(input=>input.has('5,4,0')&&input!==prepared),'the next build receives actual edited rail inputs')
}))

test('a translated flat walkway retains its model and band phase with fresh-equivalent world bounds',()=>withDrawing(({modules,mats})=>{
  const belt=createModule('walkway',0,0,0,'belt',0,'up',undefined,{walkwayLength:'long'})
  const before=station([belt])
  modules.buildModules(before,new Set())
  const root=modules.moduleMeshes.children.find(g=>g.userData.moduleId==='belt'),roll=root.userData.escalator
  roll.phase=.42
  let disposed=0;root.traverse(o=>{if(o.isMesh)o.geometry.addEventListener('dispose',()=>disposed++)})
  for(const [x,y]of [[5,8],[0,0],[-8,3]]){
    const moved={...belt,x,y,from:{...belt.from,x:belt.from.x+x,y:belt.from.y+y},to:{...belt.to,x:belt.to.x+x,y:belt.to.y+y}}
    const data={...before,modules:[moved]}
    modules.buildModules(data,new Set(),true)
    assert.equal(modules.moduleMeshes.children.find(g=>g.userData.moduleId==='belt'),root)
    assert.equal(root.userData.escalator,roll)
    assert.equal(roll.phase,.42,'moving a belt keeps its running-band state')
    assert.equal(modules.lifts.escalatorRolls.filter(r=>r===roll).length,1)
    const fresh=buildModule(moved,{mats,data,trackCells:new Set(),owned:[]})
    const actualBox=new THREE.Box3().setFromObject(root),freshBox=new THREE.Box3().setFromObject(fresh)
    assert.ok(actualBox.min.distanceTo(freshBox.min)<1e-5&&actualBox.max.distanceTo(freshBox.max)<1e-5)
    disposeObject(fresh)
  }
  assert.equal(disposed,0)
  const resized={...belt,to:{...belt.to,y:belt.to.y+4}}
  modules.buildModules({...before,modules:[resized]},new Set(),true)
  assert.notEqual(modules.moduleMeshes.children.find(g=>g.userData.moduleId==='belt'),root,'changed run geometry rebuilds')
  assert.ok(disposed>0)
}))

test('guidepost moves and undo retain their ink and geometry while label changes rebuild', () => withDrawing(({ modules }) => {
  let selection,selectionDisposed=0
  modules.prepareSelection(()=>{
    selection=modules.selectionHelper
    assert.equal(selection.visible,true)
    selection.material.addEventListener('dispose',()=>selectionDisposed++)
  })
  assert.equal(selection.visible,false,'opening preparation never presents the helper')
  const guide=createModule('guidepost',0,0,0,'guide'),before=station([guide])
  modules.buildModules(before,new Set())
  const root=modules.moduleMeshes.children.find(g=>g.userData.moduleId==='guide')
  const materials=[...root.userData.ownedMaterials],textures=materials.map(m=>m.map).filter(Boolean)
  assert.ok(textures.length>0,'the actual guidepost has printed faces')
  const versions=textures.map(t=>t.version),geometry=[]
  modules.setSelection('guide')
  assert.equal(modules.selectionHelper,selection)
  modules.setMovingModule('guide')
  assert.equal(selection.visible,false)
  modules.setMovingModule(null)
  assert.equal(selection.visible,true)
  let disposed=0
  root.traverse(o=>{if(o.isMesh){geometry.push(o.geometry);o.geometry.addEventListener('dispose',()=>disposed++)}})
  textures.forEach(t=>t.addEventListener('dispose',()=>disposed++))
  for(const mod of [{...guide,x:8,y:9,z:5,rot:1},guide,{...guide,x:-8,y:-9,rot:3}]){
    modules.buildModules({...before,modules:[mod]},new Set(),true)
    assert.equal(modules.moduleMeshes.children.find(g=>g.userData.moduleId==='guide'),root)
    assert.deepEqual(root.position.toArray(),[mod.x+.5,mod.y+.5,mod.z+1])
    assert.equal(root.rotation.z,(mod.rot??0)*Math.PI/2)
    assert.deepEqual(root.userData.levelZs,[mod.z])
    const current=[];root.traverse(o=>{if(o.isMesh)current.push(o.geometry)})
    assert.deepEqual(current,geometry)
    assert.deepEqual(root.userData.ownedMaterials,materials)
    assert.deepEqual(textures.map(t=>t.version),versions,'moving uploads no new ink')
    assert.equal(disposed,0)
  }
  const renamed={...before,name:'New station'}
  modules.buildModules(renamed,new Set(),true)
  assert.notEqual(modules.moduleMeshes.children.find(g=>g.userData.moduleId==='guide'),root)
  assert.ok(disposed>0,'replaced artwork is released')
  const renamedRoot=modules.moduleMeshes.children.find(g=>g.userData.moduleId==='guide')
  modules.buildModules({...renamed,modules:[{...guide,x:3,cfg:{exitId:'new-exit'}}]},new Set(),true)
  assert.notEqual(modules.moduleMeshes.children.find(g=>g.userData.moduleId==='guide'),renamedRoot,'a different exit binding needs its own ink')
  assert.equal(selectionDisposed,0,'pickup, drop and replacement keep the compiled line material')
  modules.disposeSelection()
  assert.equal(selectionDisposed,1)
}))

test('moving hides only the picked contact shadow and restores it on cancel or drop', () => withDrawing(({ modules }) => {
  const benches = [createModule('bench', 0, 0, 0, 'a'), createModule('bench', 2, 0, 0, 'b')]
  const before = station(benches)
  modules.buildModules(before, new Set())
  const blob = modules.moduleMeshes.children.find(g => g.userData.contactBlobKey)
  const matrix = index => { const m = new THREE.Matrix4(); blob.getMatrixAt(index, m); return m }
  const original = matrix(0).clone(), other = matrix(1).clone()
  modules.setMovingModule('a')
  assert.equal(matrix(0).elements[0], 0)
  assert.deepEqual(matrix(1).elements, other.elements)
  modules.setMovingModule(null)
  assert.deepEqual(matrix(0).elements, original.elements)
  modules.setMovingModule('a')
  modules.buildModules({ ...before, modules: [{ ...benches[0], x: 4 }, benches[1]] }, new Set(), true)
  modules.setMovingModule(null)
  assert.equal(matrix(0).elements[12], 4.5)
  assert.notEqual(matrix(0).elements[0], 0)
  assert.deepEqual(matrix(1).elements, other.elements)
}))

test('fence runs and corners do not allocate broad contact shadows', () => withDrawing(({ modules }) => {
  const types = ['fence', 'fence-steel-blue', 'fence-iron', 'fence-gate', 'noise-barrier', 'noise-barrier-half', 'noise-barrier-railing']
  const bench = createModule('bench', 8, 0, 0, 'bench')
  for (const type of types) {
    const fence = [createModule(type, 0, 0, 0, 'a'), createModule(type, 1, 0, 0, 'b'), createModule(type, 1, 1, 0, 'c')]
    modules.buildModules(station([...fence, bench]), new Set(), true)
    const shadows = modules.moduleMeshes.children.filter(g => g.userData.contactBlobKey)
    assert.deepEqual(shadows.flatMap(g => g.userData.contactBlobIds), ['bench'], type)
    modules.setMovingModule('b')
    modules.setMovingModule(null)
    modules.buildModules(station([fence[0], bench]), new Set(), true)
    assert.deepEqual(modules.moduleMeshes.children.filter(g => g.userData.contactBlobKey).flatMap(g => g.userData.contactBlobIds), ['bench'], type)
  }
}))

test('thin fixtures use their feet for contact shadows rather than their upper geometry', () => withDrawing(({ modules }) => {
  for (const type of ['hanger-post', 'cctv-post', 'traffic-light', 'rail-signal']) for (let rot = 0; rot < 4; rot++) {
    const mod = createModule(type, 3, 4, 0, 'fixture', rot, 8)
    modules.buildModules(station([mod]), new Set(), true)
    const root = modules.moduleMeshes.children.find(g => g.userData.moduleId === 'fixture')
    const shadow = modules.moduleMeshes.children.find(g => g.userData.contactBlobKey)
    const bounds = root.userData.contactShadowBounds
    assert.ok(root.userData.contactShadowBase, type)
    const matrix = new THREE.Matrix4(); shadow.getMatrixAt(0, matrix)
    assert.ok(Math.abs(matrix.elements[12] - (bounds.min.x + bounds.max.x) / 2) < 1e-5, type)
    assert.ok(Math.abs(matrix.elements[13] - (bounds.min.y + bounds.max.y) / 2) < 1e-5, type)
    assert.ok(Math.abs(matrix.elements[0] * 1.24 - (bounds.max.x - bounds.min.x + .35)) < 1e-5, type)
    assert.ok(Math.abs(matrix.elements[5] * 1.24 - (bounds.max.y - bounds.min.y + .35)) < 1e-5, type)
  }
}))

test('virtual exits and guideposts fit their contact shadows to their pylon foot across every city style and rotation', () => withDrawing(({ modules }) => {
  const virtual = createModule('exit-virtual', 3, 4, 0, 'vexit', 0)
  assert.equal(blobRadius(virtual), blobRadius('guidepost'), 'virtual exit shares the guidepost fallback radius, not the 1.5 head-house radius')
  assert.ok(blobRadius(virtual) < blobRadius('exit'), 'virtual exit fallback radius is smaller than a full head-house')
  for (const cityStyle of CITY_STYLE_IDS) for (let rot = 0; rot < 4; rot++) {
    const vmod = createModule('exit-virtual', 3, 4, 0, 'vexit', rot)
    const gmod = createModule('guidepost', 3, 4, 0, 'guide', rot)
    modules.buildModules({ ...station([vmod]), cityStyle }, new Set(), false)
    const vroot = modules.moduleMeshes.children.find(g => g.userData.moduleId === 'vexit')
    const vshadow = modules.moduleMeshes.children.find(g => g.userData.contactBlobKey)
    assert.ok(vroot.userData.contactShadowBase, `${cityStyle} rot ${rot}: virtual exit captures its foot base`)
    const vbounds = vroot.userData.contactShadowBounds
    const vmatrix = new THREE.Matrix4(); vshadow.getMatrixAt(0, vmatrix)
    assert.ok(Math.abs(vmatrix.elements[12] - (vbounds.min.x + vbounds.max.x) / 2) < 1e-5, `${cityStyle} rot ${rot}: cx`)
    assert.ok(Math.abs(vmatrix.elements[13] - (vbounds.min.y + vbounds.max.y) / 2) < 1e-5, `${cityStyle} rot ${rot}: cy`)
    assert.ok(Math.abs(vmatrix.elements[0] * 1.24 - (vbounds.max.x - vbounds.min.x + .35)) < 1e-5, `${cityStyle} rot ${rot}: width`)
    assert.ok(Math.abs(vmatrix.elements[5] * 1.24 - (vbounds.max.y - vbounds.min.y + .35)) < 1e-5, `${cityStyle} rot ${rot}: depth`)
    // Even Chongqing's 1.58 m overhead banner keeps a compact shaft shadow, never a 1.86 m head-house blob.
    assert.ok(vmatrix.elements[0] * 1.24 < 1.2 && vmatrix.elements[5] * 1.24 < 1.2, `${cityStyle} rot ${rot}: compact shadow`)

    modules.buildModules({ ...station([gmod]), cityStyle }, new Set(), false)
    const gshadow = modules.moduleMeshes.children.find(g => g.userData.contactBlobKey)
    const gmatrix = new THREE.Matrix4(); gshadow.getMatrixAt(0, gmatrix)
    for (let i = 0; i < 16; i++) {
      assert.ok(Math.abs(vmatrix.elements[i] - gmatrix.elements[i]) < 1e-5, `${cityStyle} rot ${rot}: virtual exit matches guidepost shadow[${i}]`)
    }
  }
  // Moving and rotating a retained guidepost updates its foot-fitted shadow in place.
  const start = createModule('guidepost', 2, 2, 0, 'guide', 0)
  const doc = { ...station([start]), cityStyle: 'guangzhou' }
  modules.buildModules(doc, new Set(), false)
  const root = modules.moduleMeshes.children.find(g => g.userData.moduleId === 'guide')
  const moved = { ...start, x: 6, y: 5, rot: 1 }
  modules.buildModules({ ...doc, modules: [moved] }, new Set(), true)
  assert.equal(modules.moduleMeshes.children.find(g => g.userData.moduleId === 'guide'), root, 'guidepost root stays retained')
  const movedShadow = modules.moduleMeshes.children.find(g => g.userData.contactBlobKey)
  const movedMatrix = new THREE.Matrix4(); movedShadow.getMatrixAt(0, movedMatrix)
  const movedBounds = root.userData.contactShadowBounds
  assert.ok(Math.abs(movedMatrix.elements[12] - (movedBounds.min.x + movedBounds.max.x) / 2) < 1e-5, 'moved cx follows rotated foot')
  assert.ok(Math.abs(movedMatrix.elements[13] - (movedBounds.min.y + movedBounds.max.y) / 2) < 1e-5, 'moved cy follows rotated foot')
  assert.ok(Math.abs(movedMatrix.elements[0] * 1.24 - (movedBounds.max.x - movedBounds.min.x + .35)) < 1e-5, 'moved width swaps on 90° turn')
  assert.ok(Math.abs(movedMatrix.elements[5] * 1.24 - (movedBounds.max.y - movedBounds.min.y + .35)) < 1e-5, 'moved depth swaps on 90° turn')
}))

test('fare gate shadows follow the offset plinth through every rotation', () => withDrawing(({ modules }) => {
  const centers = [[3.15, 4.5], [3.5, 4.15], [3.85, 4.5], [3.5, 4.85]]
  for (const type of ['gate', 'gate-new']) for (let rot = 0; rot < 4; rot++) {
    const mod = createModule(type, 3, 4, 0, 'gate', rot)
    modules.buildModules(station([mod]), new Set(), true)
    const shadow = modules.moduleMeshes.children.find(g => g.userData.contactBlobKey)
    const transform = new THREE.Matrix4()
    shadow.getMatrixAt(0, transform)
    const [x, y] = centers[rot]
    assert.ok(Math.abs(transform.elements[12] - x) < 1e-5)
    assert.ok(Math.abs(transform.elements[13] - y) < 1e-5)
    const [width, depth] = rot % 2 ? [1.556, .404] : [.404, 1.556]
    assert.ok(Math.abs(transform.elements[0] * 1.24 - width) < 1e-5)
    assert.ok(Math.abs(transform.elements[5] * 1.24 - depth) < 1e-5)
  }
}))

test('trees cast a small trunk contact shadow and doors and courts cast none', () => withDrawing(({ modules }) => {
  const tree = createModule('tree', 3, 4, 0, 'tree')
  for (const type of ['door-glass-1', 'court-divider', 'court-badminton', 'court-pickleball']) {
    modules.buildModules(station([tree, createModule(type, 10, 10, 0, 'fixture')]), new Set(), true)
    const shadow = modules.moduleMeshes.children.find(g => g.userData.contactBlobKey)
    assert.deepEqual(shadow.userData.contactBlobIds, ['tree'], type)
    const matrix = new THREE.Matrix4(); shadow.getMatrixAt(0, matrix)
    assert.ok(Math.abs(matrix.elements[0] - .4) < 1e-5)
    assert.ok(Math.abs(matrix.elements[5] - .4) < 1e-5)
  }
}))

test('shelf shadows follow the rendered footprint in every rotation', () => withDrawing(({ modules }) => {
  for (const variant of SHELF_VARIANTS) for (let rot = 0; rot < 4; rot++) {
    const shelf = { ...createModule(`shelf-${variant}`, 3, 4, 0, 'books'), rot }
    modules.buildModules(station([shelf]), new Set(), true)
    const root = modules.moduleMeshes.children.find(g => g.userData.moduleId === 'books')
    const shadow = modules.moduleMeshes.children.find(g => g.userData.contactBlobKey)
    const bounds = new THREE.Box3().setFromObject(root)
    const matrix = new THREE.Matrix4(); shadow.getMatrixAt(0, matrix)
    const e = matrix.elements
    assert.ok(Math.abs(e[12] - (bounds.min.x + bounds.max.x) / 2) < 1e-5)
    assert.ok(Math.abs(e[13] - (bounds.min.y + bounds.max.y) / 2) < 1e-5)
    assert.ok(Math.abs(e[0] * 1.24 - (bounds.max.x - bounds.min.x + .12)) < 1e-5)
    assert.ok(Math.abs(e[5] * 1.24 - (bounds.max.y - bounds.min.y + .12)) < 1e-5)
    modules.setMovingModule('books')
    const hidden = new THREE.Matrix4(); shadow.getMatrixAt(0, hidden)
    assert.equal(hidden.elements[0], 0)
    modules.setMovingModule(null)
    const restored = new THREE.Matrix4(); shadow.getMatrixAt(0, restored)
    assert.deepEqual(restored.elements, matrix.elements)
  }
}))

test('bins and extinguisher cabinets shadow their actual rotated footprint', () => withDrawing(({ modules }) => {
  for (const type of ['bin', 'extinguisher-compact', 'extinguisher', 'extinguisher-glass']) for (let rot = 0; rot < 4; rot++) {
    const mod = createModule(type, 3, 4, 0, 'fixture', rot)
    modules.buildModules(station([mod]), new Set(), true)
    const root = modules.moduleMeshes.children.find(g => g.userData.moduleId === 'fixture')
    const shadow = modules.moduleMeshes.children.find(g => g.userData.contactBlobKey)
    const bounds = new THREE.Box3().setFromObject(root)
    const matrix = new THREE.Matrix4(); shadow.getMatrixAt(0, matrix)
    const e = matrix.elements
    assert.ok(Math.abs(e[12] - (bounds.min.x + bounds.max.x) / 2) < 1e-5, type)
    assert.ok(Math.abs(e[13] - (bounds.min.y + bounds.max.y) / 2) < 1e-5, type)
    assert.ok(Math.abs(e[0] * 1.24 - (bounds.max.x - bounds.min.x + .12)) < 1e-5, type)
    assert.ok(Math.abs(e[5] * 1.24 - (bounds.max.y - bounds.min.y + .12)) < 1e-5, type)
    modules.setMovingModule('fixture')
    const hidden = new THREE.Matrix4(); shadow.getMatrixAt(0, hidden)
    assert.equal(hidden.elements[0], 0, type)
    modules.setMovingModule(null)
    const restored = new THREE.Matrix4(); shadow.getMatrixAt(0, restored)
    assert.deepEqual(restored.elements, matrix.elements, type)
  }
}))

test('contact shadows retain buffers, upload only changed instances and dispose exactly once', () => withDrawing(({ modules, ctx }) => {
  const benches = Array.from({ length: 3 }, (_, i) => createModule('bench', i * 2, 0, 0, `bench-${i}`))
  const upper = createModule('bench', 0, 0, 5, 'upper')
  const before = station([...benches, upper])
  modules.buildModules(before, new Set())
  const blob = z => modules.moduleMeshes.children.find(g => g.userData.contactBlobKey && g.userData.levelZs[0] === z)
  const lowerBlob = blob(0), upperBlob = blob(5)
  assert.equal(lowerBlob.userData.ground, true)
  assert.equal(upperBlob.userData.ground, false)
  const level = new LevelSystem(ctx)
  for (const mode of [{}, {hideUI:true}, {cutaway:true}]) {
    Object.assign(ctx, {hideUI:false, cutaway:false, activeZ:5, ghost:true}, mode)
    ctx.hideGround = true
    level.applyGroupLevel(lowerBlob, 'module')
    level.applyGroupLevel(upperBlob, 'module')
    assert.equal(lowerBlob.visible, false, 'street shadows disappear in every view')
    assert.equal(upperBlob.visible, true, 'station floor shadows remain')
    ctx.hideGround = false
    level.applyGroupLevel(lowerBlob, 'module')
    assert.equal(lowerBlob.visible, !!(mode.hideUI || mode.cutaway), 'street shadows return only in whole-station views')
  }
  let meshesReleased = 0, geometriesReleased = 0
  lowerBlob.addEventListener('dispose', () => meshesReleased++)
  lowerBlob.geometry.addEventListener('dispose', () => geometriesReleased++)
  const upperVersion = upperBlob.instanceMatrix.version
  lowerBlob.instanceMatrix.clearUpdateRanges() // As after the renderer's upload.
  const added = { ...before, modules: [...before.modules, createModule('bench', 8, 0, 0, 'fourth')] }
  modules.buildModules(added, new Set(), true)
  assert.equal(blob(0), lowerBlob, 'spare capacity retains the geometry and instance buffer')
  assert.equal(blob(5), upperBlob, 'another storey keeps its shadow allocation')
  assert.equal(upperBlob.instanceMatrix.version, upperVersion, 'untouched storey uploads nothing')
  assert.deepEqual(lowerBlob.instanceMatrix.updateRanges, [{ start: 48, count: 16 }], 'only the appended matrix uploads')
  const moved = { ...added, modules: added.modules.map(m => m.id === 'bench-1' ? { ...m, x: 12 } : m) }
  lowerBlob.instanceMatrix.clearUpdateRanges()
  modules.buildModules(moved, new Set(), true)
  assert.deepEqual(lowerBlob.instanceMatrix.updateRanges, [{ start: 16, count: 16 }], 'moving a piece updates one shadow')
  const matrix = new THREE.Matrix4()
  lowerBlob.getMatrixAt(1, matrix)
  assert.equal(matrix.elements[12], 12.5)
  const grown = { ...moved, modules: [...moved.modules, createModule('bench', 14, 0, 0, 'fifth')] }
  modules.buildModules(grown, new Set(), true)
  assert.notEqual(blob(0), lowerBlob, 'growth replaces a full buffer')
  assert.equal(meshesReleased, 1)
  assert.equal(geometriesReleased, 1)
  const expanded = blob(0)
  const shrunken = station([benches[0], upper])
  modules.buildModules(shrunken, new Set(), true)
  assert.notEqual(blob(0), expanded, 'large deletions release excessive spare capacity')
  assert.equal(blob(0).instanceMatrix.count, 1, 'retained capacity stays bounded after deletion')
  modules.buildModules(station([upper]), new Set(), true)
  assert.equal(blob(0), undefined, 'the last removed piece drops its shadow batch')
  assert.equal(blob(5), upperBlob)
  modules.clearModules()
  assert.equal(meshesReleased, 1, 'a previously evicted buffer is never disposed twice')
  assert.equal(geometriesReleased, 1)
}))

test('ceiling fixtures never allocate contact shadows while floor-mounted variants keep theirs', () => withDrawing(({ modules, ctx }) => {
  modules.plates = new PlateSystem(ctx)
  const hung = ['light-circular', 'light-rectangular', 'vent', 'clock', 'cctv', 'cctv-dome', 'cctv-ptz', 'sign-ceiling', 'monitor-ceiling', 'hanger-roof']
    .map((type, i) => createModule(type, i * 4, 0, 0, `hung-${i}`))
  const standing = ['bench', 'tvm', 'cctv-post', 'hanger-post']
    .map((type, i) => createModule(type, i * 4, 8, 0, `standing-${i}`))
  modules.buildModules(station(hung), new Set())
  const blobs = () => modules.moduleMeshes.children.filter(root => root.userData.contactBlobKey !== undefined)
  assert.equal(blobs().length, 0, 'hanging fixtures create no shadow meshes or instance buffers')
  modules.buildModules(station([...hung, ...standing]), new Set(), true)
  assert.equal(blobs().reduce((sum, root) => sum + root.count, 0), standing.length, 'only standing equipment contributes shadows after append')
  modules.buildModules(station([...hung, ...standing.slice(0, 1)]), new Set(), true)
  assert.equal(blobs().reduce((sum, root) => sum + root.count, 0), 1, 'rebuilding retained shadows keeps ceiling fixtures excluded')
}))

test('all mounted catalogue fixtures remain free of contact shadows across edits', () => withDrawing(({ modules, ctx }) => {
  modules.plates = new PlateSystem(ctx)
  ctx.ads = { adFace: (_slug, w, h) => ({ geometry: new THREE.PlaneGeometry(w, h), material: ctx.modelMats.white }) }
  const mounted = SINGLE_MODEL_OPTIONS.map((option, i) => createModule(option.id, i * 10, 0, 0, `mounted-${i}`))
    .filter(mod => isWallMounted(mod) || isCeilingHung(mod))
  assert.ok(mounted.some(mod => mod.type === 'monitor' && mod.cfg.mount === 'wall'))
  assert.ok(mounted.some(mod => mod.type === 'urinal'))
  const blobs = () => modules.moduleMeshes.children.filter(root => root.userData.contactBlobKey !== undefined)
  modules.buildModules(station(mounted), new Set())
  assert.equal(blobs().length, 0, 'wall and ceiling fixtures allocate no contact shadows')
  const bench = createModule('bench', 0, 10, 0, 'standing')
  modules.buildModules(station([...mounted, bench]), new Set(), true)
  assert.equal(blobs().reduce((sum, root) => sum + root.count, 0), 1, 'standing furniture still allocates a shadow')
  modules.buildModules(station(mounted.map(mod => ({ ...mod, z: mod.z + 5 }))), new Set(), true)
  assert.equal(blobs().length, 0, 'moving mounted fixtures and removing the standing item leaves no shadows')
}))

test('wall-mounted exit nameplates never allocate floor shadows across mount heights and edits', () => withDrawing(({ modules }) => {
  const exit = createModule('exit', 0, 0, 0, 'exit')
  const wallExit = { ...exit, cfg: { ...exit.cfg, style: 'doorway', mountZ: 4 } }
  const blobs = () => modules.moduleMeshes.children.filter(root => root.userData.contactBlobKey !== undefined)
  modules.buildModules(station([wallExit]), new Set())
  assert.equal(blobs().length, 0)
  modules.buildModules(station([{ ...wallExit, cfg: { ...wallExit.cfg, mountZ: 8 } }]), new Set(), true)
  assert.equal(blobs().length, 0, 'raising a wall plate does not add a floor shadow')
  modules.buildModules(station([exit]), new Set(), true)
  assert.equal(blobs().reduce((sum, root) => sum + root.count, 0), 1, 'a freestanding entrance retains its contact shadow')
  modules.buildModules(station([wallExit]), new Set(), true)
  assert.equal(blobs().length, 0, 'changing back to a wall plate removes the old shadow')
}))

test('equipment shadow matrices stay above the support block instead of intersecting its triangular cut', () => withDrawing(({ modules }) => {
  const pieces = [0, 5, -10].map((z, i) => createModule('bench', i * 3, 0, z, `bench-${z}`))
  modules.buildModules(station(pieces), new Set())
  const matrix = new THREE.Matrix4()
  for (const root of modules.moduleMeshes.children.filter(root => root.userData.contactBlobKey !== undefined)) {
    root.getMatrixAt(0, matrix)
    const z = root.userData.levelZs[0]
    assert.ok(Math.abs(matrix.elements[14] - (z + 1.012)) < 1e-6, 'shadow follows the model foot plane above the entire block, including its slope')
  }
}))

test('tactile paving and floor markings never allocate equipment shadows', () => withDrawing(({ modules }) => {
  const tiles = ['tactile-guide', 'tactile-warning', 'tactile-warning-strip', 'floor-mark-boarding', 'floor-mark-waiting', 'floor-mark-direction'].map((type, i) => createModule(type, i, 0, 1, `tile-${i}`))
  const blobs = () => modules.moduleMeshes.children.filter(root => root.userData.contactBlobKey !== undefined)
  modules.buildModules(station(tiles), new Set())
  assert.equal(blobs().length, 0, 'floor decoration creates no dark blobs along the paving')
  modules.buildModules(station([...tiles, createModule('bench', 8, 0, 1, 'bench')]), new Set(), true)
  assert.equal(blobs().reduce((sum, root) => sum + root.count, 0), 1, 'standing furniture retains its shadow after append')
}))

test('PSD infill and elevated cover panels never allocate contact shadows', () => withDrawing(({ modules }) => {
  const panels = ['psd-end', 'psd-end-cover'].map((type, i) => createModule(type, i * 4, 0, i * 4, type))
  modules.buildModules(station(panels), new Set())
  const blobs = () => modules.moduleMeshes.children.filter(root => root.userData.contactBlobKey !== undefined)
  assert.equal(blobs().length, 0, 'PSD panels create no shadow meshes at floor or header height')
  modules.buildModules(station([...panels, createModule('bench', 12, 0, 0, 'bench')]), new Set(), true)
  assert.equal(blobs().reduce((sum, root) => sum + root.count, 0), 1, 'standing furniture retains its shadow')
}))

test('equipment contact shadows draw only on the active floor band and restore in presentation views', () => withDrawing(({ modules, ctx }) => {
  modules.buildModules(station([1, 6, 11].map(z => createModule('bench', 0, 0, z, `bench-${z}`))), new Set())
  const blobs = modules.moduleMeshes.children.filter(root => root.userData.contactBlobKey !== undefined)
  const buffers = blobs.map(root => root.instanceMatrix)
  const level = new LevelSystem(ctx)
  for (const activeZ of [0, 5, 10]) for (const ghost of [false, true]) {
    Object.assign(ctx, { activeZ, ghost, hideUI: false, cutaway: false, hideGround: false })
    for (const root of blobs) level.applyGroupLevel(root, 'module')
    assert.deepEqual(blobs.filter(root => root.visible).map(root => root.userData.levelZs[0]), [activeZ + 1])
  }
  for (const mode of [{ hideUI: true, cutaway: false }, { hideUI: false, cutaway: true }]) {
    Object.assign(ctx, mode)
    for (const root of blobs) level.applyGroupLevel(root, 'module')
    assert.ok(blobs.every(root => root.visible), 'whole-station views restore every shadow batch')
  }
  assert.deepEqual(blobs.map(root => root.instanceMatrix), buffers, 'visibility changes preserve GPU allocations')
}))

function geometryOf(root) {
  root.updateMatrixWorld(true)
  const rows = []
  root.traverse(o => { if (o.isMesh) rows.push({ matrix: [...o.matrixWorld.elements],
    positions: [...o.geometry.attributes.position.array], normals: [...o.geometry.attributes.normal.array],
    indices: o.geometry.index ? [...o.geometry.index.array] : null }) })
  return rows
}

test('retained rebuilds match fresh joined fence, cubicle and curtain geometry after addition and deletion', () => withDrawing(({ modules }) => {
  const gate = { ...createModule('gate', 0, 0, 0, 'gate'), cfg: { door: 'fence', dir: 'both' } }
  const vertical = { id: 'vertical', type: 'glass', x: 0, y: 0, z: 0, rot: 1, w: 1, cfg: { variant: '1x4', curtainHeight: 2 } }
  for (const [old, neighbour] of [
    [createModule('fence', 0, 0, 0, 'fence'), createModule('fence', 1, 0, 0, 'new')],
    [gate, createModule('fence', 1, 0, 0, 'new')],
    [createModule('cubicle', 1, 0, 0, 'cubicle'), createModule('cubicle', 0, 0, 0, 'new')],
    [vertical, { ...vertical, id: 'horizontal', rot: 0 }],
    [{ ...vertical, rot: 0 }, createModule('door', 0, 0, 0, 'door')],
  ]) {
    const before = station([old]), after = { ...before, modules: [old, neighbour] }
    for (const [source, destination] of [[before, after], [after, before]]) {
      modules.buildModules(destination, new Set())
      const expected = geometryOf(modules.moduleMeshes.children.find(g => g.userData.moduleId === old.id))
      modules.buildModules(source, new Set())
      modules.buildModules(destination, new Set(), true)
      const actual = modules.moduleMeshes.children.find(g => g.userData.moduleId === old.id)
      assert.deepEqual(geometryOf(actual), expected, `${old.type}/${neighbour.type}: local rebuild equals a complete build`)
    }
  }
}))

test('structural input retention matches fresh geometry for remote and connected edits', () => withDrawing(({ modules }) => {
  const track = { id: 'track', type: 'track', x: 0, y: 0, z: 5, w: 8, d: 3, rot: 0, cfg: { line: '1', bridge: true, power: 'catenary' } }
  const road = { id: 'road', type: 'road', x: 0, y: 0, z: 0, w: 6, d: 60, rot: 0, cfg: { direction: 'two-way' } }
  const pairs = [
    [track, { ...track, id: 'next', x: 8 }],
    [track, { ...track, id: 'remote', x: 60, y: 60 }],
    [road, { ...road, id: 'cross', x: -20, y: 25, w: 50, d: 6, rot: 1 }],
    [road, { ...road, id: 'remote', x: 60, y: 60 }],
    [createModule('hanger-roof', 0, 0, 0, 'hanger'), createModule('roof-canopy', 0, 0, 0, 'roof')],
    [createModule('hanger-roof', 0, 0, 0, 'hanger'), createModule('roof-canopy', 60, 60, 0, 'roof')],
    [createModule('pillar', 0, 0, 0, 'pillar'), track],
  ]
  for (const [old, added] of pairs) {
    const before = station([old]), after = { ...before, modules: [old, added] }
    for (const [source, destination] of [[before, after], [after, before]]) {
      modules.buildModules(destination, new Set())
      const expected = geometryOf(modules.moduleMeshes.children.find(g => g.userData.moduleId === old.id))
      modules.buildModules(source, new Set())
      modules.buildModules(destination, new Set(), true)
      assert.deepEqual(geometryOf(modules.moduleMeshes.children.find(g => g.userData.moduleId === old.id)), expected,
        `${old.type}/${added.id}: retained result matches complete build`)
    }
  }
}))

test('ordinary hovers keep document identity; moving removes its source once per immutable document', () => {
  let reads = 0
  const list = new Proxy(Array.from({ length: 1024 }, (_, i) => createModule('bench', i, 0, 0, String(i))), {
    get(target, key, receiver) { if (key === 'filter' || key === Symbol.iterator) reads++; return Reflect.get(target, key, receiver) },
  })
  const data = station(list), preview = new ModulePreviewDocument()
  for (const type of equipment) for (let x = 0; x < 3; x++) {
    assert.equal(preview.resolve(data, [createModule(type, x, 0, 0, 'preview')], null), data)
  }
  assert.equal(reads, 0, 'ordinary hover never copies or scans the module list')
  const first = preview.resolve(data, [createModule('bench', 2, 0, 0, 'move-preview')], '0')
  assert.equal(first.modules.length, 1023)
  for (let x = 3; x < 8; x++) assert.equal(preview.resolve(data, [createModule('bench', x, 0, 0, 'move-preview')], '0'), first)
  assert.equal(reads, 1, 'pickup filters once; movement reuses the prepared support document')
  const next = preview.resolve({ ...data, modules: [...list] }, [createModule('bench', 9, 0, 0, 'move-preview')], '0')
  assert.notEqual(next, first, 'an immutable document edit invalidates the carried-piece cache')
  const tv = createModule('tv', 0, 0, 0, 'preview')
  assert.equal(preview.resolve(data, [tv], null), data, 'TV support shares the station document')
  assert.ok(modelNeighbours({ data, previewCandidates: [tv] }, 'tv').includes(tv), 'TV pairing still sees the candidate overlay')
  const stairs = [createModule('stair-straight', 0, 0, 0, 'a'), createModule('stair-straight', 1, 0, 0, 'b')]
  assert.equal(preview.resolve(data, stairs, null), data, 'wide stairs keep support caches')
  assert.deepEqual(modelNeighbours({ data, previewCandidates: stairs }, 'stair'), stairs, 'wide stair lanes still see each other')
})

test('real ordinary hover previews do not rescan the prepared document on new pointer cells', () => withDrawing(({ mats, ctx }) => {
  let scans = 0
  const list = new Proxy(Array.from({ length: 1024 }, (_, i) => createModule('fence', i * 2, 30, 0, String(i))), {
    get(target, key, receiver) { if (key === 'filter' || key === Symbol.iterator) scans++; return Reflect.get(target, key, receiver) },
  })
  ctx.stationData = station(list)
  const warm = buildModule(createModule('bench', 0, 0, 0, 'warm'), { mats, data: ctx.stationData })
  disposeObject(warm); scans = 0
  const ghost = new GhostSystem(ctx)
  ghost.clocks = { previewRigs: [] }; ghost.plates = { ownsTexture: () => false }
  try {
    for (const type of ['bench', 'vending', 'ac-unit', 'electrical-cabinet', 'gate']) for (let x = 0; x < 3; x++) {
      ghost.setModulePreview(createModule(type, x, 0, 0, 'preview'))
      assert.equal(ghost.previewGroup.children.length, 1)
      assert.equal(scans, 0, `${type} hover reuses existing support indexes`)
    }
  } finally { ghost.dispose() }
}))


test('wall sign plate retention uses the mounted front even when a save carries a wider unused back', () => withDrawing(({ ctx }) => {
  const front = [{ id: 'front', kind: 'text', text: 'A', x: 0, y: .35, scale: 1, side: 'both' }]
  const back = Array.from({ length: 6 }, (_, i) => ({ id: `back-${i}`, kind: 'arrow', arrow: 'left', x: i * .6, y: .35, scale: 1, side: 'both' }))
  const sign = createModule('sign-wall', 0, 0, 0, 'wall-retained')
  sign.cfg = { ...sign.cfg, front, back }
  const data = station([sign]), plates = new PlateSystem(ctx)
  ctx.stationData = data
  const panel = signBoardsPanel({ front, back: [] })
  const material = plates.makeSignPlate(sign.id, front, 'left', panel)
  let disposed = false
  material.map.addEventListener('dispose', () => { disposed = true })
  plates.retainSignPlates(data)
  assert.equal(disposed, false)
  assert.equal(plates.makeSignPlate(sign.id, front, 'left', panel), material)
  const version = material.map.version
  const edited = { ...data, modules: [{ ...sign, cfg: { ...sign.cfg, front: [{ ...front[0], text: 'B' }] } }] }
  ctx.stationData = edited
  plates.redrawSignPlates(data)
  assert.equal(material.map.version, version + 1, 'front repaint uses the mounted panel despite the wider unused back')
  plates.clearSignPlates()
}))
