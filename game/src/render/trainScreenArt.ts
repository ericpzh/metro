// Shared city-adaptive interior train screen painter for Blender baking,
// Train Studio (`model/`), Web (`game/`), and Unity Bridge (`trainMarkProvider.ts`).
//
// Renders the three passenger-cabin displays found inside the rolling stock:
//   1. `drawTrainRouteScreen`   — over-door dynamic route LCD (`1536×224`, `cabinRouteArtwork`)
//   2. `drawTrainTvScreen`      — sidewall pillar PIS LCD TV (`640×384`, `cabinTvArtwork`)
//   3. `drawTrainGangwayScreen` — inter-car gangway overhead LED/LCD (`1024×200`, `cabinGangwayArtwork`)
//
// Pure 2D canvas drawing (no DOM or Three.js dependencies) so browser canvases
// and Node `@napi-rs/canvas` produce identical deterministic artwork.

import { drawMetroMark } from './cityBranding.ts'
import {
  cityStyleFor,
  lineColourFor,
  normalizeCityStyle,
  type CityStyle,
} from '../sim/cityStyles.ts'

export const TRAIN_ROUTE_SCREEN_W = 1536
export const TRAIN_ROUTE_SCREEN_H = 224

export const TRAIN_TV_SCREEN_W = 640
export const TRAIN_TV_SCREEN_H = 384

export const TRAIN_GANGWAY_SCREEN_W = 1024
export const TRAIN_GANGWAY_SCREEN_H = 200

export const TRAIN_MAP_SCREEN_W = 448
export const TRAIN_MAP_SCREEN_H = 560

const CJK = '"Microsoft YaHei", "Noto Sans SC", "PingFang SC", "SimHei", sans-serif'
const SANS = '"Arial", "Helvetica Neue", "Microsoft YaHei", sans-serif'

export interface TrainScreenRouteOverride {
  /** Origin terminus (behind the train). */
  fromZh?: string
  fromEn?: string
  /** Destination terminus (ahead of the train, shown after 开往 / Towards). */
  toZh?: string
  toEn?: string
  /** Previous station behind the current station (left slot on the route strip). */
  prevStationZh?: string
  prevStationEn?: string
  /** Current station where the consist is serving (middle highlighted slot on the route strip). */
  stationZh?: string
  stationEn?: string
  /** Next station ahead of the current station (right slot on the route strip & TV/gangway Next). */
  nextStationZh?: string
  nextStationEn?: string
}

export interface TrainScreenOptions extends TrainScreenRouteOverride {
  city?: CityStyle | string
  lineId?: string
  colour?: string
  /** Optional car number shown on gangway overhead screen (default 3). */
  carNumber?: number
  /** Optional door number shown on over-door route LCD (default 10). */
  doorNumber?: number
  /** Optional date/time label shown on PIS LCD TV. */
  dateText?: string
  timeText?: string
  /** Optional decoded city metro network line map image (`game/src/assets/linemaps/*`). */
  lineMapImage?: CanvasImageSource | null
}

/** Minimal station + line slice needed to populate in-game train LCDs dynamically. */
export interface StationLcdSource {
  name?: string
  nameEn?: string
}

export interface LineLcdSource {
  upTerminus?: string
  upTerminusEn?: string
  downTerminus?: string
  downTerminusEn?: string
  upNextStation?: string
  upNextStationEn?: string
  downNextStation?: string
  downNextStationEn?: string
}

/**
 * Derive directional train LCD route overrides from the active station & line.
 * Any undefined or blank fields stay undefined so `trainScreenArt` falls back
 * cleanly to its city/line defaults (matching `/studio`).
 */
export function resolveTrainScreenRouteFromStation(
  station: StationLcdSource | null | undefined,
  line: LineLcdSource | null | undefined,
  dirSign = 1,
): TrainScreenRouteOverride {
  const clean = (v?: string): string | undefined => {
    const s = (v ?? '').trim()
    return s.length > 0 ? s : undefined
  }
  const up = dirSign >= 0
  const fromZh = clean(up ? line?.downTerminus : line?.upTerminus)
  const fromEn = clean(up ? line?.downTerminusEn : line?.upTerminusEn)
  const toZh = clean(up ? line?.upTerminus : line?.downTerminus)
  const toEn = clean(up ? line?.upTerminusEn : line?.downTerminusEn)
  const prevStationZh = clean(up ? line?.downNextStation : line?.upNextStation)
  const prevStationEn = clean(up ? line?.downNextStationEn : line?.upNextStationEn)
  const stationZh = clean(station?.name)
  const stationEn = clean(station?.nameEn)
  const nextStationZh = clean(up ? line?.upNextStation : line?.downNextStation)
  const nextStationEn = clean(up ? line?.upNextStationEn : line?.downNextStationEn)
  return {
    ...(fromZh ? { fromZh, ...(fromEn ? { fromEn } : {}) } : {}),
    ...(toZh ? { toZh, ...(toEn ? { toEn } : {}) } : {}),
    ...(prevStationZh ? { prevStationZh, ...(prevStationEn ? { prevStationEn } : {}) } : {}),
    ...(stationZh ? { stationZh, ...(stationEn ? { stationEn } : {}) } : {}),
    ...(nextStationZh ? { nextStationZh, ...(nextStationEn ? { nextStationEn } : {}) } : {}),
  }
}

interface StationStop {
  zh: string
  en: string
  code: string
  interchange?: { line: string; colour: string }
}

interface LineRoutePreset {
  fromZh: string
  fromEn: string
  toZh: string
  toEn: string
  tvToZh?: string
  tvToEn?: string
  tvNextZh?: string
  tvNextEn?: string
  gangwayNextZh?: string
  gangwayNextEn?: string
  stops: readonly [StationStop, StationStop, StationStop]
}

interface CityScreenProfile {
  brandZh: string
  brandEn: string
  promoSubtitle: string
  tickerText: string
  defaultRoute: LineRoutePreset
  lines?: Readonly<Record<string, LineRoutePreset>>
}

const GUANGZHOU_LINES: Readonly<Record<string, LineRoutePreset>> = {
  '1': {
    fromZh: '西塱', fromEn: 'Xilang',
    toZh: '广州东站', toEn: 'Guangzhou East',
    stops: [
      { zh: '陈家祠', en: 'Chen Clan Academy', code: '07' },
      { zh: '公园前', en: 'Gongyuanqian', code: '08', interchange: { line: '2', colour: '#00679e' } },
      { zh: '农讲所', en: 'Peasant Movement Inst.', code: '09' },
    ],
  },
  '2': {
    fromZh: '广州南站', fromEn: 'Guangzhou South',
    toZh: '嘉禾望岗', toEn: 'Jiahewanggang',
    stops: [
      { zh: '海珠广场', en: 'Haizhu Square', code: '12' },
      { zh: '公园前', en: 'Gongyuanqian', code: '13', interchange: { line: '1', colour: '#edcf3b' } },
      { zh: '纪念堂', en: 'Sun Yat-sen Memorial Hall', code: '14' },
    ],
  },
  '3': {
    fromZh: '天河客运站', fromEn: 'Tianhe Coach Terminal',
    toZh: '番禺广场', toEn: 'Panyu Square',
    stops: [
      { zh: '石牌桥', en: 'Shipaiqiao', code: '12' },
      { zh: '岗顶', en: 'Gangding', code: '13' },
      { zh: '华师', en: 'South China Normal University', code: '14' },
    ],
  },
  '4': {
    fromZh: '黄村', fromEn: 'Huangcun',
    toZh: '南沙客运港', toEn: 'Nansha Passenger Port',
    stops: [
      { zh: '车陂南', en: 'Chebeinan', code: '22' },
      { zh: '万胜围', en: 'Wanshengwei', code: '21', interchange: { line: '8', colour: '#00858a' } },
      { zh: '官洲', en: 'Guanzhou', code: '20' },
    ],
  },
  '5': {
    fromZh: '滘口', fromEn: 'Jiaokou',
    toZh: '黄埔新港', toEn: 'Huangpu New Port',
    stops: [
      { zh: '珠江新城', en: 'Zhujiang New Town', code: '13' },
      { zh: '猎德', en: 'Liede', code: '14' },
      { zh: '潭村', en: 'Tancun', code: '15' },
    ],
  },
  '6': {
    fromZh: '浔峰岗', fromEn: 'Xunfenggang',
    toZh: '香雪', toEn: 'Xiangxue',
    stops: [
      { zh: '东山口', en: 'Dongshankou', code: '14' },
      { zh: '区庄', en: 'Ouzhuang', code: '15', interchange: { line: '5', colour: '#c70541' } },
      { zh: '黄花岗', en: 'Huanghuagang', code: '16' },
    ],
  },
  '7': {
    fromZh: '美的大道', fromEn: 'Meidi Dadao',
    toZh: '燕山', toEn: 'Yanshan',
    stops: [
      { zh: '汉溪长隆', en: 'Hanxi Changlong', code: '05' },
      { zh: '大学城南', en: 'Higher Education Mega Center S.', code: '09', interchange: { line: '4', colour: '#01824a' } },
      { zh: '深井', en: 'Shenjing', code: '10' },
    ],
  },
  '8': {
    fromZh: '万胜围', fromEn: 'Wanshengwei',
    toZh: '滘心', toEn: 'JiaoXin',
    tvToZh: '滘心', tvToEn: 'JiaoXin',
    tvNextZh: '琶洲', tvNextEn: 'PaZhou',
    gangwayNextZh: '彩虹桥', gangwayNextEn: 'Caihongqiao',
    stops: [
      { zh: '彩虹桥', en: 'Caihongqiao', code: '11' },
      { zh: '陈家祠', en: 'Chen Clan Academy', code: '12', interchange: { line: '1', colour: '#edcf3b' } },
      { zh: '华林寺', en: 'Hualinsi Buddhist Temple', code: '13' },
    ],
  },
  '18': {
    fromZh: '冼村', fromEn: 'Xiancun',
    toZh: '万顷沙', toEn: 'Wanqingsha',
    stops: [
      { zh: '磨碟沙', en: 'Modiesha', code: '07' },
      { zh: '番禺广场', en: 'Panyu Square', code: '03', interchange: { line: '3', colour: '#e89e47' } },
      { zh: '横沥', en: 'Hengli', code: '02' },
    ],
  },
  '22': {
    fromZh: '番禺广场', fromEn: 'Panyu Square',
    toZh: '陈头岗', toEn: 'Chentougang',
    stops: [
      { zh: '市广路', en: 'Shiguanglu', code: '02' },
      { zh: '广州南站', en: 'Guangzhou South', code: '03', interchange: { line: '2', colour: '#00679e' } },
      { zh: '陈头岗', en: 'Chentougang', code: '04' },
    ],
  },
}

const CITY_SCREEN_PROFILES: Readonly<Record<CityStyle, CityScreenProfile>> = {
  guangzhou: {
    brandZh: '广州地铁',
    brandEn: 'Guangzhou Metro',
    promoSubtitle: '以广州地铁为代表的城轨交通装备运用企业',
    tickerText: '携带大件行李的，请勿使用电扶梯      乘车时请给老、幼、病、残、孕让座',
    defaultRoute: {
      fromZh: '天河客运站', fromEn: 'Tianhe Coach Terminal',
      toZh: '番禺广场', toEn: 'Panyu Square',
      stops: [
        { zh: '体育西路', en: 'Tiyu Xilu', code: '11' },
        { zh: '珠江新城', en: 'Zhujiang New Town', code: '12' },
        { zh: '广州塔', en: 'Canton Tower', code: '13' },
      ],
    },
    lines: GUANGZHOU_LINES,
  },
  shenzhen: {
    brandZh: '深圳地铁',
    brandEn: 'Shenzhen Metro',
    promoSubtitle: '厚德载运 深铁为民  绿色智慧城市轨道交通',
    tickerText: '请先下后上，文明乘车      大件行李请搭乘垂直电梯',
    defaultRoute: {
      fromZh: '罗湖', fromEn: 'Luohu',
      toZh: '机场东', toEn: 'Airport East',
      stops: [
        { zh: '会展中心', en: 'Convention & Exhibition Ctr', code: '09' },
        { zh: '车公庙', en: 'Chegongmiao', code: '10' },
        { zh: '世界之窗', en: 'Window of the World', code: '11' },
      ],
    },
  },
  shanghai: {
    brandZh: '上海地铁',
    brandEn: 'Shanghai Metro',
    promoSubtitle: '人民城市人民建  畅行申城轨道交通网络',
    tickerText: '列车运行中请握紧扶手      请勿在车厢内饮食或外放声音',
    defaultRoute: {
      fromZh: '莘庄', fromEn: 'Xinzhuang',
      toZh: '富锦路', toEn: 'Fujin Road',
      stops: [
        { zh: '徐家汇', en: 'Xujiahui', code: '08' },
        { zh: '人民广场', en: "People's Square", code: '09' },
        { zh: '汉中路', en: 'Hanzhong Road', code: '10' },
      ],
    },
  },
  beijing: {
    brandZh: '北京地铁',
    brandEn: 'Beijing Subway',
    promoSubtitle: '安全准点 绿色出行  首都轨道交通服务指南',
    tickerText: '请勿倚靠车门      请为老、幼、病、残、孕及抱婴者让座',
    defaultRoute: {
      fromZh: '苹果园', fromEn: 'Pingguoyuan',
      toZh: '环球度假区', toEn: 'Universal Resort',
      stops: [
        { zh: '西单', en: 'Xidan', code: '14' },
        { zh: '王府井', en: 'Wangfujing', code: '15' },
        { zh: '国贸', en: 'Guomao', code: '16' },
      ],
    },
  },
  chengdu: {
    brandZh: '成都地铁',
    brandEn: 'Chengdu Metro',
    promoSubtitle: '秉持初心 加速成网  幸福蓉城轨道交通',
    tickerText: '请先下后上，文明乘车      携带大件行李请使用无障碍电梯',
    defaultRoute: {
      fromZh: '韦家碾', fromEn: 'Weijianian',
      toZh: '科学城', toEn: 'Science City',
      stops: [
        { zh: '骡马市', en: 'Luomashi', code: '07' },
        { zh: '天府广场', en: 'Tianfu Square', code: '08' },
        { zh: '省体育馆', en: 'Sichuan Gymnasium', code: '09' },
      ],
    },
  },
  chongqing: {
    brandZh: '重庆轨道交通',
    brandEn: 'Chongqing Rail Transit',
    promoSubtitle: '山水之城 美丽之地  重庆轨道交通欢迎您',
    tickerText: '请站稳扶好，谨防夹伤      文明乘车，请礼让重点乘客',
    defaultRoute: {
      fromZh: '朝天门', fromEn: 'Chaotianmen',
      toZh: '璧山', toEn: 'Bishan',
      stops: [
        { zh: '小什字', en: 'Xiaoshizi', code: '02' },
        { zh: '较场口', en: 'Jiaochangkou', code: '03' },
        { zh: '两路口', en: 'Lianglukou', code: '04' },
      ],
    },
  },
  wuhan: {
    brandZh: '武汉地铁',
    brandEn: 'Wuhan Metro',
    promoSubtitle: '地铁让城市更美好  畅通江城轨道交通',
    tickerText: '请勿倚靠车门，先下后上      携带大件行李请搭乘垂直电梯',
    defaultRoute: {
      fromZh: '天河机场', fromEn: 'Tianhe Airport',
      toZh: '佛祖岭', toEn: 'Fozuling',
      stops: [
        { zh: '江汉路', en: 'Jianghan Road', code: '12' },
        { zh: '洪山广场', en: 'Hongshan Square', code: '13' },
        { zh: '中南路', en: 'Zhongnan Road', code: '14' },
      ],
    },
  },
  nanjing: {
    brandZh: '南京地铁',
    brandEn: 'Nanjing Metro',
    promoSubtitle: '人文地铁 畅达金陵  绿色出行一路相伴',
    tickerText: '请站稳扶好，文明乘车      请勿在车厢内饮食或倚靠车门',
    defaultRoute: {
      fromZh: '八卦洲大桥南', fromEn: 'Baguazhou Bridge S.',
      toZh: '中国药科大学', toEn: 'CPU',
      stops: [
        { zh: '鼓楼', en: 'Gulou', code: '10' },
        { zh: '新街口', en: 'Xinjiekou', code: '11' },
        { zh: '张府园', en: 'Zhangfuyuan', code: '12' },
      ],
    },
  },
  tianjin: {
    brandZh: '天津地铁',
    brandEn: 'Tianjin Metro',
    promoSubtitle: '畅行津门 智慧轨道  天津轨道交通伴您同行',
    tickerText: '先下后上，文明乘车      携带大件行李请使用垂直电梯',
    defaultRoute: {
      fromZh: '刘园', fromEn: 'Liuyuan',
      toZh: '东沽路', toEn: 'Donggulu',
      stops: [
        { zh: '营口道', en: 'Yingkoudao', code: '11' },
        { zh: '小白楼', en: 'Xiaobailou', code: '12' },
        { zh: '下瓦房', en: 'Xiawafang', code: '13' },
      ],
    },
  },
  hangzhou: {
    brandZh: '杭州地铁',
    brandEn: 'Hangzhou Metro',
    promoSubtitle: '精致和谐 智慧出行  杭州地铁欢迎您',
    tickerText: '请勿倚靠车门，先下后上      乘车时请关爱老幼病残孕乘客',
    defaultRoute: {
      fromZh: '湘湖', fromEn: 'Xianghu',
      toZh: '萧山国际机场', toEn: 'Xiaoshan Int. Airport',
      stops: [
        { zh: '龙翔桥', en: 'Longxiangqiao', code: '09' },
        { zh: '凤起路', en: 'Fengqi Road', code: '10' },
        { zh: '武林广场', en: 'Wulin Square', code: '11' },
      ],
    },
  },
  xian: {
    brandZh: '西安地铁',
    brandEn: "Xi'an Metro",
    promoSubtitle: '古都新韵 畅行长安  西安轨道交通为您服务',
    tickerText: '请站稳扶好，文明乘车      携带大件行李请搭乘垂直电梯',
    defaultRoute: {
      fromZh: '草滩', fromEn: 'Caotan',
      toZh: '常宁宫', toEn: 'Changninggong',
      stops: [
        { zh: '北大街', en: 'Beidajie', code: '08' },
        { zh: '钟楼', en: 'Bell Tower', code: '09' },
        { zh: '永宁门', en: 'Yongningmen', code: '10' },
      ],
    },
  },
  zhengzhou: {
    brandZh: '郑州地铁',
    brandEn: 'Zhengzhou Metro',
    promoSubtitle: '中原枢纽 绿色出行  郑州地铁一路相伴',
    tickerText: '请先下后上，谨防夹伤      乘车时请给有需要的乘客让座',
    defaultRoute: {
      fromZh: '河南工业大学', fromEn: 'HAUT',
      toZh: '河南大学新区', toEn: 'Henan Univ. New Campus',
      stops: [
        { zh: '二七广场', en: 'Erqi Square', code: '11' },
        { zh: '紫荆山', en: 'Zijingshan', code: '12' },
        { zh: '燕庄', en: 'Yanzhuang', code: '13' },
      ],
    },
  },
}

// ---------------------------------------------------------------------------
// Colour & Canvas Helpers
// ---------------------------------------------------------------------------

function parseHex(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '')
  const full = clean.length === 3
    ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
    : clean
  const n = Number.parseInt(full.slice(0, 6), 16)
  if (!Number.isFinite(n)) return [232, 158, 71]
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function mixHex(hexA: string, hexB: string, t: number): string {
  const [r1, g1, b1] = parseHex(hexA)
  const [r2, g2, b2] = parseHex(hexB)
  const r = Math.round(r1 + (r2 - r1) * t)
  const g = Math.round(g1 + (g2 - g1) * t)
  const b = Math.round(b1 + (b2 - b1) * t)
  return `rgb(${r},${g},${b})`
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map(v => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrastInk(bgHex: string): string {
  return relativeLuminance(bgHex) > 0.34 ? '#1d1610' : '#ffffff'
}

function roundRect(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2)
  g.beginPath()
  g.moveTo(x + rad, y)
  g.arcTo(x + w, y, x + w, y + h, rad)
  g.arcTo(x + w, y + h, x, y + h, rad)
  g.arcTo(x, y + h, x, y, rad)
  g.arcTo(x, y, x + w, y, rad)
  g.closePath()
}

function fillTextFit(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
): void {
  const measured = g.measureText(text).width
  if (measured <= maxWidth || maxWidth <= 0) {
    g.fillText(text, x, y)
  } else {
    g.fillText(text, x, y, maxWidth)
  }
}

function chineseLineName(lineId: string): { verticalChars: string[]; shortEn: string; badgeNum: string } {
  const raw = (lineId || '3').trim()
  if (/^guangfo$/i.test(raw) || raw === '广佛') {
    return { verticalChars: ['广', '佛', '线'], shortEn: 'GF', badgeNum: 'GF' }
  }
  if (/^apm$/i.test(raw)) {
    return { verticalChars: ['A', 'P', 'M'], shortEn: 'APM', badgeNum: 'APM' }
  }
  const num = Number.parseInt(raw, 10)
  if (Number.isFinite(num) && String(num) === raw && num >= 1 && num <= 29) {
    const digits = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九']
    let zh = ''
    if (num < 10) zh = digits[num]
    else if (num === 10) zh = '十'
    else if (num < 20) zh = '十' + digits[num - 10]
    else if (num === 20) zh = '二十'
    else zh = '廿' + digits[num - 20]
    return {
      verticalChars: [...zh, '号', '线'],
      shortEn: `Line ${num}`,
      badgeNum: String(num),
    }
  }
  const clean = raw.slice(0, 3)
  return {
    verticalChars: [...clean],
    shortEn: raw.slice(0, 6),
    badgeNum: raw.slice(0, 3),
  }
}

function resolveScreenContext(opts: TrainScreenOptions): {
  city: CityStyle
  profile: CityScreenProfile
  lineId: string
  colour: string
  route: LineRoutePreset
  isCurrentStation: boolean
  carNumber: number
  doorNumber: number
  dateText: string
  timeText: string
} {
  const city = normalizeCityStyle(opts.city)
  const profile = CITY_SCREEN_PROFILES[city]
  const lineId = (opts.lineId ?? (city === 'guangzhou' ? '3' : '1')).trim() || '1'
  const colour = (opts.colour && /^#[0-9a-f]{3,6}$/i.test(opts.colour.trim()))
    ? opts.colour.trim()
    : lineColourFor(lineId, city)
  const base = profile.lines?.[lineId] ?? profile.defaultRoute

  const clean = (v?: string): string => (v ?? '').trim()
  const oFromZh = clean(opts.fromZh)
  const oToZh = clean(opts.toZh)
  const oPrevZh = clean(opts.prevStationZh)
  const oStationZh = clean(opts.stationZh)
  const oNextZh = clean(opts.nextStationZh)
  const hasOverride = Boolean(oFromZh || oToZh || oPrevZh || oStationZh || oNextZh)

  let route: LineRoutePreset = base
  const isCurrentStation = Boolean(oStationZh)
  if (hasOverride) {
    const fromZh = oFromZh || base.fromZh
    const fromEn = oFromZh ? clean(opts.fromEn) : base.fromEn
    const toZh = oToZh || base.toZh
    const toEn = oToZh ? clean(opts.toEn) : base.toEn

    // Route strip order: [previous station | CURRENT station (highlighted) | next station]
    const currZh = oStationZh || base.stops[1].zh
    const currEn = oStationZh ? clean(opts.stationEn) : base.stops[1].en

    const prevIsOrigin = !oPrevZh && Boolean(oStationZh) && fromZh === currZh
    const prevZh = oPrevZh
      ? oPrevZh
      : (prevIsOrigin ? '' : (oFromZh && fromZh !== currZh ? fromZh : base.stops[0].zh))
    const prevEn = oPrevZh
      ? clean(opts.prevStationEn)
      : (prevIsOrigin ? '' : (oFromZh && fromZh !== currZh ? fromEn : base.stops[0].en))

    const nextIsTerminus = !oNextZh && Boolean(oStationZh) && toZh === currZh
    const nextZh = oNextZh
      ? oNextZh
      : (nextIsTerminus ? '' : (oToZh && toZh !== currZh ? toZh : base.stops[2].zh))
    const nextEn = oNextZh
      ? clean(opts.nextStationEn)
      : (nextIsTerminus ? '' : (oToZh && toZh !== currZh ? toEn : base.stops[2].en))

    const announceNextZh = nextZh || currZh
    const announceNextEn = nextZh ? nextEn : currEn

    route = {
      fromZh,
      fromEn,
      toZh,
      toEn,
      tvToZh: toZh,
      tvToEn: toEn,
      tvNextZh: announceNextZh,
      tvNextEn: announceNextEn,
      gangwayNextZh: announceNextZh,
      gangwayNextEn: announceNextEn,
      stops: [
        { zh: prevZh, en: prevEn, code: base.stops[0].code },
        { zh: currZh, en: currEn, code: base.stops[1].code },
        { zh: nextZh, en: nextEn, code: base.stops[2].code },
      ],
    }
  }

  return {
    city,
    profile,
    lineId,
    colour,
    route,
    isCurrentStation,
    carNumber: opts.carNumber ?? 3,
    doorNumber: opts.doorNumber ?? 10,
    dateText: opts.dateText ?? '2026年12月26日',
    timeText: opts.timeText ?? '09:17:13',
  }
}

// ---------------------------------------------------------------------------
// 1. Over-Door Dynamic Route Map LCD (`cabinRouteArtwork`, 1536×224)
// ---------------------------------------------------------------------------

function drawGuangzhouRouteScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const sx = w / TRAIN_ROUTE_SCREEN_W
  const sy = h / TRAIN_ROUTE_SCREEN_H
  g.save()
  g.scale(sx, sy)

  const W = TRAIN_ROUTE_SCREEN_W
  const H = TRAIN_ROUTE_SCREEN_H
  const lineHex = ctx.colour
  const borderHex = mixHex(lineHex, '#3b2414', 0.35)
  const cardTopHex = mixHex(lineHex, '#ffffff', 0.14)
  const cardBotHex = mixHex(lineHex, '#000000', 0.08)
  const cardInk = contrastInk(lineHex)
  const lineMeta = chineseLineName(ctx.lineId)

  // Light metallic silver-white backlit LCD background matching Guangzhou DRM photo
  const bgGrad = g.createLinearGradient(0, 0, W, 0)
  bgGrad.addColorStop(0, '#dfe5e9')
  bgGrad.addColorStop(0.25, '#eef2f5')
  bgGrad.addColorStop(0.75, '#e8eef2')
  bgGrad.addColorStop(1, '#dce3e7')
  g.fillStyle = bgGrad
  g.fillRect(0, 0, W, H)

  // Delicate vertical backlit LCD diffuser ribs (very subtle)
  g.fillStyle = 'rgba(130, 148, 162, 0.055)'
  for (let x = 0; x < W; x += 6) g.fillRect(x, 0, 2, H)

  // Subtle top/bottom bezel shadow vignette inside glass
  const topShade = g.createLinearGradient(0, 0, 0, 14)
  topShade.addColorStop(0, 'rgba(20, 28, 36, 0.16)')
  topShade.addColorStop(1, 'rgba(20, 28, 36, 0)')
  g.fillStyle = topShade
  g.fillRect(0, 0, W, 14)

  // --- Left Information Card ---
  const cardX = 12
  const cardY = 8
  const cardW = 312
  const cardH = H - 16
  roundRect(g, cardX, cardY, cardW, cardH, 12)
  g.fillStyle = 'rgba(245, 248, 250, 0.78)'
  g.fill()
  g.strokeStyle = borderHex
  g.lineWidth = 2.4
  g.stroke()

  // Guangzhou Metro logo + bilingual brand name
  const style = cityStyleFor(ctx.city)
  drawMetroMark(g, 92, 39, 44, style.logoColour, ctx.city)
  g.fillStyle = '#181d22'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 28px ${CJK}`
  fillTextFit(g, ctx.profile.brandZh, 120, 32, 184)
  g.font = `600 13px ${SANS}`
  fillTextFit(g, ctx.profile.brandEn, 122, 53, 180)

  // Terminals row: From -> To
  g.fillStyle = '#1a1f24'
  g.textAlign = 'center'
  g.font = `700 18px ${CJK}`
  fillTextFit(g, ctx.route.fromZh, 72, 91, 108)
  g.font = `500 10.5px ${SANS}`
  fillTextFit(g, ctx.route.fromEn, 72, 111, 110)

  // Line-coloured directional arrow between terminals
  g.fillStyle = lineHex
  g.beginPath()
  g.moveTo(130, 91)
  g.lineTo(148, 91)
  g.lineTo(148, 83)
  g.lineTo(164, 98)
  g.lineTo(148, 113)
  g.lineTo(148, 105)
  g.lineTo(130, 105)
  g.closePath()
  g.fill()
  g.strokeStyle = borderHex
  g.lineWidth = 1
  g.stroke()

  g.fillStyle = '#1a1f24'
  g.font = `700 18px ${CJK}`
  fillTextFit(g, ctx.route.toZh, 224, 91, 106)
  g.font = `500 10.5px ${SANS}`
  fillTextFit(g, ctx.route.toEn, 224, 111, 108)

  // Vertical line badge tucked along right edge of left card (matches Upload #2)
  const pillX = 286
  const pillY = 66
  const pillW = 36
  const pillH = 74
  roundRect(g, pillX, pillY, pillW, pillH, 10)
  g.fillStyle = lineHex
  g.fill()
  g.strokeStyle = borderHex
  g.lineWidth = 1.6
  g.stroke()
  g.fillStyle = cardInk
  g.textAlign = 'center'
  const vChars = lineMeta.verticalChars
  const vFont = vChars.length > 3 ? 12 : 14
  const vStep = vChars.length > 3 ? 13 : 16
  g.font = `700 ${vFont}px ${CJK}`
  for (let i = 0; i < vChars.length; i++) {
    g.fillText(vChars[i], pillX + pillW / 2, pillY + 14 + i * vStep)
  }
  g.font = `700 9.5px ${SANS}`
  fillTextFit(g, lineMeta.shortEn, pillX + pillW / 2, pillY + pillH - 9, pillW - 4)

  // Bottom Station Highlight Banner inside left card
  const currStop = ctx.route.stops[1]
  const nextX = 20
  const nextY = 136
  const nextW = 262
  const nextH = 70
  const nextGrad = g.createLinearGradient(0, nextY, 0, nextY + nextH)
  nextGrad.addColorStop(0, cardTopHex)
  nextGrad.addColorStop(1, cardBotHex)
  roundRect(g, nextX, nextY, nextW, nextH, 8)
  g.fillStyle = nextGrad
  g.fill()
  g.strokeStyle = borderHex
  g.lineWidth = 2
  g.stroke()

  const bannerZh = ctx.isCurrentStation ? `当前站：${currStop.zh}` : `下一站：${currStop.zh}`
  const bannerEn = ctx.isCurrentStation ? `This station is ${currStop.en}` : `The next station is ${currStop.en}`
  g.fillStyle = cardInk
  g.textAlign = 'center'
  g.font = `700 24px ${CJK}`
  fillTextFit(g, bannerZh, nextX + nextW / 2, currStop.en ? nextY + 25 : nextY + 35, nextW - 16)
  if (currStop.en) {
    g.font = `600 13.5px ${SANS}`
    fillTextFit(g, bannerEn, nextX + nextW / 2, nextY + 52, nextW - 16)
  }

  // --- Center Dynamic Route Strip (left = previous, middle = current, right = next) ---
  const trackY = 98
  const trackH = 12
  const xPrev = 540
  const xCurr = 768
  const xNext = 996
  const hasPrev = ctx.route.stops[0].zh.length > 0
  const hasUpcoming = ctx.route.stops[2].zh.length > 0

  if (hasPrev) {
    // Passed neutral grey-slate tail fading in from the left up to the previous station
    const leftGrad = g.createLinearGradient(388, 0, xPrev, 0)
    leftGrad.addColorStop(0, 'rgba(126, 140, 150, 0)')
    leftGrad.addColorStop(0.25, '#7e8c96')
    leftGrad.addColorStop(1, '#6e7c87')
    g.fillStyle = leftGrad
    g.fillRect(388, trackY - trackH / 2, xPrev - 388, trackH)
  }

  // Active line-coloured segment from previous station through current & next toward destination
  const trackStartX = hasPrev ? xPrev : xCurr - 44
  const trackEndX = hasUpcoming ? 1152 : xCurr + 44
  const activeGrad = g.createLinearGradient(trackStartX, 0, trackEndX, 0)
  activeGrad.addColorStop(0, hasPrev ? lineHex : 'rgba(180, 180, 180, 0)')
  activeGrad.addColorStop(0.06, lineHex)
  activeGrad.addColorStop(0.86, lineHex)
  activeGrad.addColorStop(1, 'rgba(180, 180, 180, 0)')
  g.fillStyle = activeGrad
  g.fillRect(trackStartX, trackY - trackH / 2, trackEndX - trackStartX, trackH)

  // Crisp subtle top highlight rail along active bar
  const railEnd = hasUpcoming ? 1104 : trackEndX - 18
  g.fillStyle = 'rgba(255, 255, 255, 0.25)'
  g.fillRect(trackStartX, trackY - trackH / 2, Math.max(0, railEnd - trackStartX), 2)

  // Animated-style luminous green directional chevrons pointing left -> right (prev -> current -> next)
  const drawChevron = (cx: number, fill: string) => {
    g.fillStyle = fill
    g.beginPath()
    g.moveTo(cx + 8, trackY)
    g.lineTo(cx - 2, trackY - 4.5)
    g.lineTo(cx - 2, trackY - 2)
    g.lineTo(cx - 8, trackY - 2)
    g.lineTo(cx - 8, trackY + 2)
    g.lineTo(cx - 2, trackY + 2)
    g.lineTo(cx - 2, trackY + 4.5)
    g.closePath()
    g.fill()
  }
  if (hasPrev) drawChevron(462, '#edf3f7')
  const chevrons: number[] = []
  if (hasPrev) chevrons.push(608, 654, 700)
  if (hasUpcoming) chevrons.push(836, 882, 928, 1078)
  for (const ax of chevrons) {
    drawChevron(ax, '#6fe875')
  }

  // Highlight card behind NEXT station name
  const hiW = 196
  const hiH = 74
  const hiX = xCurr - hiW / 2
  const hiY = 124
  const hiGrad = g.createLinearGradient(0, hiY, 0, hiY + hiH)
  hiGrad.addColorStop(0, cardTopHex)
  hiGrad.addColorStop(1, cardBotHex)
  roundRect(g, hiX, hiY, hiW, hiH, 8)
  g.fillStyle = hiGrad
  g.fill()
  g.strokeStyle = borderHex
  g.lineWidth = 2.2
  g.stroke()

  // Draw the station code pills & bilingual labels (2 or 3 stops)
  const stopXs = [xPrev, xCurr, xNext]
  for (let i = 0; i < 3; i++) {
    const st = ctx.route.stops[i]
    if (!st.zh) continue
    const cx = stopXs[i]
    const isCurrent = i === 1

    // Optional interchange badge above station pill
    if (st.interchange) {
      const ix = cx - 28
      const iy = 28
      roundRect(g, ix, iy, 56, 30, 5)
      g.fillStyle = st.interchange.colour
      g.fill()
      g.strokeStyle = 'rgba(0,0,0,0.35)'
      g.lineWidth = 1.2
      g.stroke()
      g.fillStyle = contrastInk(st.interchange.colour)
      g.textAlign = 'center'
      g.font = `700 13px ${CJK}`
      g.fillText(`${st.interchange.line}号线`, cx, iy + 11)
      g.font = `600 9px ${SANS}`
      g.fillText(`Line ${st.interchange.line}`, cx, iy + 23)
      g.strokeStyle = st.interchange.colour
      g.lineWidth = 2.5
      g.beginPath()
      g.moveTo(cx, iy + 30)
      g.lineTo(cx, trackY - 14)
      g.stroke()
    }

    // Guangzhou signature split capsule station code: [ line | nn ]
    const capW = 68
    const capH = 28
    roundRect(g, cx - capW / 2, trackY - capH / 2, capW, capH, 14)
    g.fillStyle = '#ffffff'
    g.fill()
    g.strokeStyle = isCurrent ? borderHex : '#46525c'
    g.lineWidth = isCurrent ? 2.4 : 1.6
    g.stroke()
    g.strokeStyle = '#46525c'
    g.lineWidth = 1.3
    g.beginPath()
    g.moveTo(cx - 2, trackY - capH / 2 + 2)
    g.lineTo(cx - 2, trackY + capH / 2 - 2)
    g.stroke()

    g.fillStyle = '#14191e'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `700 14px ${SANS}`
    fillTextFit(g, lineMeta.badgeNum, cx - 18, trackY + 1, 26)
    g.font = `700 14px ${SANS}`
    fillTextFit(g, st.code, cx + 16, trackY + 1, 28)

    // Bilingual station name below track
    g.fillStyle = isCurrent ? cardInk : '#1a2026'
    g.font = `700 32px ${CJK}`
    fillTextFit(g, st.zh, cx, 148, isCurrent ? hiW - 14 : 210)
    g.font = `600 17px ${SANS}`
    fillTextFit(g, st.en, cx, 181, isCurrent ? hiW - 14 : 228)
  }

  // --- Top-Right Door Number Badge ---
  const doorX = W - 122
  const doorY = 12
  const doorW = 108
  const doorH = 38
  roundRect(g, doorX, doorY, doorW, doorH, 5)
  g.fillStyle = mixHex(lineHex, '#543018', 0.22)
  g.fill()
  g.strokeStyle = borderHex
  g.lineWidth = 1.4
  g.stroke()
  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.font = `700 12px ${CJK}`
  g.fillText('门编号', doorX + 10, doorY + 13)
  g.font = `600 11px ${SANS}`
  g.fillText('Door', doorX + 12, doorY + 28)
  g.textAlign = 'right'
  g.font = `700 26px ${SANS}`
  g.fillText(String(ctx.doorNumber), doorX + doorW - 10, doorY + 21)

  // --- Right Door-Opening Side Indicator ---
  const indCx = W - 156
  const iconY = 72
  const iconW = 84
  const iconH = 54
  // Blue metro double doors icon
  g.fillStyle = '#253494'
  roundRect(g, indCx - iconW / 2, iconY, iconW, iconH, 4)
  g.fill()
  g.fillStyle = '#e7edf2'
  g.fillRect(indCx - iconW / 2 + 6, iconY + 6, 33, 30)
  g.fillRect(indCx + 3, iconY + 6, 33, 30)
  g.strokeStyle = '#ffffff'
  g.lineWidth = 1.5
  g.strokeRect(indCx - iconW / 2 + 3, iconY + 3, iconW - 6, iconH - 6)
  // Red prohibition ring + diagonal slash
  const prR = 21
  const prCy = iconY + iconH / 2
  g.strokeStyle = '#ffffff'
  g.lineWidth = 7
  g.beginPath()
  g.arc(indCx, prCy, prR, 0, Math.PI * 2)
  g.stroke()
  g.strokeStyle = '#d92626'
  g.lineWidth = 4.5
  g.beginPath()
  g.arc(indCx, prCy, prR, 0, Math.PI * 2)
  g.stroke()
  g.beginPath()
  g.moveTo(indCx - prR * 0.7, prCy - prR * 0.7)
  g.lineTo(indCx + prR * 0.7, prCy + prR * 0.7)
  g.stroke()

  g.fillStyle = '#161b20'
  g.textAlign = 'center'
  g.font = `700 24px ${CJK}`
  g.fillText('对侧开门', indCx, 152)
  g.font = `600 12.5px ${SANS}`
  fillTextFit(g, 'Doors open at the other side', indCx, 177, 224)

  g.restore()
}

// ---------------------------------------------------------------------------
// 2. Sidewall Pillar PIS LCD TV (`cabinTvArtwork`, 640×384)
// ---------------------------------------------------------------------------

function drawTunnelPromoFrame(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  g.save()
  g.beginPath()
  g.rect(x, y, w, h)
  g.clip()

  const vx = x + w * 0.52
  const vy = y + h * 0.44

  // Luminous radial tunnel glow
  const rad = g.createRadialGradient(vx, vy, 6, vx, vy, w * 0.68)
  rad.addColorStop(0, '#c8f8ff')
  rad.addColorStop(0.14, '#2dc5f0')
  rad.addColorStop(0.42, '#0a5d9c')
  rad.addColorStop(0.78, '#083260')
  rad.addColorStop(1, '#041a38')
  g.fillStyle = rad
  g.fillRect(x, y, w, h)

  // Concentric receding metro tunnel wall ribs
  g.strokeStyle = 'rgba(130, 224, 255, 0.24)'
  for (let i = 1; i <= 11; i++) {
    const t = (i / 11) ** 1.45
    const rx = 18 + t * w * 0.66
    const ry = 14 + t * h * 0.74
    g.lineWidth = 1 + t * 2.4
    g.beginPath()
    g.ellipse(vx, vy, rx, ry, 0, Math.PI * 0.85, Math.PI * 2.15)
    g.stroke()
  }

  // Radial speed-line wall conduits & cable trays
  for (let a = -150; a <= 30; a += 12) {
    const ang = (a * Math.PI) / 180
    g.strokeStyle = a % 24 === 0 ? 'rgba(155, 238, 255, 0.34)' : 'rgba(92, 196, 240, 0.16)'
    g.lineWidth = a % 24 === 0 ? 1.8 : 1
    g.beginPath()
    g.moveTo(vx + Math.cos(ang) * 18, vy + Math.sin(ang) * 14)
    g.lineTo(vx + Math.cos(ang) * w * 0.78, vy + Math.sin(ang) * h * 0.92)
    g.stroke()
  }

  // Converging track bed & twin steel rails at bottom
  g.fillStyle = 'rgba(6, 36, 68, 0.72)'
  g.beginPath()
  g.moveTo(vx - 16, vy + 24)
  g.lineTo(vx + 16, vy + 24)
  g.lineTo(x + w * 0.92, y + h)
  g.lineTo(x + w * 0.08, y + h)
  g.closePath()
  g.fill()

  g.strokeStyle = 'rgba(158, 234, 255, 0.65)'
  g.lineWidth = 2.2
  for (const frac of [0.22, 0.34, 0.66, 0.78]) {
    g.beginPath()
    g.moveTo(vx + (frac - 0.5) * 24, vy + 20)
    g.lineTo(x + w * frac, y + h)
    g.stroke()
  }

  // Glowing tunnel LED lamp blooms along left & right walls (matches Upload #1)
  const lamps: readonly [number, number, number][] = [
    [x + w * 0.28, y + h * 0.18, 26],
    [x + w * 0.27, y + h * 0.64, 30],
    [x + w * 0.75, y + h * 0.36, 28],
    [x + w * 0.42, y + h * 0.32, 16],
    [x + w * 0.62, y + h * 0.40, 15],
  ]
  for (const [lx, ly, lr] of lamps) {
    const glow = g.createRadialGradient(lx, ly, 1, lx, ly, lr)
    glow.addColorStop(0, 'rgba(255, 255, 255, 0.96)')
    glow.addColorStop(0.28, 'rgba(166, 245, 255, 0.75)')
    glow.addColorStop(1, 'rgba(40, 180, 240, 0)')
    g.fillStyle = glow
    g.beginPath()
    g.arc(lx, ly, lr, 0, Math.PI * 2)
    g.fill()
  }

  g.restore()
}

function drawGuangzhouTvScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const sx = w / TRAIN_TV_SCREEN_W
  const sy = h / TRAIN_TV_SCREEN_H
  g.save()
  g.scale(sx, sy)

  const W = TRAIN_TV_SCREEN_W
  const H = TRAIN_TV_SCREEN_H
  const cyan = '#12c5ec'
  const sidebarX = 466
  const tickerY = 328

  // Full cyan backdrop behind sidebar & bottom ticker
  g.fillStyle = cyan
  g.fillRect(0, 0, W, H)

  // --- Left Video Viewport ---
  g.fillStyle = '#0d1015'
  g.fillRect(0, 0, sidebarX, tickerY)
  drawTunnelPromoFrame(g, 0, 30, sidebarX, 256)

  // Subtitle in lower black bar
  g.fillStyle = '#f2f7fa'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `700 15.5px ${CJK}`
  fillTextFit(g, ctx.profile.promoSubtitle, sidebarX / 2, 307, sidebarX - 24)

  // --- Right Cyan-Framed White Cards ---
  const cardX = sidebarX + 5
  const cardW = W - cardX - 5
  const drawCard = (y: number, ch: number) => {
    roundRect(g, cardX, y, cardW, ch, 5)
    g.fillStyle = '#f3f7fa'
    g.fill()
  }

  // Card 1: Metro Logo + Brand
  drawCard(4, 39)
  const style = cityStyleFor(ctx.city)
  drawMetroMark(g, cardX + 36, 23.5, 29, style.logoColour, ctx.city)
  g.fillStyle = '#151a1f'
  g.textAlign = 'left'
  g.font = `700 18px ${CJK}`
  fillTextFit(g, ctx.profile.brandZh, cardX + 57, 18, cardW - 64)
  g.font = `600 9.5px ${SANS}`
  fillTextFit(g, ctx.profile.brandEn, cardX + 58, 33, cardW - 64)

  // Card 2: Towards / Terminal
  drawCard(48, 102)
  const toZh = ctx.route.tvToZh ?? ctx.route.toZh
  const toEn = ctx.route.tvToEn ?? ctx.route.toEn
  g.fillStyle = '#14191e'
  g.textAlign = 'center'
  g.font = `700 19px ${CJK}`
  g.fillText('开往', cardX + cardW / 2, 66)
  g.font = `600 12.5px ${SANS}`
  g.fillText('Towards', cardX + cardW / 2, 87)
  g.font = `700 23px ${CJK}`
  fillTextFit(g, toZh, cardX + cardW / 2, 114, cardW - 14)
  g.font = `600 13px ${SANS}`
  fillTextFit(g, toEn, cardX + cardW / 2, 136, cardW - 14)

  // Card 3: Next Station
  drawCard(155, 104)
  const nextZh = ctx.route.tvNextZh ?? ctx.route.stops[1].zh
  const nextEn = ctx.route.tvNextEn ?? ctx.route.stops[1].en
  g.fillStyle = '#14191e'
  g.font = `700 19px ${CJK}`
  g.fillText('下一站', cardX + cardW / 2, 174)
  g.font = `600 12.5px ${SANS}`
  g.fillText('Next', cardX + cardW / 2, 195)
  g.font = `700 23px ${CJK}`
  fillTextFit(g, nextZh, cardX + cardW / 2, 223, cardW - 14)
  g.font = `600 13px ${SANS}`
  fillTextFit(g, nextEn, cardX + cardW / 2, 245, cardW - 14)

  // Card 4: Date & Clock
  drawCard(264, 59)
  g.fillStyle = '#14191e'
  g.font = `600 14.5px ${CJK}`
  fillTextFit(g, ctx.dateText, cardX + cardW / 2, 283, cardW - 12)
  g.font = `600 16px ${SANS}`
  g.fillText(ctx.timeText, cardX + cardW / 2, 307)

  // --- Bottom Cyan Courtesy Ticker ---
  const tickGrad = g.createLinearGradient(0, tickerY, 0, H)
  tickGrad.addColorStop(0, '#17c9ef')
  tickGrad.addColorStop(1, '#0db8e0')
  g.fillStyle = tickGrad
  g.fillRect(0, tickerY, W, H - tickerY)

  g.fillStyle = '#ffffff'
  g.textAlign = 'left'
  g.font = `700 25px ${CJK}`
  fillTextFit(g, ctx.profile.tickerText, 12, tickerY + (H - tickerY) / 2 + 1, W - 24)

  // Crisp outer 1px dark screen frame
  g.strokeStyle = '#090c10'
  g.lineWidth = 2
  g.strokeRect(1, 1, W - 2, H - 2)

  g.restore()
}

// ---------------------------------------------------------------------------
// 3. Gangway Overhead LED/LCD Display (`cabinGangwayArtwork`, 1024×200)
// ---------------------------------------------------------------------------

function drawGuangzhouGangwayScreen(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
): void {
  const ctx = resolveScreenContext(opts)
  const sx = w / TRAIN_GANGWAY_SCREEN_W
  const sy = h / TRAIN_GANGWAY_SCREEN_H
  g.save()
  g.scale(sx, sy)

  const W = TRAIN_GANGWAY_SCREEN_W
  const H = TRAIN_GANGWAY_SCREEN_H
  const lineMeta = chineseLineName(ctx.lineId)
  const nextZh = ctx.route.gangwayNextZh ?? ctx.route.stops[1].zh
  const nextEn = ctx.route.gangwayNextEn ?? ctx.route.stops[1].en

  // Deep glossy black acrylic panel with subtle overhead glass sheen
  const bg = g.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#14181e')
  bg.addColorStop(0.22, '#0a0c10')
  bg.addColorStop(0.82, '#0b0d11')
  bg.addColorStop(1, '#14171c')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)

  // Subtle top highlight streak across tinted glass (smooth vertical fade, zero seam)
  const gloss = g.createLinearGradient(0, 0, 0, H * 0.55)
  gloss.addColorStop(0, 'rgba(255,255,255,0.08)')
  gloss.addColorStop(0.45, 'rgba(255,255,255,0.025)')
  gloss.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gloss
  g.fillRect(0, 0, W, H * 0.55)

  // --- Top-Left Guangzhou Metro Mark + White Brand ---
  const style = cityStyleFor(ctx.city)
  drawMetroMark(g, 60, 42, 34, style.logoColour, ctx.city)
  g.fillStyle = '#f2f5f8'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.font = `700 21px ${CJK}`
  fillTextFit(g, ctx.profile.brandZh, 84, 34, 148)
  g.font = `600 10.5px ${SANS}`
  fillTextFit(g, ctx.profile.brandEn, 85, 53, 148)

  // --- Lower-Left Segmented Luminous Line Circle Badge (matches A8 gangway photo) ---
  const ringCx = 104
  const ringCy = 128
  const glowHex = relativeLuminance(ctx.colour) < 0.12
    ? mixHex(ctx.colour, '#4cf0b8', 0.55)
    : mixHex(ctx.colour, '#3cf0b2', 0.25)

  const halo = g.createRadialGradient(ringCx, ringCy, 14, ringCx, ringCy, 54)
  halo.addColorStop(0, 'rgba(54, 232, 174, 0.22)')
  halo.addColorStop(1, 'rgba(54, 232, 174, 0)')
  g.fillStyle = halo
  g.beginPath()
  g.arc(ringCx, ringCy, 54, 0, Math.PI * 2)
  g.fill()

  // Outer segmented tech arcs
  g.strokeStyle = glowHex
  g.lineWidth = 4.5
  for (let s = 0; s < 4; s++) {
    const a0 = (s * Math.PI) / 2 + 0.16
    const a1 = a0 + Math.PI / 2 - 0.32
    g.beginPath()
    g.arc(ringCx, ringCy, 44, a0, a1)
    g.stroke()
  }
  // Inner crisp ring
  g.strokeStyle = '#9cfbe0'
  g.lineWidth = 2.5
  g.beginPath()
  g.arc(ringCx, ringCy, 35, 0, Math.PI * 2)
  g.stroke()

  // Line number inside circle
  g.fillStyle = '#a8ffe6'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `700 ${lineMeta.badgeNum.length > 2 ? 26 : 40}px ${SANS}`
  fillTextFit(g, lineMeta.badgeNum, ringCx, ringCy + 2, 58)

  // --- Center Warm Amber Next-Station Text ---
  const textCx = 534
  g.save()
  g.shadowColor = 'rgba(255, 198, 24, 0.55)'
  g.shadowBlur = 10
  g.fillStyle = '#ffd22e'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `700 50px ${CJK}`
  fillTextFit(g, `下一站 ： ${nextZh}`, textCx, nextEn ? 88 : 104, 560)
  if (nextEn) {
    g.shadowBlur = 6
    g.fillStyle = '#f6c724'
    g.font = `600 25px ${SANS}`
    fillTextFit(g, `Next station : ${nextEn}`, textCx, 144, 560)
  }
  g.restore()

  // --- Top-Right Framed Car Number Pill ---
  const boxX = 786
  const boxY = 30
  const boxW = 166
  const boxH = 50
  g.strokeStyle = '#36d49b'
  g.lineWidth = 3
  g.strokeRect(boxX, boxY, boxW, boxH)
  g.strokeStyle = 'rgba(180, 255, 228, 0.7)'
  g.lineWidth = 1.2
  g.strokeRect(boxX + 3, boxY + 3, boxW - 6, boxH - 6)
  // Vertical divider
  const divX = boxX + 82
  g.strokeStyle = '#36d49b'
  g.lineWidth = 2.4
  g.beginPath()
  g.moveTo(divX, boxY)
  g.lineTo(divX, boxY + boxH)
  g.stroke()

  g.fillStyle = '#ffd22e'
  g.textAlign = 'center'
  g.font = `700 17px ${CJK}`
  g.fillText('车厢', boxX + 41, boxY + 18)
  g.font = `600 14px ${SANS}`
  g.fillText('Car', boxX + 41, boxY + 37)
  g.font = `700 30px ${SANS}`
  g.fillText(String(ctx.carNumber), divX + (boxW - 82) / 2, boxY + 26)

  g.restore()
}

// ---------------------------------------------------------------------------
// City-Adaptive Dispatch Registry
// ---------------------------------------------------------------------------
// Guangzhou is authored directly from `.preview/wiki-train-ref/images/guangzhou/`.
// Other cities currently share this clean city-branded renderer (with each city's
// official emblem, brand title, line palette, and stations) and can register
// bespoke city-specific layouts here as each city's reference photos are ported.

type ScreenPainter = (g: CanvasRenderingContext2D, w: number, h: number, opts: TrainScreenOptions) => void

const ROUTE_PAINTERS: Partial<Record<CityStyle, ScreenPainter>> = {
  guangzhou: drawGuangzhouRouteScreen,
}

const TV_PAINTERS: Partial<Record<CityStyle, ScreenPainter>> = {
  guangzhou: drawGuangzhouTvScreen,
}

const GANGWAY_PAINTERS: Partial<Record<CityStyle, ScreenPainter>> = {
  guangzhou: drawGuangzhouGangwayScreen,
}

export function drawTrainRouteScreen(
  g: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: TrainScreenOptions = {},
): void {
  const city = normalizeCityStyle(opts.city)
  const painter = ROUTE_PAINTERS[city] ?? drawGuangzhouRouteScreen
  painter(g, width, height, { ...opts, city })
}

export function drawTrainTvScreen(
  g: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: TrainScreenOptions = {},
): void {
  const city = normalizeCityStyle(opts.city)
  const painter = TV_PAINTERS[city] ?? drawGuangzhouTvScreen
  painter(g, width, height, { ...opts, city })
}

export function drawTrainGangwayScreen(
  g: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: TrainScreenOptions = {},
): void {
  const city = normalizeCityStyle(opts.city)
  const painter = GANGWAY_PAINTERS[city] ?? drawGuangzhouGangwayScreen
  painter(g, width, height, { ...opts, city })
}

// ---------------------------------------------------------------------------
// 4. Framed Vertical City Metro Network Map (`cabinNetworkMap`, 384×640)
// ---------------------------------------------------------------------------

function imageSize(img: CanvasImageSource | null | undefined): { width: number; height: number } | null {
  if (!img) return null
  const anyImg = img as { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number }
  const width = Number(anyImg.naturalWidth || anyImg.width || 0)
  const height = Number(anyImg.naturalHeight || anyImg.height || 0)
  return width > 0 && height > 0 ? { width, height } : null
}

function drawFallbackSchematic(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  colours: readonly string[],
): void {
  g.save()
  g.beginPath()
  g.rect(x, y, w, h)
  g.clip()
  g.fillStyle = '#ffffff'
  g.fillRect(x, y, w, h)

  const lines: ReadonlyArray<ReadonlyArray<[number, number]>> = [
    [[0.12, 0.20], [0.35, 0.36], [0.58, 0.36], [0.85, 0.18]],
    [[0.46, 0.08], [0.46, 0.36], [0.46, 0.68], [0.52, 0.92]],
    [[0.14, 0.56], [0.46, 0.56], [0.68, 0.48], [0.88, 0.48]],
    [[0.22, 0.86], [0.38, 0.66], [0.68, 0.66], [0.86, 0.82]],
    [[0.26, 0.12], [0.34, 0.48], [0.64, 0.54], [0.76, 0.90]],
    [[0.10, 0.38], [0.30, 0.38], [0.58, 0.72], [0.86, 0.68]],
  ]
  g.lineCap = 'round'
  g.lineJoin = 'round'
  for (let i = 0; i < lines.length; i++) {
    const pts = lines[i]
    g.strokeStyle = colours[i % colours.length] ?? '#00679e'
    g.lineWidth = 4.5
    g.beginPath()
    pts.forEach(([px, py], idx) => {
      const sx = x + px * w
      const sy = y + py * h
      if (idx === 0) g.moveTo(sx, sy)
      else g.lineTo(sx, sy)
    })
    g.stroke()
    for (const [px, py] of pts) {
      g.fillStyle = '#ffffff'
      g.beginPath()
      g.arc(x + px * w, y + py * h, 4.2, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = '#24303a'
      g.lineWidth = 1.4
      g.stroke()
    }
  }
  g.restore()
}

export function drawTrainNetworkMap(
  g: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: TrainScreenOptions = {},
): void {
  const ctx = resolveScreenContext(opts)
  const style = cityStyleFor(ctx.city)
  const sx = width / TRAIN_MAP_SCREEN_W
  const sy = height / TRAIN_MAP_SCREEN_H
  g.save()
  g.scale(sx, sy)

  const W = TRAIN_MAP_SCREEN_W
  const H = TRAIN_MAP_SCREEN_H

  // Crisp paper-white poster backing
  g.fillStyle = '#f7f9fa'
  g.fillRect(0, 0, W, H)

  // Header band matching Guangzhou Metro vertical poster (`地铁线网示意图`)
  const hdrH = 66
  g.fillStyle = '#e8edf1'
  g.fillRect(0, 0, W, hdrH)
  g.fillStyle = '#c8d2da'
  g.fillRect(0, hdrH - 2, W, 2)

  drawMetroMark(g, 34, 33, 30, style.logoColour, ctx.city)

  g.fillStyle = '#182026'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `700 22px ${CJK}`
  fillTextFit(g, `${ctx.profile.brandZh}线网示意图`, W / 2 + 8, 25, W - 110)
  g.fillStyle = '#475562'
  g.font = `600 11px ${SANS}`
  fillTextFit(g, `Schematic of ${ctx.profile.brandEn} Network`, W / 2 + 8, 48, W - 110)

  // Small green/brand accent indicator chip on top right (visible in reference photo)
  roundRect(g, W - 36, 18, 22, 30, 5)
  g.fillStyle = '#1b8f4c'
  g.fill()
  g.fillStyle = '#ffffff'
  g.font = `700 11px ${SANS}`
  g.fillText('M', W - 25, 33)

  // Main network map area
  const mapX = 12
  const mapY = hdrH + 10
  const mapW = W - 24
  const mapH = H - hdrH - 86
  g.fillStyle = '#ffffff'
  g.fillRect(mapX, mapY, mapW, mapH)

  const lineEntries = Object.entries(style.lineColours).filter(([k]) => /^\d+$/.test(k)).slice(0, 12)
  const imgDims = imageSize(opts.lineMapImage)
  if (opts.lineMapImage && imgDims) {
    const scale = Math.min((mapW - 8) / imgDims.width, (mapH - 8) / imgDims.height)
    const dw = imgDims.width * scale
    const dh = imgDims.height * scale
    g.drawImage(
      opts.lineMapImage,
      mapX + (mapW - dw) / 2,
      mapY + (mapH - dh) / 2,
      dw,
      dh,
    )
  } else {
    drawFallbackSchematic(
      g,
      mapX + 4,
      mapY + 4,
      mapW - 8,
      mapH - 8,
      lineEntries.map(([, c]) => c),
    )
  }

  g.strokeStyle = '#d3dce3'
  g.lineWidth = 1.5
  g.strokeRect(mapX, mapY, mapW, mapH)

  // Bottom compact line colour legend strip
  const legY = H - 64
  g.fillStyle = '#eef2f5'
  g.fillRect(10, legY, W - 20, 54)
  g.strokeStyle = '#d3dce3'
  g.lineWidth = 1
  g.strokeRect(10, legY, W - 20, 54)

  const cols = 4
  const cellW = (W - 32) / cols
  const shown = lineEntries.slice(0, 8)
  for (let i = 0; i < shown.length; i++) {
    const [id, hex] = shown[i]
    const col = i % cols
    const row = Math.floor(i / cols)
    const lx = 18 + col * cellW
    const ly = legY + 14 + row * 24
    roundRect(g, lx, ly - 5, 18, 10, 3)
    g.fillStyle = hex
    g.fill()
    g.fillStyle = '#252f38'
    g.textAlign = 'left'
    g.font = `600 11px ${CJK}`
    fillTextFit(g, `${id}号线`, lx + 23, ly + 1, cellW - 26)
  }

  g.restore()
}
