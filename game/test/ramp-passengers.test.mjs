import test from 'node:test'
import assert from 'node:assert/strict'
import { World } from '../src/sim/world.ts'
import { createModule, addEquipment, toState } from '../src/build/model.ts'
import { STAIR_WIDTH_NARROW, STAIR_WIDTH_DOUBLE } from '../src/sim/stairs.ts'
import { isSimInertDecorModule } from '../src/sim/decorInert.ts'
import { rampMoveClear } from '../src/sim/rampCollision.ts'
import { AgentState, AgentRenderState } from '../src/sim/types.ts'
import { EXIT_BASE_HEIGHT, exitLandingHeight } from '../src/sim/exitLanding.ts'
import { escalatorInclineRun } from '../src/sim/escalators.ts'
import { unpackActivity, activityChoice } from '../src/sim/activities.ts'
import { passengerIsChild } from '../src/sim/walking.ts'

function setup(type, width, rot = 0, dir = 'up') {
  const m = createModule(type, 0, 0, -5, 'ramp', rot, width, dir)
  const cells = []
  for (const z of [-5, 0]) for (let x = -10; x <= 10; x++) for (let y = -10; y <= 10; y++) cells.push({ x, y, z, fill: 'solid' })
  const w = new World(addEquipment(toState({ name: 'ramp spacing', seed: 1, cells, modules: [], lines: [] }), m), 1)
  return { w, s: w.graph.servers.find(s => s.kind === (type === 'escalator' ? 'escalator' : 'stair')) }
}

function queue(w, s, count) {
  return Array.from({ length: count }, () => {
    const g = w.graph
    const a = w.pool.spawn({ origin: '', stops: [], dest: '' }, g.nodeX[s.node] + 0.1, g.nodeY[s.node] + 0.1, g.nodeZ[s.node], 0)
    w.joinServer(a, s.id)
    return a
  })
}

test('all escalator riders get the lane/direction rail pose, including children and delayed boarders', () => {
  for (const width of [1, 2, 3]) for (let rot = 0; rot < 4; rot++) for (const dir of ['up', 'down']) {
    const { w, s } = setup('escalator', width, rot, dir)
    const riders = queue(w, s, 24), rng = w.rng.state
    assert.ok(riders.some(a => passengerIsChild(a.id)) && riders.some(a => !passengerIsChild(a.id)))
    for (const a of riders) w.serve(a, s)
    assert.equal(w.rng.state, rng, 'rail assignment never consumes journey randomness')
    const output = new Float32Array(riders.length * 6)
    w.writeTransfer(output)
    const g = w.graph
    const dx = g.nodeX[s.exitNode] - g.nodeX[s.node]
    const dy = g.nodeY[s.exitNode] - g.nodeY[s.node]
    const len = Math.hypot(dx, dy)
    const cx = g.nodeX[s.node] + s.ramp.dx, cy = g.nodeY[s.node] + s.ramp.dy
    for (const [i, a] of riders.entries()) {
      const column = width === 1 ? 0 : (i % width - (width - 1) / 2) * .7
      // Positive `across` is to the passenger's right (`(dx, dy) × +z = (dy, -dx)`).
      const across = ((a.x - cx) * dy - (a.y - cy) * dx) / len
      assert.ok(Math.abs(across - column) < 1e-6, `column ${column} should offset to passenger right by ${column}, got ${across}`)
      const expected = width === 1 ? (activityChoice(a.id, 0x62a3) < .5 ? 14 : 7)
        : across > 1e-6 ? 7 : across < -1e-6 ? 14 : 0
      assert.equal(output[i * 6 + 3], AgentState.Riding)
      assert.equal(unpackActivity(output[i * 6 + 4])[0], expected)
      assert.equal(a.activityVariant, (width > 1 ? 1 : 0) + (dir === 'down' ? 2 : 0))
    }
    if(width===1)assert.equal(new Set(riders.map(a=>a.activity)).size,2,'narrow runs use both reachable rails')
    // Service may board within a tick. Its visual release must follow the actual
    // ride countdown rather than expire at the nominal activity wall-clock time.
    w.tick = Math.ceil(riders[0].activityTotal) + 2
    for (const a of riders) a.rideT = .5
    w.writeTransfer(output)
    for (let i = 0; i < riders.length; i++) {
      const act = unpackActivity(output[i * 6 + 4])[0]
      if (width === 3 && i % 3 === 1) assert.equal(act, 0, 'middle lane of a 3 m escalator cannot reach either rail')
      else assert.ok([7, 14].includes(act))
    }
    w.stepRide(riders[0])
    assert.equal(riders[0].activity, 0, 'the rail reach releases on arrival')
  }
})

test('stair traversal is walking in the render stream while the simulation still controls ramp occupancy', () => {
  for (const type of ['stair-straight', 'stair-right180']) {
    const { w, s } = setup(type, STAIR_WIDTH_DOUBLE)
    const reverse = w.graph.servers.find(other => other.node === s.exitNode && other.exitNode === s.node)
    for (const server of [s, reverse]) {
      const [a] = queue(w, server, 1)
      a.activity = 2; a.activityStart = w.tick; a.activityTotal = 30
      w.serve(a, server)
      assert.equal(a.state, AgentState.Riding)
      assert.equal(a.activity, 0, 'a previous service gesture cannot override the stair walk')
      w.stepRide(a); w.stepRide(a)
      const output = new Float32Array(w.pool.count * 6)
      const before = w.snapshot()
      w.writeTransfer(output)
      assert.equal(output[(w.pool.count - 1) * 6 + 3], AgentRenderState.StairWalking)
      assert.deepEqual(w.snapshot(), before, 'presentation does not change occupancy or journeys')
      a.rideT = .1; w.stepRide(a)
      assert.equal(a.rideWalking, false, 'the next transported ride cannot inherit stair locomotion')
    }
  }
})

test('narrow escalators keep same-tick boarders single-file; wider ones provide spaced columns', () => {
  for (const width of [1, 2, 3]) for (let rot = 0; rot < 4; rot++) for (const dir of ['up', 'down']) {
    const { w, s } = setup('escalator', width, rot, dir)
    assert.equal(s.rate, width * 1.25)
    const riders = queue(w, s, 8)
    w.stepServers()
    const aboard = riders.filter(a => a.state === 6)
    assert.equal(aboard.length, width + 1)
    for (const a of aboard) w.stepRide(a)
    const g = w.graph
    const dx = g.nodeX[s.exitNode] - g.nodeX[s.node]
    const dy = g.nodeY[s.exitNode] - g.nodeY[s.node]
    const len = Math.hypot(dx, dy)
    const across = a => ((a.x - g.nodeX[s.node]) * dy - (a.y - g.nodeY[s.node]) * dx) / len
    if (width === 1) {
      for (const a of aboard) assert.ok(Math.abs(across(a)) < 1e-6, 'narrow rider left the centreline')
      assert.ok(Math.abs(Math.abs(aboard[0].rideT - aboard[1].rideT) - 0.8) < 1e-6, 'same-tick passengers stacked instead of occupying separate steps')
    } else {
      const lanes = aboard.slice(0, width).map(across)
      for (let i = 1; i < width; i++) {
        assert.ok(Math.abs(lanes[i] - lanes[i - 1] - 0.7) < 1e-6, `width ${width} riders do not fill their spaced columns`)
      }
    }
  }
})

test('narrow and wide stair flights pass opposing riders keeping right and spread across full width when one-way', () => {
  for (const width of [STAIR_WIDTH_NARROW, STAIR_WIDTH_DOUBLE]) {
    // 1. Bidirectional traffic: opposing riders pass without starvation and stay on their right half.
    const { w, s } = setup('stair-right180', width)
    const reverse = w.graph.servers.find(other => other.node === s.exitNode && other.exitNode === s.node)
    const [forward, forward2] = queue(w, s, 2)
    const [backward] = queue(w, reverse, 1)
    w.stepServers()
    assert.equal(forward.state, 6)
    assert.equal(backward.state, 6, 'opposing riders should pass on both narrow and wide flights without starving')
    const sep = Math.hypot(forward.rideFromX - backward.rideToX, forward.rideFromY - backward.rideToY)
    const minSep = width === STAIR_WIDTH_NARROW ? 0.30 : 0.32
    assert.ok(sep >= minSep - 1e-6, `expected >= ${minSep} m lateral keep-right separation on width ${width}, got ${sep.toFixed(3)}`)
    if (width === STAIR_WIDTH_DOUBLE) {
      assert.equal(forward2.state, 6, 'medium stair discharges staggered riders smoothly')
      const colGap = Math.hypot(forward2.rideFromX - forward.rideFromX, forward2.rideFromY - forward.rideFromY)
      assert.ok(colGap >= 0.24, `medium stair spreads same-direction keep-right riders laterally (gap=${colGap.toFixed(3)} m)`)
    }
  }

  // 2. One-way traffic on a medium straight stair: riders spread across both left and right halves instead of single-filing.
  const { w: w1, s: s1 } = setup('stair-straight', STAIR_WIDTH_DOUBLE)
  const g1 = w1.graph
  const dx = g1.nodeX[s1.exitNode] - g1.nodeX[s1.node], dy = g1.nodeY[s1.exitNode] - g1.nodeY[s1.node]
  const len = Math.hypot(dx, dy)
  const riders = queue(w1, s1, 4)
  for (let t = 0; t < 4; t++) w1.stepServers()
  const lateral = riders.map(a => ((a.rideFromX - (g1.nodeX[s1.node] + s1.ramp.dx)) * dy - (a.rideFromY - (g1.nodeY[s1.node] + s1.ramp.dy)) * dx) / len)
  assert.ok(lateral.some(v => v > 0.35), `one-way riders use right side (${lateral.map(v => v.toFixed(2))})`)
  assert.ok(lateral.some(v => v < -0.35), `one-way riders also spread to left side (${lateral.map(v => v.toFixed(2))})`)
  assert.ok(lateral.every(v => Math.abs(v) <= 0.60 + 1e-6), `all riders stay inside handrail clearance (${lateral.map(v => v.toFixed(2))})`)
})

test('crowd pressure cannot shove bodies through escalator or stair landing rails', () => {
  for (const [type, width] of [['escalator', 1], ['escalator', 2], ['escalator', 3], ['stair-straight', STAIR_WIDTH_NARROW], ['stair-right180', STAIR_WIDTH_DOUBLE]]) {
    for (let rot = 0; rot < 4; rot++) {
      const { w } = setup(type, width, rot)
      const wall = w.graph.rampWalls[0]
      const cx = (wall.ax + wall.bx) / 2, cy = (wall.ay + wall.by) / 2
      const x = cx - wall.inwardX * 0.45, y = cy - wall.inwardY * 0.45
      const z = wall.z0 + 1
      const a = w.pool.spawn({ origin: '', stops: [], dest: '' }, x, y, z, 0)
      assert.ok(w.onFloor(x, y, z), 'fixture must stand on actual floor beside the ramp')
      w.tryMove(a, x + wall.inwardX * 1.4, y + wall.inwardY * 1.4)
      assert.equal(a.x, x, 'shove crossed a rail between two floor cells')
      assert.equal(a.y, y)
      w.tryMove(a, x + wall.inwardX * 0.2, y + wall.inwardY * 0.2)
      assert.equal(a.x, x, 'body was pressed into the rail without crossing its centreline')
      assert.equal(a.y, y)
      for (let i = 0; i < 20; i++) w.pool.spawn({ origin: '', stops: [], dest: '' }, x - wall.inwardX * (0.05 + i * 0.01), y - wall.inwardY * (0.05 + i * 0.01), z, 0)
      for (let i = 0; i < 12; i++) {
        w.buildCollisionGrid(w.pool.live)
        w.resolveCollisions()
        for (const body of w.pool.live) {
          const toward = (body.x - wall.ax) * wall.inwardX + (body.y - wall.ay) * wall.inwardY
          const dx = wall.bx - wall.ax, dy = wall.by - wall.ay
          const t = Math.max(0, Math.min(1, ((body.x - wall.ax) * dx + (body.y - wall.ay) * dy) / (dx * dx + dy * dy)))
          const distance = Math.hypot(body.x - wall.ax - t * dx, body.y - wall.ay - t * dy)
          assert.ok(distance >= (toward >= 0 ? 0.25 : 0.4) - 1e-6, 'repeated crowd pressure penetrated the handrail clearance')
        }
      }
    }
  }
})

test('rail clearance permits sliding and landing entry, blocks end-cap tunnelling, and respects storeys', () => {
  const walls = [{ ax: 0, ay: 0, bx: 0, by: 4, z0: -5, z1: 0, inwardX: 1, inwardY: 0 }]
  assert.equal(rampMoveClear(walls, -0.4, 1, -0.4, 2, -5), true, 'crowd cannot slide along a rail')
  assert.equal(rampMoveClear(walls, 0.3, -1, 0.3, 1, -5), true, 'rail clearance seals the entrance')
  assert.equal(rampMoveClear(walls, -1, -0.1, 1, -0.1, -5), false, 'a long shove tunnels around the rail end')
  assert.equal(rampMoveClear(walls, -1, 1, 1, 1, -8), true, 'ramp blocks the storey below it')
  assert.equal(rampMoveClear(walls, -0.1, 1, -0.5, 1, -5), true, 'a body already touching the rail cannot retreat')
  assert.equal(rampMoveClear(walls, -0.1, 1, 0.5, 1, -5), false, 'a body already touching the rail crosses through it')
})

test('body clearance leaves turning stair landings usable by actual walkers', () => {
  for (const style of ['right90', 'left90', 'right180', 'left180']) for (const width of [STAIR_WIDTH_NARROW, STAIR_WIDTH_DOUBLE]) for (let rot = 0; rot < 4; rot++) {
    const { w } = setup(`stair-${style}`, width, rot)
    const m = w.data.modules[0], g = w.graph
    const from = g.nodeIndex.get(`${m.from.x},${m.from.y},${m.from.z}`)
    const to = g.nodeIndex.get(`${m.to.x},${m.to.y},${m.to.z}`)
    const a = w.pool.spawn({ origin: '', stops: [], dest: '' }, g.nodeX[from], g.nodeY[from], g.nodeZ[from], 0)
    a.needs = { stepFree: false, luggage: false }
    a.path = w.path.search(from, to, a.needs)
    assert.ok(a.path)
    a.destNode = to
    a.legs = [{ kind: 'exit', node: to }]
    a.state = 1
    for (let i = 0; i < 300 && !a.dead; i++) w.tickOnce()
    assert.ok(a.dead, `${style} width ${width} rotation ${rot}: rail clearance stranded a walker at ${a.x},${a.y},${a.z} (state ${a.state}, path ${a.path?.length})`)
    assert.equal(a.z, g.nodeZ[to])
  }
})

test('passengers displaced outside an escalator rail recover around its end without crossing it', () => {
  for (const width of [1, 2]) for (let rot = 0; rot < 4; rot++) for (const dir of ['up', 'down']) {
    for (const queued of [false, true]) {
      const { w, s } = setup('escalator', width, rot, dir), g = w.graph
      const wall = g.rampWalls[0]
      const half = (g.nodeX[s.node] - wall.ax) * wall.inwardX + (g.nodeY[s.node] - wall.ay) * wall.inwardY
      const dx = g.nodeX[s.exitNode] - g.nodeX[s.node], dy = g.nodeY[s.exitNode] - g.nodeY[s.node]
      const length = Math.hypot(dx, dy)
      const x = g.nodeX[s.node] - wall.inwardX * (half + 0.45) + dx / length * 0.3
      const y = g.nodeY[s.node] - wall.inwardY * (half + 0.45) + dy / length * 0.3
      const a = w.pool.spawn({ origin: '', stops: [], dest: '' }, x, y, g.nodeZ[s.node], 0)
      a.needs = { stepFree: false, luggage: false }
      a.path = Int32Array.of(s.node)
      a.destNode = s.node
      a.legs = [{ kind: 'exit', node: s.node }]
      a.state = 1
      assert.equal(rampMoveClear(g.rampWalls, x, y, g.nodeX[s.node], g.nodeY[s.node], Math.round(a.z) - 1), false)
      if (queued) w.joinServer(a, s.id)
      const originalPath = a.path
      for (let tick = 0; tick < 40 && !a.dead; tick++) {
        w.rerouteReplans = 0
        const beforeX = a.x, beforeY = a.y
        if (queued) w.stepQueue(a)
        else w.stepWalk(a)
        assert.ok(rampMoveClear(g.rampWalls, beforeX, beforeY, a.x, a.y, Math.round(a.z) - 1), 'recovery crossed through a rail')
      }
      if (queued) {
        assert.ok(Math.hypot(a.x - g.nodeX[s.node], a.y - g.nodeY[s.node]) <= 0.241, 'queue stayed stuck behind a rail')
        assert.deepEqual(s.queue, [a.id], 'recovery lost the passenger’s queue place')
        assert.equal(a.path, originalPath, 'queue recovery overwrote the journey')
      } else {
        assert.ok(a.dead, 'displaced walker never reached its destination')
      }
    }
  }
})

test('crowd pushes preserve a clear approach to the next ramp waypoint', () => {
  const { w, s } = setup('escalator', 1), g = w.graph
  const x = g.nodeX[s.node], y = g.nodeY[s.node] - 1.2, z = g.nodeZ[s.node]
  const a = w.pool.spawn({ origin: '', stops: [], dest: '' }, x, y, z, 0)
  w.joinServer(a, s.id)
  w.tryMove(a, x - 0.85, y + 0.45, true)
  assert.ok(rampMoveClear(g.rampWalls, a.x, a.y, g.nodeX[s.node], g.nodeY[s.node], Math.round(z) - 1), 'a shove trapped a queue member behind the newel')
})

test('all escalator widths (1 m, 2 m, 3 m) keep reachable entry landings and carry walkers across storeys', () => {
  for (const width of [1, 2, 3]) for (let rot = 0; rot < 4; rot++) for (const dir of ['up', 'down']) {
    const { w, s } = setup('escalator', width, rot, dir), g = w.graph
    // Find an adjacent floor node outside the escalator entry node and verify a walker reaches and rides it.
    let inWalk = 0
    let approach = -1
    for (let u = 0; u < g.nodeCount; u++) {
      for (let e = g.adjStart[u]; e < g.adjStart[u + 1]; e++) {
        if (g.adjTo[e] === s.node && g.adjKind[e] === 0) {
          inWalk++
          if (approach < 0) approach = u
        }
      }
    }
    assert.ok(inWalk > 0, `escalator width=${width} rot=${rot} dir=${dir} entry node has 0 incoming walk edges`)
    const path = w.path.search(approach, s.exitNode, { stepFree: false, luggage: false })
    assert.ok(path && path.includes(s.node) && path.includes(s.exitNode),
      `escalator width=${width} rot=${rot} dir=${dir} is unreachable from adjacent floor`)
    const a = w.pool.spawn({ origin: '', stops: [], dest: '' }, g.nodeX[approach], g.nodeY[approach], g.nodeZ[approach], 0)
    a.needs = { stepFree: false, luggage: false }
    a.path = path
    a.destNode = s.exitNode
    a.legs = [{ kind: 'exit', node: s.exitNode }]
    a.state = 1
    for (let i = 0; i < 120 && !a.dead; i++) w.tickOnce()
    assert.ok(a.dead, `escalator width=${width} rot=${rot} dir=${dir} stranded walker at (${a.x.toFixed(2)},${a.y.toFixed(2)},${a.z})`)
    assert.equal(a.z, g.nodeZ[s.exitNode])
  }
})

test('floor-standing glass curtain walls block walking and shoves while preserving parallel floor and co-located doors', () => {
  const cells = []
  for (let x = 0; x <= 6; x++) for (let y = 0; y <= 6; y++) cells.push({ x, y, z: 0, fill: 'solid', zone: 'paid' })
  // rot=2 at (4, 3, 0) w=2 spans cells (4,3) and (3,3) along their north edge (y = 3.93), separating y=3 from y=4.
  const curtain = { id: 'cw-1', type: 'glass', x: 4, y: 3, z: 0, rot: 2, w: 2, cfg: { variant: '2x4' } }
  const wallGlass = { id: 'wg-1', type: 'glass', x: 0, y: 0, z: 0, rot: 0, w: 1, cfg: { variant: '1x1' } }
  assert.equal(isSimInertDecorModule(curtain), false, 'floor-standing glass curtain wall affects the walk graph')
  assert.equal(isSimInertDecorModule(wallGlass), true, 'wall-mounted 1x1 glass cladding stays sim-inert')

  const data = { cells, modules: [curtain], lines: [], seed: 1, levelBase: 0, storeyHeight: 5 }
  const w = new World(data, { seed: 1, simTime: 6.5 * 3600 })
  const g = w.graph
  const south = g.nodeIndex.get('4,3,0')
  const north = g.nodeIndex.get('4,4,0')
  const beside = g.nodeIndex.get('3,3,0')
  assert.ok(south !== undefined && north !== undefined && beside !== undefined, 'both sides of edge-aligned glass remain walkable')
  let crossesDirectly = false
  let walksAlongside = false
  for (let e = g.adjStart[south]; e < g.adjStart[south + 1]; e++) {
    if (g.adjTo[e] === north) crossesDirectly = true
    if (g.adjTo[e] === beside) walksAlongside = true
  }
  assert.equal(crossesDirectly, false, 'walk graph must not cross a floor-standing glass panel')
  assert.equal(walksAlongside, true, 'walk graph must remain walkable parallel to an edge-aligned glass panel')

  // Continuous shove cannot push a body through the glass pane.
  const a = w.pool.spawn({ origin: '', stops: [], dest: '' }, 4.5, 3.5, 1, 0)
  w.tryMove(a, 4.5, 4.5)
  assert.ok(a.y < 3.93, `crowd shove crossed the glass panel to y=${a.y}`)

  // Co-located door carves an opening through that curtain cell (for staff door threshold handling).
  const withDoor = new World({
    ...data,
    modules: [curtain, { id: 'door-1', type: 'door', x: 4, y: 3, z: 0, rot: 2, w: 1, cfg: { variant: 'steel-1' } }],
  }, { seed: 1, simTime: 6.5 * 3600 })
  assert.equal(withDoor.graph.glassWalls.length, 1, 'co-located door removes glass wall on its cell while keeping the adjacent glass cell')
  assert.ok(withDoor.graph.staffDoorLinks.get(withDoor.graph.nodeIndex.get('4,3,0'))?.some(l => l.to === withDoor.graph.nodeIndex.get('4,4,0')),
    'staff doorway link remains open inside a glass curtain wall')
})

test('sloped ramp balustrades clip to the floor band they pierce and leave solid floor behind the ramp open', () => {
  const { w } = setup('stair-straight', STAIR_WIDTH_DOUBLE, 1)
  const g = w.graph
  const m = w.data.modules[0]
  // On the upper floor directly above the lower landing (`m.from.x, m.from.y, m.to.z`),
  // the ramp is 5 m below the slab; crossing laterally must stay open.
  const u = g.nodeIndex.get(`${m.from.x},${m.from.y},${m.to.z}`)
  const v = g.nodeIndex.get(`${m.from.x},${m.from.y + 1},${m.to.z}`)
  assert.ok(u !== undefined && v !== undefined, 'upper floor behind a straight stair must exist')
  let connected = false
  for (let e = g.adjStart[u]; e < g.adjStart[u + 1]; e++) if (g.adjTo[e] === v) connected = true
  assert.equal(connected, true, 'lower-storey balustrade projected an invisible wall across solid upper floor')
})

test('escalator riders follow the rendered incline and exit landing height across top and bottom halves', () => {
  for (const dir of ['down', 'up']) {
    for (const withExit of [false, true]) {
      const cells = []
      for (const z of [-5, 0]) {
        for (let x = -4; x <= 8; x++) {
          for (let y = -4; y <= 14; y++) {
            if ((z < 0 && y < 2) || (z === 0 && y > 8)) cells.push({ x, y, z, fill: 'solid' })
          }
        }
      }
      let state = toState({ name: 'escalator elevation', seed: 1, cells, modules: [], lines: [] })
      if (withExit) {
        const exit = createModule('exit', 0, 11, 0, 'exit-a', 0)
        exit.cfg.bays = 2
        state = addEquipment(state, exit)
      }
      const esc = createModule('escalator', 0, 0, -5, 'esc-a', 0, 2, dir)
      state = addEquipment(state, esc)

      const w = new World(state, 1)
      const s = w.graph.servers.find(srv => srv.kind === 'escalator')
      assert.ok(s?.ramp, 'escalator server has ramp profile')
      const exits = state.modules.filter(m => m.type === 'exit')
      const expectedFromLift = exitLandingHeight(exits, esc.from)
      const expectedToLift = exitLandingHeight(exits, esc.to)
      const incline = escalatorInclineRun(esc, expectedToLift - expectedFromLift)
      assert.equal(s.ramp.fromLift, expectedFromLift)
      assert.equal(s.ramp.toLift, expectedToLift)
      assert.ok(Math.abs(s.ramp.inset - incline.inset) < 1e-9)

      const [a] = queue(w, s, 1)
      w.serve(a, s)
      const fromZ = w.graph.nodeZ[s.node] + expectedFromLift
      const toZ = w.graph.nodeZ[s.exitNode] + expectedToLift
      const fx = a.rideFromX, fy = a.rideFromY, tx = a.rideToX, ty = a.rideToY
      const horiz = Math.hypot(tx - fx, ty - fy)
      const incHoriz = horiz - 2 * incline.inset

      const out = new Float32Array(6)
      for (let tick = 0; tick < 25 && a.state === AgentState.Riding; tick++) {
        w.stepRide(a)
        if (a.state !== AgentState.Riding) break
        const u = Math.hypot(a.x - fx, a.y - fy)
        const expectedZ = u <= incline.inset
          ? fromZ
          : u >= horiz - incline.inset
            ? toZ
            : fromZ + (toZ - fromZ) * ((u - incline.inset) / incHoriz)
        assert.ok(
          Math.abs(a.z - expectedZ) < 1e-5,
          `${dir} withExit=${withExit} tick=${tick} u=${u.toFixed(3)}: expected z=${expectedZ.toFixed(4)}, got ${a.z.toFixed(4)}`,
        )
        w.writeTransfer(out)
        assert.ok(Math.abs(out[2] - expectedZ) < 1e-5)
      }

      assert.equal(a.state, AgentState.Walking, 'rider finishes the escalator cleanly')
      assert.equal(a.z, w.graph.nodeZ[s.exitNode], 'sim z returns to graph floor on dismount')
      if (withExit && dir === 'up') {
        w.writeTransfer(out)
        assert.equal(out[2], Math.fround(w.graph.nodeZ[s.exitNode] + EXIT_BASE_HEIGHT), 'exit deck render lift avoids a vertical pop on dismount')
      }
    }
  }
})

test('passengers queuing at escalators and stairs always face into the ramp, never backwards', () => {
  for (const [type, width] of [['escalator', 1], ['escalator', 2], ['stair-straight', STAIR_WIDTH_DOUBLE]]) {
    for (let rot = 0; rot < 4; rot++) for (const dir of ['up', 'down']) {
      if (type !== 'escalator' && dir === 'down') continue
      const { w, s } = setup(type, width, rot, dir)
      const g = w.graph
      const rdx = g.nodeX[s.exitNode] - g.nodeX[s.node]
      const rdy = g.nodeY[s.exitNode] - g.nodeY[s.node]
      const rlen = Math.hypot(rdx, rdy)
      const ux = rdx / rlen, uy = rdy / rlen
      const rampYaw = Math.atan2(uy, ux)
      const out = new Float32Array(6)
      // Standing slightly behind, slightly past the entry node toward the comb plate, or laterally offset:
      for (const [along, side] of [[-0.4, 0], [0.25, 0], [0.1, 0.45], [0.1, -0.45]]) {
        const a = w.pool.spawn(
          { origin: '', stops: [], dest: '' },
          g.nodeX[s.node] + s.ramp.dx + ux * along + uy * side,
          g.nodeY[s.node] + s.ramp.dy + uy * along - ux * side,
          g.nodeZ[s.node],
          0,
        )
        w.joinServer(a, s.id)
        w.writeTransfer(out)
        const [kind, , yaw] = unpackActivity(out[4])
        assert.equal(kind, 12, `${type} rot=${rot} dir=${dir} should pack Wait queue activity`)
        assert.ok(
          Math.cos(yaw - rampYaw) > 0.98,
          `${type} rot=${rot} dir=${dir} offset=(${along},${side}) must face into ramp: cos=${Math.cos(yaw - rampYaw).toFixed(3)}`,
        )
        a.dead = true
        w.pool.compact()
        s.queue.length = 0
      }
    }
  }
})
