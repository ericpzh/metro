// Track bed builder. Lane E split of render/models.ts: moved verbatim, see PieceBuilder.ts.

import * as THREE from 'three'
import { modelNeighbours } from '../../modelNeighbours.ts'
import { RAIL_CENTRE_OFFSET, TRACK_BED_DROP } from '../../../sim/constants.ts'
import { floorSpeed } from '../../../sim/finishes.ts'
import { STOCK, TRAIN_ORIGIN_Z, trainOriginForScale, trainScaleForStorey } from '../../../sim/stock.ts'
import { PieceBuilder, slab, finishSlab } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { BRIDGE_DECK_DEPTH, GROUND_TRACK_MAX_Z, bridgeBarrierTop } from '../../../sim/structures.ts'
import { rotateLocal, thirdRailSide, trackSideFixtureOffset, trackCeilingUnderside } from '../../../sim/track.ts'
import type { Cell, Module } from '../../../sim/types.ts'
import { buildTrackCatenary } from './CatenaryModel.ts'
import { buildTrackDetails } from './TrackDetails.ts'
import { buildBridgeNoiseBarrier } from './BridgeNoiseBarrier.ts'
import { neighboringGantryPosts, trackGantryLayout } from './TrackGantry.ts'
import { buildBridgeEdgeConcrete } from './BridgeEdgeConcrete.ts'
import { buildBridgeRailing } from './BridgeRailing.ts'

/* ------------------------------------------------------------------ track */

/**
 * A flat arrow lying on the bed, pointing along local +x (or −x when `flip`).
 * Used only by the placement ghost, so the player sees which way the track's
 * service runs before committing.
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
  // The shape lies flat on the bed; flip it 180° for a 下行 run.
  if (flip) g.rotation.z = Math.PI
  return g
}

/** Contiguous walkable exposed platform runs along j = -1 (right) and j = d (left). */
function previewPlatformEdgeRuns(cells: readonly Cell[] | undefined, mod: Extract<Module, { type: 'track' }>): Array<{ side: 'left' | 'right'; start: number; length: number }> {
  if (!cells || cells.length === 0) return []
  const d = mod.d ?? 1
  const rot = mod.rot ?? 0
  const floor = new Map<string, Cell>()
  const above = new Set<string>()
  for (const cell of cells) {
    if (cell.z === mod.z) {
      const key = `${cell.x},${cell.y}`
      if (!floor.has(key)) floor.set(key, cell)
    }
    if (cell.z === mod.z + 1 && cell.fill === 'solid') above.add(`${cell.x},${cell.y}`)
  }
  const runs: Array<{ side: 'left' | 'right'; start: number; length: number }> = []
  for (const { side, j } of [{ side: 'right' as const, j: -1 }, { side: 'left' as const, j: d }]) {
    let runStart = -1
    for (let i = 0; i <= mod.w; i++) {
      let walkable = false
      if (i < mod.w) {
        const [dx, dy] = rotateLocal(rot, i, j)
        const key = `${mod.x + dx},${mod.y + dy}`
        const cell = floor.get(key)
        walkable = !!cell && cell.fill === 'solid' && floorSpeed(cell) > 0 && !above.has(key)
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
  const sleepers = Math.max(2, Math.round(mod.w / 1.2))
  const sleeperSpan = Math.min(2.2, Math.max(1.4, d - 0.42))
  for (let i = 0; i < sleepers; i++) {
    const x = ((i + 0.5) / sleepers) * mod.w - 0.5
    addTagged(slab(g, mats.steel, x, cy, 1.023, 0.12, sleeperSpan, 0.004), 'platform-sleeper-guide', 0.72)
  }

  // 4. Service direction arrows on z + 1.032.
  const flip = mod.cfg.dir === 'down'
  const arrowCount = Math.max(1, Math.min(8, Math.round(mod.w / 18)))
  for (let i = 0; i < arrowCount; i++) {
    const x = ((i + 0.5) / arrowCount) * mod.w - 0.5
    if (mod.cfg.dir === 'terminal') {
      const a = buildDirectionArrow(mats.glow, x, cy - 0.6, 1.032, false)
      const b = buildDirectionArrow(mats.glow, x, cy + 0.6, 1.032, true)
      a.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.name = 'platform-direction-arrow'; o.userData.previewOpacity = 0.94 } })
      b.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.name = 'platform-direction-arrow'; o.userData.previewOpacity = 0.94 } })
      g.add(a, b)
    } else {
      const arrow = buildDirectionArrow(mats.glow, x, cy, 1.032, flip)
      arrow.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.name = 'platform-direction-arrow'; o.userData.previewOpacity = 0.94 } })
      g.add(arrow)
    }
  }

  // 5. Derived platform edge (PSD) indicator strips along walkable adjacent floor on z + 1.028.
  for (const run of previewPlatformEdgeRuns(cells, mod)) {
    const runCx = run.start + run.length / 2 - 0.5
    const runCy = run.side === 'left' ? d - 0.35 : -0.65
    addTagged(slab(g, mats.white, runCx, runCy, 1.028, run.length, 0.26, 0.006), 'platform-derived-edge', 0.74, 0x4be8c8)
  }

  // 6. Above-floor catenary hardware only (gantry masts start cleanly at z + 1).
  if (mod.cfg.power === 'catenary') {
    buildTrackCatenary(g, mats, mod, thirdRail, vehicleWidth, ceilingZ, 1)
  }

  g.position.set(mod.x + 0.5, mod.y + 0.5, mod.z)
  if (mod.rot) g.rotation.z = (mod.rot * Math.PI) / 2
  return g
}

function buildTrack(mats: ModelMaterials, mod: Extract<Module, { type: 'track' }>, concrete: THREE.Material, surfaceMats: THREE.Material[], railWeb: THREE.Material, preview = false, deckMat: THREE.Material = mats.white, thirdRail: 1 | -1 = -1, neighborPosts: readonly { x: number; y: number }[] = [], vehicleWidth = 0, ceilingZ?: number, cells?: readonly Cell[]): THREE.Group {
  if (preview && !mod.cfg.tunnel && !mod.cfg.bridge) {
    return buildPlatformPreview(mats, mod, cells, thirdRail, vehicleWidth, ceilingZ)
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
  const bridgeSpan = hasRailing || mod.cfg.power === 'catenary' || mod.z > GROUND_TRACK_MAX_Z
    ? Math.max(d, bridgeSupportOffset * 2 + 0.12) : d
  const scale = trainScaleForStorey(mod.storeyHeight)
  const hardwareLift = trainOriginForScale(scale) - TRAIN_ORIGIN_Z * scale
  const bedTop = (0.45 - TRACK_BED_DROP) * scale + hardwareLift
  // The bed is a trench: placing the rail dug the cell, so the platform top
  // drops below the running gear to this recessed slab. The exposed block sides form the trench
  // walls; the module only supplies the bed and the power supply on top.
  // Fill the dug lower block completely. The rail datum stays recessed, but
  // its concrete underside meets neighbouring blocks on the integer grid.
  if (!mod.cfg.bridge) finishSlab(g, surfaceMats, cx, cy, (bedTop - 1) / 2, mod.w, d, bedTop + 1).name = 'track-bed'
  // Raised centre slab leaves the drainage troughs below the sleeper bearing surface.
  finishSlab(g, mod.cfg.bridge ? concrete : surfaceMats, cx, cy, bedTop + .02, mod.w, Math.max(0.8, d - 0.52), 0.04)
  if (mod.cfg.bridge) {
    // A recessed concrete trough above the unchanged pier seats (§5.4). Edge girders previously shared its outer
    // face, making the underside flicker as the camera moved.
    finishSlab(g, deckMat, cx, cy, (bedTop - BRIDGE_DECK_DEPTH) / 2, mod.w, bridgeSpan, BRIDGE_DECK_DEPTH + bedTop).name = 'bridge-deck'
    const gantry = trackGantryLayout(mod, thirdRail, vehicleWidth)
    for (const y of hasRailing ? [cy - bridgeSupportOffset, cy + bridgeSupportOffset] : []) {
      const ownPostXs = gantry?.ys.some(postY => Math.abs(postY - y) < 0.12) ? gantry.xs : []
      const soundBarrier = mod.cfg.bridgeRailing === 'sound-barrier' || mod.cfg.bridgeRailing === 'sound-barrier-half'
      const shoulderDepth = (bridgeSpan - d) / 2
      const shoulderY = cy + Math.sign(y - cy) * (d / 2 + shoulderDepth / 2)
      const postXs = [
        ...ownPostXs,
        ...neighborPosts.filter(post => Math.abs(post.y - y) < 0.12 - 1e-6).map(post => post.x),
      ]
      buildBridgeEdgeConcrete(g, deckMat, mod.w, shoulderY, shoulderDepth, soundBarrier ? 0.5 : 0.55, postXs, bedTop)
      if (soundBarrier) {
        buildBridgeNoiseBarrier(g, mats, mod.w, y, bridgeBarrierTop(mod.cfg.bridgeRailing), ownPostXs.length > 0, neighborPosts)
      } else {
        buildBridgeRailing(g, mats, mod.w, y, ownPostXs.length > 0)
      }
    }
  }
  if (!mod.cfg.bridge) for (const side of [-1, 1]) finishSlab(g, surfaceMats, cx, cy + side * (d / 2 - .025), bedTop / 2, mod.w, .05, -bedTop).name = 'track-trench-wall'
  const hardware = new THREE.Group()
  hardware.scale.set(1,scale,scale); hardware.position.set(0,cy*(1-scale),hardwareLift); g.add(hardware)
  buildTrackDetails(hardware, mats, concrete, railWeb, mod.w, d)
  // The line's 供电 decides the model: a conductor rail beside the running
  // rails, or an overhead wire hung over them. Both are drawn for every piece
  // bound to the line, platform and tunnel alike, so a power switch re-cuts all
  // of them when the module meshes are rebuilt. The conductor rail sits on the
  // travel right in tunnels/bridges, or off the platform side at a station
  // (see `thirdRailSide`).
  if (mod.cfg.power === 'catenary') buildTrackCatenary(g, mats, mod, thirdRail, vehicleWidth, ceilingZ)
  else buildThirdRail(hardware, mats, mod.w, cx, cy, thirdRail)
  // Terminal trains traverse the same rail in both directions.
  if (preview) {
    const flip = mod.cfg.dir === 'down'
    const n = Math.max(1, Math.min(8, Math.round(mod.w / 18)))
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n) * mod.w - 0.5
      if (mod.cfg.dir === 'terminal') {
        g.add(buildDirectionArrow(mats.glow, x, cy - 0.6, 0.82, false))
        g.add(buildDirectionArrow(mats.glow, x, cy + 0.6, 0.82, true))
      } else {
        g.add(buildDirectionArrow(mats.glow, x, cy, 0.82, flip))
      }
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
    const concrete = this.ctx.finish('floor.concrete')
    const rot = ((mod.rot ?? 0) % 4 + 4) % 4
    const faceByLocalSide = [
      ['e', 'w', 'n', 's'],
      ['n', 's', 'w', 'e'],
      ['w', 'e', 's', 'n'],
      ['s', 'n', 'e', 'w'],
    ] as const
    const faceIds = [faceByLocalSide[rot]![0], faceByLocalSide[rot]![1], faceByLocalSide[rot]![2], faceByLocalSide[rot]![3], 'top', 'bottom'] as const
    const surfaceMats = faceIds.map((face) => this.ctx.finish(mod.cfg.surfaceFinishes?.[face] ?? 'floor.concrete'))
    return buildTrack(this.ctx.mats, mod, concrete, surfaceMats, railWeb, this.ctx.preview, this.ctx.finish(mod.cfg.bridgeFinish ?? 'floor.concrete'), side, neighborPosts, line ? STOCK[line.stock].width : 0, trackCeilingUnderside(mod, data?.cells) - mod.z, data?.cells)
  }
}

