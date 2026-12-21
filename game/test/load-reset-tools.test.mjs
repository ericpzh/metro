import test from 'node:test'
import assert from 'node:assert/strict'
import { serialize } from '../src/persistence/save.ts'
import { emptyStation } from '../src/data/reference-station.ts'
import { toState } from '../src/build/model.ts'
import { DEFAULT_MATERIAL } from '../src/sim/finishes.ts'
import { DEFAULT_ZONE_BRUSH } from '../src/app/store/catalog.ts'
import { INITIAL_TOOL_STATE } from '../src/app/store/slices/ToolSlice.ts'
import { INITIAL_RAIL_STATE } from '../src/app/store/slices/RailSlice.ts'
import { INITIAL_PAINT_STATE } from '../src/app/store/slices/PaintSlice.ts'

const originalWorker = globalThis.Worker
test.before(() => {
  globalThis.Worker = class {
    postMessage() {}
  }
})
test.after(() => {
  globalThis.Worker = originalWorker
})

const { useStore } = await import('../src/app/store.ts')

function dirtyAllTools() {
  const s = useStore.getState()
  s.setTool('block')
  s.setAutoWalls(true)
  s.setHalfWall(true)
  s.setModuleType('bench-wood-2')
  s.setModuleRot(2)
  s.setLineSpacing(3)
  s.setPaintMode('surface')
  s.setPaintFinish('wall.ceramic')
  s.setZoneBrush('paid')
  s.setZoneOverlay(true)
  s.setRailLine('L99')
  s.setRailDir('down')
  s.rotateRail()
  s.setTunnelLength(64)
  s.setGuideExitId('exit-old')
  s.openSignComposer()
  s.beginPick()
  s.setTool('module')
}

function assertToolsAtDefaults(label) {
  const s = useStore.getState()
  assert.equal(s.tool, 'select', `${label}: tool resets to select`)
  assert.equal(s.previousTool, 'select', `${label}: previousTool resets to select`)
  assert.equal(s.autoWalls, INITIAL_TOOL_STATE.autoWalls, `${label}: autoWalls resets`)
  assert.equal(s.halfWall, INITIAL_TOOL_STATE.halfWall, `${label}: halfWall resets`)
  assert.equal(s.halfCorner, INITIAL_TOOL_STATE.halfCorner, `${label}: halfCorner resets`)
  assert.equal(s.triangles, INITIAL_TOOL_STATE.triangles, `${label}: triangles resets`)
  assert.equal(s.suspendedCeiling, INITIAL_TOOL_STATE.suspendedCeiling, `${label}: suspendedCeiling resets`)
  assert.equal(s.moduleType, INITIAL_TOOL_STATE.moduleType, `${label}: moduleType resets`)
  assert.equal(s.moduleRot, INITIAL_TOOL_STATE.moduleRot, `${label}: moduleRot resets`)
  assert.equal(s.lineSpacing, INITIAL_TOOL_STATE.lineSpacing, `${label}: lineSpacing resets`)
  assert.equal(s.guideExitId, null, `${label}: guideExitId resets`)
  assert.equal(s.zoneBrush, DEFAULT_ZONE_BRUSH, `${label}: zoneBrush resets`)
  assert.equal(s.zoneOverlayOn, false, `${label}: zoneOverlayOn resets`)
  assert.equal(s.paintMode, INITIAL_PAINT_STATE.paintMode, `${label}: paintMode resets`)
  assert.equal(s.paintBaseMode, INITIAL_PAINT_STATE.paintBaseMode, `${label}: paintBaseMode resets`)
  assert.equal(s.paintFinish, DEFAULT_MATERIAL, `${label}: paintFinish resets`)
  assert.equal(s.railLineId, INITIAL_RAIL_STATE.railLineId, `${label}: railLineId resets`)
  assert.equal(s.railDir, INITIAL_RAIL_STATE.railDir, `${label}: railDir resets`)
  assert.equal(s.railRot, INITIAL_RAIL_STATE.railRot, `${label}: railRot resets`)
  assert.equal(s.tunnelLength, INITIAL_RAIL_STATE.tunnelLength, `${label}: tunnelLength resets`)
  assert.equal(s.moveDraft, null, `${label}: moveDraft cleared`)
  assert.equal(s.pickDraft, null, `${label}: pickDraft cleared`)
  assert.equal(s.signEditorFor, null, `${label}: signEditorFor cleared`)
  assert.equal(s.signComposing, false, `${label}: signComposing cleared`)
  assert.equal(s.signPreview, null, `${label}: signPreview cleared`)
}

test('loading a save, demo, or new station clears active tools and restores fresh defaults', () => {
  const saved = serialize(toState(emptyStation('Saved')))

  dirtyAllTools()
  useStore.getState().loadFromText(saved)
  assertToolsAtDefaults('loadFromText')

  dirtyAllTools()
  useStore.getState().loadReference('zoo')
  assertToolsAtDefaults('loadReference')

  dirtyAllTools()
  useStore.getState().newStation()
  assertToolsAtDefaults('newStation')
})

test('failed loadFromText leaves the active tool untouched', () => {
  dirtyAllTools()
  useStore.getState().loadFromText('{ not valid json')
  assert.equal(useStore.getState().tool, 'module', 'invalid save keeps active tool')
  assert.equal(useStore.getState().moduleType, 'bench-wood-2', 'invalid save keeps moduleType')
})
