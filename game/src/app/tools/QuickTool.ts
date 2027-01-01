import { nearestSocket } from '../../build/quickSnap.ts'
import { quickPlacement } from '../../build/quickTemplate.ts'
import { useStore } from '../store.ts'
import { ToolController } from './ToolController.ts'
import type { PointerInfo } from './ToolContext.ts'

/** A press on the ghost keeps the point grabbed. Clicking elsewhere centres it there. */
export class QuickTool extends ToolController {
  readonly tool = 'quick'
  private grab: [number,number] | null = null

  onDown(info: PointerInfo) {
    const st = useStore.getState()
    this.grab = null
    if (info.button === 2) {
      st.setTool('select')
      return
    }
    if (!info.hit || info.button !== 0) return
    const [x,y] = info.hit.cell
    const p = quickPlacement(st.station,st.quick,st.activeZ,st.railLineId)
    const dx = x-p.x, dy = y-p.y
    // A wide track pair has an empty median beneath the central move handle.
    this.grab = (Math.hypot(dx,dy)<4 || p.footprint.some(([u,v]) => u === dx && v === dy)) ? [dx,dy] : [0,0]
    this.aim(info)
  }

  private aim(info: PointerInfo) {
    if (!this.grab || !info.hit) return
    const st = useStore.getState()
    const x = info.hit.cell[0]-this.grab[0], y = info.hit.cell[1]-this.grab[1]
    const snap = nearestSocket(st.station,st.activeZ,st.railLineId,st.quick.spec,x,y)?.id
    if (snap!==st.quick.snap || (!snap && (x!==st.quick.x || y!==st.quick.y))) st.patchQuick({x,y,snap})
  }

  onMove(info: PointerInfo) {
    if (info.buttons & 1) this.aim(info)
  }

  onUp(info: PointerInfo) {
    this.aim(info)
    this.grab = null
  }
}
