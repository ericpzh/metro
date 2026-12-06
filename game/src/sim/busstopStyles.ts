import { busstopStyleFor, type CityStyle } from './cityStyles.ts'

export type BusstopCanopyKind =
  | 'guangzhou-flat'
  | 'shenzhen-vault'
  | 'shanghai-pitched'
  | 'beijing-cornice'
  | 'chengdu-wrap'
  | 'chongqing-portal'
  | 'wuhan-bevel'
  | 'nanjing-glass-arch'
  | 'tianjin-fascia'
  | 'hangzhou-ribbon'
  | 'xian-tang'
  | 'zhengzhou-monolith'

export type BusstopRouteLayout =
  | 'guangzhou'
  | 'shenzhen'
  | 'shanghai'
  | 'beijing'
  | 'chengdu'
  | 'chongqing'
  | 'wuhan'
  | 'nanjing'
  | 'tianjin'
  | 'hangzhou'
  | 'xian'
  | 'zhengzhou'

export interface BusstopRouteBoardSpec {
  layout: BusstopRouteLayout
  bg: `#${string}`
  headerBg: `#${string}`
  headerInk: `#${string}`
  subInk: `#${string}`
  accentBg: `#${string}`
  badgeBg: `#${string}`
  badgeInk: `#${string}`
  rowBg: `#${string}`
  lineInk: `#${string}`
  footerBg: `#${string}`
  footerInk: `#${string}`
  routes: readonly [string, string, string, string, string, string]
}

export interface BusstopStyleSpec {
  id: CityStyle
  canopyKind: BusstopCanopyKind
  frameHex: `#${string}`
  roofHex: `#${string}`
  soffitHex: `#${string}`
  accentHex: `#${string}`
  secondaryHex: `#${string}`
  lightboxFrameHex: `#${string}`
  benchSeatHex: `#${string}`
  benchLegHex: `#${string}`
  plinthHex: `#${string}`
  glassRoofHex?: `#${string}`
  glassRoofOpacity?: number
  benchWidthScale: number
  routeBoard: BusstopRouteBoardSpec
}

/**
 * Photo-verified 12-city bus stop shelter (公交候车亭) architectural palette and
 * route-board specification. Reference photos live in `.preview/city-busstop-refs/`.
 */
export const CITY_BUSSTOP_STYLES: Readonly<Record<CityStyle, BusstopStyleSpec>> = {
  guangzhou: {
    id: 'guangzhou',
    canopyKind: 'guangzhou-flat',
    frameHex: '#18574d',
    roofHex: '#18574d',
    soffitHex: '#d8d9c5',
    accentHex: '#f0a128',
    secondaryHex: '#216549',
    lightboxFrameHex: '#18574d',
    benchSeatHex: '#b7bdc4',
    benchLegHex: '#18574d',
    plinthHex: '#3c434c',
    benchWidthScale: 0.8,
    routeBoard: {
      layout: 'guangzhou',
      bg: '#9bd058',
      headerBg: '#f4f3e9',
      headerInk: '#173f35',
      subInk: '#173f35',
      accentBg: '#216549',
      badgeBg: '#216549',
      badgeInk: '#ffffff',
      rowBg: '#9bd058',
      lineInk: '#397f42',
      footerBg: '#173f35',
      footerInk: '#ffffff',
      routes: ['24', '79', '288', '303', '309', '964'],
    },
  },
  shenzhen: {
    id: 'shenzhen',
    canopyKind: 'shenzhen-vault',
    frameHex: '#1a5c53',
    roofHex: '#1e665c',
    soffitHex: '#dce2e7',
    accentHex: '#196bc2',
    secondaryHex: '#e6edf4',
    lightboxFrameHex: '#1a5c53',
    benchSeatHex: '#c2c8ce',
    benchLegHex: '#1a5c53',
    plinthHex: '#2f3840',
    benchWidthScale: 0.8,
    routeBoard: {
      layout: 'shenzhen',
      bg: '#eef4fa',
      headerBg: '#196bc2',
      headerInk: '#ffffff',
      subInk: '#d8ebff',
      accentBg: '#2f8ae0',
      badgeBg: '#196bc2',
      badgeInk: '#ffffff',
      rowBg: '#ffffff',
      lineInk: '#2f6ea8',
      footerBg: '#154b44',
      footerInk: '#ffffff',
      routes: ['M191', 'E11', '320', '204', '113', 'B618'],
    },
  },
  shanghai: {
    id: 'shanghai',
    canopyKind: 'shanghai-pitched',
    frameHex: '#b9c0c8',
    roofHex: '#2e2c2b',
    soffitHex: '#ced3d7',
    accentHex: '#d62828',
    secondaryHex: '#434140',
    lightboxFrameHex: '#28292b',
    benchSeatHex: '#35373a',
    benchLegHex: '#adb4bc',
    plinthHex: '#2a2c30',
    glassRoofHex: '#5e7075',
    glassRoofOpacity: 0.45,
    benchWidthScale: 0.8,
    routeBoard: {
      layout: 'shanghai',
      bg: '#66b83f',
      headerBg: '#d62828',
      headerInk: '#ffffff',
      subInk: '#ffe6e6',
      accentBg: '#2b2d30',
      badgeBg: '#1f4f2b',
      badgeInk: '#ffffff',
      rowBg: '#78c952',
      lineInk: '#225926',
      footerBg: '#242629',
      footerInk: '#ffffff',
      routes: ['49', '71', '127', '765', '826', '925'],
    },
  },
  beijing: {
    id: 'beijing',
    canopyKind: 'beijing-cornice',
    frameHex: '#8c262a',
    roofHex: '#3d4248',
    soffitHex: '#e2ded4',
    accentHex: '#b52328',
    secondaryHex: '#d0b472',
    lightboxFrameHex: '#8c262a',
    benchSeatHex: '#924f31',
    benchLegHex: '#7d2226',
    plinthHex: '#4a4e54',
    benchWidthScale: 0.82,
    routeBoard: {
      layout: 'beijing',
      bg: '#23262a',
      headerBg: '#b52328',
      headerInk: '#ffffff',
      subInk: '#f7d8d8',
      accentBg: '#d43339',
      badgeBg: '#b52328',
      badgeInk: '#ffffff',
      rowBg: '#f3f4f6',
      lineInk: '#495058',
      footerBg: '#7d1e22',
      footerInk: '#ffffff',
      routes: ['1', '52', '300', '332', '400', '698'],
    },
  },
  chengdu: {
    id: 'chengdu',
    canopyKind: 'chengdu-wrap',
    frameHex: '#cfd5dc',
    roofHex: '#dce1e6',
    soffitHex: '#333840',
    accentHex: '#22b86a',
    secondaryHex: '#f1f5f8',
    lightboxFrameHex: '#363c44',
    benchSeatHex: '#c6ccd3',
    benchLegHex: '#434a54',
    plinthHex: '#3a4048',
    glassRoofHex: '#768a94',
    glassRoofOpacity: 0.38,
    benchWidthScale: 0.82,
    routeBoard: {
      layout: 'chengdu',
      bg: '#f2f5f7',
      headerBg: '#1c8f54',
      headerInk: '#ffffff',
      subInk: '#d6f5e4',
      accentBg: '#2c333b',
      badgeBg: '#1c8f54',
      badgeInk: '#ffffff',
      rowBg: '#ffffff',
      lineInk: '#3d6955',
      footerBg: '#196f43',
      footerInk: '#ffffff',
      routes: ['1', '16', '45', '58', '64', 'K1'],
    },
  },
  chongqing: {
    id: 'chongqing',
    canopyKind: 'chongqing-portal',
    frameHex: '#a8b0b8',
    roofHex: '#b4bcc4',
    soffitHex: '#363d45',
    accentHex: '#cc2828',
    secondaryHex: '#1956b4',
    lightboxFrameHex: '#2f353d',
    benchSeatHex: '#cf6330',
    benchLegHex: '#4c535c',
    plinthHex: '#353b42',
    benchWidthScale: 0.8,
    routeBoard: {
      layout: 'chongqing',
      bg: '#eef2f6',
      headerBg: '#1956b4',
      headerInk: '#ffffff',
      subInk: '#d7e7ff',
      accentBg: '#276cd4',
      badgeBg: '#1956b4',
      badgeInk: '#ffffff',
      rowBg: '#ffffff',
      lineInk: '#375a8c',
      footerBg: '#174896',
      footerInk: '#ffffff',
      routes: ['118', '319', '402', '465', '808', '871'],
    },
  },
  wuhan: {
    id: 'wuhan',
    canopyKind: 'wuhan-bevel',
    frameHex: '#353d47',
    roofHex: '#2d343e',
    soffitHex: '#ebf0f5',
    accentHex: '#1d7fd1',
    secondaryHex: '#c4cbd2',
    lightboxFrameHex: '#b8c0c8',
    benchSeatHex: '#4c6378',
    benchLegHex: '#323942',
    plinthHex: '#282d34',
    benchWidthScale: 0.92,
    routeBoard: {
      layout: 'wuhan',
      bg: '#f5f6f8',
      headerBg: '#176eb8',
      headerInk: '#ffffff',
      subInk: '#d9ecff',
      accentBg: '#c82c2c',
      badgeBg: '#c82c2c',
      badgeInk: '#ffffff',
      rowBg: '#ffffff',
      lineInk: '#3b5368',
      footerBg: '#293542',
      footerInk: '#ffffff',
      routes: ['1', '402', '521', '532', '705', '807'],
    },
  },
  nanjing: {
    id: 'nanjing',
    canopyKind: 'nanjing-glass-arch',
    frameHex: '#4a433c',
    roofHex: '#b8c0c7',
    soffitHex: '#d2d8de',
    accentHex: '#1e64b8',
    secondaryHex: '#c5ccd2',
    lightboxFrameHex: '#b6bec5',
    benchSeatHex: '#6c482e',
    benchLegHex: '#4a433c',
    plinthHex: '#3d3731',
    glassRoofHex: '#3c8d8a',
    glassRoofOpacity: 0.62,
    benchWidthScale: 0.8,
    routeBoard: {
      layout: 'nanjing',
      bg: '#1e64b8',
      headerBg: '#e4e8ec',
      headerInk: '#163f78',
      subInk: '#2f588e',
      accentBg: '#e2b629',
      badgeBg: '#e2b629',
      badgeInk: '#1a2736',
      rowBg: '#2772c9',
      lineInk: '#cfe4ff',
      footerBg: '#144482',
      footerInk: '#ffffff',
      routes: ['1', '16', '25', '33', '34', '100'],
    },
  },
  tianjin: {
    id: 'tianjin',
    canopyKind: 'tianjin-fascia',
    frameHex: '#525b64',
    roofHex: '#464f58',
    soffitHex: '#dce1e6',
    accentHex: '#1d6291',
    secondaryHex: '#d43840',
    lightboxFrameHex: '#485058',
    benchSeatHex: '#9c6438',
    benchLegHex: '#4c545d',
    plinthHex: '#333940',
    benchWidthScale: 0.82,
    routeBoard: {
      layout: 'tianjin',
      bg: '#f2db7b',
      headerBg: '#174a6e',
      headerInk: '#ffffff',
      subInk: '#cfe5f5',
      accentBg: '#cb333b',
      badgeBg: '#174a6e',
      badgeInk: '#ffffff',
      rowBg: '#faf3cf',
      lineInk: '#2e4a5e',
      footerBg: '#143b57',
      footerInk: '#ffffff',
      routes: ['1', '8', '50', '600', '803', '901'],
    },
  },
  hangzhou: {
    id: 'hangzhou',
    canopyKind: 'hangzhou-ribbon',
    frameHex: '#3e4440',
    roofHex: '#3e4440',
    soffitHex: '#dbd9d0',
    accentHex: '#2d7a64',
    secondaryHex: '#ad9d7c',
    lightboxFrameHex: '#383d3a',
    benchSeatHex: '#555a56',
    benchLegHex: '#3c413e',
    plinthHex: '#2d322f',
    glassRoofHex: '#63827b',
    glassRoofOpacity: 0.50,
    benchWidthScale: 0.78,
    routeBoard: {
      layout: 'hangzhou',
      bg: '#e5efe9',
      headerBg: '#2062a8',
      headerInk: '#ffffff',
      subInk: '#d5e9ff',
      accentBg: '#e28732',
      badgeBg: '#3f9d76',
      badgeInk: '#ffffff',
      rowBg: '#ffffff',
      lineInk: '#2c6b53',
      footerBg: '#2a2f2c',
      footerInk: '#ffffff',
      routes: ['1', '7', '30', '54', '186', '294'],
    },
  },
  xian: {
    id: 'xian',
    canopyKind: 'xian-tang',
    frameHex: '#a6262b',
    roofHex: '#2f343b',
    soffitHex: '#248c77',
    accentHex: '#dbb056',
    secondaryHex: '#c6cbd0',
    lightboxFrameHex: '#32373d',
    benchSeatHex: '#8a5228',
    benchLegHex: '#2e3339',
    plinthHex: '#3f444a',
    benchWidthScale: 0.8,
    routeBoard: {
      layout: 'xian',
      bg: '#f2f3f5',
      headerBg: '#1d568f',
      headerInk: '#ffffff',
      subInk: '#d4e6fa',
      accentBg: '#9c2428',
      badgeBg: '#b0242a',
      badgeInk: '#ffffff',
      rowBg: '#ffffff',
      lineInk: '#3d4c5c',
      footerBg: '#9c2428',
      footerInk: '#ffffff',
      routes: ['2', '8', '29', '210', '323', '603'],
    },
  },
  zhengzhou: {
    id: 'zhengzhou',
    canopyKind: 'zhengzhou-monolith',
    frameHex: '#384549',
    roofHex: '#a4acb2',
    soffitHex: '#d9dfe3',
    accentHex: '#1d9464',
    secondaryHex: '#eb7c1c',
    lightboxFrameHex: '#384549',
    benchSeatHex: '#e39d24',
    benchLegHex: '#384549',
    plinthHex: '#2e383b',
    benchWidthScale: 0.84,
    routeBoard: {
      layout: 'zhengzhou',
      bg: '#f3f5f6',
      headerBg: '#1d8c70',
      headerInk: '#ffffff',
      subInk: '#d3f5eb',
      accentBg: '#eb7c1c',
      badgeBg: '#1d8c70',
      badgeInk: '#ffffff',
      rowBg: '#ffffff',
      lineInk: '#375852',
      footerBg: '#323f43',
      footerInk: '#ffffff',
      routes: ['2', '28', '60', '82', '985', 'B1'],
    },
  },
}

export function busstopStyleSpec(city?: CityStyle): BusstopStyleSpec {
  return CITY_BUSSTOP_STYLES[busstopStyleFor(city)]
}
