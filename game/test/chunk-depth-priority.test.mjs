import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createMaterials } from '../src/render/materials.ts'
import { createModelMaterials, disposeModelMaterials, buildModule } from '../src/render/models.ts'
import { ChunkSystem } from '../src/render/scene/systems/ChunkSystem.ts'
import { SceneContextData } from '../src/render/scene/systems/SceneSystem.ts'
import { stubCanvas } from './support/stub-canvas.mjs'

function installCanvas() {
  const prev = globalThis.document
  globalThis.document = {
    createElement: () => {
      const { g } = stubCanvas(256, 256)
      const ctx = {
        ...g,
        createRadialGradient: () => ({ addColorStop: () => {} }),
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
        putImageData: () => {},
      }
      return { width: 256, height: 256, getContext: () => ctx }
    },
  }
  return () => {
    if (prev === undefined) delete globalThis.document
    else globalThis.document = prev
  }
}

test('chunkFinish pushes structure blocks and suspended ceilings behind placed objects without touching base finish materials', () => {
  const restore = installCanvas()
  const mats = createMaterials()
  const modelMats = createModelMaterials()
  try {
    const base = mats.finish('ceil.baffle')
    const chunk = mats.chunkFinish('ceil.baffle', false)
    const ceiling = mats.chunkFinish('ceil.baffle', true)

    assert.equal(base.polygonOffset, false, 'base finish stays unbiased for placed module geometry')
    assert.notEqual(chunk, base)
    assert.notEqual(ceiling, base)
    assert.notEqual(ceiling, chunk)
    assert.equal(mats.chunkFinish('ceil.baffle', false), chunk, 'chunkFinish caches structure material')
    assert.equal(mats.chunkFinish('ceil.baffle', true), ceiling, 'chunkFinish caches suspended-ceiling material')
    assert.equal(mats.owns(chunk), true)
    assert.equal(mats.owns(ceiling), true)
    assert.equal(chunk.map, base.map, 'chunk clone shares base texture')
    assert.equal(ceiling.map, base.map, 'ceiling clone shares base texture')

    assert.equal(chunk.polygonOffset, true)
    assert.equal(chunk.polygonOffsetFactor, 1)
    assert.equal(chunk.polygonOffsetUnits, 2)
    assert.equal(ceiling.polygonOffset, true)
    assert.equal(ceiling.polygonOffsetFactor, 2)
    assert.equal(ceiling.polygonOffsetUnits, 4)

    // A coplanar PSD cover panel stays at default depth offset (0, 0), strictly ahead of chunks and ceilings.
    const data = {
      name: 'Test', nameEn: 'Test', city: 'guangzhou', seed: 1, levelBase: 0, storeyHeight: 5,
      lines: [], cells: [], modules: [],
    }
    const cover = buildModule(
      { id: 'cover-1', type: 'psd-end', x: 0, y: 0, z: 4, rot: 0, cfg: { psd: 'full', variant: 'cover', side: 'left', width: 1, depth: 0.12, offset: [0, 0.78] } },
      { mats: modelMats, finish: mats.finish, ads: { pick: () => null }, data },
    )
    const coverPanel = cover.getObjectByName('psd-cover-panel')
    assert.ok(coverPanel, 'PSD cover panel mesh exists')
    assert.equal(coverPanel.material.polygonOffset, false, 'PSD cover panel stays unbiased to beat chunks and ceilings')
    cover.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose() })
  } finally {
    disposeModelMaterials(modelMats)
    mats.dispose()
    restore()
  }
})

test('ChunkSystem assigns depth-biased materials to structure blocks and extra offset to suspended ceilings', () => {
  const restore = installCanvas()
  const mats = createMaterials()
  const modelMats = createModelMaterials()
  try {
    const scene = new THREE.Scene()
    const ctx = new SceneContextData(scene, mats, modelMats, { pick: () => null }, null)
    const chunks = new ChunkSystem(ctx)
    const data = {
      name: 'Test', nameEn: 'Test', city: 'guangzhou', seed: 1, levelBase: 0, storeyHeight: 5,
      lines: [],
      modules: [],
      cells: [
        { x: 0, y: 0, z: 0, fill: 'solid' },
        { x: 0, y: 0, z: 4, fill: 'solid', tags: ['suspended-ceiling'], finish: { top: 'ceil.baffle', bottom: 'ceil.baffle', n: 'ceil.baffle', s: 'ceil.baffle', e: 'ceil.baffle', w: 'ceil.baffle' } },
      ],
    }
    chunks.prepareStation(data)
    chunks.meshStation()
    assert.ok(chunks.chunkMeshes.length >= 2, 'emitted both structure and suspended-ceiling chunk meshes')

    const solidMeshes = chunks.chunkMeshes.filter((m) => !m.userData.suspendedCeiling)
    const ceilingMeshes = chunks.chunkMeshes.filter((m) => m.userData.suspendedCeiling)
    assert.ok(solidMeshes.length > 0, 'structure block chunk mesh exists')
    assert.ok(ceilingMeshes.length > 0, 'suspended ceiling chunk mesh exists')

    for (const m of solidMeshes) {
      assert.equal(m.material.polygonOffset, true, 'structure mesh enables polygonOffset')
      assert.equal(m.material.polygonOffsetFactor, 1)
      assert.equal(m.material.polygonOffsetUnits, 2)
    }
    for (const m of ceilingMeshes) {
      assert.equal(m.material.polygonOffset, true, 'suspended ceiling enables polygonOffset')
      assert.equal(m.material.polygonOffsetFactor, 2)
      assert.equal(m.material.polygonOffsetUnits, 4)
    }
    chunks.disposeChunks()
  } finally {
    disposeModelMaterials(modelMats)
    mats.dispose()
    restore()
  }
})
