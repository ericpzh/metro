import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { benchmarkLanguagePath, initialLanguageForRoute, isBenchmarkPath, LANGUAGE_STORAGE_KEY } from '../../game/src/app/languageRoute.ts'

const repo = resolve(import.meta.dirname, '../..')

test('benchmark language route helpers isolate /game/benchmark from saved game preferences', () => {
  const flipped = {
    getItem: key => key === `${LANGUAGE_STORAGE_KEY}.zh-CN` ? 'en' : key === `${LANGUAGE_STORAGE_KEY}.en` ? 'zh-CN' : null,
  }
  assert.equal(isBenchmarkPath('/game/benchmark'), true)
  assert.equal(isBenchmarkPath('/game/benchmark/en'), true)
  assert.equal(isBenchmarkPath('/game/en/benchmark'), true)
  assert.equal(isBenchmarkPath('/game/'), false)

  assert.deepEqual(initialLanguageForRoute('/game/benchmark', flipped), { language: 'zh-CN', storageKey: null })
  assert.deepEqual(initialLanguageForRoute('/game/benchmark/en', flipped), { language: 'en', storageKey: null })
  assert.equal(benchmarkLanguagePath('/game/benchmark', 'en'), '/game/benchmark/en')
  assert.equal(benchmarkLanguagePath('/game/benchmark/en', 'zh-CN'), '/game/benchmark')
  assert.equal(benchmarkLanguagePath('/game/en/benchmark', 'zh-CN'), '/game/benchmark')
})

test('UnityBenchmarkRoute and desktop overlay wire Unity LOD, FSR 1.0, anti-aliasing, and native recorder cleanly', () => {
  const routeSource = readFileSync(join(repo, 'game/src/unity-ui/UnityBenchmarkRoute.tsx'), 'utf8')
  const applyGraphics = routeSource.indexOf("stationBridge.request<{ profile?: unknown; upscaling?: unknown; upscalingBackend?: unknown; antialiasing?: unknown }>('graphics.set'")
  const openDemo = routeSource.indexOf("stationBridge.send('station.openDemo', { id: stationId })")
  assert.notEqual(applyGraphics, -1, 'selected Unity LOD, FSR, and anti-aliasing modes are sent via graphics.set')
  assert.ok(openDemo > applyGraphics, 'selected Unity LOD, FSR, and anti-aliasing modes are applied before opening the demo station')
  assert.match(routeSource, /stationBridge\.request<\{ profile\?: unknown; upscaling\?: unknown; antialiasing\?: unknown \}>\('graphics\.get', \{\}\)/, 'reads existing PlayerPrefs LOD, FSR, and anti-aliasing settings before overriding')
  assert.match(routeSource, /if \(savedDetail && savedDetail !== modelDetail\) restore\.profile = savedDetail/, 'restores saved LOD profile after run')
  assert.match(routeSource, /if \(savedUpscaling && savedUpscaling !== upscalingMode\) restore\.upscaling = savedUpscaling/, 'restores saved FSR mode after run')
  assert.match(routeSource, /if \(savedAntiAliasing && savedAntiAliasing !== antialiasingMode\) restore\.antialiasing = savedAntiAliasing/, 'restores saved anti-aliasing mode after run')
  assert.match(routeSource, /const MODEL_DETAIL_PROFILES: readonly ModelDetailProfile\[\] = \['low', 'balanced', 'high', 'ultra'\]/, 'exposes all four Unity model detail LOD profiles including Ultra')
  const startSettingsSource = readFileSync(join(repo, 'game/src/app/StartScreenSettings.tsx'), 'utf8')
  assert.match(startSettingsSource, /const MODEL_DETAIL_PROFILES: readonly ModelDetailSetting\[\] = \['auto', 'ultra', 'high', 'balanced', 'low'\]/, 'Unity start settings expose Ultra')
  assert.match(startSettingsSource, /const GRAPHICS_QUALITIES: readonly GraphicsQualitySetting\[\] = \['auto', 'high', 'balanced', 'low'\]/, 'Web start settings remain 3-tier without Ultra')
  const detailPolicySource = readFileSync(join(repo, 'game/src/render/detailPolicy.ts'), 'utf8')
  assert.match(detailPolicySource, /export const MODEL_DETAILS: readonly ModelDetail\[\] = \['high', 'balanced', 'low'\]/, 'Web detail policy remains 3-tier without Ultra')
  assert.match(routeSource, /const FSR_MODES: readonly UpscalingMode\[\] = \['ultra', 'quality', 'balanced', 'performance', 'native'\]/, 'exposes all five FSR presets')
  assert.match(routeSource, /benchmarkChoices benchmarkFsrModes/, 'FSR choices use the shared compact one-row button layout')
  assert.match(routeSource, /stationBridge\.send\('camera\.zoom', \{ factor: 2 \/ 3 \}\)/)
  assert.match(routeSource, /stationBridge\.send\('camera\.snap', \{ face: 'dir:-1,1,1', direction: \[-1, 1, 1\], projection: 'perspective' \}\)/)
  assert.match(routeSource, /stationBridge\.send\('sim\.speed', \{ speed: SPEED \}\)/)
  assert.match(routeSource, /stationBridge\.send\('sim\.play', \{ playing: true \}\)/)
  assert.match(routeSource, /setLanguage\(nextLanguage\)/)

  assert.equal(existsSync(join(repo, 'unity/Assets/StationDesigner/Runtime/App/StationFsrUpscaler.cs')), true, 'StationFsrUpscaler exists')
  assert.equal(existsSync(join(repo, 'unity/Assets/StationDesigner/Runtime/App/StationFsrUpscaler.cs.meta')), true, 'StationFsrUpscaler has paired .meta')
  assert.equal(existsSync(join(repo, 'unity/Assets/StationDesigner/Runtime/App/StationAntiAliasing.cs')), true, 'StationAntiAliasing exists')
  assert.equal(existsSync(join(repo, 'unity/Assets/StationDesigner/Runtime/App/StationAntiAliasing.cs.meta')), true, 'StationAntiAliasing has paired .meta')
  assert.equal(existsSync(join(repo, 'unity/Assets/StationDesigner/Runtime/App/StationBenchmarkRecorder.cs')), true, 'StationBenchmarkRecorder exists')
  assert.equal(existsSync(join(repo, 'unity/Assets/StationDesigner/Runtime/App/StationBenchmarkRecorder.cs.meta')), true, 'StationBenchmarkRecorder has paired .meta')

  assert.match(routeSource, /stationBridge\.request<\{ recording\?: boolean \}>\('benchmark\.start', \{\}\)/, 'starts C# native frame recorder')
  assert.match(routeSource, /stationBridge\.request<NativeBenchmarkStop>\('benchmark\.stop', \{\}\)/, 'collects C# native frames and hardware telemetry')
  assert.match(routeSource, /function fpsCeilingFor\(/, 'scales FPS chart ceiling above 60 FPS for native desktop players')

  const presenterCs = readFileSync(join(repo, 'unity/Assets/StationDesigner/Runtime/App/StationDesktopUiPresenter.cs'), 'utf8')
  assert.match(presenterCs, /ParseCommandLineRoute/, 'desktop presenter parses -benchmark / -metroRoute CLI flags')
  const overlayCs = readFileSync(join(repo, 'tools/unity-editor-ui/Program.cs'), 'utf8')
  assert.match(overlayCs, /window\.__metroDesktopOverlay = true;/, 'WebView2 host identifies desktop overlay mode')
  assert.match(overlayCs, /window\.metroUnityInstance = bridgeShim;/, 'WebView2 host exposes metroUnityInstance bridge shim')
  assert.match(overlayCs, /bool isBenchmark = cleanRequestPath\.EndsWith\("\/benchmark"/, 'WebView2 host hides #game-loading on benchmark routes')
})

test('Web and Unity benchmark routes and session suites keep Night + Backdrop and extended scenarios in parity', () => {
  const webRoute = readFileSync(join(repo, 'game/src/app/benchmark/BenchmarkRoute.tsx'), 'utf8')
  const unityRoute = readFileSync(join(repo, 'game/src/unity-ui/UnityBenchmarkRoute.tsx'), 'utf8')
  for (const [label, src] of [['BenchmarkRoute.tsx', webRoute], ['UnityBenchmarkRoute.tsx', unityRoute]]) {
    assert.match(src, /data-view="night"/, `${label} exposes Night & city view button`)
    assert.match(src, /NIGHT_BENCHMARK_TIME_OF_DAY_SEC/, `${label} seeks to 21:30 night time`)
    assert.match(src, /NIGHT_BENCHMARK_SKY_STYLE/, `${label} applies default CBD sky backdrop`)
  }
  assert.match(unityRoute, /stationBridge\.send\('edit\.skyStyle'/, 'UnityBenchmarkRoute sets skyStyle over bridge')
  assert.match(unityRoute, /stationBridge\.send\('sim\.seek'/, 'UnityBenchmarkRoute seeks sim clock over bridge')

  const sessionCs = readFileSync(join(repo, 'unity/Assets/StationDesigner/Runtime/App/StationSessionBenchmark.cs'), 'utf8')
  const webScript = readFileSync(join(repo, 'tools/bench-night-backdrop.mjs'), 'utf8')
  for (const scenario of ['backdrop-orbit', 'time-scrub', 'night-rush-edit', 'outdoor-brushes', 'floors-commit', 'lod-switch', 'start-flythrough']) {
    assert.ok(sessionCs.includes(`"${scenario}"`), `StationSessionBenchmark.cs supports ${scenario}`)
    assert.ok(webScript.includes(`'${scenario}'`), `tools/bench-night-backdrop.mjs supports ${scenario}`)
  }
})
