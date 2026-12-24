import test from 'node:test'
import assert from 'node:assert/strict'

import {
  MEASURE_OFFSET,
  measurePosition,
  measureText,
  paintMeasureText,
  surfaceMeasureText,
  wantsMeasure,
  wantsPaintMeasure,
  wantsSurfaceMeasure,
} from '../../game/src/unity-ui/pointerMeasure.ts'

// The pointer's drag size label (plan 27 §7). The C# publishes `cells.measure` as the
// footprint in metres; this module owns the wording and the show/hide rule, so the presenter
// only has to draw what it decides.

test('a live cell plan with a footprint wants a label', () => {
  assert.equal(wantsMeasure({ kind: 'add', measure: { length: 3, width: 4 } }), true)
  assert.equal(wantsMeasure({ kind: 'delete', measure: { length: 1, width: 1 } }), true)
  assert.equal(wantsMeasure({ kind: 'wall', measure: { length: 2, width: 1 } }), true)
})

test('a preview with no plan, or no measured footprint, stays unlabelled', () => {
  assert.equal(wantsMeasure(null), false)
  assert.equal(wantsMeasure({}), false)
  assert.equal(wantsMeasure({ kind: 'add' }), false)
  assert.equal(wantsMeasure({ kind: 'add', measure: { length: 0, width: 4 } }), false)
  assert.equal(wantsMeasure({ kind: 'module-run', measure: { length: 2, width: 1 } }), false)
})

test('the wording is length then width, in whole metres', () => {
  assert.equal(measureText({ kind: 'add', measure: { length: 3, width: 4 } }, 'zh'), '3 × 4 米')
  assert.equal(measureText({ kind: 'add', measure: { length: 3, width: 4 } }, 'en'), '3 × 4 m')
  assert.equal(measureText({ kind: 'add', measure: { length: 2.4, width: 1.6 } }, 'en'), '2 × 2 m')
  assert.equal(measureText({ kind: 'add' }, 'en'), '')
})

test('the label sits just off the pointer, inside the canvas', () => {
  const at = measurePosition(100, 50, { left: 10, top: 20 })
  assert.deepEqual(at, { left: 100 - 10 + MEASURE_OFFSET.x, top: 50 - 20 + MEASURE_OFFSET.y })
  assert.deepEqual(measurePosition(100, 50, null), {
    left: 100 + MEASURE_OFFSET.x,
    top: 50 + MEASURE_OFFSET.y,
  })
})

test('pavement and grass drags format their footprint in metres like blocks', () => {
  assert.equal(wantsSurfaceMeasure({ type: 'sidewalk', measure: { length: 4, width: 3 } }), true)
  assert.equal(wantsSurfaceMeasure({ type: 'lawn', erase: true, measure: { length: 5, width: 2 } }), true)
  assert.equal(wantsSurfaceMeasure({ type: 'sidewalk' }), false)
  assert.equal(wantsSurfaceMeasure({ type: 'lawn', measure: { length: 0, width: 2 } }), false)
  assert.equal(wantsSurfaceMeasure({ type: 'other', measure: { length: 2, width: 2 } }), false)
  assert.equal(surfaceMeasureText({ type: 'sidewalk', measure: { length: 4, width: 3 } }, 'zh'), '4 × 3 米')
  assert.equal(surfaceMeasureText({ type: 'lawn', measure: { length: 4, width: 3 } }, 'en'), '4 × 3 m')
  assert.equal(surfaceMeasureText({ type: 'sidewalk' }, 'en'), '')
})

test('material paint drags format their rectangle in metres and stay hidden on hover or pick', () => {
  assert.equal(wantsPaintMeasure({ mode: 'single', measure: { length: 4, width: 3 } }), true)
  assert.equal(wantsPaintMeasure({ mode: 'erase', measure: { length: 2, width: 5 } }), true)
  assert.equal(wantsPaintMeasure({ mode: 'single' }), false)
  assert.equal(wantsPaintMeasure({ mode: 'pick', measure: { length: 1, width: 1 } }), false)
  assert.equal(wantsPaintMeasure({ mode: 'single', measure: { length: 0, width: 3 } }), false)
  assert.equal(paintMeasureText({ mode: 'single', measure: { length: 4, width: 3 } }, 'zh'), '4 × 3 米')
  assert.equal(paintMeasureText({ mode: 'erase', measure: { length: 2, width: 5 } }, 'en'), '2 × 5 m')
  assert.equal(paintMeasureText({ mode: 'single' }, 'en'), '')
})
