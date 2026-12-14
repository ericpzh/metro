import { useRef, useState } from 'react'
import { Slider } from '../../Slider.tsx'
import { useStore } from '../../store.ts'
import { useLanguage } from '../../i18n.ts'
import { t } from '../../../sim/i18n.ts'
import { SIM_DAY, timeOfDayOf, type PeakWindows, type TimeSpan } from '../../../sim/constants.ts'
import { SERVICE_LATEST, clockTextOf } from '../../../sim/clock.ts'
import { useSimulationAvailability } from '../../../unity-web/playbackControls.ts'

/** A span of the day on the 24 h bar, as CSS. The window and every peak use it. */
function span(from: number, to: number): { left: string; width: string } {
  return { left: `${(from / SIM_DAY) * 100}%`, width: `${((to - from) / SIM_DAY) * 100}%` }
}

/** Snap an arbitrary seconds value to whole minutes inside `00:00 .. 23:59`. */
export function clampTimeOfDayMinute(seconds: number): number {
  if (!Number.isFinite(seconds)) return 0
  return Math.max(0, Math.min(SERVICE_LATEST, Math.round(seconds / 60) * 60))
}

export interface TimeOfDaySliderProps {
  simTime: number | null
  service: TimeSpan
  peaks: PeakWindows
  /** Live draft time-of-day (seconds since midnight) while dragging, or null on release. */
  onDraftChange?: (timeOfDay: number | null) => void
}

/**
 * Interactive 24-hour time-of-day scrubber layered over the operating-hours /
 * peak-window day bar in the floating `TimePanel` (`客流`) window, keeping
 * Web and Unity in lockstep.
 */
export function TimeOfDaySlider({
  simTime,
  service,
  peaks,
  onDraftChange,
}: TimeOfDaySliderProps): React.ReactElement {
  useLanguage()
  const seekToTimeOfDay = useStore((s) => s.seekToTimeOfDay)
  const available = useSimulationAvailability()
  const [draft, setDraft] = useState<number | null>(null)
  const draggingRef = useRef(false)

  const liveTimeOfDay = simTime === null ? 0 : timeOfDayOf(simTime)
  const sliderValue = draft ?? clampTimeOfDayMinute(liveTimeOfDay)
  const playheadFraction = draft !== null
    ? draft / SERVICE_LATEST
    : simTime === null
      ? 0
      : liveTimeOfDay / SIM_DAY
  const canSeek = available.seek && simTime !== null

  return (
    <>
      <div className="clockScrub">
        <span className="clockTrack" aria-hidden="true">
          <i className="clockOpen" style={span(service.from, service.to)} />
          {peaks.map((p, i) => (
            <i key={i} className="clockPeak" style={span(p.from, p.to)} />
          ))}
          <i className="clockNow" style={{ left: `${playheadFraction * 100}%` }} />
        </span>
        <Slider
          className="clockSlider"
          min={0}
          max={SERVICE_LATEST}
          step={60}
          value={sliderValue}
          disabled={!canSeek}
          aria-label={t('time_of_day')}
          aria-valuetext={clockTextOf(sliderValue)}
          onDragStart={() => {
            draggingRef.current = true
          }}
          onValueChange={(next) => {
            const snapped = clampTimeOfDayMinute(next)
            if (draggingRef.current) {
              setDraft(snapped)
              onDraftChange?.(snapped)
            }
            seekToTimeOfDay(snapped)
          }}
          onDragEnd={() => {
            draggingRef.current = false
            setDraft(null)
            onDraftChange?.(null)
          }}
        />
      </div>
      <span className="clockHours" aria-hidden="true">
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>24</span>
      </span>
    </>
  )
}
