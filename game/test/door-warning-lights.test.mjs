import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {
  applyPsdIndicatorFlash,
  applyTrainDoorWarningFlash,
  evaluateDoorWarningLights,
} from '../src/render/doorWarningLights.ts'
import { buildTrain, createModelMaterials, disposeModelMaterials, disposeObject } from '../src/render/models.ts'
import { buildPsd } from '../src/render/models/pieces/PsdModel.ts'
import { stubCanvas } from './support/stub-canvas.mjs'

function canvas() {
  const node = { width: 0, height: 0 }
  const { g, ops } = stubCanvas()
  g.canvas = node
  node.getContext = () => g
  node.ops = ops
  return node
}

test('evaluateDoorWarningLights pulses at 2.5 Hz on opening and 3.33 Hz urgently on closing-warn/closing', () => {
  const off = evaluateDoorWarningLights('off', 0.1)
  assert.equal(off.active, false)
  assert.equal(off.psd, 0)

  const openOn = evaluateDoorWarningLights('opening', 0.05)
  const openOff = evaluateDoorWarningLights('opening', 0.30)
  assert.equal(openOn.active, true)
  assert.equal(openOn.urgent, false)
  assert.equal(openOn.amber, 1)
  assert.equal(openOn.red, 0)
  assert.equal(openOn.psd, 1)
  assert.equal(openOff.amber, 0)
  assert.equal(openOff.psd, 0)

  for (const mode of ['closing-warn', 'closing']) {
    const hi = evaluateDoorWarningLights(mode, 0.05)
    const lo = evaluateDoorWarningLights(mode, 0.22)
    assert.equal(hi.active, true)
    assert.equal(hi.urgent, true)
    assert.equal(hi.red, 1)
    assert.equal(hi.amber, 0)
    assert.equal(hi.psd, 1)
    assert.equal(lo.red, 0)
    assert.equal(lo.amber, 1)
    assert.equal(lo.psd, 0)
  }
})

test('full-height PSD runs own independent flashing indicator materials and start idle off', () => {
  const previous = globalThis.document
  globalThis.document = { createElement: canvas }
  try {
    const mats = createModelMaterials()
    const line = { id: '1', name: 'Line 1', colour: '#00629b', stock: 'B', cars: 6, direction: 'up', power: 'third-rail', psd: 'full' }
    const data = { name: 'Test', cells: [], modules: [], lines: [line] }
    const owned = []
    const ctx = {
      mats,
      preview: false,
      detail: 'high',
      data,
      trackCells: new Set(),
      finish: () => mats.concrete,
      owned,
    }
    const makePsd = (id, y) => buildPsd(ctx, {
      id, type: 'platform-edge', x: 0, y, z: 0, w: 24, rot: 0,
      cfg: { name: 'PSD', line: '1', dir: 'up', side: 'left', psd: 'full' },
    })

    const a = makePsd('psd-a', 0)
    const b = makePsd('psd-b', 10)
    const matA = a.userData.psdIndicatorMat
    const matB = b.userData.psdIndicatorMat
    assert.ok(matA instanceof THREE.MeshStandardMaterial)
    assert.ok(matB instanceof THREE.MeshStandardMaterial)
    assert.notEqual(matA, matB, 'each platform PSD run must own an independent indicator material')
    assert.equal(matA.emissiveIntensity, 0, 'idle PSD lamp starts dark/unlit')

    const lightsA = a.children.filter(o => o.name === 'psd-station-light')
    assert.ok(lightsA.length > 0)
    assert.ok(lightsA.every(l => l.userData.psdIndicator === true && l.material === matA))

    applyPsdIndicatorFlash(matA, 'closing-warn', 0.05)
    assert.ok(matA.emissiveIntensity > 2.0, 'active platform flashes bright amber during closing-warn')
    assert.equal(matB.emissiveIntensity, 0, 'unrelated platform stays dark')

    applyPsdIndicatorFlash(matA, 'closing-warn', 0.22)
    assert.equal(matA.emissiveIntensity, 0, 'flash cycles off cleanly during off-duty half')

    disposeObject(a)
    disposeObject(b)
    for (const m of owned) m.dispose()
    disposeModelMaterials(mats)
  } finally {
    globalThis.document = previous
  }
})

test('trains mount exterior doorway warning beacons and flash only the active openable door bank', () => {
  const previous = globalThis.document
  globalThis.document = { createElement: canvas }
  try {
    const mats = createModelMaterials()
    const train = buildTrain(mats, {
      x: 0, y: 0, z: 0, cars: 2, stock: 'B', doorsOpen: false, colour: '#00629b', dirSign: 1, yaw: 0,
    })
    const rig = train.userData.doorWarningRig
    assert.ok(rig?.extPlus instanceof THREE.MeshStandardMaterial)
    assert.ok(rig?.extMinus instanceof THREE.MeshStandardMaterial)
    assert.equal(rig.extPlus.emissiveIntensity, 0)
    assert.equal(rig.extMinus.emissiveIntensity, 0)

    // Only +y side openable (doorSides = 1): +y flashes, tunnel-wall -y stays dark
    applyTrainDoorWarningFlash(rig, 'opening', 0.05, 1)
    assert.ok(rig.extPlus.emissiveIntensity > 1.5, '+y exterior beacon lights on opening pulse')
    assert.equal(rig.extMinus.emissiveIntensity, 0, '-y tunnel-wall beacon stays dark')

    // Urgent closing flash lights both banks when doorSides = 3
    applyTrainDoorWarningFlash(rig, 'closing', 0.05, 3)
    assert.ok(rig.extPlus.emissiveIntensity >= 2.5)
    assert.ok(rig.extMinus.emissiveIntensity >= 2.5)

    // Turns dark on off phase
    applyTrainDoorWarningFlash(rig, 'closing', 0.22, 3)
    assert.equal(rig.extPlus.emissiveIntensity, 0)
    assert.equal(rig.extMinus.emissiveIntensity, 0)

    disposeObject(train)
    for (const m of train.userData.ownedMats) m.dispose()
    disposeModelMaterials(mats)
  } finally {
    globalThis.document = previous
  }
})
