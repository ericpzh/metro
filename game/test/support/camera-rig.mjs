// A live `CameraSystem` in node — the rig the widget's camera tests drive
// (`test/camera-vertical-pan.test.mjs`, `test/camera-fov.test.mjs`,
// `test/camera-orbit.test.mjs`).
//
// No canvas and no GL context: the camera is a plain three.js object, `OrbitControls`
// only needs a DOM-shaped element to attach the listeners it never gets to fire, and
// the context is the two fields the camera reads (`keys`, `bounds`).
import * as THREE from 'three'
import { CameraSystem, DEFAULT_FOV, cameraMoveSpeed } from '../../src/render/scene/systems/CameraSystem.ts'

/** A DOM-shaped element: `OrbitControls` connects to it and nothing else runs. */
export function stubElement() {
  const doc = { addEventListener() {}, removeEventListener() {} }
  return {
    style: {},
    ownerDocument: doc,
    addEventListener() {},
    removeEventListener() {},
    getRootNode: () => doc,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 820 }),
  }
}

/** A camera rig on the iso view the game opens on, plus the keys it reads. */
export function cameraRig() {
  const keys = new Set()
  const bounds = new THREE.Box3(new THREE.Vector3(-20, -20, -20), new THREE.Vector3(20, 20, 20))
  const ctx = { keys, bounds, activeZ: 0 }
  const cam = new CameraSystem(stubElement(), ctx, { setSize() {} })
  cam.setPreset('iso')
  return { cam, ctx, keys }
}

/** `CameraSystem.moveSpeed`: the rate both pans travel at for a default-FOV perspective orbit distance. */
export function panRate(distance, fast = false, slow = false) {
  const span = 2 * distance * Math.tan(THREE.MathUtils.degToRad(DEFAULT_FOV) * 0.5)
  return cameraMoveSpeed(span, fast, slow)
}

/** The camera's look direction — which *is* the view angle the pan may not change. */
export function look(cam) {
  return cam.camera.getWorldDirection(new THREE.Vector3())
}
