import { msg } from '../../sim/i18n.ts'
import { planForestTrees } from '../../sim/forestBrush.ts'
import { equipmentRefusalNotice } from '../../sim/placement.ts'
import type { Module } from '../../sim/types.ts'
import { checkModulePlacements } from '../../build/validation.ts'
import { useStore } from '../store.ts'
import { rectCells } from './geometry/cells.ts'
import { isMoved } from './geometry/pointer.ts'
import { ToolController } from './ToolController.ts'
import type { PointerInfo } from './ToolContext.ts'

let seedCounter = (Date.now() & 0x7fffffff) || 1
function nextForestSeed(): number {
  seedCounter = ((Math.imul(seedCounter, 1664525) + 1013904223) >>> 0) || 1
  return seedCounter
}

let hoverSeed = 0x51a7b3c9

function treesInRect(
  modules: readonly Module[],
  anchor: readonly [number, number, number],
  target: readonly [number, number, number],
): Module[] {
  const z = anchor[2]
  const minX = Math.min(anchor[0], target[0])
  const maxX = Math.max(anchor[0], target[0])
  const minY = Math.min(anchor[1], target[1])
  const maxY = Math.max(anchor[1], target[1])
  const out: Module[] = []
  for (const mod of modules) {
    if (mod.type !== 'tree' || mod.z !== z) continue
    if (mod.x >= minX && mod.x <= maxX && mod.y >= minY && mod.y <= maxY) out.push(mod)
  }
  return out
}

function buildForestCandidates(
  anchor: readonly [number, number, number],
  target: readonly [number, number, number],
  seed: number,
  takenIds?: ReadonlySet<string>,
  startSuffix = 1,
): Module[] {
  const st = useStore.getState()
  const planned = planForestTrees(anchor, target, st.forestDensity, seed)
  const mods: Module[] = []
  let suffix = startSuffix
  for (const item of planned) {
    let id: string
    if (takenIds) {
      while (takenIds.has(`tree-${suffix}`)) suffix++
      id = `tree-${suffix++}`
    } else {
      id = `forest-preview-${item.x}-${item.y}-${item.z}`
    }
    mods.push({
      id,
      type: 'tree',
      x: item.x,
      y: item.y,
      z: item.z,
      rot: item.rot,
      cfg: item.variant === 'ash' ? {} : { variant: item.variant },
    })
  }
  return mods
}

/**
 * Rectangular forest area brush (`tree-forest`): drags a rectangle and fills it
 * with a deterministic-per-drag scatter of varied tree species and variable
 * spacing driven by `forestDensity` (`疏` / `中` / `密`). Right-drag removes
 * existing trees inside the rectangle in one undo frame.
 */
export class ForestTool extends ToolController {
  readonly tool = 'module' as const

  onDown(info: PointerInfo): void {
    const hit = info.hit
    if (!hit || !this.ctx.scene()) return
    info.preventDefault()
    const st = useStore.getState()
    const pickedId = this.pickModuleAt(info)
    const picked = pickedId ? st.station.modules.find((m) => m.id === pickedId) : undefined
    const anchor: [number, number, number] = info.button === 2 && picked?.type === 'tree'
      ? [picked.x, picked.y, picked.z]
      : hit.cell
    const seed = info.button === 2 ? 0 : nextForestSeed()
    hoverSeed = seed || hoverSeed
    this.ctx.drag.current = {
      active: true,
      forest: true,
      forestSeed: seed,
      forestTarget: anchor,
      button: info.button,
      mode: info.button === 2 ? 'remove' : 'add',
      anchor,
      z: anchor[2],
      shift: false,
      sx: info.clientX,
      sy: info.clientY,
      downTime: performance.now(),
    }
    this.draw(anchor, anchor, seed, info.button === 2)
  }

  onMove(info: PointerInfo): void {
    const hit = info.hit
    if (!hit) return
    const drag = this.ctx.drag.current
    const st = useStore.getState()
    const scene = this.ctx.scene()
    if (!scene) return
    if (drag?.forest) {
      const target: [number, number, number] = isMoved(drag, info)
        ? [hit.cell[0], hit.cell[1], drag.z]
        : drag.anchor
      drag.forestTarget = target
      const spanX = Math.abs(target[0] - drag.anchor[0]) + 1
      const spanY = Math.abs(target[1] - drag.anchor[1]) + 1
      const count = spanX * spanY
      const seed = drag.forestSeed ?? 1
      const removing = drag.mode === 'remove'
      const over = !removing && this.multiPlace.check(count)
      const key = [...drag.anchor, ...target, drag.z, st.forestDensity, seed, drag.mode, st.stationEpoch].join(':')
      if (over) {
        scene.setCursor(target, false)
        this.multiPlace.deferRefusal(scene, key, () => {
          if (this.ctx.drag.current !== drag) return
          this.multiPlace.refuse(this.ctx.scene(), rectCells(drag.anchor, target, drag.z, false), target)
        })
      } else if (count > 1) {
        this.multiPlace.setNotice(false)
        scene.setCursor(target, true)
        this.multiPlace.deferPreview(scene, key, () => {
          if (this.ctx.drag.current !== drag) return
          this.draw(drag.anchor, target, seed, removing)
        })
      } else {
        this.multiPlace.setNotice(false)
        this.cancelPreview()
        this.draw(drag.anchor, target, seed, removing)
      }
      this.ctx.showMeasure(info.clientX, info.clientY, `${spanX} × ${spanY} m`)
      return
    }
    const cell: [number, number, number] = hit.cell
    this.ctx.hover.current = { cell, place: hit.place, solid: hit.solid }
    this.draw(cell, cell, hoverSeed, false)
  }

  override refreshHover(): void {
    const drag = this.ctx.drag.current
    if (drag?.forest) {
      this.draw(drag.anchor, drag.forestTarget ?? drag.anchor, drag.forestSeed ?? 1, drag.mode === 'remove')
    } else if (this.ctx.hover.current) {
      this.draw(this.ctx.hover.current.cell, this.ctx.hover.current.cell, hoverSeed, false)
    }
  }

  private draw(
    anchor: readonly [number, number, number],
    target: readonly [number, number, number],
    seed: number,
    removing: boolean,
  ): void {
    const scene = this.ctx.scene()
    if (!scene) return
    const st = useStore.getState()
    scene.setGhost([], 'add')
    scene.setCursor(null)
    if (removing) {
      const trees = treesInRect(st.station.modules, anchor, target)
      scene.setModulePreview(trees.length ? trees : null, true)
      scene.setCollisionHighlight(null)
      return
    }
    const candidates = buildForestCandidates(anchor, target, seed)
    const check = checkModulePlacements(st.station, candidates.map((module) => ({ id: module.id, module, layer: true })))
    const accepted = candidates.filter((module) => !check.refused.has(module.id))
    if (accepted.length > 0) {
      scene.setModulePreview(accepted, false)
      scene.setCollisionHighlight(null)
    } else {
      scene.setModulePreview(candidates.length ? candidates : null, true)
      scene.setCollisionHighlight(check.colliderIds.length ? check.colliderIds : null)
    }
  }

  onUp(info: PointerInfo): void {
    const drag = this.ctx.drag.current
    if (!drag?.forest) return
    this.cancelPreview()
    const target: [number, number, number] = isMoved(drag, info) && info.hit
      ? [info.hit.cell[0], info.hit.cell[1], drag.z]
      : drag.forestTarget ?? drag.anchor
    const spanX = Math.abs(target[0] - drag.anchor[0]) + 1
    const spanY = Math.abs(target[1] - drag.anchor[1]) + 1
    const count = spanX * spanY
    if (drag.mode === 'add' && this.multiPlace.check(count)) {
      this.multiPlace.refuse(this.ctx.scene(), rectCells(drag.anchor, target, drag.z, false), target)
      this.ctx.drag.current = null
      this.ctx.clearMeasure()
      return
    }
    this.multiPlace.setNotice(false)
    const seed = drag.forestSeed ?? 1
    this.ctx.drag.current = null
    this.ctx.clearMeasure()
    const scene = this.ctx.scene()
    scene?.setModulePreview(null)
    scene?.setCollisionHighlight(null)
    scene?.setCursor(null)

    const st = useStore.getState()
    if (drag.mode === 'remove') {
      const victims = treesInRect(st.station.modules, drag.anchor, target)
      if (victims.length === 0) {
        st.setNotice(msg('no_trees_to_remove_here'))
        return
      }
      const victimIds = new Set(victims.map((m) => m.id))
      st.commit({ ...st.station, modules: st.station.modules.filter((m) => !victimIds.has(m.id)) })
      return
    }

    const taken = new Set(st.station.modules.map((m) => m.id))
    const candidates = buildForestCandidates(drag.anchor, target, seed, taken, st.station.modules.length + 1)
    const check = checkModulePlacements(st.station, candidates.map((module) => ({ id: module.id, module, layer: true })))
    const accepted = candidates.filter((module) => !check.refused.has(module.id))
    if (accepted.length > 0) {
      st.commit({ ...st.station, modules: [...st.station.modules, ...accepted] })
      hoverSeed = nextForestSeed()
      return
    }
    const reason = check.refused.values().next().value as Parameters<typeof equipmentRefusalNotice>[0] | undefined
    if (reason) {
      st.setNotice(equipmentRefusalNotice(reason, st.station.modules.filter((m) => check.colliderIds.includes(m.id))))
    } else {
      st.setNotice(msg('cannot_place_forest_here'))
    }
  }
}
