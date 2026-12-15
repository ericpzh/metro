import { t } from '../../../sim/i18n.ts'
import { useLanguage } from '../../i18n.ts'
import { moduleThumbnail, TOOL_THUMBNAILS } from '../../moduleThumbnailAssets.ts'
// General editing controls. Structure placement lives in the 结构 folder.

import { useStore } from '../../store.ts'
import { Block } from '../shared/Block.tsx'

export function ToolsFolder(): React.ReactElement {
  useLanguage()
  const tool = useStore((s) => s.tool)
  const setTool = useStore((s) => s.setTool)

  return <div className="blockGrid">
    <Block label={t('select')} thumb={moduleThumbnail(TOOL_THUMBNAILS.select)} shortcut="Z" active={tool === 'select'} onClick={() => setTool('select')} />
    <Block label={t('pick')} thumb={moduleThumbnail(TOOL_THUMBNAILS.pick)} shortcut="P" active={tool === 'pick'} onClick={() => setTool('pick')} />
    <Block label={t('move')} thumb={moduleThumbnail(TOOL_THUMBNAILS.move)} tile="move" shortcut="M" active={tool === 'move'} onClick={() => setTool('move')} />
    <Block label={t('delete')} tutorialId="delete-tool" thumb={moduleThumbnail(TOOL_THUMBNAILS.delete)} shortcut="B" active={tool === 'delete'} onClick={() => setTool('delete')} />
  </div>
}
