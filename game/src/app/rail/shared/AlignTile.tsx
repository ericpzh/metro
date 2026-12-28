import { t } from '../../../sim/i18n.ts'
import type { ModuleAlign, ModuleSpanAlign } from '../../../sim/moduleAlign.ts'
import { useLanguage } from '../../i18n.ts'
import { Block } from './Block.tsx'

/**
 * Tile alignment toggle (`靠后` / `居中` / `靠前`, Back / Center / Front) for placeable models.
 * Drawn as a square tile outline with a solid bar flush against the back edge,
 * centered in the cell, or flush against the front edge.
 */
export function AlignTile({ align, onToggle }: { align: ModuleAlign; onToggle: () => void }): React.ReactElement {
  useLanguage()
  const labelKey = align === 'edge' ? 'align_edge' : align === 'front' ? 'align_front' : 'align_center'
  return (
    <Block
      tile="__align"
      label={t(labelKey)}
      art={<AlignArt align={align} />}
      onClick={onToggle}
    />
  )
}

function AlignArt({ align }: { align: ModuleAlign }): React.ReactElement {
  const barY = align === 'edge' ? 19.5 : align === 'front' ? 6.5 : 13
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="4" y="4" width="24" height="24" rx="2.5" opacity="0.48" />
      <rect x="7" y={barY} width="18" height="6" rx="1.4" fill="currentColor" stroke="none" />
    </svg>
  )
}

/**
 * Lateral span alignment toggle (`格中` / `跨格`, Cell / Seam) for wayfinding signs
 * that can span multiple blocks: centered in one block or straddling the seam between two.
 */
export function SpanAlignTile({ spanAlign, onToggle }: { spanAlign: ModuleSpanAlign; onToggle: () => void }): React.ReactElement {
  useLanguage()
  return (
    <Block
      tile="__span_align"
      label={t(spanAlign === 'seam' ? 'span_align_seam' : 'span_align_cell')}
      art={<SpanAlignArt spanAlign={spanAlign} />}
      onClick={onToggle}
    />
  )
}

function SpanAlignArt({ spanAlign }: { spanAlign: ModuleSpanAlign }): React.ReactElement {
  const barX = spanAlign === 'seam' ? 10 : 3.5
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="3" y="6" width="26" height="20" rx="2" opacity="0.48" />
      <line x1="16" y1="6" x2="16" y2="26" opacity="0.48" />
      <rect x={barX} y="13" width="12" height="6" rx="1.4" fill="currentColor" stroke="none" />
    </svg>
  )
}

/**
 * Edge vs block-center toggle (`靠边` / `居中`, Edge / Center) for thin walls and thin wall corners.
 */
export function WallAlignTile({
  align,
  corner = false,
  shortcut,
  onToggle,
}: {
  align: 'edge' | 'center'
  corner?: boolean
  shortcut?: string
  onToggle: () => void
}): React.ReactElement {
  useLanguage()
  return (
    <Block
      tile="__wall_align"
      label={t(align === 'center' ? 'align_center' : 'wall_align_edge')}
      shortcut={shortcut}
      art={<WallAlignArt align={align} corner={corner} />}
      onClick={onToggle}
    />
  )
}

function WallAlignArt({ align, corner }: { align: 'edge' | 'center'; corner: boolean }): React.ReactElement {
  const centered = align === 'center'
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="4" y="4" width="24" height="24" rx="2.5" opacity="0.48" />
      {corner ? (
        <rect x={centered ? 10.5 : 5.5} y={centered ? 10.5 : 5.5} width="11" height="11" rx="1.5" fill="currentColor" stroke="none" />
      ) : (
        <rect x="5.5" y={centered ? 11 : 5.5} width="21" height="10" rx="1.5" fill="currentColor" stroke="none" />
      )}
    </svg>
  )
}
