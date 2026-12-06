import test from 'node:test'
import assert from 'node:assert/strict'
import { blockReason, moduleBlockedCells, moduleEnvelope, topBlockOver } from '../src/sim/placement.ts'
import { blockIndex } from '../src/sim/blockIndex.ts'
import { lightCeilingZ } from '../src/sim/lights.ts'

const light = (x, y, z, cfg = {}) => ({
  id: `light-${x}-${y}-${z}`,
  type: 'light',
  x, y, z, rot: 0,
  cfg: { variant: 'circular', ...cfg },
})

test('a ceiling fitting hangs from the block over its own cell, not the nominal storey line', () => {
  // The fitting sits in the room under a slab at z = 3; the saved record has no
  // `ceilingAnchored` because the slab was built after it (or the save predates
  // the field). Rendering already reads the real underside, so the collision box
  // must do the same: it reserves the fitting's own cell, never the top cell of
  // the storey five metres up.
  const cells = [
    { x: 0, y: 0, z: 0, fill: 'solid' },
    { x: 0, y: 0, z: 3, fill: 'solid' },
  ]
  const fitting = light(0, 0, 2)
  const modules = [fitting]
  assert.equal(topBlockOver(cells, fitting, modules), true)
  const box = moduleEnvelope(fitting, modules, cells)
  assert.ok(box)
  assert.equal(box.z1, 3, 'the slab above is its ceiling')
  assert.equal(box.z0, 3 - 0.08)

  const level = blockIndex(cells, modules)
  assert.equal(blockReason(cells, modules, 0, 0, 2, level).reason, 'equipment',
    'a block may not share the fitting’s own cell')
  assert.equal(blockReason(cells, modules, 0, 0, 6, level).ok, true,
    'the top cell of the storey is the next room, not the fitting’s')
  assert.equal(moduleBlockedCells(modules, 6, cells).has('0,0,6'), false)
})

test('a fitting with no real support still reads the nominal storey line', () => {
  // Nothing over the cell: `lightCeilingZ` is the only line there is, so the body
  // reserves the top cell the model draws it in — the long-standing reservation.
  const cells = [{ x: 0, y: 0, z: 0, fill: 'solid' }]
  const fitting = light(0, 0, 2)
  const modules = [fitting]
  assert.equal(topBlockOver(cells, fitting, modules), false)
  const box = moduleEnvelope(fitting, modules, cells)
  assert.ok(box)
  assert.equal(box.z1, lightCeilingZ(fitting))
  assert.equal(moduleBlockedCells(modules, 6, cells).has('0,0,6'), true)
  assert.equal(blockReason(cells, modules, 0, 0, 6).reason, 'equipment')
})

test('the saved flag still anchors a fitting when no grid is available', () => {
  const anchored = { ...light(0, 0, 2), ceilingAnchored: true }
  const box = moduleEnvelope(anchored, [])
  assert.ok(box)
  assert.equal(box.z1, 3, 'without cells the saved flag is the only answer')
})
