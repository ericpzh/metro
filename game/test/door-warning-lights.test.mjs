import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {
  applyPsdIndicatorFlash,
  attachTrainExteriorDoorLamps,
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

test('D has no exterior warning lenses or lamp materials', () => {
  const root = new THREE.Group(), owned = []
  assert.deepEqual(attachTrainExteriorDoorLamps(root, {}, owned, 'D', 3), {})
  assert.equal(root.children.length + owned.length, 0)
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

    for (const lamp of a.children.filter(o => o.name.startsWith('psd-station-light'))) {
      assert.ok(lamp.geometry.index.count / 3 < 440, 'lamp and bezel trim their buried overlap')
    }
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

test('half-height PSD runs mount twin flashing doorway lamps flanking each opening', () => {
  const previous = globalThis.document
  globalThis.document = { createElement: canvas }
  try {
    const mats = createModelMaterials()
    const line = { id: '1', name: 'Line 1', colour: '#00629b', stock: 'B', cars: 6, direction: 'up', power: 'third-rail', psd: 'half' }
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
    const makeHalf = (id, y) => buildPsd(ctx, {
      id, type: 'platform-edge', x: 0, y, z: 0, w: 24, rot: 0,
      cfg: { name: 'PSD', line: '1', dir: 'up', side: 'left', psd: 'half' },
    })

    const a = makeHalf('psd-half-a', 0)
    const b = makeHalf('psd-half-b', 10)
    const matA = a.userData.psdIndicatorMat
    const matB = b.userData.psdIndicatorMat
    assert.ok(matA instanceof THREE.MeshStandardMaterial)
    assert.ok(matB instanceof THREE.MeshStandardMaterial)
    assert.notEqual(matA, matB, 'each half-height PSD run owns an independent indicator material')
    assert.equal(matA.emissiveIntensity, 0, 'idle half-height lamp starts dark/unlit')

    const panesA = a.userData.doors.filter(o => o.name === 'psd-door-glass')
    const lightsA = a.children.filter(o => o.name === 'psd-station-light')
    const bezelsA = a.children.filter(o => o.name === 'psd-station-light-bezel')
    assert.equal(lightsA.length, panesA.length, 'two warning lights per doorway (one on each jamb side)')
    assert.equal(bezelsA.length, panesA.length, 'two mounting bezels per doorway')
    assert.ok(lightsA.every(l => l.geometry.type === 'BufferGeometry'), 'half-height warning light uses a chamfered rectangular plastic housing, not a sphere')
    for (const light of lightsA) {
      const s = new THREE.Box3().setFromObject(light).getSize(new THREE.Vector3())
      assert.ok(Math.abs(s.x - 0.084) < 1e-4 && Math.abs(s.y - 0.088) < 1e-4 && Math.abs(s.z - 0.032) < 1e-4)
    }
    assert.ok(lightsA.every(l => l.userData.psdIndicator === true && l.material === matA))

    // Verify track-side emergency release glass lid clears its rim/end frame and nose-trim with zero overlap.
    const lids = a.children.filter(o => o.name === 'psd-release-lid')
    const rims = a.children.filter(o => o.name === 'psd-release-rim' || o.name === 'psd-release-end' || o.name === 'psd-nose-trim')
    assert.ok(lids.length > 0 && rims.length > 0)
    for (const lid of lids) {
      const lb = new THREE.Box3().setFromObject(lid)
      for (const rim of rims) {
        const rb = new THREE.Box3().setFromObject(rim)
        const ox = Math.min(lb.max.x, rb.max.x) - Math.max(lb.min.x, rb.min.x)
        const oy = Math.min(lb.max.y, rb.max.y) - Math.max(lb.min.y, rb.min.y)
        const oz = Math.min(lb.max.z, rb.max.z) - Math.max(lb.min.z, rb.min.z)
        assert.ok(!(ox > -1e-4 && oy > -1e-4 && oz > -1e-4),
          `psd-release-lid must stay strictly clear of ${rim.name} without coplanar Z-fighting`)
      }
    }

    applyPsdIndicatorFlash(matA, 'opening', 0.05)
    assert.ok(matA.emissiveIntensity > 1.0, 'half-height PSD flashes amber during opening')
    assert.equal(matB.emissiveIntensity, 0, 'unrelated half-height platform stays dark')

    applyPsdIndicatorFlash(matA, 'closing-warn', 0.05)
    assert.ok(matA.emissiveIntensity > 2.0, 'half-height PSD flashes bright amber during closing-warn')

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

test('PSD fittings keep exposed faces throughout travel on either track side', async () => {
  const { addPsdMechanics } = await import('../src/render/models/pieces/PsdMechanics.ts')
  const { withModelDetail } = await import('../src/render/models/tierGeometry.ts')
  const material = new THREE.MeshStandardMaterial()
  const mats = { black: material, darkSteel: material, steel: material, glass: material, exitRed: material }
  try {
    for (const toward of [-1, 1]) for (const half of [true, false]) {
      const group = new THREE.Group(), leaves = []
      withModelDetail('high', () => addPsdMechanics(group, mats, leaves, 0, toward, 0,
        half, half ? 1.33 : 2.3, -3, 3, [0], () => 1.8))
      const frames = leaves.filter(o => ['psd-release-rim', 'psd-release-end'].includes(o.name))
      assert.equal(frames.length, 8)
      for (const fraction of [0, .25, .5, .75, 1]) {
        for (const o of leaves) o.position.x = o.userData.closedX + fraction * o.userData.openSign * o.userData.travel
        for (const frame of frames) {
          const housing = leaves.find(o => o.name === 'psd-release-housing' && o.userData.openSign === frame.userData.openSign)
          const box = new THREE.Box3().setFromObject(housing).expandByScalar(1e-6)
          const { position, normal } = frame.geometry.attributes
          assert.equal(position.count / 3, 138)
          let front = 0, contact = 0
          for (let i = 0; i < position.count; i++) {
            const n = normal.getY(i) * toward
            if (n > .99999) front++
            assert.ok(n > -.99999, 'flush back is omitted')
            const point = new THREE.Vector3().fromBufferAttribute(position, i).add(frame.position)
            if (Math.abs(point.y * toward - (half ? .0825 : .1025)) < 1e-6) {
              assert.ok(box.containsPoint(point), 'entire mounting rim stays on its moving housing')
              contact++
            }
          }
          assert.ok(front && contact)
        }
      }
      const guide = group.getObjectByName(half ? 'psd-pocket-lid' : 'psd-sill-guide')
      assert.equal(guide.geometry.attributes.position.count / 3, 82)
      const exposed = group.getObjectByName(half ? 'psd-nose-trim' : 'psd-guide-shoe')
      assert.equal(exposed.geometry.attributes.position.count / 3, half ? 140 : 92)
      disposeObject(group)
    }
  } finally {
    material.dispose()
  }
})
