import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {ExplodedConnections} from '../src/render/explodedConnections.ts'
import {orientedModuleAnchor, orientedModulePoint} from '../src/sim/blockAxis.ts'
import {escalatorInclineRun} from '../src/sim/escalators.ts'

const levels=[-10,-5,0],offsets=new Map([[-10,0],[-5,20],[0,40]])
const ramp=(type,id=type)=>({id,type,x:0,y:0,z:-10,from:{x:0,y:0,z:-10},to:{x:10,y:0,z:-5},cfg:type==='stair'?{style:'straight',width:2}:{dir:'up'}})
const shifts=()=>levels.map(()=>new THREE.Vector3())

test('every stair, escalator and elevator receives a dashed light-blue seam guide',()=>{
 const lift={id:'lift',type:'lift',x:4,y:8,z:-10,from:{x:4,y:8,z:-10},to:{x:4,y:8,z:0},cfg:{size:3}}
 const modules=[ramp('stair'),ramp('escalator'),lift],before=structuredClone(modules)
 const guide=new ExplodedConnections(modules,levels,offsets,[0,1],shifts())
 assert.deepEqual(guide.connections.map(c=>c.moduleId),['stair','escalator','lift','lift'])
 assert.deepEqual(modules,before)
 assert.ok(guide.lines.material instanceof THREE.LineDashedMaterial)
 assert.equal(guide.lines.material.color.getHex(),0x8ed8ff)
 const liftPoint=guide.connections[2].point
 assert.deepEqual(liftPoint.toArray(),[5.5,9.5,-5])
 for(const c of guide.connections)assert.equal(levels[c.upper]-levels[c.lower],5)
 guide.dispose()
})

test('guide endpoints follow only their own floors, reuse buffers and restore with reset offsets',()=>{
 const moved=shifts(),guide=new ExplodedConnections([ramp('escalator')],levels,offsets,[0,1],moved)
 const position=guide.lines.geometry.getAttribute('position'),distance=guide.lines.geometry.getAttribute('lineDistance')
 const before=Array.from(position.array)
 moved[0].set(10,30,4);guide.update()
 assert.equal(guide.lines.geometry.getAttribute('position'),position)
 assert.equal(guide.lines.geometry.getAttribute('lineDistance'),distance)
 assert.deepEqual(Array.from(position.array).slice(3),before.slice(3))
 assert.ok(Math.abs(position.getX(0)-before[0]-10)<1e-5)
 assert.ok(Math.abs(position.getY(0)-before[1]-30)<1e-5)
 assert.equal(position.getZ(0),before[2]+4)
 for(const v of moved)v.set(0,0,0);guide.update()
 assert.deepEqual(Array.from(position.array),before)
 const raycaster=new THREE.Raycaster(new THREE.Vector3(0,0,10),new THREE.Vector3(0,0,-1))
 assert.deepEqual(raycaster.intersectObject(guide.lines),[],'guides never intercept selection')
 guide.dispose()
})

test('multi-floor turned stairs use their actual flights; missing trays and flat pieces create no guide',()=>{
 const stair=ramp('stair');stair.to={x:10,y:10,z:0};stair.cfg.flights=[{from:stair.from,to:{x:10,y:0,z:-5}},{from:{x:10,y:0,z:-5},to:stair.to}]
 const guide=new ExplodedConnections([stair],levels,offsets,[1,-1],shifts())
 assert.equal(guide.connections.length,2)
 assert.ok(guide.connections[1].point.y>0)
 const absent=new ExplodedConnections([stair],[0],offsets,[1,1],[new THREE.Vector3()])
 assert.equal(absent.connections.length,0)
 const flat=ramp('escalator');flat.to.z=-10
 const same=new ExplodedConnections([flat],levels,offsets,[1,1],shifts())
 assert.equal(same.connections.length,0)
 guide.dispose();absent.dispose();same.dispose()
})

test('guides disappear when either endpoint floor is hidden and restore with the same buffers',()=>{
 const visible=[true,true,true],guide=new ExplodedConnections([ramp('escalator')],levels,offsets,[0,1],shifts(),visible)
 const position=guide.lines.geometry.attributes.position,distance=guide.lines.geometry.attributes.lineDistance
 const initial=position.array.slice()
 assert.equal(guide.lines.geometry.drawRange.count,2)
 visible[1]=false;guide.update();assert.equal(guide.lines.geometry.drawRange.count,0)
 visible[1]=true;guide.update();assert.equal(guide.lines.geometry.drawRange.count,2)
 assert.equal(guide.lines.geometry.attributes.position,position);assert.equal(guide.lines.geometry.attributes.lineDistance,distance)
 assert.deepEqual(position.array,initial)
 visible[0]=false;guide.update();assert.equal(guide.lines.geometry.drawRange.count,0)
 guide.dispose()
})

test('rotated vertical guides align with orientedModulePoint and 1m block steps emit no phantom cross-band guides',()=>{
 const anchor=orientedModuleAnchor(163,-4,29)
 const esc={id:'esc-29',type:'escalator',...anchor,z:-20,rot:3,from:{x:163,y:-4,z:-20},to:{x:137,y:-4,z:-5},cfg:{incline:30,dir:'up',width:2}}
 const liftAnchor=orientedModuleAnchor(40,-20,29)
 const lift={id:'lift-29',type:'lift',...liftAnchor,z:-10,rot:0,from:{x:40,y:-20,z:-10},to:{x:40,y:-20,z:0},cfg:{size:3}}
 // 1m block stair sitting on floor z=-11 rising to z=-10 lives strictly inside [-10,-9] and never crosses into -15.
 const step={id:'step-1m',type:'stair',x:4,y:52,z:-11,rot:3,from:{x:4,y:53,z:-11},to:{x:4,y:51,z:-10},cfg:{width:1,block:true,blockHeight:1}}
 const lvls=[-20,-15,-10,-5,0], offs=new Map([[-20,0],[-15,20],[-10,40],[-5,60],[0,80]])
 const guide=new ExplodedConnections([esc,lift,step],lvls,offs,[0,1],lvls.map(()=>new THREE.Vector3()))
 assert.equal(guide.connections.filter(c=>c.moduleId==='step-1m').length,0,'1m boundary step emits no phantom guide')
 const escConns=guide.connections.filter(c=>c.moduleId==='esc-29')
 assert.equal(escConns.length,3)
 const inc=escalatorInclineRun(esc)
 for(const c of escConns) {
  const z=lvls[c.upper], t=(z-1-inc.from.z)/(inc.to.z-inc.from.z)
  const [ex,ey]=orientedModulePoint(esc,inc.from.x+(inc.to.x-inc.from.x)*t+.5,inc.from.y+(inc.to.y-inc.from.y)*t+.5)
  assert.ok(Math.abs(c.point.x-ex)<1e-6 && Math.abs(c.point.y-ey)<1e-6,'escalator guide uses oriented world point')
 }
 const liftConns=guide.connections.filter(c=>c.moduleId==='lift-29')
 assert.equal(liftConns.length,2)
 const [lx,ly]=orientedModulePoint(lift,lift.x+1.5,lift.y+1.5)
 assert.ok(Math.abs(liftConns[0].point.x-lx)<1e-6 && Math.abs(liftConns[0].point.y-ly)<1e-6,'lift guide uses oriented world point')
 guide.dispose()
})
