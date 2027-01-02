// GhostSystem — the previews: add/remove drag ghosts, paint quads, the
// translucent module hover ghost and the live fence-drag preview (moved
// verbatim from `render/scene.ts`: `setGhost`, `ghostKeyOf`,
// `buildShapeGhost`, `clearShapeGhost`, `shapeGhostMaterial`, `setFaceGhost`,
// `clearFaceGhost`, `setModulePreview`, `tintModuleGhost`,
// `clearModulePreview`, `setFencePreview`, `clearFencePreview`).
//
// GAME-SPEC §9.5 (drag previews): a remove drag flags blocks with boxes, an
// add drag shows the final meshed shape, and a paint drag shows one quad per
// face — all before the release, so the release is never a surprise. The fence
// preview rebuilds only immediately adjacent committed fences, so joints update
// as you drag while the rest of the station keeps its geometry and visibility.

import * as THREE from 'three'
import { CHUNK, meshChunk, wedgeSlope } from '../../chunkMesher.ts'
import { buildModule, disposeObject } from '../../models.ts'
import type { ClockRig } from '../../models.ts'
import type { ModuleContext } from '../../models.ts'
import { HALF_WALL_T, ROAD_NODE_HANDLE_CAPACITY } from '../../../sim/constants.ts'
import { zoneSurfaceLift } from '../../../sim/zones.ts'
import { rampFillKeys, type SlopeCut } from '../../../sim/openings.ts'
import { tvPairSlot } from '../../../sim/tvs.ts'
import { cutInnerFaces, cutRectangles, halfWallInnerFace, isHalfWallShape, isTriangleShape, packKey, planTriangleCorner, shapeOf, triangleSlopeFace, wallShapeBounds } from '../../../sim/types.ts'
import type { Cell, CellShape, Face, GroundFaceTarget, Module, StationData } from '../../../sim/types.ts'
import { axisAddress, axisDegrees, orientedCell, shapeFootprints, type Tile } from '../../../sim/blockAxis.ts'
import { buildPlanIndex, joinBlockPlans, overlayPlanIndex, plannedCells, stationPlanIndex, subtractPolygons, type PlanPolygon } from '../../../sim/blockPlans.ts'
import { GROUND_Z } from '../../../sim/ground.ts'
import { buildGroundFaceField, groundFaceKey } from '../../../sim/groundFaces.ts'
import { planBoundary, planFaces, planWedgeFaces } from '../../planFaces.ts'
import { normRot, railPoint, turnoutAt, type TrackModule } from '../../../sim/track.ts'
import { moduleGhostKey } from '../../moduleGhostKey.ts'
import { hasRoundTunnel, tunnelBounds } from '../../../sim/tunnel.ts'
import { ModulePreviewDocument } from '../../modulePreviewDocument.ts'
import { SceneSystem, moduleLevels } from './SceneSystem.ts'
import type { SceneContext } from './SceneSystem.ts'
import type { PlateSystem } from './PlateSystem.ts'
import type { ModuleSystem } from './ModuleSystem.ts'
import type { ClockSystem } from './ClockSystem.ts'
import type { LevelSystem } from './LevelSystem.ts'
import { fenceConnectionIndex, fenceSubVariant, mergeFenceConnectionIndex } from '../../../sim/fences.ts'
import { isOutdoorSurface, outdoorSurfaceIndex, sameOutdoorSurface, surfaceAxisKey } from '../../../sim/outdoorSurfaces.ts'
import { noiseBarrierAligned, noiseBarrierVariant } from '../../../sim/noiseBarriers.ts'
import { instanceRoofPreview } from '../../roofPreview.ts'
import { PreviewMaterialCache } from '../../previewMaterialCache.ts'
import { modelNeighbours } from '../../modelNeighbours.ts'
import { EquipmentPreview } from '../../equipmentPreview.ts'
import { batchStaticModule } from '../../batchStaticModule.ts'

/**
 * Starting pool size for the instanced ghost meshes. The box pool grows when a
 * preview needs more boxes — a 10,000-cell drag can refuse every one of its
 * cells — while the paint ghost keeps this fixed size.
 */
const GHOST_MAX = 4096

/** Hue the module hover ghost fades toward, matching the placement cursor. */
const MODULE_GHOST_TINT = new THREE.Color(0x168cff)
/** Hue the ghost turns when the placement would collide with existing equipment. */
const MODULE_GHOST_BAD = new THREE.Color(0xff3030)

/** Outward normal of each face, in cell units; also the paint plane's axis. */
const FACE_NORMAL: Record<Face, [number, number, number]> = {
  top: [0, 0, 1],
  bottom: [0, 0, -1],
  n: [0, 1, 0],
  s: [0, -1, 0],
  e: [1, 0, 0],
  w: [-1, 0, 0],
}

interface CutPaintPatch {
  inner: boolean
  x0: number
  x1: number
  y0: number
  y1: number
}

/**
 * Every surface a compound cut presents in one finish slot, for the paint ghost.
 * A cut may have both an outer boundary face and an inner half-cell face under the
 * same slot, and a three-quarter L has boundary faces on two rows of one side; the
 * brush paints the slot, so the preview shows every surface it will colour.
 */
function cutPaintPatches(mask: number, face: Face): CutPaintPatch[] {
  if (face === 'top' || face === 'bottom') {
    return cutRectangles(mask).map(r => ({ inner: false, x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y1 }))
  }
  const patches: CutPaintPatch[] = []
  for (const r of cutRectangles(mask)) {
    if (face === 'e' && r.x1 === 1) patches.push({ inner: false, x0: r.y0, x1: r.y1, y0: 0, y1: 1 })
    else if (face === 'w' && r.x0 === 0) patches.push({ inner: false, x0: r.y0, x1: r.y1, y0: 0, y1: 1 })
    else if (face === 'n' && r.y1 === 1) patches.push({ inner: false, x0: r.x0, x1: r.x1, y0: 0, y1: 1 })
    else if (face === 's' && r.y0 === 0) patches.push({ inner: false, x0: r.x0, x1: r.x1, y0: 0, y1: 1 })
  }
  if (cutInnerFaces(mask).includes(face)) {
    // The quarter beside the empty one presents the face on the half-cell line.
    for (let row = 0; row < 2; row++) {
      const west = row === 0 ? 1 : 8, east = row === 0 ? 2 : 4
      const y0 = row === 0 ? 0.5 : 0, y1 = row === 0 ? 1 : 0.5
      if (face === 'e' && (mask & west) !== 0 && (mask & east) === 0) patches.push({ inner: true, x0: y0, x1: y1, y0: 0, y1: 1 })
      if (face === 'w' && (mask & east) !== 0 && (mask & west) === 0) patches.push({ inner: true, x0: y0, x1: y1, y0: 0, y1: 1 })
    }
    for (let col = 0; col < 2; col++) {
      const north = col === 0 ? 1 : 2, south = col === 0 ? 8 : 4
      const x0 = col === 0 ? 0 : 0.5, x1 = col === 0 ? 0.5 : 1
      if (face === 'n' && (mask & south) !== 0 && (mask & north) === 0) patches.push({ inner: true, x0, x1, y0: 0, y1: 1 })
      if (face === 's' && (mask & north) !== 0 && (mask & south) === 0) patches.push({ inner: true, x0, x1, y0: 0, y1: 1 })
    }
  }
  return patches
}

/** The plane geometry's own normal, so a quad can be turned to face a wall. */
const FACE_UP = new THREE.Vector3(0, 0, 1)

export class GhostSystem extends SceneSystem {
  private roadNodes: THREE.InstancedMesh | null = null
  private roadNodeKey = ''
  private walkDropGroup: THREE.Group | null = null
  private walkDropOuter: THREE.Group | null = null
  private walkDropRipple: THREE.Mesh | null = null
  private walkDropCenter: THREE.Mesh | null = null
  private walkDropRingMat: THREE.MeshBasicMaterial | null = null
  private walkDropDiscMat: THREE.MeshBasicMaterial | null = null
  private walkDropRippleMat: THREE.MeshBasicMaterial | null = null
  private walkDropTargetPos = new THREE.Vector3()
  private walkDropCurPos = new THREE.Vector3()
  private walkDropHasPos = false
  private walkDropValid = true
  private walkDropAnimT = 0
  private walkDropHighlight: THREE.InstancedMesh | null = null
  private walkDropHighlightCap = 0

  /** 3D Google Maps Pegman landing target ring on the hovered walkable surface. */
  setWalkDropRing(target: { x: number; y: number; z: number; valid: boolean } | null): void {
    if (!target) {
      if (this.walkDropGroup) this.walkDropGroup.visible = false
      this.walkDropHasPos = false
      return
    }
    if (!this.walkDropGroup) {
      const group = new THREE.Group()
      group.renderOrder = 14
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x24d17c,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      const discMat = new THREE.MeshBasicMaterial({
        color: 0x24d17c,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      const rippleMat = new THREE.MeshBasicMaterial({
        color: 0x24d17c,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      // Segmented 16-dash rotating outer ring (like Google Maps Pegman drop halo)
      const outer = new THREE.Group()
      const dashes = 16
      const arcSpan = (Math.PI * 2) / dashes
      for (let i = 0; i < dashes; i++) {
        const dashGeo = new THREE.RingGeometry(0.42, 0.55, 4, 1, i * arcSpan, arcSpan * 0.58)
        outer.add(new THREE.Mesh(dashGeo, ringMat))
      }
      const inner = new THREE.Mesh(new THREE.CircleGeometry(0.42, 36), discMat)
      const ripple = new THREE.Mesh(new THREE.RingGeometry(0.48, 0.57, 36), rippleMat)
      ripple.position.z = 0.002
      const center = new THREE.Mesh(new THREE.CircleGeometry(0.11, 20), ringMat)
      center.position.z = 0.006
      group.add(inner, outer, ripple, center)
      this.ctx.scene.add(group)
      this.walkDropGroup = group
      this.walkDropOuter = outer
      this.walkDropRipple = ripple
      this.walkDropCenter = center
      this.walkDropRingMat = ringMat
      this.walkDropDiscMat = discMat
      this.walkDropRippleMat = rippleMat
    }
    this.walkDropValid = target.valid
    const color = target.valid ? 0x24d17c : 0xff4b42
    this.walkDropRingMat!.color.setHex(color)
    this.walkDropDiscMat!.color.setHex(color)
    this.walkDropRippleMat!.color.setHex(color)
    this.walkDropTargetPos.set(target.x, target.y, target.z + 0.04)
    if (!this.walkDropHasPos || this.walkDropCurPos.distanceTo(this.walkDropTargetPos) > 6) {
      this.walkDropCurPos.copy(this.walkDropTargetPos)
      this.walkDropHasPos = true
    }
    this.walkDropGroup.position.copy(this.walkDropCurPos)
    this.walkDropGroup.visible = true
  }

  isWalkDropRingActive(): boolean {
    return this.walkDropGroup !== null && this.walkDropGroup.visible
  }

  /** Animate smooth glide, rotating dashed halo, and pulsing ripple on the 3D Pegman ring. */
  tickWalkDropRing(dt: number): void {
    if (!this.walkDropGroup || !this.walkDropGroup.visible) return
    const step = Math.max(0, Math.min(0.05, dt))
    this.walkDropAnimT += step
    const glide = 1 - Math.exp(-step * 22)
    this.walkDropCurPos.lerp(this.walkDropTargetPos, glide)
    this.walkDropGroup.position.copy(this.walkDropCurPos)
    if (this.walkDropOuter) {
      this.walkDropOuter.rotation.z += step * (this.walkDropValid ? 1.35 : 0.45)
      const pulse = this.walkDropValid ? 1 + Math.sin(this.walkDropAnimT * 5.2) * 0.06 : 0.94
      this.walkDropOuter.scale.setScalar(pulse)
    }
    if (this.walkDropCenter) {
      const cScale = 1 + Math.sin(this.walkDropAnimT * 6.5) * 0.16
      this.walkDropCenter.scale.setScalar(cScale)
    }
    if (this.walkDropRipple && this.walkDropRippleMat) {
      if (this.walkDropValid) {
        const cycle = (this.walkDropAnimT * 0.95) % 1
        const ease = 1 - (1 - cycle) ** 2
        this.walkDropRipple.visible = true
        this.walkDropRipple.scale.setScalar(0.9 + ease * 1.45)
        this.walkDropRippleMat.opacity = (1 - cycle) * 0.65
      } else {
        this.walkDropRipple.visible = false
      }
    }
  }

  /** Translucent cyan highlight over walkable floor tiles during Pegman drop-in (merged `[x0, y0, w, d, topZ]` quads). */
  setWalkDropHighlight(rects: ReadonlyArray<[number, number, number, number, number]> | null): void {
    if (!rects || rects.length === 0) {
      if (this.walkDropHighlight) {
        this.walkDropHighlight.visible = false
        this.walkDropHighlight.count = 0
      }
      return
    }
    const count = Math.min(rects.length, 131072)
    if (!this.walkDropHighlight || this.walkDropHighlightCap < count) {
      if (this.walkDropHighlight) {
        this.walkDropHighlight.removeFromParent()
        this.walkDropHighlight.geometry.dispose()
        ;(this.walkDropHighlight.material as THREE.Material).dispose()
        this.walkDropHighlight.dispose()
      }
      const cap = Math.max(256, 1 << Math.ceil(Math.log2(count)))
      const geo = new THREE.PlaneGeometry(1, 1)
      const mat = new THREE.MeshBasicMaterial({
        color: 0x29b6f6,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
      })
      const mesh = new THREE.InstancedMesh(geo, mat, cap)
      mesh.frustumCulled = false
      mesh.renderOrder = 6
      this.ctx.scene.add(mesh)
      this.walkDropHighlight = mesh
      this.walkDropHighlightCap = cap
    }
    const dummy = new THREE.Object3D()
    for (let i = 0; i < count; i++) {
      const [x0, y0, w, d, z] = rects[i]
      dummy.position.set(x0 + w * 0.5, y0 + d * 0.5, z)
      dummy.scale.set(w, d, 1)
      dummy.updateMatrix()
      this.walkDropHighlight.setMatrixAt(i, dummy.matrix)
    }
    this.walkDropHighlight.count = count
    this.walkDropHighlight.instanceMatrix.needsUpdate = true
    this.walkDropHighlight.visible = true
  }
  setRoadNodePreview(nodes:readonly {x:number;y:number;z:number}[],from?:[number,number],to?:[number,number],z=this.ctx.activeZ):void {
    const points=nodes.map(n=>({x:n.x,y:n.y,z:n.z,selected:false}))
    for(const p of [from,to])if(p) {
      const existing=points.find(n=>n.x===p[0]&&n.y===p[1]&&n.z===z)
      if(existing)existing.selected=true
      else points.push({x:p[0],y:p[1],z,selected:true})
    }
    points.sort((a,b)=>Number(b.selected)-Number(a.selected))
    const key=JSON.stringify(points)
    if(points.length===0) {
      this.roadNodeKey=key
      if(this.roadNodes){this.roadNodes.visible=false;this.roadNodes.count=0}
      return
    }
    if(!this.roadNodes) {
      this.roadNodes=new THREE.InstancedMesh(new THREE.RingGeometry(.24,.4,16),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.95,depthTest:false}),ROAD_NODE_HANDLE_CAPACITY)
      this.roadNodes.frustumCulled=false;this.roadNodes.renderOrder=10
      this.ctx.scene.add(this.roadNodes)
    }
    this.roadNodes.visible=points.length>0
    if(key===this.roadNodeKey)return
    this.roadNodeKey=key
    const transform=new THREE.Object3D(),colour=new THREE.Color()
    this.roadNodes.count=Math.min(points.length,ROAD_NODE_HANDLE_CAPACITY)
    for(let i=0;i<this.roadNodes.count;i++) {
      const p=points[i];transform.position.set(p.x,p.y,p.z+1.1);transform.scale.setScalar(p.selected?1.6:1);transform.updateMatrix()
      this.roadNodes.setMatrixAt(i,transform.matrix);this.roadNodes.setColorAt(i,colour.setHex(p.selected?0xffdf70:0x42caff))
    }
    this.roadNodes.instanceMatrix.needsUpdate=true
    if(this.roadNodes.instanceColor)this.roadNodes.instanceColor.needsUpdate=true
  }
  movingModuleId: string | null = null
  /** Hover preview: a translucent copy of the module a click would place. */
  previewGroup: THREE.Group = new THREE.Group()
  private readonly moduleDetail = new EquipmentPreview(this.previewGroup)
  private previewKey = ''
  private previewDocument = new ModulePreviewDocument()
  private readonly modulePreviewMaterials = new PreviewMaterialCache(64)
  private readonly fencePreviewMaterialsCache = new PreviewMaterialCache(64)
  private previewStation: SceneContext['stationData'] = null
  private fencePreviewStation: SceneContext['stationData'] = null
  /** Materials/geometries owned by the current preview, disposed on replacement. */
  private previewMats: THREE.Material[] = []
  private previewBases: THREE.Material[] = []
  /**
   * The same, for a hover/fence-drag preview. The ghost rebuilds on every cell the
   * pointer crosses, so its builder-minted materials are released on each rebuild
   * (`clearModulePreview`) rather than accumulating for the whole drag.
   */
  private previewOwnedMats: THREE.Material[] = []
  /**
   * Live fence-drag preview: adjacent joints plus the new translucent panels.
   */
  fencePreviewGroup: THREE.Group = new THREE.Group()
  private readonly fenceDetail = new EquipmentPreview(this.fencePreviewGroup)
  private fencePreviewKey = ''
  private fencePreviewMats: THREE.Material[] = []
  /** Module-local base materials the fence ghost cloned, released with its ghosts. */
  private fencePreviewBases: THREE.Material[] = []
  private fencePreviewOwnedMats: THREE.Material[] = []
  /** Remove-drag preview: one red box per pending-delete block (§9.5). */
  private ghostMesh: THREE.InstancedMesh | null = null
  /** Instances the box pool currently holds; grows with a large refused preview. */
  private ghostBoxCapacity = GHOST_MAX
  /** Add-drag preview: the pending cells meshed into their final shape. */
  private ghostGroup: THREE.Group = new THREE.Group()
  private quickFloor: StationData | null = null
  private readonly portalMasks = new Map<THREE.BufferAttribute,number[]>()

  /** Collapse only the triangles of the removable portal plugs. Keep face
   * indices stable and restore them on detach, cancel or preview replacement. */
  private maskPortals(meshes:readonly THREE.Mesh[],caps:ReadonlySet<Cell>) {
    const keys=new Set<number>(), bounds=new THREE.Box3()
    for(const cell of caps) {
      keys.add(packKey(cell.x,cell.y,cell.z))
      bounds.expandByPoint(new THREE.Vector3(cell.x,cell.y,cell.z))
    }
    bounds.expandByScalar(2)
    for(const {geometry,userData} of meshes) {
      const {index,boundingBox,attributes:{position,normal}}=geometry
      if(!index || !position || !normal || !boundingBox?.intersectsBox(bounds)) continue
      const backup:number[]=[]
      const hits:Map<number,{cell:Tile}>|undefined=userData.tileHits
      for(let i=0;i<index.count;i+=3) {
        const a=index.getX(i), b=index.getX(i+1), c=index.getX(i+2)
        const tile=hits?.get(i/3)?.cell
        // Square blocks have no explicit hit map. Sample just inside the face.
        const inside=(k:number)=>Math.floor((position.getComponent(a,k)+position.getComponent(b,k)+position.getComponent(c,k))/3-normal.getComponent(a,k)*.01)
        if(!keys.has(tile?packKey(...tile):packKey(inside(0),inside(1),inside(2)))) continue
        backup.push(i,a)
        index.setX(i,b)
      }
      if(backup.length) {
        this.portalMasks.set(index,backup)
        index.needsUpdate=true
      }
    }
  }

  restorePortals(): void {
    for(const [index,backup] of this.portalMasks) {
      for(let i=0;i<backup.length;i+=2) index.setX(backup[i],backup[i+1])
      index.needsUpdate=true
    }
    this.portalMasks.clear()
  }
  private ghostKey = ''
  private ghostSource?: readonly Cell[]
  private readonly planPaint:THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>[] = []
  private readonly planRemove:THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>[] = []

  private clearPlans(meshes:typeof this.planPaint) {
    for (const mesh of meshes) {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
    meshes.length=0
  }

  private drawPlans(points:number[],colour:number,meshes:typeof this.planPaint) {
    if (!points.length) return
    const geometry=new THREE.BufferGeometry()
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(points,3))
    const mat=new THREE.MeshBasicMaterial({color:colour,transparent:true,opacity:.4,depthWrite:false})
    const mesh=new THREE.Mesh(geometry,mat)
    mesh.renderOrder=4
    meshes.push(mesh)
    this.ctx.scene.add(mesh)
  }

  private collectPlan(points:number[],cell:Cell,face?:Face,lift=0) {
    const shape = this.ctx.thinSides.get(packKey(cell.x, cell.y, cell.z)) ?? (cell.tags?.length ? shapeOf(cell) : null)
    const push = (_: Face, a: [number, number, number], b: [number, number, number], c: [number, number, number], n: [number, number, number]) => {
      for (const [x, y, z] of [a, b, c]) points.push(x + n[0] * .006, y + n[1] * .006, z + n[2] * .006 + lift)
    }
    if (shape?.kind === 'triangle' && shape.triangle !== 'plan') {
      planWedgeFaces(cell, shape.triangle, shape.side, push, face)
      return
    }
    planFaces(cell, push, face, undefined, { shape })
  }
  private ghostMaterial: THREE.MeshStandardMaterial | null = null
  /** Paint-drag preview: one flat quad per face a drag would paint (§9.5). */
  private faceGhost: THREE.InstancedMesh | null = null
  private faceGhostCapacity = GHOST_MAX
  private triangularFaceGhost: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null
  /** Sibling systems; wired by the orchestrator. */
  plates!: PlateSystem
  modules!: ModuleSystem
  level!: LevelSystem
  /** The clock system turns the hands of a 时钟 ghost, as it does a placed one's. */
  clocks!: ClockSystem

  constructor(ctx: SceneContext) {
    super(ctx)
    this.previewGroup.visible = false
    this.ctx.scene.add(this.previewGroup)
    this.ctx.scene.add(this.moduleDetail.batches.root)
    this.ctx.scene.add(this.fencePreviewGroup)
    this.ctx.scene.add(this.fenceDetail.batches.root)
    this.ctx.scene.add(this.ghostGroup)
  }

  /**
   * Ghost preview for the active drag (§9.5). A remove drag flags the blocks it
   * would delete with boxes (red by default, or a caller's colour for a
   * different meaning — e.g. cyan for a wall opening); an add drag shows the
   * final shape the pending cells will take — meshed with the real profile, then
   * drawn translucent — so the release is not a surprise. `thin` names the
   * pending cells that are **半墙** (packed key → the side the panel hugs), so a
   * half-block wall previews as half a block rather than as a full one: the
   * thickness is the whole piece. `refused` names the candidates the release will
   * **not** take (the cells a piece of equipment already holds, a reserved opening,
   * a rail bed): they are drawn as red boxes beside the cyan shape, so a blocked
   * cell reads as "not this one" rather than as a block that quietly went missing.
   */
  setGhost(
    cells: Array<[number, number, number]>,
    kind: 'add' | 'remove',
    colour = 0xff5d5d,
    thin?: ReadonlyMap<number, CellShape>,
    refused: ReadonlyArray<[number, number, number]> = [],
    axis = 0,
    stroke?: Tile[],
    shape?: {tiles:Cell[];hidden:Set<Cell>},
    meshes?:readonly THREE.Mesh[],
  ): void {
    if (this.quickFloor) {
      this.restorePortals()
      this.clearShapeGhost()
      this.ghostGroup.position.set(0,0,0)
      this.ghostGroup.rotation.z = 0
      this.quickFloor = null
    }
    if (kind === 'add') {
      // A refused candidate is drawn as a **red box** beside the shape the release
      // would take, so a drag that drops a cell says which cell and not merely
      // "one fewer block than you drew". The box is the same instanced mesh a
      // remove drag uses, and the two never show at once: `add` keeps only the
      // refused list here, `remove` only the cells being taken away.
      const key = `${shape?'wall':''}${axis}|${this.ghostKeyOf(cells, thin)}|${this.refusedKeyOf(refused)}|${stroke ? this.refusedKeyOf(stroke) : ''}`
      if (key === this.ghostKey && this.ghostSource===this.ctx.stationData?.cells) return
      this.clearPlans(this.planRemove)
      if (this.ghostMesh) this.ghostMesh.visible = false
      this.ghostSource=this.ctx.stationData?.cells
      this.ghostKey = key
      this.restorePortals()
      this.buildShapeGhost(cells, thin, undefined, axis, stroke, shape?.tiles)
      if (meshes && shape?.hidden.size) this.maskPortals(meshes,shape.hidden)
      if (axis && refused.length) {
        const points:number[]=[]
        for (const [x,y,z] of refused) this.collectPlan(points,orientedCell(x,y,z,axis))
        this.drawPlans(points,0xff5d5d,this.planRemove)
      } else this.setRefusedBoxes(refused, 0xff5d5d)
      return
    }

    this.restorePortals()
    this.clearPlans(this.planRemove)
    this.ghostGroup.visible = false
    this.ghostKey = ''
    if (cells.length === 0) {
      if (this.ghostMesh) this.ghostMesh.visible = false
      return
    }
    const plans=plannedCells(this.ctx.stationData?.cells)
    if (plans?.size) {
      const points:number[]=[]
      const partial = shape && new Map(shape.tiles.map(c=>[packKey(c.x,c.y,c.z),c]))
      cells=cells.filter(tile=>{
        const key = packKey(...tile)
        const c=partial?.get(key) ?? plans.get(key)
        if (c) this.collectPlan(points,c)
        return !c
      })
      this.drawPlans(points,colour,this.planRemove)
    }
    const mesh = this.ensureGhostBoxes(cells.length)
    const m = new THREE.Matrix4()
    const col = new THREE.Color(colour)
    const n = cells.length
    mesh.count = n
    for (let i = 0; i < n; i++) {
      const [x, y, z] = cells[i]
      const bounds = wallShapeBounds(this.ctx.thinSides.get(packKey(x, y, z)))
      m.makeScale(bounds ? bounds.x1 - bounds.x0 : 1, bounds ? bounds.y1 - bounds.y0 : 1, 1)
      m.setPosition(x + (bounds ? (bounds.x0 + bounds.x1) / 2 : 0.5), y + (bounds ? (bounds.y0 + bounds.y1) / 2 : 0.5), z + 0.5)
      mesh.setMatrixAt(i, m)
      mesh.setColorAt(i, col)
    }
    mesh.visible = true
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }

  /**
   * The red-box pool, grown to hold every cell of the current preview. One
   * refused over-limit drag draws its whole footprint, which can be larger than
   * the starting pool; the old buffer is released as the larger one replaces it.
   */
  private ensureGhostBoxes(count: number): THREE.InstancedMesh {
    if (this.ghostMesh && this.ghostBoxCapacity >= count) return this.ghostMesh
    let capacity = this.ghostBoxCapacity
    while (capacity < count) capacity *= 2
    if (this.ghostMesh) {
      this.ctx.scene.remove(this.ghostMesh)
      this.ghostMesh.geometry.dispose()
      ;(this.ghostMesh.material as THREE.Material).dispose()
      this.ghostMesh.dispose()
    }
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.35, depthWrite: false })
    const mesh = new THREE.InstancedMesh(geometry, material, capacity)
    mesh.frustumCulled = false
    mesh.renderOrder = 3
    this.ghostMesh = mesh
    this.ghostBoxCapacity = capacity
    this.ctx.scene.add(mesh)
    return mesh
  }

  /**
   * Draw the refused candidates of an add preview as red boxes through the same
   * instanced mesh a remove drag uses. Called after `buildShapeGhost`, which may
   * have left the mesh hidden; an empty list clears it.
   */
  private setRefusedBoxes(refused: ReadonlyArray<[number, number, number]>, colour: number): void {
    if (refused.length === 0) {
      if (this.ghostMesh) this.ghostMesh.visible = false
      return
    }
    const mesh = this.ensureGhostBoxes(refused.length)
    const m = new THREE.Matrix4()
    const col = new THREE.Color(colour)
    const n = refused.length
    mesh.count = n
    for (let i = 0; i < n; i++) {
      const [x, y, z] = refused[i]
      m.makeTranslation(x + 0.5, y + 0.5, z + 0.5)
      mesh.setMatrixAt(i, m)
      mesh.setColorAt(i, col)
    }
    mesh.visible = true
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }

  /** A cheap order-stable fingerprint of the refused cells, for the ghost key. */
  private refusedKeyOf(cells: ReadonlyArray<[number, number, number]>): string {
    let h = 2166136261
    for (const [x, y, z] of cells) {
      h = Math.imul(h ^ (x + 4096), 16777619)
      h = Math.imul(h ^ (y + 4096), 16777619)
      h = Math.imul(h ^ (z + 4096), 16777619)
    }
    return `${cells.length}:${h >>> 0}`
  }

  /**
   * A cheap order-stable fingerprint of a pending cell set, to skip re-meshing.
   * The 半墙 sides are part of it: R steps the thickness a thin wall's panel takes
   * without the pending cells moving at all, and a ghost that skipped that rebuild
   * would show the wall the player just turned away from. So is the run's cut,
   * which changes when a 楼梯 / 扶梯 is placed or bulldozed under an unmoved cell —
   * and **everything about that cut the mesher draws**, not merely its plane: the
   * base clamp (`base`, the block a stair stands on is held level), the cap's
   * painted finish (`finish`, a 材质 stroke on the piece) and the two flags that
   * decide whether a filling is derived at all (`noFill` / `ownBody`). `lo`/`hi` do
   * not move when a stair is repainted, so a key without `finish` would keep the old
   * cap colour under an unmoved ghost.
   */
  private ghostKeyOf(cells: Array<[number, number, number]>, thin?: ReadonlyMap<number, CellShape>): string {
    let h = 2166136261
    for (const [x, y, z] of cells) {
      h = Math.imul(h ^ (x + 4096), 16777619)
      h = Math.imul(h ^ (y + 4096), 16777619)
      h = Math.imul(h ^ (z + 4096), 16777619)
      const k = packKey(x, y, z)
      const shape = thin?.get(k)
      if (shape !== undefined) {
        // The family and the hugged side both change the piece, and **R** steps the
        // side without the pending cell moving: a ghost that skipped that rebuild
        // would show the cut the player just turned away from.
        if (shape.kind === 'cuts') {
          h = Math.imul(h ^ 4, 16777619)
          h = Math.imul(h ^ shape.mask, 16777619)
        } else if (shape.kind === 'center-half') {
          h = Math.imul(h ^ 6, 16777619)
          h = Math.imul(h ^ (shape.axis === 'x' ? 1 : 2), 16777619)
        } else if (shape.kind === 'center-corner') {
          h = Math.imul(h ^ 7, 16777619)
        } else {
          h = Math.imul(h ^ (shape.kind === 'half' ? 0 : shape.kind === 'corner' ? 3 : shape.triangle === 'upper' ? 1 : shape.triangle === 'lower' ? 2 : 5), 16777619)
          for (let i = 0; i < shape.side.length; i++) h = Math.imul(h ^ shape.side.charCodeAt(i), 16777619)
        }
      }
      h = this.mixCut(h, this.ctx.slopeCuts.get(k))
      // A block under a run carries the ground up to the truss, and that filling is
      // part of what the ghost draws: whether it exists depends on the cell above
      // being free and on the run's cut there, neither of which the cell's own key
      // carries.
      const above = packKey(x, y, z + 1)
      const fillCut = this.ctx.solid.has(above) ? undefined : this.ctx.slopeCuts.get(above)
      if (fillCut !== undefined) {
        h = Math.imul(h ^ 0x5bf03635, 16777619)
        h = this.mixCut(h, fillCut)
      }
    }
    return `${cells.length}:${h >>> 0}`
  }

  /** Fold every drawn field of one cut into a running hash (see `ghostKeyOf`). */
  private mixCut(h: number, cut: SlopeCut | undefined): number {
    if (cut === undefined) return h
    // Include every footprint and plane: shape changes need fresh chunks/ghosts.
    for (const char of JSON.stringify([cut.base, cut.patches, cut.finish, cut.noFill, cut.ownBody])) h = Math.imul(h ^ char.charCodeAt(0), 16777619)
    h = Math.imul(h ^ cut.axis.charCodeAt(0), 16777619)
    h = Math.imul(h ^ Math.round(cut.lo * 1024), 16777619)
    h = Math.imul(h ^ Math.round(cut.hi * 1024), 16777619)
    if (cut.base !== undefined) h = Math.imul(h ^ 0x1f83d9ab, 16777619)
    if (cut.base !== undefined) h = Math.imul(h ^ Math.round(cut.base * 1024), 16777619)
    // The run's drawn body width shapes that filling (a truss box, not a block).
    if (cut.half !== undefined) h = Math.imul(h ^ Math.round(cut.half * 1024), 16777619)
    if (cut.noFill) h = Math.imul(h ^ 0x27d4eb2f, 16777619)
    if (cut.ownBody) h = Math.imul(h ^ 0x165667b1, 16777619)
    if (cut.finish !== undefined) {
      for (let i = 0; i < cut.finish.length; i++) h = Math.imul(h ^ cut.finish.charCodeAt(i), 16777619)
    }
    return h
  }

  /**
   * Draw the pending add-cells as their final geometry. The real chunk mesher
   * builds the rounded silhouette, but only the pending cells emit faces while
   * the whole station answers neighbour queries — so the preview is the exact
   * surface the release will add, sitting at the exact target cells. A 半墙 among
   * them is meshed half a block thick, and a block under a 楼梯 / 扶梯 is meshed
   * shaved to the run's underside, exactly as they will be once laid.
   */
  /** Native meshes in local coordinates, kept across pointer moves. */
  setQuickPreview(data: StationData, x: number, y: number, blocked: boolean, meshes:readonly THREE.Mesh[], caps?:ReadonlySet<Cell>): void {
    if (this.quickFloor !== data) {
      this.setGhost([], 'remove')
      this.buildShapeGhost(data.cells.map(c => [c.x,c.y,c.z]), undefined, data)
      this.quickFloor = data
      if(caps?.size) this.maskPortals(meshes,caps)
    }
    this.setModulePreview(data.modules,blocked,undefined,data)
    this.transformQuick(x,y,0,0)
  }

  /** Rigid motion while the handle is held. Rasterize once when the player releases. */
  transformQuick(x:number,y:number,turn:number,lift:number) {
    if (!this.quickFloor) return
    const c = Math.cos(turn), s = Math.sin(turn)
    // EquipmentPreview renders batched details in a sibling of the source group.
    for (const group of [this.ghostGroup,this.previewGroup,this.moduleDetail.batches.root]) {
      group.position.set(x+.5-(c-s)/2,y+.5-(s+c)/2,lift+.025)
      group.rotation.z = turn
    }
  }

  private buildShapeGhost(cells: Array<[number, number, number]>, thin?: ReadonlyMap<number, CellShape>, template?: StationData, axis = 0, stroke?:Tile[], shaped?:Cell[]): void {
    this.clearShapeGhost()
    if (cells.length === 0) return
    const emit = new Set<number>()
    const chunks = new Map<string, { cx: number; cy: number; cz: number; cells: Array<{ x: number; y: number; z: number }> }>()
    const added: number[] = []
    const solid = template || shaped ? new Set<number>() : this.ctx.solid
    const finishes = template ? new Map(template.cells.map(c => [packKey(c.x,c.y,c.z), c.finish ?? {}])) : this.ctx.finishes
    const put = (x: number, y: number, z: number, tile?: Cell): void => {
      const cx = Math.floor(x / CHUNK) * CHUNK, cy = Math.floor(y / CHUNK) * CHUNK
      const key = `${cx},${cy},${z}`
      let chunk = chunks.get(key)
      if (!chunk) chunks.set(key, chunk = { cx, cy, cz: z, cells: [] })
      chunk.cells.push(tile ?? { x, y, z })
    }
    const tiles = template?.cells ?? shaped ?? (stroke || axis ? cells.map(([x,y,z])=>orientedCell(x,y,z,axis)) : undefined)
    if (!template && !shaped && tiles && stroke && this.ctx.stationData) joinBlockPlans(this.ctx.stationData.cells,tiles,stroke,axis)
    for (const [idx,[x, y, z]] of cells.entries()) {
      const k = packKey(x, y, z)
      if (emit.has(k)) continue
      emit.add(k)
      put(x,y,z,tiles?.[idx])
      if (!solid.has(k)) {
        solid.add(k)
        added.push(k)
      }
    }
    // A block landing under a 楼梯 / 扶梯 carries the ground up to the truss: the
    // filling above it (`rampFillKeys`, read with the pending cells in place) is part
    // of what the release shows, so the preview draws it too.
    const fills = template ? new Set<number>() : rampFillKeys(solid, this.ctx.slopeCuts)
    for (const [x, y, z] of cells) {
      if (!fills.has(packKey(x, y, z + 1)) || emit.has(packKey(x, y, z + 1))) continue
      emit.add(packKey(x, y, z + 1))
      put(x, y, z + 1)
    }
    const mat = this.shapeGhostMaterial()
    const boundary = tiles && !template && !shaped && tiles.some(c=>c.plan) ? planBoundary(tiles, thin) : undefined
    const ghostPlanIndex = tiles && tiles.some(c => c.plan)
      ? (template || shaped
        ? buildPlanIndex(tiles, CHUNK) ?? null
        : overlayPlanIndex(stationPlanIndex(this.ctx.stationData?.cells), tiles, CHUNK) ?? null)
      : null
    try {
      for (const { cx, cy, cz, cells: visits } of chunks.values()) {
        // Sparse walls/cut runs visit only their candidates, never every empty
        // cell in each 16 x 16 course. Neighbour queries still see the station.
        const chunk = meshChunk(solid, finishes, cx, cy, cz, cz, emit, undefined, visits, thin,
          template ? undefined : this.ctx.slopeCuts, fills, undefined, undefined, undefined, undefined, boundary, ghostPlanIndex)
        for (const part of chunk.parts) {
          const geo = new THREE.BufferGeometry()
          geo.setAttribute('position', new THREE.BufferAttribute(part.positions, 3))
          geo.setAttribute('normal', new THREE.BufferAttribute(part.normals, 3))
          geo.setAttribute('color', new THREE.BufferAttribute(part.colors, 3))
          geo.setAttribute('uv', new THREE.BufferAttribute(part.uvs, 2))
          if(part.finishAxis) geo.setAttribute('finishAxis',new THREE.BufferAttribute(part.finishAxis,2))
          // The index is **not** optional. A `ChunkPart` is an indexed mesh: its vertex
          // list holds each face's own corners (a 三角's five faces are 10 vertices for
          // 6 triangles), so without this the renderer reads the list as a plain triangle
          // soup, drops its last vertex, and welds unrelated faces together — which is
          // what made the 三角 preview show a couple of its faces and lose the rest.
          // `ChunkSystem` sets it for the same parts; this is the one caller that did not.
          geo.setIndex(new THREE.BufferAttribute(part.indices, 1))
          const finish=template && part.finishAxis && this.ctx.mats.chunkFinish?.(part.finish,false,true)
          const mesh = new THREE.Mesh(geo, template ? finish || this.ctx.mats.finish(part.finish) : mat)
          mesh.frustumCulled = false
          mesh.renderOrder = 3
          this.ghostGroup.add(mesh)
        }
      }
    } finally {
      for (const k of added) solid.delete(k)
    }
    this.ghostGroup.visible = this.ghostGroup.children.length > 0
  }

  clearShapeGhost(): void {
    for (const child of [...this.ghostGroup.children]) {
      this.ghostGroup.remove(child)
      ;(child as THREE.Mesh).geometry?.dispose()
    }
  }

  private shapeGhostMaterial(): THREE.MeshStandardMaterial {
    if (!this.ghostMaterial) {
      this.ghostMaterial = new THREE.MeshStandardMaterial({
        color: 0x7fe4ff,
        emissive: 0x123a4a,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        vertexColors: true,
        roughness: 0.5,
        metalness: 0.0,
      })
    }
    return this.ghostMaterial
  }

  /**
   * Paint-tool preview (§9.5): a flat translucent quad sitting just proud of
   * every face a paint drag would colour. `colour` is the brush's own tint, so
   * the preview shows the finish, not just the rectangle. A **半墙** is the one
   * surface that is not on its cell's boundary: its panel is half a block thick,
   * so the quad for the face looking across the cell's clear half sits on the
   * panel itself, half a block in — the same place the brush will paint. A
   * **三角**'s slope is the other: it is a face of the piece, so the quad goes on
   * the sawn diagonal (`wedgeSlope`) rather than a metre above it on the cell's
   * ceiling, where it would promise a surface that is not there. A compound cut
   * may present two surfaces in one slot (an outer face and an inner one, or two
   * rows), so it takes one quad per surface.
   */
  private faceGhostTriCaps: Array<{ cell: [number, number, number]; corner: [number, number] }> = []

  private ensureFaceGhostCapacity(required: number, preserveExisting: boolean): THREE.InstancedMesh {
    const prevCount = this.faceGhost && this.faceGhost.visible ? this.faceGhost.count : 0
    if (this.faceGhost && required > this.faceGhostCapacity) {
      const old = this.faceGhost
      while (this.faceGhostCapacity < required) this.faceGhostCapacity *= 2
      const g = new THREE.PlaneGeometry(1, 1)
      const m = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide })
      const next = new THREE.InstancedMesh(g, m, this.faceGhostCapacity)
      next.renderOrder = 4
      next.frustumCulled = false
      if (preserveExisting && prevCount > 0) {
        const mat = new THREE.Matrix4()
        const col = new THREE.Color()
        for (let i = 0; i < prevCount; i++) {
          old.getMatrixAt(i, mat)
          next.setMatrixAt(i, mat)
          if (old.instanceColor) {
            old.getColorAt(i, col)
            next.setColorAt(i, col)
          }
        }
        next.count = prevCount
      }
      old.removeFromParent()
      old.geometry.dispose()
      ;(old.material as THREE.Material).dispose()
      old.dispose()
      this.faceGhost = next
      this.ctx.scene.add(this.faceGhost)
      return this.faceGhost
    }
    if (!this.faceGhost) {
      while (this.faceGhostCapacity < required) this.faceGhostCapacity *= 2
      const g = new THREE.PlaneGeometry(1, 1)
      const m = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide })
      this.faceGhost = new THREE.InstancedMesh(g, m, this.faceGhostCapacity)
      this.faceGhost.renderOrder = 4
      this.faceGhost.frustumCulled = false
      this.ctx.scene.add(this.faceGhost)
    }
    return this.faceGhost
  }

  /** Follow the actual bed, including its fractional anchor and turnout tangents. */
  setTrackFaceGhost(track:TrackModule,face:Face|null,colour:number) {
    this.clearFaceGhost()
    const d=track.d ?? 1, cy=(d-1)/2
    const steps=track.diversion ? Math.ceil(track.w*2) : 1
    const point=(i:number,side:number):[number,number]=>{
      const x=track.w*i/steps-.5
      const {shift,slope}=turnoutAt(track,x)
      const offset=side*d/2/Math.hypot(1,slope)
      const [u,v]=railPoint(track,x-offset*slope,cy+shift+offset)
      return [u+.5,v+.5]
    }
    const sides:Face[]=['e','n','w','s']
    const local=face && sides.includes(face) ? sides[(sides.indexOf(face)+4-normRot(track.rot))%4] : face
    const points:number[]=[]
    for(let i=0;i<steps;i++) {
      const plan:NonNullable<Cell['plan']>=[...point(i,-1),...point(i+1,-1),...point(i+1,1),...point(i,1)]
      planFaces({x:0,y:0,z:track.z-1,plan},(f,a,b,c,n)=>{
        if ((f==='w' && i>0) || (f==='e' && i+1<steps)) return
        for(const [x,y,z] of [a,b,c]) points.push(x+n[0]*.008,y+n[1]*.008,z+n[2]*.008)
      },local ?? undefined)
    }
    this.drawPlans(points,colour,this.planPaint)
  }

  setFaceGhost(
    cells: Array<[number, number, number]>,
    face: Face,
    colour: number,
    liftAboveSurfaces = false,
    groundFaces?: readonly GroundFaceTarget[],
  ): void {
    this.clearFaceGhost()
    this.appendFaceGhost(cells, face, colour, liftAboveSurfaces, groundFaces)
  }

  /** Draw arbitrary world-space convex polygons as a flat top-face brush ghost. */
  setPolygonFaceGhost(
    polys: ReadonlyArray<{ poly: readonly [number, number][]; z: number }>,
    colour: number,
  ): void {
    this.clearFaceGhost()
    if (polys.length === 0) return
    const points: number[] = []
    for (let i = 0; i < polys.length; i++) {
      const { poly, z } = polys[i]!
      if (poly.length < 3) continue
      const gz = z + 0.025
      const p0 = poly[0]!
      for (let j = 1; j < poly.length - 1; j++) {
        const p1 = poly[j]!, p2 = poly[j + 1]!
        points.push(p0[0], p0[1], gz, p1[0], p1[1], gz, p2[0], p2[1], gz)
      }
    }
    if (points.length > 0) this.drawPlans(points, colour, this.planPaint)
  }

  /**
   * Highlight one exterior face (or all six faces when `face === null`) of an
   * arbitrary world-space box — used by the 材质 brush on tunnel casings and
   * track beds to show which face is about to change.
   */
  setBoxFaceGhost(
    bounds: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number },
    face: Face | null,
    colour: number,
  ): void {
    this.clearFaceGhost()
    const faces: readonly Face[] = face === null ? ['n', 's', 'e', 'w', 'top', 'bottom'] : [face]
    const sx = bounds.x1 - bounds.x0
    const sy = bounds.y1 - bounds.y0
    const sz = bounds.z1 - bounds.z0
    if (sx <= 0 || sy <= 0 || sz <= 0) return
    const cx = (bounds.x0 + bounds.x1) / 2
    const cy = (bounds.y0 + bounds.y1) / 2
    const cz = (bounds.z0 + bounds.z1) / 2
    const ghost = this.ensureFaceGhostCapacity(faces.length, false)
    const q = new THREE.Quaternion()
    const mat = new THREE.Matrix4()
    const col = new THREE.Color(colour)
    const pos = new THREE.Vector3()
    const scale = new THREE.Vector3(1, 1, 1)
    const az = new THREE.Vector3()
    const pad = 0.008
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i]!
      const [nx, ny, nz] = FACE_NORMAL[f]
      q.setFromUnitVectors(FACE_UP, az.set(nx, ny, nz))
      if (nz !== 0) {
        pos.set(cx, cy, nz > 0 ? bounds.z1 + pad : bounds.z0 - pad)
        scale.set(sx, sy, 1)
      } else if (nx !== 0) {
        pos.set(nx > 0 ? bounds.x1 + pad : bounds.x0 - pad, cy, cz)
        scale.set(sz, sy, 1)
      } else {
        pos.set(cx, ny > 0 ? bounds.y1 + pad : bounds.y0 - pad, cz)
        scale.set(sx, sz, 1)
      }
      mat.compose(pos, q, scale)
      ghost.setMatrixAt(i, mat)
      ghost.setColorAt(i, col)
    }
    ghost.count = faces.length
    ghost.visible = true
    ghost.instanceMatrix.needsUpdate = true
    if (ghost.instanceColor) ghost.instanceColor.needsUpdate = true
  }

  /**
   * Append a progressive batch of face-ghost cells (and optional derived
   * oriented `z = 0` ground-face tiles) onto the active instanced mesh without
   * clearing or recomputing earlier batches.
   */
  appendFaceGhost(
    cells: Array<[number, number, number]>,
    face: Face,
    colour: number,
    liftAboveSurfaces = false,
    groundFaces?: readonly GroundFaceTarget[],
  ): void {
    if (cells.length === 0 && (!groundFaces || groundFaces.length === 0)) return
    const caps: Array<{ cell: [number, number, number]; corner: [number, number] }> = []
    const entries: Array<{ cell: [number, number, number]; shape: CellShape | undefined; patch: CutPaintPatch | null }> = []
    const data = this.ctx.stationData
    const planIdx = data ? stationPlanIndex(data.cells) : undefined
    const plans = planIdx?.planByKey
    const gfField = data && (face === 'top' || face === 'bottom')
      ? buildGroundFaceField(data.cells, data.modules, data.floors, data.levelBase, data.storeyHeight)
      : null
    const gfLayer = gfField ? gfField[face as 'top' | 'bottom'] : null
    const points: number[] = []
    const pushCapPolys = (polys: readonly PlanPolygon[], zPlane: number, isTop: boolean): void => {
      for (const poly of polys) {
        if (poly.length < 3) continue
        const [x0, y0] = poly[0]!
        for (let i = 1; i + 1 < poly.length; i++) {
          const [x1, y1] = poly[i]!, [x2, y2] = poly[i + 1]!
          if (isTop) points.push(x0, y0, zPlane, x1, y1, zPlane, x2, y2, zPlane)
          else points.push(x0, y0, zPlane, x2, y2, zPlane, x1, y1, zPlane)
        }
      }
    }
    const occludersAt = (x0: number, y0: number, x1: number, y1: number, nz: number, isTop: boolean): PlanPolygon[] => {
      const occ: PlanPolygon[] = []
      if (planIdx) {
        for (const e of planIdx.entriesInBox(x0, y0, x1, y1, nz)) {
          if (!this.ctx.solid.has(e.key)) continue
          const s = this.ctx.thinSides.get(e.key)
          if (s?.kind === 'triangle' && s.triangle !== 'plan') {
            if (isTop && s.triangle !== 'upper') continue
            if (!isTop && s.triangle !== 'lower') continue
          }
          for (const poly of e.polys) occ.push(poly)
        }
      }
      const bx0 = Math.floor(x0 - 0.05), bx1 = Math.floor(x1 + 0.05)
      const by0 = Math.floor(y0 - 0.05), by1 = Math.floor(y1 + 0.05)
      for (let bx = bx0; bx <= bx1; bx++) {
        for (let by = by0; by <= by1; by++) {
          const bk = packKey(bx, by, nz)
          if (planIdx?.planByKey.has(bk) || !this.ctx.solid.has(bk)) continue
          const s = this.ctx.thinSides.get(bk)
          if (s?.kind === 'triangle' && s.triangle !== 'plan') {
            if (isTop && s.triangle !== 'upper') continue
            if (!isTop && s.triangle !== 'lower') continue
          }
          if (s && !(s.kind === 'triangle' && s.triangle !== 'plan')) {
            for (const path of shapeFootprints([0, 0, 1, 0, 1, 1, 0, 1], s)) {
              const poly: PlanPolygon = []
              for (let k = 0; k < path.length; k += 2) poly.push([bx + path[k]!, by + path[k + 1]!])
              occ.push(poly)
            }
          } else {
            occ.push([[bx, by], [bx + 1, by], [bx + 1, by + 1], [bx, by + 1]])
          }
        }
      }
      return occ
    }
    if (groundFaces && groundFaces.length > 0 && gfLayer && (face === 'top' || face === 'bottom')) {
      const isTop = face === 'top'
      const nz = GROUND_Z + (isTop ? 1 : -1)
      for (const target of groundFaces) {
        if (target.face !== face) continue
        const tile = gfLayer.byKey.get(groundFaceKey(target.face, axisDegrees(target.axis), target.x, target.y))
        if (!tile) continue
        const occ = occludersAt(tile.x0, tile.y0, tile.x1, tile.y1, nz, isTop)
        const rem = occ.length > 0 ? subtractPolygons(tile.polys, occ) : tile.polys
        if (rem.length === 0) continue
        const lift = liftAboveSurfaces && isTop && data
          ? zoneSurfaceLift(data.modules, Math.floor(tile.cx), Math.floor(tile.cy), GROUND_Z)
          : 0
        pushCapPolys(rem, isTop ? GROUND_Z + 1.006 + lift : GROUND_Z - 0.006, isTop)
      }
    }
    for (const cell of cells) {
      const tile=plans?.get(packKey(...cell))
      if (tile) {
        const lift=liftAboveSurfaces && face==='top' && data ? zoneSurfaceLift(data.modules,...cell) : 0
        this.collectPlan(points,tile,face,lift)
        continue
      }
      if (
        cell[2] === GROUND_Z &&
        (face === 'top' || face === 'bottom') &&
        gfLayer &&
        gfLayer.hasTileNear(cell[0], cell[1])
      ) {
        const [gx, gy] = cell
        const isTop = face === 'top'
        const basePoly: PlanPolygon = [[gx, gy], [gx + 1, gy], [gx + 1, gy + 1], [gx, gy + 1]]
        const occ = occludersAt(gx, gy, gx + 1, gy + 1, GROUND_Z + (isTop ? 1 : -1), isTop)
        for (const t of gfLayer.tilesInBox(gx, gy, gx + 1, gy + 1)) {
          for (const poly of t.polys) occ.push(poly)
        }
        const rem = occ.length > 0 ? subtractPolygons([basePoly], occ) : [basePoly]
        if (rem.length > 0) {
          const lift = liftAboveSurfaces && isTop && data ? zoneSurfaceLift(data.modules, gx, gy, GROUND_Z) : 0
          pushCapPolys(rem, isTop ? GROUND_Z + 1.006 + lift : GROUND_Z - 0.006, isTop)
        }
        continue
      }
      const shape = this.ctx.thinSides.get(packKey(cell[0], cell[1], cell[2]))
      if (shape?.kind === 'cuts') {
        for (const patch of cutPaintPatches(shape.mask, face)) entries.push({ cell, shape, patch })
      } else if (shape?.kind === 'triangle' && shape.triangle === 'plan' && (face === 'top' || face === 'bottom')) {
        caps.push({ cell, corner: planTriangleCorner(shape.side) })
      } else entries.push({ cell, shape, patch: null })
    }
    this.drawPlans(points,colour,this.planPaint)
    if (caps.length > 0) {
      this.faceGhostTriCaps.push(...caps)
      this.showTriangularFaceGhost(this.faceGhostTriCaps, face === 'top', colour)
    }
    if (entries.length === 0) return
    const offset = this.faceGhost && this.faceGhost.visible ? this.faceGhost.count : 0
    const n = entries.length
    const ghost = this.ensureFaceGhostCapacity(offset + n, offset > 0)
    const [nx, ny, nz] = FACE_NORMAL[face]
    const q = new THREE.Quaternion()
    const mat = new THREE.Matrix4()
    const col = new THREE.Color(colour)
    const pos = new THREE.Vector3()
    const scale = new THREE.Vector3(1, 1, 1)
    const ax = new THREE.Vector3()
    const ay = new THREE.Vector3()
    const az = new THREE.Vector3()
    for (let i = 0; i < n; i++) {
      const { cell: [x, y, z], shape, patch } = entries[i]
      if (isTriangleShape(shape) && triangleSlopeFace(shape.triangle, shape.side) === face) {
        const plane = wedgeSlope(shape.triangle, shape.side)
        pos.set(x + 0.5 + plane.normal[0] * 0.005, y + 0.5 + plane.normal[1] * 0.005, z + 0.5 + plane.normal[2] * 0.005)
        ax.set(plane.along[0], plane.along[1], plane.along[2])
        ay.set(plane.ridge[0], plane.ridge[1], plane.ridge[2])
        az.set(plane.normal[0], plane.normal[1], plane.normal[2])
        q.setFromRotationMatrix(mat.makeBasis(ax, ay, az))
        scale.set(Math.SQRT2, 1, 1)
      } else if (patch !== null) {
        const off = patch.inner ? 0.005 : 0.505
        q.setFromUnitVectors(FACE_UP, az.set(nx, ny, nz))
        if (face === 'top' || face === 'bottom') {
          pos.set(x + (patch.x0 + patch.x1) / 2, y + (patch.y0 + patch.y1) / 2, z + 0.5 + nz * off)
          scale.set(patch.x1 - patch.x0, patch.y1 - patch.y0, 1)
        } else if (nx !== 0) {
          pos.set(x + 0.5 + nx * off, y + (patch.x0 + patch.x1) / 2, z + 0.5)
          scale.set(1, patch.x1 - patch.x0, 1)
        } else {
          pos.set(x + (patch.x0 + patch.x1) / 2, y + 0.5 + ny * off, z + 0.5)
          scale.set(patch.x1 - patch.x0, 1, 1)
        }
      } else {
        const inset = isHalfWallShape(shape) && face === halfWallInnerFace(shape.side) ? HALF_WALL_T : 0
        const off = 0.505 - inset
        const lift = liftAboveSurfaces && face === 'top' && this.ctx.stationData ? zoneSurfaceLift(this.ctx.stationData.modules, x, y, z) : 0
        pos.set(x + 0.5 + nx * off, y + 0.5 + ny * off, z + 0.5 + nz * off + lift)
        q.setFromUnitVectors(FACE_UP, az.set(nx, ny, nz))
        scale.set(1, 1, 1)
        const bounds = wallShapeBounds(shape)
        if (bounds) {
          const width = bounds.x1 - bounds.x0, depth = bounds.y1 - bounds.y0
          pos.x = x + (nx > 0 ? bounds.x1 + 0.005 : nx < 0 ? bounds.x0 - 0.005 : (bounds.x0 + bounds.x1) / 2)
          pos.y = y + (ny > 0 ? bounds.y1 + 0.005 : ny < 0 ? bounds.y0 - 0.005 : (bounds.y0 + bounds.y1) / 2)
          scale.set(nx !== 0 ? 1 : width, nx !== 0 || nz !== 0 ? depth : 1, 1)
        }
      }
      mat.compose(pos, q, scale)
      ghost.setMatrixAt(offset + i, mat)
      ghost.setColorAt(offset + i, col)
    }
    ghost.count = offset + n
    ghost.visible = true
    ghost.instanceMatrix.needsUpdate = true
    if (ghost.instanceColor) ghost.instanceColor.needsUpdate = true
  }

  /**
   * Preview multiple `(cell, face)` quads at once — used by `整块` (whole-volume)
   * paint mode to highlight every exposed face of a detected rectangular cuboid.
   */
  setMultiFaceGhost(targets: ReadonlyArray<{ cell: [number, number, number]; face: Face }>, colour: number): void {
    this.clearFaceGhost()
    this.appendMultiFaceGhost(targets, colour)
  }

  /**
   * Append a progressive batch of multi-face volume targets without clearing or
   * recomputing earlier batches.
   */
  appendMultiFaceGhost(targets: ReadonlyArray<{ cell: [number, number, number]; face: Face }>, colour: number): void {
    const plans=plannedCells(this.ctx.stationData?.cells)
    if(plans?.size) {
      const points:number[]=[]
      targets=targets.filter(({cell,face})=>{
        const tile=plans.get(packKey(...cell))
        if(tile) this.collectPlan(points,tile,face)
        return !tile
      })
      this.drawPlans(points,colour,this.planPaint)
    }
    const n = targets.length
    if (n === 0) return
    const offset = this.faceGhost && this.faceGhost.visible ? this.faceGhost.count : 0
    const ghost = this.ensureFaceGhostCapacity(offset + n, offset > 0)
    const q = new THREE.Quaternion()
    const mat = new THREE.Matrix4()
    const col = new THREE.Color(colour)
    const pos = new THREE.Vector3()
    const scale = new THREE.Vector3(1, 1, 1)
    const az = new THREE.Vector3()
    for (let i = 0; i < n; i++) {
      const { cell: [x, y, z], face } = targets[i]
      const [nx, ny, nz] = FACE_NORMAL[face]
      pos.set(x + 0.5 + nx * 0.505, y + 0.5 + ny * 0.505, z + 0.5 + nz * 0.505)
      q.setFromUnitVectors(FACE_UP, az.set(nx, ny, nz))
      mat.compose(pos, q, scale)
      ghost.setMatrixAt(offset + i, mat)
      ghost.setColorAt(offset + i, col)
    }
    ghost.count = offset + n
    ghost.visible = true
    ghost.instanceMatrix.needsUpdate = true
    if (ghost.instanceColor) ghost.instanceColor.needsUpdate = true
  }

  private showTriangularFaceGhost(caps: Array<{ cell: [number, number, number]; corner: [number, number] }>, top: boolean, colour: number): void {
    if (!this.triangularFaceGhost || this.triangularFaceGhost.instanceMatrix.count < caps.length) {
      const old = this.triangularFaceGhost
      old?.removeFromParent()
      old?.dispose()
      old?.geometry.dispose()
      old?.material.dispose()
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
      const material = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide })
      this.triangularFaceGhost = new THREE.InstancedMesh(geometry, material, Math.max(GHOST_MAX, caps.length))
      this.triangularFaceGhost.renderOrder = 4
      this.triangularFaceGhost.frustumCulled = false
      this.ctx.scene.add(this.triangularFaceGhost)
    }
    const ghost = this.triangularFaceGhost
    const matrix = new THREE.Matrix4()
    caps.forEach(({ cell: [x, y, z], corner: [cx, cy] }, i) => {
      // Reflect the cap about the cell centre by rotating it in its own plane.
      matrix.set(1 - 2 * cx, 0, 0, x + cx, 0, 1 - 2 * cy, 0, y + cy,
        0, 0, (1 - 2 * cx) * (1 - 2 * cy), z + (top ? 1.005 : -0.005), 0, 0, 0, 1)
      ghost.setMatrixAt(i, matrix)
    })
    ghost.material.color.setHex(colour)
    ghost.count = caps.length
    ghost.visible = true
    ghost.instanceMatrix.needsUpdate = true
  }

  clearFaceGhost(): void {
    this.clearPlans(this.planPaint)
    this.faceGhostTriCaps.length = 0
    if (this.faceGhost) {
      this.faceGhost.count = 0
      this.faceGhost.visible = false
    }
    if (this.triangularFaceGhost) {
      this.triangularFaceGhost.count = 0
      this.triangularFaceGhost.visible = false
    }
  }

  /**
   * Hover preview for the module tool: a translucent copy of the exact piece a
   * click would place at the hovered cell, so the release is not a surprise. A
   * wide stair is several lane pieces in one placement, so this takes a list. The
   * model is built through the same factory as a placed module and then every
   * surface is swapped for a faded clone; passing `null` clears it.
   */
  setModulePreview(mod: Module | readonly Module[] | null, blocked = false, tintOverride?: number, template?: StationData): void {
    const mods = mod ? (Array.isArray(mod) ? mod : [mod]) : []
    const first = mods[0]
    const uniformRoof = first !== undefined && first.type === 'roof' && mods.every(piece => piece.type === 'roof'
      && piece.w === first.w && piece.d === first.d && piece.rot === first.rot
      && piece.cfg.variant === first.cfg.variant && piece.cfg.plateSnap === first.cfg.plateSnap
      && piece.cfg.finish === first.cfg.finish && piece.cfg.bottomFinish === first.cfg.bottomFinish)
    let key = ''
    if (mods.length > 0) {
      if (uniformRoof && mods.length > 1) {
        let h = 2166136261
        for (const piece of mods) {
          h = Math.imul(h ^ (piece.x + 4096), 16777619)
          h = Math.imul(h ^ (piece.y + 4096), 16777619)
          h = Math.imul(h ^ (piece.z + 4096), 16777619)
        }
        key = `${this.movingModuleId ?? ''}:roof-batch:${mods.length}:${h >>> 0}:${moduleGhostKey(first)}:${blocked ? 'x' : '-'}:${tintOverride ?? ''}`
      } else {
        key = `${this.movingModuleId ?? ''}:${mods.map(moduleGhostKey).join('|')}:${blocked ? 'x' : '-'}:${tintOverride ?? ''}`
      }
    }
    const document = template ?? this.ctx.stationData
    if (key === this.previewKey && this.previewStation === document) return
    this.clearModulePreview()
    this.previewKey = key
    this.previewStation = document
    if (mods.length === 0 || !this.ctx.stationData) return
    this.modulePreviewMaterials.begin()
    // Coupled previews see their own candidates: wide stair lanes join their
    // steps exactly as they will once placed. Ordinary props reuse the station
    // document so support indexes survive movement to the next pointer cell.
    const data = template ?? this.previewDocument.resolve(this.ctx.stationData, mods, this.movingModuleId)
    const ctx = this.modelContext(data, mods, true, this.previewOwnedMats)
    const tint = blocked ? MODULE_GHOST_BAD : template ? null : tintOverride === undefined ? MODULE_GHOST_TINT : new THREE.Color(tintOverride)
    // Hover and a full run share the instanced shader, so the first movement
    // does not compile a second program after the single-tile hover (§9.5).
    if (uniformRoof) {
      const source = buildModule(first, ctx)
      if (source) {
        batchStaticModule(source, first.type)
        this.tintModuleGhost(source, first, tint, 0.72, this.previewMats, this.previewBases,
          (material) => this.sceneOwns(material), this.modulePreviewMaterials)
        const root = instanceRoofPreview(source, mods)
        root.userData.previewInstances = true
        this.describePreview(root, first)
        const uniqueZs = new Set<number>()
        for (const piece of mods) uniqueZs.add(piece.z)
        const levelSet = new Set<number>()
        for (const z of uniqueZs) {
          for (const lz of moduleLevels(z === first.z ? first : { ...first, z }, this.ctx.levelBase, this.ctx.storeyHeight)) levelSet.add(lz)
        }
        root.userData.levelZs = [...levelSet]
        for (const mesh of root.children) mesh.userData.previewLevels = moduleLevels({ ...first, z: mesh.userData.previewModuleZ }, this.ctx.levelBase, this.ctx.storeyHeight)
        this.previewGroup.add(root)
      }
      this.previewGroup.visible = true
      this.moduleDetail.sync()
      return
    }
    const replacedSurfaceIds = new Set<string>()
    let surfaceTiles: Map<string, Module> | null = null
    for (const piece of mods) {
      if (isOutdoorSurface(piece)) {
        surfaceTiles ??= outdoorSurfaceIndex(this.ctx.stationData.modules).tilesByAxis
        const existing = surfaceTiles.get(surfaceAxisKey(piece.x, piece.y, piece.z, piece.axis ?? 0))
        if (existing && existing.id !== piece.id && !sameOutdoorSurface(existing, piece)) {
          replacedSurfaceIds.add(existing.id)
        }
      }
      const removingTunnel = blocked && piece.type === 'track' && hasRoundTunnel(piece)
        && this.ctx.stationData.modules.some(placed => placed === piece)
      let group: THREE.Object3D | null
      if (removingTunnel && piece.type === 'track') {
        // An erase highlight only needs the extent of the placed casing. Building the full
        // track, concrete rings and cable runs again stalls the first pointer event.
        const b = tunnelBounds(piece, data.modules)
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0), ctx.mats.white)
        mesh.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2)
        group = new THREE.Group().add(mesh)
      } else {
        group = buildModule(piece, ctx)
      }
      if (!group) continue
      if (!removingTunnel) batchStaticModule(group, piece.type)
      this.describePreview(group, piece)
      const rig = group.userData.clockRig as ClockRig | undefined
      if (rig) this.clocks.previewRigs.push(rig)
      this.tintModuleGhost(group, piece, tint, 0.72, this.previewMats, this.previewBases, (m) => this.sceneOwns(m), this.modulePreviewMaterials)
      this.previewGroup.add(group)
    }
    this.modules?.surfaces.setHiddenIds(replacedSurfaceIds.size > 0 ? replacedSurfaceIds : null)
    this.previewGroup.visible = true
    this.moduleDetail.sync()
  }

  private describePreview(root: THREE.Object3D, module: Module): void {
    root.userData.moduleType = module.type
    root.userData.levelZs = moduleLevels(module, this.ctx.levelBase, this.ctx.storeyHeight)
    root.userData.groundBand = this.ctx.groundOf.get(`${module.x},${module.y}`)
  }

  /** Called against the final draw camera, just like placed equipment batches. */
  updateDetail(camera: THREE.Camera, viewportHeight: number): void {
    const equipment = this.modules?.batches?.equipmentDetailEnabled ?? true
    this.moduleDetail.update(this.ctx, camera, viewportHeight, equipment)
    this.fenceDetail.update(this.ctx, camera, viewportHeight, equipment)
  }

  /** Every model preview shares document, neighbour-overlay and plate ownership. */
  private modelContext(data: StationData, candidates: readonly Module[], preview: boolean, owned: THREE.Material[]): ModuleContext {
    const ctx: ModuleContext = {
      detail: this.ctx.graphicsQuality ?? 'high',
      mats: this.ctx.modelMats,
      ads: this.ctx.ads,
      data,
      trackCells: this.ctx.trackCellSet,
      finish: (id) => this.ctx.mats.finish(id),
      preview,
      previewCandidates: candidates,
      tvPlate: (id, x, y) => this.plates.makeTvPlate(id, x, y),
      tvPairSlot: (id) => tvPairSlot(id, modelNeighbours({ data, previewCandidates: candidates }, 'tv')),
      signFace: (id, layout, face, panel, bg) => this.plates.makeSignPlate(id, layout, face, panel, bg),
      calligraphyFace: (id, spec) => this.plates.makeCalligraphyPlate(id, spec),
      lineMapFace: (id, panel) => this.plates.makeLineMapPlate(id, panel),
      owned,
    }
    if (candidates.some(m => m.type === 'fence')) {
      ctx.fenceConnections = mergeFenceConnectionIndex(fenceConnectionIndex(data.modules), fenceConnectionIndex(candidates))
    }
    return ctx
  }

  /**
   * The shared model kit, as an ownership test. Built once, on first use: the kit
   * is a fixed set of materials, and rebuilding it per hover was a per-pointer-move
   * cost. `MaterialSet` answers for itself through `owns`, which is why a finish the
   * ghost **just minted** for its own cells counts as the scene's and is never
   * pushed onto a preview's disposal list.
   */
  private kitMats: WeakSet<THREE.Material> | null = null
  private sceneOwns(mat: THREE.Material): boolean {
    if (this.ctx.mats.owns(mat)) return true
    // A printed plate: the material wraps a texture the plate system mints and keeps
    // for the sign it is drawn on, so it is not the ghost's to dispose either.
    if (this.plates.ownsTexture((mat as THREE.MeshBasicMaterial).map)) return true
    let kit = this.kitMats
    if (!kit) {
      kit = new WeakSet<THREE.Material>()
      for (const value of Object.values(this.ctx.modelMats)) {
        if (Array.isArray(value)) for (const m of value as THREE.Material[]) kit.add(m)
        else kit.add(value as THREE.Material)
      }
      this.kitMats = kit
    }
    return kit.has(mat)
  }

  /**
   * Swap every surface of a module group for a translucent ghost, and hand back the
   * map it built so a caller can reuse one ghost per base material.
   *
   * `tinted` is the colour a ghost is washed toward, or null to leave the materials'
   * own colours alone (the fence drag does not tint). `sceneOwns` answers whether a
   * base material belongs to the scene (the shared kit, or anything `MaterialSet`
   * minted); a base it does not own is module-local — a printed sign, say — and is
   * pushed onto `bases` for the caller to dispose when the preview moves on.
   *
   * **A lit face keeps its own sidedness.** A 装饰 screen prints its artwork out of the
   * front of a plane only (`render/adArt.ts`), and a ghost that forced
   * `DoubleSide` — as the rest of the piece wants, so a translucent shape reads from
   * every angle — would print the campaign out of the back of the screen again. The
   * one thing R has to make obvious is which way the piece will face, and a back that
   * shows content cannot say. So a mesh the model already marked single-sided stays
   * single-sided, and the ghost shows the screen's own black housing from behind.
   */
  private tintModuleGhost(
    group: THREE.Object3D,
    mod: Module,
    tint: THREE.Color | null,
    opacity: number,
    owned: THREE.Material[],
    bases: THREE.Material[],
    sceneOwns: (mat: THREE.Material) => boolean,
    cache?: PreviewMaterialCache,
  ): Map<THREE.Material, THREE.Material> {
    const ghostOf = new Map<string, THREE.Material>()
    const xray = mod.type === 'track' && !!mod.cfg?.tunnel
    const realisticBridge = mod.type === 'track' && !!mod.cfg?.bridge
    const portalCut = group.userData.previewPortalCut === true
    const tintedMaterial = (
      base: THREE.Material,
      meshOpacity: number,
      meshTint: THREE.Color | null,
      depthWrite = false,
      tintStrength = 0.72,
    ): THREE.Material => {
      const key = `${base.uuid}:${meshOpacity}:${meshTint ? meshTint.getHex() : 'none'}:${depthWrite ? 1 : 0}:${tintStrength}`
      let ghost = ghostOf.get(key)
      if (!ghost) {
        const retained = cache && meshTint && sceneOwns(base)
        ghost = retained
          ? cache.get(base, meshTint, meshOpacity, xray ? false : base.depthTest, depthWrite, tintStrength)
          : base.clone()
        const any = ghost as THREE.MeshStandardMaterial
        any.transparent = true
        any.opacity = meshOpacity
        any.depthWrite = depthWrite
        if (!depthWrite) {
          if (any.side !== THREE.FrontSide) any.side = THREE.DoubleSide
          // Pull translucent hover/selection overlays ahead of coincident placed meshes so they never z-fight.
          any.polygonOffset = true
          any.polygonOffsetFactor = -2
          any.polygonOffsetUnits = -2
        }
        // Bored tunnels pass through solid rock/walls, so their ghost ignores depth;
        // surface platforms and bridges stay depth-tested to avoid parallax misalignment.
        if (xray) any.depthTest = false
        if (!retained && meshTint && any.color && tintStrength > 0) any.color = any.color.clone().lerp(meshTint, tintStrength)
        ghostOf.set(key, ghost)
        if (!retained) owned.push(ghost)
        // A factory material may be shared scene-wide; a module-local one is the
        // caller's to dispose when the preview moves on.
        if (!sceneOwns(base)) bases.push(base)
      }
      return ghost
    }
    const isBlocked = tint !== null && tint.getHex() === MODULE_GHOST_BAD.getHex()
    const realisticOkTint = new THREE.Color(0x56c2ff)
    group.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      const portalRole = mesh.userData.previewPortalRole as string | undefined
      if (portalRole === 'mask') {
        mesh.renderOrder = 5
        mesh.frustumCulled = false
        return
      }
      if (portalRole === 'depth-reset') {
        mesh.renderOrder = 6
        mesh.frustumCulled = false
        return
      }
      const isOverlay = portalRole === 'overlay' || typeof mesh.userData.previewOpacity === 'number' || typeof mesh.userData.previewTint === 'number'
      const firstBase = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
      if (realisticBridge && !isOverlay && !firstBase?.transparent) {
        const solidOpacity = portalCut ? 1.0 : 0.90
        const solidTint = isBlocked ? MODULE_GHOST_BAD : realisticOkTint
        const solidStrength = isBlocked ? 0.72 : 0.12
        mesh.material = Array.isArray(mesh.material)
          ? mesh.material.map((m) => tintedMaterial(m, solidOpacity, solidTint, true, solidStrength))
          : tintedMaterial(mesh.material, solidOpacity, solidTint, true, solidStrength)
        mesh.renderOrder = 7
        mesh.frustumCulled = false
        return
      }
      const hasBlockedTint = typeof mesh.userData.previewBlockedTint === 'number'
      const customOpacity = typeof mesh.userData.previewOpacity === 'number' ? mesh.userData.previewOpacity : opacity
      const meshOpacity = isBlocked && typeof mesh.userData.previewTint === 'number' && !hasBlockedTint ? Math.min(customOpacity, 0.30) : customOpacity
      const meshTint = isBlocked
        ? (hasBlockedTint ? new THREE.Color(mesh.userData.previewBlockedTint) : tint)
        : (typeof mesh.userData.previewTint === 'number' ? new THREE.Color(mesh.userData.previewTint) : tint)
      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map((m) => tintedMaterial(m, meshOpacity, meshTint))
        : tintedMaterial(mesh.material, meshOpacity, meshTint)
      mesh.renderOrder = realisticBridge ? 8 : 5
      mesh.frustumCulled = false
    })
    return new Map()
  }

  /** Drop the hover preview's geometry and the materials/geometries it owns. */
  clearModulePreview(): void {
    this.previewGroup.position.set(0,0,0)
    this.previewGroup.rotation.z = 0
    this.moduleDetail.batches.root.position.set(0,0,0)
    this.moduleDetail.batches.root.rotation.z = 0
    this.modules?.surfaces?.setHiddenIds(null)
    this.moduleDetail.clear()
    if(this.roadNodes)this.roadNodes.visible=false
    for (const child of [...this.previewGroup.children]) {
      disposeObject(child)
      this.previewGroup.remove(child)
    }
    this.releaseMaterials(this.previewMats, this.previewBases, this.previewOwnedMats)
    this.modulePreviewMaterials.release()
    this.previewGroup.visible = false
    this.previewKey = ''
    this.previewStation = null
    // The hands that went with it: a rig is a pivot inside the group just dropped, so the clock
    // system must not keep turning one.
    this.clocks.previewRigs.length = 0
  }

  /** Builder-owned bases can also occur in the tint list. Release each resource
   * exactly once; printed station textures keep their normal scene owner. */
  private releaseMaterials(tinted: THREE.Material[], bases: THREE.Material[], built: THREE.Material[]): void {
    const maps = new Set<THREE.Texture>()
    for (const material of built) {
      const map = (material as THREE.MeshBasicMaterial).map
      if (map && !this.plates.ownsTexture(map)) maps.add(map)
    }
    for (const map of maps) map.dispose()
    for (const material of new Set([...tinted, ...bases, ...built])) material.dispose()
    tinted.length = 0; bases.length = 0; built.length = 0
  }

  /**
   * Live preview for the 围栏 drag. Unlike a single-module hover, a fence's shape
   * depends on its neighbours, so only adjacent existing fences are rebuilt.
   * Dragging up to an existing end removes its cap and end post live, while new
   * panels draw translucent. Only the replaced committed panels are masked.
   * Passing `null` (or an empty list) clears it.
   */
  setFencePreview(mods: Module[] | null, blocked = false): void {
    const list = mods ?? []
    const key = list.length === 0 ? '' : `${blocked ? 'x' : '-'}|${list.map(moduleGhostKey).join(';')}`
    if (key === this.fencePreviewKey && this.fencePreviewStation === this.ctx.stationData) return
    this.clearFencePreview()
    this.fencePreviewKey = key
    this.fencePreviewStation = this.ctx.stationData
    if (list.length === 0 || !this.ctx.stationData) return
    this.fencePreviewMaterialsCache.begin()
    const placed = fenceConnectionIndex(this.ctx.stationData.modules)
    const neighbours = new Set<Extract<Module, { type: 'fence' }>>()
    for (const mod of list) {
      if (mod.type !== 'fence') continue
      const isBarrier = !!noiseBarrierVariant(mod)
      const axis = mod.axis ?? 0
      const modVariant = isBarrier ? '' : fenceSubVariant(mod)
      const [mu, mv] = axis ? axisAddress(axis, [mod.x, mod.y, mod.z], true) : [mod.x, mod.y]
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const [nx, ny] = axis ? axisAddress(axis, [mu + dx, mv + dy, mod.z]) : [mod.x + dx, mod.y + dy]
        for (const neighbour of placed.fencesAt(nx, ny, mod.z)) {
          // Ordinary fences only snap to ordinary fences of the exact same sub-variant;
          // sound barriers only update adjacent collinear barriers standing on the same block edge.
          if (isBarrier ? noiseBarrierAligned(mod, neighbour) : (!noiseBarrierVariant(neighbour) && (neighbour.axis ?? 0) === axis && fenceSubVariant(neighbour) === modVariant)) {
            neighbours.add(neighbour)
          }
        }
      }
      if (!isBarrier) {
        for (let dx = -2; dx <= 2; dx++) {
          for (let dy = -2; dy <= 2; dy++) {
            for (const neighbour of placed.fencesAt(mod.x + dx, mod.y + dy, mod.z)) {
              if (!noiseBarrierVariant(neighbour) && (neighbour.axis ?? 0) !== axis && fenceSubVariant(neighbour) === modVariant) {
                neighbours.add(neighbour)
              }
            }
          }
        }
      }
    }
    const ctx = this.modelContext(this.ctx.stationData, list, false, this.fencePreviewOwnedMats)
    const hidden: THREE.Object3D[] = []
    for (const m of neighbours) {
      const original = this.modules.fenceGroupsById.get(m.id)
      if (!original) continue
      const group = buildModule(m, ctx)
      if (!group) continue
      batchStaticModule(group, m.type)
      this.describePreview(group, m)
      group.userData = { ...original.userData }
      this.fencePreviewGroup.add(group)
      hidden.push(original)
    }
    // The dragged panels, tinted like the module hover ghost.
    const previewCtx: ModuleContext = { ...ctx, preview: true }
    const tint = blocked ? MODULE_GHOST_BAD : MODULE_GHOST_TINT
    for (const m of list) {
      const group = buildModule(m, previewCtx)
      if (!group) continue
      batchStaticModule(group, m.type)
      this.describePreview(group, m)
      this.tintModuleGhost(group, m, tint, 0.5, this.fencePreviewMats, this.fencePreviewBases, (mat) => this.sceneOwns(mat), this.fencePreviewMaterialsCache)
      this.fencePreviewGroup.add(group)
    }
    this.refreshFencePreviewLevels()
    this.modules.setPreviewModules(hidden)
  }

  /** Reuse normal storey/ghost/clipping rules for local replacement models. */
  refreshFencePreviewLevels(): void {
    this.fenceDetail.clear()
    for (const group of this.fencePreviewGroup.children) {
      if (group.userData.moduleId !== undefined) this.level.applyGroupLevel(group, 'module')
    }
    this.fenceDetail.sync()
  }

  /** Drop the fence-drag preview and bring the committed fences back. */
  clearFencePreview(): void {
    this.fenceDetail.clear()
    if (this.fencePreviewKey !== '') this.modules.setPreviewModules([])
    for (const child of [...this.fencePreviewGroup.children]) {
      disposeObject(child)
      this.fencePreviewGroup.remove(child)
    }
    this.releaseMaterials(this.fencePreviewMats, this.fencePreviewBases, this.fencePreviewOwnedMats)
    this.fencePreviewKey = ''
    this.fencePreviewStation = null
    this.fencePreviewMaterialsCache.release()
  }

  override dispose(): void {
    this.restorePortals()
    if (this.walkDropGroup) {
      this.walkDropGroup.traverse((child) => {
        if (child instanceof THREE.Mesh) child.geometry.dispose()
      })
      this.walkDropRingMat?.dispose()
      this.walkDropDiscMat?.dispose()
      this.walkDropRippleMat?.dispose()
      this.walkDropGroup.removeFromParent()
      this.walkDropGroup = null
      this.walkDropOuter = null
      this.walkDropRipple = null
      this.walkDropCenter = null
      this.walkDropRingMat = null
      this.walkDropDiscMat = null
      this.walkDropRippleMat = null
    }
    if (this.walkDropHighlight) {
      this.walkDropHighlight.removeFromParent()
      this.walkDropHighlight.geometry.dispose()
      ;(this.walkDropHighlight.material as THREE.Material).dispose()
      this.walkDropHighlight.dispose()
      this.walkDropHighlight = null
      this.walkDropHighlightCap = 0
    }
    if(this.roadNodes) {
      this.roadNodes.geometry.dispose();(this.roadNodes.material as THREE.Material).dispose();this.roadNodes.dispose();this.roadNodes.removeFromParent()
    }
    this.clearShapeGhost()
    this.clearModulePreview()
    this.modulePreviewMaterials.dispose()
    this.fencePreviewMaterialsCache.dispose()
    this.clearFencePreview()
    this.moduleDetail.dispose()
    this.fenceDetail.dispose()
    this.clearPlans(this.planPaint)
    this.clearPlans(this.planRemove)
    this.ghostMaterial?.dispose()
    // The remove-drag pool is scene-lifetime, not per-drag: without this a
    // disposed scene keeps its instanced buffers and the scene reference.
    if (this.ghostMesh) {
      this.ctx.scene.remove(this.ghostMesh)
      this.ghostMesh.geometry.dispose()
      ;(this.ghostMesh.material as THREE.Material).dispose()
      this.ghostMesh.dispose()
      this.ghostMesh = null
    }
    this.ghostBoxCapacity = GHOST_MAX
    if (this.faceGhost) {
      this.ctx.scene.remove(this.faceGhost)
      this.faceGhost.geometry.dispose()
      ;(this.faceGhost.material as THREE.Material).dispose()
      this.faceGhost.dispose()
      this.faceGhost = null
    }
    if (this.triangularFaceGhost) {
      this.triangularFaceGhost.removeFromParent()
      this.triangularFaceGhost.geometry.dispose()
      this.triangularFaceGhost.material.dispose()
      this.triangularFaceGhost.dispose()
      this.triangularFaceGhost = null
    }
    this.faceGhostCapacity = GHOST_MAX
  }
}
