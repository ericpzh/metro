import { Slider } from './Slider.tsx'
import { stationDirections } from '../sim/buildDirections.ts'
import { LuChevronLeft, LuChevronRight, LuRotateCcw, LuMoveUpRight } from 'react-icons/lu'
import { useStationHost } from './windows/StationHost.tsx'
import { beginPointerDrag } from './pointerDrag.ts'
import { CollapseButton } from './windows/shared/CollapseButton.tsx'
import { translate, t } from '../sim/i18n.ts'
import type { MessageKey } from '../sim/i18n.ts'
import { useLanguage } from './i18n.ts'
// The view cube: a small, stylised orientation widget in the corner of the
// stage. A face click snaps the camera to that projection, a corner click drops
// into an isometric from that corner, and dragging the cube orbits. It only ever
// moves the camera: the level slicing (显示其他层 / 隐藏天花板) is the player's
// own setting, so a face or corner click leaves it exactly as it was. The
// vertical depth rail beside it mirrors the Q/E layer step and names the level
// you are standing on. Three more camera moves sit on the widget itself: the ⌂
// button (回到默认视角, also Ctrl+H, `app/viewHome.ts`), the 透视/正交 button
// under it — the projection toggle the face and corner clicks set implicitly —
// and the pair of arrows under that — the vertical pan the Ctrl+Q / Ctrl+E keys
// hold, which the arrows hold too for as long as the pointer is down, under the
// same held token (`SceneSystem.ts` `PAN_UP` / `PAN_DOWN`), so button and key
// cannot drift apart.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PiVectorThreeDuotone } from 'react-icons/pi'
import * as THREE from 'three'
import { FOV_MAX_DEG, FOV_MIN_DEG, type SceneRenderer } from '../render/scene.ts'
import { useStore } from './store.ts'
import { STOREY_HEIGHT } from '../sim/constants.ts'
import {
  DEFAULT_FLOORS,
  defaultFloorZ,
  exactFloorLabel,
  FLOOR_MAX_Z,
  FLOOR_MIN_Z,
  floorHeightAt,
  floorsEqual,
  moveFloorWithPush,
  type FloorDef,
} from '../sim/floors.ts'
import { createThreeViewCubeAdapter, cubeViewEqual, DEFAULT_CUBE_VIEW } from './ViewCubeAdapter.ts'
import type { CubeVector, CubeViewState, ViewCubeAdapter } from './ViewCubeAdapter.ts'

/** Cube half-extent in world units; the cube spans -HALF..HALF on each axis. */
const HALF = 0.5
/** Screen pixels per world unit of the projected cube. */
const SCALE = 54
/** Half the SVG view box — big enough for the corner/edge handles to stick out. */
const VIEW = 72
const GIZMO = { x: -54, y: 52, len: 17 }

type Axis = 'x' | 'y' | 'z'
interface FaceDef {
  key: string
  axis: Axis
  sgn: number
  dir: [number, number, number]
  label: MessageKey
}

const FACES: FaceDef[] = [
  { key: 'top', axis: 'z', sgn: 1, dir: [0, 0, 1], label: 'top' },
  { key: 'bottom', axis: 'z', sgn: -1, dir: [0, 0, -1], label: 'bottom' },
  { key: 'e', axis: 'x', sgn: 1, dir: [1, 0, 0], label: 'compass_east' },
  { key: 'w', axis: 'x', sgn: -1, dir: [-1, 0, 0], label: 'compass_west' },
  { key: 'n', axis: 'y', sgn: 1, dir: [0, 1, 0], label: 'compass_north' },
  { key: 's', axis: 'y', sgn: -1, dir: [0, -1, 0], label: 'compass_south' },
]

const AXIS_OF: Record<Axis, number> = { x: 0, y: 1, z: 2 }
/** Face key for an axis index and sign: x → e/w, y → n/s, z → top/bottom. */
const AXIS_FACE: Array<[string, string]> = [
  ['w', 'e'],
  ['s', 'n'],
  ['bottom', 'top'],
]

function faceKeyFor(axisIndex: number, sgn: number): string {
  return AXIS_FACE[axisIndex][sgn > 0 ? 1 : 0]
}

const VERTICES: Array<[number, number, number]> = []
for (let i = 0; i < 8; i++) {
  VERTICES.push([(i & 1 ? 1 : -1) * HALF, (i & 2 ? 1 : -1) * HALF, (i & 4 ? 1 : -1) * HALF])
}

/** The twelve edges: vertex pairs that differ on exactly one axis. */
const EDGES: Array<[number, number]> = []
for (let i = 0; i < 8; i++) {
  for (let j = i + 1; j < 8; j++) {
    const a = VERTICES[i]
    const b = VERTICES[j]
    const diff = (a[0] !== b[0] ? 1 : 0) + (a[1] !== b[1] ? 1 : 0) + (a[2] !== b[2] ? 1 : 0)
    if (diff === 1) EDGES.push([i, j])
  }
}

/** Which edges meet at each corner, by edge index. */
const CORNER_EDGES: number[][] = Array.from({ length: 8 }, () => [])
EDGES.forEach(([a, b], i) => {
  CORNER_EDGES[a].push(i)
  CORNER_EDGES[b].push(i)
})

/**
 * The handles are a wireframe of a larger, concentric box (the "shell"), of
 * which only the middle of each edge and short stubs at each corner are drawn.
 * Because the shell shares the box's topology, its edges are exactly parallel
 * to the solid's and its corners sit exactly outside the solid's corners.
 */
const SHELL_SCALE = 1.2
/**
 * Fractions of each shell edge. The bar takes the middle, a stub hugs each
 * corner, and the two never meet: the gap on each side is
 * (1 - EDGE_BAR_FRAC)/2 - CORNER_STUB_FRAC = 0.16 of the edge.
 */
const EDGE_BAR_FRAC = 0.4
const CORNER_STUB_FRAC = 0.14

function faceCorners(axis: Axis, sgn: number): THREE.Vector3[] {
  const a = AXIS_OF[axis]
  const [o1, o2] = [0, 1, 2].filter((k) => k !== a)
  const pts: THREE.Vector3[] = []
  for (const s1 of [-1, 1]) {
    for (const s2 of [-1, 1]) {
      const c = [0, 0, 0]
      c[a] = sgn * HALF
      c[o1] = s1 * HALF
      c[o2] = s2 * HALF
      pts.push(new THREE.Vector3(c[0], c[1], c[2]))
    }
  }
  // Sequential ring: (-,-), (-,+), (+,+), (+,-).
  return [pts[0], pts[1], pts[3], pts[2]]
}

function cornerFaces(v: [number, number, number]): string[] {
  return [faceKeyFor(0, v[0]), faceKeyFor(1, v[1]), faceKeyFor(2, v[2])]
}

function edgeFaces(a: [number, number, number], b: [number, number, number]): string[] {
  const out: string[] = []
  for (let k = 0; k < 3; k++) if (a[k] === b[k]) out.push(faceKeyFor(k, a[k]))
  return out
}

interface CubeGeometry {
  faces: Array<{ key: string; label: MessageKey; points: string; lx: number; ly: number }>
  edges: Array<{ key: string; a: number; b: number; x1: number; y1: number; x2: number; y2: number; bx1: number; by1: number; bx2: number; by2: number; visible: boolean }>
  corners: Array<{ i: number; x: number; y: number; stubs: Array<{ x1: number; y1: number; x2: number; y2: number }> }>
  axes: Array<{ key: string; color: string; x: number; y: number; lx: number; ly: number }>
}

/**
 * Project the cube through the rendered camera's document-space basis into SVG
 * space. The basis is what the adapter publishes — `right`/`up` are the screen axes
 * as they actually render and `back = -forward` is where the eye stands — so the
 * Unity world's handedness never enters this function.
 */
function buildCube(rightDoc: CubeVector, upDoc: CubeVector, backDoc: CubeVector): CubeGeometry {
  const right = new THREE.Vector3(rightDoc[0], rightDoc[1], rightDoc[2])
  const up = new THREE.Vector3(upDoc[0], upDoc[1], upDoc[2])
  const back = new THREE.Vector3(backDoc[0], backDoc[1], backDoc[2])
  const px = (v: THREE.Vector3): number => v.dot(right) * SCALE
  const py = (v: THREE.Vector3): number => -v.dot(up) * SCALE

  const visible = new Map<string, boolean>()
  const dirs = new Map<string, THREE.Vector3>()
  for (const f of FACES) {
    const d = new THREE.Vector3(f.dir[0], f.dir[1], f.dir[2])
    dirs.set(f.key, d)
    // 0.02 hides the slivers a face-on view produces (the top/bottom roll is a
    // hair off-axis so `lookAt` stays defined) and keeps only the real faces.
    visible.set(f.key, d.dot(back) > 0.02)
  }

  const faces = FACES.filter((f) => visible.get(f.key)).map((f) => {
    const pts = faceCorners(f.axis, f.sgn).map((p) => [px(p), py(p)] as const)
    const c = dirs.get(f.key)!.clone().multiplyScalar(HALF)
    return {
      key: f.key,
      label: f.label,
      points: pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' '),
      lx: px(c),
      ly: py(c),
    }
  })

  const rawCorners = VERTICES.map((v, i) => {
    const p = new THREE.Vector3(v[0], v[1], v[2])
    const count = cornerFaces(v).filter((k) => visible.get(k)).length
    // Shell corner: the same vertex of the larger concentric box.
    return { i, x: px(p) * SHELL_SCALE, y: py(p) * SHELL_SCALE, count }
  })
  const shellOf = new Map(rawCorners.map((c) => [c.i, c]))

  const edges = EDGES.map(([a, b]) => {
    const va = new THREE.Vector3(...VERTICES[a])
    const vb = new THREE.Vector3(...VERTICES[b])
    const x1 = px(va)
    const y1 = py(va)
    const x2 = px(vb)
    const y2 = py(vb)
    const shown = edgeFaces(VERTICES[a], VERTICES[b]).some((k) => visible.get(k))
    // Middle slice of the matching shell edge, so it stays parallel to the solid.
    const A = shellOf.get(a)!
    const B = shellOf.get(b)!
    const dx = B.x - A.x
    const dy = B.y - A.y
    const el = Math.hypot(dx, dy) || 1
    const ux = dx / el
    const uy = dy / el
    const half = (el * EDGE_BAR_FRAC) / 2
    const cx = (A.x + B.x) / 2
    const cy = (A.y + B.y) / 2
    return {
      key: `${a}:${b}`,
      a,
      b,
      x1,
      y1,
      x2,
      y2,
      bx1: cx - ux * half,
      by1: cy - uy * half,
      bx2: cx + ux * half,
      by2: cy + uy * half,
      visible: shown,
    }
  })

  // Corner stubs: a short run from the shell corner along each of its visible
  // shell edges — the corner of the shell, not a new glyph.
  const most = Math.max(0, ...rawCorners.map((c) => c.count))
  const need = most >= 2 ? 2 : 1
  const corners = rawCorners
    .filter((c) => c.count >= need)
    .map((c) => {
      const q = shellOf.get(c.i)!
      const stubs: Array<{ x1: number; y1: number; x2: number; y2: number }> = []
      for (const ei of CORNER_EDGES[c.i]) {
        if (!edges[ei].visible) continue
        const [a, b] = EDGES[ei]
        const other = shellOf.get(a === c.i ? b : a)!
        const ex = other.x - q.x
        const ey = other.y - q.y
        const el = Math.hypot(ex, ey) || 1
        const len = el * CORNER_STUB_FRAC
        stubs.push({ x1: q.x, y1: q.y, x2: q.x + (ex / el) * len, y2: q.y + (ey / el) * len })
      }
      return { i: c.i, x: q.x, y: q.y, stubs }
    })

  const colors = ['#ff6b6b', '#7fe08a', '#6ea8ff']
  const axisVectors = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]
  const axes = axisVectors.map((v, i) => {
    const d = new THREE.Vector3(v[0], v[1], v[2])
    const ex = d.dot(right)
    const ey = -d.dot(up)
    return {
      key: ['X', 'Y', 'Z'][i],
      color: colors[i],
      x: GIZMO.x + ex * GIZMO.len,
      y: GIZMO.y + ey * GIZMO.len,
      lx: GIZMO.x + ex * (GIZMO.len + 5),
      ly: GIZMO.y + ey * (GIZMO.len + 5),
    }
  })

  return { faces, edges, corners, axes }
}

/** Unit direction, or null for a degenerate vector. */
function unit(v: CubeVector): CubeVector | null {
  const length = Math.hypot(v[0], v[1], v[2])
  if (!(length > 1e-9)) return null
  return [v[0] / length, v[1] / length, v[2] / length]
}

/**
 * The cube widget. It draws and interacts only; every camera fact and every camera
 * move goes through a <see cref="ViewCubeAdapter"/>. The Three entry passes a
 * `sceneRef` and gets the fallback adapter built over `SceneRenderer`; the Unity entry
 * passes `adapter` (packet D2's `cameraAdapter.ts`) over the C# camera. Passing
 * neither leaves the widget inert rather than crashing.
 */
export function ViewCube({ sceneRef, adapter }: {
  sceneRef?: React.RefObject<SceneRenderer | null>
  adapter?: ViewCubeAdapter
}): React.ReactElement {
  useLanguage()
  const [open, setOpen] = useState(true)
  const [view, setView] = useState<CubeViewState>(DEFAULT_CUBE_VIEW)
  const [fovDraft, setFovDraft] = useState<number | null>(null)
  const [fovDragging, setFovDragging] = useState(false)
  const host = useStationHost()
  const stationEpoch = useStore((s) => s.stationEpoch)
  const prevEpochRef = useRef(stationEpoch)
  const cameraFov = Math.round(view.fov)
  const fovDeg = fovDraft ?? cameraFov
  const [hover, setHover] = useState<string | null>(null)
  const orbitCleanup = useRef<(() => void) | null>(null)
  const panCleanup = useRef<(() => void) | null>(null)
  // One adapter for this widget: the explicit one wins; the Three path is the
  // compatibility adapter so `Viewport.tsx` and the legacy Zoo entry keep their props.
  const fallback = useMemo(() => (sceneRef ? createThreeViewCubeAdapter(sceneRef) : null), [sceneRef])
  const cube = adapter ?? fallback
  const heldDirection = useRef<-1 | 0 | 1>(0)
  const heldFrame = useRef(0)
  const heldLast = useRef(0)
  const ortho = view.projection === 'orthographic'

  /** Take one adapter state without churning React when nothing visible changed. */
  const accept = useCallback((state: CubeViewState | null): void => {
    if (!state) return
    setView((current) => (cubeViewEqual(current, state) ? current : state))
  }, [])

  // Keep the local value through release until Unity echoes the final degree.
  // Fall back to the camera if the command was refused or the session changed.
  useEffect(() => {
    if (fovDragging || fovDraft === null) return
    if (fovDraft === cameraFov) {
      setFovDraft(null)
      return
    }
    const timeout = window.setTimeout(() => setFovDraft(null), 500)
    return () => window.clearTimeout(timeout)
  }, [cameraFov, fovDraft, fovDragging])

  useEffect(() => () => {
    orbitCleanup.current?.()
    panCleanup.current?.()
  }, [cube])

  // Track the rendered camera through the adapter. The adapter owns the cadence
  // (Three polls the camera on `requestAnimationFrame`, Unity listens to bridge
  // snapshots); the widget only re-renders when the basis, projection or whole lens
  // degree actually changes, so an idle orbit does not churn React.
  useEffect(() => {
    if (!cube) return
    accept(cube.read())
    return cube.subscribe(accept)
  }, [cube, accept])

  // The Three fallback owns a frame poll; drop it with the widget.
  useEffect(() => () => { fallback?.dispose() }, [fallback])

  const stopHeld = useCallback((): void => {
    heldDirection.current = 0
    if (heldFrame.current) cancelAnimationFrame(heldFrame.current)
    heldFrame.current = 0
    cube?.endHeldPan()
  }, [cube])

  // Hold cleanup: a release, cancel, focus loss or unmount must all stop the climb.
  useEffect(() => {
    const release = (): void => {
      orbitCleanup.current?.()
      panCleanup.current?.()
      stopHeld()
    }
    window.addEventListener('blur', release)
    return () => { window.removeEventListener('blur', release); stopHeld() }
  }, [stopHeld])

  useEffect(() => {
    if (prevEpochRef.current === stationEpoch) return
    prevEpochRef.current = stationEpoch
    orbitCleanup.current?.()
    panCleanup.current?.()
    stopHeld()
    setFovDraft(null)
    setFovDragging(false)
    setHover(null)
    setOpen(true)
    accept(cube?.read() ?? null)
  }, [stationEpoch, stopHeld, accept, cube])

  const geo = useMemo(() => buildCube(view.right, view.up, view.back), [view])

  /** Pull the current camera orientation into the widget without waiting a frame. */
  const syncNow = (): void => accept(cube?.read() ?? null)

  const apply = (action: string): void => {
    if (!cube) return
    if (action.startsWith('face:')) {
      const def = FACES.find((f) => f.key === action.slice(5))
      if (!def) return
      // A face click is only a camera move. It never touches 显示其他层: the
      // level slicing is the player's setting, and a view that quietly flipped
      // it is what made the button read as broken.
      cube.snap(def.dir, 'orthographic')
    } else if (action.startsWith('corner:')) {
      const v = VERTICES[Number(action.slice(7))]
      if (!v) return
      const direction = unit(v)
      if (!direction) return
      cube.snap(direction, 'perspective')
    } else if (action.startsWith('edge:')) {
      const parts = action.split(':')
      const va = VERTICES[Number(parts[1])]
      const vb = VERTICES[Number(parts[2])]
      if (!va || !vb) return
      const direction = unit([va[0] + vb[0], va[1] + vb[1], va[2] + vb[2]])
      if (!direction) return
      cube.snap(direction, 'orthographic')
    }
    syncNow()
  }

  const onDown = (e: React.PointerEvent<SVGSVGElement>): void => {
    if (e.button !== 0 || orbitCleanup.current) return
    const el = (e.target as Element).closest('[data-action]') as SVGElement | null
    const state = { x: e.clientX, y: e.clientY, moved: false, action: el?.dataset.action ?? null }
    const stop = beginPointerDrag(e, {
      capture: e.currentTarget,
      updateOnUp: false,
      onMove: (clientX, clientY) => {
        const dx = clientX - state.x
        const dy = clientY - state.y
        if (!state.moved && Math.hypot(dx, dy) < 4) return
        state.moved = true
        state.x = clientX
        state.y = clientY
        setHover(null)
        cube?.orbit(dx, dy)
      },
      onEnd: (completed) => {
        orbitCleanup.current = null
        if (completed && !state.moved && state.action) apply(state.action)
      },
    })
    if (stop) orbitCleanup.current = stop
  }

  const hoverOn = (id: string): void => setHover(id)
  const hoverOff = (id: string): void => setHover((h) => (h === id ? null : h))

  /**
   * The default build view (回到默认视角): the isometric preset in perspective. The
   * camera only — 显示其他层, 隐藏天花板 and the 剖切 surface are the player's own
   * settings and stay put. The action itself lives in `app/viewHome.ts`, because
   * Ctrl+H is the same button on the keyboard and the two may not drift apart.
   */
  const goHome = (): void => {
    cube?.home()
    syncNow()
  }

  /**
   * 透视 / 正交: flip the projection without moving the camera or its aim. The
   * face and edge clicks already choose a projection as a side effect of the
   * view they snap to; this is the one control that changes only the projection,
   * so a player can keep the current angle and look at it flat. The adapter writes
   * the live viewport (and, on the Three entry, the store flag the rail reads).
   */
  const toggleOrtho = (): void => {
    const next = view.projection === 'perspective' ? 'orthographic' : 'perspective'
    cube?.setProjection(next)
    syncNow()
  }

  /**
   * The two arrows: hold the view up or down for as long as the pointer is down —
   * **the very action Ctrl+E / Ctrl+Q hold from the keyboard**
   * (`CameraSystem.panCameraVertical`), under the same token, so button and key
   * cannot drift apart in direction or in rate. The token is cleared on release
   * however the press ends (up, cancel, a lost capture, blur), so a missed pointerup
   * cannot leave the view climbing.
   *
   * One holder at a time: a press clears both directions before it sets its own,
   * which is also what a release does. The button has **no `onClick`** on purpose — a
   * click would apply the same pan a second time, invisibly — and Space cannot be
   * used to hold it, because Space on a focused button is the play/pause key
   * (`AppShell` blurs the button and toggles the clock); Ctrl+E / Ctrl+Q are the
   * keyboard's way to the same pan.
   */
  const startHeld = (dir: -1 | 1): void => {
    if (!cube) return
    heldDirection.current = dir
    cube.beginHeldPan(dir)
    if (heldFrame.current) cancelAnimationFrame(heldFrame.current)
    heldLast.current = performance.now()
    const tick = (now: number): void => {
      if (heldDirection.current === 0) return
      const seconds = Math.min(0.1, Math.max(0, (now - heldLast.current) / 1000))
      heldLast.current = now
      cube.updateHeldPan(seconds)
      heldFrame.current = requestAnimationFrame(tick)
    }
    heldFrame.current = requestAnimationFrame(tick)
  }

  const holdPan = (dir: -1 | 0 | 1): void => {
    if (dir === 0) stopHeld()
    else startHeld(dir)
  }

  const panDown = (e: React.PointerEvent<HTMLButtonElement>, dir: -1 | 1): void => {
    if (e.button !== 0) return
    panCleanup.current?.()
    holdPan(dir)
    const stop = beginPointerDrag(e, {
      capture: e.currentTarget,
      updateOnUp: false,
      onMove: () => {},
      onEnd: () => {
        panCleanup.current = null
        holdPan(0)
      },
    })
    if (stop) panCleanup.current = stop
  }

  /**
   * 视野角度: the slider under the cube is the camera's **lens**, in the camera's own
   * degrees. Sliding left is a longer lens — 30° fills the frame with one platform and
   * hides everything around it; sliding right opens the view up to 120°, where most of the
   * station is in frame at once and the perspective leans into the fisheye. It **reads the
   * camera** through `fov`, which is what lets the thumb follow any later caller rather
   * than only this handler.
   *
   * The flat presets are unaffected: they draw through the orthographic camera, whose
   * "field of view" is its own frustum (the wheel zooms there).
   */
  const setFov = (deg: number): void => {
    setFovDraft(deg)
    cube?.setFov(deg)
  }

  return (
    <div className={`viewNavShell${open ? '' : ' closed'}`}>
      <CollapseButton open={open} onToggle={() => { holdPan(0); setOpen((value) => !value) }} controls="viewNavigation" label={t('view_cube')} direction="right" />
      <div id="viewNavigation" className="viewNav" inert={!open}>
      <DepthRail />
      <div className="viewCube">
        <div className="viewCubeStage">
          <svg
            viewBox={`${-VIEW} ${-VIEW} ${VIEW * 2} ${VIEW * 2}`}
            onPointerDown={onDown}
            onPointerLeave={() => setHover(null)}
          >
            <defs>
              <linearGradient id="cubeGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="rgba(78,168,255,0.30)" />
                <stop offset="100%" stopColor="rgba(78,168,255,0.05)" />
              </linearGradient>
              <linearGradient id="cubeGradHot" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="rgba(110,231,255,0.55)" />
                <stop offset="100%" stopColor="rgba(78,168,255,0.18)" />
              </linearGradient>
            </defs>

            {geo.edges
              .filter((e) => !e.visible)
              .map((e) => (
                <line key={'h' + e.key} className="cubeEdgeHidden" x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} />
              ))}

            {geo.faces.map((f) => {
              const id = 'face:' + f.key
              const on = hover === id
              return (
                <polygon
                  key={f.key}
                  className="cubeFacePoly"
                  data-action={id}
                  points={f.points}
                  fill={on ? 'url(#cubeGradHot)' : 'url(#cubeGrad)'}
                  stroke={on ? '#9ad8ff' : 'rgba(150,180,220,0.35)'}
                  strokeWidth={1}
                  onPointerEnter={() => hoverOn(id)}
                  onPointerLeave={() => hoverOff(id)}
                />
              )
            })}

            {geo.edges
              .filter((e) => e.visible)
              .map((e) => {
                const id = `edge:${e.a}:${e.b}`
                const on = hover === id
                return (
                  <g
                    key={e.key}
                    className="cubeEdgeHandle"
                    data-action={id}
                    onPointerEnter={() => hoverOn(id)}
                    onPointerLeave={() => hoverOff(id)}
                  >
                    <line className="cubeEdge" x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} />
                    <line className="cubeEdgeHit" x1={e.bx1} y1={e.by1} x2={e.bx2} y2={e.by2} />
                    <line className={on ? 'cubeEdgeBar on' : 'cubeEdgeBar'} x1={e.bx1} y1={e.by1} x2={e.bx2} y2={e.by2} />
                  </g>
                )
              })}

            {geo.faces.map((f) => (
              <text key={'t' + f.key} className="cubeLabel" x={f.lx} y={f.ly} textAnchor="middle" dominantBaseline="central">
                {t(f.label)}
              </text>
            ))}

            {geo.corners.map((c) => {
              const id = 'corner:' + c.i
              const on = hover === id
              return (
                <g
                  key={c.i}
                  className="cubeCorner"
                  data-action={id}
                  onPointerEnter={() => hoverOn(id)}
                  onPointerLeave={() => hoverOff(id)}
                  transform={on ? `translate(${c.x} ${c.y}) scale(1.18) translate(${-c.x} ${-c.y})` : undefined}
                >
                  <circle cx={c.x} cy={c.y} r={15} fill="rgba(0,0,0,0)" />
                  {c.stubs.map((s, k) => (
                    <line key={'h' + k} className="cubeCornerHit" x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} />
                  ))}
                  {c.stubs.map((s, k) => (
                    <line key={'a' + k} className={on ? 'cubeCornerAngle on' : 'cubeCornerAngle'} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} />
                  ))}
                </g>
              )
            })}

            <g className="cubeAxis">
              {geo.axes.map((a) => (
                <g key={a.key}>
                  <line x1={GIZMO.x} y1={GIZMO.y} x2={a.x} y2={a.y} stroke={a.color} strokeWidth={1.6} />
                  <circle cx={a.x} cy={a.y} r={1.8} fill={a.color} />
                  <text x={a.lx} y={a.ly} fill={a.color} textAnchor="middle" dominantBaseline="central">
                    {translate(a.key)}
                  </text>
                </g>
              ))}
            </g>
          </svg>
          <button type="button" className="viewNavBtn viewHomeBtn" onClick={goHome} aria-label={t('reset_view')}>
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 10.5 12 3l9 7.5" />
              <path d="M5 9.5V21h14V9.5" />
              <path d="M9 21v-6h6v6" />
            </svg>
          </button>
          <button
            type="button"
            className="viewNavBtn viewOrthoBtn"
            aria-label={t('orthographic_view')}
            aria-pressed={ortho}
            title={t('orthographic_view')}
            onClick={toggleOrtho}
          >
            <PiVectorThreeDuotone aria-hidden="true" />
          </button>
          <div className="viewPanBtns">
            <button
              type="button"
              className="viewNavBtn viewPanBtn"
              aria-label={t('raise_view')}
              onPointerDown={(e) => panDown(e, 1)}
              onPointerUp={() => holdPan(0)}
              onPointerCancel={() => holdPan(0)}
              onLostPointerCapture={() => holdPan(0)}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 14.5 12 7.5l7 7" />
              </svg>
            </button>
            <button
              type="button"
              className="viewNavBtn viewPanBtn"
              aria-label={t('lower_view')}
              onPointerDown={(e) => panDown(e, -1)}
              onPointerUp={() => holdPan(0)}
              onPointerCancel={() => holdPan(0)}
              onLostPointerCapture={() => holdPan(0)}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 9.5 12 16.5l7-7" />
              </svg>
            </button>
          </div>
        </div>
        <div className="viewFov">
          {/* The slider's mark: Material Design's `camera` glyph — the aperture, the lens
              diaphragm — which is what `MdOutlineCamera` (`react-icons/md`) draws, and the
              right mark for a lens control. It is inlined the way every other icon on this
              widget is (`app/rail/shared/Icon.tsx`, the ⌂ button, the two arrows): the repo
              draws its own SVG rather than carrying an icon package for one mark, and the
              path below is the icon set's own. */}
          <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true">
            <path d="m14.25 2.26-.08-.04-.01.02C13.46 2.09 12.74 2 12 2 6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10c0-4.75-3.31-8.72-7.75-9.74zM19.41 9h-7.99l2.71-4.7c2.4.66 4.35 2.42 5.28 4.7zM13.1 4.08 10.27 9l-1.15 2L6.4 6.3A7.958 7.958 0 0 1 12 4c.37 0 .74.03 1.1.08zM5.7 7.09 8.54 12l1.15 2H4.26C4.1 13.36 4 12.69 4 12c0-1.85.64-3.55 1.7-4.91zM4.59 15h7.98l-2.71 4.7A8.033 8.033 0 0 1 4.59 15zm6.31 4.91L14.89 13l2.72 4.7A8 8 0 0 1 12 20c-.38 0-.74-.04-1.1-.09zm7.4-3-4-6.91h5.43c.17.64.27 1.31.27 2 0 1.85-.64 3.55-1.7 4.91z" />
          </svg>
          <Slider
            min={FOV_MIN_DEG}
            max={FOV_MAX_DEG}
            step={1}
            value={fovDeg}
            aria-label={t('field_of_view')}
            onChange={(e) => setFov(Number(e.target.value))}
            onDragStart={() => setFovDragging(true)}
            onDragEnd={() => setFovDragging(false)}
          />
          <span className="viewFovVal">
            <span aria-hidden="true">{t('fov_label')} {translate(FOV_MAX_DEG)}°</span>
            <span>{t('fov_label')} {translate(fovDeg)}°</span>
          </span>
        </div>
        {!host && <BuildAxis/>}
      </div>
      </div>
    </div>
  )
}

function BuildAxis() {
  const axis = useStore(s=>s.buildAxis)
  const setAxis = useStore(s=>s.setBuildAxis)
  const cells=useStore(s=>s.station.cells)
  const modules=useStore(s=>s.station.modules)
  const cycle=useStore(s=>s.cycleAxis)
  const angles=useMemo(()=>stationDirections(cells,modules),[cells,modules])
  const nextIndex=angles.findIndex(a=>a>=axis)
  const start=Math.max(0,Math.min((nextIndex<0 ? angles.length : nextIndex)-1,angles.length-3))
  return <div className="buildAxis" title={t('quick_axis')}>
    <div>
      <LuMoveUpRight style={{transform:`rotate(${45-axis}deg)`}}/>
      {t('quick_axis_label')}
      <label><input aria-label={t('quick_axis_label')} type="number" min="0" max="89" value={axis}
        onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}} onFocus={e=>e.target.select()} onChange={e=>setAxis(+e.target.value)}/>°</label>
      <button title={t('quick_reset')} onClick={()=>setAxis(0)}><LuRotateCcw/></button>
    </div>
    <Slider min={0} max={89} step={1} value={axis} aria-label={t('quick_axis')} onChange={e=>setAxis(+e.target.value)}/>
    {angles.length>0 && <div className="axisChoices" title={t('direction_cycle')}>
      {angles.length>1 && <button aria-label={t('direction_previous')} onClick={()=>cycle(true)}><LuChevronLeft/></button>}
      {angles.slice(start,start+3).map(a=><button key={a} aria-pressed={a===axis}
        onClick={()=>setAxis(a)}>{a}°</button>)}
      {angles.length>1 && <button aria-label={t('direction_next')} onClick={()=>cycle()}><LuChevronRight/></button>}
    </div>}
  </div>
}

/** Pixels per vertical metre on the floor-height ruler (70 m = 560 px, full range without scrollbars). */
const RULER_PX_PER_M = 8
/** Top and bottom padding (px) inside the ruler canvas. */
const RULER_PAD_Y = 16
/** Number of floor ticks shown at once on the compact DepthRail beside the cube (15 floors + 0 m ground). */
const RAIL_VISIBLE_TICKS = 15

/**
 * Pick a compact sliding window of up to `RAIL_VISIBLE_TICKS` floors for the
 * DepthRail beside the cube so ticks stay evenly readable while never capping
 * the station to a small set of floors.
 */
function visibleRailFloors(floors: readonly FloorDef[], activeZ: number): readonly FloorDef[] {
  if (floors.length <= RAIL_VISIBLE_TICKS) return floors
  let nearest = 0
  for (let i = 1; i < floors.length; i++) {
    if (Math.abs(floors[i].z - activeZ) < Math.abs(floors[nearest].z - activeZ)) nearest = i
  }
  const b8Idx = floors.findIndex((f) => f.label === 'B8')
  const defaultStart = b8Idx >= 0 ? Math.min(b8Idx, floors.length - RAIL_VISIBLE_TICKS) : 0
  let start = defaultStart
  if (nearest < defaultStart + 1 || nearest > defaultStart + RAIL_VISIBLE_TICKS - 2) {
    start = Math.max(0, Math.min(floors.length - RAIL_VISIBLE_TICKS, nearest - Math.floor(RAIL_VISIBLE_TICKS / 2)))
  }
  return floors.slice(start, start + RAIL_VISIBLE_TICKS)
}

/**
 * The depth rail: a vertical elevator beside the cube. Its track lists the
 * station's floors, the lit bar is the level you are editing, and dragging the
 * track (or Q/E) steps through them. Clicking the bottom button opens the
 * full-range vertical floor ruler; edits are staged locally and committed once
 * when clicking Apply or closing the menu.
 */
function DepthRail(): React.ReactElement {
  useLanguage()
  const activeZ = useStore((s) => s.activeZ)
  const setActiveZ = useStore((s) => s.setActiveZ)
  const levelBase = useStore((s) => s.station.levelBase)
  const storeyHeight = useStore((s) => s.station.storeyHeight)
  const floors = useStore((s) => s.station.floors)
  const stationEpoch = useStore((s) => s.stationEpoch)
  const setFloors = useStore((s) => s.setFloors)
  const prevEpochRef = useRef(stationEpoch)
  const trackRef = useRef<HTMLDivElement>(null)
  const railRef = useRef<HTMLDivElement>(null)
  const dragCleanup = useRef<(() => void) | null>(null)
  const rulerDragCleanup = useRef<(() => void) | null>(null)
  const [baseOpen, setBaseOpen] = useState(false)
  const [heightEditing, setHeightEditing] = useState(false)
  const [heightDraft, setHeightDraft] = useState('')
  const heightInputRef = useRef<HTMLInputElement>(null)
  const [pendingFloors, setPendingFloors] = useState<FloorDef[] | null>(null)
  const pendingFloorsRef = useRef<FloorDef[] | null>(null)
  const floorsRef = useRef<readonly FloorDef[]>(floors)
  floorsRef.current = floors
  const [draggingLabel, setDraggingLabel] = useState<string | null>(null)

  const updatePending = useCallback((next: FloorDef[] | null): void => {
    pendingFloorsRef.current = next
    setPendingFloors(next)
  }, [])

  const closeAndCommit = useCallback((): void => {
    rulerDragCleanup.current?.()
    rulerDragCleanup.current = null
    setDraggingLabel(null)
    const staged = pendingFloorsRef.current
    updatePending(null)
    setBaseOpen(false)
    if (staged && !floorsEqual(staged, floorsRef.current)) {
      setFloors(staged)
    }
  }, [setFloors, updatePending])

  const toggleMenu = useCallback((): void => {
    if (baseOpen) {
      closeAndCommit()
    } else {
      updatePending(floorsRef.current.map((f) => ({ label: f.label, z: f.z })))
      setBaseOpen(true)
    }
  }, [baseOpen, closeAndCommit, updatePending])

  useEffect(() => () => {
    dragCleanup.current?.()
    rulerDragCleanup.current?.()
  }, [])

  useEffect(() => {
    if (prevEpochRef.current === stationEpoch) return
    prevEpochRef.current = stationEpoch
    dragCleanup.current?.()
    dragCleanup.current = null
    rulerDragCleanup.current?.()
    rulerDragCleanup.current = null
    updatePending(null)
    setBaseOpen(false)
    setHeightEditing(false)
    setHeightDraft('')
    setDraggingLabel(null)
  }, [stationEpoch, updatePending])

  useEffect(() => {
    if (!baseOpen) return
    const closeOutside = (e: PointerEvent): void => {
      if (!railRef.current?.contains(e.target as Node)) closeAndCommit()
    }
    const closeEscape = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        closeAndCommit()
      }
    }
    document.addEventListener('pointerdown', closeOutside)
    window.addEventListener('keydown', closeEscape, true)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      window.removeEventListener('keydown', closeEscape, true)
    }
  }, [baseOpen, closeAndCommit])

  useEffect(() => {
    if (heightEditing) {
      heightInputRef.current?.focus()
      heightInputRef.current?.select()
    }
  }, [heightEditing])

  const editorFloors = pendingFloors ?? floors
  const rulerMinZ = Math.max(FLOOR_MIN_Z, Math.min(-40, editorFloors[0]?.z ?? -40))
  const rulerMaxZ = Math.min(FLOOR_MAX_Z, Math.max(30, editorFloors[editorFloors.length - 1]?.z ?? 30))
  const rulerHeight = (rulerMaxZ - rulerMinZ) * RULER_PX_PER_M + RULER_PAD_Y * 2
  const yOfZ = (z: number): number => RULER_PAD_Y + (rulerMaxZ - z) * RULER_PX_PER_M

  // Keep the main DepthRail reflecting committed `floors` until Apply / exit commits.
  const railFloors = useMemo(() => visibleRailFloors(floors, activeZ), [floors, activeZ])
  const levels = railFloors.map((f) => f.z)
  const activeLabel = exactFloorLabel(activeZ, floors)
  const min = levels[0] ?? -40
  const max = levels[levels.length - 1] ?? 30
  const span = Math.max(1, max - min)
  const frac = (z: number): number => (max === min ? 0.5 : (max - z) / span)
  const chipPct = Math.min(100, Math.max(0, frac(activeZ) * 100))

  const pick = (clientY: number): void => {
    const el = trackRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const t = Math.min(1, Math.max(0, (clientY - r.top) / r.height))
    const z = max - t * span
    let best = levels[0]
    for (const l of levels) if (Math.abs(l - z) < Math.abs(best - z)) best = l
    setActiveZ(best)
  }

  const rulerScaleTicks = useMemo(() => {
    const ticks: number[] = []
    const topTick = Math.floor(rulerMaxZ / STOREY_HEIGHT) * STOREY_HEIGHT
    const bottomTick = Math.ceil(rulerMinZ / STOREY_HEIGHT) * STOREY_HEIGHT
    for (let z = topTick; z >= bottomTick; z -= STOREY_HEIGHT) ticks.push(z)
    return ticks
  }, [rulerMinZ, rulerMaxZ])

  const startFloorDrag = (e: React.PointerEvent<HTMLDivElement>, floorIndex: number): void => {
    if (e.button !== 0 || rulerDragCleanup.current) return
    const startFloors = pendingFloorsRef.current ?? floorsRef.current
    const floor = startFloors[floorIndex]
    if (!floor) return
    const startY = e.clientY
    let moved = false

    const stop = beginPointerDrag(e, {
      capture: e.currentTarget,
      updateOnUp: false,
      onMove: (_clientX, clientY) => {
        const dyPx = startY - clientY
        if (!moved && Math.abs(dyPx) < 3) return
        moved = true
        setDraggingLabel(floor.label)
        const deltaM = Math.round(dyPx / RULER_PX_PER_M)
        const next = moveFloorWithPush(startFloors, floorIndex, floor.z + deltaM, rulerMinZ, rulerMaxZ)
        updatePending(next)
      },
      onEnd: () => {
        rulerDragCleanup.current = null
        setDraggingLabel(null)
      },
    })
    if (stop) rulerDragCleanup.current = stop
  }

  const hasChanges = pendingFloors !== null && !floorsEqual(pendingFloors, floors)

  return (
    <div className="depthRail" ref={railRef}>
      <div
        className="depthTrack"
        ref={trackRef}
        onPointerDown={(e) => {
          if (e.button !== 0 || dragCleanup.current) return
          const target = e.target as Element | null
          if (target?.closest('.depthChipInput')) return
          const onChip = Boolean(target?.closest('.depthChip'))
          const stop = beginPointerDrag(e, {
            capture: e.currentTarget,
            preventDefault: !onChip,
            onMove: (_x, clientY) => pick(clientY),
            onEnd: () => { dragCleanup.current = null },
          })
          if (!stop) return
          dragCleanup.current = stop
          pick(e.clientY)
        }}
      >
        <div className="depthLine" />
        {levels.map((z) => (
          <div key={z} className={z === activeZ ? 'depthTick on' : 'depthTick'} style={{ top: `${frac(z) * 100}%` }}>
            <i />
          </div>
        ))}
        <div
          className={chipPct < 18 ? 'depthChip clearCollapse' : 'depthChip'}
          style={{ top: `${chipPct}%` }}
        >
          {heightEditing ? (
            <input
              ref={heightInputRef}
              className="depthChipInput"
              type="number"
              step="1"
              value={heightDraft}
              onChange={(e) => setHeightDraft(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') {
                  const n = Number(heightDraft)
                  if (Number.isFinite(n)) setActiveZ(n)
                  setHeightEditing(false)
                } else if (e.key === 'Escape') {
                  setHeightEditing(false)
                }
              }}
              onBlur={() => {
                const n = Number(heightDraft)
                if (Number.isFinite(n)) setActiveZ(n)
                setHeightEditing(false)
              }}
            />
          ) : (
            <>
              {activeLabel && <span>{activeLabel}</span>}
              <b
                role="button"
                tabIndex={0}
                title={t('height')}
                onClick={() => { setHeightDraft(String(activeZ)); setHeightEditing(true) }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setHeightDraft(String(activeZ))
                    setHeightEditing(true)
                  }
                }}
              >{translate(activeZ)}m</b>
            </>
          )}
        </div>
      </div>
      <button type="button" className="depthTag" aria-expanded={baseOpen} aria-controls="depthBaseMenu" onClick={toggleMenu}>{t('floors_label')}</button>
      {baseOpen && (
        <div className="depthBaseMenu depthFloorRulerMenu" id="depthBaseMenu" role="group" aria-label={t('floor_heights')}>
          <div className="depthFloorHead">
            <span className="depthBaseTitle">{t('floor_heights')}</span>
            <div className="depthFloorActions">
              <button
                type="button"
                className="depthFloorReset"
                onClick={() => updatePending(DEFAULT_FLOORS.map((f) => ({ label: f.label, z: f.z })))}
              >{t('floor_reset')}</button>
              <button
                type="button"
                className={hasChanges ? 'depthFloorApply dirty' : 'depthFloorApply'}
                onClick={closeAndCommit}
              >{t('floor_apply')}</button>
            </div>
          </div>
          <div className="depthRulerFrame">
            <div className="depthRulerCanvas" style={{ height: `${rulerHeight}px` }}>
              <div className="depthRulerGround" style={{ top: `${yOfZ(0)}px` }} />
              <div
                className="depthRulerSpine"
                style={{ top: `${RULER_PAD_Y}px`, height: `${(rulerMaxZ - rulerMinZ) * RULER_PX_PER_M}px` }}
              />
              {rulerScaleTicks.map((z) => (
                <div
                  key={`m:${z}`}
                  className={z === 0 ? 'depthRulerScale zero' : 'depthRulerScale'}
                  style={{ top: `${yOfZ(z)}px` }}
                >
                  <i />
                  <span>{translate(z)}m</span>
                </div>
              ))}
              {editorFloors.map((floor, idx) => {
                if (idx + 1 >= editorFloors.length) return null
                const above = editorFloors[idx + 1]
                const topZ = floor.z < 0 && above.z > 0 ? 0 : above.z
                const h = Math.max(1, topZ - floor.z)
                const midY = (yOfZ(floor.z) + yOfZ(topZ)) * 0.5
                const isCustomSpan = h !== STOREY_HEIGHT
                if (Math.abs(yOfZ(floor.z) - yOfZ(topZ)) < 14) return null
                return (
                  <span
                    key={`span:${floor.label}`}
                    className={isCustomSpan ? 'depthRulerSpan custom' : 'depthRulerSpan'}
                    style={{ top: `${midY}px` }}
                  >
                    {translate(h)}m
                  </span>
                )
              })}
              {editorFloors.map((floor, idx) => {
                const isActive = floor.z === activeZ
                const isDragging = draggingLabel === floor.label
                const defZ = defaultFloorZ(floor.label, storeyHeight)
                const isCustom = defZ !== undefined && floor.z !== defZ
                const cls = [
                  'depthRulerTag',
                  isActive ? 'on' : '',
                  isCustom ? 'custom' : '',
                  isDragging ? 'dragging' : '',
                ].filter(Boolean).join(' ')
                const bandH = floorHeightAt(floor.z, editorFloors, levelBase, storeyHeight)
                return (
                  <div
                    key={floor.label}
                    className={cls}
                    style={{ top: `${yOfZ(floor.z)}px` }}
                    title={`${floor.label}: ${translate(floor.z)}m (${translate(bandH)}m)`}
                    onPointerDown={(e) => startFloorDrag(e, idx)}
                  >
                    <div className="depthRulerPill">
                      <span className="depthRulerGrip" aria-hidden="true">⋮⋮</span>
                      <span className="depthRulerLabel">{floor.label}</span>
                      <span className="depthRulerZ">{translate(floor.z)}m</span>
                    </div>
                    <span className="depthRulerNotch" aria-hidden="true" />
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
