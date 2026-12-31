import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { Box3 } from 'three'
import { BUILDING_VARIANTS } from '../src/sim/buildings.ts'
import { guangzhouBuilding } from '../src/render/models/pieces/GuangzhouBuildings.ts'
import { FINISH_LIST, finishDef, finishPaletteGroups } from '../src/sim/finishes.ts'
import { floorDecorSpec } from '../src/sim/floorDecor.ts'
import { GROUND_MARGIN, groundWindow } from '../src/sim/ground.ts'
import { equipmentReason, moduleTypeLabel } from '../src/sim/placement.ts'
import { supportsModuleAlign } from '../src/sim/moduleAlign.ts'
import { placementSurface } from '../src/app/tools/placementSurface.ts'
import { createModule } from '../src/build/model/Equipment.ts'
import { familyFor, familyOptions, folderForModule, folderTiles, familyAnchor } from '../src/app/store/catalog.ts'
import { finishMaterialProperties } from '../src/render/materials.ts'
import { buildModule } from '../src/render/models.ts'
import { moduleGhostKey } from '../src/render/moduleGhostKey.ts'
import { ModulePreviewDocument } from '../src/render/modulePreviewDocument.ts'

const thumbnailExists = id => existsSync(new URL(`../public/module-thumbnails/${id}.png`, import.meta.url))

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
  assert.ok(thumbnailExists('finish-floor-asphalt'), 'asphalt menu thumbnail exists')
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

  assert.ok(thumbnailExists('building-short'), 'short building thumbnail exists')
  assert.ok(thumbnailExists('building-tall'), 'tall building thumbnail exists')
})

test('switching building type at a fixed pointer refreshes the ghost and reuses the original document', () => {
  const station = { cells: [], modules: [], lines: [] }
  const resolver = new ModulePreviewDocument()
  const options = familyOptions(familyFor('building-short'))
  const keys = options.map(({ id }) => {
    const mod = createModule(id, 0, 0, 0, 'candidate', 0)
    assert.equal(resolver.resolve(station, [mod], null), station)
    return moduleGhostKey(mod)
  })
  assert.equal(new Set(keys).size, options.length)
})

test('Guangzhou trim and slabs never share a visible plane with a contrasting face', () => {
  for (const variant of BUILDING_VARIANTS) {
    if (variant === 'short' || variant === 'tall') continue
    for (const detail of ['high', 'balanced', 'low']) {
      const planes = new Map()
      guangzhouBuilding(variant, detail, (rgb, glass, ...points) => {
        const [a, b, c] = points
        const axis = [0, 1, 2].find(i => points.every(p => p[i] === a[i]))
        // Exclude sloping panels and the buried underside of the foundation.
        if (axis == null || (axis === 2 && a[2] === 0)) return
        const u = (axis + 1) % 3, v = (axis + 2) % 3
        const normal = (b[u]-a[u])*(c[v]-a[v]) - (b[v]-a[v])*(c[u]-a[u])
        const key = [axis, Math.sign(normal), Math.round(a[axis]*1000)].join('/')
        const group = planes.get(key) ?? []
        const xs = points.map(p => p[u]), ys = points.map(p => p[v])
        const x = Math.min(...xs), y = Math.min(...ys), right = Math.max(...xs), top = Math.max(...ys)
        for (const face of group) {
          if (face.rgb === rgb && face.glass === glass) continue
          const w = Math.min(right, face.right) - Math.max(x, face.x)
          const h = Math.min(top, face.top) - Math.max(y, face.y)
          assert.ok(w < .00001 || h < .00001, `${variant} ${detail} overlap on plane ${key} at ${x},${y}`)
        }
        group.push({ rgb, glass, x, y, right, top })
        planes.set(key, group)
      })
    }
  }
})

test('Guangzhou landscape buildings fit their lots at every detail level and rotation', () => {
  const lots = {
    village: [8, 11, 14], apartments: [36, 14, 25], residence: [24, 21, 68],
    store: [9, 10, 5], shopfront: [14, 12, 9],
    qilou: [12, 16, 14], mall: [44, 32, 23], office: [30, 28, 96],
  }
  const data = { cells: [], modules: [], lines: [] }
  for (const [variant, [w, d, h]] of Object.entries(lots)) {
    const id = 'building-' + variant
    assert.ok(thumbnailExists(id), id)
    const option = familyOptions(familyFor(id)).find(o => o.id === id)
    assert.deepEqual([option.w, option.h], [w, d])
    assert.equal(folderForModule(id), 'landscape')
    assert.equal(supportsModuleAlign(id), false)
    const mod = createModule(id, 0, 0, 0, id, 0)
    assert.equal(mod.cfg.variant, variant)
    assert.equal(moduleTypeLabel(mod), option.label)
    assert.deepEqual(floorDecorSpec(mod), { w, d, h })
    assert.equal(equipmentReason([], [], mod), '')
    assert.equal(equipmentReason([], [], { ...mod, z: -5 }), 'outdoor-below-ground')
    const counts = []
    for (const detail of ['high', 'balanced', 'low']) {
      for (const rot of [0, 1, 2, 3]) {
        const obj = buildModule({ ...mod, rot }, { mats: {}, data, trackCells: new Set(), detail })
        const bounds = new Box3().setFromObject(obj)
        const [x, y] = rot % 2 ? [d, w] : [w, d]
        const x0 = rot === 1 || rot === 2 ? 1 - x : 0
        const y0 = rot === 2 || rot === 3 ? 1 - y : 0
        for (const [axis, start, size] of [['x', x0, x], ['y', y0, y], ['z', 1, h]]) {
          const min = bounds.min[axis], max = bounds.max[axis]
          assert.ok(min >= start - .001 && max <= start + size + .001 && max - min > size - 1,
            `${id} ${detail} rot=${rot} ${axis}: ${min}..${max} outside ${start}..${start + size}`)
        }
        assert.deepEqual(obj.children.map(mesh => mesh.material.name), ['buildingShell', 'buildingGlass'])
        if (!rot) counts.push(obj.children.reduce((sum, mesh) => sum + mesh.geometry.index.count / 3, 0))
      }
    }
    const [high, balanced, low] = counts
    assert.ok(high > balanced && balanced > low && low * 10 < high, id + ' tiers: ' + counts)
  }
  assert.equal(createModule('building-unknown', 0, 0, 0, 'unknown', 0), null)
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
