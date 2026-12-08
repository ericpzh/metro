import * as THREE from 'three'
import { INK, VehicleKit, type Point } from './VehicleKit.ts'

type BodySection = [y: number, halfWidth: number, bottom: number, shoulder: number, crown: number]

/** A higher, square-backed crossover and a low sedan with a separate rear deck. */
export function buildRoadCar(k: VehicleKit, suv: boolean): void {
  const paint = suv ? INK.paint : INK.pale
  const roof = suv ? 1.65 : 1.42, belt = suv ? 1.05 : .94
  const radius = suv ? .35 : .32
  const body: BodySection[] = [
    [-2.1, .73, .43, .86, suv ? .98 : .94],
    [-1.91, .86, .46, .91, suv ? 1.02 : .98],
    [-1.3, .91, radius * 2 + .035, belt - .05, belt],
    [-.48, .9, .57, belt - .025, belt],
    [.55, .895, .55, belt - .025, belt],
    [1.3, .905, radius * 2 + .035, belt - .08, belt - .045],
    [1.87, .84, .4, .79, suv ? .91 : .85],
    [2.09, .715, .43, .69, suv ? .80 : .75],
  ]
  const sections = k.low ? body.filter((_, i) => i !== 3 && i !== 4) : body
  k.shell(paint, sections.map(([y, half, bottom, shoulder, crown]) => k.low
    ? [[-half, y, bottom], [half, y, bottom], [half, y, crown], [-half, y, crown]]
    : [[-half * .8, y, bottom], [half * .8, y, bottom],
        [half * .96, y, Math.min(shoulder - .009, bottom + .07)], [half, y, shoulder],
        [half * .84, y, crown - .02], [half * .53, y, crown],
        [-half * .53, y, crown], [-half * .84, y, crown - .02], [-half, y, shoulder],
        [-half * .96, y, Math.min(shoulder - .009, bottom + .07)]]))

  const rear = suv ? -1.93 : -1.5, roofRear = suv ? -1.53 : -.76, roofFront = suv ? .43 : .31
  const glassFront = suv ? 1.02 : 1.14
  k.loft(INK.glass, [[rear, .72, belt - .055, belt + .015], [roofRear, .683, belt - .04, roof],
    [roofFront, .64, belt - .04, roof - .02], [glassFront, .77, belt - .055, belt + .02]])
  k.loft(paint, [[roofRear - .06, .65, roof - .07, roof - .025], [roofRear + .12, .69, roof - .035, roof + .055],
    [roofFront - .13, .66, roof - .045, roof + .052], [roofFront + .06, .61, roof - .08, roof - .014]])

  for (const side of [-1, 1]) {
    const skirt = new THREE.Shape()
    skirt.moveTo(-1.96, .79); skirt.lineTo(1.96, .79); skirt.lineTo(1.94, .41)
    for (const y of [1.3, -1.3]) {
      skirt.lineTo(y + radius + .055, .35)
      skirt.absarc(y, radius, radius + .055, 0, Math.PI, false)
    }
    skirt.lineTo(-1.94, .41); skirt.closePath()
    const geometry = new THREE.ShapeGeometry(skirt, k.low ? 2 : 10)
    // The outward face is the only exposed surface. Mirror the winding with the side.
    geometry.applyMatrix4(new THREE.Matrix4().set(0,0,side,side*.875, 1,0,0,0, 0,1,0,0, 0,0,0,1))
    if (side < 0) {
      const index = geometry.index!
      for (let i = 0; i < index.count; i += 3) {
        const second = index.getX(i + 1)
        index.setX(i + 1, index.getX(i + 2))
        index.setX(i + 2, second)
      }
    }
    k.add(paint, geometry)
    for (const y of [-1.3, 1.3]) {
      k.wheel(side * .824, y, radius, suv ? .205 : .192)
      if (k.low) continue
      for (let i = 0; i < 10; i++) {
        const edge = (step: number, r: number): Point =>
          [side * .912, y + Math.cos(step * Math.PI / 10) * r, radius + Math.sin(step * Math.PI / 10) * r]
        k.sidePanel(suv ? INK.rubber : paint, side,
          [edge(i + 1, radius + .079), edge(i, radius + .079), edge(i, radius + .053), edge(i + 1, radius + .053)])
      }
    }
    k.box(INK.rubber, [side * .88, 0, .40], [.035, 1.74, suv ? .13 : .07])
    k.ellipsoid(paint, [side * .985, .73, belt + .05], [.11, .116, .057])
    k.rod(paint, [side * .66, roofFront, roof - .035], [side * .776, glassFront, belt + .014], .029)
    k.rod(paint, [side * .68, roofRear, roof - .04], [side * .74, rear, belt], suv ? .067 : .043)
    k.rod(INK.rubber, [side * .75, -.38, belt], [side * .67, -.38, roof + .001], .025)
    if (!k.low) {
      k.box(INK.glass, [side * 1.003, .638, belt + .052], [.14, .012, .061])
      for (const y of [-.8, .22]) k.box(INK.accent, [side * .904, y, belt - .13], [.022, .16, .027])
      k.rod(INK.accent, [side * .901, -.40, .48], [side * .903, -.38, belt - .053], .008, 4)
      k.rod(INK.metal, [side * .74, rear + .11, belt + .021], [side * .764, glassFront - .12, belt + .021], .012, 5)
      if (suv) {
        k.rod(INK.accent, [side * .53, -1.37, roof + .07], [side * .53, .21, roof + .07], .021)
        for (const y of [-1.35, .19]) k.box(INK.accent, [side * .53, y, roof + .057], [.075, .15, .07])
      }
    }

    // Lens strips taper onto the shoulder and turn around the corners.
    const atEnd = (c: number, front: boolean, profile: Point[]) => {
      const points: Point[] = profile.map(([x, y, z]) => [side * x, y, z])
      k.panel(c, (side > 0) === front ? points : points.reverse())
    }
    const wrapLens = (c: number, front: boolean, innerTop: Point, cornerTop: Point, outerTop: Point,
      innerBottom: Point, cornerBottom: Point, outerBottom: Point) => {
      atEnd(c, front, [innerBottom, innerTop, cornerTop, cornerBottom])
      atEnd(c, front, [cornerBottom, cornerTop, outerTop, outerBottom])
    }
    wrapLens(INK.glass, true, [.29, 2.099, .762], [.66, 2.099, .813], [.844, 1.91, .861],
      [.30, 2.099, .718], [.66, 2.099, .713], [.834, 1.90, .772])
    wrapLens(INK.lamp, true, [.31, 2.109, .75], [.66, 2.109, .800], [.843, 1.922, .852],
      [.31, 2.109, .729], [.66, 2.109, .761], [.839, 1.921, .818])
    wrapLens(INK.tail, false, [.37, -2.109, .83], [.685, -2.109, .88], [.842, -1.93, .923],
      [.37, -2.109, .773], [.685, -2.109, .773], [.849, -1.94, .835])
    if (!k.low) {
      atEnd(INK.lamp, false, [[.45, -2.115, .795], [.61, -2.115, .8], [.61, -2.115, .783], [.45, -2.115, .779]])
      k.box(INK.tail, [side * .56, -2.074, .53], [.19, .05, .026])
    }
  }

  k.box(INK.glass, [0, 2.101, .539], [suv ? 1.19 : 1.06, .028, suv ? .20 : .16])
  for (const z of k.low ? [] : [.483, .515, .56, .594]) k.box(INK.accent, [0, 2.117, z], [.99, .012, .01])
  k.box(INK.metal, [0, 2.127, .577], [.35, .014, .096])
  k.box(INK.metal, [0, -2.106, .659], [.37, .016, .109])
  k.box(INK.rubber, [0, -2.041, .445], [1.32, .127, .095])
  if (!k.low) k.rod(INK.rubber, [-.48, .92, belt + .025], [.19, 1.037, belt + .024], .012, 5)
}
