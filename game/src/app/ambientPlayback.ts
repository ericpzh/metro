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
  setPolicy(policy:AmbientPlaybackPolicy):void{
    const key=`${policy.mode}/${policy.rate}/${policy.mode==='skip'?policy.speed:1}`
    if(this.stopped||key===this.key)return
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
      this.skipTimer=setInterval(()=>this.tick(),50)
      ;(this.skipTimer as {unref?:()=>void}).unref?.()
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
    if(this.next<now)this.next=now
    for(let count=0;this.next<now+.12&&count<3;count++,this.next+=HOP){
      const when=this.next,offset=(this.startOffset+(when-this.origin)*this.policy.speed)%this.buffer.duration
      const source=this.makeSource(),envelope=this.context.createGain()
      // Wrap only when this 120 ms slice crosses the recording's end.
      source.loop=true;source.playbackRate.value=1;source.connect(envelope).connect(this.level)
      envelope.gain.setValueAtTime(0,when);envelope.gain.linearRampToValueAtTime(1,when+FADE)
      envelope.gain.setValueAtTime(1,when+SLICE-FADE);envelope.gain.linearRampToValueAtTime(0,when+SLICE)
      source.onended=()=>{this.nodes.delete(source);source.disconnect();envelope.disconnect()}
      source.start(when,offset);source.stop(when+SLICE)
    }
  }
  private clear():void{
    if(this.skipTimer!==null){clearInterval(this.skipTimer);this.skipTimer=null}
    for(const source of [...this.nodes])source.stop();this.nodes.clear()
  }
  replay(offset=this.startOffset):void{if(this.stopped)return;this.startOffset=offset;this.key=null;this.setPolicy(this.policy)}
  stop():void{if(this.stopped)return;this.stopped=true;this.clear();this.level.disconnect();this.pan.disconnect()}
}
