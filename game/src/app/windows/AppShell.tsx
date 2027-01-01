import { t, translate } from '../../sim/i18n.ts'
import { isWalkDropCameraKey } from '../../sim/walkMode.ts'
import { useLanguage } from '../i18n.ts'
// Lane A split (Phase 1): moved verbatim from app/App.tsx — App() composes the
// five windows (TopBar + LeftRail + Viewport + Inspector + BottomBar) and owns
// the global keyboard shortcuts and the notice toast. Kept under the App name
// so the old import path (via the App.tsx barrel) keeps working.
import { useCallback, useEffect, useRef, useState } from 'react'
import { CollapseButton } from './shared/CollapseButton.tsx'
import { useStore, activateModuleBuilderShortcut } from '../store.ts'
import { LeftRail } from '../LeftRail.tsx'
import { Viewport, isTypingTarget } from '../Viewport.tsx'
import { SignEditor } from '../SignEditor.tsx'
import { folderForAltKey, folderForShiftKey, shiftKeyFromEvent } from '../rail/helpers.ts'
import { TopBar } from './topbar/TopBar.tsx'
import { Inspector } from './inspector/Inspector.tsx'
import { BottomBar } from './statusbar/BottomBar.tsx'
import { TimePanel } from './time/TimePanel.tsx'
import { ChartsPanel } from './charts/ChartsPanel.tsx'
import { Tutorial } from './tutorial/Tutorial.tsx'
import { ExplodedView } from './ExplodedView.tsx'
import { StationHostProvider, type StationHost } from './StationHost.tsx'
import { toggleHideUiWithLoading } from '../gameLoading.ts'
import { hostOwnsVerb } from '../stationHostBridge.ts'
import { attachScrollbarDragFallback, attachTextboxBlurOnOutsidePointerDown } from '../pointerDrag.ts'
import { resolveEditorEscapeAction } from '../startScreenState.ts'

export function App({ viewport, files, zooStatus, host, onReturnToStartScreen }: { viewport?: React.ReactNode; files?: { save: () => void; open: (text: string) => void; pickOpen?: () => void }; zooStatus?: { queued: number; boarded: number }; host?: StationHost; onReturnToStartScreen?: () => void } = {}): React.ReactElement {
  useLanguage()
  const [leftOpen, setLeftOpen] = useState(true)
  const [rightOpen, setRightOpen] = useState(true)
  const promptLine = useStore(s => s.tool === 'quick' && s.quick.spec.kind === 'platform' && !s.station.lines.length)
  useEffect(() => { if (promptLine) setRightOpen(true) }, [promptLine])
  const revealTutorial = useCallback(() => { setLeftOpen(true); setRightOpen(true) }, [])
  const notice = useStore((s) => s.notice)
  const walkPhase = useStore((s) => s.walkPhase)
  const stationEpoch = useStore((s) => s.stationEpoch)
  const prevEpochRef = useRef(stationEpoch)
  const save = files?.save ?? host?.save

  useEffect(() => {
    if (prevEpochRef.current === stationEpoch) return
    prevEpochRef.current = stationEpoch
    setLeftOpen(true)
    setRightOpen(true)
  }, [stationEpoch])

  useEffect(() => attachScrollbarDragFallback(), [])
  useEffect(() => attachTextboxBlurOnOutsidePointerDown(), [])

  useEffect(() => {
    if (!notice) return
    const id = window.setTimeout(() => useStore.getState().setNotice(null), 3200)
    return () => window.clearTimeout(id)
  }, [notice])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (document.body.dataset.metroBenchmarkLocked === 'true') {
        e.preventDefault()
        return
      }
      const st = useStore.getState()
      if (st.explodedView || st.walkPhase === 'walking') return
      if (isTypingTarget(e.target)) return
      if (st.walkPhase === 'dropping') {
        if (isWalkDropCameraKey(e)) {
          const dk = e.key.toLowerCase()
          if ((dk === 'q' || e.code === 'KeyQ') && !e.ctrlKey && !e.metaKey && !e.altKey) st.stepLevel(-1)
          else if ((dk === 'e' || e.code === 'KeyE') && !e.ctrlKey && !e.metaKey && !e.altKey) st.stepLevel(1)
          return
        }
        st.cancelWalkDrop()
        if (e.key === 'Escape') return
      }
      // While the 指示牌 board editor is up it owns the keyboard: Space, R, Tab and
      // Delete all mean something to the board being composed, not to the station
      // behind it. Its own Delete binding lives on the board (SignEditor).
      if (st.followAgentId !== null && e.key !== ' ') return
      if (st.signEditorFor !== null || st.signComposing) return
      if (e.key === 'Enter' && hostOwnsVerb('confirmMove')) {
        e.preventDefault()
        return
      }
      // Ctrl shortcuts for the top-bar icon actions (their accessible names say so).
      // Handled before the single-letter tool keys so Ctrl+N never also grabs
      // the 材质 brush, etc.
      const ck = e.key.toLowerCase()
      if (!host && e.code === 'Backquote' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
        e.preventDefault()
        if (!e.repeat) st.cycleAxis(e.shiftKey)
        return
      }
      // Shift+1 … Shift+0 fold the build rail's folders, one number a row down the stack
      // (`rail/helpers.ts` `RAIL_FOLDERS`): Shift+1 is 工具, the first folder, and
      // 2 through 9, then 0, follow the folders below it. **Alt+1 … Alt+4** do the same for the
      // 信息栏's own stack (`INSPECTOR_FOLDERS`: 信息, 视图, 出入口, 线路) — a modifier per
      // column, so the same numbers can serve both stacks without a clash. Each shell
      // owns which of its folders are open, so this only names the folder and hands it over.
      // Both run before the switch below because every unmodified key already means
      // something unmodified — Q/E step the storey, R turns, U hides the UI, P 吸取
      // — and a held key repeats, which would flicker the folder it names.
      if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) {
        const folder = folderForShiftKey(shiftKeyFromEvent(e))
        if (folder) {
          e.preventDefault()
          window.dispatchEvent(new CustomEvent('metro:folder', { detail: folder }))
          return
        }
      }
      // The 信息栏's half of the same idea. `!e.ctrlKey` is what keeps **AltGr** out of
      // it: on a European layout AltGr *is* Ctrl+Alt, so AltGr+letter types a character
      // and must not fold a folder — the same guard the camera's Ctrl+Q/E pan uses.
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.repeat) {
        const folder = folderForAltKey(e.code.startsWith('Digit') ? e.code.slice(5) : ck)
        if (folder) {
          e.preventDefault()
          window.dispatchEvent(new CustomEvent('metro:folder', { detail: folder }))
          return
        }
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (ck === 's') {
          e.preventDefault()
          if (save) save()
          else st.saveToFile()
          return
        }
        if (ck === 'n' && e.shiftKey) {
          e.preventDefault()
          window.dispatchEvent(new CustomEvent('metro:examples'))
          return
        }
        if (ck === 'n') {
          e.preventDefault()
          window.dispatchEvent(new CustomEvent('metro:new-station'))
          return
        }
        if (ck === 'l') {
          e.preventDefault()
          window.dispatchEvent(new CustomEvent('metro:open'))
          return
        }
        if (ck === 'r') {
          e.preventDefault()
          st.restartSim()
          return
        }
        // 回到默认视角: the nav cube's own ⌂ button, on the keyboard. It is the one
        // camera key with a modifier — a plain H is 隐藏天花板 — and the Viewport owns
        // the scene, so the press is handed over as `metro:home` exactly as 框选
        // uses `metro:frame`.
        if (ck === 'h') {
          e.preventDefault()
          window.dispatchEvent(new CustomEvent('metro:home'))
          return
        }
        // Undo/redo keep their bindings in the switch below; every other
        // Ctrl/⌘+letter is ignored here.
        if (ck !== 'z' && ck !== 'y') return
      }
      switch (e.key.toLowerCase()) {
        case ' ':
          // Space is the play/pause key. A focused button would also fire on
          // keyup (native Space-activates-button), so drop focus on keydown —
          // the keyup then lands on the body and cannot re-click it — and
          // always toggle. Otherwise Space right after clicking 4× would just
          // re-press 4× instead of pausing.
          e.preventDefault()
          if ((e.target as HTMLElement)?.tagName === 'BUTTON') (e.target as HTMLElement).blur()
          st.setPlaying(!st.playing)
          break
        case 'b':
          st.setTool(st.tool === 'delete' ? st.previousTool : 'delete')
          break
        case 'f':
          // F is the plain 方块 tile's key: it always lands on a plain block,
          // clearing any cut piece (半墙 / 三角) the tool was left in — the same
          // thing clicking the 方块 tile does.
          st.setTool('block')
          if (st.halfWall || st.triangles || st.suspendedCeiling) st.setCutMode(null)
          break
        case 'g':
          st.setTool('wall')
          break
        case 'r':
          if (e.ctrlKey || e.metaKey || e.altKey) break
          // While 剖切 is on, R is the cut's own quarter turn — the 旋转 tile's
          // shortcut, and the one key the cut has. It wins over the piece being
          // placed for as long as the cut is up, the way the surface itself owns
          // the pointer when the mouse is on it (`app/Viewport.tsx`); switching
          // the cut off hands R straight back.
          if (st.cutaway) st.rotateSection()
          else if (hostOwnsVerb('rotateCarried')) break
          // A piece in the air (移动) is what R turns, whatever tool is active: the
          // 信息 card lifted it, so there is no move tool to ask.
          else if (st.moveDraft) st.rotateMove()
          // The 墙 tool has no piece to turn: R picks which of a corner cell's
          // wall faces the column takes (`wallSnap` in `build/model.ts`). In the
          // 方块 tool's cut modes the same counter steps the piece to another half of
          // the tile — a 半墙 to the other half, a 三角 to the next corner — which is
          // that mode's one orientation choice. With both modes off the 方块 tool has
          // nothing of its own to turn, so the key stops there rather than turning
          // whatever piece the 设备 folder was left on.
          else if (st.tool === 'wall') st.rotateWallSnap()
          else if (st.tool === 'block') {
            if (st.halfWall || st.triangles) st.rotateWallSnap()
          } else if (st.tool === 'rail') st.rotateRail()
          else if (st.tool === 'zone' && (st.zoneBrush === 'ticket' || st.zoneBrush === 'info')) st.rotateFacility()
          else if (st.tool === 'module') activateModuleBuilderShortcut(st.moduleType, st, 'R')
          break
        case 'tab':
          // 方块: Shift+Tab toggles generated walls for normal block patches.
          // 材质 uses Tab to cycle 单块 / 整面; elsewhere Tab keeps its own meaning
          // for the piece being placed: rail direction, stair or roof width, escalator
          // direction, the 闸机's lane or fence.
          e.preventDefault()
          if (st.tool === 'paint') st.setPaintMode(st.paintMode === 'single' ? 'surface' : st.paintMode === 'surface' ? 'volume' : 'single')
          else if (hostOwnsVerb('cycleCarriedLightPosition')) break
          else if (st.moveDraft?.module.type === 'light') st.cycleMoveLightPosition()
          else if (st.tool === 'module') activateModuleBuilderShortcut(st.moduleType, st, e.shiftKey ? 'Shift+Tab' : 'Tab')
          else if (st.tool === 'block' || st.tool === 'wall') {
            if (st.halfWall && !st.halfCorner && !e.shiftKey) st.toggleHalfWallAlign()
            else if (st.halfCorner && e.shiftKey) st.toggleHalfWallAlign()
            else if (st.halfCorner && !e.shiftKey && st.halfWallAlign === 'edge') st.rotateWallSnap()
            else if (st.triangles && !e.shiftKey) st.toggleTriKind()
            else if (e.shiftKey && st.tool === 'block') st.setAutoWalls(!st.autoWalls)
          } else if (st.tool === 'rail') st.cycleRailDir()
          else if (st.tool === 'tunnel') st.cycleTunnelLength()
          break
        case 'm':
          st.setTool(st.tool === 'move' ? st.previousTool : 'move')
          break
        case 'q':
          st.stepLevel(-1)
          break
        case 'e':
          st.stepLevel(1)
          break
        case 'x':
          st.setGhostOther(!st.ghostOtherLevels)
          break
        case 'c':
          st.setCutaway(!st.cutaway)
          break
        case 'h':
          if (st.hideUI) break
          st.setAutoCeiling(!st.autoCeiling)
          break
        // 隐藏界面: the editing lattice and the storey slice, off the picture
        // (`render/scene/systems/GridSystem.ts`, `render/levelSlicing.ts`).
        case 'u': {
          const next = !st.hideUI
          if (host) st.setHideUI(next)
          else toggleHideUiWithLoading(next, st.station.modules.length, () => st.setHideUI(next))
          break
        }
        case 'y':
          // Ctrl/⌘+**Y** is redo, beside Ctrl+Shift+Z (the guard above passes `y`
          // through with its modifier for exactly this); a plain **Y** is 隐藏剖切面
          // — the cut stays, its sheet and direction arrow go. Both live here
          // because a switch takes its first match: a second `case 'y'` below was
          // unreachable, so Ctrl+Y toggled the cut instead of redoing.
          if (e.ctrlKey || e.metaKey) {
            if (!hostOwnsVerb('redo')) st.redo()
          } else st.setHideSectionSurface(!st.hideSectionSurface)
          break
        case 'home':
          window.dispatchEvent(new CustomEvent('metro:frame'))
          break
        case 'delete':
        case 'backspace':
          if (st.selected?.kind === 'cell' || st.selected?.kind === 'module') e.preventDefault()
          if (!hostOwnsVerb('deleteSelection')) window.dispatchEvent(new CustomEvent('metro:delete'))
          break
        case 'z':
          if (e.ctrlKey || e.metaKey) {
            if (e.shiftKey) {
              if (!hostOwnsVerb('redo')) st.redo()
            } else if (!hostOwnsVerb('undo')) st.undo()
          } else {
            // Z is the 选择 tool (吸取 is P; 分区 is chosen from the rail).
            st.setTool('select')
          }
          break
        case 'escape': {
          // Never steal Escape while a key is held repeating or while a floating panel
          // or native popover (`:popover-open`) owns dismissal.
          if (e.defaultPrevented || e.repeat || st.timePanel || st.chartsPanel) break
          try { if (document.querySelector('dialog[open], :popover-open')) break } catch { /* ignore unsupported selector */ }
          // Escape cancels a carried piece, a pending cell gesture or the plan — the host's
          // own session state while it owns the document.
          if (hostOwnsVerb('cancelGesture')) break
          const action = resolveEditorEscapeAction({
            hostCancelled: false,
            hasPickDraft: st.pickDraft !== null,
            tool: st.tool,
            hasSelection: st.selected !== null,
            canReturnToStart: Boolean(onReturnToStartScreen),
          })
          if (action === 'cancel-pick') st.cancelPick()
          else if (action === 'select-tool') st.setTool('select')
          else if (action === 'clear-selection') st.select(null)
          else if (action === 'return-to-start') onReturnToStartScreen?.()
          break
        }
        case 'p':
          st.setTool(st.tool === 'pick' ? st.previousTool : 'pick')
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [save, onReturnToStartScreen])

  return (
    <StationHostProvider value={host ?? null}>
      <div className={`app${walkPhase === 'walking' ? ' walkActive' : ''}`}>
        <TopBar files={files} onReturnToStartScreen={onReturnToStartScreen} />
      <div className={`main${leftOpen ? '' : ' leftClosed'}${rightOpen ? '' : ' rightClosed'}`}>
        <div className="sideShell leftShell">
          <div id="leftMenu" className="sideContent" inert={!leftOpen}><LeftRail /></div>
          <CollapseButton open={leftOpen} onToggle={() => setLeftOpen((open) => !open)} controls="leftMenu" label={t('build_palette')} direction="left" />
        </div>
        <div className="stage">
          {viewport ?? <Viewport />}
        </div>
        <div className="sideShell rightShell">
          <div id="rightMenu" className="sideContent" inert={!rightOpen}><Inspector /></div>
          <CollapseButton open={rightOpen} onToggle={() => setRightOpen((open) => !open)} controls="rightMenu" label={t('inspector')} direction="right" />
        </div>
      </div>
      <BottomBar zooStatus={zooStatus} />
      {/* The 时刻 window floats over the game rather than covering it: the station it
          describes stays visible behind the panel (§9.6C). */}
      <TimePanel />
      {/* The 数据 window is the same kind of thing — a view over the run, floating over
          the station (§8.1) — and the status bar's own numbers are what opens it. */}
      <ChartsPanel />
      {notice && (
        <div className="toast" onClick={() => useStore.getState().setNotice(null)}>
          {translate(notice)}
        </div>
      )}
      {/* The 指示牌 board editor is a modal over everything, so the board is as big
          as the window will allow. */}
      <SignEditor />
      <Tutorial reveal={revealTutorial} />
      {/* The Three exploded view is a second viewport; a station host renders the
          exploded picture itself through `view.set exploded` (`11 D3`). */}
      {!host && <ExplodedView />}
      </div>
    </StationHostProvider>
  )
}
