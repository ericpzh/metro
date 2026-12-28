import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  START_SCREEN_DEMOS,
  START_SCREEN_LANGUAGE_KEY,
  START_SCREEN_SHOTS,
  hasSettingsChanged,
  nextShowcaseDemo,
  nextShowcaseShot,
  normalizeCachedLanguage,
  parseHostPreferencesPayload,
  readSavedLanguage,
  resolveUnityEscapeAction,
  shouldShowStartScreen,
  writeSavedLanguage,
} from '../../game/src/unity-ui/startScreenState.ts'
import { LANGUAGE_STORAGE_KEY } from '../../game/src/app/languageRoute.ts'
import {
  bindUnityLoadingCommand,
  dismissUnityLoadingForReject,
  dismissUnityLoadingSoon,
  resetUnityLoadingState,
  shouldDismissLoadingForCommit,
  showUnityLoading,
} from '../../game/src/unity-ui/unityLoading.ts'

const repo = resolve(import.meta.dirname, '../..')

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null },
    setItem(key, value) { map.set(key, String(value)) },
    removeItem(key) { map.delete(key) },
    peek(key) { return map.has(key) ? map.get(key) : null },
  }
}

test('shouldShowStartScreen enables plain game roots and bypasses demos, benchmarks, selfTest and skip query', () => {
  assert.equal(shouldShowStartScreen({ isBenchmark: false, demoId: null, selfTest: false, search: '' }), true)
  assert.equal(shouldShowStartScreen({ isBenchmark: false, demoId: null, selfTest: false, search: '?foo=1' }), true)

  assert.equal(shouldShowStartScreen({ isBenchmark: true, demoId: null, selfTest: false, search: '' }), false)
  assert.equal(shouldShowStartScreen({ isBenchmark: false, demoId: 'zoo', selfTest: false, search: '' }), false)
  assert.equal(shouldShowStartScreen({ isBenchmark: false, demoId: 'tanwei', selfTest: false, search: '' }), false)
  assert.equal(shouldShowStartScreen({ isBenchmark: false, demoId: null, selfTest: true, search: '' }), false)
  assert.equal(shouldShowStartScreen({ isBenchmark: false, demoId: null, selfTest: false, search: '?skipStartScreen=1' }), false)
  assert.equal(shouldShowStartScreen({ isBenchmark: false, demoId: null, selfTest: false, search: '?a=1&skipStartScreen=1&b=2' }), false)
})

test('browser language cache reads missing state cleanly and persists explicit selections', () => {
  const storage = memoryStorage()
  assert.equal(readSavedLanguage(storage), null)

  // Unrelated route keys alone do not count as explicit Unity start-screen confirmation.
  const routeOnly = memoryStorage({ [`${LANGUAGE_STORAGE_KEY}.zh-CN`]: 'en' })
  assert.equal(readSavedLanguage(routeOnly), null)

  writeSavedLanguage(storage, 'en')
  assert.equal(readSavedLanguage(storage), 'en')
  assert.equal(storage.peek(START_SCREEN_LANGUAGE_KEY), 'en')
  assert.equal(storage.peek(`${LANGUAGE_STORAGE_KEY}.zh-CN`), 'en')
  assert.equal(storage.peek(`${LANGUAGE_STORAGE_KEY}.en`), 'en')

  writeSavedLanguage(storage, 'zh-CN')
  assert.equal(readSavedLanguage(storage), 'zh-CN')

  const invalid = memoryStorage({ [START_SCREEN_LANGUAGE_KEY]: 'ja-JP' })
  assert.equal(readSavedLanguage(invalid), null)
  assert.equal(normalizeCachedLanguage('en-US'), 'en')
  assert.equal(normalizeCachedLanguage('zh-Hans'), 'zh-CN')
  assert.equal(normalizeCachedLanguage('fr'), null)
})

test('parseHostPreferencesPayload distinguishes first-run from saved cache and parses autosave summary', () => {
  assert.deepEqual(parseHostPreferencesPayload(null), {
    hasSavedLanguage: false,
    language: null,
    steamLanguage: null,
    hasAutosave: false,
    autosaveName: '',
    autosaveNameEn: '',
  })

  assert.deepEqual(
    parseHostPreferencesPayload({
      hasSavedLanguage: false,
      language: '',
      steamLanguage: 'en',
      hasAutosave: false,
    }),
    {
      hasSavedLanguage: false,
      language: null,
      steamLanguage: 'en',
      hasAutosave: false,
      autosaveName: '',
      autosaveNameEn: '',
    },
  )

  assert.deepEqual(
    parseHostPreferencesPayload({
      hasSavedLanguage: true,
      language: 'zh-CN',
      steamLanguage: 'en',
      hasAutosave: true,
      autosaveName: '珠江新城',
      autosaveNameEn: 'Zhujiang New Town',
    }),
    {
      hasSavedLanguage: true,
      language: 'zh-CN',
      steamLanguage: 'en',
      hasAutosave: true,
      autosaveName: '珠江新城',
      autosaveNameEn: 'Zhujiang New Town',
    },
  )
})

test('START_SCREEN_SHOTS cycles Tanwei day/night and Tianhe Park demo-video flythroughs', () => {
  assert.deepEqual([...START_SCREEN_DEMOS], ['tanwei', 'tianhe'])
  assert.equal(nextShowcaseDemo('tanwei'), 'tianhe')
  assert.equal(nextShowcaseDemo('tianhe'), 'tanwei')
  assert.equal(nextShowcaseDemo('zoo'), 'tanwei')

  assert.deepEqual(
    START_SCREEN_SHOTS.map(s => s.id),
    ['tanwei-day', 'tanwei-night', 'tianhe-platform', 'tianhe-concourse'],
  )
  const tanweiTimes = new Set(START_SCREEN_SHOTS.filter(s => s.demoId === 'tanwei').map(s => s.simTimeSeconds))
  assert.equal(tanweiTimes.size, 2, 'Tanwei showcase shots use 2 distinct times of day (day and night)')
  assert.equal(nextShowcaseShot('tanwei-day').id, 'tanwei-night')
  assert.equal(nextShowcaseShot('tanwei-night').id, 'tianhe-platform')
  assert.equal(nextShowcaseShot('tianhe-concourse').id, 'tanwei-day')
})

test('hasSettingsChanged detects edits across display, graphics, audio, and control preferences', () => {
  const base = {
    language: 'zh-CN',
    theme: 'blueprint',
    uiScale: 1,
    uiScaleCustom: false,
    volumes: { master: 1, effects: 0.65, ambient: 0.45, music: 0.1 },
    musicPaused: false,
    edgeScrolling: true,
    shareStats: true,
    modelDetail: 'high',
    upscaling: 'native',
    antialiasing: 'msaa4',
  }
  assert.equal(hasSettingsChanged(base, { ...base, volumes: { ...base.volumes } }), false)
  assert.equal(hasSettingsChanged(base, { ...base, language: 'en' }), true)
  assert.equal(hasSettingsChanged(base, { ...base, theme: 'studio' }), true)
  assert.equal(hasSettingsChanged(base, { ...base, modelDetail: 'balanced' }), true)
  assert.equal(hasSettingsChanged(base, { ...base, upscaling: 'quality' }), true)
  assert.equal(hasSettingsChanged(base, { ...base, antialiasing: 'smaa' }), true)
  assert.equal(hasSettingsChanged(base, { ...base, volumes: { ...base.volumes, master: 0.5 } }), true)
})

test('resolveUnityEscapeAction preserves active gestures/picks, switches tools to select, clears selection, then triggers main menu', () => {
  // Active C# drag/carry gesture stops immediately.
  assert.equal(resolveUnityEscapeAction({
    hostCancelled: true,
    hasPickDraft: true,
    tool: 'block',
    hasSelection: true,
    canReturnToStart: true,
  }), 'noop')

  // Armed eyedropper pick cancels pick next.
  assert.equal(resolveUnityEscapeAction({
    hostCancelled: false,
    hasPickDraft: true,
    tool: 'module',
    hasSelection: false,
    canReturnToStart: true,
  }), 'cancel-pick')

  // Any non-select tool returns to the select tool.
  assert.equal(resolveUnityEscapeAction({
    hostCancelled: false,
    hasPickDraft: false,
    tool: 'block',
    hasSelection: false,
    canReturnToStart: true,
  }), 'select-tool')
  assert.equal(resolveUnityEscapeAction({
    hostCancelled: false,
    hasPickDraft: false,
    tool: 'paint',
    hasSelection: true,
    canReturnToStart: true,
  }), 'select-tool')

  // In select tool with an active selection, Escape clears selection first.
  assert.equal(resolveUnityEscapeAction({
    hostCancelled: false,
    hasPickDraft: false,
    tool: 'select',
    hasSelection: true,
    canReturnToStart: true,
  }), 'clear-selection')

  // In select tool with nothing selected, Escape prompts return to main menu.
  assert.equal(resolveUnityEscapeAction({
    hostCancelled: false,
    hasPickDraft: false,
    tool: 'select',
    hasSelection: false,
    canReturnToStart: true,
  }), 'return-to-start')

  // Blocked states (benchmark / already on start screen) stay noop.
  assert.equal(resolveUnityEscapeAction({
    hostCancelled: false,
    hasPickDraft: false,
    tool: 'select',
    hasSelection: false,
    canReturnToStart: false,
  }), 'noop')
})

test('unityLoading fences commits by command id so stale background showcase commits never dismiss an active load', () => {
  resetUnityLoadingState()
  assert.equal(shouldDismissLoadingForCommit('any'), true)

  showUnityLoading({ title: 'Loading', detail: 'Please wait' })
  bindUnityLoadingCommand('cmd-new-1')
  assert.equal(shouldDismissLoadingForCommit(null), false)
  assert.equal(shouldDismissLoadingForCommit('cmd-old-showcase'), false)
  assert.equal(shouldDismissLoadingForCommit('cmd-new-1'), true)

  // Rejecting an unrelated earlier command keeps the active load fenced.
  dismissUnityLoadingForReject('cmd-old-showcase')
  assert.equal(shouldDismissLoadingForCommit('cmd-old-showcase'), false)
  assert.equal(shouldDismissLoadingForCommit('cmd-new-1'), true)

  // Rejecting the awaited command clears the fence cleanly.
  dismissUnityLoadingForReject('cmd-new-1')
  assert.equal(shouldDismissLoadingForCommit(null), true)

  // Dismissing clears the fence as well.
  showUnityLoading({ title: 'Loading', detail: 'Please wait' }, { commandId: 'cmd-demo-2' })
  assert.equal(shouldDismissLoadingForCommit('cmd-other'), false)
  dismissUnityLoadingSoon()
  assert.equal(shouldDismissLoadingForCommit('cmd-other'), true)
  resetUnityLoadingState()
})

test('Unity start screen and expanded settings page keep pure-DOM controls, required actions, and C# cache wiring', () => {
  const startSource = readFileSync(join(repo, 'game/src/unity-ui/UnityStartScreen.tsx'), 'utf8')
  const settingsSource = readFileSync(join(repo, 'game/src/app/StartScreenSettings.tsx'), 'utf8')
  const creditsSource = readFileSync(join(repo, 'game/src/app/StartScreenCredits.tsx'), 'utf8')
  const mainSource = readFileSync(join(repo, 'game/src/unity-ui/main.tsx'), 'utf8')
  const prefsCs = readFileSync(join(repo, 'unity/Assets/StationDesigner/Runtime/App/StationPreferencesStore.cs'), 'utf8')
  const presenterCs = readFileSync(join(repo, 'unity/Assets/StationDesigner/Runtime/App/StationDesktopUiPresenter.cs'), 'utf8')
  const programCs = readFileSync(join(repo, 'tools/unity-editor-ui/Program.cs'), 'utf8')

  // Required menu actions and first-run language selection.
  assert.match(startSource, /data-start-view="language"/)
  assert.match(startSource, /data-language-choice="zh-CN"/)
  assert.match(startSource, /data-language-choice="en"/)
  assert.match(startSource, /data-start-action="new-station"/)
  assert.match(startSource, /data-start-action="load-station"/)
  assert.match(startSource, /data-start-action="view-demo"/)
  assert.match(startSource, /data-start-action="settings"/)
  assert.match(startSource, /data-start-action="credits"/)
  assert.match(startSource, /<StartScreenCredits\b/)
  assert.match(creditsSource, /Erikaze/)
  assert.match(creditsSource, /data-start-action="credits-back"/)
  assert.match(startSource, /prefs\.get/)
  assert.match(startSource, /prefs\.setLanguage/)
  assert.match(startSource, /startScreen\.set/)

  // Expanded Settings list with Confirm & Back buttons and pure-DOM controls (no native <select> or <input type="color">).
  assert.match(settingsSource, /data-start-action="settings-back"/)
  assert.match(settingsSource, /data-start-action="settings-confirm"/)
  assert.match(settingsSource, /data-setting="language"/)
  assert.match(settingsSource, /data-setting="ui-theme"/)
  assert.match(settingsSource, /data-setting="ui-scale"/)
  assert.match(settingsSource, /data-setting="model-detail"/)
  assert.match(settingsSource, /data-setting="upscaling"/)
  assert.match(settingsSource, /data-setting="antialiasing"/)
  assert.match(settingsSource, /data-setting="edge-scrolling"/)
  assert.match(settingsSource, /data-setting="share-stats"/)
  assert.match(settingsSource, /data-setting="audio-master"/)
  assert.match(settingsSource, /data-setting="music-toggle"/)
  assert.match(settingsSource, /onSyncPreferencesRef\.current\s*=\s*onSyncPreferences/, 'parent re-renders must never re-run unmount revertToSnapshot')
  assert.match(startSource, /const syncStartPreferences = useCallback/, 'UnityStartScreen passes a stable onSyncPreferences callback')
  assert.doesNotMatch(settingsSource, /<select\b/, 'desktop offscreen WebView2 overlay cannot capture native OS <select> popups')
  assert.doesNotMatch(settingsSource, /type="color"/, 'desktop offscreen WebView2 overlay cannot capture native OS color pickers')

  // Shell & presenter guards: never overwrite autosave or prompt unsaved close while on Start Screen, and bypass on --self-test.
  assert.match(mainSource, /shouldShowStartScreen\(/)
  assert.match(mainSource, /if \(activeStartScreen\)/)
  assert.match(prefsCs, /public const string FileName = "preferences\.json"/)
  assert.match(prefsCs, /Application\.persistentDataPath/)
  assert.match(presenterCs, /host\.InStartScreen/)
  assert.match(presenterCs, /StationPreferencesStore\.TryReadSavedLanguage/)
  assert.match(programCs, /html\.metro-overlay \.unityStartViewport/)
  assert.match(programCs, /window\.__metroSelfTest = true/)

  // Start screen styles cover all three UI themes (Blueprint default, Night/site, Studio).
  const cssSource = readFileSync(join(repo, 'game/src/app/start-screen.css'), 'utf8')
  assert.match(cssSource, /\.startTitleBlock\b/)
  assert.match(cssSource, /\.startMenuBtn::after\b/)
  assert.match(cssSource, /:root\[data-ui-theme="site"\] \.startScreenRoot\b/)
  assert.match(cssSource, /:root\[data-ui-theme="site"\] \.startMenuBtnPrimary/)
  assert.match(cssSource, /:root\[data-ui-theme="studio"\] \.startScreenRoot\b/)
  assert.match(cssSource, /:root\[data-ui-theme="studio"\] \.startChoiceBtn\.on\b/)

  // TopBar back-to-main button, save-first return dialog, and non-leaking Escape chain.
  const topBarSource = readFileSync(join(repo, 'game/src/app/windows/topbar/TopBar.tsx'), 'utf8')
  const appShellSource = readFileSync(join(repo, 'game/src/app/windows/AppShell.tsx'), 'utf8')
  const pointerRouterCs = readFileSync(join(repo, 'unity/Assets/StationDesigner/Runtime/App/StationPointerRouter.cs'), 'utf8')
  assert.match(topBarSource, /data-action="back-to-start"/)
  assert.match(topBarSource, /host\?\.returnToStartScreen/)
  assert.match(appShellSource, /e\.repeat \|\| st\.timePanel \|\| st\.chartsPanel/)
  assert.match(mainSource, /resolveUnityEscapeAction\(/)
  assert.match(mainSource, /dialogTestId="return-to-start"/)
  assert.match(mainSource, /stationBridge\.send\('edit\.select', \{ moduleId: '' \}\)/)
  assert.match(pointerRouterCs, /StationEditHost\.Ensure\(\)\.Preview\?\.ClearSelection\(\);/)

  // Every station/menu/benchmark load transition uses the unified loading screen controller.
  assert.match(mainSource, /enterStartScreenWithLoading/)
  assert.match(mainSource, /openBenchmarkWithLoading/)
  assert.match(mainSource, /showUnityLoading\(copy\)/)
  assert.match(mainSource, /shouldDismissLoadingForCommit\(snapshot\.lastCommitId\)/)
  assert.match(mainSource, /loading_new_station_title/)
  assert.match(mainSource, /loading_returning_main_title/)
  assert.match(mainSource, /loading_benchmark_title/)
  assert.match(startSource, /dismissUnityLoadingSoon\(\)/)
  assert.match(startSource, /startShowcaseProgress/)

  // Leaving the start screen must not leak stale pre-adoption activeZ/view toggles into an in-flight station load.
  assert.doesNotMatch(mainSource, /previousLevel\s*=\s*Number\.NaN/, 'leaving start screen must not arm a spurious view.set level=0')
  assert.match(mainSource, /if \(startScreenActive \|\| adoptedStoreEpoch < 0\) return/)
  assert.doesNotMatch(startSource, /stationBridge\.send\('view\.set'/, 'leaveStartScreen must not echo stale pre-load Zustand view flags')
})
