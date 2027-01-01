// Unity desktop player shell (plan 11). The station document, camera, clock and tool
// state live in C#; this file mounts the shared React UI over the Unity canvas
// and is the only place that translates UI intent into `stationBridge` commands.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { TfiHandDrag } from 'react-icons/tfi'
import { TbBulldozer } from 'react-icons/tb'
import { CgColorPicker } from 'react-icons/cg'
import { App } from '../app/windows/AppShell.tsx'
import { UiErrorBoundary } from '../app/UiErrorBoundary.tsx'
import { ViewCube } from '../app/ViewCube.tsx'
import type { ViewCubeAdapter } from '../app/ViewCubeAdapter.ts'
import { moduleLabel, resetToolsForStation, resetViewForStation, useStore } from '../app/store.ts'
import { getLanguage, initLanguage, useLanguage } from '../app/i18n.ts'
import { isBenchmarkPath } from '../app/languageRoute.ts'
import { msg, subscribeLanguage, t } from '../sim/i18n.ts'
import type { ExampleStationId } from '../data/reference-station.ts'
import {
  measurePosition,
  measureText,
  paintMeasureText,
  surfaceMeasureText,
  type CellsPayload,
  type PaintPayload,
  type SurfacePayload,
} from './pointerMeasure.ts'
import {
  bindUnityLoadingCommand,
  dismissUnityLoadingForReject,
  dismissUnityLoadingSoon,
  runWithUnityLoading,
  showUnityLoading,
  shouldDismissLoadingForCommit,
  type LoadingCopy,
} from './unityLoading.ts'
import { getUiTheme, initUiTheme, subscribeUiTheme } from '../app/uiTheme.ts'
import { getUiScale, initUiScale } from '../app/uiScale.ts'
import { demoStationForPath, gamePathFor } from '../app/demoRoute.ts'
import type {
  AntiAliasingMode,
  ModelDetailProfile,
  ModelDetailState,
  StationHost,
} from '../app/windows/StationHost.tsx'
import { openingLevel } from '../app/openingLevel.ts'
import { parse } from '../persistence/save.ts'
import { attachCanvasCameraGestures, attachViewStateBridge, createStationCameraPort, createUnityViewCubeAdapter, type ViewStateBridgeController } from './cameraAdapter.ts'
import { attachCanvasToolPointer } from './pointerInput.ts'
import { readSectionHot, syncViewportCanvasClasses, toolPointerPosition, type CustomToolCursor } from './viewportCursor.ts'
import { createToolAdapter, rightClaimedByTool, type ToolAdapter } from './toolAdapter.ts'
import { noticeKey, noticeText, type BuildOutcome } from './editNotices.ts'
import { UnityExplodedView } from './UnityExplodedView.tsx'
import { UnityWalkView } from './UnityWalkView.tsx'
import { UnityBenchmarkRoute } from './UnityBenchmarkRoute.tsx'
import { UnityStartScreen } from './UnityStartScreen.tsx'
import { resolveUnityEscapeAction, shouldShowStartScreen, writeSavedLanguage } from './startScreenState.ts'
import { adoptPickedFace, adoptPickedModule, adoptPickedSuspendedCeiling } from '../app/tools/PickTool.ts'
import { parseHostPick } from './pickAdoption.ts'
import { createSignFacePort } from './signFaceProvider.ts'
import { createPsdHeaderPort } from './psdHeaderProvider.ts'
import { createExitFacePort } from './exitFaceProvider.ts'
import { createCalligraphyFacePort } from './calligraphyFaceProvider.ts'
import { createTrainMarkPort } from './trainMarkProvider.ts'
import { createFloorMarkPort } from './floorMarkProvider.ts'
import { attachKeyboardNavigation } from './keyboardNavigation.ts'
import { applyUnityClock, bindSimulationPort, createSimulationPort, receiveHostState, simulationStoreActions } from './simulationAdapter.ts'
import { applyHostStatistics, createStatisticsAdapter } from './statisticsAdapter.ts'
import { readHostHistory, stationBridge } from './stationBridge.ts'
import type { StationSnapshot } from './stationBridge.ts'
import { applyStationDelta, seedStationCellIndex } from './stationDelta.ts'
import { CloseConfirmDialog } from './CloseConfirmDialog.tsx'
import { createLineSelectionTracker, type LineSelectionTracker } from './lineSelection.ts'
import { createCarriedMoveAdapter } from './carriedMoveAdapter.ts'
import { commitSignBoardsToHost, unityHostOwnsStation } from './signCommitAdapter.ts'
import { registerStationHostCommit } from '../app/stationHostBridge.ts'
import { beginPointerDrag } from '../app/pointerDrag.ts'
import { mountUnityAudio } from './unityAudio.ts'
import { buildSaveFileName, getDesktopFileBridge, openDesktopSaveFile, saveDesktopSaveFile } from './desktopFiles.ts'
import { attachDesktopTooltip } from './desktopTooltip.ts'
import '../calligraphyFonts.css'
import '../styles.css'
import '../app/start-screen.css'
import './unity-ui.css'

const number = (value: unknown, fallback: number): number => typeof value === 'number' && Number.isFinite(value) ? value : fallback
const text = (value: unknown): string | null => typeof value === 'string' && value.length > 0 ? value : null

function UnityViewport({ canvas, adapter }: { canvas: HTMLCanvasElement; adapter: ViewCubeAdapter }): React.ReactElement {
  const container = useRef<HTMLDivElement>(null)
  const pointerHostRef = useRef<HTMLSpanElement>(null)
  const lastPointerRef = useRef<{ clientX: number; clientY: number } | null>(null)
  const tool = useStore(s => s.tool)
  const sectionOn = useStore(s => s.cutaway && !s.hideSectionSurface)
  const explodedView = useStore(s => s.explodedView)
  const walkPhase = useStore(s => s.walkPhase)
  const followAgentId = useStore(s => s.followAgentId)
  const sectionHot = useSyncExternalStore(
    stationBridge.subscribe,
    () => readSectionHot(stationBridge.getSnapshot().state),
  )
  const [benchmarkActive, setBenchmarkActive] = useState(
    () => typeof document !== 'undefined' && document.body?.dataset?.metroBenchmarkActive === 'true',
  )
  const [customCursor, setCustomCursor] = useState<CustomToolCursor | null>(null)

  useEffect(() => {
    const onBenchmarkMode = (event: Event): void => {
      const detail = (event as CustomEvent<{ active?: boolean }>).detail
      setBenchmarkActive(detail?.active === true || document.body?.dataset?.metroBenchmarkActive === 'true')
    }
    window.addEventListener('metro:benchmark-mode', onBenchmarkMode)
    return () => { window.removeEventListener('metro:benchmark-mode', onBenchmarkMode) }
  }, [])

  useEffect(() => {
    const stage = container.current
    if (!stage) return
    canvas.classList.add('viewport')
    stage.appendChild(canvas)
    return () => {
      canvas.classList.remove('selectCursor', 'grab', 'toolPointer')
      const containerFallback = document.getElementById('unity-fullscreen-container')
      if (containerFallback) containerFallback.insertBefore(canvas, containerFallback.firstChild)
      else canvas.remove()
    }
  }, [canvas])

  useLayoutEffect(() => {
    const next = syncViewportCanvasClasses(canvas, {
      tool,
      sectionOn,
      sectionHot,
      explodedView,
      walkPhase,
      followAgentId,
      benchmarkActive,
    })
    setCustomCursor(prev => (prev === next ? prev : next))
  }, [canvas, tool, sectionOn, sectionHot, explodedView, walkPhase, followAgentId, benchmarkActive])

  useLayoutEffect(() => {
    const icon = pointerHostRef.current?.firstElementChild as HTMLElement | null
    if (!icon) return
    const pos = lastPointerRef.current
    if (!pos || !customCursor) {
      icon.style.display = 'none'
      return
    }
    const rect = container.current?.getBoundingClientRect() ?? canvas.getBoundingClientRect()
    const at = toolPointerPosition(pos.clientX, pos.clientY, rect, getUiScale())
    icon.style.left = `${at.left}px`
    icon.style.top = `${at.top}px`
    icon.style.display = ''
  }, [canvas, customCursor])

  useEffect(() => {
    const updateIcon = (clientX: number, clientY: number): void => {
      lastPointerRef.current = { clientX, clientY }
      const icon = pointerHostRef.current?.firstElementChild as HTMLElement | null
      if (!icon) return
      const rect = container.current?.getBoundingClientRect() ?? canvas.getBoundingClientRect()
      const at = toolPointerPosition(clientX, clientY, rect, getUiScale())
      icon.style.left = `${at.left}px`
      icon.style.top = `${at.top}px`
      icon.style.display = ''
    }
    const hideIcon = (): void => {
      lastPointerRef.current = null
      const icon = pointerHostRef.current?.firstElementChild as HTMLElement | null
      if (icon) icon.style.display = 'none'
    }
    const onMove = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') { hideIcon(); return }
      updateIcon(event.clientX, event.clientY)
    }
    const onLeave = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') return
      try { if (canvas.hasPointerCapture?.(event.pointerId)) return } catch { /* ignore */ }
      hideIcon()
    }
    canvas.addEventListener('pointermove', onMove, { passive: true })
    canvas.addEventListener('pointerenter', onMove, { passive: true })
    canvas.addEventListener('pointerdown', onMove, { passive: true })
    canvas.addEventListener('pointerleave', onLeave, { passive: true })
    return () => {
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerenter', onMove)
      canvas.removeEventListener('pointerdown', onMove)
      canvas.removeEventListener('pointerleave', onLeave)
    }
  }, [canvas])

  return (
    <>
      <div className="unityViewport" ref={container}><ViewCube adapter={adapter} /></div>
      <span ref={pointerHostRef} style={{ display: 'contents' }} aria-hidden="true">
        {customCursor === 'move' && (
          <TfiHandDrag className="movePointer" aria-hidden="true" style={{ display: 'none' }} />
        )}
        {customCursor === 'delete' && (
          <TbBulldozer className="deletePointer" aria-hidden="true" style={{ display: 'none' }} />
        )}
        {customCursor === 'pick' && (
          <CgColorPicker className="pickerPointer" aria-hidden="true" style={{ display: 'none' }} />
        )}
      </span>
    </>
  )
}

function UnityApp({ canvas, host, adapter, pickOpen }: { canvas: HTMLCanvasElement; host: StationHost; adapter: ViewCubeAdapter; pickOpen?: () => void }): React.ReactElement {
  return (
    <>
      <App
        viewport={<UnityViewport canvas={canvas} adapter={adapter} />}
        host={host}
        files={{ save: () => host.save(), open: document => host.openSave(document), pickOpen }}
      />
      <UnityExplodedView canvas={canvas} />
      <UnityWalkView canvas={canvas} />
    </>
  )
}

function UnityShellRoot({
  canvas,
  host,
  adapter,
  desktop,
  initialBenchmark,
  initialStartScreen,
  registerToggle,
  registerReturnPrompt,
  pickOpen,
  saveFile,
  continueAutosave,
  onClosePromptChange,
  onStartScreenChange,
}: {
  canvas: HTMLCanvasElement
  host: StationHost
  adapter: ViewCubeAdapter
  desktop: boolean
  initialBenchmark: boolean
  initialStartScreen: boolean
  registerToggle: (open: () => void) => void
  registerReturnPrompt: (open: () => void) => void
  pickOpen?: () => void
  saveFile: () => Promise<boolean>
  continueAutosave: () => void
  onClosePromptChange: (open: boolean) => void
  onStartScreenChange: (active: boolean) => void
}): React.ReactElement {
  useLanguage()
  const [benchmarkMode, setBenchmarkMode] = useState(initialBenchmark)
  const [startScreenOpen, setStartScreenOpen] = useState(initialStartScreen)
  const [benchmarkReturnToStart, setBenchmarkReturnToStart] = useState(false)
  const [closePromptOpen, setClosePromptOpen] = useState(false)
  const [closingSaveBusy, setClosingSaveBusy] = useState(false)
  const [returnPromptOpen, setReturnPromptOpen] = useState(false)
  const [returnSaveBusy, setReturnSaveBusy] = useState(false)
  const promptStateRef = useRef({ startScreenOpen, benchmarkMode, closePromptOpen, returnPromptOpen })
  promptStateRef.current = { startScreenOpen, benchmarkMode, closePromptOpen, returnPromptOpen }
  const enterStartScreenWithLoading = (): void => {
    runWithUnityLoading(
      { title: t('loading_returning_main_title'), detail: t('loading_returning_main_detail') },
      () => {
        const store = useStore.getState()
        if (store.selected !== null) store.select(null)
        if (store.walkPhase !== 'off') {
          stationBridge.send('walk.exit', { relocate: false })
          if (store.walkPhase === 'walking') store.exitWalkMode(false)
          else store.cancelWalkDrop()
        }
        if (store.timePanel) store.setTimePanel(false)
        if (store.chartsPanel) store.setChartsPanel(false)
        if (store.notice) store.setNotice(null)
        onStartScreenChange(true)
        setStartScreenOpen(true)
      },
    )
  }
  const openBenchmarkWithLoading = (fromStart: boolean): void => {
    runWithUnityLoading(
      { title: t('loading_benchmark_title'), detail: t('loading_benchmark_detail') },
      () => {
        document.body.dataset.metroBenchmarkActive = 'true'
        window.dispatchEvent(new CustomEvent('metro:benchmark-mode', { detail: { active: true } }))
        onStartScreenChange(false)
        setBenchmarkReturnToStart(fromStart)
        setReturnPromptOpen(false)
        setStartScreenOpen(false)
        setBenchmarkMode(true)
        dismissUnityLoadingSoon()
      },
    )
  }
  useEffect(() => {
    registerToggle(() => {
      openBenchmarkWithLoading(false)
    })
  }, [registerToggle])
  useEffect(() => {
    registerReturnPrompt(() => {
      const s = promptStateRef.current
      if (s.startScreenOpen || s.benchmarkMode || s.closePromptOpen || s.returnPromptOpen) return
      setReturnSaveBusy(false)
      setReturnPromptOpen(true)
    })
  }, [registerReturnPrompt])
  useEffect(() => {
    onStartScreenChange(startScreenOpen && !benchmarkMode)
  }, [startScreenOpen, benchmarkMode, onStartScreenChange])
  useEffect(() => {
    return stationBridge.onClosePrompt(open => {
      setClosingSaveBusy(false)
      if (open) setReturnPromptOpen(false)
      setClosePromptOpen(open)
    })
  }, [])
  useEffect(() => {
    onClosePromptChange(closePromptOpen || returnPromptOpen)
    return () => { onClosePromptChange(false) }
  }, [closePromptOpen, returnPromptOpen, onClosePromptChange])
  const cancelClosePrompt = (): void => {
    if (closingSaveBusy) return
    setClosePromptOpen(false)
    stationBridge.send('app.close.cancel', {})
  }
  const quitWithoutSaving = (): void => {
    if (closingSaveBusy) return
    setClosePromptOpen(false)
    stationBridge.send('app.close.quit', {})
  }
  const saveAndQuit = (): void => {
    if (closingSaveBusy) return
    setClosingSaveBusy(true)
    void saveFile().then(saved => {
      setClosingSaveBusy(false)
      if (saved) {
        setClosePromptOpen(false)
        stationBridge.send('app.close.quit', {})
      }
    }, () => {
      setClosingSaveBusy(false)
    })
  }
  const cancelReturnPrompt = (): void => {
    if (returnSaveBusy) return
    setReturnPromptOpen(false)
  }
  const confirmReturnToStartScreen = (): void => {
    if (returnSaveBusy) return
    setReturnPromptOpen(false)
    enterStartScreenWithLoading()
  }
  const saveAndReturnToStartScreen = (): void => {
    if (returnSaveBusy) return
    setReturnSaveBusy(true)
    void saveFile().then(saved => {
      setReturnSaveBusy(false)
      if (saved) {
        setReturnPromptOpen(false)
        enterStartScreenWithLoading()
      }
    }, () => {
      setReturnSaveBusy(false)
    })
  }
  const closeDialog = (
    <>
      <CloseConfirmDialog
        open={closePromptOpen}
        saving={closingSaveBusy}
        dialogTestId="close-confirm"
        onCancel={cancelClosePrompt}
        onQuitWithoutSaving={quitWithoutSaving}
        onSaveAndQuit={saveAndQuit}
      />
      <CloseConfirmDialog
        open={returnPromptOpen}
        saving={returnSaveBusy}
        dialogTestId="return-to-start"
        title={t('return_to_main_title')}
        body={t('return_to_main_body')}
        discardLabel={t('return_without_saving')}
        saveAndContinueLabel={t('save_and_return')}
        onCancel={cancelReturnPrompt}
        onQuitWithoutSaving={confirmReturnToStartScreen}
        onSaveAndQuit={saveAndReturnToStartScreen}
      />
    </>
  )
  const enterFromStartScreen = (copy: LoadingCopy, action: () => void): void => {
    // Cover the start screen immediately before React unmounts it so the editor
    // never flashes underneath while the target station is being built.
    showUnityLoading(copy)
    onStartScreenChange(false)
    setStartScreenOpen(false)
    action()
  }
  const openBenchmarkFromStartScreen = desktop
    ? (): void => { openBenchmarkWithLoading(true) }
    : undefined
  if (startScreenOpen && !benchmarkMode) {
    return (
      <>
        <UnityStartScreen
          canvas={canvas}
          host={host}
          desktop={desktop}
          onStartNew={() => enterFromStartScreen(
            { title: t('loading_new_station_title'), detail: t('loading_new_station_detail') },
            () => host.newStation(),
          )}
          onLoadSaveText={documentText => enterFromStartScreen(
            { title: t('loading_save_title'), detail: t('loading_save_detail') },
            () => host.openSave(documentText),
          )}
          onOpenDemo={(id: ExampleStationId) => enterFromStartScreen(
            { title: t('loading_demo_title'), detail: t('loading_demo_detail') },
            () => host.openDemo(id),
          )}
          onContinueAutosave={() => enterFromStartScreen(
            { title: t('loading_autosave_title'), detail: t('loading_autosave_detail') },
            () => continueAutosave(),
          )}
          onOpenBenchmark={openBenchmarkFromStartScreen}
        />
        {closeDialog}
      </>
    )
  }
  const unityApp = <UnityApp canvas={canvas} host={host} adapter={adapter} pickOpen={pickOpen} />
  if (!benchmarkMode) {
    return (
      <>
        {unityApp}
        {closeDialog}
      </>
    )
  }
  const exitBenchmark = (): void => {
    delete document.body.dataset.metroBenchmarkActive
    window.dispatchEvent(new CustomEvent('metro:benchmark-mode', { detail: { active: false } }))
    if (benchmarkReturnToStart) {
      setBenchmarkReturnToStart(false)
      setBenchmarkMode(false)
      enterStartScreenWithLoading()
      return
    }
    if (useStore.getState().station.cells.length === 0) {
      setBenchmarkMode(false)
      host.openDemo('zoo')
      return
    }
    runWithUnityLoading(
      { title: t('loading_returning_station_title'), detail: t('loading_returning_station_detail') },
      () => {
        setBenchmarkMode(false)
        dismissUnityLoadingSoon()
      },
    )
  }
  return (
    <>
      <UnityBenchmarkRoute canvas={canvas} app={unityApp} desktop={desktop} onExit={desktop ? exitBenchmark : undefined} />
      {closeDialog}
    </>
  )
}

let adoptedStoreRevision = -1
let adoptedStoreSession = ''
let adoptedStoreEpoch = -1
let activeLineSelection: LineSelectionTracker | null = null
let activeToolAdapter: ToolAdapter | null = null
let activeViewBridge: ViewStateBridgeController | null = null
let activeSyncAdoptedLevel: ((level: number) => void) | null = null
let activeResetTransientShell: (() => void) | null = null
let activeStartScreen = false

function readHostSection(state: Record<string, unknown>): { anchor: [number, number, number]; orientation: { azimuth: number }; offset: number } | null {
  const view = state.view as Record<string, unknown> | undefined
  const raw = view?.section as Record<string, unknown> | undefined
  if (!raw || !Array.isArray(raw.anchor) || raw.anchor.length < 3) return null
  const ax = raw.anchor[0], ay = raw.anchor[1], az = raw.anchor[2]
  if (typeof ax !== 'number' || typeof ay !== 'number' || typeof az !== 'number') return null
  const azimuth = typeof raw.azimuth === 'number' && Number.isFinite(raw.azimuth) ? raw.azimuth : 0
  const offset = typeof raw.offset === 'number' && Number.isFinite(raw.offset) ? raw.offset : 0
  return { anchor: [ax, ay, az], orientation: { azimuth }, offset }
}

function reconcileRailLineSelection(snapshot: StationSnapshot, lines: ReturnType<typeof useStore.getState>['station']['lines']): void {
  const tracker = activeLineSelection
  if (!tracker) return
  const result = tracker.reconcile({
    sessionId: snapshot.sessionId,
    stationEpoch: snapshot.stationEpoch,
    commitId: snapshot.lastCommitId ?? '',
    createdLineId: snapshot.lastCommitLineId ?? null,
    lines,
    currentRailLineId: useStore.getState().railLineId,
  })
  if (result.createdLine) {
    useStore.setState({
      railLineId: result.nextRailLineId,
      notice: msg('created_value_new_track_will_bind_automatically', result.createdLine.name),
    })
  } else if (result.changed) {
    useStore.setState({ railLineId: result.nextRailLineId })
  }
}

/**
 * Adopt a committed document or local delta into the shared store. The store is the
 * UI's view of the committed revision, never an edit buffer: full commits replace it
 * whole, and sequential local deltas patch only changed/removed records (plan 32 §F).
 */
function adopt(snapshot: StationSnapshot): void {
  if (snapshot.resyncNeeded) return
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const adoptionTarget = {
    commandId: snapshot.lastCommitId ?? '',
    sessionId: snapshot.sessionId,
    stationEpoch: snapshot.stationEpoch,
  }
  if (activeStartScreen) {
    // Background showcase demos render purely in Unity while the editor store is unmounted.
    // Skip parsing multi-MiB station JSON into Zustand and never touch autosave or
    // dismiss #game-loading ahead of `UnityStartScreen`'s preferences + frame handoff.
    adoptedStoreRevision = -1
    adoptedStoreEpoch = -1
    stationBridge.noteAdopted(snapshot.revision, 0, adoptionTarget)
    return
  }
  if (typeof snapshot.document === 'string' && snapshot.documentRevision === snapshot.revision) {
    const parsed = parse(snapshot.document)
    if (!parsed.ok) {
      dismissUnityLoadingForReject(snapshot.lastCommitId)
      useStore.getState().setNotice(document.documentElement.lang === 'en' ? 'Could not read the committed station.' : '无法读取已提交的车站。')
      stationBridge.noteAdoptionFailed({
        ...adoptionTarget,
        revision: snapshot.revision,
      }, 'invalid-document')
      return
    }
    seedStationCellIndex(parsed.state.cells)
    const state = snapshot.state
    const level = number(state.level, openingLevel(parsed.state, parsed.activeLevel))
    const buildAxis = number(state.buildAxis, parsed.buildAxis ?? 0)
    const speed = number(state.speed, 1)
    const running = state.playing === true || state.running === true || state.playing === 'true'
    const stationSwitched = adoptedStoreSession !== snapshot.sessionId || adoptedStoreEpoch !== snapshot.stationEpoch
    if (stationSwitched) {
      activeToolAdapter?.reset()
      activeResetTransientShell?.()
    }
    activeSyncAdoptedLevel?.(level)
    const hostSection = stationSwitched ? readHostSection(state) : null
    const applyAdopt = (): void => {
      useStore.setState({
        ...(stationSwitched
          ? {
              ...resetToolsForStation(parsed.state),
              ...resetViewForStation(),
              buildAxis,
              ...(hostSection ? { section: hostSection } : {}),
              selected: null,
              notice: null,
            }
          : {}),
        station: parsed.state,
        activeZ: level,
        speed,
        playing: running,
        stationEpoch: snapshot.stationEpoch,
      })
    }
    if (stationSwitched && activeViewBridge) activeViewBridge.runSuppressed(applyAdopt)
    else applyAdopt()
    adoptedStoreRevision = snapshot.revision
    adoptedStoreSession = snapshot.sessionId
    adoptedStoreEpoch = snapshot.stationEpoch
    reconcileRailLineSelection(snapshot, parsed.state.lines)
    // A demo link is a start, not a location: once the document is committed the
    // URL becomes the plain game path so a reload restores the player's station
    // (`app/demoRoute.ts`). Applied only after a successful commit.
    if (demoStationForPath(location.pathname) !== null) {
      const url = new URL(location.href)
      url.pathname = gamePathFor(url.pathname)
      window.history.replaceState(null, '', url)
    }
    if (shouldDismissLoadingForCommit(snapshot.lastCommitId)) {
      dismissUnityLoadingSoon()
    }
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now()
    stationBridge.noteAdopted(snapshot.revision, t1 - t0, adoptionTarget)
    return
  }

  const delta = snapshot.delta
  if (delta && delta.revision === snapshot.revision) {
    if (adoptedStoreSession !== snapshot.sessionId || adoptedStoreRevision !== delta.baseRevision) {
      stationBridge.resync()
      return
    }
    const prevStation = useStore.getState().station
    const nextStation = applyStationDelta(prevStation, delta)
    const state = snapshot.state
    const level = number(state.level, useStore.getState().activeZ)
    const speed = number(state.speed, 1)
    const running = state.playing === true || state.running === true || state.playing === 'true'
    useStore.setState({ station: nextStation, activeZ: level, speed, playing: running })
    adoptedStoreRevision = snapshot.revision
    reconcileRailLineSelection(snapshot, nextStation.lines)
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now()
    stationBridge.noteAdopted(snapshot.revision, t1 - t0, adoptionTarget)
    return
  }

  if (adoptionTarget.commandId) {
    stationBridge.noteAdoptionFailed({
      ...adoptionTarget,
      revision: snapshot.revision,
    }, 'missing-document')
  }
}

/**
 * The one mounted Unity shell. Plan 29 §4: two React trees over the same player would each
 * draw a ViewCube and a depth rail — two chips with two different `activeZ` values over one
 * selected tick — so a second mount replaces the previous tree instead of stacking on it.
 */
let activeShell: { element: HTMLElement; unmount: () => void } | null = null

export function mountUnityUI(element: HTMLElement, canvas: HTMLCanvasElement): () => void {
  if (activeShell) {
    const previous = activeShell
    activeShell = null
    try { previous.unmount() } catch { /* the old tree may already be detaching */ }
  }
  const isBenchmark = isBenchmarkPath(location.pathname)
  if (isBenchmark) document.body.dataset.metroBenchmarkActive = 'true'
  else delete document.body.dataset.metroBenchmarkActive
  const desktopOverlay = Boolean((window as unknown as { __metroDesktopOverlay?: boolean }).__metroDesktopOverlay) ||
    document.documentElement.classList.contains('metro-overlay')
  const selfTest = Boolean((window as unknown as { __metroSelfTest?: boolean }).__metroSelfTest)
  const demo = isBenchmark ? null : demoStationForPath(location.pathname)
  const initialStartScreen = shouldShowStartScreen({
    isBenchmark,
    demoId: demo,
    selfTest,
    search: location.search,
  })
  let startScreenActive = initialStartScreen
  activeStartScreen = initialStartScreen
  if (desktopOverlay) {
    ;(window as unknown as { __metro?: typeof useStore }).__metro = useStore
  }
  const detachDesktopTooltip = desktopOverlay
    ? attachDesktopTooltip({ getScale: getUiScale })
    : () => {}
  const desktopFiles = getDesktopFileBridge()
  initLanguage()
  if (!isBenchmark || desktopOverlay) {
    initUiTheme()
    initUiScale()
  }
  const unmountAudio = isBenchmark && !desktopOverlay ? () => {} : mountUnityAudio()
  // C# answers through the desktop bridge, which dispatches this event with the
  // reply JSON; the transport stays outside the reducer so it can be tested.
  // Sign artwork requests travel on the same event and are answered here, so a
  // PNG never enters the document reducer (`signFaceProvider.ts`). PSD header
  // panels (RCA 15 §5) take the same route through their own painter, for the
  // same reason. Street exit/guidepost plates (plan 16 §5.3) are the third kind,
  // and station-name inscriptions (plan 30 §4) the fourth: their glyphs are the
  // six approved hands in `sim/calligraphyFonts.ts`, not Unity's one scene font.
  const signFaces = createSignFacePort()
  const psdHeaders = createPsdHeaderPort()
  const exitFaces = createExitFacePort()
  const calligraphyFaces = createCalligraphyFacePort()
  const trainMarks = createTrainMarkPort()
  const floorMarks = createFloorMarkPort()
  const onState = (event: Event): void => {
    const detail = (event as CustomEvent<string>).detail
    let parsed: unknown = detail
    if (typeof detail === 'string') {
      try { parsed = JSON.parse(detail) } catch { return }
    }
    if (signFaces.receive(parsed)) return
    if (psdHeaders.receive(parsed)) return
    if (exitFaces.receive(parsed)) return
    if (calligraphyFaces.receive(parsed)) return
    if (trainMarks.receive(parsed)) return
    if (floorMarks.receive(parsed)) return
    stationBridge.receiveObject(parsed)
  }
  window.addEventListener('metro:station-state', onState)
  let openDesktopBenchmark: (() => void) | null = null
  let openReturnToStartPrompt: (() => void) | null = null
  let startupCancelled = false
  let localStore: Storage | null = null
  try { localStore = typeof localStorage !== 'undefined' ? localStorage : null } catch { localStore = null }
  const lineSelection = createLineSelectionTracker()
  activeLineSelection = lineSelection
  let cachedHistory = readHostHistory(stationBridge.getSnapshot())
  const getHostHistory = (): { canUndo: boolean; canRedo: boolean } => {
    const next = readHostHistory(stationBridge.getSnapshot())
    if (next.canUndo !== cachedHistory.canUndo || next.canRedo !== cachedHistory.canRedo) {
      cachedHistory = next
    }
    return cachedHistory
  }
  const sendHistoryStep = (type: 'edit.undo' | 'edit.redo'): void => {
    // Fence rapid undo/redo by stationEpoch rather than strict expectedRevision so 10 Hz
    // Ctrl+Z bursts pipeline cleanly without tripping revision-mismatch resync storms (plan 43 §1.2).
    stationBridge.send(type, {})
  }
  const saveStationFile = async (): Promise<boolean> => {
    const downloadText = (docText: string, stationName: string): void => {
      const blob = new Blob([docText], { type: 'application/json;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = buildSaveFileName(stationName)
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      useStore.getState().setNotice(msg('saved'))
    }
    const exportDocument = async (docText: string, stationName: string, savedRevision: number): Promise<boolean> => {
      if (desktopFiles) {
        return saveDesktopSaveFile(desktopFiles, {
          english: document.documentElement.lang === 'en',
          stationName,
          docText,
          onSaved: () => {
            useStore.getState().setNotice(msg('saved'))
            stationBridge.send('station.save', { markSaved: true, savedRevision })
          },
          onError: () => {
            useStore.getState().setNotice(msg('station_save_failed'))
          },
        })
      }
      downloadText(docText, stationName)
      stationBridge.send('station.save', { markSaved: true, savedRevision })
      return true
    }
    const snapshot = stationBridge.getSnapshot()
    const name = text(snapshot.state.name) ?? useStore.getState().station.name ?? 'station'
    const targetRevision = snapshot.revision
    try {
      const docText = await stationBridge.readCommittedDocument({ fresh: true })
      if (!docText) throw new Error('No committed document')
      const latestSnap = stationBridge.getSnapshot()
      const savedRevision = latestSnap.documentRevision === latestSnap.revision ? latestSnap.revision : targetRevision
      return await exportDocument(docText, name, savedRevision)
    } catch {
      useStore.getState().setNotice(msg('station_save_failed'))
      return false
    }
  }
  const host: StationHost = {
    desktop: desktopOverlay,
    openBenchmark: desktopOverlay ? () => { openDesktopBenchmark?.() } : undefined,
    returnToStartScreen: (!isBenchmark || desktopOverlay) ? () => { openReturnToStartPrompt?.() } : undefined,
    undo: () => { sendHistoryStep('edit.undo') },
    redo: () => { sendHistoryStep('edit.redo') },
    getHistory: getHostHistory,
    subscribeHistory: listener => stationBridge.subscribe(listener),
    modelDetail: (() => {
      let cached: ModelDetailState | null = null
      const parseModelDetail = (result: Record<string, unknown>): ModelDetailState => {
        const applied = result.profile
        const resolved = result.resolvedProfile
        const autoProfile = result.autoProfile
        const isProfile = (v: unknown): v is ModelDetailProfile => v === 'ultra' || v === 'high' || v === 'balanced' || v === 'low'
        if (applied === 'auto' && isProfile(resolved)) {
          cached = { setting: 'auto', resolved, autoResolved: isProfile(autoProfile) ? autoProfile : resolved }
          return cached
        }
        if (isProfile(applied)) {
          const concrete = isProfile(resolved) ? resolved : applied
          cached = { setting: applied, resolved: concrete, autoResolved: isProfile(autoProfile) ? autoProfile : undefined }
          return cached
        }
        throw new Error('Invalid model detail reply')
      }
      return async profile => {
        if (profile === undefined) {
          const result = await stationBridge.request('graphics.get')
          return parseModelDetail(result)
        }
        const targetResolved = profile === 'auto' ? cached?.autoResolved : profile
        if (targetResolved && cached && targetResolved === cached.resolved) {
          const result = await stationBridge.request('graphics.set', { profile })
          return parseModelDetail(result)
        }
        return await new Promise<ModelDetailState>((resolve, reject) => {
          runWithUnityLoading(
            { title: t('loading_model_detail_title'), detail: t('loading_model_detail_detail') },
            () => {
              void stationBridge
                .request('graphics.set', { profile }, { timeoutMs: 60_000 })
                .then(result => {
                  dismissUnityLoadingSoon()
                  try {
                    resolve(parseModelDetail(result))
                  } catch (error) {
                    reject(error)
                  }
                }, error => {
                  dismissUnityLoadingSoon()
                  reject(error)
                })
            },
            { maxMs: 65_000 },
          )
        })
      }
    })(),
    upscaling: async mode => {
      const result = mode === undefined
        ? await stationBridge.request('graphics.get')
        : await stationBridge.request('graphics.set', { upscaling: mode })
      const applied = result.upscaling
      if (applied === 'native' || applied === 'ultra' || applied === 'quality' || applied === 'balanced' || applied === 'performance') return applied
      throw new Error('Invalid upscaling reply')
    },
    antialiasing: async mode => {
      const result = mode === undefined
        ? await stationBridge.request('graphics.get')
        : await stationBridge.request('graphics.set', { antialiasing: mode })
      const applied = result.antialiasing
      const resolved = result.resolvedAntialiasing
      const autoAa = result.autoAntialiasing
      const isMode = (v: unknown): v is AntiAliasingMode => v === 'off' || v === 'fxaa' || v === 'smaa' || v === 'msaa2' || v === 'msaa4'
      if (applied === 'auto' && isMode(resolved)) {
        return { setting: 'auto', resolved, autoResolved: isMode(autoAa) ? autoAa : resolved }
      }
      if (isMode(applied)) {
        const concrete = isMode(resolved) ? resolved : applied
        return { setting: applied, resolved: concrete, autoResolved: isMode(autoAa) ? autoAa : undefined }
      }
      throw new Error('Invalid antialiasing reply')
    },
    newStation: () => {
      startupCancelled = true
      runWithUnityLoading(
        { title: t('loading_new_station_title'), detail: t('loading_new_station_detail') },
        () => {
          stationBridge.send('station.new', undefined, {
            beforeSend: ({ id }) => {
              bindUnityLoadingCommand(id)
            },
            onCancel: id => {
              dismissUnityLoadingForReject(id)
            },
          })
        },
      )
    },
    openDemo: id => {
      startupCancelled = true
      runWithUnityLoading(
        { title: t('loading_demo_title'), detail: t('loading_demo_detail') },
        () => {
          stationBridge.send('station.openDemo', { id }, {
            beforeSend: ({ id: cmdId }) => {
              bindUnityLoadingCommand(cmdId)
            },
            onCancel: cmdId => {
              dismissUnityLoadingForReject(cmdId)
            },
          })
        },
      )
    },
    openSave: documentText => {
      startupCancelled = true
      runWithUnityLoading(
        { title: t('loading_save_title'), detail: t('loading_save_detail') },
        () => {
          stationBridge.send('station.open', { document: documentText }, {
            beforeSend: ({ id: cmdId }) => {
              bindUnityLoadingCommand(cmdId)
            },
            onCancel: cmdId => {
              dismissUnityLoadingForReject(cmdId)
            },
          })
        },
      )
    },
    save: () => {
      void saveStationFile()
    },
  }
  const pickDesktopOpen = desktopFiles
    ? (): void => {
        void openDesktopSaveFile(desktopFiles, {
          english: document.documentElement.lang === 'en',
          onOpen: documentText => host.openSave(documentText),
          onError: () => {
            useStore.getState().setNotice(
              document.documentElement.lang === 'en' ? 'Could not read the save file.' : '无法读取存档文件。',
            )
          },
        })
      }
    : undefined
  const continueAutosave = (): void => {
    startupCancelled = true
    runWithUnityLoading(
      { title: t('loading_autosave_title'), detail: t('loading_autosave_detail') },
      () => {
        bindUnityLoadingCommand(null)
        stationBridge.send('station.restoreAutosave', {})
      },
    )
  }
  // Tool and level intent travel as session-scoped commands; neither edits the
  // document, so neither carries an expected revision. The typed adapter owns the
  // canonical names and the whole settings payload: the host resolves a ghost from the
  // same palette id / turn / cut mode the rail is showing (`toolAdapter.ts`, plan 27 §2).
  const toolAdapter = createToolAdapter({
    read: () => useStore.getState(),
    send: (tool, settings) => {
      if (startScreenActive || adoptedStoreEpoch < 0) return
      stationBridge.send('tool.set', { tool, settings })
    },
    subscribe: listener => useStore.subscribe(listener),
    applyHostTool: tool => { useStore.getState().setTool(tool) },
  })
  activeToolAdapter = toolAdapter
  let previousLevel = useStore.getState().activeZ
  activeSyncAdoptedLevel = (level: number) => { previousLevel = level }
  const unsubscribeLevel = useStore.subscribe(state => {
    if (startScreenActive || adoptedStoreEpoch < 0) return
    if (state.activeZ === previousLevel) return
    previousLevel = state.activeZ
    stationBridge.send('view.set', { key: 'level', value: state.activeZ })
  })
  const stopAdopting = stationBridge.onCommit(adopt)
  let lastReject = stationBridge.getSnapshot().rejects.at(-1)
  const unsubscribeRejects = stationBridge.subscribe(() => {
    const currentSnap = stationBridge.getSnapshot()
    lineSelection.syncFence(currentSnap.sessionId, currentSnap.stationEpoch)
    const latest = currentSnap.rejects.at(-1)
    if (!latest || latest === lastReject) return
    lastReject = latest
    lineSelection.noteReject(latest.id)
    if (latest.type === 'station.open' || latest.type === 'station.openDemo' || latest.type === 'station.new' || latest.type === 'station.resync' || latest.type === 'station.restoreAutosave') {
      if (startScreenActive) return
      dismissUnityLoadingForReject(latest.id)
      const english = document.documentElement.lang === 'en'
      if (latest.type === 'station.open' || latest.type === 'station.restoreAutosave') {
        useStore.getState().setNotice(english ? 'Could not read the save file.' : '无法读取存档文件。')
      } else if (latest.type === 'station.openDemo') {
        useStore.getState().setNotice(english ? 'Could not open the example station.' : '无法打开示例车站。')
      }
    } else if (latest.type.startsWith('sim.')) {
      // The host refused a transport command (`no-session`, `unsupported-speed`, …):
      // say so, because the button that sent it otherwise looks like it did nothing.
      const english = document.documentElement.lang === 'en'
      useStore.getState().setNotice(english
        ? `The simulation refused that command (${latest.code}).`
        : `仿真拒绝了该操作（${latest.code}）。`)
    } else if (latest.code === 'revision-mismatch' || (latest.code === 'stale-revision' && !latest.type.startsWith('pointer.'))) {
      // Never trigger a 17 MB full-document resync on transient pointer stale-revision rejects;
      // genuine revision-mismatch edits coalesce through stationBridge.resync()'s in-flight guard (plan 43 §1.2).
      stationBridge.resync()
    } else if (latest.reason && /^(sign\.|road\.|face\.|tool\.|edit\.)/.test(latest.type)) {
      // An edit verb the player drove was refused, and the host said why: surface its
      // sentence rather than leaving the control that sent it looking inert. Camera and
      // view refusals during the first commit are the shell's own early sends, not the
      // player's, so they stay silent.
      useStore.getState().setNotice(latest.reason)
    }
  })
  const existing = stationBridge.getSnapshot()
  if (existing.revision >= 0) adopt(existing)

  let closePromptOpen = false
  // One camera port owns canvas gestures, the ViewCube and Ctrl+H, so the C#
  // camera never sees the same pointer event twice (`cameraAdapter.ts`).
  const cameraPort = createStationCameraPort()
  const cameraAdapter = createUnityViewCubeAdapter(cameraPort)
  // The committed tool can claim the secondary mouse button (the block brush digs with it);
  // the host publishes that as `state.rightClaim`, and both canvas owners read the one value
  // so a right press is never delivered to the camera and the tool (`pointerInput.ts`).
  const rightClaimed = (): boolean => rightClaimedByTool(stationBridge.getSnapshot().state.rightClaim)
  const detachCanvas = attachCanvasCameraGestures(canvas, cameraPort, {
    blocked: () => startScreenActive || closePromptOpen || document.body.dataset.metroBenchmarkLocked === 'true' || useStore.getState().explodedView || useStore.getState().walkPhase === 'walking' || useStore.getState().followAgentId !== null,
    claimsRight: rightClaimed,
  })
  // The tool pointer stream, on the same canvas and with the same capture rule: a press on a
  // React panel never reaches it. C# resolves one hit per event and dispatches a release to
  // the gesture owner recorded at the press.
  // The pointer's drag size label (`cells.measure`). C# publishes the footprint badge for a
  // live cell plan; this chip is the only part that draws it, so the rule lives in
  // `pointerMeasure.ts` and the player sees the size it is dragging.
  const measureChip = document.createElement('div')
  measureChip.className = 'metro-measure-chip'
  measureChip.hidden = true
  ;(canvas.parentElement ?? canvas).appendChild(measureChip)
  let pointerAt = { clientX: 0, clientY: 0 }
  const trackPointer = (event: PointerEvent): void => {
    pointerAt = { clientX: event.clientX, clientY: event.clientY }
  }
  canvas.addEventListener('pointermove', trackPointer, { passive: true })
  const showMeasure = (
    cells: CellsPayload | null,
    surface: SurfacePayload | null = null,
    paint: PaintPayload | null = null,
  ): void => {
    const english = document.documentElement.lang === 'en'
    const lang = english ? 'en' : 'zh'
    const label = surfaceMeasureText(surface, lang) || paintMeasureText(paint, lang) || measureText(cells, lang)
    if (!label) { measureChip.hidden = true; return }
    const at = measurePosition(pointerAt.clientX, pointerAt.clientY, canvas.getBoundingClientRect())
    measureChip.textContent = label
    measureChip.style.left = `${at.left}px`
    measureChip.style.top = `${at.top}px`
    measureChip.hidden = false
  }
  const detachPointer = attachCanvasToolPointer(canvas, undefined, {
    blocked: () => {
      if (startScreenActive || closePromptOpen) return true
      const state = useStore.getState()
      if (document.body.dataset.metroBenchmarkLocked === 'true') return true
      return state.explodedView || state.walkPhase !== 'off' || state.signEditorFor !== null || state.signComposing || state.followAgentId !== null
    },
    claimsRight: rightClaimed,
  })
  // WASD and Ctrl+Q/E are the two keys the Three viewport's own scene owns; in the
  // Unity player they become held intents on the bridge, and the C# rig integrates
  // them (`keyboardNavigation.ts`). Space, plain Q/E, Ctrl+H and every tool key stay
  // with `AppShell`'s single handler, so no key has two owners.
  const detachKeyboard = attachKeyboardNavigation(cameraPort, {
    blocked: () => {
      if (startScreenActive || closePromptOpen) return true
      const state = useStore.getState()
      if (document.body.dataset.metroBenchmarkLocked === 'true') return true
      return state.explodedView || state.walkPhase === 'walking' || state.signEditorFor !== null || state.signComposing || state.followAgentId !== null
    },
  })
  // The 视图 folder, section controls and overlays are store state; this bridge
  // turns their changes into `view.set` commands (level is sent above, and
  // `UnityExplodedView` owns `exploded.open` / `exploded.close`).
  const detachView = attachViewStateBridge(cameraPort, {
    forwardExploded: false,
    onController: controller => { activeViewBridge = controller },
  })
  let stopEyeDrag: (() => void) | null = null
  let acknowledgedEye: number | null = null
  const detachEyeState = stationBridge.subscribe(() => {
    const state = useStore.getState()
    const view = stationBridge.getSnapshot().state.view as { followPassenger?: number } | undefined
    if (state.followAgentId !== null && view?.followPassenger === state.followAgentId) {
      acknowledgedEye = state.followAgentId
    } else if (state.followAgentId !== null && acknowledgedEye === state.followAgentId && view?.followPassenger === -1) {
      state.endPassengerView()
    }
    if (useStore.getState().followAgentId === null) {
      acknowledgedEye = null
      stopEyeDrag?.()
    }
  })
  const exitEye = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || useStore.getState().followAgentId === null) return
    event.preventDefault()
    event.stopImmediatePropagation()
    useStore.getState().endPassengerView()
  }
  const beginEyeDrag = (event: PointerEvent): void => {
    if (event.button !== 0 || stopEyeDrag || useStore.getState().followAgentId === null) return
    let lastX = event.clientX
    let lastY = event.clientY
    stopEyeDrag = beginPointerDrag(event, {
      capture: canvas,
      updateOnUp: false,
      onMove: (clientX, clientY) => {
        if (useStore.getState().followAgentId === null) {
          stopEyeDrag?.()
          return
        }
        const dx = clientX - lastX
        const dy = clientY - lastY
        lastX = clientX
        lastY = clientY
        if (dx === 0 && dy === 0) return
        cameraPort.send({ type: 'camera.orbit', payload: { dx, dy } })
      },
      onEnd: () => { stopEyeDrag = null },
    })
  }
  window.addEventListener('keydown', exitEye, true)
  canvas.addEventListener('pointerdown', beginEyeDrag)

  // The session clock is C#'s; the store mirrors it so the time panels print the
  // player's time and the controls send `sim.*` instead of a worker message.
  const previousActions = useStore.getState()
  const simulationPort = createSimulationPort({
    send: command => { stationBridge.send(command.type, command.payload) },
  })
  useStore.setState(simulationStoreActions(simulationPort, useStore))
  // Bound before the first render so the shared playback controls can disable what
  // this host cannot honour instead of binding a click that is only dropped.
  bindSimulationPort(simulationPort)
  // The clock and its capabilities arrive as one `state` payload: a clock without the
  // transport flags made Play and every speed button dead (plan 13 §1).
  const applyClock = (): void => {
    const clock = receiveHostState(simulationPort, stationBridge.getSnapshot().state)
    if (!clock) { simulationPort.disconnect(); return }
    applyUnityClock(useStore, clock)
  }
  const unsubscribeClock = stationBridge.subscribe(applyClock)
  applyClock()

  const statisticsAdapter = createStatisticsAdapter(useStore, {
    requestHistory: query => stationBridge.request('stats.history', query),
  })
  const applyStatistics = (): void => {
    applyHostStatistics(statisticsAdapter, stationBridge.getSnapshot())
  }
  const unsubscribeStatistics = stationBridge.subscribe(applyStatistics)
  const stopResyncStatistics = stationBridge.onCommit(committed => {
    applyHostStatistics(statisticsAdapter, committed, { resync: true })
  })
  applyStatistics()

  // The committed tool is C#'s (plan 11 A6). A `tool.set` that arrives from outside the
  // rail (a verifier, the desktop presenter, a second client) must move the shell's store
  // too, otherwise a delayed adoption (the eyedropper arming the rail) re-asserts its old
  // tool and silently overrides the host between a command and the pointer event it was
  // meant for. The adapter guards the echo, so the adoption never replaces the host's own
  // settings.
  const syncHostTool = (): void => {
    toolAdapter.adoptHostTool(stationBridge.getSnapshot().state.tool)
  }
  const unsubscribeHostTool = stationBridge.subscribe(syncHostTool)
  syncHostTool()

  // The C# pointer router publishes its selection and its eyedropper result in
  // `state.edit`. Adopting them through the same store actions the 选择/吸取 tools use
  // keeps the inspector and the Unity picking on one selection, and arms the rail with
  // the tile `paletteIdForModule` names for the picked record — the TypeScript mapping
  // stays the one owner of "which tile placed this piece".
  let lastSelection = ''
  let lastPick = ''
  let lastPaintPick = ''
  let lastNotice = ''
  activeResetTransientShell = () => {
    lastSelection = ''
    lastPick = ''
    lastPaintPick = ''
    lastNotice = ''
    acknowledgedEye = null
    stopEyeDrag?.()
    measureChip.hidden = true
  }
  const adoptEdit = (): void => {
    const state = stationBridge.getSnapshot().state
    const edit = state.edit as Record<string, unknown> | null | undefined
    showMeasure(
      (edit?.cells as CellsPayload | null | undefined) ?? null,
      (edit?.surface as SurfacePayload | null | undefined) ?? null,
      (edit?.paint as PaintPayload | null | undefined) ?? null,
    )
    if (!edit) return
    // The pointer router's **build outcome** (`state.edit.notice`, plan 28 §4): a press the
    // surface refused, a click that deliberately changed nothing, or a stale gesture. The host
    // sends a code; the shell owns the player's language (`editNotices.ts`). One notice per
    // distinct outcome, so a held pointer over awkward geometry is not a toast storm.
    const outcome = (edit.notice as BuildOutcome | null | undefined) ?? null
    const outcomeKey = noticeKey(outcome)
    if (outcomeKey && outcomeKey !== lastNotice) {
      lastNotice = outcomeKey
      const english = document.documentElement.lang === 'en'
      const sentence = noticeText(outcome, english ? 'en' : 'zh-CN')
      if (sentence) useStore.getState().setNotice(sentence)
    } else if (!outcomeKey) {
      lastNotice = ''
    }
    const kind = typeof edit.selectionKind === 'string' ? edit.selectionKind : ''
    const key = typeof edit.selectionKey === 'string' ? edit.selectionKey : ''
    const label = typeof edit.selectionLabel === 'string' ? edit.selectionLabel : ''
    if (kind === 'staff' && key) {
      const rawRole = typeof edit.selectionRole === 'string' ? edit.selectionRole : label
      const role = (rawRole === 'security' || rawRole === 'ticketing' || rawRole === 'driver' ||
        rawRole === 'store' || rawRole === 'office' || rawRole === 'mechanic' || rawRole === 'cleaner')
        ? rawRole : 'security'
      const moving = Boolean(edit.selectionMoving)
      const staffSel = `${kind}|${key}|${role}|${moving ? '1' : '0'}`
      if (staffSel !== lastSelection) {
        lastSelection = staffSel
        useStore.getState().select({ kind: 'staff', key, role, moving, label: msg(`staff_role_${role}`) })
      }
    } else if ((kind === 'module' || kind === 'cell' || kind === 'agent') && key) {
      if (`${kind}|${key}` !== lastSelection) {
        lastSelection = `${kind}|${key}`
        const selectedMod = kind === 'module' ? useStore.getState().station.modules.find((m) => m.id === key) : undefined
        useStore.getState().select({ kind, key, label: kind === 'agent' ? msg('passenger_value', Number(key)) : kind === 'module' ? moduleLabel(selectedMod ?? label) : label })
      }
    } else if (lastSelection) {
      lastSelection = ''
      useStore.getState().select(null)
    }
    const parsedPick = parseHostPick(edit.pick as Record<string, unknown> | null | undefined)
    if (parsedPick.kind !== 'none' && parsedPick.key !== lastPick) {
      lastPick = parsedPick.key
      // Only arm the rail while the eyedropper is still the committed tool: a pick result
      // that arrives after the player (or the presenter) moved on must not drag the tool
      // back to 设备 / 材质. Selection already arrived through `edit.selectionKey` above.
      if (useStore.getState().tool === 'pick') {
        if (parsedPick.kind === 'module') {
          const picked = useStore.getState().station.modules.find(module => module.id === parsedPick.moduleId)
          if (picked) {
            adoptPickedModule(picked, { select: false })
          }
        } else if (parsedPick.kind === 'ceiling') {
          adoptPickedSuspendedCeiling(parsedPick.cell, { select: false })
        } else if (parsedPick.kind === 'face') {
          adoptPickedFace(parsedPick.cell, parsedPick.finish, { select: false })
        }
      }
    } else if (parsedPick.kind === 'none') {
      lastPick = ''
    }
    // The 材质 brush's 取色 is the host's: `state.edit.paintPick` carries the finish of the face
    // the player eyedropped, and only while the brush is still armed with the eyedropper — a
    // late result must not drag the moulding brush back into pick mode.
    const paintPick = edit.paintPick as Record<string, unknown> | null | undefined
    const pickedFinish = paintPick && typeof paintPick.finish === 'string' ? paintPick.finish : ''
    const paintKey = pickedFinish ? `${pickedFinish}|${String(paintPick?.cell ?? '')}` : ''
    if (paintKey && paintKey !== lastPaintPick) {
      lastPaintPick = paintKey
      const tools = useStore.getState()
      if (tools.tool === 'paint' && tools.paintMode === 'pick' && pickedFinish) {
        tools.setPaintFinish(pickedFinish as never)
        tools.resumePaintMode()
      }
    } else if (!paintKey) {
      lastPaintPick = ''
    }
  }
  const unsubscribeEdit = stationBridge.subscribe(adoptEdit)
  adoptEdit()

  // Synchronize the active UI theme (`blueprint` / `site` / `studio`) to Unity's main
  // viewport void colour and fog on mount and on every Settings theme switch (plan 37 §6.2).
  const sendUiTheme = (): void => {
    stationBridge.send('view.set', { key: 'theme', value: getUiTheme() })
  }
  const unsubscribeTheme = subscribeUiTheme(sendUiTheme)
  if (!isBenchmark || desktopOverlay) sendUiTheme()

  // Persist explicit in-game language toggles into the local preferences cache file.
  // While the start screen is active, `UnityStartScreen` and `StartScreenSettings` own
  // explicit commits so draft previews never clobber the cache.
  let persistedInGameLang = getLanguage()
  const unsubscribeInGameLanguage = subscribeLanguage(() => {
    queueMicrotask(() => {
      if (startScreenActive || isBenchmark) return
      const next = getLanguage()
      if (next === persistedInGameLang) return
      persistedInGameLang = next
      writeSavedLanguage(localStore, next)
      if (stationBridge.getSnapshot().ready) {
        stationBridge.send('prefs.setLanguage', { language: next })
      }
    })
  })

  // Ask the host for its station once the player registers: start-screen routes let
  // `UnityStartScreen` coordinate preferences + background showcase demos; demo deep links
  // and benchmark routes dispatch directly.
  if (!initialStartScreen) {
    queueMicrotask(() => {
      if (startupCancelled) return
      if (isBenchmark) {
        stationBridge.send('benchmark.mode', { active: true })
      } else if (demo !== null) {
        stationBridge.send('station.openDemo', { id: demo })
      } else {
        stationBridge.send('station.resync')
      }
    })
  }

  const handleStartScreenChange = (active: boolean): void => {
    startScreenActive = active
    activeStartScreen = active
    if (active) {
      adoptedStoreEpoch = -1
      measureChip.hidden = true
    } else {
      persistedInGameLang = getLanguage()
      previousLevel = useStore.getState().activeZ
    }
  }

  const recoverUi = (): void => {
    useStore.setState({
      tool: 'select',
      selected: null,
      curtainWidth: 2,
      curtainHeight: 4,
      escalatorDir: 'up',
      railDir: 'up',
      liftStyle: 'glass',
      balustradeStyle: 'glass',
      gateDoor: 'lane',
      gateDir: 'both',
      psdEndHeight: 'half',
      hangerLength: 4,
      roadWidth: 6,
      roadDirection: 'two-way',
    })
    stationBridge.send('edit.cancel', {})
  }
  const root = createRoot(element)
  root.render(
    <UiErrorBoundary canvas={canvas} onRecover={recoverUi}>
      <UnityShellRoot
        canvas={canvas}
        host={host}
        adapter={cameraAdapter}
        desktop={desktopOverlay}
        initialBenchmark={isBenchmark}
        initialStartScreen={initialStartScreen}
        registerToggle={open => { openDesktopBenchmark = open }}
        registerReturnPrompt={open => { openReturnToStartPrompt = open }}
        pickOpen={pickDesktopOpen}
        saveFile={saveStationFile}
        continueAutosave={continueAutosave}
        onClosePromptChange={open => { closePromptOpen = open }}
        onStartScreenChange={handleStartScreenChange}
      />
    </UiErrorBoundary>,
  )
  // The committed snapshot is the player's public state; automated checks read it
  // instead of scraping the DOM, and can drive the station through the same port
  // the UI uses.
  ;(window as unknown as { __metroStationBridge?: typeof stationBridge }).__metroStationBridge = stationBridge
  // The sign editor's ✓ commits through the host while this shell owns the station;
  // the app registers no such port on its own (plan 11 F3 / `app/stationHostBridge.ts`).
  // The same port carries the document verbs whose only writer is the host (plan 27 §4), so
  // Ctrl+Z/Y, Delete and Escape reach the one edit history instead of a shadow store copy.
  const sendRevisionedEdit = (type: string, payload: Record<string, unknown>): boolean => {
    const rev = stationBridge.getSnapshot().revision
    stationBridge.send(type, payload, rev >= 0 ? { expectedRevision: rev } : {})
    return true
  }
  const carriedMoveAdapter = createCarriedMoveAdapter({
    getSnapshot: () => stationBridge.getSnapshot(),
    subscribe: listener => stationBridge.subscribe(listener),
    ownsStation: () => unityHostOwnsStation(),
    getLanguage: () => getLanguage(),
  })
  let escapeInFlight = false
  registerStationHostCommit({
    ownsStation: () => unityHostOwnsStation(),
    commitSignBoards: (moduleId, boards) => commitSignBoardsToHost(moduleId, boards),
    commitExit: (moduleId, patch) => {
      // Patching one exit module's name/inRate/open in place pipelines cleanly without strict
      // expectedRevision (like edit.undo/edit.redo), so back-to-back renames, open toggles,
      // 60 Hz slider drags, or clicking away onto the canvas never trip revision-mismatch.
      stationBridge.send('edit.exit', { moduleId, ...patch })
      return true
    },
    commitCityStyle: city => sendRevisionedEdit('edit.city', { city }),
    commitSkyStyle: (skyStyle) => sendRevisionedEdit('edit.skyStyle', { skyStyle }),
    commitStationName: (name, nameEn) => sendRevisionedEdit('edit.rename', { name, nameEn }),
    commitLevelBase: levelBase => sendRevisionedEdit('edit.levelBase', { levelBase }),
    commitFloors: floors => sendRevisionedEdit('edit.floors', { floors }),
    commitAddLine: direction => {
      const snap = stationBridge.getSnapshot()
      let queuedAdd = false
      stationBridge.send(
        'edit.line.add',
        direction ? { direction } : {},
        {
          ...(snap.revision >= 0 ? { expectedRevision: snap.revision } : {}),
          beforeSend: ({ id, queued }) => {
            queuedAdd = queued
            if (queued) lineSelection.reserveAdd(id)
          },
          beforeDispatch: ({ id, sessionId, stationEpoch }) => {
            if (queuedAdd) lineSelection.bindAdd(id, sessionId, stationEpoch)
            else lineSelection.trackAdd(id, sessionId, stationEpoch)
          },
          onCancel: id => {
            lineSelection.noteReject(id)
          },
        },
      )
      return true
    },
    commitRemoveLine: lineId => sendRevisionedEdit('edit.line.remove', { lineId }),
    commitUpdateLine: (lineId, patch) => sendRevisionedEdit('edit.line.update', { lineId, patch }),
    commitLiftDoorSide: (moduleId, z, side) => sendRevisionedEdit('edit.lift.doors', { moduleId, z, side }),
    commitSwitchRunDirection: moduleId => sendRevisionedEdit('edit.run.reverse', { moduleId }),
    commitSwitchRoadDirection: moduleId => sendRevisionedEdit('edit.road.reverse', { moduleId }),
    commitRegenRail: trackId => sendRevisionedEdit('edit.rail.regen', { trackId }),
    commitCrossoverSwitch: (trackId, crossed) => sendRevisionedEdit('edit.rail.switch', { trackId, crossed }),
    commitSetPlatformDirection: (trackId, direction) => sendRevisionedEdit('edit.rail.direction', { trackId, direction }),
    commitBridgeRailing: (trackId, railing) => sendRevisionedEdit('edit.rail.railing', { trackId, railing }),
    commitRailCatenaryStyle: (trackId, catenaryStyle) => sendRevisionedEdit('edit.rail.catenary', { trackId, catenaryStyle }),
    commitBridgeStopper: (trackId, stopper) => sendRevisionedEdit('edit.rail.stopper', { trackId, stopper }),
    commitRailTrackBed: (trackId, trackBed) => sendRevisionedEdit('edit.rail.trackBed', { trackId, trackBed }),
    commitPlatformDoorSides: (trackId, alightSide, boardSide) => sendRevisionedEdit('edit.rail.doorSides', { trackId, alightSide, boardSide }),
    startMove: moduleId => {
      stationBridge.send('edit.move.start', { moduleId })
      return true
    },
    undo: () => { sendHistoryStep('edit.undo'); return true },
    redo: () => { sendHistoryStep('edit.redo'); return true },
    deleteSelection: () => {
      const state = stationBridge.getSnapshot().state
      const edit = state.edit as Record<string, unknown> | null | undefined
      const kind = typeof edit?.selectionKind === 'string' ? edit.selectionKind : ''
      const key = typeof edit?.selectionKey === 'string' ? edit.selectionKey : ''
      if (!key) return false
      if (kind === 'module') {
        stationBridge.send('edit.delete', { moduleId: key })
        return true
      }
      if (kind === 'cell') {
        const parts = key.split(',').map(value => Number(value))
        if (parts.length !== 3 || parts.some(value => !Number.isFinite(value))) return false
        stationBridge.send('edit.delete', { cell: parts, singleCell: true })
        return true
      }
      return false
    },
    cancelGesture: () => {
      if (useStore.getState().walkPhase !== 'off') return true
      if (escapeInFlight) return true
      const snap = useStore.getState()
      const draft = snap.pickDraft
      const prevTool = snap.tool
      const prevSelected = snap.selected
      escapeInFlight = true
      void stationBridge.request<{ cancelled?: boolean }>('edit.cancel', {}).then(({ cancelled }) => {
        escapeInFlight = false
        const state = useStore.getState()
        const action = resolveUnityEscapeAction({
          hostCancelled: Boolean(cancelled),
          hasPickDraft: Boolean(draft && state.pickDraft === draft),
          tool: prevTool,
          hasSelection: prevSelected !== null || state.selected !== null,
          canReturnToStart: !startScreenActive && !closePromptOpen && document.body.dataset.metroBenchmarkActive !== 'true',
        })
        if (action === 'cancel-pick') {
          state.cancelPick()
        } else if (action === 'select-tool') {
          if (state.tool === prevTool) state.setTool('select')
        } else if (action === 'clear-selection') {
          state.select(null)
          stationBridge.send('edit.select', { moduleId: '' })
        } else if (action === 'return-to-start') {
          openReturnToStartPrompt?.()
        }
      }).catch(() => {
        escapeInFlight = false
      })
      return true
    },
    confirmMove: () => {
      const edit = stationBridge.getSnapshot().state.edit as Record<string, unknown> | undefined
      if (!edit?.carried) return false
      stationBridge.send('edit.move.confirm', {})
      return true
    },
    rotateCarried: () => {
      const edit = stationBridge.getSnapshot().state.edit as Record<string, unknown> | undefined
      if (!edit?.carried) return false
      stationBridge.send('edit.rotate', { delta: -1 })
      return true
    },
    cycleCarriedLightPosition: () => {
      const edit = stationBridge.getSnapshot().state.edit as Record<string, unknown> | undefined
      const state = useStore.getState()
      const light = edit?.carried && state.station.modules.some(module => module.id === edit.carried && module.type === 'light')
      if (!light) return false
      stationBridge.send('edit.move.lightPosition', {})
      return true
    },
    getCarriedMove: () => carriedMoveAdapter.getCarriedMove(),
    subscribeCarriedMove: listener => carriedMoveAdapter.subscribeCarriedMove(listener),
  })
  const unmount = (): void => {
    if (activeShell !== null && activeShell.unmount === unmount) activeShell = null
    startupCancelled = true
    if (activeLineSelection === lineSelection) activeLineSelection = null
    lineSelection.clear()
    if (activeToolAdapter === toolAdapter) activeToolAdapter = null
    activeViewBridge = null
    activeSyncAdoptedLevel = null
    activeResetTransientShell = null
    adoptedStoreEpoch = -1
    activeStartScreen = false
    unsubscribeInGameLanguage()
    unsubscribeTheme()
    registerStationHostCommit(null)
    stopAdopting()
    unmountAudio()
    unsubscribeRejects()
    toolAdapter.dispose()
    unsubscribeLevel()
    unsubscribeClock()
    stopResyncStatistics()
    unsubscribeStatistics()
    statisticsAdapter.disconnect()
    unsubscribeEdit()
    unsubscribeHostTool()
    bindSimulationPort(null)
    useStore.setState({
      setPlaying: previousActions.setPlaying, setSpeed: previousActions.setSpeed,
      restartSim: previousActions.restartSim, seekToDate: previousActions.seekToDate,
      seekToTimeOfDay: previousActions.seekToTimeOfDay,
    })
    window.removeEventListener('metro:station-state', onState)
    signFaces.dispose()
    psdHeaders.dispose()
    exitFaces.dispose()
    calligraphyFaces.dispose()
    trainMarks.dispose()
    floorMarks.dispose()
    detachCanvas()
    detachPointer()
    detachDesktopTooltip()
    canvas.removeEventListener('pointermove', trackPointer)
    measureChip.remove()
    detachKeyboard()
    detachView()
    detachEyeState()
    stopEyeDrag?.()
    window.removeEventListener('keydown', exitEye, true)
    canvas.removeEventListener('pointerdown', beginEyeDrag)
    cameraAdapter.dispose()
    cameraPort.dispose()
    root.unmount()
    stationBridge.unregister()
    const notice = text(stationBridge.getSnapshot().state.message)
    if (notice) useStore.getState().setNotice(notice)
  }
  activeShell = { element, unmount }
  return unmount
}

export { stationBridge }
