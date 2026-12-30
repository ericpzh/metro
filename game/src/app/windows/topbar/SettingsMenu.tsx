import {MusicSetting} from './MusicSetting.tsx'
import { UiScaleSetting } from './UiScaleSetting.tsx'
import { AntiAliasingSetting } from './AntiAliasingSetting.tsx'
import { Slider } from '../../Slider.tsx'
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import {getAudioVolumes, subscribeAudioVolumes, setAudioVolume} from '../../audioSettings.ts'
import { FaGear } from 'react-icons/fa6'
import { FaBug } from 'react-icons/fa'
import { IoIosBookmarks } from 'react-icons/io'
import { IoLanguageSharp } from 'react-icons/io5'
import { PiSpeedometerBold } from 'react-icons/pi'
import { CgScrollV } from 'react-icons/cg'
import { TbWorldUpload } from 'react-icons/tb'
import { FaPalette } from 'react-icons/fa6'
import { getUiTheme, setUiTheme, subscribeUiTheme, uiThemes } from '../../uiTheme.ts'
import { getLanguage, setLanguage, useLanguage } from '../../i18n.ts'
import { switchLanguageWithLoading } from '../../gameLoading.ts'
import { benchmarkHrefFor } from '../../languageRoute.ts'
import { t } from '../../../sim/i18n.ts'
import { useStore } from '../../store.ts'
import { reportIssueHrefFor } from '../../reportIssueRoute.ts'
import type { UpscalingMode } from '../../../render/upscaling.ts'
import type { GraphicsQuality } from '../../../render/detailPolicy.ts'
import {
  useStationHost,
  type ModelDetailProfile,
  type ModelDetailSetting,
  type ModelDetailState,
  type StationHost,
} from '../StationHost.tsx'
import { detectWebGraphicsQuality } from '../../hardwareProfile.ts'
import { resolveGraphicsQuality, type GraphicsQualitySetting } from '../../graphicsQuality.ts'

const upscalingModes = ['native', 'ultra', 'quality', 'balanced', 'performance'] as const
const unityModelDetailProfiles: readonly ModelDetailProfile[] = ['low', 'balanced', 'high', 'ultra']
const webModelDetailProfiles: readonly ModelDetailProfile[] = ['low', 'balanced', 'high']

function modelDetailProfileLabel(profile: ModelDetailSetting | undefined): string {
  return profile === 'auto' ? t('model_detail_auto')
    : profile === 'ultra' ? t('model_detail_ultra')
    : profile === 'high' ? t('model_detail_high')
    : profile === 'balanced' ? t('model_detail_balanced')
    : profile === 'low' ? t('model_detail_low')
    : '…'
}

function upscalingModeLabel(mode: UpscalingMode | undefined): string {
  return mode === undefined ? '…'
    : mode === 'native' ? t('share_stats_off')
    : t(`upscaling_${mode}`)
}

function ModelDetailSlider({
  profiles = webModelDetailProfiles,
  current,
  resolved,
  failed = false,
  disabled = false,
  busy = false,
  onCommit,
}: {
  profiles?: readonly ModelDetailProfile[]
  current: ModelDetailSetting | undefined
  resolved?: ModelDetailProfile | undefined
  failed?: boolean
  disabled?: boolean
  busy?: boolean
  onCommit: (next: ModelDetailSetting) => void
}): React.ReactElement {
  useLanguage()
  const [dragPreview, setDragPreview] = useState<ModelDetailProfile | undefined>()
  const draggingRef = useRef(false)
  const dragValueRef = useRef<ModelDetailProfile | undefined>(undefined)

  const isAuto = current === 'auto' && dragPreview === undefined
  const effectiveResolved: ModelDetailProfile | undefined = dragPreview
    ?? (current === 'auto' ? resolved : current)
  const displayed: ModelDetailSetting | undefined = dragPreview ?? current
  const index = effectiveResolved ? Math.max(0, profiles.indexOf(effectiveResolved)) : 0
  const label = t('model_detail')
  const profileLabel = isAuto && effectiveResolved
    ? `${t('model_detail_auto')} · ${modelDetailProfileLabel(effectiveResolved)}`
    : modelDetailProfileLabel(effectiveResolved ?? displayed)
  const statusLabel = failed ? t('setting_unavailable') : profileLabel

  return (
    <div
      className="settingsScale settingsDetail"
      role="group"
      aria-label={label}
      data-setting-group="model-detail"
      data-profile={displayed ?? ''}
      data-resolved-profile={effectiveResolved ?? ''}
    >
      <div className="settingsScaleLabel">
        <span>{label}</span>
        <span className="settingsScaleReadout">
          {!failed && isAuto && <span className="settingsScaleBadge">{t('model_detail_auto')}</span>}
          <output>{failed ? t('setting_unavailable') : modelDetailProfileLabel(effectiveResolved ?? displayed)}</output>
        </span>
      </div>
      <div className="settingsScaleRow">
        <span className="settingsScaleBound" aria-hidden="true">{modelDetailProfileLabel(profiles[0])}</span>
        <Slider
          min={0}
          max={profiles.length - 1}
          step={1}
          value={index}
          disabled={disabled}
          aria-label={label}
          aria-valuetext={statusLabel}
          aria-busy={busy}
          data-setting="model-detail"
          data-profile={displayed ?? ''}
          onDragStart={() => {
            draggingRef.current = true
            dragValueRef.current = effectiveResolved
            setDragPreview(effectiveResolved)
          }}
          onChange={(event) => {
            const nextIndex = Math.max(0, Math.min(profiles.length - 1, Math.round(Number(event.target.value))))
            const next = profiles[nextIndex]
            if (!next) return
            if (draggingRef.current) {
              dragValueRef.current = next
              setDragPreview(next)
              return
            }
            if (next !== current) onCommit(next)
          }}
          onDragEnd={(completed) => {
            const next = dragValueRef.current
            draggingRef.current = false
            dragValueRef.current = undefined
            setDragPreview(undefined)
            if (completed && next && next !== current) onCommit(next)
          }}
        />
        <span className="settingsScaleBound" aria-hidden="true">{modelDetailProfileLabel(profiles[profiles.length - 1])}</span>
        <button
          type="button"
          className={`ghost settingsAutoToggle${isAuto ? ' on' : ''}`}
          disabled={disabled}
          aria-pressed={isAuto}
          data-setting="model-detail-auto"
          onClick={() => {
            if (isAuto) onCommit(effectiveResolved ?? 'high')
            else onCommit('auto')
          }}
        >
          {t('model_detail_auto')}
        </button>
      </div>
    </div>
  )
}

function ModelDetailSetting({ readOrSet, onBeginSwitch }: { readOrSet: NonNullable<StationHost['modelDetail']>; onBeginSwitch?: () => void }): React.ReactElement {
  const [state, setState] = useState<ModelDetailState>()
  const [requested, setRequested] = useState<ModelDetailSetting>()
  const [failed, setFailed] = useState(false)
  const applied = useRef<ModelDetailState | undefined>(undefined)
  const latest = useRef<ModelDetailSetting | undefined>(undefined)
  const queued = useRef<ModelDetailSetting | undefined>(undefined)
  const sending = useRef(false)
  useLanguage()
  useEffect(() => {
    let active = true
    void readOrSet().then(value => {
      if (!active) return
      applied.current = value
      if (latest.current === undefined) latest.current = value.setting
      setState(value)
    }, () => { if (active) setFailed(true) })
    return () => { active = false }
  }, [readOrSet])

  async function change(value: ModelDetailSetting): Promise<void> {
    queued.current = value
    setRequested(value)
    setFailed(false)
    if (sending.current) return
    sending.current = true
    try {
      while (queued.current !== undefined) {
        const next = queued.current
        queued.current = undefined
        try {
          const result = await readOrSet(next)
          applied.current = result
          if (queued.current === undefined) latest.current = result.setting
          setState(result)
          setFailed(false)
        } catch {
          if (queued.current === undefined) latest.current = applied.current?.setting
          setFailed(true)
        }
      }
    } finally {
      sending.current = false
      setRequested(undefined)
    }
  }

  const current = requested ?? state?.setting
  const resolved = requested === undefined
    ? state?.resolved
    : (requested === 'auto' ? (state?.autoResolved ?? state?.resolved) : requested)
  return <ModelDetailSlider
    profiles={unityModelDetailProfiles}
    current={current}
    resolved={resolved}
    failed={failed}
    busy={requested !== undefined}
    disabled={state === undefined && !failed && requested === undefined}
    onCommit={(next) => {
      if (next === latest.current) return
      latest.current = next
      const targetResolved = next === 'auto' ? applied.current?.autoResolved : next
      if (!targetResolved || targetResolved !== applied.current?.resolved) {
        onBeginSwitch?.()
      }
      void change(next)
    }}
  />
}

function WebModelDetailSetting({
  qualitySetting,
  quality,
  onChange,
}: {
  qualitySetting: GraphicsQualitySetting
  quality: GraphicsQuality
  onChange: (next: GraphicsQualitySetting) => void
}): React.ReactElement {
  return <ModelDetailSlider
    profiles={webModelDetailProfiles}
    current={qualitySetting}
    resolved={qualitySetting === 'auto' ? quality : detectWebGraphicsQuality()}
    onCommit={next => {
      if (next === 'auto' || next === 'high' || next === 'balanced' || next === 'low') onChange(next)
    }}
  />
}

function UpscalingSlider({
  current,
  failed = false,
  disabled = false,
  busy = false,
  onSelect,
}: {
  current: UpscalingMode | undefined
  failed?: boolean
  disabled?: boolean
  busy?: boolean
  onSelect: (next: UpscalingMode) => void
}): React.ReactElement {
  useLanguage()
  const index = current ? Math.max(0, upscalingModes.indexOf(current)) : 0
  const label = t('upscaling')
  const modeLabel = upscalingModeLabel(current)
  const statusLabel = failed ? t('setting_unavailable') : modeLabel

  return (
    <div
      className="settingsScale settingsFsr"
      role="group"
      aria-label={label}
      data-setting-group="upscaling"
      data-mode={current ?? ''}
    >
      <div className="settingsScaleLabel">
        <span>{label}</span>
        <span className="settingsScaleReadout">
          <output>{statusLabel}</output>
        </span>
      </div>
      <div className="settingsScaleRow">
        <span className="settingsScaleBound" aria-hidden="true">{t('share_stats_off')}</span>
        <Slider
          min={0}
          max={upscalingModes.length - 1}
          step={1}
          value={index}
          disabled={disabled}
          aria-label={label}
          aria-valuetext={statusLabel}
          aria-busy={busy}
          data-setting="upscaling"
          data-mode={current ?? ''}
          onChange={(event) => {
            const nextIndex = Math.max(0, Math.min(upscalingModes.length - 1, Math.round(Number(event.target.value))))
            const next = upscalingModes[nextIndex]
            if (!next || next === current) return
            onSelect(next)
          }}
        />
        <span className="settingsScaleBound" aria-hidden="true">{t('upscaling_performance')}</span>
      </div>
    </div>
  )
}

function UpscalingSetting({ readOrSet }: { readOrSet: NonNullable<StationHost['upscaling']> }): React.ReactElement {
  const [mode, setMode] = useState<UpscalingMode>()
  const [requested, setRequested] = useState<UpscalingMode>()
  const [failed, setFailed] = useState(false)
  const applied = useRef<UpscalingMode | undefined>(undefined)
  const latest = useRef<UpscalingMode | undefined>(undefined)
  const queued = useRef<UpscalingMode | undefined>(undefined)
  const sending = useRef(false)
  useLanguage()
  useEffect(() => {
    let active = true
    void readOrSet().then(value => {
      if (!active) return
      applied.current = value
      if (latest.current === undefined) latest.current = value
      setMode(value)
    }, () => { if (active) setFailed(true) })
    return () => { active = false }
  }, [readOrSet])

  async function change(value: UpscalingMode): Promise<void> {
    queued.current = value
    setRequested(value)
    setFailed(false)
    if (sending.current) return
    sending.current = true
    try {
      while (queued.current !== undefined) {
        const next = queued.current
        queued.current = undefined
        try {
          const result = await readOrSet(next)
          applied.current = result
          if (queued.current === undefined) latest.current = result
          setMode(result)
          setFailed(false)
        } catch {
          if (queued.current === undefined) latest.current = applied.current
          setFailed(true)
        }
      }
    } finally {
      sending.current = false
      setRequested(undefined)
    }
  }

  const current = requested ?? mode
  return <UpscalingSlider
    current={current}
    failed={failed}
    busy={requested !== undefined}
    disabled={mode === undefined && !failed && requested === undefined}
    onSelect={(next) => {
      if (next === latest.current) return
      latest.current = next
      void change(next)
    }}
  />
}

function WebUpscalingSetting({ mode, onChange }: { mode: UpscalingMode; onChange: (next: UpscalingMode) => void }): React.ReactElement {
  return <UpscalingSlider current={mode} onSelect={onChange} />
}

export function SettingsMenu(): React.ReactElement {
  const volumes = useSyncExternalStore(subscribeAudioVolumes, getAudioVolumes)
  const language = useLanguage()
  const stationHost = useStationHost()
  const modelDetail = stationHost?.modelDetail
  const hostUpscaling = stationHost?.upscaling
  const hostAntiAliasing = stationHost?.antialiasing
  const [menuOpen, setMenuOpen] = useState(false)
  const theme = useSyncExternalStore(subscribeUiTheme, getUiTheme)
  const quality = useStore(s => s.graphicsQuality)
  const qualitySetting = useStore(s => s.graphicsQualitySetting)
  const setQualitySetting = useStore(s => s.setGraphicsQualitySetting)
  const upscalingMode = useStore(s => s.upscalingMode)
  const setUpscalingMode = useStore(s => s.setUpscalingMode)
  const edgeScrolling = useStore(s => s.edgeScrolling)
  const setEdgeScrolling = useStore(s => s.setEdgeScrolling)
  const shareStats = useStore(s => s.shareStats)
  const setShareStats = useStore(s => s.setShareStats)
  const restartSim = useStore(s => s.restartSim)
  const root = useRef<HTMLDetailsElement>(null)
  const statsNoteId = useId()
  useEffect(() => {
    const outside = (event: PointerEvent): void => {
      if (root.current && !root.current.contains(event.target as Node)) root.current.open = false
    }
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || !root.current?.open) return
      event.preventDefault(); event.stopPropagation()
      root.current.open = false; root.current.querySelector('summary')?.focus()
    }
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', escape, true)
    }
  }, [])
  return <details className="settingsMenu" ref={root} onToggle={event => setMenuOpen(event.currentTarget.open)} onKeyDown={event => {
    if (root.current?.open || event.key === ' ' || event.key === 'Enter') event.stopPropagation()
  }}>
    <summary className="ghost iconBtn" aria-label={t('settings')} title={t('settings')}><FaGear aria-hidden="true" /></summary>
    <div className="settingsDropdown" role="group" aria-label={t('settings')}>
      <div className="settingsHeading">
        <FaGear aria-hidden="true" />
        <span>{t('settings')}</span>
      </div>
      {hostAntiAliasing ? (
        <div className="settingsSliderPair">
          <UiScaleSetting />
          {menuOpen && <AntiAliasingSetting readOrSet={hostAntiAliasing} />}
        </div>
      ) : (
        <UiScaleSetting />
      )}
      <div className="settingsSliderPair">
        {modelDetail ? (
          menuOpen && <ModelDetailSetting readOrSet={modelDetail} onBeginSwitch={() => { if (root.current) root.current.open = false }} />
        ) : (
          <WebModelDetailSetting
            qualitySetting={qualitySetting}
            quality={quality}
            onChange={(next) => {
              if (resolveGraphicsQuality(next) !== quality && root.current) root.current.open = false
              setQualitySetting(next)
            }}
          />
        )}
        {hostUpscaling ? (
          menuOpen && <UpscalingSetting readOrSet={hostUpscaling} />
        ) : (
          <WebUpscalingSetting mode={upscalingMode} onChange={setUpscalingMode} />
        )}
      </div>
      <div className="settingsAudioGrid">
      <label className="settingsAudio"><span>{t('master_volume')}<output>{Math.round(volumes.master*100)}%</output></span><Slider min={0} max={100} step="1" value={Math.round(volumes.master*100)} aria-label={t('master_volume')} onChange={event=>setAudioVolume('master',Number(event.target.value)/100)}/></label>
      <label className="settingsAudio"><span>{t('sound_effects')}<output>{Math.round(volumes.effects*100)}%</output></span><Slider min={0} max={100} step="1" value={Math.round(volumes.effects*100)} aria-label={t('sound_effects')} onChange={event=>setAudioVolume('effects',Number(event.target.value)/100)}/></label>
      <label className="settingsAudio"><span>{t('ambient_sound')}<output>{Math.round(volumes.ambient*100)}%</output></span><Slider min={0} max={100} step="1" value={Math.round(volumes.ambient*100)} aria-label={t('ambient_sound')} onChange={event=>setAudioVolume('ambient',Number(event.target.value)/100)}/></label>
      <MusicSetting/>
      </div>
      <div className="settingsToggleGrid">
        <button type="button" className="settingsToggle settingsTileLink" data-setting="tutorial" onClick={() => { if (root.current) root.current.open = false; window.dispatchEvent(new Event('metro:tutorial')) }} title={t('tutorial_title')} aria-label={t('tutorial_title')}>
          <IoIosBookmarks aria-hidden="true" />
          <strong>{t('tutorial_title')}</strong>
        </button>
        {stationHost?.openBenchmark ? (
          <button type="button" className="settingsToggle settingsTileLink" data-setting="benchmark" onClick={() => { if (root.current) root.current.open = false; stationHost.openBenchmark?.() }} title={t('benchmark')} aria-label={t('benchmark')}>
            <PiSpeedometerBold aria-hidden="true" />
            <strong>{t('benchmark')}</strong>
          </button>
        ) : (
          <a className="settingsToggle settingsTileLink" data-setting="benchmark" href={benchmarkHrefFor(typeof location !== 'undefined' ? location.pathname : '/game/', language)} onClick={() => { if (root.current) root.current.open = false }} title={t('benchmark')} aria-label={t('benchmark')}>
            <PiSpeedometerBold aria-hidden="true" />
            <strong>{t('benchmark')}</strong>
          </a>
        )}
        <button type="button" className={`settingsToggle ${edgeScrolling ? 'on' : ''}`} aria-pressed={edgeScrolling} onClick={() => setEdgeScrolling(!edgeScrolling)}><CgScrollV aria-hidden="true"/><span>{t('edge_scrolling')}</span><strong>{t(edgeScrolling ? 'share_stats_on' : 'share_stats_off')}</strong></button>
        <div className="settingsStatsTile">
          <button type="button" className={`settingsToggle ${shareStats ? 'on' : ''}`} aria-pressed={shareStats} aria-describedby={statsNoteId} onClick={() => setShareStats(!shareStats)}><TbWorldUpload aria-hidden="true"/><span>{t('share_stats')}</span><strong>{t(shareStats ? 'share_stats_on' : 'share_stats_off')}</strong></button>
          <span className="settingsStatsTooltip" id={statsNoteId} role="tooltip">{t('share_stats_note')}</span>
        </div>
      </div>
      <div className="settingsActionGrid">
      <button type="button" className="ghost settingsAction" onClick={() => { restartSim(); if (root.current) root.current.open = false }} title={t('restart_simulation_ctrl_r')} aria-label={t('restart')} aria-keyshortcuts="Control+R">
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" /><path d="M13.5 1.8v3h-3" /></svg>
        <span>{t('restart')}</span>
      </button>
      <a className="ghost settingsAction" href={reportIssueHrefFor(language, Boolean(import.meta.env?.DEV))} target="_blank" rel="noopener noreferrer" title={t('report_issue')} aria-label={t('report_issue')}>
        <FaBug aria-hidden="true" /><span>{t('report_issue')}</span>
      </a>
      <button
        type="button"
        className="ghost settingsAction"
        onClick={() => {
          if (root.current) root.current.open = false
          const next = getLanguage() === 'en' ? 'zh-CN' : 'en'
          void switchLanguageWithLoading(
            () => setLanguage(next),
            { title: t('loading_language_title'), detail: t('loading_language_detail') },
          )
        }}
        title={t('switch_language')}
        aria-label={t('switch_language')}
      >
        <IoLanguageSharp aria-hidden="true" /><span>{language === 'en' ? t('language_native_chinese') : t('language_native_english')}</span>
      </button>
      <button type="button" className="ghost settingsAction" onClick={() => setUiTheme(uiThemes[(uiThemes.indexOf(theme) + 1) % uiThemes.length])} title={t('ui_theme')} aria-label={`${t('ui_theme')}: ${t(`theme_${theme}`)}`}>
        <FaPalette aria-hidden="true" /><span>{t('ui_theme')} · {t(`theme_${theme}`)}</span>
      </button>
      </div>
    </div>
  </details>
}
