import { t } from '../../../sim/i18n.ts'
import type { ModuleAlign } from '../../../sim/moduleAlign.ts'
import { useLanguage } from '../../i18n.ts'
import { Block } from './Block.tsx'

/**
 * Tile alignment toggle (`居中` / `靠边`, Center / Edge) for placeable models.
 * Drawn as a square tile outline with a solid bar either centered in the cell
 * or flush against the tile edge.
 */
export function AlignTile({ align, onToggle }: { align: ModuleAlign; onToggle: () => void }): React.ReactElement {
  useLanguage()
  return (
    <Block
      tile="__align"
      label={t(align === 'edge' ? 'align_edge' : 'align_center')}
      art={<AlignArt align={align} />}
      onClick={onToggle}
    />
  )
}

function AlignArt({ align }: { align: ModuleAlign }): React.ReactElement {
  const barY = align === 'edge' ? 19.5 : 13
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="4" y="4" width="24" height="24" rx="2.5" opacity="0.48" />
      <rect x="7" y={barY} width="18" height="6" rx="1.4" fill="currentColor" stroke="none" />
    </svg>
  )
}
