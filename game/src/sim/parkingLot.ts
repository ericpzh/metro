import { msg } from './i18n.ts'
import { sizeScaleLabel } from './scaleLabels.ts'
import { BIKE_PARKING_STALL_PITCH } from './constants.ts'
import type { Module } from './types.ts'
import type { ParkedVariant } from './parkedVehicles.ts'
import { axisAddress, axisDegrees, moduleAxisDegrees, orientedModuleAnchor } from './blockAxis.ts'
import { roadFrame, roadRoundCoord, type RoadFrame } from './roads.ts'
import { roadEndpoints } from './roadDocument.ts'
import { angledCells, rotateLocal } from './track.ts'

/** Raised asphalt deck height in metres (matches RoadModel's 25 mm deck cleanly). */
export const PARKING_LOT_HEIGHT = 0.024

/** Parking gate (`parking-gate`) widths matching 1-lane (3 m), standard (4 m), and 2-lane entry/exit (6 m) roads/aisles. */
export const PARKING_GATE_WIDTHS = [3, 4, 6] as const
export type ParkingGateWidth = typeof PARKING_GATE_WIDTHS[number]
export const DEFAULT_PARKING_GATE_WIDTH: ParkingGateWidth = 4
export const PARKING_GATE_WIDTH = DEFAULT_PARKING_GATE_WIDTH
export const PARKING_GATE_DEPTH = 1
export const PARKING_GATE_HEIGHT_CLOSED = 1.55
export const PARKING_GATE_HEIGHT_OPEN = 3.85

export function parkingGateWidth(value?: number): ParkingGateWidth {
  return value === 3 || value === 4 || value === 6 ? value : DEFAULT_PARKING_GATE_WIDTH
}

export function nextParkingGateWidth(current: number): ParkingGateWidth {
  const idx = PARKING_GATE_WIDTHS.indexOf(parkingGateWidth(current))
  return PARKING_GATE_WIDTHS[(idx + 1) % PARKING_GATE_WIDTHS.length]!
}

export function parkingGateWidthLabel(width: number): string {
  const idx = Math.max(0, PARKING_GATE_WIDTHS.indexOf(parkingGateWidth(width)))
  return sizeScaleLabel('width', idx, PARKING_GATE_WIDTHS.length)
}

export const PARKING_ARRANGEMENTS = ['perpendicular', 'parallel', 'angled', 'bike', 'plain'] as const
export type ParkingArrangement = typeof PARKING_ARRANGEMENTS[number]
export const DEFAULT_PARKING_ARRANGEMENT: ParkingArrangement = 'perpendicular'

export interface ParkingArrangementSpec {
  readonly label: string
  readonly defaultW: number
  readonly defaultD: number
  readonly minW: number
  readonly minD: number
  readonly supportsLines: boolean
}

export const PARKING_ARRANGEMENT_SPECS: Record<ParkingArrangement, ParkingArrangementSpec> = {
  perpendicular: { label: msg('parking_perpendicular'), defaultW: 3, defaultD: 5, minW: 3, minD: 5, supportsLines: true },
  parallel: { label: msg('parking_parallel'), defaultW: 6, defaultD: 3, minW: 6, minD: 3, supportsLines: true },
  angled: { label: msg('parking_angled'), defaultW: 5, defaultD: 5, minW: 5, minD: 5, supportsLines: true },
  bike: { label: msg('parking_bike'), defaultW: 3, defaultD: 2, minW: 3, minD: 2, supportsLines: true },
  plain: { label: msg('parking_plain'), defaultW: 1, defaultD: 1, minW: 1, minD: 1, supportsLines: false },
}

export const PARKING_VEHICLE_DENSITIES = ['none', 'sparse', 'medium', 'dense'] as const
export type ParkingVehicleDensity = typeof PARKING_VEHICLE_DENSITIES[number]
export const DEFAULT_PARKING_VEHICLE_DENSITY: ParkingVehicleDensity = 'medium'

export const PARKING_VEHICLE_DENSITY_SPECS: Record<ParkingVehicleDensity, { readonly label: string; readonly fillRate: number }> = {
  none: { label: msg('parking_vehicles_none'), fillRate: 0 },
  sparse: { label: msg('parking_vehicles_sparse'), fillRate: 0.35 },
  medium: { label: msg('parking_vehicles_medium'), fillRate: 0.65 },
  dense: { label: msg('parking_vehicles_dense'), fillRate: 0.9 },
}

export function parkingArrangement(value?: string): ParkingArrangement {
  return value && Object.hasOwn(PARKING_ARRANGEMENT_SPECS, value) ? (value as ParkingArrangement) : DEFAULT_PARKING_ARRANGEMENT
}

export function parkingArrangementSpec(value?: string): ParkingArrangementSpec {
  return PARKING_ARRANGEMENT_SPECS[parkingArrangement(value)]
}

export function parkingLotPaletteId(arrangement?: string): string {
  return `parking-lot-${parkingArrangement(arrangement)}`
}

export function parkingArrangementFromPaletteId(id: string): ParkingArrangement {
  return id.startsWith('parking-lot-') ? parkingArrangement(id.slice('parking-lot-'.length)) : DEFAULT_PARKING_ARRANGEMENT
}

export function isParkingLotType(id: string): boolean {
  return id === 'parking-lot' || (id.startsWith('parking-lot-') && Object.hasOwn(PARKING_ARRANGEMENT_SPECS, id.slice('parking-lot-'.length)))
}

export function isParkingGateType(id: string): boolean {
  return id === 'parking-gate'
}

export function parkingVehicleDensity(value?: string): ParkingVehicleDensity {
  return value === 'none' || value === 'sparse' || value === 'medium' || value === 'dense' ? value : DEFAULT_PARKING_VEHICLE_DENSITY
}

export function nextParkingVehicleDensity(current: ParkingVehicleDensity): ParkingVehicleDensity {
  const idx = PARKING_VEHICLE_DENSITIES.indexOf(parkingVehicleDensity(current))
  return PARKING_VEHICLE_DENSITIES[(idx + 1) % PARKING_VEHICLE_DENSITIES.length]
}

export function parkingVehicleDensityLabel(density: ParkingVehicleDensity): string {
  return PARKING_VEHICLE_DENSITY_SPECS[parkingVehicleDensity(density)].label
}

export function parkingLotLinesEnabled(cfg?: { arrangement?: string; lines?: boolean }): boolean {
  const arr = parkingArrangement(cfg?.arrangement)
  if (!PARKING_ARRANGEMENT_SPECS[arr].supportsLines) return false
  return cfg?.lines !== false
}

export function parkingGateHeight(open?: boolean): number {
  return open ? PARKING_GATE_HEIGHT_OPEN : PARKING_GATE_HEIGHT_CLOSED
}

/** Weighted passenger car pool (20 entries) for car stalls and roadside parking bays (zero buses/trucks). */
export const PARKING_CAR_POOL: readonly ParkedVariant[] = [
  'sedan', 'sedan', 'sedan', 'sedan-red', 'sedan-red',
  'suv', 'suv', 'suv', 'suv-blue', 'suv-blue',
  'mpv', 'mpv', 'mpv-black',
  'taxi', 'taxi', 'taxi-yellow',
  'offroad', 'offroad-green',
  'minivan', 'minivan-blue',
]

/** Weighted unoccupied two-wheeler pool (10 entries) for bike/moped parking bays (never `-rider`). */
export const PARKING_BIKE_POOL: readonly ParkedVariant[] = [
  'moped', 'moped', 'moped', 'moped-yellow', 'moped-yellow',
  'bicycle', 'bicycle', 'bicycle', 'bicycle-red', 'bicycle-red',
]

/** Deterministic 32-bit unsigned mix; identical in JS `Math.imul` and C# `uint`. */
export function parkingHash(a: number, b: number, c: number, seed: number, salt = 0): number {
  let h = (seed | 0) ^ Math.imul(salt | 0, 0x9e3779b1)
  h = Math.imul(h ^ (a | 0), 0x85ebca6b)
  h = Math.imul(h ^ (b | 0), 0xc2b2ae35)
  h = Math.imul(h ^ (c | 0), 0x27d4eb2d)
  h ^= h >>> 15
  h = Math.imul(h, 0x2c1b3c6d)
  h ^= h >>> 12
  h = Math.imul(h, 0x297a2d39)
  h ^= h >>> 15
  return h >>> 0
}

function hashFloat(h: number): number {
  return (h >>> 8) / 16777216
}

export interface ParkingLine {
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
  readonly width: number
}

export interface ParkingWheelStop {
  readonly cx: number
  readonly cy: number
  readonly angleDeg: number
  readonly length: number
}

export interface ParkingArrow {
  readonly cx: number
  readonly cy: number
  readonly angleDeg: number
  readonly length: number
}

export interface ParkingAisle {
  readonly u0: number
  readonly v0: number
  readonly u1: number
  readonly v1: number
}

export interface ParkingStall {
  readonly cx: number
  readonly cy: number
  readonly length: number
  readonly width: number
  /** Orientation in degrees relative to lot local +X (car length runs along this angle). */
  readonly angleDeg: number
  readonly kind: 'car' | 'bike'
  /** Natural default heading direction along `angleDeg` (+1 or -1). */
  readonly facingSign: 1 | -1
}

export interface ParkingLotPlan {
  readonly w: number
  readonly d: number
  readonly arrangement: ParkingArrangement
  readonly lines: boolean
  readonly stalls: ParkingStall[]
  readonly whiteLines: ParkingLine[]
  readonly yellowLines: ParkingLine[]
  readonly wheelStops: ParkingWheelStop[]
  readonly arrows: ParkingArrow[]
  readonly aisles: ParkingAisle[]
}

interface RowBand {
  readonly kind: 'row' | 'aisle'
  readonly v0: number
  readonly v1: number
  /** For rows: +1 means open to +v (rear at v0), -1 means open to -v (rear at v1). */
  readonly openDir: 1 | -1
}

/**
 * Partition depth `d` into realistic alternating parking rows and driving aisles.
 * Produces single rows, back-to-back island pairs, single-loaded aisle bays,
 * and repeating double-loaded bays (`row + aisle + row`).
 */
function packRowBands(d: number, rowDepth: number, aisleDepth: number): RowBand[] {
  const bands: RowBand[] = []
  if (d < rowDepth) return bands
  if (d < rowDepth * 2) {
    bands.push({ kind: 'row', v0: 0, v1: rowDepth, openDir: 1 })
    if (d - rowDepth >= aisleDepth) {
      bands.push({ kind: 'aisle', v0: rowDepth, v1: rowDepth + aisleDepth, openDir: 1 })
    } else if (aisleDepth >= 4 && d - rowDepth >= 4) {
      // Compact 4 m even-width aisle (e.g. perpendicular D = 9 -> 5 m stalls + 4 m aisle).
      bands.push({ kind: 'aisle', v0: rowDepth, v1: rowDepth + 4, openDir: 1 })
    }
    return bands
  }
  if (d < rowDepth + aisleDepth) {
    // Classic back-to-back double-row island strip (e.g. 10 m perpendicular, 6 m parallel).
    bands.push({ kind: 'row', v0: 0, v1: rowDepth, openDir: -1 })
    bands.push({ kind: 'row', v0: rowDepth, v1: rowDepth * 2, openDir: 1 })
    return bands
  }
  if (d < rowDepth * 2 + aisleDepth) {
    // Single-loaded row + exact `aisleDepth` driving aisle so aisles stay on whole grid tiles.
    bands.push({ kind: 'row', v0: 0, v1: rowDepth, openDir: 1 })
    bands.push({ kind: 'aisle', v0: rowDepth, v1: rowDepth + aisleDepth, openDir: 1 })
    return bands
  }

  let v = 0
  let first = true
  while (v < d) {
    const rem = d - v
    if (first) {
      // First double-loaded bay: row(open +v) + aisle + row(open -v).
      bands.push({ kind: 'row', v0: v, v1: v + rowDepth, openDir: 1 })
      v += rowDepth
      bands.push({ kind: 'aisle', v0: v, v1: v + aisleDepth, openDir: 1 })
      v += aisleDepth
      bands.push({ kind: 'row', v0: v, v1: v + rowDepth, openDir: -1 })
      v += rowDepth
      first = false
    } else if (rem >= rowDepth * 2 + aisleDepth) {
      // Subsequent bay shares a back-to-back spine with the previous row.
      bands.push({ kind: 'row', v0: v, v1: v + rowDepth, openDir: 1 })
      v += rowDepth
      bands.push({ kind: 'aisle', v0: v, v1: v + aisleDepth, openDir: 1 })
      v += aisleDepth
      bands.push({ kind: 'row', v0: v, v1: v + rowDepth, openDir: -1 })
      v += rowDepth
    } else if (rem >= rowDepth + aisleDepth) {
      bands.push({ kind: 'row', v0: v, v1: v + rowDepth, openDir: 1 })
      v += rowDepth
      bands.push({ kind: 'aisle', v0: v, v1: v + aisleDepth, openDir: 1 })
      v += aisleDepth
    } else if (rem >= rowDepth) {
      bands.push({ kind: 'row', v0: v, v1: v + rowDepth, openDir: 1 })
      v += rowDepth
    } else {
      break
    }
  }
  return bands
}

/** Integer grid offset keeping every stall and driving aisle strictly on whole tile boundaries. */
function gridBandOffset(total: number, used: number, flushHighEdge = false): number {
  const rem = Math.max(0, total - used)
  return flushHighEdge && rem === 1 ? 1 : Math.floor(rem / 2)
}

function addDashedLine(
  target: ParkingLine[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  dash: number,
  gap: number,
): void {
  const dx = x1 - x0
  const dy = y1 - y0
  const total = Math.hypot(dx, dy)
  if (total < 0.2) return
  const ux = dx / total
  const uy = dy / total
  const step = dash + gap
  for (let t = 0.5; t < total - 0.5; t += step) {
    const t1 = Math.min(total - 0.5, t + dash)
    if (t1 - t < 0.25) break
    target.push({ x0: x0 + ux * t, y0: y0 + uy * t, x1: x0 + ux * t1, y1: y0 + uy * t1, width })
  }
}

function addAisleDetails(
  aisle: ParkingAisle,
  lines: boolean,
  twoWay: boolean,
  yellowLines: ParkingLine[],
  arrows: ParkingArrow[],
  aisles: ParkingAisle[],
): void {
  aisles.push(aisle)
  if (!lines) return
  const len = aisle.u1 - aisle.u0
  const width = aisle.v1 - aisle.v0
  const midV = (aisle.v0 + aisle.v1) * 0.5
  if (twoWay && width >= 5.5 && len >= 4) {
    addDashedLine(yellowLines, aisle.u0 + 0.5, midV, aisle.u1 - 0.5, midV, 0.12, 1.8, 1.8)
    const count = Math.max(1, Math.floor(len / 9))
    for (let i = 0; i < count; i++) {
      const cx = aisle.u0 + ((i + 0.5) / count) * len
      arrows.push({ cx, cy: aisle.v0 + width * 0.28, angleDeg: 0, length: 2.2 })
      arrows.push({ cx, cy: aisle.v0 + width * 0.72, angleDeg: 180, length: 2.2 })
    }
  } else if (width >= 2.8 && len >= 4) {
    const count = Math.max(1, Math.floor(len / 8))
    for (let i = 0; i < count; i++) {
      const cx = aisle.u0 + ((i + 0.5) / count) * len
      arrows.push({ cx, cy: midV, angleDeg: 0, length: 2.0 })
    }
  }
}

/**
 * Deterministically compute realistic parking stalls, painted markings, wheel
 * stops, and driving aisles for a `w × d` metre lot in local `(u, v)` space
 * (`u ∈ [0, w]`, `v ∈ [0, d]`).
 */
export function planParkingLot(
  w: number,
  d: number,
  arrangement: ParkingArrangement,
  lines: boolean,
): ParkingLotPlan {
  const arr = parkingArrangement(arrangement)
  const drawLines = lines && PARKING_ARRANGEMENT_SPECS[arr].supportsLines
  const stalls: ParkingStall[] = []
  const whiteLines: ParkingLine[] = []
  const yellowLines: ParkingLine[] = []
  const wheelStops: ParkingWheelStop[] = []
  const arrows: ParkingArrow[] = []
  const aisles: ParkingAisle[] = []

  const W = Math.max(1, Math.round(w))
  const D = Math.max(1, Math.round(d))
  const STRIPE = 0.13

  if (arr === 'perpendicular' || arr === 'plain') {
    const stallW = 3
    const stallD = 5
    const aisleD = 6
    const cols = Math.floor(W / stallW)
    const uOff = Math.floor((W - cols * stallW) / 2)
    const bands = packRowBands(D, stallD, aisleD)
    const vUsed = bands.length ? bands[bands.length - 1]!.v1 : 0
    const vOff = gridBandOffset(D, vUsed, bands.length > 0 && bands[bands.length - 1]!.kind === 'aisle')

    if (cols > 0) {
      for (const band of bands) {
        const v0 = vOff + band.v0
        const v1 = vOff + band.v1
        if (band.kind === 'aisle') {
          addAisleDetails({ u0: 0, v0, u1: W, v1 }, drawLines, true, yellowLines, arrows, aisles)
          continue
        }
        const rowU0 = uOff
        const rowU1 = uOff + cols * stallW
        const vRear = band.openDir === 1 ? v0 + 0.08 : v1 - 0.08
        if (drawLines) {
          whiteLines.push({ x0: rowU0, y0: vRear, x1: rowU1, y1: vRear, width: STRIPE })
          for (let c = 0; c <= cols; c++) {
            const x = rowU0 + c * stallW
            whiteLines.push({ x0: x, y0: v0 + 0.08, x1: x, y1: v1 - 0.08, width: STRIPE })
          }
        }
        for (let c = 0; c < cols; c++) {
          const cx = rowU0 + (c + 0.5) * stallW
          const cy = (v0 + v1) * 0.5
          stalls.push({ cx, cy, length: 5, width: 2, angleDeg: 90, kind: 'car', facingSign: band.openDir })
          if (drawLines) {
            const stopY = band.openDir === 1 ? v0 + 0.88 : v1 - 0.88
            wheelStops.push({ cx, cy: stopY, angleDeg: 0, length: 1.75 })
          }
        }
      }
    }
  } else if (arr === 'parallel') {
    const stallL = 6
    const stallD = 3
    // 3 m one-way aisle matches ROAD_LANE_WIDTH (3 m) & 3 m single-lane parking gate.
    const aisleD = 3
    const cols = Math.floor(W / stallL)
    const uOff = Math.floor((W - cols * stallL) / 2)
    const bands = packRowBands(D, stallD, aisleD)
    const vUsed = bands.length ? bands[bands.length - 1]!.v1 : 0
    const vOff = gridBandOffset(D, vUsed, bands.length > 0 && bands[bands.length - 1]!.kind === 'aisle')

    if (cols > 0) {
      for (const band of bands) {
        const v0 = vOff + band.v0
        const v1 = vOff + band.v1
        if (band.kind === 'aisle') {
          addAisleDetails({ u0: 0, v0, u1: W, v1 }, drawLines, false, yellowLines, arrows, aisles)
          continue
        }
        const rowU0 = uOff
        const rowU1 = uOff + cols * stallL
        const vRear = band.openDir === 1 ? v0 + 0.08 : v1 - 0.08
        const vFront = band.openDir === 1 ? v1 - 0.08 : v0 + 0.08
        const tickDir = band.openDir === 1 ? -1 : 1
        if (drawLines) {
          // Solid rear curb-side boundary line.
          whiteLines.push({ x0: rowU0, y0: vRear, x1: rowU1, y1: vRear, width: STRIPE })
          for (let c = 0; c <= cols; c++) {
            const x = rowU0 + c * stallL
            // Transverse bay divider.
            whiteLines.push({ x0: x, y0: v0 + 0.08, x1: x, y1: v1 - 0.08, width: STRIPE })
            // Classic T/L corner ticks along the open aisle edge (0.9 m inward).
            if (c < cols) {
              whiteLines.push({ x0: x, y0: vFront, x1: x + 0.9, y1: vFront, width: STRIPE })
            }
            if (c > 0) {
              whiteLines.push({ x0: x - 0.9, y0: vFront, x1: x, y1: vFront, width: STRIPE })
            }
          }
          // Subtle corner return ticks on the outer edges.
          whiteLines.push({ x0: rowU0, y0: vFront, x1: rowU0, y1: vFront + tickDir * 0.5, width: STRIPE })
          whiteLines.push({ x0: rowU1, y0: vFront, x1: rowU1, y1: vFront + tickDir * 0.5, width: STRIPE })
        }
        for (let c = 0; c < cols; c++) {
          const cx = rowU0 + (c + 0.5) * stallL
          const cy = (v0 + v1) * 0.5
          stalls.push({ cx, cy, length: 5, width: 2, angleDeg: 0, kind: 'car', facingSign: 1 })
        }
      }
    }
  } else if (arr === 'angled') {
    // 45° echelon parking: 5 m × 2 m car rotated 45° spans 4.95 m × 4.95 m.
    // Pitch along aisle = 4 m (perpendicular bay width = 4 * sin(45°) = 2.828 m, 0.83 m door gap).
    const pitch = 4
    const stallSpanU = 5
    const stallD = 5
    const aisleD = 4
    const cols = W >= stallSpanU ? Math.floor((W - stallSpanU) / pitch) + 1 : 0
    const rowLen = cols > 0 ? stallSpanU + (cols - 1) * pitch : 0
    const uOff = Math.floor((W - rowLen) / 2)
    const bands = packRowBands(D, stallD, aisleD)
    const vUsed = bands.length ? bands[bands.length - 1]!.v1 : 0
    const vOff = gridBandOffset(D, vUsed, bands.length > 0 && bands[bands.length - 1]!.kind === 'aisle')

    if (cols > 0) {
      for (const band of bands) {
        const v0 = vOff + band.v0
        const v1 = vOff + band.v1
        if (band.kind === 'aisle') {
          addAisleDetails({ u0: 0, v0, u1: W, v1 }, drawLines, false, yellowLines, arrows, aisles)
          continue
        }
        // Bottom row (open +v) angles +45° (rear at bottom-left, open at top-right).
        // Top row (open -v) angles 135° (rear at top-left, open at bottom-right) so both
        // sides pull smoothly off a +u one-way aisle in herringbone/echelon fashion.
        const angleDeg = band.openDir === 1 ? 45 : 135
        const rad = (angleDeg * Math.PI) / 180
        const fx = Math.cos(rad)
        const fy = Math.sin(rad)
        const halfLen = 2.38

        if (drawLines) {
          const vRear = band.openDir === 1 ? v0 + 0.08 : v1 - 0.08
          const uMin = Math.max(0.08, uOff + 0.08)
          const uMax = Math.min(W - 0.08, uOff + rowLen - 0.08)
          const vMin = v0 + 0.08
          const vMax = v1 - 0.08
          whiteLines.push({ x0: uMin, y0: vRear, x1: uMax, y1: vRear, width: STRIPE })
          for (let c = 0; c <= cols; c++) {
            const baseX = uOff + 0.5 + c * pitch
            const baseY = (v0 + v1) * 0.5
            // Exact parametric clipping keeps every diagonal stripe strictly at 45° / 135°.
            const tx0 = (uMin - baseX) / fx
            const tx1 = (uMax - baseX) / fx
            const ty0 = (vMin - baseY) / fy
            const ty1 = (vMax - baseY) / fy
            const tLo = Math.max(-halfLen, Math.min(tx0, tx1), Math.min(ty0, ty1))
            const tHi = Math.min(halfLen, Math.max(tx0, tx1), Math.max(ty0, ty1))
            if (tHi - tLo > 0.5) {
              whiteLines.push({
                x0: baseX + fx * tLo,
                y0: baseY + fy * tLo,
                x1: baseX + fx * tHi,
                y1: baseY + fy * tHi,
                width: STRIPE,
              })
            }
          }
        }

        for (let c = 0; c < cols; c++) {
          const cx = uOff + 2.5 + c * pitch
          const cy = (v0 + v1) * 0.5
          stalls.push({ cx, cy, length: 5, width: 2, angleDeg, kind: 'car', facingSign: band.openDir })
          if (drawLines) {
            // Wheel stop perpendicular to the 45° stall axis, 1.55 m toward the rear end.
            const rearT = -1.55
            wheelStops.push({
              cx: cx + fx * rearT,
              cy: cy + fy * rearT,
              angleDeg: angleDeg + 90,
              length: 1.65,
            })
          }
        }
      }
    }
  } else if (arr === 'bike') {
    // Chinese metro-exit non-motorized vehicle parking zone (非机动车停放区):
    // tight 0.85 m-pitched × 2 m deep two-wheeler slots inside clean framed bays.
    const stallPitch = BIKE_PARKING_STALL_PITCH
    const stallD = 2
    const aisleD = 2
    const cols = Math.max(1, Math.floor((W - 0.16) / stallPitch))
    const usedW = cols * stallPitch
    const uOff = (W - usedW) * 0.5
    const bands = packRowBands(D, stallD, aisleD)
    const vUsed = bands.length ? bands[bands.length - 1]!.v1 : 0
    const vOff = gridBandOffset(D, vUsed, bands.length > 0 && bands[bands.length - 1]!.kind === 'aisle')

    if (cols > 0) {
      for (const band of bands) {
        const v0 = vOff + band.v0
        const v1 = vOff + band.v1
        if (band.kind === 'aisle') {
          aisles.push({ u0: 0, v0, u1: W, v1 })
          continue
        }
        const rowU0 = 0.08
        const rowU1 = W - 0.08
        if (drawLines) {
          // Crisp rectangular box outline around each non-motorized parking strip.
          whiteLines.push({ x0: rowU0, y0: v0 + 0.08, x1: rowU1, y1: v0 + 0.08, width: 0.11 })
          whiteLines.push({ x0: rowU0, y0: v1 - 0.08, x1: rowU1, y1: v1 - 0.08, width: 0.11 })
          whiteLines.push({ x0: rowU0, y0: v0 + 0.08, x1: rowU0, y1: v1 - 0.08, width: 0.11 })
          whiteLines.push({ x0: rowU1, y0: v0 + 0.08, x1: rowU1, y1: v1 - 0.08, width: 0.11 })
          // Inner bay dividers every 3 m + subtle yellow front alignment line.
          for (let c = 3; c < W - 0.5; c += 3) {
            whiteLines.push({ x0: c, y0: v0 + 0.12, x1: c, y1: v1 - 0.12, width: 0.09 })
          }
          const accentY = band.openDir === 1 ? v0 + 0.24 : v1 - 0.24
          yellowLines.push({ x0: rowU0 + 0.12, y0: accentY, x1: rowU1 - 0.12, y1: accentY, width: 0.08 })
        }
        for (let c = 0; c < cols; c++) {
          const cx = uOff + (c + 0.5) * stallPitch
          const cy = (v0 + v1) * 0.5
          stalls.push({ cx, cy, length: 2, width: stallPitch, angleDeg: 90, kind: 'bike', facingSign: band.openDir })
        }
      }
    }
  }

  return { w: W, d: D, arrangement: arr, lines: drawLines, stalls, whiteLines, yellowLines, wheelStops, arrows, aisles }
}

/** Footprint cells covered by a `parking-lot` module. */
export function parkingLotCells(m: Pick<Module, 'x' | 'y' | 'rot' | 'axis' | 'railOffset'> & { w?: number; d?: number }): Array<[number, number]> {
  const w = Math.max(1, m.w ?? 1)
  const d = Math.max(1, m.d ?? 1)
  if (m.axis) {
    const out: Array<[number, number]> = []
    angledCells({ x: m.x, y: m.y, rot: (m.rot ?? 0) + (m.axis ?? 0) / 90, railOffset: m.railOffset }, w, d, (x, y) => out.push([x, y]))
    return out.length ? out : [[m.x, m.y]]
  }
  const out: Array<[number, number]> = []
  for (let dx = 0; dx < w; dx++) {
    for (let dy = 0; dy < d; dy++) {
      const [rx, ry] = rotateLocal(m.rot ?? 0, dx, dy)
      out.push([m.x + rx, m.y + ry])
    }
  }
  return out
}

/**
 * Convert a lot-local `(u, v)` point (`u ∈ [0, w]`, `v ∈ [0, d]`) to world XY.
 * Matches `placeLocal` + `buildModule` (`axis` + `railOffset`) verbatim.
 */
export function parkingLotWorldPoint(
  lot: Pick<Module, 'x' | 'y' | 'rot' | 'axis' | 'railOffset'>,
  u: number,
  v: number,
): [number, number] {
  const lx = u - 0.5
  const ly = v - 0.5
  const yawRad = (((lot.rot ?? 0) * 90 + (lot.axis ?? 0)) * Math.PI) / 180
  const c = Math.cos(yawRad)
  const s = Math.sin(yawRad)
  const ox = lot.railOffset?.[0] ?? 0
  const oy = lot.railOffset?.[1] ?? 0
  return [
    lot.x + 0.5 + ox + lx * c - ly * s,
    lot.y + 0.5 + oy + lx * s + ly * c,
  ]
}

/**
 * Build a `parked-vehicle` module whose world OBB centre sits at `(worldCx, worldCy)`
 * with total yaw `totalYawDeg` (CCW degrees from +X). Exact in both Web and Unity.
 */
export function createCentredParkedVehicle(
  id: string,
  variant: ParkedVariant,
  w: number,
  d: number,
  z: number,
  worldCx: number,
  worldCy: number,
  totalYawDeg: number,
): Extract<Module, { type: 'parked-vehicle' }> {
  const normDeg = ((Math.round(totalYawDeg) % 360) + 360) % 360
  const rot = Math.floor(normDeg / 90) % 4
  const axis = axisDegrees(normDeg % 90)
  const yawRad = (normDeg * Math.PI) / 180
  const c = Math.cos(yawRad)
  const s = Math.sin(yawRad)
  const halfW = (w - 1) * 0.5
  const halfD = (d - 1) * 0.5
  const pivotX = worldCx - (halfW * c - halfD * s)
  const pivotY = worldCy - (halfW * s + halfD * c)
  const x = Math.floor(pivotX)
  const y = Math.floor(pivotY)
  const rx = pivotX - (x + 0.5)
  const ry = pivotY - (y + 0.5)
  const hasOffset = Math.abs(rx) > 1e-6 || Math.abs(ry) > 1e-6
  return {
    id,
    type: 'parked-vehicle',
    x,
    y,
    z,
    w,
    d,
    rot,
    ...(axis ? { axis } : {}),
    ...(hasOffset ? { railOffset: [rx, ry] as [number, number] } : {}),
    cfg: { variant },
  }
}

/**
 * Deterministically populate a `parking-lot` module with randomly selected
 * `parked-vehicle` modules matching `density` (`none` / `sparse` / `medium` / `dense`)
 * and `seed`. Each vehicle is centred inside its stall with realistic heading
 * variation and exact 45°/custom-axis alignment.
 */
export function planParkingLotVehicles(
  lot: Extract<Module, { type: 'parking-lot' }>,
  density: ParkingVehicleDensity,
  seed: number,
  nextId: (index: number) => string,
): Array<Extract<Module, { type: 'parked-vehicle' }>> {
  const spec = PARKING_VEHICLE_DENSITY_SPECS[parkingVehicleDensity(density)]
  if (spec.fillRate <= 0) return []
  const plan = planParkingLot(lot.w, lot.d, lot.cfg.arrangement, parkingLotLinesEnabled(lot.cfg))
  if (!plan.stalls.length) return []

  const lotYawDeg = (lot.rot ?? 0) * 90 + (lot.axis ?? 0)
  const out: Array<Extract<Module, { type: 'parked-vehicle' }>> = []
  let serial = 0
  for (let i = 0; i < plan.stalls.length; i++) {
    const stall = plan.stalls[i]!
    const occupyRoll = hashFloat(parkingHash(lot.x + i * 17, lot.y + i * 31, lot.z, seed, 1))
    // On a single-stall click with density > none, always populate at least once when medium/dense
    // so the player immediately sees a live preview of vehicle generation.
    const occupied = plan.stalls.length === 1 && spec.fillRate >= 0.6
      ? true
      : occupyRoll < spec.fillRate
    if (!occupied) continue

    const pool = stall.kind === 'bike' ? PARKING_BIKE_POOL : PARKING_CAR_POOL
    const variantIdx = parkingHash(lot.x + i * 13, lot.y + i * 29, lot.z, seed, 2) % pool.length
    const variant = pool[variantIdx]!
    const vw = stall.kind === 'bike' ? 2 : 5
    const vd = stall.kind === 'bike' ? 1 : 2

    // Realistic heading: perpendicular bays ~72% backed-in, angled bays follow echelon entry,
    // parallel bays follow aisle flow with occasional reverse park.
    const flipRoll = hashFloat(parkingHash(lot.x + i * 7, lot.y + i * 41, lot.z, seed, 3))
    let headingDeg = stall.angleDeg
    if (plan.arrangement === 'perpendicular' || plan.arrangement === 'plain') {
      const backedIn = flipRoll < 0.72
      headingDeg = stall.angleDeg + ((stall.facingSign === 1) === backedIn ? 0 : 180)
    } else if (plan.arrangement === 'angled') {
      // Cars pull forward into 45° bays (facing away from aisle) or occasionally back in.
      const noseIn = flipRoll < 0.85
      headingDeg = stall.angleDeg + (noseIn ? 180 : 0)
    } else if (plan.arrangement === 'bike') {
      headingDeg = stall.angleDeg + (flipRoll < 0.65 ? 0 : 180)
    } else {
      headingDeg = stall.angleDeg + (flipRoll < 0.85 ? 0 : 180)
    }

    const [wx, wy] = parkingLotWorldPoint(lot, stall.cx, stall.cy)
    out.push(createCentredParkedVehicle(nextId(serial++), variant, vw, vd, lot.z, wx, wy, lotYawDeg + headingDeg))
  }
  return out
}

/**
 * Construct a `parking-lot` module from a dragged rectangle `[anchor..target]`
 * in the active `buildAxis` grid, respecting the player's `rot` orientation
 * (swapping `w`/`d` for odd quarter-turns so `R` flips stall rows vs aisles!).
 */
export function parkingLotFromDrag(
  anchor: readonly [number, number, number],
  target: readonly [number, number, number],
  rot: number,
  arrangement: ParkingArrangement,
  lines: boolean,
  id: string,
  axis = 0,
): Extract<Module, { type: 'parking-lot' }> {
  const z = anchor[2]
  const a = axis ? axisAddress(axis, [anchor[0], anchor[1], z], true) : anchor
  const b = axis ? axisAddress(axis, [target[0], target[1], z], true) : target
  const minU = Math.min(a[0], b[0])
  const maxU = Math.max(a[0], b[0])
  const minV = Math.min(a[1], b[1])
  const maxV = Math.max(a[1], b[1])
  const spanU = maxU - minU + 1
  const spanV = maxV - minV + 1
  const r = ((rot % 4) + 4) % 4

  // Place the module anchor at the corner corresponding to `rot` so its rotated
  // footprint `[0..w-1] × [0..d-1]` covers `[minU..maxU] × [minV..maxV]` exactly.
  let cornerU = minU
  let cornerV = minV
  let w = spanU
  let d = spanV
  if (r === 1) {
    cornerU = maxU
    cornerV = minV
    w = spanV
    d = spanU
  } else if (r === 2) {
    cornerU = maxU
    cornerV = maxV
    w = spanU
    d = spanV
  } else if (r === 3) {
    cornerU = minU
    cornerV = maxV
    w = spanV
    d = spanU
  }

  const [wx, wy] = axis ? axisAddress(axis, [cornerU, cornerV, z]) : [cornerU, cornerV]
  const loc = axis ? orientedModuleAnchor(wx, wy, axis) : { x: wx, y: wy }
  const arr = parkingArrangement(arrangement)
  const useLines = lines && PARKING_ARRANGEMENT_SPECS[arr].supportsLines
  return {
    id,
    type: 'parking-lot',
    ...loc,
    z,
    w,
    d,
    rot: r,
    cfg: {
      arrangement: arr,
      ...(useLines ? {} : { lines: false }),
    },
  }
}

/** World XY AABB of a `parking-lot` or `parking-gate` module (including `rot`, `axis`, and `railOffset`). */
export function parkingModuleWorldBounds(
  m: Pick<Module, 'x' | 'y' | 'rot' | 'axis' | 'railOffset'> & { w?: number; d?: number },
): { x0: number; y0: number; x1: number; y1: number } {
  const w = Math.max(1, m.w ?? 1)
  const d = Math.max(1, m.d ?? 1)
  const p0 = parkingLotWorldPoint(m, 0, 0)
  const p1 = parkingLotWorldPoint(m, w, 0)
  const p2 = parkingLotWorldPoint(m, w, d)
  const p3 = parkingLotWorldPoint(m, 0, d)
  return {
    x0: Math.min(p0[0], p1[0], p2[0], p3[0]),
    x1: Math.max(p0[0], p1[0], p2[0], p3[0]),
    y0: Math.min(p0[1], p1[1], p2[1], p3[1]),
    y1: Math.max(p0[1], p1[1], p2[1], p3[1]),
  }
}

/**
 * Along-road `[lo, hi]` intervals where an abutting `parking-lot` or `parking-gate`
 * connects to side `sideIdx` (`0` = low cross edge, `1` = high cross edge) of road `r`.
 * Used by both `roadDetails.ts` and Unity `StationRoadDetails.cs` to drop road curbs,
 * dash the carriageway edge line, and keep auto-generated street lamps clear of driveways.
 */
export function parkingRoadMouthIntervals(
  road: { x: number; y: number; z: number; w: number; d: number; rot?: number },
  neighbours: readonly Module[],
  sideIdx: 0 | 1,
): Array<[number, number]> {
  const acrossX = (road.rot ?? 0) % 2 === 0
  const width = acrossX ? road.w : road.d
  const length = acrossX ? road.d : road.w
  const worldCross = acrossX ? road.x : road.y
  const worldOrigin = acrossX ? road.y : road.x
  const edgeCross = sideIdx === 0 ? worldCross : worldCross + width
  const out: Array<[number, number]> = []
  for (const m of neighbours) {
    if ((m.type !== 'parking-lot' && m.type !== 'parking-gate') || m.z !== road.z) continue
    const b = parkingModuleWorldBounds(m)
    const c0 = acrossX ? b.x0 : b.y0
    const c1 = acrossX ? b.x1 : b.y1
    const touches = sideIdx === 0
      ? (c1 >= edgeCross - 0.2 && c1 <= edgeCross + 0.25 && c0 < edgeCross - 0.05)
      : (c0 <= edgeCross + 0.2 && c0 >= edgeCross - 0.25 && c1 > edgeCross + 0.05)
    if (!touches) continue
    const a0 = Math.max(0, (acrossX ? b.y0 : b.x0) - worldOrigin)
    const a1 = Math.min(length, (acrossX ? b.y1 : b.x1) - worldOrigin)
    if (a1 - a0 >= 0.9) out.push([a0, a1])
  }
  return out
}

/**
 * Find every `parked-vehicle` module standing on top of any `parking-lot` in `lots`
 * (matching storey `z` and oriented local `(u, v)` footprint with a small tolerance so
 * angled/offset cars on the lot are caught without ever grabbing cars on neighbouring lots).
 */
export function parkedVehiclesOnParkingLots(
  modules: readonly Module[],
  lots: ReadonlyArray<Extract<Module, { type: 'parking-lot' }>>,
): Array<Extract<Module, { type: 'parked-vehicle' }>> {
  if (lots.length === 0) return []
  const frames = lots.map((lot) => {
    const o0 = parkingLotWorldPoint(lot, 0, 0)
    const ox = parkingLotWorldPoint(lot, 1, 0)
    const oy = parkingLotWorldPoint(lot, 0, 1)
    return {
      z: lot.z,
      w: Math.max(1, lot.w),
      d: Math.max(1, lot.d),
      o0x: o0[0],
      o0y: o0[1],
      ux: ox[0] - o0[0],
      uy: ox[1] - o0[1],
      vx: oy[0] - o0[0],
      vy: oy[1] - o0[1],
    }
  })
  const out: Array<Extract<Module, { type: 'parked-vehicle' }>> = []
  for (const m of modules) {
    if (m.type !== 'parked-vehicle') continue
    const [cx, cy] = parkingLotWorldPoint(m, Math.max(1, m.w) * 0.5, Math.max(1, m.d) * 0.5)
    for (const f of frames) {
      if (m.z !== f.z) continue
      const rx = cx - f.o0x
      const ry = cy - f.o0y
      const lu = rx * f.ux + ry * f.uy
      const lv = rx * f.vx + ry * f.vy
      if (lu >= -0.35 && lu <= f.w + 0.35 && lv >= -0.35 && lv <= f.d + 0.35) {
        out.push(m)
        break
      }
    }
  }
  return out
}

export interface ParkingRoadAisleExit {
  /** Road-connection node point (exact integer grid coordinates for cardinal `axis === 0` lots). */
  point: [number, number]
  /** True physical midpoint of the aisle mouth on the lot boundary (for driveway aprons & curb cuts). */
  mouthPoint: [number, number]
  /** Outward unit normal pointing away from the parking lot along the aisle. */
  normal: [number, number]
  /** Driving aisle width in metres. */
  width: number
}

export interface ParkingRoadNode {
  x: number
  y: number
  z: number
  /** True physical midpoint of the aisle mouth on the lot boundary. */
  mouthX: number
  mouthY: number
  /** Outward unit normal pointing away from the parking lot. */
  normal: [number, number]
  /** Mouth width (aisle width, or edge span for plain lots) in metres. */
  width: number
  lotId: string
  lot: Extract<Module, { type: 'parking-lot' }>
}

/**
 * World-space driving-aisle exit points on the open ends (`local x = 0` and `local x = w`)
 * of a `parking-lot` module. For cardinal lots (`axis === 0`), each connection node sits on
 * an exact integer tile grid coordinate (`minCross + floor(width / 2)`) matching `roadBetween`
 * so connected roads never straddle half-tiles.
 */
export function parkingLotAisleExits(
  lot: Extract<Module, { type: 'parking-lot' }>,
): ParkingRoadAisleExit[] {
  const plan = planParkingLot(lot.w, lot.d, lot.cfg.arrangement, parkingLotLinesEnabled(lot.cfg))
  const w = Math.max(1, lot.w)
  const d = Math.max(1, lot.d)
  const o0 = parkingLotWorldPoint(lot, 0, 0)
  const ox = parkingLotWorldPoint(lot, 1, 0)
  const oy = parkingLotWorldPoint(lot, 0, 1)
  const dx = ox[0] - o0[0]
  const dy = ox[1] - o0[1]
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  const vx0 = oy[0] - o0[0]
  const vy0 = oy[1] - o0[1]
  const vLen = Math.hypot(vx0, vy0) || 1
  const vx = vx0 / vLen
  const vy = vy0 / vLen
  const cardinalLot = moduleAxisDegrees(lot) === 0

  const makeExit = (
    pA: [number, number],
    pB: [number, number],
    normal: [number, number],
    width: number,
  ): ParkingRoadAisleExit => {
    const mouthPoint: [number, number] = [(pA[0] + pB[0]) * 0.5, (pA[1] + pB[1]) * 0.5]
    let point: [number, number] = mouthPoint
    if (cardinalLot) {
      const wInt = Math.max(1, Math.round(width))
      if (Math.abs(normal[0]) > 0.5) {
        const minY = Math.round(Math.min(pA[1], pB[1]))
        point = [Math.round(mouthPoint[0]), minY + Math.floor(wInt / 2)]
      } else {
        const minX = Math.round(Math.min(pA[0], pB[0]))
        point = [minX + Math.floor(wInt / 2), Math.round(mouthPoint[1])]
      }
    }
    return { point, mouthPoint, normal, width }
  }

  const exits: ParkingRoadAisleExit[] = []
  for (const aisle of plan.aisles) {
    const aw = aisle.v1 - aisle.v0
    exits.push(makeExit(
      parkingLotWorldPoint(lot, 0, aisle.v0),
      parkingLotWorldPoint(lot, 0, aisle.v1),
      [-ux, -uy],
      aw,
    ))
    exits.push(makeExit(
      parkingLotWorldPoint(lot, w, aisle.v0),
      parkingLotWorldPoint(lot, w, aisle.v1),
      [ux, uy],
      aw,
    ))
  }
  if (exits.length === 0 && lot.cfg.arrangement === 'plain' && w >= 3 && d >= 3) {
    exits.push(
      makeExit(parkingLotWorldPoint(lot, 0, 0), parkingLotWorldPoint(lot, 0, d), [-ux, -uy], d),
      makeExit(parkingLotWorldPoint(lot, w, 0), parkingLotWorldPoint(lot, w, d), [ux, uy], d),
      makeExit(parkingLotWorldPoint(lot, 0, 0), parkingLotWorldPoint(lot, w, 0), [-vx, -vy], w),
      makeExit(parkingLotWorldPoint(lot, 0, d), parkingLotWorldPoint(lot, w, d), [vx, vy], w),
    )
  }
  return exits
}

/**
 * Visible road-connection node dots on every `parking-lot` module on storey `z`.
 * Displayed alongside road endpoint rings when the Road tool is active so players
 * can directly snap straight or cross-orientation roads onto parking lot entrances.
 */
export function parkingLotRoadNodes(
  modules: readonly Module[],
  z: number,
  isVisible?: (lot: Extract<Module, { type: 'parking-lot' }>) => boolean,
): ParkingRoadNode[] {
  const nodes: ParkingRoadNode[] = []
  for (const m of modules) {
    if (m.type !== 'parking-lot' || m.z !== z) continue
    if (isVisible && !isVisible(m)) continue
    for (const exit of parkingLotAisleExits(m)) {
      nodes.push({
        x: roadRoundCoord(exit.point[0]),
        y: roadRoundCoord(exit.point[1]),
        z,
        mouthX: roadRoundCoord(exit.mouthPoint[0]),
        mouthY: roadRoundCoord(exit.mouthPoint[1]),
        normal: exit.normal,
        width: exit.width,
        lotId: m.id,
        lot: m,
      })
    }
  }
  return nodes
}

/** Snap a world XY query to the nearest `parking-lot` connection node within `radius`. */
export function snapParkingLotNode(
  modules: readonly Module[],
  point: readonly [number, number],
  z: number,
  radius: number,
  isVisible?: (lot: Extract<Module, { type: 'parking-lot' }>) => boolean,
): ParkingRoadNode | null {
  let best: ParkingRoadNode | null = null
  let bestDist = radius
  for (const node of parkingLotRoadNodes(modules, z, isVisible)) {
    const d = Math.hypot(point[0] - node.x, point[1] - node.y)
    if (d <= bestDist) {
      bestDist = d
      best = node
    }
  }
  return best
}

/**
 * Compute the road endpoint (`from` or `to`) that connects a road exiting `node`
 * along outward unit vector `(dirX, dirY)` with total road width `totalWidth`:
 * - Co-aligned cardinal `0°`: flush butt-join (`0.00 m` gap, `0.00 m` overlap, exact integer tile grid).
 * - Cross-orientation angled (`20°`, `45°`, etc.): covers the full aisle mouth with zero triangular gap
 *   while clearing adjacent parked stalls.
 * - Side-on (`90°` along the lot edge): flush alongside the lot edge.
 */
export function parkingNodeRoadEndpoint(
  node: Pick<ParkingRoadNode, 'x' | 'y' | 'normal' | 'width'>,
  dirX: number,
  dirY: number,
  totalWidth: number,
): [number, number] {
  const half = totalWidth * 0.5
  const pad = Math.ceil(half)
  const dirCardinal = Math.abs(dirX) > 0.999 || Math.abs(dirY) > 0.999
  const normCardinal = Math.abs(node.normal[0]) > 0.999 || Math.abs(node.normal[1]) > 0.999
  const dot = dirX * node.normal[0] + dirY * node.normal[1]

  if (dirCardinal && normCardinal) {
    if (dot > 0.99) {
      if (Math.abs(node.normal[0]) > 0.5) {
        const nx = node.normal[0] >= 0 ? 1 : -1
        return [Math.round(node.x) + nx * pad, Math.round(node.y)]
      }
      const ny = node.normal[1] >= 0 ? 1 : -1
      return [Math.round(node.x), Math.round(node.y) + ny * pad]
    }
    if (Math.abs(dot) < 0.05) {
      // Cardinal road running parallel alongside the lot's boundary edge.
      if (Math.abs(node.normal[0]) > 0.5) {
        const nx = node.normal[0] >= 0 ? 1 : -1
        return [Math.round(node.x) + nx * pad, Math.round(node.y)]
      }
      const ny = node.normal[1] >= 0 ? 1 : -1
      return [Math.round(node.x), Math.round(node.y) + ny * pad]
    }
  }

  if (dot < 0.25) {
    // Near-tangential angled road running outside the boundary edge.
    return [
      roadRoundCoord(node.x + node.normal[0] * half),
      roadRoundCoord(node.y + node.normal[1] * half),
    ]
  }

  const cosA = Math.max(0.25, dot)
  const sinA = Math.abs(dirX * node.normal[1] - dirY * node.normal[0])
  const aHalf = node.width * 0.5
  const offset = half > aHalf + 0.05
    ? half + Math.min(half, (half * sinA) / cosA)
    : half - Math.min(half * 0.55, (half * sinA) / cosA)
  return [
    roadRoundCoord(node.x + dirX * offset),
    roadRoundCoord(node.y + dirY * offset),
  ]
}

/**
 * True when `road` legitimately connects to a boundary node of `lot` (either at a
 * cross-orientation angle, flush butt-join, or hover preview on a lot node) rather
 * than cutting across the interior of the parking lot.
 */
export function roadConnectsToParkingLot(
  road: Extract<Module, { type: 'road' }>,
  lot: Extract<Module, { type: 'parking-lot' }>,
): boolean {
  if (road.z !== lot.z) return false
  const nodes = parkingLotRoadNodes([lot], lot.z)
  if (nodes.length === 0) return false
  const frame = roadFrame(road)
  const [from, to] = roadEndpoints(road)
  const len = Math.hypot(to[0] - from[0], to[1] - from[1])
  const snapTol = Math.max(frame.width + 1.5, 3.0)

  const o0 = parkingLotWorldPoint(lot, 0, 0)
  const ox = parkingLotWorldPoint(lot, 1, 0)
  const oy = parkingLotWorldPoint(lot, 0, 1)
  const ux = ox[0] - o0[0], uy = ox[1] - o0[1]
  const vx = oy[0] - o0[0], vy = oy[1] - o0[1]
  const insideLot = (px: number, py: number, pad = 0.25): boolean => {
    const rx = px - o0[0], ry = py - o0[1]
    const lu = rx * ux + ry * uy
    const lv = rx * vx + ry * vy
    return lu > pad && lu < lot.w - pad && lv > pad && lv < lot.d - pad
  }

  if (len < 0.5) {
    return nodes.some((n) => Math.hypot(from[0] - n.x, from[1] - n.y) <= snapTol) && !insideLot(from[0], from[1], 0.5)
  }

  const checkEnd = (at: [number, number], other: [number, number]): boolean => {
    if (insideLot(other[0], other[1], 0.25)) return false
    const dx = other[0] - at[0], dy = other[1] - at[1]
    const dLen = Math.hypot(dx, dy) || 1
    const dirX = dx / dLen, dirY = dy / dLen
    for (const n of nodes) {
      if (Math.hypot(at[0] - n.x, at[1] - n.y) > snapTol) continue
      const dot = dirX * n.normal[0] + dirY * n.normal[1]
      if (dot >= -0.15) return true
    }
    return false
  }
  return checkEnd(from, to) || checkEnd(to, from)
}

export interface ParkingDrivewayCurb {
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
}

export interface ParkingDrivewayApron {
  /** World XY corners of the asphalt driveway apron quad `(p0, p1, p2, p3)`. */
  readonly corners: readonly [[number, number], [number, number], [number, number], [number, number]]
  /** Optional granite curb segments along the outer flared sides of the driveway. */
  readonly curbs: readonly ParkingDrivewayCurb[]
  /** Connected road id. */
  readonly roadId: string
  /** `'end'` for angled/flared road-end transition, `'side'` for ~90° T-junction driveway. */
  readonly kind: 'end' | 'side'
  /** For `'side'` T-junction driveways: road side index and along-road `[lo, hi]` curb-cut mouth. */
  readonly roadSideIdx?: 0 | 1
  readonly roadMouth?: readonly [number, number]
}

function frameEdgePoint(frame: RoadFrame, across: number, along: number): [number, number] {
  return [
    frame.originX + frame.acrossVecX * across + frame.alongX * along,
    frame.originY + frame.acrossVecY * across + frame.alongY * along,
  ]
}

function pairWithoutTwist(
  l0: [number, number],
  l1: [number, number],
  ra: [number, number],
  rb: [number, number],
): [[number, number], [number, number]] {
  const direct = Math.hypot(l0[0] - ra[0], l0[1] - ra[1]) + Math.hypot(l1[0] - rb[0], l1[1] - rb[1])
  const swapped = Math.hypot(l0[0] - rb[0], l0[1] - rb[1]) + Math.hypot(l1[0] - ra[0], l1[1] - ra[1])
  return direct <= swapped ? [ra, rb] : [rb, ra]
}

/**
 * Plan seamless AC-13 asphalt driveway aprons (and outer flare curbs) linking a
 * `parking-lot` module's aisle exits to nearby roads at ANY orientation:
 * - `'end'`: bridges angled (`10°–70°`) or wider-than-aisle road ends with zero triangular gap.
 * - `'side'`: creates a flared T-junction driveway throat into ~65°–90° passing roads
 *   (flush or offset up to `5.5 m`), paired with matching road curb cuts.
 */
export function planParkingDriveways(
  lot: Extract<Module, { type: 'parking-lot' }>,
  modules: readonly Module[],
): ParkingDrivewayApron[] {
  const nodes = parkingLotRoadNodes([lot], lot.z)
  if (nodes.length === 0) return []
  const roads = modules.filter((m): m is Extract<Module, { type: 'road' }> => m.type === 'road' && m.z === lot.z)
  if (roads.length === 0) return []

  const o0 = parkingLotWorldPoint(lot, 0, 0)
  const ox = parkingLotWorldPoint(lot, 1, 0)
  const oy = parkingLotWorldPoint(lot, 0, 1)
  const ux = ox[0] - o0[0], uy = ox[1] - o0[1]
  const vx = oy[0] - o0[0], vy = oy[1] - o0[1]
  const insideLot = (px: number, py: number, pad = 0.05): boolean => {
    const rx = px - o0[0], ry = py - o0[1]
    const lu = rx * ux + ry * uy
    const lv = rx * vx + ry * vy
    return lu > pad && lu < lot.w - pad && lv > pad && lv < lot.d - pad
  }

  const aprons: ParkingDrivewayApron[] = []
  for (const node of nodes) {
    const P: [number, number] = [node.mouthX, node.mouthY]
    const N = node.normal
    const T: [number, number] = [-N[1], N[0]]
    const aHalf = Math.min(node.width, lot.cfg.arrangement === 'plain' ? 6 : node.width) * 0.5
    const L0: [number, number] = [P[0] - T[0] * aHalf - N[0] * 0.04, P[1] - T[1] * aHalf - N[1] * 0.04]
    const L1: [number, number] = [P[0] + T[0] * aHalf - N[0] * 0.04, P[1] + T[1] * aHalf - N[1] * 0.04]

    let bestEnd: { dist: number; apron: ParkingDrivewayApron } | null = null
    let bestSide: { dist: number; apron: ParkingDrivewayApron } | null = null

    for (const r of roads) {
      const frame = roadFrame(r)
      const [rFrom, rTo] = roadEndpoints(r)
      const rLen = Math.hypot(rTo[0] - rFrom[0], rTo[1] - rFrom[1])
      if (rLen < 0.5) continue

      // Case A: Road END facing this aisle exit (0°–70°).
      const endPairs: Array<[[number, number], [number, number]]> = [[rFrom, rTo], [rTo, rFrom]]
      for (const [at, other] of endPairs) {
        if (insideLot(other[0], other[1], 0.25)) continue
        const dx = other[0] - at[0], dy = other[1] - at[1]
        const dLen = Math.hypot(dx, dy) || 1
        const outDir: [number, number] = [dx / dLen, dy / dLen]
        const dot = outDir[0] * N[0] + outDir[1] * N[1]
        if (dot < 0.30) continue

        // Find the road end-face (along = 0 vs along = frame.length) closest to `at`.
        const c0 = frameEdgePoint(frame, frame.width * 0.5, 0)
        const c1 = frameEdgePoint(frame, frame.width * 0.5, frame.length)
        const endAlong = Math.hypot(c0[0] - at[0], c0[1] - at[1]) <= Math.hypot(c1[0] - at[0], c1[1] - at[1]) ? 0 : frame.length
        const E = endAlong === 0 ? c0 : c1
        const forward = (E[0] - P[0]) * N[0] + (E[1] - P[1]) * N[1]
        const lateral = Math.abs((E[0] - P[0]) * T[0] + (E[1] - P[1]) * T[1])
        if (forward < -frame.width * 0.55 || forward > 5.5) continue
        if (lateral > aHalf + frame.width * 0.5 + 1.8) continue
        const dist = Math.hypot(E[0] - P[0], E[1] - P[1])
        if (dist > Math.max(frame.width * 0.8 + 2.5, 5.0)) continue

        // Flush co-aligned road of matching/narrower width needs no flare apron.
        const needsApron = dot < 0.995 || forward > 0.08 || Math.abs(frame.width - aHalf * 2) > 0.15
        if (!needsApron) {
          if (!bestEnd || dist < bestEnd.dist) {
            bestEnd = { dist, apron: { corners: [L0, L1, L1, L0], curbs: [], roadId: r.id, kind: 'end' } }
          }
          continue
        }

        const raRaw = frameEdgePoint(frame, 0, endAlong)
        const rbRaw = frameEdgePoint(frame, frame.width, endAlong)
        const ra: [number, number] = [raRaw[0] + outDir[0] * 0.08, raRaw[1] + outDir[1] * 0.08]
        const rb: [number, number] = [rbRaw[0] + outDir[0] * 0.08, rbRaw[1] + outDir[1] * 0.08]
        const [R0, R1] = pairWithoutTwist(L0, L1, ra, rb)
        const curbs: ParkingDrivewayCurb[] = []
        for (const [a, b] of [[L0, R0], [L1, R1]] as const) {
          const segLen = Math.hypot(b[0] - a[0], b[1] - a[1])
          if (segLen >= 0.30 && !insideLot((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, 0.05)) {
            curbs.push({ x0: a[0], y0: a[1], x1: b[0], y1: b[1] })
          }
        }
        if (!bestEnd || dist < bestEnd.dist) {
          bestEnd = { dist, apron: { corners: [L0, L1, R1, R0], curbs, roadId: r.id, kind: 'end' } }
        }
      }

      // Case B: Road SIDE passing across this aisle exit (~65°–90° T-junction, flush or offset <= 5.5 m).
      for (const sideIdx of [0, 1] as const) {
        const edgeAcross = sideIdx === 0 ? 0 : frame.width
        const sOutX = sideIdx === 0 ? -frame.acrossVecX : frame.acrossVecX
        const sOutY = sideIdx === 0 ? -frame.acrossVecY : frame.acrossVecY
        const faceDot = N[0] * -sOutX + N[1] * -sOutY
        if (faceDot < 0.30) continue

        const B = frameEdgePoint(frame, edgeAcross, 0)
        const denom = N[0] * frame.alongY - N[1] * frame.alongX
        if (Math.abs(denom) < 0.30) continue
        const rayHit = (origin: [number, number]): { t: number; s: number } => {
          const bx = B[0] - origin[0], by = B[1] - origin[1]
          return {
            t: (bx * frame.alongY - by * frame.alongX) / denom,
            s: (bx * N[1] - by * N[0]) / denom,
          }
        }
        const hitC = rayHit(P)
        if (hitC.t < -0.25 || hitC.t > 5.5) continue
        if (hitC.s < 0.25 || hitC.s > frame.length - 0.25) continue

        const hit0 = rayHit([P[0] - T[0] * aHalf, P[1] - T[1] * aHalf])
        const hit1 = rayHit([P[0] + T[0] * aHalf, P[1] + T[1] * aHalf])
        const sLo = Math.min(hit0.s, hit1.s)
        const sHi = Math.max(hit0.s, hit1.s)
        const flare = Math.min(1.0, Math.max(0.45, Math.max(0, hitC.t) * 0.32))
        const mouthLo = Math.max(0.15, sLo - flare)
        const mouthHi = Math.min(frame.length - 0.15, sHi + flare)
        if (mouthHi - mouthLo < 0.9) continue

        const raRaw = frameEdgePoint(frame, edgeAcross, mouthLo)
        const rbRaw = frameEdgePoint(frame, edgeAcross, mouthHi)
        const ra: [number, number] = [raRaw[0] - sOutX * 0.08, raRaw[1] - sOutY * 0.08]
        const rb: [number, number] = [rbRaw[0] - sOutX * 0.08, rbRaw[1] - sOutY * 0.08]
        const [R0, R1] = pairWithoutTwist(L0, L1, ra, rb)
        const curbs: ParkingDrivewayCurb[] = []
        if (hitC.t > 0.35) {
          for (const [a, b] of [[L0, R0], [L1, R1]] as const) {
            const segLen = Math.hypot(b[0] - a[0], b[1] - a[1])
            if (segLen >= 0.35 && !insideLot((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, 0.05)) {
              curbs.push({ x0: a[0], y0: a[1], x1: b[0], y1: b[1] })
            }
          }
        }
        const dist = Math.max(0, hitC.t)
        if (!bestSide || dist < bestSide.dist) {
          bestSide = {
            dist,
            apron: {
              corners: [L0, L1, R1, R0],
              curbs,
              roadId: r.id,
              kind: 'side',
              roadSideIdx: sideIdx,
              roadMouth: [mouthLo, mouthHi],
            },
          }
        }
      }
    }

    // Prefer an explicit end-on road connection when closer than a passing side road.
    const chosen = bestEnd && (!bestSide || bestEnd.dist <= bestSide.dist + 0.5) ? bestEnd.apron : bestSide?.apron
    if (chosen) {
      // Skip degenerate zero-area placeholder recorded for flush co-aligned ends.
      const [c0, c1, c2, c3] = chosen.corners
      const area = Math.abs((c1[0] - c0[0]) * (c2[1] - c0[1]) - (c1[1] - c0[1]) * (c2[0] - c0[0]))
        + Math.abs((c2[0] - c0[0]) * (c3[1] - c0[1]) - (c2[1] - c0[1]) * (c3[0] - c0[0]))
      if (area > 0.05 || chosen.kind === 'side') aprons.push(chosen)
    }
  }
  return aprons
}

/**
 * Exact along-road `[lo, hi]` intervals where road side edge `sideIdx` (`0` = low cross
 * edge, `1` = high cross edge) meets a `parking-lot` driveway mouth or `parking-gate` on
 * storey `z`, supporting arbitrary angles and ~90° T-junction driveways up to `5.5 m` away.
 */
export function parkingRoadEdgeIntervals(
  frame: RoadFrame,
  z: number,
  deckLo: number,
  deckHi: number,
  neighbours: readonly Module[],
  sideIdx: 0 | 1,
  roadId?: string,
): Array<[number, number]> {
  const edgeAcross = sideIdx === 0 ? 0 : frame.width
  const p0x = frame.originX + frame.acrossVecX * edgeAcross + frame.alongX * deckLo
  const p0y = frame.originY + frame.acrossVecY * edgeAcross + frame.alongY * deckLo
  const p1x = frame.originX + frame.acrossVecX * edgeAcross + frame.alongX * deckHi
  const p1y = frame.originY + frame.acrossVecY * edgeAcross + frame.alongY * deckHi
  const segDx = p1x - p0x
  const segDy = p1y - p0y
  const segLen = deckHi - deckLo
  if (segLen < 0.05) return []

  const out: Array<[number, number]> = []
  const sOutX = sideIdx === 0 ? -frame.acrossVecX : frame.acrossVecX
  const sOutY = sideIdx === 0 ? -frame.acrossVecY : frame.acrossVecY
  const B = frameEdgePoint(frame, edgeAcross, 0)

  const clipModuleEdge = (m: Extract<Module, { type: 'parking-lot' | 'parking-gate' }>, pad: number): void => {
    const mw = Math.max(1, m.w ?? 1)
    const md = Math.max(1, m.d ?? 1)
    const o0 = parkingLotWorldPoint(m, 0, 0)
    const ox = parkingLotWorldPoint(m, 1, 0)
    const oy = parkingLotWorldPoint(m, 0, 1)
    const ux = ox[0] - o0[0], uy = ox[1] - o0[1]
    const vx = oy[0] - o0[0], vy = oy[1] - o0[1]

    const rx0 = p0x - o0[0], ry0 = p0y - o0[1]
    const u0 = rx0 * ux + ry0 * uy
    const v0 = rx0 * vx + ry0 * vy
    const du = segDx * ux + segDy * uy
    const dv = segDx * vx + segDy * vy

    let t0 = 0
    let t1 = 1
    const clip = (p: number, q: number): boolean => {
      if (Math.abs(p) <= 1e-9) return q >= 0
      const r = q / p
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r }
      else { if (r < t0) return false; if (r < t1) t1 = r }
      return true
    }
    if (!clip(-du, u0 + pad)) return
    if (!clip(du, mw + pad - u0)) return
    if (!clip(-dv, v0 + pad)) return
    if (!clip(dv, md + pad - v0)) return
    const a0 = deckLo + t0 * segLen
    const a1 = deckLo + t1 * segLen
    if (a1 - a0 >= 0.35) out.push([a0, a1])
  }

  for (const m of neighbours) {
    if ((m.type !== 'parking-lot' && m.type !== 'parking-gate') || m.z !== z) continue
    if (m.type === 'parking-gate' || m.cfg.arrangement === 'plain' || m.cfg.arrangement === 'bike') {
      clipModuleEdge(m, 0.25)
      if (m.type !== 'parking-lot') continue
    } else {
      // Aisle-based parking lot: clip curbs strictly inside the lot (e.g. angled end entry)
      // plus flared T-junction driveway mouths at each driving aisle exit facing this road side.
      clipModuleEdge(m, -0.05)
    }

    // Project each driving-aisle (or plain-lot) exit node facing this road side into a flared curb-cut mouth.
    const nodes = parkingLotRoadNodes([m], z)
    for (const node of nodes) {
      const N = node.normal
      if (N[0] * -sOutX + N[1] * -sOutY < 0.30) continue
      const denom = N[0] * frame.alongY - N[1] * frame.alongX
      if (Math.abs(denom) < 0.30) continue
      const rayHit = (ox: number, oy: number): { t: number; s: number } => {
        const bx = B[0] - ox, by = B[1] - oy
        return {
          t: (bx * frame.alongY - by * frame.alongX) / denom,
          s: (bx * N[1] - by * N[0]) / denom,
        }
      }
      const hitC = rayHit(node.mouthX, node.mouthY)
      if (hitC.t < -0.25 || hitC.t > 5.5) continue
      if (hitC.s < deckLo + 0.2 || hitC.s > deckHi - 0.2) continue
      const T: [number, number] = [-N[1], N[0]]
      const aHalf = Math.min(node.width, m.cfg.arrangement === 'plain' ? 6 : node.width) * 0.5
      const hit0 = rayHit(node.mouthX - T[0] * aHalf, node.mouthY - T[1] * aHalf)
      const hit1 = rayHit(node.mouthX + T[0] * aHalf, node.mouthY + T[1] * aHalf)
      const sLo = Math.min(hit0.s, hit1.s)
      const sHi = Math.max(hit0.s, hit1.s)
      const flare = Math.min(1.0, Math.max(0.45, Math.max(0, hitC.t) * 0.32))
      const a0 = Math.max(deckLo + 0.15, sLo - flare)
      const a1 = Math.min(deckHi - 0.15, sHi + flare)
      if (a1 - a0 >= 0.9) out.push([a0, a1])
    }
    void roadId
  }
  return out
}

/**
 * Snap a road hover point near a `parking-lot` connection node (at any orientation)
 * so the hover preview aligns flush/cleanly onto the node dot.
 */
export function snapRoadHoverToParkingLots(
  modules: readonly Module[],
  z: number,
  point: readonly [number, number],
  totalWidth: number,
  axis = 0,
  hoverRot = 0,
): { point: [number, number]; hoverRot?: number; node: ParkingRoadNode } | null {
  const node = snapParkingLotNode(modules, point, z, 3.0)
  if (!node) return null
  if (axis === 0 && moduleAxisDegrees(node.lot) === 0) {
    const horizontal = Math.abs(node.normal[0]) >= Math.abs(node.normal[1])
    const dirX = horizontal ? (node.normal[0] >= 0 ? 1 : -1) : 0
    const dirY = horizontal ? 0 : (node.normal[1] >= 0 ? 1 : -1)
    return {
      point: parkingNodeRoadEndpoint(node, dirX, dirY, totalWidth),
      hoverRot: horizontal ? 1 : 0,
      node,
    }
  }
  // Cross-orientation hover: align along the buildAxis direction that exits away from the lot.
  const rad = (axis * Math.PI) / 180
  const ux = Math.cos(rad), uy = Math.sin(rad)
  const vx = -uy, vy = ux
  const candDirs: Array<[number, number, number]> = [
    [ux, uy, 1], [-ux, -uy, 1], [vx, vy, 0], [-vx, -vy, 0],
  ]
  let bestDir: [number, number, number] = candDirs[0]!
  let bestDot = -2
  for (const c of candDirs) {
    const dot = c[0] * node.normal[0] + c[1] * node.normal[1]
    if (dot > bestDot) { bestDot = dot; bestDir = c }
  }
  return {
    point: parkingNodeRoadEndpoint(node, bestDir[0], bestDir[1], totalWidth),
    hoverRot: axis === 0 ? bestDir[2] : hoverRot,
    node,
  }
}

/**
 * Adjust a cardinal road drag `[start, end]` so starting near/inside a parking lot's edge
 * or dragging a road's end into a parking lot connects **0.00 m flush** with the lot edge
 * (offset by `ceil(totalWidth / 2)` so the road's half-cap never collides with the lot)
 * and snaps laterally to any driving aisle exit within 2.5 m.
 */
export function snapRoadSegmentToParkingLots(
  modules: readonly Module[],
  z: number,
  start: readonly [number, number],
  end: readonly [number, number],
  totalWidth: number,
  startLockedToRoad = false,
): { start: [number, number]; end: [number, number] } {
  let sx = start[0], sy = start[1], ex = end[0], ey = end[1]
  const dx = ex - sx, dy = ey - sy
  const horizontal = Math.abs(dy) <= 1e-6 && Math.abs(dx) > 1e-6
  const vertical = Math.abs(dx) <= 1e-6 && Math.abs(dy) > 1e-6
  if (!horizontal && !vertical) return { start: [sx, sy], end: [ex, ey] }

  const half = totalWidth / 2
  const pad = Math.ceil(half)
  const reach = Math.max(half + 2.5, 4.5)

  for (const m of modules) {
    if (m.type !== 'parking-lot' || m.z !== z || moduleAxisDegrees(m) !== 0) continue
    const b = parkingModuleWorldBounds(m)
    const exits = parkingLotAisleExits(m)

    if (horizontal) {
      const dir = dx > 0 ? 1 : -1
      const roadMinY = Math.floor(sy - half + ((totalWidth & 1) !== 0 ? 0.5 : 0))
      const roadMaxY = roadMinY + totalWidth
      if (roadMaxY <= b.y0 + 0.05 || roadMinY >= b.y1 - 0.05) continue

      // Start exiting this lot's edge.
      if (!startLockedToRoad) {
        if (dir > 0 && sx >= b.x1 - reach && sx <= b.x1 + half - 0.05 && ex > b.x1) {
          sx = Math.round(b.x1) + pad
          let bestY: number | null = null
          let bestD = 2.6
          for (const exPt of exits) {
            if (exPt.normal[0] <= 0.5) continue
            const dist = Math.abs(sy - exPt.point[1])
            if (dist <= bestD) { bestD = dist; bestY = exPt.point[1] }
          }
          if (bestY !== null) {
            sy = Math.round(bestY)
            ey = sy
          }
          if (ex < sx + 1) ex = sx + 1
        } else if (dir < 0 && sx <= b.x0 + reach && sx >= b.x0 - half + 0.05 && ex < b.x0) {
          sx = Math.round(b.x0) - pad
          let bestY: number | null = null
          let bestD = 2.6
          for (const exPt of exits) {
            if (exPt.normal[0] >= -0.5) continue
            const dist = Math.abs(sy - exPt.point[1])
            if (dist <= bestD) { bestD = dist; bestY = exPt.point[1] }
          }
          if (bestY !== null) {
            sy = Math.round(bestY)
            ey = sy
          }
          if (ex > sx - 1) ex = sx - 1
        }
      }

      // End entering this lot's edge.
      if (dir > 0 && sx < b.x0 && ex >= b.x0 - half + 0.05 && ex <= b.x1 + 0.5) {
        ex = Math.round(b.x0) - pad
      } else if (dir < 0 && sx > b.x1 && ex <= b.x1 + half - 0.05 && ex >= b.x0 - 0.5) {
        ex = Math.round(b.x1) + pad
      }
    } else {
      const dir = dy > 0 ? 1 : -1
      const roadMinX = Math.floor(sx - half + ((totalWidth & 1) !== 0 ? 0.5 : 0))
      const roadMaxX = roadMinX + totalWidth
      if (roadMaxX <= b.x0 + 0.05 || roadMinX >= b.x1 - 0.05) continue

      // Start exiting this lot's edge.
      if (!startLockedToRoad) {
        if (dir > 0 && sy >= b.y1 - reach && sy <= b.y1 + half - 0.05 && ey > b.y1) {
          sy = Math.round(b.y1) + pad
          let bestX: number | null = null
          let bestD = 2.6
          for (const exPt of exits) {
            if (exPt.normal[1] <= 0.5) continue
            const dist = Math.abs(sx - exPt.point[0])
            if (dist <= bestD) { bestD = dist; bestX = exPt.point[0] }
          }
          if (bestX !== null) {
            sx = Math.round(bestX)
            ex = sx
          }
          if (ey < sy + 1) ey = sy + 1
        } else if (dir < 0 && sy <= b.y0 + reach && sy >= b.y0 - half + 0.05 && ey < b.y0) {
          sy = Math.round(b.y0) - pad
          let bestX: number | null = null
          let bestD = 2.6
          for (const exPt of exits) {
            if (exPt.normal[1] >= -0.5) continue
            const dist = Math.abs(sx - exPt.point[0])
            if (dist <= bestD) { bestD = dist; bestX = exPt.point[0] }
          }
          if (bestX !== null) {
            sx = Math.round(bestX)
            ex = sx
          }
          if (ey > sy - 1) ey = sy - 1
        }
      }

      // End entering this lot's edge.
      if (dir > 0 && sy < b.y0 && ey >= b.y0 - half + 0.05 && ey <= b.y1 + 0.5) {
        ey = Math.round(b.y0) - pad
      } else if (dir < 0 && sy > b.y1 && ey <= b.y1 + half - 0.05 && ey >= b.y0 - 0.5) {
        ey = Math.round(b.y1) + pad
      }
    }
  }

  return { start: [sx, sy], end: [ex, ey] }
}

