export const ELECTRICAL_CABINET_VARIANTS = ['switchgear', 'regulated', 'automation', 'distribution'] as const
export type ElectricalCabinetVariant = typeof ELECTRICAL_CABINET_VARIANTS[number]

export function electricalCabinetVariant(value?: string): ElectricalCabinetVariant {
  return value === 'regulated' || value === 'automation' || value === 'distribution' ? value : 'switchgear'
}

export function electricalCabinetPaletteId(variant?: string): string {
  const style = electricalCabinetVariant(variant)
  return style === 'switchgear' ? 'electrical-cabinet' : `electrical-cabinet-${style}`
}
