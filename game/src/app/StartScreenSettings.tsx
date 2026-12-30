import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { FaGear, FaPalette } from 'react-icons/fa6'
import { FaBug, FaPause, FaPlay } from 'react-icons/fa'
import { IoLanguageSharp } from 'react-icons/io5'
import { PiGraphicsCard, PiHighDefinition, PiSparkle, PiSpeedometerBold } from 'react-icons/pi'
import { CgScrollV } from 'react-icons/cg'
import { TbWorldUpload } from 'react-icons/tb'
import { Slider } from './Slider.tsx'
import { getAudioVolumes, setAudioVolume, type AudioVolumes } from './audioSettings.ts'
import { gameMusic } from './gameMusic.ts'
import { MUSIC_TRACKS } from './musicTracks.ts'
import {
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  UI_SCALE_STEP,
  beginUiScaleDrag,
  endUiScaleDrag,
  getUiScaleState,
  resetUiScale,
  setUiScale,
  subscribeUiScale,
} from './uiScale.ts'
import { getUiTheme, setUiTheme, uiThemes, type UiTheme } from './uiTheme.ts'
import { getLanguage, setLanguage, useLanguage } from './i18n.ts'
import { benchmarkHrefFor } from './languageRoute.ts'
import { reportIssueHrefFor } from './reportIssueRoute.ts'
import { readEdgeScrolling, saveEdgeScrolling } from './edgeScrolling.ts'
import { readShareStats, saveShareStats } from './statsSettings.ts'
import { readGraphicsQualitySetting, saveGraphicsQuality, type GraphicsQualitySetting } from './graphicsQuality.ts'
import { readUpscalingMode, saveUpscalingMode } from './upscaling.ts'
import { t, type Language } from '../sim/i18n.ts'
import type { UpscalingMode } from '../render/upscaling.ts'
import {
  ANTI_ALIASING_SETTINGS,
  type AntiAliasingMode,
  type AntiAliasingSetting,
  type ModelDetailProfile,
  type ModelDetailSetting,
  type StationHost,
} from './windows/StationHost.tsx'
import { detectWebGraphicsQuality } from './hardwareProfile.ts'
import type { StartSettingsSnapshot } from './startScreenState.ts'

const MODEL_DETAIL_PROFILES: readonly ModelDetailSetting[] = ['auto', 'ultra', 'high', 'balanced', 'low']
const GRAPHICS_QUALITIES: readonly GraphicsQualitySetting[] = ['auto', 'high', 'balanced', 'low']
const UPSCALING_MODES: readonly UpscalingMode[] = ['native', 'ultra', 'quality', 'balanced', 'performance']
const MIN_SCALE_PCT = Math.round(UI_SCALE_MIN * 100)
const MAX_SCALE_PCT = Math.round(UI_SCALE_MAX * 100)
const STEP_SCALE_PCT = Math.round(UI_SCALE_STEP * 100)

export interface StartSettingsPreferencesPatch {
  edgeScrolling: boolean
  shareStats: boolean
  graphicsQuality?: GraphicsQualitySetting
  upscalingMode?: UpscalingMode
}

function captureInitialSnapshot(hasHost: boolean): StartSettingsSnapshot {
  const scaleState = getUiScaleState()
  const music = gameMusic.getSnapshot()
  return {
    language: getLanguage(),
    theme: getUiTheme(),
    uiScale: scaleState.scale,
    uiScaleCustom: scaleState.custom,
    volumes: { ...getAudioVolumes() },
    musicPaused: music.paused,
    edgeScrolling: readEdgeScrolling(),
    shareStats: readShareStats(),
    graphicsQuality: hasHost ? null : readGraphicsQualitySetting(),
    modelDetail: null,
    upscaling: hasHost ? null : readUpscalingMode(),
    antialiasing: null,
  }
}

export interface StartScreenSettingsProps {
  host?: StationHost | null
  onBack: () => void
  onConfirm: () => void
  onCommitLanguage: (language: Language) => Promise<void> | void
  onOpenBenchmark?: () => void
  /** Optional hook to mirror committed localStorage settings into an already-loaded Zustand store. */
  onSyncPreferences?: (prefs: StartSettingsPreferencesPatch) => void
}

/**
 * Expanded Settings list shared by the Web and Unity start screens.
 * Mirrors every setting in `SettingsMenu.tsx` as a structured vertical list with
 * live visual/audio preview and transactional Confirm & Back buttons (Back reverts
 * every unsaved edit back to the entry snapshot). Keeps zero dependency on Three.js
 * or the Zustand store so the Web start menu boots without loading models.
 */
export function StartScreenSettings({
  host,
  onBack,
  onConfirm,
  onCommitLanguage,
  onOpenBenchmark,
  onSyncPreferences,
}: StartScreenSettingsProps): React.ReactElement {
  useLanguage()
  const hasHost = Boolean(host)
  const music = useSyncExternalStore(gameMusic.subscribe, gameMusic.getSnapshot)
  const liveScaleState = useSyncExternalStore(subscribeUiScale, getUiScaleState)
  const snapshotRef = useRef<StartSettingsSnapshot>(captureInitialSnapshot(hasHost))
  const committedRef = useRef(false)
  const scaleDraggingRef = useRef(false)
  const onSyncPreferencesRef = useRef(onSyncPreferences)
  onSyncPreferencesRef.current = onSyncPreferences
  const hasHostRef = useRef(hasHost)
  hasHostRef.current = hasHost

  const [draftLanguage, setDraftLanguage] = useState<Language>(() => snapshotRef.current.language)
  const [draftTheme, setDraftTheme] = useState<UiTheme>(() => snapshotRef.current.theme)
  const [draftScale, setDraftScale] = useState<number>(() => snapshotRef.current.uiScale)
  const [draftScaleCustom, setDraftScaleCustom] = useState<boolean>(() => snapshotRef.current.uiScaleCustom)
  const defaultScalePct = Math.round(liveScaleState.defaultScale * 100)
  const [draftVolumes, setDraftVolumes] = useState<AudioVolumes>(() => ({ ...snapshotRef.current.volumes }))
  const [draftEdgeScrolling, setDraftEdgeScrolling] = useState<boolean>(() => snapshotRef.current.edgeScrolling)
  const [draftShareStats, setDraftShareStats] = useState<boolean>(() => snapshotRef.current.shareStats)
  const [draftGraphicsQuality, setDraftGraphicsQuality] = useState<GraphicsQualitySetting>(
    () => snapshotRef.current.graphicsQuality ?? 'auto',
  )
  const [draftModelDetail, setDraftModelDetail] = useState<ModelDetailSetting | null>(null)
  const [autoModelDetail, setAutoModelDetail] = useState<ModelDetailProfile | null>(null)
  const [draftUpscaling, setDraftUpscaling] = useState<UpscalingMode | null>(() => snapshotRef.current.upscaling)
  const [draftAntiAliasing, setDraftAntiAliasing] = useState<AntiAliasingSetting | null>(null)
  const [autoAntiAliasing, setAutoAntiAliasing] = useState<AntiAliasingMode | null>(null)
  const [graphicsLoading, setGraphicsLoading] = useState<boolean>(() => Boolean(host?.modelDetail || host?.upscaling || host?.antialiasing))
  const [graphicsFailed, setGraphicsFailed] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    const loadGraphics = async (): Promise<void> => {
      try {
        const [detailState, upscaling, aaState] = await Promise.all([
          host?.modelDetail ? host.modelDetail() : Promise.resolve(null),
          host?.upscaling ? host.upscaling() : Promise.resolve(null),
          host?.antialiasing ? host.antialiasing() : Promise.resolve(null),
        ])
        if (!active) return
        snapshotRef.current.modelDetail = detailState?.setting ?? null
        snapshotRef.current.upscaling = upscaling
        snapshotRef.current.antialiasing = aaState?.setting ?? null
        setDraftModelDetail(detailState?.setting ?? null)
        setAutoModelDetail(detailState?.autoResolved ?? (detailState?.setting === 'auto' ? detailState.resolved : null))
        setDraftUpscaling(upscaling)
        setDraftAntiAliasing(aaState?.setting ?? null)
        setAutoAntiAliasing(aaState?.autoResolved ?? (aaState?.setting === 'auto' ? aaState.resolved : null))
        setGraphicsFailed(false)
      } catch {
        if (active) setGraphicsFailed(true)
      } finally {
        if (active) setGraphicsLoading(false)
      }
    }
    if (host?.modelDetail || host?.upscaling || host?.antialiasing) {
      void loadGraphics()
    }
    return () => { active = false }
  }, [host])

  const revertToSnapshot = useCallback((): void => {
    if (scaleDraggingRef.current) {
      scaleDraggingRef.current = false
      endUiScaleDrag()
    }
    const base = snapshotRef.current
    if (getLanguage() !== base.language) setLanguage(base.language)
    if (getUiTheme() !== base.theme) setUiTheme(base.theme)
    if (base.uiScaleCustom) setUiScale(base.uiScale, { persist: true })
    else resetUiScale()
    setAudioVolume('master', base.volumes.master)
    setAudioVolume('effects', base.volumes.effects)
    setAudioVolume('ambient', base.volumes.ambient)
    setAudioVolume('music', base.volumes.music)
    const liveMusic = gameMusic.getSnapshot()
    if (liveMusic.paused !== base.musicPaused || liveMusic.unavailable) {
      gameMusic.setPaused(base.musicPaused)
    }
    saveEdgeScrolling(base.edgeScrolling)
    saveShareStats(base.shareStats)
    if (!hasHostRef.current) {
      if (base.graphicsQuality) saveGraphicsQuality(base.graphicsQuality)
      if (base.upscaling) saveUpscalingMode(base.upscaling)
    }
    onSyncPreferencesRef.current?.({
      edgeScrolling: base.edgeScrolling,
      shareStats: base.shareStats,
      graphicsQuality: base.graphicsQuality ?? undefined,
      upscalingMode: !hasHostRef.current ? (base.upscaling ?? undefined) : undefined,
    })
  }, [])

  // Only revert uncommitted preview edits when the Settings panel actually unmounts,
  // never when a parent re-renders (e.g. after a live language or theme preview).
  useEffect(() => () => {
    if (!committedRef.current) {
      revertToSnapshot()
    }
  }, [revertToSnapshot])

  const handleBack = useCallback((): void => {
    if (saving) return
    committedRef.current = true
    revertToSnapshot()
    onBack()
  }, [saving, revertToSnapshot, onBack])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        handleBack()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [handleBack])

  const updateLanguagePreview = (next: Language): void => {
    setDraftLanguage(next)
    setLanguage(next)
  }

  const updateThemePreview = (next: UiTheme): void => {
    setDraftTheme(next)
    setUiTheme(next)
  }

  const updateVolumePreview = (key: keyof AudioVolumes, pct: number): void => {
    const val = Math.max(0, Math.min(1, pct / 100))
    setDraftVolumes(prev => ({ ...prev, [key]: val }))
    setAudioVolume(key, val)
  }

  const handleConfirm = async (): Promise<void> => {
    if (saving) return
    setSaving(true)
    try {
      if (scaleDraggingRef.current) {
        scaleDraggingRef.current = false
        endUiScaleDrag()
      }
      if (draftScaleCustom) setUiScale(draftScale, { persist: true })
      else resetUiScale()
      setUiTheme(draftTheme)
      setAudioVolume('master', draftVolumes.master)
      setAudioVolume('effects', draftVolumes.effects)
      setAudioVolume('ambient', draftVolumes.ambient)
      setAudioVolume('music', draftVolumes.music)
      saveEdgeScrolling(draftEdgeScrolling)
      saveShareStats(draftShareStats)
      if (!hasHost) {
        saveGraphicsQuality(draftGraphicsQuality)
        if (draftUpscaling) saveUpscalingMode(draftUpscaling)
      }
      onSyncPreferences?.({
        edgeScrolling: draftEdgeScrolling,
        shareStats: draftShareStats,
        graphicsQuality: hasHost ? undefined : draftGraphicsQuality,
        upscalingMode: !hasHost ? (draftUpscaling ?? undefined) : undefined,
      })

      const fastTasks: Array<Promise<unknown>> = [Promise.resolve(onCommitLanguage(draftLanguage))]
      if (host?.upscaling && draftUpscaling && draftUpscaling !== snapshotRef.current.upscaling) {
        fastTasks.push(host.upscaling(draftUpscaling).catch(() => null))
      }
      if (host?.antialiasing && draftAntiAliasing && draftAntiAliasing !== snapshotRef.current.antialiasing) {
        fastTasks.push(host.antialiasing(draftAntiAliasing).catch(() => null))
      }
      await Promise.all(fastTasks)
      if (host?.modelDetail && draftModelDetail && draftModelDetail !== snapshotRef.current.modelDetail) {
        await host.modelDetail(draftModelDetail).catch(() => null)
      }

      committedRef.current = true
      onConfirm()
    } finally {
      setSaving(false)
    }
  }

  const track = MUSIC_TRACKS[music.track]!
  const scalePct = Math.round((draftScaleCustom ? draftScale : liveScaleState.defaultScale) * 100)
  const modelDetailLabel = (profile: ModelDetailSetting): string =>
    profile === 'auto' ? t('model_detail_auto')
      : profile === 'ultra' ? t('model_detail_ultra')
      : profile === 'high' ? t('model_detail_high')
      : profile === 'balanced' ? t('model_detail_balanced')
      : t('model_detail_low')
  const graphicsQualityLabel = (quality: GraphicsQualitySetting): string =>
    quality === 'auto' ? t('model_detail_auto')
      : quality === 'high' ? t('model_detail_high')
      : quality === 'balanced' ? t('model_detail_balanced')
      : t('model_detail_low')
  const upscalingLabel = (mode: UpscalingMode): string =>
    mode === 'native' ? t('share_stats_off') : t(`upscaling_${mode}`)
  const antialiasingLabel = (mode: AntiAliasingSetting): string =>
    t(`antialiasing_${mode}`)
  const webAutoQuality = !hasHost && draftGraphicsQuality === 'auto' ? detectWebGraphicsQuality() : null

  return (
    <section
      className="startPanel startSettingsPanel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="start-settings-heading"
      data-start-view="settings"
    >
      <header className="startPanelHeader">
        <div className="startPanelTitle">
          <FaGear aria-hidden="true" />
          <h2 id="start-settings-heading">{t('settings')}</h2>
        </div>
      </header>

      <div className="startSettingsBody">
        {/* Display & Interface */}
        <div className="startSettingsSection">
          <h3 className="startSettingsSectionTitle">{t('start_settings_display')}</h3>
          <div className="startSettingsList">
            <div className="startSettingsRow">
              <div className="startSettingsRowLabel">
                <IoLanguageSharp aria-hidden="true" />
                <span>{t('start_language_label')}</span>
              </div>
              <div className="startSettingsChoices" role="group" aria-label={t('start_language_label')}>
                <button
                  type="button"
                  className={`startChoiceBtn${draftLanguage === 'zh-CN' ? ' on' : ''}`}
                  aria-pressed={draftLanguage === 'zh-CN'}
                  data-setting="language"
                  data-value="zh-CN"
                  onClick={() => updateLanguagePreview('zh-CN')}
                >
                  {t('language_native_chinese')}
                </button>
                <button
                  type="button"
                  className={`startChoiceBtn${draftLanguage === 'en' ? ' on' : ''}`}
                  aria-pressed={draftLanguage === 'en'}
                  data-setting="language"
                  data-value="en"
                  onClick={() => updateLanguagePreview('en')}
                >
                  {t('language_native_english')}
                </button>
              </div>
            </div>

            <div className="startSettingsRow">
              <div className="startSettingsRowLabel">
                <FaPalette aria-hidden="true" />
                <span>{t('ui_theme')}</span>
              </div>
              <div className="startSettingsChoices" role="group" aria-label={t('ui_theme')}>
                {uiThemes.map(themeId => (
                  <button
                    key={themeId}
                    type="button"
                    className={`startChoiceBtn${draftTheme === themeId ? ' on' : ''}`}
                    aria-pressed={draftTheme === themeId}
                    data-setting="ui-theme"
                    data-value={themeId}
                    onClick={() => updateThemePreview(themeId)}
                  >
                    {t(`theme_${themeId}`)}
                  </button>
                ))}
              </div>
            </div>

            <div className="startSettingsRow startSettingsRowSlider">
              <div className="startSettingsRowLabel">
                <span>{t('ui_scale')}</span>
                <span className="startSettingsReadout">
                  {!draftScaleCustom && <span className="settingsScaleBadge">{t('ui_scale_auto')}</span>}
                  <output>{scalePct}%</output>
                </span>
              </div>
              <div className="startSettingsSliderWrap">
                <span className="settingsScaleBound" aria-hidden="true">{MIN_SCALE_PCT}%</span>
                <Slider
                  min={MIN_SCALE_PCT}
                  max={MAX_SCALE_PCT}
                  step={STEP_SCALE_PCT}
                  value={scalePct}
                  aria-label={t('ui_scale')}
                  data-setting="ui-scale"
                  onDragStart={() => {
                    scaleDraggingRef.current = true
                    beginUiScaleDrag()
                  }}
                  onChange={event => {
                    const next = Number(event.target.value) / 100
                    setDraftScale(next)
                    setDraftScaleCustom(true)
                    setUiScale(next, { persist: false })
                  }}
                  onDragEnd={() => {
                    scaleDraggingRef.current = false
                    endUiScaleDrag()
                  }}
                />
                <span className="settingsScaleBound" aria-hidden="true">{MAX_SCALE_PCT}%</span>
                <button
                  type="button"
                  className="ghost iconBtn"
                  disabled={!draftScaleCustom}
                  data-setting="ui-scale-reset"
                  aria-label={t('ui_scale_reset', defaultScalePct)}
                  title={t('ui_scale_reset', defaultScalePct)}
                  onClick={() => {
                    resetUiScale({ persist: false })
                    const current = getUiScaleState()
                    setDraftScale(current.scale)
                    setDraftScaleCustom(false)
                  }}
                >
                  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" />
                    <path d="M13.5 1.8v3h-3" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Graphics */}
        <div className="startSettingsSection">
          <h3 className="startSettingsSectionTitle">{t('start_settings_graphics')}</h3>
          <div className="startSettingsList">
            {hasHost ? (
              <div className="startSettingsRow">
                <div className="startSettingsRowLabel">
                  <PiHighDefinition aria-hidden="true" />
                  <span>{t('model_detail')}</span>
                </div>
                <div className="startSettingsChoices" role="group" aria-label={t('model_detail')}>
                  {graphicsFailed && !draftModelDetail ? (
                    <span className="startSettingsStatus">{t('setting_unavailable')}</span>
                  ) : (
                    MODEL_DETAIL_PROFILES.map(profile => {
                      const active = draftModelDetail === profile
                        || (draftModelDetail === 'auto' && autoModelDetail === profile)
                      return (
                        <button
                          key={profile}
                          type="button"
                          className={`startChoiceBtn${active ? ' on' : ''}`}
                          aria-pressed={active}
                          disabled={graphicsLoading && draftModelDetail === null}
                          data-setting="model-detail"
                          data-value={profile}
                          onClick={() => {
                            if (profile === 'auto' && draftModelDetail === 'auto' && autoModelDetail) {
                              setDraftModelDetail(autoModelDetail)
                            } else {
                              setDraftModelDetail(profile)
                            }
                          }}
                        >
                          {modelDetailLabel(profile)}
                        </button>
                      )
                    })
                  )}
                </div>
              </div>
            ) : (
              <div className="startSettingsRow">
                <div className="startSettingsRowLabel">
                  <PiHighDefinition aria-hidden="true" />
                  <span>{t('model_detail')}</span>
                </div>
                <div className="startSettingsChoices" role="group" aria-label={t('model_detail')}>
                  {GRAPHICS_QUALITIES.map(quality => {
                    const active = draftGraphicsQuality === quality
                      || (draftGraphicsQuality === 'auto' && webAutoQuality === quality)
                    return (
                      <button
                        key={quality}
                        type="button"
                        className={`startChoiceBtn${active ? ' on' : ''}`}
                        aria-pressed={active}
                        data-setting="graphics-quality"
                        data-value={quality}
                        onClick={() => {
                          if (quality === 'auto' && draftGraphicsQuality === 'auto' && webAutoQuality) {
                            setDraftGraphicsQuality(webAutoQuality)
                          } else {
                            setDraftGraphicsQuality(quality)
                          }
                        }}
                      >
                        {graphicsQualityLabel(quality)}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="startSettingsRow">
              <div className="startSettingsRowLabel">
                <PiGraphicsCard aria-hidden="true" />
                <span>{t('upscaling')}</span>
              </div>
              <div className="startSettingsChoices startSettingsChoicesWrap" role="group" aria-label={t('upscaling')}>
                {hasHost && graphicsFailed && !draftUpscaling ? (
                  <span className="startSettingsStatus">{t('setting_unavailable')}</span>
                ) : (
                  UPSCALING_MODES.map(mode => (
                    <button
                      key={mode}
                      type="button"
                      className={`startChoiceBtn${draftUpscaling === mode ? ' on' : ''}`}
                      aria-pressed={draftUpscaling === mode}
                      disabled={hasHost && graphicsLoading && draftUpscaling === null}
                      data-setting="upscaling"
                      data-value={mode}
                      onClick={() => setDraftUpscaling(mode)}
                    >
                      {upscalingLabel(mode)}
                    </button>
                  ))
                )}
              </div>
            </div>

            {hasHost && (
              <div className="startSettingsRow">
                <div className="startSettingsRowLabel">
                  <PiSparkle aria-hidden="true" />
                  <span>{t('antialiasing')}</span>
                </div>
                <div className="startSettingsChoices startSettingsChoicesWrap" role="group" aria-label={t('antialiasing')}>
                  {graphicsFailed && !draftAntiAliasing ? (
                    <span className="startSettingsStatus">{t('setting_unavailable')}</span>
                  ) : (
                    ANTI_ALIASING_SETTINGS.map(mode => {
                      const active = draftAntiAliasing === mode
                        || (draftAntiAliasing === 'auto' && autoAntiAliasing === mode)
                      return (
                        <button
                          key={mode}
                          type="button"
                          className={`startChoiceBtn${active ? ' on' : ''}`}
                          aria-pressed={active}
                          disabled={graphicsLoading && draftAntiAliasing === null}
                          data-setting="antialiasing"
                          data-value={mode}
                          onClick={() => {
                            if (mode === 'auto' && draftAntiAliasing === 'auto' && autoAntiAliasing) {
                              setDraftAntiAliasing(autoAntiAliasing)
                            } else {
                              setDraftAntiAliasing(mode)
                            }
                          }}
                        >
                          {antialiasingLabel(mode)}
                        </button>
                      )
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Audio */}
        <div className="startSettingsSection">
          <h3 className="startSettingsSectionTitle">{t('start_settings_audio')}</h3>
          <div className="startSettingsList">
            <label className="startSettingsRow startSettingsRowSlider">
              <div className="startSettingsRowLabel">
                <span>{t('master_volume')}</span>
                <output className="startSettingsReadout">{Math.round(draftVolumes.master * 100)}%</output>
              </div>
              <div className="startSettingsSliderWrap">
                <Slider
                  min={0}
                  max={100}
                  step="1"
                  value={Math.round(draftVolumes.master * 100)}
                  aria-label={t('master_volume')}
                  data-setting="audio-master"
                  onChange={event => updateVolumePreview('master', Number(event.target.value))}
                />
              </div>
            </label>

            <label className="startSettingsRow startSettingsRowSlider">
              <div className="startSettingsRowLabel">
                <span>{t('sound_effects')}</span>
                <output className="startSettingsReadout">{Math.round(draftVolumes.effects * 100)}%</output>
              </div>
              <div className="startSettingsSliderWrap">
                <Slider
                  min={0}
                  max={100}
                  step="1"
                  value={Math.round(draftVolumes.effects * 100)}
                  aria-label={t('sound_effects')}
                  data-setting="audio-effects"
                  onChange={event => updateVolumePreview('effects', Number(event.target.value))}
                />
              </div>
            </label>

            <label className="startSettingsRow startSettingsRowSlider">
              <div className="startSettingsRowLabel">
                <span>{t('ambient_sound')}</span>
                <output className="startSettingsReadout">{Math.round(draftVolumes.ambient * 100)}%</output>
              </div>
              <div className="startSettingsSliderWrap">
                <Slider
                  min={0}
                  max={100}
                  step="1"
                  value={Math.round(draftVolumes.ambient * 100)}
                  aria-label={t('ambient_sound')}
                  data-setting="audio-ambient"
                  onChange={event => updateVolumePreview('ambient', Number(event.target.value))}
                />
              </div>
            </label>

            <div className="startSettingsRow startSettingsRowSlider">
              <div className="startSettingsRowLabel">
                <span>{t('music')}</span>
                <output className="startSettingsReadout">{Math.round(draftVolumes.music * 100)}%</output>
              </div>
              <div className="startSettingsSliderWrap">
                <Slider
                  min={0}
                  max={100}
                  step="1"
                  value={Math.round(draftVolumes.music * 100)}
                  aria-label={t('music_volume')}
                  data-setting="audio-music"
                  onChange={event => updateVolumePreview('music', Number(event.target.value))}
                />
                <button
                  type="button"
                  className="ghost iconBtn"
                  data-setting="music-toggle"
                  onClick={() => gameMusic.toggle()}
                  aria-label={t(music.paused || music.unavailable ? 'music_play' : 'music_pause')}
                  title={t(music.paused || music.unavailable ? 'music_play' : 'music_pause')}
                >
                  {music.paused || music.unavailable ? <FaPlay aria-hidden="true" /> : <FaPause aria-hidden="true" />}
                </button>
              </div>
              <div className="startSettingsSubnote">
                {music.unavailable ? t('music_unavailable') : `${t('music_now')}: ${track.title} — ${track.author}`}
              </div>
            </div>
          </div>
        </div>

        {/* Controls & Privacy */}
        <div className="startSettingsSection">
          <h3 className="startSettingsSectionTitle">{t('start_settings_controls')}</h3>
          <div className="startSettingsList">
            <div className="startSettingsRow">
              <div className="startSettingsRowLabel">
                <CgScrollV aria-hidden="true" />
                <span>{t('edge_scrolling')}</span>
              </div>
              <div className="startSettingsChoices" role="group" aria-label={t('edge_scrolling')}>
                <button
                  type="button"
                  className={`startChoiceBtn${draftEdgeScrolling ? ' on' : ''}`}
                  aria-pressed={draftEdgeScrolling}
                  data-setting="edge-scrolling"
                  data-value="on"
                  onClick={() => setDraftEdgeScrolling(true)}
                >
                  {t('share_stats_on')}
                </button>
                <button
                  type="button"
                  className={`startChoiceBtn${!draftEdgeScrolling ? ' on' : ''}`}
                  aria-pressed={!draftEdgeScrolling}
                  data-setting="edge-scrolling"
                  data-value="off"
                  onClick={() => setDraftEdgeScrolling(false)}
                >
                  {t('share_stats_off')}
                </button>
              </div>
            </div>

            <div className="startSettingsRow startSettingsRowWithNote">
              <div className="startSettingsRowMain">
                <div className="startSettingsRowLabel">
                  <TbWorldUpload aria-hidden="true" />
                  <span>{t('share_stats')}</span>
                </div>
                <div className="startSettingsChoices" role="group" aria-label={t('share_stats')}>
                  <button
                    type="button"
                    className={`startChoiceBtn${draftShareStats ? ' on' : ''}`}
                    aria-pressed={draftShareStats}
                    data-setting="share-stats"
                    data-value="on"
                    onClick={() => setDraftShareStats(true)}
                  >
                    {t('share_stats_on')}
                  </button>
                  <button
                    type="button"
                    className={`startChoiceBtn${!draftShareStats ? ' on' : ''}`}
                    aria-pressed={!draftShareStats}
                    data-setting="share-stats"
                    data-value="off"
                    onClick={() => setDraftShareStats(false)}
                  >
                    {t('share_stats_off')}
                  </button>
                </div>
              </div>
              <p className="startSettingsSubnote">{t('share_stats_note')}</p>
            </div>
          </div>
        </div>

        {/* Tools & Support */}
        <div className="startSettingsSection">
          <h3 className="startSettingsSectionTitle">{t('start_settings_tools')}</h3>
          <div className="startSettingsList">
            <div className="startSettingsRow">
              <div className="startSettingsRowLabel">
                <PiSpeedometerBold aria-hidden="true" />
                <span>{t('benchmark')}</span>
              </div>
              {onOpenBenchmark ? (
                <button
                  type="button"
                  className="startChoiceBtn"
                  data-setting="benchmark"
                  onClick={() => {
                    committedRef.current = true
                    revertToSnapshot()
                    onOpenBenchmark()
                  }}
                >
                  {t('benchmark')}
                </button>
              ) : (
                <a
                  className="ghost startChoiceLink"
                  data-setting="benchmark"
                  href={benchmarkHrefFor(typeof location !== 'undefined' ? location.pathname : '/game/', draftLanguage)}
                >
                  {t('benchmark')}
                </a>
              )}
            </div>

            <div className="startSettingsRow">
              <div className="startSettingsRowLabel">
                <FaBug aria-hidden="true" />
                <span>{t('report_issue')}</span>
              </div>
              <a
                className="ghost startChoiceLink"
                data-setting="report-issue"
                href={reportIssueHrefFor(draftLanguage, Boolean(import.meta.env?.DEV))}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('report_issue')}
              </a>
            </div>
          </div>
        </div>
      </div>

      <footer className="startPanelFooter">
        <button
          type="button"
          className="ghost startFooterBtn"
          data-start-action="settings-back"
          disabled={saving}
          onClick={handleBack}
        >
          {t('start_settings_back')}
        </button>
        <button
          type="button"
          className="primary startFooterBtn"
          data-start-action="settings-confirm"
          disabled={saving}
          onClick={() => void handleConfirm()}
        >
          {t('start_settings_confirm')}
        </button>
      </footer>
    </section>
  )
}
