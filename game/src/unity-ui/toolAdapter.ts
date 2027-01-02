// The Unity shell's **tool adapter** (plan 27 §2): one typed two-way translation between the
// shared React UI's tool state and the host's committed tool session.
//
// Three rules make this a seam rather than glue:
//
// 1. **Canonical names.** The shell sends the shared UI's own `Tool` union (`block`, `wall`,
//    `zone`, `rail`, `tunnel`, …). The host normalizes the two legacy names this shell used
//    before (`floor` → `block`, `gate` → the 闸机 tile under `module`), so an older packaged
//    player still reaches a tool without teaching the UI two vocabularies.
// 2. **The host owns the committed tool.** A `tool.set` ack, or a `tool.get`, carries the
//    tool the host actually holds; `adoptHostTool` moves the store onto it without echoing a
//    second `tool.set` that would overwrite the host's own settings (`applyingHostTool`).
// 3. **Every setting travels.** A tool whose `R`/`Tab`/tile setting is missing from the
//    payload draws the wrong ghost under a still pointer, and nothing but a pointer move
//    would ever correct it. The list below is the whole of `ToolSlice`, `RailSlice` and
//    `PaintSlice`'s tool-relevant state, and `settingsKey` is what the shell compares so an
//    unchanged state never sends a command.

/** The shared UI's own tool union (a superset of what this host implements today). */
export type ShellTool = 'select' | 'pick' | 'move' | 'block' | 'wall' | 'delete' | 'module' | 'paint' | 'zone' | 'rail' | 'tunnel'

/** One scalar a tool setting carries. */
export type Setting = string | number | boolean | null

/**
 * The state the adapter reads. It is a structural slice of the app store, so a test can feed
 * it a literal and the production mount passes `useStore.getState()`. Every field is the
 * slice's own name — no second vocabulary.
 */
export interface ToolAdapterState {
  tool: ShellTool | 'quick'
  buildAxis?: number
  moduleType: string
  moduleRot: number
  moduleAlign?: Setting
  moduleSpanAlign?: Setting
  gateDoor: Setting
  gateDir?: Setting
  exitLightArrow?: Setting
  tactileColour?: Setting
  sidewalkFlat?: boolean
  forestDensity?: Setting
  exitWidth?: Setting
  curtainWidth: Setting
  curtainHeight: Setting
  mirrorWidth?: Setting
  mirrorHeight?: Setting
  doorWide: Setting
  doorHeight?: Setting
  stairWidth: Setting
  stairLift: Setting
  stairBlockHeight: Setting
  pillarLength: Setting
  roofWidth: Setting
  roofPlateSnap: Setting
  escalatorDir: Setting
  escalatorWidth: Setting
  escalatorSpan: Setting
  rampLength: Setting
  doubleRampLength: Setting
  tripleRampLength: Setting
  liftInterval: Setting
  liftSize: Setting
  balustradeStyle: Setting
  liftStyle: Setting
  walkwayLength: Setting
  bridgeLength: Setting
  bridgeRailing: Setting
  bridgeCatenaryStyle: Setting
  bridgeStopper: boolean
  counterLength: Setting
  hangerLength: Setting
  psdEndHeight: Setting
  lightPosition: Setting
  calligraphyAxis?: Setting
  calligraphyEnglish: Setting
  calligraphyColour?: Setting
  guideExitId: string | null
  roadWidth: Setting
  roadDirection: Setting
  roadAutoFixtures?: boolean
  roadRoadside?: Setting
  parkingLines?: boolean
  parkingVehicleDensity?: Setting
  parkingGateWidth?: Setting
  parkingGateOpen?: boolean
  lineSpacing: Setting
  zoneBrush: unknown
  facilityRot: Setting
  wallSnapCycle: number
  halfWall: boolean
  halfCorner: boolean
  halfWallAlign?: Setting
  triangles: boolean
  triKind: Setting
  autoWalls: boolean
  suspendedCeiling: boolean
  railLineId: string
  railDir: Setting
  railRot: number
  railCatenaryStyle: Setting
  trackBed?: Setting
  railAlightSide?: Setting
  railBoardSide?: Setting
  tunnelLength: Setting
  tunnelLining: Setting
  paintMode: Setting
  paintBaseMode: Setting
  paintFinish: Setting
  currentBoards?: { readonly front: readonly unknown[]; readonly back: readonly unknown[]; readonly frontBg?: string; readonly backBg?: string } | null
}

/** The `settings` object a `tool.set` carries. Keys are the host's own vocabulary. */
export type ToolSettings = Record<string, string | number | boolean | null>

/** The production `tool.set` payload builder: the whole of the tool state that shapes a ghost. */
export function settingsFor(state: ToolAdapterState): ToolSettings {
  return {
    buildAxis: state.buildAxis ?? 0,
    moduleType: state.moduleType,
    rotation: state.moduleRot,
    moduleAlign: state.moduleAlign ?? 'default',
    moduleSpanAlign: state.moduleSpanAlign ?? 'default',
    rotationRail: state.railRot,
    lineId: state.railLineId,
    gateDoor: state.gateDoor,
    gateDir: state.gateDir ?? 'both',
    exitLightArrow: state.exitLightArrow ?? 'left',
    tactileColour: state.tactileColour ?? 'default',
    sidewalkFlat: state.sidewalkFlat ?? false,
    forestDensity: state.forestDensity ?? 'medium',
    exitWidth: state.exitWidth ?? 3,
    curtainWidth: state.curtainWidth,
    curtainHeight: state.curtainHeight,
    mirrorWidth: state.mirrorWidth ?? 1,
    mirrorHeight: state.mirrorHeight ?? 1,
    doorWide: state.doorWide,
    doorHeight: state.doorHeight ?? 2,
    stairWidth: state.stairWidth,
    stairLift: state.stairLift,
    stairBlockHeight: state.stairBlockHeight,
    pillarLength: state.pillarLength,
    roofWidth: state.roofWidth,
    roofPlateSnap: state.roofPlateSnap,
    escalatorDir: state.escalatorDir,
    escalatorWidth: state.escalatorWidth,
    escalatorSpan: state.escalatorSpan,
    rampLength: state.rampLength,
    doubleRampLength: state.doubleRampLength,
    tripleRampLength: state.tripleRampLength,
    liftInterval: state.liftInterval,
    liftSize: state.liftSize,
    balustradeStyle: state.balustradeStyle,
    liftStyle: state.liftStyle,
    walkwayLength: state.walkwayLength,
    bridgeLength: state.bridgeLength,
    bridgeRailing: state.bridgeRailing,
    bridgeCatenaryStyle: state.bridgeCatenaryStyle,
    bridgeStopper: state.bridgeStopper,
    counterLength: state.counterLength,
    hangerLength: state.hangerLength,
    psdEndHeight: state.psdEndHeight,
    lightPosition: state.lightPosition,
    calligraphyAxis: state.calligraphyAxis ?? 'h',
    calligraphyEnglish: state.calligraphyEnglish,
    calligraphyColour: state.calligraphyColour ?? '',
    guideExitId: state.guideExitId,
    roadWidth: state.roadWidth,
    roadDirection: state.roadDirection,
    roadAutoFixtures: state.roadAutoFixtures ?? true,
    roadRoadside: state.roadRoadside ?? 'none',
    parkingLines: state.parkingLines ?? true,
    parkingVehicleDensity: state.parkingVehicleDensity ?? 'medium',
    parkingGateWidth: state.parkingGateWidth ?? 4,
    parkingGateOpen: state.parkingGateOpen ?? false,
    lineSpacing: state.lineSpacing,
    zoneBrush: typeof state.zoneBrush === 'string' ? state.zoneBrush : JSON.stringify(state.zoneBrush ?? null),
    facilityRot: state.facilityRot,
    // The 方块 brush's own modes: a cut piece, 生成墙壁 and the 吊顶 tile all change what the
    // same press lays, so all of them belong in the payload (`BlockTool` reads them per event).
    halfWall: state.halfWall,
    halfCorner: state.halfCorner,
    halfWallAlign: state.halfWallAlign ?? 'edge',
    triangles: state.triangles,
    triKind: state.triKind,
    wallSnapCycle: state.wallSnapCycle,
    autoWalls: state.autoWalls,
    suspendedCeiling: state.suspendedCeiling,
    railDir: state.railDir,
    railCatenaryStyle: state.railCatenaryStyle,
    trackBed: state.trackBed ?? 'concrete',
    railAlightSide: state.railAlightSide ?? 'both',
    railBoardSide: state.railBoardSide ?? 'both',
    tunnelLength: state.tunnelLength,
    tunnelLining: state.tunnelLining,
    paintMode: state.paintMode,
    paintBaseMode: state.paintBaseMode,
    paintFinish: state.paintFinish,
    ...(state.currentBoards
      ? {
          signBoards: JSON.stringify({
            front: Array.isArray(state.currentBoards.front) ? state.currentBoards.front : [],
            back: Array.isArray(state.currentBoards.back) ? state.currentBoards.back : [],
            ...(state.currentBoards.frontBg ? { frontBg: state.currentBoards.frontBg } : {}),
            ...(state.currentBoards.backBg ? { backBg: state.currentBoards.backBg } : {}),
          }),
        }
      : {}),
  }
}

/** A command key: the tool and every setting, so an unchanged state never sends. */
export function settingsKey(tool: string, settings: ToolSettings): string {
  return `${tool}|${JSON.stringify(settings)}`
}

/**
 * The host's committed tool as a shell tool, or null when the name has no store equivalent
 * (`inspect` and the tools this host has not ported yet keep their own names in the store).
 */
export function shellToolFor(hostTool: string): ShellTool | null {
  switch (hostTool) {
    case 'select':
    case 'pick':
    case 'move':
    case 'block':
    case 'wall':
    case 'delete':
    case 'module':
    case 'paint':
    case 'zone':
    case 'rail':
    case 'tunnel':
      return hostTool
    default:
      return null
  }
}

export interface ToolAdapterOptions {
  /** The current tool state (production: `useStore.getState()`). */
  read: () => ToolAdapterState
  /** Send one `tool.set` to the host. */
  send: (tool: string, settings: ToolSettings) => void
  /** Subscribe to store changes. */
  subscribe: (listener: () => void) => () => void
  /** Move the store's tool onto the host's committed one (called on adoption). */
  applyHostTool?: (tool: ShellTool) => void
}

export interface ToolAdapter {
  /** Send a `tool.set` when the tool or any setting changed since the last send. */
  push(): void
  /**
   * Adopt the host's committed tool and settings generation from one state payload. Returns
   * true when the store was moved, so the caller can tell an echo from a real change.
   */
  adoptHostTool(hostTool: unknown): boolean
  /** Unsubscribe from the store. */
  dispose(): void
  /** Forget cached send/adopt keys so the next push re-syncs the host after a station switch. */
  reset(): void
  /** The last command key sent (for a verifier or a test). */
  lastKey(): string
}

/**
 * Create the adapter and start forwarding store changes. `applyingHostTool` guards the echo:
 * a store change made by `adoptHostTool` must not send a `tool.set` that would replace the
 * host's own committed settings (a verifier or the desktop presenter may have set them).
 */
export function createToolAdapter(options: ToolAdapterOptions): ToolAdapter {
  let previousKey = ''
  let applyingHostTool = false
  let lastHostTool = ''

  const snapshot = (): { tool: string; settings: ToolSettings } => {
    const state = options.read()
    return { tool: state.tool === 'quick' ? 'select' : state.tool, settings: settingsFor(state) }
  }

  const push = (): void => {
    const { tool, settings } = snapshot()
    const key = settingsKey(tool, settings)
    if (applyingHostTool) {
      previousKey = key
      return
    }
    if (key === previousKey) return
    previousKey = key
    options.send(tool, settings)
  }

  const adoptHostTool = (hostTool: unknown): boolean => {
    if (typeof hostTool !== 'string' || hostTool.length === 0) return false
    if (hostTool === lastHostTool) return false
    lastHostTool = hostTool
    const tool = shellToolFor(hostTool)
    if (tool === null) return false
    const current = options.read()
    if (current.tool === tool) return false
    applyingHostTool = true
    try {
      options.applyHostTool?.(tool)
    } finally {
      applyingHostTool = false
    }
    return true
  }

  push()
  const unsubscribe = options.subscribe(push)
  return {
    push,
    adoptHostTool,
    reset: () => {
      previousKey = ''
      lastHostTool = ''
    },
    dispose: unsubscribe,
    lastKey: () => previousKey,
  }
}

/** True when the committed tool owns the secondary mouse button (`state.rightClaim`). */
export function rightClaimedByTool(claim: unknown): boolean {
  return claim === 'erase'
}
