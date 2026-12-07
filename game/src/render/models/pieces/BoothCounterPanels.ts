import { MeshStandardMaterial, type Group } from 'three'
import { applyCommonStainless } from '../../commonMaterials.ts'
import { ownedMaterial, slab, type ModuleContext } from '../PieceBuilder.ts'
import { brushedPanelTexture, steelPanelBox } from './LiftDetail.ts'

export function boothCounterPanels(ctx: ModuleContext) {
  return [false, true].map(wide => {
    // A preview owns its texture wrapper and leaves the shared painted sheet available.
    const map = brushedPanelTexture(wide, true)?.clone()
    return map
      ? ownedMaterial(ctx, applyCommonStainless(new MeshStandardMaterial({ map }), 'satinSheet', { mode: 'hybrid' }))
      : ctx.mats.steel
  })
}

/** Folded skins with recessed joint backing, running along either plan axis. */
export function cladBoothCounter(
  g: Group, ctx: ModuleContext, panels: ReturnType<typeof boothCounterPanels>,
  x: number, y: number, bottom: number, top: number, length: number, depth: number, alongY = false,
): void {
  const seam = 0.004
  const recess = 0.005
  const height = top - bottom
  const elevation = (bottom + top) / 2
  for (let cursor = 0; cursor < length - 1e-6;) {
    const left = length - cursor
    // Avoid leaving a thin offcut at the end of a run just over two metres long.
    const span = left > 2 && left < 2.25 ? left - 0.5 : Math.min(left, 2)
    const start = cursor + (cursor > 0 ? seam / 2 : 0)
    const end = cursor + span - (left > span ? seam / 2 : 0)
    const offset = (start + end - length) / 2
    const wide = span > 1
    const panel = steelPanelBox(g, panels[Number(wide)]!, x + (alongY ? 0 : offset), y + (alongY ? offset : 0),
      elevation, end - start, depth, height, wide ? 2 : 1, 1)
    panel.name = height < 0.1 ? 'booth-countertop-sheet' : 'booth-cabinet-sheet'
    if (alongY) panel.rotation.z = Math.PI / 2
    if (left > span) {
      const joint = cursor + span - length / 2
      const backingDepth = depth - 2 * recess
      slab(g, ctx.mats.darkSteel, x + (alongY ? 0 : joint), y + (alongY ? joint : 0), elevation,
        alongY ? backingDepth : seam * 2, alongY ? seam * 2 : backingDepth, height - 2 * recess).name = 'booth-counter-panel-backing'
    }
    cursor += span
  }
}

export const BOOTH_PANE_LIFT = 0.022

/** A recessed glazing shoe seats the pane clear of the worktop and hides its bottom edge. */
export function boothGlazingShoe(g: Group, ctx: ModuleContext, x: number, y: number, z: number, span: number, alongY = false): void {
  const shoe = (offset: number, base: number, width: number, height: number) => {
    const mesh = slab(g, ctx.mats.rubber, x + (alongY ? offset : 0), y + (alongY ? 0 : offset), z + base + height / 2,
      alongY ? width : span, alongY ? span : width, height)
    mesh.name = 'booth-glazing-shoe'
  }
  shoe(0, 0.001, 0.045, 0.019)
  for (const offset of [-0.0175, 0.0175]) shoe(offset, 0.02, 0.008, 0.013)
}
