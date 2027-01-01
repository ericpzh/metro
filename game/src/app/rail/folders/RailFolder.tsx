import { translate, t } from '../../../sim/i18n.ts'
import { useLanguage } from '../../i18n.ts'
// The 轨道 folder: platform, tunnel, open track, screen end doors, sound barriers, and rail signals.

import { StructurePanel } from '../menus/StructurePanel.tsx'
import { QuickBuild } from '../../quick/QuickBuild.tsx'
import { useStationHost } from '../../windows/StationHost.tsx'
import { stationHostCommit } from '../../stationHostBridge.ts'
import { useStore } from '../../store.ts'
import { railSummary } from '../../../build/rail.ts'
import { crossoverBranches, setCrossover } from '../../../sim/railSwitch.ts'
import { TRACK_RUN_LENGTHS, nextTrackBedStyle, platformAlightSide, platformBoardSide, platformDoorFlowOf, trackBedStyle, trackRunLengthLabel } from '../../../sim/track.ts'
import { findSelectedTrack, PLATFORM_TILE, TUNNEL_TILE } from '../helpers.ts'
import type { SubMenuKey } from '../helpers.ts'
import { Block } from '../shared/Block.tsx'
import { DimensionArt, DirectionArt, PlatformDoorFlowArt } from '../shared/AttributeArt.tsx'
import { RotateTile } from '../shared/RotateTile.tsx'
import { InlinePanel, interleaveRows } from '../shared/InlinePanel.tsx'
import { useTileGridEntries } from '../shared/TileGrid.tsx'
import { LineItem } from '../items/LineItem.tsx'
import { moduleThumbnail, RAIL_SECTION_THUMBNAILS, TUNNEL_LINING_THUMBNAILS } from '../../moduleThumbnailAssets.ts'

const SHOW_QUICK_BUILD = false

export function RailFolder({ subMenu, onToggleSubMenu }: { subMenu: SubMenuKey | null; onToggleSubMenu: (key: SubMenuKey) => void }): React.ReactElement {
  useLanguage()
  const tool = useStore((s) => s.tool)
  const moduleType = useStore((s) => s.moduleType)
  const setModuleType = useStore((s) => s.setModuleType)
  const host = useStationHost()
  const showQuickBuild = SHOW_QUICK_BUILD && !host
  const quick = useStore(s=>s.tool==='quick' ? s.quick.spec.source ?? 'platform' : null)
  const bridgeOpen = quick==='bridge' || tool === 'module' && moduleType === 'bridge'
  const setTool = useStore((s) => s.setTool)
  const selected = useStore((s) => s.selected)
  const stationModules = useStore((s) => s.station.modules)
  const stationLines = useStore((s) => s.station.lines)
  const railDir = useStore((s) => s.railDir)
  const railLineId = useStore((s) => s.railLineId)
  const railCatenaryDefault = useStore((s) => s.railCatenaryStyle)
  const trackBedDefault = useStore((s) => s.trackBed)
  const railAlightDefault = useStore((s) => s.railAlightSide)
  const railBoardDefault = useStore((s) => s.railBoardSide)
  const railRot = useStore((s) => s.railRot)
  const tunnelLength = useStore((s) => s.tunnelLength)
  const tunnelLining = useStore((s) => s.tunnelLining)
  const st = useStore.getState

  // A selection only owns the inspector while selecting. Arming another tool
  // must never leave a second set of controls targeting the old rail.
  const track = tool === 'select' ? findSelectedTrack(selected, stationModules) : undefined
  const branches = track ? crossoverBranches(track,stationModules) : []
  const railLineNow = track ? track.cfg.line : stationLines.find(l=>l.id===railLineId)?.id ?? stationLines[0]?.id
  const railLine = stationLines.find((l) => l.id === railLineNow)
  const railDirNow = track ? (track.cfg.dir ?? railLine?.direction ?? 'up') : railDir
  const catenaryStyle = track ? (track.cfg.catenaryStyle === 'gantry' ? 'gantry' : 'canopy') : railCatenaryDefault
  const showCatenaryStyle = railLine?.power === 'catenary' && (railLine.psd === 'half' || railLine.psd === 'none')
  const trackSummary = track ? railSummary(track, stationLines.find((l) => l.id === track.cfg.line)) : null
  const editingTunnel = track ? !!(track.cfg.tunnel || track.cfg.bridge) : tool === 'tunnel'
  const platformOpen = quick==='platform' || tool==='rail' || (!!track && !track.cfg.tunnel && !track.cfg.bridge)
  const tunnelOpen = quick==='tunnel' || tool==='tunnel' || !!track?.cfg.tunnel
  const platformBed = track && !track.cfg.tunnel && !track.cfg.bridge ? trackBedStyle(track) : trackBedDefault
  const platformAlight = track && !track.cfg.tunnel && !track.cfg.bridge ? platformAlightSide(track) : railAlightDefault
  const platformBoard = track && !track.cfg.tunnel && !track.cfg.bridge ? platformBoardSide(track) : railBoardDefault
  const platformFlow = platformDoorFlowOf(platformAlight, platformBoard)
  const platformFlowLabelKey = platformFlow === 'left-board'
    ? 'platform_flow_left_board'
    : platformFlow === 'left-alight'
      ? 'platform_flow_left_alight'
      : platformFlow === 'left-only'
        ? 'platform_flow_left_only'
        : platformFlow === 'right-only'
          ? 'platform_flow_right_only'
          : 'platform_flow_both'
  const tunnelBed = track && track.cfg.tunnel ? trackBedStyle(track) : trackBedDefault
  const setRailLineNow = (id: string): void => {
    if (track) st().updateRail(track.id, { line: id })
    else st().setRailLine(id)
  }
  const toggleCatenaryStyle = (): void => {
    const next = catenaryStyle === 'canopy' ? 'gantry' : 'canopy'
    if (track) st().updateRail(track.id, { catenaryStyle: next })
    else st().setRailCatenaryStyle(next)
  }
  const togglePlatformBed = (): void => {
    const next = nextTrackBedStyle(platformBed)
    if (track && !track.cfg.tunnel && !track.cfg.bridge) st().updateRail(track.id, { trackBed: next })
    else st().setTrackBed(next)
  }
  const toggleTunnelBed = (): void => {
    const next = nextTrackBedStyle(tunnelBed)
    if (track && track.cfg.tunnel) st().updateRail(track.id, { trackBed: next })
    else st().setTrackBed(next)
  }

  const railModules = useTileGridEntries('rail', subMenu, onToggleSubMenu)
  const lineTiles = (
    <div className="bpSub">
      <div className="bpSubTitle">{t('line')}</div>
      {!quick && stationLines.length === 0 && <div className="muted small">{t('add_a_line_before_placing_a_platform')}</div>}
      <div className="blockGrid">
        {stationLines.map(l=>(
          <LineItem key={l.id} lineId={l.id} name={l.name} colour={l.colour}
            active={railLineNow===l.id} onSelect={()=>setRailLineNow(l.id)}/>
        ))}
      </div>
    </div>
  )

  return (
    <>
      {track && !!branches.length && <div className="quickBuild">
        <div className="switchActions">
          {[false,true].map(crossed=><button key={String(crossed)} data-switch={String(crossed)}
            aria-pressed={!!branches[0].diversion?.crossed===crossed}
            onClick={()=>{
              const port = stationHostCommit()
              if (port?.ownsStation() && port.commitCrossoverSwitch?.(track.id, crossed)) return
              const state=st()
              const modules=setCrossover(state.station.modules,track,crossed)
              if(modules!==state.station.modules) state.commit({...state.station,modules})
            }}>{t(crossed?'switch_cross':'switch_straight')}</button>)}
        </div>
      </div>}
      <div className="blockGrid">
        {interleaveRows(
          [
            {
              anchor: '__platform',
              node: (
                <Block
                  key="__platform"
                  label={t('platform')}
                  thumb={moduleThumbnail(RAIL_SECTION_THUMBNAILS.platform)}
                  tile={PLATFORM_TILE}
                  active={tool === 'rail' || quick==='platform'}
                  submenu={platformOpen}
                  onClick={() => setTool('rail')}
                />
              ),
            },
            {
              anchor: '__tunnel',
              node: (
                <Block
                  key="__tunnel"
                  label={t('tunnel')}
                  thumb={moduleThumbnail(TUNNEL_LINING_THUMBNAILS.round)}
                  tile={TUNNEL_TILE}
                  active={tool === 'tunnel' || quick==='tunnel'}
                  submenu={tunnelOpen}
                  onClick={() => setTool('tunnel')}
                />
              ),
            },
            {
              anchor: 'bridge',
              node: (
                <Block
                  key="bridge"
                  label={t('track')}
                  thumb={moduleThumbnail(RAIL_SECTION_THUMBNAILS.track)}
                  tile="bridge"
                  active={bridgeOpen}
                  submenu={bridgeOpen}
                  onClick={() => { setModuleType('bridge'); setTool('module') }}
                />
              ),
            },
            ...railModules.items,
          ],
          (anchor) => {
            if (anchor === '__platform') {
              return [
                <InlinePanel key="platform-derived" open={platformOpen}>
                  {showQuickBuild && <QuickBuild source="platform" active={quick==='platform'} lineTiles={lineTiles}/>}
                  {!quick && <>
                  {(tool !== 'tunnel' || !editingTunnel) && (
                    <div className="blockGrid">
                      {tool !== 'tunnel' && (
                        <RotateTile rotation={railRot} label={t('rotate_value', ((4 - railRot) % 4) * 90)} onClick={() => st().rotateRail()} />
                      )}
                      {!editingTunnel && <Block label={t(railDirNow)} art={<DirectionArt direction={railDirNow} />} shortcut="Tab" onClick={() => st().cycleRailDir()} />}
                      {!editingTunnel && (
                        <Block
                          label={t('track_bed_value', t(platformBed === 'ballast' ? 'track_bed_ballast' : 'track_bed_concrete'))}
                          icon={platformBed === 'ballast' ? 'track-ballast' : 'track-concrete'}
                          active={platformBed === 'ballast'}
                          onClick={togglePlatformBed}
                        />
                      )}
                      {!editingTunnel && (
                        <Block
                          label={t(platformFlowLabelKey)}
                          art={<PlatformDoorFlowArt flow={platformFlow} />}
                          active={platformFlow !== 'both'}
                          onClick={() => st().cycleRailDoorFlow()}
                        />
                      )}
                      {showCatenaryStyle && (
                        <Block
                          label={t('catenary_style_value', t(catenaryStyle === 'gantry' ? 'catenary_gantry' : 'catenary_canopy'))}
                          icon={catenaryStyle === 'gantry' ? 'bridge' : 'roof'}
                          active={catenaryStyle === 'gantry'}
                          onClick={toggleCatenaryStyle}
                        />
                      )}
                    </div>
                  )}
                  {!editingTunnel && lineTiles}
                  </>}
                </InlinePanel>,
              ]
            }
            if (anchor === '__tunnel') {
              return [
                <InlinePanel key="tunnel-derived" open={tunnelOpen}>
                  {showQuickBuild && <QuickBuild source="tunnel" active={quick==='tunnel'} lineTiles={lineTiles}/>}
                  {!quick && <>
                  {tool === 'tunnel' && <div className="blockGrid">
                    <Block label={t('tunnel_lining_round')} thumb={moduleThumbnail(TUNNEL_LINING_THUMBNAILS.round)} active={tunnelLining === 'round'} onClick={() => st().setTunnelLining('round')} />
                    <Block label={t('tunnel_lining_blocks')} thumb={moduleThumbnail(TUNNEL_LINING_THUMBNAILS.blocks)} active={tunnelLining === 'blocks'} onClick={() => st().setTunnelLining('blocks')} />
                    <Block label={t('tunnel_lining_none')} thumb={moduleThumbnail(TUNNEL_LINING_THUMBNAILS.none)} active={tunnelLining === 'none'} onClick={() => st().setTunnelLining('none')} />
                  </div>}
                  <div className="blockGrid">
                    {tool === 'tunnel' && <Block label={translate(trackRunLengthLabel(tunnelLength))} art={<DimensionArt selected={TRACK_RUN_LENGTHS.indexOf(tunnelLength as typeof TRACK_RUN_LENGTHS[number])} count={TRACK_RUN_LENGTHS.length} />} shortcut="Tab" onClick={() => st().cycleTunnelLength()} />}
                    <Block
                      label={t('track_bed_value', t(tunnelBed === 'ballast' ? 'track_bed_ballast' : 'track_bed_concrete'))}
                      icon={tunnelBed === 'ballast' ? 'track-ballast' : 'track-concrete'}
                      active={tunnelBed === 'ballast'}
                      onClick={toggleTunnelBed}
                    />
                  </div>
                  </>}
                </InlinePanel>,
              ]
            }
            if (anchor === 'bridge') return [
              ...(showQuickBuild ? [<InlinePanel key="quick-track" open={bridgeOpen}>
                <QuickBuild source="bridge" active={quick==='bridge'} lineTiles={lineTiles}/>
              </InlinePanel>] : []),
              <StructurePanel key="bridge-derived" anchor="bridge" />,
            ]
            return railModules.getExpansions(anchor)
          },
        )}
      </div>
      {track && (
        <div className="muted small railStatus">
          {t('selected_value_value_m_value_mvalue', track.cfg.tunnel ? t('tunnel') : t('track'), track.w, track.d ?? 1, trackSummary && !track.cfg.tunnel && !track.cfg.bridge ? t('value_cars_value_m_value_doors', trackSummary.cars, trackSummary.trainLength, trackSummary.doors) : '')}
        </div>
      )}
    </>
  )
}
