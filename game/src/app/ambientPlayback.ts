import type {AmbientKind} from '../render/audioScene.ts'

export interface AmbientPlaybackPolicy {mode:'loop'|'skip'|'mute';rate:number;speed:number}
/** Approved sound-studio choices; shared by the game and the preview defaults. */
export function ambientTactic(kind:AmbientKind,speed:number):'natural'|'rate'|'skip'{
  if(kind==='crowd')return 'natural'
  if(kind==='train'||kind==='train-brake')return speed>1?'skip':'natural'
  return speed>=16?'skip':'rate'
}
export function gameAmbientPolicy(kind:AmbientKind,speed=1):AmbientPlaybackPolicy{
  const tactic=ambientTactic(kind,speed)
  return {mode:tactic==='skip'?'skip':'loop',rate:tactic==='rate'?speed:1,speed}
}

const SLICE=.12,FADE=.015,HOP=SLICE-FADE
/** Shared audition/game player: one spatial bus and at most three live grains.
 * Missed slices are discarded after a slow frame, never replayed as a backlog. */
export class AmbientVoice {
  readonly level:GainNode
  readonly pan:StereoPannerNode
  readonly nodes=new Set<AudioBufferSourceNode>()
  private context:AudioContext
  private buffer:AudioBuffer
  private stopped=false
  private key:string|null=null
  private policy!:AmbientPlaybackPolicy
  private origin=0
  private next=0
  private skipTimer:ReturnType<typeof setInterval>|null=null
  private startOffset=0
  private oneShotLoop=false
  constructor(context:AudioContext,buffer:AudioBuffer,bus:AudioNode,policy:AmbientPlaybackPolicy,startOffset=0,oneShotLoop=false){
    this.context=context;this.buffer=buffer;this.startOffset=startOffset;this.oneShotLoop=oneShotLoop
    this.level=context.createGain();this.pan=context.createStereoPanner()
    this.level.gain.value=0;this.level.connect(this.pan).connect(bus)
    this.setPolicy(policy)
  }
  currentOffset():number{
    const dur=Number.isFinite(this.buffer.duration)?this.buffer.duration:0
    if(!this.policy||this.policy.mode==='mute')return this.startOffset
    const elapsed=Math.max(0,(this.context.currentTime??0)-this.origin)
    const rate=this.policy.mode==='skip'?this.policy.speed:this.policy.rate
    const raw=this.startOffset+elapsed*rate
    if(!(dur>0))return raw
    return this.oneShotLoop?Math.min(dur,raw):((raw%dur)+dur)%dur
  }
  setPolicy(policy:AmbientPlaybackPolicy):void{
    const key=`${policy.mode}/${policy.rate}/${policy.mode==='skip'?policy.speed:1}`
    if(this.stopped||key===this.key)return
    if(this.key!==null)this.startOffset=this.currentOffset()
    this.clear();this.key=key;this.policy=policy;this.origin=this.context.currentTime;this.next=this.origin
    if(policy.mode==='loop'){
      const dur=Number.isFinite(this.buffer.duration)?this.buffer.duration:0
      if(this.oneShotLoop&&dur>0&&this.startOffset>=dur-.05)return
      const source=this.makeSource();source.loop=!this.oneShotLoop;source.playbackRate.value=policy.rate
      source.connect(this.level)
      const off=dur>0&&this.startOffset>0?Math.min(this.startOffset,Math.max(0,dur-.05)):0
      if(off>0)source.start(0,off);else source.start()
    }else if(policy.mode==='skip'){
      this.tick()
      const dur=Number.isFinite(this.buffer.duration)?this.buffer.duration:0
      if(!(this.oneShotLoop&&dur>0&&this.startOffset>=dur-.04)){
        this.skipTimer=setInterval(()=>this.tick(),50)
        ;(this.skipTimer as {unref?:()=>void}).unref?.()
      }
    }
  }
  private makeSource():AudioBufferSourceNode{
    const source=this.makeSourceNode()
    return source
  }
  private makeSourceNode():AudioBufferSourceNode{
    const source=this.context.createBufferSource();source.buffer=this.buffer;this.nodes.add(source)
    source.onended=()=>{this.nodes.delete(source);source.disconnect()}
    return source
  }
  tick():void{
    if(this.stopped||this.policy.mode!=='skip')return
    const now=this.context.currentTime
    const dur=Number.isFinite(this.buffer.duration)?this.buffer.duration:0
    if(this.next<now)this.next=now
    for(let count=0;this.next<now+.12&&count<3;count++,this.next+=HOP){
      const when=this.next
      const rawOffset=this.startOffset+(when-this.origin)*this.policy.speed
      if(this.oneShotLoop&&dur>0&&rawOffset>=dur-.04){
        if(this.skipTimer!==null){clearInterval(this.skipTimer);this.skipTimer=null}
        break
      }
      const offset=dur>0?(this.oneShotLoop?Math.max(0,rawOffset):((rawOffset%dur)+dur)%dur):Math.max(0,rawOffset)
      const sliceDur=this.oneShotLoop&&dur>0?Math.min(SLICE,Math.max(.02,dur-offset)):SLICE
      const fade=Math.min(FADE,sliceDur*.4)
      const source=this.makeSource(),envelope=this.context.createGain()
      // Wrap only when this 120 ms slice crosses the recording's end (for continuous beds).
      source.loop=!this.oneShotLoop;source.playbackRate.value=1;source.connect(envelope).connect(this.level)
      envelope.gain.setValueAtTime(0,when);envelope.gain.linearRampToValueAtTime(1,when+fade)
      envelope.gain.setValueAtTime(1,when+sliceDur-fade);envelope.gain.linearRampToValueAtTime(0,when+sliceDur)
      source.onended=()=>{this.nodes.delete(source);source.disconnect();envelope.disconnect()}
      source.start(when,offset);source.stop(when+sliceDur)
    }
  }
  private clear():void{
    if(this.skipTimer!==null){clearInterval(this.skipTimer);this.skipTimer=null}
    for(const source of [...this.nodes])source.stop();this.nodes.clear()
  }
  replay(offset=this.startOffset):void{if(this.stopped)return;this.startOffset=offset;this.key=null;this.setPolicy(this.policy)}
  stop():void{if(this.stopped)return;this.stopped=true;this.clear();this.level.disconnect();this.pan.disconnect()}
}

export interface CuePlaybackSpec {
  /** Initial source offset in seconds (default 0). */
  readonly startOffset?: number
  /** Simulated-time window in seconds before the cue finishes (0/omitted = full buffer). */
  readonly maxDuration?: number
  /** Loop within `[loopStart, loopEnd]` (e.g. door-closing warning pulse). */
  readonly loop?: boolean
  readonly loopStart?: number
  readonly loopEnd?: number
  /** Optional pitch transpose multiplier (`2^(pitchSt/12)`, default 1). */
  readonly pitchFactor?: number
  /** Fade-in/fade-out seconds (applied at cue boundaries). */
  readonly fadeIn?: number
  readonly fadeOut?: number
  /**
   * Transient peak anchor inside the clip (e.g. `0.58 s` for the heavy door slam in
   * `door-close-movement.mp3`) with its pre-closure lead (`anchorLeadSimS`, e.g. `0.60 s`).
   * At fast speeds in `skip` mode, playback starts right before the peak so the slam
   * lands cleanly on closure at natural pitch without lagging behind.
   */
  readonly anchorPeakS?: number
  readonly anchorLeadSimS?: number
  /** Minimum wall duration (s) when compressed by fast-forward so cues stay crisp & audible. */
  readonly minWallDuration?: number
  /** Optional hook called once when playback finishes or is stopped. */
  readonly onEnded?: () => void
}

/**
 * Speed-aware playback voice for finite/looped station cues (door open, door warning,
 * door close, PA broadcast, turnstile, and Studio train sequence phases).
 *
 * - At 1× (`loop`, rate 1): plays verbatim with zero overhead (exact parity with legacy one-shots).
 * - At >1× (`skip`): keeps natural pitch (`1× * pitchFactor`) while advancing through sim time:
 *     * Long clips (`train-slow-down`, `train-speed-up`, `door-open`, `broadcast`) use bounded
 *       120 ms crossfaded sample-skipping slices (`SLICE`/`FADE`/`HOP`) capped to `simDuration / speed`.
 *     * Periodic looped alarms (`door-warning`) play continuous natural-pitch pulses capped to
 *       `remainingSim / speed` (starting at the beep onset at high speeds) so beeps never chop or lag.
 *     * Slam-anchored transients (`door-close`) seek right before `anchorPeakS` so the slam hits
 *       right at closure at natural pitch and decays crisply.
 * - Live speed/policy changes (`setPolicy`) rescale or trim active voices immediately with zero lag.
 */
export class CuePlaybackVoice {
  readonly nodes=new Set<AudioBufferSourceNode>()
  private context:AudioContext
  private buffer:AudioBuffer
  private destination:AudioNode
  private spec:CuePlaybackSpec
  private policy!:AmbientPlaybackPolicy
  private key:string|null=null
  private stopped=false
  private origin=0
  private next=0
  private simElapsed=0
  private simDuration:number
  private explicitMaxDuration:boolean
  private pitchFactor:number
  private skipTimer:ReturnType<typeof setInterval>|null=null
  private endTimer:ReturnType<typeof setTimeout>|null=null
  private activeSource:AudioBufferSourceNode|null=null
  private activeGain:GainNode|null=null

  constructor(context:AudioContext,buffer:AudioBuffer,destination:AudioNode,policy:AmbientPlaybackPolicy,spec:CuePlaybackSpec={}){
    this.context=context
    this.buffer=buffer
    this.destination=destination
    this.spec=spec
    this.pitchFactor=Number.isFinite(spec.pitchFactor)&&spec.pitchFactor!>0?spec.pitchFactor!:1
    const dur=Number.isFinite(buffer.duration)?buffer.duration:0
    const startOff=Math.max(0,spec.startOffset??0)
    this.explicitMaxDuration=(spec.maxDuration??0)>0
    this.simDuration=this.explicitMaxDuration
      ?spec.maxDuration!
      :Math.max(.05,dur>0?Math.max(.05,dur-startOff):1)
    this.setPolicy(policy)
  }

  /** Primary/latest underlying source node (for tests and inspection). */
  get source():AudioBufferSourceNode|null{return this.activeSource}

  private simRateOf(p:AmbientPlaybackPolicy):number{
    if(p.mode==='mute')return 0
    if(p.mode==='skip')return Math.max(1,p.speed||1)
    return Math.max(.25,p.speed||p.rate||1)
  }

  private advanceSimElapsed():void{
    if(!this.policy)return
    const now=this.context.currentTime??0
    const dt=Math.max(0,now-this.origin)
    this.simElapsed+=dt*this.simRateOf(this.policy)
  }

  setPitchFactor(nextPitch:number,immediate=false):void{
    const pf=Math.max(.25,Math.min(2.5,Number.isFinite(nextPitch)&&nextPitch>0?nextPitch:1))
    this.pitchFactor=pf
    if(this.stopped||!this.policy||this.policy.mode==='mute')return
    const rate=this.policy.mode==='skip'?pf:Math.max(.25,Math.min(64,this.policy.rate*pf))
    const ct=this.context.currentTime??0
    for(const node of this.nodes){
      if(!immediate&&typeof node.playbackRate.setTargetAtTime==='function')node.playbackRate.setTargetAtTime(rate,ct,.015)
      else node.playbackRate.value=rate
    }
  }

  setPolicy(policy:AmbientPlaybackPolicy):void{
    const speed=Math.max(.25,Number.isFinite(policy.speed)&&policy.speed>0?policy.speed:1)
    const rate=Math.max(.25,Math.min(64,Number.isFinite(policy.rate)&&policy.rate>0?policy.rate:1))
    const normalized:AmbientPlaybackPolicy={mode:policy.mode,rate,speed}
    const key=`${normalized.mode}/${normalized.rate}/${normalized.speed}`
    if(this.stopped||key===this.key)return
    if(this.key!==null)this.advanceSimElapsed()
    this.clearNodes()
    this.key=key
    this.policy=normalized
    this.origin=this.context.currentTime??0
    this.next=this.origin

    if(normalized.mode==='mute'){
      this.finish()
      return
    }

    const remainingSim=this.simDuration-this.simElapsed
    if(remainingSim<=.02){
      this.finish()
      return
    }

    const dur=Number.isFinite(this.buffer.duration)?this.buffer.duration:0
    const startBase=Math.max(0,this.spec.startOffset??0)
    const useLoop=Boolean(this.spec.loop)
    const hasAnchor=(this.spec.anchorPeakS??0)>0
    const isShortSkip=normalized.mode==='skip'&&(useLoop||hasAnchor||this.simDuration<=.75)

    if(normalized.mode==='loop'||isShortSkip){
      const source=this.context.createBufferSource()
      const env=this.context.createGain()
      source.buffer=this.buffer
      source.loop=useLoop
      if(useLoop&&(this.spec.loopEnd??0)>(this.spec.loopStart??0)){
        source.loopStart=this.spec.loopStart??0
        source.loopEnd=this.spec.loopEnd!
      }
      const effectiveRate=normalized.mode==='skip'
        ?this.pitchFactor
        :Math.max(.25,Math.min(64,normalized.rate*this.pitchFactor))
      source.playbackRate.value=effectiveRate
      env.gain.value=1
      source.connect(env).connect(this.destination)
      this.nodes.add(source)
      this.activeSource=source
      this.activeGain=env

      let offset=startBase+this.simElapsed
      let wallStopDur=0
      const minWall=this.spec.minWallDuration??.10

      if(normalized.mode==='skip'&&hasAnchor){
        const peak=this.spec.anchorPeakS!
        const leadSim=this.spec.anchorLeadSimS??peak
        const leadWall=leadSim/speed
        offset=Math.max(0,peak-leadWall)+this.simElapsed
        const maxTail=dur>0?Math.max(.08,dur-offset):.5
        wallStopDur=Math.min(maxTail,Math.max(.18,leadWall+.65/Math.sqrt(speed)))
      }else if(normalized.mode==='skip'&&useLoop){
        if(speed>=8&&(this.spec.loopStart??0)>offset)offset=this.spec.loopStart!
        if((this.spec.loopEnd??0)>(this.spec.loopStart??0)&&offset>=this.spec.loopEnd!){
          const span=this.spec.loopEnd!-(this.spec.loopStart??0)
          offset=(this.spec.loopStart??0)+((offset-(this.spec.loopStart??0))%span)
        }
        wallStopDur=Math.max(minWall,remainingSim/speed)
      }else if(normalized.mode==='skip'){
        // Short natural-pitch transient (e.g. turnstile beep)
        wallStopDur=Math.max(.14,remainingSim/Math.sqrt(speed))
      }else{
        // Loop/natural/cap2/rate mode
        if(useLoop&&(this.spec.loopEnd??0)>(this.spec.loopStart??0)&&offset>=this.spec.loopEnd!){
          const span=this.spec.loopEnd!-(this.spec.loopStart??0)
          offset=(this.spec.loopStart??0)+((offset-(this.spec.loopStart??0))%span)
        }else if(!useLoop&&dur>0&&offset>=dur-.04){
          source.disconnect();env.disconnect();this.nodes.delete(source)
          this.finish()
          return
        }
        if(this.explicitMaxDuration){
          wallStopDur=Math.max(.05,remainingSim/Math.max(.25,speed))
        }else if(speed>1.05){
          wallStopDur=Math.max(minWall,remainingSim/speed)
        }
      }

      source.onended=()=>{
        this.nodes.delete(source)
        try{source.disconnect()}catch{}
        try{env.disconnect()}catch{}
        if(this.activeSource===source){this.activeSource=null;this.activeGain=null}
        if(!this.stopped&&this.nodes.size===0)this.finish()
      }

      const fadeIn=this.simElapsed===0?(this.spec.fadeIn??0):0
      if(fadeIn>0&&typeof env.gain.setValueAtTime==='function'&&typeof env.gain.linearRampToValueAtTime==='function'){
        env.gain.setValueAtTime(.0001,this.origin)
        env.gain.linearRampToValueAtTime(1,this.origin+fadeIn)
      }
      if(offset>0&&(!(dur>0)||dur>offset+.04))source.start(0,offset)
      else source.start()

      if(wallStopDur>0){
        const stopAt=this.origin+wallStopDur
        const fadeOut=Math.min(this.spec.fadeOut??.16,wallStopDur*.35)
        const fadeAt=Math.max(this.origin+fadeIn,stopAt-fadeOut)
        if(typeof env.gain.setValueAtTime==='function'&&typeof env.gain.linearRampToValueAtTime==='function'){
          env.gain.setValueAtTime(1,fadeAt)
          env.gain.linearRampToValueAtTime(.0001,stopAt)
        }
        try{source.stop(stopAt)}catch{}
      }
      return
    }

    // Long non-looping cue in `skip` mode: granular sample-skipping at natural pitch.
    this.tick()
    if(!this.stopped){
      this.skipTimer=setInterval(()=>this.tick(),40)
      ;(this.skipTimer as {unref?:()=>void}).unref?.()
    }
  }

  tick():void{
    if(this.stopped||this.policy?.mode!=='skip')return
    const dur=Number.isFinite(this.buffer.duration)?this.buffer.duration:0
    const startBase=Math.max(0,this.spec.startOffset??0)
    const now=this.context.currentTime??0
    const speed=this.policy.speed
    const minWall=this.spec.minWallDuration??.10
    const wallBudget=Math.max(minWall,(this.simDuration-this.simElapsed)/speed)
    const endTime=this.origin+wallBudget

    if(now>=endTime){
      if(this.skipTimer!==null){clearInterval(this.skipTimer);this.skipTimer=null}
      if(this.nodes.size===0)this.finish()
      return
    }
    if(this.next<now)this.next=now
    for(let count=0;this.next<Math.min(endTime,now+.12)&&count<3;count++,this.next+=HOP){
      const when=this.next
      const elapsedSim=this.simElapsed+(when-this.origin)*speed
      const rawOffset=startBase+elapsedSim
      if(dur>0&&rawOffset>=dur-.04){
        if(this.skipTimer!==null){clearInterval(this.skipTimer);this.skipTimer=null}
        break
      }
      const remainingWall=Math.max(.03,endTime-when)
      const maxSliceFromBuffer=dur>0?Math.max(.03,dur-rawOffset):SLICE
      const sliceDur=Math.min(SLICE,remainingWall,maxSliceFromBuffer)
      const fade=Math.min(FADE,sliceDur*.4)
      const source=this.context.createBufferSource()
      const env=this.context.createGain()
      source.buffer=this.buffer
      source.loop=false
      source.playbackRate.value=this.pitchFactor
      source.connect(env).connect(this.destination)
      env.gain.setValueAtTime(0,when)
      env.gain.linearRampToValueAtTime(1,when+fade)
      env.gain.setValueAtTime(1,when+sliceDur-fade)
      env.gain.linearRampToValueAtTime(0,when+sliceDur)
      this.nodes.add(source)
      this.activeSource=source
      this.activeGain=env
      source.onended=()=>{
        this.nodes.delete(source)
        try{source.disconnect()}catch{}
        try{env.disconnect()}catch{}
        if(this.activeSource===source){this.activeSource=null;this.activeGain=null}
        if(!this.stopped&&this.skipTimer===null&&this.nodes.size===0)this.finish()
      }
      source.start(when,rawOffset)
      source.stop(when+sliceDur)
    }
    if(this.next>=endTime&&this.skipTimer!==null){
      clearInterval(this.skipTimer)
      this.skipTimer=null
      if(this.nodes.size===0)this.finish()
    }
  }

  private clearNodes():void{
    if(this.skipTimer!==null){clearInterval(this.skipTimer);this.skipTimer=null}
    if(this.endTimer!==null){clearTimeout(this.endTimer);this.endTimer=null}
    for(const source of [...this.nodes]){
      source.onended=null
      try{source.stop()}catch{}
      try{source.disconnect()}catch{}
    }
    this.nodes.clear()
    this.activeSource=null
    this.activeGain=null
  }

  private finish():void{
    if(this.stopped)return
    this.stopped=true
    this.clearNodes()
    this.spec.onEnded?.()
  }

  stop(fadeS=0):void{
    if(this.stopped)return
    if(fadeS>0&&this.activeGain&&typeof this.activeGain.gain.setTargetAtTime==='function'&&this.nodes.size>0){
      const ct=this.context.currentTime??0
      try{this.activeGain.gain.setTargetAtTime(.0001,ct,fadeS/3)}catch{}
      if(this.skipTimer!==null){clearInterval(this.skipTimer);this.skipTimer=null}
      this.stopped=true
      const sources=[...this.nodes]
      this.nodes.clear()
      let remaining=sources.length
      let done=false
      const complete=()=>{
        if(done)return
        done=true
        if(this.endTimer!==null){clearTimeout(this.endTimer);this.endTimer=null}
        for(const s of sources){try{s.disconnect()}catch{}}
        try{this.activeGain?.disconnect()}catch{}
        this.activeSource=null
        this.activeGain=null
        this.spec.onEnded?.()
      }
      const stopAt=ct+fadeS
      for(const s of sources){
        s.onended=()=>{if(--remaining<=0)complete()}
        try{s.stop(stopAt)}catch{try{s.stop()}catch{};if(--remaining<=0)complete()}
      }
      this.endTimer=setTimeout(complete,Math.ceil(fadeS*1000)+50)
      ;(this.endTimer as {unref?:()=>void}).unref?.()
      return
    }
    this.finish()
  }
}
