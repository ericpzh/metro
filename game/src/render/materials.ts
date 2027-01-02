// Procedural material detail — PLAN.md §2.3 item 4 and §4.3. No image files,
// no GLB: every finish in `sim/finishes.ts` is drawn into a small canvas at
// load and repeated per metre. The renderer reads the same table the sim reads,
// so a finish cannot look like one thing and behave like another.

import * as THREE from 'three'
import { AGGREGATE_METRES, AGGREGATE_RESOLUTION, aggregateSampler, isAggregateLook } from './aggregateFinish.ts'
import { MARBLE_METRES, MARBLE_RESOLUTION, isMarbleLook, marbleSampler } from './marbleFinish.ts'
import { MarbleTileMaterial } from './marbleRelief.ts'
import { createCommonStainless } from './commonMaterials.ts'
import { TriangularLatticeMaterial } from './ceilingLattice.ts'
import { MetalStripCeilingMaterial } from './ceilingStrips.ts'
import { ConcreteFormworkMaterial } from './concreteFormwork.ts'
import { BaffleCeilingMaterial, CeramicTileMaterial, PanelReliefMaterial, type PanelReliefConfig } from './finishRelief.ts'
import { ROOF_GRAIN_METRES, ROOF_GRAIN_RESOLUTION, isRoofLook, roofGrainSampler } from './roofFinish.ts'
import { AluzincRoofMaterial, RoofTileMaterial } from './roofRelief.ts'
import { DEFAULT_FINISH, FINISH_LIST, RAMP_SOFFIT_FINISH, finishBaseId, finishDef, finishTint, type FinishDef } from '../sim/finishes.ts'
import type { Cell, FinishId, Module, StationData } from '../sim/types.ts'

const STOCK_FINISHES: ReadonlySet<FinishId> = new Set<FinishId>([
  ...FINISH_LIST.map((f) => f.id),
  ...Object.values(DEFAULT_FINISH),
  RAMP_SOFFIT_FINISH,
])

export const METAL_STRIP_TILE_METRES = 4
export const ROAD_ASPHALT_TILE_METRES = 6
export const CERAMIC_TILE_COLS = 16
export const CERAMIC_TILE_ROWS = 4

export function isStockFinish(id: FinishId): boolean {
  return STOCK_FINISHES.has(id)
}

export function cellHasCustomFinish(cell: Cell): boolean {
  if (!cell.finish) return false
  for (const id of Object.values(cell.finish)) {
    if (id && !STOCK_FINISHES.has(id)) return true
  }
  return false
}

export function moduleHasCustomFinish(mod: Module): boolean {
  if ((mod.type === 'stair' || mod.type === 'roof' || mod.type === 'pillar') && mod.cfg.finish && !STOCK_FINISHES.has(mod.cfg.finish)) return true
  if (mod.type === 'roof' && mod.cfg.bottomFinish && !STOCK_FINISHES.has(mod.cfg.bottomFinish)) return true
  if (mod.type === 'track') {
    if (mod.cfg.bridgeFinish && !STOCK_FINISHES.has(mod.cfg.bridgeFinish)) return true
    if (mod.cfg.tunnelFinish && !STOCK_FINISHES.has(mod.cfg.tunnelFinish)) return true
    for (const id of Object.values(mod.cfg.surfaceFinishes ?? {})) {
      if (id && !STOCK_FINISHES.has(id)) return true
    }
  }
  return false
}

function canvas(size: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const g = c.getContext('2d') as CanvasRenderingContext2D
  return { c, g }
}

function tex(c: HTMLCanvasElement, repeat: number, aniso = true): THREE.Texture {
  const t = new THREE.CanvasTexture(c)
  t.wrapS = THREE.RepeatWrapping
  t.wrapT = THREE.RepeatWrapping
  t.repeat.set(repeat, repeat)
  if (aniso) t.anisotropy = 4
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function aggregateCanvas(look: 'concrete' | 'granite', tint: number): HTMLCanvasElement {
  const size = AGGREGATE_RESOLUTION
  const { c, g } = canvas(size)
  const pixels = g.createImageData(size, size)
  const sample = aggregateSampler(look, tint)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    sample(pixels.data, (y * size + x) * 4, x + 0.5, y + 0.5)
  }
  g.putImageData(pixels, 0, 0)
  return c
}

function marbleCanvas(tint: number): HTMLCanvasElement {
  const size = MARBLE_RESOLUTION
  const { c, g } = canvas(size)
  const pixels = g.createImageData(size, size)
  const sample = marbleSampler(tint)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    sample(pixels.data, (y * size + x) * 4, x + 0.5, y + 0.5)
  }
  g.putImageData(pixels, 0, 0)
  return c
}

function roofGrainCanvas(look: 'aluzinc' | 'roof-tile', tint: number): HTMLCanvasElement {
  const size = ROOF_GRAIN_RESOLUTION
  const { c, g } = canvas(size)
  const pixels = g.createImageData(size, size)
  const sample = roofGrainSampler(look, tint)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    sample(pixels.data, (y * size + x) * 4, x + 0.5, y + 0.5)
  }
  g.putImageData(pixels, 0, 0)
  return c
}

/** Dark polished stone with flowing pale veins, periodic across both texture edges. */
function obsidianCanvas(): HTMLCanvasElement {
  const { c, g } = canvas(256)
  const pixels = g.createImageData(256, 256)
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const i = (y * 256 + x) * 4
    const pixel = obsidianPixelAt(x, y)
    pixels.data[i] = pixel[0]
    pixels.data[i + 1] = pixel[1]
    pixels.data[i + 2] = pixel[2]
    pixels.data[i + 3] = 255
  }
  g.putImageData(pixels, 0, 0)
  return c
}

/** The polished-stone grain is periodic, so adjacent repeated tiles meet cleanly. */
export function obsidianPixelAt(x: number, y: number, size = 256): readonly [number, number, number] {
  const u = x / size * Math.PI * 2, v = y / size * Math.PI * 2
  const bend = Math.sin(u + Math.sin(v)) * 1.7 + Math.sin(2 * u - v) * 0.45
  const phase = v * 2 + bend
  const grain = Math.sin(u * 17 + v * 31) * 5 + Math.sin(u * 43 - v * 19) * 4
  const ripple = Math.sin(phase * 21 + Math.sin(u * 5) * 2) * 5
  const vein = Math.pow(Math.max(0, Math.cos(phase + Math.sin(u * 9 + v * 7) * 0.08)), 24)
  const fineVein = Math.pow(Math.max(0, Math.cos(phase * 3 + Math.sin(u * 4) * 0.2)), 90) * 0.2
  const light = Math.min(1, vein + fineVein)
  return [38 + grain + ripple + light * 181, 41 + grain + ripple + light * 170, 40 + grain + ripple + light * 148]
}

/** Square floor tile with grout joints. */
function tileCanvas(colour: number): HTMLCanvasElement {
  const { c, g } = canvas(128)
  const base = new THREE.Color(colour)
  g.fillStyle = `#${base.getHexString()}`
  g.fillRect(0, 0, 128, 128)
  g.strokeStyle = 'rgba(90,96,104,0.55)'
  g.lineWidth = 2
  for (let i = 0; i <= 128; i += 64) {
    g.beginPath()
    g.moveTo(i, 0)
    g.lineTo(i, 128)
    g.moveTo(0, i)
    g.lineTo(128, i)
    g.stroke()
  }
  return c
}

/** Track bed — dark ballast / slab. Not walkable (§4.3). */
function trackCanvas(): HTMLCanvasElement {
  const { c, g } = canvas(128)
  g.fillStyle = '#2c313a'
  g.fillRect(0, 0, 128, 128)
  for (let i = 0; i < 2000; i++) {
    const v = 24 + Math.floor(Math.random() * 34)
    g.fillStyle = `rgba(${v},${v},${v + 6},0.7)`
    g.fillRect(Math.floor(Math.random() * 128), Math.floor(Math.random() * 128), 2, 2)
  }
  return c
}

/** Flat painted plaster. */
function plasterCanvas(colour: number): HTMLCanvasElement {
  const { c, g } = canvas(64)
  const base = new THREE.Color(colour)
  g.fillStyle = `#${base.getHexString()}`
  g.fillRect(0, 0, 64, 64)
  for (let i = 0; i < 500; i++) {
    const v = Math.random() < 0.5 ? 0.04 : -0.04
    g.fillStyle = v > 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)'
    g.fillRect(Math.floor(Math.random() * 64), Math.floor(Math.random() * 64), 2, 2)
  }
  return c
}

/** Glossy coloured enamel wall panel with visible seams. */
function enamelCanvas(colour: number): HTMLCanvasElement {
  const { c, g } = canvas(128)
  const base = new THREE.Color(colour)
  g.fillStyle = `#${base.getHexString()}`
  g.fillRect(0, 0, 128, 128)
  const grad = g.createLinearGradient(0, 0, 0, 128)
  grad.addColorStop(0, 'rgba(255,255,255,0.22)')
  grad.addColorStop(0.5, 'rgba(255,255,255,0.02)')
  grad.addColorStop(1, 'rgba(0,0,0,0.16)')
  g.fillStyle = grad
  g.fillRect(0, 0, 128, 128)
  g.fillStyle = 'rgba(0,0,0,0.28)'
  g.fillRect(0, 0, 2, 128)
  g.fillRect(0, 0, 128, 2)
  g.fillStyle = 'rgba(255,255,255,0.18)'
  g.fillRect(2, 2, 1, 126)
  return c
}

/** Deterministic hash in [0, 1) for per-tile kiln variation without touching Math.random. */
function tileHash(col: number, row: number): number {
  let h = (Math.imul(col + 17, 374761393) + Math.imul(row + 31, 668265263)) >>> 0
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Vertical glazed ceramic strip tiles (16×4 per 1 m², 62.5 × 250 mm) with dark recessed grout. */
function ceramicCanvas(colour: number): HTMLCanvasElement {
  const size = 512
  const { c, g } = canvas(size)
  const pixels = g.createImageData(size, size)
  const data = pixels.data
  const br = (colour >> 16) & 0xff
  const bg = (colour >> 8) & 0xff
  const bb = colour & 0xff
  const tileW = size / CERAMIC_TILE_COLS // 32 px
  const tileH = size / CERAMIC_TILE_ROWS // 128 px
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / tileH)
    const ly = y - row * tileH
    const distY = Math.min(ly, tileH - 1 - ly)
    const hJoint = distY === 0
    const hEdge = !hJoint && distY === 1
    const vNorm = ly / (tileH - 1)
    for (let x = 0; x < size; x++) {
      const col = Math.floor(x / tileW)
      const lx = x - col * tileW
      const distX = Math.min(lx, tileW - 1 - lx)
      const vJoint = distX === 0
      const vEdge = !vJoint && distX === 1
      let shade: number
      if (vJoint || hJoint) {
        shade = 0.24
      } else {
        const kiln = 1 + (tileHash(col, row) - 0.5) * 0.065
        const uNorm = lx / (tileW - 1)
        // Gentle glaze cushion highlight across tile width + slight vertical sheen.
        const pillow = 1 - 0.045 * Math.pow((uNorm - 0.5) * 2, 2)
        const sheen = 1 + 0.035 * (0.5 - vNorm)
        const bevel = hEdge ? 0.78 : vEdge ? 0.84 : 1
        shade = kiln * pillow * sheen * bevel
      }
      const i = (y * size + x) * 4
      data[i] = Math.max(0, Math.min(255, Math.round(br * shade)))
      data[i + 1] = Math.max(0, Math.min(255, Math.round(bg * shade)))
      data[i + 2] = Math.max(0, Math.min(255, Math.round(bb * shade)))
      data[i + 3] = 255
    }
  }
  g.putImageData(pixels, 0, 0)
  return c
}

/** White linear baffle ceiling. */
function baffleCanvas(crosswise: boolean): HTMLCanvasElement {
  const { c, g } = canvas(128)
  g.fillStyle = '#e8ebef'
  g.fillRect(0, 0, 128, 128)
  for (let y = 0; y < 128; y += 8) {
    g.fillStyle = y % 16 === 0 ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.35)'
    if (crosswise) g.fillRect(0, y, 128, 1)
    else g.fillRect(y, 0, 1, 128)
  }
  g.fillStyle = 'rgba(0,0,0,0.05)'
  g.fillRect(0, 0, 128, 128)
  return c
}

/**
 * Real-life metro sparse-and-dense metal strip ceiling (4 m × 4 m tile, 1024 px).
 * Matches `ceilingStrips.ts` and Unity `StationFinishRelief.hlsl` (profiles 11/12):
 * 2.0 m dense 6-strip cassette bay + 0.18 m 3-vane HVAC slot diffuser + 1.70 m
 * sparse open aluminum box-beam grid over a dark structural MEP plenum.
 */
function metalStripCanvas(tint: number, crosswise: boolean): HTMLCanvasElement {
  const size = 1024
  const pxPerM = size / METAL_STRIP_TILE_METRES
  const { c, g } = canvas(size)
  const base = new THREE.Color(tint)
  const beamCol = base.clone().multiplyScalar(1.02).getStyle()
  const beamEdge = base.clone().multiplyScalar(0.76).getStyle()
  const panelStyle = (s: number) => base.clone().multiplyScalar(s).getStyle()

  // Helper drawing rectangles in (px, py) metres with `crosswise` swapping axes.
  const rectM = (x0: number, y0: number, w: number, h: number) => {
    const u0 = x0 * pxPerM
    const v0 = y0 * pxPerM
    const uw = w * pxPerM
    const vh = h * pxPerM
    if (crosswise) {
      g.fillRect(v0, size - (u0 + uw), vh, uw)
    } else {
      g.fillRect(u0, size - (v0 + vh), uw, vh)
    }
  }

  // Deep matte dark structural plenum background.
  g.fillStyle = '#0e1116'
  g.fillRect(0, 0, size, size)

  // Subtle dark plenum structural soffit ribs, cable tray, conduits & hanger rails in sparse bay.
  g.fillStyle = '#151921'
  for (let bay = 0; bay < 2; bay++) {
    rectM(2.245, bay * 2 + 0.45, 1.755, 0.22)
  }
  // Dark steel MEP cable tray (x ∈ [2.86, 3.16]) with transverse rungs.
  g.fillStyle = '#171c25'
  rectM(2.86, 0, 0.30, 4.0)
  g.fillStyle = '#222834'
  rectM(2.86, 0, 0.024, 4.0)
  rectM(3.136, 0, 0.024, 4.0)
  for (let r = 0; r < 16; r++) rectM(2.884, r * 0.25 + 0.09, 0.252, 0.035)
  // Two overhead dark galvanized conduit pipes (x = 2.52, 3.58).
  for (const cx of [2.52, 3.58]) {
    g.fillStyle = '#1b2029'
    rectM(cx - 0.024, 0, 0.048, 4.0)
    g.fillStyle = '#2a303c'
    rectM(cx - 0.010, 0, 0.020, 4.0)
  }
  // Overhead dark unistrut hanger cross-runners every 1.0 m (offset 0.5 m).
  g.fillStyle = '#1e242e'
  for (let i = 0; i < 4; i++) rectM(2.245, i + 0.476, 1.755, 0.048)

  // Dense bay recessed backing & 6 closely-spaced wide metal strip panels per 2.0 m bay.
  for (let bay = 0; bay < 2; bay++) {
    const by = bay * 2
    g.fillStyle = '#161a21'
    rectM(0.035, by + 0.035, 1.930, 1.930)
    for (let s = 0; s < 6; s++) {
      const sy = by + 0.079 + s * 0.310
      const shade = 0.87 + (((bay * 5 + s * 3) % 5) - 2) * 0.012
      // Folded return shadow edge.
      g.fillStyle = '#262b33'
      rectM(0.056, sy - 0.004, 1.888, 0.300)
      // Main powder-coated aluminum strip panel face.
      g.fillStyle = panelStyle(shade)
      rectM(0.060, sy, 1.880, 0.292)
      // Subtle folded edge bevel shade along seam boundaries.
      g.fillStyle = panelStyle(shade * 0.91)
      rectM(0.060, sy, 1.880, 0.008)
      rectM(0.060, sy + 0.284, 1.880, 0.008)
      // Subtle micro-ribbed acoustic grain lines.
      g.fillStyle = panelStyle(shade * 0.968)
      for (let rib = 1; rib < 18; rib++) {
        rectM(0.064, sy + rib * (0.292 / 18), 1.872, 0.004)
      }
    }
  }

  // Linear HVAC slot diffuser channel (x ∈ [2.035, 2.217]) with 3 crisp silver vanes.
  g.fillStyle = '#090b0f'
  rectM(2.035, 0, 0.182, 4.0)
  g.fillStyle = panelStyle(0.92)
  for (let v = 1; v <= 3; v++) {
    const vx = 2.035 + v * 0.0455 - 0.0055
    rectM(vx, 0, 0.011, 4.0)
  }

  // Foreground structural aluminum carrier beams + sparse open-grid bars (z = 0).
  const drawBeamX = (cx: number, w: number) => {
    const x0 = cx - w * 0.5
    if (x0 < 0) {
      g.fillStyle = beamEdge
      rectM(0, 0, x0 + w + 0.006, 4.0)
      rectM(4.0 + x0 - 0.006, 0, -x0 + 0.006, 4.0)
      g.fillStyle = beamCol
      rectM(0, 0, x0 + w, 4.0)
      rectM(4.0 + x0, 0, -x0, 4.0)
    } else {
      g.fillStyle = beamEdge
      rectM(x0 - 0.006, 0, w + 0.012, 4.0)
      g.fillStyle = beamCol
      rectM(x0, 0, w, 4.0)
    }
  }
  const drawBeamY = (cy: number, w: number, x0: number, spanX: number) => {
    const y0 = cy - w * 0.5
    if (y0 < 0) {
      g.fillStyle = beamEdge
      rectM(x0, 0, spanX, y0 + w + 0.006)
      rectM(x0, 4.0 + y0 - 0.006, spanX, -y0 + 0.006)
      g.fillStyle = beamCol
      rectM(x0, 0, spanX, y0 + w)
      rectM(x0, 4.0 + y0, spanX, -y0)
    } else {
      g.fillStyle = beamEdge
      rectM(x0, y0 - 0.006, spanX, w + 0.012)
      g.fillStyle = beamCol
      rectM(x0, y0, spanX, w)
    }
  }

  // Transverse carrier beams (main at y = 0, 2 across dense & sparse; mid-bay at y = 1, 3 in sparse).
  for (const cy of [0.0, 2.0]) {
    drawBeamY(cy, 0.070, 0.0, 2.035)
    drawBeamY(cy, 0.070, 2.217, 1.783)
  }
  for (const cy of [1.0, 3.0]) {
    drawBeamY(cy, 0.058, 2.245, 1.755)
  }
  // Longitudinal main carrier beams & 3 interior sparse open-grid bars.
  drawBeamX(0.000, 0.070)
  drawBeamX(2.000, 0.070)
  drawBeamX(2.245, 0.056)
  drawBeamX(2.696, 0.058)
  drawBeamX(3.119, 0.058)
  drawBeamX(3.542, 0.058)
  return c
}

/** Normal-incidence tile for the metric lattice, also used on non-ceiling faces. */
function latticeCanvas(tint: number, crosswise: boolean): HTMLCanvasElement {
  const size = 256
  const { c, g } = canvas(size)
  g.fillStyle = '#222327'
  g.fillRect(0, 0, size, size)
  g.strokeStyle = new THREE.Color(tint).getStyle()
  g.lineWidth = size * 0.048
  g.strokeRect(0, 0, size, size)
  g.beginPath()
  if (crosswise) {
    g.moveTo(-size, -size)
    g.lineTo(2 * size, 2 * size)
    g.moveTo(-size, 0)
    g.lineTo(size, 2 * size)
    g.moveTo(0, -size)
    g.lineTo(2 * size, size)
  } else {
    g.moveTo(-size, 2 * size)
    g.lineTo(2 * size, -size)
    // Extend the two neighbouring diagonals into the wrapped corners.
    g.moveTo(-size, size)
    g.lineTo(size, -size)
    g.moveTo(0, 2 * size)
    g.lineTo(2 * size, 0)
  }
  g.stroke()
  return c
}

/** Dark soil / world outside. */
function soilCanvas(): HTMLCanvasElement {
  const { c, g } = canvas(128)
  g.fillStyle = '#232a34'
  g.fillRect(0, 0, 128, 128)
  for (let i = 0; i < 1400; i++) {
    const v = 26 + Math.floor(Math.random() * 26)
    g.fillStyle = `rgba(${v},${v + 4},${v + 10},0.5)`
    g.fillRect(Math.floor(Math.random() * 128), Math.floor(Math.random() * 128), 2, 2)
  }
  return c
}

/** Brushed stainless. */
function metalCanvas(): HTMLCanvasElement {
  const { c, g } = canvas(64)
  g.fillStyle = '#9aa2ab'
  g.fillRect(0, 0, 64, 64)
  for (let i = 0; i < 900; i++) {
    const y = Math.floor(Math.random() * 64)
    const v = 140 + Math.floor(Math.random() * 70)
    g.fillStyle = `rgba(${v},${v + 4},${v + 8},0.25)`
    g.fillRect(0, y, 64, 1)
  }
  return c
}

/**
 * Dark brushed steel in the finish's own tint — the 楼梯 / 扶梯 soffit and the ground
 * a truss hangs into. `metalCanvas` is a fixed light stainless, so 钢板 carries its
 * colour in the tint like the concrete and enamel looks do.
 */
function steelCanvas(colour: number): HTMLCanvasElement {
  const { c, g } = canvas(64)
  const r = (colour >> 16) & 0xff
  const gr = (colour >> 8) & 0xff
  const b = colour & 0xff
  g.fillStyle = `rgb(${r},${gr},${b})`
  g.fillRect(0, 0, 64, 64)
  for (let i = 0; i < 900; i++) {
    const y = Math.floor(Math.random() * 64)
    // A lighter brush line over the base, so the plate reads as rolled steel.
    const v = 0.16 + Math.random() * 0.22
    g.fillStyle = `rgba(${Math.min(255, r + 90)},${Math.min(255, gr + 90)},${Math.min(255, b + 92)},${v.toFixed(2)})`
    g.fillRect(0, y, 64, 1)
  }
  return c
}

/** Natural stone grain and strata, in the palette's reference tones. */
function stoneCanvas(def: FinishDef): HTMLCanvasElement {
  const { c, g } = canvas(256)
  g.fillStyle = `#${def.tint.toString(16).padStart(6, '0')}`
  g.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 10000; i++) {
    const light = Math.random() > 0.5
    const alpha = def.look === 'sandstone' ? 0.22 : 0.07
    g.fillStyle = light ? `rgba(255,255,255,${alpha})` : `rgba(35,30,20,${alpha})`
    g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random(), 1 + Math.random())
  }
  if (def.look === 'marble' || def.look === 'slate') {
    const marble = def.look === 'marble'
    for (let y = -30; y < 290; y += marble ? 12 : 7) {
      g.beginPath()
      for (let x = 0; x <= 256; x += 2) {
        const wave = Math.sin(x / 256 * Math.PI * 2 + y * 0.06) * (marble ? 12 : 3)
          + Math.sin(x / 256 * Math.PI * 6 + y * 0.1) * (marble ? 4 : 1.5)
        if (x === 0) g.moveTo(x, y + wave)
        else g.lineTo(x, y + wave)
      }
      g.strokeStyle = y % 3 === 0 ? 'rgba(255,255,255,0.25)' : 'rgba(65,58,44,0.16)'
      g.lineWidth = marble ? 1 + Math.random() * 4 : 1.5
      g.stroke()
    }
  }
  return c
}

/** Long timber grain with plank seams; softwood is pale, hardwood warm and dark. */
function woodCanvas(def: FinishDef): HTMLCanvasElement {
  const { c, g } = canvas(256)
  g.fillStyle = `#${def.tint.toString(16).padStart(6, '0')}`
  g.fillRect(0, 0, 256, 256)
  for (let x = 0; x < 256; x += 2) {
    g.beginPath()
    for (let y = 0; y <= 256; y += 4) {
      const grain = x + Math.sin(y / 256 * Math.PI * 2 + x * 0.2) * 2
      if (y === 0) g.moveTo(grain, y)
      else g.lineTo(grain, y)
    }
    g.strokeStyle = x % 6 === 0 ? 'rgba(255,232,189,0.14)' : 'rgba(49,24,10,0.18)'
    g.lineWidth = 0.5 + Math.random()
    g.stroke()
  }
  g.fillStyle = 'rgba(35,19,9,0.3)'
  for (let x = 0; x < 256; x += 64) g.fillRect(x, 0, 1, 256)
  return c
}

/** Dark grey-green tactile strip marking the platform edge (§11). */
function tactileCanvas(): HTMLCanvasElement {
  const { c, g } = canvas(64)
  g.fillStyle = '#505b4b'
  g.fillRect(0, 0, 64, 64)
  g.fillStyle = 'rgba(18,26,17,0.55)'
  for (let x = 0; x < 64; x += 8) g.fillRect(x, 0, 2, 64)
  g.fillStyle = 'rgba(255,255,255,0.18)'
  for (let x = 2; x < 64; x += 8) g.fillRect(x, 0, 1, 64)
  return c
}

/** Deterministic seamless crushed-gravel railway ballast texture (256×256, tiles per metre). */
export function drawBallastTexture(g: CanvasRenderingContext2D): void {
  const size = 256
  // Deep shadow gravel base between crushed stones.
  g.fillStyle = '#47494d'
  g.fillRect(0, 0, size, size)
  // Deterministic mulberry32 PRNG so textures never vary across runs.
  let seed = 0x5b411a57
  const rand = (): number => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  // Palette of real crushed granite/basalt ballast stones: dark crevices, mid basalt, cool grey, warm quartz.
  const tones: readonly [number, number, number][] = [
    [76, 78, 82],
    [94, 96, 100],
    [112, 113, 116],
    [130, 129, 127],
    [146, 143, 138],
    [104, 100, 96],
    [66, 68, 73],
    [156, 155, 152],
  ]
  const offsets = [-size, 0, size]
  const drawStone = (x: number, y: number, rx: number, ry: number, rot: number, sides: number, fill: string): void => {
    const radii: number[] = []
    for (let k = 0; k < sides; k++) radii.push(0.72 + rand() * 0.42)
    g.fillStyle = fill
    for (const dx of offsets) {
      for (const dy of offsets) {
        const cx = x + dx
        const cy = y + dy
        if (cx + rx < -4 || cx - rx > size + 4 || cy + ry < -4 || cy - ry > size + 4) continue
        g.beginPath()
        for (let k = 0; k < sides; k++) {
          const a = (k / sides) * Math.PI * 2
          const lx = Math.cos(a) * rx * radii[k]!
          const ly = Math.sin(a) * ry * radii[k]!
          const px = cx + lx * Math.cos(rot) - ly * Math.sin(rot)
          const py = cy + lx * Math.sin(rot) + ly * Math.cos(rot)
          if (k === 0) g.moveTo(px, py)
          else g.lineTo(px, py)
        }
        g.closePath()
        g.fill()
      }
    }
  }
  // Pass 1: coarse dark under-layer stones to create depth and crevices.
  for (let i = 0; i < 650; i++) {
    const x = rand() * size
    const y = rand() * size
    const rx = 4.5 + rand() * 5.5
    const ry = rx * (0.55 + rand() * 0.45)
    const rot = rand() * Math.PI * 2
    const shade = 44 + Math.floor(rand() * 34)
    drawStone(x, y, rx, ry, rot, 5, `rgb(${shade},${shade + 1},${shade + 3})`)
  }
  // Pass 2: main angular crushed ballast stones with shadow drop + bright top facet.
  for (let i = 0; i < 1100; i++) {
    const x = rand() * size
    const y = rand() * size
    const rx = 3.2 + rand() * 5.2
    const ry = rx * (0.52 + rand() * 0.48)
    const rot = rand() * Math.PI * 2
    const sides = rand() < 0.55 ? 5 : 6
    const tone = tones[Math.floor(rand() * tones.length)]!
    const jitter = Math.floor(rand() * 18) - 9
    const r = Math.max(24, Math.min(220, tone[0] + jitter))
    const gr = Math.max(24, Math.min(220, tone[1] + jitter))
    const b = Math.max(24, Math.min(220, tone[2] + jitter))
    // Slight shadow rim beneath each stone for sharp angular relief.
    drawStone(x + 1.1, y + 1.2, rx * 1.02, ry * 1.02, rot, sides, 'rgba(26,28,32,0.55)')
    drawStone(x, y, rx, ry, rot, sides, `rgb(${r},${gr},${b})`)
    // Upper sun-catching crushed crystal facet.
    if (rand() < 0.65) {
      const hr = Math.min(235, r + 26)
      const hg = Math.min(235, gr + 25)
      const hb = Math.min(235, b + 23)
      drawStone(x - rx * 0.16, y - ry * 0.16, rx * 0.46, ry * 0.42, rot, 4, `rgba(${hr},${hg},${hb},0.52)`)
    }
  }
  // Pass 3: fine stone grit & dust speckles.
  for (let i = 0; i < 2400; i++) {
    const v = 50 + Math.floor(rand() * 135)
    g.fillStyle = `rgba(${v},${v},${v - 2},0.35)`
    g.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), 2, 2)
  }
}

function gravelCanvas(): HTMLCanvasElement {
  const { c, g } = canvas(256)
  drawBallastTexture(g)
  return c
}

/** Seamless AC-13 / SMA-13 Chinese urban asphalt texture (512×512, 6 m × 6 m). */
export function drawRoadAsphaltTexture(g: CanvasRenderingContext2D, size = 512): void {
  let s = 0x41535048 | 0
  const rand = (): number => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const img = typeof g.createImageData === 'function' ? g.createImageData(size, size) : null
  if (!img?.data) {
    g.fillStyle = '#3b4047'
    g.fillRect(0, 0, size, size)
    return
  }
  const data = img.data

  const grid = (cells: number): Float32Array =>
    Float32Array.from({ length: cells * cells }, () => rand() * 2 - 1)
  const sampleGrid = (vals: Float32Array, cells: number, x: number, y: number): number => {
    const sx = (x / size) * cells
    const sy = (y / size) * cells
    const ix = Math.floor(sx), iy = Math.floor(sy)
    const fx = sx - ix, fy = sy - iy
    const ux = fx * fx * (3 - 2 * fx)
    const uy = fy * fy * (3 - 2 * fy)
    const m = cells - 1
    const r0 = (iy & m) * cells, r1 = ((iy + 1) & m) * cells
    const c0 = ix & m, c1 = (ix + 1) & m
    const a = vals[r0 + c0]! + (vals[r0 + c1]! - vals[r0 + c0]!) * ux
    const b = vals[r1 + c0]! + (vals[r1 + c1]! - vals[r1 + c0]!) * ux
    return a + (b - a) * uy
  }

  const macro = grid(12)
  const medium = grid(48)
  const fine = grid(192)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const m1 = sampleGrid(macro, 12, x, y)
      const m2 = sampleGrid(medium, 48, x, y)
      const m3 = sampleGrid(fine, 192, x, y)
      const speck = (rand() - 0.5) * 14
      const tone = m1 * 7.5 + m2 * 6.0 + m3 * 8.5 + speck
      const quartz = rand() > 0.968 ? 14 + rand() * 18 : 0
      const pore = rand() < 0.045 ? -(10 + rand() * 12) : 0
      const r = Math.max(24, Math.min(130, 58 + tone + quartz + pore))
      const gr = Math.max(26, Math.min(134, 62 + tone + quartz * 0.96 + pore))
      const b = Math.max(28, Math.min(142, 68 + tone + quartz * 0.92 + pore))
      const idx = (y * size + x) * 4
      data[idx] = r
      data[idx + 1] = gr
      data[idx + 2] = b
      data[idx + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)

  const offsets = [-size, 0, size]
  for (let i = 0; i < 4200; i++) {
    const cx = rand() * size
    const cy = rand() * size
    const w = 1.2 + rand() * 2.4
    const h = 1.0 + rand() * 2.0
    const v = rand() < 0.45 ? 36 + Math.floor(rand() * 18) : 72 + Math.floor(rand() * 34)
    g.fillStyle = `rgba(${v},${v + 2},${v + 5},0.34)`
    for (const dx of offsets) {
      const px = cx + dx
      if (px + w < 0 || px > size) continue
      for (const dy of offsets) {
        const py = cy + dy
        if (py + h < 0 || py > size) continue
        g.fillRect(px, py, w, h)
      }
    }
  }
}

function asphaltCanvas(): HTMLCanvasElement {
  const { c, g } = canvas(512)
  drawRoadAsphaltTexture(g, 512)
  return c
}

/** Soft radial contact-shadow blob, used under modules and the crowd. */
export function contactShadowTexture(): THREE.Texture {
  const { c, g } = canvas(64)
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30)
  grad.addColorStop(0, 'rgba(0,0,0,0.55)')
  grad.addColorStop(0.6, 'rgba(0,0,0,0.22)')
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function canvasFor(def: FinishDef): HTMLCanvasElement {
  switch (def.look) {
    case 'granite':
    case 'concrete':
      return aggregateCanvas(def.look, def.tint)
    case 'obsidian':
      return obsidianCanvas()
    case 'gravel':
      return gravelCanvas()
    case 'asphalt':
      return asphaltCanvas()
    case 'marble':
      return marbleCanvas(def.tint)
    case 'limestone':
    case 'sandstone':
    case 'slate':
      return stoneCanvas(def)
    case 'softwood':
    case 'hardwood':
      return woodCanvas(def)
    case 'tile':
      return tileCanvas(def.tint)
    case 'track':
      return trackCanvas()
    case 'baffle':
      return baffleCanvas(finishBaseId(def.id) === 'ceil.baffle-cross')
    case 'metal-strips':
      return metalStripCanvas(def.tint, finishBaseId(def.id) === 'ceil.metal-strips-cross')
    case 'triangular-lattice':
      return latticeCanvas(def.tint, finishBaseId(def.id) === 'ceil.triangular-lattice-cross')
    case 'metal':
      return steelCanvas(def.tint)
    case 'stainless':
      return metalCanvas()
    case 'steel':
      return steelCanvas(def.tint)
    case 'plaster':
      return plasterCanvas(def.tint)
    case 'enamel':
      return enamelCanvas(def.tint)
    case 'ceramic':
      return ceramicCanvas(def.tint)
    case 'soil':
      return soilCanvas()
    case 'aluzinc':
    case 'roof-tile':
      return roofGrainCanvas(def.look, def.tint)
  }
}

export function finishCanvas(def: FinishDef): HTMLCanvasElement {
  return canvasFor(def)
}

function finishMaterial(def: FinishDef): THREE.MeshStandardMaterial {
  if (def.look === 'stainless') {
    const customTint = finishTint(def.id)
    return createCommonStainless('satinSheet', {
      name: `finish_${def.id}`,
      color: def.tint,
      tint: customTint ?? undefined,
      tileDensity: 2.2,
      vertexColors: true,
      side: def.family === 'ceiling' ? THREE.DoubleSide : THREE.FrontSide,
    })
  }
  const props = finishMaterialProperties(def)
  const aggregate = isAggregateLook(def.look)
  const marble = isMarbleLook(def.look)
  const roof = isRoofLook(def.look)
  const strips = def.look === 'metal-strips'
  const map = tex(canvasFor(def), aggregate ? 1 / AGGREGATE_METRES : marble ? 1 / MARBLE_METRES : roof ? 1 / ROOF_GRAIN_METRES : strips ? 1 / METAL_STRIP_TILE_METRES : def.look === 'gravel' ? 1.35 : def.look === 'asphalt' ? 1 / ROAD_ASPHALT_TILE_METRES : 1)
  if (aggregate || marble || roof || strips || def.look === 'ceramic' || def.look === 'gravel' || def.look === 'asphalt') map.anisotropy = 8
  const baseId = finishBaseId(def.id)
  const panelRelief: PanelReliefConfig | null = baseId === 'ceil.metal'
    ? { mode: 'ceiling', size: [0.6, 1.2], jointWidth: 0.012, depth: 0.012 }
    : baseId === 'wall.enamel'
      ? { mode: 'wall', size: [1, 1], jointWidth: 0.012, depth: 0.008 }
      : baseId === 'floor.tile'
        ? { mode: 'floor', size: [0.5, 0.5], jointWidth: 0.009, depth: 0.004 }
        : null
  const Material = def.look === 'concrete'
    ? ConcreteFormworkMaterial
    : marble
      ? MarbleTileMaterial
      : def.look === 'aluzinc'
        ? AluzincRoofMaterial
        : def.look === 'roof-tile'
          ? RoofTileMaterial
          : def.look === 'baffle'
            ? BaffleCeilingMaterial
            : strips
              ? MetalStripCeilingMaterial
              : def.look === 'triangular-lattice'
                ? TriangularLatticeMaterial
                : def.look === 'ceramic'
                  ? CeramicTileMaterial
                  : panelRelief ? PanelReliefMaterial : THREE.MeshStandardMaterial
  const material = new Material({
    map,
    ...(strips && { bumpMap: map, bumpScale: 0.008 }),
    vertexColors: true,
    // 钢板 is the run's own truss colour: the escalator's dark steel is roughness
    // 0.55 / metalness 0.4 (`PieceBuilder` C.darkSteel), so the filling and the truss
    // it meets read as one surface.
    roughness: props.roughness,
    metalness: props.metalness,
    side: def.family === 'ceiling' ? THREE.DoubleSide : THREE.FrontSide,
  })
  if (material instanceof BaffleCeilingMaterial) {
    material.userData.baffleTint = def.tint
    material.userData.baffleCrosswise = baseId === 'ceil.baffle-cross'
  }
  if (material instanceof MetalStripCeilingMaterial) {
    material.userData.stripTint = def.tint
    material.userData.stripCrosswise = baseId === 'ceil.metal-strips-cross'
  }
  if (material instanceof TriangularLatticeMaterial) {
    material.userData.latticeTint = def.tint
    material.userData.latticeCrosswise = baseId === 'ceil.triangular-lattice-cross'
  }
  if (material instanceof PanelReliefMaterial && panelRelief) {
    material.userData.panelRelief = panelRelief
  }
  return material
}

/** Pure material tuning, shared with renderer tests without a browser canvas. */
export function finishMaterialProperties(def: FinishDef): { roughness: number; metalness: number } {
  if (def.look === 'gravel') return { roughness: 0.96, metalness: 0.02 }
  if (def.look === 'asphalt') return { roughness: 0.94, metalness: 0.0 }
  if (def.look === 'stainless') return { roughness: 0.28, metalness: 0.89 }
  if (def.look === 'aluzinc') return { roughness: 0.32, metalness: 0.24 }
  if (def.look === 'roof-tile') return { roughness: 0.78, metalness: 0.02 }
  if (def.look === 'metal-strips') return { roughness: 0.38, metalness: 0.14 }
  if (def.look === 'triangular-lattice') return { roughness: 0.43, metalness: 0.5 }
  if (def.look === 'ceramic') return { roughness: 0.18, metalness: 0.06 }
  if (def.look === 'marble') return { roughness: 0.18, metalness: 0.04 }
  if (def.look === 'enamel') return { roughness: 0.22, metalness: 0.06 }
  if (finishBaseId(def.id) === 'ceil.metal') return { roughness: 0.36, metalness: 0.08 }
  const glossy = def.look === 'metal' || def.look === 'steel'
  return {
    roughness: def.look === 'obsidian' ? 0.24 : def.look === 'steel' ? 0.55 : glossy ? 0.35 : def.look === 'track' ? 0.95 : 0.78,
    metalness: def.look === 'steel' ? 0.4 : glossy ? 0.6 : 0.02,
  }
}

export interface MaterialSet {
  /** The material for a finish id (§4.3). Cached. */
  finish: (id: FinishId) => THREE.MeshStandardMaterial
  /**
   * Cached depth-biased finish material for chunk/structure block meshes.
   * Pushes blocks slightly farther in the depth buffer so coplanar placed
   * objects (e.g. PSD cover panels, fittings, signs) win the depth test;
   * suspended ceilings yield one extra step behind other structure blocks.
   */
  chunkFinish?: (id: FinishId, suspendedCeiling?: boolean, oriented?: boolean) => THREE.MeshStandardMaterial
  /** Every finish material built so far, so a caller can test ownership. */
  finishCache: Map<FinishId, THREE.MeshStandardMaterial>
  /**
   * Whether this set minted `mat` — the exact ownership test a caller needs, and
   * the only one that is right for a **preview**: a ghost built this very frame
   * mints the finishes its cells name, and a set of "materials I already knew
   * about" would count them as the ghost's own and then dispose them out from under
   * the cache.
   */
  owns: (mat: THREE.Material) => boolean
  /**
   * Release every finish material the given ids do not cover. A painted colour is
   * a finish of its own (`customFinishId`), minted from a free colour picker, and
   * each one pins a canvas texture — so without this a session that paints many
   * shades keeps every shade's pixels for the whole session.
   */
  retain: (inUse: ReadonlySet<FinishId>) => void
  /** True when `finishCache` holds any non-stock finish that could be pruned. */
  hasCustomFinishes?: () => boolean
  /** True when a non-stock finish was minted since the last `retain` call. */
  hasUnretainedCustomFinishes?: () => boolean
  outline: THREE.MeshBasicMaterial
  blob: THREE.MeshBasicMaterial
  equipmentBlob: THREE.MeshBasicMaterial
  /** Transparent floor-decal layer — tactile strips, §4.2. */
  tactile: THREE.MeshBasicMaterial
  /** @deprecated kept for the lab; use `finish`. */
  platform: THREE.MeshStandardMaterial
  /** Release every material and texture this set owns. */
  dispose: () => void
}

/**
 * Every finish id a station document can draw with: the stock list, the defaults
 * every face falls back to, the ramp soffit, each cell's own per-face overrides,
 * and the finish a 楼梯 carries for its treads.
 */
export function finishesInUse(data: StationData): Set<FinishId> {
  const out = new Set<FinishId>(FINISH_LIST.map((f) => f.id))
  for (const id of Object.values(DEFAULT_FINISH)) out.add(id)
  out.add(RAMP_SOFFIT_FINISH)
  for (const c of data.cells) {
    if (!c.finish) continue
    for (const id of Object.values(c.finish)) if (id) out.add(id)
  }
  if (data.groundFaces) {
    for (const gf of data.groundFaces) if (gf.finish) out.add(gf.finish)
  }
  for (const m of data.modules) {
    if ((m.type === 'stair' || m.type === 'roof' || m.type === 'pillar') && m.cfg.finish) out.add(m.cfg.finish)
    if (m.type === 'roof' && m.cfg.bottomFinish) out.add(m.cfg.bottomFinish)
    if (m.type === 'track') {
      if (m.cfg.bridgeFinish) out.add(m.cfg.bridgeFinish)
      if (m.cfg.tunnelFinish) out.add(m.cfg.tunnelFinish)
      for (const id of Object.values(m.cfg.surfaceFinishes ?? {})) out.add(id)
    }
  }
  return out
}

export function createMaterials(): MaterialSet {
  const cache = new Map<FinishId, THREE.MeshStandardMaterial>()
  const chunkCache = new Map<FinishId, THREE.MeshStandardMaterial>()
  const ceilingCache = new Map<FinishId, THREE.MeshStandardMaterial>()
  const orientedCache = new Map<FinishId, THREE.MeshStandardMaterial>()
  const orientedCeilings = new Map<FinishId, THREE.MeshStandardMaterial>()
  const chunkCaches = [chunkCache, ceilingCache, orientedCache, orientedCeilings]
  let customCount = 0
  let unretainedCustom = false
  /** Everything this set minted, for `owns` — including finishes minted after it. */
  const minted = new WeakSet<THREE.Material>()
  const finish = (id: FinishId): THREE.MeshStandardMaterial => {
    let m = cache.get(id)
    if (!m) {
      m = finishMaterial(finishDef(id))
      minted.add(m)
      cache.set(id, m)
      if (!STOCK_FINISHES.has(id)) {
        customCount++
        unretainedCustom = true
      }
    }
    return m
  }
  const chunkFinish = (id: FinishId, suspendedCeiling = false, oriented = false): THREE.MeshStandardMaterial => {
    const target = oriented ? (suspendedCeiling ? orientedCeilings : orientedCache) : suspendedCeiling ? ceilingCache : chunkCache
    let m = target.get(id)
    if (!m) {
      const base = finish(id)
      m = base.clone()
      if (oriented) m.defines = {...m.defines, STATION_PLAN: 1}
      if (m.onBeforeCompile !== base.onBeforeCompile) m.onBeforeCompile = base.onBeforeCompile
      if (m.customProgramCacheKey !== base.customProgramCacheKey) m.customProgramCacheKey = base.customProgramCacheKey
      // Keep structure blocks behind coplanar placed objects in the depth buffer;
      // suspended ceilings step one tier further back than walls/slabs/ground.
      m.polygonOffset = true
      m.polygonOffsetFactor = suspendedCeiling ? 2 : 1
      m.polygonOffsetUnits = suspendedCeiling ? 4 : 2
      minted.add(m)
      target.set(id, m)
    }
    return m
  }
  // Block outline (inverted hull) removed from the chunk mesher; material kept for
  // any remaining callers but no longer used for block rims.
  const outline = new THREE.MeshBasicMaterial({ color: 0x11151c, side: THREE.BackSide })
  const blob = new THREE.MeshBasicMaterial({
    map: contactShadowTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.9,
  })
  // A feathered rectangular footprint for equipment; passengers keep the radial texture.
  const pixels = new Uint8Array(64 * 64 * 4)
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const edge = Math.min(x, y, 63 - x, 63 - y) / 10
    const alpha = Math.max(0, Math.min(1, edge))
    pixels[(y * 64 + x) * 4 + 3] = Math.round(148 * alpha * alpha * (3 - 2 * alpha))
  }
  const equipmentTexture = new THREE.DataTexture(pixels, 64, 64, THREE.RGBAFormat)
  equipmentTexture.magFilter = THREE.LinearFilter
  equipmentTexture.minFilter = THREE.LinearFilter
  equipmentTexture.needsUpdate = true
  const equipmentBlob = new THREE.MeshBasicMaterial({ map: equipmentTexture, transparent: true, depthWrite: false, opacity: 0.92 })
  const tactile = new THREE.MeshBasicMaterial({
    map: tex(tactileCanvas(), 1, false),
    transparent: true,
    depthWrite: false,
    opacity: 0.95,
  })
  minted.add(outline)
  minted.add(blob)
  minted.add(equipmentBlob)
  minted.add(tactile)
  /** Release one finish material and the canvas texture it wraps. */
  const drop = (m: THREE.MeshStandardMaterial): void => {
    m.map?.dispose()
    m.dispose()
  }
  return {
    finish,
    chunkFinish,
    finishCache: cache,
    owns: (mat) => minted.has(mat),
    retain: (inUse) => {
      for (const target of chunkCaches) {
        for (const [id, m] of [...target]) {
          if (inUse.has(id)) continue
          m.dispose()
          target.delete(id)
        }
      }
      for (const [id, m] of [...cache]) {
        if (inUse.has(id)) continue
        drop(m)
        cache.delete(id)
        if (!STOCK_FINISHES.has(id)) customCount = Math.max(0, customCount - 1)
      }
      unretainedCustom = false
    },
    hasCustomFinishes: () => customCount > 0,
    hasUnretainedCustomFinishes: () => unretainedCustom,
    outline,
    blob,
    equipmentBlob,
    tactile,
    platform: finish('floor.granite'),
    dispose: () => {
      for (const target of chunkCaches) {
        for (const m of target.values()) m.dispose()
        target.clear()
      }
      for (const m of cache.values()) drop(m)
      cache.clear()
      customCount = 0
      unretainedCustom = false
      // `platform` is a cache entry (`floor.granite`), so it has already gone with
      // the rest; these three are the set's own.
      outline.dispose()
      blob.map?.dispose()
      blob.dispose()
      equipmentTexture.dispose()
      equipmentBlob.dispose()
      tactile.map?.dispose()
      tactile.dispose()
    },
  }
}

/**
 * A 35% ghost of `base` for 显示其他层, cached by the scene's material set.
 * `depthWrite` is off so a ghost never occludes another ghost — the layers stack
 * as translucent sheets and the active storey, drawn opaque and first, still
 * wins every pixel it covers.
 *
 * Shared by the per-mesh level walk (`LevelSystem.dimOf`) and the instanced
 * paving layer (`SurfaceBatches`): paving has no per-tile mesh for that walk to
 * dress, so its batch asks here for the same ghost.
 */
export function ghostMaterial(base: THREE.Material, cache: Map<THREE.Material, THREE.Material>): THREE.Material {
  let ghost = cache.get(base)
  if (!ghost) {
    ghost = base.clone()
    const anyMat = ghost as THREE.MeshStandardMaterial
    anyMat.transparent = true
    anyMat.opacity = 0.35
    anyMat.depthWrite = false
    if (anyMat.alphaTest > 0) anyMat.alphaTest = (base as THREE.MeshStandardMaterial).alphaTest * anyMat.opacity
    if (anyMat.color) anyMat.color = anyMat.color.clone().lerp(new THREE.Color(0x6b7480), 0.7)
    if (anyMat.onBeforeCompile !== base.onBeforeCompile) anyMat.onBeforeCompile = base.onBeforeCompile
    if (anyMat.customProgramCacheKey !== base.customProgramCacheKey) anyMat.customProgramCacheKey = base.customProgramCacheKey
    cache.set(base, ghost)
  }
  // **A clone follows its original.** The cache is keyed by the material it came
  // from and is handed out again on later walks, so it has to take the current
  // clipping planes with it: left holding the planes it was cloned with, it is a
  // ghost that stays cut after the cut is switched off, or one that never is.
  ghost.clippingPlanes = base.clippingPlanes ?? null
  return ghost
}
