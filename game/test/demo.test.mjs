// The shipped demo stations (动物园 Line 5, 坦尾 5/6, 天河公园 11/13/21) — a
// regression guard for the saves that replaced the old hand-built reference rig.
// 动物园 must build a connected graph (passengers enter at an exit, reach a
// platform, board, alight and leave) and it must actually move a crowd; the other
// two are pinned to their authored counts and to the graph rules their documents
// rely on.
import test from 'node:test'
import assert from 'node:assert/strict'
import { World } from '../src/sim/world.ts'
import { buildGraph } from '../src/sim/station.ts'
import { referenceStation, emptyStation, EXAMPLE_STATION_IDS, REFERENCE_BOOT } from '../src/data/reference-station.ts'
import { toData, toStateRepairing } from '../src/build/model.ts'
import { clearContactFinishes } from '../src/sim/contactFinishes.ts'
import { stationRampSlopeCuts } from '../src/sim/openings.ts'
import { trackCells } from '../src/sim/track.ts'

function reachable(g, starts) {
  const seen = new Uint8Array(g.nodeCount)
  const q = [...starts]
  for (const s of starts) seen[s] = 1
  while (q.length) {
    const n = q.pop()
    for (let e = g.adjStart[n]; e < g.adjStart[n + 1]; e++) {
      const m = g.adjTo[e]
      if (!seen[m]) { seen[m] = 1; q.push(m) }
    }
  }
  return seen
}

test('the authored demos load without dropping or moving cells and modules', () => {
  for (const [id, cells, modules, activeLevel, skyStyle] of [
    ['zoo', 15926, 4751, -15, 'cbd'],
    ['tanwei', 20240, 16171, 1, 'apartments'],
    ['tianhe', 146940, 77418, -5, 'trees'],
  ]) {
    const data = referenceStation(id)
    const loaded = toStateRepairing(data)
    assert.equal(data.cells.length, cells, id)
    assert.equal(data.modules.length, modules, id)
    assert.equal(data.activeLevel, activeLevel, `${id}: baked demo preserves authored activeLevel`)
    assert.equal(data.skyStyle, skyStyle, `${id}: baked demo preserves authored skyStyle`)
    assert.ok(Array.isArray(data.floors) && data.floors.length === 15, `${id}: baked demo ships its depth-floor mapping`)
    assert.equal(loaded.droppedCells + loaded.droppedModules, 0, id)
    const slopeCuts = stationRampSlopeCuts(data.modules)
    assert.deepEqual(loaded.state.cells, clearContactFinishes(data.cells, undefined, slopeCuts.size > 0 ? slopeCuts : undefined), `${id}: authored blocks stay in place`)
    assert.deepEqual(loaded.state.modules, data.modules, `${id}: authored equipment stays in place`)
    assert.ok(toData(loaded.state).lines.every(line => line.modelScale === 0.98))
  }
  // The default 5 m ladder ships explicitly on the two saves that did not
  // customise it, so the demo states its own depths instead of leaning on the
  // loader's legacy fallback.
  for (const id of ['zoo', 'tianhe']) {
    const floors = referenceStation(id).floors
    assert.equal(floors.find((f) => f.label === 'B8')?.z, -40, `${id}: default B8 depth`)
    assert.equal(floors.find((f) => f.label === 'B1')?.z, -5, `${id}: default B1 depth`)
    assert.equal(floors.find((f) => f.label === '1F')?.z, 0, `${id}: default 1F depth`)
    assert.equal(floors.find((f) => f.label === '7F')?.z, 30, `${id}: default 7F depth`)
  }
  const tanwei = referenceStation('tanwei')
  assert.equal(tanwei.floors.find((f) => f.label === 'B2')?.z, -11)
  assert.equal(tanwei.floors.find((f) => f.label === '1F')?.z, 1)
  assert.equal(tanwei.floors.find((f) => f.label === '4F')?.z, 15)
})

test('no demo carries a zone label on a ceiling plate', () => {
  // §4.5: a zone belongs to a floor cell, and a ceiling plate — a 吊顶 tile or the
  // plate a ramp carve left over its shaft — is not floor. Both demos were shipped
  // with labels on those plates (22 in 动物园, 43 in 坦尾), paint no overlay drew
  // and the 无分区 brush could not reach. `referenceStation()` hands the file out
  // raw, so the file itself has to be clean, not just the loaded copy.
  const ceiling = (c) => c.tags?.includes('suspended-ceiling') || c.tags?.includes('opening-ceiling')
  for (const id of EXAMPLE_STATION_IDS) {
    const data = referenceStation(id)
    const labelled = data.cells.filter((c) => ceiling(c) && (c.zone !== undefined || c.room !== undefined))
    assert.deepEqual(labelled, [], `${id}: ${labelled.length} ceiling plates still carry a zone label`)
    const loaded = toStateRepairing(data)
    const slopeCuts = stationRampSlopeCuts(data.modules)
    assert.deepEqual(loaded.state.cells, clearContactFinishes(data.cells, undefined, slopeCuts.size > 0 ? slopeCuts : undefined), `${id}: the load path had to clean ceiling labels`)
  }
})

test('no demo carries solid blocks buried inside any track trench (z or z - 1)', () => {
  for (const id of EXAMPLE_STATION_IDS) {
    const data = referenceStation(id)
    const dug = new Set()
    for (const m of data.modules) {
      if (m.type !== 'track') continue
      for (const [x, y, z] of trackCells(m)) {
        dug.add(`${x},${y},${z}`)
        dug.add(`${x},${y},${z - 1}`)
      }
    }
    const buried = data.cells.filter((c) => c.fill === 'solid' && dug.has(`${c.x},${c.y},${c.z}`))
    assert.deepEqual(buried, [], `${id}: ${buried.length} solid blocks overlap track beds or z - 1 trenches`)
  }
})

test('the demo station is one connected circulation', () => {
  assertConnectedCirculation(buildGraph(referenceStation()))
})

test('demo circulation checks door server nodes, and rejects an unreachable door', () => {
  const g = buildGraph(referenceStation())
  const seen = reachable(g, g.exits.map((e) => e.node))
  const p = g.platforms[0]
  const isolated = seen.findIndex((value) => !value)
  assert.ok(isolated >= 0, 'the fixture needs an unreachable node')
  assertConnectedCirculation(g)
  // A server whose own ID happens to match an unreachable node index is still
  // connected as long as its boarding node (`server.node`) is reachable.
  const id = p.doors[0]
  assert.ok(seen[g.servers[id].node], 'the demo door boarding node is reachable')
  const savedDoors = p.doors.slice()
  const savedServerAtIsolated = g.servers[isolated]
  g.servers[isolated] = g.servers[id]
  p.doors[0] = isolated
  assertConnectedCirculation(g)
  p.doors = savedDoors
  g.servers[isolated] = savedServerAtIsolated
  // Conversely, a reachable server ID pointing at an unreachable boarding node
  // must fail — checking raw server IDs as node IDs must not conceal it.
  assert.ok(seen[id], 'the tested door server ID maps to a reachable node index')
  g.servers[id] = { ...g.servers[id], node: isolated }
  assert.throws(() => assertConnectedCirculation(g), /screen door.*unreachable/,
    'checking server IDs as node IDs must not conceal an unreachable boarding point')
})

test('the demo moves a crowd: people board and leave', () => {
  const w = new World(referenceStation(), referenceStation().seed)
  for (let i = 0; i < 900; i++) w.tickOnce()
  assert.ok(w.totals.boarded > 0, 'nobody boarded a train on the demo')
  assert.ok(w.totals.exited > 0, 'nobody reached an exit on the demo')
  // Stuck is an agent-tick count, not a population; a connected station keeps it
  // a small fraction of the crowd that passed through.
  const throughput = w.pool.count + w.totals.exited + w.totals.boarded
  assert.ok(w.metrics.stuck < throughput * 0.5, `the demo strands its crowd (stuck ${w.metrics.stuck} of ${throughput})`)
})

test('the demo boots at the authored time with a fresh floor', () => {
  assert.equal(REFERENCE_BOOT.warmup, 0)
  const w = new World(referenceStation(), referenceStation().seed)
  w.load(referenceStation(), referenceStation().seed, REFERENCE_BOOT.startSeconds)
  assert.equal(w.pool.count, 0, 'the demo should open empty')
  assert.equal(w.simTime, REFERENCE_BOOT.startSeconds, 'the demo should open at its authored time')
})

test('the third demo builds its six ground-level entrances', () => {
  // 天河公园's head-houses stand on the unpaved street: the graph walks the
  // concrete pad each one draws (`exitFloorCells` in `sim/station.ts`), so the
  // entrances are live without a block of authored floor under them, and all
  // eight platform edges are reachable from them.
  const g = buildGraph(referenceStation('tianhe'))
  assert.deepEqual(g.exits.map((e) => e.name).sort(), ['B口', 'C口', 'D口', 'E1口', 'E2口', 'F口'])
  const fromExits = reachable(g, g.exits.map((e) => e.node))
  const reachableEdges = g.platforms.filter((p) => p.cells.every((c) => fromExits[c])).map((p) => p.id).sort()
  assert.deepEqual(reachableEdges, [
    'edge-track-11-left',
    'edge-track-13-right',
    'edge-track-53-left',
    'edge-track-54-right',
    'edge-track-55-left',
    'edge-track-55-right',
    'edge-track-57-left-0',
    'edge-track-57-right-0',
  ])
})

test('the shipped demos carry no cell off the 1 m grid', () => {
  // The author's own save arrived with 19 (fractional coordinates, no tags, no
  // module standing on them). No tool in the game can mint one — or remove one,
  // since a pick names whole cells (`render/pickCell.ts`) and `removeCells` matches
  // an exact coordinate — so a save is the only way they can appear, and they must
  // not be shipped.
  // `toState` drops them on load (`save.test.mjs`); this is the guard on the file
  // itself, which `referenceStation()` hands out raw.
  for (const id of EXAMPLE_STATION_IDS) {
    const stray = referenceStation(id).cells.filter(
      (c) => !Number.isInteger(c.x) || !Number.isInteger(c.y) || !Number.isInteger(c.z),
    )
    assert.deepEqual(stray, [], `${id}: ${stray.length} off-grid cells in the demo save`)
  }
})

test('the demo hands out a fresh document every time, on the seed it boots with', () => {
  // `referenceStation()` is a `structuredClone`, not a shared object: the app mutates
  // the station it is given (undo, edits, a lift), so one shared document would leak
  // those edits back into the next 打开 — and the demo is also what a cold boot loads,
  // which is why its seed has to be the document's own.
  const first = referenceStation()
  first.cells.length = 0
  first.name = '被改过的'
  const second = referenceStation()
  assert.ok(second.cells.length > 0, 'a fresh copy never sees an edit made to the last one')
  assert.notEqual(second.name, '被改过的', 'and neither does its name')
  assert.equal(second.name, '动物园', 'the demo is still the author’s 动物园 save')
  assert.equal(second.seed, 7654321, 'with the seed a cold boot and an 打开 both run the crowd on')
  assert.ok(second.lines.length >= 1, 'and its line')
  assert.ok(second.modules.length >= 1, 'and the station built on it')
})

test('a new station starts on the infinite street, with nothing built on it', () => {
  const fresh = emptyStation()
  assert.equal(fresh.name, '未命名车站', 'a new station is unnamed until it is saved')
  assert.deepEqual(fresh.modules, [], 'nothing is placed on it')
  assert.deepEqual(fresh.lines, [], 'and no line is laid')
  // The street is implicit (stored inverted: only holes are cells), so a new
  // station is an empty document standing on infinite ground.
  assert.deepEqual(fresh.cells, [], 'the street is virtual, not a seed of blocks')
  assert.equal(emptyStation('自定义').name, '自定义', 'and it can be named on the way in')
})

function assertConnectedCirculation(g) {
  const fromExits = reachable(g, g.exits.map((e) => e.node))
  const fromPlatforms = reachable(g, g.platforms.flatMap((p) => p.cells))

  assert.ok(g.exits.length >= 1, 'the demo should have at least one exit')
  assert.ok(g.platforms.length >= 1, 'the demo should have at least one platform')
  for (const p of g.platforms) {
    for (const c of p.cells) assert.ok(fromExits[c], `platform ${p.id} is unreachable from the exits`)
    for (const id of p.doors) {
      const door = g.servers[id]
      assert.equal(door?.kind, 'door', `${p.id} references a missing door server`)
      assert.ok(fromExits[door.node], `a screen door of ${p.id} is unreachable from the exits`)
    }
  }
  for (const e of g.exits) assert.ok(fromPlatforms[e.node], `exit ${e.id} is unreachable from the platforms`)
}
