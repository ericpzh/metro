import { useCallback, useEffect, useRef, useState } from 'react'
import { FaFolderOpen, FaGear, FaMapLocationDot, FaPlay, FaPlus } from 'react-icons/fa6'
import { IoLanguageSharp } from 'react-icons/io5'
import type { ExampleStationId } from '../data/reference-station.ts'
import { EXAMPLE_STATIONS } from '../app/windows/topbar/exampleStations.ts'
import { getLanguage, setLanguage, useLanguage } from '../app/i18n.ts'
import { useStore } from '../app/store.ts'
import { dismissUnityLoadingSoon, showUnityLoading } from './unityLoading.ts'
import { parse } from '../persistence/save.ts'
import { t, tForLanguage, translate, type Language } from '../sim/i18n.ts'
import type { StationHost } from '../app/windows/StationHost.tsx'
import { getDesktopFileBridge, openDesktopSaveFile } from './desktopFiles.ts'
import { stationBridge } from './stationBridge.ts'
import { readValidAutosaveText } from './webglAutosave.ts'
import { StartScreenSettings } from './StartScreenSettings.tsx'
import {
  START_SCREEN_SHOTS,
  START_SCREEN_SIM_SPEED,
  nextShowcaseDemo,
  nextShowcaseShot,
  parseHostPreferencesPayload,
  readWebGlSavedLanguage,
  writeWebGlSavedLanguage,
  type StartScreenShot,
} from './startScreenState.ts'

type StartView = 'booting' | 'language' | 'menu' | 'demos' | 'settings'

interface AutosaveInfo {
  name: string
  nameEn: string
  webglDocument?: string
}

export interface UnityStartScreenProps {
  canvas: HTMLCanvasElement
  host: StationHost
  desktop: boolean
  onStartNew: () => void
  onLoadSaveText: (documentText: string) => void
  onOpenDemo: (id: ExampleStationId) => void
  onContinueAutosave: (webglDocument?: string) => void
  onOpenBenchmark?: () => void
}

function getLocalStorageSafe(): Storage | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null } catch { return null }
}

function waitForBridgeReady(signal: { cancelled: boolean }): Promise<boolean> {
  return new Promise(resolve => {
    if (signal.cancelled) { resolve(false); return }
    if (stationBridge.getSnapshot().ready) { resolve(true); return }
    const unsubscribe = stationBridge.subscribe(() => {
      if (signal.cancelled) { unsubscribe(); resolve(false); return }
      if (stationBridge.getSnapshot().ready) {
        unsubscribe()
        resolve(true)
      }
    })
  })
}

function waitForDemoCommit(
  demoId: ExampleStationId,
  minRevision: number,
  minRejectCount: number,
  signal: { cancelled: boolean },
  timeoutMs = 35_000,
): Promise<boolean> {
  return new Promise(resolve => {
    if (signal.cancelled) { resolve(false); return }
    let settled = false
    let timer = 0
    const finish = (ok: boolean): void => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      unsubscribe()
      resolve(ok)
    }
    const check = (): void => {
      if (signal.cancelled) { finish(false); return }
      const snap = stationBridge.getSnapshot()
      if (snap.revision > minRevision && snap.sourceId === demoId) {
        finish(true)
        return
      }
      for (let i = minRejectCount; i < snap.rejects.length; i++) {
        if (snap.rejects[i]?.type === 'station.openDemo') {
          finish(false)
          return
        }
      }
    }
    const unsubscribe = stationBridge.subscribe(check)
    timer = window.setTimeout(() => finish(false), timeoutMs)
    check()
  })
}

function sleepMs(ms: number): Promise<void> {
  return new Promise(resolve => { window.setTimeout(resolve, ms) })
}

function nextTwoFrames(): Promise<void> {
  return new Promise(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
}

function startShowcaseSimulation(simTimeSeconds: number): void {
  stationBridge.send('sim.seek', { simTimeSeconds })
  stationBridge.send('sim.speed', { speed: START_SCREEN_SIM_SPEED })
  stationBridge.send('sim.play', { playing: true })
}

function readWebGlAutosaveInfo(storage: Storage | null): AutosaveInfo | null {
  const raw = readValidAutosaveText(storage)
  if (!raw) return null
  const parsed = parse(raw)
  if (!parsed.ok) return null
  return {
    name: parsed.state.name || '',
    nameEn: parsed.state.nameEn || '',
    webglDocument: raw,
  }
}

export function UnityStartScreen({
  canvas,
  host,
  desktop,
  onStartNew,
  onLoadSaveText,
  onOpenDemo,
  onContinueAutosave,
  onOpenBenchmark,
}: UnityStartScreenProps): React.ReactElement {
  const language = useLanguage()
  const canvasHostRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const switchTokenRef = useRef(0)
  const exitingRef = useRef(false)
  const activeShotRef = useRef<StartScreenShot>(START_SCREEN_SHOTS[0]!)

  const [view, setView] = useState<StartView>('booting')
  const [suggestedLanguage, setSuggestedLanguage] = useState<Language>(() => getLanguage())
  const [activeShot, setActiveShot] = useState<StartScreenShot>(START_SCREEN_SHOTS[0]!)
  const [veilVisible, setVeilVisible] = useState(true)
  const [switchingDemo, setSwitchingDemo] = useState(false)
  const [loadingShotTarget, setLoadingShotTarget] = useState<StartScreenShot | null>(null)
  const [autosaveInfo, setAutosaveInfo] = useState<AutosaveInfo | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busyAction, setBusyAction] = useState(false)

  // Host the live Unity WebGL/overlay canvas behind the start screen UI.
  useEffect(() => {
    const stage = canvasHostRef.current
    if (!stage) return
    canvas.classList.add('viewport')
    canvas.classList.remove('selectCursor', 'grab', 'toolPointer')
    stage.appendChild(canvas)
    return () => {
      const containerFallback = document.getElementById('unity-fullscreen-container')
      if (containerFallback) containerFallback.insertBefore(canvas, containerFallback.firstChild)
      else canvas.remove()
    }
  }, [canvas])

  // Clear inline load error notice after a short delay.
  useEffect(() => {
    if (!loadError) return
    const timer = window.setTimeout(() => setLoadError(null), 4000)
    return () => window.clearTimeout(timer)
  }, [loadError])

  const commitLanguage = useCallback(async (next: Language): Promise<void> => {
    setLanguage(next)
    writeWebGlSavedLanguage(getLocalStorageSafe(), next)
    if (stationBridge.getSnapshot().ready) {
      await stationBridge.request('prefs.setLanguage', { language: next }).catch(() => null)
    }
  }, [])

  const syncStartPreferences = useCallback((prefs: { edgeScrolling: boolean; shareStats: boolean }): void => {
    const store = useStore.getState()
    if (store.edgeScrolling !== prefs.edgeScrolling) store.setEdgeScrolling(prefs.edgeScrolling)
    if (store.shareStats !== prefs.shareStats) store.setShareStats(prefs.shareStats)
  }, [])

  // Initial boot: resolve saved language cache + autosave availability while loading the first background demo.
  useEffect(() => {
    const signal = { cancelled: false }
    const boot = async (): Promise<void> => {
      const ready = await waitForBridgeReady(signal)
      if (!ready || signal.cancelled) return

      const firstShot = START_SCREEN_SHOTS[0]!
      activeShotRef.current = firstShot
      setActiveShot(firstShot)

      stationBridge.send('startScreen.set', { active: true, demoId: firstShot.demoId, shotId: firstShot.id })

      const prefsPromise = (async (): Promise<{
        hasSavedLanguage: boolean
        savedLanguage: Language | null
        suggested: Language
        autosave: AutosaveInfo | null
      }> => {
        if (desktop) {
          const raw = await stationBridge.request<Record<string, unknown>>('prefs.get', {}).catch(() => null)
          const parsed = parseHostPreferencesPayload(raw)
          return {
            hasSavedLanguage: parsed.hasSavedLanguage,
            savedLanguage: parsed.language,
            suggested: parsed.language ?? parsed.steamLanguage ?? getLanguage(),
            autosave: parsed.hasAutosave
              ? { name: parsed.autosaveName, nameEn: parsed.autosaveNameEn }
              : null,
          }
        }
        const storage = getLocalStorageSafe()
        const saved = readWebGlSavedLanguage(storage)
        return {
          hasSavedLanguage: saved !== null,
          savedLanguage: saved,
          suggested: saved ?? getLanguage(),
          autosave: readWebGlAutosaveInfo(storage),
        }
      })()

      const bootSnap = stationBridge.getSnapshot()
      const prevRevision = bootSnap.revision
      const prevRejectCount = bootSnap.rejects.length
      stationBridge.send('station.openDemo', { id: firstShot.demoId, yielded: true, showcase: true })

      const [prefs, committed] = await Promise.all([
        prefsPromise,
        waitForDemoCommit(firstShot.demoId, prevRevision, prevRejectCount, signal),
      ])
      if (signal.cancelled) return

      setAutosaveInfo(prefs.autosave)
      setSuggestedLanguage(prefs.suggested)
      if (prefs.hasSavedLanguage && prefs.savedLanguage) {
        setLanguage(prefs.savedLanguage)
        writeWebGlSavedLanguage(getLocalStorageSafe(), prefs.savedLanguage)
      }

      if (committed) {
        stationBridge.send('startScreen.set', { active: true, demoId: firstShot.demoId, shotId: firstShot.id })
        startShowcaseSimulation(firstShot.simTimeSeconds)
        const nextDemo = nextShowcaseDemo(firstShot.demoId)
        if (nextDemo !== firstShot.demoId) {
          stationBridge.send('station.preloadDemo', { id: nextDemo })
        }
      }
      await nextTwoFrames()
      if (signal.cancelled) return

      setView(prefs.hasSavedLanguage ? 'menu' : 'language')
      dismissUnityLoadingSoon()
      await sleepMs(80)
      if (!signal.cancelled) setVeilVisible(false)
    }

    void boot()
    return () => { signal.cancelled = true }
  }, [desktop])

  const transitionToShot = useCallback(async (targetShot: StartScreenShot): Promise<void> => {
    if (exitingRef.current || targetShot.id === activeShotRef.current.id) return
    const token = ++switchTokenRef.current
    const needsDemoLoad = targetShot.demoId !== activeShotRef.current.demoId
    setSwitchingDemo(true)
    setLoadingShotTarget(targetShot)
    setVeilVisible(true)
    await sleepMs(220)
    if (exitingRef.current || token !== switchTokenRef.current) {
      setSwitchingDemo(false)
      setLoadingShotTarget(null)
      return
    }

    if (needsDemoLoad) {
      const signal = { cancelled: false }
      const beforeSnap = stationBridge.getSnapshot()
      const prevRevision = beforeSnap.revision
      const prevRejectCount = beforeSnap.rejects.length
      stationBridge.send('startScreen.set', { active: true, demoId: targetShot.demoId, shotId: targetShot.id })
      stationBridge.send('station.openDemo', { id: targetShot.demoId, yielded: true, showcase: true })
      const committed = await waitForDemoCommit(targetShot.demoId, prevRevision, prevRejectCount, signal)
      if (exitingRef.current || token !== switchTokenRef.current) {
        setSwitchingDemo(false)
        setLoadingShotTarget(null)
        return
      }
      if (committed) {
        activeShotRef.current = targetShot
        setActiveShot(targetShot)
        stationBridge.send('startScreen.set', { active: true, demoId: targetShot.demoId, shotId: targetShot.id })
        startShowcaseSimulation(targetShot.simTimeSeconds)
        const upcomingDemo = nextShowcaseDemo(targetShot.demoId)
        if (upcomingDemo !== targetShot.demoId) {
          stationBridge.send('station.preloadDemo', { id: upcomingDemo })
        }
      }
    } else {
      activeShotRef.current = targetShot
      setActiveShot(targetShot)
      stationBridge.send('startScreen.set', { active: true, demoId: targetShot.demoId, shotId: targetShot.id })
      startShowcaseSimulation(targetShot.simTimeSeconds)
    }

    await nextTwoFrames()
    await sleepMs(40)
    if (exitingRef.current || token !== switchTokenRef.current) return
    setVeilVisible(false)
    setSwitchingDemo(false)
    setLoadingShotTarget(null)
  }, [])

  // Periodically cycle the live 3D background camera across the configured showcase shots.
  // Pauses automatic switches while browsing Settings or Demo Picker so UI stays hitch-free.
  useEffect(() => {
    if (START_SCREEN_SHOTS.length <= 1) return
    if (view !== 'menu' && view !== 'language') return
    if (switchingDemo || exitingRef.current) return
    const timer = window.setTimeout(() => {
      const next = nextShowcaseShot(activeShotRef.current.id)
      void transitionToShot(next)
    }, activeShot.durationMs)
    return () => window.clearTimeout(timer)
  }, [view, activeShot, switchingDemo, transitionToShot])

  // Escape closes the View Demo Station sub-view back to the main menu.
  useEffect(() => {
    if (view !== 'demos') return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setView('menu')
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [view])

  const leaveStartScreen = (action: () => void): void => {
    if (exitingRef.current) return
    exitingRef.current = true
    switchTokenRef.current += 1
    stationBridge.send('sim.play', { playing: false })
    stationBridge.send('sim.speed', { speed: 1 })
    stationBridge.send('startScreen.set', { active: false })
    const view = useStore.getState()
    stationBridge.send('view.set', { key: 'showLevels', value: view.ghostOtherLevels })
    stationBridge.send('view.set', { key: 'ceiling', value: view.autoCeiling })
    stationBridge.send('view.set', { key: 'walls', value: view.hideWalls })
    stationBridge.send('view.set', { key: 'ground', value: view.hideGround })
    stationBridge.send('view.set', { key: 'roof', value: view.hideRoof })
    stationBridge.send('view.set', { key: 'hideUi', value: view.hideUI })
    stationBridge.send('view.set', { key: 'cutaway', value: view.cutaway })
    action()
  }

  const handleSelectInitialLanguage = async (chosen: Language): Promise<void> => {
    if (busyAction) return
    setBusyAction(true)
    try {
      await commitLanguage(chosen)
      setView('menu')
    } finally {
      setBusyAction(false)
    }
  }

  const handleLoadStation = (): void => {
    if (busyAction || exitingRef.current) return
    const desktopFiles = getDesktopFileBridge()
    if (desktopFiles) {
      setBusyAction(true)
      void openDesktopSaveFile(desktopFiles, {
        english: getLanguage() === 'en',
        onOpen: documentText => {
          setBusyAction(false)
          leaveStartScreen(() => onLoadSaveText(documentText))
        },
        onError: () => {
          setBusyAction(false)
          setLoadError(t('start_load_failed'))
        },
      }).then(opened => {
        if (!opened) setBusyAction(false)
      }, () => {
        setBusyAction(false)
        setLoadError(t('start_load_failed'))
      })
      return
    }
    fileInputRef.current?.click()
  }

  const activeDemoMeta = EXAMPLE_STATIONS.find(item => item.id === activeShot.demoId) ?? EXAMPLE_STATIONS[0]!
  const loadingDemoMeta = loadingShotTarget
    ? (EXAMPLE_STATIONS.find(item => item.id === loadingShotTarget.demoId) ?? null)
    : null
  const autosaveLabel = autosaveInfo
    ? (language === 'en' && autosaveInfo.nameEn ? autosaveInfo.nameEn : (autosaveInfo.name || autosaveInfo.nameEn))
    : ''

  return (
    <div className="startScreenRoot" data-start-screen="true" data-start-view={view}>
      <div className="unityStartViewport" ref={canvasHostRef} />
      <div className={`startScreenVeil${veilVisible ? ' visible' : ''}`} aria-hidden="true" />
      <div className={`startScreenScrim${view === 'menu' ? ' menuScrim' : ' modalScrim'}`} aria-hidden="true" />

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) return
          showUnityLoading({ title: t('loading_save_title'), detail: t('loading_save_detail') })
          void file.text().then(text => {
            leaveStartScreen(() => onLoadSaveText(text))
          }, () => {
            dismissUnityLoadingSoon()
            setLoadError(t('start_load_failed'))
          })
        }}
      />

      {view === 'language' && (
        <main className="startCenterStage">
          <section
            className="startPanel startLanguageCard"
            role="dialog"
            aria-modal="true"
            aria-labelledby="start-lang-heading"
            data-start-view="language"
          >
            <div className="startBrandEyebrow">
              <IoLanguageSharp aria-hidden="true" />
              <span>{tForLanguage('en', 'metro_station_designer')} · {tForLanguage('zh-CN', 'metro_station_designer')}</span>
            </div>
            <h1 id="start-lang-heading" className="startLanguageHeading">
              <span>{tForLanguage('zh-CN', 'start_language_title')}</span>
              <span className="startLanguageDivider" aria-hidden="true">/</span>
              <span>{tForLanguage('en', 'start_language_title')}</span>
            </h1>
            <p className="startLanguageSubtitle">
              <span>{tForLanguage('zh-CN', 'start_language_subtitle')}</span>
              <span>{tForLanguage('en', 'start_language_subtitle')}</span>
            </p>
            <div className="startLanguageGrid">
              <button
                type="button"
                className={`startLanguageOption${suggestedLanguage === 'zh-CN' ? ' suggested' : ''}`}
                autoFocus={suggestedLanguage === 'zh-CN'}
                disabled={busyAction}
                data-language-choice="zh-CN"
                onClick={() => void handleSelectInitialLanguage('zh-CN')}
              >
                <span className="startLanguageNative">{tForLanguage('zh-CN', 'language_native_chinese')}</span>
                <span className="startLanguageDesc">{tForLanguage('zh-CN', 'start_language_zh_desc')}</span>
              </button>
              <button
                type="button"
                className={`startLanguageOption${suggestedLanguage === 'en' ? ' suggested' : ''}`}
                autoFocus={suggestedLanguage === 'en'}
                disabled={busyAction}
                data-language-choice="en"
                onClick={() => void handleSelectInitialLanguage('en')}
              >
                <span className="startLanguageNative">{tForLanguage('en', 'language_native_english')}</span>
                <span className="startLanguageDesc">{tForLanguage('en', 'start_language_en_desc')}</span>
              </button>
            </div>
          </section>
        </main>
      )}

      {view === 'menu' && (
        <main className="startMenuStage">
          <div className="startMenuColumn">
            <header className="startTitleBlock">
              <div className="startBrandRule" aria-hidden="true" />
              <div className="startBrandEyebrow">
                <span>{language === 'zh-CN' ? tForLanguage('en', 'metro_station_designer') : tForLanguage('zh-CN', 'metro_station_designer')}</span>
              </div>
              <h1 className="startMainTitle">{t('metro_station_designer')}</h1>
              <p className="startTitleTagline">{t('start_title_tagline')}</p>
            </header>

            <nav className="startMenuNav" aria-label={t('metro_station_designer')}>
              {autosaveInfo && (
                <button
                  type="button"
                  className="startMenuBtn startMenuBtnContinue"
                  data-start-action="continue"
                  disabled={busyAction}
                  onClick={() => leaveStartScreen(() => onContinueAutosave(autosaveInfo.webglDocument))}
                >
                  <span className="startMenuBtnIcon" aria-hidden="true"><FaPlay /></span>
                  <span className="startMenuBtnCopy">
                    <strong>{t('start_continue_station')}</strong>
                    {autosaveLabel && <small>{autosaveLabel}</small>}
                  </span>
                </button>
              )}

              <button
                type="button"
                className="startMenuBtn startMenuBtnPrimary"
                data-start-action="new-station"
                disabled={busyAction}
                onClick={() => leaveStartScreen(onStartNew)}
              >
                <span className="startMenuBtnIcon" aria-hidden="true"><FaPlus /></span>
                <span className="startMenuBtnCopy">
                  <strong>{t('start_new_station')}</strong>
                </span>
              </button>

              <button
                type="button"
                className="startMenuBtn"
                data-start-action="load-station"
                disabled={busyAction}
                onClick={handleLoadStation}
              >
                <span className="startMenuBtnIcon" aria-hidden="true"><FaFolderOpen /></span>
                <span className="startMenuBtnCopy">
                  <strong>{t('start_load_station')}</strong>
                </span>
              </button>

              <button
                type="button"
                className="startMenuBtn"
                data-start-action="view-demo"
                disabled={busyAction}
                onClick={() => setView('demos')}
              >
                <span className="startMenuBtnIcon" aria-hidden="true"><FaMapLocationDot /></span>
                <span className="startMenuBtnCopy">
                  <strong>{t('start_view_demo_station')}</strong>
                </span>
              </button>

              <button
                type="button"
                className="startMenuBtn"
                data-start-action="settings"
                disabled={busyAction}
                onClick={() => setView('settings')}
              >
                <span className="startMenuBtnIcon" aria-hidden="true"><FaGear /></span>
                <span className="startMenuBtnCopy">
                  <strong>{t('start_settings')}</strong>
                </span>
              </button>
            </nav>
          </div>

          <aside
            className={`startShowcasePill${switchingDemo ? ' loading' : ''}`}
            aria-label={t('start_showcase_now')}
            aria-busy={switchingDemo}
          >
            <span className={`startShowcaseDotLive${switchingDemo ? ' loading' : ''}`} aria-hidden="true" />
            <span className="startShowcaseInfo">
              <strong>
                {switchingDemo && loadingDemoMeta && loadingShotTarget && loadingShotTarget.demoId !== activeShot.demoId
                  ? t('loading_showcase_switching', translate(loadingDemoMeta.name))
                  : translate(activeDemoMeta.name)}
              </strong>
              <span>{t(activeShot.labelKey)}</span>
              {switchingDemo && <span className="startShowcaseProgress" aria-hidden="true" />}
            </span>
            {START_SCREEN_SHOTS.length > 1 && (
              <div className="startShowcaseDots" role="group" aria-label={t('start_showcase_now')}>
                {START_SCREEN_SHOTS.map(shot => {
                  const entry = EXAMPLE_STATIONS.find(item => item.id === shot.demoId)
                  const stationLabel = entry ? translate(entry.name) : shot.demoId
                  const label = `${stationLabel} · ${t(shot.labelKey)}`
                  return (
                    <button
                      key={shot.id}
                      type="button"
                      className={`startShowcaseStep${activeShot.id === shot.id ? ' active' : ''}`}
                      aria-pressed={activeShot.id === shot.id}
                      aria-label={t('start_showcase_switch', label)}
                      title={label}
                      disabled={switchingDemo}
                      onClick={() => void transitionToShot(shot)}
                    />
                  )
                })}
              </div>
            )}
          </aside>
        </main>
      )}

      {view === 'demos' && (
        <main className="startCenterStage">
          <section
            className="startPanel startDemosPanel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="start-demos-heading"
            data-start-view="demos"
          >
            <header className="startPanelHeader">
              <div className="startPanelTitle">
                <FaMapLocationDot aria-hidden="true" />
                <h2 id="start-demos-heading">{t('start_view_demo_station')}</h2>
              </div>
              <p className="startPanelSubtitle">{t('start_demo_subtitle')}</p>
            </header>

            <div className="startDemosGrid">
              {EXAMPLE_STATIONS.map(station => (
                <button
                  key={station.id}
                  type="button"
                  className="exampleStationCard startDemoCard"
                  data-demo-id={station.id}
                  onClick={() => leaveStartScreen(() => onOpenDemo(station.id))}
                  aria-label={t('open_the_value_example_station', translate(station.name))}
                >
                  <img src={station.preview} alt={t('value_station_preview', translate(station.name))} />
                  <span className="exampleStationCaption">
                    <strong>{translate(station.name)}</strong>
                    <span>{translate(station.description)}</span>
                  </span>
                </button>
              ))}
            </div>

            <footer className="startPanelFooter">
              <button
                type="button"
                className="ghost startFooterBtn"
                data-start-action="demos-back"
                onClick={() => setView('menu')}
              >
                {t('start_settings_back')}
              </button>
            </footer>
          </section>
        </main>
      )}

      {view === 'settings' && (
        <main className="startCenterStage">
          <StartScreenSettings
            host={host}
            onBack={() => setView('menu')}
            onConfirm={() => setView('menu')}
            onCommitLanguage={commitLanguage}
            onOpenBenchmark={onOpenBenchmark ? () => leaveStartScreen(onOpenBenchmark) : undefined}
            onSyncPreferences={syncStartPreferences}
          />
        </main>
      )}

      {loadError && (
        <div className="toast startToast" role="alert" onClick={() => setLoadError(null)}>
          {loadError}
        </div>
      )}
    </div>
  )
}
