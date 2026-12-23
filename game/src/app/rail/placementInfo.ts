import { msg } from '../../sim/i18n.ts'
import { isCeilingHung } from '../../sim/placement.ts'
import { FACILITY_OPTIONS, MODULE_OPTIONS, familyFor, isDoorType, isDualSurfaceType, isWallMountedType, type ModuleOption } from '../store/catalog.ts'
import { PLATFORM_TILE, TUNNEL_TILE } from './helpers.ts'

export type PlacementSurface = 'ground' | 'wall' | 'ceiling'

export interface TilePlacementInfo {
  group?: string
  title: string
  surfaces: readonly PlacementSurface[]
  snap?: string
}

const OPTION_BY_ID: ReadonlyMap<string, ModuleOption> = new Map(
  MODULE_OPTIONS.map((option) => [option.id, option]),
)

const FACILITY_BY_ID: ReadonlyMap<string, { id: string; label: string }> = new Map(
  FACILITY_OPTIONS.map((option) => [option.id, option]),
)

function isHeadHouseExit(id: string): boolean {
  return id === 'exit' || id.startsWith('exit-covered-') || id.startsWith('exit-uncovered-')
}

function snapDescriptionForId(id: string): string | undefined {
  if (id === 'sign-bracket') return msg('snap_side_sign')
  if (id === 'sign-wall') return msg('snap_booths')
  if (isDoorType(id)) return msg('snap_curtain_wall')
  if (id === 'curtain-wall') return msg('snap_curtain_and_doors')
  if (id === 'psd-end') return msg('snap_psd_end')
  if (id === 'psd-end-cover') return msg('snap_psd_cover')
  if (id === 'floor-mark-boarding') return msg('snap_psd_openings')
  if (id === 'floor-mark-waiting') return msg('snap_boarding_mark')
  if (id === 'tactile-warning' || id === 'tactile-warning-strip') return msg('snap_tactile')
  if (id === 'stair-straight' || id === 'escalator') return msg('snap_exit_bays')
  if (isHeadHouseExit(id)) return msg('snap_ramps')
  if (id === 'lift') return msg('snap_lift_shaft')
  if (id === TUNNEL_TILE || id === 'bridge') return msg('snap_track_end')
  return undefined
}

function placementSurfacesForId(id: string): readonly PlacementSurface[] {
  if (isDualSurfaceType(id)) return ['ground', 'wall']
  if (isWallMountedType(id)) return ['wall']
  if (isCeilingHung({ type: id })) return ['ceiling']
  return ['ground']
}

export function placementSurfaceLabel(surface: PlacementSurface): string {
  return surface === 'wall' ? msg('surface_wall') : surface === 'ceiling' ? msg('surface_ceiling') : msg('surface_ground')
}

/**
 * Hover metadata for concrete placeable tiles (every variant tile and every
 * top-level placeable item that has no variant family). Returns null for
 * family parent tiles, editing tools, finishes, zones, and cut modes.
 */
export function placementInfoForTile(tileId: string): TilePlacementInfo | null {
  if (tileId === PLATFORM_TILE) {
    return { title: msg('platform'), surfaces: ['ground'] }
  }
  if (tileId === TUNNEL_TILE) {
    return { title: msg('tunnel'), surfaces: ['ground'], snap: msg('snap_track_end') }
  }
  const facility = FACILITY_BY_ID.get(tileId)
  if (facility) {
    return { title: facility.label, surfaces: ['ground'] }
  }
  const option = OPTION_BY_ID.get(tileId)
  if (!option) return null
  const family = familyFor(option.id)
  const title = family?.tileLabel ? family.tileLabel(option) : option.label
  const group = family && title !== family.label ? family.label : undefined
  const snap = snapDescriptionForId(option.id)
  return {
    ...(group ? { group } : {}),
    title,
    surfaces: placementSurfacesForId(option.id),
    ...(snap ? { snap } : {}),
  }
}
