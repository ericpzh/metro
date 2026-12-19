import { drawMetroMark } from '../cityBranding.ts'
export { drawMetroMark } from '../cityBranding.ts'
import { drawModelText } from '../modelLabels.ts'
import { t } from '../../sim/i18n.ts'
// Shared procedural-model kit behind render/models.ts (Lane E, step 0).
// Palette, material printers, canvas/ink helpers, the slab/plate/prism kit,
// ModuleContext, and the PieceBuilder abstract base every piece extends.
// Drawn-from geometry rules (clock dial, booth closed box) stay with the
// builders that own them; only genuinely-shared geometry lives here.

import * as THREE from 'three'
import { createCommonStainless } from '../commonMaterials.ts'
import { currentModelDetail, isHighDetail, isLowDetail, tierCylinderGeometry, tierPanelGeometry } from './tierGeometry.ts'
import { drawDesktopScreen } from './desktopScreen.ts'
import { VENDING_FACES, drawAtmMarquee, drawAtmScreen, drawVendingBase, drawVendingPanel } from './VendingArtwork.ts'
import type { MachineFaceSize } from './VendingArtwork.ts'
import type { FenceArms, FenceConnectionIndex } from '../../sim/fences.ts'
import { edgeDecorCurtainOffset, hangCeilingLocal } from '../../sim/placement.ts'
import { floorHeightAt } from '../../sim/floors.ts'
import { explodedCeilingLocal } from '../explodedView.ts'
import { PANEL_SIZE, makeSignBoards, signPlate } from '../../sim/sign.ts'
import type { SignBoards, SignLayout, SignPanelSize } from '../../sim/sign.ts'
import type { TvPairSlot } from '../../sim/tvs.ts'
import type { FinishId, Module, StationData, CalligraphyAxis, CalligraphyStyle } from '../../sim/types.ts'
import type { ModelDetail } from '../detailPolicy.ts'
import type { AdArt } from '../adArt.ts'
import { calligraphyPlate, drawCalligraphyPanel } from '../calligraphyFace.ts'
import { drawLineMapPlaceholder, lineMapPlaceholderPlate } from '../lineMapFace.ts'
import { LINE_MAP_PANEL_H, LINE_MAP_PANEL_W } from '../../sim/linemaps.ts'
import { TREE_SPECS, TREE_VARIANTS, type TreeLeafKind } from '../../sim/trees.ts'
import { drawSignPanel } from '../signFace.ts'
import { drawRetailAtlas, retailAtlasSize } from './pieces/RetailArt.ts'
import { createBenchFinishes } from './pieces/BenchFinishes.ts'
import { createRampCladdingMaterial } from './pieces/RampCladding.ts'
import { drawFireBoxLabel, drawFireStationGlassLabel } from './pieces/ExtinguisherArt.ts'
import { drawTextileAtlas, textileAtlasSize } from './pieces/ClothingStock.ts'

/* ------------------------------------------------------------------ palette */

export const C = {
  steel: 0xb7bdc4,
  darkSteel: 0x3c434c,
  streetLampPole: 0xe4e8ee,
  streetLampHousing: 0x282d35,
  black: 0x1b1e24,
  rubber: 0x14161a,
  gateRed: 0xbc3a2f,
  /** The 闸机's dark navy head — the photo's cabinet top, not the line blue. */
  gateNavy: 0x28356a,
  green: 0x1f9c63,
  blue: 0x1b6fd6,
  orange: 0xf0a128,
  /** Third-rail / catenary warning yellow, matching the art kit's `C.psu`. */
  psu: 0xf0c000,
  /** 盲道 tiles — dark grey-green (default), safety yellow, and matte precast concrete grey. */
  tactile: 0x505b4b,
  tactileYellow: 0xe5b822,
  tactileGrey: 0xb6babd,
  white: 0xeef1f4,
  exitRed: 0xc22f28,
  /** Industrial terracotta/oxide red painted steel for rail buffer stops. */
  stopperRed: 0xc84a36,
  glass: 0xa8d8e6,
  /**
   * The car's own paint. A painted aluminium body is **not** a metal — the metal is under
   * the paint — so this is a dielectric with a near-white albedo.
   *
   * It used to be `0xbcc2ca` at `metalness: 0.55`, which renders at about 86/255: at that
   * metalness the albedo is specular-only, and with three directional lights and no
   * environment map there is nothing for it to reflect. The car read as charcoal on the
   * sheets and in the station alike. Even at `metalness: 0.22` a fifth of the diffuse is
   * gone, which is why it is 0.
   */
  trainBody: 0xf7f9fc,
  trainBlue: 0x1f5fd0,
  trainDark: 0x23272e,
  /** The roof, a shade down from the body so the roofline still reads. */
  trainRoof: 0xd8dde4,
  trainInterior: 0xe6dfd0,
  trainSeat: 0x4d6b8f,
  /** The cab's dark windscreen — darker and glossier than the car glass. */
  trainGlass: 0x46525f,
  /** The cream/gold bumper band the photos show under the cab's dark face. */
  trainTrim: 0xe3d49b,
  /** The red 广州 mark on the cab face. */
  trainMark: 0xd8231c,
  /**
   * The 门's timber (装饰): a warm walnut for its frame, a paler one for its leaf and a
   * dark one for fittings. One wood per piece — the door is the only piece that wears
   * it — so the tones are named here rather than tinted per mesh.
   */
  wood: 0x8a5a2b,
  woodLight: 0xb98a54,
  woodDark: 0x5a3a1c,
} as const

/* --------------------------------------------------------------- materials */

export interface ModelMaterials extends ReturnType<typeof createBenchFinishes> {
  outdoorSurface: THREE.MeshStandardMaterial
  treeBark: THREE.MeshStandardMaterial
  treeLeaves: THREE.MeshStandardMaterial
  treeVariantBark: THREE.MeshStandardMaterial[]
  treeVariantLeaves: THREE.MeshStandardMaterial[]
  steel: THREE.MeshStandardMaterial
  /** Broad satin stainless panels; subtle grain under the station light rig. */
  binSteel: THREE.MeshStandardMaterial
  darkSteel: THREE.MeshStandardMaterial
  /** Matte off-white painted galvanized steel municipal street lamp mast & arm. */
  streetLampPole: THREE.MeshStandardMaterial
  /** Dark charcoal cast-aluminum street lamp LED luminaire housing. */
  streetLampHousing: THREE.MeshStandardMaterial
  clockDisplay: THREE.MeshBasicMaterial
  black: THREE.MeshStandardMaterial
  rubber: THREE.MeshStandardMaterial
  gateRed: THREE.MeshStandardMaterial
  /** The 闸机's dark navy head, carrying the screen, reader and QR window. */
  gateNavy: THREE.MeshStandardMaterial
  /**
   * The 闸机's lane panel: the black fascia with its lit green arrow, printed as
   * one unlit canvas so the arrow reads as LEDs rather than a painted shape.
   */
  gateCross: THREE.MeshBasicMaterial
  gatePanelBack: THREE.MeshBasicMaterial
  gatePanel: THREE.MeshBasicMaterial
  green: THREE.MeshStandardMaterial
  blue: THREE.MeshStandardMaterial
  orange: THREE.MeshStandardMaterial
  /** Warning yellow for the third rail and catenary fittings. */
  psu: THREE.MeshStandardMaterial
  /** 盲道 tiles — dark grey-green (default), safety yellow, and concrete-like grey. */
  tactile: THREE.MeshStandardMaterial
  tactileYellow: THREE.MeshStandardMaterial
  tactileGrey: THREE.MeshStandardMaterial
  white: THREE.MeshStandardMaterial
  boothWorktop: THREE.MeshStandardMaterial
  exitRed: THREE.MeshStandardMaterial
  stopperRed: THREE.MeshStandardMaterial
  glass: THREE.MeshStandardMaterial
  tintedGlass: THREE.MeshStandardMaterial
  /** Seamless brushed silver-grey structural box-section steel for 玻璃幕墙 / 玻璃板. */
  curtainSteel: THREE.MeshStandardMaterial
  /** Anodized charcoal-slate exterior pressure plate & stepped cover cap. */
  curtainCap: THREE.MeshStandardMaterial
  /** Matte dark EPDM thermal-break core, glazing gasket & weld-gap backing. */
  curtainGasket: THREE.MeshStandardMaterial
  /** Satin dark warm-edge spacer bar inside the double-pane IGU air cavity. */
  curtainSpacer: THREE.MeshStandardMaterial
  /** Outer pane of double-layer architectural IGU glass. */
  curtainGlass: THREE.MeshStandardMaterial
  /** Inner pane of double-layer architectural IGU glass. */
  curtainGlassInner: THREE.MeshStandardMaterial
  lightDiffuser: THREE.MeshStandardMaterial
  courtDivider: THREE.MeshStandardMaterial
  badmintonCourt: THREE.MeshStandardMaterial
  pickleballCourt: THREE.MeshStandardMaterial
  pickleballKitchen: THREE.MeshStandardMaterial
  trackRailWeb: THREE.MeshStandardMaterial
  /** Crushed granite/basalt railway ballast gravel for ballasted tracks (有砟道床). */
  ballast: THREE.MeshStandardMaterial
  /** Weathered prestressed concrete sleeper finish for ballasted tracks (有砟轨枕). */
  ballastSleeper: THREE.MeshStandardMaterial
  psdFixedGlass: THREE.MeshStandardMaterial
  psdMovingGlass: THREE.MeshStandardMaterial
  psdIndicator: THREE.MeshStandardMaterial
  /** The 门 piece's timber: the frame, its paler leaf and a dark tone for fittings. */
  wood: THREE.MeshStandardMaterial
  woodLight: THREE.MeshStandardMaterial
  woodDark: THREE.MeshStandardMaterial
  rampSteel: THREE.MeshStandardMaterial
  rampCladding: THREE.MeshStandardMaterial
  rampTread: THREE.MeshStandardMaterial
  rampRubber: THREE.MeshPhysicalMaterial
  handrail: THREE.MeshStandardMaterial
  trainBody: THREE.MeshStandardMaterial
  trainBlue: THREE.MeshStandardMaterial
  trainDark: THREE.MeshStandardMaterial
  bCabGraphite: THREE.MeshStandardMaterial
  bCabAccent: THREE.MeshStandardMaterial
  trainRoof: THREE.MeshStandardMaterial
  /** The car's own cabin: floor, ceiling and the lining behind the seats. Double-sided,
   *  because the player reads it from inside through the doorways and the glazing. */
  trainInterior: THREE.MeshStandardMaterial
  trainSeat: THREE.MeshStandardMaterial
  /** Cab windscreen glass: dark, glossy, and distinctly darker than the body. */
  trainGlass: THREE.MeshStandardMaterial
  /** Cab bumper band and cheek swoosh. */
  trainTrim: THREE.MeshStandardMaterial
  /** Scene-owned city emblem texture, shared by live and prepared cabs. */
  nanjingTrainMark: THREE.MeshBasicMaterial
  trainMark: THREE.MeshBasicMaterial
  /** Lit cab head lamps (leading end) — unlit so they read as emissive. */
  headlight: THREE.MeshBasicMaterial
  /** Lit cab tail lamps (trailing end) — unlit red. */
  taillight: THREE.MeshBasicMaterial
  /** Unlit canvases: LCD panels, LED strips, printed headers. */
  screen: THREE.MeshBasicMaterial
  /** Office and checkout computer desktop; the TVM keeps its ticketing screen. */
  desktopScreen: THREE.MeshBasicMaterial
  /**
   * The 自动售货机 front control strip: the 刷脸支付 header, the promo card, the
   * payment panel, the keypad and the dispenser mouth, printed as one unlit
   * panel so the cabinet reads as a real vending machine.
   */
  vendingPanel: THREE.MeshBasicMaterial
  vendingWidePanel: THREE.MeshBasicMaterial
  /** The 自动售货机 base band: the service hotline and phone number. */
  vendingBase: THREE.MeshBasicMaterial
  vendingWideBase: THREE.MeshBasicMaterial
  atmMarquee: THREE.MeshBasicMaterial
  atmScreen: THREE.MeshBasicMaterial
  machineRed: THREE.MeshStandardMaterial
  machineSteel: THREE.MeshStandardMaterial
  cabinetLight: THREE.MeshBasicMaterial
  /** The 指示牌 overhead sign face: the lit, double-sided wayfinding board. */
  signFace: THREE.MeshBasicMaterial
  /**
   * The fallback 站名 ink, for a caller with no station document behind it: the
   * neutral name written in 楷书 横排 at the default panel, drawn by the same code a
   * placed piece uses. **Transparent**: an inscription is strokes on the wall, so
   * everything the brush does not cover is the piece's own absence.
   */
  calligraphyInk: THREE.MeshBasicMaterial
  /**
   * The fallback 线网图 board, for a caller with no station document behind it: a real
   * map of an empty network, which prints 尚未铺设线路 in the middle of the plan
   * rather than an empty white rectangle.
   */
  lineMapPlaceholder: THREE.MeshBasicMaterial
  /** The 货架 perforated back panel (dark charcoal pegboard). */
  shelfPanel: THREE.MeshStandardMaterial  /** Base white material for the shelf goods; each instance tints it. */
  shelfGoods: THREE.MeshStandardMaterial
  shelfGoodsTextile: THREE.MeshStandardMaterial
  shelfGoodsLeather: THREE.MeshStandardMaterial
  shelfGoodsMatte: THREE.MeshStandardMaterial
  retailPrint: THREE.MeshStandardMaterial
  retailColdPrint: THREE.MeshStandardMaterial
  retailWarmPrint: THREE.MeshStandardMaterial
  retailColdBack: THREE.MeshStandardMaterial
  retailWarmBack: THREE.MeshStandardMaterial
  retailColdGoods: THREE.MeshStandardMaterial
  retailWarmGoods: THREE.MeshStandardMaterial
  retailColdLight: THREE.MeshStandardMaterial
  retailWarmLight: THREE.MeshStandardMaterial
  /** Backlit white analog station clock dial face. */
  clockDial: THREE.MeshStandardMaterial
  /**
   * The 垃圾桶's two white sorting stickers and smaller waste-example strips.
   * The transparent space between stickers leaves the cabinet's steel exposed.
   */
  binLabels: THREE.MeshStandardMaterial
  /** The 灭火器箱 doors' white lettering (灭火器箱 / FIRE EXTINGUISHER BOX / 火119警). */
  fireLabels: THREE.MeshStandardMaterial
  fireStationLabels: THREE.MeshStandardMaterial
  ledGreen: THREE.MeshBasicMaterial
  ledRed: THREE.MeshBasicMaterial
  glow: THREE.MeshBasicMaterial
}

export function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true, readFrequently = false): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d', { willReadFrequently: readFrequently }) as CanvasRenderingContext2D
  draw(g)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.anisotropy = 4
  return t
}

/**
 * The lit face of a panel whose pixels someone else owns: a `MeshBasicMaterial` over
 * the texture, which is what a 指示牌 face, a palette thumbnail and a 电视 plate all
 * are.
 *
 * It exists as one function because getting it wrong is silent and total. A mesh
 * handed a **texture** where it expects a material cannot draw — there is no error,
 * only an invisible face — and that is what every sign in the station used to do.
 */
export function litPanelMaterial(map: THREE.Texture): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ map })
}

/**
 * Seamless deterministic brushed architectural metal grain oriented along the V axis
 * (vertical in texture space) so metric beam UVs map hairline streaks strictly along
 * each mullion or transom without stretching or seam edges.
 */
function drawCurtainBrushed(g: CanvasRenderingContext2D): void {
  const size = 128
  g.fillStyle = '#d4d9df'
  g.fillRect(0, 0, size, size)
  // Subtle cross-section tonal banding (tiles seamlessly at x = 0 and x = size).
  for (let x = 0; x < size; x++) {
    const h = Math.imul(x + 17, 0x45d9f3b) ^ Math.imul(x + 53, 0x27d4eb2d)
    const band = ((h >>> 16) & 0xff) / 255 - 0.5
    const wave = Math.sin((x / size) * Math.PI * 4) * 3.5 + band * 14
    const v = Math.max(185, Math.min(240, Math.round(212 + wave)))
    g.fillStyle = `rgb(${v},${v + 2},${v + 5})`
    g.fillRect(x, 0, 1, size)
  }
  // Fine hairline extrusion streaks running continuously along V (wrapped seamlessly).
  let s = 0x51c3a917
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  for (let i = 0; i < 520; i++) {
    const x = Math.floor(next() * size)
    const y = Math.floor(next() * size)
    const len = 18 + Math.floor(next() * 76)
    const bright = next() > 0.48
    const tone = bright ? 236 + Math.floor(next() * 18) : 162 + Math.floor(next() * 28)
    const alpha = 0.08 + next() * 0.14
    g.fillStyle = `rgba(${tone},${tone + 2},${tone + 5},${alpha.toFixed(3)})`
    const first = Math.min(len, size - y)
    g.fillRect(x, y, 1, first)
    if (first < len) g.fillRect(x, 0, 1, len - first)
  }
}

/** The blue ticketing UI on the TVM's LCD. */
function lcdCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 96
  const g = c.getContext('2d') as CanvasRenderingContext2D
  g.fillStyle = '#0d2b4a'
  g.fillRect(0, 0, 128, 96)
  g.fillStyle = '#2f7ef2'
  g.fillRect(0, 0, 128, 16)
  g.fillStyle = '#dfe8f5'
  g.font = 'bold 10px sans-serif'
  drawModelText(g, t('line_2_525'), 6, 12, 116)
  g.fillStyle = '#1b4f86'
  for (let r = 0; r < 3; r++) for (let col = 0; col < 4; col++) g.fillRect(6 + col * 30, 24 + r * 20, 26, 16)
  g.fillStyle = '#9ec0e8'
  g.font = '9px sans-serif'
  drawModelText(g, t('select_destination'), 8, 36, 112)
  g.fillStyle = '#47c07a'
  g.fillRect(88, 66, 34, 22)
  g.fillStyle = '#06301c'
  g.font = 'bold 9px sans-serif'
  drawModelText(g, t('buy_ticket'), 92, 80, 26)
  return c
}

/**
 * The 货架 back panel: a dark charcoal pegboard, the perforated steel backing of
 * a supermarket gondola. Drawn once per material set and repeated over the
 * panel face.
 */
function shelfPanelCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 256
  const g = c.getContext('2d') as CanvasRenderingContext2D
  g.fillStyle = '#343a42'
  g.fillRect(0, 0, 128, 256)
  // Vertical brushed streaks.
  g.fillStyle = '#3d444d'
  for (let x = 4; x < 128; x += 8) g.fillRect(x, 0, 2, 256)
  // Rows of punched holes.
  g.fillStyle = '#24282e'
  for (let y = 10; y < 256; y += 16) {
    for (let x = 8; x < 128; x += 16) {
      g.beginPath()
      g.arc(x + (y % 32 === 10 ? 8 : 0), y, 2.6, 0, Math.PI * 2)
      g.fill()
    }
  }
  return c
}

/** The texture and its physical face have the same aspect ratio. */
function machineFaceMaterial(
  [width, height]: MachineFaceSize,
  layoutHeight: number,
  draw: (g: CanvasRenderingContext2D, layoutWidth: number) => void,
): THREE.MeshBasicMaterial {
  const texture = canvasTexture(width * 2, height * 2, (g) => {
    const scale = height * 2 / layoutHeight
    g.scale(scale, scale)
    draw(g, layoutHeight * width / height)
  })
  return new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide })
}

/**
 * The 可回收物 Möbius loop: a triangle of three thick arrow strokes, each with a
 * head at its end. Drawn rather than set from a font, because the mark is a
 * symbol and every glyph that stands in for it is a different picture.
 */
function drawRecycleMark(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, colour: string): void {
  const corner = (i: number): [number, number] => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 3
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
  }
  g.strokeStyle = colour
  g.fillStyle = colour
  g.lineWidth = r * 0.24
  g.lineCap = 'butt'
  for (let i = 0; i < 3; i++) {
    const [ax, ay] = corner(i)
    const [bx, by] = corner((i + 1) % 3)
    // Each side is drawn short of both corners and finished with a head, so the
    // three strokes read as one loop with a direction rather than a closed ring.
    const t0 = 0.16
    const t1 = 0.62
    g.beginPath()
    g.moveTo(ax + (bx - ax) * t0, ay + (by - ay) * t0)
    g.lineTo(ax + (bx - ax) * t1, ay + (by - ay) * t1)
    g.stroke()
    const ang = Math.atan2(by - ay, bx - ax)
    const ex = ax + (bx - ax) * t1
    const ey = ay + (by - ay) * t1
    const s = r * 0.34
    g.beginPath()
    g.moveTo(ex + Math.cos(ang) * s, ey + Math.sin(ang) * s)
    g.lineTo(ex + Math.cos(ang + 2.4) * s, ey + Math.sin(ang + 2.4) * s)
    g.lineTo(ex + Math.cos(ang - 2.4) * s, ey + Math.sin(ang - 2.4) * s)
    g.closePath()
    g.fill()
  }
}

/**
 * The reference's 其它垃圾 mark: an open triangular loop ending in a downward
 * arrow, distinct from the three-arrow green recycling loop.
 */
function drawOtherWasteMark(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, colour: string): void {
  g.strokeStyle = colour
  g.lineWidth = r * 0.15
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.beginPath()
  g.moveTo(cx - r * 0.15, cy - r * 0.82)
  g.lineTo(cx - r * 0.85, cy + r * 0.48)
  g.quadraticCurveTo(cx - r, cy + r * 0.7, cx - r * 0.67, cy + r * 0.7)
  g.lineTo(cx - r * 0.22, cy + r * 0.7)
  g.moveTo(cx + r * 0.05, cy - r * 0.9)
  g.quadraticCurveTo(cx + r * 0.22, cy - r * 0.95, cx + r * 0.36, cy - r * 0.68)
  g.lineTo(cx + r * 0.85, cy + r * 0.38)
  g.quadraticCurveTo(cx + r, cy + r * 0.7, cx + r * 0.63, cy + r * 0.7)
  g.lineTo(cx + r * 0.14, cy + r * 0.7)
  g.stroke()
  g.fillStyle = colour
  g.beginPath()
  g.moveTo(cx + r * 0.28, cy + r * 0.48)
  g.lineTo(cx - r * 0.08, cy + r * 0.7)
  g.lineTo(cx + r * 0.14, cy + r * 1.05)
  g.closePath()
  g.fill()
}

/**
 * White adhesive sorting plates and example strips, drawn together on a clear
 * canvas so the steel between them retains its shading (GAME-SPEC §5.7).
 */
function binLabelCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 768
  const g = c.getContext('2d') as CanvasRenderingContext2D
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  for (const [i, cx] of [256, 768].entries()) {
    g.fillStyle = '#f4f5f1'
    g.beginPath()
    g.roundRect(cx - 183, 36, 366, 426, 14)
    g.fill()
    g.beginPath()
    g.roundRect(cx - 183, 484, 366, 142, 10)
    g.fill()
    if (i === 0) drawRecycleMark(g, cx, 224, 142, '#08754f')
    else drawOtherWasteMark(g, cx, 222, 135, '#50584d')
    g.fillStyle = '#394940'
    g.font = 'bold 36px "Microsoft YaHei", sans-serif'
    drawModelText(g, i === 0 ? t('recyclables') : t('other_waste'), cx, 392, 338)
    g.font = 'bold 22px Arial, sans-serif'
    g.fillText(i === 0 ? t('printed_recyclable_waste') : t('printed_other_waste'), cx, 430)
    // Small category examples use drawn silhouettes, so system emoji fonts do
    // not change the printed plate between browsers.
    const names = i === 0 ? [t('paper'), t('plastic'), t('metal'), t('glass')] : [t('peels'), t('food_waste'), t('tissues'), t('dust')]
    for (let j = 0; j < 4; j++) {
      const x = cx - 132 + j * 88
      g.fillStyle = i === 0 ? '#1762a4' : '#929b96'
      g.beginPath()
      g.arc(x, 534, 31, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = '#ffffff'
      g.fillStyle = '#ffffff'
      g.lineWidth = 3
      g.lineCap = 'round'
      g.lineJoin = 'round'
      g.beginPath()
      if (i === 1) {
        if (j === 0) {
          g.arc(x, 532, 16, 0.2, Math.PI - 0.2)
          g.quadraticCurveTo(x, 539, x + 16, 535)
        } else if (j === 1) {
          g.moveTo(x - 19, 534); g.lineTo(x + 13, 534)
          for (const dx of [-9, 0, 9]) {
            g.moveTo(x + dx - 4, 524); g.lineTo(x + dx, 534); g.lineTo(x + dx - 4, 544)
          }
          g.moveTo(x + 13, 534); g.lineTo(x + 21, 527); g.lineTo(x + 21, 541); g.closePath()
        } else if (j === 2) {
          g.moveTo(x - 17, 522); g.lineTo(x - 3, 516); g.lineTo(x + 16, 525)
          g.lineTo(x + 12, 550); g.lineTo(x - 15, 546); g.closePath()
          g.moveTo(x - 3, 516); g.lineTo(x + 1, 540); g.lineTo(x + 12, 550)
        } else {
          for (const [dx, dy] of [[-13, 9], [0, 13], [13, 7], [-4, -2], [9, -10]]) {
            g.moveTo(x + dx + 2, 534 + dy); g.arc(x + dx, 534 + dy, 2, 0, Math.PI * 2)
          }
        }
      } else if (j === 0) {
        g.rect(x - 12, 517, 24, 32)
        g.moveTo(x - 7, 526); g.lineTo(x + 7, 526)
        g.moveTo(x - 7, 534); g.lineTo(x + 7, 534)
      } else if (j === 1 || j === 3) {
        g.moveTo(x - 6, 514); g.lineTo(x + 6, 514)
        g.lineTo(x + 6, 523); g.lineTo(x + 12, 529)
        g.lineTo(x + 12, 552); g.lineTo(x - 12, 552)
        g.lineTo(x - 12, 529); g.lineTo(x - 6, 523)
        g.closePath()
      } else {
        g.rect(x - 12, 519, 24, 31)
        g.moveTo(x - 12, 525); g.lineTo(x + 12, 525)
        g.moveTo(x - 12, 544); g.lineTo(x + 12, 544)
      }
      g.stroke()
      g.fillStyle = '#53645d'
      g.font = '19px "Microsoft YaHei", sans-serif'
      drawModelText(g, names[j], x, 592, 78)
    }
  }
  return c
}

/**
 * The 灭火器箱's front lettering: the upper door's 灭火器箱 over its English gloss,
 * and the lower door's 火119警 with the oversized emergency number the reference
 * prints. Transparent, so the red steel of the doors keeps its own shading and
 * only the white ink is a panel.
 */
function fireLabelCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 576
  const g = c.getContext('2d') as CanvasRenderingContext2D
  drawFireBoxLabel(g, c.width, c.height, false)
  return c
}

/**
 * The 闸机 lane panel: a black fascia with the chunky LED arrow the reference
 * gates show, drawn on a coarse cell grid so it reads as lamps, not a decal. One
 * arrow, pointing **up** — the way through the lane; it has a single head (a
 * shaft under a triangle, never a bar with points at both ends), and an up arrow
 * is mirror-symmetric, so it reads the same on both faces.
 */
function gateArrowCanvas(turn = 3 * Math.PI / 4): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 76
  const g = c.getContext('2d') as CanvasRenderingContext2D
  g.fillStyle = '#0b0d11'
  g.fillRect(0, 0, 64, 76)
  g.translate(32, 38)
  g.rotate(turn)
  g.translate(-32, -38)
  // The arrow on an 8 × 8 grid of lamps: a four-row head over a shaft.
  const cells: Array<[number, number]> = [
    [3, 0], [4, 0],
    [2, 1], [3, 1], [4, 1], [5, 1],
    [1, 2], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2],
    [0, 3], [1, 3], [2, 3], [3, 3], [4, 3], [5, 3], [6, 3], [7, 3],
    [3, 4], [4, 4],
    [3, 5], [4, 5],
    [3, 6], [4, 6],
    [3, 7], [4, 7],
  ]
  g.shadowColor = 'rgba(72,224,138,0.9)'
  g.shadowBlur = 6
  g.fillStyle = '#48e08a'
  for (const [cx, cy] of cells) g.fillRect(2 + cx * 7.5, 8 + cy * 7.5, 7, 7)
  return c
}

/** Deterministic seamless crushed-gravel railway ballast texture (256×256, tiles per metre). */
function drawBallastTexture(g: CanvasRenderingContext2D): void {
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

// A small room reflection for polished fittings. The station scene has no
// environment map, so these broad ceiling and wall highlights are local to the band.
function rampReflectionTexture(): THREE.DataTexture {
  const width = 128, height = 64
  const pixels = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    const latitude = Math.PI * ((y + 0.5) / height - 0.5)
    for (let x = 0; x < width; x++) {
      const longitude = 2 * Math.PI * ((x + 0.5) / width - 0.5)
      const z = Math.sin(longitude) * Math.cos(latitude)
      const wall = Math.exp(-((z - 0.09) ** 2) / 0.035)
      const ceiling = Math.exp(-((z - 0.69) ** 2) / 0.016)
      const strip = Math.exp(-((z - 0.40) ** 2) / 0.003)
      const azimuth = Math.cos(longitude) * Math.cos(latitude)
      const panels = Math.exp(-((azimuth ** 2 - 0.21) ** 2) / 0.028) * Math.exp(-((z - 0.31) ** 2) / 0.19)
      const tone = Math.min(248, 35 + 73 * wall + 132 * ceiling + 80 * strip + 90 * panels)
      const i = (y * width + x) * 4
      pixels.set([tone, tone, tone + 6, 255], i)
    }
  }
  const texture = new THREE.DataTexture(pixels, width, height)
  texture.mapping = THREE.EquirectangularReflectionMapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

export function createModelMaterials(): ModelMaterials {
  const curtainBrushed = canvasTexture(128, 128, drawCurtainBrushed)
  curtainBrushed.wrapS = curtainBrushed.wrapT = THREE.RepeatWrapping

  const ballastMap = canvasTexture(256, 256, drawBallastTexture)
  ballastMap.wrapS = ballastMap.wrapT = THREE.RepeatWrapping
  ballastMap.repeat.set(1.35, 1.35)

  const steel = createCommonStainless('brushed304', { name: 'steel', color: C.steel })
  const glass = new THREE.MeshStandardMaterial({
    color: C.glass,
    roughness: 0.06,
    metalness: 0.0,
    transparent: true,
    opacity: 0.26,
    side: THREE.DoubleSide,
  })
  const tintedGlass = new THREE.MeshStandardMaterial({
    color: 0x8fb6c4,
    roughness: 0.05,
    metalness: 0.0,
    transparent: true,
    opacity: 0.4,
    side: THREE.DoubleSide,
  })
  const psdGlass = (base: THREE.MeshStandardMaterial) => {
    const pane = base.clone()
    pane.setValues({ depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
    return pane
  }
  const canLoadDomTextures = typeof document !== 'undefined' && typeof document.createElementNS === 'function'
  const treeLeafUrls: Record<TreeLeafKind, string> = {
    ash: new URL('../../assets/trees/ash-leaves.png', import.meta.url).href,
    oak: new URL('../../assets/trees/oak-leaves.png', import.meta.url).href,
    aspen: new URL('../../assets/trees/aspen-leaves.png', import.meta.url).href,
    pine: new URL('../../assets/trees/pine-leaves.png', import.meta.url).href,
    blossom: new URL('../../assets/trees/blossom-leaves.png', import.meta.url).href,
    maple: new URL('../../assets/trees/maple-leaves.png', import.meta.url).href,
  }
  const treeLeafLoader = canLoadDomTextures ? new THREE.TextureLoader() : null
  const treeLeafMaps: Record<TreeLeafKind, THREE.Texture | null> = {
    ash: null, oak: null, aspen: null, pine: null, blossom: null, maple: null,
  }
  if (treeLeafLoader) {
    for (const kind of Object.keys(treeLeafUrls) as TreeLeafKind[]) {
      const tex = treeLeafLoader.load(treeLeafUrls[kind])
      tex.colorSpace = THREE.SRGBColorSpace
      treeLeafMaps[kind] = tex
    }
  }
  const treeBark = new THREE.MeshStandardMaterial({ color: TREE_SPECS.ash.barkColor, roughness: 1 })
  const treeLeaves = new THREE.MeshStandardMaterial({ map: treeLeafMaps.ash, color: TREE_SPECS.ash.leafTint, alphaTest: .5, side: THREE.DoubleSide, roughness: 1 })
  const treeVariantBark = TREE_VARIANTS.map((variant) =>
    variant === 'ash'
      ? treeBark
      : new THREE.MeshStandardMaterial({ name: `treeBark_${variant}`, color: TREE_SPECS[variant].barkColor, roughness: 1 }),
  )
  const treeVariantLeaves = TREE_VARIANTS.map((variant) =>
    variant === 'ash'
      ? treeLeaves
      : new THREE.MeshStandardMaterial({
          name: `treeLeaves_${variant}`,
          map: treeLeafMaps[TREE_SPECS[variant].leaf],
          color: TREE_SPECS[variant].leafTint,
          alphaTest: .5,
          side: THREE.DoubleSide,
          roughness: 1,
        }),
  )
  const rampReflection = rampReflectionTexture()
  const retailAtlasMap = canvasTexture(...retailAtlasSize, drawRetailAtlas)
  const clockDisplayMap = canvasTexture(384, 152, () => {})
  clockDisplayMap.userData.livePanel = true
  const materials: ModelMaterials = {
    ...createBenchFinishes(),
    outdoorSurface: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 }),
    treeBark,
    treeLeaves,
    treeVariantBark,
    treeVariantLeaves,
    steel,
    darkSteel: new THREE.MeshStandardMaterial({ color: C.darkSteel, roughness: 0.55, metalness: 0.4 }),
    streetLampPole: new THREE.MeshStandardMaterial({ color: C.streetLampPole, roughness: 0.46, metalness: 0 }),
    streetLampHousing: new THREE.MeshStandardMaterial({ color: C.streetLampHousing, roughness: 0.40, metalness: 0 }),
    clockDisplay: new THREE.MeshBasicMaterial({ map: clockDisplayMap, toneMapped: false }),
    black: new THREE.MeshStandardMaterial({ color: C.black, roughness: 0.6, metalness: 0.2 }),
    rubber: new THREE.MeshStandardMaterial({ color: C.rubber, roughness: 0.8, metalness: 0.05 }),
    gateRed: new THREE.MeshStandardMaterial({ color: C.gateRed, roughness: 0.35, metalness: 0.1, transparent: true, opacity: 0.82, side: THREE.DoubleSide }),
    gateNavy: new THREE.MeshStandardMaterial({ color: C.gateNavy, roughness: 0.42, metalness: 0.3 }),
    gateCross: new THREE.MeshBasicMaterial({ map: canvasTexture(64, 76, (g) => {
      g.fillStyle = '#0b0d11'; g.fillRect(0, 0, 64, 76)
      g.strokeStyle = '#ff4545'; g.lineWidth = 9
      g.beginPath(); g.moveTo(15, 19); g.lineTo(49, 57)
      g.moveTo(49, 19); g.lineTo(15, 57); g.stroke()
    }) }),
    gatePanelBack: new THREE.MeshBasicMaterial({ map: canvasTexture(64, 76, (g) => g.drawImage(gateArrowCanvas(-3 * Math.PI / 4), 0, 0)) }),
    gatePanel: new THREE.MeshBasicMaterial({ map: canvasTexture(64, 76, (g) => g.drawImage(gateArrowCanvas(), 0, 0)) }),
    green: new THREE.MeshStandardMaterial({ color: C.green, roughness: 0.3, metalness: 0.15 }),
    blue: new THREE.MeshStandardMaterial({ color: C.blue, roughness: 0.3, metalness: 0.2 }),
    orange: new THREE.MeshStandardMaterial({ color: C.orange, roughness: 0.4, metalness: 0.1 }),
    psu: new THREE.MeshStandardMaterial({ color: C.psu, roughness: 0.5, metalness: 0.15 }),
    tactile: new THREE.MeshStandardMaterial({ color: C.tactile, roughness: 0.7, metalness: 0.05 }),
    tactileYellow: new THREE.MeshStandardMaterial({ color: C.tactileYellow, roughness: 0.72, metalness: 0.04 }),
    tactileGrey: new THREE.MeshStandardMaterial({ color: C.tactileGrey, roughness: 0.92, metalness: 0.02 }),
    white: new THREE.MeshStandardMaterial({ color: C.white, roughness: 0.45, metalness: 0.05 }),
    boothWorktop: new THREE.MeshStandardMaterial({ color: 0xd9ddde, roughness: 0.62 }),
    exitRed: new THREE.MeshStandardMaterial({ color: C.exitRed, roughness: 0.4, metalness: 0.35 }),
    stopperRed: new THREE.MeshStandardMaterial({ color: C.stopperRed, roughness: 0.58, metalness: 0.05 }),
    glass,
    tintedGlass,
    curtainSteel: createCommonStainless('architectural', { name: 'curtainSteel', color: 0xc8ced6 }),
    curtainCap: new THREE.MeshStandardMaterial({
      name: 'curtainCap',
      map: curtainBrushed,
      color: 0x5c6675,
      roughness: 0.28,
      metalness: 0.64,
      envMap: rampReflection,
      envMapIntensity: 1.45,
    }),
    curtainGasket: new THREE.MeshStandardMaterial({
      name: 'curtainGasket',
      color: 0x171a1f,
      roughness: 0.84,
      metalness: 0.06,
    }),
    curtainSpacer: new THREE.MeshStandardMaterial({
      name: 'curtainSpacer',
      color: 0x2b323b,
      roughness: 0.44,
      metalness: 0.48,
      envMap: rampReflection,
      envMapIntensity: 0.7,
    }),
    curtainGlass: new THREE.MeshStandardMaterial({
      name: 'curtainGlass',
      color: 0xc2e2ec,
      roughness: 0.05,
      metalness: 0.12,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMap: rampReflection,
      envMapIntensity: 1.55,
    }),
    curtainGlassInner: new THREE.MeshStandardMaterial({
      name: 'curtainGlassInner',
      color: 0xaad4de,
      roughness: 0.08,
      metalness: 0.08,
      transparent: true,
      opacity: 0.13,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMap: rampReflection,
      envMapIntensity: 0.85,
    }),
    lightDiffuser: new THREE.MeshStandardMaterial({ color: 0xfff8e8, emissive: 0xfff4d8, emissiveIntensity: 1.5, roughness: 0.4, side: THREE.DoubleSide }),
    courtDivider: new THREE.MeshStandardMaterial({ color: '#343344', roughness: 0.96 }),
    badmintonCourt: new THREE.MeshStandardMaterial({ color: '#237d59', roughness: 0.92 }),
    pickleballCourt: new THREE.MeshStandardMaterial({ color: '#235ba0', roughness: 0.92 }),
    pickleballKitchen: new THREE.MeshStandardMaterial({ color: '#68afc3', roughness: 0.92 }),
    trackRailWeb: new THREE.MeshStandardMaterial({ color: 0x62564c, roughness: 0.82, metalness: 0.25 }),
    ballast: new THREE.MeshStandardMaterial({ map: ballastMap, color: 0xffffff, roughness: 0.96, metalness: 0.02 }),
    ballastSleeper: new THREE.MeshStandardMaterial({ color: 0xc5c2ba, roughness: 0.88, metalness: 0.02 }),
    psdFixedGlass: psdGlass(glass),
    psdMovingGlass: psdGlass(tintedGlass),
    psdIndicator: new THREE.MeshStandardMaterial({ color: 0xffd21c, emissive: 0xffd21c, emissiveIntensity: 0.7, roughness: 0.23 }),
    // The 门's three tones: a walnut frame, a paler leaf, a dark pull. Wood is matte
    // and slightly rough — the one place in the kit that is not metal, enamel or
    // screen — so it reads as timber from the isometric camera.
    wood: new THREE.MeshStandardMaterial({ color: C.wood, roughness: 0.72, metalness: 0.04 }),
    woodLight: new THREE.MeshStandardMaterial({ color: C.woodLight, roughness: 0.7, metalness: 0.04 }),
    woodDark: new THREE.MeshStandardMaterial({ color: C.woodDark, roughness: 0.66, metalness: 0.06 }),
    rampSteel: createCommonStainless('satinSheet', { name: 'rampSteel', color: 0xc0c5ca }),
    rampCladding: createRampCladdingMaterial(),
    rampTread: new THREE.MeshStandardMaterial({ color: 0x51585f, metalness: 0.27, roughness: 0.49 }),
    rampRubber: new THREE.MeshPhysicalMaterial({
      color: 0x171b20, roughness: 0.35, clearcoat: 0.45, clearcoatRoughness: 0.28, envMap: rampReflection, envMapIntensity: 0.7,
    }),
    handrail: new THREE.MeshStandardMaterial({ color: C.rubber, roughness: 0.55, metalness: 0.1 }),
    trainBody: new THREE.MeshStandardMaterial({ color: C.trainBody, roughness: 0.5, metalness: 0 }),
    trainBlue: new THREE.MeshStandardMaterial({ color: C.trainBlue, roughness: 0.3, metalness: 0.4 }),
    trainDark: new THREE.MeshStandardMaterial({ color: C.trainDark, roughness: 0.45, metalness: 0.3 }),
    bCabGraphite: new THREE.MeshStandardMaterial({ color: 0x505258, roughness: .48 }),
    bCabAccent: new THREE.MeshStandardMaterial({ color: 0x83b3ce, roughness: .42 }),
    trainRoof: new THREE.MeshStandardMaterial({ color: C.trainRoof, roughness: 0.55, metalness: 0 }),
    trainInterior: new THREE.MeshStandardMaterial({ color: C.trainInterior, roughness: 0.85, metalness: 0.05, side: THREE.DoubleSide }),
    trainSeat: new THREE.MeshStandardMaterial({ color: C.trainSeat, roughness: 0.7, metalness: 0.1 }),
    trainGlass: new THREE.MeshStandardMaterial({ color: C.trainGlass, roughness: 0.12, metalness: 0.5 }),
    trainTrim: new THREE.MeshStandardMaterial({ color: C.trainTrim, roughness: 0.4, metalness: 0.25 }),
    // Atlas slots use overlapping decal footprints: empty pixels must never occlude the active mark.
    nanjingTrainMark: new THREE.MeshBasicMaterial({map:canvasTexture(256,256,()=>{}),alphaTest:.01}),
    trainMark: new THREE.MeshBasicMaterial({ map: canvasTexture(384, 150, (g) => drawMetroMark(g, 64, 75, 140, `#${C.trainMark.toString(16).padStart(6, '0')}`)), transparent: true, alphaTest: .01 }),
    headlight: new THREE.MeshBasicMaterial({ color: 0xfff6e2 }),
    taillight: new THREE.MeshBasicMaterial({ color: 0xff2318 }),
    screen: new THREE.MeshBasicMaterial({ map: canvasTexture(128, 96, (g) => g.drawImage(lcdCanvas(), 0, 0)), side: THREE.DoubleSide }),
    desktopScreen: new THREE.MeshBasicMaterial({ map: canvasTexture(256, 160, drawDesktopScreen), side: THREE.DoubleSide }),
    vendingPanel: machineFaceMaterial(VENDING_FACES.compact.payment, 576, drawVendingPanel),
    vendingWidePanel: machineFaceMaterial(VENDING_FACES.wide.payment, 576, drawVendingPanel),
    vendingBase: machineFaceMaterial(VENDING_FACES.compact.base, 96, drawVendingBase),
    vendingWideBase: machineFaceMaterial(VENDING_FACES.wide.base, 96, drawVendingBase),
    atmMarquee: machineFaceMaterial(VENDING_FACES.atm.marquee, 64, drawAtmMarquee),
    atmScreen: machineFaceMaterial(VENDING_FACES.atm.screen, 160, drawAtmScreen),
    machineRed: new THREE.MeshStandardMaterial({ color: 0x982b39, roughness: .38, metalness: .14 }),
    machineSteel: createCommonStainless('satinSheet', { name: 'machineSteel', color: 0xa1aab5 }),
    cabinetLight: new THREE.MeshBasicMaterial({ color: 0xe1f5fc }),
    // The fallback 指示牌 face, for a caller with no station document behind it:
    // the default front at its own size, drawn by the same code a placed sign
    // uses. A real piece gets its own per-face plate from `ModuleContext.signFace`.
    // It is the one plate minted before the pictograms have decoded, so
    // `refreshSignFaceMaterial` reprints it when they land.
    signFace: litPanelMaterial(
      canvasTexture(signPlate(PANEL_SIZE).width, signPlate(PANEL_SIZE).height, (g) => {
        drawSignPanel(g, fallbackSignBoards().front, { lines: [], panel: PANEL_SIZE }, 'left')
      }),
    ),
    shelfPanel: new THREE.MeshStandardMaterial({ map: canvasTexture(128, 256, (g) => g.drawImage(shelfPanelCanvas(), 0, 0)), roughness: 0.6, metalness: 0.35 }),
    shelfGoods: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65, metalness: 0.05 }),
    shelfGoodsLeather: new THREE.MeshStandardMaterial({ roughness: .53, metalness: 0, vertexColors: true }),
    shelfGoodsMatte: new THREE.MeshStandardMaterial({ roughness: .88, metalness: 0, vertexColors: true }),
    shelfGoodsTextile: new THREE.MeshStandardMaterial({
      map: canvasTexture(...textileAtlasSize, g => drawTextileAtlas(g, false)),
      normalMap: canvasTexture(...textileAtlasSize, g => drawTextileAtlas(g, true), false),
      roughness: .93, metalness: 0, vertexColors: true,
    }),
    retailPrint: new THREE.MeshStandardMaterial({
      map: retailAtlasMap, roughness: .55,
    }),
    retailColdPrint: new THREE.MeshStandardMaterial({
      map: retailAtlasMap, emissiveMap: retailAtlasMap, emissive: 0xcce8ff, emissiveIntensity: .58, roughness: .55,
    }),
    retailWarmPrint: new THREE.MeshStandardMaterial({
      map: retailAtlasMap, emissiveMap: retailAtlasMap, emissive: 0xffe0b2, emissiveIntensity: .52, roughness: .55,
    }),
    retailColdBack: new THREE.MeshStandardMaterial({
      color: C.white, emissive: 0x9ec4d8, emissiveIntensity: .52, roughness: .45, metalness: .02,
    }),
    retailWarmBack: new THREE.MeshStandardMaterial({
      color: C.white, emissive: 0xd8b482, emissiveIntensity: .46, roughness: .45, metalness: .02,
    }),
    retailColdGoods: new THREE.MeshStandardMaterial({
      color: 0xffffff, emissive: 0x627c8c, emissiveIntensity: .42, roughness: .65, metalness: .05,
    }),
    retailWarmGoods: new THREE.MeshStandardMaterial({
      color: 0xffffff, emissive: 0x7a6246, emissiveIntensity: .38, roughness: .65, metalness: .05,
    }),
    retailColdLight: new THREE.MeshStandardMaterial({ color: 0xf0fbff, emissive: 0xdff5ff, emissiveIntensity: 1.35 }),
    retailWarmLight: new THREE.MeshStandardMaterial({ color: 0xffebc3, emissive: 0xffd28a, emissiveIntensity: 1.35 }),
    clockDial: new THREE.MeshStandardMaterial({ color: C.white, emissive: 0xf4f4ec, emissiveIntensity: .62, roughness: .5, metalness: .02 }),
    // Satin stainless shared by every bin and steel door, released with the model material kit.
    binSteel: createCommonStainless('satinSheet', { name: 'binSteel', color: 0xcecec6 }),
    // Clear decal backgrounds preserve the cabinet shading between the stickers.
    // Lit standard materials so non-illuminated printed stickers never emit light in the dark.
    binLabels: new THREE.MeshStandardMaterial({ map: canvasTexture(1024, 768, (g) => g.drawImage(binLabelCanvas(), 0, 0)), transparent: true, depthWrite: false, roughness: 0.55, metalness: 0.02 }),
    fireLabels: new THREE.MeshStandardMaterial({ map: canvasTexture(512, 576, (g) => g.drawImage(fireLabelCanvas(), 0, 0)), transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.55, metalness: 0.02 }),
    fireStationLabels: new THREE.MeshStandardMaterial({
      map: canvasTexture(768, 960, (g) => drawFireStationGlassLabel(g, 768, 960)),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      roughness: 0.55,
      metalness: 0.02,
    }),
    ledGreen: new THREE.MeshBasicMaterial({ color: 0x48e08a }),
    ledRed: new THREE.MeshBasicMaterial({ color: 0xff5d47 }),
    glow: new THREE.MeshBasicMaterial({ color: 0xf7ecc8, side: THREE.DoubleSide }),
    // The fallback 站名 / 线网图 faces, for a caller with no station document and no
    // artwork behind it (a unit test): the neutral name, and the drawn placeholder board
    // for a station with no lines. Both are drawn by the same code those pieces print
    // with, and the map's is cut to the **real panel** (`sim/linemaps.ts`), so a
    // station-less build shows a board of the right shape rather than a placeholder
    // square. Neither is reprinted later — no artwork decodes for either, unlike the
    // sign's pictograms.
    calligraphyInk: new THREE.MeshBasicMaterial({
      map: canvasTexture(
        calligraphyPlate(CALLIGRAPHY_FALLBACK_PANEL).width,
        calligraphyPlate(CALLIGRAPHY_FALLBACK_PANEL).height,
        (g) => drawCalligraphyPanel(g, { text: t('metro_station'), style: 'kai', axis: 'h', panel: CALLIGRAPHY_FALLBACK_PANEL }),
      ),
      transparent: true,
      side: THREE.FrontSide,
    }),
    lineMapPlaceholder: litPanelMaterial(
      canvasTexture(lineMapPlaceholderPlate(LINE_MAP_FALLBACK_PANEL).width, lineMapPlaceholderPlate(LINE_MAP_FALLBACK_PANEL).height, (g) => {
        drawLineMapPlaceholder(g, { lines: [], stationName: '', panel: LINE_MAP_FALLBACK_PANEL })
      }),
    ),
  }
  onDisposeModelMaterials(materials, () => rampReflection.dispose())
  onDisposeModelMaterials(materials, () => materials.shelfGoodsTextile.normalMap?.dispose())
  return materials
}

/** The panel the kit's fallback inscription is cut to, metres. */
const CALLIGRAPHY_FALLBACK_PANEL = { w: 2, h: 1 }

/** The panel the kit's fallback map board is cut to: the piece's own board. */
const LINE_MAP_FALLBACK_PANEL = { w: LINE_MAP_PANEL_W, h: LINE_MAP_PANEL_H }

/**
 * The boards a sign with nothing of its own is drawn with: the station's default
 * front, and an empty back. One function so the material minted at import time and
 * the reprint that follows the pictograms cannot disagree about what the fallback
 * is.
 */
function fallbackSignBoards(): SignBoards {
  return makeSignBoards(undefined, null)
}

/**
 * Reprint the fallback 指示牌 plate in place.
 *
 * `mats.signFace` is the only board drawn before the pictograms have decoded — it
 * is minted with `createModelMaterials`, which every scene builds in its
 * constructor — so once the art lands this redraws that one canvas over the
 * texture it already owns. A placed sign does not need it: its plate is drawn from
 * the module document, after the art is in hand (`render/scene.ts`).
 */
export function refreshSignFaceMaterial(mats: ModelMaterials): void {
  const canvas = (mats.signFace.map as THREE.CanvasTexture | null)?.image as HTMLCanvasElement | undefined
  const g = canvas?.getContext('2d')
  if (!canvas || !g) return
  drawSignPanel(g, fallbackSignBoards().front, { lines: [], panel: PANEL_SIZE }, 'left')
  const texture = mats.signFace.map
  if (texture) texture.needsUpdate = true
}

const materialDisposers = new WeakMap<ModelMaterials, Array<() => void>>()

/** Register a cleanup hook owned by a `ModelMaterials` kit (e.g. lazy shared train cabin materials). */
export function onDisposeModelMaterials(m: ModelMaterials, dispose: () => void): void {
  let list = materialDisposers.get(m)
  if (!list) { list = []; materialDisposers.set(m, list) }
  list.push(dispose)
}

export function disposeModelMaterials(m: ModelMaterials): void {
  const extra = materialDisposers.get(m)
  if (extra) {
    materialDisposers.delete(m)
    for (const fn of extra) fn()
  }
  const disposedMaterials = new Set<THREE.Material>()
  const disposedTextures = new Set<THREE.Texture>()
  for (const value of Object.values(m)) {
    const list = Array.isArray(value) ? value : [value]
    for (const mat of list as THREE.Material[]) {
      if (!mat || disposedMaterials.has(mat)) continue
      disposedMaterials.add(mat)
      const t = (mat as THREE.MeshStandardMaterial).map
      if (t && !disposedTextures.has(t)) {
        disposedTextures.add(t)
        t.dispose()
      }
      mat.dispose()
    }
  }
}

/** Free every geometry a module group owns. Materials are shared, so kept. */
export function disposeObject(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    // BatchedMesh.dispose owns its geometry AND matrix/indirection textures.
    // Disposing the geometry separately would emit its release event twice.
    const batch = mesh as THREE.BatchedMesh
    if (batch.isBatchedMesh) { batch.dispose(); return }
    // A 广告牌 / 电视 lit face draws a quad `render/adArt.ts` owns and shares with
    // every screen on the same panel; freeing it here would leave the next rebuild
    // drawing a disposed geometry.
    if (!isSharedGeometry(mesh)) mesh.geometry.dispose()
    // **An `InstancedMesh` also owns its instance buffers**, and `geometry.dispose()`
    // does not touch them: three frees `instanceMatrix`/`instanceColor` only on the
    // mesh's own `dispose` event. A contact-blob batch, an escalator's step band and
    // a shelf's goods are all instanced and rebuilt on every edit, so without this
    // every rebuild left a dead GL buffer per batch on the GPU for the session.
    const im = mesh as THREE.InstancedMesh
    if (im.isInstancedMesh) im.dispose()
  })
}

/** True for a mesh whose geometry is owned elsewhere (see `plateOf`). */
export function isSharedGeometry(mesh: THREE.Mesh): boolean {
  return mesh.userData.sharedGeometry === true
}

/* ------------------------------------------------------------------ helpers */

export function slab(parent: THREE.Object3D, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat)
  m.position.set(x, y, z)
  parent.add(m)
  return m
}

/**
 * A plane. `yaw` spins it about z *after* it is tipped upright (order `ZXY`), so
 * the normal is a horizontal direction:
 *   0 → −y (the front/approach face), π → +y, π/2 → +x, −π/2 → −x.
 * `tilt` then leans it back off vertical, so its normal looks up as well — the
 * 闸机's screen sits on the head's sloped shoulder, facing the passenger.
 */
export function plate(parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, x: number, y: number, z: number, yaw: number, tilt = 0): THREE.Mesh {
  return plateOf(parent, new THREE.PlaneGeometry(w, h), mat, x, y, z, yaw, tilt)
}

/**
 * The same plane around a geometry the caller already owns — how a
 * 装饰 screen mounts the lit face whose UVs are pre-cut to the panel
 * (`render/adArt.ts`). `yaw` and `tilt` turn the plate exactly as `plate` does.
 *
 * The geometry is `adArt`'s and is **shared** by every screen printing the same
 * panel, so it is tagged: `disposeObject` must not free it with the module group
 * the mesh happens to live in (see `isSharedGeometry`).
 */
export function plateOf(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  yaw: number,
  tilt = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(geometry, mat)
  m.userData.sharedGeometry = true
  m.position.set(x, y, z)
  m.rotation.order = 'ZXY'
  m.rotation.set(Math.PI / 2 - tilt, 0, yaw)
  parent.add(m)
  return m
}

/** Round the top rim of a cabinet with a slightly inset cap. */
export function capTop(parent: THREE.Object3D, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, h = 0.06): void {
  slab(parent, mat, x, y, z + h / 2, sx * 0.94, sy * 0.94, h)
}

/**
 * A **trapezoidal prism**: a box whose top face is shorter than its base, so a
 * cabinet can wear the reference gate's 115° shoulder instead of reading as a
 * plain brick. `y0`/`y1` are the base's near and far faces, `yt0`/`yt1` the top's,
 * and the prism spans `xw` centred on 0 from `z0` to `z1`. Flat-shaded (every
 * triangle keeps its own vertices), which is what the kit's boxy look wants.
 */
export function prism(
  parent: THREE.Object3D,
  mat: THREE.Material,
  xw: number,
  y0: number,
  y1: number,
  yt0: number,
  yt1: number,
  z0: number,
  z1: number,
): THREE.Mesh {
  const hx = xw / 2
  const corner = (x: number, y: number, z: number): [number, number, number] => [x, y, z]
  const c: Array<[number, number, number]> = [
    corner(-hx, y0, z0),
    corner(hx, y0, z0),
    corner(hx, y1, z0),
    corner(-hx, y1, z0),
    corner(-hx, yt0, z1),
    corner(hx, yt0, z1),
    corner(hx, yt1, z1),
    corner(-hx, yt1, z1),
  ]
  // Outward-wound quads: base, top, both shoulders, then the two flanks.
  const quads = [
    [0, 3, 2, 1],
    [4, 5, 6, 7],
    [0, 1, 5, 4],
    [2, 3, 7, 6],
    [1, 2, 6, 5],
    [3, 0, 4, 7],
  ]
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  for (const [x, y, z] of c) {
    pos.push(x, y, z)
    uv.push(x + 0.5, z)
  }
  for (const [a, b, cc, d] of quads) idx.push(a, b, cc, a, cc, d)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2))
  geo.setIndex(idx)
  // Split the shared corners before computing normals: an indexed prism would
  // average them across faces and shade the hard shoulder round.
  const flat = geo.toNonIndexed()
  geo.dispose()
  flat.computeVertexNormals()
  const m = new THREE.Mesh(flat, mat)
  parent.add(m)
  return m
}

/* -------------------------------------------------------------- module kit */

/**
 * One printed board, as a model mounts it: the material that lights the mesh, and —
 * for a face cut from a **real image** — the quad whose UVs hold the crop window that
 * fits the picture to the panel (`render/panelUv.ts`). A drawn plate has no geometry of
 * its own: it is cut to the panel, so the model mounts a plain `plate` at that size.
 *
 * `texture` names the pixels when the caller mints them, so a plate this system owns can
 * be repainted in place (`PlateSystem.redrawDecorPlates`); a face shared out of an art
 * cache (the 线网图's poster) has none, because nothing about it follows the document.
 */
export interface PrintedFace {
  material: THREE.Material
  geometry?: THREE.BufferGeometry
  texture?: THREE.Texture
}

export interface ModuleContext {
  /** Requested independent model detail tier (`high`, `balanced`, or `low`). Defaults to `high`. */
  detail?: ModelDetail
  /** Unity fits the canonical exit prefab to the placed width and length. */
  canonicalExitLength?: boolean
  /** Proposed geometry neighbours, separate from the immutable station caches. */
  previewCandidates?: readonly Module[]
  /** A fence preview overlays candidate connections without copying the document. */
  fenceConnections?: FenceConnectionIndex
  mats: ModelMaterials
  /**
   * The station's ad artwork. A 装饰 screen prints its frozen `cfg.poster`
   * through this, so the pixels and their aspect crop live in one place
   * (`render/adArt.ts`) and the module only names a slug.
   */
  ads: AdArt
  data: StationData
  /** `x,y,z` key -> true for cells whose top finish is the track bed. */
  trackCells: Set<string>
  /**
   * The lit station plate for one 电视, keyed by module id: the line shield, the
   * three 列车开往 cards and the clock. The scene owns it because it is the only
   * place holding both the station document and the live train poses
   * (`render/stationDisplay.ts` draws it).
   */
  tvPlate: (id: string, x: number, y: number) => THREE.Texture
  /**
   * How one 电视 draws itself among the others on its cell: alone, or as one half
   * of a back-to-back pair sharing a single housing (`sim/tvs.ts`). The caller
   * holds the station's module list, which is the only thing that knows whether
   * there is an opposite number beside it and which of the two hangs the pair.
   *
   * Omitted by a caller with no station behind it (a unit test), which reads as a
   * lone 电视 — drawn exactly as it was before a pair could share a cell.
   */
  tvPairSlot?: (id: string) => TvPairSlot
  /**
   * The lit face of one 指示牌, keyed by module id and **face**: a board's two
   * sides print their own boards — 正面 on the left face and 背面 on the right — so
   * a one-sided sign is one plate and a two-sided sign is two (`render/signFace.ts`
   * composes them from `sim/sign.ts`). `panel` is the pair's shared size
   * (`signBoardsPanel`), which is what the plate is cut to: the two faces are two
   * plates on one piece of hardware, so a short back prints on the same steel as a
   * long front. The scene owns it because it is the only place holding the station
   * document the line shields read their colours from.
   *
   * It is a **material**, not a bare texture. A face is a `MeshBasicMaterial` whose
   * map is that texture, and a mesh handed a texture where it expects a material
   * cannot draw at all — which is exactly what every lit sign face in the station
   * used to do, leaving the model's own black panel showing through.
   *
   * Omitted by a caller with no station behind it (a unit test), which falls back
   * to the shared default face.
   */
  signFace?: (id: string, layout: SignLayout, face: 'left' | 'right', panel: SignPanelSize, bg?: string) => THREE.Material
  /**
   * The ink of one 站名, keyed by module id: the station's own name
   * (`StationData.name`, read by the plate system from the live document) written
   * in the piece's hand and cut to the piece's panel. A **material** (carried as a
   * `PrintedFace`, like the 线网图's), for the same reason a 指示牌's face is one — and
   * transparent, because an inscription is brush strokes on the wall rather than a
   * printed board.
   *
   * Omitted by a caller with no station behind it (a unit test), which falls back
   * to the kit's own neutral inscription.
   */
  calligraphyFace?: (
    id: string,
    spec: { style: CalligraphyStyle; axis: CalligraphyAxis; panel: { w: number; h: number }; showEnglish?: boolean; colour?: string },
  ) => PrintedFace
  /**
   * The printed face of one 线网图: the supplied 线网示意图 (`render/lineMapArt.ts`) once
   * its pixels are in hand, and the drawn placeholder board before that
   * (`render/lineMapFace.ts`). One face serves **both** faces of the free-standing
   * totem.
   *
   * `geometry` is the pre-cut quad a **real image** needs — its UV window is the
   * centred crop that fits the poster to the panel, so a map is never stretched — and
   * is absent for a drawn board, which is cut to the panel and mounts as a plain
   * `plate` at that size.
   *
   * Omitted by a caller with no scene behind it (a unit test), which falls back to the
   * kit's own empty map board.
   */
  lineMapFace?: (id: string, panel: { w: number; h: number }) => PrintedFace
  /** A floor/wall finish material, so a stair can wear the floor it serves. */
  finish: (id: FinishId) => THREE.Material
  /** True when building the translucent placement ghost, not a placed module. */
  preview?: boolean
  /**
   * A sink for the materials a builder mints **for this call alone**.
   *
   * `disposeObject` keeps materials, because almost every one of them is the
   * shared kit in `mats` — but five builders print a canvas of their own (a 电视
   * plate, a 站台门 header, an 出入口 header, the 售票机 marquee, a room's 招牌) and
   * mint a material to wrap it. Those are new on every rebuild, so if nobody
   * records them a 5-minute build session uploads a fresh texture per module per
   * edit and never deletes one. A builder that makes one pushes it here; the scene
   * disposes exactly this list when it rebuilds (`clearModules`), which is safe
   * precisely because nothing shared is ever pushed.
   *
   * Omitted by a caller with no rebuild cycle behind it (a palette thumbnail pass
   * or a unit test); those leak nothing because they run once.
   */
  owned?: THREE.Material[]
}


/**
 * Top-face inset below the ceiling underside (`z = ceiling`) for ceiling-mounted
 * plates, housings, and suspension rods. Suspended/hang ceiling finishes use
 * `THREE.DoubleSide`, so coplanar top faces at `z = ceiling` z-fight through
 * the ceiling when viewed from above.
 */
export const CEILING_MOUNT_CLEARANCE = 0.003

/**
 * Resolve a ceiling-hung fixture's local mount height above `mod.z + 1`.
 * In a standalone exploded view, ceiling slabs and upper floors are stripped
 * or shifted apart, so preserve the mount resolved against the source station.
 */
export function modelCeilingLocal(ctx: ModuleContext, mod: Module, fallback?: number): number {
  const preset = explodedCeilingLocal(ctx.data, mod.id)
  if (preset !== undefined) return preset
  const dynamicFallback = ctx.data.floors && ctx.data.floors.length > 0 && !mod.ceilingAnchored
    ? floorHeightAt(mod.z, ctx.data.floors, ctx.data.levelBase ?? 0, ctx.data.storeyHeight) - 1
    : fallback
  return hangCeilingLocal(mod, ctx.data.cells, ctx.data.modules, dynamicFallback)
}

/** Place a wall-mounted group flush onto a saved shaped-wall face (`cfg.wallFace`). */
export function applyWallFace(group: THREE.Group, mod: Module, localCenterX = 0): boolean {
  const face = (mod.cfg as { wallFace?: { x: number; y: number; turn: number; lift: number } } | undefined)?.wallFace
  if (!face) return false
  const angle = (face.turn * Math.PI) / 2
  group.rotation.z = angle
  group.position.set(
    mod.x + face.x - Math.cos(angle) * localCenterX - Math.sin(angle) * 0.5,
    mod.y + face.y - Math.sin(angle) * localCenterX + Math.cos(angle) * 0.5,
    mod.z + 1 + face.lift,
  )
  return true
}

/** Position a locally-built group at its cell and apply the 90° rotation. */
export function placeLocal(group: THREE.Group, mod: Module): THREE.Group {
  if (applyWallFace(group, mod)) return group
  group.position.set(mod.x + 0.5, mod.y + 0.5, mod.z + 1)
  if (mod.rot) group.rotation.z = (mod.rot * Math.PI) / 2
  return group
}

/** Place a floor-standing model shifted by a signed local-y edge inset (+y trailing or −y wall edge). */
export function placeLocalWithEdgeInset(group: THREE.Group, mod: Module, inset: number, modules?: readonly Module[]): THREE.Group {
  const rot = ((mod.rot ?? 0) % 4 + 4) % 4
  const offsets: Array<[number, number]> = [[0, inset], [-inset, 0], [0, -inset], [inset, 0]]
  const [dx, dy] = offsets[rot]!
  // Backed against a floor-standing curtain, the piece steps towards its tile
  // centre so its back clears the glazing (`edgeDecorCurtainOffset`).
  let sx = 0
  let sy = 0
  if (modules) {
    const [ox, oy] = edgeDecorCurtainOffset(modules, mod)
    sx = ox
    sy = oy
  }
  group.position.set(mod.x + 0.5 + dx + sx, mod.y + 0.5 + dy + sy, mod.z + 1)
  if (mod.rot) group.rotation.z = (mod.rot * Math.PI) / 2
  return group
}

/** Place a floor-standing model with its local +y back on the tile's trailing edge. */
export function placeLocalAtEdge(group: THREE.Group, mod: Module, depth: number, modules?: readonly Module[]): THREE.Group {
  return placeLocalWithEdgeInset(group, mod, 0.5 - depth / 2, modules)
}

/**
 * A material minted for one build, handed to the context's `owned` sink so the
 * scene can dispose it with the module group it belongs to (see `ModuleContext.owned`).
 * Every use of this is a canvas print that is new on each rebuild and that
 * `disposeObject` would otherwise keep forever.
 */
export function ownedMaterial<T extends THREE.Material>(ctx: ModuleContext, mat: T): T {
  ctx.owned?.push(mat)
  return mat
}

/* ----------------------------------------------------------------- fence */

/** Round stainless tubes, as in the station railings (§5.2). */
export function fenceTube(g: THREE.Group, mat: THREE.Material, from: [number, number, number], to: [number, number, number], radius: number): THREE.Mesh {
  const a = new THREE.Vector3(...from)
  const b = new THREE.Vector3(...to)
  const delta = b.clone().sub(a)
  const mesh = new THREE.Mesh(tierCylinderGeometry(radius, radius, delta.length(), 12, 6, 3, true), mat)
  mesh.position.copy(a.add(b).multiplyScalar(0.5))
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize())
  mesh.castShadow = true
  mesh.receiveShadow = true
  g.add(mesh)
  return mesh
}

/** Floor shoe, upright and two glass clamps on a stainless fence post. */
export function fencePost(g: THREE.Group, mats: ModelMaterials, x: number, y: number): void {
  if (!isLowDetail()) slab(g, mats.steel, x, y, 0.018, 0.11, 0.11, 0.036)
  fenceTube(g, mats.steel, [x, y, 0.035], [x, y, 0.97], 0.026)
  if (isHighDetail()) for (const z of [0.23, 0.78]) slab(g, mats.steel, x, y, z, 0.075, 0.055, 0.035)
}

/**
 * Draw the panel `fenceArms` describes: rails and glass along each arm, the
 * centre joint post, and an end post on every capped end. Shared by a 围栏 cell
 * and by the fence half of a **doorless** 闸机, so a run drawn across both reads
 * as one barrier. The arms are in cell-centre metres, ±0.5 being a cell edge.
 */
export function drawFence(g: THREE.Group, mats: ModelMaterials, arms: FenceArms, centrePost = true, variant: 'glass' | 'gate' | 'iron' = 'glass'): void {
  const { x0, x1, y0, y1, capE, capW, capN, capS } = arms
  const gate = variant === 'gate'
  const iron = variant === 'iron'
  // Glass is held by clamps with an exposed lower edge. The gate raises the
  // leaf and omits the sill and middle upright, keeping the ground decal clear.
  const rail = (a: number, b: number, alongY: boolean): void => {
    const len = b - a
    const at = (s: number, z: number): [number, number, number] => alongY ? [0, s, z] : [s, 0, z]
    fenceTube(g, mats.steel, at(a, 0.97), at(b, 0.97), 0.029)
    if (iron) {
      fenceTube(g, mats.steel, at(a, 0.13), at(b, 0.13), 0.019)
      const count = Math.max(1, Math.round(len / 0.125))
      for (let i = 0; i < count; i++) {
        const s = a + (i + 0.5) * len / count
        if (isLowDetail() && i % 2) continue
        fenceTube(g, mats.steel, at(s, 0.13), at(s, 0.945), 0.012)
      }
    } else {
      const bottom = gate ? 0.2 : 0.11
      const height = 0.89 - bottom
      const mid = (a + b) / 2
      const glassGeo = tierPanelGeometry(alongY ? 0.012 : len - 0.012, alongY ? len - 0.012 : 0.012, height, alongY ? 'x' : 'y', undefined, 1)
      const glassMesh = new THREE.Mesh(glassGeo, mats.glass)
      glassMesh.position.set(alongY ? 0 : mid, alongY ? mid : 0, bottom + height / 2)
      glassMesh.castShadow = true
      glassMesh.receiveShadow = true
      g.add(glassMesh)
      // Paired clamps hold the panel without a heavy bottom crossbar.
      if (isHighDetail()) {
        for (const s of [a + 0.045, b - 0.045]) {
          for (const z of [bottom + 0.07, 0.78]) {
            slab(g, mats.steel, alongY ? 0 : s, alongY ? s : 0, z, alongY ? 0.044 : 0.055, alongY ? 0.055 : 0.044, 0.032)
          }
        }
      }
      if (gate) {
        // Raised leaf edge, hinge barrels and latch distinguish the 门.
        fenceTube(g, mats.steel, at(a + 0.04, 0.2), at(b - 0.04, 0.2), 0.018)
        for (const z of [0.3, 0.77]) fenceTube(g, mats.steel, at(a + 0.045, z - 0.045), at(a + 0.045, z + 0.045), 0.038)
        if (!isLowDetail()) {
          const [x, y] = at(b - 0.09, 0.76)
          slab(g, mats.darkSteel, x, y, 0.76, alongY ? 0.065 : 0.1, alongY ? 0.1 : 0.065, 0.035)
        }
      }
    }
  }
  if (x1 - x0 > 1e-6) rail(x0, x1, false)
  if (y1 - y0 > 1e-6) rail(y0, y1, true)
  // Posts: the centre joint — a plain 围栏 cell's own; the fence half of a
  // doorless 闸机 stands its jamb post against the machine instead — plus an end
  // post on every capped end.
  const post = (x: number, y: number): void => {
    if (!iron) return fencePost(g, mats, x, y)
    fenceTube(g, mats.steel, [x, y, 0.035], [x, y, 0.97], 0.024)
    // Portable iron barrier feet run across the railing, like the reference.
    const alongY = Math.abs(y) > 0 || (x1 === x0 && y1 > y0)
    fenceTube(g, mats.steel, [x - (alongY ? 0.18 : 0), y - (alongY ? 0 : 0.18), 0.035],
      [x + (alongY ? 0.18 : 0), y + (alongY ? 0 : 0.18), 0.035], 0.022)
  }
  if (centrePost && !gate) post(0, 0)
  if (capE || (gate && x1 > 0)) post(arms.postE ?? 0.46, 0)
  if (capW || (gate && x0 < 0)) post(-(arms.postW ?? 0.46), 0)
  if (capN || (gate && y1 > 0)) post(0, arms.postN ?? 0.46)
  if (capS || (gate && y0 < 0)) post(0, -(arms.postS ?? 0.46))
}

/**
 * Stretch a box's per-face UVs from 0..1 to one repeat per metre, so a finish
 * material tiles across the stair at the same scale it tiles across the floor.
 */
function metreUv(geo: THREE.BufferGeometry, sx: number, sy: number, sz: number): void {
  const uv = geo.attributes.uv as THREE.BufferAttribute
  const dims: Array<[number, number]> = [
    [sz, sy],
    [sz, sy], // +x, -x
    [sx, sz],
    [sx, sz], // +y, -y
    [sx, sy],
    [sx, sy], // +z, -z
  ]
  for (let f = 0; f < 6; f++) {
    const [u, v] = dims[f]
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i
      uv.setXY(k, uv.getX(k) * u, uv.getY(k) * v)
    }
  }
  uv.needsUpdate = true
}

/**
 * A slab wearing a finish material. Finish materials read `vertexColors`, so the
 * geometry gets a flat white colour attribute — the AO the mesher bakes in is
 * only meaningful for chunk cells.
 */
export function finishSlab(parent: THREE.Object3D, mat: THREE.Material | THREE.Material[], x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Mesh {
  const geo = new THREE.BoxGeometry(sx, sy, sz)
  metreUv(geo, sx, sy, sz)
  const n = geo.attributes.position.count
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3))
  // A uniform finish covers the entire box. A six-entry material array would
  // submit each face separately and keep the slab out of equipment batching.
  const uniform = Array.isArray(mat) && mat.length === 6 && mat.every(face => face === mat[0])
  const m = new THREE.Mesh(geo, uniform ? mat[0] : mat)
  m.position.set(x, y, z)
  parent.add(m)
  return m
}

/**
 * Register a door leaf so `setDoors` / `setDoorsSides` can slide it. `sign` is
 * the direction it opens along x, `travel` how far (metres) it moves at full
 * open, and `side` which bank it belongs to on a consist (its local ±y); a leaf
 * with no side — a screen door or a lift cabin — answers to both banks.
 */
export function registerDoorLeaf(mesh: THREE.Mesh, sign: number, travel: number, out: THREE.Mesh[], side?: number): void {
  mesh.userData.closedX = mesh.position.x
  mesh.userData.openSign = sign
  mesh.userData.travel = travel
  if (side !== undefined) mesh.userData.side = side
  out.push(mesh)
}

/* ---------------------------------------------------------- PieceBuilder */

/**
 * The abstract base every module builder extends (Lane E, R4 + R5).
 *
 * The shared geometry kit (slab/plate/prism/finishSlab) and the fence
 * panels live here as plain functions so the moved builder bodies call them
 * verbatim, and again as protected methods so a subclass reaches the same kit
 * through inheritance. The module context (materials, ad art, station document)
 * is wired once in the constructor; each piece file adds one subclass.
 */
export abstract class PieceBuilder {
  abstract readonly kind: string
  protected ctx: ModuleContext
  constructor(ctx: ModuleContext) {
    this.ctx = ctx
  }
  protected get detail(): ModelDetail {
    return this.ctx.detail ?? currentModelDetail()
  }
  protected get isHigh(): boolean {
    return this.detail === 'high'
  }
  protected get isBalanced(): boolean {
    return this.detail === 'balanced'
  }
  protected get isLow(): boolean {
    return this.detail === 'low'
  }
  protected segments(high: number, balanced: number, low: number): number {
    return this.detail === 'high' ? high : this.detail === 'balanced' ? balanced : low
  }
  protected tierValue<T>(high: T, balanced: T, low: T): T {
    return this.detail === 'high' ? high : this.detail === 'balanced' ? balanced : low
  }
  protected slab(parent: THREE.Object3D, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Mesh {
    return slab(parent, mat, x, y, z, sx, sy, sz)
  }
  protected plate(parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, x: number, y: number, z: number, yaw: number, tilt = 0): THREE.Mesh {
    return plate(parent, mat, w, h, x, y, z, yaw, tilt)
  }
  protected plateOf(parent: THREE.Object3D, geometry: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, yaw: number, tilt = 0): THREE.Mesh {
    return plateOf(parent, geometry, mat, x, y, z, yaw, tilt)
  }
  protected capTop(parent: THREE.Object3D, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, h = 0.06): void {
    capTop(parent, mat, x, y, z, sx, sy, h)
  }
  protected prism(parent: THREE.Object3D, mat: THREE.Material, xw: number, y0: number, y1: number, yt0: number, yt1: number, z0: number, z1: number): THREE.Mesh {
    return prism(parent, mat, xw, y0, y1, yt0, yt1, z0, z1)
  }
  protected finishSlab(parent: THREE.Object3D, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Mesh {
    return finishSlab(parent, mat, x, y, z, sx, sy, sz)
  }
  protected metreUv(geo: THREE.BufferGeometry, sx: number, sy: number, sz: number): void {
    metreUv(geo, sx, sy, sz)
  }
  protected placeLocal(group: THREE.Group, mod: Module): THREE.Group {
    return placeLocal(group, mod)
  }
  protected ownedMaterial<T extends THREE.Material>(mat: T): T {
    return ownedMaterial(this.ctx, mat)
  }
  protected drawFence(g: THREE.Group, mats: ModelMaterials, arms: FenceArms, centrePost = true): void {
    drawFence(g, mats, arms, centrePost)
  }
}

