import { planFaces, planWedgeFaces, type PlanCell } from './planFaces.ts'
import {
  absolutePolygon,
  buildPlanIndex,
  pointInPolygon,
  polygonBounds,
  sameCellFootprint,
  subtractPolygons,
  type PlanIndex,
  type PlanPolygon,
} from '../sim/blockPlans.ts'
import { GROUND_Z } from '../sim/ground.ts'
import {
  resolveGroundFaceFinish,
  type GroundFaceField,
  type GroundFaceTile,
} from '../sim/groundFaces.ts'
import { axisAddress, axisStep, mapPlanPoint, shapeFootprints } from '../sim/blockAxis.ts'
// Chunk mesher — GAME-SPEC.md §4.2, the V1 gate (PLAN.md §4 V1).
//
// One block = one 1 m cell with six faces. For every solid cell we build a
// cross-section profile from its 8-neighbour exposure mask and extrude it from z
// to z+1. **A block is a cube**: the top rim is square, with no chamfer on it —
// see `buildProfile` below for why the 12.5 cm bevel that used to be cut there
// went away. Inner fillets are dropped on purpose: PLAN.md R2 names "bevels-only
// on exposed edges" as the fallback, and a flat renderer gains nothing from the
// inner detail.
//
// The mesh is merged per 16^3 chunk into a single BufferGeometry, and faces
// between two solid cells are never emitted.
//
// Coordinate convention: cell (x, y, z) occupies [x, x+1] x [y, y+1] x [z, z+1],
// +z up.

import type { BlockInset } from './platformBlockInsets.ts'
import { AGGREGATE_METRES, isAggregateLook } from './aggregateFinish.ts'
import { isMarbleLook } from './marbleFinish.ts'
import { HALF_WALL_T } from '../sim/constants.ts'
import { DEFAULT_FINISH, FINISH_LIST, RAMP_SOFFIT_FINISH, finishDef } from '../sim/finishes.ts'
import { rampSurfaceRegions, rampSurfaceHeight } from './rampSurfaceMesh.ts'
import type { SlopeCut } from '../sim/openings.ts'
import { isHalfWallShape, isTriangleShape, packKey as key, shapeOf, shapeRectangles, planTriangleCorner } from '../sim/types.ts'
import type { Cell, CellShape, Face, FinishId, GroundFaceTarget, TriangleKind, TriSide, WallSide } from '../sim/types.ts'

/** Finish id -> a small dense index, so a hot loop never does a string Map get. */
const FINISH_IDS: FinishId[] = FINISH_LIST.map((f) => f.id)
const FINISH_INDEX = new Map<FinishId, number>(FINISH_IDS.map((id, i) => [id, i]))
/**
 * Index for a finish id, handing out a new slot the first time a custom-tinted
 * id (`wall.enamel#2f7ef2`) is seen. The stock list keeps stable indices; a
 * painted colour is a distinct finish with its own material, so it must not
 * fold back into the default — that is what would make every enamel wall blue.
 */
function finishIdx(id: FinishId): number {
  let i = FINISH_INDEX.get(id)
  if (i === undefined) {
    i = FINISH_IDS.length
    FINISH_INDEX.set(id, i)
    FINISH_IDS.push(id)
  }
  return i
}

// The common case is an unpainted cell: use shared default indices and skip the
// four Map lookups entirely.
const DEFAULT_TOP_I = finishIdx(DEFAULT_FINISH.top)
const DEFAULT_BOTTOM_I = finishIdx(DEFAULT_FINISH.bottom)
const DEFAULT_SIDE_I: Record<'e' | 'w' | 'n' | 's', number> = {
  e: finishIdx(DEFAULT_FINISH.e),
  w: finishIdx(DEFAULT_FINISH.w),
  n: finishIdx(DEFAULT_FINISH.n),
  s: finishIdx(DEFAULT_FINISH.s),
}

export const CHUNK = 16

/** One merged run of faces wearing the same finish (§4.3). */
export interface ChunkPart {
  finish: FinishId
  positions: Float32Array
  normals: Float32Array
  colors: Float32Array
  uvs: Float32Array
  finishAxis?: Float32Array
  indices: Uint32Array
  /** Exact owner of triangles whose corners pass outside the voxel address. */
  tileHits?: Map<number, TileHit>
  triangles: number
  /** Faces of cells in a wall column (`wallCells`): 隐藏墙壁 takes them whatever their finish. */
  wall?: boolean
}

export interface ChunkGeometry {
  /** Geometry grouped by finish, so one material can be drawn per part. */
  parts: ChunkPart[]
  /** Cell coordinates this chunk covers, for the level/ghost logic. */
  cx: number
  cy: number
  cz: number
  triangles: number
  /** How long the build took, ms — measured against the §10.4 budget. */
  ms: number
}

/** A point in a cell's own 1 m frame, as the profile walks it. */
interface Pt {
  x: number
  y: number
}

export function buildSolidSet(cells: readonly Cell[]): Set<number> {
  const s = new Set<number>()
  for (const c of cells) if (c.fill === 'solid') s.add(key(c.x, c.y, c.z))
  return s
}

interface TileHit {
  cell: [number,number,number]
  normal: [number,number,number]
  groundFace?: GroundFaceTarget
}

export interface GroundFaceMeshInput {
  field: GroundFaceField
  finishes: ReadonlyMap<string, FinishId>
  tiles?: readonly GroundFaceTile[]
}

interface VecBuilder {
  tileHits?: Map<number, TileHit>
  pos: number[]
  nor: number[]
  col: number[]
  uv: number[]
  finishAxis?: number[]
  idx: number[]
}

/** Keep the document-space finish phase while allowing templates to move by whole tiles. */
function projectFinishUvs({ pos, nor, uv, finishAxis }: VecBuilder, cx: number, cy: number): void {
  const originX = Math.floor(cx / AGGREGATE_METRES) * AGGREGATE_METRES
  const originY = Math.floor(cy / AGGREGATE_METRES) * AGGREGATE_METRES
  for (let p = 0, t = 0; p < pos.length; p += 3, t += 2) {
    if (finishAxis && (finishAxis[t] || finishAxis[t+1])) continue
    const nx = Math.abs(nor[p]), ny = Math.abs(nor[p + 1]), nz = Math.abs(nor[p + 2])
    const horizontal = nz >= Math.max(nx, ny)
    uv[t] = horizontal || ny > nx ? pos[p] - originX : pos[p + 1] - originY
    uv[t + 1] = horizontal ? pos[p + 1] - originY : pos[p + 2]
  }
}

function pushQuad(
  b: VecBuilder,
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  p3: [number, number, number],
  n: [number, number, number],
  ao: [number, number, number, number],
  u0: number,
  v0: number,
  u1: number,
  v1: number,
): void {
  const base = b.pos.length / 3
  b.pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2])
  for (let i = 0; i < 4; i++) b.nor.push(n[0], n[1], n[2])
  b.col.push(ao[0], ao[0], ao[0], ao[1], ao[1], ao[1], ao[2], ao[2], ao[2], ao[3], ao[3], ao[3])
  b.uv.push(u0, v0, u1, v0, u1, v1, u0, v1)
  b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
}

function pushTri(
  b: VecBuilder,
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  n: [number, number, number],
  ao: number,
  uv: [number, number][],
): void {
  const base = b.pos.length / 3
  b.pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2])
  for (let i = 0; i < 3; i++) {
    b.nor.push(n[0], n[1], n[2])
    b.col.push(ao, ao, ao)
    b.uv.push(uv[i][0], uv[i][1])
  }
  b.idx.push(base, base + 1, base + 2)
}

/**
 * The cross-section of a run's **drawn body** where it is narrower than the cell — an
 * escalator's truss box, `half` either side of its centreline across the run and the full
 * width of the tile along it. Sharp corners, because the body is a slab and not a block: a
 * block's profile would read as a pillar under the escalator. Every side of it is exposed, so
 * it wears the run's steel all round.
 *
 * `axis` is the plane's slope axis, which is the way the run travels, so the box is that
 * long along `axis` and `2 × half` across it. The two ends land on the cell boundary, where
 * the next tile's box carries on and hides them inside the union, so the skirt needs no
 * neighbour test to look continuous.
 */
function buildTrussProfile(axis: 'x' | 'y', half: number): Profile {
  const lo = 0.5 - half
  const hi = 0.5 + half
  const corners: Array<[number, number]> =
    axis === 'x'
      ? [
          [0, hi],
          [0, lo],
          [1, lo],
          [1, hi],
        ]
      : [
          [lo, 1],
          [lo, 0],
          [hi, 0],
          [hi, 1],
        ]
  const edges: ProfileEdge[] = []
  for (let i = 0; i < 4; i++) {
    const from: Pt = { x: corners[i][0], y: corners[i][1] }
    const to: Pt = { x: corners[(i + 1) % 4][0], y: corners[(i + 1) % 4][1] }
    const dx = to.x - from.x
    const dy = to.y - from.y
    const m = Math.hypot(dx, dy) || 1
    edges.push({ from, to, nx: dy / m, ny: -dx / m, exposed: true })
  }
  return { edges }
}

/**
 * Every face of a run's truss box wears the run's own steel (`RAMP_SOFFIT_FINISH`) — one
 * shared record, so the mesher's hot loop never allocates one per filling cell.
 */
const TRUSS_FACES: Partial<Record<Face, FinishId>> = {
  top: RAMP_SOFFIT_FINISH,
  bottom: RAMP_SOFFIT_FINISH,
  e: RAMP_SOFFIT_FINISH,
  w: RAMP_SOFFIT_FINISH,
  n: RAMP_SOFFIT_FINISH,
  s: RAMP_SOFFIT_FINISH,
}

/**
 * Which of a cell's four sides is open to the air **at this cell's own height**: `false`
 * means a solid neighbour shares that side. A side merely having another cell above or
 * below it is not this — a block under a floor is still open on a side the floor does not
 * reach, so it draws its own wall there.
 */
export interface Look {
  e: boolean
  w: boolean
  n: boolean
  s: boolean
}

/** One side of a cell's cross-section, as the profile walks it counter-clockwise. */
export interface ProfileEdge {
  from: Pt
  to: Pt
  /** Outward normal of this side, in cell-local units. */
  nx: number
  ny: number
  /** Open to the air, so this side wears a wall. */
  exposed: boolean
}

/**
 * A solid cell's cross-section, as the four sides walked counter-clockwise seen from +z.
 *
 * Everything about how a block is drawn follows from this one list: which wall runs it
 * emits, where its top face reaches, and which sides are flush with the block next door.
 */
export interface Profile {
  edges: ProfileEdge[]
}

/**
 * Build the cross-section of one cell, walked counter-clockwise from its north-west corner:
 * west, south, east, north.
 *
 * **A side a solid neighbour shares is flush.** That is the whole point of the shape. An
 * earlier version rounded and bevelled every cell edge whatever stood beside it, so two
 * blocks always met along a shared edge that both of them insetted away from: a floor came
 * out as a field of shallow cones with a V-groove along every seam and a pit at every
 * four-block corner, twelve and a half centimetres deep and plainly visible from above.
 * A shared side draws nothing at all — no wall, because the neighbour is the same building —
 * so the two top faces are the one flat plane all the way across.
 *
 * **There is no top-rim chamfer.** §4.2 used to cut a 12.5 cm bevel off every exposed top
 * edge, and the block is a plain cube instead: the bevel's own 45° faces met at each convex
 * corner in a facet that crossed its neighbours and stood proud of the lid, and the geometry
 * that closed it (a mitre ring, a corner triangle per corner) was the single fiddliest part
 * of this file. A sharp rim is what the 方块 tool lays, what the sheets draw, and what the
 * corner of a cube should be; the rounding §4.2 also asked for stays dropped with it, since
 * a 12.5 cm corner radius cannot coexist with a square rim either.
 */
const blockProfiles: Array<Profile | undefined> = new Array(16)
function buildProfile(look: Look, inset?: BlockInset): Profile {
  const mask=+look.e|+look.w<<1|+look.n<<2|+look.s<<3
  if(!inset&&blockProfiles[mask])return blockProfiles[mask]!
  // Corner i is the start of side i: NW, SW, SE, NE.
  const corner = (i: number): Pt => ({ x: i === 2 || i === 3 ? inset?.x1 ?? 1 : inset?.x0 ?? 0, y: i === 0 || i === 3 ? inset?.y1 ?? 1 : inset?.y0 ?? 0 })
  const open = [look.w || (inset?.x0 ?? 0) > 0, look.s || (inset?.y0 ?? 0) > 0, look.e || (inset?.x1 ?? 1) < 1, look.n || (inset?.y1 ?? 1) < 1]
  const edges: ProfileEdge[] = []
  for (let i = 0; i < 4; i++) {
    const from = corner(i)
    const to = corner((i + 1) % 4)
    const dx = to.x - from.x
    const dy = to.y - from.y
    const m = Math.hypot(dx, dy) || 1
    // Outward is the walk turned a quarter clockwise, which is already away from the cell.
    edges.push({
      from,
      to,
      nx: dy / m,
      ny: -dx / m,
      exposed: open[i],
    })
  }
  const profile={edges}
  if(!inset)blockProfiles[mask]=profile
  return profile
}

/** Scratch for the one or two cross-sections a cell draws; the mesher is synchronous. */
const sectionScratch: Profile[] = []

/** The outline a profile walks, for a caller that needs the polygon rather than the sides. */
const profileOutlines = new WeakMap<Profile, Pt[]>()
function profileOutline(profile: Profile): Pt[] {
  let outline=profileOutlines.get(profile)
  if(!outline)profileOutlines.set(profile,outline=profile.edges.map((e) => e.from))
  return outline
}

/* -------------------------------------------------------- 半墙 (§4.1 / §4.3) */

/** A quarter-turn clockwise, in the plan (as a `WallDir`/`WallSide` step). */
const SIDE_CW: Record<WallSide, WallSide> = { n: 'e', e: 's', s: 'w', w: 'n' }

/** Clockwise quarter-turns from the canonical (south-flush) frame to `side`. */
const SIDE_TURNS: Record<WallSide, number> = { s: 0, w: 1, n: 2, e: 3 }

function sideTurned(side: WallSide, turns: number): WallSide {
  let out = side
  for (let i = 0; i < turns; i++) out = SIDE_CW[out]
  return out
}

/** A profile point turned `turns` clockwise about the cell centre. */
function turnPoint(p: Pt, turns: number): Pt {
  switch (turns) {
    case 1:
      return { x: p.y, y: 1 - p.x }
    case 2:
      return { x: 1 - p.x, y: 1 - p.y }
    case 3:
      return { x: 1 - p.y, y: p.x }
    default:
      return p
  }
}

/** A normal turned `turns` clockwise about the cell centre: the same rigid turn, no offset. */
function turnNormal(nx: number, ny: number, turns: number): { nx: number; ny: number } {
  switch (turns) {
    case 1:
      return { nx: ny, ny: -nx }
    case 2:
      return { nx: -nx, ny: -ny }
    case 3:
      return { nx: -ny, ny: nx }
    default:
      return { nx, ny }
  }
}

/* -------------------------------------------------------- 三角 (§4.1 / §4.3) */

/**
 * The frame a **三角** wedge is written in, for the side it hugs: `ox`/`oy` are the
 * cell edge on that side, `ux`/`uy` the direction the cut runs **into** the cell
 * (away from the full-height face) and `vx`/`vy` the direction along the ridge — the
 * axis the wedge is *not* cut across, which is where its two triangular ends land.
 *
 * `u` is the cut's own coordinate: 0 on the full-height face, 1 on the opposite cell
 * boundary. Everything about the piece is one line in `u` and `z`, so the eight
 * wedges are one shape in eight frames rather than eight shapes — which is the whole
 * reason the orientation cannot drift from the tag that names it.
 */
const TRI_FRAME: Record<TriSide, { ox: number; oy: number; ux: number; uy: number; vx: number; vy: number }> = {
  e: { ox: 1, oy: 0, ux: -1, uy: 0, vx: 0, vy: 1 },
  w: { ox: 0, oy: 0, ux: 1, uy: 0, vx: 0, vy: 1 },
  n: { ox: 0, oy: 1, ux: 0, uy: -1, vx: 1, vy: 0 },
  s: { ox: 0, oy: 0, ux: 0, uy: 1, vx: 1, vy: 0 },
}

/**
 * The plane a **三角**'s slope lies on, in cell-local units: its outward normal, the
 * direction it falls along its cut, and the direction along the ridge. The plane passes
 * through the cell's own centre, so this is everything a caller needs to put something
 * **on the diagonal** rather than on the cell boundary — which is where a preview drawn
 * from the cell alone would float a metre off the surface it promises.
 *
 * It is read from the same `TRI_FRAME` the mesh is written in, and `pushWedge` draws the
 * slope from it too, so a quad `GhostSystem` lays on a wedge cannot disagree with the
 * surface the 材质 brush will paint.
 */
export function wedgeSlope(kind: TriangleKind, side: TriSide): {
  normal: [number, number, number]
  along: [number, number, number]
  ridge: [number, number, number]
} {
  const F = TRI_FRAME[side]
  const s = Math.SQRT1_2
  // 45° in elevation: the normal leans up and away from the hugged face for 上 (and
  // down for 下). `along` is then the ridge turned a quarter-turn onto the slope —
  // `ridge × normal` rather than the fall read off the frame, so the three are a
  // **right-handed** frame whichever way the slope faces (the order `makeBasis` wants),
  // and the quad built from them lands on the diagonal instead of folding through it.
  const up = kind === 'upper' ? 1 : -1
  const [cx, cy] = kind === 'plan' ? planTriangleCorner(side) : [0, 0]
  const normal: [number, number, number] = kind === 'plan'
    ? [(1 - 2 * cx) * s, (1 - 2 * cy) * s, 0]
    : [F.ux * s, F.uy * s, up * s]
  const ridge: [number, number, number] = kind === 'plan' ? [0, 0, 1] : [F.vx, F.vy, 0]
  const along: [number, number, number] = [
    ridge[1] * normal[2] - ridge[2] * normal[1],
    ridge[2] * normal[0] - ridge[0] * normal[2],
    ridge[0] * normal[1] - ridge[1] * normal[0],
  ]
  return { normal, along, ridge }
}

/**
 * Per-vertex UVs of a face, in its own metres: `u` along its first edge and `v`
 * square to it, so a triangular end or a slope carries the same texel density as the
 * walls the profile path builds.
 */
function faceUv(pts: Array<[number, number, number]>, n: [number, number, number]): Array<[number, number]> {
  const [px, py, pz] = pts[0]
  const ex = [pts[1][0] - px, pts[1][1] - py, pts[1][2] - pz]
  const len = Math.hypot(ex[0], ex[1], ex[2]) || 1
  for (let i = 0; i < 3; i++) ex[i] /= len
  const fx = [n[1] * ex[2] - n[2] * ex[1], n[2] * ex[0] - n[0] * ex[2], n[0] * ex[1] - n[1] * ex[0]]
  return pts.map((p) => [
    (p[0] - px) * ex[0] + (p[1] - py) * ex[1] + (p[2] - pz) * ex[2],
    (p[0] - px) * fx[0] + (p[1] - py) * fx[1] + (p[2] - pz) * fx[2],
  ])
}

/**
 * Push one convex face, wound CCW seen from outside **whatever order its corners
 * came in**.
 *
 * A wedge's five faces live in three different planes, and the `(u, v)` frame flips
 * handedness with the side the block hugs, so writing out the winding per
 * orientation is a table of eight that can be wrong quietly. The winding is measured
 * against the face's own normal instead — by the signed area of the ring about it —
 * and `test/triangle.test.mjs` pins the result for all eight pieces.
 */
function pushFace(b: VecBuilder, pts: Array<[number, number, number]>, n: [number, number, number], ao: number): void {
  let turn = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    turn += (p[1] * q[2] - p[2] * q[1]) * n[0] + (p[2] * q[0] - p[0] * q[2]) * n[1] + (p[0] * q[1] - p[1] * q[0]) * n[2]
  }
  const ring = turn >= 0 ? pts : [...pts].reverse()
  if (ring.length === 3) {
    pushTri(b, ring[0], ring[1], ring[2], n, ao, faceUv(ring, n))
    return
  }
  const u = Math.hypot(ring[1][0] - ring[0][0], ring[1][1] - ring[0][1], ring[1][2] - ring[0][2])
  const v = Math.hypot(ring[2][0] - ring[1][0], ring[2][1] - ring[1][1], ring[2][2] - ring[1][2])
  pushQuad(b, ring[0], ring[1], ring[2], ring[3], n, [ao, ao, ao, ao], 0, 0, u, v)
}

/**
 * The five faces of a **三角** wedge, each pushed into the builder of the finish it
 * wears (`meshChunk`'s own `builderForIndex`).
 *
 * The piece is the cell cut on a 45° plane in elevation, so it is a triangular
 * prism: a flat 1 m square **in the X-Y plane** — the floor for `upper`, the ceiling
 * for `lower` — a full-height square face on the side the block hugs, the 45° slope
 * across the cell, and the two triangular ends the slope cuts on the ridge axis. Its
 * faces are the shape's own, not the cell's: the slope leans and the ends are triangles,
 * so a rounded or mitred rim would read as a lozenge rather than as the cut the player
 * asked for.
 *
 * A face is drawn where the cell it looks into is empty. The slope has no neighbour
 * to be flush with, so it is always drawn — and a wedge embedded in solid blocks
 * loses the rest of its surface to its neighbours' culling all the same. It is a
 * surface of the piece rather than of the cell, which is why its finish is named by
 * `triangleSlopeFace` and not by the exposure of the cell it leans to.
 */
function pushWedge(
  builderForIndex: (i: number) => VecBuilder,
  isSolid: (x: number, y: number, z: number) => boolean,
  x: number,
  y: number,
  z: number,
  open: { e: boolean; w: boolean; n: boolean; s: boolean; up: boolean; down: boolean },
  kind: TriangleKind,
  side: TriSide,
  fin: { top: number; bottom: number; side: Record<'e' | 'w' | 'n' | 's', number> },
): void {
  const F = TRI_FRAME[side]
  const upper = kind === 'upper'
  const at = (u: number, v: number, h: number): [number, number, number] => [
    x + F.ox + F.ux * u + F.vx * v,
    y + F.oy + F.uy * u + F.vy * v,
    z + h,
  ]
  /**
   * The finish a face wears, read off its own normal the way the 材质 brush reads the
   * surface under the pointer (`render/pickCell.ts` `faceAxis`: the axis the normal
   * most points along, ties going vertical). Only the wedge's **axis-aligned** faces
   * come through here — the hugged square, the base and the two ends. The slope names
   * its slot directly (`triangleSlopeFace`, below), because a 45° normal ties on two
   * axes and the rule for it has to be the *one* the brush's `facePresent` offers it by.
   */
  const finishOf = (n: [number, number, number]): number => {
    const ax = Math.abs(n[0])
    const ay = Math.abs(n[1])
    const az = Math.abs(n[2])
    if (az >= ax && az >= ay) return n[2] >= 0 ? fin.top : fin.bottom
    return fin.side[sideOf(n[0], n[1])]
  }
  const face = (pts: Array<[number, number, number]>, n: [number, number, number], ao: number): void =>
    pushFace(builderForIndex(finishOf(n)), pts, n, ao)

  if (kind === 'plan') {
    const [cx, cy] = planTriangleCorner(side)
    const cap = (h: number): Array<[number, number, number]> => [
      [x + cx, y + cy, z + h], [x + 1 - cx, y + cy, z + h], [x + cx, y + 1 - cy, z + h],
    ]
    const [a, b, c] = cap(0)
    const [d, e, f] = cap(1)
    if (open.up) face([d, e, f], [0, 0, 1], topAoAt(isSolid, x, y, z))
    if (open.down) face([a, b, c], [0, 0, -1], 0.6)
    if (open[cx ? 'e' : 'w']) face([a, c, f, d], [2 * cx - 1, 0, 0], wallAo(isSolid, x, y, z, 2 * cx - 1, 0))
    if (open[cy ? 'n' : 's']) face([a, b, e, d], [0, 2 * cy - 1, 0], wallAo(isSolid, x, y, z, 0, 2 * cy - 1))
    const { normal } = wedgeSlope(kind, side)
    face([b, c, f, e], normal, wallAo(isSolid, x, y, z, 1 - 2 * cx, 1 - 2 * cy))
    return
  }

  // 1. The full-height face on the side the block hugs — what the piece is aimed
  //    with, and the one surface a run of them shares with the wall behind it.
  if (open[side]) {
    const n: [number, number, number] = [-F.ux, -F.uy, 0]
    face([at(0, 0, 0), at(0, 1, 0), at(0, 1, 1), at(0, 0, 1)], n, wallAo(isSolid, x, y, z, n[0], n[1]))
  }
  // 2. The flat square: the piece's base in the X-Y plane — the floor it stands on
  //    for 上, the ceiling it hangs from for 下. It is the cell's own top or bottom
  //    face, so its exposure is the storey boundary's.
  const base = upper ? open.down : open.up
  const baseH = upper ? 0 : 1
  if (base) {
    const n: [number, number, number] = [0, 0, upper ? -1 : 1]
    const ao = upper ? 0.6 : topAoAt(isSolid, x, y, z)
    face([at(0, 0, baseH), at(1, 0, baseH), at(1, 1, baseH), at(0, 1, baseH)], n, ao)
  }
  // 3. The two triangular ends, one on each cell face across the ridge. The wrapped
  //    face is the square's own section: the hugged edge, the floor, the slope — or
  //    for 下 the hugged edge, the ceiling, and the slope under it.
  const ends: Array<[boolean, [number, number, number]]> = F.vx === 1
    ? [
        [open.w, [-1, 0, 0]],
        [open.e, [1, 0, 0]],
      ]
    : [
        [open.s, [0, -1, 0]],
        [open.n, [0, 1, 0]],
      ]
  for (const [shown, n] of ends) {
    if (!shown) continue
    const v = n[0] + n[1] > 0 ? 1 : 0
    const ao = wallAo(isSolid, x, y, z, n[0], n[1])
    face(upper ? [at(0, v, 0), at(1, v, 0), at(0, v, 1)] : [at(0, v, 0), at(0, v, 1), at(1, v, 1)], n, ao)
  }
  // 4. The 45° slope itself: up and away from the hugged face for 上, down and away
  //    for 下 — always drawn, because there is no cell face it could be flush with.
  //    Its finish is the cell's own horizontal slot, `triangleSlopeFace`: the face the
  //    diagonal leans to, which is also the one the pointer reads off its normal, so
  //    the surface drawn here is the surface the brush offers (`facePresent`).
  const slopeAo = upper ? topAoAt(isSolid, x, y, z) : wallAo(isSolid, x, y, z, F.ux, F.uy)
  pushFace(
    builderForIndex(fin[upper ? 'top' : 'bottom']),
    upper ? [at(0, 0, 1), at(1, 0, 0), at(1, 1, 0), at(0, 1, 1)] : [at(0, 0, 0), at(1, 0, 1), at(1, 1, 1), at(0, 1, 0)],
    wedgeSlope(kind, side).normal,
    slopeAo,
  )
}

/**
 * The cross-section of a **半墙** cell: the same profile a full cell gets, squashed to
 * `HALF_WALL_T` and turned so the half it keeps is the one flush to the side the panel
 * hugs (`halfWallSide`). The panel's **inner** face — the one looking across the cell's
 * own clear half — is always built, because it is a surface inside this cell that nothing
 * can stand across; that is the face the half-block walls of a facility room have always
 * been read on, and the one the paint brush aims at. Its two ends take the exposure of the
 * neighbours they meet, so the columns of one run join with no face between them, and its
 * outer face is the side itself.
 *
 * The squash happens in the canonical frame before the turn, so the panel keeps the profile's
 * own shape: half a block through it, full height along it. The turn is rigid, so a
 * west-facing panel is this profile turned a quarter-turn, not a second shape.
 */
function buildThinProfile(side: WallSide, E: boolean, W: boolean, N: boolean, S: boolean): Profile {
  const turns = SIDE_TURNS[side]
  const solid: Record<WallSide, boolean> = { n: N, e: E, s: S, w: W }
  // The canonical panel is flush to the south edge: outer face south, inner face
  // north (always exposed), its two ends east and west.
  const canon = buildProfile({
    e: solid[sideTurned('e', turns)],
    w: solid[sideTurned('w', turns)],
    n: true,
    s: solid[side],
  })
  return {
    edges: canon.edges.map((e) => {
      const from = turnPoint({ x: e.from.x, y: e.from.y * HALF_WALL_T }, turns)
      const to = turnPoint({ x: e.to.x, y: e.to.y * HALF_WALL_T }, turns)
      // The squash is anisotropic, so the normal turns and then has to be renormalised:
      // a normal across the panel is 1/HALF_WALL_T long after it.
      const n = turnNormal(e.nx, e.ny * HALF_WALL_T, turns)
      const m = Math.hypot(n.nx, n.ny) || 1
      return { from, to, nx: n.nx / m, ny: n.ny / m, exposed: e.exposed }
    }),
  }
}

/**
 * Mesh one 16^3 chunk. `solid` must contain every solid cell in the station so
 * neighbour queries across chunk boundaries are correct. `zEnd` bounds the
 * vertical span: the level slicer passes a storey's top so a level is meshed
 * alone, never drawing the storeys above it. `emit`, when given, limits which
 * solid cells contribute geometry — the block tool's add preview meshes only the
 * pending cells while still reading `solid` for exposure, so it draws the exact
 * final surface those cells will have. `thin`, when given, names the cells among
 * them that are **not** whole blocks (packed key → the shape they draw): a **半墙**
 * panel, which meshes half a block thick, or a **三角** wedge, which meshes as the
 * cell cut on its own 45° plane. It is a parameter rather than something read off
 * `cells`
 * because the build ghost meshes cells the station does not hold yet. `slope`, the
 * same way, names the blocks a 楼梯 / 扶梯 takes its volume out of (packed key → the
 * underside plane `sim/openings.ts` derives): their top is the run's slope rather
 * than the cell's ceiling, so the space under a run fills up to its truss instead
 * of bulging through it. `fill`, finally, names the cells of that filling the
 * station holds **no block** in (`rampFillKeys`): each is drawn as if its block
 * existed — shaved by the same `slope` entry, wearing the finish of the block it
 * stands on, solid to every neighbour so the ground below joins it seamlessly — so
 * the wedge under a truss is filled without a cell no tool could address. `cover`,
 * finally, is the whole station's solid set for a pass whose own `solid` is a
 * subset of it (the unsupported-plate pass): a plate's top is culled by a cover
 * standing on it even when that cover is not a plate itself, so the two passes
 * agree about every cap instead of one drawing what the other culls.
 */
export function meshChunk(
  solid: Set<number>,
  finishes: Map<number, Partial<Record<Face, FinishId>>>,
  cx: number,
  cy: number,
  cz: number,
  zEnd: number = cz + CHUNK - 1,
  emit?: Set<number>,
  skip?: Set<number>,
  cells?: readonly PlanCell[],
  thin?: ReadonlyMap<number, CellShape>,
  slope?: ReadonlyMap<number, SlopeCut>,
  fill?: ReadonlySet<number>,
  cover?: ReadonlySet<number>,
  insets?: ReadonlyMap<number, BlockInset>,
  /** Independently hidden passes (ceilings, street ground) must not remove adjacent block faces. */
  nonOccluding?: { has(key: number): boolean },
  /** Cells standing in a full-storey vertical slice: their faces are tagged as wall. */
  wallCells?: ReadonlySet<number>,
  previewBoundary?: ReadonlySet<string>,
  /** Full-station spatial index over oriented `plan` cells (`null` = caller verified none exist). */
  planIndex?: PlanIndex | null,
  /** Derived oriented `z = 0` ground face tiling + finish map (ground pass only). */
  groundFaces?: GroundFaceMeshInput | null,
): ChunkGeometry {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()
  // What a cell *voted* for its neighbours' exposure, and what it *draws*, are not the same
  // question — this is the one place they come apart.
  //
  // `skip` cells are hidden from the mesh (a shop's auto walls are drawn as thin panels
  // instead), so they must not occlude their neighbours either: otherwise the floor slab
  // under a hidden wall is culled and leaves a half-block void along the inside of the room.
  //
  // A `fill` cell is the ground a run's truss hangs into — drawn, but not a cell the station
  // holds. Letting it vote makes the cell below believe a block stands on top of it, so that
  // cell reports `up = false` and never draws a top face at all: the run's body came out as
  // four walls with no lid and the inside of the escalator showed through the gaps between
  // them. It is still *something* the mesher draws, though, so the cell above it is not open
  // to the sky — which is what `draws` and `standsOn` are for.
  const isSolid = (x: number, y: number, z: number): boolean => {
    const k = key(x, y, z)
    if (nonOccluding?.has(k)) return false
    if (skip !== undefined && skip.has(k)) return false
    if (fill !== undefined && fill.has(k)) return false
    return solid.has(k)
  }
  /** Does the mesher draw anything in this cell at all — a block, or a run's filling? */
  const draws = (x: number, y: number, z: number): boolean =>
    !nonOccluding?.has(key(x, y, z)) && (solid.has(key(x, y, z)) || (fill !== undefined && fill.has(key(x, y, z))))
  /** Is there something under this cell to stand on — a block, or a run's filling? */
  const standsOn = (x: number, y: number, z: number): boolean => draws(x, y, z - 1)

  /**
   * Does the neighbour cell fully cover the square it shares with the current
   * one — i.e. is the interface interior with nothing to draw? A whole block
   * always does; a 三角 does only when its full-height face is the interface
   * (`side` facing the current cell). A 半墙 panel is only flush where its own
   * side faces the cell (`side === facing`); every other side leaves part of
   * the square open — the panel's clear half — so the current cell must still
   * draw its side there. The one exception is a run of same-side panels: their
   * ridge interface lies inside the continuous panel and stays interior, which
   * is what keeps a dragged 半墙 one wall instead of a row of separate panels.
   * Without this the block behind a 半墙 culled the very face its clear half
   * leaves exposed, and the end of a run showed a hole into the block behind.
   */
  const coversSide = (nx: number, ny: number, nz: number, facing: 'e' | 'w' | 'n' | 's', current?: BlockInset, currentShape?: CellShape, ignoreSlope = false): boolean => {
    const neighbor = insets?.get(key(nx, ny, nz))
    if (neighbor) {
      if ((facing === 'e' && neighbor.x1 < 1) || (facing === 'w' && neighbor.x0 > 0) ||
          (facing === 'n' && neighbor.y1 < 1) || (facing === 's' && neighbor.y0 > 0)) return false
      if (facing === 'e' || facing === 'w') {
        if (neighbor.y0 > (current?.y0 ?? 0) || neighbor.y1 < (current?.y1 ?? 1)) return false
      } else if (neighbor.x0 > (current?.x0 ?? 0) || neighbor.x1 < (current?.x1 ?? 1)) return false
    }
    const shape = thin?.get(key(nx, ny, nz))
    if (!ignoreSlope && slope?.has(key(nx, ny, nz))) return false
    if (shape === undefined) return true
    if (shape.kind === 'triangle') {
      if (shape.triangle !== 'plan') return shape.side === facing
      const [cx, cy] = planTriangleCorner(shape.side)
      return facing === (cx ? 'e' : 'w') || facing === (cy ? 'n' : 's')
    }
    if (shape.kind === 'corner' || shape.kind === 'center-corner') return false
    // A compound cut covers at most the quarters it keeps, never the whole face:
    // leave the neighbour's face drawn. Where the two pieces do meet, both faces
    // are inside the union and invisible.
    if (shape.kind === 'cuts') return false
    if (shape.kind === 'center-half') {
      const along = shape.axis === 'x' ? (facing === 'e' || facing === 'w') : (facing === 'n' || facing === 's')
      return along && currentShape?.kind === 'center-half' && currentShape.axis === shape.axis
    }
    if (shape.side === facing) return true
    // A panel hugs `side`; a facing across the run is along its ridge. Two
    // courses of one run share that plane through their own thickness, so it is
    // interior. Any other neighbour (a full block beside the run, the clear
    // half's neighbour) must draw its face to close the panel's open half.
    const ridge = shape.side === 'e' || shape.side === 'w' ? facing === 'n' || facing === 's' : facing === 'e' || facing === 'w'
    return ridge && currentShape?.kind === 'half' && currentShape.side === shape.side
  }
  /** A side is drawn unless a covering block stands against it. */
  const sideOpen = (_x: number, _y: number, _z: number, nx: number, ny: number, facing: 'e' | 'w' | 'n' | 's'): boolean =>
    !isSolid(nx, ny, _z) || !coversSide(nx, ny, _z, facing, insets?.get(key(_x, _y, _z)), thin?.get(key(_x, _y, _z)))

  // Faces are sorted into one builder per finish, so a chunk yields a handful of
  // parts (one per material) instead of one part repainted per face. A dense
  // array indexed by finish keeps the per-face selection off the string Map.
  const builders: Array<VecBuilder | null> = []
  const wallBuilders: Array<VecBuilder | null> = []
  let curWall = false
  const builderForIndex = (i: number): VecBuilder => {
    const list = curWall ? wallBuilders : builders
    let b = list[i]
    if (!b) {
      b = { pos: [], nor: [], col: [], uv: [], idx: [] }
      list[i] = b
    }
    return b
  }

  // The cells to visit. A caller that already knows which cells this chunk holds
  // (a storey's band, grouped by chunk) passes them and the volume is never walked;
  // otherwise the whole chunk box is visited. `emit`, when given, still filters.
  const visits = cells ?? volumeCells(cx, cy, cz, zEnd)

  // Resolve the spatial index for oriented `plan` cells. When the caller passed
  // `null`, the station has zero oriented cells and we stay on the O(1) voxel path.
  const plans: PlanIndex | undefined = planIndex === null
    ? undefined
    : planIndex ?? (cells && cells.some((c) => c.plan !== undefined)
      ? buildPlanIndex(cells.map((c) => ({ ...c, fill: 'solid' as const })))
      : undefined)

  const UNIT_PLAN = [0, 0, 1, 0, 1, 1, 0, 1] as const

  const shapePolysAt = (px: number, py: number, pz: number, cellPlan?: readonly number[], cellPatches?: readonly (readonly number[])[], cellTags?: readonly string[]): PlanPolygon[] => {
    const k = key(px, py, pz)
    if (cellPatches) return cellPatches.filter(p => p.length >= 6).map(p => absolutePolygon({ x: px, y: py }, p))
    const shape = thin?.get(k) ?? (cellTags?.length ? shapeOf({ tags: cellTags as string[] }) : null)
    const inset = !cellPlan && !shape ? insets?.get(k) : undefined
    if (inset) {
      return [[[px + inset.x0, py + inset.y0], [px + inset.x1, py + inset.y0], [px + inset.x1, py + inset.y1], [px + inset.x0, py + inset.y1]]]
    }
    const base = cellPlan ?? UNIT_PLAN
    if (shape && !(shape.kind === 'triangle' && shape.triangle !== 'plan')) {
      return shapeFootprints(base, shape).map(p => absolutePolygon({ x: px, y: py }, p))
    }
    return [absolutePolygon({ x: px, y: py }, base)]
  }

  const verticalOccludes = (nx: number, ny: number, nz: number, isOver: boolean): boolean => {
    const nk = key(nx, ny, nz)
    if (nonOccluding?.has(nk)) return false
    if (isOver) {
      const present = cover !== undefined
        ? (cover.has(nk) || (fill !== undefined && fill.has(nk)))
        : (draws(nx, ny, nz) && (emit === undefined || emit.has(nk)))
      if (!present) return false
    } else if (!draws(nx, ny, nz)) {
      return false
    }
    const s = thin?.get(nk)
    if (s?.kind === 'triangle' && s.triangle !== 'plan') {
      return isOver ? s.triangle === 'upper' : s.triangle === 'lower'
    }
    return true
  }

  const gatherPolysInBox = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    nz: number,
    mode: 'side' | 'top' | 'bottom',
    selfKey?: number,
  ): PlanPolygon[] | undefined => {
    let out: PlanPolygon[] | undefined
    if (plans && plans.hasPlansOnLevel(nz)) {
      const bx0p = Math.floor(x0 - 0.05), bx1p = Math.floor(x1 + 0.05)
      const by0p = Math.floor(y0 - 0.05), by1p = Math.floor(y1 + 0.05)
      let hasAnyPlan = false
      for (let bx = bx0p; bx <= bx1p && !hasAnyPlan; bx++) {
        for (let by = by0p; by <= by1p; by++) {
          if (plans.hasPlanNear(bx, by, nz)) { hasAnyPlan = true; break }
        }
      }
      if (hasAnyPlan) {
        for (const e of plans.entriesInBox(x0, y0, x1, y1, nz)) {
          if (mode === 'side') {
            if (!isSolid(e.cell.x, e.cell.y, nz) || slope?.has(e.key)) continue
            const s = thin?.get(e.key) ?? (e.cell.tags?.length ? shapeOf(e.cell) : null)
            if (s?.kind === 'triangle' && s.triangle !== 'plan') continue
            const polys = thin?.has(e.key)
              ? shapePolysAt(e.cell.x, e.cell.y, nz, e.cell.plan, e.cell.patches, e.cell.tags)
              : e.polys
            out ??= []
            for (const poly of polys) out.push(poly)
          } else {
            if (!verticalOccludes(e.cell.x, e.cell.y, nz, mode === 'top')) continue
            const polys = thin?.has(e.key)
              ? shapePolysAt(e.cell.x, e.cell.y, nz, e.cell.plan, e.cell.patches, e.cell.tags)
              : e.polys
            out ??= []
            for (const poly of polys) out.push(poly)
          }
        }
      }
    }
    const bx0 = Math.floor(x0 - 0.05), bx1 = Math.floor(x1 + 0.05)
    const by0 = Math.floor(y0 - 0.05), by1 = Math.floor(y1 + 0.05)
    for (let bx = bx0; bx <= bx1; bx++) {
      for (let by = by0; by <= by1; by++) {
        const bk = key(bx, by, nz)
        if (mode === 'side' && bk === selfKey) continue
        if (mode === 'side') {
          if (!isSolid(bx, by, nz) || slope?.has(bk)) continue
          if (plans?.planByKey.has(bk)) continue
          const s = thin?.get(bk)
          if (s?.kind === 'triangle' && s.triangle !== 'plan') continue
        } else {
          if (!verticalOccludes(bx, by, nz, mode === 'top')) continue
          if (plans?.planByKey.has(bk)) continue
        }
        out ??= []
        for (const poly of shapePolysAt(bx, by, nz)) out.push(poly)
      }
    }
    return out
  }

  const solidAtWorld = (wx: number, wy: number, wz: number): boolean => {
    const bx = Math.floor(wx), by = Math.floor(wy)
    const bk = key(bx, by, wz)
    if (plans && plans.hasPlansOnLevel(wz)) {
      const list = plans.buckets.get(bk)
      if (list) {
        for (let i = 0; i < list.length; i++) {
          const e = list[i]
          if (!isSolid(e.cell.x, e.cell.y, wz)) continue
          if (wx < e.x0 - 1e-6 || wx > e.x1 + 1e-6 || wy < e.y0 - 1e-6 || wy > e.y1 + 1e-6) continue
          for (let p = 0; p < e.polys.length; p++) if (pointInPolygon(wx, wy, e.polys[p])) return true
        }
      }
      if (!isSolid(bx, by, wz)) return false
      return !plans.planByKey.has(bk)
    }
    return isSolid(bx, by, wz)
  }

  const planTopAo = (cxm: number, cym: number, z: number, cos: number, sin: number): number => {
    let occl = 0
    for (let dz = 1; dz <= 2; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue
          if (solidAtWorld(cxm + dx * cos - dy * sin, cym + dx * sin + dy * cos, z + dz)) occl++
        }
      }
    }
    return Math.max(0.45, 1 - 0.06 * occl)
  }

  const planWallAo = (mx: number, my: number, z: number, nx: number, ny: number): number => {
    let occl = 0
    const ox = mx + nx * 0.5, oy = my + ny * 0.5
    const tx = -ny, ty = nx
    for (let dz = -1; dz <= 1; dz++) {
      for (let t = -1; t <= 1; t++) {
        if (t === 0 && dz === 0) continue
        if (solidAtWorld(ox + tx * t, oy + ty * t, z + dz)) occl++
      }
    }
    return Math.max(0.4, 1 - 0.09 * occl)
  }

  const sameCellShape = (a: CellShape | null | undefined, b: CellShape | null | undefined): boolean => {
    if (a === b) return true
    if (!a || !b || a.kind !== b.kind) return false
    if (a.kind === 'cuts' && b.kind === 'cuts') return a.mask === b.mask
    if (a.kind === 'center-half' && b.kind === 'center-half') return a.axis === b.axis
    if (a.kind === 'center-corner') return true
    if (a.kind === 'triangle' && b.kind === 'triangle') return a.triangle === b.triangle && a.side === b.side
    if ((a.kind === 'half' && b.kind === 'half') || (a.kind === 'corner' && b.kind === 'corner')) return a.side === b.side
    return false
  }

  const emitPlanCell = (tile: PlanCell, usePlanAxis: boolean): void => {
    const x = tile.x, y = tile.y, z = tile.z
    const k = key(x, y, z)
    const p = tile.plan!
    const ownShape = tile.defaultFinish ? null : (thin?.get(k) ?? (tile.tags?.length ? shapeOf(tile as Cell) : null))

    const sameFootprintVertical = (nz: number, isOver: boolean): boolean => {
      if (!verticalOccludes(x, y, nz, isOver)) return false
      const nk = key(x, y, nz)
      const other = plans?.planByKey.get(nk)
      if (other) {
        if (thin?.has(nk) || thin?.has(k)) {
          const os = thin?.get(nk) ?? (other.tags?.length ? shapeOf(other) : null)
          if (os?.kind === 'triangle' && os.triangle !== 'plan') return isOver ? os.triangle === 'upper' : os.triangle === 'lower'
          if (!sameCellShape(os, ownShape)) return false
        }
        return sameCellFootprint(tile as Cell, other)
      }
      if (usePlanAxis) return false
      // Both 0° cells without plans at same (x, y)
      const os = thin?.get(nk)
      if (!os && !ownShape && !insets?.has(nk) && !insets?.has(k)) return true
      return false
    }

    const cut = !tile.defaultFinish && !tile.patches ? slope?.get(k) : undefined
    const topAll = sameFootprintVertical(z + 1, true)
    const bottomAll = sameFootprintVertical(z - 1, false)
    // 4-neighbor same-axis interior occlusion fast path: when all 4 same-axis
    // neighbors are full unpatched solid plan cells at the same axis, all 4
    // vertical side edges are 100% occluded without polygon/interval clipping.
    let skipSides = false
    if (usePlanAxis && !previewBoundary && !tile.patches && !ownShape && cut === undefined && plans) {
      const axisDeg = tile.axis ?? 0
      skipSides = true
      const ux = p[2] - p[0], uy = p[3] - p[1]
      const vx = p[6] - p[0], vy = p[7] - p[1]
      const ox = x + p[0], oy = y + p[1]
      const dirs: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]]
      for (let d = 0; d < 4; d++) {
        const du = dirs[d][0], dv = dirs[d][1]
        const [nx, ny] = axisStep(x, y, z, axisDeg, du, dv)
        const nk = key(nx, ny, z)
        if (!isSolid(nx, ny, z) || slope?.has(nk)) { skipSides = false; break }
        const nb = plans.planByKey.get(nk)
        if (!nb || !nb.plan || (nb.axis ?? 0) !== axisDeg || nb.patches || thin?.has(nk) || (nb.tags?.length && shapeOf(nb))) {
          skipSides = false; break
        }
        // Verify world adjacency so shifted presentation copies (exploded trays)
        // never misidentify a sheared address after tray translation.
        if (Math.abs((nx + nb.plan[0]) - (ox + du * ux + dv * vx)) > 1e-4 ||
            Math.abs((ny + nb.plan[1]) - (oy + du * uy + dv * vy)) > 1e-4) {
          skipSides = false; break
        }
      }
    }
    if (topAll && bottomAll && skipSides) return

    const finish = tile.defaultFinish ? undefined : finishes.get(k)
    const angle = Math.atan2(p[3] - p[1], p[2] - p[0])
    const cos = Math.cos(angle), sin = Math.sin(angle)
    const selfPolys = shapePolysAt(x, y, z, p, tile.patches, tile.tags)
    if (selfPolys.length === 0) return

    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    let sx = 0, sy = 0, sCount = 0
    for (const poly of selfPolys) {
      const [px0, py0, px1, py1] = polygonBounds(poly)
      if (px0 < x0) x0 = px0
      if (py0 < y0) y0 = py0
      if (px1 > x1) x1 = px1
      if (py1 > y1) y1 = py1
      for (const pt of poly) { sx += pt[0]; sy += pt[1]; sCount++ }
    }
    const centerX = sCount > 0 ? sx / sCount : x + 0.5
    const centerY = sCount > 0 ? sy / sCount : y + 0.5

    let clipTop: PlanPolygon[] | 'all' | undefined = topAll
      ? 'all'
      : gatherPolysInBox(x0, y0, x1, y1, z + 1, 'top')
    let clipBottom: PlanPolygon[] | 'all' | undefined = bottomAll
      ? 'all'
      : gatherPolysInBox(x0, y0, x1, y1, z - 1, 'bottom')
    if (!usePlanAxis && z === GROUND_Z && groundFaces?.field && !ownShape && cut === undefined && !insets?.has(k)) {
      const topLayer = groundFaces.field.top
      if (clipTop !== 'all' && topLayer?.hasTileNear(x, y)) {
        const gfTiles = topLayer.tilesInBox(x0, y0, x1, y1)
        if (gfTiles.length > 0) {
          clipTop ??= []
          for (let gi = 0; gi < gfTiles.length; gi++) {
            const gPolys = gfTiles[gi]!.polys
            for (let pi = 0; pi < gPolys.length; pi++) clipTop.push(gPolys[pi]!)
          }
        }
      }
      const botLayer = groundFaces.field.bottom
      if (clipBottom !== 'all' && botLayer?.hasTileNear(x, y)) {
        const gfTiles = botLayer.tilesInBox(x0, y0, x1, y1)
        if (gfTiles.length > 0) {
          clipBottom ??= []
          for (let gi = 0; gi < gfTiles.length; gi++) {
            const gPolys = gfTiles[gi]!.polys
            for (let pi = 0; pi < gPolys.length; pi++) clipBottom.push(gPolys[pi]!)
          }
        }
      }
    }
    const sideOccluders = previewBoundary || skipSides
      ? undefined
      : gatherPolysInBox(x0, y0, x1, y1, z, 'side', usePlanAxis ? undefined : k)

    let cachedTopAo: number | undefined
    const emitTri = (
      face: Face,
      a: [number, number, number],
      b: [number, number, number],
      c: [number, number, number],
      normal: [number, number, number],
      step: [number, number, number],
    ): void => {
      const batch = builderForIndex(finishIdx(finish?.[face] ?? DEFAULT_FINISH[face]))
      if (usePlanAxis) {
        const hits = batch.tileHits ??= new Map<number, TileHit>()
        hits.set(batch.idx.length / 3, { cell: [x, y, z], normal: step })
      }
      const horizontal = Math.abs(normal[2]) >= 0.5
      const tx = horizontal ? cos : -normal[1]
      const ty = horizontal ? sin : normal[0]
      if (usePlanAxis) {
        const axis = batch.finishAxis ??= []
        while (axis.length < batch.uv.length) axis.push(0)
        axis.push(tx, ty, tx, ty, tx, ty)
      }
      const uv = [a, b, c].map(([u, v, h]): [number, number] => {
        if (!usePlanAxis) {
          if (horizontal) return [u - x, v - y]
          const horiz = Math.abs(normal[0]) >= Math.abs(normal[1]) ? v - y : u - x
          return [horiz, h - z]
        }
        if (!tile.planUv) return [u * tx + v * ty, horizontal ? v * cos - u * sin : h]
        const [i, j] = tile.planUv
        const du = u - x - p[0], dv = v - y - p[1]
        const along = i + du * cos + dv * sin, across = j + dv * cos - du * sin
        if (horizontal) return [along, across]
        return [along * (tx * cos + ty * sin) + across * (ty * cos - tx * sin), h]
      })
      let ao: number
      if (face === 'top' || normal[2] > 0.5) {
        cachedTopAo ??= planTopAo(centerX, centerY, z, cos, sin)
        ao = cachedTopAo
      } else if (face === 'bottom' && normal[2] < -0.9) {
        ao = 0.6
      } else {
        const mx = (a[0] + b[0] + c[0]) / 3
        const my = (a[1] + b[1] + c[1]) / 3
        const nLen = Math.hypot(normal[0], normal[1]) || 1
        ao = planWallAo(mx, my, z, normal[0] / nLen, normal[1] / nLen)
      }
      pushTri(batch, a, b, c, normal, ao, uv)
    }

    if (ownShape?.kind === 'triangle' && ownShape.triangle !== 'plan') {
      const axisDeg = tile.axis ?? 0
      const sameWedgeAt = (du: number, dv: number): boolean => {
        const [u, v] = axisDeg ? axisAddress(axisDeg, [x, y, z], true) : [x, y, z]
        const [nx, ny] = axisDeg ? axisAddress(axisDeg, [u + du, v + dv, z]) : [x + du, y + dv, z]
        const nk = key(nx, ny, z)
        if (!isSolid(nx, ny, z)) return false
        const other = plans?.planByKey.get(nk)
        const ns = thin?.get(nk) ?? (other?.tags?.length ? shapeOf(other) : null)
        return ns?.kind === 'triangle' && ns.triangle === ownShape.triangle && ns.side === ownShape.side &&
          ((other?.axis ?? 0) === axisDeg)
      }
      const alongX = ownShape.side === 'n' || ownShape.side === 's'
      const hideEnd0 = alongX ? sameWedgeAt(-1, 0) : sameWedgeAt(0, -1)
      const hideEnd1 = alongX ? sameWedgeAt(1, 0) : sameWedgeAt(0, 1)
      planWedgeFaces(tile, ownShape.triangle, ownShape.side, emitTri, undefined, {
        clipBase: ownShape.triangle === 'upper' ? clipBottom : clipTop,
        sideOccluders,
        hideEnd0,
        hideEnd1,
      })
      return
    }

    if (cut !== undefined) {
      const axisDeg = tile.axis ?? 0
      const unitSquare = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
      const localNeighbours = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).flatMap(([dx, dy]) => {
        const [nx, ny] = axisStep(x, y, z, axisDeg, dx, dy)
        if (!isSolid(nx, ny, z)) return []
        const neighbour = slope?.get(key(nx, ny, z))
        if (!neighbour) return []
        const patches = (neighbour.patches ?? [{ ...neighbour, x0: 0, x1: 1, y0: 0, y1: 1 }]).map(pp => ({ ...pp,
          lo: pp.lo - (pp.hi - pp.lo) * (pp.axis === 'x' ? dx : dy),
          hi: pp.hi - (pp.hi - pp.lo) * (pp.axis === 'x' ? dx : dy),
          x0: pp.x0 + dx, x1: pp.x1 + dx, y0: pp.y0 + dy, y1: pp.y1 + dy,
        }))
        return [{ ...neighbour, patches }]
      })
      const regions = rampSurfaceRegions(unitSquare, cut, localNeighbours)
      const worldXY = (u: number, v: number): [number, number] => {
        const [px, py] = mapPlanPoint(p, u, v)
        return [x + px, y + py]
      }
      const faceForLocalNormal = (lnx: number, lny: number): Face =>
        Math.abs(lnx) >= Math.abs(lny) ? (lnx >= 0 ? 'e' : 'w') : (lny >= 0 ? 'n' : 's')
      for (const region of regions) {
        const poly = region.polygon
        const height = region.height
        const cxm = poly.reduce((v, pt) => v + pt.x, 0) / poly.length
        const cym = poly.reduce((v, pt) => v + pt.y, 0) / poly.length
        const hMid = height(cxm, cym)
        if (hMid <= 1e-9) continue
        const [wcx, wcy] = worldXY(cxm, cym)
        const gx = height(cxm + 1e-5, cym) - height(cxm - 1e-5, cym)
        const gy = height(cxm, cym + 1e-5) - height(cxm, cym - 1e-5)
        const wgx = gx * cos - gy * sin
        const wgy = gx * sin + gy * cos
        const norm = Math.hypot(wgx, wgy, 2e-5)
        const topNormal: [number, number, number] = [-wgx / norm, -wgy / norm, 2e-5 / norm]
        for (let i = 0; i < poly.length; i++) {
          const pa = poly[i], pb = poly[(i + 1) % poly.length]
          const ha = height(pa.x, pa.y), hb = height(pb.x, pb.y)
          const [wax, way] = worldXY(pa.x, pa.y)
          const [wbx, wby] = worldXY(pb.x, pb.y)
          if (clipTop !== 'all' || hMid < 1 - 1e-9) {
            emitTri('top', [wcx, wcy, z + hMid], [wax, way, z + ha], [wbx, wby, z + hb], topNormal, [0, 0, 1])
          }
          if (clipBottom !== 'all') {
            emitTri('bottom', [wcx, wcy, z], [wbx, wby, z], [wax, way, z], [0, 0, -1], [0, 0, -1])
          }
          const edx = pb.x - pa.x, edy = pb.y - pa.y, elen = Math.hypot(edx, edy)
          if (elen < 1e-9) continue
          const lnx = edy / elen, lny = -edx / elen
          const mx = (pa.x + pb.x) / 2, my = (pa.y + pb.y) / 2
          const onEdge = mx < 1e-8 || mx > 1 - 1e-8 || my < 1e-8 || my > 1 - 1e-8
          let outsideH = 0
          if (onEdge) {
            const sdx = Math.round(lnx), sdy = Math.round(lny)
            const [nx, ny] = axisStep(x, y, z, axisDeg, sdx, sdy)
            if (isSolid(nx, ny, z)) {
              const other = slope?.get(key(nx, ny, z))
              outsideH = other ? rampSurfaceHeight(other, mx - sdx, my - sdy) : 1
            }
          } else {
            outsideH = rampSurfaceHeight(cut, mx + lnx * 1e-7, my + lny * 1e-7)
          }
          if (height(mx, my) <= outsideH + 1e-8) continue
          const wnx = lnx * cos - lny * sin
          const wny = lnx * sin + lny * cos
          const sideFace = faceForLocalNormal(lnx, lny)
          const step: [number, number, number] = [Math.round(wnx), Math.round(wny), 0]
          const loA = Math.min(ha, outsideH), loB = Math.min(hb, outsideH)
          if (ha > loA + 1e-8 || hb > loB + 1e-8) {
            emitTri(sideFace, [wax, way, z + loA], [wbx, wby, z + loB], [wbx, wby, z + hb], [wnx, wny, 0], step)
            emitTri(sideFace, [wax, way, z + loA], [wbx, wby, z + hb], [wax, way, z + ha], [wnx, wny, 0], step)
          }
        }
      }
      return
    }

    planFaces(tile, emitTri, undefined, previewBoundary, {
      shape: ownShape,
      clipTop,
      clipBottom,
      sideOccluders,
      skipSides,
      worldPolys: selfPolys,
    })
  }

  for (const cell of visits) {
    const x = cell.x
    const y = cell.y
    const z = cell.z
    const tile = cell as PlanCell
    if (!tile.defaultFinish) {
      if (!draws(x, y, z)) continue
      if (skip !== undefined && skip.has(key(x, y, z))) continue
      if (emit !== undefined && !emit.has(key(x, y, z))) continue
    }
    curWall = wallCells?.has(key(x, y, z)) === true
    if (tile.plan) {
      emitPlanCell(tile, !tile.defaultFinish)
      continue
    }
    // When a legacy 0° cell meets an oriented `plan` cell horizontally or
    // vertically — or sits at z = 0 where derived oriented top/bottom ground
    // faces partition its cap — route it through exact polygon subtraction /
    // interval culling so joins never leave gaps, holes, or z-fighting.
    const k0 = key(x, y, z)
    const ownShape0 = thin?.get(k0)
    const hasGroundFaceClip = z === GROUND_Z && !!groundFaces?.field && !ownShape0 && !insets?.has(k0) &&
      (groundFaces.field.bottom?.hasTileNear(x, y) === true || groundFaces.field.top?.hasTileNear(x, y) === true)
    if (
      !slope?.has(k0) &&
      !(ownShape0?.kind === 'triangle' && ownShape0.triangle !== 'plan') &&
      (hasGroundFaceClip || (plans && (plans.hasPlanNear(x, y, z) || plans.hasPlanNear(x, y, z + 1) || plans.hasPlanNear(x, y, z - 1))))
    ) {
      const inset = insets?.get(k0)
      const planQuad: NonNullable<Cell['plan']> = inset
        ? [inset.x0, inset.y0, inset.x1, inset.y0, inset.x1, inset.y1, inset.x0, inset.y1]
        : [0, 0, 1, 0, 1, 1, 0, 1]
      emitPlanCell({ x, y, z, plan: planQuad, tags: tile.tags }, false)
      continue
    }
    // A cell is open above unless a cover stands on it. Which set answers that
    // depends on the pass: the storey pass culls only against a cover drawn in
    // the same pass (`emit`), so a solo storey keeps the caps a hidden storey
    // stands over — otherwise whether a cap survives depends on how deep its
    // column goes rather than on anything on screen, and two neighbouring columns
    // come out different. The plate pass instead culls against the whole station
    // (`cover`), so it never draws a cap the storey pass culls. Only a real block
    // ever culls a face on a *side*.
    const above = key(x, y, z + 1)
    let up = nonOccluding?.has(above) === true || (cover !== undefined
      ? !(cover.has(above) || (fill !== undefined && fill.has(above)))
      : !(draws(x, y, z + 1) && (emit === undefined || emit.has(above))))
    let down = !standsOn(x, y, z)
    // A wedge's slope leaves the square above/below it half open: a block under
    // an 上 wedge's tip (or over a 下 one's) still shows its cap there. Only a
    // wedge whose flat base faces the cell covers it — 上 below, 下 above.
    const ownShape = ownShape0
    const shapeCoversVertical = (coverShape: CellShape | undefined, baseShape: CellShape | undefined, isOver: boolean): boolean => {
      if (coverShape === undefined) return true
      if (coverShape.kind === 'cuts') return false
      if (coverShape.kind === 'corner') return baseShape?.kind === 'corner' && baseShape.side === coverShape.side
      if (coverShape.kind === 'half') return baseShape?.kind === 'half' && baseShape.side === coverShape.side
      if (coverShape.kind === 'center-corner') return baseShape?.kind === 'center-corner'
      if (coverShape.kind === 'center-half') {
        return baseShape?.kind === 'center-corner' || (baseShape?.kind === 'center-half' && baseShape.axis === coverShape.axis)
      }
      const samePlan = coverShape.triangle === 'plan' && baseShape?.kind === 'triangle' && baseShape.triangle === 'plan' && coverShape.side === baseShape.side
      return (isOver ? coverShape.triangle === 'upper' : coverShape.triangle === 'lower') || samePlan
    }
    if (!up && !shapeCoversVertical(thin?.get(above), ownShape, true)) up = true
    if (!down && !shapeCoversVertical(thin?.get(key(x, y, z - 1)), ownShape, false)) down = true
    // Sides cull only against a covering block (`coversSide`): a full block, or
    // a wedge whose full-height face is the interface. A wedge's thin edge or
    // triangular end leaves the neighbour's side exposed.
    let E = sideOpen(x, y, z, x + 1, y, 'w')
    let W = sideOpen(x, y, z, x - 1, y, 'e')
    let N = sideOpen(x, y, z, x, y + 1, 's')
    let S = sideOpen(x, y, z, x, y - 1, 'n')
    if (ownShape?.kind === 'center-half') {
      if (ownShape.axis === 'x') { N = true; S = true }
      else { E = true; W = true }
    } else if (ownShape?.kind === 'center-corner') {
      E = true; W = true; N = true; S = true
    }
    if (!up && !down && !E && !W && !N && !S && !slope?.has(key(x, y, z))) continue

    const k = key(x, y, z)
    const filled = fill !== undefined && fill.has(k)
    /**
     * A block a run takes its volume out of ends on the run's **underside** instead of
     * on the 1 m line: a plane sloping along one horizontal axis, in cell-local units,
     * so a block under a 楼梯 / 扶梯 fills the space under the slope and stops at the
     * truss. `undefined` is the ordinary full-height block, meshed exactly as it always
     * was — and it is the common case, so the cut costs it nothing but the map miss.
     */
    const cut = slope?.get(k)
    /**
     * The ground a truss hangs into, drawn as the **run's own body** instead of as a
     * block of the cell: the cut carries the body's half-width (`slope`), so an
     * escalator's filling is its truss box, in the run's steel, meeting the truss flush.
     */
    const truss = filled && cut !== undefined && cut.half !== undefined
    // A filling cell the station holds nothing in wears the finish of the block it
    // stands on — the ground carried up to the truss — unless it is that truss box,
    // which wears the run's own steel so the escalator reads as one body.
    const fin = truss ? TRUSS_FACES : finishes.get(k) ?? (filled ? finishes.get(key(x, y, z - 1)) : undefined)
    /**
     * The **cap**: the surface a run left behind, the plane its cut shaves to. It belongs to
     * the run as much as to the ground — a 楼梯 painted with the 材质 brush paints the ground
     * under it with it (`SlopeCut.finish`) — so a block that carries no top finish of its own
     * takes the run's. A face the player painted themselves always wins.
     */
    const topI = fin?.top !== undefined ? finishIdx(fin.top) : cut?.finish !== undefined ? finishIdx(cut.finish) : DEFAULT_TOP_I
    const bottomI = fin?.bottom !== undefined ? finishIdx(fin.bottom) : DEFAULT_BOTTOM_I
    const sideI: Record<'e' | 'w' | 'n' | 's', number> = fin
      ? {
          e: finishIdx(fin.e ?? DEFAULT_FINISH.e),
          w: finishIdx(fin.w ?? DEFAULT_FINISH.w),
          n: finishIdx(fin.n ?? DEFAULT_FINISH.n),
          s: finishIdx(fin.s ?? DEFAULT_FINISH.s),
        }
      : DEFAULT_SIDE_I

    // A 半墙 cell meshes as the half of the block its panel hugs; every other
    // solid cell is a full block. The faces keep their own finishes either way, so
    // painting a 半墙 is painting a wall — one face per surface, both sides of it.
    // A **三角** is not a cross-section at all: its cell is cut in *elevation*, so it
    // meshes as a wedge with its own five faces (`pushWedge`) rather than as a profile
    // extruded up the cell. It is a sawn block — the 45° plane is the piece — and none of
    // the profile machinery below applies to it, so it is done with its cell here.
    const thinShape = thin?.get(k)
    if (isTriangleShape(thinShape)) {
      // A ridge-locked run joins end to end with no face between its wedges:
      // the two triangular ends are the same triangle, so drawing both would
      // z-fight. `sideOpen` above leaves them open (a wedge never fully covers
      // its ridge neighbour), so close the continuing run again here. Ends
      // meeting anything else — a full block, a different wedge — stay open,
      // which is what keeps the connection surface drawn.
      const sameAt = (nx: number, ny: number): boolean => {
        const s = thin?.get(key(nx, ny, z))
        return s?.kind === 'triangle' && s.triangle === thinShape.triangle && s.side === thinShape.side
      }
      if (thinShape.triangle !== 'plan' && (thinShape.side === 'e' || thinShape.side === 'w')) {
        if (sameAt(x, y + 1)) N = false
        if (sameAt(x, y - 1)) S = false
      } else if (thinShape.triangle !== 'plan') {
        if (sameAt(x + 1, y)) E = false
        if (sameAt(x - 1, y)) W = false
      }
      pushWedge(builderForIndex, isSolid, x, y, z, { e: E, w: W, n: N, s: S, up, down }, thinShape.triangle, thinShape.side, {
        top: topI,
        bottom: bottomI,
        side: sideI,
      })
      continue
    }
    /**
     * The cross-sections this cell draws. A whole block, a 半墙 and a 薄墙角 are one
     * profile. A compound cut (`cuts`) is the union of whole quarter-rows, and each
     * row is a rectangle the same profile builder already knows: the shared edge
     * between two rows lies inside the union, so drawing both of their profiles is
     * exact — the faces they share are hidden inside the piece.
     */
    const sections = sectionScratch
    sections.length = 0
    if (filled && cut !== undefined && cut.half !== undefined) {
      sections.push(buildTrussProfile(cut.axis, cut.half))
    } else if (thinShape?.kind === 'corner') {
      const east = thinShape.side === 'e' || thinShape.side === 's'
      const north = thinShape.side === 'n' || thinShape.side === 'e'
      sections.push(buildProfile({ e: E, w: W, n: N, s: S }, { x0: east ? 0.5 : 0, x1: east ? 1 : 0.5, y0: north ? 0.5 : 0, y1: north ? 1 : 0.5 }))
    } else if (thinShape?.kind === 'center-half') {
      const rect = thinShape.axis === 'x' ? { x0: 0, x1: 1, y0: 0.25, y1: 0.75 } : { x0: 0.25, x1: 0.75, y0: 0, y1: 1 }
      sections.push(buildProfile({ e: E, w: W, n: N, s: S }, rect))
    } else if (thinShape?.kind === 'center-corner') {
      sections.push(buildProfile({ e: E, w: W, n: N, s: S }, { x0: 0.25, x1: 0.75, y0: 0.25, y1: 0.75 }))
    } else if (isHalfWallShape(thinShape)) {
      sections.push(buildThinProfile(thinShape.side, E, W, N, S))
    } else if (thinShape?.kind === 'cuts') {
      for (const rect of shapeRectangles(thinShape)) sections.push(buildProfile({ e: E, w: W, n: N, s: S }, rect))
    } else {
      sections.push(buildProfile({ e: E, w: W, n: N, s: S }, insets?.get(k)))
    }

    const nearSlope = cut !== undefined || slope?.has(key(x + 1, y, z)) || slope?.has(key(x - 1, y, z)) || slope?.has(key(x, y + 1, z)) || slope?.has(key(x, y - 1, z))
    const neighbours = (nearSlope ? ([[1, 0, 'w'], [-1, 0, 'e'], [0, 1, 's'], [0, -1, 'n']] as const) : []).flatMap(([dx, dy, facing]) => {
      if (!isSolid(x + dx, y + dy, z)) return []
      const neighbour = slope?.get(key(x + dx, y + dy, z))
      if (!neighbour || !coversSide(x + dx, y + dy, z, facing, insets?.get(k), ownShape, true)) return []
      const patches = (neighbour.patches ?? [{ ...neighbour, x0: 0, x1: 1, y0: 0, y1: 1 }]).map(p => ({ ...p,
        lo: p.lo - (p.hi - p.lo) * (p.axis === 'x' ? dx : dy),
        hi: p.hi - (p.hi - p.lo) * (p.axis === 'x' ? dx : dy),
        x0: p.x0 + dx, x1: p.x1 + dx, y0: p.y0 + dy, y1: p.y1 + dy,
      }))
      return [{ ...neighbour, patches }]
    })
    if (cut !== undefined || neighbours.length > 0) {
      const topAo=topAoAt(isSolid,x,y,z)
      const surface: SlopeCut = cut ?? { axis: 'x', lo: 1, hi: 1, patches: [] }
      for (const built of sections) {
        const edges = built.edges
        const regions = rampSurfaceRegions(profileOutline(built), surface, neighbours)
        for (const region of regions) {
          const poly = region.polygon
          const height = region.height
          const cxm = poly.reduce((v, p) => v + p.x, 0) / poly.length
          const cym = poly.reduce((v, p) => v + p.y, 0) / poly.length
          if (height(cxm, cym) <= 1e-9) continue
          const gx = height(cxm + 1e-5, cym) - height(cxm - 1e-5, cym)
          const gy = height(cxm, cym + 1e-5) - height(cxm, cym - 1e-5)
          const norm = Math.hypot(gx, gy, 2e-5)
          const normal: [number, number, number] = [-gx / norm, -gy / norm, 2e-5 / norm]
          for (let i = 0; i < poly.length; i++) {
            const p = poly[i], q = poly[(i + 1) % poly.length]
            const hp = height(p.x, p.y), hq = height(q.x, q.y)
            // A cut exposes its cap even if the uncut cell above is solid.
            if (up || height(cxm, cym) < 1 - 1e-9) pushTri(builderForIndex(topI), [x + cxm, y + cym, z + height(cxm, cym)], [x + p.x, y + p.y, z + hp], [x + q.x, y + q.y, z + hq], normal, topAo, [[cxm, cym], [p.x, p.y], [q.x, q.y]])
            if (down) pushTri(builderForIndex(bottomI), [x + cxm, y + cym, z], [x + q.x, y + q.y, z], [x + p.x, y + p.y, z], [0, 0, -1], 0.6, [[cxm, cym], [q.x, q.y], [p.x, p.y]])
            const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy)
            if (len < 1e-9) continue
            // Profiles are counterclockwise; the right normal points outside.
            const nx = dy / len, ny = -dx / len
            const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2
            const cellBoundary = mx < 1e-8 || mx > 1 - 1e-8 || my < 1e-8 || my > 1 - 1e-8
            const profileEdge = edges.find(e => {
              const ex = e.to.x - e.from.x, ey = e.to.y - e.from.y
              return Math.abs(ex * (my - e.from.y) - ey * (mx - e.from.x)) < 1e-8 &&
                mx >= Math.min(e.from.x, e.to.x) - 1e-8 && mx <= Math.max(e.from.x, e.to.x) + 1e-8 &&
                my >= Math.min(e.from.y, e.to.y) - 1e-8 && my <= Math.max(e.from.y, e.to.y) + 1e-8
            })
            const external = profileEdge !== undefined
            if (external && !profileEdge.exposed) continue
            const otherHeight = (px: number, py: number): number => {
              if (!external) return rampSurfaceHeight(surface, px, py)
              if (!cellBoundary) return 0
              const dx = Math.round(nx), dy = Math.round(ny)
              if (!isSolid(x + dx, y + dy, z)) return 0
              const facing: 'e' | 'w' | 'n' | 's' = dx > 0 ? 'w' : dx < 0 ? 'e' : dy > 0 ? 's' : 'n'
              if (!coversSide(x + dx, y + dy, z, facing, insets?.get(k), ownShape, true)) return 0
              const other = slope?.get(key(x + dx, y + dy, z))
              return other ? rampSurfaceHeight(other, px - dx, py - dy) : 1
            }
            const outside = otherHeight(mx + nx * 1e-7, my + ny * 1e-7)
            if (height(mx, my) <= outside + 1e-8) continue
            const lp = otherHeight(p.x + nx * 1e-7 + dx * 1e-7, p.y + ny * 1e-7 + dy * 1e-7)
            const lq = otherHeight(q.x + nx * 1e-7 - dx * 1e-7, q.y + ny * 1e-7 - dy * 1e-7)
            pushQuad(builderForIndex(sideI[sideOf(nx, ny)]), [x + p.x, y + p.y, z + Math.min(hp, lp)], [x + q.x, y + q.y, z + Math.min(hq, lq)], [x + q.x, y + q.y, z + hq], [x + p.x, y + p.y, z + hp], [nx, ny, 0], [0.8, 0.8, 0.8, 0.8], 0, 0, len, Math.max(hp, hq))
          }
        }
      }
      continue
    }

    // Ordinary uncut cells keep the original profile and face culling path. A
    // compound cut walks its rows here: each row is an exact rectangle of the
    // union, and their shared edge is inside the piece.
    for (const built of sections) {
      const edges = built.edges
      const shape = profileOutline(built)
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i]
        if (!e.exposed) continue
        const p = shape[i], q = shape[(i + 1) % shape.length]
        const ao = wallAo(isSolid, x, y, z, e.nx, e.ny)
        pushQuad(builderForIndex(sideI[sideOf(e.nx, e.ny)]), [x + p.x, y + p.y, z], [x + q.x, y + q.y, z], [x + q.x, y + q.y, z + 1], [x + p.x, y + p.y, z + 1], [e.nx, e.ny, 0], [ao, ao, ao, ao], 0, 0, Math.hypot(q.x - p.x, q.y - p.y), 1)
      }
      const cxm = cxCenter(shape), cym = cyCenter(shape)
      // Every triangle in this cap uses the same cell-local AO value. The
      // sixteen neighbour votes must not be repeated for each fan triangle.
      const topAo=up?topAoAt(isSolid,x,y,z):0
      for (let i = 0; i < shape.length; i++) {
        const p = shape[i], q = shape[(i + 1) % shape.length]
        if (up) pushTri(builderForIndex(topI), [x + cxm, y + cym, z + 1], [x + p.x, y + p.y, z + 1], [x + q.x, y + q.y, z + 1], [0, 0, 1], topAo, [[cxm, cym], [p.x, p.y], [q.x, q.y]])
        if (down) pushTri(builderForIndex(bottomI), [x + cxm, y + cym, z], [x + q.x, y + q.y, z], [x + p.x, y + p.y, z], [0, 0, -1], 0.6, [[cxm, cym], [q.x, q.y], [p.x, p.y]])
      }
    }
  }

  // Emit derived oriented z = 0 ground face tiles assigned to this chunk.
  if (groundFaces?.tiles && groundFaces.tiles.length > 0) {
    curWall = false
    const legacyCellFinish = (gx: number, gy: number, face: 'top' | 'bottom'): FinishId | undefined =>
      finishes.get(key(gx, gy, GROUND_Z))?.[face]
    for (let ti = 0; ti < groundFaces.tiles.length; ti++) {
      const t = groundFaces.tiles[ti]!
      const isTop = t.face === 'top'
      const nz = isTop ? GROUND_Z + 1 : GROUND_Z - 1
      const occ = gatherPolysInBox(t.x0, t.y0, t.x1, t.y1, nz, t.face)
      const visiblePolys = occ && occ.length > 0 ? subtractPolygons(t.polys, occ) : t.polys
      if (visiblePolys.length === 0) continue
      const p = t.plan
      const angle = Math.atan2(p[3] - p[1], p[2] - p[0])
      const cos = Math.cos(angle), sin = Math.sin(angle)
      const finishId = resolveGroundFaceFinish(groundFaces.finishes, legacyCellFinish, t)
      const batch = builderForIndex(finishIdx(finishId))
      const hits = batch.tileHits ??= new Map<number, TileHit>()
      const faceZ = isTop ? GROUND_Z + 1 : GROUND_Z
      const normal: [number, number, number] = isTop ? [0, 0, 1] : [0, 0, -1]
      const ao = isTop ? planTopAo(t.cx, t.cy, GROUND_Z, cos, sin) : 0.6
      const hitRecord: TileHit = {
        cell: [Math.floor(t.cx), Math.floor(t.cy), GROUND_Z],
        normal,
        groundFace: { face: t.face, axis: t.axis, x: t.x, y: t.y },
      }
      const uvAt = (vx: number, vy: number): [number, number] => {
        if (!t.planUv) return [vx * cos + vy * sin, vy * cos - vx * sin]
        const [u0, v0] = t.planUv
        const du = vx - t.x - p[0], dv = vy - t.y - p[1]
        return [u0 + du * cos + dv * sin, v0 + dv * cos - du * sin]
      }
      for (let pi = 0; pi < visiblePolys.length; pi++) {
        const poly = visiblePolys[pi]!
        if (poly.length < 3) continue
        const p0: [number, number, number] = [poly[0]![0], poly[0]![1], faceZ]
        const uv0 = uvAt(p0[0], p0[1])
        for (let i = 1; i + 1 < poly.length; i++) {
          const p1: [number, number, number] = [poly[i]![0], poly[i]![1], faceZ]
          const p2: [number, number, number] = [poly[i + 1]![0], poly[i + 1]![1], faceZ]
          const uv1 = uvAt(p1[0], p1[1])
          const uv2 = uvAt(p2[0], p2[1])
          hits.set(batch.idx.length / 3, hitRecord)
          const axis = batch.finishAxis ??= []
          while (axis.length < batch.uv.length) axis.push(0)
          axis.push(cos, sin, cos, sin, cos, sin)
          if (isTop) pushTri(batch, p0, p1, p2, normal, ao, [uv0, uv1, uv2])
          else pushTri(batch, p0, p2, p1, normal, ao, [uv0, uv2, uv1])
        }
      }
    }
  }

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now()
  // Stock FINISH_LIST ids keep their order; a custom tint appends on first
  // sight, so parts still come out in a stable order for a given station.
  const parts: ChunkPart[] = []
  for (const [list, wall] of [[builders, false], [wallBuilders, true]] as const) for (let i = 0; i < list.length; i++) {
    const b = list[i]
    if (!b) continue
    const finish = FINISH_IDS[i]
    const { look } = finishDef(finish)
    if (b.finishAxis) while(b.finishAxis.length<b.uv.length) b.finishAxis.push(0)
    if (isAggregateLook(look) || isMarbleLook(look) || look === 'metal-strips') projectFinishUvs(b, cx, cy)
    parts.push({
      finish,
      positions: new Float32Array(b.pos),
      normals: new Float32Array(b.nor),
      colors: new Float32Array(b.col),
      uvs: new Float32Array(b.uv),
      ...(b.finishAxis ? {finishAxis:new Float32Array(b.finishAxis)} : {}),
      indices: new Uint32Array(b.idx),
      ...(b.tileHits ? {tileHits:b.tileHits} : {}),
      triangles: b.idx.length / 3,
      ...(wall ? { wall } : {}),
    })
  }
  let triangles = 0
  for (const p of parts) triangles += p.triangles
  return { parts, cx, cy, cz, triangles, ms: t1 - t0 }
}

/** Every cell in a chunk's box, for a caller with no cell list of its own. */
function volumeCells(cx: number, cy: number, cz: number, zEnd: number): Array<{ x: number; y: number; z: number }> {
  const out: Array<{ x: number; y: number; z: number }> = []
  for (let x = cx; x < cx + CHUNK; x++) {
    for (let y = cy; y < cy + CHUNK; y++) {
      for (let z = cz; z <= zEnd; z++) out.push({ x, y, z })
    }
  }
  return out
}

/** The side face a wall normal belongs to; arcs snap to their dominant axis. */
function sideOf(nx: number, ny: number): 'e' | 'w' | 'n' | 's' {
  if (Math.abs(nx) >= Math.abs(ny)) return nx >= 0 ? 'e' : 'w'
  return ny >= 0 ? 'n' : 's'
}

/**
 * The **area centroid** of a polygon, as the hub its top or bottom face fans from.
 *
 * A vertex mean is not good enough. A clipped cross-section has two vertices where the run's
 * plane entered the cell and one along each side it left by, so its vertices are nowhere near
 * evenly spread: on such a polygon the mean can fall *outside* it, and every triangle of the
 * fan then reaches across the cell and folds back on itself. The area centroid is always
 * inside a convex polygon, which is the whole requirement here.
 */
function cxCenter(pts: Pt[]): number {
  return centroid(pts).x
}

function cyCenter(pts: Pt[]): number {
  return centroid(pts).y
}

function centroid(pts: Pt[]): { x: number; y: number } {
  let a = 0
  let cx = 0
  let cy = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    const cross = p.x * q.y - q.x * p.y
    a += cross
    cx += (p.x + q.x) * cross
    cy += (p.y + q.y) * cross
  }
  // Degenerate (all points collinear): fall back to the mean, which is at least on the line.
  if (Math.abs(a) < 1e-12) {
    let sx = 0
    let sy = 0
    for (const p of pts) {
      sx += p.x
      sy += p.y
    }
    return { x: sx / pts.length, y: sy / pts.length }
  }
  return { x: cx / (3 * a), y: cy / (3 * a) }
}

/** Wall AO from the 8 cells in the wall's plane, one step out along the normal. */
function wallAo(isSolid: (x: number, y: number, z: number) => boolean, x: number, y: number, z: number, nx: number, ny: number): number {
  let occl = 0
  const ax = nx !== 0 ? x + nx : x
  const ay = ny !== 0 ? y + ny : y
  const along = nx !== 0 ? [0, 0] : [1, 0]
  for (let dz = -1; dz <= 1; dz++) {
    for (let t = -1; t <= 1; t++) {
      if (t === 0 && dz === 0) continue
      const px = ax + along[0] * t
      const py = ay + along[1] * t
      if (isSolid(px, py, z + dz)) occl++
    }
  }
  return Math.max(0.4, 1 - 0.09 * occl)
}

/** Top AO from solid cells one level up in the ring around the cell. */
function topAoAt(isSolid: (x: number, y: number, z: number) => boolean, x: number, y: number, z: number): number {
  let occl = 0
  for (let dz = 1; dz <= 2; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue
        if (isSolid(x + dx, y + dy, z + dz)) occl++
      }
    }
  }
  return Math.max(0.45, 1 - 0.06 * occl)
}
