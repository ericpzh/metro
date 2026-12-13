// Swing doors (装饰 门, §5.7) — the free-standing doorway the player stands on a floor
// tile, and the piece an 办公室 / 厕所 closes its own doorway with.
//
// Three things make the piece what it is, and all three are mechanical rather than
// artistic, which is why they are pinned here rather than checked by eye:
//
//   * **Six variants are one table.** 单开 / 双开 × 不锈钢 / 木 / 玻璃, with the run in cells
//     and the material in `sim/doors.ts`; the palette id names the variant while a
//     placed module's `type` is the bare `door`.
//   * **It stands on the ground.** It carries its own structure — a threshold, a post at
//     each end and a head — so it is placed on a floor tile like a 货架 and needs no wall
//     behind it. It is *not* a wall-mounted piece, and `isWallMounted` says so.
//   * **It is one piece of furniture, not two drawings.** The office's own doorway is
//     built by the same `buildDoor`, so a standing 门 and a room's door are the same
//     threshold, posts, head, leaves and fittings.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {
  DEFAULT_DOOR_HEIGHT,
  DEFAULT_DOOR_VARIANT,
  DOOR_FRAME,
  DOOR_HEIGHTS,
  DOOR_MATERIAL_LABEL,
  DOOR_SPECS,
  DOOR_VARIANTS,
  doorHeightLabel,
  doorHeightOf,
  doorLabel,
  doorLeafHeight,
  doorLeafLabel,
  doorLeafWidths,
  doorOpeningWidth,
  doorPanelHeight,
  doorSpec,
  nextDoorHeight,
} from '../src/sim/doors.ts'
import {
  curtainDoorShare,
  doorCells,
  equipmentReason,
  isWallMounted,
  moduleAt,
  moduleEnvelope,
  moduleFloorOk,
  moduleFootprint,
  placementBlocked,
  wallMountCourses,
  wallMountMissing,
  blockReason,
} from '../src/sim/placement.ts'
import { createModule } from '../src/build/model.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { MODULE_OPTIONS, isDecorType, isDoorType, isWallMountedType, moduleBuilderAttributes, moduleLabel, useStore } from '../src/app/store.ts'
import { sameSweepFamily, sweepFamily } from '../src/app/sweep.ts'
import { moduleGhostKey } from '../src/render/moduleGhostKey.ts'
import { buildModule } from '../src/render/models.ts'
import { blobRadius } from '../src/render/scene/systems/SceneSystem.ts'

const door = (x, y, z = 0, rot = 0, id = 'door-1', variant = 'steel-1') => ({
  id,
  type: 'door',
  x,
  y,
  z,
  rot,
  w: doorSpec(variant).w,
  cfg: { variant },
})

/** Open floor: a 10 × 10 slab at z = 0, which is all a free-standing piece asks for. */
function flatStation() {
  const cells = []
  for (let x = 0; x < 10; x++) for (let y = 0; y < 10; y++) cells.push({ x, y, z: 0, fill: 'solid' })
  return cells
}

test('the six variants are one table: 单开 / 双开 × 不锈钢 / 木 / 玻璃', () => {
  assert.equal(DOOR_VARIANTS.length, 6, 'six width and material combinations')
  assert.deepEqual(DOOR_VARIANTS, ['steel-1', 'steel-2', 'wood-1', 'wood-2', 'glass-1', 'glass-2'], 'each material’s own runs together')
  // Every palette id is a real variant, and every variant is in the palette: a tile
  // that names a piece the table does not have is a piece that cannot be built.
  const paletteIds = MODULE_OPTIONS.filter((m) => isDoorType(m.id)).map((m) => m.id)
  assert.deepEqual(paletteIds, ['door-steel-1', 'door-wood-1', 'door-glass-1'], 'material tiles are separate from the narrow/wide width setting')
  for (const v of DOOR_VARIANTS) {
    const spec = doorSpec(v)
    assert.equal(spec.variant, v)
    assert.equal(spec.leaves, spec.w, `${v}: the leaf count is the run in cells — one leaf, one cell`)
    assert.ok(spec.h === DOOR_SPECS[`${spec.material}-1`].h, `${v}: every variant is one height`)
    assert.equal(spec.label, doorLabel(spec.material, spec.leaves), `${v}: its label is built from the table`)
    assert.ok(spec.label.startsWith('门 '), `${v}: and names the family (${spec.label})`)
    assert.ok(spec.label.includes(doorLeafLabel(spec.leaves)), `${v}: its leaf count (${spec.label})`)
    assert.ok(spec.label.includes(DOOR_MATERIAL_LABEL[spec.material]), `${v}: and its material (${spec.label})`)
  }
  assert.equal(doorSpec(undefined).variant, DEFAULT_DOOR_VARIANT, 'a legacy module is the 单开 不锈钢 door')
  assert.equal(doorSpec('nonsense').variant, DEFAULT_DOOR_VARIANT)
  assert.equal(doorLeafLabel(1), '单开')
  assert.equal(doorLeafLabel(2), '双开')
})

test('the factory builds a door of its variant, centred on the hovered cell', () => {
  const one = createModule('door-steel-1', 5, 6, 0, 'd1', 0)
  assert.equal(one.type, 'door')
  assert.equal(one.w, 1)
  assert.deepEqual(one.cfg, { variant: 'steel-1' })
  const pair = createModule('door-wood-2', 5, 6, 0, 'd2', 0)
  assert.equal(pair.w, 2)
  assert.deepEqual(pair.cfg, { variant: 'wood-2' })
  const glass = createModule('door-glass-1', 5, 6, 0, 'd-glass', 0)
  assert.deepEqual(glass.cfg, { variant: 'glass-1' })
  // A two-cell door grows evenly either side of the pointer, like a billboard's run:
  // the pointer names the middle of the doorway, not one leaf.
  assert.ok(pair.x <= 5 && pair.x + pair.w > 5, `a 双开 door covers the hovered cell (x=${pair.x})`)
  // A bare `door` (an old caller, or a room's own doorway) is the default piece, and
  // an id the palette does not offer is refused rather than minted at nobody's choice.
  assert.deepEqual(createModule('door', 5, 6, 0, 'd3', 0).cfg, { variant: DEFAULT_DOOR_VARIANT })
  assert.equal(createModule('door-nonsense', 5, 6, 0, 'd4', 0), null)
})

test('a door stands on the floor and reserves the cells it stands in', () => {
  const band = moduleEnvelope(door(2, 3, 0, 0, 'd', 'steel-1'))
  // A free-standing doorway takes its **whole cells** — the run along local +x — from the
  // floor top up to the head, with no narrow slab on a wall and no course of backing: it
  // holds itself up.
  assert.deepEqual([band.x0, band.y0, band.x1, band.y1], [2, 3, 3, 4], 'a 单开 door is one whole cell')
  assert.equal(band.z0, 1, 'it stands on the floor top')
  assert.equal(band.z1, 1 + doorSpec('steel-1').h, 'and reaches its own head')
  const pair = moduleEnvelope(door(2, 3, 0, 0, 'd', 'steel-2'))
  assert.deepEqual([pair.x0, pair.x1], [2, 4], 'a 双开 door is two whole cells')
  // A quarter-turn swaps which axis the run lies on.
  const turned = moduleEnvelope(door(2, 3, 0, 1, 'd', 'steel-2'))
  assert.deepEqual([turned.x0, turned.x1], [2, 3], 'rot 1 keeps the run on x of one cell')
  assert.deepEqual([turned.y0, turned.y1], [3, 5], 'and spans two on y')
})

test('the run is the doorway: every cell of it is the footprint and the base', () => {
  assert.deepEqual(doorCells(door(2, 3, 0, 0, 'd', 'steel-2')), [
    [2, 3, 0],
    [3, 3, 0],
  ])
  assert.deepEqual(doorCells(door(2, 3, 0, 1, 'd', 'steel-2')), [
    [2, 3, 0],
    [2, 4, 0],
  ])
  assert.deepEqual(moduleFootprint(door(2, 3, 0, 0, 'd', 'steel-1')), [[2, 3]])
  assert.deepEqual(moduleFootprint(door(2, 3, 0, 0, 'd', 'steel-2')), [
    [2, 3],
    [3, 3],
  ])
})

test('a door is not wall-mounted: it wants floor under it and no backing at all', () => {
  for (const v of DOOR_VARIANTS) {
    const mod = door(2, 2, 0, 0, 'd', v)
    assert.equal(isWallMounted(mod), false, `${v}: the piece stands on its own`)
    assert.equal(wallMountMissing(flatStation(), mod), false, `${v}: no wall behind it is not a refusal`)
    assert.deepEqual(wallMountCourses(mod), [], `${v}: so it asks for no course of backing`)
  }
  // The palette's own predicate agrees, so the placement tool never resolves it from a
  // wall (`isWallMountedType` is what the tool asks).
  for (const v of DOOR_VARIANTS) assert.equal(isWallMountedType(`door-${v}`), false, `door-${v} is floor-standing`)
  // And the ground rules really do apply: every cell of the run needs floor, and a door
  // on a floorless cell is refused for exactly that. On the street a missing block is
  // a dug **hole**, recorded as a `void` cell — that is what makes it floorless.
  const cells = flatStation()
  const hole = [...cells.filter((c) => !(c.x === 3 && c.y === 3)), { x: 3, y: 3, z: 0, fill: 'void' }]
  assert.equal(moduleFloorOk(cells, [], door(2, 3, 0, 0, 'd', 'steel-2')), true, 'two floor cells carry a 双开 door')
  assert.equal(moduleFloorOk(hole, [], door(2, 3, 0, 0, 'd', 'steel-2')), false, 'and one missing cell refuses it')
  assert.equal(equipmentReason(hole, [], door(2, 3, 0, 0, 'd', 'steel-2')), 'floor')
  assert.equal(equipmentReason(cells, [], door(2, 3, 0, 0, 'd', 'steel-2')), '', 'on a floor it stands')
})

test('two doors may not share a cell, and neighbours may not', () => {
  assert.equal(placementBlocked([door(2, 2, 0, 0, 'a', 'steel-1')], door(2, 2, 0, 0, 'b', 'steel-1')), true)
  assert.equal(placementBlocked([door(2, 2, 0, 0, 'a', 'steel-1')], door(3, 2, 0, 0, 'b', 'steel-1')), false)
  // A 玻璃板 wants a slab on a wall, which is the same air as a standing doorway's, so
  // the pair collides; a 座椅 in the neighbouring cell does not.
  assert.equal(
    placementBlocked([door(2, 2, 0, 0, 'a', 'steel-1')], { id: 'b', type: 'glass', x: 2, y: 2, z: 0, rot: 0, w: 1, cfg: { variant: '1x1' } }),
    true,
  )
  assert.equal(placementBlocked([door(2, 2, 0, 0, 'a', 'steel-1')], { id: 'b', type: 'bench', x: 3, y: 2, z: 0, w: 1, cfg: {} }), false)
  assert.equal(placementBlocked([door(2, 2, 0, 0, 'a', 'steel-1')], { id: 'b', type: 'bench', x: 2, y: 2, z: 0, w: 1, cfg: {} }), true)
})

test('a door is found from its own cell, and the palette files it under 装饰', () => {
  assert.equal(moduleAt([door(2, 2, 0, 0, 'd', 'steel-1')], 2, 2, 0)?.id, 'd')
  assert.equal(moduleAt([door(2, 2, 0, 0, 'd', 'steel-2')], 3, 2, 0)?.id, 'd', 'found from the far cell of its run')
  assert.equal(moduleAt([door(2, 2, 0, 0, 'd', 'steel-1')], 2, 3, 0), undefined)
  for (const v of DOOR_VARIANTS) {
    assert.equal(isDoorType(`door-${v}`), true)
    assert.equal(isDecorType(`door-${v}`), true, 'the rail files it under 装饰')
  }
  assert.equal(moduleLabel('door'), '门')
  // A doorway is an opening: the player walks through the cell a filled footprint would
  // darken, so it allocates no contact blob — `equipment-retention.test.mjs` owns that
  // rule and asserts it on a built door. A 玻璃板 is bolted to a wall and takes none
  // either.
  assert.equal(blobRadius('door'), 0, 'a doorway allocates no floor contact blob')
  assert.equal(blobRadius('glass'), 0, 'a 玻璃板, bolted to a wall, does not')
})

test('a door round-trips the save', () => {
  const station = {
    name: 't',
    seed: 1,
    cells: flatStation(),
    modules: [door(2, 2, 0, 0, 'd1', 'steel-1'), door(5, 5, 0, 2, 'd2', 'wood-2')],
    lines: [],
  }
  const r = parse(serialize(station))
  assert.equal(r.ok, true)
  assert.deepEqual(r.state.modules, station.modules)
})

test('a drag sweep takes the same variant, and leaves the others', () => {
  assert.equal(sweepFamily(door(0, 0, 0, 0, 'a', 'wood-2')), 'door:wood-2')
  assert.equal(sameSweepFamily(door(0, 0, 0, 0, 'a', 'wood-2'), door(1, 0, 0, 3, 'b', 'wood-2')), true)
  // Rotation is not part of the family, but the variant is: a 双开 stainless door does
  // not collect the single wooden ones beside it.
  assert.equal(sameSweepFamily(door(0, 0, 0, 0, 'a', 'wood-2'), door(1, 0, 0, 0, 'b', 'steel-2')), false)
  assert.equal(sameSweepFamily(door(0, 0, 0, 0, 'a', 'steel-2'), door(1, 0, 0, 0, 'b', 'steel-1')), false)
})

test('a different variant is a different hover ghost, so the palette click redraws it', () => {
  // The ghost is skipped when its key matches the one already drawn: a variant left out
  // of the key would leave a 单开 stainless door under the pointer after picking the 双开 木.
  assert.notEqual(moduleGhostKey(door(2, 2, 0, 0, 'a', 'steel-1')), moduleGhostKey(door(2, 2, 0, 0, 'b', 'wood-2')))
  assert.notEqual(moduleGhostKey(door(2, 2, 0, 0, 'a', 'steel-1')), moduleGhostKey(door(3, 2, 0, 0, 'a', 'steel-1')))
})

/* ------------------------------------------------------------- the hardware */

test('the leaves size to the opening between the posts, and a pair splits it', () => {
  const { post, jambGap, meetGap, threshold, head, headGap } = DOOR_FRAME
  // The opening is the run less a post at each end, and the piece's own height is the
  // threshold plus the leaves' opening plus the head.
  assert.ok(Math.abs(doorOpeningWidth(1) - (1 - post * 2)) < 1e-9, 'a 单开 opening is its cell less two posts')
  assert.ok(Math.abs(doorOpeningWidth(2) - (2 - post * 2)) < 1e-9, 'and a 双开 opening is two cells less two posts')
  const h = doorLeafHeight(doorSpec('steel-1').h)
  assert.ok(Math.abs(h - (doorSpec('steel-1').h - threshold - head - headGap)) < 1e-9, 'the leaf is what is left between threshold and head')
  assert.ok(h > 0 && h < doorSpec('steel-1').h, 'and it fits inside the piece')
  // One leaf fills the opening; a pair splits it, meeting in the middle, with the jamb
  // gaps at the posts: the two leaves and their three gaps are the opening again.
  const single = doorLeafWidths(doorOpeningWidth(1), 1)
  assert.equal(single.length, 1)
  assert.ok(Math.abs(single[0] + jambGap * 2 - doorOpeningWidth(1)) < 1e-9, 'a 单开 leaf fills the opening')
  const pair = doorLeafWidths(doorOpeningWidth(2), 2)
  assert.equal(pair.length, 2)
  assert.equal(pair[0], pair[1], 'a 双开 pair is two equal leaves')
  assert.ok(Math.abs(pair[0] * 2 + jambGap * 2 + meetGap - doorOpeningWidth(2)) < 1e-9, 'and the pair plus its gaps is the opening')
})

/**
 * Build one door with the lightest context it needs: a lazily minted material per name
 * (so a mesh can be recognised by the material it was handed). The door builder draws no
 * canvas, so no station and no DOM are involved.
 */
function build(mod) {
  const mats = new Proxy({}, { get: (t, k) => (t[k] ??= new THREE.MeshStandardMaterial({ name: String(k) })) })
  const group = buildModule(mod, { mats, data: { name: 't', seed: 1, cells: [], modules: [], lines: [] }, trackCells: new Set(), finish: () => mats.steel })
  const meshes = []
  group.traverse((o) => {
    if (o.isMesh) meshes.push(o)
  })
  // The module sits at (0, 0, 0): take the cell centre and the block top back off, so
  // every measurement below is in the door's own frame (0 = the floor top, ±0.5 the cell).
  const box = new THREE.Box3().setFromObject(group).translate(new THREE.Vector3(-0.5, -0.5, -1))
  return { mats, meshes, box, group }
}

test('swinging leaves carry their pulls on retained hinges and restore the closed geometry',()=>{
 const b=build(door(0,0,0,0,'swing','wood-2')),rigs=b.group.userData.swingDoors
 assert.equal(rigs.length,2);assert.deepEqual(b.group.userData.doors,rigs.map(r=>r.pivot))
 const pulls=b.meshes.filter(m=>m.name==='door-pull')
 const before=pulls.map(p=>p.getWorldPosition(new THREE.Vector3()))
 for(const rig of rigs)rig.pivot.rotation.z=rig.sign*.9
 b.group.updateMatrixWorld(true)
 pulls.forEach((p,i)=>assert.ok(p.getWorldPosition(new THREE.Vector3()).distanceTo(before[i])>.2,'the pull travels with its leaf'))
 for(const rig of rigs)rig.pivot.rotation.z=0
 b.group.updateMatrixWorld(true)
 pulls.forEach((p,i)=>assert.ok(p.getWorldPosition(new THREE.Vector3()).distanceTo(before[i])<1e-8))
})

test('stainless doors use stainless throughout, with exposed hinges and upright pulls', () => {
  for (const variant of ['steel-1', 'steel-2']) {
    const b = build(door(0, 0, 0, 0, 'd', variant))
    const leaves = doorSpec(variant).leaves
    assert.ok(b.meshes.every((m) => m.material === b.mats.binSteel || m.material === b.mats.steel), 'panels, frame and hardware are all stainless')
    const hinges = b.meshes.filter((m) => m.name === 'door-hinge-knuckle')
    assert.equal(hinges.length, leaves * 3, 'three hinge knuckles on each leaf')
    const pulls = b.meshes.filter((m) => m.name === (leaves === 1 ? 'door-lever' : 'door-pull'))
    assert.equal(pulls.length, leaves * 2, 'one lever or pull on each face of every leaf')
    for (const lever of b.meshes.filter((m) => m.name === 'door-lever')) assert.ok(lever.geometry.parameters.width <= 0.14, 'a lever is a realistic ~125 mm long')
    for (const pull of b.meshes.filter((m) => m.name === 'door-pull')) assert.ok(pull.geometry.parameters.depth <= 0.3, 'a pull is no taller than 300 mm')
    assert.ok(b.meshes.filter((m) => m.name === 'door-lock-cylinder').length === 2, 'the active leaf has a lock cylinder on each face')
    for (const pull of pulls) {
      const leaf = b.meshes.find((m) => m.geometry.parameters.height === DOOR_FRAME.leaf && m.geometry.parameters.depth > 1 && Math.abs(m.position.x - pull.position.x) < 0.5)
      assert.ok(leaf, 'each pull belongs to a leaf')
      const faceDistance = Math.abs(pull.position.y - leaf.position.y)
      assert.ok(faceDistance - pull.geometry.parameters.height / 2 > DOOR_FRAME.leaf / 2, 'the pull clears its sheet face')
    }
  }
})

test('the door stands on the edge of the block it is placed on', () => {
  // The doorway is not centred in its tile: its own line — the plane the leaves hang in —
  // lies on the anchor cell's **leading edge**, and the run it reserves is the cells it
  // reaches from there. So a 单开 door dropped on the cell `x 4 → 5` runs that cell with
  // its outer face on the `x = 4` edge, and a 双开 one covers two cells from the same edge.
  // `build` translates the box by −0.5, so the placed cell reads `3.5 → 4.5` here.
  const EPS = 1e-6
  const one = build(door(4, 4, 0, 0, 'd', 'steel-1')).box
  assert.ok(Math.abs(one.min.x - 3.5) < EPS, `a 单开 door reaches its cell's far edge (x ${one.min.x + 0.5})`)
  assert.ok(Math.abs(one.max.x - 4.5) < EPS, `and ends on the cell's leading edge (x ${one.max.x + 0.5})`)
  const pair = build(door(4, 4, 0, 0, 'd', 'steel-2')).box
  assert.ok(Math.abs(pair.min.x - 3.5) < EPS && Math.abs(pair.max.x - 5.5) < EPS, `a 双开 door covers both its cells from the same edge (${pair.min.x + 0.5}..${pair.max.x + 0.5})`)
  // The turn carries the run round with the piece, so the same cells are filled and the
  // same leading edge is used when the doorway faces the other way.
  const turned = build(door(4, 4, 0, 1, 'd', 'steel-1')).box
  assert.ok(Math.abs(turned.min.y - 3.5) < EPS && Math.abs(turned.max.y - 4.5) < EPS, `rot 1 runs the cell on y (${turned.min.y + 0.5}..${turned.max.y + 0.5})`)
  // Either way it faces, the doorway is a thin piece: its depth is a fraction of a cell,
  // and that depth takes up none of the run.
  assert.ok(one.max.y - one.min.y < 0.25, `and it is no deeper than a door (${one.max.y - one.min.y})`)
  assert.ok(turned.max.x - turned.min.x < 0.25, `nor when it is turned (${turned.max.x - turned.min.x})`)
})

test('both-side levers and hinge plates stand proud of the leaf, so nothing is coplanar with it', () => {
  // A plate lying on the leaf's face z-fights it, so each fitting is drawn a real
  // stand-off in front of the leaf, measured off the leaf's own face.
  const { leaf, kick } = DOOR_FRAME
  const parts = build(door(0, 0, 0, 0, 'd', 'wood-1')).meshes
  const half = (m) => (m.geometry.parameters.height ?? 0) / 2
  const leafMesh = parts.find((m) => m.material.name === 'woodLight' && Math.abs(m.geometry.parameters.height - leaf) < 1e-9)
  assert.ok(leafMesh, 'the model draws the leaf it says it does')
  const leafFace = leafMesh.position.y + leaf / 2
  const leafBack = leafMesh.position.y - leaf / 2
  const clearOnSide = (m, side) => side > 0 ? m.position.y - half(m) - leafFace : leafBack - (m.position.y + half(m))
  const kickPlate = parts.find((m) => m.geometry.parameters.height === 0.008)
  assert.ok(kickPlate && clearOnSide(kickPlate, 1) > 0, 'the kick plate clears the front face')
  assert.equal(kickPlate.geometry.parameters.depth, kick, 'the kick plate is its own height')
  const levers = parts.filter((m) => m.name === 'door-lever')
  assert.equal(levers.length, 2, 'a lever on each face')
  for (const side of [-1, 1]) {
    const lever = levers.find((m) => Math.sign(m.position.y - leafMesh.position.y) === side)
    assert.ok(lever && clearOnSide(lever, side) > 0.02, `face ${side} lever stands off the leaf on its neck`)
    assert.ok(lever.geometry.parameters.width <= 0.14 && lever.geometry.parameters.depth <= 0.025, 'and is a realistically small lever')
  }
})
test('a 双开 pair carries its two pulls at the meeting line, mirrored', () => {
  // The two leaves hinge on their **outer** edges and face each other, so each pull is
  // hung on the edge that meets its partner's: a pair of doors is opened from the middle.
  // The bars are therefore mirror images about the meeting line — the left leaf's leans in
  // from its left, the right leaf's in from its right — and their **inner faces** come
  // close together at the centre of the doorway.
  const pair = build(door(0, 0, 0, 0, 'd', 'steel-2'))
  const pulls = pair.meshes.filter((m) => m.name === 'door-pull')
    .map(m=>({position:pair.group.worldToLocal(m.getWorldPosition(new THREE.Vector3()))}))
  assert.equal(pulls.length, 4, 'each of two leaves draws a pull on both faces')
  const byFace = [-1, 1].map((side) => pulls.filter((m) => Math.sign(m.position.y) === side))
  for (const face of byFace) {
    const [left, right] = face.sort((a, b) => a.position.x - b.position.x)
    assert.ok(left.position.x < 0 && right.position.x > 0, `one pull on each leaf (${left.position.x}, ${right.position.x})`)
    assert.ok(Math.abs(left.position.x + right.position.x) < 1e-6, `the pair is mirrored about the meeting line (${left.position.x} + ${right.position.x})`)
    const inner = (m, side) => m.position.x + side * 0.01
    const gap = inner(right, -1) - inner(left, 1)
    assert.ok(gap > 0 && gap < 0.3, `the two hang together at the middle (clear gap ${gap.toFixed(3)})`)
  }
  // `handle` is the bar's stand-off, so a pull's inner face sits well inside the doorway's
  // half width rather than out at the leaf's hinge edge.
  const half = 1
  for (const m of pulls) assert.ok(Math.abs(m.position.x) + 0.01 < half, `a pull is inside the doorway, not at its hinge edge (${m.position.x})`)
  // A 单开 door has one leaf and nothing to meet, so its single pull sits toward the free
  // edge of the cell it fills.
  const single = build(door(0, 0, 0, 0, 'd', 'steel-1'))
  const one = single.meshes.filter((m) => m.name === 'door-lever')
  assert.equal(one.length, 2, 'a 单开 door draws a pull on both faces')
  assert.ok(one[0].position.x > 0, `toward its free edge (x ${one[0].position.x})`)
  assert.ok(one[0].position.y * one[1].position.y < 0, 'the single-door pulls oppose one another')
})

test('the three materials are three finishes, and all span the same door', () => {
  const steel = build(door(0, 0, 0, 0, 'd', 'steel-1'))
  const wood = build(door(0, 0, 0, 0, 'd', 'wood-1'))
  const glass = build(door(0, 0, 0, 0, 'd', 'glass-1'))
  const count = (b, mat) => b.meshes.filter((m) => m.material === mat).length
  assert.ok(steel.meshes.every((m) => m.material === steel.mats.binSteel || m.material === steel.mats.steel), 'stainless covers every surface')
  assert.equal(count(wood, wood.mats.wood), 7, 'the wooden frame (threshold, posts, head and stops) stays timber')
  assert.equal(count(wood, wood.mats.woodLight), 1, 'the wooden leaf stays pale timber')
  assert.equal(count(wood, wood.mats.steel) > 1, true, 'the wooden door has steel hardware and kick plate')
  assert.equal(count(glass, glass.mats.glass), 1, 'the pane uses the station glass material')
  assert.ok(count(glass, glass.mats.binSteel) >= 7, 'the glass door keeps a stainless frame with stops')
  const glassPulls = glass.meshes.filter((m) => m.name === 'door-lever')
  assert.equal(glassPulls.length, 2, 'the glass-leaf door also has a lever on each face')
  assert.ok(glassPulls[0].position.y * glassPulls[1].position.y < 0, 'the glass-door pulls oppose one another')
  assert.ok(Math.abs(steel.box.max.z - steel.box.min.z - doorSpec('steel-1').h) < 1e-6, 'and it is drawn its own height')
})

test('the door is drawn to the size the palette promises, standing on the floor', () => {
  // The box is measured in the piece's own frame, so the cell centre is 0 and the floor
  // top is z = 0: the doorway stands **on** that plane, not off a wall.
  const EPS = 1e-6
  for (const v of DOOR_VARIANTS) {
    const spec = doorSpec(v)
    const { box } = build(door(0, 0, 0, 0, 'd', v))
    assert.ok(Math.abs(box.max.x - box.min.x - spec.w) < EPS, `${v}: the run is exactly ${spec.w} cells`)
    assert.ok(Math.abs(box.max.z - spec.h) < EPS, `${v}: drawn ${spec.h} m tall, as reserved`)
    assert.ok(Math.abs(box.min.z) < EPS, `${v}: and its threshold stands on the floor (z ${box.min.z})`)
    // It stands on the cell's **leading edge**, not about its middle: the frame's outer
    // face is on that edge and the piece's depth reaches in from there. In `build`'s frame
    // the placed cell reads `−0.5 … 0.5` in x, and its leading edge — the `mod.y` face the
    // doorway stands on — is `−0.32` for this frame (across the doorway, in y).
    const outer = box.max.y
    const inner = box.min.y
    assert.ok(Math.abs(outer - -0.32) < EPS, `${v}: its outer face is on the cell's edge (y ${outer})`)
    assert.ok(inner < outer, `${v}: and its depth reaches in from there (${inner}..${outer})`)
    assert.ok(outer - inner < 0.25, `${v}: no deeper than a door (${outer - inner})`)
  }
})

test('every door clears a two-block wall opening and reserves the same height', () => {
  for (const variant of DOOR_VARIANTS) for (let rot = 0; rot < 4; rot++) for (const z of [0, -4, 4]) {
    const p = door(0, 0, z, rot, 'entry', variant)
    const { box } = build(p)
    // build() subtracts the ground floor's top; account for this door's storey.
    const height = box.max.z - z
    assert.ok(Math.abs(2 - height - 0.01) < 1e-6, 'the complete frame clears the lintel by 1 cm')
    assert.ok(Math.abs(moduleEnvelope(p).z1 - (z + 1 + height)) < 1e-6, 'placement and geometry agree')
    for (const [x, y] of doorCells(p)) {
      assert.equal(blockReason([], [p], x, y, z + 3).ok, true, 'the lintel can occupy the block above the doorway')
      assert.equal(blockReason([], [p], x, y, z + 2).ok, false, 'a block through the leaf remains blocked')
    }
  }
})

test('doors support 短/长 heights (2 m default, 3 m) and flush wide leaves across specs, UI, models, placement, curtain sharing, and saves', () => {
  assert.deepEqual([...DOOR_HEIGHTS], [2, 3])
  assert.equal(DEFAULT_DOOR_HEIGHT, 2)
  assert.equal(DOOR_FRAME.meetGap, 0, 'wide double doors meet flush with no centre gap')
  assert.equal(doorHeightOf(undefined), 2)
  assert.equal(doorHeightOf(2), 2)
  assert.equal(doorHeightOf(3), 3)
  assert.equal(doorHeightOf(4), 2)
  assert.equal(doorHeightOf(99), 2)
  assert.equal(doorPanelHeight(2), 1.99)
  assert.equal(doorPanelHeight(3), 2.99)
  assert.equal(nextDoorHeight(2), 3)
  assert.equal(nextDoorHeight(3), 2)
  assert.equal(doorHeightLabel(2), '短')
  assert.equal(doorHeightLabel(3), '长')

  // Builder attributes expose width (Tab) and length 短/长 (Shift+Tab).
  useStore.setState({ doorWide: false, doorHeight: 2 })
  const attrs = moduleBuilderAttributes('door-steel-1', useStore.getState())
  const widthAttr = attrs.find((a) => a.kind === 'width')
  const lengthAttr = attrs.find((a) => a.kind === 'length')
  assert.equal(widthAttr?.shortcut, 'Tab')
  assert.equal(lengthAttr?.shortcut, 'Shift+Tab')
  assert.equal(lengthAttr?.label, '短')
  lengthAttr.activate()
  assert.equal(useStore.getState().doorHeight, 3)
  assert.equal(moduleBuilderAttributes('door-steel-1', useStore.getState()).find((a) => a.kind === 'length')?.label, '长')
  lengthAttr.activate()
  assert.equal(useStore.getState().doorHeight, 2)

  // Factory omits cfg.height at default 2 m and writes 3 for tall doors.
  const d2 = createModule('door-steel-1', 2, 2, 0, 'd2', 0, undefined, undefined, undefined, undefined, undefined, { doorHeight: 2 })
  const d3 = createModule('door-steel-1', 2, 2, 0, 'd3', 0, undefined, undefined, undefined, undefined, undefined, { doorHeight: 3 })
  const d3Wide = createModule('door-glass-2', 4, 2, 0, 'd3w', 0, undefined, undefined, undefined, undefined, undefined, { doorHeight: 3 })
  assert.deepEqual(d2.cfg, { variant: 'steel-1' })
  assert.deepEqual(d3.cfg, { variant: 'steel-1', height: 3 })
  assert.deepEqual(d3Wide.cfg, { variant: 'glass-2', height: 3 })

  // Ghost key & sweep family distinguish heights while preserving default 2 m key.
  assert.notEqual(moduleGhostKey(d2), moduleGhostKey(d3))
  assert.equal(sweepFamily(d2), 'door:steel-1')
  assert.equal(sweepFamily(d3), 'door:steel-1:3')
  assert.equal(sweepFamily(d3Wide), 'door:glass-2:3')
  assert.equal(sameSweepFamily(d2, d3), false)

  // Geometry bounds, ergonomic handle height, and clearance envelopes match 2/3 m.
  for (const h of [2, 3]) {
    const mod = createModule('door-wood-1', 0, 0, 0, `h${h}`, 0, undefined, undefined, undefined, undefined, undefined, { doorHeight: h })
    const built = build(mod)
    const expected = h - 0.01
    assert.ok(Math.abs(built.box.max.z - expected) < 1e-6, `height ${h}: box.max.z=${built.box.max.z}`)
    assert.ok(Math.abs(moduleEnvelope(mod).z1 - (1 + expected)) < 1e-6, `height ${h}: envelope z1`)
    assert.equal(blockReason([], [mod], 0, 0, h).ok, false, `height ${h}: block at z=${h} blocked by leaf`)
    assert.equal(blockReason([], [mod], 0, 0, h + 1).ok, true, `height ${h}: lintel at z=${h + 1} clears`)
    const lever = built.meshes.find((m) => m.name === 'door-lever')
    assert.ok(lever && Math.abs(lever.getWorldPosition(new THREE.Vector3()).z - 2) < 0.05, `height ${h}: lever stays at 1 m above floor`)
  }

  // Curtain-wall sharing: a 3 m door fits in a 3 m or 4 m curtain, not a 2 m curtain.
  const curtain2 = { id: 'g2', type: 'glass', x: 2, y: 2, z: 0, rot: 0, w: 3, cfg: { variant: '3x4', curtainHeight: 2 } }
  const curtain3 = { id: 'g3', type: 'glass', x: 2, y: 2, z: 0, rot: 0, w: 3, cfg: { variant: '3x4', curtainHeight: 3 } }
  const curtain4 = { id: 'g4', type: 'glass', x: 2, y: 2, z: 0, rot: 0, w: 3, cfg: { variant: '3x4' } }
  assert.equal(curtainDoorShare(curtain2, d3), false)
  assert.equal(curtainDoorShare(curtain3, d3), true)
  assert.equal(curtainDoorShare(curtain4, d3), true)

  // Save round-trip preserves 3 m height.
  const station = { name: 't', seed: 1, cells: flatStation(), modules: [d2, d3, d3Wide], lines: [] }
  const round = parse(serialize(station))
  assert.equal(round.ok, true)
  assert.deepEqual(round.state.modules, station.modules)
})




