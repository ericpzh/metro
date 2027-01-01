import test from 'node:test'
import { floorPreviewDelta } from '../src/build/model/Floors.ts'
import assert from 'node:assert/strict'
import { addFloor, syncAutoWalls, addCells, paintFaces, toState } from '../src/build/model.ts'
import { axisAddress, orientedCell } from '../src/sim/blockAxis.ts'
import { joinBlockPlans, contours } from '../src/sim/blockPlans.ts'
import { editFrame } from '../src/app/tools/geometry/editFrame.ts'
import { rectCells } from '../src/app/tools/geometry/cells.ts'
import { buildSolidSet, meshChunk } from '../src/render/chunkMesher.ts'
import { parse, serialize } from '../src/persistence/save.ts'

const run=(angle,y=3)=>rectCells([-20,-y,-5],[20,y,-5],-5,false).map(p=>axisAddress(angle,p))
const area=cells=>cells.reduce((sum,c)=>sum+contours(c).reduce((s,p)=>{
  for(let i=0;i<p.length;i+=2) s+=(p[i]*p[(i+3)%p.length]-p[i+1]*p[(i+2)%p.length])/2
  return s
},0),0)

test('intersecting drags cover the entire analytic union once in either order',()=>{
  for(const [a,b] of [[0,30],[30,0],[15,75],[75,15],[45,89],[1,89],[30,60]]) {
    const original=addCells([],run(a),[],a).cells
    const before=structuredClone(original)
    const next=addCells(original,run(b),[],b).cells
    assert.deepEqual(original,before)
    const expected=2*41*7-49/Math.abs(Math.sin((a-b)*Math.PI/180))
    assert.ok(Math.abs(area(next)-expected)<1e-6,`${a}/${b} area ${area(next)} vs ${expected}`)
    const preview=next.slice(original.length).map(c=>orientedCell(c.x,c.y,c.z,b))
    joinBlockPlans(original,preview,run(b),b)
    assert.deepEqual(preview,next.slice(original.length))
  }
})

test('joined pieces stay pickable and paintable after saving. Old axes still control drags',()=>{
  const first=addCells([],run(13),[],13).cells
  const cells=addCells(first,run(72),[],72).cells
  const doc=toState({name:'Crossing',seed:2,modules:[],lines:[],cells})
  const state=parse(serialize(doc,new Date(0),-5)).state
  const frame=editFrame(state.cells,run(13)[0],run(13).at(-1))
  assert.deepEqual(frame.rectangle(-5,false),run(13))
  assert.deepEqual([frame.dx,frame.dy],[41,7])
  const owner=state.cells.find(c=>c.patches?.length>1)
  const key=[owner.x,owner.y,owner.z]
  const painted=paintFaces(state,[key],'top','floor.sandstone')
  assert.deepEqual(painted.cells.find(c=>c.x===owner.x&&c.y===owner.y).patches,owner.patches)
  const mesh=meshChunk(buildSolidSet(state.cells),new Map(),0,0,-5,-5,undefined,undefined,[owner])
  const tops=mesh.parts.flatMap(p=>[...p.tileHits.values()].filter(hit=>hit.normal[2]===1))
  assert.equal(tops.length,owner.patches.reduce((n,p)=>n+p.length/2-2,0))
  assert.ok(tops.every(t=>t.cell.join()===key.join()))
})

test('Quick Build passage crossings trim both the preview and the committed deck',async()=>{
  const {room}=await import('../src/sim/quickBuild.ts')
  const {quickPlacement,placeQuick}=await import('../src/build/quickTemplate.ts')
  const initial=toState({name:'Walkways',seed:1,modules:[],lines:[],cells:[]})
  const draft=angle=>({x:-7,y:12,spec:{...room('passage'),angle,width:6,length:36}})
  const first=placeQuick(initial,draft(15),-8,'')
  const q=draft(75)
  const preview=quickPlacement(first,q,-8,'')
  assert.ok(!preview.blocked)
  const result=placeQuick(first,q,-8,'')
  const expected=2*36*6-36/Math.sin(Math.PI/3)
  assert.ok(Math.abs(area(result.cells)-expected)<1e-5)
  assert.ok(Math.abs(area(first.cells)+area(preview.data.cells)-area(result.cells))<1e-8)
  assert.equal(new Set(result.cells.map(c=>[c.x,c.y,c.z].join())).size,result.cells.length)
  assert.equal(placeQuick(result,q,-8,''),result)
  const blocked={...first,cells:[...first.cells,{x:q.x,y:q.y,z:-7,fill:'solid'}]}
  assert.equal(placeQuick(blocked,q,-8,''),blocked)
  const turn={...draft(25),spec:{...draft(25).spec,bend:55}}
  const curved=placeQuick(initial,turn,-8,'')
  const step=55*Math.PI/180/72
  assert.ok(Math.abs(area(curved.cells)-216*Math.sin(step)/step)<1e-6)
})

test('a diagonal paint overlay and removal use the exact joined polygons',async()=>{
  const THREE=await import('three')
  const {SceneContextData}=await import('../src/render/scene/systems/SceneSystem.ts')
  const {GhostSystem}=await import('../src/render/scene/systems/GhostSystem.ts')
  const {GridSystem}=await import('../src/render/scene/systems/GridSystem.ts')
  const scene=new THREE.Scene()
  const ctx=new SceneContextData(scene,null,null,null)
  const cells=addCells(addCells([],run(20),[],20).cells,run(81),[],81).cells
  const tile=cells.find(c=>c.patches?.length>1)
  const key=[tile.x,tile.y,tile.z]
  ctx.stationData={cells,modules:[],lines:[]}
  const ghost=new GhostSystem(ctx)
  const cursor=new GridSystem(ctx)
  ghost.modules={fenceGroups:[]}
  ghost.clocks={previewRigs:[]}
  const expected=tile.patches.reduce((n,p)=>n+3*(p.length/2-2),0)
  ghost.setFaceGhost([key],'top',0x5588bb)
  assert.equal(ghost.planPaint[0].geometry.attributes.position.count,expected)
  ghost.clearFaceGhost()
  assert.equal(ghost.planPaint.length,0)
  ghost.setMultiFaceGhost([{cell:key,face:'top'}],0xffcc00)
  assert.equal(ghost.planPaint[0].geometry.attributes.position.count,expected)
  ghost.setGhost([key],'remove')
  assert.ok(ghost.planRemove[0].geometry.attributes.position.count>expected)
  cursor.setBuildAxis(53)
  cursor.setCursor(key,true,true)
  assert.equal(cursor.cursor.geometry.attributes.position.count,tile.patches.reduce((n,p)=>n+p.length*3,0))
  ghost.dispose()
  cursor.dispose()
  assert.equal(ghost.planRemove.length+ghost.planPaint.length,0)
})

test('angled track highlights follow both rails through a turnout',async()=>{
  const THREE=await import('three')
  const {SceneContextData}=await import('../src/render/scene/systems/SceneSystem.ts')
  const {GhostSystem}=await import('../src/render/scene/systems/GhostSystem.ts')
  const {railPoint}=await import('../src/sim/track.ts')
  const {makeTrack}=await import('../src/build/rail.ts')
  const ctx=new SceneContextData(new THREE.Scene(),null,null,null)
  const ghost=new GhostSystem(ctx)
  for(const end of [-1,1]) {
    const track=makeTrack({id:'rail',lineId:'1',dir:'up',power:'third-rail',rot:33/90,x:8.3,y:-3.4,z:-8,w:40,d:3})
    track.diversion={end,across:15}
    ghost.setTrackFaceGhost(track,'top',0xffa300)
    const p=ghost.planPaint[0].geometry.attributes.position
    assert.equal(p.count,40*2*6)
    for(const i of [0,40,80]) {
      const at=railPoint(track,i/2-.5,1+(i===40 ? 7.5 : i===0 ? end<0?15:0 : end>0?15:0))
      const k=i===80 ? 79*6 : i*6
      const l=i===80 ? k+1 : k, r=i===80 ? k+2 : k+5
      assert.ok(Math.abs((p.getX(l)+p.getX(r))/2-at[0]-.5)<.00001)
      assert.ok(Math.abs((p.getY(l)+p.getY(r))/2-at[1]-.5)<.00001)
    }
  }
  ghost.clearFaceGhost()
})

test('an off-origin prefab uses the visible length and width of the deck for a diagonal selection',async()=>{
  const {room}=await import('../src/sim/quickBuild.ts')
  const {placeQuick}=await import('../src/build/quickTemplate.ts')
  const initial=toState({name:'Walkways',seed:1,modules:[],lines:[],cells:[]})
  const draft={x:43,y:-28,spec:{...room('passage'),angle:45,width:8,length:38}}
  const {cells}=placeQuick(initial,draft,-10,'')
  const along=c=>c.x+c.y
  const side=c=>Math.floor(((c.y-draft.y)-(c.x-draft.x))/Math.SQRT2+1e-8)
  const row=cells.filter(c=>side(c)===2).sort((a,b)=>along(a)-along(b))
  const key=c=>[c.x,c.y,c.z]
  const frame=editFrame(cells,key(row[0]),key(row.at(-1)))
  const selected=frame.rectangle(-10,false)
  assert.equal(frame.dy,1)
  assert.deepEqual(new Set(selected.map(c=>c.join())),new Set(row.map(c=>key(c).join())))
})

test('auto walls follow both offset lines at a mitred junction on every course',()=>{
  const initial=toState({name:'Joint',seed:1,modules:[],lines:[],cells:[]})
  for (const [a,b] of [[0,30],[30,0],[15,75],[75,15],[45,89],[1,89],[30,60]]) {
    const first=addFloor(initial,run(a),a)
    const before=structuredClone(first)
    const joined=addFloor(first,run(b),b)
    assert.deepEqual(first,before)
    // The open interior is the same crossing with both rectangles inset 1 m.
    const expected=2*(41*7-39*5)-(49-25)/Math.abs(Math.sin((a-b)*Math.PI/180))
    for (let z=-4;z<=Math.max(...first.cells.map(c=>c.z));z++) {
      const ring=joined.cells.filter(c=>c.z===z && c.tags?.includes('auto-wall'))
      assert.ok(Math.abs(area(ring)-expected)<1e-4,`${a}/${b} z=${z}: ${area(ring)} vs ${expected}`)
    }
    assert.equal(syncAutoWalls(joined)===joined,true)
    const saved=parse(serialize(joined,new Date(0),-5)).state
    assert.ok(Math.abs(area(saved.cells.filter(c=>c.z===-4))-expected)<1e-4)
  }
})

test('joining a diagonal corridor previews the exposed threshold and hides the old wall without editing it',()=>{
  const initial=toState({name:'Room',seed:1,modules:[],lines:[],cells:[]})
  const room=addFloor(initial,rectCells([0,-8,-5],[17,8,-5],-5,false))
  const stroke=rectCells([-18,-4,-5],[4,4,-5],-5,false).map(p=>axisAddress(30,p))
  const before=structuredClone(room)
  const joined=addFloor(room,stroke,30)
  const {tiles,hidden}=floorPreviewDelta(room,joined,-5)
  assert.ok(tiles.some(c=>c.x===0 && c.y===0 && c.z===-5))
  assert.ok(!tiles.some(c=>c.x===0 && c.y===0 && c.z>-5))
  const oldColumn=room.cells.filter(c=>c.x===0 && c.y===0)
  assert.ok(oldColumn.length>1 && oldColumn.every(c=>hidden.has(c)))
  const visible=[...room.cells.filter(c=>!hidden.has(c)),...tiles]
  assert.equal(visible.length,joined.cells.length)
  assert.deepEqual(new Set(visible),new Set(joined.cells))
  assert.deepEqual(room,before)
})
