import { showGameLoading } from '../app/gameLoading.ts'

export interface LoadingCopy {
  title: string
  detail: string
}

let loadingToken = 0
let pendingCommandId: string | null = null
let safetyTimer = 0

function clearSafetyTimer(): void {
  if (safetyTimer && typeof window !== 'undefined') {
    window.clearTimeout(safetyTimer)
    safetyTimer = 0
  }
}

/**
 * Show `#game-loading` immediately with localized title & detail, resetting any
 * determinate progress or prior failure state. Advances `loadingToken` so any
 * previously scheduled dismissal cannot hide this new loading screen.
 */
export function showUnityLoading(
  copy: LoadingCopy,
  opts?: { commandId?: string | null; maxMs?: number },
): number {
  const token = ++loadingToken
  clearSafetyTimer()
  pendingCommandId = opts?.commandId ?? null
  if (typeof document !== 'undefined') {
    const screen = document.getElementById('game-loading')
    const title = document.getElementById('loading-title')
    const detail = document.getElementById('loading-detail')
    if (screen) {
      delete screen.dataset.determinate
      delete screen.dataset.failed
      screen.style.removeProperty('--loading-progress')
    }
    if (title) title.textContent = copy.title
    if (detail) detail.textContent = copy.detail
    showGameLoading(true)
  }
  if (opts?.maxMs && opts.maxMs > 0 && typeof window !== 'undefined') {
    safetyTimer = window.setTimeout(() => {
      if (token === loadingToken) dismissUnityLoadingSoon()
    }, opts.maxMs)
  }
  return token
}

/**
 * Associate the active loading screen with a specific Bridge v2 command ID so
 * an unrelated earlier commit (for example an in-flight start-screen showcase
 * demo switch) cannot dismiss the loading screen prematurely.
 */
export function bindUnityLoadingCommand(commandId: string | null): void {
  pendingCommandId = commandId
}

/** Returns true when a commit is allowed to dismiss the active loading screen. */
export function shouldDismissLoadingForCommit(commitId: string | null | undefined): boolean {
  if (pendingCommandId === null) return true
  if (!commitId) return false
  return commitId === pendingCommandId
}

/** Dismiss `#game-loading` immediately when the awaited station load command rejects. */
export function dismissUnityLoadingForReject(commandId: string | null | undefined): void {
  if (pendingCommandId !== null && commandId && commandId !== pendingCommandId) return
  pendingCommandId = null
  clearSafetyTimer()
  loadingToken += 1
  if (typeof document !== 'undefined') showGameLoading(false)
}

/**
 * Paint `#game-loading` for two animation frames (with an 80 ms background-tab
 * fallback) before invoking `action` so heavy station builds or view swaps never
 * flash an unready frame underneath.
 */
export function runWithUnityLoading(
  copy: LoadingCopy,
  action: () => void,
  opts?: { maxMs?: number },
): number {
  const token = showUnityLoading(copy, opts)
  let ran = false
  const runOnce = (): void => {
    if (ran || token !== loadingToken) return
    ran = true
    action()
  }
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => requestAnimationFrame(runOnce))
  }
  if (typeof window !== 'undefined') {
    window.setTimeout(runOnce, 80)
  } else {
    runOnce()
  }
  return token
}

/**
 * Dismiss `#game-loading` after the next animation frame (with a 60 ms fallback),
 * unless a newer `showUnityLoading` / `runWithUnityLoading` call supersedes it.
 */
export function dismissUnityLoadingSoon(): void {
  const token = ++loadingToken
  pendingCommandId = null
  clearSafetyTimer()
  const dismiss = (): void => {
    if (token !== loadingToken) return
    if (typeof document !== 'undefined') {
      const screen = document.getElementById('game-loading')
      if (screen?.dataset.failed === 'true') return
      showGameLoading(false)
    }
  }
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(dismiss)
  }
  if (typeof window !== 'undefined') {
    window.setTimeout(dismiss, 60)
  } else {
    dismiss()
  }
}

/** Pure test reset hook. */
export function resetUnityLoadingState(): void {
  loadingToken = 0
  pendingCommandId = null
  clearSafetyTimer()
}
