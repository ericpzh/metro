import { PSD_WALL_OFFSET } from './constants.ts'
import { DOOR_FRAME } from './doors.ts'
import { extinguisherSpec } from './extinguishers.ts'
import { isCompactAcUnit, isWallAcUnit } from './acUnits.ts'
import { GLASS_FRAME, glassModuleSpec, glassStandsOnFloor } from './glassPanels.ts'
import { isHotFoodCounter, shelfEdgeDepth, shelfVariant } from './shelves.ts'
import { rotateLocal } from './track.ts'
import { moduleRot } from './blockAxis.ts'
import { vendingSpec } from './vendingMachines.ts'
import type { Module, ModuleAlign, ModuleSpanAlign } from './types.ts'

export type { ModuleAlign, ModuleSpanAlign } from './types.ts'
export type ToolModuleAlign = 'default' | ModuleAlign
export type ToolModuleSpanAlign = 'default' | ModuleSpanAlign

export interface ModuleAlignSpec {
  defaultAlign: ModuleAlign
  /**
   * Signed local-Y offset (in metres, at rot = 0) from the cell centre (`y = 0.5`)
   * to the piece's edge position.
   *
   * - For `defaultAlign === 'edge'`, the builder already sits at `edgeOffsetY`, so
   *   switching to `'center'` shifts by `-edgeOffsetY`.
   * - For `defaultAlign === 'center'`, the builder sits at its default centre, so
   *   switching to `'edge'` shifts by `+edgeOffsetY`.
   */
  edgeOffsetY: number
}

const EXCLUDED_TYPES: ReadonlySet<string> = new Set([
  'sidewalk',
  'lawn',
  'floor-mark',
  'roof',
  'pillar',
  'road',
  'track',
  'stair',
  'escalator',
  'walkway',
  'lift',
  'psd-end',
  'platform-edge',
  'shop',
  'booth',
  'retail',
  'billboard',
  'calligraphy',
  'mirror',
  'urinal',
])

const EXCLUDED_PALETTE_PREFIXES = [
  'building-',
  'sidewalk',
  'lawn',
  'floor-mark',
  'roof',
  'pillar',
  'stair',
  'billboard',
  'calligraphy',
  'glass-',
  'exit-covered',
  'exit-uncovered',
  'exit-doorway',
]

const EXCLUDED_PALETTE_IDS: ReadonlySet<string> = new Set([
  'road',
  'bridge',
  'track',
  'escalator',
  'walkway',
  'lift',
  'exit',
  'psd-end',
  'psd-end-cover',
  'tree-forest',
  'court-pickleball',
  'court-badminton',
  'mirror',
  'urinal',
  'tvm-recharge-wall',
  'monitor-wall',
  'linemap-wall',
  'sign-wall',
  'sign-bracket',
  'light-rectangular',
  'light-wall',
  'light-spot',
  'tunnel-wall-light',
  'tunnel-cable-rack',
  'tunnel-junction-box',
])

export function normalizeModuleAlign(value: unknown): ModuleAlign | undefined {
  return value === 'center' || value === 'edge' || value === 'front' ? value : undefined
}

export function normalizeModuleSpanAlign(value: unknown): ModuleSpanAlign | undefined {
  return value === 'cell' || value === 'seam' ? value : undefined
}

/**
 * Lateral half-block alignment along a sign's width axis (`格中` / `跨格`, Cell / Seam)
 * so multi-block signs can sit centred on a block boundary instead of a single cell.
 */
export function supportsModuleSpanAlign(modOrPaletteId: string | Pick<Module, 'type' | 'cfg'>): boolean {
  if (typeof modOrPaletteId === 'string') {
    return modOrPaletteId === 'sign-ceiling' || modOrPaletteId === 'sign-wall'
  }
  if (modOrPaletteId.type !== 'sign') return false
  const mount = (modOrPaletteId.cfg as { mount?: unknown } | undefined)?.mount
  return mount !== 'bracket'
}

export function defaultModuleSpanAlign(_modOrPaletteId?: string | Pick<Module, 'type' | 'cfg'>): ModuleSpanAlign {
  return 'cell'
}

export function resolveToolModuleSpanAlign(
  paletteId: string,
  toolSpanAlign: ToolModuleSpanAlign | undefined,
): ModuleSpanAlign {
  if (toolSpanAlign === 'cell' || toolSpanAlign === 'seam') return toolSpanAlign
  return defaultModuleSpanAlign(paletteId)
}

export function effectiveModuleSpanAlign(mod: Pick<Module, 'type' | 'cfg'>): ModuleSpanAlign {
  const saved = normalizeModuleSpanAlign((mod.cfg as { spanAlign?: unknown } | undefined)?.spanAlign)
  return saved ?? defaultModuleSpanAlign(mod)
}

/** Signed local-X shift (metres, at rot = 0) for lateral span alignment. */
export function moduleAlignDeltaX(mod: Pick<Module, 'type' | 'cfg'>): number {
  if (!supportsModuleSpanAlign(mod)) return 0
  const cfg = mod.cfg as { boothId?: unknown; wallFace?: unknown } | undefined
  if (cfg?.boothId || cfg?.wallFace) return 0
  return effectiveModuleSpanAlign(mod) === 'seam' ? 0.5 : 0
}

function benchEdgeShift(variant?: string): number {
  const v = variant ?? ''
  if (v.startsWith('seat') || v.startsWith('perforated')) return 0.085
  if (v.startsWith('wood')) return 0.153
  if (v.startsWith('office')) return 0.242
  return 0.18
}

function alignSpecForPaletteId(id: string): ModuleAlignSpec | null {
  if (!id || EXCLUDED_PALETTE_IDS.has(id)) return null
  for (const prefix of EXCLUDED_PALETTE_PREFIXES) {
    if (id === prefix || id.startsWith(prefix)) return null
  }
  if (id === 'door' || id.startsWith('door-')) return { defaultAlign: 'edge', edgeOffsetY: DOOR_FRAME.postDepth / 2 - 0.5 }
  if (id === 'curtain-wall') return { defaultAlign: 'edge', edgeOffsetY: GLASS_FRAME.depth / 2 - 0.5 }
  if (id === 'noise-barrier' || id === 'noise-barrier-half' || id === 'noise-barrier-railing') {
    return { defaultAlign: 'edge', edgeOffsetY: -PSD_WALL_OFFSET }
  }
  if (id === 'fence' || id.startsWith('fence-')) return { defaultAlign: 'center', edgeOffsetY: -0.44 }
  if (id === 'tvm') return { defaultAlign: 'edge', edgeOffsetY: 0.2 }
  if (id === 'tvm-recharge') return { defaultAlign: 'edge', edgeOffsetY: 0.22 }
  if (id === 'vending') return { defaultAlign: 'edge', edgeOffsetY: 0.5 - vendingSpec(undefined).depth / 2 }
  if (id === 'vending-wide') return { defaultAlign: 'edge', edgeOffsetY: 0.5 - vendingSpec('wide').depth / 2 }
  if (id === 'atm') return { defaultAlign: 'edge', edgeOffsetY: 0.5 - vendingSpec('atm').depth / 2 }
  if (id === 'bin') return { defaultAlign: 'edge', edgeOffsetY: 0.5 - 0.436 / 2 }
  if (id === 'extinguisher') return { defaultAlign: 'edge', edgeOffsetY: 0.5 - extinguisherSpec('standard').depth / 2 }
  if (id === 'extinguisher-compact') return { defaultAlign: 'edge', edgeOffsetY: 0.5 - extinguisherSpec('compact').depth / 2 }
  if (id === 'extinguisher-glass') return { defaultAlign: 'edge', edgeOffsetY: 0.5 - extinguisherSpec('glass').depth / 2 }
  if (id === 'shelf' || id.startsWith('shelf-')) {
    const v = id.startsWith('shelf-') ? shelfVariant(id.slice(6)) : 'dark-tall'
    if (isHotFoodCounter(v)) return { defaultAlign: 'center', edgeOffsetY: 0.1 }
    return { defaultAlign: 'edge', edgeOffsetY: 0.5 - shelfEdgeDepth(v) / 2 }
  }
  if (id === 'sink') return { defaultAlign: 'edge', edgeOffsetY: -0.21 }
  if (id === 'guidepost' || id === 'exit-virtual') return { defaultAlign: 'edge', edgeOffsetY: -0.196 }
  if (id === 'street-lamp') return { defaultAlign: 'edge', edgeOffsetY: -0.3 }
  if (id === 'traffic-light' || id.startsWith('traffic-light-')) return { defaultAlign: 'edge', edgeOffsetY: -0.15 }
  if (id === 'bench' || id.startsWith('bench-')) {
    return { defaultAlign: 'center', edgeOffsetY: benchEdgeShift(id.startsWith('bench-') ? id.slice(6) : undefined) }
  }
  if (id === 'gate' || id === 'gate-new') return { defaultAlign: 'center', edgeOffsetY: 0.25 }
  if (id === 'desk' || id === 'desk-screening') return { defaultAlign: 'center', edgeOffsetY: 0.02 }
  if (id === 'xray-scanner') return { defaultAlign: 'center', edgeOffsetY: 0.05 }
  if (id === 'metal-detector') return { defaultAlign: 'center', edgeOffsetY: 0.25 }
  if (id === 'checkout' || id.startsWith('checkout-')) return { defaultAlign: 'center', edgeOffsetY: 0.07 }
  if (id === 'cubicle-toilet') return { defaultAlign: 'center', edgeOffsetY: 0.1 }
  if (id === 'cubicle') return { defaultAlign: 'center', edgeOffsetY: 0.05 }
  if (id === 'ac-unit') return { defaultAlign: 'center', edgeOffsetY: 0.04 }
  if (id === 'ac-unit-compact') return { defaultAlign: 'center', edgeOffsetY: -0.26 }
  if (id === 'electrical-cabinet' || id.startsWith('electrical-cabinet-')) return { defaultAlign: 'center', edgeOffsetY: 0.06 }
  if (id === 'linemap-stand') return { defaultAlign: 'center', edgeOffsetY: 0.19 }
  if (id === 'busstop' || id.startsWith('busstop-')) return { defaultAlign: 'center', edgeOffsetY: 0.2 }
  if (id === 'court-divider') return { defaultAlign: 'center', edgeOffsetY: 0.09 }
  if (id === 'hanger-roof') return { defaultAlign: 'center', edgeOffsetY: 0.38 }
  if (id === 'hanger-post') return { defaultAlign: 'center', edgeOffsetY: 0.15 }
  if (id === 'vent') return { defaultAlign: 'center', edgeOffsetY: 0.15 }
  if (id === 'light-circular') return { defaultAlign: 'center', edgeOffsetY: 0.25 }
  if (id === 'clock' || id === 'clock-digital' || id === 'clock-countdown') return { defaultAlign: 'center', edgeOffsetY: 0.38 }
  if (id === 'tv' || id === 'tv-double') return { defaultAlign: 'center', edgeOffsetY: 0.38 }
  if (id === 'sign-ceiling') return { defaultAlign: 'center', edgeOffsetY: 0.42 }
  if (id === 'monitor-ceiling') return { defaultAlign: 'center', edgeOffsetY: 0.38 }
  if (id === 'cctv' || id.startsWith('cctv-')) return { defaultAlign: 'center', edgeOffsetY: 0.3 }
  if (id === 'rail-signal') return { defaultAlign: 'center', edgeOffsetY: 0.35 }
  if (id === 'tunnel-floor-conduit') return { defaultAlign: 'center', edgeOffsetY: 0.366 }
  if (id === 'tactile' || id.startsWith('tactile-')) return { defaultAlign: 'center', edgeOffsetY: 0.275 }
  if (id === 'tree' || id.startsWith('tree-')) return { defaultAlign: 'center', edgeOffsetY: 0.35 }
  return null
}

/** Resolve the alignment contract for a placed module record, or null if unsupported. */
export function moduleAlignSpec(modOrPaletteId: string | Pick<Module, 'type' | 'cfg'>): ModuleAlignSpec | null {
  if (typeof modOrPaletteId === 'string') return alignSpecForPaletteId(modOrPaletteId)
  const { type } = modOrPaletteId
  const cfg = (modOrPaletteId.cfg ?? {}) as Record<string, unknown>
  if (EXCLUDED_TYPES.has(type)) return null
  switch (type) {
    case 'door':
      return { defaultAlign: 'edge', edgeOffsetY: DOOR_FRAME.postDepth / 2 - 0.5 }
    case 'glass': {
      const spec = glassModuleSpec(
        cfg.variant as Parameters<typeof glassModuleSpec>[0],
        cfg.curtainHeight as Parameters<typeof glassModuleSpec>[1],
      )
      if (!glassStandsOnFloor(spec)) return null
      return { defaultAlign: 'edge', edgeOffsetY: GLASS_FRAME.depth / 2 - 0.5 }
    }
    case 'fence': {
      const variant = cfg.variant as string | undefined
      if (variant === 'sound-barrier' || variant === 'sound-barrier-half' || variant === 'bridge-railing') {
        return { defaultAlign: 'edge', edgeOffsetY: -PSD_WALL_OFFSET }
      }
      return { defaultAlign: 'center', edgeOffsetY: -0.44 }
    }
    case 'tvm': {
      const variant = cfg.variant as string | undefined
      if (variant === 'recharge-wall') return null
      return { defaultAlign: 'edge', edgeOffsetY: variant === 'recharge' ? 0.22 : 0.2 }
    }
    case 'vending': {
      const spec = vendingSpec(cfg.variant as Parameters<typeof vendingSpec>[0])
      return { defaultAlign: 'edge', edgeOffsetY: 0.5 - spec.depth / 2 }
    }
    case 'bin':
      return { defaultAlign: 'edge', edgeOffsetY: 0.5 - 0.436 / 2 }
    case 'extinguisher': {
      const spec = extinguisherSpec(cfg.variant as string | undefined)
      return { defaultAlign: 'edge', edgeOffsetY: 0.5 - spec.depth / 2 }
    }
    case 'shelf': {
      const v = shelfVariant(cfg.variant as string | undefined)
      if (isHotFoodCounter(v)) return { defaultAlign: 'center', edgeOffsetY: 0.1 }
      return { defaultAlign: 'edge', edgeOffsetY: 0.5 - shelfEdgeDepth(v) / 2 }
    }
    case 'sink':
      return { defaultAlign: 'edge', edgeOffsetY: -0.21 }
    case 'guidepost':
      return { defaultAlign: 'edge', edgeOffsetY: -0.196 }
    case 'exit':
      return cfg.style === 'virtual' ? { defaultAlign: 'edge', edgeOffsetY: -0.196 } : null
    case 'street-lamp':
      return { defaultAlign: 'edge', edgeOffsetY: -0.3 }
    case 'traffic-light':
      return { defaultAlign: 'edge', edgeOffsetY: -0.15 }
    case 'bench':
      return { defaultAlign: 'center', edgeOffsetY: benchEdgeShift(cfg.variant as string | undefined) }
    case 'gate':
      return { defaultAlign: 'center', edgeOffsetY: 0.25 }
    case 'desk':
      return { defaultAlign: 'center', edgeOffsetY: 0.02 }
    case 'xray-scanner':
      return { defaultAlign: 'center', edgeOffsetY: 0.05 }
    case 'metal-detector':
      return { defaultAlign: 'center', edgeOffsetY: 0.25 }
    case 'checkout':
      return { defaultAlign: 'center', edgeOffsetY: 0.07 }
    case 'cubicle':
      return { defaultAlign: 'center', edgeOffsetY: cfg.variant === 'toilet' ? 0.1 : 0.05 }
    case 'ac-unit':
      if (isWallAcUnit(cfg)) return null
      return isCompactAcUnit(cfg)
        ? { defaultAlign: 'center', edgeOffsetY: -0.26 }
        : { defaultAlign: 'center', edgeOffsetY: 0.04 }
    case 'electrical-cabinet':
      return { defaultAlign: 'center', edgeOffsetY: 0.06 }
    case 'linemap':
      return cfg.mount === 'stand' ? { defaultAlign: 'center', edgeOffsetY: 0.19 } : null
    case 'busstop':
      return { defaultAlign: 'center', edgeOffsetY: 0.2 }
    case 'court':
      return cfg.variant === 'divider' ? { defaultAlign: 'center', edgeOffsetY: 0.09 } : null
    case 'building':
      return null
    case 'hanger':
      return { defaultAlign: 'center', edgeOffsetY: cfg.mount === 'post' ? 0.15 : 0.38 }
    case 'vent':
      return { defaultAlign: 'center', edgeOffsetY: 0.15 }
    case 'light':
      return cfg.variant === 'circular' ? { defaultAlign: 'center', edgeOffsetY: 0.25 } : null
    case 'clock':
      return { defaultAlign: 'center', edgeOffsetY: 0.38 }
    case 'tv':
      return { defaultAlign: 'center', edgeOffsetY: 0.38 }
    case 'sign':
      return cfg.mount === 'wall' || cfg.mount === 'bracket' ? null : { defaultAlign: 'center', edgeOffsetY: 0.42 }
    case 'monitor':
      return cfg.mount === 'wall' ? null : { defaultAlign: 'center', edgeOffsetY: 0.38 }
    case 'cctv':
      return { defaultAlign: 'center', edgeOffsetY: 0.3 }
    case 'rail-signal':
      return { defaultAlign: 'center', edgeOffsetY: 0.35 }
    case 'tunnel-fixture':
      return cfg.variant === 'floor-conduit' ? { defaultAlign: 'center', edgeOffsetY: 0.366 } : null
    case 'tactile':
      return { defaultAlign: 'center', edgeOffsetY: 0.275 }
    case 'tree':
      return { defaultAlign: 'center', edgeOffsetY: 0.35 }
    default:
      return null
  }
}

export function supportsModuleAlign(modOrPaletteId: string | Pick<Module, 'type' | 'cfg'>): boolean {
  return moduleAlignSpec(modOrPaletteId) !== null
}

export function defaultModuleAlign(modOrPaletteId: string | Pick<Module, 'type' | 'cfg'>): ModuleAlign {
  return moduleAlignSpec(modOrPaletteId)?.defaultAlign ?? 'center'
}

export function resolveToolModuleAlign(paletteId: string, toolAlign: ToolModuleAlign | undefined): ModuleAlign {
  if (toolAlign === 'center' || toolAlign === 'edge' || toolAlign === 'front') return toolAlign
  return defaultModuleAlign(paletteId)
}

export function nextModuleAlign(current: ModuleAlign): ModuleAlign {
  if (current === 'center') return 'edge'
  if (current === 'edge') return 'front'
  return 'center'
}

export function effectiveModuleAlign(mod: Pick<Module, 'type' | 'cfg'>): ModuleAlign {
  const saved = normalizeModuleAlign((mod.cfg as { align?: unknown } | undefined)?.align)
  return saved ?? defaultModuleAlign(mod)
}

/** Signed local-Y shift from the module's default placement to its requested alignment. */
export function moduleAlignDeltaY(mod: Pick<Module, 'type' | 'cfg'>): number {
  const spec = moduleAlignSpec(mod)
  if (!spec) return 0
  const effective = effectiveModuleAlign(mod)
  if (effective === spec.defaultAlign) return 0
  if (spec.defaultAlign === 'edge') {
    return effective === 'front' ? -2 * spec.edgeOffsetY : -spec.edgeOffsetY
  }
  return effective === 'front' ? -spec.edgeOffsetY : spec.edgeOffsetY
}

/** World-space (dx, dy) shift in document metres from the module's default placement. */
export function moduleAlignWorldOffset(mod: Pick<Module, 'type' | 'rot' | 'axis' | 'cfg'>): [number, number] {
  const dx = moduleAlignDeltaX(mod)
  const dy = moduleAlignDeltaY(mod)
  if (dx === 0 && dy === 0) return [0, 0]
  return rotateLocal(moduleRot(mod), dx, dy)
}
