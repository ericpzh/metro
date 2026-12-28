import { isGraphicsQuality, type GraphicsQuality } from '../render/detailPolicy.ts'
import { detectWebGraphicsQuality } from './hardwareProfile.ts'

export type GraphicsQualitySetting = GraphicsQuality | 'auto'

export const GRAPHICS_QUALITY_SETTINGS: readonly GraphicsQualitySetting[] = ['auto', 'low', 'balanced', 'high']

const KEY = 'metro-game.graphics-quality'

export function isGraphicsQualitySetting(value: unknown): value is GraphicsQualitySetting {
  return value === 'auto' || isGraphicsQuality(value)
}

export function readGraphicsQualitySetting(): GraphicsQualitySetting {
  try {
    const raw = localStorage.getItem(KEY)
    return isGraphicsQualitySetting(raw) ? raw : 'auto'
  } catch {
    return 'auto'
  }
}

export function resolveGraphicsQuality(setting: GraphicsQualitySetting): GraphicsQuality {
  return setting === 'auto' ? detectWebGraphicsQuality() : setting
}

export function readGraphicsQuality(): GraphicsQuality {
  return resolveGraphicsQuality(readGraphicsQualitySetting())
}

export function saveGraphicsQuality(quality: GraphicsQualitySetting): void {
  try { localStorage.setItem(KEY, quality) } catch { /* Preference storage may be unavailable. */ }
}
