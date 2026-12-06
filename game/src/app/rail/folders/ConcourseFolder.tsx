import { msg, translate } from '../../../sim/i18n.ts'
import { useLanguage } from '../../i18n.ts'
// The 站厅 folder: fare gates, service booths (ticket & info counters), machines, benches, and bins.

import { FACILITY_OPTIONS, useStore } from '../../store.ts'
import { moduleThumbnail } from '../../moduleThumbnailAssets.ts'
import type { SubMenuKey } from '../helpers.ts'
import { Block } from '../shared/Block.tsx'
import { InlineExpand, interleaveRows } from '../shared/InlinePanel.tsx'
import { RotateTile } from '../shared/RotateTile.tsx'
import { useTileGridEntries } from '../shared/TileGrid.tsx'

export function ConcourseFolder({ subMenu, onToggleSubMenu }: { subMenu: SubMenuKey | null; onToggleSubMenu: (k: SubMenuKey) => void }): React.ReactElement {
  useLanguage()
  const facilityRot = useStore((s) => s.facilityRot)
  const tool = useStore((s) => s.tool)
  const setTool = useStore((s) => s.setTool)
  const zoneBrush = useStore((s) => s.zoneBrush)
  const st = useStore.getState
  const facilityActive = tool === 'zone' && (zoneBrush === 'ticket' || zoneBrush === 'info')
  const concourseModules = useTileGridEntries('concourse', subMenu, onToggleSubMenu)

  return (
    <div className="blockGrid">
      {interleaveRows(
        [
          ...FACILITY_OPTIONS.filter((f) => f.id === 'ticket' || f.id === 'info').map((f) => ({
            anchor: f.id,
            node: (
              <Block
                key={f.id}
                label={translate(f.label)}
                tile={f.id}
                thumb={moduleThumbnail(f.id)}
                active={tool === 'zone' && zoneBrush === f.id}
                onClick={() => {
                  st().setZoneBrush(f.id)
                  setTool('zone')
                }}
              />
            ),
          })),
          ...concourseModules.items,
        ],
        (anchor) => {
          if (anchor === 'ticket') {
            return [
              <InlineExpand key="facility-rotate" open={facilityActive}>
                <RotateTile rotation={facilityRot} label={msg('rotate')} onClick={() => st().rotateFacility()} />
              </InlineExpand>,
            ]
          }
          if (anchor === 'info') return []
          return concourseModules.getExpansions(anchor)
        },
      )}
    </div>
  )
}
