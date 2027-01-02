// CameraSystem — the camera rig, presets, pan/orbit input and pointer picking
// (moved verbatim from `render/scene.ts`: `setPreset`, `setOrtho`,
// `applyOrtho`, the wheel/edge-pointer handlers, `frame`, `setViewDirection`,
// `orbitBy`, `panInput`, `panCamera`, `pick`, `activeCamera`, `pickModule`,
// `pickFacing`, `zoneAt`, `resize`).
//
// Left and right belong to the tools; orbit is the middle button, the wheel
// zooms flat views, WASD (+ the mouse edge band) pans camera-relative, and
// Ctrl+Q / Ctrl+E pan the view up and down the vertical.

import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { facingFrom } from '../../pickFacing.ts'
import { pickCells } from '../../pickCell.ts'
import { BATCH_SOURCE_LAYER } from '../../batchGeometry.ts'
import { intersectOrientedBounds, orientedBounds, orientedBoxCorners, outlineYaw } from '../../moduleOutline.ts'
import { GROUND_Z, virtualSolidAt } from '../../../sim/ground.ts'
import { normalizeSkyStyle } from '../../../sim/skyStyles.ts'
import type { Module } from '../../../sim/types.ts'
import { SceneSystem, PAN_DOWN, PAN_UP } from './SceneSystem.ts'
import type { PickResult, SceneContext } from './SceneSystem.ts'
import type { ModuleSystem } from './ModuleSystem.ts'

export interface RoadFixtureHit {
  roadId: string
  key: string
  module: Extract<Module, { type: 'traffic-light' | 'street-lamp' }>
}

/**
 * Mouse edge pan: with the pointer inside this band along a canvas edge the
 * camera drifts that way, and a corner pushes two axes at once — WASD panning
 * driven by the mouse. The push ramps from 0 at the band's inner line to full
 * WASD speed at the very edge.
 */
const EDGE_PAN_PX = 26

/**
 * The lens the perspective camera opens with, in degrees: the building view. It is what
 * the nav cube's FOV slider is written against and what 回到默认视角 puts the lens back to
 * (`app/viewHome.ts`), rather than a literal 45 in three files.
 */
export const DEFAULT_FOV = 45

/**
 * The lens range the slider offers, in degrees — the camera's own `fov`, which is the
 * **vertical** field of view and so means the same thing at every window shape (a
 * screen-width field of view would change meaning when the stage is resized).
 *
 * * 30° is the long end: a telephoto that pulls the station in and fills the frame with
 *   one platform, with almost no context around it — the "tunnel vision" end.
 * * 120° is the short end: most of the station in frame at once, with the perspective
 *   leaning hard, the fisheye the wide end of a first-person slider is known for.
 *
 * Between them sit the values a shooter would call normal (60°–85°) and wide (90°–120°),
 * all of them reachable; the game's own 45° building view is nearer the long end, which is
 * what a station editor wants — a tight lens with little distortion over the block being
 * placed.
 */
export const FOV_MIN_DEG = 30
export const FOV_MAX_DEG = 120

/**
 * How close an orbit may come to the poles, in radians. At a pole the azimuth stops
 * meaning anything and the view flips on the next drag, so the orbit drag stops a hair
 * short of ±90° — it is the only way in, now the widget's slider is the lens.
 */
const POLAR_EPS = 0.02

/**
 * Visible vertical span per metre of orbit distance at `DEFAULT_FOV` (45°):
 * `2 * tan(22.5°) ≈ 0.8284`.
 */
const DEFAULT_FOV_SPAN_PER_METRE = 2 * Math.tan(THREE.MathUtils.degToRad(DEFAULT_FOV) * 0.5)

/**
 * Normal WASD pan rate in visible screen-heights per second. Chosen so that at
 * `DEFAULT_FOV` (45°) the world speed equals `distance * 0.4` m/s across the
 * full zoom range without floor/ceiling clamping, keeping screen-space travel
 * speed constant at every zoom level, FOV, and orthographic zoom.
 */
export const PAN_SCREEN_HEIGHTS_PER_SEC = 0.4 / DEFAULT_FOV_SPAN_PER_METRE

/** Reference framing span (`40 m` at `DEFAULT_FOV = 45°`) where Shift+WASD is 3× normal. */
const REF_PAN_SPAN = 40 * DEFAULT_FOV_SPAN_PER_METRE

/** Maximum base pan speed in world metres per second. */
export const MAX_BASE_PAN_SPEED = 30

/** Maximum Shift+WASD pan speed in world metres per second. */
export const MAX_SHIFT_PAN_SPEED = 60

/** Maximum Alt+WASD slow pan speed in world metres per second. */
export const MAX_SLOW_PAN_SPEED = 10

/**
 * World-space pan speed (m/s) from the viewport's visible vertical span (m):
 * - When zoomed in (`span <= REF_PAN_SPAN`): inversely proportional to `span`
 *   (2× zoom-in = 2× world m/s = 4× screen speed) for normal, Shift+WASD, and Alt+WASD.
 * - When zoomed out (`span >= REF_PAN_SPAN`): proportional to `span` (constant
 *   screen-space speed) so panning across a full station never stalls.
 * - Normal speed is capped at `MAX_BASE_PAN_SPEED` (30 m/s); Shift multiplies by 3×
 *   up to `MAX_SHIFT_PAN_SPEED` (60 m/s); Alt divides by 3× up to `MAX_SLOW_PAN_SPEED`
 *   (10 m/s). Holding both Shift and Alt cancels out to normal speed.
 */
export function cameraMoveSpeed(visibleSpan: number, fast: boolean, slow = false): number {
  const span = Math.max(1e-3, visibleSpan)
  const linear = span * PAN_SCREEN_HEIGHTS_PER_SEC
  const inverse = (PAN_SCREEN_HEIGHTS_PER_SEC * REF_PAN_SPAN * REF_PAN_SPAN) / span
  const isFast = fast && !slow
  const isSlow = slow && !fast
  const scale = isFast ? 3 : isSlow ? 1 / 3 : 1
  const cap = isFast ? MAX_SHIFT_PAN_SPEED : isSlow ? MAX_SLOW_PAN_SPEED : MAX_BASE_PAN_SPEED
  return Math.min(cap, Math.max(linear, inverse) * scale)
}

/** Raycaster does not apply Object3D.visible while recursing, so reject hits
 * whose mesh or any parent was removed from the drawn scene by level slicing. */
function visibleThroughParents(object: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) {
    if (!node.visible) return false
  }
  return true
}

export class CameraSystem extends SceneSystem {
  camera: THREE.PerspectiveCamera
  ortho: THREE.OrthographicCamera
  controls: OrbitControls
  private raycaster = new THREE.Raycaster()
  private pickables: THREE.Object3D[] = []
  private pointerPicks: Map<string, ReturnType<CameraSystem['collectPointerPick']>> | null = null

  private orthoOn = false
  /** Orthographic zoom factor, driven by the wheel while a flat view is active. */
  private orthoZoom = 1
  private tmpSize = new THREE.Vector3()
  /** Pointer position in CSS px inside the canvas, for the edge pan. */
  private pointerX = 0
  private pointerY = 0
  private pointerInside = false
  private edgeScrolling = true
  /** Buttons held on the last pointer event; the middle one orbits, so it wins. */
  private pointerButtons = 0
  private canvasW = 1
  private canvasH = 1
  private canvas: HTMLCanvasElement
  private renderer: THREE.WebGLRenderer
  /** Module groups for model-space picking; wired by the orchestrator. */
  modules!: ModuleSystem

  constructor(canvas: HTMLCanvasElement, ctx: SceneContext, renderer: THREE.WebGLRenderer) {
    super(ctx)
    this.canvas = canvas
    this.renderer = renderer
    this.camera = new THREE.PerspectiveCamera(DEFAULT_FOV, 1, 0.5, 2000)
    this.camera.up.set(0, 0, 1)
    this.ortho = new THREE.OrthographicCamera(-40, 40, 40, -40, 0.1, 2000)
    this.ortho.up.set(0, 0, 1)
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.target.set(0, 0, 0)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.12
    this.controls.maxPolarAngle = Math.PI
    this.controls.minDistance = 2
    this.controls.maxDistance = 400
    this.controls.screenSpacePanning = true
    // Left and right belong to the tools; orbit is the middle button, the wheel
    // zooms, and WASD pans. (OrbitControls defaults — LEFT rotate, RIGHT pan —
    // fought the block tools' click and drag.)
    this.controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: null }
    this.controls.enablePan = false
    this.controls.touches = { ONE: null, TWO: null }
    // Zoom is handled by onWheel for both projections. Keeping it here means
    // a wheel event can zoom while OrbitControls is also tracking a middle drag.
    this.controls.enableZoom = false
    canvas.addEventListener('wheel', this.onWheel, { passive: false })
    canvas.addEventListener('pointermove', this.onEdgePointerMove)
    canvas.addEventListener('pointerdown', this.onEyePointerDown)
    canvas.addEventListener('pointerleave', this.onEdgePointerLeave)
    canvas.addEventListener('pointerup', this.onEdgePointerUp)
  }

  private eyeView: {
    position: THREE.Vector3; quaternion: THREE.Quaternion; target: THREE.Vector3;
    ortho: boolean; zoom: number; fov: number; near: number; enabled: boolean;
  } | null = null
  private eyeYaw = 0
  private eyePitch = 0
  private eyeFacingSet = false
  private eyePointer: [number, number] | null = null
  private walkView: {
    saved: {
      position: THREE.Vector3; quaternion: THREE.Quaternion; target: THREE.Vector3;
      ortho: boolean; zoom: number; fov: number; near: number; enabled: boolean;
    }
    swoopFromPos: THREE.Vector3
    swoopCtrlPos: THREE.Vector3
    swoopFromTarget: THREE.Vector3
    swoopGroundSpot: THREE.Vector3
    swoopFromFov: number
    swoopT: number
    swoopDuration: number
  } | null = null
  private walkExitSwoop: {
    fromPos: THREE.Vector3
    ctrlPos: THREE.Vector3
    toPos: THREE.Vector3
    fromTarget: THREE.Vector3
    toTarget: THREE.Vector3
    fromFov: number
    toFov: number
    saved: {
      position: THREE.Vector3; quaternion: THREE.Quaternion; target: THREE.Vector3;
      ortho: boolean; zoom: number; fov: number; near: number; enabled: boolean;
    }
    t: number
    duration: number
  } | null = null

  private static smoothstep(edge0: number, edge1: number, x: number): number {
    const u = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)))
    return u * u * (3 - 2 * u)
  }

  isWalkView(): boolean {
    return this.walkView !== null
  }

  isWalkExitSwooping(): boolean {
    return this.walkExitSwoop !== null
  }

  private cancelWalkExitSwoop(): void {
    const exit = this.walkExitSwoop
    if (!exit) return
    this.walkExitSwoop = null
    this.camera.fov = exit.saved.fov
    this.camera.near = exit.saved.near
    this.camera.updateProjectionMatrix()
    this.controls.enabled = exit.saved.enabled
  }

  beginWalkView(targetX: number, targetY: number, targetZ: number, yaw: number): void {
    if (this.eyeView) this.endEyeView()
    if (this.walkExitSwoop) this.cancelWalkExitSwoop()
    if (!this.walkView) {
      const damping = this.controls.enableDamping
      this.controls.enableDamping = false
      this.controls.update()
      this.controls.enableDamping = damping
      const saved = {
        position: this.camera.position.clone(),
        quaternion: this.camera.quaternion.clone(),
        target: this.controls.target.clone(),
        ortho: this.orthoOn,
        zoom: this.orthoZoom,
        fov: this.camera.fov,
        near: this.camera.near,
        enabled: this.controls.enabled,
      }
      // Cap swoop starting distance so huge stations still dive dramatically without traversing 200 m of walls
      const fromPos = this.camera.position.clone()
      const dest = new THREE.Vector3(targetX, targetY, targetZ)
      const delta = fromPos.clone().sub(dest)
      if (delta.length() > 34) {
        fromPos.copy(dest).add(delta.setLength(34))
      }
      // Elevated Bezier control point above and slightly behind the drop spot for the Google Maps parabolic dive
      const ctrlPos = new THREE.Vector3(
        THREE.MathUtils.lerp(targetX, fromPos.x, 0.34),
        THREE.MathUtils.lerp(targetY, fromPos.y, 0.34),
        Math.max(targetZ + 7.5, THREE.MathUtils.lerp(targetZ + 5.5, fromPos.z, 0.58)),
      )
      const fromFov = saved.ortho ? 48 : saved.fov
      this.walkView = {
        saved,
        swoopFromPos: fromPos,
        swoopCtrlPos: ctrlPos,
        swoopFromTarget: this.controls.target.clone(),
        swoopGroundSpot: new THREE.Vector3(targetX, targetY, targetZ - 1.45),
        swoopFromFov: fromFov,
        swoopT: 0,
        swoopDuration: 0.85,
      }
      this.ctx.keys.clear()
      this.controls.enabled = false
      this.setOrtho(false)
      this.camera.fov = fromFov
      this.camera.near = 0.05
      this.camera.updateProjectionMatrix()
    } else {
      this.walkView.swoopT = this.walkView.swoopDuration
    }
    this.setWalkPose(targetX, targetY, targetZ, yaw, 0, 0)
  }

  setWalkPose(x: number, y: number, z: number, yaw: number, pitch: number, dt: number): void {
    if (!this.walkView) return
    const horizontal = Math.cos(pitch)
    const lookX = x + horizontal * Math.cos(yaw)
    const lookY = y + horizontal * Math.sin(yaw)
    const lookZ = z + Math.sin(pitch)
    if (this.walkView.swoopT < this.walkView.swoopDuration) {
      this.walkView.swoopT = Math.min(this.walkView.swoopDuration, this.walkView.swoopT + Math.max(0, dt))
      const u = this.walkView.swoopT / this.walkView.swoopDuration
      // 2-stage Google Maps Street View parabolic Bezier dive:
      // Stage 1 pulls overhead looking straight down onto the drop target;
      // Stage 2 dives smoothly to eye height while rolling the gaze up to the horizon and blooming FOV to 75°.
      const tPos = 1 - (1 - u) ** 3.2
      const inv = 1 - tPos
      const p0 = this.walkView.swoopFromPos
      const p1 = this.walkView.swoopCtrlPos
      this.camera.position.set(
        inv * inv * p0.x + 2 * inv * tPos * p1.x + tPos * tPos * x,
        inv * inv * p0.y + 2 * inv * tPos * p1.y + tPos * tPos * y,
        inv * inv * p0.z + 2 * inv * tPos * p1.z + tPos * tPos * z,
      )
      const lockGround = CameraSystem.smoothstep(0, 0.42, u)
      const rollHorizon = CameraSystem.smoothstep(0.38, 1.0, u)
      const g = this.walkView.swoopGroundSpot
      const f = this.walkView.swoopFromTarget
      const aimGroundX = THREE.MathUtils.lerp(f.x, g.x, lockGround)
      const aimGroundY = THREE.MathUtils.lerp(f.y, g.y, lockGround)
      const aimGroundZ = THREE.MathUtils.lerp(f.z, g.z, lockGround)
      this.controls.target.set(
        THREE.MathUtils.lerp(aimGroundX, lookX, rollHorizon),
        THREE.MathUtils.lerp(aimGroundY, lookY, rollHorizon),
        THREE.MathUtils.lerp(aimGroundZ, lookZ, rollHorizon),
      )
      const fovT = CameraSystem.smoothstep(0.14, 0.96, u)
      const nextFov = THREE.MathUtils.lerp(this.walkView.swoopFromFov, 75, fovT)
      if (Math.abs(nextFov - this.camera.fov) > 0.02) {
        this.camera.fov = nextFov
        this.camera.updateProjectionMatrix()
      }
      this.camera.lookAt(this.controls.target)
      return
    }
    if (Math.abs(this.camera.fov - 75) > 0.02) {
      this.camera.fov = 75
      this.camera.updateProjectionMatrix()
    }
    this.camera.position.set(x, y, z)
    this.controls.target.set(lookX, lookY, lookZ)
    this.camera.lookAt(this.controls.target)
  }

  endWalkView(relocate = false): void {
    const view = this.walkView
    if (!view) return
    const saved = view.saved
    this.walkView = null
    this.ctx.keys.clear()
    this.pointerInside = false

    const fromPos = this.camera.position.clone()
    const fromTarget = this.controls.target.clone()
    const toPos = saved.position.clone()
    const delta = toPos.clone().sub(fromPos)
    const clampedTo = delta.length() > 42 ? fromPos.clone().add(delta.setLength(42)) : toPos
    const ctrlPos = new THREE.Vector3(
      THREE.MathUtils.lerp(fromPos.x, clampedTo.x, 0.45),
      THREE.MathUtils.lerp(fromPos.y, clampedTo.y, 0.45),
      Math.max(fromPos.z + 5.5, THREE.MathUtils.lerp(fromPos.z, clampedTo.z, 0.55) + 3.5),
    )
    this.walkExitSwoop = {
      fromPos,
      ctrlPos,
      toPos: saved.position.clone(),
      fromTarget,
      toTarget: saved.target.clone(),
      fromFov: this.camera.fov,
      toFov: saved.ortho ? 48 : saved.fov,
      saved,
      t: 0,
      duration: relocate ? 0.34 : 0.52,
    }
    this.controls.enabled = false
  }

  tickWalkExitSwoop(dt: number): boolean {
    const exit = this.walkExitSwoop
    if (!exit) return false
    exit.t = Math.min(exit.duration, exit.t + Math.max(0, Math.min(0.05, dt)))
    const u = exit.t / exit.duration
    const ease = 1 - (1 - u) ** 3
    const inv = 1 - ease
    this.camera.position.set(
      inv * inv * exit.fromPos.x + 2 * inv * ease * exit.ctrlPos.x + ease * ease * exit.toPos.x,
      inv * inv * exit.fromPos.y + 2 * inv * ease * exit.ctrlPos.y + ease * ease * exit.toPos.y,
      inv * inv * exit.fromPos.z + 2 * inv * ease * exit.ctrlPos.z + ease * ease * exit.toPos.z,
    )
    this.controls.target.set(
      THREE.MathUtils.lerp(exit.fromTarget.x, exit.toTarget.x, ease),
      THREE.MathUtils.lerp(exit.fromTarget.y, exit.toTarget.y, ease),
      THREE.MathUtils.lerp(exit.fromTarget.z, exit.toTarget.z, ease),
    )
    const nextFov = THREE.MathUtils.lerp(exit.fromFov, exit.toFov, ease)
    if (Math.abs(nextFov - this.camera.fov) > 0.02) {
      this.camera.fov = nextFov
      this.camera.updateProjectionMatrix()
    }
    this.camera.lookAt(this.controls.target)
    if (exit.t >= exit.duration) {
      const saved = exit.saved
      this.walkExitSwoop = null
      this.camera.position.copy(saved.position)
      this.camera.quaternion.copy(saved.quaternion)
      this.controls.target.copy(saved.target)
      this.camera.fov = saved.fov
      this.camera.near = saved.near
      this.camera.updateProjectionMatrix()
      this.orthoZoom = saved.zoom
      this.setOrtho(saved.ortho)
      this.controls.enabled = saved.enabled
      return false
    }
    return true
  }

  beginEyeView(): void {
    if (this.eyeView) return
    // Drain residual orbit input so it cannot disturb the restored view.
    const damping = this.controls.enableDamping
    this.controls.enableDamping = false
    this.controls.update()
    this.controls.enableDamping = damping
    this.eyeView = { position: this.camera.position.clone(), quaternion: this.camera.quaternion.clone(),
      target: this.controls.target.clone(), ortho: this.orthoOn, zoom: this.orthoZoom,
      fov: this.camera.fov, near: this.camera.near, enabled: this.controls.enabled }
    this.ctx.keys.clear()
    this.eyeFacingSet = false
    this.eyePointer = null
    this.eyePitch = 0
    this.controls.enabled = false
    this.setOrtho(false)
    this.camera.fov = 75
    this.camera.near = 0.05
    this.camera.updateProjectionMatrix()
  }

  setEyePose(x: number, y: number, z: number, yaw: number): void {
    if (!this.eyeView) return
    this.camera.position.set(x, y, z)
    // Face the passenger's direction on entry only. Subsequent route turns
    // move the eye position while leaving the player's own look direction.
    if (!this.eyeFacingSet) {
      this.eyeYaw = yaw
      this.eyeFacingSet = true
    }
    this.aimEyeView()
  }

  lookEyeBy(dx: number, dy: number): void {
    if (!this.eyeView || !this.eyeFacingSet) return
    this.eyeYaw -= dx * 0.003
    this.eyePitch = THREE.MathUtils.clamp(this.eyePitch - dy * 0.003, -Math.PI / 2 + POLAR_EPS, Math.PI / 2 - POLAR_EPS)
    this.aimEyeView()
  }

  private aimEyeView(): void {
    const p = this.camera.position
    const horizontal = Math.cos(this.eyePitch)
    this.controls.target.set(p.x + horizontal * Math.cos(this.eyeYaw), p.y + horizontal * Math.sin(this.eyeYaw), p.z + Math.sin(this.eyePitch))
    this.camera.lookAt(this.controls.target)
  }

  endEyeView(): void {
    const saved = this.eyeView
    if (!saved) return
    this.eyeView = null
    this.eyePointer = null
    this.eyeFacingSet = false
    this.camera.position.copy(saved.position)
    this.camera.quaternion.copy(saved.quaternion)
    this.controls.target.copy(saved.target)
    this.camera.fov = saved.fov
    this.camera.near = saved.near
    this.camera.updateProjectionMatrix()
    this.orthoZoom = saved.zoom
    this.setOrtho(saved.ortho)
    this.controls.enabled = saved.enabled
    this.ctx.keys.clear()
    this.pointerInside = false
  }

  /**
   * Drop any transient camera session state before framing a newly loaded station:
   * exits passenger eye view without restoring the previous station's saved pose,
   * resets orthographic zoom, clears held pan/pointer state, and flushes damping.
   */
  resetForStation(): void {
    if (this.walkExitSwoop) {
      this.camera.near = this.walkExitSwoop.saved.near
      this.camera.fov = this.walkExitSwoop.saved.fov
      this.camera.updateProjectionMatrix()
      this.walkExitSwoop = null
    }
    if (this.walkView) {
      this.camera.near = this.walkView.saved.near
      this.camera.fov = this.walkView.saved.fov
      this.camera.updateProjectionMatrix()
      this.walkView = null
    }
    if (this.eyeView) {
      this.camera.near = this.eyeView.near
      this.camera.updateProjectionMatrix()
      this.eyeView = null
    }
    this.eyePointer = null
    this.eyeFacingSet = false
    this.eyeYaw = 0
    this.eyePitch = 0
    this.orthoZoom = 1
    this.controls.enabled = true
    this.ctx.keys.clear()
    this.pointerInside = false
    this.pointerButtons = 0
    const damping = this.controls.enableDamping
    this.controls.enableDamping = false
    this.controls.update()
    this.controls.enableDamping = damping
  }

  captureView(): {position: THREE.Vector3; quaternion: THREE.Quaternion; target: THREE.Vector3; ortho: boolean; zoom: number} {
    const view = this.walkView?.saved ?? this.eyeView
    return { position: (view?.position ?? this.camera.position).clone(),
      quaternion: (view?.quaternion ?? this.camera.quaternion).clone(),
      target: (view?.target ?? this.controls.target).clone(), ortho: view?.ortho ?? this.orthoOn,
      zoom: view?.zoom ?? this.orthoZoom }
  }

  restoreView(view: ReturnType<CameraSystem['captureView']>): void {
    this.camera.position.copy(view.position)
    this.camera.quaternion.copy(view.quaternion)
    this.controls.target.copy(view.target)
    this.orthoZoom = view.zoom
    this.setOrtho(view.ortho)
    this.controls.update()
    this.syncOrtho()
  }

  /** The block/module meshes the current station made pickable. */
  setPickables(pickables: THREE.Object3D[]): void {
    this.pickables = pickables
  }

  /** The four flat/overhead presets (iso, plan, front, side) plus `custom`. */
  setPreset(name: 'iso' | 'plan' | 'front' | 'side' | 'custom'): void {
    if (this.eyeView || this.walkView || name === 'custom') return
    const c = this.ctx.bounds.getCenter(new THREE.Vector3())
    const dirs: Record<'iso' | 'plan' | 'front' | 'side', THREE.Vector3> = {
      iso: new THREE.Vector3(1, -1.2, 0.85).normalize(),
      plan: new THREE.Vector3(0, 0.001, 1).normalize(),
      front: new THREE.Vector3(0, -1, 0).normalize(),
      side: new THREE.Vector3(1, 0, 0).normalize(),
    }
    const dist = Math.max(40, this.ctx.bounds.getSize(new THREE.Vector3()).length() * 0.9)
    this.controls.target.copy(c)
    this.camera.position.copy(c).addScaledVector(dirs[name], dist)
    if (name === 'plan' || name === 'front' || name === 'side') this.setOrtho(true)
    else this.setOrtho(false)
    this.camera.lookAt(c)
    this.controls.update()
  }

  setOrtho(on: boolean): void {
    this.orthoOn = on
    // Both projections use the shared wheel handler.
    this.controls.enableZoom = false
    this.applyOrtho()
    this.ortho.position.copy(this.camera.position)
    this.ortho.quaternion.copy(this.camera.quaternion)
  }

  /** Rebuild the ortho frustum from the model bounds, the aspect and the zoom. */
  private applyOrtho(): void {
    const base = this.ctx.bounds.getSize(this.tmpSize).length() * 0.7 * this.orthoZoom
    const aspect = this.camera.aspect || 1
    this.ortho.left = -base * aspect
    this.ortho.right = base * aspect
    this.ortho.top = base
    this.ortho.bottom = -base
    // Parallel rays at the bottom of a shallow view can start below grade.
    // Include the pavement behind their origins up to the matching far extent.
    const street = this.ctx.hideUI && !this.ctx.hideGround && !this.ctx.cutaway &&
      normalizeSkyStyle(this.ctx.stationData?.skyStyle) !== 'clouds'
    this.ortho.near = street && this.camera.position.z > GROUND_Z + 1 ? -this.ortho.far : 0.1
    this.ortho.updateProjectionMatrix()
  }

  /** Mirror the perspective camera into the ortho one and refit the frustum. */
  syncOrtho(): void {
    this.ortho.position.copy(this.camera.position)
    this.ortho.quaternion.copy(this.camera.quaternion)
    this.applyOrtho()
  }

  /** Zoom either projection while OrbitControls can continue a middle drag. */
  private onWheel = (e: WheelEvent): void => {
    e.preventDefault()
    if (this.eyeView || this.walkView) return
    if (this.walkExitSwoop) this.cancelWalkExitSwoop()
    this.zoomBy(Math.exp(e.deltaY * 0.001))
  }

  /** Wheel and two-finger pinch share the same limits in both projections. */
  zoomBy(factor: number): void {
    if (this.eyeView || this.walkView || !Number.isFinite(factor) || factor <= 0) return
    if (this.orthoOn) {
      this.orthoZoom = THREE.MathUtils.clamp(this.orthoZoom * factor, 0.03, 16)
      this.applyOrtho()
      return
    }

    const offset = this.camera.position.clone().sub(this.controls.target)
    const distance = THREE.MathUtils.clamp(offset.length() * factor, this.controls.minDistance, this.controls.maxDistance)
    this.camera.position.copy(this.controls.target).add(offset.setLength(distance))
    this.controls.update()
  }

  /** Track the pointer for the edge pan. Outside the canvas the pan stops. */
  private onEyePointerDown = (e: PointerEvent): void => {
    if (this.eyeView && e.pointerType !== 'touch') this.eyePointer = [e.clientX, e.clientY]
  }

  private onEdgePointerMove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') { this.pointerInside = false; return }
    if (this.eyeView) {
      if (e.buttons === 0) { this.eyePointer = null; return }
      if (this.eyePointer) this.lookEyeBy(e.clientX - this.eyePointer[0], e.clientY - this.eyePointer[1])
      this.eyePointer = [e.clientX, e.clientY]
      return
    }
    const rect = this.canvas.getBoundingClientRect()
    this.pointerX = e.clientX - rect.left
    this.pointerY = e.clientY - rect.top
    this.pointerButtons = e.buttons
    this.pointerInside =
      this.pointerX >= 0 && this.pointerY >= 0 && this.pointerX <= rect.width && this.pointerY <= rect.height
  }

  private onEdgePointerLeave = (): void => {
    this.eyePointer = null
    this.pointerInside = false
    this.pointerButtons = 0
  }

  /** Keep the button state fresh so a released orbit never leaves the pan off. */
  private onEdgePointerUp = (e: PointerEvent): void => {
    if (e.buttons === 0) this.eyePointer = null
    this.pointerButtons = e.buttons
  }

  frame(): void {
    if (this.eyeView || this.walkView) return
    const c = this.ctx.bounds.getCenter(new THREE.Vector3())
    // Keep the plan centre, but follow the edited storey vertically. The old
    // bounds centre made the camera stay on the station's fixed -8/-4/0/4 m
    // grid when the height baseline moved. Translate the camera with the aim
    // point so changing storeys preserves the user's orbit and zoom.
    c.z = this.ctx.activeZ + 1
    const delta = c.sub(this.controls.target)
    this.controls.target.add(delta)
    this.camera.position.add(delta)
    this.controls.update()
  }

  /**
   * Snap the camera to look along a world direction (from the station toward
   * the camera). The view cube's face clicks pass a face normal, its corner
   * clicks a corner vector. `useOrtho` picks the projection: faces are true
   * projections, corners an isometric perspective.
   */
  setViewDirection(dir: THREE.Vector3, useOrtho: boolean): void {
    if (this.eyeView || this.walkView) return
    const c = this.ctx.bounds.getCenter(new THREE.Vector3())
    const dist = Math.max(40, this.ctx.bounds.getSize(new THREE.Vector3()).length() * 0.9)
    const d = dir.clone().normalize()
    // The camera is Z-up, so looking straight along ±Z makes `lookAt`
    // degenerate; a hair off-axis keeps the roll defined and still reads as a
    // top / bottom view.
    if (Math.abs(d.x) < 1e-3 && Math.abs(d.y) < 1e-3) d.x = 1e-3
    d.normalize()
    this.controls.target.copy(c)
    this.camera.position.copy(c).addScaledVector(d, dist)
    this.camera.lookAt(c)
    this.controls.update()
    this.setOrtho(useOrtho)
  }

  /**
   * Orbit from a pointer drag on the view cube: yaw turns around world Z,
   * pitch around the screen-right axis, and the elevation stops just short of
   * the poles so the view never flips.
   */
  orbitBy(dxPx: number, dyPx: number): void {
    if (this.eyeView || this.walkView) return
    const offset = this.camera.position.clone().sub(this.controls.target)
    const up = new THREE.Vector3(0, 0, 1)
    offset.applyAxisAngle(up, -dxPx * 0.008)
    const forward = offset.clone().normalize()
    const right = new THREE.Vector3().crossVectors(up, forward)
    if (right.lengthSq() < 1e-8) right.set(1, 0, 0)
    right.normalize()
    offset.applyAxisAngle(right, -dyPx * 0.008)
    const len = offset.length()
    this.placeAt(Math.atan2(offset.y, offset.x), Math.acos(THREE.MathUtils.clamp(offset.z / len, -1, 1)))
  }

  /**
   * Put the camera at an azimuth and polar angle from its target, at the distance it
   * already stands — the tail of the orbit drag, which is **a swing around the aim, not
   * away from it**. The polar angle is clamped a hair short of the poles (`POLAR_EPS`),
   * where the azimuth stops meaning anything and the view would flip.
   */
  private placeAt(theta: number, phi: number): void {
    const target = this.controls.target
    const offset = this.camera.position.clone().sub(target)
    const len = offset.length()
    if (len < 1e-6) return
    const p = THREE.MathUtils.clamp(phi, POLAR_EPS, Math.PI - POLAR_EPS)
    offset.set(len * Math.sin(p) * Math.cos(theta), len * Math.sin(p) * Math.sin(theta), len * Math.cos(p))
    this.camera.position.copy(target).add(offset)
    this.camera.lookAt(target)
    this.controls.update()
  }

  /**
   * The perspective lens, in degrees — the camera's own vertical field of view, which is
   * the one number the nav cube's slider shows and the one it writes back through
   * `setFov`.
   *
   * Degrees rather than a percentage of `DEFAULT_FOV`, because that is the unit the value
   * is *for*: a lens is quoted in degrees (a shooter's 90, a wide-angle's 100) and the
   * distortion at either end is a property of the angle itself, so a percentage only
   * added a conversion between the number on screen and the number anyone compares it to.
   *
   * The **flat presets are unaffected**: they draw through the orthographic camera, whose
   * field of view is its own frustum (`orthoZoom`, on the wheel), so this is a perspective
   * lens control.
   */
  fov(): number {
    return this.camera.fov
  }

  /**
   * Set the lens, in degrees. Clamped to the slider's own range (`FOV_MIN_DEG` /
   * `FOV_MAX_DEG`) here as well as on the slider, so no caller can push the view to a
   * lens nothing can be read through.
   *
   * A non-finite angle is **refused rather than clamped**: `MathUtils.clamp` passes a NaN
   * straight through, and a NaN `fov` makes the projection matrix NaN and draws nothing at
   * all, so the lens stays where it was instead of the station disappearing.
   */
  setFov(deg: number): void {
    if (!Number.isFinite(deg)) return
    this.camera.fov = THREE.MathUtils.clamp(deg, FOV_MIN_DEG, FOV_MAX_DEG)
    this.camera.updateProjectionMatrix()
  }

  /**
   * Pan input for this frame. WASD (Shift = faster) plus the mouse edge band:
   * a pointer within `EDGE_PAN_PX` of an edge pushes that way, ramped by how
   * deep it sits in the band so the motion starts gently, and a corner pushes
   * both axes together. The middle button orbits the camera, so its drag does
   * not also pan.
   */
  private panInput(): { forward: number; strafe: number } {
    let forward = 0
    let strafe = 0
    if (this.ctx.keys.has('w')) forward += 1
    if (this.ctx.keys.has('s')) forward -= 1
    if (this.ctx.keys.has('d')) strafe += 1
    if (this.ctx.keys.has('a')) strafe -= 1
    if (this.edgeScrolling && this.pointerInside && (this.pointerButtons & 4) === 0) {
      const ramp = (d: number): number => THREE.MathUtils.clamp((EDGE_PAN_PX - d) / EDGE_PAN_PX, 0, 1)
      const left = ramp(this.pointerX)
      const right = ramp(this.canvasW - this.pointerX)
      const top = ramp(this.pointerY)
      const bottom = ramp(this.canvasH - this.pointerY)
      strafe += right - left
      forward += top - bottom
    }
    return {
      forward: THREE.MathUtils.clamp(forward, -1, 1),
      strafe: THREE.MathUtils.clamp(strafe, -1, 1),
    }
  }

  setEdgeScrolling(on: boolean): void {
    this.edgeScrolling = on
    if (!on) {
      this.pointerInside = false
      this.pointerButtons = 0
    }
  }

  /** Visible vertical world span (m) at the target plane, shared by pan and pixel-pan math. */
  private visibleSpan(): number {
    if (this.orthoOn) return 2 * Math.max(0.1, this.ortho.top)
    const distance = Math.max(1e-3, this.camera.position.distanceTo(this.controls.target))
    return 2 * distance * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) * 0.5)
  }

  /**
   * Metres per second a camera pan travels. Normal, Shift+WASD (3×), and Alt+WASD (1/3×)
   * scale inversely with zoom when zoomed in (2× zoom-in = 2× world m/s) and stay
   * proportional to visible span when zoomed out.
   * Both pans share it (WASD across the ground and Ctrl+Q/E up the vertical).
   */
  private moveSpeed(): number {
    return cameraMoveSpeed(this.visibleSpan(), this.ctx.keys.has('shift'), this.ctx.keys.has('alt'))
  }

  /**
   * Pan camera and aim across the ground plane by fractions of the visible frustum
   * height, matching Unity's `StationCameraController.PanByPixels` scaled by
   * viewport height. Moving eye and target together preserves orbit angle and zoom.
   */
  panByScreenFraction(rightFraction: number, forwardFraction: number): void {
    if (this.eyeView || this.walkView || !Number.isFinite(rightFraction) || !Number.isFinite(forwardFraction)) return
    if (rightFraction === 0 && forwardFraction === 0) return
    const span = this.visibleSpan()
    const dir = new THREE.Vector3()
    this.camera.getWorldDirection(dir)
    dir.z = 0
    if (dir.lengthSq() < 1e-6) {
      dir.set(0, 1, 0).applyQuaternion(this.camera.quaternion)
      dir.z = 0
    }
    if (dir.lengthSq() < 1e-12) dir.set(0, 1, 0)
    dir.normalize()
    const right = new THREE.Vector3(dir.y, -dir.x, 0)
    const move = new THREE.Vector3()
      .addScaledVector(right, rightFraction * span)
      .addScaledVector(dir, forwardFraction * span)
    this.camera.position.add(move)
    this.controls.target.add(move)
    this.controls.update()
  }

  /**
   * Move the camera across the world's XY plane. `panInput` blends WASD (Shift
   * = faster) with the mouse edge band; the pan is camera-relative, so it
   * follows the orbit. Q/E are the layer step and live in the app; the camera's
   * own vertical pair is Ctrl+Q / Ctrl+E (`panCameraVertical`).
   */
  panCamera(dt: number): void {
    if (this.eyeView || this.walkView || dt <= 0) return
    const { forward, strafe } = this.panInput()
    if (forward === 0 && strafe === 0) return
    const dir = new THREE.Vector3()
    this.camera.getWorldDirection(dir)
    dir.z = 0
    if (dir.lengthSq() < 1e-6) {
      // At the plan preset, forward has no horizontal component. Use the
      // camera's screen-up axis instead of a world-axis guess, so WASD keeps
      // following the visible orientation even at the top-view singularity.
      dir.set(0, 1, 0).applyQuaternion(this.camera.quaternion)
      dir.z = 0
    }
    dir.normalize()
    // Screen right = forward x up (up is +z): (dx,dy,0) x (0,0,1) = (dy,-dx,0).
    const right = new THREE.Vector3(dir.y, -dir.x, 0)
    // Scale with zoom: a zoomed-in view pans metres per second, a zoomed-out
    // view crosses the station. Shift multiplies it.
    const speed = this.moveSpeed()
    const move = new THREE.Vector3()
      .addScaledVector(dir, forward * speed * dt)
      .addScaledVector(right, strafe * speed * dt)
    // Move target and camera together so the orbit offset is preserved.
    this.camera.position.add(move)
    this.controls.target.add(move)
    this.controls.update()
  }

  /**
   * Ctrl+E / Ctrl+Q: raise and lower the view along world Z, at the ground pan's
   * own rate (`moveSpeed`, Shift faster). **The camera and the point it aims at
   * move together**, exactly as `panCamera` moves them across the ground.
   *
   * Moving both is what holds the *view angle*: the offset between the camera and
   * its aim is never touched, so the station is seen from the same elevation,
   * the same distance and the same bearing, and simply slides up or down the
   * screen. Aiming the camera alone — the pan's own `controls.target` line left
   * out — would instead tilt the view onto a steeper or flatter angle, which is
   * a different control.
   *
   * Nothing clamps it and nothing needs to: the orbit distance is unchanged by a
   * move in which camera and target step together, so `OrbitControls`' own
   * `minDistance`/`maxDistance` never come into it, and the view is bounded only
   * by letting the key go (`Home` frames the station again). WASD shifts the same
   * world the same way on the other two axes.
   *
   * The pan is held under `PAN_UP` / `PAN_DOWN` (`SceneSystem.ts`): the intent,
   * not a key, because the keyboard's Ctrl+E / Ctrl+Q and the nav cube's two
   * arrows both hold it — one action, two sources, one rate. A plain Q/E adds
   * neither, because that letter is the storey step in the app.
   */
  panCameraVertical(dt: number): void {
    if (this.eyeView || this.walkView || dt <= 0) return
    let lift = 0
    if (this.ctx.keys.has(PAN_UP)) lift += 1
    if (this.ctx.keys.has(PAN_DOWN)) lift -= 1
    if (lift === 0) return
    const step = lift * this.moveSpeed() * dt
    // Camera and target together, so the orbit offset — the view angle — is
    // preserved by the move.
    this.camera.position.z += step
    this.controls.target.z += step
    this.controls.update()
  }

  /** Every tool query during this dispatch reads the same visible scene and ray. */
  withPointerPick<T>(action: () => T): T {
    if (this.pointerPicks) return action()
    const previous = this.pointerPicks
    this.pointerPicks = new Map()
    try { return action() } finally { this.pointerPicks = previous }
  }

  private collectPointerPick(clientX: number, clientY: number) {
    const rect = this.canvas.getBoundingClientRect()
    this.raycaster.setFromCamera(new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    ), this.activeCamera())
    const blocks = new Set(this.pickables.filter(visibleThroughParents))
    const groups = this.modules?.moduleMeshes.children.filter(visibleThroughParents) ?? []
    // Outdoor paving is instanced: its meshes are the pick targets, and a hit's
    // `instanceId` names the tile through the bucket's id table.
    const surfaceMeshes = this.modules?.surfaceMeshes?.().filter(visibleThroughParents) ?? []
    const roots = new Set<THREE.Object3D>([...blocks, ...groups, ...surfaceMeshes])
    // A lift surface can be both a block target and a descendant of a module.
    // Traverse overlapping roots once, then classify their shared intersections.
    const independent = [...roots].filter(root => {
      for (let parent = root.parent; parent; parent = parent.parent) if (roots.has(parent)) return false
      return true
    })
    const ray = this.raycaster.ray.clone()
    let intersections: {
      blockHits: THREE.Intersection[]
      moduleHits: Array<{ hit: THREE.Intersection; moduleId: string; moduleType: string }>
    } | undefined
    // Plane-only tools need the ray but no geometry traversal. Other queries
    // lazily resolve the same intersections once for this sampled position.
    const resolve = () => {
      if (intersections) return intersections
      this.raycaster.ray.copy(ray)
      const mask = this.raycaster.layers.mask
      this.raycaster.layers.enable(BATCH_SOURCE_LAYER)
      let hits: THREE.Intersection[]
      try {
        const raw = this.raycaster.intersectObjects(independent, true)
        let hadNonFinite = false
        hits = []
        for (const hit of raw) {
          if (!Number.isFinite(hit.distance)) { hadNonFinite = true; continue }
          if (visibleThroughParents(hit.object)) hits.push(hit)
        }
        if (hadNonFinite) hits.sort((a, b) => a.distance - b.distance)
      }
      finally { this.raycaster.layers.mask = mask }
      const blockHits: THREE.Intersection[] = []
      const moduleHits: Array<{ hit: THREE.Intersection; moduleId: string; moduleType: string }> = []
      for (const hit of hits) {
        let block = false
        let module: THREE.Object3D | null = null
        for (let node: THREE.Object3D | null = hit.object; node; node = node.parent) {
          if (blocks.has(node)) block = true
          if (typeof node.userData.moduleId === 'string') module = node
        }
        let moduleId = typeof module?.userData.moduleId === 'string' ? module.userData.moduleId as string : null
        let moduleType = module?.userData.moduleType as string | undefined
        if (moduleId === null && hit.object.userData.surfaceInstance === true && hit.instanceId !== undefined) {
          const ids = hit.object.userData.surfaceModuleIds as string[] | undefined
          if (ids && ids[hit.instanceId] !== undefined) {
            moduleId = ids[hit.instanceId]
            moduleType = hit.object.userData.surfaceModuleType as string | undefined
          }
        }
        if (block) blockHits.push(hit)
        if (moduleId !== null) moduleHits.push({ hit, moduleId, moduleType: moduleType ?? '' })
      }
      return intersections = { blockHits, moduleHits }
    }
    return { ray, groups, get blockHits() { return resolve().blockHits }, get moduleHits() { return resolve().moduleHits } }
  }

  private pointerPick(clientX: number, clientY: number) {
    const key = `${clientX},${clientY}`
    const held = this.pointerPicks?.get(key)
    if (held) return held
    const picked = this.collectPointerPick(clientX, clientY)
    this.pointerPicks?.set(key, picked)
    return picked
  }

  /**
   * The pointer's answer, in whole cells: the block hit and the block a placement
   * against it takes. The cell math is `pickCells` (pure, and pinned by
   * `test/pick-cell.test.mjs`) because the drawn mesh under the pointer is not
   * always axis-aligned: the block under a 楼梯 / 扶梯 is a wedge whose top is the
   * run's slope, and every exposed block edge is rounded, so a raw
   * `cell + face.normal` asks for a fractional block no tool can address again.
   */
  pick(clientX: number, clientY: number, workPlaneZ: number, includeObjects = false): PickResult | null {
    const { ray, blockHits, moduleHits } = this.pointerPick(clientX, clientY)
    // Structural decks answer for every tool; construction can also target the
    // nearest visible object. Both read this event's shared intersections.
    // Support/collision legality belongs to placement validation.
    const object = includeObjects ? moduleHits[0] : moduleHits.find(entry => entry.moduleType === 'track')
    const deck = object?.hit
    const hit = deck && (!blockHits[0] || deck.distance < blockHits[0].distance) ? deck : blockHits[0]
    if (hit) {
      const p = hit.point
      const n = hit.face
        ? hit.face.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld)).normalize()
        : new THREE.Vector3(0, 0, 1)
      const picked = pickCells([p.x, p.y, p.z], [n.x, n.y, n.z])
      const owner = hit.object.userData.tileHits?.get(hit.faceIndex)
      if (owner) {
        if (owner.groundFace) {
          picked.normal = [...owner.normal] as [number, number, number]
          picked.place = [picked.cell[0], picked.cell[1], picked.cell[2] + picked.normal[2]]
        } else {
          picked.cell = [...owner.cell] as [number,number,number]
          picked.normal = [...owner.normal] as [number,number,number]
          picked.place = picked.cell.map((v,i) => v+picked.normal[i]) as [number,number,number]
        }
      }
      const result: PickResult = {
        cell: picked.cell, solid: true, normal: picked.normal, place: picked.place, point: [p.x, p.y, p.z],
        ...(owner?.groundFace ? { groundFace: owner.groundFace } : {}),
      }
      if (includeObjects && hit === deck && object) {
        result.moduleId = object.moduleId
        if (object.moduleType === 'exit') {
          const liftId = this.exitLiftId(hit.object)
          if (liftId) result.exitLiftId = liftId
        }
      }
      return result
    }
    // Work plane (§9.5): the floor plane of the active level, infinite.
    // Outside the materialized ground window at grade (when ground is visible),
    // untouched virtual street still acts as a solid floor so block/wall adds
    // land on top of the street (z = 1) anywhere on the grid and grow the slab.
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -(workPlaneZ + 1))
    const p = new THREE.Vector3()
    const data = this.ctx.stationData
    let groundPlane: PickResult | undefined
    if (workPlaneZ > GROUND_Z && !this.ctx.hideGround && data !== null) {
      const gPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -(GROUND_Z + 1))
      const gp = new THREE.Vector3()
      if (ray.intersectPlane(gPlane, gp)) {
        const gCell: [number, number, number] = [Math.floor(gp.x), Math.floor(gp.y), GROUND_Z]
        if (virtualSolidAt(data.cells, data.modules, gCell[0], gCell[1], GROUND_Z)) {
          groundPlane = {
            cell: gCell,
            solid: true,
            normal: [0, 0, 1],
            place: [gCell[0], gCell[1], GROUND_Z + 1],
            point: [gp.x, gp.y, gp.z],
          }
        }
      }
    }
    if (ray.intersectPlane(plane, p)) {
      const cell: [number, number, number] = [Math.floor(p.x), Math.floor(p.y), workPlaneZ]
      const onVirtualGround = workPlaneZ === GROUND_Z && !this.ctx.hideGround &&
        data !== null && virtualSolidAt(data.cells, data.modules, cell[0], cell[1], GROUND_Z)
      const place: [number, number, number] = onVirtualGround ? [cell[0], cell[1], workPlaneZ + 1] : cell
      return {
        cell,
        solid: onVirtualGround,
        normal: [0, 0, 1],
        place,
        point: [p.x, p.y, p.z],
        ...(groundPlane ? { groundPlane } : {}),
      }
    }
    return groundPlane ?? null
  }

  /**
   * Pick a Pegman drop point: in Camera Mode (`allFloors = true`), raycasts any visible 3D floor;
   * in normal level-sliced view (`allFloors = false`), intersects the active highlighted floor surface (`workPlaneZ + 1`)
   * so ghosted upper storeys never steal the drop target.
   */
  pickWalkPoint(
    clientX: number,
    clientY: number,
    workPlaneZ: number,
    allFloors = false,
  ): { x: number; y: number; z: number; yaw: number } | null {
    const picked = allFloors
      ? this.pick(clientX, clientY, workPlaneZ, true)
      : this.pickHorizontalPlane(clientX, clientY, workPlaneZ + 1, workPlaneZ)
    if (!picked) return null
    const dir = new THREE.Vector3()
    this.activeCamera().getWorldDirection(dir)
    const yaw = Math.hypot(dir.x, dir.y) > 1e-4 ? Math.atan2(dir.y, dir.x) : 0
    return { x: picked.point[0], y: picked.point[1], z: picked.point[2], yaw }
  }

  /** Pointer intersection at a fitting's height, independent of blocks beneath it. */
  pickHorizontalPlane(clientX: number, clientY: number, height: number, anchorZ: number): PickResult | null {
    const { ray } = this.pointerPick(clientX, clientY)
    const point = new THREE.Vector3()
    if (!ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -height), point)) return null
    const cell: [number, number, number] = [Math.floor(point.x), Math.floor(point.y), anchorZ]
    return { cell, place: cell, solid: false, normal: [0, 0, 1], point: [point.x, point.y, point.z] }
  }

  /** Pointer intersection against a vertical wall plane (`x = planeCoord` or `y = planeCoord`). */
  pickVerticalPlane(
    clientX: number,
    clientY: number,
    axis: 'x' | 'y',
    planeCoord: number,
    anchorCoord: number,
  ): [number, number, number] | null {
    const { ray } = this.pointerPick(clientX, clientY)
    const dirComp = axis === 'x' ? ray.direction.x : ray.direction.y
    if (Math.abs(dirComp) < 0.05) return null
    const origComp = axis === 'x' ? ray.origin.x : ray.origin.y
    const t = (planeCoord - origComp) / dirComp
    if (!Number.isFinite(t) || t <= 0 || t > 500) return null
    const px = ray.origin.x + ray.direction.x * t
    const py = ray.origin.y + ray.direction.y * t
    const pz = ray.origin.z + ray.direction.z * t
    return axis === 'x'
      ? [anchorCoord, Math.floor(py), Math.floor(pz)]
      : [Math.floor(px), anchorCoord, Math.floor(pz)]
  }

  activeCamera(): THREE.Camera {
    return this.orthoOn ? this.ortho : this.camera
  }

  /**
   * The id of the placed module under the pointer, found from its drawn meshes
   * rather than its collision envelope. Large equipment (an exit head-house) is
   * drawn far past the box it reserves, so a click on the visible model would
   * otherwise miss it and land on the floor beyond. Only visible modules count,
   * matching the level slicing. Null over bare floor or station geometry.
   */
  pickModule(clientX: number, clientY: number, psdCoverSupport = false): string | null {
    return this.pickModuleSurfaceHit(clientX, clientY, psdCoverSupport)?.moduleId ?? null
  }

  /**
   * Forgiving equipment targeting for ramps: stair treads have gaps, so the
   * exact mesh ray can fall through to the floor even though the pointer is
   * plainly inside the stair's rendered footprint. Only the caller's eligible
   * modules are considered, and a nearer station block still occludes them.
   */
  pickModuleInBounds(clientX: number, clientY: number, moduleIds: ReadonlySet<string>): string | null {
    const { ray, blockHits, moduleHits, groups } = this.pointerPick(clientX, clientY)
    const surfaces = new Map<string, THREE.Intersection>()
    for (const entry of moduleHits) if (!surfaces.has(entry.moduleId)) surfaces.set(entry.moduleId, entry.hit)
    const point = new THREE.Vector3()
    let nearest: { id: string; distance: number } | null = null
    for (const group of groups) {
      const id = group.userData.moduleId
      if (typeof id !== 'string' || !moduleIds.has(id) || !visibleThroughParents(group)) continue
      // A run's large bounds can start in front of a block even when its
      // actual tread/rail surface is behind that block. Forgiving a mesh gap
      // must not override an exact, occluded surface hit from the same ray.
      const surface = surfaces.get(id)
      if (surface && blockHits[0] && blockHits[0].distance + 1e-4 < surface.distance) continue
      const yaw = outlineYaw(group)
      const bounds = orientedBounds(group, yaw, { excludeExitLift: group.userData.moduleType === 'exit' })
      const hit = intersectOrientedBounds(ray, bounds, yaw, point)
      if (!hit) continue
      const distance = ray.origin.distanceTo(hit)
      if (blockHits.length > 0 && blockHits[0]!.distance + 1e-4 < distance) continue
      if (!nearest || distance < nearest.distance) nearest = { id, distance }
    }
    return nearest?.id ?? null
  }

  private exitLiftId(object: THREE.Object3D): string | undefined {
    for (let part: THREE.Object3D | null = object; part; part = part.parent) {
      if (typeof part.userData.exitLiftId === 'string') return part.userData.exitLiftId
      if (part.userData.moduleId) break
    }
    return undefined
  }

  private roadFixtureOf(object: THREE.Object3D): RoadFixtureHit | undefined {
    for (let part: THREE.Object3D | null = object; part; part = part.parent) {
      const fixture = part.userData.roadFixture as RoadFixtureHit | undefined
      if (fixture && typeof fixture.roadId === 'string' && typeof fixture.key === 'string') return fixture
      if (part.userData.moduleId) break
    }
    return undefined
  }

  /** Actual visible surface, so a booth-mounted sign snaps to the frame under the ray. */
  pickModuleHit(clientX: number, clientY: number): { moduleId: string; point: [number, number, number]; roadFixture?: RoadFixtureHit } | null {
    const hit = this.pickModuleSurfaceHit(clientX, clientY)
    return hit ? { moduleId: hit.moduleId, point: hit.point, ...(hit.roadFixture ? { roadFixture: hit.roadFixture } : {}) } : null
  }

  /** The visible module face and normal, used by the face-aware 材质 brush. */
  pickModuleSurfaceHit(clientX: number, clientY: number, psdCoverSupport = false): { moduleId: string; point: [number, number, number]; normal: [number, number, number]; roadFixture?: RoadFixtureHit } | null {
    const { ray, blockHits, moduleHits, groups: shown } = this.pointerPick(clientX, clientY)
    const first = moduleHits[0]
    const modHit = first?.hit ?? null
    const moduleId = (first?.moduleType === 'exit' && modHit ? this.exitLiftId(modHit.object) : undefined) ?? first?.moduleId ?? null
    const roadFixture = first?.moduleType === 'road' && modHit ? this.roadFixtureOf(modHit.object) : undefined
    // Cover placement targets the end panel even through a glazing/frame seam.
    // Reuse this event's ray and keep the actual trimmed model bounds (§5.7).
    let supportHit: { moduleId: string; point: THREE.Vector3; distance: number } | null = null
    if (psdCoverSupport) {
      const point = new THREE.Vector3()
      for (const group of shown) {
        if (group.userData.moduleType !== 'psd-end' || typeof group.userData.moduleId !== 'string') continue
        const yaw = outlineYaw(group)
        const bounds = orientedBounds(group, yaw)
        if (!intersectOrientedBounds(ray, bounds, yaw, point)) continue
        const distance = ray.origin.distanceTo(point)
        if (modHit && distance >= modHit.distance) continue
        if (!supportHit || distance < supportHit.distance) supportHit = { moduleId: group.userData.moduleId, point: point.clone(), distance }
      }
    }
    if ((!modHit || !moduleId) && !supportHit) return null
    // A block nearer the camera occludes the module: never select through a wall.
    if (supportHit) {
      if (blockHits.length > 0 && blockHits[0].distance < supportHit.distance) return null
      return { moduleId: supportHit.moduleId, point: [supportHit.point.x, supportHit.point.y, supportHit.point.z], normal: [0, 0, 1] }
    }
    if (!modHit || !moduleId) return null
    if (blockHits.length > 0 && blockHits[0].distance < modHit.distance) return null
    const normal = modHit.face?.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(modHit.object.matrixWorld)).normalize()
      ?? new THREE.Vector3(0, 0, 1)
    return { moduleId, point: [modHit.point.x, modHit.point.y, modHit.point.z], normal: [normal.x, normal.y, normal.z], ...(roadFixture ? { roadFixture } : {}) }
  }

  /**
   * A forgiving target around visible roof slabs. Their actual mesh is only 25 cm
   * thick, so a precise ray hit can be hard at shallow camera angles; the projected
   * mesh bounds get a small pixel margin while nearer blocks still occlude the snap.
   */
  pickRoofModuleNear(
    clientX: number,
    clientY: number,
    moduleIds: ReadonlySet<string>,
    radiusPx = 24,
  ): { moduleId: string; point: [number, number, number] } | null {
    const rect = this.canvas.getBoundingClientRect()
    const sx = clientX - rect.left
    const sy = clientY - rect.top
    const camera = this.activeCamera()
    const { ray, blockHits, groups } = this.pointerPick(clientX, clientY)
    let nearest: { moduleId: string; point: [number, number, number]; screenDistance: number } | null = null
    const projected = new THREE.Vector3()
    for (const group of groups) {
      const moduleId = group.userData.moduleId
      if (typeof moduleId !== 'string' || !moduleIds.has(moduleId) || !group.visible) continue
      const yaw = outlineYaw(group)
      const bounds = orientedBounds(group, yaw)
      if (bounds.isEmpty()) continue
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (const corner of orientedBoxCorners(bounds, yaw)) {
        projected.copy(corner).project(camera)
        const px = ((projected.x + 1) / 2) * rect.width
        const py = ((1 - projected.y) / 2) * rect.height
        minX = Math.min(minX, px)
        maxX = Math.max(maxX, px)
        minY = Math.min(minY, py)
        maxY = Math.max(maxY, py)
      }
      const dx = Math.max(minX - sx, 0, sx - maxX)
      const dy = Math.max(minY - sy, 0, sy - maxY)
      const screenDistance = Math.hypot(dx, dy)
      if (screenDistance > radiusPx || (nearest && screenDistance >= nearest.screenDistance)) continue

      const planePoint = new THREE.Vector3()
      const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -bounds.max.z)
      if (!ray.intersectPlane(plane, planePoint)) continue
      const planeDistance = ray.origin.distanceTo(planePoint)
      if (blockHits.length > 0 && blockHits[0].distance + 1e-4 < planeDistance) continue
      nearest = { moduleId, point: [planePoint.x, planePoint.y, bounds.max.z], screenDistance }
    }
    return nearest ? { moduleId: nearest.moduleId, point: nearest.point } : null
  }

  /**
   * The horizontal direction the camera is looking **from**, as a world step — the
   * value `moduleAt`'s `facing` wants. It is the
   * second half of a pick: a mesh answers *which* piece the pointer is on, but the
   * only cell that can hold two of them — a back-to-back 电视 pair — is one object
   * from two sides, and a caller that resolves a module from the **cell** rather
   * than from the drawn mesh has to say which face it meant.
   *
   * A camera looks the same way all over the screen, so one value serves the whole
   * frame, and `getWorldDirection` is right for both cameras the viewport swaps
   * between: the perspective one and the orthographic one, whose view direction is
   * constant by definition. The sign is the trap — see `facingFrom`.
   */
  pickFacing(): [number, number] {
    return facingFrom(this.activeCamera())
  }

  zoneAt(clientX: number, clientY: number, workPlaneZ: number): [number, number, number] | null {
    const r = this.pick(clientX, clientY, workPlaneZ)
    return r ? r.cell : null
  }

  resize(w: number, h: number): void {
    this.canvasW = w
    this.canvasH = h
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    if (this.orthoOn) this.applyOrtho()
  }

  override dispose(): void {
    this.canvas.removeEventListener('wheel', this.onWheel)
    this.canvas.removeEventListener('pointermove', this.onEdgePointerMove)
    this.canvas.removeEventListener('pointerdown', this.onEyePointerDown)
    this.canvas.removeEventListener('pointerleave', this.onEdgePointerLeave)
    this.canvas.removeEventListener('pointerup', this.onEdgePointerUp)
    // OrbitControls wires its own pointer/wheel/contextmenu listeners onto the
    // canvas; without this they survive the scene and keep the camera alive.
    this.controls.dispose()
  }
}
