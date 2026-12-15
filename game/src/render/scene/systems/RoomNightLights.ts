import * as THREE from 'three'
import type { Module, StationData } from '../../../sim/types.ts'
import { STOREY_HEIGHT } from '../../../sim/constants.ts'
import { floorHeightAt } from '../../../sim/floors.ts'
import { WALL_LIGHT_HEAD, isWallLight, LIGHT_DEPTH, lightCeilingZ, lightOffset } from '../../../sim/lights.ts'
import { hangCeilingLocal } from '../../../sim/placement.ts'

export const ROOM_NIGHT_LIGHT_POOL_SIZE = 12
export const STREET_NIGHT_LIGHT_POOL_SIZE = 12

const ROOM_CLUSTER_METRES = 8
const STREET_CLUSTER_METRES = 14
const FADE_START_METRES = 90
const FADE_END_METRES = 150
const ROOM_LIGHT_RANGE = 22
const ROOM_LIGHT_DECAY = 1.6
const STREET_LIGHT_RANGE = 28
const STREET_LIGHT_DECAY = 1.45
const ROOM_LIGHT_COLOR = 0xfff7eb
const STREET_LIGHT_COLOR = 0xffe8c4

export interface NightLightCluster {
  readonly x: number
  readonly y: number
  readonly z: number
  readonly intensity: number
  readonly beam?: { direction: THREE.Vector3; angle: number }
  readonly count: number
}

export type RoomLightCluster = NightLightCluster

interface RoadLampEntry {
  readonly x: number
  readonly y: number
  readonly rot?: number
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

/**
 * Cluster all ceiling `light` fixtures onto an 8 m XY grid per physical ceiling height.
 * Floor-agnostic: every fixture shines downward from its own resolved 3D ceiling plane
 * (`hangCeilingLocal` + `lightCeilingZ`, matching `LightModel.ts`).
 */
export function clusterCeilingRoomLights(data: StationData): NightLightCluster[] {
  const storeyStep = data.storeyHeight && data.storeyHeight > 0 ? data.storeyHeight : STOREY_HEIGHT
  const levelBase = data.levelBase ?? 0

  const clusters = new Map<string, { sx: number; sy: number; sz: number; count: number }>()
  for (const mod of data.modules) {
    if (mod.type !== 'light' || isWallLight(mod.cfg)) continue
    const dynamicFallback = data.floors && data.floors.length > 0 && !mod.ceilingAnchored
      ? floorHeightAt(mod.z, data.floors, levelBase, storeyStep) - 1
      : lightCeilingZ(mod) - mod.z - 1
    const ceilingLocal = hangCeilingLocal(mod, data.cells, data.modules, dynamicFallback)
    const diffuserZ = mod.z + 1 + ceilingLocal - LIGHT_DEPTH

    const off = lightOffset(mod)
    const cx = mod.x + 0.5 + off.x
    const cy = mod.y + 0.5 + off.y
    const planeKey = Math.round(diffuserZ * 2)
    const key = `${planeKey},${Math.floor(cx / ROOM_CLUSTER_METRES)},${Math.floor(cy / ROOM_CLUSTER_METRES)}`
    const acc = clusters.get(key)
    if (acc) {
      acc.sx += cx
      acc.sy += cy
      acc.sz += diffuserZ
      acc.count++
    } else {
      clusters.set(key, { sx: cx, sy: cy, sz: diffuserZ, count: 1 })
    }
  }

  const out: NightLightCluster[] = []
  for (const acc of clusters.values()) {
    const avgZ = acc.sz / acc.count
    const dropZ = avgZ - 0.45
    const t = THREE.MathUtils.clamp((acc.count - 1) / 4, 0, 1)
    out.push({
      x: acc.sx / acc.count,
      y: acc.sy / acc.count,
      z: dropZ,
      intensity: THREE.MathUtils.lerp(24, 40, t),
      count: acc.count,
    })
  }
  return out
}

/**
 * Cluster all outdoor street lamps — both manually placed `street-lamp` modules and
 * road-generated curbside lamps (`road.userData.roadStreetLamps`) — at each luminaire
 * head's physical 3D world position, regardless of elevation.
 */
export function clusterStreetLamps(
  data: StationData,
  roadRoots?: Iterable<THREE.Object3D> | null,
): NightLightCluster[] {
  const clusters = new Map<string, { sx: number; sy: number; sz: number; count: number }>()
  const addLamp = (baseX: number, baseY: number, baseZ: number, rot: number) => {
    const angle = ((rot ?? 0) * Math.PI) / 2
    // Single-arm luminaire overhangs 2.10 m along local -Y at 6.90 m above the pole base.
    const lx = baseX + 2.10 * Math.sin(angle)
    const ly = baseY - 2.10 * Math.cos(angle)
    const lz = baseZ + 6.90
    const planeKey = Math.round(lz)
    const key = `${planeKey},${Math.floor(lx / STREET_CLUSTER_METRES)},${Math.floor(ly / STREET_CLUSTER_METRES)}`
    const acc = clusters.get(key)
    if (acc) {
      acc.sx += lx
      acc.sy += ly
      acc.sz += lz
      acc.count++
    } else {
      clusters.set(key, { sx: lx, sy: ly, sz: lz, count: 1 })
    }
  }

  const roadZById = new Map<string, number>()
  for (const mod of data.modules) {
    if (mod.type === 'street-lamp') {
      addLamp(mod.x + 0.5, mod.y + 0.5, mod.z + 1, mod.rot ?? 0)
    } else if (mod.type === 'road') {
      roadZById.set(mod.id, mod.z)
    }
  }

  if (roadRoots) {
    for (const root of roadRoots) {
      const lamps = root.userData?.roadStreetLamps as readonly RoadLampEntry[] | undefined
      if (!lamps || lamps.length === 0) continue
      const roadId = root.userData?.moduleId as string | undefined
      const baseZ = (roadId !== undefined ? roadZById.get(roadId) ?? 0 : 0) + 1
      for (const lp of lamps) {
        addLamp(lp.x, lp.y, baseZ, lp.rot ?? 0)
      }
    }
  }

  const out: NightLightCluster[] = []
  for (const acc of clusters.values()) {
    const t = THREE.MathUtils.clamp((acc.count - 1) / 3, 0, 1)
    out.push({
      x: acc.sx / acc.count,
      y: acc.sy / acc.count,
      z: acc.sz / acc.count,
      intensity: THREE.MathUtils.lerp(36, 54, t),
      count: acc.count,
    })
  }
  return out
}

function updateLightPool(
  pool: THREE.PointLight[] | THREE.SpotLight[],
  clusters: readonly NightLightCluster[],
  camPos: THREE.Vector3,
  focus: THREE.Vector3,
  nightScale: number,
  range: number,
): number {
  const maxDistSq = FADE_END_METRES * FADE_END_METRES
  const ranked: { cluster: NightLightCluster; distSq: number; score: number }[] = []
  for (const cluster of clusters) {
    const dx = cluster.x - camPos.x
    const dy = cluster.y - camPos.y
    const dz = cluster.z - camPos.z
    const distSq = dx * dx + dy * dy + dz * dz
    if (distSq >= maxDistSq) continue
    const fx = cluster.x - focus.x
    const fy = cluster.y - focus.y
    const fz = cluster.z - focus.z
    ranked.push({ cluster, distSq, score: fx * fx + fy * fy + fz * fz })
  }
  if (ranked.length > pool.length) {
    ranked.sort((a, b) => a.score - b.score)
  }

  const used = Math.min(pool.length, ranked.length)
  let lit = 0
  for (let i = 0; i < used; i++) {
    const { cluster, distSq } = ranked[i]!
    const dist = Math.sqrt(distSq)
    const fade = dist <= FADE_START_METRES
      ? 1
      : Math.max(0, (FADE_END_METRES - dist) / (FADE_END_METRES - FADE_START_METRES))
    const intensity = cluster.intensity * fade * fade * nightScale
    const light = pool[i]!
    if (intensity <= 0.01) {
      light.intensity = 0
      light.distance = 0.01
      light.position.set(0, 0, -9999)
      light.updateMatrixWorld()
      continue
    }
    light.position.set(cluster.x, cluster.y, cluster.z)
    if (light instanceof THREE.SpotLight && cluster.beam) {
      light.angle = cluster.beam.angle
      light.target.position.copy(light.position).add(cluster.beam.direction)
      light.target.updateMatrixWorld()
    }
    light.updateMatrixWorld()
    light.distance = range
    light.intensity = intensity
    lit++
  }
  for (let i = used; i < pool.length; i++) {
    const light = pool[i]!
    light.intensity = 0
    light.distance = 0.01
    light.position.set(0, 0, -9999)
    light.updateMatrixWorld()
  }
  return lit
}

/**
 * Bounded pools of night-only point and spot lights for indoor ceiling and wall fixtures
 * and outdoor street lamps (manual + road-generated). Completely detached in daytime /
 * editing mode; when active at night in Hide UI mode, all pool slots stay attached so
 * camera motion never triggers WebGL shader recompilations.
 */
export class RoomNightLights {
  private readonly scene: THREE.Scene
  private readonly roomPool: THREE.PointLight[]
  private readonly streetPool: THREE.PointLight[]
  private readonly wallPool: THREE.SpotLight[] = []
  private walls: NightLightCluster[] = []
  private attached = false
  private roomClusters: NightLightCluster[] = []
  private streetClusters: NightLightCluster[] = []
  private sourceModules: readonly Module[] | null = null
  private sourceCells: readonly unknown[] | null = null
  private sourceRoadRootCount = -1
  private activeRoomCount = 0
  private activeStreetCount = 0

  constructor(
    scene: THREE.Scene,
    roomPoolSize = ROOM_NIGHT_LIGHT_POOL_SIZE,
    streetPoolSize = STREET_NIGHT_LIGHT_POOL_SIZE,
  ) {
    this.scene = scene
    this.roomPool = Array.from({ length: roomPoolSize }, () => {
      const light = new THREE.PointLight(ROOM_LIGHT_COLOR, 0, ROOM_LIGHT_RANGE, ROOM_LIGHT_DECAY)
      light.position.set(0, 0, -9999)
      return light
    })
    this.streetPool = Array.from({ length: streetPoolSize }, () => {
      const light = new THREE.PointLight(STREET_LIGHT_COLOR, 0, STREET_LIGHT_RANGE, STREET_LIGHT_DECAY)
      light.position.set(0, 0, -9999)
      return light
    })
  }

  get clusterCount(): number {
    return this.walls.length + this.roomClusters.length + this.streetClusters.length
  }

  get activeLightCount(): number {
    return this.activeRoomCount + this.activeStreetCount
  }

  get activeRoomLightCount(): number {
    return this.activeRoomCount
  }

  get activeStreetLightCount(): number {
    return this.activeStreetCount
  }

  update(
    data: StationData | null,
    appliedDaylight: number,
    camera: THREE.Camera | null,
    enabled: boolean,
    roadRoots?: Iterable<THREE.Object3D> | null,
  ): void {
    const nightFactor = THREE.MathUtils.clamp(1 - appliedDaylight, 0, 1)
    const nightScale = nightFactor > 0.15 ? smoothstep(0.15, 0.75, nightFactor) : 0
    if (!enabled || !data || !camera || nightScale <= 0.001) {
      this.detach()
      return
    }

    let roadRootCount = 0
    if (roadRoots) {
      for (const _ of roadRoots) roadRootCount++
    }
    if (
      this.sourceModules !== data.modules ||
      this.sourceCells !== data.cells ||
      this.sourceRoadRootCount !== roadRootCount
    ) {
      this.sourceModules = data.modules
      this.sourceCells = data.cells
      this.sourceRoadRootCount = roadRootCount
      this.walls = []
      for (const mod of data.modules) {
        if (mod.type !== 'light' || !isWallLight(mod.cfg)) continue
        const { inset, pitch, throwOffset, halfAngle, intensity } = WALL_LIGHT_HEAD[mod.cfg.variant === 'spot' ? 'spot' : 'wall']
        const yaw = (mod.rot ?? 0) * Math.PI / 2
        const forward = new THREE.Vector3(-Math.sin(yaw), Math.cos(yaw), 0)
        const direction = forward.clone().multiplyScalar(Math.cos(pitch)).setZ(-Math.sin(pitch))
        const { x, y, z } = new THREE.Vector3(mod.x + .5, mod.y + .5, mod.z + 1.5)
          .addScaledVector(forward, inset).addScaledVector(direction, throwOffset)
        this.walls.push({ x, y, z, count: 1, intensity, beam: { direction, angle: THREE.MathUtils.degToRad(halfAngle) } })
      }
      this.roomClusters = clusterCeilingRoomLights(data)
      this.streetClusters = clusterStreetLamps(data, roadRoots)
    }

    if (!this.walls.length && this.roomClusters.length === 0 && this.streetClusters.length === 0) {
      this.detach()
      return
    }

    const count = Math.min(8, this.walls.length)
    if (count !== this.wallPool.length) {
      this.detach()
      this.wallPool.length = 0
      for (let i = 0; i < count; i++) this.wallPool.push(new THREE.SpotLight(ROOM_LIGHT_COLOR, 0, 10, 1, .42, ROOM_LIGHT_DECAY))
    }
    this.attach()

    const camPos = camera.position
    const focus = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).multiplyScalar(18).add(camPos)
    this.activeRoomCount = updateLightPool(
      this.roomPool,
      this.roomClusters,
      camPos,
      focus,
      nightScale,
      ROOM_LIGHT_RANGE,
    )
    this.activeRoomCount += updateLightPool(this.wallPool, this.walls, camPos, focus, nightScale, 10)
    this.activeStreetCount = updateLightPool(
      this.streetPool,
      this.streetClusters,
      camPos,
      focus,
      nightScale,
      STREET_LIGHT_RANGE,
    )
  }

  private attach(): void {
    if (this.attached) return
    for (const light of this.roomPool) this.scene.add(light)
    for (const light of this.streetPool) this.scene.add(light)
    for (const light of this.wallPool) this.scene.add(light, light.target)
    this.attached = true
  }

  private detach(): void {
    this.activeRoomCount = 0
    this.activeStreetCount = 0
    if (!this.attached) return
    for (const light of this.roomPool) {
      light.intensity = 0
      light.removeFromParent()
    }
    for (const light of this.streetPool) {
      light.intensity = 0
      light.removeFromParent()
    }
    for (const light of this.wallPool) this.scene.remove(light, light.target)
    this.attached = false
  }

  dispose(): void {
    this.detach()
    this.walls = []
    this.roomClusters = []
    this.streetClusters = []
    this.sourceModules = null
    this.sourceCells = null
    this.sourceRoadRootCount = -1
  }
}
