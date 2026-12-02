import { translate } from '../../../sim/i18n.ts'
import { useLanguage } from '../../i18n.ts'
// A folder's tile grid — one component for every placeable-module folder.
//
// Reads its tiles from `app/store/catalog.ts` (`folderTiles(folder)`), renders
// plain tiles and family parent tiles in rail order, folds out each family's
// `VariantMenu`, and anchors the contextual `ActionRow` to `armedActionsAnchor`.

import {
  familiesIn,
  familyOptions,
  folderTiles,
  useStore,
  type ModuleFamily,
  type ModuleFolder,
} from '../../store.ts'
import { moduleThumbnail } from '../../moduleThumbnailAssets.ts'
import { armedActionsAnchor } from '../helpers.ts'
import { Block } from '../shared/Block.tsx'
import { interleaveRows } from '../shared/InlinePanel.tsx'
import { VariantMenu } from '../menus/VariantMenu.tsx'
import { ActionRow } from '../actions/ActionRow.tsx'
import type { SubMenuKey } from '../helpers.ts'

export function useTileGridEntries(
  folder: ModuleFolder,
  subMenu: SubMenuKey | null,
  onToggleSubMenu: (k: SubMenuKey) => void,
): {
  items: Array<{ anchor: string; node: React.ReactNode }>
  getExpansions: (anchor: string) => React.ReactNode[]
} {
  useLanguage()
  const city = useStore((s) => s.station.cityStyle)
  const tool = useStore((s) => s.tool)
  const setTool = useStore((s) => s.setTool)
  const moduleType = useStore((s) => s.moduleType)
  const setModuleType = useStore((s) => s.setModuleType)
  const pieceFamily = familiesIn(folder).find((f) => familyOptions(f).some((option) => option.id === moduleType)) ?? null
  const pieceAnchor = useStore(armedActionsAnchor)
  const familyOpen = (family: ModuleFamily): boolean => subMenu === family.key
  const openFamily = familiesIn(folder).find((f) => familyOpen(f))?.key ?? null
  const tiles = folderTiles(folder)

  const items = tiles.map((tile) => ({
    anchor: tile.anchor,
    node:
      tile.kind === 'family' ? (
        <Block
          key={tile.anchor}
          label={translate(tile.family.label)}
          tile={tile.anchor}
          thumb={folder === 'structure' ? undefined : moduleThumbnail(familyOptions(tile.family)[0]?.id ?? '', city)}
          icon={folder === 'structure' ? tile.family.key : undefined}
          active={tool === 'module' && pieceFamily === tile.family}
          submenu={familyOpen(tile.family)}
          onClick={() => {
            if (tool !== 'module' || pieceFamily !== tile.family) {
              const first = familyOptions(tile.family)[0]
              if (first) {
                setModuleType(first.id)
                setTool('module')
              }
              if (!familyOpen(tile.family)) onToggleSubMenu(tile.family.key)
            } else {
              onToggleSubMenu(tile.family.key)
            }
          }}
        />
      ) : (
        <Block
          key={tile.anchor}
          label={translate(tile.option.label)}
          tile={tile.option.id}
          thumb={folder === 'structure' ? undefined : moduleThumbnail(tile.option.id, city)}
          icon={folder === 'structure' ? tile.option.id : undefined}
          active={tool === 'module' && moduleType === tile.option.id}
          onClick={() => {
            setModuleType(tile.option.id)
            setTool('module')
          }}
        />
      ),
  }))

  const getExpansions = (anchor: string): React.ReactNode[] => {
    const tile = tiles.find((t) => t.anchor === anchor)
    if (!tile) return []
    const rows: React.ReactNode[] = []
    if (tile.kind === 'family') {
      rows.push(<VariantMenu key={`${tile.family.key}-variants`} family={tile.family} open={familyOpen(tile.family)} />)
    }
    rows.push(<ActionRow key={`actions-${anchor}`} anchor={anchor} pieceAnchor={pieceAnchor} openFamily={openFamily} />)
    return rows
  }

  return { items, getExpansions }
}

export function TileGrid({
  folder,
  subMenu,
  onToggleSubMenu,
  embedded = false,
}: {
  embedded?: boolean
  folder: ModuleFolder
  subMenu: SubMenuKey | null
  onToggleSubMenu: (k: SubMenuKey) => void
}): React.ReactElement {
  const { items, getExpansions } = useTileGridEntries(folder, subMenu, onToggleSubMenu)
  const rows = interleaveRows(items, getExpansions)
  return embedded ? <>{translate(rows)}</> : <div className="blockGrid">{translate(rows)}</div>
}
