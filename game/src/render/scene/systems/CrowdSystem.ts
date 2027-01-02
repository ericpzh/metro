// CrowdSystem — the people: the agent InstancedMeshes, the density/zone
// overlays, the 选择 tool's route preview and the turnstile leaves the crowd
// pushes through (moved verbatim from `render/scene.ts`: `setAgents`,
// `setDensity`, `setOverlayVisible`, `setZoneOverlay`, `buildZoneLabels`,
// `clearZoneLabels`, `zoneLabelMaterial`, `renderAgents`, `setAgentsVisible`,
// `agentLevelVisible`, `detectGateCrossings`, `updateGates`, `stepGateWing`).
//
// Authored, animated anime silhouettes in size-grouped instanced draws. This
// intentionally replaces §11's limb-less Shapes style. Each gate
// cycle is crowd-driven: every crossing queues one open/hold/close leaf cycle.
//
// The route preview belongs here because it belongs to a person: one passenger's
// remaining walk, painted light blue on the floor by `render/routeLine.ts`, with a
// ring on the passenger it is for and a ring where it ends. It is read-only —
// `pickAgent` and `setRoute` never touch the sim.

import * as THREE from 'three'
import { plannedCells } from '../../../sim/blockPlans.ts'
import { packKey } from '../../../sim/types.ts'
import { planFaces } from '../../planFaces.ts'
import { updatePassengerDraws } from '../../passengerDraws.ts'
import {
  passengerMesh, passengerFrames, passengerWalkDistance, passengerAppearance, passengerSpec,
  passengerDisplayedActivity, passengerActionChannel, passengerActivityClip,
  passengerWalkFirstFrame, PASSENGER_LIBRARY, PASSENGER_WALK_FRAMES, PASSENGER_WALK_PROFILES,
  releasePassengerAssets, releasePassengerTier, retainPassengerAssets,
} from '../../passengerModel.ts'
import type { PassengerAppearance } from '../../passengerModel.ts'
import type { AnimePassengerSpec } from '../../animePeopleGenerator.ts'
import { ANIME_META } from '../../animeCrowdMeta.ts'
import { isDenseStation, type ModelDetail } from '../../detailPolicy.ts'
import { readHumanLodCamera, useFarHumanLod } from '../../humanLod.ts'
import { passengerWalkProfile } from '../../../sim/walking.ts'
import { unpackActivity, packActivity, activityEndTime, ACTIVITY_DURATION } from '../../../sim/activities.ts'
import { passengerActivityOffset } from '../../passengerActivities.ts'
import { gateContact, PassengerPanels, stairFrames } from '../../passengerContact.ts'
import { StationStaffView, type StaffTarget, type VisitStaffTarget } from '../../stationStaffView.ts'
import { approachesPublicDoor } from '../../swingDoorMotion.ts'
import { setGateWing } from '../../models.ts'
import { AgentRenderState, AgentState } from '../../../sim/types.ts'
import { PASSENGER_CULL_RADIUS_SCALE, PASSENGER_INSTANCE_CAPACITY } from '../../../sim/constants.ts'
import { floorBand, floorsKey, groundDisplayBand, hasGroundFloor } from '../../../sim/floors.ts'
import { ZONE_PAINT_LIST } from '../../../sim/zones.ts'
import type { ResolvedZonePoly } from '../../../sim/zoneTiles.ts'
import { contactShadowVisible, crowdVisible, densityLevelVisible, sliceOptions, type SliceOptions } from '../../levelSlicing.ts'
import {
  ROUTE_MAX_POINTS,
  ROUTE_MAX_QUADS,
  ROUTE_QUAD_VERTS,
  ROUTE_LIFT,
  routeIndices,
  writeRouteRibbon,
} from '../../routeLine.ts'
import { SceneSystem } from './SceneSystem.ts'
import type { GateWing, SceneContext } from './SceneSystem.ts'
import type { AudioSceneEvent } from '../../audioScene.ts'

/**
 * The route preview's colour — the light blue §9.5's 选择 tool draws a passenger's
 * walk in. Deliberately outside the crowd and line palettes: it is not a person
 * and not a line, it is the path of the one being watched.
 */
const ROUTE_BLUE = 0x7fd4ff

/** How close to the pointer, in screen pixels, a passenger has to be to be picked. */
const AGENT_PICK_RADIUS = 14

/**
 * How far apart, in pixels, two bodies are the *same* click: inside this the pick
 * falls through to whichever stands in front, because two people 3 px apart on
 * screen are one person to the pointer and the player meant the front one.
 */
const AGENT_PICK_TIE_PX = 3

/** How much nearer than the passenger a solid face has to be before it hides them. */
const AGENT_PICK_CLEARANCE = 0.8

/** Sim seconds a turnstile leaf takes to slide open, hold, and shut. */
const GATE_OPEN_S = 0.25
const GATE_HOLD_S = 0.45
const GATE_SHUT_S = 0.35
/** Half a gate cell: the lane plane sits at the cell centre, so a passenger at
 *  least this far out is outside the turnstile footprint (see `GATE_CLEAR_RADIUS`,
 *  which holds the queue at 0.62 m). Used to tell "stepping into the gate" from
 *  "waiting outside it". */
const GATE_EDGE = 0.5

function losIndex(m2: number): number {
  if (m2 >= 1.2) return 0
  if (m2 >= 0.9) return 1
  if (m2 >= 0.7) return 2
  if (m2 >= 0.4) return 3
  if (m2 >= 0.2) return 4
  return 5
}

// Idle frame-0 Carry bone centres [leftX, leftY, leftZ, rightX, rightY, rightZ, handbagDrop, purseDrop]
// per body [woman, man, boy, girl] so handheld bags can be transported upright onto the 0.82 m sink deck during Wash.
const IDLE_CARRY_BY_BODY: readonly (readonly number[])[] = [
  [0.152, 0.742, 0.037, -0.194, 0.732, 0.037, 0.252, 0.188],
  [0.208, 0.798, 0.039, -0.250, 0.785, 0.041, 0.283, 0.211],
  [0.137, 0.541, 0.028, -0.164, 0.532, 0.029, 0.201, 0.150],
  [0.132, 0.496, 0.028, -0.157, 0.487, 0.028, 0.201, 0.150],
]

const LOS_HEX = [0x3fb27f, 0x7fc46a, 0xf7d84b, 0xf2a541, 0xe4572e, 0xb0182b]
function losColor(i: number): number {
  return i >= LOS_HEX.length ? 0x30384a : LOS_HEX[i]
}

/**
 * One prepared crowd draw and the per-frame packing state it carries: the slot
 * identity map (so a swap does not rewrite outfit/ink), its own attribute set and
 * the number of instances packed this frame.
 */
interface FarCrowdDraw {
  mesh: THREE.InstancedMesh
  hairMesh: THREE.InstancedMesh
  pose: THREE.InstancedBufferAttribute
  activity: THREE.InstancedBufferAttribute
  animePart: THREE.InstancedBufferAttribute
  animeTile: THREE.InstancedBufferAttribute
  outfit: THREE.InstancedBufferAttribute
  level: THREE.InstancedBufferAttribute
  hairPose: THREE.InstancedBufferAttribute
  hairActivity: THREE.InstancedBufferAttribute
  hairPart: THREE.InstancedBufferAttribute
  hairTile: THREE.InstancedBufferAttribute
  ids: Float64Array
  count: number
  appearance: boolean
}

interface CrowdDraw extends FarCrowdDraw {
  bagMesh: THREE.InstancedMesh
  bagPose: THREE.InstancedBufferAttribute
  bagActivity: THREE.InstancedBufferAttribute
  bagPart: THREE.InstancedBufferAttribute
  bagIds: Float64Array
  bagCount: number
  bagAppearance: boolean
}

export class CrowdSystem extends SceneSystem {
  readonly staff: StationStaffView
  agents: THREE.InstancedMesh
  agentHairs: THREE.InstancedMesh
  agentBags: THREE.InstancedMesh
  farAgents: THREE.InstancedMesh | null = null
  farAgentHairs: THREE.InstancedMesh | null = null
  private draw!: CrowdDraw
  private farDraw: FarCrowdDraw | null = null
  private farIds = new Set<number>()
  private loadedDetail: ModelDetail
  blobs: THREE.InstancedMesh
  overlay: THREE.InstancedMesh | null = null
  private overlayCapacity = 0
  private densityNodes: Float32Array | null = null
  private densityValues: Float32Array | null = null
  private densityOn = false
  private densitySlice: SliceOptions = { ghost: true, autoCeiling: false, hideAbove: false }
  private densityStraight = false
  private densityDense = false
  private densitySliceSynced = false
  private densityClip: THREE.Plane | null = null
  zoneOverlay: THREE.InstancedMesh | null = null
  private zonePlans?:THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>

  private dropZonePlans() {
    this.zonePlans?.removeFromParent()
    this.zonePlans?.geometry.dispose()
    this.zonePlans?.material.dispose()
    this.zonePlans=undefined
  }
  /** Flat text labels naming the zone of each area, shown with the zone map. */
  zoneLabels: THREE.Group = new THREE.Group()
  /** One label material per zone, cached: the text texture is the same everywhere. */
  private zoneLabelMats = new Map<string, THREE.MeshBasicMaterial>()
  /** Shared quad the zone labels are drawn on, so a rebuild allocates no geometry. */
  private zoneLabelGeo: THREE.PlaneGeometry | null = null
  prev = new Float32Array(0)
  cur = new Float32Array(0)
  /** Frame-to-frame id -> slot lookups, so interpolation pairs the same agent. */
  private prevId = new Map<number, number>()
  private nextId = new Map<number, number>()
  followAgentId: number | null = null
  onEyePose?: (x: number, y: number, z: number, yaw: number) => void
  onFollowLost?: () => void
  agentCount = 0
  /** Turnstile leaves, slid open as the crowd passes through their lanes. */
  gateWings: GateWing[] = []
  swingDoors: Array<{ moduleId?: string; pivot: THREE.Group; sign: number; x: number; y: number; z: number; open: number; target: number;
    occupied: boolean; nx: number; ny: number; width: number; staffKey?: string; cubicleX?: number; cubicleY?: number; closePending?: boolean }> = []
  private walkDoorOverrides: ReadonlyMap<string, number> | null = null
  activitySinks: Array<{stream: THREE.Object3D; x: number; y: number; z: number}> = []
  private readonly panels = new PassengerPanels()
  private gateGrid = new Map<number, GateWing[]>()
  private gateGridSig: readonly [number, GateWing | undefined, GateWing | undefined] = [-1, undefined, undefined]
  private doorGrid = new Map<number, CrowdSystem['swingDoors']>()
  private doorGridSig: readonly [number, CrowdSystem['swingDoors'][number] | undefined, CrowdSystem['swingDoors'][number] | undefined] = [-1, undefined, undefined]
  private sinkGrid = new Map<number, CrowdSystem['activitySinks']>()
  private sinkGridSig: readonly [number, CrowdSystem['activitySinks'][number] | undefined, CrowdSystem['activitySinks'][number] | undefined] = [-1, undefined, undefined]
  /** The 选择 tool's route line, its own scratch buffer, and the two rings. */
  private route: THREE.Mesh
  private routePos: Float32Array
  private agentRing: THREE.Mesh
  private destRing: THREE.Mesh
  /** The passenger the route belongs to, or -1: set by `setRoute`, read per frame. */
  private routeAgentId = -1
  private routeStaffId: string | null = null
  private staffRoute = new Float32Array(ROUTE_MAX_POINTS * 3)
  /** Whether the last route had a drawable line and a destination to ring. */
  private routeDrawn = false
  private destDrawn = false
  /** The crowd's own 显示 switch (`setAgentsVisible`), held for the route preview. */
  private agentsShown = true
  /** Scratch for `pickAgent`: one point, cloned into view space and into NDC. */
  private pickView = new THREE.Matrix4()
  private pickVec = new THREE.Vector3()
  private pickTop = new THREE.Vector3()
  private playing = true
  private resumeSnapshotPending = false
  private frozen = new Map<number, { stair: number; position: THREE.Vector3; yaw: number; pose: [number, number, number, number]; activity: [number, number, number, number] }>()
  private previousActivities = new Float32Array(0)
  private renderedActivities = new Float32Array(PASSENGER_INSTANCE_CAPACITY * 4)
  private activityScratch = [0, 0, 0]
  private previousActivityScratch = [0, 0, 0]
  private activityOffsetScratch = [0,0,0]
  private yaws = new Float32Array(0)
  private yawInit = new Uint8Array(0)
  private gaitPhases = new Float32Array(0)
  private gaitWeights = new Float32Array(0)
  private lastRenderTime = 0
  private snapshotVersion = 0
  private renderedKey = ''
  private renderedPoses = new Float32Array(PASSENGER_INSTANCE_CAPACITY * 4)
  private appearances = new Float64Array(PASSENGER_INSTANCE_CAPACITY * 5)
  private agentSpecs: AnimePassengerSpec[] = []
  private frustum = new THREE.Frustum()
  private projection = new THREE.Matrix4()
  private bodySphere = new THREE.Sphere()
  private poseScratch: [number, number, number, number] = [0, 0, 0, 0]
  private actClipScratch: [number, number, number, number] = [0, 0, 0, 0]
  private appearanceScratch: PassengerAppearance = [0, 0, 0, 0, 0]
  private specScratch: Partial<AnimePassengerSpec> = {}
  private passengerColor = new THREE.Color()
  private bagColor = new THREE.Color()
  private tmpP = new THREE.Vector3()

  constructor(ctx: SceneContext) {
    super(ctx)
    retainPassengerAssets()
    this.staff = new StationStaffView(ctx)
    this.loadedDetail = this.ctx.graphicsQuality ?? 'high'
    this.agents = passengerMesh(PASSENGER_INSTANCE_CAPACITY, this.loadedDetail, 'outfit')
    this.agentHairs = passengerMesh(PASSENGER_INSTANCE_CAPACITY, this.loadedDetail, 'hair')
    this.agentBags = passengerMesh(PASSENGER_INSTANCE_CAPACITY, this.loadedDetail, 'bag')
    this.ctx.scene.add(this.agents)
    this.ctx.scene.add(this.agentHairs)
    this.ctx.scene.add(this.agentBags)

    const blobGeo = new THREE.CircleGeometry(0.42, 10)
    this.blobs = new THREE.InstancedMesh(blobGeo, this.ctx.mats.blob, PASSENGER_INSTANCE_CAPACITY)
    this.blobs.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.blobs.frustumCulled = false
    this.blobs.renderOrder = 2
    this.ctx.scene.add(this.blobs)
    this.ctx.scene.add(this.zoneLabels)
    this.draw = this.drawRecord(this.agents, this.agentHairs, this.agentBags)
    if (this.loadedDetail !== 'low') this.createFarDraws(this.agents.visible)

    // The 选择 tool's route preview: one ribbon on the walk surface, a ring under
    // the passenger it belongs to and a ring where the walk ends. The position
    // buffer is sized for the longest route there is and the draw range picks the
    // part in use, so following a walking passenger uploads no new geometry and
    // allocates nothing (`render/routeLine.ts` is where the quads are worked out).
    this.routePos = new Float32Array(ROUTE_MAX_QUADS * ROUTE_QUAD_VERTS * 3)
    const routeGeo = new THREE.BufferGeometry()
    routeGeo.setAttribute('position', new THREE.BufferAttribute(this.routePos, 3))
    routeGeo.setIndex(new THREE.BufferAttribute(routeIndices(ROUTE_MAX_QUADS), 1))
    routeGeo.setDrawRange(0, 0)
    this.route = new THREE.Mesh(
      routeGeo,
      new THREE.MeshBasicMaterial({ color: ROUTE_BLUE, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }),
    )
    this.route.renderOrder = 2
    this.route.frustumCulled = false
    this.route.visible = false
    this.ctx.scene.add(this.route)

    this.agentRing = this.routeRing(0.3, 0.46, 0.95)
    this.destRing = this.routeRing(0.36, 0.54, 0.8)
  }

  /** The attribute set and slot map one prepared crowd draw packs into. */
  private drawRecord(
    mesh: THREE.InstancedMesh,
    hairMesh: THREE.InstancedMesh,
    bagMesh: THREE.InstancedMesh,
  ): CrowdDraw {
    return {
      mesh,
      hairMesh,
      bagMesh,
      pose: mesh.geometry.getAttribute('passengerPose') as THREE.InstancedBufferAttribute,
      activity: mesh.geometry.getAttribute('passengerActivity') as THREE.InstancedBufferAttribute,
      animePart: mesh.geometry.getAttribute('animePart') as THREE.InstancedBufferAttribute,
      animeTile: mesh.geometry.getAttribute('animeTile') as THREE.InstancedBufferAttribute,
      outfit: mesh.geometry.getAttribute('passengerOutfit') as THREE.InstancedBufferAttribute,
      level: mesh.geometry.getAttribute('passengerLevel') as THREE.InstancedBufferAttribute,
      hairPose: hairMesh.geometry.getAttribute('passengerPose') as THREE.InstancedBufferAttribute,
      hairActivity: hairMesh.geometry.getAttribute('passengerActivity') as THREE.InstancedBufferAttribute,
      hairPart: hairMesh.geometry.getAttribute('animePart') as THREE.InstancedBufferAttribute,
      hairTile: hairMesh.geometry.getAttribute('animeTile') as THREE.InstancedBufferAttribute,
      bagPose: bagMesh.geometry.getAttribute('passengerPose') as THREE.InstancedBufferAttribute,
      bagActivity: bagMesh.geometry.getAttribute('passengerActivity') as THREE.InstancedBufferAttribute,
      bagPart: bagMesh.geometry.getAttribute('animePart') as THREE.InstancedBufferAttribute,
      ids: new Float64Array(PASSENGER_INSTANCE_CAPACITY).fill(-1),
      bagIds: new Float64Array(PASSENGER_INSTANCE_CAPACITY).fill(-1),
      count: 0,
      bagCount: 0,
      appearance: false,
      bagAppearance: false,
    }
  }

  private farDrawRecord(mesh: THREE.InstancedMesh, hairMesh: THREE.InstancedMesh): FarCrowdDraw {
    return {
      mesh,
      hairMesh,
      pose: mesh.geometry.getAttribute('passengerPose') as THREE.InstancedBufferAttribute,
      activity: mesh.geometry.getAttribute('passengerActivity') as THREE.InstancedBufferAttribute,
      animePart: mesh.geometry.getAttribute('animePart') as THREE.InstancedBufferAttribute,
      animeTile: mesh.geometry.getAttribute('animeTile') as THREE.InstancedBufferAttribute,
      outfit: mesh.geometry.getAttribute('passengerOutfit') as THREE.InstancedBufferAttribute,
      level: mesh.geometry.getAttribute('passengerLevel') as THREE.InstancedBufferAttribute,
      hairPose: hairMesh.geometry.getAttribute('passengerPose') as THREE.InstancedBufferAttribute,
      hairActivity: hairMesh.geometry.getAttribute('passengerActivity') as THREE.InstancedBufferAttribute,
      hairPart: hairMesh.geometry.getAttribute('animePart') as THREE.InstancedBufferAttribute,
      hairTile: hairMesh.geometry.getAttribute('animeTile') as THREE.InstancedBufferAttribute,
      ids: new Float64Array(PASSENGER_INSTANCE_CAPACITY).fill(-1),
      count: 0,
      appearance: false,
    }
  }

  private createFarDraws(visible: boolean): void {
    if (this.farDraw) return
    this.farAgents = passengerMesh(PASSENGER_INSTANCE_CAPACITY, 'low', 'outfit')
    this.farAgentHairs = passengerMesh(PASSENGER_INSTANCE_CAPACITY, 'low', 'hair')
    this.farAgents.visible = visible
    this.farAgentHairs.visible = visible
    this.ctx.scene.add(this.farAgents)
    this.ctx.scene.add(this.farAgentHairs)
    this.farDraw = this.farDrawRecord(this.farAgents, this.farAgentHairs)
  }

  private disposeFarDraws(): void {
    for (const oldMesh of [this.farAgents, this.farAgentHairs]) {
      if (!oldMesh) continue
      this.ctx.scene.remove(oldMesh)
      oldMesh.geometry.dispose()
      ;(oldMesh.material as THREE.Material).dispose()
      oldMesh.dispose()
    }
    this.farAgents = null
    this.farAgentHairs = null
    this.farDraw = null
    this.farIds.clear()
  }

  /** Unload old-tier crowd + staff meshes and load ONLY the newly selected LOD tier (+ Low distance fallback). */
  switchDetail(detail: ModelDetail): void {
    if (detail === this.loadedDetail) return
    const previous = this.loadedDetail
    const oldVisible = this.agents.visible
    this.staff.unloadModels()
    for (const oldMesh of [this.agents, this.agentHairs, this.agentBags]) {
      this.ctx.scene.remove(oldMesh)
      oldMesh.geometry.dispose()
      ;(oldMesh.material as THREE.Material).dispose()
      oldMesh.dispose()
    }
    if (detail === 'low') this.disposeFarDraws()
    if (previous !== 'low') releasePassengerTier(previous)

    this.loadedDetail = detail
    this.agents = passengerMesh(PASSENGER_INSTANCE_CAPACITY, detail, 'outfit')
    this.agentHairs = passengerMesh(PASSENGER_INSTANCE_CAPACITY, detail, 'hair')
    this.agentBags = passengerMesh(PASSENGER_INSTANCE_CAPACITY, detail, 'bag')
    this.agents.visible = oldVisible
    this.agentHairs.visible = oldVisible
    this.agentBags.visible = oldVisible
    this.ctx.scene.add(this.agents)
    this.ctx.scene.add(this.agentHairs)
    this.ctx.scene.add(this.agentBags)
    this.draw = this.drawRecord(this.agents, this.agentHairs, this.agentBags)
    if (detail !== 'low') this.createFarDraws(oldVisible)
    this.farIds.clear()
    this.renderedKey = ''
    this.snapshotVersion++
  }

  applyDetail(): void {
    this.switchDetail(this.ctx.graphicsQuality ?? 'high')
  }

  /** One flat ring of the route preview, lying on the floor. */
  private routeRing(inner: number, outer: number, opacity: number): THREE.Mesh {
    const geo = new THREE.RingGeometry(inner, outer, 24)
    geo.rotateX(-Math.PI / 2)
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: ROUTE_BLUE, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }),
    )
    mesh.renderOrder = 2
    mesh.frustumCulled = false
    mesh.visible = false
    this.ctx.scene.add(mesh)
    return mesh
  }

  /**
   * The 选择 tool's route preview: the xyz waypoints of one passenger's remaining
   * walk, and the passenger they belong to. An empty route puts the line away; a
   * `null`-ish id (-1) means nobody is selected at all.
   */
  setRoute(points: Float32Array, agentId: number): void {
    this.snapshotVersion++
    this.routeAgentId = agentId
    if (this.routeStaffId !== null) return
    this.writeRoute(points)
  }

  setStaffSelection(id: string | null): void {
    if (this.routeStaffId === id) return
    this.routeStaffId = id
    this.snapshotVersion++
    this.clearRoute()
  }

  renderStaffSelection(inspectDriver: (id: string, route: Float32Array) => { point: THREE.Vector3; count: number } | undefined): void {
    if (this.routeStaffId === null) return
    const inspected = this.staff.inspect(this.routeStaffId, this.staffRoute) ?? inspectDriver(this.routeStaffId, this.staffRoute)
    if (!inspected || !this.agentsShown || this.followAgentId !== null) {
      this.clearRoute()
      return
    }
    const { point, count } = inspected
    this.agentRing.position.set(point.x, point.y, point.z + .02)
    this.agentRing.visible = true
    if (count) this.writeRoute(this.staffRoute.subarray(0, count))
    else this.clearRoute(false)
  }

  private clearRoute(clearPerson = true): void {
    this.routeDrawn = this.destDrawn = this.route.visible = this.destRing.visible = false
    if (clearPerson) this.agentRing.visible = false
  }

  private writeRoute(points: Float32Array): void {
    const total = Math.floor(points.length / 3)
    const n = Math.min(total, ROUTE_MAX_POINTS)
    if (n < 2) {
      this.clearRoute(false)
      return
    }
    const quads = writeRouteRibbon(n === total ? points : points.subarray(0, n * 3), this.routePos)
    const attr = this.route.geometry.getAttribute('position') as THREE.BufferAttribute
    // Only the vertices in use are uploaded: the buffer is sized for the longest
    // route there is, and a short one should not re-send the whole of it.
    attr.clearUpdateRanges()
    attr.addUpdateRange(0, quads * ROUTE_QUAD_VERTS * 3)
    attr.needsUpdate = true
    this.route.geometry.setDrawRange(0, quads * 6)
    this.routeDrawn = quads > 0
    this.route.visible = this.routeDrawn
    // The ring closes the line at the door, counter or exit the walk is aiming at.
    const last = (n - 1) * 3
    this.destRing.position.set(points[last], points[last + 1], points[last + 2] + ROUTE_LIFT)
    this.destDrawn = true
    this.destRing.visible = true
  }

  /** Materials the cutaway must slice with the floors (read by LevelSystem). */
  clipMaterials(): THREE.Material[] {
    const mats: THREE.Material[] = [
      this.agents.material as THREE.Material,
      this.agentHairs.material as THREE.Material,
      this.agentBags.material as THREE.Material,
      ...(this.farAgents ? [this.farAgents.material as THREE.Material] : []),
      ...(this.farAgentHairs ? [this.farAgentHairs.material as THREE.Material] : []),
      this.blobs.material as THREE.Material,
      // The route preview is drawn in the station too: a cut that hides the floor
      // it lies on has to hide the line as well.
      this.route.material as THREE.Material,
      this.agentRing.material as THREE.Material,
      this.destRing.material as THREE.Material,
      ...this.staff.clipMaterials(),
    ]
    if (this.overlay) mats.push(this.overlay.material as THREE.Material)
    return mats
  }

  /**
   * The passenger under the pointer, or -1 for none (§9.5's 选择 tool).
   *
   * The pick is **screen-space**, not a ray against the bodies: an agent is three
   * small instanced meshes and a ray would either miss a 0.3 m person or need a
   * fattened proxy for every one of three thousand. Instead every body on a storey
   * the slice draws is projected, and the one nearest the pointer within
   * `AGENT_PICK_RADIUS` wins — with the nearer body breaking a tie, so a passenger
   * standing in front of another is the one that is picked.
   *
   * "Nearest" is resolved to ~3 px (`AGENT_PICK_TIE_PX`): bodies 3 px apart on
   * screen are the same click, and the one standing in front is what the player
   * meant to hit. Past that the genuinely nearer body wins however deep it stands,
   * because a click 12 px onto one passenger is not a click on their neighbour.
   *
   * `blocker` is how far away the frontmost solid face under the pointer is (the
   * caller's own ray): a body a wall stands in front of is not on screen, and a
   * click that lands on the wall must not select it. The tolerance is generous
   * because the ray that finds the wall also finds the floor *under the passenger's
   * own feet*, which is a little nearer than the body when the click is low.
   */
  pickAgent(clientX: number, clientY: number, camera: THREE.Camera, rect: DOMRect, blocker: number): number {
    return this.pickPerson(clientX, clientY, camera, rect, blocker) as number
  }

  pickPerson(clientX: number, clientY: number, camera: THREE.Camera, rect: DOMRect, blocker: number,
    staff?: (visit: VisitStaffTarget) => void, clip?: THREE.Plane): number | StaffTarget {
    const n = this.agentCount
    if (!this.agentsShown) return -1
    const alpha = Math.max(0, Math.min(1, ((this.lastRenderTime >= this.ctx.lastStateTime ? this.lastRenderTime : performance.now()) - this.ctx.lastStateTime) / this.ctx.stateIntervalMs))
    const left = clientX - rect.left
    const top = clientY - rect.top
    this.pickView.copy(camera.matrixWorldInverse)
    let best: number | StaffTarget = -1
    let bestDist2 = AGENT_PICK_RADIUS * AGENT_PICK_RADIUS
    let bestDepth = Infinity
    const tie2 = AGENT_PICK_TIE_PX * AGENT_PICK_TIE_PX
    const consider = (target: number | StaffTarget) => {
      if (clip) {
        const bottom = clip.distanceToPoint(this.pickVec), top = clip.distanceToPoint(this.pickTop)
        if (bottom < 0 && top < 0) return
        if (bottom < 0) this.pickVec.lerp(this.pickTop, bottom / (bottom - top))
        else if (top < 0) this.pickTop.lerp(this.pickVec, top / (top - bottom))
      }
      this.pickVec.applyMatrix4(this.pickView)
      this.pickTop.applyMatrix4(this.pickView)
      // View space looks down -z, so anything at or behind the lens has no screen
      // position at all — projecting it would mirror it back into the picture.
      const bottomDepth = -this.pickVec.z, topDepth = -this.pickTop.z
      if (bottomDepth < 0.2 || topDepth < 0.2) return
      // A screen-space capsule spans feet to head, rather than making only one
      // point on a now much taller body selectable. It follows the drawn pose.
      this.pickVec.applyMatrix4(camera.projectionMatrix)
      this.pickTop.applyMatrix4(camera.projectionMatrix)
      const bx = ((this.pickVec.x + 1) / 2) * rect.width
      const by = ((1 - this.pickVec.y) / 2) * rect.height
      const sx = (this.pickTop.x - this.pickVec.x) * rect.width / 2
      const sy = (this.pickVec.y - this.pickTop.y) * rect.height / 2
      const length2 = sx * sx + sy * sy
      const along = length2 > 0 ? Math.max(0, Math.min(1, ((left - bx) * sx + (top - by) * sy) / length2)) : 0
      // Compare depth at the clicked part of the body. A fixed torso centre
      // incorrectly let a taller passenger behind a shorter one win the tie.
      const depth = (camera as THREE.PerspectiveCamera).isPerspectiveCamera
        ? 1 / ((1 - along) / bottomDepth + along / topDepth)
        : bottomDepth + (topDepth - bottomDepth) * along
      const dx = bx + sx * along - left
      const dy = by + sy * along - top
      const dist2 = dx * dx + dy * dy
      if (dist2 > AGENT_PICK_RADIUS * AGENT_PICK_RADIUS || depth > blocker + AGENT_PICK_CLEARANCE) return
      if (dist2 < bestDist2 - tie2 || (dist2 <= bestDist2 + tie2 && depth < bestDepth)) {
        best = target
        bestDist2 = dist2
        bestDepth = depth
      }
    }
    for (let i = 0; i < n; i++) {
      const o = i * 6
      const id = this.cur[o + 5]
      if (id === this.followAgentId) continue
      const frozen = this.frozen.get(id)
      const p = i * 3
      const x = frozen?.position.x ?? this.prev[p] + (this.cur[o] - this.prev[p]) * alpha
      const y = frozen?.position.y ?? this.prev[p + 1] + (this.cur[o + 1] - this.prev[p + 1]) * alpha
      const z = frozen?.position.z ?? this.prev[p + 2] + (this.cur[o + 2] - this.prev[p + 2]) * alpha
      if (!this.agentLevelVisible(z)) continue
      const spec = this.agentSpecs[i] ?? passengerSpec(id, this.specScratch)
      const height = spec.heightScale
      const offset = passengerActivityOffset(this.renderedActivities[i * 4], this.renderedActivities[i * 4 + 1], height, this.activityOffsetScratch, spec.bodyIndex)
      const yaw = frozen?.yaw ?? this.yaws[i]
      const ox = offset[2] * spec.depthScale * Math.cos(yaw) - offset[0] * spec.widthScale * Math.sin(yaw)
      const oy = offset[2] * spec.depthScale * Math.sin(yaw) + offset[0] * spec.widthScale * Math.cos(yaw)
      this.pickVec.set(x, y, z + 0.12 * height)
      this.pickTop.set(x + ox, y + oy, z + (spec.baseHeight + offset[1]) * height)
      consider(id)
    }
    staff?.((target, x, y, z, height) => {
      this.pickVec.set(x, y, z + .12)
      this.pickTop.set(x, y, z + height)
      consider(target)
    })
    return best
  }

  /** Pause captures the displayed pose, including an unfinished stride. Control
   * snapshots may repeat or reorder agents without turning walkers into idle. */
  setPlaying(on: boolean, now = performance.now()): void {
    if (on === this.playing) return
    if (!on) {
      this.renderAgents(now, undefined, true)
      const alpha = Math.max(0, Math.min(1, (now - this.ctx.lastStateTime) / this.ctx.stateIntervalMs))
      const pose = this.renderedPoses
      for (let i = 0; i < this.agentCount; i++) {
        const p = i * 3, o = i * 6
        this.frozen.set(this.cur[o + 5], {
          stair: this.cur[o + 3] === AgentRenderState.StairWalking ? this.cur[o + 2] - this.prev[p + 2] : 0,
          position: new THREE.Vector3(this.prev[p] + (this.cur[o] - this.prev[p]) * alpha,
            this.prev[p + 1] + (this.cur[o + 1] - this.prev[p + 1]) * alpha,
            this.prev[p + 2] + (this.cur[o + 2] - this.prev[p + 2]) * alpha),
          yaw: this.yaws[i], pose: [pose[i * 4], pose[i * 4 + 1], pose[i * 4 + 2], pose[i * 4 + 3]],
          activity: Array.from(this.renderedActivities.subarray(i * 4, i * 4 + 4)) as [number, number, number, number],
        })
      }
    } else {
      for (let i = 0; i < this.agentCount; i++) {
        const frozen = this.frozen.get(this.cur[i * 6 + 5])
        if (!frozen) continue
        frozen.position.toArray(this.prev, i * 3)
        this.yaws[i] = frozen.yaw
        const id = this.cur[i * 6 + 5]
        const spec = this.agentSpecs[i] ?? passengerSpec(id, this.specScratch)
        const firstFrame = passengerWalkFirstFrame(passengerWalkProfile(id), spec.bodyIndex)
        this.gaitPhases[i] = (frozen.pose[0] - firstFrame + frozen.pose[2]) / PASSENGER_WALK_FRAMES
        this.gaitWeights[i] = frozen.pose[3]
        this.previousActivities[i] = packActivity(frozen.activity[0],frozen.activity[1],frozen.yaw)
      }
      this.ctx.lastStateTime = now
      this.frozen.clear()
      this.resumeSnapshotPending = true
    }
    this.lastRenderTime = now
    this.playing = on
  }

  teleportBetweenStoreys = false
  private readonly presentationFloors=new Map<number,number>()

  /** A rigid presentation drag must move paused poses immediately, without interpolation. */
  snapPresentationPoses():void {
    for(let i=0;i<this.agentCount;i++) {
      const o=i*6,p=i*3
      this.prev[p]=this.cur[o];this.prev[p+1]=this.cur[o+1];this.prev[p+2]=this.cur[o+2]
      this.frozen.get(this.cur[o+5])?.position.set(this.cur[o],this.cur[o+1],this.cur[o+2])
    }
  }

  setAgents(buffer: Float32Array, count: number, intervalMs: number,presentationFloors?:ReadonlyMap<number,number>): void {
    const floats = count * 6
    // Play/pause controls publish a copy of the latest sim state. The first
    // resume copy must not replace the frozen origin with its future endpoint.
    if (this.resumeSnapshotPending) {
      this.resumeSnapshotPending = false
      if (count === this.agentCount && buffer.subarray(0, floats).every((value, i) => value === this.cur[i] &&
        (i%6!==5||!presentationFloors||presentationFloors.get(value)===this.presentationFloors.get(value)))) return
    }
    if (this.cur.length < floats) {
      // Preserve the old frame so ids that survive the resize still interpolate
      // from where they were rather than streaking in from the origin.
      const grown = new Float32Array(Math.max(floats, 4096))
      grown.set(this.cur)
      this.cur = grown
    }
    if (this.prev.length < count * 3) this.prev = new Float32Array(Math.max(count * 3, 4096))
    if (this.previousActivities.length < count) this.previousActivities = new Float32Array(Math.max(count, 1024))
    if (this.yaws.length < count) {
      const capacity = Math.max(count, 1024)
      for (const key of ['yaws', 'gaitPhases', 'gaitWeights'] as const) {
        const grown = new Float32Array(capacity)
        grown.set(this[key])
        this[key] = grown
      }
      const grownYawInit = new Uint8Array(capacity)
      grownYawInit.set(this.yawInit)
      this.yawInit = grownYawInit
    }
    this.ctx.stateIntervalMs = intervalMs > 0 ? intervalMs : this.ctx.stateIntervalMs
    // Match each incoming agent to its previous-frame position by id before
    // overwriting `cur`. Slot i is not stable: `pool.compact()` shifts the live
    // list whenever an agent dies, so pairing by slot would interpolate between
    // two different people and send them flying across the station.
    const prevId = this.prevId
    const nextId = this.nextId
    const oldYaws = this.yaws.slice()
    const oldYawInit = this.yawInit.slice()
    const oldPhases = this.gaitPhases.slice()
    const oldWeights = this.gaitWeights.slice()
    // Finish phases before remapping: writing new prev slots must not overwrite
    // another passenger's previous-frame distance during compaction/reordering.
    for (let old = 0; old < this.agentCount; old++) {
      const q = old * 6
      const p = old * 3
      if (this.cur[q + 3] !== AgentState.Riding) {
        const walked = passengerWalkDistance(this.cur[q + 3], this.cur[q] - this.prev[p], this.cur[q + 1] - this.prev[p + 1], this.cur[q + 2] - this.prev[p + 2])
        const strideScale = passengerAppearance(this.cur[q + 5], this.appearanceScratch)[2]
        const stride = PASSENGER_WALK_PROFILES[passengerWalkProfile(this.cur[q + 5])].stride
        oldPhases[old] = (oldPhases[old] + walked / (stride * strideScale)) % 1
      }
    }
    nextId.clear()
    for (let i = 0; i < count; i++) {
      const o = i * 6
      const p = i * 3
      const old = prevId.get(buffer[o + 5])
      if (old !== undefined) {
        this.yaws[i] = oldYaws[old]
        this.yawInit[i] = oldYawInit[old]
        const q = old * 6
        this.previousActivities[i] = this.cur[q + 4]
        this.gaitPhases[i] = oldPhases[old]
        this.gaitWeights[i] = oldWeights[old]
        this.prev[p] = this.cur[q]
        this.prev[p + 1] = this.cur[q + 1]
        this.prev[p + 2] = this.cur[q + 2]
        if(this.teleportBetweenStoreys) {
          const id=buffer[o+5],floor=presentationFloors?.get(id),previousFloor=this.presentationFloors.get(id)
          const crossedFloor=floor!==undefined&&previousFloor!==undefined ? floor!==previousFloor :
            floorBand(buffer[o + 2], this.ctx.floors, this.ctx.levelBase, this.ctx.storeyHeight) !==
            floorBand(this.cur[q + 2], this.ctx.floors, this.ctx.levelBase, this.ctx.storeyHeight)
          if (crossedFloor) {
            this.prev[p] = buffer[o]
            this.prev[p + 1] = buffer[o + 1]
            this.prev[p + 2] = buffer[o + 2]
            this.frozen.get(id)?.position.set(buffer[o],buffer[o+1],buffer[o+2])
          }
        }
      } else {
        // New spawn: start it at its own position, not somewhere it came from.
        this.prev[p] = buffer[o]
        this.prev[p + 1] = buffer[o + 1]
        this.prev[p + 2] = buffer[o + 2]
        this.yaws[i] = 0
        this.yawInit[i] = 0
        this.previousActivities[i] = buffer[o + 4]
        this.gaitPhases[i] = (buffer[o + 5] * 0.61803398875) % 1
        this.gaitWeights[i] = 0
      }
      nextId.set(buffer[o + 5], i)
      const spec = passengerSpec(buffer[o + 5], this.agentSpecs[i])
      this.agentSpecs[i] = spec
      this.appearances[i * 5 + 0] = spec.outfitIndex
      this.appearances[i * 5 + 1] = spec.heightScale
      this.appearances[i * 5 + 2] = spec.depthScale
      this.appearances[i * 5 + 3] = spec.widthScale
      this.appearances[i * 5 + 4] = spec.tone
    }
    this.cur.set(buffer.subarray(0, floats))
    this.presentationFloors.clear()
    if(presentationFloors)for(let i=0;i<count;i++){
      const id=buffer[i*6+5],floor=presentationFloors.get(id)
      if(floor!==undefined)this.presentationFloors.set(id,floor)
    }
    this.prevId = nextId
    this.nextId = prevId
    this.agentCount = count
    this.snapshotVersion++
    for (const id of this.frozen.keys()) if (!this.prevId.has(id)) this.frozen.delete(id)
    this.ctx.lastStateTime = performance.now()
    // One crossing count per worker snapshot, now that `prev`/`cur` are final.
    this.detectGateCrossings()
  }

  /** Sync the heat-map overlay with the active floor visibility settings. */
  applyDensityLevel(slice: SliceOptions, straight: boolean, dense: boolean, clip: THREE.Plane | null): void {
    this.densitySlice = { ghost: slice.ghost, autoCeiling: slice.autoCeiling, hideAbove: slice.hideAbove }
    this.densityStraight = straight
    this.densityDense = dense
    this.densitySliceSynced = true
    this.densityClip = clip
    if (this.overlay) {
      const mat = this.overlay.material as THREE.MeshBasicMaterial
      const planes = clip ? [clip] : null
      if (mat.clippingPlanes !== planes) {
        mat.clippingPlanes = planes
        mat.needsUpdate = true
      }
    }
    if (this.densityOn && this.densityNodes && this.densityValues) {
      this.rebuildDensityOverlay()
    }
  }

  setDensity(nodes: Float32Array, density: Float32Array, on: boolean): void {
    this.densityNodes = nodes
    this.densityValues = density
    this.densityOn = on
    this.rebuildDensityOverlay()
  }

  private rebuildDensityOverlay(): void {
    const nodes = this.densityNodes
    const density = this.densityValues
    if (!nodes || !density) return
    const total = Math.min(density.length, Math.floor(nodes.length / 3))
    if (!this.overlay || this.overlayCapacity < total) {
      this.dropOverlay(this.overlay)
      const cap = Math.max(1, total)
      const g = new THREE.PlaneGeometry(1, 1)
      const m = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide })
      if (this.densityClip) m.clippingPlanes = [this.densityClip]
      this.overlay = new THREE.InstancedMesh(g, m, cap)
      this.overlay.renderOrder = 1
      this.overlay.frustumCulled = false
      this.overlayCapacity = cap
      this.ctx.scene.add(this.overlay)
    }
    const slice = this.densitySliceSynced
      ? this.densitySlice
      : sliceOptions({
          ghost: this.ctx.ghost,
          autoCeiling: this.ctx.autoCeiling,
          hideUI: this.ctx.hideUI,
          cutaway: this.ctx.cutaway,
          activeZ: this.ctx.activeZ,
        })
    const straight = this.densitySliceSynced ? this.densityStraight : (this.ctx.hideUI || this.ctx.cutaway)
    const dense = this.densitySliceSynced ? this.densityDense : isDenseStation(this.ctx.stationData?.modules?.length ?? 0)
    const mat4 = new THREE.Matrix4()
    const col = new THREE.Color()
    let drawn = 0
    for (let i = 0; i < total; i++) {
      const z = nodes[i * 3 + 2]
      if (!densityLevelVisible(
        z,
        this.ctx.activeZ,
        slice,
        straight,
        dense,
        this.ctx.hideGround,
        this.ctx.levelBase,
        this.ctx.storeyHeight,
        this.ctx.floors,
      )) continue
      const pop = density[i]
      const x = nodes[i * 3]
      const y = nodes[i * 3 + 1]
      mat4.makeTranslation(x, y, z + 0.06)
      this.overlay.setMatrixAt(drawn, mat4)
      const los = pop <= 0 ? 8 : losIndex(1 / pop)
      col.setHex(losColor(los))
      this.overlay.setColorAt(drawn, col)
      drawn++
    }
    this.overlay.count = drawn
    if (drawn > 0) {
      this.overlay.instanceMatrix.needsUpdate = true
      if (this.overlay.instanceColor) this.overlay.instanceColor.needsUpdate = true
    }
    this.overlay.visible = this.densityOn && drawn > 0
  }

  setOverlayVisible(on: boolean): void {
    this.densityOn = on
    if (this.overlay) this.overlay.visible = on && this.overlay.count > 0
  }

  clearDensity(): void {
    this.densityNodes = null
    this.densityValues = null
    this.densityOn = false
    this.overlayCapacity = 0
    if (!this.overlay) return
    this.dropOverlay(this.overlay)
    this.overlay = null
  }

  /** 区域 map visibility, without rebuilding the map. */
  setZoneOverlayVisible(on: boolean): void {
    if (this.zoneOverlay) this.zoneOverlay.visible = on
    if (this.zonePlans) this.zonePlans.visible=on
    if (!on) this.zoneLabels.visible = false
    else if (this.zoneLabels.children.length > 0) this.zoneLabels.visible = true
  }

  /**
   * Drop one overlay for good. `InstancedMesh.dispose()` frees only the instance
   * buffers, so the quad's geometry and its material — both minted per overlay —
   * have to go with it or every resize leaves a pair on the GPU for the session.
   */
  private dropOverlay(overlay: THREE.InstancedMesh | null): void {
    if (!overlay) return
    this.ctx.scene.remove(overlay)
    overlay.geometry.dispose()
    ;(overlay.material as THREE.Material).dispose()
    overlay.dispose()
  }

  /**
   * Fare-zone map (§4.5): one tinted quad per walkable floor cell and a flat
   * text label naming the zone at the centre of each contiguous area. The quads
   * carry the zone colour, the labels the zone's name, so the toggle answers
   * both "which colour" and "which zone" at a glance.
   */
  setZoneOverlay(
    quads: Float32Array,
    zones: Uint8Array,
    labels: Array<{ x: number; y: number; z: number; zone: number; label?: string }>,
    on: boolean,
    resolvedPolys?: readonly ResolvedZonePoly[] | null,
  ): void {
    this.dropZonePlans()
    if (resolvedPolys) {
      if (this.zoneOverlay) {
        this.zoneOverlay.count = 0
        this.zoneOverlay.visible = false
      }
      const vertices: number[] = []
      const colours: number[] = []
      const col = new THREE.Color()
      for (let i = 0; i < resolvedPolys.length; i++) {
        const { poly, z, display } = resolvedPolys[i]!
        if (poly.length < 3) continue
        col.setHex(ZONE_PAINT_LIST[display]?.colour ?? 0x888888)
        const p0 = poly[0]!
        for (let j = 1; j < poly.length - 1; j++) {
          const p1 = poly[j]!, p2 = poly[j + 1]!
          vertices.push(p0[0], p0[1], z, p1[0], p1[1], z, p2[0], p2[1], z)
          colours.push(col.r, col.g, col.b, col.r, col.g, col.b, col.r, col.g, col.b)
        }
      }
      if (vertices.length) {
        const geo = new THREE.BufferGeometry()
        geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
        geo.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
        this.zonePlans = new THREE.Mesh(
          geo,
          new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.3, depthWrite: false, vertexColors: true, side: THREE.DoubleSide }),
        )
        this.zonePlans.visible = on
        this.zonePlans.renderOrder = 1
        this.ctx.scene.add(this.zonePlans)
      }
      this.buildZoneLabels(labels, on)
      return
    }
    const n = zones.length
    const plans=plannedCells(this.ctx.stationData?.cells)
    const vertices:number[]=[], colours:number[]=[]
    if (!this.zoneOverlay || this.zoneOverlay.count !== n) {
      this.dropOverlay(this.zoneOverlay)
      const g = new THREE.PlaneGeometry(1, 1)
      const m = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide })
      this.zoneOverlay = new THREE.InstancedMesh(g, m, Math.max(1, n))
      this.zoneOverlay.renderOrder = 1
      this.zoneOverlay.frustumCulled = false
      this.ctx.scene.add(this.zoneOverlay)
    }
    const mat4 = new THREE.Matrix4()
    const col = new THREE.Color()
    for (let i = 0; i < n; i++) {
      const x=quads[i*3], y=quads[i*3+1], z=quads[i*3+2]
      const tile=plans?.get(packKey(Math.floor(x),Math.floor(y),Math.floor(z)-1))
      col.setHex(ZONE_PAINT_LIST[zones[i]]?.colour ?? 0x888888)
      if (tile) {
        planFaces(tile,(_,a,b,c)=>{
          for(const p of [a,b,c]) {
            vertices.push(p[0],p[1],z)
            colours.push(col.r,col.g,col.b)
          }
        },'top')
        mat4.makeScale(0,0,0)
      } else mat4.makeTranslation(x,y,z)
      this.zoneOverlay.setMatrixAt(i, mat4)
      this.zoneOverlay.setColorAt(i, col)
    }
    if (vertices.length) {
      const geo=new THREE.BufferGeometry()
      geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3))
      geo.setAttribute('color',new THREE.Float32BufferAttribute(colours,3))
      this.zonePlans=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({transparent:true,opacity:.3,depthWrite:false,vertexColors:true,side:THREE.DoubleSide}))
      this.zonePlans.visible=on
      this.zonePlans.renderOrder=1
      this.ctx.scene.add(this.zonePlans)
    }
    this.zoneOverlay.count = n
    this.zoneOverlay.instanceMatrix.needsUpdate = true
    if (this.zoneOverlay.instanceColor) this.zoneOverlay.instanceColor.needsUpdate = true
    this.zoneOverlay.visible = on
    this.buildZoneLabels(labels, on)
  }

  /** Rebuild the flat zone-name labels (one per contiguous zone area). */
  private buildZoneLabels(labels: Array<{ x: number; y: number; z: number; zone: number; label?: string }>, on: boolean): void {
    this.clearZoneLabels()
    if (!this.zoneLabelGeo) this.zoneLabelGeo = new THREE.PlaneGeometry(3.2, 1.2)
    for (const l of labels) {
      const mesh = new THREE.Mesh(this.zoneLabelGeo, this.zoneLabelMaterial(l.zone, l.label))
      mesh.position.set(l.x, l.y, l.z)
      mesh.renderOrder = 3
      mesh.frustumCulled = false
      this.zoneLabels.add(mesh)
    }
    this.zoneLabels.visible = on && labels.length > 0
  }

  private clearZoneLabels(): void {
    for (const child of [...this.zoneLabels.children]) this.zoneLabels.remove(child)
  }

  /** One cached text material per zone, drawn as a dark pill in the zone colour. */
  private zoneLabelMaterial(index: number, label?: string): THREE.MeshBasicMaterial {
    const key = `${index}:${label ?? ''}`
    let m = this.zoneLabelMats.get(key)
    if (m) return m
    const def = ZONE_PAINT_LIST[index]
    const c = document.createElement('canvas')
    c.width = 256
    c.height = 96
    const g = c.getContext('2d') as CanvasRenderingContext2D
    const hex = `#${(def?.colour ?? 0x888888).toString(16).padStart(6, '0')}`
    g.beginPath()
    g.roundRect(8, 8, c.width - 16, c.height - 16, 20)
    g.fillStyle = 'rgba(9,13,19,0.78)'
    g.fill()
    g.lineWidth = 5
    g.strokeStyle = hex
    g.stroke()
    g.fillStyle = '#ffffff'
    g.font = 'bold 42px "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(label ?? def?.label ?? '', c.width / 2, c.height / 2 + 2)
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    m = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, side: THREE.DoubleSide })
    this.zoneLabelMats.set(key, m)
    return m
  }

  renderAgents(now: number, camera?: THREE.Camera, force = false, auxCapture = false): void {
    if (!force && !this.agentsShown && this.followAgentId === null) {
      this.lastRenderTime = now
      this.renderedKey = ''
      return
    }
    const key = `${this.snapshotVersion}|${this.playing}|${this.ctx.activeZ}|${this.ctx.ghost}|${this.ctx.hideUI}|${this.ctx.cutaway}|${this.ctx.levelBase}|${this.ctx.storeyHeight}|${floorsKey(this.ctx.floors)}|${this.agentsShown}|${this.followAgentId}|${this.loadedDetail}|${camera?.matrixWorld.elements.join(',') ?? ''}|${camera?.projectionMatrix.elements.join(',') ?? ''}`
    if (!force && !this.playing && key === this.renderedKey) return
    this.renderedKey = auxCapture ? '' : key
    if (camera) this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    const alpha = Math.max(0, Math.min(1, (now - this.ctx.lastStateTime) / this.ctx.stateIntervalMs))
    const group = this.draw
    group.count = 0; group.bagCount = 0; group.appearance = false; group.bagAppearance = false
    const farGroup = this.farDraw
    if (farGroup) { farGroup.count = 0; farGroup.appearance = false }
    const lodCam = readHumanLodCamera(camera)
    const dt = this.playing && this.lastRenderTime > 0 ? Math.max(0, Math.min(0.05, (now - this.lastRenderTime) / 1000)) : 0
    this.lastRenderTime = now
    const pos = this.tmpP
    const n = this.agentCount
    const nearMatArr = group.mesh.instanceMatrix.array as Float32Array
    const nearHairMatArr = group.hairMesh.instanceMatrix.array as Float32Array
    const bagMatArr = group.bagMesh.instanceMatrix.array as Float32Array
    const farMatArr = farGroup ? (farGroup.mesh.instanceMatrix.array as Float32Array) : null
    const farHairMatArr = farGroup ? (farGroup.hairMesh.instanceMatrix.array as Float32Array) : null
    const blobMatArr = this.blobs.instanceMatrix.array as Float32Array
    let followed = false
    let blobCount = 0
    /** True once the previewed passenger was drawn: the route goes with them. */
    let agentOn = false
    for (let i = 0; i < n; i++) {
      const o = i * 6
      const p = i * 3
      const id = this.cur[o + 5]
      const appearance = this.appearanceScratch
      for (let a = 0; a < 5; a++) appearance[a] = this.appearances[i * 5 + a]
      const px = this.prev[p]
      const py = this.prev[p + 1]
      const pz = this.prev[p + 2]
      const cx = this.cur[o]
      const cy = this.cur[o + 1]
      const cz = this.cur[o + 2]
      pos.set(px + (cx - px) * alpha, py + (cy - py) * alpha, pz + (cz - pz) * alpha)
      const dx = cx - px
      const dy = cy - py
      const curState = this.cur[o + 3]
      const activity = unpackActivity(this.cur[o + 4], this.activityScratch)
      const priorActivity = unpackActivity(this.previousActivities[i], this.previousActivityScratch)
      let yawStepAbs = 0
      if (dx * dx + dy * dy > 1e-6) {
        const moveYaw = Math.atan2(dy, dx)
        const rampSnap = !activity[0] && priorActivity[0] === 12
          && (curState === AgentRenderState.StairWalking || curState === AgentState.Riding)
          && Math.abs(cz - pz) < 1e-3
        const targetYaw = rampSnap && Math.cos(moveYaw - priorActivity[2]) < 0.5 ? priorActivity[2] : moveYaw
        if (!this.yawInit[i] || dt <= 0 || priorActivity[0] === 12 || rampSnap) {
          this.yaws[i] = targetYaw
          this.yawInit[i] = 1
        } else {
          let delta = targetYaw - this.yaws[i]
          while (delta > Math.PI) delta -= Math.PI * 2
          while (delta < -Math.PI) delta += Math.PI * 2
          const step = delta * (1 - Math.exp(-dt * 11))
          this.yaws[i] += step
          yawStepAbs = Math.abs(step)
        }
      }
      let activityKind = activity[0], activityTime = activity[1]
      if (activityKind && priorActivity[0] === activityKind) {
        // Idle loops wrap; service timelines keep their authored transitions.
        const before = priorActivity[1]
        const wraps = (activityKind === 12 || activityKind === 13 || activityKind === 3 || activityKind === 4) && activityTime < before
        activityTime = before + (activityTime - before + (wraps ? ACTIVITY_DURATION[activityKind] : 0)) * alpha
        if (wraps) activityTime %= ACTIVITY_DURATION[activityKind]
      } else if (!activityKind && priorActivity[0] && alpha < 1 - 1e-6 && priorActivity[0] !== 12 && priorActivity[0] !== 13) {
        activityKind = priorActivity[0]
        activityTime = priorActivity[1] + (activityEndTime(activityKind,priorActivity[1]) - priorActivity[1]) * alpha
        activity[2] = priorActivity[2]
      }
      const spec = this.agentSpecs[i] ?? passengerSpec(id, this.specScratch)
      const rawActivityKind = activityKind
      const retiringMove = !activity[0] && Boolean(rawActivityKind) && (dx * dx + dy * dy > 1e-4)
      activityKind = passengerDisplayedActivity(activityKind, id, activityTime)
      if (rawActivityKind && !retiringMove && rawActivityKind !== 5 && rawActivityKind !== 6 && rawActivityKind !== 11) {
        this.yaws[i] = activity[2]
        this.yawInit[i] = 1
      }
      const travelled = passengerWalkDistance(curState, dx, dy, cz - pz)
      const inWalkState = curState === AgentState.Walking || curState === AgentRenderState.StairWalking
      const turningOnFoot = inWalkState && !rawActivityKind && yawStepAbs > 1e-3
      const moving = travelled > 1e-5 || turningOnFoot ? 1 : 0
      this.gaitWeights[i] += (moving - this.gaitWeights[i]) * Math.min(1, dt * 12)
      // Fore/aft mesh scaling changes the physical step length, including for
      // children. Phase uses the same distance as the displayed translation,
      // plus pivot-step arc when turning sharply in place.
      const walkProfile = passengerWalkProfile(id)
      if (turningOnFoot && travelled <= 1e-5) {
        const turnStride = (PASSENGER_WALK_PROFILES[walkProfile]?.stride ?? 1.008) * appearance[2]
        if (turnStride > 1e-4) this.gaitPhases[i] = (this.gaitPhases[i] + (yawStepAbs * 0.22) / turnStride) % 1
      }
      const frames = passengerFrames(travelled * alpha / appearance[2], this.gaitPhases[i], this.gaitWeights[i], this.poseScratch, walkProfile, spec.bodyIndex)
      const frozen = this.frozen.get(id)
      if (frozen) {
        pos.copy(frozen.position)
        this.yaws[i] = frozen.yaw
      }
      const shown = frozen?.pose ?? frames
      this.renderedPoses.set(shown, i * 4)
      const walkFirst = passengerWalkFirstFrame(walkProfile, spec.bodyIndex)
      const activityPhase = ((frames[0] - walkFirst) + frames[2]) / PASSENGER_WALK_FRAMES
      const drawnActivity = frozen?.activity
      const at = i * 4
      const shownKind = drawnActivity?.[0] ?? activityKind
      const shownTime = drawnActivity?.[1] ?? activityTime
      const gate = shownKind === 5 || shownKind === 6 ? this.paymentGate(pos) : undefined
      const modern = !!gate?.root.userData.modernReader
      const tap = gate && gateContact(pos, gate, gate.rotation ?? gate.root.rotation.z, frozen?.yaw ?? activity[2], modern, shownKind === 5)
      if (tap) {
        pos.x = tap.x
        pos.y = tap.y
        this.yaws[i] = tap.yaw
      }
      const preferred = shownKind === 3 || shownKind === 8 ? 2 : shownKind === 4 ? 1 : 0
      const shownChannel = tap ? walkProfile + PASSENGER_WALK_PROFILES.length * tap.hand
        : drawnActivity?.[3] ?? passengerActionChannel(activityKind, appearance[0], id, walkProfile, preferred)
      const handMode = Math.floor(shownChannel / PASSENGER_WALK_PROFILES.length)
      const panel = preferred && this.ctx.stationData
        ? this.panels.align(this.ctx.stationData.modules, pos, shownKind, shownTime, handMode, spec.bodyIndex >= 2)
        : undefined
      if (panel) this.yaws[i] = panel.yaw
      this.renderedActivities[at] = shownKind
      this.renderedActivities[at + 1] = shownTime
      this.renderedActivities[at + 2] = drawnActivity?.[2] ?? activityPhase
      this.renderedActivities[at + 3] = shownChannel
      // Only the crowd on the storeys that are actually drawn: an agent on a
      // hidden floor above (or a ghosted one below) would otherwise float over
      // the visible floor, reading as "seen through" it.
      this.bodySphere.center.set(pos.x, pos.y, pos.z + spec.baseHeight * appearance[1] * 0.5)
      this.bodySphere.radius = Math.max(spec.baseHeight * appearance[1], appearance[2], appearance[3]) * PASSENGER_CULL_RADIUS_SCALE
      const drawn = this.agentsShown && this.agentLevelVisible(pos.z) && id !== this.followAgentId
        && (!camera || this.followAgentId !== null || this.frustum.intersectsSphere(this.bodySphere))
      if (drawn) {
        // The storey this instance stands on decides its topology, and the same
        // value is recorded per instance so the split is inspectable.
        const onStreet = this.ctx.floors !== undefined && this.ctx.floors.length > 0 &&
          !hasGroundFloor(this.ctx.floors, this.ctx.levelBase, this.ctx.storeyHeight) &&
          Math.floor(pos.z - 1 + 1e-3) === 0
        const level = onStreet
          ? groundDisplayBand(this.ctx.floors, this.ctx.levelBase, this.ctx.storeyHeight)
          : floorBand(pos.z, this.ctx.floors, this.ctx.levelBase, this.ctx.storeyHeight)
        const otherLevel = !(this.ctx.hideUI || this.ctx.cutaway) && level !== this.ctx.activeZ
        const isFar = farGroup !== null && (auxCapture || useFarHumanLod(
          this.loadedDetail, lodCam, pos.x, pos.y, pos.z, otherLevel, this.farIds.has(id),
        ))
        if (!auxCapture && lodCam.active) {
          if (isFar) this.farIds.add(id)
          else this.farIds.delete(id)
        }
        const target = isFar ? farGroup! : group
        const matArr = isFar ? farMatArr! : nearMatArr
        const hairMatArr = isFar ? farHairMatArr! : nearHairMatArr
        const slot = target.count++
        const isHandheldBag = spec.bagType === 'handbag' || spec.bagType === 'purse'
        const grip = shownKind !== 10 && isHandheldBag ? (spec.bagSide === 'left' ? 1 : -1) : 0
        if (target.ids[slot] !== id) {
          target.ids[slot] = id
          target.appearance = true
          target.outfit.setX(slot, spec.outfitIndex)
          const lib = PASSENGER_LIBRARY[spec.outfitIndex]
          target.animePart.setXYZW(slot, spec.outfitIndex, spec.bodyIndex, spec.hairColorIndex, spec.tone)
          target.animeTile.setXYZW(slot, lib.tileX, lib.tileY, lib.sheet, grip)
          target.hairPart.setXYZW(slot, spec.hairIndex, spec.bodyIndex, spec.hairColorIndex, spec.tone)
          const hMeta = ANIME_META.hairs[spec.hairIndex]
          target.hairTile.setXYZW(slot, hMeta?.tileX ?? 0, hMeta?.tileY ?? 0, hMeta?.sheet ?? -1, 0)
          this.passengerColor.setRGB(appearance[4], appearance[4], appearance[4])
          target.mesh.setColorAt(slot, this.passengerColor)
        } else if (target.animeTile.getW(slot) !== grip) {
          target.animeTile.setW(slot, grip)
          target.appearance = true
        }
        const paying = shownKind === 5 || shownKind === 6
        const actClip = passengerActivityClip(spec.bodyIndex, paying && !tap ? 0 : shownKind,
          tap?.time ?? shownTime, handMode, this.actClipScratch, modern, panel?.screen)
        const rise = frozen?.stair ?? (curState === AgentRenderState.StairWalking ? cz - pz : 0)
        if (!shownKind && Math.abs(rise) > 1e-5) {
          stairFrames(spec.bodyIndex, pos.z, rise < 0, actClip)
        }
        target.level.setX(slot, level)
        target.pose.setXYZW(slot, shown[0], shown[1], shown[2], shown[3])
        // Keep the upper-body overlay. Select one wrist prop (QR R/L 4/5, card R/L 6/7),
        // or encode escalator handrail flags (32 + left/down/wide + smooth grip amount) so
        // the vertex shader compensates each passenger's individual height/width/depth scale.
        let overlay = actClip[3]
        if (tap) {
          overlay = (shownKind === 5 ? 4 : 6) + Number(handMode === 2)
            + .45 * tap.lock
        } else if (panel) {
          overlay = 40 + Number(handMode === 2) + .45 * panel.weight
        } else if (shownKind === 7 || shownKind === 14) {
          const sample = (shownTime / 10) * 23
          const band = Math.min(3, Math.max(0, Math.floor((sample + 0.01) / 6)))
          const localFrame = sample - band * 6
          const ease = (a: number, b: number, x: number): number => {
            const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
            return t * t * (3 - 2 * t)
          }
          const amount = ease(0, 2, localFrame) * (1 - ease(3, 5, localFrame))
          const left = handMode === 2 || (shownKind === 14 && handMode !== 1)
          const wide = (band & 1) === 1
          const down = band >= 2
          overlay = 32 + (left ? 1 : 0) + (down ? 2 : 0) + (wide ? 4 : 0) + Math.min(0.99, Math.max(0, amount * 0.99))
        }
        target.activity.setXYZW(slot, actClip[0], actClip[1], actClip[2], overlay)
        target.hairPose.setXYZW(slot, shown[0], shown[1], shown[2], shown[3])
        target.hairActivity.setXYZW(slot, actClip[0], actClip[1], actClip[2], actClip[3])
        const yaw = this.yaws[i]
        const cos = Math.cos(yaw), sin = Math.sin(yaw)
        const sx = appearance[2], sy = appearance[3], sz = appearance[1]
        const off = slot * 16
        matArr[off] = cos * sx;      matArr[off + 1] = sin * sx;  matArr[off + 2] = 0;   matArr[off + 3] = 0
        matArr[off + 4] = -sin * sy; matArr[off + 5] = cos * sy;  matArr[off + 6] = 0;   matArr[off + 7] = 0
        matArr[off + 8] = 0;         matArr[off + 9] = 0;         matArr[off + 10] = sz; matArr[off + 11] = 0
        matArr[off + 12] = pos.x;    matArr[off + 13] = pos.y;    matArr[off + 14] = pos.z; matArr[off + 15] = 1
        for (let k = 0; k < 16; k++) hairMatArr[off + k] = matArr[off + k]

        if (!isFar && spec.bagIndex >= 0) {
          const bSlot = group.bagCount++
          if (group.bagIds[bSlot] !== id) {
            group.bagIds[bSlot] = id
            group.bagAppearance = true
            group.bagPart.setXYZW(bSlot, spec.bagIndex, spec.bodyIndex, 0, spec.tone)
            const hex = parseInt(spec.bagColorHex.slice(1), 16)
            this.bagColor.setRGB(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255)
            group.bagMesh.setColorAt(bSlot, this.bagColor)
          }
          const bOff = bSlot * 16
          for (let k = 0; k < 16; k++) bagMatArr[bOff + k] = matArr[off + k]
          if (shownKind === 10 && isHandheldBag) {
            // Transport the handheld handbag/purse upright onto the flat marble vanity wing beside the sink.
            group.bagPose.setXYZW(bSlot, 0, 0, 0, 0)
            group.bagActivity.setXYZW(bSlot, 0, 0, 0, 0)
            const row = IDLE_CARRY_BY_BODY[spec.bodyIndex] ?? IDLE_CARRY_BY_BODY[0]
            const isLeft = spec.bagSide === 'left'
            const side = isLeft ? 1 : -1
            const idleX = isLeft ? row[0] : row[3]
            const idleY = isLeft ? row[1] : row[4]
            const idleZ = isLeft ? row[2] : row[5]
            const drop = spec.bagType === 'purse' ? row[7] : row[6]
            const dfwd = 0.43 - sx * idleZ
            const dleft = side * 0.385 - sy * idleX
            const dup = 0.821 - sz * (idleY - drop)
            bagMatArr[bOff + 12] = pos.x + cos * dfwd - sin * dleft
            bagMatArr[bOff + 13] = pos.y + sin * dfwd + cos * dleft
            bagMatArr[bOff + 14] = pos.z + dup
          } else {
            group.bagPose.setXYZW(bSlot, shown[0], shown[1], shown[2], shown[3])
            group.bagActivity.setXYZW(bSlot, actClip[0], actClip[1], actClip[2], actClip[3])
          }
        }
        if (contactShadowVisible(pos.z, this.ctx.activeZ, this.ctx.hideUI || this.ctx.cutaway,
          this.ctx.levelBase, this.ctx.storeyHeight, this.ctx.floors)) {
          // Pack only active-storey shadows, avoiding ghost-floor overdraw and uploads.
          const boff = blobCount++ * 16
          blobMatArr[boff] = cos * sx;      blobMatArr[boff + 1] = sin * sx;  blobMatArr[boff + 2] = 0;  blobMatArr[boff + 3] = 0
          blobMatArr[boff + 4] = -sin * sy; blobMatArr[boff + 5] = cos * sy;  blobMatArr[boff + 6] = 0;  blobMatArr[boff + 7] = 0
          blobMatArr[boff + 8] = 0;         blobMatArr[boff + 9] = 0;         blobMatArr[boff + 10] = 1; blobMatArr[boff + 11] = 0
          blobMatArr[boff + 12] = pos.x;    blobMatArr[boff + 13] = pos.y;    blobMatArr[boff + 14] = pos.z + 0.03; blobMatArr[boff + 15] = 1
        }
      }
      // The 选择 tool's ring sits on the body it belongs to, moved with it through
      // the same interpolation, so what is highlighted is the person on screen.
      if (id === this.routeAgentId) {
        this.agentRing.position.set(pos.x, pos.y, pos.z + 0.02)
        agentOn = drawn
      }
      if (id === this.followAgentId) {
        followed = true
        const offset = passengerActivityOffset(this.renderedActivities[i * 4], this.renderedActivities[i * 4 + 1], appearance[1], this.activityOffsetScratch, spec.bodyIndex)
        const yaw = this.yaws[i], ox = offset[2] * appearance[2] * Math.cos(yaw) - offset[0] * appearance[3] * Math.sin(yaw), oy = offset[2] * appearance[2] * Math.sin(yaw) + offset[0] * appearance[3] * Math.cos(yaw)
        this.onEyePose?.(pos.x + ox, pos.y + oy, pos.z + (spec.eyeHeight + offset[1]) * appearance[1], yaw)
      }

    }
    group.bagMesh.count = group.bagCount
    updatePassengerDraws(group.bagMesh)
    for (const target of farGroup ? [group, farGroup] : [group]) {
      target.mesh.count = target.count
      target.hairMesh.count = target.count
      updatePassengerDraws(target.mesh)
      updatePassengerDraws(target.hairMesh)
      if (!target.count) continue
      const attributes = [
        target.pose, target.activity, target.mesh.instanceMatrix, target.level,
        target.hairPose, target.hairActivity, target.hairMesh.instanceMatrix,
      ]
      if (target.appearance) {
        attributes.push(target.outfit, target.animePart, target.animeTile, target.hairPart, target.hairTile)
        if (target.mesh.instanceColor) attributes.push(target.mesh.instanceColor)
      }
      for (const attr of attributes) {
        attr.clearUpdateRanges()
        attr.addUpdateRange(0, target.count * attr.itemSize)
        attr.needsUpdate = true
      }
    }
    if (group.bagCount) {
      const bagAttrs = [group.bagPose, group.bagActivity, group.bagMesh.instanceMatrix]
      if (group.bagAppearance) {
        bagAttrs.push(group.bagPart)
        if (group.bagMesh.instanceColor) bagAttrs.push(group.bagMesh.instanceColor)
      }
      for (const attr of bagAttrs) {
        attr.clearUpdateRanges()
        attr.addUpdateRange(0, group.bagCount * attr.itemSize)
        attr.needsUpdate = true
      }
    }
    this.blobs.count = blobCount
    if (blobCount) {
      const matrix = this.blobs.instanceMatrix
      matrix.clearUpdateRanges()
      matrix.addUpdateRange(0, blobCount * matrix.itemSize)
      matrix.needsUpdate = true
    }
    // The route follows the passenger it belongs to: a storey that does not draw
    // the person does not draw the line they are walking either.
    this.agentRing.visible = agentOn && this.agentsShown && this.followAgentId === null
    this.route.visible = this.routeDrawn && agentOn && this.agentsShown && this.followAgentId === null
    this.destRing.visible = this.destDrawn && agentOn && this.agentsShown && this.followAgentId === null
    if (this.followAgentId !== null && !followed) this.onFollowLost?.()

  }

  setAgentsVisible(on: boolean): void {
    // Held rather than only applied: `renderAgents` restates the route preview's
    // visibility every frame, so the crowd's own switch has to be remembered for
    // it — otherwise hiding the crowd would leave one passenger's route drawn.
    this.agentsShown = on
    this.staff.setVisible(on)
    this.agents.visible = on
    this.agentHairs.visible = on
    this.agentBags.visible = on
    if (this.farAgents) this.farAgents.visible = on
    if (this.farAgentHairs) this.farAgentHairs.visible = on
    this.blobs.visible = on
    if (!on) {
      this.agentRing.visible = false
      this.route.visible = false
      this.destRing.visible = false
    }
  }

  /**
   * True when an agent standing at walk-surface `z` belongs to a storey that is
   * on screen — the same rule the geometry follows (`render/levelSlicing.ts`).
   * A storey above the active one never shows its crowd: its floor is not drawn
   * there, so the people would stand on nothing.
   */
  private agentLevelVisible(z: number): boolean {
    return crowdVisible(z, this.ctx.activeZ, this.ctx.ghost, this.ctx.hideUI, this.ctx.levelBase, this.ctx.storeyHeight, this.ctx.floors)
  }

  private static deviceCellKey(cx: number, cy: number): number {
    return (cx + 32768) * 65536 + (cy + 32768)
  }

  private paymentGate(pos: THREE.Vector3): GateWing | undefined {
    this.ensureDeviceGrids()
    let best: GateWing | undefined
    let nearest = Infinity
    const x = Math.floor(pos.x * .5), y = Math.floor(pos.y * .5)
    for (let gx = x - 1; gx <= x + 1; gx++) for (let gy = y - 1; gy <= y + 1; gy++) {
      const gates = this.gateGrid.get(CrowdSystem.deviceCellKey(gx, gy))
      if (!gates) continue
      for (const gate of gates) {
        if (Math.abs(pos.z - gate.z) > .75) continue
        const dx = Math.abs(pos.x - gate.x), dy = Math.abs(pos.y - gate.y)
        const lateral = gate.axisY ? dx : dy
        const along = gate.axisY ? dy : dx
        if (lateral > .55 || along > 1.6) continue
        const score = lateral + .25 * Math.abs(along - .65)
        if (score < nearest) { nearest = score; best = gate }
      }
    }
    return best
  }

  private ensureDeviceGrids(): void {
    const gLen = this.gateWings.length
    if (gLen !== this.gateGridSig[0] || this.gateWings[0] !== this.gateGridSig[1] || this.gateWings[gLen - 1] !== this.gateGridSig[2]) {
      this.gateGrid.clear()
      for (let i = 0; i < gLen; i++) {
        const g = this.gateWings[i]
        const key = CrowdSystem.deviceCellKey(Math.floor(g.x * 0.5), Math.floor(g.y * 0.5))
        let bucket = this.gateGrid.get(key)
        if (!bucket) { bucket = []; this.gateGrid.set(key, bucket) }
        bucket.push(g)
      }
      this.gateGridSig = [gLen, this.gateWings[0], this.gateWings[gLen - 1]]
    }
    const dLen = this.swingDoors.length
    if (dLen !== this.doorGridSig[0] || this.swingDoors[0] !== this.doorGridSig[1] || this.swingDoors[dLen - 1] !== this.doorGridSig[2]) {
      this.doorGrid.clear()
      for (let i = 0; i < dLen; i++) {
        const d = this.swingDoors[i]
        if (d.staffKey !== undefined || d.width === 0) continue
        const dx = Math.abs(d.ny) * d.width / 2, dy = Math.abs(d.nx) * d.width / 2
        for (let x = Math.floor((d.x - dx) * .5); x <= Math.floor((d.x + dx) * .5); x++) {
          for (let y = Math.floor((d.y - dy) * .5); y <= Math.floor((d.y + dy) * .5); y++) {
            const key = CrowdSystem.deviceCellKey(x, y)
            let bucket = this.doorGrid.get(key)
            if (!bucket) { bucket = []; this.doorGrid.set(key, bucket) }
            bucket.push(d)
          }
        }
      }
      this.doorGridSig = [dLen, this.swingDoors[0], this.swingDoors[dLen - 1]]
    }
    const sLen = this.activitySinks.length
    if (sLen !== this.sinkGridSig[0] || this.activitySinks[0] !== this.sinkGridSig[1] || this.activitySinks[sLen - 1] !== this.sinkGridSig[2]) {
      this.sinkGrid.clear()
      for (let i = 0; i < sLen; i++) {
        const s = this.activitySinks[i]
        const key = CrowdSystem.deviceCellKey(Math.floor(s.x * 0.5), Math.floor(s.y * 0.5))
        let bucket = this.sinkGrid.get(key)
        if (!bucket) { bucket = []; this.sinkGrid.set(key, bucket) }
        bucket.push(s)
      }
      this.sinkGridSig = [sLen, this.activitySinks[0], this.activitySinks[sLen - 1]]
    }
  }

  /**
   * Count the passengers crossing each gate's lane. Called once per worker
   * snapshot, because `prev`/`cur` only change then — the per-frame loop in
   * `animate` would otherwise re-count the same step dozens of times. A
   * passenger is counted when its step crosses the lane plane (previous →
   * current): a real pass, not merely queueing nearby.
   */
  private detectGateCrossings(): void {
    const n = this.agentCount
    const hasSinks = this.activitySinks.length > 0
    const hasGates = this.gateWings.length > 0
    for (let i = 0; i < this.activitySinks.length; i++) this.activitySinks[i].stream.visible = false
    for (let i = 0; i < this.swingDoors.length; i++) {
      const door = this.swingDoors[i]
      if (door.staffKey === undefined) {
        door.target = 0
        door.occupied = false
      }
    }
    if (n === 0 || (!hasSinks && !this.swingDoors.length && !hasGates)) return
    this.ensureDeviceGrids()
    const hasDoors = this.doorGrid.size > 0
    if (!hasDoors && !hasSinks && !hasGates) return
    const cur = this.cur
    const prev = this.prev
    for (let i = 0; i < n; i++) {
      const o = i * 6
      const ax = cur[o]
      const ay = cur[o + 1]
      const az = cur[o + 2]
      const cx = Math.floor(ax * 0.5)
      const cy = Math.floor(ay * 0.5)
      if (hasSinks) {
        const value = cur[o + 4]
        if (Math.floor(value / 1048576) === 10) {
          const time = unpackActivity(value, this.activityScratch)[1]
          if (time > 2 && time < 8) {
            for (let gx = cx - 1; gx <= cx + 1; gx++) {
              for (let gy = cy - 1; gy <= cy + 1; gy++) {
                const bucket = this.sinkGrid.get(CrowdSystem.deviceCellKey(gx, gy))
                if (!bucket) continue
                for (let k = 0; k < bucket.length; k++) {
                  const sink = bucket[k]
                  if (sink.stream.visible) continue
                  if (Math.abs(az - sink.z) <= 0.5 && Math.hypot(ax - sink.x, ay - sink.y) <= 0.8) {
                    sink.stream.visible = true
                  }
                }
              }
            }
          }
        }
      }
      if (hasDoors) {
        const state = cur[o + 3]
        const kind = Math.floor(cur[o + 4] / 1048576)
        const walkingOrArriving = state === AgentState.Walking || state === AgentState.Arriving
        if (kind === 9 || walkingOrArriving) {
          for (let gx = cx - 1; gx <= cx + 1; gx++) {
            for (let gy = cy - 1; gy <= cy + 1; gy++) {
              const bucket = this.doorGrid.get(CrowdSystem.deviceCellKey(gx, gy))
              if (!bucket) continue
              for (let k = 0; k < bucket.length; k++) {
                const door = bucket[k]
                if (Math.abs(az - door.z) > 0.5) continue
                if (kind === 9 && door.cubicleX !== undefined && Math.hypot(ax - door.cubicleX, ay - door.cubicleY!) < 0.35) {
                  door.occupied = true
                } else if (walkingOrArriving && Math.abs(prev[i * 3 + 2] - door.z) <= .5 &&
                    approachesPublicDoor(door, prev[i * 3], prev[i * 3 + 1], ax, ay)) {
                  door.target = 1
                }
              }
            }
          }
        }
      }
      if (hasGates) {
        const p = i * 3
        const bx = prev[p]
        const by = prev[p + 1]
        const bz = prev[p + 2]
        const dx = ax - bx
        const dy = ay - by
        if (dx * dx + dy * dy < 0.0144) continue // |sCur - sPrev| < 0.12 impossible
        const minX = Math.floor((Math.min(ax, bx) - 1) * 0.5)
        const maxX = Math.floor((Math.max(ax, bx) + 1) * 0.5)
        const minY = Math.floor((Math.min(ay, by) - 1) * 0.5)
        const maxY = Math.floor((Math.max(ay, by) + 1) * 0.5)
        for (let gx = minX; gx <= maxX; gx++) {
          for (let gy = minY; gy <= maxY; gy++) {
            const bucket = this.gateGrid.get(CrowdSystem.deviceCellKey(gx, gy))
            if (!bucket) continue
            for (let k = 0; k < bucket.length; k++) {
              const g = bucket[k]
              // Gate lanes live on one storey; skip agents on another.
              if (Math.abs(az - g.z) > 0.75 && Math.abs(bz - g.z) > 0.75) continue
              const rot = g.rotation ?? (g.axisY ? 0 : Math.PI / 2)
              const fx = -Math.sin(rot), fy = Math.cos(rot)
              const lx = Math.cos(rot), ly = Math.sin(rot)
              const sPrev = (bx - g.x) * fx + (by - g.y) * fy
              const sCur = (ax - g.x) * fx + (ay - g.y) * fy
              if (Math.abs(sPrev) < GATE_EDGE) continue
              const inside = Math.abs(sCur) < GATE_EDGE
              const crossed = (sPrev < 0) !== (sCur < 0)
              if (!inside && !crossed) continue
              if (Math.abs(sCur - sPrev) < 0.12) continue
              const mx = (bx + ax) * 0.5 - g.x
              const my = (by + ay) * 0.5 - g.y
              const lat = mx * lx + my * ly
              if (Math.abs(lat) > 0.45) continue
              if (g.pending < 4) g.pending++
            }
          }
        }
      }
    }
    if (hasDoors) {
      for (let i = 0; i < this.swingDoors.length; i++) {
        if (this.swingDoors[i].occupied) this.swingDoors[i].target = 0
      }
    }
  }

  /**
   * Advance every turnstile's cycle. Each counted crossing queues one
   * open/hold/close cycle, and the next can start only once the leaf is fully
   * shut — so one passenger passes, the gate closes, then reopens for the next,
   * instead of being held open by whoever is waiting.
   */
  /** Apply first-person Walk Mode manual door open/close overrides (works even while sim is paused). */
  setWalkDoorOverrides(overrides: ReadonlyMap<string, number> | null): void {
    this.walkDoorOverrides = overrides
    if (!overrides || overrides.size === 0) return
    for (const door of this.swingDoors) {
      if (!door.moduleId) continue
      const frac = overrides.get(door.moduleId)
      if (frac === undefined) continue
      const prev = door.open
      door.open = frac
      door.target = frac
      door.pivot.rotation.z = door.sign * frac * Math.PI * 0.45
      this.emitSwingDoorSound(door, prev, frac)
    }
  }

  updateGates(simDt: number): void {
    if (!this.playing) return
    for (const g of this.gateWings) this.stepGateWing(g, simDt)
    for (const door of this.swingDoors) {
      if (door.moduleId && this.walkDoorOverrides?.has(door.moduleId)) continue
      if (door.staffKey !== undefined) door.target = this.staff.openDoors.has(door.staffKey) ? 1 : 0
      const prev = door.open
      door.open += Math.sign(door.target-door.open)*Math.min(Math.abs(door.target-door.open),simDt*1.5)
      door.pivot.rotation.z=door.sign*door.open*Math.PI*.45
      this.emitSwingDoorSound(door, prev, door.open)
    }
  }

  private emitSwingDoorSound(
    door: CrowdSystem['swingDoors'][number],
    prev: number,
    next: number,
  ): void {
    if (prev <= 0.02 && next > 0.02) {
      door.closePending = true
      this.pushCrowdAudioEvent({ kind: 'swing-door-open', position: [door.x, door.y, door.z + 1.1] })
    } else if (door.closePending && next < prev && ((prev > 0.25 && next <= 0.25) || (prev > 0.02 && next <= 0.02))) {
      door.closePending = false
      this.pushCrowdAudioEvent({ kind: 'swing-door-close', position: [door.x, door.y, door.z + 1.1] })
    }
  }

  private pushCrowdAudioEvent(ev: AudioSceneEvent): void {
    if (this.pendingGateEvents.length >= 16) this.pendingGateEvents.shift()
    this.pendingGateEvents.push(ev)
  }

  private pendingGateEvents: AudioSceneEvent[] = []
  drainAudioEvents(): AudioSceneEvent[] {
    if (this.pendingGateEvents.length === 0) return []
    const out = this.pendingGateEvents
    this.pendingGateEvents = []
    return out
  }

  /** Run one gate's open/hold/close cycle, starting the next only once shut. */
  private stepGateWing(g: GateWing, simDt: number): void {
    if (g.hold > 0) {
      g.hold -= simDt
      g.target = 1
    } else if (g.open === 0 && g.pending > 0) {
      g.pending--
      g.hold = GATE_HOLD_S
      g.target = 1
      if (this.pendingGateEvents.length >= 8) this.pendingGateEvents.shift()
      this.pendingGateEvents.push({
        kind: 'turnstile',
        position: [g.root.position.x, g.root.position.y, g.root.position.z + 0.9],
      })
    } else {
      g.target = 0
    }
    if (g.open === g.target) return
    const rate = (g.target > g.open ? 1 / GATE_OPEN_S : 1 / GATE_SHUT_S) * simDt
    g.open = g.target > g.open ? Math.min(g.target, g.open + rate) : Math.max(g.target, g.open - rate)
    setGateWing(g.root, g.open)
  }

  override dispose(): void {
    // The LOS overlay belongs to this system as much as the zone map does: it was
    // never dropped here, so a page that used the overlay left its geometry and
    // material behind on teardown.
    this.dropOverlay(this.overlay)
    this.overlay = null
    this.dropOverlay(this.zoneOverlay)
    this.zoneOverlay = null
    this.dropZonePlans()
    this.clearZoneLabels()
    this.zoneLabelGeo?.dispose()
    for (const m of this.zoneLabelMats.values()) {
      m.map?.dispose()
      m.dispose()
    }
    this.zoneLabelMats.clear()
    // The crowd's human and shadow draws live with the scene, including the
    // outfit/pose textures, geometry, material and instance buffers.
    // `blobs` wears the shared `mats.blob`, which the material set disposes itself.
    this.staff.dispose()
    this.disposeFarDraws()
    releasePassengerAssets()
    for (const mesh of [this.agents, this.agentHairs, this.agentBags, this.blobs]) {
      mesh.geometry.dispose()
      if (mesh !== this.blobs) (mesh.material as THREE.Material).dispose()
      mesh.dispose()
      this.ctx.scene.remove(mesh)
    }
    // And the route preview: the ribbon's own geometry and material, and the two
    // rings, which are the scene's only other meshes in this system.
    for (const mesh of [this.route, this.agentRing, this.destRing]) {
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
      this.ctx.scene.remove(mesh)
    }
  }
}
