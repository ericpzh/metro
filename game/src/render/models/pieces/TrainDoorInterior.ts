import * as THREE from 'three'
import { tForLanguage } from '../../../sim/i18n.ts'
import type { MessageKey } from '../../../sim/i18n.ts'
import { CABIN_FLOOR_Z, DOOR_SILL_Z } from '../../../sim/stock.ts'
import { drawDoorWarningSymbol } from '../../doorWarningSymbol.ts'
import { drawModelText } from '../../modelLabels.ts'
import type { ModelDetail } from '../../detailPolicy.ts'
import { currentModelDetail, isHighDetail, isLowDetail, tierSegments } from '../tierGeometry.ts'
import { canvasTexture, slab } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { carShellAt, curveCarDoor } from './CarShellProfile.ts'
import type { TrainCabinRefit } from './TrainCabinRefit.ts'

const ATLAS_SIZE = 512
const tiles = {
  jamb: { x: 0, height: 512 },
  caution: { x: 128, height: 256 },
  prohibition: { x: 256, height: 256 },
  emergency: { x: 384, height: 288 },
}

type DoorTile = keyof typeof tiles

function bilingual(ctx: CanvasRenderingContext2D, label: MessageKey, x: number, y: number, width: number,
  color = '#20252a', size = 20): void {
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = color
  ctx.font = `bold ${size}px "Microsoft YaHei", sans-serif`
  drawModelText(ctx, tForLanguage('zh-CN', label), x, y, width)
  ctx.font = `bold ${size * .67}px sans-serif`
  drawModelText(ctx, tForLanguage('en', label), x, y + size, width)
}

function paintDoorDecals(ctx: CanvasRenderingContext2D): void {
  // Three bands of hazard tape with a pinch warning between them.
  for (const top of [7, 185, 363]) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(8, top, 112, 125)
    ctx.clip()
    ctx.fillStyle = '#f8c91c'
    ctx.fillRect(8, top, 112, 125)
    ctx.fillStyle = '#1c1e21'
    for (let y = top - 22; y < top + 125; y += 34) {
      ctx.beginPath()
      ctx.moveTo(8, y)
      ctx.lineTo(120, y + 27)
      ctx.lineTo(120, y + 44)
      ctx.lineTo(8, y + 17)
      ctx.fill()
    }
    ctx.restore()
  }
  for (const y of [157, 335]) {
    ctx.save()
    ctx.translate(64, y)
    ctx.scale(.78, .14)
    drawDoorWarningSymbol(ctx, 0, 0, 'pinch')
    ctx.restore()
  }
  for (const [symbol, label, x, y] of [
    ['gap', 'train_door_mind_gap', 192, 43], ['pinch', 'train_door_pinch', 192, 165],
    ['lean', 'train_door_no_leaning', 320, 43], ['touch', 'train_door_no_touch', 320, 165],
  ] as const) {
    ctx.fillStyle = '#f7f9fc'
    ctx.fillRect(x - 60, y - 34, 120, 104)
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(1, .63)
    drawDoorWarningSymbol(ctx, 0, 0, symbol)
    ctx.restore()
    bilingual(ctx, label, x, y + 32, 110, '#26313a', 22)
  }
  ctx.fillStyle = '#a91d36'
  ctx.fillRect(390, 4, 116, 204)
  bilingual(ctx, 'train_door_emergency', 448, 30, 108, '#fff7ef', 20)
  ctx.fillStyle = '#6f1425'
  for (const x of [432, 442, 452, 462]) for (const y of [77, 86, 95]) {
    ctx.beginPath()
    ctx.arc(x, y, 2.5, 0, 2 * Math.PI)
    ctx.fill()
  }
  ctx.fillStyle = '#fff7ef'
  ctx.beginPath()
  ctx.arc(448, 145, 22, 0, 2 * Math.PI)
  ctx.fill()
  ctx.fillStyle = '#721728'
  ctx.beginPath()
  ctx.arc(448, 145, 16, 0, 2 * Math.PI)
  ctx.fill()
  ctx.fillStyle = '#f5c732'
  ctx.fillRect(390, 215, 116, 66)
  bilingual(ctx, 'train_door_alarm', 448, 232, 108, '#2d2623', 18)
}

export function createCabinDoorDecals(): THREE.Material {
  return new THREE.MeshStandardMaterial({ name: 'cabinDoorDecals', roughness: .78, alphaTest: .5,
    map: canvasTexture(ATLAS_SIZE, ATLAS_SIZE, paintDoorDecals) })
}

/** Orient the printed face toward the aisle on either bank, keeping its lettering upright. */
function faceCabin(geometry: THREE.BufferGeometry, side: number): void {
  geometry.rotateX(Math.PI / 2)
  if (side < 0) geometry.rotateZ(Math.PI)
}

function decal(parent: THREE.Object3D, material: THREE.Material, tile: DoorTile, side: number,
  x: number, y: number, z: number, width: number, height: number, rows = 1): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(width, height, 1, rows)
  const uv = geometry.getAttribute('uv')
  const region = tiles[tile]
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (region.x + 128 * uv.getX(i)) / ATLAS_SIZE, 1 - region.height * (1 - uv.getY(i)) / ATLAS_SIZE)
  }
  faceCabin(geometry, side)
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}

export function roundedPlate(width: number, height: number, radius: number, centerZ = 0): THREE.Shape {
  const x = width / 2, z = height / 2
  const shape = new THREE.Shape()
  shape.moveTo(-x + radius, centerZ - z)
  shape.lineTo(x - radius, centerZ - z)
  shape.quadraticCurveTo(x, centerZ - z, x, centerZ - z + radius)
  shape.lineTo(x, centerZ + z - radius)
  shape.quadraticCurveTo(x, centerZ + z, x - radius, centerZ + z)
  shape.lineTo(-x + radius, centerZ + z)
  shape.quadraticCurveTo(-x, centerZ + z, -x, centerZ + z - radius)
  shape.lineTo(-x, centerZ - z + radius)
  shape.quadraticCurveTo(-x, centerZ - z, -x + radius, centerZ - z)
  shape.closePath()
  return shape
}

/** Two opposite-facing rounded plates at ±halfDepth for lightweight Low door frames and gaskets. */
export function doubleSidedShape(shape: THREE.Shape, halfDepth: number, curveSegments: number): THREE.BufferGeometry {
  const base = new THREE.ShapeGeometry(shape, curveSegments)
  base.rotateX(Math.PI / 2)
  const p = base.getAttribute('position'), index = base.index
  const count = index?.count ?? p.count
  const positions: number[] = [], normals: number[] = []
  for (const [y, ny, flip] of [[-halfDepth, -1, false], [halfDepth, 1, true]] as const) {
    for (let i = 0; i < count; i += 3) {
      const tri = flip ? [i, i + 2, i + 1] : [i, i + 1, i + 2]
      for (const k of tri) {
        const slot = index?.getX(k) ?? k
        positions.push(p.getX(slot), p.getY(slot) + y, p.getZ(slot))
        normals.push(0, ny, 0)
      }
    }
  }
  base.dispose()
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  return geometry
}

/** Split the door leaf above the curved lower skirt so skirt bending only slices the plain lower strip. */
export function roundedDoorLeafGeometry(width: number, height: number, windowWidth: number,
  skirtZ: number, low?: boolean | ModelDetail): THREE.BufferGeometry {
  const tier: ModelDetail = typeof low === 'boolean' ? (low ? 'low' : 'high') : (low ?? currentModelDetail())
  const isLow = tier === 'low'
  const rect = (bottom: number, top: number) => new THREE.Shape([
    new THREE.Vector2(-width / 2, bottom), new THREE.Vector2(width / 2, bottom),
    new THREE.Vector2(width / 2, top), new THREE.Vector2(-width / 2, top),
  ])
  const upper = rect(skirtZ, height / 2)
  upper.holes.push(roundedPlate(windowWidth, .86, .075, .28))
  const lower = rect(-height / 2, skirtZ)
  const build = (shape: THREE.Shape) => {
    if (isLow) return doubleSidedShape(shape, .025, 1)
    const g = new THREE.ExtrudeGeometry(shape, { depth: .05, bevelEnabled: false, curveSegments: tier === 'high' ? 6 : 3 })
    g.rotateX(Math.PI / 2)
    g.translate(0, .025, 0)
    return g
  }
  const parts = [build(upper), build(lower)]
  const positions: number[] = [], normals: number[] = []
  for (const part of parts) {
    const p = part.getAttribute('position'), n = part.getAttribute('normal'), idx = part.index
    const count = idx?.count ?? p.count
    for (let i = 0; i < count; i += 3) {
      const slots = [idx?.getX(i) ?? i, idx?.getX(i + 1) ?? i + 1, idx?.getX(i + 2) ?? i + 2]
      // Omit the hidden internal cap along the split seam between upper and lower halves.
      if (!isLow && slots.every(s => Math.abs(p.getZ(s) - skirtZ) < 1e-5 && Math.abs(n.getZ(s)) > .99)) continue
      for (const s of slots) {
        positions.push(p.getX(s), p.getY(s), p.getZ(s))
        normals.push(n.getX(s), n.getY(s), n.getZ(s))
      }
    }
    part.dispose()
  }
  const merged = new THREE.BufferGeometry()
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  return merged
}

function plate(parent: THREE.Object3D, material: THREE.Material, shape: THREE.Shape, side: number,
  x: number, y: number, z: number, name: string): void {
  const geometry = new THREE.ShapeGeometry(shape, 5)
  faceCabin(geometry, side)
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = name
  mesh.position.set(x, y, z)
  parent.add(mesh)
}

export function buildCabinDoorLeaf(door: THREE.Mesh, mats: ModelMaterials, refit: TrainCabinRefit,
  side: number, leaf: number, width: number, height: number, windowWidth: number): void {
  // Continuous 3D rounded rubber surround wraps both faces and lines the 50 mm aperture thickness.
  const gasket = roundedPlate(windowWidth + .020, .880, .082)
  gasket.holes.push(roundedPlate(windowWidth - .032, .828, .056))
  let gasketGeometry: THREE.BufferGeometry
  if (isHighDetail()) {
    gasketGeometry = new THREE.ExtrudeGeometry(gasket, { depth: .056, bevelEnabled: false, curveSegments: 6 })
    gasketGeometry.rotateX(Math.PI / 2)
    gasketGeometry.translate(0, .028, 0)
  } else {
    gasketGeometry = doubleSidedShape(gasket, .028, isLowDetail() ? 2 : 3)
  }
  const gasketMesh = new THREE.Mesh(gasketGeometry, mats.rubber)
  gasketMesh.name = 'cabin-door-window-gasket'
  gasketMesh.position.set(0, 0, .28)
  door.add(gasketMesh)

  if (!isHighDetail()) return

  // Keep all interior door fittings proud of the leaf inner face (-0.025), inset from the
  // vertical meeting edge so they never Z-fight the leaf side face, and within 6 mm of the
  // inner face so they clear the exterior car skin/livery when plugged open (+0.010 m).
  const meetingEdge = -leaf * (width / 2 - .0095)
  const meeting = slab(door, mats.rubber, meetingEdge, -side * .028, 0, .017, .005, height - .018)
  meeting.name = 'cabin-door-meeting-seal'
  const pullX = -leaf * (width / 2 - .043)
  const pullRim = roundedPlate(.046, .156, .012)
  pullRim.holes.push(roundedPlate(.026, .128, .007))
  plate(door, refit.brushed, pullRim, side, pullX, -side * .029, -.035, 'cabin-door-pull-rim')
  plate(door, mats.trainDark, roundedPlate(.029, .131, .008), side, pullX, -side * .0265, -.035, 'cabin-door-pull-recess')
  const kickRail = slab(door, refit.brushed, leaf * .005, -side * .028, -height / 2 + .13, width - .040, .005, .037)
  kickRail.name = 'cabin-door-kick-rail'
  const warnings = decal(door, refit.doorDecals, leaf === -side ? 'caution' : 'prohibition', side,
    -leaf * (width / 2 - .05), -side * .027, .585, .072, .25)
  warnings.name = 'cabin-door-leaf-warnings'
}

export function buildCabinDoorJamb(g: THREE.Group, mats: ModelMaterials, refit: TrainCabinRefit,
  x: number, side: number, width: number, doorWidth: number, flank?: (z: number) => number): void {
  if (isLowDetail()) return
  const face = width / 2
  const at = (z: number) => flank?.(z) ?? face
  for (const jamb of [-1, 1]) {
    const edge = x + jamb * doorWidth / 2
    if (isHighDetail()) {
      const stripe = decal(g, refit.doorDecals, 'jamb', side, edge + jamb * .034,
        side * (face - .072), 1.7, .054, 1.68, flank ? 16 : 1)
      stripe.name = 'cabin-door-jamb-stripe'
      if (flank) {
        const points = stripe.geometry.getAttribute('position')
        for (let i = 0; i < points.count; i++) points.setY(i, side * (flank(1.7 + points.getZ(i)) - face))
        stripe.geometry.computeVertexNormals()
      } else curveCarDoor(stripe, width, side)
    }

    const handleX = edge + jamb * .138, handleY = side * (at(1.43) - .118)
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(.019, .019, .73, tierSegments(10, 6, 4)), refit.brushed)
    handle.rotation.x = Math.PI / 2
    handle.position.set(handleX, handleY, 1.43)
    handle.name = 'cabin-door-jamb-handle'
    g.add(handle)
    if (isHighDetail()) {
      for (const z of [1.07, 1.79]) {
        const mount = slab(g, refit.brushed, handleX, side * (at(z) - .094), z, .037, .06, .035)
        mount.name = 'cabin-door-jamb-handle-mount'
      }
    }
  }

  // Opposite the TV pillar, above the fixed grab handle.
  if (isHighDetail()) {
    const emergencyX = x - side * (doorWidth / 2 + .16)
    const emergencyCover = slab(g, refit.accent, emergencyX, side * (at(2.27) - .069), 2.27, .112, .022, .208)
    emergencyCover.name = 'cabin-door-emergency-cover'
    const emergencyLabel = decal(g, refit.doorDecals, 'emergency', side, emergencyX, side * (at(2.235) - .083), 2.235, .113, .288)
    emergencyLabel.name = 'cabin-door-emergency-label'
  }

  const sillY = side * ((flank?.(CABIN_FLOOR_Z) ?? carShellAt(width, CABIN_FLOOR_Z).y) - .132)
  const threshold = slab(g, refit.brushed, x, sillY, CABIN_FLOOR_Z - .004, doorWidth - .036, .185, .012)
  threshold.name = 'cabin-door-threshold'
  if (isHighDetail()) {
    for (const offset of [-.058, -.02, .02, .058]) {
      const groove = slab(g, mats.darkSteel, x, sillY + offset, CABIN_FLOOR_Z + .002, doorWidth - .06, .004, .002)
      groove.name = 'cabin-door-threshold-groove'
    }
  }
}

/** D's curved leaves share the interior trim but keep their single-leaf cab doorway. */
export function buildDLeafTrim(door: THREE.Mesh, mats: ModelMaterials, refit: TrainCabinRefit,
  side: number, half: number, width: number, flank: (z: number) => number): void {
  if (!isHighDetail()) return
  const pullX = half ? half * .048 : -side * (width / 2 - .113)
  const pullZ = 1.457
  const pullRim = roundedPlate(.046, .156, .012)
  pullRim.holes.push(roundedPlate(.026, .128, .007))
  plate(door, refit.brushed, pullRim, side, pullX, side * (flank(pullZ) - .038), pullZ, 'cabin-door-pull-rim')
  plate(door, mats.trainDark, roundedPlate(.029, .131, .008), side,
    pullX, side * (flank(pullZ) - .03), pullZ, 'cabin-door-pull-recess')
  const kickZ = DOOR_SILL_Z + .164
  const kickRail = slab(door, refit.brushed, half * width / 4, side * (flank(kickZ) - .055), kickZ,
    (half ? width / 2 : width) - .09, .012, .033)
  kickRail.name = 'cabin-door-kick-rail'
  const decalZ = 2.236
  const warnings = decal(door, refit.doorDecals, half === side ? 'prohibition' : 'caution', side, pullX,
    side * (flank(decalZ) - .032), decalZ, .072, .25)
  warnings.name = 'cabin-door-leaf-warnings'
}
