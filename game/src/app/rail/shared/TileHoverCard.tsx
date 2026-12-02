import { createPortal } from 'react-dom'
import { t, translate } from '../../../sim/i18n.ts'
import { useLanguage } from '../../i18n.ts'
import { placementSurfaceLabel, type TilePlacementInfo } from '../placementInfo.ts'

export interface TileHoverAnchor {
  tileId: string
  info: TilePlacementInfo
  left: number
  top: number
}

/**
 * Floating placement-info card rendered in a document.body portal beside the
 * left build rail so it is never clipped by the rail's scroll overflow or
 * collapsible sub-menus. Outer positioning stays in unzoomed viewport pixels
 * while the inner card honours `--ui-scale`.
 */
export function TileHoverCard({ anchor }: { anchor: TileHoverAnchor | null }): React.ReactElement | null {
  useLanguage()
  if (!anchor || typeof document === 'undefined') return null
  const { info, left, top } = anchor
  return createPortal(
    <div className="tileHoverAnchor" style={{ left, top }} role="tooltip" aria-hidden="true">
      <div className="tileHoverCard">
        {info.group ? <div className="tileHoverGroup">{translate(info.group)}</div> : null}
        <div className="tileHoverTitle">{translate(info.title)}</div>
        <div className="tileHoverRow">
          <span className="tileHoverKey">{t('hover_placeable')}</span>
          <span className="tileHoverBadges">
            {info.surfaces.map((surface) => (
              <span key={surface} className={`tileSurfaceBadge surface-${surface}`}>
                {translate(placementSurfaceLabel(surface))}
              </span>
            ))}
          </span>
        </div>
        {info.snap ? (
          <div className="tileHoverRow tileHoverSnap">
            <span className="tileHoverKey">{t('hover_snaps_to')}</span>
            <span className="tileHoverValue">{translate(info.snap)}</span>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}
