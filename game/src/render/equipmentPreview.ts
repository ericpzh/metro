import * as THREE from 'three'
import { EquipmentBatches } from './equipmentBatches.ts'
import type { GraphicsQuality } from './detailPolicy.ts'

interface DetailPolicy { activeZ: number; hideUI: boolean; graphicsQuality?: GraphicsQuality; detailEnabled?: boolean }

/** Carried and placed equipment use the same prepared batches for the currently
 * loaded model detail tier. Previews own only their batches; the source root
 * owns the single-tier preview geometry. */
export class EquipmentPreview {
  readonly batches = new EquipmentBatches()
  private revision = 0
  private readonly source: THREE.Group

  constructor(source: THREE.Group) { this.source = source }

  sync(): void {
    this.source.updateMatrixWorld(true)
    this.batches.sync(this.source, String(++this.revision))
    this.batches.root.visible = this.source.visible
  }

  update(policy: DetailPolicy, camera: THREE.Camera, viewportHeight: number, equipmentDetailEnabled = true): void {
    const { batches } = this
    batches.activeZ = policy.activeZ; batches.hideUI = policy.hideUI
    batches.graphicsQuality = policy.graphicsQuality ?? 'high'
    batches.detailEnabled = policy.detailEnabled !== false
    batches.equipmentDetailEnabled = equipmentDetailEnabled
    batches.root.updateMatrixWorld(true)
    batches.updateDetail(camera, viewportHeight)
  }

  clear(): void {
    this.batches.clear()
    this.batches.root.visible = false
  }

  dispose(): void { this.clear(); this.batches.root.removeFromParent() }
}
