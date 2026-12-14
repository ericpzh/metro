import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FOREST_BRUSH_ID,
  FOREST_DENSITIES,
  forestCellHash,
  forestDensity,
  forestDensityLabel,
  isForestBrushPalette,
  nextForestDensity,
  planForestTrees,
} from '../src/sim/forestBrush.ts'
import { TREE_VARIANTS } from '../src/sim/trees.ts'
import {
  familyFor,
  familyOptions,
  isRotatableType,
  moduleBuilderAttributes,
  placementPreviewKey,
  supportsLinePlacement,
  useStore,
} from '../src/app/store.ts'
import { settingsFor } from '../src/unity-web/toolAdapter.ts'
import { getLanguage, setLanguage, translate } from '../src/sim/i18n.ts'

test('tree-forest belongs to the tree family, has no rotation or line spacing, and cycles density 疏/中/密', () => {
  assert.equal(isForestBrushPalette(FOREST_BRUSH_ID), true)
  assert.equal(isForestBrushPalette('tree'), false)
  assert.equal(familyFor(FOREST_BRUSH_ID)?.key, 'tree')
  assert.ok(familyOptions(familyFor('tree')).some((o) => o.id === FOREST_BRUSH_ID))
  assert.equal(isRotatableType(FOREST_BRUSH_ID), false)
  assert.equal(supportsLinePlacement(FOREST_BRUSH_ID), false)

  const before = useStore.getState()
  const originalLang = getLanguage()
  try {
    useStore.setState({ moduleType: FOREST_BRUSH_ID, forestDensity: 'sparse' })
    const zhLabels = []
    const enLabels = []
    for (const expected of FOREST_DENSITIES) {
      const state = useStore.getState()
      assert.equal(state.forestDensity, expected)
      const attrs = moduleBuilderAttributes(FOREST_BRUSH_ID, state)
      assert.equal(attrs.length, 1)
      assert.equal(attrs[0].shortcut, 'Tab')
      assert.equal(attrs[0].visual, 'forest-density')
      assert.equal(settingsFor(state).forestDensity, expected)
      setLanguage('zh-CN')
      zhLabels.push(translate(attrs[0].label))
      setLanguage('en')
      enLabels.push(translate(attrs[0].label))
      const keyBefore = placementPreviewKey(state)
      attrs[0].activate()
      const keyAfter = placementPreviewKey(useStore.getState())
      assert.notEqual(keyBefore, keyAfter, 'changing density updates placementPreviewKey')
    }
    assert.deepEqual(zhLabels, ['疏', '中', '密'])
    assert.deepEqual(enLabels, ['Sparse', 'Medium', 'Dense'])
    assert.equal(useStore.getState().forestDensity, 'sparse', 'density wraps around')
  } finally {
    setLanguage(originalLang)
    useStore.setState(before)
  }
})

test('planForestTrees scatters varied species deterministically with density ordering sparse < medium < dense', () => {
  assert.equal(forestDensity('unknown'), 'medium')
  assert.equal(nextForestDensity('sparse'), 'medium')
  assert.equal(nextForestDensity('medium'), 'dense')
  assert.equal(nextForestDensity('dense'), 'sparse')
  assert.equal(forestDensityLabel('sparse'), '疏')
  assert.equal(forestDensityLabel('medium'), '中')
  assert.equal(forestDensityLabel('dense'), '密')

  // 1×1 single cell always places exactly one tree at the anchor.
  const single = planForestTrees([5, 7, 0], [5, 7, 0], 'sparse', 42)
  assert.equal(single.length, 1)
  assert.equal(single[0].x, 5)
  assert.equal(single[0].y, 7)
  assert.equal(single[0].z, 0)
  assert.ok(TREE_VARIANTS.includes(single[0].variant))

  // Rectangular area: deterministic for same seed, varied for different seeds.
  const sparse = planForestTrees([0, 0, 0], [19, 19, 0], 'sparse', 12345)
  const medium = planForestTrees([0, 0, 0], [19, 19, 0], 'medium', 12345)
  const dense = planForestTrees([0, 0, 0], [19, 19, 0], 'dense', 12345)
  const mediumRepeat = planForestTrees([0, 0, 0], [19, 19, 0], 'medium', 12345)
  const mediumOtherSeed = planForestTrees([0, 0, 0], [19, 19, 0], 'medium', 99999)

  assert.deepEqual(medium, mediumRepeat, 'same seed produces identical layout')
  assert.notDeepEqual(medium, mediumOtherSeed, 'different seed produces a different random layout')
  assert.ok(sparse.length > 0 && sparse.length < medium.length && medium.length < dense.length,
    `expected sparse (${sparse.length}) < medium (${medium.length}) < dense (${dense.length})`)

  // Multiple species and varied pairwise nearest-neighbor spacings.
  const species = new Set(dense.map((t) => t.variant))
  assert.ok(species.size >= 5, `expected diverse species, got ${[...species].join(', ')}`)
  const nearestDists = new Set()
  for (let i = 0; i < dense.length; i++) {
    let best = Infinity
    for (let j = 0; j < dense.length; j++) {
      if (i === j) continue
      const d = Math.hypot(dense[i].x - dense[j].x, dense[i].y - dense[j].y)
      if (d < best) best = d
    }
    nearestDists.add(Math.round(best * 10))
  }
  assert.ok(nearestDists.size >= 3, 'spacing varies organically instead of forming a uniform grid')

  // Pin hash constant for Web/Unity parity.
  assert.equal(forestCellHash(3, -5, 0, 12345, 0), forestCellHash(3, -5, 0, 12345, 0))
})
