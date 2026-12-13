import { Component, Fragment, useLayoutEffect, useRef, type ErrorInfo, type ReactNode } from 'react'

export interface UiErrorBoundaryProps {
  /** Optional Unity hit-test canvas to keep mounted in the DOM so 3D camera/input never stalls. */
  canvas?: HTMLCanvasElement | null
  /** Called once per caught render error for diagnostics. */
  onError?: (error: Error, componentStack: string) => void
  /** Called right before remounting children when the user clicks recover. */
  onRecover?: () => void
  children: ReactNode
}

interface UiErrorBoundaryState {
  error: Error | null
  recoveryKey: number
}

function FallbackCanvasHost({ canvas }: { canvas: HTMLCanvasElement }): React.ReactElement {
  const container = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const stage = container.current
    if (!stage) return
    canvas.classList.add('viewport')
    stage.appendChild(canvas)
    return () => {
      if (canvas.parentElement === stage) {
        const containerFallback = document.getElementById('unity-fullscreen-container')
        if (containerFallback) containerFallback.insertBefore(canvas, containerFallback.firstChild)
      }
    }
  }, [canvas])
  return <div className="unityViewport" ref={container} />
}

function isEnglishDocument(): boolean {
  try {
    return typeof document !== 'undefined' && document.documentElement.lang.toLowerCase().startsWith('en')
  } catch {
    return false
  }
}

/**
 * Top-level UI safety boundary for both the Unity shell and the standalone web shell.
 *
 * A render exception in any HUD panel must never unmount the whole app into an empty
 * overlay or detach the Unity WebView2 hit-test canvas (which would strand all pointer
 * and camera input and make the `.exe` appear frozen). Instead, the boundary keeps the
 * live canvas mounted and offers a one-click UI recovery banner without touching the
 * committed station.
 */
export class UiErrorBoundary extends Component<UiErrorBoundaryProps, UiErrorBoundaryState> {
  override state: UiErrorBoundaryState = { error: null, recoveryKey: 0 }

  static getDerivedStateFromError(error: Error): Partial<UiErrorBoundaryState> {
    return { error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    const stack = info.componentStack ?? ''
    try {
      console.error('[MetroUI] UI render error caught:', error, stack)
    } catch { /* ignore console failures */ }
    try {
      this.props.onError?.(error, stack)
    } catch { /* ignore reporter failures */ }
  }

  private readonly handleRecover = (): void => {
    try {
      this.props.onRecover?.()
    } catch { /* ignore recovery hook failures */ }
    this.setState(prev => ({ error: null, recoveryKey: prev.recoveryKey + 1 }))
  }

  override render(): ReactNode {
    if (!this.state.error) {
      return <Fragment key={this.state.recoveryKey}>{this.props.children}</Fragment>
    }
    const en = isEnglishDocument()
    const title = en ? 'Interface paused after an unexpected error' : '界面发生异常，车站画面仍保持运行'
    const detail = en
      ? 'Your station is still active. Reload the interface to keep editing.'
      : '当前车站未丢失，点击“恢复界面”即可继续编辑。'
    const buttonLabel = en ? 'Reload interface' : '恢复界面'
    return (
      <>
        {this.props.canvas ? <FallbackCanvasHost canvas={this.props.canvas} /> : null}
        <div className="uiRecoveryLayer" role="alert" data-testid="ui-error-recovery">
          <div className="uiRecoveryCard">
            <div className="uiRecoveryText">
              <strong>{title}</strong>
              <span>{detail}</span>
            </div>
            <button type="button" className="primary" onClick={this.handleRecover}>
              {buttonLabel}
            </button>
          </div>
        </div>
      </>
    )
  }
}
