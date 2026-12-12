// 三角 — the 45° wedge the 方块 tool lays (§4.1, §4.3).
//
// A 半墙 keeps **half a cell in thickness**; a 三角 keeps half a cell **in
// elevation** — the cell cut on a 45° plane, so the piece is a wedge standing on (or
// hanging from) one flat 1 m square in the X-Y plane. The two pieces are the same
// kind of thing: an ordinary solid wall cell wearing the shape it keeps as a tag
// (`tri-upper:w`), so the column lift, the storey slice, `isWallBlock`, the ramp
// carve and the crowd all read it as a wall, while the mesher draws the wedge the tag
// names.
//
// There are two of them, because a cell admits the wedge two ways and turning one
// shape cannot make the other: 三角上 puts the flat square on the **floor** with the
// tip line at `+z`, 三角下 hangs it from the **ceiling** with the tip line at `-z`.
// **R** steps which of the four sides of the cell the full-height face stands on, so
// the pair spans the eight wedges a cell admits.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { buildSolidSet, meshChunk, wedgeSlope } from '../src/render/chunkMesher.ts'
import { finishMapOf } from '../src/sim/finishes.ts'
import { carveRampOpenings, rampThinCells, thinWallCells } from '../src/sim/openings.ts'
import {
  halfWallTag,
  isTriangleShape,
  isWallBlock,
  packKey,
  shapeOf,
  triangleOf,
  triangleSlopeFace,
  triangleTag,
  TRI_SIDES,
} from '../src/sim/types.ts'
import {
  addEquipment,
  addWalls,
  createModule,
  facePresent,
  fillSurface,
  paintFaces,
  thinWallSideMap,
  toState,
  WALL,
} from '../src/build/model.ts'
import { GhostSystem } from '../src/render/scene/systems/GhostSystem.ts'
import { GridSystem } from '../src/render/scene/systems/GridSystem.ts'
import { DeleteTool } from '../src/app/tools/DeleteTool.ts'
import { dominantFace, faceTargets } from '../src/app/tools/geometry/faces.ts'
import { triangleLineCells, triangleRidgeAxis } from '../src/app/tools/geometry/cells.ts'
import { placementPreviewKey, useStore } from '../src/app/store.ts'
import { BlockTool } from '../src/app/tools/BlockTool.ts'

function empty() {
  return toState({ name: 't', seed: 1, cells: [], modules: [], lines: [] })
}

const floor = (x, y, z = 0) => ({ x, y, z, fill: 'solid' })

/* ------------------------------------------------------- the piece itself */

test('a 三角 is a wall that remembers which side of its cell it hugs', () => {
  for (const kind of ['upper', 'lower']) {
    for (const side of TRI_SIDES) {
      const c = { x: 2, y: 2, z: 0, fill: 'solid', tags: [WALL, triangleTag(kind, side)] }
      assert.deepEqual(triangleOf(c), { kind, side }, `${kind}:${side} round-trips`)
      assert.deepEqual(shapeOf(c), { kind: 'triangle', triangle: kind, side })
      assert.ok(isTriangleShape(shapeOf(c)))
      assert.ok(isWallBlock(c), 'a 三角 is a wall to every rule that asks about walls')
    }
  }
  // A plain block, a full wall and a 半墙 are not wedges.
  assert.equal(triangleOf({}), null)
  assert.equal(triangleOf(floor(0, 0)), null)
  assert.equal(triangleOf({ tags: [WALL] }), null)
  assert.equal(triangleOf({ tags: [WALL, halfWallTag('w')] }), null)
  assert.deepEqual(shapeOf({ tags: [WALL, halfWallTag('w')] }), { kind: 'half', side: 'w' })
  // A tag naming a side no tool writes is still a wall — a load never drops one —
  // it simply has no shape to draw, so the mesher falls back to the whole block.
  assert.equal(triangleOf({ tags: ['tri-upper:xx'] }), null)
  assert.equal(shapeOf({ tags: ['tri-upper:xx'] }), null)
  assert.ok(isWallBlock({ tags: ['tri-upper:xx'] }))
})

test('a 三角 is laid like a 半墙: one tagged course, stacked by hand', () => {
  const st = addWalls(empty(), [[2, 2, 0]], null, 1, { kind: 'upper', side: 'n' }).state
  const courses = st.cells.filter((c) => triangleOf(c) !== null)
  assert.equal(courses.length, 1, 'one click lays one course')
  for (const c of courses) {
    assert.ok(c.tags.includes(WALL), 'it is still a 墙-tool wall')
    assert.deepEqual(triangleOf(c), { kind: 'upper', side: 'n' })
  }
  // A full-height 墙-tool run keeps its five-metre storey: the wedge is a shape, not a height.
  const run = addWalls(empty(), [[3, 3, 0]], null, undefined, { kind: 'lower', side: 'w' }).state
  assert.equal(run.cells.length, 5, 'the 墙 tool still lays the whole column')
  assert.equal(run.cells.filter((c) => triangleOf(c) !== null).length, 5, 'every course carries the shape')
})

/* --------------------------------------------------------- how it draws */

/** The outward normal of each cell side, and the two sides the triangular ends face. */
const SIDE_NORMAL = { n: [0, 1, 0], e: [1, 0, 0], s: [0, -1, 0], w: [-1, 0, 0] }
/** A wedge hugging a north or south face is cut across `y`, so its ends look w/e. */
const RIDGE_END = { n: ['w', 'e'], s: ['w', 'e'], e: ['s', 'n'], w: ['s', 'n'] }

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]

/**
 * One 三角 meshed **alone in its cell**, so all five of its faces are drawn, read back
 * as the faces themselves: every triangle's corners, its normal, its area and the
 * finish part it landed in, grouped by the normal that names the face.
 *
 * `cells` is the whole station and the wedge is always the cell at the origin, with the
 * ground under it (or a block over it) handed in by the caller; `finishes` is the
 * per-face paint map, so a test can paint the piece and read back the surface it got.
 */
function meshWedge(kind, side, cells = [floor(0, 0)], finishes = new Map()) {
  const thin = new Map([[packKey(0, 0, 0), { kind: 'triangle', triangle: kind, side }]])
  const chunk = meshChunk(buildSolidSet(cells), finishes, 0, 0, 0, 15, undefined, undefined, cells, thin)
  const tris = []
  for (const part of chunk.parts) {
    for (let i = 0; i < part.indices.length; i += 3) {
      const idx = [part.indices[i], part.indices[i + 1], part.indices[i + 2]]
      const v = idx.map((n) => [part.positions[n * 3], part.positions[n * 3 + 1], part.positions[n * 3 + 2]])
      const n = [part.normals[idx[0] * 3], part.normals[idx[0] * 3 + 1], part.normals[idx[0] * 3 + 2]]
      const geo = cross(sub(v[1], v[0]), sub(v[2], v[0]))
      tris.push({ v, n, geo, area: Math.hypot(...geo) / 2, finish: part.finish })
    }
  }
  const byNormal = new Map()
  for (const t of tris) {
    const key = t.n.map((v) => v.toFixed(3)).join(',')
    const g = byNormal.get(key) ?? { n: t.n, area: 0, tris: [] }
    g.area += t.area
    g.tris.push(t)
    byNormal.set(key, g)
  }
  // The enclosed volume, which is 0.5 m³ for every one of the eight — and only adds
  // up if every face is wound outward (`pushFace` measures the winding, this proves
  // it measured right).
  let volume = 0
  for (const t of tris) volume += dot(t.v[0], cross(t.v[1], t.v[2])) / 6
  const zs = tris.flatMap((t) => t.v.map((p) => p[2]))
  const span = (i) => [Math.min(...tris.flatMap((t) => t.v.map((p) => p[i]))), Math.max(...tris.flatMap((t) => t.v.map((p) => p[i])))]
  return { chunk, tris, byNormal, volume, x: span(0), y: span(1), z: span(2), zs }
}

test('every 三角 meshes as the 45° wedge its tag names, and only that wedge', () => {
  // The tightest reading of the whole feature: five faces, each of them the shape and
  // the direction the tag says. 三角上 stands its base on the floor and slopes up to
  // the hugged side, 三角下 hangs the same square from the ceiling; either way the
  // full-height face is on `side` and the slope falls away from it.
  const signatures = new Set()
  for (const kind of ['upper', 'lower']) {
    const upper = kind === 'upper'
    for (const side of TRI_SIDES) {
      const m = meshWedge(kind, side)
      const tag = `${kind}:${side}`
      // A wedge is half the cell: 0.5 m³, whatever the orientation.
      assert.ok(Math.abs(m.volume - 0.5) < 1e-9, `${tag}: volume ${m.volume}, expected 0.5`)
      assert.equal(m.byNormal.size, 5, `${tag}: a wedge has five faces`)
      // Every triangle is wound so its own corner order agrees with its normal: the
      // one invariant `pushFace` leans on for all eight orientations.
      for (const t of m.tris) {
        assert.ok(dot(t.geo, t.n) > 1e-9, `${tag}: a face is wound against its own normal`)
      }
      // The flat square: the whole cell in the X-Y plane, at the floor for 上 and at
      // the ceiling for 下 — "the X-Y plane is the base", and it is 1 m² of it.
      const base = m.byNormal.get([0, 0, upper ? -1 : 1].map((v) => v.toFixed(3)).join(','))
      assert.ok(base, `${tag}: no flat base in the X-Y plane`)
      assert.ok(Math.abs(base.area - 1) < 1e-9, `${tag}: base area ${base.area}, expected 1`)
      const baseH = upper ? 0 : 1
      for (const t of base.tris) for (const p of t.v) assert.equal(p[2], baseH, `${tag}: the base is not flat at z=${baseH}`)
      assert.deepEqual(m.x, [0, 1], `${tag}: the base does not span the cell in x`)
      assert.deepEqual(m.y, [0, 1], `${tag}: the base does not span the cell in y`)
      // The full-height face, on the side the tag names: a whole square, edge to edge.
      const hugged = m.byNormal.get(SIDE_NORMAL[side].map((v) => v.toFixed(3)).join(','))
      assert.ok(hugged, `${tag}: no face on the side it hugs`)
      assert.ok(Math.abs(hugged.area - 1) < 1e-9, `${tag}: the hugged face is ${hugged.area} m², expected 1`)
      assert.deepEqual(m.z, [0, 1], `${tag}: the piece does not fill the cell's own height`)
      // The slope: 1 m along the ridge by √2 across it, at exactly 45°, leaning away
      // from the hugged side — up for 上, down for 下.
      const slope = [...m.byNormal.values()].filter((f) => Math.abs(f.n[2]) > 1e-6 && Math.abs(f.n[2]) < 1 - 1e-6)
      assert.equal(slope.length, 1, `${tag}: a wedge has exactly one slope`)
      assert.ok(Math.abs(slope[0].area - Math.SQRT2) < 1e-9, `${tag}: slope area ${slope[0].area}, expected √2`)
      // The normals arrive as float32, so an irrational one is only good to ~1e-7.
      assert.ok(Math.abs(Math.abs(slope[0].n[2]) - Math.SQRT1_2) < 1e-6, `${tag}: the slope is not at 45°`)
      assert.equal(Math.sign(slope[0].n[2]), upper ? 1 : -1, `${tag}: the slope faces the wrong way up`)
      const away = SIDE_NORMAL[side].map((v) => -v)
      const horizontal = slope[0].n.slice(0, 2)
      assert.ok(horizontal[0] * away[0] + horizontal[1] * away[1] > 0, `${tag}: the slope does not fall away from the side it hugs`)
      // The two triangular ends, on the two cell faces across the ridge.
      for (const end of RIDGE_END[side]) {
        const f = m.byNormal.get(SIDE_NORMAL[end].map((v) => v.toFixed(3)).join(','))
        assert.ok(f, `${tag}: missing the ${end} triangular end`)
        assert.ok(Math.abs(f.area - 0.5) < 1e-9, `${tag}: the ${end} end is ${f.area} m², expected 0.5`)
        assert.equal(f.tris.length, 1, `${tag}: the ${end} end is not a triangle`)
      }
      // No sixth face, and nothing off the cell's own footprint.
      assert.deepEqual(m.z, [0, 1], `${tag}: the wedge leaves its cell`)
      signatures.add(
        [...m.byNormal.keys()].sort().join(' ') + `|${baseH}`,
      )
    }
  }
  // The eight together are distinct: no two tags draw the same wedge.
  assert.equal(signatures.size, 8, `all eight wedges are distinct (saw ${signatures.size})`)
  // A whole block is more geometry than any one of them.
  const full = meshChunk(buildSolidSet([floor(0, 0)]), new Map(), 0, 0, 0, 15)
  assert.ok(full.triangles > meshWedge('lower', 'e').chunk.triangles, 'a full block is more geometry')
})

test('the 三角 kind and side are part of what a ghost and a chunk key off', () => {
  // R turns the piece without the pending cell moving, so the shape has to be in
  // the preview key or the ghost keeps showing the side the player turned away
  // from (`placementPreviewKey` → `Viewport` → `refreshHover`).
  const st = { ...useStore.getState(), tool: 'block', halfWall: false, triangles: true, triKind: 'upper', wallSnapCycle: 0 }
  const k = (over) => placementPreviewKey({ ...st, ...over })
  assert.notEqual(k({ wallSnapCycle: 0 }), k({ wallSnapCycle: 1 }), 'R rebuilds the ghost')
  assert.notEqual(k({ triKind: 'upper' }), k({ triKind: 'lower' }), 'the two kinds are different pieces')
  assert.notEqual(k({ triangles: true, halfWall: false }), k({ triangles: false, halfWall: true }), 'and a 半墙 is a third')
})

test('plan wedges have triangular caps and paint the vertical diagonal in every rotation', () => {
  for (const side of TRI_SIDES) {
    const shape = { kind: 'triangle', triangle: 'plan', side }
    const cell = { ...floor(0, 0), tags: [WALL, triangleTag('plan', side)] }
    const mesh = meshWedge('plan', side, [cell])
    assert.ok(Math.abs(mesh.volume - 0.5) < 1e-9)
    assert.equal(mesh.byNormal.size, 5)
    for (const z of [-1, 1]) {
      assert.equal(mesh.tris.filter(t => t.n[2] === z).length, 1)
      assert.equal(mesh.tris.find(t => t.n[2] === z).area, 0.5)
    }

    const diagonal = mesh.tris.find(t => t.n[0] !== 0 && t.n[1] !== 0)
    assert.equal(diagonal.n[2], 0)
    const face = dominantFace(diagonal.n)
    assert.equal(face, triangleSlopeFace('plan', side))
    const cells = [cell, floor(diagonal.n[0] > 0 ? 1 : -1, 0)]
    const state = { ...empty(), cells }
    const targets = faceTargets([[0, 0, 0]], face, solidKeys(cells), thinWallSideMap(cells))
    const painted = paintFaces(state, targets, face, 'wall.enamel')
    const reloaded = toState(painted)
    assert.deepEqual(shapeOf(reloaded.cells[0]), shape)
    assert.equal(reloaded.cells[0].finish[face], 'wall.enamel')
    const triangles = meshWedge('plan', side, reloaded.cells, finishMapOf(reloaded.cells)).tris
    const enamel = triangles.filter(t => t.finish === 'wall.enamel')
    assert.equal(enamel.length, 2)
    assert.ok(enamel.every(t => dot(t.n, diagonal.n) > 0.9999))

    const ghost = new GhostSystem({ scene: new THREE.Scene(), thinSides: new Map([[packKey(0, 0, 0), shape]]) })
    ghost.setFaceGhost([[0, 0, 0]], 'top', 0xffffff)
    const cap = ghost.triangularFaceGhost
    const matrix = new THREE.Matrix4()
    cap.getMatrixAt(0, matrix)
    const positions = cap.geometry.getAttribute('position')
    const corners = Array.from({ length: positions.count }, (_, i) => {
      const point = new THREE.Vector3().fromBufferAttribute(positions, i).applyMatrix4(matrix)
      assert.ok(Math.abs(point.z - 1.005) < 1e-6)
      return [point.x, point.y].join(',')
    })
    assert.deepEqual(corners.sort(), mesh.tris.find(t => t.n[2] === 1).v.map(p => p.slice(0, 2).join(',')).sort())
  }
})

/* ------------------------------------------------------- the paint brush */

/** The station's solid keys, the way `facePresent` takes them. */
const solidKeys = (cells) => new Set(cells.filter((c) => c.fill === 'solid').map((c) => `${c.x},${c.y},${c.z}`))

test('a 三角’s slope is a surface to paint, block against it or not', () => {
  // The defect this pins: the slope is a face of the **piece**, so `pushWedge` draws it
  // whether or not the cell it leans to is solid — but the brush asked the cell boundary
  // and refused it. A wedge under a slab (三角上 with a block in the cell above, 三角下
  // with one below) is the ordinary way to build a ramp, and its whole visible surface
  // was untexturable: the stroke fell through to the room's ceiling instead.
  for (const kind of ['upper', 'lower']) {
    const upper = kind === 'upper'
    const slope = triangleSlopeFace(kind, 'w')
    // The wedge at (1,1,1), with a wall on the side it hugs, a block against the face its
    // slope leans to, and one under its base — so every axis-aligned face is covered.
    const wall = { x: 1, y: 1, z: 1, fill: 'solid', tags: [WALL, triangleTag(kind, 'w')] }
    const blocker = { x: 1, y: 1, z: upper ? 2 : 0, fill: 'solid' }
    const base = { x: 1, y: 1, z: upper ? 0 : 2, fill: 'solid' }
    const hugged = { x: 0, y: 1, z: 1, fill: 'solid' }
    const cells = [wall, blocker, base, hugged]
    const solid = solidKeys(cells)
    const thin = thinWallSideMap(cells)
    assert.equal(facePresent(solid, thin, 1, 1, 1, slope), true, `${kind}: the diagonal is a surface to paint`)
    // The exception is the slope, not the rule: the base square, the hugged face and the
    // two ends keep the boundary test exactly as a whole block does.
    assert.equal(facePresent(solid, thin, 1, 1, 1, upper ? 'bottom' : 'top'), false, `${kind}: a covered base is not`)
    assert.equal(facePresent(solid, thin, 1, 1, 1, 'w'), false, `${kind}: nor the face a wall stands against`)
    assert.equal(facePresent(solid, thin, 1, 1, 1, 'e'), true, `${kind}: an open end is`)
    // The answer does not move with the neighbour — the slope was paintable before the
    // block landed there and stays paintable under it, so the piece paints like the
    // surface it draws.
    assert.equal(facePresent(solidKeys([wall, base]), thin, 1, 1, 1, slope), true, `${kind}: nothing against it either way`)
    // And a whole block with a neighbour over it is untouched by the exception.
    const whole = solidKeys([{ x: 3, y: 3, z: 0, fill: 'solid' }, { x: 3, y: 3, z: 1, fill: 'solid' }])
    assert.equal(facePresent(whole, new Map(), 3, 3, 0, 'top'), false, 'a plain block under another is still covered')
  }
})

test('the exposed cap beside a triangular slope accepts material', () => {
  // The mesher keeps this half of the neighboring block's cap, so the brush
  // must not treat the wedge's whole cell as a covering block.
  const wedge = { x: 0, y: 0, z: 0, fill: 'solid', tags: [WALL, triangleTag('upper', 'w')] }
  const above = floor(0, 0, 1)
  const state = toState({ name: 't', seed: 1, cells: [wedge, above], modules: [], lines: [] })
  const solid = solidKeys(state.cells)
  const thin = thinWallSideMap(state.cells)
  assert.equal(facePresent(solid, thin, 0, 0, 1, 'bottom'), true, 'the upper wedge tip leaves the underside cap exposed')

  const targets = faceTargets([[0, 0, 1]], 'bottom', solid, thin)
  assert.deepEqual(targets, [[0, 0, 1]], 'the pointer target list includes the visible cap')
  const painted = paintFaces(state, targets, 'bottom', 'wall.enamel')
  assert.equal(painted.cells.find((c) => c.x === 0 && c.y === 0 && c.z === 1).finish.bottom, 'wall.enamel')

  const coveringWedge = { ...wedge, tags: [WALL, triangleTag('lower', 'w')] }
  const coveredThin = thinWallSideMap([coveringWedge, above])
  assert.equal(facePresent(solidKeys([coveringWedge, above]), coveredThin, 0, 0, 1, 'bottom'), false,
    'a lower wedge presents its flat base against the same cap')
})

test('painting a wedge’s diagonal colours the slope the mesher draws', () => {
  // The promise the brush makes: paint the surface, see the surface change. The whole
  // loop is the app's — `faceTargets` is the list the viewport's press hands `paintFaces`
  // — and it used to come back **empty** for a wedge with a block against it, so the
  // stroke painted nothing. The slot the stroke lands in is the cell's own
  // (`triangleSlopeFace`), which is the face the pointer reads off the 45° normal.
  const SQ = Math.SQRT1_2
  for (const kind of ['upper', 'lower']) {
    const upper = kind === 'upper'
    const cells = [
      { x: 0, y: 0, z: 0, fill: 'solid', tags: [WALL, triangleTag(kind, 'w')] },
      { x: 0, y: 0, z: upper ? 1 : -1, fill: 'solid' },
    ]
    const state = toState({ name: 't', seed: 1, cells, modules: [], lines: [] })
    const face = triangleSlopeFace(kind, 'w')
    const thin = thinWallSideMap(state.cells)
    const targets = faceTargets([[0, 0, 0]], face, solidKeys(state.cells), thin)
    assert.deepEqual(targets, [[0, 0, 0]], `${kind}: the brush’s own target list offers the diagonal`)

    const painted = paintFaces(state, targets, face, 'wall.enamel')
    assert.equal(painted.cells.find((c) => c.x === 0 && c.y === 0 && c.z === 0).finish[face], 'wall.enamel')
    const m = meshWedge(kind, 'w', painted.cells, finishMapOf(painted.cells))
    // One quad came out in the painted finish — the slope, and nothing else of the piece.
    const enamel = m.chunk.parts.find((p) => p.finish === 'wall.enamel')
    assert.ok(enamel, `${kind}: the painted face is its own part`)
    assert.equal(enamel.positions.length / 3, 4, `${kind}: one quad was painted`)
    let area = 0
    for (let i = 0; i < enamel.normals.length; i += 3) {
      assert.ok(Math.abs(Math.abs(enamel.normals[i + 2]) - SQ) < 1e-6, `${kind}: the painted surface is at 45°`)
    }
    for (let i = 0; i < enamel.indices.length; i += 3) {
      const idx = [enamel.indices[i], enamel.indices[i + 1], enamel.indices[i + 2]]
      const v = idx.map((n) => [enamel.positions[n * 3], enamel.positions[n * 3 + 1], enamel.positions[n * 3 + 2]])
      area += Math.hypot(...cross(sub(v[1], v[0]), sub(v[2], v[0]))) / 2
    }
    assert.ok(Math.abs(area - Math.SQRT2) < 1e-6, `${kind}: 1 × √2 m of diagonal`)
    // Painting one face is not a repaint of the piece: the rest keeps its own finishes.
    assert.ok(
      m.chunk.parts.some((p) => p.finish !== 'wall.enamel' && p.indices.length > 0),
      `${kind}: the other faces keep their own finishes`,
    )
  }
})

test('the paint ghost sits on the diagonal, not on the cell’s ceiling', () => {
  // The second half of the report: the brush's preview floated a metre above the surface
  // it promised, because an axis-aligned face lives on the cell boundary and the slope is
  // the one that does not. It goes on the sawn plane instead (`wedgeSlope`, the frame the
  // mesher writes the diagonal in), 1 m along the ridge and √2 across the fall.
  const SQ = Math.SQRT1_2
  const ghostOf = (face, thin = new Map()) => {
    const scene = new THREE.Scene()
    const sys = new GhostSystem({ scene, thinSides: thin })
    sys.setFaceGhost([[1, 1, 1]], face, 0xffffff)
    const m = new THREE.Matrix4()
    sys.faceGhost.getMatrixAt(0, m)
    return {
      pos: new THREE.Vector3().setFromMatrixPosition(m),
      x: new THREE.Vector3(m.elements[0], m.elements[1], m.elements[2]),
      y: new THREE.Vector3(m.elements[4], m.elements[5], m.elements[6]),
      z: new THREE.Vector3(m.elements[8], m.elements[9], m.elements[10]),
      centre: new THREE.Vector3(1.5, 1.5, 1.5),
    }
  }
  for (const triangle of ['upper', 'lower']) {
    // The slope leans up and away from the hugged (west) face for 上, down for 下.
    const n = new THREE.Vector3(SQ, 0, (triangle === 'upper' ? 1 : -1) * SQ)
    const thin = new Map([[packKey(1, 1, 1), { kind: 'triangle', triangle, side: 'w' }]])
    const g = ghostOf(triangleSlopeFace(triangle, 'w'), thin)
    assert.ok(g.z.clone().sub(n).length() < 1e-6, `${triangle}: the quad is turned to the slope's own normal`)
    const rel = g.pos.clone().sub(g.centre)
    assert.ok(rel.dot(n) > 0 && rel.dot(n) < 0.01, `${triangle}: a hair proud of the plane the cell centre is on`)
    assert.ok(rel.clone().sub(n.clone().multiplyScalar(rel.dot(n))).length() < 1e-6, `${triangle}: and not slid off it`)
    assert.ok(Math.abs(g.y.length() - 1) < 1e-6, `${triangle}: 1 m along the ridge`)
    assert.ok(Math.abs(g.x.length() - Math.SQRT2) < 1e-6, `${triangle}: √2 across the fall`)
    assert.ok(Math.abs(g.x.dot(g.z)) < 1e-6 && Math.abs(g.y.dot(g.z)) < 1e-6, `${triangle}: and flat on the slope`)
    // It is nowhere near the boundary plane it used to be drawn on: the cell's ceiling
    // for 上, its floor for 下.
    const boundary = triangle === 'upper' ? 2.005 : 0.995
    assert.ok(Math.abs(g.pos.z - boundary) > 0.4, `${triangle}: not the boundary quad`)
  }
  // An ordinary block's top face is still a boundary quad, a hair proud of the ceiling.
  const flat = ghostOf('top')
  assert.ok(Math.abs(flat.pos.x - 1.5) < 1e-6 && Math.abs(flat.pos.y - 1.5) < 1e-6, 'xy on the cell centre')
  assert.ok(Math.abs(flat.pos.z - 2.005) < 1e-6, 'z on the cell ceiling, 5 mm proud')
  assert.ok(Math.abs(flat.z.z - 1) < 1e-6 && Math.abs(flat.x.length() - 1) < 1e-6, 'unturned and unscaled')
})

test('every wedge’s slope frame is right-handed, whichever side it hugs', () => {
  // The quiet half of the ghost fix: `along` has to be *turned* from the normal rather
  // than read off the frame, because the fall and the normal swap handedness between 上
  // and 下. A left-handed basis still looks like three plausible axes, and
  // `Matrix4.makeBasis` then palms the quad through the slope it was meant to lie on —
  // so this is pinned as a frame rule for all eight pieces rather than per camera test.
  for (const kind of ['upper', 'lower']) {
    for (const side of TRI_SIDES) {
      const { normal, along, ridge } = wedgeSlope(kind, side)
      const cross = [
        along[1] * ridge[2] - along[2] * ridge[1],
        along[2] * ridge[0] - along[0] * ridge[2],
        along[0] * ridge[1] - along[1] * ridge[0],
      ]
      const dot = along[0] * normal[0] + along[1] * normal[1] + along[2] * normal[2]
      for (let i = 0; i < 3; i++) {
        assert.ok(Math.abs(cross[i] - normal[i]) < 1e-9, `${kind}:${side}: along × ridge is not the slope's normal`)
      }
      assert.ok(Math.abs(dot) < 1e-9, `${kind}:${side}: the fall is not square to the normal`)
      // The slope is a 45° plane, so the normal's vertical part is 1/√2 for every piece.
      assert.ok(Math.abs(Math.abs(normal[2]) - Math.SQRT1_2) < 1e-9, `${kind}:${side}: not a 45° slope`)
      assert.ok(Math.abs(Math.hypot(...ridge) - 1) < 1e-9, `${kind}:${side}: the ridge is not a metre`)
    }
  }
})

/* ------------------------------------------------------- the tool's click */

/** A ToolContext with the scene stubbed out to a recorder. */
function ctxFor() {
  const ghosts = []
  const scene = {
    setGhost: (cells, mode, module, thin) => ghosts.push({ cells, mode, thin }),
    setCursor: () => {},
    setModulePreview: () => {},
    setFencePreview: () => {},
    setCollisionHighlight: () => {},
  }
  const ref = (v = null) => ({ current: v })
  return {
    ghosts,
    tool: new BlockTool({
      scene: () => scene,
      pick: () => null,
      pickModule: () => null,
      facing: () => undefined,
      solids: () => new Set(useStore.getState().station.cells.map((c) => `${c.x},${c.y},${c.z}`)),
      thins: () => new Map(),
      hover: ref(),
      drag: ref(),
      paint: ref(),
      zoneDrag: ref(),
      facilityDrag: ref(),
      showMeasure: () => {},
      clearMeasure: () => {},
    }),
  }
}

/** A floor patch, and the store left holding it in a 三角 mode. */
function station(kind, cycle) {
  const cells = []
  for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) cells.push(floor(x, y))
  useStore.setState({
    tool: 'block',
    halfWall: false,
    triangles: true,
    triKind: kind,
    autoWalls: false,
    wallSnapCycle: cycle,
    past: [],
    future: [],
    station: toState({ name: 't', seed: 1, cells, modules: [], lines: [] }),
  })
}

/** One pointer event; the pick is the cell the pointer is over. */
function press(cell, solid) {
  return {
    clientX: 0,
    clientY: 0,
    button: 0,
    buttons: 1,
    shiftKey: false,
    hit: { cell, place: [cell[0], cell[1], cell[2] + 1], solid, point: [cell[0] + 0.5, cell[1] + 0.5] },
    preventDefault: () => {},
  }
}

test('the add ghost of a 三角 is the whole wedge, indexed like every other chunk mesh', () => {
  // The defect this pins: `buildShapeGhost` copied a `ChunkPart`'s position / normal /
  // colour attributes into its own `BufferGeometry` and never copied the **index**.
  // A part is an indexed mesh whose vertex list holds each face's own corners — a
  // wedge's five faces are 10 vertices for 6 triangles — so the renderer read the list
  // as a plain triangle soup: it drew a couple of faces, welded unrelated ones together
  // and dropped the last vertex. Three of the five faces were gone, which is what the
  // report called missing faces.
  const side = 'w'
  const shape = { kind: 'triangle', triangle: 'upper', side }
  const thin = new Map([[packKey(0, 0, 1), shape]])
  const sys = new GhostSystem({ scene: new THREE.Scene(), thinSides: thin, solid: new Set(), slopeCuts: new Map(), finishes: new Map() })
  // Previewed in mid-air, so no neighbour culls a face: the ghost must be the closed
  // piece — five faces, 0.5 m³ by the divergence theorem, every triangle wound outward.
  sys.setGhost([[0, 0, 1]], 'add', undefined, thin)
  const tris = []
  const meshes = sys.ghostGroup.children
  assert.ok(meshes.length > 0, 'the ghost drew something')
  for (const mesh of meshes) {
    const idx = mesh.geometry.getIndex()
    assert.ok(idx, 'the ghost geometry carries the part index — without it three of five faces vanish')
    const pos = mesh.geometry.getAttribute('position')
    const nor = mesh.geometry.getAttribute('normal')
    assert.ok(Math.max(...idx.array) < pos.count, 'the index stays inside the vertex list')
    for (let i = 0; i < idx.count; i += 3) {
      const v = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)].map((n) => [pos.getX(n), pos.getY(n), pos.getZ(n)])
      const a = idx.getX(i)
      tris.push({ v, geo: cross(sub(v[1], v[0]), sub(v[2], v[0])), n: [nor.getX(a), nor.getY(a), nor.getZ(a)] })
    }
  }
  let volume = 0
  const normals = new Set()
  for (const t of tris) {
    volume += dot(t.v[0], cross(t.v[1], t.v[2])) / 6
    assert.ok(dot(t.geo, t.n) > 1e-9, 'every ghost face is wound outward')
    normals.add(t.n.map((x) => x.toFixed(3)).join(','))
  }
  assert.ok(Math.abs(volume - 0.5) < 1e-6, `the ghost is the whole 0.5 m³ wedge, got ${volume}`)
  assert.equal(normals.size, 5, `five faces, got ${normals.size}`)
  assert.equal(tris.length, 8, 'six triangles of the closed piece, as the mesher emits them')
})

test('a 三角 hover ghost does not turn as the pointer moves inside one cell', () => {
  // The second half of the report: the piece changed as the mouse moved with no key
  // pressed. `wallSnap` used the pointer's quadrant to order the candidate list, and
  // everything downstream reads that order — `triangleSideDirs` ranks by membership
  // and keeps the clockwise order on a tie, so moving the pointer across the cell's
  // diagonal re-sorted four equally-open sides and re-aimed the wedge. The list is now
  // a pure function of the geometry: the only thing that turns the piece is **R**.
  const cell = [1, 1, 0]
  const place = [1, 1, 1]
  const steps = [0.15, 0.35, 0.5, 0.65, 0.85]
  for (const triKind of ['upper', 'lower']) {
    for (let cycle = 0; cycle < 4; cycle++) {
      station(triKind, cycle)
      const seen = new Set()
      for (const px of steps) {
        for (const py of steps) {
          const { tool, ghosts } = ctxFor()
          ghosts.length = 0
          tool.onMove({
            clientX: 0,
            clientY: 0,
            button: 0,
            buttons: 0,
            shiftKey: false,
            hit: { cell, place, solid: true, normal: [0, 0, 1], point: [1 + px, 1 + py, 1] },
            preventDefault: () => {},
          })
          const drawn = [...(ghosts[0]?.thin?.values() ?? [])][0]
          assert.deepEqual(drawn, { kind: 'triangle', triangle: triKind, side: drawn.side }, 'the ghost is the wedge mode')
          seen.add(drawn.side)
        }
      }
      assert.equal(seen.size, 1, `${triKind} cycle ${cycle}: one side per cell, saw ${[...seen].join(', ')}`)
    }
  }
})

test('a 三角 click lays the tagged wedge its ghost previewed', () => {
  // The same contract the 半墙 click had to earn: the piece that lands is the piece
  // the ghost drew, and it lands as its own shape rather than as a whole block.
  const seen = new Set()
  for (const kind of ['upper', 'lower', 'plan']) {
    for (let cycle = 0; cycle < 4; cycle++) {
      station(kind, cycle)
      const { tool, ghosts } = ctxFor()
      tool.onDown(press([1, 1, 0], true))
      tool.onUp(press([1, 1, 0], true))

      const st = useStore.getState().station
      assert.equal(st.cells.length, 17, `${kind} ${cycle}: exactly one course was added`)
      const course = st.cells.find((c) => c.x === 1 && c.y === 1 && c.z === 1)
      assert.ok(course, `${kind} ${cycle}: nothing was laid`)
      assert.deepEqual(triangleOf(course), { kind, side: triangleOf(course).side }, `${kind} ${cycle}: it is a 三角`)
      assert.ok(TRI_SIDES.includes(triangleOf(course).side), `${kind} ${cycle}: the side is one of the four`)
      assert.ok(course.tags.includes(WALL))
      // The floor under it is untouched — a cut block stands on its floor like any
      // other course.
      assert.deepEqual(st.cells.find((c) => c.x === 1 && c.y === 1 && c.z === 0), { x: 1, y: 1, z: 0, fill: 'solid' })
      // The ghost promised the same shape, and the shape map the mesher reads
      // agrees with both.
      const preview = ghosts[0]
      assert.deepEqual(preview.thin.get(packKey(1, 1, 1)), shapeOf(course), `${kind} ${cycle}: the ghost showed another shape`)
      assert.deepEqual(thinWallSideMap(st.cells, st.modules).get('1,1,1'), shapeOf(course))
      seen.add(triangleTag(kind, triangleOf(course).side))
    }
  }
  // R really does walk the cell: four steps reach all four sides of each kind.
  assert.equal(seen.size, 12, `the tool lays all twelve wedges, saw ${seen.size}`)
})

test('the 方块 tool carries the 三角 mode as one tile with a three-way shape toggle', () => {
  // The 结构 folder's three cut tiles (薄墙 / 薄墙角 / 三角块) each arm one piece
  // through `setCutMode`. Wedge shape is cycled by `toggleTriKind` (bound
  // to the action-row tile and Tab) and preserved across re-selecting the 三角块 tile.
  useStore.setState({ tool: 'block', halfWall: false, triangles: false, triKind: 'upper', autoWalls: false, wallSnapCycle: 0 })
  const st = () => useStore.getState()
  st().setCutMode('half')
  assert.equal(st().halfWall, true, '半墙 is armed on its own tile')
  assert.equal(st().triangles, false)
  assert.equal(st().autoWalls, false, 'a cut mode holds the generated ring off')
  assert.equal(st().wallSnapCycle, 0, 'the side cycle starts fresh with the mode')
  st().setCutMode('triangle')
  assert.equal(st().triangles, true, 'then 三角块')
  assert.equal(st().halfWall, false, 'the two cut modes are exclusive')
  assert.equal(st().triKind, 'upper')
  assert.equal(st().autoWalls, false)
  st().toggleTriKind()
  assert.equal(st().triangles, true, 'toggle flips to 下三角块 without disarming')
  assert.equal(st().triKind, 'lower')
  st().setCutMode('half')
  st().setCutMode('triangle')
  assert.equal(st().triKind, 'lower', 're-arming 三角块 preserves the last toggled kind')
  st().toggleTriKind()
  assert.equal(st().triKind, 'plan')
  st().toggleTriKind()
  assert.equal(st().triKind, 'upper', 'cycle returns to 上三角块')
  st().setCutMode(null)
  assert.equal(st().triangles, false, 'and off')
  assert.equal(st().halfWall, false)
  assert.equal(st().autoWalls, false, 'leaving a cut mode does not raise the ring')
  // The ring is refused while either cut mode owns the tool, and with no cut mode on
  // it is the tile (and Shift+Tab) that opens it.
  st().setTriangles(true)
  st().setAutoWalls(true)
  assert.equal(st().autoWalls, false, 'the ring is refused while 三角 owns the tool')
  st().setHalfWall(true)
  assert.equal(st().triangles, false, 'turning 半墙 on turns 三角 off')
  st().setHalfWall(false)
  assert.equal(st().autoWalls, false)
  st().setAutoWalls(true)
  assert.equal(st().autoWalls, true, 'with no cut mode on, the ring opens')
  st().setAutoWalls(false)
  // Both the mode and the side **R** stepped to change what the hover ghost is, so
  // both have to be in the one key the viewport subscribes to.
  useStore.setState({ tool: 'select', halfWall: false, triangles: false, autoWalls: false, wallSnapCycle: 0 })
})

test('R walks the sides through the geometry first, then the rest', () => {
  // A wedge dropped against an open edge stands its full-height face there with no
  // key pressed, the way a 半墙 hugs a patch edge — the tool reads the geometry, the
  // player does not have to turn the piece first. Four steps reach all four sides, in
  // the cycle's own order rather than by jumping between two.
  const sides = []
  for (let cycle = 0; cycle < 4; cycle++) {
    station('lower', cycle)
    const { tool } = ctxFor()
    tool.onDown(press([1, 1, 0], true))
    tool.onUp(press([1, 1, 0], true))
    const c = useStore.getState().station.cells.find((x) => x.x === 1 && x.y === 1 && x.z === 1)
    sides.push(triangleOf(c).side)
  }
  assert.equal(new Set(sides).size, 4, `four steps, four sides (saw ${sides.join(', ')})`)
})

/* ----------------------------------------------------------- the sim sees it */

test('a ramp keeps a 三角 instead of carving it or re-cutting it', () => {
  // A 三角 is a block the player laid, so it is a wall to the ramp: the carve skips
  // it, and `rampThinCells` leaves its shape alone rather than re-deriving a 半墙
  // over a wedge the player chose.
  const cells = []
  for (let x = 0; x < 3; x++) {
    for (let y = 0; y < 5; y++) {
      cells.push(x === 2 ? { x, y, z: 0, fill: 'solid', tags: [WALL, triangleTag('lower', 'n')] } : floor(x, y))
    }
  }
  const stair = createModule('stair-straight', 1, 4, -2, 's', 2, 1.6)
  assert.ok(stair)
  carveRampOpenings(cells, [stair])
  const kept = cells.find((c) => c.x === 2 && c.y === 2 && c.z === 0)
  assert.ok(kept, 'the 三角 beside the run survives the carve')
  assert.deepEqual(triangleOf(kept), { kind: 'lower', side: 'n' }, 'and is still the side it hugged')
  assert.ok(!rampThinCells(cells, [stair]).some((t) => t.x === 2), 'a 三角 is not thinned a second time')
  // The tag is the whole difference: the same cell without it is thinned.
  const plain = cells.map((c) => (c.x === 2 ? { ...c, tags: [WALL] } : c))
  assert.ok(rampThinCells(plain, [stair]).some((t) => t.x === 2), 'an ordinary wall there is thinned')
})

test('a 三角 survives a stair placed beside it, shape and all', () => {
  // The app-level half of the same promise: the piece the player laid is one of the
  // wall courses a 1.6 m stair runs against, and the run must not rewrite it.
  const cells = []
  for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) cells.push(floor(x, y))
  cells.push({ x: 2, y: 4, z: 1, fill: 'solid', tags: [WALL, triangleTag('upper', 's')] })
  const before = toState({ name: 't', seed: 1, cells, modules: [], lines: [] })
  const stair = createModule('stair-straight', 1, 4, 0, 's', 2, 1.6)
  assert.ok(stair)
  const after = addEquipment(before, stair)
  const kept = after.cells.find((c) => c.x === 2 && c.y === 4 && c.z === 1)
  assert.ok(kept, 'the 三角 is still there')
  assert.deepEqual(triangleOf(kept), { kind: 'upper', side: 's' })
  assert.deepEqual(
    thinWallCells(after.cells, after.modules).find((t) => t.x === 2 && t.y === 4 && t.z === 1),
    { x: 2, y: 4, z: 1, shape: { kind: 'triangle', triangle: 'upper', side: 's' } },
    'and the mesher still draws it as that wedge',
  )
})

/* ------------------------------------------------- the drag line (ridge) */

test('a 三角 drag line travels its ridge, never across its cut', () => {
  // A dragged run of wedges must join slope to slope as one smooth surface: a
  // wedge hugging e/w is cut across x, so its ends face s/n and the run goes
  // north–south; one hugging n/s goes east–west. The off-axis extent of the
  // drag is dropped, so the line can never step the run.
  assert.equal(triangleRidgeAxis('w'), 'y')
  assert.equal(triangleRidgeAxis('e'), 'y')
  assert.equal(triangleRidgeAxis('n'), 'x')
  assert.equal(triangleRidgeAxis('s'), 'x')
  assert.deepEqual(triangleLineCells([2, 2, 1], [5, 4, 1], 1, 'w'), [[2, 2, 1], [2, 3, 1], [2, 4, 1]])
  assert.deepEqual(triangleLineCells([2, 2, 1], [5, 4, 1], 1, 'e'), [[2, 2, 1], [2, 3, 1], [2, 4, 1]])
  assert.deepEqual(triangleLineCells([2, 2, 1], [5, 4, 1], 1, 'n'), [[2, 2, 1], [3, 2, 1], [4, 2, 1], [5, 2, 1]])
  assert.deepEqual(triangleLineCells([2, 2, 1], [5, 4, 1], 1, 's'), [[2, 2, 1], [3, 2, 1], [4, 2, 1], [5, 2, 1]])
  // Backwards too, and a tap stays one wedge.
  assert.deepEqual(triangleLineCells([2, 4, 1], [2, 2, 1], 1, 'w'), [[2, 2, 1], [2, 3, 1], [2, 4, 1]])
  assert.deepEqual(triangleLineCells([5, 2, 1], [2, 2, 1], 1, 'n'), [[2, 2, 1], [3, 2, 1], [4, 2, 1], [5, 2, 1]])
  assert.deepEqual(triangleLineCells([1, 1, 0], [1, 1, 0], 0, 'w'), [[1, 1, 0]])
})

test('a 三角 line lays one shape on every cell, so the slopes join smooth', () => {
  // The release lays the ridge line with the press's own side on each course —
  // the same side the ghost drew — so a dragged run is one ramp, not a row of
  // steps. The delete tool can remove the resulting courses individually or by area.
  const st = addWalls(empty(), [[0, 0, 1], [0, 1, 1], [0, 2, 1]], null, 1, { kind: 'upper', side: 'w' }).state
  for (const y of [0, 1, 2]) {
    const c = st.cells.find((c) => c.x === 0 && c.y === y && c.z === 1)
    assert.ok(c, `course at y=${y} was laid`)
    assert.deepEqual(triangleOf(c), { kind: 'upper', side: 'w' })
  }
})

/* ------------------------------------ the connection surface stays drawn */

/** Every drawn triangle, with its normal and area. */
function meshFaces(cells, thin) {
  const chunk = meshChunk(buildSolidSet(cells), finishMapOf(cells), 0, 0, 0, 15, undefined, undefined, cells, thin)
  const out = []
  for (const part of chunk.parts) {
    for (let i = 0; i < part.indices.length; i += 3) {
      const idx = [part.indices[i], part.indices[i + 1], part.indices[i + 2]]
      const v = idx.map((n) => [part.positions[n * 3], part.positions[n * 3 + 1], part.positions[n * 3 + 2]])
      const n = [part.normals[idx[0] * 3], part.normals[idx[0] * 3 + 1], part.normals[idx[0] * 3 + 2]]
      const a = v[1].map((c, j) => c - v[0][j])
      const b = v[2].map((c, j) => c - v[0][j])
      const area = Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) / 2
      out.push({ v, n, area })
    }
  }
  return out
}

/** Total area of faces pointing `n` whose corners all sit on the plane `axis = at`. */
function areaOn(faces, n, axis, at) {
  const ai = axis === 'x' ? 0 : axis === 'y' ? 1 : 2
  let area = 0
  for (const f of faces) {
    if (Math.abs(f.n[0] - n[0]) > 1e-6 || Math.abs(f.n[1] - n[1]) > 1e-6 || Math.abs(f.n[2] - n[2]) > 1e-6) continue
    if (!f.v.every((p) => Math.abs(p[ai] - at) < 1e-6)) continue
    area += f.area
  }
  return area
}

test('a full block beside a 三角 keeps the face the wedge leaves open', () => {
  // The black hole in the report: a full block culled the side a neighbouring
  // wedge only half covers, and the wedge has no square of its own to hide
  // behind — so the seam showed the void. The neighbour now draws its side
  // wherever the wedge is a thin edge or a triangular end.
  const wedge = { x: 0, y: 0, z: 0, fill: 'solid', tags: [WALL, triangleTag('upper', 'w')] }
  // Thin edge: the wedge falls to nothing at x=1, so the block's west face is whole.
  {
    const block = { x: 1, y: 0, z: 0, fill: 'solid' }
    const faces = meshFaces([wedge, block], new Map([[packKey(0, 0, 0), { kind: 'triangle', triangle: 'upper', side: 'w' }]]))
    assert.ok(Math.abs(areaOn(faces, [-1, 0, 0], 'x', 1) - 1) < 1e-6, 'the thin-edge neighbour draws its whole side')
  }
  // Triangular end: the block's south face above the slope is still a square.
  {
    const block = { x: 0, y: 1, z: 0, fill: 'solid' }
    const faces = meshFaces([wedge, block], new Map([[packKey(0, 0, 0), { kind: 'triangle', triangle: 'upper', side: 'w' }]]))
    assert.ok(Math.abs(areaOn(faces, [0, -1, 0], 'y', 1) - 1) < 1e-6, 'the end neighbour draws its whole side too')
  }
  // Full contact stays shut: a wedge hugging the block shares the whole square,
  // so neither side draws the seam.
  {
    const hugged = { x: 1, y: 0, z: 0, fill: 'solid', tags: [WALL, triangleTag('upper', 'w')] }
    const block = { x: 0, y: 0, z: 0, fill: 'solid' }
    const faces = meshFaces([block, hugged], new Map([[packKey(1, 0, 0), { kind: 'triangle', triangle: 'upper', side: 'w' }]]))
    assert.ok(areaOn(faces, [1, 0, 0], 'x', 1) < 1e-6, 'no east face where the wedge hugs')
    assert.ok(areaOn(faces, [-1, 0, 0], 'x', 1) < 1e-6, 'and no west face back')
  }
})

test('a ridge run of 三角 joins with no faces between its wedges', () => {
  // The other half of the seam: two wedges continuing one ridge share one
  // triangular end, so both drop it — drawing both would z-fight, drawing
  // neither leaves the run smooth. The outer ends stay.
  const a = { x: 0, y: 0, z: 0, fill: 'solid', tags: [WALL, triangleTag('upper', 'w')] }
  const b = { x: 0, y: 1, z: 0, fill: 'solid', tags: [WALL, triangleTag('upper', 'w')] }
  const thin = new Map([
    [packKey(0, 0, 0), { kind: 'triangle', triangle: 'upper', side: 'w' }],
    [packKey(0, 1, 0), { kind: 'triangle', triangle: 'upper', side: 'w' }],
  ])
  const faces = meshFaces([a, b], thin)
  assert.ok(areaOn(faces, [0, 1, 0], 'y', 1) < 1e-6, 'no north face inside the run')
  assert.ok(areaOn(faces, [0, -1, 0], 'y', 1) < 1e-6, 'and no south face back')
  assert.ok(Math.abs(areaOn(faces, [0, -1, 0], 'y', 0) - 0.5) < 1e-6, 'the outer south end stays')
  assert.ok(Math.abs(areaOn(faces, [0, 1, 0], 'y', 2) - 0.5) < 1e-6, 'and the outer north end stays')
})


test('cut directions are absolute across neighbour faces and run axes', async () => {
  const { cutShapeFor } = await import('../src/app/tools/geometry/walls.ts')
  for (const halfWall of [true, false]) for (const [cycle, side] of ['n', 'e', 's', 'w'].entries()) {
    for (const open of [[], ['w'], ['e', 's'], ['s', 'n', 'w', 'e']]) {
      for (const line of [[[0,0,1]], [[0,0,1],[0,1,1]]]) {
        assert.equal(cutShapeFor(line, open, {halfWall, triangles: !halfWall, triKind: 'upper', wallSnapCycle: cycle}).side, side)
      }
    }
  }
})

test('half-wall long drag previews and commits a single direction-locked course', () => {
  for (let cycle = 0; cycle < 4; cycle++) {
    station('upper', cycle)
    useStore.setState({halfWall: true, triangles: false})
    const { tool, ghosts } = ctxFor()
    tool.onDown(press([0,0,0], true))
    tool.ctx.drag.current.downTime = -10000
    const event = {...press([3,2,0], true), clientX: 80, clientY: 60}
    tool.onMove(event)
    tool.multiPlace.flushPreview()
    const preview = ghosts.at(-1).cells
    assert.equal(preview.length, cycle % 2 === 0 ? 4 : 3)
    assert.equal(useStore.getState().past.length, 0)
    tool.onUp(event)
    const placed = useStore.getState().station.cells.filter(c => shapeOf(c)?.kind === 'half')
    assert.deepEqual(placed.map(c => [c.x,c.y,c.z]), preview)
    assert.ok(placed.every(c => shapeOf(c).side === ['n','e','s','w'][cycle]))
    assert.equal(useStore.getState().past.length, 1)
  }
})

test('Tianhe floor under a half wall retains its top face in every direction', () => {
  for (const side of ['n','e','s','w']) {
    const cells = [floor(5,-76,-10), {...floor(5,-76,-9), tags: ['wall', halfWallTag(side)]}]
    const thin = new Map([[packKey(5,-76,-9), {kind: 'half', side}]])
    const chunk = meshChunk(buildSolidSet(cells), new Map(), 0,-80,-16,-6, undefined, undefined, cells, thin)
    let top = 0
    for (const part of chunk.parts) for (let i=0; i<part.positions.length; i+=3) {
      if (part.normals[i+2] > .99 && Math.abs(part.positions[i+2]+9)<1e-5) top++
    }
    assert.ok(top >= 4, `floor cap survives under ${side} panel`)
  }
})


test('half-wall corner positions round-trip and mesh as quarter cells', () => {
  const expected = [[0, 0.5, 0.5, 1], [0.5, 1, 0.5, 1], [0.5, 1, 0, 0.5], [0, 0.5, 0, 0.5]]
  for (const [i, side] of TRI_SIDES.entries()) {
    const result = addWalls(empty(), [[0, 0, 0]], null, 1, null, side)
    const cell = result.state.cells[0]
    assert.deepEqual(shapeOf(cell), { kind: 'corner', side })
    const thin = new Map([[packKey(0, 0, 0), shapeOf(cell)]])
    const chunk = meshChunk(buildSolidSet([cell]), new Map(), 0, 0, 0, 15, undefined, undefined, [cell], thin)
    const positions = chunk.parts.flatMap(p => Array.from(p.positions))
    const xs = positions.filter((_, j) => j % 3 === 0)
    const ys = positions.filter((_, j) => j % 3 === 1)
    assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], expected[i])
  }
  const st = useStore.getState()
  st.setCutMode('corner')
  assert.equal(useStore.getState().halfCorner, true)
  useStore.getState().setCutMode(null)
})


test('corner paint preview fits every face in all four positions', () => {
  for (const side of TRI_SIDES) for (const face of ['n', 'e', 's', 'w', 'top', 'bottom']) {
    const scene = new THREE.Scene()
    const sys = new GhostSystem({ scene, thinSides: new Map([[packKey(0, 0, 0), { kind: 'corner', side }]]) })
    sys.setFaceGhost([[0, 0, 0]], face, 0xffffff)
    const matrix = new THREE.Matrix4()
    sys.faceGhost.getMatrixAt(0, matrix)
    const points = [[-0.5,-0.5,0],[-0.5,0.5,0],[0.5,-0.5,0],[0.5,0.5,0]].map(p => new THREE.Vector3(...p).applyMatrix4(matrix))
    const extent = axis => Math.max(...points.map(p => p[axis])) - Math.min(...points.map(p => p[axis]))
    const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${side} ${face}: expected ${expected}, got ${actual}`)
    near(extent('x'), face === 'e' || face === 'w' ? 0 : 0.5)
    near(extent('y'), face === 'n' || face === 's' ? 0 : 0.5)
    near(extent('z'), face === 'top' || face === 'bottom' ? 0 : 1)
  }
})


test('corner click previews and commits the same position without editing during preview', () => {
  for (const [cycle, side] of TRI_SIDES.entries()) {
    station('upper', cycle)
    useStore.setState({ halfWall: true, halfCorner: true, triangles: false })
    const { tool, ghosts } = ctxFor()
    const event = press([0, 0, 0], true)
    tool.onDown(event)
    const preview = ghosts.at(-1)
    assert.deepEqual(preview.thin.get(packKey(0, 0, 1)), { kind: 'corner', side })
    assert.equal(useStore.getState().past.length, 0)
    tool.onUp(event)
    const placed = useStore.getState().station.cells.find(c => c.x === 0 && c.y === 0 && c.z === 1)
    assert.deepEqual(shapeOf(placed), { kind: 'corner', side })
    assert.equal(useStore.getState().past.length, 1)
  }
  useStore.getState().setCutMode(null)
})


test('delete ghosts and cursors fit every half-wall and corner footprint', () => {
  for (const kind of ['half', 'corner']) for (const [i, side] of TRI_SIDES.entries()) {
    const shape = { kind, side }
    const scene = new THREE.Scene()
    const ctx = { scene, thinSides: new Map([[packKey(0, 0, 1), shape]]) }
    const ghost = new GhostSystem(ctx), grid = new GridSystem(ctx)
    ghost.setGhost([[0, 0, 1]], 'remove')
    grid.setCursor([0, 0, 1], true, true)
    const matrix = new THREE.Matrix4()
    ghost.ghostMesh.getMatrixAt(0, matrix)
    const half = kind === 'corner' || i % 2 === 1
    const verticalHalf = kind === 'corner' || i % 2 === 0
    assert.equal(matrix.elements[0], half ? 0.5 : 1, `${kind} ${side} width`)
    assert.equal(matrix.elements[5], verticalHalf ? 0.5 : 1, `${kind} ${side} depth`)
    const expectedCenters = kind === 'half' ? [[0.5,0.75],[0.75,0.5],[0.5,0.25],[0.25,0.5]] : [[0.25,0.75],[0.75,0.75],[0.75,0.25],[0.25,0.25]]
    assert.deepEqual([matrix.elements[12], matrix.elements[13]], expectedCenters[i])
    assert.equal(grid.cursor.scale.x, matrix.elements[0])
    assert.equal(grid.cursor.scale.y, matrix.elements[5])
    assert.equal(grid.cursor.position.x, matrix.elements[12])
    assert.equal(grid.cursor.position.y, matrix.elements[13])
    grid.setCursor([0, 0, 1], true)
    assert.equal(grid.cursor.scale.x, 1, 'ordinary placement cursor resets')
    assert.equal(grid.cursor.scale.y, 1)
    grid.dispose()
  }
})

test('right-click and B remove the same single course and dragged area', () => {
  const before = useStore.getState()
  try {
    for (const kind of ['half', 'corner']) for (const mode of ['click', 'rectangle', 'shift-line']) {
      const drag = mode !== 'click'
      const results = []
      for (const deleteMode of [false, true]) {
        station('upper', 0)
        const original = useStore.getState().station
        const tag = kind === 'half' ? halfWallTag('n') : 'half-corner:n'
        const wall = [1, 2, 3].flatMap(z => [0, 1].flatMap(x => [0, 1].map(y => ({ x, y, z, fill: 'solid', tags: ['wall', tag] }))))
        useStore.setState({ station: { ...original, cells: [...original.cells, ...wall] }, tool: deleteMode ? 'delete' : 'block', halfWall: true, halfCorner: kind === 'corner', triangles: false })
        const { tool: block, ghosts } = ctxFor()
        const tool = deleteMode ? new DeleteTool(block.ctx) : block
        const first = { ...press([0, 0, 2], true), button: deleteMode ? 0 : 2 }
        const last = { ...press([1, 1, 2], true), clientX: 100, button: first.button, shiftKey: mode === 'shift-line' }
        tool.onDown(first)
        if (drag) { block.ctx.drag.current.downTime -= 1000; tool.onMove(last) }
        const preview = ghosts.at(-1).cells
        assert.deepEqual(preview, mode === 'rectangle' ? [[0,0,2],[0,1,2],[1,0,2],[1,1,2]] : mode === 'shift-line' ? [[0,0,2],[1,1,2]] : [[0,0,2]])
        tool.onUp(drag ? last : first)
        assert.equal(useStore.getState().past.length, 1)
        results.push(useStore.getState().station.cells.map(c => [c.x,c.y,c.z,c.fill]))
        assert.ok(useStore.getState().station.cells.some(c => c.x === 0 && c.y === 0 && c.z === 1))
        assert.ok(useStore.getState().station.cells.some(c => c.x === 0 && c.y === 0 && c.z === 3))
      }
      assert.deepEqual(results[0], results[1], `${kind} ${mode}`)
    }
  } finally { useStore.setState(before) }
})


test('thin wall material previews fit their actual face in every orientation', () => {
  const expected = [[0,1,0.5,1], [0.5,1,0,1], [0,1,0,0.5], [0,0.5,0,1]]
  for (const [i, side] of TRI_SIDES.entries()) for (const face of ['n', 'e', 's', 'w', 'top', 'bottom']) {
    const scene = new THREE.Scene()
    const sys = new GhostSystem({ scene, thinSides: new Map([[packKey(0, 0, 0), { kind: 'half', side }]]) })
    sys.setFaceGhost([[0, 0, 0]], face, 0xffffff)
    const matrix = new THREE.Matrix4()
    sys.faceGhost.getMatrixAt(0, matrix)
    const points = [[-0.5,-0.5,0],[-0.5,0.5,0],[0.5,-0.5,0],[0.5,0.5,0]].map(p => new THREE.Vector3(...p).applyMatrix4(matrix))
    const [x0,x1,y0,y1] = expected[i]
    const near = (actual, target) => assert.ok(Math.abs(actual - target) < 1e-5, `${side} ${face}: expected ${target}, got ${actual}`)
    const min = axis => Math.min(...points.map(p => p[axis]))
    const max = axis => Math.max(...points.map(p => p[axis]))
    if (face === 'e' || face === 'w') near(min('x'), face === 'e' ? x1 + 0.005 : x0 - 0.005)
    else { near(min('x'), x0); near(max('x'), x1) }
    if (face === 'n' || face === 's') near(min('y'), face === 'n' ? y1 + 0.005 : y0 - 0.005)
    else { near(min('y'), y0); near(max('y'), y1) }
    if (face !== 'top' && face !== 'bottom') { near(min('z'), 0); near(max('z'), 1) }
  }
})
