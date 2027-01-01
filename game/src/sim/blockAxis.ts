import { planTriangleCorner, shapeOf, shapeRectangles, type Cell, type CellShape } from './types.ts'

type XY = [number, number]
type Plan = NonNullable<Cell['plan']>
export type Tile = [number, number, number]
export const axisDegrees = (angle: number) => ((Math.round(angle) % 90) + 90) % 90

/** Effective module rotation in quarter-turns, combining discrete `rot` and fine `axis` degrees. */
export function moduleRot(m: { rot?: number; axis?: number }): number {
  return (m.rot ?? 0) + (m.axis ?? 0) / 90
}

/** Effective module yaw in radians (CCW around +Z). */
export function moduleYaw(m: { rot?: number; axis?: number }): number {
  return moduleRot(m) * Math.PI / 2
}

/** Fine orientation angle in degrees [0, 90) from either `axis` or fractional `rot`. */
export function moduleAxisDegrees(m: { rot?: number; axis?: number }): number {
  if (m.axis) return axisDegrees(m.axis)
  const rot = m.rot ?? 0
  if (Number.isInteger(rot)) return 0
  return axisDegrees(rot * 90)
}

/** Step an integer local `(dx, dy)` offset from `(x, y, z)` in `axis` grid addressing. */
export function axisStep(x: number, y: number, z: number, axis: number | undefined, dx: number, dy: number): [number, number] {
  if (!axis) return [x + dx, y + dy]
  const [u, v] = axisAddress(axis, [x, y, z], true)
  const [nx, ny] = axisAddress(axis, [u + dx, v + dy, z])
  return [nx, ny]
}

/** Map a module-local integer cell `(lx, ly, lz)` onto its oriented grid address. */
export function orientedModuleCell(
  m: { x: number; y: number; axis?: number },
  lx: number,
  ly: number,
  lz: number,
): Tile {
  if (!m.axis) return [lx, ly, lz]
  const [nx, ny] = axisStep(m.x, m.y, lz, m.axis, lx - m.x, ly - m.y)
  return [nx, ny, lz]
}

/** Rotate a 2D vector CCW by `axis` degrees. */
export function rotateAxisVector(axis: number | undefined, dx: number, dy: number): XY {
  if (!axis) return [dx, dy]
  const a = axis * Math.PI / 180, c = Math.cos(a), s = Math.sin(a)
  return [dx * c - dy * s, dx * s + dy * c]
}

/** Map a module-local world XY point (where cell `(lx, ly)` centre is `(lx + 0.5, ly + 0.5)`) into world XY. */
export function orientedModulePoint(
  m: { x: number; y: number; axis?: number; railOffset?: readonly [number, number] },
  px: number,
  py: number,
): XY {
  const ox = m.railOffset?.[0] ?? 0
  const oy = m.railOffset?.[1] ?? 0
  if (!m.axis) return [px + ox, py + oy]
  const a = m.axis * Math.PI / 180, c = Math.cos(a), s = Math.sin(a)
  const dx = px - (m.x + 0.5)
  const dy = py - (m.y + 0.5)
  return [m.x + 0.5 + ox + dx * c - dy * s, m.y + 0.5 + oy + dx * s + dy * c]
}

/** Inverse of `orientedModulePoint`: map a world XY point into a module's local XY space. */
export function inverseOrientedModulePoint(
  m: { x: number; y: number; axis?: number; railOffset?: readonly [number, number] },
  wx: number,
  wy: number,
): XY {
  const ox = m.railOffset?.[0] ?? 0
  const oy = m.railOffset?.[1] ?? 0
  if (!m.axis) return [wx - ox, wy - oy]
  const a = m.axis * Math.PI / 180, c = Math.cos(a), s = Math.sin(a)
  const dx = wx - (m.x + 0.5 + ox)
  const dy = wy - (m.y + 0.5 + oy)
  return [m.x + 0.5 + dx * c + dy * s, m.y + 0.5 - dx * s + dy * c]
}

/** World XY anchor of a module, including sub-cell `railOffset`. */
export function moduleOrigin(m: { x: number; y: number; railOffset?: [number, number] }): [number, number] {
  return [m.x + (m.railOffset?.[0] ?? 0), m.y + (m.railOffset?.[1] ?? 0)]
}

/** Rotate tile edges around the (0, 0) grid vertex. The reversible address
 * stays integer, while faces and centred props use this exact frame. */
function gridPoint(u: number, v: number, c: number, s: number): XY {
  return [u * c - v * s, u * s + v * c]
}

/** Exact world XY centre of a 1 m cell at `(x, y)` in `axis` orientation. */
export function orientedCellCenter(x: number, y: number, axis: number): XY {
  if (!axis) return [x + 0.5, y + 0.5]
  const [u, v] = axisAddress(axis, [x, y, 0], true)
  const a = axis * Math.PI / 180, c = Math.cos(a), s = Math.sin(a)
  return gridPoint(u + .5, v + .5, c, s)
}

/** Anchor `{ x, y, railOffset?, axis? }` centring a module on the oriented cell `(x, y)`. */
export function orientedModuleAnchor(x: number, y: number, axis: number): {
  x: number
  y: number
  railOffset?: [number, number]
  axis?: number
} {
  if (!axis) return { x, y }
  const [cx, cy] = orientedCellCenter(x, y, axis)
  const dx = cx - (x + 0.5)
  const dy = cy - (y + 0.5)
  return {
    x,
    y,
    axis,
    ...(Math.abs(dx) > 1e-7 || Math.abs(dy) > 1e-7 ? { railOffset: [dx, dy] as [number, number] } : {}),
  }
}

/** Map local `[0, 1]²` coordinates `(u, v)` into a cell-relative plan quad `[p0, p1, p2, p3]`. */
export function mapPlanPoint(plan: readonly number[], u: number, v: number): XY {
  const w00 = (1 - u) * (1 - v)
  const w10 = u * (1 - v)
  const w11 = u * v
  const w01 = (1 - u) * v
  return [
    w00 * plan[0] + w10 * plan[2] + w11 * plan[4] + w01 * plan[6],
    w00 * plan[1] + w10 * plan[3] + w11 * plan[5] + w01 * plan[7],
  ]
}

/** Cell-relative 2D footprint polygons for any shape, mapped into `plan` when present. */
export function shapeFootprints(plan: readonly number[], shape: CellShape | null): number[][] {
  if (!shape) return [[...plan]]
  if (shape.kind === 'triangle') {
    if (shape.triangle !== 'plan') return [[...plan]]
    const [cx, cy] = planTriangleCorner(shape.side)
    const p0 = mapPlanPoint(plan, cx, cy)
    const p1 = mapPlanPoint(plan, 1 - cx, cy)
    const p2 = mapPlanPoint(plan, cx, 1 - cy)
    // Enforce CCW winding regardless of corner choice.
    const cross = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0])
    return cross >= 0
      ? [[p0[0], p0[1], p1[0], p1[1], p2[0], p2[1]]]
      : [[p0[0], p0[1], p2[0], p2[1], p1[0], p1[1]]]
  }
  const rects = shapeRectangles(shape)
  return rects.map((r) => {
    const a = mapPlanPoint(plan, r.x0, r.y0)
    const b = mapPlanPoint(plan, r.x1, r.y0)
    const c = mapPlanPoint(plan, r.x1, r.y1)
    const d = mapPlanPoint(plan, r.x0, r.y1)
    return [a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]]
  })
}

/** Cell-relative 2D polygons of a cell, respecting `patches`, `plan`, and 2D cut shapes. */
export function cellShapeContours(cell: Pick<Cell, 'plan' | 'patches' | 'tags'>): readonly (readonly number[])[] {
  if (cell.patches) return cell.patches
  const base = cell.plan ?? [0, 0, 1, 0, 1, 1, 0, 1]
  const shape = cell.tags?.length ? shapeOf(cell) : null
  if (!shape || (shape.kind === 'triangle' && shape.triangle !== 'plan')) return [base]
  return shapeFootprints(base, shape)
}

/** Three reversible integer shears give the editor a unique address for every local tile.
 * Only addressing is quantized. The vertices themselves use the exact rotation. */
export function axisAddress(axis: number, [x, y, z]: Tile, inverse = false): Tile {
  const a = axis * Math.PI / 180 * (inverse ? -1 : 1)
  const t = Math.tan(a / 2)
  const round = (v: number) => Math.sign(v) * Math.round(Math.abs(v))
  x -= round(t * y)
  y += round(Math.sin(a) * x)
  x -= round(t * y)
  return [x, y, z]
}

function relativePlan(x: number, y: number, corners: XY[]): Plan {
  return corners.flatMap(([u, v]) => [u - x, v - y]) as Plan
}

export function orientedCell(x: number, y: number, z: number, axis: number): Cell {
  const cell: Cell = { x, y, z, fill: 'solid' }
  if (!axis) return cell
  const [u, v] = axisAddress(axis, [x, y, z], true)
  const a = axis * Math.PI / 180, c = Math.cos(a), s = Math.sin(a)
  const point = (i: number, j: number) => gridPoint(u + i, v + j, c, s)
  return { ...cell, axis, plan: relativePlan(x, y, [point(0, 0), point(1, 0), point(1, 1), point(0, 1)]) }
}

/** Assign the exact ruled surface to the existing navigation cells. Each row
 * keeps its own grid addresses. Its internal dividers bisect adjacent samples,
 * and both outer endpoints land exactly on the station boundary. */
export function fitDeck(cells: Cell[], axis: number, length: number, width: number,
  local: (x: number, y: number) => XY, point: (s: number, t: number) => XY, curved = false) {
  if (!cells.length) return
  const rows = Array.from({ length: width }, () => [] as { cell: Cell; uv: XY }[])
  for (const cell of cells) {
    const uv = local(cell.x + .5, cell.y + .5)
    rows[Math.max(0, Math.min(width - 1, Math.floor(uv[1] + 1e-8)))].push({ cell, uv })
  }
  for (const [j, row] of rows.entries()) {
    row.sort((a, b) => a.uv[0] - b.uv[0])
    for (let i = 0; i < row.length; i++) {
      const { cell } = row[i]
      const a = i ? (row[i - 1].uv[0] + row[i].uv[0]) / 2 : 0
      const b = i + 1 < row.length ? (row[i].uv[0] + row[i + 1].uv[0]) / 2 : length
      cell.axis = axisDegrees(axis)
      cell.plan = relativePlan(cell.x, cell.y, [point(a, j), point(b, j), point(b, j + 1), point(a, j + 1)])
      cell.planUv = [a, j]
      if (curved) {
        const [x, y] = point(a, j), [u, v] = point(b, j)
        cell.axis = axisDegrees(Math.atan2(v - y, u - x) * 180 / Math.PI)
        // Adjacent rows have different tile counts. Sample both sides on the
        // same half-metre chords so they share an edge even at a T junction.
        const chord = (s: number, t: number): XY => {
          const start = Math.floor(s * 2) / 2, f = (s - start) * 2
          const [ax, ay] = point(start, t)
          if (!f) return [ax, ay]
          const [bx, by] = point(start + .5, t)
          return [ax + (bx - ax) * f, ay + (by - ay) * f]
        }
        cell.patches = []
        for (let start = a; start < b - 1e-9;) {
          const end = Math.min(b, (Math.floor(start * 2) + 1) / 2)
          cell.patches.push(relativePlan(cell.x, cell.y, [chord(start, j), chord(end, j), chord(end, j + 1), chord(start, j + 1)]))
          start = end
        }
      }
    }
  }
}

export function axisTile(axis: number, x: number, y: number, z: number): Tile {
  const a = axis * Math.PI / 180, c = Math.cos(a), s = Math.sin(a)
  const [u, v] = gridPoint(x, y, c, -s)
  // Keep shared edges stable under the floating point round trip.
  return axisAddress(axis, [Math.floor(u + 1e-9), Math.floor(v + 1e-9), z])
}
