// A neutral placeholder poster for the build rail's thumbnails.
//
// The palette documents a *format* (横幅, 竖幅, 电视…), not a campaign, so its
// icons must not print a real catalogue advert. This draws a soft procedural
// stand-in — gradient ground, a few abstract shapes and the localised word for
// "advertisement" — sized to the panel's aspect. Only thumbnail rendering uses it;
// placed pieces keep rolling real posters.

import * as THREE from 'three'
import { msg } from '../sim/i18n.ts'
import type { AdArt, AdFace } from './adArt.ts'

/** Slug a generic face reports, so nothing mistakes it for a catalogue poster. */
export const GENERIC_AD_SLUG = 'generic'

/** Canvas size for a panel of aspect `w / h` (long edge 512 px). */
export function genericAdPlate(w: number, h: number): { width: number; height: number } {
  const aspect = w > 0 && h > 0 ? w / h : 1
  return aspect >= 1
    ? { width: 512, height: Math.max(64, Math.round(512 / aspect)) }
    : { width: Math.max(64, Math.round(512 * aspect)), height: 512 }
}

/** Paint the placeholder poster over the whole of `g`'s canvas. */
export function drawGenericAd(g: CanvasRenderingContext2D, width: number, height: number, label = msg('advertisement')): void {
  const ground = g.createLinearGradient(0, 0, width, height)
  ground.addColorStop(0, '#dfe8f1')
  ground.addColorStop(1, '#b9c9da')
  g.fillStyle = ground
  g.fillRect(0, 0, width, height)
  const s = Math.min(width, height)
  g.globalAlpha = 0.55
  g.fillStyle = '#f4f7fa'
  g.beginPath()
  g.arc(width * 0.78, height * 0.3, s * 0.32, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#9fb3c8'
  g.beginPath()
  g.moveTo(0, height)
  g.lineTo(width * 0.45, height * 0.55)
  g.lineTo(width * 0.8, height)
  g.closePath()
  g.fill()
  g.globalAlpha = 1
  g.fillStyle = '#5b6f86'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `600 ${Math.round(s * 0.2)}px "Noto Sans SC", "Microsoft YaHei", sans-serif`
  g.fillText(label, width / 2, height / 2, width * 0.85)
  g.font = `500 ${Math.round(s * 0.09)}px sans-serif`
  g.fillText('AD', width / 2, height / 2 + s * 0.2)
}

/**
 * An `AdArt` that prints the generic placeholder on every panel and delegates
 * loading/disposal to `base`. Faces are cached per panel size.
 */
export function genericAdArt(base: AdArt): AdArt {
  const faces = new Map<string, AdFace>()
  const face = (w: number, h: number): AdFace => {
    const key = `${w.toFixed(3)}x${h.toFixed(3)}`
    let hit = faces.get(key)
    if (!hit) {
      const plate = genericAdPlate(w, h)
      const canvas = document.createElement('canvas')
      canvas.width = plate.width
      canvas.height = plate.height
      const g = canvas.getContext('2d')
      if (g) drawGenericAd(g, plate.width, plate.height)
      const texture = new THREE.CanvasTexture(canvas)
      texture.colorSpace = THREE.SRGBColorSpace
      hit = { material: new THREE.MeshBasicMaterial({ map: texture, side: THREE.FrontSide }), geometry: new THREE.PlaneGeometry(w, h) }
      hit.material.userData.adSlug = GENERIC_AD_SLUG
      faces.set(key, hit)
    }
    return hit
  }
  return {
    load: (onReady) => base.load(onReady),
    adFace: (_slug, w, h) => face(w, h),
    adWindow: (w, h) => ({ ...face(w, h), slug: GENERIC_AD_SLUG }),
    dispose: () => {
      for (const f of faces.values()) {
        f.material.map?.dispose()
        f.material.dispose()
        f.geometry.dispose()
      }
      faces.clear()
      base.dispose()
    },
  }
}
