import { signMountSpec } from './sign.ts'
import { msg } from './i18n.ts'
// Steel hanging supports, GAME-SPEC §5.7–5.8. Shared placement/model dimensions.
import { rotateLocal, trackCells } from './track.ts'
import { axisAddress, moduleRot } from './blockAxis.ts'
import { TRUSS_ROOF_BASE, bayUnderside } from './structures.ts'
import { signBoardsOf, signBoardsPanel } from './sign.ts'
import { isWallLight, lightOffset } from './lights.ts'
import { VENT_WIDTH } from './vents.ts'
import type { Cell, Module } from './types.ts'

export type HangerModule = Extract<Module, { type: 'hanger' }>
export const HANGER_LENGTHS = [4, 6, 8] as const
export const HANGER_POST_LENGTHS = [3, 5, 7] as const
export const HANGER_BAR_TOP = 4
export const HANGER_POST_BAR_TOP = 3
export const HANGER_BAR_DEPTH = 0.2
export const HANGER_POST_WIDTH = 0.18
export const DIGITAL_CLOCK_ROD_OFFSET = 0.32
export const DIGITAL_CLOCK_MOUNT_WIDTH = 0.09
// The post meets the rear of the bar, leaving the hanging panels clear of its shaft.
export const HANGER_POST_OFFSET = 0.17
export const HANGER_LENGTH_LABELS = [msg('short'), msg('medium'), msg('long')] as const

/** Map a hanger size setting (3/5/7 or shared short/medium/long 4/6/8) to an odd post-hanger span. */
export function hangerPostLength(width?: number): 3 | 5 | 7 {
  return width === 5 || width === 6 ? 5 : width === 7 || width === 8 ? 7 : 3
}

/** Local X cell index along the bar where a post hanger's single column stands. */
export function hangerPostLocalX(m: Pick<HangerModule, 'w'>): number {
  return Math.max(0, Math.floor((m.w - 1) / 2))
}

export function hangerCells(m: HangerModule): Array<[number, number]> {
  const axis = m.axis ?? 0
  if (axis) {
    const [u, v] = axisAddress(axis, [m.x, m.y, m.z], true)
    return Array.from({ length: m.w }, (_, i) => {
      const [dx, dy] = rotateLocal(m.rot, i, 0)
      const [nx, ny] = axisAddress(axis, [u + dx, v + dy, m.z])
      return [nx, ny]
    })
  }
  return Array.from({ length: m.w }, (_, i) => {
    const [dx, dy] = rotateLocal(m.rot, i, 0)
    return [m.x + dx, m.y + dy]
  })
}

export function hangerPostCells(m: HangerModule): Array<[number, number]> {
  if (m.cfg.mount !== 'post') return []
  const cell = hangerCells(m)[hangerPostLocalX(m)]
  return cell ? [cell] : []
}

function hangerPostOnlyBoxes(m: HangerModule) {
  const rot = moduleRot(m)
  const [postDx, postDy] = rotateLocal(rot, hangerPostLocalX(m), HANGER_POST_OFFSET)
  const px = m.x + 0.5 + (m.railOffset?.[0] ?? 0) + postDx
  const py = m.y + 0.5 + (m.railOffset?.[1] ?? 0) + postDy
  const half = HANGER_POST_WIDTH / 2
  const top = m.z + 1 + HANGER_POST_BAR_TOP
  return [
    { x0: px - half, x1: px + half, y0: py - half, y1: py + half, z0: m.z + 1, z1: top },
    { x0: px - 0.18, x1: px + 0.18, y0: py - 0.18, y1: py + 0.18, z0: m.z + 1, z1: m.z + 1.05 },
  ]
}

export function hangerBoxes(m: HangerModule) {
  const barTop = m.cfg.mount === 'roof' ? HANGER_BAR_TOP : HANGER_POST_BAR_TOP
  const rot = moduleRot(m)
  const [dx, dy] = rotateLocal(rot, (m.w - 1) / 2, 0)
  const cx = m.x + 0.5 + (m.railOffset?.[0] ?? 0) + dx
  const cy = m.y + 0.5 + (m.railOffset?.[1] ?? 0) + dy
  const [ax, ay] = rotateLocal(rot, m.w / 2, 0)
  const [bx, by] = rotateLocal(rot, 0, HANGER_BAR_DEPTH / 2)
  const halfX = Math.abs(ax) + Math.abs(bx)
  const halfY = Math.abs(ay) + Math.abs(by)
  const top = m.z + 1 + barTop
  const boxes = [{ x0: cx - halfX, x1: cx + halfX, y0: cy - halfY, y1: cy + halfY, z0: top - HANGER_BAR_DEPTH, z1: top }]
  if (m.cfg.mount === 'post') boxes.push(...hangerPostOnlyBoxes(m))
  return boxes
}

/**
 * Conflict/collision boxes for a hanger: a roof hanger reserves its overhead bar;
 * a post hanger only measures conflicts on its single post block (post + base),
 * never along the overhanging crossbar.
 */
export function hangerConflictBoxes(m: HangerModule) {
  return m.cfg.mount === 'post' ? hangerPostOnlyBoxes(m) : hangerBoxes(m)
}

/** Nearest actual backing at or above the beam, evaluated independently at each suspension point. */
export function hangerRoofZ(cells: readonly Cell[], modules: readonly Module[], m: HangerModule, x: number, y: number): number | undefined {
  const barTop = m.z + 1 + HANGER_BAR_TOP
  let backing: number | undefined
  for (const cell of cells) if (cell.fill === 'solid' && cell.x === x && cell.y === y && cell.z >= barTop
    && (backing === undefined || cell.z < backing)) backing = cell.z
  for (const roof of modules) {
    if (roof.type !== 'roof' || !trackCells(roof).some(([rx, ry]) => rx === x && ry === y)) continue
    const [, localY] = rotateLocal(-(roof.rot ?? 0), x - roof.x, y - roof.y)
    const z = !roof.cfg.variant
      ? (roof.cfg.plateSnap === 'lower' ? roof.z : roof.cfg.plateSnap === 'upper' ? roof.z + 0.75 : roof.z + 1 + TRUSS_ROOF_BASE)
      : roof.z + 1 + bayUnderside(roof.cfg.variant, roof.d, localY)
    if (z >= barTop && (backing === undefined || z < backing)) backing = z
  }
  return backing
}

export function hangerRoofMissing(cells: readonly Cell[], modules: readonly Module[], m: HangerModule): boolean {
  if (m.cfg.mount === 'post') return false
  const run = hangerCells(m)
  return [run[0]!, run[run.length - 1]!].some(([x, y]) => hangerRoofZ(cells, modules, m, x, y) === undefined)
}

/** Hanging rods must land on the bar centreline, rather than beside the beam. */
export function hangerSupports(hanger: Module, item: Module): boolean {
  if (hanger.type !== 'hanger' || hanger.z !== item.z) return false
  if (item.type === 'light' && isWallLight(item.cfg)) return false
  const isCeilingMonitor = item.type === 'monitor' && item.cfg.mount !== 'wall'
  const isHungSign = item.type === 'sign' && signMountSpec(item.cfg.mount).hung
  if (item.type !== 'tv' && item.type !== 'clock' && item.type !== 'cctv' && !isHungSign
    && item.type !== 'light' && item.type !== 'vent' && !isCeilingMonitor) return false
  if (!hangerCells(hanger).some(([x, y]) => x === item.x && y === item.y)) return false
  if ((hanger.axis ?? 0) !== (item.axis ?? 0)) return false
  // Rotation-symmetric pieces (analogue clock, circular light, square vent) fit in every rotation.
  const centredClock = item.type === 'clock' && item.cfg?.variant !== 'digital' && item.cfg?.variant !== 'countdown'
  const circularLight = item.type === 'light' && item.cfg.variant !== 'rectangular'
  const rotationFree = centredClock || circularLight || item.type === 'vent'
  if (!rotationFree && ((item.rot ?? 0) - (hanger.rot ?? 0)) % 2 !== 0) return false
  const [along] = hanger.axis
    ? rotateLocal(-(hanger.rot ?? 0),
        axisAddress(hanger.axis, [item.x, item.y, item.z], true)[0] - axisAddress(hanger.axis, [hanger.x, hanger.y, hanger.z], true)[0],
        axisAddress(hanger.axis, [item.x, item.y, item.z], true)[1] - axisAddress(hanger.axis, [hanger.x, hanger.y, hanger.z], true)[1])
    : rotateLocal(-(hanger.rot ?? 0), item.x - hanger.x, item.y - hanger.y)
  if (item.type === 'cctv' && item.cfg.variant === 'post') return false
  let alongOff = 0
  if (item.type === 'light' && item.cfg.variant === 'rectangular') {
    const offset = lightOffset(item)
    const [dx, dy] = rotateLocal(-(hanger.rot ?? 0), offset.x, offset.y)
    if (Math.abs(dy) > 0.1 + 1e-9) return false
    alongOff = dx
  }
  const rodHalf = isHungSign ? Math.max(0.22, signBoardsPanel(signBoardsOf(item.cfg)).w / 2 - 0.35) + 0.08
    : item.type === 'tv' ? 0.5
    : item.type === 'cctv' ? 0.18
    : centredClock ? 0.075
    : item.type === 'light' ? (circularLight ? 0.25 : 0.4)
    : item.type === 'vent' ? VENT_WIDTH / 2
    : isCeilingMonitor ? 0.36
    : DIGITAL_CLOCK_ROD_OFFSET + DIGITAL_CLOCK_MOUNT_WIDTH / 2
  return along + 0.5 + alongOff - rodHalf >= -1e-9 && along + 0.5 + alongOff + rodHalf <= hanger.w + 1e-9
}

/** Roof-mounted fittings rise with their bar; the floor post version stays put. */
export function hangerLiftFor(modules: readonly Module[], item: Module): number {
  return modules.some((m) => m.type === 'hanger' && m.cfg.mount === 'roof' && hangerSupports(m, item)) ? 1 : 0
}
