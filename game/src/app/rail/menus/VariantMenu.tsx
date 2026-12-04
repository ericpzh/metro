import { translate } from '../../../sim/i18n.ts'
import { useLanguage } from '../../i18n.ts'
// The rail's variant sub-menu — **one** component for every family (§5.4).
//
// A family's variants are a list of palette tiles, and every family's list behaves
// identically: it folds out under its parent tile, shares the rail's single open slot
// with the others, and picking a variant selects that piece (keeping the list open,
// because the list's family is the piece's family). 楼梯, 出入口, 座椅, 广告牌, 玻璃板,
// 门, 站名, 线网图 and 指示牌 (its two mounts) were nine copies of this component before;
// they are one now, driven by
// the family row in `app/store/catalog.ts`, so a family's labels are data
// (`tileLabel`) rather than a ninth file, and a new family needs no UI code
// at all.
//
// Nothing here decides what a family *is*: it renders `familyOptions(family)`. The
// consistency that used to be maintained by hand — the parent tile's thumbnail, the
// open slot, the action row's anchor — is `TileGrid`'s and `actionsAnchorFor`'s, read
// from the same table.

import { familyOptions, type ModuleFamily } from '../../store.ts'
import { parseCalligraphyPaletteId } from '../../../sim/calligraphy.ts'
import { loadCalligraphyFont } from '../../../render/calligraphyFontLoader.ts'
import { moduleThumbnail } from '../../moduleThumbnailAssets.ts'
import { Block } from '../shared/Block.tsx'
import { InlineExpand } from '../shared/InlinePanel.tsx'
import { useStore } from '../../store.ts'

export function VariantMenu({ family, open }: { family: ModuleFamily; open: boolean }): React.ReactElement {
  useLanguage()
  const city = useStore(s => s.station.cityStyle)
  const tool = useStore((s) => s.tool)
  const moduleType = useStore((s) => s.moduleType)
  const setTool = useStore((s) => s.setTool)
  const setModuleType = useStore((s) => s.setModuleType)
  return (
    <InlineExpand open={open}>
      {familyOptions(family).map((m) => (
        <Block
          key={m.id}
          label={translate(family.tileLabel ? family.tileLabel(m) : m.label)}
          tile={m.id}
          thumb={family.folder === 'structure' ? undefined : moduleThumbnail(m.id, city)}
          icon={family.folder === 'structure' ? m.id : undefined}
          active={tool === 'module' && moduleType === m.id}
          onClick={() => {
            const parsed = parseCalligraphyPaletteId(m.id)
            if (parsed) void loadCalligraphyFont(parsed.style)
            setModuleType(m.id)
            setTool('module')
          }}
        />
      ))}
    </InlineExpand>
  )
}
