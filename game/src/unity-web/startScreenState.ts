import type { ExampleStationId } from '../data/reference-station.ts'
import type { Language } from '../sim/i18n.ts'
import type { UiTheme } from '../app/uiTheme.ts'
import type { AudioVolumes } from '../app/audioSettings.ts'
import type { UpscalingMode } from '../render/upscaling.ts'
import type { AntiAliasingMode, ModelDetailProfile } from '../app/windows/StationHost.tsx'
import { LANGUAGE_STORAGE_KEY } from '../app/languageRoute.ts'

/** Demo station(s) played by the live Start Screen background flythrough (Tanwei: fast-loading elevated/overground station). */
export const START_SCREEN_DEMOS: readonly ExampleStationId[] = ['tanwei']

/** Duration each demo station plays in the background before smoothly cycling to the next. */
export const START_SCREEN_DEMO_CYCLE_MS = 24_000

/** Morning rush clock target (Monday 08:00 AM) so trains and crowds animate immediately in the background. */
export const START_SCREEN_SIM_TIME_SECONDS = 4 * 86_400 + 28_800

/** Simulation speed used during the live background showcase (restored to 1x upon entering the editor). */
export const START_SCREEN_SIM_SPEED = 4

/** Dedicated WebGL localStorage key recording an explicit user language selection. */
export const START_SCREEN_LANGUAGE_KEY = 'metro-game.unity.language'

export interface StartScreenEligibilityInput {
  isBenchmark: boolean
  demoId: string | null
  selfTest?: boolean
  search?: string
}

/**
 * Show the Unity start screen on plain game roots (`/game/`, `/game/en/`, `/game/unity/`, `/game/unity/en/`),
 * while bypassing it on demo deep links, benchmark routes, WebView2 `--self-test`, and `?skipStartScreen=1`.
 */
export function shouldShowStartScreen(input: StartScreenEligibilityInput): boolean {
  if (input.isBenchmark) return false
  if (input.demoId !== null && input.demoId !== '') return false
  if (input.selfTest) return false
  if (typeof input.search === 'string' && /(?:^|[?&])skipStartScreen=1(?:&|$)/.test(input.search)) {
    return false
  }
  return true
}

export function normalizeCachedLanguage(raw: unknown): Language | null {
  if (typeof raw !== 'string') return null
  const clean = raw.trim().toLowerCase()
  if (clean === 'en' || clean.startsWith('en-')) return 'en'
  if (clean === 'zh' || clean === 'zh-cn' || clean.startsWith('zh-')) return 'zh-CN'
  return null
}

/**
 * Read an explicit user-saved language from browser storage (used on WebGL; desktop builds
 * treat Unity C#'s `preferences.json` cache file as authoritative).
 */
export function readWebGlSavedLanguage(storage: Pick<Storage, 'getItem'> | null | undefined): Language | null {
  if (!storage) return null
  try {
    return normalizeCachedLanguage(storage.getItem(START_SCREEN_LANGUAGE_KEY))
  } catch {
    return null
  }
}

export function writeWebGlSavedLanguage(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  language: Language,
): void {
  if (!storage) return
  try {
    storage.setItem(START_SCREEN_LANGUAGE_KEY, language)
    storage.setItem(`${LANGUAGE_STORAGE_KEY}.zh-CN`, language)
    storage.setItem(`${LANGUAGE_STORAGE_KEY}.en`, language)
  } catch {
    /* private browsing or quota */
  }
}

export function nextShowcaseDemo(current: ExampleStationId): ExampleStationId {
  const index = START_SCREEN_DEMOS.indexOf(current)
  if (index < 0) return START_SCREEN_DEMOS[0]!
  return START_SCREEN_DEMOS[(index + 1) % START_SCREEN_DEMOS.length]!
}

export interface HostPreferencesSnapshot {
  hasSavedLanguage: boolean
  language: Language | null
  steamLanguage: Language | null
  hasAutosave: boolean
  autosaveName: string
  autosaveNameEn: string
}

export function parseHostPreferencesPayload(payload: Record<string, unknown> | null | undefined): HostPreferencesSnapshot {
  const hasSavedLanguage = payload?.hasSavedLanguage === true
  const language = hasSavedLanguage ? normalizeCachedLanguage(payload?.language) : null
  const steamLanguage = normalizeCachedLanguage(payload?.steamLanguage)
  const hasAutosave = payload?.hasAutosave === true
  const autosaveName = typeof payload?.autosaveName === 'string' ? payload.autosaveName : ''
  const autosaveNameEn = typeof payload?.autosaveNameEn === 'string' ? payload.autosaveNameEn : ''
  return {
    hasSavedLanguage: hasSavedLanguage && language !== null,
    language,
    steamLanguage,
    hasAutosave,
    autosaveName,
    autosaveNameEn,
  }
}

export interface StartSettingsSnapshot {
  language: Language
  theme: UiTheme
  uiScale: number
  uiScaleCustom: boolean
  volumes: AudioVolumes
  musicPaused: boolean
  edgeScrolling: boolean
  shareStats: boolean
  modelDetail: ModelDetailProfile | null
  upscaling: UpscalingMode | null
  antialiasing: AntiAliasingMode | null
}

export function hasSettingsChanged(base: StartSettingsSnapshot, draft: StartSettingsSnapshot): boolean {
  return (
    base.language !== draft.language ||
    base.theme !== draft.theme ||
    base.uiScaleCustom !== draft.uiScaleCustom ||
    Math.abs(base.uiScale - draft.uiScale) > 1e-3 ||
    Math.abs(base.volumes.master - draft.volumes.master) > 1e-3 ||
    Math.abs(base.volumes.effects - draft.volumes.effects) > 1e-3 ||
    Math.abs(base.volumes.ambient - draft.volumes.ambient) > 1e-3 ||
    Math.abs(base.volumes.music - draft.volumes.music) > 1e-3 ||
    base.musicPaused !== draft.musicPaused ||
    base.edgeScrolling !== draft.edgeScrolling ||
    base.shareStats !== draft.shareStats ||
    base.modelDetail !== draft.modelDetail ||
    base.upscaling !== draft.upscaling ||
    base.antialiasing !== draft.antialiasing
  )
}

export type UnityEscapeAction =
  | 'noop'
  | 'cancel-pick'
  | 'select-tool'
  | 'clear-selection'
  | 'return-to-start'

export interface UnityEscapeStateInput {
  hostCancelled: boolean
  hasPickDraft: boolean
  tool: string
  hasSelection: boolean
  canReturnToStart: boolean
}

/**
 * Resolves the fallback action for `Escape` inside the Unity editor after all
 * modal/popover/input/eye-view handlers and C# `edit.cancel` have run:
 *   1. If C# cancelled an active drag/carry gesture -> stop (`noop`).
 *   2. If an eyedropper pick draft is armed -> cancel pick (`cancel-pick`).
 *   3. If any tool other than `select` is active -> switch to `select` (`select-tool`).
 *   4. If `select` is active and something is selected -> clear selection (`clear-selection`).
 *   5. If `select` is active with nothing selected -> prompt return to Main Menu (`return-to-start`).
 */
export function resolveUnityEscapeAction(input: UnityEscapeStateInput): UnityEscapeAction {
  if (input.hostCancelled) return 'noop'
  if (input.hasPickDraft) return 'cancel-pick'
  if (input.tool !== 'select') return 'select-tool'
  if (input.hasSelection) return 'clear-selection'
  return input.canReturnToStart ? 'return-to-start' : 'noop'
}
