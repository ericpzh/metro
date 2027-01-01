// Track bed builder. Lane E split of render/models.ts: moved verbatim, see PieceBuilder.ts.

import * as THREE from 'three'
import { modelNeighbours } from '../../modelNeighbours.ts'
import { RAIL_CENTRE_OFFSET, TRACK_BED_DROP } from '../../../sim/constants.ts'
import { floorSpeed } from '../../../sim/finishes.ts'
import { GROUND_Z, groundHoleReader } from '../../../sim/ground.ts'
import { STOCK, TRAIN_ORIGIN_Z, trainOriginForScale, trainScaleForStorey } from '../../../sim/stock.ts'
import { PieceBuilder, slab, finishSlab } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { BRIDGE_DECK_DEPTH, GROUND_TRACK_MAX_Z, bridgeBarrierTop } from '../../../sim/structures.ts'
import { turnoutAt, bridgeStopperEnd, platformAlightSide, platformBoardSide, platformSideAllowed, rotateLocal, terminalApproachSignForTrack, thirdRailSide, trackBedStyle, trackCatenaryStyle, trackSideFixtureOffset, trackCeilingUnderside } from '../../../sim/track.ts'
import { shapeOf, shapeRectangles, type Cell, type LineDef, type Module } from '../../../sim/types.ts'
import { buildTrackCatenary } from './CatenaryModel.ts'
import { buildBallastTrackDetails } from './BallastTrackModel.ts'
import { buildTrackDetails } from './TrackDetails.ts'
import { buildTurnout } from './TurnoutModel.ts'
import { buildTrackStopper } from './TrackStopper.ts'
import { buildBridgeNoiseBarrier } from './BridgeNoiseBarrier.ts'
import { bridgeBarrierCaps, neighboringGantryPosts, trackGantryLayout } from './TrackGantry.ts'
import type { NoiseBarrierCaps } from '../../../sim/noiseBarriers.ts'
import { buildBridgeEdgeConcrete } from './BridgeEdgeConcrete.ts'
import { buildBridgeRailing } from './BridgeRailing.ts'
import { hasRoundTunnel, TUNNEL_CENTRE, TUNNEL_RADIUS, tunnelCasing } from '../../../sim/tunnel.ts'
import { buildRoundTunnel } from './TunnelModel.ts'

/* ------------------------------------------------------------------ track */

const UTURN_STROKE = 0.28
const UTURN_OUTER_R = 0.86
const UTURN_INNER_R = UTURN_OUTER_R - UTURN_STROKE
const UTURN_MID_R = (UTURN_OUTER_R + UTURN_INNER_R) / 2
const UTURN_BEND_X = 0.55
const UTURN_TAIL_X = -1.25
const UTURN_HEAD_BASE = -0.60
const UTURN_TIP_X = -1.55
const UTURN_HEAD_HALF = 0.48
const UTURN_ARC_SEGMENTS = 12

/**
 * A flat U-turn arrow lying on the bed for `terminal` (`尽头`) platforms and
 * their two-way extensions. For `inboundSign = +1` (`flip = false`), the entry
 * leg enters from −x along −y, curves 180° around the +x dead-end, and exits
 * with an arrowhead pointing −x along +y; `flip = true` rotates 180° for
 * `inboundSign = −1`.
 */
function buildUTurnArrow(mat: THREE.Material, x: number, y: number, z: number, flip: boolean): THREE.Group {
  const g = new THREE.Group()
  const shape = new THREE.Shape()
  // Start at outer edge of incoming leg tail (-x, -outerR) and trace counter-clockwise.
  shape.moveTo(UTURN_TAIL_X, -UTURN_OUTER_R)
  shape.lineTo(UTURN_BEND_X, -UTURN_OUTER_R)
  for (let i = 1; i <= UTURN_ARC_SEGMENTS; i++) {
    const a = -Math.PI / 2 + (Math.PI * i) / UTURN_ARC_SEGMENTS
    shape.lineTo(UTURN_BEND_X + Math.cos(a) * UTURN_OUTER_R, Math.sin(a) * UTURN_OUTER_R)
  }
  shape.lineTo(UTURN_HEAD_BASE, UTURN_OUTER_R)
  shape.lineTo(UTURN_HEAD_BASE, UTURN_MID_R + UTURN_HEAD_HALF)
  shape.lineTo(UTURN_TIP_X, UTURN_MID_R)
  shape.lineTo(UTURN_HEAD_BASE, UTURN_MID_R - UTURN_HEAD_HALF)
  shape.lineTo(UTURN_HEAD_BASE, UTURN_INNER_R)
  shape.lineTo(UTURN_BEND_X, UTURN_INNER_R)
  for (let i = UTURN_ARC_SEGMENTS - 1; i >= 0; i--) {
    const a = -Math.PI / 2 + (Math.PI * i) / UTURN_ARC_SEGMENTS
    shape.lineTo(UTURN_BEND_X + Math.cos(a) * UTURN_INNER_R, Math.sin(a) * UTURN_INNER_R)
  }
  shape.lineTo(UTURN_TAIL_X, -UTURN_INNER_R)
  shape.closePath()
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat)
  g.add(mesh)
  g.position.set(x, y, z)
  if (flip) g.rotation.z = Math.PI
  return g
}

/**
 * A flat arrow lying on the bed, pointing along local +x (or −x when `flip`).
 * Used by placement ghosts and terminal hover/selection overlays so the player
 * sees which way the track's service runs before and after committing.
 */
function buildDirectionArrow(mat: THREE.Material, x: number, y: number, z: number, flip: boolean): THREE.Group {
  const g = new THREE.Group()
  const shape = new THREE.Shape()
  // A bold arrow: shaft from −1.1 to 0.4, head reaching 1.6, ~1.4 m across.
  const shaft = 0.22
  const headBase = 0.4
  const headHalf = 0.72
  shape.moveTo(-1.1, -shaft)
  shape.lineTo(headBase, -shaft)
  shape.lineTo(headBase, -headHalf)
  shape.lineTo(1.6, 0)
  shape.lineTo(headBase, headHalf)
  shape.lineTo(headBase, shaft)
  shape.lineTo(-1.1, shaft)
  shape.closePath()
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat)
  g.add(mesh)
  g.position.set(x, y, z)
  // The shape lies flat on the bed; flip it 180° for a −x run.
  if (flip) g.rotation.z = Math.PI
  return g
}

function appendTrackDirectionArrows(
  target: THREE.Group,
  mat: THREE.Material,
  mod: Extract<Module, { type: 'track' }>,
  modules: readonly Module[] | undefined,
  arrowZ: number,
  tagMesh?: (mesh: THREE.Mesh, role: 'u-turn' | 'single', inboundSign: 1 | -1) => void,
): void {
  const d = mod.d ?? 1
  const cy = (d - 1) / 2
  const flip = mod.cfg.dir === 'down'
  const count = Math.max(1, Math.min(8, Math.round(mod.w / 18)))
  const inbound = mod.cfg.dir === 'terminal' ? terminalApproachSignForTrack(mod, modules) : (flip ? -1 : 1)
  for (let i = 0; i < count; i++) {
    const x = ((i + 0.5) / count) * mod.w - 0.5
    if (mod.cfg.dir === 'terminal') {
      const uturn = buildUTurnArrow(mat, x, cy, arrowZ, inbound < 0)
      if (tagMesh) {
        uturn.traverse(o => { if ((o as THREE.Mesh).isMesh) tagMesh(o as THREE.Mesh, 'u-turn', inbound) })
      }
      target.add(uturn)
    } else {
      const {shift,slope}=turnoutAt(mod,x)
      const arrow = buildDirectionArrow(mat, x, cy+shift, arrowZ, flip)
      arrow.rotation.z+=Math.atan(slope)
      if (tagMesh) {
        arrow.traverse(o => { if ((o as THREE.Mesh).isMesh) tagMesh(o as THREE.Mesh, 'single', inbound) })
      }
      target.add(arrow)
    }
  }
}

function buildSideFlowArrow(mat: THREE.Material, x: number, y: number, z: number, angleZ: number): THREE.Mesh {
  const shape = new THREE.Shape()
  const shaft = 0.14
  const headBase = 0.12
  const headHalf = 0.36
  shape.moveTo(-0.52, -shaft)
  shape.lineTo(headBase, -shaft)
  shape.lineTo(headBase, -headHalf)
  shape.lineTo(0.64, 0)
  shape.lineTo(headBase, headHalf)
  shape.lineTo(headBase, shaft)
  shape.lineTo(-0.52, shaft)
  shape.closePath()
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat)
  mesh.position.set(x, y, z)
  mesh.rotation.z = angleZ
  return mesh
}

function appendPlatformDoorFlowArrows(
  target: THREE.Group,
  boardMat: THREE.Material,
  alightMat: THREE.Material,
  mod: Extract<Module, { type: 'track' }>,
  modules: readonly Module[],
  lines?: readonly LineDef[],
): boolean {
  if (mod.cfg.tunnel || mod.cfg.bridge) return false
  const line = lines?.find((l) => l.id === mod.cfg.line)
  const lineHasPsd = line?.psd !== 'none'
  let hasLeft = false
  let hasRight = false
  for (const m of modules) {
    if (m.type !== 'platform-edge' || m.cfg.from !== mod.id) continue
    if (lineHasPsd && m.cfg.psd === 'none') continue
    if (m.cfg.side === 'left') hasLeft = true
    else hasRight = true
  }
  if (!hasLeft || !hasRight) return false
  const d = mod.d ?? 1
  const alightSide = platformAlightSide(mod)
  const boardSide = platformBoardSide(mod)
  const trackDir = mod.cfg.dir ?? line?.direction ?? 'up'
  const dirSign = trackDir === 'terminal' ? terminalApproachSignForTrack(mod, modules) : (trackDir === 'down' ? -1 : 1)
  const count = Math.max(1, Math.min(6, Math.round(mod.w / 20)))
  const arrowZ = 1.06
  const sides: ReadonlyArray<{ side: 'left' | 'right'; y: number; outAngle: number; inAngle: number }> = [
    { side: 'left', y: d - 0.15, outAngle: Math.PI / 2, inAngle: -Math.PI / 2 },
    { side: 'right', y: -0.85, outAngle: -Math.PI / 2, inAngle: Math.PI / 2 },
  ]
  for (const s of sides) {
    const canAlight = platformSideAllowed(alightSide, s.side, true, dirSign)
    const canBoard = platformSideAllowed(boardSide, s.side, true, dirSign)
    if (!canAlight && !canBoard) continue
    for (let i = 0; i < count; i++) {
      const cx = ((i + 0.5) / count) * mod.w - 0.5
      if (canAlight) {
        const ax = canBoard ? cx - 0.55 : cx
        const mesh = buildSideFlowArrow(alightMat, ax, s.y, arrowZ, s.outAngle)
        mesh.name = `platform-alight-arrow-${s.side}`
        mesh.userData.flowRole = 'alight'
        mesh.userData.platformSide = s.side
        target.add(mesh)
      }
      if (canBoard) {
        const bx = canAlight ? cx + 0.55 : cx
        const mesh = buildSideFlowArrow(boardMat, bx, s.y, arrowZ, s.inAngle)
        mesh.name = `platform-board-arrow-${s.side}`
        mesh.userData.flowRole = 'board'
        mesh.userData.platformSide = s.side
        target.add(mesh)
      }
    }
  }
  return target.children.length > 0
}

/** Local-space direction and dual-platform boarding/alighting arrow overlay for a placed track. */
export function buildTrackDirectionOverlay(
  mod: Extract<Module, { type: 'track' }>,
  modules: readonly Module[],
  mat: THREE.Material,
  alightMat: THREE.Material = mat,
  lines?: readonly LineDef[],
  includePlatformFlow = true,
): THREE.Group | null {
  const g = new THREE.Group()
  const stopperEnd = bridgeStopperEnd(mod)
  if (stopperEnd === 0 || mod.w > 4) {
    appendTrackDirectionArrows(g, mat, mod, modules, 0.82, (mesh, role, inboundSign) => {
      mesh.name = mod.cfg.bridge ? 'bridge-direction-arrow' : 'platform-direction-arrow'
      mesh.userData.directionRole = role
      mesh.userData.inboundSign = inboundSign
    })
  }
  if (includePlatformFlow) appendPlatformDoorFlowArrows(g, mat, alightMat, mod, modules, lines)
  return g.children.length > 0 ? g : null
}

/** Contiguous walkable exposed platform runs along j = -1 (right) and j = d (left). */
function previewPlatformEdgeRuns(
  cells: readonly Cell[] | undefined,
  mod: Extract<Module, { type: 'track' }>,
  modules: readonly Module[] | undefined,
): Array<{ side: 'left' | 'right'; start: number; length: number }> {
  const isGround = mod.z === GROUND_Z
  if ((!cells || cells.length === 0) && !isGround) return []
  const d = mod.d ?? 1
  const rot = mod.rot ?? 0
  const floor = new Map<string, Cell>()
  const above = new Set<string>()
  if (cells) {
    for (const cell of cells) {
      if (cell.z === mod.z) {
        const key = `${cell.x},${cell.y}`
        if (!floor.has(key)) floor.set(key, cell)
      }
      if (cell.z === mod.z + 1 && cell.fill === 'solid') above.add(`${cell.x},${cell.y}`)
    }
  }
  const groundHoles = isGround ? groundHoleReader(cells ?? [], modules ?? []) : null
  const runs: Array<{ side: 'left' | 'right'; start: number; length: number }> = []
  for (const { side, j } of [{ side: 'right' as const, j: -1 }, { side: 'left' as const, j: d }]) {
    let runStart = -1
    for (let i = 0; i <= mod.w; i++) {
      let walkable = false
      if (i < mod.w) {
        const [dx, dy] = rotateLocal(rot, i, j)
        const wx = mod.x + dx, wy = mod.y + dy
        const key = `${wx},${wy}`
        const cell = floor.get(key)
        const hasFloor = cell
          ? (cell.fill === 'solid' && floorSpeed(cell) > 0)
          : (groundHoles !== null && !groundHoles(wx, wy))
        walkable = hasFloor && !above.has(key)
      }
      if (walkable && runStart < 0) runStart = i
      else if (!walkable && runStart >= 0) {
        runs.push({ side, start: runStart, length: i - runStart })
        runStart = -1
      }
    }
  }
  return runs
}

/**
 * Surface-anchored platform preview (Option 1): wraps the exact `[z, z + 1]` floor
 * cells to be carved, draws perimeter/rail/sleeper/arrow/PSD guides flush on `z + 1.02`
 * with normal depth testing, and adds only above-floor catenary hardware (`z >= 1`).
 */
function buildPlatformPreview(
  mats: ModelMaterials,
  mod: Extract<Module, { type: 'track' }>,
  cells: readonly Cell[] | undefined,
  thirdRail: 1 | -1,
  vehicleWidth: number,
  ceilingZ?: number,
  modules?: readonly Module[],
): THREE.Group {
  const g = new THREE.Group()
  const d = mod.d ?? 1
  const cx = (mod.w - 1) / 2
  const cy = (d - 1) / 2
  // 1. Cut-footprint volume on [z, z + 1] (4 mm proud to avoid z-fighting with the solid slab).
  const cut = slab(g, mats.white, cx, cy, 0.502, mod.w + 0.008, d + 0.008, 1.008)
  cut.name = 'platform-cut-volume'
  cut.userData.previewOpacity = 0.32

  // 2. Crisp perimeter frame on z + 1.022.
  const borderT = 0.07
  const borderH = 0.008
  const borderZ = 1.022
  const addTagged = (mesh: THREE.Mesh, name: string, opacity: number, tint?: number): THREE.Mesh => {
    mesh.name = name
    mesh.userData.previewOpacity = opacity
    if (tint !== undefined) mesh.userData.previewTint = tint
    return mesh
  }
  addTagged(slab(g, mats.white, cx, -0.5 + borderT / 2, borderZ, mod.w, borderT, borderH), 'platform-perimeter', 0.92, 0x6ee7ff)
  addTagged(slab(g, mats.white, cx, d - 0.5 - borderT / 2, borderZ, mod.w, borderT, borderH), 'platform-perimeter', 0.92, 0x6ee7ff)
  addTagged(slab(g, mats.white, -0.5 + borderT / 2, cy, borderZ, borderT, Math.max(0.01, d - borderT * 2), borderH), 'platform-perimeter', 0.92, 0x6ee7ff)
  addTagged(slab(g, mats.white, mod.w - 0.5 - borderT / 2, cy, borderZ, borderT, Math.max(0.01, d - borderT * 2), borderH), 'platform-perimeter', 0.92, 0x6ee7ff)

  // 3. Twin running-rail guide lines + sleeper ticks on z + 1.025.
  for (const sign of [-1, 1]) {
    addTagged(slab(g, mats.steel, cx, cy + sign * RAIL_CENTRE_OFFSET, 1.025, mod.w, 0.09, 0.006), 'platform-rail-guide', 0.82)
  }
  if (trackBedStyle(mod) === 'ballast') {
    const shoulderY = Math.min(d / 2 - 0.16, 1.24)
    for (const sign of [-1, 1]) {
      addTagged(slab(g, mats.white, cx, cy + sign * shoulderY, 1.024, mod.w, 0.18, 0.005), 'platform-ballast-guide', 0.62, 0xc4beb2)
    }
  }
  const sleepers = Math.max(2, Math.round(mod.w / 1.2))
  const sleeperSpan = Math.min(2.2, Math.max(1.4, d - 0.42))
  for (let i = 0; i < sleepers; i++) {
    const x = ((i + 0.5) / sleepers) * mod.w - 0.5
    addTagged(slab(g, mats.steel, x, cy, 1.023, 0.12, sleeperSpan, 0.004), 'platform-sleeper-guide', 0.72)
  }

  // 4. Service direction arrows on z + 1.032 (U-turn for terminal).
  appendTrackDirectionArrows(g, mats.glow, mod, modules, 1.032, (mesh, role, inboundSign) => {
    mesh.name = 'platform-direction-arrow'
    mesh.userData.previewOpacity = 0.94
    mesh.userData.directionRole = role
    mesh.userData.inboundSign = inboundSign
  })

  // 5. Derived platform edge (PSD) indicator strips along walkable adjacent floor on z + 1.028.
  for (const run of previewPlatformEdgeRuns(cells, mod, modules)) {
    const runCx = run.start + run.length / 2 - 0.5
    const runCy = run.side === 'left' ? d - 0.35 : -0.65
    addTagged(slab(g, mats.white, runCx, runCy, 1.028, run.length, 0.26, 0.006), 'platform-derived-edge', 0.74, 0x4be8c8)
  }

  // 5b. Lateral passenger flow arrows outside both edges on z + 1.032 so the
  //     player sees left/right boarding & alighting flow before placing.
  {
    const alightSide = platformAlightSide(mod)
    const boardSide = platformBoardSide(mod)
    const dirSign = mod.cfg.dir === 'terminal'
      ? terminalApproachSignForTrack(mod, modules)
      : (mod.cfg.dir === 'down' ? -1 : 1)
    const count = Math.max(1, Math.min(6, Math.round(mod.w / 20)))
    const sides: ReadonlyArray<{ side: 'left' | 'right'; y: number; outAngle: number; inAngle: number }> = [
      { side: 'left', y: d + 0.35, outAngle: Math.PI / 2, inAngle: -Math.PI / 2 },
      { side: 'right', y: -1.35, outAngle: -Math.PI / 2, inAngle: Math.PI / 2 },
    ]
    for (const s of sides) {
      const canAlight = platformSideAllowed(alightSide, s.side, true, dirSign)
      const canBoard = platformSideAllowed(boardSide, s.side, true, dirSign)
      for (let i = 0; i < count; i++) {
        const axBase = ((i + 0.5) / count) * mod.w - 0.5
        if (canAlight) {
          const mesh = buildSideFlowArrow(mats.white, canBoard ? axBase - 0.6 : axBase, s.y, 1.032, s.outAngle)
          addTagged(mesh, `platform-preview-alight-arrow-${s.side}`, 0.92, 0xffa726)
          mesh.userData.flowRole = 'alight'
          mesh.userData.platformSide = s.side
          g.add(mesh)
        }
        if (canBoard) {
          const mesh = buildSideFlowArrow(mats.white, canAlight ? axBase + 0.6 : axBase, s.y, 1.032, s.inAngle)
          addTagged(mesh, `platform-preview-board-arrow-${s.side}`, 0.92, 0x48e08a)
          mesh.userData.flowRole = 'board'
          mesh.userData.platformSide = s.side
          g.add(mesh)
        }
      }
    }
  }

  // 6. Above-floor catenary hardware only (gantry masts start cleanly at z + 1).
  if (mod.cfg.power === 'catenary') {
    buildTrackCatenary(g, mats, mod, thirdRail, vehicleWidth, ceilingZ, 1)
  }

  g.position.set(mod.x + 0.5, mod.y + 0.5, mod.z)
  if (mod.rot) g.rotation.z = (mod.rot * Math.PI) / 2
  return g
}

/**
 * Real 3D portal trench cutout for ground-level or floor-embedded open tracks (`bridge`):
 *
 * 1. `bridge-portal-mask` (`renderOrder = 5`): depth-tested opening faces (`surfaceZ + 0.002` +
 *    exposed seam faces) stamp stencil bit `64`, so foreground walls reject it cleanly.
 * 2. `bridge-portal-depth-reset` (`renderOrder = 6`): pushes depth to far ONLY where stencil `64`
 *    is set and clears bit `64` back to `0` in one draw call.
 * 3. `bridge-portal-trench-wall` (`renderOrder = 7`, opaque lit concrete): seals the inward-facing
 *    vertical walls of the dug trench from `bedTop` up to `surfaceZ`, omitting open track seams so
 *    the preview trench flows seamlessly into the adjacent platform's trench.
 * 4. All real 3D track parts (deck, sleepers, steel rails, clips, third rail, stopper, railings,
 *    overhead wires) render at `renderOrder = 7` with normal depth writing/testing inside the cut,
 *    framed by a crisp hairline rim (`bridge-perimeter`, `renderOrder = 8`).
 */
function addBridgePortalCut(
  g: THREE.Group,
  mats: ModelMaterials,
  concrete: THREE.Material,
  mod: Extract<Module, { type: 'track' }>,
  bedTop: number,
  cells: readonly Cell[] | undefined,
  modules: readonly Module[] | undefined,
  owned?: THREE.Material[],
): boolean {
  if (!cells) return false
  const w = mod.w
  const d = mod.d ?? 1
  const rot = mod.rot ?? 0
  const solidZ = new Set<string>()
  const solidBelow = new Set<string>()
  for (const c of cells) {
    if (c.fill !== 'solid') continue
    if (c.z === mod.z) solidZ.add(`${c.x},${c.y}`)
    else if (c.z === mod.z - 1) solidBelow.add(`${c.x},${c.y}`)
  }
  const groundAtZ = mod.z === GROUND_Z
  const groundBelow = mod.z - 1 === GROUND_Z
  const holeAt = (groundAtZ || groundBelow) ? groundHoleReader(cells, modules ?? []) : null
  const isSolidAt = (wx: number, wy: number, wz: number): boolean => {
    const key = `${wx},${wy}`
    if (wz === mod.z) return solidZ.has(key) || (groundAtZ && !holeAt!(wx, wy))
    if (wz === mod.z - 1) return solidBelow.has(key) || (groundBelow && !holeAt!(wx, wy))
    return false
  }

  const cutMap = new Int8Array(w * d)
  let anyCut = false
  for (let i = 0; i < w; i++) {
    for (let j = 0; j < d; j++) {
      const [dx, dy] = rotateLocal(rot, i, j)
      const wx = mod.x + dx
      const wy = mod.y + dy
      let lv = -1
      if (isSolidAt(wx, wy, mod.z)) lv = 1
      else if (isSolidAt(wx, wy, mod.z - 1)) lv = 0
      cutMap[i * d + j] = lv
      if (lv >= 0) anyCut = true
    }
  }
  if (!anyCut) return false

  g.userData.previewPortalCut = true
  const levelAt = (i: number, j: number): number =>
    i >= 0 && i < w && j >= 0 && j < d ? cutMap[i * d + j]! : -1

  const openPos: number[] = []
  const openIdx: number[] = []
  const pushOpenQuad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
  ): void => {
    const base = openPos.length / 3
    openPos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz)
    openIdx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  const wallPos: number[] = []
  const wallNorm: number[] = []
  const wallUv: number[] = []
  const wallIdx: number[] = []
  const pushWallQuad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    nx: number, ny: number, nz: number,
    uSpan: number, vSpan: number,
  ): void => {
    const base = wallPos.length / 3
    wallPos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz)
    wallNorm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz)
    wallUv.push(0, 0, uSpan, 0, uSpan, vSpan, 0, vSpan)
    wallIdx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  const rimPos: number[] = []
  const rimIdx: number[] = []
  const pushRimQuad = (x0: number, y0: number, x1: number, y1: number, z: number): void => {
    const base = rimPos.length / 3
    rimPos.push(x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z)
    rimIdx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  const eps = 0.004
  const rimW = 0.05
  const wallBottom = bedTop - 0.01
  const dirs: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]]

  for (let i = 0; i < w; i++) {
    for (let j = 0; j < d; j++) {
      const lv = levelAt(i, j)
      if (lv < 0) continue
      const x0 = i - 0.5, x1 = i + 0.5
      const y0 = j - 0.5, y1 = j + 0.5
      const topZ = lv + eps
      // Top opening face (upward normal +Z).
      pushOpenQuad(x0, y0, topZ, x1, y0, topZ, x1, y1, topZ, x0, y1, topZ)

      const cutWorldZ = mod.z + lv - 1
      for (const [di, dj] of dirs) {
        const ni = i + di
        const nj = j + dj
        const nLv = levelAt(ni, nj)
        if (nLv >= lv) continue
        const [ndx, ndy] = rotateLocal(rot, ni, nj)
        const nwx = mod.x + ndx
        const nwy = mod.y + ndy
        const neighborSolid = isSolidAt(nwx, nwy, cutWorldZ)
        if (!neighborSolid) {
          // Exposed vertical side of the uncut slab (e.g. vertical earth plug at platform seam):
          // include in the portal opening so oblique views see straight into the new trench.
          const zLo = lv - 1
          const zHi = lv
          if (di === 1) pushOpenQuad(x1 + eps, y0, zLo, x1 + eps, y1, zLo, x1 + eps, y1, zHi, x1 + eps, y0, zHi)
          else if (di === -1) pushOpenQuad(x0 - eps, y1, zLo, x0 - eps, y0, zLo, x0 - eps, y0, zHi, x0 - eps, y1, zHi)
          else if (dj === 1) pushOpenQuad(x1, y1 + eps, zLo, x0, y1 + eps, zLo, x0, y1 + eps, zHi, x1, y1 + eps, zHi)
          else pushOpenQuad(x0, y0 - eps, zLo, x1, y0 - eps, zLo, x1, y0 - eps, zHi, x0, y0 - eps, zHi)
        } else {
          // Neighboring solid ground/floor forms an inner concrete trench wall facing INTO the pit.
          const zLo = wallBottom
          const zHi = lv
          const vSpan = Math.max(0.01, zHi - zLo)
          if (di === 1) pushWallQuad(x1, y1, zLo, x1, y0, zLo, x1, y0, zHi, x1, y1, zHi, -1, 0, 0, 1, vSpan)
          else if (di === -1) pushWallQuad(x0, y0, zLo, x0, y1, zLo, x0, y1, zHi, x0, y0, zHi, 1, 0, 0, 1, vSpan)
          else if (dj === 1) pushWallQuad(x0, y1, zLo, x1, y1, zLo, x1, y1, zHi, x0, y1, zHi, 0, -1, 0, 1, vSpan)
          else pushWallQuad(x1, y0, zLo, x0, y0, zLo, x0, y0, zHi, x1, y0, zHi, 0, 1, 0, 1, vSpan)
        }

        // Crisp hairline preview rim along the outer lip of the excavated opening.
        if (nLv !== lv) {
          const rz = lv + 0.014
          if (di === 1) pushRimQuad(x1 - rimW, y0, x1, y1, rz)
          else if (di === -1) pushRimQuad(x0, y0, x0 + rimW, y1, rz)
          else if (dj === 1) pushRimQuad(x0, y1 - rimW, x1, y1, rz)
          else pushRimQuad(x0, y0, x1, y0 + rimW, rz)
        }
      }
    }
  }

  const openGeo = new THREE.BufferGeometry()
  openGeo.setAttribute('position', new THREE.Float32BufferAttribute(openPos, 3))
  openGeo.setIndex(openIdx)
  openGeo.computeBoundingSphere()

  const maskMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    depthTest: true,
    transparent: true,
    side: THREE.FrontSide,
    stencilWrite: true,
    stencilRef: 64,
    stencilWriteMask: 64,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp,
    stencilZPass: THREE.ReplaceStencilOp,
  })
  const resetMat = new THREE.ShaderMaterial({
    vertexShader: `void main() {
      vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      gl_Position = vec4(clip.xy, clip.w * 0.999999, clip.w);
    }`,
    fragmentShader: `void main() { gl_FragColor = vec4(0.0); }`,
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    depthFunc: THREE.AlwaysDepth,
    transparent: true,
    side: THREE.FrontSide,
    stencilWrite: true,
    stencilRef: 64,
    stencilFuncMask: 64,
    stencilWriteMask: 64,
    stencilFunc: THREE.EqualStencilFunc,
    stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp,
    stencilZPass: THREE.ZeroStencilOp,
  })
  owned?.push(maskMat, resetMat)

  const maskMesh = new THREE.Mesh(openGeo, maskMat)
  maskMesh.name = 'bridge-portal-mask'
  maskMesh.userData.previewPortalRole = 'mask'
  maskMesh.renderOrder = 5
  g.add(maskMesh)

  const resetMesh = new THREE.Mesh(openGeo.clone(), resetMat)
  resetMesh.name = 'bridge-portal-depth-reset'
  resetMesh.userData.previewPortalRole = 'depth-reset'
  resetMesh.renderOrder = 6
  g.add(resetMesh)

  if (wallIdx.length > 0) {
    const wallGeo = new THREE.BufferGeometry()
    wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3))
    wallGeo.setAttribute('normal', new THREE.Float32BufferAttribute(wallNorm, 3))
    wallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wallUv, 2))
    const colors = new Float32Array(wallPos.length).fill(1)
    wallGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    wallGeo.setIndex(wallIdx)
    wallGeo.computeBoundingSphere()
    const wallMesh = new THREE.Mesh(wallGeo, concrete)
    wallMesh.name = 'bridge-portal-trench-wall'
    g.add(wallMesh)
  }

  if (rimIdx.length > 0) {
    const rimGeo = new THREE.BufferGeometry()
    rimGeo.setAttribute('position', new THREE.Float32BufferAttribute(rimPos, 3))
    rimGeo.setIndex(rimIdx)
    rimGeo.computeVertexNormals()
    rimGeo.computeBoundingSphere()
    const rimMesh = new THREE.Mesh(rimGeo, mats.white)
    rimMesh.name = 'bridge-perimeter'
    rimMesh.userData.previewPortalRole = 'overlay'
    rimMesh.userData.previewOpacity = 0.88
    rimMesh.userData.previewTint = 0x6ee7ff
    g.add(rimMesh)
  }
  return true
}

/**
 * Normal block underside AO in `chunkMesher.ts` (`0.6`). Track beds and bridge
 * decks share this underside shading and document-metre UV projection so their
 * concrete faces match adjacent blocks without a tonal or texture seam.
 */
const TRACK_BOTTOM_AO = 0.6

/**
 * Bake `mesh.position` into the box geometry, project document-space metre UVs
 * matching `chunkMesher.ts:projectFinishUvs`, and apply `0.6` bottom-face AO so
 * platform beds and bridge decks match adjacent concrete blocks identically.
 */
function applyTrackConcreteSurface(mesh: THREE.Mesh, mod: Extract<Module, { type: 'track' }>): void {
  const geo = mesh.geometry
  if (mesh.position.x !== 0 || mesh.position.y !== 0 || mesh.position.z !== 0) {
    geo.translate(mesh.position.x, mesh.position.y, mesh.position.z)
    mesh.position.set(0, 0, 0)
  }
  const pos = geo.attributes.position as THREE.BufferAttribute
  const nor = geo.attributes.normal as THREE.BufferAttribute
  const uv = geo.attributes.uv as THREE.BufferAttribute | undefined
  const col = geo.attributes.color as THREE.BufferAttribute | undefined
  const angled=!Number.isInteger(mod.rot??0)
  const rot = angled?0:((mod.rot ?? 0) % 4 + 4) % 4
  const ox = (angled?0:mod.x) + 0.5
  const oy = (angled?0:mod.y) + 0.5
  const oz = mod.z
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i), ly = pos.getY(i), lz = pos.getZ(i)
    const [rx, ry] = rotateLocal(rot, lx, ly)
    const docX = ox + rx
    const docY = oy + ry
    const docZ = oz + lz
    const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i)
    const [rnx, rny] = rotateLocal(rot, nx, ny)
    const anx = Math.abs(rnx), any = Math.abs(rny), anz = Math.abs(nz)
    const horizontal = anz >= Math.max(anx, any)
    if (uv) {
      uv.setXY(i, horizontal || any > anx ? docX : docY, horizontal ? docY : docZ)
    }
    if (col) {
      const ao = nz < -0.5 ? TRACK_BOTTOM_AO : 1
      col.setXYZ(i, ao, ao, ao)
    }
  }
  if (uv) uv.needsUpdate = true
  if (col) col.needsUpdate = true
}

/**
 * Does a solid cell cover the entire track-facing strip of width `depth` (`<= 0.5 m`)
 * along world edge `(fx, fy)` (`(±1, 0)` or `(0, ±1)`)? Unshaped solid blocks and
 * flush half-walls/cuts covering both quarters of that edge return true so a bridge
 * deck overhang can trim back cleanly without leaving a gap or Z-fighting.
 */
function cellCoversOverhangEdge(cell: Cell, fx: number, fy: number, depth: number): boolean {
  if (cell.fill !== 'solid') return false
  const shape = shapeOf(cell)
  if (!shape) return true
  const rects = shapeRectangles(shape)
  if (rects.length === 0) return false
  const d = Math.min(1, Math.max(0.01, depth))
  const halves: ReadonlyArray<[number, number, number, number]> =
    fx > 0 ? [[1 - d, 1, 0, 0.5], [1 - d, 1, 0.5, 1]] :
    fx < 0 ? [[0, d, 0, 0.5], [0, d, 0.5, 1]] :
    fy > 0 ? [[0, 0.5, 1 - d, 1], [0.5, 1, 1 - d, 1]] :
             [[0, 0.5, 0, d], [0.5, 1, 0, d]]
  return halves.every(([x0, x1, y0, y1]) =>
    rects.some(r => r.x0 <= x0 + 1e-6 && r.x1 >= x1 - 1e-6 && r.y0 <= y0 + 1e-6 && r.y1 >= y1 - 1e-6))
}

interface BridgeDeckSideCoverage {
  negOpen: boolean[]
  posOpen: boolean[]
  negSolidBelow: boolean[]
  posSolidBelow: boolean[]
}

function bridgeSideCoverage(
  mod: Extract<Module, { type: 'track' }>,
  d: number,
  shoulderDepth: number,
  cells: readonly Cell[] | undefined,
  modules: readonly Module[] | undefined,
): BridgeDeckSideCoverage {
  const w = mod.w
  const negOpen = new Array<boolean>(w).fill(true)
  const posOpen = new Array<boolean>(w).fill(true)
  const negSolidBelow = new Array<boolean>(w).fill(false)
  const posSolidBelow = new Array<boolean>(w).fill(false)
  if (!cells || shoulderDepth <= 1e-6) {
    return { negOpen, posOpen, negSolidBelow, posSolidBelow }
  }
  const rot = ((mod.rot ?? 0) % 4 + 4) % 4
  const zBelow = mod.z - 1
  const belowMap = new Map<string, Cell>()
  for (const c of cells) {
    if (c.fill !== 'solid') continue
    if (c.z === zBelow) belowMap.set(`${c.x},${c.y}`, c)
  }
  const groundBelow = zBelow === GROUND_Z
  const holeAt = groundBelow ? groundHoleReader(cells, modules ?? []) : null
  const [negFx, negFy] = rotateLocal(rot, 0, 1)
  const [posFx, posFy] = rotateLocal(rot, 0, -1)
  for (let i = 0; i < w; i++) {
    const [ndx, ndy] = rotateLocal(rot, i, -1)
    const nwx = mod.x + ndx, nwy = mod.y + ndy
    const nBelow = belowMap.get(`${nwx},${nwy}`)
    const nCoversBelow = (nBelow ? cellCoversOverhangEdge(nBelow, negFx, negFy, shoulderDepth) : false)
      || (groundBelow && !holeAt!(nwx, nwy))
    if (nCoversBelow) {
      negOpen[i] = false
      negSolidBelow[i] = true
    }

    const [pdx, pdy] = rotateLocal(rot, i, d)
    const pwx = mod.x + pdx, pwy = mod.y + pdy
    const pBelow = belowMap.get(`${pwx},${pwy}`)
    const pCoversBelow = (pBelow ? cellCoversOverhangEdge(pBelow, posFx, posFy, shoulderDepth) : false)
      || (groundBelow && !holeAt!(pwx, pwy))
    if (pCoversBelow) {
      posOpen[i] = false
      posSolidBelow[i] = true
    }
  }
  return { negOpen, posOpen, negSolidBelow, posSolidBelow }
}

function buildTrack(mats: ModelMaterials, mod: Extract<Module, { type: 'track' }>, concrete: THREE.Material, surfaceMats: THREE.Material[], railWeb: THREE.Material, preview = false, deckMat: THREE.Material = mats.white, thirdRail: 1 | -1 = -1, neighborPosts: readonly { x: number; y: number }[] = [], vehicleWidth = 0, ceilingZ?: number, cells?: readonly Cell[], modules?: readonly Module[], owned?: THREE.Material[], tunnelFinish?: THREE.Material | readonly (THREE.Material | undefined)[], barrierCaps?: { neg: NoiseBarrierCaps; pos: NoiseBarrierCaps }): THREE.Group {
  if (preview && !mod.cfg.tunnel && !mod.cfg.bridge) {
    return buildPlatformPreview(mats, mod, cells, thirdRail, vehicleWidth, ceilingZ, modules)
  }
  const g = new THREE.Group()
  const d = mod.d ?? 1
  // Build in the track's local frame: the run along +x, the amount across +y,
  // the origin cell's centre at (0, 0). The group is then turned and moved into
  // the world, so a quarter-turned piece runs north–south.
  const cx = (mod.w - 1) / 2
  const cy = (d - 1) / 2
  // Continue the screen-door centre line across the platform/bridge join.
  const bridgeSupportOffset = trackSideFixtureOffset(d, vehicleWidth)
  const hasRailing = mod.cfg.bridgeRailing !== 'none'
  const hasGantry = mod.cfg.power === 'catenary' && trackCatenaryStyle(mod) === 'gantry'
  const bridgeSpan = hasRailing || hasGantry || mod.z > GROUND_TRACK_MAX_Z
    ? Math.max(d, bridgeSupportOffset * 2 + 0.12) : d
  const scale = trainScaleForStorey(mod.storeyHeight)
  const hardwareLift = trainOriginForScale(scale) - TRAIN_ORIGIN_Z * scale
  const bedTop = (0.45 - TRACK_BED_DROP) * scale + hardwareLift
  if (mod.diversion) return buildTurnout(mod,mats,concrete,scale,hardwareLift,bedTop,surfaceMats,modules)
  // The bed is a trench: placing the rail dug the cell, so the platform top
  // drops below the running gear to this recessed slab. The exposed block sides form the trench
  // walls; the module only supplies the bed and the power supply on top.
  const ballasted = trackBedStyle(mod) === 'ballast'
  const casing = hasRoundTunnel(mod) ? tunnelCasing(mod, modules ?? []) : null
  // Keep the slab inside the casing, including where its floor meets a lower bore.
  const bedBottom = casing ? casing[2] + .02 : -1
  // Fill the dug lower block completely. The rail datum stays recessed, but
  // its concrete underside meets neighbouring blocks on the integer grid.
  if (!mod.cfg.bridge) {
    const bed = finishSlab(g, surfaceMats, cx, cy, (bedTop + bedBottom) / 2, mod.w, d, bedTop - bedBottom)
    bed.name = 'track-bed'
    applyTrackConcreteSurface(bed, mod)
  }
  // Concrete slab track uses a raised centre slab leaving side drainage troughs;
  // ballasted track replaces it with the trapezoidal crushed-stone ballast prism.
  if (!ballasted) {
    const centre = finishSlab(g, mod.cfg.bridge ? concrete : surfaceMats, cx, cy, bedTop + .02, mod.w, Math.max(0.8, d - 0.52), 0.04)
    applyTrackConcreteSurface(centre, mod)
  }
  if (mod.cfg.bridge) {
    // A recessed concrete trough above the unchanged pier seats (§5.4). Trim any
    // side overhang that would sit inside an adjacent solid block at `z - 1` so
    // both stay at their exact saved coordinates without bottom or end Z-fighting.
    const shoulderDepth = (bridgeSpan - d) / 2
    const coverage = bridgeSideCoverage(mod, d, shoulderDepth, cells, modules)
    const deckCenterZ = (bedTop - BRIDGE_DECK_DEPTH) / 2
    const deckHeight = BRIDGE_DECK_DEPTH + bedTop
    let runStart = 0
    while (runStart < mod.w) {
      const keepNeg = coverage.negOpen[runStart]!
      const keepPos = coverage.posOpen[runStart]!
      let runEnd = runStart + 1
      while (runEnd < mod.w && coverage.negOpen[runEnd] === keepNeg && coverage.posOpen[runEnd] === keepPos) {
        runEnd++
      }
      const x0 = runStart - 0.5
      const x1 = runEnd - 0.5
      const y0 = -0.5 - (keepNeg ? shoulderDepth : 0)
      const y1 = d - 0.5 + (keepPos ? shoulderDepth : 0)
      const deck = finishSlab(g, deckMat, (x0 + x1) / 2, (y0 + y1) / 2, deckCenterZ, x1 - x0, y1 - y0, deckHeight)
      deck.name = 'bridge-deck'
      applyTrackConcreteSurface(deck, mod)
      runStart = runEnd
    }
    const gantry = trackGantryLayout(mod, thirdRail, vehicleWidth)
    for (const y of hasRailing ? [cy - bridgeSupportOffset, cy + bridgeSupportOffset] : []) {
      const ownPostXs = gantry?.ys.some(postY => Math.abs(postY - y) < 0.12) ? gantry.xs : []
      const soundBarrier = mod.cfg.bridgeRailing === 'sound-barrier' || mod.cfg.bridgeRailing === 'sound-barrier-half'
      const isNeg = y < cy
      const shoulderY = cy + Math.sign(y - cy) * (d / 2 + shoulderDepth / 2)
      const postXs = [
        ...ownPostXs,
        ...neighborPosts.filter(post => Math.abs(post.y - y) < 0.12 - 1e-6).map(post => post.x),
      ]
      buildBridgeEdgeConcrete(g, deckMat, mod.w, shoulderY, shoulderDepth, soundBarrier ? 0.5 : 0.55, postXs, bedTop, {
        solidBelow: isNeg ? coverage.negSolidBelow : coverage.posSolidBelow,
        decorate: mesh => applyTrackConcreteSurface(mesh, mod),
      })
      const sideCaps = isNeg ? (barrierCaps?.neg ?? { start: true, end: true }) : (barrierCaps?.pos ?? { start: true, end: true })
      if (soundBarrier) {
        buildBridgeNoiseBarrier(g, mats, mod.w, y, bridgeBarrierTop(mod.cfg.bridgeRailing), ownPostXs.length > 0, neighborPosts, sideCaps)
      } else {
        buildBridgeRailing(g, mats, mod.w, y, ownPostXs.length > 0, sideCaps, neighborPosts)
      }
    }
  }
  if (!mod.cfg.bridge) {
    for (const side of [-1, 1]) {
      if (mod.junctionSide===side) continue
      const wall = finishSlab(g, surfaceMats, cx, cy + side * (d / 2 - .025), bedTop / 2, mod.w, .05, -bedTop)
      wall.name = 'track-trench-wall'
      applyTrackConcreteSurface(wall, mod)
    }
  }
  if (casing) buildRoundTunnel(g, mats, mod, casing, tunnelFinish)
  const hardware = new THREE.Group()
  hardware.scale.set(1,scale,scale); hardware.position.set(0,cy*(1-scale),hardwareLift); g.add(hardware)
  if (ballasted) buildBallastTrackDetails(hardware, mats, railWeb, mod.w, d)
  else buildTrackDetails(hardware, mats, concrete, railWeb, mod.w, d)
  const stopperEnd = bridgeStopperEnd(mod)
  if (stopperEnd !== 0) buildTrackStopper(hardware, mats, mod.w, d, stopperEnd)
  // The line's 供电 decides the model: a conductor rail beside the running
  // rails, or an overhead wire hung over them. Both are drawn for every piece
  // bound to the line, platform and tunnel alike, so a power switch re-cuts all
  // of them when the module meshes are rebuilt. The conductor rail sits on the
  // travel right in tunnels/bridges, or off the platform side at a station
  // (see `thirdRailSide`).
  if (mod.cfg.power === 'catenary') buildTrackCatenary(g, mats, mod, thirdRail, vehicleWidth, casing ? TUNNEL_CENTRE + TUNNEL_RADIUS : ceilingZ)
  else buildThirdRail(hardware, mats, mod.w, cx, cy, mod.junctionSide ? (mod.junctionSide===1?-1:1) : thirdRail)
  // Terminal trains traverse the same rail in both directions (U-turn arrow).
  if (preview) {
    const hasPortal = mod.cfg.bridge ? addBridgePortalCut(g, mats, concrete, mod, bedTop, cells, modules, owned) : false
    const arrowZ = hasPortal ? -0.14 : 0.82
    if (stopperEnd === 0 || mod.w > 4) {
      appendTrackDirectionArrows(g, mats.glow, mod, modules, arrowZ, (mesh, role, inboundSign) => {
        mesh.userData.directionRole = role
        mesh.userData.inboundSign = inboundSign
        if (mod.cfg.bridge) {
          mesh.name = 'bridge-direction-arrow'
          mesh.userData.previewPortalRole = 'overlay'
          mesh.userData.previewOpacity = 0.85
        }
      })
    }
  }
  g.position.set(mod.x + 0.5, mod.y + 0.5, mod.z)
  if (mod.rot) g.rotation.z = (mod.rot * Math.PI) / 2
  return g
}

/**
 * 第三轨: a guarded conductor rail on one long edge of the bed. The side is the
 * travel right — local −y for 上行, local +y for 下行 — except a platform rail
 * with screens on exactly one side, which takes the side with no 屏蔽门 so the
 * live rail stays off the platform (the transition happens before the station).
 */
function buildThirdRail(g: THREE.Group, mats: ModelMaterials, w: number, cx: number, cy: number, side: 1 | -1 = -1): void {
  const firstPart = g.children.length
  const ty = cy + side * 1.05
  // The live rail, sitting on ceramic insulators above the sleepers.
  slab(g, mats.darkSteel, cx, ty, 0.62, w, 0.09, 0.09)
  // A yellow protective cover arches over it, as a capping board on a real
  // conductor rail does, so the third rail reads at a glance. The cap overhangs
  // outward, away from the running rails.
  slab(g, mats.psu, cx, ty + side * 0.12, 0.8, w, 0.34, 0.05)
  slab(g, mats.psu, cx, ty + side * 0.28, 0.7, w, 0.05, 0.22)
  const n = Math.max(2, Math.round(w / 4))
  for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n) * w - 0.5
    slab(g, mats.darkSteel, x, ty, 0.5, 0.24, 0.28, 0.025)
    slab(g, mats.white, x, ty, 0.54, 0.13, 0.13, 0.08)
    slab(g, mats.darkSteel, x, ty, 0.59, 0.2, 0.17, 0.025)
  }
  for (const part of g.children.slice(firstPart)) part.position.z -= TRACK_BED_DROP

}

export class TrackModel extends PieceBuilder {
  readonly kind = 'track'
  build(mod: Extract<Module, { type: 'track' }>): THREE.Group {
    const railWeb = this.ctx.mats.trackRailWeb
    const data = this.ctx.data
    const edges = modelNeighbours(this.ctx, 'platform-edge').filter((m): m is Extract<Module, { type: 'platform-edge' }> => m.type === 'platform-edge')
    const line = data?.lines.find((l) => l.id === mod.cfg.line)
    const lineDir = line?.direction
    const side = thirdRailSide(mod, edges, lineDir)
    const tracks = mod.cfg.bridge ? modelNeighbours(this.ctx, 'track').flatMap(m => {
      if (m.type !== 'track') return []
      return [m]
    }) : []
    const neighborPosts = neighboringGantryPosts(mod, tracks, edges, data?.lines)
    const barrierCaps = mod.cfg.bridge ? bridgeBarrierCaps(mod, tracks, data?.lines) : undefined
    const concrete = this.ctx.finish('floor.concrete')
    const rot = (Math.round(mod.rot ?? 0) % 4 + 4) % 4
    const faceByLocalSide = [
      ['e', 'w', 'n', 's'],
      ['n', 's', 'w', 'e'],
      ['w', 'e', 's', 'n'],
      ['s', 'n', 'e', 'w'],
    ] as const
    const faceIds = [faceByLocalSide[rot]![0], faceByLocalSide[rot]![1], faceByLocalSide[rot]![2], faceByLocalSide[rot]![3], 'top', 'bottom'] as const
    const surfaceMats = faceIds.map((face) => this.ctx.finish(mod.cfg.surfaceFinishes?.[face] ?? 'floor.concrete'))
    const tunnelFinish = faceIds.map((face) => {
      const fid = mod.cfg.surfaceFinishes?.[face] ?? mod.cfg.tunnelFinish
      return fid ? this.ctx.finish(fid) : undefined
    })
    return buildTrack(this.ctx.mats, mod, concrete, surfaceMats, railWeb, this.ctx.preview, this.ctx.finish(mod.cfg.bridgeFinish ?? 'floor.concrete'), side, neighborPosts, line ? STOCK[line.stock].width : 0, trackCeilingUnderside(mod, data?.cells) - mod.z, data?.cells, data?.modules, this.ctx.owned, tunnelFinish, barrierCaps)
  }
}

