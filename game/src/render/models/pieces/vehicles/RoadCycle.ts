import { INK, VehicleKit, type Point } from './VehicleKit.ts'

export function buildRoadCycle(k: VehicleKit, bike: boolean, parked = false): void {
  const r = bike ? .33 : .24, axle = bike ? .62 : .65
  for (const y of [-axle, axle]) k.wheel(0, y, r, bike ? .06 : .15, bike)
  if (bike) {
    for (const y of [-axle, axle]) k.fender(INK.paint, y, r, .353, .037, .41, 2.76)
    // Low step-through frame and rear triangle, visible through open spoke wheels.
    for (const s of [-1, 1]) {
      const a: Point = [s * .055, -.62, r], b: Point = [s * .055, -.13, .35], c: Point = [s * .055, -.28, .85]
      k.rod(INK.paint, a, b, .028); k.rod(INK.paint, a, c, .025); k.rod(INK.paint, b, c, .035)
      k.rod(INK.paint, b, [s * .055, .22, .34], .045)
      k.rod(INK.paint, [s * .055, .22, .34], [s * .055, .47, 1.0], .045)
      k.rod(INK.paint, [s * .06, .62, r], [s * .06, .47, 1.0], .023)
    }
    k.loft(INK.rubber, [[-.451, .104, .848, .917], [-.35, .132, .842, .925],
      [-.178, .071, .848, .90], [-.125, .045, .864, .89]])
    k.rod(INK.metal, [0, -.31, .75], [0, -.34, .866], .024)
    k.loft(INK.paint, [[-.647, .061, .31, .383], [-.22, .094, .304, .411], [-.03, .082, .322, .397]])
    k.rod(INK.metal, [-.2, -.13, .34], [.2, -.13, .34], .025)
    for (const s of [-1, 1]) k.box(INK.rubber, [s * .22, -.13 + s * .1, .31], [.14, .17, .04])
    // Open wire basket, rather than a solid box in front of the rider.
    for (const z of [.96, 1.13]) {
      for (const x of [-.23, .23]) k.rod(INK.rubber, [x, .62, z], [x, .92, z], .012)
      for (const y of [.62, .92]) k.rod(INK.rubber, [-.23, y, z], [.23, y, z], .012, 8, y===.92&&z===1.13)
    }
    if (!k.low) {
      for (let x = -.2; x <= .21; x += .1) for (const y of [.62, .92]) k.rod(INK.rubber, [x, y, .96], [x, y, 1.13], .007, 4)
      for (const y of [.65, .75, .85]) for (const x of [-.23, .23]) k.rod(INK.rubber, [x, y, .96], [x, y, 1.13], .007, 4)
      for (const side of [-1, 1]) {
        k.rod(INK.metal, [side * .07, -.62, r + .024], [side * .05, -.9, .515], .009, 5)
        k.rod(INK.metal, [side * .07, .62, r + .024], [side * .05, .89, .535], .009, 5)
        k.rod(INK.metal, [side * .086, -.61, .76], [side * .095, -.25, .76], .013, 5)
        k.rod(INK.metal, [side * .087, -.59, .75], [side * .054, -.58, r + .024], .011, 5)
      }
      k.box(INK.paint, [0, -.838, .503], [.11, .16, .047])
      k.box(INK.tail, [0, -.908, .531], [.089, .023, .037])
      k.rod(INK.glass, [0, .465, 1.16], [0, .337, 1.178], .008, 5)
    }
    k.ellipsoid(INK.lamp, [0, .918, .907], [.046, .031, .039])
  } else {
    k.loft(INK.accent, [[-.887, .112, .337, .523], [-.72, .227, .302, .687],
      [-.43, .239, .276, .713], [-.086, .191, .283, .64], [.135, .164, .259, .344]])
    k.loft(INK.rubber, [[-.17, .19, .259, .321], [.25, .196, .254, .328], [.424, .159, .29, .338]])
    k.loft(INK.paint, [[.251, .173, .307, .723], [.386, .224, .329, .954],
      [.504, .215, .406, 1.025], [.627, .142, .522, .927]])
    k.fender(INK.paint, axle, r, .32, .103, .25, 2.96)
    k.loft(INK.rubber, [[-.773, .138, .682, .757], [-.585, .213, .701, .809],
      [-.252, .204, .705, .776], [-.044, .134, .682, .748]])
    k.ellipsoid(INK.paint, [0, .495, 1.09], [.262, .17, .101])
    k.ellipsoid(INK.glass, [0, .636, 1.09], [.197, .037, .066])
    k.ellipsoid(INK.lamp, [0, .66, 1.097], [.167, .021, .04])
    k.loft(INK.accent, [[-.859, .092, .591, .925], [-.718, .112, .622, .925]])
    k.loft(INK.rubber, [[-.949, .165, .92, 1.049], [-.876, .208, .902, 1.107],
      [-.69, .218, .901, 1.116], [-.575, .165, .931, 1.07]])
    k.loft(INK.paint, [[-.946, .163, 1.045, 1.087], [-.863, .204, 1.042, 1.141],
      [-.685, .21, 1.047, 1.144], [-.576, .163, 1.034, 1.079]])
    k.box(INK.tail, [0, -.947, 1.064], [.268, .027, .038])
    k.box(INK.tail, [0, -.886, .479], [.228, .029, .059])
    for (const s of [-1, 1]) {
      k.rod(INK.metal, [s * .093, axle, r], [s * .106, .443, .887], .027)
      k.rod(INK.rubber, [s * .24, .49, 1.1], [s * .34, .51, 1.41], .014)
      k.ellipsoid(INK.glass, [s * .35, .51, 1.44], [.09, .035, .065])
      if (!k.low) {
        k.rod(INK.metal, [s * .115, -.65, r + .03], [s * .16, -.4, .554], .025, 7)
        k.ellipsoid(INK.lamp, [s * .199, .562, .797], [.031, .051, .024])
        k.ellipsoid(INK.tail, [s * .184, -.838, .531], [.029, .051, .028])
      }
    }
    if (!k.low) {
      k.rod(INK.glass, [.165, -.742, .246], [.165, -.267, .294], .062, 10)
      k.rod(INK.accent, [.171, -.742, .246], [.171, -.341, .29], .049, 10)
      k.box(INK.metal, [0, -.898, .373], [.146, .023, .079])
      for (const x of [-.106, 0, .106]) k.box(INK.accent, [x, .119, .332], [.02, .4, .018])
    }
  }
  k.rod(INK.metal, [0, .45, .8], [0, .4, 1.13], .025)
  k.rod(INK.rubber, [-.32, .4, 1.13], [.32, .4, 1.13], .024)
  if (!k.low) for (const s of [-1, 1]) {
    k.rod(INK.metal, [s * .22, .4, 1.128], [s * .301, .451, 1.125], .01, 5)
  }
  if (parked) {
    k.rod(INK.metal, [-.075, -.23, .33], [-.26, -.36, .014], .014)
    k.box(INK.rubber, [-.26, -.36, .012], [.055, .082, .024])
    return
  }
  // Seated rider: bent knees, feet on pedals/deck, hands on the grips.
  const hip = bike ? .98 : .89
  k.ellipsoid(INK.glass, [0, -.22, hip], [.16, .19, .12])
  for (const s of [-1, 1]) {
    const knee: Point = [s * .18, .17, hip - .24], foot: Point = [s * .19, bike ? -.13 : .25, bike ? .35 : .38]
    k.rod(INK.glass, [s * .12, -.22, hip], knee, .075)
    k.rod(INK.glass, knee, foot, .06)
    k.ellipsoid(INK.rubber, [foot[0], foot[1] + .04, foot[2]], [.075, .14, .045])
    k.rod(INK.accent, [s * .17, -.09, hip + .43], [s * .23, .12, 1.22], .055)
    k.rod(INK.accent, [s * .23, .12, 1.22], [s * .29, .4, 1.13], .045)
    k.ellipsoid(INK.skin, [s * .29, .4, 1.13], [.045, .055, .04])
  }
  k.ellipsoid(INK.accent, [0, -.16, hip + .27], [.2, .14, .29])
  k.ellipsoid(INK.skin, [0, -.1, hip + .62], [.115, .12, .15])
  k.ellipsoid(INK.pale, [0, -.12, hip + .72], [.15, .15, .11])
}
