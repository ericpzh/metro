import { stairTreadTrim } from '../src/sim/stairs.ts'
// Flush runs and the one-tile rule (GAME-SPEC §5.1). An escalator and a narrow
// stair are built to fit inside one 1 m cell — body and handrails both — so each
// keeps its own balustrade, two runs may stand in adjacent cells without
// colliding, and a wall or a fence may be built right up against a run. These
// tests pin the widths, the placement the rule allows and refuses, the barrier
// each run's own balustrade still is to the crowd, and the drawn geometry.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { ESCALATOR_BALUSTRADE, ESCALATOR_BAND } from '../src/sim/constants.ts'
import { STAIR_BODY_DROP } from '../src/sim/openings.ts'
import { STAIR_WIDTH_DOUBLE, STAIR_WIDTH_NARROW, STAIR_WIDTH_TRIPLE, stairFlights, stairLaneBases, stairLandings } from '../src/sim/stairs.ts'
import { railLandingAt } from '../src/sim/fences.ts'
import { rampBlocked, rampBodyHalf, rampCorridorHalf } from '../src/sim/openings.ts'
import { placementBlocked } from '../src/sim/placement.ts'
import { buildGraph } from '../src/sim/station.ts'
import { buildModule } from '../src/render/models.ts'
import { createModule, wallRun } from '../src/build/model.ts'
import { scenarioStation } from './support/scenario-station.ts'

const key = (p) => `${p.x},${p.y},${p.z}`

/** The 扶梯 piece at a column, one storey up from `z`. */
function esc(id, x, dir = 'up', z = -5, y = 0) {
  const m = createModule('escalator', x, y, z, id, 0, undefined, dir)
  assert.ok(m && m.type === 'escalator')
  return m
}

/** The 单跑楼梯 piece at a column, one storey up from `z`. */
function stair(id, x, width = STAIR_WIDTH_NARROW, z = -5, y = 0) {
  const m = createModule('stair-straight', x, y, z, id, 0, width)
  assert.ok(m && m.type === 'stair')
  return m
}

test('a narrow stair is exactly the escalator band, and it is the default', () => {
  assert.equal(STAIR_WIDTH_NARROW, ESCALATOR_BAND)
  assert.equal(createModule('stair', 0, 0, -5, 's')?.cfg.width, ESCALATOR_BAND)
  assert.equal(createModule('stair-straight', 0, 0, -5, 's')?.cfg.width, ESCALATOR_BAND)
  assert.equal(STAIR_WIDTH_DOUBLE, 2 * ESCALATOR_BAND, 'a wide stair is two lanes')
})

test('a wide stair is lanes, so every lane merges with what is beside it', () => {
  // The builder lays a 2- or 3-lane stair as that many one-lane pieces
  // (`stairLaneBases`), so a bank of escalator + stair lanes is all ordinary
  // tile-sized runs — no wide piece ever needs a bay of its own.
  const e = esc('e', 0)
  const lanes = stairLaneBases({ x: 1, y: 0, z: -5 }, 0, 2).map((p, i) => stair(`s${i}`, p.x, STAIR_WIDTH_NARROW, p.z, p.y))
  assert.equal(lanes.length, 2)
  for (const lane of lanes) {
    assert.equal(rampCorridorHalf(lane), 0.5, 'the stair rails fill their block exactly')
    assert.equal(placementBlocked([e], lane), false, 'a lane butts against the escalator')
    assert.equal(placementBlocked([lane], e), false)
  }
  // The two lanes stand flush with each other too, and the piece as a whole
  // covers exactly two blocks.
  assert.equal(placementBlocked([lanes[0]], lanes[1]), false)
  assert.ok(!rampBlocked([lanes[0]], lanes[1]))
  // A legacy single-piece wide stair (a saved 1.6 m flight) is still wider than a
  // cell: it keeps the ordinary rule and needs a bay of its own.
  const wide = stair('w', 1, 1.6)
  assert.equal(placementBlocked([e], wide), true)
  assert.ok(rampBlocked([e], wide))
})

test('body and handrails fit one tile, with stair rails exactly on the block edges', () => {
  const e = esc('e', 0)
  const s = stair('s', 0)
  // The escalator's overall width — balustrade spacing plus a handrail each side
  // — is what must fit, and it does, with a centimetre to spare.
  assert.ok(ESCALATOR_BALUSTRADE / 2 + 0.08 < 0.5, 'an escalator handrail crosses its cell edge')
  assert.ok(rampCorridorHalf(e) < 0.5, `the escalator sweeps ${rampCorridorHalf(e)}`)
  assert.equal(rampCorridorHalf(s), 0.5, 'the narrow stair fills exactly one block')
  assert.ok(rampBodyHalf(e) < 0.5 && rampBodyHalf(s) < 0.5)
})

test('two runs in adjacent cells stand flush, in any pairing', () => {
  const e = esc('e', 0)
  // Escalator + stair, stair + escalator: neither collides.
  assert.equal(placementBlocked([e], stair('s', 1)), false)
  assert.equal(placementBlocked([stair('s', 1)], e), false)
  assert.ok(!rampBlocked([e], stair('s', 1)))
  // Two escalators, either travel direction, and a three-run bank.
  assert.equal(placementBlocked([e], esc('d', 1, 'down')), false)
  assert.equal(placementBlocked([e], esc('u', 1, 'up')), false)
  assert.equal(placementBlocked([e, stair('s', 1)], esc('c', 2, 'down')), false, 'a bank of three')
  // Along the run, offset rows and a storey up: still independent runs.
  assert.equal(placementBlocked([e], esc('off', 1, 'up', -5, 1)), false)
  assert.equal(placementBlocked([e], esc('above', 1, 'up', 0)), false)
})

test('what does not fit a tile still collides', () => {
  const e = esc('e', 0)
  const wide = stair('w', 1, 1.6)
  // A saved 1.6 m stair is one wide piece: it crosses into the next cell, so it
  // needs a bay of its own. (The builder lays a wide stair as lanes instead —
  // see the lane test above.)
  assert.ok(placementBlocked([e], wide))
  assert.ok(rampBlocked([e], wide))
  assert.ok(placementBlocked([wide], e))
  // The same column still collides whichever way the run travels. One run on
  // the next storey only meets at the landing plane, so the sloped bodies do not
  // reserve the entire vertical column between them.
  assert.ok(placementBlocked([e], esc('same', 0, 'down')))
  assert.equal(placementBlocked([e], esc('below', 0, 'down', -8)), false)
  // A turning stair spans its corner, so its envelope covers the neighbouring
  // cell too.
  const turn = createModule('stair-left90', 1, 0, -5, 't', 0, STAIR_WIDTH_NARROW)
  assert.ok(turn)
  assert.ok(placementBlocked([e], turn))
})

test('a wall, fence or gate may be built right up against a run', () => {
  const e = esc('e', 0)
  const fence = createModule('fence', 1, 2, -5, 'f', 0)
  const gate = createModule('gate', 1, 0, -5, 'g', 0)
  assert.ok(fence && gate)
  assert.equal(placementBlocked([e], fence), false, 'a fence beside the run')
  assert.equal(placementBlocked([e], gate), false, 'a gate beside the run')
  // Inside the run's own tile, though, there is no room.
  assert.equal(placementBlocked([e], createModule('fence', 0, 2, -5, 'f', 0)), true)
  assert.equal(placementBlocked([e], createModule('gate', 0, 0, -5, 'g', 0)), true)
})

test('the reference station’s mixed entrance is a flush pair, and it is a barrier', () => {
  const data = scenarioStation()
  const s = data.modules.find((m) => m.id === 'stair-gc-exit-a')
  const e = data.modules.find((m) => m.id === 'esc-gc-up-exit-a')
  assert.ok(s && s.type === 'stair', 'exit A has no stair')
  assert.ok(e && e.type === 'escalator', 'exit A has no up escalator')
  assert.equal(s.x + 1, e.x, 'the stair stands flush against the escalator')
  assert.equal(s.to.y, e.to.y, 'both runs reach the same upper bay row despite their different slopes')
  assert.ok(!placementBlocked([e], s), 'the flush pair is a legal placement')

  // Both runs join the graph at both landings — and no walk edge crosses the
  // balustrades they stand between, so the crowd walks around the pair, never
  // through it.
  const g = buildGraph(data)
  const walk = (from, to) => {
    for (let i = g.adjStart[from]; i < g.adjStart[from + 1]; i++) if (g.adjTo[i] === to) return true
    return false
  }
  for (const p of [s.from, s.to, e.from, e.to]) assert.notEqual(g.nodeIndex.get(key(p)), undefined, `${key(p)} is not walkable`)
  const a = g.nodeIndex.get(key(s.from))
  const b = g.nodeIndex.get(key(e.from))
  assert.ok(!walk(a, b) && !walk(b, a), 'a balustrade leaks a walk edge')
})

/**
 * The drawn geometry of a run, measured in world space: every mesh of the model
 * the builder would place, as an axis-aligned box. Instanced meshes (the rolling
 * escalator band) are reposed every frame and are all inside their own cell, so
 * they are skipped. `cells` is the station's voxels, which a stair reads for the
 * walls hugging it.
 */
function meshBoxes(mod, modules, cells = [], handrailsOnly = false) {
  const { g, mats } = stairGroup(mod, modules, cells)
  const boxes = []
  g.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return
    if (o.name.startsWith('ramp-join')) return // shared caps span the seam; each run itself still fits its tile
    if (handrailsOnly && o.material !== (mod.type === 'stair' ? mats.steel : mats.handrail)) return
    o.geometry.computeBoundingBox()
    // Fitted supports are sheared at their landing ends. Detailed finish
    // meshes span the whole flight, so their local AABBs can also overstate their bounds.
    const b = o.name.startsWith('stair-') ? new THREE.Box3().setFromObject(o, true) : o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)
    boxes.push(Object.assign(b, { part: o.name }))
  })
  return boxes
}

function stairGroup(mod, modules, cells = []) {
  // Any material name resolves to one plain material, so the check needs no DOM.
  const mats = new Proxy({}, { get: (t, k) => (t[k] ??= new THREE.MeshStandardMaterial()) })
  const data = { name: 't', seed: 1, cells, modules, lines: [] }
  const ctx = { mats, data, trackCells: new Set(), finish: () => mats.steel, preview: false }
  const g = buildModule(mod, ctx)
  assert.ok(g, `${mod.id} drew nothing`)
  g.updateMatrixWorld(true)
  return { g, mats }
}

/**
 * The newel returns of a stair, found by their own signature — a 0.07 m square
 * section 0.70 m tall — so a handrail that wraps round and lands on the floor can
 * be counted: two per rail that reaches its landings.
 */
function newelReturns(boxes) {
  return boxes.filter((b) => {
    const sizes = [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z].sort((a, c) => a - c)
    return Math.abs(sizes[0] - 0.07) < 1e-6 && Math.abs(sizes[1] - 0.07) < 1e-6 && Math.abs(sizes[2] - 0.7) < 1e-6
  })
}

/**
 * A 4 m 墙-tool column — four courses from the floor's top, `z` … `z + 3` — standing
 * on the −4 slab beside the cell of every run row in `rows`: the stairwell wall a
 * stair's handrail is tested against.
 */
function wallColumn(x, rows = [0, 1, 2, 3, 4, 5, 6, 7, 8]) {
  return rows.flatMap((y) => wallRun([[x, y, -4]]).map(([wx, wy, wz]) => ({ x: wx, y: wy, z: wz, fill: 'solid', tags: ['wall'] })))
}

test('a run draws both of its own balustrades, inside its own cell', () => {
  // A narrow stair in the cell east of an escalator, both climbing +y: each run
  // keeps a railing on both sides, so neither ever crosses the shared edge at
  // x = 1.0 and nothing has to be dropped or shared.
  const e = esc('e', 0)
  const s = stair('s', 1)
  const modules = [e, s]
  const BOUNDARY = 1.0
  // The escalator stands in the cell west of the edge, the stair in the cell
  // east of it: neither may reach across.
  const east = meshBoxes(e, modules).filter((b) => b.max.x > BOUNDARY + 1e-6)
  assert.equal(east.length, 0, `the escalator crosses the shared edge with ${east.length} meshes`)
  const west = meshBoxes(s, modules).filter((b) => b.min.x < BOUNDARY - 1e-6)
  assert.equal(west.length, 0, `the stair crosses the shared edge with ${west.length} meshes`)
  // The stair handrail meets the edge and the escalator stays inside it, so the pair
  // reads as a double balustrade on the boundary — the two rails stand a
  // handrail's breadth apart rather than a slot the crowd could see through.
  const escalator = meshBoxes(e, modules, [], true)
  const stairBoxes = meshBoxes(s, modules, [], true)
  const outermost = (boxes, pick) => boxes.reduce((w, b) => (pick(b) > pick(w) ? b : w))
  const eRail = outermost(escalator, (b) => b.max.x)
  const sRail = outermost(stairBoxes, (b) => -b.min.x)
  assert.ok(eRail.max.x < BOUNDARY, 'the escalator handrail stops short of the edge')
  assert.ok(Math.abs(sRail.min.x - BOUNDARY) < 1e-6, 'the stair handrail meets the block edge')
  assert.ok(sRail.min.x - eRail.max.x < 0.18, 'the inset escalator rail leaves room for its broader metal shoulder')
})

test('two stairs side by side: the steps meet, the rails between them stay', () => {
  // Placed separately (no shared `cfg.flight` token) they are two staircases —
  // each keeps both of its own railings — but their steps still meet: each lane
  // runs its treads out to the cell edge, so there is no gap between the flights.
  const a = stair('a', 0)
  const b = stair('b', 1)
  const separate = [a, b]
  const at = (mod, modules) => meshBoxes(mod, modules)
  const slimIn = (boxes) => boxes.filter((x) => x.part !== 'stair-chevron-stickers' && x.max.x - x.min.x < 0.15)
  const centre = (x) => (x.min.x + x.max.x) / 2
  const middle = (boxes) => slimIn(boxes).filter((x) => centre(x) > 0.5 + 1e-6 && centre(x) < 1.5 - 1e-6)
  const span = (boxes) => [Math.min(...boxes.map((x) => x.min.x)), Math.max(...boxes.map((x) => x.max.x))]
  assert.ok(Math.abs(span(at(a, separate))[1] - 1.0) < 1e-6, 'the first flight stops short of the seam')
  assert.ok(Math.abs(span(at(b, separate))[0] - 1.0) < 1e-6, 'the second flight stops short of the seam')
  assert.ok(middle(at(a, separate)).length > 0, 'the first staircase lost its inner railing')
  assert.ok(middle(at(b, separate)).length > 0, 'the second staircase lost its inner railing')
  // The middle of a separate pair reads as a double balustrade with steps running
  // under it: ~0.91 and ~1.09 in world x.
  assert.ok(middle(at(a, separate)).some((x) => Math.abs(centre(x) - 0.91) < 0.06))
  assert.ok(middle(at(b, separate)).some((x) => Math.abs(centre(x) - 1.09) < 0.06))

  // One wide stair laid in a single action (`cfg.flight` shared) is one staircase:
  // the same joined steps, and the rail down the seam is gone.
  const joinedA = stair('a', 0)
  const joinedB = stair('b', 1)
  joinedA.cfg.flight = 'f1'
  joinedB.cfg.flight = 'f1'
  const joined = [joinedA, joinedB]
  assert.ok(Math.abs(span(at(joinedA, joined))[1] - 1.0) < 1e-6 && Math.abs(span(at(joinedB, joined))[0] - 1.0) < 1e-6)
  assert.equal(middle(at(joinedA, joined)).length, 0, 'the wide stair still has a rail down its middle')
  assert.equal(middle(at(joinedB, joined)).length, 0)
  // Three lanes of one flight: rails only at the outer edges, 0.09 and 2.91.
  const lanes = [stair('a', 0), stair('b', 1), stair('c', 2)]
  for (const l of lanes) l.cfg.flight = 'f2'
  const all = lanes.flatMap((l) => slimIn(at(l, lanes)))
  assert.equal(all.filter((x) => centre(x) > 0.5 && centre(x) < 2.5).length, 0, 'a rail stands inside the three-lane flight')
  for (const edge of [0.09, 2.91]) assert.ok(all.some((x) => Math.abs(centre(x) - edge) < 0.06), `the outer rail at ${edge} is missing`)

  // A lane beside an *escalator* is not a stair lane at all: both keep their own
  // balustrade, and the stair's steps do not reach under it.
  const e = esc('e', 0)
  const beside = stair('s', 1)
  const bank = [e, beside]
  assert.ok(slimIn(at(beside, bank)).some((x) => Math.abs(centre(x) - 1.09) < 0.06), 'the stair kept its rail beside the escalator')
  assert.ok(Math.abs(span(at(beside, bank))[0] - 1.0) < 1e-6, 'the stair meets the edge without reaching under the escalator')
})

test('the crowd may cross between the lanes of one wide flight, not between two stairs', () => {
  // Exit A's stair, with a second lane dropped west of it. As separate pieces the
  // two keep their rails and their walls; sharing a flight token they are one
  // wide staircase, so their landings are one floor.
  const walkBetween = (token) => {
    const data = scenarioStation()
    const east = data.modules.find((m) => m.id === 'stair-gc-exit-a')
    const escalator = data.modules.find((m) => m.id === 'esc-gc-up-exit-a')
    const west = createModule('stair-straight', east.x - 1, east.y, east.z, 'lane-west', 0, STAIR_WIDTH_NARROW)
    assert.ok(west && west.type === 'stair')
    if (token) {
      const east = data.modules.find((m) => m.id === 'stair-gc-exit-a')
      assert.ok(east && east.type === 'stair')
      west.cfg.flight = token
      east.cfg.flight = token
    }
    data.modules.push(west)
    const g = buildGraph(data)
    const at = (p) => g.nodeIndex.get(key(p))
    const lower = at(west.from)
    const stairBase = at(east.from)
    const escalatorBase = at(escalator.from)
    assert.notEqual(lower, undefined)
    assert.notEqual(stairBase, undefined)
    assert.notEqual(escalatorBase, undefined)
    const walk = (from, to) => {
      for (let i = g.adjStart[from]; i < g.adjStart[from + 1]; i++) if (g.adjTo[i] === to) return true
      return false
    }
    return { pair: walk(lower, stairBase) && walk(stairBase, lower), escalator: walk(stairBase, escalatorBase) || walk(escalatorBase, stairBase) }
  }
  // Placed separately: steps meet, but the two railings are a barrier.
  assert.equal(walkBetween(null).pair, false, 'two separate stairs became one floor')
  // One wide flight: the seam has no rail, so the landings are one floor.
  assert.equal(walkBetween('flight-1').pair, true, 'the lanes of a wide flight are not connected')
  // Either way the escalator beside the stair keeps its balustrade.
  assert.equal(walkBetween(null).escalator, false)
  assert.equal(walkBetween('flight-1').escalator, false, 'the escalator wall went with the lane merge')
})

test('both handrails of a stair wrap round and land on the floor', () => {
  const s = stair('s', 0)
  const boxes = meshBoxes(s, [s])  // The flight runs +y from (0,0) to (0,6,+4) on top of the -4 slab, so the
  // lower landing floor is z = -3 and the upper one z = +1, and the rails stand
  // at ±(half + 0.07) across the run. A return that reaches the ground puts
  // geometry at the rail's own line, at the landing, down at the floor.
  const half = STAIR_WIDTH_NARROW / 2
  for (const side of [1, -1]) {
    for (const [y, floor] of [[0, -3], [6, 1]]) {
      const reach = boxes.filter(
        (b) =>
          b.min.y < y + 0.6 &&
          b.max.y > y - 0.6 &&
          // the rail's line across the run, in world x (the run is along +y)
          Math.abs((b.min.x + b.max.x) / 2 - (0.5 + side * (half + 0.07))) < 0.08,
      )
      assert.ok(reach.length > 0, `no handrail geometry at the ${y === 0 ? 'lower' : 'upper'} landing, side ${side}`)
      const lowest = Math.min(...reach.map((b) => b.min.z))
      assert.ok(lowest <= floor + 0.05, `the ${side > 0 ? 'east' : 'west'} rail stops ${(lowest - floor).toFixed(2)} m above the floor`)
    }
  }
})

test('a newel return is drawn only where a flight meets a floor of its own', () => {
  // A straight stair has two handrails at two outer landings; a switchback's
  // half-landing carries the rail round the corner, so only its outer ends get a
  // newel rather than four posts in the middle of the platform.
  const straight = createModule('stair-straight', 0, 0, -5, 's', 0, STAIR_WIDTH_NARROW)
  assert.ok(straight)
  assert.equal(newelReturns(meshBoxes(straight, [straight])).length, 4, 'two handrails at two outer landings')
  // Both hands of the switchback, at every width: the flights are laid flush, so
  // the two runs stand closer together than ever and the landing still gets its
  // rail round the corner rather than a post in the middle.
  for (const id of ['stair-right180', 'stair-left180']) {
    for (const width of [STAIR_WIDTH_NARROW, STAIR_WIDTH_DOUBLE, STAIR_WIDTH_TRIPLE]) {
      const turn = createModule(id, 0, 0, -5, 't', 0, width)
      assert.ok(turn, `${id} at ${width} m did not build`)
      const boxes = meshBoxes(turn, [turn])
      assert.ok(boxes.length > 0, `${id} at ${width} m drew nothing`)
      for (const b of boxes) {
        for (const v of [b.min, b.max]) assert.ok(Number.isFinite(v.x + v.y + v.z), `${id} at ${width} m drew a bad box`)
      }
      assert.equal(newelReturns(boxes).length, 4, `${id} at ${width} m: a turn landing carries the rail round the corner`)
    }
  }
})

test('a switchback is drawn across exactly the blocks its size claims: 2 / 4 / 6', () => {
  // The visible piece has to agree with the room it reserves: a flush pair that
  // drew a column wider than the space a 围栏 is refused in — or narrower than the
  // half-landing it lays — would read as one stair and collide as another. **Two
  // blocks a run**, so 窄 / 中 / 宽 are 2 / 4 / 6 across; `stairs.test.mjs` probes
  // those reserved columns with a fence at the half height.
  for (const [width, blocks] of [
    [STAIR_WIDTH_NARROW, 2],
    [STAIR_WIDTH_DOUBLE, 4],
    [STAIR_WIDTH_TRIPLE, 6],
  ]) {
    for (const id of ['stair-right180', 'stair-left180']) {
      const m = createModule(id, 0, 0, -5, 't', 0, width)
      assert.ok(m, `${id} at ${width} m did not build`)
      const boxes = meshBoxes(m, [m])
      // A hair of float noise off the cell edge is not a block: read the extent with a
      // tolerance, or a run whose rail ends at exactly 2.0000000001 reads as three cells.
      const drawn =
        Math.ceil(Math.max(...boxes.map((b) => b.max.x)) - 1e-6) - Math.floor(Math.min(...boxes.map((b) => b.min.x)) + 1e-6)
      assert.equal(drawn, blocks, `${id} at ${width} m draws ${drawn} blocks across, not ${blocks}`)
    }
  }
})

test('a 双跑楼梯 replaces the landing balustrade with wall-mounted rails', () => {
  // The runs stand on the block grid, so a wall built beside the piece stands flush
  // against each run's outer balustrade and that balustrade — with its posts and its
  // newel return — is replaced by a wall-mounted rail. The half-landing's two
  // long sides face the same walls, and the open end keeps its balustrade.
  const m = createModule('stair-right180', 0, 0, -5, 't', 0, STAIR_WIDTH_DOUBLE)
  assert.ok(m && m.type === 'stair')
  const column = (x) => [0, 1, 2, 3, 4, 5, 6, 7, 8].flatMap((y) => [-4, -3, -2, -1, 0].map((z) => ({ x, y, z, fill: 'solid', tags: ['wall'] })))
  const open = meshBoxes(m, [m])
  const walled = meshBoxes(m, [m], [...column(-1), ...column(4)])
  // A horizontal rail segment at the landing's own level: the two long sides sit at the
  // platform's edge (`stairLandingShape`), the open end at the far side of the row.
  const levelRail = (boxes, axis, v) =>
    boxes.filter((b) => Math.abs((b.min[axis] + b.max[axis]) / 2 - v) < 0.06 && b.max.z - b.min.z < 0.1 && b.max[axis === 'x' ? 'y' : 'x'] - b.min[axis === 'x' ? 'y' : 'x'] > 0.9)
  assert.equal(levelRail(open, 'x', 0.035).length, 1, 'the landing is not railed on its west side')
  assert.equal(levelRail(open, 'x', 3.965).length, 1, 'the landing is not railed on its east side')
  assert.equal(levelRail(open, 'y', 3.96).length, 2, 'the two flush runs rail the open end of the half-landing')
  assert.equal(levelRail(walled, 'x', 0.035).length, 0, 'a rail was left standing against the west wall')
  assert.equal(levelRail(walled, 'x', 3.965).length, 0, 'a rail was left standing against the east wall')
  assert.equal(levelRail(walled, 'x', 0.135).filter((b) => b.part === 'stair-wall-grip').length, 2)
  assert.equal(levelRail(walled, 'x', 3.865).filter((b) => b.part === 'stair-wall-grip').length, 2)
  assert.equal(levelRail(walled, 'y', 3.96).length, 2, 'the two flush runs rail the open end of the half-landing')
  // Four newel returns in the open — both rails of both outer landings — and only the two
  // on the **seam** are left once a wall has replaced the outer two: those two rails face
  // each other across the middle of the pair, with no wall to lean on.
  assert.equal(newelReturns(open).length, 4)
  assert.equal(newelReturns(walled).length, 2)
})

test('a stair hangs its soffit on the line the ground under it is cut to', () => {
  // A stair is not a truss box: its stringers and the soffit they carry hang
  // `STAIR_BODY_DROP` below the walking line, and `rampSlopeCuts` cuts the ground to exactly
  // that plane (`slope-cut.test.mjs` pins the cut point by point), so the filling rises to
  // the underside of the steps. Cutting at an escalator's `RAMP_FOOT` — a 0.5 m truss —
  // stopped the ground 14 cm short of the flight: a slot of daylight under every stair.
  const s = stair('s', 0)
  const flight = s.cfg.flights[0]
  const boxes = meshBoxes(s, [s])
  // The soffit is the one plate centred across the flight and running the whole incline —
  // deep in z as the rotation makes it; the stringers run down its sides, the treads and
  // risers are level slabs, and the rails and posts are a rail's own thickness.
  const soffit = boxes.filter((b) => b.part === 'stair-soffit')
  assert.equal(soffit.length, 1, `the flight has ${soffit.length} soffit plates`)
  // A slab rotated about the width axis has its box centre on its own centre line.
  const centre = (soffit[0].min.z + soffit[0].max.z) / 2
  const underside = flight.from.z + 1 + (flight.to.z - flight.from.z) / 2 - STAIR_BODY_DROP
  const run = Math.hypot(flight.to.x - flight.from.x, flight.to.y - flight.from.y)
  const inclineRun = run - 2 * stairTreadTrim(run)
  const cosine = inclineRun / Math.hypot(inclineRun, flight.to.z - flight.from.z)
  assert.ok(Math.abs(centre - (underside + 0.03 / cosine)) < 1e-9, `the soffit's centre is ${centre}, not on the body line ${underside + 0.03 / cosine}`)
})

test('a flight’s beams end at the treads, never inside a landing’s block', () => {
  // A landing's column is deliberately never cut (`rampSlopeCuts` keeps it level — it is the
  // floor the crowd stands on at the foot of the run), while the tiles the treads sweep *are*
  // shaved to the flight's underside. So the flight has to stop at the treads: a stringer or
  // soffit overhanging its landing put the piece's lowest point 0.36 m inside a block the cut
  // never touches, and the floor's own surface cut the foot of the flight off where it entered.
  // Both beams are rotated boxes, so the square-cut **upper** corner of each end swings
  // `T·tan θ` past the end of their length — the trim `buildStairFlight` applies, which lands
  // that corner on the treads' edge.
  for (const [id, width] of [['stair-straight', 0.68], ['stair-straight', 1.79], ['stair-right90', 0.79], ['stair-right90', 1.79], ['stair-left180', 2.79]]) {
    const mod = createModule(id, 0, 0, -5, 'x', 0, width)
    assert.ok(mod && mod.type === 'stair', `${id} is not a stair`)
    for (const b of meshBoxes(mod, [mod])) {
      // A **level slab** is the floor's own surface: treads, risers, the turn platform
      // (whose top *is* the walking surface, so its body sitting inside the landing's block is
      // the point of it — the 0.5 m platform frame included) and the rail posts' caps. The
      // beams are rotated, so their boxes are deep in z — and they are what has to stop at
      // the treads.
      if (b.max.z - b.min.z < 0.45) continue
      for (const l of stairLandings(mod)) {
        for (const [x, y] of [[b.min.x, b.min.y], [b.max.x, b.min.y], [b.min.x, b.max.y], [b.max.x, b.max.y]]) {
          // Strictly inside the landing's own cell in plan — a point on the boundary belongs to
          // the neighbouring tile, which the cut does shave — and strictly below its floor.
          if (x < l.x + 1e-3 || x > l.x + 1 - 1e-3 || y < l.y + 1e-3 || y > l.y + 1 - 1e-3) continue
          if (b.min.z >= l.z + 1 - 1e-3 || b.min.z < l.z - 1e-3) continue
          assert.fail(
            `${id}: a part ${(b.max.x - b.min.x).toFixed(2)}×${(b.max.y - b.min.y).toFixed(2)}×${(b.max.z - b.min.z).toFixed(2)} ` +
              `reaches ${(l.z + 1 - b.min.z).toFixed(2)} m into the landing's block at ${l.x},${l.y},${l.z}`,
          )
        }
      }
    }
  }
})

test('a wall hugging one side of a flight replaces its balustrade with bracketed grips', () => {
  // A straight stair climbs +y from (0,0) on the −4 slab with a 4 m wall column
  // standing on the floor beside its east side — the stairwell case. The flight
  // keeps the stringer it meets the wall with (its treads still stop at their own
  // edge) and exchanges the balustrade and newel for wall-mounted grips.
  const s = stair('s', 0)
  const beside = wallColumn(1)
  // In the open, both rails reach the floor at both outer landings: four newels.
  assert.equal(newelReturns(meshBoxes(s, [s])).length, 4)
  const walled = meshBoxes(s, [s], beside)
  assert.equal(newelReturns(walled).length, 2, 'the walled side kept a newel return')
  const high = (boxes, side) => boxes.filter((b) => Math.sign((b.min.x + b.max.x) / 2 - 0.5) === side && b.max.z > 1.3)
  assert.ok(high(meshBoxes(s, [s]), 1).length > 0, 'the open stair draws no east handrail at all')
  const grips = high(walled, 1).filter((b) => b.part === 'stair-wall-grip')
  assert.equal(grips.length, 2, 'both wall-mounted grips follow the incline')
  assert.ok(grips.every((b) => b.min.x > 0.83 && b.max.x < 0.9))
  assert.ok(walled.some((b) => b.part === 'stair-wall-brackets' && Math.abs(b.max.x - 1) < 1e-6))
  assert.ok(high(walled, -1).length > 0, 'the west handrail went with the east one')
  // The stringer against the wall survives: the flight's own edge still runs the
  // whole incline out at the tread edge, on the wall's line.
  const stringer = walled.filter((b) => Math.abs((b.min.x + b.max.x) / 2 - 0.945) < 1e-6 && b.max.y - b.min.y > 4)
  assert.ok(stringer.length > 0, 'the stringer against the wall was dropped')
  assert.ok(stringer.every((b) => Math.abs(b.max.x - 1) < 1e-6), 'the stringer meets the wall with no exposed strip')
})

test('the folded stair lift is upright at the lower railing and mirrors with the flight', () => {
  for (const shape of ['straight', 'right180', 'left90']) {
    for (const rot of [0, 1, 2, 3]) {
      const stair = createModule(`stair-${shape}`, 0, 0, -5, 'platform-lift', rot, STAIR_WIDTH_DOUBLE)
      const original = stairGroup(stair, [stair]).g
      assert.equal(original.getObjectByName('stair-folded-lift'), undefined)
      for (const detail of ['stair-tile-joints', 'stair-anti-slip-grooves', 'stair-chevron-stickers']) {
        assert.ok(original.getObjectByName(detail)?.isMesh, detail)
      }
      for (const side of ['left', 'right']) {
        stair.cfg.stairLift = side
        const { g } = stairGroup(stair, [stair])
        const lift = g.getObjectByName('stair-folded-lift')
        assert.equal(lift.parent, g.children[0], 'only the lowest flight carries the lift')
        assert.equal(Math.sign(lift.position.y), side === 'left' ? 1 : -1)
        const platform = lift.getObjectByName('stair-lift-upright-platform')
        assert.ok(platform.geometry.parameters.depth > 0.75 && platform.geometry.parameters.height < 0.04)
      }
    }
  }
})

test('a wall that does not hug the whole flight keeps both handrails', () => {
  const s = stair('s', 0)
  // A wall beside the bottom three cells only, and a wall that stops two courses
  // short of the flight's top: neither is a side the flight can lean on.
  assert.equal(newelReturns(meshBoxes(s, [s], wallColumn(1, [0, 1, 2]))).length, 4)
  assert.equal(newelReturns(meshBoxes(s, [s], wallColumn(1).filter((c) => c.z < -1))).length, 4)
  // A wall on each side, whole length: the flight is railed nowhere, and both
  // stringers are all that is left of its edges.
  const both = [...wallColumn(1), ...wallColumn(-1)]
  assert.equal(newelReturns(meshBoxes(s, [s], both)).length, 0)
})


test('a fence standing on a stair landing stops at the balustrade instead of piercing it', () => {
  // The landing cell's edge carries the flight's newel return and glazing. A panel run
  // to the cell edge used to push its rail, glass and end post through them.
  const railParts = (mod, modules) => {
    const { g, mats } = stairGroup(mod, modules)
    const out = []
    g.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.name) return
      if (o.material !== mats.steel && o.material !== mats.glass) return
      out.push(new THREE.Box3().setFromObject(o, true))
    })
    return out
  }
  const fenceParts = (fence, modules) => {
    const { g } = stairGroup(fence, modules)
    const out = []
    g.traverse((o) => { if (o.isMesh && !o.isInstancedMesh) out.push(new THREE.Box3().setFromObject(o, true)) })
    return out
  }
  const depth = (a, b) => {
    const s = a.clone().intersect(b).getSize(new THREE.Vector3())
    return a.intersectsBox(b) ? Math.min(s.x, s.y, s.z) : 0
  }
  for (const width of [STAIR_WIDTH_NARROW, STAIR_WIDTH_DOUBLE]) {
    for (const rot of [0, 1, 2, 3]) {
      const s = createModule('stair-straight', 10, 10, -5, 's', rot, width)
      assert.ok(s && s.type === 'stair')
      const rails = railParts(s, [s])
      let checked = 0
      for (const [i, f] of stairFlights(s).entries()) {
        for (const p of [f.from, f.to]) {
          const cells = []
          for (const dx of [-1, 0, 1, 2]) for (const dy of [-1, 0, 1, 2]) cells.push([p.x + dx, p.y + dy])
          for (const [x, y] of cells) {
            for (const frot of [0, 1]) {
              const fence = createModule('fence', x, y, p.z, 'f', frot)
              const modules = [s, fence]
              if (placementBlocked([s], fence)) continue
              if (!railLandingAt(modules, x, y, p.z)) continue // only fences standing on a landing lane
              checked++
              for (const part of fenceParts(fence, modules)) {
                for (const rail of rails) {
                  assert.ok(depth(part, rail) < 0.003, `width ${width} rot ${rot}: fence ${frot} at ${x},${y},${p.z} pierces the balustrade by ${depth(part, rail).toFixed(3)} m`)
                }
              }
            }
          }
        }
      }
      assert.ok(checked > 0, `width ${width} rot ${rot}: no landing fence was checked`)
    }
  }
})

test('stair handrails are round stainless steel like the fences beside them', () => {
  const s = stair('s', 0)
  const { g, mats } = stairGroup(s, [s])
  const tubes = []
  g.traverse((o) => { if (o.isMesh && o.geometry.type === 'CylinderGeometry' && o.name === '') tubes.push(o) })
  assert.ok(tubes.length >= 4, 'two inclined rails and four landing leads are round tubes')
  for (const t of tubes) assert.equal(t.material, mats.steel, 'a handrail tube is stainless steel')
  g.traverse((o) => { if (o.isMesh) assert.notEqual(o.material, mats.handrail, 'no black rubber handrail strip remains on a stair') })
})