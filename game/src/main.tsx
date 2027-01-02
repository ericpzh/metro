import { createRoot } from 'react-dom/client'
import { MobileNotice } from './app/MobileNotice.tsx'
import { isMobileMode } from './app/mobile.ts'
import './calligraphyFonts.css'
import './styles.css'
import { initLanguage } from './app/i18n.ts'
import { initUiTheme } from './app/uiTheme.ts'
import { initUiScale } from './app/uiScale.ts'
import { failGameLoading, showGameLoading, showGameLoadingCopy } from './app/gameLoading.ts'
import { demoStationForPath } from './app/demoRoute.ts'
import { isBenchmarkPath } from './app/languageRoute.ts'
import { shouldShowStartScreen } from './app/startScreenState.ts'
import { WebStartScreen } from './app/WebStartScreen.tsx'
import { t } from './sim/i18n.ts'
import type { WebLaunchIntent } from './app/boot.tsx'

initLanguage()

const root = createRoot(document.getElementById('root') as HTMLElement)

function launchEditorFromStart(title: string, detail: string, intent: WebLaunchIntent): void {
  showGameLoadingCopy(title, detail)
  // Two frames let the loading overlay paint before importing the Three.js bundle and building the station.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    void import('./app/boot.tsx')
      .then(({ renderGame }) => renderGame(root, intent))
      .catch(failGameLoading)
  }))
}

async function launchRoute(params: URLSearchParams): Promise<void> {
  const path = location.pathname.replace(/\/+$/, '')
  const isLab = path.endsWith('/lab')
  const isBenchmark = isBenchmarkPath(location.pathname)
  const demoId = isLab || isBenchmark ? null : demoStationForPath(location.pathname)

  if (shouldShowStartScreen({ isBenchmark, isLab, demoId, search: location.search })) {
    initUiTheme()
    initUiScale()
    showGameLoading(false)
    root.render(
      <WebStartScreen
        onContinueAutosave={() => launchEditorFromStart(t('loading_autosave_title'), t('loading_autosave_detail'), { kind: 'autosave' })}
        onStartNew={() => launchEditorFromStart(t('loading_new_station_title'), t('loading_new_station_detail'), { kind: 'new' })}
        onLoadSaveText={text => launchEditorFromStart(t('loading_save_title'), t('loading_save_detail'), { kind: 'save', text })}
        onOpenDemo={id => launchEditorFromStart(t('loading_demo_title'), t('loading_demo_detail'), { kind: 'demo', id })}
      />,
    )
    return
  }

  const { renderGame } = await import('./app/boot.tsx')
  renderGame(root)
  if (params.has('bench-editor-actions')) {
    Object.assign(window, { __editorActions: await import('./app/benchmark/editorActions.ts') })
  }
}

/**
 * Capture query routes serve the art pipeline, not the playable app.
 *
 * The art sheets and the build-rail PNGs use the game's **own** renderer, and that
 * pass only ends in pixels inside a browser. Capture routes boot the renderer and
 * nothing else: no station scene or simulation. Without a capture flag, the page
 * follows the normal game boot below.
 */
async function boot() {
  const params = new URLSearchParams(location.search)
  if (params.has('capture-road-vehicles')) {
    const capture = await import('./app/captureRoadVehicles.ts')
    await capture.loadParkedModels()
    Object.assign(window, { __roadVehicles: capture, __roadVehiclesReady: true })
    return
  }
  if (params.has('capture-passengers')) {
    const capture = await import('./app/capturePassengers.ts')
    Object.assign(window, { __passengerCards: capture, __passengerCardsReady: true })
    return
  }
  if (params.has('capture-cards')) {
    const capture = await import('./app/captureCards.ts')
    Object.assign(window, { __moduleCards: capture })
    // A flag the driver waits on: the import is asynchronous, and a tool that
    // guessed at a delay would be racing the first parse of the three.js bundle.
    ;(window as unknown as { __moduleCardsReady?: boolean }).__moduleCardsReady = true
    return
  }
  if (params.has('capture-menu-thumbnails')) {
    const capture = await import('./app/moduleThumbnails.ts')
    Object.assign(window, { __menuThumbnails: capture })
    ;(window as unknown as { __menuThumbnailsReady?: boolean }).__menuThumbnailsReady = true
    return
  }
  if (params.has('capture-blocks')) {
    // Sheet 03's own pass: the game's chunk mesher and finish materials, on real
    // cells — a block, a run of them, the three cut shapes, a small room.
    const capture = await import('./app/captureBlocks.ts')
    Object.assign(window, { __blockCards: capture })
    ;(window as unknown as { __blockCardsReady?: boolean }).__blockCardsReady = true
    return
  }
  if (params.has('capture-trains')) {
    // Sheet 11's own pass: `buildTrain` and the model kit, on a real consist per
    // class. Not a module, so it is not the rail's pass — but the same builder the
    // platform runs a train down.
    const capture = await import('./app/captureTrains.ts')
    Object.assign(window, { __trainCards: capture })
    ;(window as unknown as { __trainCardsReady?: boolean }).__trainCardsReady = true
    return
  }
  if (params.has('capture-pieces')) {
    // Sheet 02's own pass: the rail's own piece builder, asked for square-on side
    // elevations instead of icons, so a vertical section can carry the real 闸机, 扶梯,
    // 电梯 and 出入口 rather than boxes drawn to look like them. The same pass answers
    // `views` — the same pieces on the **drawing kit's isometric axes**, which is what
    // sheet 13's volume needs (`tools/render-piece-views.mjs`).
    const capture = await import('./app/moduleThumbnails.ts')
    Object.assign(window, { __pieceElevations: capture })
    ;(window as unknown as { __pieceElevationsReady?: boolean }).__pieceElevationsReady = true
    return
  }
  if (isMobileMode()) {
    // A phone or tablet gets a plain page. Neither the game nor its three.js
    // bundle is imported, so nothing renders, simulates or downloads here.
    showGameLoading(false)
    root.render(<MobileNotice onProceed={() => {
      showGameLoading(true)
      void launchRoute(params).catch(failGameLoading)
    }} />)
    return
  }
  await launchRoute(params)
}

void boot().catch(failGameLoading)
