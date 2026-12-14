// Turnstile policy — exit only, enter only, and the two-way lane. A one-way gate
// is a barrier to the wrong direction (the walk graph itself refuses the edge),
// and a two-way gate is a single lane that serves one direction at a time:
// first come sets the lane, and only when that side is empty can it flip.
import test from 'node:test'
import assert from 'node:assert/strict'
import { World } from '../src/sim/world.ts'
import { buildGraph, metalDetectorDirection } from '../src/sim/station.ts'
import { GATE_MODES, gateAllows, gateDirection, gateModeOf, nextGateIndex, nextGateMode } from '../src/sim/gates.ts'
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
