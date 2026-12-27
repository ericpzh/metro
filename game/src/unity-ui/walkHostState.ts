import type { WalkHudState, WalkTransportKind } from '../sim/walkMode.ts'

export interface WalkHostDropTarget {
  valid: boolean
  x: number
  y: number
  footZ: number
  floorZ: number
  floorLabel: string
}

export interface WalkHostState {
  phase: 'off' | 'dropping' | 'walking'
  cursorLocked: boolean
  dropTarget: WalkHostDropTarget | null
  hud: WalkHudState | null
}

const VALID_TRANSPORTS = new Set<WalkTransportKind>([
  'none',
  'stair',
  'escalator-up',
  'escalator-down',
  'walkway',
  'lift',
  'train',
])

export function parseWalkHostState(raw: unknown): WalkHostState | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const phaseRaw = o.phase
  const phase = phaseRaw === 'dropping' || phaseRaw === 'walking' ? phaseRaw : 'off'
  const cursorLocked = o.cursorLocked === true

  let dropTarget: WalkHostDropTarget | null = null
  if (o.dropTarget && typeof o.dropTarget === 'object') {
    const dt = o.dropTarget as Record<string, unknown>
    dropTarget = {
      valid: dt.valid === true,
      x: typeof dt.x === 'number' ? dt.x : 0,
      y: typeof dt.y === 'number' ? dt.y : 0,
      footZ: typeof dt.footZ === 'number' ? dt.footZ : 0,
      floorZ: typeof dt.floorZ === 'number' ? dt.floorZ : 0,
      floorLabel: typeof dt.floorLabel === 'string' ? dt.floorLabel : '',
    }
  }

  let hud: WalkHudState | null = null
  if (o.hud && typeof o.hud === 'object') {
    const h = o.hud as Record<string, unknown>
    const transportRaw = typeof h.transport === 'string' ? h.transport : 'none'
    const transport: WalkTransportKind = VALID_TRANSPORTS.has(transportRaw as WalkTransportKind)
      ? (transportRaw as WalkTransportKind)
      : 'none'

    let nearbyLift: WalkHudState['nearbyLift'] = null
    if (h.nearbyLift && typeof h.nearbyLift === 'object') {
      const nl = h.nearbyLift as Record<string, unknown>
      const levels = Array.isArray(nl.levels)
        ? nl.levels
            .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
            .map((l) => ({
              index: typeof l.index === 'number' ? l.index : 0,
              cellZ: typeof l.cellZ === 'number' ? l.cellZ : 0,
              label: typeof l.label === 'string' ? l.label : '',
              current: l.current === true,
            }))
        : []
      if (typeof nl.id === 'string' && nl.id) {
        nearbyLift = {
          id: nl.id,
          canEnter: nl.canEnter !== false,
          currentLevelIndex: typeof nl.currentLevelIndex === 'number' ? nl.currentLevelIndex : 0,
          levels,
        }
      }
    }

    let nearbyDoor: WalkHudState['nearbyDoor'] = null
    if (h.nearbyDoor && typeof h.nearbyDoor === 'object') {
      const nd = h.nearbyDoor as Record<string, unknown>
      if (typeof nd.id === 'string' && nd.id) {
        nearbyDoor = {
          id: nd.id,
          open: nd.open === true,
        }
      }
    }

    let activeLift: WalkHudState['activeLift'] = null
    if (h.activeLift && typeof h.activeLift === 'object') {
      const al = h.activeLift as Record<string, unknown>
      const lp = al.phase
      const liftPhase =
        lp === 'selecting' || lp === 'calling' || lp === 'open' || lp === 'closing' || lp === 'riding' ? lp : 'open'
      const levels = Array.isArray(al.levels)
        ? al.levels
            .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
            .map((l) => ({
              index: typeof l.index === 'number' ? l.index : 0,
              cellZ: typeof l.cellZ === 'number' ? l.cellZ : 0,
              label: typeof l.label === 'string' ? l.label : '',
              current: l.current === true,
              target: l.target === true,
            }))
        : []
      if (typeof al.id === 'string' && al.id) {
        const curIdx = typeof al.currentLevelIndex === 'number' ? al.currentLevelIndex : 0
        activeLift = {
          id: al.id,
          phase: liftPhase,
          inside: al.inside === true,
          dir: al.dir === -1 ? -1 : al.dir === 1 ? 1 : 0,
          currentLevelIndex: curIdx,
          targetLevelIndex: typeof al.targetLevelIndex === 'number' ? al.targetLevelIndex : curIdx,
          selectedLevelIndex: typeof al.selectedLevelIndex === 'number' ? al.selectedLevelIndex : curIdx,
          levels,
        }
      }
    }

    hud = {
      x: typeof h.x === 'number' ? h.x : 0,
      y: typeof h.y === 'number' ? h.y : 0,
      footZ: typeof h.footZ === 'number' ? h.footZ : 0,
      floorZ: typeof h.floorZ === 'number' ? h.floorZ : 0,
      floorLabel: typeof h.floorLabel === 'string' ? h.floorLabel : '',
      transport,
      nearbyLift,
      nearbyDoor,
      activeLift,
    }
  }

  return { phase, cursorLocked, dropTarget, hud }
}
