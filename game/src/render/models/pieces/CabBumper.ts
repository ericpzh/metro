import * as THREE from 'three'
import { slab } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { omitModelDetail, setModelDetail } from '../../modelDetail.ts'
import { cabPaneOutline } from './CabApertures.ts'
import { CabFrontSurface } from './CabFrontSurface.ts'
import { rakeCabFittings } from './CabRake.ts'
import { cabShellGeometry } from './TrainShell.ts'

export const CAB_RECESS_BACK = -.59
type BumperStock = 'A' | 'B'
const profiles = {
  A: { foot: .913, knee: .752, bend: .699, span: .612, bottom: .503, shoulder: .754, crown: .848, lowerSpan: 1.081, bayWidth: 1.72,
    grilleCentre: 1.099, grilleZ: .744, grilleWidth: .321, grilleHeight: .252, grilleRadius: .052,
    grilleBackWidth: .279, grilleBackHeight: .214, slatCount: 4, slatBase: .681, slatPitch: .042,
    slatWidth: .242, endSlatWidth: .210, seamWidth: 1.42, seamZ: .928 },
  B: { foot: .798, knee: .639, bend: .595, span: .527, bottom: .498, shoulder: .801, crown: .887, lowerSpan: .951, bayWidth: 1.49,
    grilleCentre: .995, grilleZ: .769, grilleWidth: .402, grilleHeight: .292, grilleRadius: .068,
    grilleBackWidth: .36, grilleBackHeight: .254, slatCount: 6, slatBase: .675, slatPitch: .038,
    slatWidth: .304, endSlatWidth: .272, seamWidth: 1.345, seamZ: 1.006 },
}
type BumperProfile = typeof profiles.A

// Start at the right foot with the opening to the left of the path.
function arch(profile: BumperProfile, margin: number, steps: number): THREE.Vector2[] {
  const { foot, knee, bend, span, bottom, shoulder, crown } = profile
  const path = new THREE.Path()
  path.moveTo(foot + margin, bottom)
  path.lineTo(knee + margin, shoulder + margin)
  path.quadraticCurveTo(bend + margin, crown + margin, span + margin, crown + margin)
  path.lineTo(-span - margin, crown + margin)
  path.quadraticCurveTo(-bend - margin, crown + margin, -knee - margin, shoulder + margin)
  path.lineTo(-foot - margin, bottom)
  return path.getPoints(steps)
}

function grille(profile: BumperProfile, side: number, margin: number, steps: number): THREE.Vector2[] {
  const { grilleCentre, grilleZ, grilleWidth, grilleHeight, grilleRadius } = profile
  return cabPaneOutline(grilleWidth + 2 * margin, grilleHeight + 2 * margin, side * grilleCentre, grilleZ, grilleRadius + margin)
    .getPoints(steps).slice(0, -1)
}

export function cabBumperOpenings(stock: BumperStock): THREE.Vector2[][] {
  const profile = profiles[stock]
  const { lowerSpan } = profile
  const centre = [...arch(profile, 0, 5), new THREE.Vector2(-lowerSpan, .206), new THREE.Vector2(lowerSpan, .206)]
  return [centre, grille(profile, -1, 0, 5), grille(profile, 1, 0, 5)]
}

/** Model the lip and the sides of each recess using the actual shell as the outer edge. */
export function buildCabBumper(parent: THREE.Group, mats: ModelMaterials, stock: BumperStock,
  width: number, nose: number, outward: number): void {
  const profile = profiles[stock]
  const { bayWidth, grilleCentre, grilleZ, grilleBackWidth, grilleBackHeight,
    slatCount, slatBase, slatPitch, slatWidth, endSlatWidth, seamWidth, seamZ } = profile
  const prefix = `${stock.toLowerCase()}-cab-bumper`
  const group = new THREE.Group()
  group.name = prefix
  group.position.x = nose
  group.rotation.z = outward > 0 ? 0 : Math.PI
  parent.add(group)

  const shell = (detail: number) => {
    const geometry = cabShellGeometry(width, detail).translate(-1.4, 0, 1.82)
    const surface = new CabFrontSurface(geometry)
    geometry.dispose()
    return surface
  }
  const high = shell(5), low = shell(1)
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(-1, 0, 0)), hit = new THREE.Vector3()
  const onShell = (profile: THREE.Vector2[], surface: CabFrontSurface, offset: number) =>
    profile.map(({ x: y, y: z }) => {
      ray.origin.set(2, y, z)
      if (!surface.intersect(ray, hit)) throw new Error(`Type ${stock} bumper contour outside its shell at ${y}, ${z}`)
      return new THREE.Vector3(hit.x + offset, y, z)
    })
  const atDepth = (profile: THREE.Vector2[], x: number) => profile.map(point => new THREE.Vector3(x, point.x, point.y))
  // Sample the long sides too. A straight chord from the peak down to the
  // curved underside would otherwise bury the lip in the outer shell.
  const subdivide = (profile: THREE.Vector2[], splits: number, closed: boolean): THREE.Vector2[] => {
    const points: THREE.Vector2[] = []
    for (let i = 0; i < (closed ? profile.length : profile.length - 1); i++) {
      const next = profile[(i + 1) % profile.length]
      for (let j = 0; j < splits; j++) points.push(profile[i].clone().lerp(next, j / splits))
    }
    if (!closed) points.push(profile[profile.length - 1])
    return points
  }
  const archEdge = (margin: number, steps: number) => subdivide(arch(profile, margin, steps), steps, false)
  const grilleEdge = (side: number, margin: number, steps: number) => subdivide(grille(profile, side, margin, steps), steps, true)
  const ribbon = (outer: THREE.Vector3[], inner: THREE.Vector3[], closed: boolean) => {
    const n = outer.length, indices: number[] = []
    const geometry = new THREE.BufferGeometry().setFromPoints([...outer, ...inner])
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const next = (i + 1) % n
      indices.push(i, next, n + next, i, n + next, n + i)
    }
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }
  const addDetail = (name: string, material: THREE.Material,
    geometry: (surface: CabFrontSurface, steps: number) => THREE.BufferGeometry, omitLow = false) => {
    const mesh = new THREE.Mesh(geometry(high, 6), material)
    mesh.name = `${prefix}-${name}`
    if (omitLow) omitModelDetail(mesh)
    else setModelDetail(mesh, geometry(low, 1))
    group.add(mesh)
  }

  // A rolled lip follows the flared coupler opening. The inner surface runs
  // rearwards from the silver edge to the dark drawgear bay.
  addDetail('coupler-rim', mats.trainRoof, (surface, steps) =>
    ribbon(onShell(archEdge(.046, steps), surface, .008), onShell(archEdge(.002, steps), surface, .014), false))
  addDetail('coupler-bevel', mats.trainRoof, (surface, steps) =>
    ribbon(onShell(archEdge(.002, steps), surface, .014), onShell(archEdge(-.035, steps), surface, -.075), false))
  addDetail('coupler-throat', mats.trainDark, (surface, steps) =>
    ribbon(onShell(archEdge(-.035, steps), surface, -.075), atDepth(archEdge(-.035, steps), CAB_RECESS_BACK), false))
  slab(group, mats.trainDark, CAB_RECESS_BACK - .016, 0, .675, .035, bayWidth, .354)
    .name = `${prefix}-coupler-back`

  for (const side of [-1, 1]) {
    addDetail('grille-surround', mats.darkSteel, (surface, steps) =>
      ribbon(onShell(grilleEdge(side, .028, steps), surface, .008), onShell(grilleEdge(side, 0, steps), surface, .011), true))
    addDetail('grille-bevel', mats.darkSteel, (surface, steps) =>
      ribbon(onShell(grilleEdge(side, 0, steps), surface, .011), onShell(grilleEdge(side, -.022, steps), surface, -.063), true))
    addDetail('grille-recess', mats.trainDark, (surface, steps) =>
      ribbon(onShell(grilleEdge(side, -.022, steps), surface, -.063), atDepth(grilleEdge(side, -.022, steps), -.31), true))
    slab(group, mats.rubber, -.325, side * grilleCentre, grilleZ, .03, grilleBackWidth, grilleBackHeight)
      .name = `${prefix}-grille-back`
    for (let i = 0; i < slatCount; i++) {
      const z = slatBase + i * slatPitch
      const width = i === 0 || i === slatCount - 1 ? endSlatWidth : slatWidth
      const faceX = Math.min(...[high, low].flatMap(surface =>
        onShell([new THREE.Vector2(side * grilleCentre - width / 2, z), new THREE.Vector2(side * grilleCentre + width / 2, z)], surface, 0)
          .map(point => point.x)))
      const slat = slab(group, stock === 'A' ? mats.bCabGraphite : mats.darkSteel,
        faceX - .094, side * grilleCentre, z, .070, width, .017)
      slat.name = `${prefix}-grille-slat`
      slat.rotation.y = -.18
    }
  }
  addDetail('panel-seam', mats.trainDark, (surface, steps) => {
    const segments = steps * 14
    const profile = Array.from({ length: segments + 1 }, (_, i) => {
      const t = 2 * i / segments - 1
      return new THREE.Vector2(t * seamWidth, seamZ + .032 * t * t)
    })
    return ribbon(onShell(profile, surface, .008),
      onShell(profile.map(p => new THREE.Vector2(p.x, p.y + .013)), surface, .008), false)
  }, true)
  rakeCabFittings(group.children as THREE.Mesh[], 0, 1)
}
