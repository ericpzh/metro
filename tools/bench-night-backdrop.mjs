#!/usr/bin/env node
/**
 * Web (Three.js) extended internal benchmark suite matching Unity StationSessionBenchmark's
 * extended scenarios:
 *   - start-flythrough : cold startup, demo open handoff, and multi-shot camera cuts
 *   - backdrop-orbit   : Hide UI 21:30 night 360-deg orbit across cbd/apartments/trees + StationFrontage post-edit rebuild
 *   - time-scrub       : dusk-to-night (16:30->20:30) and 24h TimeOfDaySlider/seekToTimeOfDay scrub latency
 *   - night-rush-edit  : 21:30 live 1x rush street-lamp & concourse edits under dynamic night light pools
 *   - outdoor-brushes  : dense tree-forest scatter, spaced lawn-meadow (3D grass), and spaced sidewalk commits
 *   - floors-commit    : custom floor elevation structural rebuild + undo
 *   - lod-switch       : live High -> Balanced -> Low -> High round-trip switch latency & GPU/JS memory leak check
 *
 * Usage:
 *   node tools/bench-night-backdrop.mjs
 *   BENCH_DEMO=tanwei BENCH_QUALITY=balanced BENCH_SCENARIOS=backdrop-orbit,time-scrub node tools/bench-night-backdrop.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { serveDir, withPage, waitFor, loadExampleStation } from './browser-harness.mjs'

const ALL_SCENARIOS = [
  'start-flythrough',
  'backdrop-orbit',
  'time-scrub',
  'night-rush-edit',
  'outdoor-brushes',
  'floors-commit',
  'lod-switch',
]

const demo = (process.env.BENCH_DEMO ?? 'tianhe').trim().toLowerCase()
const quality = (process.env.BENCH_QUALITY ?? 'high').trim().toLowerCase()
const softwareGpu = process.env.BENCH_SOFTWARE_GPU === '1'
const rawScenarios = (process.env.BENCH_SCENARIOS ?? 'all').trim().toLowerCase()
const scenarios = rawScenarios === 'all' || rawScenarios === 'extended'
  ? [...ALL_SCENARIOS]
  : rawScenarios.split(',').map(s => s.trim()).filter(Boolean)

if (!['zoo', 'tanwei', 'tianhe'].includes(demo)) throw new Error(`Invalid BENCH_DEMO: ${demo}`)
if (!['low', 'balanced', 'high'].includes(quality)) throw new Error(`Invalid BENCH_QUALITY: ${quality}`)

const output = resolve(process.env.BENCH_OUTPUT ?? `.preview/perf/night-backdrop/${demo}-${quality}.json`)
mkdirSync(dirname(output), { recursive: true })

function summarizeMs(samples) {
  const clean = samples.filter(v => Number.isFinite(v) && v > 0).sort((a, b) => a - b)
  if (!clean.length) return { count: 0, averageFps: 0, onePercentLowFps: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 }
  const sum = clean.reduce((a, b) => a + b, 0)
  const avgMs = sum / clean.length
  const pct = (p) => clean[Math.min(clean.length - 1, Math.floor(clean.length * p))]
  const worstCount = Math.max(1, Math.ceil(clean.length * 0.01))
  const worstAvg = clean.slice(clean.length - worstCount).reduce((a, b) => a + b, 0) / worstCount
  return {
    count: clean.length,
    averageFps: Number((1000 / avgMs).toFixed(2)),
    onePercentLowFps: Number((1000 / worstAvg).toFixed(2)),
    p50Ms: Number(pct(0.50).toFixed(2)),
    p95Ms: Number(pct(0.95).toFixed(2)),
    maxMs: Number(clean[clean.length - 1].toFixed(2)),
  }
}

async function sampleRendererStats(page) {
  return page.evaluate(`(() => {
    const r = window.__scene?.renderer;
    const info = r?.info;
    const mem = performance.memory;
    return {
      drawCalls: info?.render?.calls ?? 0,
      triangles: info?.render?.triangles ?? 0,
      geometries: info?.memory?.geometries ?? 0,
      textures: info?.memory?.textures ?? 0,
      jsHeapMb: mem?.usedJSHeapSize ? Number((mem.usedJSHeapSize / 1048576).toFixed(1)) : null,
    };
  })()`)
}

async function measureTwoRaf(page, actionExpr) {
  return page.evaluate(`(async () => {
    const t0 = performance.now();
    ${actionExpr}
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    if (!window.__scene) throw new Error('Viewport unmounted (window.__scene is missing) after action');
    return Number((performance.now() - t0).toFixed(2));
  })()`)
}

async function runBackdropOrbit(page) {
  const backdrops = {}
  const viewSwitches = []
  await page.evaluate(`(() => {
    const s = window.__metro.getState();
    s.setPlaying(false);
    s.setActiveZ(0);
    s.setHideGround(false);
    s.seekToTimeOfDay(21 * 3600 + 30 * 60);
    window.__scene.frame();
    window.__scene.zoomBy(0.65);
  })()`)

  for (const style of ['cbd', 'apartments', 'trees']) {
    const toggleMs = await measureTwoRaf(page, `
      const s = window.__metro.getState();
      s.setSkyStyle('${style}');
      s.setHideUI(true);
      window.__scene.setPreset('iso');
      window.__scene.frame();
      window.__scene.zoomBy(0.65);
    `)
    viewSwitches.push({ op: `hideUi-on-${style}`, presentMs: toggleMs })
    const result = await page.evaluate(`(async () => {
      const frames = [];
      for (let i = 0; i < 36; i++) {
        const t0 = performance.now();
        window.__scene.orbitBy(21.8166, 0);
        await new Promise(r => requestAnimationFrame(() => r()));
        frames.push(performance.now() - t0);
      }
      for (let i = 0; i < 12; i++) {
        const t0 = performance.now();
        window.__scene.panByScreenFraction(0.03, 0.01);
        await new Promise(r => requestAnimationFrame(() => r()));
        frames.push(performance.now() - t0);
      }
      const info = window.__scene.renderer.info;
      return { frames, drawCalls: info.render.calls, triangles: info.render.triangles };
    })()`)
    backdrops[style] = {
      ...summarizeMs(result.frames),
      drawCalls: result.drawCalls,
      triangles: result.triangles,
    }
  }

  // Post-edit StationFrontage rebuild check (edit with Hide UI off -> toggle Hide UI on -> live edit while Hide UI on):
  await page.evaluate(`(() => {
    const s = window.__metro.getState();
    s.setSkyStyle('cbd');
    s.setHideUI(false);
  })()`)
  const preEditMs = await measureTwoRaf(page, `
    const s = window.__metro.getState();
    const st = s.station;
    const mod = { id: 'bench-frontage-1', type: 'bench', x: 2, y: 2, z: 0, rot: 0, cfg: {} };
    s.commit({ ...st, modules: [...st.modules, mod] });
  `)
  const hideUiAfterEditMs = await measureTwoRaf(page, `window.__metro.getState().setHideUI(true);`)
  const liveHideUiEditMs = await measureTwoRaf(page, `
    const s = window.__metro.getState();
    const st = s.station;
    const mod = { id: 'bench-frontage-2', type: 'bench', x: 4, y: 2, z: 0, rot: 0, cfg: {} };
    s.commit({ ...st, modules: [...st.modules, mod] });
  `)
  const undoMs = await measureTwoRaf(page, `
    const s = window.__metro.getState();
    s.undo();
    s.undo();
    s.setHideUI(false);
  `)
  viewSwitches.push(
    { op: 'frontage-pre-hideui-edit', presentMs: preEditMs },
    { op: 'hideUi-on-after-edit-frontage', presentMs: hideUiAfterEditMs },
    { op: 'frontage-live-hideui-edit', presentMs: liveHideUiEditMs },
    { op: 'frontage-undo-restore', presentMs: undoMs },
  )
  return { backdrops, viewSwitches }
}

async function runTimeScrub(page) {
  await page.evaluate(`(() => {
    const s = window.__metro.getState();
    s.setPlaying(false);
    s.setActiveZ(0);
    s.setHideGround(false);
    s.setSkyStyle('cbd');
    s.setHideUI(true);
    window.__scene.frame();
    window.__scene.zoomBy(0.65);
  })()`)

  const duskPaused = await page.evaluate(`(async () => {
    const s = window.__metro.getState();
    const samples = [];
    for (let i = 0; i <= 24; i++) {
      const t0 = performance.now();
      s.seekToTimeOfDay(16 * 3600 + 30 * 60 + i * 600);
      await new Promise(r => requestAnimationFrame(() => r()));
      samples.push(performance.now() - t0);
    }
    return samples;
  })()`)

  const full24hPaused = await page.evaluate(`(async () => {
    const s = window.__metro.getState();
    const samples = [];
    for (let h = 0; h < 24; h++) {
      const t0 = performance.now();
      s.seekToTimeOfDay(h * 3600);
      await new Promise(r => requestAnimationFrame(() => r()));
      samples.push(performance.now() - t0);
    }
    return samples;
  })()`)

  const duskLive1x = await page.evaluate(`(async () => {
    const s = window.__metro.getState();
    s.setSpeed(1);
    s.setPlaying(true);
    const samples = [];
    for (let i = 0; i <= 24; i++) {
      const t0 = performance.now();
      s.seekToTimeOfDay(16 * 3600 + 30 * 60 + i * 600);
      await new Promise(r => requestAnimationFrame(() => r()));
      samples.push(performance.now() - t0);
    }
    s.setPlaying(false);
    s.setHideUI(false);
    return samples;
  })()`)

  return {
    duskPausedMs: summarizeMs(duskPaused),
    full24hPausedMs: summarizeMs(full24hPaused),
    duskLive1xMs: summarizeMs(duskLive1x),
  }
}

async function runNightRushEdit(page) {
  await page.evaluate(`(() => {
    const s = window.__metro.getState();
    s.setSkyStyle('cbd');
    s.setHideUI(true);
    s.setActiveZ(0);
    s.setHideGround(false);
    s.seekToTimeOfDay(21 * 3600 + 30 * 60);
    s.setSpeed(1);
    s.setPlaying(true);
  })()`)
  await new Promise(r => setTimeout(r, 600))

  const lampCommits = []
  for (let i = 0; i < 8; i++) {
    const ms = await measureTwoRaf(page, `
      const s = window.__metro.getState();
      const st = s.station;
      const mod = { id: 'night-lamp-${i}', type: 'street-lamp', x: ${10 + i * 4}, y: 6, z: 0, rot: 0, cfg: {} };
      s.commit({ ...st, modules: [...st.modules, mod] });
    `)
    lampCommits.push(ms)
  }
  const undoMs = []
  for (let i = 0; i < 4; i++) {
    undoMs.push(await measureTwoRaf(page, `window.__metro.getState().undo();`))
  }
  await page.evaluate(`(() => {
    const s = window.__metro.getState();
    for (let i = 0; i < 4; i++) s.undo();
    s.setPlaying(false);
    s.setHideUI(false);
  })()`)
  return {
    streetLampCommitMs: summarizeMs(lampCommits),
    streetLampUndoMs: summarizeMs(undoMs),
  }
}

async function runOutdoorBrushes(page) {
  await page.evaluate(`(() => {
    const s = window.__metro.getState();
    s.setPlaying(false);
    s.setActiveZ(0);
    s.setHideGround(false);
  })()`)
  const forestCommitMs = await measureTwoRaf(page, `
    const s = window.__metro.getState();
    const st = s.station;
    const trees = [];
    for (let x = 0; x < 8; x += 2) {
      for (let y = 0; y < 6; y += 2) {
        trees.push({ id: 'forest-bench-' + x + '-' + y, type: 'tree', x: 20 + x, y: 20 + y, z: 0, rot: 0, cfg: {} });
      }
    }
    s.commit({ ...st, modules: [...st.modules, ...trees] });
  `)
  const forestUndoMs = await measureTwoRaf(page, `window.__metro.getState().undo();`)
  const lawnCommitMs = await measureTwoRaf(page, `
    const s = window.__metro.getState();
    const st = s.station;
    const lawns = [];
    for (let i = 0; i < 12; i += 2) {
      lawns.push({ id: 'lawn-bench-' + i, type: 'lawn', x: 20 + i, y: 18, z: 0, rot: 0, cfg: { variant: 'meadow' } });
    }
    s.commit({ ...st, modules: [...st.modules, ...lawns] });
  `)
  const lawnUndoMs = await measureTwoRaf(page, `window.__metro.getState().undo();`)
  const sidewalkCommitMs = await measureTwoRaf(page, `
    const s = window.__metro.getState();
    const st = s.station;
    const walks = [];
    for (let i = 0; i < 12; i += 2) {
      walks.push({ id: 'walk-bench-' + i, type: 'sidewalk', x: 20 + i, y: 16, z: 0, rot: 0, cfg: {} });
    }
    s.commit({ ...st, modules: [...st.modules, ...walks] });
  `)
  const sidewalkUndoMs = await measureTwoRaf(page, `window.__metro.getState().undo();`)
  return { forestCommitMs, forestUndoMs, lawnCommitMs, lawnUndoMs, sidewalkCommitMs, sidewalkUndoMs }
}

async function runFloorsCommit(page) {
  await page.evaluate(`window.__metro.getState().setPlaying(false)`)
  const commitMs = await measureTwoRaf(page, `
    const s = window.__metro.getState();
    const base = s.station.floors ?? [
      { name: 'B2', z: -10 }, { name: 'B1', z: -5 }, { name: '1F', z: 0 }, { name: '2F', z: 5 }, { name: '3F', z: 10 },
    ];
    s.setFloors(base.map(f => ({ ...f, z: f.z >= 5 ? f.z + 1 : f.z })));
  `)
  const undoMs = await measureTwoRaf(page, `window.__metro.getState().undo();`)
  return { commitMs, undoMs }
}

async function runLodSwitch(page) {
  const switches = []
  const baseline = await sampleRendererStats(page)
  for (const tier of ['high', 'balanced', 'low', 'high']) {
    const t0 = performance.now()
    await page.evaluate(`window.__metro.getState().setGraphicsQuality('${tier}')`)
    await waitFor(page.evaluate, `window.__metro.getState().graphicsQuality === '${tier}' && (window.__scene?.isStationReady?.() ?? true)`, { tries: 240, every: 100, what: `tier ${tier}` })
    await page.evaluate(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r())))`)
    const switchMs = Number((performance.now() - t0).toFixed(1))
    const stats = await sampleRendererStats(page)
    switches.push({ profile: tier, switchMs, ...stats })
  }
  const finalStats = switches[switches.length - 1]
  return {
    baseline,
    switches,
    geometryDelta: finalStats.geometries - baseline.geometries,
    textureDelta: finalStats.textures - baseline.textures,
    jsHeapDeltaMb: (finalStats.jsHeapMb != null && baseline.jsHeapMb != null)
      ? Number((finalStats.jsHeapMb - baseline.jsHeapMb).toFixed(1))
      : null,
  }
}

async function runStartFlythrough(page, startupWaitMs, initialOpenDemoMs) {
  await page.evaluate(`(() => {
    const s = window.__metro.getState();
    s.setSkyStyle('cbd');
    s.setHideUI(true);
    s.setSpeed(1);
    s.setPlaying(true);
  })()`)
  const shots = []
  const levels = [0, -5, -10]
  for (let i = 0; i < levels.length; i++) {
    const lvl = levels[i]
    const cutMs = await measureTwoRaf(page, `
      window.__metro.getState().setActiveZ(${lvl});
      window.__scene.frame();
      window.__scene.zoomBy(${i === 0 ? 0.65 : 0.45});
    `)
    const frames = await page.evaluate(`(async () => {
      const out = [];
      for (let f = 0; f < 45; f++) {
        const t0 = performance.now();
        window.__scene.orbitBy(3, 0);
        await new Promise(r => requestAnimationFrame(() => r()));
        out.push(performance.now() - t0);
      }
      return out;
    })()`)
    shots.push({ shot: i + 1, level: lvl, cutMs, framePacingMs: summarizeMs(frames) })
  }
  await page.evaluate(`(() => {
    const s = window.__metro.getState();
    s.setPlaying(false);
    s.setHideUI(false);
  })()`)
  return { startupWaitMs, initialOpenDemoMs, shots }
}

const server = await serveDir(resolve(process.env.BENCH_DIST ?? 'game/dist'), 0)
let page
try {
  const bootT0 = performance.now()
  page = await withPage({
    url: `http://127.0.0.1:${server.address().port}/?skipStartScreen=1`,
    profile: resolve('.preview/perf/night-backdrop', `chrome-${process.pid}`),
    debugPort: 9800 + (process.pid % 150),
    windowSize: '1600,900',
    softwareGpu,
    commandTimeoutMs: 120_000,
  })
  await waitFor(page.evaluate, '!!window.__scene && !!window.__metro', { what: 'game shell' })
  const startupWaitMs = Number((performance.now() - bootT0).toFixed(1))

  await page.evaluate(`(() => {
    const s = window.__metro.getState();
    s.setPlaying(false);
    s.setGraphicsQuality('${quality}');
  })()`)
  const openT0 = performance.now()
  await loadExampleStation(page, demo)
  await page.evaluate(`window.__scene?.waitForBenchmarkReady?.()`)
  const initialOpenDemoMs = Number((performance.now() - openT0).toFixed(1))

  const report = {
    schemaVersion: 1,
    benchmarkKind: 'web-night-backdrop',
    demo,
    quality,
    softwareGpu,
    startedAtUtc: new Date().toISOString(),
    startupWaitMs,
    initialOpenDemoMs,
    scenarios: {},
  }

  for (const name of scenarios) {
    if (name === 'start-flythrough') report.scenarios[name] = await runStartFlythrough(page, startupWaitMs, initialOpenDemoMs)
    else if (name === 'backdrop-orbit') report.scenarios[name] = await runBackdropOrbit(page)
    else if (name === 'time-scrub') report.scenarios[name] = await runTimeScrub(page)
    else if (name === 'night-rush-edit') report.scenarios[name] = await runNightRushEdit(page)
    else if (name === 'outdoor-brushes') report.scenarios[name] = await runOutdoorBrushes(page)
    else if (name === 'floors-commit') report.scenarios[name] = await runFloorsCommit(page)
    else if (name === 'lod-switch') report.scenarios[name] = await runLodSwitch(page)
    else report.scenarios[name] = { skipped: true, reason: 'unknown-scenario' }
  }

  report.finishedAtUtc = new Date().toISOString()
  writeFileSync(output, JSON.stringify(report, null, 2))
  console.log(`Wrote Web night/backdrop benchmark report to ${output}`)
  console.log(JSON.stringify(report, null, 2))
} finally {
  if (page) await page.close().catch(() => {})
  server.close()
}
