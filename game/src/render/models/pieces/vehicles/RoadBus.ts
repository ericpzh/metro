import * as THREE from 'three'
import { INK, VehicleKit, type Point } from './VehicleKit.ts'

/** Two Guangzhou bus generations: pale/orange and red mosaic in the ambient grey palette. */
export function buildRoadBus(k: VehicleKit, mosaic: boolean): void {
  const paint = mosaic ? INK.accent : INK.pale, accent = mosaic ? INK.tail : INK.paint
  const nose = (height: number) => 5.016 - (height - 1.36) * (mosaic ? .091 : .072)
  const rear = (height: number) => -5.014 + (height - 1.36) * .056
  const coach = (y: (z: number) => number, width: number, shoulder: number, roof: number): Point[] => {
    const ring: [number, number][] = k.low
      ? [[-width, 1.04], [width, 1.04], [shoulder, roof], [-shoulder, roof]]
      : [[-width * .94, 1.04], [width * .94, 1.04], [width, 1.19], [width, 2.53],
          [shoulder, roof - .10], [shoulder * .82, roof], [-shoulder * .82, roof],
          [-shoulder, roof - .10], [-width, 2.53], [-width, 1.19]]
    return ring.map(([x, z]) => [x, y(z), z])
  }
  k.shell(paint, [coach(z => rear(z) + .022, 1.025, .946, 2.89), coach(() => -4.64, 1.17, 1.11, 3.01),
    coach(() => 4.54, 1.17, 1.106, 3.02), coach(z => nose(z) - .026, 1.035, .923, 2.89)])
  k.loft(accent, [[-5.018, .94, .45, 1.19], [-4.8, 1.09, .44, 1.19]])
  k.loft(paint, [[4.76, 1.11, .43, 1.28], [5.019, 1.02, .51, 1.25]])
  for (const s of [-1, 1]) {
    const skirt = new THREE.Shape(); skirt.moveTo(-4.95, 1.09); skirt.lineTo(4.95, 1.09); skirt.lineTo(4.95, .37)
    for (const y of [3.04, -3.1]) {
      skirt.lineTo(y + .52, .37); skirt.absarc(y, .46, .52, -.17, Math.PI + .17, false)
    }
    skirt.lineTo(-4.95, .37); skirt.closePath()
    const geo = k.low ? new THREE.ShapeGeometry(skirt, 2) : new THREE.ExtrudeGeometry(skirt, { depth: .07, bevelEnabled: false, curveSegments: 12 })
    geo.applyMatrix4(new THREE.Matrix4().set(0,0,1,s > 0 ? 1.1 : -1.17, 1,0,0,0, 0,1,0,0, 0,0,0,1))
    if(k.low&&s<0){const ix=geo.index!;for(let i=0;i<ix.count;i+=3){const b=ix.getX(i+1);ix.setX(i+1,ix.getX(i+2));ix.setX(i+2,b)}geo.computeVertexNormals()}
    const vertices = geo.getAttribute('position')
    for (let i = 0; i < vertices.count; i++) {
      const taper = THREE.MathUtils.clamp((Math.abs(vertices.getY(i)) - 3.68) / 1.27, 0, 1)
      vertices.setX(i, vertices.getX(i) - s * .154 * taper)
    }
    geo.computeVertexNormals()
    k.add(accent, geo)
    k.box(INK.glass, [s * 1.176, -.05, 2.02], [.025, 8.96, 1.16])
    const pillars = s === 1 ? [-3.33, -2.14, -.98, .71, 1.9, 3.20] : [-3.31, -2.13, -.96, .23, 1.4, 2.58, 3.72]
    for (const [i, y] of pillars.entries()) {
      if (k.low && i % 2 === 1) continue
      k.box(INK.rubber, [s * 1.195, y, 2.02], [.022, .044, 1.18])
    }
    k.box(paint, [s * 1.195, -.05, 1.43], [.032, 9.02, .055])
    if (!k.low) k.box(INK.rubber, [s * 1.195, -2.47, 2.31], [.018, 3.87, .021])
    // Two pairs of full-height boarding doors on the right-hand curb side only.
    if (s === 1) for (const y of [.1, 3.79]) {
      k.box(INK.rubber, [1.213, y, 1.51], [.026, 1.14, 2.12])
      for (const d of [-1, 1]) {
        k.box(INK.glass, [1.23, y + d * .27, 1.65], [.018, .49, 1.73])
        if (!k.low) k.rod(INK.metal, [1.244, y + d * .17, .87], [1.244, y + d * .17, 1.74], .012)
      }
      k.box(INK.metal, [1.24, y, .47], [.04, 1.14, .065])
    }
    for (const y of [-3.1, 3.04]) {
      k.wheel(s * 1.08, y, .46, .25)
      const archSegments = k.low ? 4 : 10
      for (let i = 0; i < archSegments; i++) {
        const a = i * Math.PI / archSegments, b = (i + 1) * Math.PI / archSegments
        if (k.low) {
          const x = s * 1.2
          const points: [number, number, number][] = [[x, y + Math.cos(a) * .565, .46 + Math.sin(a) * .565],
            [x, y + Math.cos(a) * .455, .46 + Math.sin(a) * .455],
            [x, y + Math.cos(b) * .455, .46 + Math.sin(b) * .455],
            [x, y + Math.cos(b) * .565, .46 + Math.sin(b) * .565]]
          k.panel(paint, s === 1 ? points.reverse() : points)
        } else k.rod(paint, [s * 1.2, y + Math.cos(a) * .51, .46 + Math.sin(a) * .51], [s * 1.2, y + Math.cos(b) * .51, .46 + Math.sin(b) * .51], .055)
      }
    }
    if (s === -1) k.box(accent, [-1.16, 0, .5], [.1, 4.95, .27])
    if (mosaic) {
      k.box(INK.pale, [s * 1.203, -1.75, 1.05], [.02, 1.04, .64])
      // Alternating broad panels and a diagonal are the reference's readable mosaic.
      const x = s * 1.217
      const points: [number, number, number][] = [[x, -1.2, .73], [x, -.15, 1.37], [x, -.15, .73]]
      k.panel(INK.glass, s === 1 ? points.reverse() : points)
      k.box(INK.paint, [s * 1.205, -4.32, 1.08], [.02, .55, .62])
    }
    for (let z = .85; z < 1.38; z += k.low ? .25 : .075) k.box(INK.glass, [s * 1.21, -4.25, z], [.025, .6, .021])
    k.rod(INK.rubber, [s * 1.035, 4.60, 2.56], [s * 1.365, 4.78, 2.49], .03)
    k.box(INK.rubber, [s * 1.37, 4.79, 2.33], [.16, .16, .34])
    if (!k.low) {
      k.box(INK.glass, [s * 1.372, 4.699, 2.33], [.13, .02, .28])
      for (const y of [-4.32, -2.31, 1.55, 4.37]) k.box(INK.metal, [s * 1.205, y, .61], [.028, .085, .05])
      for (const y of [-2.37, -1.25]) k.box(INK.glass, [s * 1.197, y, 1.02], [.022, .018, .56])
      k.box(INK.glass, [s * 1.202, -1.43, 1.27], [.022, .19, .04])
    }
  }
  k.loft(accent, [[-2.72, .67, 3.0, 3.12], [-2.35, .79, 3.0, 3.29], [.88, .79, 3.0, 3.29], [1.31, .58, 3.0, 3.1]])
  k.box(INK.pale, [0, 2.7, 3.061], [1.03, .73, .12])
  for (let y = -2.2; y < -.6; y += k.low ? .72 : .2) k.box(INK.glass, [0, y, 3.295], [.88, .05, .013])
  const windscreen = (front: boolean, outline: [number, number][]) => {
    const points: Point[] = outline.map(([x, z]) => [x, front ? nose(z) : rear(z), z])
    k.panel(INK.glass, front ? points : points.reverse())
  }
  windscreen(true, [[-.91, 1.35], [-.971, 1.46], [-.931, 2.58], [-.744, 2.728],
    [.744, 2.728], [.931, 2.58], [.971, 1.46], [.91, 1.35]])
  const display = (x: number, z: number, lift: number): Point => [x, nose(z) + lift, z]
  k.panel(INK.rubber, [display(-.822, 2.39, .012), display(-.792, 2.666, .012),
    display(.792, 2.666, .012), display(.822, 2.39, .012)])
  // LED route numerals are geometry, avoiding a texture allocation per vehicle.
  const segments = [
    [0, .07, .09, .013], [.047, .035, .013, .06], [.047, -.035, .013, .06],
    [0, -.07, .09, .013], [-.047, -.035, .013, .06], [-.047, .035, .013, .06], [0, 0, .09, .013],
  ]
  const digits = mosaic ? [[0,2,3,5,6], [0,1,2,3,4,5,6], [1,2]] : [[0,1,3,4,6], [1,2], [0,2,3,5,6]]
  digits.forEach((lit, i) => { for (const index of lit) {
    const [x,z,w,h] = segments[index], cx = (i-1)*.18+x, cz = 2.54+z
    k.panel(INK.lamp, [display(cx-w/2, cz-h/2, .017), display(cx-w/2, cz+h/2, .017),
      display(cx+w/2, cz+h/2, .017), display(cx+w/2, cz-h/2, .017)])
  } })
  k.box(accent, [0, 5.014, .99], [1.95, .025, .5])
  if (mosaic) {
    // Later red buses have a swept V-shaped mask below a taller black windscreen.
    k.panel(INK.glass, [[-1.04, 5.034, 1.38], [0, 5.09, 1.13], [1.04, 5.034, 1.38], [1.02, 5.034, 1.52], [-1.02, 5.034, 1.52]].reverse() as [number, number, number][])
    k.rod(paint, [-.96, 5.073, .98], [-.65, 5.073, .78], .035)
    k.rod(paint, [.96, 5.073, .98], [.65, 5.073, .78], .035)
  }
  windscreen(false, [[-.86, 1.58], [-.913, 1.71], [-.875, 2.55], [-.69, 2.66],
    [.69, 2.66], [.875, 2.55], [.913, 1.71], [.86, 1.58]])
  k.box(INK.rubber, [0, -5.036, 1.13], [1.19, .018, .34])
  if (!k.low) for (let z = 1.0; z < 1.29; z += .052) k.box(INK.accent, [0, -5.047, z], [1.07, .01, .012])
  for (const s of [-1, 1]) {
    if (!k.low) {
      k.rod(INK.rubber, display(s * .08, 1.39, .02), display(s * .65, 1.61, .02), .017)
      k.rod(INK.rubber, display(s * .49, 1.56, .026), display(s * .85, 1.69, .026), .011)
    }
    for (const x of [.7, .91]) {
      const z = mosaic ? .87 + (x - .7) : .88
      k.ellipsoid(INK.glass, [s * x, 5.041, z], [.105, .028, .09])
      k.ellipsoid(INK.lamp, [s * x, 5.066, z], [.06, .015, .052])
    }
    k.box(INK.tail, [s * .86, -5.03, 1.06], [.16, .026, .43])
    if (!k.low) {
      k.box(INK.lamp, [s * .86, -5.049, 1.04], [.116, .015, .048])
      k.box(INK.tail, [s * .75, -5.024, .63], [.14, .029, .047])
    }
  }
  for (const y of [-5.04, 5.05]) k.box(INK.metal, [0, y, .63], [.46, .018, .17])
}
