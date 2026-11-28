/**
 * WebGL browser beforeunload guard for unsaved Unity station edits.
 *
 * Disabled on desktop WebView2 overlays (where Unity's `Application.wantsToQuit`
 * drives `CloseConfirmDialog`) and on `/benchmark` routes.
 */

export interface BeforeUnloadEventLike {
  preventDefault(): void
  returnValue: unknown
}

export interface UnsavedBeforeUnloadOptions {
  enabled: boolean
  isUnsaved: () => boolean
  windowTarget?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null
}

export function attachUnsavedBeforeUnload(options: UnsavedBeforeUnloadOptions): () => void {
  if (!options.enabled) return () => {}
  const target = options.windowTarget !== undefined
    ? options.windowTarget
    : (typeof window !== 'undefined' ? window : null)
  if (!target) return () => {}

  const onBeforeUnload = (event: Event): void => {
    if (!options.isUnsaved()) return
    const unload = event as unknown as BeforeUnloadEventLike
    unload.preventDefault()
    unload.returnValue = ''
  }

  target.addEventListener('beforeunload', onBeforeUnload)
  return () => {
    target.removeEventListener('beforeunload', onBeforeUnload)
  }
}
