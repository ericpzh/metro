import { updatePassengerDraws } from './passengerDraws.ts'
import * as THREE from 'three'
import { CREW_RETURN_SHARE, CREW_SEAT_FORWARD, driverMotion } from './driverMotion.ts'
import { normalizeCityStyle, type CityStyle } from '../sim/cityStyles.ts'
import { floorBandOrGround, floorsKey } from '../sim/floors.ts'
import { hashString } from '../sim/rng.ts'
import { trainScaleForStorey } from '../sim/stock.ts'
import { TRAIN_BERTH_HOLD, TRAIN_DEPART_HOLD } from '../sim/constants.ts'
import type { TrainDriverRun } from '../sim/trainSchedule.ts'
import { MECHANIC_INSPECTION_SECONDS, OFFICE_SHIFT_SECONDS, type StaffPoint, type StaffPost, type StaffRole } from '../sim/stationStaff.ts'
import { levelSide } from './levelSlicing.ts'
import { ANIME_META } from './animeCrowdMeta.ts'
import { generateAnimeStaff, type AnimeStaffSpec } from './animePeopleGenerator.ts'
import { passengerFrames, passengerMesh, type PassengerDetail } from './passengerModel.ts'
import type { ModelDetail } from './detailPolicy.ts'
import { readHumanLodCamera, useFarHumanLod } from './humanLod.ts'
import { setStaffUniformCity } from './staffUniforms.ts'
import { setStaffWorkTime, staffWorkAction, staffWorkDuration, staffWorkPhase, type StaffWorkClip } from './staffWork.ts'
import type { SceneContext } from './scene/systems/SceneSystem.ts'

type StaffMesh = THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
interface PatrolLeg { from: StaffPoint; to: StaffPoint; starts: number; leaves: number; walks: number; ends: number; distance: number }
interface Worker { post: StaffPost; legs: PatrolLeg[]; duration: number; stagger: number; action: number; phase: number }
interface StaffDraw { mesh: StaffMesh; hair: StaffMesh; slots: number }
export interface StaffTarget { id: string; role: StaffRole; moving: boolean }
export type VisitStaffTarget = (target: StaffTarget, x: number, y: number, z: number, height: number) => void
type DrawnWorker = { target: StaffTarget; point: StaffPoint; height: number }

const BIN_SERVICE_SECONDS = staffWorkDuration('bin')
const BIN_ACTION = staffWorkAction('bin')
const DOOR_ACTION = staffWorkAction('door')
const DOOR_SECONDS = staffWorkDuration('door')
const BIN_APPROACH_SECONDS = 0.85
const STAFF_SPEED = 1.05
const DEFAULT_CLIP: Record<StaffRole, StaffWorkClip> = {
  security: 'detector', ticketing: 'ticketBooth', driver: 'driver', store: 'checkout',
  office: 'office', mechanic: 'inspection', cleaner: 'bin',
}

function makeWorker(post: StaffPost): Worker {
  let duration = 0, distance = 0
  const route = post.patrol ?? []
  const dwell = post.role === 'office' ? OFFICE_SHIFT_SECONDS : post.role === 'mechanic' ? MECHANIC_INSPECTION_SECONDS : BIN_SERVICE_SECONDS
  const legs = route.map((from, i) => {
    const to = route[(i + 1) % route.length]
    const starts = duration
    const leaves = starts + (Number.isFinite(from.yaw) ? dwell : 0)
    const walks = leaves + (from.doorKey === undefined ? 0 : DOOR_SECONDS)
    const metres = Math.hypot(to.x - from.x, to.y - from.y)
    duration = walks + metres / STAFF_SPEED
    const leg = { from, to, starts, leaves, walks, ends: duration, distance }
    distance += metres
    return leg
  })
  const clip = post.task ?? (post.role === 'security' && post.seated ? 'screeningDesk' : DEFAULT_CLIP[post.role])
  const stagger = post.staggerPatrol ? (hashString(`${post.id}:shift`) / 0x100000000) *
    (post.role === 'office' ? 60 : dwell * 0.75) : 0
  return { post, legs, duration, stagger, action: staffWorkAction(clip), phase: staffWorkPhase(post.id, clip) }
}

function patrolLegAt(legs: PatrolLeg[], phase: number): number {
  let low = 0, high = legs.length - 1
  while (low < high) {
    const mid = (low + high) >>> 1
    if (phase < legs[mid].ends) high = mid
    else low = mid + 1
  }
  return low
}

function createAnimeStaffPair(capacity: number, detail: PassengerDetail, role: StaffRole, city: CityStyle): { mesh: StaffMesh; hair: StaffMesh } {
  const mesh = passengerMesh(capacity, detail, 'staff', city) as StaffMesh
  mesh.name = 'station-staff-' + role
  mesh.userData.stationStaff = true
  const hair = passengerMesh(capacity, detail, 'hair', city) as StaffMesh
  hair.name = 'station-staff-hair-' + role
  hair.userData.stationStaff = true
  return { mesh, hair }
}

const pose: [number, number, number, number] = [0, 0, 0, 0]
const matrix = new THREE.Matrix4()
const facing = new THREE.Vector3(0, 0, 1)
const rotation = new THREE.Quaternion()
const position = new THREE.Vector3()
const size = new THREE.Vector3()

function writeStaffParts(mesh: StaffMesh, hair: StaffMesh, slot: number, spec: AnimeStaffSpec): void {
  mesh.geometry.getAttribute('animePart').setXYZW(slot, spec.staffMeshIndex, spec.bodyIndex, 0, 1)
  mesh.geometry.getAttribute('animeTile').setXYZW(slot, spec.tileX, spec.tileY, 0, 0)
  hair.geometry.getAttribute('animePart').setXYZW(slot, spec.hairIndex, spec.bodyIndex, 0, 1)
  const hMeta = ANIME_META.hairs[spec.hairIndex]
  hair.geometry.getAttribute('animeTile').setXYZW(slot, hMeta?.tileX ?? 0, hMeta?.tileY ?? 0, hMeta?.sheet ?? -1, 0)
}

function writeStaff(
  mesh: StaffMesh,
  hair: StaffMesh,
  slot: number,
  spec: AnimeStaffSpec,
  point: StaffPoint,
  scale: number,
  activity: number,
  time: number,
  distance = 0,
  gait = 0,
  localTime = false,
): void {
  position.set(point.x, point.y, point.z)
  size.setScalar(scale)
  matrix.compose(position, rotation.setFromAxisAngle(facing, point.yaw), size)
  mesh.setMatrixAt(slot, matrix)
  hair.setMatrixAt(slot, matrix)
  // Staff walk uses the medium profile (profile 1) for their exact anime body (woman/man).
  passengerFrames(distance, 0, gait, pose, 1, spec.bodyIndex)
  mesh.geometry.getAttribute('passengerPose').setXYZW(slot, pose[0], pose[1], pose[2], pose[3])
  hair.geometry.getAttribute('passengerPose').setXYZW(slot, pose[0], pose[1], pose[2], pose[3])
  mesh.geometry.getAttribute('passengerActivity').setXYZW(slot, activity, time, Number(localTime), 0)
  hair.geometry.getAttribute('passengerActivity').setXYZW(slot, activity, time, Number(localTime), 0)
  writeStaffParts(mesh, hair, slot, spec)
}

function uploadPair(draw: StaffDraw): void {
  const { mesh, hair, slots } = draw
  mesh.count = slots
  hair.count = slots
  updatePassengerDraws(mesh)
  updatePassengerDraws(hair)
  if (!slots) return
  mesh.instanceMatrix.needsUpdate = true
  hair.instanceMatrix.needsUpdate = true
  for (const name of ['passengerPose', 'passengerActivity', 'animePart', 'animeTile']) {
    mesh.geometry.getAttribute(name).needsUpdate = true
  }
  for (const name of ['passengerPose', 'passengerActivity', 'animePart', 'animeTile']) {
    hair.geometry.getAttribute(name).needsUpdate = true
  }
}

/** Update an existing anime train driver's uniform mesh/tile & hat-compressed hair for a new city. */
export function updateTrainDriverCity(driver: StaffMesh, city: unknown): void {
  const identity = driver.userData.driverIdentity as string | undefined
  const hair = driver.userData.hairMesh as StaffMesh | undefined
  if (!identity || !hair) return
  const spec = generateAnimeStaff(city, 'driver', `driver:${identity}`)
  driver.userData.spec = spec
  writeStaffParts(driver, hair, 0, spec)
  updatePassengerDraws(driver)
  updatePassengerDraws(hair)
  driver.geometry.getAttribute('animePart').needsUpdate = true
  driver.geometry.getAttribute('animeTile').needsUpdate = true
  hair.geometry.getAttribute('animePart').needsUpdate = true
  hair.geometry.getAttribute('animeTile').needsUpdate = true
}

/** A single anime crew member, parented to the leading cab so it interpolates with the train. */
export function trainDriver(
  spot: THREE.Vector3,
  express: boolean,
  identity: string,
  detail: ModelDetail = 'high',
  city: unknown = 'guangzhou',
): StaffMesh {
  const normalizedCity = normalizeCityStyle(city)
  const { mesh, hair } = createAnimeStaffPair(1, detail, 'driver', normalizedCity)
  const clip = express ? 'expressDriver' : 'driver'
  const spec = generateAnimeStaff(normalizedCity, 'driver', `driver:${identity}`)
  writeStaff(mesh, hair, 0, spec, { x: spot.x + CREW_SEAT_FORWARD, y: spot.y, z: spot.z, yaw: 0 }, 1, staffWorkAction(clip), staffWorkPhase(identity, clip))
  uploadPair({ mesh, hair, slots: 1 })
  mesh.userData.driverIdentity = identity
  mesh.userData.spec = spec
  mesh.userData.clip = clip
  mesh.userData.phase = staffWorkPhase(identity, clip)
  mesh.userData.hairMesh = hair
  mesh.add(hair)
  return mesh
}

// Sample from the train clock so seeking or replacing a model mid-stop needs no event replay.
export function driverStopProgress(run: TrainDriverRun | undefined, alpha: number): number {
  if (!run) return 0
  const t = run.seconds + alpha
  switch (run.phase) {
    case 'berth': return Math.min(1, t / TRAIN_BERTH_HOLD)
    case 'opening': case 'dwell': case 'closing': return 1
    case 'hold': return Math.max(0, 1 - t / (TRAIN_DEPART_HOLD * CREW_RETURN_SHARE))
    default: return 0
  }
}

export function poseTrainDriver(mesh: StaffMesh, panel: THREE.Object3D, spot: THREE.Vector3,
  side: number, progress: number, returning: boolean): void {
  const cab = mesh.parent!
  const { position: seat, express } = cab.userData.driverSeat
  const { spec, clip, phase } = mesh.userData
  const { closed, hinge, doorX } = panel.userData
  const { x, y, z, yaw, rise, pull, swing, distance, gait, doorTime } = driverMotion(progress, returning,
    express, side, seat.x, seat.y, seat.z, doorX, cab.userData.halfWidth)
  panel.rotation.z = -side * swing
  panel.position.copy(hinge).applyQuaternion(panel.quaternion).negate().add(hinge).add(closed)
  panel.position.y -= side * pull
  panel.userData.poseHinges(pull, swing)
  spot.set(x, y, z)
  const hair = mesh.userData.hairMesh as StaffMesh
  const interacting = doorTime >= 0
  const activity = rise < 1 ? staffWorkAction(clip) : interacting ? DOOR_ACTION : 0
  const time = interacting ? doorTime : phase
  writeStaff(mesh, hair, 0, spec, { x: spot.x, y: spot.y, z: spot.z, yaw }, 1,
    activity, time, distance, gait, interacting)
  for (const part of [mesh, hair]) {
    part.geometry.getAttribute('passengerActivity').setW(0, rise < 1 ? -rise : 0)
  }
  uploadPair({ mesh, hair, slots: 1 })
}

export class StationStaffView {
  readonly openDoors = new Set<string>()
  private doorPatrols: Worker[] = []
  private ctx: SceneContext
  private roster?: readonly StaffPost[]
  private roles = new Map<StaffRole, { workers: Worker[]; draw?: StaffDraw; farDraw?: StaffDraw }>()
  private farIds = new Set<string>()
  private loadedDetail: ModelDetail | null = null
  private shown = true
  private lastTime = 0
  private lastView = ''
  private city?: CityStyle
  private point: StaffPoint = { x: 0, y: 0, z: 0, yaw: 0 }
  private drawn = new Map<string, DrawnWorker>()
  private workersById = new Map<string, Worker>()

  constructor(ctx: SceneContext) { this.ctx = ctx }

  setRoster(roster: readonly StaffPost[]): boolean {
    if (this.roster === roster) return false
    this.roster = roster
    this.lastView = ''
    this.doorPatrols = []
    this.openDoors.clear()
    this.drawn.clear()
    this.workersById.clear()
    if (!roster.length) this.lastTime = 0
    for (const value of this.roles.values()) value.workers.length = 0
    for (const post of roster) {
      let role = this.roles.get(post.role)
      if (!role) {
        role = { workers: [] }
        this.roles.set(post.role, role)
      }
      const worker = makeWorker(post)
      role.workers.push(worker)
      this.workersById.set(post.id, worker)
      if (worker.legs.some(leg => leg.from.doorKey !== undefined)) this.doorPatrols.push(worker)
    }
    for (const [id, role] of this.roles) if (!role.workers.length) {
      if (role.draw) this.remove(role.draw)
      if (role.farDraw) this.remove(role.farDraw)
      this.roles.delete(id)
    }
    this.farIds.clear()
    return true
  }

  /** Unload all staff meshes when switching LOD tiers so only the active tier (+ Low fallback) stays resident. */
  unloadModels(): void {
    for (const role of this.roles.values()) {
      if (role.draw) {
        this.remove(role.draw)
        role.draw = undefined
      }
      if (role.farDraw) {
        this.remove(role.farDraw)
        role.farDraw = undefined
      }
    }
    this.farIds.clear()
    this.loadedDetail = null
    this.lastView = ''
  }

  setVisible(shown: boolean): void {
    if (shown && !this.shown) this.lastView = ''
    this.shown = shown
    for (const role of this.roles.values()) {
      if (role.draw) {
        role.draw.mesh.visible = shown
        role.draw.hair.visible = shown
      }
      if (role.farDraw) {
        role.farDraw.mesh.visible = shown
        role.farDraw.hair.visible = shown
      }
    }
  }

  clipMaterials(): THREE.Material[] {
    const mats: THREE.Material[] = []
    for (const role of this.roles.values()) {
      if (role.draw) mats.push(role.draw.mesh.material, role.draw.hair.material)
      if (role.farDraw) mats.push(role.farDraw.mesh.material, role.farDraw.hair.material)
    }
    return mats
  }

  visitTargets(visit: VisitStaffTarget): void {
    if (!this.shown) return
    for (const { target, point, height } of this.drawn.values()) visit(target, point.x, point.y, point.z, height)
  }

  /** Current footprint and the planned walk to the next work stop, including any staff doors. */
  inspect(id: string, route: Float32Array): { point: StaffPoint; count: number } | undefined {
    const drawn = this.shown ? this.drawn.get(id) : undefined
    const worker = this.workersById.get(id)
    if (!drawn || !worker) return
    const { point } = drawn
    const { legs, duration, stagger } = worker
    let count = 0
    const append = ({ x, y, z }: StaffPoint) => { route[count++] = x; route[count++] = y; route[count++] = z }
    if (legs.length > 1 && route.length >= 6) {
      append(point)
      const index = patrolLegAt(legs, (this.lastTime + stagger) % duration)
      const leg = legs[index]
      if (worker.post.role === 'cleaner' && Number.isFinite(leg.from.yaw) &&
          (this.lastTime + stagger) % duration < leg.leaves) append(leg.from)
      for (let i = 0; i < legs.length && count + 3 <= route.length; i++) {
        const next = legs[(index + i) % legs.length].to
        append(next)
        if (Number.isFinite(next.yaw)) break
      }
    }
    return { point, count }
  }

  render(seconds: number, playing: boolean, plane: THREE.Plane | null, camera?: THREE.Camera): void {
    const timeChanged = playing && this.lastTime !== seconds
    if (timeChanged) this.lastTime = seconds
    if (timeChanged || !this.lastView) {
      this.openDoors.clear()
      for (const { legs, duration, stagger } of this.doorPatrols) {
        const phase = (this.lastTime + stagger) % duration
        const leg = legs[patrolLegAt(legs, phase)]
        if (phase >= leg.leaves && leg.from.doorKey !== undefined) this.openDoors.add(leg.from.doorKey)
      }
    }
    if (!this.roles.size || !this.shown) return
    const { activeZ, ghost, hideUI, cutaway, levelBase, storeyHeight, floors, detailEnabled, graphicsQuality } = this.ctx
    const city = normalizeCityStyle(this.ctx.stationData?.cityStyle ?? this.ctx.stationData?.city)
    if (this.city !== city) {
      this.city = city
      for (const [roleId, role] of this.roles) {
        if (role.draw) setStaffUniformCity(role.draw.mesh.material, city)
        if (role.farDraw) setStaffUniformCity(role.farDraw.mesh.material, city)
        let nearSlot = 0, farSlot = 0
        for (const { post } of role.workers) {
          if (!this.drawn.has(post.id)) continue
          const spec = generateAnimeStaff(city, roleId, post.id)
          if (this.farIds.has(post.id)) {
            if (role.farDraw) writeStaffParts(role.farDraw.mesh, role.farDraw.hair, farSlot++, spec)
          } else if (role.draw) {
            writeStaffParts(role.draw.mesh, role.draw.hair, nearSlot++, spec)
          }
        }
        for (const [draw, count] of [[role.draw, nearSlot], [role.farDraw, farSlot]] as const) {
          if (!draw || !count) continue
          draw.mesh.geometry.getAttribute('animePart').needsUpdate = true
          draw.mesh.geometry.getAttribute('animeTile').needsUpdate = true
          draw.hair.geometry.getAttribute('animePart').needsUpdate = true
          draw.hair.geometry.getAttribute('animeTile').needsUpdate = true
        }
      }
    }
    const detail: ModelDetail = graphicsQuality ?? 'high'
    if (this.loadedDetail !== null && this.loadedDetail !== detail) this.unloadModels()
    this.loadedDetail = detail
    const lodCam = readHumanLodCamera(camera)
    const camKey = detail !== 'low' && lodCam.active
      ? `|${Math.round(lodCam.x)},${Math.round(lodCam.y)},${Math.round(lodCam.z)},${Math.round(lodCam.viewScale * 100)}`
      : ''
    const view = `${activeZ}|${ghost}|${hideUI}|${cutaway}|${levelBase}|${storeyHeight}|${floorsKey(floors)}|${detailEnabled}|${detail}${camKey}`
    const changed = this.lastView !== view
    this.lastView = view
    const scale = trainScaleForStorey(storeyHeight)
    const ensureDraw = (current: StaffDraw | undefined, cap: number, tier: ModelDetail, roleId: StaffRole): StaffDraw => {
      if (current && current.mesh.instanceMatrix.count >= cap) return current
      const { mesh, hair } = createAnimeStaffPair(cap, tier, roleId, city)
      setStaffUniformCity(mesh.material, city)
      setStaffWorkTime(mesh.material, this.lastTime)
      setStaffWorkTime(hair.material, this.lastTime)
      mesh.material.clippingPlanes = plane ? [plane] : null
      hair.material.clippingPlanes = plane ? [plane] : null
      mesh.visible = this.shown
      hair.visible = this.shown
      this.ctx.scene.add(mesh)
      this.ctx.scene.add(hair)
      if (current) this.remove(current)
      return { mesh, hair, slots: 0 }
    }
    for (const [id, role] of this.roles) {
      const { workers } = role
      if (timeChanged || changed) {
        if (role.draw) {
          setStaffWorkTime(role.draw.mesh.material, this.lastTime)
          setStaffWorkTime(role.draw.hair.material, this.lastTime)
        }
        if (role.farDraw) {
          setStaffWorkTime(role.farDraw.mesh.material, this.lastTime)
          setStaffWorkTime(role.farDraw.hair.material, this.lastTime)
        }
      }
      if (!changed && !(timeChanged && workers.some(worker => worker.duration > 0))) continue
      if (role.draw) role.draw.slots = 0
      if (role.farDraw) role.farDraw.slots = 0
      for (const { post, legs, duration, stagger, action, phase: offset } of workers) {
        const staffBand = floorBandOrGround(post.z - 1, floors, levelBase, storeyHeight)
        const staffSide = levelSide([staffBand], activeZ)
        if (!(hideUI || cutaway) && !(staffSide === 'active' || (ghost && staffSide === 'below'))) {
          this.drawn.delete(post.id)
          continue
        }
        let activity = action, time = offset, distance = 0, gait = 0, localTime = false
        let point: StaffPoint = post
        let seated = post.seated
        if (duration > 0) {
          const phase = (this.lastTime + stagger) % duration
          const leg = legs[patrolLegAt(legs, phase)]
          const { from, to, starts, leaves, walks, ends } = leg
          seated = post.role === 'office' && phase < leaves
          if (phase < leaves) {
            point = from
            if (post.role === 'cleaner') {
              const service = phase - starts
              const walk = from.serviceWalk ?? 0.48
              const reach = walk * Math.min(1, service / BIN_APPROACH_SECONDS, (BIN_SERVICE_SECONDS - service) / BIN_APPROACH_SECONDS)
              point = this.point
              point.x = from.x + Math.cos(from.yaw) * reach
              point.y = from.y + Math.sin(from.yaw) * reach
              point.z = from.z
              point.yaw = from.yaw
              gait = THREE.MathUtils.smoothstep(reach, 0, 0.1) * THREE.MathUtils.smoothstep(walk - reach, 0, 0.1)
              distance = reach
              activity = reach < walk ? 0 : BIN_ACTION
              time = service
              localTime = true
            } else if (from.task) {
              activity = staffWorkAction(from.task)
              time = staffWorkPhase(post.id, from.task)
            }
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
            distance = leg.distance + (phase - walks) * STAFF_SPEED + stagger
            const depart = walks > starts ? THREE.MathUtils.smoothstep(phase - walks, 0, 0.16) : 1
            const arrive = Number.isFinite(to.yaw) ? THREE.MathUtils.smoothstep(ends - phase, 0, 0.16) : 1
            gait = depart * arrive
            activity = 0
          }
        }
        const spec = generateAnimeStaff(city, id, post.id)
        const height = (seated ? (spec.body === 'man' ? 1.42 : 1.32) : spec.baseHeight) * scale
        const drawn = this.drawn.get(post.id)
        if (drawn) {
          Object.assign(drawn.point, point)
          drawn.height = height
        } else this.drawn.set(post.id, { target: { id: post.id, role: id, moving: legs.length > 1 }, point: { ...point }, height })
        const otherLevel = !(hideUI || cutaway) && staffSide !== 'active'
        const isFar = useFarHumanLod(detail, lodCam, point.x, point.y, point.z, otherLevel, this.farIds.has(post.id))
        if (isFar) this.farIds.add(post.id)
        else this.farIds.delete(post.id)
        const draw = isFar
          ? (role.farDraw = ensureDraw(role.farDraw, workers.length, 'low', id))
          : (role.draw = ensureDraw(role.draw, workers.length, detail, id))
        writeStaff(draw.mesh, draw.hair, draw.slots++, spec, point, scale, activity, time, distance, gait, localTime)
      }
      if (role.draw) uploadPair(role.draw)
      if (role.farDraw) uploadPair(role.farDraw)
    }
  }

  private remove(draw: StaffDraw): void {
    for (const mesh of [draw.mesh, draw.hair]) {
      this.ctx.scene.remove(mesh)
      mesh.geometry.dispose()
      mesh.material.dispose()
      mesh.dispose()
    }
  }

  dispose(): void {
    this.setRoster([])
  }
}
