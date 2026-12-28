import { useEffect, useRef, useState } from 'react'
import { Slider } from '../../Slider.tsx'
import { t } from '../../../sim/i18n.ts'
import { useLanguage } from '../../i18n.ts'
import {
  ANTI_ALIASING_MODES,
  type AntiAliasingMode,
  type AntiAliasingSetting as AntiAliasingPreference,
  type AntiAliasingState,
  type StationHost,
} from '../StationHost.tsx'

/**
 * Discrete 5-step anti-aliasing slider (`Off`, `FXAA`, `SMAA`, `MSAA 2×`, `MSAA 4×`)
 * paired with an Auto toggle button beside the slider in the Unity settings dropdown.
 */
export function AntiAliasingSetting({
  readOrSet,
}: {
  readOrSet: NonNullable<StationHost['antialiasing']>
}): React.ReactElement {
  const [state, setState] = useState<AntiAliasingState>()
  const [requested, setRequested] = useState<AntiAliasingPreference>()
  const [failed, setFailed] = useState(false)
  const applied = useRef<AntiAliasingState | undefined>(undefined)
  const latest = useRef<AntiAliasingPreference | undefined>(undefined)
  const queued = useRef<AntiAliasingPreference | undefined>(undefined)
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

  async function change(value: AntiAliasingPreference): Promise<void> {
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
  const isAuto = current === 'auto'
  const resolved: AntiAliasingMode | undefined = requested === undefined
    ? state?.resolved
    : (requested === 'auto' ? (state?.autoResolved ?? state?.resolved) : requested)
  const index = resolved ? Math.max(0, ANTI_ALIASING_MODES.indexOf(resolved)) : 0
  const label = t('antialiasing')
  const modeLabel = current
    ? (isAuto && resolved ? `${t('antialiasing_auto')} · ${t(`antialiasing_${resolved}`)}` : t(`antialiasing_${resolved ?? current}`))
    : '…'
  const statusLabel = failed ? t('setting_unavailable') : modeLabel
  const outputLabel = failed
    ? t('setting_unavailable')
    : resolved
      ? t(`antialiasing_${resolved}`)
      : current ? t(`antialiasing_${current}`) : '…'
  const disabled = state === undefined && !failed && requested === undefined

  return (
    <div
      className="settingsScale settingsAa"
      role="group"
      aria-label={label}
      data-setting-group="antialiasing"
      data-mode={current ?? ''}
      data-resolved-mode={resolved ?? ''}
    >
      <div className="settingsScaleLabel">
        <span>{label}</span>
        <span className="settingsScaleReadout">
          {!failed && isAuto && <span className="settingsScaleBadge">{t('antialiasing_auto')}</span>}
          <output>{outputLabel}</output>
        </span>
      </div>
      <div className="settingsScaleRow">
        <span className="settingsScaleBound" aria-hidden="true">{t('antialiasing_off')}</span>
        <Slider
          min={0}
          max={ANTI_ALIASING_MODES.length - 1}
          step={1}
          value={index}
          disabled={disabled}
          aria-label={label}
          aria-valuetext={statusLabel}
          aria-busy={requested !== undefined}
          data-setting="antialiasing"
          data-mode={current ?? ''}
          onChange={(event) => {
            const nextIndex = Math.max(0, Math.min(ANTI_ALIASING_MODES.length - 1, Math.round(Number(event.target.value))))
            const next = ANTI_ALIASING_MODES[nextIndex]
            if (!next || next === latest.current) return
            latest.current = next
            void change(next)
          }}
        />
        <span className="settingsScaleBound" aria-hidden="true">4×</span>
        <button
          type="button"
          className={`ghost settingsAutoToggle${isAuto ? ' on' : ''}`}
          disabled={disabled}
          aria-pressed={isAuto}
          data-setting="antialiasing-auto"
          onClick={() => {
            const next: AntiAliasingPreference = isAuto ? (resolved ?? 'msaa4') : 'auto'
            if (next === latest.current) return
            latest.current = next
            void change(next)
          }}
        >
          {t('antialiasing_auto')}
        </button>
      </div>
    </div>
  )
}
