/** One snapshot of a walker approaching or crossing a public doorway. */
export function approachesPublicDoor(door: { x: number; y: number; nx: number; ny: number; width: number },
  fromX: number, fromY: number, x: number, y: number): boolean {
  const { nx, ny } = door
  const forward = (x - fromX) * nx + (y - fromY) * ny
  if (Math.abs(forward) < .05) return false
  const side = (fromX - door.x) * nx + (fromY - door.y) * ny
  const crossing = -side / forward
  if (crossing < 0 || crossing > 1.8 || Math.abs(side + forward) > 1.1) return false
  const crossX = fromX + (x - fromX) * crossing - door.x
  const crossY = fromY + (y - fromY) * crossing - door.y
  return Math.abs(crossY * nx - crossX * ny) < door.width / 2
}
