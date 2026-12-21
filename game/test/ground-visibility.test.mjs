// 隐藏地面 — the street plane as its own mesh pass.
//
// The street is stored inverted (`sim/ground.ts`): the document holds its *holes*,
// and every other coordinate at z = 0 is ground for as far as anything can walk.
// The renderer materialises a bounded window of it (`withGround`), and **that
// window is one thing**: the surface the player can take away whole, which is what
// the 视图 folder's 隐藏地面 tile does.
//
// So this file pins the two halves of that decision, both of them in
// `ChunkSystem.meshStation`:
//
//   * **The window is its own pass** (`g`), tagged `ground`, and *only* that pass
//     draws it. It used to be emitted twice — once by the storey pass and once by
//     the unsupported-plate pass — because every street cell is a plate with
//     nothing under it: the two copies were byte-identical geometry, the second
//     losing the depth test, so half the street's triangles were built and
//     uploaded to draw nothing. A surface a toggle has to be able to hide whole
//     cannot be smeared across the storey's own chunks either.
//   * **隐藏地面 is one flag on those meshes** (`LevelSystem.applyLevel`), holding
//     in every mode — 显示其他层, 隐藏天花板, 隐藏界面 and 剖切 alike — and touching
//     nothing that is not the street: the blocks the document owns at z = 0 stay
//     exactly where they were, and the sim goes on walking the same window.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { ChunkSystem } from '../src/render/scene/systems/ChunkSystem.ts'
import { LevelSystem } from '../src/render/scene/systems/LevelSystem.ts'
import { SceneContextData } from '../src/render/scene/systems/SceneSystem.ts'
import { useStore } from '../src/app/store.ts'
import { createViewSlice } from '../src/app/store/slices/ViewSlice.ts'
import { PAINTED_GROUND } from '../src/sim/ground.ts'

test('ceiling hiding starts off in both the view store and scene', () => {
  const view = createViewSlice(() => {}, () => ({}), {})
  assert.equal(view.autoCeiling, false)
  assert.equal(new SceneContextData(new THREE.Scene(), kit()).autoCeiling, false)
})

test('roof visibility is independent of ceiling slicing and hides in every view mode', () => {
  assert.equal(new SceneContextData(new THREE.Scene(), kit()).hideRoof, false)
  useStore.getState().setHideRoof(false)
  useStore.getState().setAutoCeiling(true)
  assert.equal(useStore.getState().hideRoof, false)
  const { ctx, level } = rig(station([]))
  const roof = new THREE.Group()
  roof.userData = { roof: true, levelZs: [4], groundBand: 0 }
  const ceilingFixture = new THREE.Group()
  ceilingFixture.userData = { levelZs: [4], groundBand: 0 }
  level.modules.moduleMeshes.add(roof, ceilingFixture)
  level.setLevel(0, true)
  level.setAutoCeiling(true)
  assert.equal(roof.visible, true, '隐藏天花板 keeps actual roof modules')
  assert.equal(ceilingFixture.visible, false, 'normal ceiling fixtures still follow ceiling slicing')
  for (const [hideUI, cutaway] of [[false, false], [true, false], [false, true]]) {
    ctx.hideUI = hideUI
    ctx.cutaway = cutaway
    level.setHideRoof(true)
    assert.equal(roof.visible, false)
    level.setHideRoof(false)
    assert.equal(roof.visible, true)
  }
  useStore.getState().setHideRoof(true)
  assert.equal(useStore.getState().autoCeiling, true, 'the roof toggle does not alter ceiling settings')
  useStore.getState().setHideRoof(false)
})

/** A material kit just real enough for the mesher (no GL, no textures). */
function kit() {
  const made = new Map()
  return {
    finish: (id) => {
      let m = made.get(id)
      if (!m) {
        m = new THREE.MeshBasicMaterial()
        made.set(id, m)
      }
      return m
    },
    outline: new THREE.MeshBasicMaterial(),
  }
}

/** A meshed station, with the level walk wired to the real chunk meshes. */
function rig(data) {
  const ctx = new SceneContextData(new THREE.Scene(), kit(), undefined, undefined)
  const chunks = new ChunkSystem(ctx)
  const level = new LevelSystem(ctx)
  level.chunks = chunks
  // The walk also visits the fixtures and the consists; a station with neither is
  // the ground's own business, so both are empty groups.
  level.modules = { moduleMeshes: new THREE.Group(), syncBatches() {}, restoreMovingModule() {} }
  level.trains = { trainGroup: new THREE.Group() }
  chunks.prepareStation(data)
  chunks.meshStation()
  return { ctx, chunks, level }
}

const station = (cells) => ({ name: 'street', seed: 1, cells, modules: [], lines: [] })

const streetMeshes = (chunks) => chunks.chunkMeshes.filter((m) => m.userData.ground === true)
const streetOutlines = (chunks) => chunks.outlineMeshes.filter((m) => m.userData.ground === true)
const ownMeshes = (chunks) => chunks.chunkMeshes.filter((m) => m.userData.ground !== true)

/** Which pass's mesh a cell's own geometry — strictly inside its square — belongs to. */
function drawnBy(chunks, x, y, z) {
  const out = new Set()
  for (const mesh of chunks.chunkMeshes) {
    const pos = mesh.geometry.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i)
      const vy = pos.getY(i)
      const vz = pos.getZ(i)
      if (vx <= x + 1e-6 || vx >= x + 1 - 1e-6) continue
      if (vy <= y + 1e-6 || vy >= y + 1 - 1e-6) continue
      if (vz < z - 1e-6 || vz > z + 1 + 1e-6) continue
      out.add(mesh.userData.ground === true ? 'g' : mesh.userData.float === true ? 'f' : 's')
      break
    }
  }
  return [...out].sort()
}

/* ------------------------------------------------------------- the pass itself */

test('an empty document is the street alone, and the street is the ground pass', () => {
  // A new station holds no cells at all: everything the mesher draws is the
  // generated window (`sim/ground.ts`), which is exactly the set 隐藏地面 owns.
  const { chunks } = rig(station([]))
  assert.ok(chunks.chunkMeshes.length > 0, 'the street window meshed nothing')
  assert.equal(streetMeshes(chunks).length, chunks.chunkMeshes.length, 'the street is not the whole of an empty station')
  assert.deepEqual(drawnBy(chunks, 10, 10, 0), ['g'], 'the street cell is drawn by the ground pass and nothing else')
})

test('painting the underside of generated pavement keeps it in the street pass', () => {
  const { chunks, level } = rig(station([
    { x: 10, y: 10, z: 0, fill: 'solid', tags: [PAINTED_GROUND], finish: { bottom: 'ceil.baffle' } },
  ]))
  assert.deepEqual(drawnBy(chunks, 10, 10, 0), ['g'])
  level.setHideGround(true)
  assert.ok(streetMeshes(chunks).every(mesh => !mesh.visible))
})

test('ceiling-attached decor on the active storey stays visible when ceilings are hidden', () => {
  const { ctx, level } = rig(station([]))
  const decor = new THREE.Group()
  // A fitting hanging from the current room's ceiling: active storey, and (in older
  // builds) flagged as suspendedCeiling because it hangs from a 吊顶 tile.
  decor.userData = { levelZs: [0], groundBand: 0, suspendedCeiling: true }
  decor.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()))
  level.modules.moduleMeshes.add(decor)
  level.setLevel(0, true)
  level.setAutoCeiling(true)
  assert.equal(decor.visible, true, 'decor hanging from the current level is not hidden by 隐藏天花板')
  // And a storey above still hides a normal fixture (the ceiling it hangs from is gone).
  const above = new THREE.Group()
  above.userData = { levelZs: [4], groundBand: 0 }
  above.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()))
  level.modules.moduleMeshes.add(above)
  ctx.levelKey = ''
  level.applyLevel()
  assert.equal(above.visible, false, 'a fixture on the storey above still follows ceiling slicing')
})

test('the street is meshed once, not by every pass that could draw it', () => {
  // Every z = 0 cell (default street or authored block) shares the ground pass
  // uniformly so neighbouring z = 0 tiles never behave differently; blocks off
  // z = 0 remain in their own storey pass.
  const { chunks } = rig(station([
    { x: 0, y: 0, z: 0, fill: 'solid' },
    { x: 2, y: 0, z: 1, fill: 'solid' },
  ]))
  assert.deepEqual(drawnBy(chunks, 10, 10, 0), ['g'], 'a street cell away from the build is drawn once')
  assert.deepEqual(drawnBy(chunks, 1, 0, 0), ['g'], 'a street cell against an authored z=0 block is drawn once')
  assert.deepEqual(drawnBy(chunks, 0, 0, 0), ['g'], 'an authored z=0 cell shares the ground pass uniformly')
  assert.ok(ownMeshes(chunks).length > 0, 'blocks off z = 0 stay outside the ground pass')
})

test('the street wears the plate tags: hidden by 隐藏地面, kept by 隐藏天花板', () => {
  const { chunks } = rig(station([]))
  for (const mesh of streetMeshes(chunks)) {
    assert.equal(mesh.userData.float, true, 'the street is a plate with nothing under it, so 隐藏天花板 never lifts it')
  }
})

/* ---------------------------------------------------------------- the toggle */

test('隐藏地面 takes the street away, in every mode, and gives it back', () => {
  const { chunks, level } = rig(station([
    { x: 0, y: 0, z: 0, fill: 'solid' },
    { x: 0, y: 0, z: 1, fill: 'solid' },
  ]))
  const visible = (list) => list.map((m) => m.visible)
  level.setLevel(0, true)
  assert.ok(
    streetMeshes(chunks).every((m) => m.visible),
    'the street draws before the toggle is pressed',
  )

  level.setHideGround(true)
  assert.deepEqual(new Set(visible(streetMeshes(chunks))), new Set([false]), 'all z=0 ground cells hide together')
  assert.ok(
    ownMeshes(chunks).every((m) => m.visible),
    '隐藏地面 leaves non-ground blocks visible',
  )

  // **Every mode**, one at a time: the slice toggles, 隐藏界面 and the cut are all
  // ways of drawing a storey, and the street is not a storey.
  for (const [label, move] of [
    ['显示其他层 off', () => level.setLevel(0, false)],
    ['隐藏天花板 off', () => level.setAutoCeiling(false)],
    ['隐藏界面 on', () => level.setHideUI(true)],
    ['剖切 on', () => level.setCutaway(true)],
  ]) {
    move()
    assert.deepEqual(new Set(visible(streetMeshes(chunks))), new Set([false]), `the street came back with ${label}`)
  }

  level.setHideGround(false)
  assert.ok(
    streetMeshes(chunks).every((m) => m.visible),
    'the street stays away once 隐藏地面 is switched off',
  )
})

test('隐藏地面 is a visibility flag, not a rebuild', () => {
  // The meshes the toggle writes on are the ones the rebuild already made: the
  // same objects, the same geometry. A pass that re-meshed the station would show
  // up here as fresh meshes (and as the hitch the toggle is meant not to have).
  const { chunks, level } = rig(station([{ x: 0, y: 0, z: 0, fill: 'solid' }]))
  const before = streetMeshes(chunks).map((m) => m.geometry)
  level.setHideGround(true)
  level.setHideGround(false)
  assert.deepEqual(
    streetMeshes(chunks).map((m) => m.geometry),
    before,
    'the street was rebuilt rather than hidden',
  )
})

test('隐藏地面 hides all z = 0 non-structural decor while keeping z != 0 decor and z = 0 structural/exit modules visible', () => {
  const { ctx, level } = rig(station([]))
  const makeRoot = (type, z) => {
    const root = new THREE.Group()
    root.userData = { moduleType: type, module: { type, z }, levelZs: [z], groundBand: 0 }
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()))
    if (type === 'road') {
      const signal = new THREE.Group()
      signal.name = 'automatic-road-signal'
      root.add(signal)
    }
    level.modules.moduleMeshes.add(root)
    return root
  }
  const gradeDecor = ['sidewalk', 'lawn', 'tree', 'road', 'traffic-light', 'street-lamp', 'fence', 'bench', 'bin', 'busstop']
    .map(type => makeRoot(type, 0))
  const upperDecor = ['sidewalk', 'lawn', 'tree', 'road', 'traffic-light', 'street-lamp', 'fence']
    .map(type => makeRoot(type, 5))
  const gradeStructural = ['exit', 'guidepost', 'track', 'stair', 'glass', 'door', 'roof', 'pillar', 'hanger']
    .map(type => makeRoot(type, 0))
  const all = [...gradeDecor, ...upperDecor, ...gradeStructural]

  level.setLevel(0, true)
  assert.ok(all.every(root => root.visible), 'all modules draw before hideGround is toggled')

  level.setHideGround(true)
  assert.ok(gradeDecor.every(root => !root.visible), 'z = 0 non-structural decor hides with the street')
  assert.ok(upperDecor.every(root => root.visible), 'z != 0 trees, sidewalks, lawns, roads and lamps stay visible under hideGround')
  assert.ok(gradeStructural.every(root => root.visible), 'z = 0 exits and structural modules stay visible under hideGround')

  ctx.hideUI = true
  level.applyLevel()
  assert.ok(gradeDecor.every(root => !root.visible), 'hidden UI does not reveal z = 0 street decor while hideGround is on')
  assert.ok(upperDecor.every(root => root.visible), 'z != 0 outdoor decor stays visible in hideUI with hideGround on')
  ctx.hideUI = false
  level.applyLevel()

  level.setHideGround(false)
  assert.ok(all.every(root => root.visible), 'all z = 0 decor returns when ground is shown')
  all.forEach(root => root.traverse(node => {
    if (node.isMesh) { node.geometry.dispose(); node.material.dispose() }
  }))
})

/** Up-facing triangles strictly inside one column's square, on one plane. */
function capTris(chunks, x, y, plane) {
  let n = 0
  for (const mesh of chunks.chunkMeshes) {
    const pos = mesh.geometry.getAttribute('position')
    const nor = mesh.geometry.getAttribute('normal')
    const idx = mesh.geometry.getIndex()
    for (let i = 0; i < idx.count; i += 3) {
      let ok = 0
      for (let v = 0; v < 3; v++) {
        const vi = idx.getX(i + v)
        if (
          Math.abs(nor.getZ(vi) - 1) < 1e-6 &&
          Math.abs(pos.getZ(vi) - plane) < 1e-6 &&
          pos.getX(vi) >= x &&
          pos.getX(vi) <= x + 1 &&
          pos.getY(vi) >= y &&
          pos.getY(vi) <= y + 1
        )
          ok++
      }
      if (ok === 3) n++
    }
  }
  return n
}

test('one storey caps whole, however deep each column goes', () => {
  // Two neighbouring columns under one cover slab: (0,0) bottoms out in this
  // storey (a hanging plate), (1,0) keeps going down (a supported ceiling). The
  // old mesher drew the plate in both the storey pass and the plate pass while
  // culling the ceiling's top against the whole station, so one column showed a
  // cap and its neighbour did not — and the double-drawn sides shimmered at a
  // glancing angle. A storey pass now holds no plates, and a top is culled only
  // by a cover drawn in the same pass.
  const cells = []
  for (const z of [-3, -2, -1, 0, 1]) cells.push({ x: 0, y: 0, z, fill: 'solid' })
  for (const z of [-7, -6, -5, -4, -3, -2, -1, 0, 1]) cells.push({ x: 1, y: 0, z, fill: 'solid' })
  const data = station(cells)
  const ctx = new SceneContextData(new THREE.Scene(), kit(), undefined, undefined)
  ctx.levelBase = 1
  const chunks = new ChunkSystem(ctx)
  chunks.prepareStation(data)
  chunks.meshStation()
  // One quad cap fans to four triangles; a double-drawn cap would read eight.
  assert.equal(capTris(chunks, 0, 0, 1), 4, 'the hanging plate caps, drawn once')
  assert.equal(capTris(chunks, 1, 0, 1), 4, 'the supported ceiling caps the same')
})
