import { msg } from '../sim/i18n.ts'
import { STOREY_HEIGHT } from '../sim/constants.ts'
// The shipped demo station — 动物园 (Zoo), 广州地铁 5号线. Converted from the
// author's `动物园.metro.json` save (metro-save v1, game 0.2.0, saved
// 2026-12-14 07:24Z) by `tools/bake-demo-station.mjs`, which parses the envelope
// with `persistence/save.ts` and writes the loader's own output, then re-aligns
// the saved floor vinyl onto the screen doorways the current build draws, so the
// demo is
// already the document the game builds when a player opens the file: 14,499
// cells and 4,759 modules. It is a
// real five-level station: surface plaza, a concourse/mezzanine, and a stacked
// two-level platform (up track at z = -20, down at z = -15) served by two lifts,
// seventeen stairs and fourteen escalators, with two ticket booths, a gated
// fare line, and the author's prop pass over it — fourteen 时钟, thirty-six 监控,
// seventeen 垃圾桶, eighteen 灭火器, one 收银台, six free-standing 门, the advertising, tactile
// paving, floor markings and platform screen-door ends, and the guard runs along
// the platform, and the author's lighting pass over it —
// one hundred and ninety-one 灯具 and two 通风口. Two open exits feed the concourse — B口 and C口,
// each with a surface guidepost — and the line's up direction runs to 文冲.
// The author's street pass covers the surface the exits open onto — 2,424 人行道,
// 710 草坪, 404 树木 and two 道路 across the plaza — so the demo exercises the
// 站外 finishes as well as the building.
// Saved stairs retain their authored horizontal runs and five-metre rises. The
// catalogue uses eight-cell straight runs; loading does not reposition authored
// equipment. demo.test.mjs pins cell/module preservation and checks boarding
// reachability through door servers.
//
// 坦尾 (Tanwei) ships beside it as the second example, baked the same way from the
// author's `坦尾.metro.json` (metro-save v1, game 0.2.0, saved 2026-12-15 06:49Z):
// an elevated 5号线 / 6号线 interchange using a custom floor elevation mapping
// (B2 at -11 m, B1 at -5 m, 1F at +1 m, 2F at +6 m, 3F at +11 m, 4F at +15 m,
// `activeLevel: 1`) with 20,109 cells and 16,171 modules. `demo.test.mjs` pins
// its authored counts, custom floor mapping, and that opening it repairs nothing.
//
// Every demo document states its own `activeLevel` (the depth level open on load)
// and its full `floors` depth-floor mapping — the default 5 m ladder on 动物园 and
// 天河公园, the author's custom ladder on 坦尾 — rather than leaning on the
// loader's legacy fallbacks. The 2026-12-13 re-bake of the three updated saves keeps
// every authored cell and module (the loader repairs nothing) and only re-pins the
// counts above.
//
// 天河公园 (Tianhe Park) is the third, baked from the author's `天河公园.metro.json`
// (metro-save v1, game 0.2.0, saved 2026-12-21 00:54Z): a 333 × 287 m surface
// interchange with 147,096 cells and 77,418 modules — three lines (11号线,
// 13号线, 21号线), eight 站台门 platform edges on six track runs, six street
// head-houses (B口/C口/D口/F口/E1口/E2口), five lifts, forty 楼梯 and forty-seven
// 扶梯, over the author's street pass of 55,946 草坪, 14,185 人行道, 282 球场,
// 1,488 站台门端, 974 盲道, 863 围栏 and their other props. Its head-houses stand
// on the unpaved street: the graph walks the concrete pad each one draws
// (`exitFloorCells`, `sim/station.ts`), which is what gives a ground-level
// entrance its node. `demo.test.mjs` pins its authored counts, and the two -20 m
// platform faces its author left off the entrance route stay off it.
//
// The raw documents live beside this file as `demo-station.json`,
// `tanwei-station.json` and `tianhe-station.json` so they are not hand-edited;
// `referenceStation()` hands back a fresh clone each call, because the app mutates
// its station (undo, edits) and one shared object would leak those edits back into
// the demo.
//
// The old hand-built "Wusi Square" rig is kept for the sim tests as
// `test/support/scenario-station.ts`.

import type { StationData } from '../sim/types.ts'
import { DEFAULT_SIM_TIME } from '../sim/constants.ts'
import demo from './demo-station.json' with { type: 'json' }
import tanwei from './tanwei-station.json' with { type: 'json' }
import tianhe from './tianhe-station.json' with { type: 'json' }

import { EXAMPLE_STATION_IDS, type ExampleStationId } from './exampleStationIds.ts'

export { EXAMPLE_STATION_IDS, type ExampleStationId }

const DOCUMENTS = {
  zoo: demo as unknown as StationData,
  tanwei: tanwei as unknown as StationData,
  tianhe: tianhe as unknown as StationData,
} as const

/** Read-only demo document for immutable load paths (avoids a redundant deep clone before `toStateRepairing`). */
export function referenceStationDocument(id: ExampleStationId = 'zoo'): StationData {
  return DOCUMENTS[id]
}

/** A fresh copy of the demo station, safe to mutate. */
export function referenceStation(id: ExampleStationId = 'zoo'): StationData {
  return structuredClone(DOCUMENTS[id])
}

/**
 * Cold-boot runtime for the demo: the service opening, no warmup, so the page
 * opens on an empty floor — the same clock a fresh 打开 of any save gets
 * (`DEFAULT_SIM_TIME`). The seed lives on the station.
 */
export const REFERENCE_BOOT = { startSeconds: DEFAULT_SIM_TIME, warmup: 0 } as const

/**
 * A new station. There is nothing to seed: the street is an infinite plane of
 * blocks at z = 0, stored inverted (only holes are recorded, `sim/ground.ts`),
 * so an empty document already stands on built ground. The old 2 × 2 at-grade
 * seed existed only because a station with no cells had no floor at all.
 */
export function emptyStation(name = msg('unnamed_station')): StationData {
  return {
    name,
    storeyHeight: STOREY_HEIGHT,
    seed: 7654321,
    cells: [],
    modules: [],
    lines: [],
  }
}
