export const SKY_STYLES = ['clouds', 'cbd', 'apartments', 'trees'] as const
export type SkyStyle = typeof SKY_STYLES[number]

export function normalizeSkyStyle(value: unknown): SkyStyle {
  return SKY_STYLES.find(style => style === value) ?? 'clouds'
}
