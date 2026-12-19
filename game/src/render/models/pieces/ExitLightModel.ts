import * as THREE from 'three'
import {
  EXIT_LIGHT_FLOOR,
  EXIT_LIGHT_WALL,
  exitLightArrow,
  exitLightVariantOf,
  isWallExitLight,
  type ExitLightArrow,
  type ExitLightModule,
  type ExitLightVariant,
} from '../../../sim/exitLights.ts'
import { isLowDetail, tierCylinderGeometry, tierPanelGeometry, tierSegments } from '../tierGeometry.ts'
import { onDisposeModelMaterials, PieceBuilder, type ModelMaterials, type ModuleContext } from '../PieceBuilder.ts'

const faceMaterialCache = new WeakMap<ModelMaterials, Map<ExitLightVariant, THREE.MeshStandardMaterial>>()

function drawArrow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  dir: -1 | 1,
  len: number,
  shaftH: number,
  headW: number,
  headH: number,
): void {
  const xTip = cx + dir * (len * 0.5)
  const xTail = cx - dir * (len * 0.5)
  const xNeck = xTip - dir * headW
  const hs = shaftH * 0.5
  const hh = headH * 0.5
  ctx.beginPath()
  ctx.moveTo(xTip, cy)
  ctx.lineTo(xNeck, cy - hh)
  ctx.lineTo(xNeck, cy - hs)
  ctx.lineTo(xTail, cy - hs)
  ctx.lineTo(xTail, cy + hs)
  ctx.lineTo(xNeck, cy + hs)
  ctx.lineTo(xNeck, cy + hh)
  ctx.closePath()
  ctx.fill()
}

function drawBidirectionalArrow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  len: number,
  shaftH: number,
  headW: number,
  headH: number,
): void {
  const half = len * 0.5
  const hs = shaftH * 0.5
  const hh = headH * 0.5
  const leftNeck = cx - half + headW
  const rightNeck = cx + half - headW
  ctx.beginPath()
  ctx.moveTo(cx - half, cy)
  ctx.lineTo(leftNeck, cy - hh)
  ctx.lineTo(leftNeck, cy - hs)
  ctx.lineTo(rightNeck, cy - hs)
  ctx.lineTo(rightNeck, cy - hh)
  ctx.lineTo(cx + half, cy)
  ctx.lineTo(rightNeck, cy + hh)
  ctx.lineTo(rightNeck, cy + hs)
  ctx.lineTo(leftNeck, cy + hs)
  ctx.lineTo(leftNeck, cy + hh)
  ctx.closePath()
  ctx.fill()
}

/** Draw ISO 7010 / GB 13495 running-man-in-doorway pictogram inside box (cx, cy, s). */
function drawRunningMan(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  facing: -1 | 1,
): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(facing * (size / 100), size / 100)

  // Glowing green doorway panel behind the running figure (dark cutout silhouette inside).
  const doorW = 68
  const doorH = 84
  const doorX = -34
  const doorY = -42
  ctx.fillStyle = '#38ff80'
  ctx.fillRect(doorX, doorY, doorW, doorH)

  // Cutout dark inner doorway opening on the left/trailing side and running silhouette.
  ctx.fillStyle = '#071b0e'
  // Head
  ctx.beginPath()
  ctx.arc(8, -24, 7.5, 0, Math.PI * 2)
  ctx.fill()

  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#071b0e'

  // Torso
  ctx.lineWidth = 10
  ctx.beginPath()
  ctx.moveTo(4, -13)
  ctx.lineTo(-4, 10)
  ctx.stroke()

  // Forward arm + trailing arm
  ctx.lineWidth = 6.5
  ctx.beginPath()
  ctx.moveTo(4, -10)
  ctx.lineTo(18, -3)
  ctx.lineTo(25, -9)
  ctx.moveTo(1, -10)
  ctx.lineTo(-14, -4)
  ctx.lineTo(-22, 6)
  ctx.stroke()

  // Forward bent leg + trailing extended leg
  ctx.lineWidth = 7.5
  ctx.beginPath()
  ctx.moveTo(-3, 9)
  ctx.lineTo(12, 18)
  ctx.lineTo(19, 36)
  ctx.moveTo(-5, 9)
  ctx.lineTo(-18, 22)
  ctx.lineTo(-28, 34)
  ctx.stroke()

  // Subtle threshold step at doorway base
  ctx.fillStyle = '#38ff80'
  ctx.fillRect(doorX, doorY + doorH - 4, doorW, 4)

  ctx.restore()
}

function drawWallExitTexture(arrow: ExitLightArrow): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const w = 512
  const h = 224
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx || typeof ctx.fillRect !== 'function') return null

  // Deep dark green-charcoal backlit housing face
  ctx.fillStyle = '#06190d'
  ctx.fillRect(0, 0, w, h)

  // Subtle internal emerald backlight falloff
  if (typeof ctx.createRadialGradient === 'function') {
    const glow = ctx.createRadialGradient(w * 0.5, h * 0.5, 16, w * 0.5, h * 0.5, w * 0.52)
    glow.addColorStop(0, 'rgba(42, 255, 120, 0.24)')
    glow.addColorStop(0.7, 'rgba(18, 130, 58, 0.08)')
    glow.addColorStop(1, 'rgba(4, 18, 9, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
  }

  // Crisp luminous border frame
  ctx.strokeStyle = '#34f578'
  ctx.lineWidth = 6
  ctx.strokeRect(12, 12, w - 24, h - 24)

  const cy = h * 0.5
  ctx.save()
  ctx.shadowColor = 'rgba(56, 255, 128, 0.72)'
  ctx.shadowBlur = 12
  ctx.fillStyle = '#42ff86'

  if (arrow === 'both') {
    // 3-panel layout: [ <- ] | [ running man ] | [ -> ] (matches reference photo 1)
    ctx.strokeStyle = 'rgba(52, 245, 120, 0.55)'
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.moveTo(166, 22)
    ctx.lineTo(166, h - 22)
    ctx.moveTo(w - 166, 22)
    ctx.lineTo(w - 166, h - 22)
    ctx.stroke()

    drawArrow(ctx, 90, cy, -1, 108, 28, 44, 72)
    drawRunningMan(ctx, w * 0.5, cy, 152, 1)
    drawArrow(ctx, w - 90, cy, 1, 108, 28, 44, 72)
  } else if (arrow === 'left') {
    // [ <- ] [ running man facing left ]
    drawArrow(ctx, 136, cy, -1, 148, 34, 58, 86)
    drawRunningMan(ctx, 356, cy, 164, -1)
  } else {
    // [ running man facing right ] [ -> ]
    drawRunningMan(ctx, 156, cy, 164, 1)
    drawArrow(ctx, 376, cy, 1, 148, 34, 58, 86)
  }
  ctx.restore()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

function drawFloorExitTexture(arrow: ExitLightArrow): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx || typeof ctx.fillRect !== 'function') return null

  const c = size * 0.5
  ctx.fillStyle = '#05140b'
  ctx.fillRect(0, 0, size, size)

  // Soft circular emerald glow inside the recessed floor lens
  if (typeof ctx.createRadialGradient === 'function') {
    const glow = ctx.createRadialGradient(c, c, 10, c, c, size * 0.46)
    glow.addColorStop(0, 'rgba(46, 255, 124, 0.30)')
    glow.addColorStop(0.65, 'rgba(18, 120, 55, 0.10)')
    glow.addColorStop(1, 'rgba(4, 16, 8, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, size, size)
  }

  // Subtle dark-green inner lens ring
  ctx.strokeStyle = 'rgba(54, 240, 120, 0.35)'
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.arc(c, c, size * 0.44, 0, Math.PI * 2)
  ctx.stroke()

  ctx.save()
  ctx.shadowColor = 'rgba(56, 255, 128, 0.85)'
  ctx.shadowBlur = 16
  ctx.fillStyle = '#48ff8a'
  if (arrow === 'both') {
    drawBidirectionalArrow(ctx, c, c, 174, 34, 48, 84)
  } else if (arrow === 'left') {
    drawArrow(ctx, c, c, -1, 156, 40, 64, 104)
  } else {
    drawArrow(ctx, c, c, 1, 156, 40, 64, 104)
  }
  ctx.restore()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

function exitLightFaceMaterial(ctx: ModuleContext, variant: ExitLightVariant): THREE.MeshStandardMaterial {
  let mapByVariant = faceMaterialCache.get(ctx.mats)
  if (!mapByVariant) {
    mapByVariant = new Map()
    faceMaterialCache.set(ctx.mats, mapByVariant)
    const owned = mapByVariant
    onDisposeModelMaterials(ctx.mats, () => {
      for (const mat of owned.values()) {
        mat.map?.dispose()
        mat.dispose()
      }
      owned.clear()
    })
  }
  const cached = mapByVariant.get(variant)
  if (cached) return cached

  const wall = variant.startsWith('wall-')
  const arrow = exitLightArrow({ variant })
  const tex = wall ? drawWallExitTexture(arrow) : drawFloorExitTexture(arrow)
  const mat = new THREE.MeshStandardMaterial({
    name: `exitLightFace_${variant}`,
    color: tex ? 0xffffff : 0x26e86c,
    ...(tex ? { map: tex, emissiveMap: tex } : {}),
    emissive: new THREE.Color(tex ? 0xffffff : 0x26e86c),
    emissiveIntensity: 1.35,
    roughness: 0.22,
    metalness: 0.04,
    ...(!wall ? { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 } : {}),
  })
  mapByVariant.set(variant, mat)
  return mat
}

/**
 * Compact illuminated emergency exit direction sign (疏散指示灯):
 * - Wall-mounted (`wall-left`, `wall-right`, `wall-both`): slim 0.36 × 0.16 m
 *   brushed-metal housing with 24 mm thickness protruding from the backing wall
 *   or thick pillar, carrying a glowing green running-man + arrow face.
 * - Ground-mounted (`floor-left`, `floor-right`, `floor-both`): compact 0.18 m
 *   diameter stainless-bezel circular indicator embedded flush to the floor
 *   with a glowing green arrow lens.
 */
export class ExitLightModel extends PieceBuilder {
  readonly kind = 'exit-light'

  build(mod: ExitLightModule): THREE.Group {
    const g = new THREE.Group()
    const variant = exitLightVariantOf(mod.cfg)
    const faceMat = exitLightFaceMaterial(this.ctx, variant)

    if (isWallExitLight(mod.cfg)) {
      const { width, height, depth, centerZ } = EXIT_LIGHT_WALL
      const wallY = -0.5
      const bezelW = 0.011
      const bodyDepth = depth - 0.004

      // Outer brushed stainless / satin metal housing with slight thickness off the wall
      const housing = new THREE.Mesh(
        tierPanelGeometry(width, bodyDepth, height, 'y'),
        this.ctx.mats.steel,
      )
      housing.position.set(0, wallY + bodyDepth * 0.5, centerZ)
      g.add(housing)

      // Dark slim inner bezel surround on High/Balanced
      if (!isLowDetail()) {
        const innerFrame = new THREE.Mesh(
          new THREE.BoxGeometry(width - bezelW * 2, 0.004, height - bezelW * 2),
          this.ctx.mats.darkSteel,
        )
        innerFrame.position.set(0, wallY + bodyDepth + 0.001, centerZ)
        g.add(innerFrame)
      }

      // Glowing green acrylic exit face facing local +Y (into the room), upright (+Z)
      // with canvas left/right aligned to a viewer looking at the wall from +Y.
      const faceW = width - bezelW * 2.4
      const faceH = height - bezelW * 2.4
      const faceGeo = new THREE.PlaneGeometry(faceW, faceH)
      faceGeo.rotateX(Math.PI / 2)
      faceGeo.rotateZ(Math.PI)
      const face = new THREE.Mesh(faceGeo, faceMat)
      face.position.set(0, wallY + depth, centerZ)
      g.add(face)

      return this.placeLocal(g, mod)
    }

    // Ground-mounted flush circular indicator
    const { radius, innerRadius, height } = EXIT_LIGHT_FLOOR
    const segs = tierSegments(32, 20, 10)

    // Flush brushed stainless steel circular bezel ring
    const bezel = new THREE.Mesh(
      tierCylinderGeometry(radius, radius, height * 0.75, 32, 20, 10, true),
      this.ctx.mats.steel,
    )
    bezel.rotation.x = Math.PI / 2
    bezel.position.set(0, 0, height * 0.375)
    g.add(bezel)

    // Dark recessed gasket rim on High/Balanced
    if (!isLowDetail()) {
      const gasket = new THREE.Mesh(
        new THREE.CircleGeometry(innerRadius + 0.005, segs),
        this.ctx.mats.darkSteel,
      )
      gasket.position.set(0, 0, height * 0.82)
      g.add(gasket)
    }

    // Flush glowing green circular arrow lens facing +Z
    const lens = new THREE.Mesh(new THREE.CircleGeometry(innerRadius, segs), faceMat)
    lens.position.set(0, 0, height)
    g.add(lens)

    return this.placeLocal(g, mod)
  }
}
