import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { AUTOSAVE_KEY } from '../../game/src/app/autosave.ts'
import { serialize, parse } from '../../game/src/persistence/save.ts'
import { toState } from '../../game/src/build/model.ts'
import { reduce } from '../../game/src/unity-web/stationBridge.ts'
import { applyStationDelta } from '../../game/src/unity-web/stationDelta.ts'
import { createWebGlAutosave } from '../../game/src/unity-web/webglAutosave.ts'

const CUSTOM_FLOORS = [
  { label: 'B1', z: -15 },
  { label: '1F', z: 1 },
  { label: '2F', z: 10 },
]

function memoryStorage() {
  const map = new Map()
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null },
    setItem(key, value) { map.set(key, String(value)) },
    removeItem(key) { map.delete(key) },
    peek(key) { return map.has(key) ? map.get(key) : null },
  }
}

function makeFakeTarget() {
  const listeners = new Map()
  return {
    visibilityState: 'visible',
    addEventListener(type, fn) {
      const set = listeners.get(type) ?? new Set()
      set.add(fn)
      listeners.set(type, set)
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn) },
    emit(type) { for (const fn of listeners.get(type) ?? []) fn() },
  }
}

test('Bridge v2 reducer, stationDelta, and WebGL autosave round-trip custom floors', () => {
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

  const storage = memoryStorage()
  const win = makeFakeTarget()
  const doc = makeFakeTarget()
  const autosave = createWebGlAutosave({
    enabled: true,
    storage,
    intervalMs: 300_000,
    windowTarget: win,
    documentTarget: doc,
    setIntervalFn: () => 1,
    clearIntervalFn: () => {},
  })

  autosave.noteCommit({ sessionId: 's-1', revision: 1, stationEpoch: 1, sourceId: 'new', documentText: initialSave })
  autosave.noteCommit({ sessionId: 's-1', revision: 2, stationEpoch: 1, sourceId: 'edit.floors', documentText: null, delta: rawDelta })
  win.emit('pagehide')

  const saved = storage.peek(AUTOSAVE_KEY)
  assert.ok(saved)
  const reloaded = parse(saved)
  assert.equal(reloaded.ok, true)
  assert.deepEqual(reloaded.state.floors, CUSTOM_FLOORS)
})

test('Unity shell main.tsx wires commitFloors to edit.floors', () => {
  const src = readFileSync(new URL('../../game/src/unity-web/main.tsx', import.meta.url), 'utf8')
  assert.match(src, /commitFloors:\s*floors\s*=>\s*sendRevisionedEdit\('edit\.floors',\s*\{\s*floors\s*\}\)/)
})
