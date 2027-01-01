import test from 'node:test'
import assert from 'node:assert/strict'
import { useStore } from '../src/app/store.ts'
import { selectedSocket, nearestSocket, trackSockets } from '../src/build/quickSnap.ts'
import { clearContactFinishes } from '../src/sim/contactFinishes.ts'
import { QuickTool } from '../src/app/tools/QuickTool.ts'
import { room, layouts, heading } from '../src/sim/quickBuild.ts'
import { placeQuick, quickPlacement } from '../src/build/quickTemplate.ts'
import { defaultLine, trackPieceForLine } from '../src/build/rail.ts'
import { addCells, toState, removeModule } from '../src/build/model.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { isPsdCornerPair, isPsdEndCoverSupport } from '../src/sim/psdEnds.ts'
import { tunnelBounds, tunnelCells, tunnelCellAt } from '../src/sim/tunnel.ts'
import { World } from '../src/sim/world.ts'
import { buildGraph } from '../src/sim/station.ts'
import { axisAddress, axisTile } from '../src/sim/blockAxis.ts'
import { meshChunk, buildSolidSet } from '../src/render/chunkMesher.ts'
import { turnoutAt, railLocal, railPoint, connectedRailRun, edgeCells, trackCells, trackCellAt } from '../src/sim/track.ts'

const empty = () => toState({ name:'Test', seed:1, cells:[], modules:[], lines:[defaultLine('1','up','third-rail')] })
const draft = (kind, patch={}) => ({ x:23,y:-17,spec:{...room(kind),...patch} })

test('each section uses native tracks, screens, furniture and finishes at every quarter turn', () => {
  for (const [i,layout] of layouts.entries()) for (const angle of [0,90,180,270]) {
    const source = empty()
    const candidate = draft('platform',{layout,angle,finish:'sand'})
    const state = placeQuick(source,candidate,-10,'')
    assert.equal(source.lines,state.lines)
    assert.equal(state.lines.length,1)
    const tracks = state.modules.filter(m=>m.type==='track')
    assert.equal(tracks.length,[2,2,2,4,4,2][i])
    const floor = new Set(state.cells.map(c=>[c.x,c.y,c.z].join()))
    assert.equal(floor.size,state.cells.length)
    for (const track of tracks) {
      assert.equal(track.rot,angle/90)
      assert.equal(track.cfg.line,state.lines[0].id)
      for (const pos of trackCells(track)) assert.ok(!floor.has(pos.join()))
    }
    const doors = state.modules.filter(m=>m.type==='platform-edge')
    assert.equal(doors.length,[2,2,4,4,4,3][i])
    for (const door of doors) assert.ok(tracks.some(m=>m.id===door.cfg.from))
    assert.ok(state.modules.some(m=>m.type==='bench'))
    assert.ok(state.modules.some(m=>m.type==='linemap'))
    assert.ok(state.cells.filter(c=>c.zone).every(c=>c.finish.top==='floor.sandstone'))
    assert.ok(!state.modules.some(m=>['escalator','elevator','stair'].includes(m.type)))
    assert.ok(state.modules.filter(m=>m.type==='pillar').every(m=>m.cfg.size==='thick'))
    for(const type of ['light','billboard','tv','clock','bin','cctv','extinguisher','pillar'])
      assert.ok(state.modules.some(m=>m.type===type),type)
    const read = parse(serialize(state,new Date(0),-10))
    assert.equal(read.droppedCells+read.droppedModules,0)
    assert.equal(read.state.modules.length,state.modules.length)
    assert.equal(read.state.cells.length,state.cells.length)
  }
})

test('binds existing stock, respects the virtual street and refuses collisions as a unit',()=>{
  const a = defaultLine('1','up','third-rail')
  const b = {...defaultLine('2','down','catenary'),stock:'D',cars:8}
  const source = {...empty(),lines:[a,b]}
  const q = draft('platform',{furnished:false})
  const st = placeQuick(source,q,0,'2')
  assert.equal(st.lines,source.lines)
  const track = st.modules[0]
  assert.equal(track.cfg.line,'2')
  assert.equal(track.cfg.power,'catenary')
  assert.equal(track.w,trackPieceForLine(b).w)
  assert.equal(track.d,trackPieceForLine(b).d)
  assert.equal(st.modules.filter(m=>m.type!=='psd-end').length,4)
  assert.equal(placeQuick(st,q,0,'2'),st)
  assert.equal(placeQuick(st,draft('hall'),0,'2'),st)
  assert.equal(placeQuick(st,{...q,x:4100},0,'2'),st)
  const more = placeQuick(st,{...q,x:400},0,'2')
  assert.equal(more.modules.length,2*st.modules.length)
  assert.equal(new Set(more.modules.map(m=>m.id)).size,more.modules.length)
  assert.equal(removeModule(more,track.id).modules.filter(m=>m.type==='track').length,3)
})

test('walls and roof surround the deck, with full-height returns and caps even without furniture',()=>{
  const station=empty()
  const q=draft('platform',{height:7,furnished:false})
  const {data,openData,spec}=quickPlacement(station,q,-10,'')
  const [a,b]=data.modules
  const width=b.y-a.y+b.d
  const roof=data.cells.filter(c=>c.tags?.includes('suspended-ceiling'))
  assert.equal(roof.length,(spec.length+2)*(width+2))
  assert.ok(roof.every(c=>c.z===-3 && c.finish.bottom==='ceil.baffle'))
  assert.equal(openData.cells.length,data.cells.length-roof.length)
  for(let z=-10;z<-3;z++)
    assert.equal(data.cells.filter(c=>c.z===z && c.tags?.includes('wall')).length,2*(spec.length+2+width))
  const ends=data.modules.filter(m=>m.type==='psd-end')
  assert.equal(ends.filter(m=>m.z===-10).length,8)
  const owners=new Set(data.modules.map(m=>m.id))
  for(const z of [-6,-5,-4]) {
    const caps=ends.filter(m=>m.z===z)
    assert.equal(caps.length,data.modules.filter(m=>m.type==='platform-edge').reduce((n,m)=>n+m.w,8))
    assert.ok(caps.every(m=>m.cfg.variant==='cover' && owners.has(m.cfg.support)))
  }
})

test('track-only builds switch structures at grade, save angled piers and leave crossovers clear',()=>{
  for(const z of [-10,0,6]) for(const end of ['parallel','cross','mergeTop']) {
    const spec={angle:33,source:'tunnel',end,width:6,run:56}
    const state=placeQuick(empty(),draft('platform',spec),z,'1')
    const tracks=state.modules.filter(m=>m.type==='track')
    assert.equal(tracks.length,end==='cross'?4:2)
    assert.ok(tracks.every(m=>!!m.cfg.bridge===(z>0)))
    assert.ok(!state.modules.some(m=>m.type==='platform-edge'))
    if(z<0 && end==='parallel') assert.ok(tracks.every(m=>m.cfg.tunnelLining==='round'))
    if(z<0 && end!=='parallel') {
      assert.ok(state.cells.some(c=>c.tags.includes('tunnel-shell')))
      const walls=new Set(state.cells.filter(c=>c.z===z).map(c=>[c.x,c.y].join()))
      for(const m of tracks) for(const [x,y] of trackCells(m)) assert.ok(!walls.has([x,y].join()))
    }
    if(z>0) {
      assert.ok(state.modules.some(m=>m.cfg.bridgeId))
      assert.ok(state.modules.every(m=>Number.isInteger(m.x)&&Number.isInteger(m.y)))
    }
    const read=parse(serialize(state,new Date(0),z))
    assert.equal(read.droppedCells+read.droppedModules,0)
  }
})

test('angled and bent links produce contiguous native grid floors without a line',()=>{
  assert.equal(heading(-77),283)
  assert.equal(heading(32),32)
  for (const angle of [0,30,60,90,180,270]) for (const bend of [-45,0,45]) {
    const state = placeQuick({...empty(),lines:[]},draft('passage',{angle,bend,width:4,length:22}),-8,'')
    assert.equal(state.lines.length+state.modules.length,0)
    const cells = new Set(state.cells.map(c=>[c.x,c.y].join()))
    const queue = [state.cells[0]]
    while (queue.length) {
      const {x,y} = queue.pop()
      if (!cells.delete([x,y].join())) continue
      queue.push({x:x+1,y},{x:x-1,y},{x,y:y+1},{x,y:y-1})
    }
    assert.equal(cells.size,0)
  }
})

test('mouse movement keeps a grabbed offset and a stable preview. Cancel and undo keep the original station',()=>{
  const station = empty()
  const quick = draft('platform')
  useStore.setState({station,quick,activeZ:-10,tool:'quick',past:[],future:[],railLineId:''})
  const tool = new QuickTool({})
  const hit = (x,y) => ({button:0,buttons:1,hit:{cell:[x,y,-10]}})
  const get = useStore.getState
  const before = quickPlacement(station,quick,-10,'')
  tool.onDown(hit(25,-15))
  tool.onMove(hit(30,-10))
  tool.onUp(hit(31,-9))
  assert.equal(get().quick.x,29)
  assert.equal(get().quick.y,-11)
  assert.equal(get().station,station)
  assert.equal(get().past.length,0)
  assert.equal(quickPlacement(station,get().quick,-10,'').data,before.data)
  tool.onDown({button:2})
  assert.equal(get().tool,'select')
  assert.equal(get().station,station)
  get().commit(placeQuick(station,get().quick,-10,''))
  assert.equal(get().past.length,1)
  get().undo()
  assert.equal(get().station,station)
  get().redo()
  assert.ok(get().station.modules.length)
})

test('the RHS line controls the exact length. No station line means no preview or edit',()=>{
  const source = {...empty(),lines:[]}
  const q = draft('platform',{length:210})
  assert.equal(placeQuick(source,q,0,''),source)
  assert.equal(quickPlacement(source,q,0,'').data.modules.length,0)
  for (const cars of [4,6,8]) {
    const line = {...defaultLine('1','up','third-rail'),cars}
    const next = placeQuick({...source,lines:[line]},q,0,'1')
    assert.equal(next.modules[0].w,trackPieceForLine(line).w)
  }
})

test('angled rails survive round-trip with matching train yaw, boarding nodes and editable floors',()=>{
  for (const angle of [1,13,30,45,60,119,271,359]) {
    const next = placeQuick(empty(),draft('platform',{angle}),-10,'1')
    const saved = parse(serialize(next,new Date(0),-10))
    assert.equal(saved.droppedCells+saved.droppedModules,0)
    const {state} = saved
    const byId=new Map(state.modules.map(m=>[m.id,m]))
    for(const m of state.modules.filter(m=>m.type==='psd-end')) {
      if(m.cfg.corner) assert.ok(isPsdCornerPair(m,byId.get(m.cfg.corner)),m.id)
      if(m.cfg.support) assert.ok(isPsdEndCoverSupport(m,byId.get(m.cfg.support)),m.id)
    }
    const floor = new Set(state.cells.map(c=>[c.x,c.y,c.z].join()))
    const beds = new Set()
    for (const m of state.modules) {
      if (m.type==='track') for (const p of trackCells(m)) {
        assert.ok(trackCellAt(m,...p))
        assert.ok(!floor.has(p.join()) && !beds.has(p.join()))
        beds.add(p.join())
      }
      if (m.type==='platform-edge') for (const p of edgeCells(m)) assert.ok(floor.has(p.join()))
    }
    assert.deepEqual(buildGraph(state).platforms.map(p=>p.doors.length),[24,24])
    const world = new World(state,5)
    world.tickOnce()
    const yaw = world.trainRenderState()[8]
    assert.ok(Math.cos(yaw-angle*Math.PI/180)>.999999)
  }
})

test('tunnel extensions meet angled platforms on both ends and keep integer shell cells',()=>{
  for (const angle of [1,30,45,60,119,359]) {
    const joined = placeQuick(empty(),draft('platform',{angle,start:'parallel',end:'parallel',run:32}),-10,'1')
    const track = joined.modules[0]
    for (const end of [-1,1]) {
      for(const t of joined.modules.filter(m=>m.type==='track'&&m.cfg.tunnel)) {
        const box=tunnelBounds(t,joined.modules)
        for(const [x,y] of tunnelCells(t)) {
          assert.ok(tunnelCellAt(t,x,y))
          assert.ok(x+.5>=box.x0 && x+.5<=box.x1 && y+.5>=box.y0 && y+.5<=box.y1)
        }
      }
      assert.ok(joined.cells.every(c=>Number.isInteger(c.x)&&Number.isInteger(c.y)))
      const run = connectedRailRun(track,joined.modules)
      assert.equal(end===1 ? run.fwd : run.back,track.w/2+32)
    }
  }
})

test('every whole-degree island heading keeps the two track beds clear and the screens on deck',()=>{
  const station = empty()
  for (let angle=0; angle<360; angle++) {
    const state = placeQuick(station,draft('platform',{angle,furnished:false}),-10,'1')
    const cells = new Set(state.cells.map(c=>[c.x,c.y,c.z].join()))
    assert.equal(state.modules.filter(m=>m.type!=='psd-end').length,4)
    for (const m of state.modules) {
      if (m.type==='psd-end') continue
      const bed = m.type==='track'
      for (const point of bed ? trackCells(m) : edgeCells(m)) {
        assert.equal(cells.has(point.join()),!bed,'heading '+angle)
      }
    }
  }
})
test('construction axis changes are local to new blocks and preserve mesh ownership after save',()=>{
  const st = useStore.getState()
  st.setBuildAxis(30)
  const source = empty()
  const first = axisAddress(30,[3,5,-10])
  const cells = addCells([], [first], [], useStore.getState().buildAxis).cells
  const old = JSON.stringify(cells[0])
  st.setBuildAxis(89)
  assert.equal(useStore.getState().quick.spec.angle % 90,89)
  const both = addCells(cells,[[12,4,-10]],[],89).cells
  assert.equal(JSON.stringify(both[0]),old)
  const saved = parse(serialize({...source,cells:both},new Date(0),-10)).state.cells
  assert.deepEqual(saved,both)
  const chunk = meshChunk(buildSolidSet(saved),new Map(),0,0,-10,-10,undefined,undefined,saved)
  const hits = chunk.parts.flatMap(p=>[...p.tileHits.values()])
  for (const c of saved) {
    const [a,b,x,y,u,v] = c.plan
    assert.ok(Math.abs(Math.atan2(y-b,x-a)*180/Math.PI-c.axis)<1e-7)
    assert.deepEqual(axisTile(c.axis,c.x+(a+u)/2,c.y+(b+v)/2,c.z),[c.x,c.y,c.z])
    assert.equal(hits.filter(h=>h.cell[0]===c.x && h.normal[2]===1).length,2)
  }
  st.setBuildAxis(0)
})

test('angled platforms have flush ends, no stepped rail edges and one contiguous deck area',()=>{
  for(const angle of [1,30,45,60,89,135,238,315]) {
    const {data,spec} = quickPlacement(empty(),draft('platform',{angle,furnished:false}),-10,'')
    const track = data.modules.find(m=>m.type==='track')
    let area=0
    for(const cell of data.cells.filter(c=>c.zone)) {
      const p = cell.plan
      assert.equal(cell.axis,angle%90)
      const corners = [0,2,4,6].map(i=>railLocal(track,cell.x+p[i]-.5,cell.y+p[i+1]-.5))
      for (const [x,y] of corners) {
        assert.ok(x>=-.500001 && x<=track.w-.499999)
        assert.ok(y>=track.d-.500001 && y<=track.d+spec.width-.499999)
      }
      area+=(corners[1][0]-corners[0][0])*(corners[3][1]-corners[0][1])
    }
    assert.ok(Math.abs(area-spec.length*spec.width)<1e-6)
  }
})

test('each extension has tangent connections, matching occupancy and saved native rails',()=>{
  for(const angle of [0,30,90,211]) for(const start of ['mergeTop','mergeBottom','parallel','none']) {
    const state=placeQuick(empty(),draft('platform',{angle,start,end:'cross',furnished:false}),-10,'')
    const tracks=state.modules.filter(m=>m.type==='track')
    const curves=tracks.filter(m=>m.diversion)
    assert.equal(tracks.length,start==='none'?6:8)
    assert.equal(curves.length,start.startsWith('merge')?3:2)
    for(const m of curves) {
      const {end,across}=m.diversion
      const near=end===1?-.5:m.w-.5, far=end===1?m.w-.5:-.5
      assert.equal(Math.abs(turnoutAt(m,near).shift),0)
      assert.equal(turnoutAt(m,far).shift,across)
      assert.equal(Math.abs(turnoutAt(m,near).slope)+Math.abs(turnoutAt(m,far).slope),0)
      const point=railPoint(m,far,across)
      assert.ok(tracks.some(t=>{
        if(!t.cfg.tunnel||t.diversion) return false
        const [x,y]=railLocal(t,...point)
        return x>0 && x<t.w && Math.abs(y)<1e-7
      }))
      const bed = trackCells(m)
      assert.ok(bed.length>=m.w*2)
      assert.ok(bed.every(c=>trackCellAt(m,...c)))
    }
    const read = parse(serialize(state,new Date(0),-10))
    assert.deepEqual(read.state.modules.filter(m=>m.diversion).map(m=>m.diversion),curves.map(m=>m.diversion))
    assert.equal(read.state.cells[0].axis,angle%90 || undefined)
  }
})

test('switching off tracks removes doors, guides and extensions while retaining the line length',()=>{
  const state=empty()
  const {data,spec} = quickPlacement(state,draft('platform',{tracks:false,start:'cross',end:'parallel'}),-10,'')
  assert.equal(spec.length,trackPieceForLine(state.lines[0]).w)
  assert.equal(data.cells.filter(c=>c.zone).length,spec.width*spec.length)
  assert.ok(!data.modules.some(m=>['track','platform-edge','tactile'].includes(m.type)))
})
test('curved passage tiles retain local tangents and taper toward the inside of the bend',()=>{
  const state=placeQuick(empty(),draft('passage',{angle:30,bend:50,width:6,length:32}),-10,'')
  const read=parse(serialize(state,new Date(0),-10)).state
  const angles=new Set(read.cells.map(c=>c.axis))
  assert.ok(angles.size>20)
  for (const c of read.cells) {
    const [a,b,d,e,f,g,h,i]=c.plan
    assert.ok(Math.hypot(d-a,e-b)>Math.hypot(f-h,g-i))
  }
})

test('native preview and commit use the same turnout bed, rail profiles and sleeper poses',async()=>{
  const {stubCanvas}=await import('./support/stub-canvas.mjs')
  const {buildModule,createModelMaterials,disposeModelMaterials,disposeObject}=await import('../src/render/models.ts')
  const {Matrix4}=await import('three')
  const old=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>stubCanvas().g})}
  const mats=createModelMaterials()
  try {
    const data=placeQuick(empty(),draft('platform',{angle:30,start:'mergeTop',end:'cross'}),-10,'')
    for(const m of data.modules.filter(t=>t.diversion)) for(const preview of [true,false]) {
      const group=buildModule(m,{mats,data,finish:()=>mats.white,preview})
      const sleepers=group.getObjectByName('concrete sleepers')
      for(const part of ['point machine','check rail','wing rail','frog plate']) assert.ok(group.getObjectByName(part),part)
      const bed=group.getObjectByName('turnout-bed')
      assert.ok(bed.geometry.attributes.position.count>m.w*2)
      assert.equal(bed.geometry.attributes.color.getX(0),1)
      for(const i of [0,Math.floor(sleepers.count/2),sleepers.count-1]) {
        const pose=new Matrix4()
        sleepers.getMatrixAt(i,pose)
        const {shift,slope}=turnoutAt(m,pose.elements[12])
        assert.ok(Math.abs(pose.elements[13]-(m.d-1)/2-shift)<1e-5)
        assert.ok(Math.abs(pose.elements[1]/pose.elements[0]-slope)<1e-5)
      }
      disposeObject(group)
    }
  } finally {
    disposeModelMaterials(mats)
    globalThis.document=old
  }
})

test('diagonal walls stay closed and underground junctions do not bury adjacent or stacked lines',()=>{
  for(const angle of [7,30,45,73,135,238]) {
    for(const layout of layouts) {
      const state=placeQuick(empty(),draft('platform',{angle,layout,end:'cross',start:'parallel',furnished:false}),-10,'')
      const solids=new Set(state.cells.map(c=>[c.x,c.y,c.z].join()))
      const straight=placeQuick(empty(),draft('platform',{angle:0,layout,end:'cross',start:'parallel',furnished:false}),-10,'')
      for(const z of [-5,-9]) {
        const area=state.cells.filter(c=>c.z===z).reduce((n,{plan:p})=>n+Math.abs((p[2]-p[0])*(p[7]-p[1])-(p[3]-p[1])*(p[6]-p[0])),0)
        assert.ok(Math.abs(area-straight.cells.filter(c=>c.z===z).length)<1e-5,[layout,angle,z].join())
      }
      for(const track of state.modules.filter(m=>m.type==='track')) {
        for(const pt of trackCells(track)) assert.ok(!solids.has(pt.join()),[layout,angle,...pt].join())
      }
    }
    const {data,spec}=quickPlacement(empty(),draft('platform',{angle,furnished:false}),-10,'')
    const area=cells=>cells.reduce((n,{plan:p})=>n+Math.abs((p[2]-p[0])*(p[7]-p[1])-(p[3]-p[1])*(p[6]-p[0])),0)
    const width=spec.width+2*data.modules[0].d
    assert.ok(Math.abs(area(data.cells.filter(c=>c.z===-5))-(spec.length+2)*(width+2))<1e-5)
    assert.ok(Math.abs(area(data.cells.filter(c=>c.z===-9))-2*(spec.length+2+width))<1e-5)
  }
})

test('local preview turns and tool changes leave the global build angle alone',()=>{
  const get=useStore.getState
  const before=get()
  try {
    before.setBuildAxis(26)
    for(const tool of ['quick','select','block','wall','zone','tunnel','rail','module','paint']) {
      get().setTool(tool)
      get().patchQuick({spec:{...get().quick.spec,angle:237}})
      assert.equal(get().buildAxis,26)
    }
    get().setHideUI(true)
    assert.equal(get().buildAxis,26)
    get().setBuildAxis(89)
    assert.equal(get().quick.spec.angle,269)
  } finally { useStore.setState(before) }
})

test('contact cleanup preserves every diagonal wall face after commit, repaint and save',()=>{
  for(const angle of [26,45,237]) {
    const st=placeQuick(empty(),draft('platform',{angle}),-5,'1')
    const cells=clearContactFinishes(st.cells)
    const walls=cells.filter(c=>c.tags?.includes('wall'))
    assert.ok(walls.length>0)
    for(const c of walls) for(const face of ['n','s','e','w']) assert.equal(c.finish[face],'wall.enamel#e1e4e5')
    const edited=cells.map(c=>c===walls[0]?{...c,finish:{...c.finish,n:'wall.plaster'}}:c)
    const clean=clearContactFinishes(edited,cells)
    const saved=parse(serialize({...st,cells:clean},new Date(0),-5)).state
    assert.deepEqual(saved.cells.filter(c=>c.tags?.includes('wall')).map(c=>c.finish),
      edited.filter(c=>c.tags?.includes('wall')).map(c=>c.finish))
  }
})

test('snap both lanes at either end of saved platforms without moving their walls before confirmation',()=>{
  for(const [angle,z,layout] of [[237,-5,'island'],[45,0,'side'],[0,6,'spanish'],[30,-10,'stacked'],[30,-5,'stacked'],[89,-5,'mixed'],[150,-5,'split']]) {
    const source=placeQuick(empty(),draft('platform',{angle,layout}),layout==='stacked'?-5:z,'1')
    const st=parse(serialize(source,new Date(0),z)).state
    const sockets=trackSockets(st,z,'1')
    assert.equal(sockets.length,layout==='split'?4:2)
    for(const socket of sockets) {
      const q={...draft('platform',{source:'tunnel',angle:5,width:2,end:'cross'}),snap:socket.id}
      const p=quickPlacement(st,q,z,'1')
      assert.equal(p.blocked,false,[layout,z,socket.id].join())
      assert.equal(p.spec.angle,angle)
      assert.equal(p.spec.width,socket.spread-socket.pair[0].d)
      assert.equal(nearestSocket(st,z,'1',q.spec,p.x+1,p.y-2),socket)
      assert.equal(nearestSocket(st,z,'1',q.spec,socket.x,socket.y),socket)
      assert.ok(socket.caps.size>0)
      assert.ok(st.cells.some(c=>socket.caps.has(c)))
      const result=placeQuick(st,q,z,'1')
      assert.ok(!result.cells.some(c=>socket.caps.has(c)))
      assert.equal(result.cells.length,st.cells.length-socket.caps.size+p.data.cells.length)
      assert.ok(!trackSockets(result,z,'1').some(s=>s.id===socket.id))
      for(const src of socket.pair) {
        const run=connectedRailRun(src,result.modules)
        assert.equal(socket.end===1?run.fwd:run.back,src.w/2+p.spec.run)
      }
      const more={...q,spec:{...q.spec,run:73,end:'parallel'}}
      const longer=placeQuick(st,more,z,'1')
      const a=socket.pair[0], run=connectedRailRun(a,longer.modules)
      assert.equal(socket.end===1?run.fwd:run.back,a.w/2+73)
    }
  }
})

test('dragging off a socket restores the free pair and a user obstruction still blocks the join',()=>{
  const get=useStore.getState, before=get()
  const station=placeQuick(empty(),draft('platform',{angle:57}),-5,'1')
  const socket=trackSockets(station,-5,'1')[0]
  const quick=draft('platform',{source:'tunnel',width:3,angle:26,end:'parallel'})
  const hit=(x,y)=>({button:0,buttons:1,hit:{cell:[Math.round(x),Math.round(y),-5]}})
  try {
    useStore.setState({station,tool:'quick',quick,activeZ:-5,railLineId:'1',buildAxis:26})
    const tool=new QuickTool({})
    tool.onDown(hit(socket.x,socket.y))
    tool.onUp(hit(socket.x,socket.y))
    assert.equal(get().quick.snap,socket.id)
    const p=quickPlacement(station,get().quick,-5,'1')
    const plug=[...socket.caps][0]
    const obstruction={...station,cells:station.cells.map(c=>c===plug?{...c,tags:['wall'],finish:{n:'wall.plaster'}}:c)}
    assert.equal(placeQuick(obstruction,get().quick,-5,'1'),obstruction)
    tool.onDown(hit(p.x,p.y))
    tool.onMove(hit(p.x+30,p.y))
    tool.onUp(hit(p.x+30,p.y))
    assert.equal(get().quick.snap,undefined)
    assert.equal(get().quick.spec,quick.spec)
    assert.equal(get().station,station)
    assert.equal(get().buildAxis,26)
  } finally { useStore.setState(before) }
})

test('adjacent and stacked pairs can be extended independently at the same end',()=>{
  for(const layout of ['split','stacked']) for(const angle of [0,45,237]) for(const end of [-1,1]) {
    let st=placeQuick(empty(),draft('platform',{angle,layout}),-5,'1')
    for(const z of [-5,layout==='split'?-5:-10]) {
      const socket=trackSockets(st,z,'1').find(s=>s.end===end && !s.pair[0].cfg.tunnel)
      const q={...draft('platform',{source:'tunnel',end:'cross'}),snap:socket.id}
      const next=placeQuick(st,q,z,'1')
      assert.notEqual(next,st,[layout,angle,end,z].join())
      st=next
    }
    const occupied=new Set(st.cells.map(c=>[c.x,c.y,c.z].join()))
    assert.equal(occupied.size,st.cells.length)
    for(const m of st.modules.filter(m=>m.type==='track')) {
      for(const c of trackCells(m)) assert.ok(!occupied.has(c.join()))
    }
  }
})

test('selected tunnels align on a different level, switched paths meet opposite stock rails after save',async()=>{
  const {setCrossover,railPath,railPose}=await import('../src/sim/railSwitch.ts')
  const base=placeQuick(empty(),draft('platform',{angle:355}),-48,'1')
  const rail=base.modules.find(m=>m.type==='track')
  for(const socket of trackSockets(base,-48,'1')) {
    assert.equal(selectedSocket(base,rail.id,socket.x,socket.y),socket)
    const q={...draft('platform',{source:'tunnel',angle:355,end:'cross'}),snap:socket.id}
    const joined=placeQuick(base,q,-48,'1')
    const branch=joined.modules.find(m=>m.diversion)
    assert.ok(branch)
    assert.equal(railPath(rail,joined.modules),undefined)
    const modules=setCrossover(joined.modules,branch,true)
    assert.equal(modules.filter(m=>m.diversion?.crossed).length,2)
    const saved=parse(serialize({...joined,modules},new Date(0),-48)).state
    const pair=socket.pair.map(r=>saved.modules.find(m=>m.id===r.id))
    const world=new World(saved,5)
    world.tickOnce()
    assert.equal([...world.lineAnchors.values()].filter(a=>a.path).length,2)
    for(const [i,stock] of pair.entries()) {
      const path=railPath(stock,saved.modules)
      assert.equal(path.bends.length,1)
      const distance=socket.end===1?path.fwd:-path.back
      const far=railPose(path,distance)
      assert.ok(Math.abs(far.x-socket.end*(rail.w/2+q.spec.run))<1e-5)
      assert.equal(far.y,(1-2*i)*socket.spread)
      assert.equal(far.yaw,0)
      const {lengths,diversion}=path.bends[0]
      const mid=railPose(path,socket.end*(rail.w+lengths.at(-1)+(diversion.lead??0))/2)
      assert.ok(Math.abs(mid.y-far.y/2)<1e-5 && Math.abs(mid.yaw)>.1)
      assert.equal(railPath(stock,setCrossover(saved.modules,branch,false)),undefined)
    }
  }
})

test('selection uses the rail frame and a swept wire for a turnout',async()=>{
  const {orientedBounds,fitOutline}=await import('../src/render/moduleOutline.ts')
  const T=await import('three')
  const root=new T.Group(), box=new T.Box3Helper(new T.Box3())
  root.rotation.z=237*Math.PI/180
  root.position.set(22,7,-48)
  const mesh=new T.Mesh(new T.BoxGeometry(119,3,1))
  mesh.position.set(59,1,-.5)
  root.add(mesh)
  const bounds=orientedBounds(root,root.rotation.z)
  fitOutline(box,bounds,root)
  box.updateMatrixWorld()
  assert.ok(box.position.distanceTo(mesh.getWorldPosition(new T.Vector3()))<1e-6)
  assert.ok(box.scale.distanceTo(new T.Vector3(59.5,1.5,.5))<1e-6)
  assert.equal(box.rotation.z,root.rotation.z)
  root.userData.module={type:'track',w:48,d:3,diversion:{across:17,end:1}}
  fitOutline(box,bounds,root)
  assert.ok(box.geometry.attributes.position.count>100)
  assert.equal(box.material.depthTest,false)
  delete root.userData.module
  fitOutline(box,bounds,root)
  assert.equal(box.geometry.attributes.position.count,8)
  assert.equal(box.material.depthTest,true)
})

test('native plan textures use the local tangent and repeat by metre across chunk boundaries',()=>{
  const state=placeQuick(empty(),draft('platform',{angle:237}),-5,'1')
  const tiles=state.cells.filter(c=>c.planUv && c.z===0)
  assert.ok(tiles.length>32)
  const solid=buildSolidSet(state.cells)
  const a=237*Math.PI/180
  for(const c of [tiles[0],tiles[25],tiles.at(-1)]) {
    const chunks=meshChunk(solid,new Map(),Math.floor(c.x/16)*16,Math.floor(c.y/16)*16,0,0,undefined,undefined,[c])
    let count=0
    for(const part of chunks.parts) {
      for(let i=0;i<part.normals.length/3;i++) {
        if(part.normals[i*3+2]<.99) continue
        const [tx,ty]=part.finishAxis.slice(i*2,i*2+2)
        assert.ok(Math.abs(tx*Math.cos(a)+ty*Math.sin(a))>.99999)
        const dx=part.positions[i*3]-c.x-c.plan[0],dy=part.positions[i*3+1]-c.y-c.plan[1]
        assert.ok(Math.abs(part.uvs[i*2]-c.planUv[0]-dx*tx-dy*ty)<1e-4)
        assert.ok(Math.abs(part.uvs[i*2+1]-c.planUv[1]+dx*ty-dy*tx)<1e-4)
        count++
      }
    }
    assert.ok(count>=6)
  }
})
