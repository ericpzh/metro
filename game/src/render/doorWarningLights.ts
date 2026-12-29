import * as THREE from 'three'
import type { ModelDetail } from './detailPolicy.ts'
import type { ModelMaterials } from './models/PieceBuilder.ts'
import { carShellAt } from './models/pieces/CarShellProfile.ts'
import { DOOR_HEAD_Z, STOCK, passengerDoorCentres } from '../sim/stock.ts'
import type { StockClass } from '../sim/stock.ts'

export type DoorWarningMode = 'off' | 'opening' | 'closing-warn' | 'closing'

export interface DoorWarningFlash {
  active: boolean
  urgent: boolean
  on: boolean
  amber: number
  red: number
  psd: number
}

export interface TrainDoorWarningRig {
  amber?: THREE.MeshStandardMaterial
  red?: THREE.MeshStandardMaterial
  extPlus?: THREE.MeshStandardMaterial
  extMinus?: THREE.MeshStandardMaterial
}

const PSD_OFF_COLOR = new THREE.Color(0x5c4714)
const PSD_OPEN_COLOR = new THREE.Color(0xffd62e)
const PSD_OPEN_EMISSIVE = new THREE.Color(0xffb800)
const PSD_CLOSE_COLOR = new THREE.Color(0xffe44d)
const PSD_CLOSE_EMISSIVE = new THREE.Color(0xffa800)

const AMBER_OFF_COLOR = new THREE.Color(0x5c4310)
const AMBER_ON_COLOR = new THREE.Color(0xffcb2b)
const AMBER_EMISSIVE = new THREE.Color(0xffb000)

const RED_OFF_COLOR = new THREE.Color(0x4f1110)
const RED_ON_COLOR = new THREE.Color(0xff3b28)
const RED_EMISSIVE = new THREE.Color(0xff1e0e)

const EXT_OFF_COLOR = new THREE.Color(0x4a1c14)
const BLACK = new THREE.Color(0x000000)

/**
 * Deterministic door warning light flash pulse shared by train beacons and PSD top lamps:
 *  - `'off'`: dark idle lenses
 *  - `'opening'`: 2.5 Hz crisp amber pulse (`0.40 s` period, 52% duty)
 *  - `'closing-warn' | 'closing'`: 3.33 Hz urgent pulse (`0.30 s` period, 55% duty)
 *    matching `door-closing-warning.mp3` cadence across the 1.8 s pre-close + 3.0 s closing stroke.
 */
export function evaluateDoorWarningLights(mode: DoorWarningMode, timeS: number): DoorWarningFlash {
  const t = Number.isFinite(timeS) && timeS > 0 ? timeS : 0
  if (mode === 'opening') {
    const on = (t % 0.40) < 0.208
    return { active: true, urgent: false, on, amber: on ? 1 : 0, red: 0, psd: on ? 1 : 0 }
  }
  if (mode === 'closing-warn' || mode === 'closing') {
    const on = (t % 0.30) < 0.165
    return { active: true, urgent: true, on, amber: on ? 0 : 1, red: on ? 1 : 0, psd: on ? 1 : 0 }
  }
  return { active: false, urgent: false, on: false, amber: 0, red: 0, psd: 0 }
}

/** Per-PSD-run amber indicator lens material, resting dim when doors are closed. */
export function createPsdIndicatorMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    name: 'psdIndicator',
    color: PSD_OFF_COLOR.clone(),
    emissive: BLACK.clone(),
    emissiveIntensity: 0,
    roughness: 0.23,
  })
}

export function createTrainDoorAmberMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    name: 'cabButtonAmber',
    color: AMBER_OFF_COLOR.clone(),
    emissive: BLACK.clone(),
    emissiveIntensity: 0,
    roughness: 0.26,
    metalness: 0.05,
  })
}

export function createTrainDoorRedMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    name: 'cabEmergencyRed',
    color: RED_OFF_COLOR.clone(),
    emissive: BLACK.clone(),
    emissiveIntensity: 0,
    roughness: 0.26,
    metalness: 0.05,
  })
}

function createTrainExtLampMaterial(name: string): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    name,
    color: EXT_OFF_COLOR.clone(),
    emissive: BLACK.clone(),
    emissiveIntensity: 0,
    roughness: 0.22,
    metalness: 0.05,
  })
}

function applyLamp(
  mat: THREE.MeshStandardMaterial | undefined,
  lit: boolean,
  onColor: THREE.Color,
  offColor: THREE.Color,
  emissive: THREE.Color,
  intensity: number,
): void {
  if (!mat) return
  if (lit) {
    mat.color.copy(onColor)
    mat.emissive.copy(emissive)
    mat.emissiveIntensity = intensity
  } else {
    mat.color.copy(offColor)
    mat.emissive.copy(BLACK)
    mat.emissiveIntensity = 0
  }
}

/** Update a single PSD run's top warning lights for the given door warning phase and clock. */
export function applyPsdIndicatorFlash(
  mat: THREE.MeshStandardMaterial | undefined,
  mode: DoorWarningMode,
  timeS: number,
): void {
  if (!mat) return
  const flash = evaluateDoorWarningLights(mode, timeS)
  applyLamp(
    mat,
    flash.psd > 0.5,
    flash.urgent ? PSD_CLOSE_COLOR : PSD_OPEN_COLOR,
    PSD_OFF_COLOR,
    flash.urgent ? PSD_CLOSE_EMISSIVE : PSD_OPEN_EMISSIVE,
    flash.urgent ? 2.4 : 1.6,
  )
}

/**
 * Update a train consist's interior twin doorway lenses + per-bank exterior doorway beacons.
 * `doorSides` bit 0 = consist local `+y`, bit 1 = consist local `-y`.
 */
export function applyTrainDoorWarningFlash(
  rig: TrainDoorWarningRig | undefined,
  mode: DoorWarningMode,
  timeS: number,
  doorSides = 3,
): void {
  if (!rig) return
  const flash = evaluateDoorWarningLights(mode, timeS)
  applyLamp(rig.amber, flash.amber > 0.5, AMBER_ON_COLOR, AMBER_OFF_COLOR, AMBER_EMISSIVE, flash.urgent ? 2.4 : 2.1)
  applyLamp(rig.red, flash.red > 0.5, RED_ON_COLOR, RED_OFF_COLOR, RED_EMISSIVE, 3.0)

  const plusLit = flash.on && (doorSides & 1) !== 0
  const minusLit = flash.on && (doorSides & 2) !== 0
  const extColor = flash.urgent ? RED_ON_COLOR : AMBER_ON_COLOR
  const extEmissive = flash.urgent ? RED_EMISSIVE : AMBER_EMISSIVE
  const extIntensity = flash.urgent ? 3.0 : 2.2
  applyLamp(rig.extPlus, plusLit, extColor, EXT_OFF_COLOR, extEmissive, extIntensity)
  applyLamp(rig.extMinus, minusLit, extColor, EXT_OFF_COLOR, extEmissive, extIntensity)
}

/**
 * Mount sleek exterior doorway warning beacons flush on the bodyside header directly
 * above every passenger doorway (both `+y` and `-y` banks), returning their owned
 * per-bank materials so `batchTrainStatic` collapses each bank into a single draw call.
 */
export function attachTrainExteriorDoorLamps(
  root: THREE.Group,
  mats: ModelMaterials,
  ownedMats: THREE.Material[],
  stock: StockClass,
  cars: number,
  detail: ModelDetail = 'high',
): Pick<TrainDoorWarningRig, 'extPlus' | 'extMinus'> {
  if (stock === 'D') return {} // D has only the flat interior LED.
  const extPlus = createTrainExtLampMaterial('trainDoorWarnExtPlus')
  const extMinus = createTrainExtLampMaterial('trainDoorWarnExtMinus')
  ownedMats.push(extPlus, extMinus)

  const s = STOCK[stock]
  const flush = stock === 'L'
  const lampZ = DOOR_HEAD_Z + 0.052
  const halfW = flush ? s.width / 2 : carShellAt(s.width, lampZ, detail).y
  const centres = passengerDoorCentres({ stock, cars })
  const isLow = detail === 'low'
  const segW = detail === 'high' ? 16 : 10
  const segH = detail === 'high' ? 10 : 6

  for (const cx of centres) {
    for (const side of [1, -1] as const) {
      const mat = side > 0 ? extPlus : extMinus
      const baseY = side * (halfW + (flush ? 0 : 0.008))
      if (!isLow) {
        const bezel = new THREE.Mesh(new THREE.SphereGeometry(1, segW, segH), mats.darkSteel)
        bezel.name = 'train-door-warn-bezel'
        bezel.scale.set(0.082, flush ? .001 : .014, 0.026)
        bezel.position.set(cx, baseY, lampZ)
        root.add(bezel)
      }
      const lensGeo = isLow
        ? new THREE.BoxGeometry(0.13, flush ? .002 : .024, 0.036)
        : new THREE.SphereGeometry(1, segW, segH)
      const lens = new THREE.Mesh(lensGeo, mat)
      lens.name = 'train-door-warn-lens'
      if (!isLow) lens.scale.set(0.064, flush ? .001 : .016, 0.018)
      const lift = flush ? .001 : isLow ? .008 : .006
      lens.position.set(cx, baseY + side * lift, lampZ)
      root.add(lens)
    }
  }
  return { extPlus, extMinus }
}
