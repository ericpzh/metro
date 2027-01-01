// First-person Walk Mode simulation & spatial physics — pure TypeScript (zero DOM / Three).
//
// Shared behavioral oracle for both Web (`SceneRenderer`) and Unity (`StationWalkPhysics.cs`):
//   - Google Maps Pegman drop-in surface validation (`validateWalkDrop`)
//   - Ground/floor walking with smooth step-up, wall/obstacle collision, and cliff-edge safety
//   - Seamless staircase traversal (straight, 90°/180° turning, multi-storey, landings, stair-block)
//   - Automatic escalator & moving-walkway riding (belt carry + walking on top + balustrade guidance)
//   - Interactive multi-floor elevator riding (call, open doors, step in, choose floor, ride, exit)

import {
  ESCALATOR_SPEED,
  STOREY_HEIGHT,
} from './constants.ts'
import {
  escalatorBandWidth,
  escalatorInclineRun,
  escalatorRun,
  escalatorStepHeight,
} from './escalators.ts'
import { exitLandingHeight, EXIT_BASE_HEIGHT } from './exitLanding.ts'
import { exitFootprintCells, exitOpeningCells, isExitHeadHouse } from './exits.ts'
import { floorBand, floorBandOrGround, floorLabelAt, normalizeFloors, type FloorDef } from './floors.ts'
import { floorSpeed } from './finishes.ts'
import { GROUND_Z, trackCutsGround } from './ground.ts'
import {
  liftDoorDir,
  liftDoorSideMask,
  liftLevels,
  liftServesSide,
  liftSizeOf,
  type LiftModule,
} from './lifts.ts'
import { rampOpeningsInWindow } from './openings.ts'
import { isOutdoorSurface, outdoorSurfaceHeightOf } from './outdoorSurfaces.ts'
import { moduleFootprint } from './placement.ts'
import { tunnelCells } from './tunnel.ts'
import {
  stairFacing,
  stairFlightSlides,
  stairFlights,
  stairLandings,
  stairLandingShape,
  stairTreadTrim,
  stairTreadWidth,
} from './stairs.ts'
import {
  CABIN_FLOOR_Z,
  STOCK,
  passengerDoorCentres,
  doorWidthAt,
  type StockClass,
} from './stock.ts'
import {
  cutRectangles,
  isWallBlock,
  packKey,
  shapeOf,
  type Cell,
  type Module,
  type StationData,
} from './types.ts'
import { axisStep, moduleRot, orientedModulePoint, rotateAxisVector } from './blockAxis.ts'
import {
  cellWorldCentroid,
  circleIntersectsPolygon,
  planEntryAt,
  stationPlanIndex,
  type PlanIndex,
} from './blockPlans.ts'
import { rotateLocal } from './track.ts'

export const WALK_EYE_HEIGHT = 1.62
export const WALK_RADIUS = 0.28
export const WALK_SPEED_NORMAL = 2.4
export const WALK_SPEED_SPRINT = 5.4
export const WALK_MAX_STEP_UP = 0.58
export const WALK_MAX_STEP_DOWN = 0.68
export const WALK_BELT_SPEED = Math.max(0.65, ESCALATOR_SPEED)
export const WALK_LIFT_SPEED = 2.4
export const WALK_LIFT_DOOR_TIME = 0.45
export const WALK_LIFT_PROMPT_DIST = 1.55
export const WALK_DOOR_SPEED = 2.6

/**
 * True when a keyboard event is a camera navigation key (WASD/Arrow pan, Q/E floor step
 * or Ctrl+Q/E vertical pan, +/- zoom, or a bare modifier key) that should keep Walk Mode
 * drop-in active instead of cancelling it.
 */
export function isWalkDropCameraKey(e: {
  key: string
  code?: string
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
}): boolean {
  const k = e.key
  if (k === 'Shift' || k === 'Control' || k === 'Alt' || k === 'Meta') return true
  const lower = k.toLowerCase()
  const code = e.code ?? ''
  const hasCmd = Boolean(e.ctrlKey || e.metaKey)
  // Q/E: plain floor step, or Ctrl/Meta+Q/E vertical camera pan
  if (lower === 'q' || lower === 'e' || code === 'KeyQ' || code === 'KeyE') {
    return true
  }
  // WASD planar pan (allow Shift fast / Alt slow, but not Ctrl+S / Ctrl+A / Ctrl+D shortcuts)
  if (!hasCmd && (lower === 'w' || lower === 'a' || lower === 's' || lower === 'd' ||
      code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD')) {
    return true
  }
  // Arrow keys and +/- zoom
  if (!hasCmd && (
      k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowRight' ||
      code === 'Equal' || code === 'Minus' || code === 'NumpadAdd' || code === 'NumpadSubtract')) {
    return true
  }
  return false
}
export const WALK_DOOR_PROMPT_DIST = 2.0
export const WALK_TRAIN_DOOR_OPEN_THRESHOLD = 0.35
export const WALK_TRAIN_GAP_BRIDGE = 0.85

export interface WalkTrainDoor {
  offset: number
  halfWidth: number
}

export interface WalkTrain {
  id: string
  x: number
  y: number
  floorZ: number
  fx: number
  fy: number
  doorOpenPlus: number
  doorOpenMinus: number
  interiorHalfLength: number
  interiorHalfWidth: number
  bodyHalfWidth: number
  cars: number
  carLength: number
  gangwayHalfWidth: number
  doors: readonly WalkTrainDoor[]
}

/** Build a live walkable train snapshot from a consist's current pose and door openness. */
export function createWalkTrain(params: {
  id: string
  x: number
  y: number
  z: number
  fx: number
  fy: number
  stock: StockClass
  cars: number
  scale: number
  doorOpenPlus: number
  doorOpenMinus: number
}): WalkTrain {
  const s = STOCK[params.stock]
  const scale = params.scale > 0 ? params.scale : 0.98
  const cars = Math.max(1, params.cars | 0)
  const totalLen = s.length * cars
  const cabEnd = (s.passengerCabInset ?? s.cabLength ?? 2) - (s.cabExtension ?? 0)
  const interiorHalfLength = Math.max(0.5, (totalLen * 0.5 - cabEnd - 0.35) * scale)
  const bodyHalfWidth = s.width * 0.5 * scale
  const interiorHalfWidth = Math.max(0.45, (s.width * 0.5 - 0.32) * scale)
  const carLength = s.length * scale
  const gangwayHalfWidth = 0.52 * scale
  const line = { stock: params.stock, cars, modelScale: scale }
  const doors: WalkTrainDoor[] = passengerDoorCentres(line).map((offset) => ({
    offset,
    halfWidth: doorWidthAt(line, offset) * 0.5,
  }))
  return {
    id: params.id,
    x: params.x,
    y: params.y,
    floorZ: params.z + CABIN_FLOOR_Z * scale,
    fx: params.fx,
    fy: params.fy,
    doorOpenPlus: params.doorOpenPlus,
    doorOpenMinus: params.doorOpenMinus,
    interiorHalfLength,
    interiorHalfWidth,
    bodyHalfWidth,
    cars,
    carLength,
    gangwayHalfWidth,
    doors,
  }
}

export interface WalkStairFlight {
  id: string
  fromX: number
  fromY: number
  fromZ: number
  toX: number
  toY: number
  toZ: number
  dirX: number
  dirY: number
  rightX: number
  rightY: number
  len: number
  halfWidth: number
  trim: number
  isBlock: boolean
}

export interface WalkLandingBox {
  x0: number
  x1: number
  y0: number
  y1: number
  surfaceZ: number
  cx?: number
  cy?: number
  halfW?: number
  halfD?: number
  cos?: number
  sin?: number
}

export interface WalkBelt {
  id: string
  kind: 'escalator' | 'walkway'
  fromX: number
  fromY: number
  fromZ: number
  toX: number
  toY: number
  toZ: number
  dirX: number
  dirY: number
  rightX: number
  rightY: number
  len: number
  halfWidth: number
  inclineInset: number
  inclineLen: number
  risePerM: number
  horizontalPerM: number
  dir: 'up' | 'down' | 'flat'
}

export interface WalkLiftLevel {
  cellZ: number
  surfaceZ: number
  label: string
  front: boolean
  back: boolean
  doorMask: number
}

export interface WalkLift {
  id: string
  key: string
  x: number
  y: number
  size: 2 | 3
  rot: number
  axis?: number
  cos?: number
  sin?: number
  cx: number
  cy: number
  half: number
  doorDirX: number
  doorDirY: number
  minZ: number
  maxZ: number
  levels: WalkLiftLevel[]
}

export interface WalkDoor {
  id: string
  x0: number
  y0: number
  x1: number
  y1: number
  z0: number
  z1: number
  cx: number
  cy: number
}

export interface WalkObstacle {
  x0: number
  y0: number
  x1: number
  y1: number
  z0: number
  z1: number
  liftId?: string
  doorId?: string
  cx?: number
  cy?: number
  halfW?: number
  halfD?: number
  cos?: number
  sin?: number
}

export interface WalkWorld {
  cellList: readonly Cell[]
  cells: Map<number, Cell>
  planIndex: PlanIndex | undefined
  modules: readonly Module[]
  floors: readonly FloorDef[]
  levelBase: number
  storeyHeight: number
  exitPads: Set<number>
  surfaceLifts: Map<number, number>
  liftZs: Set<number>
  stairs: WalkStairFlight[]
  stairLandings: WalkLandingBox[]
  belts: WalkBelt[]
  lifts: WalkLift[]
  liftsById: Map<string, WalkLift>
  doors: WalkDoor[]
  doorsById: Map<string, WalkDoor>
  obstaclesByBucket: Map<number, WalkObstacle[]>
  groundHoles: Set<number>
  groundHoleXY: number[]
  highlightRectCache: Map<number, WalkDropHighlightRect[]>
}

export interface WalkDropTarget {
  valid: boolean
  x: number
  y: number
  footZ: number
  floorLabel: string
  floorZ: number
}

export interface WalkLiftOverride {
  id: string
  key: string
  cabinZ: number
  door: number
  sideMask: number
  dir: -1 | 0 | 1
}

export type WalkTransportKind = 'none' | 'stair' | 'escalator-up' | 'escalator-down' | 'walkway' | 'lift' | 'train'

export type WalkLiftPhase = 'none' | 'selecting' | 'calling' | 'open' | 'closing' | 'riding'

export interface WalkLiftSession {
  liftId: string
  phase: WalkLiftPhase
  currentSurfaceZ: number
  targetLevelIndex: number
  currentLevelIndex: number
  selectedLevelIndex: number
  door: number
  sideMask: number
  inside: boolean
  dir: -1 | 0 | 1
  autoCloseTimer: number
}

export interface WalkInput {
  forward: number
  right: number
  sprint: boolean
  playing: boolean
}

export interface WalkHudState {
  x: number
  y: number
  footZ: number
  floorLabel: string
  floorZ: number
  transport: WalkTransportKind
  nearbyLift: {
    id: string
    canEnter: boolean
    currentLevelIndex: number
    levels: ReadonlyArray<{ index: number; cellZ: number; label: string; current: boolean }>
  } | null
  nearbyDoor: {
    id: string
    open: boolean
  } | null
  activeLift: {
    id: string
    phase: WalkLiftPhase
    inside: boolean
    dir: -1 | 0 | 1
    currentLevelIndex: number
    targetLevelIndex: number
    selectedLevelIndex: number
    levels: ReadonlyArray<{ index: number; cellZ: number; label: string; current: boolean; target: boolean }>
  } | null
}

const BUCKET_SHIFT = 4

function bucketKey(bx: number, by: number): number {
  return (bx + 4096) * 8192 + (by + 4096)
}

function addObstacle(map: Map<number, WalkObstacle[]>, obs: WalkObstacle): void {
  const bx0 = Math.floor(obs.x0 / BUCKET_SHIFT)
  const bx1 = Math.floor(obs.x1 / BUCKET_SHIFT)
  const by0 = Math.floor(obs.y0 / BUCKET_SHIFT)
  const by1 = Math.floor(obs.y1 / BUCKET_SHIFT)
  for (let bx = bx0; bx <= bx1; bx++) {
    for (let by = by0; by <= by1; by++) {
      const k = bucketKey(bx, by)
      let list = map.get(k)
      if (!list) {
        list = []
        map.set(k, list)
      }
      list.push(obs)
    }
  }
}

function nearestFloorMeta(z: number, floors: readonly FloorDef[], levelBase: number, storeyHeight: number): { floorZ: number; floorLabel: string } {
  let best = floors[0]
  let bestDist = Infinity
  for (const f of floors) {
    const d = Math.abs(f.z - z)
    if (d < bestDist) {
      bestDist = d
      best = f
    }
  }
  const floorZ = best ? best.z : Math.round(z)
  const floorLabel = floorLabelAt(floorZ, floors, levelBase, storeyHeight)
  return { floorZ, floorLabel }
}

/** Compile a fast spatial walk-physics world from a station document. */
export function buildWalkWorld(data: StationData): WalkWorld {
  const storeyHeight = data.storeyHeight || STOREY_HEIGHT
  const levelBase = data.levelBase ?? 0
  const floors = normalizeFloors(data.floors, levelBase, undefined, storeyHeight)
  const cells = new Map<number, Cell>()
  const groundHoles = new Set<number>()
  const groundHoleXY: number[] = []
  const addGroundHole = (x: number, y: number): void => {
    const k = packKey(x, y, GROUND_Z)
    if (groundHoles.has(k)) return
    groundHoles.add(k)
    groundHoleXY.push(x, y)
  }
  for (const c of data.cells) {
    const k = packKey(c.x, c.y, c.z)
    cells.set(k, c)
    if (c.z === GROUND_Z && c.fill !== 'solid') {
      addGroundHole(c.x, c.y)
    }
  }
  for (const m of data.modules) {
    if (m.type === 'track' && trackCutsGround(m)) {
      for (const [x, y] of tunnelCells(m)) addGroundHole(x, y)
    } else if (m.type === 'exit' && isExitHeadHouse(m) && m.z === GROUND_Z) {
      for (const [x, y] of exitOpeningCells(m, data.modules)) addGroundHole(x, y)
    }
  }
  for (const key of rampOpeningsInWindow(data.modules, GROUND_Z, { x0: -1e6, x1: 1e6, y0: -1e6, y1: 1e6 })) {
    const comma = key.indexOf(',')
    if (comma > 0) {
      const gx = Number(key.slice(0, comma))
      const gy = Number(key.slice(comma + 1))
      if (Number.isFinite(gx) && Number.isFinite(gy)) addGroundHole(gx, gy)
    }
  }

  const exitPads = new Set<number>()
  const surfaceLifts = new Map<number, number>()
  const liftZs = new Set<number>()
  const stairs: WalkStairFlight[] = []
  const stairLandingBoxes: WalkLandingBox[] = []
  const belts: WalkBelt[] = []
  const lifts: WalkLift[] = []
  const liftsById = new Map<string, WalkLift>()
  const doors: WalkDoor[] = []
  const doorsById = new Map<string, WalkDoor>()
  const doorCellKeys = new Set<number>()
  const obstaclesByBucket = new Map<number, WalkObstacle[]>()
  const exits = data.modules.filter((m) => m.type === 'exit')
  const planIndex = stationPlanIndex(data.cells)

  const addOrientedObstacle = (
    cx: number,
    cy: number,
    halfW: number,
    halfD: number,
    z0: number,
    z1: number,
    rotQuarterTurns: number,
    extra?: { liftId?: string; doorId?: string },
  ): WalkObstacle => {
    const angle = rotQuarterTurns * Math.PI / 2
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const extX = Math.abs(cos) * halfW + Math.abs(sin) * halfD
    const extY = Math.abs(sin) * halfW + Math.abs(cos) * halfD
    const angled = Math.abs(Math.sin(angle * 2)) > 1e-4
    const obs: WalkObstacle = {
      x0: cx - extX,
      y0: cy - extY,
      x1: cx + extX,
      y1: cy + extY,
      z0,
      z1,
      ...extra,
      ...(angled ? { cx, cy, halfW, halfD, cos, sin } : {}),
    }
    addObstacle(obstaclesByBucket, obs)
    return obs
  }

  // Pre-collect cells occupied by doors so co-located glass curtain walls leave a passable doorway opening
  for (const m of data.modules) {
    if (m.type !== 'door') continue
    const rot = ((m.rot ?? 0) % 4 + 4) % 4
    const span = Math.max(1, m.w ?? 1)
    for (let i = 0; i < span; i++) {
      const dx = rot === 0 ? i : rot === 2 ? -i : 0
      const dy = rot === 1 ? i : rot === 3 ? -i : 0
      const [gx, gy] = axisStep(m.x, m.y, m.z, m.axis, dx, dy)
      doorCellKeys.add(packKey(gx, gy, m.z))
    }
  }

  for (const m of data.modules) {
    if (m.type === 'exit' && isExitHeadHouse(m)) {
      const openings = rampOpeningsInWindow(data.modules, m.z, {
        x0: m.x - 10,
        x1: m.x + 10,
        y0: m.y - 10,
        y1: m.y + 10,
      })
      for (const [x, y, z] of exitFootprintCells(m)) {
        if (openings.has(`${x},${y}`)) continue
        const k = packKey(x, y, z)
        exitPads.add(k)
        const prev = surfaceLifts.get(k) ?? 0
        if (EXIT_BASE_HEIGHT > prev) {
          surfaceLifts.set(k, EXIT_BASE_HEIGHT)
          liftZs.add(z)
        }
      }
      continue
    }

    if (isOutdoorSurface(m)) {
      const h = outdoorSurfaceHeightOf(m)
      if (h > 0.01) {
        const k = packKey(m.x, m.y, m.z)
        const prev = surfaceLifts.get(k) ?? 0
        if (h > prev) {
          surfaceLifts.set(k, h)
          liftZs.add(m.z)
        }
      }
      continue
    }

    if (m.type === 'stair') {
      if (m.cfg.block && m.cfg.blockHeight === 0.5) continue
      const flights = stairFlights(m)
      const slides = stairFlightSlides(m)
      const halfWidth = Math.max(0.42, stairTreadWidth(m) / 2)
      let addedFlight = false
      for (let i = 0; i < flights.length; i++) {
        const f = flights[i]
        const slide = slides[i]
        const sx = slide?.dx ?? 0
        const sy = slide?.dy ?? 0
        const [fromX, fromY] = orientedModulePoint(m, f.from.x + 0.5 + sx, f.from.y + 0.5 + sy)
        const [toX, toY] = orientedModulePoint(m, f.to.x + 0.5 + sx, f.to.y + 0.5 + sy)
        const dx = toX - fromX
        const dy = toY - fromY
        const len = Math.hypot(dx, dy)
        if (len < 1e-4) continue
        addedFlight = true
        const dirX = dx / len
        const dirY = dy / len
        const fromZ = f.from.z + 1 + exitLandingHeight(exits, f.from)
        const toZ = f.to.z + 1 + exitLandingHeight(exits, f.to)
        stairs.push({
          id: m.id,
          fromX,
          fromY,
          fromZ,
          toX,
          toY,
          toZ,
          dirX,
          dirY,
          rightX: dirY,
          rightY: -dirX,
          len,
          halfWidth,
          trim: stairTreadTrim(len),
          isBlock: false,
        })
      }

      if (!addedFlight && m.cfg.block) {
        const [bfx, bfy] = stairFacing(m.rot ?? 0)
        const [fx, fy] = rotateAxisVector(m.axis, bfx, bfy)
        const rx = fy
        const ry = -fx
        const [cx, cy] = orientedModulePoint(m, m.x + 0.5, m.y + 0.5)
        stairs.push({
          id: m.id,
          fromX: cx - fx * 0.5,
          fromY: cy - fy * 0.5,
          fromZ: m.z + 1,
          toX: cx + fx * 0.5,
          toY: cy + fy * 0.5,
          toZ: m.z + 2,
          dirX: fx,
          dirY: fy,
          rightX: rx,
          rightY: ry,
          len: 1,
          halfWidth: 0.48,
          trim: 0,
          isBlock: true,
        })
        continue
      }

      // Register intermediate turning-stair landing decks (half-metre or storey landings).
      const pushLandingBox = (lx0: number, ly0: number, lx1: number, ly1: number, surfaceZ: number) => {
        if (!m.axis) {
          stairLandingBoxes.push({ x0: lx0, x1: lx1, y0: ly0, y1: ly1, surfaceZ })
          return
        }
        const halfW = (lx1 - lx0) * 0.5
        const halfD = (ly1 - ly0) * 0.5
        const [cx, cy] = orientedModulePoint(m, (lx0 + lx1) * 0.5, (ly0 + ly1) * 0.5)
        const a = (m.axis * Math.PI) / 180
        const cos = Math.cos(a), sin = Math.sin(a)
        const extX = Math.abs(cos) * halfW + Math.abs(sin) * halfD
        const extY = Math.abs(sin) * halfW + Math.abs(cos) * halfD
        stairLandingBoxes.push({ x0: cx - extX, x1: cx + extX, y0: cy - extY, y1: cy + extY, surfaceZ, cx, cy, halfW, halfD, cos, sin })
      }
      if (flights.length > 1) {
        const seenLanding = new Set<string>()
        for (let i = 0; i < flights.length - 1; i++) {
          const shape = stairLandingShape(m, i)
          if (shape) {
            const key = `${shape.x0.toFixed(2)},${shape.y0.toFixed(2)},${shape.x1.toFixed(2)},${shape.y1.toFixed(2)},${flights[i].to.z}`
            if (!seenLanding.has(key)) {
              seenLanding.add(key)
              pushLandingBox(shape.x0, shape.y0, shape.x1, shape.y1, flights[i].to.z + 1)
            }
          }
        }
        // Also cover any explicit landing cells from stairLandings(m)
        for (const p of stairLandings(m)) {
          const surfaceZ = p.z + 1 + exitLandingHeight(exits, p)
          pushLandingBox(p.x - 0.1, p.y - 0.1, p.x + 1.1, p.y + 1.1, surfaceZ)
        }
      }
      continue
    }

    if (m.type === 'escalator' || m.type === 'walkway') {
      const run = escalatorRun(m)
      const [fromX, fromY] = orientedModulePoint(m, run.from.x + 0.5, run.from.y + 0.5)
      const [toX, toY] = orientedModulePoint(m, run.to.x + 0.5, run.to.y + 0.5)
      const dx = toX - fromX
      const dy = toY - fromY
      const len = Math.hypot(dx, dy)
      if (len < 1e-4) continue
      const dirX = dx / len
      const dirY = dy / len
      const fromLift = exitLandingHeight(exits, m.from)
      const toLift = exitLandingHeight(exits, m.to)
      const fromZ = run.from.z + 1 + fromLift
      const toZ = run.to.z + 1 + toLift
      const incline = escalatorInclineRun(m, toLift - fromLift)
      const incDx = incline.to.x - incline.from.x
      const incDy = incline.to.y - incline.from.y
      const incHoriz = Math.hypot(incDx, incDy)
      const dz = toZ - fromZ
      const incLen = Math.hypot(incHoriz, dz)
      const halfWidth = Math.max(0.34, escalatorBandWidth(m) / 2)
      belts.push({
        id: m.id,
        kind: m.type,
        fromX,
        fromY,
        fromZ,
        toX,
        toY,
        toZ,
        dirX,
        dirY,
        rightX: dirY,
        rightY: -dirX,
        len,
        halfWidth,
        inclineInset: incline.inset,
        inclineLen: incLen,
        risePerM: incLen > 1e-4 ? Math.abs(dz) / incLen : 0,
        horizontalPerM: incLen > 1e-4 ? incHoriz / incLen : 1,
        dir: m.type === 'walkway' ? 'flat' : dz >= 0 ? 'up' : 'down',
      })
      continue
    }

    if (m.type === 'lift') {
      const liftMod = m as LiftModule
      const size = liftSizeOf(liftMod)
      const half = size / 2
      const [cx, cy] = orientedModulePoint(liftMod, liftMod.x + half, liftMod.y + half)
      const [doorDirX, doorDirY] = liftDoorDir(liftMod.rot, liftMod.axis)
      const rawLevels = liftLevels(liftMod)
      const levelList: WalkLiftLevel[] = rawLevels
        .map((cellZ) => ({
          cellZ,
          surfaceZ: cellZ + 1 + exitLandingHeight(exits, { x: liftMod.x, y: liftMod.y, z: cellZ }),
          label: floorLabelAt(cellZ, floors, levelBase, storeyHeight),
          front: liftServesSide(liftMod.cfg, cellZ, 'front'),
          back: liftServesSide(liftMod.cfg, cellZ, 'back'),
          doorMask: liftDoorSideMask(liftMod.cfg, cellZ),
        }))
        .filter((lvl) => lvl.front || lvl.back)
      const lo = Math.min(liftMod.from.z, liftMod.to.z)
      const hi = Math.max(liftMod.from.z, liftMod.to.z)
      const liftAngle = liftMod.axis ? (liftMod.axis * Math.PI) / 180 : undefined
      const lift: WalkLift = {
        id: liftMod.id,
        key: `${liftMod.x},${liftMod.y},${lo}`,
        x: liftMod.x,
        y: liftMod.y,
        size,
        rot: liftMod.rot ?? 0,
        ...(liftMod.axis ? { axis: liftMod.axis, cos: Math.cos(liftAngle!), sin: Math.sin(liftAngle!) } : {}),
        cx,
        cy,
        half,
        doorDirX,
        doorDirY,
        minZ: lo + 1,
        maxZ: hi + 1,
        levels: levelList,
      }
      lifts.push(lift)
      liftsById.set(lift.id, lift)
      if (liftMod.axis) {
        addOrientedObstacle(cx, cy, half, half, lo + 1, hi + 1, (liftMod.axis ?? 0) / 90, { liftId: lift.id })
      } else {
        addObstacle(obstaclesByBucket, {
          x0: liftMod.x,
          y0: liftMod.y,
          x1: liftMod.x + size,
          y1: liftMod.y + size,
          z0: lo + 1,
          z1: hi + 1,
          liftId: lift.id,
        })
      }
      continue
    }

    // Solid architectural obstacles (keep doors, turnstile lanes, benches/small props navigable)
    if (m.type === 'pillar') {
      const slim = m.cfg.size === 'slim'
      const half = slim ? 0.22 : 0.45
      const h = m.cfg.height ?? storeyHeight
      const [ox, oy] = m.railOffset ?? [0, 0]
      addOrientedObstacle(m.x + 0.5 + ox, m.y + 0.5 + oy, half, half, m.z + 1, m.z + 1 + h, moduleRot(m))
      continue
    }

    if (m.type === 'booth') {
      const w = m.w ?? 2
      const h = m.h ?? 2
      const rot = ((m.rot ?? 0) % 4 + 4) % 4
      const sx = rot % 2 === 1 ? h : w
      const sy = rot % 2 === 1 ? w : h
      if (m.axis) {
        const [bcx, bcy] = orientedModulePoint(m, m.x + sx * 0.5, m.y + sy * 0.5)
        addOrientedObstacle(bcx, bcy, sx * 0.5, sy * 0.5, m.z + 1, m.z + 1 + 2.6, m.axis / 90)
      } else {
        addObstacle(obstaclesByBucket, {
          x0: m.x,
          y0: m.y,
          x1: m.x + sx,
          y1: m.y + sy,
          z0: m.z + 1,
          z1: m.z + 1 + 2.6,
        })
      }
      continue
    }

    if (m.type === 'door' || (m.type === 'fence' && m.cfg.variant === 'gate')) {
      const fullRot = moduleRot(m)
      const span = m.type === 'door' ? Math.max(1, m.w ?? 1) : 1
      const [ox, oy] = m.railOffset ?? [0, 0]
      const [sdx, sdy] = rotateLocal(fullRot, (span - 1) * 0.5, 0)
      const cx = m.x + 0.5 + ox + sdx
      const cy = m.y + 0.5 + oy + sdy
      const halfT = 0.08
      const height = m.type === 'door' ? 2.4 : 1.4
      const obs = addOrientedObstacle(cx, cy, span * 0.5, halfT, m.z + 1, m.z + 1 + height, fullRot, { doorId: m.id })
      const door: WalkDoor = {
        id: m.id,
        x0: obs.x0,
        y0: obs.y0,
        x1: obs.x1,
        y1: obs.y1,
        z0: obs.z0,
        z1: obs.z1,
        cx,
        cy,
      }
      doors.push(door)
      doorsById.set(door.id, door)
      continue
    }

    if (m.type === 'fence' || m.type === 'glass') {
      const rot = ((m.rot ?? 0) % 4 + 4) % 4
      const fullRot = moduleRot(m)
      const span = m.type === 'glass' ? Math.max(1, m.w ?? 1) : 1
      const halfT = 0.08
      const glassHeight = m.type === 'glass' ? (m.cfg.curtainHeight ?? 3) : 1.4
      const [ox, oy] = m.railOffset ?? [0, 0]
      // Emit per-cell obstacle segments for glass curtain walls so co-located doors carve an open doorway
      for (let i = 0; i < span; i++) {
        const dx = rot === 0 ? i : rot === 2 ? -i : 0
        const dy = rot === 1 ? i : rot === 3 ? -i : 0
        const [gx, gy] = axisStep(m.x, m.y, m.z, m.axis, dx, dy)
        if (m.type === 'glass' && doorCellKeys.has(packKey(gx, gy, m.z))) continue
        const [wrx, wry] = rotateLocal(fullRot, i, 0)
        const cx = m.x + 0.5 + ox + wrx
        const cy = m.y + 0.5 + oy + wry
        addOrientedObstacle(cx, cy, 0.5, halfT, m.z + 1, m.z + 1 + glassHeight, fullRot)
      }
      continue
    }
  }

  return {
    cellList: data.cells,
    cells,
    planIndex,
    modules: data.modules,
    floors,
    levelBase,
    storeyHeight,
    exitPads,
    surfaceLifts,
    liftZs,
    stairs,
    stairLandings: stairLandingBoxes,
    belts,
    lifts,
    liftsById,
    doors,
    doorsById,
    obstaclesByBucket,
    groundHoles,
    groundHoleXY,
    highlightRectCache: new Map(),
  }
}

function cellHasTag(cell: Cell, tag: string): boolean {
  return cell.tags !== undefined && cell.tags.includes(tag)
}

function isSolidFloorCellDirect(cell: Cell): boolean {
  if (cell.fill === 'void') return false
  const tags = cell.tags
  if (tags && tags.length > 0) {
    if (tags.includes('suspended-ceiling')) return false
    const shape = shapeOf(cell)
    if (shape && shape.kind !== 'triangle') return false
    if (shape?.kind === 'triangle' && shape.triangle === 'upper') return false
  }
  const top = cell.finish?.top
  if (top === undefined) return true
  return top !== 'floor.track' && top !== 'floor.soil' && floorSpeed(cell) > 0
}

function isSolidFloorCell(world: WalkWorld, x: number, y: number, z: number): boolean {
  const k = packKey(x, y, z)
  const cell = world.cells.get(k)
  if (cell) return isSolidFloorCellDirect(cell)
  if (world.exitPads.has(k)) return true
  if (z === GROUND_Z) {
    return !world.groundHoles.has(k)
  }
  return false
}

function cellBlocksAtPoint(cell: Cell, px: number, py: number, footZ: number): boolean {
  if (cell.fill === 'void') return false
  if (cellHasTag(cell, 'suspended-ceiling') || cellHasTag(cell, 'opening-ceiling')) return false
  const cellTop = cell.z + 1
  if (cellTop <= footZ + WALK_MAX_STEP_UP || cell.z >= footZ + 1.68) return false
  const shape = shapeOf(cell)
  if (!shape) return true
  const lx = px - cell.x
  const ly = py - cell.y
  if (shape.kind === 'half') {
    if (shape.side === 'w') return lx <= 0.5 + WALK_RADIUS
    if (shape.side === 'e') return lx >= 0.5 - WALK_RADIUS
    if (shape.side === 's') return ly <= 0.5 + WALK_RADIUS
    return ly >= 0.5 - WALK_RADIUS
  }
  if (shape.kind === 'corner') {
    // WallSide maps to the corner quarter in `types.ts`: w=NW, n=NE, e=SE, s=SW
    const inW = lx <= 0.5 + WALK_RADIUS
    const inE = lx >= 0.5 - WALK_RADIUS
    const inS = ly <= 0.5 + WALK_RADIUS
    const inN = ly >= 0.5 - WALK_RADIUS
    if (shape.side === 'w') return inW && inN
    if (shape.side === 'n') return inE && inN
    if (shape.side === 'e') return inE && inS
    return inW && inS
  }
  if (shape.kind === 'center-half') {
    return shape.axis === 'x'
      ? (ly >= 0.25 - WALK_RADIUS && ly <= 0.75 + WALK_RADIUS)
      : (lx >= 0.25 - WALK_RADIUS && lx <= 0.75 + WALK_RADIUS)
  }
  if (shape.kind === 'center-corner') {
    return lx >= 0.25 - WALK_RADIUS && lx <= 0.75 + WALK_RADIUS &&
      ly >= 0.25 - WALK_RADIUS && ly <= 0.75 + WALK_RADIUS
  }
  if (shape.kind === 'cuts') {
    for (const r of cutRectangles(shape.mask)) {
      if (px >= cell.x + r.x0 - WALK_RADIUS && px <= cell.x + r.x1 + WALK_RADIUS &&
          py >= cell.y + r.y0 - WALK_RADIUS && py <= cell.y + r.y1 + WALK_RADIUS) {
        return true
      }
    }
    return false
  }
  if (shape.kind === 'triangle' && shape.triangle === 'plan') {
    return true
  }
  return false
}

/** True when grid cell `(gx, gy, z)` lies inside a stair or escalator ramp's carved headroom shaft. */
function isCellCarvedByRamp(world: WalkWorld, gx: number, gy: number, z: number): boolean {
  const cx = gx + 0.5
  const cy = gy + 0.5
  for (const belt of world.belts) {
    const rx = cx - belt.fromX
    const ry = cy - belt.fromY
    const u = rx * belt.dirX + ry * belt.dirY
    if (u < -0.55 || u > belt.len + 0.55) continue
    const v = rx * belt.rightX + ry * belt.rightY
    if (Math.abs(v) > belt.halfWidth + 0.18) continue
    let rampZ = belt.fromZ
    if (belt.kind !== 'walkway' && Math.abs(belt.toZ - belt.fromZ) >= 1e-4) {
      const uClamped = Math.max(0, Math.min(belt.len, u))
      const uIncline = Math.max(0, Math.min(belt.len - 2 * belt.inclineInset, uClamped - belt.inclineInset))
      const along = belt.horizontalPerM > 1e-4 ? uIncline / belt.horizontalPerM : 0
      const rise = escalatorStepHeight(along, belt.inclineLen, belt.risePerM, belt.horizontalPerM)
      rampZ = belt.toZ >= belt.fromZ ? belt.fromZ + rise : belt.fromZ - rise
    }
    if (z + 1 > rampZ - 0.15 && z < rampZ + 2.45) return true
  }
  for (const flight of world.stairs) {
    const rx = cx - flight.fromX
    const ry = cy - flight.fromY
    const u = rx * flight.dirX + ry * flight.dirY
    const endPad = flight.isBlock ? 0.2 : 0.55
    if (u < -endPad || u > flight.len + endPad) continue
    const v = rx * flight.rightX + ry * flight.rightY
    if (Math.abs(v) > flight.halfWidth + 0.18) continue
    let rampZ: number
    if (flight.isBlock) {
      const t = Math.max(0, Math.min(1, u / flight.len))
      rampZ = flight.fromZ + (flight.toZ - flight.fromZ) * t
    } else if (u <= flight.trim) {
      rampZ = flight.fromZ
    } else if (u >= flight.len - flight.trim) {
      rampZ = flight.toZ
    } else {
      const span = Math.max(1e-4, flight.len - 2 * flight.trim)
      rampZ = flight.fromZ + (flight.toZ - flight.fromZ) * ((u - flight.trim) / span)
    }
    if (z + 1 > rampZ - 0.15 && z < rampZ + 2.45) return true
  }
  for (const box of world.stairLandings) {
    if (pointInLandingBox(box, cx, cy, 0.18)) {
      if (z + 1 > box.surfaceZ - 0.15 && z < box.surfaceZ + 2.45) return true
    }
  }
  return false
}

function hasClearHeadroom(
  world: WalkWorld,
  x: number,
  y: number,
  footZ: number,
  activeLiftId: string | null,
  onRamp = false,
  openDoors?: ReadonlyMap<string, number>,
): boolean {
  const cx = Math.floor(x)
  const cy = Math.floor(y)
  const zMin = Math.floor(footZ + WALK_MAX_STEP_UP)
  const zMax = Math.floor(footZ + 1.55)
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const gx = cx + dx
      const gy = cy + dy
      // Quick AABB distance check to cell [gx, gx+1] x [gy, gy+1]
      const nearX = Math.max(gx, Math.min(x, gx + 1))
      const nearY = Math.max(gy, Math.min(y, gy + 1))
      if ((x - nearX) ** 2 + (y - nearY) ** 2 > WALK_RADIUS * WALK_RADIUS) continue
      for (let z = zMin; z <= zMax; z++) {
        if (onRamp && isCellCarvedByRamp(world, gx, gy, z)) continue
        const cell = world.cells.get(packKey(gx, gy, z))
        if (cell) {
          if (!cell.plan && cellBlocksAtPoint(cell, x, y, footZ)) return false
        } else if (z === GROUND_Z && !world.groundHoles.has(packKey(gx, gy, GROUND_Z))) {
          if (GROUND_Z + 1 > footZ + WALK_MAX_STEP_UP && GROUND_Z < footZ + 1.65) return false
        }
      }
    }
  }

  // Check oriented `plan` solid cells via exact circle-vs-convex-polygon collision.
  if (world.planIndex) {
    for (let z = zMin; z <= zMax; z++) {
      const entries = world.planIndex.entriesInBox(
        x - WALK_RADIUS,
        y - WALK_RADIUS,
        x + WALK_RADIUS,
        y + WALK_RADIUS,
        z,
      )
      for (const entry of entries) {
        const cell = entry.cell
        if (cell.fill === 'void') continue
        if (cellHasTag(cell, 'suspended-ceiling') || cellHasTag(cell, 'opening-ceiling')) continue
        if (cell.z + 1 <= footZ + WALK_MAX_STEP_UP || cell.z >= footZ + 1.68) continue
        if (onRamp && isCellCarvedByRamp(world, cell.x, cell.y, z)) continue
        const shape = shapeOf(cell)
        if (shape?.kind === 'triangle' && shape.triangle !== 'plan') continue
        for (const poly of entry.polys) {
          if (circleIntersectsPolygon(x, y, WALK_RADIUS, poly)) return false
        }
      }
    }
  }

  // Check spatial obstacle buckets
  const bx0 = Math.floor((x - WALK_RADIUS) / BUCKET_SHIFT)
  const bx1 = Math.floor((x + WALK_RADIUS) / BUCKET_SHIFT)
  const by0 = Math.floor((y - WALK_RADIUS) / BUCKET_SHIFT)
  const by1 = Math.floor((y + WALK_RADIUS) / BUCKET_SHIFT)
  for (let bx = bx0; bx <= bx1; bx++) {
    for (let by = by0; by <= by1; by++) {
      const list = world.obstaclesByBucket.get(bucketKey(bx, by))
      if (!list) continue
      for (const obs of list) {
        if (obs.liftId && obs.liftId === activeLiftId) continue
        if (obs.doorId && (openDoors?.get(obs.doorId) ?? 0) >= 0.45) continue
        if (obs.z1 <= footZ + 0.15 || obs.z0 >= footZ + 1.68) continue
        if (obs.cos !== undefined) {
          const dx = x - obs.cx!
          const dy = y - obs.cy!
          const lx = dx * obs.cos + dy * obs.sin!
          const ly = -dx * obs.sin! + dy * obs.cos
          const nearX = Math.max(-obs.halfW!, Math.min(lx, obs.halfW!))
          const nearY = Math.max(-obs.halfD!, Math.min(ly, obs.halfD!))
          if ((lx - nearX) ** 2 + (ly - nearY) ** 2 < WALK_RADIUS * WALK_RADIUS) return false
        } else {
          const nearX = Math.max(obs.x0, Math.min(x, obs.x1))
          const nearY = Math.max(obs.y0, Math.min(y, obs.y1))
          if ((x - nearX) ** 2 + (y - nearY) ** 2 < WALK_RADIUS * WALK_RADIUS) return false
        }
      }
    }
  }
  return true
}

function sampleStairHeight(flight: WalkStairFlight, x: number, y: number): { z: number; insideCore: boolean } | null {
  const rx = x - flight.fromX
  const ry = y - flight.fromY
  const u = rx * flight.dirX + ry * flight.dirY
  const v = rx * flight.rightX + ry * flight.rightY
  const endPad = flight.isBlock ? 0.15 : 0.55
  if (u < -endPad || u > flight.len + endPad) return null
  if (Math.abs(v) > flight.halfWidth + 0.08) return null
  const insideCore = u >= -0.05 && u <= flight.len + 0.05 && Math.abs(v) <= flight.halfWidth + 0.04
  if (flight.isBlock) {
    const t = Math.max(0, Math.min(1, u / flight.len))
    return { z: flight.fromZ + (flight.toZ - flight.fromZ) * t, insideCore }
  }
  if (u <= flight.trim) return { z: flight.fromZ, insideCore }
  if (u >= flight.len - flight.trim) return { z: flight.toZ, insideCore }
  const span = Math.max(1e-4, flight.len - 2 * flight.trim)
  const t = (u - flight.trim) / span
  return { z: flight.fromZ + (flight.toZ - flight.fromZ) * t, insideCore }
}

function sampleBeltHeight(belt: WalkBelt, x: number, y: number): { z: number; u: number; v: number; insideCore: boolean } | null {
  const rx = x - belt.fromX
  const ry = y - belt.fromY
  const u = rx * belt.dirX + ry * belt.dirY
  const v = rx * belt.rightX + ry * belt.rightY
  if (u < -0.55 || u > belt.len + 0.55) return null
  if (Math.abs(v) > belt.halfWidth + 0.12) return null
  const insideCore = u >= -0.05 && u <= belt.len + 0.05 && Math.abs(v) <= belt.halfWidth + 0.06
  if (belt.kind === 'walkway' || Math.abs(belt.toZ - belt.fromZ) < 1e-4) {
    return { z: belt.fromZ, u, v, insideCore }
  }
  const uClamped = Math.max(0, Math.min(belt.len, u))
  const uIncline = Math.max(0, Math.min(belt.len - 2 * belt.inclineInset, uClamped - belt.inclineInset))
  const along = belt.horizontalPerM > 1e-4 ? uIncline / belt.horizontalPerM : 0
  const rise = escalatorStepHeight(along, belt.inclineLen, belt.risePerM, belt.horizontalPerM)
  const z = belt.toZ >= belt.fromZ ? belt.fromZ + rise : belt.fromZ - rise
  return { z, u, v, insideCore }
}

function sampleTrainAt(
  train: WalkTrain,
  x: number,
  y: number,
  ridingThisTrain: boolean,
): { z: number; insideBody: boolean } | null {
  const dx = x - train.x
  const dy = y - train.y
  const lx = dx * train.fx + dy * train.fy
  const ly = -dx * train.fy + dy * train.fx
  if (Math.abs(lx) > train.interiorHalfLength) return null
  const absLy = Math.abs(ly)
  if (absLy > train.bodyHalfWidth + WALK_TRAIN_GAP_BRIDGE) return null

  // Inter-car end bulkheads: allow passage only through the central gangway portal
  if (train.cars > 1 && train.carLength > 1e-4) {
    const carIdxFloat = lx / train.carLength + train.cars * 0.5
    const nearestJointIdx = Math.round(carIdxFloat)
    if (nearestJointIdx >= 1 && nearestJointIdx <= train.cars - 1) {
      const jointX = (nearestJointIdx - train.cars * 0.5) * train.carLength
      if (Math.abs(lx - jointX) < 0.30 && absLy > train.gangwayHalfWidth) {
        return null
      }
    }
  }

  const doorOpen = ly >= 0 ? train.doorOpenPlus : train.doorOpenMinus
  let inOpenDoorway = false
  if (doorOpen >= WALK_TRAIN_DOOR_OPEN_THRESHOLD) {
    for (const d of train.doors) {
      const clearHalf = Math.max(0.24, d.halfWidth - 0.14)
      if (Math.abs(lx - d.offset) <= clearHalf) {
        inOpenDoorway = true
        break
      }
    }
  }

  if (absLy <= train.interiorHalfWidth) {
    if (!ridingThisTrain && !inOpenDoorway) return null
    return { z: train.floorZ, insideBody: true }
  }
  if (!inOpenDoorway) return null
  return { z: train.floorZ, insideBody: absLy <= train.bodyHalfWidth }
}

/** Sample the closest walkable surface Z near `refZ` at `(x, y)`. */
export function sampleWalkSurface(
  world: WalkWorld,
  x: number,
  y: number,
  refZ: number,
  maxUp = WALK_MAX_STEP_UP,
  maxDown = WALK_MAX_STEP_DOWN,
  trains?: readonly WalkTrain[],
  ridingTrainId?: string | null,
): {
  z: number
  kind: WalkTransportKind
  belt?: WalkBelt
  beltCore?: boolean
  stair?: WalkStairFlight
  train?: WalkTrain
  trainInsideBody?: boolean
} | null {
  let bestZ = NaN
  let bestDist = Infinity
  let bestPriority = -2
  let bestKind: WalkTransportKind = 'none'
  let bestBelt: WalkBelt | undefined
  let bestBeltCore = false
  let bestStair: WalkStairFlight | undefined
  let bestTrain: WalkTrain | undefined
  let bestTrainInsideBody = false

  const consider = (
    z: number,
    kind: WalkTransportKind,
    priority: number,
    belt?: WalkBelt,
    beltCore = false,
    stair?: WalkStairFlight,
    train?: WalkTrain,
    trainInsideBody = false,
  ): void => {
    if (z > refZ + maxUp || z < refZ - maxDown) return
    const d = Math.abs(z - refZ)
    if (
      priority > bestPriority ||
      (priority === bestPriority && (d < bestDist - 1e-4 || (Math.abs(d - bestDist) <= 1e-4 && kind !== 'none' && bestKind === 'none')))
    ) {
      bestPriority = priority
      bestDist = d
      bestZ = z
      bestKind = kind
      bestBelt = belt
      bestBeltCore = beltCore
      bestStair = stair
      bestTrain = train
      bestTrainInsideBody = trainInsideBody
    }
  }

  // 0. Live trains (cabin interior has priority 2; open-doorway gap bridge outside car body has priority -1
  // so platform floor cells win on the platform while the bridge spans the physical platform-to-car gap).
  if (trains && trains.length > 0) {
    for (const train of trains) {
      const sample = sampleTrainAt(train, x, y, ridingTrainId === train.id)
      if (!sample) continue
      consider(sample.z, 'train', sample.insideBody ? 2 : -1, undefined, false, undefined, train, sample.insideBody)
    }
  }

  // 1. Escalators & walkways
  for (const belt of world.belts) {
    const sample = sampleBeltHeight(belt, x, y)
    if (!sample) continue
    const kind: WalkTransportKind = belt.dir === 'up' ? 'escalator-up' : belt.dir === 'down' ? 'escalator-down' : 'walkway'
    consider(sample.z, kind, sample.insideCore ? 2 : 1, belt, sample.insideCore)
  }

  // 2. Stair flights
  for (const flight of world.stairs) {
    const sample = sampleStairHeight(flight, x, y)
    if (!sample) continue
    consider(sample.z, 'stair', sample.insideCore ? 2 : 1, undefined, false, flight)
  }

  // 3. Intermediate stair landings
  for (const box of world.stairLandings) {
    if (pointInLandingBox(box, x, y, 0)) {
      consider(box.surfaceZ, 'stair', 2)
    }
  }

  // 4. Solid floor cells & virtual street (with exact polygon support for oriented `plan` floors)
  const gx = Math.floor(x)
  const gy = Math.floor(y)
  const zLo = Math.floor(refZ - maxDown - 1.5)
  const zHi = Math.ceil(refZ + maxUp)
  const isBuriedAbove = (cz: number): boolean => {
    const aboveZ = cz + 1
    if (world.planIndex) {
      const abovePlan = planEntryAt(world.planIndex, x, y, aboveZ, 1e-4)
      if (abovePlan) {
        const c = abovePlan.cell
        if (c.fill !== 'void' && !shapeOf(c) && !cellHasTag(c, 'suspended-ceiling') && !cellHasTag(c, 'opening-ceiling')) {
          return true
        }
      }
    }
    const above = world.cells.get(packKey(gx, gy, aboveZ))
    if (above && !above.plan && above.fill !== 'void' && !shapeOf(above) &&
      !cellHasTag(above, 'suspended-ceiling') && !cellHasTag(above, 'opening-ceiling')) {
      return true
    }
    return false
  }
  for (let cz = zLo; cz <= zHi; cz++) {
    if (world.planIndex) {
      const planHit = planEntryAt(world.planIndex, x, y, cz, 1e-4)
      if (planHit) {
        if (!isSolidFloorCellDirect(planHit.cell) || isBuriedAbove(cz)) continue
        const lift = world.surfaceLifts.get(planHit.key) ?? 0
        consider(cz + 1 + lift, 'none', 0)
        continue
      }
    }
    const k = packKey(gx, gy, cz)
    const cell = world.cells.get(k)
    let walkable = false
    if (cell) {
      if (cell.plan) {
        // Point lies outside this shifted `plan` cell's polygon: at street level
        // the uncovered street corner still stands on virtual ground unless holed.
        walkable = cz === GROUND_Z && !world.groundHoles.has(k)
      } else {
        walkable = isSolidFloorCellDirect(cell)
      }
    } else {
      walkable = isSolidFloorCell(world, gx, gy, cz)
    }
    if (!walkable || isBuriedAbove(cz)) continue
    const lift = world.surfaceLifts.get(k) ?? 0
    consider(cz + 1 + lift, 'none', 0)
  }

  if (Number.isNaN(bestZ)) return null
  return {
    z: bestZ,
    kind: bestKind,
    belt: bestBelt,
    beltCore: bestBeltCore,
    stair: bestStair,
    train: bestTrain,
    trainInsideBody: bestTrainInsideBody,
  }
}

/** Validate a Google Maps Pegman drop-in at 3D world point `(x, y, z)`. */
export function validateWalkDrop(world: WalkWorld, x: number, y: number, hitZ: number): WalkDropTarget {
  const surface = sampleWalkSurface(world, x, y, hitZ, 1.25, 1.5)
  if (!surface) {
    const meta = nearestFloorMeta(hitZ - 1, world.floors, world.levelBase, world.storeyHeight)
    return { valid: false, x, y, footZ: hitZ, ...meta }
  }
  const clear = hasClearHeadroom(world, x, y, surface.z, null, surface.kind !== 'none')
  const meta = nearestFloorMeta(surface.z - 1, world.floors, world.levelBase, world.storeyHeight)
  return {
    valid: clear,
    x,
    y,
    footZ: surface.z,
    ...meta,
  }
}

function rayHitsBox(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  maxDist: number,
): boolean {
  let tMin = 0
  let tMax = maxDist
  const slab = (o: number, d: number, mn: number, mx: number): boolean => {
    if (Math.abs(d) < 1e-8) return o >= mn && o <= mx
    let t1 = (mn - o) / d
    let t2 = (mx - o) / d
    if (t1 > t2) {
      const tmp = t1
      t1 = t2
      t2 = tmp
    }
    tMin = Math.max(tMin, t1)
    tMax = Math.min(tMax, t2)
    return tMin <= tMax
  }
  return slab(ox, dx, x0, x1) && slab(oy, dy, y0, y1) && slab(oz, dz, z0, z1) && tMax >= 0
}

/** Check if `(x, y, footZ)` is standing in front of an elevator's served door AND the camera is pointing at it. */
function findNearbyLift(
  world: WalkWorld,
  x: number,
  y: number,
  footZ: number,
  yaw: number,
  pitch: number,
): { lift: WalkLift; levelIndex: number; sideMask: number } | null {
  const cosP = Math.cos(pitch)
  const lookX = cosP * Math.cos(yaw)
  const lookY = cosP * Math.sin(yaw)
  const lookZ = Math.sin(pitch)
  const eyeZ = footZ + WALK_EYE_HEIGHT

  let best: { lift: WalkLift; levelIndex: number; sideMask: number; dist: number } | null = null
  for (const lift of world.lifts) {
    if (lift.levels.length < 2) continue
    let levelIndex = -1
    for (let i = 0; i < lift.levels.length; i++) {
      if (Math.abs(lift.levels[i].surfaceZ - footZ) <= 0.65) {
        levelIndex = i
        break
      }
    }
    if (levelIndex < 0) continue
    const lvl = lift.levels[levelIndex]
    if (!lvl.front && !lvl.back) continue
    const relX = x - lift.cx
    const relY = y - lift.cy
    const alongDoor = relX * lift.doorDirX + relY * lift.doorDirY
    const acrossDoor = Math.abs(relX * lift.doorDirY - relY * lift.doorDirX)
    if (acrossDoor > lift.half + 0.45) continue

    const nearFront = lvl.front && alongDoor >= lift.half - 0.15 && alongDoor <= lift.half + WALK_LIFT_PROMPT_DIST
    const nearBack = lvl.back && alongDoor <= -(lift.half - 0.15) && alongDoor >= -(lift.half + WALK_LIFT_PROMPT_DIST)
    if (!nearFront && !nearBack) continue

    // Camera must be pointing at the elevator doorway/shaft on this floor
    const maxDist = WALK_LIFT_PROMPT_DIST + lift.size + 0.6
    if (
      !rayHitsBox(
        x,
        y,
        eyeZ,
        lookX,
        lookY,
        lookZ,
        lift.x - 0.18,
        lift.y - 0.18,
        lvl.surfaceZ,
        lift.x + lift.size + 0.18,
        lift.y + lift.size + 0.18,
        lvl.surfaceZ + 2.6,
        maxDist,
      )
    ) {
      continue
    }

    const dist = Math.abs(Math.abs(alongDoor) - lift.half)
    if (!best || dist < best.dist) {
      best = { lift, levelIndex, sideMask: nearFront ? 1 : 2, dist }
    }
  }
  return best ? { lift: best.lift, levelIndex: best.levelIndex, sideMask: best.sideMask } : null
}

/** Check if `(x, y, footZ)` is within reach of an interactive door AND the camera is pointing at it. */
function findNearbyDoor(
  world: WalkWorld,
  x: number,
  y: number,
  footZ: number,
  yaw: number,
  pitch: number,
): WalkDoor | null {
  if (world.doors.length === 0) return null
  const cosP = Math.cos(pitch)
  const lookX = cosP * Math.cos(yaw)
  const lookY = cosP * Math.sin(yaw)
  const lookZ = Math.sin(pitch)
  const eyeZ = footZ + WALK_EYE_HEIGHT

  let best: WalkDoor | null = null
  let bestDist = Infinity
  for (const door of world.doors) {
    if (Math.abs(footZ - door.z0) > 0.75) continue
    const nearX = Math.max(door.x0, Math.min(x, door.x1))
    const nearY = Math.max(door.y0, Math.min(y, door.y1))
    const dist = Math.hypot(x - nearX, y - nearY)
    if (dist > WALK_DOOR_PROMPT_DIST) continue
    if (
      !rayHitsBox(
        x,
        y,
        eyeZ,
        lookX,
        lookY,
        lookZ,
        door.x0 - 0.28,
        door.y0 - 0.28,
        door.z0,
        door.x1 + 0.28,
        door.y1 + 0.28,
        door.z1,
        WALK_DOOR_PROMPT_DIST + 1.0,
      )
    ) {
      continue
    }
    if (dist < bestDist) {
      bestDist = dist
      best = door
    }
  }
  return best
}

function pointInLandingBox(box: WalkLandingBox, x: number, y: number, pad: number): boolean {
  if (x < box.x0 - pad || x > box.x1 + pad || y < box.y0 - pad || y > box.y1 + pad) return false
  if (box.cos === undefined) return true
  const dx = x - box.cx!
  const dy = y - box.cy!
  const lx = dx * box.cos + dy * box.sin!
  const ly = -dx * box.sin! + dy * box.cos
  return Math.abs(lx) <= box.halfW! + pad && Math.abs(ly) <= box.halfD! + pad
}

function pointInsideLiftCabin(lift: WalkLift, x: number, y: number, margin = 0.05): boolean {
  if (lift.cos !== undefined) {
    const dx = x - lift.cx
    const dy = y - lift.cy
    const lx = dx * lift.cos + dy * lift.sin!
    const ly = -dx * lift.sin! + dy * lift.cos
    return Math.abs(lx) <= lift.half - margin && Math.abs(ly) <= lift.half - margin
  }
  return (
    x >= lift.x + margin &&
    x <= lift.x + lift.size - margin &&
    y >= lift.y + margin &&
    y <= lift.y + lift.size - margin
  )
}

/** Stateful first-person player controller for Walk Mode. */
export class WalkSession {
  readonly world: WalkWorld
  x: number
  y: number
  footZ: number
  yaw: number
  pitch: number
  bobPhase = 0
  bobOffset = 0
  transport: WalkTransportKind = 'none'
  activeBeltId: string | null = null
  ridingTrainId: string | null = null
  private lastTrainX = 0
  private lastTrainY = 0
  private lastTrainFloorZ = 0
  private lastSafeX: number
  private lastSafeY: number
  private lastSafeFootZ: number
  liftSession: WalkLiftSession | null = null
  readonly doorTargets = new Map<string, number>()
  readonly doorOpen = new Map<string, number>()

  constructor(world: WalkWorld, x: number, y: number, footZ: number, yaw = 0, pitch = 0) {
    this.world = world
    this.x = x
    this.y = y
    this.footZ = footZ
    this.lastSafeX = x
    this.lastSafeY = y
    this.lastSafeFootZ = footZ
    this.yaw = yaw
    this.pitch = pitch
  }

  /** Rotate view by mouse delta (pixels or scaled radians). */
  lookBy(dx: number, dy: number, sensitivity = 0.0026): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return
    this.yaw -= dx * sensitivity
    const limit = Math.PI * 0.47
    this.pitch = Math.max(-limit, Math.min(limit, this.pitch - dy * sensitivity))
  }

  /** Eye position in document coordinates `(x, y, z)`. */
  eyePosition(): [number, number, number] {
    return [this.x, this.y, this.footZ + WALK_EYE_HEIGHT + this.bobOffset]
  }

  /** True while the elevator floor-selector modal is open (WASD + mouse pick a floor). */
  get isLiftSelecting(): boolean {
    return this.liftSession?.phase === 'selecting'
  }

  /** Toggle the door the camera is pointing at (`E`), returning true if a door was toggled. */
  interactDoor(): boolean {
    if (this.liftSession) return false
    const door = findNearbyDoor(this.world, this.x, this.y, this.footZ, this.yaw, this.pitch)
    if (!door) return false
    const curTarget = this.doorTargets.get(door.id) ?? 0
    const next = curTarget > 0.5 ? 0 : 1
    this.doorTargets.set(door.id, next)
    if (!this.doorOpen.has(door.id)) this.doorOpen.set(door.id, 0)
    return true
  }

  /** Context-sensitive `E` interaction: elevator when looking at/in a lift, otherwise open/close door. */
  interact(): boolean {
    if (this.interactElevator()) return true
    return this.interactDoor()
  }

  /** Active door animation overrides (`moduleId -> 0..1`) for the renderer. */
  doorOverrides(): ReadonlyMap<string, number> | null {
    return this.doorOpen.size > 0 ? this.doorOpen : null
  }

  /** Interactive elevator menu / confirmation triggered by pressing `E` or clicking prompt. */
  interactElevator(): boolean {
    if (this.liftSession) {
      const lift = this.world.liftsById.get(this.liftSession.liftId)
      if (!lift) return false
      if (this.liftSession.phase === 'selecting') {
        return this.confirmLiftSelection()
      }
      // Inside cabin after arriving: pressing E reopens the floor selector
      if (this.liftSession.phase === 'open') {
        const nextIdx =
          this.liftSession.currentLevelIndex + 1 < lift.levels.length
            ? this.liftSession.currentLevelIndex + 1
            : Math.max(0, this.liftSession.currentLevelIndex - 1)
        this.liftSession.selectedLevelIndex = nextIdx
        this.liftSession.phase = 'selecting'
        return true
      }
      return false
    }

    const near = findNearbyLift(this.world, this.x, this.y, this.footZ, this.yaw, this.pitch)
    if (!near) return false
    const lvl = near.lift.levels[near.levelIndex]
    const defaultTarget =
      near.levelIndex + 1 < near.lift.levels.length
        ? near.levelIndex + 1
        : Math.max(0, near.levelIndex - 1)
    this.liftSession = {
      liftId: near.lift.id,
      phase: 'selecting',
      currentSurfaceZ: lvl.surfaceZ,
      targetLevelIndex: near.levelIndex,
      currentLevelIndex: near.levelIndex,
      selectedLevelIndex: defaultTarget,
      door: 0,
      sideMask: lvl.doorMask || near.sideMask,
      inside: false,
      dir: 0,
      autoCloseTimer: 0,
    }
    return true
  }

  /** Move the highlighted floor in the elevator selector (`+1` = one floor up, `-1` = one floor down). */
  stepLiftSelection(delta: number): boolean {
    const sess = this.liftSession
    if (!sess || sess.phase !== 'selecting') return false
    const lift = this.world.liftsById.get(sess.liftId)
    if (!lift || lift.levels.length === 0) return false
    const len = lift.levels.length
    const step = delta >= 0 ? 1 : -1
    sess.selectedLevelIndex = ((sess.selectedLevelIndex + step) % len + len) % len
    return true
  }

  /** Directly highlight a floor index in the elevator selector (e.g. on mouse hover). */
  setLiftSelection(levelIndex: number): boolean {
    const sess = this.liftSession
    if (!sess || sess.phase !== 'selecting') return false
    const lift = this.world.liftsById.get(sess.liftId)
    if (!lift || levelIndex < 0 || levelIndex >= lift.levels.length) return false
    sess.selectedLevelIndex = levelIndex
    return true
  }

  /** Confirm the currently highlighted floor in the elevator selector. */
  confirmLiftSelection(): boolean {
    const sess = this.liftSession
    if (!sess || sess.phase !== 'selecting') return false
    return this.selectLiftFloor(sess.selectedLevelIndex)
  }

  /** Cancel the elevator floor selector (Esc) and return to normal walking. */
  cancelLiftSelection(): boolean {
    const sess = this.liftSession
    if (!sess || sess.phase !== 'selecting') return false
    if (sess.inside) {
      sess.phase = 'open'
    } else {
      this.liftSession = null
      this.transport = 'none'
    }
    return true
  }

  /** Choose a destination floor index (`0..levels.length-1`), teleport into fixed cabin position, and ride. */
  selectLiftFloor(levelIndex: number): boolean {
    const sess = this.liftSession
    if (!sess) return false
    const lift = this.world.liftsById.get(sess.liftId)
    if (!lift || levelIndex < 0 || levelIndex >= lift.levels.length) return false
    if (sess.phase === 'riding' || sess.phase === 'closing') return false
    if (levelIndex === sess.currentLevelIndex) {
      // Choosing the current floor cancels selection and returns to normal movement
      if (sess.inside) {
        sess.phase = 'open'
      } else {
        this.liftSession = null
        this.transport = 'none'
      }
      return true
    }
    // Teleport player to the fixed elevator cabin centre facing the destination door
    this.x = lift.cx
    this.y = lift.cy
    this.footZ = sess.currentSurfaceZ
    sess.inside = true
    const destLvl = lift.levels[levelIndex]
    const faceSign = destLvl.front ? 1 : destLvl.back ? -1 : (sess.sideMask & 2) && !(sess.sideMask & 1) ? -1 : 1
    this.yaw = Math.atan2(lift.doorDirY * faceSign, lift.doorDirX * faceSign)
    this.pitch = 0

    sess.targetLevelIndex = levelIndex
    sess.selectedLevelIndex = levelIndex
    sess.door = Math.max(sess.door, 0.75)
    sess.phase = 'closing'
    sess.dir = destLvl.surfaceZ >= sess.currentSurfaceZ ? 1 : -1
    return true
  }

  /** Current renderer override for the lift the player is operating, if any. */
  liftOverride(): WalkLiftOverride | null {
    const sess = this.liftSession
    if (!sess) return null
    const lift = this.world.liftsById.get(sess.liftId)
    if (!lift) return null
    return {
      id: lift.id,
      key: lift.key,
      cabinZ: sess.currentSurfaceZ,
      door: sess.door,
      sideMask: sess.sideMask,
      dir: sess.phase === 'riding' ? sess.dir : 0,
    }
  }

  /** Advance walking, stair climbing, escalator riding, elevator animation, and train boarding/riding by `dt` seconds. */
  step(dt: number, input: WalkInput, trains?: readonly WalkTrain[]): void {
    // 0a. Carry player seamlessly with the train they are aboard (even when dt is tiny or player stands still)
    if (this.ridingTrainId) {
      const riding = trains?.find((t) => t.id === this.ridingTrainId)
      if (riding) {
        this.x += riding.x - this.lastTrainX
        this.y += riding.y - this.lastTrainY
        this.footZ += riding.floorZ - this.lastTrainFloorZ
        this.lastTrainX = riding.x
        this.lastTrainY = riding.y
        this.lastTrainFloorZ = riding.floorZ
        // If standing in a doorway sill as the doors close, gently nudge inward into the cabin
        const dx = this.x - riding.x
        const dy = this.y - riding.y
        const lx = dx * riding.fx + dy * riding.fy
        const ly = -dx * riding.fy + dy * riding.fx
        if (Math.abs(ly) > riding.interiorHalfWidth) {
          const doorOpen = ly >= 0 ? riding.doorOpenPlus : riding.doorOpenMinus
          if (doorOpen < WALK_TRAIN_DOOR_OPEN_THRESHOLD) {
            const clampedLy = Math.sign(ly) * riding.interiorHalfWidth
            this.x = riding.x + lx * riding.fx - clampedLy * riding.fy
            this.y = riding.y + lx * riding.fy + clampedLy * riding.fx
          }
        }
      } else {
        // Train completed its run and despawned: safely return player to the platform where they boarded
        this.x = this.lastSafeX
        this.y = this.lastSafeY
        this.footZ = this.lastSafeFootZ
        this.ridingTrainId = null
        this.transport = 'none'
      }
    }

    const clampedDt = Math.max(0, Math.min(0.05, dt))
    if (clampedDt <= 0) return

    // 0b. Smoothly animate player-toggled swing doors (works even while station simulation is paused)
    if (this.doorTargets.size > 0) {
      for (const [id, target] of this.doorTargets) {
        const cur = this.doorOpen.get(id) ?? 0
        if (Math.abs(target - cur) <= 1e-4) {
          this.doorOpen.set(id, target)
        } else {
          const step = Math.sign(target - cur) * Math.min(Math.abs(target - cur), WALK_DOOR_SPEED * clampedDt)
          this.doorOpen.set(id, cur + step)
        }
      }
    }

    // 1. Update active elevator state machine
    if (this.liftSession) {
      this.stepLift(clampedDt, input)
      return
    }

    // 2. Compute desired horizontal velocity from WASD (+ Shift) in camera-facing axes
    const fwdX = Math.cos(this.yaw)
    const fwdY = Math.sin(this.yaw)
    const rightX = fwdY
    const rightY = -fwdX

    let moveX = fwdX * input.forward + rightX * input.right
    let moveY = fwdY * input.forward + rightY * input.right
    const moveMag = Math.hypot(moveX, moveY)
    const speed = input.sprint ? WALK_SPEED_SPRINT : WALK_SPEED_NORMAL
    if (moveMag > 1e-4) {
      const scale = Math.min(1, moveMag) * speed / moveMag
      moveX *= scale
      moveY *= scale
    } else {
      moveX = 0
      moveY = 0
    }

    // 3. Check if currently on an escalator or moving walkway
    const currentSurf = sampleWalkSurface(
      this.world,
      this.x,
      this.y,
      this.footZ,
      WALK_MAX_STEP_UP,
      WALK_MAX_STEP_DOWN,
      trains,
      this.ridingTrainId,
    )
    let beltVelX = 0
    let beltVelY = 0
    let activeBelt: WalkBelt | undefined
    if (currentSurf?.belt && currentSurf.beltCore) {
      activeBelt = currentSurf.belt
      this.activeBeltId = activeBelt.id
      if (input.playing) {
        beltVelX = activeBelt.dirX * WALK_BELT_SPEED
        beltVelY = activeBelt.dirY * WALK_BELT_SPEED
      }
      // On escalators/walkways, slightly dampen cross-belt motion to keep rider aligned between balustrades
      const alongUser = moveX * activeBelt.dirX + moveY * activeBelt.dirY
      const acrossUser = moveX * activeBelt.rightX + moveY * activeBelt.rightY
      moveX = activeBelt.dirX * alongUser + activeBelt.rightX * (acrossUser * 0.45)
      moveY = activeBelt.dirY * alongUser + activeBelt.rightY * (acrossUser * 0.45)
    } else {
      this.activeBeltId = null
    }

    const totalDx = (moveX + beltVelX) * clampedDt
    const totalDy = (moveY + beltVelY) * clampedDt

    // 4. Move with axis- and angled-wall sliding collision & cliff-edge safety
    const prevX = this.x
    const prevY = this.y
    const moved = this.tryMove(this.x + totalDx, this.y + totalDy, null, trains)
    if (!moved && (Math.abs(totalDx) > 1e-6 || Math.abs(totalDy) > 1e-6)) {
      // Slide along X or Y independently for 0°/90° wall hugging, then fall back to
      // rotated slide directions so players glide smoothly along angled walls (e.g. 45°).
      let slid = this.tryMove(this.x + totalDx, this.y, null, trains) ||
        this.tryMove(this.x, this.y + totalDy, null, trains)
      if (!slid) {
        const angles = [Math.PI / 6, -Math.PI / 6, Math.PI / 4, -Math.PI / 4, Math.PI / 3, -Math.PI / 3, (5 * Math.PI) / 12, -(5 * Math.PI) / 12]
        for (const a of angles) {
          const c = Math.cos(a), s = Math.sin(a)
          const sx = (totalDx * c - totalDy * s) * c
          const sy = (totalDx * s + totalDy * c) * c
          if (this.tryMove(this.x + sx, this.y + sy, null, trains)) {
            slid = true
            break
          }
        }
      }
      void slid
    }

    // 5. Update transport status, riding train lock, and subtle head bob
    const afterSurf = sampleWalkSurface(
      this.world,
      this.x,
      this.y,
      this.footZ,
      WALK_MAX_STEP_UP,
      WALK_MAX_STEP_DOWN,
      trains,
      this.ridingTrainId,
    )
    this.transport = afterSurf?.kind ?? 'none'
    if (afterSurf?.train) {
      if (this.ridingTrainId !== afterSurf.train.id) {
        this.ridingTrainId = afterSurf.train.id
        this.lastTrainX = afterSurf.train.x
        this.lastTrainY = afterSurf.train.y
        this.lastTrainFloorZ = afterSurf.train.floorZ
      }
    } else {
      this.ridingTrainId = null
      this.lastSafeX = this.x
      this.lastSafeY = this.y
      this.lastSafeFootZ = this.footZ
    }
    const distWalked = Math.hypot(this.x - prevX - beltVelX * clampedDt, this.y - prevY - beltVelY * clampedDt)
    if (distWalked > 1e-4 && this.transport !== 'escalator-up' && this.transport !== 'escalator-down') {
      this.bobPhase += distWalked * 3.8
      this.bobOffset = Math.sin(this.bobPhase) * 0.022
    } else {
      this.bobOffset *= Math.max(0, 1 - clampedDt * 10)
    }
  }

  private stepLift(dt: number, input: WalkInput): void {
    const sess = this.liftSession!
    const lift = this.world.liftsById.get(sess.liftId)
    if (!lift) {
      this.liftSession = null
      return
    }
    this.transport = 'lift'
    this.bobOffset *= Math.max(0, 1 - dt * 10)

    if (sess.phase === 'selecting') {
      // Hold player frozen while choosing a floor; smoothly open the landing doors as visual cue.
      sess.door = Math.min(1, sess.door + dt / WALK_LIFT_DOOR_TIME)
      return
    }

    if (sess.phase === 'open') {
      sess.door = Math.min(1, sess.door + dt / WALK_LIFT_DOOR_TIME)
      // Arrived at destination floor: player can walk straight out of the open cabin onto the floor.
      const fwdX = Math.cos(this.yaw)
      const fwdY = Math.sin(this.yaw)
      const rightX = fwdY
      const rightY = -fwdX
      let mx = fwdX * input.forward + rightX * input.right
      let my = fwdY * input.forward + rightY * input.right
      const mag = Math.hypot(mx, my)
      if (mag > 1e-4) {
        const speed = input.sprint ? WALK_SPEED_SPRINT * 0.75 : WALK_SPEED_NORMAL
        const sc = Math.min(1, mag) * speed / mag
        mx *= sc * dt
        my *= sc * dt
        const canCross = sess.door >= 0.35
        if (!this.tryMoveInLiftMode(lift, sess, this.x + mx, this.y + my, canCross)) {
          if (!this.tryMoveInLiftMode(lift, sess, this.x + mx, this.y, canCross)) {
            this.tryMoveInLiftMode(lift, sess, this.x, this.y + my, canCross)
          }
        }
      }
      const nowInside = pointInsideLiftCabin(lift, this.x, this.y, 0.02)
      sess.inside = nowInside
      // Once the player steps out past the threshold onto the destination floor, release lift control cleanly.
      if (!nowInside) {
        const distFromShaft = Math.hypot(this.x - lift.cx, this.y - lift.cy)
        if (distFromShaft > lift.half + 0.45) {
          this.liftSession = null
          this.transport = 'none'
        }
      }
      return
    }

    if (sess.phase === 'closing') {
      sess.door = Math.max(0, sess.door - dt / WALK_LIFT_DOOR_TIME)
      if (sess.inside) {
        this.x = lift.cx
        this.y = lift.cy
        this.footZ = sess.currentSurfaceZ
      }
      if (sess.door <= 0) {
        if (!sess.inside || sess.targetLevelIndex === sess.currentLevelIndex) {
          this.liftSession = null
          this.transport = 'none'
          return
        }
        sess.phase = 'riding'
      }
      return
    }

    if (sess.phase === 'riding') {
      const targetLvl = lift.levels[sess.targetLevelIndex]
      const targetZ = targetLvl.surfaceZ
      const diff = targetZ - sess.currentSurfaceZ
      const step = Math.sign(diff) * Math.min(Math.abs(diff), WALK_LIFT_SPEED * dt)
      sess.currentSurfaceZ += step
      // Lock player to fixed elevator cabin centre while riding (camera remains free to rotate via mouse).
      this.x = lift.cx
      this.y = lift.cy
      this.footZ = sess.currentSurfaceZ

      if (Math.abs(targetZ - sess.currentSurfaceZ) < 1e-3) {
        sess.currentSurfaceZ = targetZ
        this.footZ = targetZ
        sess.currentLevelIndex = sess.targetLevelIndex
        sess.sideMask = targetLvl.doorMask || 1
        sess.dir = 0
        sess.phase = 'open'
      }
    }
  }

  private tryMoveInLiftMode(lift: WalkLift, sess: WalkLiftSession, nx: number, ny: number, canCrossThreshold: boolean): boolean {
    const insideOrSill = pointInsideLiftCabin(lift, nx, ny, canCrossThreshold ? -0.08 : 0.02)
    if (insideOrSill) {
      // Keep inside shaft walls except on open door sides (bridging the 8 cm threshold sill cleanly)
      const pad = WALK_RADIUS + 0.12
      const relX = nx - lift.cx
      const relY = ny - lift.cy
      const along = relX * lift.doorDirX + relY * lift.doorDirY
      const across = Math.abs(relX * lift.doorDirY - relY * lift.doorDirX)
      if (across > lift.half - pad) return false
      const lvl = lift.levels[sess.currentLevelIndex]
      const maxFront = canCrossThreshold && lvl.front ? lift.half + 0.12 : lift.half - pad
      const maxBack = canCrossThreshold && lvl.back ? lift.half + 0.12 : lift.half - pad
      if (along > maxFront || along < -maxBack) return false
      this.x = nx
      this.y = ny
      this.footZ = sess.currentSurfaceZ
      return true
    }
    if (!canCrossThreshold && sess.inside) return false
    return this.tryMove(nx, ny, lift.id)
  }

  private tryMove(nx: number, ny: number, ignoreLiftId: string | null, trains?: readonly WalkTrain[]): boolean {
    const surf = sampleWalkSurface(
      this.world,
      nx,
      ny,
      this.footZ,
      WALK_MAX_STEP_UP,
      WALK_MAX_STEP_DOWN,
      trains,
      this.ridingTrainId,
    )
    if (!surf) return false
    if (!(surf.kind === 'train' && surf.trainInsideBody)) {
      const onRamp =
        surf.kind !== 'none' ||
        this.transport === 'stair' ||
        this.transport === 'escalator-up' ||
        this.transport === 'escalator-down' ||
        this.transport === 'walkway'
      if (!hasClearHeadroom(this.world, nx, ny, surf.z, ignoreLiftId, onRamp, this.doorOpen)) return false
    }
    this.x = nx
    this.y = ny
    this.footZ = surf.z
    return true
  }

  /** Snapshot lightweight HUD state for React / Unity UI overlay. */
  hudState(): WalkHudState {
    const meta = nearestFloorMeta(this.footZ - 1, this.world.floors, this.world.levelBase, this.world.storeyHeight)
    let activeLift: WalkHudState['activeLift'] = null
    let nearbyLift: WalkHudState['nearbyLift'] = null
    let nearbyDoor: WalkHudState['nearbyDoor'] = null

    if (this.liftSession) {
      const lift = this.world.liftsById.get(this.liftSession.liftId)
      if (lift) {
        activeLift = {
          id: lift.id,
          phase: this.liftSession.phase,
          inside: this.liftSession.inside,
          dir: this.liftSession.dir,
          currentLevelIndex: this.liftSession.currentLevelIndex,
          targetLevelIndex: this.liftSession.targetLevelIndex,
          selectedLevelIndex: this.liftSession.selectedLevelIndex,
          levels: lift.levels.map((lvl, index) => ({
            index,
            cellZ: lvl.cellZ,
            label: lvl.label,
            current: index === this.liftSession!.currentLevelIndex,
            target:
              index === this.liftSession!.targetLevelIndex &&
              (this.liftSession!.phase === 'closing' || this.liftSession!.phase === 'riding'),
          })),
        }
      }
    } else {
      const near = findNearbyLift(this.world, this.x, this.y, this.footZ, this.yaw, this.pitch)
      if (near) {
        nearbyLift = {
          id: near.lift.id,
          canEnter: true,
          currentLevelIndex: near.levelIndex,
          levels: near.lift.levels.map((lvl, index) => ({
            index,
            cellZ: lvl.cellZ,
            label: lvl.label,
            current: index === near.levelIndex,
          })),
        }
      } else {
        const door = findNearbyDoor(this.world, this.x, this.y, this.footZ, this.yaw, this.pitch)
        if (door) {
          const target = this.doorTargets.get(door.id) ?? 0
          nearbyDoor = { id: door.id, open: target > 0.5 }
        }
      }
    }

    return {
      x: this.x,
      y: this.y,
      footZ: this.footZ,
      floorLabel: meta.floorLabel,
      floorZ: meta.floorZ,
      transport: this.transport,
      nearbyLift,
      nearbyDoor,
      activeLift,
    }
  }
}

function isWalkableHighlightHeadroomBlocked(world: WalkWorld, x: number, y: number, z: number): boolean {
  for (let dz = 1; dz <= 2; dz++) {
    const cz = z + dz
    const above = world.cells.get(packKey(x, y, cz))
    if (above) {
      if (
        above.fill !== 'void' &&
        !shapeOf(above) &&
        !cellHasTag(above, 'suspended-ceiling') &&
        !cellHasTag(above, 'opening-ceiling')
      ) {
        return true
      }
      continue
    }
    if (cz === GROUND_Z && !world.groundHoles.has(packKey(x, y, GROUND_Z))) {
      return true
    }
  }
  return false
}

const SKIP_GROUND_HIGHLIGHT_TYPES = new Set([
  'track',
  'building',
  'roof',
  'stair',
  'escalator',
  'walkway',
  'lift',
  'exit',
  'tunnel-fixture',
])

/**
 * Collect walkable flat-ground cell centres for the Google Maps blue drop-in highlight.
 * In normal editing view (`allFloors = false`), highlights every walkable flat surface
 * anywhere within the active storey band (not just at `activeZ`), including modules
 * placed directly onto virtual street ground at `z = 0`;
 * in Camera Mode (`allFloors = true`), highlights every walkable flat surface across all levels.
 */
export function walkableDropHighlightCells(
  world: WalkWorld,
  activeZ: number,
  allFloors = false,
): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = []
  const seen = new Set<number>()
  const activeBand = floorBand(activeZ, world.floors, world.levelBase, world.storeyHeight)
  const tryEmit = (x: number, y: number, z: number, cell?: Cell): void => {
    const k = packKey(x, y, z)
    if (seen.has(k)) return
    if (!isSolidFloorCell(world, x, y, z)) return
    if (isWalkableHighlightHeadroomBlocked(world, x, y, z)) return
    seen.add(k)
    const lift = world.surfaceLifts.get(k) ?? 0
    const [cx, cy] = cell?.plan ? cellWorldCentroid(cell) : [x + 0.5, y + 0.5]
    out.push([cx, cy, z + 1.03 + lift])
  }
  for (const c of world.cells.values()) {
    if (c.fill === 'void') continue
    if (
      !allFloors &&
      floorBandOrGround(c.z, world.floors, world.levelBase, world.storeyHeight) !== activeBand
    ) {
      continue
    }
    if (c.z !== GROUND_Z && isWallBlock(c)) continue
    tryEmit(c.x, c.y, c.z, c)
  }
  if (world.exitPads.size > 0) {
    for (const m of world.modules) {
      if (m.type !== 'exit' || !isExitHeadHouse(m)) continue
      for (const [x, y, z] of exitFootprintCells(m)) {
        if (
          !allFloors &&
          floorBandOrGround(z, world.floors, world.levelBase, world.storeyHeight) !== activeBand
        ) {
          continue
        }
        const pk = packKey(x, y, z)
        if (!world.exitPads.has(pk) || seen.has(pk)) continue
        seen.add(pk)
        const lift = world.surfaceLifts.get(pk) ?? 0
        out.push([x + 0.5, y + 0.5, z + 1.03 + lift])
      }
    }
  }
  if (
    allFloors ||
    floorBandOrGround(GROUND_Z, world.floors, world.levelBase, world.storeyHeight) === activeBand
  ) {
    for (const m of world.modules) {
      if (m.z !== GROUND_Z || SKIP_GROUND_HIGHLIGHT_TYPES.has(m.type)) continue
      if (isOutdoorSurface(m)) {
        tryEmit(m.x, m.y, GROUND_Z)
        continue
      }
      if (m.type === 'road') {
        for (let dx = 0; dx < m.w; dx++) {
          for (let dy = 0; dy < m.d; dy++) {
            tryEmit(m.x + dx, m.y + dy, GROUND_Z)
          }
        }
        continue
      }
      for (const [x, y] of moduleFootprint(m)) {
        tryEmit(x, y, GROUND_Z)
      }
    }
  }
  return out
}

/** Merged axis-aligned walkable highlight quad `[x0, y0, w, d, topZ]` in document metres. */
export type WalkDropHighlightRect = [number, number, number, number, number]

const MAX_DENSE_HIGHLIGHT_GRID = 4_000_000

interface HighlightPlaneBuf {
  readonly z: number
  xs: Int32Array
  ys: Int32Array
  len: number
  minX: number
  maxX: number
  minY: number
  maxY: number
}

function pushPlanePoint(
  planes: Map<number, HighlightPlaneBuf>,
  x: number,
  y: number,
  topZ: number,
): void {
  const zKey = Math.round(topZ * 100)
  let p = planes.get(zKey)
  if (!p) {
    p = {
      z: topZ,
      xs: new Int32Array(256),
      ys: new Int32Array(256),
      len: 0,
      minX: x,
      maxX: x,
      minY: y,
      maxY: y,
    }
    planes.set(zKey, p)
  }
  const n = p.len
  if (n === p.xs.length) {
    const nextCap = n * 2
    const nextXs = new Int32Array(nextCap)
    const nextYs = new Int32Array(nextCap)
    nextXs.set(p.xs)
    nextYs.set(p.ys)
    p.xs = nextXs
    p.ys = nextYs
  }
  p.xs[n] = x
  p.ys[n] = y
  p.len = n + 1
  if (x < p.minX) p.minX = x
  else if (x > p.maxX) p.maxX = x
  if (y < p.minY) p.minY = y
  else if (y > p.maxY) p.maxY = y
}

function packXY(x: number, y: number): number {
  return (y + 32768) * 65536 + (x + 32768)
}

function mergePlanesToRects(planes: Map<number, HighlightPlaneBuf>): WalkDropHighlightRect[] {
  const out: WalkDropHighlightRect[] = []
  for (const p of planes.values()) {
    const { z, xs, ys, len, minX, maxX, minY, maxY } = p
    if (len === 0) continue
    const gridW = maxX - minX + 1
    const gridH = maxY - minY + 1
    if (gridW > 0 && gridH > 0 && gridW * gridH <= MAX_DENSE_HIGHLIGHT_GRID) {
      const grid = new Uint8Array(gridW * gridH)
      for (let i = 0; i < len; i++) {
        grid[(ys[i] - minY) * gridW + (xs[i] - minX)] = 1
      }
      for (let y = 0; y < gridH; y++) {
        const rowOff = y * gridW
        for (let x = 0; x < gridW; x++) {
          if (grid[rowOff + x] === 0) continue
          let w = 1
          while (x + w < gridW && grid[rowOff + x + w] === 1) w++
          let d = 1
          outer: while (y + d < gridH) {
            const nextOff = (y + d) * gridW + x
            for (let dx = 0; dx < w; dx++) {
              if (grid[nextOff + dx] === 0) break outer
            }
            d++
          }
          for (let dy = 0; dy < d; dy++) {
            const clearOff = (y + dy) * gridW + x
            grid.fill(0, clearOff, clearOff + w)
          }
          out.push([minX + x, minY + y, w, d, z])
          x += w - 1
        }
      }
      continue
    }
    // Sparse fallback for extreme coordinate spans
    const remaining = new Set<number>()
    const coords: Array<[number, number]> = []
    for (let i = 0; i < len; i++) {
      const pk = packXY(xs[i], ys[i])
      if (remaining.has(pk)) continue
      remaining.add(pk)
      coords.push([xs[i], ys[i]])
    }
    coords.sort((a, b) => (a[1] - b[1]) || (a[0] - b[0]))
    for (let i = 0; i < coords.length; i++) {
      const [x0, y0] = coords[i]
      if (!remaining.has(packXY(x0, y0))) continue
      let w = 1
      while (remaining.has(packXY(x0 + w, y0))) w++
      let d = 1
      outer: while (true) {
        const ny = y0 + d
        for (let dx = 0; dx < w; dx++) {
          if (!remaining.has(packXY(x0 + dx, ny))) break outer
        }
        d++
      }
      for (let dy = 0; dy < d; dy++) {
        const py = y0 + dy
        for (let dx = 0; dx < w; dx++) {
          remaining.delete(packXY(x0 + dx, py))
        }
      }
      out.push([x0, y0, w, d, z])
    }
  }
  return out
}

/**
 * Greedily merge 1×1 m walkable highlight cells on each elevation plane into maximal
 * non-overlapping rectangles `[x0, y0, w, d, topZ]` to slash GPU instances/triangles
 * by ~50–300× on large stations.
 */
export function mergeWalkDropHighlightRects(
  cells: ReadonlyArray<[number, number, number]>,
): WalkDropHighlightRect[] {
  if (cells.length === 0) return []
  const planes = new Map<number, HighlightPlaneBuf>()
  for (let i = 0; i < cells.length; i++) {
    const [cx, cy, topZ] = cells[i]
    pushPlanePoint(planes, Math.floor(cx), Math.floor(cy), topZ)
  }
  return mergePlanesToRects(planes)
}

/**
 * Collect greedily merged walkable highlight rectangles directly into dense per-plane
 * grids (using dense per-Z headroom bitmaps to avoid hundreds of thousands of Map.get
 * hash lookups) and cache per storey band on the immutable `WalkWorld`.
 */
export function walkableDropHighlightRects(
  world: WalkWorld,
  activeZ: number,
  allFloors = false,
): WalkDropHighlightRect[] {
  const activeBand = floorBand(activeZ, world.floors, world.levelBase, world.storeyHeight)
  const cacheKey = allFloors ? 0x7fffffff : activeBand
  const cached = world.highlightRectCache.get(cacheKey)
  if (cached) return cached

  const planes = new Map<number, HighlightPlaneBuf>()
  const hasLifts = world.surfaceLifts.size > 0
  const cellList = world.cellList

  // Build compact per-Z full-solid occupancy bitmaps when cell XY span fits in dense grids.
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (let i = 0; i < cellList.length; i++) {
    const c = cellList[i]
    if (c.x < minX) minX = c.x
    if (c.x > maxX) maxX = c.x
    if (c.y < minY) minY = c.y
    if (c.y > maxY) maxY = c.y
  }
  const gw = Number.isFinite(minX) ? (maxX - minX + 1) : 0
  const gh = Number.isFinite(minY) ? (maxY - minY + 1) : 0
  const useDenseHeadroom = gw > 0 && gh > 0 && gw * gh <= MAX_DENSE_HIGHLIGHT_GRID
  let fullSolidByZ: Map<number, Uint8Array> | null = null
  let hasCellZ0: Uint8Array | null = null
  let holeZ0: Uint8Array | null = null
  let exitPadZ0: Uint8Array | null = null
  if (useDenseHeadroom) {
    fullSolidByZ = new Map()
    const gridSize = gw * gh
    for (let i = 0; i < cellList.length; i++) {
      const c = cellList[i]
      const idx = (c.y - minY) * gw + (c.x - minX)
      if (c.z === GROUND_Z) {
        if (!hasCellZ0) hasCellZ0 = new Uint8Array(gridSize)
        hasCellZ0[idx] = 1
      }
      if (c.fill !== 'void') {
        const tags = c.tags
        let full = true
        if (tags && tags.length > 0) {
          for (let ti = 0; ti < tags.length; ti++) {
            const t = tags[ti]
            if (
              t === 'suspended-ceiling' ||
              t === 'opening-ceiling' ||
              t.startsWith('half-wall:') ||
              t.startsWith('half-corner:') ||
              t.startsWith('cuts:') ||
              t.startsWith('tri-')
            ) {
              full = false
              break
            }
          }
        }
        if (full) {
          let layer = fullSolidByZ.get(c.z)
          if (!layer) {
            layer = new Uint8Array(gridSize)
            fullSolidByZ.set(c.z, layer)
          }
          layer[idx] = 1
        }
      }
    }
    const holeXY = world.groundHoleXY
    if (holeXY.length > 0) {
      holeZ0 = new Uint8Array(gridSize)
      for (let i = 0; i < holeXY.length; i += 2) {
        const hx = holeXY[i], hy = holeXY[i + 1]
        if (hx >= minX && hx <= maxX && hy >= minY && hy <= maxY) {
          holeZ0[(hy - minY) * gw + (hx - minX)] = 1
        }
      }
    }
  }

  const headroomBlocked = (x: number, y: number, z: number): boolean => {
    if (fullSolidByZ && x >= minX && x <= maxX && y >= minY && y <= maxY) {
      const idx = (y - minY) * gw + (x - minX)
      const z1 = z + 1
      const l1 = fullSolidByZ.get(z1)
      if (l1 && l1[idx] !== 0) return true
      if (z1 === GROUND_Z && (!hasCellZ0 || hasCellZ0[idx] === 0) && (!holeZ0 || holeZ0[idx] === 0)) {
        return true
      }
      const z2 = z + 2
      const l2 = fullSolidByZ.get(z2)
      if (l2 && l2[idx] !== 0) return true
      if (z2 === GROUND_Z && (!hasCellZ0 || hasCellZ0[idx] === 0) && (!holeZ0 || holeZ0[idx] === 0)) {
        return true
      }
      return false
    }
    return isWalkableHighlightHeadroomBlocked(world, x, y, z)
  }

  const liftZs = world.liftZs
  for (let i = 0; i < cellList.length; i++) {
    const c = cellList[i]
    if (c.fill === 'void') continue
    if (
      !allFloors &&
      floorBandOrGround(c.z, world.floors, world.levelBase, world.storeyHeight) !== activeBand
    ) {
      continue
    }
    if (c.z !== GROUND_Z && isWallBlock(c)) continue
    if (!isSolidFloorCellDirect(c)) continue
    if (headroomBlocked(c.x, c.y, c.z)) continue
    const lift = hasLifts && liftZs.has(c.z) ? (world.surfaceLifts.get(packKey(c.x, c.y, c.z)) ?? 0) : 0
    pushPlanePoint(planes, c.x, c.y, c.z + 1.03 + lift)
  }

  if (world.exitPads.size > 0) {
    if (useDenseHeadroom) exitPadZ0 = new Uint8Array(gw * gh)
    for (let i = 0; i < world.modules.length; i++) {
      const m = world.modules[i]
      if (m.type !== 'exit' || !isExitHeadHouse(m)) continue
      for (const [x, y, z] of exitFootprintCells(m)) {
        if (
          !allFloors &&
          floorBandOrGround(z, world.floors, world.levelBase, world.storeyHeight) !== activeBand
        ) {
          continue
        }
        const pk = packKey(x, y, z)
        if (!world.exitPads.has(pk)) continue
        if (exitPadZ0 && z === GROUND_Z && x >= minX && x <= maxX && y >= minY && y <= maxY) {
          exitPadZ0[(y - minY) * gw + (x - minX)] = 1
        }
        const lift = hasLifts ? (world.surfaceLifts.get(pk) ?? 0) : 0
        pushPlanePoint(planes, x, y, z + 1.03 + lift)
      }
    }
  }

  if (
    allFloors ||
    floorBandOrGround(GROUND_Z, world.floors, world.levelBase, world.storeyHeight) === activeBand
  ) {
    const layer1 = fullSolidByZ?.get(1) ?? null
    const layer2 = fullSolidByZ?.get(2) ?? null
    const hasHoles = world.groundHoles.size > 0
    const tryGround = (x: number, y: number, knownLift?: number): void => {
      if (useDenseHeadroom && x >= minX && x <= maxX && y >= minY && y <= maxY) {
        const idx = (y - minY) * gw + (x - minX)
        if (hasCellZ0 && hasCellZ0[idx] !== 0) return
        if (exitPadZ0 && exitPadZ0[idx] !== 0) return
        if (layer1 && layer1[idx] !== 0) return
        if (layer2 && layer2[idx] !== 0) return
        if (holeZ0 && holeZ0[idx] !== 0) return
        const lift = knownLift !== undefined
          ? knownLift
          : (hasLifts && liftZs.has(GROUND_Z) ? (world.surfaceLifts.get(packKey(x, y, GROUND_Z)) ?? 0) : 0)
        pushPlanePoint(planes, x, y, GROUND_Z + 1.03 + lift)
        return
      }
      const k = packKey(x, y, GROUND_Z)
      if (world.cells.has(k)) return
      if (hasHoles && world.groundHoles.has(k)) return
      if (isWalkableHighlightHeadroomBlocked(world, x, y, GROUND_Z)) return
      const lift = knownLift !== undefined
        ? knownLift
        : (hasLifts ? (world.surfaceLifts.get(k) ?? 0) : 0)
      pushPlanePoint(planes, x, y, GROUND_Z + 1.03 + lift)
    }
    for (let i = 0; i < world.modules.length; i++) {
      const m = world.modules[i]
      if (m.z !== GROUND_Z || SKIP_GROUND_HIGHLIGHT_TYPES.has(m.type)) continue
      if (isOutdoorSurface(m)) {
        const flat = (m.cfg as { flat?: boolean } | undefined)?.flat === true
        tryGround(m.x, m.y, flat ? 0 : 0.10)
        continue
      }
      if (m.type === 'road') {
        for (let dx = 0; dx < m.w; dx++) {
          for (let dy = 0; dy < m.d; dy++) {
            tryGround(m.x + dx, m.y + dy, 0)
          }
        }
        continue
      }
      for (const [x, y] of moduleFootprint(m)) {
        tryGround(x, y)
      }
    }
  }

  const rects = mergePlanesToRects(planes)
  world.highlightRectCache.set(cacheKey, rects)
  return rects
}
