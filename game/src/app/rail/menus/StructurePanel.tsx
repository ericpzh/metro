import { t, translate } from '../../../sim/i18n.ts'
import { useLanguage } from '../../i18n.ts'
import { useStore } from '../../store.ts'
import {
  TRACK_RUN_LENGTHS,
  bridgeStopperEnd,
  bridgeStopperForEnd,
  nextBridgeCatenaryStyle,
  nextTrackBedStyle,
  trackBedStyle,
  trackCatenaryStyle,
  trackRunLengthLabel,
} from '../../../sim/track.ts'
import { freeTunnelEnd } from '../../../build/rail.ts'
import { DimensionArt } from '../shared/AttributeArt.tsx'
import { Block } from '../shared/Block.tsx'
import { InlinePanel } from '../shared/InlinePanel.tsx'
import { findSelectedTrack } from '../helpers.ts'
import { bridgeRailingLabel, nextBridgeRailing } from '../../../sim/structures.ts'

export function StructurePanel({ anchor }: { anchor: string }): React.ReactElement {
  useLanguage()
  const tool = useStore((s) => s.tool)
  const moduleType = useStore((s) => s.moduleType)
  const bridgeLength = useStore((s) => s.bridgeLength)
  const cycleBridgeLength = useStore((s) => s.cycleBridgeLength)
  const bridgeRailing = useStore((s) => s.bridgeRailing)
  const bridgeCatenaryStyle = useStore((s) => s.bridgeCatenaryStyle)
  const bridgeStopper = useStore((s) => s.bridgeStopper)
  const trackBed = useStore((s) => s.trackBed)
  const selected = useStore((s) => s.selected)
  const modules = useStore((s) => s.station.modules)
  const lines = useStore((s) => s.station.lines)
  const placing = tool === 'module' && moduleType === anchor
  const selectedTrack = findSelectedTrack(selected, modules)
  const bridge = !placing && selectedTrack?.cfg.bridge ? selectedTrack : undefined
  const railing = bridge?.cfg.bridgeRailing ?? (bridge ? 'railing' : bridgeRailing)
  const bridgePower = bridge ? (bridge.cfg.power ?? lines.find((l) => l.id === bridge.cfg.line)?.power) : undefined
  const showWireStyle = placing || bridgePower === 'catenary'
  const wireStyle = bridge ? trackCatenaryStyle(bridge) : bridgeCatenaryStyle
  const hasStopper = bridge ? bridgeStopperEnd(bridge) !== 0 : bridgeStopper
  const bedStyle = bridge ? trackBedStyle(bridge) : trackBed

  const cycleRailing = (): void => {
    const value = nextBridgeRailing(railing)
    const st = useStore.getState()
    if (bridge) st.updateRail(bridge.id, { bridgeRailing: value })
    else st.setStructureOptions({ bridgeRailing: value })
  }
  const cycleWireStyle = (): void => {
    const value = nextBridgeCatenaryStyle(wireStyle)
    const st = useStore.getState()
    if (bridge) st.updateRail(bridge.id, { catenaryStyle: value })
    else st.setStructureOptions({ bridgeCatenaryStyle: value })
  }
  const toggleStopper = (): void => {
    const st = useStore.getState()
    if (bridge) {
      const value = hasStopper ? 'none' : bridgeStopperForEnd(freeTunnelEnd(st.station, bridge))
      st.updateRail(bridge.id, { bridgeStopper: value })
    } else {
      st.setStructureOptions({ bridgeStopper: !bridgeStopper })
    }
  }
  const toggleTrackBed = (): void => {
    const value = nextTrackBedStyle(bedStyle)
    const st = useStore.getState()
    if (bridge) st.updateRail(bridge.id, { trackBed: value })
    else st.setTrackBed(value)
  }

  return <InlinePanel open={placing || bridge !== undefined}>
    <div className="blockGrid">
      {placing && <Block label={translate(trackRunLengthLabel(bridgeLength))} art={<DimensionArt selected={TRACK_RUN_LENGTHS.indexOf(bridgeLength as typeof TRACK_RUN_LENGTHS[number])} count={TRACK_RUN_LENGTHS.length} />} shortcut="Tab" onClick={cycleBridgeLength} />}
      <Block
        label={t('track_bed_value', t(bedStyle === 'ballast' ? 'track_bed_ballast' : 'track_bed_concrete'))}
        icon={bedStyle === 'ballast' ? 'track-ballast' : 'track-concrete'}
        active={bedStyle === 'ballast'}
        onClick={toggleTrackBed}
      />
      <Block label={translate(bridgeRailingLabel(railing))} icon={railing === 'none' ? 'minus' : railing === 'railing' ? 'fence' : 'glass'} onClick={cycleRailing} />
      {showWireStyle && (
        <Block
          label={t('catenary_style_value', t(wireStyle === 'gantry' ? 'catenary_gantry' : wireStyle === 'canopy' ? 'catenary_canopy' : 'catenary_none'))}
          icon={wireStyle === 'gantry' ? 'bridge' : wireStyle === 'canopy' ? 'roof' : 'minus'}
          onClick={cycleWireStyle}
        />
      )}
      <Block
        label={t(hasStopper ? 'bridge_stopper_on' : 'bridge_stopper_off')}
        icon="stopper"
        active={hasStopper}
        onClick={toggleStopper}
      />
    </div>
  </InlinePanel>
}
