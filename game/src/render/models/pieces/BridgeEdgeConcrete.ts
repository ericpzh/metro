import * as THREE from 'three'
import { finishSlab } from '../PieceBuilder.ts'

export interface BridgeEdgeSectionOptions {
  /** Per-cell `i` flag: adjacent cell at `z - 1` covers the deck overhang, so start the shoulder at `z = 0`. */
  solidBelow?: readonly boolean[]
  /** Optional post-processor applied to each emitted concrete slab (e.g. world-metre UVs & bottom AO). */
  decorate?: (mesh: THREE.Mesh) => void
}

/** Raise the deck shoulders to the barrier/railing footing (§5.4). */
export function buildBridgeEdgeConcrete(
  g: THREE.Group,
  material: THREE.Material,
  width: number,
  y: number,
  depth: number,
  top: number,
  postXs: readonly number[],
  bottom = 0,
  options?: BridgeEdgeSectionOptions,
): void {
  const end = width - 0.5
  const solidBelow = options?.solidBelow
  const emit = (start: number, finish: number, loZ: number): void => {
    if (finish <= start || top <= loZ) return
    const mesh = finishSlab(g, material, (start + finish) / 2, y, (top + loZ) / 2, finish - start, depth, top - loZ)
    mesh.name = 'bridge-edge-concrete'
    options?.decorate?.(mesh)
  }
  const section = (start: number, finish: number): void => {
    if (finish <= start) return
    if (!solidBelow) {
      emit(start, finish, bottom)
      return
    }
    // Split at cell boundaries only when adjacent solid cells at z - 1 raise the shoulder bottom.
    let segStart = start
    let segLoZ: number | null = null
    const flush = (segEnd: number): void => {
      if (segLoZ !== null && segEnd > segStart + 1e-6) emit(segStart, segEnd, segLoZ)
      segLoZ = null
    }
    const firstCell = Math.max(0, Math.floor(start + 0.5))
    const lastCell = Math.min(width - 1, Math.ceil(finish + 0.5) - 1)
    for (let i = firstCell; i <= lastCell; i++) {
      const cStart = Math.max(start, i - 0.5)
      const cEnd = Math.min(finish, i + 0.5)
      if (cEnd <= cStart + 1e-6) continue
      const loZ = solidBelow[i] ? Math.max(bottom, 0) : bottom
      if (loZ !== segLoZ) {
        flush(cStart)
        segStart = cStart
        segLoZ = loZ
      }
    }
    flush(finish)
  }
  let start = -0.5
  // Keep the exposed concrete faces out of the gantry steel, including posts
  // belonging to a neighbouring platform that straddle the module seam.
  for (const x of [...postXs].sort((a, b) => a - b)) {
    if (x + 0.06 <= start || x - 0.06 >= end) continue
    section(start, Math.min(end, x - 0.06))
    start = Math.min(end, Math.max(start, x + 0.06))
  }
  section(start, end)
}
