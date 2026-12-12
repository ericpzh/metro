import { translate, t } from '../../../sim/i18n.ts'
import { useLanguage } from '../../i18n.ts'
// The 结构 folder: structural block, wall, ceiling, cut pieces, roofs, and pillars.

import { CUT_MODES, cutAnchor, useStore } from '../../store.ts'
import { armedActionsAnchor, armedCut } from '../helpers.ts'
import type { SubMenuKey } from '../helpers.ts'
import { ActionRow } from '../actions/ActionRow.tsx'
import { Block } from '../shared/Block.tsx'
import { moduleThumbnail, STRUCTURE_THUMBNAILS, WEDGE_THUMBNAILS } from '../../moduleThumbnailAssets.ts'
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
  const cutThumb = (id: (typeof CUT_MODES)[number]['id']) =>
    moduleThumbnail(id === 'triangle' ? WEDGE_THUMBNAILS[triKind] : STRUCTURE_THUMBNAILS[id])
  const structureModules = useTileGridEntries('structure', subMenu, onToggleSubMenu)

  return (
    <div className="blockGrid">
      {interleaveRows(
        [
          {
            anchor: 'block',
            node: <Block key="block" label={t('block')} thumb={moduleThumbnail(STRUCTURE_THUMBNAILS.block)} shortcut="F" tile="block" active={tool === 'block' && cut === null && !suspendedCeiling} onClick={() => { setTool('block'); st().setCutMode(null) }} />,
          },
          { anchor: 'wall', node: <Block key="wall" label={t('wall')} thumb={moduleThumbnail(STRUCTURE_THUMBNAILS.wall)} shortcut="G" tile="wall" active={tool === 'wall'} onClick={() => setTool('wall')} /> },
          { anchor: '__ceiling', node: <Block key="__ceiling" label={t('suspended_ceiling')} thumb={moduleThumbnail(STRUCTURE_THUMBNAILS.ceiling)} tile="__ceiling" active={tool === 'block' && suspendedCeiling} onClick={() => { setTool('block'); st().setSuspendedCeiling(true) }} /> },
          ...CUT_MODES.map((c) => ({
            anchor: cutAnchor(c.id),
            node: <Block key={cutAnchor(c.id)} label={translate(c.label)} thumb={cutThumb(c.id)} tile={cutAnchor(c.id)} active={tool === 'block' && cut === c.id} onClick={() => { setTool('block'); st().setCutMode(c.id) }} />,
          })),
          ...structureModules.items,
        ],
        (anchor) => {
          if (anchor === 'block') return [
            <InlineExpand key="auto-walls" open={tool === 'block' && cut === null && !suspendedCeiling}>
              <Block label={t('generate_walls')} icon="wall" shortcut="Shift+Tab" active={autoWalls} onClick={() => st().setAutoWalls(!autoWalls)} />
            </InlineExpand>,
          ]
          if (anchor === 'wall') return [
            <InlineExpand key="wall-shapes" open={tool === 'wall'}>
              <Block label={t('block')} thumb={moduleThumbnail(STRUCTURE_THUMBNAILS.block)} active={cut === null} onClick={() => st().setCutMode(null)} />
              {CUT_MODES.map(c => (
                <Block key={c.id} label={translate(c.label)} thumb={cutThumb(c.id)} active={cut === c.id} onClick={() => st().setCutMode(c.id)} />
              ))}
            </InlineExpand>,
            <ActionRow key="wall-actions" anchor={anchor} pieceAnchor={pieceAnchor} openFamily={null} />,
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
