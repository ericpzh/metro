import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {
  STAINLESS_MAP_SIZE,
  STAINLESS_MODE_HYBRID_PANEL,
  STAINLESS_MODE_METRIC,
  STAINLESS_PROGRAM_CACHE_KEY,
  buildStainlessMapPixels,
  getStainlessOutdoorDaylight,
  isStainlessMaterialHook,
  setStainlessOutdoorDaylight,
  stainlessCanonicalKey,
  stainlessOnBeforeCompile,
  stainlessProgramCacheKey,
  stainlessTextures,
} from '../src/render/stainlessSurface.ts'
import { addStationLights } from '../src/render/scene/lightRig.ts'
import { RoomNightLights, clusterCeilingRoomLights, clusterStreetLamps } from '../src/render/scene/systems/RoomNightLights.ts'
import { fireCabinetMaterials } from '../src/render/models/pieces/ExtinguisherArt.ts'
import {
  STAINLESS_PRESETS,
  applyCommonStainless,
  createCommonStainless,
  isCommonStainless,
} from '../src/render/commonMaterials.ts'
import { canonicalUntexturedMaterialKey } from '../src/render/materialCanonical.ts'
import { EquipmentBatches } from '../src/render/equipmentBatches.ts'
import { createMaterials, finishMaterialProperties, ghostMaterial } from '../src/render/materials.ts'
import { PreviewMaterialCache } from '../src/render/previewMaterialCache.ts'
import { createModelMaterials, disposeModelMaterials } from '../src/render/models/PieceBuilder.ts'
import { buildModule } from '../src/render/models.ts'
import { createTrainCabinRefit } from '../src/render/models/pieces/TrainCabinRefit.ts'
import { acUnitMaterials } from '../src/render/models/pieces/AcUnitArt.ts'
import { createModule } from '../src/build/model.ts'
import { customFinishId, finishDef } from '../src/sim/finishes.ts'
import { stubCanvas } from './support/stub-canvas.mjs'

function withStubCanvas(run) {
  const prevDoc = globalThis.document
  const stubCtx = () => new Proxy({
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    measureText: (txt) => ({ width: String(txt).length * 10 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
  }, {
    get(target, prop) {
      if (prop in target) return target[prop]
      return () => {}
    },
  })
  globalThis.document = {
    createElement: () => ({ width: 256, height: 256, getContext: stubCtx }),
  }
  try {
    return run()
  } finally {
    if (prevDoc === undefined) delete globalThis.document
    else globalThis.document = prevDoc
  }
}

test('stainless procedural maps are deterministic, calibrated, and DOM-free', () => {
  const a = buildStainlessMapPixels(128)
  const b = buildStainlessMapPixels(128)
  assert.deepEqual(a.albedo, b.albedo)
  assert.deepEqual(a.surface, b.surface)

  const tex = stainlessTextures()
  assert.equal(stainlessTextures(), tex, 'textures are cached as shared singletons')
  assert.equal(tex.albedo.image.width, STAINLESS_MAP_SIZE)
  assert.equal(tex.albedo.image.height, STAINLESS_MAP_SIZE)
  assert.equal(tex.albedo.colorSpace, THREE.SRGBColorSpace)
  assert.equal(tex.surface.colorSpace, THREE.NoColorSpace)
  assert.equal(tex.albedo.wrapS, THREE.RepeatWrapping)
  assert.equal(tex.surface.wrapT, THREE.RepeatWrapping)
  assert.equal(tex.albedo.generateMipmaps, true)
  assert.equal(tex.surface.generateMipmaps, true)
  assert.equal(tex.albedo.anisotropy, 8)
  assert.equal(tex.surface.anisotropy, 8)

  const ap = tex.albedo.image.data
  const sp = tex.surface.image.data
  const n = ap.length / 4
  let rSum = 0, gSum = 0, bSum = 0, roughSum = 0, cavSum = 0
  let uMin = 255, uMax = 0, vMin = 255, vMax = 0
  for (let i = 0; i < ap.length; i += 4) {
    rSum += ap[i]
    gSum += ap[i + 1]
    bSum += ap[i + 2]
    if (sp[i] < uMin) uMin = sp[i]
    if (sp[i] > uMax) uMax = sp[i]
    if (sp[i + 1] < vMin) vMin = sp[i + 1]
    if (sp[i + 1] > vMax) vMax = sp[i + 1]
    roughSum += sp[i + 2]
    cavSum += sp[i + 3]
  }
  const avgR = rSum / n, avgG = gSum / n, avgB = bSum / n
  assert.ok(avgR > 205 && avgR < 230, `neutral-cool 304 red channel (${avgR})`)
  assert.ok(avgB > avgR, `304 stainless retains slight cool bias (R=${avgR}, B=${avgB})`)
  assert.ok(vMax - vMin > (uMax - uMin) * 3, `cross-brush micro-grooves dominate along-brush slopes (${vMax - vMin} vs ${uMax - uMin})`)
  const avgRough = roughSum / n / 255
  assert.ok(avgRough >= 0.20 && avgRough <= 0.27, `perceptual roughness calibrated for #4 brushed steel (${avgRough})`)
  const avgCav = cavSum / n / 255
  assert.ok(avgCav >= 0.90 && avgCav <= 1.0, `micro-cavity AO subtle and non-crushing (${avgCav})`)
})

test('common stainless presets preserve authored hex/names and support metric and hybrid modes', () => {
  for (const [id, spec] of Object.entries(STAINLESS_PRESETS)) {
    const mat = createCommonStainless(id, { name: `test_${id}`, color: 0xcbd4d9 })
    assert.equal(isCommonStainless(mat), true)
    assert.equal(isStainlessMaterialHook(mat), true)
    assert.equal(mat.name, `test_${id}`)
    assert.equal(mat.color.getHex(), 0xcbd4d9, 'preserves authored fallback/exporter hex')
    assert.equal(mat.metalness, spec.metallic)
    assert.equal(mat.roughness, spec.roughness)
    assert.equal(mat.map, null)
    assert.equal(mat.envMap, null)
    assert.equal(mat.side, spec.doubleSided ? THREE.DoubleSide : THREE.FrontSide)
    assert.equal(mat.userData.stainlessSurface.mode, STAINLESS_MODE_METRIC)
    assert.equal(mat.customProgramCacheKey(), STAINLESS_PROGRAM_CACHE_KEY)

    // Cloning must deep-copy JSON-serializable config without throwing.
    const cloned = mat.clone()
    assert.deepEqual(cloned.userData.stainlessSurface, mat.userData.stainlessSurface)
    mat.dispose()
    cloned.dispose()
  }

  const panelMap = new THREE.DataTexture(new Uint8Array(16), 2, 2)
  const hybrid = applyCommonStainless(new THREE.MeshStandardMaterial({ map: panelMap }), 'satinSheet', { mode: 'hybrid' })
  assert.equal(hybrid.map, panelMap, 'hybrid mode preserves authored panel texture')
  assert.equal(hybrid.userData.stainlessSurface.mode, STAINLESS_MODE_HYBRID_PANEL)
  hybrid.dispose()
  panelMap.dispose()
})

test('stainless onBeforeCompile patches Three.js standard shaders with all uniforms and anchors', () => {
  const mat = createCommonStainless('brushed304', { color: 0xb7bdc4 })
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  }
  mat.onBeforeCompile(shader, null)

  assert.equal(shader.uniforms.uStainlessAlbedo.value, stainlessTextures().albedo)
  assert.equal(shader.uniforms.uStainlessSurface.value, stainlessTextures().surface)
  assert.equal(shader.uniforms.uStainlessParams.value.x, STAINLESS_PRESETS.brushed304.strength)
  assert.equal(shader.uniforms.uStainlessParams.value.y, STAINLESS_PRESETS.brushed304.anisotropy)
  assert.equal(shader.uniforms.uStainlessParams.value.z, STAINLESS_PRESETS.brushed304.tileDensity)
  assert.equal(shader.uniforms.uStainlessParams.value.w, STAINLESS_MODE_METRIC)
  assert.ok(shader.vertexShader.includes('vStainlessWorldPos'))
  assert.ok(shader.vertexShader.includes('USE_INSTANCING'))
  assert.ok(shader.vertexShader.includes('USE_BATCHING'))
  assert.ok(shader.fragmentShader.includes('stAn.y + 1e-3 >= stAn.x'), '45-degree bevels have deterministic triplanar tie-breaker')
  assert.ok(shader.fragmentShader.includes('stSampleEnvironment'))
  assert.ok(shader.fragmentShader.includes('stDirectLobe'))
  assert.ok(shader.fragmentShader.includes('stHighlightShoulder'))
  assert.ok(shader.fragmentShader.includes('diffuseColor.a < 0.99'))
  assert.ok(shader.fragmentShader.includes('#include <opaque_fragment>'))
  assert.ok(shader.fragmentShader.includes('#include <colorspace_fragment>'))
  // Three.js unrolls #pragma unroll_loop bodies without wrapping each iteration in a block,
  // so declarations inside an unrolled loop body cause GLSL redefinition compile errors.
  for (const [, raw] of shader.fragmentShader.matchAll(/#pragma unroll_loop_start([\s\S]*?)#pragma unroll_loop_end/g)) {
    const body = raw.replace(/for\s*\([^)]*\)/g, '')
    assert.ok(!/\b(?:vec[234]|float|int)\s+\w+/.test(body), `no variable declarations inside unrolled loop:\n${body}`)
  }
  mat.dispose()
})

test('independent 3-tier LOD, batch canonicalization, ghosting, and preview cache preserve stainless invariants', () => {
  // 1. Stainless models build cleanly across High, Balanced, and Low tiers with reduced geometry and preserved stainless materials.
  const mat = createCommonStainless('brushed304')
  const prevDoc = globalThis.document
  globalThis.document = { createElement: () => { const c = { width: 0, height: 0 }; const { g } = stubCanvas(); g.canvas = c; c.getContext = () => g; return c } }
  const modelMats = createModelMaterials()
  try {
    const mod = createModule('bench-steel-1', 0, 0, 0, 'ss-bench', 0)
    const triCount = root => {
      let n = 0
      root.traverse(o => {
        if (!o.isMesh) return
        assert.equal(o.userData.lowDetailGeometry, undefined)
        n += (o.geometry.index?.count ?? o.geometry.getAttribute('position').count) / 3
      })
      return n
    }
    const data = { name: 't', seed: 1, cells: [], modules: [], lines: [] }
    const high = buildModule(mod, { mats: modelMats, data, trackCells: new Set(), finish: () => modelMats.steel, detail: 'high' })
    const balanced = buildModule(mod, { mats: modelMats, data, trackCells: new Set(), finish: () => modelMats.steel, detail: 'balanced' })
    const low = buildModule(mod, { mats: modelMats, data, trackCells: new Set(), finish: () => modelMats.steel, detail: 'low' })
    for (const root of [high, balanced, low]) {
      let hasStainless = false
      root.traverse(o => { if (o.isMesh && isCommonStainless(o.material)) hasStainless = true })
      assert.equal(hasStainless, true, 'stainless material is retained across every independent LOD tier')
    }
    assert.ok(triCount(low) > 0 && triCount(low) < triCount(high), 'Low stainless model reduces triangles directly')
    assert.ok(triCount(low) <= triCount(balanced) && triCount(balanced) <= triCount(high))
    for (const root of [high, balanced, low]) root.traverse(o => o.geometry?.dispose())
  } finally {
    disposeModelMaterials(modelMats)
    globalThis.document = prevDoc
  }

  // 2. Canonical untextured batching merges matching stainless materials while rejecting arbitrary hooks.
  const chromeA = createCommonStainless('chrome', { color: 0xcbd4d9 })
  const chromeB = createCommonStainless('chrome', { color: 0xcbd4d9 })
  const satin = createCommonStainless('satinSheet', { color: 0xcbd4d9 })
  const arbitrary = new THREE.MeshStandardMaterial({ color: 0xcbd4d9 })
  arbitrary.onBeforeCompile = () => {}

  const keyA = canonicalUntexturedMaterialKey(chromeA, false)
  const keyB = canonicalUntexturedMaterialKey(chromeB, false)
  const keySatin = canonicalUntexturedMaterialKey(satin, false)
  assert.ok(keyA && keyA.includes('|ss:'), 'untextured stainless material receives a canonical bucket key')
  assert.equal(keyA, keyB, 'identical stainless materials across modules merge into one batch')
  assert.notEqual(keyA, keySatin, 'different stainless presets stay in separate buckets')
  assert.equal(canonicalUntexturedMaterialKey(arbitrary, false), null, 'arbitrary custom onBeforeCompile still refuses merging')
  assert.equal(stainlessCanonicalKey(arbitrary), null)

  // 3. Ghost clones preserve shader hooks and program cache key.
  const ghostCache = new Map()
  const ghost = ghostMaterial(mat, ghostCache)
  assert.equal(ghost.onBeforeCompile, stainlessOnBeforeCompile)
  assert.equal(ghost.customProgramCacheKey, stainlessProgramCacheKey)
  assert.deepEqual(ghost.userData.stainlessSurface, mat.userData.stainlessSurface)
  assert.ok(ghost.transparent && ghost.opacity < 0.99)

  // 4. Translucent placement/hover preview cache caps metalness so previews stay legible.
  const previewCache = new PreviewMaterialCache(8)
  const preview = previewCache.get(mat, new THREE.Color(0x4ade80), 0.5)
  assert.ok(preview.metalness <= 0.3, `preview overlay metalness capped (${preview.metalness})`)
  assert.equal(preview.onBeforeCompile, THREE.Material.prototype.onBeforeCompile)

  previewCache.dispose()
  ghost.dispose()
  chromeA.dispose()
  chromeB.dispose()
  satin.dispose()
  arbitrary.dispose()
  mat.dispose()
})

test('all web stainless material kits, finishes, and piece builders route through common stainless', () => {
  withStubCanvas(() => {
    const mats = createModelMaterials()
    for (const key of ['steel', 'binSteel', 'curtainSteel', 'rampSteel', 'machineSteel']) {
      assert.equal(isCommonStainless(mats[key]), true, `ModelMaterials.${key} uses common stainless`)
      assert.equal(mats[key].map, null, `ModelMaterials.${key} stays untextured in metric stainless mode`)
    }
    assert.equal(isCommonStainless(mats.darkSteel), false, 'dark structural steel stays matte dark steel')

    // Wall finish (`wall.stainless` and custom PVD-tinted stainless).
    assert.deepEqual(finishMaterialProperties(finishDef('wall.stainless')), { roughness: 0.28, metalness: 0.89 })
    const finishes = createMaterials()
    const wallStainless = finishes.finish('wall.stainless')
    const wallGold = finishes.finish(customFinishId('wall.stainless', 0xd4af37))
    assert.equal(isCommonStainless(wallStainless), true)
    assert.equal(wallStainless.vertexColors, true)
    assert.equal(isCommonStainless(wallGold), true)
    assert.notEqual(
      wallStainless.userData.stainlessSurface.key,
      wallGold.userData.stainlessSurface.key,
      'custom-tinted stainless finish preserves its distinct shader tint',
    )

    // Train cabin refit brushed metal.
    const refit = createTrainCabinRefit(true)
    assert.equal(isCommonStainless(refit.brushed), true)
    assert.equal(refit.brushed.side, THREE.DoubleSide)
    for (const m of Object.values(refit)) {
      if (m.map) m.map.dispose()
      m.dispose()
    }

    // AC unit galvanized & chrome (copper & brass untouched).
    const ac = acUnitMaterials(mats)
    assert.equal(isCommonStainless(ac.galvanized), true)
    assert.equal(isCommonStainless(ac.chrome), true)
    assert.equal(isCommonStainless(ac.copper), false)
    assert.equal(isCommonStainless(ac.brass), false)

    // Representative piece builders spanning all stainless families.
    const buildCtx = (mod, cityStyle = 'guangzhou') => {
      const owned = []
      const data = { name: 't', seed: 1, cityStyle, cells: [], modules: [mod], lines: [] }
      const group = buildModule(mod, {
        mats,
        data,
        trackCells: new Set(),
        finish: (id) => finishes.finish(id),
        owned,
      })
      const stainlessMats = new Set()
      group.traverse((obj) => {
        if (obj.isMesh && !Array.isArray(obj.material) && isCommonStainless(obj.material)) {
          stainlessMats.add(obj.material)
        }
      })
      for (const m of owned) {
        if (m.map) m.map.dispose()
        m.dispose()
      }
      return stainlessMats
    }

    const checks = [
      ['bench', { ...createModule('bench', 0, 0, 0, 'b1'), cfg: { variant: 'bench-steel-1' } }, 'guangzhou'],
      ['bin', createModule('bin', 0, 0, 0, 'bin1'), 'guangzhou'],
      ['gate', createModule('gate', 0, 0, 0, 'g1'), 'guangzhou'],
      ['gate-new', createModule('gate-new', 0, 0, 0, 'g2'), 'guangzhou'],
      ['door', { ...createModule('door', 0, 0, 0, 'd1'), cfg: { style: 'steel' } }, 'guangzhou'],
      ['lift', createModule('lift', 0, 0, 0, 'l1'), 'guangzhou'],
      ['booth', { id: 'bo1', type: 'booth', x: 0, y: 0, z: 0, w: 4, h: 3, cfg: { kind: 'info', front: 0 } }, 'guangzhou'],
      ['sink', createModule('sink', 0, 0, 0, 'sk1'), 'guangzhou'],
      ['urinal', createModule('urinal', 0, 0, 0, 'ur1'), 'guangzhou'],
      ['recharge-kiosk', { ...createModule('tvm', 0, 0, 0, 'tv1'), cfg: { variant: 'recharge-kiosk' } }, 'guangzhou'],
      ['busstop-shanghai', createModule('busstop-short', 0, 0, 0, 'bs1'), 'shanghai'],
      ['exit-beijing', createModule('exit', 0, 0, 0, 'ex1'), 'beijing'],
      ['exit-chengdu', createModule('exit', 0, 0, 0, 'ex2'), 'chengdu'],
      ['exit-chongqing', createModule('exit', 0, 0, 0, 'ex3'), 'chongqing'],
      ['exit-nanjing', createModule('exit', 0, 0, 0, 'ex4'), 'nanjing'],
      ['exit-shanghai', createModule('exit', 0, 0, 0, 'ex5'), 'shanghai'],
      ['exit-wuhan', createModule('exit', 0, 0, 0, 'ex6'), 'wuhan'],
    ]

    for (const [label, mod, city] of checks) {
      const found = buildCtx(mod, city)
      assert.ok(found.size > 0, `${label} (${city}) uses at least one common stainless material`)
    }

    finishes.dispose()
    disposeModelMaterials(mats)
  })
})

test('EquipmentBatches preserves stainless shader hooks when canonicalizing mixed stainless owners', () => {
  const steelA = createCommonStainless('brushed304', { name: 'steel', color: 0xb7bdc4 })
  const steelB = createCommonStainless('brushed304', { name: 'gateSteel', color: 0xb7bdc4 })
  const group = new THREE.Group()
  const rootA = new THREE.Group()
  rootA.userData = { moduleId: 'a', moduleType: 'gate', levelZs: [0] }
  rootA.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.4, 0.9), steelA))
  const rootB = new THREE.Group()
  rootB.userData = { moduleId: 'b', moduleType: 'gate', levelZs: [0] }
  rootB.position.set(1, 0, 0)
  rootB.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.4, 0.9), steelB))
  group.add(rootA, rootB)
  const batches = new EquipmentBatches()
  try {
    batches.sync(group, 'v1', 'g1')
    let found = 0
    batches.root.traverse((o) => {
      if (o.isMesh && !Array.isArray(o.material)) {
        found++
        assert.equal(isStainlessMaterialHook(o.material), true, 'batched canonical stainless must retain onBeforeCompile')
        assert.equal(o.material.customProgramCacheKey(), STAINLESS_PROGRAM_CACHE_KEY)
      }
    })
    assert.ok(found > 0, 'mixed stainless owners produced a canonical batch')
  } finally {
    batches.clear()
    rootA.children[0].geometry.dispose()
    rootB.children[0].geometry.dispose()
    steelA.dispose()
    steelB.dispose()
  }
})

test('brushed stainless outdoor reflection dims with station daylight at night', () => {
  const mat = createCommonStainless('brushed304', { name: 'steel', color: 0xb7bdc4 })
  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <lights_fragment_end>',
  }
  const scene = new THREE.Scene()
  const setDaylight = addStationLights(scene)
  try {
    mat.onBeforeCompile(shader, null)
    assert.ok(shader.uniforms.uStainlessDaylight, 'stainless shader binds shared uStainlessDaylight uniform')
    assert.equal(shader.uniforms.uStainlessDaylight.value, 1, 'starts in full daylight')
    assert.ok(shader.fragmentShader.includes('uStainlessDaylight'), 'fragment shader scales outdoor dome by uStainlessDaylight')

    setDaylight(0)
    assert.equal(getStainlessOutdoorDaylight(), 0, 'midnight dims stainless outdoor reflection dome')
    assert.equal(shader.uniforms.uStainlessDaylight.value, 0, 'shared uniform updates live without recompilation')

    setDaylight(0.5)
    assert.equal(shader.uniforms.uStainlessDaylight.value, 0.5, 'twilight scales stainless dome proportionally')
  } finally {
    setStainlessOutdoorDaylight(1)
    mat.dispose()
  }
})

test('web night lighting: clock dial backlit, powered shelves lit, bin & extinguisher labels non-emissive', () => {
  withStubCanvas(() => {
    const mats = createModelMaterials()
    try {
      // 1. Analog clock dial face is backlit while hands stay non-emissive.
      const data = { version: 1, levelBase: 0, storeyHeight: 5, cells: [], lines: [], modules: [] }
      const clock = buildModule(createModule('clock', 0, 0, 0, 'clk1'), { mats, data })
      let clockDialCount = 0
      clock.traverse((o) => {
        if (o.isMesh && o.material === mats.clockDial) clockDialCount++
      })
      assert.ok(clockDialCount >= 1, 'analog clock body uses backlit mats.clockDial')
      assert.ok(mats.clockDial.emissiveIntensity > 0.4, 'clockDial carries backlit emissive intensity')

      // 2. Powered shelves (cooler-dark, books) use backlit interiors/prints; unpowered shelf stays un-emissive.
      const cooler = buildModule({ ...createModule('shelf', 0, 0, 0, 's1'), cfg: { variant: 'cooler-dark' } }, { mats, data })
      let coolerBack = 0, coolerGoods = 0, coolerPrint = 0
      cooler.traverse((o) => {
        if (!o.isMesh) return
        if (o.material === mats.retailColdBack) coolerBack++
        if (o.material === mats.retailColdGoods) coolerGoods++
        if (o.material === mats.retailColdPrint) coolerPrint++
      })
      assert.ok(coolerBack >= 2, 'cooler back/decks use mats.retailColdBack')
      assert.ok(coolerGoods >= 1, 'cooler stock uses mats.retailColdGoods')
      assert.ok(coolerPrint >= 1, 'cooler header/labels use mats.retailColdPrint')
      assert.ok(mats.retailColdLight.emissiveIntensity >= 1.2, 'cooler LED strips glow brightly')
      assert.ok(mats.retailWarmLight.emissiveIntensity >= 1.2, 'warm shelf LED strips glow brightly')

      const unpowered = buildModule({ ...createModule('shelf', 0, 0, 0, 's2'), cfg: { variant: 'white-tall' } }, { mats, data })
      unpowered.traverse((o) => {
        if (!o.isMesh) return
        assert.notEqual(o.material, mats.retailColdBack, 'unpowered shelf must not use retailColdBack')
        assert.notEqual(o.material, mats.retailColdGoods, 'unpowered shelf must not use retailColdGoods')
        assert.notEqual(o.material, mats.retailWarmGoods, 'unpowered shelf must not use retailWarmGoods')
      })

      // 3. Bin & fire extinguisher text decals are lit MeshStandardMaterial (never unlit MeshBasicMaterial).
      const fireKit = fireCabinetMaterials(mats)
      for (const [label, mat] of [
        ['binLabels', mats.binLabels],
        ['fireLabels', mats.fireLabels],
        ['fireStationLabels', mats.fireStationLabels],
        ['compactLabels', fireKit.compactLabels],
      ]) {
        assert.ok(mat instanceof THREE.MeshStandardMaterial, `${label} must be lit MeshStandardMaterial`)
        assert.equal(mat.emissiveIntensity === 0 || mat.emissive.getHex() === 0, true, `${label} must not emit light`)
      }
    } finally {
      disposeModelMaterials(mats)
    }
  })
})

test('RoomNightLights clusters ceiling lights and street lamps at their physical 3D heights and activates only at night', () => {
  const data = {
    version: 1,
    levelBase: 0,
    storeyHeight: 5,
    cells: [],
    lines: [],
    modules: [
      { id: 'l1', type: 'light', x: 0, y: 0, z: 0, rot: 0, cfg: { variant: 'rectangular' } },
      { id: 'l2', type: 'light', x: 2, y: 0, z: 0, rot: 0, cfg: { variant: 'rectangular' } },
      { id: 'l3', type: 'light', x: 12, y: 0, z: 0, rot: 0, cfg: { variant: 'rectangular' } },
      { id: 'l4', type: 'light', x: 20, y: 0, z: 4, rot: 0, ceilingAnchored: true, cfg: { variant: 'rectangular' } },
      { id: 'l5', type: 'light', x: 0, y: 0, z: 5, rot: 0, cfg: { variant: 'rectangular' } },
      { id: 'sl1', type: 'street-lamp', x: 4, y: -4, z: 0, rot: 0, cfg: {} },
    ],
  }
  const roadRoot = new THREE.Group()
  roadRoot.userData = {
    moduleId: 'r1',
    roadStreetLamps: [{ key: 'lamp:0:0', x: 22, y: -6, rot: 0 }],
  }
  const roomClusters = clusterCeilingRoomLights(data)
  assert.equal(roomClusters.length, 4, 'clusters all ceiling lights by their physical 3D ceiling plane without storey filtering')
  const anchoredCluster = roomClusters.find((c) => Math.abs(c.x - 20.5) < 1)
  assert.ok(anchoredCluster && anchoredCluster.z > 4.0 && anchoredCluster.z < 5.0,
    `ceilingAnchored light at z=4 places light at its physical height, got z=${anchoredCluster?.z}`)
  const streetClusters = clusterStreetLamps(data, [roadRoot])
  assert.equal(streetClusters.length, 2, 'collects both manual street-lamp modules and road-generated street lamps')

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera()
  camera.position.set(4, -6, 3)
  const roomLights = new RoomNightLights(scene)
  try {
    roomLights.update(data, 1, camera, true, [roadRoot])
    assert.equal(roomLights.activeLightCount, 0, 'night lights stay off in full daylight')
    assert.equal(scene.children.length, 0, 'light pools detach from scene in daylight')

    roomLights.update(data, 0, camera, true, [roadRoot])
    assert.equal(roomLights.activeRoomLightCount, 4, 'all ceiling room light clusters activate at night')
    assert.equal(roomLights.activeStreetLightCount, 2, 'both manual and road street lamps activate at night')
    assert.ok(scene.children.length > 0, 'light pools attach to scene at night')
  } finally {
    roomLights.dispose()
    assert.equal(scene.children.length, 0, 'dispose detaches all night lights')
  }
})
