import { roofBayVariant } from '../../sim/structures.ts'
import { supportsModuleAlign, supportsModuleSpanAlign } from '../../sim/moduleAlign.ts'
import { rechargeVariant, ticketMachinePaletteId } from '../../sim/ticketMachines.ts'
import { msg } from '../../sim/i18n.ts'
import { BUILDINGS, BUILDING_VARIANTS } from '../../sim/buildings.ts'
import { ELECTRICAL_CABINET_VARIANTS, electricalCabinetPaletteId } from '../../sim/electricalCabinets.ts'
import { isDualSurfaceAcPalette } from '../../sim/acUnits.ts'
import { TRAFFIC_LIGHT_VARIANTS, isTrafficLightType, trafficLightPaletteId, type TrafficLightVariant } from '../../sim/trafficLights.ts'
// The build-rail catalogue: every placeable piece option, type predicate and
// label the rail, the viewport ghost and the inspector share. Pure data and
// predicates — no store wiring — so slices and components import it directly
// instead of reaching into a slice.

import type { AppState } from './Store.ts'
import type { Module, RoomKind, TriangleKind, Zone } from '../../sim/types.ts'
import { COUNTER_VARIANTS, counterSpec, counterPaletteId } from '../../sim/counters.ts'
import { SHELF_VARIANTS, shelfSpec, shelfWidth } from '../../sim/shelves.ts'
import { VENDING_MACHINES, vendingSpec } from '../../sim/vendingMachines.ts'
import { SIGN_MOUNTS, signMountSpec } from '../../sim/sign.ts'
import { PARKED_VEHICLES } from '../../sim/parkedVehicles.ts'
import {
  DEFAULT_PARKING_GATE_WIDTH,
  isParkingLotType,
  PARKING_ARRANGEMENTS,
  PARKING_GATE_DEPTH,
  parkingArrangementSpec,
  parkingLotPaletteId,
} from '../../sim/parkingLot.ts'
import { TREE_VARIANTS, treePaletteId, treeSpec } from '../../sim/trees.ts'
import { FOREST_BRUSH_ID } from '../../sim/forestBrush.ts'
import { LAWN_VARIANTS, SIDEWALK_VARIANTS, isLawnType, isSidewalkType, lawnPaletteId, lawnSpec, sidewalkPaletteId, sidewalkSpec } from '../../sim/outdoorSurfaces.ts'
import { CALLIGRAPHY_STYLES, CALLIGRAPHY_STYLE_LIST } from '../../sim/calligraphy.ts'
import { exitLightMountOf, exitLightMountPaletteId } from '../../sim/exitLights.ts'

export interface ModuleOption {
  id: string
  label: string
  type: string
  w: number
  h: number
  /** Retained for old tool IDs and their baked thumbnails. */
  legacy?: boolean
}

/**
 * Every placeable piece's palette row: the id the tool arms, the tile's label and the
 * footprint the smallest piece of its family covers.
 *
 * The **order** here groups a family's variants together, which is what a sub-menu
 * (`familyOptions`) and the parent tile's icon (its first variant) read. The **grid**
 * order — where a family's parent tile sits among the plain tiles, and so what shares a
 * row with what — is `RAIL_ORDER` below, because a 2-column grid cannot read it out of
 * a list that also has to keep each family's variants adjacent.
 */
export const MODULE_OPTIONS: ModuleOption[] = [
  { id: 'court-pickleball', label: msg('pickleball_court'), type: 'court', w: 14, h: 7 },
  { id: 'court-badminton', label: msg('badminton_court'), type: 'court', w: 14, h: 7 },
  { id: 'court-divider', label: msg('court_divider'), type: 'court', w: 2, h: 1 },
  ...BUILDING_VARIANTS.map(variant => ({
    id: `building-${variant}`, label: msg(`building_${variant}`), type: 'building',
    w: BUILDINGS[variant].w, h: BUILDINGS[variant].d,
  })),
  ...SIDEWALK_VARIANTS.map(variant => ({ id: sidewalkPaletteId(variant), label: sidewalkSpec(variant).label, type: 'sidewalk', w: 1, h: 1 })),
  ...LAWN_VARIANTS.map(variant => ({ id: lawnPaletteId(variant), label: lawnSpec(variant).label, type: 'lawn', w: 1, h: 1 })),
  ...TREE_VARIANTS.map(variant => ({ id: treePaletteId(variant), label: treeSpec(variant).label, type: 'tree', w: 1, h: 1 })),
  { id: FOREST_BRUSH_ID, label: msg('tree_forest'), type: 'tree', w: 1, h: 1 },
  { id: 'road', label: msg('road'), type: 'road', w: 6, h: 12 },
  ...PARKING_ARRANGEMENTS.map((arrangement) => {
    const spec = parkingArrangementSpec(arrangement)
    return { id: parkingLotPaletteId(arrangement), label: spec.label, type: 'parking-lot', w: spec.defaultW, h: spec.defaultD }
  }),
  { id: 'parking-gate', label: msg('parking_gate'), type: 'parking-gate', w: DEFAULT_PARKING_GATE_WIDTH, h: PARKING_GATE_DEPTH },
  { id: 'hanger-roof', label: msg('roof_hanger'), type: 'hanger', w: 4, h: 1 },
  { id: 'hanger-post', label: msg('post_hanger'), type: 'hanger', w: 3, h: 1 },
  { id: 'ac-unit', label: msg('ac_unit_large'), type: 'ac-unit', w: 3, h: 2 },
  { id: 'ac-unit-compact', label: msg('ac_unit_compact'), type: 'ac-unit', w: 1, h: 1 },
  ...ELECTRICAL_CABINET_VARIANTS.map(variant => ({
    id: electricalCabinetPaletteId(variant), label: msg(`electrical_cabinet_${variant}`), type: 'electrical-cabinet', w: 3, h: 1,
  })),
  { id: 'tactile-guide', label: msg('tactile_guide'), type: 'tactile', w: 1, h: 1 },
  { id: 'tactile-warning', label: msg('tactile_warning'), type: 'tactile', w: 1, h: 1 },
  { id: 'tactile-warning-strip', label: msg('tactile_warning_strip'), type: 'tactile', w: 1, h: 1 },
  { id: 'floor-mark-boarding', label: msg('door_arrows'), type: 'floor-mark', w: 3, h: 1 },
  { id: 'floor-mark-waiting', label: msg('queue_lines'), type: 'floor-mark', w: 3, h: 2 },
  { id: 'floor-mark-direction', label: msg('direction_guide'), type: 'floor-mark', w: 1, h: 2 },
  { id: 'pillar-slim', label: msg('slim_pillar'), type: 'pillar', w: 1, h: 1 },
  { id: 'pillar-thick', label: msg('thick_pillar'), type: 'pillar', w: 1, h: 1 },
  { id: 'roof', label: msg('slab'), type: 'roof', w: 1, h: 1 },
  { id: 'roof-shell', label: msg('no_truss'), type: 'roof', w: 4, h: 4 },
  { id: 'roof-truss', label: msg('truss'), type: 'roof', w: 4, h: 4 },
  { id: 'roof-tapered', label: msg('tapered_truss'), type: 'roof', w: 4, h: 4 },
  { id: 'roof-canopy', label: msg('column_canopy'), type: 'roof', w: 4, h: 4 },
  { id: 'roof-vault', label: msg('roof_vault'), type: 'roof', w: 4, h: 4 },
  { id: 'roof-wave', label: msg('roof_wave'), type: 'roof', w: 4, h: 4 },
  { id: 'roof-solar', label: msg('roof_solar'), type: 'roof', w: 4, h: 4 },
  { id: 'bridge', label: msg('track'), type: 'track', w: 12, h: 3 },
  { id: 'gate', label: msg('old'), type: 'gate', w: 1, h: 1 },
  { id: 'gate-new', label: msg('new'), type: 'gate', w: 1, h: 1 },
  { id: 'psd-end', label: msg('screen_end_door'), type: 'psd-end', w: 1, h: 1 },
  { id: 'psd-end-cover', label: msg('screen_door_cover'), type: 'psd-end', w: 1, h: 1 },
  { id: 'fence', label: msg('glass_fence'), type: 'fence', w: 1, h: 1 },
  { id: 'fence-gate', label: msg('door'), type: 'fence', w: 1, h: 1 },
  { id: 'fence-steel-blue', label: msg('blue_steel_fence'), type: 'fence', w: 1, h: 2 },
  { id: 'fence-road-hoop', label: msg('road_hoop_fence'), type: 'fence', w: 1, h: 1 },
  { id: 'fence-street-picket', label: msg('street_picket_fence'), type: 'fence', w: 1, h: 1 },
  { id: 'fence-iron', label: msg('iron_fence'), type: 'fence', w: 1, h: 1 },
  { id: 'noise-barrier', label: msg('full_height_noise_barrier'), type: 'fence', w: 1, h: 3 },
  { id: 'noise-barrier-half', label: msg('half_height_noise_barrier'), type: 'fence', w: 1, h: 1.5 },
  { id: 'noise-barrier-railing', label: msg('railing'), type: 'fence', w: 1, h: 0.74 },
  { id: 'tvm', label: msg('ticket_machine'), type: 'tvm', w: 1, h: 1 },
  { id: 'tvm-recharge', label: msg('card_recharge_machine'), type: 'tvm', w: 1, h: 1 },
  { id: 'tvm-recharge-wall', label: msg('wall_card_recharge_machine'), type: 'tvm', w: 1, h: 1 },
  ...Object.entries(VENDING_MACHINES).map(([id, spec]) => ({ id, label: spec.label, type: 'vending', w: spec.width, h: 1 })),
  { id: 'bench-steel-1', label: msg('stainless_steel'), type: 'bench', w: 1, h: 1 },
  { id: 'bench-wood-1', label: msg('wooden_bench'), type: 'bench', w: 1, h: 1 },
  { id: 'bench-office-1', label: msg('office_chair'), type: 'bench', w: 1, h: 1 },
  { id: 'bench-seat-1', label: msg('backed_seats'), type: 'bench', w: 1, h: 1 },
  { id: 'bench-perforated-1', label: msg('perforated_seats'), type: 'bench', w: 1, h: 1 },
  ...SHELF_VARIANTS.map((variant) => ({ id: `shelf-${variant}`, label: shelfSpec(variant).label, type: 'shelf', w: shelfWidth(variant), h: 1 })),
  { id: 'desk', label: msg('desk'), type: 'desk', w: 1, h: 1 },
  { id: 'desk-screening', label: msg('desk_screening'), type: 'desk', w: 3, h: 1 },
  { id: 'xray-scanner', label: msg('xray_scanner'), type: 'xray-scanner', w: 3, h: 1 },
  { id: 'metal-detector', label: msg('metal_detector'), type: 'metal-detector', w: 1, h: 1 },
  ...COUNTER_VARIANTS.map(variant => ({ id: counterPaletteId(variant), label: counterSpec(variant).label, type: 'checkout', w: 1, h: 1 })),
  { id: 'cubicle', label: msg('toilet_cubicle'), type: 'cubicle', w: 1, h: 1 },
  { id: 'cubicle-toilet', label: msg('standalone_toilet'), type: 'cubicle', w: 1, h: 1 },
  { id: 'urinal', label: msg('urinal'), type: 'urinal', w: 1, h: 1 },
  { id: 'sink', label: msg('sink'), type: 'sink', w: 1, h: 1 },
  { id: 'mirror', label: msg('mirror'), type: 'mirror', w: 1, h: 1 },
  { id: 'guidepost', label: msg('wayfinding_post'), type: 'guidepost', w: 1, h: 1 },
  ...PARKED_VEHICLES.map(({ variant, label, w, d }) => ({ id: 'parked-' + variant, label, type: 'parked-vehicle', w, h: d })),
  { id: 'busstop-short', label: msg('short'), type: 'busstop', w: 4, h: 2 },
  { id: 'busstop-long', label: msg('long'), type: 'busstop', w: 8, h: 2 },
  { id: 'bin', label: msg('bin'), type: 'bin', w: 1, h: 1 },
  { id: 'extinguisher', label: msg('fire_cabinet_medium'), type: 'extinguisher', w: 1, h: 1 },
  { id: 'extinguisher-compact', label: msg('fire_cabinet_small'), type: 'extinguisher', w: 1, h: 1 },
  { id: 'extinguisher-glass', label: msg('fire_cabinet_large'), type: 'extinguisher', w: 2, h: 1 },
  { id: 'exit-light-wall', label: msg('exit_light_wall'), type: 'exit-light', w: 1, h: 1 },
  { id: 'exit-light-floor', label: msg('exit_light_floor'), type: 'exit-light', w: 1, h: 1 },
  { id: 'vent', label: msg('vent'), type: 'vent', w: 1, h: 1 },
  { id: 'light-circular', label: msg('round'), type: 'light', w: 1, h: 1 },
  { id: 'light-rectangular', label: msg('strip'), type: 'light', w: 1, h: 1 },
  { id: 'light-wall', label: msg('wall_lamp'), type: 'light', w: 1, h: 1 },
  { id: 'light-spot', label: msg('wall_spot'), type: 'light', w: 1, h: 1 },
  { id: 'tunnel-wall-light', label: msg('tunnel_wall_light'), type: 'tunnel-fixture', w: 1, h: 1 },
  { id: 'tunnel-cable-rack', label: msg('tunnel_cable_rack'), type: 'tunnel-fixture', w: 1, h: 1 },
  { id: 'tunnel-junction-box', label: msg('tunnel_junction_box'), type: 'tunnel-fixture', w: 1, h: 1 },
  { id: 'tunnel-floor-conduit', label: msg('tunnel_floor_conduit'), type: 'tunnel-fixture', w: 1, h: 1 },
  { id: 'clock', label: msg('clock'), type: 'clock', w: 1, h: 1 },
  { id: 'clock-digital', label: msg('digital_clock'), type: 'clock', w: 1, h: 1 },
  { id: 'clock-countdown', label: msg('countdown_clock'), type: 'clock', w: 1, h: 1 },
  { id: 'cctv', label: msg('bullet_camera'), type: 'cctv', w: 1, h: 1 },
  { id: 'cctv-ptz', label: msg('ptz_camera'), type: 'cctv', w: 1, h: 1 },
  { id: 'cctv-post', label: msg('post_camera'), type: 'cctv', w: 1, h: 1 },
  { id: 'cctv-dome', label: msg('dome_camera'), type: 'cctv', w: 1, h: 1 },
  { id: 'billboard-wide', label: msg('landscape_16_9'), type: 'billboard', w: 1, h: 1 },
  { id: 'billboard-standard', label: msg('standard_2_25_1'), type: 'billboard', w: 2, h: 1 },
  { id: 'billboard-large', label: msg('large_landscape_16_9'), type: 'billboard', w: 2, h: 1 },
  { id: 'billboard-panorama', label: msg('wide_3_75_1'), type: 'billboard', w: 3, h: 1 },
  { id: 'billboard-portrait', label: msg('portrait_0_7_1'), type: 'billboard', w: 1, h: 1 },
  { id: 'billboard-square', label: msg('square_1_1'), type: 'billboard', w: 1, h: 1 },
  { id: 'billboard-16x9-2m', label: msg('billboard_16x9_2m'), type: 'billboard', w: 4, h: 2 },
  { id: 'billboard-4x3-2m', label: msg('billboard_4x3_2m'), type: 'billboard', w: 3, h: 2 },
  { id: 'billboard-16x9-3m', label: msg('billboard_16x9_3m'), type: 'billboard', w: 6, h: 3 },
  { id: 'billboard-4x3-3m', label: msg('billboard_4x3_3m'), type: 'billboard', w: 4, h: 3 },
  { id: 'billboard-16x9-4m', label: msg('billboard_16x9_4m'), type: 'billboard', w: 7, h: 4 },
  { id: 'billboard-4x3-4m', label: msg('billboard_4x3_4m'), type: 'billboard', w: 6, h: 4 },
  { id: 'monitor-ceiling', label: msg('monitor_ceiling'), type: 'monitor', w: 1, h: 1 },
  { id: 'monitor-wall', label: msg('monitor_wall'), type: 'monitor', w: 3, h: 1 },
  ...TRAFFIC_LIGHT_VARIANTS.map((variant: TrafficLightVariant) => ({
    id: trafficLightPaletteId(variant),
    label: msg(
      variant === 'pole'
        ? 'traffic_light_pole'
        : variant === 'arm-3'
          ? 'traffic_light_arm_3'
          : variant === 'arm-6'
            ? 'traffic_light_arm_6'
            : variant === 'arm-9'
              ? 'traffic_light_arm_9'
              : variant === 'arm-12'
                ? 'traffic_light_arm_12'
                : 'traffic_light_pedestrian',
    ),
    type: 'traffic-light',
    w: 1,
    h: 1,
  })),
  { id: 'street-lamp', label: msg('street_lamp'), type: 'street-lamp', w: 1, h: 1 },
  { id: 'rail-signal', label: msg('rail_signal'), type: 'rail-signal', w: 1, h: 1 },
  { id: 'tv', label: msg('single_sided'), type: 'tv', w: 1, h: 1 },
  { id: 'tv-double', label: msg('double_sided'), type: 'tv', w: 1, h: 1 },
  // The 指示牌's two mounts (§5.8): the overhead board hung from the ceiling and read
  // from both sides, and the same board bolted flat to a wall. Two tiles, one piece —
  // the 线网图's wall/stand pair read the other way round (`sim/sign.ts`) — and the tiles
  // are **built from that table** (`SIGN_MOUNTS` / `signMountSpec`), so a mount's label
  // and its palette id cannot drift apart.
  ...SIGN_MOUNTS.map((mount) => ({ id: `sign-${mount}`, label: signMountSpec(mount).label, type: 'sign', w: 1, h: 1 })),
  // The 装饰 panels (§5.7): six wall-mounted glass sizes plus three floor-standing 4 m
  // edge panels, the station-name
  // inscription in six hands × two axes, the network map as a wall board or a
  // free-standing totem, and the 指示牌 on its wall mount (its hanging sibling above is
  // the ceiling's). A run's length is the piece's own (`sim/glassPanels.ts`,
  // `sim/calligraphy.ts`, `sim/linemaps.ts`), so the cell counts here name the
  // smallest piece of each family.
  { id: 'curtain-wall', label: msg('curtain_wall'), type: 'glass', w: 2, h: 1 },
  { id: 'glass-1x1', label: msg('glass_panel_1_1'), type: 'glass', w: 1, h: 1 },
  { id: 'glass-2x1', label: msg('glass_panel_2_1'), type: 'glass', w: 2, h: 1 },
  { id: 'glass-3x1', label: msg('glass_panel_3_1'), type: 'glass', w: 3, h: 1 },
  { id: 'glass-1x2', label: msg('glass_panel_1_2'), type: 'glass', w: 1, h: 1 },
  { id: 'glass-2x2', label: msg('glass_panel_2_2'), type: 'glass', w: 2, h: 1 },
  { id: 'glass-3x2', label: msg('glass_panel_3_2'), type: 'glass', w: 3, h: 1 },
  // Door material is chosen in the family menu; 窄/宽 is the action-row setting.
  { id: 'door-steel-1', label: msg('stainless_steel'), type: 'door', w: 1, h: 1 },
  { id: 'door-wood-1', label: msg('wood'), type: 'door', w: 1, h: 1 },
  { id: 'door-glass-1', label: msg('glass'), type: 'door', w: 1, h: 1 },
  ...CALLIGRAPHY_STYLE_LIST.map((style) => ({
    id: `calligraphy-${style}`,
    label: CALLIGRAPHY_STYLES[style].label,
    type: 'calligraphy' as const,
    w: 1,
    h: 1,
  })),
  { id: 'linemap-wall', label: msg('wall_network_map'), type: 'linemap', w: 2, h: 1 },
  { id: 'linemap-stand', label: msg('standing_network_map'), type: 'linemap', w: 1, h: 1 },
  { id: 'exit-covered-1', label: msg('covered_one_way'), type: 'exit', w: 1, h: 1, legacy: true },
  { id: 'exit', label: msg('exit_covered'), type: 'exit', w: 1, h: 1 },
  { id: 'exit-covered-3', label: msg('covered_three_ways'), type: 'exit', w: 1, h: 1, legacy: true },
  { id: 'exit-uncovered-1', label: msg('uncovered_one_way'), type: 'exit', w: 1, h: 1, legacy: true },
  { id: 'exit-uncovered-2', label: msg('exit_uncovered'), type: 'exit', w: 1, h: 1 },
  { id: 'exit-uncovered-3', label: msg('uncovered_three_ways'), type: 'exit', w: 1, h: 1, legacy: true },
  { id: 'exit-doorway-1', label: msg('exit_ground'), type: 'exit', w: 3, h: 1 },
  { id: 'exit-doorway-2', label: msg('ground_two_ways'), type: 'exit', w: 4, h: 1, legacy: true },
  { id: 'exit-doorway-3', label: msg('ground_three_ways'), type: 'exit', w: 5, h: 1, legacy: true },
  { id: 'exit-doorway-4', label: msg('ground_four_ways'), type: 'exit', w: 6, h: 1, legacy: true },
  { id: 'exit-virtual', label: msg('exit_virtual'), type: 'exit', w: 1, h: 1 },
  { id: 'escalator', label: msg('escalator'), type: 'escalator', w: 1, h: 1 },
  { id: 'walkway', label: msg('walkway'), type: 'walkway', w: 1, h: 1 },
  { id: 'lift', label: msg('lift'), type: 'lift', w: 1, h: 1 },
  { id: 'stair-straight', label: msg('straight_stairs'), type: 'stair', w: 1, h: 1 },
  { id: 'stair-block', label: msg('stair_block'), type: 'stair', w: 1, h: 1 },
  { id: 'stair-leftForward', label: msg('left_forward_stairs'), type: 'stair', w: 1, h: 1 },
  { id: 'stair-centerForward', label: msg('center_forward_stairs'), type: 'stair', w: 1, h: 1 },
  { id: 'stair-rightForward', label: msg('right_forward_stairs'), type: 'stair', w: 1, h: 1 },
  { id: 'stair-left90', label: msg('left_quarter_turn_stairs'), type: 'stair', w: 1, h: 1 },
  { id: 'stair-right90', label: msg('right_quarter_turn_stairs'), type: 'stair', w: 1, h: 1 },
  { id: 'stair-left180', label: msg('left_switchback_stairs'), type: 'stair', w: 1, h: 1 },
  { id: 'stair-right180', label: msg('right_switchback_stairs'), type: 'stair', w: 1, h: 1 },
]

/** True for any fixed staircase shape in the palette. */
export function isStairType(type: string): boolean {
  return type === 'stair' || type.startsWith('stair-')
}

/**
 * True for the **single-run** staircase — 单跑楼梯, the palette's 直跑楼梯 tile and the
 * bare `stair` the room builder places. Every staircase but the 1 × 1 楼梯块 climbs a
 * chosen run length now (`sim/rampLengths.ts`), but only a straight run can end in an
 * exit bay, so this predicate still gates the bay snap. A turning stair turns inside
 * its own footprint; a 楼梯块 is a half-height building piece with no run at all.
 */
export function isStraightStairType(type: string): boolean {
  return type === 'stair' || type === 'stair-straight'
}

/**
 * True for any of the four billboard formats (装饰). The palette stores the
 * option id (`billboard-wide`, …) while a placed module's `type` is the bare
 * `billboard`, so both the id and the type read as a billboard here.
 */
export function isBillboardType(type: string): boolean {
  return type === 'billboard' || type.startsWith('billboard-')
}

export function isCounterType(type: string): boolean {
  return type === 'checkout' || type.startsWith('checkout-')
}

export function isShelfType(type: string): boolean {
  return type === 'shelf' || type.startsWith('shelf-')
}

/**
 * True for any bench variant (装饰 座椅). The palette stores the
 * option id (`bench-steel-1`, …) while a placed module's `type` is the bare
 * `bench`, so both the id and the type read as a bench here.
 */
export function isBenchType(type: string): boolean {
  return type === 'bench' || type.startsWith('bench-')
}

/**
 * Decoration (装饰) pieces: seating, goods shelving, office desks, restroom
 * fixtures, the bin and the 灭火器箱, the ceiling-hung 时钟 and 监控, advertising,
 * and the wall pieces — glass panels, the 门 the office closes itself with, the
 * station-name inscription, the network map and the **wall** 指示牌 (with the hanging
 * board beside it). They are placeable
 * equipment like any
 * other, but the build rail files them under their own folder instead of 设备,
 * and the wall-mounted pieces must be fixed to a wall (see `wallMountMissing` in
 * `sim/placement.ts`).
 *
 * **Every id a piece is armed by has to answer here as its type does**: this is the
 * predicate the rail folds its folder open by (`LeftRail`) and the one the 装饰
 * right-click guard asks (`EquipmentTool`), and both hold a **palette id**, not a
 * module — so a family added as prefixed ids (`sign-ceiling`) has to be named by its
 * family predicate (`isSignType`), not by its bare type alone.
 */
export function isDecorType(type: string): boolean {
  return (
    isNoiseBarrierType(type) ||
    isTicketMachineType(type) || isVendingMachineType(type) || type === 'atm' ||
    type === 'hanger' || type.startsWith('hanger-') ||
    type === 'tactile' || type.startsWith('tactile-') || type === 'floor-mark' || type.startsWith('floor-mark-') ||
    type === 'court' || type.startsWith('court-') || type === 'building' || type.startsWith('building-') || type === 'ac-unit' || type === 'ac-unit-compact' || type === 'electrical-cabinet' || type.startsWith('electrical-cabinet-') ||
    isBenchType(type) ||
    type === 'curtain-wall' || type === 'psd-end' || type === 'psd-end-cover' ||
    isShelfType(type) ||
    type === 'desk' || type === 'desk-screening' || type === 'xray-scanner' || type === 'metal-detector' ||
    isCounterType(type) ||
    (type === 'cubicle' || type === 'cubicle-toilet') ||
    type === 'sink' || type === 'urinal' || type === 'mirror' ||
    isSidewalkType(type) || isLawnType(type) || type === 'tree' || type.startsWith('tree-') || isTrafficLightType(type) || type === 'road' || isParkingLotType(type) || type === 'parking-gate' || type === 'guidepost' || type.startsWith('parked-') || type === 'busstop' || type.startsWith('busstop-') ||
    type === 'bin' ||
    type === 'extinguisher' || type.startsWith('extinguisher-') ||
    type === 'exit-light' || type.startsWith('exit-light-') ||
    (type === 'light' || type.startsWith('light-')) ||
    type === 'vent' ||
    type === 'tunnel-fixture' || tunnelFixtureVariant(type) !== undefined ||
    isClockType(type) || type === 'clock-countdown' ||
    (type === 'cctv' || type.startsWith('cctv-')) ||
    isSignType(type) ||
    isBillboardType(type) ||
    isGlassType(type) ||
    isDoorType(type) ||
    isCalligraphyType(type) ||
    isLineMapType(type) ||
    type === 'tv' || type === 'tv-double' || type === 'monitor' || type.startsWith('monitor-') || type === 'rail-signal'
  )
}

/**
 * True for any of the six 玻璃板 sizes (装饰). The palette id names the size
 * (`glass-2x1`) while a placed module's `type` is the bare `glass`, so both read as
 * a glass panel here — the same split `isBillboardType` makes.
 */
export function isGlassType(type: string): boolean {
  return type === 'glass' || type.startsWith('glass-')
}

/**
 * True for any of the four 门 variants (装饰). The palette id names the piece
 * (`door-steel-2`) while a placed module's `type` is the bare `door`, so both read
 * as a door here — the same split `isBillboardType` and `isGlassType` make.
 */
export function isDoorType(type: string): boolean {
  return type === 'door' || type.startsWith('door-')
}

/**
 * True for any 站名 option (装饰): one palette tile per calligraphy font hand
 * (`calligraphy-<style>`), with horizontal/vertical layout toggled on the action row,
 * plus legacy `calligraphy-<style>-<h|v>` ids and the bare `calligraphy` module type.
 */
export function isCalligraphyType(type: string): boolean {
  return type === 'calligraphy' || type.startsWith('calligraphy-')
}

/**
 * True for either 线网图 (装饰): the wall board and the free-standing totem. The
 * palette spells them `linemap-wall` / `linemap-stand` and a placed module is the
 * bare `linemap` with its `cfg.mount`, which is what tells the two apart.
 */
export function isLineMapType(type: string): boolean {
  return type === 'linemap' || type.startsWith('linemap-')
}

/**
 * True for either 指示牌 (装饰): the overhead board hung from the ceiling and the
 * board bolted flat to a wall. The palette spells them `sign-ceiling` / `sign-wall`
 * and a placed module is the bare `sign` with its `cfg.mount`, exactly as the
 * 线网图's two mounts read.
 */
export function isSignType(type: string): boolean {
  return type === 'sign' || type.startsWith('sign-')
}

/**
 * True for a 装饰 piece that may only be placed against a wall block: the 广告牌, the
 * 玻璃板, the 站名, the **wall** 线网图 — not the totem, which stands on the floor — and
 * the **wall** 指示牌, whose hanging sibling is fixed to the ceiling instead. The
 * palette ids are what the tool holds, so those two exceptions are named here;
 * `sim/placement.ts`'s `isWallMounted` makes the same call on a placed module, from
 * its `cfg.mount`.
 *
 * A **门 is not here**: it is a doorway of its own — threshold, posts and head — so it
 * stands on a floor tile like a 货架 and the tool resolves it from the ground.
 */
export function isDualSurfaceType(type: string): boolean {
  return isDualSurfaceAcPalette(type)
}

export function isWallMountedType(type: string): boolean {
  const tunnelFixture = tunnelFixtureVariant(type)
  if (tunnelFixture) return tunnelFixture !== 'floor-conduit'
  return type === 'light-wall' || type === 'light-spot' || type === 'exit-light-wall' || type.startsWith('exit-light-wall-') || type === 'tvm-recharge-wall' || type === 'urinal' || type === 'mirror' || type === 'monitor-wall' || isBillboardType(type) || isGlassType(type) || isCalligraphyType(type) || type === 'sign-wall' || type === 'sign-bracket' || type.startsWith('exit-doorway-') || (isLineMapType(type) && type !== 'linemap-stand')
}

/** True for the fence piece, which drags out a run like the wall tool. */
export function isFenceType(type: string): boolean {
  return type === 'fence' || type === 'fence-gate' || type === 'fence-iron' || type === 'fence-steel-blue' || type === 'fence-road-hoop' || type === 'fence-street-picket' || isNoiseBarrierType(type)
}

export function isNoiseBarrierType(type: string): boolean {
  return type === 'noise-barrier' || type === 'noise-barrier-half' || type === 'noise-barrier-railing'
}

/**
 * True for a piece the 设备 / 装饰 tool lays **in a line**: press and drag along
 * one axis and the piece repeats at the rail's 间隔, so a row of benches, a wall
 * of posters or a run of ceiling lights is one gesture (and one undo step).
 *
 * This is the whole decor/equipment catalogue except the pieces that already own
 * a **different multi-cell gesture** or have nowhere meaningful to repeat:
 *
 *  * 围栏 and the 球场分隔网 keep their own line path (they are joined panels and
 *    already drag out a run); they accept the same 间隔 there.
 *  * 楼梯 / 扶梯 / 自动步道 / 电梯 / 轨道桥 / 道岔 track pieces are multi-storey
 *    structures whose placement is one deliberate run, never a repeated tile.
 *  * 屋顶 / 楼梯块 / 盲道 / 道路 are laid by their own tile tools.
 *  * 人行道 / 草坪 keep rectangular fill at 极短 (spacing 0) and lay a 1D spaced
 *    straight line along the drag when 间隔 > 0 (`TileEquipmentTool`).
 *  * 出入口 is a head-house snapped into a bay; 屏蔽门盖板 (the cover over an
 *    existing screen run) is one run-wide action. The **屏蔽端门 itself**, the
 *    支柱 and the **球场** do line up, as does every loose 设备 / 装饰 piece.
 *  * 座椅等宽于 1 m 的件 are allowed and keep their long axis on the drag (see
 *    `lineRunRotation`); a square tile keeps the R rotation.
 *
 * Read from the **palette id**, because the tool holds the id before a module
 * exists (`bench-wood-2`, `sign-wall`, `billboard-wide`), and from a placed
 * module's own type where the tool asks late.
 */
export function supportsLinePlacement(type: string): boolean {
  if (!type) return false
  if (type === 'court-divider' || isFenceType(type)) return true
  if (LINE_PLACEMENT_EXCLUDED.has(type)) return false
  if (isStairType(type) || isEscalatorType(type) || isWalkwayType(type) || isExitType(type)) return false
  if (type === 'roof' || type.startsWith('roof-') || type.startsWith('tactile-')) return false
  return true
}

/** Pieces the generic line gesture must leave to their own tool or gesture. */
const LINE_PLACEMENT_EXCLUDED: ReadonlySet<string> = new Set([
  'sign-bracket',
  'road',
  'bridge',
  'track',
  'lift',
  'psd-end-cover',
  FOREST_BRUSH_ID,
])

function isStandardFenceType(type: string): boolean {
  return isFenceType(type) && !isNoiseBarrierType(type)
}

/**
 * True for an Exit palette id, including the older size-specific IDs. The palette stores the option
 * id (`exit-covered-1`, `exit-uncovered-3`, …) while a placed module's `type` is
 * the bare `exit`, so both the id and the type read as an exit here. The build
 * rail files them under one 出入口 sub-menu.
 */
export function isExitType(type: string): boolean {
  return type === 'exit' || (type.startsWith('exit-') && !type.startsWith('exit-light'))
}

/** True for the fixed escalator piece, whose Tab cycle is up/down instead. */
export function isEscalatorType(type: string): boolean {
  return type === 'escalator'
}

/**
 * True for the 自动步道 — the level twin of the escalator. Its Tab cycle is its
 * own length plus the shared up/down direction and 窄/宽 width.
 */
export function isWalkwayType(type: string): boolean {
  return type === 'walkway'
}

/**
 * True for the fare gate (闸机), whose Tab cycle picks a working lane or
 * a fence-only machine (§4.5); both housing styles share the choice.
 */
export function isGateType(type: string): boolean {
  return type === 'gate' || type === 'gate-new'
}

/**
 * Equipment that is moulded at one angle and cannot be turned by the player.
 * Every piece in the current catalogue rotates, so this is empty; it is the one
 * place to list a future fixed-angle module (a wall-mounted sign, a one-way
 * gate body). The rail's 旋转 button and the R key both read `isRotatableType`,
 * so adding a type here removes the control for it automatically.
 */
const FIXED_ANGLE_TYPES: ReadonlySet<string> = new Set<string>(['light-circular', FOREST_BRUSH_ID])

/** True when the player may turn this equipment before placing it (R / 旋转). */
export function isRotatableType(type: string): boolean {
  return !FIXED_ANGLE_TYPES.has(type)
}

/* ------------------------------------------------------- the variant families */

/**
 * The rail's **variant families**: one row per nested sub-menu — 楼梯, 出入口, 座椅,
 * 广告牌, 玻璃板, 门, 站名, 线网图, 指示牌 (its two mounts) — and the single table every
 * part of that UI reads.
 *
 * A family in this rail is four things that have to agree: the parent **tile** (its
 * label and the variant its icon shows), the **list** of variants it folds out, the
 * **sub-menu slot** the rail keeps open, and the **anchor** the contextual action row
 * (旋转 / 自定义 / …) folds out under. Those used to be written out once per family —
 * nine near-identical menu components, a hand-written parent tile in each folder, and
 * a third list mapping a piece to its anchor — so a family could be half-wired: a
 * variant that folds its own list away when picked, or a piece whose 旋转 tile folds
 * out under a tile that does not exist. This table is the one place that says what a
 * family is, and `familyAnchor` / `familyOptions` / `familyFor` / `subMenuForModule` /
 * `actionsAnchorFor` below are the only readers, so **a new family is one row here**
 * (`app/rail/shared/TileGrid.tsx` renders it and `app/rail/actions/ActionRow.tsx`
 * anchors to it with no further edits).
 *
 * Pure data and predicates — no React, no DOM — so `test/rail-families.test.mjs` can
 * prove the four halves agree for every family, in Node.
 */
export type ModuleFamilyKey =
  | 'roof'
  | 'pillar'
  | 'noise-barrier'
  | 'stair'
  | 'exit'
  | 'fence'
  | 'door'
  | 'glass'
  | 'gate'
  | 'tvm'
  | 'vending'
  | 'bench'
  | 'sign'
  | 'calligraphy'
  | 'linemap'
  | 'tactile'
  | 'floor-mark'
  | 'hanger'
  | 'billboard'
  | 'billboard-giant'
  | 'tv'
  | 'monitor'
  | 'clock'
  | 'light'
  | 'cctv'
  | 'extinguisher'
  | 'exit-light'
  | 'ac-unit'
  | 'electrical-cabinet'
  | 'shop-convenience'
  | 'shop-cafe'
  | 'shop-clothing'
  | 'shop-food'
  | 'checkout'
  | 'cubicle'
  | 'sidewalk'
  | 'lawn'
  | 'parking-lot'
  | 'traffic-light'
  | 'parked-vehicle'
  | 'busstop'
  | 'tree'
  | 'court'
  | 'building'

/** Build-rail folders that own placeable module tiles. */
export type ModuleFolder =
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

export const MODULE_FOLDERS: readonly ModuleFolder[] = [
  'structure',
  'rail',
  'access',
  'partitions',
  'concourse',
  'wayfinding',
  'advertising',
  'screens',
  'utilities',
  'security',
  'shops',
  'restroom',
  'office',
  'street',
  'landscape',
]

export interface ModuleFamily {
  key: ModuleFamilyKey
  /** The parent tile's label (`Block`'s `label`). */
  label: string
  /** The folder whose grid shows this family. */
  folder: ModuleFolder
  /**
   * True for every **palette id** of this family (the tile ids in `MODULE_OPTIONS`,
   * and the bare module type they build). Read from the id alone, so the grid, the
   * open slot, the piece's own tile and the action anchor cannot disagree.
   */
  owns: (id: string) => boolean
  /**
   * The label one variant's tile wears. Defaults to the palette label; a family whose
   * labels repeat the family name (玻璃板 1×1) drops it, the way 座椅's own labels do.
   */
  tileLabel?: (option: ModuleOption) => string
}

function isTicketMachineType(id: string): boolean {
  return id === 'tvm' || rechargeVariant(id) !== undefined
}

function isVendingMachineType(id: string): boolean {
  return id === 'vending' || id === 'vending-wide'
}

function isClockType(id: string): boolean {
  return id === 'clock' || id === 'clock-digital'
}

function isStationBenchType(id: string): boolean {
  return isBenchType(id) && id !== 'bench-office-1'
}

function isStairFamilyType(id: string): boolean {
  return isStairType(id) && id !== 'stair-block'
}

const GIANT_BILLBOARD_IDS: ReadonlySet<string> = new Set([
  'billboard-16x9-2m', 'billboard-4x3-2m', 'billboard-16x9-3m', 'billboard-4x3-3m', 'billboard-16x9-4m', 'billboard-4x3-4m',
])

function isGiantBillboardType(id: string): boolean {
  return GIANT_BILLBOARD_IDS.has(id)
}

function isStandardBillboardType(id: string): boolean {
  return isBillboardType(id) && !isGiantBillboardType(id)
}

const SHOP_CONVENIENCE_IDS: ReadonlySet<string> = new Set([
  'shelf', 'shelf-dark-tall', 'shelf-white-tall', 'shelf-white-short', 'shelf-wire',
  'shelf-cooler', 'shelf-cooler-dark', 'shelf-cooler-open', 'shelf-ice-cream',
  'shelf-oden-counter', 'shelf-oven-counter',
])

const SHOP_CAFE_IDS: ReadonlySet<string> = new Set([
  'shelf-cafe-backbar', 'shelf-cafe-backbar-2', 'shelf-cafe-backbar-4',
  'checkout-cafe', 'checkout-cafe-pastry', 'shelf-books',
])

const SHOP_CLOTHING_IDS: ReadonlySet<string> = new Set([
  'shelf-clothing-rail', 'shelf-clothing-wall', 'shelf-clothing-table', 'shelf-clothing-shoes', 'shelf-bags',
])

const SHOP_FOOD_IDS: ReadonlySet<string> = new Set([
  'shelf-food-snacks', 'shelf-food-bakery', 'shelf-fruit-island', 'shelf-fruit-tiered',
])

const SHOP_COUNTER_IDS: ReadonlySet<string> = new Set([
  'checkout', 'checkout-generic',
])

/** The family a palette id belongs to, or null for a piece that is its own tile. */
const FAMILY_OWNERS: ReadonlyArray<{ key: ModuleFamilyKey; owns: (id: string) => boolean }> = [
  { key: 'roof', owns: (id) => id === 'roof' || roofBayVariant(id) !== undefined },
  { key: 'pillar', owns: (id) => id === 'pillar' || id.startsWith('pillar-') },
  { key: 'noise-barrier', owns: isNoiseBarrierType },
  { key: 'stair', owns: isStairFamilyType },
  { key: 'exit', owns: isExitType },
  { key: 'fence', owns: isStandardFenceType },
  { key: 'door', owns: isDoorType },
  { key: 'glass', owns: isGlassType },
  { key: 'gate', owns: isGateType },
  { key: 'tvm', owns: isTicketMachineType },
  { key: 'vending', owns: isVendingMachineType },
  { key: 'bench', owns: isStationBenchType },
  { key: 'sign', owns: isSignType },
  { key: 'calligraphy', owns: isCalligraphyType },
  { key: 'linemap', owns: isLineMapType },
  { key: 'tactile', owns: (id) => id === 'tactile' || id.startsWith('tactile-') },
  { key: 'floor-mark', owns: (id) => id === 'floor-mark' || id.startsWith('floor-mark-') },
  { key: 'hanger', owns: (id) => id === 'hanger' || id === 'hanger-roof' || id === 'hanger-post' },
  { key: 'billboard', owns: isStandardBillboardType },
  { key: 'billboard-giant', owns: isGiantBillboardType },
  { key: 'tv', owns: (id) => id === 'tv' || id === 'tv-double' },
  { key: 'monitor', owns: (id) => id === 'monitor' || id.startsWith('monitor-') },
  { key: 'clock', owns: isClockType },
  { key: 'light', owns: (id) => id === 'light' || id.startsWith('light-') },
  { key: 'cctv', owns: (id) => id === 'cctv' || id.startsWith('cctv-') },
  { key: 'extinguisher', owns: (id) => id === 'extinguisher' || id.startsWith('extinguisher-') },
  { key: 'exit-light', owns: (id) => id === 'exit-light' || id.startsWith('exit-light-') },
  { key: 'ac-unit', owns: (id) => id === 'ac-unit' || id === 'ac-unit-compact' },
  { key: 'electrical-cabinet', owns: (id) => id === 'electrical-cabinet' || id.startsWith('electrical-cabinet-') },
  { key: 'shop-convenience', owns: (id) => SHOP_CONVENIENCE_IDS.has(id) },
  { key: 'shop-cafe', owns: (id) => SHOP_CAFE_IDS.has(id) },
  { key: 'shop-clothing', owns: (id) => SHOP_CLOTHING_IDS.has(id) },
  { key: 'shop-food', owns: (id) => SHOP_FOOD_IDS.has(id) },
  { key: 'checkout', owns: (id) => SHOP_COUNTER_IDS.has(id) },
  { key: 'cubicle', owns: (id) => id === 'cubicle' || id === 'cubicle-toilet' },
  { key: 'sidewalk', owns: isSidewalkType },
  { key: 'lawn', owns: isLawnType },
  { key: 'parking-lot', owns: isParkingLotType },
  { key: 'traffic-light', owns: isTrafficLightType },
  { key: 'parked-vehicle', owns: id => id.startsWith('parked-') },
  { key: 'busstop', owns: (id) => id === 'busstop' || id.startsWith('busstop-') },
  { key: 'tree', owns: (id) => id === 'tree' || id.startsWith('tree-') },
  { key: 'court', owns: (id) => id === 'court' || id.startsWith('court-') },
  { key: 'building', owns: (id) => id === 'building' || id.startsWith('building-') },
]

/**
 * The variant families, grouped by their single-concept build-rail folder.
 * Where each family's parent tile sits inside its folder grid is `RAIL_ORDER` below.
 */
export const MODULE_FAMILIES: readonly ModuleFamily[] = [
  { key: 'roof', label: msg('roof'), folder: 'structure', owns: (id) => id === 'roof' || roofBayVariant(id) !== undefined },
  { key: 'pillar', label: msg('pillar'), folder: 'structure', owns: (id) => id === 'pillar' || id.startsWith('pillar-') },
  { key: 'noise-barrier', label: msg('noise_barrier'), folder: 'rail', owns: isNoiseBarrierType },
  { key: 'stair', label: msg('stairs'), folder: 'access', owns: isStairFamilyType },
  { key: 'exit', label: msg('entrances'), folder: 'access', owns: isExitType },
  { key: 'fence', label: msg('fence'), folder: 'partitions', owns: isStandardFenceType },
  { key: 'door', label: msg('door'), folder: 'partitions', owns: isDoorType, tileLabel: (m) => m.label },
  {
    key: 'glass',
    label: msg('glass_panel'),
    folder: 'partitions',
    owns: isGlassType,
    tileLabel: (m) => m.label.replace(msg('glass_panel_265'), ''),
  },
  { key: 'gate', label: msg('fare_gate'), folder: 'concourse', owns: isGateType },
  { key: 'tvm', label: msg('ticket_machine'), folder: 'concourse', owns: isTicketMachineType },
  { key: 'vending', label: msg('vending_machine'), folder: 'concourse', owns: isVendingMachineType },
  { key: 'bench', label: msg('bench'), folder: 'concourse', owns: isStationBenchType },
  { key: 'sign', label: msg('sign'), folder: 'wayfinding', owns: isSignType },
  { key: 'calligraphy', label: msg('station_name'), folder: 'wayfinding', owns: isCalligraphyType },
  { key: 'linemap', label: msg('network_map'), folder: 'wayfinding', owns: isLineMapType },
  { key: 'tactile', label: msg('tactile_paving'), folder: 'wayfinding', owns: (id) => id === 'tactile' || id.startsWith('tactile-') },
  { key: 'floor-mark', label: msg('floor_markings'), folder: 'wayfinding', owns: (id) => id === 'floor-mark' || id.startsWith('floor-mark-') },
  { key: 'hanger', label: msg('hanger'), folder: 'wayfinding', owns: (id) => id === 'hanger' || id === 'hanger-roof' || id === 'hanger-post' },
  { key: 'billboard', label: msg('billboard'), folder: 'advertising', owns: isStandardBillboardType },
  { key: 'billboard-giant', label: msg('billboard_giant'), folder: 'advertising', owns: isGiantBillboardType },
  { key: 'tv', label: msg('tv'), folder: 'screens', owns: (id) => id === 'tv' || id === 'tv-double' },
  { key: 'monitor', label: msg('monitor'), folder: 'screens', owns: (id) => id === 'monitor' || id.startsWith('monitor-') },
  { key: 'clock', label: msg('clock'), folder: 'screens', owns: isClockType, tileLabel: (option) => option.id === 'clock' ? msg('analogue_clock') : option.label },
  { key: 'light', label: msg('light'), folder: 'utilities', owns: (id) => id === 'light' || id.startsWith('light-') },
  { key: 'cctv', label: msg('cctv'), folder: 'security', owns: (id) => id === 'cctv' || id.startsWith('cctv-') },
  { key: 'extinguisher', label: msg('extinguisher'), folder: 'security', owns: (id) => id === 'extinguisher' || id.startsWith('extinguisher-') },
  { key: 'exit-light', label: msg('exit_light'), folder: 'security', owns: (id) => id === 'exit-light' || id.startsWith('exit-light-') },
  { key: 'ac-unit', label: msg('air_conditioner'), folder: 'utilities', owns: (id) => id === 'ac-unit' || id === 'ac-unit-compact' },
  { key: 'electrical-cabinet', label: msg('equipment_cabinet'), folder: 'utilities', owns: (id) => id === 'electrical-cabinet' || id.startsWith('electrical-cabinet-') },
  { key: 'shop-convenience', label: msg('shop_convenience'), folder: 'shops', owns: (id) => SHOP_CONVENIENCE_IDS.has(id) },
  { key: 'shop-cafe', label: msg('shop_cafe'), folder: 'shops', owns: (id) => SHOP_CAFE_IDS.has(id) },
  { key: 'shop-clothing', label: msg('shop_clothing'), folder: 'shops', owns: (id) => SHOP_CLOTHING_IDS.has(id) },
  { key: 'shop-food', label: msg('shop_food'), folder: 'shops', owns: (id) => SHOP_FOOD_IDS.has(id) },
  { key: 'checkout', label: msg('shop_counters'), folder: 'shops', owns: (id) => SHOP_COUNTER_IDS.has(id) },
  { key: 'cubicle', label: msg('toilet_cubicle'), folder: 'restroom', owns: (id) => id === 'cubicle' || id === 'cubicle-toilet' },
  { key: 'sidewalk', label: msg('sidewalk'), folder: 'street', owns: isSidewalkType },
  { key: 'parking-lot', label: msg('parking_lot'), folder: 'street', owns: isParkingLotType },
  { key: 'traffic-light', label: msg('traffic_light'), folder: 'street', owns: isTrafficLightType },
  { key: 'parked-vehicle', label: msg('parked_vehicle'), folder: 'street', owns: id => id.startsWith('parked-') },
  { key: 'busstop', label: msg('bus_stop'), folder: 'street', owns: (id) => id === 'busstop' || id.startsWith('busstop-') },
  { key: 'lawn', label: msg('lawn'), folder: 'landscape', owns: isLawnType },
  { key: 'tree', label: msg('tree'), folder: 'landscape', owns: (id) => id === 'tree' || id.startsWith('tree-') },
  { key: 'court', label: msg('ballfield'), folder: 'landscape', owns: (id) => id === 'court' || id.startsWith('court-') },
  { key: 'building', label: msg('building'), folder: 'landscape', owns: (id) => id === 'building' || id.startsWith('building-') },
]

/** The anchor id of a family's parent tile in the grid. */
export function familyAnchor(key: ModuleFamilyKey | string): string {
  return `__${key}`
}

/** The family a palette id — or a placed module's type — belongs to, or null. */
export function familyFor(idOrType: string): ModuleFamily | null {
  const owner = FAMILY_OWNERS.find((f) => f.owns(idOrType))
  return owner ? (MODULE_FAMILIES.find((f) => f.key === owner.key) ?? null) : null
}

/** True for a palette id that belongs to a family (and so is not a tile of its own). */
export function isFamilyOption(id: string): boolean {
  return familyFor(id) !== null
}

/** Every variant of a family, in palette order. */
export function familyOptions(family: ModuleFamily): ModuleOption[] {
  return MODULE_OPTIONS.filter((m) => !m.legacy && family.owns(m.id))
}

/** The families a folder shows, in the family table's own order (the grid's is `RAIL_ORDER`). */
export function familiesIn(folder: ModuleFolder): ModuleFamily[] {
  return MODULE_FAMILIES.filter((f) => f.folder === folder)
}

/* -------------------------------------------------- the grid's tile order */

/**
 * One tile of a folder's grid: a **plain tile** — a palette option that is not a variant
 * of a family, and so is a tile of its own — or a **family tile**, the parent whose
 * variant list folds out under it.
 */
export type FolderTile =
  | { kind: 'option'; anchor: string; option: ModuleOption }
  | { kind: 'family'; anchor: string; family: ModuleFamily }

/**
 * The grid order of each module folder's tiles — **read two at a time by the 2-column grid**
 * (`rail/shared/InlinePanel.tsx` `interleaveRows`), so each folder renders its plain tiles
 * and family tiles in one explicit, curated order with zero duplicates across folders.
 */
const RAIL_ORDER: Record<ModuleFolder, readonly string[]> = {
  structure: [familyAnchor('roof'), familyAnchor('pillar')],
  rail: [
    'psd-end', 'psd-end-cover', familyAnchor('noise-barrier'), 'rail-signal',
    'clock-countdown', 'tunnel-wall-light', 'tunnel-cable-rack', 'tunnel-floor-conduit', 'tunnel-junction-box',
  ],
  access: [familyAnchor('stair'), 'stair-block', 'escalator', 'walkway', 'lift', familyAnchor('exit')],
  partitions: [familyAnchor('fence'), familyAnchor('door'), familyAnchor('glass'), 'curtain-wall'],
  concourse: [familyAnchor('gate'), familyAnchor('tvm'), familyAnchor('vending'), 'atm', familyAnchor('bench'), 'bin'],
  wayfinding: [
    familyAnchor('sign'), familyAnchor('calligraphy'), familyAnchor('linemap'), 'guidepost',
    familyAnchor('tactile'), familyAnchor('floor-mark'), familyAnchor('hanger'),
  ],
  advertising: [familyAnchor('billboard'), familyAnchor('billboard-giant')],
  screens: [familyAnchor('tv'), familyAnchor('monitor'), familyAnchor('clock')],
  utilities: [familyAnchor('light'), 'vent', familyAnchor('ac-unit'), familyAnchor('electrical-cabinet')],
  security: [familyAnchor('cctv'), familyAnchor('extinguisher'), familyAnchor('exit-light'), 'xray-scanner', 'metal-detector', 'desk-screening'],
  shops: [
    familyAnchor('shop-convenience'), familyAnchor('shop-cafe'),
    familyAnchor('shop-clothing'), familyAnchor('shop-food'),
    familyAnchor('checkout'),
  ],
  restroom: [familyAnchor('cubicle'), 'sink', 'urinal', 'mirror'],
  office: ['desk', 'bench-office-1'],
  street: ['road', familyAnchor('sidewalk'), familyAnchor('parking-lot'), 'parking-gate', familyAnchor('traffic-light'), 'street-lamp', familyAnchor('busstop'), familyAnchor('parked-vehicle')],
  landscape: [familyAnchor('lawn'), familyAnchor('tree'), familyAnchor('court'), familyAnchor('building')],
}

const PLAIN_TILE_FOLDER: ReadonlyMap<string, ModuleFolder> = new Map(
  MODULE_FOLDERS.flatMap((folder) =>
    RAIL_ORDER[folder].filter((anchor) => !anchor.startsWith('__')).map((id) => [id, folder] as const),
  ),
)

/** The build-rail folder that owns a palette id or module type. */
export function folderForModule(idOrType: string): ModuleFolder | null {
  if (idOrType === 'bridge' || idOrType === 'track') return 'rail'
  const family = familyFor(idOrType)
  if (family) return family.folder
  return PLAIN_TILE_FOLDER.get(idOrType) ?? null
}

/**
 * Everything a folder's grid draws, in rail order: its plain tiles and one parent tile per
 * family, interleaved the way `RAIL_ORDER` lays them out.
 */
export function folderTiles(folder: ModuleFolder): FolderTile[] {
  const families = familiesIn(folder)
  return RAIL_ORDER[folder].flatMap((anchor): FolderTile[] => {
    const family = families.find((f) => familyAnchor(f.key) === anchor)
    if (family) return [{ kind: 'family', anchor, family }]
    const option = MODULE_OPTIONS.find((m) => m.id === anchor)
    return option && !isFamilyOption(option.id) ? [{ kind: 'option', anchor, option }] : []
  })
}

/**
 * The **plain tiles** of a folder — every tile of the grid that is not a family's parent —
 * in rail order.
 */
export function folderOptions(folder: ModuleFolder): ModuleOption[] {
  return folderTiles(folder).flatMap((t) => (t.kind === 'option' ? [t.option] : []))
}

/**
 * True when the piece being placed owns at least one action tile (旋转, and whatever a
 * family adds beside it). Read by the shared grid, which is what decides whether an
 * action row exists at all.
 */
export function hasModuleActions(moduleType: string): boolean {
  return (
    isRotatableType(moduleType) ||
    supportsModuleAlign(moduleType) ||
    supportsModuleSpanAlign(moduleType) ||
    supportsLinePlacement(moduleType) ||
    moduleType === 'hanger-roof' || moduleType === 'hanger-post' ||
    isSignType(moduleType) ||
    isStairType(moduleType) ||
    isDoorType(moduleType) ||
    isEscalatorType(moduleType) ||
    isWalkwayType(moduleType) ||
    isGateType(moduleType) ||
    moduleType === FOREST_BRUSH_ID
  )
}

/**
 * The tile an action row folds out under: the **family tile** when the piece is one of
 * a family's variants, and the piece's own tile otherwise. The one rule both the grid
 * (which renders the tiles) and the action row (which folds out under one of them)
 * read, so a piece can never anchor to a tile the folder does not draw.
 */
export function actionsAnchorFor(moduleType: string): string {
  const family = familyFor(moduleType)
  return family ? familyAnchor(family.key) : moduleType
}

/**
 * Whether an action row anchored at `anchor` should be **open** right now.
 *
 * `anchor` is a tile in the grid, `pieceAnchor` is what the piece being placed asks for
 * (`actionsAnchorFor`, or null when it has no row to show) and `openFamily` is the
 * variant list the player is looking at, if any.
 *
 * Two tiles can share a grid row — 座椅 sits beside 站名, 指示牌 beside 广告牌 — and a
 * full-width row can only be inserted *after* that pair, so an open action row lands
 * between a family's tile and whatever the other family of the pair folds out next. Left
 * at that, picking a 座椅 variant and then opening 站名's list drew the bench piece's 旋转
 * tile **directly above 站名's variants**, reading as part of 站名 (and rotating a
 * piece the player had stopped looking at). So a row is open only when it is the piece's
 * **and** the piece's own family is the one in focus: while another family's list is
 * open, the piece's row is parked — the row comes back the moment that family is picked
 * from, and it is never ambiguous which tile it belongs to.
 *
 * The rule is here, in the family table, rather than in the grid, so the row and the
 * tiles cannot drift apart and `test/rail-families.test.mjs` can pin it in Node.
 */
export function actionRowOpen(anchor: string, pieceAnchor: string | null, openFamily: ModuleFamilyKey | null): boolean {
  if (pieceAnchor === null || pieceAnchor !== anchor) return false
  if (openFamily === null) return true
  return familyAnchor(openFamily) === anchor
}

/* ------------------------------------------------- the 方块 tool's cut pieces */

/**
 * The three pieces one 方块 click can lay: a **半墙** — the same 1 m course at half a
 * block thick, the wall a facility room's own walls and the panel beside a wide run
 * are made of — and the two ways a cell is sawn on its 45° plane, **三角上** and
 * **三角下**.
 *
 * They are **not palette options**: no tool "places a 半墙" as a piece of its own, the
 * 方块 tool lays one instead of a block, so there is no `MODULE_OPTIONS` row to read
 * one from. The table lives here anyway, beside the families, because it is the same
 * kind of thing — a list of what the rail offers, read by every half that has to agree:
 * the 结构 folder's tiles (`CUT_MODES`), the store that arms the mode
 * (`setCutMode`) and the anchor each piece's action row folds out
 * under (`cutAnchor`).
 *
 * The order is the order the tiles are drawn in. Each piece is armed on its own tile —
 * the row the player clicks — and no key walks the list: **Tab** is the 生成墙壁 ring's.
 */
export type CutMode = 'half' | 'corner' | 'triangle'

export interface CutModeSpec {
  id: CutMode
  /** The tile's label (`Block`'s `label`) and the name the notice uses. */
  label: string
  icon: string
}

export const CUT_MODES: readonly CutModeSpec[] = [
  { id: 'half', label: msg('half_wall'), icon: 'halfwall' },
  { id: 'corner', label: msg('half_wall_corner'), icon: 'halfcorner' },
  { id: 'triangle', label: msg('wedge'), icon: 'triUpper' },
]

/** One cut piece's row, defaulting to 半墙 for an id the table does not carry. */
export function cutSpec(cut: CutMode): CutModeSpec {
  return CUT_MODES.find((c) => c.id === cut) ?? CUT_MODES[0]
}

/**
 * Which cut piece owns the 方块 tool right now, or null for a plain 方块. The store
 * keeps the mode as the two fields the click reads (`halfWall` / `triangles` +
 * `triKind`); this is the one place they are read as the single thing they mean.
 */
export function cutModeOf(halfWall: boolean, triangles: boolean, _triKind?: TriangleKind, halfCorner = false): CutMode | null {
  return halfWall ? (halfCorner ? 'corner' : 'half') : triangles ? 'triangle' : null
}

/**
 * The tile id of one cut piece — what the 工具 folder draws it as, and the **anchor**
 * its action row folds out under, exactly as `familyAnchor` is for a family's parent
 * tile and `actionsAnchorFor` is for a piece's.
 */
export function cutAnchor(cut: CutMode): string {
  return `__cut-${cut}`
}

/**
 * Counter modules built by dragging a rectangle in the zone tool. The ids match
 * `FacilityKind`'s buildable counter values; store/toilet/office are room-purpose
 * paint labels and do not create modules.
 */
export type FacilityBrush = 'ticket' | 'info'

/**
 * The 分区 folder's **无分区** brush: the tile that takes a label off the floor
 * instead of putting one on, so a cell goes back to reading `none` — 无分区 —
 * which is the state an unpainted cell is in (`zoneOf`, `sim/zones.ts`). A zone is
 * a label over that state, and before this brush there was no way back to it: a
 * mis-painted patch could only be painted over with another zone.
 *
 * It is the zone id itself — the brush is *named* for the state it produces, and
 * `isEraseBrush` is what tells the tool and the card that this one brush removes
 * a label rather than writing one (the model refuses to *write* `none`: a reading
 * is not a record).
 */
export type ZoneEraser = 'none'

export type ZoneBrush = Zone | RoomKind | FacilityBrush

/**
 * The brush the 分区 folder opens on, and the one a fresh station is armed with:
 * **非付费区**, the concourse most stations are mostly made of. Never 无分区 —
 * that brush is the eraser (`isEraseBrush`), and a station's first click should
 * paint something.
 */
export const DEFAULT_ZONE_BRUSH: ZoneBrush = 'unpaid'

/**
 * Counter brushes use an icon; `colour` tints their drag preview.
 */
export const FACILITY_OPTIONS: Array<{ id: FacilityBrush; label: string; colour: number; icon: string }> = [
  { id: 'ticket', label: msg('ticket_booth'), colour: 0x42a5c4, icon: 'roomTicket' },
  { id: 'info', label: msg('information_desk'), colour: 0x42a5c4, icon: 'roomInfo' },
]

export function isFacilityBrush(b: ZoneBrush): b is FacilityBrush {
  return b === 'ticket' || b === 'info'
}

/**
 * Is this the 分区 folder's **无分区** brush — the one that **removes** a label
 * rather than setting one? Every reader asks this instead of comparing the id, so
 * the brush, the tile that arms it and the command that runs are one thing named
 * once. `ZoneBrush` is still just zones and rooms: 无分区 is a zone id like any
 * other, and this predicate is what says that arming it means "take the label off".
 */
export function isEraseBrush(b: ZoneBrush): b is ZoneEraser {
  return b === 'none'
}

/** Friendly name for a module type, for the inspector and the bulldoze notice. */
const MODULE_LABELS: Record<string, string> = {
  hanger: msg('hanger'),
  pillar: msg('support_pillar'),
  roof: msg('station_roof'),
  gate: msg('fare_gate'),
  'psd-end': msg('screen_end_door'),
  'psd-end-cover': msg('screen_door_cover'),
  fence: msg('glass_fence'),
  tvm: msg('ticket_machine'),
  vending: msg('vending_machine'),
  bench: msg('bench'),
  shelf: msg('shelf'),
  desk: msg('desk'),
  checkout: msg('checkout'),
  cubicle: msg('toilet_cubicle'),
  sink: msg('sink'),
  urinal: msg('urinal'),
  mirror: msg('mirror'),
  guidepost: msg('wayfinding_post'),
  sidewalk: msg('sidewalk'), lawn: msg('lawn'), tree: msg('tree'),
  road: msg('road'),
  'parked-vehicle': msg('parked_vehicle'),
  'parking-lot': msg('parking_lot'),
  'parking-gate': msg('parking_gate'),
  busstop: msg('bus_stop'),
  bin: msg('bin'),
  extinguisher: msg('extinguisher'),
  'exit-light': msg('exit_light'),
  'ac-unit': msg('air_conditioner'),
  'electrical-cabinet': msg('equipment_cabinet'),
  tactile: msg('tactile_paving'),
  'floor-mark': msg('floor_markings'),
  vent: msg('vent'),
  light: msg('light'),
  clock: msg('clock'),
  cctv: msg('cctv'),
  billboard: msg('billboard'),
  glass: msg('glass_panel'),
  door: msg('door'),
  calligraphy: msg('station_name'),
  linemap: msg('network_map'),
  tv: msg('tv'),
  monitor: msg('monitor'),
  'traffic-light': msg('traffic_light'),
  'street-lamp': msg('street_lamp'),
  'rail-signal': msg('rail_signal'),
  sign: msg('sign'),
  exit: msg('entrances'),
  escalator: msg('escalator'),
  walkway: msg('walkway'),
  stair: msg('stairs'),
  lift: msg('lift'),
  retail: msg('shop'),
  shop: msg('store'),
  booth: msg('ticket_booth'),
  'platform-edge': msg('platform_doors'),
  track: msg('track'),
}

/** Friendly names for a walled room's fit-out, keyed by `shop.cfg.kind`. */
const ROOM_KIND_LABELS: Record<string, string> = {
  store: msg('store'),
  toilet: msg('restroom'),
  office: msg('office'),
}

export function moduleLabel(type: string | Module, roomKind?: string): string {
  if (typeof type !== 'string') {
    if (type.type === 'psd-end' && type.cfg.variant === 'cover') return msg('screen_door_cover')
    if (type.type === 'tvm') return moduleLabel(ticketMachinePaletteId(type.cfg.variant))
    if (type.type === 'vending') return vendingSpec(type.cfg.variant).label
    if (type.type === 'tunnel-fixture') return moduleLabel(`tunnel-${type.cfg.variant}`)
    if (type.type === 'clock' && type.cfg?.variant === 'countdown') return msg('countdown_clock')
    if (type.type === 'light' && type.cfg.variant === 'wall') return msg('wall_lamp')
    if (type.type === 'light' && type.cfg.variant === 'spot') return msg('wall_spot')
    if (type.type === 'exit-light') return MODULE_OPTIONS.find((m) => m.id === exitLightMountPaletteId(exitLightMountOf(type.cfg)))?.label ?? msg('exit_light')
    if (type.type === 'traffic-light') return MODULE_OPTIONS.find((m) => m.id === trafficLightPaletteId(type.cfg?.variant))?.label ?? msg('traffic_light')
    if (type.type === 'sidewalk') return sidewalkSpec(type.cfg.variant).label
    if (type.type === 'lawn') return lawnSpec(type.cfg.variant).label
    if (type.type === 'parking-lot') return parkingArrangementSpec(type.cfg.arrangement).label
    if (type.type === 'parking-gate') return msg('parking_gate')
    if (type.type === 'shelf') return shelfSpec(type.cfg.variant).label
    if (type.type === 'checkout') return counterSpec(type.cfg.variant).label
    if (type.type === 'desk' && type.cfg.variant === 'screening') return msg('desk_screening')
    if (type.type === 'fence') return type.cfg.variant === 'sound-barrier' ? msg('full_height_noise_barrier') : type.cfg.variant === 'sound-barrier-half' ? msg('half_height_noise_barrier') : type.cfg.variant === 'bridge-railing' ? msg('railing') : type.cfg.variant === 'gate' ? msg('door') : type.cfg.variant === 'steel-blue' ? msg('blue_steel_fence') : type.cfg.variant === 'road-hoop' ? msg('road_hoop_fence') : type.cfg.variant === 'street-picket' ? msg('street_picket_fence') : type.cfg.variant === 'iron' ? msg('iron_fence') : msg('glass_fence')
    return moduleLabel(type.type, type.type === 'shop' || type.type === 'booth' ? type.cfg.kind : undefined)
  }
  if (type === 'shop') return ROOM_KIND_LABELS[roomKind ?? 'store'] ?? MODULE_LABELS.shop
  if (type === 'booth' && roomKind === 'info') return msg('information_desk')
  if (type.startsWith('cctv-')) return MODULE_OPTIONS.find((m) => m.id === type)?.label ?? MODULE_LABELS.cctv
  if (type.startsWith('monitor-')) return MODULE_OPTIONS.find((m) => m.id === type)?.label ?? MODULE_LABELS.monitor
  return MODULE_LABELS[type] ?? MODULE_OPTIONS.find((m) => m.id === type || m.type === type)?.label ?? type
}

/**
 * Everything a hover ghost is drawn from: the piece being placed, its rotation,
 * and every Tab cycle — the stair and roof widths, the **run length** a 扶梯 or a
 * 楼梯 (turning shapes included) is built at, the escalator direction, the 闸机's lane
 * or fence, and the 方块 tool's cut modes (**半墙** / **三角上** / **三角下**) with the
 * wall-face cycle they share. The viewport subscribes to this one key, so anything
 * that changes what a ghost looks like rebuilds it under the pointer at once
 * instead of waiting for the next pointer move; a new Tab cycle only has to join
 * this list, in one place, to be redrawn live. (It is what keeps a cut piece
 * honest too: R turns a 半墙 to another half of the tile, or a 三角 to another
 * corner, without moving the pending cells at all, so nothing else would redraw
 * it.)
 */
export function placementPreviewKey(
  s: Pick<
    AppState,
    'roadWidth' | 'roadDirection' | 'roadAutoFixtures' | 'roadRoadside' | 'parkingLines' | 'parkingVehicleDensity' | 'parkingGateWidth' | 'parkingGateOpen' | 'railLineId' | 'railCatenaryStyle' | 'trackBed' | 'counterLength' | 'hangerLength' | 'exitWidth' | 'curtainWidth' | 'curtainHeight' | 'mirrorWidth' | 'mirrorHeight' | 'psdEndHeight' | 'guideExitId' | 'bridgeLength' | 'bridgeRailing' | 'bridgeCatenaryStyle' | 'bridgeStopper' | 'moduleType' | 'moduleRot' | 'moduleAlign' | 'moduleSpanAlign' | 'forestDensity' | 'calligraphyAxis' | 'calligraphyEnglish' | 'calligraphyColour' | 'lightPosition' | 'stairWidth' | 'stairLift' | 'stairBlockHeight' | 'pillarLength' | 'roofWidth' | 'roofPlateSnap' | 'escalatorDir' | 'escalatorWidth' | 'balustradeStyle' | 'rampLength' | 'escalatorSpan' | 'doubleRampLength' | 'tripleRampLength' | 'liftInterval' | 'liftSize' | 'walkwayLength' | 'liftStyle' | 'gateDoor' | 'gateDir' | 'exitLightArrow' | 'tactileColour' | 'sidewalkFlat' | 'doorWide' | 'doorHeight' | 'suspendedCeiling' | 'halfWall' | 'halfCorner' | 'halfWallAlign' | 'triangles' | 'triKind' | 'wallSnapCycle'
  >,
): string {
  return `${s.roadWidth}|${s.roadDirection}|${s.roadAutoFixtures}|${s.roadRoadside}|${s.parkingLines}|${s.parkingVehicleDensity}|${s.parkingGateWidth}|${s.parkingGateOpen}|${s.railLineId}|${s.railCatenaryStyle}|${s.trackBed}|${s.counterLength}|${s.hangerLength}|${s.exitWidth}|${s.curtainWidth}|${s.curtainHeight}|${s.mirrorWidth}|${s.mirrorHeight}|${s.psdEndHeight}|${s.guideExitId ?? ''}|${s.bridgeLength}|${s.bridgeRailing}|${s.bridgeCatenaryStyle}|${s.bridgeStopper}|${s.moduleType}|${s.moduleRot}|${s.moduleAlign}|${s.moduleSpanAlign}|${s.forestDensity}|${s.calligraphyAxis}|${s.calligraphyEnglish}|${s.calligraphyColour ?? ''}|${s.lightPosition}|${s.stairWidth}|${s.stairLift}|${s.stairBlockHeight}|${s.pillarLength}|${s.roofWidth}|${s.roofPlateSnap}|${s.escalatorDir}|${s.escalatorWidth}|${s.balustradeStyle}|${s.rampLength}|${s.escalatorSpan}|${s.doubleRampLength}|${s.tripleRampLength}|${s.liftInterval}|${s.liftSize}|${s.walkwayLength}|${s.liftStyle}|${s.gateDoor}|${s.gateDir ?? 'both'}|${s.exitLightArrow ?? 'left'}|${s.tactileColour}|${s.sidewalkFlat}|${s.doorWide}|${s.doorHeight}|${s.suspendedCeiling}|${s.halfWall}|${s.halfCorner}|${s.halfWallAlign}|${s.triangles}|${s.triKind}|${s.wallSnapCycle}`
}
import { tunnelFixtureVariant } from '../../sim/tunnel.ts'
