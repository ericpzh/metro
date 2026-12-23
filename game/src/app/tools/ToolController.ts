import { msg } from '../../sim/i18n.ts'
// The pointer-tool base class (plan.md Lane C, R4 + R5): one subclass per tool,
// one file per subclass. The base owns the event shape (`onDown`/`onMove`/`onUp`
// plus the `refreshHover` ghost hook the R/Tab effects call) and the two
// teardown helpers every right-click shares. Ghost/preview builders stay in the
// subclasses — a 围栏 run preview must never be edited alongside a fare-zone
// patch. Zero behaviour change: bodies moved verbatim from app/Viewport.tsx.

import { removeFacility, removeModule, removeRoadFixture } from '../../build/model.ts'
import type { RoadFixtureHit } from '../../render/scene/systems/CameraSystem.ts'
import { railModuleAt } from '../../build/rail.ts'
import { moduleTarget } from './moduleTarget.ts'
import type { Module } from '../../sim/types.ts'
import { moduleLabel, useStore, type Tool } from '../store.ts'
import { MultiPlaceDrag, multiPlaceFor } from './geometry/multiPlaceDrag.ts'
import type { PointerInfo, ToolContext } from './ToolContext.ts'
import { clearToolPreview } from './clearPreview.ts'

export abstract class ToolController {
  protected ctx: ToolContext
  /** Shared by every controller on this context; see `multiPlaceDrag.ts`. */
  protected readonly multiPlace: MultiPlaceDrag

  constructor(ctx: ToolContext) {
    this.ctx = ctx
    this.multiPlace = multiPlaceFor(ctx)
  }

  /** Cancel a pending stable preview or refusal when this drag loses the pointer. */
  cancelPreview(): void {
    this.multiPlace.cancelPreview()
  }

  /** The viewport already coalesced this move; avoid a second animation-frame wait. */
  flushFramePreview(): void { this.multiPlace.flushFramePreview() }

  abstract readonly tool: Tool | 'move'
  abstract onDown(info: PointerInfo): void
  abstract onMove(info: PointerInfo): void
  abstract onUp(info: PointerInfo): void

  /**
   * Rebuild the hover ghost from the last hovered tile. Called by the R/Tab
   * effects in `Viewport.tsx` so a ghost redraws under a still pointer. Tools
   * without a settings-driven ghost keep this no-op.
   */
  refreshHover(): void {}

  protected clearHover(): void {
    this.ctx.hover.current = null
    clearToolPreview(this.ctx.scene(), true)
  }

  protected pickModuleAt(info: PointerInfo): string | null {
    return this.ctx.pickModule(info.clientX, info.clientY)
  }

  protected pickRoadFixtureAt(info: PointerInfo): RoadFixtureHit | undefined {
    const scene = this.ctx.scene()
    if (!scene || !('pickModuleHit' in scene)) return undefined
    return scene.pickModuleHit(info.clientX, info.clientY)?.roadFixture
  }

  /** Remove one auto-generated road fixture (street lamp or traffic signal), leaving the road intact. */
  removeRoadFixtureHit(fixture: RoadFixtureHit): void {
    const st = useStore.getState()
    const next = removeRoadFixture(st.station, fixture.roadId, fixture.key)
    if (next === st.station) {
      st.setNotice(msg('nothing_to_remove_here'))
      return
    }
    st.commit(next)
    st.select(null)
    this.ctx.scene()?.setModulePreview(null)
    this.ctx.scene()?.setCollisionHighlight(null)
    st.setNotice(msg('removed_value', moduleLabel(fixture.module)))
  }

  /** Coordinate fallbacks must respect the renderer's current storey slice too. */
  protected visibleModule(mod: Module | undefined): Module | undefined {
    if (!mod) return undefined
    const scene = this.ctx.scene()
    return scene?.isModuleVisible && !scene.isModuleVisible(mod.id) ? undefined : mod
  }

  protected facing(): [number, number] | undefined {
    // The aim is what the camera looks along. A context assembled without a
    // renderer (a tool test) simply has no direction to offer, which only costs
    // the tie-break between the two halves of a back-to-back 电视 pair.
    return this.ctx.facing?.()
  }

  /** Remove one placed module, routing rails and rooms through their own teardown. */
  removePlacedModule(mod: Module): void {
    const st = useStore.getState()
    if (mod.type === 'track') {
      st.removeRail(mod.id)
      st.select(null)
      this.ctx.scene()?.setModulePreview(null)
      this.ctx.scene()?.setCollisionHighlight(null)
      return
    }
    // Facility rooms take their auto walls with them; the floor stays.
    st.commit(
      mod.type === 'shop' || mod.type === 'booth' || mod.type === 'retail'
        ? removeFacility(st.station, mod.id)
        : removeModule(st.station, mod.id),
    )
    st.select(null)
    this.ctx.scene()?.setModulePreview(null)
    this.ctx.scene()?.setCollisionHighlight(null)
    st.setNotice(msg('removed_value', moduleLabel(mod)))
  }

  /**
   * Right-click: remove the equipment standing on a cell, leaving the block.
   *
   * The camera's own look direction is handed to `moduleAt`, because the one cell
   * that can hold two pieces — a back-to-back 电视 pair — is a single object seen
   * from two sides: without the direction the pick would fall back to the document's
   * order, and a right-click would bulldoze whichever of the two happened to be
   * listed first rather than the face under the pointer.
   */
  protected bulldoze(
    cell: [number, number, number],
    place?: [number, number, number],
    facing?: readonly [number, number],
    normal?: readonly [number, number, number],
  ): void {
    const st = useStore.getState()
    // A rail's bed is dug, so the module is found from the hit or the cell above,
    // unless the ray hit the underside/side of an occluding solid block.
    const rail = !normal || normal[2] > 0
      ? this.visibleModule(
          railModuleAt(st.station, cell[0], cell[1], cell[2]) ??
          (place ? railModuleAt(st.station, place[0], place[1], place[2]) : undefined),
        )
      : undefined
    if (rail) {
      this.removePlacedModule(rail)
      return
    }
    const mod = this.visibleModule(moduleTarget(st.station.modules, null, cell, facing, st.station.levelBase, st.station.storeyHeight, normal))
    if (mod) this.removePlacedModule(mod)
    else st.setNotice(msg('nothing_to_remove_here'))
  }
}
