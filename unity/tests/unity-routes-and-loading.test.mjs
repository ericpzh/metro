// Unity route resolution and UnityBenchmarkRoute desktop contracts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { demoStationForPath, gamePathFor } from '../../game/src/app/demoRoute.ts'
import { languageForPath } from '../../game/src/sim/i18n.ts'
import { benchmarkHrefFor } from '../../game/src/app/languageRoute.ts'
import { tutorialAutoDisabled, tutorialStepsFor } from '../../game/src/app/windows/tutorial/steps.ts'
import { frameTimeCeilingFor, frameTimePath, summarizeFrameIntervals } from '../../game/src/app/benchmark/benchmarkStats.ts'

const repo = resolve(import.meta.dirname, '../..')

test('demoRoute, i18n, benchmarkHrefFor and tutorialAutoDisabled resolve every /game/* path', () => {
  const demos = ['zoo', 'tanwei', 'tianhe']
  for (const id of demos) {
    assert.equal(demoStationForPath(`/game/${id}`), id)
    assert.equal(demoStationForPath(`/game/${id}/`), id)
    assert.equal(demoStationForPath(`/game/en/${id}`), id)
    assert.equal(demoStationForPath(`/game/en/${id}/`), id)

    assert.equal(gamePathFor(`/game/${id}`), '/game/')
    assert.equal(gamePathFor(`/game/${id}/`), '/game/')
    assert.equal(gamePathFor(`/game/en/${id}`), '/game/en/')
    assert.equal(gamePathFor(`/game/en/${id}/`), '/game/en/')

    assert.equal(languageForPath(`/game/${id}`), 'zh-CN')
    assert.equal(languageForPath(`/game/en/${id}`), 'en')

    assert.equal(benchmarkHrefFor(`/game/${id}`, 'zh-CN'), '/game/benchmark')
    assert.equal(benchmarkHrefFor(`/game/${id}`, 'en'), '/game/benchmark/en')
    assert.equal(benchmarkHrefFor(`/game/en/${id}`, 'zh-CN'), '/game/benchmark')
    assert.equal(benchmarkHrefFor(`/game/en/${id}`, 'en'), '/game/benchmark/en')

    assert.equal(tutorialAutoDisabled(`/game/${id}`), false)
    assert.equal(tutorialAutoDisabled(`/game/en/${id}`), false)
  }

  for (const path of ['/game/', '/game/en/', '/game/benchmark', '/game/benchmark/en']) {
    assert.equal(demoStationForPath(path), null, `${path} is not a demo route`)
  }
  assert.equal(languageForPath('/game/'), 'zh-CN')
  assert.equal(languageForPath('/game/en/'), 'en')
  assert.equal(languageForPath('/game/benchmark'), 'zh-CN')
  assert.equal(languageForPath('/game/benchmark/en'), 'en')

  assert.equal(benchmarkHrefFor('/game/', 'zh-CN'), '/game/benchmark')
  assert.equal(benchmarkHrefFor('/game/', 'en'), '/game/benchmark/en')
  assert.equal(benchmarkHrefFor('/game/en/', 'zh-CN'), '/game/benchmark')
  assert.equal(benchmarkHrefFor('/game/en/', 'en'), '/game/benchmark/en')

  assert.equal(tutorialAutoDisabled('/game/'), false)
  assert.equal(tutorialAutoDisabled('/game/en/'), false)
  assert.equal(tutorialAutoDisabled('/game/benchmark'), true)
  assert.equal(tutorialAutoDisabled('/game/benchmark/'), true)
  assert.equal(tutorialAutoDisabled('/game/benchmark/en'), true)
  assert.equal(tutorialAutoDisabled('/game/benchmark/en/'), true)
})

test('UnityBenchmarkRoute pins Tianhe default, desktop onExit, benchmark mode signals, and frame stats helpers', () => {
  const routeSource = readFileSync(join(repo, 'game/src/unity-ui/UnityBenchmarkRoute.tsx'), 'utf8')
  const mainSource = readFileSync(join(repo, 'game/src/unity-ui/main.tsx'), 'utf8')

  assert.match(routeSource, /useState<ExampleStationId>\('tianhe'\)/, 'Unity benchmark defaults to Tianhe Park')
  assert.match(routeSource, /onExit\?: \(\) => void/, 'UnityBenchmarkRoute supports desktop onExit callback')
  assert.match(routeSource, /\{onExit && <button type="button" onClick=\{exitToGame\}>\{copy\.backToGame\}<\/button>\}/)
  assert.match(mainSource, /desktop: desktopOverlay,/, 'main.tsx exposes desktopOverlay on StationHost for desktop-specific UI')
  assert.equal(tutorialStepsFor({ desktop: true }).at(-1)?.title, 'tutorial_examples', 'desktop Unity tutorial ends at example stations without the browser GPU step')
  assert.equal(tutorialStepsFor({ desktop: false }).at(-1)?.title, 'tutorial_gpu', 'browser tutorial retains the browser GPU step')
  assert.match(mainSource, /onExit=\{desktop \? exitBenchmark : undefined\}/, 'main.tsx wires desktop exitBenchmark')
  assert.match(mainSource, /document\.body\.dataset\.metroBenchmarkActive = 'true'/)
  assert.match(mainSource, /new CustomEvent\('metro:benchmark-mode', \{ detail: \{ active: true \} \}\)/)
  assert.match(routeSource, /document\.body\.dataset\.metroBenchmarkActive = 'true'/)
  assert.match(routeSource, /new CustomEvent\('metro:benchmark-mode', \{ detail: \{ active: true \} \}\)/)
  assert.match(routeSource, /function parseNativeFrames\(raw: unknown\): FrameSample\[\]/)
  assert.match(routeSource, /function fpsCeilingFor\(frames: FrameSample\[\]\): number[\s\S]*?\[120, 180, 240, 360, 480\]/)
  assert.match(routeSource, /function graphPath\(frames: FrameSample\[\], width: number, height: number, maxFps: number\): string/)
  assert.match(routeSource, /function resourcePath\(samples: ResourceSample\[\], metric: 'cpu' \| 'gpu' \| 'ram'/)
  assert.match(routeSource, /<FrameTimeChart frames=\{result\.frames\} arrivals=\{result\.arrivals\} stats=\{result\.stats\} copy=\{copy\}/)
  assert.match(routeSource, /type View = 'regular' \| 'explode' \| 'tour'/)
  assert.match(routeSource, /new CameraTourDriver\(\s*stationId\b/)
  assert.doesNotMatch(routeSource, /<select\b/, 'offscreen WebView2 desktop overlay cannot display native OS <select> popups')
  assert.match(routeSource, /benchmarkChoices benchmarkStations/, 'station selector renders pure-DOM buttons')

  // Verify shared summarizeFrameIntervals & frame-time chart helpers across high-FPS native desktop intervals.
  const desktopStats = summarizeFrameIntervals([4, 4, 4, 8, Number.NaN, 0])
  assert.deepEqual(desktopStats, {
    averageFps: 1000 / 5,
    onePercentLowFps: 125,
    worstFrameMs: 8,
  })
  assert.equal(summarizeFrameIntervals([0, -5, Number.POSITIVE_INFINITY]), null)
  assert.equal(frameTimeCeilingFor([{ interval: 100 }, { interval: 14 }, { interval: 38.9 }]), 40)
  assert.equal(frameTimeCeilingFor([{ interval: 10 }, { interval: 45.3 }]), 60)
  assert.equal(frameTimePath([{ at: 0, interval: 500 }, { at: 0, interval: 20 }, { at: 30_000, interval: 40 }], 1000, 260, 40), 'M0.0,130.0 L1000.0,0.0')
})
