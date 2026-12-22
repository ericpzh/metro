// Concept figures use the same GPU-skinned anime crowd meshes and atlases as
// the live crowd (§9.5). Capture with alpha; sheet placement keeps the foot origin.
import * as THREE from 'three'
import {
  passengerMesh, passengerAppearance, passengerSpec, passengerDisplayedActivity,
  passengerActionMode, passengerActionChannel, passengerActivityClip, passengerWalkFirstFrame,
  preloadPassengerAssets, releasePassengerAssets, retainPassengerAssets,
  PASSENGER_OUTFITS, PASSENGER_LIBRARY, PASSENGER_WALK_FRAMES, PASSENGER_WALK_PROFILES,
} from '../render/passengerModel.ts'
import type { PassengerDetail } from '../render/passengerModel.ts'
import { passengerIsChild, passengerWalkProfile } from '../sim/walking.ts'
import { passengerEligible } from '../render/passengerEligibility.ts'

function createCaptureContext(detail: PassengerDetail = 'full') {
  retainPassengerAssets()
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
  renderer.setSize(192, 256)
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  const scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight(0xffffff, 0x596779, 2))
  const light = new THREE.DirectionalLight(0xffffff, 3)
  light.position.set(-3, -4, 7)
  scene.add(light)
  const mesh = passengerMesh(1, detail)
  const hairMesh = passengerMesh(1, detail, 'hair')
  const bagMesh = passengerMesh(1, detail, 'bag')
  mesh.count = 1
  hairMesh.count = 1
  bagMesh.count = 0
  mesh.setMatrixAt(0, new THREE.Matrix4())
  hairMesh.setMatrixAt(0, new THREE.Matrix4())
  bagMesh.setMatrixAt(0, new THREE.Matrix4())
  scene.add(mesh, hairMesh, bagMesh)
  return { renderer, scene, mesh, hairMesh, bagMesh, detail }
}

type CaptureContext = ReturnType<typeof createCaptureContext>
let sharedCapture: CaptureContext | undefined
export function passengerCaptureDiagnostics() {
  return sharedCapture ? {
    calls: sharedCapture.renderer.info.render.calls,
    triangles: sharedCapture.renderer.info.render.triangles,
    material: {
      opacity: (sharedCapture.mesh.material as THREE.Material).opacity,
      transparent: (sharedCapture.mesh.material as THREE.Material).transparent,
      depthWrite: (sharedCapture.mesh.material as THREE.Material).depthWrite,
      depthTest: (sharedCapture.mesh.material as THREE.Material).depthTest,
    },
    shaderErrors: sharedCapture.renderer.info.programs?.filter(p => {
      const diagnostics = (p as unknown as { diagnostics?: { runnable: boolean } }).diagnostics
      return diagnostics && !diagnostics.runnable
    }).length ?? 0,
  } : null
}

function disposeContext({ renderer, mesh, hairMesh, bagMesh }: CaptureContext): void {
  releasePassengerAssets()
  mesh.geometry.dispose()
  ;(mesh.material as THREE.Material).dispose()
  mesh.dispose()
  for (const extra of [hairMesh, bagMesh]) {
    extra.geometry.dispose()
    ;(extra.material as THREE.Material).dispose()
    extra.dispose()
  }
  renderer.dispose()
  renderer.forceContextLoss()
}

export function disposePassengerCapture(): void {
  if (sharedCapture) disposeContext(sharedCapture)
  sharedCapture = undefined
}

export async function capturePassengers(options: {
  detail?: PassengerDetail
  age?: 'adult' | 'child'
  walkCycles?: boolean
  cycleView?: string
  cycleHeading?: number
  walkProfile?: number
  cycleVariants?: number[]
  reuseContext?: boolean
  activity?: number
  activityTime?: number
  actionHand?: 'left' | 'right'
} = {}) {
  const cycles = options.walkCycles === true
  const age = options.age ?? 'adult'
  const detail = options.detail ?? 'full'
  await preloadPassengerAssets(detail)
  if (sharedCapture && sharedCapture.detail !== detail) disposePassengerCapture()
  const context = options.reuseContext ? sharedCapture ??= createCaptureContext(detail) : createCaptureContext(detail)
  const { renderer, scene, mesh, hairMesh, bagMesh } = context
  const pose = mesh.geometry.getAttribute('passengerPose') as THREE.InstancedBufferAttribute
  const activity = mesh.geometry.getAttribute('passengerActivity') as THREE.InstancedBufferAttribute
  const animePart = mesh.geometry.getAttribute('animePart') as THREE.InstancedBufferAttribute
  const animeTile = mesh.geometry.getAttribute('animeTile') as THREE.InstancedBufferAttribute
  const outfit = mesh.geometry.getAttribute('passengerOutfit') as THREE.InstancedBufferAttribute
  const hairPose = hairMesh.geometry.getAttribute('passengerPose') as THREE.InstancedBufferAttribute
  const hairAct = hairMesh.geometry.getAttribute('passengerActivity') as THREE.InstancedBufferAttribute
  const hairPart = hairMesh.geometry.getAttribute('animePart') as THREE.InstancedBufferAttribute
  const bagPose = bagMesh.geometry.getAttribute('passengerPose') as THREE.InstancedBufferAttribute
  const bagAct = bagMesh.geometry.getAttribute('passengerActivity') as THREE.InstancedBufferAttribute
  const bagPart = bagMesh.geometry.getAttribute('animePart') as THREE.InstancedBufferAttribute

  const views = { iso: [1, 1, 1], elevation: [0, -1, 0], plan: [0, 0, 1] } as const
  const images = []
  for (const [view, direction] of Object.entries(views)) {
    if (options.cycleView && view !== options.cycleView) continue
    const camera = new THREE.OrthographicCamera(-1.05, 1.05, 1.4, -1.4, 0.1, 30)
    camera.up.set(0, view === 'plan' ? 1 : 0, view === 'plan' ? 0 : 1)
    const target = new THREE.Vector3(0, 0, view === 'plan' ? 0 : 0.9)
    camera.position.copy(target).add(new THREE.Vector3(...direction).normalize().multiplyScalar(8))
    camera.lookAt(target)
    camera.updateMatrixWorld()
    const origin = new THREE.Vector3().project(camera)
    for (let variant = 0; variant < PASSENGER_OUTFITS.length; variant++) {
      const lib = PASSENGER_LIBRARY[variant]
      if (!passengerEligible({ bag: false, hair: 'anime', childEligible: lib.childEligible, adultEligible: lib.adultEligible }, age)) continue
      if (options.cycleVariants && !options.cycleVariants.includes(variant)) continue
      outfit.setX(0, variant)
      outfit.needsUpdate = true
      const headings = cycles ? (view === 'iso' ? Array.from({ length: 8 }, (_, i) => i * Math.PI / 4)
        : view === 'elevation' ? [0, Math.PI] : [0]) : [undefined]
      for (const cycleHeading of headings) for (let sample = 0; sample < (cycles ? PASSENGER_WALK_FRAMES : 4); sample++) {
        if (options.activity && sample > 0) break
        if (cycles && options.cycleHeading !== undefined && cycleHeading !== options.cycleHeading) continue
        const walking = cycles || sample !== 0
        let identity = variant * 4 + (cycles ? 1 : sample)
        while (passengerIsChild(identity + 73) !== (age === 'child')) identity += PASSENGER_OUTFITS.length * 4
        const appearance = passengerAppearance(identity + 73)
        const spec = passengerSpec(identity + 73)
        const heading = cycleHeading ?? options.cycleHeading ?? ((identity * 5) % 8) * Math.PI / 4
        const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), heading)
        const mat = new THREE.Matrix4().compose(new THREE.Vector3(), rotation,
          new THREE.Vector3(appearance[2], appearance[3], appearance[1]))
        mesh.setMatrixAt(0, mat)
        hairMesh.setMatrixAt(0, mat)
        bagMesh.setMatrixAt(0, mat)
        mesh.instanceMatrix.needsUpdate = true
        hairMesh.instanceMatrix.needsUpdate = true
        bagMesh.instanceMatrix.needsUpdate = true

        animePart.setXYZW(0, variant, lib.bodyIndex, spec.hairColorIndex, spec.tone)
        animeTile.setXYZW(0, lib.tileX, lib.tileY, lib.sheet, 0)
        hairPart.setXYZW(0, spec.hairIndex, lib.bodyIndex, spec.hairColorIndex, spec.tone)
        animePart.needsUpdate = true
        animeTile.needsUpdate = true
        hairPart.needsUpdate = true
        if (spec.bagIndex >= 0 && lib.supportsBags) {
          bagMesh.count = 1
          bagPart.setXYZW(0, spec.bagIndex, lib.bodyIndex, 0, spec.tone)
          bagPart.needsUpdate = true
          const hex = parseInt(lib.bagColorHex.slice(1), 16)
          bagMesh.setColorAt(0, new THREE.Color(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255))
          if (bagMesh.instanceColor) bagMesh.instanceColor.needsUpdate = true
        } else {
          bagMesh.count = 0
        }

        const profileIdx = options.walkProfile ?? passengerWalkProfile(identity + 73)
        const profile = PASSENGER_WALK_PROFILES[profileIdx]
        const firstFrame = passengerWalkFirstFrame(profileIdx, lib.bodyIndex)
        const index = cycles ? sample : (variant * 7 + sample * 5) % PASSENGER_WALK_FRAMES
        const frame = firstFrame + index
        const nextFrame = firstFrame + (index + 1) % PASSENGER_WALK_FRAMES
        const blend = cycles ? 0 : 0.35
        const weight = walking ? 1 : 0
        pose.setXYZW(0, frame, nextFrame, blend, weight)
        hairPose.setXYZW(0, frame, nextFrame, blend, weight)
        bagPose.setXYZW(0, frame, nextFrame, blend, weight)
        pose.needsUpdate = true
        hairPose.needsUpdate = true
        bagPose.needsUpdate = true

        const action = passengerDisplayedActivity(options.activity ?? 0, identity + 73, options.activityTime ?? 4)
        const pref = options.actionHand === 'left' ? 2 : options.actionHand === 'right' ? 1 : 0
        const handMode = passengerActionMode(action, variant, identity + 73, pref)
        const channel = passengerActionChannel(action, variant, identity + 73, options.walkProfile ?? 0, pref)
        const actClip = passengerActivityClip(lib.bodyIndex, action, options.activityTime ?? 4, handMode)
        activity.setXYZW(0, actClip[0], actClip[1], actClip[2], actClip[3])
        hairAct.setXYZW(0, actClip[0], actClip[1], actClip[2], actClip[3])
        bagAct.setXYZW(0, actClip[0], actClip[1], actClip[2], actClip[3])
        activity.needsUpdate = true
        hairAct.needsUpdate = true
        bagAct.needsUpdate = true

        renderer.render(scene, camera)
        images.push({
          id: `${age === 'child' ? 'child-' : ''}${view}-${cycles ? `cycle-${cycleHeading}-` : ''}${variant}-${sample}`,
          age, view, variant, sample, identity, heading, frame,
          activity: options.activity ?? 0, activityTime: options.activityTime ?? 4,
          actionHand: Math.floor(channel / PASSENGER_WALK_PROFILES.length),
          model: PASSENGER_OUTFITS[variant], sourceSha256: PASSENGER_LIBRARY[variant].sourceSha256,
          recipeSha256: PASSENGER_LIBRARY[variant].recipeSha256,
          walking, stride: profile.stride * appearance[2], walkProfile: profile.name, width: 192, height: 256, pixelsPerMetre: 256 / 2.8,
          origin: [(origin.x + 1) * 96, (1 - origin.y) * 128],
          png: renderer.domElement.toDataURL('image/png'),
        })
      }
    }
  }
  if (!options.reuseContext) disposeContext(context)
  return images
}
