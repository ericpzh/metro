import * as THREE from 'three'
import { normalizeCityStyle, type CityStyle } from '../sim/cityStyles.ts'
import { storeyBand } from '../sim/constants.ts'
import { trainScaleForStorey } from '../sim/stock.ts'
import type { StaffPoint, StaffPost, StaffRole } from '../sim/stationStaff.ts'
import { crowdVisible } from './levelSlicing.ts'
import { PASSENGER_ACTIVITY_GARMENTS, passengerActivityOffset } from './passengerActivities.ts'
import { PASSENGER_LIBRARY, STAFF_UNIFORM_OUTFIT, passengerFrames, passengerMesh, type PassengerDetail } from './passengerModel.ts'
import { setStaffUniformCity } from './staffUniforms.ts'
import type { SceneContext } from './scene/systems/SceneSystem.ts'

type StaffMesh = THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
interface PatrolLeg { from: StaffPoint; to: StaffPoint; starts: number; leaves: number; ends: number; distance: number }
interface Worker { post: StaffPost; legs: PatrolLeg[]; duration: number }
interface StaffDraw { mesh: StaffMesh; slots: number }

const BIN_SERVICE_SECONDS = 5
const CLEANER_SPEED = 1.05
const SIT_KIND = 1
const REACH_KIND = 2

function makeWorker(post: StaffPost): Worker {
  let duration = 0, distance = 0
  const route = post.patrol ?? []
  const legs = route.map((from, i) => {
    const to = route[(i + 1) % route.length]
    const starts = duration
    const leaves = starts + (Number.isFinite(from.yaw) ? BIN_SERVICE_SECONDS : 0)
    const metres = Math.hypot(to.x - from.x, to.y - from.y)
    duration = leaves + metres / CLEANER_SPEED
    const leg = { from, to, starts, leaves, ends: duration, distance }
    distance += metres
    return leg
  })
  return { post, legs, duration }
}

function uniformedStaffMesh(capacity: number, detail: PassengerDetail, role: StaffRole): StaffMesh {
  const mesh = passengerMesh(capacity, detail, role) as StaffMesh
  mesh.name = 'station-staff-' + role
  // The crowd submits padded rows to mix outfits. Staff wear one base outfit
  // so their draw can stop at its last real triangle.
  const outfit = PASSENGER_LIBRARY[STAFF_UNIFORM_OUTFIT]
  const triangles = detail === 'low' ? outfit.lowTriangles : outfit.triangles
  const index = mesh.geometry.getIndex()!
  mesh.geometry.setIndex(new THREE.BufferAttribute(index.array.subarray(0, triangles * 3), 1))
  return mesh
}

const pose: [number, number, number, number] = [0, 0, 0, 0]
const offset: number[] = [0, 0, 0]
const matrix = new THREE.Matrix4()
const facing = new THREE.Vector3(0, 0, 1)
const rotation = new THREE.Quaternion()
const position = new THREE.Vector3()
const size = new THREE.Vector3()

function writeStaff(mesh: StaffMesh, slot: number, point: StaffPoint, scale: number, activity: number, time: number,
  distance = 0, walking = false, seatHeight = .49): void {
  let { x, y, z } = point
  if (activity === SIT_KIND) {
    // Use the same pelvis transform as seated riders to place the hips on the chair.
    passengerActivityOffset(activity, time, scale, offset)
    x -= offset[2] * scale * Math.cos(point.yaw)
    y -= offset[2] * scale * Math.sin(point.yaw)
    z += seatHeight - (.92 + offset[1]) * scale
  }
  position.set(x, y, z)
  size.setScalar(scale)
  matrix.compose(position, rotation.setFromAxisAngle(facing, point.yaw), size)
  mesh.setMatrixAt(slot, matrix)
  passengerFrames(distance, 0, walking ? 1 : 0, pose)
  mesh.geometry.getAttribute('passengerPose').setXYZW(slot, ...pose)
  mesh.geometry.getAttribute('passengerActivity').setXYZW(slot, activity, time, 0, activity === REACH_KIND ? 3 : 0)
  const garment = PASSENGER_ACTIVITY_GARMENTS[STAFF_UNIFORM_OUTFIT]
  mesh.geometry.getAttribute('passengerGarment').setXY(slot, ...garment)
  mesh.geometry.getAttribute('passengerOutfit').setX(slot, STAFF_UNIFORM_OUTFIT)
}

function upload(draw: StaffDraw): void {
  const { mesh, slots } = draw
  mesh.count = slots
  if (!slots) return
  mesh.instanceMatrix.needsUpdate = true
  for (const name of ['passengerPose', 'passengerActivity', 'passengerGarment', 'passengerOutfit']) {
    mesh.geometry.getAttribute(name).needsUpdate = true
  }
}

/** A single crew member, parented to the leading cab so it interpolates with the train. */
export function trainDriver(spot: THREE.Vector3, seatHeight: number): StaffMesh {
  const mesh = uniformedStaffMesh(1, 'low', 'driver')
  writeStaff(mesh, 0, { x: spot.x, y: spot.y, z: spot.z, yaw: 0 }, 1, SIT_KIND, 5, 0, false, seatHeight)
  upload({ mesh, slots: 1 })
  return mesh
}

export class StationStaffView {
  private ctx: SceneContext
  private roster?: readonly StaffPost[]
  private roles = new Map<StaffRole, { workers: Worker[]; draws: Partial<Record<PassengerDetail, StaffDraw>> }>()
  private shown = true
  private lastTime = 0
  private lastView = ''
  private city?: CityStyle
  private point: StaffPoint = { x: 0, y: 0, z: 0, yaw: 0 }

  constructor(ctx: SceneContext) { this.ctx = ctx }

  setRoster(roster: readonly StaffPost[]): boolean {
    if (this.roster === roster) return false
    this.roster = roster
    this.lastView = ''
    if (!roster.length) this.lastTime = 0
    for (const value of this.roles.values()) value.workers.length = 0
    for (const post of roster) {
      let role = this.roles.get(post.role)
      if (!role) {
        role = { workers: [], draws: {} }
        this.roles.set(post.role, role)
      }
      role.workers.push(makeWorker(post))
    }
    for (const [id, role] of this.roles) if (!role.workers.length) {
      for (const draw of Object.values(role.draws)) this.remove(draw.mesh)
      this.roles.delete(id)
    }
    return true
  }

  setVisible(shown: boolean): void {
    this.shown = shown
    for (const role of this.roles.values()) for (const draw of Object.values(role.draws)) draw.mesh.visible = shown
  }

  clipMaterials(): THREE.Material[] {
    return [...this.roles.values()].flatMap(role => Object.values(role.draws).map(draw => draw.mesh.material))
  }

  render(seconds: number, playing: boolean, plane: THREE.Plane | null): void {
    if (playing) this.lastTime = seconds
    if (!this.roles.size || !this.shown) return
    const { activeZ, ghost, hideUI, cutaway, levelBase, storeyHeight, detailEnabled, graphicsQuality } = this.ctx
    const city = normalizeCityStyle(this.ctx.stationData?.cityStyle ?? this.ctx.stationData?.city)
    if (this.city !== city) {
      this.city = city
      for (const role of this.roles.values()) for (const draw of Object.values(role.draws)) {
        setStaffUniformCity(draw.mesh.material, city)
      }
    }
    const view = `${activeZ}|${ghost}|${hideUI}|${cutaway}|${levelBase}|${storeyHeight}|${detailEnabled}|${graphicsQuality}`
    const changed = this.lastView !== view
    this.lastView = view
    const scale = trainScaleForStorey(storeyHeight)
    for (const [id, { workers, draws }] of this.roles) {
      if (!changed && !(id === 'cleaner' && playing)) continue
      for (const draw of Object.values(draws)) draw.slots = 0
      for (const { post, legs, duration } of workers) {
        if (!crowdVisible(post.z - 1, activeZ, ghost, hideUI || cutaway, levelBase, storeyHeight)) continue
        const detail = detailEnabled && (graphicsQuality === 'low' || (!hideUI &&
          storeyBand(post.z - 1, levelBase, storeyHeight) !== activeZ)) ? 'low' : 'full'
        let draw = draws[detail]
        if (!draw || draw.mesh.instanceMatrix.count < workers.length) {
          const old = draw
          const mesh = uniformedStaffMesh(workers.length, detail, id)
          setStaffUniformCity(mesh.material, city)
          mesh.material.clippingPlanes = plane ? [plane] : null
          this.ctx.scene.add(mesh)
          if (old) this.remove(old.mesh)
          draw = draws[detail] = { mesh, slots: 0 }
        }
        let activity = post.seated ? SIT_KIND : 0, time = post.seated ? 5 : 0, distance = 0, walking = false
        let point: StaffPoint = post
        if (duration > 0) {
          const phase = this.lastTime % duration
          const leg = legs.find(leg => phase < leg.ends) ?? legs[0]
          const { from, to, starts, leaves, ends } = leg
          if (phase < leaves) {
            const service = (phase - starts) / BIN_SERVICE_SECONDS
            const reach = .48 * Math.sin(service * Math.PI) ** 2
            point = this.point
            point.x = from.x + Math.cos(from.yaw) * reach
            point.y = from.y + Math.sin(from.yaw) * reach
            point.z = from.z
            point.yaw = from.yaw
            activity = REACH_KIND
            time = 9 * service
          } else {
            const t = (phase - leaves) / (ends - leaves)
            point = this.point
            point.x = THREE.MathUtils.lerp(from.x, to.x, t)
            point.y = THREE.MathUtils.lerp(from.y, to.y, t)
            point.z = from.z
            point.yaw = Math.atan2(to.y - from.y, to.x - from.x)
            walking = true
            distance = leg.distance + (phase - leaves) * CLEANER_SPEED
          }
        }
        writeStaff(draw.mesh, draw.slots++, point, scale, activity, time, distance, walking)
      }
      for (const draw of Object.values(draws)) upload(draw)
    }
  }

  private remove(mesh: StaffMesh): void {
    this.ctx.scene.remove(mesh)
    mesh.geometry.dispose()
    mesh.material.dispose()
    mesh.dispose()
  }

  dispose(): void {
    this.setRoster([])
  }
}
