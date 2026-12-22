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
import { INITIAL_VIEW_STATE } from '../src/app/store/slices/ViewSlice.ts'
import { DEFAULT_SECTION_AZIMUTH } from '../src/render/section.ts'
import { DEFAULT_FOV } from '../src/render/scene/systems/CameraSystem.ts'
import { cameraRig } from './support/camera-rig.mjs'

const originalWorker = globalThis.Worker
const workerMessages = []
test.before(() => {
  globalThis.Worker = class {
    postMessage(msg) { workerMessages.push(msg) }
  }
})
test.after(() => {
  globalThis.Worker = originalWorker
})

const { useStore } = await import('../src/app/store.ts')

function dirtyAllSessionState() {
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
  // Dirty view, level, overlays, section, floating panels, and simulation state.
  s.setActiveZ(-15)
  s.setGhostOther(false)
  s.setAutoCeiling(true)
  s.setCutaway(true)
  s.setHideSectionSurface(true)
  s.setHideWalls(true)
  s.setHideGround(true)
  s.setHideRoof(true)
  s.setHideUI(true)
  s.setOrtho(true)
  s.setOverlay(true)
  s.setExplodedView(true)
  s.beginWalkDrop(true)
  s.setTimePanel(true)
  s.setChartsPanel(true)
  s.placeSection([12, 34, -15])
  s.rotateSection()
  s.setSectionOffset(7.5)
  s.followPassenger(42)
  s.select({ kind: 'cell', key: '1,2,-15', label: '(1, 2, -15)' })
  s.setPlaying(true)
  s.setSpeed(16)
  s.setMetrics({ tick: 99, simTime: 30000, population: 120, crowdLos: 'C', leftBehind: 2, boarded: 50, alighted: 40, exited: 30, trainArrivals: 4, trainsLate: 0, gateQueue: 1, escalatorQueue: 0, liftQueue: 0, doorQueue: 0, period: 'peak', agentsCap: false, tickMs: 1, stuck: 0 })
  s.setHistory({ reset: true, from: 0, start: 23400, step: 60, values: new Float32Array(10) })
}

function assertSessionAtDefaults(label, expectedActiveZ) {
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
  assert.equal(s.selected, null, `${label}: selected cleared`)
  // View state resets completely.
  assert.equal(s.activeZ, expectedActiveZ, `${label}: activeZ resets to expected opening level`)
  assert.equal(s.explodedView, INITIAL_VIEW_STATE.explodedView, `${label}: explodedView resets`)
  assert.equal(s.walkPhase, INITIAL_VIEW_STATE.walkPhase, `${label}: walkPhase resets`)
  assert.equal(s.walkDropDragging, INITIAL_VIEW_STATE.walkDropDragging, `${label}: walkDropDragging resets`)
  assert.equal(s.walkSpawn, INITIAL_VIEW_STATE.walkSpawn, `${label}: walkSpawn resets`)
  assert.equal(s.walkViewBefore, INITIAL_VIEW_STATE.walkViewBefore, `${label}: walkViewBefore resets`)
  assert.equal(s.followAgentId, null, `${label}: followAgentId resets`)
  assert.equal(s.passengerViewBefore, null, `${label}: passengerViewBefore resets`)
  assert.equal(s.ghostOtherLevels, INITIAL_VIEW_STATE.ghostOtherLevels, `${label}: ghostOtherLevels resets`)
  assert.equal(s.autoCeiling, INITIAL_VIEW_STATE.autoCeiling, `${label}: autoCeiling resets`)
  assert.equal(s.cutaway, INITIAL_VIEW_STATE.cutaway, `${label}: cutaway resets`)
  assert.equal(s.hideSectionSurface, INITIAL_VIEW_STATE.hideSectionSurface, `${label}: hideSectionSurface resets`)
  assert.equal(s.hideWalls, INITIAL_VIEW_STATE.hideWalls, `${label}: hideWalls resets`)
  assert.equal(s.hideGround, INITIAL_VIEW_STATE.hideGround, `${label}: hideGround resets`)
  assert.equal(s.hideRoof, INITIAL_VIEW_STATE.hideRoof, `${label}: hideRoof resets`)
  assert.equal(s.hideUI, INITIAL_VIEW_STATE.hideUI, `${label}: hideUI resets`)
  assert.equal(s.ortho, INITIAL_VIEW_STATE.ortho, `${label}: ortho resets`)
  assert.equal(s.overlayOn, INITIAL_VIEW_STATE.overlayOn, `${label}: overlayOn resets`)
  assert.equal(s.timePanel, INITIAL_VIEW_STATE.timePanel, `${label}: timePanel resets`)
  assert.equal(s.chartsPanel, INITIAL_VIEW_STATE.chartsPanel, `${label}: chartsPanel resets`)
  assert.equal(s.section.orientation.azimuth, DEFAULT_SECTION_AZIMUTH, `${label}: section azimuth resets`)
  assert.equal(s.section.offset, 0, `${label}: section offset resets`)
  // Simulation state resets completely.
  assert.equal(s.playing, false, `${label}: playing resets to paused`)
  assert.equal(s.speed, 1, `${label}: speed resets to 1x`)
  assert.equal(s.metrics, null, `${label}: metrics cleared`)
  assert.equal(s.graph, null, `${label}: graph cleared`)
  assert.equal(s.history.count, 0, `${label}: history cleared`)
  assert.deepEqual(s.past, [], `${label}: undo stack cleared`)
  assert.deepEqual(s.future, [], `${label}: redo stack cleared`)
  const lastInit = [...workerMessages].reverse().find((m) => m.type === 'init')
  assert.equal(lastInit?.speed, 1, `${label}: worker init receives reset speed 1`)
  assert.equal(lastInit?.playing, false, `${label}: worker init receives paused state`)
}

test('loading a save, demo, or new station resets tools, view flags, height level, panels, and sim state', () => {
  const savedAtDefault = serialize(toState(emptyStation('SavedDefault')))
  const savedAtB1 = serialize(toState(emptyStation('SavedB1')), new Date('2026-06-01T00:00:00Z'), -5)

  // Player-level preferences survive station switches.
  useStore.getState().setEdgeScrolling(false)
  useStore.getState().setShareStats(false)

  dirtyAllSessionState()
  useStore.getState().loadFromText(savedAtDefault)
  assertSessionAtDefaults('loadFromText(default)', 0)
  assert.equal(useStore.getState().edgeScrolling, false, 'player preference edgeScrolling preserved')
  assert.equal(useStore.getState().shareStats, false, 'player preference shareStats preserved')

  // Loading a second save resets activeZ to the second save's level (not the first save's).
  dirtyAllSessionState()
  useStore.getState().loadFromText(savedAtB1)
  assertSessionAtDefaults('loadFromText(B1)', -5)

  dirtyAllSessionState()
  useStore.getState().loadReference('zoo')
  assertSessionAtDefaults('loadReference(zoo)', -15)

  dirtyAllSessionState()
  useStore.getState().newStation()
  assertSessionAtDefaults('newStation', 0)
  assert.equal(useStore.getState().notice, null, 'newStation clears stale notice')

  // Also confirm active first-person walk mode resets cleanly on station switch
  useStore.getState().enterWalkMode({ x: 3.5, y: 4.5, footZ: 1, yaw: 0.5 })
  assert.equal(useStore.getState().walkPhase, 'walking')
  useStore.getState().newStation()
  assertSessionAtDefaults('newStation(fromWalk)', 0)
})

test('failed loadFromText leaves the active tool and view state untouched', () => {
  dirtyAllSessionState()
  useStore.getState().loadFromText('{ not valid json')
  assert.equal(useStore.getState().tool, 'module', 'invalid save keeps active tool')
  assert.equal(useStore.getState().moduleType, 'bench-wood-2', 'invalid save keeps moduleType')
  assert.equal(useStore.getState().activeZ, -15, 'invalid save keeps activeZ')
  assert.equal(useStore.getState().hideWalls, true, 'invalid save keeps hideWalls')
})

test('CameraSystem.resetForStation exits passenger eye view, resets orthoZoom, and allows fresh home framing', () => {
  const { cam, ctx } = cameraRig()
  try {
    cam.setPreset('plan')
    cam.zoomBy(0.25)
    cam.setFov(110)
    cam.beginEyeView()
    ctx.keys.add('w')

    // While eyeView is active, setPreset is blocked; resetForStation must clear it without restoring the old pose.
    cam.resetForStation()
    assert.equal(ctx.keys.size, 0, 'held camera pan keys cleared')
    assert.equal(cam.captureView().zoom, 1, 'orthographic zoom reset to 1')
    assert.equal(cam.controls.enabled, true, 'orbit controls re-enabled')

    cam.setPreset('iso')
    cam.setFov(DEFAULT_FOV)
    assert.equal(cam.fov(), DEFAULT_FOV, 'lens returns to default')
    assert.equal(cam.captureView().ortho, false, 'projection returns to perspective')
  } finally {
    cam.dispose()
  }
})
