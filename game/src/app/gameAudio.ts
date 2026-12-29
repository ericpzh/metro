import { getAudioVolumes, subscribeAudioVolumes, audioAssetBase } from './audioSettings.ts'
import { eventMix, sourceMix } from '../render/audioScene.ts'
import type { AudioSceneEvent, AudioSceneFrame, AmbientKind, StationAudioEventKind } from '../render/audioScene.ts'
import { BROADCAST_MANDARIN_DURATION_S, cityUsesCantoneseBroadcast } from '../sim/cityStyles.ts'
import type { ToolSound } from './audioActions.ts'
import { AmbientVoice, CuePlaybackVoice, gameAmbientPolicy } from './ambientPlayback.ts'

export interface StemTuning {
  readonly gain: number
  readonly hpHz: number
  readonly lpHz: number
  readonly softDb: number
  readonly maxDuration?: number
  readonly loop?: boolean
  readonly loopStart?: number
  readonly loopEnd?: number
  readonly startOffset?: number
  readonly anchorPeakS?: number
  readonly anchorLeadSimS?: number
  readonly minWallDuration?: number
}

export const AMBIENT_FILES: Record<AmbientKind, { readonly file: string; readonly tuning?: StemTuning; readonly startOffset?: number }> = {
  crowd: {
    file: 'station/station-base-noise.mp3',
    tuning: { gain: 0.55, hpHz: 45, lpHz: 16000, softDb: -4 },
  },
  train: {
    file: 'station/train-speed-up.mp3',
    tuning: { gain: 0.72, hpHz: 40, lpHz: 16000, softDb: -3 },
    startOffset: 0,
  },
  'train-brake': {
    file: 'station/train-slow-down.mp3',
    tuning: { gain: 0.72, hpHz: 40, lpHz: 16000, softDb: -3 },
    startOffset: 0.5,
  },
  traffic: {
    file: 'traffic.mp3',
  },
}

export const STATION_EVENT_SPECS: Record<
  StationAudioEventKind,
  { readonly file: string; readonly tuning: StemTuning; readonly cooldownMs: number }
> = {
  'door-open-warning': {
    file: 'station/door-closing-warning.mp3',
    // Starts 0.9 s before doors begin opening and stays ON continuously across the full 3.0 s open (3.9 s total).
    tuning: {
      gain: 0.58,
      hpHz: 350,
      lpHz: 10000,
      softDb: -18,
      loop: true,
      loopStart: 0.60,
      loopEnd: 2.60,
      startOffset: 0.45,
      maxDuration: 3.90,
      minWallDuration: 0.12,
    },
    cooldownMs: 1200,
  },
  'door-open': {
    file: 'station/door-open-movement.mp3',
    tuning: { gain: 0.85, hpHz: 150, lpHz: 8000, softDb: 0, minWallDuration: 0.11 },
    cooldownMs: 350,
  },
  'door-warning': {
    file: 'station/door-closing-warning.mp3',
    // Starts 1.8 s before doors begin closing and stays ON continuously across the full 3.0 s close (4.8 s total).
    tuning: {
      gain: 0.58,
      hpHz: 350,
      lpHz: 10000,
      softDb: -18,
      loop: true,
      loopStart: 0.60,
      loopEnd: 2.60,
      startOffset: 0.45,
      maxDuration: 4.80,
      minWallDuration: 0.12,
    },
    cooldownMs: 1200,
  },
  'door-close': {
    file: 'station/door-close-movement.mp3',
    // Heavy door slam lands at 0.58 s, fired 0.60 s sim-time before full closure.
    tuning: {
      gain: 0.85,
      hpHz: 50,
      lpHz: 16000,
      softDb: -18,
      anchorPeakS: 0.58,
      anchorLeadSimS: 0.60,
      minWallDuration: 0.18,
    },
    cooldownMs: 350,
  },
  'swing-door-open': {
    file: 'station/swing-door-open.mp3',
    tuning: { gain: 0.80, hpHz: 80, lpHz: 14000, softDb: -4, minWallDuration: 0.12 },
    cooldownMs: 240,
  },
  'swing-door-close': {
    file: 'station/swing-door-close.mp3',
    // Heavy door jamb slam lands at 0.18 s, fired ~0.18 s sim-time before full closure.
    tuning: {
      gain: 0.88,
      hpHz: 45,
      lpHz: 14000,
      softDb: -8,
      anchorPeakS: 0.18,
      anchorLeadSimS: 0.18,
      minWallDuration: 0.16,
    },
    cooldownMs: 240,
  },
  broadcast: {
    file: 'station/station-broadcast.mp3',
    tuning: { gain: 0.82, hpHz: 260, lpHz: 12000, softDb: -3, minWallDuration: 0.12 },
    cooldownMs: 26000,
  },
  turnstile: {
    file: 'station/turnstile-tap-open.mp3',
    tuning: { gain: 0.65, hpHz: 1000, lpHz: 2500, softDb: -16, minWallDuration: 0.14 },
    cooldownMs: 260,
  },
}

const AMBIENT_KINDS: readonly AmbientKind[] = ['crowd', 'train', 'train-brake', 'traffic']

function eventCooldownMs(kind: StationAudioEventKind, baseMs: number, speed: number): number {
  const s = Math.max(1, Number.isFinite(speed) ? speed : 1)
  if (s <= 1.05) return baseMs
  if (kind === 'turnstile' || kind === 'swing-door-open' || kind === 'swing-door-close') {
    return Math.max(110, Math.round(baseMs / Math.sqrt(s)))
  }
  if (kind === 'broadcast') return Math.max(600, Math.round(baseMs / s))
  return Math.max(120, Math.round(baseMs / s))
}

interface Voice {
  source?: AudioBufferSourceNode
  cue?: CuePlaybackVoice
  gain: GainNode
  pan: StereoPannerNode
  kind: 'tool' | 'station'
  eventKind?: StationAudioEventKind
  trainId?: string
  stop: (fadeS?: number) => void
  setSpeed?: (speed: number) => void
  cleanup?: () => void
}

function createTuningChain(context: AudioContext, destination: AudioNode, tuning?: StemTuning): { input: AudioNode; dispose: () => void } {
  if (!tuning) return { input: destination, dispose: () => {} }
  const trim = context.createGain()
  trim.gain.value = tuning.gain
  if (typeof context.createBiquadFilter === 'function') {
    const hp = context.createBiquadFilter()
    hp.type = 'highpass'
    hp.Q.value = 0.707
    hp.frequency.value = tuning.hpHz
    const lp = context.createBiquadFilter()
    lp.type = 'lowpass'
    lp.Q.value = 0.707
    lp.frequency.value = tuning.lpHz
    const soft = context.createBiquadFilter()
    soft.type = 'highshelf'
    soft.frequency.value = 2800
    soft.gain.value = tuning.softDb
    hp.connect(lp).connect(soft).connect(trim).connect(destination)
    return {
      input: hp,
      dispose: () => {
        hp.disconnect()
        lp.disconnect()
        soft.disconnect()
        trim.disconnect()
      },
    }
  }
  trim.connect(destination)
  return { input: trim, dispose: () => trim.disconnect() }
}

export class GameAudio {
  private context: AudioContext | null = null
  private effects: GainNode | null = null
  private ambient: GainNode | null = null
  private cache = new Map<string, Promise<AudioBuffer>>()
  private voices = new Set<Voice>()
  private beds = new Map<AmbientKind, AmbientVoice>()
  private bedChains = new Map<AmbientKind, () => void>()
  private bedAudible = new Map<AmbientKind, boolean>()
  private bedRunId = new Map<AmbientKind, string>()
  private bedSilentSince = new Map<AmbientKind, number>()
  private loading = new Set<AmbientKind>()
  private frame: AudioSceneFrame | null = null
  private lastEffect = -Infinity
  private lastEventAt = new Map<StationAudioEventKind, number>()
  private simPlaying = true
  private simSpeed = 1
  private epoch = 0
  private mounted = 0
  private unsubscribe: (() => void) | null = null

  private readonly unlock = (): void => {
    if (document.hidden) return
    try {
      if (!this.context) {
        this.context = new AudioContext()
        const limiter = this.context.createDynamicsCompressor()
        limiter.threshold.value = -12
        limiter.ratio.value = 8
        limiter.connect(this.context.destination)
        this.effects = this.context.createGain()
        this.ambient = this.context.createGain()
        this.effects.connect(limiter)
        this.ambient.connect(limiter)
        this.apply()
      }
      void this.context.resume().then(() => {
        // Decode the small interaction set once, outside tool event work.
        if (getAudioVolumes().effects > 0) {
          for (const name of ['place', 'pick', 'move', 'select', 'delete', 'refused']) {
            void this.load(`${name}.wav`).catch(() => {})
          }
        }
      }).catch(() => {})
    } catch { /* Audio must never block construction on unsupported devices. */ }
  }

  private readonly visibility = (): void => {
    if (document.hidden) {
      this.stop()
      void this.context?.suspend()
    }
    // Resume only on the next real gesture, respecting browser autoplay policy.
  }

  private apply(): void {
    if (!this.context) return
    const values = getAudioVolumes(), now = this.context.currentTime
    this.effects?.gain.setTargetAtTime(values.master * values.effects, now, 0.025)
    this.ambient?.gain.setTargetAtTime(values.master * values.ambient, now, 0.05)
    if (values.master === 0 || values.ambient === 0) this.stopBeds()
    if (values.master === 0 || values.effects === 0) {
      for (const voice of [...this.voices]) {
        if (voice.kind === 'tool' && !voice.source?.loop) voice.stop()
      }
    }
  }

  mount(): () => void {
    if (++this.mounted === 1) {
      window.addEventListener('pointerdown', this.unlock, true)
      window.addEventListener('keydown', this.unlock, true)
      document.addEventListener('visibilitychange', this.visibility)
      this.unsubscribe = subscribeAudioVolumes(() => this.apply())
    }
    return () => {
      if (--this.mounted === 0) {
        window.removeEventListener('pointerdown', this.unlock, true)
        window.removeEventListener('keydown', this.unlock, true)
        document.removeEventListener('visibilitychange', this.visibility)
        this.unsubscribe?.()
        this.unsubscribe = null
        this.stop()
        this.frame = null
      }
    }
  }

  private load(file: string): Promise<AudioBuffer> {
    if (!this.cache.has(file)) {
      const context = this.context!
      const pending = fetch(new URL(audioAssetBase(location.pathname) + file, location.origin)).then(response => {
        if (!response.ok) throw Error(`Audio ${response.status}`)
        return response.arrayBuffer()
      }).then(bytes => context.decodeAudioData(bytes)).catch(error => {
        this.cache.delete(file)
        throw error
      })
      this.cache.set(file, pending)
    }
    return this.cache.get(file)!
  }

  private voice(
    buffer: AudioBuffer,
    bus: GainNode,
    loop: boolean,
    kind: 'tool' | 'station' = 'tool',
    opts?: { gain?: number; pan?: number; tuning?: StemTuning; speed?: number; eventKind?: StationAudioEventKind; trainId?: string },
  ): Voice {
    const context = this.context!
    const gain = context.createGain()
    const pan = context.createStereoPanner()
    const chain = createTuningChain(context, bus, opts?.tuning)
    const useLoop = Boolean(loop || opts?.tuning?.loop)
    gain.gain.value = opts?.gain ?? (useLoop ? 0 : 0.8)
    pan.pan.value = opts?.pan ?? 0
    gain.connect(pan).connect(chain.input)

    if (kind === 'station') {
      const speed = Math.max(1, Number.isFinite(opts?.speed) ? opts!.speed! : this.simSpeed)
      const voiceRef: { current: Voice | null } = { current: null }
      const cleanupNodes = (): void => {
        if (voiceRef.current) this.voices.delete(voiceRef.current)
        try { gain.disconnect() } catch {}
        try { pan.disconnect() } catch {}
        chain.dispose()
      }
      const cue = new CuePlaybackVoice(
        context,
        buffer,
        gain,
        gameAmbientPolicy('train', speed),
        {
          startOffset: opts?.tuning?.startOffset,
          maxDuration: opts?.tuning?.maxDuration,
          loop: opts?.tuning?.loop,
          loopStart: opts?.tuning?.loopStart,
          loopEnd: opts?.tuning?.loopEnd,
          anchorPeakS: opts?.tuning?.anchorPeakS,
          anchorLeadSimS: opts?.tuning?.anchorLeadSimS,
          minWallDuration: opts?.tuning?.minWallDuration,
          onEnded: cleanupNodes,
        },
      )
      const voice: Voice = {
        cue,
        get source() { return cue.source ?? undefined },
        gain,
        pan,
        kind: 'station',
        eventKind: opts?.eventKind,
        trainId: opts?.trainId,
        cleanup: chain.dispose,
        setSpeed: (nextSpeed: number) => {
          cue.setPolicy(gameAmbientPolicy('train', Math.max(1, nextSpeed)))
        },
        stop: (fadeS = 0) => {
          this.voices.delete(voice)
          cue.stop(fadeS)
        },
      }
      voiceRef.current = voice
      if (cue.nodes.size > 0) this.voices.add(voice)
      return voice
    }

    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = useLoop
    if (useLoop && opts?.tuning?.loopEnd && opts.tuning.loopEnd > (opts.tuning.loopStart ?? 0)) {
      source.loopStart = opts.tuning.loopStart ?? 0
      source.loopEnd = opts.tuning.loopEnd
    }
    source.connect(gain)
    const voice: Voice = {
      source,
      gain,
      pan,
      kind,
      cleanup: chain.dispose,
      stop: () => {
        this.voices.delete(voice)
        try { source.stop() } catch {}
      },
    }
    this.voices.add(voice)
    source.onended = () => {
      this.voices.delete(voice)
      source.disconnect()
      gain.disconnect()
      pan.disconnect()
      chain.dispose()
    }
    const startOffset = opts?.tuning?.startOffset ?? 0
    if (startOffset > 0 && buffer.duration > startOffset + 0.04) source.start(0, startOffset)
    else source.start()
    return voice
  }

  play(kind: ToolSound): void {
    if (!this.context || document.hidden || !getAudioVolumes().master || !getAudioVolumes().effects) return
    const now = performance.now()
    if (now - this.lastEffect < 65) return
    this.lastEffect = now
    const epoch = this.epoch
    void this.load(`${kind}.wav`).then(buffer => {
      if (epoch !== this.epoch || document.hidden || !getAudioVolumes().master || !getAudioVolumes().effects) return
      let toolCount = 0
      for (const v of this.voices) if (v.kind === 'tool') toolCount++
      if (toolCount >= 8) return
      this.voice(buffer, this.effects!, false, 'tool')
    }).catch(() => {})
  }

  private supersedeTrainEvent(event: AudioSceneEvent): void {
    if (!event.trainId) return
    for (const v of [...this.voices]) {
      if (v.kind !== 'station' || v.trainId !== event.trainId) continue
      if (event.kind === 'door-open' && (v.eventKind === 'door-warning' || v.eventKind === 'door-close' || v.eventKind === 'broadcast')) {
        v.stop(0.05)
      } else if (event.kind === 'door-warning' && (v.eventKind === 'broadcast' || v.eventKind === 'door-open-warning')) {
        v.stop(0.06)
      } else if (event.kind === 'door-close' && v.eventKind === 'door-open-warning') {
        v.stop(0.04)
      }
    }
  }

  private playStationEvent(event: AudioSceneEvent, frame: AudioSceneFrame): void {
    if (!this.context || this.context.state !== 'running' || document.hidden) return
    const volumes = getAudioVolumes()
    if (!volumes.master || !volumes.ambient) return
    const spec = STATION_EVENT_SPECS[event.kind]
    if (!spec) return
    const speed = Math.max(1, Number.isFinite(frame.speed) ? frame.speed! : this.simSpeed)
    const mix = eventMix(frame.position, frame.right, event)
    if (mix.gain <= 0.015) return
    const now = performance.now()
    const prev = this.lastEventAt.get(event.kind) ?? -Infinity
    if (now - prev < eventCooldownMs(event.kind, spec.cooldownMs, speed)) return
    this.lastEventAt.set(event.kind, now)
    this.supersedeTrainEvent(event)
    const epoch = this.epoch
    void this.load(spec.file).then(buffer => {
      if (epoch !== this.epoch || !this.simPlaying || document.hidden || !getAudioVolumes().master || !getAudioVolumes().ambient) return
      let stationCount = 0
      let turnstileCount = 0
      let swingDoorCount = 0
      let oldestStation: Voice | null = null
      for (const v of this.voices) {
        if (v.kind !== 'station') continue
        stationCount++
        if (v.eventKind === 'turnstile') turnstileCount++
        if (v.eventKind === 'swing-door-open' || v.eventKind === 'swing-door-close') swingDoorCount++
        if (!oldestStation) oldestStation = v
      }
      if (event.kind === 'turnstile' && turnstileCount >= 2) return
      if ((event.kind === 'swing-door-open' || event.kind === 'swing-door-close') && swingDoorCount >= 2) return
      if (stationCount >= 8) {
        if (event.kind === 'turnstile' || event.kind === 'swing-door-open' || event.kind === 'swing-door-close') return
        oldestStation?.stop(0.03)
      }
      const tuning = event.kind === 'broadcast' && !cityUsesCantoneseBroadcast(frame.city)
        ? { ...spec.tuning, maxDuration: BROADCAST_MANDARIN_DURATION_S }
        : spec.tuning
      this.voice(buffer, this.ambient!, false, 'station', {
        gain: mix.gain,
        pan: mix.pan,
        tuning,
        speed: this.simSpeed,
        eventKind: event.kind,
        trainId: event.trainId,
      })
    }).catch(() => {})
  }

  setPlaying(playing: boolean): void {
    this.simPlaying = playing
    if (!playing) this.stopBeds()
  }

  setSpeed(speed: number): void {
    const nextSpeed = Math.max(1, Number.isFinite(speed) ? speed : 1)
    this.simSpeed = nextSpeed
    if (this.frame) this.frame = { ...this.frame, speed: nextSpeed }
    if (!this.simPlaying || !this.context || this.context.state !== 'running' || document.hidden || !getAudioVolumes().master || !getAudioVolumes().ambient) return
    for (const [kind, voice] of this.beds.entries()) {
      voice.setPolicy(gameAmbientPolicy(kind, nextSpeed))
      voice.tick()
    }
    for (const voice of [...this.voices]) {
      if (voice.kind === 'station') voice.setSpeed?.(nextSpeed)
    }
  }

  updateScene(frame: AudioSceneFrame): void {
    this.frame = frame
    const speed = Math.max(1, Number.isFinite(frame.speed) ? frame.speed! : this.simSpeed)
    const speedChanged = speed !== this.simSpeed
    this.simSpeed = speed
    if (frame.playing === false) {
      this.simPlaying = false
      this.stopBeds()
      return
    }
    if (frame.playing === true) {
      this.simPlaying = true
    } else if (!this.simPlaying) {
      return
    }
    if (!this.context || this.context.state !== 'running' || document.hidden || !getAudioVolumes().master || !getAudioVolumes().ambient) return
    if (speedChanged) {
      for (const voice of [...this.voices]) {
        if (voice.kind === 'station') voice.setSpeed?.(speed)
      }
    }
    const epoch = this.epoch
    const nowMs = performance.now()
    for (const kind of AMBIENT_KINDS) {
      const spec = AMBIENT_FILES[kind]
      const isDirectionalTrain = kind === 'train' || kind === 'train-brake'
      const source = frame.sources.find(s => s.kind === kind)
      const mix = source ? sourceMix(frame.position, frame.right, source) : { gain: 0, pan: 0 }
      const voice = this.beds.get(kind)
      const isAudible = mix.gain > 0.005
      const wasAudible = this.bedAudible.get(kind) ?? false
      const runId = source?.runId
      const targetOffset = (spec.startOffset ?? 0) + (source?.elapsedS ?? 0)
      if (!isAudible) {
        if (wasAudible || !this.bedSilentSince.has(kind)) this.bedSilentSince.set(kind, nowMs)
      }
      if (voice) {
        voice.setPolicy(gameAmbientPolicy(kind, speed))
        if (isAudible && isDirectionalTrain) {
          if (runId !== undefined) {
            if (runId !== this.bedRunId.get(kind)) {
              this.bedRunId.set(kind, runId)
              voice.replay(targetOffset)
            }
          } else if (!wasAudible) {
            const silentSince = this.bedSilentSince.get(kind) ?? -Infinity
            const debounceMs = Math.max(150, Math.round(1500 / speed))
            if (nowMs - silentSince >= debounceMs) {
              voice.replay(spec.startOffset ?? 0)
            }
          }
        }
        voice.tick()
        const timeConst = isDirectionalTrain ? (speed > 1 ? 0.025 : 0.08) : 0.15
        voice.level.gain.setTargetAtTime(mix.gain, this.context.currentTime, timeConst)
        voice.pan.pan.setTargetAtTime(mix.pan, this.context.currentTime, 0.08)
        this.bedAudible.set(kind, isAudible)
        if (isAudible) this.bedSilentSince.delete(kind)
      } else if (isAudible && !this.loading.has(kind)) {
        this.loading.add(kind)
        void this.load(spec.file).then(buffer => {
          if (epoch !== this.epoch || !this.simPlaying || document.hidden || !getAudioVolumes().master || !getAudioVolumes().ambient) return
          const latest = this.frame, latestSource = latest?.sources.find(s => s.kind === kind)
          if (!latest || !latestSource || sourceMix(latest.position, latest.right, latestSource).gain <= 0.005) return
          const chain = createTuningChain(this.context!, this.ambient!, spec.tuning)
          const initOffset = (spec.startOffset ?? 0) + (latestSource.elapsedS ?? 0)
          const nextVoice = new AmbientVoice(
            this.context!,
            buffer,
            chain.input,
            gameAmbientPolicy(kind, latest.speed ?? this.simSpeed),
            initOffset,
            isDirectionalTrain,
          )
          nextVoice.level.gain.value = sourceMix(latest.position, latest.right, latestSource).gain
          this.beds.set(kind, nextVoice)
          this.bedChains.set(kind, chain.dispose)
          this.bedAudible.set(kind, true)
          this.bedSilentSince.delete(kind)
          if (latestSource.runId !== undefined) this.bedRunId.set(kind, latestSource.runId)
        }).catch(() => {}).finally(() => {
          this.loading.delete(kind)
        })
      } else {
        this.bedAudible.set(kind, false)
      }
    }
    if (frame.events?.length) {
      // For each event kind present this frame, pick the loudest (nearest) instance so crowds stay clean.
      const bestByKind = new Map<StationAudioEventKind, { ev: AudioSceneEvent; gain: number }>()
      for (const ev of frame.events) {
        const gain = eventMix(frame.position, frame.right, ev).gain
        if (gain <= 0.015) continue
        const cur = bestByKind.get(ev.kind)
        if (!cur || gain > cur.gain) bestByKind.set(ev.kind, { ev, gain })
      }
      for (const { ev } of bestByKind.values()) this.playStationEvent(ev, frame)
    }
  }

  private stopBeds(): void {
    this.epoch++
    for (const voice of this.beds.values()) voice.stop()
    this.beds.clear()
    for (const dispose of this.bedChains.values()) dispose()
    this.bedChains.clear()
    this.bedAudible.clear()
    this.bedRunId.clear()
    this.bedSilentSince.clear()
    for (const voice of [...this.voices]) {
      if (voice.kind === 'station') voice.stop()
    }
  }

  stop(): void {
    this.stopBeds()
    for (const voice of [...this.voices]) voice.stop()
    this.voices.clear()
  }
}

export const gameAudio = new GameAudio()
