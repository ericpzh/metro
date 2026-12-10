import { sizeScaleLabel } from './scaleLabels.ts'
import { wallCourses } from './courses.ts'
import { rotateLocal } from './track.ts'

/** Supported wall-mirror tile spans (metres) along both width and height (1×1 up to 4×4). */
export const MIRROR_SPANS = [1, 2, 3, 4] as const
export type MirrorSpan = typeof MIRROR_SPANS[number]

export const DEFAULT_MIRROR_WIDTH: MirrorSpan = 1
export const DEFAULT_MIRROR_HEIGHT: MirrorSpan = 1

/** Normalize an authored or persisted mirror tile span into 1..4 m. */
export function mirrorSpan(value?: number): MirrorSpan {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 1
  if (n <= 1) return 1
  if (n === 2) return 2
  if (n === 3) return 3
  return 4
}

/** Cycle a mirror tile span 1 → 2 → 3 → 4 → 1. */
export function nextMirrorSpan(value: number): MirrorSpan {
  const current = mirrorSpan(value)
  return MIRROR_SPANS[(MIRROR_SPANS.indexOf(current) + 1) % MIRROR_SPANS.length]!
}

export function mirrorWidthLabel(width: number): string {
  return sizeScaleLabel('width', mirrorSpan(width) - 1, MIRROR_SPANS.length)
}

export function mirrorHeightLabel(height: number): string {
  return sizeScaleLabel('height', mirrorSpan(height) - 1, MIRROR_SPANS.length)
}

/** Cells spanned horizontally along local +x by a wall-hanging mirror. */
export function mirrorCells(m: { x: number; y: number; z: number; rot?: number; w?: number }): Array<[number, number, number]> {
  const w = mirrorSpan(m.w)
  return Array.from({ length: w }, (_, i) => {
    const [dx, dy] = rotateLocal(m.rot, i, 0)
    return [m.x + dx, m.y + dy, m.z]
  })
}

/** Wall courses (local, 0 = first course at the anchor) that must be solid behind the mirror. */
export function mirrorWallCourses(height?: number): number[] {
  return wallCourses(0, mirrorSpan(height))
}

/**
 * Physical dimensions (metres) shared by the Three.js builder, Unity procedural builder,
 * placement envelope, and tests. Sleek wall-hanging mirror with a slim satin metallic edge
 * trim and concealed backing cleat so adjacent/multi-tile mirrors read cleanly over sinks.
 */
export const MIRROR_FRAME = {
  /** Total wall projection from backing wall face (`-0.50`) to front glass plane, metres. */
  depth: 0.032,
  /** Concealed rear wall-cleat/backing depth from wall face, metres. */
  backingDepth: 0.020,
  /** Slim brushed metallic outer perimeter rim thickness, metres. */
  border: 0.012,
  /** Mirror silvered glass sheet thickness seated forward of the backing, metres. */
  glassDepth: 0.006,
} as const
