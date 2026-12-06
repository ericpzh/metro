import type { Group, Material } from 'three'
import { boothScreenPositions } from '../../../sim/booths.ts'
import { omitModelDetail } from '../../modelDetail.ts'
import { plate, slab, type ModelMaterials } from '../PieceBuilder.ts'

/** Surface-mounted manifestation strip and printed window notice. */
export function boothGlassDecals(
  g: Group, mats: ModelMaterials, x: number, y: number, floor: number, width: number, bay: number,
): void {
  const decal = (mat: Material, dx: number, z: number, w: number, h: number, name: string, layer = 0): void => {
    const mesh = plate(g, mat, w, h, x + dx, y - layer * 0.001, floor + z, 0)
    mesh.name = name
    omitModelDetail(mesh)
  }
  decal(mats.white, 0, 1.54, width - 0.05, 0.037, 'booth-glass-safety-stripe')
  const noticeWidth = Math.min(0.26, width * 0.4)
  const noticeX = width * (bay % 2 ? 0.29 : -0.29)
  decal(mats.white, noticeX, 1.77, noticeWidth, 0.23, 'booth-window-notice')
  decal(mats.blue, noticeX, 1.852, noticeWidth - 0.004, 0.06, 'booth-notice-header', 1)
  for (const z of [1.793, 1.769, 1.745]) {
    decal(mats.darkSteel, noticeX + noticeWidth * 0.14, z, noticeWidth * 0.58, 0.008, 'booth-notice-print', 1)
  }
  decal(mats.blue, noticeX - noticeWidth * 0.32, 1.769, noticeWidth * 0.16, 0.058, 'booth-notice-icon', 1)
}

/** Staff-facing desktops and distinct equipment at each public counter. */
export function boothCounterFittings(
  g: Group, mats: ModelMaterials, info: boolean, x0: number, y0: number, floor: number,
  w: number, h: number, depth: number, top: number, staffEntry: number,
): void {
  const detail = (name: string, mat: Material, x: number, y: number, z: number, sx: number, sy: number, height: number): void => {
    const mesh = slab(g, mat, x, y, floor + z, sx, sy, height)
    mesh.name = name
    omitModelDetail(mesh)
  }
  const { y: screenY, xs: screenXs } = boothScreenPositions(info, w, h, x0, x0 + w, y0)
  for (const x of screenXs) {
    detail('booth-monitor-foot', mats.black, x, screenY, top + 0.0175, 0.28, 0.18, 0.035)
    detail('booth-monitor-neck', mats.darkSteel, x, screenY, top + 0.1, 0.036, 0.04, 0.15)
    detail('booth-monitor', mats.black, x, screenY, top + 0.23, 0.34, 0.045, 0.23)
    const screen = plate(g, mats.desktopScreen, 0.30, 0.19, x, screenY + 0.024, floor + top + 0.23, Math.PI)
    screen.name = 'booth-staff-screen'
    omitModelDetail(screen)
    detail('booth-monitor-rear-panel', mats.darkSteel, x, screenY - 0.024, top + 0.195, 0.18, 0.01, 0.095)
    if (!staffEntry) continue

    // Staff-height worktop joins the counter from inside and leaves knee room below.
    const shelfY = y0 + depth + 0.16
    detail('booth-worktop', mats.white, x + 0.04, shelfY, 0.74, 0.58, 0.32, 0.045)
    for (const dx of [-0.17, 0.25]) {
      detail('booth-worktop-bracket', mats.darkSteel, x + dx, shelfY - 0.08, 0.68, 0.04, 0.16, 0.075)
    }
    const inputY = shelfY + 0.025
    detail('booth-keyboard', mats.rubber, x - 0.04, inputY, 0.773, 0.32, 0.123, 0.021)
    for (const dy of [-0.039, -0.013, 0.013, 0.039]) {
      detail('booth-keyboard-keys', mats.darkSteel, x - 0.04, inputY + dy, 0.786, 0.28, 0.012, 0.005)
    }
    detail('booth-mouse-mat', mats.darkSteel, x + 0.19, inputY, 0.766, 0.12, 0.14, 0.007)
    detail('booth-mouse', mats.rubber, x + 0.19, inputY - 0.01, 0.783, 0.046, 0.069, 0.028)
  }
  if (!staffEntry) return

  // Low stainless/painted panels, with a coloured reveal across the concourse side.
  detail('booth-counter-reveal', info ? mats.blue : mats.darkSteel, x0 + w / 2, y0 + 0.011, 0.68, w - 2 * depth, 0.012, 0.032)
  const panels = Math.ceil(w - 2 * depth)
  for (let panel = 1; panel < panels; panel++) {
    detail('booth-cladding-joint', mats.darkSteel, x0 + depth + (w - 2 * depth) * panel / panels, y0 + 0.012, 0.375, 0.006, 0.008, 0.49)
  }

  const wing = w / 2 - depth - staffEntry / 2
  const cabinetWidth = Math.min(0.66, wing - 0.08)
  const rearY = y0 + h - depth
  const left = x0 + depth + wing / 2
  const right = x0 + w - depth - wing / 2
  for (const x of [left, right]) {
    detail('booth-cabinet-reveal', mats.darkSteel, x, rearY - 0.003, 0.5, cabinetWidth + 0.02, 0.012, 0.68)
    detail('booth-cabinet-door', info ? mats.white : mats.binSteel, x, rearY - 0.012, 0.5, cabinetWidth, 0.012, 0.655)
    detail('booth-cabinet-pull', mats.steel, x, rearY - 0.031, 0.743, 0.13, 0.028, 0.019)
  }
  const trayY = y0 + h - depth * 0.55
  detail('booth-forms-tray', mats.darkSteel, left, trayY, top + 0.021, 0.25, 0.32, 0.042)
  detail('booth-paper-stack', mats.white, left, trayY - 0.014, top + 0.046, 0.207, 0.258, 0.014)
  for (const dy of [-0.06, -0.025, 0.02]) {
    detail('booth-form-print', mats.steel, left, trayY + dy, top + 0.054, 0.165, 0.008, 0.002)
  }
  detail('booth-radio-dock', mats.darkSteel, right, trayY, top + 0.025, 0.116, 0.092, 0.05)
  detail('booth-radio', mats.rubber, right, trayY + 0.008, top + 0.12, 0.072, 0.055, 0.16)
  detail('booth-radio-antenna', mats.rubber, right + 0.021, trayY + 0.013, top + 0.238, 0.011, 0.011, 0.085)

  if (info) {
    const x = x0 + w - 0.34
    detail('booth-visitor-display-foot', mats.rubber, x, y0 + 0.23, top + 0.018, 0.36, 0.24, 0.036)
    detail('booth-visitor-display-housing', mats.darkSteel, x, y0 + 0.21, top + 0.184, 0.42, 0.095, 0.30)
    const display = plate(g, mats.screen, 0.375, 0.252, x, y0 + 0.161, floor + top + 0.184, 0)
    display.name = 'booth-visitor-display'
    omitModelDetail(display)
    detail('booth-leaflet-holder', mats.steel, x - 0.32, y0 + 0.39, top + 0.025, 0.18, 0.19, 0.05)
    detail('booth-leaflets', mats.white, x - 0.32, y0 + 0.39, top + 0.054, 0.15, 0.15, 0.012)
  } else {
    const x = x0 + w / 2
    const cardX = screenXs[0]! + 0.29
    detail('booth-card-terminal', mats.rubber, cardX, y0 + 0.16, top + 0.047, 0.19, 0.17, 0.094)
    detail('booth-card-terminal-display', mats.blue, cardX, y0 + 0.141, top + 0.095, 0.14, 0.076, 0.004)
    for (const dx of [-0.04, 0, 0.04]) {
      detail('booth-card-terminal-key', mats.white, cardX + dx, y0 + 0.21, top + 0.096, 0.025, 0.017, 0.005)
    }
    detail('booth-receipt-printer', mats.black, x, y0 + 0.419, top + 0.059, 0.24, 0.20, 0.118)
    detail('booth-printer-slot', mats.darkSteel, x, y0 + 0.401, top + 0.119, 0.17, 0.028, 0.004)
    detail('booth-receipt', mats.white, x, y0 + 0.368, top + 0.123, 0.125, 0.079, 0.005)
  }
}
