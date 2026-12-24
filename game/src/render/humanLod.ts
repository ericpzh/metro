import * as THREE from 'three'
import type { ModelDetail } from './detailPolicy.ts'

/** Canonical adult height (m) used to convert world distance to projected screen-height fraction. */
export const HUMAN_LOD_REF_HEIGHT = 1.70
/** Screen-height fraction below which a Near human drops to Far (Low) LOD (~57 m at 45° FOV, ~32 px at 900p). */
export const HUMAN_LOD_DROP_FRAC = 0.036
/** Screen-height fraction above which a Far human promotes back to Near (Active) LOD (~47 m at 45° FOV, ~40 px at 900p). */
export const HUMAN_LOD_PROMOTE_FRAC = 0.044

export interface HumanLodCamera {
  readonly active: boolean
  readonly x: number
  readonly y: number
  readonly z: number
  readonly ortho: boolean
  /** Vertical world span: `orthoHeight` for orthographic, or `2 * tan(fov/2)` for perspective. */
  readonly viewScale: number
}

const INACTIVE_CAMERA: HumanLodCamera = {
  active: false,
  x: 0,
  y: 0,
  z: 0,
  ortho: false,
  viewScale: 0,
}

const camWorldPos = new THREE.Vector3()

/** Extract distance-LOD projection parameters from the active camera without per-frame allocations. */
export function readHumanLodCamera(camera: THREE.Camera | undefined): HumanLodCamera {
  if (!camera) return INACTIVE_CAMERA
  camera.getWorldPosition(camWorldPos)
  if ((camera as THREE.OrthographicCamera).isOrthographicCamera) {
    const ortho = camera as THREE.OrthographicCamera
    const span = Math.abs(ortho.top - ortho.bottom) / Math.max(1e-4, ortho.zoom || 1)
    return {
      active: true,
      x: camWorldPos.x,
      y: camWorldPos.y,
      z: camWorldPos.z,
      ortho: true,
      viewScale: span,
    }
  }
  const persp = camera as THREE.PerspectiveCamera
  const fovRad = THREE.MathUtils.degToRad((persp.fov || 45) / Math.max(1e-4, persp.zoom || 1))
  return {
    active: true,
    x: camWorldPos.x,
    y: camWorldPos.y,
    z: camWorldPos.z,
    ortho: false,
    viewScale: 2 * Math.tan(fovRad * 0.5),
  }
}

/**
 * Decide whether a human at `(x, y, z)` should render in the `far` (`low`) pool.
 * - On `low` quality or without a camera: stays in the primary pool (`false`).
 * - On a ghosted non-active storey (`otherLevel`): always uses `far` (`true`).
 * - Otherwise compares `HUMAN_LOD_REF_HEIGHT / span` against `[DROP, PROMOTE]` with hysteresis.
 */
export function useFarHumanLod(
  activeDetail: ModelDetail,
  cam: HumanLodCamera,
  x: number,
  y: number,
  z: number,
  otherLevel: boolean,
  wasFar: boolean,
): boolean {
  if (activeDetail === 'low' || !cam.active || cam.viewScale <= 0) return false
  if (otherLevel) return true
  const span = cam.ortho
    ? cam.viewScale
    : Math.hypot(x - cam.x, y - cam.y, z - cam.z) * cam.viewScale
  if (span <= 1e-4) return false
  const frac = HUMAN_LOD_REF_HEIGHT / span
  return wasFar ? frac < HUMAN_LOD_PROMOTE_FRAC : frac < HUMAN_LOD_DROP_FRAC
}
