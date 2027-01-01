// Game bootstrap. Kept in its own module so the mobile gate and lightweight
// start screen in main.tsx can render without downloading Three.js or station
// JSONs: this file is imported only when entering the 3D editor, lab, or benchmark.

import { useCallback, useState } from 'react'
import type { Root } from 'react-dom/client'
import { App } from './App.tsx'
import { UiErrorBoundary } from './UiErrorBoundary.tsx'
import { Lab } from './Lab.tsx'
import { initSim, resetStateForStation, useStore } from './store.ts'
import { toData } from '../build/model.ts'
import { AUTOSAVE_INTERVAL_MS, readAutosaveEntry, watchAutosave } from './autosave.ts'
import { demoStationForPath, gamePathFor } from './demoRoute.ts'
import { isBenchmarkPath } from './languageRoute.ts'
import { startGlobalStats } from './globalStats.ts'
import { BenchmarkRoute } from './benchmark/BenchmarkRoute.tsx'
import { initUiTheme } from './uiTheme.ts'
import { initUiScale } from './uiScale.ts'
import { openingLevel } from './openingLevel.ts'
import { forgetDocumentCaches } from '../sim/documentCaches.ts'
import { WebStartScreen } from './WebStartScreen.tsx'
import { CloseConfirmDialog } from './CloseConfirmDialog.tsx'
import { showGameLoading, showGameLoadingCopy } from './gameLoading.ts'
import { t, translate } from '../sim/i18n.ts'
import { useLanguage } from './i18n.ts'
import type { ExampleStationId } from '../data/exampleStationIds.ts'
import type { StartSettingsPreferencesPatch } from './StartScreenSettings.tsx'

export type WebLaunchIntent =
  | { kind: 'autosave' }
  | { kind: 'new' }
  | { kind: 'save'; text: string }
  | { kind: 'demo'; id: ExampleStationId }

const path = location.pathname.replace(/\/+$/, '')
const isLab = path.endsWith('/lab')
const isBenchmark = isBenchmarkPath(location.pathname)

/**
 * The store on `window`, for driving the game from a console or a browser-driven
 * check (a headless run can set the tool, open a panel and read the document
 * back, which is how a layout or a hover bug gets reproduced without a human).
 * It is the live Zustand store, not a copy, so `getState()` reflects the game.
 */
declare global {
  interface Window {
    __metro?: typeof useStore
    /**
     * The live renderer, hung on `window` by `Viewport` for the same reason the
     * store is: a browser-driven check can aim its camera at a corner and
     * photograph what the game actually draws.
     */
    __scene?: import('../render/scene.ts').SceneRenderer
    __benchmarkScene?: import('../render/scene.ts').SceneRenderer
  }
}

let autosaveController: ReturnType<typeof watchAutosave> | null = null
let globalStatsStarted = false

function ensureAutosaveWatcher(): void {
  if (autosaveController) return
  try {
    const storage = window.localStorage
    const autosave = watchAutosave(useStore, storage)
    autosaveController = autosave
    window.setInterval(autosave.flush, AUTOSAVE_INTERVAL_MS)
    window.addEventListener('pagehide', autosave.flush)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') autosave.flush()
    })
  } catch { /* Storage access may be disabled; the game still opens normally. */ }
}

function restoreWebAutosaveIntoStore(): boolean {
  try {
    const restored = readAutosaveEntry(window.localStorage)
    if (!restored) return false
    const previous = useStore.getState().station
    useStore.setState({
      ...resetStateForStation(restored.state),
      station: restored.state,
      past: [],
      future: [],
      version: useStore.getState().version + 1,
      geometryVersion: useStore.getState().geometryVersion + 1,
      stationEpoch: useStore.getState().stationEpoch + 1,
      buildAxis: restored.buildAxis ?? 0,
      activeZ: openingLevel(restored.state, restored.activeLevel),
    })
    forgetDocumentCaches(previous.cells, previous.modules, restored.state.cells, restored.state.modules)
    const station = toData(useStore.getState().station)
    initSim(station, station.seed)
    return true
  } catch {
    return false
  }
}

function applyLaunchIntent(intent: WebLaunchIntent): { ok: boolean; error?: string } {
  const store = useStore.getState()
  if (intent.kind === 'autosave') {
    if (!restoreWebAutosaveIntoStore()) {
      store.newStation()
    }
    return { ok: true }
  }
  if (intent.kind === 'new') {
    store.newStation()
    return { ok: true }
  }
  if (intent.kind === 'demo') {
    store.loadReference(intent.id)
    return { ok: true }
  }
  const prevEpoch = store.stationEpoch
  store.loadFromText(intent.text)
  if (useStore.getState().stationEpoch === prevEpoch) {
    const notice = useStore.getState().notice
    return { ok: false, error: notice ? translate(notice) : t('start_load_failed') }
  }
  return { ok: true }
}

function syncStartPreferencesToStore(prefs: StartSettingsPreferencesPatch): void {
  const store = useStore.getState()
  if (store.edgeScrolling !== prefs.edgeScrolling) store.setEdgeScrolling(prefs.edgeScrolling)
  if (store.shareStats !== prefs.shareStats) store.setShareStats(prefs.shareStats)
  if (prefs.graphicsQuality && store.graphicsQualitySetting !== prefs.graphicsQuality) {
    store.setGraphicsQualitySetting(prefs.graphicsQuality)
  }
  if (prefs.upscalingMode && store.upscalingMode !== prefs.upscalingMode) {
    store.setUpscalingMode(prefs.upscalingMode)
  }
}

function WebGameShell({
  initialStartOpen,
  initialStartError,
}: {
  initialStartOpen: boolean
  initialStartError: string | null
}): React.ReactElement {
  useLanguage()
  const [startScreenOpen, setStartScreenOpen] = useState(initialStartOpen)
  const [startError, setStartError] = useState<string | null>(initialStartError)
  const [returnPromptOpen, setReturnPromptOpen] = useState(false)

  const enterStartScreen = useCallback((): void => {
    autosaveController?.flush()
    const store = useStore.getState()
    if (store.playing) store.setPlaying(false)
    if (store.selected !== null) store.select(null)
    if (store.timePanel) store.setTimePanel(false)
    if (store.chartsPanel) store.setChartsPanel(false)
    if (store.notice) store.setNotice(null)
    setReturnPromptOpen(false)
    setStartError(null)
    setStartScreenOpen(true)
    showGameLoading(false)
  }, [])

  const launchFromMenu = useCallback((title: string, detail: string, intent: WebLaunchIntent): void => {
    setStartError(null)
    showGameLoadingCopy(title, detail)
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const result = applyLaunchIntent(intent)
      if (!result.ok) {
        showGameLoading(false)
        setStartError(result.error ?? t('start_load_failed'))
        setStartScreenOpen(true)
        return
      }
      ensureAutosaveWatcher()
      setStartScreenOpen(false)
    }))
  }, [])

  if (startScreenOpen) {
    return (
      <WebStartScreen
        initialError={startError}
        onContinueAutosave={() => launchFromMenu(t('loading_autosave_title'), t('loading_autosave_detail'), { kind: 'autosave' })}
        onStartNew={() => launchFromMenu(t('loading_new_station_title'), t('loading_new_station_detail'), { kind: 'new' })}
        onLoadSaveText={text => launchFromMenu(t('loading_save_title'), t('loading_save_detail'), { kind: 'save', text })}
        onOpenDemo={id => launchFromMenu(t('loading_demo_title'), t('loading_demo_detail'), { kind: 'demo', id })}
        onSyncPreferences={syncStartPreferencesToStore}
      />
    )
  }

  return (
    <>
      <App onReturnToStartScreen={() => setReturnPromptOpen(true)} />
      <CloseConfirmDialog
        open={returnPromptOpen}
        saving={false}
        dialogTestId="return-to-start"
        title={t('return_to_main_title')}
        body={t('return_to_main_body')}
        discardLabel={t('return_without_saving')}
        saveAndContinueLabel={t('save_and_return')}
        onCancel={() => setReturnPromptOpen(false)}
        onQuitWithoutSaving={enterStartScreen}
        onSaveAndQuit={() => {
          useStore.getState().saveToFile()
          enterStartScreen()
        }}
      />
    </>
  )
}

export function renderGame(root: Root, intent?: WebLaunchIntent): void {
  if (!isLab && !isBenchmark) {
    initUiTheme()
    initUiScale()
  }

  let initialStartOpen = false
  let initialStartError: string | null = null

  if (intent) {
    const result = applyLaunchIntent(intent)
    if (!result.ok) {
      initialStartOpen = true
      initialStartError = result.error ?? t('start_load_failed')
      showGameLoading(false)
    } else {
      ensureAutosaveWatcher()
    }
  } else {
    // A demo link names its document (/game/zoo, /game/en/tanwei): it opens that
    // station whether or not this browser holds an autosave. The link is a start,
    // not a location — the URL becomes the plain game path, so a reload restores
    // what the player was building rather than throwing their edits away.
    const demo = isLab || isBenchmark ? null : demoStationForPath(location.pathname)
    if (demo) {
      useStore.getState().loadReference(demo)
      const url = new URL(location.href)
      url.pathname = gamePathFor(url.pathname)
      window.history.replaceState(null, '', url)
    }

    if (!isLab && !isBenchmark) {
      try {
        const storage = window.localStorage
        if (!demo) {
          const restored = readAutosaveEntry(storage)
          if (restored) {
            const previous = useStore.getState().station
            useStore.setState({
              ...resetStateForStation(restored.state),
              station: restored.state,
              buildAxis: restored.buildAxis ?? 0,
              activeZ: openingLevel(restored.state, restored.activeLevel),
            })
            forgetDocumentCaches(previous.cells, previous.modules, restored.state.cells, restored.state.modules)
          }
        }
        ensureAutosaveWatcher()
      } catch { /* Storage access may be disabled; the game still opens normally. */ }
    }

    // A demo link loaded its station (and its worker) above; a second `init` would
    // only build the same graph twice.
    if (!isLab && !demo) {
      const station = toData(useStore.getState().station)
      initSim(station, station.seed)
    }
  }

  root.render(
    <UiErrorBoundary onRecover={() => useStore.setState({ tool: 'select', selected: null })}>
      {isLab ? <Lab /> : isBenchmark ? <BenchmarkRoute /> : (
        <WebGameShell initialStartOpen={initialStartOpen} initialStartError={initialStartError} />
      )}
    </UiErrorBoundary>,
  )
  window.__metro = useStore

  // Anonymous totals: one five-minute collector and a pagehide beacon. It
  // resolves the stats Worker for this host, so the lab, benchmark, a local
  // production preview and a preview deployment without a stats API stay silent.
  if (!isLab && !isBenchmark && !globalStatsStarted) {
    globalStatsStarted = true
    startGlobalStats()
  }
}
