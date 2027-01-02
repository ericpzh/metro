// Lane C step 0 — the contract every tool controller shares (plan.md, Lane C).
//
// `Viewport.tsx` owns the SceneRenderer lifecycle and the mutable pointer refs;
// the controllers own the per-tool pointer logic. This interface is the seam
// between the two, so parallel controller work cannot collide semantically:
// a controller reads hover/drag state and ghosts only through here, and commits
// only through the zustand store. Zero behaviour change — the shapes below are
// the ref types `Viewport.tsx` has always held, lifted verbatim.

import type { PickResult, SceneRenderer } from '../../render/scene.ts'
import type { RoadFixtureHit } from '../../render/scene/systems/CameraSystem.ts'
import type { WallDir } from '../../build/model.ts'
import type { SlopeCut } from '../../sim/openings.ts'
import type { CellShape, Face, GroundFaceTarget } from '../../sim/types.ts'
import type { ZoneBrush } from '../store.ts'

/** The tile under the pointer, kept so R and Tab can rebuild a ghost in place. */
export interface HoverTile {
  cell: [number, number, number]
  place: [number, number, number]
  solid: boolean
  /** The drawn module under the pointer, when one was picked. */
  moduleId?: string | null
  exitLiftId?: string
  point?: [number, number, number?]
  roofSnap?: 'lower' | 'upper'
}

/**
 * An in-progress press-and-hold shared by the 方块 / 墙 / 删除 / 围栏 tools.
 * One ref serves all four because only one tool is ever active — the tool-change
 * effect in `Viewport.tsx` clears it when leaving.
 */
export interface AreaDrag {
  active: boolean
  button: number
  mode: 'add' | 'remove'
  anchor: [number, number, number]
  z: number
  shift: boolean
  /** True for the 墙 tool's drag, whose cells are full-height wall columns. */
  wall?: boolean
  /**
   * A wall drag that never becomes a run: the 方块 tool's **半墙** mode lays one
   * block per click, so the release takes the press's own cell whatever the
   * pointer did in between. A **三角** drag is the ridge-locked line instead —
   * still released by the 方块 tool, because it lays single courses.
   */
  single?: boolean
  /**
   * The cut shape a **方块** click lays — a **半墙**'s thickness side or a **三角**'s
   * hugged side (`cutShapeFor` over `wallDirs`), resolved at the press and kept
   * current as **R** steps it. The release lays this shape, so the piece that lands is
   * the one the ghost drew rather than a second, possibly different, reading of the
   * same geometry.
   */
  shape?: CellShape | null
  /**
   * The faces the pressed column's own geometry opens onto (`wallSnap`'s
   * candidates), kept so a 半墙 or 三角 can re-derive its shape as **R** steps it.
   */
  wallDirs?: WallDir[]
  /** True for the 围栏 tool's drag, which lays one fence panel per cell. */
  fence?: boolean
  /** Fine grid of the object pressed at the start of an erase stroke. */
  eraseAxis?: number
  erasePoint?: readonly number[]
  /**
   * A **line** drag of a 装饰 / 设备 piece: press, drag along one axis, release to
   * lay (or lift) every piece on the row. `linePress` keeps the cell the pointer
   * pressed before wall/ceiling aim moved the anchor, so the row can be measured
   * from the surface the player is actually pointing at; `lineTarget` is the last
   * pointer cell, kept for an R/Tab redraw while the button stays down.
   */
  decorLine?: boolean
  linePress?: [number, number, number]
  lineTarget?: [number, number, number]
  /** True once the press has become a line drag; before that the hover ghost stands. */
  lineDrag?: boolean
  /** The palette piece the row is laying, captured at the press. */
  lineType?: string
  /**
   * A wall-mounted row keeps the wall face and course the press aimed at, so a
   * dragged line of posters or glass stays at the same height and side instead
   * of re-aiming each tile from scratch.
   */
  lineWall?: { rot: number; course: number; normal: [number, number]; localPoint?: [number, number, number] }
  /** Locked facing rotation when dragging a stacked row of 玻璃幕墙 above lower curtains. */
  lineStackRot?: number
  /** Locked tile alignment (`edge` / `center` / `front`) matching the lower stack host during a stacked curtain drag. */
  lineStackAlign?: 'edge' | 'center' | 'front'
  /** Last store `moduleRot` observed during this line drag, used to detect live R steps. */
  lineLastModuleRot?: number
  /** Last effective rotation applied to the dragged run (after auto-alignment or R override). */
  lineLastEffectiveRot?: number
  /** Manual rotation override set when the player presses R during a directional line drag. */
  lineManualRot?: number
  /** The pointed piece a right-drag line delete always includes. */
  lineRemoveId?: string
  /**
   * The press's **resolved** surface (a booth header for a 墙面指示牌, the
   * pointed board for a sign), kept so a release without a drag places the same
   * piece the hover showed instead of re-reading the raw floor cell.
   */
  lineHit?: {
    cell: [number, number, number]
    place: [number, number, number]
    solid: boolean
    normal?: [number, number, number]
    point: [number, number, number]
    moduleId?: string
  }
  /** A tactile paving run, placed or deleted along a straight floor line. */
  tactile?: boolean
  /** Roof tiles or small stair blocks laid/removed on the pressed plane. */
  road?: boolean
  roadStart?: [number,number]
  roadRemoveId?: string
  roadFixture?: RoadFixtureHit
  parkingLot?: boolean
  parkingSeed?: number
  parkingTarget?: [number, number, number]
  roof?: boolean
  /** This roof/stair-block drag was started from 删除. */
  deleteTile?: boolean
  /** The tile family and geometry captured when a roof/stair-block delete drag starts. */
  tileType?: string
  tileRot?: number
  tileWidth?: number
  /** Snap inherited from a roof slab pressed at the start of a placement drag. */
  tileSnap?: 'lower' | 'upper'
  /** Current tile drag footprint, for live R/Tab preview updates while dragging. */
  tileCells?: Array<[number, number, number]>
  /** Rectangular forest brush drag (`tree-forest`). */
  forest?: boolean
  forestSeed?: number
  forestTarget?: [number, number, number]
  /**
   * The delete tool's module drag: the ids it has collected, the pressed piece
   * first. A single id is the plain "remove this whole piece" press; a longer
   * list is a same-type sweep (§9.5), bulldozed in one commit on release.
   */
  modules?: string[]
  /** A clicked outer lift extension to shorten on release instead of removing the shaft. */
  liftExtension?: 'bottom' | 'top'
  /**
   * The sweep identity every collected module shares (`sweepFamily`). Unset
   * for a piece that may not be swept — a room, a rail, an exit, a 楼梯 — so
   * its drag stays the single piece it pressed.
   */
  family?: string
  /** Last pointer position, so a fast drag samples the path between events. */
  lx?: number
  ly?: number
  /** Screen position and time of the press, to tell a click from a drag. */
  sx: number
  sy: number
  downTime: number
  /**
   * Set when 删除 (B) starts on a vertical face (`e`/`w`/`n`/`s`) of a block/wall,
   * locking the drag rectangle to that vertical section plane instead of `z = anchor[2]`.
   */
  verticalFace?: 'e' | 'w' | 'n' | 's'
  verticalPlane?: number
  verticalTarget?: [number, number, number]
}

/** The paint tool's own drag: press a face or roof, drag a rectangle on its plane. */
export interface PaintDrag {
  active: boolean
  button: number
  face: Face
  anchor: [number, number, number]
  anchorPoint?: [number, number]
  anchorGroundFace?: GroundFaceTarget
  /** Set when dragging across roof modules instead of cell faces. */
  roofId?: string
  roofVariant?: string
  roofPlateSnap?: 'lower' | 'upper'
  roofFace?: 'top' | 'bottom'
  sx: number
  sy: number
  downTime: number
}

/** The zone tool's rectangle drag: a floor label or a counter module. */
export interface ZoneDragState {
  active: boolean
  /** The pointer button that began this brush or erase gesture. */
  button: number
  /** The active brush when the press began. */
  brush: ZoneBrush
  anchor: [number, number, number]
  /** Latest drag target, retained so a rotation redraws the preview immediately. */
  target: [number, number, number]
  z: number
  /** Current build orientation (`buildAxis`) captured at the start of the zone drag. */
  axis: number
  sx: number
  sy: number
  downTime: number
}

/**
 * One pointer event, decoupled from React so controllers stay testable and
 * free of DOM types. `hit` is the viewport's pick for this event, computed
 * once per event by `Viewport.tsx`. Surface/id/bounds queries reuse that event's
 * shared scene snapshot; controllers must not create their own scene raycasts.
 */
export interface PointerInfo {
  clientX: number
  clientY: number
  button: number
  buttons: number
  shiftKey: boolean
  hit: PickResult | null
  preventDefault: () => void
  /**
   * The DOM pointer kind. A touch tap is dispatched as a **press only** (the
   * viewport never sends a matching up), so a deferred-release gesture must
   * commit its single piece on the press there instead of waiting for a release
   * that will never come.
   */
  pointerType?: string
}

/**
 * Everything a controller may touch: the scene (nullable before boot), the
 * shared mutable refs, and the patch-size badge. Commits go through
 * `useStore.getState()` from the `app/store.ts` barrel, never through here.
 */
export interface ToolContext {
  scene: () => SceneRenderer | null
  pick: (clientX: number, clientY: number) => PickResult | null
  pickModule: (clientX: number, clientY: number, psdCoverSupport?: boolean) => string | null
  pickModuleSurface?: (clientX: number, clientY: number) => { moduleId: string; normal: [number, number, number] } | null
  facing: () => [number, number] | undefined
  /** Solid cell keys, refreshed with the station. */
  solids: () => Set<string>
  /**
   * The keys of the cells a **zone may be painted on** — the station's floor by
   * `build/model.ts`'s own rule (`zoneFloorKeys`) — refreshed with the station.
   * The 分区 brush paints nothing else (§4.5): a wall coping and a ceiling are
   * solid, and solid is not floor.
   */
  floors: () => Set<string>
  /** Half-block-thick cells (半墙 and ramp-kept panels), refreshed with the station. */
  thins: () => Map<string, CellShape>
  /** Derived ramp underside cuts (stairs/escalators), refreshed with the station. */
  slopes?: () => ReadonlyMap<number, SlopeCut>
  hover: { current: HoverTile | null }
  drag: { current: AreaDrag | null }
  paint: { current: PaintDrag | null }
  zoneDrag: { current: ZoneDragState | null }
  /** Pin the 方块 patch-size badge to the pointer, in canvas-relative pixels. */
  showMeasure: (clientX: number, clientY: number, text: string) => void
  clearMeasure: () => void
}
