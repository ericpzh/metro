import type { Module, StationData } from '../sim/types.ts'
import type { PopulationEdit } from '../sim/populationEdit.ts'
import { signStyleFor, type SignLayout } from '../sim/sign.ts'
import { floorMarkLine } from '../sim/floorDecor.ts'
import { busstopStyleFor, cityStyleFor, gateStyleFor, psdStyleFor, tvStyleFor, tvmStyleFor } from '../sim/cityStyles.ts'
import { gateUsesPrimaryLine, tvmUsesPrimaryLine } from '../sim/concourseEquipmentStyles.ts'

// Authored metadata-independent geometry plus plates managed by PlateSystem.
// A future piece must declare its inputs before its model can be retained.
const RETAINED = new Set<Module['type']>([
  'sidewalk','lawn','tree','hanger','pillar','roof','gate','fence','escalator',
  'walkway','stair','lift','tvm','vending','bench','shelf','desk','xray-scanner','metal-detector','checkout',
  'cubicle','sink', 'urinal','mirror','road','parking-lot','parking-gate','bin','extinguisher','light','clock','cctv','billboard',
  'glass','door','calligraphy','linemap','monitor','traffic-light','street-lamp','rail-signal',
  'tv','sign','retail','shop','booth','track','vent','court', 'ac-unit','electrical-cabinet','tactile',
])

export function signLineInk(layout: SignLayout, lines: StationData['lines']): string | null {
  if (layout.some(c => !['line','text','arrow','icon'].includes(c.kind))) return null
  return JSON.stringify(layout.filter(c => c.kind === 'line').map(c => {
    const line = c.lineId === '' ? lines[0] : lines.find(l => l.id === c.lineId) ?? lines[0]
    return [line?.id,line?.name,line?.colour]
  }))
}

/** §5.4/§5.7: only models with embedded station/line artwork need replacement.
 * Sign, TV and decor plates repaint their retained textures separately. */
export function presentationKeepIds(before: StationData, after: StationData, edit: PopulationEdit): Set<string> {
  const station = !!edit.station
  const shields = new Set(edit.labels?.filter(l=>l.name!==undefined || l.colour!==undefined).map(l=>l.id))
  const psdLines = new Set(edit.labels?.filter(l=>l.colour!==undefined || l.upTerminus!==undefined || l.downTerminus!==undefined || l.upTerminusEn!==undefined || l.downTerminusEn!==undefined || l.upNextStation!==undefined || l.upNextStationEn!==undefined || l.downNextStation!==undefined || l.downNextStationEn!==undefined).map(l=>l.id))
  const exitNames = new Set(edit.exits.filter(e => e.name !== undefined).map(e => e.id))
  const first = before.lines[0]?.id
  const keep = new Set<string>()
  for (const m of after.modules) {
    let replace = false
    if (m.type === 'platform-edge') {
      const line=before.lines.find(l=>l.id===m.cfg.line)??before.lines[0]
      replace = (m.cfg.psd??line?.psd)!=='none' && (station || psdLines.has(line?.id ?? '')
        || psdStyleFor(before.cityStyle) !== psdStyleFor(after.cityStyle))
    }
    else if (m.type === 'psd-end') replace = m.cfg.variant !== 'cover' && (m.cfg.psd??before.lines[0]?.psd??'full')==='full' &&
      !!edit.labels?.some(l=>l.id===first && l.colour!==undefined)
    else if (m.type === 'floor-mark') replace = shields.has(floorMarkLine(m,before.lines).id)
    else if (m.type === 'exit') replace = station || exitNames.has(m.id) || (m.cfg.style!=='virtual' &&
      cityStyleFor(after.cityStyle).entrance !== 'guangzhou' && shields.size > 0)
    else if (m.type === 'linemap') replace = before.cityStyle !== after.cityStyle
    else if (m.type === 'sign') replace = signStyleFor(before.cityStyle).id !== signStyleFor(after.cityStyle).id
    else if (m.type === 'tv') replace = tvStyleFor(before.cityStyle) !== tvStyleFor(after.cityStyle)
    else if (m.type === 'tvm') {
      replace = tvmStyleFor(before.cityStyle) !== tvmStyleFor(after.cityStyle)
        || (tvmUsesPrimaryLine(after.cityStyle) && !!edit.labels?.some(l => l.id === first && l.colour !== undefined))
    } else if (m.type === 'gate') {
      const variant = m.cfg.variant === 'new' ? 'new' : 'old'
      replace = gateStyleFor(before.cityStyle) !== gateStyleFor(after.cityStyle)
        || (gateUsesPrimaryLine(after.cityStyle, variant) && !!edit.labels?.some(l => l.id === first && l.colour !== undefined))
    } else if (m.type === 'guidepost') replace = station || exitNames.has(m.cfg.exitId ?? '')
    else if (m.type === 'busstop') replace = before.name !== after.name || busstopStyleFor(before.cityStyle) !== busstopStyleFor(after.cityStyle)
    else if (m.type === 'parked-vehicle') replace = before.cityStyle !== after.cityStyle
    else replace = !RETAINED.has(m.type)
    if (!replace) keep.add(m.id)
  }
  return keep
}
