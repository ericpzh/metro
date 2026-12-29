import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { FINISH_LIST, finishDef, finishPaletteGroups } from '../src/sim/finishes.ts'
import { floorDecorSpec } from '../src/sim/floorDecor.ts'
import { GROUND_MARGIN, groundWindow } from '../src/sim/ground.ts'
import { equipmentReason } from '../src/sim/placement.ts'
import { placementSurface } from '../src/app/tools/placementSurface.ts'
import { createModule } from '../src/build/model/Equipment.ts'
import { familyFor, folderForModule, folderTiles, familyAnchor } from '../src/app/store/catalog.ts'
import { finishMaterialProperties } from '../src/render/materials.ts'
import { buildModule } from '../src/render/models.ts'

test('road asphalt material is placeable in the stone palette subfolder', () => {
  assert.ok(FINISH_LIST.some((f) => f.id === 'floor.asphalt'), 'floor.asphalt is in FINISH_LIST')
  const def = finishDef('floor.asphalt')
  assert.equal(def.look, 'asphalt')
  assert.equal(def.family, 'floor')
  assert.equal(def.speed, 1.0)
  assert.deepEqual(finishMaterialProperties(def), { roughness: 0.94, metalness: 0.0 })

  const stone = finishPaletteGroups().find((g) => g.fam === 'stone')
  assert.ok(stone, 'stone palette group exists')
  assert.ok(stone.items.some((f) => f.id === 'floor.asphalt'), 'floor.asphalt is listed in stone group')
  assert.ok(existsSync(resolve('game/public/module-thumbnails/finish-floor-asphalt.png')), 'asphalt menu thumbnail exists')
})

test('backdrop buildings (short & tall) are placeable in the landscape folder across all 3 detail tiers', () => {
  assert.equal(folderForModule('building-short'), 'landscape')
  assert.equal(folderForModule('building-tall'), 'landscape')
  assert.equal(familyFor('building-short')?.key, 'building')
  assert.equal(familyFor('building-tall')?.key, 'building')
  assert.ok(folderTiles('landscape').some((t) => t.anchor === familyAnchor('building')))

  const shortMod = createModule('building-short', 0, 0, 0, 'b-short', 0)
  const tallMod = createModule('building-tall', 30, 0, 0, 'b-tall', 0)
  assert.equal(shortMod?.type, 'building')
  assert.equal(tallMod?.type, 'building')
  if (shortMod?.type !== 'building' || tallMod?.type !== 'building') return

  assert.deepEqual(floorDecorSpec(shortMod), { w: 24, d: 18, h: 20 })
  assert.deepEqual(floorDecorSpec(tallMod), { w: 27, d: 25, h: 45 })

  assert.equal(equipmentReason([], [], shortMod), '')
  assert.equal(equipmentReason([], [], tallMod), '')
  assert.equal(equipmentReason([], [], { ...shortMod, z: -5 }), 'outdoor-below-ground')
  assert.equal(equipmentReason([], [], { ...tallMod, z: -5 }), 'outdoor-below-ground')

  const mats = {}
  const data = { cells: [], modules: [], lines: [], name: 'Test', nameEn: 'Test' }
  const countTris = (mod, detail) => {
    const obj = buildModule(mod, { mats, data, trackCells: new Set(), finish: () => undefined, detail })
    assert.ok(obj)
    let tris = 0
    obj.traverse((n) => {
      if (n.isMesh) tris += (n.geometry.index?.count ?? n.geometry.getAttribute('position').count) / 3
    })
    return tris
  }

  for (const mod of [shortMod, tallMod]) {
    const hi = countTris(mod, 'high')
    const bal = countTris(mod, 'balanced')
    const lo = countTris(mod, 'low')
    assert.ok(hi > 1000, `${mod.id}: high detail has rich geometry (${hi} tris)`)
    assert.ok(bal > 0 && bal < hi, `${mod.id}: balanced detail reduces triangles (${bal} < ${hi})`)
    assert.ok(lo > 0 && lo * 2 <= hi, `${mod.id}: low detail meets <= 50% budget (${lo} vs ${hi})`)
  }

  assert.ok(existsSync(resolve('game/public/module-thumbnails/building-short.png')), 'short building thumbnail exists')
  assert.ok(existsSync(resolve('game/public/module-thumbnails/building-tall.png')), 'tall building thumbnail exists')
})

test('buildings placed at the station edge expand groundWindow and resolve off-window virtual ground', () => {
  // A tall building (27x25) placed near the edge of the default 16 m ground margin must
  // grow groundWindow to cover its entire rotated footprint plus GROUND_MARGIN.
  const tall = createModule('building-tall', -15, 0, 0, 'b-edge', 2)
  assert.equal(tall?.type, 'building')
  if (tall?.type !== 'building') return
  assert.equal(equipmentReason([], [], tall), '')
  const w = groundWindow([], [tall])
  // rot=2 extends from x=-15 to x=-15-26=-41 and y=0 to y=-24
  assert.ok(w.x0 <= -41 - GROUND_MARGIN, `groundWindow.x0 (${w.x0}) covers building far edge -41 - margin`)
  assert.ok(w.y0 <= -24 - GROUND_MARGIN, `groundWindow.y0 (${w.y0}) covers building far edge -24 - margin`)

  // Above-ground active level (e.g. Tanwei 1F=1) aiming outside the materialized ground
  // window falls back to the virtual ground plane at z=0 for buildings.
  const gp = { cell: [-22, 0, 0], solid: true, normal: [0, 0, 1], place: [-22, 0, 1], point: [-21.5, 0.5, 1] }
  const airHit = { cell: [-22, 0, 1], solid: false, normal: [0, 0, 1], place: [-22, 0, 1], point: [-21.5, 0.5, 2], groundPlane: gp }
  const resolved = placementSurface({ modules: [] }, 'building-short', airHit)
  assert.deepEqual(resolved, gp)
})
