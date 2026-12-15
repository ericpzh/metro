import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { CITY_STYLE_IDS, busstopStyleFor } from '../src/sim/cityStyles.ts'
import { CITY_BUSSTOP_STYLES, busstopStyleSpec } from '../src/sim/busstopStyles.ts'
import { createModule } from '../src/build/model/Equipment.ts'
import { moduleEnvelope } from '../src/sim/placement.ts'
import { adPoster } from '../src/sim/billboards.ts'
import { buildModule } from '../src/render/models.ts'
import { cityBusstopRouteFace } from '../src/render/models/pieces/CityBusstopModel.ts'
import { populationEdit } from '../src/sim/populationEdit.ts'
import { presentationKeepIds } from '../src/render/presentationEdit.ts'
import { ModuleSystem } from '../src/render/scene/systems/ModuleSystem.ts'
import { bindArtwork, prepareArtwork } from '../src/render/artwork.ts'
import { stubCanvas } from './support/stub-canvas.mjs'

const makeMats = () => new Proxy({}, { get: (t, k) => t[k] ??= new THREE.MeshStandardMaterial() })
const makeAds = (mats) => ({ adFace: (_slug, w, h) => ({ geometry: new THREE.PlaneGeometry(w, h), material: mats.white }) })

test('every one of the 12 city styles defines a unique bus stop shelter spec and canopy archetype', () => {
  assert.deepEqual(Object.keys(CITY_BUSSTOP_STYLES), CITY_STYLE_IDS)
  const canopies = new Set()
  const layouts = new Set()
  for (const city of CITY_STYLE_IDS) {
    assert.equal(busstopStyleFor(city), city)
    const spec = busstopStyleSpec(city)
    assert.equal(spec.id, city)
    canopies.add(spec.canopyKind)
    layouts.add(spec.routeBoard.layout)
    assert.equal(spec.routeBoard.routes.length, 6, `${city} has 6 route rows`)
  }
  assert.equal(canopies.size, 12, 'each of the 12 cities has its own distinct canopy archetype')
  assert.equal(layouts.size, 12, 'each of the 12 cities has its own distinct route-board layout')
  assert.equal(busstopStyleFor('unknown-city'), 'guangzhou')
})

test('all 12 cities bus stops (short & long, 4 rotations) fit their reservation envelope, stand on the floor, and preserve ad poster rules', () => {
  const mats = makeMats()
  const ads = makeAds(mats)
  for (const city of CITY_STYLE_IDS) {
    const data = { name: '体育西路', cityStyle: city, seed: 1, cells: [], modules: [], lines: [] }
    for (const [type, lightboxes] of [['busstop-short', 1], ['busstop-long', 2]]) {
      for (let rot = 0; rot < 4; rot++) {
        const mod = createModule(type, 10, 10, 0, `${city}-${type}-${rot}`, rot)
        const owned = []
        const group = buildModule(mod, { mats, ads, data, trackCells: new Set(), finish: () => mats.white, owned })
        assert.equal(group.userData.busstopCityStyle, city, `${city}/${type}/${rot} tags busstopCityStyle`)
        const box = new THREE.Box3().setFromObject(group)
        const e = moduleEnvelope(mod)
        for (const axis of ['x', 'y', 'z']) {
          assert.ok(box.min[axis] >= e[axis + '0'] - 1e-6, `${city}/${type}/${rot} min ${axis}: ${box.min[axis]} < ${e[axis + '0']}`)
          assert.ok(box.max[axis] <= e[axis + '1'] + 1e-6, `${city}/${type}/${rot} max ${axis}: ${box.max[axis]} > ${e[axis + '1']}`)
        }
        assert.ok(Math.abs(box.min.z - 1) < 1e-6, `${city}/${type}/${rot} stands flush on floor (min.z=${box.min.z})`)
        const plates = []
        group.traverse(o => { if (o.userData.adPoster) plates.push(o) })
        assert.equal(plates.length, lightboxes * 2 + 1, `${city}/${type}/${rot} ad plate count`)
        const cabinets = new Map()
        for (const p of plates) {
          const key = `${p.position.x.toFixed(3)},${p.position.z.toFixed(3)}`
          cabinets.set(key, [...(cabinets.get(key) ?? []), p])
        }
        assert.equal(cabinets.size, lightboxes + 1, `${city}/${type}/${rot} display cabinets`)
        const look = o => new THREE.Vector3(0, 0, 1).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()))
        const campaigns = new Set()
        for (const faces of cabinets.values()) {
          assert.equal(new Set(faces.map(p => p.userData.adPoster)).size, 1)
          campaigns.add(faces[0].userData.adPoster)
          const [shape] = adPoster(faces[0].userData.adPoster).shapes
          if (faces.length === 2) {
            assert.ok(Math.abs(look(faces[0]).dot(look(faces[1])) + 1) < 1e-6, `${city}/${type}/${rot} opposite lightbox faces`)
            assert.equal(shape, 'landscape')
          } else {
            assert.equal(shape, 'portrait')
          }
        }
        assert.equal(campaigns.size, cabinets.size, `${city}/${type}/${rot} distinct campaigns`)
      }
    }
  }
})

function triangleCount(root) {
  let tris = 0
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return
    const g = o.geometry
    tris += g.index ? g.index.count / 3 : (g.getAttribute('position')?.count ?? 0) / 3
  })
  return tris
}

test('all 12 cities bus stops step down cleanly across High, Balanced, and Low detail', () => {
  const mats = makeMats()
  const ads = makeAds(mats)
  for (const city of CITY_STYLE_IDS) {
    const data = { name: '人民广场', cityStyle: city, seed: 1, cells: [], modules: [], lines: [] }
    for (const type of ['busstop-short', 'busstop-long']) {
      const mod = createModule(type, 0, 0, 0, `${city}-${type}`)
      const ctx = { mats, ads, data, trackCells: new Set(), finish: () => mats.white, owned: [] }
      const highGroup = buildModule(mod, { ...ctx, detail: 'high' })
      const balancedGroup = buildModule(mod, { ...ctx, detail: 'balanced' })
      const lowGroup = buildModule(mod, { ...ctx, detail: 'low' })
      for (const group of [highGroup, balancedGroup, lowGroup]) {
        group.traverse(o => { if (o instanceof THREE.Mesh) assert.equal(o.userData.lowDetailGeometry, undefined) })
      }
      const high = triangleCount(highGroup)
      const balanced = triangleCount(balancedGroup)
      const low = triangleCount(lowGroup)
      assert.ok(low > 0 && low <= balanced && balanced <= high, `${city}/${type} tier ordering (${low} <= ${balanced} <= ${high})`)
      assert.ok(low * 2 <= high, `${city}/${type} Low triangles (${low}) should be <= half of High (${high})`)
    }
  }
})

test('city bus stop route board painters render each city’s station name and 6 local route numbers', () => {
  const original = globalThis.document
  try {
    for (const city of CITY_STYLE_IDS) {
      const { g, ops } = stubCanvas(306, 768)
      globalThis.document = { createElement: () => ({ width: 306, height: 768, getContext: () => g }) }
      cityBusstopRouteFace('新街口', city)
      assert.ok(ops.texts.includes('新街口'), `${city} prints live station name`)
      for (const route of busstopStyleSpec(city).routeBoard.routes) {
        assert.ok(ops.texts.includes(route), `${city} prints route ${route}`)
      }
    }
  } finally {
    globalThis.document = original
  }
})

test('city bus stop text plates preserve 1:1 canvas-to-mesh aspect ratio and emit bolted fabrication details without coplanar roof conflicts', () => {
  const original = globalThis.document
  const mats = makeMats()
  const ads = makeAds(mats)
  try {
    globalThis.document = {
      createElement: () => {
        const c = { width: 1, height: 1, getContext: () => stubCanvas(c.width, c.height).g }
        return c
      },
    }
    for (const city of CITY_STYLE_IDS) {
      const data = { name: '坦尾', cityStyle: city, seed: 1, cells: [], modules: [], lines: [] }
      for (const type of ['busstop-short', 'busstop-long']) {
        const mod = createModule(type, 0, 0, 0, `${city}-${type}`)
        const group = buildModule(mod, { mats, ads, data, trackCells: new Set(), finish: () => mats.white, owned: [] })
        group.updateMatrixWorld(true)

        const meshNames = new Set()
        const solidBoxes = []
        group.traverse(o => {
          if (!(o instanceof THREE.Mesh)) return
          if (o.name) meshNames.add(o.name)
          const mat = Array.isArray(o.material) ? o.material[0] : o.material
          // Every non-poster textured text plate (rooftop header sign or route board) must match its 3D plane aspect within 2%.
          if (!o.userData.adPoster && mat?.map?.image) {
            const img = mat.map.image
            const box = new THREE.Box3().setFromObject(o)
            const sz = box.getSize(new THREE.Vector3())
            const planeW = Math.max(sz.x, sz.y)
            const planeH = sz.z
            const canvasAspect = img.width / img.height
            const planeAspect = planeW / planeH
            const ratio = canvasAspect / planeAspect
            assert.ok(
              Math.abs(ratio - 1) < 0.02,
              `${city}/${type} ${mat.name} aspect stretched: canvas ${img.width}x${img.height} (${canvasAspect.toFixed(2)}) vs plane ${planeW.toFixed(3)}x${planeH.toFixed(3)} (${planeAspect.toFixed(2)})`,
            )
          }
          // Collect unrotated solid slabs with different materials to guard against coplanar Z-fighting (e.g. Zhengzhou fascia/pier bug).
          if (
            o.geometry instanceof THREE.BoxGeometry &&
            Math.abs(o.rotation.x) < 1e-5 &&
            Math.abs(o.rotation.y) < 1e-5 &&
            Math.abs(o.rotation.z) < 1e-5 &&
            !o.name
          ) {
            solidBoxes.push({ box: new THREE.Box3().setFromObject(o), mat })
          }
        })

        // Verify steel fabrication detail meshes exist on every non-Guangzhou city shelter.
        assert.ok(meshNames.has(`busstop_${city}_hardware`), `${city}/${type} emits bolted hardware`)
        assert.ok(meshNames.has(`busstop_${city}_bolts`), `${city}/${type} emits hex bolts`)
        assert.ok(meshNames.has(`busstop_${city}_seams`), `${city}/${type} emits panel/weld seams`)

        // Guard against coplanar face conflicts between distinct-material overlapping solid slabs.
        for (let i = 0; i < solidBoxes.length; i++) {
          for (let j = i + 1; j < solidBoxes.length; j++) {
            const a = solidBoxes[i], b = solidBoxes[j]
            if (a.mat === b.mat) continue
            const ox = Math.min(a.box.max.x, b.box.max.x) - Math.max(a.box.min.x, b.box.min.x)
            const oy = Math.min(a.box.max.y, b.box.max.y) - Math.max(a.box.min.y, b.box.min.y)
            const oz = Math.min(a.box.max.z, b.box.max.z) - Math.max(a.box.min.z, b.box.min.z)
            if (ox <= 0.005 || oy <= 0.005 || oz <= 0.005) continue
            // If two different-material slabs interpenetrate, none of their faces may sit coplanar (< 1.5 mm) across the overlap.
            const coplanar =
              Math.abs(a.box.min.x - b.box.min.x) < 0.0015 ||
              Math.abs(a.box.max.x - b.box.max.x) < 0.0015 ||
              Math.abs(a.box.min.y - b.box.min.y) < 0.0015 ||
              Math.abs(a.box.max.y - b.box.max.y) < 0.0015 ||
              Math.abs(a.box.min.z - b.box.min.z) < 0.0015 ||
              Math.abs(a.box.max.z - b.box.max.z) < 0.0015
            assert.equal(
              coplanar,
              false,
              `${city}/${type} coplanar Z-fighting between ${a.mat?.name} and ${b.mat?.name} (overlap ${ox.toFixed(3)}x${oy.toFixed(3)}x${oz.toFixed(3)})`,
            )
          }
        }
      }
    }
  } finally {
    globalThis.document = original
  }
})

test('switching cityStyle invalidates bus stops in both presentationKeepIds and ModuleSystem.repaintPresentation', () => {
  const mod = createModule('busstop-short', 4, 4, 0, 'bus-1')
  const gz = { name: '站', cityStyle: 'guangzhou', seed: 1, cells: [], modules: [mod], lines: [] }
  const sz = { ...gz, cityStyle: 'shenzhen' }
  const editToSz = populationEdit(gz, sz)
  assert.ok(editToSz)
  assert.equal(presentationKeepIds(gz, sz, editToSz).has('bus-1'), false, 'gz -> sz marks bus stop for rebuild')
  const editToGz = populationEdit(sz, gz)
  assert.ok(editToGz)
  assert.equal(presentationKeepIds(sz, gz, editToGz).has('bus-1'), false, 'sz -> gz marks bus stop for rebuild')

  // Simulate a retained root with bound artwork and confirm repaintPresentation does NOT retain stale 3D city shell.
  const mats = makeMats()
  const ads = makeAds(mats)
  const root = buildModule(mod, { mats, ads, data: gz, trackCells: new Set(), finish: () => mats.white, owned: [] })
  root.userData.moduleId = mod.id
  let repaints = 0
  bindArtwork(root, () => repaints++)
  prepareArtwork(root)
  const ms = new ModuleSystem({ scene: new THREE.Scene() })
  ms.moduleMeshes.add(root)
  assert.equal(ms.repaintPresentation(sz, new Set()).has(mod.id), false, 'city switch skips in-place repaint so 3D shell rebuilds')
  assert.equal(repaints, 0)
  assert.equal(ms.repaintPresentation(gz, new Set()).has(mod.id), true, 'same-city rename repaints in place')
  assert.equal(repaints, 1)
})
