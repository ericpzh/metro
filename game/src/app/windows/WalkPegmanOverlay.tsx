import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import { IoCloseOutline } from 'react-icons/io5'
import { t } from '../../sim/i18n.ts'
import { useLanguage } from '../i18n.ts'
import { getUiScale } from '../uiScale.ts'

export interface WalkDropCursorInfo {
  clientX: number
  clientY: number
  visible: boolean
  valid: boolean
  floorLabel: string
  floorZ: number
}

/** Iconic Google Maps Pegman SVG, tilted dynamically by horizontal drag velocity. */
export function PegmanSvg({ className }: { className?: string }): React.ReactElement {
  return (
    <svg className={className} viewBox="0 0 40 52" aria-hidden="true">
      {/* Subtle blue swoosh beside raised hand */}
      <path
        d="M31 7 C34 8, 35 12, 31 15 C30 13, 30 10, 31 7 Z"
        fill="#6ec6ff"
        opacity="0.88"
      />
      {/* Raised right waving arm */}
      <path
        d="M23 19 L23 8.5 C23 6.8 27 6.8 27 8.5 L27 22 Z"
        fill="#fbbc04"
        stroke="#222"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Left arm slightly out */}
      <path
        d="M14 21 L9.5 31.5 C8.8 33.1 11.7 34.4 12.6 32.8 L16 25.5 Z"
        fill="#fbbc04"
        stroke="#222"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Body + legs */}
      <path
        d="M14 20 L25 20 L25 43.5 C25 45 21.3 45 21.3 43.5 L21.3 35.5 L18.7 35.5 L18.7 43.5 C18.7 45 15 45 15 43.5 L15 26 Z"
        fill="#fbbc04"
        stroke="#222"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Right depth shading strip */}
      <path d="M23.2 21 L24.6 21 L24.6 43.5 L23.2 43.5 Z" fill="#df8f00" />
      {/* Orange-red collar V */}
      <path d="M16.2 20.5 L22.8 20.5 L19.5 27 Z" fill="#d94f26" />
      {/* Round head */}
      <circle cx="19.5" cy="13" r="6.2" fill="#fbbc04" stroke="#222" strokeWidth="1.5" />
    </svg>
  )
}

export interface WalkPegmanOverlayProps {
  cursor: WalkDropCursorInfo
  onCancel: () => void
}

/**
 * Google Maps-style Pegman drop-in overlay shown while placing the walk figure.
 * Renders the dangling velocity-tilted Pegman figure, dashed drop-target ring,
 * snapped floor badge, and a top drop instruction banner.
 */
export function WalkPegmanOverlay({ cursor, onCancel }: WalkPegmanOverlayProps): React.ReactElement {
  useLanguage()
  const [tilt, setTilt] = useState(0)
  const lastRef = useRef<{ x: number; t: number }>({ x: cursor.clientX, t: 0 })
  const rafRef = useRef(0)

  useEffect(() => {
    const now = performance.now()
    const dt = Math.max(8, now - (lastRef.current.t || now - 16))
    const dx = cursor.clientX - lastRef.current.x
    lastRef.current = { x: cursor.clientX, t: now }
    const targetTilt = Math.max(-24, Math.min(24, (dx / dt) * 14))
    setTilt((prev) => prev * 0.45 + targetTilt * 0.55)
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = requestAnimationFrame(() => {
      setTilt((prev) => (Math.abs(prev) < 0.4 ? 0 : prev * 0.5))
    })
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
    }
  }, [cursor.clientX, cursor.clientY])

  const scale = getUiScale() || 1
  const left = cursor.clientX / scale
  const top = cursor.clientY / scale

  return (
    <div className="walkDropOverlay" aria-live="polite">
      <div className="walkDropBanner" role="status">
        <PegmanSvg className="walkDropBannerIcon" />
        <span>{t('walk_drop_hint')}</span>
        <button
          type="button"
          className="walkDropCancelBtn"
          onClick={onCancel}
          aria-label={t('cancel')}
          title={t('cancel')}
        >
          <IoCloseOutline />
        </button>
      </div>
      {cursor.visible && (
        <div
          className={`walkPegmanCursor${cursor.valid ? ' valid' : ' invalid'}`}
          style={{ left: `${left}px`, top: `${top}px` }}
          aria-hidden="true"
        >
          <div className="walkPegmanRing" />
          <div className="walkPegmanBody" style={{ transform: `rotate(${tilt.toFixed(1)}deg)` }}>
            <PegmanSvg className="walkPegmanFigure" />
          </div>
          {cursor.valid && cursor.floorLabel && (
            <span className="walkPegmanBadge">
              {cursor.floorLabel} · {cursor.floorZ > 0 ? `+${cursor.floorZ}` : cursor.floorZ} m
            </span>
          )}
        </div>
      )}
    </div>
  )
}
