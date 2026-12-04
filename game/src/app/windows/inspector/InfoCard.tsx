import { msg, translate, t } from '../../../sim/i18n.ts'
import { useLanguage } from '../../i18n.ts'
// Lane A split (Phase 1): moved verbatim from app/App.tsx — the 信息 folder's
// body: the selected-piece card with the 移动 lift (GAME-SPEC.md §9.5), the
// 指示牌 board-editor entry (GAME-SPEC.md §5.8).
//
// The card's own acts are **icons, not words** — 移动 and 编辑指示牌面板 beside a
// selected piece, and the lift's own 确认 / 取消, which are a tick and a cross
// (`IoMdCheckmark` / `IoMdClose`, the same Ionicons the 移动 button is drawn from, so
// the card the button turns into is visibly the same card). A label apiece made it
// read as text where the rail reads as tiles; the glyph carries the meaning, the
// `aria-label` carries the name (which is also what a screen reader reads) and the
// `title` shows the same name as a native hover tooltip.
import { FaDoorOpen, FaEdit, FaRegEye } from 'react-icons/fa'
import { HiOutlineRefresh, HiSwitchVertical } from 'react-icons/hi'
import { IoMdCheckmark, IoMdClose, IoMdMove } from 'react-icons/io'
import { useMemo, useState, useSyncExternalStore } from 'react'
import { useStore, moduleLabel } from '../../store.ts'
import { isMovableModule } from '../../../sim/placement.ts'
import { assignMonitorCctvs } from '../../../sim/monitors.ts'
import { stationHostCommit, subscribeStationHostCommit, type HostCarriedMove } from '../../stationHostBridge.ts'
import { refreshTrackForSelection } from './refreshPlatform.ts'
import { LiftDoorModal } from './LiftDoorModal.tsx'

function subscribeHostCarried(listener: () => void): () => void {
  let innerUnsub: (() => void) | null = null
  const attach = (): void => {
    innerUnsub?.()
    innerUnsub = stationHostCommit()?.subscribeCarriedMove?.(listener) ?? null
  }
  attach()
  const outerUnsub = subscribeStationHostCommit(() => {
    attach()
    listener()
  })
  return () => {
    innerUnsub?.()
    outerUnsub()
  }
}

function getHostCarriedSnapshot(): HostCarriedMove | null {
  const port = stationHostCommit()
  if (!port || !port.ownsStation()) return null
  return port.getCarriedMove?.() ?? null
}

export function InfoCard(): React.ReactElement {
  useLanguage()
  const selected = useStore((s) => s.selected)
  const staffRoute = selected?.kind === 'staff' && selected.moving &&
    (selected.role === 'office' || selected.role === 'mechanic' || selected.role === 'cleaner' || selected.role === 'driver')
    ? `staff_route_${selected.role}` as const : 'staff_route_fixed'
  const followAgentId = useStore((s) => s.followAgentId)
  const cctvViewId = useStore((s) => s.cctvViewId)
  const monitorPages = useStore((s) => s.monitorPages)
  const moveDraft = useStore((s) => s.moveDraft)
  const hostCarried = useSyncExternalStore(subscribeHostCarried, getHostCarriedSnapshot, () => null)
  const station = useStore((s) => (s.selected?.kind === 'module' || hostCarried !== null ? s.station : null))
  const stationModules = station?.modules ?? null
  const openSignEditor = useStore((s) => s.openSignEditor)
  // The selected piece, when the selection is a placed module — what 移动 acts on.
  const selectedModule = selected?.kind === 'module' && stationModules ? stationModules.find((m) => m.id === selected.key) : undefined
  const hostCarriedModule = hostCarried !== null && stationModules ? stationModules.find((m) => m.id === hostCarried.moduleId) : undefined
  const refreshTrack = stationModules ? refreshTrackForSelection(stationModules, selectedModule) : undefined
  const liftModule = selectedModule?.type === 'lift' ? selectedModule : undefined
  const isSign = selectedModule?.type === 'sign'
  const isCctv = selectedModule?.type === 'cctv'
  const isMonitor = selectedModule?.type === 'monitor'
  const monitorAssignment = useMemo(() => {
    if (!isMonitor || !station || !selectedModule) return null
    const pageMap = new Map<string, number>(Object.entries(monitorPages))
    return assignMonitorCctvs(station, pageMap).byMonitor.get(selectedModule.id) ?? null
  }, [isMonitor, station, selectedModule, monitorPages])
  const monitorPrimaryCam = useMemo(() => {
    if (!monitorAssignment) return null
    return monitorAssignment.slots.find((slot) => slot !== null) ?? null
  }, [monitorAssignment])
  const monitorActiveCount = useMemo(() => {
    if (!monitorAssignment) return 0
    return monitorAssignment.slots.filter((slot) => slot !== null).length
  }, [monitorAssignment])
  const movable = selectedModule !== undefined && isMovableModule(selectedModule)
  // The elevator door picker is a modal over the column, opened from the card.
  const [doorModal, setDoorModal] = useState(false)
  // The lift's own controls take the card over the moment a piece is in the air, so
  // they are read from the lift rather than from the selection: whatever is selected,
  // the tick and the cross are always where the 移动 button was.
  const activeMove = moveDraft
    ? {
        module: moveDraft.module,
        at: moveDraft.at,
        canDrop: moveDraft.at !== null && moveDraft.candidate !== null && moveDraft.reason === '',
        reason: moveDraft.reason,
      }
    : hostCarried && hostCarriedModule
      ? {
          module: hostCarriedModule,
          at: hostCarried.at,
          canDrop: hostCarried.canDrop,
          reason: hostCarried.reason,
        }
      : null
  const canDrop = activeMove !== null && activeMove.canDrop

  return (
    <>
      {selected || activeMove ? (
        <div className="card infoSelectionCard">
          {activeMove ? (
            // 移动 (§9.5): while a piece is in the air this card **is** the move's
            // control surface — the same place the 移动 button was pressed, so
            // there is nothing to look for anywhere else. The 3D view shows the
            // translucent ghost under the pointer; here is where it is, whether it
            // will land, and the two ways out of it.
            <div className="infoCardLayout">
              <div className="infoCardDetails">
              <div className="kv">
                <span>{t('move')}</span>
                <b>{translate(moduleLabel(activeMove.module))}</b>
              </div>
              <div className="kv">
                <span>{t('position')}</span>
                <b className={canDrop ? undefined : 'bad'}>
                  {translate(activeMove.at ? `(${activeMove.at.x}, ${activeMove.at.y}, ${activeMove.at.z})` : msg('move_to_the_new_location'))}
                </b>
              </div>
              {activeMove.reason !== '' && <div className="moveReason small">{translate(activeMove.reason)}</div>}
              </div>
              <div className="infoCardActions">
                <button
                  className="chip primary iconOnly"
                  disabled={!canDrop}
                  aria-label={t('confirm_move')}
                  title={t('confirm_move')}
                  onClick={() => useStore.getState().confirmMove()}
                >
                  <IoMdCheckmark />
                </button>
                <button
                  className="chip iconOnly"
                  aria-label={t('cancel_move')}
                  title={t('cancel_move')}
                  onClick={() => useStore.getState().cancelMove()}
                >
                  <IoMdClose />
                </button>
              </div>
            </div>
          ) : selected ? (
            <>
            <div className="infoCardLayout">
              <div className="infoCardDetails">
              <div className="kv">
                <span>{t('selected')}</span>
                <b>{translate(selected.label)}</b>
              </div>
              <div className="kv">
                <span>{t('type')}</span>
                <b>{t(selected.kind === 'staff' ? 'station_staff' : selected.kind === 'module' ? 'equipment' :
                  selected.kind === 'agent' ? 'passenger' : 'block')}</b>
              </div>
              {selected.kind === 'staff' && <div className="kv">
                <span>{t('staff_route')}</span>
                <b>{t(staffRoute)}</b>
              </div>}
              {isMonitor && monitorAssignment && <div className="kv">
                <span>{t('monitor_feeds')}</span>
                <b>{monitorActiveCount === 0
                  ? t('monitor_no_cctv')
                  : monitorAssignment.mount === 'ceiling' && monitorPrimaryCam
                    ? `${monitorPrimaryCam.label} · ${monitorPrimaryCam.floorCode}`
                    : t('monitor_feeds_count', monitorActiveCount, monitorAssignment.page + 1, monitorAssignment.pageCount)}</b>
              </div>}
              </div>
              <div className="infoCardActions">
                {selected.kind === 'agent' && (
                  <button className="chip iconOnly" aria-label={t('passenger_eye_view')}
                    title={t('passenger_eye_view')}
                    aria-pressed={followAgentId === Number(selected.key)}
                    onClick={() => {
                      const st = useStore.getState()
                      if (st.followAgentId !== null) st.endPassengerView()
                      else st.followPassenger(Number(selected.key))
                    }}>
                    <FaRegEye />
                  </button>
                )}
                {selected.kind === 'module' && (
                  <button
                    className="chip primary iconOnly"
                    disabled={!movable}
                    aria-label={t('move_value', translate(selected.label))}
                    title={t('move_value', translate(selected.label))}
                    onClick={() => useStore.getState().liftModule(selected.key)}
                  >
                    <IoMdMove />
                  </button>
                )}
                {liftModule && (
                  <button
                    className="chip iconOnly"
                    aria-label={t('configure_lift_doors')}
                    title={t('configure_lift_doors')}
                    aria-haspopup="dialog"
                    onClick={() => setDoorModal(true)}
                  >
                    <FaDoorOpen />
                  </button>
                )}
                {(selectedModule?.type === 'escalator' || selectedModule?.type === 'walkway') && (
                  <button
                    className="chip iconOnly"
                    aria-label={t(selectedModule.type === 'walkway' ? 'reverse_walkway' : 'reverse_escalator')}
                    title={t(selectedModule.type === 'walkway' ? 'reverse_walkway' : 'reverse_escalator')}
                    onClick={() => useStore.getState().switchRunDirection(selectedModule.id)}
                  >
                    <HiSwitchVertical />
                  </button>
                )}
                {selectedModule?.type === 'road' && selectedModule.cfg.direction === 'one-way' && (
                  <button
                    className="chip iconOnly"
                    aria-label={t('reverse_road')}
                    title={t('reverse_road')}
                    onClick={() => useStore.getState().switchRoadDirection(selectedModule.id)}
                  >
                    <HiSwitchVertical />
                  </button>
                )}
                {refreshTrack && (
                  <button
                    className="chip iconOnly"
                    aria-label={t('refresh_selected_platform_doors')}
                    title={t('refresh_selected_platform_doors')}
                    onClick={() => useStore.getState().regenRail(refreshTrack.id)}
                  >
                    <HiOutlineRefresh />
                  </button>
                )}
                {isSign && (
                  <button
                    className="chip iconOnly"
                    aria-label={t('edit_sign_board')}
                    title={t('edit_sign_board')}
                    onClick={() => openSignEditor(selected.key)}
                  >
                    <FaEdit />
                  </button>
                )}
                {isCctv && selectedModule && (
                  <button
                    className="chip iconOnly"
                    aria-label={t('cctv_eye_view')}
                    title={t('cctv_eye_view')}
                    aria-pressed={cctvViewId === selectedModule.id}
                    onClick={() => {
                      const st = useStore.getState()
                      if (st.cctvViewId === selectedModule.id) st.endCctvView()
                      else st.viewCctv(selectedModule.id)
                    }}
                  >
                    <FaRegEye />
                  </button>
                )}
                {isMonitor && selectedModule && monitorPrimaryCam && (
                  <button
                    className="chip iconOnly"
                    aria-label={t('monitor_peek_feed')}
                    title={t('monitor_peek_feed')}
                    aria-pressed={cctvViewId === monitorPrimaryCam.moduleId}
                    onClick={() => {
                      const st = useStore.getState()
                      if (st.cctvViewId === monitorPrimaryCam.moduleId) st.endCctvView()
                      else st.viewCctv(monitorPrimaryCam.moduleId)
                    }}
                  >
                    <FaRegEye />
                  </button>
                )}
                {isMonitor && selectedModule && monitorAssignment && monitorAssignment.pageCount > 1 && (
                  <button
                    className="chip iconOnly"
                    aria-label={t('monitor_next_feeds')}
                    title={t('monitor_next_feeds')}
                    onClick={() => useStore.getState().cycleMonitorPage(selectedModule.id, 1)}
                  >
                    <HiSwitchVertical />
                  </button>
                )}
                {isMonitor && monitorActiveCount > 0 && (
                  <button
                    className="chip iconOnly"
                    aria-label={t('monitor_refresh_feeds')}
                    title={t('monitor_refresh_feeds')}
                    onClick={() => useStore.getState().refreshMonitors()}
                  >
                    <HiOutlineRefresh />
                  </button>
                )}
              </div>
            </div>
            </>
          ) : null}
        </div>
      ) : (
        <div className="muted small">{t('nothing_selected_yet')}</div>
      )}
      {doorModal && liftModule && <LiftDoorModal mod={liftModule} onClose={() => setDoorModal(false)} />}
    </>
  )
}
