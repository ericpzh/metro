import { equipmentReason, moveDropReason } from '../src/sim/placement.ts'
// Glass panels (装饰 玻璃板, §5.7): short sizes clad a wall; the 4 m sizes stand on a floor edge.
//
// Two things make the piece what it is, and both are mechanical rather than
// artistic — which is why they are pinned here rather than checked by eye:
//
//   * **The frame is the outer frame only.** A fence draws a post and a pair of
//     rails *per cell*; a glass panel draws one sill, one head and two end posts
//     around the whole run and **one pane** between them. `module-build` pins the
//     mesh count (five, at every size) and this file pins what those five are.
//   * **It has two mounting modes.** Short panels reserve a slab on the wall and
//     need backing on every course; 4 m panels reserve their full floor-edge cells
//     and do not need a wall. Their geometry and collision envelopes follow suit.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { DEFAULT_GLASS_VARIANT, GLASS_FRAME, GLASS_SPECS, GLASS_VARIANTS, glassModuleSpec, glassSpec, glassStandsOnFloor, glassWallCourses } from '../src/sim/glassPanels.ts'
import {
  autofaceWallMount,
  curtainCornerJoin,
  curtainShareCrossTile,
  curtainStackCell,
  curtainStackSupportedCell,
  edgeDecorCurtainOffset,
  edgeDecorCurtainShare,
  isEdgeDecor,
  isFloorCurtain,
  glassCells,
  doorCells,
  curtainDoorShare,
  snapCurtainToStack,
  snapDoorToCurtain,
  isWallMounted,
  moduleAt,
  moduleEnvelope,
  moduleFloorOk,
  moduleFootprint,
  moveCandidate,
  outdoorSurfaceLift,
  placementBlocked,
  placementColliders,
  wallMountCourses,
  wallMountMissing,
  wallSide,
  EDGE_DECOR_CURTAIN_SHIFT,
} from '../src/sim/placement.ts'
import { createModule, toState } from '../src/build/model.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { MODULE_OPTIONS, isDecorType, isGlassType, isWallMountedType, moduleLabel, useStore } from '../src/app/store.ts'
import { EquipmentTool } from '../src/app/tools/EquipmentTool.ts'
import { placementSurface } from '../src/app/tools/placementSurface.ts'
import { sameSweepFamily, sweepFamily } from '../src/app/sweep.ts'
import { moduleGhostKey } from '../src/render/moduleGhostKey.ts'
import { buildModule } from '../src/render/models.ts'
import { moduleLevels } from '../src/render/scene/systems/SceneSystem.ts'
import { moduleEditDelta } from '../src/render/moduleDependencies.ts'
import { splitWeldedBeamSpans } from '../src/render/models/pieces/GlassModel.ts'

const glass = (x, y, z = 0, rot = 0, id = 'glass-1', variant = '1x1') => ({
  id,
  type: 'glass',
  x,
  y,
  z,
  rot,
  w: glassSpec(variant).w,
  cfg: { variant },
})
const curtain = (x, y, z = 0, rot = 0, id = 'curtain-1', variant = '3x4', curtainHeight = 4) => ({
  id,
  type: 'glass',
  x,
  y,
  z,
  rot,
  w: glassModuleSpec(variant, curtainHeight).w,
  cfg: { variant, curtainHeight },
})
const door = (x, y, z = 0, rot = 0, id = 'door-1', w = 1) => ({
  id, type: 'door', x, y, z, rot, w, cfg: { variant: w === 2 ? 'steel-2' : 'steel-1' },
})

/**
 * `cells` floor blocks in a row at y = 0, with a wall column behind them at y = 1
 * standing `courses` metres high — the shape every wall-mounted piece is tested
 * against. The wall is at +y, so the piece that hangs on it is turned rot 2.
 */
function walled(courses = 4, cells = 3) {
  const out = []
  for (let x = 0; x < cells; x++) {
    out.push({ x, y: 0, z: 0, fill: 'solid' })
    for (let dz = 1; dz <= courses; dz++) out.push({ x, y: 1, z: dz, fill: 'solid' })
  }
  return out
}

test('ten sizes share one table: wall panels and tall floor-edge panels', () => {
  assert.equal(GLASS_VARIANTS.length, 10, 'six wall sizes and four tall floor-edge sizes')
  assert.deepEqual(
    GLASS_VARIANTS.map((v) => `${GLASS_SPECS[v].w}x${GLASS_SPECS[v].h}`),
    ['1x1', '2x1', '3x1', '1x2', '2x2', '3x2', '1x4', '2x4', '3x4', '4x4'],
    'the palette reads 1/2/3 cells at 1/2 m and 1/2/3/4 cells at 4 m',
  )
  // Every palette id is a real size, and every size is in the palette: a tile that
  // names a variant the table does not have is a piece that cannot be built.
  const paletteIds = MODULE_OPTIONS.filter((m) => isGlassType(m.id)).map((m) => m.id)
  assert.deepEqual(paletteIds, GLASS_VARIANTS.filter((v) => !v.endsWith('x4')).map((v) => `glass-${v}`), 'wall sizes stay in the glass submenu')
  for (const v of GLASS_VARIANTS) {
    const spec = glassSpec(v)
    assert.equal(spec.variant, v)
    assert.ok(spec.w >= 1 && spec.w <= 4, `${v}: a panel is one to four cells wide`)
    assert.ok([1, 2, 4].includes(spec.h), `${v}: a panel is 1, 2 or 4 m high`)
    assert.equal(glassStandsOnFloor(spec), spec.h === 4, `${v}: only the 4 m variants stand on a floor edge`)
    assert.ok(spec.label.includes(`${spec.w}×${spec.h}`), `${v}: its label says its size (${spec.label})`)
  }
  assert.equal(glassSpec(undefined).variant, DEFAULT_GLASS_VARIANT, 'a legacy module is the 1 × 1 band')
  assert.equal(glassSpec('nonsense').variant, DEFAULT_GLASS_VARIANT)
})

test('the factory builds a panel of its size, centred on the hovered cell', () => {
  const one = createModule('glass-2x1', 5, 6, 0, 'g1', 0)
  assert.equal(one.type, 'glass')
  assert.equal(one.w, 2)
  assert.deepEqual(one.cfg, { variant: '2x1' })
  // A two-cell panel grows evenly either side of the pointer, like a billboard's
  // run: the pointer names the middle of the window, not its west end.
  assert.ok(one.x <= 5 && one.x + one.w > 5, `a 2-cell run covers the hovered cell (x=${one.x})`)
  // A bare `glass` (an old caller) is the default size, and an id the palette does
  // not offer is refused rather than minted with a size nobody chose.
  assert.deepEqual(createModule('glass', 5, 6, 0, 'g2', 0).cfg, { variant: DEFAULT_GLASS_VARIANT })
  assert.equal(createModule('glass-nonsense', 5, 6, 0, 'g3', 0), null)
  // A **placed** module with a variant this build does not know still draws: the
  // spec table answers with the default, so a save from a later build keeps its wall.
  assert.equal(glassSpec('nonsense').variant, DEFAULT_GLASS_VARIANT)
})

test('short panels reserve the wall slab; tall panels reserve their floor edge', () => {
  const band = moduleEnvelope(glass(2, 3, 0, 0, 'g', '2x1'))
  // Flat against the wall at rot 0, which is the local −y face: the thin axis is y,
  // and the housing keeps the wall's own quarter of the cell (`PANEL_DEPTH` in from the
  // wall's face at y = 3), so the room in front of the panel is not the panel's.
  assert.deepEqual([band.x0, band.x1], [2, 4], 'the run is two cells wide')
  assert.ok(Math.abs(band.y0 - 3) < 1e-9 && Math.abs(band.y1 - 3.25) < 1e-9, `the housing hugs the wall (y ${band.y0}–${band.y1})`)
  // It is cladding: the band starts at the floor top and rises the panel's height.
  assert.equal(band.z0, 1, 'the sill sits on the floor')
  assert.equal(band.z1, 2, 'and the head at 1 m for a 1x1')
  const tall = moduleEnvelope(glass(2, 3, 0, 0, 'g', '1x2'))
  assert.equal(tall.z1, 3, 'a 1×2 window reaches 2 m')
  const standing = moduleEnvelope(glass(2, 3, 0, 0, 'g', '3x4'))
  assert.deepEqual([standing.x0, standing.x1, standing.y0, standing.y1, standing.z0, standing.z1], [2, 5, 3, 3.25, 1, 5], 'the 3×4 panel is a thin strip on its leading edge, four metres tall')
  assert.equal(isWallMounted(glass(2, 3, 0, 0, 'g', '3x4')), false, 'a tall panel does not require a backing wall')
  assert.equal(isWallMounted(glass(2, 3, 0, 0, 'g', '3x2')), true, 'a short panel remains wall-mounted')
  // A quarter-turn swaps which axis is thin, and the run follows it.
  const turned = moduleEnvelope(glass(2, 3, 0, 1, 'g', '2x1'))
  assert.ok(Math.abs(turned.x0 - 2.75) < 1e-9 && Math.abs(turned.x1 - 3) < 1e-9, `rot 1 hugs the +x wall (x ${turned.x0}–${turned.x1})`)
  assert.deepEqual([turned.y0, turned.y1], [3, 5], 'and the run lies on y')
})

test('the run is the panel: every cell of it is the footprint and the base', () => {
  assert.deepEqual(glassCells(glass(2, 3, 0, 0, 'g', '3x1')), [
    [2, 3, 0],
    [3, 3, 0],
    [4, 3, 0],
  ])
  assert.deepEqual(glassCells(glass(2, 3, 0, 1, 'g', '3x1')), [
    [2, 3, 0],
    [2, 4, 0],
    [2, 5, 0],
  ])
  assert.deepEqual(moduleFootprint(glass(2, 3, 0, 0, 'g', '2x1')), [
    [2, 3],
    [3, 3],
  ])
})

test('only short panels need a wall backing every course they cross', () => {
  assert.deepEqual(glassWallCourses(glassSpec('1x1')), [0], 'a 1 m band wants the first course')
  assert.deepEqual(glassWallCourses(glassSpec('3x2')), [0, 1], 'a 2 m window wants two')
  assert.deepEqual(wallMountCourses(glass(0, 0, 0, 2, 'g', '1x2')), [0, 1])

  const floor = walled(0).filter((c) => c.z === 0)
  assert.equal(wallMountMissing(floor, glass(0, 0, 0, 2, 'g', '1x1')), true, 'no wall at all refuses the panel')
  const oneCourse = walled(1)
  assert.equal(wallMountMissing(oneCourse, glass(0, 0, 0, 2, 'g', '1x1')), false, 'a 1 m wall carries the 1 m band')
  assert.equal(wallMountMissing(oneCourse, glass(0, 0, 0, 2, 'g', '1x2')), true, 'and refuses the 2 m window')
  const twoCourses = walled(2)
  assert.equal(wallMountMissing(twoCourses, glass(0, 0, 0, 2, 'g', '1x2')), false, 'two courses carry the window')
  assert.equal(wallMountMissing(floor, glass(0, 0, 0, 2, 'g', '2x4')), false, 'a standing panel needs no backing wall')
  // A multi-cell run needs a wall behind **every** cell of it, or the window hangs
  // off the end of the wall. At rot 2 the run lies along −x from the anchor, so a
  // 2-cell panel anchored at x = 1 covers x = 1 and x = 0.
  const oneCell = walled(2, 1)
  assert.equal(wallMountMissing(oneCell, glass(1, 0, 0, 2, 'g', '2x1')), true, 'a 2-cell panel needs 2 backed cells')
  assert.equal(wallMountMissing(walled(2, 2), glass(1, 0, 0, 2, 'g', '2x1')), false)
  assert.deepEqual(glassCells(glass(1, 0, 0, 2, 'g', '2x1')), [
    [1, 0, 0],
    [0, 0, 0],
  ], 'the run lies along the wall, and −x is that way at rot 2')
})

test('a wall panel turns itself to the wall that backs it', () => {
  // The wall is at +y, so rot 2 is the turn that hangs: the panel is an **output** of
  // the wall, never something R has to be pressed into beforehand.
  const off = glass(0, 0, 0, 0, 'g', '1x1')
  const faced = autofaceWallMount(walled(), off)
  assert.equal(faced.rot, 2, `the panel turns to face its wall (rot ${faced.rot})`)
  assert.deepEqual(wallSide(faced.rot), [0, 1], 'and its wall is the +y neighbour')
  assert.equal(wallMountMissing(walled(), faced), false)
  // A turn that already hangs is kept, so a panel deliberately flipped between two
  // walls is not spun back.
  assert.equal(autofaceWallMount(walled(), glass(0, 0, 0, 2, 'g', '1x1')).rot, 2)
})

test('two panels may not share a cell, and neighbours may not', () => {
  assert.equal(placementBlocked([glass(2, 2, 0, 0, 'a', '1x1')], glass(2, 2, 0, 0, 'b', '1x1')), true)
  assert.equal(placementBlocked([glass(2, 2, 0, 0, 'a', '1x1')], glass(3, 2, 0, 0, 'b', '1x1')), false)
  // A 1 m panel standing on the floor and a bench against the same wall want the
  // same metre of air, so the pair collides — the bench is not "under" the band.
  assert.equal(placementBlocked([glass(2, 2, 0, 0, 'a', '1x1')], { id: 'b', type: 'bench', x: 2, y: 2, z: 0, w: 1, cfg: {} }), true)
})

test('four 玻璃幕墙 sides fit on one tile, but a same-facing duplicate does not', () => {
  const sides = [0, 1, 2, 3].map((rot) => curtain(2, 2, 0, rot, `side-${rot}`, '1x4', 2))
  for (const panel of sides) {
    const others = sides.filter((other) => other.id !== panel.id)
    assert.equal(curtainShareCrossTile(panel, others[0]), true, 'opposite sides and corners share the tile')
    assert.equal(placementBlocked(others, panel), false, `rotation ${panel.rot} fits beside all three other sides`)
    assert.equal(moduleEnvelope(panel).z1, 3, 'the 2 m curtain remains floor-standing')
  }
  assert.equal(placementBlocked(sides, curtain(2, 2, 0, 0, 'duplicate', '1x4', 2)), true, 'a second panel on the same side still overlaps')
  assert.equal(placementBlocked([sides[0]], curtain(2, 2, 0, 2, 'opposite', '1x4', 3)), false, 'opposite-facing sides can share a tile')
})

test('a corner join drops the intersecting end post and shortens both rails', () => {
  const horizontal = curtain(2, 2, 0, 0, 'horizontal', '1x4', 3)
  const vertical = curtain(2, 2, 0, 1, 'vertical', '1x4', 3)
  assert.deepEqual(curtainCornerJoin(vertical, horizontal), ['start'], 'the vertical start post enters the horizontal frame')

  const { mats, meshes } = build(vertical, [horizontal, vertical])
  const verticalBeams = meshes.filter((mesh) => mesh.userData.glassPart === 'beam' && mesh.material === mats.curtainSteel && mesh.geometry.parameters.depth > GLASS_FRAME.rail * 2)
  const uniqueMullionXs = [...new Set(verticalBeams.map((m) => Math.round(m.position.x * 1000) / 1000))]
  assert.equal(uniqueMullionXs.length, 1, 'one of the two intersecting end mullions is removed')
  const horizontalBeams = meshes.filter((mesh) => mesh.userData.glassPart === 'beam' && mesh.material === mats.curtainSteel && Math.abs(mesh.geometry.parameters.depth - GLASS_FRAME.rail) < 1e-6)
  assert.equal(horizontalBeams.length, 2, 'the sill and head transoms remain')
  const expectedTrimmed = 1 - GLASS_FRAME.depth - GLASS_FRAME.post
  for (const rail of horizontalBeams) {
    assert.ok(Math.abs(rail.geometry.parameters.width - expectedTrimmed) < 1e-6, `both transoms stop flush at the joined curtain depth (${rail.geometry.parameters.width} vs ${expectedTrimmed})`)
  }
})

test('a fence shares parallel wall glass and may cross a floor-standing curtain', () => {
  // A 围栏 runs through the middle of its tile while wall-mounted 玻璃板 hugs an
  // edge, so those share only when parallel. A floor-standing 玻璃幕墙 explicitly
  // joins a 围栏 on the same tile, even when their frames cross.
  const fence = (x, y, rot, id = 'f') => ({ id, type: 'fence', x, y, z: 0, rot, cfg: {} })
  assert.equal(placementBlocked([fence(2, 2, 0)], glass(2, 2, 0, 0, 'g', '1x1')), false, 'parallel band shares the tile')
  assert.equal(placementBlocked([fence(2, 2, 0)], glass(2, 2, 0, 1, 'g', '1x1')), true, 'crossing band is refused')
  assert.equal(placementBlocked([fence(2, 2, 1)], glass(2, 2, 0, 1, 'g', '1x1')), false, 'parallel band the other way shares it too')
  assert.equal(placementBlocked([fence(2, 2, 0)], glass(2, 2, 0, 0, 'g', '3x4')), false, 'parallel curtain shares the tile')
  assert.equal(placementBlocked([fence(2, 2, 0)], glass(2, 2, 0, 1, 'g', '3x4')), false, 'crossing curtain joins on its tile')
  assert.equal(placementBlocked([glass(2, 2, 0, 1, 'g', '3x4')], fence(2, 2, 0)), false, 'the curtain may be placed over a crossing fence')
  assert.equal(placementBlocked([fence(2, 2, 1)], glass(2, 2, 0, 1, 'g', '2x4')), false, 'parallel curtain the other way shares it too')
  assert.equal(placementBlocked([fence(2, 2, 0)], glass(2, 2, 0, 1, 'g', '1x1')), true, 'crossing wall-mounted glass remains blocked')
})

test('edge decor backed against a curtain shares its tile, shifted towards the centre', () => {
  // Floor decor drawn offset against a wall (bin, 灭火器, shelf, TVM, vending)
  // may lean its back on a floor-standing 玻璃幕墙 in the same tile. The backs
  // coincide on one tile edge — opposite turns — so the piece steps towards the
  // tile centre to clear the glazing.
  const decor = (type, x, y, rot, id = `${type}-1`) => ({ id, type, x, y, z: 0, rot, cfg: {} })
  const wall = glass(2, 2, 0, 0, 'wall', '1x1')
  const southCurtain = curtain(2, 2, 0, 0, 'curtain-s', '1x4', 2)
  const fireSouth = decor('extinguisher', 2, 2, 2, 'fire-s')
  assert.equal(isEdgeDecor(fireSouth), true, 'a 灭火器 is edge decor')
  assert.equal(isEdgeDecor({ type: 'bench' }), false, 'a bench is centred, not edge decor')
  assert.equal(edgeDecorCurtainShare(southCurtain, fireSouth), true, 'opposite turns share the south edge')
  assert.equal(edgeDecorCurtainShare(fireSouth, southCurtain), true, 'either side of the pair')
  assert.equal(placementBlocked([southCurtain], fireSouth), false, 'the cabinet leans on the curtain')
  assert.equal(placementBlocked([fireSouth], southCurtain), false, 'either placement order')
  assert.deepEqual(edgeDecorCurtainOffset([southCurtain], fireSouth), [0, EDGE_DECOR_CURTAIN_SHIFT], 'the cabinet steps north towards its tile centre')
  assert.deepEqual(edgeDecorCurtainOffset([], fireSouth), [0, 0], 'standing alone it keeps its wall offset')
  // The other three edges read the same way, and every edge-decor type shares them.
  for (const rot of [0, 1, 2, 3]) {
    const edge = curtain(5, 5, 0, rot, `curtain-${rot}`, '1x4', 2)
    const back = decor('extinguisher', 5, 5, (rot + 2) % 4, `fire-${rot}`)
    assert.equal(edgeDecorCurtainShare(edge, back), true, `rot ${rot} curtain backs rot ${(rot + 2) % 4} decor`)
    assert.equal(placementBlocked([edge], back), false, `rot ${rot} pair shares its tile`)
    const [sx, sy] = wallSide(back.rot)
    assert.deepEqual(edgeDecorCurtainOffset([edge], back), [sx * EDGE_DECOR_CURTAIN_SHIFT, sy * EDGE_DECOR_CURTAIN_SHIFT])
    for (const type of ['bin', 'extinguisher', 'shelf', 'tvm', 'vending']) {
      const piece = decor(type, 5, 5, (rot + 2) % 4, `${type}-${rot}`)
      assert.equal(placementBlocked([edge], piece), false, `${type} backs rot ${rot} curtain`)
    }
  }
  // Anything else stays refused: the wrong turn, another tile, another storey,
  // and a wall-mounted panel that is cladding rather than a curtain to lean on.
  assert.equal(edgeDecorCurtainShare(southCurtain, decor('extinguisher', 2, 2, 0, 'fire-n')), false, 'the far edge is not backed')
  assert.equal(placementBlocked([southCurtain], decor('extinguisher', 2, 2, 0, 'fire-n')), true, 'the far edge still collides')
  assert.equal(placementBlocked([southCurtain], decor('extinguisher', 2, 2, 1, 'fire-e')), true, 'a side edge still collides')
  assert.equal(edgeDecorCurtainShare(southCurtain, decor('extinguisher', 3, 2, 2, 'fire-away')), false, 'another tile is not the same tile')
  assert.equal(edgeDecorCurtainShare(southCurtain, { ...fireSouth, z: 5 }), false, 'another storey is not the same tile')
  assert.equal(edgeDecorCurtainShare(wall, fireSouth), false, 'a wall-mounted panel takes no leaning furniture')
  assert.equal(placementBlocked([wall], fireSouth), true, 'against wall glass the cabinet stays refused')
  // The shifted cabinet stays inside its reserved cell, clear of the glazing.
  const originCurtain = curtain(0, 0, 0, 0, 'curtain-o', '1x4', 2)
  const originFire = decor('extinguisher', 0, 0, 2, 'fire-o')
  const { box: shifted } = build(originFire, [originCurtain, originFire])
  assert.ok(shifted.min.x >= -0.5 && shifted.max.x <= 0.5 && shifted.min.y >= -0.5 && shifted.max.y <= 0.5, 'the shifted cabinet stays in its tile')
  const { box: plain } = build(originFire, [originFire])
  assert.ok(Math.abs(shifted.min.y - plain.min.y - EDGE_DECOR_CURTAIN_SHIFT) < 1e-9, 'the model steps exactly the placement shift')
})

test('a panel shares the turning cell of a fence run on the sides no arm reaches', () => {
  // A turning cell draws only the halves it reaches (E+N is a quarter, not a
  // full strip), so a panel on a side no arm touches is clearance while one
  // across a run exit is refused — whichever was placed first.
  const fence = (x, y, rot, id) => ({ id, type: 'fence', x, y, z: 0, rot, cfg: {} })
  const corner = [fence(2, 2, 0, 'f'), fence(3, 2, 0, 'e'), fence(2, 3, 1, 'n')]
  assert.equal(placementBlocked(corner, glass(2, 2, 0, 0, 'g', '1x1')), false, 'south of an E+N corner is free')
  assert.equal(placementBlocked(corner, glass(2, 2, 0, 3, 'g', '1x1')), false, 'west of it is free too')
  assert.equal(placementBlocked(corner, glass(2, 2, 0, 2, 'g', '1x1')), true, 'north blocks the N exit')
  assert.equal(placementBlocked(corner, glass(2, 2, 0, 1, 'g', '1x1')), true, 'east blocks the E exit')
  const tee = [...corner, fence(1, 2, 0, 'w')]
  assert.equal(placementBlocked(tee, glass(2, 2, 0, 0, 'g', '1x1')), false, 'south of a T is still free')
  assert.equal(placementBlocked(tee, glass(2, 2, 0, 2, 'g', '1x1')), true, 'its N exit is not')
  // The other build order answers alike: a fence lifted into the corner reads
  // the arms it will draw, and a run joined toward glass is refused with it.
  assert.equal(placementBlocked([glass(2, 2, 0, 0, 'g', '1x1'), fence(3, 2, 0, 'e'), fence(2, 3, 1, 'n')], fence(2, 2, 0, 'f')), false)
  assert.equal(placementBlocked([glass(2, 2, 0, 2, 'g', '1x1'), fence(3, 2, 0, 'e'), fence(2, 3, 1, 'n')], fence(2, 2, 0, 'f')), true)
  const straight = [fence(2, 2, 0, 'f'), fence(1, 2, 0, 'w')]
  assert.equal(placementBlocked([...straight, glass(2, 2, 0, 2, 'g', '1x1')], fence(2, 3, 0, 'c')), true, 'joining north turns the run into its panel')
  assert.equal(placementBlocked([...straight, glass(2, 2, 0, 0, 'g', '1x1')], fence(2, 3, 0, 'c')), false, 'joining away from it stays legal')
})

test('first and repeated glass collision checks use bounded station scans with thousands of fences', () => {
  let iterations = 0
  const remote = Array.from({ length: 2048 }, (_, i) => createModule('fence', 100 + i, 100, 0, `remote-${i}`))
  const local = [createModule('fence', 2, 2, 0, 'corner'), createModule('fence', 3, 2, 0, 'east'), createModule('fence', 2, 3, 0, 'north', 1)]
  const modules = new Proxy([...remote, ...local], {
    get(target, key, receiver) {
      if (key === Symbol.iterator) iterations++
      return Reflect.get(target, key, receiver)
    },
  })
  for (let pass = 0; pass < 2; pass++) {
    const before = iterations
    assert.deepEqual(placementColliders(modules, curtain(2, 2)), [], 'floor curtain still joins crossing fences')
    assert.deepEqual(placementColliders(modules, glass(2, 2, 0, 2)), [local[0]], 'north arm blocks wall glass even outside its nominal horizontal envelope')
    assert.deepEqual(placementColliders(modules, glass(2, 2, 0, 0)), [], 'south of the turning fence stays clear')
    assert.ok(iterations - before <= 8, 'cold and warm verdicts never scan the station per fence or per neighbour')
  }
  const changed = modules.filter(m => m.id !== 'north')
  assert.deepEqual(placementColliders(changed, glass(2, 2, 0, 2)), [], 'removing the north neighbour invalidates the connection index')
})

test('a glass panel is found from its own cell, and the palette files it under 装饰', () => {
  assert.equal(moduleAt([glass(2, 2, 0, 0, 'g', '1x1')], 2, 2, 0)?.id, 'g')
  assert.equal(moduleAt([glass(2, 2, 0, 0, 'g', '2x1')], 3, 2, 0)?.id, 'g', 'found from the far cell of its run')
  assert.equal(moduleAt([glass(2, 2, 0, 0, 'g', '1x1')], 2, 3, 0), undefined)
  for (const v of GLASS_VARIANTS) {
    assert.equal(isGlassType(`glass-${v}`), true)
    assert.equal(isDecorType(`glass-${v}`), true, 'the rail files it under 装饰')
    assert.equal(isWallMountedType(`glass-${v}`), true, 'and its tool is the wall-mounting one')
    assert.equal(moduleLabel('glass'), '玻璃板')
  }
})

test('both pieces round-trip the save', () => {
  const station = {
    name: 't',
    seed: 1,
    cells: walled(),
    modules: [glass(0, 0, 0, 2, 'g1', '2x1'), glass(2, 0, 0, 2, 'g2', '1x2')],
    lines: [],
  }
  const r = parse(serialize(station))
  assert.equal(r.ok, true)
  assert.deepEqual(r.state.modules, station.modules)
})

test('a door snaps to the curtain axis and shares only its fitted run', () => {
  const curtain = glass(10, 20, 0, 1, 'curtain', '3x4')
  const panels = glassCells(curtain)
  const fitted = snapDoorToCurtain(door(0, 0, 0, 0, 'entry', 2), curtain, panels[2].slice(0, 2))
  assert.equal(fitted.rot, curtain.rot, 'the curtain sets the door rotation')
  assert.deepEqual(doorCells(fitted), panels.slice(1, 3), 'a double door centres on the hovered panel and stays inside the run')
  assert.equal(curtainDoorShare(curtain, fitted), true, 'the fitted double door shares the curtain run')
  assert.equal(placementBlocked([curtain], fitted), false, 'the fitted panel and door can occupy the same tile')
  const crosswise = { ...fitted, rot: 0 }
  assert.equal(curtainDoorShare(curtain, crosswise), false, 'a crosswise door is not a fitting')
  assert.equal(placementBlocked([curtain], crosswise), true, 'unfitted overlaps remain blocked')
})

test('a drag sweep takes the same size, and leaves the others', () => {
  assert.equal(sweepFamily(glass(0, 0, 0, 0, 'a', '2x1')), 'glass:2x1:')
  assert.equal(sameSweepFamily(glass(0, 0, 0, 0, 'a', '2x1'), glass(1, 0, 0, 3, 'b', '2x1')), true)
  assert.equal(sameSweepFamily(glass(0, 0, 0, 0, 'a', '2x1'), glass(1, 0, 0, 0, 'b', '1x1')), false)
  assert.equal(sameSweepFamily(curtain(0, 0, 0, 0, 'short'), curtain(1, 0, 0, 2, 'short-2')), true, 'same-width, same-height curtains sweep together')
  assert.equal(sameSweepFamily(curtain(0, 0, 0, 0, 'short'), curtain(1, 0, 0, 2, 'medium', '3x4', 3)), false, 'different curtain heights remain separate sweep families')
})

test('a different size is a different hover ghost, so the palette click redraws it', () => {
  // The ghost is skipped when its key matches the one already drawn: a size left out
  // of the key would leave a 1 × 1 band under the pointer after picking the 3 × 2.
  assert.notEqual(moduleGhostKey(glass(2, 2, 0, 0, 'a', '1x1')), moduleGhostKey(glass(2, 2, 0, 0, 'b', '3x2')))
  // The cell and the rotation are the key's own, as for every piece.
  assert.notEqual(moduleGhostKey(glass(2, 2, 0, 0, 'a', '1x1')), moduleGhostKey(glass(3, 2, 0, 0, 'a', '1x1')))
})

/* ------------------------------------------------------------------ the model */

/**
 * Build one panel with the lightest context it needs: a lazily minted material per
 * name (so a mesh can be recognised by the material it was handed). The glass builder
 * draws no canvas, so no station and no DOM are involved.
 */
function build(mod, modules = [mod]) {
  const mats = new Proxy({}, { get: (t, k) => (t[k] ??= new THREE.MeshStandardMaterial({ name: String(k) })) })
  const group = buildModule(mod, { mats, data: { name: 't', seed: 1, cells: [], modules, lines: [] }, trackCells: new Set(), finish: () => mats.steel })
  const meshes = []
  group.traverse((o) => {
    if (o.isMesh) meshes.push(o)
  })
  // The module sits at (0, 0, 0): take the cell centre and the block top back off, so
  // every measurement below is in the panel's own frame (0 = the floor top).
  const box = new THREE.Box3().setFromObject(group).translate(new THREE.Vector3(-0.5, -0.5, -1))
  return { mats, meshes, box }
}

test('the 3D outer frame wraps double-layer IGU glass with unstretched metric UVs and welding gaps', () => {
  for (const variant of GLASS_VARIANTS) {
    const spec = glassSpec(variant)
    const { mats, meshes, box } = build(glass(0, 0, 0, 0, 'g', variant))
    const outerPanes = meshes.filter((m) => m.userData.glassPart === 'glass-outer')
    const innerPanes = meshes.filter((m) => m.userData.glassPart === 'glass-inner')
    assert.equal(outerPanes.length, 1, `${variant}: one continuous outer glass pane across the run`)
    assert.equal(innerPanes.length, 1, `${variant}: one matching inner glass pane for double-layer IGU`)
    assert.equal(outerPanes[0].material, mats.curtainGlass, `${variant}: outer pane uses curtainGlass`)
    assert.equal(innerPanes[0].material, mats.curtainGlassInner, `${variant}: inner pane uses curtainGlassInner`)
    assert.equal(outerPanes[0].userData.glassPane, true, `${variant}: primary outer pane is marked for glass queries`)
    // Verify clear air cavity separating the two glass layers.
    const paneGap = Math.abs(outerPanes[0].position.y - innerPanes[0].position.y) - GLASS_FRAME.glassSheet
    assert.ok(Math.abs(paneGap - GLASS_FRAME.glassGap) < 1e-6, `${variant}: double-layer glass maintains ${GLASS_FRAME.glassGap} m air gap (${paneGap})`)
    // Verify warm-edge spacer and EPDM gaskets exist around the opening.
    assert.equal(meshes.filter((m) => m.userData.glassPart === 'spacer').length, 4, `${variant}: 4-sided warm-edge IGU spacer`)
    assert.equal(meshes.filter((m) => m.userData.glassPart === 'gasket').length, 8, `${variant}: interior & exterior EPDM glazing gaskets`)

    const { depth, rail, post, uvScale } = GLASS_FRAME
    assert.ok(Math.abs(box.max.z - spec.h) < 1e-6, `${variant}: drawn ${spec.h} m tall, as reserved`)
    assert.ok(Math.abs(box.min.z) < 1e-6, `${variant}: the sill stands on the floor`)
    assert.ok(Math.abs(box.max.x - box.min.x - spec.w) < 1e-6, `${variant}: the run is ${spec.w} cells of ${spec.w} m`)
    assert.ok(Math.abs(box.max.y - box.min.y - depth) < 1e-6, `${variant}: the 3D assembly is ${depth} m deep`)
    if (glassStandsOnFloor(spec)) {
      assert.ok(box.min.y <= -0.49 && box.max.y < 0, `${variant}: frame sits along the tile's leading edge`)
    } else {
      assert.ok(box.min.y <= -0.49 && box.max.y < -0.3, `${variant}: bolted flat to the −y wall (y ${box.min.y}..${box.max.y})`)
    }

    // Outer frame only: vertical mullions stand strictly at the two run ends, nothing in between.
    const mullionBeams = meshes.filter((m) => m.userData.glassPart === 'beam' && Math.abs(m.geometry.parameters.width - post) < 1e-6 && Math.abs(m.geometry.parameters.depth - rail) > 1e-4)
    const uniqueMullionXs = [...new Set(mullionBeams.map((m) => Math.round(m.position.x * 1000) / 1000))].sort((a, b) => a - b)
    assert.deepEqual(
      uniqueMullionXs,
      [-(spec.w / 2 - post / 2), spec.w / 2 - post / 2].map((n) => Math.round(n * 1000) / 1000),
      `${variant}: mullions stand only at the run's two ends`,
    )

    // Unstretched metric UVs on every steel beam and anodized exterior cover cap.
    for (const m of meshes.filter((mesh) => mesh.userData.glassPart === 'beam' || mesh.userData.glassPart === 'cap')) {
      const uv = m.geometry.getAttribute('uv')
      let maxU = 0
      let maxV = 0
      for (let i = 0; i < uv.count; i++) {
        maxU = Math.max(maxU, uv.getX(i))
        maxV = Math.max(maxV, uv.getY(i))
      }
      const longestDim = Math.max(m.geometry.parameters.width, m.geometry.parameters.height, m.geometry.parameters.depth)
      assert.ok(Math.abs(maxV - longestDim / uvScale) < 1e-4, `${variant}: grain UV V (${maxV}) matches physical length / uvScale (${longestDim / uvScale}) with zero stretching`)
      assert.ok(maxU > 0 && maxU <= longestDim / uvScale + 1e-4, `${variant}: cross-section UV U stays metric (${maxU})`)
    }

    // Welding gaps on long beams (> weldMaxSpan): split into multiple segments with recessed weld-backing.
    const expectedVerticalSegs = splitWeldedBeamSpans(0, spec.h).spans.length
    const expectedHorizontalSegs = splitWeldedBeamSpans(-(spec.w / 2 - post), spec.w / 2 - post).spans.length
    const weldBackings = meshes.filter((m) => m.userData.glassPart === 'weld-backing')
    const expectedTotalGaps = 2 * (expectedVerticalSegs - 1) + 2 * (expectedHorizontalSegs - 1)
    assert.equal(weldBackings.length, expectedTotalGaps, `${variant}: recessed welding gaps match long steel spans (${expectedTotalGaps})`)
  }
})

test('a fitted door replaces the lower double-layer glass only across its own tiles', () => {
  const curtainMod = glass(0, 0, 0, 0, 'curtain', '2x4')
  const entry = door(0, 0, 0, 0, 'entry')
  assert.equal(curtainDoorShare(curtainMod, entry), true)
  const { meshes } = build(curtainMod, [curtainMod, entry])
  const outerPanes = meshes.filter((m) => m.userData.glassPart === 'glass-outer')
  const innerPanes = meshes.filter((m) => m.userData.glassPart === 'glass-inner')
  assert.equal(outerPanes.length, 2, 'the upper curtain outer pane and uncovered lower outer pane remain')
  assert.equal(innerPanes.length, 2, 'both openings remain double-layer glazed')
  assert.ok(outerPanes.every((m) => m.userData.glassPane === true))
  assert.ok(outerPanes.some((m) => m.position.z > 2.5), 'upper glass spans above the 1.99 m door')
  assert.ok(outerPanes.some((m) => m.position.x > 0 && m.position.z < 1.5), 'the uncovered bay retains its lower glass')
})

test('a multi-cell glass panel has no intermediate mullions unlike a row of fences', () => {
  const { meshes } = build(glass(0, 0, 0, 0, 'g', '3x1'))
  const mullions = meshes.filter((m) => m.userData.glassPart === 'beam' && Math.abs(m.geometry.parameters.width - GLASS_FRAME.post) < 1e-6 && m.geometry.parameters.depth > GLASS_FRAME.rail * 2)
  const xs = [...new Set(mullions.map((m) => Math.round(m.position.x * 1000) / 1000))]
  assert.equal(xs.length, 2, 'a 3-cell glass panel has only two outer end mullions, never cell-seam posts')
  assert.equal(meshes.filter((m) => m.userData.glassPart === 'glass-outer').length, 1, 'one continuous outer pane spans all 3 cells')
})

test('floor-standing 玻璃幕墙 stacks vertically into full multi-row facade grids', () => {
  const floor = [
    { x: 0, y: 0, z: 0, fill: 'solid' },
    { x: 1, y: 0, z: 0, fill: 'solid' },
    { x: 2, y: 0, z: 0, fill: 'solid' },
    { x: 3, y: 0, z: 0, fill: 'solid' },
  ]
  const row0Left = curtain(0, 0, 0, 0, 'c-0-0', '2x4', 4)
  const row0Right = curtain(2, 0, 0, 0, 'c-0-1', '2x4', 4)
  const floating = curtain(0, 0, 4, 0, 'c-float', '2x4', 4)
  assert.equal(isFloorCurtain(row0Left), true)
  assert.equal(moduleFloorOk(floor, [], floating), false, 'a floating curtain wall without lower support is refused')
  assert.equal(equipmentReason(floor, [], floating), 'floor')

  // Stacking directly on top of coplanar lower curtains is allowed across multiple rows.
  const row1Left = curtain(0, 0, 4, 0, 'c-1-0', '2x4', 4)
  const row1Right = curtain(2, 0, 4, 0, 'c-1-1', '2x4', 4)
  assert.equal(curtainStackSupportedCell([row0Left, row0Right], 0, 0, 4, 0), true)
  assert.equal(moduleFloorOk(floor, [row0Left, row0Right], row1Left), true, 'row 2 rests on row 1 head rail')
  assert.equal(equipmentReason(floor, [row0Left, row0Right], row1Left), '')
  assert.equal(equipmentReason(floor, [row0Left, row0Right, row1Left], row1Right), '')

  // A 3rd stacked row rests on row 2, and a wide 4 m curtain spans across two 2 m lower curtains.
  const row2Span = curtain(0, 0, 8, 0, 'c-2-span', '4x4', 4)
  assert.equal(equipmentReason(floor, [row0Left, row0Right, row1Left, row1Right], row2Span), '', 'mixed-width curtain spans two coplanar lower curtains')

  // Misaligned rotation or floating gap remains refused.
  assert.equal(equipmentReason(floor, [row0Left, row0Right], curtain(0, 0, 4, 1, 'c-rot', '2x4', 4)), 'floor', 'perpendicular rotation without floor is refused')
  assert.equal(equipmentReason(floor, [row0Left, row0Right], curtain(0, 0, 5, 0, 'c-gap', '2x4', 4)), 'floor', 'vertical gap above lower curtain is refused')

  // 2 m stacked on 2 m also works cleanly and stays on storey 0 while 4 m stacked at z=4 belongs to storey 1.
  const short0 = curtain(0, 0, 0, 0, 's-0', '2x4', 2)
  const short1 = curtain(0, 0, 2, 0, 's-1', '2x4', 2)
  assert.equal(equipmentReason(floor, [short0], short1), '', '2 m curtain stacks on 2 m curtain')
  assert.deepEqual(moduleLevels(short1, 0, 5), [0], 'stacked 2 m curtain (3..5 m) stays on storey 0')
  assert.deepEqual(moduleLevels(row1Left, 0, 5), [5], 'stacked 4 m curtain (5..9 m) belongs to storey 1')

  // Stacked corner joins at z = 4 share the corner cleanly.
  const cornerFloor = [...floor, { x: 0, y: 1, z: 0, fill: 'solid' }]
  const basePerp = curtain(0, 0, 0, 1, 'c-perp-0', '2x4', 4)
  const stackedPerp = curtain(0, 0, 4, 1, 'c-perp-1', '2x4', 4)
  assert.equal(equipmentReason(cornerFloor, [row0Left, basePerp, row1Left], stackedPerp), '', 'stacked corner curtain joins cleanly at z=4')
  assert.deepEqual(curtainCornerJoin(stackedPerp, row1Left), ['start'], 'stacked corner trims the intersecting end mullion')

  // Surface snapping & run clamping: exterior-edge hit points project cleanly onto host run cells.
  assert.deepEqual(curtainStackCell(row0Left, [1.4, -0.0001, 2.5]), [1, 0], 'exterior edge float epsilon stays on host cell')
  const snappedHit = placementSurface(
    { modules: [row0Left] },
    'curtain-wall',
    { cell: [1, -1, 2], place: [1, -1, 2], solid: true, normal: [0, -1, 0], point: [1.4, -0.0001, 2.5], moduleId: row0Left.id },
  )
  assert.deepEqual(snappedHit.cell, [1, 0, 4], 'placementSurface snaps directly onto host head rail elevation')
  const snappedMod = snapCurtainToStack(curtain(1, 0, 4, 1, 'c-new', '2x4', 4), row0Left, [1, 0], [row0Left], floor)
  assert.deepEqual([snappedMod.x, snappedMod.y, snappedMod.z, snappedMod.rot, snappedMod.cfg.align], [0, 0, 4, 0, undefined], 'perpendicular input snaps inside host run and aligns facing edge')
  const snappedFlipped = snapCurtainToStack(curtain(1, 0, 4, 2, 'c-flip', '2x4', 4), row0Left, [1, 0], [row0Left], floor)
  assert.deepEqual([snappedFlipped.x, snappedFlipped.y, snappedFlipped.z, snappedFlipped.rot, snappedFlipped.cfg.align], [1, 0, 4, 2, 'front'], '180-degree rotated curtain preserves rot and mirrors edge align onto same physical plane')
  assert.equal(equipmentReason(floor, [row0Left], snappedFlipped), '', '180-degree flipped stacked curtain is supported on lower curtain')

  // Moving a curtain onto another curtain snaps cleanly, and a curtain cannot support itself.
  const carried = curtain(2, 0, 0, 1, 'c-move', '2x4', 4)
  const moved = moveCandidate(floor, [row0Left, carried], carried, { x: 1, y: 0, z: 4 }, 1)
  assert.equal(moved.reason, '', 'moving a curtain onto another lower curtain succeeds')
  assert.deepEqual([moved.module.x, moved.module.y, moved.module.z, moved.module.rot], [0, 0, 4, 0])
  const movedFlipped = moveCandidate(floor, [row0Left, carried], carried, { x: 1, y: 0, z: 4 }, 2)
  assert.equal(movedFlipped.reason, '', 'moving a curtain with 180-degree rotation onto another lower curtain succeeds')
  assert.deepEqual([movedFlipped.module.x, movedFlipped.module.y, movedFlipped.module.z, movedFlipped.module.rot, movedFlipped.module.cfg.align], [1, 0, 4, 2, 'front'])
  const selfFloat = moveCandidate(floor, [carried], carried, { x: 2, y: 0, z: 4 }, 2)
  assert.notEqual(selfFloat.reason, '', 'a lifted curtain cannot use itself as lower stack support')

  // Save/load round-trip keeps the full stacked grid intact.
  const saved = parse(serialize({ name: 'grid', seed: 1, cells: floor, modules: [row0Left, row0Right, row1Left, row1Right, row2Span], lines: [] }))
  assert.equal(saved.ok, true)
  assert.deepEqual(saved.state.modules.map((m) => [m.id, m.z]), [['c-0-0', 0], ['c-0-1', 0], ['c-1-0', 4], ['c-1-1', 4], ['c-2-span', 8]])
})

test('floor-standing 玻璃幕墙 can also stack on top of standing doors (2 m and 3 m)', () => {
  const floor = [
    { x: 0, y: 0, z: 0, fill: 'solid' },
    { x: 1, y: 0, z: 0, fill: 'solid' },
    { x: 2, y: 0, z: 0, fill: 'solid' },
    { x: 3, y: 0, z: 0, fill: 'solid' },
    { x: 4, y: 0, z: 0, fill: 'solid' },
    { x: 5, y: 0, z: 0, fill: 'solid' },
  ]
  const doorLeft = { id: 'd-0', type: 'door', x: 0, y: 0, z: 0, w: 2, rot: 0, cfg: { variant: 'glass-2' } }
  const doorRight = { id: 'd-1', type: 'door', x: 2, y: 0, z: 0, w: 2, rot: 0, cfg: { variant: 'glass-2' } }
  const tallDoor = { id: 'd-tall', type: 'door', x: 4, y: 0, z: 0, w: 2, rot: 0, cfg: { variant: 'glass-2', height: 3 } }
  const doors = [doorLeft, doorRight, tallDoor]

  // A 4×2 curtain wall spans cleanly across two side-by-side 2 m double doors.
  const transomSpan = curtain(0, 0, 2, 0, 'c-over-doors', '4x4', 2)
  assert.equal(curtainStackSupportedCell(doors, 0, 0, 2, 0), true)
  assert.equal(curtainStackSupportedCell(doors, 3, 0, 2, 0), true)
  assert.equal(moduleFloorOk(floor, doors, transomSpan), true, '4 m transom rests on two 2 m doors')
  assert.equal(equipmentReason(floor, doors, transomSpan), '', 'curtain wall stacks cleanly on top of doors with zero collision')
  assert.deepEqual(placementColliders(doors, transomSpan), [])

  // A curtain wall also stacks on a 3 m tall door at z = 3, and a second curtain can stack above the transom.
  const overTall = curtain(4, 0, 3, 0, 'c-over-tall', '2x4', 2)
  assert.equal(equipmentReason(floor, doors, overTall), '', 'curtain wall stacks on top of a 3 m door at z = 3')
  const secondRow = curtain(0, 0, 4, 0, 'c-row-2', '4x4', 2)
  assert.equal(equipmentReason(floor, [...doors, transomSpan], secondRow), '', 'curtain stacks on top of a door-supported curtain')

  // Mixed support: a 4 m curtain spans across a 2 m door and an adjacent 2 m curtain wall.
  const shortCurtain = curtain(2, 0, 0, 0, 'c-short', '2x4', 2)
  assert.equal(equipmentReason(floor, [doorLeft, shortCurtain], transomSpan), '', 'curtain spans across a door and an adjacent 2 m curtain')

  // Misaligned rotation or wrong elevation above a door remains refused.
  assert.equal(equipmentReason(floor, doors, curtain(0, 0, 2, 1, 'c-rot', '2x4', 2)), 'floor', 'perpendicular rotation above door is refused')
  assert.equal(equipmentReason(floor, doors, curtain(0, 0, 3, 0, 'c-gap', '2x4', 2)), 'floor', 'vertical gap above 2 m door is refused')

  // Surface picking, snapping, and moving onto a door align elevation, run span, and facing edge.
  const doorHit = placementSurface(
    { modules: doors },
    'curtain-wall',
    { cell: [1, -1, 1], place: [1, -1, 1], solid: true, normal: [0, -1, 0], point: [1.4, -0.0001, 1.8], moduleId: doorLeft.id },
  )
  assert.deepEqual(doorHit.cell, [1, 0, 2], 'placementSurface snaps onto a 2 m door top elevation')
  const tallDoorHit = placementSurface(
    { modules: doors },
    'curtain-wall',
    { cell: [4, -1, 2], place: [4, -1, 2], solid: true, normal: [0, -1, 0], point: [4.5, -0.0001, 2.5], moduleId: tallDoor.id },
  )
  assert.deepEqual(tallDoorHit.cell, [4, 0, 3], 'placementSurface snaps onto a 3 m door top elevation')

  const snappedWide = snapCurtainToStack(curtain(1, 0, 2, 1, 'c-snap', '4x4', 2), doorLeft, [1, 0], doors, floor)
  assert.deepEqual([snappedWide.x, snappedWide.y, snappedWide.z, snappedWide.rot, snappedWide.cfg.align], [0, 0, 2, 0, undefined], '4 m curtain clamps across both doors and aligns facing edge')
  const snappedWideFlipped = snapCurtainToStack(curtain(1, 0, 2, 2, 'c-snap-flip', '4x4', 2), doorLeft, [1, 0], doors, floor)
  assert.deepEqual([snappedWideFlipped.x, snappedWideFlipped.y, snappedWideFlipped.z, snappedWideFlipped.rot, snappedWideFlipped.cfg.align], [3, 0, 2, 2, 'front'], '4 m curtain flipped 180° stays coplanar across both doors')
  assert.equal(equipmentReason(floor, doors, snappedWideFlipped), '', '180° flipped 4 m transom is supported across both doors')

  // Doors with explicit `align: 'front'` or `'center'` align stacked curtains to the exact same physical line,
  // and refuse misaligned edges that float 0.84 m off the door.
  const frontDoor = { id: 'd-front', type: 'door', x: 0, y: 0, z: 0, w: 2, rot: 0, cfg: { variant: 'glass-2', align: 'front' } }
  const centerDoor = { id: 'd-center', type: 'door', x: 0, y: 0, z: 0, w: 2, rot: 0, cfg: { variant: 'glass-2', align: 'center' } }
  assert.equal(equipmentReason(floor, [frontDoor], curtain(0, 0, 2, 0, 'c-wrong-edge', '2x4', 2)), 'floor', 'curtain on opposite edge of front-aligned door is refused')
  const snapFrontSame = snapCurtainToStack(curtain(0, 0, 2, 0, 'c-f-same', '2x4', 2), frontDoor, [0, 0], [frontDoor], floor)
  assert.deepEqual([snapFrontSame.x, snapFrontSame.y, snapFrontSame.z, snapFrontSame.rot, snapFrontSame.cfg.align], [0, 0, 2, 0, 'front'], 'curtain inherits front alignment from front-aligned door')
  assert.equal(equipmentReason(floor, [frontDoor], snapFrontSame), '')
  const snapFrontFlip = snapCurtainToStack(curtain(0, 0, 2, 2, 'c-f-flip', '2x4', 2), frontDoor, [0, 0], [frontDoor], floor)
  assert.deepEqual([snapFrontFlip.x, snapFrontFlip.y, snapFrontFlip.z, snapFrontFlip.rot, snapFrontFlip.cfg.align], [1, 0, 2, 2, undefined], '180° rotated curtain on front-aligned door uses default edge align on the same plane')
  assert.equal(equipmentReason(floor, [frontDoor], snapFrontFlip), '')
  const snapCenterFlip = snapCurtainToStack(curtain(0, 0, 2, 2, 'c-c-flip', '2x4', 2), centerDoor, [0, 0], [centerDoor], floor)
  assert.deepEqual([snapCenterFlip.x, snapCenterFlip.y, snapCenterFlip.z, snapCenterFlip.rot, snapCenterFlip.cfg.align], [1, 0, 2, 2, 'center'], '180° rotated curtain on center-aligned door stays centered')
  assert.equal(equipmentReason(floor, [centerDoor], snapCenterFlip), '')

  const carried = curtain(0, 2, 0, 1, 'c-move', '2x4', 2)
  const moved = moveCandidate(floor, [...doors, carried], carried, { x: 1, y: 0, z: 2 }, 1)
  assert.equal(moved.reason, '', 'moving a curtain wall onto top of a door succeeds')
  assert.deepEqual([moved.module.x, moved.module.y, moved.module.z, moved.module.rot], [0, 0, 2, 0])
  const movedFlip = moveCandidate(floor, [...doors, carried], carried, { x: 1, y: 0, z: 2 }, 2)
  assert.equal(movedFlip.reason, '', 'moving a 180° rotated curtain wall onto top of a door succeeds')
  assert.deepEqual([movedFlip.module.x, movedFlip.module.y, movedFlip.module.z, movedFlip.module.rot, movedFlip.module.cfg.align], [1, 0, 2, 2, 'front'])
})

test('stacked 玻璃幕墙 on a raised sidewalk shrinks bottom height so every row ends on exact integer metres', () => {
  for (const rot of [0, 1, 2, 3]) {
    const sidewalk = []
    for (let x = -4; x <= 4; x++) {
      for (let y = -4; y <= 4; y++) {
        sidewalk.push({ id: `sw-${x}-${y}`, type: 'sidewalk', x, y, z: 0, cfg: { variant: 'standard' } })
      }
    }
    const row0 = curtain(0, 0, 0, rot, 'c-0', '2x4', 4)
    const row1 = curtain(0, 0, 4, rot, 'c-1', '2x4', 4)
    const row2 = curtain(0, 0, 8, rot, 'c-2', '2x4', 4)
    const baseModules = [...sidewalk, row0]
    const fullModules = [...baseModules, row1, row2]
    assert.equal(outdoorSurfaceLift(baseModules, row0), 0.1, `rot=${rot}: row 1 lifted on sidewalk`)
    assert.equal(outdoorSurfaceLift(baseModules, row1), 0, `rot=${rot}: stacked row 2 stays on integer elevation`)
    assert.equal(outdoorSurfaceLift(fullModules, row2), 0, `rot=${rot}: stacked row 3 stays on integer elevation`)
    assert.equal(equipmentReason([], baseModules, row1), '', `rot=${rot}: row 2 stacks cleanly above sidewalk-lifted row 1`)
    assert.deepEqual(placementColliders(baseModules, row1), [], `rot=${rot}: zero collision between lifted row 1 and stacked row 2`)
    const env0 = moduleEnvelope(row0, baseModules)
    const env1 = moduleEnvelope(row1, [...baseModules, row1])
    const env2 = moduleEnvelope(row2, fullModules)
    assert.ok(Math.abs(env0.z0 - 1.1) < 1e-9 && Math.abs(env0.z1 - 5.0) < 1e-9, `rot=${rot}: row 1 envelope [1.1, 5.0] (got [${env0.z0}, ${env0.z1}])`)
    assert.ok(Math.abs(env1.z0 - 5.0) < 1e-9 && Math.abs(env1.z1 - 9.0) < 1e-9, `rot=${rot}: row 2 envelope [5.0, 9.0] (got [${env1.z0}, ${env1.z1}])`)
    assert.ok(Math.abs(env2.z0 - 9.0) < 1e-9 && Math.abs(env2.z1 - 13.0) < 1e-9, `rot=${rot}: row 3 envelope [9.0, 13.0] (got [${env2.z0}, ${env2.z1}])`)
    assert.equal(equipmentReason([], [...baseModules, row1], row2), '', `rot=${rot}: row 3 stacks cleanly above row 2`)

    // Rendered 3D geometry matches the exact integer-metre stack bounds (`build` shifts z by -1).
    const box0 = build(row0, fullModules).box
    const box1 = build(row1, fullModules).box
    const box2 = build(row2, fullModules).box
    assert.ok(Math.abs(box0.min.z - 0.1) < 1e-4 && Math.abs(box0.max.z - 4.0) < 1e-4, `rot=${rot}: row 1 mesh z [${box0.min.z + 1}, ${box0.max.z + 1}]`)
    assert.ok(Math.abs(box1.min.z - 4.0) < 1e-4 && Math.abs(box1.max.z - 8.0) < 1e-4, `rot=${rot}: row 2 mesh z [${box1.min.z + 1}, ${box1.max.z + 1}]`)
    assert.ok(Math.abs(box2.min.z - 8.0) < 1e-4 && Math.abs(box2.max.z - 12.0) < 1e-4, `rot=${rot}: row 3 mesh z [${box2.min.z + 1}, ${box2.max.z + 1}]`)
  }

  // Removing the sidewalk under row 1 invalidates row 1 (which grows back to full 4.00 m)
  // while stacked row 2 remains anchored at 5.00..9.00 m.
  const emptyCells = []
  const sw = { id: 'sw-0-0', type: 'sidewalk', x: 0, y: 0, z: 0, cfg: { variant: 'standard' } }
  const row0 = curtain(0, 0, 0, 0, 'c-0', '2x4', 4)
  const row1 = curtain(0, 0, 4, 0, 'c-1', '2x4', 4)
  const before = { name: 'sw', seed: 1, cells: emptyCells, modules: [sw, row0, row1], lines: [] }
  const after = { name: 'sw', seed: 1, cells: emptyCells, modules: [row0, row1], lines: [] }
  const byType = new Map([['glass', [row0, row1]]])
  const delta = moduleEditDelta(before, after, byType, [row0, row1])
  assert.ok(delta && delta.rebuild.some((m) => m.id === 'c-0'), 'removing sidewalk under row 1 marks row 1 for rebuild')
})

test('the 幕墙 height tile reaches the piece the tool builds', () => {
  // `createModule`'s trailing settings are **named**, not counted, so the height a
  // player arms has to travel through the tool: a field dropped on the way would
  // silently build every curtain four storeys tall, and nothing else would notice —
  // the piece is still a valid curtain, just not the one the tile promised.
  const before = useStore.getState()
  try {
    const station = toState({ name: 'curtain', seed: 1, cells: [], modules: [], lines: [] })
    const tool = new EquipmentTool({})
    for (const [height, stored] of [[2, 2], [3, 3], [4, undefined]]) {
      useStore.setState({ station, moduleType: 'curtain-wall', curtainWidth: 2, curtainHeight: height, moduleRot: 0 })
      const mod = tool.buildPlacementModules('curtain-wall', [0, 0, 0], `curtain-${height}`)[0]
      assert.equal(mod.cfg.variant, '2x4', 'the width tile still names the variant')
      assert.equal(mod.cfg.curtainHeight, stored, `${height} storeys of curtain, the default left unspelled`)
    }
  } finally {
    useStore.setState(before)
  }
})

test('aiming a wall panel at a plain wall retains the top course in preview and placement', () => {
  // The whole wire a 玻璃板 placement is: the pointer's hit cell and the face-adjacent
  // `place` cell in, the module the ghost and the release both use out. Two things
  // are the tool's own to get right, and neither shows up in the pure functions:
  // the aimed top course survives the height resolver, and the wall it hangs on
  // is the backed face the camera is looking at. A plain 方块 column also works.
  const cells = [
    { x: 0, y: 0, z: 6, fill: 'solid' },
    { x: 0, y: 1, z: 7, fill: 'solid' },
    { x: 0, y: 1, z: 8, fill: 'solid' },
    { x: 1, y: 0, z: 7, fill: 'solid' },
    { x: 1, y: 0, z: 8, fill: 'solid' },
  ]
  const station = toState({ name: 'shifted', seed: 1, levelBase: 1, cells, modules: [], lines: [] })
  const before = useStore.getState()
  try {
    let aim = [0, -1] // the eye south of the piece: the view looks north, at the wall column
    useStore.setState({ station, moduleType: 'glass-1x1', moduleRot: 0 })
    const tool = new EquipmentTool({ facing: () => aim, scene: () => null })
    const north = tool.wallMountPlacement([0, 1, 8], [0, 0, 8], 'g1', [0.5, 1])
    assert.equal(equipmentReason(cells, [], north), '')
    assert.deepEqual([north.x, north.y, north.z], [0, 0, 7], 'in front of the aimed top course')
    assert.equal(north.rot, 2, 'and hanging on the wall the camera is looking at')
    // Orbiting to the other side of the tile takes the other backed wall — the same
    // hover, the same held turn, a different answer.
    aim = [-1, 0] // the eye west of the piece: the view looks east
    const east = tool.wallMountPlacement([0, 1, 8], [0, 0, 8], 'g2', [0.5, 1])
    assert.equal(east.rot, 1, 'the east wall, which the camera now faces')
    assert.deepEqual([east.x, east.y, east.z], [0, 0, 7], 'the stand cell does not move with the view')
  } finally {
    useStore.setState(before)
  }
})

test('floor-standing 玻璃幕墙 refuses placement or move overlapping solid blocks while fitting flush in an opening', () => {
  // Floor at z = 0 across x = 0..4, y = 2, with solid wall jambs at x = 0 and x = 3 (z = 1..4),
  // a lintel at z = 5, and an adjacent back wall at y = 1 (z = 1..4). That leaves a 2×4 m opening at x = 1..2, y = 2.
  const cells = []
  for (let x = 0; x <= 4; x++) {
    cells.push({ x, y: 2, z: 0, fill: 'solid' })
    cells.push({ x, y: 2, z: 5, fill: 'solid' })
    for (let z = 1; z <= 4; z++) cells.push({ x, y: 1, z, fill: 'solid' })
  }
  for (let z = 1; z <= 4; z++) {
    cells.push({ x: 0, y: 2, z, fill: 'solid' })
    cells.push({ x: 3, y: 2, z, fill: 'solid' })
    cells.push({ x: 4, y: 2, z, fill: 'solid' })
  }

  // Exact fit inside the 2×4 opening (touching floor, lintel, both jambs, and back wall at y = 1).
  const flushFit = curtain(1, 2, 0, 0, 'fit', '2x4', 4)
  assert.equal(equipmentReason(cells, [], flushFit), '', 'flush 2×4 curtain inside the opening is allowed')

  // Shifted 1 m right: left half is in the opening, right half enters the concrete jamb at x = 3.
  const overlapping = curtain(2, 2, 0, 0, 'overlap', '2x4', 4)
  assert.equal(equipmentReason(cells, [], overlapping), 'occupied', 'curtain overlapping a solid wall block is refused')

  // A 2 m tall curtain clears a lintel at z = 3 but collides with a block at z = 2.
  const cellsLowBlock = [...cells, { x: 2, y: 2, z: 3, fill: 'solid' }]
  assert.equal(equipmentReason(cellsLowBlock, [], curtain(1, 2, 0, 0, 'short', '2x4', 2)), '', '2 m curtain stays below a block at z = 3')
  assert.equal(equipmentReason(cellsLowBlock, [], curtain(1, 2, 0, 0, 'tall', '2x4', 3)), 'occupied', '3 m curtain collides with a block at z = 3')

  // Moving an existing curtain into the solid wall is refused too.
  assert.notEqual(moveDropReason(cells, [flushFit], { ...flushFit, x: 2 }), '', 'moving a curtain into a solid wall is refused')
})
