import test from 'node:test'
import assert from 'node:assert/strict'
import { toState, storeyColumnsAt, removeCells } from '../src/build/model.ts'
import { manualWall } from '../src/build/model/ManualWall.ts'
import { pendingCells } from '../src/app/tools/geometry/cells.ts'
import { axisAddress, axisTile, orientedCell, orientedCellCenter, orientedModuleAnchor } from '../src/sim/blockAxis.ts'
import { cellWorldPolygons, polygonArea, polygonsTouchEdge } from '../src/sim/blockPlans.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { readAutosaveEntry, watchAutosave } from '../src/app/autosave.ts'
import { useStore } from '../src/app/store.ts'
import { WallTool } from '../src/app/tools/WallTool.ts'
import { stationDirections } from '../src/sim/buildDirections.ts'
import { sameSweepFamily } from '../src/app/sweep.ts'

const blank=()=>toState({name:'angle',seed:42,modules:[],cells:[],lines:[]})
const run=(angle,lo,hi)=>Array.from({length:hi-lo+1},(_,i)=>axisAddress(angle,[lo+i,0,1]))
const area=cells=>cells.flatMap(cellWorldPolygons).reduce((sum,p)=>sum+polygonArea(p),0)
const at=(s,z)=>s.cells.filter(c=>c.z===z)
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} differs from ${b}`)

test('every grid pivots at the tile corner with matching cursor, prop and inverse pick',()=>{
  for(let angle=0;angle<90;angle++){
    const origin=orientedCell(0,0,1,angle)
    const [p]=cellWorldPolygons(origin)
    assert.deepEqual(p[0],[0,0])
    const a=angle*Math.PI/180
    for(const [u,v] of [[0,0],[-1,0],[0,-1],[-5,-7],[14,9]]) {
      const tile=axisAddress(angle,[u,v,1])
      const [x,y]=tile
      const [cx,cy]=orientedCellCenter(x,y,angle)
      const prop=orientedModuleAnchor(x,y,angle)
      near(cx,prop.x+.5+(prop.railOffset?.[0]??0))
      near(cy,prop.y+.5+(prop.railOffset?.[1]??0))
      const [[corner]]=cellWorldPolygons(orientedCell(...tile,angle))
      near(corner[0],u*Math.cos(a)-v*Math.sin(a))
      near(corner[1],u*Math.sin(a)+v*Math.cos(a))
      assert.deepEqual(axisTile(angle,cx,cy,1),tile)
      assert.deepEqual(axisTile(angle,...corner,1),tile)
    }
  }
})

test('G mitres two free ends around the actual centreline intersection on every course',()=>{
  for(const angle of [15,30,45,60,75,89]) for(const oldEnd of [0,-1]) for(const start of [0,1]) {
    const first=manualWall(blank(),run(0,-9,oldEnd),0).state
    const before=structuredClone(first)
    const next=manualWall(first,run(angle,start,10),angle).state
    assert.deepEqual(first,before)
    for(const z of [1,2,3,4]) {
      const row=at(next,z)
      const inset=.5*Math.tan(angle*Math.PI/360)
      near(area(row),20-2*inset)
      const left=row.filter(c=>!c.axis),right=row.filter(c=>c.axis)
      assert.ok(polygonsTouchEdge(left.flatMap(cellWorldPolygons),right.flatMap(cellWorldPolygons)))
      near(area(left),9-inset)
      near(area(right),11-inset)
    }
    const loaded=parse(serialize(next)).state
    near(area(at(loaded,1)),20-Math.tan(angle*Math.PI/360))
  }
})

test('a G run stops flush against a through wall, in either drag direction',()=>{
  const first=manualWall(blank(),run(0,-12,12),0).state
  for(const angle of [15,30,45,60,75,89]) for(const reverse of [false,true]) {
    const line=run(angle,-12,0)
    const next=manualWall(first,reverse?line.reverse():line,angle).state
    const branch=at(next,1).filter(c=>c.axis)
    const a=angle*Math.PI/180
    near(area(branch),12-.5/Math.tan(a))
    assert.ok(branch.flatMap(cellWorldPolygons).flat().every(([,y])=>y<1e-6))
    assert.ok(first.cells.every(c=>next.cells.includes(c)))
  }
})

test('G column, rectangular erasure, and equipment sweep only remove the pressed grid',()=>{
  const state=blank()
  state.cells=[orientedCell(0,0,1,0),orientedCell(0,0,2,35),orientedCell(0,0,3,0),orientedCell(1,0,2,0)]
  state.modules=[{type:'bench',id:'b',x:0,y:0,z:2,axis:15,rot:0,cfg:{}}]
  const p=[0,0,2],q=[1,0,2]
  assert.deepEqual(storeyColumnsAt(state,[p,q]),[p])
  assert.deepEqual(storeyColumnsAt(state,[[0,0,1]]),[[0,0,1],[0,0,3]])
  assert.deepEqual(pendingCells([q,p],'remove',new Set([p.join(),q.join()]),state,p),[p])
  assert.deepEqual(removeCells(state,[p]).modules,state.modules)
  const m=state.modules[0]
  assert.equal(sameSweepFamily(m,{...m,axis:35}),false)
  assert.equal(sameSweepFamily(m,{...m,rot:2}),true)
})

test('G previews and commits the same fitted corner and resolves deletion from the pressed wall',()=>{
  const before=useStore.getState()
  try {
    const station=manualWall(blank(),run(0,-9,0),0).state
    useStore.setState({station,tool:'wall',buildAxis:30,halfWall:false,triangles:false,commit:station=>useStore.setState({station})})
    let preview
    const scene={setGhost(...args){if(args[0].length)preview=args},setCursor(){},setCollisionHighlight(){},setModulePreview(){},setFencePreview(){}}
    const drag={current:null}
    const tool=new WallTool({scene:()=>scene,drag,hover:{current:null}})
    const press=i=>({button:0,clientX:i*10,clientY:0,shiftKey:false,preventDefault(){},
      hit:{cell:[i,0,1],place:[i,0,1],solid:false,point:[...orientedCellCenter(...run(30,i,i)[0].slice(0,2),30),1]}})
    tool.onDown(press(9))
    drag.current.downTime-=1000
    tool.onMove(press(0))
    tool.multiPlace.flushPreview()
    const {hidden,tiles}=preview[7]
    assert.ok(hidden.size>0)
    assert.equal(useStore.getState().station,station)
    tool.onUp(press(0))
    assert.deepEqual(new Set(useStore.getState().station.cells),new Set([...station.cells.filter(c=>!hidden.has(c)),...tiles]))
    const joined=useStore.getState().station.cells
    const erase=i=>({...press(i),button:2,hit:{cell:run(30,i,i)[0],solid:true}})
    useStore.setState({buildAxis:0})
    tool.onDown(erase(9))
    drag.current.downTime-=1000
    tool.onMove(erase(0))
    assert.equal(preview[1],'remove')
    assert.deepEqual(new Set(preview[0].map(p=>p.join())),new Set(joined.filter(c=>c.axis).map(c=>[c.x,c.y,c.z].join())))
    tool.onUp(erase(0))
    assert.deepEqual(useStore.getState().station.cells,joined.filter(c=>!c.axis))
  } finally {useStore.setState(before)}
})

test('single-column G extension joins a free end and keeps unmodified courses reusable',()=>{
  const first=manualWall(blank(),run(0,-9,-1),0).state
  const branch=manualWall(first,run(45,2,10),45).state
  const joined=manualWall(branch,run(45,1,1),45).state
  near(area(at(joined,1)),20-Math.tan(Math.PI/8))
  assert.ok(branch.cells.filter(c=>c.x!==-1 || c.axis).every(c=>joined.cells.includes(c)))
})

test('right-click on a split wall selects the connected side only, through the storey',()=>{
  const before=useStore.getState()
  try {
    const station=blank()
    const islands=[[0,0,.25,0,.25,1,0,1],[.25,0,.5,0,.5,1,.25,1],[.75,0,1,0,1,1,.75,1]]
    station.cells=[1,2,3,4].map(z=>({...orientedCell(0,0,z,0),tags:['wall'],plan:[0,0,1,0,1,1,0,1],patches:islands}))
    useStore.setState({station,tool:'wall',buildAxis:45,commit:station=>useStore.setState({station})})
    let drawn
    const scene={setGhost(...args){if(args[0].length)drawn=args[7]?.tiles},setCursor(){},setCollisionHighlight(){},setModulePreview(){},setFencePreview(){}}
    const tool=new WallTool({scene:()=>scene,drag:{current:null},hover:{current:null}})
    const press={button:2,clientX:1,clientY:1,preventDefault(){},hit:{cell:[0,0,2],point:[.1,0,2.5],solid:true}}
    tool.onDown(press)
    assert.equal(drawn.length,4)
    near(area(drawn),2)
    assert.equal(useStore.getState().station,station)
    tool.onUp(press)
    const kept=useStore.getState().station.cells
    assert.equal(kept.length,4)
    for(const c of kept) assert.deepEqual(c.patches,[islands[2]])
    near(area(station.cells),3)
  } finally {useStore.setState(before)}
})

test('a saved centre-pivot tile keeps its exact vertices and offset after reload',()=>{
  const s=blank()
  const r=Math.SQRT1_2
  const plan=[.5,.5-r,.5+r,.5,.5,.5+r,.5-r,.5]
  s.cells=[{x:0,y:0,z:1,fill:'solid',axis:45,plan}]
  assert.deepEqual(parse(serialize(s)).state.cells[0].plan,plan)
})

test('direction switching, file load and autosave retain axes without generating undo frames',()=>{
  const before=useStore.getState(), worker=globalThis.Worker
  globalThis.Worker=class{postMessage(){}}
  const values=new Map()
  const storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}
  let auto
  try {
    const station=manualWall(blank(),run(30,1,5),30).state
    assert.deepEqual(stationDirections([],[]),[])
    assert.deepEqual(stationDirections(station.cells,[{rot:1.5}]),[30,45])
    station.cells.push(orientedCell(-10,0,1,60),orientedCell(-20,0,1,0))
    assert.deepEqual(stationDirections(station.cells,[]),[0,30,60])
    const get=useStore.getState
    get().loadFromText(serialize(station,new Date(0),-5,30))
    assert.equal(get().buildAxis,30)
    auto=watchAutosave(useStore,storage)
    const version=get().version
    for(const n of [60,0,30]) {get().cycleAxis();assert.equal(get().buildAxis,n)}
    get().cycleAxis(true)
    assert.equal(get().buildAxis,0)
    get().setBuildAxis(17)
    assert.equal(get().version,version)
    auto.flush()
    assert.equal(readAutosaveEntry(storage).buildAxis,undefined)
    get().cycleAxis()
    assert.equal(get().buildAxis,30)
    auto.flush()
    assert.equal(readAutosaveEntry(storage).buildAxis,30)
    const removed=removeCells(station,[[ -10,0,1 ]])
    assert.equal(JSON.parse(serialize(removed,new Date(),0,60)).buildAxis,undefined)
    assert.deepEqual(stationDirections(removed.cells,[]),[0,30])
    get().loadFromText(serialize(blank()))
    assert.equal(get().buildAxis,0)
    get().setBuildAxis(17)
    get().cycleAxis()
    assert.equal(get().buildAxis,17)
  } finally {auto?.unsubscribe();useStore.setState(before);globalThis.Worker=worker}
})
