// The curved Type D leaf needs the hinge axis nearer the inside face so its
// lower edge clears the rear jamb as the panel turns. Distances are in metres.
export const crewHingeInset = (express: boolean) => express ? .06 : .03
// Bring the guide face past the jamb lining so its slot stays exposed.
export const crewHingeOffset = (express: boolean) => express ? .035 : .028
export const crewDoorTravel = (express: boolean) => express ? .13 : .08

// Sequenced driver exit / return milestones along `progress ∈ [0, 1]`:
//   0.00..0.16  stand up from (or sit back into) cab seat
//   0.14..0.40  walk between cab seat and inside of the closed crew door
//   0.38..0.70  reach out and manually unseat + swing the crew door (0.44..0.52 pull, 0.52..0.70 swing)
//   0.70..0.92  walk through the open doorway between cab and platform
//   0.86..1.00  turn to monitor the platform along the train
export const CREW_DOOR_INTERACT_START = .38
export const CREW_DOOR_PULL_START = .44
export const CREW_DOOR_PULL_END = .52
export const CREW_DOOR_SWING_END = .70
// Fraction of `TRAIN_DEPART_HOLD` (6 s) spent returning & seating (4.5 s), leaving 1.5 s seated in the cab before launch.
export const CREW_RETURN_SHARE = .75
// Trigger opening door warning 0.90 s before doors open (t = 4.10 s of 5 s berth hold).
export const CREW_OPEN_WARN_PROGRESS = .82
// During the 4.5 s return walk, triggering the 0.18 s-peak close slam at progress 0.48 (t = 2.34 s) lands right as the leaf reseats at 0.44 (t = 2.52 s).
export const CREW_DOOR_CLOSE_CUE_PROGRESS = .48
export const CREW_DOOR_CLIP_DURATION = .9
// The anime Sit clip places Hips/Chest ~0.215 m behind the rig origin so standing
// up lifts straight off the chair; shift the driver root forward of the seat pan
// centre so the back and upper arms sit cleanly in front of the backrest/bolsters.
export const CREW_SEAT_FORWARD = .22

function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  else if (d < -Math.PI) d += Math.PI * 2
  return a + d * t
}

// Shared by the game and the train studio. X points toward the nose, Y across the car.
export function driverMotion(progress: number, returning: boolean, express: boolean, side: number,
  seatX: number, seatY: number, seatZ: number, doorX: number, halfWidth: number) {
  const ease = (a: number, b: number, v = progress) => {
    const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
    return t * t * (3 - 2 * t)
  }
  const rise = ease(0, .16)
  const sitX = seatX + CREW_SEAT_FORWARD
  // Stand slightly toward the latch edge and clear of the inward swing arc while operating the door.
  const standX = doorX + (express ? .14 : .06)
  const standY = side * (halfWidth - (express ? .95 : .78))
  const walkDx = standX - sitX
  const walkDy = standY - seatY
  const walkDist = Math.hypot(walkDx, walkDy)
  const approach = ease(.14, .40)
  // Door stays shut until the driver walks up and reaches for the handle; reverse slams it shut before walking back.
  const pull = crewDoorTravel(express) * ease(CREW_DOOR_PULL_START, CREW_DOOR_PULL_END)
  const swing = ease(CREW_DOOR_PULL_END, CREW_DOOR_SWING_END) * Math.PI / 2
  const interact = progress > CREW_DOOR_INTERACT_START && progress < CREW_DOOR_SWING_END
  const doorU = interact
    ? (progress - CREW_DOOR_INTERACT_START) / (CREW_DOOR_SWING_END - CREW_DOOR_INTERACT_START)
    : -1
  const doorTime = interact ? (returning ? 1 - doorU : doorU) * CREW_DOOR_CLIP_DURATION : -1
  const exit = ease(CREW_DOOR_SWING_END, .92)
  const exitDx = doorX - standX
  const exitDy = side * (halfWidth + .52) - standY
  const dx = walkDx * approach + exitDx * exit
  const dy = walkDy * approach + exitDy * exit
  const step = express ? 0 : .18 * ease(.75, .82) * (1 - ease(.82, .90))
  const doorYaw = side * Math.PI / 2
  const watchYaw = side * Math.PI
  const toDoorYaw = walkDist > .25 ? Math.atan2(walkDy, walkDx) : doorYaw
  const toSeatYaw = walkDist > .25 ? Math.atan2(-walkDy, -walkDx) : 0
  let yaw: number
  if (!returning) {
    yaw = lerpAngle(0, toDoorYaw, ease(.04, .20))
    yaw = lerpAngle(yaw, doorYaw, ease(.32, .43))
    yaw = lerpAngle(yaw, watchYaw, ease(.86, 1))
  } else {
    const q = 1 - progress
    const inwardYaw = -doorYaw
    yaw = lerpAngle(watchYaw, inwardYaw, ease(0, .12, q))
    // Pivot 180° inside the cab toward the nose side so the driver faces the open door to close it.
    yaw += side * Math.PI * ease(.26, .36, q)
    yaw = lerpAngle(yaw, toSeatYaw, ease(.58, .68, q))
    yaw = lerpAngle(yaw, 0, ease(.82, .96, q))
  }
  const pathDist = walkDist * approach + Math.hypot(exitDx, exitDy) * exit
  const distance = pathDist * (returning ? -1 : 1)
  const gait1 = walkDist > .08 ? ease(.14, .20) * (1 - ease(.34, .40)) : 0
  const gait2 = ease(.70, .76) * (1 - ease(.87, .93))
  const gait = Math.max(gait1, gait2)
  return { x: sitX + dx, y: seatY + dy, z: seatZ + (.62 - seatZ) * approach + step,
    yaw, distance, gait, rise, pull, swing, doorTime }
}
