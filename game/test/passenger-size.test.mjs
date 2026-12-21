import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { passengerIsChild } from '../src/sim/walking.ts'
import { passengerAppearance, passengerSpec, PASSENGER_LIBRARY } from '../src/render/passengerModel.ts'
import { CrowdSystem } from '../src/render/scene/systems/CrowdSystem.ts'
import { trainScaleForStorey } from '../src/sim/stock.ts'

test('adult and child anime bodies use the uniform 98% train visual scale without double-scaling children', () => {
  const scale = trainScaleForStorey()
  assert.equal(scale, 0.98)
  let adults = 0, children = 0
  for (let id = 0; id < 2000; id++) {
    const spec = passengerSpec(id)
    const appearance = passengerAppearance(id)
    assert.equal(appearance[0], spec.outfitIndex)
    assert.equal(appearance[1], spec.heightScale)
    assert.equal(appearance[2], spec.depthScale)
    assert.equal(appearance[3], spec.widthScale)
    assert.equal(appearance[4], spec.tone)
    // Subtle per-person stature variation around each body's real authored height
    assert.ok(spec.heightScale >= 0.94 * scale - 1e-6 && spec.heightScale <= 1.06 * scale + 1e-6)
    assert.ok(spec.depthScale >= 0.95 * scale - 1e-6 && spec.depthScale <= 1.05 * scale + 1e-6)
    assert.ok(spec.widthScale >= 0.95 * scale - 1e-6 && spec.widthScale <= 1.05 * scale + 1e-6)
    const lib = PASSENGER_LIBRARY[spec.outfitIndex]
    if (passengerIsChild(id)) {
      children++
      assert.ok(lib.childEligible, 'child passenger uses boy/girl outfit')
      assert.ok(spec.baseHeight < 1.35, 'child skeleton has child height')
    } else {
      adults++
      assert.ok(lib.adultEligible, 'adult passenger uses woman/man outfit')
      assert.ok(spec.baseHeight > 1.60, 'adult skeleton has adult height')
    }
  }
  assert.ok(adults > 1400 && children > 300 && children < 500)
})

test('the crowd applies each size axis to body, hair, bag, and ground shadows through reordering', () => {
  const ctx = {
    scene: new THREE.Scene(),
    mats: { blob: new THREE.MeshBasicMaterial() },
    activeZ: 0, levelBase: 0, ghost: false, hideUI: true, stateIntervalMs: 1000,
  }
  const crowd = new CrowdSystem(ctx)
  const ids = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
  const render = entries => {
    crowd.setAgents(new Float32Array(entries.flatMap(id => [id * 3, 0, 0, 2, 0, id])), entries.length, 1000)
    crowd.renderAgents(ctx.lastStateTime + 1000)
  }
  try {
    for (const order of [ids, ids.toReversed()]) {
      render(order)
      for (const [slot, id] of order.entries()) {
        const a = passengerAppearance(id)
        const body = new THREE.Matrix4(), hair = new THREE.Matrix4(), shadow = new THREE.Matrix4(), color = new THREE.Color()
        crowd.agents.getMatrixAt(slot, body)
        crowd.agentHairs.getMatrixAt(slot, hair)
        crowd.blobs.getMatrixAt(slot, shadow)
        crowd.agents.getColorAt(slot, color)
        assert.deepEqual(hair.elements, body.elements, 'hair follows body transform identically')
        const scale = new THREE.Vector3().setFromMatrixScale(body)
        const footprint = new THREE.Vector3().setFromMatrixScale(shadow)
        assert.ok(scale.distanceTo(new THREE.Vector3(a[2], a[3], a[1])) < 1e-6)
        assert.ok(footprint.distanceTo(new THREE.Vector3(a[2], a[3], 1)) < 1e-6)
        assert.equal(crowd.agents.geometry.getAttribute('passengerOutfit').getX(slot), a[0])
        assert.ok(Math.abs(color.r - a[4]) < 1e-6)
        assert.equal(body.elements[14], 0)
      }
    }
  } finally {
    crowd.dispose()
    ctx.mats.blob.dispose()
  }
})
