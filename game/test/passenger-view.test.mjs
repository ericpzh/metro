import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { cameraRig, look } from './support/camera-rig.mjs'
import { CrowdSystem } from '../src/render/scene/systems/CrowdSystem.ts'
import {
  passengerBody, passengerFrames, passengerMaterial, passengerAppearance, passengerSpec,
  passengerDisplayedActivity, passengerActionMode, passengerActionChannel, passengerWalkFirstFrame,
  PASSENGER_OUTFITS, PASSENGER_EYE_HEIGHT, PASSENGER_STRIDE, PASSENGER_WALK_PROFILES, PASSENGER_WALK_FRAMES,
} from '../src/render/passengerModel.ts'
import { passengerIsChild, passengerWalkProfile } from '../src/sim/walking.ts'
import { useStore } from '../src/app/store.ts'
import { ANIME_META as meta } from '../src/render/animeCrowdMeta.ts'
import { packActivity } from '../src/sim/activities.ts'
import { AgentState, AgentRenderState } from '../src/sim/types.ts'

test('service hold loops do not pass through release poses, and activity pause/resume preserves the displayed moment',()=>{
 const ctx={scene:new THREE.Scene(),mats:{blob:new THREE.MeshBasicMaterial()},activeZ:0,levelBase:0,ghost:false,hideUI:true,stateIntervalMs:1000}
 const crowd=new CrowdSystem(ctx),id=127
 const frame=time=>new Float32Array([0,0,1,3,packActivity(2,time,0),id])
 crowd.setAgents(frame(6.4),1,1000);crowd.renderAgents(ctx.lastStateTime+1000,undefined,true)
 crowd.setAgents(frame(3.1),1,1000);const now=ctx.lastStateTime+500
 crowd.renderAgents(now,undefined,true)
 const time=crowd.renderedActivities[1]
 assert.ok(time>3&&time<6.5,'a short hold-loop rewind stays within the contact pose')
 crowd.setPlaying(false,now);crowd.renderAgents(now+5000,undefined,true)
 assert.equal(crowd.renderedActivities[1],time)
 crowd.setPlaying(true,now+6000);crowd.renderAgents(now+6000,undefined,true)
 assert.ok(Math.abs(crowd.renderedActivities[1]-time)<.004,'resume starts at the frozen activity, including a hold-loop boundary')
 crowd.dispose();ctx.mats.blob.dispose()
})

test('walking skirts and occupied carrying hands retain their reviewed motion while service still proceeds',()=>{
 const findId = pred => { for (let id = 0; id < 2000; id++) if (pred(passengerSpec(id))) return id; throw new Error('no matching passenger') }
 const skirtId = findId(s => s.hasDrape)
 assert.equal(passengerDisplayedActivity(6, skirtId), 6)
 assert.equal(passengerDisplayedActivity(1, skirtId), 1, 'seated skirts use the authored lap drape')
 const purseRight = findId(s => s.bagType === 'purse' && s.bagSide === 'right')
 assert.equal(passengerDisplayedActivity(7, purseRight), 14, 'a narrow run uses the free hand at its other rail')
 assert.equal(passengerDisplayedActivity(14, purseRight), 14, 'the free hand can hold its nearer rail')
 assert.equal(passengerDisplayedActivity(3, purseRight), 3, 'screen use proceeds with the free hand')
 const handbagRight = findId(s => s.bagType === 'handbag' && s.bagSide === 'right')
 assert.equal(passengerDisplayedActivity(10, handbagRight), 10, 'washing uses both hands once the handbag is set beside the sink')
 assert.equal(passengerActionMode(10, 0, handbagRight), 0, 'washing frees the handheld bag hand for two-handed washing')
 for (let id = 0; id < 100; id++) for (const hand of [7, 14]) {
  assert.ok([7, 14].includes(passengerDisplayedActivity(hand, id)), 'every carrying style supports the rail reach')
 }
})

test('action handedness is stable, varied, and always leaves a hand-owned bag alone',()=>{
 const unladenIds = []
 for (let id = 1; unladenIds.length < 1000; id++) if (passengerSpec(id).bagIndex < 0) unladenIds.push(id)
 for(const action of [2,3,4,5,6,8,11]){
  const choices=unladenIds.map(id=>passengerActionMode(action,0,id))
  const right=choices.filter(h=>h===1).length
  assert.ok(right>400&&right<600,`action ${action} uses both hands across the crowd`)
  assert.deepEqual(choices,unladenIds.map(id=>passengerActionMode(action,0,id)),'preference does not flicker between frames')
 }
 for(let id = 0; id < 300; id++) {
  const spec = passengerSpec(id)
  for (const action of [2,3,4,5,6,7,8,11,14]) {
   const mode = passengerActionMode(action, spec.outfitIndex, id)
   if (spec.bagType === 'purse' || spec.bagType === 'handbag') {
    assert.equal(mode, spec.bagSide === 'right' ? 2 : 1, 'the occupied hand never performs the action')
   }
   const channel = passengerActionChannel(action, spec.outfitIndex, id, 2)
   assert.equal(channel % 3, 2, 'hand selection preserves the walking profile')
   assert.equal(Math.floor(channel / 3), mode)
  }
  assert.equal(passengerActionMode(10, spec.outfitIndex, id), 0, 'washing sets handheld bags beside the sink and uses both hands')
 }
 const purseRight = (() => { for (let id = 0; id < 2000; id++) { const s = passengerSpec(id); if (s.bagType === 'purse' && s.bagSide === 'right') return id } })()
 assert.equal(passengerDisplayedActivity(7, purseRight, 8 / 23 * 10), 0, 'a wide run drops the reach when the rail-side hand holds a purse instead of reaching into the middle')
 assert.equal(passengerDisplayedActivity(14, purseRight, 8 / 23 * 10), 14, 'a wide run keeps reaching when the free hand is beside the rail')
 assert.equal(passengerActionMode(14, 0, purseRight), 2, 'the free left hand holds the left rail')
})

test('the followed eye tracks the selected short-legged seated pelvis and recovers on standing',()=>{
 let id=1;while(passengerIsChild(id))id++
 const ctx={scene:new THREE.Scene(),mats:{blob:new THREE.MeshBasicMaterial()},activeZ:0,levelBase:0,ghost:false,hideUI:true,stateIntervalMs:1000}
 const c=new CrowdSystem(ctx);let eye=0;c.followAgentId=id;c.onEyePose=(_x,_y,z)=>{eye=z}
 const show=(kind,time)=>{c.setAgents(new Float32Array([0,0,1,3,packActivity(kind,time,0),id]),1,1000);c.renderAgents(ctx.lastStateTime+1000,undefined,true);return eye}
 const standing=show(0,0),seated=show(1,5)
 assert.ok(Math.abs(standing-seated)>.04&&Math.abs(standing-seated)<.6,'the eye follows the selected pelvis at the equipment seat height')
 const recovered=show(0,0);assert.ok(Math.abs(recovered-standing)<1e-5)
 c.dispose();ctx.mats.blob.dispose()
})

test('gate and rail release interpolation never crosses into the opposite hand or another lane',()=>{
 const ctx={scene:new THREE.Scene(),mats:{blob:new THREE.MeshBasicMaterial()},activeZ:0,levelBase:0,ghost:false,hideUI:true,stateIntervalMs:1000}
 const c=new CrowdSystem(ctx),id=127
 for(const [kind,time,limit] of [[6,2,4],[7,1.1,2.3]]){
  c.setAgents(new Float32Array([0,0,1,1,packActivity(kind,time,0),id]),1,1000);c.renderAgents(ctx.lastStateTime+1000,undefined,true)
  c.setAgents(new Float32Array([0,0,1,1,0,id]),1,1000);c.renderAgents(ctx.lastStateTime+500,undefined,true)
  assert.ok(c.renderedActivities[1]<limit,'the retiring gesture stays inside its own release interval')
 }
 c.dispose();ctx.mats.blob.dispose()
})

test('escalator rides encode per-passenger scale-alignment flags and grip weight in the outfit overlay',()=>{
 const ctx={scene:new THREE.Scene(),mats:{blob:new THREE.MeshBasicMaterial()},activeZ:0,levelBase:0,ghost:false,hideUI:true,stateIntervalMs:1000}
 const c=new CrowdSystem(ctx)
 let id=1;while(passengerSpec(id).bagType==='purse'||passengerSpec(id).bagType==='handbag')id++
 const actAttr=c.agents.geometry.getAttribute('passengerActivity')
 for(const [kind,variant,expectedBits] of [[7,0,32],[14,0,33],[7,1,36],[14,3,39]]){
  const midTime=(variant*6+2.5)/23*10
  c.setAgents(new Float32Array([0,0,1,6,packActivity(kind,midTime,0),id]),1,1000)
  c.renderAgents(ctx.lastStateTime+1000,undefined,true)
  const w=actAttr.getW(0)
  assert.equal(Math.floor(w),expectedBits,`kind=${kind} variant=${variant} encodes rail flags`)
  assert.ok((w-Math.floor(w))>0.95,'mid-ride grip carries full scale-alignment weight')
 }
 // End-of-ride frame tapers scale alignment back to zero.
 c.setAgents(new Float32Array([0,0,1,6,packActivity(7,5/23*10,0),id]),1,1000)
 c.renderAgents(ctx.lastStateTime+1000,undefined,true)
 assert.ok(actAttr.getW(0)-Math.floor(actAttr.getW(0))<1e-3,'release frame tapers scale alignment to zero')
 c.dispose();ctx.mats.blob.dispose()
})

for (const preset of ['iso', 'plan']) {
  test(`passenger eye view restores the ${preset} camera, lens and projection`, () => {
    const { cam, keys } = cameraRig()
    cam.setPreset(preset)
    cam.setFov(52)
    const position = cam.camera.position.clone()
    const aim = cam.controls.target.clone()
    const direction = look(cam)
    const projection = cam.activeCamera().type
    cam.beginEyeView()
    cam.setEyePose(4, 8, -8 + PASSENGER_EYE_HEIGHT, Math.PI / 2)
    assert.equal(cam.activeCamera().type, 'PerspectiveCamera')
    assert.ok(look(cam).distanceTo(new THREE.Vector3(0, 1, 0)) < 1e-10)
    keys.add('w')
    cam.panCamera(0.5)
    assert.deepEqual(cam.camera.position.toArray(), [4, 8, -8 + PASSENGER_EYE_HEIGHT])
    cam.endEyeView()
    assert.ok(cam.camera.position.distanceTo(position) < 1e-10)
    assert.ok(cam.controls.target.distanceTo(aim) < 1e-10)
    assert.ok(look(cam).distanceTo(direction) < 1e-10)
    assert.equal(cam.fov(), 52)
    assert.equal(cam.camera.near, 0.5)
    assert.equal(cam.activeCamera().type, projection)
    assert.equal(cam.controls.enabled, true)
    cam.dispose()
  })
}

test('passenger view restores display settings even after changing the followed person', () => {
  const original = useStore.getState()
  useStore.setState({ hideUI: false, ortho: true, cutaway: true, overlayOn: true, hideSectionSurface: false, zoneOverlayOn: true })
  try {
    useStore.getState().followPassenger(23)
    assert.equal(useStore.getState().hideUI, true)
    assert.equal(useStore.getState().ortho, false)
    useStore.getState().followPassenger(24)
    useStore.getState().endPassengerView()
    const s = useStore.getState()
    assert.equal(s.followAgentId, null)
    assert.equal(s.hideUI, false)
    assert.equal(s.ortho, true)
    assert.equal(s.cutaway, true)
    assert.equal(s.overlayOn, true)
    assert.equal(s.zoneOverlayOn, true)
    assert.equal(s.hideSectionSurface, false)
  } finally { useStore.setState(original) }
})

test('invalid passenger ids cannot enter eye view or overwrite its saved display state', () => {
  const original = useStore.getState()
  try {
    useStore.setState({ followAgentId: null, passengerViewBefore: null, hideUI: false })
    useStore.getState().followPassenger(-1)
    useStore.getState().followPassenger(Number.NaN)
    assert.equal(useStore.getState().followAgentId, null)
    assert.equal(useStore.getState().passengerViewBefore, null)
    assert.equal(useStore.getState().hideUI, false)
  } finally { useStore.setState(original) }
})

test('eye pose uses interpolated positions and stable identity through crowd compaction', () => {
  const ctx = { scene: new THREE.Scene(), mats: { blob: new THREE.MeshBasicMaterial() },
    activeZ: 0, levelBase: 0, ghost: false, hideUI: true, stateIntervalMs: 1000 }
  const crowd = new CrowdSystem(ctx)
  let pose
  let lost = false
  crowd.followAgentId = 7
  crowd.onEyePose = (...args) => { pose = args }
  crowd.onFollowLost = () => { lost = true }
  const frame = (entries) => crowd.setAgents(new Float32Array(entries), entries.length / 6, 1000)
  frame([0, 0, 0, 0, 0, 3, 10, 0, 0, 0, 0, 7])
  frame([0, 0, 0, 0, 0, 3, 10, 2, 0, 0, 0, 7])
  crowd.renderAgents(ctx.lastStateTime + 500)
  const spec7 = passengerSpec(7)
  assert.ok(new THREE.Vector3(...pose.slice(0, 3)).distanceTo(new THREE.Vector3(10, 1, spec7.eyeHeight * spec7.heightScale)) < 1e-10)
  assert.ok(Math.abs(pose[3] - Math.PI / 2) < 1e-6)
  frame([10, 2, 0, 0, 0, 7])
  crowd.renderAgents(ctx.lastStateTime + 1000)
  assert.ok(Math.abs(pose[3] - Math.PI / 2) < 1e-6, 'queued passenger retains their facing after a preceding slot disappears')
  assert.equal(crowd.agents.count, 0, 'own head is excluded from the first-person draw')
  frame([])
  crowd.renderAgents(ctx.lastStateTime)
  assert.equal(lost, true, 'departing passenger exits follow instead of leaving a stranded camera')
  crowd.dispose()
  ctx.mats.blob.dispose()
})

test('outfits, proportions and ink tones follow identity through buffer reordering', () => {
  const ctx = { scene: new THREE.Scene(), mats: { blob: new THREE.MeshBasicMaterial() },
    activeZ: 0, levelBase: 0, ghost: false, hideUI: true, stateIntervalMs: 1000 }
  const crowd = new CrowdSystem(ctx)
  const frame = (ids) => {
    crowd.setAgents(new Float32Array(ids.flatMap(id => [id, 0, 0, 2, 0, id])), ids.length, 1000)
    crowd.renderAgents(ctx.lastStateTime + 1000)
  }
  const appearance = (slot) => {
    const matrix = new THREE.Matrix4(), color = new THREE.Color()
    crowd.agents.getMatrixAt(slot, matrix)
    crowd.agents.getColorAt(slot, color)
    return [crowd.agents.geometry.getAttribute('passengerOutfit').getX(slot),
      new THREE.Vector3().setFromMatrixScale(matrix).toArray(), color.toArray()]
  }
  frame([3, 7, 23])
  const before = appearance(1)
  frame([7, 23, 3])
  assert.deepEqual(appearance(0), before)
  const previousMesh = crowd.agents, previousBuffer = crowd.cur
  frame(Array.from({length: 1300}, (_, id) => id))
  assert.notEqual(crowd.cur, previousBuffer, 'snapshot capacity actually grows')
  assert.equal(crowd.agents, previousMesh, 'snapshot growth reuses the existing instanced draw')
  frame([7, 23, 3])
  assert.deepEqual(appearance(0), before, 'variant, scale and ink survive snapshot growth and compaction')
  const identities = Array.from({length: 20000}, (_,i) => passengerAppearance(i))
  assert.equal(new Set(identities.map(a => a[0])).size, PASSENGER_OUTFITS.length)
  assert.ok(new Set(identities.map(a => a[1])).size > 20)
  assert.ok(new Set(identities.map(a => a[2])).size > 20)
  crowd.dispose()
  ctx.mats.blob.dispose()
})

test('child-sized anime passengers retain child skeletons, eye heights and selection', () => {
  const identities = Array.from({length: 1000}, (_,id) => ({id, spec: passengerSpec(id)}))
  const kids = identities.filter(({id}) => passengerIsChild(id))
  assert.ok(kids.length > 170 && kids.length < 230, 'about one in five passengers is a child')
  assert.ok(kids.every(({spec}) => spec.body === 'boy' || spec.body === 'girl'))
  assert.ok(kids.every(({spec}) => spec.baseHeight < 1.35 && spec.eyeHeight < 1.25))
  const ctx = { scene: new THREE.Scene(), mats: { blob: new THREE.MeshBasicMaterial() },
    activeZ: 0, levelBase: 0, ghost: false, hideUI: true, stateIntervalMs: 1000 }
  const crowd = new CrowdSystem(ctx), kid = kids[0]
  let eye
  crowd.followAgentId = kid.id
  crowd.onEyePose = (...args) => { eye = args }
  crowd.setAgents(new Float32Array([0,0,0,2,0,kid.id]), 1, 1000)
  crowd.renderAgents(ctx.lastStateTime + 1000)
  assert.ok(Math.abs(eye[2] - kid.spec.eyeHeight * kid.spec.heightScale) < 1e-5)
  crowd.followAgentId = null
  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 100)
  camera.up.set(0,0,1);camera.position.set(0,-5,1);camera.lookAt(0,0,1);camera.updateMatrixWorld(true)
  const p = new THREE.Vector3(0,0,1.0*kid.spec.heightScale).project(camera)
  assert.equal(crowd.pickAgent((p.x+1)*400,(1-p.y)*400,camera,{left:0,top:0,width:800,height:800},Infinity),kid.id)
  crowd.dispose();ctx.mats.blob.dispose()
})

test('anime human mesh has human bounds, opaque depth-writing material, and valid gait loop', () => {
  const body = passengerBody()
  assert.ok(body.boundingBox.max.z >= 1.70 && body.boundingBox.max.z < 1.90)
  const material = passengerMaterial()
  assert.equal(material.isMeshBasicMaterial, true)
  assert.equal(material.toneMapped, false)
  assert.equal(material.transparent, false)
  assert.equal(material.opacity, 1)
  assert.equal(material.depthWrite, true)
  body.dispose()
  material.dispose()
})

test('gait covers one complete walk cycle per stride and interpolates through its loop seam', () => {
  const first = passengerWalkFirstFrame(0, 0)
  const before = passengerFrames(PASSENGER_STRIDE * 0.99, 0, 1, [0, 0, 0, 0], 0, 0)
  assert.equal(before[0], first + PASSENGER_WALK_FRAMES - 1)
  assert.equal(before[1], first)
  assert.ok(before[2] > 0.7)
  assert.deepEqual(passengerFrames(PASSENGER_STRIDE, 0, 1, [0, 0, 0, 0], 0, 0), passengerFrames(0, 0, 1, [0, 0, 0, 0], 0, 0))
})

test('cadence follows displayed speed and the scaled step length for adults and children', () => {
  const ctx = {scene:new THREE.Scene(),mats:{blob:new THREE.MeshBasicMaterial()},
    activeZ:0,levelBase:0,ghost:false,hideUI:true,stateIntervalMs:1000}
  const crowd = new CrowdSystem(ctx)
  const child = Array.from({length:100},(_,i)=>i+1).find(id=>passengerIsChild(id))
  const adult = Array.from({length:100},(_,i)=>i+1).find(id=>!passengerIsChild(id))
  const ids = [child,adult]
  const frame = x => crowd.setAgents(new Float32Array(ids.flatMap(id=>[x,0,0,1,0,id])),2,1000)
  const phase = slot => {
    const p=crowd.agents.geometry.getAttribute('passengerPose')
    const spec=passengerSpec(ids[slot])
    const first=passengerWalkFirstFrame(passengerWalkProfile(ids[slot]),spec.bodyIndex)
    return (p.getX(slot)-first+p.getZ(slot))/PASSENGER_WALK_FRAMES
  }
  frame(0);frame(0.1)
  crowd.renderAgents(ctx.lastStateTime)
  const start=ids.map((_,i)=>phase(i))
  crowd.renderAgents(ctx.lastStateTime+500)
  const half=ids.map((_,i)=>phase(i))
  crowd.renderAgents(ctx.lastStateTime+1000)
  ids.forEach((id,i)=>{
    const step=PASSENGER_WALK_PROFILES[passengerWalkProfile(id)].stride*passengerAppearance(id)[2]
    assert.ok(Math.abs(((half[i]-start[i]+1)%1)-0.05/step)<1e-5, 'half the translation advances half the stride phase')
    assert.ok(Math.abs(((phase(i)-start[i]+1)%1)-0.1/step)<1e-5, 'the end pose uses the same travel as the instance position')
  })
  crowd.dispose();ctx.mats.blob.dispose()
})

test('stairs walk by slope distance at every LOD tier and age while escalators and lifts keep planted feet', () => {
  const child=Array.from({length:50},(_,i)=>i+1).find(passengerIsChild)
  const adult=Array.from({length:50},(_,i)=>i+1).find(id=>!passengerIsChild(id))
  for (const graphicsQuality of ['high','balanced','low']) for (const direction of [-1,1]) {
    const ctx={scene:new THREE.Scene(),mats:{blob:new THREE.MeshBasicMaterial()},activeZ:0,levelBase:0,ghost:false,hideUI:true,stateIntervalMs:1000,graphicsQuality}
    const crowd=new CrowdSystem(ctx),ids=[child,adult]
    const frame=(x,z,order=ids,state=AgentRenderState.StairWalking)=>crowd.setAgents(new Float32Array(order.flatMap(id=>[x,id===child?0:2,z,state,0,id])),2,1000)
    frame(0,1)
    const starts=ids.map((_,i)=>crowd.gaitPhases[i])
    frame(.3,1+direction*.4)
    const time=ctx.lastStateTime
    for(let i=0;i<=20;i++)crowd.renderAgents(time+i*50,undefined,true)
    const mesh=crowd.agents
    assert.equal(mesh.count,2)
    const pose=mesh.geometry.getAttribute('passengerPose')
    const ends=ids.map((id,i)=>{
      assert.ok(pose.getW(i)>.99,'stairs use a full walking cycle instead of the standing frame')
      const profileIdx = passengerWalkProfile(id)
      const profile=PASSENGER_WALK_PROFILES[profileIdx]
      const first=passengerWalkFirstFrame(profileIdx,passengerSpec(id).bodyIndex)
      const phase=(pose.getX(i)-first+pose.getZ(i))/meta.walkFrames
      const expected=(starts[i]+.5/(profile.stride*passengerAppearance(id)[2]))%1
      assert.ok(Math.abs(phase-expected)<1e-5,'stride includes vertical stair travel')
      return phase
    })
    frame(.3,1+direction*.4,[adult,child])
    assert.ok(Math.abs(crowd.gaitPhases[0]-ends[1])<1e-5 && Math.abs(crowd.gaitPhases[1]-ends[0])<1e-5,'stair stride follows identity through compaction')
    frame(.6,1.8,ids,AgentState.Riding)
    const transported=ctx.lastStateTime
    for(let i=0;i<=20;i++)crowd.renderAgents(transported+i*50,undefined,true)
    assert.ok(pose.getW(0)<.001 && pose.getW(1)<.001,'transported passengers do not walk because their world position moves')
    crowd.dispose();ctx.mats.blob.dispose()
  }
})

test('gait follows travelled distance, survives slot reordering and settles when waiting or riding', () => {
  const ctx = { scene: new THREE.Scene(), mats: { blob: new THREE.MeshBasicMaterial() },
    activeZ: 0, levelBase: 0, ghost: false, hideUI: true, stateIntervalMs: 1000 }
  const crowd = new CrowdSystem(ctx)
  const frame = (agents) => crowd.setAgents(new Float32Array(agents), agents.length / 6, 1000)
  const pose = (slot) => {
    const a = crowd.agents.geometry.getAttribute('passengerPose')
    return [a.getX(slot), a.getY(slot), a.getZ(slot), a.getW(slot)]
  }
  frame([0,0,0,1,0,3, 10,0,0,1,0,7])
  frame([0.5,0,0,1,0,3, 10.4,0,0,1,0,7])
  let time = ctx.lastStateTime + 900
  for (let i=0;i<8;i++) crowd.renderAgents(time + i*10)
  const moving = pose(1)
  assert.ok(moving[3] > 0.3, 'moving passengers use the authored walking pose')
  crowd.renderAgents(time + 970)
  const atEnd = pose(1)
  crowd.renderAgents(time + 1070)
  assert.deepEqual(pose(1).slice(0,3), atEnd.slice(0,3), 'paused/no further movement never advances the stride')
  const phase = crowd.gaitPhases[1]
  frame([10.4,0,0,2,0,7, 0.5,0,0,2,0,3])
  const stride=PASSENGER_WALK_PROFILES[passengerWalkProfile(7)].stride*passengerAppearance(7)[2]
  assert.ok(Math.abs(crowd.gaitPhases[0] - ((phase + 0.4/stride)%1)) < 1e-5, 'phase follows identity through reorder')
  time = ctx.lastStateTime
  for(let i=0;i<20;i++) crowd.renderAgents(time+i*50)
  assert.ok(pose(0)[3] < 0.001, 'queued passengers settle into idle')
  frame([11.4,0,1,6,0,7])
  time=ctx.lastStateTime
  for(let i=0;i<20;i++) crowd.renderAgents(time+i*50)
  assert.ok(pose(0)[3] < 0.001, 'a transported passenger does not march along the escalator')
  crowd.dispose()
  ctx.mats.blob.dispose()
})

test('pause freezes a mid-stride pose through duplicate and reordered snapshots, then resumes smoothly', () => {
  const ctx = { scene: new THREE.Scene(), mats: { blob: new THREE.MeshBasicMaterial() },
    activeZ: 0, levelBase: 0, ghost: false, hideUI: true, stateIntervalMs: 1000 }
  const crowd = new CrowdSystem(ctx)
  const frame = ids => crowd.setAgents(new Float32Array(ids.flatMap(([id,x]) => [x,0,0,1,0,id])), ids.length, 1000)
  const shown = slot => {
    const matrix = new THREE.Matrix4()
    crowd.agents.getMatrixAt(slot, matrix)
    const pose = crowd.agents.geometry.getAttribute('passengerPose')
    return { matrix: matrix.toArray(), pose: [pose.getX(slot),pose.getY(slot),pose.getZ(slot),pose.getW(slot)] }
  }
  frame([[7,0],[23,3]])
  frame([[7,1],[23,4]])
  const start = ctx.lastStateTime
  for(let i=0;i<12;i++)crowd.renderAgents(start + 100 + i*20)
  crowd.setPlaying(false, start + 350)
  const paused = shown(0)
  assert.ok(paused.pose[3] > 0.8, 'paused walker has not blended into standing')
  for(let i=0;i<20;i++)crowd.renderAgents(start + 400 + i*100)
  assert.deepEqual(shown(0), paused, 'wall clock time changes neither stride nor position')
  frame([[23,4],[7,1]]) // the worker sends its current state on pause/speed changes
  crowd.renderAgents(ctx.lastStateTime + 5000)
  assert.deepEqual(shown(1), paused, 'duplicate snapshot and compaction preserve the displayed pose')
  const resumed = ctx.lastStateTime + 6000
  crowd.setPlaying(true, resumed)
  frame([[23,4],[7,1]]) // the resume control also repeats the current state
  crowd.renderAgents(resumed)
  const first = shown(1)
  assert.deepEqual(first.matrix, paused.matrix, 'resume starts at the frozen position')
  for(let i=0;i<3;i++)assert.ok(Math.abs(first.pose[i]-paused.pose[i])<1e-5)
  crowd.renderAgents(resumed + 100)
  assert.notDeepEqual(shown(1).matrix, paused.matrix, 'movement continues after resuming')
  crowd.dispose();ctx.mats.blob.dispose()
})

test('selection covers the displayed head and legs during interpolation and pause', () => {
  const ctx = { scene: new THREE.Scene(), mats: { blob: new THREE.MeshBasicMaterial() },
    activeZ: 0, levelBase: 0, ghost: false, hideUI: true, stateIntervalMs: 1000 }
  const crowd = new CrowdSystem(ctx)
  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 100)
  camera.up.set(0,0,1);camera.position.set(0,-5,1);camera.lookAt(0,0,1);camera.updateMatrixWorld(true)
  const rect={left:0,top:0,width:800,height:800}
  const click=(x,z,blocker=Infinity)=> {
    const p=new THREE.Vector3(x,0,z).project(camera)
    return crowd.pickAgent((p.x+1)*400,(1-p.y)*400,camera,rect,blocker)
  }
  crowd.setAgents(new Float32Array([0,0,0,1,0,7]),1,1000)
  crowd.setAgents(new Float32Array([4,0,0,1,0,7]),1,1000)
  const start=ctx.lastStateTime
  crowd.renderAgents(start+250)
  const height=passengerAppearance(7)[1]
  assert.equal(click(1,0.3*height),7,'legs at interpolated position are selectable')
  assert.equal(click(1,1.6*height),7,'head is selectable without aiming at one central point')
  assert.equal(click(4,1),-1,'future simulation position is not the drawn passenger')
  assert.equal(click(1,1,2),-1,'a wall in front still blocks the pick')
  crowd.setPlaying(false,start+250)
  crowd.setAgents(new Float32Array([4,0,0,1,0,7]),1,1000)
  crowd.renderAgents(ctx.lastStateTime+5000)
  assert.equal(click(1,1),7,'paused passenger stays selectable at the frozen position')
  crowd.setAgentsVisible(false)
  assert.equal(click(1,1),-1,'hidden passengers are not selected')
  crowd.dispose();ctx.mats.blob.dispose()
})


test('first person adopts the initial heading, then mouse look stays independent of passenger turns', () => {
  const {cam}=cameraRig()
  const original=look(cam).clone(), position=cam.camera.position.clone()
  cam.beginEyeView();cam.setEyePose(1,2,1.6,Math.PI/2)
  assert.ok(look(cam).distanceTo(new THREE.Vector3(0,1,0))<1e-10)
  cam.setEyePose(4,5,1.7,-Math.PI/2)
  assert.ok(look(cam).distanceTo(new THREE.Vector3(0,1,0))<1e-10, 'agent turning does not force the view to turn')
  cam.lookEyeBy(150,-100)
  const free=look(cam).clone()
  assert.ok(free.z>0.2, 'mouse up looks upward')
  assert.ok(free.x>0.2, 'mouse right turns right')
  cam.setEyePose(10,15,1.5,0)
  assert.deepEqual(cam.camera.position.toArray(),[10,15,1.5])
  assert.ok(look(cam).distanceTo(free)<1e-10, 'camera translation preserves the mouse view')
  cam.lookEyeBy(0,-10000)
  assert.ok(look(cam).z<1, 'vertical mouse look stops before the pole flips the view')
  cam.endEyeView();cam.lookEyeBy(100,100)
  assert.ok(look(cam).distanceTo(original)<1e-10)
  assert.ok(cam.camera.position.distanceTo(position)<1e-10)
  cam.beginEyeView();cam.setEyePose(0,0,1.6,0)
  assert.ok(look(cam).distanceTo(new THREE.Vector3(1,0,0))<1e-10, 'next entry resets to that passenger heading')
  cam.endEyeView();cam.dispose()
})


test('first person mouse look requires a held button and stops immediately on release', () => {
  const {cam}=cameraRig();cam.beginEyeView();cam.setEyePose(0,0,1.6,0)
  const original=look(cam).clone()
  const event=(x,y,buttons)=>({clientX:x,clientY:y,buttons,pointerType:'mouse'})
  cam.onEdgePointerMove(event(100,100,0));cam.onEdgePointerMove(event(180,50,0))
  assert.ok(look(cam).distanceTo(original)<1e-10,'hover does not change the camera')
  cam.onEyePointerDown(event(180,50,1));cam.onEdgePointerMove(event(260,20,1))
  const dragged=look(cam).clone()
  assert.ok(dragged.distanceTo(original)>0.1,'holding click allows free look')
  cam.onEdgePointerUp(event(260,20,0));cam.onEdgePointerMove(event(400,200,0))
  assert.ok(look(cam).distanceTo(dragged)<1e-10,'release freezes orientation')
  cam.onEyePointerDown(event(400,200,1));cam.onEdgePointerMove(event(400,200,1))
  assert.ok(look(cam).distanceTo(dragged)<1e-10,'new click does not jump to the old pointer position')
  cam.endEyeView();cam.dispose()
})

test('leaving a queue onto stairs or into a lift never carries stale Wait yaw or snaps sideways on lane alignment', () => {
  const ctx = { scene: new THREE.Scene(), mats: { blob: new THREE.MeshBasicMaterial() }, activeZ: 0, levelBase: 0, ghost: false, hideUI: true, stateIntervalMs: 1000 }
  const crowd = new CrowdSystem(ctx)
  const id = 42
  let yaw = 0
  crowd.followAgentId = id
  crowd.onEyePose = (_x, _y, _z, y) => { yaw = y }

  // 1. Queued at stair entrance facing +X (yaw = 0), then landing lane-alignment shifts sideways (+Y) at k=0 (dz=0):
  crowd.setAgents(new Float32Array([0, 0, 1, AgentState.Queuing, packActivity(12, 1, 0), id]), 1, 1000)
  crowd.renderAgents(ctx.lastStateTime + 1000, undefined, true)
  crowd.setAgents(new Float32Array([0, 0.4, 1, AgentRenderState.StairWalking, 0, id]), 1, 1000)
  crowd.renderAgents(ctx.lastStateTime + 500, undefined, true)
  assert.ok(Math.cos(yaw - 0) > 0.99, `stair lane-alignment snap must keep facing forward (+X), got yaw=${yaw}`)
  assert.equal(crowd.renderedActivities[0], 0, 'leaving Wait queue must not carry over Wait pose onto stairs')

  // 2. Queued facing -Y (-PI/2), then walking forward into lift (+Y, +PI/2):
  crowd.setAgents(new Float32Array([0, 0, 1, AgentState.Queuing, packActivity(12, 2, -Math.PI / 2), id]), 1, 1000)
  crowd.renderAgents(ctx.lastStateTime + 1000, undefined, true)
  crowd.setAgents(new Float32Array([0, 1.2, 1, AgentState.Walking, 0, id]), 1, 1000)
  crowd.renderAgents(ctx.lastStateTime + 500, undefined, true)
  assert.ok(Math.cos(yaw - Math.PI / 2) > 0.99, `walking from queue must face travel direction (+Y), got yaw=${yaw}`)
  crowd.dispose(); ctx.mats.blob.dispose()
})

test('walking turns damp smoothly and stopped walkers plant cleanly without levitating mid-stride', () => {
  const ctx = { scene: new THREE.Scene(), mats: { blob: new THREE.MeshBasicMaterial() }, activeZ: 0, levelBase: 0, ghost: false, hideUI: true, stateIntervalMs: 1000 }
  const crowd = new CrowdSystem(ctx)
  const id = 77
  const poseW = () => crowd.agents.geometry.getAttribute('passengerPose').getW(0)

  // Walk east (+X) to build full gait weight.
  crowd.setAgents(new Float32Array([0, 0, 1, AgentState.Walking, 0, id]), 1, 1000)
  crowd.setAgents(new Float32Array([1.15, 0, 1, AgentState.Walking, 0, id]), 1, 1000)
  let now = ctx.lastStateTime
  for (let i = 0; i <= 10; i++) { now += 50; crowd.renderAgents(now, undefined, true) }
  assert.ok(poseW() > 0.9, 'steady walker reaches full walk weight')

  // Turning 90° north (+Y) damps smoothly across frames rather than snapping in one frame.
  crowd.setAgents(new Float32Array([1.15, 1.15, 1, AgentState.Walking, 0, id]), 1, 1000)
  ctx.lastStateTime = now
  now += 30
  crowd.renderAgents(now, undefined, true)
  const midYaw = crowd.yaws[0]
  assert.ok(midYaw > 0.1 && midYaw < Math.PI / 2 - 0.1, `walking turn should ease gradually, got yaw=${midYaw}`)
  for (let i = 2; i <= 25; i++) { now += 30; crowd.renderAgents(now, undefined, true) }
  assert.ok(Math.abs(crowd.yaws[0] - Math.PI / 2) < 0.05, 'walking turn converges to target heading')

  // Stopping completely settles feet cleanly to idle (no frozen mid-stride levitation).
  crowd.setAgents(new Float32Array([1.15, 1.15, 1, AgentState.Walking, 0, id]), 1, 1000)
  ctx.lastStateTime = now
  for (let i = 1; i <= 20; i++) { now += 50; crowd.renderAgents(now, undefined, true) }
  assert.ok(poseW() < 0.01, `stopped walker should plant to idle, got ${poseW()}`)
  crowd.dispose(); ctx.mats.blob.dispose()
})
