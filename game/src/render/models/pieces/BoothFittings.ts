import { Group, type Material } from 'three'
import { boothWorkstations } from '../../../sim/booths.ts'
import { isHighDetail, isLowDetail } from '../tierGeometry.ts'
import { applyDesktopScreenTile } from '../desktopScreen.ts'
import { plate, slab, type ModelMaterials } from '../PieceBuilder.ts'

/** Surface-mounted manifestation strip and printed window notice. */
export function boothGlassDecals(
  g: Group, mats: ModelMaterials, x: number, y: number, floor: number, width: number, bay: number,
): void {
  if (isLowDetail()) return
  const high = isHighDetail()
  const decal = (mat: Material, dx: number, z: number, w: number, h: number, name: string, layer = 0): void => {
    const mesh = plate(g, mat, w, h, x + dx, y - layer * 0.001, floor + z, 0)
    mesh.name = name
  }
  decal(mats.white, 0, 1.54, width - 0.05, 0.037, 'booth-glass-safety-stripe')
  const noticeWidth = Math.min(0.26, width * 0.4)
  const noticeX = width * (bay % 2 ? 0.29 : -0.29)
  decal(mats.white, noticeX, 1.77, noticeWidth, 0.23, 'booth-window-notice')
  decal(mats.blue, noticeX, 1.852, noticeWidth - 0.004, 0.06, 'booth-notice-header', 1)
  if (!high) return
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
  if (isLowDetail()) return
  const high = isHighDetail()
  const place = (parent: Group, elevation: number) => (name: string, mat: Material, x: number, y: number, z: number, sx: number, sy: number, height: number): void => {
    const mesh = slab(parent, mat, x, y, elevation + z, sx, sy, height)
    mesh.name = name
  }
  const detail = place(g, floor)
  const desks = boothWorkstations(info, w, h)
  for (const desk of desks) {
    const staffDesk = new Group()
    staffDesk.position.set(x0 + w / 2 + desk.x, y0 + h / 2 + desk.y, floor)
    staffDesk.rotation.z = desk.turn * Math.PI / 2
    staffDesk.name = 'booth-staff-desk'
    g.add(staffDesk)
    const detail = place(staffDesk, 0)
    const x = 0, screenY = desk.screenDepth
    const casing = desk.turn ? mats.rubber : mats.black
    detail('booth-monitor-foot', casing, x, screenY, top + 0.0175, 0.28, 0.18, 0.035)
    detail('booth-monitor-neck', mats.darkSteel, x, screenY, top + 0.1, 0.036, 0.04, 0.15)
    detail('booth-monitor', casing, x, screenY, top + 0.23, 0.34, 0.045, 0.23)
    const screen = applyDesktopScreenTile(
      plate(staffDesk, mats.desktopScreen, 0.30, 0.19, x, screenY + 0.024, top + 0.23, Math.PI),
      0,
    )
    screen.name = 'booth-staff-screen'
    if (high) detail('booth-monitor-rear-panel', mats.darkSteel, x, screenY - 0.024, top + 0.195, 0.18, 0.01, 0.095)
    if (!staffEntry) continue

    // Staff-height worktop joins the counter from inside and leaves knee room below.
    const shelfY = depth + 0.16
    detail('booth-worktop', mats.boothWorktop, x + 0.04, shelfY, 0.74, 0.58, 0.32, 0.045)
    if (high) {
      for (const dx of [-0.17, 0.25]) {
        detail('booth-worktop-bracket', mats.darkSteel, x + dx, shelfY - 0.08, 0.68, 0.04, 0.16, 0.075)
      }
    }
    const inputY = shelfY + 0.025
    detail('booth-keyboard', mats.rubber, x - 0.04, inputY, 0.773, 0.32, 0.123, 0.021)
    if (high) {
      for (const dy of [-0.039, -0.013, 0.013, 0.039]) {
        detail('booth-keyboard-keys', mats.darkSteel, x - 0.04, inputY + dy, 0.786, 0.28, 0.012, 0.005)
      }
      detail('booth-mouse-mat-edging', mats.blue, x + 0.19, inputY, 0.765, 0.13, 0.15, 0.005)
      detail('booth-mouse-mat', mats.darkSteel, x + 0.19, inputY, 0.769, 0.122, 0.142, 0.004)
      detail('booth-mouse', mats.rubber, x + 0.19, inputY - 0.009, 0.782, 0.058, 0.093, 0.022)
      detail('booth-mouse-shell', mats.darkSteel, x + 0.19, inputY - 0.006, 0.796, 0.047, 0.08, 0.012)
      detail('booth-mouse-wheel', mats.steel, x + 0.19, inputY - 0.035, 0.803, 0.008, 0.02, 0.008)
    }
    if (desk.turn === 3) {
      detail('booth-phone-base', mats.darkSteel, -0.44, screenY, top + 0.026, 0.19, 0.19, 0.052)
      detail('booth-phone-handset', mats.rubber, -0.49, screenY, top + 0.065, 0.044, 0.17, 0.03)
      if (high) {
        for (const dy of [-0.045, 0, 0.045]) detail('booth-phone-keypad', mats.white, -0.414, screenY + dy, top + 0.054, 0.052, 0.016, 0.007)
      }
    } else if (desk.turn === 1) {
      detail('booth-document-tray', mats.darkSteel, -0.42, screenY, top + 0.017, 0.24, 0.23, 0.034)
      detail('booth-document-stack', mats.white, -0.42, screenY, top + 0.041, 0.21, 0.19, 0.017)
      if (high) detail('booth-document-tab', mats.blue, -0.47, screenY + 0.067, top + 0.051, 0.08, 0.024, 0.004)
    }
  }
  if (!staffEntry) return

  // A front reveal and joints on the painted shell. Stainless has real butt seams.
  detail('booth-counter-reveal', info ? mats.blue : mats.darkSteel, x0 + w / 2, y0 + 0.011, 0.68, w - 2 * depth, 0.012, 0.032)
  if (high) {
    const panels = Math.ceil(w - 2 * depth)
    for (let panel = 1; info && panel < panels; panel++) {
      detail('booth-cladding-joint', mats.darkSteel, x0 + depth + (w - 2 * depth) * panel / panels, y0 + 0.012, 0.375, 0.006, 0.008, 0.49)
    }
  }

  const clipboardX = x0 + depth * 0.6
  const clipboardY = y0 + h * 0.47
  detail('booth-clipboard', mats.blue, clipboardX, clipboardY, top + 0.006, 0.193, 0.263, 0.012)
  detail('booth-clipboard-paper', mats.white, clipboardX, clipboardY + 0.005, top + 0.013, 0.169, 0.217, 0.004)
  if (high) {
    detail('booth-clipboard-clip', mats.steel, clipboardX, clipboardY + 0.107, top + 0.021, 0.069, 0.028, 0.012)
    for (const dy of [-0.064, -0.04, -0.016]) {
      detail('booth-clipboard-print', mats.darkSteel, clipboardX, clipboardY + dy, top + 0.0155, 0.121, 0.003, 0.001)
    }
    detail('booth-pen', mats.darkSteel, clipboardX + 0.116, clipboardY - 0.03, top + 0.007, 0.012, 0.13, 0.014)
    detail('booth-pen-cap', mats.blue, clipboardX + 0.116, clipboardY + 0.035, top + 0.009, 0.016, 0.038, 0.018)
  }

  const leafletX = x0 + w - depth * 0.57, leafletY = y0 + h * 0.28
  detail('booth-timetable-tray', mats.darkSteel, leafletX, leafletY, top + 0.016, 0.225, 0.285, 0.032)
  detail('booth-timetable-stack', mats.white, leafletX, leafletY, top + 0.037, 0.19, 0.25, 0.012)
  if (high) detail('booth-timetable-header', mats.blue, leafletX, leafletY + 0.067, top + 0.044, 0.172, 0.025, 0.002)

  const wing = w / 2 - depth - staffEntry / 2
  const cabinetWidth = Math.min(0.66, wing - 0.08)
  const rearY = y0 + h - depth
  const left = x0 + depth + wing / 2
  const right = x0 + w - depth - wing / 2
  for (const x of [left, right]) {
    if (high) detail('booth-cabinet-reveal', mats.darkSteel, x, rearY - 0.003, 0.5, cabinetWidth + 0.02, 0.012, 0.68)
    detail('booth-cabinet-door', info ? mats.white : mats.binSteel, x, rearY - 0.012, 0.5, cabinetWidth, 0.012, 0.655)
    if (high) detail('booth-cabinet-pull', mats.steel, x, rearY - 0.031, 0.743, 0.13, 0.028, 0.019)
  }
  const trayY = y0 + h - depth * 0.55
  detail('booth-forms-tray', mats.darkSteel, left, trayY, top + 0.021, 0.25, 0.32, 0.042)
  detail('booth-paper-stack', mats.white, left, trayY - 0.014, top + 0.046, 0.207, 0.258, 0.014)
  if (high) {
    for (const dy of [-0.06, -0.025, 0.02]) {
      detail('booth-form-print', mats.steel, left, trayY + dy, top + 0.054, 0.165, 0.008, 0.002)
    }
  }
  detail('booth-radio-dock', mats.darkSteel, right, trayY, top + 0.025, 0.116, 0.092, 0.05)
  detail('booth-radio', mats.rubber, right, trayY + 0.008, top + 0.12, 0.072, 0.055, 0.16)
  if (high) detail('booth-radio-antenna', mats.rubber, right + 0.021, trayY + 0.013, top + 0.238, 0.011, 0.011, 0.085)

  if (info) {
    const x = x0 + w - 0.34
    detail('booth-visitor-display-foot', mats.rubber, x, y0 + 0.23, top + 0.018, 0.36, 0.24, 0.036)
    detail('booth-visitor-display-housing', mats.darkSteel, x, y0 + 0.21, top + 0.184, 0.42, 0.095, 0.30)
    const display = plate(g, mats.screen, 0.375, 0.252, x, y0 + 0.161, floor + top + 0.184, 0)
    display.name = 'booth-visitor-display'
    if (high) {
      detail('booth-leaflet-holder', mats.steel, x - 0.32, y0 + 0.39, top + 0.025, 0.18, 0.19, 0.05)
      detail('booth-leaflets', mats.white, x - 0.32, y0 + 0.39, top + 0.054, 0.15, 0.15, 0.012)
    }
  } else {
    const x = x0 + w / 2
    const cardX = x + desks[0]!.x + 0.29
    detail('booth-card-terminal', mats.rubber, cardX, y0 + 0.16, top + 0.047, 0.19, 0.17, 0.094)
    detail('booth-card-terminal-display', mats.blue, cardX, y0 + 0.141, top + 0.095, 0.14, 0.076, 0.004)
    if (high) {
      for (const dx of [-0.04, 0, 0.04]) {
        detail('booth-card-terminal-key', mats.white, cardX + dx, y0 + 0.21, top + 0.096, 0.025, 0.017, 0.005)
      }
    }
    detail('booth-receipt-printer', mats.black, x, y0 + 0.419, top + 0.059, 0.24, 0.20, 0.118)
    if (high) {
      detail('booth-printer-slot', mats.darkSteel, x, y0 + 0.401, top + 0.119, 0.17, 0.028, 0.004)
      detail('booth-receipt', mats.white, x, y0 + 0.368, top + 0.123, 0.125, 0.079, 0.005)
    }
  }
}
