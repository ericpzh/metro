import * as THREE from 'three'
import { isHighDetail, isLowDetail, tierPanelGeometry } from '../tierGeometry.ts'
import { onDisposeModelMaterials, PieceBuilder, applyWallFace, slab } from '../PieceBuilder.ts'
import type { ModelMaterials, ModuleContext } from '../PieceBuilder.ts'
import { MIRROR_FRAME, mirrorSpan } from '../../../sim/mirrors.ts'
import { normRot, rotateLocal } from '../../../sim/track.ts'
import type { Module } from '../../../sim/types.ts'

const mirrorGlassCache = new WeakMap<ModelMaterials, THREE.MeshStandardMaterial>()

/**
 * Deterministic silvered mirror canvas map for Three.js WebGL (which has no
 * environment map or planar reflection pass) and for the 132 px rail thumbnail.
 * Soft cool architectural gradient + crisp diagonal glass sheen bands.
 */
function drawMirrorSurfaceTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx2d = canvas.getContext('2d')
  if (!ctx2d || typeof ctx2d.createLinearGradient !== 'function') return null

  const grad = ctx2d.createLinearGradient(0, 0, size * 0.35, size)
  if (!grad || typeof grad.addColorStop !== 'function') return null
  grad.addColorStop(0.0, '#dde7ee')
  grad.addColorStop(0.32, '#eef4f8')
  grad.addColorStop(0.58, '#c7d5df')
  grad.addColorStop(0.82, '#b6c5d1')
  grad.addColorStop(1.0, '#ccd8e2')
  ctx2d.fillStyle = grad
  ctx2d.fillRect(0, 0, size, size)

  // Soft diagonal architectural glass reflection streaks.
  ctx2d.save()
  const streak = ctx2d.createLinearGradient(0, 0, size, size)
  if (streak && typeof streak.addColorStop === 'function') {
    streak.addColorStop(0.0, 'rgba(255,255,255,0)')
    streak.addColorStop(0.24, 'rgba(255,255,255,0.48)')
    streak.addColorStop(0.31, 'rgba(255,255,255,0.06)')
    streak.addColorStop(0.46, 'rgba(255,255,255,0.28)')
    streak.addColorStop(0.54, 'rgba(255,255,255,0)')
    streak.addColorStop(0.76, 'rgba(230,242,250,0.22)')
    streak.addColorStop(0.86, 'rgba(255,255,255,0)')
    ctx2d.fillStyle = streak
    ctx2d.fillRect(0, 0, size, size)
  }

  // Subtle dark-tinted lower-edge bevel depth inside the silvered glass perimeter.
  ctx2d.strokeStyle = 'rgba(72, 92, 108, 0.24)'
  ctx2d.lineWidth = 4
  ctx2d.strokeRect(2, 2, size - 4, size - 4)
  ctx2d.restore()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

function mirrorGlassMaterial(ctx: ModuleContext): THREE.MeshStandardMaterial {
  const cached = mirrorGlassCache.get(ctx.mats)
  if (cached) return cached
  const map = drawMirrorSurfaceTexture()
  const mat = new THREE.MeshStandardMaterial({
    name: 'mirrorGlass',
    color: map ? 0xffffff : 0xd4e0e8,
    ...(map ? { map } : {}),
    roughness: 0.08,
    metalness: 0.14,
  })
  mirrorGlassCache.set(ctx.mats, mat)
  onDisposeModelMaterials(ctx.mats, () => {
    map?.dispose()
    mat.dispose()
  })
  return mat
}

/**
 * Wall-hanging modern restroom mirror (1×1 up to 4×4 m):
 * bolted flush against the `-y` backing wall, facing `+y` into the room,
 * with one uninterrupted silvered glass sheet inside a slim brushed-metal rim
 * and concealed rear mounting cleat (no internal mullions).
 */
export class MirrorModel extends PieceBuilder {
  readonly kind = 'mirror'
  build(mod: Extract<Module, { type: 'mirror' }>): THREE.Group {
    const g = new THREE.Group()
    const w = mirrorSpan(mod.w)
    const h = mirrorSpan(mod.cfg?.height)
    if (!applyWallFace(g, mod)) {
      const [dx, dy] = rotateLocal(mod.rot, (w - 1) / 2, 0)
      g.position.set(mod.x + 0.5 + dx, mod.y + 0.5 + dy, mod.z + 1)
      g.rotation.z = (normRot(mod.rot) * Math.PI) / 2
    }

    const { depth, backingDepth, border, glassDepth } = MIRROR_FRAME
    const wallY = -0.5
    const frameMat = this.ctx.mats.curtainSteel ?? this.ctx.mats.steel
    const backMat = this.ctx.mats.darkSteel
    const glassMat = mirrorGlassMaterial(this.ctx)

    const high = isHighDetail()
    const low = isLowDetail()

    // Concealed recessed backing chassis + dual horizontal wall-mount French cleats.
    if (high) {
      const backInset = 0.022
      const backW = Math.max(0.05, w - backInset * 2)
      const backH = Math.max(0.05, h - backInset * 2)
      const backing = slab(g, backMat, 0, wallY + backingDepth * 0.5, h * 0.5, backW, backingDepth, backH)
      backing.name = 'mirror-backing'

      const cleatW = Math.max(0.24, w - 0.16)
      for (const cz of [Math.max(0.10, h * 0.22), Math.min(h - 0.10, h * 0.78)]) {
        slab(g, backMat, 0, wallY + 0.006, cz, cleatW, 0.012, 0.042)
      }
    }

    // Slim brushed metallic outer perimeter bezel spanning exact w × h (zero overlap at corners).
    const innerH = Math.max(0.02, h - border * 2)
    if (!low) {
      const rimDepth = depth - 0.014 // 18 mm deep slim surround proud of the backing reveal
      const rimCy = wallY + depth - rimDepth * 0.5
      slab(g, frameMat, 0, rimCy, border * 0.5, w, rimDepth, border)
      slab(g, frameMat, 0, rimCy, h - border * 0.5, w, rimDepth, border)
      slab(g, frameMat, -w * 0.5 + border * 0.5, rimCy, h * 0.5, border, rimDepth, innerH)
      slab(g, frameMat, w * 0.5 - border * 0.5, rimCy, h * 0.5, border, rimDepth, innerH)
    }

    // Uninterrupted silvered mirror glass sheet seated 1 mm inside the brushed bezel lip.
    const paneW = Math.max(0.02, w - border * 2)
    const paneH = innerH
    const paneCy = wallY + depth - 0.001 - glassDepth * 0.5
    const pane = new THREE.Mesh(tierPanelGeometry(paneW, glassDepth, paneH, 'y'), glassMat)
    pane.position.set(0, paneCy, h * 0.5)
    pane.name = 'mirror-glass'
    g.add(pane)

    return g
  }
}
