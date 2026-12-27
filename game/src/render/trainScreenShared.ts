// Shared types, city presets, live-station route resolution, and canvas drawing
// primitives used by `trainScreenArt.ts` (Guangzhou + registry) and
// `trainScreenCities.ts` (per-city bespoke LCD painters).
//
// Pure 2D canvas drawing (no DOM or Three.js dependencies) so browser canvases
// and Node `@napi-rs/canvas` produce identical deterministic artwork.

import {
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

export const CJK = '"Microsoft YaHei", "Noto Sans SC", "PingFang SC", "SimHei", sans-serif'
export const SANS = '"Arial", "Helvetica Neue", "Microsoft YaHei", sans-serif'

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

export interface StationStop {
  zh: string
  en: string
  code: string
  interchange?: { line: string; colour: string }
}

export interface LineRoutePreset {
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

export interface CityScreenProfile {
  brandZh: string
  brandEn: string
  promoSubtitle: string
  tickerText: string
  hotline?: string
  defaultRoute: LineRoutePreset
  lines?: Readonly<Record<string, LineRoutePreset>>
}

export interface ResolvedScreenContext {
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
}

export type ScreenPainter = (
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: TrainScreenOptions,
) => void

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

export const CITY_SCREEN_PROFILES: Readonly<Record<CityStyle, CityScreenProfile>> = {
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
    brandEn: 'SHENZHEN METRO',
    promoSubtitle: '厚德载运 深铁为民  绿色智慧城市轨道交通',
    tickerText: '请先下后上，文明乘车      大件行李请搭乘垂直电梯',
    defaultRoute: {
      fromZh: '罗湖', fromEn: 'Luohu',
      toZh: '机场东', toEn: 'Airport East',
      stops: [
        { zh: '会展中心', en: 'Convention & Exhibition Ctr', code: '09', interchange: { line: '4', colour: '#da291c' } },
        { zh: '车公庙', en: 'Chegongmiao', code: '10', interchange: { line: '11', colour: '#6a1b4d' } },
        { zh: '世界之窗', en: 'Window of the World', code: '11', interchange: { line: '2', colour: '#d97b29' } },
      ],
    },
  },
  shanghai: {
    brandZh: '上海地铁',
    brandEn: 'Shanghai Metro',
    promoSubtitle: '人民城市人民建  畅行申城轨道交通网络',
    tickerText: '列车运行中请握紧扶手      请勿在车厢内饮食或外放声音',
    hotline: '021-64370000',
    defaultRoute: {
      fromZh: '莘庄', fromEn: 'Xinzhuang',
      toZh: '富锦路', toEn: 'Fujin Road',
      stops: [
        { zh: '徐家汇', en: 'Xujiahui', code: '08', interchange: { line: '9', colour: '#71c5e8' } },
        { zh: '人民广场', en: "People's Square", code: '09', interchange: { line: '2', colour: '#82bf25' } },
        { zh: '汉中路', en: 'Hanzhong Road', code: '10', interchange: { line: '12', colour: '#007b5f' } },
      ],
    },
  },
  beijing: {
    brandZh: '北京地铁',
    brandEn: 'BEIJING SUBWAY',
    promoSubtitle: '安全准点 绿色出行  首都轨道交通服务指南',
    tickerText: '欢迎您搭乘北京地铁列车，祝您旅途愉快！  Welcome to Beijing Subway.',
    defaultRoute: {
      fromZh: '苹果园', fromEn: 'Pingguoyuan',
      toZh: '环球度假区', toEn: 'Universal Resort',
      stops: [
        { zh: '西单', en: 'Xidan', code: '14', interchange: { line: '4', colour: '#008c95' } },
        { zh: '王府井', en: 'Wangfujing', code: '15', interchange: { line: '8', colour: '#009b77' } },
        { zh: '国贸', en: 'Guomao', code: '16', interchange: { line: '10', colour: '#0092bc' } },
      ],
    },
  },
  chengdu: {
    brandZh: '成都地铁',
    brandEn: 'CHENGDU METRO',
    promoSubtitle: '秉持初心 加速成网  幸福蓉城轨道交通',
    tickerText: '巩固国家卫生城市创建成果，建设践行新发展理念的公园城市示范区。',
    defaultRoute: {
      fromZh: '韦家碾', fromEn: 'Weijianian',
      toZh: '科学城', toEn: 'Science City',
      stops: [
        { zh: '骡马市', en: 'Luomashi', code: '07', interchange: { line: '4', colour: '#00a84f' } },
        { zh: '天府广场', en: 'Tianfu Square', code: '08', interchange: { line: '2', colour: '#ef7d00' } },
        { zh: '省体育馆', en: 'Sichuan Gymnasium', code: '09', interchange: { line: '3', colour: '#d81e80' } },
      ],
    },
  },
  chongqing: {
    brandZh: '重庆轨道交通',
    brandEn: 'CHONGQING RAIL TRANSIT',
    promoSubtitle: '山水之城 美丽之地  重庆轨道交通欢迎您',
    tickerText: '请站稳扶好，谨防夹伤      文明乘车，请礼让重点乘客',
    defaultRoute: {
      fromZh: '朝天门', fromEn: 'Chaotianmen',
      toZh: '璧山', toEn: 'Bishan',
      stops: [
        { zh: '小什字', en: 'Xiaoshizi', code: '02', interchange: { line: '6', colour: '#e75480' } },
        { zh: '较场口', en: 'Jiaochangkou', code: '03', interchange: { line: '2', colour: '#007a3d' } },
        { zh: '两路口', en: 'Lianglukou', code: '04', interchange: { line: '3', colour: '#00479d' } },
      ],
    },
  },
  wuhan: {
    brandZh: '武汉地铁',
    brandEn: 'WUHAN METRO',
    promoSubtitle: '地铁让城市更美好  畅通江城轨道交通',
    tickerText: '请勿倚靠车门，先下后上      携带大件行李请搭乘垂直电梯',
    defaultRoute: {
      fromZh: '天河机场', fromEn: 'Tianhe Airport',
      toZh: '佛祖岭', toEn: 'Fozuling',
      stops: [
        { zh: '江汉路', en: 'Jianghan Road', code: '12', interchange: { line: '6', colour: '#008c45' } },
        { zh: '洪山广场', en: 'Hongshan Square', code: '13', interchange: { line: '4', colour: '#82bf25' } },
        { zh: '中南路', en: 'Zhongnan Road', code: '14', interchange: { line: '4', colour: '#82bf25' } },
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
        { zh: '鼓楼', en: 'Gulou', code: '10', interchange: { line: '4', colour: '#7b4ba1' } },
        { zh: '新街口', en: 'Xinjiekou', code: '11', interchange: { line: '2', colour: '#d11f26' } },
        { zh: '张府园', en: 'Zhangfuyuan', code: '12' },
      ],
    },
  },
  tianjin: {
    brandZh: '天津地铁',
    brandEn: 'TIANJIN METRO',
    promoSubtitle: '以人为本 乘客至上  关注细节 服务大众',
    tickerText: '先下后上，文明乘车      携带大件行李请使用垂直电梯',
    defaultRoute: {
      fromZh: '刘园', fromEn: 'Liuyuan',
      toZh: '东沽路', toEn: 'Donggulu',
      stops: [
        { zh: '营口道', en: 'Yingkoudao', code: '11', interchange: { line: '3', colour: '#007bc7' } },
        { zh: '小白楼', en: 'Xiaobailou', code: '12' },
        { zh: '下瓦房', en: 'Xiawafang', code: '13', interchange: { line: '5', colour: '#ef7d00' } },
      ],
    },
  },
  hangzhou: {
    brandZh: '杭州地铁',
    brandEn: 'HANGZHOU METRO',
    promoSubtitle: '精致和谐 智慧出行  杭州地铁欢迎您',
    tickerText: '请勿倚靠车门，先下后上      乘车时请关爱老幼病残孕乘客',
    hotline: '0571-96600',
    defaultRoute: {
      fromZh: '湘湖', fromEn: 'Xianghu',
      toZh: '萧山国际机场', toEn: 'Xiaoshan Int. Airport',
      stops: [
        { zh: '龙翔桥', en: 'Longxiangqiao', code: '09' },
        { zh: '凤起路', en: 'Fengqi Road', code: '10', interchange: { line: '2', colour: '#f37021' } },
        { zh: '武林广场', en: 'Wulin Square', code: '11', interchange: { line: '3', colour: '#f7c600' } },
      ],
    },
  },
  xian: {
    brandZh: '西安地铁',
    brandEn: "XI'AN METRO",
    promoSubtitle: '古都新韵 畅行长安  西安轨道交通为您服务',
    tickerText: '请站稳扶好，文明乘车      携带大件行李请搭乘垂直电梯',
    defaultRoute: {
      fromZh: '草滩', fromEn: 'Caotan',
      toZh: '常宁宫', toEn: 'Changninggong',
      stops: [
        { zh: '北大街', en: 'BEIDAJIE', code: '08', interchange: { line: '1', colour: '#0072bc' } },
        { zh: '钟楼', en: 'ZHONGLOU', code: '09', interchange: { line: '6', colour: '#4e3b8d' } },
        { zh: '永宁门', en: 'YONGNINGMEN', code: '10' },
      ],
    },
  },
  zhengzhou: {
    brandZh: '郑州地铁',
    brandEn: 'ZHENGZHOU METRO',
    promoSubtitle: '中原枢纽 绿色出行  郑州地铁一路相伴',
    tickerText: '请先下后上，谨防夹伤      乘车时请给有需要的乘客让座',
    defaultRoute: {
      fromZh: '河南工业大学', fromEn: 'HAUT',
      toZh: '河南大学新区', toEn: 'Henan Univ. New Campus',
      stops: [
        { zh: '二七广场', en: 'Erqi Square', code: '11', interchange: { line: '3', colour: '#f26522' } },
        { zh: '紫荆山', en: 'Zijingshan', code: '12', interchange: { line: '2', colour: '#f9be00' } },
        { zh: '燕庄', en: 'Yanzhuang', code: '13' },
      ],
    },
  },
}

// ---------------------------------------------------------------------------
// Colour & Canvas Helpers
// ---------------------------------------------------------------------------

export function parseHex(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '')
  const full = clean.length === 3
    ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
    : clean
  const n = Number.parseInt(full.slice(0, 6), 16)
  if (!Number.isFinite(n)) return [232, 158, 71]
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function mixHex(hexA: string, hexB: string, t: number): string {
  const [r1, g1, b1] = parseHex(hexA)
  const [r2, g2, b2] = parseHex(hexB)
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
  const toHex = (v: number) => clamp(v).toString(16).padStart(2, '0')
  return `#${toHex(r1 + (r2 - r1) * t)}${toHex(g1 + (g2 - g1) * t)}${toHex(b1 + (b2 - b1) * t)}`
}

export function hexAlpha(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex)
  return `rgba(${r},${g},${b},${alpha})`
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map(v => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastInk(bgHex: string): string {
  return relativeLuminance(bgHex) > 0.34 ? '#1d1610' : '#ffffff'
}

export function roundRect(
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

export function fillTextFit(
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

export function chineseLineName(lineId: string): {
  verticalChars: string[]
  shortZh: string
  shortEn: string
  badgeNum: string
} {
  const raw = (lineId || '3').trim()
  if (/^guangfo$/i.test(raw) || raw === '广佛') {
    return { verticalChars: ['广', '佛', '线'], shortZh: '广佛线', shortEn: 'GF', badgeNum: 'GF' }
  }
  if (/^apm$/i.test(raw)) {
    return { verticalChars: ['A', 'P', 'M'], shortZh: 'APM线', shortEn: 'APM', badgeNum: 'APM' }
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
      shortZh: `${num}号线`,
      shortEn: `Line ${num}`,
      badgeNum: String(num),
    }
  }
  const clean = raw.slice(0, 3)
  return {
    verticalChars: [...clean],
    shortZh: `${clean}线`,
    shortEn: raw.slice(0, 6),
    badgeNum: raw.slice(0, 3),
  }
}

export function resolveScreenContext(opts: TrainScreenOptions): ResolvedScreenContext {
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

export function drawTunnelPromoFrame(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tintHex = '#0a5d9c',
): void {
  g.save()
  g.beginPath()
  g.rect(x, y, w, h)
  g.clip()

  const vx = x + w * 0.52
  const vy = y + h * 0.44

  const rad = g.createRadialGradient(vx, vy, 6, vx, vy, w * 0.68)
  rad.addColorStop(0, mixHex(tintHex, '#e4fcff', 0.85))
  rad.addColorStop(0.16, mixHex(tintHex, '#4ad8ff', 0.55))
  rad.addColorStop(0.45, tintHex)
  rad.addColorStop(0.8, mixHex(tintHex, '#051c38', 0.72))
  rad.addColorStop(1, '#041428')
  g.fillStyle = rad
  g.fillRect(x, y, w, h)

  g.strokeStyle = 'rgba(160, 232, 255, 0.24)'
  for (let i = 1; i <= 11; i++) {
    const t = (i / 11) ** 1.45
    const rx = 18 + t * w * 0.66
    const ry = 14 + t * h * 0.74
    g.lineWidth = 1 + t * 2.4
    g.beginPath()
    g.ellipse(vx, vy, rx, ry, 0, Math.PI * 0.85, Math.PI * 2.15)
    g.stroke()
  }

  for (let a = -150; a <= 30; a += 12) {
    const ang = (a * Math.PI) / 180
    g.strokeStyle = a % 24 === 0 ? 'rgba(175, 240, 255, 0.32)' : 'rgba(110, 200, 240, 0.15)'
    g.lineWidth = a % 24 === 0 ? 1.8 : 1
    g.beginPath()
    g.moveTo(vx + Math.cos(ang) * 18, vy + Math.sin(ang) * 14)
    g.lineTo(vx + Math.cos(ang) * w * 0.78, vy + Math.sin(ang) * h * 0.92)
    g.stroke()
  }

  g.fillStyle = 'rgba(6, 30, 56, 0.72)'
  g.beginPath()
  g.moveTo(vx - 16, vy + 24)
  g.lineTo(vx + 16, vy + 24)
  g.lineTo(x + w * 0.92, y + h)
  g.lineTo(x + w * 0.08, y + h)
  g.closePath()
  g.fill()

  g.strokeStyle = 'rgba(170, 238, 255, 0.62)'
  g.lineWidth = 2.2
  for (const frac of [0.22, 0.34, 0.66, 0.78]) {
    g.beginPath()
    g.moveTo(vx + (frac - 0.5) * 24, vy + 20)
    g.lineTo(x + w * frac, y + h)
    g.stroke()
  }

  const lamps: readonly [number, number, number][] = [
    [x + w * 0.28, y + h * 0.18, 26],
    [x + w * 0.27, y + h * 0.64, 30],
    [x + w * 0.75, y + h * 0.36, 28],
    [x + w * 0.42, y + h * 0.32, 16],
    [x + w * 0.62, y + h * 0.40, 15],
  ]
  for (const [lx, ly, lr] of lamps) {
    const glow = g.createRadialGradient(lx, ly, 1, lx, ly, lr)
    glow.addColorStop(0, 'rgba(255, 255, 255, 0.95)')
    glow.addColorStop(0.28, 'rgba(180, 245, 255, 0.7)')
    glow.addColorStop(1, 'rgba(40, 180, 240, 0)')
    g.fillStyle = glow
    g.beginPath()
    g.arc(lx, ly, lr, 0, Math.PI * 2)
    g.fill()
  }

  g.restore()
}

/** Subtle LED dot-matrix mesh grid overlay for authentic gangway LED strips. */
export function drawDotMatrixGrid(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  pitch = 6,
): void {
  g.save()
  g.fillStyle = 'rgba(0, 0, 0, 0.38)'
  for (let gx = x; gx < x + w; gx += pitch) {
    g.fillRect(gx, y, 1.4, h)
  }
  for (let gy = y; gy < y + h; gy += pitch) {
    g.fillRect(x, gy, w, 1.4)
  }
  g.restore()
}

/** Draw either a green "this side open" double-door icon or red-slashed "other side" icon. */
export function drawDoorIndicatorIcon(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  mode: 'this' | 'other',
  frameColor = '#1e7e34',
): void {
  const x = cx - w / 2
  const y = cy - h / 2
  if (mode === 'this') {
    roundRect(g, x, y, w, h, 4)
    g.fillStyle = frameColor
    g.fill()
    g.fillStyle = '#edf7ef'
    const leafW = (w - 14) / 2
    g.fillRect(x + 5, y + 6, leafW, h - 12)
    g.fillRect(cx + 2, y + 6, leafW, h - 12)
    // Outward opening arrows
    g.fillStyle = frameColor
    const ay = cy
    g.beginPath()
    g.moveTo(x + 9, ay)
    g.lineTo(x + 17, ay - 6)
    g.lineTo(x + 17, ay + 6)
    g.closePath()
    g.fill()
    g.beginPath()
    g.moveTo(x + w - 9, ay)
    g.lineTo(x + w - 17, ay - 6)
    g.lineTo(x + w - 17, ay + 6)
    g.closePath()
    g.fill()
  } else {
    roundRect(g, x, y, w, h, 4)
    g.fillStyle = '#253494'
    g.fill()
    g.fillStyle = '#e7edf2'
    const leafW = (w - 14) / 2
    g.fillRect(x + 5, y + 6, leafW, h - 18)
    g.fillRect(cx + 2, y + 6, leafW, h - 18)
    const r = Math.min(w, h) * 0.36
    g.strokeStyle = '#ffffff'
    g.lineWidth = 6
    g.beginPath()
    g.arc(cx, cy, r, 0, Math.PI * 2)
    g.stroke()
    g.strokeStyle = '#d92626'
    g.lineWidth = 3.8
    g.beginPath()
    g.arc(cx, cy, r, 0, Math.PI * 2)
    g.stroke()
    g.beginPath()
    g.moveTo(cx - r * 0.7, cy - r * 0.7)
    g.lineTo(cx + r * 0.7, cy + r * 0.7)
    g.stroke()
  }
}

export function drawRightChevron(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  g.strokeStyle = color
  g.lineWidth = Math.max(2, size * 0.28)
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.beginPath()
  g.moveTo(cx - size * 0.45, cy - size * 0.65)
  g.lineTo(cx + size * 0.35, cy)
  g.lineTo(cx - size * 0.45, cy + size * 0.65)
  g.stroke()
}

export function drawInterchangeBadge(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  line: string,
  colour: string,
  style: 'pill' | 'square' | 'circle' = 'pill',
): void {
  const ink = contrastInk(colour)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  if (style === 'circle') {
    g.fillStyle = colour
    g.beginPath()
    g.arc(cx, cy, 13, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = '#ffffff'
    g.lineWidth = 1.6
    g.stroke()
    g.fillStyle = ink
    g.font = `700 13px ${SANS}`
    fillTextFit(g, line, cx, cy + 0.5, 22)
  } else if (style === 'square') {
    roundRect(g, cx - 15, cy - 13, 30, 26, 4)
    g.fillStyle = colour
    g.fill()
    g.fillStyle = ink
    g.font = `700 14px ${SANS}`
    fillTextFit(g, line, cx, cy + 0.5, 26)
  } else {
    roundRect(g, cx - 28, cy - 12, 56, 24, 5)
    g.fillStyle = colour
    g.fill()
    g.fillStyle = ink
    g.font = `700 12.5px ${CJK}`
    fillTextFit(g, `${line}号线`, cx, cy + 0.5, 50)
  }
}
