import type React from 'react'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { msg } from '../sim/i18n.ts'
import type { WalkHudState } from '../sim/walkMode.ts'
import { useStore } from '../app/store.ts'
import {
  WalkPegmanOverlay,
  WalkPegmanPlunge,
  type WalkDropBurstInfo,
  type WalkDropCursorInfo,
} from '../app/windows/WalkPegmanOverlay.tsx'
import { WalkViewShell } from '../app/windows/WalkViewShell.tsx'
import { stationBridge } from './stationBridge.ts'
import { parseWalkHostState, type WalkHostDropTarget, type WalkHostState } from './walkHostState.ts'

export { parseWalkHostState, type WalkHostDropTarget, type WalkHostState }

const DEFAULT_HUD: WalkHudState = {
  x: 0,
  y: 0,
  footZ: 0,
  floorZ: 0,
  floorLabel: '1F',
  transport: 'none',
  nearbyLift: null,
  nearbyDoor: null,
  activeLift: null,
}

export function UnityWalkView({ canvas }: { canvas: HTMLCanvasElement }): React.ReactElement | null {
  const walkPhase = useStore((s) => s.walkPhase)
  const walkDropDragging = useStore((s) => s.walkDropDragging)
  const activeZ = useStore((s) => s.activeZ)
  const snapshot = useSyncExternalStore(stationBridge.subscribe, stationBridge.getSnapshot)
  const hostState = useMemo(() => parseWalkHostState(snapshot.state.walk), [snapshot.state.walk])

  const [cursor, setCursor] = useState<WalkDropCursorInfo>({
    clientX: 0,
    clientY: 0,
    visible: false,
    valid: false,
    floorLabel: '',
    floorZ: 0,
  })
  const [dropBurst, setDropBurst] = useState<WalkDropBurstInfo | null>(null)
  const burstSeqRef = useRef(0)
  const lastHostPhaseRef = useRef<'off' | 'dropping' | 'walking'>('off')
  const keysRef = useRef<Set<string>>(new Set())
  const lastInputRef = useRef<{ fwd: number; right: number; sprint: boolean }>({ fwd: 0, right: 0, sprint: false })

  // Mirror host-initiated walk transitions (e.g. Esc pressed while Unity owns cursor lock,
  // or station switch ending walk mode cleanly in C#) back into the React store.
  useEffect(() => {
    if (!hostState) return
    const prevHostPhase = lastHostPhaseRef.current
    lastHostPhaseRef.current = hostState.phase
    if (prevHostPhase === hostState.phase) return

    const store = useStore.getState()
    if (hostState.phase === 'off' && store.walkPhase !== 'off') {
      if (store.walkPhase === 'walking') store.exitWalkMode(false)
      else store.cancelWalkDrop()
    } else if (hostState.phase === 'dropping' && store.walkPhase !== 'dropping') {
      store.beginWalkDrop(false)
    } else if (hostState.phase === 'walking' && store.walkPhase !== 'walking') {
      const hud = hostState.hud ?? DEFAULT_HUD
      store.enterWalkMode({ x: hud.x, y: hud.y, footZ: hud.footZ, yaw: 0 })
    }
  }, [hostState])

  // Keep Pegman cursor badge synchronized with host dropTarget
  useEffect(() => {
    if (walkPhase !== 'dropping') return
    const dt = hostState?.dropTarget ?? null
    setCursor((prev) => ({
      ...prev,
      valid: dt?.valid === true,
      floorLabel: dt?.floorLabel ?? '',
      floorZ: dt?.floorZ ?? activeZ,
    }))
  }, [walkPhase, hostState?.dropTarget, activeZ])

  const cancelDrop = useCallback(() => {
    stationBridge.send('walk.dropCancel', {})
    useStore.getState().cancelWalkDrop()
  }, [])

  const exitWalk = useCallback((relocate = false) => {
    keysRef.current.clear()
    lastInputRef.current = { fwd: 0, right: 0, sprint: false }
    stationBridge.send('walk.exit', { relocate })
    useStore.getState().exitWalkMode(relocate)
  }, [])

  // ------------------------------------------------------------------ Drop-in phase (Google Maps Pegman)
  useEffect(() => {
    if (walkPhase !== 'dropping') return

    stationBridge.send('walk.dropStart', {})

    let hoverRaf = 0
    let pendingPoint: { x: number; y: number; w: number; h: number } | null = null

    const flushHover = (): void => {
      hoverRaf = 0
      if (!pendingPoint) return
      const pt = pendingPoint
      pendingPoint = null
      stationBridge.send('walk.dropHover', {
        x: pt.x,
        y: pt.y,
        viewportWidth: pt.w,
        viewportHeight: pt.h,
      })
    }

    const sendHover = (clientX: number, clientY: number): boolean => {
      const rect = canvas.getBoundingClientRect()
      const w = Math.max(1, rect.width || canvas.clientWidth || window.innerWidth || 1280)
      const h = Math.max(1, rect.height || canvas.clientHeight || window.innerHeight || 720)
      const overCanvas =
        clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom
      setCursor((prev) => ({
        ...prev,
        clientX,
        clientY,
        visible: true,
        valid: overCanvas ? prev.valid : false,
        floorLabel: overCanvas ? prev.floorLabel : '',
      }))
      if (!overCanvas) {
        pendingPoint = { x: -1, y: -1, w, h }
      } else {
        pendingPoint = { x: clientX - rect.left, y: clientY - rect.top, w, h }
      }
      if (!hoverRaf) hoverRaf = requestAnimationFrame(flushHover)
      return overCanvas
    }

    const commitDrop = (clientX: number, clientY: number, fromDragRelease: boolean): void => {
      const rect = canvas.getBoundingClientRect()
      const w = Math.max(1, rect.width || canvas.clientWidth || window.innerWidth || 1280)
      const h = Math.max(1, rect.height || canvas.clientHeight || window.innerHeight || 720)
      const overCanvas =
        clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom
      if (!overCanvas) {
        if (fromDragRelease) cancelDrop()
        return
      }
      void stationBridge
        .request<{ accepted?: boolean; walk?: unknown }>('walk.dropCommit', {
          x: clientX - rect.left,
          y: clientY - rect.top,
          viewportWidth: w,
          viewportHeight: h,
        })
        .then((res) => {
          if (res?.accepted) {
            const parsed = parseWalkHostState(res.walk)
            const hud = parsed?.hud ?? DEFAULT_HUD
            const id = ++burstSeqRef.current
            setDropBurst({ id, clientX, clientY })
            window.setTimeout(() => {
              setDropBurst((prev) => (prev && prev.id === id ? null : prev))
            }, 420)
            lastHostPhaseRef.current = 'walking'
            useStore.getState().enterWalkMode({ x: hud.x, y: hud.y, footZ: hud.footZ, yaw: 0 })
          } else {
            useStore.getState().setNotice(msg('walk_drop_invalid'))
            if (fromDragRelease) cancelDrop()
          }
        })
        .catch(() => {
          if (fromDragRelease) cancelDrop()
        })
    }

    const onDragStart = (event: Event): void => {
      const detail = (event as CustomEvent<{ clientX: number; clientY: number }>).detail
      if (detail) sendHover(detail.clientX, detail.clientY)
    }

    let leftDownAt: { x: number; y: number } | null = null

    const onPointerMove = (e: PointerEvent): void => {
      sendHover(e.clientX, e.clientY)
    }

    const onPointerDown = (e: PointerEvent): void => {
      if (e.button === 2) {
        if ((e.target as HTMLElement | null)?.closest('.walkDropBanner')) return
        return
      }
      if (e.button !== 0) return
      if (e.target !== canvas) return
      leftDownAt = { x: e.clientX, y: e.clientY }
    }

    const onPointerUp = (e: PointerEvent): void => {
      if (e.button !== 0) return
      if ((e.target as HTMLElement | null)?.closest('.walkDropBanner')) {
        leftDownAt = null
        return
      }
      if (walkDropDragging) {
        commitDrop(e.clientX, e.clientY, true)
        return
      }
      if (!leftDownAt) return
      const moved = Math.hypot(e.clientX - leftDownAt.x, e.clientY - leftDownAt.y)
      leftDownAt = null
      if (moved > 8) return
      commitDrop(e.clientX, e.clientY, false)
    }

    const onContextMenu = (e: MouseEvent): void => {
      e.preventDefault()
    }

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        cancelDrop()
      }
    }

    window.addEventListener('metro:walk-drag-start', onDragStart)
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('pointerup', onPointerUp, true)
    window.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      if (hoverRaf) cancelAnimationFrame(hoverRaf)
      window.removeEventListener('metro:walk-drag-start', onDragStart)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('pointerup', onPointerUp, true)
      window.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('keydown', onKeyDown, true)
      setCursor((prev) => (prev.visible ? { ...prev, visible: false } : prev))
      if (useStore.getState().walkPhase === 'off') {
        stationBridge.send('walk.dropCancel', {})
      }
    }
  }, [walkPhase, walkDropDragging, canvas, cancelDrop])

  // ------------------------------------------------------------------ Walking phase (unlocked UI + fallback controls)
  useEffect(() => {
    if (walkPhase !== 'walking') return

    keysRef.current.clear()
    lastInputRef.current = { fwd: 0, right: 0, sprint: false }

    const syncInput = (): void => {
      const keys = keysRef.current
      const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0)
      const right = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0)
      const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight')
      const prev = lastInputRef.current
      if (prev.fwd === fwd && prev.right === right && prev.sprint === sprint) return
      lastInputRef.current = { fwd, right, sprint }
      stationBridge.send('walk.input', { forward: fwd, right, sprint })
    }

    const onKeyDown = (e: KeyboardEvent): void => {
      if ((e.code === 'Space' || e.key === ' ') && !e.repeat) {
        e.preventDefault()
        e.stopImmediatePropagation()
        const st = useStore.getState()
        st.setPlaying(!st.playing)
        return
      }
      const activeLift = hostState?.hud?.activeLift
      if (activeLift?.phase === 'selecting') {
        if (e.code === 'Escape' || e.key === 'Escape') {
          e.preventDefault()
          e.stopImmediatePropagation()
          stationBridge.send('walk.liftCancel', {})
          return
        }
        if (e.code === 'KeyW' || e.code === 'ArrowUp' || e.code === 'KeyA' || e.code === 'ArrowLeft') {
          e.preventDefault()
          e.stopImmediatePropagation()
          stationBridge.send('walk.liftStep', { delta: 1 })
          return
        }
        if (e.code === 'KeyS' || e.code === 'ArrowDown' || e.code === 'KeyD' || e.code === 'ArrowRight') {
          e.preventDefault()
          e.stopImmediatePropagation()
          stationBridge.send('walk.liftStep', { delta: -1 })
          return
        }
        if (!e.repeat && (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'KeyE')) {
          e.preventDefault()
          e.stopImmediatePropagation()
          stationBridge.send('walk.liftConfirm', {})
          return
        }
        if (!e.repeat && e.code.startsWith('Digit')) {
          const digit = Number(e.code.slice(5))
          if (digit >= 1 && digit <= 9) {
            const topDown = [...activeLift.levels].reverse()
            const chosen = topDown[digit - 1]
            if (chosen) {
              e.preventDefault()
              e.stopImmediatePropagation()
              stationBridge.send('walk.liftFloor', { levelIndex: chosen.index })
              return
            }
          }
        }
        return
      }
      if (e.code === 'Escape' || e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        exitWalk(false)
        return
      }
      if (e.code === 'KeyE' && !e.repeat) {
        e.preventDefault()
        e.stopImmediatePropagation()
        stationBridge.send('walk.interact', {})
        return
      }
      if (!e.repeat && e.code.startsWith('Digit')) {
        if (activeLift && activeLift.levels.length > 0) {
          const digit = Number(e.code.slice(5))
          if (digit >= 1 && digit <= 9) {
            const topDown = [...activeLift.levels].reverse()
            const chosen = topDown[digit - 1]
            if (chosen) {
              e.preventDefault()
              e.stopImmediatePropagation()
              stationBridge.send('walk.liftFloor', { levelIndex: chosen.index })
              return
            }
          }
        }
      }
      if (
        e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD' ||
        e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight' ||
        e.code === 'ShiftLeft' || e.code === 'ShiftRight'
      ) {
        e.preventDefault()
        e.stopImmediatePropagation()
        keysRef.current.add(e.code)
        syncInput()
      }
    }

    const onKeyUp = (e: KeyboardEvent): void => {
      if (keysRef.current.delete(e.code)) {
        syncInput()
      }
    }

    const onBlur = (): void => {
      keysRef.current.clear()
      syncInput()
    }

    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [walkPhase, exitWalk, hostState?.hud?.activeLift])

  if (walkPhase === 'dropping') {
    return <WalkPegmanOverlay cursor={cursor} onCancel={cancelDrop} />
  }

  if (walkPhase === 'walking') {
    const hud = hostState?.hud ?? DEFAULT_HUD
    return (
      <>
        <WalkViewShell
          hud={hud}
          freeCursor={hostState?.cursorLocked === false}
          unityHost
          onClose={() => exitWalk(false)}
          onRelocate={() => exitWalk(true)}
          onInteractElevator={() => { stationBridge.send('walk.interact', {}) }}
          onSelectLiftFloor={(levelIndex) => { stationBridge.send('walk.liftFloor', { levelIndex }) }}
          onHoverLiftFloor={(levelIndex) => { stationBridge.send('walk.liftHover', { levelIndex }) }}
          onCancelLift={() => { stationBridge.send('walk.liftCancel', {}) }}
        />
        {dropBurst && <WalkPegmanPlunge burst={dropBurst} />}
      </>
    )
  }

  return null
}
