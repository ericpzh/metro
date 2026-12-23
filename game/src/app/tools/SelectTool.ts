import { msg } from '../../sim/i18n.ts'
// The 选择 tool: click to inspect, right-click to bulldoze. Moved verbatim from
// app/Viewport.tsx (GAME-SPEC §9.5). Hover is just the cursor — the inspector's
// selection box is drawn by the viewport effect, not by this tool.
//
// A click that lands on a passenger selects **the person**, not the floor they are
// standing on: the crowd is drawn over the station, so the body the player aimed at
// is what they mean. The selection then names that agent, and the viewport asks the
// worker for its remaining walk, which the scene paints on the floor (see
// `store/slices/SimSlice.ts` `selectSimAgent` and `render/routeLine.ts`).

import { cellKey } from '../../build/model.ts'
import { railModuleAt } from '../../build/rail.ts'
import { facesCellTop, moduleTarget } from './moduleTarget.ts'
import { moduleLabel, useStore } from '../store.ts'
import { ToolController } from './ToolController.ts'
import type { PointerInfo } from './ToolContext.ts'

/** The label the 信息 card prints for a picked passenger. */
function agentLabel(id: number): string {
  return msg('passenger_value', id)
}

export class SelectTool extends ToolController {
  readonly tool = 'select' as const

  onDown(info: PointerInfo): void {
    const scene = this.ctx.scene()
    if (!scene) return
    scene.setHoverHighlight?.(null)
    const hit = info.hit
    const st = useStore.getState()
    // Right-click bulldozes the equipment under the pointer.
    if (info.button === 2) {
      const roadFixture = this.pickRoadFixtureAt(info)
      if (roadFixture && (scene.isModuleVisible?.(roadFixture.roadId) ?? true)) {
        this.removeRoadFixtureHit(roadFixture)
        return
      }
      const pickedId = this.pickModuleAt(info)
      const picked = pickedId ? st.station.modules.find((m) => m.id === pickedId) : undefined
      if (picked) this.removePlacedModule(picked)
      else if (hit) this.bulldoze(hit.cell, hit.place, this.facing(), hit.solid ? hit.normal : undefined)
      return
    }
    // A passenger under the pointer wins over the floor and the fixtures on it:
    // the crowd is what the player is looking at when they aim at one. The pick
    // lands on the drawn bodies alone, so a click on open floor still selects the
    // cell it hit.
    const person = scene.pickPerson(info.clientX, info.clientY)
    if (person !== null) {
      st.select(typeof person === 'number'
        ? { kind: 'agent', key: String(person), label: agentLabel(person) }
        : { kind: 'staff', key: person.id, label: msg(`staff_role_${person.role}`), role: person.role, moving: person.moving })
      scene.setGhost([], 'add')
      scene.setCursor(null)
      // A hover ghost on a wall/ceiling piece must not outlive the click: the blue
      // selection box (`setSelection`) is the highlight from here on.
      scene.setModulePreview(null)
      return
    }
    if (!hit) return
    // A rail's bed is dug, so the ray lands on the block below or the work
    // plane; look for the track module at both the hit and the cell above,
    // unless the ray hit the underside/side of an occluding solid block.
    const rail = facesCellTop(hit)
      ? this.visibleModule(
          railModuleAt(st.station, hit.cell[0], hit.cell[1], hit.cell[2]) ??
          railModuleAt(st.station, hit.place[0], hit.place[1], hit.place[2]),
        )
      : undefined
    // The drawn mesh wins: a large exit is drawn far past its collision box,
    // so the visible model is what a click should select.
    const pickedId = this.pickModuleAt(info)
    const picked = pickedId ? st.station.modules.find((m) => m.id === pickedId) : undefined
    const mod = picked ?? rail ?? this.visibleModule(hit.solid ? moduleTarget(st.station.modules, null, hit.cell, undefined, st.station.levelBase, st.station.storeyHeight, hit.normal) : undefined)
    const label = mod ? moduleLabel(mod) : ''
    st.select(mod ? { kind: 'module', key: mod.id, label } : { kind: 'cell', key: cellKey(...hit.cell), label: `(${hit.cell.join(', ')})` })
    scene.setGhost([], 'add')
    // A hover ghost on a wall/ceiling piece must not outlive the click: the blue
    // selection box (`setSelection`) is the highlight from here on.
    scene.setModulePreview(null)
  }

  onMove(info: PointerInfo): void {
    const scene = this.ctx.scene()
    const hit = info.hit
    if (!scene) return
    if (!hit) {
      scene.setHoverHighlight?.(null)
      scene.setModulePreview(null)
      scene.setCursor(null)
      return
    }
    // A wall panel or a hung fitting lives on its surface, not on the floor
    // below it: hovering the drawn model highlights the piece itself (the same
    // translucent ghost the build tool shows) and no floor cell is ringed.
    const roadFixture = this.pickRoadFixtureAt(info)
    if (roadFixture && (scene.isModuleVisible?.(roadFixture.roadId) ?? true)) {
      scene.setHoverHighlight?.(null)
      scene.setModulePreview(roadFixture.module, false, 0x168cff)
      scene.setCursor(null)
      return
    }
    const pickedId = this.pickModuleAt(info)
    if (pickedId) {
      const picked = useStore.getState().station.modules.find((m) => m.id === pickedId)
      scene.setHoverHighlight?.(null)
      scene.setModulePreview(picked ?? null, false, 0x168cff)
      scene.setCursor(null)
      return
    }
    scene.setHoverHighlight?.(null)
    scene.setModulePreview(null)
    // Selection targets the hit block, whereas `place` is the adjacent cell
    // used when placing something against its surface.
    scene.setCursor(hit.cell, true)
  }

  // Selection commits on press; the release owns nothing.
  onUp(_info: PointerInfo): void {}
}
