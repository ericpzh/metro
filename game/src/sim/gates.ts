// Fare-gate policy — GAME-SPEC.md §4.5, §5.2 and §7.1.
//
// A gate is one of three kinds: entry only, exit only, or two-way. A one-way
// gate is a hard filter: an agent crossing the wrong way may not use it, and the
// walk graph does not even offer the edge, so routing sends it to a legal gate.
// A two-way turnstile is a single lane, so it passes one direction at a time:
// the first arrival fixes the lane, everyone queued behind in that direction
// goes through, and only when that side is empty can the lane flip — first come,
// first served. The piece is also either a working **lane** or the **fence** that
// closes a run (`cfg.door`, toggled with Tab): a fence machine has no lane at all,
// so it is no gate and only carries a 围栏 run. Which hand the lane is on is not a
// setting — `R` turns the piece. The pure predicates live here so the graph, the
// renderer and the tests all agree on the rules.

import { msg } from './i18n.ts'
import type { Cell, Module, GateDir, GateDoor, GateDoorStored, GateMode } from './types.ts'
import { rotateLocal } from './track.ts'

/** The 闸机 direction modes in toggle order: two-way (default), forward, reverse. */
export const GATE_MODES: readonly GateMode[] = ['both', 'in', 'out']

/** Normalize a stored or tool gate direction mode, defaulting to two-way (`both`). */
export function gateModeOf(mode: unknown): GateMode {
  return mode === 'in' || mode === 'out' ? mode : 'both'
}

/** The next direction mode in the toggle cycle (`both` → `in` → `out` → `both`). */
export function nextGateMode(mode: GateMode | undefined): GateMode {
  const cur = gateModeOf(mode)
  return GATE_MODES[(GATE_MODES.indexOf(cur) + 1) % GATE_MODES.length]
}

/** Localized builder tile label for a turnstile's travel direction mode. */
export function gateModeLabel(mode: GateMode | undefined): string {
  const cur = gateModeOf(mode)
  return msg(cur === 'in' ? 'gate_dir_in' : cur === 'out' ? 'gate_dir_out' : 'gate_dir_both')
}

/**
 * The allowed unit travel step `[dx, dy]` for a one-way turnstile, or `null` for a
 * two-way gate. Matches `GateModel.ts`'s indicator faces: `in` enters from local `-y`
 * and exits toward local `+y` (`rotateLocal(rot, 0, 1)`), while `out` runs the
 * opposite way (`rotateLocal(rot, 0, -1)`).
 */
export function gateDirection(rot: number | undefined, mode: GateMode | undefined): readonly [number, number] | null {
  const cur = gateModeOf(mode)
  if (cur === 'both') return null
  return rotateLocal(rot, 0, cur === 'in' ? 1 : -1)
}

/**
 * Physical crossing sign along a turnstile's passage axis: `+1` when moving along
 * local `-y → +y` (`in`), `-1` along local `+y → -y` (`out`), `0` if perpendicular
 * or stationary.
 */
export function gateTravelDir(rot: number | undefined, dx: number, dy: number): GateDir {
  const [fx, fy] = rotateLocal(rot, 0, 1)
  const dot = dx * fx + dy * fy
  return dot > 1e-5 ? 1 : dot < -1e-5 ? -1 : 0
}

/** The 闸机 choices in Tab order: the working lane (the default) and the fence. */
export const GATE_DOORS: readonly GateDoor[] = ['lane', 'fence']

/**
 * A gate's choice. A save written while the door *side* was a setting reads as a
 * lane whichever hand it named (the mirror is a rotation), and the old `none` as
 * the fence; a save from before the choice existed is a lane.
 */
export function gateDoorOf(gate: { cfg: { door?: GateDoorStored } }): GateDoor {
  const door = gate.cfg.door
  return door === 'fence' || door === 'none' ? 'fence' : 'lane'
}

/** The choice Tab steps to next. */
export function nextGateDoor(door: GateDoor | undefined): GateDoor {
  return GATE_DOORS[(GATE_DOORS.indexOf(door ?? 'lane') + 1) % GATE_DOORS.length]
}

/** True for a gate with a lane at all — a fence machine lets nobody through. */
export function gateHasLane(gate: { cfg: { door?: GateDoorStored } }): boolean {
  return gateDoorOf(gate) === 'lane'
}

/**
 * The unit world offset from a gate's cell to the side its solid machine body
 * stands on, or null for a fence machine, whose body is on one half with fence on
 * the other, so it presents a solid face on every side.
 *
 * The body is always built on the cell's local −x half; `R` turns the piece, so
 * the offset is that half turned with it, and a 90°-turned gate bolts its machine
 * to the matching world side.
 */
export function gateMachineSide(gate: { rot?: number; cfg: { door?: GateDoorStored } }): [number, number] | null {
  if (!gateHasLane(gate)) return null
  return rotateLocal(gate.rot, -1, 0)
}

/**
 * True when a fence run beside a gate may butt into the machine at the neighbour
 * offset (`dx`, `dy`) — the body faces that way, or the machine is a fence one and
 * solid all round. A fence on the **lane** side is not joined: it ends at the
 * doorway with its own end post, so the run is not welded across the opening.
 */
export function gateSolidFaces(gate: { rot?: number; cfg: { door?: GateDoorStored } }, dx: number, dy: number): boolean {
  const side = gateMachineSide(gate)
  if (!side) return true
  return side[0] === dx && side[1] === dy
}

/**
 * May a gate of `mode` pass a walker crossing in `dir`? `dir === 0` means the
 * step does not actually cross the fare line (both sides the same zone), so no
 * gate can be wrong about it — every mode passes it.
 */
export function gateAllows(mode: GateMode, dir: GateDir): boolean {
  if (dir === 0 || mode === 'both') return true
  return mode === 'in' ? dir === 1 : dir === -1
}

/**
 * The same rule, but for a two-way lane that is already committed: while `lane`
 * is not idle, only the committed direction (and directionless walkers) may be
 * served. A one-way gate ignores `lane` and always applies its own direction.
 */
export function gateLaneAllows(mode: GateMode, lane: GateDir, dir: GateDir): boolean {
  if (mode === 'both') return lane === 0 || dir === 0 || dir === lane
  return gateAllows(mode, dir)
}

/**
 * Index of the next queued agent a gate may serve, or -1 when every queued
 * agent is of the blocked direction. `dirs` is the queue in arrival order.
 * The caller removes the returned agent and, for a two-way gate, commits the
 * lane to that agent's direction.
 */
export function nextGateIndex(dirs: readonly GateDir[], mode: GateMode, lane: GateDir): number {
  for (let i = 0; i < dirs.length; i++) {
    if (gateLaneAllows(mode, lane, dirs[i])) return i
  }
  return -1
}

/** Old two-way gates may lack a rotation. Use the painted fare line for
 * both the cabinet and the walking graph. Generated outdoor ground must
 * not add a second, perpendicular crossing at the edge of the station. */
export function gateRotation(mod: Extract<Module, { type: 'gate' }>, cells: readonly Cell[]): number {
  if (mod.rot !== undefined || !gateHasLane(mod) || gateModeOf(mod.cfg.dir) !== 'both') return mod.rot ?? 0
  const here = cells.find(c => c.x === mod.x && c.y === mod.y && c.z === mod.z)
  if (!here) return 0
  let across = false
  for (const cell of cells) {
    if (cell.z !== mod.z || cell.fill !== 'solid' || cell.zone === here.zone) continue
    const dx = Math.abs(cell.x - mod.x), dy = Math.abs(cell.y - mod.y)
    if (dy === 1 && dx === 0) return 0
    if (dx === 1 && dy === 0) across = true
  }
  return across ? 3 : 0
}
