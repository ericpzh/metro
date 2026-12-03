import * as THREE from 'three'
import { normalizeCityStyle, type CityStyle } from '../sim/cityStyles.ts'
import { storeyBand } from '../sim/constants.ts'
import { trainScaleForStorey } from '../sim/stock.ts'
import type { StaffPoint, StaffPost, StaffRole } from '../sim/stationStaff.ts'
import { crowdVisible } from './levelSlicing.ts'
import { PASSENGER_ACTIVITY_GARMENTS } from './passengerActivities.ts'
import { PASSENGER_LIBRARY, STAFF_UNIFORM_OUTFIT, passengerFrames, passengerMesh, type PassengerDetail } from './passengerModel.ts'
import { setStaffUniformCity } from './staffUniforms.ts'
import { setStaffWorkTime, staffWorkAction, staffWorkDuration, staffWorkPhase, type StaffWorkClip } from './staffWork.ts'
import type { SceneContext } from './scene/systems/SceneSystem.ts'

type StaffMesh = THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
interface PatrolLeg { from: StaffPoint; to: StaffPoint; starts: number; leaves: number; walks: number; ends: number; distance: number }
interface Worker { post: StaffPost; legs: PatrolLeg[]; duration: number; action: number; phase: number }
interface StaffDraw { mesh: StaffMesh; slots: number }

const BIN_SERVICE_SECONDS = staffWorkDuration('bin')
const BIN_ACTION = staffWorkAction('bin')
const DOOR_ACTION = staffWorkAction('door')
const DOOR_SECONDS = staffWorkDuration('door')
const BIN_APPROACH_SECONDS = .85
const CLEANER_SPEED = 1.05
const DEFAULT_CLIP: Record<StaffRole, StaffWorkClip> = {
  security: 'detector', ticketing: 'ticketBooth', driver: 'driver', store: 'checkout',
  office: 'office', mechanic: 'inspection', cleaner: 'bin',
}

function makeWorker(post: StaffPost): Worker {
  let duration = 0, distance = 0
  const route = post.patrol ?? []
  const legs = route.map((from, i) => {
    const to = route[(i + 1) % route.length]
    const starts = duration
    const leaves = starts + (Number.isFinite(from.yaw) ? BIN_SERVICE_SECONDS : 0)
    const walks = leaves + (from.doorKey === undefined ? 0 : DOOR_SECONDS)
    const metres = Math.hypot(to.x - from.x, to.y - from.y)
    duration = walks + metres / CLEANER_SPEED
    const leg = { from, to, starts, leaves, walks, ends: duration, distance }
    distance += metres
    return leg
  })
  const clip = post.task ?? (post.role === 'security' && post.seated ? 'screeningDesk' : DEFAULT_CLIP[post.role])
  return { post, legs, duration, action: staffWorkAction(clip), phase: staffWorkPhase(post.id, clip) }
}

function patrolLegAt(legs: PatrolLeg[], phase: number): PatrolLeg {
  return legs.find(leg => phase < leg.ends) ?? legs[0]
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
const matrix = new THREE.Matrix4()
const facing = new THREE.Vector3(0, 0, 1)
const rotation = new THREE.Quaternion()
const position = new THREE.Vector3()
const size = new THREE.Vector3()

function writeStaff(mesh: StaffMesh, slot: number, point: StaffPoint, scale: number, activity: number, time: number,
  distance = 0, gait = 0, localTime = false): void {
  position.set(point.x, point.y, point.z)
  size.setScalar(scale)
  matrix.compose(position, rotation.setFromAxisAngle(facing, point.yaw), size)
  mesh.setMatrixAt(slot, matrix)
  passengerFrames(distance, 0, gait, pose)
  mesh.geometry.getAttribute('passengerPose').setXYZW(slot, ...pose)
  mesh.geometry.getAttribute('passengerActivity').setXYZW(slot, activity, time, Number(localTime), 0)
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
export function trainDriver(spot: THREE.Vector3, express: boolean, identity: string): StaffMesh {
  const mesh = uniformedStaffMesh(1, 'low', 'driver')
  const clip = express ? 'expressDriver' : 'driver'
  writeStaff(mesh, 0, { x: spot.x, y: spot.y, z: spot.z, yaw: 0 }, 1, staffWorkAction(clip), staffWorkPhase(identity, clip))
  upload({ mesh, slots: 1 })
  return mesh
}

export class StationStaffView {
  readonly openDoors = new Set<string>()
  private doorPatrols: Worker[] = []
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
    this.doorPatrols = []
    this.openDoors.clear()
    if (!roster.length) this.lastTime = 0
    for (const value of this.roles.values()) value.workers.length = 0
    for (const post of roster) {
      let role = this.roles.get(post.role)
      if (!role) {
        role = { workers: [], draws: {} }
        this.roles.set(post.role, role)
      }
      const worker = makeWorker(post)
      role.workers.push(worker)
      if (worker.legs.some(leg => leg.from.doorKey !== undefined)) this.doorPatrols.push(worker)
    }
    for (const [id, role] of this.roles) if (!role.workers.length) {
      for (const draw of Object.values(role.draws)) this.remove(draw.mesh)
      this.roles.delete(id)
    }
    return true
  }

  setVisible(shown: boolean): void {
    if (shown && !this.shown) this.lastView = ''
    this.shown = shown
    for (const role of this.roles.values()) for (const draw of Object.values(role.draws)) draw.mesh.visible = shown
  }

  clipMaterials(): THREE.Material[] {
    return [...this.roles.values()].flatMap(role => Object.values(role.draws).map(draw => draw.mesh.material))
  }

  render(seconds: number, playing: boolean, plane: THREE.Plane | null): void {
    const timeChanged = playing && this.lastTime !== seconds
    if (timeChanged) this.lastTime = seconds
    if (timeChanged || !this.lastView) {
      this.openDoors.clear()
      for (const { legs, duration } of this.doorPatrols) {
        const phase = this.lastTime % duration
        const leg = patrolLegAt(legs, phase)
        if (phase >= leg.leaves && leg.from.doorKey !== undefined) this.openDoors.add(leg.from.doorKey)
      }
    }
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
      if (timeChanged || changed) for (const draw of Object.values(draws)) setStaffWorkTime(draw.mesh.material, this.lastTime)
      if (!changed && !(id === 'cleaner' && timeChanged)) continue
      for (const draw of Object.values(draws)) draw.slots = 0
      for (const { post, legs, duration, action, phase: offset } of workers) {
        if (!crowdVisible(post.z - 1, activeZ, ghost, hideUI || cutaway, levelBase, storeyHeight)) continue
        const detail = detailEnabled && (graphicsQuality === 'low' || (!hideUI &&
          storeyBand(post.z - 1, levelBase, storeyHeight) !== activeZ)) ? 'low' : 'full'
        let draw = draws[detail]
        if (!draw || draw.mesh.instanceMatrix.count < workers.length) {
          const old = draw
          const mesh = uniformedStaffMesh(workers.length, detail, id)
          setStaffUniformCity(mesh.material, city)
          setStaffWorkTime(mesh.material, this.lastTime)
          mesh.material.clippingPlanes = plane ? [plane] : null
          this.ctx.scene.add(mesh)
          if (old) this.remove(old.mesh)
          draw = draws[detail] = { mesh, slots: 0 }
        }
        let activity = action, time = offset, distance = 0, gait = 0, localTime = false
        let point: StaffPoint = post
        if (duration > 0) {
          const phase = this.lastTime % duration
          const leg = patrolLegAt(legs, phase)
          const { from, to, starts, leaves, walks, ends } = leg
          if (phase < leaves) {
            const service = phase - starts
            const walk = from.serviceWalk ?? .48
            const reach = walk * Math.min(1, service / BIN_APPROACH_SECONDS, (BIN_SERVICE_SECONDS - service) / BIN_APPROACH_SECONDS)
            point = this.point
            point.x = from.x + Math.cos(from.yaw) * reach
            point.y = from.y + Math.sin(from.yaw) * reach
            point.z = from.z
            point.yaw = from.yaw
            gait = THREE.MathUtils.smoothstep(reach, 0, .1) * THREE.MathUtils.smoothstep(walk - reach, 0, .1)
            distance = reach
            activity = reach < walk ? 0 : BIN_ACTION
            time = service
            localTime = true
          } else if (phase < walks) {
            point = this.point
            point.x = from.x
            point.y = from.y
            point.z = from.z
            point.yaw = Math.atan2(to.y - from.y, to.x - from.x)
            activity = DOOR_ACTION
            time = phase - leaves
            localTime = true
          } else {
            const t = (phase - walks) / (ends - walks)
            point = this.point
            point.x = THREE.MathUtils.lerp(from.x, to.x, t)
            point.y = THREE.MathUtils.lerp(from.y, to.y, t)
            point.z = from.z
            point.yaw = Math.atan2(to.y - from.y, to.x - from.x)
            distance = leg.distance + (phase - walks) * CLEANER_SPEED
            const depart = walks > starts ? THREE.MathUtils.smoothstep(phase - walks, 0, .16) : 1
            const arrive = Number.isFinite(to.yaw) ? THREE.MathUtils.smoothstep(ends - phase, 0, .16) : 1
            gait = depart * arrive
            activity = 0
          }
        }
        writeStaff(draw.mesh, draw.slots++, point, scale, activity, time, distance, gait, localTime)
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
