import type { StationState } from '../build/model.ts'
import { normalizeSavedLevel } from '../persistence/save.ts'

export const DEFAULT_OPENING_LEVEL = 0

/**
 * Open at the depth level recorded when the station was saved, defaulting to
 * `0 m` when none was specified.
 */
export function openingLevel(_station: StationState, savedLevel?: number): number {
  return normalizeSavedLevel(savedLevel) ?? DEFAULT_OPENING_LEVEL
}
