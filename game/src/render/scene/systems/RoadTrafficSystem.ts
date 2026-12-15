import { ROAD_TRAFFIC_CAPACITY, ROAD_STEP } from '../../../sim/constants.ts'
import * as THREE from 'three'
import {
  getRoadNetwork,
  nearestRoadJunction,
  roadEdgePoint,
  roadSignalDisplay,
  STANDALONE_SIGNAL_JUNCTION,
  type RoadJunction,
  type RoadNetwork,
  type SignalLightColor,
} from '../../../sim/roadNetwork.ts'
import { RoadTraffic } from '../../../sim/roadTraffic.ts'
import { roadVehicleDrawParts, roadVehicleVariant, ROAD_VEHICLE_VARIANTS } from '../../models/pieces/RoadVehicleModel.ts'
import type { RoadVehicleDetail, RoadVehicleVariant } from '../../models/pieces/RoadVehicleModel.ts'
import { createPedestrianSignalMaterial, createTrafficCountdownMaterial } from '../../models/pieces/TrafficLightFace.ts'
import type { Module } from '../../../sim/types.ts'
import { SceneSystem } from './SceneSystem.ts'

const CAPACITY = ROAD_TRAFFIC_CAPACITY

interface RoadSignalTarget {
  junction: RoadJunction | null
  axis: boolean
  role?: 'vehicle' | 'pedestrian'
  at?: readonly [number, number, number]
  lenses?: THREE.Mesh[]
  countdowns?: THREE.Mesh[]
  pedRed?: THREE.Mesh
  pedGreen?: THREE.Mesh
}

function lensSlot(lens: THREE.Mesh, fallbackIndex: number): number {
  const name = lens.name
  if (name.startsWith('traffic-lens-')) {
    const ch = name.charCodeAt(13) - 48
    if (ch >= 0 && ch <= 2) return ch
  }
  return fallbackIndex % 3
}

/** Ambient traffic and Chinese road/pedestrian signal aspects + countdowns driven by sim time. */
export class RoadTrafficSystem extends SceneSystem {
  readonly audioPositions = new Float32Array(64 * 3)
  audioCount = 0
  readonly root = new THREE.Group()
  private meshes = new Map<RoadVehicleVariant, THREE.InstancedMesh[]>()
  private loadedDetail: RoadVehicleDetail | null = null
  private from = 0
  private to = 0
  private have = false
  private pose = new THREE.Object3D()
  private roads: Module[] | null = null
  private traffic: RoadTraffic | null = null
  private signalMats = [
    new THREE.MeshBasicMaterial({ color: 0xff3535, toneMapped: false }),
    new THREE.MeshBasicMaterial({ color: 0xffbd35, toneMapped: false }),
    new THREE.MeshBasicMaterial({ color: 0x40e58a, toneMapped: false }),
  ]
  private unlit = new THREE.MeshBasicMaterial({ color: 0x202522 })
  private countdownMats = new Map<string, THREE.MeshBasicMaterial>()
  private pedMats: {
    redLit: THREE.MeshBasicMaterial
    redDim: THREE.MeshBasicMaterial
    greenLit: THREE.MeshBasicMaterial
    greenDim: THREE.MeshBasicMaterial
  } | null = null
  private lastClip: THREE.Plane | null = null
  private signalKey = ''
  private signalVisibility = ''
  private signalModules: readonly Module[] | null = null

  constructor(...args: ConstructorParameters<typeof SceneSystem>) {
    super(...args)
    this.ctx.scene.add(this.root)
  }

  setSimTime(time: number): void {
    this.from = this.have && time >= this.to && time - this.to <= 60 ? this.to : time
    this.to = time; this.have = true
  }

  private applyClip(mat: THREE.Material, clip: THREE.Plane | null): void {
    if (!!mat.clippingPlanes?.length !== !!clip) {
      mat.clippingPlanes = clip ? [clip] : []
      mat.needsUpdate = true
    }
  }

  private ensurePedMats(clip: THREE.Plane | null): NonNullable<RoadTrafficSystem['pedMats']> {
    if (!this.pedMats) {
      const hasCanvas = typeof document !== 'undefined' && typeof document.createElement === 'function'
      this.pedMats = hasCanvas
        ? {
            redLit: createPedestrianSignalMaterial('red', true, 'trafficPedRedLit'),
            redDim: createPedestrianSignalMaterial('red', false, 'trafficPedRedDim'),
            greenLit: createPedestrianSignalMaterial('green', true, 'trafficPedGreenLit'),
            greenDim: createPedestrianSignalMaterial('green', false, 'trafficPedGreenDim'),
          }
        : {
            redLit: this.signalMats[0]!,
            redDim: this.unlit,
            greenLit: this.signalMats[2]!,
            greenDim: this.unlit,
          }
    }
    this.applyClip(this.pedMats.redLit, clip)
    this.applyClip(this.pedMats.redDim, clip)
    this.applyClip(this.pedMats.greenLit, clip)
    this.applyClip(this.pedMats.greenDim, clip)
    return this.pedMats
  }

  private countdownMaterial(phase: SignalLightColor, countdown: number | null, clip: THREE.Plane | null): THREE.MeshBasicMaterial {
    const key = countdown === null ? 'blank' : `${phase}:${countdown}`
    let mat = this.countdownMats.get(key)
    if (!mat) {
      if (this.countdownMats.size >= 160) {
        const oldest = this.countdownMats.keys().next().value
        if (oldest !== undefined) {
          const evicted = this.countdownMats.get(oldest)
          evicted?.map?.dispose()
          evicted?.dispose()
          this.countdownMats.delete(oldest)
        }
      }
      const hasCanvas = typeof document !== 'undefined' && typeof document.createElement === 'function'
      mat = hasCanvas
        ? createTrafficCountdownMaterial(countdown, phase, `trafficCountdown_${key}`)
        : new THREE.MeshBasicMaterial({
            color: countdown === null ? 0x101215 : phase === 'red' ? 0xff3838 : phase === 'amber' ? 0xffbe2e : 0x39e885,
            toneMapped: false,
          })
      this.countdownMats.set(key, mat)
    }
    this.applyClip(mat, clip)
    return mat
  }

  private updateSignals(
    network: RoadNetwork,
    modules: readonly Module[],
    time: number,
    roadRoots: Iterable<THREE.Object3D>,
    visibility: string,
    clip: THREE.Plane | null,
  ): void {
    // Half-second quantised key covers 1 Hz flashing green (绿闪) and 1 s countdown ticks.
    const halfSec = Math.floor(time * 2)
    const sigKey = `${halfSec}|${this.ctx.activeZ}|${this.ctx.ghost}|${this.ctx.hideGround}|${this.ctx.cutaway}`
    if (
      this.signalModules === modules &&
      this.signalKey === sigKey &&
      this.signalVisibility === visibility &&
      this.lastClip === clip
    ) {
      return
    }
    this.signalModules = modules
    this.signalKey = sigKey
    this.signalVisibility = visibility
    this.lastClip = clip

    for (const mat of [...this.signalMats, this.unlit]) this.applyClip(mat, clip)
    for (const mat of this.countdownMats.values()) this.applyClip(mat, clip)

    for (const root of roadRoots) {
      if (!root.visible) continue
      const standalone = root.userData.standaloneTrafficSignal as RoadSignalTarget | undefined
      const lists: Array<RoadSignalTarget[] | undefined> = [
        root.userData.roadSignals as RoadSignalTarget[] | undefined,
        root.userData.roadPedestrianSignals as RoadSignalTarget[] | undefined,
        standalone ? [standalone] : undefined,
      ]
      for (const list of lists) {
        if (!list?.length) continue
        for (const signal of list) {
          let junction = signal.junction
          let axis = signal.axis
          let useHashOffset = true
          if (!junction) {
            const sx = root.position.x
            const sy = root.position.y
            const sz = Math.round(root.position.z - 1)
            const rot = Math.round(root.rotation.z / (Math.PI / 2))
            axis = ((rot % 2) + 2) % 2 === 0
            const near = nearestRoadJunction(network, sx, sy, sz)
            if (near) {
              junction = near
            } else {
              junction = STANDALONE_SIGNAL_JUNCTION
              useHashOffset = false
            }
          }
          const role = signal.role ?? 'vehicle'
          const display = roadSignalDisplay(junction, axis, time, role, useHashOffset)

          if (signal.lenses?.length) {
            const active = display.phase === 'red' ? 0 : display.phase === 'amber' ? 1 : 2
            for (let i = 0; i < signal.lenses.length; i++) {
              const lens = signal.lenses[i]!
              const slot = lensSlot(lens, i)
              lens.material = slot === active && display.lit ? this.signalMats[slot]! : this.unlit
            }
          }
          if (signal.pedRed || signal.pedGreen) {
            const ped = this.ensurePedMats(clip)
            if (signal.pedRed) {
              signal.pedRed.material = display.phase === 'red' && display.lit ? ped.redLit : ped.redDim
            }
            if (signal.pedGreen) {
              signal.pedGreen.material = display.phase === 'green' && display.lit ? ped.greenLit : ped.greenDim
            }
          }
          if (signal.countdowns?.length) {
            const cdMat = this.countdownMaterial(display.phase, display.countdown, clip)
            for (let i = 0; i < signal.countdowns.length; i++) {
              signal.countdowns[i]!.material = cdMat
            }
          }
        }
      }
    }
  }

  update(now: number, roadRoots: THREE.Group | Iterable<THREE.Object3D>, clip: THREE.Plane | null = null): void {
    const data = this.ctx.stationData
    if (!data) return
    const items: Iterable<THREE.Object3D> = 'children' in roadRoots ? roadRoots.children : roadRoots
    const network = getRoadNetwork(data.modules)
    const alpha = Math.min(1, Math.max(0, (now - this.ctx.lastStateTime) / this.ctx.stateIntervalMs))
    const time = this.from + (this.to - this.from) * alpha
    const visible = new Set<string>()
    const rootIds: string[] = []
    const roadZById = new Map<string, number>()
    for (const r of network.roads) roadZById.set(r.id, r.z)
    for (const root of items) if (root.visible) {
      const id = root.userData.moduleId as string | undefined
      const z = id !== undefined ? roadZById.get(id) : undefined
      if (this.ctx.hideGround && (z === undefined || z === 0)) continue
      if (id !== undefined) visible.add(id)
      rootIds.push(root.uuid)
    }
    const visibility = rootIds.join('|')

    // Always animate standalone or junction-linked traffic lights even when no road modules exist.
    if (rootIds.length > 0) {
      this.updateSignals(network, data.modules, time, items, visibility, clip)
    }

    if (!this.traffic || this.traffic.network !== network || this.traffic.seed !== data.seed) {
      this.traffic = new RoadTraffic(network, data.seed)
    }
    if (!network.roads.length) {
      this.audioCount = 0
      this.root.visible = false
      return
    }
    this.root.visible = visible.size > 0
    if (!this.root.visible) {
      if (this.root.userData.key !== undefined) for (const mesh of this.root.children as THREE.InstancedMesh[]) mesh.count = 0
      this.audioCount = 0
      this.root.userData.key = undefined
      this.traffic.advance(time)
      return
    }
    const detail: RoadVehicleDetail = this.ctx.graphicsQuality ?? 'high'
    if (this.loadedDetail !== detail && this.meshes.size) this.unloadModels()
    if (!this.meshes.size) {
      this.loadedDetail = detail
      for (const kind of ROAD_VEHICLE_VARIANTS) {
        const list = roadVehicleDrawParts(kind, detail).map(({ geometry, material }) => {
          const mesh = new THREE.InstancedMesh(geometry, material, CAPACITY)
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
          mesh.frustumCulled = false
          mesh.userData.vehicleVariant = kind
          mesh.userData.vehicleDetail = detail
          mesh.renderOrder = material.colorWrite ? 0 : -1
          mesh.visible = true
          this.root.add(mesh)
          return mesh
        })
        this.meshes.set(kind, list)
      }
    }
    for (const list of this.meshes.values()) for (const mesh of list) {
      mesh.visible = true
      this.applyClip(mesh.material as THREE.Material, clip)
    }
    // Once interpolation settles, paused views require no further buffer uploads.
    const key = `${data.seed}|${time}|${this.ctx.activeZ}|${this.ctx.ghost}|${this.ctx.hideGround}|${this.ctx.cutaway}|${detail}`
    if (this.roads === data.modules && this.root.userData.key === key && this.root.userData.visibility === visibility) return
    this.roads = data.modules; this.root.userData.key = key; this.root.userData.visibility = visibility
    const counts = new Map<RoadVehicleVariant, number>()
    this.traffic.advance(time)
    this.audioCount = 0
    for (const c of this.traffic.cars) {
      const fraction = Math.min(1, Math.max(0, (time - this.traffic.time) / ROAD_STEP))
      const previous = network.edges[c.previousEdge]
      let edge = c.edge, distance = c.distance
      if (c.previousEdge === c.edge) distance = c.previousDistance + (c.distance - c.previousDistance) * fraction
      else {
        const travelled = (previous.length - c.previousDistance + c.distance) * fraction
        if (c.previousDistance + travelled < previous.length) { edge = c.previousEdge; distance = c.previousDistance + travelled }
        else distance = c.previousDistance + travelled - previous.length
      }
      const e = network.edges[edge]
      if (!visible.has(e.road.id)) continue
      const t = Math.max(0, Math.min(1, distance / e.length)), [x, y] = roadEdgePoint(e, t)
      const dx = e.control ? 2 * ((1 - t) * (e.control[0] - e.start[0]) + t * (e.end[0] - e.control[0])) : e.end[0] - e.start[0]
      const dy = e.control ? 2 * ((1 - t) * (e.control[1] - e.start[1]) + t * (e.end[1] - e.control[1])) : e.end[1] - e.start[1]
      this.pose.position.set(x, y, e.road.z + 1.05)
      if (this.audioCount < 64) { const o = this.audioCount++ * 3; this.audioPositions[o] = x; this.audioPositions[o + 1] = y; this.audioPositions[o + 2] = e.road.z + 1.05 }
      this.pose.rotation.set(0, 0, Math.atan2(-dx, dy)); this.pose.updateMatrix()
      const variant = roadVehicleVariant(c.kind, c.id, data.seed)
      const index = counts.get(variant) ?? 0
      for (const mesh of this.meshes.get(variant)!) mesh.setMatrixAt(index, this.pose.matrix)
      counts.set(variant, index + 1)
    }
    for (const [kind, list] of this.meshes) {
      const count = counts.get(kind) ?? 0
      for (const mesh of list) {
        mesh.count = count
        mesh.instanceMatrix.needsUpdate = true
      }
    }
  }

  /** Unload active-tier vehicle geometries and materials before switching LOD tiers. */
  unloadModels(): void {
    for (const list of this.meshes.values()) {
      for (const mesh of list) {
        this.root.remove(mesh)
        mesh.dispose()
        mesh.geometry.dispose()
        ;(mesh.material as THREE.Material).dispose()
      }
    }
    this.meshes.clear()
    this.loadedDetail = null
    this.root.userData.key = undefined
    this.root.userData.visibility = undefined
  }

  dispose(): void {
    this.unloadModels()
    this.root.removeFromParent()
    for (const m of this.signalMats) m.dispose()
    this.unlit.dispose()
    for (const m of this.countdownMats.values()) {
      m.map?.dispose()
      m.dispose()
    }
    this.countdownMats.clear()
    if (this.pedMats) {
      const own = new Set([this.pedMats.redLit, this.pedMats.redDim, this.pedMats.greenLit, this.pedMats.greenDim])
      for (const m of own) {
        if (m !== this.unlit && !this.signalMats.includes(m)) {
          m.map?.dispose()
          m.dispose()
        }
      }
      this.pedMats = null
    }
  }
}
