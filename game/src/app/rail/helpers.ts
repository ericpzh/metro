import { msg, type MessageKey } from '../../sim/i18n.ts'
// Types and pure helpers shared by the rail shell and its folders (plan.md R6).
//
// `FolderKey` (and the two tables it spans — the rail's Shift ladder and the 信息栏's Alt
// one) / `SubMenuKey` / `subMenuForModule` / `findSelectedTrack` are each read by more
// than one unit (the two column shells' open-state effects, the folders that render the
// matching rows, and the app's keydown listener), so they live here instead of being
// duplicated — and here rather than in a shell, so folders never import the shell that
// imports them (no cycles, plan.md C4).

import {
  actionsAnchorFor,
  cutAnchor,
  cutModeOf,
  familyFor,
  hasModuleActions,
  type CutMode,
  type ModuleFamilyKey,
} from '../store.ts'
import type { AppState, Tool, ZoneBrush } from '../store.ts'
import { finishBaseId } from '../../sim/finishes.ts'
import { ZONE_PAINT_LIST } from '../../sim/zones.ts'
import type { Module, TriangleKind } from '../../sim/types.ts'

/** Non-clickable visual sections that group related folders in the build rail. */
export type RailSectionKey = 'build' | 'station' | 'interiors' | 'exterior' | 'finishing'

export const RAIL_SECTION_LABEL_KEYS: Readonly<Record<RailSectionKey, MessageKey>> = {
  build: 'rail_section_build',
  station: 'rail_section_station',
  interiors: 'rail_section_interiors',
  exterior: 'rail_section_exterior',
  finishing: 'rail_section_finishing',
}

export const RAIL_SECTIONS: ReadonlyArray<{ key: RailSectionKey; title: string }> = [
  { key: 'build', title: msg(RAIL_SECTION_LABEL_KEYS.build) },
  { key: 'station', title: msg(RAIL_SECTION_LABEL_KEYS.station) },
  { key: 'interiors', title: msg(RAIL_SECTION_LABEL_KEYS.interiors) },
  { key: 'exterior', title: msg(RAIL_SECTION_LABEL_KEYS.exterior) },
  { key: 'finishing', title: msg(RAIL_SECTION_LABEL_KEYS.finishing) },
]

/** One build-rail folder per key; `RAIL_FOLDERS` is the order they are stacked in. */
export type RailFolderKey =
  | 'tools'
  | 'structure'
  | 'rail'
  | 'access'
  | 'partitions'
  | 'concourse'
  | 'wayfinding'
  | 'advertising'
  | 'screens'
  | 'utilities'
  | 'security'
  | 'shops'
  | 'restroom'
  | 'office'
  | 'street'
  | 'landscape'
  | 'surfaces'
  | 'zones'

/** One 信息栏 (RHS) folder per key; `INSPECTOR_FOLDERS` is the inspector's own stack. */
export type InspectorFolderKey = 'info' | 'view' | 'exits' | 'lines'

/** A folder a shortcut folds, in whichever column it lives. */
export type FolderKey = RailFolderKey | InspectorFolderKey

/**
 * The **build rail's** folders, grouped under non-clickable section headers.
 * Single-concept categories replace the old surface-only decor split so every
 * model lives in one unambiguous home with zero duplicated families.
 *
 * Shift ladder follows the top two keyboard rows: `1234567890-=QWERTYUIOP[]`.
 */
export const RAIL_SHIFT_LADDER: readonly string[] = [
  '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '=',
  'Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', '[', ']',
]

export const RAIL_FOLDER_LABEL_KEYS: Readonly<Record<RailFolderKey, MessageKey>> = {
  tools: 'tools',
  structure: 'structure',
  rail: 'rail_trackway',
  access: 'rail_access',
  partitions: 'rail_partitions',
  concourse: 'rail_concourse',
  wayfinding: 'rail_wayfinding',
  advertising: 'rail_advertising',
  screens: 'rail_screens',
  utilities: 'rail_utilities',
  security: 'rail_security',
  shops: 'rail_shops',
  restroom: 'rail_restroom',
  office: 'rail_office',
  street: 'rail_street',
  landscape: 'rail_landscape',
  surfaces: 'materials',
  zones: 'zones',
}

export const RAIL_FOLDERS: ReadonlyArray<{ key: RailFolderKey; section: RailSectionKey; title: string; shift: string }> = [
  { key: 'tools', section: 'build', title: msg(RAIL_FOLDER_LABEL_KEYS.tools), shift: '1' },
  { key: 'structure', section: 'build', title: msg(RAIL_FOLDER_LABEL_KEYS.structure), shift: '2' },
  { key: 'rail', section: 'build', title: msg(RAIL_FOLDER_LABEL_KEYS.rail), shift: '3' },
  { key: 'access', section: 'build', title: msg(RAIL_FOLDER_LABEL_KEYS.access), shift: '4' },
  { key: 'partitions', section: 'build', title: msg(RAIL_FOLDER_LABEL_KEYS.partitions), shift: '5' },
  { key: 'concourse', section: 'station', title: msg(RAIL_FOLDER_LABEL_KEYS.concourse), shift: '6' },
  { key: 'wayfinding', section: 'station', title: msg(RAIL_FOLDER_LABEL_KEYS.wayfinding), shift: '7' },
  { key: 'advertising', section: 'station', title: msg(RAIL_FOLDER_LABEL_KEYS.advertising), shift: '8' },
  { key: 'screens', section: 'station', title: msg(RAIL_FOLDER_LABEL_KEYS.screens), shift: '9' },
  { key: 'utilities', section: 'station', title: msg(RAIL_FOLDER_LABEL_KEYS.utilities), shift: '0' },
  { key: 'security', section: 'station', title: msg(RAIL_FOLDER_LABEL_KEYS.security), shift: '-' },
  { key: 'shops', section: 'interiors', title: msg(RAIL_FOLDER_LABEL_KEYS.shops), shift: '=' },
  { key: 'restroom', section: 'interiors', title: msg(RAIL_FOLDER_LABEL_KEYS.restroom), shift: 'Q' },
  { key: 'office', section: 'interiors', title: msg(RAIL_FOLDER_LABEL_KEYS.office), shift: 'W' },
  { key: 'street', section: 'exterior', title: msg(RAIL_FOLDER_LABEL_KEYS.street), shift: 'E' },
  { key: 'landscape', section: 'exterior', title: msg(RAIL_FOLDER_LABEL_KEYS.landscape), shift: 'R' },
  { key: 'surfaces', section: 'finishing', title: msg(RAIL_FOLDER_LABEL_KEYS.surfaces), shift: 'T' },
  { key: 'zones', section: 'finishing', title: msg(RAIL_FOLDER_LABEL_KEYS.zones), shift: 'Y' },
]

/**
 * The **信息栏's** (RHS) folders, top to bottom, each with the **Alt+number** that folds
 * it — Alt+1 down the stack, one number a row. The inspector is its own column with its
 * own modifier, so the two ladders never compete for a key: **Shift** belongs to the
 * build rail (1–7, the tools) and **Alt** to the read-outs, and every folder
 * in this column is labeled here rather than in the JSX, so its header, its badge and
 * the key that fires come from one row (`windows/inspector/Inspector.tsx` renders the
 * table in this order; `folderForAltKey` is how the app's listener names one).
 *
 * 视图 sits between 信息 and 出入口: it moved out of the build rail because its tiles
 * (显示其他层 / 剖切 / 隐藏界面 / 隐藏天花板 / 隐藏墙壁 / 隐藏地面 / 分区图 / 热力图) are controls over
 * how the station is *drawn* rather than pieces of it. A fifth folder would take
 * **Alt+5**, the next number on this ladder.
 */
export const INSPECTOR_FOLDERS: ReadonlyArray<{ key: InspectorFolderKey; title: string; alt: string }> = [
  { key: 'info', title: msg('info'), alt: '1' },
  { key: 'view', title: msg('view'), alt: '2' },
  { key: 'exits', title: msg('entrances'), alt: '3' },
  { key: 'lines', title: msg('line'), alt: '4' },
]

const SHIFT_CODE_KEYS: Readonly<Record<string, string>> = {
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
}

/**
 * Normalise a KeyboardEvent into the unshifted key token used by the build-rail
 * Shift ladder (`1234567890-=qwertyuiop[]`). Reading `code` ensures `Shift+-`,
 * `Shift+=`, `Shift+[`, `Shift+]`, digits, and letters resolve reliably even
 * though Shift alters `event.key` (e.g. `_`, `+`, `{`, `}`).
 */
export function shiftKeyFromEvent(e: { code?: string; key: string }): string {
  const code = e.code ?? ''
  if (code.startsWith('Digit')) return code.slice(5)
  if (code.startsWith('Key')) return code.slice(3).toLowerCase()
  if (Object.hasOwn(SHIFT_CODE_KEYS, code)) return SHIFT_CODE_KEYS[code]!
  return e.key.toLowerCase()
}

/**
 * The build-rail folder a **Shift+<key>** folds, or null when no folder stands on that
 * key. Case-blind, because callers may pass either raw letters or `shiftKeyFromEvent`.
 */
export function folderForShiftKey(letter: string): RailFolderKey | null {
  if (!letter) return null
  const hit = RAIL_FOLDERS.find((f) => f.shift.toLowerCase() === letter.toLowerCase())
  return hit ? hit.key : null
}

/**
 * The 信息栏 folder an **Alt+number** folds, or null — the inspector's half of the same
 * split (`rail/LeftRail.tsx` owns the Shift ladder, `windows/inspector/Inspector.tsx`
 * this one). Case-blind for the same reason.
 */
export function folderForAltKey(letter: string): InspectorFolderKey | null {
  const hit = INSPECTOR_FOLDERS.find((f) => f.alt.toLowerCase() === letter.toLowerCase())
  return hit ? hit.key : null
}

/**
 * The nested variant sub-menus: the module families (`app/store/catalog.ts`) plus the
 * 材质 folder's 搪瓷板 colour list, which is a paint brush's swatches rather than a family
 * of pieces. At most one is expanded at a time.
 */
export type SubMenuKey = ModuleFamilyKey | 'enamel' | 'plaster' | `paint:${string}`

/**
 * Which nested variant sub-menu owns a module, or null when it owns none. Derived from
 * the one family table, so a family added there is wired into the rail's single
 * open-slot state automatically — a variant can never fold its own list away.
 */
export function subMenuForModule(moduleType: string): SubMenuKey | null {
  return familyFor(moduleType)?.key ?? null
}

/**
 * Which nested sub-menu owns the active tool selection, or null when it owns none.
 * Covers both module families (`subMenuForModule`) and material paint brushes
 * (`paint:<baseFinishId>`), so picking a finish or switching tools opens the
 * matching sub-menu and collapses the previous one.
 */
export function subMenuForTool(tool: Tool, moduleType: string, paintFinish: string): SubMenuKey | null {
  if (tool === 'paint') return `paint:${finishBaseId(paintFinish)}`
  if (tool === 'module') return subMenuForModule(moduleType)
  return null
}

/**
 * The placed platform/tunnel run the 结构 folder edits, if the selection is one
 * (§7.2 rail editing). Shared by the shell — selecting a rail reveals the 结构
 * folder — and the 轨道 folder itself, which edits the run or, when null, the
 * defaults the next placement will use.
 */
export function findSelectedTrack(
  selected: AppState['selected'],
  stationModules: AppState['station']['modules'],
): Extract<Module, { type: 'track' }> | undefined {
  if (selected?.kind !== 'module') return undefined
  return stationModules.find((m) => m.id === selected.key && m.type === 'track') as Extract<Module, { type: 'track' }> | undefined
}

/* ------------------------------------------------------ the 工具 folder's shape */

/**
 * Whether the **生成墙壁** tile is in the 工具 folder at all.
 *
 * It is not: a 半墙 or a 三角 *is* the wall a patch would otherwise grow, so while
 * one of the cut modes owns the tool the ring has nothing to say — the tile was
 * drawn greyed out with a tooltip explaining why, which is a control the player
 * cannot use taking a place among the ones they can. It is not shown, rather than
 * shown disabled, and it comes back with the plain 方块 tile. Its key, **Tab**, is
 * refused under the same condition (`setAutoWalls`), so the tile's absence and the
 * key's silence are one rule.
 */
export function showsAutoWalls(tool: Tool, cut: CutMode | null): boolean {
  return tool === 'block' && cut === null
}

/**
 * The 工具 folder's four main tiles: 选择 / 吸取 / 移动 / 删除.
 * Structure placement and its contextual controls live in 结构.
 * 撤销 / 重做 live in the top bar, beside the file buttons.
 */
export function toolsFolderTiles(): number {
  return 4
}

/* ------------------------------------------------------ what the rail is armed with */

/**
 * The state the rail's two tile questions are answered from. Every field is a plain
 * store field, so the store can be handed straight in (and the two selectors below
 * are `useStore(armedRailTile)` / `useStore(armedActionsAnchor)`).
 */
export interface ArmedState {
  tool: Tool
  moduleType: string
  zoneBrush: ZoneBrush
  paintFinish: string
  suspendedCeiling?: boolean
  halfWall: boolean
  halfCorner: boolean
  triangles: boolean
  triKind: TriangleKind
}

/**
 * The cut piece the next 方块 click will lay, or null for a plain block — the rail's
 * selector for it (`useStore(armedCut)`), over the one function that reads the store's
 * two fields as the single thing they mean (`cutModeOf`).
 *
 * Every unit that cares asks this way: the folder that draws the cut tiles, the grid that
 * folds their 旋转 out, and the shell that counts the folder's tiles. None of them reads
 * `halfWall` / `triangles` / `triKind` for itself.
 */
export function armedCut(s: { halfWall: boolean; halfCorner?: boolean; triangles: boolean; triKind: TriangleKind }): CutMode | null {
  return cutModeOf(s.halfWall, s.triangles, s.triKind, s.halfCorner)
}

/**
 * What the rail is armed with, as the two tiles the rail cares about — **one
 * derivation, read by every folder**: no folder asks "is this a cut mode?" or "is
 * this a family?" for itself, so a piece and a cut travel the same path.
 */
export interface ArmedTiles {
  /**
   * The tile that **is** the armed thing: the placement's own variant, the cut piece
   * the next click will lay, a rail / room / finish tile. The shell scrolls it into
   * view, which is what makes a 吸取 land somewhere the player can see.
   */
  tile: string | null
  /**
   * The tile the armed thing's **action row** folds out under — a family's parent tile
   * when the thing is one of its variants, and the piece's or the cut's own tile
   * otherwise (`actionsAnchorFor` / `cutAnchor`). Null when it owns no action tiles,
   * which is what keeps a row from folding out under a tile that has none.
   */
  actions: string | null
}

/**
 * Answer both questions for whatever is armed.
 *
 * The **pieces** and the **cut modes** are deliberately the same shape here: a 座椅
 * with a 旋转 and a 半墙 with a 旋转 anchor their rows the same way and fold out the
 * same `ActionRow`, so adding one is a row in a table (`MODULE_OPTIONS` /
 * `CUT_MODES`) rather than a branch in a folder.
 */
export function armedTiles(s: ArmedState): ArmedTiles {
  switch (s.tool) {
    case 'module':
      return {
        tile: s.moduleType,
        actions: hasModuleActions(s.moduleType) ? actionsAnchorFor(s.moduleType) : null,
      }
    case 'block': {
      // A cut piece owns its own action row; the plain block reveals its main
      // structure tile, while its generated-wall setting folds out beneath it.
      const cut = armedCut(s)
      const anchor = cut === null ? (s.suspendedCeiling ? '__ceiling' : 'block') : cutAnchor(cut)
      return { tile: anchor, actions: cut === null ? null : anchor }
    }
    case 'wall':
      return { tile: 'wall', actions: armedCut(s) === null ? null : 'wall' }
    case 'move':
      return { tile: 'move', actions: null }
    case 'rail':
      return { tile: PLATFORM_TILE, actions: null }
    case 'tunnel':
      return { tile: TUNNEL_TILE, actions: null }
    case 'zone':
      // A fare zone and a facility room are one brush slot in two folders; either
      // way the tile wears the brush's own id.
      return { tile: s.zoneBrush, actions: null }
    case 'paint':
      // 搪瓷板's brush carries its colour in the id (`wall.enamel#rrggbb`), and the
      // tile is the finish it is a shade of.
      return { tile: finishBaseId(s.paintFinish), actions: null }
    default:
      return { tile: null, actions: null }
  }
}

/** The armed thing's own tile — the rail shell's selector. */
export function armedRailTile(s: ArmedState): string | null {
  return armedTiles(s).tile
}

/** The anchor the armed thing's action row folds out under — every grid's selector. */
export function armedActionsAnchor(s: ArmedState): string | null {
  return armedTiles(s).actions
}

/* ----------------------------------------------------- what the rail keeps in view */

/** The 结构 folder's platform and tunnel tiles, as `data-tile` ids. */
export const PLATFORM_TILE = '__platform'
export const TUNNEL_TILE = '__tunnel'

/** The label shown on a line selector tile: the line's actual name, falling back to its id. */
export function lineTileLabel(line: { id: string; name?: string }): string {
  const name = line.name?.trim()
  return name || line.id
}

/**
 * How many tiles the 分区 folder can put on screen: one per fare-zone or room
 * label in `ZONE_PAINT_LIST`, **无分区** included — that tile is the brush that takes
 * a label off (`isEraseBrush`).
 */
export function zoneFolderTiles(): number {
  return ZONE_PAINT_LIST.length
}

/** A rectangle, in the two numbers a "is it in view" test needs. */
export interface ViewRect {
  top: number
  bottom: number
}

/** The margin a revealed tile keeps from the rail's edge, in pixels. */
export const REVEAL_PAD = 8

/**
 * How long the rail's folds take to settle, in milliseconds. A folder opens over
 * 280 ms and a variant sub-menu over 260 ms (`styles.css` `.folderBody` /
 * `.subMenu`), so a reveal waits this long before its second, authoritative pass —
 * the first one measured a tile that was still moving.
 */
export const REVEAL_SETTLE_MS = 360

/**
 * How far a scroll container has to move to bring `rect` into view, in pixels:
 * negative when the tile is above the box, positive when it is below it, and `0`
 * when it already fits — so revealing a tile that is on screen moves nothing.
 *
 * A tile too tall for the box is aligned by its **top**, because the top is where
 * its label is: scrolling to its bottom edge instead would fill the rail with the
 * tile's lower half and hide the one thing that identifies it.
 */
export function revealScrollDelta(box: ViewRect, rect: ViewRect, pad = REVEAL_PAD): number {
  const taller = rect.bottom - rect.top > box.bottom - box.top - 2 * pad
  if (taller || rect.top - pad < box.top) return rect.top - pad - box.top
  if (rect.bottom + pad > box.bottom) return rect.bottom + pad - box.bottom
  return 0
}
