import { useEffect, useId, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { msg, t, translate } from '../../../sim/i18n.ts'
import { useLanguage } from '../../i18n.ts'
import { beginPointerDrag } from '../../pointerDrag.ts'
import { getUiScale } from '../../uiScale.ts'
import { hexToHsv, hsvToHex, normalizeHexColour, type HsvColour } from '../../windows/inspector/lineColourUtils.ts'
import { Block } from './Block.tsx'
// The shared colour picker tile for custom-tinted finishes (§4.3).
//
// Saved colours select the brush directly; the current colour and "+ 新颜色" open
// a pure-DOM `popover="auto"` HSV + Hex picker (never native colour inputs)
// so it renders and drags reliably in Web, Unity WebGL, and Unity Desktop WebView2
// offscreen composition.

/** Lowercase `#rrggbb` for a packed 0xRRGGBB colour. */
export function hexColour(colour: number): string {
  return `#${(colour >>> 0).toString(16).padStart(6, '0').slice(-6)}`
}

function parseHexInt(hex: string): number {
  return Number.parseInt(hex.slice(1), 16)
}

interface ColourPopoverTileProps {
  colour: number
  label: string
  className: string
  triggerClassName?: string
  ariaLabel?: string
  onChange: (colour: number) => void
  children: React.ReactNode
}

function ColourPopoverTile({
  colour,
  label,
  className,
  ariaLabel,
  onChange,
  children,
}: ColourPopoverTileProps): React.ReactElement {
  useLanguage()
  const committedHex = hexColour(colour)
  const popoverId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const svRef = useRef<HTMLDivElement>(null)
  const hueRef = useRef<HTMLDivElement>(null)
  const dragCleanupRef = useRef<(() => void) | null>(null)
  const wasOpenOnDownRef = useRef(false)

  const [open, setOpen] = useState(false)
  const [hsv, setHsv] = useState<HsvColour>(() => hexToHsv(committedHex))
  const [draftHex, setDraftHex] = useState(committedHex)
  const [hexInput, setHexInput] = useState(committedHex.toUpperCase())

  const hsvRef = useRef(hsv)
  hsvRef.current = hsv
  const draftRef = useRef(draftHex)
  draftRef.current = draftHex
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  useEffect(() => {
    setDraftHex(committedHex)
    setHexInput(committedHex.toUpperCase())
    if (hsvToHex(hsvRef.current.h, hsvRef.current.s, hsvRef.current.v) !== committedHex) {
      setHsv(hexToHsv(committedHex))
    }
  }, [committedHex])

  useEffect(() => () => {
    dragCleanupRef.current?.()
    dragCleanupRef.current = null
  }, [])

  const applyHsv = (next: HsvColour): void => {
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
    onChangeRef.current(parseHexInt(hex))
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
    onChangeRef.current(parseHexInt(normalized))
  }

  const positionPopover = (): void => {
    const button = buttonRef.current
    const menu = popoverRef.current
    if (!button || !menu) return
    const scale = getUiScale()
    const anchor = button.getBoundingClientRect()
    const box = menu.getBoundingClientRect()
    const margin = 12
    const gap = 8
    const rightSpace = window.innerWidth - anchor.right - gap - margin
    const left = rightSpace >= box.width
      ? anchor.right + gap
      : Math.max(margin, Math.min(anchor.left, window.innerWidth - box.width - margin))
    const preferredTop = anchor.top
    const top = Math.max(margin, Math.min(preferredTop, window.innerHeight - box.height - margin))
    menu.style.left = `${left / scale}px`
    menu.style.top = `${top / scale}px`
    menu.style.maxHeight = `${Math.max(180, window.innerHeight - margin * 2) / scale}px`
  }

  const show = (): void => {
    const menu = popoverRef.current
    if (!menu) return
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
    const update = (clientX: number, clientY: number): void => {
      const rect = pad.getBoundingClientRect()
      const s = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)))
      const v = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / Math.max(1, rect.height)))
      applyHsv({ h: hsvRef.current.h, s, v })
    }
    const stop = beginPointerDrag(event, {
      capture: pad,
      onMove: (x, y) => update(x, y),
      onEnd: () => {
        dragCleanupRef.current = null
      },
    })
    if (!stop) return
    dragCleanupRef.current = stop
    update(event.clientX, event.clientY)
  }

  const handleHuePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || dragCleanupRef.current) return
    const bar = hueRef.current
    if (!bar) return
    const update = (clientX: number): void => {
      const rect = bar.getBoundingClientRect()
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)))
      applyHsv({ h: ratio >= 1 ? 359.99 : ratio * 360, s: hsvRef.current.s, v: hsvRef.current.v })
    }
    const stop = beginPointerDrag(event, {
      capture: bar,
      onMove: (x) => update(x),
      onEnd: () => {
        dragCleanupRef.current = null
      },
    })
    if (!stop) return
    dragCleanupRef.current = stop
    update(event.clientX)
  }

  const commitHexInput = (raw: string = hexInput): void => {
    const normalized = normalizeHexColour(raw)
    if (!normalized) {
      setHexInput(draftRef.current.toUpperCase())
      return
    }
    selectHex(normalized)
  }

  const pureHueHex = hsvToHex(hsv.h, 1, 1)
  const title = ariaLabel ?? t('sign_bg_custom')

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={className}
        aria-label={ariaLabel}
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
        {children}
        <span className="bpBlockLabel">{label}</span>
      </button>

      <div
        ref={popoverRef}
        id={popoverId}
        className="lineColourPopover"
        data-finish-colour-popover=""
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
              applyHsv({ h: hsvRef.current.h - step, s: hsvRef.current.s, v: hsvRef.current.v })
            } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
              e.preventDefault()
              applyHsv({ h: hsvRef.current.h + step, s: hsvRef.current.s, v: hsvRef.current.v })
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
    </>
  )
}

export function ColourTile({ colour, current, onChange }: { colour: number; current: boolean; onChange: (colour: number) => void }): React.ReactElement {
  useLanguage()
  if (!current) {
    return <Block label={hexColour(colour).toUpperCase()} tone={hexColour(colour)} onClick={() => onChange(colour)} />
  }
  const hex = hexColour(colour)
  return (
    <ColourPopoverTile colour={colour} label={translate(hex.toUpperCase())} className="bpBlock on" onChange={onChange}>
      <span className="bpBlockArt">
        <i className="bpTone" style={{ background: hex }} />
      </span>
    </ColourPopoverTile>
  )
}

/** A separate palette slot for adding a new saved finish colour. */
export function NewColorTile({ colour, onChange }: { colour: number; onChange: (colour: number) => void }): React.ReactElement {
  useLanguage()
  const label = translate(msg('new_color'))
  return (
    <ColourPopoverTile colour={colour} label={label} className="bpBlock bpNewColourTile" ariaLabel={label} onChange={onChange}>
      <span className="bpBlockArt bpNewColourArt">
        <span aria-hidden="true" className="bpNewColourPlus">+</span>
      </span>
    </ColourPopoverTile>
  )
}
