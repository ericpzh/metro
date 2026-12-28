import {DEFAULT_MIX} from './spatial.js';
import {TUNING,shapeEffect} from './effects.js';
import {AmbientVoice} from './ambient.js';
export class SoundEngine {
 constructor() { this.epoch=0; this.buffers=new Map(); this.pending=new Map(); this.voices=new Set(); this.loops=new Map(); }
 async enable(mix) {
  if (!this.context) {
   this.context=new AudioContext();
   this.limiter=this.context.createDynamicsCompressor();
   this.limiter.threshold.value=-12; this.limiter.ratio.value=8;
   this.limiter.connect(this.context.destination);
   this.buses={};
   for(const key of Object.keys(DEFAULT_MIX)) this.buses[key]=this.context.createGain();
   this.buses.master.connect(this.limiter);
   this.buses.effects.connect(this.buses.master); this.buses.ambience.connect(this.buses.master);
   for(const key of ['crowd','train','traffic']) this.buses[key].connect(this.buses.ambience);
  }
  this.apply(mix);
  await this.context.resume();
 }
 apply(mix) {
  if(!this.context) return;
  for(const [key, value] of Object.entries(mix)) this.buses[key].gain.setTargetAtTime(value.enabled?value.volume:0,this.context.currentTime,.025);
 }
 load(file) {
  if(this.buffers.has(file)) return Promise.resolve(this.buffers.get(file));
  if(!this.pending.has(file)) this.pending.set(file,(async()=>{
   try {
    const response=await fetch(new URL(`./sounds/${file}`, document.baseURI));
    if(!response.ok) throw new Error(`Could not load ${file} (${response.status})`);
    const decoded=await this.context.decodeAudioData(await response.arrayBuffer());
    const buffer=shapeEffect(this.context,decoded,TUNING[file]);
    this.buffers.set(file,buffer); return buffer;
   } finally {this.pending.delete(file);}
  })());
  return this.pending.get(file);
 }
 async play(file, bus='effects', {loop=false, loopStart=0, loopEnd=0, epoch=this.epoch, gain=.8, offset=0, tuning=null, maxDuration=0, fadeIn=0, fadeOut=.18, rateScale=1}={}) {
  const buffer=await this.load(file);
  if(epoch!==this.epoch) return null;
  // Bound one-shot overlap; loops use three separate, retained source nodes.
  if(!loop && [...this.voices].filter(v=>!v.loop).length>=8) return null;
  const source=this.context.createBufferSource(), level=this.context.createGain(), pan=this.context.createStereoPanner();
  source.buffer=buffer; source.loop=loop; level.gain.value=gain;
  if(loop && loopEnd>loopStart) { source.loopStart=loopStart; source.loopEnd=loopEnd; }
  let rate=(TUNING[file]?.rate ?? 1) * (Number.isFinite(rateScale) && rateScale > 0 ? rateScale : 1);
  let hp=null, lp=null, soft=null;
  if(tuning && typeof this.context.createBiquadFilter==='function') {
   hp=this.context.createBiquadFilter(); hp.type='highpass'; hp.Q.value=0.707;
   lp=this.context.createBiquadFilter(); lp.type='lowpass'; lp.Q.value=0.707;
   soft=this.context.createBiquadFilter(); soft.type='highshelf'; soft.frequency.value=2800;
   source.connect(hp).connect(lp).connect(soft).connect(level).connect(pan).connect(this.buses[bus]);
  } else {
   source.connect(level).connect(pan).connect(this.buses[bus]);
  }
  const duration=Number.isFinite(buffer?.duration)?buffer.duration:0;
  const startOffset=duration>0?(loop?((offset%duration)+duration)%duration:Math.max(0,Math.min(offset,Math.max(0,duration-.02)))):0;
  const now=this.context.currentTime??0;
  const voice={source, level, pan, hp, lp, soft, loop, duration, offset:startOffset, startTime:now, rate, posAtAnchor:startOffset, anchorTime:now};
  const applyTuning=(t, immediate=false, rampS=0.015)=>{
   if(!t) return;
   const ct=this.context?.currentTime??0;
   const prevElapsed=Math.max(0, ct - voice.anchorTime);
   const curPos=voice.posAtAnchor + prevElapsed * voice.rate;
   voice.posAtAnchor=voice.duration>0?(voice.loop?((curPos%voice.duration)+voice.duration)%voice.duration:Math.min(voice.duration,curPos)):curPos;
   voice.anchorTime=ct;
   const nextRate=Math.max(0.25, Math.min(2.5, Math.pow(2, (Number(t.pitchSt)||0)/12) * (Number.isFinite(rateScale) && rateScale > 0 ? rateScale : 1)));
   voice.rate=nextRate;
   const nextGain=Math.max(0, Math.min(2.5, Number.isFinite(t.gain)?t.gain:gain));
   const setParam=(param, val)=>{
    if(!param) return;
    if(!immediate && typeof param.setTargetAtTime==='function') param.setTargetAtTime(val, ct, Math.max(0.015, rampS));
    else param.value=val;
   };
   setParam(source.playbackRate, nextRate);
   setParam(level.gain, nextGain);
   if(hp) setParam(hp.frequency, Math.max(20, Math.min(4000, Number(t.hpHz)||20)));
   if(lp) setParam(lp.frequency, Math.max(400, Math.min(20000, Number(t.lpHz)||16000)));
   if(soft) setParam(soft.gain, Math.max(-24, Math.min(6, Number(t.softDb)||0)));
  };
  voice.applyTuning=applyTuning;
  if(tuning) applyTuning(tuning, true);
  else if(rate!==1) source.playbackRate.value=rate;
  const targetGain=level.gain.value;
  if(fadeIn>0 && typeof level.gain.setValueAtTime==='function' && typeof level.gain.linearRampToValueAtTime==='function') {
   level.gain.setValueAtTime(0.0001, now);
   level.gain.linearRampToValueAtTime(Math.max(0.0001, targetGain), now + fadeIn);
  }
  this.voices.add(voice);
  source.onended=()=>{this.voices.delete(voice); source.disconnect(); hp?.disconnect(); lp?.disconnect(); soft?.disconnect(); level.disconnect(); pan.disconnect();};
  if(startOffset>0) source.start(0,startOffset); else source.start();
  if(maxDuration>0) {
   const fade=Math.min(fadeOut, maxDuration * 0.45);
   const stopAt=now + maxDuration;
   const fadeAt=Math.max(now + fadeIn, stopAt - fade);
   if(typeof level.gain.setValueAtTime==='function' && typeof level.gain.linearRampToValueAtTime==='function') {
    level.gain.setValueAtTime(targetGain, fadeAt);
    level.gain.linearRampToValueAtTime(0.0001, stopAt);
   }
   try { source.stop(stopAt); } catch {}
  }
  return voice;
 }
 stop() {
  this.epoch=(this.epoch??0)+1;
  for(const voice of this.loops.values())voice.stop();
  for(const voice of [...this.voices]) {
   if(typeof voice.stop==='function') voice.stop();
   else voice.source?.stop();
  }
  this.voices.clear();this.loops.clear();
 }
 async ambient(file,bus,policy,tuning=null){
  const epoch=this.epoch,buffer=await this.load(file);
  if(epoch!==this.epoch)return null;
  let basePolicy={...policy};
  let currentTuning=tuning?{...tuning}:null;
  const pitchFactor=t=>t?Math.max(0.25,Math.min(2.5,Math.pow(2,(Number(t.pitchSt)||0)/12))):1;
  const withPitch=(p,t)=>({
   ...p,
   rate:p.mode==='loop'?Math.max(0.25,Math.min(64,p.rate*pitchFactor(t))):p.rate,
  });
  let target=this.buses[bus];
  let hp=null,lp=null,soft=null,trim=null;
  if(typeof this.context.createBiquadFilter==='function'&&typeof this.context.createGain==='function'){
   hp=this.context.createBiquadFilter();hp.type='highpass';hp.Q.value=0.707;
   lp=this.context.createBiquadFilter();lp.type='lowpass';lp.Q.value=0.707;
   soft=this.context.createBiquadFilter();soft.type='highshelf';soft.frequency.value=2800;
   trim=this.context.createGain();
   hp.connect(lp).connect(soft).connect(trim).connect(this.buses[bus]);
   target=hp;
  }
  const setParam=(param,val,immediate)=>{
   if(!param)return;
   const ct=this.context?.currentTime??0;
   if(!immediate&&typeof param.setTargetAtTime==='function')param.setTargetAtTime(val,ct,0.015);
   else param.value=val;
  };
  const applyFilterValues=(t,immediate=false)=>{
   if(!t){
    setParam(hp?.frequency,20,immediate);
    setParam(lp?.frequency,20000,immediate);
    setParam(soft?.gain,0,immediate);
    setParam(trim?.gain,1,immediate);
    return;
   }
   setParam(hp?.frequency,Math.max(20,Math.min(4000,Number(t.hpHz)||20)),immediate);
   setParam(lp?.frequency,Math.max(400,Math.min(20000,Number(t.lpHz)||16000)),immediate);
   setParam(soft?.gain,Math.max(-24,Math.min(6,Number(t.softDb)||0)),immediate);
   setParam(trim?.gain,Math.max(0,Math.min(2.5,Number.isFinite(t.gain)?t.gain:1)),immediate);
  };
  applyFilterValues(currentTuning,true);
  const voice=new AmbientVoice(this.context,buffer,target,withPitch(basePolicy,currentTuning));
  const syncNodeRates=immediate=>{
   const pf=pitchFactor(currentTuning);
   const rate=basePolicy.mode==='loop'?Math.max(0.25,Math.min(64,basePolicy.rate*pf)):pf;
   for(const node of voice.nodes)setParam(node.playbackRate,rate,immediate);
  };
  const origSetPolicy=voice.setPolicy.bind(voice);
  const origTick=voice.tick.bind(voice);
  const origStop=voice.stop.bind(voice);
  voice.setPolicy=nextPolicy=>{
   basePolicy={...nextPolicy};
   origSetPolicy(withPitch(basePolicy,currentTuning));
   if(basePolicy.mode==='skip'){
    const pf=pitchFactor(currentTuning);
    if(pf!==1)for(const node of voice.nodes)setParam(node.playbackRate,pf,true);
   }
  };
  voice.tick=()=>{
   origTick();
   if(basePolicy.mode==='skip'){
    const pf=pitchFactor(currentTuning);
    if(pf!==1)for(const node of voice.nodes)node.playbackRate.value=pf;
   }
  };
  voice.applyTuning=(nextTuning,immediate=false)=>{
   currentTuning=nextTuning?{...nextTuning}:null;
   applyFilterValues(currentTuning,immediate);
   syncNodeRates(immediate);
  };
  voice.stop=()=>{
   origStop();
   hp?.disconnect();lp?.disconnect();soft?.disconnect();trim?.disconnect();
  };
  voice.hp=hp;voice.lp=lp;voice.soft=soft;voice.trim=trim;
  this.loops.get(bus)?.stop();this.loops.set(bus,voice);return voice;
 }
}
