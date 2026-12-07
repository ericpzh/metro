// Procedural textures, concourse reflections, filleted rubber wing geometry, and
// calibrated materials for fare gates (闸机) across Web (Three.js) and Unity glTF exports.

import * as THREE from 'three'
import { createCommonStainless } from '../../commonMaterials.ts'
import { tForLanguage } from '../../../sim/i18n.ts'
import { drawModelText } from '../../modelLabels.ts'
import { C, onDisposeModelMaterials, type ModelMaterials } from '../PieceBuilder.ts'

/** Normalized UV cell inside a fare-gate decal/screen canvas atlas. */
export interface GateUvCell {
  readonly u0: number
  readonly v0: number
  readonly u1: number
  readonly v1: number
}

/** Regions inside the 512×512 lit satin vinyl sticker atlas (`gateDecal`). */
export const GATE_DECAL_CELLS = {
  /** Top-left square: circular "请刷卡 / Tap to Ride" NFC pad with contactless waves & card marks. */
  nfcPad: { u0: 0.02, v0: 0.52, u1: 0.48, v1: 0.98 } satisfies GateUvCell,
  /** Top-right wide strip (3.06:1): mint-green passage chevron strip (`自助通行`). */
  topStrip: { u0: 0.50, v0: 0.82, u1: 0.99, v1: 0.98 } satisfies GateUvCell,
  /** Mid-right strip (2.0:1): dark QR guide strip (`二维码扫描区 / Scan QR Code` + arrow). */
  qrLabel: { u0: 0.50, v0: 0.54, u1: 0.98, v1: 0.78 } satisfies GateUvCell,
  /** Bottom-left vertical badge (0.53:1): white ticket-return badge (`出票口`) with red token symbol. */
  ticketReturn: { u0: 0.02, v0: 0.04, u1: 0.24, v1: 0.46 } satisfies GateUvCell,
  /** Bottom-center caution sticker (0.89:1): yellow anti-pinch warning triangle (`当心夹手`). */
  pinchWarning: { u0: 0.28, v0: 0.06, u1: 0.62, v1: 0.44 } satisfies GateUvCell,
  /** Bottom-right industrial metallic AFC equipment rating & serial nameplate (1.55:1). */
  nameplate: { u0: 0.64, v0: 0.16, u1: 0.98, v1: 0.38 } satisfies GateUvCell,
} as const

/** Regions inside the 256×256 unlit backlit screen atlas (`gateScreen`). */
export const GATE_SCREEN_CELLS = {
  /** Upper display (1.60:1): passenger AFC LCD screen (`请出示车票 / Please Present Ticket`). */
  lcd: { u0: 0.02, v0: 0.38, u1: 0.98, v1: 0.98 } satisfies GateUvCell,
  /** Bottom-left (1.40:1): backlit optical QR scanner glass well. */
  qrWindow: { u0: 0.04, v0: 0.04, u1: 0.46, v1: 0.34 } satisfies GateUvCell,
  /** Bottom-right (1.70:1): dark optical camera / passage sensor lens strip. */
  sensorBar: { u0: 0.52, v0: 0.06, u1: 0.96, v1: 0.32 } satisfies GateUvCell,
} as const

export interface GateMaterialKit {
  readonly concourseEnv: THREE.DataTexture
  readonly rubberGrain: THREE.CanvasTexture | null
  readonly steel: THREE.MeshStandardMaterial
  readonly chrome: THREE.MeshStandardMaterial
  readonly seam: THREE.MeshStandardMaterial
  readonly sensor: THREE.MeshStandardMaterial
  readonly rubberBlack: THREE.MeshStandardMaterial
  readonly navy: THREE.MeshStandardMaterial
  readonly blue: THREE.MeshStandardMaterial
  readonly capDark: THREE.MeshStandardMaterial
  readonly bezel: THREE.MeshStandardMaterial
  readonly whiteTrim: THREE.MeshStandardMaterial
  readonly decal: THREE.MeshStandardMaterial
  readonly screen: THREE.MeshBasicMaterial
  readonly wingGuangzhou: THREE.MeshStandardMaterial
}

/** Deterministic Park-Miller PRNG so generated textures produce identical PNG digests on every run. */
function makeRng(seed0: number): () => number {
  let seed = seed0 >>> 0
  return () => {
    seed = (Math.imul(seed, 16807) % 2147483647) >>> 0
    return seed / 2147483647
  }
}

/**
 * Equirectangular Z-up indoor metro concourse reflection map for Three.js Web rendering.
 * Simulates bright overhead linear ceiling light strips, architectural wall fill, and pale
 * polished granite floor bounce so SUS304 stainless steel, chrome hardware, glossy glass,
 * and matte elastomer rubber read naturally without a scene-wide envMap.
 * Ignored by glTF export; Unity URP uses its own calibrated `StationCommonMaterials` shader.
 */
function createConcourseReflection(): THREE.DataTexture {
  const width = 128
  const height = 64
  const pixels = new Uint8Array(width * height * 4)
  // Align primary highlight with lightRig.ts key light (60, -80, 120).
  const keyLen = Math.hypot(60, -80, 120)
  const kx = 60 / keyLen, ky = -80 / keyLen, kz = 120 / keyLen
  const fillLen = Math.hypot(-70, 60, 40)
  const fx = -70 / fillLen, fy = 60 / fillLen, fz = 40 / fillLen

  for (let y = 0; y < height; y++) {
    const lat = Math.PI * ((y + 0.5) / height - 0.5)
    const sinLat = Math.sin(lat)
    const cosLat = Math.cos(lat)
    for (let x = 0; x < width; x++) {
      const lon = 2 * Math.PI * ((x + 0.5) / width - 0.5)
      // Three.js equirectangular sampling maps world +Z (up) to lon = +PI/2.
      const dx = Math.cos(lon) * cosLat
      const dy = sinLat
      const dz = Math.sin(lon) * cosLat

      let r: number
      let g: number
      let b: number
      if (dz >= 0) {
        // Bright underground station concourse ceiling & linear fluorescent luminaire banks.
        const t = Math.pow(dz, 0.55)
        r = 196 * (1 - t) + 172 * t
        g = 202 * (1 - t) + 180 * t
        b = 210 * (1 - t) + 192 * t
        // Overhead linear ceiling fixture strip bands (crisp reflections on chamfered steel).
        const stripA = Math.exp(-((dz - 0.72) ** 2) / 0.014) * (0.55 + 0.45 * Math.cos(dx * 7.5))
        const stripB = Math.exp(-((dz - 0.42) ** 2) / 0.008) * (0.50 + 0.50 * Math.cos(dy * 6.0))
        const wallBand = Math.exp(-((dz - 0.12) ** 2) / 0.016)
        r += 72 * stripA + 44 * stripB + 32 * wallBand
        g += 74 * stripA + 46 * stripB + 33 * wallBand
        b += 76 * stripA + 48 * stripB + 36 * wallBand
      } else {
        // Pale concourse granite floor bounce with soft horizon falloff.
        const t = Math.min(1, -dz * 1.7)
        r = 166 * (1 - t) + 74 * t
        g = 170 * (1 - t) + 78 * t
        b = 176 * (1 - t) + 86 * t
      }

      const kDot = Math.max(0, dx * kx + dy * ky + dz * kz)
      const keyLobe = Math.pow(kDot, 18) * 110 + Math.pow(kDot, 4) * 34
      const fDot = Math.max(0, dx * fx + dy * fy + dz * fz)
      const fillLobe = Math.pow(fDot, 5) * 26

      const idx = (y * width + x) * 4
      pixels[idx] = Math.min(255, Math.round(r + keyLobe * 1.01 + fillLobe * 0.92))
      pixels[idx + 1] = Math.min(255, Math.round(g + keyLobe * 1.00 + fillLobe * 0.97))
      pixels[idx + 2] = Math.min(255, Math.round(b + keyLobe * 0.98 + fillLobe * 1.04))
      pixels[idx + 3] = 255
    }
  }
  const tex = new THREE.DataTexture(pixels, width, height)
  tex.mapping = THREE.EquirectangularReflectionMapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearFilter
  tex.needsUpdate = true
  return tex
}

/**
 * Seamless 128×128 neutral molded PU elastomer rubber micro-pebble grain texture.
 * Stays centered near #f3f3f3 so multiplying by any city's wing color keeps exact hue
 * while imparting a soft-touch matte molded rubber micro-texture on the flaps.
 */
function drawRubberMicroGrain(g: CanvasRenderingContext2D, w: number, h: number): void {
  const rnd = makeRng(0x6a7e90b)
  g.fillStyle = '#f2f2f2'
  g.fillRect(0, 0, w, h)

  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const delta = (rnd() - 0.5) * 20
      const v = Math.max(216, Math.min(255, Math.round(242 + delta)))
      g.fillStyle = `rgb(${v},${v},${v})`
      g.fillRect(x, y, 2, 2)
    }
  }
  // Subtle micro-pebble highlights & pores characteristic of RIM polyurethane flaps.
  for (let i = 0; i < 420; i++) {
    const x = Math.floor(rnd() * w)
    const y = Math.floor(rnd() * h)
    const bright = rnd() > 0.52
    g.fillStyle = bright ? 'rgba(255,255,255,0.14)' : 'rgba(90,90,90,0.12)'
    g.fillRect(x, y, 2, 1)
  }
}

/**
 * High-contrast 512×512 lit satin vinyl sticker atlas for fare gates:
 *  - Circular NFC "请刷卡 / Tap to Ride" target pad with contactless waves & card badges
 *  - Mint-green top passage chevron strip (`自助通行`)
 *  - Dark QR guide label with downward pointer (`二维码扫描区 / Scan QR Code`)
 *  - White vertical exit-ticket return badge (`出票口`) with red token symbol
 *  - Yellow anti-pinch safety warning triangle (`当心夹手`)
 *  - Industrial brushed-silver AFC equipment nameplate & barcode tag
 */
function drawGateDecalAtlas(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#253466'
  g.fillRect(0, 0, w, h)

  // 1) Top-left: Circular NFC "Tap to Ride / 请刷卡" target pad (u: 0.02..0.48, v: 0.52..0.98 -> px x:10..246, y:10..246)
  {
    const cx = 128, cy = 128, r = 112
    g.fillStyle = '#1e2c59'
    g.fillRect(4, 4, 248, 248)
    // Outer subtle grey vinyl ring + crisp white circular target disc.
    g.fillStyle = '#d9dfe6'
    g.beginPath(); g.arc(cx, cy, r + 3, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#f8fafc'
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill()

    // Contactless wave icon centered cleanly above the title (zero text overlap).
    g.strokeStyle = '#1d4f9c'
    g.lineWidth = 3.4
    g.lineCap = 'round'
    for (const rad of [8, 15, 22]) {
      g.beginPath()
      g.arc(cx, cy - 82, rad, -Math.PI * 0.78, -Math.PI * 0.22)
      g.stroke()
    }

    // Bilingual "请刷卡 / Tap to Ride" label centered cleanly across upper disc.
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = '#182230'
    g.font = 'bold 30px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'
    drawModelText(g, tForLanguage('zh-CN', 'gate_tap_card'), cx, cy - 60, 156)
    g.font = 'bold 16px Arial, sans-serif'
    g.fillStyle = '#3b4a5e'
    drawModelText(g, tForLanguage('en', 'printed_gate_tap_card'), cx, cy - 34, 156)

    // Row 1: Two stylized domestic transit / union card badges (red-teal & red-blue).
    // Badge 1 (T-Union style red/teal trapezoid)
    g.fillStyle = '#d62828'
    g.beginPath(); g.roundRect(cx - 64, cy - 10, 56, 34, 6); g.fill()
    g.fillStyle = '#0e8599'
    g.beginPath(); g.roundRect(cx - 34, cy - 10, 26, 34, 4); g.fill()
    g.fillStyle = '#ffffff'
    g.fillRect(cx - 54, cy + 4, 36, 5)
    g.fillRect(cx - 48, cy + 12, 24, 3)
    // Badge 2 (UnionPay style tri-color red/blue/teal)
    g.fillStyle = '#c81c2e'
    g.beginPath(); g.roundRect(cx + 8, cy - 10, 56, 34, 6); g.fill()
    g.fillStyle = '#17488a'
    g.fillRect(cx + 27, cy - 10, 20, 34)
    g.fillStyle = '#0f7a74'
    g.beginPath(); g.roundRect(cx + 45, cy - 10, 19, 34, 4); g.fill()
    g.fillStyle = '#ffffff'
    g.fillRect(cx + 16, cy + 5, 40, 4)

    // Row 2: Three international contactless card marks (overlapping red/amber, blue bar, tri-bar).
    // Overlapping red & amber circles.
    g.fillStyle = '#e02826'
    g.beginPath(); g.arc(cx - 54, cy + 56, 15, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#f29f16'
    g.beginPath(); g.arc(cx - 36, cy + 56, 15, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#eb6218'
    g.beginPath(); g.arc(cx - 45, cy + 56, 10, 0, Math.PI * 2); g.fill()
    // Deep blue stripe card mark.
    g.fillStyle = '#15469c'
    g.beginPath(); g.roundRect(cx - 10, cy + 41, 46, 30, 5); g.fill()
    g.fillStyle = '#f2b71d'
    g.fillRect(cx - 10, cy + 41, 46, 5)
    g.fillStyle = '#ffffff'
    g.fillRect(cx - 2, cy + 53, 30, 6)
    // Tri-color blue/red/green vertical card badge.
    g.fillStyle = '#1a56b0'
    g.fillRect(cx + 44, cy + 42, 11, 28)
    g.fillStyle = '#d4222a'
    g.fillRect(cx + 55, cy + 42, 11, 28)
    g.fillStyle = '#1f9c4a'
    g.fillRect(cx + 66, cy + 42, 11, 28)
  }

  // 2) Top-right: Mint-green top passage chevron strip (u: 0.50..0.99, v: 0.82..0.98 -> px x:256..507, y:10..92)
  {
    const x = 256, y = 10, rw = 251, rh = 82
    g.fillStyle = '#2eb58a'
    g.fillRect(x, y, rw, rh)
    // Subtle lighter top bevel highlight on laminated strip.
    g.fillStyle = 'rgba(255,255,255,0.16)'
    g.fillRect(x, y, rw, 7)
    // Crisp white double chevrons on left (matching ref image 5).
    g.strokeStyle = '#f2fbf7'
    g.lineWidth = 7
    g.lineCap = 'round'
    g.lineJoin = 'round'
    for (const dy of [0, 22]) {
      g.beginPath()
      g.moveTo(x + 20, y + 48 + dy)
      g.lineTo(x + 48, y + 24 + dy)
      g.lineTo(x + 76, y + 48 + dy)
      g.stroke()
    }
    g.textAlign = 'left'
    g.textBaseline = 'middle'
    g.fillStyle = '#f4fcf9'
    g.font = 'bold 31px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'
    drawModelText(g, tForLanguage('zh-CN', 'gate_auto_passage'), x + 94, y + 34, 146)
    g.font = 'bold 13px Arial, sans-serif'
    g.fillStyle = '#dcf7ed'
    drawModelText(g, tForLanguage('en', 'printed_gate_passage'), x + 94, y + 63, 146)
  }

  // 3) Mid-right: Dark navy QR guide strip with white downward arrow (u: 0.50..0.98, v: 0.54..0.78 -> px x:256..502, y:113..236)
  {
    const x = 256, y = 113, rw = 246, rh = 123
    g.fillStyle = '#1e2c5a'
    g.fillRect(x, y, rw, rh)
    g.strokeStyle = 'rgba(220,234,255,0.28)'
    g.lineWidth = 3
    g.strokeRect(x + 5, y + 5, rw - 10, rh - 10)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = '#f2f6fc'
    g.font = 'bold 26px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'
    drawModelText(g, tForLanguage('zh-CN', 'gate_scan_qr'), x + rw * 0.5, y + 34, rw - 24)
    g.font = 'bold 16px Arial, sans-serif'
    g.fillStyle = '#bfd4f2'
    drawModelText(g, tForLanguage('en', 'printed_gate_scan_qr'), x + rw * 0.5, y + 62, rw - 24)
    // Crisp white downward arrow pointing to the QR optical window.
    g.fillStyle = '#f4f8ff'
    g.beginPath()
    g.moveTo(x + rw * 0.5 - 10, y + 76)
    g.lineTo(x + rw * 0.5 + 10, y + 76)
    g.lineTo(x + rw * 0.5 + 10, y + 92)
    g.lineTo(x + rw * 0.5 + 22, y + 92)
    g.lineTo(x + rw * 0.5, y + 114)
    g.lineTo(x + rw * 0.5 - 22, y + 92)
    g.lineTo(x + rw * 0.5 - 10, y + 92)
    g.closePath()
    g.fill()
  }

  // 4) Bottom-left: Vertical white ticket-return sticker (`出票口`, u: 0.02..0.24, v: 0.04..0.46 -> px x:10..123, y:276..492)
  {
    const x = 10, y = 276, rw = 113, rh = 216
    g.fillStyle = '#f4f6f8'
    g.beginPath(); g.roundRect(x, y, rw, rh, 10); g.fill()
    g.strokeStyle = '#c4cbd4'
    g.lineWidth = 3
    g.strokeRect(x + 3, y + 3, rw - 6, rh - 6)
    // Top charcoal title bar.
    g.fillStyle = '#242c38'
    g.fillRect(x + 8, y + 12, rw - 16, 46)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = '#ffffff'
    g.font = 'bold 26px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'
    drawModelText(g, tForLanguage('zh-CN', 'gate_ticket_return'), x + rw * 0.5, y + 36, rw - 22)
    // Red circular token / card emblem (matching ref images 2 & 3).
    const icx = x + rw * 0.5, icy = y + 132
    g.fillStyle = '#c8262e'
    g.beginPath(); g.arc(icx, icy, 38, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#ffffff'
    g.beginPath(); g.arc(icx, icy, 26, 0, Math.PI * 2); g.fill()
    // Hand + token silhouette inside circle.
    g.fillStyle = '#c8262e'
    g.beginPath(); g.roundRect(icx - 16, icy - 12, 24, 16, 3); g.fill()
    g.fillRect(icx - 8, icy + 6, 22, 8)
    // Bottom thin accent bar.
    g.fillStyle = '#253466'
    g.fillRect(x + 14, y + rh - 22, rw - 28, 8)
  }

  // 5) Bottom-center: Yellow anti-pinch safety caution sticker (u: 0.28..0.62, v: 0.06..0.44 -> px x:143..317, y:287..481)
  {
    const x = 143, y = 287, rw = 174, rh = 194
    g.fillStyle = '#1b1f24'
    g.fillRect(x, y, rw, rh)
    g.fillStyle = '#f6c81c'
    g.fillRect(x + 5, y + 5, rw - 10, rh - 10)
    // Black hazard triangle.
    const tcx = x + rw * 0.5, tcy = y + 84, tr = 58
    g.fillStyle = '#1b1f24'
    g.beginPath()
    g.moveTo(tcx, tcy - tr)
    g.lineTo(tcx - tr * 0.94, tcy + tr * 0.72)
    g.lineTo(tcx + tr * 0.94, tcy + tr * 0.72)
    g.closePath(); g.fill()
    g.fillStyle = '#f6c81c'
    g.beginPath()
    g.moveTo(tcx, tcy - tr * 0.72)
    g.lineTo(tcx - tr * 0.68, tcy + tr * 0.54)
    g.lineTo(tcx + tr * 0.68, tcy + tr * 0.54)
    g.closePath(); g.fill()
    // Stylized closing flaps + pinched-hand icon inside triangle.
    g.fillStyle = '#1b1f24'
    g.beginPath()
    g.moveTo(tcx - 26, tcy - 8); g.lineTo(tcx - 8, tcy + 2); g.lineTo(tcx - 26, tcy + 22); g.closePath(); g.fill()
    g.beginPath()
    g.moveTo(tcx + 26, tcy - 8); g.lineTo(tcx + 8, tcy + 2); g.lineTo(tcx + 26, tcy + 22); g.closePath(); g.fill()
    // Vertical hand/finger glyph in center.
    g.fillRect(tcx - 4, tcy - 14, 8, 36)
    g.beginPath(); g.arc(tcx, tcy - 16, 4.5, 0, Math.PI * 2); g.fill()
    // Bottom black label band with localized pinch text.
    g.fillStyle = '#1b1f24'
    g.fillRect(x + 10, y + rh - 52, rw - 20, 40)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = '#f6c81c'
    g.font = 'bold 24px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'
    drawModelText(g, tForLanguage('zh-CN', 'train_door_pinch'), x + rw * 0.5, y + rh - 32, rw - 28)
  }

  // 6) Bottom-right: Industrial metallic AFC rating/serial nameplate (u: 0.64..0.98, v: 0.16..0.38 -> px x:328..502, y:317..430)
  {
    const x = 328, y = 317, rw = 174, rh = 113
    g.fillStyle = '#252b34'
    g.fillRect(x, y, rw, rh)
    g.fillStyle = '#dce2e8'
    g.fillRect(x + 3, y + 3, rw - 6, rh - 6)
    g.fillStyle = '#1d3668'
    g.fillRect(x + 3, y + 3, rw - 6, 26)
    // Spec badge stripes & serial barcode (pure schematic graphic).
    g.fillStyle = '#eef4fa'
    g.fillRect(x + 12, y + 11, 56, 9)
    g.fillStyle = '#f2c122'
    g.fillRect(x + rw - 42, y + 10, 30, 11)
    g.fillStyle = '#475361'
    for (let r = 0; r < 3; r++) {
      g.fillRect(x + 12, y + 40 + r * 14, 42, 5)
      g.fillStyle = '#73808e'
      g.fillRect(x + 60, y + 40 + r * 14, 52 - (r % 2) * 14, 5)
      g.fillStyle = '#475361'
    }
    for (let i = 0; i < 10; i++) {
      g.fillStyle = '#1b2028'
      g.fillRect(x + 122 + i * 4.2, y + 38, i % 3 === 0 ? 2.6 : 1.4, 44)
    }
    // Lower QC stamp bar + 4 corner micro-rivets.
    g.fillStyle = '#2b3440'
    g.fillRect(x + 12, y + rh - 18, rw - 24, 6)
    for (const [rx, ry] of [[x + 8, y + 8], [x + rw - 8, y + 8], [x + 8, y + rh - 8], [x + rw - 8, y + rh - 8]]) {
      g.fillStyle = '#8b95a0'
      g.beginPath(); g.arc(rx, ry, 2.6, 0, Math.PI * 2); g.fill()
    }
  }
}

/**
 * 256×256 unlit backlit screen atlas (`gateScreen`):
 *  - Upper AFC passenger LCD display (orange metro header, card-tap illustration, prompt text)
 *  - Bottom-left glowing optical QR scanner lens window
 *  - Bottom-right optical passage sensor bar
 */
function drawGateScreenAtlas(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#11161d'
  g.fillRect(0, 0, w, h)

  // 1) Upper LCD passenger screen (u: 0.02..0.98, v: 0.38..0.98 -> px x:5..251, y:5..159)
  {
    const x = 5, y = 5, rw = 246, rh = 154
    g.fillStyle = '#eaf2fb'
    g.fillRect(x, y, rw, rh)
    // Signature orange/amber AFC top header bar (matching ref image 5).
    g.fillStyle = '#ec8917'
    g.fillRect(x, y, rw, 26)
    g.fillStyle = '#fff7e8'
    g.fillRect(x + 10, y + 8, 16, 10)
    g.fillRect(x + 32, y + 10, 44, 6)
    g.fillStyle = '#ffe5b8'
    g.fillRect(x + rw - 54, y + 10, 42, 6)

    // Left stylized angled blue gate reader + card tap illustration.
    g.fillStyle = '#5c7cb8'
    g.beginPath()
    g.moveTo(x + 22, y + 48)
    g.lineTo(x + 52, y + 38)
    g.lineTo(x + 86, y + 84)
    g.lineTo(x + 74, y + 124)
    g.lineTo(x + 48, y + 116)
    g.lineTo(x + 56, y + 88)
    g.closePath()
    g.fill()
    // Dark reader window on diagram.
    g.fillStyle = '#243a68'
    g.beginPath()
    g.moveTo(x + 34, y + 48)
    g.lineTo(x + 49, y + 43)
    g.lineTo(x + 62, y + 60)
    g.lineTo(x + 47, y + 65)
    g.closePath()
    g.fill()
    // Blue transit card approaching reader.
    g.fillStyle = '#8ec5f8'
    g.strokeStyle = '#3368a8'
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(x + 70, y + 60)
    g.lineTo(x + 98, y + 52)
    g.lineTo(x + 105, y + 72)
    g.lineTo(x + 77, y + 80)
    g.closePath()
    g.fill()
    g.stroke()
    // Warm stylized hand holding card.
    g.fillStyle = '#e8b594'
    g.beginPath(); g.arc(x + 104, y + 71, 8, 0, Math.PI * 2); g.fill()

    // Right localized prompt text ("请出示车票 / Please Present Ticket").
    g.textAlign = 'left'
    g.textBaseline = 'middle'
    g.fillStyle = '#223044'
    g.font = 'bold 22px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'
    drawModelText(g, tForLanguage('zh-CN', 'gate_present_ticket'), x + 118, y + 66, 120)
    g.font = 'bold 12px Arial, sans-serif'
    g.fillStyle = '#536780'
    drawModelText(g, tForLanguage('en', 'printed_gate_present_ticket'), x + 118, y + 95, 120)

    // Bottom orange trim strip.
    g.fillStyle = '#ec8917'
    g.fillRect(x, y + rh - 12, rw, 12)
  }

  // 2) Bottom-left: Backlit optical QR scanner glass window (u: 0.04..0.46, v: 0.04..0.34 -> px x:10..118, y:169..246)
  {
    const x = 10, y = 169, rw = 108, rh = 77
    const grad = g.createLinearGradient(x, y, x, y + rh)
    grad?.addColorStop(0, '#c6e4fa')
    grad?.addColorStop(0.5, '#f2faff')
    grad?.addColorStop(1, '#a9d2f2')
    g.fillStyle = grad ?? '#dcf0ff'
    g.fillRect(x, y, rw, rh)
    // Inner subtle optical bevel frame.
    g.strokeStyle = '#3c7fc4'
    g.lineWidth = 4
    g.strokeRect(x + 4, y + 4, rw - 8, rh - 8)
    // 4 cyan-blue targeting corner brackets.
    g.strokeStyle = '#1968b8'
    g.lineWidth = 3.5
    const b = 14
    const drawCorner = (cx: number, cy: number, sx: number, sy: number) => {
      g.beginPath()
      g.moveTo(cx + sx * b, cy)
      g.lineTo(cx, cy)
      g.lineTo(cx, cy + sy * b)
      g.stroke()
    }
    drawCorner(x + 14, y + 13, 1, 1)
    drawCorner(x + rw - 14, y + 13, -1, 1)
    drawCorner(x + 14, y + rh - 13, 1, -1)
    drawCorner(x + rw - 14, y + rh - 13, -1, -1)
    // Center recessed optical camera lens eye.
    g.fillStyle = '#1b2736'
    g.beginPath(); g.arc(x + rw * 0.5, y + rh * 0.5, 10, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#4ea3e0'
    g.beginPath(); g.arc(x + rw * 0.5 - 2.5, y + rh * 0.5 - 2.5, 3, 0, Math.PI * 2); g.fill()
  }

  // 3) Bottom-right: Modern dark optical sensor bar (u: 0.52..0.96, v: 0.06..0.32 -> px x:133..246, y:174..241)
  {
    const x = 133, y = 174, rw = 113, rh = 67
    g.fillStyle = '#12161d'
    g.fillRect(x, y, rw, rh)
    g.strokeStyle = '#334252'
    g.lineWidth = 3
    g.strokeRect(x + 3, y + 3, rw - 6, rh - 6)
    g.fillStyle = '#1d2734'
    g.beginPath(); g.arc(x + rw * 0.5, y + rh * 0.5, 15, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#2688c8'
    g.beginPath(); g.arc(x + rw * 0.5, y + rh * 0.5, 6, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#38e67a'
    g.beginPath(); g.arc(x + 24, y + rh * 0.5, 4.5, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#38e67a'
    g.beginPath(); g.arc(x + rw - 24, y + rh * 0.5, 4.5, 0, Math.PI * 2); g.fill()
  }
}

function makeCanvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = false): THREE.CanvasTexture | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d') as CanvasRenderingContext2D | null
  if (!g) return null
  draw(g)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping
    tex.wrapT = THREE.RepeatWrapping
  }
  return tex
}

const cache = new WeakMap<ModelMaterials, GateMaterialKit>()

/** Shared, lifecycle-managed PBR material kit for fare gates (disposed with `ModelMaterials`). */
export function gateMaterialKit(mats: ModelMaterials): GateMaterialKit {
  const existing = cache.get(mats)
  if (existing) return existing

  const concourseEnv = createConcourseReflection()
  const rubberGrain = makeCanvasTex(128, 128, (g) => drawRubberMicroGrain(g, 128, 128), true)
  if (rubberGrain) rubberGrain.repeat.set(3, 3)
  const decalTex = makeCanvasTex(512, 512, (g) => drawGateDecalAtlas(g, 512, 512), false)
  const screenTex = makeCanvasTex(256, 256, (g) => drawGateScreenAtlas(g, 256, 256), false)

  const steel = createCommonStainless('brushed304', { name: 'gateSteel', color: 0xb7bdc4 })
  const chrome = createCommonStainless('chrome', { name: 'gateChrome', color: 0xdde3ea })
  const seam = new THREE.MeshStandardMaterial({
    name: 'gateSeam',
    color: 0x14171d,
    roughness: 0.90,
    metalness: 0.05,
  })
  const sensor = new THREE.MeshStandardMaterial({
    name: 'gateSensor',
    color: 0x10131a,
    roughness: 0.14,
    metalness: 0.10,
    envMap: concourseEnv,
    envMapIntensity: 1.05,
  })
  const rubberBlack = new THREE.MeshStandardMaterial({
    name: 'gateRubberBlack',
    color: 0x1a1d22,
    roughness: 0.84,
    metalness: 0.0,
    envMap: concourseEnv,
    envMapIntensity: 0.25,
  })
  const navy = new THREE.MeshStandardMaterial({
    name: 'gateNavy',
    color: C.gateNavy,
    roughness: 0.44,
    metalness: 0.04,
    envMap: concourseEnv,
    envMapIntensity: 0.45,
  })
  const blue = new THREE.MeshStandardMaterial({
    name: 'gateBlue',
    color: C.blue,
    roughness: 0.40,
    metalness: 0.06,
    envMap: concourseEnv,
    envMapIntensity: 0.50,
  })
  const capDark = new THREE.MeshStandardMaterial({
    name: 'gateCapDark',
    color: C.darkSteel,
    roughness: 0.46,
    metalness: 0.08,
    envMap: concourseEnv,
    envMapIntensity: 0.45,
  })
  const bezel = new THREE.MeshStandardMaterial({
    name: 'gateBezel',
    color: 0x171a20,
    roughness: 0.24,
    metalness: 0.08,
    envMap: concourseEnv,
    envMapIntensity: 0.72,
  })
  const whiteTrim = new THREE.MeshStandardMaterial({
    name: 'gateWhite',
    color: C.white,
    roughness: 0.42,
    metalness: 0.04,
    envMap: concourseEnv,
    envMapIntensity: 0.35,
  })
  const decal = new THREE.MeshStandardMaterial({
    name: 'gateDecal',
    color: 0xffffff,
    map: decalTex,
    roughness: 0.34,
    metalness: 0.02,
    envMap: concourseEnv,
    envMapIntensity: 0.32,
  })
  const screen = new THREE.MeshBasicMaterial({
    name: 'gateScreen',
    color: 0xffffff,
    map: screenTex,
  })
  const wingGuangzhou = new THREE.MeshStandardMaterial({
    name: 'gateWing',
    color: C.gateRed,
    map: rubberGrain,
    roughness: 0.80,
    metalness: 0.0,
    envMap: concourseEnv,
    envMapIntensity: 0.34,
    side: THREE.DoubleSide,
  })

  const kit: GateMaterialKit = {
    concourseEnv,
    rubberGrain,
    steel,
    chrome,
    seam,
    sensor,
    rubberBlack,
    navy,
    blue,
    capDark,
    bezel,
    whiteTrim,
    decal,
    screen,
    wingGuangzhou,
  }
  cache.set(mats, kit)

  onDisposeModelMaterials(mats, () => {
    concourseEnv.dispose()
    rubberGrain?.dispose()
    decalTex?.dispose()
    screenTex?.dispose()
    for (const mat of [
      steel, chrome, seam, sensor, rubberBlack, navy, blue, capDark, bezel, whiteTrim, decal, screen, wingGuangzhou,
    ]) {
      mat.dispose()
    }
    cache.delete(mats)
  })
  return kit
}

/** Map a `PlaneGeometry` onto a specific normalized UV rectangle in an atlas. */
export function gateAtlasPlane(width: number, height: number, cell: GateUvCell): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(width, height)
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(
      i,
      cell.u0 + uv.getX(i) * (cell.u1 - cell.u0),
      cell.v0 + uv.getY(i) * (cell.v1 - cell.v0),
    )
  }
  return geo
}

/** Map a `CircleGeometry` onto a specific normalized UV square in an atlas. */
export function gateAtlasCircle(radius: number, segments: number, cell: GateUvCell): THREE.CircleGeometry {
  const geo = new THREE.CircleGeometry(radius, segments)
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(
      i,
      cell.u0 + uv.getX(i) * (cell.u1 - cell.u0),
      cell.v0 + uv.getY(i) * (cell.v1 - cell.v0),
    )
  }
  return geo
}

/**
 * Crease-angle area-weighted vertex normal smoother for non-indexed geometries.
 * Keeps planar front/back faces razor flat while turning multi-segment bevel fillets
 * (such as the rounded elastomer rubber wing edges) buttery smooth under lighting.
 */
export function smoothNormalsByAngle(geo: THREE.BufferGeometry, maxAngleDeg = 55): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  if (!pos || pos.count === 0) return
  const index = geo.getIndex()
  const triCount = index ? index.count / 3 : pos.count / 3
  const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3()
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3()
  const cosLimit = Math.cos((maxAngleDeg * Math.PI) / 180)

  const faceNormals = new Float32Array(triCount * 3)
  const buckets = new Map<string, number[]>()
  const keyOf = (i: number): string =>
    `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`

  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
    vA.fromBufferAttribute(pos, i0)
    vB.fromBufferAttribute(pos, i1)
    vC.fromBufferAttribute(pos, i2)
    e1.subVectors(vB, vA)
    e2.subVectors(vC, vA)
    fn.crossVectors(e1, e2) // area-weighted normal
    const len = fn.length()
    if (len > 1e-12) {
      faceNormals[t * 3] = fn.x
      faceNormals[t * 3 + 1] = fn.y
      faceNormals[t * 3 + 2] = fn.z
    }
    for (const idx of [i0, i1, i2]) {
      const k = keyOf(idx)
      let list = buckets.get(k)
      if (!list) { list = []; buckets.set(k, list) }
      list.push(t)
    }
  }

  const out = new Float32Array(pos.count * 3)
  const selfN = new THREE.Vector3(), otherN = new THREE.Vector3(), acc = new THREE.Vector3()
  for (let t = 0; t < triCount; t++) {
    selfN.set(faceNormals[t * 3]!, faceNormals[t * 3 + 1]!, faceNormals[t * 3 + 2]!)
    const selfLen = selfN.length()
    if (selfLen < 1e-12) continue
    const sx = selfN.x / selfLen, sy = selfN.y / selfLen, sz = selfN.z / selfLen
    for (let c = 0; c < 3; c++) {
      const idx = index ? index.getX(t * 3 + c) : t * 3 + c
      const list = buckets.get(keyOf(idx))!
      acc.set(0, 0, 0)
      for (let j = 0; j < list.length; j++) {
        const nt = list[j]!
        otherN.set(faceNormals[nt * 3]!, faceNormals[nt * 3 + 1]!, faceNormals[nt * 3 + 2]!)
        const oLen = otherN.length()
        if (oLen < 1e-12) continue
        const dot = (sx * otherN.x + sy * otherN.y + sz * otherN.z) / oLen
        if (dot >= cosLimit) acc.add(otherN)
      }
      const aLen = acc.length()
      if (aLen > 1e-12) {
        out[idx * 3] = acc.x / aLen
        out[idx * 3 + 1] = acc.y / aLen
        out[idx * 3 + 2] = acc.z / aLen
      } else {
        out[idx * 3] = sx
        out[idx * 3 + 1] = sy
        out[idx * 3 + 2] = sz
      }
    }
  }
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(out, 3))
}

/**
 * Molded elastomer rubber wing flap with full 3D rounded fillet edges (`bevelSegments: 4`)
 * and a smoothly rounded leading nose tip. Exact local reach `[0, fullW - 0.006]` so closed
 * pairs meet cleanly with a 12 mm safety gap and `setGateWing` / Unity `OpeningModuleViews`
 * animate identically.
 */
export function createFilletedWingGeometry(fullW: number, sign: 1 | -1): THREE.BufferGeometry {
  const w = fullW - 0.006
  const bevelSize = 0.010
  const bevelThickness = 0.011
  const coreDepth = 0.016 // total cushion thickness = 0.016 + 2 * 0.011 = 0.038 m (38 mm)

  // Inner 2D silhouette inset by `bevelSize` on every edge so the beveled outer boundary
  // lands cleanly on `x in [0, w]` and `height in [-0.215, +0.215]`.
  const x0 = bevelSize
  const xMax = w - bevelSize
  const yBot = -0.215 + bevelSize
  const yTopRoot = 0.195 - bevelSize
  const yNoseMid = 0.125
  const flap = new THREE.Shape()
  flap.moveTo(x0, yBot)
  flap.lineTo(x0 + (xMax - x0) * 0.34, yBot)
  // Rounded lower knee corner transitioning to the swept angled underside.
  flap.quadraticCurveTo(x0 + (xMax - x0) * 0.44, yBot + 0.006, x0 + (xMax - x0) * 0.48, yBot + 0.048)
  // Swept lower diagonal leading up to the smoothly filleted nose tip.
  flap.lineTo(xMax - 0.018, yNoseMid - 0.030)
  // Rounded nose tip arc (smooth cushion fillet where passengers pass).
  flap.quadraticCurveTo(xMax + 0.004, yNoseMid + 0.006, xMax - 0.016, yNoseMid + 0.034)
  // Gently arched upper shoulder back to the cabinet pocket root.
  flap.quadraticCurveTo(x0 + (xMax - x0) * 0.56, 0.216 - bevelSize, x0, yTopRoot)
  flap.closePath()

  const geom = new THREE.ExtrudeGeometry(flap, {
    depth: coreDepth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments: 3,
    curveSegments: 10,
  })

  // Measure actual beveled X extent and normalize strictly into `[0, w]` (protecting exact 12 mm gap).
  const pos = geom.getAttribute('position') as THREE.BufferAttribute
  let minRawX = Infinity, maxRawX = -Infinity
  let minRawZ = Infinity, maxRawZ = -Infinity
  for (let i = 0; i < pos.count; i++) {
    const rx = pos.getX(i), rz = pos.getZ(i)
    if (rx < minRawX) minRawX = rx
    if (rx > maxRawX) maxRawX = rx
    if (rz < minRawZ) minRawZ = rz
    if (rz > maxRawZ) maxRawZ = rz
  }
  const spanX = Math.max(1e-6, maxRawX - minRawX)
  const midZ = (minRawZ + maxRawZ) * 0.5

  // Map 2D shape (reach, height) + extrusion thickness -> gate local (x, y, z).
  const uv = geom.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const reach = ((pos.getX(i) - minRawX) / spanX) * w
    const height = pos.getY(i)
    const thickness = pos.getZ(i) - midZ
    pos.setXYZ(i, sign * (reach - fullW * 0.5), thickness, height)
    if (uv) uv.setXY(i, reach * 3.0, (height + 0.22) * 3.0)
  }

  // Flip winding when sign === -1 so outward normals stay outward-facing.
  if (sign === -1) {
    const idx = geom.getIndex()
    if (idx) {
      for (let i = 0; i < idx.count; i += 3) {
        const b = idx.getX(i + 1)
        idx.setX(i + 1, idx.getX(i + 2))
        idx.setX(i + 2, b)
      }
    } else {
      for (let i = 0; i < pos.count; i += 3) {
        for (const attr of [pos, uv]) {
          if (!attr) continue
          const bx = attr.getX(i + 1), by = attr.getY(i + 1), bz = attr.itemSize > 2 ? attr.getZ(i + 1) : 0
          const cx = attr.getX(i + 2), cy = attr.getY(i + 2), cz = attr.itemSize > 2 ? attr.getZ(i + 2) : 0
          if (attr.itemSize > 2) {
            attr.setXYZ(i + 1, cx, cy, cz)
            attr.setXYZ(i + 2, bx, by, bz)
          } else {
            attr.setXY(i + 1, cx, cy)
            attr.setXY(i + 2, bx, by)
          }
        }
      }
    }
  }

  smoothNormalsByAngle(geom, 58)
  geom.computeBoundingBox()
  geom.computeBoundingSphere()
  return geom
}

/**
 * Normalize planar box/extrude UVs to consistent physical metre scale (`1.5×` per metre)
 * so brushed SUS304 stainless grain aligns horizontally across every panel with zero stretch.
 */
export function applyMetricSteelUvs(geo: THREE.BufferGeometry, scale = 1.6): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute
  if (!pos || !norm) return
  const uvs = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const nx = Math.abs(norm.getX(i)), ny = Math.abs(norm.getY(i)), nz = Math.abs(norm.getZ(i))
    if (nx >= ny && nx >= nz) {
      // Side walls: horizontal brushing runs along length (y).
      uvs[i * 2] = y * scale
      uvs[i * 2 + 1] = z * scale
    } else if (nz >= nx && nz >= ny) {
      // Top deck: longitudinal brushing runs along length (y).
      uvs[i * 2] = y * scale
      uvs[i * 2 + 1] = x * scale
    } else {
      // Front/rear aprons: brushing runs across width (x).
      uvs[i * 2] = x * scale
      uvs[i * 2 + 1] = z * scale
    }
  }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
}
