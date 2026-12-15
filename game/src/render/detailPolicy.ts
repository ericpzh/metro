export type GraphicsQuality = 'high' | 'balanced' | 'low'

/** Independent model detail tier served directly by each model builder. */
export type ModelDetail = GraphicsQuality

export const MODEL_DETAILS: readonly ModelDetail[] = ['high', 'balanced', 'low']

export function isGraphicsQuality(value: unknown): value is GraphicsQuality {
  return value === 'high' || value === 'balanced' || value === 'low'
}

export function nextGraphicsQuality(current: GraphicsQuality): GraphicsQuality {
  return MODEL_DETAILS[(MODEL_DETAILS.indexOf(current) + 1) % MODEL_DETAILS.length]
}

/**
 * Above this many modules, 显示其他层 ghosts only the storeys next to the active
 * one. The ghost slice had no bound on document size at all, so a five-storey,
 * 76k-module station drew four extra storeys of structure and furniture by
 * default. The distant storeys keep nothing in the edit view; 隐藏界面 still shows
 * the station whole.
 */
export const DENSE_STATION_MODULES = 20_000

/** True when the document is large enough to bound its distant ghost fixtures. */
export function isDenseStation(moduleCount: number): boolean {
  return moduleCount >= DENSE_STATION_MODULES
}
