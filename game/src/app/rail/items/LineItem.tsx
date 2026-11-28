// One rail line row in the 结构 folder (plan.md R3).
//
// A list file maps over items and never implements an item: the 结构 folder
// maps `stationLines` to `LineItem`s, and all this file knows is how one row
// looks — a colour chip wearing the line's actual name.

import { lineTileLabel } from '../helpers.ts'
import { Block } from '../shared/Block.tsx'

export function LineItem({ lineId, name, colour, active, onSelect }: { lineId: string; name: string; colour: string; active: boolean; onSelect: () => void }): React.ReactElement {
  return (
    <Block
      label={lineTileLabel({ id: lineId, name })}
      rawLabel
      tone={colour}
      active={active}
      onClick={onSelect}
    />
  )
}
