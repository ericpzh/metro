import { msg } from './i18n.ts'

/**
 * Urban street tree & shrub variants baked offline from `@dgreenheck/ez-tree` (MIT).
 * `'ash'` is the original street ash (palette id `'tree'`) so existing saves and demos
 * resolve identically without migration.
 */
export type TreeVariant = keyof typeof TREE_SPECS

export type TreeLeafKind = 'ash' | 'oak' | 'aspen' | 'pine' | 'blossom' | 'maple'

export const TREE_SPECS = {
  ash: {
    label: msg('tree_ash'),
    height: 4.5,
    leaf: 'ash' as TreeLeafKind,
    leafTint: 0xb7cf99,
    barkColor: 0x726454,
  },
  'ash-tall': {
    label: msg('tree_ash_tall'),
    height: 6.0,
    leaf: 'ash' as TreeLeafKind,
    leafTint: 0xaec98e,
    barkColor: 0x6d5f50,
  },
  oak: {
    label: msg('tree_oak'),
    height: 5.2,
    leaf: 'oak' as TreeLeafKind,
    leafTint: 0xb5c994,
    barkColor: 0x5e5043,
  },
  camphor: {
    label: msg('tree_camphor'),
    height: 4.2,
    leaf: 'oak' as TreeLeafKind,
    leafTint: 0x94b87d,
    barkColor: 0x5a5146,
  },
  aspen: {
    label: msg('tree_aspen'),
    height: 5.4,
    leaf: 'aspen' as TreeLeafKind,
    leafTint: 0xffea88,
    barkColor: 0xc8c2b4,
  },
  pine: {
    label: msg('tree_pine'),
    height: 5.5,
    leaf: 'pine' as TreeLeafKind,
    leafTint: 0xa4bd8c,
    barkColor: 0x6b4e3d,
  },
  blossom: {
    label: msg('tree_blossom'),
    height: 4.3,
    leaf: 'blossom' as TreeLeafKind,
    leafTint: 0xffffff,
    barkColor: 0x5c4943,
  },
  maple: {
    label: msg('tree_maple'),
    height: 4.8,
    leaf: 'maple' as TreeLeafKind,
    leafTint: 0xffffff,
    barkColor: 0x5b4b43,
  },
  bush: {
    label: msg('tree_bush'),
    height: 1.8,
    leaf: 'ash' as TreeLeafKind,
    leafTint: 0xaac989,
    barkColor: 0x685a4b,
  },
} as const

export const TREE_VARIANTS = Object.keys(TREE_SPECS) as TreeVariant[]

/** Unspecified or unknown variants resolve to the original street ash. */
export function treeVariant(value?: string): TreeVariant {
  return value && Object.hasOwn(TREE_SPECS, value) ? (value as TreeVariant) : 'ash'
}

export function treeSpec(value?: string) {
  return TREE_SPECS[treeVariant(value)]
}

/** Palette id for one tree variant: `'ash'` retains the legacy `'tree'` id. */
export function treePaletteId(variant?: string): string {
  const v = treeVariant(variant)
  return v === 'ash' ? 'tree' : `tree-${v}`
}
