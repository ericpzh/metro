import { msg, translate } from '../../../sim/i18n.ts'
import { useLanguage } from '../../i18n.ts'
import { useEffect } from 'react'
import { useStore } from '../../store.ts'
import { finishPaletteGroups, customFinishId, finishBaseId, finishDef, finishTint } from '../../../sim/finishes.ts'
import { Block } from '../shared/Block.tsx'
import { PaintModeArt } from '../shared/AttributeArt.tsx'
import { ColourTile, NewColorTile } from '../shared/ColourTile.tsx'
import { InlinePanel, interleaveRows } from '../shared/InlinePanel.tsx'
import type { SubMenuKey } from '../helpers.ts'
import { customPaintColoursInStation } from '../paintColours.ts'
import { useFinishThumbnail } from '../../liveFinishThumbnails.ts'

// Material categories are shared with the capture pass. Choosing a finish or a
// custom colour preserves the brush mode; each finish tile owns its mode submenu (§4.3).
export function PaintFolder({ subMenu, onToggleSubMenu }: { subMenu: SubMenuKey | null; onToggleSubMenu: (k: SubMenuKey) => void }): React.ReactElement {
  useLanguage()
  const tool = useStore((s) => s.tool)
  const paintMode = useStore((s) => s.paintMode)
  const paintFinish = useStore((s) => s.paintFinish)
  const openColourMenu = subMenu === 'paint:wall.enamel' || subMenu === 'paint:wall.ceramic' || subMenu === 'paint:floor.tile' || subMenu === 'paint:wall.plaster' || subMenu === 'paint:roof.aluzinc' || subMenu === 'paint:ceil.metal' || subMenu === 'paint:floor.marble'
  const station = useStore((s) => (openColourMenu ? s.station : null))
  const enamelColour = useStore((s) => s.enamelColour)
  const ceramicColour = useStore((s) => s.ceramicColour)
  const floorTileColour = useStore((s) => s.floorTileColour)
  const plasterColour = useStore((s) => s.plasterColour)
  const aluzincColour = useStore((s) => s.aluzincColour)
  const metalCeilingColour = useStore((s) => s.metalCeilingColour)
  const marbleColour = useStore((s) => s.marbleColour)
  const finishThumb = useFinishThumbnail()
  const st = useStore.getState
  const colourFor = (id: string): number => id === 'wall.enamel' ? enamelColour : id === 'wall.ceramic' ? ceramicColour : id === 'floor.tile' ? floorTileColour : id === 'roof.aluzinc' ? aluzincColour : id === 'ceil.metal' ? metalCeilingColour : id === 'floor.marble' ? marbleColour : plasterColour
  const menuFor = (id: string): 'enamel' | 'ceramic' | 'floor-tile' | 'plaster' | 'aluzinc' | 'metal-ceiling' | 'marble' | null => id === 'wall.enamel' ? 'enamel' : id === 'wall.ceramic' ? 'ceramic' : id === 'floor.tile' ? 'floor-tile' : id === 'wall.plaster' ? 'plaster' : id === 'roof.aluzinc' ? 'aluzinc' : id === 'ceil.metal' ? 'metal-ceiling' : id === 'floor.marble' ? 'marble' : null
  const changeColour = (id: string, colour: number): void => {
    if (id === 'wall.enamel') st().setEnamelColour(colour)
    else if (id === 'wall.ceramic') st().setCeramicColour(colour)
    else if (id === 'floor.tile') st().setFloorTileColour(colour)
    else if (id === 'roof.aluzinc') st().setAluzincColour(colour)
    else if (id === 'ceil.metal') st().setMetalCeilingColour(colour)
    else if (id === 'floor.marble') st().setMarbleColour(colour)
    else st().setPlasterColour(colour)
    st().selectPaintFinish(customFinishId(id, colour))
  }
  // Eyedropping keeps each colour picker in step with the sampled finish.
  useEffect(() => {
    const base = finishBaseId(paintFinish)
    if (!menuFor(base)) return
    const tint = finishTint(paintFinish) ?? finishDef(base).tint
    if (base === 'wall.enamel') st().setEnamelColour(tint)
    if (base === 'wall.ceramic') st().setCeramicColour(tint)
    if (base === 'floor.tile') st().setFloorTileColour(tint)
    if (base === 'wall.plaster') st().setPlasterColour(tint)
    if (base === 'roof.aluzinc') st().setAluzincColour(tint)
    if (base === 'ceil.metal') st().setMetalCeilingColour(tint)
    if (base === 'floor.marble') st().setMarbleColour(tint)
  }, [paintFinish])

  return (
    <>
      {finishPaletteGroups().map(({ fam, label, items }) => (
        <div className="bpSub" key={fam}>
          <div className="bpSubTitle">{translate(label)}</div>
          <div className="blockGrid">
            {interleaveRows(items.map((f) => {
              const colourMenu = menuFor(f.id)
              const menu = `paint:${f.id}` as const
              return {
                anchor: f.id,
                node: (
                  <Block key={f.id} label={translate(f.label)} tile={f.id}
                    thumb={finishThumb(f.id, colourMenu ? colourFor(f.id) : undefined)}
                    active={tool === 'paint' && finishBaseId(paintFinish) === f.id}
                    submenu={subMenu === menu}
                    onClick={() => {
                      const alreadyActive = tool === 'paint' && finishBaseId(paintFinish) === f.id
                      st().selectPaintFinish(colourMenu ? customFinishId(f.id, colourFor(f.id)) : f.id)
                      if (!alreadyActive) {
                        if (subMenu !== menu) onToggleSubMenu(menu)
                      } else {
                        onToggleSubMenu(menu)
                      }
                    }} />
                ),
              }
            }), (anchor) => {
              const colourMenu = menuFor(anchor)
              const currentColour = colourFor(anchor)
              // The palette is read from the station, so a colour that is still worn
              // stays listed while the picker edits the brush past it. The current
              // colour's own tile is rendered separately under a stable key: keying
              // it by its colour would remount the native input on the first drag
              // event and close the OS picker before the player could confirm.
              const menu = `paint:${anchor}` as const
              const savedColours = colourMenu ? customPaintColoursInStation(station, anchor).filter((colour) => colour !== currentColour) : []
              const activeMode = paintMode === 'surface' || paintMode === 'volume' ? paintMode : 'single'
              const nextMode = activeMode === 'single' ? 'surface' : activeMode === 'surface' ? 'volume' : 'single'
              const modeLabel = activeMode === 'single' ? msg('single_block') : activeMode === 'surface' ? msg('whole_face') : msg('whole_volume')
              return [
                <InlinePanel key={`${menu}-options`} open={subMenu === menu}>
                  <div className="blockGrid">
                    <Block label={translate(modeLabel)} art={<PaintModeArt mode={activeMode} />} shortcut="Tab"
                      active={tool === 'paint'}
                      onClick={() => { st().setTool('paint'); st().setPaintMode(nextMode) }} />
                  </div>
                  {colourMenu ? (
                    <div className="blockGrid">
                      {savedColours.map((colour) => (
                        <ColourTile key={colour} colour={colour} current={false} onChange={(next) => changeColour(anchor, next)} />
                      ))}
                      <ColourTile key="current" colour={currentColour} current onChange={(next) => changeColour(anchor, next)} />
                      <NewColorTile colour={currentColour} onChange={(colour) => changeColour(anchor, colour)} />
                    </div>
                  ) : null}
                </InlinePanel>,
              ]
            })}
          </div>
        </div>
      ))}
    </>
  )
}
