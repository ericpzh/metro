import { buildNanjingTrainMarks } from './NanjingTrainMark.ts'
// Train consist (车辆) builder. Lane E split of render/models.ts: moved verbatim, see PieceBuilder.ts.

import * as THREE from 'three'
import { trainDoorMotion } from '../../trainDoorMotion.ts'
import { bindSections, trainSection } from '../../trainSection.ts'
import { bindTrainCityPaint } from '../../trainCityLivery.ts'
import { PieceBuilder, slab, registerDoorLeaf, canvasTexture } from '../PieceBuilder.ts'
import { refreshChongqingTrainMark } from '../../chongqingTrainMark.ts'
import type { CityStyle } from '../../../sim/cityStyles.ts'
import type { ModelDetail } from '../../detailPolicy.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { currentModelDetail, isHighDetail, isLowDetail, tierSegments, withModelDetail } from '../tierGeometry.ts'
import { STOCK, CABIN_FLOOR_Z, DOOR_HEAD_Z, DOOR_SILL_Z, doorCentres, doorWidthAt } from '../../../sim/stock.ts'
import type { StockClass } from '../../../sim/stock.ts'
import { buildCab } from './CabModel.ts'
import { buildStreamlinedCab } from './StreamlinedCab.ts'
import { buildDCarShell, buildDGangway, buildDDoor, dHalfWidth } from './DTrainShell.ts'
import { buildDCabinEnd } from './DTrainInterior.ts'
import { CAR_GAP, buildConsistGangways } from './TrainGangway.ts'
import { buildTrainInterior, buildTrainCeiling } from './TrainInterior.ts'
import { buildCabinDisplays, buildCabinGangway, buildCabinGangwayFrame, trainCabinRefitFor, cutCabinGangway } from './TrainCabinRefit.ts'
import { buildCabinDoorJamb, buildCabinDoorLeaf, roundedDoorLeafGeometry, roundedPlate } from './TrainDoorInterior.ts'
import { syncTrainDoorBatches } from '../../trainBatches.ts'
import { buildBWindowBay } from './BTrainWindows.ts'
import { buildLWindowBay } from './LTrainWindows.ts'
import { buildCWindowBay } from './CTrainWindows.ts'
import { addCarSideSkin, addCollectorWellEnds, curveCarDoor, openRoofUnderside, carRoofSection, smoothCarRoof, carShellProfile, CAR_ROUND_SILL, CAR_ROUND_WAIST } from './CarShellProfile.ts'
import { buildTrainBogie, carBogieCentres, BOGIE_AXLE_HALF_SPAN } from './TrainBogie.ts'
import { buildTrainUnderframe } from './TrainUnderframe.ts'
import { buildTrainRoofAc } from './TrainRoofAc.ts'
import { buildTrainPantograph, pantographElbowDirection, PANTOGRAPH_MOUNT_Z, PANTOGRAPH_WELL_HALF_LENGTH } from './TrainPantograph.ts'
import { attachTrainExteriorDoorLamps } from '../../doorWarningLights.ts'

/* ------------------------------------------------------------------ trains */

/**
 * Where the car's glazing starts, above the consist origin: a **waist rail** at
 * chest height over the cabin floor, so the window is the ~1 m band a seated
 * passenger sees over and a standing one is watched through. It has to clear the
 * cabin floor (`CABIN_FLOOR_Z`) by enough to be a rail, and stop under the door
 * head so the skin above the glass is the header, not a slit.
 */
const WINDOW_SILL_Z = 1.6

/** Matches PieceBuilder's baked Type B accent (#83b3ce) for Guangzhou Line 2 (#00629b). */
const CAB_ACCENT_WHITE_MIX = 0.514
const _accentSrgb = { r: 0, g: 0, b: 0 }

/** Harmonise Type B's lower cab accent strip with any line colour in sRGB space (parity with Unity TrainLiveryBinder). */
export function deriveCabAccentColour(lineColour: THREE.ColorRepresentation, target = new THREE.Color()): THREE.Color {
  target.set(lineColour)
  target.getRGB(_accentSrgb, THREE.SRGBColorSpace)
  return target.setRGB(
    _accentSrgb.r + (1 - _accentSrgb.r) * CAB_ACCENT_WHITE_MIX,
    _accentSrgb.g + (1 - _accentSrgb.g) * CAB_ACCENT_WHITE_MIX,
    _accentSrgb.b + (1 - _accentSrgb.b) * CAB_ACCENT_WHITE_MIX,
    THREE.SRGBColorSpace,
  )
}

export interface TrainPose {
  x: number
  y: number
  z: number
  cars: number
  stock: StockClass
  doorsOpen: boolean
  colour: string
  dirSign: number
  /** Yaw (radians) that turns the consist's local +x onto the track's run axis. */
  yaw: number
  /** Absent for legacy model callers, which keep the third-rail roof. */
  power?: 'third-rail' | 'catenary'
  modelScale?: number
  lineId?: string
  cityStyle?: CityStyle
  /** Independent LOD tier served directly by the train builder. Defaults to `high`. */
  detail?: ModelDetail
}

/**
 * One train (车辆) as an A/B/C/D/L consist: rounded body, window band, livery,
 * sliding doors at the timetable's door centres and two bogies per car. Both
 * ends wear the same cab (§1.12), and only the lamps tell them apart: the
 * leading end lights white, the trailing end red. Built in world space with the
 * origin at the train centre on the track surface.
 *
 * The car is a **real cabin**, not a block with doors painted on it: a floor at
 * `CABIN_FLOOR_Z`, a ceiling, and a lining behind the seats, seen through a
 * glazed window band and the open doorways. That is what lets the crowd the sim
 * seats inside a consist (`World.seatAlighter` / `boardRider`) be *watched*
 * riding in — and stepping out of — a train rather than appearing beside one.
 * The skin still stops at every doorway, so a door opening is a real hole.
 *
 * The cab is a re-skin of the end car's last 2 m, not an extension, so the
 * body stays exactly `cars × carLength` long and the door cadence keeps lining
 * up with the screen doors it was derived from (§1.13). It stops just short of
 * the car's first passenger door, which stands `DOOR_END_INSET` in from the car
 * end. Only the coupler hangs past the nose, as it does on the real car.
 */
export function buildTrain(mats: ModelMaterials, pose: TrainPose): THREE.Group {
  return withModelDetail(pose.detail, () => {
  const detail = currentModelDetail()
  const g = new THREE.Group()
  g.rotation.z = pose.yaw
  const s = STOCK[pose.stock]
  const total = s.length * pose.cars
  const cabExt = s.cabExtension ?? 0
  const blue = new THREE.MeshStandardMaterial({ color: new THREE.Color(pose.colour), roughness: 0.3, metalness: 0.4 })
  g.userData.liveryMaterial = blue
  // The consist's own livery is minted per build (it wears the line's colour), so the
  // group owns it: everything else on a train is the shared kit, which `disposeObject`
  // deliberately keeps. `TrainSystem` releases these when it evicts the consist.
  const floor = new THREE.MeshStandardMaterial({ color: 0x586879, roughness: 0.85, metalness: 0 })
  g.userData.ownedMats = [blue, floor]
  const express = pose.stock === 'D'
  const refit = trainCabinRefitFor(mats)
  let cabAccent: THREE.MeshStandardMaterial | undefined
  if (pose.stock === 'B') {
    cabAccent = new THREE.MeshStandardMaterial({
      name: 'bCabAccent',
      color: deriveCabAccentColour(pose.colour),
      roughness: 0.42,
    })
    g.userData.cabAccentMaterial = cabAccent
    g.userData.ownedMats.push(cabAccent)
  }
  const badge=new THREE.MeshBasicMaterial({transparent:true,alphaTest:.01,map:canvasTexture(512,128,()=>{})})
  g.userData.chongqingTrainMark=badge;g.userData.lineId=pose.lineId
  g.userData.ownedMats.push(badge)
  refreshChongqingTrainMark(badge,pose.cityStyle,pose.lineId??'1',pose.colour)
  const carDoors = doorCentres({ stock: pose.stock, cars: pose.cars })
  // The procedural fallback has a solid nose up to the straight shell.
  // Only the sculpted Blender cab has an entry cut into the taper.
  if (express && s.cabLength && s.singleEndDoorWidth) {
    const end = total / 2 - s.cabLength - s.singleEndDoorWidth / 2 - .3
    carDoors[0] = -end
    carDoors[carDoors.length - 1] = end
  }
  const doors: THREE.Mesh[] = []
  g.userData.doors = doors
  // Every car boundary that has a car on both sides, in the consist's own x. A/B/C/L
  // close each of them with the black gangway below; D wears its own curved bellows.
  const joints: number[] = []

  for (let c = 0; c < pose.cars; c++) {
    const carStart = c * s.length
    if (c > 0) {
      const joint = carStart - total / 2
      joints.push(joint)
      if (express) buildDGangway(g, mats, joint)
    }
    const carCentre = carStart + s.length / 2 - total / 2
    // The car stops `CAR_GAP` short of its own length, which is the gap the gangway fills.
    const bodyLen = s.length - CAR_GAP
    const halfLen = bodyLen / 2
    let pantographX: number | undefined
    const elbowDirection = pose.power === 'catenary' ? pantographElbowDirection(pose.stock, pose.cars, c) : 0
    if (elbowDirection) {
      // Keep cab mounts inboard. On intermediate cars the elbow points back
      // over the roof from the mounting end.
      const mountEnd = c === 0 ? 1 : c === pose.cars - 1 ? -1 : -elbowDirection
      pantographX = pose.cars === 1 ? carCentre : carCentre + mountEnd * (halfLen - 2)
      buildTrainPantograph(g, mats, pantographX, elbowDirection, PANTOGRAPH_MOUNT_Z)
    }
    const cabCut = (s.cabLength ?? 2) - 0.125
    const shellStart = carCentre - halfLen + (c === 0 ? cabCut - cabExt : 0)
    const shellEnd = carCentre + halfLen - (c === pose.cars - 1 ? cabCut - cabExt : 0)
    // Doors in this car. `doorCentres` offsets are already measured from the
    // consist centre, the same frame the car centres use.
    const inCar = carDoors.filter((off) => off > carCentre - s.length / 2 && off < carCentre + s.length / 2).sort((a, b) => a - b)
    const doorwayWidth = (off: number) => express && (off === carDoors[0] || off === carDoors[carDoors.length - 1])
      ? s.singleEndDoorWidth! : doorWidthAt({ stock: pose.stock, cars: pose.cars }, off)
    const bogieCentres = carBogieCentres(inCar)
    const axleHalfSpan = BOGIE_AXLE_HALF_SPAN
    // A car-side run that stops short of each doorway, so the body skin has a
    // real hole at every door.
    const sideRuns = (minX: number, maxX: number, pad: number): Array<[number, number]> => {
      const out: Array<[number, number]> = []
      let cur = minX
      for (const off of inCar) {
        const width = doorwayWidth(off)
        const a = off - width / 2 - pad
        const b = off + width / 2 + pad
        if (b <= minX || a >= maxX) continue
        if (a > cur) out.push([cur, Math.min(a, maxX)])
        cur = Math.max(cur, b)
      }
      if (cur < maxX) out.push([cur, maxX])
      return out
    }

    // Car shell: a cabin between two end bulkheads, skinned by side panels that
    // stop at each doorway. The panels are cut at `WINDOW_SILL_Z`, so the glass
    // above them is the window the cabin is read through.
    const skinY = s.width / 2 - 0.03
    const doorH = DOOR_HEAD_Z - DOOR_SILL_Z
    const doorZMid = (DOOR_SILL_Z + DOOR_HEAD_Z) / 2
    buildTrainCeiling(g, refit.lining, shellStart, shellEnd, s.width, pose.stock === 'D')
    if (express) {
      buildDCarShell(g, mats, shellStart, shellEnd, sideRuns(shellStart, shellEnd, 0), blue, pantographX, refit.lining)
      if (c > 0) buildDCabinEnd(g, mats, refit, shellStart, -1)
      if (c < pose.cars - 1) buildDCabinEnd(g, mats, refit, shellEnd, 1)
    } else {
      for (const e of [-1, 1]) {
        if ((e < 0 && c === 0) || (e > 0 && c === pose.cars - 1)) continue
        const profile=carShellProfile(s.width, detail), endShape=new THREE.Shape()
        endShape.moveTo(-profile[0].y,profile[0].z)
        for(const p of profile)endShape.lineTo(p.y,p.z)
        for(const p of [...profile].reverse())endShape.lineTo(-p.y,p.z)
        endShape.closePath()
        cutCabinGangway(endShape)
        const geometry=new THREE.ExtrudeGeometry(endShape,{depth:.08,bevelEnabled:false,curveSegments:tierSegments(12,4,2,detail)})
        geometry.rotateY(Math.PI/2);geometry.rotateX(Math.PI/2)
        const end=new THREE.Mesh(geometry,refit.lining);end.name='car-end-bulkhead'
        end.position.x=carCentre+e*(halfLen-.04)-.04;g.add(end)
        buildCabinGangwayFrame(g, mats, carCentre + e * halfLen, e)
      }
      // A rolled shoulder joins the flat side to the roof without a square eave. The
      // outline is `TrainGangway`'s own (`CAR_WAIST_Z`, `CAR_CROWN_Z`, `CAR_SHOULDER`),
      // because the gangway between two cars is the same section, lightly inboard.
      const roofSection = carRoofSection(s.width, detail)
      const roofRuns: Array<{ start: number; end: number; section: THREE.Shape }> = []
      const plain = (start: number, end: number) => ({start,end,section:roofSection})
      if (pantographX === undefined) roofRuns.push(plain(shellStart,shellEnd))
      else {
        const a = pantographX - PANTOGRAPH_WELL_HALF_LENGTH, b = pantographX + PANTOGRAPH_WELL_HALF_LENGTH
        roofRuns.push(plain(shellStart,a), {start:a,end:b,section:carRoofSection(s.width,detail,PANTOGRAPH_MOUNT_Z)}, plain(b,shellEnd))
      }
      const roofCurveSegments = tierSegments(32, 12, 4, detail)
      for (const run of roofRuns) {
        const roofGeometry = new THREE.ExtrudeGeometry(run.section, { depth: run.end - run.start, bevelEnabled: false, curveSegments: roofCurveSegments })
        roofGeometry.rotateY(Math.PI / 2)
        roofGeometry.rotateX(Math.PI / 2)
        openRoofUnderside(roofGeometry, true)
        smoothCarRoof(roofGeometry,s.width,detail)
        const roof = new THREE.Mesh(roofGeometry, mats.trainBody)
        roof.name = 'car-roof'
        roof.position.set(run.start, 0, 0)
        g.add(roof)
      }
      if (pantographX !== undefined) {
        addCollectorWellEnds(g, mats.trainBody, pantographX - PANTOGRAPH_WELL_HALF_LENGTH,
          pantographX + PANTOGRAPH_WELL_HALF_LENGTH, PANTOGRAPH_MOUNT_Z)
      }
      for (const side of [-1, 1]) {
        const y = side * skinY
        // Full-length sill and header, then infill panels between the doors. Both are the
        // shell's own outline height, so the body's sill is `CAR_SILL_Z` exactly.
        addCarSideSkin(g,mats.trainBody,s.width,shellStart,shellEnd,CAR_ROUND_SILL,DOOR_SILL_Z,side)
        addCarSideSkin(g,mats.trainBody,s.width,shellStart,shellEnd,DOOR_HEAD_Z,CAR_ROUND_WAIST,side)
        for (const [a, b] of sideRuns(shellStart, shellEnd, 0)) {
          // Below the waist: body. Above it: the glazing that makes the cabin visible.
          addCarSideSkin(g,mats.trainBody,s.width,a,b,DOOR_SILL_Z,WINDOW_SILL_Z,side)
          if (pose.stock === 'A' || pose.stock === 'B') {
            // Only inter-door bays carry passenger windows: four on A, three on B.
            // Shared inset glazing keeps the windows small and end bays painted.
            const betweenDoors = a > inCar[0] && b < inCar[inCar.length - 1]
            buildBWindowBay(g, mats, a, b, y, WINDOW_SILL_Z, DOOR_HEAD_Z, betweenDoors, pose.stock)
          } else if (pose.stock === 'C') {
            buildCWindowBay(g, mats, a, b, y, WINDOW_SILL_Z, DOOR_HEAD_Z,
              a > inCar[0] && b < inCar[inCar.length - 1])
          } else if (pose.stock === 'L') {
            buildLWindowBay(g, mats, a, b, y, WINDOW_SILL_Z, DOOR_HEAD_Z,
              a > inCar[0] && b < inCar[inCar.length - 1])
          } else {
            slab(g, mats.glass, (a + b) / 2, y, (WINDOW_SILL_Z + DOOR_HEAD_Z) / 2, b - a, 0.04, DOOR_HEAD_Z - WINDOW_SILL_Z)
          }
          // The lining behind the seats, so a passenger looking out of one window
          // sees a wall and not the platform through the window opposite.
          addCarSideSkin(g, refit.lining, s.width, a, b, CABIN_FLOOR_Z, WINDOW_SILL_Z, side, -.063).name = 'cabin-wall-lining'
        }
      }

      // Livery band on both sides, broken at the doorways. The window band above it
      // is glass now, so nothing opaque covers the cabin.
      for (const side of [-1, 1]) {
        for (const [a, b] of sideRuns(shellStart, shellEnd, 0.05)) {
          addCarSideSkin(g,blue,s.width,a,b,.88,1.22,side,.001)
        }
        // Longitudinal seating in the bays between the doors, under the windows —
        // the doorways themselves stay clear for the people walking out of them.
      }
    }
    const frameEndInset = s.cabLength ? 1.5 : (s.cls === 'A' || s.cls === 'B') ? .52 : 0
    const frameStart = carCentre - halfLen + (c === 0 ? frameEndInset - cabExt : 0)
    const frameEnd = carCentre + halfLen - (c === pose.cars - 1 ? frameEndInset - cabExt : 0)
    slab(g, mats.trainDark, (frameStart + frameEnd) / 2, 0, 0.39, frameEnd - frameStart, 1.25, 0.22)

    // Passenger and driver floors meet behind each rounded nose at the bulkhead.
    const floorStart = s.cabLength || c === 0 ? shellStart : carCentre - halfLen
    const floorEnd = s.cabLength || c === pose.cars - 1 ? shellEnd : carCentre + halfLen
    buildTrainInterior(g, mats, floorStart, floorEnd,
      sideRuns(shellStart + 0.1, shellEnd - 0.1, 0.25), inCar, floor, pose.stock === 'D', [shellStart, shellEnd], s.width, refit)
    buildCabinDisplays(g, mats, refit, s.width, doorwayWidth, inCar, express ? dHalfWidth : undefined)

    // Sliding doors onto the cabin: two leaves per side part to reveal the
    // interior the platform is about to trade passengers with.
    for (const dx of inCar) {
      for (const side of [-1, 1]) {
        const face = side * s.width / 2
        if (express) {
          const width = doorwayWidth(dx)
          buildCabinDoorJamb(g, mats, refit, dx, side, s.width, width, dHalfWidth)
          const crew = width === s.singleEndDoorWidth
          buildDDoor(g, mats, dx, side, width, doors, crew, refit)
          continue
        }
        buildCabinDoorJamb(g, mats, refit, dx, side, s.width, s.doorWidth)
        // The doorway's own seal, at each jamb: the skin's cut edge is body colour,
        // and a door needs a frame to sit in. It does not move with the leaves.
        if (isHighDetail(detail)) {
          for (const jamb of [-1, 1]) {
            const seal=slab(g,mats.rubber,dx+(jamb*s.doorWidth)/2,face-side*.016,doorZMid,.06,.03,doorH)
            curveCarDoor(seal,s.width,side)
          }
        }
        for (const leaf of [-1, 1]) {
          const lw = s.doorWidth / 2
          const windowHalfW = (lw - 0.18) / 2
          const skirtZ = 0.92 - doorZMid
          const m = new THREE.Mesh(roundedDoorLeafGeometry(lw, doorH, windowHalfW * 2, skirtZ, detail), mats.trainBody)
          m.position.set(dx + (leaf * s.doorWidth) / 4, face - side * 0.025, doorZMid)
          g.add(m)
          // Inset 5 mm from the aperture edges; the pane has no opaque backing.
          const paneShape = roundedPlate(lw - 0.19, 0.85, 0.070)
          const paneGeometry = new THREE.ShapeGeometry(paneShape, tierSegments(6, 3, 2, detail))
          paneGeometry.rotateX(Math.PI / 2)
          const pane = new THREE.Mesh(paneGeometry, mats.glass)
          pane.position.set(0, 0, 0.28)
          m.add(pane)
          pane.name = 'train-door-window'
          m.name = 'passenger-curved-door'
          let sealGeometry: THREE.BufferGeometry
          if (isLowDetail(detail)) {
            sealGeometry = new THREE.BufferGeometry()
          } else {
            const sealShape = new THREE.Shape()
            sealShape.moveTo(-lw/2,-doorH/2); sealShape.lineTo(lw/2,-doorH/2)
            sealShape.lineTo(lw/2,doorH/2); sealShape.lineTo(-lw/2,doorH/2); sealShape.closePath()
            const sealHole = new THREE.Path()
            sealHole.moveTo(-lw/2+.025,-doorH/2+.025); sealHole.lineTo(-lw/2+.025,doorH/2-.025)
            sealHole.lineTo(lw/2-.025,doorH/2-.025); sealHole.lineTo(lw/2-.025,-doorH/2+.025); sealHole.closePath()
            sealShape.holes.push(sealHole)
            sealGeometry = new THREE.ExtrudeGeometry(sealShape,{depth:.008,bevelEnabled:false})
            sealGeometry.rotateX(Math.PI/2)
          }
          const leafSeal = new THREE.Mesh(sealGeometry,mats.rubber)
          leafSeal.userData.trainDoorFrame={outer:[-lw/2,lw/2,-doorH/2,doorH/2],hole:[-lw/2+.025,lw/2-.025,-doorH/2+.025,doorH/2-.025],front:0,back:-.008}
          leafSeal.position.y = side * .031 + .004
          leafSeal.name = 'train-door-perimeter-seal'
          m.add(leafSeal)
          buildCabinDoorLeaf(m, mats, refit, side, leaf, lw, doorH, windowHalfW * 2)
          curveCarDoor(m,s.width,side)
          registerDoorLeaf(m, leaf, s.doorWidth / 2, doors, side)
          m.userData.closedY = m.position.y
          m.userData.plugTravel = 0.06
        }
      }
    }
    for (const centre of bogieCentres) buildTrainBogie(g, mats, centre, axleHalfSpan)
    buildTrainUnderframe(g, mats, bogieCentres, s.width)
    buildTrainRoofAc(g, mats, shellStart, shellEnd, pose.stock === 'D' ? 3.25 : 3.15, pantographX)
  }

  // The black bellows in every gap between two cars, one mesh for the whole consist.
  if (!express) buildConsistGangways(g, mats, joints, s.width)
  for (const joint of joints) buildCabinGangway(g, mats, joint, refit.light)

  // A cab at each end (車头), identical but for the lamps: the leading one burns
  // white, the trailing one red — the only difference the reference photos show
  // between the two ends of a consist.
  const lead = (total / 2 + cabExt) * (pose.dirSign >= 0 ? 1 : -1)
  const leadOut = pose.dirSign >= 0 ? 1 : -1
  if (s.cabLength) {
    buildStreamlinedCab(g, mats, s, lead, leadOut, true, blue, badge, refit)
    buildStreamlinedCab(g, mats, s, -lead, -leadOut, false, blue, badge, refit)
  } else {
    buildCab(g, mats, s, lead, leadOut, true, blue, badge, refit, cabAccent)
    buildCab(g, mats, s, -lead, -leadOut, false, blue, badge, refit, cabAccent)
  }
  buildNanjingTrainMarks(g,mats,pose.stock,pose.cars)
  const { extPlus, extMinus } = attachTrainExteriorDoorLamps(
    g,
    mats,
    g.userData.ownedMats as THREE.Material[],
    pose.stock,
    pose.cars,
    detail,
  )
  g.userData.doorWarningRig = { extPlus, extMinus }
  if (pose.cityStyle) {
    g.userData.repaintCityPaint = bindTrainCityPaint(g, pose.stock, mats)
    g.userData.repaintCityPaint(pose.cityStyle, pose.colour)
  } else if (pose.stock === 'L') {
    g.updateMatrixWorld(true)
    bindSections(g, new THREE.Matrix4(), false)(trainSection('guangzhou','L'))
  }
  // The train keeps its own pose; the caller moves the group.
  g.scale.setScalar(pose.modelScale ?? 1)
  g.position.set(pose.x, pose.y, pose.z)
  return g
  })
}

/**
 * Slide the two door banks of a consist independently (GAME-SPEC §1.13): `plus`
 * drives the leaves on the consist's local +y, `minus` those on local −y, each
 * 0 shut to 1 fully open. A side with no platform screen doors is simply left at
 * 0, so a train never opens onto the tunnel wall. Leaves with no side (a screen
 * door, a lift cabin) follow `plus`.
 */
export function setDoorsSides(root: THREE.Object3D, plus: number, minus: number): void {
  const doors = (root.userData.doorParts ?? root.userData.doors ?? []) as THREE.Object3D[]
  const plusMotion = trainDoorMotion(plus)
  const minusMotion = minus === plus ? plusMotion : trainDoorMotion(minus)
  for (const d of doors) {
    const side = (d.userData.side as number | undefined) ?? 1
    const t = side >= 0 ? plus : minus
    const closed = (d.userData.closedX as number) ?? d.position.x
    const sign = (d.userData.openSign as number) ?? 1
    const travel = (d.userData.travel as number) ?? 0.32
    if (d.userData.plugTravel) {
      const pose = side >= 0 ? plusMotion : minusMotion
      if (d.userData.runnerReach !== undefined) {
        const { runnerReach, runnerStroke, closedAngle } = d.userData
        const angle = Math.asin(runnerReach - (1 - pose.plug) * runnerStroke)
        d.rotation.z = closedAngle - sign * side * (angle - Math.asin(runnerReach - runnerStroke))
        continue
      }
      d.position.x = closed + sign * travel * pose.slide
      d.position.y = d.userData.closedY + side * d.userData.plugTravel * pose.plug
    } else d.position.x = closed + sign * travel * t
  }
  syncTrainDoorBatches(root)
}

/**
 * Slide every registered door leaf of `root` to progress `t` (0 shut, 1 fully
 * open). The caller owns the easing/progress; this only places the geometry.
 */
export function setDoors(root: THREE.Object3D, t: number): void {
  setDoorsSides(root, t, t)
}

export class TrainModel extends PieceBuilder {
  readonly kind = 'train'
  build(pose: TrainPose): THREE.Group {
    return buildTrain(this.ctx.mats, pose)
  }
}

