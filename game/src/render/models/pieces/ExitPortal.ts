import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { ownedMaterial, slab, type ModuleContext } from '../PieceBuilder.ts'
import { isHighDetail, isLowDetail, tierSegments } from '../tierGeometry.ts'
import { EXIT_BASE_HEIGHT, EXIT_EAVE, EXIT_KNEE } from './ExitLanding.ts'
import { EXIT_H, EXIT_BACK_Y } from '../../../sim/exits.ts'

/** Repeated hardware shares a single mesh per finish, including in the Unity export. */
function fittings(parent: THREE.Group, material: THREE.Material, name: string) {
  const parts: THREE.BufferGeometry[] = []
  return {
    box(x: number, y: number, z: number, w: number, d: number, h: number) {
      parts.push(new THREE.BoxGeometry(w, d, h).translate(x, y, z))
    },
    pipe(x: number, y: number, z: number, endY: number, endZ: number, radius = .025) {
      const dy = endY - y, dz = endZ - z
      parts.push(new THREE.CylinderGeometry(radius, radius, Math.hypot(dy, dz), tierSegments(12, 6, 4))
        .rotateX(Math.atan2(dz, dy)).translate(x, (y + endY) / 2, (z + endZ) / 2))
    },
    finish() {
      if (!parts.length) return
      const mesh = new THREE.Mesh(mergeGeometries(parts), material)
      mesh.name = name
      parent.add(mesh)
      parts.forEach(part => part.dispose())
    },
  }
}

export function entranceStone(ctx: ModuleContext) {
  return ownedMaterial(ctx, new THREE.MeshStandardMaterial({color: 0x62696c, roughness: .82, metalness: .04}))
}

/** Street-facing threshold. Local origin at the foot of the steps, z=0 at pavement. */
export function buildFloodSteps(parent: THREE.Group, ctx: ModuleContext, cx: number, width: number, street: number) {
  const g = new THREE.Group()
  g.name = 'exit-threshold'
  g.position.set(cx, street, 0)
  parent.add(g)
  const { steel, darkSteel } = ctx.mats
  const high = isHighDetail(), low = isLowDetail()
  const rise = EXIT_BASE_HEIGHT / 3
  const stone = entranceStone(ctx)
  const nosing = fittings(g, steel, 'exit-anti-slip-nosing')
  for (let i = 0; i < 3; ++i) {
    const y = -.30 * i, z = rise * (i + 1)
    slab(g, stone, 0, y - .15, z + .004, width - .025, .30, .008).name = 'exit-granite-tread'
    if (!low) {
      nosing.box(0, y + .002, z - .004, width - .03, .006, .028)
      for (const inset of high ? [.022, .052] : [.025]) nosing.box(0, y - inset, z + .009, width - .03, .014, .003)
    }
  }
  nosing.finish()
  const drain = width - .08
  slab(g, darkSteel, 0, .13, .005, drain, .25, .01).name = 'exit-drain-trench'
  if (!low) {
    const grate = fittings(g, steel, 'exit-drain-grate')
    for (const y of [.012, .13, .248]) grate.box(0, y, .015, drain, .014, .012)
    const n = Math.ceil(drain / (high ? .047 : .12))
    for (let i = 0; i < n; i++) grate.box(((i + .5) / n - .5) * drain, .13, .014, .018, .234, .009)
    grate.finish()
  }
  for (const sign of [-1, 1]) {
    const x = sign * (width / 2 - .41)
    const rail = fittings(g, steel, 'exit-step-handrail')
    for (const h of low ? [.9] : [.7, .9]) {
      if (low) {
        const beam = slab(g, steel, x, -.44, h + .28, .05, .76, .05)
        beam.rotation.x = -Math.atan(.5)
        beam.name = 'exit-step-handrail'
      } else rail.pipe(x, -.78, h + EXIT_BASE_HEIGHT, -.10, h + .11)
      if (!low) {
        rail.pipe(x, -.93, h + EXIT_BASE_HEIGHT, -.78, h + EXIT_BASE_HEIGHT)
        rail.pipe(x, -.10, h + .11, .08, h + .11)
      }
    }
    for (const [y, z] of [[-.78, EXIT_BASE_HEIGHT], [-.10, rise]]) {
      if (low) rail.box(x, y, z + .45, .05, .05, .9)
      else rail.pipe(x, y, z, y, 1.35 - (y + .78) * .5)
      if (high) rail.pipe(x, y, z, y, z + .032, .062)
    }
    if (!low) rail.pipe(x, .08, .81, .08, 1.01)
    rail.finish()
  }
}

/** Portal lintel on covered exits; uncovered exits only keep the stone step cheeks. */
export function buildPortal(house: THREE.Group, ctx: ModuleContext, cx: number, width: number,
  covered: boolean, front: number, beam: THREE.Material, signWidth: number) {
  const { steel, darkSteel, glow } = ctx.mats
  const high = isHighDetail(), low = isLowDetail()
  const stone = entranceStone(ctx)
  if (!covered) {
    for (const sign of [-1, 1]) {
      const x = cx + sign * (width / 2 - .14)
      slab(house, stone, x, 2.18, -.15, .268, .64, .30).name = 'exit-step-cheek'
    }
    return
  }
  const bottom = 3, depth = .4, boardHeight = .82
  const centre = front - depth / 2
  slab(house, beam, cx, centre, bottom + boardHeight / 2, signWidth, depth, boardHeight).name = 'exit-shutter-box'
  if (!low) {
    slab(house, steel, cx, centre, bottom - .012, signWidth - .04, .31, .024).name = 'exit-shutter-soffit'
    slab(house, darkSteel, cx, centre, bottom - .026, signWidth - .15, .076, .007).name = 'exit-shutter-slot'
    if (high) {
      const lips = fittings(house, steel, 'exit-shutter-lips')
      for (const s of [-1, 1]) lips.box(cx, centre + s * .044, bottom - .03, signWidth - .14, .012, .018)
      lips.finish()
    }
  }
  for (const sign of [-1, 1]) {
    const x = cx + sign * (width / 2 - .14)
    // A solid cheek supports the street columns beyond the top riser.
    slab(house, stone, x, 2.18, -.15, .268, .64, .30).name = 'exit-step-cheek'
    const inner = x - sign * .165
    slab(house, darkSteel, inner, 1.84, .45, .045, .094, .90).name = 'exit-flood-channel'
    if (!low) {
      const channel = fittings(house, steel, 'exit-flood-channel-flanges')
      for (const y of [1.788, 1.892]) channel.box(inner - sign * .014, y, .45, .09, .012, .90)
      channel.finish()
    }
  }
  if (low) return
  // Thin louvres line the projecting section of the eave. The street edge is
  // kept clear so the lettering can be read looking up from the pavement.
  const start = front + .015, end = EXIT_EAVE - .06
  const z = EXIT_H - .171
  const trim = fittings(house, steel, 'exit-eave-lining')
  const count = high ? Math.ceil((end - start) / .104) : 1
  const pitch = (end - start) / count
  for (let i = 0; i < count; ++i) trim.box(cx, start + (i + .5) * pitch, z, width - .18, pitch - .012, .05)
  for (const sign of [-1, 1]) {
    trim.box(cx + sign * (width / 2 - .07), (start + end) / 2, z + .1, .09, end - start, .25)
    slab(house, glow, cx + sign * width * .29, (start + end) / 2, z - .036, .055, end - start - .045, .025)
      .name = 'exit-eave-led'
  }
  // Folded return closes the front of the slatted soffit.
  trim.box(cx, end, z + .081, width - .05, .042, .218)
  trim.finish()
}

/** Cladding joints and glazing shoe on straight runs of the solid wall. */
export function dressKneeWall(parent: THREE.Group, ctx: ModuleContext, x: number, y: number,
  length: number, depth: number, rear: boolean) {
  if (isLowDetail() || length < .08) return
  const channel = slab(parent, ctx.mats.steel, x, y, EXIT_KNEE + .032,
    rear ? length : .10, rear ? .10 : length, .064)
  channel.name = 'exit-glass-shoe'
  if (!isHighDetail()) return
  const joints = fittings(parent, ctx.mats.darkSteel, 'exit-stone-joints')
  const count = Math.max(1, Math.round(length / .9))
  for (let i = 1; i < count; ++i) {
    const offset = length * (i / count - .5)
    joints.box(x + (rear ? offset : 0), y + (rear ? 0 : offset), EXIT_KNEE / 2,
      rear ? .009 : depth + .004, rear ? depth + .004 : .009, EXIT_KNEE)
  }
  joints.finish()
}


/** Raised standing seams cut to the same longitudinal profile as the metal roof. */
export function roofSeams(parent: THREE.Group, ctx: ModuleContext, cx: number, width: number,
  height: (y: number) => number, front = EXIT_EAVE, rear = EXIT_BACK_Y) {
  if (!isHighDetail()) return
  const panels = Math.max(3, Math.round(width / .87))
  const geometry = new THREE.BufferGeometry()
  const vertices: number[] = [], indices: number[] = []
  const segments = 24
  for (let i = 1; i < panels; ++i) {
    const x = cx + width * (i / panels - .5)
    for (let j = 0; j <= segments; j++) {
      const y = rear + .04 + (front - rear - .08) * j / segments
      const z = height(y)
      const a = vertices.length / 3
      vertices.push(x - .015,y,z - .006, x - .01,y,z + .023, x + .01,y,z + .023, x + .015,y,z - .006)
      if (j > 0) for (let k = a; k < a + 3; ++k) indices.push(k-4,k-3,k, k,k-3,k+1)
    }
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const mesh = new THREE.Mesh(geometry, ctx.mats.steel)
  mesh.name = 'exit-roof-standing-seams'
  parent.add(mesh)
}
