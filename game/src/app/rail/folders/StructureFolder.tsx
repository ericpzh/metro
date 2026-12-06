import { translate, t } from '../../../sim/i18n.ts'
import { useLanguage } from '../../i18n.ts'
// The 结构 folder: structural block, wall, ceiling, cut pieces, roofs, and pillars.

import { CUT_MODES, cutAnchor, useStore } from '../../store.ts'
import { armedActionsAnchor, armedCut } from '../helpers.ts'
import type { SubMenuKey } from '../helpers.ts'
import { ActionRow } from '../actions/ActionRow.tsx'
import { Block } from '../shared/Block.tsx'
import { InlineExpand, interleaveRows } from '../shared/InlinePanel.tsx'
import { useTileGridEntries } from '../shared/TileGrid.tsx'

export function StructureFolder({ subMenu, onToggleSubMenu }: { subMenu: SubMenuKey | null; onToggleSubMenu: (key: SubMenuKey) => void }): React.ReactElement {
  useLanguage()
  const tool = useStore((s) => s.tool)
  const setTool = useStore((s) => s.setTool)
  const autoWalls = useStore((s) => s.autoWalls)
  const suspendedCeiling = useStore((s) => s.suspendedCeiling)
  const cut = useStore(armedCut)
  const triKind = useStore((s) => s.triKind)
  const pieceAnchor = useStore(armedActionsAnchor)
  const st = useStore.getState
  const structureModules = useTileGridEntries('structure', subMenu, onToggleSubMenu)

  return (
    <div className="blockGrid">
      {interleaveRows(
        [
          {
            anchor: 'block',
            node: <Block key="block" label={t('block')} icon="block" shortcut="F" tile="block" active={tool === 'block' && cut === null && !suspendedCeiling} onClick={() => { setTool('block'); st().setCutMode(null) }} />,
          },
          { anchor: 'wall', node: <Block key="wall" label={t('wall')} icon="wall" shortcut="G" tile="wall" active={tool === 'wall'} onClick={() => setTool('wall')} /> },
          { anchor: '__ceiling', node: <Block key="__ceiling" label={t('suspended_ceiling')} icon="ceiling" tile="__ceiling" active={tool === 'block' && suspendedCeiling} onClick={() => { st().setSuspendedCeiling(true); setTool('block') }} /> },
          ...CUT_MODES.map((c) => ({
            anchor: cutAnchor(c.id),
            node: <Block key={cutAnchor(c.id)} label={translate(c.label)} icon={c.id === 'triangle' && triKind === 'lower' ? 'triLower' : c.icon} tile={cutAnchor(c.id)} active={tool === 'block' && cut === c.id} onClick={() => { setTool('block'); st().setCutMode(c.id) }} />,
          })),
          ...structureModules.items,
        ],
        (anchor) => {
          if (anchor === 'block') return [
            <InlineExpand key="auto-walls" open={tool === 'block' && cut === null && !suspendedCeiling}>
              <Block label={t('generate_walls')} icon="wall" shortcut="Shift+Tab" active={autoWalls} onClick={() => st().setAutoWalls(!autoWalls)} />
            </InlineExpand>,
          ]
          if (anchor.startsWith('__cut-')) return [
            <ActionRow key={`actions-${anchor}`} anchor={anchor} pieceAnchor={pieceAnchor} openFamily={null} />,
          ]
          return structureModules.getExpansions(anchor)
        },
      )}
    </div>
  )
}
