// Bake an author's 动物园 save into the demo station the game ships.
//
// The shipped `demo-station.json` is a bare station document (no save envelope):
// `reference-station.ts` imports it as `StationData` and hands out clones. The
// author's file is a full `metro-save` envelope, so this script parses it with
// the game's own loader (`persistence/save.ts`) and writes `toData(toState(...))`
// — the same document the game builds when the player opens the file — so the
// demo cannot carry anything the open path would have repaired away. It reports
// what the loader dropped and materialised, and refuses to finish quietly if the
// result would not round-trip through the loader again.
//
// One curation pass runs after the load: `realignSavedFloorMarks` puts floor
// vinyl that still sits on the pre-modelScale door cadence onto the doorway the
// screen draws now. The author saves were made with that older build, so without
// it every re-bake would drop the strips ~a metre off their doors again.
//
//   node tools/bake-demo-station.mjs [input.metro.json] [output.json]
//
// Run from the repo root. The default input is the save this demo came from; the
// output is written to game/src/data/demo-station.json and must then pass
// `game/test/demo.test.mjs` and `game/test/placement.test.mjs`.

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '..')
const OUT = resolve(repo, process.argv[3] ?? 'game/src/data/demo-station.json')

const input = process.argv[2] ?? 'C:\\Users\\ericp\\Downloads\\动物园.metro.json'
const text = readFileSync(input, 'utf8')

const { parse } = await import('../game/src/persistence/save.ts')
const { toData, toState } = await import('../game/src/build/model/State.ts')
const { realignSavedFloorMarks } = await import('../game/src/sim/floorDecor.ts')

const result = parse(text)
if (!result.ok) {
  console.error(`refused: ${result.error}`)
  process.exit(1)
}

const raw = JSON.parse(text)
const rawStatic = raw.static
const baked = toData({ ...result.state, skyStyle: result.state.skyStyle ?? 'trees' })

// Curation passes. First, put vinyl that a pre-modelScale build snapped on the old
// cadence back onto the openings the screen draws now (see floorDecor.ts). Then
// drop zone paint from ceiling plates (§4.5): a 吊顶 tile or the plate a ramp carve
// left over its shaft is not floor, so a label there is paint no overlay draws and
// the 无分区 brush cannot reach. Authors' saves can still carry them.
const aligned = realignSavedFloorMarks(baked.modules, baked.lines)
const withAlignedModules = aligned.modules === baked.modules ? baked : { ...baked, modules: aligned.modules }
const isCeiling = (c) => c.tags?.includes('suspended-ceiling') || c.tags?.includes('opening-ceiling')
let clearedCeilingLabels = 0
const cleanedCells = withAlignedModules.cells.map((c) => {
  if (!isCeiling(c) || (c.zone === undefined && c.room === undefined)) return c
  clearedCeilingLabels++
  const next = { ...c }
  delete next.zone
  delete next.room
  return next
})
const shipped = clearedCeilingLabels ? { ...withAlignedModules, cells: cleanedCells } : withAlignedModules
// The demo always ships the two station-level fields that decide where it opens
// and how a metre of elevation is labelled: the depth level open on load
// (`activeLevel`, 0 m when the author's save carried none) and the depth-floor
// mapping (`floors`, always materialised by `toData` — the default 5 m ladder
// when the save did not customise it). Without them the demo would depend on the
// loader's legacy fallbacks instead of stating them in the document it hands out.
const savedLevel = result.activeLevel ?? 0
if (!Array.isArray(shipped.floors) || shipped.floors.length === 0) {
  throw new Error('Demo bake lost its depth-floor mapping')
}

console.log(`input           ${input}`)
console.log(`envelope        ${raw.format} v${raw.formatVersion} game ${raw.gameVersion} savedAt ${raw.savedAt}`)
console.log(`name / seed     ${result.state.name} / ${result.state.seed}`)
console.log(`activeLevel     ${result.activeLevel !== undefined ? `${savedLevel} m` : `${savedLevel} m (absent -> default)`}`)
console.log(`floors          ${shipped.floors.map((f) => `${f.label}@${f.z}`).join(' ')}`)
console.log(`loader repaired ${result.droppedCells} cells, ${result.droppedModules} modules`)
console.log(`cells           raw ${rawStatic.cells.length} -> shipped ${shipped.cells.length}`)
console.log(`modules         raw ${rawStatic.modules.length} -> shipped ${shipped.modules.length}`)
console.log(`lines           ${shipped.lines.length}`)

// What the bake itself adds on top of the envelope's `static` block, beyond the
// grid repair: ad posters, sign layouts, room furniture, termini defaults.
const added = shipped.modules.filter((m) => !rawStatic.modules.some((r) => r.id === m.id))
console.log(`modules the loader materialised: ${added.length} ${JSON.stringify(added.map((m) => m.id))}`)

// Zone labels taken off ceiling plates (§4.5): a 吊顶 tile or the plate a ramp
// carve left over its shaft is not floor, so a label there is paint no overlay
// draws and the 无分区 brush cannot reach to erase.
const remainingCeilingLabels = shipped.cells.filter((c) => isCeiling(c) && (c.zone !== undefined || c.room !== undefined)).length
if (remainingCeilingLabels) throw new Error(`Demo still carries ${remainingCeilingLabels} ceiling zone labels`)
console.log(`zone labels cleared from ceiling plates: ${clearedCeilingLabels}`)
console.log(`floor vinyl re-aligned onto the drawn doorways: ${aligned.boarding} boarding, ${aligned.waiting} queue`)

// Idempotence: the demo must already be in the state the loader would produce,
// because `referenceStation()` hands it out raw.
const again = toData(toState(shipped))
console.log(`idempotent      ${JSON.stringify(again) === JSON.stringify(shipped) ? 'yes' : 'NO'}`)
if (JSON.stringify(again) !== JSON.stringify(shipped)) throw new Error('Demo must round-trip before shipping')

const output = { ...shipped, activeLevel: savedLevel }
writeFileSync(OUT, JSON.stringify(output), 'utf8')
console.log(`wrote           ${OUT} (${JSON.stringify(output).length} bytes)`)
