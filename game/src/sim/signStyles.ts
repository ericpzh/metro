// City-specific wayfinding sign styles and per-face ground colour rules.
//
// Pure `sim/` module (no DOM, canvas or Three.js). Every sign surface — the 3D
// scene plates, the placement ghosts, the Sign Editor preview strips, the
// palette tiles and the Unity face painter — resolves its city styling and
// foreground ink contrast through this single source of truth.

import { normalizeCityStyle, type CityStyle } from './cityStyles.ts'

export type SignLineStyle =
  | 'shield'
  | 'bar'
  | 'pillar'
  | 'outlined-pill'
  | 'square-num'
  | 'tall-rect'
  | 'circle-num'

export type SignArrowStyle =
  | 'filled'
  | 'chunky-filled'
  | 'chevron'
  | 'stout-chevron'
  | 'slender-chevron'

export type SignIconStyle =
  | 'plain'
  | 'framed'
  | 'outlined-square'
  | 'sharp-outlined'
  | 'light-tile'

export type SignExitStyle =
  | 'green-plate'
  | 'green-outlined'
  | 'green-deep'
  | 'green-full'
  | 'doorway'
  | 'yellow-text'
  | 'yellow-doorway-tile'
  | 'yellow-doorway-outline'

export type SignRodFinish = 'steel' | 'darkSteel'

export type SignBgPresetLabelKey =
  | 'sign_bg_black'
  | 'sign_bg_white'
  | 'sign_bg_yellow'
  | 'sign_bg_slate'
  | 'sign_bg_navy'
  | 'sign_bg_blue'
  | 'sign_bg_green'

export interface SignBgPreset {
  id: string
  colour: string
  labelKey: SignBgPresetLabelKey
}

export interface SignStyleSpec {
  id: CityStyle
  /** Default board ground colour when a face has no custom `frontBg`/`backBg`. */
  defaultBg: string
  /** Exit-wayfinding ground colour preset for this city. */
  exitBg: string
  /** Line display style following the city's real-world wayfinding standard. */
  lineStyle: SignLineStyle
  /** Optional aspect modifier for `'outlined-pill'` badges (`'wide'` for Beijing). */
  lineBadgeAspect?: 'square' | 'wide'
  /** Optional white border stroke around `'square-num'` badges (true in Shanghai, false in Xi'an). */
  lineBorder?: boolean
  /** Arrowhead geometry matching the city's wayfinding typography. */
  arrowStyle: SignArrowStyle
  /** Pictogram framing treatment. */
  iconStyle: SignIconStyle
  /** Exit mark rendering style. */
  exitStyle: SignExitStyle
  /** City-specific exit tile/accent hex colour. */
  exitAccent: string
  /** Hanging sign suspension rod finish (`steel` silver vs matte `darkSteel`). */
  rodFinish: SignRodFinish
  /** Printed frame border colour on dark vs light grounds. */
  frameColourDarkBg: string
  frameColourLightBg: string
  /** Crisp inner perimeter hairline border on dark grounds (Hangzhou signature). */
  innerFrame?: boolean
  /** Quick background presets offered in the editor (in addition to City Default and station line colours). */
  presets: readonly SignBgPreset[]
}

/** Guangzhou default near-black backlit acrylic ground. */
export const SIGN_DEFAULT_BG_GUANGZHOU = '#0d1116'
/** Chongqing default bright white backlit diffuser ground. */
export const SIGN_DEFAULT_BG_CHONGQING = '#f4f6f8'
/** Chongqing standard exit yellow ground. */
export const SIGN_EXIT_BG_CHONGQING = '#f5cf1b'
/** Standard dark slate ground option. */
export const SIGN_SLATE_BG = '#262c34'

/** Foreground ink on dark grounds (matches the original Guangzhou board ink). */
export const SIGN_INK_LIGHT = '#f4f7fa'
/** Foreground ink on light grounds (crisp charcoal). */
export const SIGN_INK_DARK = '#1e2328'

/** Printed plate frame stroke on dark grounds (matches original FRAME constant). */
export const SIGN_FRAME_DARK_BG = '#3c434c'
/** Printed plate frame stroke on light grounds (slim anthracite bezel). */
export const SIGN_FRAME_LIGHT_BG = '#252a30'

const GUANGZHOU_PRESETS: readonly SignBgPreset[] = [
  { id: 'black', colour: SIGN_DEFAULT_BG_GUANGZHOU, labelKey: 'sign_bg_black' },
  { id: 'white', colour: SIGN_DEFAULT_BG_CHONGQING, labelKey: 'sign_bg_white' },
  { id: 'yellow', colour: SIGN_EXIT_BG_CHONGQING, labelKey: 'sign_bg_yellow' },
  { id: 'slate', colour: SIGN_SLATE_BG, labelKey: 'sign_bg_slate' },
]

const SHENZHEN_PRESETS: readonly SignBgPreset[] = [
  { id: 'slate', colour: '#363c42', labelKey: 'sign_bg_slate' },
  { id: 'white', colour: '#e8eaec', labelKey: 'sign_bg_white' },
  { id: 'black', colour: SIGN_DEFAULT_BG_GUANGZHOU, labelKey: 'sign_bg_black' },
  { id: 'green', colour: '#00a34a', labelKey: 'sign_bg_green' },
]

const SHANGHAI_PRESETS: readonly SignBgPreset[] = [
  { id: 'black', colour: '#16191d', labelKey: 'sign_bg_black' },
  { id: 'white', colour: '#eceeed', labelKey: 'sign_bg_white' },
  { id: 'blue', colour: '#19499c', labelKey: 'sign_bg_blue' },
  { id: 'yellow', colour: '#fae018', labelKey: 'sign_bg_yellow' },
]

const BEIJING_PRESETS: readonly SignBgPreset[] = [
  { id: 'navy', colour: '#132642', labelKey: 'sign_bg_navy' },
  { id: 'white', colour: '#eff1f0', labelKey: 'sign_bg_white' },
  { id: 'slate', colour: '#232a33', labelKey: 'sign_bg_slate' },
  { id: 'yellow', colour: '#f2c511', labelKey: 'sign_bg_yellow' },
]

const CHENGDU_PRESETS: readonly SignBgPreset[] = [
  { id: 'slate', colour: '#2b2e31', labelKey: 'sign_bg_slate' },
  { id: 'yellow', colour: '#f7d000', labelKey: 'sign_bg_yellow' },
  { id: 'white', colour: '#f2f4f5', labelKey: 'sign_bg_white' },
  { id: 'black', colour: '#101316', labelKey: 'sign_bg_black' },
]

const CHONGQING_PRESETS: readonly SignBgPreset[] = [
  { id: 'white', colour: SIGN_DEFAULT_BG_CHONGQING, labelKey: 'sign_bg_white' },
  { id: 'yellow', colour: SIGN_EXIT_BG_CHONGQING, labelKey: 'sign_bg_yellow' },
  { id: 'black', colour: SIGN_DEFAULT_BG_GUANGZHOU, labelKey: 'sign_bg_black' },
  { id: 'slate', colour: SIGN_SLATE_BG, labelKey: 'sign_bg_slate' },
]

const WUHAN_PRESETS: readonly SignBgPreset[] = [
  { id: 'navy', colour: '#172f5c', labelKey: 'sign_bg_navy' },
  { id: 'blue', colour: '#1e4996', labelKey: 'sign_bg_blue' },
  { id: 'white', colour: SIGN_DEFAULT_BG_CHONGQING, labelKey: 'sign_bg_white' },
  { id: 'slate', colour: '#1c222b', labelKey: 'sign_bg_slate' },
]

const NANJING_PRESETS: readonly SignBgPreset[] = [
  { id: 'blue', colour: '#0054b4', labelKey: 'sign_bg_blue' },
  { id: 'navy', colour: '#14213f', labelKey: 'sign_bg_navy' },
  { id: 'slate', colour: '#2b2726', labelKey: 'sign_bg_slate' },
  { id: 'white', colour: SIGN_DEFAULT_BG_CHONGQING, labelKey: 'sign_bg_white' },
]

const TIANJIN_PRESETS: readonly SignBgPreset[] = [
  { id: 'black', colour: '#181b1e', labelKey: 'sign_bg_black' },
  { id: 'navy', colour: '#163a68', labelKey: 'sign_bg_navy' },
  { id: 'green', colour: '#008c45', labelKey: 'sign_bg_green' },
  { id: 'white', colour: SIGN_DEFAULT_BG_CHONGQING, labelKey: 'sign_bg_white' },
]

const HANGZHOU_PRESETS: readonly SignBgPreset[] = [
  { id: 'slate', colour: '#22262b', labelKey: 'sign_bg_slate' },
  { id: 'white', colour: SIGN_DEFAULT_BG_CHONGQING, labelKey: 'sign_bg_white' },
  { id: 'blue', colour: '#1a5aa6', labelKey: 'sign_bg_blue' },
  { id: 'green', colour: '#1ea838', labelKey: 'sign_bg_green' },
]

const XIAN_PRESETS: readonly SignBgPreset[] = [
  { id: 'slate', colour: '#212c34', labelKey: 'sign_bg_slate' },
  { id: 'navy', colour: '#3e4f5b', labelKey: 'sign_bg_navy' },
  { id: 'white', colour: '#f2f4f6', labelKey: 'sign_bg_white' },
  { id: 'green', colour: '#008a4e', labelKey: 'sign_bg_green' },
]

const ZHENGZHOU_PRESETS: readonly SignBgPreset[] = [
  { id: 'black', colour: '#181c20', labelKey: 'sign_bg_black' },
  { id: 'yellow', colour: '#ffe000', labelKey: 'sign_bg_yellow' },
  { id: 'white', colour: '#f2f4f6', labelKey: 'sign_bg_white' },
  { id: 'slate', colour: '#6c737c', labelKey: 'sign_bg_slate' },
]

const GUANGZHOU_SIGN_STYLE: SignStyleSpec = {
  id: 'guangzhou',
  defaultBg: SIGN_DEFAULT_BG_GUANGZHOU,
  exitBg: SIGN_EXIT_BG_CHONGQING,
  lineStyle: 'shield',
  arrowStyle: 'chevron',
  iconStyle: 'plain',
  exitStyle: 'green-plate',
  exitAccent: '#1f9c5e',
  rodFinish: 'steel',
  frameColourDarkBg: SIGN_FRAME_DARK_BG,
  frameColourLightBg: SIGN_FRAME_LIGHT_BG,
  presets: GUANGZHOU_PRESETS,
}

const SHENZHEN_SIGN_STYLE: SignStyleSpec = {
  id: 'shenzhen',
  defaultBg: '#363c42',
  exitBg: '#00a34a',
  lineStyle: 'outlined-pill',
  lineBadgeAspect: 'square',
  arrowStyle: 'slender-chevron',
  iconStyle: 'outlined-square',
  exitStyle: 'green-outlined',
  exitAccent: '#00a34a',
  rodFinish: 'darkSteel',
  frameColourDarkBg: '#202428',
  frameColourLightBg: SIGN_FRAME_LIGHT_BG,
  presets: SHENZHEN_PRESETS,
}

const SHANGHAI_SIGN_STYLE: SignStyleSpec = {
  id: 'shanghai',
  defaultBg: '#16191d',
  exitBg: '#eceeed',
  lineStyle: 'square-num',
  lineBorder: true,
  arrowStyle: 'stout-chevron',
  iconStyle: 'sharp-outlined',
  exitStyle: 'yellow-text',
  exitAccent: '#fae018',
  rodFinish: 'darkSteel',
  frameColourDarkBg: '#2c3138',
  frameColourLightBg: SIGN_FRAME_LIGHT_BG,
  presets: SHANGHAI_PRESETS,
}

const BEIJING_SIGN_STYLE: SignStyleSpec = {
  id: 'beijing',
  defaultBg: '#132642',
  exitBg: '#00613b',
  lineStyle: 'outlined-pill',
  lineBadgeAspect: 'wide',
  arrowStyle: 'stout-chevron',
  iconStyle: 'outlined-square',
  exitStyle: 'green-deep',
  exitAccent: '#00613b',
  rodFinish: 'steel',
  frameColourDarkBg: '#556884',
  frameColourLightBg: SIGN_FRAME_LIGHT_BG,
  presets: BEIJING_PRESETS,
}

const CHENGDU_SIGN_STYLE: SignStyleSpec = {
  id: 'chengdu',
  defaultBg: '#2b2e31',
  exitBg: '#f7d000',
  lineStyle: 'pillar',
  arrowStyle: 'slender-chevron',
  iconStyle: 'light-tile',
  exitStyle: 'yellow-doorway-tile',
  exitAccent: '#f7d000',
  rodFinish: 'darkSteel',
  frameColourDarkBg: '#3f444a',
  frameColourLightBg: SIGN_FRAME_LIGHT_BG,
  presets: CHENGDU_PRESETS,
}

const CHONGQING_SIGN_STYLE: SignStyleSpec = {
  id: 'chongqing',
  defaultBg: SIGN_DEFAULT_BG_CHONGQING,
  exitBg: SIGN_EXIT_BG_CHONGQING,
  lineStyle: 'bar',
  arrowStyle: 'chevron',
  iconStyle: 'framed',
  exitStyle: 'doorway',
  exitAccent: SIGN_INK_DARK,
  rodFinish: 'darkSteel',
  frameColourDarkBg: SIGN_FRAME_DARK_BG,
  frameColourLightBg: SIGN_FRAME_LIGHT_BG,
  presets: CHONGQING_PRESETS,
}

const WUHAN_SIGN_STYLE: SignStyleSpec = {
  id: 'wuhan',
  defaultBg: '#172f5c',
  exitBg: '#172f5c',
  lineStyle: 'outlined-pill',
  lineBadgeAspect: 'square',
  arrowStyle: 'chevron',
  iconStyle: 'outlined-square',
  exitStyle: 'doorway',
  exitAccent: SIGN_INK_LIGHT,
  rodFinish: 'darkSteel',
  frameColourDarkBg: '#3f5a87',
  frameColourLightBg: SIGN_FRAME_LIGHT_BG,
  presets: WUHAN_PRESETS,
}

const NANJING_SIGN_STYLE: SignStyleSpec = {
  id: 'nanjing',
  defaultBg: '#0054b4',
  exitBg: '#14213f',
  lineStyle: 'circle-num',
  arrowStyle: 'chevron',
  iconStyle: 'outlined-square',
  exitStyle: 'green-deep',
  exitAccent: '#009e47',
  rodFinish: 'steel',
  frameColourDarkBg: '#b8c0c8',
  frameColourLightBg: '#6c747e',
  presets: NANJING_PRESETS,
}

const TIANJIN_SIGN_STYLE: SignStyleSpec = {
  id: 'tianjin',
  defaultBg: '#181b1e',
  exitBg: '#008c45',
  lineStyle: 'outlined-pill',
  lineBadgeAspect: 'square',
  arrowStyle: 'chunky-filled',
  iconStyle: 'outlined-square',
  exitStyle: 'green-full',
  exitAccent: '#008c45',
  rodFinish: 'darkSteel',
  frameColourDarkBg: '#3a4048',
  frameColourLightBg: SIGN_FRAME_LIGHT_BG,
  presets: TIANJIN_PRESETS,
}

const HANGZHOU_SIGN_STYLE: SignStyleSpec = {
  id: 'hangzhou',
  defaultBg: '#22262b',
  exitBg: '#1ea838',
  lineStyle: 'outlined-pill',
  lineBadgeAspect: 'square',
  arrowStyle: 'slender-chevron',
  iconStyle: 'outlined-square',
  exitStyle: 'green-outlined',
  exitAccent: '#1ea838',
  rodFinish: 'darkSteel',
  frameColourDarkBg: '#dce2e8',
  frameColourLightBg: SIGN_FRAME_LIGHT_BG,
  innerFrame: true,
  presets: HANGZHOU_PRESETS,
}

const XIAN_SIGN_STYLE: SignStyleSpec = {
  id: 'xian',
  defaultBg: '#212c34',
  exitBg: '#3e4f5b',
  lineStyle: 'square-num',
  lineBorder: false,
  arrowStyle: 'slender-chevron',
  iconStyle: 'outlined-square',
  exitStyle: 'yellow-text',
  exitAccent: '#f5c418',
  rodFinish: 'darkSteel',
  frameColourDarkBg: '#929ca6',
  frameColourLightBg: '#5c656e',
  presets: XIAN_PRESETS,
}

const ZHENGZHOU_SIGN_STYLE: SignStyleSpec = {
  id: 'zhengzhou',
  defaultBg: '#181c20',
  exitBg: '#ffe000',
  lineStyle: 'tall-rect',
  arrowStyle: 'chunky-filled',
  iconStyle: 'outlined-square',
  exitStyle: 'yellow-doorway-outline',
  exitAccent: '#ffe000',
  rodFinish: 'darkSteel',
  frameColourDarkBg: '#2b3036',
  frameColourLightBg: '#c4cad2',
  presets: ZHENGZHOU_PRESETS,
}

/**
 * Per-city wayfinding sign style registry. All 12 `CityStyle` identities carry
 * photo-verified real-world ground, line badge, arrow, icon, exit, frame and rod specs.
 */
export const CITY_SIGN_STYLES: Readonly<Record<CityStyle, SignStyleSpec>> = {
  guangzhou: GUANGZHOU_SIGN_STYLE,
  shenzhen: SHENZHEN_SIGN_STYLE,
  shanghai: SHANGHAI_SIGN_STYLE,
  beijing: BEIJING_SIGN_STYLE,
  chengdu: CHENGDU_SIGN_STYLE,
  chongqing: CHONGQING_SIGN_STYLE,
  wuhan: WUHAN_SIGN_STYLE,
  nanjing: NANJING_SIGN_STYLE,
  tianjin: TIANJIN_SIGN_STYLE,
  hangzhou: HANGZHOU_SIGN_STYLE,
  xian: XIAN_SIGN_STYLE,
  zhengzhou: ZHENGZHOU_SIGN_STYLE,
}

/** Resolve the sign style definition for a station city (unknown/omitted → Guangzhou). */
export function signStyleFor(city?: CityStyle | string): SignStyleSpec {
  return CITY_SIGN_STYLES[normalizeCityStyle(city)]
}

const HEX_BG_RE = /^#[0-9a-f]{6}$/i

/**
 * Validate and normalize an optional custom face background colour. Returns a
 * canonical lowercase `#rrggbb` string or `undefined` (follow city default).
 */
export function normalizeSignBg(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!HEX_BG_RE.test(trimmed)) return undefined
  return trimmed.toLowerCase()
}

/** Effective ground hex for a sign face: explicit custom colour or the city's default. */
export function resolveSignBg(bg: string | undefined, city?: CityStyle | string): string {
  return normalizeSignBg(bg) ?? signStyleFor(city).defaultBg
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = normalizeSignBg(hex) ?? SIGN_DEFAULT_BG_GUANGZHOU
  return [
    parseInt(clean.slice(1, 3), 16),
    parseInt(clean.slice(3, 5), 16),
    parseInt(clean.slice(5, 7), 16),
  ]
}

function srgbLinear(channel: number): number {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** Relative sRGB luminance in `[0, 1]`. */
export function signBgLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex)
  return 0.2126 * srgbLinear(r) + 0.7152 * srgbLinear(g) + 0.0722 * srgbLinear(b)
}

/**
 * True when a board ground needs dark charcoal ink instead of white ink.
 *
 * Threshold 0.42 keeps mid-tone line colours such as Chongqing Line 6 pink
 * (`#f67599`, Y ≈ 0.35) and Line 4 orange (`#dc8633`, Y ≈ 0.33) on crisp white
 * ink (matching real transit signs) while putting bright yellow (`#f5cf1b`, Y ≈ 0.64),
 * Loop Line gold (`#f2a900`, Y ≈ 0.47) and white (`#f4f6f8`, Y ≈ 0.92) on dark ink.
 */
export function isLightSignBg(hex: string): boolean {
  return signBgLuminance(hex) >= 0.42
}

/** Primary foreground ink colour with guaranteed contrast against `bg`. */
export function signInkForBg(bg: string): string {
  return isLightSignBg(bg) ? SIGN_INK_DARK : SIGN_INK_LIGHT
}

/** Frame stroke colour matching a face's effective ground and city style. */
export function signFrameForBg(bg: string, style: SignStyleSpec): string {
  return isLightSignBg(bg) ? style.frameColourLightBg : style.frameColourDarkBg
}

/**
 * Normalized perceptual-weighted RGB distance in `[0, 1]` between two `#rrggbb`
 * colours, used to detect when a coloured mark (a line bar/shield or red stop
 * mark) would blend into a similarly coloured board background.
 */
export function signColourDistance(a: string, b: string): number {
  const [r1, g1, b1] = parseHexRgb(a)
  const [r2, g2, b2] = parseHexRgb(b)
  const dr = (r1 - r2) / 255
  const dg = (g1 - g2) / 255
  const db = (b1 - b2) / 255
  const rMean = (r1 + r2) / 510
  const weightR = 2 + rMean
  const weightG = 4
  const weightB = 3 - rMean
  // Maximum possible weighted squared distance is 9.0 (black vs white).
  return Math.sqrt((weightR * dr * dr + weightG * dg * dg + weightB * db * db) / 9)
}
