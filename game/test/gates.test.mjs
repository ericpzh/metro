// Turnstile policy — exit only, enter only, and the two-way lane. A one-way gate
// is a barrier to the wrong direction (the walk graph itself refuses the edge),
// and a two-way gate is a single lane that serves one direction at a time:
// first come sets the lane, and only when that side is empty can it flip.
import test from 'node:test'
import assert from 'node:assert/strict'
import { unpackActivity } from '../src/sim/activities.ts'
import { World } from '../src/sim/world.ts'
import { buildGraph, metalDetectorDirection } from '../src/sim/station.ts'
import { GATE_MODES, gateAllows, gateDirection, gateModeOf, nextGateIndex, nextGateMode } from '../src/sim/gates.ts'
import {
  GATE_CORRIDOR_REACH,
  GATE_EXIT_RUNWAY,
  GATE_THROAT_HALF,
  inGateCorridor,
  inGateExitRunway,
  inGateThroat,
  insideGateCabinet,
} from '../src/sim/gateQueue.ts'
import { isSimInertDecorModule } from '../src/sim/decorInert.ts'
import { AgentState } from '../src/sim/types.ts'

/** A 2 m corridor x=0..12, unpaid up to x=4 and paid from x=5, a gate at x=5
 *  and a line at the far end. */
function flatStation(dir) {
  const cells = []
  for (let x = 0; x <= 12; x++) {
    for (let y = 0; y <= 1; y++) cells.push({ x, y, z: 0, fill: 'solid', zone: x <= 4 ? 'unpaid' : 'paid' })
  }
  const modules = [
    { id: 'exit', type: 'exit', x: 0, y: 0, z: 0, cfg: { name: 'A口', inRate: 6000, open: true, headHouse: false } },
    { id: 'edge', type: 'platform-edge', x: 10, y: 0, z: 0, w: 3, cfg: { name: '1站台', line: '2', dir: 'up', side: 'left' } },
    { id: 'g1', type: 'gate', x: 5, y: 0, z: 0, rot: 3, cfg: { dir } },
  ]
  const lines = [
    {
      id: '2', name: '2号线', colour: '#2f7ef2', stock: 'B', cars: 6, power: 'third-rail',
      headwayProfile: { peak: 60, offpeak: 120, late: 240 }, alightPerTrain: 540,
      terminus: 'through', direction: 'up', travelSign: 1, stations: ['edge'],
    },
  ]
  return { name: 't', seed: 3, cells, modules, lines }
}

function hasEdge(g, fromKey, toKey) {
  const a = g.nodeIndex.get(fromKey)
  const b = g.nodeIndex.get(toKey)
  if (a === undefined || b === undefined) return false
  for (let e = g.adjStart[a]; e < g.adjStart[a + 1]; e++) if (g.adjTo[e] === b) return true
  return false
}

test('a metal detector permits one-way travel along its rotated direction and preserves the fare boundary', () => {
  const z = -5
  const cells = [-1, 0, 1].flatMap(x => [-1, 0, 1].map(y => ({ x, y, z, fill: 'solid', zone: 'unpaid' })))
  const detector = { id: 'screening', type: 'metal-detector', x: 0, y: 0, z, rot: 0, cfg: {} }
  const data = { name: 'Screening', seed: 1, cells, modules: [detector], lines: [] }
  assert.equal(isSimInertDecorModule(detector), false)
  for (let rot = 0; rot < 4; rot++) {
    detector.rot = rot
    const [fx, fy] = metalDetectorDirection(rot)
    const graph = buildGraph(data, true)
    const centre = `0,0,${z}`
    for (const { x, y } of cells.filter(cell => cell.x || cell.y)) {
      const key = `${x},${y},${z}`
      assert.equal(hasEdge(graph, key, centre), x === -fx && y === -fy, `rot=${rot} entry from ${x},${y}`)
      assert.equal(hasEdge(graph, centre, key), x === fx && y === fy, `rot=${rot} exit toward ${x},${y}`)
    }
  }
  detector.rot = 0
  cells.find(cell => cell.x === 0 && cell.y === 1).zone = 'paid'
  assert.equal(hasEdge(buildGraph(data, true), `0,0,${z}`, `0,1,${z}`), false)
  assert.equal(hasEdge(buildGraph(data, false), `0,0,${z}`, `0,1,${z}`), true)
})

test('a passenger slows for the detector, crosses its centre in the forward direction, and continues walking', () => {
  const z = -5
  const cells = [-1, 0, 1].map(y => ({ x: 0, y, z, fill: 'solid', zone: 'unpaid' }))
  for (const [rot, direction] of [[0, 1], [2, -1]]) {
    const modules = [{ id: 'screening', type: 'metal-detector', x: 0, y: 0, z, rot, cfg: {} }]
    const world = new World({ name: 'Screening', seed: 1, cells, modules, lines: [] }, 1)
    const nodes = (direction > 0 ? cells : [...cells].reverse()).map(({ x, y }) => world.graph.nodeIndex.get(`${x},${y},${z}`))
    const passenger = world.pool.spawn({ origin: '', stops: [], dest: '' }, .5, .5 - direction, z + 1, 0)
    passenger.speed = 1
    passenger.state = AgentState.Walking
    passenger.path = Int32Array.from(nodes)
    passenger.pathIdx = 1
    passenger.fromNode = nodes[0]
    passenger.destNode = nodes[2]
    passenger.legs = [{ kind: 'exit', node: nodes[2] }]
    const positions = []
    for (let frame = 0; frame < 4; frame++) {
      world.stepWalk(passenger)
      positions.push(passenger.y)
      assert.equal(passenger.x, .5)
    }
    for (const [index, progress] of [.55, 1, 1.55, 2].entries()) {
      assert.ok(Math.abs(positions[index] - (.5 - direction + direction * progress)) < 1e-6)
    }
  }
})

test('inbound wayfinding routes to the detector entry side first and refuses backwards passage', () => {
  const z = -5
  const cells = []
  for (let x = 0; x < 5; x++) for (let y = 0; y < 7; y++) {
    cells.push({ x, y, z, fill: 'solid', zone: 'unpaid' })
  }
  // Open hall with a north-facing detector (rot=0: entry=(2,1), exit=(2,3)).
  // Inbound passenger spawns on the EXIT side (2.5, 4.5): must route around to (2,1) and cross +y.
  const openModules = [
    { id: 'detector', type: 'metal-detector', x: 2, y: 2, z, rot: 0, cfg: {} },
    { id: 'goal', type: 'exit', x: 2, y: 6, z, rot: 0, cfg: { headHouse: false, inRate: 0, name: 'Goal' } },
  ]
  const openWorld = new World({ name: 'ExitSideSpawn', seed: 4, cells, modules: openModules, lines: [] }, 4)
  const inbound = openWorld.pool.spawn({ origin: 'exit:street', stops: [], dest: 'exit:goal' }, 2.5, 4.5, z + 1, 0)
  openWorld.startLeg(inbound)
  assert.equal(inbound.screening.entry, openWorld.graph.nodeIndex.get(`2,1,${z}`), 'entry must be local -y side')
  assert.equal(inbound.screening.exit, openWorld.graph.nodeIndex.get(`2,3,${z}`), 'exit must be local +y side')
  let reachedEntrySide = false
  let crossedForward = false
  let prevY = inbound.y
  for (let i = 0; i < 120 && !inbound.dead; i++) {
    openWorld.tickOnce()
    if (inbound.y < 2) reachedEntrySide = true
    if (inbound.x >= 2 && inbound.x < 3 && inbound.y >= 2 && inbound.y < 3) {
      assert.equal(reachedEntrySide, true, 'must walk around to entry side before entering arch')
      assert.ok(inbound.y >= prevY, 'must cross arch in its forward +y direction')
      crossedForward = true
    }
    prevY = inbound.y
  }
  assert.equal(crossedForward, true)
  assert.equal(inbound.screened, true)
  assert.equal(inbound.dead, true)
  assert.equal(openWorld.metrics.stuck, 0)

  // Sealed corridor with a detector facing backwards (rot=2: entry=(2,3), exit=(2,1)).
  // Inbound passenger from south (2.5, 0.5) cannot reach the entry side and must not walk backwards.
  const sealedModules = [
    ...[0, 1, 3, 4].map(x => ({ id: 'fence-' + x, type: 'fence', x, y: 2, z, rot: 0, cfg: {} })),
    { id: 'detector', type: 'metal-detector', x: 2, y: 2, z, rot: 2, cfg: {} },
    { id: 'goal', type: 'exit', x: 2, y: 6, z, rot: 0, cfg: { headHouse: false, inRate: 0, name: 'Goal' } },
  ]
  const sealedWorld = new World({ name: 'BackwardsSealed', seed: 5, cells, modules: sealedModules, lines: [] }, 5)
  const blocked = sealedWorld.pool.spawn({ origin: 'exit:street', stops: [], dest: 'exit:goal' }, 2.5, 0.5, z + 1, 0)
  sealedWorld.startLeg(blocked)
  assert.equal(blocked.dead, true, 'backwards-facing sealed detector must refuse reverse screening')
  assert.equal(sealedWorld.metrics.stuck, 1)

  // Two opposing detectors in an open hall: inbound from south to north prefers the forward-facing one.
  const opposingModules = [
    { id: 'det-fwd', type: 'metal-detector', x: 1, y: 2, z, rot: 0, cfg: {} },
    { id: 'det-rev', type: 'metal-detector', x: 3, y: 2, z, rot: 2, cfg: {} },
    { id: 'goal', type: 'exit', x: 2, y: 6, z, rot: 0, cfg: { headHouse: false, inRate: 0, name: 'Goal' } },
  ]
  const opposingWorld = new World({ name: 'OpposingDetectors', seed: 6, cells, modules: opposingModules, lines: [] }, 6)
  const chooser = opposingWorld.pool.spawn({ origin: 'exit:street', stops: [], dest: 'exit:goal' }, 2.5, 0.5, z + 1, 0)
  opposingWorld.startLeg(chooser)
  assert.equal(chooser.screening.node, opposingWorld.graph.nodeIndex.get(`1,2,${z}`), 'must pick detector facing toward goal')

  // Outbound passenger heading south with a north-facing detector and side bypass walks around, never backwards.
  const outboundModules = [
    ...[0, 1, 4].map(x => ({ id: 'fence-' + x, type: 'fence', x, y: 2, z, rot: 0, cfg: {} })),
    { id: 'detector', type: 'metal-detector', x: 2, y: 2, z, rot: 0, cfg: {} },
    { id: 'street', type: 'exit', x: 2, y: 0, z, rot: 0, cfg: { headHouse: false, inRate: 0, name: 'Street' } },
  ]
  const outboundWorld = new World({ name: 'OutboundBypass', seed: 7, cells, modules: outboundModules, lines: [] }, 7)
  const outbound = outboundWorld.pool.spawn({ origin: 'train:1', stops: [], dest: 'exit:street' }, 2.5, 5.5, z + 1, 0)
  outboundWorld.startLeg(outbound)
  for (let i = 0; i < 80 && !outbound.dead; i++) {
    outboundWorld.tickOnce()
    assert.equal(Math.floor(outbound.x) === 2 && Math.floor(outbound.y) === 2, false, 'outbound walker must not enter detector backwards')
  }
  assert.equal(outbound.dead, true)
  assert.equal(outboundWorld.metrics.stuck, 0)
})

test('inbound passengers queue across two detectors and screen once before a fare gate', () => {
  const z = -5, cells = [], modules = []
  for (let x = 0; x < 5; x++) for (let y = 0; y < 8; y++) {
    cells.push({ x, y, z, fill: 'solid', zone: y < 5 ? 'unpaid' : 'paid' })
  }
  for (const x of [0, 1, 3, 4]) modules.push({ id: 'fence-' + x, type: 'fence', x, y: 4, z, rot: 0, cfg: {} })
  for (const x of [1, 3]) modules.push({ id: 'detector-' + x, type: 'metal-detector', x, y: 2, z, rot: 0, cfg: {} })
  modules.push({ id: 'fare', type: 'gate', x: 2, y: 4, z, rot: 0, cfg: { dir: 'both' } })
  modules.push({ id: 'inside', type: 'exit', x: 2, y: 7, z, rot: 0, cfg: { headHouse: false, inRate: 0, name: 'Inside' } })
  const world = new World({ name: 'Screening', seed: 2, cells, modules, lines: [] }, 2, { zoneBarriers: true })
  const incoming = Array.from({ length: 8 }, () => {
    const a = world.pool.spawn({ origin: 'exit:street', stops: [], dest: 'exit:inside' }, 2.5, .5, z + 1, 0)
    world.startLeg(a)
    return a
  })
  const outbound = world.pool.spawn({ origin: 'train:line', stops: [], dest: 'exit:inside' }, 2.5, 6.5, z + 1, 0)
  world.startLeg(outbound)
  assert.equal(outbound.screening, undefined)
  assert.equal(new Set(incoming.map(a => a.screening.node)).size, 2, 'already committed walkers count toward load')
  let queued = false
  for (let i = 0; i < 150; i++) {
    world.tickOnce()
    for (const a of incoming) {
      if (a.screening?.phase === 'queue') queued = true
      if (a.y >= 4) assert.equal(a.screened, true, 'screening precedes arrival at the fare gate')
      if (a.screened) assert.equal(a.screening, undefined, 'the first crossing ends the screening leg')
    }
  }
  assert.equal(queued, true)
  assert.ok(incoming.every(a => a.screened && a.dead))
  assert.equal(world.metrics.stuck, 0)
})

/**
 * This suite is about the fare line, so it runs the fixture with §4.5's barrier
 * **enforced** — it is off by default while the demo's paint is unfinished
 * (`ZONE_LINES_BLOCK`), and `zones.test.mjs` covers that default.
 */
function run(data, ticks, opts = { zoneBarriers: true }) {
  const w = new World(data, 3, opts)
  for (let i = 0; i < ticks; i++) w.tickOnce()
  return w
}

test('gateAllows is a direction filter for one-way gates', () => {
  assert.equal(gateAllows('in', 1), true)
  assert.equal(gateAllows('in', -1), false)
  assert.equal(gateAllows('out', -1), true)
  assert.equal(gateAllows('out', 1), false)
  assert.equal(gateAllows('both', 1), true)
  assert.equal(gateAllows('both', -1), true)
  // A step that does not cross the fare line is nobody's business.
  for (const m of ['in', 'out', 'both']) assert.equal(gateAllows(m, 0), true, m)
})

test('a two-way lane serves one direction at a time, first come first served', () => {
  // Idle lane: the first arrival (an exiting agent) claims it.
  assert.equal(nextGateIndex([-1, 1], 'both', 0), 0)
  // Committed to exit: the entering agent behind it must wait, but a later exit
  // still gets through.
  assert.equal(nextGateIndex([1], 'both', -1), -1)
  assert.equal(nextGateIndex([1, -1], 'both', -1), 1)
  // Lane released: the entering agent can claim it.
  assert.equal(nextGateIndex([1], 'both', 0), 0)
  // One-way gates ignore the lane and always apply their own direction.
  assert.equal(nextGateIndex([1, -1], 'out', 0), 1)
  assert.equal(nextGateIndex([1], 'out', 0), -1)
  assert.equal(nextGateIndex([-1, 1], 'in', 0), 1)
})

test('the graph offers only the crossing a one-way gate allows', () => {
  // Cell 4 is unpaid, cell 5 is the gate (paid, since x>4). Leaving the paid
  // zone is the edge 5 -> 4; entering it is the reverse, 4 -> 5.
  const out = buildGraph(flatStation('out'), true)
  assert.equal(hasEdge(out, '4,0,0', '5,0,0'), false, 'an exit gate let someone in')
  assert.equal(hasEdge(out, '5,0,0', '4,0,0'), true, 'an exit gate blocked an exit')

  const inn = buildGraph(flatStation('in'), true)
  assert.equal(hasEdge(inn, '4,0,0', '5,0,0'), true, 'an entry gate blocked an entry')
  assert.equal(hasEdge(inn, '5,0,0', '4,0,0'), false, 'an entry gate let someone out')

  const both = buildGraph(flatStation('both'), true)
  assert.equal(hasEdge(both, '4,0,0', '5,0,0'), true)
  assert.equal(hasEdge(both, '5,0,0', '4,0,0'), true)
})

function noStreetSpawn(data) {
  for (const m of data.modules) if (m.type === 'exit') m.cfg.inRate = 0
  return data
}

/** No alighting: the line still runs and its doors still exist, but nobody
 *  steps off — so the only crowd is the street's. */
function noAlighting(data) {
  for (const l of data.lines) l.alightPerTrain = 0
  return data
}

test('an exit-only gate strands entry demand but lets the alighting out', () => {
  const stranded = run(flatStation('out'), 240)
  assert.equal(stranded.totals.boarded, 0, 'somebody boarded through an exit-only gate')
  assert.ok(stranded.metrics.stuck > 0, 'expected entrants to be stranded at the fare line')

  // With the street closed, everyone who leaves came off a train.
  const alightOnly = run(noStreetSpawn(flatStation('out')), 240)
  assert.ok(alightOnly.totals.exited > 0, 'nobody left through the gate at all')
})

test('an entry-only gate boards but traps the alighting', () => {
  const boardOnly = run(flatStation('in'), 240)
  assert.ok(boardOnly.totals.boarded > 0, 'nobody boarded through an entry-only gate')

  const alightOnly = run(noStreetSpawn(flatStation('in')), 240)
  assert.equal(alightOnly.totals.exited, 0, 'somebody left through an entry-only gate')
  assert.ok(alightOnly.metrics.stuck > 0, 'expected alighting passengers to be stranded')
})

test('a two-way gate passes both directions', () => {
  // Each direction is given the lane in turn. They cannot both hold it at once
  // and the fixture's train surge is far heavier than one lane's 0.42 pax/s, so
  // in a genuinely mixed crowd the committed direction keeps it and the other
  // waits — that is §7.1's first-come rule, and the assertion below would be
  // reading the lane race rather than the gate. So: the street without the
  // train, then the train without the street.
  const entering = run(noAlighting(flatStation('both')), 240)
  assert.ok(entering.totals.boarded > 0, 'nobody boarded through a two-way gate')

  const alightOnly = run(noStreetSpawn(flatStation('both')), 240)
  assert.ok(alightOnly.totals.exited > 0, 'nobody left through a two-way gate')
})

test('a two-way gate holds its lane until the committed side is clear', () => {
  // A quiet station: no exits open and no line, so the only bodies are the two
  // we inject straight into the gate queue.
  const data = flatStation('both')
  for (const m of data.modules) if (m.type === 'exit') m.cfg.inRate = 0
  data.lines = []
  const w = new World(data, 5, { zoneBarriers: true })
  const g = w.graph
  const gateNode = g.nodeIndex.get('5,0,0')
  const gateId = g.serverForNode.get(gateNode)
  const server = g.servers[gateId]
  const pool = w.pool.all()

  const aExit = w.pool.spawn({ origin: '', stops: [], dest: 'exit:exit' }, 5.5, 0.5, 1, 0)
  const aEntry = w.pool.spawn({ origin: '', stops: [], dest: 'line:2' }, 5.5, 0.5, 1, 0)
  for (const [a, dir] of [[aExit, -1], [aEntry, 1]]) {
    a.state = 2 // queuing
    a.server = gateId
    a.gateDir = dir
    server.queue.push(a.id)
  }
  server.cooldown = 0
  server.lane = 0

  w.tickOnce()
  assert.equal(server.lane, -1, 'the first arrival (exiting) did not claim the lane')
  assert.ok(!server.queue.includes(aExit.id), 'the exiting agent was not served')
  assert.ok(server.queue.includes(aEntry.id), 'the entering agent jumped the committed lane')

  // It takes a few ticks for the exiting pass to clear, then the lane flips and
  // the same entering agent goes through — no new arrival needed.
  for (let i = 0; i < 8 && server.queue.includes(aEntry.id); i++) w.tickOnce()
  assert.ok(!server.queue.includes(aEntry.id), 'the entering agent never got the flipped lane')
  assert.equal(pool.get(aEntry.id)?.gateDir, 1)
})

test('directional turnstiles enforce one-way physical travel even with zoneBarriers off across all rotations', () => {
  assert.deepEqual([...GATE_MODES], ['both', 'in', 'out'])
  assert.equal(nextGateMode('both'), 'in')
  assert.equal(nextGateMode('in'), 'out')
  assert.equal(nextGateMode('out'), 'both')
  assert.equal(gateModeOf(undefined), 'both')
  assert.equal(gateDirection(0, 'both'), null)

  const z = -5
  const cells = [-1, 0, 1].flatMap(x => [-1, 0, 1].map(y => ({ x, y, z, fill: 'solid', zone: 'none' })))
  for (let rot = 0; rot < 4; rot++) {
    for (const dir of ['in', 'out']) {
      const gate = { id: 'g', type: 'gate', x: 0, y: 0, z, rot, cfg: { dir, door: 'lane' } }
      const graph = buildGraph({ name: 'DirGate', seed: 1, cells, modules: [gate], lines: [] }, false)
      const [fx, fy] = gateDirection(rot, dir)
      const centre = `0,0,${z}`
      for (const { x, y } of cells.filter(c => c.x || c.y)) {
        const key = `${x},${y},${z}`
        assert.equal(hasEdge(graph, key, centre), x === -fx && y === -fy, `rot=${rot} dir=${dir} entry from ${x},${y}`)
        assert.equal(hasEdge(graph, centre, key), x === fx && y === fy, `rot=${rot} dir=${dir} exit to ${x},${y}`)
      }
    }
  }
})

test('wayfinding routes around a backwards one-way turnstile and uses a forward one on unzoned floor', () => {
  const z = -5
  const cells = []
  for (let x = 0; x < 5; x++) for (let y = 0; y < 7; y++) {
    cells.push({ x, y, z, fill: 'solid', zone: 'none' })
  }
  // Row at y = 3: fences at x = 0, 2, 4; reverse gate (out -> -y) at x = 1; forward gate (in -> +y) at x = 3.
  const modules = [
    ...[0, 2, 4].map(x => ({ id: 'f-' + x, type: 'fence', x, y: 3, z, rot: 0, cfg: {} })),
    { id: 'g-rev', type: 'gate', x: 1, y: 3, z, rot: 0, cfg: { dir: 'out', door: 'lane' } },
    { id: 'g-fwd', type: 'gate', x: 3, y: 3, z, rot: 0, cfg: { dir: 'in', door: 'lane' } },
    { id: 'goal-n', type: 'exit', x: 1, y: 6, z, rot: 0, cfg: { headHouse: false, inRate: 0, name: 'N' } },
    { id: 'goal-s', type: 'exit', x: 3, y: 0, z, rot: 0, cfg: { headHouse: false, inRate: 0, name: 'S' } },
  ]
  for (const routingMode of ['sparse', 'legacy']) {
    const world = new World({ name: 'OneWayRow', seed: 11, cells, modules, lines: [] }, 11, { zoneBarriers: false, routingMode })
    // Going north from (1, 0) must detour to g-fwd at x=3, never cross g-rev at x=1 backwards.
    const north = world.pool.spawn({ origin: 'exit:s', stops: [], dest: 'exit:goal-n' }, 1.5, 0.5, z + 1, 0)
    world.startLeg(north)
    // Going south from (3, 6) must detour to g-rev at x=1, never cross g-fwd at x=3 backwards.
    const south = world.pool.spawn({ origin: 'exit:n', stops: [], dest: 'exit:goal-s' }, 3.5, 6.5, z + 1, 0)
    world.startLeg(south)
    for (let t = 0; t < 160 && (!north.dead || !south.dead); t++) {
      world.tickOnce()
      if (!north.dead) assert.equal(Math.floor(north.x) === 1 && Math.floor(north.y) === 3, false, `${routingMode}: north walker entered out-only gate`)
      if (!south.dead) assert.equal(Math.floor(south.x) === 3 && Math.floor(south.y) === 3, false, `${routingMode}: south walker entered in-only gate`)
    }
    assert.equal(north.dead, true, `${routingMode}: north walker must finish via forward gate`)
    assert.equal(south.dead, true, `${routingMode}: south walker must finish via reverse gate`)
    assert.equal(world.metrics.stuck, 0, `${routingMode}: no passenger should be stuck`)
  }
})

test('turnstile queues space back calmly outside the throat and never clip steel cabinets', () => {
  const z = -5
  const cells = []
  for (let x = 0; x < 7; x++) for (let y = 0; y < 12; y++) {
    cells.push({ x, y, z, fill: 'solid', zone: y >= 6 ? 'paid' : 'unpaid' })
  }
  // Row of fences at y=6 with a single north-facing working gate at x=3, rot=0.
  const modules = [
    ...[0, 1, 2, 4, 5, 6].map(x => ({ id: 'f-' + x, type: 'fence', x, y: 6, z, rot: 0, cfg: {} })),
    { id: 'g', type: 'gate', x: 3, y: 6, z, rot: 0, cfg: { dir: 'in', door: 'lane' } },
    { id: 'goal', type: 'exit', x: 3, y: 11, z, rot: 0, cfg: { headHouse: false, inRate: 0, name: 'Paid' } },
  ]
  const w = new World({ name: 'GateQueueLine', seed: 13, cells, modules, lines: [] }, 13, { zoneBarriers: true })
  const g = w.graph
  const gateNode = g.nodeIndex.get(`3,6,${z}`)
  const gateId = g.serverForNode.get(gateNode)
  const gate = g.servers[gateId]
  const geo = w.gateField.byServer.get(gateId)
  // Pause service so a 6-person queue settles completely behind the turnstile.
  gate.rate = 0
  const waiters = []
  for (let i = 0; i < 6; i++) {
    const a = w.pool.spawn({ origin: '', stops: [], dest: 'exit:goal' }, 3.65, 4.8 - i * 0.4, z + 1, 0)
    a.gateDir = 1
    a.gateWaitNode = g.nodeIndex.get(`3,5,${z}`)
    w.joinServer(a, gateId)
    waiters.push(a)
  }
  for (let t = 0; t < 20; t++) w.tickOnce()
  // Every waiter stays outside the turnstile throat and cabinet, spread back cleanly in depth.
  const depths = waiters.map(a => geo.gy - a.y)
  for (const a of waiters) {
    assert.equal(inGateThroat(geo, a.x, a.y), false, 'queued passenger intruded into turnstile throat')
    assert.equal(insideGateCabinet(w.gateField, a.x, a.y, geo.floorZ), null, 'queued passenger clipped steel cabinet')
    assert.ok(geo.gy - a.y >= GATE_THROAT_HALF, `expected depth >= ${GATE_THROAT_HALF}, got ${geo.gy - a.y}`)
  }
  assert.ok(Math.max(...depths) - Math.min(...depths) >= 3.0, 'queue must spread back instead of piling on one point')
  // Once settled, consecutive ticks must show negligible bumping/oscillation.
  const before = waiters.map(a => [a.x, a.y])
  w.tickOnce()
  const maxStep = Math.max(...waiters.map((a, i) => Math.hypot(a.x - before[i][0], a.y - before[i][1])))
  assert.ok(maxStep < 0.05, `settled turnstile queue should not churn randomly (moved ${maxStep.toFixed(3)} m)`)
})

test('opposing waiters keep a two-way turnstile exit runway clear while traffic streams out', () => {
  const z = -5
  const cells = []
  for (let x = 0; x < 7; x++) for (let y = 0; y < 14; y++) {
    cells.push({ x, y, z, fill: 'solid', zone: y >= 7 ? 'paid' : 'unpaid' })
  }
  // Bank of 3 adjacent two-way gates at x=2,3,4, y=7, rot=0 (flanked by fences at x=0,1,5,6).
  // Middle gate x=3 has no non-gate flanking floor, so opposing waiters must hold back past the exit runway.
  const modules = [
    ...[0, 1, 5, 6].map(x => ({ id: 'f-' + x, type: 'fence', x, y: 7, z, rot: 0, cfg: {} })),
    ...[2, 3, 4].map(x => ({ id: 'g-' + x, type: 'gate', x, y: 7, z, rot: 0, cfg: { dir: 'both', door: 'lane' } })),
    { id: 'north', type: 'exit', x: 3, y: 13, z, rot: 0, cfg: { headHouse: false, inRate: 0, name: 'N' } },
    { id: 'south', type: 'exit', x: 3, y: 0, z, rot: 0, cfg: { headHouse: false, inRate: 0, name: 'S' } },
  ]
  const w = new World({ name: 'OpposingGateBank', seed: 17, cells, modules, lines: [] }, 17, { zoneBarriers: true })
  const g = w.graph
  const midNode = g.nodeIndex.get(`3,7,${z}`)
  const midId = g.serverForNode.get(midNode)
  const midGate = g.servers[midId]
  const midGeo = w.gateField.byServer.get(midId)
  const floorGates = w.gateField.byFloor.get(midGeo.floorZ).gates

  // Commit the middle gate to southbound exiting (-1) with a steady stream, while northbound entrants (+1) wait on the south side.
  midGate.lane = -1
  const exiting = []
  for (let i = 0; i < 6; i++) {
    const a = w.pool.spawn({ origin: '', stops: [], dest: 'exit:south' }, 3.65, 8.6 + i * 0.85, z + 1, 0)
    a.gateDir = -1
    a.gateWaitNode = g.nodeIndex.get(`3,8,${z}`)
    w.joinServer(a, midId)
    exiting.push(a)
  }
  const opposing = []
  for (let i = 0; i < 6; i++) {
    const a = w.pool.spawn({ origin: '', stops: [], dest: 'exit:north' }, 3.65, 6.2 - i * 0.5, z + 1, 0)
    a.gateDir = 1
    a.gateWaitNode = g.nodeIndex.get(`3,6,${z}`)
    w.joinServer(a, midId)
    opposing.push(a)
  }

  // Step while the southbound stream holds the lane: opposing waiters must stay clear of
  // both the middle gate's exit runway AND neighbouring gates' passage corridors.
  for (let t = 0; t < 10; t++) {
    w.tickOnce()
    for (const a of opposing) {
      if (a.server !== midId) continue
      assert.equal(a.gateSideBlocked, true, 'opposing waiters must see the exit side as blocked')
      assert.equal(inGateExitRunway(midGeo, -1, a.x, a.y), false, `opposing waiter blocked exit runway (depth=${(midGeo.gy - a.y).toFixed(2)} < ${GATE_EXIT_RUNWAY})`)
      for (const other of floorGates) {
        if (other.serverId === midId) continue
        assert.equal(inGateCorridor(other, a.x, a.y, GATE_CORRIDOR_REACH, 0.44), false, 'opposing fan-out blocked a neighbouring turnstile corridor')
      }
    }
  }
})

test('deep fan-out behind a busy turnstile bank never blocks neighbouring turnstile passageways', () => {
  const z = -5
  const cells = []
  // Wide concourse with a shallow 4 m south vestibule so queues must fan out laterally behind the lanes.
  for (let x = 0; x < 11; x++) for (let y = 0; y < 9; y++) {
    cells.push({ x, y, z, fill: 'solid', zone: y >= 5 ? 'paid' : 'unpaid' })
  }
  const modules = [
    ...[0, 1, 2, 8, 9, 10].map(x => ({ id: 'f-' + x, type: 'fence', x, y: 5, z, rot: 0, cfg: {} })),
    ...[3, 4, 5, 6, 7].map(x => ({ id: 'g-' + x, type: 'gate', x, y: 5, z, rot: 0, cfg: { dir: 'both', door: 'lane' } })),
    { id: 'goal', type: 'exit', x: 5, y: 8, z, rot: 0, cfg: { headHouse: false, inRate: 0, name: 'Goal' } },
  ]
  const w = new World({ name: 'GateBankFanOut', seed: 23, cells, modules, lines: [] }, 23, { zoneBarriers: true })
  const g = w.graph
  const busyId = g.serverForNode.get(g.nodeIndex.get(`5,5,${z}`))
  const busyGate = g.servers[busyId]
  const busyGeo = w.gateField.byServer.get(busyId)
  const floorGates = w.gateField.byFloor.get(busyGeo.floorZ).gates
  busyGate.rate = 0

  // Pile 14 passengers into the centre gate so the queue exceeds straight depth and must fan out.
  const crowd = []
  for (let i = 0; i < 14; i++) {
    const a = w.pool.spawn({ origin: '', stops: [], dest: 'exit:goal' }, 5.65, 3.5, z + 1, 0)
    a.gateDir = 1
    a.gateWaitNode = g.nodeIndex.get(`5,4,${z}`)
    w.joinServer(a, busyId)
    crowd.push(a)
  }
  for (let t = 0; t < 25; t++) w.tickOnce()

  // Verify the crowd fanned out laterally AND zero bodies intruded into any gate throat or neighbour corridor.
  const spreadX = Math.max(...crowd.map(a => a.x)) - Math.min(...crowd.map(a => a.x))
  assert.ok(spreadX > 1.5, `deep queue behind shallow concourse should fan out (spreadX=${spreadX.toFixed(2)})`)
  for (const a of crowd) {
    assert.equal(insideGateCabinet(w.gateField, a.x, a.y, busyGeo.floorZ), null, 'fanned-out waiter clipped cabinet')
    for (const gateGeo of floorGates) {
      assert.equal(inGateThroat(gateGeo, a.x, a.y), false, 'fanned-out waiter entered a turnstile throat')
      if (gateGeo.serverId !== busyId) {
        assert.equal(inGateCorridor(gateGeo, a.x, a.y, GATE_CORRIDOR_REACH, 0.44), false, 'fanned-out waiter blocked a neighbouring turnstile passageway')
      }
    }
  }
})

test('two-way turnstiles forbid sideways cabinet edges and served fanned-out waiters align before entering', () => {
  const z = 0
  const cells = []
  for (let x = 2; x <= 8; x++) {
    for (let y = 2; y <= 8; y++) {
      cells.push({ x, y, z, fill: 'solid', zone: y >= 5 ? 'paid' : 'unpaid' })
    }
  }
  const modules = [
    { id: 'g1', type: 'gate', x: 4, y: 5, z, rot: 0, cfg: { dir: 'both', door: 'lane' } },
    { id: 'g2', type: 'gate', x: 5, y: 5, z, rot: 0, cfg: { dir: 'both', door: 'lane' } },
    { id: 'g3', type: 'gate', x: 6, y: 5, z, rot: 0, cfg: { dir: 'both', door: 'fence' } },
  ]
  const w = new World({ name: 'TwoWayGateCabinets', seed: 1, cells, modules, lines: [] }, 1, { zoneBarriers: true })
  const g = w.graph
  const n1 = g.nodeIndex.get(`4,5,${z}`), n2 = g.nodeIndex.get(`5,5,${z}`)
  const south1 = g.nodeIndex.get(`4,4,${z}`), north1 = g.nodeIndex.get(`4,6,${z}`)
  assert.equal(hasEdge(g, `4,5,${z}`, `5,5,${z}`), false, 'two-way gate must never connect sideways through its cabinet')
  assert.equal(hasEdge(g, `5,5,${z}`, `4,5,${z}`), false, 'two-way gate must never connect sideways through its cabinet')
  assert.equal(hasEdge(g, `4,4,${z}`, `4,5,${z}`), true)
  assert.equal(hasEdge(g, `4,5,${z}`, `4,6,${z}`), true)

  // Spawn a waiter fanned out laterally past g2 (at x=6.4, y=4.3) already served by g1,
  // and verify it aligns with g1's mouth and walks cleanly through to (4, 6) without wedging in g2's cabinet.
  const g1Id = g.serverForNode.get(n1)
  const a = w.pool.spawn({ origin: '', stops: [], dest: 'exit:goal' }, 6.4, 4.3, z + 1, 0)
  a.state = 1
  a.servedFor = g1Id
  a.gateDir = 1
  a.gateWaitNode = south1
  a.path = Int32Array.of(south1, n1, north1)
  a.pathIdx = 1
  a.destNode = north1
  a.legs = [{ kind: 'exit', node: north1 }]
  for (let t = 0; t < 20 && !a.dead; t++) w.tickOnce()
  assert.ok(a.dead, `served fanned-out waiter got wedged at (${a.x.toFixed(2)},${a.y.toFixed(2)})`)
})

test('gate queue and admission agree on payment and physical heading even with a turning exit', () => {
  const cells = []
  for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) cells.push({ x, y, z: -5, fill: 'solid', zone: 'unpaid' })
  for (const rot of [0, 1, 2, 3]) for (const sign of [-1, 1]) {
    const gate = { id: 'pay', type: 'gate', x: 0, y: 0, z: -5, rot, cfg: { dir: 'both' } }
    const world = new World({ seed: 3, name: 'Turn', cells, modules: [gate], lines: [] }, 3)
    const server = world.graph.servers.find(s => s.kind === 'gate')
    const angle = rot * Math.PI / 2 + sign * Math.PI / 2
    const dx = Math.round(Math.cos(angle)), dy = Math.round(Math.sin(angle))
    const a = world.pool.spawn({ origin: '', stops: [], dest: '' }, .5 - 1.15 * dx, .5 - 1.15 * dy, -4, 0)
    a.gateWaitNode = world.graph.nodeIndex.get([ -dx, -dy, -5 ].join(','))
    a.gateDir = sign
    a.path = Int32Array.of(server.node, world.graph.nodeIndex.get([dy, -dx, -5].join(',')))
    a.pathIdx = 0
    world.joinServer(a, server.id)
    const queued = unpackActivity(world.activityTransfer(a))
    assert.ok([5, 6].includes(queued[0]))
    world.serve(a, server)
    const paying = unpackActivity(world.activityTransfer(a))
    assert.equal(paying[0], queued[0])
    assert.equal(paying[2], queued[2])
    assert.ok(Math.cos(paying[2] - angle) > .999)
  }
})
