import { msg } from './i18n.ts'
// Glass panel sizes — the 装饰 玻璃板 pieces (GAME-SPEC §5.7).
//
// A 玻璃板 is the 围栏's wall-mounted cousin: a sheet of glass held by a frame and
// bolted flat to a wall. Two things separate it from a fence, and both are the
// point of the piece:
//
//   * **The frame is the outer frame only.** A fence draws a post and a pair of
//     rails *per cell*, so a run of them reads as a row of 1 m panels. A glass
//     panel has one sill, one head and two end posts around the whole run, with
//     nothing between them, so a three-cell panel is **one** window rather than
//     three windows butted together.
//   * **It comes in sizes.** Short panels are wall-mounted; the 2×4, 3×4 and 4×4
//     panels stand on a floor edge like a doorway. Short sizes use the 玻璃板 sub-menu; the tall panels use the separate
//     玻璃幕墙 tile, with separate width and height choices (短 / 中 / 长).
//
// This one table is shared by the builder (the module it creates), the placement
// rules (its run, its height and the wall courses it needs behind it), the
// renderer and the palette thumbnails, so a size cannot describe itself
// differently in two places. Pure data — no three, no DOM.

import { wallCourses } from './courses.ts'
import type { GlassVariant } from './types.ts'

export interface GlassSpec {
  variant: GlassVariant
  /** Palette label shown in the 装饰 sub-menu. */
  label: string
  /** Run length in cells along the module's local +x. */
  w: number
  /** Panel height in metres, measured from the floor top up. */
  h: number
  /** Curtain-wall pieces stand on the floor edge at every offered height. */
  floorStanding?: boolean
}

export const GLASS_SPECS: Record<GlassVariant, GlassSpec> = {
  '1x1': { variant: '1x1', label: msg('glass_panel_1_1'), w: 1, h: 1 },
  '2x1': { variant: '2x1', label: msg('glass_panel_2_1'), w: 2, h: 1 },
  '3x1': { variant: '3x1', label: msg('glass_panel_3_1'), w: 3, h: 1 },
  '1x2': { variant: '1x2', label: msg('glass_panel_1_2'), w: 1, h: 2 },
  '2x2': { variant: '2x2', label: msg('glass_panel_2_2'), w: 2, h: 2 },
  '3x2': { variant: '3x2', label: msg('glass_panel_3_2'), w: 3, h: 2 },
  '1x4': { variant: '1x4', label: msg('curtain_wall_extra_narrow_1_4'), w: 1, h: 4 },
  '2x4': { variant: '2x4', label: msg('glass_panel_2_4'), w: 2, h: 4 },
  '3x4': { variant: '3x4', label: msg('glass_panel_3_4'), w: 3, h: 4 },
  '4x4': { variant: '4x4', label: msg('glass_panel_4_4'), w: 4, h: 4 },
}

/** Every size, in palette order: the 1 m band first, the tall ones after it. */
export const GLASS_VARIANTS: readonly GlassVariant[] = ['1x1', '2x1', '3x1', '1x2', '2x2', '3x2', '1x4', '2x4', '3x4', '4x4']

/** Four-metre panels and explicit 玻璃幕墙 variants stand on floor edges like a doorway. */
export function glassStandsOnFloor(spec: GlassSpec): boolean { return spec.floorStanding ?? spec.h >= 4 }

/** The size the palette shows first in the 玻璃板 sub-menu. */
export const DEFAULT_GLASS_VARIANT: GlassVariant = '1x1'

/** The spec for a size, defaulting to the single-cell 1 m panel for a legacy value. */
export function glassSpec(variant: GlassVariant | undefined): GlassSpec {
  return GLASS_SPECS[variant ?? DEFAULT_GLASS_VARIANT] ?? GLASS_SPECS[DEFAULT_GLASS_VARIANT]
}

/** The 玻璃幕墙 uses the same width variants as the 4 m catalogue entry, with its
 * selected height carried separately so 2 m curtain walls remain distinct from
 * wall-mounted 2 m 玻璃板 pieces. */
export function glassModuleSpec(variant: GlassVariant | undefined, curtainHeight?: 2 | 3 | 4): GlassSpec {
  const spec = glassSpec(variant)
  return curtainHeight === undefined ? spec : { ...spec, h: curtainHeight, floorStanding: true }
}

/**
 * The wall courses (local, 0 = the first metre above the **cell's own** floor top) a
 * panel needs behind it. The panel is cladding: its body starts at that line and rises
 * its own height, so a 1 m panel bolts to the first course and a 2 m one crosses two —
 * and a wall that stops after one metre cannot carry the tall panel
 * (`wallMountMissing`, `sim/placement.ts`).
 *
 * That line is the **course the player aimed at** when the panel is a wall-mounted
 * 玻璃板: the piece hangs over the block that was clicked (`wallMountFollowsCourse`), so
 * its cell is that block less one and the first course here *is* the aimed block. On a
 * floor's own edge the line is the floor top it always was, which is the size the
 * palette promises: a 1 m band of wall, or a 2 m glazed one.
 */
export function glassWallCourses(spec: GlassSpec): number[] {
  return wallCourses(0, spec.h)
}

/* ------------------------------------------------------------- the frame */

/**
 * The frame members, as fractions of the panel, shared by the model and its
 * tests so "outer frame only" is a number rather than a habit: the sill and the
 * head are `RAIL` thick and run the full width, each end post is `POST` wide, and
 * the pane is inset by them. Nothing is drawn between the posts — that is the
 * whole difference from a 围栏, which stands one of these frames up per cell.
 */
export const GLASS_FRAME = {
  /** Total front-to-back assembly depth (structural beam + IGU + exterior cap), metres. */
  depth: 0.14,
  /** Structural horizontal transom (sill / head) height (in z), metres. */
  rail: 0.096,
  /** Structural vertical mullion (end post) width (in x), metres. */
  post: 0.096,
  /** Nominal glazing thickness / proud offset kept for legacy callers, metres. */
  pane: 0.034,
  /** Individual glass sheet thickness in the double-pane IGU, metres. */
  glassSheet: 0.008,
  /** Clear air cavity between the two IGU glass sheets, metres. */
  glassGap: 0.018,
  /** Maximum uninterrupted steel beam length before inserting a welding gap, metres. */
  weldMaxSpan: 1.35,
  /** Recessed dark welding / expansion seam width on long steel beams, metres. */
  weldGap: 0.012,
  /** Physical texture repeat pitch along beam extrusion axis, metres. */
  uvScale: 0.5,
} as const
