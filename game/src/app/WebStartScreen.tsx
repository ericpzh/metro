import { useCallback, useEffect, useRef, useState } from 'react'
import { FaAward, FaFolderOpen, FaGear, FaMapLocationDot, FaPlay, FaPlus } from 'react-icons/fa6'
import { IoLanguageSharp } from 'react-icons/io5'
import type { ExampleStationMetaId } from './windows/topbar/exampleStationMeta.ts'
import { EXAMPLE_STATION_META } from './windows/topbar/exampleStationMeta.ts'
import { getLanguage, setLanguage, useLanguage } from './i18n.ts'
import { gameMusic } from './gameMusic.ts'
import { t, tForLanguage, translate, type Language } from '../sim/i18n.ts'
import { StartScreenSettings, type StartSettingsPreferencesPatch } from './StartScreenSettings.tsx'
import { StartScreenCredits } from './StartScreenCredits.tsx'
import {
  readWebAutosaveSummary,
  readSavedLanguage,
  writeSavedLanguage,
  type WebAutosaveSummary,
} from './startScreenState.ts'
import './start-screen.css'

type StartView = 'language' | 'menu' | 'demos' | 'settings' | 'credits'

export interface WebStartScreenProps {
  onStartNew: () => void
  onLoadSaveText: (documentText: string) => void
  onOpenDemo: (id: ExampleStationMetaId) => void
  onContinueAutosave: () => void
  onSyncPreferences?: (prefs: StartSettingsPreferencesPatch) => void
  initialError?: string | null
}

function getLocalStorageSafe(): Storage | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null } catch { return null }
}

/**
 * Lightweight Start Screen for the Web game (`/game/` & `/game/en/`).
 * Intentionally imports neither Three.js, `store.ts`, `reference-station.ts`,
 * nor the simulation worker so the starting menu paints immediately without
 * downloading or building 3D station models.
 */
export function WebStartScreen({
  onStartNew,
  onLoadSaveText,
  onOpenDemo,
  onContinueAutosave,
  onSyncPreferences,
  initialError,
}: WebStartScreenProps): React.ReactElement {
  const language = useLanguage()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const exitingRef = useRef(false)

  const [view, setView] = useState<StartView>(() => {
    const saved = readSavedLanguage(getLocalStorageSafe())
    return saved ? 'menu' : 'language'
  })
  const [suggestedLanguage] = useState<Language>(() => getLanguage())
  const [autosaveInfo] = useState<WebAutosaveSummary | null>(() => readWebAutosaveSummary(getLocalStorageSafe()))
  const [loadError, setLoadError] = useState<string | null>(() => initialError ?? null)
  const [busyAction, setBusyAction] = useState(false)

  useEffect(() => gameMusic.mount(), [])

  useEffect(() => {
    if (!initialError) return
    exitingRef.current = false
    setBusyAction(false)
    setLoadError(initialError)
  }, [initialError])

  useEffect(() => {
    if (!loadError) return
    const timer = window.setTimeout(() => setLoadError(null), 4000)
    return () => window.clearTimeout(timer)
  }, [loadError])

  const commitLanguage = useCallback((next: Language): void => {
    setLanguage(next)
    writeSavedLanguage(getLocalStorageSafe(), next)
  }, [])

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
    setBusyAction(true)
    action()
  }

  const handleSelectInitialLanguage = (chosen: Language): void => {
    if (busyAction) return
    commitLanguage(chosen)
    setView('menu')
  }

  const handleLoadStation = (): void => {
    if (busyAction || exitingRef.current) return
    fileInputRef.current?.click()
  }

  const autosaveLabel = autosaveInfo
    ? (language === 'en' && autosaveInfo.nameEn ? autosaveInfo.nameEn : (autosaveInfo.name || autosaveInfo.nameEn))
    : ''

  return (
    <div className="startScreenRoot" data-start-screen="true" data-start-view={view}>
      <div className="webStartBackdrop" aria-hidden="true" />
      <div className={`startScreenScrim${view === 'menu' || view === 'credits' ? ' menuScrim' : ' modalScrim'}`} aria-hidden="true" />

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) return
          void file.text().then(text => {
            leaveStartScreen(() => onLoadSaveText(text))
          }, () => {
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
                onClick={() => handleSelectInitialLanguage('zh-CN')}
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
                onClick={() => handleSelectInitialLanguage('en')}
              >
                <span className="startLanguageNative">{tForLanguage('en', 'language_native_english')}</span>
                <span className="startLanguageDesc">{tForLanguage('en', 'start_language_en_desc')}</span>
              </button>
            </div>
          </section>
        </main>
      )}

      {(view === 'menu' || view === 'credits') && (
        <main className="startMenuStage" aria-hidden={view === 'credits'}>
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
                  onClick={() => leaveStartScreen(onContinueAutosave)}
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

              <button
                type="button"
                className="startMenuBtn"
                data-start-action="credits"
                disabled={busyAction}
                onClick={() => setView('credits')}
              >
                <span className="startMenuBtnIcon" aria-hidden="true"><FaAward /></span>
                <span className="startMenuBtnCopy">
                  <strong>{t('start_credits')}</strong>
                </span>
              </button>
            </nav>
          </div>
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
              {EXAMPLE_STATION_META.map(station => (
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
            onBack={() => setView('menu')}
            onConfirm={() => setView('menu')}
            onCommitLanguage={commitLanguage}
            onSyncPreferences={onSyncPreferences}
          />
        </main>
      )}

      {view === 'credits' && (
        <div
          className="startCreditsOverlay"
          onClick={event => {
            if (event.target === event.currentTarget) setView('menu')
          }}
        >
          <StartScreenCredits onBack={() => setView('menu')} />
        </div>
      )}

      {loadError && (
        <div className="toast startToast" role="alert" onClick={() => setLoadError(null)}>
          {loadError}
        </div>
      )}
    </div>
  )
}
