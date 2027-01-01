import * as THREE from 'three'
import type { Module, StationData } from '../../../sim/types.ts'
import { STOREY_HEIGHT } from '../../../sim/constants.ts'
import { floorHeightAt } from '../../../sim/floors.ts'
import { WALL_LIGHT_HEAD, isWallLight, LIGHT_DEPTH, lightCeilingZ, lightOffset } from '../../../sim/lights.ts'
import { EXIT_LIGHT_FLOOR, EXIT_LIGHT_WALL, isWallExitLight } from '../../../sim/exitLights.ts'
import { moduleRot } from '../../../sim/blockAxis.ts'
import { hangCeilingLocal } from '../../../sim/placement.ts'
import {
  buildRoomNightField,
  clearRoomNightField,
  setRoomNightFieldFactor,
} from '../../roomNightField.ts'

export const ROOM_NIGHT_LIGHT_POOL_SIZE = 12
export const STREET_NIGHT_LIGHT_POOL_SIZE = 6
export const WALL_NIGHT_LIGHT_POOL_SIZE = 4
export const EXIT_NIGHT_LIGHT_POOL_SIZE = 4

function nightLightSignature(modules: readonly Module[]): string {
  let count = 0
  let hash = 2166136261
  for (let i = 0; i < modules.length; i++) {
    const mod = modules[i]
    const t = mod.type
    if (t !== 'light' && t !== 'exit-light' && t !== 'street-lamp' && t !== 'road') continue
    count++
    const tag = t === 'light' ? 1 : t === 'street-lamp' ? 2 : t === 'road' ? 3 : 4
    hash = Math.imul(hash ^ tag, 16777619)
    hash = Math.imul(hash ^ mod.x, 16777619)
    hash = Math.imul(hash ^ mod.y, 16777619)
    hash = Math.imul(hash ^ mod.z, 16777619)
    hash = Math.imul(hash ^ (mod.rot ?? 0), 16777619)
    hash = Math.imul(hash ^ (mod.axis ?? 0), 16777619)
    if (mod.railOffset) {
      hash = Math.imul(hash ^ Math.round(mod.railOffset[0] * 1000), 16777619)
      hash = Math.imul(hash ^ Math.round(mod.railOffset[1] * 1000), 16777619)
    }
    const wallFace = (mod.cfg as { wallFace?: { x: number; y: number; turn: number; lift: number } } | undefined)?.wallFace
    if (wallFace) {
      hash = Math.imul(hash ^ Math.round(wallFace.x * 1000), 16777619)
      hash = Math.imul(hash ^ Math.round(wallFace.y * 1000), 16777619)
      hash = Math.imul(hash ^ Math.round(wallFace.turn * 1000), 16777619)
      hash = Math.imul(hash ^ Math.round(wallFace.lift * 1000), 16777619)
    }
    if (t === 'light') {
      const v = mod.cfg?.variant
      const vc = v === 'spot' ? 1 : v === 'wall' ? 2 : v === 'rectangular' ? 3 : 0
      hash = Math.imul(hash ^ vc, 16777619)
    } else if (t === 'road') {
      hash = Math.imul(hash ^ (mod.w ?? 0), 16777619)
      hash = Math.imul(hash ^ (mod.d ?? 0), 16777619)
    }
  }
  return `${count}:${hash >>> 0}`
}

const ROOM_CLUSTER_METRES = 8
const STREET_CLUSTER_METRES = 14
const FADE_START_METRES = 90
const FADE_END_METRES = 150
const WALL_LIGHT_DECAY = 1.6
const STREET_LIGHT_RANGE = 28
const STREET_LIGHT_DECAY = 1.45
const ROOM_LIGHT_COLOR = 0xfff7eb
const STREET_LIGHT_COLOR = 0xffe8c4
const EXIT_LIGHT_COLOR = 0x34f078
const EXIT_LIGHT_RANGE = 2.4
const EXIT_LIGHT_DECAY = 1.8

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
    let ox = off.x, oy = off.y
    if (mod.axis && (ox || oy)) {
      const a = mod.axis * Math.PI / 180, c = Math.cos(a), s = Math.sin(a)
      const rx = ox * c - oy * s, ry = ox * s + oy * c
      ox = rx; oy = ry
    }
    const cx = mod.x + 0.5 + (mod.railOffset?.[0] ?? 0) + ox
    const cy = mod.y + 0.5 + (mod.railOffset?.[1] ?? 0) + oy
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
      addLamp(
        mod.x + 0.5 + (mod.railOffset?.[0] ?? 0),
        mod.y + 0.5 + (mod.railOffset?.[1] ?? 0),
        mod.z + 1,
        moduleRot(mod),
      )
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
  gain = 1,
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
    const intensity = cluster.intensity * fade * fade * nightScale * gain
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
 * Night lighting coordinator:
 * - Ceiling `light` fixtures are rasterized into the floor-agnostic 2D tiled shader light
 *   field (`roomNightField.ts`, mirroring Unity's `_StationIndoorNightField`) so rooms
 *   across every elevation receive even, bounded diffuse illumination without point-light
 *   specular blowouts or pitch-black pillar back-faces.
 * - Wall sconces/spotlights (`wallPool`) and outdoor street lamps (`streetPool`) use
 *   bounded Three.js light pools that detach completely in daylight / editing mode.
 */
export class RoomNightLights {
  private readonly scene: THREE.Scene
  private readonly roomPoolLimit: number
  private readonly streetPool: THREE.PointLight[]
  private readonly wallPool: THREE.SpotLight[] = []
  private readonly exitPool: THREE.PointLight[] = []
  private walls: NightLightCluster[] = []
  private exitLights: NightLightCluster[] = []
  private attached = false
  private roomClusters: NightLightCluster[] = []
  private streetClusters: NightLightCluster[] = []
  private sourceModules: readonly Module[] | null = null
  private sourceCells: readonly unknown[] | null = null
  private sourceFloors: unknown = null
  private sourceRoadRootCount = -1
  private sourceLightSig = ''
  private activeRoomCount = 0
  private activeStreetCount = 0

  constructor(
    scene: THREE.Scene,
    roomPoolSize = ROOM_NIGHT_LIGHT_POOL_SIZE,
    streetPoolSize = STREET_NIGHT_LIGHT_POOL_SIZE,
  ) {
    this.scene = scene
    this.roomPoolLimit = roomPoolSize
    this.streetPool = Array.from({ length: streetPoolSize }, () => {
      const light = new THREE.PointLight(STREET_LIGHT_COLOR, 0, STREET_LIGHT_RANGE, STREET_LIGHT_DECAY)
      light.position.set(0, 0, -9999)
      return light
    })
  }

  get clusterCount(): number {
    return this.walls.length + this.exitLights.length + this.roomClusters.length + this.streetClusters.length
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

  get shaderLightKey(): string {
    return `${this.attached ? 1 : 0}:${this.streetPool.length}:${this.wallPool.length}:${this.exitPool.length}`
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
    if (!enabled || !data || !camera || nightFactor <= 0.001) {
      setRoomNightFieldFactor(0)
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
      this.sourceFloors !== data.floors ||
      this.sourceRoadRootCount !== roadRootCount
    ) {
      const lightSig = this.sourceModules === data.modules ? this.sourceLightSig : nightLightSignature(data.modules)
      const geometryChanged =
        this.sourceCells !== data.cells ||
        this.sourceFloors !== data.floors ||
        this.sourceRoadRootCount !== roadRootCount ||
        lightSig !== this.sourceLightSig
      this.sourceModules = data.modules
      this.sourceCells = data.cells
      this.sourceFloors = data.floors
      this.sourceRoadRootCount = roadRootCount
      this.sourceLightSig = lightSig
      if (geometryChanged) {
        this.walls = []
        this.exitLights = []
        for (const mod of data.modules) {
          if (mod.type === 'exit-light') {
            if (isWallExitLight(mod.cfg)) {
              const face = mod.cfg.wallFace
              const yaw = face ? (face.turn * Math.PI) / 2 : moduleRot(mod) * Math.PI / 2
              const forward = new THREE.Vector3(-Math.sin(yaw), Math.cos(yaw), 0)
              const originX = face
                ? mod.x + face.x - Math.sin(yaw) * 0.5
                : mod.x + 0.5 + (mod.railOffset?.[0] ?? 0)
              const originY = face
                ? mod.y + face.y + Math.cos(yaw) * 0.5
                : mod.y + 0.5 + (mod.railOffset?.[1] ?? 0)
              const originZ = mod.z + 1 + (face?.lift ?? 0) + EXIT_LIGHT_WALL.centerZ
              const pos = new THREE.Vector3(originX, originY, originZ)
                .addScaledVector(forward, -0.5 + EXIT_LIGHT_WALL.depth + 0.06)
              this.exitLights.push({ x: pos.x, y: pos.y, z: pos.z, count: 1, intensity: 1.15 })
            } else {
              this.exitLights.push({
                x: mod.x + 0.5 + (mod.railOffset?.[0] ?? 0),
                y: mod.y + 0.5 + (mod.railOffset?.[1] ?? 0),
                z: mod.z + 1 + EXIT_LIGHT_FLOOR.height + 0.08,
                count: 1,
                intensity: 0.85,
              })
            }
            continue
          }
          if (mod.type !== 'light' || !isWallLight(mod.cfg)) continue
          const { inset, pitch, throwOffset, halfAngle, intensity } = WALL_LIGHT_HEAD[mod.cfg.variant === 'spot' ? 'spot' : 'wall']
          const face = mod.cfg.wallFace
          const yaw = face ? (face.turn * Math.PI) / 2 : moduleRot(mod) * Math.PI / 2
          const forward = new THREE.Vector3(-Math.sin(yaw), Math.cos(yaw), 0)
          const direction = forward.clone().multiplyScalar(Math.cos(pitch)).setZ(-Math.sin(pitch))
          const originX = face
            ? mod.x + face.x - Math.sin(yaw) * 0.5
            : mod.x + .5 + (mod.railOffset?.[0] ?? 0)
          const originY = face
            ? mod.y + face.y + Math.cos(yaw) * 0.5
            : mod.y + .5 + (mod.railOffset?.[1] ?? 0)
          const originZ = mod.z + 1.5 + (face?.lift ?? 0)
          const { x, y, z } = new THREE.Vector3(originX, originY, originZ)
            .addScaledVector(forward, inset).addScaledVector(direction, throwOffset)
          this.walls.push({ x, y, z, count: 1, intensity, beam: { direction, angle: THREE.MathUtils.degToRad(halfAngle) } })
        }
        this.roomClusters = clusterCeilingRoomLights(data)
        this.streetClusters = clusterStreetLamps(data, roadRoots)
        buildRoomNightField(data)
      }
    }

    if (!this.walls.length && !this.exitLights.length && this.roomClusters.length === 0 && this.streetClusters.length === 0) {
      setRoomNightFieldFactor(0)
      this.detach()
      return
    }

    setRoomNightFieldFactor(nightFactor)

    const count = Math.min(WALL_NIGHT_LIGHT_POOL_SIZE, this.walls.length)
    const exitCount = Math.min(EXIT_NIGHT_LIGHT_POOL_SIZE, this.exitLights.length)
    if (count !== this.wallPool.length || exitCount !== this.exitPool.length) {
      this.detach()
      this.wallPool.length = 0
      for (let i = 0; i < count; i++) this.wallPool.push(new THREE.SpotLight(ROOM_LIGHT_COLOR, 0, 10, 1, .42, WALL_LIGHT_DECAY))
      this.exitPool.length = 0
      for (let i = 0; i < exitCount; i++) {
        const l = new THREE.PointLight(EXIT_LIGHT_COLOR, 0, EXIT_LIGHT_RANGE, EXIT_LIGHT_DECAY)
        l.position.set(0, 0, -9999)
        this.exitPool.push(l)
      }
    }
    this.attach()

    const camPos = camera.position
    const focus = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).multiplyScalar(18).add(camPos)
    // Ceiling lights illuminate every room uniformly through the shader light field.
    this.activeRoomCount = this.roomPoolLimit > 0 ? this.roomClusters.length : 0
    this.activeRoomCount += updateLightPool(this.wallPool, this.walls, camPos, focus, nightScale, 10)
    this.activeRoomCount += updateLightPool(this.exitPool, this.exitLights, camPos, focus, nightScale, EXIT_LIGHT_RANGE)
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
    for (const light of this.streetPool) this.scene.add(light)
    for (const light of this.wallPool) this.scene.add(light, light.target)
    for (const light of this.exitPool) this.scene.add(light)
    this.attached = true
  }

  private detach(): void {
    this.activeRoomCount = 0
    this.activeStreetCount = 0
    if (!this.attached) return
    for (const light of this.streetPool) {
      light.intensity = 0
      light.removeFromParent()
    }
    for (const light of this.wallPool) this.scene.remove(light, light.target)
    for (const light of this.exitPool) {
      light.intensity = 0
      light.removeFromParent()
    }
    this.attached = false
  }

  dispose(): void {
    clearRoomNightField()
    this.detach()
    this.walls = []
    this.exitLights = []
    this.roomClusters = []
    this.streetClusters = []
    this.sourceModules = null
    this.sourceCells = null
    this.sourceFloors = null
    this.sourceRoadRootCount = -1
    this.sourceLightSig = ''
  }
}
