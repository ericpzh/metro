import * as THREE from 'three'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { omitModelDetail, setModelDetail } from '../../modelDetail.ts'
import { dSurface } from './DTrainShell.ts'

export type CabProjection = (a: number, b: number, lift: number, low?: boolean) => THREE.Vector3

const PAINT_CENTRE = -2.35
const PAINT_LENGTH = 2.205
const PAINT_WIDTH = 1.175
export const D_CAB_MASK_INSET = .33
export const D_CAB_TRIM_WIDTH = .025

/** Lay out the paint and fittings as normal offsets from the same curve in plan. */
export function dCabPaintAt(angle: number, inset: number): THREE.Vector2 {
  const x = Math.cos(angle), y = Math.sin(angle)
  const nx = x / PAINT_LENGTH, ny = y / PAINT_WIDTH
  const scale = inset / Math.hypot(nx, ny)
  return new THREE.Vector2(PAINT_CENTRE + PAINT_LENGTH * x - nx * scale, PAINT_WIDTH * y - ny * scale)
}

const paintSweep = new THREE.EllipseCurve(PAINT_CENTRE, 0, PAINT_LENGTH, PAINT_WIDTH, 0, Math.PI)
paintSweep.arcLengthDivisions = 256
paintSweep.updateArcLengths()

export function dCabSweepAt(distance: number, inset: number): THREE.Vector2 {
  return dCabPaintAt(Math.PI * paintSweep.getUtoTmapping(0, distance), inset)
}

const points = (profile: readonly (readonly [number, number])[]) => profile.map(([x, y]) => new THREE.Vector2(x, y))

function roundedCornerProfile(profile: THREE.Vector2[], radius: number): THREE.Vector2[] {
  return profile.flatMap((corner, i) => {
    const a = profile[(i + profile.length - 1) % profile.length].clone().sub(corner).setLength(radius).add(corner)
    const b = profile[(i + 1) % profile.length].clone().sub(corner).setLength(radius).add(corner)
    const arc = new THREE.QuadraticBezierCurve(a, corner, b)
    return arc.getPoints(3)
  })
}

/** Equal-width strips with mitred joins. Offset each edge along its own normal. */
function railGeometry(path: THREE.Vector2[], offset: number, width: number) {
  const normals = path.slice(1).map((b, i) => new THREE.Vector2(path[i].y - b.y, b.x - path[i].x).normalize())
  const edge = (amount: number) => path.map((p, i) => {
    const before = normals[Math.max(0, i - 1)], after = normals[Math.min(i, normals.length - 1)]
    return p.clone().addScaledVector(before.clone().add(after), amount / (1 + before.dot(after)))
  })
  return [edge(offset - width / 2), edge(offset + width / 2)] as const
}

export function buildDTrainCabFace(cab: THREE.Group, mats: ModelMaterials, planPoint: CabProjection,
  frontPoint: CabProjection, head: boolean, glazing: THREE.Material): THREE.Vector2[][] {
  const add = (name: string, material: THREE.Material, geometry: THREE.BufferGeometry, low: THREE.BufferGeometry) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = name
    setModelDetail(mesh, low)
    cab.add(mesh)
  }
  const panel = (name: string, material: THREE.Material, outline: THREE.Vector2[], project: CabProjection, lift: number, lowOutline?: THREE.Vector2[]) => {
    const makeContour = (pts: THREE.Vector2[]) => THREE.ShapeUtils.isClockWise(pts) ? [...pts].reverse() : pts
    const highContour = makeContour(outline)
    const lowContour = makeContour(lowOutline ?? outline)
    const geometry = (contour: THREE.Vector2[], rows: number, mult: number, low: boolean) => {
      const centre = contour.reduce((sum, p) => sum.add(p), new THREE.Vector2()).divideScalar(contour.length)
      return dSurface((u, v) => {
        const edge = v * contour.length, i = Math.min(contour.length - 1, Math.floor(edge))
        const p = contour[i].clone().lerp(contour[(i + 1) % contour.length], edge - i).lerp(centre, 1 - u)
        return project(p.x, p.y, lift, low)
      }, rows, contour.length * mult, true)
    }
    add(name, material, geometry(highContour, 7, 4, false), geometry(lowContour, 1, 1, true))
  }
  const rail = (name: string, material: THREE.Material, path: THREE.Vector2[], project: CabProjection,
    width: number, lift: number, offset = 0, reverse = true, omitLow = false) => {
    const [left, right] = railGeometry(path, offset, width)
    const geometry = (low: boolean) => dSurface((u, v) => {
      const row = u * (path.length - 1), i = Math.min(path.length - 2, Math.floor(row))
      const a = left[i].clone().lerp(left[i + 1], row - i)
      const b = right[i].clone().lerp(right[i + 1], row - i)
      const p = a.lerp(b, v)
      return project(p.x, p.y, lift, low)
    }, (path.length - 1) * (low ? 3 : 10), 1, reverse)
    const mesh = new THREE.Mesh(geometry(false), material)
    mesh.name = name
    if (omitLow) omitModelDetail(mesh)
    else setModelDetail(mesh, geometry(true))
    cab.add(mesh)
  }

  const outer = .093, inner = .253, join = .82
  const accentStart = .175
  // Taper the outer rail from the badge through the foot of the lamp. Every
  // layer uses this rail, so the gold, bezel and lens share the same tangent.
  const outerInset = (distance: number) => outer + .144 * (1 - THREE.MathUtils.smoothstep(distance, accentStart, 1.33))
  const lampEnd = 2.35, lampRake = -.13
  const windowGap = .038, windowRows = 12
  const quarterWindows: THREE.Vector2[][] = []
  for (const side of [-1, 1]) {
    const sweepPlan = (distance: number, inset: number) => {
      const p = dCabSweepAt(distance, inset)
      p.y *= side
      return p
    }
    const sweepPoint: CabProjection = (distance, inset, lift, low) => {
      const { x, y } = sweepPlan(distance, inset)
      return planPoint(x, y, lift, low)
    }
    const band = (name: string, material: THREE.Material, start: number, end: number, offset: number, inside: number,
      lift: number, endRake = 0) => {
      const geometry = (low: boolean) => dSurface((u, v) => {
        const distance = THREE.MathUtils.lerp(start, end + endRake * v, u)
        const inset = THREE.MathUtils.lerp(outerInset(distance) + offset, inside, v)
        return sweepPoint(distance, inset, lift, low)
      }, low ? 16 : 48, 2, side > 0)
      add(name, material, geometry(false), geometry(true))
    }
    // The flash and bezel meet at the same cross-section. Their long edges,
    // the lens and the paint all follow the same shoulder sweep.
    band('d-cab-accent-band', mats.trainTrim, accentStart, join, 0, inner, .026)
    band('d-cab-lamp-housing', mats.rubber, join, lampEnd, 0, inner, .026, lampRake)
    band('d-cab-lamp-insert', mats.trainDark, join + .027, 2.30, .016, inner - .016, .033, -.104)
    band(head ? 'd-headlight' : 'd-cab-lower-projector-unlit', head ? mats.headlight : mats.darkSteel,
      .874, 1.55, .034, inner - .033, .041, -.025)
    const chevron = points([[1.608, .193], [1.956, .193], [2.092, .134]])
    for (const offset of [-.028, 0, .028])
      rail(head ? 'd-cab-lamp-chevron' : 'd-taillight-chevron', head ? mats.trainSeat : mats.taillight,
        chevron, sweepPoint, .017, .044, offset, side > 0)

    // The quarter frame picks up both rails just beyond the lamp's end cut.
    // Its upper cut rakes back along the windshield to form the tapered tip.
    const windowPlan = (u: number, v: number, margin: number) => {
      const inset = THREE.MathUtils.lerp(outer + margin, inner - margin, v)
      const across = (inset - outer) / (inner - outer)
      const start = lampEnd + lampRake * across + windowGap + margin
      const end = 2.97 + .38 * across - margin
      return sweepPlan(THREE.MathUtils.lerp(start, end, u), inset)
    }
    const quarterPanel = (name: string, material: THREE.Material, margin: number, lift: number) => {
      const geometry = (low: boolean) => dSurface((u, v) => {
        const { x, y } = windowPlan(u, v, margin)
        return planPoint(x, y, lift + (low ? .008 : 0), low)
      }, low ? 6 : 36, 2, side > 0)
      add(name, material, geometry(false), geometry(true))
    }
    quarterPanel('d-cab-quarter-window-seal', mats.rubber, 0, .027)
    quarterPanel('d-cab-quarter-window-glass', glazing, .015, .032)
    // Clip the shell in short convex pieces so the opening follows the curved
    // glazing and the cutter doesn't flatten the inside edge into one chord.
    for (let i = 0; i < windowRows; i++) {
      const from = i / windowRows, to = (i + 1) / windowRows
      quarterWindows.push([[from, 0], [to, 0], [to, 1], [from, 1]].map(([u, v]) => windowPlan(u, v, .022)))
    }

    for (const y of [.373, .407]) {
      panel('d-cab-upper-marker-light', head ? mats.headlight : mats.taillight,
        points([[side * (y - .010), 2.854], [side * (y + .010), 2.854],
          [side * (y + .021), 2.907], [side * (y + .001), 2.907]]), frontPoint, .027)
    }
  }
  panel('d-cab-upper-projector-bezel', mats.rubber,
    roundedCornerProfile(points([[-.197, 2.853], [.197, 2.853], [.238, 2.926], [-.238, 2.926]]), .018), frontPoint, .023,
    points([[-.197, 2.853], [.197, 2.853], [.238, 2.926], [-.238, 2.926]]))
  for (const y of [-.1275, -.0425, .0425, .1275]) {
    const ellipse = (steps: number) => Array.from({ length: steps }, (_, i) => {
      const angle = i / steps * 2 * Math.PI
      return new THREE.Vector2(y + .029 * Math.cos(angle), 2.890 + .025 * Math.sin(angle))
    })
    panel('d-cab-upper-projector', head ? mats.headlight : mats.darkSteel, ellipse(20), frontPoint, .031, ellipse(8))
  }

  const hatch = new THREE.Shape()
  hatch.moveTo(-.58, 1.56)
  hatch.quadraticCurveTo(0, 1.605, .58, 1.56)
  hatch.quadraticCurveTo(.68, 1.548, .73, 1.43)
  hatch.bezierCurveTo(.75, 1.27, .77, 1.01, .75, .86)
  hatch.bezierCurveTo(.72, .70, .51, .60, .32, .597)
  hatch.quadraticCurveTo(0, .591, -.32, .597)
  hatch.bezierCurveTo(-.51, .60, -.72, .70, -.75, .86)
  hatch.bezierCurveTo(-.77, 1.01, -.75, 1.27, -.73, 1.43)
  hatch.quadraticCurveTo(-.68, 1.548, -.58, 1.56)
  rail('d-cab-coupler-cover-seam', mats.trainDark, hatch.getPoints(9), frontPoint, .011, .011, 0, true, true)
  rail('d-cab-coupler-cover-split', mats.trainDark, points([[0, .594], [0, .78], [0, 1.582]]), frontPoint, .011, .014, 0, true, true)

  const roofHatch = new THREE.Shape()
  roofHatch.moveTo(-4.16, -.64)
  roofHatch.bezierCurveTo(-3.58, -.60, -3.07, -.55, -3.06, -.28)
  roofHatch.quadraticCurveTo(-3.01, 0, -3.06, .28)
  roofHatch.bezierCurveTo(-3.07, .55, -3.58, .60, -4.16, .64)
  roofHatch.quadraticCurveTo(-4.27, 0, -4.16, -.64)
  rail('d-cab-roof-hatch-seam', mats.rubber, roofHatch.getPoints(9), planPoint, .010, .028, 0, true, true)
  return quarterWindows
}
