import { isDenseStation } from '../render/detailPolicy.ts'

/** The shell is in index.html so it can paint before the game bundle downloads. */
export function showGameLoading(show: boolean): void {
  const screen = document.getElementById('game-loading')
  if (screen) screen.hidden = !show
}

/** Update the loading overlay heading/detail and show it before heavy chunk or station loads. */
export function showGameLoadingCopy(titleText: string, detailText: string): void {
  const screen = document.getElementById('game-loading')
  if (screen?.dataset) {
    delete screen.dataset.determinate
    delete screen.dataset.failed
  }
  screen?.style?.removeProperty?.('--loading-progress')
  const title = document.getElementById('loading-title')
  const detail = document.getElementById('loading-detail')
  if (title) title.textContent = titleText
  if (detail) detail.textContent = detailText
  showGameLoading(true)
}

export function failGameLoading(): void {
  const detail = document.getElementById('loading-detail')
  if (detail) detail.textContent = document.documentElement.lang === 'en'
    ? 'The game could not load. Please reload this page to try again.'
    : '游戏加载失败，请刷新页面重试。'
}

/** Show the shell before synchronous save parsing and scene preparation begin. */
export async function openSaveWithLoading(
  file: Pick<File, 'text'>,
  open: (text: string) => boolean,
  reportReadFailure: () => void,
): Promise<void> {
  const english = document.documentElement.lang === 'en'
  const title = document.getElementById('loading-title')
  const detail = document.getElementById('loading-detail')
  if (title) title.textContent = english ? 'Loading saved station' : '正在载入存档'
  if (detail) detail.textContent = english ? 'Opening your save and building the station. Please wait.' : '正在打开存档并构建车站，请稍候。'
  showGameLoading(true)
  try {
    // Two frames let the browser paint the overlay before blocking work starts.
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    const text = await file.text()
    // On success the viewport dismisses the shell after the new station's first frame.
    if (!open(text)) showGameLoading(false)
  } catch {
    showGameLoading(false)
    reportReadFailure()
  }
}

/** Paint the shell before preparing an example station. */
export async function openExampleWithLoading(open: () => boolean, reportFailure: () => void): Promise<void> {
  const english = document.documentElement.lang === 'en'
  const title = document.getElementById('loading-title')
  const detail = document.getElementById('loading-detail')
  if (title) title.textContent = english ? 'Loading example station' : '正在载入示例车站'
  if (detail) detail.textContent = english ? 'Building the example station. Please wait.' : '正在构建示例车站，请稍候。'
  showGameLoading(true)
  try {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    if (!open()) {
      showGameLoading(false)
      reportFailure()
    }
  } catch {
    showGameLoading(false)
    reportFailure()
  }
}

/** Paint the transition before releasing the editor renderer. */
export function openExplodedWithLoading(open: () => void): void {
  const english = document.documentElement.lang === 'en'
  const title = document.getElementById('loading-title')
  const detail = document.getElementById('loading-detail')
  if (title) title.textContent = english ? 'Preparing exploded view' : '正在准备楼层爆炸图'
  if (detail) detail.textContent = english ? 'Preparing the station floors. Please wait.' : '正在准备车站楼层，请稍候。'
  showGameLoading(true)
  requestAnimationFrame(() => requestAnimationFrame(open))
}

let modelDetailLoadingToken = 0

/**
 * Show `#game-loading` for two animation frames (with an 80 ms background-tab
 * fallback) before running an async model-detail unload/reload pass, then
 * dismiss the overlay once the rebuilt tier has painted.
 */
export async function switchModelDetailWithLoading(
  runSwitch: () => Promise<void> | void,
  copy?: { title: string; detail: string },
): Promise<void> {
  const token = ++modelDetailLoadingToken
  const english = typeof document !== 'undefined' && document.documentElement.lang === 'en'
  const titleText = copy?.title ?? (english ? 'Switching model detail' : '正在切换模型细节')
  const detailText = copy?.detail ?? (english
    ? 'Reloading models. Your station and camera stay as they are. Please wait.'
    : '正在重新加载模型，车站和视角都会保留，请稍候。')
  showGameLoadingCopy(titleText, detailText)
  await new Promise<void>((resolve) => {
    let settled = false
    const done = (): void => {
      if (settled) return
      settled = true
      resolve()
    }
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => requestAnimationFrame(done))
    }
    if (typeof window !== 'undefined') {
      window.setTimeout(done, 80)
    } else {
      done()
    }
  })
  if (token !== modelDetailLoadingToken) return
  try {
    await runSwitch()
  } finally {
    if (token === modelDetailLoadingToken) {
      await new Promise<void>((resolve) => {
        let settled = false
        const done = (): void => {
          if (settled) return
          settled = true
          if (token === modelDetailLoadingToken) showGameLoading(false)
          resolve()
        }
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(done)
        }
        if (typeof window !== 'undefined') {
          window.setTimeout(done, 60)
        } else {
          done()
        }
      })
    }
  }
}

let languageLoadingToken = 0

/**
 * Show `#game-loading` for two animation frames (with an 80 ms background-tab
 * fallback) before applying a language switch, so the overlay paints before
 * React re-renders the UI and the 3D scene rebuilds localized signage.
 */
export async function switchLanguageWithLoading(
  runSwitch: () => Promise<void> | void,
  copy?: { title: string; detail: string },
): Promise<void> {
  const token = ++languageLoadingToken
  const english = typeof document !== 'undefined' && document.documentElement.lang === 'en'
  const titleText = copy?.title ?? (english ? 'Switching language' : '正在切换语言')
  const detailText = copy?.detail ?? (english
    ? 'Updating interface and station signs. Please wait.'
    : '正在更新界面与车站标识，请稍候。')
  showGameLoadingCopy(titleText, detailText)
  await new Promise<void>((resolve) => {
    let settled = false
    const done = (): void => {
      if (settled) return
      settled = true
      resolve()
    }
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => requestAnimationFrame(done))
    }
    if (typeof window !== 'undefined') {
      window.setTimeout(done, 80)
    } else if (typeof requestAnimationFrame !== 'function') {
      done()
    }
  })
  if (token !== languageLoadingToken) return
  try {
    await runSwitch()
  } finally {
    if (token === languageLoadingToken) {
      await new Promise<void>((resolve) => {
        let settled = false
        const done = (): void => {
          if (settled) return
          settled = true
          if (token === languageLoadingToken) showGameLoading(false)
          resolve()
        }
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => requestAnimationFrame(done))
        }
        if (typeof window !== 'undefined') {
          window.setTimeout(done, 120)
        } else if (typeof requestAnimationFrame !== 'function') {
          done()
        }
      })
    }
  }
}

let hideUiLoadingToken = 0

/**
 * On dense Web stations (`>= DENSE_STATION_MODULES`), toggling Hide UI rebuilds
 * all-storeys-opaque equipment batches and 3D city backdrops synchronously.
 * Paint `#game-loading` for two animation frames first so the browser does not
 * appear frozen, then dismiss once the toggled view has painted. Small stations
 * toggle immediately without showing the overlay.
 */
export function toggleHideUiWithLoading(
  nextHideUi: boolean,
  moduleCount: number,
  runToggle: () => void,
): void {
  if (!isDenseStation(moduleCount)) {
    runToggle()
    return
  }
  const token = ++hideUiLoadingToken
  const english = typeof document !== 'undefined' && document.documentElement.lang === 'en'
  const titleText = nextHideUi
    ? (english ? 'Preparing showcase view' : '正在准备展示视图')
    : (english ? 'Restoring editor view' : '正在恢复编辑视图')
  const detailText = nextHideUi
    ? (english ? 'Building full-station view and city backdrop. Please wait.' : '正在构建全站视图与城市背景，请稍候。')
    : (english ? 'Returning to storey editing view. Please wait.' : '正在返回楼层编辑视图，请稍候。')
  showGameLoadingCopy(titleText, detailText)
  void (async () => {
    await new Promise<void>((resolve) => {
      let settled = false
      const done = (): void => {
        if (settled) return
        settled = true
        resolve()
      }
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => requestAnimationFrame(done))
      }
      if (typeof window !== 'undefined') {
        window.setTimeout(done, 80)
      } else if (typeof requestAnimationFrame !== 'function') {
        done()
      }
    })
    if (token !== hideUiLoadingToken) return
    try {
      runToggle()
    } finally {
      if (token === hideUiLoadingToken) {
        await new Promise<void>((resolve) => {
          let settled = false
          const done = (): void => {
            if (settled) return
            settled = true
            if (token === hideUiLoadingToken) showGameLoading(false)
            resolve()
          }
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => requestAnimationFrame(done))
          }
          if (typeof window !== 'undefined') {
            window.setTimeout(done, 120)
          } else if (typeof requestAnimationFrame !== 'function') {
            done()
          }
        })
      }
    }
  })()
}
