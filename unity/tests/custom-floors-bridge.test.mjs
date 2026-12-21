import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { serialize } from '../../game/src/persistence/save.ts'
import { toState } from '../../game/src/build/model.ts'
import { reduce } from '../../game/src/unity-ui/stationBridge.ts'
import { applyStationDelta } from '../../game/src/unity-ui/stationDelta.ts'

const CUSTOM_FLOORS = [
  { label: 'B1', z: -15 },
  { label: '1F', z: 1 },
  { label: '2F', z: 10 },
]

test('Bridge v2 reducer and stationDelta round-trip custom floors', () => {
  const rawDelta = {
    schemaVersion: 1,
    baseRevision: 1,
    revision: 2,
    savedAt: '2026-12-13T12:00:00.000Z',
    floors: CUSTOM_FLOORS,
    removedCells: [],
    changedCells: [],
    removedModules: [],
    changedModules: [],
  }

  const baseState = toState({ name: 'Custom', nameEn: 'Custom', seed: 1, cells: [], modules: [], lines: [] })
  const initialSave = serialize(baseState)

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
    payload: { sourceId: 'new', document: initialSave },
  })
  const snap1 = reduce(snap0, {
    sessionId: 's-1',
    kind: 'commit',
    revision: 2,
    stationEpoch: 1,
    payload: { sourceId: 'edit.floors', delta: rawDelta },
  })
  assert.ok(snap1.delta)
  assert.deepEqual(snap1.delta.floors, CUSTOM_FLOORS)

  const nextState = applyStationDelta(baseState, snap1.delta)
  assert.deepEqual(nextState.floors, CUSTOM_FLOORS)
})

test('Unity shell main.tsx wires commitFloors to edit.floors', () => {
  const src = readFileSync(new URL('../../game/src/unity-ui/main.tsx', import.meta.url), 'utf8')
  assert.match(src, /commitFloors:\s*floors\s*=>\s*sendRevisionedEdit\('edit\.floors',\s*\{\s*floors\s*\}\)/)
})
