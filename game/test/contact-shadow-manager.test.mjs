import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createModule } from '../src/build/model.ts'
import { emptyStation } from '../src/data/reference-station.ts'
import { BENCH_VARIANTS } from '../src/sim/benches.ts'
import { CITY_STYLE_IDS } from '../src/sim/cityStyles.ts'
import { ELECTRICAL_CABINET_VARIANTS } from '../src/sim/electricalCabinets.ts'
import { LIFT_SIZES } from '../src/sim/lifts.ts'
import { PILLAR_LENGTHS, pillarOffset, pillarWidth } from '../src/sim/structures.ts'
import { TRAFFIC_LIGHT_VARIANTS } from '../src/sim/trafficLights.ts'
import { ModuleSystem } from '../src/render/scene/systems/ModuleSystem.ts'
import { SceneContextData } from '../src/render/scene/systems/SceneSystem.ts'
import {
  CONTACT_SHADOW_QUAD_SIZE,
  CONTACT_SHADOW_STANDARD_PAD,
  CONTACT_SHADOW_TIGHT_PAD,
  contactShadowPadding,
  isContactShadowEligible,
} from '../src/render/contactShadowManager.ts'
import { createModelMaterials, disposeModelMaterials } from '../src/render/models.ts'
import { stubCanvas } from './support/stub-canvas.mjs'
import { SINGLE_MODEL_OPTIONS } from './support/palette-models.mjs'

function station(modules = [], cityStyle = 'guangzhou') {
  const base = emptyStation()
  const cells = []
  for (let x = 0; x < 16; x++) {
    for (let y = 0; y < 16; y++) {
      cells.push({ x, y, z: 0, fill: 'solid' })
    }
  }
  return { ...base, cityStyle, cells, modules }
}

function withDrawing(run) {
  const previous = globalThis.document
  globalThis.document = {
    createElement() {
      const node = { width: 512, height: 256 }
      const { g } = stubCanvas()
      g.canvas = node
      g.createRadialGradient = () => ({ addColorStop() {} })
      node.getContext = () => g
      return node
    },
  }
  const mats = createModelMaterials()
  const blob = new THREE.MeshBasicMaterial()
  const ctx = new SceneContextData(
    new THREE.Scene(),
    { blob, equipmentBlob: blob, finish: () => mats.white, owns: () => false },
    mats,
    null,
  )
  const modules = new ModuleSystem(ctx)
  modules.ghost = { clearFencePreview() {} }
  modules.plates = {
    retainTvPlates() {},
    retainSignPlates() {},
    retainDecorPlates() {},
    clearTvPlates() {},
    clearSignPlates() {},
    clearDecorPlates() {},
    ownsTexture: () => false,
    adScreens: [],
    tvScreens: [],
  }
  modules.trains = { psdGroups: [] }
  modules.lifts = { escalatorRolls: [], liftRigs: [], liftPickMeshes: [] }
  modules.clocks = { clockRigs: [] }
  modules.crowd = { gateWings: [], swingDoors: [], activitySinks: [] }
  try {
    run({ mats, ctx, modules })
  } finally {
    modules.clearModules()
    modules.batches.clear()
    disposeModelMaterials(mats)
    blob.dispose()
    globalThis.document = previous
  }
}

function shadowMatrixOf(modules, id) {
  for (const child of modules.moduleMeshes.children) {
    if (child.userData.contactBlobKey === undefined) continue
    const ids = child.userData.contactBlobIds
    const idx = ids?.indexOf(id) ?? -1
    if (idx >= 0) {
      const m = new THREE.Matrix4()
      child.getMatrixAt(idx, m)
      return m
    }
  }
  return null
}

test('slim pillars project exact 0.30 m top-down shadow across all 9 in-cell positions and all heights', () => withDrawing(({ modules }) => {
  for (const height of PILLAR_LENGTHS) {
    for (let rot = 0; rot < 9; rot++) {
      const mod = {
        ...createModule('pillar-slim', 4, 6, 0, 'slim', rot),
        cfg: { size: 'slim', height },
      }
      modules.buildModules(station([mod]), new Set(), false)
      const matrix = shadowMatrixOf(modules, 'slim')
      assert.ok(matrix, `height=${height} rot=${rot}: shadow exists`)
      const offset = pillarOffset(mod)
      const w = pillarWidth(mod)
      const expectedCx = mod.x + 0.5 + offset.x
      const expectedCy = mod.y + 0.5 + offset.y
      const expectedSpan = w + CONTACT_SHADOW_TIGHT_PAD
      assert.ok(Math.abs(matrix.elements[12] - expectedCx) < 1e-5, `rot=${rot}: cx=${matrix.elements[12]} vs ${expectedCx}`)
      assert.ok(Math.abs(matrix.elements[13] - expectedCy) < 1e-5, `rot=${rot}: cy=${matrix.elements[13]} vs ${expectedCy}`)
      assert.ok(Math.abs(matrix.elements[0] * CONTACT_SHADOW_QUAD_SIZE - expectedSpan) < 1e-5, `rot=${rot}: width=${matrix.elements[0] * CONTACT_SHADOW_QUAD_SIZE}`)
      assert.ok(Math.abs(matrix.elements[5] * CONTACT_SHADOW_QUAD_SIZE - expectedSpan) < 1e-5, `rot=${rot}: depth=${matrix.elements[5] * CONTACT_SHADOW_QUAD_SIZE}`)
    }
  }

  // Incremental rotation between slim pillar in-cell spots updates the shadow in place.
  const first = createModule('pillar-slim', 4, 6, 0, 'slim', 1)
  modules.buildModules(station([first]), new Set(), false)
  const moved = createModule('pillar-slim', 4, 6, 0, 'slim', 8)
  modules.buildModules(station([moved]), new Set(), true)
  const m = shadowMatrixOf(modules, 'slim')
  const off = pillarOffset(moved)
  assert.ok(Math.abs(m.elements[12] - (moved.x + 0.5 + off.x)) < 1e-5)
  assert.ok(Math.abs(m.elements[13] - (moved.y + 0.5 + off.y)) < 1e-5)
  assert.ok(Math.abs(m.elements[0] * CONTACT_SHADOW_QUAD_SIZE - 0.42) < 1e-5)
}))

test('thick pillars project exact 1.00 m top-down shadow across all section lengths', () => withDrawing(({ modules }) => {
  for (const height of PILLAR_LENGTHS) {
    const mod = {
      ...createModule('pillar-thick', 4, 6, 0, 'thick', 0),
      cfg: { size: 'thick', height },
    }
    modules.buildModules(station([mod]), new Set(), false)
    const matrix = shadowMatrixOf(modules, 'thick')
    assert.ok(matrix, `height=${height}: shadow exists`)
    const expectedSpan = 1 + CONTACT_SHADOW_TIGHT_PAD
    assert.ok(Math.abs(matrix.elements[12] - 4.5) < 1e-5)
    assert.ok(Math.abs(matrix.elements[13] - 6.5) < 1e-5)
    assert.ok(Math.abs(matrix.elements[0] * CONTACT_SHADOW_QUAD_SIZE - expectedSpan) < 1e-4)
    assert.ok(Math.abs(matrix.elements[5] * CONTACT_SHADOW_QUAD_SIZE - expectedSpan) < 1e-4)
  }
}))

test('every eligible palette model across variants, sizes, and rotations uses exact build-time top-down projection', () => withDrawing(({ modules }) => {
  const cases = []
  for (const option of SINGLE_MODEL_OPTIONS) {
    const mod = createModule(option.id, 4, 5, 0, 'item', 0)
    if (mod && isContactShadowEligible(mod)) cases.push({ label: option.id, mod })
  }
  for (const variant of BENCH_VARIANTS) {
    const mod = createModule('bench', 4, 5, 0, 'item', 0)
    mod.cfg = { ...mod.cfg, variant }
    mod.w = variant.endsWith('-2') ? 2 : 1
    cases.push({ label: `bench:${variant}`, mod })
  }
  for (const size of LIFT_SIZES) {
    const mod = createModule('lift', 4, 5, 0, 'item', 0)
    mod.cfg = { ...mod.cfg, size }
    cases.push({ label: `lift:${size}x${size}`, mod })
  }
  for (const w of [4, 6, 8]) {
    const mod = createModule('hanger-post', 4, 5, 0, 'item', 0, w)
    cases.push({ label: `hanger-post:w${w}`, mod })
  }
  for (const variant of TRAFFIC_LIGHT_VARIANTS) {
    const mod = createModule('traffic-light', 4, 5, 0, 'item', 0)
    mod.cfg = { ...mod.cfg, variant }
    cases.push({ label: `traffic-light:${variant}`, mod })
  }
  for (const variant of ELECTRICAL_CABINET_VARIANTS) {
    const mod = createModule('electrical-cabinet', 4, 5, 0, 'item', 0)
    mod.cfg = { ...mod.cfg, variant }
    cases.push({ label: `electrical-cabinet:${variant}`, mod })
  }

  for (const { label, mod: baseMod } of cases) {
    for (const rot of [0, 1]) {
      const mod = { ...baseMod, rot }
      modules.buildModules(station([mod]), new Set(), false)
      const root = modules.moduleRootsById.get('item')
      const matrix = shadowMatrixOf(modules, 'item')
      assert.ok(root, `${label} rot=${rot}: built root`)
      assert.ok(matrix, `${label} rot=${rot}: allocated contact shadow`)
      if (mod.type === 'tree') {
        assert.ok(Math.abs(matrix.elements[0] - 0.4) < 1e-5, `${label}: tree trunk shadow`)
        continue
      }
      const footprint = root.userData.contactShadowFootprint
      assert.ok(footprint && !footprint.localBounds.isEmpty(), `${label} rot=${rot}: captured build-time local projection`)
      const bounds = root.userData.contactShadowBounds
      const w = bounds.max.x - bounds.min.x
      const d = bounds.max.y - bounds.min.y
      const pad = contactShadowPadding(mod, w, d, footprint.fromFoot)
      assert.ok(Math.abs(matrix.elements[12] - (bounds.min.x + bounds.max.x) / 2) < 1e-5, `${label} rot=${rot}: cx`)
      assert.ok(Math.abs(matrix.elements[13] - (bounds.min.y + bounds.max.y) / 2) < 1e-5, `${label} rot=${rot}: cy`)
      assert.ok(Math.abs(matrix.elements[0] * CONTACT_SHADOW_QUAD_SIZE - (w + pad)) < 1e-5, `${label} rot=${rot}: shadow width`)
      assert.ok(Math.abs(matrix.elements[5] * CONTACT_SHADOW_QUAD_SIZE - (d + pad)) < 1e-5, `${label} rot=${rot}: shadow depth`)
      if (mod.type === 'hanger' || mod.type === 'traffic-light' || mod.type === 'cctv' || mod.type === 'rail-signal' || mod.type === 'guidepost') {
        assert.equal(footprint.fromFoot, true, `${label}: uses foot submesh projection`)
        assert.equal(pad, CONTACT_SHADOW_STANDARD_PAD, `${label}: foot padding`)
      }
    }
  }
}))

test('covered exit contact shadow excludes attached exit-elevator-bay across cities', () => withDrawing(({ modules }) => {
  for (const cityStyle of CITY_STYLE_IDS) {
    const exit = createModule('exit', 4, 6, 0, 'exit-a', 0)
    const lift = createModule('lift', 8, 6, 0, 'lift-a', 0)
    lift.from = { x: 8, y: 6, z: -5 }
    lift.to = { x: 8, y: 6, z: 0 }
    lift.cfg = { ...lift.cfg, exitId: 'exit-a' }

    modules.buildModules(station([exit], cityStyle), new Set(), false)
    const soloShadow = shadowMatrixOf(modules, 'exit-a')
    assert.ok(soloShadow, `${cityStyle}: solo exit shadow`)

    modules.buildModules(station([exit, lift], cityStyle), new Set(), false)
    const attachedShadow = shadowMatrixOf(modules, 'exit-a')
    const liftShadow = shadowMatrixOf(modules, 'lift-a')
    assert.ok(attachedShadow && liftShadow, `${cityStyle}: exit and lift shadows both exist`)
    for (let i = 0; i < 16; i++) {
      assert.ok(
        Math.abs(attachedShadow.elements[i] - soloShadow.elements[i]) < 1e-4,
        `${cityStyle}: attached elevator bay must not bloat exit shadow[${i}]`,
      )
    }
  }
}))
