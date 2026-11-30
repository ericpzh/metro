import * as THREE from 'three'
import { slab } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { setModelDetail } from '../../modelDetail.ts'
import { cabPaneOutline } from './CabApertures.ts'
import { CabFrontSurface } from './CabFrontSurface.ts'
import { rakeCabFittings } from './CabRake.ts'
import { cabShellGeometry } from './TrainShell.ts'

export const B_CAB_RECESS_BACK = -.59
const grilleCentre = .995
const grilleZ = .769
const archBottom = .498

// Start at the right foot with the opening to the left of the path.
function arch(margin: number, steps: number): THREE.Vector2[] {
  const path = new THREE.Path()
  path.moveTo(.798 + margin, archBottom)
  path.lineTo(.639 + margin, .801 + margin)
  path.quadraticCurveTo(.595 + margin, .887 + margin, .527 + margin, .887 + margin)
  path.lineTo(-.527 - margin, .887 + margin)
  path.quadraticCurveTo(-.595 - margin, .887 + margin, -.639 - margin, .801 + margin)
  path.lineTo(-.798 - margin, archBottom)
  return path.getPoints(steps)
}

function grille(side: number, margin: number, steps: number): THREE.Vector2[] {
  return cabPaneOutline(.402 + 2 * margin, .292 + 2 * margin, side * grilleCentre, grilleZ, .068 + margin)
    .getPoints(steps).slice(0, -1)
}

export function bCabBumperOpenings(): THREE.Vector2[][] {
  const centre = [...arch(0, 5), new THREE.Vector2(-.951, .206), new THREE.Vector2(.951, .206)]
  return [centre, grille(-1, 0, 5), grille(1, 0, 5)]
}

/** Model the lip and the sides of each recess using the actual shell as the outer edge. */
export function buildBCabBumper(parent: THREE.Group, mats: ModelMaterials, width: number, nose: number, outward: number): void {
  const group = new THREE.Group()
  group.name = 'b-cab-bumper'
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
      if (!surface.intersect(ray, hit)) throw new Error(`Type B bumper contour outside its shell at ${y}, ${z}`)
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
  const archEdge = (margin: number, steps: number) => subdivide(arch(margin, steps), steps, false)
  const grilleEdge = (side: number, margin: number, steps: number) => subdivide(grille(side, margin, steps), steps, true)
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
    geometry: (surface: CabFrontSurface, steps: number) => THREE.BufferGeometry) => {
    const mesh = new THREE.Mesh(geometry(high, 6), material)
    mesh.name = `b-cab-bumper-${name}`
    setModelDetail(mesh, geometry(low, 3))
    group.add(mesh)
  }

  // A rolled lip follows the flared coupler opening. The inner surface runs
  // rearwards from the silver edge to the dark drawgear bay.
  addDetail('coupler-rim', mats.trainRoof, (surface, steps) =>
    ribbon(onShell(archEdge(.046, steps), surface, .008), onShell(archEdge(.002, steps), surface, .014), false))
  addDetail('coupler-bevel', mats.trainRoof, (surface, steps) =>
    ribbon(onShell(archEdge(.002, steps), surface, .014), onShell(archEdge(-.035, steps), surface, -.075), false))
  addDetail('coupler-throat', mats.trainDark, (surface, steps) =>
    ribbon(onShell(archEdge(-.035, steps), surface, -.075), atDepth(archEdge(-.035, steps), B_CAB_RECESS_BACK), false))
  slab(group, mats.trainDark, B_CAB_RECESS_BACK - .016, 0, .675, .035, 1.49, .354).name = 'b-cab-bumper-coupler-back'

  for (const side of [-1, 1]) {
    addDetail('grille-surround', mats.darkSteel, (surface, steps) =>
      ribbon(onShell(grilleEdge(side, .028, steps), surface, .008), onShell(grilleEdge(side, 0, steps), surface, .011), true))
    addDetail('grille-bevel', mats.darkSteel, (surface, steps) =>
      ribbon(onShell(grilleEdge(side, 0, steps), surface, .011), onShell(grilleEdge(side, -.022, steps), surface, -.063), true))
    addDetail('grille-recess', mats.trainDark, (surface, steps) =>
      ribbon(onShell(grilleEdge(side, -.022, steps), surface, -.063), atDepth(grilleEdge(side, -.022, steps), -.31), true))
    slab(group, mats.rubber, -.325, side * grilleCentre, grilleZ, .03, .36, .254).name = 'b-cab-bumper-grille-back'
    for (let i = 0; i < 6; i++) {
      const z = .675 + i * .038
      const slatWidth = i === 0 || i === 5 ? .272 : .304
      const faceX = Math.min(...[high, low].flatMap(surface =>
        onShell([new THREE.Vector2(side * grilleCentre - slatWidth / 2, z), new THREE.Vector2(side * grilleCentre + slatWidth / 2, z)], surface, 0)
          .map(point => point.x)))
      const slat = slab(group, mats.darkSteel, faceX - .094, side * grilleCentre, z, .070, slatWidth, .017)
      slat.name = 'b-cab-bumper-grille-slat'
      slat.rotation.y = -.18
    }
  }
  addDetail('panel-seam', mats.trainDark, (surface, steps) => {
    const segments = steps * 14
    const profile = Array.from({ length: segments + 1 }, (_, i) => {
      const t = 2 * i / segments - 1
      return new THREE.Vector2(t * 1.345, 1.006 + .032 * t * t)
    })
    return ribbon(onShell(profile, surface, .008),
      onShell(profile.map(p => new THREE.Vector2(p.x, p.y + .013)), surface, .008), false)
  })
  rakeCabFittings(group.children as THREE.Mesh[], 0, 1)
}
