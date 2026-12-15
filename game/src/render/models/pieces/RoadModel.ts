import * as THREE from 'three'
import { modelNeighbours } from '../../modelNeighbours.ts'
import { batchStaticParts } from '../../batchStaticModule.ts'
import { PieceBuilder, ownedMaterial } from '../PieceBuilder.ts'
import { roadLayout, roadPoint } from '../../../sim/roads.ts'
import type { Road } from '../../../sim/roads.ts'
import { getRoadNetwork, roadLaneSign } from '../../../sim/roadNetwork.ts'
import { planRoadDetails, ROAD_CURB_HEIGHT } from '../../../sim/roadDetails.ts'
import { TrafficLightModel } from './TrafficLightModel.ts'
import { StreetLampModel } from './StreetLampModel.ts'
import { outdoorSurfaceLift } from '../../../sim/placement.ts'
import { roadArrowMarking, roadWarningDiamondMarking } from './RoadArrowMarking.ts'
import {
  getRoadMaterialKit,
  ROAD_ASPHALT_TILE_METRES,
  ROAD_CONCRETE_TILE_METRES,
  ROAD_CURB_TILE_METRES,
  ROAD_PAINT_TILE_METRES,
} from './RoadSurfaceTextures.ts'

/** Lightweight indexed BufferGeometry builder for batched road layers (Z-up world space). */
class RoadMeshBuilder {
  private readonly pos: number[] = []
  private readonly norm: number[] = []
  private readonly uv: number[] = []
  private readonly idx: number[] = []

  get empty(): boolean { return this.idx.length === 0 }

  /** Upward-facing (+Z) rectangle centred at (cx, cy, z) with explicit world/local UVs. */
  topQuad(
    cx: number,
    cy: number,
    z: number,
    sx: number,
    sy: number,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
  ): void {
    const hx = sx / 2, hy = sy / 2
    const base = this.pos.length / 3
    this.pos.push(
      cx - hx, cy - hy, z,
      cx + hx, cy - hy, z,
      cx + hx, cy + hy, z,
      cx - hx, cy + hy, z,
    )
    this.norm.push(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1)
    this.uv.push(u0, v0, u1, v0, u1, v1, u0, v1)
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  /** Upward-facing (+Z) rectangle with 90°-rotated UVs (maps local V along +X for E-W roads). */
  topQuadRotated(cx: number, cy: number, z: number, sx: number, sy: number): void {
    const hx = sx / 2, hy = sy / 2
    const base = this.pos.length / 3
    this.pos.push(
      cx - hx, cy - hy, z,
      cx + hx, cy - hy, z,
      cx + hx, cy + hy, z,
      cx - hx, cy + hy, z,
    )
    this.norm.push(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1)
    this.uv.push(0, 0, 0, 1, 1, 1, 1, 0)
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  /** World-UV upward quad tiled at `tileMetres` per texture repeat. */
  worldTopQuad(cx: number, cy: number, z: number, sx: number, sy: number, tileMetres: number): void {
    const hx = sx / 2, hy = sy / 2
    this.topQuad(
      cx, cy, z, sx, sy,
      (cx - hx) / tileMetres, (cy - hy) / tileMetres,
      (cx + hx) / tileMetres, (cy + hy) / tileMetres,
    )
  }

  /**
   * Hollow rectangular perimeter frame around an inner `(innerSx × innerSy)` cutout.
   * Leaves the interior empty so seam borders never Z-fight against patches, collars,
   * or drain grates in WebGL's 24-bit forward-Z depth buffer.
   */
  worldTopFrame(
    cx: number,
    cy: number,
    z: number,
    innerSx: number,
    innerSy: number,
    border: number,
    tileMetres: number,
  ): void {
    if (border <= 1e-4) return
    const outerSx = innerSx + border * 2
    this.worldTopQuad(cx, cy - (innerSy + border) / 2, z, outerSx, border, tileMetres)
    this.worldTopQuad(cx, cy + (innerSy + border) / 2, z, outerSx, border, tileMetres)
    this.worldTopQuad(cx - (innerSx + border) / 2, cy, z, border, innerSy, tileMetres)
    this.worldTopQuad(cx + (innerSx + border) / 2, cy, z, border, innerSy, tileMetres)
  }

  /** Flat upward-facing (+Z) hollow circular annulus between `innerR` and `outerR`. */
  ring(cx: number, cy: number, z: number, innerR: number, outerR: number, segments = 18): void {
    if (outerR <= innerR + 1e-4) return
    const base = this.pos.length / 3
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2
      const ca = Math.cos(a), sa = Math.sin(a)
      this.pos.push(
        cx + ca * innerR, cy + sa * innerR, z,
        cx + ca * outerR, cy + sa * outerR, z,
      )
      this.norm.push(0, 0, 1, 0, 0, 1)
      this.uv.push(i / segments, 0, i / segments, 1)
    }
    for (let i = 0; i < segments; i++) {
      const k = base + i * 2
      this.idx.push(k, k + 1, k + 3, k, k + 3, k + 2)
    }
  }

  /** Arbitrary oriented upward-facing ribbon segment from (x0, y0) to (x1, y1) of width `w`. */
  ribbon(x0: number, y0: number, x1: number, y1: number, z: number, w: number, tileMetres = 1): void {
    const dx = x1 - x0, dy = y1 - y0
    const len = Math.hypot(dx, dy)
    if (len < 1e-4) return
    const nx = (-dy / len) * (w / 2)
    const ny = (dx / len) * (w / 2)
    const base = this.pos.length / 3
    this.pos.push(
      x0 - nx, y0 - ny, z,
      x1 - nx, y1 - ny, z,
      x1 + nx, y1 + ny, z,
      x0 + nx, y0 + ny, z,
    )
    this.norm.push(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1)
    this.uv.push(0, 0, len / tileMetres, 0, len / tileMetres, w / tileMetres, 0, w / tileMetres)
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  /** Axis-aligned 3D slab (closed box) with metric UVs on top and sides. */
  box(
    cx: number,
    cy: number,
    z0: number,
    z1: number,
    sx: number,
    sy: number,
    alongX: boolean,
    tileAlong: number,
    tileAcross = tileAlong,
  ): void {
    const x0 = cx - sx / 2, x1 = cx + sx / 2
    const y0 = cy - sy / 2, y1 = cy + sy / 2
    const uA0 = (alongX ? x0 : y0) / tileAlong
    const uA1 = (alongX ? x1 : y1) / tileAlong
    const vC0 = (alongX ? y0 : x0) / tileAcross
    const vC1 = (alongX ? y1 : x1) / tileAcross

    const quad = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
      c: readonly [number, number, number],
      d: readonly [number, number, number],
      nx: number,
      ny: number,
      nz: number,
      ua: readonly [number, number],
      ub: readonly [number, number],
      uc: readonly [number, number],
      ud: readonly [number, number],
    ) => {
      const base = this.pos.length / 3
      this.pos.push(...a, ...b, ...c, ...d)
      this.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz)
      this.uv.push(...ua, ...ub, ...uc, ...ud)
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }

    // Top (+Z)
    quad(
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, 1,
      alongX ? [uA0, vC0] : [vC0, uA0],
      alongX ? [uA1, vC0] : [vC1, uA0],
      alongX ? [uA1, vC1] : [vC1, uA1],
      alongX ? [uA0, vC1] : [vC0, uA1],
    )
    // -Y side
    quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], 0, -1, 0,
      [x0 / tileAlong, 0], [x1 / tileAlong, 0], [x1 / tileAlong, 1], [x0 / tileAlong, 1])
    // +Y side
    quad([x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], 0, 1, 0,
      [x1 / tileAlong, 0], [x0 / tileAlong, 0], [x0 / tileAlong, 1], [x1 / tileAlong, 1])
    // -X side
    quad([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], -1, 0, 0,
      [y1 / tileAlong, 0], [y0 / tileAlong, 0], [y0 / tileAlong, 1], [y1 / tileAlong, 1])
    // +X side
    quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], 1, 0, 0,
      [y0 / tileAlong, 0], [y1 / tileAlong, 0], [y1 / tileAlong, 1], [y0 / tileAlong, 1])
  }

  /** Circular upward-facing disc centred at (cx, cy, z) with UV-mapped [0..1] face & optional low rim. */
  disc(cx: number, cy: number, zTop: number, zBase: number, radius: number, rot: number, segments = 18): void {
    const cosR = Math.cos(rot), sinR = Math.sin(rot)
    const center = this.pos.length / 3
    this.pos.push(cx, cy, zTop)
    this.norm.push(0, 0, 1)
    this.uv.push(0.5, 0.5)
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2
      const ca = Math.cos(a), sa = Math.sin(a)
      const lx = ca * radius, ly = sa * radius
      this.pos.push(cx + lx, cy + ly, zTop)
      this.norm.push(0, 0, 1)
      const ux = ca * cosR - sa * sinR
      const uy = ca * sinR + sa * cosR
      this.uv.push(0.5 + ux * 0.5, 0.5 + uy * 0.5)
    }
    for (let i = 0; i < segments; i++) {
      this.idx.push(center, center + 1 + i, center + 2 + i)
    }
    // Thin cast-iron bevel side rim so the cover has tangible 3D thickness up close.
    if (zTop > zBase + 1e-4) {
      for (let i = 0; i < segments; i++) {
        const a0 = (i / segments) * Math.PI * 2
        const a1 = ((i + 1) / segments) * Math.PI * 2
        const c0 = Math.cos(a0), s0 = Math.sin(a0)
        const c1 = Math.cos(a1), s1 = Math.sin(a1)
        const base = this.pos.length / 3
        this.pos.push(
          cx + c0 * radius, cy + s0 * radius, zBase,
          cx + c1 * radius, cy + s1 * radius, zBase,
          cx + c1 * radius, cy + s1 * radius, zTop,
          cx + c0 * radius, cy + s0 * radius, zTop,
        )
        this.norm.push(c0, s0, 0, c1, s1, 0, c1, s1, 0, c0, s0, 0)
        this.uv.push(0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02)
        this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
      }
    }
  }

  /** Build geometry (returns null if empty). */
  build(): THREE.BufferGeometry | null {
    if (this.empty) return null
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.norm, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    geo.setIndex(this.idx)
    geo.computeBoundingBox()
    geo.computeBoundingSphere()
    return geo
  }
}

export class RoadModel extends PieceBuilder {
  readonly kind = 'road'

  build(r: Road): THREE.Group {
    const g = new THREE.Group()
    const kit = getRoadMaterialKit(this.ctx.mats, (m) => ownedMaterial(this.ctx, m))
    // Keep one lightweight untextured owned material per road so retention & disposal
    // lifecycle checks stay exact without touching shared textures on `kit`.
    const tarMat = ownedMaterial(
      this.ctx,
      new THREE.MeshStandardMaterial({
        color: 0x16191e,
        roughness: 0.62,
        metalness: 0.0,
        polygonOffset: kit.tarCrack.polygonOffset,
        polygonOffsetFactor: kit.tarCrack.polygonOffsetFactor,
        polygonOffsetUnits: kit.tarCrack.polygonOffsetUnits,
      }),
    )
    tarMat.name = 'roadTarCrack'

    const { lanes, laneWidth, acrossX, length } = roadLayout(r)
    const neighbours = modelNeighbours(this.ctx, 'road')
    const network = this.ctx.preview ? null : getRoadNetwork(this.ctx.data.modules)
    const plan = planRoadDetails(r, neighbours, network, !!this.ctx.preview)

    // Tiny elevation tie-break by orientation prevents overlapping intersection decks
    // from Z-fighting while sharing continuous world-space asphalt UVs.
    const deckZ = r.z + 1.025 + (acrossX ? 0 : 0.0005)
    const addMesh = (
      builder: RoadMeshBuilder,
      material: THREE.Material,
      name: string,
    ): THREE.Mesh | null => {
      const geo = builder.build()
      if (!geo) return null
      const mesh = new THREE.Mesh(geo, material)
      mesh.name = name
      g.add(mesh)
      return mesh
    }

    // 1. Textured AC-13 urban asphalt deck with continuous world-metre UVs.
    const deck = new RoadMeshBuilder()
    deck.worldTopQuad(r.x + r.w / 2, r.y + r.d / 2, deckZ, r.w, r.d, ROAD_ASPHALT_TILE_METRES)
    addMesh(deck, kit.asphalt, 'road-deck')

    // Helper mapping local road (across, along, acrossSize, alongSize) -> world quad/slab.
    const worldBox = (across: number, along: number, acrossSize: number, alongSize: number) => {
      const [cx, cy] = roadPoint(r, across, along)
      return {
        cx,
        cy,
        sx: acrossX ? acrossSize : alongSize,
        sy: acrossX ? alongSize : acrossSize,
      }
    }

    // 2. Granite curbstones (花岗岩立缘石), barrier-free crosswalk ramps, and
    //    yellow-black no-parking approach curbs.
    if (!this.isLow) {
      const curbGranite = new RoadMeshBuilder()
      const curbYellow = new RoadMeshBuilder()
      const curbBlack = new RoadMeshBuilder()
      for (const c of plan.curbs) {
        const len = c.hi - c.lo
        if (len < 0.02) continue
        const { cx, cy, sx, sy } = worldBox(c.across, (c.lo + c.hi) / 2, c.width, len)
        const z0 = r.z + 1.0
        const z1 = c.kind === 'ramp' ? deckZ + 0.007 : r.z + 1.0 + ROAD_CURB_HEIGHT
        const target = c.kind === 'no-parking-yellow' ? curbYellow
          : c.kind === 'no-parking-black' ? curbBlack
          : curbGranite
        target.box(cx, cy, z0, z1, sx, sy, !acrossX, ROAD_CURB_TILE_METRES, 0.25)
      }
      addMesh(curbGranite, kit.curbGranite, 'road-curb')
      addMesh(curbYellow, kit.curbYellow, 'road-curb-yellow')
      addMesh(curbBlack, kit.curbBlack, 'road-curb-black')
    }

    // 3. Longitudinal GB 5768.3 thermoplastic paint markings (white + yellow).
    const whitePaint = new RoadMeshBuilder()
    const whiteZ = deckZ + 0.0105
    for (const s of plan.whiteStrips) {
      const len = s.hi - s.lo
      if (len < 0.04) continue
      const { cx, cy, sx, sy } = worldBox(s.across, (s.lo + s.hi) / 2, s.width, len)
      whitePaint.worldTopQuad(cx, cy, whiteZ, sx, sy, ROAD_PAINT_TILE_METRES)
    }
    for (const arc of plan.guideArcs) {
      whitePaint.ribbon(arc.x0, arc.y0, arc.x1, arc.y1, whiteZ + 0.001, arc.width, ROAD_PAINT_TILE_METRES)
    }
    addMesh(whitePaint, kit.paintWhite, 'road-markings-white')

    const yellowPaint = new RoadMeshBuilder()
    const yellowZ = deckZ + 0.011
    for (const s of plan.yellowStrips) {
      const len = s.hi - s.lo
      if (len < 0.04) continue
      const { cx, cy, sx, sy } = worldBox(s.across, (s.lo + s.hi) / 2, s.width, len)
      yellowPaint.worldTopQuad(cx, cy, yellowZ, sx, sy, ROAD_PAINT_TILE_METRES)
    }
    addMesh(yellowPaint, kit.paintYellow, 'road-markings-yellow')

    // 4. Surface wear & tear, concrete/asphalt patches, tar cracks, utility covers & storm drains.
    if (!this.ctx.preview && !this.isLow) {
      const wearOuter = new RoadMeshBuilder()
      const wearCore = new RoadMeshBuilder()
      for (const w of plan.wheelTracks) {
        const len = w.hi - w.lo
        const { cx, cy, sx, sy } = worldBox(w.across, (w.lo + w.hi) / 2, w.width, len)
        wearOuter.worldTopQuad(cx, cy, deckZ + 0.0014, sx, sy, ROAD_ASPHALT_TILE_METRES)
        if (this.isHigh) {
          const core = worldBox(w.across, (w.lo + w.hi) / 2, w.width * 0.54, len)
          wearCore.worldTopQuad(core.cx, core.cy, deckZ + 0.0020, core.sx, core.sy, ROAD_ASPHALT_TILE_METRES)
        }
      }
      addMesh(wearOuter, kit.wheelWear, 'road-wheel-wear')
      if (this.isHigh) {
        addMesh(wearCore, kit.wheelWearCore, 'road-wheel-wear-core')

        const brakeWear = new RoadMeshBuilder()
        for (const b of plan.brakingPads) {
          const len = b.hi - b.lo
          const { cx, cy, sx, sy } = worldBox(b.across, (b.lo + b.hi) / 2, b.width, len)
          brakeWear.worldTopQuad(cx, cy, deckZ + 0.0024, sx, sy, ROAD_ASPHALT_TILE_METRES)
        }
        addMesh(brakeWear, kit.brakeWear, 'road-brake-wear')
      }

      const concretePatches = new RoadMeshBuilder()
      const asphaltPatches = new RoadMeshBuilder()
      const tarSeams = new RoadMeshBuilder()
      for (const p of plan.patches) {
        const { cx, cy, sx, sy } = worldBox(p.across, p.along, p.acrossSize, p.alongSize)
        const border = p.kind === 'concrete' ? 0.036 : 0.045
        // Dark tar-sealed cut perimeter framing every CJJ 36 square repair patch (hollow cutout).
        if (this.isHigh) tarSeams.worldTopFrame(cx, cy, deckZ + 0.0034, sx, sy, border, 1)
        if (p.kind === 'concrete') {
          concretePatches.worldTopQuad(cx, cy, deckZ + 0.0035, sx, sy, ROAD_CONCRETE_TILE_METRES)
          // Subtle expansion-joint groove across wider utility trench restoration slabs.
          if (this.isHigh && p.acrossSize >= 2.2) {
            const [jx0, jy0] = roadPoint(r, p.across, p.along - p.alongSize / 2)
            const [jx1, jy1] = roadPoint(r, p.across, p.along + p.alongSize / 2)
            tarSeams.ribbon(jx0, jy0, jx1, jy1, deckZ + 0.0041, 0.024, 1)
          }
        } else {
          asphaltPatches.worldTopQuad(cx, cy, deckZ + 0.0034, sx, sy, ROAD_ASPHALT_TILE_METRES)
        }
      }
      if (this.isHigh) {
        for (const crack of plan.cracks) {
          tarSeams.ribbon(crack.x0, crack.y0, crack.x1, crack.y1, deckZ + 0.0040, crack.width, 1)
        }
      }

      // Concrete reinforcement collars & cast-iron utility covers (市政井盖).
      const manholeRound = new RoadMeshBuilder()
      const manholeRect = new RoadMeshBuilder()
      for (const mh of plan.manholes) {
        if (mh.hasConcreteCollar) {
          const collar = worldBox(mh.across, mh.along, mh.collarAcross, mh.collarAlong)
          // Dark perimeter tar seam around concrete manhole collar (hollow cutout).
          if (this.isHigh) tarSeams.worldTopFrame(collar.cx, collar.cy, deckZ + 0.0044, collar.sx, collar.sy, 0.0275, 1)
          concretePatches.worldTopQuad(collar.cx, collar.cy, deckZ + 0.0044, collar.sx, collar.sy, ROAD_CONCRETE_TILE_METRES)
        } else if (this.isHigh) {
          // Asphalt-flush heavy ductile cast-iron ring with hollow dark bitumen seal seam.
          tarSeams.ring(mh.x, mh.y, deckZ + 0.0042, mh.coverAcross / 2, mh.coverAcross / 2 + 0.065, 18)
        }
        if (mh.kind === 'round') {
          manholeRound.disc(
            mh.x,
            mh.y,
            deckZ + 0.0085,
            this.isHigh ? deckZ + 0.0042 : deckZ + 0.0085,
            mh.coverAcross / 2,
            mh.rot,
            this.isHigh ? 18 : 8,
          )
        } else {
          const lid = worldBox(mh.across, mh.along, mh.coverAcross, mh.coverAlong)
          if (acrossX) manholeRect.topQuad(lid.cx, lid.cy, deckZ + 0.0080, lid.sx, lid.sy, 0, 0, 1, 1)
          else manholeRect.topQuadRotated(lid.cx, lid.cy, deckZ + 0.0080, lid.sx, lid.sy)
        }
      }

      // Roadside gutter stormwater drain grates (路边雨水篦子).
      const grates = new RoadMeshBuilder()
      for (const gr of plan.drainGrates) {
        const box = worldBox(gr.across, gr.along, gr.acrossSize, gr.alongSize)
        if (this.isHigh) tarSeams.worldTopFrame(box.cx, box.cy, deckZ + 0.0040, box.sx, box.sy, 0.025, 1)
        if (acrossX) grates.topQuad(box.cx, box.cy, deckZ + 0.0062, box.sx, box.sy, 0, 0, 1, 1)
        else grates.topQuadRotated(box.cx, box.cy, deckZ + 0.0062, box.sx, box.sy)
      }

      addMesh(tarSeams, tarMat, 'road-tar-seams')
      addMesh(asphaltPatches, kit.asphaltPatch, 'road-asphalt-patches')
      addMesh(concretePatches, kit.concretePatch, 'road-concrete-patches')
      addMesh(manholeRound, kit.manholeRound, 'road-manholes')
      addMesh(manholeRect, kit.manholeRect, 'road-handholes')
      addMesh(grates, kit.drainGrate, 'road-drain-grates')
    }

    // 5. Preview direction arrows (read only the candidate, no topology rebuild).
    const arrows = new THREE.Group()
    arrows.name = 'road-direction-arrows'
    g.userData.roadArrows = []
    if (this.ctx.preview) {
      for (let lane = 0; lane < lanes; lane++) {
        const sign = roadLaneSign(r, lane)
        const [x, y] = roadPoint(r, (lane + 0.5) * laneWidth, length / 2)
        const scale = Math.min(1, laneWidth / 3, length / 3.2)
        arrows.add(roadArrowMarking(kit.paintWhite, ['straight'], x, y, deckZ + 0.022, acrossX, sign, scale))
        g.userData.roadArrows.push({ lane, sign, axis: acrossX, turns: ['straight'], x, y, scale })
      }
      batchStaticParts(arrows)
      g.add(arrows)
      return g
    }

    // 6. Controlled intersection markings: zebra crosswalks, bold stop lines,
    //    GB 5768.3 directional arrows, warning diamonds (◇) and roadside signals.
    g.userData.roadSignals = []
    g.userData.roadPedestrianSignals = []
    g.userData.roadStreetLamps = []
    g.userData.roadStopLines = []
    g.userData.roadCrosswalks = []

    const crossingMeshBuilder = new RoadMeshBuilder()
    const crossingZ = deckZ + 0.014
    for (const cw of plan.crosswalks) {
      for (const st of cw.stripes) {
        const { cx, cy, sx, sy } = worldBox(st.across, st.alongLocal, st.width, st.depth)
        crossingMeshBuilder.worldTopQuad(cx, cy, crossingZ, sx, sy, ROAD_PAINT_TILE_METRES)
      }
      g.userData.roadCrosswalks.push({
        axis: cw.axis,
        out: cw.out,
        along: cw.along,
        across: cw.across,
        width: cw.width,
      })
    }

    for (const st of plan.stopLines) {
      const { cx, cy, sx, sy } = worldBox(st.drawAcrossLocal, st.drawAlongLocal, st.drawWidth, st.drawDepth)
      crossingMeshBuilder.worldTopQuad(cx, cy, crossingZ + 0.0005, sx, sy, ROAD_PAINT_TILE_METRES)
      g.userData.roadStopLines.push({
        axis: st.axis,
        sign: st.sign,
        across: st.across,
        width: st.width,
        along: st.along,
      })
    }
    addMesh(crossingMeshBuilder, kit.paintWhite, 'road-crosswalk')

    for (const a of plan.arrows) {
      arrows.add(roadArrowMarking(kit.paintWhite, a.turns, a.x, a.y, deckZ + 0.017, a.axis, a.sign, a.scale))
      if (a.primary) {
        g.userData.roadArrows.push({
          lane: a.lane,
          sign: a.sign,
          axis: a.axis,
          turns: a.turns,
          x: a.x,
          y: a.y,
          scale: a.scale,
        })
      }
    }
    for (const d of plan.diamonds) {
      arrows.add(roadWarningDiamondMarking(kit.paintWhite, d.x, d.y, deckZ + 0.017, d.axis, d.sign, d.scale))
    }
    if (arrows.children.length) {
      batchStaticParts(arrows)
      g.add(arrows)
    }

    if (network) {
      for (const sig of plan.signals) {
        const sigMod = {
          id: `auto-${r.id}-${sig.key}`,
          type: 'traffic-light' as const,
          x: sig.x,
          y: sig.y,
          z: r.z,
          rot: sig.rot,
          cfg: sig.variant === 'pole' ? {} : { variant: sig.variant },
        }
        const light = new TrafficLightModel(this.ctx).build(sigMod)
        delete light.userData.standaloneTrafficSignal
        light.name = 'road-traffic-light'
        light.userData.roadFixture = { roadId: r.id, key: sig.fixtureKey, module: sigMod }
        g.add(light)
        const lenses: THREE.Mesh[] = []
        const countdowns: THREE.Mesh[] = []
        light.traverse(o => {
          if (!(o as THREE.Mesh).isMesh) return
          if (o.name.startsWith('traffic-lens-')) lenses.push(o as THREE.Mesh)
          else if (o.name.startsWith('traffic-countdown')) countdowns.push(o as THREE.Mesh)
        })
        g.userData.roadSignals.push({
          junction: network.junctions[sig.junctionIndex],
          axis: sig.axis,
          role: 'vehicle',
          lenses,
          countdowns,
        })
      }
      for (const ped of plan.pedestrianSignals) {
        const pedMod = {
          id: `auto-${r.id}-${ped.key}`,
          type: 'traffic-light' as const,
          x: ped.x,
          y: ped.y,
          z: r.z,
          rot: ped.rot,
          cfg: { variant: 'pedestrian' as const },
        }
        const pedLight = new TrafficLightModel(this.ctx).build(pedMod)
        delete pedLight.userData.standaloneTrafficSignal
        pedLight.name = 'road-pedestrian-light'
        pedLight.userData.roadFixture = { roadId: r.id, key: ped.fixtureKey, module: pedMod }
        g.add(pedLight)
        const countdowns: THREE.Mesh[] = []
        let pedRed: THREE.Mesh | undefined
        let pedGreen: THREE.Mesh | undefined
        pedLight.traverse(o => {
          if (!(o as THREE.Mesh).isMesh) return
          if (o.name.startsWith('traffic-countdown')) countdowns.push(o as THREE.Mesh)
          else if (o.name === 'traffic-ped-red') pedRed = o as THREE.Mesh
          else if (o.name === 'traffic-ped-green') pedGreen = o as THREE.Mesh
        })
        g.userData.roadPedestrianSignals.push({
          junction: network.junctions[ped.junctionIndex],
          axis: ped.axis,
          role: 'pedestrian',
          countdowns,
          pedRed,
          pedGreen,
        })
      }
    }

    if (plan.streetLamps.length && this.ctx.mats.streetLampPole) {
      const lampBuilder = this.isLow ? null : new StreetLampModel(this.ctx)
      for (const lp of plan.streetLamps) {
        if (lampBuilder) {
          const lampMod = {
            id: `auto-${r.id}-${lp.key}`,
            type: 'street-lamp' as const,
            x: lp.x - 0.5,
            y: lp.y - 0.5,
            z: r.z,
            rot: lp.rot,
            cfg: {},
          }
          const lamp = lampBuilder.build(lampMod)
          lamp.position.z += outdoorSurfaceLift(this.ctx.data.modules, {
            ...lampMod,
            x: Math.floor(lp.x),
            y: Math.floor(lp.y),
          })
          lamp.name = 'road-street-lamp'
          lamp.userData.roadFixture = { roadId: r.id, key: lp.key, module: lampMod }
          g.add(lamp)
        }
        g.userData.roadStreetLamps.push({ key: lp.key, x: lp.x, y: lp.y, rot: lp.rot })
      }
    }

    return g
  }
}
