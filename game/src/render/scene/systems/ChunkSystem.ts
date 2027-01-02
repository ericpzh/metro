// ChunkSystem — the blockwork: station culling prep plus chunk meshing, the
// chunk cache and the dispose discipline (moved verbatim from
// `render/scene.ts`: `setStation`'s culling/meshing passes, `meshBand`,
// `outlineMaterial`, `releaseChunks`, `disposeChunks`).
//
// GAME-SPEC §2 (blocks, storeys on the 5 m grid) and the chunk-cache design
// note in `setStation`: a chunk whose content is unchanged meshes
// byte-identically, so its GPU meshes are reused instead of re-uploaded.

import * as THREE from 'three'
import { platformBlockInsets, type BlockInset } from '../../platformBlockInsets.ts'
import { buildSolidSet, CHUNK, meshChunk } from '../../chunkMesher.ts'
import type { ChunkGeometry } from '../../chunkMesher.ts'
import type { PlanCell } from '../../planFaces.ts'
import { orientedCellCenter } from '../../../sim/blockAxis.ts'
import { buildPlanIndex, cellWorldPolygons, overlayPlanIndex, polygonBounds, stationPlanIndex as cachedStationPlanIndex, subtractPolygons, type PlanIndex, type PlanPolygon } from '../../../sim/blockPlans.ts'
import { railPoint, trackDepth, turnoutAt } from '../../../sim/track.ts'
import { finishDef, finishMapOf } from '../../../sim/finishes.ts'
import { floorBand, floorHeightAt, floorsEqual } from '../../../sim/floors.ts'
import { isFullStoreyColumn, taggedWallKeys } from '../../../sim/wallDef.ts'
import { GROUND_Z, withGround, groundWindow } from '../../../sim/ground.ts'
import {
  buildGroundFaceField,
  groundFaceFinishMap,
  groundFaceKey,
  resolveGroundFaceFinish,
  type GroundFaceField,
  type GroundFaceTile,
} from '../../../sim/groundFaces.ts'
import { trackBedKeys, moduleEnvelope } from '../../../sim/placement.ts'
import { OPENING_CEILING, rampFillKeys, stationRampSlopeCuts, thinWallCells } from '../../../sim/openings.ts'
import { stairTurnCells } from '../../../sim/stairs.ts'
import { liftFootprintCells, liftLevels } from '../../../sim/lifts.ts'
import { facilityWallCells } from '../../../build/model.ts'
import { packKey } from '../../../sim/types.ts'
import type { Cell, CellShape, StationData } from '../../../sim/types.ts'
import { SceneSystem } from './SceneSystem.ts'
import type { SceneContext } from './SceneSystem.ts'
import { ceilingCells } from '../../ceilingCells.ts'
import { localCellEdit } from '../../localCellEdit.ts'
import { changedCellRecords } from '../../cellChanges.ts'
import { changedModules, isBridgeModelEdit } from '../../moduleDependencies.ts'

/**
 * A small order-stable number for one cut shape, for the chunk content hash: the
 * mesher draws different geometry for a 半墙's four sides and a 三角's eight
 * wedges, so a chunk whose cell is re-tagged at the same coordinates must re-mesh.
 */
function shapeKey(shape: CellShape): number {
  if (shape.kind === 'center-half') return 6000 + (shape.axis === 'x' ? 1 : 2)
  if (shape.kind === 'center-corner') return 7000
  const family = shape.kind === 'half' ? 0 : shape.kind === 'corner' ? 3 : shape.kind === 'cuts' ? 4 : shape.triangle === 'upper' ? 1 : shape.triangle === 'lower' ? 2 : 5
  if (shape.kind === 'cuts') return family * 1000 + shape.mask
  const side = shape.side
  const corner = side.charCodeAt(0) * 31 + (side.length > 1 ? side.charCodeAt(1) : 0)
  return family * 1000 + corner
}

/**
 * Which of the three passes a chunk's meshes came from: `s` the storey's own
 * cells, `f` the plates among them with nothing under them, `g` the street window
 * (`sim/ground.ts`). It is part of the chunk's cache key **and** of what the
 * meshes are tagged with — a plate survives 隐藏天花板, the street is the one plate
 * 隐藏地面 takes away whole (`LevelSystem.applyLevel`).
 */
type ChunkPass = 's' | 'f' | 'g' | 'c'
const chunkColumn = (x: number,y: number): number => packKey(Math.floor(x/CHUNK)*CHUNK,Math.floor(y/CHUNK)*CHUNK,0)
const columnHalo = [-1,0,1].flatMap(dx=>[-1,0,1].map(dy=>[dx,dy]))
// Ceiling classification reads the next column; face/AO emission then reads
// that classification from its neighbour. The composed dependency is two cells.
const classificationHalo = [-2,-1,0,1,2].flatMap(dx=>[-2,-1,0,1,2].map(dy=>[dx,dy]))

export class ChunkSystem extends SceneSystem {
  private platformInsets = new Map<number, BlockInset>()
  private preparedInsets: readonly StationData['modules'][number][] | null = null
  private preparedRamps: readonly StationData['modules'][number][] | null = null
  private preparedShopsModules: readonly StationData['modules'][number][] | null = null
  private preparedShops: readonly StationData['modules'][number][] = []
  private preparedHiddenModulesSource: readonly StationData['modules'][number][] | null = null
  private preparedHiddenModules: readonly StationData['modules'][number][] = []
  private localRemovedColumns: Array<[number, number]> | null = null

  private shopsFor(modules: readonly StationData['modules'][number][]): readonly StationData['modules'][number][] {
    if (this.preparedShopsModules !== modules) {
      this.preparedShopsModules = modules
      this.preparedShops = modules.filter(m => m.type === 'shop')
    }
    return this.preparedShops
  }

  private hiddenModulesFor(modules: readonly StationData['modules'][number][]): readonly StationData['modules'][number][] {
    if (this.preparedHiddenModulesSource !== modules) {
      this.preparedHiddenModulesSource = modules
      this.preparedHiddenModules = modules.filter(m => m.type === 'stair' || m.type === 'lift')
    }
    return this.preparedHiddenModules
  }

  levelGroups = new Map<number, THREE.Group>()
  chunkMeshes: THREE.Mesh[] = []
  outlineMeshes: THREE.Mesh[] = []
  /**
   * The same meshes as `outlineMeshes`, as a set. `applyLevel` asks "is this mesh an
   * outline?" once per chunk mesh, and the array answer is a linear scan — so the
   * slice cost grew with the square of the station. Rebuilt with the array.
   */
  outlineSet = new Set<THREE.Mesh>()
  readonly retainedLevelMeshes=new Set<THREE.Mesh>()
  /**
   * Last rebuild's meshed chunk per storey band, keyed `band|cx,cy`, so an edit that
   * touches one block re-meshes one chunk instead of the whole station.
   *
   * A block on a 62×62 three-storey station (the size the lag was reported at) puts
   * ~11k cells through the mesher on every placement — around 108 ms of main thread,
   * which is what made placing a block drop to single-digit FPS. The mesher reads
   * nothing but a chunk's own cells (their exposure, finish and skipped state), so a
   * chunk whose content is unchanged yields byte-identical geometry: reusing the
   * built meshes is not an approximation. The geometry is already on the GPU, so a
   * reuse skips both the meshing and the re-upload.
   *
   * The one thing the mesher reads from beyond a cell's own record is the **derived
   * filling** a block carries up to a run's truss (`slopeFills`): it is decided by the
   * block directly below — the same column and the same storey band, so the same chunk
   * — and by the cut the chunk key already hashes.
   *
   * Entries not claimed by the current rebuild are disposed at the end of it, so the
   * cache holds exactly the chunks the station currently has.
   */
  private chunkCache = new Map<string, { key: string; meshes: THREE.Mesh[]; outlines: THREE.Mesh[]; geometries: THREE.BufferGeometry[] }>()
  private meshedGroundWindow: ReturnType<typeof groundWindow> | null = null
  get streetBounds() { return this.meshedGroundWindow }
  private groundTopology = 0
  private localChunks: Set<number> | null = null
  private localLevels: Set<number> | null = null
  private localBands: Map<number, Set<number> | null> | null = null
  private groundWindowOnly=false
  private ceilingKeys=new Set<number>()
  private cellsByChunk = new Map<number, Map<number, Cell[]>>()
  private chunkOrigins = new Map<number, [number,number]>()
  private indexEffectiveCells(columns?: ReadonlySet<number>): void {
    if(columns){
      if(!columns.size)return
      for(const column of columns)this.cellsByChunk.delete(column)
    }else{
      this.cellsByChunk.clear()
      this.chunkOrigins.clear()
    }
    for(const c of this.effectiveCells){
      const column=chunkColumn(c.x,c.y)
      if(columns&&!columns.has(column))continue
      this.chunkOrigins.set(column,[Math.floor(c.x/CHUNK)*CHUNK,Math.floor(c.y/CHUNK)*CHUNK])
      let bucket=this.cellsByChunk.get(column)
      if(!bucket)this.cellsByChunk.set(column,bucket=new Map())
      const key=packKey(c.x,c.y,c.z),records=bucket.get(key)
      if(records)records.push(c);else bucket.set(key,[c])
    }
  }
  chunkKeyCellVisits = 0
  meshedCellVisits = 0
  groundTemplateHits = 0
  meshRevision = 0
  private readonly groundTemplates = new Map<string, ChunkGeometry>()
  /** Plain pavement repeats exactly between chunk columns. Prove the complete
   * mesher halo before sharing CPU geometry; holes, cuts and authored support
   * keep the ordinary mesher. GPU buffers retain their existing ownership. */
  private plainGround(cells: Array<{x:number;y:number;z:number}>,cx:number,cy:number,w:ReturnType<typeof groundWindow>,build:()=>ChunkGeometry):ChunkGeometry {
    const fallback=()=>{this.meshedCellVisits+=cells.length;return build()}
    if(!cells.length||cells.some(c=>c.z!==GROUND_Z||!Number.isInteger(c.x)||!Number.isInteger(c.y)||!this.groundKeys.has(packKey(c.x,c.y,c.z))))return fallback()
    const x0=Math.min(...cells.map(c=>c.x)),x1=Math.max(...cells.map(c=>c.x)),y0=Math.min(...cells.map(c=>c.y)),y1=Math.max(...cells.map(c=>c.y))
    if(cells.length!==(x1-x0+1)*(y1-y0+1))return fallback()
    for(let x=x0-1;x<=x1+1;x++)for(let y=y0-1;y<=y1+1;y++){
      const k=packKey(x,y,GROUND_Z)
      if(this.ctx.solid.has(k)!==(x>=w.x0&&x<=w.x1&&y>=w.y0&&y<=w.y1)||
        x>=x0&&x<=x1&&y>=y0&&y<=y1&&!this.groundKeys.has(k)||this.ctx.finishes.has(k)||
        this.ctx.hiddenCells.has(k)||this.ctx.thinSides.has(k)||this.ctx.slopeCuts.has(k)||this.ctx.slopeFills.has(k)||this.platformInsets.has(k))return fallback()
      for(let dz=-1;dz<=2;dz++)if(dz&&
        (this.ctx.solid.has(packKey(x,y,GROUND_Z+dz))||this.ctx.slopeFills.has(packKey(x,y,GROUND_Z+dz))))return fallback()
    }
    const key=[x0-cx,x1-cx,y0-cy,y1-cy,Math.max(cx-1,w.x0)-cx,Math.min(cx+CHUNK,w.x1)-cx,Math.max(cy-1,w.y0)-cy,Math.min(cy+CHUNK,w.y1)-cy].join(',')
    const cached=this.groundTemplates.get(key)
    if(!cached){
      const result=fallback()
      if(this.groundTemplates.size>=64)this.groundTemplates.delete(this.groundTemplates.keys().next().value!)
      this.groundTemplates.set(key,{...result,parts:result.parts.map(part=>{
        const positions=part.positions.slice()
        for(let i=0;i<positions.length;i+=3){positions[i]-=cx;positions[i+1]-=cy}
        return {...part,positions}
      })})
      return result
    }
    this.groundTemplateHits++
    return {...cached,ms:0,parts:cached.parts.map(part=>{
      const positions=part.positions.slice()
      for(let i=0;i<positions.length;i+=3){positions[i]+=cx;positions[i+1]+=cy}
      return {...part,positions}
    })}
  }
  private localMeshGeneration = 0
  /**
   * The effective cell list of the last `prepareStation`: the document's own
   * cells plus the generated street window (`withGround`). `meshStation` meshes
   * exactly this, so the drawn ground and the walked ground are one list.
   */
  private effectiveCells: Cell[] = []
  private wallTagged = new Set<number>()
  private wallTaggedFor: StationData | null | undefined
  /**
   * The keys of the generated street cells (`withGround`): every effective cell
   * the document does not hold. The street is the one surface the player can take
   * away whole (隐藏地面), so it is meshed as **its own pass** and tagged
   * (`ground`) rather than mixed into its storey's band with the blocks the
   * document owns — which is what makes the toggle a `visible` flag instead of a
   * rebuild. It is also why the plane is meshed once: emitted by the storey pass
   * *and* by the unsupported-plate pass, every street cell used to be built twice.
   */
  private groundKeys = new Set<number>()
  private readonly authoredKeys=new WeakMap<readonly Cell[],Set<number>>()
  private ownedKeys(cells:readonly Cell[]):Set<number>{
    let keys=this.authoredKeys.get(cells)
    if(!keys){keys=new Set(cells.map(c=>packKey(c.x,c.y,c.z)));this.authoredKeys.set(cells,keys)}
    return keys
  }
  /**
   * Cache keys this rebuild intends to reuse, set only around the release call in
   * `setStation` so `releaseChunks` leaves their geometry — and the outline materials
   * that go with it — alone. Null outside that window, when everything is disposable.
   */
  private keepChunkGeometries: Set<string> | null = null
  /**
   * Invisible full-cell boxes standing in for a shop's hidden wall voxels, so a
   * right-click still picks the wall cell (the thin panel is module geometry,
   * which the picking path does not see).
   */
  wallPick = new THREE.Group()
  private wallPickGeo = new THREE.BoxGeometry(1, 1, 1)
  private wallPickMat = new THREE.MeshBasicMaterial({ visible: false })

  constructor(ctx: SceneContext) {
    super(ctx)
    this.ctx.scene.add(this.wallPick)
  }

  /**
   * Adopt a zone/room metadata-only cell edit without remeshing any chunks.
   * Keeps `effectiveCells` and `cellsByChunk` aligned with the new `Cell`
   * references so subsequent `localCellEdit` diffs remain exact.
   */
  adoptZoneMetadataEdit(previous: StationData, data: StationData, effective?: Cell[]): void {
    const n = data.cells.length
    if (effective) {
      this.effectiveCells = effective
    } else if (this.effectiveCells.length >= n) {
      const next = this.effectiveCells.slice()
      for (let i = 0; i < n; i++) {
        if (previous.cells[i] !== data.cells[i]) next[i] = data.cells[i]
      }
      this.effectiveCells = next
    }
    for (let i = 0; i < n; i++) {
      const old = previous.cells[i], cur = data.cells[i]
      if (old === cur) continue
      const bucket = this.cellsByChunk.get(chunkColumn(cur.x, cur.y))
      const list = bucket?.get(packKey(cur.x, cur.y, cur.z))
      if (!list) continue
      for (let j = 0; j < list.length; j++) {
        if (list[j] === old) { list[j] = cur; break }
      }
    }
  }

  /**
   * Station culling prep: the solid set, finishes, track-bed cells, hidden cells
   * (stair landings, shop walls, lift shafts) and thin sides. Everything the
   * mesher, the ghosts and the picking path read about "which cells draw how".
   *
   * `effective` is the `withGround` list the caller already built for the same
   * document (the viewport's live sets): reusing it saves a second window-wide
   * materialisation per commit. Omitted callers (tests, `/lab`) build it here.
   */
  prepareStation(data: StationData, effective?: Cell[], groundOnly = false): void {
    this.localChunks = null
    this.localLevels = null
    this.localBands = null
    this.localRemovedColumns = null
    this.groundWindowOnly=false
    const previous=this.ctx.stationData
    this.ctx.floors = data.floors
    if (previous && this.chunkCache.size && effective === this.effectiveCells && isBridgeModelEdit(previous, data)) {
      this.ctx.stationData = data
      this.ctx.trackCellSet = trackBedKeys(data.cells, data.modules)
      this.localChunks = new Set()
      return
    }
    // Pure oriented ground-face paint edit: cells and modules are identical, so
    // only the affected z = 0 ground chunks need remeshing.
    if (
      !groundOnly && previous && this.chunkCache.size > 0 &&
      previous.cells === data.cells && previous.modules === data.modules &&
      previous.groundFaces !== data.groundFaces &&
      previous.levelBase === data.levelBase && previous.storeyHeight === data.storeyHeight &&
      floorsEqual(previous.floors, data.floors)
    ) {
      const prevMap = groundFaceFinishMap(previous.groundFaces)
      const nextMap = groundFaceFinishMap(data.groundFaces)
      const gBand = floorBand(GROUND_Z, this.ctx.floors, this.ctx.levelBase, this.ctx.storeyHeight)
      const localChunks = new Set<number>()
      const localBands = new Map<number, Set<number> | null>()
      const addGfHalo = (x: number, y: number, axis: number): void => {
        const [wx, wy] = orientedCellCenter(x, y, axis)
        for (let dx = -2; dx <= 2; dx += 2) {
          for (let dy = -2; dy <= 2; dy += 2) {
            const cx = Math.floor((wx + dx) / CHUNK) * CHUNK
            const cy = Math.floor((wy + dy) / CHUNK) * CHUNK
            const col = chunkColumn(cx, cy)
            localChunks.add(col)
            this.chunkOrigins.set(col, [cx, cy])
            let bands = localBands.get(col)
            if (!bands) localBands.set(col, bands = new Set([gBand]))
            else bands.add(gBand)
          }
        }
      }
      for (const gf of previous.groundFaces ?? []) {
        const k = groundFaceKey(gf.face, gf.axis, gf.x, gf.y)
        if (nextMap.get(k) !== gf.finish) addGfHalo(gf.x, gf.y, gf.axis)
      }
      for (const gf of data.groundFaces ?? []) {
        const k = groundFaceKey(gf.face, gf.axis, gf.x, gf.y)
        if (prevMap.get(k) !== gf.finish) addGfHalo(gf.x, gf.y, gf.axis)
      }
      if (localChunks.size <= 256) {
        this.localChunks = localChunks
        this.localLevels = new Set([gBand])
        this.localBands = localBands
        this.ctx.stationData = data
        return
      }
    }
    // Structural edits still prepare the exact complete derived state. Afterwards
    // compare those inputs so remote chunk caches need no station-wide rehash.
    const structural = !groundOnly && previous && this.chunkCache.size > 0 &&
      previous.levelBase === data.levelBase && previous.storeyHeight === data.storeyHeight &&
      floorsEqual(previous.floors, data.floors) &&
      this.onlyPreparedModulesChanged(previous, data) ? {
        cells: this.effectiveCells, ground: this.groundKeys, solid: this.ctx.solid,
        hidden: this.ctx.hiddenCells, finishes: this.ctx.finishes, thin: this.ctx.thinSides,
        cuts: this.ctx.slopeCuts, fills: this.ctx.slopeFills, insets: this.platformInsets,
      } : null
    const edit = previous && effective && localCellEdit(previous, data)
    // A local block edit cannot alter cuts/hidden walls away from structural
    // modules. Handles z === 0 authored transitions and bounded ground-window
    // border-strip expansions/contractions without falling back to full remesh.
    if (edit) {
      const removedKeys = new Set<number>()
      for (const c of edit.removed) removedKeys.add(packKey(c.x, c.y, c.z))
      const addedKeys = new Set<number>()
      let validLocal = true
      for (const c of edit.added) {
        const k = packKey(c.x, c.y, c.z)
        if (addedKeys.has(k)) { validLocal = false; break }
        addedKeys.add(k)
        // Reject adding a duplicate authored record on top of an existing one.
        if (!removedKeys.has(k) && !this.groundKeys.has(k) && this.cellsByChunk.get(chunkColumn(c.x, c.y))?.has(k)) {
          validLocal = false; break
        }
      }
      if (validLocal) {
        const shops = this.shopsFor(data.modules)
        const checkCell = (c: Cell): boolean => {
          if ((this.cellsByChunk.get(chunkColumn(c.x, c.y))?.get(packKey(c.x, c.y, c.z))?.length ?? 0) > 1) return false
          if (c.finish?.top === 'floor.track') return false
          for (const m of shops) {
            const box = moduleEnvelope(m)
            if (!box || (c.z >= box.z0 - 1 && c.z <= box.z1 + 1 && c.x >= box.x0 - 3 && c.x <= box.x1 + 3 && c.y >= box.y0 - 3 && c.y <= box.y1 + 3)) return false
          }
          return true
        }
        for (const c of edit.removed) if (!checkCell(c)) { validLocal = false; break }
        if (validLocal) for (const c of edit.added) if (!checkCell(c)) { validLocal = false; break }
      }
      const old = this.effectiveCells
      const groundRemoved: Cell[] = []
      const groundAdded: Cell[] = []
      if (validLocal) {
        validLocal = old.length >= previous!.cells.length && effective!.length >= data.cells.length &&
          old.length - previous!.cells.length === this.groundKeys.size
        if (validLocal) {
          let i = previous!.cells.length, j = data.cells.length
          let prevAx = -Infinity, prevAy = -Infinity, prevBx = -Infinity, prevBy = -Infinity
          while (i < old.length && j < effective!.length) {
            const a = old[i], b = effective![j]
            if (a === b) {
              if (a.z !== GROUND_Z || a.fill !== 'solid' || a.finish || a.tags || !(a.x > prevAx || (a.x === prevAx && a.y > prevAy))) { validLocal = false; break }
              prevAx = prevBx = a.x; prevAy = prevBy = a.y
              i++; j++
              continue
            }
            if (a.z !== GROUND_Z || a.fill !== 'solid' || a.finish || a.tags || !(a.x > prevAx || (a.x === prevAx && a.y > prevAy)) ||
                b.z !== GROUND_Z || b.fill !== 'solid' || b.finish || b.tags || !(b.x > prevBx || (b.x === prevBx && b.y > prevBy))) {
              validLocal = false; break
            }
            if (a.x === b.x && a.y === b.y) {
              prevAx = prevBx = a.x; prevAy = prevBy = a.y
              i++; j++
            } else if (a.x < b.x || (a.x === b.x && a.y < b.y)) {
              groundRemoved.push(a); prevAx = a.x; prevAy = a.y; i++
            } else {
              if (addedKeys.has(packKey(b.x, b.y, b.z))) { validLocal = false; break }
              groundAdded.push(b); prevBx = b.x; prevBy = b.y; j++
            }
          }
          while (validLocal && i < old.length) {
            const a = old[i++]
            if (a.z !== GROUND_Z || a.fill !== 'solid' || a.finish || a.tags || !(a.x > prevAx || (a.x === prevAx && a.y > prevAy))) { validLocal = false; break }
            groundRemoved.push(a); prevAx = a.x; prevAy = a.y
          }
          while (validLocal && j < effective!.length) {
            const b = effective![j++]
            if (b.z !== GROUND_Z || b.fill !== 'solid' || b.finish || b.tags || !(b.x > prevBx || (b.x === prevBx && b.y > prevBy)) || addedKeys.has(packKey(b.x, b.y, b.z))) { validLocal = false; break }
            groundAdded.push(b); prevBx = b.x; prevBy = b.y
          }
        }
      }
      if (validLocal) {
        const localChunks = new Set<number>()
        const localLevels = new Set<number>()
        const localBands = new Map<number, Set<number> | null>()
        const localOrigins = new Map<number, [number, number]>()
        const gBand = floorBand(GROUND_Z, this.ctx.floors, this.ctx.levelBase, this.ctx.storeyHeight)
        const belowMinZ = floorBand(GROUND_Z - 1, this.ctx.floors, this.ctx.levelBase, this.ctx.storeyHeight)
        const aboveMaxZ = Math.max(GROUND_Z + 1, gBand + floorHeightAt(GROUND_Z, this.ctx.floors, this.ctx.levelBase, this.ctx.storeyHeight))
        const planIdxNow = cachedStationPlanIndex(data.cells)
        const planIdxPrev = previous ? cachedStationPlanIndex(previous.cells) : undefined
        const prevGfField = previous
          ? buildGroundFaceField(previous.cells, previous.modules, previous.floors, previous.levelBase, previous.storeyHeight)
          : null
        const nextGfField = buildGroundFaceField(data.cells, data.modules, data.floors, data.levelBase, data.storeyHeight)
        const gfFieldChanged = prevGfField !== nextGfField
        const addAuthoredHalo = (c: Cell): void => {
          for (let dz = -2; dz <= 1; dz++) localLevels.add(floorBand(c.z + dz, this.ctx.floors, this.ctx.levelBase, this.ctx.storeyHeight))
          const nearPlan = Boolean(c.plan || planIdxNow?.hasPlanNear(c.x, c.y, c.z) || planIdxPrev?.hasPlanNear(c.x, c.y, c.z))
          const affectsGroundFaces = gfFieldChanged && c.z >= belowMinZ && c.z <= aboveMaxZ
          if ((c.z >= GROUND_Z - 1 && c.z <= GROUND_Z + 2) || affectsGroundFaces) localLevels.add(gBand)
          const radius = nearPlan ? 3 : 2
          for (let dx = -radius; dx <= radius; dx++) for (let dy = -radius; dy <= radius; dy++) {
            const x = Math.floor((c.x + dx) / CHUNK) * CHUNK, y = Math.floor((c.y + dy) / CHUNK) * CHUNK
            const column = chunkColumn(x, y)
            localChunks.add(column); localOrigins.set(column, [x, y])
            let bands = localBands.get(column)
            if (bands === undefined) localBands.set(column, bands = new Set())
            if (bands) {
              for (let dz = -2; dz <= 1; dz++) bands.add(floorBand(c.z + dz, this.ctx.floors, this.ctx.levelBase, this.ctx.storeyHeight))
              if ((c.z >= GROUND_Z - 1 && c.z <= GROUND_Z + 2) || affectsGroundFaces) bands.add(gBand)
            }
          }
        }
        for (const c of edit.removed) addAuthoredHalo(c)
        for (const c of edit.added) addAuthoredHalo(c)
        if (previous && previous.groundFaces !== data.groundFaces) {
          const prevGf = groundFaceFinishMap(previous.groundFaces)
          const nextGf = groundFaceFinishMap(data.groundFaces)
          const addGfCol = (gx: number, gy: number, axis: number): void => {
            const [wx, wy] = orientedCellCenter(gx, gy, axis)
            localLevels.add(gBand)
            for (let dx = -2; dx <= 2; dx += 2) for (let dy = -2; dy <= 2; dy += 2) {
              const cx = Math.floor((wx + dx) / CHUNK) * CHUNK, cy = Math.floor((wy + dy) / CHUNK) * CHUNK
              const column = chunkColumn(cx, cy)
              localChunks.add(column); localOrigins.set(column, [cx, cy])
              let bands = localBands.get(column)
              if (bands === undefined) localBands.set(column, bands = new Set())
              if (bands) bands.add(gBand)
            }
          }
          for (const gf of previous.groundFaces ?? []) {
            if (nextGf.get(groundFaceKey(gf.face, gf.axis, gf.x, gf.y)) !== gf.finish) addGfCol(gf.x, gf.y, gf.axis)
          }
          for (const gf of data.groundFaces ?? []) {
            if (prevGf.get(groundFaceKey(gf.face, gf.axis, gf.x, gf.y)) !== gf.finish) addGfCol(gf.x, gf.y, gf.axis)
          }
        }
        if (groundRemoved.length > 0 || groundAdded.length > 0) {
          const groundBand = gBand
          localLevels.add(groundBand)
          const addGroundHalo = (c: Cell): void => {
            const cx0 = Math.floor((c.x - 2) / CHUNK) * CHUNK, cx1 = Math.floor((c.x + 2) / CHUNK) * CHUNK
            const cy0 = Math.floor((c.y - 2) / CHUNK) * CHUNK, cy1 = Math.floor((c.y + 2) / CHUNK) * CHUNK
            const addCol = (cx: number, cy: number): void => {
              const column = chunkColumn(cx, cy)
              localChunks.add(column); localOrigins.set(column, [cx, cy])
              let bands = localBands.get(column)
              if (bands === undefined) localBands.set(column, bands = new Set())
              if (bands) bands.add(groundBand)
            }
            addCol(cx0, cy0)
            if (cx1 !== cx0) addCol(cx1, cy0)
            if (cy1 !== cy0) addCol(cx0, cy1)
            if (cx1 !== cx0 && cy1 !== cy0) addCol(cx1, cy1)
          }
          for (const c of groundRemoved) addGroundHalo(c)
          for (const c of groundAdded) addGroundHalo(c)
        }
        if (localChunks.size <= 256) {
          this.localChunks = localChunks
          this.localLevels = localLevels
          this.localBands = localBands
          for (const [col, origin] of localOrigins) this.chunkOrigins.set(col, origin)
          const removedColumns: Array<[number, number]> = []
          for (const c of groundRemoved) {
            const k = packKey(c.x, c.y, c.z)
            this.groundKeys.delete(k)
            this.ctx.solid.delete(k)
            this.cellsByChunk.get(chunkColumn(c.x, c.y))?.delete(k)
            removedColumns.push([c.x, c.y])
          }
          for (const c of edit.removed) {
            const k = packKey(c.x, c.y, c.z)
            this.ctx.solid.delete(k)
            this.ctx.finishes.delete(k)
            this.ctx.thinSides.delete(k)
            this.cellsByChunk.get(chunkColumn(c.x, c.y))?.delete(k)
            removedColumns.push([c.x, c.y])
          }
          for (const c of groundAdded) {
            const k = packKey(c.x, c.y, c.z)
            this.groundKeys.add(k)
            this.ctx.solid.add(k)
            const column = chunkColumn(c.x, c.y)
            let bucket = this.cellsByChunk.get(column)
            if (!bucket) this.cellsByChunk.set(column, bucket = new Map())
            bucket.set(k, [c])
          }
          // meshStation compares the old column floor with the new one. Keep the
          // old value until then: clearing it here would widen every deletion to
          // all vertical bands even when its supporting floor stays unchanged.
          for (const c of edit.added) {
            const k = packKey(c.x, c.y, c.z)
            if (c.fill === 'solid') this.ctx.solid.add(k)
            const column = chunkColumn(c.x, c.y)
            let bucket = this.cellsByChunk.get(column)
            if (!bucket) this.cellsByChunk.set(column, bucket = new Map())
            bucket.set(k, [c])
          }
          for (const [k, v] of finishMapOf(edit.added)) this.ctx.finishes.set(k, v)
          for (const c of thinWallCells(edit.added, data.modules)) this.ctx.thinSides.set(packKey(c.x, c.y, c.z), c.shape)
          this.ctx.slopeFills = rampFillKeys(this.ctx.solid, this.ctx.slopeCuts)
          // Turn landings and lift holes derive membership from the edited solids.
          // Shop wall proxies stay untouched (nearby shop edits take the full path).
          for (const m of this.hiddenModulesFor(data.modules)) {
            const points = m.type === 'stair' ? stairTurnCells(m) : m.type === 'lift' ? liftLevels(m).filter(z => z > Math.min(m.from.z, m.to.z)).flatMap(z => liftFootprintCells(m).map(([x, y]) => ({ x, y, z }))) : []
            for (const c of points) {
              if (!Number.isInteger(c.z)) continue
              const k = packKey(c.x, c.y, c.z)
              if (this.ctx.solid.has(k)) this.ctx.hiddenCells.add(k)
              else this.ctx.hiddenCells.delete(k)
            }
          }
          if (removedColumns.length > 0) this.localRemovedColumns = removedColumns
          this.effectiveCells = effective!
          this.ctx.stationData = data
          return
        }
      }
    }
    if (groundOnly) {
      // The caller proved unchanged authored cells, openings and structural
      // modules. Only generated pavement membership changes; preserve the
      // prepared structural indexes and wall-pick objects.
      const old=this.effectiveCells
      this.effectiveCells = effective ?? withGround(data.cells, data.modules)
      const owned = this.ownedKeys(data.cells)
      const ordered=(all:Cell[]):boolean=>{
        if(all.length<data.cells.length||data.cells.some((c,i)=>all[i]!==c))return false
        for(let i=data.cells.length;i<all.length;i++){
          const c=all[i],p=i>data.cells.length?all[i-1]:null
          if(c.z!==GROUND_Z||c.fill!=='solid'||c.finish||c.tags||owned.has(packKey(c.x,c.y,c.z))||
            p&&!(p.x<c.x||p.x===c.x&&p.y<c.y))return false
        }
        return true
      }
      const incremental=ordered(old)&&ordered(this.effectiveCells)
      let nextGround=this.groundKeys
      const removed:number[]=[],added:Cell[]=[]
      if(incremental){
        let i=data.cells.length,j=data.cells.length
        while(i<old.length||j<this.effectiveCells.length){
          const a=old[i],b=this.effectiveCells[j]
          if(a&&b&&a.x===b.x&&a.y===b.y){i++;j++;continue}
          if(!b||a&&(a.x<b.x||a.x===b.x&&a.y<b.y)){removed.push(packKey(a.x,a.y,a.z));i++}
          else {added.push(b);j++}
        }
      }else{
        nextGround=new Set<number>()
        for(const c of this.effectiveCells){const key=packKey(c.x,c.y,c.z);if(!owned.has(key))nextGround.add(key)}
        for(const key of this.groundKeys)if(!nextGround.has(key))removed.push(key)
        for(const c of this.effectiveCells){const key=packKey(c.x,c.y,c.z);if(nextGround.has(key)&&!this.groundKeys.has(key))added.push(c)}
      }
      const changed=[...removed,...added.map(c=>packKey(c.x,c.y,c.z))]
      const authored=groundWindow(data.cells,[],0)
      this.groundWindowOnly=incremental&&changed.every(key=>{
        const x=Math.floor(key/(8192*8192))-4096,y=Math.floor(key/8192)%8192-4096
        return x<authored.x0||x>authored.x1||y<authored.y0||y>authored.y1
      })
      if(this.groundWindowOnly){
        for(const key of removed){const x=Math.floor(key/(8192*8192))-4096,y=Math.floor(key/8192)%8192-4096;this.ctx.groundOf.delete(`${x},${y}`)}
        const gBand = floorBand(GROUND_Z, this.ctx.floors, this.ctx.levelBase, this.ctx.storeyHeight)
        for(const c of added)this.ctx.groundOf.set(`${c.x},${c.y}`,gBand)
      }
      for(const key of removed){this.ctx.solid.delete(key);if(incremental){nextGround.delete(key);const x=Math.floor(key/(8192*8192))-4096,y=Math.floor(key/8192)%8192-4096;this.cellsByChunk.get(chunkColumn(x,y))?.delete(key)}}
      for(const c of added){
        const key=packKey(c.x,c.y,c.z);this.ctx.solid.add(key)
        if(incremental){
          nextGround.add(key)
          const column=chunkColumn(c.x,c.y);let bucket=this.cellsByChunk.get(column)
          if(!bucket)this.cellsByChunk.set(column,bucket=new Map())
          bucket.set(key,[c])
        }
      }
      const columns = new Set<number>()
      for (const key of changed) {
        const x=Math.floor(key/(8192*8192))-4096,y=Math.floor(key/8192)%8192-4096
        for(const cx of new Set([Math.floor((x-2)/CHUNK)*CHUNK,Math.floor((x+2)/CHUNK)*CHUNK]))
        for(const cy of new Set([Math.floor((y-2)/CHUNK)*CHUNK,Math.floor((y+2)/CHUNK)*CHUNK])){
          const column=chunkColumn(cx,cy)
          columns.add(column);this.chunkOrigins.set(column,[cx,cy])
        }
      }
      if (columns.size <= 256) {
        this.localChunks=columns
        this.localLevels=new Set([floorBand(GROUND_Z,this.ctx.floors,this.ctx.levelBase,this.ctx.storeyHeight)])
        if(!incremental)this.indexEffectiveCells(columns)
      } else if(!incremental)this.indexEffectiveCells()
      this.groundKeys = nextGround
      this.ctx.stationData = data
      return
    }
    const insets=data.modules.filter(m=>m.type==='platform-edge')
    if(!this.preparedInsets || insets.length!==this.preparedInsets.length || insets.some((m,i)=>m!==this.preparedInsets![i])) {
      this.platformInsets = platformBlockInsets(data.modules)
      this.preparedInsets=insets
    }
    // The street is stored inverted (holes, not blocks), so the mesher works
    // from the **effective** cells: the document's own plus the window's
    // generated ground. The two consumers that walk every cell — this and the
    // walk graph — read the same list, so what is drawn is what is walked.
    this.effectiveCells = effective ?? withGround(data.cells, data.modules)
    const ordinaryGround = (all: readonly Cell[], authored: readonly Cell[], owned: ReadonlySet<number>): boolean => {
      if (all.length < authored.length || !authored.every((c,i)=>all[i]===c)) return false
      for (let i = authored.length; i < all.length; i++) {
        const c = all[i]
        if (c.fill !== 'solid' || c.z !== GROUND_Z || c.finish || c.tags || owned.has(packKey(c.x,c.y,c.z))) return false
      }
      return true
    }
    const owned = this.ownedKeys(data.cells)
    const plainGround = structural && ordinaryGround(structural.cells, previous!.cells, this.ownedKeys(previous!.cells)) &&
      ordinaryGround(this.effectiveCells, data.cells, owned)
    const authoredChanges = plainGround ? changedCellRecords(previous!.cells, data.cells) : null
    if(!structural)this.indexEffectiveCells()
    // Which of them are the **street** and which are the document's: everything
    // `withGround` added. `meshStation` meshes that set on its own pass, so the
    // generated plane is one thing the view can hide (`隐藏地面`) and one thing
    // that is built once.
    this.groundKeys = new Set<number>()
    for (let i = plainGround ? data.cells.length : 0; i < this.effectiveCells.length; i++) {
      const c = this.effectiveCells[i]
      const k = packKey(c.x, c.y, c.z)
      if (plainGround || !owned.has(k)) this.groundKeys.add(k)
    }
    if (structural && authoredChanges) {
      // Keep the prepared indexes. Authored records at a dirty coordinate
      // are read in order, including duplicate solids and explicit finishes.
      const dirty = new Set(authoredChanges.map(c => packKey(c.x,c.y,c.z)))
      for (const key of dirty) {
        this.ctx.solid.delete(key)
        this.ctx.finishes.delete(key)
      }
      for (const key of structural.ground) if (!this.groundKeys.has(key)) this.ctx.solid.delete(key)
      for (const key of this.groundKeys) if (!structural.ground.has(key)) this.ctx.solid.add(key)
      if (dirty.size) for (const c of data.cells) {
        const key = packKey(c.x,c.y,c.z)
        if (!dirty.has(key)) continue
        if (c.fill === 'solid') this.ctx.solid.add(key)
        if (c.finish) this.ctx.finishes.set(key, c.finish)
      }
      // A removed authored cell can become generated street at the same key.
      for (const key of dirty) if (this.groundKeys.has(key)) this.ctx.solid.add(key)
    } else {
      this.ctx.solid = buildSolidSet(this.effectiveCells)
      this.ctx.finishes = finishMapOf(this.effectiveCells)
    }
    this.ctx.stationData = data
    this.ctx.trackCellSet = trackBedKeys(data.cells, data.modules)
    // A stair's turn landing is drawn by the stair model, not the block mesher.
    const solidKeys = this.ctx.solid
    this.ctx.hiddenCells = new Set<number>()
    // Every cell that draws as less than a whole block — a 半墙 the player laid, a
    // 三角 corner, and every block a ramp kept beside its run (`thinWallCells`) — is
    // **meshed**, not hidden: the mesher draws the shape that cell is (`meshBand`), so
    // the drawn panel is what the pointer picks and the face a player paints is the
    // face they clicked. Cut cells are collected here because the mesher's own input
    // is a solid set, which cannot say what shape a cell is.
    this.ctx.thinSides = new Map<number, CellShape>()
    for (const t of thinWallCells(data.cells, data.modules)) this.ctx.thinSides.set(packKey(t.x, t.y, t.z), t.shape)
    // And where a 楼梯 / 扶梯 takes its volume out of a block: the top of a block
    // under a run is the run's underside, so the ground fills up to the truss
    // instead of bulging through it. Derived from the modules alone (a cut is a
    // property of the run, not of the block), so the build ghost's pending cells
    // read their cut from the same map.
    const ramps=data.modules.filter(m=>m.type==='stair'||m.type==='escalator'||m.type==='exit')
    if(!this.preparedRamps || ramps.length!==this.preparedRamps.length || ramps.some((m,i)=>m!==this.preparedRamps![i])) {
      this.ctx.slopeCuts = stationRampSlopeCuts(data.modules)
      this.preparedRamps=ramps
    }
    // The filling those cuts leave open where the player has laid no block: the
    // wedge between the ground's top and the truss's underside. Drawn from the block
    // below it (`rampFillKeys`), never a cell the document holds.
    this.ctx.slopeFills = rampFillKeys(this.ctx.solid, this.ctx.slopeCuts)
    for (const m of data.modules) {
      if (m.type !== 'stair') continue
      for (const p of stairTurnCells(m)) {
        if (!Number.isInteger(p.z)) continue
        const k = packKey(p.x, p.y, p.z)
        if (solidKeys.has(k)) this.ctx.hiddenCells.add(k)
      }
    }
    // A shop's auto walls are drawn as thin panels by the shop model, so hide
    // their 1 m voxels and leave invisible pick boxes behind: the right-click
    // wall tools still have to find the cell they act on.
    this.wallPick.clear()
    for (const m of data.modules) {
      if (m.type !== 'shop') continue
      for (const [x, y, z] of facilityWallCells(data.cells, m)) {
        const k = packKey(x, y, z)
        if (!solidKeys.has(k)) continue
        this.ctx.hiddenCells.add(k)
        const proxy = new THREE.Mesh(this.wallPickGeo, this.wallPickMat)
        proxy.position.set(x + 0.5, y + 0.5, z + 0.5)
        this.wallPick.add(proxy)
      }
    }
    // A block a ramp runs against is kept, and the mesher draws it half a block
    // thick on the side away from the run (it is in `thinSides` above), so the
    // floor at the top of a stair is not deleted and the run fits beside it. A
    // stair's side floor cells are kept this way too.
    this.wallPick.updateMatrixWorld(true)
    // An elevator passes through the floor slab at every stop above its base:
    // hide those cells so the mesher cuts a real shaft opening (the graph still
    // sees them as nodes, and the cabin supplies the floor). The base cell stays,
    // so the lift stands on solid floor.
    for (const m of data.modules) {
      if (m.type !== 'lift') continue
      const lo = Math.min(m.from.z, m.to.z)
      for (const z of liftLevels(m)) {
        if (z <= lo) continue
        for (const [fx, fy] of liftFootprintCells(m)) {
          const k = packKey(fx, fy, z)
          if (solidKeys.has(k)) this.ctx.hiddenCells.add(k)
        }
      }
    }
    if (structural) {
      {
        const changed = new Set<number>()
        const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b)
        const diffMap = <T,>(before: ReadonlyMap<number,T>, after: ReadonlyMap<number,T>): void => {
          if(before===after)return
          for (const [key,value] of before) if (!same(value,after.get(key))) changed.add(key)
          for (const key of after.keys()) if (!before.has(key)) changed.add(key)
        }
        const diffSet = (before: ReadonlySet<number>, after: ReadonlySet<number>): void => {
          if(before===after)return
          for (const key of before) if (!after.has(key)) changed.add(key)
          for (const key of after) if (!before.has(key)) changed.add(key)
        }
        // The production effective list is authored records followed by plain
        // generated ground. Its membership is compared below, so share the
        // authored-record diff with model retention rather than diffing the
        // whole street twice. Custom effective inputs retain the complete path.
        const records = authoredChanges ?? changedCellRecords(structural.cells,this.effectiveCells)
        for(const c of records)changed.add(packKey(c.x,c.y,c.z))
        diffSet(structural.ground,this.groundKeys)
        diffSet(structural.solid,this.ctx.solid)
        diffSet(structural.hidden,this.ctx.hiddenCells)
        diffSet(structural.fills,this.ctx.slopeFills)
        diffMap(structural.finishes,this.ctx.finishes)
        diffMap(structural.thin,this.ctx.thinSides)
        diffMap(structural.cuts,this.ctx.slopeCuts)
        diffMap(structural.insets,this.platformInsets)
        // Rebuild every height in the changed columns. A new lowest floor can
        // change unsupported-plate ownership far above the edit itself.
        const hasPlanCells = this.effectiveCells.some(c => c.plan !== undefined) ||
          structural.cells.some(c => c.plan !== undefined)
        const haloRadius = hasPlanCells ? 4 : 2
        const columns = new Set<number>()
        for (const key of changed) {
          const x = Math.floor(key / (8192 * 8192)) - 4096
          const y = Math.floor(key / 8192) % 8192 - 4096
          for (let dx = -haloRadius; dx <= haloRadius; dx++) for (let dy = -haloRadius; dy <= haloRadius; dy++) {
            const cx=Math.floor((x+dx)/CHUNK)*CHUNK,cy=Math.floor((y+dy)/CHUNK)*CHUNK
            columns.add(chunkColumn(cx,cy));this.chunkOrigins.set(chunkColumn(cx,cy),[cx,cy])
          }
        }
        if (columns.size <= 256) {
          this.indexEffectiveCells(columns)
          this.localChunks = columns
          // A carve may remove the final cell in a column; meshStation cannot
          // discover that vanished column while visiting only the new cells.
          for (const key of changed) {
            const x=Math.floor(key/(8192*8192))-4096,y=Math.floor(key/8192)%8192-4096
            this.ctx.groundOf.delete(`${x},${y}`)
          }
        } else this.indexEffectiveCells()
      }
    }
  }

  private onlyPreparedModulesChanged(before: StationData, after: StationData): boolean {
    // Each of these builders' chunk inputs is completely represented by the
    // prepared maps above. Unknown module kinds retain the full hash path.
    const known = (m: typeof after.modules[number]): boolean =>
      ['stair', 'escalator', 'walkway', 'track', 'pillar', 'platform-edge', 'psd-end', 'lift', 'exit', 'door', 'shelf', 'cubicle', 'sink', 'shop', 'checkout'].includes(m.type)
    const changes = changedModules(before, after)
    return changes.length > 0 && changes.every(known)
  }

  /**
   * Mesh every storey band into chunk meshes (the second half of `setStation`).
   * The orchestrator calls `prepareStation` first, then this, then rebuilds
   * modules, the grid and the level slice — in the order the old method did.
   *
   * Meshes the list `prepareStation` put in `effectiveCells` (document cells plus
   * the generated street window), so the drawn ground is exactly the walked one.
   */
  meshStation(groundOnly = false): void {
    this.meshRevision++
    this.retainedLevelMeshes.clear()
    const local=this.localChunks
    if(local)this.localMeshGeneration++
    this.meshedCellVisits=0
    this.groundTemplateHits=0
    const allCells=this.effectiveCells
    if(local){
      // The halo supplies ceiling classification and unsupported-plate votes;
      // only the affected chunks below emit geometry.
      const buckets=new Set<number>()
      for(const key of local){
        // Numeric chunk keys use the same packed coordinate representation.
        const [x,y]=this.chunkOrigins.get(key)!
        for(const [dx,dy]of columnHalo)buckets.add(chunkColumn(x+dx*CHUNK,y+dy*CHUNK))
      }
      const subset: Cell[] = []
      for (const k of buckets) {
        const bucket = this.cellsByChunk.get(k)
        if (!bucket) continue
        for (const records of bucket.values()) {
          for (const c of records) {
            // A two-cell halo spans at most two 16 m chunks per axis. Its four
            // corner chunks cover exactly the same columns as all 25 probes.
            const x0 = Math.floor((c.x - 2) / CHUNK) * CHUNK, x1 = Math.floor((c.x + 2) / CHUNK) * CHUNK
            const y0 = Math.floor((c.y - 2) / CHUNK) * CHUNK, y1 = Math.floor((c.y + 2) / CHUNK) * CHUNK
            if (local.has(chunkColumn(x0, y0)) || local.has(chunkColumn(x0, y1)) ||
              local.has(chunkColumn(x1, y0)) || local.has(chunkColumn(x1, y1))) subset.push(c)
          }
        }
      }
      this.effectiveCells = subset
    }
    this.chunkKeyCellVisits = 0
    const previousWindow = this.meshedGroundWindow
    if (!groundOnly) this.groundTopology++
    const nextWindow = this.ctx.stationData ? groundWindow(this.ctx.stationData.cells, this.ctx.stationData.modules) : null
    const computedKeys = new Map<string, string>()
    const groundKeys = new Map<string, string>()
    if (groundOnly) for (const key of this.chunkCache.keys()) {
      const [level, pass, xy] = key.split('|')
      if (pass === 'g') groundKeys.set(`${level}|g|${xy}`, key)
    }
    // **One release per rebuild, and it is the keep-aware one.** What the last
    // rebuild left is given back below, once `keep` is known (`releaseChunks` is
    // called a second time with `keepChunkGeometries` set). Releasing here as well
    // would dispose every cached chunk's geometry and outline material *before* the
    // keep set exists — and because `releaseChunks` also empties `chunkMeshes` and
    // `outlineMeshes`, the guarded call would then have nothing left to skip: every
    // edit re-uploaded the whole station's buffers and recompiled the outline
    // program, which is exactly the cost the cache exists to avoid.
    // The meshes `applyLevel` assigns materials to have just been replaced, so the
    // slice has to be applied again even if the view state itself did not change.
    this.ctx.levelKey = ''
    this.ctx.lastChunkMs = 0
    // Group cells into storeys. A storey is a floor on the fixed 5 m editing
    // grid (`LEVEL_STEPS`) plus the walls it grows up to the next grid line, so
    // a cell belongs to the storey at or below it (`storeyBand`). Keying by the
    // *grid* rather than by a contiguous run matters: a lower floor's 5 m wall
    // reaches the floor above, and the raw run then reads as one tall storey,
    // merging two floors into a single band. Bands may overlap in z across
    // columns, so each band meshes exactly its own cells (`emit`) instead of a
    // z window.
    const bandOfCell = new Map<number, number>()
    // The lowest storey each column reaches. A block standing on that storey has
    // nothing under it, so it is a plate hanging in space: it must stay on screen
    // even when its storey sits above the one being looked at. Anything with a
    // storey below it is that lower room's ceiling and goes with the cut.
    const previousGround = local && !this.groundWindowOnly ? new Map<string, number | undefined>() : null
    const gBand = floorBand(GROUND_Z, this.ctx.floors, this.ctx.levelBase, this.ctx.storeyHeight)
    const cellDisplayBand = (c: Cell): number =>
      floorBand(c.z, this.ctx.floors, this.ctx.levelBase, this.ctx.storeyHeight)
    if (!this.groundWindowOnly) {
      if (!local) this.ctx.groundOf.clear()
      else {
        if (this.localRemovedColumns) {
          for (const [x, y] of this.localRemovedColumns) {
            const col = `${x},${y}`
            if (!previousGround!.has(col)) previousGround!.set(col, this.ctx.groundOf.get(col))
            this.ctx.groundOf.delete(col)
          }
        }
        for (const c of this.effectiveCells) {
          const col = `${c.x},${c.y}`
          if (!previousGround!.has(col)) previousGround!.set(col, this.ctx.groundOf.get(col))
          this.ctx.groundOf.delete(col)
        }
      }
      for (const c of this.effectiveCells) {
        if (c.fill !== 'solid') continue
        const k = packKey(c.x, c.y, c.z)
        const band = cellDisplayBand(c)
        bandOfCell.set(k, band)
        const col = `${c.x},${c.y}`
        const prev = this.ctx.groundOf.get(col)
        if (prev === undefined || band < prev) this.ctx.groundOf.set(col, band)
      }
    }
    if (local && previousGround) {
      const groundBand = gBand
      const belowGroundBand = floorBand(GROUND_Z - 1, this.ctx.floors, this.ctx.levelBase, this.ctx.storeyHeight)
      const widenChangedColumn = (x: number, y: number, prevG: number | undefined, nextG: number | undefined): boolean => {
        if (this.localBands) {
          // A pure border-strip street column appearing or vanishing only
          // affects the ground band (and z = -1 below it), not all storeys.
          const pureGround = (prevG === undefined && nextG === groundBand) || (prevG === groundBand && nextG === undefined)
          for (const [dx, dy] of classificationHalo) {
            const column = chunkColumn(x + dx, y + dy)
            if (!local.has(column)) continue
            if (pureGround) {
              const bands = this.localBands.get(column)
              if (bands) { bands.add(groundBand); bands.add(belowGroundBand) }
            } else {
              this.localBands.set(column, null)
            }
          }
          return true
        }
        this.localLevels = null
        return false
      }
      let widenedAll = false
      for (const c of this.effectiveCells) {
        const col = `${c.x},${c.y}`
        const prevG = previousGround.get(col), nextG = this.ctx.groundOf.get(col)
        if (prevG !== nextG) {
          if (!widenChangedColumn(c.x, c.y, prevG, nextG)) { widenedAll = true; break }
        }
      }
      if (!widenedAll && this.localRemovedColumns) {
        for (const [x, y] of this.localRemovedColumns) {
          const col = `${x},${y}`
          const prevG = previousGround.get(col), nextG = this.ctx.groundOf.get(col)
          if (prevG !== nextG) {
            if (!widenChangedColumn(x, y, prevG, nextG)) break
          }
        }
      }
    }
    // Ceilings have an independently hideable pass. Keep every adjacent ordinary
    // face (including the ledge below one) so hiding that pass never opens a block.
    const suspended = this.groundWindowOnly?this.ceilingKeys:ceilingCells(this.effectiveCells, this.ctx.levelBase, this.ctx.storeyHeight, this.ctx.floors, this.groundKeys)
    if(!this.groundWindowOnly){
      if(!local)this.ceilingKeys=new Set(suspended)
      else {
        for(const key of this.ceilingKeys){const x=Math.floor(key/(8192*8192))-4096,y=Math.floor(key/8192)%8192-4096;if(local.has(chunkColumn(x,y)))this.ceilingKeys.delete(key)}
        for(const c of this.effectiveCells){const key=packKey(c.x,c.y,c.z);if(local.has(chunkColumn(c.x,c.y))&&suspended.has(key))this.ceilingKeys.add(key)}
      }
    }
    const byBand = new Map<number, { zLo: number; zHi: number; cells: Array<{ x: number; y: number; z: number }> }>()
    // The street's own pass. It is a storey of its own in everything but name: at
    // `GROUND_Z` with the document holding nothing under it, so it is the plate
    // with nothing under it (`float`) that 隐藏天花板 keeps — but it belongs to
    // nobody's band, which is what lets 隐藏地面 take it away whole. The filling a
    // run derives over the street travels with it, so a surface ramp still shaves
    // the pavement it climbs out of.
    const groundCells: Array<{ x: number; y: number; z: number }> = []
    for (const c of this.effectiveCells) {
      if (c.fill !== 'solid') continue
      const k = packKey(c.x, c.y, c.z)
      if(local&&!local.has(chunkColumn(c.x,c.y)))continue
      const levels=this.localBands?this.localBands.get(chunkColumn(c.x,c.y)):this.localLevels
      if(local&&levels&&!levels.has(this.groundWindowOnly?gBand:bandOfCell.get(k)!))continue
      const fill = this.ctx.slopeFills.has(packKey(c.x, c.y, c.z + 1))
      if (c.z === GROUND_Z) {
        groundCells.push(c)
        if (fill) groundCells.push({ x: c.x, y: c.y, z: c.z + 1 })
        continue
      }
      // Equipment can change the virtual street bounds without touching any
      // authored cell, opening or chunk shape. Their cached passes remain exact:
      // the changing window edge is at least GROUND_MARGIN beyond those cells.
      if (groundOnly) continue
      const band = bandOfCell.get(k) as number
      let entry = byBand.get(band)
      if (!entry) {
        entry = { zLo: c.z, zHi: c.z, cells: [] }
        byBand.set(band, entry)
      }
      if (c.z < entry.zLo) entry.zLo = c.z
      if (c.z > entry.zHi) entry.zHi = c.z
      entry.cells.push(c)
      // The filling this block carries up to a run's truss is meshed with it, in the
      // block's own storey: it is that block's top surface, not a storey of its own.
      // Listing it here is also what makes it part of the chunk's content hash, so a
      // chunk re-meshes when the ground it grows from changes.
      if (fill) entry.cells.push({ x: c.x, y: c.y, z: c.z + 1 })
    }
    // Reuse the incremental 64-shard COW full-station spatial index over oriented `plan` cells
    // (`null` when the station has none, preserving the O(1) voxel path).
    const stationPlanIndex: PlanIndex | null = this.ctx.stationData
      ? (cachedStationPlanIndex(this.ctx.stationData.cells) ?? null)
      : (buildPlanIndex(allCells, CHUNK) ?? null)
    const groundFaceField: GroundFaceField | null = this.ctx.stationData
      ? buildGroundFaceField(
          this.ctx.stationData.cells,
          this.ctx.stationData.modules,
          this.ctx.floors,
          this.ctx.levelBase,
          this.ctx.storeyHeight,
          nextWindow ?? undefined,
        )
      : null
    const groundFaceFinishes = groundFaceFinishMap(this.ctx.stationData?.groundFaces)
    const groundTilesForChunk = (cx: number, cy: number): GroundFaceTile[] | undefined => {
      if (!groundFaceField) return undefined
      const col = packKey(cx, cy, 0)
      const bot = groundFaceField.bottom?.tilesByChunk.get(col)
      const top = groundFaceField.top?.tilesByChunk.get(col)
      if (!bot && !top) return undefined
      if (bot && !top) return bot as GroundFaceTile[]
      if (!bot && top) return top as GroundFaceTile[]
      return [...bot!, ...top!]
    }
    const chunkHasGroundFaceOverlap = (cx: number, cy: number): boolean => {
      if (!groundFaceField) return false
      const col = packKey(cx, cy, 0)
      return groundFaceField.bottom?.chunks.has(col) === true || groundFaceField.top?.chunks.has(col) === true
    }
    // At grade (z = 0), authored `plan` blocks and angled track beds carve exact
    // diagonal footprints out of the virtual street plane so there are zero
    // overlapping street z-fights and zero sawtooth gaps along angled edges.
    let groundPlanIndex: PlanIndex | null = stationPlanIndex
    if (groundCells.length > 0 && nextWindow && this.ctx.stationData) {
      const groundCuts: PlanPolygon[] = []
      const authoredGroundSolid = new Set<number>()
      const authoredGroundVoid = new Set<number>()
      const authoredGroundPlan = new Set<number>()
      const hasGradePlans = stationPlanIndex?.hasPlansOnLevel(GROUND_Z) === true
      let hasAngledGradeTrack = false
      for (const m of this.ctx.stationData.modules) {
        if (m.type !== 'track' || m.z !== GROUND_Z) continue
        if (Number.isInteger(m.rot ?? 0) && !m.diversion) continue
        hasAngledGradeTrack = true
        const d = trackDepth(m), cy = (d - 1) / 2
        if (!m.diversion) {
          const corner = (i: number, j: number): [number, number] => {
            const [px, py] = railPoint(m, i, j)
            return [px + 0.5, py + 0.5]
          }
          groundCuts.push([corner(-0.5, -0.5), corner(m.w - 0.5, -0.5), corner(m.w - 0.5, d - 0.5), corner(-0.5, d - 0.5)])
        } else {
          const steps = Math.max(2, Math.ceil(m.w * 2))
          const pt = (step: number, side: number): [number, number] => {
            const lx = (m.w * step) / steps - 0.5
            const { shift, slope } = turnoutAt(m, lx)
            const off = (side * d) / 2 / Math.hypot(1, slope)
            const [px, py] = railPoint(m, lx - off * slope, cy + shift + off)
            return [px + 0.5, py + 0.5]
          }
          for (let s = 0; s < steps; s++) {
            groundCuts.push([pt(s, -1), pt(s + 1, -1), pt(s + 1, 1), pt(s, 1)])
          }
        }
      }
      if (hasGradePlans || hasAngledGradeTrack) {
        for (const c of this.ctx.stationData.cells) {
          if (c.z !== GROUND_Z) continue
          const ck = packKey(c.x, c.y, GROUND_Z)
          if (c.fill === 'void') { authoredGroundVoid.add(ck); continue }
          if (c.fill !== 'solid') continue
          authoredGroundSolid.add(ck)
          if (c.plan) {
            authoredGroundPlan.add(ck)
            for (const poly of cellWorldPolygons(c)) groundCuts.push(poly)
          }
        }
      }
      if (groundCuts.length > 0) {
        const cutBuckets = new Map<number, PlanPolygon[]>()
        const touchedCoords = new Map<number, [number, number]>()
        for (const poly of groundCuts) {
          const [px0, py0, px1, py1] = polygonBounds(poly)
          const bx0 = Math.floor(px0 - 0.05), bx1 = Math.floor(px1 + 0.05)
          const by0 = Math.floor(py0 - 0.05), by1 = Math.floor(py1 + 0.05)
          for (let bx = bx0; bx <= bx1; bx++) for (let by = by0; by <= by1; by++) {
            const bk = packKey(bx, by, GROUND_Z)
            const list = cutBuckets.get(bk)
            if (list) list.push(poly)
            else cutBuckets.set(bk, [poly])
            touchedCoords.set(bk, [bx, by])
          }
        }
        const clipSquare = (x: number, y: number, cutters: readonly PlanPolygon[]): number[][] => {
          const sq: PlanPolygon = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]]
          return subtractPolygons([sq], cutters).map((poly) => poly.flatMap(([px, py]) => [px - x, py - y]))
        }
        const nextGround: Array<PlanCell> = []
        const overlayGroundPlans: Cell[] = []
        const seenVirtual = new Set<number>()
        for (const c of groundCells) {
          if (c.z !== GROUND_Z) { nextGround.push(c); continue }
          const k = packKey(c.x, c.y, GROUND_Z)
          if (!this.groundKeys.has(k)) { nextGround.push(c); continue }
          seenVirtual.add(k)
          const cutters = cutBuckets.get(k)
          if (!cutters) { nextGround.push(c); continue }
          const patches = clipSquare(c.x, c.y, cutters)
          if (patches.length === 0) continue
          const clipped: PlanCell = {
            x: c.x, y: c.y, z: GROUND_Z,
            plan: [0, 0, 1, 0, 1, 1, 0, 1],
            patches,
            defaultFinish: true,
          }
          nextGround.push(clipped)
          overlayGroundPlans.push({ ...clipped, fill: 'solid' })
        }
        // Fill street corners where an authored `plan` cell or angled track hole
        // left part of a street square uncovered outside the diagonal edge.
        for (const [bk, [bx, by]] of touchedCoords) {
          if (seenVirtual.has(bk)) continue
          if (bx < nextWindow.x0 || bx > nextWindow.x1 || by < nextWindow.y0 || by > nextWindow.y1) continue
          if (local && !local.has(chunkColumn(bx, by))) continue
          if (authoredGroundVoid.has(bk)) continue
          if (authoredGroundSolid.has(bk) && !authoredGroundPlan.has(bk)) continue
          const cutters = cutBuckets.get(bk)
          if (!cutters) continue
          const patches = clipSquare(bx, by, cutters)
          if (patches.length === 0) continue
          const clipped: PlanCell = {
            x: bx, y: by, z: GROUND_Z,
            plan: [0, 0, 1, 0, 1, 1, 0, 1],
            patches,
            defaultFinish: true,
          }
          nextGround.push(clipped)
          overlayGroundPlans.push({ ...clipped, fill: 'solid' })
        }
        groundCells.length = 0
        for (const item of nextGround) groundCells.push(item)
        groundPlanIndex = overlayPlanIndex(stationPlanIndex, overlayGroundPlans, CHUNK) ?? stationPlanIndex
      }
    }
    const groundEmit = new Set<number>()
    for (const c of groundCells) groundEmit.add(packKey(c.x, c.y, c.z))
    // Solid set of just those unsupported plates, for meshing them on their own.
    // A block a ramp carve orphaned is skipped: it is the ceiling over that
    // opening (tagged by `carveRampOpenings`), so it belongs to the storey below
    // and is cut with it rather than ghosted above the active level.
    const floating = new Set<number>()
    for (const c of this.effectiveCells) {
      if (groundOnly) break
      if (c.fill !== 'solid') continue
      if (c.tags?.includes(OPENING_CEILING) || suspended.has(packKey(c.x,c.y,c.z))) continue
      if (bandOfCell.get(packKey(c.x, c.y, c.z)) === this.ctx.groundOf.get(`${c.x},${c.y}`)) floating.add(packKey(c.x, c.y, c.z))
    }
    const box = new THREE.Box3()
    // Everything the mesher reads for one chunk, hashed. A chunk whose key is
    // unchanged meshes byte-identically, so its last meshes are reused as they are.
    // `pass` is part of the key because the same cells are meshed on their own when
    // they are unsupported plates — and the street with them — so which pass a
    // chunk belongs to is part of what it draws, and a chunk that changes pass must
    // re-mesh.
    //
    // Independently hidden passes (ceilings and the z = 0 ground plane) must never
    // cull faces of blocks in other passes, so 隐藏天花板 and 隐藏地面 never leave
    // adjacent blocks hollow or missing their caps/sides.
    const groundKeyZ = 4096 + GROUND_Z
    const isNonOccluding = (pass: ChunkPass, k: number): boolean =>
      (pass !== 'c' && suspended.has(k)) ||
      (pass !== 'g' && (k % 8192) === groundKeyZ)
    // The mesher culls every face against its immediate neighbour, which often
    // lives in the next chunk: without the 1-cell halo below, deleting a block
    // leaves the neighbouring chunk's key unchanged, so its stale mesh (with the
    // now-exposed face still culled) is reused and the hole never draws until a
    // reload rebuilds every key from scratch.
    const chunkKey = (
      levelZ: number,
      cx: number,
      cy: number,
      pass: ChunkPass,
      cells: Array<{ x: number; y: number; z: number }>,
      emit: ReadonlySet<number>,
      sideSolid: ReadonlySet<number>,
      cover?: ReadonlySet<number>,
    ): string => {
      const address = `${levelZ}|${pass}|${cx},${cy}`
      const computed = computedKeys.get(address)
      if (computed) return computed
      if(local && !groundOnly){
        // The bounded edit already proved exactly which chunks can change.
        // They rebuild below, so hashing their cells/halos cannot retain more
        // geometry. Remote chunks keep their original keys and allocations.
        const result=`${address}|edit:${this.localMeshGeneration}`
        computedKeys.set(address,result)
        return result
      }
      const retainedGround = groundKeys.get(address)
      if (groundOnly && pass === 'g' && previousWindow && nextWindow) {
        // Only the rectangular window changed; authored holes, finishes,
        // ramps and halo votes are fixed for this topology generation.
        const clip = (w: typeof nextWindow) => `${Math.max(cx-1,w.x0)},${Math.min(cx+CHUNK,w.x1)},${Math.max(cy-1,w.y0)},${Math.min(cy+CHUNK,w.y1)}`
        const clipped = clip(nextWindow)
        const result = retainedGround && clip(previousWindow) === clipped ? retainedGround :
          `${address}|ground:${this.groundTopology}:${clipped}`
        computedKeys.set(address, result)
        return result
      }
      this.chunkKeyCellVisits += cells.length
      let h = 2166136261
      let n = 0
      for (const c of cells) {
        const k = packKey(c.x, c.y, c.z)
        if (this.ctx.hiddenCells.has(k)) continue
        h = Math.imul(h ^ c.x, 16777619)
        h = Math.imul(h ^ c.y, 16777619)
        h = Math.imul(h ^ c.z, 16777619)
        const plan = (c as Cell).plan
        for(const value of (c as Cell).planUv??[]) h=Math.imul(h ^ Math.round(value*1e6),16777619)
        if (plan) for (const coord of plan) h = Math.imul(h ^ Math.round(coord*1e6),16777619)
        const patches = (c as Cell).patches
        if (patches) {
          h = Math.imul(h ^ patches.length,16777619)
          for (const poly of patches) for(const coord of poly) h = Math.imul(h ^ Math.round(coord*1e6),16777619)
        }
        // Which shape the cell draws, and which way round: a 半墙 the player re-tags
        // (or a wall that becomes one), or a 三角 turned to another corner, meshes
        // differently at the same coordinates.
        const inset = this.platformInsets.get(k)
        if (inset) for (const value of Object.values(inset)) h = Math.imul(h ^ Math.round(value * 1024), 16777619)
        const shape = this.ctx.thinSides.get(k)
        if (shape !== undefined) h = Math.imul(h ^ shapeKey(shape), 16777619)
        // Where a run cuts the cell's top: placing or deleting a 楼梯 / 扶梯 changes
        // this map without moving a single block, so the cut has to be part of what
        // makes a chunk's mesh, or the ground under the run would keep the old shape.
        const cut = this.ctx.slopeCuts.get(k)
        if (cut !== undefined) {
          // Include every footprint and plane: shape changes need fresh chunks/ghosts.
          for (const char of JSON.stringify([cut.base, cut.patches, cut.finish, cut.noFill, cut.ownBody])) h = Math.imul(h ^ char.charCodeAt(0), 16777619)
          h = Math.imul(h ^ cut.axis.charCodeAt(0), 16777619)
          h = Math.imul(h ^ Math.round(cut.lo * 1024), 16777619)
          h = Math.imul(h ^ Math.round(cut.hi * 1024), 16777619)
          // How wide the run's drawn body is where the cut names a filling: an
          // escalator's truss box is narrower than the cell, and which run owns the cut
          // decides the shape the mesher draws there.
          if (cut.half !== undefined) h = Math.imul(h ^ Math.round(cut.half * 1024), 16777619)
        }
        const fin = this.ctx.finishes.get(k)
        if (fin) {
          // A custom-tinted finish id is a string; hash its characters, not its object.
          for (const id of [fin.top, fin.bottom, fin.e, fin.w, fin.n, fin.s]) {
            if (id === undefined) continue
            for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
            h = Math.imul(h ^ id.length, 16777619)
          }
        }
        // A cap lives or dies by the cover over it, which is no chunk of its own:
        // the storey pass reads it from its own emit (hashed above as cells), but
        // the plate and street passes read cover the chunk does not hold — so a
        // slab laid overhead must change their key, or the old cap is reused.
        if (pass !== 's') {
          const above = packKey(c.x, c.y, c.z + 1)
          const covered = !isNonOccluding(pass, above) &&
            (this.ctx.solid.has(above) || this.ctx.slopeFills.has(above))
          h = Math.imul(h ^ (covered ? 11 : 3), 16777619)
        }
        n++
      }
      // The 1-cell halo: every face the mesher emits depends on the neighbour
      // across it (`sideOpen` sides, `draws`/`standsOn` caps, the ridge-neighbour
      // check and the plate pass's `cover`), with the same votes `meshChunk`
      // reads — the pass's own solid set minus hidden cells and fillings for
      // sides, that set or the filling for caps, the whole-station cover for the
      // plate pass and the pass's emit otherwise, plus the neighbour's shape.
      // Halo coordinates hash in sorted order so the key is stable.
      {
        const halo = new Map<number, { x: number; y: number; z: number }>()
        const addHalo = (x: number, y: number, z: number): void => {
          const hk = packKey(x, y, z)
          if (halo.has(hk)) return
          halo.set(hk, { x, y, z })
        }
        for (const c of cells) {
          // Ambient occlusion reads the cells above and below this course.
          for (const dz of [-1, 1, 2]) addHalo(c.x, c.y, c.z + dz)
          // At a chunk edge, side/corner ambient occlusion also reads diagonals
          // across the boundary. Hash only those external votes; local cells are
          // already covered by this chunk's own input and keep edits bounded.
          for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
            if (Math.floor((c.x + dx) / CHUNK) * CHUNK === cx &&
                Math.floor((c.y + dy) / CHUNK) * CHUNK === cy) continue
            for (const dz of [-1, 0, 1, 2]) addHalo(c.x + dx, c.y + dy, c.z + dz)
          }
        }
        const sorted = [...halo.values()].sort((a, b) => packKey(a.x, a.y, a.z) - packKey(b.x, b.y, b.z))
        for (const nb of sorted) {
          const hk = packKey(nb.x, nb.y, nb.z)
          h = Math.imul(h ^ nb.x, 16777619)
          h = Math.imul(h ^ nb.y, 16777619)
          h = Math.imul(h ^ nb.z, 16777619)
          const vote =
            sideSolid.has(hk) && !isNonOccluding(pass, hk) && !this.ctx.hiddenCells.has(hk) && !this.ctx.slopeFills.has(hk) ? 1 : 0
          h = Math.imul(h ^ (vote + 2), 16777619)
          const drawsHere = !isNonOccluding(pass, hk) && (sideSolid.has(hk) || this.ctx.slopeFills.has(hk)) ? 1 : 0
          h = Math.imul(h ^ (drawsHere + 5), 16777619)
          if (cover !== undefined) {
            const coveredHere = !isNonOccluding(pass, hk) && (cover.has(hk) || this.ctx.slopeFills.has(hk)) ? 1 : 0
            h = Math.imul(h ^ (coveredHere + 9), 16777619)
          } else {
            h = Math.imul(h ^ (emit.has(hk) && !isNonOccluding(pass, hk) ? 14 : 7), 16777619)
          }
          const inset = this.platformInsets.get(hk)
          if (inset) for (const value of Object.values(inset)) h = Math.imul(h ^ Math.round(value * 1024), 16777619)
          const haloCut = this.ctx.slopeCuts.get(hk)
          if (haloCut) for (const char of JSON.stringify(haloCut)) h = Math.imul(h ^ char.charCodeAt(0), 16777619)
          const haloShape = this.ctx.thinSides.get(hk)
          if (haloShape !== undefined) h = Math.imul(h ^ shapeKey(haloShape), 16777619)
        }
        const activePlanIdx = pass === 'g' ? groundPlanIndex : stationPlanIndex
        if (activePlanIdx) {
          const zLo = cells.reduce((m, c) => Math.min(m, c.z), Infinity)
          const zHi = cells.reduce((m, c) => Math.max(m, c.z), -Infinity)
          for (let pz = zLo - 1; pz <= zHi + 1; pz++) {
            const nearPlans = activePlanIdx.entriesInBox(cx - 4, cy - 4, cx + CHUNK + 4, cy + CHUNK + 4, pz)
            for (const e of nearPlans) {
              h = Math.imul(h ^ e.key, 16777619)
              for (const poly of e.polys) {
                h = Math.imul(h ^ poly.length, 16777619)
                for (const pt of poly) {
                  h = Math.imul(h ^ Math.round(pt[0] * 1e4), 16777619)
                  h = Math.imul(h ^ Math.round(pt[1] * 1e4), 16777619)
                }
              }
            }
          }
        }
        if (pass === 'g' && groundFaceField) {
          const legacyCellFinish = (gx: number, gy: number, f: 'top' | 'bottom') =>
            this.ctx.finishes.get(packKey(gx, gy, GROUND_Z))?.[f]
          const hashLayer = (layer: GroundFaceField['bottom']): void => {
            if (!layer) return
            const overlap = layer.tilesInBox(cx - 1, cy - 1, cx + CHUNK + 1, cy + CHUNK + 1)
            h = Math.imul(h ^ overlap.length, 16777619)
            for (let i = 0; i < overlap.length; i++) {
              const t = overlap[i]!
              h = Math.imul(h ^ t.axis, 16777619)
              h = Math.imul(h ^ t.x, 16777619)
              h = Math.imul(h ^ t.y, 16777619)
              for (const poly of t.polys) {
                h = Math.imul(h ^ poly.length, 16777619)
                for (const pt of poly) {
                  h = Math.imul(h ^ Math.round(pt[0] * 1e4), 16777619)
                  h = Math.imul(h ^ Math.round(pt[1] * 1e4), 16777619)
                }
              }
              const fin = resolveGroundFaceFinish(groundFaceFinishes, legacyCellFinish, t)
              for (let j = 0; j < fin.length; j++) h = Math.imul(h ^ fin.charCodeAt(j), 16777619)
            }
          }
          hashLayer(groundFaceField.bottom)
          hashLayer(groundFaceField.top)
        }
      }
      const result = `${address}|${n}:${h >>> 0}`
      computedKeys.set(address, result)
      return result
    }
    const reuse = new Map(this.chunkCache)
    // Which cached chunks this rebuild will keep, decided **before** anything is
    // released: a reused chunk's `BufferGeometry` must survive the sweep, because a
    // disposed geometry is not re-uploaded and its meshes would draw nothing.
    const keep = new Set<string>()
    const remote=(key:string):boolean=>{
      const [level,pass,xy]=key.split('|'),[x,y]=xy.split(',').map(Number),column=chunkColumn(x,y)
      const levels=this.localBands?this.localBands.get(column):this.localLevels
      return !!local&&(groundOnly&&pass!=='g'||!local.has(column)||!!levels&&!levels.has(Number(level)))
    }
    if(local)for(const key of reuse.keys())if(remote(key))keep.add(key)
    if (groundOnly) for (const [key, entry] of reuse) {
      if (!entry.meshes[0]?.userData.ground) keep.add(key)
    }
    {
      const groupByChunk = (list: Array<{ x: number; y: number; z: number }>): Map<string, Array<{ x: number; y: number; z: number }>> => {
        const perChunk = new Map<string, Array<{ x: number; y: number; z: number }>>()
        for (const c of list) {
          const k = `${Math.floor(c.x / CHUNK) * CHUNK},${Math.floor(c.y / CHUNK) * CHUNK}`
          const entry = perChunk.get(k)
          if (entry) entry.push(c)
          else perChunk.set(k, [c])
        }
        return perChunk
      }
      // Mirrors the three passes below exactly, so the keys match: the storey's
      // own cells, the unsupported plates among them, and the street's pass.
      // The plate list carries the same truss-filling extras as the meshing
      // call below, or its keys would never match a built chunk.
      for (const [levelZ, band] of byBand) {
        const emit = new Set<number>()
        for (const c of band.cells) emit.add(packKey(c.x, c.y, c.z))
        for (const [k, list] of groupByChunk(band.cells.filter(c => !suspended.has(packKey(c.x,c.y,c.z))))) {
          const [cx, cy] = k.split(',').map(Number)
          const key = chunkKey(levelZ, cx, cy, 's', list, emit, this.ctx.solid)
          if (reuse.has(key)) keep.add(key)
        }
        for (const [k,list] of groupByChunk(band.cells.filter(c => suspended.has(packKey(c.x,c.y,c.z))))) {
          const [cx,cy]=k.split(',').map(Number)
          const key=chunkKey(levelZ,cx,cy,'c',list,emit,this.ctx.solid)
          if(reuse.has(key))keep.add(key)
        }
        const plates = band.cells.filter((c) => floating.has(packKey(c.x, c.y, c.z)))
        const floats = plates.concat(
          plates
            .filter((c) => this.ctx.slopeFills.has(packKey(c.x, c.y, c.z + 1)))
            .map((c) => ({ x: c.x, y: c.y, z: c.z + 1 })),
        )
        if (floats.length > 0) {
          for (const [k, list] of groupByChunk(floats)) {
            const [cx, cy] = k.split(',').map(Number)
            const key = chunkKey(levelZ, cx, cy, 'f', list, emit, floating, this.ctx.solid)
            if (reuse.has(key)) keep.add(key)
          }
        }
      }
      const groundKeepChunks = groupByChunk(groundCells)
      if (groundFaceField) {
        const ensureChunk = (layer: GroundFaceField['bottom']): void => {
          if (!layer) return
          for (const ck of layer.tilesByChunk.keys()) {
            const cx = Math.floor(ck / 67108864) - 4096
            const cy = Math.floor((ck % 67108864) / 8192) - 4096
            if (local && !local.has(chunkColumn(cx, cy))) continue
            const k = `${cx},${cy}`
            if (!groundKeepChunks.has(k)) groundKeepChunks.set(k, [])
          }
        }
        ensureChunk(groundFaceField.bottom)
        ensureChunk(groundFaceField.top)
      }
      for (const [k, list] of groundKeepChunks) {
        const [cx, cy] = k.split(',').map(Number)
        const key = chunkKey(gBand, cx, cy, 'g', list, groundEmit, this.ctx.solid)
        if (reuse.has(key)) keep.add(key)
      }
    }
    // The one release: everything the last rebuild made that this rebuild is not
    // about to reuse. A kept chunk's geometry and its per-chunk outline material
    // survive it, so re-adding the cached meshes below costs no re-upload and no
    // program recompile.
    if(local && !groundOnly)for(const key of keep)if(!remote(key))keep.delete(key)
    if(groundOnly||local)for(const [key,entry] of reuse)if(keep.has(key))
      for(const mesh of [...entry.meshes,...entry.outlines])this.retainedLevelMeshes.add(mesh)
    this.keepChunkGeometries = keep
    this.releaseChunks(groundOnly || !!local)
    this.ctx.scene.remove(...this.levelGroups.values())
    this.levelGroups.clear()
    this.keepChunkGeometries = null
    const nextCache = new Map<string, { key: string; meshes: THREE.Mesh[]; outlines: THREE.Mesh[]; geometries: THREE.BufferGeometry[] }>()
    if (groundOnly || local) for (const [key, entry] of reuse) {
      if (local ? !remote(key) : entry.meshes[0]?.userData.ground) continue
      nextCache.set(key, entry)
      for (const mesh of [...entry.meshes, ...entry.outlines]) {
        const levelZ = mesh.userData.levelZ as number
        let group = this.levelGroups.get(levelZ)
        if (!group) {
          group = new THREE.Group(); group.userData.levelZ = levelZ
          group.matrixAutoUpdate = false
          this.levelGroups.set(levelZ, group); this.ctx.scene.add(group)
        }
        group.add(mesh)
        if (entry.outlines.includes(mesh)) { this.outlineMeshes.push(mesh); this.outlineSet.add(mesh) }
        else { this.chunkMeshes.push(mesh); if (mesh.geometry.boundingBox) box.union(mesh.geometry.boundingBox) }
      }
    }
    const meshBand = (group: THREE.Group, levelZ: number, cells: Array<{ x: number; y: number; z: number }>, solid: Set<number>, emit: Set<number>, pass: ChunkPass, cover?: ReadonlySet<number>): void => {
      // Chunks are grouped once and meshed from that chunk's own cells, rather than
      // walking the whole 16³ volume with an `emit` test per cell: the volume is
      // mostly air, and a band that spans several z levels visited every column for
      // every level in it.
      const byChunk = new Map<string, { cx: number; cy: number; cells: Array<{ x: number; y: number; z: number }> }>()
      for (const c of cells) {
        const cx = Math.floor(c.x / CHUNK) * CHUNK
        const cy = Math.floor(c.y / CHUNK) * CHUNK
        const k = `${cx},${cy}`
        let entry = byChunk.get(k)
        if (!entry) byChunk.set(k, (entry = { cx, cy, cells: [] }))
        entry.cells.push(c)
      }
      if (pass === 'g' && groundFaceField) {
        const ensureMeshChunk = (layer: GroundFaceField['bottom']): void => {
          if (!layer) return
          for (const ck of layer.tilesByChunk.keys()) {
            const cx = Math.floor(ck / 67108864) - 4096
            const cy = Math.floor((ck % 67108864) / 8192) - 4096
            if (local && !local.has(chunkColumn(cx, cy))) continue
            const k = `${cx},${cy}`
            if (!byChunk.has(k)) byChunk.set(k, { cx, cy, cells: [] })
          }
        }
        ensureMeshChunk(groundFaceField.bottom)
        ensureMeshChunk(groundFaceField.top)
      }
      for (const { cx, cy, cells: chunkCells } of byChunk.values()) {
        if(pass==='g')chunkCells.sort((a,b)=>a.x-b.x||a.y-b.y||a.z-b.z)
        const key = chunkKey(levelZ, cx, cy, pass, chunkCells, emit, solid, cover)
        // Unchanged since the last rebuild: keep the meshes, their GPU geometry and
        // their material wiring, and only put them back in the group.
        const keptEntry = keep.has(key) ? reuse.get(key) : undefined
        if (keptEntry) {
          nextCache.set(key, keptEntry)
          for (const m of keptEntry.meshes) {
            group.add(m)
            this.chunkMeshes.push(m)
            if (m.geometry.boundingBox) box.union(m.geometry.boundingBox)
          }
          for (const o of keptEntry.outlines) {
            group.add(o)
            this.outlineMeshes.push(o)
            this.outlineSet.add(o)
          }
          continue
        }
        // 隐藏墙壁 wall columns: any (x, y) whose cells fill the storey from the
        // metre above the slab to its top (block, 三角, 半墙, thin or tinted block
        // alike) is one vertical slice, however it was built. Street pass excluded.
        let wallCells: Set<number> | undefined
        if (pass !== 'g') {
          if (this.wallTaggedFor !== this.ctx.stationData) {
            this.wallTagged = taggedWallKeys(this.ctx.stationData?.cells ?? [])
            this.wallTaggedFor = this.ctx.stationData
          }
          const bandH = floorHeightAt(levelZ, this.ctx.floors, this.ctx.levelBase, this.ctx.storeyHeight)
          const columns = new Map<number, boolean>()
          for (const c of chunkCells) {
            const ck = c.x * 65536 + c.y
            let full = columns.get(ck)
            if (full === undefined) {
              full = isFullStoreyColumn(this.ctx.solid, c.x, c.y, levelZ, bandH)
              columns.set(ck, full)
            }
            if (full || this.wallTagged.has(packKey(c.x, c.y, c.z))) (wallCells ??= new Set()).add(packKey(c.x, c.y, c.z))
          }
        }
        const nonOccluding = { has: (k: number): boolean => isNonOccluding(pass, k) }
        const activePlanIndex = pass === 'g' ? groundPlanIndex : stationPlanIndex
        const gfTiles = pass === 'g' ? groundTilesForChunk(cx, cy) : undefined
        const gfInput = pass === 'g' && groundFaceField && (gfTiles || chunkHasGroundFaceOverlap(cx, cy))
          ? { field: groundFaceField, finishes: groundFaceFinishes, tiles: gfTiles }
          : null
        const build=()=>meshChunk(solid, this.ctx.finishes, cx, cy, levelZ, levelZ, emit, this.ctx.hiddenCells, chunkCells, this.ctx.thinSides, this.ctx.slopeCuts, this.ctx.slopeFills, cover, this.platformInsets, nonOccluding, wallCells, undefined, activePlanIndex, gfInput)
        let chunk:ChunkGeometry
        if(pass==='g'&&nextWindow&&!gfInput&&!chunkCells.some(c=>(c as Cell).plan)&&!groundPlanIndex?.hasPlanNearChunk(cx,cy,GROUND_Z))chunk=this.plainGround(chunkCells,cx,cy,nextWindow,build)
        else {this.meshedCellVisits+=chunkCells.length;chunk=build()}
        if (chunk.triangles === 0) continue
        this.ctx.lastChunkMs = Math.max(this.ctx.lastChunkMs, chunk.ms)
        const meshes: THREE.Mesh[] = []
        const outlines: THREE.Mesh[] = []
        // One mesh per finish, sharing the chunk geometry where faces agree.
        for (const part of chunk.parts) {
          const geo = new THREE.BufferGeometry()
          geo.setAttribute('position', new THREE.BufferAttribute(part.positions, 3))
          geo.setAttribute('normal', new THREE.BufferAttribute(part.normals, 3))
          geo.setAttribute('color', new THREE.BufferAttribute(part.colors, 3))
          geo.setAttribute('uv', new THREE.BufferAttribute(part.uvs, 2))
          if(part.finishAxis) geo.setAttribute('finishAxis',new THREE.BufferAttribute(part.finishAxis,2))
          geo.setIndex(new THREE.BufferAttribute(part.indices, 1))
          geo.computeBoundingBox()
          if (geo.boundingBox) box.union(geo.boundingBox)
          const mesh = new THREE.Mesh(geo, this.ctx.mats.chunkFinish ? this.ctx.mats.chunkFinish(part.finish, pass === 'c', !!part.finishAxis) : this.ctx.mats.finish(part.finish))
          mesh.matrixAutoUpdate = false
          mesh.userData.levelZ = levelZ
          mesh.userData.cells = chunkCells.length
          if (part.tileHits) mesh.userData.tileHits = part.tileHits
          // Tag wall faces so 隐藏墙壁 can fade them alone; z = 0 ground pass cells are
          // treated uniformly regardless of wall/authored/default origin.
          mesh.userData.wall = pass !== 'g' && (part.wall === true || finishDef(part.finish).family === 'wall')
          // An unsupported plate — and, on its own pass, the street: a plate is the
          // one thing 隐藏天花板 keeps above the room being edited, and the street is
          // the one plate 隐藏地面 can take away whole.
          mesh.userData.suspendedCeiling = pass === 'c'
          mesh.userData.float = pass === 'f' || pass === 'g'
          mesh.userData.ground = pass === 'g'
          group.add(mesh)
          this.chunkMeshes.push(mesh)
          meshes.push(mesh)
          // Block outlines (inverted hull) removed: they read as a detached face at
          // glancing angles. No outline mesh is emitted per chunk part.
        }
        if (meshes.length > 0) {
          // Every part's geometry, not just the first: a chunk is one mesh per
          // finish, and keeping the geometry of a reused chunk means keeping all of
          // them — the rest are disposes of in `releaseChunks` otherwise, and a
          // disposed geometry is never re-uploaded.
          nextCache.set(key, { key, meshes, outlines, geometries: meshes.map((m) => m.geometry) })
        }
      }
    }
    for (const [levelZ, band] of byBand) {
      // Local edits have already restored remote chunks into this storey's
      // group. Reuse it so every drawn chunk remains owned by levelGroups;
      // replacing the map entry leaves the old group permanently in the scene.
      let group = this.levelGroups.get(levelZ)
      if (!group) {
        group = new THREE.Group()
        group.matrixAutoUpdate = false
        group.userData.levelZ = levelZ
        this.levelGroups.set(levelZ, group)
        this.ctx.scene.add(group)
      }
      // Emit exactly this band's cells: runs overlap in z across columns, so a
      // chunk's z window alone would mesh a neighbouring storey too. Both passes
      // read the same set — the second only meshes the plates with nothing under
      // them — so it is built once and the floating pass is handed the short list
      // of unsupported cells rather than walking the whole storey again.
      const emit = new Set<number>()
      for (const c of band.cells) emit.add(packKey(c.x, c.y, c.z))
      // The whole storey, then its unsupported plates on their own, so the two can
      // be shown separately: a storey below the active level draws whole, while a
      // plate hanging above it still stays on screen.
      meshBand(group, levelZ, band.cells.filter(c => !suspended.has(packKey(c.x,c.y,c.z))), this.ctx.solid, emit, 's')
      meshBand(group, levelZ, band.cells.filter(c => suspended.has(packKey(c.x,c.y,c.z))), this.ctx.solid, emit, 'c')
      const plates = band.cells.filter((c) => floating.has(packKey(c.x, c.y, c.z)))
      if (plates.length > 0) {
        // The ground a plate carries up to a run's truss is meshed with it here too,
        // so the plate draws the same surface in both passes: the second pass holds
        // only the plates as solid, and the filling standing on one would otherwise
        // be left out — and cull the plate's own top face for nothing.
        const floats = plates.concat(
          plates
            .filter((c) => this.ctx.slopeFills.has(packKey(c.x, c.y, c.z + 1)))
            .map((c) => ({ x: c.x, y: c.y, z: c.z + 1 })),
        )
        // `floating` — the whole set, the street included — is what this pass culls
        // against, while only the plates the document owns are meshed here. The
        // street is a plate too, but it has a pass of its own below: drawn by both
        // would be the same surface twice. Caps additionally cull against the whole
        // station (`cover`), so this pass never draws a cap the storey pass culls.
        meshBand(group, levelZ, floats, floating, emit, 'f', this.ctx.solid)
      }
    }
    // The street's pass: the generated window, in the group of the storey it lies
    // in, so the slice rules that already apply to band 0 apply to it — and so
    // 隐藏地面 (`LevelSystem.applyLevel`) can take the whole plane away by hiding
    // these meshes, with no rebuild and no cell of the document touched.
    if (groundCells.length > 0) {
      const groundBand = gBand
      let group = this.levelGroups.get(groundBand)
      if (!group) {
        group = new THREE.Group()
        group.matrixAutoUpdate = false
        group.userData.levelZ = groundBand
        this.levelGroups.set(groundBand, group)
        this.ctx.scene.add(group)
      }
      meshBand(group, groundBand, groundCells, this.ctx.solid, groundEmit, 'g')
    }
    // releaseChunks already disposed the entries outside keep. Disposing them
    // again here releases the same GPU allocation twice.
    this.chunkCache = nextCache
    this.meshedGroundWindow = nextWindow
    this.effectiveCells=allCells
    this.ctx.bounds = box
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, 0, 0), new THREE.Vector3(8, 8, 8))
    // The 剖切 plane is not this system's: `SectionSystem` owns it, and keeping
    // one `THREE.Plane` object alive across a rebuild is what lets the chunk
    // materials go on sharing it by reference. A fresh plane here would leave
    // every material clipped by a surface that no longer moves.
  }

  outlineMaterial(): THREE.Material {
    const m = this.ctx.mats.outline.clone()
    m.onBeforeCompile = (shader) => {
      shader.uniforms.outlineWidth = { value: 0.05 }
      shader.vertexShader = 'uniform float outlineWidth;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n transformed += normal * outlineWidth;',
      )
    }
    return m
  }

  disposeChunks(): void {
    this.releaseChunks()
    this.ctx.scene.remove(...this.levelGroups.values())
    this.levelGroups.clear()
    // The shop-wall pick proxies are scene-lifetime singletons sharing one
    // geometry/material: without this a disposed scene keeps them and the group.
    this.wallPick.clear()
    this.ctx.scene.remove(this.wallPick)
    this.wallPickGeo.dispose()
    this.wallPickMat.dispose()
    // `dispose()` is the end of the road, so the cache's own references go too — the
    // geometry itself was already released by `releaseChunks` above.
    this.chunkCache.clear()
    this.cellsByChunk.clear()
    this.chunkOrigins.clear()
    this.localChunks=null
    this.localLevels=null
    this.localBands=null
    this.localRemovedColumns=null
    this.preparedShopsModules=null
    this.preparedShops=[]
    this.preparedHiddenModulesSource=null
    this.preparedHiddenModules=[]
    this.groundTemplates.clear()
    this.ceilingKeys.clear()
    this.groundWindowOnly=false
    this.retainedLevelMeshes.clear()
    this.meshRevision++
    this.effectiveCells=[]
  }

  /**
   * Release the rebuilt chunk geometry and the per-chunk outline materials, without
   * touching the scene graph or the chunk cache.
   *
   * `setStation` calls this to put down everything the *last* rebuild left, then
   * re-adds from `chunkCache` the chunks whose content did not change — so the
   * geometry here is still wanted by the cache entries, which is why this is split
   * from the cache's own pruning (see the stale sweep in `meshStation`).
   */
  releaseChunks(preserveSliceMaterials = false): void {
    // Geometries are shared between a chunk mesh and its outline mesh, and the
    // surface materials are shared across chunks: only the geometry and the
    // per-chunk outline material are ours to dispose.
    //
    // A chunk the rebuild is about to reuse is skipped: its geometry is handed
    // straight back to a fresh group, and disposing it would drop it from the GPU
    // without a re-upload, so the reused meshes would draw nothing.
    const keep = this.keepChunkGeometries
    const kept = keep ? new Set<THREE.BufferGeometry>() : null
    const keptOutline = keep ? new Set<THREE.Material>() : null
    if (keep) {
      for (const entry of this.chunkCache.values()) {
        if (!keep.has(entry.key)) continue
        for (const g of entry.geometries) kept?.add(g)
        for (const o of entry.outlines) keptOutline?.add(o.material as THREE.Material)
      }
    }
    for (const m of this.chunkMeshes) {
      if (kept?.has(m.geometry)) continue
      m.geometry.dispose()
    }
    for (const m of this.outlineMeshes) {
      const mat = m.material as THREE.Material
      if (keptOutline?.has(mat)) continue
      mat.dispose()
    }
    // The 显示其他层 / 隐藏墙壁 caches are keyed by the very materials just dropped —
    // an outline material is minted per chunk part per rebuild, and a module-local
    // plate material per module. Left alone they grow for the whole session, and
    // each entry pins a material (and, through `Material.clone`, its `map` texture)
    // that nothing else references any more. Dropping what is now unreachable is
    // all this needs: every live material is re-cached on the next `applyLevel`.
    if (!preserveSliceMaterials) {
      for (const m of this.ctx.dimMats.values()) m.dispose()
      for (const m of this.ctx.clearMats.values()) m.dispose()
      this.ctx.dimMats.clear()
      this.ctx.clearMats.clear()
    }
    this.chunkMeshes = []
    this.outlineMeshes = []
    this.outlineSet = new Set()
  }
}
