// Custom-orientation Unity Bridge v2 & shared React UI contract tests.
// Pins:
// * `toolAdapter.settingsFor` forwards `buildAxis` and changes `settingsKey` on axis change;
// * `ViewCube.tsx` renders `<BuildAxis />` unconditionally in Unity host mode (no `!host` gate);
// * `AppShell.tsx` handles Backquote (` / Shift+`) build-axis cycling in Unity host mode;
// * `RailFolder.tsx` keeps `SHOW_QUICK_BUILD = false` hidden while routing crossover switches
//   through `stationHostCommit()?.commitCrossoverSwitch`;
// * `main.tsx` adopts host `buildAxis` on station switches and wires `commitCrossoverSwitch`
//   to `edit.rail.switch`;
// * `stationDelta.ts` preserves oriented cell (`axis`, `plan`, `planUv`, `patches`) and
//   module (`axis`, `railOffset`, `diversion`, `junctionSide`) fields across Bridge v2 deltas.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { settingsFor, settingsKey } from '../../game/src/unity-ui/toolAdapter.ts'
import { reduce } from '../../game/src/unity-ui/stationBridge.ts'
import { applyStationDelta } from '../../game/src/unity-ui/stationDelta.ts'
import { serialize } from '../../game/src/persistence/save.ts'
import { toState } from '../../game/src/build/model.ts'

test('toolAdapter forwards buildAxis and varies settingsKey when axis changes', () => {
  const base = {
    tool: 'block',
    moduleType: 'gate',
    moduleRot: 0,
    buildAxis: 0,
  }
  const s0 = settingsFor(base)
  const s45 = settingsFor({ ...base, buildAxis: 45 })
  assert.equal(s0.buildAxis, 0)
  assert.equal(s45.buildAxis, 45)
  assert.notEqual(settingsKey('block', s0), settingsKey('block', s45))
})

test('ViewCube and AppShell expose buildAxis switcher and Backquote cycling in Unity host mode', () => {
  const viewCube = readFileSync(new URL('../../game/src/app/ViewCube.tsx', import.meta.url), 'utf8')
  assert.match(viewCube, /<BuildAxis\s*\/>/, 'ViewCube renders BuildAxis switcher')
  assert.doesNotMatch(viewCube, /!host\s*&&\s*<BuildAxis/, 'BuildAxis is not gated off in Unity host mode')

  const appShell = readFileSync(new URL('../../game/src/app/windows/AppShell.tsx', import.meta.url), 'utf8')
  assert.match(appShell, /e\.code === 'Backquote'/, 'AppShell binds Backquote cycling')
  assert.doesNotMatch(appShell, /!host\s*&&\s*e\.code === 'Backquote'/, 'Backquote cycling is not gated off in Unity host mode')
})

test('RailFolder hides Quick Build button and routes crossover switches through host commit port', () => {
  const railFolder = readFileSync(new URL('../../game/src/app/rail/folders/RailFolder.tsx', import.meta.url), 'utf8')
  assert.match(railFolder, /const SHOW_QUICK_BUILD = false\b/, 'Quick Build UI button stays hidden')
  assert.match(railFolder, /commitCrossoverSwitch\?\.\(track\.id,\s*crossed\)/, 'RailFolder dispatches crossover switch to host')

  const mainTsx = readFileSync(new URL('../../game/src/unity-ui/main.tsx', import.meta.url), 'utf8')
  assert.match(mainTsx, /const buildAxis = number\(state\.buildAxis,\s*parsed\.buildAxis\s*\?\?\s*0\)/, 'main.tsx adopts host buildAxis on station switch')
  assert.match(
    mainTsx,
    /commitCrossoverSwitch:\s*\(trackId,\s*crossed\)\s*=>\s*sendRevisionedEdit\('edit\.rail\.switch',\s*\{\s*trackId,\s*crossed\s*\}\)/,
    'main.tsx wires commitCrossoverSwitch to edit.rail.switch',
  )
})

test('stationDelta preserves oriented cells and diverted/angled tracks across Bridge v2 deltas', () => {
  const baseState = toState({ name: 'DeltaOriented', seed: 1, cells: [], modules: [], lines: [] })
  const plan = [0, 0, 0.70710678, 0.70710678, 0, 1.41421356, -0.70710678, 0.70710678]
  const patches = [[0, 0, 0.5, 0.5, 0, 1.0, -0.5, 0.5]]
  const changedCell = {
    x: 2, y: 3, z: -5, fill: 'solid',
    axis: 45,
    plan,
    planUv: [1.5, 2.5],
    patches,
    tags: ['wall'],
  }
  const changedTrack = {
    id: 'tr-1', type: 'track', x: 10, y: -4, z: -10, w: 40, d: 3,
    rot: 33 / 90,
    axis: 33,
    railOffset: [0.25, -0.15],
    junctionSide: 1,
    diversion: { end: 1, across: 15, lead: 1, crossed: true },
    cfg: { line: '1', dir: 'up', power: 'third-rail' },
  }
  const rawDelta = {
    schemaVersion: 1,
    baseRevision: 1,
    revision: 2,
    savedAt: '2026-12-13T12:00:00.000Z',
    removedCells: [],
    changedCells: [],
    changedCellsJson: [JSON.stringify(changedCell)],
    removedModules: [],
    changedModules: [],
    changedModulesJson: [JSON.stringify(changedTrack)],
  }
  const empty = {
    ready: true,
    sessionId: 's-1',
    revision: -1,
    sourceId: null,
    sourceHash: null,
    document: null,
    documentRevision: -1,
    state: {},
    capabilities: {},
    rejects: [],
  }
  const snap0 = reduce(empty, {
    sessionId: 's-1',
    kind: 'commit',
    revision: 1,
    stationEpoch: 1,
    payload: { sourceId: 'new', document: serialize(baseState) },
  })
  const snap1 = reduce(snap0, {
    sessionId: 's-1',
    kind: 'commit',
    revision: 2,
    stationEpoch: 1,
    payload: { sourceId: 'edit.oriented', delta: rawDelta },
  })
  assert.ok(snap1.delta, 'Bridge v2 reduce parses changedCellsJson & changedModulesJson into delta')
  const next = applyStationDelta(baseState, snap1.delta)
  assert.equal(next.cells.length, 1)
  assert.equal(next.cells[0].axis, 45)
  assert.deepEqual(next.cells[0].plan, plan)
  assert.deepEqual(next.cells[0].planUv, [1.5, 2.5])
  assert.deepEqual(next.cells[0].patches, patches)

  assert.equal(next.modules.length, 1)
  assert.equal(next.modules[0].axis, 33)
  assert.deepEqual(next.modules[0].railOffset, [0.25, -0.15])
  assert.equal(next.modules[0].junctionSide, 1)
  assert.deepEqual(next.modules[0].diversion, { end: 1, across: 15, lead: 1, crossed: true })
})
