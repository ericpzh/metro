import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { currentModelDetail, isHighDetail, isLowDetail, tierSegments } from '../tierGeometry.ts'

export type HardwareBucket = 'darkSteel' | 'steel' | 'black' | 'rod'
export type FaceDir = '-y' | '+y' | '-x' | '+x' | '-z' | '+z'

export interface DisplayHardwareMats {
  darkSteel: THREE.Material
  steel: THREE.Material
  black?: THREE.Material
  rod?: THREE.Material
}

export interface FlushOptions {
  /** Prefix for emitted merged mesh names (e.g. 'tv-frame' -> 'tv-frame-darkSteel'). */
  prefix: string
  /** Optional custom name for the 'rod' bucket (e.g. 'tv-rod-hardware' for Unity city styling). */
  rodMeshName?: string
}

export interface LouverOptions {
  /** 'horizontal' = fins run along local A axis and stack along B; 'vertical' = fins run along B and stack along A. */
  orient?: 'horizontal' | 'vertical'
  /** Total protrusion of the louver frame from the mounting surface. */
  proud?: number
  /** Material bucket for the louver slats and outer vent bezel. */
  bucket?: HardwareBucket
  /** Include a thin raised bezel border framing the louver opening. */
  framed?: boolean
}

export interface AccessHatchOptions {
  hingeSide?: 'left' | 'right' | 'top' | 'bottom'
  /** Number of barrel hinges along the hinge edge (default 2). */
  hinges?: number
  /** Number of quarter-turn cam locks along the opposite edge (default 1). */
  locks?: number
  /** Total protrusion of the flush door panel from the surface (default 0.005). */
  proud?: number
  /** Material bucket for the door panel (default 'darkSteel'). */
  doorBucket?: HardwareBucket
  /** Include a recessed finger-pull pocket / handle near the lock edge. */
  pullHandle?: boolean
  /** Include a subtle stamped horizontal stiffening rib across larger doors. */
  stiffener?: boolean
}

export interface FrameBezelOptions {
  /** Material bucket for the outer stepped bezel rails (default 'darkSteel'). */
  railBucket?: HardwareBucket
  /** Material bucket for the inner recess shadow gasket (default 'black'). */
  gasketBucket?: HardwareBucket
  /** Inner gasket width inside the bezel opening border (default 0.008). */
  gasketWidth?: number
  /** Protrusion of the inner gasket from `faceY` (default proud * 0.45). */
  gasketProud?: number
  /** Optional outer inset from `innerW/2 + borderW` to create a stepped reveal (default 0). */
  outerInset?: number
  /** Optional notch cut out of the bottom rail (e.g. to clear a status LED), in local X `[x0, x1]`. */
  bottomNotchX?: readonly [number, number]
  /** Include corner miter parting grooves on the front face (default true). */
  miterSeams?: boolean
  /** Include corner countersunk screws on the rails (default true). */
  cornerScrews?: boolean
  /** Radius of corner screws (default 0.0055). */
  screwRadius?: number
}

const EPS = 1e-4

/**
 * Maps face-local `(a, b, n)` coordinates into model-local `(x, y, z)` and box sizes `(sx, sy, sz)`.
 *
 * Face conventions (right-handed outward normal `n >= 0`):
 * - `-y` / `+y`: `a` along X, `b` along Z, `n` outward along `-y` / `+y`
 * - `-x` / `+x`: `a` along Y, `b` along Z, `n` outward along `-x` / `+x`
 * - `-z` / `+z`: `a` along X, `b` along Y, `n` outward along `-z` / `+z`
 */
function facePoint(face: FaceDir, ox: number, oy: number, oz: number, a: number, b: number, n: number): [number, number, number] {
  switch (face) {
    case '-y': return [ox + a, oy - n, oz + b]
    case '+y': return [ox + a, oy + n, oz + b]
    case '-x': return [ox - n, oy + a, oz + b]
    case '+x': return [ox + n, oy + a, oz + b]
    case '-z': return [ox + a, oy + b, oz - n]
    case '+z': return [ox + a, oy + b, oz + n]
  }
}

function faceSizes(face: FaceDir, sa: number, sb: number, sn: number): [number, number, number] {
  switch (face) {
    case '-y':
    case '+y':
      return [sa, sn, sb]
    case '-x':
    case '+x':
      return [sn, sa, sb]
    case '-z':
    case '+z':
      return [sa, sb, sn]
  }
}

function faceAxis(face: FaceDir): 'x' | 'y' | 'z' {
  if (face === '-x' || face === '+x') return 'x'
  if (face === '-y' || face === '+y') return 'y'
  return 'z'
}

function faceAxesAB(face: FaceDir): readonly ['x' | 'y' | 'z', 'x' | 'y' | 'z'] {
  if (face === '-y' || face === '+y') return ['x', 'z']
  if (face === '-x' || face === '+x') return ['y', 'z']
  return ['x', 'y']
}

/**
 * Shared procedural hardware builder for display frames (TV, Billboard, Monitor, Digital Clock).
 *
 * Accumulates machined industrial frame geometry (stepped bezels, inner gaskets, corner miter
 * seams, counterbored screws, louver vent banks, hinged maintenance access hatches, cam locks,
 * conduit cable glands, and suspension mount hardware) into material-grouped merged meshes.
 *
 * Every emitted mesh is tagged with `omitModelDetail(mesh)` so Web Low LOD stays within strict
 * triangle budgets while Web High and Unity 6 URP receive clean, merge-batched 3D detail.
 */
export class DisplayFrameHardware {
  private readonly detail = currentModelDetail()
  private readonly buckets: Record<HardwareBucket, THREE.BufferGeometry[]> = {
    darkSteel: [],
    steel: [],
    black: [],
    rod: [],
  }

  box(
    bucket: HardwareBucket,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    rotX = 0,
    rotY = 0,
    rotZ = 0,
  ): void {
    if (isLowDetail(this.detail)) return
    if (sx <= EPS || sy <= EPS || sz <= EPS) return
    const geo = new THREE.BoxGeometry(sx, sy, sz)
    if (rotX) geo.rotateX(rotX)
    if (rotY) geo.rotateY(rotY)
    if (rotZ) geo.rotateZ(rotZ)
    geo.translate(x, y, z)
    this.buckets[bucket].push(geo)
  }

  cyl(
    bucket: HardwareBucket,
    x: number,
    y: number,
    z: number,
    radius: number,
    height: number,
    axis: 'x' | 'y' | 'z',
    segs = 8,
  ): void {
    if (isLowDetail(this.detail)) return
    if (radius <= EPS || height <= EPS) return
    const radial = tierSegments(segs, Math.max(4, Math.round(segs * 0.5)), 3, this.detail)
    const geo = new THREE.CylinderGeometry(radius, radius, height, radial)
    if (axis === 'z') geo.rotateX(Math.PI / 2)
    else if (axis === 'x') geo.rotateZ(Math.PI / 2)
    geo.translate(x, y, z)
    this.buckets[bucket].push(geo)
  }

  /** Box positioned in face-local `(a, b, n)` coordinates where `n` is measured outward from the surface. */
  faceBox(
    bucket: HardwareBucket,
    face: FaceDir,
    ox: number,
    oy: number,
    oz: number,
    a: number,
    b: number,
    nCenter: number,
    sa: number,
    sb: number,
    sn: number,
  ): void {
    const [px, py, pz] = facePoint(face, ox, oy, oz, a, b, nCenter)
    const [sx, sy, sz] = faceSizes(face, sa, sb, sn)
    this.box(bucket, px, py, pz, sx, sy, sz)
  }

  /** Cylinder aligned with `face`'s outward normal, centered at `(a, b, nCenter)`. */
  faceCyl(
    bucket: HardwareBucket,
    face: FaceDir,
    ox: number,
    oy: number,
    oz: number,
    a: number,
    b: number,
    nCenter: number,
    radius: number,
    height: number,
    segs = 8,
  ): void {
    const [px, py, pz] = facePoint(face, ox, oy, oz, a, b, nCenter)
    this.cyl(bucket, px, py, pz, radius, height, faceAxis(face), segs)
  }

  /**
   * Counterbored machine screw / hex fastener mounted cleanly on `face` at `(x, y, z)`.
   * Total protrusion from the surface is `proud + 0.0009`.
   */
  screw(
    face: FaceDir,
    x: number,
    y: number,
    z: number,
    radius = 0.0055,
    proud = 0.0036,
    bucket: HardwareBucket = 'steel',
  ): void {
    if (!isHighDetail(this.detail)) return
    const ringH = Math.min(0.0020, proud * 0.52)
    this.faceCyl('black', face, x, y, z, 0, 0, ringH * 0.5, radius * 1.42, ringH, 8)
    this.faceCyl(bucket, face, x, y, z, 0, 0, proud * 0.5, radius, proud, 6)
    const socketH = 0.0012
    this.faceCyl('black', face, x, y, z, 0, 0, proud + socketH * 0.35, radius * 0.44, socketH, 6)
  }

  /** Dark shadow parting seam / expansion gap proud of a flat panel to prevent z-fighting. */
  seam(
    face: FaceDir,
    x: number,
    y: number,
    z: number,
    spanA: number,
    spanB: number,
    depth = 0.0026,
  ): void {
    this.faceBox('black', face, x, y, z, 0, 0, depth * 0.5, spanA, spanB, depth)
  }

  /**
   * Cooling louver vent bank: dark recessed shadow plenum + optional raised perimeter bezel +
   * crisp stepped vent slats. Total protrusion stays within `proud` (default `0.0055 m`).
   */
  louverBank(
    face: FaceDir,
    x: number,
    y: number,
    z: number,
    spanA: number,
    spanB: number,
    slots: number,
    options: LouverOptions = {},
  ): void {
    const {
      orient = 'horizontal',
      proud = 0.0052,
      bucket = 'darkSteel',
      framed = true,
    } = options
    const count = Math.max(2, Math.round(slots))
    const trim = framed ? Math.min(0.008, Math.min(spanA, spanB) * 0.12) : 0
    const innerA = spanA - trim * 2
    const innerB = spanB - trim * 2
    if (innerA <= 0.01 || innerB <= 0.01) return

    // Dark recessed vent cavity backing (proud enough to stay crisp, below slats).
    const plenumD = proud * 0.42
    this.faceBox('black', face, x, y, z, 0, 0, plenumD * 0.5, innerA + trim * 0.4, innerB + trim * 0.4, plenumD)

    // Perimeter vent frame collar.
    if (framed && trim > EPS) {
      const frameD = proud * 0.85
      this.faceBox(bucket, face, x, y, z, 0, (spanB - trim) / 2, frameD * 0.5, spanA, trim, frameD)
      this.faceBox(bucket, face, x, y, z, 0, -(spanB - trim) / 2, frameD * 0.5, spanA, trim, frameD)
      this.faceBox(bucket, face, x, y, z, -(spanA - trim) / 2, 0, frameD * 0.5, trim, innerB, frameD)
      this.faceBox(bucket, face, x, y, z, (spanA - trim) / 2, 0, frameD * 0.5, trim, innerB, frameD)
    }

    // Crisp evenly spaced louver slats leaving dark shadow slots between every slat.
    const slatD = proud - plenumD + 0.0006
    const slatN = plenumD + slatD * 0.5 - 0.0003
    if (orient === 'horizontal') {
      const pitch = innerB / (count + 0.5)
      const slatH = Math.max(0.0032, pitch * 0.44)
      for (let i = 0; i < count; i++) {
        const b = -innerB / 2 + pitch * (i + 0.75)
        this.faceBox(bucket, face, x, y, z, 0, b, slatN, innerA - 0.004, slatH, slatD)
      }
    } else {
      const pitch = innerA / (count + 0.5)
      const slatW = Math.max(0.0032, pitch * 0.44)
      for (let i = 0; i < count; i++) {
        const a = -innerA / 2 + pitch * (i + 0.75)
        this.faceBox(bucket, face, x, y, z, a, 0, slatN, slatW, innerB - 0.004, slatD)
      }
    }
  }

  /**
   * Hinged sheet-metal maintenance access hatch with dark recessed perimeter door gap,
   * flush door leaf, barrel hinges, and quarter-turn tubular cam lock(s).
   * Total door protrusion is `proud`, hinge/lock hardware rises to `proud + 0.003`.
   */
  accessHatch(
    face: FaceDir,
    x: number,
    y: number,
    z: number,
    widthA: number,
    heightB: number,
    options: AccessHatchOptions = {},
  ): void {
    const {
      hingeSide = 'left',
      hinges = 2,
      locks = 1,
      proud = 0.0048,
      doorBucket = 'darkSteel',
      pullHandle = false,
      stiffener = false,
    } = options
    if (widthA <= 0.03 || heightB <= 0.03) return

    const gap = Math.min(0.0045, Math.min(widthA, heightB) * 0.045)
    const gapD = proud * 0.48
    // Dark recessed perimeter door gap shadow backing.
    this.faceBox('black', face, x, y, z, 0, 0, gapD * 0.5, widthA + gap * 2, heightB + gap * 2, gapD)
    // Raised flush door panel sitting over the gap backing.
    this.faceBox(doorBucket, face, x, y, z, 0, 0, proud * 0.5, widthA, heightB, proud)

    // Subtle stamped stiffening rib on larger rear maintenance hatches.
    if (stiffener && widthA > 0.24 && heightB > 0.20) {
      this.faceBox('black', face, x, y, z, 0, 0, proud + 0.0008, widthA * 0.72, 0.005, 0.0016)
    }

    const [axisA, axisB] = faceAxesAB(face)
    const hingeLen = Math.min(0.036, (hingeSide === 'left' || hingeSide === 'right' ? heightB : widthA) * 0.22)
    const hingeR = Math.min(0.0045, proud * 0.95)
    const hingeN = proud + hingeR * 0.45

    // Barrel hinges along the chosen hinge side.
    for (let i = 0; i < hinges; i++) {
      const frac = hinges === 1 ? 0 : (i / (hinges - 1) - 0.5) * 0.62
      let ha = 0
      let hb = 0
      let hAxis: 'x' | 'y' | 'z' = axisB
      if (hingeSide === 'left') {
        ha = -widthA / 2 - gap * 0.35
        hb = frac * heightB
        hAxis = axisB
      } else if (hingeSide === 'right') {
        ha = widthA / 2 + gap * 0.35
        hb = frac * heightB
        hAxis = axisB
      } else if (hingeSide === 'top') {
        ha = frac * widthA
        hb = heightB / 2 + gap * 0.35
        hAxis = axisA
      } else {
        ha = frac * widthA
        hb = -heightB / 2 - gap * 0.35
        hAxis = axisA
      }
      const [hx, hy, hz] = facePoint(face, x, y, z, ha, hb, hingeN)
      this.cyl('darkSteel', hx, hy, hz, hingeR * 1.15, hingeLen * 0.62, hAxis, 8)
      this.cyl('steel', hx, hy, hz, hingeR * 0.72, hingeLen, hAxis, 8)
    }

    // Quarter-turn tubular cam locks along the latch edge opposite the hinges.
    const lockR = Math.min(0.0085, Math.min(widthA, heightB) * 0.09)
    const lockInset = Math.min(0.028, Math.min(widthA, heightB) * 0.22)
    for (let i = 0; i < locks; i++) {
      const frac = locks === 1 ? 0 : (i / (locks - 1) - 0.5) * 0.52
      let la = 0
      let lb = 0
      if (hingeSide === 'left') { la = widthA / 2 - lockInset; lb = frac * heightB }
      else if (hingeSide === 'right') { la = -widthA / 2 + lockInset; lb = frac * heightB }
      else if (hingeSide === 'top') { la = frac * widthA; lb = -heightB / 2 + lockInset }
      else { la = frac * widthA; lb = heightB / 2 - lockInset }
      this.camLock(face, ...facePoint(face, x, y, z, la, lb, proud), lockR, Math.min(0.0028, proud * 1.15))
    }

    // Optional recessed finger-pull pocket next to the latch edge.
    if (pullHandle && widthA > 0.16 && heightB > 0.14) {
      const pullA = hingeSide === 'left' ? widthA / 2 - lockInset * 1.15 : hingeSide === 'right' ? -widthA / 2 + lockInset * 1.15 : 0
      const pullB = hingeSide === 'top' ? -heightB / 2 + lockInset * 1.15 : hingeSide === 'bottom' ? heightB / 2 - lockInset * 1.15 : 0
      const isVert = hingeSide === 'left' || hingeSide === 'right'
      const pa = isVert ? 0.016 : 0.056
      const pb = isVert ? 0.056 : 0.016
      this.faceBox('black', face, x, y, z, pullA, pullB, proud + 0.0010, pa, pb, 0.0020)
      this.faceBox('steel', face, x, y, z, pullA, pullB, proud + 0.0028, isVert ? 0.005 : pa * 0.72, isVert ? pb * 0.72 : 0.005, 0.0024)
    }
  }

  /** Quarter-turn tubular cam lock (bezel flange + lock core + dark keyway slot). */
  camLock(face: FaceDir, x: number, y: number, z: number, radius = 0.008, proud = 0.0032): void {
    this.faceCyl('black', face, x, y, z, 0, 0, proud * 0.35, radius * 1.24, proud * 0.7, 8)
    this.faceCyl('steel', face, x, y, z, 0, 0, proud * 0.55, radius, proud * 1.1, 10)
    this.faceBox('black', face, x, y, z, 0, 0, proud + 0.0005, radius * 1.05, Math.max(0.0018, radius * 0.26), 0.0012)
  }

  /** Industrial cable/conduit gland (rubber grommet flange + hex compression nut + strain boot). */
  cableGland(face: FaceDir, x: number, y: number, z: number, radius = 0.010, length = 0.012): void {
    const flH = length * 0.24
    const nutH = length * 0.42
    const bootH = length * 0.34
    this.faceCyl('black', face, x, y, z, 0, 0, flH * 0.5, radius * 1.38, flH, 10)
    this.faceCyl('steel', face, x, y, z, 0, 0, flH + nutH * 0.5, radius * 1.08, nutH, 6)
    this.faceCyl('darkSteel', face, x, y, z, 0, 0, flH + nutH + bootH * 0.5, radius * 0.72, bootH, 8)
  }

  /** Brushed stainless rating/serial nameplate with 4 tiny corner rivets. */
  nameplate(face: FaceDir, x: number, y: number, z: number, widthA: number, heightB: number, proud = 0.0028): void {
    this.faceBox('black', face, x, y, z, 0, 0, proud * 0.35, widthA + 0.004, heightB + 0.004, proud * 0.7)
    this.faceBox('steel', face, x, y, z, 0, 0, proud * 0.55, widthA, heightB, proud * 1.1)
    // Etched data band stripes across the stainless label.
    this.faceBox('darkSteel', face, x, y, z, 0, heightB * 0.24, proud + 0.0005, widthA * 0.74, heightB * 0.14, 0.0008)
    this.faceBox('black', face, x, y, z, -widthA * 0.10, -heightB * 0.08, proud + 0.0005, widthA * 0.54, heightB * 0.08, 0.0008)
    this.faceBox('black', face, x, y, z, -widthA * 0.16, -heightB * 0.26, proud + 0.0005, widthA * 0.42, heightB * 0.08, 0.0008)
    const rx = widthA / 2 - 0.007
    const rz = heightB / 2 - 0.007
    if (rx > 0.004 && rz > 0.004) {
      for (const sa of [-rx, rx]) {
        for (const sb of [-rz, rz]) {
          this.faceCyl('darkSteel', face, x, y, z, sa, sb, proud + 0.0008, 0.0020, 0.0014, 6)
        }
      }
    }
  }

  /**
   * Four-rail stepped picture-frame bezel strictly OUTSIDE `[cx ± innerW/2, cz ± innerH/2]`
   * so the display/poster/LED pane is never overlapped or occluded.
   */
  frameBezelWithMiters(
    face: '-y' | '+y',
    cx: number,
    faceY: number,
    cz: number,
    innerW: number,
    innerH: number,
    borderW: number,
    borderH: number,
    proud: number,
    options: FrameBezelOptions = {},
  ): void {
    const {
      railBucket = 'darkSteel',
      gasketBucket = 'black',
      gasketWidth = 0.008,
      gasketProud = proud * 0.48,
      outerInset = 0,
      bottomNotchX,
      miterSeams = true,
      cornerScrews = true,
      screwRadius = 0.0052,
    } = options
    const gw = Math.min(gasketWidth, Math.min(borderW, borderH) * 0.42)
    const railW = borderW - gw - outerInset
    const railH = borderH - gw - outerInset
    if (railW <= 0.004 || railH <= 0.004) return

    const halfInnerW = innerW / 2
    const halfInnerH = innerH / 2
    const outerHalfW = halfInnerW + borderW - outerInset
    const outerHalfH = halfInnerH + borderH - outerInset
    const outerW = outerHalfW * 2

    // 1. Recessed dark EPDM inner screen gasket hugging the display aperture (never crosses inside innerW × innerH).
    if (gw > EPS) {
      const gTopZ = cz + halfInnerH + gw / 2
      const gBotZ = cz - halfInnerH - gw / 2
      const gSpanW = innerW + gw * 2
      this.faceBox(gasketBucket, face, cx, faceY, gTopZ, 0, 0, gasketProud * 0.5, gSpanW, gw, gasketProud)
      if (bottomNotchX) {
        const [nx0, nx1] = bottomNotchX
        const leftLen = nx0 - (cx - gSpanW / 2)
        const rightLen = (cx + gSpanW / 2) - nx1
        if (leftLen > 0.005) this.faceBox(gasketBucket, face, cx - gSpanW / 2 + leftLen / 2, faceY, gBotZ, 0, 0, gasketProud * 0.5, leftLen, gw, gasketProud)
        if (rightLen > 0.005) this.faceBox(gasketBucket, face, nx1 + rightLen / 2, faceY, gBotZ, 0, 0, gasketProud * 0.5, rightLen, gw, gasketProud)
      } else {
        this.faceBox(gasketBucket, face, cx, faceY, gBotZ, 0, 0, gasketProud * 0.5, gSpanW, gw, gasketProud)
      }
      for (const sx of [-1, 1]) {
        this.faceBox(gasketBucket, face, cx + sx * (halfInnerW + gw / 2), faceY, cz, 0, 0, gasketProud * 0.5, gw, innerH, gasketProud)
      }
    }

    // 2. Stepped outer bezel rails (top, bottom, left, right).
    const topZ = cz + outerHalfH - railH / 2
    const botZ = cz - outerHalfH + railH / 2
    this.faceBox(railBucket, face, cx, faceY, topZ, 0, 0, proud * 0.5, outerW, railH, proud)
    if (bottomNotchX) {
      const [nx0, nx1] = bottomNotchX
      const xStart = cx - outerHalfW
      const xEnd = cx + outerHalfW
      const leftW = nx0 - xStart
      const rightW = xEnd - nx1
      if (leftW > 0.005) this.faceBox(railBucket, face, xStart + leftW / 2, faceY, botZ, 0, 0, proud * 0.5, leftW, railH, proud)
      if (rightW > 0.005) this.faceBox(railBucket, face, nx1 + rightW / 2, faceY, botZ, 0, 0, proud * 0.5, rightW, railH, proud)
    } else {
      this.faceBox(railBucket, face, cx, faceY, botZ, 0, 0, proud * 0.5, outerW, railH, proud)
    }
    const sideSpanH = (outerHalfH - railH) * 2
    for (const sx of [-1, 1]) {
      this.faceBox(railBucket, face, cx + sx * (outerHalfW - railW / 2), faceY, cz, 0, 0, proud * 0.5, railW, sideSpanH, proud)
    }

    // 3. Crisp corner miter / butt-joint parting seams on the front face of the outer bezel.
    if (miterSeams) {
      const seamN = proud + 0.0007
      const seamThick = 0.0024
      for (const sx of [-1, 1]) {
        const jx = cx + sx * (outerHalfW - railW)
        this.faceBox('black', face, jx, faceY, topZ, 0, 0, seamN, seamThick, railH - 0.002, 0.0014)
        if (!bottomNotchX || jx < bottomNotchX[0] || jx > bottomNotchX[1]) {
          this.faceBox('black', face, jx, faceY, botZ, 0, 0, seamN, seamThick, railH - 0.002, 0.0014)
        }
      }
    }

    // 4. Corner countersunk security screws seated cleanly on the horizontal/corner rail bosses.
    if (cornerScrews) {
      const screwX = outerHalfW - Math.max(railW * 0.52, screwRadius * 2.2)
      const screwZTop = topZ
      const screwZBot = botZ
      const screwFaceY = face === '-y' ? faceY - proud : faceY + proud
      for (const sx of [-1, 1]) {
        const px = cx + sx * screwX
        this.screw(face, px, screwFaceY, screwZTop, screwRadius, 0.0024, 'steel')
        if (!bottomNotchX || px < bottomNotchX[0] - 0.015 || px > bottomNotchX[1] + 0.015) {
          this.screw(face, px, screwFaceY, screwZBot, screwRadius, 0.0024, 'steel')
        }
      }
    }
  }

  /**
   * Mechanical ceiling-suspension hardware around an existing vertical rod + ceiling flange:
   * 4 flange hex anchor bolts, upper threaded locknut collar, lower adjustment jam nut,
   * and bolted U-clevis saddle yoke clamping onto the top of the display housing.
   * Strictly bounded to `z <= ceilingZ`.
   */
  ceilingMountHardware(
    x: number,
    y: number,
    ceilingZ: number,
    flangeW: number,
    flangeD: number,
    flangeH: number,
    rodSize: number,
    housingTopZ: number,
    rodBucket: HardwareBucket = 'rod',
  ): void {
    if (isLowDetail(this.detail)) return
    const flangeBotZ = ceilingZ - flangeH
    if (isHighDetail(this.detail)) {
      // 4 hex anchor bolts + washers on the underside of the ceiling mounting plate.
      const bx = flangeW * 0.34
      const by = flangeD * 0.34
      const boltR = Math.max(0.0045, Math.min(0.0075, flangeW * 0.048))
      for (const sx of [-bx, bx]) {
        for (const sy of [-by, by]) {
          this.cyl('steel', x + sx, y + sy, flangeBotZ - 0.002, boltR * 1.45, 0.004, 'z', 8)
          this.cyl('steel', x + sx, y + sy, flangeBotZ - 0.007, boltR, 0.008, 'z', 6)
        }
      }
    }

    // Upper stepped retaining collar + locknut right beneath the ceiling plate.
    const collarR = rodSize * 0.92
    this.cyl(rodBucket, x, y, flangeBotZ - 0.008, collarR * 1.12, 0.014, 'z', 8)
    if (isHighDetail(this.detail)) {
      this.cyl('steel', x, y, flangeBotZ - 0.020, collarR * 0.95, 0.010, 'z', 6)
    }

    // Lower housing mounting saddle / U-clevis yoke + height-lock nut.
    const yokeW = Math.max(rodSize * 1.95, 0.072)
    const yokeD = Math.max(rodSize * 1.85, 0.068)
    const saddleH = 0.014
    // Bolted base saddle resting flush on top of the enclosure.
    this.box(rodBucket, x, y, housingTopZ + saddleH / 2, yokeW, yokeD, saddleH)
    if (isHighDetail(this.detail)) {
      // Two saddle anchor bolts flanking the rod along X.
      for (const sx of [-yokeW * 0.34, yokeW * 0.34]) {
        this.cyl('steel', x + sx, y, housingTopZ + saddleH + 0.003, 0.0045, 0.006, 'z', 6)
      }
    }
    // Twin vertical clevis ears + steel cross-bolt locking the rod to the saddle.
    const earH = 0.032
    const earT = 0.008
    const earOffset = rodSize * 0.5 + earT * 0.5 + 0.001
    for (const sy of [-earOffset, earOffset]) {
      this.box(rodBucket, x, y + sy, housingTopZ + saddleH + earH / 2, rodSize * 1.32, earT, earH)
    }
    if (isHighDetail(this.detail)) {
      this.cyl('steel', x, y, housingTopZ + saddleH + earH * 0.54, 0.0055, rodSize + earT * 2 + 0.014, 'y', 6)
      // Threaded locknut collar right above the clevis.
      this.cyl('steel', x, y, housingTopZ + saddleH + earH + 0.007, collarR * 0.92, 0.010, 'z', 6)
    }
  }

  /**
   * Merge accumulated hardware geometries per material bucket, dispose intermediate geometries,
   * and add the resulting meshes to `group`. In Low detail nothing is emitted.
   */
  flush(group: THREE.Group, mats: DisplayHardwareMats, options: FlushOptions): THREE.Mesh[] {
    if (isLowDetail(this.detail)) return []
    const blackMat = mats.black ?? mats.darkSteel
    const rodMat = mats.rod ?? mats.darkSteel
    const specs: readonly [HardwareBucket, THREE.Material, string][] = [
      ['darkSteel', mats.darkSteel, `${options.prefix}-darkSteel`],
      ['steel', mats.steel, `${options.prefix}-steel`],
      ['black', blackMat, `${options.prefix}-black`],
      ['rod', rodMat, options.rodMeshName ?? `${options.prefix}-rod`],
    ]
    const emitted: THREE.Mesh[] = []
    for (const [bucket, mat, name] of specs) {
      const parts = this.buckets[bucket]
      if (!parts.length) continue
      const geometry = parts.length === 1 ? parts[0]! : mergeGeometries(parts, false)
      if (parts.length > 1) {
        for (const part of parts) part.dispose()
      }
      parts.length = 0
      const mesh = new THREE.Mesh(geometry, mat)
      mesh.name = name
      group.add(mesh)
      emitted.push(mesh)
    }
    return emitted
  }
}
