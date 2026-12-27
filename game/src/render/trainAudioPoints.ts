// Exact physical sound emitter positions on rolling stock consists:
//   - Traction motors: at every pantograph (catenary) car, or the exact same motor cars
//     in third-rail consists (`pantographElbowDirection(stock, cars, c) !== 0`).
//   - Passenger doors: at every open door leaf on every active door bank (`passengerDoorCentres`).
//   - Platform PA broadcast speakers: distributed along the open platform edge(s).

import { STOCK, passengerDoorCentres, type StockClass } from '../sim/stock.ts'
import { CAR_GAP } from './models/pieces/TrainGangway.ts'
import { pantographElbowDirection } from './models/pieces/TrainPantograph.ts'
import type { AudioPoint } from './audioScene.ts'

export interface TrainAudioGeometry {
  readonly x: number
  readonly y: number
  readonly z: number
  readonly yaw: number
  readonly stock: StockClass
  readonly cars: number
  readonly modelScale: number
  readonly power: 'catenary' | 'third-rail'
  readonly doorSides?: number
}

export interface TrainAudioEmitter {
  readonly position: AudioPoint
  readonly level: number
}

/**
 * World 3D positions of every traction motor / pantograph car on a consist.
 * Catenary consists anchor at the exact pantograph/roof-well longitudinal position;
 * third-rail consists anchor at the exact same motor cars' center.
 */
export function trainMotorPositions(g: TrainAudioGeometry): AudioPoint[] {
  const s = STOCK[g.stock]
  const scale = g.modelScale || 1
  const total = s.length * g.cars
  const halfBody = (s.length - CAR_GAP) * 0.5
  const fx = Math.cos(g.yaw)
  const fy = Math.sin(g.yaw)
  const wz = g.z + 1.15 * scale
  const out: AudioPoint[] = []

  for (let c = 0; c < g.cars; c++) {
    const elbow = pantographElbowDirection(g.stock, g.cars, c)
    if (elbow === 0) continue
    const carCentre = c * s.length + s.length * 0.5 - total * 0.5
    let localX = carCentre
    if (g.power === 'catenary' && g.cars > 1) {
      const mountEnd = c === 0 ? 1 : c === g.cars - 1 ? -1 : -elbow
      localX = carCentre + mountEnd * (halfBody - 2)
    }
    const along = localX * scale
    out.push([g.x + fx * along, g.y + fy * along, wz])
  }

  if (out.length === 0) {
    out.push([g.x, g.y, wz])
  }
  return out
}

/**
 * Continuous bogie/underframe traction & rolling emitters distributed along the
 * entire consist (two bogies per car, with motor/pantograph cars gently louder
 * than trailer cars). Prevents large volume waves when 35–100 m gaps between
 * sparse pantograph cars sweep past a platform listener.
 */
export function trainTractionEmitters(g: TrainAudioGeometry): TrainAudioEmitter[] {
  const s = STOCK[g.stock]
  const scale = g.modelScale || 1
  const total = s.length * g.cars
  const fx = Math.cos(g.yaw)
  const fy = Math.sin(g.yaw)
  const wz = g.z + 1.15 * scale
  const out: TrainAudioEmitter[] = []

  for (let c = 0; c < g.cars; c++) {
    const isMotor = pantographElbowDirection(g.stock, g.cars, c) !== 0
    const carCentre = c * s.length + s.length * 0.5 - total * 0.5
    const level = isMotor ? 0.40 : 0.34
    for (const sign of [-1, 1]) {
      const along = (carCentre + sign * s.length * 0.25) * scale
      out.push({ position: [g.x + fx * along, g.y + fy * along, wz], level })
    }
  }

  if (out.length === 0) {
    out.push({ position: [g.x, g.y, wz], level: 0.40 })
  }
  return out
}

/**
 * World 3D positions of every individual door on the open bank(s) of a consist.
 * `doorSides` bitmask: bit 0 = +Y local side, bit 1 = -Y local side.
 */
export function trainDoorPositions(g: TrainAudioGeometry): AudioPoint[] {
  const sides = g.doorSides ?? 0
  if (sides === 0) return []
  const s = STOCK[g.stock]
  const scale = g.modelScale || 1
  const halfW = s.width * 0.5 * scale
  const fx = Math.cos(g.yaw)
  const fy = Math.sin(g.yaw)
  const nx = -fy
  const ny = fx
  const wz = g.z + 1.15 * scale
  const offsets = passengerDoorCentres({ stock: g.stock, cars: g.cars, modelScale: scale })
  const out: AudioPoint[] = []

  for (let i = 0; i < offsets.length; i++) {
    const along = offsets[i]
    const cx = g.x + fx * along
    const cy = g.y + fy * along
    if ((sides & 1) !== 0) out.push([cx + nx * halfW, cy + ny * halfW, wz])
    if ((sides & 2) !== 0) out.push([cx - nx * halfW, cy - ny * halfW, wz])
  }
  return out
}

/**
 * World 3D positions of platform PA speakers distributed every ~12 m along
 * the open platform side(s) of a berthed consist (ceiling height `z + 2.8 m`).
 */
export function trainBroadcastPositions(g: TrainAudioGeometry): AudioPoint[] {
  const sides = g.doorSides ?? 0
  const s = STOCK[g.stock]
  const scale = g.modelScale || 1
  const totalLen = s.length * g.cars * scale
  const count = Math.max(1, Math.round(totalLen / 12))
  const halfW = (s.width * 0.5 + 1.2) * scale
  const fx = Math.cos(g.yaw)
  const fy = Math.sin(g.yaw)
  const nx = -fy
  const ny = fx
  const wz = g.z + 2.8 * scale
  const out: AudioPoint[] = []

  for (let i = 0; i < count; i++) {
    const frac = count === 1 ? 0 : (i / (count - 1)) - 0.5
    const along = frac * Math.max(0, totalLen - 6)
    const cx = g.x + fx * along
    const cy = g.y + fy * along
    if (sides === 0) {
      out.push([cx, cy, wz])
    } else {
      if ((sides & 1) !== 0) out.push([cx + nx * halfW, cy + ny * halfW, wz])
      if ((sides & 2) !== 0) out.push([cx - nx * halfW, cy - ny * halfW, wz])
    }
  }
  return out
}
