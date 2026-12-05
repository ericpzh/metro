// Drive analogue hands and digital displays from the same interpolated station time.

import { reposeClockHands } from '../../models.ts'
import type { ClockRig } from '../../models.ts'
import type { SimCalendar } from '../../../sim/clock.ts'
import { storeyBand } from '../../../sim/constants.ts'
import { trainCountdown, type TrainService } from '../../../sim/trainSchedule.ts'
import type { LineDef } from '../../../sim/types.ts'
import { nearestTrainService } from '../../stationDisplay.ts'
import { SceneSystem } from './SceneSystem.ts'

function updateRig(rig: ClockRig, seconds: number, calendar?: SimCalendar): void {
  if (rig.updateDisplay) rig.updateDisplay(seconds, calendar)
  else reposeClockHands(rig, seconds)
}

/**
 * How far the sim clock may advance between two snapshots and still be **swept** rather than
 * **set**.
 *
 * One snapshot is one tick — a sim second at every speed, because fast-forward multiplies
 * ticks and never the step (`sim/constants.ts`), so consecutive snapshots are a second apart
 * however fast the clock runs. A wider gap is not the clock running: it is a **seek** (the
 * 时刻 window's calendar pick), a station load or a restart, and a clock that swept round to
 * a date a day away would be showing a journey the station never made. It is set instead,
 * the way a real station clock is set.
 */
const CLOCK_SWEEP_MAX_S = 60

export class ClockSystem extends SceneSystem {
  /**
   * Every placed 时钟's hands, in build order. `ModuleSystem` hands them over as it builds the
   * modules and empties the list with them, so a rig never outlives the dial it turns.
   */
  clockRigs: ClockRig[] = []
  /**
   * The hands of the **hover ghost**, if one is up. A preview is not a document piece: it is
   * rebuilt on every cell the pointer crosses and dropped with the ghost
   * (`GhostSystem.clearModulePreview`), which is why its rigs live in their own list. They are
   * turned by the same sweep as a placed clock's, because the ghost is the piece a click would
   * place — a preview reading 10:09 while every clock on the wall reads the sim's time is exactly
   * the surprise the hover exists to prevent.
   */
  previewRigs: ClockRig[] = []
  /** The sim clock at the last two snapshots, so the hands can sweep between them. */
  private from = 0
  private to = 0
  /**
   * False until a snapshot has named a time. Until then a piece keeps the pose it was built
   * with (10:09), which is what a station does before the sim has said what time it is.
   */
  private have = false
  private applied = new WeakMap<ClockRig, { seconds: number; calendar: SimCalendar | undefined }>()
  private services: readonly TrainService[] = []
  private lines: readonly LineDef[] | undefined
  private levelBase: number | undefined
  private countdownsApplied = new WeakSet<ClockRig>()

  private applyRig(rig: ClockRig, seconds: number, calendar: SimCalendar | undefined): void {
    if (rig.countdown) {
      if (this.countdownsApplied.has(rig)) return
      this.countdownsApplied.add(rig)
      const [x, y, z] = rig.countdown.at
      const service = nearestTrainService(this.lines ?? [], this.services, [x, y, storeyBand(z, this.levelBase)])
      rig.countdown.update(trainCountdown(service))
      return
    }
    const prev = this.applied.get(rig)
    if (prev && prev.seconds === seconds && prev.calendar === calendar) return
    updateRig(rig, seconds, calendar)
    if (prev) {
      prev.seconds = seconds
      prev.calendar = calendar
    } else {
      this.applied.set(rig, { seconds, calendar })
    }
  }

  /**
   * One state frame's sim clock, in seconds since the run began — the same number the worker
   * sends for the 电视 plate's own clock (`PlateSystem.setSimClock`), so the two readouts
   * cannot be given different times.
   *
   * A value at or past the last one and within `CLOCK_SWEEP_MAX_S` of it is the clock running
   * and becomes the next sweep's end; anything else — a jump forward, or a step back — is a
   * set, and the hands move to it without spinning through the hours in between.
   */
  setSimTime(simTime: number, services: readonly TrainService[] = []): void {
    if (services !== this.services) {
      this.services = services
      this.countdownsApplied = new WeakSet()
    }
    const running = this.have && simTime >= this.to && simTime - this.to <= CLOCK_SWEEP_MAX_S
    this.from = running ? this.to : simTime
    this.to = simTime
    this.have = true
  }

  /**
   * Turn every dial's hands to the sim clock, swept between the last two snapshots over the
   * same `stateIntervalMs` window the consists glide and the lift cabins travel on. The hands
   * therefore run at the speed the sim is running at, and **stop when it stops**: while paused
   * no snapshot arrives, the interpolation reaches its end and stays there.
   *
   * A hover ghost's hands are set from the same instant as a placed piece's — one clock, whoever
   * is drawing it.
   */
  updateClocks(now: number): void {
    const clockCount = this.clockRigs.length
    const previewCount = this.previewRigs.length
    if (!this.have || (clockCount === 0 && previewCount === 0)) return
    const alpha = Math.min(1, Math.max(0, (now - this.ctx.lastStateTime) / this.ctx.stateIntervalMs))
    const seconds = this.from + (this.to - this.from) * alpha
    const calendar = this.ctx.stationData?.calendar
    const lines = this.ctx.stationData?.lines
    const levelBase = this.ctx.stationData?.levelBase
    if (lines !== this.lines || levelBase !== this.levelBase) {
      this.lines = lines
      this.levelBase = levelBase
      this.countdownsApplied = new WeakSet()
    }
    for (let i = 0; i < clockCount; i++) this.applyRig(this.clockRigs[i], seconds, calendar)
    for (let i = 0; i < previewCount; i++) this.applyRig(this.previewRigs[i], seconds, calendar)
  }
}
