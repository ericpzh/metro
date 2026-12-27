import * as THREE from 'three'
import { createCommonStainless } from '../../commonMaterials.ts'
import { finishCanvas } from '../../materials.ts'
import { finishDef } from '../../../sim/finishes.ts'
import { canvasTexture, onDisposeModelMaterials, slab } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { atLeastBalanced, isHighDetail, tierSegments } from '../tierGeometry.ts'
import { CABIN_FLOOR_Z, DOOR_HEAD_Z } from '../../../sim/stock.ts'
import { CAR_GAP } from './TrainGangway.ts'
import { createCabinDoorDecals } from './TrainDoorInterior.ts'

const PORTAL_HALF_WIDTH = .74
const PORTAL_HEAD = 2.76
/** Drop the portal sill below `cabin-floor` (`CABIN_FLOOR_Z`) so `car-end-bulkhead` and `cabin-gangway-frame` never Z-fight the floor. */
const PORTAL_SILL_CLEARANCE = .012
export const CABIN_END_DEPTH = .08

/** The opening and its lining share a flat sill and rounded upper corners. */
function portal(outset = 0): THREE.Shape {
  const half = PORTAL_HALF_WIDTH + outset, head = PORTAL_HEAD + outset
  const floor = CABIN_FLOOR_Z - PORTAL_SILL_CLEARANCE - outset, radius = .13 + outset
  const shape = new THREE.Shape()
  shape.moveTo(-half, floor)
  shape.lineTo(half, floor)
  shape.lineTo(half, head - radius)
  shape.quadraticCurveTo(half, head, half - radius, head)
  shape.lineTo(-half + radius, head)
  shape.quadraticCurveTo(-half, head, -half, head - radius)
  shape.closePath()
  return shape
}

export function cutCabinGangway(bulkhead: THREE.Shape): void {
  bulkhead.holes.push(portal())
}

function portalRing(material: THREE.Material, x: number, depth: number, outset: number, inset = 0): THREE.Mesh {
  const outline = portal(outset)
  outline.holes.push(portal(inset))
  const surface = new THREE.ExtrudeGeometry(outline, { depth, bevelEnabled: false, curveSegments: tierSegments(4, 2, 1) })
  surface.rotateY(Math.PI / 2)
  surface.rotateX(Math.PI / 2)
  const mesh = new THREE.Mesh(surface, material)
  mesh.position.x = x - depth / 2
  return mesh
}

/** Brushed surround on the passenger side of an existing car end. */
export function buildCabinGangwayFrame(g: THREE.Group, mats: ModelMaterials, shellEnd: number, outward: number): void {
  if (!isHighDetail()) return
  const depth = .022
  const frame = portalRing(mats.steel, shellEnd - outward * (CABIN_END_DEPTH + depth / 2), depth, .052)
  frame.name = 'cabin-gangway-frame'
  g.add(frame)
}

/** Interior sleeve inside the existing exterior bellows, spanning both end bulkheads. */
export function buildCabinGangway(g: THREE.Group, mats: ModelMaterials, joint: number, light: THREE.Material): void {
  const interior = new THREE.Group()
  interior.name = 'cabin-gangway-interior'
  interior.position.x = joint
  g.add(interior)
  if (atLeastBalanced()) {
    const span = CAR_GAP + 2 * CABIN_END_DEPTH
    const sleeve = portalRing(mats.trainDark, 0, span, .048, .018)
    sleeve.name = 'cabin-gangway-sleeve'
    interior.add(sleeve)
  }
  if (isHighDetail()) {
    for (const x of [-.09, -.03, .03, .09]) {
      const rib = portalRing(mats.rubber, x, .026, .035)
      rib.name = 'cabin-gangway-fold'
      interior.add(rib)
    }
  }
  slab(interior, mats.steel, 0, 0, CABIN_FLOOR_Z - .015, CAR_GAP + .012, 2 * PORTAL_HALF_WIDTH + .034, .032).name = 'cabin-gangway-bridge-plate'
  if (isHighDetail()) {
    for (const x of [-.102, -.068, -.034, 0, .034, .068, .102]) {
      const groove = slab(interior, mats.darkSteel, x, 0, CABIN_FLOOR_Z + .001, .006, 2 * PORTAL_HALF_WIDTH - .045, .002)
      groove.name = 'cabin-gangway-floor-groove'
    }
    const lamp = slab(interior, light, 0, 0, PORTAL_HEAD - .018, .16, .38, .025)
    lamp.name = 'cabin-gangway-light'
  }
}

export interface TrainCabinRefit {
  lining: THREE.Material
  brushed: THREE.Material
  accent: THREE.Material
  aisle: THREE.Material
  light: THREE.Material
  route: THREE.Material
  tv: THREE.Material
  driverDisplay: THREE.Material
  doorDecals: THREE.Material
  expressSeat?: THREE.Material
  expressEndWood?: THREE.Material
}

const sharedRefits = new WeakMap<ModelMaterials, TrainCabinRefit>()

/** Shared constant cabin refit materials and artwork textures owned by one `ModelMaterials` kit. */
export function trainCabinRefitFor(mats: ModelMaterials): TrainCabinRefit {
  let refit = sharedRefits.get(mats)
  if (!refit) {
    refit = createTrainCabinRefit(true)
    sharedRefits.set(mats, refit)
    onDisposeModelMaterials(mats, () => {
      sharedRefits.delete(mats)
      for (const material of Object.values(refit!)) {
        const map = (material as THREE.MeshStandardMaterial).map
        if (map) map.dispose()
        material.dispose()
      }
    })
  }
  return refit
}

export function createCabinLight(): THREE.Material {
  return new THREE.MeshBasicMaterial({ name: 'cabinLight', color: 0xf6fbff })
}

/** Artwork is an original schematic and passenger-information still, shared by every screen in a consist. */
export function createTrainCabinRefit(express = false): TrainCabinRefit {
  const finish = (name: string, color: number, roughness: number, metalness = 0) =>
    new THREE.MeshStandardMaterial({ name, color, roughness, metalness, side: THREE.DoubleSide })
  const screen = (name: string, width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) =>
    new THREE.MeshBasicMaterial({ name, map: canvasTexture(width, height, draw) })
  return {
    lining: new THREE.MeshStandardMaterial({ name: 'cabinLining', color: 0xf2f2ed, emissive: 0x35383b, roughness: .73, side: THREE.DoubleSide }),
    brushed: createCommonStainless('cabinDoubleSided', { name: 'cabinBrushedMetal', color: 0xaab7c0 }),
    accent: finish('cabinRedTrim', 0xa9213c, .48),
    aisle: finish('cabinAisle', 0x4b5765, .92),
    light: createCabinLight(),
    route: screen('cabinRouteArtwork', 512, 128, paintRoute),
    tv: screen('cabinTvArtwork', 256, 128, paintTv),
    driverDisplay: screen('driverCabDisplay', 256, 144, paintDriverDisplay),
    doorDecals: createCabinDoorDecals(),
    ...(express ? {
      expressSeat: new THREE.MeshStandardMaterial({
        name: 'dSeatSatin', color: 0xada398,
        emissive: 0x32302c, roughness: .43, metalness: .16, side: THREE.DoubleSide,
      }),
      expressEndWood: createHardwoodEndMaterial(),
    } : {}),
  }
}

function createHardwoodEndMaterial(): THREE.MeshStandardMaterial {
  const def = finishDef('floor.hardwood')
  if (typeof document !== 'undefined') {
    const map = new THREE.CanvasTexture(finishCanvas(def))
    map.wrapS = THREE.RepeatWrapping
    map.wrapT = THREE.RepeatWrapping
    map.anisotropy = 4
    map.colorSpace = THREE.SRGBColorSpace
    return new THREE.MeshStandardMaterial({
      name: 'floor.hardwood', color: 0xffffff, map, roughness: 0.78, metalness: 0.02, side: THREE.DoubleSide,
    })
  }
  return new THREE.MeshStandardMaterial({
    name: 'floor.hardwood', color: def.tint, roughness: 0.78, metalness: 0.02, side: THREE.DoubleSide,
  })
}

function paintDriverDisplay(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#10212b'; ctx.fillRect(0, 0, 256, 144)
  ctx.fillStyle = '#2d5162'; ctx.fillRect(0, 0, 256, 19)
  ctx.strokeStyle = '#77919c'; ctx.lineWidth = 3
  ctx.beginPath(); ctx.arc(71, 84, 37, Math.PI * .77, Math.PI * 2.23); ctx.stroke()
  ctx.strokeStyle = '#b8e9ec'; ctx.lineWidth = 4
  ctx.beginPath(); ctx.moveTo(71, 84); ctx.lineTo(92, 62); ctx.stroke()
  ctx.fillStyle = '#34525f'
  for (const y of [34, 61, 88, 115]) ctx.fillRect(129, y, 111, 13)
  for (const [i, width] of [76, 42, 62, 32].entries()) {
    ctx.fillStyle = i === 2 ? '#e6bf66' : '#78bfaa'
    ctx.fillRect(129, 34 + i * 27, width, 13)
  }
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string): void {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, 2 * Math.PI)
  ctx.fill()
}

function paintRoute(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#deeff3'
  ctx.fillRect(0, 0, 512, 128)
  ctx.fillStyle = '#176182'
  ctx.fillRect(0, 0, 512, 18)
  ctx.fillRect(0, 18, 91, 110)
  ctx.fillStyle = '#1e7fa1'
  ctx.fillRect(0, 93, 91, 35)
  trainPictogram(ctx, 46, 52, 1)
  ctx.fillStyle = '#2783a1'
  ctx.fillRect(116, 65, 366, 6)
  for (let i = 0; i < 9; i++) {
    const x = 119 + i * 45
    const interchange = i === 2 || i === 6
    dot(ctx, x, 68, interchange ? 10 : 7, '#22657d')
    dot(ctx, x, 68, interchange ? 6 : 4, '#f5fbfc')
    const labelY = i % 2 ? 89 : 43
    ctx.fillStyle = '#486875'
    ctx.fillRect(x - 11, labelY, 22, 4)
    ctx.fillStyle = '#91aeb7'
    ctx.fillRect(x - 8, labelY + 7, 16, 3)
    if (interchange) {
      ctx.fillStyle = i === 2 ? '#b64e65' : '#b18a34'
      ctx.fillRect(x - 6, 104, 12, 10)
    }
  }
}

function trainPictogram(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(scale, scale)
  ctx.fillStyle = '#f1fbfd'
  ctx.fillRect(-19, -18, 38, 32)
  ctx.fillRect(-12, 14, 5, 7)
  ctx.fillRect(7, 14, 5, 7)
  ctx.fillStyle = '#285f7a'
  ctx.fillRect(-13, -12, 26, 12)
  dot(ctx, -11, 7, 2.5, '#285f7a')
  dot(ctx, 11, 7, 2.5, '#285f7a')
  ctx.restore()
}

function paintTv(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#173347'
  ctx.fillRect(0, 0, 256, 128)
  ctx.fillStyle = '#6ab9c7'
  ctx.fillRect(7, 7, 172, 95)
  dot(ctx, 145, 26, 12, '#f7db91')
  ctx.fillStyle = '#328380'
  ctx.fillRect(7, 74, 172, 28)
  for (const [x, height] of [[11, 22], [31, 44], [53, 33], [110, 27], [132, 36], [150, 18]]) {
    ctx.fillStyle = '#4d9aa6'
    ctx.fillRect(x, 74 - height, 17, height)
  }
  trainPictogram(ctx, 91, 65, 1.23)
  for (let i = 0; i < 3; i++) {
    const y = 18 + i * 29
    ctx.fillStyle = ['#6ab9c7', '#e4b36c', '#79b49a'][i]
    ctx.fillRect(190, y, 10, 10)
    ctx.fillStyle = '#c3dce2'
    ctx.fillRect(207, y + 1, 36, 3)
    ctx.fillRect(207, y + 7, 24, 3)
  }
  ctx.fillStyle = '#347b96'
  ctx.fillRect(7, 108, 242, 13)
  ctx.fillStyle = '#d9eef1'
  ctx.fillRect(16, 113, 128, 3)
}

function display(g: THREE.Group, mats: ModelMaterials, face: THREE.Material, name: string, x: number,
  y: number, z: number, side: number, width: number, height: number, tilt: number): void {
  const panel = new THREE.Group()
  panel.name = name
  panel.position.set(x, side * y, z)
  panel.rotation.set(tilt, 0, side === 1 ? 0 : Math.PI, 'ZYX')
  if (isHighDetail()) {
    const housing = slab(panel, mats.trainBody, 0, 0, -.016, width + .028, height + .022, .026)
    housing.name = name + '-housing'
    const bezel = slab(panel, mats.trainDark, 0, 0, 0, width, height, .012)
    bezel.name = name + '-bezel'
  }
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(width - .023, height - .022), face)
  screen.name = name + '-screen'
  screen.position.z = .007
  panel.add(screen)
  g.add(panel)
}

export function buildCabinDisplays(g: THREE.Group, mats: ModelMaterials, refit: TrainCabinRefit, shellWidth: number,
  doorWidth: (x: number) => number, doors: number[], expressFlank?: (z: number) => number): void {
  const routeZ = DOOR_HEAD_Z + .145
  for (const side of [-1, 1]) {
    for (const x of doors) {
      const y = expressFlank ? expressFlank(routeZ) - .088 : shellWidth / 2 - .135
      display(g, mats, refit.route, 'cabin-route-display', x, y,
        routeZ, side, doorWidth(x) - .055, .22, Math.PI * (expressFlank ? .69 : .65))
    }
    // A/B/C/L window recesses reserve at least 35 cm of solid pillar on each
    // side. Put one monitor on that wall in each inter-door bay.
    for (const door of doors.slice(side === 1 ? 0 : 1, side === 1 ? -1 : undefined)) {
      const x = door + side * (doorWidth(door) / 2 + .205)
      const y = (expressFlank?.(2.28) ?? shellWidth / 2) - .088
      display(g, mats, refit.tv, 'cabin-tv', x, y,
        2.28, side, .244, .158, Math.PI / 2)
    }
  }
}
