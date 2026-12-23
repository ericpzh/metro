import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FACILITY_OPTIONS,
  MODULE_FAMILIES,
  MODULE_FOLDERS,
  MODULE_OPTIONS,
  familyAnchor,
  folderOptions,
  isDualSurfaceType,
  isWallMountedType,
} from '../src/app/store.ts'
import { isCeilingHung } from '../src/sim/placement.ts'
import { getLanguage, setLanguage, translate } from '../src/sim/i18n.ts'
import { PLATFORM_TILE, TUNNEL_TILE } from '../src/app/rail/helpers.ts'
import { placementInfoForTile, placementSurfaceLabel } from '../src/app/rail/placementInfo.ts'

test('every concrete variant and variant-less top-level item has placement hover info', () => {
  for (const option of MODULE_OPTIONS) {
    const info = placementInfoForTile(option.id)
    assert.ok(info, `${option.id} has hover placement info`)
    assert.ok(info.title.length > 0, `${option.id} has a hover title`)
    const expected = isDualSurfaceType(option.id)
      ? ['ground', 'wall']
      : isWallMountedType(option.id)
        ? ['wall']
        : isCeilingHung({ type: option.id })
          ? ['ceiling']
          : ['ground']
    assert.deepEqual(info.surfaces, expected, `${option.id} surface matches placement rules`)
  }
  for (const folder of MODULE_FOLDERS) {
    for (const option of folderOptions(folder)) {
      const info = placementInfoForTile(option.id)
      assert.ok(info, `plain top-level tile ${option.id} has hover placement info`)
      assert.equal(info.group, undefined, `plain tile ${option.id} has no family eyebrow`)
    }
  }
  for (const id of [PLATFORM_TILE, TUNNEL_TILE, ...FACILITY_OPTIONS.map((f) => f.id)]) {
    const info = placementInfoForTile(id)
    assert.ok(info, `${id} has hover placement info`)
    assert.deepEqual(info.surfaces, ['ground'])
  }
})

test('family parent tiles and non-placeable controls do not open a placement hover card', () => {
  for (const family of MODULE_FAMILIES) {
    assert.equal(placementInfoForTile(familyAnchor(family.key)), null, `family tile ${family.key} has no hover card`)
  }
  for (const id of ['block', 'wall', '__ceiling', '__cut-half', 'paid', 'none', 'wall.tile', 'move']) {
    assert.equal(placementInfoForTile(id), null, `${id} has no placement hover card`)
  }
})

test('mixed-surface families distinguish ground, wall, and ceiling per variant', () => {
  assert.deepEqual(placementInfoForTile('sign-ceiling')?.surfaces, ['ceiling'])
  assert.deepEqual(placementInfoForTile('sign-wall')?.surfaces, ['wall'])
  assert.deepEqual(placementInfoForTile('monitor-ceiling')?.surfaces, ['ceiling'])
  assert.deepEqual(placementInfoForTile('monitor-wall')?.surfaces, ['wall'])
  assert.deepEqual(placementInfoForTile('linemap-wall')?.surfaces, ['wall'])
  assert.deepEqual(placementInfoForTile('linemap-stand')?.surfaces, ['ground'])
  assert.deepEqual(placementInfoForTile('hanger-roof')?.surfaces, ['ceiling'])
  assert.deepEqual(placementInfoForTile('hanger-post')?.surfaces, ['ground'])
  assert.deepEqual(placementInfoForTile('cctv')?.surfaces, ['ceiling'])
  assert.deepEqual(placementInfoForTile('cctv-post')?.surfaces, ['ground'])
  assert.deepEqual(placementInfoForTile('exit-doorway-1')?.surfaces, ['wall'])
  assert.deepEqual(placementInfoForTile('exit-covered-1')?.surfaces, ['ground'])
  assert.deepEqual(placementInfoForTile('vent')?.surfaces, ['ceiling'])
  assert.deepEqual(placementInfoForTile('urinal')?.surfaces, ['wall'])
  assert.deepEqual(placementInfoForTile('ac-unit')?.surfaces, ['ground'])
  assert.deepEqual(placementInfoForTile('ac-unit-compact')?.surfaces, ['ground', 'wall'])
})

test('snapping items carry bilingual snap descriptions and surface labels translate cleanly', () => {
  const snappingIds = [
    'sign-wall',
    'door-steel-1',
    'door-wood-1',
    'door-glass-1',
    'curtain-wall',
    'psd-end',
    'psd-end-cover',
    'floor-mark-boarding',
    'floor-mark-waiting',
    'tactile-warning',
    'tactile-warning-strip',
    'stair-straight',
    'escalator',
    'exit',
    'exit-covered-1',
    'exit-uncovered-2',
    'lift',
    TUNNEL_TILE,
    'bridge',
  ]
  const original = getLanguage()
  try {
    for (const lang of ['zh-CN', 'en']) {
      setLanguage(lang)
      for (const surface of ['ground', 'wall', 'ceiling']) {
        assert.ok(translate(placementSurfaceLabel(surface)).length > 0)
      }
      for (const id of snappingIds) {
        const info = placementInfoForTile(id)
        assert.ok(info?.snap && translate(info.snap).length > 0, `${id} has a ${lang} snap description`)
      }
    }
    assert.equal(placementInfoForTile('bin')?.snap, undefined)
    assert.equal(placementInfoForTile('sign-ceiling')?.snap, undefined)
  } finally {
    setLanguage(original)
  }
})
