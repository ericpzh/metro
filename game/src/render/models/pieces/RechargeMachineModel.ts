import * as THREE from 'three'
import { applyCommonStainless } from '../../commonMaterials.ts'
import { RECHARGE_KIOSK, WALL_RECHARGE } from '../../../sim/ticketMachines.ts'
import type { Module } from '../../../sim/types.ts'
import { omitModelDetail, setModelDetail } from '../../modelDetail.ts'
import { canvasTexture, ownedMaterial, placeLocal, placeLocalAtEdge } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'

function display(ctx: ModuleContext, wall: boolean): THREE.Material {
  const width = wall ? 384 : 256
  const height = wall ? 256 : 384
  const map = canvasTexture(width, height, (g) => {
    const gradient = g.createLinearGradient(0, 0, 0, height)
    gradient.addColorStop(0, wall ? '#2442a6' : '#147aa8')
    gradient.addColorStop(1, '#72dcf2')
    g.fillStyle = gradient
    g.fillRect(0, 0, width, height)

    g.fillStyle = '#f2fbff'
    g.textAlign = 'center'
    g.font = 'bold 34px "Microsoft YaHei", sans-serif'
    g.fillText('交通卡充值', width / 2, 54)
    g.font = 'bold 15px sans-serif'
    g.fillText('TRANSIT CARD TOP-UP', width / 2, 79)

    const labels = ['充值', '余额查询', '交易记录', '帮助']
    const colors = wall ? ['#8c4dc2', '#128dbc', '#dc8739', '#6456bd'] : ['#16759a', '#16759a', '#16759a', '#16759a']
    const buttonWidth = (width - 66) / 2
    labels.forEach((label, i) => {
      const x = 27 + (i % 2) * (buttonWidth + 12)
      const y = 104 + Math.floor(i / 2) * (wall ? 45 : 61)
      g.fillStyle = colors[i]!
      g.beginPath()
      g.roundRect(x, y, buttonWidth, wall ? 38 : 50, 5)
      g.fill()
      g.fillStyle = '#ffffff'
      g.font = 'bold 17px "Microsoft YaHei", sans-serif'
      g.fillText(label, x + buttonWidth / 2, y + (wall ? 25 : 31))
    })
    if (!wall) {
      g.fillStyle = '#e9f9ff'
      g.fillRect(27, 247, width - 54, 76)
      g.strokeStyle = '#16759a'
      g.lineWidth = 3
      g.strokeRect(109, 260, 38, 23)
      g.fillStyle = '#07577a'
      g.font = 'bold 15px "Microsoft YaHei", sans-serif'
      g.fillText('请将卡片放在感应区', width / 2, 308)
    }
    g.fillStyle = '#143a55'
    g.fillRect(0, height - 27, width, 27)
    g.fillStyle = '#f2fbff'
    g.font = '12px "Microsoft YaHei", sans-serif'
    g.fillText('SELF SERVICE   •   自助服务', width / 2, height - 9)
  })
  return ownedMaterial(ctx, new THREE.MeshBasicMaterial({ name: 'rechargeDisplay', map }))
}

function readerFace(ctx: ModuleContext): THREE.Material {
  const map = canvasTexture(128, 80, (g) => {
    g.fillStyle = '#1c303b'
    g.fillRect(0, 0, 128, 80)
    g.strokeStyle = '#a4e9de'
    g.lineWidth = 3
    g.strokeRect(8, 8, 112, 64)
    g.strokeRect(54, 29, 20, 14)
    for (const radius of [16, 24]) {
      for (const yaw of [0, Math.PI]) {
        g.beginPath()
        g.arc(64, 36, radius, yaw - 0.48, yaw + 0.48)
        g.stroke()
      }
    }
    g.fillStyle = '#a4e9de'
    g.font = '11px sans-serif'
    g.textAlign = 'center'
    g.fillText('TAP CARD', 64, 61)
  })
  return ownedMaterial(ctx, new THREE.MeshBasicMaterial({ name: 'rechargeReader', map }))
}


type Point = THREE.Vector3
type Face = readonly [Point, Point, Point, Point]
type Rect = readonly [number, number, number, number]
type Section = readonly [height: number, front: number, back: number, halfWidth: number]

const FACE: Rect = [0, 0, 1, 1]
const EDGE = 0.005

function corners([z, front, back, w]: Section, edge: number): Point[] {
  const plan = edge === 0
    ? [[-w, front], [w, front], [w, back], [-w, back]]
    : [[-w + edge, front], [w - edge, front], [w, front + edge], [w, back - edge],
      [w - edge, back], [-w + edge, back], [-w, back - edge], [-w, front + edge]]
  return plan.map(([x, y]) => new THREE.Vector3(x, y, z))
}

function wallOf(a: readonly Point[], b: readonly Point[], i: number): Face {
  const j = (i + 1) % a.length
  return [a[i]!, a[j]!, b[j]!, b[i]!]
}

function cap(points: Point[], top: boolean): Face {
  const bounds = new THREE.Box3().setFromPoints(points)
  const { min, max } = bounds
  const at = (x: number, y: number) => new THREE.Vector3(x, y, min.z)
  return top
    ? [at(min.x, min.y), at(max.x, min.y), at(max.x, max.y), at(min.x, max.y)]
    : [at(max.x, min.y), at(min.x, min.y), at(min.x, max.y), at(max.x, max.y)]
}

function sample([a, b, c, d]: Face, u: number, v: number): Point {
  return a.clone().lerp(b, u).lerp(d.clone().lerp(c, u), v)
}

function region(face: Face, [u0, v0, u1, v1]: Rect, depth = 0): Face {
  const delta = face[1].clone().sub(face[0]).cross(face[3].clone().sub(face[0])).normalize().multiplyScalar(-depth)
  return [sample(face, u0, v0).add(delta), sample(face, u1, v0).add(delta),
    sample(face, u1, v1).add(delta), sample(face, u0, v1).add(delta)]
}

function outline([u0, v0, u1, v1]: Rect): THREE.Vector2[] {
  return [new THREE.Vector2(u0, v0), new THREE.Vector2(u1, v0), new THREE.Vector2(u1, v1), new THREE.Vector2(u0, v1)]
}

/** Coplanar skins share one normal per face. The metal folds are explicit narrow facets. */
class PanelMesh {
  readonly positions: number[] = []
  readonly normals: number[] = []
  readonly uvs: number[] = []

  face(face: Face, openings: readonly Rect[] = [], outer = outline(FACE)): void {
    const holes = openings.map(outline)
    const triangles = openings.length || outer.length !== 4
      ? THREE.ShapeUtils.triangulateShape(outer, holes) : [[0, 1, 2], [0, 2, 3]]
    this.polygon(face, [...outer, ...holes.flat()], triangles)
  }

  polygon(face: Face, uv: THREE.Vector2[], triangles: number[][]): void {
    const normal = face[1].clone().sub(face[0]).cross(face[3].clone().sub(face[0])).normalize()
    const points = uv.map(({ x, y }) => sample(face, x, y))
    for (const triangle of triangles) {
      for (const index of triangle) {
        this.positions.push(...points[index]!.toArray())
        this.normals.push(...normal.toArray())
        this.uvs.push(...uv[index]!.toArray())
      }
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2))
    return g
  }

  mesh(parent: THREE.Group, material: THREE.Material, name: string): THREE.Mesh {
    const mesh = new THREE.Mesh(this.geometry(), material)
    mesh.name = name
    parent.add(mesh)
    return mesh
  }
}

/** Fold the sides into an opening, then return its inset face for a lid, glazing or a slot floor. */
function pocket(face: Face, opening: Rect, depth: number, returns: PanelMesh): Face {
  const outer = region(face, opening)
  const inner = region(face, opening, depth)
  const [entry, floor] = depth > 0 ? [outer, inner] : [inner, outer]
  for (let i = 0; i < 4; i++) returns.face(wallOf(entry, floor, i))
  return inner
}

function cutSlots(face: Face, slots: Rect[], panel: PanelMesh, shadows: PanelMesh, depth = 0.009): void {
  panel.face(face, slots)
  for (const slot of slots) shadows.face(pocket(face, slot, depth, shadows))
}

function vents([u0, v0, u1, v1]: Rect, count: number): Rect[] {
  const step = (v1 - v0) / count
  return Array.from({ length: count }, (_, i) => [u0, v0 + i * step, u1, v0 + (i + 0.42) * step])
}

function fastener(face: Face, x: number, y: number, hardware: PanelMesh, shadows: PanelMesh): void {
  const centre = sample(face, x, y)
  const u = face[1].clone().sub(face[0]).normalize()
  const v = face[3].clone().sub(face[0]).normalize()
  const d = u.clone().cross(v).normalize().multiplyScalar(0.0005)
  const r = 0.004
  const at = (a: number, b: number) => centre.clone().addScaledVector(u, a).addScaledVector(v, b).add(d)
  const mount: Face = [at(-r, -r), at(r, -r), at(r, r), at(-r, r)]
  const circle = Array.from({ length: 10 }, (_, i) => {
    const theta = 2 * Math.PI * i / 10
    return new THREE.Vector2(0.5 + 0.5 * Math.cos(theta), 0.5 + 0.5 * Math.sin(theta))
  })
  hardware.polygon(mount, circle, Array.from({ length: 8 }, (_, i) => [0, i + 1, i + 2]))
  shadows.face(region(mount, [0.23, 0.45, 0.77, 0.55], -0.0003))
}

function serviceDoor(face: Face, location: Rect, skin: PanelMesh, covers: PanelMesh, shadows: PanelMesh,
  hardware: PanelMesh, louvers: readonly Rect[], locks = false): void {
  skin.face(face, [location])
  const recess = pocket(face, location, 0.006, shadows)
  const lid: Rect = [0.014, 0.017, 0.986, 0.983]
  shadows.face(recess, [lid])
  const door = pocket(recess, lid, -0.004, shadows)
  const latch: Rect = [0.855, 0.45, 0.925, 0.53]
  cutSlots(door, locks ? [...louvers, latch] : [...louvers], covers, shadows)
  if (locks) {
    const handle = region(door, [0.874, 0.48, 0.906, 0.497], 0.004)
    hardware.face(handle)
  }
  for (const x of [0.055, 0.945]) {
    for (const y of [0.075, 0.925]) fastener(door, x, y, hardware, shadows)
  }
}

function decal(parent: THREE.Group, face: Face, material: THREE.Material, name: string, keep = false): void {
  const surface = new PanelMesh()
  surface.face(face)
  const mesh = surface.mesh(parent, material, name)
  if (!keep) omitModelDetail(mesh)
}

export function buildRechargeMachine(ctx: ModuleContext, mod: Extract<Module, { type: 'tvm' }>): THREE.Group {
  const wall = mod.cfg.variant === 'recharge-wall'
  const root = new THREE.Group()
  const cabinet = new THREE.Group()
  root.add(cabinet)
  const skin = new PanelMesh(), covers = new PanelMesh(), returns = new PanelMesh()
  const controls = new PanelMesh(), metalwork = new PanelMesh(), scanner = new PanelMesh()
  const material = (name: string, color: string, roughness: number, metalness: number) =>
    ownedMaterial(ctx, new THREE.MeshStandardMaterial({ name, color, roughness, metalness }))

  const halfDepth = wall ? WALL_RECHARGE.depth / 2 : RECHARGE_KIOSK.depth / 2
  const base = wall ? WALL_RECHARGE.bottom : 0
  const top = wall ? WALL_RECHARGE.top : RECHARGE_KIOSK.top
  const w = wall ? WALL_RECHARGE.width / 2 : 0.35
  // A single rear plane tapers from the foot to the crown, including the height
  // where the front folds through the payment console.
  const rear = (z: number) => THREE.MathUtils.lerp(halfDepth, 0.187, (z - 0.013) / (top - EDGE - 0.013))
  const sections: Section[] = wall
    ? [[base, -0.119, halfDepth, w - EDGE], [base + EDGE, -halfDepth, halfDepth, w],
      [1.185, -halfDepth, halfDepth, w], [top - EDGE, -halfDepth, halfDepth, w],
      [top, -0.119, halfDepth, w - EDGE]]
    : [[base, -0.267, 0.267, w - 0.009], [0.013, -halfDepth, halfDepth, w],
      [0.848, -halfDepth, rear(0.848), w], [1.03, -0.09, rear(1.03), w],
      [top - EDGE, -0.055, 0.187, w], [top, -0.049, 0.181, w - EDGE]]

  const rings = sections.map(section => corners(section, EDGE))
  const capOutline = (face: Face) => {
    const u = EDGE / face[0].distanceTo(face[1])
    const v = EDGE / face[0].distanceTo(face[3])
    return [[u, 0], [1 - u, 0], [1, v], [1, 1 - v], [1 - u, 1], [u, 1], [0, 1 - v], [0, v]]
      .map(([x, y]) => new THREE.Vector2(x, y))
  }
  const topFace = cap(rings.at(-1)!, true)
  const topSlots = vents([0.19, 0.32, 0.81, 0.80], 7)
  skin.face(topFace, topSlots, capOutline(topFace))
  for (const slot of topSlots) returns.face(pocket(topFace, slot, 0.005, returns))
  const bottomFace = cap(rings[0]!, false)
  const feedthrough: Rect = [0.42, 0.20, 0.58, 0.33]
  skin.face(bottomFace, [feedthrough], capOutline(bottomFace))
  const cableWell = pocket(bottomFace, feedthrough, 0.012, returns)
  returns.face(cableWell)
  for (const x of [0.17, 0.83]) fastener(cableWell, x, 0.5, metalwork, returns)
  let fasciaLow: Face | undefined
  const surround: Rect = wall ? [0.035, 0.035, 0.965, 0.965] : [0.024, 0.035, 0.976, 0.97]
  const glass: Rect = wall ? [0.064, 0.143, 0.936, 0.869] : [0.087, 0.07, 0.913, 0.937]

  for (let band = 0; band < rings.length - 1; band++) {
    for (let side = 0; side < 8; side++) {
      const face = wallOf(rings[band]!, rings[band + 1]!, side)
      if (band === (wall ? 2 : 3) && side === 0) {
        skin.face(face, [surround])
        const bezel = pocket(face, surround, 0.003, returns)
        controls.face(bezel, [glass])
        const screen = pocket(bezel, glass, 0.003, returns)
        decal(cabinet, screen, display(ctx, wall), 'recharge-touchscreen', true)
        // Keep the full dark fascia in Low and seat its screen as a separate visible pane.
        fasciaLow = bezel
      } else if (band === (wall ? 1 : 2) && side === 0) {
        const console: Rect = [0.037, 0.10, 0.963, 0.90]
        const left: Rect = [0.064, 0.16, 0.435, 0.81]
        const right: Rect = [0.565, 0.16, 0.936, 0.81]
        skin.face(face, [console])
        const deck = pocket(face, console, 0.003, returns)
        controls.face(deck, [left, right])
        const reader = pocket(deck, wall ? right : left, 0.009, returns)
        decal(cabinet, reader, readerFace(ctx), 'contactless-reader')
        const other = pocket(deck, wall ? left : right, 0.010, returns)
        if (wall) cutSlots(other, [[0.12, 0.39, 0.88, 0.58]], covers, returns)
        else {
          controls.face(other, [[0.13, 0.13, 0.87, 0.87]])
          scanner.face(pocket(other, [0.13, 0.13, 0.87, 0.87], 0.002, returns))
          returns.face(region(other, [0.46, 0.44, 0.54, 0.56], 0.0014))
        }
      } else if (!wall && band === 1 && side === 0) {
        serviceDoor(face, [0.045, 0.075, 0.955, 0.905], skin, covers, returns, metalwork,
          [[0.18, 0.868, 0.82, 0.892]], true)
      } else if (band === 1 && side === 4) {
        serviceDoor(face, [0.05, 0.095, 0.95, 0.91], skin, covers, returns, metalwork,
          vents([0.17, 0.16, 0.72, 0.35], 6), !wall)
      } else if (band === (wall ? 2 : 3) && side === 4) {
        serviceDoor(face, [0.06, 0.074, 0.94, 0.92], skin, covers, returns, metalwork,
          vents([0.20, 0.70, 0.80, 0.855], 6), !wall)
      } else if (band === 1 && (side === 2 || side === 6)) {
        serviceDoor(face, [0.115, 0.14, 0.885, wall ? 0.80 : 0.57], skin, covers, returns, metalwork,
          vents([0.22, 0.20, 0.78, 0.73], wall ? 6 : 8))
      } else if (band === (wall ? 2 : 3) && (side === 2 || side === 6)) {
        cutSlots(face, vents([0.25, 0.78, 0.75, 0.91], 5), skin, returns)
      } else {
        skin.face(face)
      }
    }
  }

  const shell = skin.mesh(cabinet, applyCommonStainless(material('rechargeSilver', '#a1a9ae', 0.53, 0.18), 'satinSheet'), 'folded-cabinet-shell')
  const simplified = new PanelMesh()
  const lowRings = sections.filter((_, i) => i !== 1).map(section => corners(section, 0))
  simplified.face(cap(lowRings[0]!, false))
  simplified.face(cap(lowRings.at(-1)!, true))
  for (let band = 0; band < lowRings.length - 1; band++) {
    for (let side = 0; side < 4; side++) {
      const face = wallOf(lowRings[band]!, lowRings[band + 1]!, side)
      // The reduced shell retains the fascia cutout on the same face as High.
      simplified.face(face, side === 0 && band === lowRings.length - 3 ? [surround] : [])
    }
  }
  setModelDetail(shell, simplified.geometry())
  omitModelDetail(covers.mesh(cabinet, material('rechargeCovers', '#90999f', 0.55, 0.17), 'inset-service-panels'))
  omitModelDetail(returns.mesh(cabinet, material('rechargeSeams', '#333a40', 0.64, 0.12), 'folded-returns-and-vent-backs'))
  omitModelDetail(metalwork.mesh(cabinet, applyCommonStainless(material('rechargeHardware', '#bcc5c8', 0.43, 0.34), 'satinSheet'), 'fasteners-and-payment-hardware'))
  if (!wall) omitModelDetail(scanner.mesh(cabinet, material('rechargeScanner', '#619199', 0.24, 0.14), 'qr-scanner-glass'))
  const bezels = controls.mesh(cabinet, material('rechargeControls', '#22292e', 0.34, 0.16), 'display-and-payment-fascia')
  if (fasciaLow) {
    // The screen is recessed 3 mm behind the fascia, so retain the aperture in Low.
    const low = new PanelMesh()
    low.face(fasciaLow, [glass])
    setModelDetail(bezels, low.geometry())
  }
  if (wall) {
    cabinet.position.y = -0.5 + halfDepth
    cabinet.rotation.z = Math.PI
    return placeLocal(root, mod)
  }
  return placeLocalAtEdge(root, mod, RECHARGE_KIOSK.depth, ctx.data?.modules)
}
