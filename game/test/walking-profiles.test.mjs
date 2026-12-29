import test from 'node:test'
import assert from 'node:assert/strict'
import { AgentPool } from '../src/sim/agents.ts'
import { Rng } from '../src/sim/rng.ts'
import { WALK_PROFILES } from '../src/sim/constants.ts'
import { passengerProportions, passengerWalkProfile, passengerWalkSpeed } from '../src/sim/walking.ts'
import { PASSENGER_WALK_PROFILES, passengerFrames } from '../src/render/passengerModel.ts'
import { World } from '../src/sim/world.ts'
import { AgentState } from '../src/sim/types.ts'

test('spawned passengers keep randomly distributed slow, medium and fast profiles', () => {
  const a=new AgentPool(new Rng(4242)),b=new AgentPool(new Rng(4242))
  const trip={origin:'a',stops:[],dest:'b'},counts=[0,0,0]
  for(let i=0;i<600;i++){
    const one=a.spawn(trip,0,0,0,0),two=b.spawn(trip,0,0,0,0)
    const profile=passengerWalkProfile(one.id)
    counts[profile]++
    assert.equal(one.speed,two.speed,'same identities retain the same profile across deterministic runs')
    assert.ok(Math.abs(one.speed/passengerProportions(one.id)[1]-WALK_PROFILES[profile].speed)<1e-10,'sim movement uses the assigned profile and physique')
  }
  for(const count of counts) assert.ok(count>150 && count<250,'each speed group occurs without alternating buffer slots')
  const survivor=a.live[1],speed=survivor.speed
  a.live[0].dead=true;a.compact()
  assert.equal(a.live[0].speed,speed,'compaction does not change the surviving walk speed')
  const recycled=a.spawn(trip,0,0,0,1)
  assert.equal(recycled.speed,passengerWalkSpeed(recycled.id),'a recycled object takes its new identity profile')
})

test('all speed profiles advance by step length at a shared natural cadence', () => {
  assert.deepEqual(WALK_PROFILES.map(p=>p.speed),[0.9,1.15,1.4])
  for(let i=0;i<3;i++){
    const profile=PASSENGER_WALK_PROFILES[i]
    assert.equal(profile.cycleSeconds,1.12,'a full left/right cycle takes 1.12 sim seconds')
    assert.ok(Math.abs(profile.stride-WALK_PROFILES[i].speed*1.12)<1e-10)
    const half=passengerFrames(profile.stride/2,0,1,undefined,i)
    assert.equal(half[0],profile.firstFrame+12)
    const seam=passengerFrames(profile.stride*0.999,0,1,undefined,i)
    assert.equal(seam[1],profile.firstFrame,'each profile wraps into its own first pose')
    assert.deepEqual(passengerFrames(profile.stride,0,1,undefined,i),passengerFrames(0,0,1,undefined,i))
  }
  for(let id=1;id<=100;id++){
    const walk=PASSENGER_WALK_PROFILES[passengerWalkProfile(id)]
    const scale=passengerProportions(id)[1]
    assert.ok(Math.abs(walk.stride*scale/passengerWalkSpeed(id)-1.12)<1e-10,'adult and child speeds match their physical stride without faster playback')
  }
})

test('walking carries leftover tick budget across plain corridor waypoints without alternating short stalls', () => {
  const cells = []
  for (let x = 0; x <= 12; x++) for (let y = 0; y <= 2; y++) {
    cells.push({ x, y, z: 0, fill: 'solid', zone: 'unpaid' })
  }
  const world = new World({ name: 'SmoothCorridor', seed: 7, cells, modules: [], lines: [] }, 7)
  const path = Int32Array.from({ length: 12 }, (_, x) => world.graph.nodeIndex.get(`${x},1,0`))
  const a = world.pool.spawn({ origin: '', stops: [], dest: '' }, 0.5, 1.5, 1, 0)
  a.speed = 0.85
  a.state = AgentState.Walking
  a.path = path
  a.pathIdx = 1
  a.fromNode = path[0]
  a.destNode = path[path.length - 1]
  a.legs = [{ kind: 'exit', node: a.destNode }]

  const steps = []
  for (let t = 0; t < 8; t++) {
    const prevX = a.x
    world.stepWalk(a)
    steps.push(a.x - prevX)
  }
  for (const dx of steps) {
    assert.ok(Math.abs(dx - 0.85) < 1e-6, `expected steady 0.85 m/tick without stop-and-go, got ${dx}`)
  }
})
