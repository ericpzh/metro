import { parse, serialize } from '../persistence/save.ts'
import type { StationState } from '../build/model.ts'

export const AUTOSAVE_KEY = 'metro-game.autosave.v1'
export const AUTOSAVE_INTERVAL_MS = 300_000

interface DocumentState {
  station: StationState
  version: number
  stationEpoch: number
  activeZ?: number
  buildAxis?: number
}

interface AutosaveStore {
  getState: () => DocumentState
  subscribe: (listener: (state: DocumentState, previous: DocumentState) => void) => () => void
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>

export interface AutosaveEntry {
  state: StationState
  activeLevel?: number
  buildAxis?: number
}

export function readAutosaveEntry(storage: Storage): AutosaveEntry | null {
  try {
    const text = storage.getItem(AUTOSAVE_KEY)
    if (!text) return null
    const result = parse(text)
    if (!result.ok) return null
    return {
      state: result.state,
      ...(result.activeLevel !== undefined ? {activeLevel:result.activeLevel} : {}),
      ...(result.buildAxis !== undefined ? {buildAxis:result.buildAxis} : {}),
    }
  } catch { return null }
}

export function readAutosave(storage: Storage): StationState | null {
  return readAutosaveEntry(storage)?.state ?? null
}

/** Watch committed documents only; previews and simulation frames never dirty a save. */
export function watchAutosave(store: AutosaveStore, storage: Storage) {
  let savedVersion = store.getState().version
  let savedLevel = store.getState().activeZ
  let savedAxis = store.getState().buildAxis

  let hasStored = false
  try { hasStored = storage.getItem(AUTOSAVE_KEY) !== null } catch { hasStored = false }
  const flush = () => {
    const state = store.getState()
    const versionChanged = state.version !== savedVersion
    const levelChanged = hasStored && state.activeZ !== savedLevel
    if (!versionChanged && !levelChanged && state.buildAxis===savedAxis) return
    try {
      storage.setItem(AUTOSAVE_KEY, serialize(state.station, new Date(), state.activeZ, state.buildAxis))
      savedVersion = state.version
      savedLevel = state.activeZ
      savedAxis = state.buildAxis
      hasStored = true
    } catch { /* Keep dirty so the next interval retries unavailable/full storage. */ }
  }
  const unsubscribe = store.subscribe((state, previous) => {
    if (state.stationEpoch === previous.stationEpoch) return
    // Invalidate first: if the new station exceeds quota, never restore the old one.
    try { storage.removeItem(AUTOSAVE_KEY) } catch { /* Storage may be blocked. */ }
    hasStored = false
    flush()
  })
  return { flush, unsubscribe }
}
