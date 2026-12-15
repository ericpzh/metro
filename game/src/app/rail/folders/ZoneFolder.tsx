import { translate } from '../../../sim/i18n.ts'
import { useLanguage } from '../../i18n.ts'
import { moduleThumbnail, ZONE_THUMBNAILS } from '../../moduleThumbnailAssets.ts'
// The 分区 folder body (§5.7 fare zones).
//
// One tile per fare zone or room label, in `ZONE_PAINT_LIST` order. Each renders a
// baked 132 px 3D thumbnail combining its exact overlay colour from `sim/zones.ts`
// with real in-game props (`toolZoneThumbnails.ts`), while **无分区** renders an
// unpainted concrete slab with a dashed outline.

import { useStore, type ZoneBrush } from '../../store.ts'
import { ZONE_PAINT_LIST } from '../../../sim/zones.ts'
import { Block } from '../shared/Block.tsx'

export function ZoneFolder(): React.ReactElement {
  useLanguage()
  const tool = useStore((s) => s.tool)
  const setTool = useStore((s) => s.setTool)
  const zoneBrush = useStore((s) => s.zoneBrush)
  const st = useStore.getState

  const arm = (id: ZoneBrush): void => {
    st().setZoneBrush(id)
    setTool('zone')
  }

  return (
    <div className="blockGrid">
      {ZONE_PAINT_LIST.map((z) => (
        <Block
          key={z.id}
          label={translate(z.label)}
          tile={z.id}
          thumb={moduleThumbnail(ZONE_THUMBNAILS[z.id])}
          active={tool === 'zone' && zoneBrush === z.id}
          onClick={() => arm(z.id)}
        />
      ))}
    </div>
  )
}
