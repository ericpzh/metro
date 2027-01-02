// The worker wrapper — the only sim file that touches postMessage (§3 layout).
// Each tick is one synchronous task: run the world, then post. No await, no
// per-agent microtasks (PLAN.md §2.4).

import { BASE_TICK_MS, BUILD_COALESCE_MS } from './constants.ts'
import type { FromWorker, RoutingDiagnostic, RoutingFault, ToWorker } from './protocol.ts'
import type { Metrics } from './world.ts'
import type { StationData } from './types.ts'
import { World } from './world.ts'
import { applyPopulationEdit } from './populationEdit.ts'
import { isCosmeticStationEdit } from './cosmeticEdit.ts'
import { applyStationEdit } from './stationEdit.ts'
import type { WasmRouting } from './wasmRouting.ts'
import type { PathFinder } from './station.ts'
import { stationStaff, staffAffectedByEdit, staffChangedOnCosmeticEdit, type StaffPost } from './stationStaff.ts'
import type { TrainDriverRun } from './trainSchedule.ts'

const ctx = self as unknown as {
  postMessage(message: unknown, transfer?: Transferable[]): void
  addEventListener(type: string, fn: (e: MessageEvent) => void): void
  setInterval(fn: () => void, ms: number): number
  clearInterval(id: number): void
  setTimeout(fn: () => void, ms: number): number
  clearTimeout(id: number): void
}

let world: World | null = null
let playing = false
let speed = 1
let timer: number | null = null
let densityDemanded = false
let stationGen = 0
let graphRev = 0
let completedTicks = 0
let timerMisses = 0
let lastStepAt = 0
/**
 * The newest route-preview request and its token. The token is echoed on every
 * frame so the renderer can tell a frame computed *before* it asked (which says
 * "nobody is selected") from an answer to its own request ("that passenger has
 * left the station") — the two look identical without it.
 */
let agentToken = 0
/** Shared empty typed arrays, so omitted channels allocate nothing. */
const NO_ROUTE = new Float32Array(0)
const NO_DENSITY = new Float32Array(0)
/**
 * Something the renderer has not been told about yet.
 *
 * While the sim is paused the *station* can still change — an edit, a restart, a
 * speed change — and those have to reach the screen. But a paused tick that changed
 * nothing has no news to post, and the old `run()` built and cloned a full ~150 KB
 * snapshot every interval anyway (1/4/16 Hz regardless of `playing`): pure garbage,
 * a store write and an O(agents x gates) crossing scan per message, for data that
 * was already on screen. So a paused `run` with nothing dirty returns immediately.
 */
let dirty = true
let staff: StaffPost[] | undefined
let lastStaff: StaffPost[] | undefined
// Live edits are replaceable snapshots (§9.5). Keep the old document and graph
// together until a queued task installs the latest edit; never tick a mixed pair.
let pendingBuild: StationData | null = null
let buildTimer: number | null = null

function cancelBuild(): void {
  if (buildTimer !== null) ctx.clearTimeout(buildTimer)
  buildTimer = null
  pendingBuild = null
}

function postGraph(w: World): void {
  const g = w.graph
  const nodes = new Float32Array(g.nodeCount * 3)
  for (let i = 0; i < g.nodeCount; i++) {
    nodes[i * 3] = g.nodeX[i]
    nodes[i * 3 + 1] = g.nodeY[i]
    nodes[i * 3 + 2] = g.nodeZ[i]
  }
  post(
    {
      type: 'ready',
      stationGen,
      graphRev,
      nodeCount: g.nodeCount,
      nodes,
      exits: g.exits.map((x) => ({ id: x.id, name: x.name, node: x.node })),
      platforms: g.platforms.map((p) => ({ id: p.id, name: p.name, line: p.line, doors: p.doors.length, cells: p.cells })),
      levelsZ: g.levelsZ,
    },
    [nodes.buffer],
  )
}

function buildDensity(w: World): Float32Array {
  const out = new Float32Array(w.nodePop.length)
  out.set(w.nodePop)
  return out
}

function applyBuild(): void {
  const data = pendingBuild
  cancelBuild()
  if (!world || !data) return
  const previous = world.data
  const cosmetic = isCosmeticStationEdit(previous, data)
  const updateStaff = (!cosmetic || staffChangedOnCosmeticEdit(previous, data))
    && staffAffectedByEdit(previous, data, lastStaff)
  world.data = data
  if (!cosmetic) {
    world.rebuild()
    graphRev++
    postGraph(world)
  }
  if (updateStaff) {
    staff = stationStaff(data, world.graph)
    lastStaff = staff
  }
  dirty = true
  run(false)
}

/**
 * The record's own cursor (§8.1): how many samples the app has been sent. The world
 * keeps the buffer; this only says where the next `state` should resume, and the
 * `reset` flag tells the app to throw its copy away.
 */
let postedHistory = 0
let historyReset = true

/** The run started over — `load`, `restart` or `seek`: the app's copy is stale. */
function resetHistory(): void {
  postedHistory = 0
  historyReset = true
}

function post(message: FromWorker, transfer: Transferable[] = []): void {
  ctx.postMessage(message, transfer)
}

let routing: WasmRouting | undefined
let attachedPath: PathFinder | undefined
let routingDiagnostic: RoutingDiagnostic | undefined
let successfulSearches = 0
let probe: number | undefined

function routingStatus(backend: RoutingDiagnostic['backend'], status: RoutingDiagnostic['status'], reason?: string): void {
  routingDiagnostic = { probe, type: 'routing', backend, status, searches: successfulSearches, reason }
  post(routingDiagnostic)
}

function routingFailure(error: unknown): void {
  const failed = routing
  routing = undefined
  attachedPath = undefined
  try {
    failed?.dispose()
  } catch {
    // A trapped kernel must not prevent the TypeScript retry.
  }
  routingStatus('ts', 'fallback', String(error))
}

function attachRouting(): void {
  if (!routing || !world || attachedPath === world.path) return
  try {
    routing.install(world.graph)
  } catch (error) {
    routingFailure(error)
    return
  }
  const kernel = routing
  attachedPath = world.path
  world.path.onSearchFailure = routingFailure
  world.path.routeSearch = (path, start, goal, needs) => {
    const route = kernel.search(path, start, goal, needs)
    successfulSearches++
    return route
  }
  routingStatus('wasm', 'ready')
}

async function enableWasm(fault: RoutingFault | undefined): Promise<void> {
  if (routingDiagnostic) return
  routingStatus('ts', 'loading')
  try {
    const { loadWasmRouting } = await import('./workerWasm.ts')
    const loaded = await loadWasmRouting(fault)
    routing = loaded.routing
    probe = loaded.probe
    // Install on the next worker task against whichever document is current.
  } catch (error) {
    routingFailure(error)
  }
}

function metricsOf(w: World): Metrics {
  return { ...w.metrics }
}

/** Real milliseconds between ticks at the current speed; 1x is real time. */
function intervalMs(): number {
  const s = speed > 0 ? speed : 1
  return Math.max(4, BASE_TICK_MS / s)
}

/**
 * Is the clock running? One tick per fire, and news on every fire. Both `run` and
 * the messages that only *show* something read this, so "what advances the sim" is
 * asked in one place.
 */
function stepping(): boolean {
  return playing && speed > 0
}

function run(advance = true): void {
  if (!world) return
  attachRouting()
  if (advance && stepping()) {
    const stepNow = performance.now()
    if (lastStepAt > 0 && stepNow - lastStepAt > intervalMs() * 1.5) timerMisses++
    lastStepAt = stepNow
    world.tickOnce()
    completedTicks++
  }
  // Paused with nothing changed since the last frame: there is no news to post.
  else if (!dirty) return
  dirty = false
  if (routingDiagnostic?.backend === 'wasm' && routingDiagnostic.searches !== successfulSearches) {
    routingStatus('wasm', 'ready')
  }
  const w = world
  const agents = new Float32Array(w.pool.count * 6)
  const count = w.writeTransfer(agents)
  const agentsOut = count * 6 === agents.length ? agents : agents.subarray(0, count * 6)
  // Density for the LOS overlay: only allocated and transferred when demanded.
  const densityOut: Float32Array = densityDemanded ? buildDensity(w) : NO_DENSITY
  const driverRuns: TrainDriverRun[] = []
  const trains = w.trainRenderState(driverRuns)
  const lifts = w.liftRenderState()
  // The 选择 tool's route preview, rebuilt for the one passenger it belongs to and
  // null when that passenger is no longer in the world. Its buffer is transferred
  // rather than copied: nothing here keeps it.
  const route = w.selectedAgent >= 0 ? w.routeOf(w.selectedAgent) : null
  const points = route ?? NO_ROUTE
  // The minute's record, as far as the app has been told (§8.1). A fresh slice
  // owned by this message, transferred rather than structured-cloned.
  const historyFrom = postedHistory
  const history = w.history.run(historyFrom)
  postedHistory = w.history.count
  const wasReset = historyReset
  historyReset = false
  // Transfer message-owned typed arrays zero-copy while keeping worker-owned
  // world/graph arrays intact.
  const transfer: Transferable[] = []
  if (agentsOut.byteLength > 0) transfer.push(agentsOut.buffer)
  if (densityDemanded && densityOut.byteLength > 0) transfer.push(densityOut.buffer)
  if (trains.byteLength > 0) transfer.push(trains.buffer)
  if (lifts.byteLength > 0) transfer.push(lifts.buffer)
  if (history.byteLength > 0) transfer.push(history.buffer)
  if (route && points.byteLength > 0) transfer.push(points.buffer)
  post({
    type: 'state',
    stationGen,
    graphRev,
    workerCompletedTicks: completedTicks,
    workerTimerMisses: timerMisses,
    postedAt: performance.timeOrigin + performance.now(),
    count,
    agents: agentsOut,
    staff,
    metrics: metricsOf(w),
    density: densityOut,
    trains,
    driverRuns,
    trainServices: w.trainServices(),
    lifts,
    // The renderer interpolates between snapshots over exactly this window, so
    // speed stays even no matter which multiplier is selected.
    intervalMs: intervalMs(),
    route: points,
    routeAgent: route ? w.selectedAgent : -1,
    routeToken: agentToken,
    history,
    historyFrom,
    historyReset: wasReset,
    historyStart: w.history.start,
    historyStep: w.history.step,
  }, transfer)
  staff = undefined
}

/** One tick per fire. Speed multiplies ticks per second, never the step. */
function schedule(): void {
  if (timer !== null) ctx.clearInterval(timer)
  timer = ctx.setInterval(run, intervalMs())
}

ctx.addEventListener('message', (e: MessageEvent) => {
  const msg = e.data as ToWorker
  switch (msg.type) {
    case 'enableWasm':
      if (import.meta.env?.MODE === 'wasm-experiment') void enableWasm(msg.fault)
      break
    case 'init': {
      cancelBuild()
      // The first `init` boots a world; sending it again loads a different
      // station. Either way it is a full reset — no agent, train, queue or clock
      // survives. Live edits use `build`, which keeps the crowd on purpose.
      if (world) world.load(msg.data, msg.seed, msg.startSeconds)
      else {
        world = new World(msg.data, msg.seed)
        if (msg.startSeconds !== undefined) world.simTime = msg.startSeconds
      }
      playing = msg.playing
      speed = msg.speed
      stationGen = Math.max(stationGen + 1, msg.stationGen ?? 0)
      graphRev = 1
      completedTicks = 0
      timerMisses = 0
      lastStepAt = 0
      // A load (or a first boot) is a new run: the app's record goes with it.
      resetHistory()
      // Warm the station so the demo does not open on an empty floor. This is
      // just ticks: §7.6 determinism is unaffected.
      attachRouting()
      const warm = msg.warmup ?? 0
      for (let i = 0; i < warm; i++) world.tickOnce()
      staff = stationStaff(world.data, world.graph)
      lastStaff = staff
      postGraph(world)
      schedule()
      dirty = true
      run()
      break
    }
    case 'build':
    case 'build-edit': {
      if (world) {
        // Worker messages are ordered. A splice follows the most recent
        // received edit even if its graph has yet to be installed.
        const data = msg.type === 'build' ? msg.data : applyStationEdit(pendingBuild ?? world.data, msg.edit)
        pendingBuild = data
        // Inert edits remain cheap when no topology edit is waiting. Otherwise
        // they join it, rather than publishing data against an obsolete graph.
        if (buildTimer === null && isCosmeticStationEdit(world.data, data)) applyBuild()
        else if (buildTimer === null) buildTimer = ctx.setTimeout(applyBuild, BUILD_COALESCE_MS)
      }
      break
    }
    case 'population': {
      if (world) {
        world.updatePopulation(msg.edit)
        // A preceding structural edit still installs as one coherent build.
        if (pendingBuild) pendingBuild = applyPopulationEdit(pendingBuild, msg.edit)
        // No visible state changed. The next scheduled tick uses these inputs;
        // a paused sim needs neither a cloned crowd frame nor a redraw.
        if (msg.edit.headways || msg.edit.settings || (world.trains.length > 0 && msg.edit.labels?.some(l => l.colour !== undefined))) {
          dirty = true
          run(false)
        }
      }
      break
    }
    case 'control': {
      const wasPlaying = playing
      playing = msg.playing
      speed = msg.speed
      lastStepAt = 0
      if (world && !wasPlaying && playing && speed > 0) world.notifyPlayResumed()
      schedule()
      dirty = true
      run()
      break
    }
    case 'restart': {
      // Empty the crowd but keep the station document and the clock. The next
      // `run` posts the cleared state immediately, even while paused.
      if (world) {
        world.restart()
        resetHistory()
        dirty = true
        run()
      }
      break
    }
    case 'seek': {
      // The scrub (the 时刻 window's calendar pick): the clock moves, the station and the crowd
      // stay. Posted straight away, because a paused sim has no stream to carry it later.
      if (world) {
        world.seek(msg.seconds)
        resetHistory()
        dirty = true
        run()
      }
      break
    }
    case 'selectAgent': {
      // A preview is not an edit: the world — and so the clock the passenger is
      // walking on — is untouched. The renderer has to be told *now* only when
      // nothing else is about to tell it: a running sim carries the route on its
      // next tick, and stepping the world here would make *watching* a passenger
      // advance the simulation (§7.6: `routeOf` is an observation).
      if (world) world.selectedAgent = msg.id
      agentToken = msg.token
      dirty = true
      if (!stepping()) run()
      break
    }
    case 'densityDemand': {
      densityDemanded = msg.enabled
      if (world && msg.enabled && !stepping()) {
        const densityOut = buildDensity(world)
        const transfer: Transferable[] = densityOut.byteLength > 0 ? [densityOut.buffer] : []
        post({ type: 'density', stationGen, graphRev, density: densityOut }, transfer)
      }
      break
    }
  }
})
