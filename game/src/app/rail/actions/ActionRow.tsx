import { msg, translate, t } from '../../../sim/i18n.ts'
import { sortedExits } from '../../../sim/exits.ts'
import { useLanguage } from '../../i18n.ts'
// Every contextual action tile in the rail, and the one row they fold out in (§5.4).
//
// An action row belongs to the thing the rail is **armed with**, not to a folder: a
// 座椅 with a 旋转, a 楼梯 with a 窄/中/宽, a 闸机 with a door, a 半墙 with a 旋转 to
// the other half of its cell. Pick the tile the thing belongs to and its actions
// fold out underneath, in whichever folder that tile lives in.
//
// So there is **one** row for the whole rail — this component — and every grid that
// draws tiles with actions mounts it under each of its tiles: `rail/shared/TileGrid.tsx`
// for 设备 / 装饰 and `rail/folders/ToolsFolder.tsx` for the 方块 tool's cut pieces. A
// tile that owns no actions simply never opens its row, so no folder has to ask
// whether it should draw one.
//
// **Neither the anchor nor the open rule is decided here.** The anchor comes from
// `armedActionsAnchor` (`rail/helpers.ts`), which answers for a piece and a cut mode
// through the same table, and the open rule is `actionRowOpen` (`app/store/catalog.ts`),
// which lives with the family table because two tiles share a grid row and a full-width
// row can only land *after* that pair — a row left open across a family the player is no
// longer picking from reads as that family's.
//
// The tiles themselves are gated by what the armed thing actually supports: a
// fixed-angle module owns no rotation tile, a 半墙 owns one because which half of the
// cell it keeps is the player's choice. Adding an action to something new is a row here
// (and a predicate beside it), never a copy of this fold.

import {
  actionRowOpen,
  moduleBuilderAttributes,
  isDoorType,
  isGateType,
  isSignType,
  supportsLinePlacement,
  useStore,
  type ModuleFamilyKey,
} from '../../store.ts'
import { LuArrowUpToLine } from 'react-icons/lu'
import { LuArrowDownToLine } from 'react-icons/lu'
import { armedCut, lineTileLabel } from '../helpers.ts'
import type { BuilderAttribute } from '../../store/builderAttributes.ts'
import { BalustradeStyleArt, DimensionArt, DirectionArt, ForestDensityArt, LiftSizeArt, LiftStyleArt, ParkingDensityArt, ParkingGateOpenArt, ParkingLinesArt, RoadFixturesArt, RoadRoadsideArt, SlabThicknessArt, StoreyArt } from '../shared/AttributeArt.tsx'
import { dimensionMarkAlign } from '../shared/dimensionMark.ts'
import { dimensionSelection } from '../shared/dimensionSelection.ts'
import { Block } from '../shared/Block.tsx'
import { moduleThumbnail, STAIR_LIFT_THUMBNAILS, WEDGE_THUMBNAILS } from '../../moduleThumbnailAssets.ts'
import { PositionTile, RotateTile } from '../shared/RotateTile.tsx'
import { ColourTile, hexColour } from '../shared/ColourTile.tsx'
import { InlineExpand } from '../shared/InlinePanel.tsx'
import { AlignTile, SpanAlignTile, WallAlignTile } from '../shared/AlignTile.tsx'
import { SpacingTile } from '../shared/SpacingTile.tsx'
import { resolveToolModuleAlign, resolveToolModuleSpanAlign, supportsModuleAlign, supportsModuleSpanAlign } from '../../../sim/moduleAlign.ts'

import { calligraphyInkHex, parseCalligraphyPaletteId } from '../../../sim/calligraphy.ts'
import type { CalligraphyAxis } from '../../../sim/types.ts'
import type { AppState } from '../../store/Store.ts'
import { builderAttributeState } from '../../store/builderAttributes.ts'

function actionTileState(state:AppState){
  return {...builderAttributeState(state),tool:state.tool,moduleType:state.moduleType,
    railLineId:state.railLineId,guideExitId:state.guideExitId,wallSnapCycle:state.wallSnapCycle,
    halfWall:state.halfWall,halfCorner:state.halfCorner,halfWallAlign:state.halfWallAlign,triangles:state.triangles,triKind:state.triKind,
    calligraphyEnglish:state.calligraphyEnglish,calligraphyColour:state.calligraphyColour,cityStyle:state.station.cityStyle,
    station:{nameEn:state.station.nameEn,lines:state.station.lines,modules:state.station.modules.filter(m=>m.type==='exit')}}
}
type ActionTileState=ReturnType<typeof actionTileState>

/**
 * One anchor's action row: the fold, the open rule and the tiles. A folder mounts one
 * under every tile it draws — so spawning this logic is the same line in every folder —
 * and the rows of tiles that own no actions stay shut.
 */
export function ActionRow({
  anchor,
  pieceAnchor,
  openFamily,
}: {
  /** The tile this row folds out under: the folder's own anchor id. */
  anchor: string
  /** The tile the armed thing's row belongs to (`armedActionsAnchor`), or null. */
  pieceAnchor: string | null
  /** The variant list the player is looking at, when the anchor is a family's tile. */
  openFamily: ModuleFamilyKey | null
}): React.ReactElement {
  useLanguage()
  const open=actionRowOpen(anchor,pieceAnchor,openFamily)
  // InlineExpand keeps the closing row's last element for its animation. Pass
  // a snapshot into that element: hidden rows must not keep live subscriptions
  // to every commit, passenger tick and pointer-preview update.
  const live=useStore(s=>open?s:null)
  const state=live?actionTileState(live):null
  return (
    <InlineExpand open={open}>
      {state?<ActionTiles state={state}/>:null}
    </InlineExpand>
  )
}

/**
 * The tiles of whichever thing is armed — the **only** place an action tile is declared.
 *
 * Each block of tiles answers to its own armed thing, so the row a folder folds out is
 * the piece's (or the cut's) whatever folder it is in. The cut pieces come first: a cut
 * is armed on the 方块 tool, which places no module at all, so the two can never both be
 * live — and the guards say so rather than relying on that.
 */
function ActionTiles({state}:{state:ActionTileState}): React.ReactElement {
  const language = useLanguage()
  const {tool,moduleType,railLineId,guideExitId}=state
  const lines = state.station.lines
  const floorLine = lines.find((l) => l.id === railLineId) ?? lines.find((l) => l.id === '5') ?? lines[0]
  const exits = sortedExits(state.station.modules, language)
  const selectedExitId = exits.find((m) => m.id === guideExitId)?.id ?? exits[0]?.id
  const st = useStore.getState
  // The cut piece the 方块 click will lay, if any: its orientation is the one thing a
  // cut can be told about, and it is the same counter **R** turns.
  const cutArmed = armedCut(state)
  const cut = tool === 'block' || tool === 'wall' ? cutArmed : null
  const piece = tool === 'module' ? moduleType : null
  return (
    <>
      {cut !== null ? (
        cut === 'corner'
          ? (state.halfWallAlign === 'edge' ? <PositionTile position={state.wallSnapCycle} corners shortcut="Tab" onClick={() => st().rotateWallSnap()} /> : null)
          : <RotateTile rotation={state.wallSnapCycle} label={t('rotate')} onClick={() => st().rotateWallSnap()} />
      ) : null}
      {cut === 'half' || cut === 'corner' ? (
        <WallAlignTile
          align={state.halfWallAlign}
          corner={cut === 'corner'}
          shortcut={cut === 'corner' ? 'Shift+Tab' : 'Tab'}
          onToggle={() => st().toggleHalfWallAlign()}
        />
      ) : null}
      {cut === 'triangle' ? (
        <Block
          label={t(state.triKind === 'plan' ? 'plan_wedge' : state.triKind === 'lower' ? 'lower_wedge' : 'upper_wedge')}
          thumb={moduleThumbnail(WEDGE_THUMBNAILS[state.triKind])}
          shortcut="Tab"
          onClick={() => st().toggleTriKind()}
        />
      ) : null}
      {piece !== null ? moduleBuilderAttributes(piece, state).map((attribute, index) => <BuilderAttributeTile key={`${attribute.kind}-${index}`} attribute={attribute} moduleType={piece} state={state} />) : null}
      {piece?.startsWith('calligraphy') && state.station.nameEn?.trim() ? (
        <Block label={t(state.calligraphyEnglish ? 'english_name_on' : 'english_name_off')} active={state.calligraphyEnglish} onClick={() => st().toggleCalligraphyEnglish()} art={<svg viewBox="0 0 100 70" fill="none" stroke="currentColor" strokeWidth="4"><rect x="8" y="12" width="84" height="30" rx="15" fill="currentColor"/><rect x="24" y="53" width="52" height="9" rx="2" fill={state.calligraphyEnglish ? "currentColor" : "none"} /></svg>} />
      ) : null}
      {piece?.startsWith('calligraphy') ? (
        <ColourTile
          colour={Number.parseInt(calligraphyInkHex(parseCalligraphyPaletteId(piece)?.style, state.calligraphyColour).slice(1), 16)}
          current
          onChange={(next) => st().setCalligraphyColour(hexColour(next))}
        />
      ) : null}
      {piece === 'floor-mark-direction' ? (
        <div className="floorLineTiles" role="group" aria-label={t('choose_floor_guide_line')}>
          {lines.length ? lines.map((line) => <Block key={line.id} label={lineTileLabel(line)} rawLabel tone={line.colour} active={floorLine?.id === line.id} onClick={() => st().setRailLine(line.id)} />) : <span>{t('no_lines_yet')}</span>}
        </div>
      ) : null}
      {piece === 'guidepost' ? (
        <div className="guideExitTiles" role="group" aria-label={t('choose_exit')}>
          {exits.length === 0 ? <span>{t('no_exits_yet')}</span> : exits.map((exit) => (
            <button type="button" key={exit.id} aria-pressed={selectedExitId === exit.id} onClick={() => st().setGuideExitId(exit.id)}>{translate(exit.cfg.name || msg('exit'))}</button>
          ))}
        </div>
      ) : null}
      {/* Both 指示牌 mounts — the hung board and the wall board — are composed on the
          same board editor, so the tile follows the piece and not one palette id. */}
      {piece !== null && isSignType(piece) ? (
        <Block
          label={t('customise')}
          icon="board"
          onClick={() => st().openSignComposer()}
        />
      ) : null}
      {piece !== null && supportsModuleAlign(piece) ? <AlignTile align={resolveToolModuleAlign(piece, state.moduleAlign)} onToggle={state.toggleModuleAlign} /> : null}
      {piece !== null && supportsModuleSpanAlign(piece) ? <SpanAlignTile spanAlign={resolveToolModuleSpanAlign(piece, state.moduleSpanAlign)} onToggle={state.toggleModuleSpanAlign} /> : null}
      {piece !== null && supportsLinePlacement(piece) ? <SpacingTile spacing={state.lineSpacing} onCycle={state.cycleLineSpacing} /> : null}
    </>
  )
}

function BuilderAttributeTile({ attribute, moduleType, state }: { attribute: BuilderAttribute; moduleType: string; state: ActionTileState }): React.ReactElement {
  if (attribute.kind === 'rotation') return <RotateTile rotation={state.moduleRot} label={translate(attribute.label)} onClick={attribute.activate} />
  if (attribute.visual === 'stair-lift') {
    return <Block label={translate(attribute.label)} thumb={moduleThumbnail(STAIR_LIFT_THUMBNAILS[state.stairLift])} onClick={attribute.activate} />
  }
  if (attribute.visual === 'grid-position') {
    const position = moduleType.startsWith('pillar-slim') ? state.moduleRot : state.lightPosition
    return <PositionTile position={position} shortcut={attribute.shortcut} onClick={attribute.activate} />
  }
  const dimension = dimensionSelection(attribute.kind, moduleType, state)
  const gateThumb = isGateType(moduleType) && attribute.kind === 'style'
    ? moduleThumbnail(state.gateDoor === 'fence' ? `${moduleType}-fence` : moduleType, state.cityStyle)
    : undefined
  const art = attribute.kind === 'span' ? <StoreyArt span={state.escalatorSpan} />
    : attribute.kind === 'size' ? <LiftSizeArt size={state.liftSize} />
    : attribute.visual === 'slab-thickness' ? <SlabThicknessArt flat={state.sidewalkFlat} />
    : attribute.visual === 'forest-density' ? <ForestDensityArt density={state.forestDensity} />
    : attribute.visual === 'road-fixtures' ? <RoadFixturesArt enabled={state.roadAutoFixtures} />
    : attribute.visual === 'road-roadside' ? <RoadRoadsideArt roadside={state.roadRoadside} />
    : attribute.visual === 'parking-lines' ? <ParkingLinesArt enabled={state.parkingLines} />
    : attribute.visual === 'parking-density' ? <ParkingDensityArt density={state.parkingVehicleDensity} />
    : attribute.visual === 'parking-gate-open' ? <ParkingGateOpenArt open={state.parkingGateOpen} />
    : attribute.visual === 'lift-style' ? <LiftStyleArt style={state.liftStyle} />
    : attribute.visual === 'balustrade-style' ? <BalustradeStyleArt kind={moduleType === 'walkway' ? 'walkway' : 'escalator'} style={state.balustradeStyle} />
    : attribute.visual === 'calligraphy-axis' ? <CalligraphyAxisArt axis={state.calligraphyAxis} />
    : dimension ? <DimensionArt vertical={attribute.kind === 'height' || (attribute.kind === 'length' && (moduleType.startsWith('pillar') || moduleType === 'lift' || isDoorType(moduleType)))} {...dimension} align={dimensionMarkAlign(attribute.kind)} />
    : attribute.kind === 'direction' ? <DirectionArt direction={moduleType === 'road' ? state.roadDirection : isGateType(moduleType) ? (state.gateDir === 'both' ? 'two-way' : state.gateDir === 'in' ? 'up' : 'down') : (moduleType === 'exit-light-wall' || moduleType === 'exit-light-floor') ? state.exitLightArrow : state.escalatorDir} />
    : attribute.visual === 'roof-snap' ? (state.roofPlateSnap === 'lower' ? <LuArrowDownToLine /> : <LuArrowUpToLine />)
    : undefined
  const icon = gateThumb || attribute.tone || art ? undefined : attribute.kind === 'style' ? 'block' : undefined
  return <Block label={translate(attribute.label)} thumb={gateThumb} art={art} icon={icon} tone={attribute.tone} shortcut={attribute.shortcut} onClick={attribute.activate} />
}

/** Cross-bar orientation glyph: active axis bar solid-filled on top, inactive axis bar outlined. */
function CalligraphyAxisArt({ axis }: { axis: CalligraphyAxis }): React.ReactElement {
  const vertical = axis === 'v'
  const hBar = <rect x="18" y="26" width="64" height="18" rx="2.5" fill={vertical ? 'none' : 'currentColor'} stroke="currentColor" strokeWidth="4" />
  const vBar = <rect x="41" y="3" width="18" height="64" rx="2.5" fill={vertical ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="4" />
  return (
    <svg viewBox="0 0 100 70" fill="none" aria-hidden="true">
      {vertical ? <>{hBar}{vBar}</> : <>{vBar}{hBar}</>}
    </svg>
  )
}
