import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { CityStyle } from '../../../sim/cityStyles.ts'
import { t, translate } from '../../../sim/i18n.ts'
import {
  isLightSignBg,
  normalizeSignBg,
  resolveSignBg,
  signStyleFor,
  type SignFaceName,
} from '../../../sim/sign.ts'
import type { LineDef } from '../../../sim/types.ts'
import { useLanguage } from '../../i18n.ts'
import { beginPointerDrag } from '../../pointerDrag.ts'
import { getUiScale } from '../../uiScale.ts'
import {
  hexToHsv,
  hsvToHex,
  normalizeHexColour,
  type HsvColour,
} from '../inspector/lineColourUtils.ts'

export interface SignBgPickerProps {
  face: SignFaceName
  faceLabel: string
  /** Optional custom face ground (`#rrggbb`), or `undefined` to follow city default. */
  value: string | undefined
  /** Active station city style (determines default ground and quick presets). */
  city: CityStyle | undefined
  /** Station lines offered as one-click background colour presets. */
  lines: readonly LineDef[]
  /** Focus this face when the player opens or changes its ground colour. */
  onFocus?: () => void
  /** Called on live HSV drags (`live = true`) and committed changes (`live = false`). */
  onChange: (bg: string | undefined, live?: boolean) => void
}

/** Compact label inside a station-line background chip (`5号线` → `5`, `环线` → `环线`). */
function lineChipLabel(line: LineDef): string {
  const m = /^(\d+)\s*号线$/.exec(line.name.trim()) ?? /^Line\s+(\d+)$/i.exec(line.name.trim())
  if (m) return m[1]
  return translate(line.name)
}

/**
 * Pure-DOM popover background colour picker for one face of a 指示牌.
 *
 * Uses `popover="auto"` + custom HSV controls (no native `<input type="color">`)
 * so it renders reliably inside Unity Desktop WebView2 offscreen composition as
 * well as standard browsers.
 */
export function SignBgPicker({
  face,
  faceLabel,
  value,
  city,
  lines,
  onFocus,
  onChange,
}: SignBgPickerProps): React.ReactElement {
  useLanguage()
  const style = signStyleFor(city)
  const customHex = normalizeSignBg(value)
  const effectiveHex = resolveSignBg(customHex, city)
  const isCustom = customHex !== undefined

  const buttonRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const svRef = useRef<HTMLDivElement>(null)
  const hueRef = useRef<HTMLDivElement>(null)
  const dragCleanupRef = useRef<(() => void) | null>(null)
  const wasOpenOnDownRef = useRef(false)

  const [open, setOpen] = useState(false)
  const [hsv, setHsv] = useState<HsvColour>(() => hexToHsv(effectiveHex))
  const [draftHex, setDraftHex] = useState(effectiveHex)
  const [hexInput, setHexInput] = useState(effectiveHex.toUpperCase())

  const hsvRef = useRef(hsv)
  hsvRef.current = hsv
  const draftRef = useRef(draftHex)
  draftRef.current = draftHex
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  useEffect(() => {
    setDraftHex(effectiveHex)
    setHexInput(effectiveHex.toUpperCase())
    if (hsvToHex(hsvRef.current.h, hsvRef.current.s, hsvRef.current.v) !== effectiveHex) {
      setHsv(hexToHsv(effectiveHex))
    }
  }, [effectiveHex])

  useEffect(() => () => {
    dragCleanupRef.current?.()
    dragCleanupRef.current = null
  }, [])

  const applyHsv = (next: HsvColour, live: boolean): string => {
    const clamped: HsvColour = {
      h: ((next.h % 360) + 360) % 360,
      s: Math.max(0, Math.min(1, next.s)),
      v: Math.max(0, Math.min(1, next.v)),
    }
    const hex = hsvToHex(clamped.h, clamped.s, clamped.v)
    hsvRef.current = clamped
    draftRef.current = hex
    setHsv(clamped)
    setDraftHex(hex)
    setHexInput(hex.toUpperCase())
    onChangeRef.current(hex, live)
    return hex
  }

  const selectHex = (hex: string): void => {
    const normalized = normalizeHexColour(hex)
    if (!normalized) return
    const nextHsv = hexToHsv(normalized)
    hsvRef.current = nextHsv
    draftRef.current = normalized
    setHsv(nextHsv)
    setDraftHex(normalized)
    setHexInput(normalized.toUpperCase())
    onChangeRef.current(normalized, false)
  }

  const selectCityDefault = (): void => {
    const def = style.defaultBg
    const nextHsv = hexToHsv(def)
    hsvRef.current = nextHsv
    draftRef.current = def
    setHsv(nextHsv)
    setDraftHex(def)
    setHexInput(def.toUpperCase())
    onChangeRef.current(undefined, false)
  }

  const positionPopover = (): void => {
    const button = buttonRef.current
    const menu = popoverRef.current
    if (!button || !menu) return
    const scale = getUiScale()
    const anchor = button.getBoundingClientRect()
    const box = menu.getBoundingClientRect()
    const margin = 12
    const gap = 6
    const maxLeft = Math.max(margin, window.innerWidth - box.width - margin)
    const left = Math.max(margin, Math.min(anchor.left, maxLeft))
    const belowTop = anchor.bottom + gap
    const aboveTop = anchor.top - box.height - gap
    const preferredTop = belowTop + box.height <= window.innerHeight - margin
      ? belowTop
      : (aboveTop >= margin ? aboveTop : window.innerHeight - box.height - margin)
    const top = Math.max(margin, Math.min(preferredTop, window.innerHeight - box.height - margin))
    menu.style.left = `${left / scale}px`
    menu.style.top = `${top / scale}px`
    menu.style.maxHeight = `${Math.max(180, window.innerHeight - margin * 2) / scale}px`
  }

  const show = (): void => {
    const menu = popoverRef.current
    if (!menu) return
    onFocus?.()
    menu.showPopover()
    positionPopover()
  }

  const close = (): void => {
    popoverRef.current?.hidePopover()
  }

  const handleSvPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || dragCleanupRef.current) return
    const pad = svRef.current
    if (!pad) return
    const update = (clientX: number, clientY: number, live: boolean): void => {
      const rect = pad.getBoundingClientRect()
      const s = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)))
      const v = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / Math.max(1, rect.height)))
      applyHsv({ h: hsvRef.current.h, s, v }, live)
    }
    const stop = beginPointerDrag(event, {
      capture: pad,
      onMove: (x, y) => update(x, y, true),
      onEnd: (completed) => {
        dragCleanupRef.current = null
        if (completed) onChangeRef.current(draftRef.current, false)
      },
    })
    if (!stop) return
    dragCleanupRef.current = stop
    update(event.clientX, event.clientY, true)
  }

  const handleHuePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || dragCleanupRef.current) return
    const bar = hueRef.current
    if (!bar) return
    const update = (clientX: number, live: boolean): void => {
      const rect = bar.getBoundingClientRect()
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)))
      applyHsv({ h: ratio >= 1 ? 359.99 : ratio * 360, s: hsvRef.current.s, v: hsvRef.current.v }, live)
    }
    const stop = beginPointerDrag(event, {
      capture: bar,
      onMove: (x) => update(x, true),
      onEnd: (completed) => {
        dragCleanupRef.current = null
        if (completed) onChangeRef.current(draftRef.current, false)
      },
    })
    if (!stop) return
    dragCleanupRef.current = stop
    update(event.clientX, true)
  }

  const commitHexInput = (raw: string = hexInput): void => {
    const normalized = normalizeHexColour(raw)
    if (!normalized) {
      setHexInput(draftRef.current.toUpperCase())
      return
    }
    selectHex(normalized)
  }

  const popoverId = `signBgPicker-${face}`
  const pureHueHex = hsvToHex(hsv.h, 1, 1)
  const title = t('sign_bg_pick_face', faceLabel)

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={isCustom ? 'signBgBtn custom' : 'signBgBtn'}
        data-sign-bg-trigger={face}
        aria-label={title}
        title={`${title} · ${effectiveHex.toUpperCase()}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popoverId}
        onPointerDown={() => {
          wasOpenOnDownRef.current = popoverRef.current?.matches(':popover-open') ?? false
        }}
        onClick={() => {
          if (wasOpenOnDownRef.current) {
            wasOpenOnDownRef.current = false
            close()
            return
          }
          if (popoverRef.current?.matches(':popover-open')) close()
          else show()
        }}
      >
        <span className="signBgSwatch" style={{ background: effectiveHex }} aria-hidden="true" />
        <span className="signBgText">{t('sign_bg_colour')}</span>
      </button>

      <div
        ref={popoverRef}
        id={popoverId}
        className="lineColourPopover signBgPopover"
        data-sign-bg-popover={face}
        popover="auto"
        role="dialog"
        aria-label={title}
        onToggle={(e) => {
          const isOpen = e.newState === 'open'
          setOpen(isOpen)
          if (!isOpen) {
            dragCleanupRef.current?.()
            dragCleanupRef.current = null
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            close()
          }
          e.stopPropagation()
        }}
      >
        <div className="lineColourHead">
          <strong>{title}</strong>
          <button
            type="button"
            className="ghost iconBtn lineColourClose"
            aria-label={t('cancel')}
            onClick={close}
          >
            ×
          </button>
        </div>

        <div className="signBgPresetGroup">
          <button
            type="button"
            className={!isCustom ? 'signBgDefaultBtn on' : 'signBgDefaultBtn'}
            data-sign-bg-default=""
            aria-pressed={!isCustom}
            onClick={selectCityDefault}
          >
            <span className="signBgSwatch" style={{ background: style.defaultBg }} aria-hidden="true" />
            <span>{t('sign_bg_city_default')}</span>
          </button>
          <div className="signBgPresets">
            {style.presets.map((preset) => {
              const selected = isCustom && customHex === preset.colour
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={selected ? 'signBgPreset on' : 'signBgPreset'}
                  data-sign-bg-preset={preset.id}
                  data-colour={preset.colour}
                  aria-pressed={selected}
                  style={{
                    background: preset.colour,
                    color: isLightSignBg(preset.colour) ? '#1e2328' : '#f4f7fa',
                  }}
                  onClick={() => selectHex(preset.colour)}
                >
                  <span>{t(preset.labelKey)}</span>
                </button>
              )
            })}
          </div>
        </div>

        {lines.length > 0 && (
          <div className="lineColourPresetSection">
            <div className="lineColourPresetTitle">{t('sign_bg_station_lines')}</div>
            <div className="lineColourPresets">
              {lines.map((line) => {
                const colour = normalizeHexColour(line.colour) ?? '#3c434c'
                const selected = isCustom && customHex === colour
                return (
                  <button
                    key={line.id}
                    type="button"
                    className={selected ? 'lineColourPreset on' : 'lineColourPreset'}
                    data-sign-bg-line={line.id}
                    data-colour={colour}
                    aria-pressed={selected}
                    aria-label={translate(line.name)}
                    title={translate(line.name)}
                    style={{
                      background: colour,
                      color: isLightSignBg(colour) ? '#1e2328' : '#ffffff',
                    }}
                    onClick={() => selectHex(colour)}
                  >
                    <span>{lineChipLabel(line)}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div className="lineColourPresetSection">
          <div className="lineColourPresetTitle">{t('sign_bg_custom')}</div>
          <div
            ref={svRef}
            className="lineColourPad"
            role="application"
            aria-label={t('colour_saturation_brightness')}
            style={{ backgroundColor: pureHueHex }}
            onPointerDown={handleSvPointerDown}
          >
            <span
              className="lineColourPadThumb"
              style={{
                left: `${hsv.s * 100}%`,
                top: `${(1 - hsv.v) * 100}%`,
                background: draftHex,
              }}
            />
          </div>

          <div
            ref={hueRef}
            className="lineColourHue"
            role="slider"
            aria-label={t('colour_hue')}
            aria-valuemin={0}
            aria-valuemax={360}
            aria-valuenow={Math.round(hsv.h)}
            tabIndex={0}
            onPointerDown={handleHuePointerDown}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 15 : 5
              if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                e.preventDefault()
                applyHsv({ h: hsvRef.current.h - step, s: hsvRef.current.s, v: hsvRef.current.v }, false)
              } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                e.preventDefault()
                applyHsv({ h: hsvRef.current.h + step, s: hsvRef.current.s, v: hsvRef.current.v }, false)
              }
            }}
          >
            <span
              className="lineColourHueThumb"
              style={{ left: `${(hsv.h / 360) * 100}%`, background: pureHueHex }}
            />
          </div>

          <div className="lineColourHexRow">
            <span className="lineColourPreview" style={{ background: draftHex }} aria-hidden="true" />
            <input
              type="text"
              className="lineNameInput lineColourHexInput"
              value={hexInput}
              maxLength={7}
              spellCheck={false}
              aria-label={t('colour_hex')}
              onChange={(e) => {
                const raw = e.target.value
                setHexInput(raw)
                const trimmed = raw.trim().replace(/^#/, '')
                if (trimmed.length === 6) {
                  const parsed = normalizeHexColour(raw)
                  if (parsed) selectHex(parsed)
                }
              }}
              onBlur={(e) => commitHexInput(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitHexInput(e.currentTarget.value)
                  e.currentTarget.blur()
                } else if (e.key === 'Escape') {
                  setHexInput(draftRef.current.toUpperCase())
                  close()
                }
              }}
            />
          </div>
        </div>
      </div>
    </>
  )
}
