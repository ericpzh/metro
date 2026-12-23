import type React from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toData } from '../../build/model.ts'
import type { SceneRenderer } from '../../render/scene.ts'
import { msg } from '../../sim/i18n.ts'
import {
  WALK_EYE_HEIGHT,
  WalkSession,
  buildWalkWorld,
  validateWalkDrop,
  walkableDropHighlightCells,
  type WalkDropTarget,
  type WalkHudState,
} from '../../sim/walkMode.ts'
import { useStore } from '../store.ts'
import {
  WalkPegmanOverlay,
  WalkPegmanPlunge,
  type WalkDropBurstInfo,
  type WalkDropCursorInfo,
} from './WalkPegmanOverlay.tsx'
import { WalkViewShell } from './WalkViewShell.tsx'

function hudFingerprint(h: WalkHudState): string {
  const liftKey = h.activeLift
    ? `a:${h.activeLift.id}:${h.activeLift.phase}:${h.activeLift.inside ? 1 : 0}:${h.activeLift.currentLevelIndex}:${h.activeLift.targetLevelIndex}:${h.activeLift.dir}`
    : h.nearbyLift
      ? `n:${h.nearbyLift.id}:${h.nearbyLift.currentLevelIndex}`
      : 'none'
  return `${h.floorLabel}|${h.floorZ}|${h.transport}|${liftKey}`
}

export function WalkModeOverlay({
  sceneRef,
  canvasRef,
}: {
  sceneRef: React.RefObject<SceneRenderer | null>
  canvasRef: React.RefObject<HTMLCanvasElement | null>
}): React.ReactElement | null {
  const walkPhase = useStore((s) => s.walkPhase)
  const walkDropDragging = useStore((s) => s.walkDropDragging)
  const walkSpawn = useStore((s) => s.walkSpawn)
  const activeZ = useStore((s) => s.activeZ)
  const station = useStore((s) => s.station)
  const version = useStore((s) => s.version)

  const world = useMemo(
    () => (walkPhase === 'off' ? null : buildWalkWorld(toData(station))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [walkPhase !== 'off', station, version],
  )

  const [cursor, setCursor] = useState<WalkDropCursorInfo>({
    clientX: 0,
    clientY: 0,
    visible: false,
    valid: false,
    floorLabel: '',
    floorZ: 0,
  })
  const lastTargetRef = useRef<(WalkDropTarget & { yaw: number }) | null>(null)
  const sessionRef = useRef<WalkSession | null>(null)
  const [hud, setHud] = useState<WalkHudState | null>(null)
  const [dropBurst, setDropBurst] = useState<WalkDropBurstInfo | null>(null)
  const burstSeqRef = useRef(0)
  const lastHudKeyRef = useRef('')
  const [altHeld, setAltHeld] = useState(false)
  const altHeldRef = useRef(false)
  const intentionalUnlockRef = useRef(false)
  const wasLockedRef = useRef(false)
  const keysRef = useRef<Set<string>>(new Set())

  const requestLock = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || typeof canvas.requestPointerLock !== 'function') return
    try {
      const promise = canvas.requestPointerLock() as unknown as Promise<void> | undefined
      promise?.catch?.(() => {})
    } catch {
      /* ignore pointer lock errors in restricted contexts */
    }
  }, [canvasRef])

  const exitWalk = useCallback((relocate = false) => {
    intentionalUnlockRef.current = true
    altHeldRef.current = false
    setAltHeld(false)
    if (document.pointerLockElement) {
      try { document.exitPointerLock() } catch { /* ignore */ }
    }
    wasLockedRef.current = false
    keysRef.current.clear()
    sessionRef.current = null
    sceneRef.current?.endWalkMode(relocate)
    useStore.getState().exitWalkMode(relocate)
  }, [sceneRef])

  // ------------------------------------------------------------------ Drop-in phase (Google Maps Pegman)
  useEffect(() => {
    const scene = sceneRef.current
    if (walkPhase !== 'dropping' || !world || !scene) {
      scene?.setWalkDropRing(null)
      scene?.setWalkDropHighlight(null)
      lastTargetRef.current = null
      return
    }
    // Clear any leftover tool hover ghosts when picking up Pegman
    scene.setCursor(null)
    scene.setHoverHighlight(null)
    scene.setModulePreview(null)
    scene.setWalkDropHighlight(walkableDropHighlightCells(world, activeZ))

    const updateAim = (clientX: number, clientY: number): (WalkDropTarget & { yaw: number }) | null => {
      const canvas = canvasRef.current
      if (!canvas) return null
      const rect = canvas.getBoundingClientRect()
      const overCanvas =
        clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom
      if (!overCanvas) {
        scene.setWalkDropRing(null)
        lastTargetRef.current = null
        setCursor({ clientX, clientY, visible: true, valid: false, floorLabel: '', floorZ: activeZ })
        return null
      }
      const picked = scene.pickWalkPoint(clientX, clientY, useStore.getState().activeZ)
      if (!picked) {
        scene.setWalkDropRing(null)
        lastTargetRef.current = null
        setCursor({ clientX, clientY, visible: true, valid: false, floorLabel: '', floorZ: activeZ })
        return null
      }
      const validated = validateWalkDrop(world, picked.x, picked.y, picked.z)
      const full = { ...validated, yaw: picked.yaw }
      lastTargetRef.current = full
      scene.setWalkDropRing({ x: validated.x, y: validated.y, z: validated.footZ, valid: validated.valid })
      setCursor({
        clientX,
        clientY,
        visible: true,
        valid: validated.valid,
        floorLabel: validated.floorLabel,
        floorZ: validated.floorZ,
      })
      return full
    }

    const commitDrop = (clientX: number, clientY: number, fromDragRelease: boolean): void => {
      const canvas = canvasRef.current
      if (!canvas) return
      const rect = canvas.getBoundingClientRect()
      const overCanvas =
        clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom
      if (!overCanvas) {
        if (fromDragRelease) useStore.getState().cancelWalkDrop()
        return
      }
      const target = updateAim(clientX, clientY) ?? lastTargetRef.current
      if (!target || !target.valid) {
        useStore.getState().setNotice(msg('walk_drop_invalid'))
        if (fromDragRelease) useStore.getState().cancelWalkDrop()
        return
      }
      scene.setWalkDropRing(null)
      scene.setWalkDropHighlight(null)
      const id = ++burstSeqRef.current
      setDropBurst({ id, clientX, clientY })
      window.setTimeout(() => {
        setDropBurst((prev) => (prev && prev.id === id ? null : prev))
      }, 420)
      useStore.getState().enterWalkMode({ x: target.x, y: target.y, footZ: target.footZ, yaw: target.yaw })
      requestLock()
    }

    const onDragStart = (event: Event): void => {
      const detail = (event as CustomEvent<{ clientX: number; clientY: number }>).detail
      if (detail) updateAim(detail.clientX, detail.clientY)
    }
    const onPointerMove = (e: PointerEvent): void => {
      updateAim(e.clientX, e.clientY)
    }
    const onPointerUp = (e: PointerEvent): void => {
      if (!useStore.getState().walkDropDragging || e.button !== 0) return
      commitDrop(e.clientX, e.clientY, true)
    }
    const onPointerDown = (e: PointerEvent): void => {
      if (useStore.getState().walkDropDragging) return
      if (e.button === 2) {
        e.preventDefault()
        useStore.getState().cancelWalkDrop()
        return
      }
      if (e.button !== 0) return
      if (e.target !== canvasRef.current) return
      e.preventDefault()
      e.stopPropagation()
      commitDrop(e.clientX, e.clientY, false)
    }
    const onContextMenu = (e: MouseEvent): void => {
      e.preventDefault()
      useStore.getState().cancelWalkDrop()
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        useStore.getState().cancelWalkDrop()
      }
    }

    window.addEventListener('metro:walk-drag-start', onDragStart)
    window.addEventListener('pointermove', onPointerMove, true)
    window.addEventListener('pointerup', onPointerUp, true)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('contextmenu', onContextMenu, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('metro:walk-drag-start', onDragStart)
      window.removeEventListener('pointermove', onPointerMove, true)
      window.removeEventListener('pointerup', onPointerUp, true)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('contextmenu', onContextMenu, true)
      window.removeEventListener('keydown', onKeyDown, true)
      scene.setWalkDropRing(null)
      scene.setWalkDropHighlight(null)
    }
  }, [walkPhase, walkDropDragging, world, activeZ, sceneRef, canvasRef, requestLock])

  // ------------------------------------------------------------------ First-person walking phase
  useEffect(() => {
    const scene = sceneRef.current
    const canvas = canvasRef.current
    if (walkPhase !== 'walking' || !world || !walkSpawn || !scene || !canvas) {
      sessionRef.current = null
      setHud(null)
      return
    }

    const session = new WalkSession(world, walkSpawn.x, walkSpawn.y, walkSpawn.footZ, walkSpawn.yaw ?? 0, 0)
    sessionRef.current = session
    const initialHud = session.hudState()
    lastHudKeyRef.current = hudFingerprint(initialHud)
    setHud(initialHud)
    intentionalUnlockRef.current = false
    altHeldRef.current = false
    setAltHeld(false)
    wasLockedRef.current = document.pointerLockElement === canvas
    document.body.classList.add('walkLookCursor')

    scene.beginWalkMode(walkSpawn.x, walkSpawn.y, walkSpawn.footZ + WALK_EYE_HEIGHT, walkSpawn.yaw ?? 0)
    scene.onWalkTick = (dt: number) => {
      const keys = keysRef.current
      const forward = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0)
      const right = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0)
      const sprint = keys.has('shift')
      const playing = useStore.getState().playing
      session.step(dt, { forward, right, sprint, playing })
      const [ex, ey, ez] = session.eyePosition()
      scene.setWalkPose(ex, ey, ez, session.yaw, session.pitch, dt)
      scene.setWalkLiftOverride(session.liftOverride())
      const nextHud = session.hudState()
      const fp = hudFingerprint(nextHud)
      if (fp !== lastHudKeyRef.current) {
        lastHudKeyRef.current = fp
        setHud(nextHud)
      }
    }

    let lastFreeMouse: { x: number; y: number } | null = null

    const setFreeMouseMode = (free: boolean): void => {
      altHeldRef.current = free
      setAltHeld(free)
      lastFreeMouse = null
      document.body.classList.toggle('walkLookCursor', !free)
      if (free) {
        if (document.pointerLockElement === canvas) {
          intentionalUnlockRef.current = true
          try { document.exitPointerLock() } catch { /* ignore */ }
        }
      } else {
        // Blur any button clicked while Alt was held so Space never re-clicks it
        if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
          document.activeElement.blur()
        }
        requestLock()
      }
    }

    const onPointerLockChange = (): void => {
      const locked = document.pointerLockElement === canvas
      if (locked) {
        wasLockedRef.current = true
        intentionalUnlockRef.current = false
        lastFreeMouse = null
        return
      }
      // Browser consumes Esc to exit Pointer Lock without firing keydown('Escape').
      // If lock dropped while focused without holding Alt, exit Walk Mode immediately.
      const wasLocked = wasLockedRef.current
      wasLockedRef.current = false
      if (wasLocked && !intentionalUnlockRef.current && !altHeldRef.current && document.hasFocus() && document.visibilityState === 'visible') {
        exitWalk(false)
      }
      intentionalUnlockRef.current = false
    }

    const onMouseMove = (e: MouseEvent): void => {
      if (document.pointerLockElement === canvas) {
        session.lookBy(e.movementX, e.movementY)
        lastFreeMouse = null
        return
      }
      if (altHeldRef.current) {
        lastFreeMouse = null
        return
      }
      // Seamless fallback while browser pointer-lock cooldown clears after releasing Alt
      if (lastFreeMouse !== null) {
        const dx = e.clientX - lastFreeMouse.x
        const dy = e.clientY - lastFreeMouse.y
        if (Math.hypot(dx, dy) < 240) {
          session.lookBy(dx, dy)
        }
      }
      lastFreeMouse = { x: e.clientX, y: e.clientY }
    }

    const onCanvasPointerDown = (e: PointerEvent): void => {
      if (altHeldRef.current) return
      if (document.pointerLockElement !== canvas) {
        requestLock()
      }
      if (e.button === 2) {
        e.preventDefault()
      }
    }

    const onKey = (e: KeyboardEvent): void => {
      if (document.body.dataset.metroBenchmarkLocked === 'true') return
      const key = e.key.toLowerCase()
      const isAlt = key === 'alt' || e.code === 'AltLeft' || e.code === 'AltRight'
      if (isAlt) {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (e.type === 'keydown' && !altHeldRef.current) {
          setFreeMouseMode(true)
        } else if (e.type === 'keyup' && altHeldRef.current) {
          setFreeMouseMode(false)
        }
        return
      }
      if (e.type === 'keydown' && e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        exitWalk(false)
        return
      }
      if (e.type === 'keydown' && !e.repeat && (e.code === 'Space' || e.key === ' ')) {
        e.preventDefault()
        e.stopImmediatePropagation()
        const st = useStore.getState()
        st.setPlaying(!st.playing)
        return
      }
      if (['w', 'a', 's', 'd', 'shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
        if (e.type === 'keyup') {
          keysRef.current.delete(key)
        } else if (!e.ctrlKey && !e.metaKey) {
          e.preventDefault()
          keysRef.current.add(key)
          if (!altHeldRef.current && document.pointerLockElement !== canvas) {
            requestLock()
          }
        }
        e.stopImmediatePropagation()
        return
      }
      if (e.type === 'keydown' && !e.repeat && !e.ctrlKey && !e.metaKey) {
        if (key === 'e') {
          e.preventDefault()
          session.interactElevator()
          e.stopImmediatePropagation()
          return
        }
        // Number keys 1..9 pick displayed elevator floor (top-to-bottom order)
        if (key >= '1' && key <= '9') {
          const curHud = session.hudState()
          if (curHud.activeLift) {
            const displayIdx = Number(key) - 1
            const reversed = [...curHud.activeLift.levels].reverse()
            const chosen = reversed[displayIdx]
            if (chosen) {
              e.preventDefault()
              session.selectLiftFloor(chosen.index)
              e.stopImmediatePropagation()
              return
            }
          }
        }
      }
      // Keep editor shortcuts out of walk mode
      e.stopImmediatePropagation()
    }

    const onBlur = (): void => {
      keysRef.current.clear()
      lastFreeMouse = null
      if (altHeldRef.current) {
        altHeldRef.current = false
        setAltHeld(false)
      }
      document.body.classList.remove('walkLookCursor')
    }

    const onFocus = (): void => {
      if (!altHeldRef.current) {
        document.body.classList.add('walkLookCursor')
      }
    }

    document.addEventListener('pointerlockchange', onPointerLockChange)
    window.addEventListener('mousemove', onMouseMove)
    canvas.addEventListener('pointerdown', onCanvasPointerDown)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKey, true)
    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', onFocus)

    return () => {
      document.removeEventListener('pointerlockchange', onPointerLockChange)
      window.removeEventListener('mousemove', onMouseMove)
      canvas.removeEventListener('pointerdown', onCanvasPointerDown)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKey, true)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', onFocus)
      document.body.classList.remove('walkLookCursor')
      keysRef.current.clear()
      scene.endWalkMode()
      sessionRef.current = null
    }
  }, [walkPhase, world, walkSpawn, sceneRef, canvasRef, exitWalk, requestLock])

  if (walkPhase === 'dropping') {
    return <WalkPegmanOverlay cursor={cursor} onCancel={() => useStore.getState().cancelWalkDrop()} />
  }

  if (walkPhase === 'walking' && hud) {
    return (
      <>
        <WalkViewShell
          hud={hud}
          freeCursor={altHeld}
          onClose={() => exitWalk(false)}
          onRelocate={() => exitWalk(true)}
          onInteractElevator={() => { sessionRef.current?.interactElevator() }}
          onSelectLiftFloor={(idx) => { sessionRef.current?.selectLiftFloor(idx) }}
        />
        {dropBurst && <WalkPegmanPlunge burst={dropBurst} />}
      </>
    )
  }

  return null
}
