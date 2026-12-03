import {
  DEFAULT_LINE_COLOUR,
  cityStyleFor,
  gateStyleFor,
  normalizeCityStyle,
  tvmStyleFor,
  type CityStyle,
} from './cityStyles.ts'
import type { MessageKey } from './i18n.ts'
import type { StationData } from './types.ts'

/** Colour token that resolves either to a fixed `#rrggbb` hex or the station's primary line colour. */
export type EquipmentColourToken = 'line' | `#${string}`

export type TvmMarqueeLogo = 'shanghai' | 'hangzhou' | 'xian' | 'zhengzhou' | null

export interface TvmMarqueeSpec {
  /** Legacy Guangzhou gold-framed `车票 / Ticket` marquee. */
  legacy?: boolean
  bgHex: `#${string}`
  textHex: `#${string}`
  borderHex: `#${string}` | null
  logo: TvmMarqueeLogo
  zhKey: MessageKey
  enKey: MessageKey
}

export interface TvmStyleSpec {
  id: CityStyle
  /** `null` keeps the brushed stainless `mats.binSteel` cabinet shell. */
  bodyHex: EquipmentColourToken | null
  plinthHex: EquipmentColourToken
  /** Lower front kick trim (`z = 0.16`, `steel` mesh in `TvmModel`). `null` keeps brushed steel. */
  lowerTrimHex: EquipmentColourToken | null
  /** Console outer frame / side cheeks (`steel2` in `TvmModel`). `null` keeps brushed steel. */
  consoleRimHex: EquipmentColourToken | null
  /** Sloped console faceplate (`tvm-console`). */
  consoleHex: EquipmentColourToken
  /** Inner screen bezel (`steel3` in `TvmModel`). `null` keeps brushed steel. */
  screenBezelHex: EquipmentColourToken | null
  /** Upper instruction strip (`tvm-instructions`). */
  instructionsHex: EquipmentColourToken
  /** Upper accent band immediately below marquee (`darkSteel3`, `z = 1.595`). */
  upperBandHex: EquipmentColourToken
  /** Five instruction step-dot tiles (`blue`..`blue5`). */
  stepDotHex: EquipmentColourToken
  /** Collection hopper surround (`tvmNavy`, `z = 0.64`). */
  hopperHex: EquipmentColourToken
  marquee: TvmMarqueeSpec
}

export interface ResolvedTvmPalette {
  id: CityStyle
  bodyHex: string | null
  plinthHex: string
  lowerTrimHex: string | null
  consoleRimHex: string | null
  consoleHex: string
  screenBezelHex: string | null
  instructionsHex: string
  upperBandHex: string
  stepDotHex: string
  hopperHex: string
  marquee: TvmMarqueeSpec
}

export type GateVariant = 'old' | 'new'

export type GateAccentKind =
  | 'none'
  | 'shenzhen-qr-box'
  | 'shenzhen-green-wrap'
  | 'shanghai-amber-strip'
  | 'shanghai-vertical-led'
  | 'beijing-yellow-hood'
  | 'beijing-yellow-stripe'
  | 'chengdu-sunbird-ring'
  | 'chengdu-top-led'
  | 'chongqing-sky-accent'
  | 'chongqing-crt-green'
  | 'wuhan-yellow-qr'
  | 'nanjing-yellow-deck'
  | 'tianjin-crimson-band'
  | 'tianjin-cobalt-vermilion'
  | 'hangzhou-alipay-wrap'
  | 'hangzhou-green-pill'
  | 'xian-crimson-spine'
  | 'xian-facial-tablet'
  | 'zhengzhou-blue-collar'
  | 'zhengzhou-facial-tablet'

export interface GateVariantStyleSpec {
  /** `null` keeps brushed stainless `mats.steel` cabinet body. */
  bodyHex: EquipmentColourToken | null
  /** Horizontal belt band (`gate-belt`). */
  beltHex: EquipmentColourToken
  /** Classic sloped head/fascia (`gateNavy`) or modern upper hood (`null` keeps brushed steel). */
  headHex: EquipmentColourToken | null
  /** Classic top crown cap (`darkSteel`) or modern cylindrical crown end-caps (`blue`). */
  capHex: EquipmentColourToken
  /** Classic QR bezel inner colour (`blue`) or modern sloped reader pad (`blue`). */
  readerHex: EquipmentColourToken
  /** Classic NFC circular sticker (`white`) or modern ticket-slot trim (`white`). */
  stickerHex: EquipmentColourToken
  /** Sloped LCD screen tint (`trainGlass`). */
  lcdHex: `#${string}`
  /** Retracting wing flap colour. */
  wingHex: EquipmentColourToken
  /** `1.0` = opaque enamel/polymer; `< 1.0` = translucent smoked/clear acrylic. */
  wingOpacity: number
  /** Lightweight photo-verified front/top accent fitting (zero lane encroachment, `z <= 1.295`). */
  accent: GateAccentKind
}

export interface GateStyleSpec {
  id: CityStyle
  old: GateVariantStyleSpec
  new: GateVariantStyleSpec
}

export interface ResolvedGatePalette {
  id: CityStyle
  variant: GateVariant
  bodyHex: string | null
  beltHex: string
  headHex: string | null
  capHex: string
  readerHex: string
  stickerHex: string
  lcdHex: string
  wingHex: string
  wingOpacity: number
  accent: GateAccentKind
}

/** Resolve the station's primary line `#rrggbb` colour, falling back to the city's Line 1 colour. */
export function primaryStationLineHex(data?: Pick<StationData, 'cityStyle' | 'lines'> | null): string {
  const raw = data?.lines?.[0]?.colour
  if (typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw.trim())) return raw.trim().toLowerCase()
  const city = normalizeCityStyle(data?.cityStyle)
  const palette = cityStyleFor(city).lineColours
  const first = palette['1'] ?? Object.values(palette)[0] ?? DEFAULT_LINE_COLOUR
  return first.toLowerCase()
}

function resolveToken(token: EquipmentColourToken, lineHex: string): string {
  return token === 'line' ? lineHex : token
}

function resolveOptToken(token: EquipmentColourToken | null, lineHex: string): string | null {
  return token === null ? null : resolveToken(token, lineHex)
}

function hasLineToken(tokens: readonly (EquipmentColourToken | null)[]): boolean {
  return tokens.some(t => t === 'line')
}

/** Photo-verified TVM (售票机) styles for all 12 cities. */
export const CITY_TVM_STYLES: Readonly<Record<CityStyle, TvmStyleSpec>> = {
  guangzhou: {
    id: 'guangzhou',
    bodyHex: null,
    plinthHex: '#3c434c',
    lowerTrimHex: null,
    consoleRimHex: null,
    consoleHex: '#243c85',
    screenBezelHex: null,
    instructionsHex: '#243c85',
    upperBandHex: '#3c434c',
    stepDotHex: '#1b6fd6',
    hopperHex: '#243c85',
    marquee: {
      legacy: true,
      bgHex: '#12181f',
      textHex: '#e8b23a',
      borderHex: '#e8b23a',
      logo: null,
      zhKey: 'tickets',
      enKey: 'printed_ticket',
    },
  },
  shenzhen: {
    id: 'shenzhen',
    bodyHex: null,
    plinthHex: '#1b1e22',
    lowerTrimHex: '#d4b528',
    consoleRimHex: '#282d33',
    consoleHex: '#1c2025',
    screenBezelHex: '#3c434c',
    instructionsHex: '#1e78ce',
    upperBandHex: '#1e78ce',
    stepDotHex: '#2482d6',
    hopperHex: '#202429',
    marquee: {
      bgHex: '#121417',
      textHex: '#48f074',
      borderHex: '#1e78ce',
      logo: null,
      zhKey: 'tvm_marquee_in_service',
      enKey: 'printed_tvm_in_service',
    },
  },
  shanghai: {
    id: 'shanghai',
    bodyHex: '#e4e2db',
    plinthHex: '#c81628',
    lowerTrimHex: '#c81628',
    consoleRimHex: '#c81628',
    consoleHex: '#dfddd6',
    screenBezelHex: '#c81628',
    instructionsHex: '#c81628',
    upperBandHex: '#e4e2db',
    stepDotHex: '#c81628',
    hopperHex: '#b81424',
    marquee: {
      bgHex: '#e4e2db',
      textHex: '#1c2024',
      borderHex: '#c81628',
      logo: 'shanghai',
      zhKey: 'tvm_marquee_shanghai',
      enKey: 'printed_tvm_tickets',
    },
  },
  beijing: {
    id: 'beijing',
    bodyHex: null,
    plinthHex: '#3a3d40',
    lowerTrimHex: null,
    consoleRimHex: null,
    consoleHex: '#1b3a6b',
    screenBezelHex: null,
    instructionsHex: '#1b3a6b',
    upperBandHex: '#9da0a4',
    stepDotHex: '#3ba448',
    hopperHex: '#1e2126',
    marquee: {
      bgHex: '#14171a',
      textHex: '#3ae654',
      borderHex: null,
      logo: null,
      zhKey: 'tvm_marquee_in_service',
      enKey: 'printed_tvm_in_service',
    },
  },
  chengdu: {
    id: 'chengdu',
    bodyHex: null,
    plinthHex: '#181a1c',
    lowerTrimHex: 'line',
    consoleRimHex: 'line',
    consoleHex: 'line',
    screenBezelHex: '#3c434c',
    instructionsHex: 'line',
    upperBandHex: '#22262a',
    stepDotHex: 'line',
    hopperHex: 'line',
    marquee: {
      bgHex: '#16181a',
      textHex: '#b8e638',
      borderHex: null,
      logo: null,
      zhKey: 'tvm_marquee_in_service',
      enKey: 'printed_tvm_in_service',
    },
  },
  chongqing: {
    id: 'chongqing',
    bodyHex: null,
    plinthHex: '#222427',
    lowerTrimHex: null,
    consoleRimHex: '#32363c',
    consoleHex: '#1b1e22',
    screenBezelHex: null,
    instructionsHex: 'line',
    upperBandHex: 'line',
    stepDotHex: 'line',
    hopperHex: '#22252a',
    marquee: {
      bgHex: '#121417',
      textHex: '#35e05a',
      borderHex: null,
      logo: null,
      zhKey: 'tvm_marquee_chongqing',
      enKey: 'printed_tvm_in_service',
    },
  },
  wuhan: {
    id: 'wuhan',
    bodyHex: null,
    plinthHex: '#1e2022',
    lowerTrimHex: '#e8dc20',
    consoleRimHex: '#e8dc20',
    consoleHex: 'line',
    screenBezelHex: '#2c2f33',
    instructionsHex: 'line',
    upperBandHex: '#e8dc20',
    stepDotHex: '#e8dc20',
    hopperHex: 'line',
    marquee: {
      bgHex: '#121315',
      textHex: '#ff2b1c',
      borderHex: null,
      logo: null,
      zhKey: 'tv_welcome_wuhan',
      enKey: 'printed_tvm_wuhan',
    },
  },
  nanjing: {
    id: 'nanjing',
    bodyHex: null,
    plinthHex: '#26292d',
    lowerTrimHex: '#72b1e4',
    consoleRimHex: '#6ba9da',
    consoleHex: '#6ba9da',
    screenBezelHex: '#2a3440',
    instructionsHex: '#6ba9da',
    upperBandHex: '#235e9e',
    stepDotHex: '#cc2828',
    hopperHex: '#72b1e4',
    marquee: {
      bgHex: '#14181c',
      textHex: '#32e448',
      borderHex: '#6ba9da',
      logo: null,
      zhKey: 'tvm_marquee_in_service',
      enKey: 'printed_tvm_in_service',
    },
  },
  tianjin: {
    id: 'tianjin',
    bodyHex: null,
    plinthHex: '#2c2f32',
    lowerTrimHex: '#7a3e91',
    consoleRimHex: '#7a3e91',
    consoleHex: '#7a3e91',
    screenBezelHex: null,
    instructionsHex: '#6e3684',
    upperBandHex: '#e6c042',
    stepDotHex: '#e6c042',
    hopperHex: '#7a3e91',
    marquee: {
      bgHex: '#7a3e91',
      textHex: '#e8c55a',
      borderHex: '#e6c042',
      logo: null,
      zhKey: 'tv_welcome_tianjin',
      enKey: 'printed_tvm_tianjin',
    },
  },
  hangzhou: {
    id: 'hangzhou',
    bodyHex: null,
    plinthHex: '#2a2e33',
    lowerTrimHex: '#1b5e3f',
    consoleRimHex: '#1b5e3f',
    consoleHex: '#1b5e3f',
    screenBezelHex: '#d8dfe3',
    instructionsHex: '#122c58',
    upperBandHex: '#122c58',
    stepDotHex: '#2c6bc4',
    hopperHex: '#1b5e3f',
    marquee: {
      bgHex: '#0d1014',
      textHex: '#3ce85c',
      borderHex: '#2c6bc4',
      logo: 'hangzhou',
      zhKey: 'tvm_marquee_in_service',
      enKey: 'printed_tvm_in_service',
    },
  },
  xian: {
    id: 'xian',
    bodyHex: null,
    plinthHex: '#262a2e',
    lowerTrimHex: '#6ab39e',
    consoleRimHex: '#2d6e5c',
    consoleHex: '#1461a8',
    screenBezelHex: '#e6ecf0',
    instructionsHex: '#2d6e5c',
    upperBandHex: '#2d6e5c',
    stepDotHex: '#1461a8',
    hopperHex: '#6ab39e',
    marquee: {
      bgHex: '#101418',
      textHex: '#6ae048',
      borderHex: '#2d6e5c',
      logo: 'xian',
      zhKey: 'tvm_marquee_xian',
      enKey: 'printed_tvm_in_service',
    },
  },
  zhengzhou: {
    id: 'zhengzhou',
    bodyHex: null,
    plinthHex: '#23262a',
    lowerTrimHex: '#c8102e',
    consoleRimHex: '#c59b38',
    consoleHex: '#233a3e',
    screenBezelHex: '#c59b38',
    instructionsHex: '#233a3e',
    upperBandHex: '#c8102e',
    stepDotHex: '#d4a43c',
    hopperHex: '#c8102e',
    marquee: {
      bgHex: '#121519',
      textHex: '#f5d248',
      borderHex: '#c59b38',
      logo: 'zhengzhou',
      zhKey: 'tvm_marquee_zhengzhou',
      enKey: 'printed_tvm_tickets',
    },
  },
}

/** Photo-verified turnstile / fare gate (闸机) styles for all 12 cities (`old` classic + `new` modern). */
export const CITY_GATE_STYLES: Readonly<Record<CityStyle, GateStyleSpec>> = {
  guangzhou: {
    id: 'guangzhou',
    old: {
      bodyHex: null,
      beltHex: '#28356a',
      headHex: '#28356a',
      capHex: '#3c434c',
      readerHex: '#1b6fd6',
      stickerHex: '#eef1f4',
      lcdHex: '#46525f',
      wingHex: '#bc3a2f',
      wingOpacity: 1,
      accent: 'none',
    },
    new: {
      bodyHex: null,
      beltHex: '#1b6fd6',
      headHex: null,
      capHex: '#1b6fd6',
      readerHex: '#1b6fd6',
      stickerHex: '#eef1f4',
      lcdHex: '#46525f',
      wingHex: '#bc3a2f',
      wingOpacity: 1,
      accent: 'none',
    },
  },
  shenzhen: {
    id: 'shenzhen',
    old: {
      bodyHex: null,
      beltHex: '#9ea4aa',
      headHex: '#2a2f36',
      capHex: '#1e2126',
      readerHex: '#1ea846',
      stickerHex: '#eef1f4',
      lcdHex: '#3a4856',
      wingHex: '#a41d2d',
      wingOpacity: 1,
      accent: 'shenzhen-qr-box',
    },
    new: {
      bodyHex: null,
      beltHex: '#1ea846',
      headHex: null,
      capHex: '#e6741d',
      readerHex: '#1ea846',
      stickerHex: '#eef1f4',
      lcdHex: '#3a4856',
      wingHex: '#a41d2d',
      wingOpacity: 1,
      accent: 'shenzhen-green-wrap',
    },
  },
  shanghai: {
    id: 'shanghai',
    old: {
      bodyHex: null,
      beltHex: '#464a50',
      headHex: '#464a50',
      capHex: '#2a2d32',
      readerHex: '#e8ac14',
      stickerHex: '#38d66a',
      lcdHex: '#284458',
      wingHex: '#94989d',
      wingOpacity: 1,
      accent: 'shanghai-amber-strip',
    },
    new: {
      bodyHex: null,
      beltHex: '#9ea4aa',
      headHex: null,
      capHex: '#262b30',
      readerHex: '#38c878',
      stickerHex: '#1ef060',
      lcdHex: '#1ea8ee',
      wingHex: '#94989d',
      wingOpacity: 1,
      accent: 'shanghai-vertical-led',
    },
  },
  beijing: {
    id: 'beijing',
    old: {
      bodyHex: null,
      beltHex: '#9da1a5',
      headHex: '#23272d',
      capHex: '#1c1f24',
      readerHex: '#f5c216',
      stickerHex: '#f2b41a',
      lcdHex: '#364654',
      wingHex: '#b81d24',
      wingOpacity: 1,
      accent: 'beijing-yellow-hood',
    },
    new: {
      bodyHex: null,
      beltHex: '#263445',
      headHex: '#263445',
      capHex: '#e8eef4',
      readerHex: '#f4c826',
      stickerHex: '#eef1f4',
      lcdHex: '#364654',
      wingHex: '#c42028',
      wingOpacity: 1,
      accent: 'beijing-yellow-stripe',
    },
  },
  chengdu: {
    id: 'chengdu',
    old: {
      bodyHex: null,
      beltHex: 'line',
      headHex: 'line',
      capHex: 'line',
      readerHex: '#ea8020',
      stickerHex: '#f5c418',
      lcdHex: '#5ecae8',
      wingHex: '#484c50',
      wingOpacity: 1,
      accent: 'chengdu-sunbird-ring',
    },
    new: {
      bodyHex: null,
      beltHex: 'line',
      headHex: 'line',
      capHex: 'line',
      readerHex: '#f5c418',
      stickerHex: '#f5c418',
      lcdHex: '#5ecae8',
      wingHex: '#4a3e3a',
      wingOpacity: 0.62,
      accent: 'chengdu-top-led',
    },
  },
  chongqing: {
    id: 'chongqing',
    old: {
      bodyHex: null,
      beltHex: '#9b9ea2',
      headHex: '#181a1d',
      capHex: '#15171a',
      readerHex: '#2793d8',
      stickerHex: '#7dc242',
      lcdHex: '#4eb0e4',
      wingHex: 'line',
      wingOpacity: 1,
      accent: 'chongqing-sky-accent',
    },
    new: {
      bodyHex: null,
      beltHex: '#0fa67e',
      headHex: null,
      capHex: '#0fa67e',
      readerHex: '#2793d8',
      stickerHex: '#eef1f4',
      lcdHex: '#4eb0e4',
      wingHex: 'line',
      wingOpacity: 1,
      accent: 'chongqing-crt-green',
    },
  },
  wuhan: {
    id: 'wuhan',
    old: {
      bodyHex: null,
      beltHex: '#464a50',
      headHex: '#464a50',
      capHex: '#3a3e44',
      readerHex: '#e6d624',
      stickerHex: '#6674e4',
      lcdHex: '#3a7cc4',
      wingHex: '#d65012',
      wingOpacity: 1,
      accent: 'wuhan-yellow-qr',
    },
    new: {
      bodyHex: null,
      beltHex: '#2e476e',
      headHex: '#3b4f6b',
      capHex: '#2e476e',
      readerHex: '#6674e4',
      stickerHex: '#e6d624',
      lcdHex: '#3a7cc4',
      wingHex: '#b81d38',
      wingOpacity: 1,
      accent: 'wuhan-yellow-qr',
    },
  },
  nanjing: {
    id: 'nanjing',
    old: {
      bodyHex: null,
      beltHex: '#a4a8aa',
      headHex: '#cfcbc4',
      capHex: '#a4a8aa',
      readerHex: '#e0cc22',
      stickerHex: '#e0cc22',
      lcdHex: '#1e2e58',
      wingHex: '#5c5644',
      wingOpacity: 0.78,
      accent: 'nanjing-yellow-deck',
    },
    new: {
      bodyHex: null,
      beltHex: '#a4a8aa',
      headHex: '#cfcbc4',
      capHex: '#cfcbc4',
      readerHex: '#e0cc22',
      stickerHex: '#e0cc22',
      lcdHex: '#1e2e58',
      wingHex: '#665e48',
      wingOpacity: 0.74,
      accent: 'nanjing-yellow-deck',
    },
  },
  tianjin: {
    id: 'tianjin',
    old: {
      bodyHex: null,
      beltHex: '#b61e2e',
      headHex: '#b61e2e',
      capHex: '#90959a',
      readerHex: '#c02430',
      stickerHex: '#d2d5d8',
      lcdHex: '#1ed4f0',
      wingHex: '#b2202c',
      wingOpacity: 1,
      accent: 'tianjin-crimson-band',
    },
    new: {
      bodyHex: null,
      beltHex: '#b6c95a',
      headHex: '#b6c95a',
      capHex: '#2a64ad',
      readerHex: '#343f4a',
      stickerHex: '#d8ecf4',
      lcdHex: '#d8ecf4',
      wingHex: '#ee6d28',
      wingOpacity: 1,
      accent: 'tianjin-cobalt-vermilion',
    },
  },
  hangzhou: {
    id: 'hangzhou',
    old: {
      bodyHex: null,
      beltHex: '#108ee9',
      headHex: '#2e3338',
      capHex: '#108ee9',
      readerHex: '#c82e3a',
      stickerHex: '#24c45a',
      lcdHex: '#38b2d8',
      wingHex: '#941c24',
      wingOpacity: 1,
      accent: 'hangzhou-alipay-wrap',
    },
    new: {
      bodyHex: null,
      beltHex: '#2e3338',
      headHex: null,
      capHex: '#2e3338',
      readerHex: '#24c45a',
      stickerHex: '#1ce862',
      lcdHex: '#459bc2',
      wingHex: '#a82528',
      wingOpacity: 1,
      accent: 'hangzhou-green-pill',
    },
  },
  xian: {
    id: 'xian',
    old: {
      bodyHex: null,
      beltHex: '#181b1f',
      headHex: '#181b1f',
      capHex: '#d61c1c',
      readerHex: '#246b48',
      stickerHex: '#2456d8',
      lcdHex: '#dce8f2',
      wingHex: '#96141a',
      wingOpacity: 1,
      accent: 'xian-crimson-spine',
    },
    new: {
      bodyHex: '#e61912',
      beltHex: '#181b1f',
      headHex: '#181b1f',
      capHex: '#e61912',
      readerHex: '#1a68e8',
      stickerHex: '#eef1f4',
      lcdHex: '#58b8f2',
      wingHex: '#9c161d',
      wingOpacity: 1,
      accent: 'xian-facial-tablet',
    },
  },
  zhengzhou: {
    id: 'zhengzhou',
    old: {
      bodyHex: null,
      beltHex: '#4b5158',
      headHex: '#4b5158',
      capHex: '#3a3f46',
      readerHex: '#2b5ea8',
      stickerHex: '#e07828',
      lcdHex: '#2b5ea8',
      wingHex: '#ce202a',
      wingOpacity: 1,
      accent: 'zhengzhou-blue-collar',
    },
    new: {
      bodyHex: null,
      beltHex: 'line',
      headHex: 'line',
      capHex: 'line',
      readerHex: '#e6e4ec',
      stickerHex: '#eef1f4',
      lcdHex: '#2c262e',
      wingHex: '#d8e4ec',
      wingOpacity: 0.34,
      accent: 'zhengzhou-facial-tablet',
    },
  },
}

export function tvmStyleSpecFor(city?: CityStyle): TvmStyleSpec {
  return CITY_TVM_STYLES[tvmStyleFor(city)]
}

export function tvmUsesPrimaryLine(city?: CityStyle): boolean {
  const s = tvmStyleSpecFor(city)
  return hasLineToken([
    s.bodyHex,
    s.plinthHex,
    s.lowerTrimHex,
    s.consoleRimHex,
    s.consoleHex,
    s.screenBezelHex,
    s.instructionsHex,
    s.upperBandHex,
    s.stepDotHex,
    s.hopperHex,
  ])
}

export function resolveTvmPalette(city?: CityStyle, primaryLineHex?: string): ResolvedTvmPalette {
  const s = tvmStyleSpecFor(city)
  const line = primaryLineHex ?? primaryStationLineHex({ cityStyle: s.id, lines: [] })
  return {
    id: s.id,
    bodyHex: resolveOptToken(s.bodyHex, line),
    plinthHex: resolveToken(s.plinthHex, line),
    lowerTrimHex: resolveOptToken(s.lowerTrimHex, line),
    consoleRimHex: resolveOptToken(s.consoleRimHex, line),
    consoleHex: resolveToken(s.consoleHex, line),
    screenBezelHex: resolveOptToken(s.screenBezelHex, line),
    instructionsHex: resolveToken(s.instructionsHex, line),
    upperBandHex: resolveToken(s.upperBandHex, line),
    stepDotHex: resolveToken(s.stepDotHex, line),
    hopperHex: resolveToken(s.hopperHex, line),
    marquee: s.marquee,
  }
}

export function gateStyleSpecFor(city?: CityStyle): GateStyleSpec {
  return CITY_GATE_STYLES[gateStyleFor(city)]
}

export function gateUsesPrimaryLine(city?: CityStyle, variant?: GateVariant): boolean {
  const s = gateStyleSpecFor(city)
  const variants: GateVariantStyleSpec[] = variant ? [s[variant]] : [s.old, s.new]
  return variants.some(v => hasLineToken([v.bodyHex, v.beltHex, v.headHex, v.capHex, v.readerHex, v.stickerHex, v.wingHex]))
}

export function resolveGatePalette(city?: CityStyle, variant: GateVariant = 'old', primaryLineHex?: string): ResolvedGatePalette {
  const s = gateStyleSpecFor(city)
  const v = s[variant]
  const line = primaryLineHex ?? primaryStationLineHex({ cityStyle: s.id, lines: [] })
  return {
    id: s.id,
    variant,
    bodyHex: resolveOptToken(v.bodyHex, line),
    beltHex: resolveToken(v.beltHex, line),
    headHex: resolveOptToken(v.headHex, line),
    capHex: resolveToken(v.capHex, line),
    readerHex: resolveToken(v.readerHex, line),
    stickerHex: resolveToken(v.stickerHex, line),
    lcdHex: v.lcdHex,
    wingHex: resolveToken(v.wingHex, line),
    wingOpacity: v.wingOpacity,
    accent: v.accent,
  }
}
