// LevelSystem — storey slicing: which storeys draw, ghost or hide the rest,
// fade walls, hold 隐藏界面 (moved verbatim from `render/scene.ts`:
// `setLevel`, `setAutoCeiling`, `applyLevel`, `applyGroupLevel`, `baseOf`,
// `dimOf`, `clearOf`, `setHideWalls`).
//
// The rule itself is `render/levelSlicing.ts`; this is only the walk over the
// scene. 显示其他层 off is absolute; on, the other storeys draw as 35% ghosts;
// 隐藏界面 draws everything crisp, because it is asking to see the station rather
// than the storey being edited. The dim/clear caches are keyed by live materials
// and are dropped with the chunk rebuild (`releaseChunks`), or they would pin
// dead materials forever. The 剖切 clip is not here any more: `SectionSystem`
// owns the plane and the highlighted surface.

import * as THREE from 'three'
import { STOREY_HEIGHT } from '../../../sim/constants.ts'
import { areFloorsNear, floorElevations, floorsKey } from '../../../sim/floors.ts'
import { boundedLevelVisible, contactShadowVisible, isGradeModule, levelSide, sliceOptions, trainVisible, unsupportedAbove } from '../../levelSlicing.ts'
import type { SliceOptions } from '../../levelSlicing.ts'
import { isDenseStation } from '../../detailPolicy.ts'
import { ghostMaterial } from '../../materials.ts'
import { SceneSystem } from './SceneSystem.ts'
import type { SceneContext } from './SceneSystem.ts'
import { isSurfaceObject } from './renderable.ts'
import type { SurfaceObject } from './renderable.ts'
import type { ChunkSystem } from './ChunkSystem.ts'
import type { CrowdSystem } from './CrowdSystem.ts'
import type { ModuleSystem } from './ModuleSystem.ts'
import type { TrainSystem } from './TrainSystem.ts'

export class LevelSystem extends SceneSystem {
  /** Sibling systems the slice walks; wired by the orchestrator. */
  chunks!: ChunkSystem
  crowd?: CrowdSystem
  modules!: ModuleSystem
  trains!: TrainSystem

  /**
   * The slice options the last walk used, so a piece-level answer and a
   * group-level one can never disagree about the mode. One reused record,
   * because `applyLevel` walks every chunk mesh in the station and must not mint
   * an object per mesh; `unsupported` is the one field that differs per mesh and
   * is written onto the record as the walk reaches it. Rebuilt whenever the
   * toggles move, which is the only time `applyLevel` does any work.
   */
  private readonly slice: SliceOptions = { ghost: true, autoCeiling: false }
  /** The cut's plane while a cut is on, shared by every material this walk dresses. */
  private clip: THREE.Plane | null = null
  private lastAppliedView = ''
  private lastChunkRevision = -1
  /** 显示其他层 on a dense document: distant storeys keep structure, not fixtures. */
  private denseGhost = false

  private mapMaterials(
    materials: THREE.Material | THREE.Material[],
    map: (material: THREE.Material) => THREE.Material,
  ): THREE.Material | THREE.Material[] {
    return Array.isArray(materials) ? materials.map(map) : map(materials)
  }

  constructor(ctx: SceneContext) {
    super(ctx)
  }

  setLevel(z: number, ghost: boolean): void {
    this.ctx.activeZ = z
    this.ctx.ghost = ghost
    this.applyLevel()
  }

  /** Adjacent Q/E storeys around the current editing level. */
  adjacentViewLevels(): number[] {
    return floorElevations(this.ctx.floors, this.ctx.stationData?.levelBase, STOREY_HEIGHT)
      .filter(z => areFloorsNear([z], this.ctx.activeZ, this.ctx.floors, STOREY_HEIGHT))
  }

  /** Prepare immutable slice batches during station opening, without moving the view. */
  prepareAdjacentViews(prepared?: () => void): void {
    this.prepareViews(this.adjacentViewLevels(), prepared)
  }

  prepareViews(levels: readonly number[], prepared?: () => void): void {
    const z = this.ctx.activeZ
    try {
      for (const level of levels) {
        this.setLevel(level, this.ctx.ghost)
        prepared?.()
      }
    } finally {
      this.setLevel(z, this.ctx.ghost)
    }
  }

  /** 隐藏天花板: stop hiding the ceilings of the storey above the active one. */
  setAutoCeiling(on: boolean): void {
    this.ctx.autoCeiling = on
    this.applyLevel()
  }

  setHideRoof(on: boolean): void {
    this.ctx.hideRoof = on
    this.applyLevel()
  }

  /**
   * Show, ghost or hide every storey for the active level. The rule itself is
   * `render/levelSlicing.ts`; this is only the walk over the scene.
   *
   * 显示其他层 off is absolute: the active storey and nothing else — blocks,
   * fixtures, crowd and trains alike — whatever the camera angle. On, the other
   * storeys are drawn as 35% ghosts, which are translucent and keep their real
   * depth, so a storey the active one covers is simply behind it and the depth
   * test drops it: the ghost shows exactly where it does not block the depth
   * being worked on. 隐藏天花板 is the one thing above the active storey that
   * still draws, and only for the plates that are not that room's ceiling.
   *
   * **隐藏界面 draws everything opaque.** All of that is drawing furniture — a
   * sheet of 35% dark laid over the station so the storey being edited reads —
   * and it is exactly the lie the mode exists to avoid: the slab a storey up
   * ghosts *through* the floor under the eye, and what should be a granite
   * concourse reads as a dark shadow grid. So it puts the slice away
   * (`sliceOptions`) and hands every mesh its **base** material back — not merely
   * a `visible` flag, which could turn a piece on but could not undo the ghost
   * clip the slice had already assigned it (`mesh.material = base` in the walk
   * below; a wall comes back through `dressWall` instead). 隐藏墙壁 and 隐藏地面
   * are the two toggles that stay: one is a deliberate look-through of the
   * station's own walls and the other takes the street plane away altogether —
   * neither is a way of drawing a storey.
   */
  applyLevel(): void {
    // This walks every chunk mesh and every module group in the station, so it is
    // the most expensive thing a view toggle does. One edit can ask for it three
    // times (`setStation` → `setLevel`, then `setAutoCeiling`, then `setCutaway`),
    // and two of those usually change nothing — so skip a repeat with the same
    // slice. `setStation` clears the key because it rebuilds the meshes this
    // assigns materials to.
    const key = `${this.ctx.activeZ}|${this.ctx.levelBase}|${this.ctx.storeyHeight}|${floorsKey(this.ctx.floors)}|${this.ctx.ghost}|${this.ctx.autoCeiling}|${this.ctx.hideWalls}|${this.ctx.hideGround}|${this.ctx.hideRoof}|${this.ctx.hideUI}|${this.ctx.cutaway}|${this.ctx.graphicsQuality}|${this.ctx.detailEnabled}`
    if (key === this.ctx.levelKey) return
    const sameView = key === this.lastAppliedView
    this.lastAppliedView = key
    this.denseGhost = isDenseStation(this.ctx.stationData?.modules?.length ?? 0)
    this.modules.restoreMovingModule()
    this.ctx.levelKey = key
    // An occupied underground storey (`activeZ < 0`) hides every storey above it
    // (`SliceOptions.hideAbove`), while grade (`>= 0`) and elevated storeys ghost
    // upper levels transparently. The chunk groups are the built geometry of each
    // storey: an empty level still ghosts above storeys as context, and the
    // generated street pass never counts as built geometry.
    const activeGroup = this.chunks.levelGroups.get(this.ctx.activeZ)
    const activeBuilt = activeGroup !== undefined && activeGroup.children.some(child => {
      const mesh = child as THREE.Mesh
      return mesh.isMesh && mesh.userData.ground !== true
    })
    // One record for the whole walk: what the view asks of the slice this frame.
    const slice = sliceOptions({
      ghost: this.ctx.ghost,
      autoCeiling: this.ctx.autoCeiling,
      hideUI: this.ctx.hideUI,
      cutaway: this.ctx.cutaway,
      built: activeBuilt,
      activeZ: this.ctx.activeZ,
    })
    this.slice.ghost = slice.ghost
    this.slice.autoCeiling = slice.autoCeiling
    this.slice.hideAbove = slice.hideAbove
    // **隐藏界面 and 剖切 draw everything opaque**: they put the slice away, which is
    // the one thing a visibility flag could not do on its own — the 35% ghost
    // *material* the slice assigned a piece has to be undone. While a cut is on
    // this also settles which half of the station is invisible: the only thing
    // allowed to hide anything is the plane.
    const straight = this.ctx.hideUI || this.ctx.cutaway
    // The cut comes **after** the outer cut, never before: a ghost clone made
    // before the plane was switched on carries no planes of its own, so assigning
    // it here is what stops the slice's own materials being holes in the cut.
    const clip = this.ctx.cutaway ? this.clip : null
    const chunkRev = this.chunks.meshRevision ?? -1
    const skipChunks = sameView && chunkRev >= 0 && chunkRev === this.lastChunkRevision
    this.lastChunkRevision = chunkRev
    if (!skipChunks) for (const [lz, group] of this.chunks.levelGroups) {
      group.visible = true
      const side = levelSide([lz], this.ctx.activeZ)
      for (const child of group.children) {
        const mesh = child as THREE.Mesh
        if (!mesh.isMesh) continue
        if(sameView&&this.chunks.retainedLevelMeshes?.has(mesh))continue
        const isOutline = this.chunks.outlineSet.has(mesh)
        // **隐藏地面: the street plane, gone in every mode.** It is the generated
        // window (`sim/ground.ts`), meshed as its own pass and tagged `ground`
        // (`ChunkSystem.meshStation`), so this is one flag read per mesh and not a
        // rebuild. Like 隐藏墙壁 it stands outside the slice — it is a surface the
        // player asked to be rid of, not a way of drawing a storey — and like every
        // other mesh here it gets its material and its `visible` flag back from the
        // branches below the moment it is switched off.
        if (this.ctx.hideGround && mesh.userData.ground === true) {
          mesh.visible = false
          continue
        }
        if (this.ctx.autoCeiling && mesh.userData.suspendedCeiling === true) {
          mesh.visible = false
          continue
        }
        if (straight) {
          mesh.visible = true
          const base = isOutline ? mesh.userData.baseMaterial ?? mesh.material : this.baseOf(mesh)
          // **The base material has to be handed back here.** `dressWall` only
          // assigns one for a wall it takes over; for everything else it returns
          // false and leaves the mesh wearing whatever the slice gave it — which is
          // the 35% ghost of the storey below. So the floors, ceilings and slabs this
          // mode is about kept their ghost, and the storey under the camera showed
          // through them: 隐藏界面 drew every storey as itself except the ones it was
          // for. Walls were the one piece that came back, because `dressWall`
          // restored them — which is why the leak read as "the lower floors are
          // transparent" rather than "everything is".
          if (!this.dressWall(mesh, base, isOutline, clip)) mesh.material = base
          this.clipMesh(mesh, clip)
          continue
        }
        // A plate with nothing under it (the street outside, a canopy on its own
        // columns) survives 隐藏天花板; a supported slab is that room's ceiling.
        this.slice.unsupported = mesh.userData.float === true
        mesh.visible = boundedLevelVisible(side, [lz], this.ctx.activeZ, this.slice, this.denseGhost, this.ctx.floors)
        if (!mesh.visible) continue
        // **A wall takes its `visible` flag from this branch, not from the walk
        // before it** — and the walk may have been the one that hid it (隐藏墙壁 with
        // a cut on hides walls outright). Setting it back is what lets a wall return
        // when either toggle is switched off. When 隐藏墙壁 is off, a non-active
        // storey's walls still ghost at 35% alongside its slabs.
        const base = isOutline ? mesh.userData.baseMaterial ?? mesh.material : this.baseOf(mesh)
        if (mesh.userData.wall === true) {
          mesh.visible = true
          if (this.dressWall(mesh, base, isOutline, clip)) continue
        }
        mesh.material = side === 'active' ? base : this.dimOf(base)
      }
    }
    // Fixtures follow the same rule: the storey above loses the pieces that hang
    // over the room below, and 显示其他层 decides whether the rest are drawn.
    if (sameView && this.modules.dirtyLevelRoots) {
      for (const child of this.modules.dirtyLevelRoots) this.applyGroupLevel(child, 'module')
    } else {
      for (const child of this.modules.moduleMeshes.children) {
        if (!sameView || !this.modules.retainedLevelRoots?.has(child)) this.applyGroupLevel(child, 'module')
      }
    }
    // Trains own their `visible` flag (`setTrains` parks them between services),
    // so the slicing is combined with the sim's own state rather than replacing it.
    for (const child of this.trains.trainGroup.children) this.applyGroupLevel(child, 'train')
    this.crowd?.applyDensityLevel(this.slice, straight, this.denseGhost, clip)
    this.modules.syncBatches()
  }

  /**
   * Show, ghost or hide one module or train group by the level(s) it occupies.
   * A ramp (escalator, stair, lift) belongs to every storey it spans;
   * everything else to its cell. Contact shadows use only the active floor band;
   * unlabelled decals keep their existing visibility.
   */
  applyGroupLevel(root: THREE.Object3D, kind: 'module' | 'train'): void {
    const roof = kind === 'module' && root.userData.roof === true
    if (roof && this.ctx.hideRoof) {
      root.visible = false
      return
    }
    // 隐藏地面 hides all non-structural modules anchored at z = 0 (street finishes,
    // plantings, roads, lamps, signals, benches, fences, bins, busstops, etc.) and
    // street-level contact shadows, while keeping z != 0 decor and structural/exit
    // assemblies visible. Let the normal level walk restore visibility when toggled off.
    if (kind === 'module' && this.ctx.hideGround) {
      const groundFlag = root.userData.ground
      const mod = root.userData.module as { z?: number } | undefined
      const isGrade = groundFlag !== undefined
        ? groundFlag === true
        : isGradeModule(
            root.userData.moduleType as string | undefined,
            mod?.z ?? (root.userData.levelZs as number[] | undefined)?.[0],
          )
      if (isGrade) {
        root.visible = false
        return
      }
    }
    const levels = root.userData.levelZs as number[] | undefined
    const lz = root.userData.levelZ as number | undefined
    const zs = levels ?? (lz !== undefined ? [lz] : undefined)
    const side = levelSide(zs, this.ctx.activeZ)
    const straight = this.ctx.hideUI || this.ctx.cutaway
    if (root.userData.contactBlobKey !== undefined) {
      root.visible = contactShadowVisible(zs?.[0] ?? this.ctx.activeZ, this.ctx.activeZ, straight,
        this.ctx.levelBase, this.ctx.storeyHeight, this.ctx.floors)
      if (root.visible) {
        const mesh = root as THREE.Mesh
        mesh.material = this.baseOf(mesh)
        this.clipMesh(mesh, this.ctx.cutaway ? this.clip : null)
      }
      return
    }
    // Ceiling-attached decor is **not** hidden just because it hangs from a
    // suspended ceiling: only the ceiling tiles themselves (pass 'c' meshes)
    // are hidden by 隐藏天花板. A fitting that hangs from the current room's
    // ceiling stays on screen so the player can still see what was mounted.
    if (straight) {
      // 隐藏界面 / 剖切: drawn, and drawn as itself — a 售票机, a 屏蔽门 or a consist
      // does not become a 35% ghost because it stands on another storey.
      root.visible = kind === 'train' ? root.userData.parked !== true : true
    } else if (kind === 'train') {
      root.visible = trainVisible(
        side,
        this.ctx.ghost,
        root.userData.parked === true,
        this.slice.hideAbove === true || this.slice.autoCeiling,
      )
    } else {
      // A fixture whose column starts above the active storey stands on a plate
      // that is itself above it — the fixture's `float`, so 隐藏天花板 keeps it.
      const ground = root.userData.groundBand as number | undefined
      this.slice.unsupported = unsupportedAbove(this.ctx.activeZ, ground)
      root.visible = boundedLevelVisible(side, zs, this.ctx.activeZ, roof ? { ...this.slice, autoCeiling: false } : this.slice, this.denseGhost, this.ctx.floors)
    }
    if (!root.visible) return
    const clip = this.ctx.cutaway ? this.clip : null
    root.traverse((o) => {
      if (!isSurfaceObject(o)) return
      const mesh = o
      // 隐藏天花板 / 隐藏屋顶: hide the top half of round tunnels (upper casing,
      // upper concrete lining, and upper-wall fixtures) while keeping the lower cradle.
      if (mesh.userData.tunnelTop === true) {
        if (this.ctx.autoCeiling || this.ctx.hideRoof) {
          mesh.visible = false
          return
        }
        mesh.visible = true
      }
      // The ball-court net is a `LineSegments`: skipping anything that is not a
      // `Mesh` left it out of the slice walk, so it kept the wrong material (and
      // no cut plane) while the rest of its court was dressed.
      const base = this.baseOf(mesh)
      // 隐藏墙壁: a wall panel or a platform screen door reads through — and goes
      // altogether while a cut is on (`dressWall`).
      if (this.dressWall(mesh, base, false, clip)) return
      mesh.material = side === 'active' || straight ? base : this.dimOf(base)
      this.clipMesh(mesh, clip)
    })
  }

  /**
   * Point one mesh's material at the cut's plane, or clear it again.
   *
   * This has to happen on the material the mesh is **actually wearing** and on
   * every material the slice derived and cached (`dimMats`, `clearMats`), and it
   * has to be re-stated by every walk. A clone made before the cut was switched on
   * carries no planes of its own and is handed out again on the next walk, so
   * without this the geometry in the half that should be gone comes back at full
   * strength — a cut where nothing is really cut.
   */
  private clipMesh(mesh: SurfaceObject, plane: THREE.Plane | null): void {
    const planes = plane ? [plane] : null
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const mat of materials) {
      if (mat.clippingPlanes === planes) continue
      mat.clippingPlanes = planes
      mat.needsUpdate = true
    }
  }

  /**
   * Put the cut's plane on a material by reference — the ones 显示其他层 and
   * 隐藏墙壁 cached (`SectionSystem.applyClip` shares its plane this way). Handing
   * over the same `THREE.Plane` object is what keeps a slide to two numbers.
   */
  setClip(plane: THREE.Plane | null): void {
    if (this.clip === plane) return
    this.modules.batches.invalidateViews()
    this.clip = plane
    // The next walk re-states the planes on every material, so it must not be
    // skipped as a repeat: the plane's *membership* changed even though the
    // slice's toggles did not.
    this.lastAppliedView = ''
    this.lastChunkRevision = -1
    this.ctx.levelKey = ''
    this.applyLevel()
  }

  baseOf(mesh: SurfaceObject): THREE.Material | THREE.Material[] {
    if (!mesh.userData.base) mesh.userData.base = mesh.material
    return mesh.userData.base as THREE.Material | THREE.Material[]
  }

  /**
   * **隐藏墙壁**, in both slices. It is the one toggle that survives a cut (it is a
   * look-through, not a way of drawing a storey), but it cannot mean the same thing
   * in both modes:
   *
   * * Slice **on**: walls read through at 16%, and their dark outline hull is
   *   dropped — left in, that hull draws a solid black wall around its own
   *   translucent faces.
   * * Cut **on**: the slice is put away and geometry is clipped instead, so a wall
   *   in the kept half still stands between the camera and everything behind it.
   *   A translucent wall is still an occluder you can see through *badly*: the
   *   whole point of the pair is to look at what the cut exposes, so a wall the
   *   player asked to hide goes **completely** — faces and hull alike.
   *
   * Returns true when the mesh was taken over (hidden, or given the see-through
   * clone), so the caller knows not to dress it again.
   */
  private dressWall(mesh: SurfaceObject, base: THREE.Material | THREE.Material[], isOutline: boolean, clip: THREE.Plane | null): boolean {
    const wall = mesh.userData.wall === true
    // Leaving 隐藏墙壁: put the wall back as the building rather than as a
    // see-through clone. This has to happen here and not only in the walk, because
    // with a cut on the walk's *slice* does not change when this toggle does — it
    // is already `straight` — so the walk is skipped as a repeat and nothing would
    // ever hand the base material back.
    if (!this.ctx.hideWalls) {
      if (wall) {
        mesh.visible = true
        mesh.material = base
        this.clipMesh(mesh, clip)
      }
      return false
    }
    if (!wall) return false
    if (isOutline || this.ctx.cutaway) {
      mesh.visible = false
      return true
    }
    mesh.material = this.clearOf(base)
    this.clipMesh(mesh, clip)
    return true
  }

  /**
   * A 35% ghost of `base` for 显示其他层. `depthWrite` is off so a ghost never
   * occludes another ghost — the layers stack as translucent sheets and the
   * active storey, drawn opaque and first, still wins every pixel it covers.
   */
  dimOf(base: THREE.Material | THREE.Material[]): THREE.Material | THREE.Material[] {
    if (Array.isArray(base)) return this.mapMaterials(base, material => this.dimOf(material) as THREE.Material)
    return ghostMaterial(base, this.ctx.dimMats)
  }

  /**
   * A translucent clone of `base` for 隐藏墙壁: walls and platform screen doors
   * stay legible as surfaces but stop hiding the crowd and the station behind
   * them. `depthWrite` is off so the layers behind actually show through.
   */
  clearOf(base: THREE.Material | THREE.Material[]): THREE.Material | THREE.Material[] {
    if (Array.isArray(base)) return this.mapMaterials(base, material => this.clearOf(material) as THREE.Material)
    let c = this.ctx.clearMats.get(base)
    if (!c) {
      c = base.clone()
      c.transparent = true
      c.opacity = 0.16
      c.depthWrite = false
      if (c.onBeforeCompile !== base.onBeforeCompile) c.onBeforeCompile = base.onBeforeCompile
      if (c.customProgramCacheKey !== base.customProgramCacheKey) c.customProgramCacheKey = base.customProgramCacheKey
      this.ctx.clearMats.set(base, c)
    }
    // 隐藏墙壁's clone follows its original for the same reason 显示其他层's does.
    c.clippingPlanes = base.clippingPlanes ?? null
    return c
  }

  /** 隐藏墙壁: fade every wall and platform screen door, or restore them. */
  setHideWalls(on: boolean): void {
    this.ctx.hideWalls = on
    this.applyLevel()
  }

  /**
   * 隐藏地面: draw the street plane, or take it away. It is the one surface with a
   * pass of its own (`ChunkSystem.meshStation`), so the walk below is the whole of
   * it — nothing about the station, the document or the walk graph moves.
   */
  setHideGround(on: boolean): void {
    if (this.ctx.hideGround === on) return
    this.ctx.hideGround = on
    this.applyLevel()
  }

  /**
   * 隐藏界面. The slice stops being a slice: the station as it is, with every
   * storey drawn as itself and no ceiling lifted, and with the editing lattice
   * gone as well (`GridSystem`). One slice, one owner, so the pieces and the
   * fixtures cannot disagree about it (`sliceOptions`).
   */
  setHideUI(on: boolean): void {
    if (this.ctx.hideUI === on) return
    this.ctx.hideUI = on
    this.applyLevel()
  }

  /** 剖切: while a cut is on, the slice is put away — the cut hides, nothing else. */
  get cutaway(): boolean {
    return this.ctx.cutaway
  }

  setCutaway(on: boolean): void {
    if (this.ctx.cutaway === on) return
    this.ctx.cutaway = on
    this.applyLevel()
  }
}
