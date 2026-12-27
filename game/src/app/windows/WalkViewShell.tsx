import type React from 'react'
import { IoArrowBackOutline } from 'react-icons/io5'
import { t } from '../../sim/i18n.ts'
import type { WalkHudState } from '../../sim/walkMode.ts'
import { useLanguage } from '../i18n.ts'
import { SimulationControls } from './topbar/SimulationControls.tsx'
import { SettingsMenu } from './topbar/SettingsMenu.tsx'
import { PegmanSvg } from './WalkPegmanOverlay.tsx'

export interface WalkViewShellProps {
  hud: WalkHudState
  freeCursor: boolean
  unityHost?: boolean
  onClose: () => void
  onRelocate: () => void
  onInteractElevator: () => void
  onSelectLiftFloor: (levelIndex: number) => void
  onHoverLiftFloor?: (levelIndex: number) => void
  onCancelLift?: () => void
}

/**
 * Shared standalone Walk Mode UI chrome for both Web and Unity desktop.
 * Mirrors `ExplodedViewShell`'s top toolbar + bottom hint strip while leaving
 * the full 3D viewport unobstructed for first-person walkthroughs.
 */
export function WalkViewShell({
  hud,
  freeCursor,
  unityHost = false,
  onClose,
  onRelocate,
  onInteractElevator,
  onSelectLiftFloor,
  onHoverLiftFloor,
  onCancelLift,
}: WalkViewShellProps): React.ReactElement {
  useLanguage()

  const transportLabel =
    hud.transport === 'escalator-up'
      ? t('walk_riding_escalator_up')
      : hud.transport === 'escalator-down'
        ? t('walk_riding_escalator_down')
        : hud.transport === 'walkway'
          ? t('walk_riding_walkway')
          : hud.transport === 'train'
            ? t('walk_riding_train')
            : null

  // Display elevator buttons top-floor first (matching physical elevator panels),
  // with 1-based keyboard shortcuts matching the displayed top-to-bottom order.
  const activeLift = hud.activeLift
  const isSelectingLift = activeLift?.phase === 'selecting'
  const showLiftPanel = Boolean(
    activeLift && (activeLift.phase === 'selecting' || activeLift.phase === 'closing' || activeLift.phase === 'riding'),
  )
  const liftButtons = activeLift
    ? [...activeLift.levels].reverse().map((lvl, displayIdx) => ({
        ...lvl,
        shortcut: displayIdx + 1,
        selected: isSelectingLift && lvl.index === activeLift.selectedLevelIndex,
      }))
    : []

  const elevatorStatus = activeLift
    ? activeLift.phase === 'riding'
      ? activeLift.dir >= 0
        ? t('walk_elevator_moving_up')
        : t('walk_elevator_moving_down')
      : activeLift.phase === 'closing'
        ? t('walk_elevator_closing')
        : t('walk_elevator_step_in')
    : null

  return (
    <div
      className="walkViewer"
      data-unity-host={unityHost ? 'true' : undefined}
      data-free-cursor={freeCursor ? 'true' : 'false'}
      role="region"
      aria-label={t('walk_mode_title')}
    >
      <header className="walkToolbar" onPointerDown={(e) => e.stopPropagation()}>
        <div className="walkToolbarTitle">
          <strong>{t('walk_mode_title')}</strong>
          <span className="walkFloorChip">
            {hud.floorLabel} · {hud.floorZ > 0 ? `+${hud.floorZ}` : hud.floorZ} m
          </span>
        </div>
        <button
          type="button"
          className="walkRelocate"
          onClick={onRelocate}
          aria-label={t('walk_relocate')}
          title={t('walk_relocate')}
        >
          <PegmanSvg className="walkRelocateIcon" />
          <span>{t('walk_relocate')}</span>
        </button>
        <div className="walkToolbarControls">
          <button
            type="button"
            className="walkBack"
            onClick={onClose}
            aria-label={t('back_to_game')}
            title={t('back_to_game')}
          >
            <IoArrowBackOutline />
          </button>
          <SimulationControls />
          <SettingsMenu />
        </div>
      </header>

      <div className="walkStageOverlay">
        {!freeCursor && <div className="walkReticle" aria-hidden="true" />}

        {transportLabel && (
          <div className="walkStatusPill" role="status">
            {transportLabel}
          </div>
        )}

        {!activeLift && hud.nearbyLift && (
          <button
            type="button"
            className="walkInteractPrompt"
            onClick={onInteractElevator}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <kbd>{'E'}</kbd>
            <span>{t('walk_take_elevator')}</span>
          </button>
        )}

        {!activeLift && !hud.nearbyLift && hud.nearbyDoor && (
          <button
            type="button"
            className="walkInteractPrompt"
            onClick={onInteractElevator}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <kbd>{'E'}</kbd>
            <span>{hud.nearbyDoor.open ? t('walk_close_door') : t('walk_open_door')}</span>
          </button>
        )}

        {activeLift && activeLift.phase === 'open' && (
          <div className="walkStatusPill" role="status">
            {t('walk_elevator_arrived')}
          </div>
        )}

        {showLiftPanel && activeLift && (
          <aside
            className={`walkElevatorPanel${isSelectingLift ? ' selecting' : ''}`}
            aria-label={t('walk_elevator_title')}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="walkElevatorHeader">
              <div className="walkElevatorHeaderRow">
                <strong>{t('walk_elevator_title')}</strong>
                {isSelectingLift && onCancelLift && (
                  <button
                    type="button"
                    className="walkElevatorClose"
                    onClick={onCancelLift}
                    aria-label={t('cancel')}
                    title="Esc"
                  >
                    {'×'}
                  </button>
                )}
              </div>
              <span>{elevatorStatus}</span>
            </div>
            <div className="walkElevatorButtons">
              {liftButtons.map((btn) => (
                <button
                  key={btn.index}
                  type="button"
                  className={`walkElevatorBtn${btn.current ? ' current' : ''}${btn.target ? ' target' : ''}${btn.selected ? ' selected' : ''}`}
                  disabled={!isSelectingLift}
                  onMouseEnter={() => { if (isSelectingLift) onHoverLiftFloor?.(btn.index) }}
                  onClick={() => onSelectLiftFloor(btn.index)}
                >
                  {btn.shortcut <= 9 && <kbd>{btn.shortcut}</kbd>}
                  <span className="walkElevatorFloorLabel">
                    {btn.selected ? '▸ ' : ''}
                    {btn.label}
                  </span>
                  <span className="walkElevatorFloorZ">
                    {btn.cellZ > 0 ? `+${btn.cellZ}` : btn.cellZ} m
                  </span>
                </button>
              ))}
            </div>
          </aside>
        )}
      </div>

      <footer className="walkFooter" onPointerDown={(e) => e.stopPropagation()}>
        <span>{t('walk_controls_hint')}</span>
      </footer>
    </div>
  )
}
