import { t } from '../../../sim/i18n.ts'
import { useLanguage } from '../../i18n.ts'
import { moduleThumbnail, VIEW_THUMBNAILS } from '../../moduleThumbnailAssets.ts'
// The 视图 folder body (§8 view toggles) — the 信息栏's second row, folded by **Alt+W**
// between 信息 and 出入口 (`windows/inspector/Inspector.tsx`), because these are controls
// over what the station *looks like* rather than pieces of it.
//
// **The grid is three wide**, not two: the inspector is the wider column (`.main` gives
// the build rail 232px and the panel 300px), so `styles.css`'s `.panel .blockGrid` rule —
// which this body and the 剖切 row it folds out both inherit — lays the eight tiles out
// three to a row (显示其他层 / 剖切 / 隐藏界面, 隐藏天花板 / 隐藏墙壁 / 隐藏地面, 隐藏屋顶 / 分区图 / 热力图).
//
// **The tile order is the menu order**, one row of the grid at a time, and it says what
// the three rows are: the **modes** that decide how the station is drawn (显示其他层, 剖切,
// and 隐藏界面 — the station whole) on top, the 隐藏 row that takes a *surface* away
// underneath it (隐藏天花板, 隐藏墙壁, 隐藏地面), and last the two overlays that paint the
// station rather than hide it (分区图, 热力图).
//
// **隐藏地面 is the street plane and nothing else** (`sim/ground.ts`): the generated
// window, which the document does not own and which is the one thing between a top-down
// camera and an underground station. It is meshed as its own pass
// (`ChunkSystem.meshStation`), so the tile is a `visible` flag and not a rebuild — and it
// is **absolute** like 隐藏墙壁 rather than silenced by 隐藏界面 like the two slice toggles
// in the row above it: taking the pavement away is not a way of drawing a storey.
//
// 剖切 has exactly one control besides its toggle — **旋转**, one quarter turn a
// press — and it folds out in the sub-menu row a folder already has for a tool's own
// settings (`InlineExpand`), **at the foot of the row 剖切 sits in** rather than right
// after the tile itself: a full-width row is inserted between grid rows, so at three
// tiles a row that means after 隐藏界面 (see the note on `<CutControls>` below).
// Everything else the cut used to
// carry (a position slider and its box, 方位角, 倾角, the readout, the hint and
// the 复位 / 翻转 pair) is gone: the surface is dragged in the viewport
// (`app/Viewport.tsx`), so the menu only has to answer for the one thing a
// pointer cannot say, which way the cut looks.

import { useStore } from '../../store.ts'
import { openExplodedWithLoading, toggleHideUiWithLoading } from '../../gameLoading.ts'
import { useStationHost } from '../../windows/StationHost.tsx'
import { nextAzimuth } from '../../../render/section.ts'
import { Block } from '../shared/Block.tsx'
import { RotateTile } from '../shared/RotateTile.tsx'
import { InlineExpand } from '../shared/InlinePanel.tsx'

export function ViewFolder(): React.ReactElement {
  useLanguage()
  const host = useStationHost()
  const ghost = useStore((s) => s.ghostOtherLevels)
  const autoCeiling = useStore((s) => s.autoCeiling)
  const cutaway = useStore((s) => s.cutaway)
  const hideWalls = useStore((s) => s.hideWalls)
  const hideGround = useStore((s) => s.hideGround)
  const hideRoof = useStore((s) => s.hideRoof)
  const hideUI = useStore((s) => s.hideUI)
  const overlayOn = useStore((s) => s.overlayOn)
  const zoneOverlayOn = useStore((s) => s.zoneOverlayOn)
  const walkPhase = useStore((s) => s.walkPhase)
  const st = useStore.getState
  return (
    <div className="blockGrid viewGrid">
      {/* Both slice toggles are shown but plainly out of play while 隐藏界面 is on —
          it draws every storey with no ceiling lifted — so the rule is
          discoverable. */}
      <Block
        label={t('show_other_floors')}
        thumb={moduleThumbnail(VIEW_THUMBNAILS.ghost)}
        shortcut="X"
        active={ghost}
        disabled={hideUI}
        onClick={() => st().setGhostOther(!ghost)}
      />
      <Block label={t('section')} thumb={moduleThumbnail(VIEW_THUMBNAILS.cutaway)} shortcut="C" active={cutaway} onClick={() => st().setCutaway(!cutaway)} />
      <Block
        label={t('hide_ui')}
        thumb={moduleThumbnail(VIEW_THUMBNAILS.hideUI)}
        shortcut="U"
        active={hideUI}
        onClick={() => {
          const next = !hideUI
          if (host) st().setHideUI(next)
          else toggleHideUiWithLoading(next, st().station.modules.length, () => st().setHideUI(next))
        }}
      />
      {/* 剖切's own row, **after the whole row that holds it**: a full-width row can only
          be inserted between grid rows (`InlineExpand` spans `grid-column: 1 / -1`), so
          placed any earlier it would break the row after two tiles and leave the third
          cell of the first row empty. */}
      <CutControls open={cutaway} />
      <Block
        label={t('hide_ceilings')}
        thumb={moduleThumbnail(VIEW_THUMBNAILS.ceiling)}
        shortcut="H"
        active={autoCeiling}
        disabled={hideUI}
        onClick={() => st().setAutoCeiling(!autoCeiling)}
      />
      <Block label={t('hide_walls')} thumb={moduleThumbnail(VIEW_THUMBNAILS.wall)} active={hideWalls} onClick={() => st().setHideWalls(!hideWalls)} />
      <Block label={t('hide_floors')} tutorialId="hide-ground" thumb={moduleThumbnail(VIEW_THUMBNAILS.ground)} active={hideGround} onClick={() => st().setHideGround(!hideGround)} />
      <Block label={t('hide_roofs')} thumb={moduleThumbnail(VIEW_THUMBNAILS.roof)} active={hideRoof} onClick={() => st().setHideRoof(!hideRoof)} />
      <Block label={t('zone_map')} thumb={moduleThumbnail(VIEW_THUMBNAILS.zone)} active={zoneOverlayOn} onClick={() => st().setZoneOverlay(!zoneOverlayOn)} />
      <Block label={t('heatmap')} thumb={moduleThumbnail(VIEW_THUMBNAILS.heatmap)} active={overlayOn} onClick={() => st().setOverlay(!overlayOn)} />
      <Block label={t('exploded_view')} thumb={moduleThumbnail(VIEW_THUMBNAILS.exploded)} onClick={() => {
        if (host) {
          st().setExplodedView(!useStore.getState().explodedView)
        } else {
          if (st().playing) st().setPlaying(false)
          openExplodedWithLoading(() => st().setExplodedView(true))
        }
      }} />
      <Block label={t('statistics_charts')} thumb={moduleThumbnail(VIEW_THUMBNAILS.charts)} onClick={() => st().setChartsPanel(true)} />
      <Block
        label={t('walk_mode')}
        thumb={moduleThumbnail(VIEW_THUMBNAILS.walk)}
        active={walkPhase !== 'off'}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          if (st().walkPhase === 'dropping') return
          const startX = event.clientX
          const startY = event.clientY
          let dragged = false
          const onMove = (moveEvent: PointerEvent): void => {
            if (dragged) return
            if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) >= 5) {
              dragged = true
              st().beginWalkDrop(true)
              window.dispatchEvent(new CustomEvent('metro:walk-drag-start', {
                detail: { clientX: moveEvent.clientX, clientY: moveEvent.clientY },
              }))
            }
          }
          const cleanup = (): void => {
            window.removeEventListener('pointermove', onMove, true)
            window.removeEventListener('pointerup', cleanup, true)
            window.removeEventListener('pointercancel', cleanup, true)
          }
          window.addEventListener('pointermove', onMove, true)
          window.addEventListener('pointerup', cleanup, true)
          window.addEventListener('pointercancel', cleanup, true)
        }}
        onClick={() => {
          if (st().walkPhase === 'dropping') {
            if (!st().walkDropDragging) st().cancelWalkDrop()
          } else {
            st().beginWalkDrop(false)
          }
        }}
      />
    </div>
  )
}

/**
 * The cut's own two controls, folded out under the 剖切 tile while the cut is on:
 * **旋转 X°** and **隐藏剖切面**.
 *
 * 旋转 reads the angle it will turn *to*, so the tile says what a press does
 * rather than what the cut was (`render/section.ts` `nextAzimuth`). 隐藏剖切面
 * keeps the cut but takes the surface's drawing away — sheet, border, grid, grab
 * handle and the direction arrow — so the player can look at the slice itself with
 * nothing of the tool over it. It reads as the state it is in, like every other
 * 隐藏 tile in the folder.
 */
function CutControls({ open }: { open: boolean }): React.ReactElement {
  useLanguage()
  const azimuth = useStore((s) => s.section.orientation.azimuth)
  const rotateSection = useStore((s) => s.rotateSection)
  const hideSurface = useStore((s) => s.hideSectionSurface)
  const setHideSectionSurface = useStore((s) => s.setHideSectionSurface)
  const next = nextAzimuth(azimuth)
  return (
    <InlineExpand open={open}>
      <RotateTile rotation={azimuth / 90} label={t('rotate_value', next)} onClick={rotateSection} />
      <Block
        label={t('hide_section_plane')}
        icon="cutSurface"
        shortcut="Y"
        active={hideSurface}
        onClick={() => setHideSectionSurface(!hideSurface)}
      />
    </InlineExpand>
  )
}
