import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {
  EXIT_LIGHT_ARROWS,
  EXIT_LIGHT_FLOOR,
  EXIT_LIGHT_VARIANTS,
  EXIT_LIGHT_WALL,
  exitLightArrow,
  exitLightMountPaletteId,
  exitLightVariantFor,
  isFloorExitLight,
  isWallExitLight,
  nextExitLightArrow,
  parseExitLightMount,
} from '../src/sim/exitLights.ts'
import {
  allowsNarrowWallFace,
  equipmentReason,
  isWallMounted,
  moduleEnvelope,
  wallDecorAnchorZ,
  wallFaceSpec,
  wallMountCourses,
} from '../src/sim/placement.ts'
import { isSimInertDecorModule } from '../src/sim/decorInert.ts'
import { createModule } from '../src/build/model/Equipment.ts'
import {
  MODULE_OPTIONS,
  familyFor,
  familyOptions,
  folderForModule,
  isDecorType,
  isExitType,
  isRotatableType,
  isWallMountedType,
  supportsLinePlacement,
} from '../src/app/store/catalog.ts'
import { builderAttributeState, moduleBuilderAttributes } from '../src/app/store/builderAttributes.ts'
import { useStore } from '../src/app/store.ts'
import { isCitySpecificThumbnailId } from '../src/app/moduleThumbnailAssets.ts'
import { buildModule } from '../src/render/models.ts'
import { blobRadius } from '../src/render/contactShadowManager.ts'
import { RoomNightLights } from '../src/render/scene/systems/RoomNightLights.ts'

test('exit-light catalog: Wall and Floor mount variants live in security (安全) folder with Tab-cycled arrow direction', () => {
  const family = familyFor('exit-light-wall')
  assert.ok(family && family.key === 'exit-light')
  assert.deepEqual(familyOptions(family).map((o) => o.id), ['exit-light-wall', 'exit-light-floor'])

  for (const mount of ['wall', 'floor']) {
    const id = exitLightMountPaletteId(mount)
    assert.equal(parseExitLightMount(id), mount)
    assert.ok(MODULE_OPTIONS.some((o) => o.id === id), `missing palette option ${id}`)
    assert.equal(folderForModule(id), 'security')
    assert.equal(isDecorType(id), true)
    assert.equal(isExitType(id), false, `${id} must not be classified as head-house exit`)
    assert.equal(isCitySpecificThumbnailId(id), false, `${id} must use base thumbnail, not 12 city copies`)
    assert.equal(supportsLinePlacement(id), true)
    assert.equal(isRotatableType(id), true)
    assert.equal(isWallMountedType(id), mount === 'wall')

    const attrs = moduleBuilderAttributes(id, builderAttributeState(useStore.getState()))
    const dirAttr = attrs.find((a) => a.kind === 'direction')
    assert.ok(dirAttr, `${id} must expose a direction builder attribute`)
    assert.equal(dirAttr.shortcut, 'Tab', `${id} arrow direction must be assigned to Tab`)
  }

  assert.equal(nextExitLightArrow('left'), 'right')
  assert.equal(nextExitLightArrow('right'), 'both')
  assert.equal(nextExitLightArrow('both'), 'left')
})

test('exit-light placement: wall variants mount compactly on walls/narrow faces; floor variants sit flush on floor', () => {
  const cells = [
    { x: 0, y: 0, z: 0, fill: 'solid', tag: 'floor' },
    { x: 0, y: -1, z: 0, fill: 'solid', tag: 'floor' },
    { x: 0, y: -1, z: 1, fill: 'solid', tag: 'wall' },
  ]
  for (const mount of ['wall', 'floor']) {
    for (const arrow of EXIT_LIGHT_ARROWS) {
      const variant = exitLightVariantFor(mount, arrow)
      const mod = createModule(exitLightMountPaletteId(mount), 0, 0, 0, `el-${variant}`, 0, undefined, 'up', 'lane', [], undefined, { exitLightArrow: arrow })
      assert.ok(mod && mod.type === 'exit-light')
      assert.equal(mod.cfg.variant, variant)
      assert.equal(isSimInertDecorModule(mod), true)
      assert.equal(blobRadius(mod), 0)

      const env = moduleEnvelope(mod)
      assert.ok(env)
      if (mount === 'wall') {
        assert.equal(isWallExitLight(mod.cfg), true)
        assert.equal(isFloorExitLight(mod.cfg), false)
        assert.equal(isWallMounted(mod), true)
        assert.equal(allowsNarrowWallFace(mod), true)
        assert.deepEqual(wallMountCourses(mod), [0])
        assert.equal(wallDecorAnchorZ(mod, 1), 0)
        const wf = wallFaceSpec(mod)
        assert.ok(wf && wf.narrowAllowed)
        assert.ok(Math.abs(wf.halfW - EXIT_LIGHT_WALL.width / 2) < 1e-6)
        assert.ok(Math.abs((env.y1 - env.y0) - EXIT_LIGHT_WALL.depth) < 1e-6)
        assert.equal(equipmentReason(cells, [], mod), '')
      } else {
        assert.equal(isWallExitLight(mod.cfg), false)
        assert.equal(isFloorExitLight(mod.cfg), true)
        assert.equal(isWallMounted(mod), false)
        assert.equal(allowsNarrowWallFace(mod), false)
        assert.deepEqual(wallMountCourses(mod), [])
        assert.ok(Math.abs((env.z1 - env.z0) - EXIT_LIGHT_FLOOR.height) < 1e-6)
        assert.equal(equipmentReason(cells, [], mod), '')
      }
      assert.equal(exitLightArrow(mod.cfg), arrow)
    }
  }
})

test('exit-light 3D model and night lights: wall has slight thickness, floor is flush, both glow and emit dim light', () => {
  const mats = {
    steel: new THREE.MeshStandardMaterial({ name: 'steel', color: 0xc0c6cc }),
    darkSteel: new THREE.MeshStandardMaterial({ name: 'darkSteel', color: 0x22262b }),
  }
  const modules = EXIT_LIGHT_VARIANTS.map((variant, i) => {
    const [mount, arrow] = variant.split('-')
    return createModule(exitLightMountPaletteId(mount), i, 0, 0, `m-${variant}`, 0, undefined, 'up', 'lane', [], undefined, { exitLightArrow: arrow })
  })
  const data = { cells: [], modules, lines: [] }

  for (const mod of modules) {
    const obj = buildModule(mod, { mats, data, detail: 'high' })
    assert.ok(obj, `model missing for ${mod.id}`)
    obj.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(obj)
    const size = new THREE.Vector3()
    box.getSize(size)

    let hasEmissive = false
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        const m = child.material
        if (m instanceof THREE.MeshStandardMaterial && m.emissiveIntensity > 0.5) {
          hasEmissive = true
        }
      }
    })
    assert.equal(hasEmissive, true, `${mod.id} must have a glowing emissive face material`)

    if (isWallExitLight(mod.cfg)) {
      assert.ok(size.y > 0.018 && size.y < 0.035, `wall thickness ${size.y} should be slight (~24 mm)`)
      assert.ok(size.x > 0.30 && size.x < 0.42, `wall width ${size.x} should be compact (~0.36 m)`)
      assert.ok(size.z > 0.12 && size.z < 0.22, `wall height ${size.z} should be compact (~0.16 m)`)
    } else {
      assert.ok(size.z > 0.002 && size.z <= 0.006, `floor height ${size.z} should be flush (~4 mm)`)
      assert.ok(size.x > 0.14 && size.x < 0.22, `floor diameter ${size.x} should be compact (~0.18 m)`)
    }
  }

  const scene = new THREE.Scene()
  const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 200)
  cam.position.set(2, -4, 3)
  cam.lookAt(2, 0, 1)
  cam.updateMatrixWorld(true)
  const night = new RoomNightLights(scene)
  night.update(data, 0, cam, true)
  assert.equal(night.clusterCount, EXIT_LIGHT_VARIANTS.length)
  assert.ok(night.activeRoomLightCount > 0, 'exit-light should activate dim green night lights')
  night.dispose()
})
