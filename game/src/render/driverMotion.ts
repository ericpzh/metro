// The curved Type D leaf needs the hinge axis nearer the inside face so its
// lower edge clears the rear jamb as the panel turns. Distances are in metres.
export const crewHingeInset = (express: boolean) => express ? .06 : .03
// Bring the guide face past the jamb lining so its slot stays exposed.
export const crewHingeOffset = (express: boolean) => express ? .035 : .028
export const crewDoorTravel = (express: boolean) => express ? .13 : .08

// Shared by the game and the train studio. X points toward the nose, Y across the car.
export function driverMotion(progress: number, returning: boolean, express: boolean, side: number,
  seatX: number, seatY: number, seatZ: number, doorX: number, halfWidth: number) {
  const ease = (a: number, b: number) => {
    const t = Math.max(0, Math.min(1, (progress - a) / (b - a)))
    return t * t * (3 - 2 * t)
  }
  const rise = ease(0, .15)
  // Unseat the whole leaf first. Reversing progress rotates it shut before reseating.
  const pull = crewDoorTravel(express) * ease(.06, .16)
  const swing = ease(.16, .39) * Math.PI / 2
  const across = ease(express ? .48 : .32, .90)
  const along = ease(.14, express ? .52 : .42)
  const dx = (doorX - seatX) * along
  const dy = (side * (halfWidth + .52) - seatY) * across
  const step = express ? 0 : .18 * ease(.50, .67) * (1 - ease(.67, .86))
  const turn = ease(.04, .24), watch = ease(.80, 1)
  const heading = express ? Math.PI * (1 - .5 * ease(.38, .60)) : Math.PI / 2
  const yaw = side * ((returning ? heading - Math.PI : heading) * turn * (1 - watch) +
    (returning ? -Math.PI : Math.PI) * watch)
  const distance = Math.hypot(dx, dy) * (returning ? -1 : 1)
  const gait = ease(.14, .33) * (1 - ease(.80, .92))
  return { x: seatX + dx, y: seatY + dy, z: seatZ + (.62 - seatZ) * along + step,
    yaw, distance, gait, rise, pull, swing }
}
