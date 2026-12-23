import type React from 'react'
import { useEffect, useRef } from 'react'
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

export interface WalkDropBurstInfo {
  id: number
  clientX: number
  clientY: number
}

/**
 * Iconic Google Maps Pegman SVG with optional articulated limb refs
 * so drag physics can animate dangling legs and waving arm at 60 fps.
 */
export function PegmanSvg({
  className,
  leftLegRef,
  rightLegRef,
  waveArmRef,
  leftArmRef,
  swooshRef,
}: {
  className?: string
  leftLegRef?: React.RefObject<SVGGElement | null>
  rightLegRef?: React.RefObject<SVGGElement | null>
  waveArmRef?: React.RefObject<SVGGElement | null>
  leftArmRef?: React.RefObject<SVGGElement | null>
  swooshRef?: React.RefObject<SVGPathElement | null>
}): React.ReactElement {
  return (
    <svg className={className} viewBox="0 0 40 52" aria-hidden="true">
      {/* Subtle blue motion swoosh beside raised hand */}
      <path
        ref={swooshRef}
        d="M31 7 C34.5 8, 35.5 12.5, 31 15.5 C29.8 13.2, 29.8 10, 31 7 Z"
        fill="#6ec6ff"
        opacity="0.88"
        style={{ transformOrigin: '31px 11px' }}
      />
      {/* Raised right waving arm (pivots from right shoulder) */}
      <g ref={waveArmRef} style={{ transformOrigin: '25px 20px' }}>
        <path
          d="M23 19 L23 8.5 C23 6.8 27 6.8 27 8.5 L27 22 Z"
          fill="#fbbc04"
          stroke="#222"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </g>
      {/* Left arm slightly out (pivots from left shoulder) */}
      <g ref={leftArmRef} style={{ transformOrigin: '14.5px 22px' }}>
        <path
          d="M14 21 L9.5 31.5 C8.8 33.1 11.7 34.4 12.6 32.8 L16 25.5 Z"
          fill="#fbbc04"
          stroke="#222"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </g>
      {/* Left dangling leg */}
      <g ref={leftLegRef} style={{ transformOrigin: '16.8px 33px' }}>
        <path
          d="M15 32.5 L18.7 32.5 L18.7 43.5 C18.7 45 15 45 15 43.5 Z"
          fill="#fbbc04"
          stroke="#222"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </g>
      {/* Right dangling leg */}
      <g ref={rightLegRef} style={{ transformOrigin: '23.1px 33px' }}>
        <path
          d="M21.3 32.5 L25 32.5 L25 43.5 C25 45 21.3 45 21.3 43.5 Z"
          fill="#fbbc04"
          stroke="#222"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M23.3 33 L24.5 33 L24.5 43.3 L23.3 43.3 Z" fill="#df8f00" />
      </g>
      {/* Torso */}
      <path
        d="M14 20 L25 20 L25 35.2 L15 35.2 L15 26 Z"
        fill="#fbbc04"
        stroke="#222"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Right depth shading strip on torso */}
      <path d="M23.2 21 L24.6 21 L24.6 34.5 L23.2 34.5 Z" fill="#df8f00" />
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
 * Runs a 60 fps damped spring-pendulum physics loop directly on DOM refs so Pegman
 * hangs from his collar, swings smoothly with drag inertia, kicks his dangling legs,
 * waves his hand, and dips eagerly toward valid landing rings.
 */
export function WalkPegmanOverlay({ cursor, onCancel }: WalkPegmanOverlayProps): React.ReactElement {
  useLanguage()
  const targetPosRef = useRef({ x: cursor.clientX, y: cursor.clientY, valid: cursor.valid })
  targetPosRef.current = { x: cursor.clientX, y: cursor.clientY, valid: cursor.valid }

  const bodyRef = useRef<HTMLDivElement>(null)
  const shadowRef = useRef<HTMLDivElement>(null)
  const leftLegRef = useRef<SVGGElement>(null)
  const rightLegRef = useRef<SVGGElement>(null)
  const waveArmRef = useRef<SVGGElement>(null)
  const leftArmRef = useRef<SVGGElement>(null)
  const swooshRef = useRef<SVGPathElement>(null)

  useEffect(() => {
    let raf = 0
    let lastT = performance.now()
    let prevX = targetPosRef.current.x
    let prevY = targetPosRef.current.y
    let smoothVx = 0
    let smoothSpeed = 0
    let angle = 0
    let angVel = 0
    let liftY = -8
    let legPhase = 0
    let time = 0

    const tick = (now: number): void => {
      raf = requestAnimationFrame(tick)
      const dt = Math.min(0.033, Math.max(0.004, (now - lastT) / 1000))
      lastT = now
      time += dt

      const { x, y, valid } = targetPosRef.current
      const instVx = (x - prevX) / dt
      const instVy = (y - prevY) / dt
      prevX = x
      prevY = y

      // Smooth velocity so high-DPI mouse bursts feed naturally into the pendulum
      const velAlpha = 1 - Math.exp(-dt * 18)
      smoothVx += (instVx - smoothVx) * velAlpha
      const instSpeed = Math.hypot(instVx, instVy)
      smoothSpeed += (instSpeed - smoothSpeed) * (1 - Math.exp(-dt * 12))

      // Hanging from top collar: moving right (+vx) swings feet left (+clockwise deg)
      const targetAngle = Math.max(-36, Math.min(36, smoothVx * 0.032))
      const stiffness = 155
      const damping = 10.5
      const torque = (targetAngle - angle) * stiffness - angVel * damping
      angVel += torque * dt
      angle += angVel * dt

      // Dip eagerly closer to the target ring when hovering a valid walkable surface
      const speedLift = Math.min(9, smoothSpeed * 0.006)
      const targetLift = (valid ? 4 : -6) - speedLift + Math.sin(time * 4.2) * (valid ? 1.4 : 2.2)
      liftY += (targetLift - liftY) * (1 - Math.exp(-dt * 14))

      const energy = Math.min(1, Math.abs(angVel) / 145 + Math.abs(angle) / 28 + smoothSpeed / 1200)
      legPhase += dt * (6.5 + energy * 11)

      if (bodyRef.current) {
        const stretch = 1 + Math.min(0.08, energy * 0.06)
        const squash = 1 / Math.sqrt(stretch)
        bodyRef.current.style.transform =
          `translate3d(0, ${liftY.toFixed(1)}px, 0) rotate(${angle.toFixed(2)}deg) scale(${squash.toFixed(3)}, ${stretch.toFixed(3)})`
      }
      if (shadowRef.current) {
        const s = valid ? 1.05 - Math.min(0.25, speedLift * 0.022) : 0.72
        const op = valid ? 0.48 : 0.24
        shadowRef.current.style.transform = `translate(-50%, -50%) scale(${s.toFixed(3)})`
        shadowRef.current.style.opacity = op.toFixed(2)
      }
      if (leftLegRef.current && rightLegRef.current) {
        const kick = Math.sin(legPhase) * (3 + energy * 18)
        const lag = angle * 0.28
        leftLegRef.current.style.transform = `rotate(${(kick + lag).toFixed(1)}deg)`
        rightLegRef.current.style.transform = `rotate(${(-kick + lag).toFixed(1)}deg)`
      }
      if (waveArmRef.current) {
        const wave = Math.sin(time * 7.8) * (5 + energy * 11) - angle * 0.18
        waveArmRef.current.style.transform = `rotate(${wave.toFixed(1)}deg)`
      }
      if (leftArmRef.current) {
        const sway = Math.cos(legPhase * 0.8) * (4 + energy * 14) + angle * 0.3
        leftArmRef.current.style.transform = `rotate(${sway.toFixed(1)}deg)`
      }
      if (swooshRef.current) {
        const pulse = 0.72 + 0.28 * Math.sin(time * 8.5)
        const sc = 0.92 + 0.14 * Math.sin(time * 8.5)
        swooshRef.current.style.opacity = pulse.toFixed(2)
        swooshRef.current.style.transform = `scale(${sc.toFixed(3)})`
      }
    }

    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf) }
  }, [])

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
          <div className="walkPegmanRipple" />
          <div className="walkPegmanRing" />
          <div className="walkPegmanShadow" ref={shadowRef} />
          <div className="walkPegmanBody" ref={bodyRef}>
            <PegmanSvg
              className="walkPegmanFigure"
              leftLegRef={leftLegRef}
              rightLegRef={rightLegRef}
              waveArmRef={waveArmRef}
              leftArmRef={leftArmRef}
              swooshRef={swooshRef}
            />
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

/**
 * Brief (~360 ms) Google Maps drop-in plunge & shockwave burst played at the exact
 * drop coordinate as the 3D camera simultaneously dives down to eye level.
 */
export function WalkPegmanPlunge({ burst }: { burst: WalkDropBurstInfo }): React.ReactElement {
  const scale = getUiScale() || 1
  const left = burst.clientX / scale
  const top = burst.clientY / scale
  return (
    <div className="walkDropOverlay" aria-hidden="true">
      <div
        key={burst.id}
        className="walkPegmanPlunge"
        style={{ left: `${left}px`, top: `${top}px` }}
      >
        <div className="walkDropShockwave" />
        <div className="walkDropShockwave walkDropShockwaveInner" />
        <div className="walkPegmanPlungeBody">
          <PegmanSvg className="walkPegmanFigure" />
        </div>
      </div>
    </div>
  )
}
