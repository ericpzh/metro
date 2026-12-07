import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { FaGear, FaPalette } from 'react-icons/fa6'
import { FaBug, FaPause, FaPlay } from 'react-icons/fa'
import { IoLanguageSharp } from 'react-icons/io5'
import { PiGraphicsCard, PiHighDefinition, PiSparkle, PiSpeedometerBold } from 'react-icons/pi'
import { CgScrollV } from 'react-icons/cg'
import { TbWorldUpload } from 'react-icons/tb'
import { Slider } from '../app/Slider.tsx'
import { getAudioVolumes, setAudioVolume, type AudioVolumes } from '../app/audioSettings.ts'
import { gameMusic } from '../app/gameMusic.ts'
import { MUSIC_TRACKS } from '../app/musicTracks.ts'
import {
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  UI_SCALE_STEP,
  beginUiScaleDrag,
  endUiScaleDrag,
  getUiScaleState,
  resetUiScale,
  setUiScale,
} from '../app/uiScale.ts'
import { getUiTheme, setUiTheme, uiThemes, type UiTheme } from '../app/uiTheme.ts'
import { getLanguage, setLanguage, useLanguage } from '../app/i18n.ts'
import { benchmarkHrefFor } from '../app/languageRoute.ts'
import { reportIssueHrefFor } from '../app/reportIssueRoute.ts'
import { useStore } from '../app/store.ts'
import { t, type Language } from '../sim/i18n.ts'
import type { UpscalingMode } from '../render/upscaling.ts'
import { ANTI_ALIASING_MODES, type AntiAliasingMode, type ModelDetailProfile, type StationHost } from '../app/windows/StationHost.tsx'
import type { StartSettingsSnapshot } from './startScreenState.ts'

const MODEL_DETAIL_PROFILES: readonly ModelDetailProfile[] = ['high', 'balanced', 'low']
const UPSCALING_MODES: readonly UpscalingMode[] = ['native', 'ultra', 'quality', 'balanced', 'performance']
const MIN_SCALE_PCT = Math.round(UI_SCALE_MIN * 100)
const MAX_SCALE_PCT = Math.round(UI_SCALE_MAX * 100)
const STEP_SCALE_PCT = Math.round(UI_SCALE_STEP * 100)

function captureInitialSnapshot(): StartSettingsSnapshot {
  const scaleState = getUiScaleState()
  const store = useStore.getState()
  const music = gameMusic.getSnapshot()
  return {
    language: getLanguage(),
    theme: getUiTheme(),
    uiScale: scaleState.scale,
    uiScaleCustom: scaleState.custom,
    volumes: { ...getAudioVolumes() },
    musicPaused: music.paused,
    edgeScrolling: store.edgeScrolling,
    shareStats: store.shareStats,
    modelDetail: null,
    upscaling: null,
    antialiasing: null,
  }
}

export interface StartScreenSettingsProps {
  host: StationHost
  onBack: () => void
  onConfirm: () => void
  onCommitLanguage: (language: Language) => Promise<void>
  onOpenBenchmark?: () => void
}

/**
 * Expanded Settings list for the Unity start screen.
 * Mirrors every setting in `SettingsMenu.tsx` as a structured vertical list with
 * live visual/audio preview and transactional Confirm & Back buttons (Back reverts
 * every unsaved edit back to the entry snapshot).
 */
export function StartScreenSettings({
  host,
  onBack,
  onConfirm,
  onCommitLanguage,
  onOpenBenchmark,
}: StartScreenSettingsProps): React.ReactElement {
  useLanguage()
  const music = useSyncExternalStore(gameMusic.subscribe, gameMusic.getSnapshot)
  const snapshotRef = useRef<StartSettingsSnapshot>(captureInitialSnapshot())
  const committedRef = useRef(false)
  const scaleDraggingRef = useRef(false)

  const [draftLanguage, setDraftLanguage] = useState<Language>(() => snapshotRef.current.language)
  const [draftTheme, setDraftTheme] = useState<UiTheme>(() => snapshotRef.current.theme)
  const [draftScale, setDraftScale] = useState<number>(() => snapshotRef.current.uiScale)
  const [draftScaleCustom, setDraftScaleCustom] = useState<boolean>(() => snapshotRef.current.uiScaleCustom)
  const [defaultScalePct] = useState<number>(() => Math.round(getUiScaleState().defaultScale * 100))
  const [draftVolumes, setDraftVolumes] = useState<AudioVolumes>(() => ({ ...snapshotRef.current.volumes }))
  const [draftEdgeScrolling, setDraftEdgeScrolling] = useState<boolean>(() => snapshotRef.current.edgeScrolling)
  const [draftShareStats, setDraftShareStats] = useState<boolean>(() => snapshotRef.current.shareStats)
  const [draftModelDetail, setDraftModelDetail] = useState<ModelDetailProfile | null>(null)
  const [draftUpscaling, setDraftUpscaling] = useState<UpscalingMode | null>(null)
  const [draftAntiAliasing, setDraftAntiAliasing] = useState<AntiAliasingMode | null>(null)
  const [graphicsLoading, setGraphicsLoading] = useState<boolean>(() => Boolean(host.modelDetail || host.upscaling || host.antialiasing))
  const [graphicsFailed, setGraphicsFailed] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    const loadGraphics = async (): Promise<void> => {
      try {
        const [detail, upscaling, antialiasing] = await Promise.all([
          host.modelDetail ? host.modelDetail() : Promise.resolve(null),
          host.upscaling ? host.upscaling() : Promise.resolve(null),
          host.antialiasing ? host.antialiasing() : Promise.resolve(null),
        ])
        if (!active) return
        snapshotRef.current.modelDetail = detail
        snapshotRef.current.upscaling = upscaling
        snapshotRef.current.antialiasing = antialiasing
        setDraftModelDetail(detail)
        setDraftUpscaling(upscaling)
        setDraftAntiAliasing(antialiasing)
        setGraphicsFailed(false)
      } catch {
        if (active) setGraphicsFailed(true)
      } finally {
        if (active) setGraphicsLoading(false)
      }
    }
    if (host.modelDetail || host.upscaling || host.antialiasing) {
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
    if (liveMusic.paused !== base.musicPaused && !liveMusic.unavailable) {
      gameMusic.toggle()
    }
    const store = useStore.getState()
    if (store.edgeScrolling !== base.edgeScrolling) store.setEdgeScrolling(base.edgeScrolling)
    if (store.shareStats !== base.shareStats) store.setShareStats(base.shareStats)
  }, [])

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
      const store = useStore.getState()
      store.setEdgeScrolling(draftEdgeScrolling)
      store.setShareStats(draftShareStats)

      const tasks: Array<Promise<unknown>> = [onCommitLanguage(draftLanguage)]
      if (host.modelDetail && draftModelDetail && draftModelDetail !== snapshotRef.current.modelDetail) {
        tasks.push(host.modelDetail(draftModelDetail).catch(() => null))
      }
      if (host.upscaling && draftUpscaling && draftUpscaling !== snapshotRef.current.upscaling) {
        tasks.push(host.upscaling(draftUpscaling).catch(() => null))
      }
      if (host.antialiasing && draftAntiAliasing && draftAntiAliasing !== snapshotRef.current.antialiasing) {
        tasks.push(host.antialiasing(draftAntiAliasing).catch(() => null))
      }
      await Promise.all(tasks)

      committedRef.current = true
      onConfirm()
    } finally {
      setSaving(false)
    }
  }

  const track = MUSIC_TRACKS[music.track]!
  const scalePct = Math.round(draftScale * 100)
  const modelDetailLabel = (profile: ModelDetailProfile): string =>
    profile === 'high' ? t('model_detail_high')
      : profile === 'balanced' ? t('model_detail_balanced')
      : t('model_detail_low')
  const upscalingLabel = (mode: UpscalingMode): string =>
    mode === 'native' ? t('share_stats_off') : t(`upscaling_${mode}`)
  const antialiasingLabel = (mode: AntiAliasingMode): string =>
    t(`antialiasing_${mode}`)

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
                    resetUiScale()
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
            <div className="startSettingsRow">
              <div className="startSettingsRowLabel">
                <PiHighDefinition aria-hidden="true" />
                <span>{t('model_detail')}</span>
              </div>
              <div className="startSettingsChoices" role="group" aria-label={t('model_detail')}>
                {graphicsFailed && !draftModelDetail ? (
                  <span className="startSettingsStatus">{t('setting_unavailable')}</span>
                ) : (
                  MODEL_DETAIL_PROFILES.map(profile => (
                    <button
                      key={profile}
                      type="button"
                      className={`startChoiceBtn${draftModelDetail === profile ? ' on' : ''}`}
                      aria-pressed={draftModelDetail === profile}
                      disabled={graphicsLoading && draftModelDetail === null}
                      data-setting="model-detail"
                      data-value={profile}
                      onClick={() => setDraftModelDetail(profile)}
                    >
                      {modelDetailLabel(profile)}
                    </button>
                  ))
                )}
              </div>
            </div>

            <div className="startSettingsRow">
              <div className="startSettingsRowLabel">
                <PiGraphicsCard aria-hidden="true" />
                <span>{t('upscaling')}</span>
              </div>
              <div className="startSettingsChoices startSettingsChoicesWrap" role="group" aria-label={t('upscaling')}>
                {graphicsFailed && !draftUpscaling ? (
                  <span className="startSettingsStatus">{t('setting_unavailable')}</span>
                ) : (
                  UPSCALING_MODES.map(mode => (
                    <button
                      key={mode}
                      type="button"
                      className={`startChoiceBtn${draftUpscaling === mode ? ' on' : ''}`}
                      aria-pressed={draftUpscaling === mode}
                      disabled={graphicsLoading && draftUpscaling === null}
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

            <div className="startSettingsRow">
              <div className="startSettingsRowLabel">
                <PiSparkle aria-hidden="true" />
                <span>{t('antialiasing')}</span>
              </div>
              <div className="startSettingsChoices startSettingsChoicesWrap" role="group" aria-label={t('antialiasing')}>
                {graphicsFailed && !draftAntiAliasing ? (
                  <span className="startSettingsStatus">{t('setting_unavailable')}</span>
                ) : (
                  ANTI_ALIASING_MODES.map(mode => (
                    <button
                      key={mode}
                      type="button"
                      className={`startChoiceBtn${draftAntiAliasing === mode ? ' on' : ''}`}
                      aria-pressed={draftAntiAliasing === mode}
                      disabled={graphicsLoading && draftAntiAliasing === null}
                      data-setting="antialiasing"
                      data-value={mode}
                      onClick={() => setDraftAntiAliasing(mode)}
                    >
                      {antialiasingLabel(mode)}
                    </button>
                  ))
                )}
              </div>
            </div>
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
                  onChange={event => updateVolumePreview('music', Number(event.target.value))}
                />
                <button
                  type="button"
                  className="ghost iconBtn"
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
