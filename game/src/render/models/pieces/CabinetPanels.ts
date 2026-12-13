import * as THREE from 'three'

type Point = THREE.Vector3
export type PanelFace = readonly [Point, Point, Point, Point]
export type PanelRect = readonly [number, number, number, number]
export type CabinetSection = readonly [height: number, front: number, back: number, halfWidth: number]

const FULL_PANEL: PanelRect = [0, 0, 1, 1]

export function cabinetCorners([z, front, back, w]: CabinetSection, edge: number): Point[] {
  const plan = edge === 0
    ? [[-w, front], [w, front], [w, back], [-w, back]]
    : [[-w + edge, front], [w - edge, front], [w, front + edge], [w, back - edge],
      [w - edge, back], [-w + edge, back], [-w, back - edge], [-w, front + edge]]
  return plan.map(([x, y]) => new THREE.Vector3(x, y, z))
}

export function cabinetWall(a: readonly Point[], b: readonly Point[], i: number): PanelFace {
  const j = (i + 1) % a.length
  return [a[i]!, a[j]!, b[j]!, b[i]!]
}

export function cabinetCap(points: Point[], top: boolean): PanelFace {
  const bounds = new THREE.Box3().setFromPoints(points)
  const { min, max } = bounds
  const at = (x: number, y: number) => new THREE.Vector3(x, y, min.z)
  return top
    ? [at(min.x, min.y), at(max.x, min.y), at(max.x, max.y), at(min.x, max.y)]
    : [at(max.x, min.y), at(min.x, min.y), at(min.x, max.y), at(max.x, max.y)]
}

function sample([a, b, c, d]: PanelFace, u: number, v: number): Point {
  return a.clone().lerp(b, u).lerp(d.clone().lerp(c, u), v)
}

export function panelRegion(face: PanelFace, [u0, v0, u1, v1]: PanelRect, depth = 0): PanelFace {
  const delta = face[1].clone().sub(face[0]).cross(face[3].clone().sub(face[0])).normalize().multiplyScalar(-depth)
  return [sample(face, u0, v0).add(delta), sample(face, u1, v0).add(delta),
    sample(face, u1, v1).add(delta), sample(face, u0, v1).add(delta)]
}

function outline([u0, v0, u1, v1]: PanelRect): THREE.Vector2[] {
  return [new THREE.Vector2(u0, v0), new THREE.Vector2(u1, v0), new THREE.Vector2(u1, v1), new THREE.Vector2(u0, v1)]
}

/** Coplanar skins share one normal per face. The metal folds are explicit narrow facets. */
export class PanelMesh {
  readonly positions: number[] = []
  readonly normals: number[] = []
  readonly uvs: number[] = []

  face(face: PanelFace, openings: readonly PanelRect[] = [], outer = outline(FULL_PANEL)): void {
    const holes = openings.map(outline)
    const triangles = openings.length || outer.length !== 4
      ? THREE.ShapeUtils.triangulateShape(outer, holes) : [[0, 1, 2], [0, 2, 3]]
    this.polygon(face, [...outer, ...holes.flat()], triangles)
  }

  polygon(face: PanelFace, uv: THREE.Vector2[], triangles: number[][]): void {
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
export function panelPocket(face: PanelFace, opening: PanelRect, depth: number, returns: PanelMesh): PanelFace {
  const outer = panelRegion(face, opening)
  const inner = panelRegion(face, opening, depth)
  // Both recessed pockets (depth > 0, inward returns) and raised lids (depth < 0, outward returns)
  // keep [outer -> inner] order so side-wall normals always face the open gap.
  for (let i = 0; i < 4; i++) returns.face(cabinetWall(outer, inner, i))
  return inner
}

export function cutSlots(face: PanelFace, slots: PanelRect[], panel: PanelMesh, shadows: PanelMesh, depth = 0.009): void {
  panel.face(face, slots)
  for (const slot of slots) shadows.face(panelPocket(face, slot, depth, shadows))
}

export function ventSlots([u0, v0, u1, v1]: PanelRect, count: number): PanelRect[] {
  const step = (v1 - v0) / count
  return Array.from({ length: count }, (_, i) => [u0, v0 + i * step, u1, v0 + (i + 0.42) * step])
}

export function fastener(face: PanelFace, x: number, y: number, hardware: PanelMesh, shadows: PanelMesh): void {
  const centre = sample(face, x, y)
  const u = face[1].clone().sub(face[0]).normalize()
  const v = face[3].clone().sub(face[0]).normalize()
  const d = u.clone().cross(v).normalize().multiplyScalar(0.0005)
  const r = 0.004
  const at = (a: number, b: number) => centre.clone().addScaledVector(u, a).addScaledVector(v, b).add(d)
  const mount: PanelFace = [at(-r, -r), at(r, -r), at(r, r), at(-r, r)]
  const circle = Array.from({ length: 10 }, (_, i) => {
    const theta = 2 * Math.PI * i / 10
    return new THREE.Vector2(0.5 + 0.5 * Math.cos(theta), 0.5 + 0.5 * Math.sin(theta))
  })
  hardware.polygon(mount, circle, Array.from({ length: 8 }, (_, i) => [0, i + 1, i + 2]))
  shadows.face(panelRegion(mount, [0.23, 0.45, 0.77, 0.55], -0.0003))
}

export function serviceDoor(face: PanelFace, location: PanelRect, skin: PanelMesh, covers: PanelMesh, shadows: PanelMesh,
  hardware: PanelMesh, louvers: readonly PanelRect[], locks = false, otherOpenings: readonly PanelRect[] = []): void {
  skin.face(face, [location, ...otherOpenings])
  const recess = panelPocket(face, location, 0.006, shadows)
  const lid: PanelRect = [0.014, 0.017, 0.986, 0.983]
  shadows.face(recess, [lid])
  const door = panelPocket(recess, lid, -0.004, shadows)
  const latch: PanelRect = [0.855, 0.45, 0.925, 0.53]
  cutSlots(door, locks ? [...louvers, latch] : [...louvers], covers, shadows)
  if (locks) {
    const handle = panelRegion(door, [0.874, 0.48, 0.906, 0.497], 0.004)
    hardware.face(handle)
  }
  for (const x of [0.055, 0.945]) {
    for (const y of [0.075, 0.925]) fastener(door, x, y, hardware, shadows)
  }
}
