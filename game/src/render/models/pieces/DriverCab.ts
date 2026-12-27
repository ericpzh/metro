import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { ModelDetail } from '../../detailPolicy.ts'
import { currentModelDetail, isHighDetail, isLowDetail, tierSegments } from '../tierGeometry.ts'
import { slab } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { CABIN_CEILING_Z, CABIN_FLOOR_Z } from '../../../sim/stock.ts'
import type { Stock } from '../../../sim/stock.ts'
import { CabFrontSurface } from './CabFrontSurface.ts'
import { cutCabApertures } from './CabApertures.ts'
import { cabRakeForStock, rakeCabFittings } from './CabRake.ts'
import { carShellAt, carShellProfile } from './CarShellProfile.ts'
import { dHalfWidth, dSection } from './DTrainShell.ts'
import { CABIN_END_DEPTH } from './TrainCabinRefit.ts'
import type { TrainCabinRefit } from './TrainCabinRefit.ts'

function partitionShape(stock: Stock, detail: ModelDetail): THREE.Shape {
  if (stock.cls === 'D') {
    const steps = tierSegments(64, 32, 32, detail)
    return new THREE.Shape(Array.from({ length: steps }, (_, i) => dSection(i / steps)))
  }
  const profile = carShellProfile(stock.width, detail)
  return new THREE.Shape([
    ...profile.map(({ y, z }) => new THREE.Vector2(y, z)),
    ...[...profile].reverse().map(({ y, z }) => new THREE.Vector2(-y, z)),
  ])
}

/** Local +x faces the windscreen on either end of the consist. */
export function buildDriverCab(parent: THREE.Group, mats: ModelMaterials, refit: TrainCabinRefit, stock: Stock,
  nose: number, outward: number, shell: THREE.BufferGeometry, apertures: THREE.Vector2[][],
  bumper?: { contours: THREE.Vector2[][]; back: number },
  quarterWindows?: { contours: THREE.Vector2[][]; lowContours?: THREE.Vector2[][]; above: number }): void {
  const detail = currentModelDetail()
  const cab = new THREE.Group()
  cab.name = 'driver-cab-interior'
  cab.position.x = nose
  cab.rotation.z = outward > 0 ? 0 : Math.PI
  parent.add(cab)

  const express = stock.cls === 'D', length = stock.cabLength ?? 2
  const seam = -length, floorZ = CABIN_FLOOR_Z
  const addBox = (name: string, mat: THREE.Material, x: number, y: number, z: number,
    dx: number, dy: number, dz: number) => {
    const box = slab(cab, mat, x, y, z, dx, dy, dz)
    box.name = name
    return box
  }
  const glazedLining = new THREE.Mesh(shell, mats.trainBody)
  glazedLining.name = 'driver-cab-lining'

  // The floor uses the actual nose silhouette at its upper and lower surfaces.
  const skin = new CabFrontSurface(shell)
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(-1, 0, 0)), hit = new THREE.Vector3()
  const addFloor = (name: string, height: number, rear: number, noseLimit: number) => {
    const halfWidth = (express ? dHalfWidth(height - .022) : carShellAt(stock.width, height - .022, true).y) - .022
    const outline = (steps: number) => {
      const points = [new THREE.Vector2(rear, -halfWidth)]
      for (let i = 0; i <= steps; i++) {
        const y = THREE.MathUtils.lerp(-halfWidth, halfWidth, i / steps)
        let front = 0
        for (const z of [height - .022, height]) {
          ray.origin.set(2, y, z)
          front = Math.min(front, skin.intersect(ray, hit)?.x ?? seam + .04)
        }
        points.push(new THREE.Vector2(Math.max(rear, Math.min(front - .025, noseLimit)), y))
      }
      points.push(new THREE.Vector2(rear, halfWidth))
      return new THREE.Shape(points)
    }
    const geometry = isLowDetail()
      ? new THREE.ShapeGeometry(outline(6), 1).translate(0, 0, .022)
      : new THREE.ExtrudeGeometry(outline(isHighDetail() ? 32 : 12), { depth: .022, bevelEnabled: false })
    const floor = new THREE.Mesh(geometry, refit.aisle)
    floor.position.z = height - .022
    floor.name = name
    cab.add(floor)
  }
  addFloor('driver-cab-floor', floorZ, seam, bumper ? bumper.back - .014 : 0)
  if (bumper) {
    // The under-desk deck closes off the coupler pocket and the two vent recesses.
    addFloor('driver-cab-nose-deck', .95, bumper.back - .015, 0)
    addBox('driver-cab-nose-deck-riser', refit.aisle, bumper.back - .025, 0, (.95 + floorZ) / 2, .034, 2.55, .95 - floorZ)
  }

  cutCabApertures(glazedLining, apertures)
  if (quarterWindows) cutCabApertures(glazedLining, quarterWindows.contours, 1, quarterWindows.above, 'plan', quarterWindows.lowContours)
  if (bumper) cutCabApertures(glazedLining, bumper.contours, 1, bumper.back)
  {
    const geometry = glazedLining.geometry
    const positions = geometry.getAttribute('position'), normals = geometry.getAttribute('normal')
    const position = new THREE.Vector3(), normal = new THREE.Vector3()
    for (let i = 0; i < positions.count; i++) {
      position.fromBufferAttribute(positions, i)
      normal.fromBufferAttribute(normals, i)
      position.addScaledVector(normal, -.012)
      positions.setXYZ(i, position.x, position.y, position.z)
      normals.setXYZ(i, -normal.x, -normal.y, -normal.z)
    }
    // Point the lining into the room so the exterior paint wins at every tier.
    for (let i = 0; i < positions.count; i += 3) for (const attribute of [positions, normals]) {
      position.fromBufferAttribute(attribute, i + 1)
      normal.fromBufferAttribute(attribute, i + 2)
      attribute.setXYZ(i + 1, normal.x, normal.y, normal.z)
      attribute.setXYZ(i + 2, position.x, position.y, position.z)
    }
  }
  if (!express) rakeCabFittings([glazedLining], 0, 1, cabRakeForStock(stock.cls))
  cab.add(glazedLining)

  const wallGeometry = isLowDetail()
    ? new THREE.ShapeGeometry(partitionShape(stock, 'low'), 1).rotateY(Math.PI / 2).rotateX(Math.PI / 2).translate(CABIN_END_DEPTH / 2, 0, 0)
    : new THREE.ExtrudeGeometry(partitionShape(stock, detail), { depth: CABIN_END_DEPTH, bevelEnabled: false }).rotateY(Math.PI / 2).rotateX(Math.PI / 2)
  const finish = express ? refit.expressEndWood ?? refit.expressSeat ?? refit.brushed : refit.lining
  const bulkhead = new THREE.Mesh(wallGeometry, finish)
  bulkhead.name = `${stock.cls.toLowerCase()}-driver-cab-partition`
  bulkhead.position.x = seam
  cab.add(bulkhead)

  const doorHeight = CABIN_CEILING_Z - floorZ - .14
  const doorZ = floorZ + doorHeight / 2 + .016
  for (const direction of [-1, 1]) {
    const x = direction < 0 ? seam : seam + CABIN_END_DEPTH
    if (isHighDetail()) {
      addBox('driver-cab-door-frame', mats.trainDark, x + direction * .008, 0, doorZ, .021, .794, doorHeight)
      addBox('driver-cab-crew-door', finish, x + direction * .022, 0, doorZ, .014, .757, doorHeight - .035)
      addBox('driver-cab-door-pull', refit.brushed, x + direction * .034, -.284, 1.57, .022, .053, .152)
      addBox('driver-cab-door-pull-recess', mats.trainDark, x + direction * .047, -.284, 1.57, .007, .029, .106)
      addBox('driver-cab-door-kickplate', refit.brushed, x + direction * .033, 0, floorZ + .092, .010, .713, .112)
    }
    for (const side of [-1, 1]) {
      if (isHighDetail()) {
        addBox('driver-cab-wall-kickplate', refit.brushed, x + direction * .009, side * .82, floorZ + .076, .014, .76, .13)
      }
      if (express && direction < 0) {
        if (isHighDetail()) addBox('d-driver-cab-monitor-bezel', mats.trainDark, x - .017, side * .89, 2.06, .031, .427, .264)
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(.396, .232), refit.tv)
        screen.rotation.set(Math.PI / 2, 0, -Math.PI / 2, 'ZYX')
        screen.position.set(x - .035, side * .89, 2.06)
        screen.name = 'd-driver-cab-monitor-screen'
        cab.add(screen)
      }
    }
  }

  // C has a front evacuation door alongside its workstation.
  const centre = stock.cls === 'C' ? -stock.width * .205 : 0
  const deskX = express ? -2.27 : -.65
  const seatFloor = floorZ + (express ? .47 : 0)
  if (express) {
    const platformHeight = seatFloor - floorZ
    addBox('driver-cab-raised-platform', refit.aisle, -2.84, 0, floorZ + platformHeight / 2, 1.78, 1.91, platformHeight)
    if (isHighDetail()) {
      addBox('driver-cab-platform-step', refit.aisle, -3.84, 0, floorZ + platformHeight / 4, .35, 1.34, platformHeight / 2)
      addBox('driver-cab-step-nosing', refit.brushed, -4.00, 0, floorZ + platformHeight / 2, .035, 1.34, .016)
    }
  }
  const span = stock.cls === 'C' ? .49 : Math.min(stock.width / 2 - .26, 1.19)
  const corners = [[-.25, -span], [.12, -span], [.28, -.62 * span], [.28, .62 * span], [.12, span], [-.25, span], [-.34, .57 * span], [-.34, -.57 * span]]
  const deskGeometry = isLowDetail()
    ? new THREE.BoxGeometry(.656, 2 * span + .036, .171).translate(-.03, 0, .0675)
    : new THREE.ExtrudeGeometry(new THREE.Shape(corners.map(([x, y]) => new THREE.Vector2(x, y))),
      isHighDetail()
        ? { depth: .135, bevelEnabled: true, bevelThickness: .018, bevelSize: .018, bevelSegments: 2 }
        : { depth: .135, bevelEnabled: false })
  const desk = new THREE.Mesh(deskGeometry, mats.trainDark)
  const deskZ = express ? 1.94 : 1.44
  const slope = .28
  desk.rotation.y = -Math.atan(slope)
  desk.position.set(deskX, centre, deskZ - .135)
  desk.name = 'driver-cab-console'
  cab.add(desk)
  const controls = new THREE.Group()
  controls.position.set(deskX, centre, deskZ + .009)
  controls.rotation.y = desk.rotation.y
  cab.add(controls)
  for (const y of [-.66 * span, 0, .66 * span]) {
    const width = Math.min(.374, span * .51)
    if (isHighDetail()) {
      const bezel = slab(controls, refit.brushed, .038, y, .012, .262, width + .04, .036)
      bezel.name = 'driver-cab-instrument-bezel'
    }
    const display = new THREE.Mesh(new THREE.PlaneGeometry(width, .213), refit.driverDisplay)
    display.rotation.z = -Math.PI / 2
    display.position.set(.038, y, .032)
    display.name = 'driver-cab-instrument-display'
    controls.add(display)
    if (isHighDetail()) {
      for (const [i, mat] of [refit.light, refit.brushed, mats.gateRed].entries()) {
        const btn = slab(controls, mat, -.142, y + (i - 1) * .052, .014, .037, .033, .019)
        btn.name = 'driver-cab-console-button'
      }
    }
  }
  if (isHighDetail()) {
    const leverY = span * .8
    const leverBase = slab(controls, mats.rubber, -.196, leverY, .031, .094, .12, .06)
    leverBase.name = 'driver-cab-controller-base'
    const lever = slab(controls, mats.steel, -.194, leverY, .086, .029, .029, .13)
    lever.rotation.y = -.35; lever.name = 'driver-cab-controller'
    const leverGrip = slab(controls, mats.trainDark, -.215, leverY, .149, .066, .113, .046)
    leverGrip.name = 'driver-cab-controller-grip'
    for (const y of [-.78 * span, .78 * span])
      addBox('driver-cab-console-support', refit.lining, deskX + .035, centre + y, (deskZ + seatFloor - .12) / 2, .277, .20, deskZ - seatFloor - .12)
  }

  const seatX = express ? deskX - .93 : deskX - .68
  cab.userData.driverSeat = { position: new THREE.Vector3(seatX, centre, seatFloor), express }
  const chair = (name: string, x: number, z: number, dx: number, dy: number, dz: number, radius: number) => {
    const mesh = new THREE.Mesh(
      isHighDetail() ? new RoundedBoxGeometry(dx, dy, dz, 3, radius) : new THREE.BoxGeometry(dx, dy, dz),
      mats.trainDark)
    mesh.name = name
    mesh.position.set(x, centre, z)
    cab.add(mesh)
    return mesh
  }
  if (isHighDetail()) addBox('driver-cab-seat-pedestal', mats.darkSteel, seatX, centre, seatFloor + .192, .163, .235, .384)
  chair('driver-cab-seat', seatX, seatFloor + .427, .448, .492, .118, .050)
  const back = chair('driver-cab-seat-back', seatX - .225, seatFloor + .734, .124, .467, .600, .060)
  back.rotation.y = -.12
  if (isHighDetail()) {
    chair('driver-cab-seat-headrest', seatX - .258, seatFloor + 1.073, .128, .294, .146, .061)
    for (const side of [-1, 1]) {
      addBox('driver-cab-seat-armrest', mats.rubber, seatX - .077, centre + side * .273, seatFloor + .587, .24, .079, .052)
      addBox('driver-cab-seat-armrest-post', mats.darkSteel, seatX - .15, centre + side * .26, seatFloor + .488, .043, .039, .16)
    }
    addBox('driver-cab-light', refit.light, seam + .39, 0, 2.994, .132, .59, .028)
  }
}
