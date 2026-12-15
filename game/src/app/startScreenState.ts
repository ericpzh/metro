import type { ExampleStationId } from '../data/exampleStationIds.ts'
import type { Language, MessageKey } from '../sim/i18n.ts'
import type { UiTheme } from './uiTheme.ts'
import type { AudioVolumes } from './audioSettings.ts'
import type { GraphicsQuality } from '../render/detailPolicy.ts'
import type { UpscalingMode } from '../render/upscaling.ts'
import type { AntiAliasingMode, ModelDetailProfile } from './windows/StationHost.tsx'
import { LANGUAGE_STORAGE_KEY } from './languageRoute.ts'

export type StartScreenShotId =
  | 'tanwei-day'
  | 'tanwei-night'
  | 'tianhe-platform'
  | 'tianhe-concourse'

export interface StartScreenShot {
  readonly id: StartScreenShotId
  readonly demoId: ExampleStationId
  readonly simTimeSeconds: number
  readonly durationMs: number
  readonly labelKey: MessageKey
}

/** Morning rush clock target (Monday 08:00 AM) so trains and crowds animate immediately in the background. */
export const START_SCREEN_SIM_TIME_SECONDS = 4 * 86_400 + 28_800

/** Night clock target (Monday 21:00 PM, lit skyline, street lamps, and evening service). */
export const START_SCREEN_NIGHT_TIME_SECONDS = 4 * 86_400 + 75_600

/** Ordered live 3D start-screen showcase shots: Tanwei south (day) & north (night) + Tianhe Park demo-video flythroughs, all under hide UI. */
export const START_SCREEN_SHOTS: readonly StartScreenShot[] = [
  { id: 'tanwei-day', demoId: 'tanwei', simTimeSeconds: START_SCREEN_SIM_TIME_SECONDS, durationMs: 20_000, labelKey: 'start_shot_tanwei_day' },
  { id: 'tanwei-night', demoId: 'tanwei', simTimeSeconds: START_SCREEN_NIGHT_TIME_SECONDS, durationMs: 20_000, labelKey: 'start_shot_tanwei_night' },
  { id: 'tianhe-platform', demoId: 'tianhe', simTimeSeconds: START_SCREEN_SIM_TIME_SECONDS, durationMs: 16_000, labelKey: 'start_shot_tianhe_platform' },
  { id: 'tianhe-concourse', demoId: 'tianhe', simTimeSeconds: START_SCREEN_SIM_TIME_SECONDS, durationMs: 16_000, labelKey: 'start_shot_tianhe_concourse' },
]

/** Unique demo station(s) played by the live Unity Start Screen background flythrough. */
export const START_SCREEN_DEMOS: readonly ExampleStationId[] = ['tanwei', 'tianhe']

/** Fallback duration each showcase shot plays before smoothly cycling to the next. */
export const START_SCREEN_DEMO_CYCLE_MS = 20_000

/** Simulation speed used during the live background showcase (restored to 1x upon entering the editor). */
export const START_SCREEN_SIM_SPEED = 4

/** Dedicated browser localStorage key recording an explicit user language selection on the start screen. */
export const START_SCREEN_LANGUAGE_KEY = 'metro-game.unity.language'

/** Web autosave key mirrored from `autosave.ts` without importing `build/` or `persistence/`. */
export const WEB_AUTOSAVE_KEY = 'metro-game.autosave.v1'

export interface StartScreenEligibilityInput {
  isBenchmark: boolean
  isLab?: boolean
  demoId: string | null
  selfTest?: boolean
  search?: string
}

/**
 * Show the start screen on plain game roots (`/game/`, `/game/en/`, `/game/unity/`, `/game/unity/en/`),
 * while bypassing it on demo deep links (`/zoo`, `/tanwei`, `/tianhe`), lab/benchmark routes,
 * WebView2 `--self-test`, and `?skipStartScreen=1`.
 */
export function shouldShowStartScreen(input: StartScreenEligibilityInput): boolean {
  if (input.isBenchmark) return false
  if (input.isLab) return false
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
 * Read an explicit user-saved language from browser storage (used on Web and Unity WebGL;
 * desktop Unity builds treat C#'s `preferences.json` cache file as authoritative).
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

export interface WebAutosaveSummary {
  name: string
  nameEn: string
}

/**
 * Lightweight check for an existing Web autosave (`metro-game.autosave.v1`) so the
 * Start Screen can show the Continue button and station name without importing
 * `persistence/save.ts` or `build/model.ts`.
 */
export function readWebAutosaveSummary(storage: Pick<Storage, 'getItem'> | null | undefined): WebAutosaveSummary | null {
  if (!storage) return null
  try {
    const raw = storage.getItem(WEB_AUTOSAVE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Record<string, unknown> | null
    if (!parsed || typeof parsed !== 'object') return null
    if (parsed.format !== 'metro-save') return null
    const formatVersion = typeof parsed.formatVersion === 'number' ? parsed.formatVersion : 0
    if (formatVersion > 1) return null
    const staticData = parsed.static as Record<string, unknown> | null | undefined
    if (!staticData || typeof staticData !== 'object' || !Array.isArray(staticData.cells)) return null
    return {
      name: typeof parsed.name === 'string' ? parsed.name : '',
      nameEn: typeof parsed.nameEn === 'string' ? parsed.nameEn : '',
    }
  } catch {
    return null
  }
}

export function nextShowcaseDemo(current: ExampleStationId): ExampleStationId {
  const index = START_SCREEN_DEMOS.indexOf(current)
  if (index < 0) return START_SCREEN_DEMOS[0]!
  return START_SCREEN_DEMOS[(index + 1) % START_SCREEN_DEMOS.length]!
}

export function nextShowcaseShot(current: StartScreenShotId): StartScreenShot {
  const index = START_SCREEN_SHOTS.findIndex(shot => shot.id === current)
  if (index < 0) return START_SCREEN_SHOTS[0]!
  return START_SCREEN_SHOTS[(index + 1) % START_SCREEN_SHOTS.length]!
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
  graphicsQuality?: GraphicsQuality | null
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
    base.graphicsQuality !== draft.graphicsQuality ||
    base.modelDetail !== draft.modelDetail ||
    base.upscaling !== draft.upscaling ||
    base.antialiasing !== draft.antialiasing
  )
}

export type EditorEscapeAction =
  | 'noop'
  | 'cancel-pick'
  | 'select-tool'
  | 'clear-selection'
  | 'return-to-start'

export type UnityEscapeAction = EditorEscapeAction

export interface EditorEscapeStateInput {
  hostCancelled: boolean
  hasPickDraft: boolean
  tool: string
  hasSelection: boolean
  canReturnToStart: boolean
}

export type UnityEscapeStateInput = EditorEscapeStateInput

/**
 * Resolves the fallback action for `Escape` inside the station editor after all
 * modal/popover/input/eye-view handlers and active drag/carry cancellations have run:
 *   1. If an active drag/carry gesture was just cancelled -> stop (`noop`).
 *   2. If an eyedropper pick draft is armed -> cancel pick (`cancel-pick`).
 *   3. If any tool other than `select` is active -> switch to `select` (`select-tool`).
 *   4. If `select` is active and something is selected -> clear selection (`clear-selection`).
 *   5. If `select` is active with nothing selected -> prompt return to Main Menu (`return-to-start`).
 */
export function resolveEditorEscapeAction(input: EditorEscapeStateInput): EditorEscapeAction {
  if (input.hostCancelled) return 'noop'
  if (input.hasPickDraft) return 'cancel-pick'
  if (input.tool !== 'select') return 'select-tool'
  if (input.hasSelection) return 'clear-selection'
  return input.canReturnToStart ? 'return-to-start' : 'noop'
}

export const resolveUnityEscapeAction = resolveEditorEscapeAction
