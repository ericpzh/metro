import { normalizeCityStyle, type CityStyle } from '../sim/cityStyles.ts'
import type { StaffRole } from '../sim/stationStaff.ts'

export const STAFF_CUTS = { shirt: 0, vest: 1, blazer: 2, doubleBreasted: 3, apron: 4, stripedApron: 5, highVisibility: 6, twoTone: 7 } as const
export const STAFF_MARKS = {
  none: 0, tie: 1, scarf: 2, epaulettes: 3, badge: 4, armband: 5, cuffBands: 6,
  harness: 7, reflective: 8, collarAndCuffs: 9, chestStripe: 10, piping: 11, lanyard: 12, gloves: 13,
  stripedTie: 14, sleeveBadge: 15,
} as const
export const STAFF_HATS = { none: 0, peaked: 1, cap: 2, hardHat: 3, visor: 4 } as const

export interface StaffUniform {
  readonly shirt: number
  readonly trousers: number
  readonly accent: number
  readonly trim?: number
  readonly cut?: keyof typeof STAFF_CUTS
  readonly mark?: keyof typeof STAFF_MARKS
  readonly extra?: keyof typeof STAFF_MARKS
  readonly hat?: readonly [keyof Omit<typeof STAFF_HATS, 'none'>, number]
}

// One representative outfit per role, using the operator and local retail photos
// in .preview/city-uniform-refs. Colours are adapted to the game's illustration lighting.
const uniforms: Readonly<Record<CityStyle, Readonly<Record<StaffRole, StaffUniform>>>> = {
  guangzhou: {
    security: { shirt: 0xd5e1eb, trousers: 0x242e40, accent: 0x233447, mark: 'epaulettes', extra: 'badge', hat: ['peaked', 0x263145] },
    ticketing: { shirt: 0xe6c78d, trousers: 0x29344a, accent: 0xa7263a, mark: 'scarf' },
    driver: { shirt: 0xcbb590, trousers: 0x222d45, accent: 0x242634, mark: 'tie', extra: 'epaulettes', hat: ['peaked', 0x25324a] },
    store: { shirt: 0xe1e8df, trousers: 0x2c3440, accent: 0x28644b, trim: 0xc63d37, cut: 'apron', extra: 'chestStripe' },
    office: { shirt: 0xd7bf9d, trousers: 0x30374d, accent: 0x9c2937, mark: 'tie', extra: 'sleeveBadge', hat: ['peaked', 0x242e43] },
    mechanic: { shirt: 0x4b4840, trousers: 0x343945, accent: 0xd9ad47, mark: 'badge', hat: ['hardHat', 0xffc530] },
    cleaner: { shirt: 0x657584, trousers: 0x555d69, accent: 0xec904e, mark: 'harness' },
  },
  shenzhen: {
    security: { shirt: 0x202d49, trousers: 0x202638, accent: 0x3c9b60, trim: 0xd0d8e4, mark: 'armband', extra: 'badge', hat: ['cap', 0x1e2a43] },
    ticketing: { shirt: 0xbbd6ec, trousers: 0x233650, accent: 0x3267a4, trim: 0x2d4265, cut: 'vest', extra: 'tie' },
    driver: { shirt: 0x98c2e6, trousers: 0x293d59, accent: 0x294873, mark: 'tie', extra: 'epaulettes', hat: ['peaked', 0x243956] },
    store: { shirt: 0xea592c, trousers: 0x323333, accent: 0x473e39, trim: 0xf1e4b1, cut: 'apron', extra: 'badge', hat: ['visor', 0x353335] },
    office: { shirt: 0xf1f4fa, trousers: 0x293952, accent: 0x263e64, trim: 0x5281ac, cut: 'vest', extra: 'tie' },
    mechanic: { shirt: 0x243e43, trousers: 0x26383d, accent: 0x559b77, mark: 'collarAndCuffs', hat: ['cap', 0x253741] },
    cleaner: { shirt: 0x2197b1, trousers: 0x293c51, accent: 0x326c82, mark: 'collarAndCuffs', hat: ['visor', 0xb92e42] },
  },
  shanghai: {
    security: { shirt: 0x232f45, trousers: 0x222b3d, accent: 0x7c8a9f, trim: 0xd0d7de, cut: 'blazer', extra: 'badge', hat: ['peaked', 0x202a3e] },
    ticketing: { shirt: 0xe9b6bc, trousers: 0x3c404d, accent: 0xaa596c, trim: 0x713649, mark: 'collarAndCuffs', extra: 'scarf' },
    driver: { shirt: 0x762e43, trousers: 0x31273a, accent: 0xc9d1ba, trim: 0xf0e5a3, mark: 'harness', extra: 'reflective' },
    store: { shirt: 0x489abc, trousers: 0x29394c, accent: 0x283f4b, trim: 0x68c885, cut: 'apron', extra: 'collarAndCuffs' },
    office: { shirt: 0xf0efeb, trousers: 0x363b50, accent: 0x384a6a, trim: 0x9c4050, mark: 'epaulettes', extra: 'badge' },
    mechanic: { shirt: 0x527ca4, trousers: 0x47688a, accent: 0xb1c5d0, trim: 0x39668f, mark: 'reflective', extra: 'piping', hat: ['hardHat', 0xf1ca4f] },
    cleaner: { shirt: 0x2458ad, trousers: 0x284887, accent: 0x9dafe0, trim: 0x2c363f, mark: 'badge', extra: 'chestStripe' },
  },
  beijing: {
    security: { shirt: 0x242a36, trousers: 0x232935, accent: 0x4c586b, trim: 0xc6cbd1, cut: 'vest', extra: 'badge', hat: ['cap', 0x232a37] },
    ticketing: { shirt: 0x303d70, trousers: 0x212e55, accent: 0xbf9d59, trim: 0x26325d, cut: 'blazer', mark: 'cuffBands', extra: 'badge', hat: ['peaked', 0x29375c] },
    driver: { shirt: 0x202e55, trousers: 0x1c2749, accent: 0xc9a25e, trim: 0x324469, cut: 'doubleBreasted', mark: 'epaulettes', hat: ['peaked', 0x1d2a4b] },
    store: { shirt: 0xe0ebf8, trousers: 0x29394c, accent: 0x253757, trim: 0x4390bb, cut: 'stripedApron' },
    office: { shirt: 0xe6ecf6, trousers: 0x293451, accent: 0x303c61, trim: 0xc7a873, cut: 'vest', extra: 'badge' },
    mechanic: { shirt: 0x233251, trousers: 0x22304d, accent: 0xca3a44, trim: 0x42617c, mark: 'harness', extra: 'piping', hat: ['cap', 0x263853] },
    cleaner: { shirt: 0x354157, trousers: 0x263648, accent: 0xd4ad4a, trim: 0xe5c565, cut: 'twoTone', extra: 'reflective' },
  },
  chengdu: {
    security: { shirt: 0xe6e9e9, trousers: 0x272b36, accent: 0x262e38, trim: 0x28446c, cut: 'vest', extra: 'badge', hat: ['cap', 0x252d39] },
    ticketing: { shirt: 0xf0f2f0, trousers: 0x283a58, accent: 0x2553a2, trim: 0x577da9, cut: 'vest', extra: 'scarf' },
    driver: { shirt: 0xe5eff3, trousers: 0x2b3651, accent: 0x252e44, trim: 0x344e80, mark: 'tie', extra: 'epaulettes', hat: ['peaked', 0x293654] },
    store: { shirt: 0xbd252e, trousers: 0x2e2933, accent: 0xe6343c, trim: 0xf6e4d8, cut: 'apron', extra: 'badge' },
    office: { shirt: 0xf1f1ea, trousers: 0x263448, accent: 0x334d70, mark: 'badge' },
    mechanic: { shirt: 0x2d50ab, trousers: 0x285197, accent: 0xcdd9d4, trim: 0x4566a9, mark: 'reflective', extra: 'piping', hat: ['hardHat', 0x1663bd] },
    cleaner: { shirt: 0x228aba, trousers: 0x2976a3, accent: 0xd74a4a, trim: 0xc23247, mark: 'collarAndCuffs', extra: 'armband' },
  },
  chongqing: {
    security: { shirt: 0x262e3a, trousers: 0x222833, accent: 0xcf343c, trim: 0x506077, cut: 'blazer', mark: 'armband', hat: ['peaked', 0x222a36] },
    ticketing: { shirt: 0x2b344e, trousers: 0x272e42, accent: 0xb73843, trim: 0x9c3546, cut: 'blazer', mark: 'lanyard', extra: 'piping' },
    driver: { shirt: 0xf0efed, trousers: 0x2c3c4b, accent: 0x27574f, trim: 0xab8f51, mark: 'epaulettes', extra: 'badge' },
    store: { shirt: 0x383738, trousers: 0x303338, accent: 0x2b4d82, trim: 0x89b2c9, cut: 'apron', extra: 'badge' },
    office: { shirt: 0xf0f4f3, trousers: 0x2a3641, accent: 0x335f50, trim: 0x687b80, mark: 'epaulettes', extra: 'badge' },
    mechanic: { shirt: 0x4b8190, trousers: 0x375962, accent: 0xd6dfde, trim: 0xbed8ce, mark: 'piping', extra: 'badge', hat: ['hardHat', 0x2979b8] },
    cleaner: { shirt: 0x414842, trousers: 0x383e42, accent: 0x8d9988, trim: 0x697468, cut: 'twoTone', extra: 'cuffBands' },
  },
  wuhan: {
    security: { shirt: 0x222424, trousers: 0x232a2d, accent: 0xcf3546, trim: 0xc2bca9, mark: 'armband', extra: 'badge', hat: ['cap', 0x242728] },
    ticketing: { shirt: 0x176db8, trousers: 0x1c5e9d, accent: 0xe7c459, trim: 0x4278a1, cut: 'blazer', mark: 'scarf' },
    driver: { shirt: 0x6e2946, trousers: 0x3c283b, accent: 0xd5ab76, trim: 0x903758, cut: 'doubleBreasted', mark: 'tie', hat: ['peaked', 0x502b46] },
    store: { shirt: 0x575054, trousers: 0x292a31, accent: 0x2c2b33, trim: 0xde7058, cut: 'apron', extra: 'badge', hat: ['cap', 0x2a2b31] },
    office: { shirt: 0x226fbb, trousers: 0x235892, accent: 0xbbd7e8, trim: 0xddb84c, cut: 'blazer', mark: 'tie', extra: 'badge' },
    mechanic: { shirt: 0x245b88, trousers: 0x263d59, accent: 0xea792e, trim: 0xf3cf7b, mark: 'harness', extra: 'reflective', hat: ['hardHat', 0xf0eee4] },
    cleaner: { shirt: 0x91b6d9, trousers: 0x354962, accent: 0x597b9f, mark: 'collarAndCuffs' },
  },
  nanjing: {
    security: { shirt: 0xf0f2ed, trousers: 0x27334d, accent: 0x2e4e7b, trim: 0x8faed0, mark: 'stripedTie', extra: 'epaulettes' },
    ticketing: { shirt: 0x263452, trousers: 0x242d45, accent: 0xc34557, trim: 0x66789a, cut: 'blazer', mark: 'scarf', hat: ['peaked', 0x2a3856] },
    driver: { shirt: 0xeaeff6, trousers: 0x2e3b53, accent: 0x3c5275, trim: 0x8293a6, mark: 'epaulettes', extra: 'piping' },
    store: { shirt: 0xe3effb, trousers: 0x314357, accent: 0x264363, trim: 0x4a97c4, cut: 'stripedApron', hat: ['cap', 0x263d55] },
    office: { shirt: 0xf5f1eb, trousers: 0x283753, accent: 0x3c4d6d, trim: 0xae467b, mark: 'epaulettes', extra: 'badge' },
    mechanic: { shirt: 0x2454a1, trousers: 0x214a8a, accent: 0x647a9a, mark: 'piping', hat: ['hardHat', 0xeed262] },
    cleaner: { shirt: 0xc6c4b4, trousers: 0x5b605b, accent: 0x929288, mark: 'collarAndCuffs', hat: ['cap', 0xc5c4b6] },
  },
  tianjin: {
    security: { shirt: 0x273449, trousers: 0x25303e, accent: 0xbfd94c, trim: 0xeafdad, cut: 'highVisibility', mark: 'reflective', hat: ['peaked', 0x253249] },
    ticketing: { shirt: 0x25395f, trousers: 0x233351, accent: 0xc3a064, trim: 0x425c86, cut: 'doubleBreasted', mark: 'scarf', hat: ['peaked', 0x253656] },
    driver: { shirt: 0xa9c9df, trousers: 0x293e58, accent: 0x3d587e, trim: 0xb38f53, mark: 'epaulettes', extra: 'armband' },
    store: { shirt: 0xc73432, trousers: 0x2e2930, accent: 0x313039, trim: 0xf2e7ca, cut: 'apron', extra: 'badge', hat: ['visor', 0xc32d35] },
    office: { shirt: 0x2870a1, trousers: 0x263b57, accent: 0xc2a267, trim: 0x528fb7, cut: 'blazer', mark: 'scarf' },
    mechanic: { shirt: 0x40588c, trousers: 0x2d4474, accent: 0x9aabc0, trim: 0x596d9d, cut: 'twoTone', extra: 'piping', hat: ['cap', 0x283a69] },
    cleaner: { shirt: 0x3163aa, trousers: 0x2b477c, accent: 0xe77f44, mark: 'armband', extra: 'cuffBands' },
  },
  hangzhou: {
    security: { shirt: 0x222b31, trousers: 0x222a32, accent: 0x68727a, trim: 0xcdd3c9, mark: 'epaulettes', extra: 'badge', hat: ['peaked', 0x20292f] },
    ticketing: { shirt: 0xebf0f2, trousers: 0x254780, accent: 0x29599b, trim: 0xd4555a, cut: 'vest', extra: 'scarf', hat: ['peaked', 0x294d83] },
    driver: { shirt: 0x257784, trousers: 0x2b5e71, accent: 0xca4544, trim: 0xd1bb8a, cut: 'doubleBreasted', mark: 'tie', hat: ['peaked', 0x2d7180] },
    store: { shirt: 0xe0eafb, trousers: 0x263249, accent: 0x223251, trim: 0x367ea8, cut: 'stripedApron', hat: ['cap', 0x263554] },
    office: { shirt: 0x305c92, trousers: 0x283d61, accent: 0xac4657, trim: 0x5c82ae, cut: 'blazer', mark: 'tie' },
    mechanic: { shirt: 0xd63f2d, trousers: 0xc23b29, accent: 0xe8dbb3, trim: 0x912e23, mark: 'reflective', extra: 'piping', hat: ['cap', 0xcb3e2f] },
    cleaner: { shirt: 0x263952, trousers: 0x27394e, accent: 0xd4dd4b, trim: 0xf3f1c0, cut: 'highVisibility', mark: 'reflective' },
  },
  xian: {
    security: { shirt: 0x1a8eb2, trousers: 0x2a475d, accent: 0x204c70, trim: 0xd3dce2, cut: 'blazer', extra: 'badge', hat: ['peaked', 0x223650] },
    ticketing: { shirt: 0xf0c6d2, trousers: 0x31374b, accent: 0x695778, trim: 0x974b7d, mark: 'scarf', extra: 'badge' },
    driver: { shirt: 0x263250, trousers: 0x25324b, accent: 0xc0a074, trim: 0x536383, cut: 'doubleBreasted', mark: 'stripedTie', hat: ['peaked', 0x212e4a] },
    store: { shirt: 0xf2e3af, trousers: 0x33404d, accent: 0x4b807c, trim: 0xdeb358, cut: 'apron', extra: 'badge' },
    office: { shirt: 0xa0bed8, trousers: 0x394b66, accent: 0x647e9a, mark: 'collarAndCuffs' },
    mechanic: { shirt: 0x243f9c, trousers: 0x263d87, accent: 0x7295d1, trim: 0x182e64, mark: 'badge', extra: 'piping', hat: ['cap', 0x223e94] },
    cleaner: { shirt: 0x27856d, trousers: 0x277761, accent: 0x4fab8f, trim: 0x21705f, mark: 'collarAndCuffs', extra: 'badge' },
  },
  zhengzhou: {
    security: { shirt: 0x232831, trousers: 0x272d38, accent: 0x9c413f, trim: 0x7e9bbe, cut: 'blazer', mark: 'armband', extra: 'lanyard', hat: ['peaked', 0x232938] },
    ticketing: { shirt: 0x263859, trousers: 0x243450, accent: 0x73b4dd, trim: 0xc5a86d, cut: 'doubleBreasted', mark: 'piping', extra: 'scarf', hat: ['peaked', 0x283c63] },
    driver: { shirt: 0xe2edf2, trousers: 0x293a5d, accent: 0x326ba7, trim: 0xe1b65e, mark: 'epaulettes', extra: 'stripedTie' },
    store: { shirt: 0xd3403d, trousers: 0x35364a, accent: 0x395f9b, trim: 0xede4de, cut: 'apron', extra: 'badge' },
    office: { shirt: 0x273852, trousers: 0x21324b, accent: 0x74b5e1, trim: 0xd9ba70, cut: 'blazer', mark: 'epaulettes', extra: 'cuffBands' },
    mechanic: { shirt: 0x526b90, trousers: 0x3e526d, accent: 0xe77542, trim: 0xc0cad1, mark: 'harness', extra: 'reflective', hat: ['cap', 0x2b3d5e] },
    cleaner: { shirt: 0x919d9f, trousers: 0x677980, accent: 0xc63d43, trim: 0x657a87, mark: 'gloves', extra: 'collarAndCuffs' },
  },
}

export function staffUniformFor(city: unknown, role: StaffRole): StaffUniform {
  return uniforms[normalizeCityStyle(city)][role]
}
