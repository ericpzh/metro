import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { officeChair } from './OfficeChair.ts'
import { boxModelDetail, omitModelDetail, panelModelDetail, panelStripModelDetail, setModelDetail } from '../../modelDetail.ts'
import { PieceBuilder } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { benchSeatXs, benchSpec, LINKED_SEAT_PITCH } from '../../../sim/benches.ts'
import type { BenchSpec } from '../../../sim/benches.ts'
import { normRot, rotateLocal } from '../../../sim/track.ts'
import type { Module } from '../../../sim/types.ts'

type Vec3 = readonly [number, number, number]
type Material = THREE.MeshStandardMaterial

function part(g: THREE.Group, name: string, material: Material, geometry: THREE.BufferGeometry, at: Vec3 = [0, 0, 0]) {
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = name
  mesh.position.set(...at)
  g.add(mesh)
  return mesh
}

function rounded(g: THREE.Group, name: string, material: Material, at: Vec3, size: Vec3, radius: number) {
  const mesh = part(g, name, material, new RoundedBoxGeometry(...size, 1, radius), at)
  boxModelDetail(mesh)
  return mesh
}

function rail(g: THREE.Group, name: string, material: Material, a: Vec3, b: Vec3, width: number, depth = width) {
  const end = new THREE.Vector3(...b), start = new THREE.Vector3(...a)
  const direction = end.clone().sub(start)
  const centre = start.lerp(end, .5)
  const mesh = rounded(g, name, material, [centre.x, centre.y, centre.z],
    [width, depth, direction.length()], Math.min(width, depth) * .15)
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction.normalize())
  return mesh
}

function tube(g: THREE.Group, name: string, material: Material, points: readonly Vec3[], radius: number, segments = 12) {
  const path = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), false, 'centripetal')
  const mesh = part(g, name, material, new THREE.TubeGeometry(path, segments, radius, 8))
  setModelDetail(mesh, new THREE.TubeGeometry(path, 5, radius, 4))
  return mesh
}

function fitting(g: THREE.Group, name: string, material: Material, at: Vec3, r: number, height: number, sides: number, axial = false) {
  const geometry = new THREE.CylinderGeometry(r, r, height, sides)
  if (axial) geometry.rotateZ(Math.PI / 2)
  else geometry.rotateX(Math.PI / 2)
  return part(g, name, material, geometry, at)
}

function bolt(g: THREE.Group, mats: ModelMaterials, at: Vec3, r = .009, axial = false) {
  const [x, y, z] = at
  omitModelDetail(fitting(g, 'bolt-washer', mats.steel, at, r * 1.46, .003, 10, axial))
  const offset = Math.sign(x) * .0045
  const head: Vec3 = axial ? [x + offset, y, z] : [x, y, z + .0045]
  omitModelDetail(fitting(g, 'hex-bolt-head', mats.steel, head, r, .007, 6, axial))
}

/** Bent end cap cut from a sheet. Each broad face runs continuously around the shoulder radius. */
function waterfallProfile(span: number, segments: number): THREE.BufferGeometry {
  const radius = .105, gauge = .022
  const edge = span / 2
  const shoulder = edge - radius
  const spring = .49 - radius
  const curve = (r: number) => Array.from({ length: segments + 1 }, (_, i) => {
    const angle = i * Math.PI / (2 * segments)
    return new THREE.Vector2(shoulder + r * Math.cos(angle), spring + r * Math.sin(angle))
  })
  const profile = [
    new THREE.Vector2(edge, .017), ...curve(radius), new THREE.Vector2(shoulder - .027, .49),
    new THREE.Vector2(shoulder - .027, .49 - gauge), ...curve(radius - gauge).reverse(),
    new THREE.Vector2(edge - gauge, .017),
  ]
  const geometry = new THREE.ExtrudeGeometry(new THREE.Shape(profile), { depth: .49, bevelEnabled: false })
    .rotateX(Math.PI / 2).translate(0, .245, 0)
  const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal')
  for (let i = 0; i < position.count; i++) {
    if (Math.abs(normal.getY(i)) > .5 || position.getZ(i) < spring - .0001) continue
    const dx = Math.max(0, position.getX(i) - shoulder), dz = Math.max(0, position.getZ(i) - spring)
    const length = Math.hypot(dx, dz)
    const side = Math.sign(dx * normal.getX(i) + dz * normal.getZ(i))
    if (length > 0 && side !== 0) normal.setXYZ(i, side * dx / length, 0, side * dz / length)
  }
  return geometry
}

function steelBench(mats: ModelMaterials, w: number): THREE.Group {
  const g = new THREE.Group(), span = w - .10
  for (const side of [-1, 1]) {
    const shell = part(g, 'folded-stainless-end', mats.steel, waterfallProfile(span, 16))
    shell.rotation.z = side < 0 ? Math.PI : 0
    const x = side * (span / 2 - .051)
    rounded(g, 'recessed-anchor-shoe', mats.benchPowderCoat, [x, 0, .008], [.090, .459, .016], .004)
    rounded(g, 'mounting-flange', mats.steel, [x, 0, .021], [.084, .441, .011], .003)
    for (const y of [-.164, .164]) bolt(g, mats, [x - side * .021, y, .028])
    rounded(g, 'slat-carrier', mats.benchPowderCoat, [side * (span / 2 - .153), 0, .44], [.055, .449, .036], .006)
  }
  for (let i = 0; i < 6; i++) {
    rounded(g, 'hemmed-stainless-slat', mats.steel, [0, (i - 2.5) * .080, .473], [span - .274, .069, .034], .006)
  }
  omitModelDetail(g, true)
  const p = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
  for (const mesh of g.children as THREE.Mesh[]) {
    if (mesh.name !== 'folded-stainless-end') continue
    const side = mesh.rotation.z === 0 ? 1 : -1
    const top = side * (span / 2 - .105), edge = side * span / 2
    panelStripModelDetail(mesh, [[p(edge, -.245, 0), p(edge, .245, 0), p(top, .245, .49), p(top, -.245, .49)]])
  }
  const slat = g.getObjectByName('hemmed-stainless-slat') as THREE.Mesh
  // The low pan spans the six slats and joins the two folded ends.
  const end = span / 2 - .105
  panelStripModelDetail(slat, [[p(-end, -.245, .49), p(end, -.245, .49), p(end, .245, .49), p(-end, .245, .49)]])
  return g
}

function woodBench(mats: ModelMaterials, w: number): THREE.Group {
  const g = new THREE.Group(), span = w - .1
  for (let i = 0; i < 5; i++) {
    const slat = rounded(g, 'wood-bench-slat', mats.benchWood, [0, (i - 2) * .105, .465],
      [span, .089, .048], .008)
    // Grain runs along the extrusion and varies between boards.
    const uv = slat.geometry.getAttribute('uv')
    const position = slat.geometry.getAttribute('position')
    for (let j = 0; j < uv.count; j++) {
      uv.setXY(j, position.getX(j) * .85 + i * .29, uv.getY(j) + i * .23)
    }
  }
  for (const y of [-.224, .224]) {
    rounded(g, 'longitudinal-seat-rail', mats.benchPowderCoat, [0, y, .413], [span - .034, .041, .054], .005)
  }
  for (const side of [-1, 1]) {
    const x = side * (span / 2 - .083)
    rounded(g, 'end-frame-top-rail', mats.benchPowderCoat, [x, 0, .405], [.053, .492, .058], .006)
    rounded(g, 'end-frame-sill', mats.benchPowderCoat, [x - side * .023, 0, .040], [.055, .495, .047], .006)
    for (const direction of [-1, 1]) {
      const y = direction * .223
      rail(g, 'raked-powder-coated-leg', mats.benchPowderCoat, [x - side * .025, y, .06], [x, y, .375], .052, .052)
      const shoeX = x - side * .035
      rounded(g, 'anchor-tab', mats.benchPowderCoat, [shoeX, y, .009], [.104, .097, .018], .004)
      bolt(g, mats, [shoeX - side * .033, y, .019])
      omitModelDetail(tube(g, 'fillet-weld', mats.benchWeld, [
        [x - .025, y + direction * .023, .063],
        [x - .014, y + direction * .027, .064],
        [x + .008, y + direction * .027, .064],
        [x + .024, y + direction * .023, .063],
      ], .003, 5), true)
    }
    for (const y of [-.21, 0, .21]) bolt(g, mats, [x, y, .486], .0055)
  }
  return g
}

// Bend an already rounded cushion while preserving the smooth bevel normals. The
// shear sinks the middle of the seat and leaves a softly rolled nose and heel.
function dish(geometry: THREE.BufferGeometry, halfDepth: number, rise: number): void {
  const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal')
  const n = new THREE.Vector3()
  for (let i = 0; i < position.count; i++) {
    const fraction = position.getY(i) / halfDepth
    const offset = rise * fraction * fraction - rise
    position.setZ(i, position.getZ(i) + offset)
    n.set(normal.getX(i), normal.getY(i) - 2 * rise * fraction / halfDepth * normal.getZ(i), normal.getZ(i)).normalize()
    normal.setXYZ(i, n.x, n.y, n.z)
  }
}

function perforatedBack(width: number, height: number): THREE.BufferGeometry {
  const outline = new THREE.Shape()
  const x = width / 2, y = height / 2, r = .025
  outline.moveTo(-x + r, -y)
  outline.lineTo(x - r, -y)
  outline.quadraticCurveTo(x, -y, x, -y + r)
  outline.lineTo(x, y - r)
  outline.quadraticCurveTo(x, y, x - r, y)
  outline.lineTo(-x + r, y)
  outline.quadraticCurveTo(-x, y, -x, y - r)
  outline.lineTo(-x, -y + r)
  outline.quadraticCurveTo(-x, -y, -x + r, -y)
  const pitch = .041, radius = .010
  const columns = Math.floor((width - .086) / pitch), rows = Math.floor((height - .076) / pitch)
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const cx = (column - (columns - 1) / 2) * pitch + (row % 2 - .5) * pitch / 2
      const cy = (row - (rows - 1) / 2) * pitch
      const hole = new THREE.Path()
      hole.moveTo(cx + radius, cy)
      for (let i = 1; i < 6; i++) {
        const angle = -i * Math.PI / 3
        hole.lineTo(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle))
      }
      hole.closePath()
      outline.holes.push(hole)
    }
  }
  const geometry = new THREE.ExtrudeGeometry(outline, { depth: .003, curveSegments: 4, bevelEnabled: false })
    .translate(0, 0, -.0015).rotateX(Math.PI / 2)
  // Aligned holes can leave zero-area bridge triangles in the triangulated cap.
  const normal = geometry.getAttribute('normal'), valid: number[] = []
  for (let i = 0; i < normal.count; i += 3) {
    if (Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) > .5) valid.push(i, i + 1, i + 2)
  }
  geometry.clearGroups()
  geometry.setIndex(valid)
  const indexed = mergeVertices(geometry, .00001)
  geometry.dispose()
  return indexed
}

function linkedBench(mats: ModelMaterials, spec: BenchSpec): THREE.Group {
  const g = new THREE.Group()
  const perforated = spec.style === 'perforated'
  const width = .55
  const ends = spec.w === 1 ? .350 : .909
  const seatXs = benchSeatXs(spec).map(x => x - (spec.w - 1) / 2)
  rounded(g, 'powder-coated-crossbeam', mats.benchPowderCoat, [0, -.055, .365], [ends * 2 + .035, .103, .080], .010)
  for (const x of [-ends + .053, ends - .053]) {
    rounded(g, 'cast-yoke', mats.steel, [x, -.05, .319], [.091, .154, .136], .026)
    for (const y of [-.31, .31]) {
      rail(g, 'splayed-cast-leg', mats.steel, [x, -.048, .34], [x + Math.sign(x) * .023, y, .043], .053, .046)
      fitting(g, 'leveling-foot-pad', mats.rubber, [x + Math.sign(x) * .023, y, .009], .030, .018, 12)
      omitModelDetail(fitting(g, 'leveling-stem-locknut', mats.steel, [x + Math.sign(x) * .023, y, .026], .016, .017, 6))
    }
  }
  const armXs = spec.w === 1 || perforated ? [-ends, ends] : [-ends, -LINKED_SEAT_PITCH / 2, LINKED_SEAT_PITCH / 2, ends]
  for (const x of armXs) {
    rounded(g, 'arm-mounting-plate', mats.benchPowderCoat, [x, -.061, .412], [.048, .115, .163], .009)
    tube(g, 'radiused-loop-armrest', mats.steel, [
      [x, -.101, .423], [x, -.166, .594], [x, -.117, .661], [x, .130, .656],
      [x, .189, .605], [x, .126, .525], [x, -.021, .448],
    ], .017, 22)
    for (const z of [.397, .452]) bolt(g, mats, [x + (x < 0 ? -.024 : .024), -.054, z], .008, true)
  }
  const cushionMaterial = perforated ? mats.steel : mats.benchVinyl
  for (const [i, cx] of seatXs.entries()) {
    for (const x of [cx - width * .40, cx + width * .40]) {
      rail(g, 'underseat-pressed-bracket', mats.steel, [x, -.192, .402], [x, .205, .415], .029, .058)
      omitModelDetail(rounded(g, 'rubber-isolator', mats.rubber, [x, -.075, .425], [.038, .105, .011], .003))
      for (const y of [-.153, .158]) bolt(g, mats, [x, y, .436], .007)
    }
    const pan = new THREE.Group()
    pan.position.set(cx, .03, .468)
    const shell = rounded(pan, 'formed-seat-pan', mats.steel, [0, 0, -.012], [width + .010, .473, .041], .019)
    dish(shell.geometry, .473 / 2, .014)
    const seat = rounded(pan, perforated ? 'rolled-seat-surface' : 'upholstered-seat-pad', cushionMaterial,
      [0, 0, perforated ? .008 : .018], [width, .447, perforated ? .024 : .072], perforated ? .012 : .034)
    dish(seat.geometry, .447 / 2, .021)
    if (!perforated) {
      const welt = tube(pan, 'seat-upholstery-welt', mats.rubber, [
        [-width / 2 + .020, .158, .006], [-width / 2 + .029, .208, .008],
        [0, .222, .008], [width / 2 - .029, .208, .008], [width / 2 - .020, .158, .006],
      ], .0028, 14)
      omitModelDetail(welt, true)
    }
    g.add(pan)
    const back = new THREE.Group()
    back.position.set(cx, -.208, .745)
    back.rotation.x = .20
    const height = .487
    if (perforated) {
      part(back, `punched-stainless-back-${i + 1}`, mats.steel, perforatedBack(width, height))
      for (const z of [-height / 2 + .011, height / 2 - .011]) {
        rounded(back, 'rolled-back-edge', mats.steel, [0, 0, z], [width, .031, .030], .014)
      }
    } else {
      rounded(back, 'pressed-back-shell', mats.steel, [0, -.011, 0], [width + .006, .049, height], .022)
      rounded(back, 'upholstery-edge-gasket', mats.rubber, [0, .017, .005], [width - .025, .020, height - .022], .009)
      rounded(back, 'upholstered-back-pad', cushionMaterial, [0, .041, .005], [width - .038, .071, height - .031], .031)
    }
    for (const x of [-width / 2 + .019, width / 2 - .019]) {
      rounded(back, 'back-side-channel', mats.steel, [x, -.012, -.025], [.031, .048, height - .031], .014)
      for (const z of [-.204, .162]) bolt(back, mats, [x + Math.sign(x) * .015, -.019, z], .006, true)
    }
    g.add(back)
  }
  omitModelDetail(g, true)
  g.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return
    if (child.name.startsWith('punched-stainless-back-')) {
      panelModelDetail(child, 'y')
      return
    }
    switch (child.name) {
      case 'splayed-cast-leg':
      case 'upholstered-back-pad': panelModelDetail(child, 'y'); break
      case 'powder-coated-crossbeam':
      case 'upholstered-seat-pad':
      case 'rolled-seat-surface': panelModelDetail(child, 'z'); break
    }
  })
  return g
}

export class BenchModel extends PieceBuilder {
  readonly kind = 'bench'
  build(mod: Extract<Module, { type: 'bench' }>): THREE.Group {
    const spec = benchSpec(mod.cfg.variant, mod.cfg.auto), mats = this.ctx.mats
    const g = new THREE.Group()
    const model = spec.style === 'steel' ? steelBench(mats, spec.w)
      : spec.style === 'wood' ? woodBench(mats, spec.w)
      : spec.style === 'office' ? officeChair(mats) : linkedBench(mats, spec)
    if (spec.style === 'office') model.rotation.z = Math.PI
    g.add(model)
    const [dx, dy] = rotateLocal(mod.rot, (spec.w - 1) / 2, 0)
    // Keep the bench on the opposite edge so its front faces into the tile.
    const [ex, ey] = mod.cfg.seatOffset ?? rotateLocal(mod.rot, 0, .075)
    g.position.set(mod.x + .5 + dx + ex, mod.y + .5 + dy + ey, mod.z + 1)
    g.rotation.z = (normRot(mod.rot) * Math.PI) / 2
    return g
  }
}
