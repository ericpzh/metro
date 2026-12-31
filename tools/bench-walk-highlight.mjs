// Fixed benchmark for Walk Mode blue drop-in ground highlight across shipped stations.
// Usage:
//   node tools/bench-walk-highlight.mjs
//   node tools/bench-walk-highlight.mjs --assert
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { performance } from 'node:perf_hooks'
import {
  buildWalkWorld,
  walkableDropHighlightCells,
  walkableDropHighlightRects,
} from '../game/src/sim/walkMode.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const ASSERT = process.argv.includes('--assert')

const STATIONS = [
  { id: 'zoo', file: 'game/src/data/demo-station.json', views: [['1F', 0, false], ['B1', -5, false], ['B4', -20, false], ['All', 0, true]] },
  { id: 'tanwei', file: 'game/src/data/tanwei-station.json', views: [['1F', 0, false], ['B2', -10, false], ['All', 0, true]] },
  { id: 'tianhe', file: 'game/src/data/tianhe-station.json', views: [['1F', 0, false], ['B1', -5, false], ['B2', -10, false], ['B4', -20, false], ['All', 0, true]] },
]

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5
}

const results = []
let failed = false

for (const st of STATIONS) {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, st.file), 'utf8'))

  // Warm JIT
  const warmWorld = buildWalkWorld(data)
  for (const [, z, all] of st.views) {
    walkableDropHighlightRects(warmWorld, z, all)
  }

  // Measure buildWalkWorld (median of 5)
  const buildSamples = []
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now()
    buildWalkWorld(data)
    buildSamples.push(performance.now() - t0)
  }
  const buildMs = median(buildSamples)

  console.log(`\n=== ${st.id} (${data.cells.length} cells, ${data.modules.length} modules) — buildWalkWorld median: ${buildMs.toFixed(2)} ms ===`)
  for (const [label, z, all] of st.views) {
    const refWorld = buildWalkWorld(data)
    const rawCells = walkableDropHighlightCells(refWorld, z, all)

    // Measure uncached rect generation (fresh WalkWorld per sample so cache never masks cold cost)
    const uncachedSamples = []
    let rects = []
    for (let i = 0; i < 5; i++) {
      const w = buildWalkWorld(data)
      const t0 = performance.now()
      rects = walkableDropHighlightRects(w, z, all)
      uncachedSamples.push(performance.now() - t0)
    }
    const uncachedMs = median(uncachedSamples)

    // Measure cached floor-switch lookup (median of 20)
    const cachedSamples = []
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now()
      walkableDropHighlightRects(warmWorld, z, all)
      cachedSamples.push(performance.now() - t0)
    }
    const cachedMs = median(cachedSamples)

    const area = rects.reduce((sum, r) => sum + r[2] * r[3], 0)
    const tris = rects.length * 2
    const ratio = rects.length > 0 ? rawCells.length / rects.length : 0
    const areaOk = area === rawCells.length
    if (!areaOk) {
      failed = true
      console.error(`  FAIL area mismatch on ${st.id} ${label}: rectArea=${area} !== rawCells=${rawCells.length}`)
    }

    console.log(
      `  ${label.padEnd(4)} cells=${String(rawCells.length).padStart(6)} -> rects=${String(rects.length).padStart(4)} (${String(tris).padStart(4)} tris, ${ratio.toFixed(1).padStart(5)}x) | uncached=${uncachedMs.toFixed(2).padStart(6)} ms | cached=${cachedMs.toFixed(3).padStart(6)} ms`,
    )
    results.push({ station: st.id, label, z, all, cells: rawCells.length, rects: rects.length, tris, uncachedMs, cachedMs, buildMs })
  }
}

if (ASSERT) {
  const tianheAll = results.find((r) => r.station === 'tianhe' && r.label === 'All')
  const tianhe1F = results.find((r) => r.station === 'tianhe' && r.label === '1F')
  if (tianheAll && tianheAll.uncachedMs > 30) {
    console.error(`BUDGET FAIL: tianhe All uncached ${tianheAll.uncachedMs.toFixed(2)} ms > 30 ms`)
    failed = true
  }
  if (tianhe1F && tianhe1F.uncachedMs > 25) {
    console.error(`BUDGET FAIL: tianhe 1F uncached ${tianhe1F.uncachedMs.toFixed(2)} ms > 25 ms`)
    failed = true
  }
  if (tianheAll && tianheAll.tris > 2500) {
    console.error(`BUDGET FAIL: tianhe All tris ${tianheAll.tris} > 2500`)
    failed = true
  }
  if (tianheAll && tianheAll.cachedMs > 0.5) {
    console.error(`BUDGET FAIL: tianhe All cached ${tianheAll.cachedMs.toFixed(3)} ms > 0.5 ms`)
    failed = true
  }
}

if (failed) process.exit(1)
