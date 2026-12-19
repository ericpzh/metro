// Shared physical dimensions. Depths are vertical, not normal to the incline.
/** Escalator underside below its walking line, measured vertically. */
export const RAMP_FOOT = 0.5
/** Stair stringer and soffit underside below the trimmed tread line. */
export const STAIR_BODY_DROP = 0.36
export const ESCALATOR_TRUSS_DEPTH = 0.34
/** Recess in the upper landing slab for the flat moving belt and its backing. */
export const ESCALATOR_LANDING_RECESS = 0.09

/** Normal offset that puts the rotated box's bottom on walkHeight − RAMP_FOOT. */
export function escalatorTrussOffset(horizontalCosine: number): number {
  return RAMP_FOOT * horizontalCosine - ESCALATOR_TRUSS_DEPTH / 2
}

/** A clipped underside plane, in cell-local coordinates. Bounds are half-open. */
export interface RampSurfacePatch {
  axis: 'x' | 'y'
  lo: number
  hi: number
  base?: number
  x0: number
  x1: number
  y0: number
  y1: number
}

/** Whether an underside cut leaves any block volume, rather than only a face.
 * Subtract each patch's footprint where its plane is at/below the cell floor.
 * Keeping separate polygons also handles partial footprints and crossing runs.
 */
export function rampSurfaceRetainsVolume(patches: readonly RampSurfacePatch[]): boolean {
  type Point = { x: number; y: number }
  type Plane = (p: Point) => number
  const clip = (poly: Point[], plane: Plane, sign: number): Point[] => {
    const out: Point[] = []
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length]
      const va = sign * plane(a), vb = sign * plane(b)
      if (va >= 0) out.push(a)
      if ((va > 0 && vb < 0) || (va < 0 && vb > 0)) {
        const t = va / (va - vb)
        out.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) })
      }
    }
    return out
  }
  const hasArea = (poly: Point[]): boolean => {
    let twiceArea = 0
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length]
      twiceArea += a.x * b.y - a.y * b.x
    }
    return Math.abs(twiceArea) > 1e-10
  }
  let pieces = [[{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]]
  for (const p of patches) {
    if (p.base !== undefined && p.base > 0) continue
    const planes: Plane[] = [q => q.x - p.x0, q => p.x1 - q.x, q => q.y - p.y0, q => p.y1 - q.y,
      q => -(p.lo + (p.hi - p.lo) * (p.axis === 'x' ? q.x : q.y))]
    const kept: Point[][] = []
    for (const poly of pieces) {
      let inside = poly
      for (const plane of planes) {
        const outside = clip(inside, plane, -1)
        if (inside.some(q => plane(q) < -1e-10) && hasArea(outside)) kept.push(outside)
        inside = clip(inside, plane, 1)
        if (!hasArea(inside)) break
      }
    }
    pieces = kept
    if (pieces.length === 0) return false
  }
  return pieces.length > 0
}

/**
 * Whether a ramp underside cut lowers any part of the shared vertical boundary
 * edge below full cell height (`< 1 - 1e-8`), exposing the adjacent wall face
 * on the `face` side of the neighbouring cell (`chunkMesher` `otherHeight`).
 */
export function slopePatchesExposeFace(
  patches: readonly RampSurfacePatch[] | undefined,
  face: 'n' | 'e' | 's' | 'w',
  span0 = 0,
  span1 = 1,
): boolean {
  if (!patches || patches.length === 0 || span1 <= span0 + 1e-9) return false
  const eps = 1e-8
  for (const p of patches) {
    let loT: number
    let hiT: number
    let fixedX = 0
    let fixedY = 0
    const alongX = face === 'n' || face === 's'
    if (face === 'n') {
      if (p.y0 > eps || p.y1 < -eps) continue
      fixedY = 0
      loT = Math.max(span0, p.x0)
      hiT = Math.min(span1, p.x1)
    } else if (face === 's') {
      if (p.y1 < 1 - eps || p.y0 > 1 + eps) continue
      fixedY = 1
      loT = Math.max(span0, p.x0)
      hiT = Math.min(span1, p.x1)
    } else if (face === 'e') {
      if (p.x0 > eps || p.x1 < -eps) continue
      fixedX = 0
      loT = Math.max(span0, p.y0)
      hiT = Math.min(span1, p.y1)
    } else {
      if (p.x1 < 1 - eps || p.x0 > 1 + eps) continue
      fixedX = 1
      loT = Math.max(span0, p.y0)
      hiT = Math.min(span1, p.y1)
    }
    if (hiT <= loT + 1e-9) continue
    const h0 = p.lo + (p.hi - p.lo) * (p.axis === 'x' ? (alongX ? loT : fixedX) : (alongX ? fixedY : loT))
    const h1 = p.lo + (p.hi - p.lo) * (p.axis === 'x' ? (alongX ? hiT : fixedX) : (alongX ? fixedY : hiT))
    let minH = Math.min(h0, h1)
    if (p.base !== undefined) minH = Math.max(p.base, minH)
    if (minH < 1 - eps) return true
  }
  return false
}
