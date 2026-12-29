import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {actionSound} from '../src/app/audioActions.ts'
import {sanitizeAudioVolumes,readAudioVolumes,setAudioVolume,getAudioVolumes,audioAssetBase} from '../src/app/audioSettings.ts'
import {
  sourceMix,
  eventMix,
  crowdSound,
  createAudioOccluder,
  concreteThicknessBetween,
  isOccludedByConcrete,
  combineEmitters,
  WALK_AMBIENT_PROFILES,
  WALK_EVENT_PROFILES,
} from '../src/render/audioScene.ts'
import { trainMotorPositions, trainTractionEmitters, trainDoorPositions, trainBroadcastPositions } from '../src/render/trainAudioPoints.ts'
import { GameAudio, AMBIENT_FILES, STATION_EVENT_SPECS } from '../src/app/gameAudio.ts'
import { gameAmbientPolicy } from '../src/app/ambientPlayback.ts'
import { BROADCAST_MANDARIN_DURATION_S, CITY_STYLE_IDS, cityUsesCantoneseBroadcast } from '../src/sim/cityStyles.ts'

const state={version:1,tool:'block',notice:null,moveDraft:null,pickDraft:null,selected:null}
test('approved ambient policies keep voices natural, accelerate light traffic and skip fast train/traffic samples',()=>{
 for(const speed of [1,4,16,64]){
  assert.deepEqual(gameAmbientPolicy('crowd',speed),{mode:'loop',rate:1,speed})
  assert.deepEqual(gameAmbientPolicy('train',speed),{mode:speed>1?'skip':'loop',rate:1,speed})
  assert.deepEqual(gameAmbientPolicy('train-brake',speed),{mode:speed>1?'skip':'loop',rate:1,speed})
  assert.deepEqual(gameAmbientPolicy('traffic',speed),{mode:speed>=16?'skip':'loop',rate:speed>=16?1:speed,speed})
 }
})
test('audio asset paths work at root, English/demo routes and deployed /game prefix',()=>{
 for(const path of ['/','/en','/en/','/en/zoo','/tanwei','/tianhe','/en/tianhe','/lab'])assert.equal(audioAssetBase(path),'/audio/')
 for(const path of ['/game','/game/','/game/en/','/game/en/tanwei','/game/en/tianhe','/game/tianhe','/game/lab'])assert.equal(audioAssetBase(path),'/game/audio/')
})
test('accepted gestures produce one outcome; hover, cancellation and no-op remain silent',()=>{
 assert.equal(actionSound(state,{...state,version:2},0,false),'place')
 assert.equal(actionSound({...state,moveDraft:{}},{...state,version:2},0,false),'move')
 assert.equal(actionSound(state,{...state,version:2},0,true),'delete')
 assert.equal(actionSound(state,{...state,version:2},2,false),'delete')
 assert.equal(actionSound(state,{...state,pickDraft:{},selected:{kind:'module',key:'a'}},0,false),'pick')
 assert.equal(actionSound(state,{...state,selected:{kind:'cell',key:'0,0,0'}},0,false),'select')
 assert.equal(actionSound(state,{...state,notice:'Blocked'},0,false),'refused')
 assert.equal(actionSound({...state,notice:'Blocked'},{...state,notice:'Blocked'},0,false,true),'refused','a repeated refusal must still sound on an actual attempt')
 assert.equal(actionSound({...state,notice:'Blocked'},{...state,notice:'Blocked'},0,false),null,'an unchanged hover notice is silent')
 assert.equal(actionSound({...state,moveDraft:{}},{...state,notice:'Cancelled'},2,false),null)
 assert.equal(actionSound(state,state,0,false),null)
 const selected={...state,selected:{kind:'cell',key:'a'}}
 assert.equal(actionSound(selected,{...selected,selected:{kind:'cell',key:'a'}},0,false),null)
})
test('four local volume preferences clamp, persist, tolerate corrupt/unavailable storage',()=>{
 const original=globalThis.localStorage
 let stored=null
 try{
  globalThis.localStorage={getItem:()=>stored,setItem:(_key,value)=>{stored=value}}
  assert.deepEqual(sanitizeAudioVolumes({master:2,effects:2,ambient:-1}),{master:1,effects:1,ambient:0,music:.1})
  assert.deepEqual(sanitizeAudioVolumes({master:NaN,effects:NaN}),{master:1,effects:.65,ambient:.45,music:.1})
  setAudioVolume('master',.5);setAudioVolume('effects',.23);setAudioVolume('ambient',0)
  assert.deepEqual(readAudioVolumes(),{master:.5,effects:.23,ambient:0,music:.1})
  stored='bad JSON';assert.deepEqual(readAudioVolumes(),{master:1,effects:.65,ambient:.45,music:.1})
  globalThis.localStorage={getItem(){throw Error('denied')},setItem(){throw Error('quota')}}
  setAudioVolume('effects',.4);assert.equal(getAudioVolumes().effects,.4)
  assert.deepEqual(readAudioVolumes(),{master:1,effects:.65,ambient:.45,music:.1})
 }finally{globalThis.localStorage=original;setAudioVolume('master',1);setAudioVolume('effects',.65);setAudioVolume('ambient',.45)}
})
test('native Z-up camera distance and orientation control gain/pan, including finite-radius silence',()=>{
 const source={kind:'train',position:[20,0,0],level:1}
 assert.equal(sourceMix([0,0,0],[1,0,0],source).pan,1)
 assert.equal(sourceMix([0,0,0],[-1,0,0],source).pan,-1)
 assert.ok(sourceMix([0,0,80],[1,0,0],source).gain<sourceMix([0,0,0],[1,0,0],source).gain)
 assert.equal(sourceMix([0,0,300],[1,0,0],source).gain,0)
 assert.ok(eventMix([0,0,0],[1,0,0],{kind:'turnstile',position:[8,0,0]}).gain>0.95)
 assert.ok(eventMix([0,0,0],[1,0,0],{kind:'turnstile',position:[10,0,0]}).gain>0.7)
 assert.equal(eventMix([0,0,0],[1,0,0],{kind:'turnstile',position:[80,0,0]}).gain,0)
 assert.ok(eventMix([0,0,0],[1,0,0],{kind:'broadcast',position:[80,0,0]}).gain>0)
})
test('large populations require at most 256 position samples and one crowd source',()=>{
 const data=new Float32Array(100000*6);let reads=0
 const buffer=new Proxy(data,{get(target,key){if(/^\d+$/.test(String(key)))reads++;return Reflect.get(target,key,target)}})
 const source=crowdSound(buffer,100000,[0,0,20])
 assert.equal(source.kind,'crowd');assert.ok(reads<=256*3);assert.ok(source.level<=.65)
 assert.equal(crowdSound(new Float32Array(),0,[0,0,0]),null)
})
test('single concrete floor slab (1 m) or half-wall (0.5 m) blocks sound completely, while open stairwells and suspended ceilings pass sound',()=>{
 const cells=[]
 // Solid 1 m concrete slab at z = -5 separating B1 (-4..-1) and B2 (-9..-6), with an open stairwell hole at x=10..12, y=0..2
 for(let x=-5;x<=15;x++)for(let y=-5;y<=5;y++){
  if(x>=10&&x<=12&&y>=0&&y<=2)continue
  cells.push({x,y,z:-5,fill:'solid'})
 }
 // A 0.5 m half-wall concrete partition at x = 3 on B1 (z = -4..-2)
 for(let z=-4;z<=-2;z++)cells.push({x:3,y:0,z,fill:'solid',tags:['half-wall:w']})
 // A decorative suspended ceiling tile at x = -2, y = 0, z = -3 (not structural concrete)
 cells.push({x:-2,y:0,z:-3,fill:'solid',tags:['suspended-ceiling']})
 // Dug entrance hole through virtual street z = 0 at (10, 0)
 cells.push({x:10,y:0,z:0,fill:'void'})
 const occluder=createAudioOccluder({cells,modules:[]})
 // Between B1 (z=-3.4) and B2 (z=-8.4) straight through concrete floor slab z=-5 -> blocked!
 assert.ok(concreteThicknessBetween([0.5,0.5,-3.4],[0.5,0.5,-8.4],occluder)>=0.5)
 assert.equal(isOccludedByConcrete([0.5,0.5,-3.4],[0.5,0.5,-8.4],occluder),true)
 assert.equal(sourceMix([0.5,0.5,-3.4],[1,0,0],{kind:'train',position:[0.5,0.5,-8.4],level:.68},occluder,true).gain,0)
 // Through the open stairwell opening (x=11, y=1) -> 0 concrete -> audible!
 assert.equal(concreteThicknessBetween([11.5,1.5,-3.4],[11.5,1.5,-8.4],occluder),0)
 assert.ok(sourceMix([11.5,1.5,-3.4],[1,0,0],{kind:'train',position:[11.5,1.5,-8.4],level:.68},occluder,true).gain>0.3)
 // Across a single 0.5 m half-wall partition on the same floor -> blocked!
 assert.equal(isOccludedByConcrete([1.5,0.5,-3.0],[5.5,0.5,-3.0],occluder),true)
 assert.equal(eventMix([1.5,0.5,-3.0],[1,0,0],{kind:'turnstile',position:[5.5,0.5,-3.0]},occluder,true).gain,0)
 // Through a suspended ceiling tile -> not structural concrete -> audible!
 assert.equal(isOccludedByConcrete([-0.5,0.5,-3.0],[-3.5,0.5,-3.0],occluder),false)
 // Underground B1 vs surface street traffic across virtual street slab z=0 -> blocked!
 assert.equal(isOccludedByConcrete([0.5,0.5,-3.0],[0.5,0.5,1.2],occluder),true)
 // Through dug street entrance void at (10, 0, 0) -> audible!
 assert.equal(isOccludedByConcrete([10.5,0.5,-2.5],[10.5,0.5,1.5],occluder),false)
 // Distance cutoff in 1PP walk mode: turnstile past 22 m is silent even with zero concrete
 assert.equal(eventMix([0,0,-3],[1,0,0],{kind:'turnstile',position:[23,0,-3]},null,true).gain,0)
 assert.ok(eventMix([0,0,-3],[1,0,0],{kind:'turnstile',position:[10,0,-3]},null,true).gain>0)
})
test('train motor positions match pantograph cars (catenary and third-rail) and doors emit at every open door with RMS mixing',()=>{
 // 6-car Type A: pantograph layout is '.>..<.' -> motor cars are index 1 and index 4
 const catMotors=trainMotorPositions({x:0,y:0,z:-9,yaw:0,stock:'A',cars:6,modelScale:1,power:'catenary'})
 const thirdRailMotors=trainMotorPositions({x:0,y:0,z:-9,yaw:0,stock:'A',cars:6,modelScale:1,power:'third-rail'})
 assert.equal(catMotors.length,2)
 assert.equal(thirdRailMotors.length,2)
 // Car 1 center = -33 m, Car 4 center = +33 m (for 6 x 22 m = 132 m consist)
 assert.ok(Math.abs(thirdRailMotors[0][0]-(-33))<0.01)
 assert.ok(Math.abs(thirdRailMotors[1][0]-33)<0.01)
 // Catenary pantographs sit on those same two motor cars (within each 22 m car body)
 assert.ok(Math.abs(catMotors[0][0]-(-33))<11)
 assert.ok(Math.abs(catMotors[1][0]-33)<11)
 // Every door on 6-car Type A (5 doors/car x 6 = 30 doors on one open bank, 60 on both)
 const doorsOneSide=trainDoorPositions({x:0,y:0,z:-9,yaw:0,stock:'A',cars:6,modelScale:1,power:'catenary',doorSides:1})
 const doorsBothSides=trainDoorPositions({x:0,y:0,z:-9,yaw:0,stock:'A',cars:6,modelScale:1,power:'catenary',doorSides:3})
 assert.equal(doorsOneSide.length,30)
 assert.equal(doorsBothSides.length,60)
 assert.ok(trainBroadcastPositions({x:0,y:0,z:-9,yaw:0,stock:'A',cars:6,modelScale:1,power:'catenary',doorSides:1}).length>=8)
 // Multi-emitter RMS mixing near the train center vs far past cutoff in 1PP Walk Mode
 const near=combineEmitters([0,3.5,-7.4],[1,0,0],doorsOneSide.map(p=>({position:p,level:1})),WALK_EVENT_PROFILES['door-open'],null,1)
 assert.ok(near.gain>0.7 && near.audibleCount>=10)
 assert.ok(Math.abs(near.pan)<0.15,'centered listener hears balanced stereo across doors')
 const leftEnd=combineEmitters([-60,3.5,-7.4],[1,0,0],doorsOneSide.map(p=>({position:p,level:1})),WALK_EVENT_PROFILES['door-open'],null,1)
 assert.ok(leftEnd.pan>0.2,'listener at -X end hears doors weighted toward +X right')
 const far=combineEmitters([0,45,-7.4],[1,0,0],doorsOneSide.map(p=>({position:p,level:1})),WALK_EVENT_PROFILES['door-open'],null,1)
 assert.equal(far.gain,0,'all doors beyond 36 m walk cutoff are completely silent')
 // Continuous bogie/motor traction emitters eliminate roller-coaster waves across a 6-car Zoo departure while keeping motor cars gently louder than trailers
 const tractionA=trainTractionEmitters({x:0,y:0,z:-9,yaw:0,stock:'A',cars:6,modelScale:1,power:'third-rail'})
 assert.equal(tractionA.length,12)
 const atMotorSmooth=combineEmitters([-33,3,-7.4],[1,0,0],tractionA,WALK_AMBIENT_PROFILES.train,null,0.78)
 const atTrailerSmooth=combineEmitters([0,3,-7.4],[1,0,0],tractionA,WALK_AMBIENT_PROFILES.train,null,0.78)
 assert.ok(atMotorSmooth.gain>atTrailerSmooth.gain,'motor car stays gently louder than trailer')
 assert.ok(atMotorSmooth.gain/atTrailerSmooth.gain<1.25,'continuous traction emitters avoid huge waves between motor cars')
})
test('Zoo stacked platforms: -20 m train is silent from -15 m train car and platform except within ~5 m of stair openings',()=>{
 const raw=JSON.parse(readFileSync(new URL('../src/data/demo-station.json',import.meta.url),'utf8'))
 const zoo=raw.data??raw
 const line5=zoo.lines.find(l=>l.id==='5')
 const occluder=createAudioOccluder(zoo)
 const motors20=[
  ...trainTractionEmitters({x:30,y:-2.5,z:-19.62,yaw:0,stock:line5.stock,cars:line5.cars,modelScale:line5.modelScale??1,power:line5.power}),
  ...trainTractionEmitters({x:67.5,y:-2.5,z:-19.62,yaw:0,stock:line5.stock,cars:line5.cars,modelScale:line5.modelScale??1,power:line5.power}),
  ...trainTractionEmitters({x:100,y:-2.5,z:-19.62,yaw:0,stock:line5.stock,cars:line5.cars,modelScale:line5.modelScale??1,power:line5.power}),
 ]
 const motors15=trainTractionEmitters({x:67.5,y:-2.5,z:-14.62,yaw:0,stock:line5.stock,cars:line5.cars,modelScale:line5.modelScale??1,power:line5.power})
 const eyeZ=-12.38
 // Inside the -15 m train car, the -20 m train below is completely blocked by the concrete track bed
 for(const x of [20,34,68,95,115]){
  assert.equal(combineEmitters([x,-2.5,eyeZ],[1,0,0],motors20,WALK_AMBIENT_PROFILES.train,occluder,0.78).gain,0,`-20 m train must be silent inside -15 m train at x=${x}`)
 }
 // On the -15 m platform outside ~5 m of stair openings (x=34 and x=95), the -20 m train is completely silent
 for(const [x,y] of [[20,-0.5],[68,-0.5],[68,1.5],[68,3.5],[115,-0.5],[115,1.5]]){
  assert.equal(combineEmitters([x,y,eyeZ],[1,0,0],motors20,WALK_AMBIENT_PROFILES.train,occluder,0.78).gain,0,`-20 m train must be silent on -15 m platform at (${x},${y})`)
 }
 // Right next to the -15 m stair opening (x=34, y=3.5), lower train softly bleeds through the open stairwell
 const atStair=combineEmitters([34,3.5,eyeZ],[1,0,0],motors20,WALK_AMBIENT_PROFILES.train,occluder,0.78)
 assert.ok(atStair.gain>0.05 && atStair.gain<0.45,`expected soft stairwell bleed at opening, got ${atStair.gain}`)
 // The train on the listener's own -15 m level remains clearly audible on platform and inside car
 assert.ok(combineEmitters([68,-2.5,eyeZ],[1,0,0],motors15,WALK_AMBIENT_PROFILES.train,occluder,0.78).gain>0.4,'own -15 m train must remain audible inside car')
 assert.ok(combineEmitters([68,-0.5,eyeZ],[1,0,0],motors15,WALK_AMBIENT_PROFILES.train,occluder,0.78).gain>0.4,'own -15 m train must remain audible on -15 m platform')
 // Sweeping a departing 6-car Type L train past a platform listener stays smooth (no > 0.12 mid-pass wave dip)
 const passGains=[]
 for(let x=66.5;x>=19;x-=6){
  const em=trainTractionEmitters({x,y:-2.5,z:-14.62,yaw:Math.PI,stock:line5.stock,cars:line5.cars,modelScale:line5.modelScale??1,power:line5.power})
  passGains.push(combineEmitters([67,1,-13.3],[1,0,0],em,WALK_AMBIENT_PROFILES.train,occluder,0.78).gain)
 }
 assert.ok(Math.max(...passGains)-Math.min(...passGains)<0.12,`expected smooth departure pass without waves, got ${passGains.map(g=>g.toFixed(2)).join(',')}`)
})
test('approved assets have six effect files, traffic.mp3, and ten station/train stems; settings expose master, effects, ambience and music',()=>{
 const manifest=JSON.parse(readFileSync(new URL('../public/audio/manifest.json',import.meta.url)))
 assert.deepEqual(manifest.filter(s=>s.file.endsWith('.wav')).map(s=>s.file).sort(),['delete.wav','move.wav','pick.wav','place.wav','refused.wav','select.wav'])
 const mp3Files=manifest.filter(s=>s.file.endsWith('.mp3')).map(s=>s.file).sort()
 assert.deepEqual(mp3Files,[
  'station/door-close-movement.mp3',
  'station/door-closing-warning.mp3',
  'station/door-open-movement.mp3',
  'station/station-base-noise.mp3',
  'station/station-broadcast.mp3',
  'station/swing-door-close.mp3',
  'station/swing-door-open.mp3',
  'station/train-slow-down.mp3',
  'station/train-speed-up.mp3',
  'station/turnstile-tap-open.mp3',
  'traffic.mp3',
 ])
 assert.equal(manifest.length,17)
 for(const asset of manifest){assert.ok(asset.source.license);assert.ok(asset.source.source)}
 const menu=readFileSync(new URL('../src/app/windows/topbar/SettingsMenu.tsx',import.meta.url),'utf8')
 assert.equal((menu.match(/<Slider /g)??[]).length,3)
 assert.match(menu,/<MusicSetting\/>/)
 const frame=readFileSync(new URL('../src/render/scene/SceneRenderer.ts',import.meta.url),'utf8')
 assert.match(frame,/this\.audioSpeed>1\?33:100/)
 assert.match(frame,/if\(this\.onAudioFrame/)
})

test('audio service bounds voices, releases muted beds, cancels late decodes and suspends hidden tabs',async(t)=>{
 const keys=['AudioContext','document','window','location','fetch'],original=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]))
 const requests=[],nodes=[];let clock=0,finishDecode=null
 const param=()=>({value:0,setTargetAtTime(value){this.value=value},setValueAtTime(value){this.value=value},linearRampToValueAtTime(value){this.value=value}})
 const node=()=>({gain:param(),pan:param(),playbackRate:param(),threshold:param(),ratio:param(),loop:false,
  connect(){return this},disconnect(){},start(...args){this.startArgs=args},stop(time){this.stopTime=time;if(time===undefined)this.onended?.()}})
 class Context {
  state='suspended';currentTime=0;destination={}
  createGain(){return node()}createStereoPanner(){return node()}createDynamicsCompressor(){return node()}
  createBufferSource(){const source=node();nodes.push(source);return source}
  async resume(){this.state='running'}async suspend(){this.state='suspended'}
  decodeAudioData(){return finishDecode?new Promise(resolve=>{finishDecode=resolve}):Promise.resolve({duration:30})}
 }
 try{
  Object.assign(globalThis,{AudioContext:Context,document:Object.assign(new EventTarget(),{hidden:false}),window:new EventTarget(),location:{pathname:'/game/en/',origin:'https://example.test'},fetch:async url=>{requests.push(String(url));return{ok:true,arrayBuffer:async()=>new ArrayBuffer(1)}}})
  t.mock.method(performance,'now',()=>clock)
  setAudioVolume('effects',.65);setAudioVolume('ambient',.45)
  const audio=new GameAudio(),unmount=audio.mount()
  document.dispatchEvent(new Event('visibilitychange'));assert.equal(audio.context,null,'no autoplay/context on mount')
  window.dispatchEvent(new Event('pointerdown'))
  const settle=()=>new Promise(resolve=>setImmediate(resolve))
  await settle()
  assert.equal(requests.length,6,'small effect set is decoded once on unlock')
  setAudioVolume('master',.5)
  assert.equal(audio.effects.gain.value,.325)
  assert.equal(audio.ambient.gain.value,.225)
  setAudioVolume('master',0)
  assert.equal(audio.effects.gain.value,0)
  assert.equal(audio.ambient.gain.value,0)
  setAudioVolume('master',1)
  for(let i=0;i<30;i++){clock+=70;audio.play('select');await settle()}
  assert.equal(audio.voices.size,8,'burst cannot exceed the one-shot pool')
  setAudioVolume('effects',0);assert.equal(audio.voices.size,0)
  const frame={position:[0,0,10],right:[1,0,0],sources:['crowd','train','traffic'].map(kind=>({kind,position:[10,0,0],level:.5}))}
  for(let i=0;i<20;i++)audio.updateScene(frame)
  await settle();audio.updateScene(frame)
  assert.equal(audio.beds.size,3);assert.equal(requests.filter(url=>url.endsWith('.mp3')).length,3)
  assert.ok([...audio.beds.values()].every(v=>v.level.gain.value>0))
  const crowd=[...audio.beds.get('crowd').nodes][0]
  for(const speed of [4,16,64]){
   audio.updateScene({...frame,speed})
   assert.equal([...audio.beds.get('crowd').nodes][0],crowd,'speed changes keep the 1× passenger recording uninterrupted')
   const train=[...audio.beds.get('train').nodes],traffic=[...audio.beds.get('traffic').nodes]
   assert.equal(train.length,2,'fast trains use overlapping sample slices')
   assert.ok(train.every(source=>source.playbackRate.value===1),'train slices keep natural pitch')
   assert.ok(Math.abs(train[1].startArgs[1]-.105*speed)<1e-9,'train slices advance through simulation time')
   assert.equal(traffic.length,speed===4?1:2)
   assert.ok(traffic.every(source=>source.playbackRate.value===(speed===4?4:1)))
  }
  audio.updateScene({...frame,speed:1})
  assert.equal(audio.beds.get('train').nodes.size,1,'normal speed restores one uninterrupted train loop')
  assert.equal([...audio.beds.get('train').nodes][0].loop,false,'directional train stem plays once without wrapping back to standstill launch')
  // Occlusion flicker on the same train runId must NOT replay the departure clip, whereas a new train runId starts at its elapsedS
  const trainRunFrame=(runId,elapsedS,gain)=>({position:[0,0,10],right:[1,0,0],speed:1,sources:gain>0?[{kind:'train',position:[10,0,0],level:.68,resolved:{gain,pan:0},runId,elapsedS}]:[]})
  audio.updateScene(trainRunFrame('train-A:a:1',0,0.6))
  const runANode=[...audio.beds.get('train').nodes][0]
  audio.updateScene(trainRunFrame('train-A:a:1',2,0))
  audio.updateScene(trainRunFrame('train-A:a:1',2.2,0.6))
  assert.equal([...audio.beds.get('train').nodes][0],runANode,'same train runId must not replay after a transient occlusion gap')
  audio.updateScene(trainRunFrame('train-B:a:2',1.5,0.7))
  const runBNode=[...audio.beds.get('train').nodes][0]
  assert.notEqual(runBNode,runANode,'a genuinely new dominant train departure starts a fresh playback')
  assert.equal(runBNode.startArgs[1],1.5,'fresh train departure seeks to its elapsedS offset')
  audio.updateScene({...frame,speed:64,sources:frame.sources.filter(source=>source.kind!=='train')})
  assert.equal(audio.beds.get('train').level.gain.value,0,'the train leaving the live scene silences all its grains')
  setAudioVolume('ambient',0);assert.equal(audio.beds.size,0);assert.equal(audio.voices.size,0)
  setAudioVolume('ambient',.45)
  // Station spatial events play at 1x speed with cooldowns and stay silent during fast-forward.
  clock+=30000
  audio.updateScene({position:[0,0,2],right:[1,0,0],speed:1,city:'guangzhou',sources:[],events:[
   {kind:'turnstile',position:[4,0,2]},
   {kind:'swing-door-open',position:[5,0,2]},
   {kind:'swing-door-close',position:[5,0,2]},
   {kind:'door-open-warning',position:[8,0,2],trainId:'t0'},
   {kind:'door-open',position:[8,0,2],trainId:'t0'},
   {kind:'broadcast',position:[8,0,2]},
  ]})
  await settle()
  assert.ok(requests.some(u=>u.endsWith('/'+STATION_EVENT_SPECS.turnstile.file)))
  assert.ok(requests.some(u=>u.endsWith('/'+STATION_EVENT_SPECS['swing-door-open'].file)))
  assert.ok(requests.some(u=>u.endsWith('/'+STATION_EVENT_SPECS['swing-door-close'].file)))
  assert.ok(requests.some(u=>u.endsWith('/'+STATION_EVENT_SPECS['door-open-warning'].file)))
  assert.ok(requests.some(u=>u.endsWith('/'+STATION_EVENT_SPECS['door-open'].file)))
  assert.ok(requests.some(u=>u.endsWith('/'+STATION_EVENT_SPECS.broadcast.file)))
  assert.ok([...audio.voices].some(v=>v.eventKind==='door-open-warning'),'door-open does not cut off door-open-warning on the same train')
  const gzBroadcast=nodes[nodes.length-1]
  assert.equal(gzBroadcast.stopTime,undefined,'Guangzhou broadcast keeps full Mandarin + Cantonese audio')
  // Only Guangzhou and Shenzhen include Cantonese; all other cities trim cleanly at the Mandarin end gap
  for(const cid of CITY_STYLE_IDS){
   assert.equal(cityUsesCantoneseBroadcast(cid),cid==='guangzhou'||cid==='shenzhen')
  }
  clock+=30000
  audio.updateScene({position:[0,0,2],right:[1,0,0],speed:1,city:'shenzhen',sources:[],events:[{kind:'broadcast',position:[8,0,2]}]})
  await settle()
  assert.equal(nodes[nodes.length-1].stopTime,undefined,'Shenzhen broadcast keeps full Mandarin + Cantonese audio')
  clock+=30000
  audio.updateScene({position:[0,0,2],right:[1,0,0],speed:1,city:'shanghai',sources:[],events:[{kind:'broadcast',position:[8,0,2]}]})
  await settle()
  assert.equal(nodes[nodes.length-1].stopTime,BROADCAST_MANDARIN_DURATION_S,'non-GZ/SZ cities trim Cantonese after Mandarin')
  clock+=30000
  audio.updateScene({position:[0,0,2],right:[1,0,0],speed:1,city:'beijing',sources:[],events:[{kind:'broadcast',position:[8,0,2]}]})
  await settle()
  assert.equal(nodes[nodes.length-1].stopTime,BROADCAST_MANDARIN_DURATION_S,'Beijing trims Cantonese after Mandarin')
  // Fast-forward (4× / 16× / 64×) must play station events in sync with simulation speed (never skipping door closing/warning or lagging behind).
  audio.stop()
  clock+=30000
  const warnBeforeFast=nodes.length
  audio.updateScene({position:[0,0,2],right:[1,0,0],speed:16,sources:[],events:[
   {kind:'door-open',position:[5,0,2],trainId:'t1'},
   {kind:'door-warning',position:[5,0,2],trainId:'t1'},
   {kind:'door-close',position:[5,0,2],trainId:'t1'},
  ]})
  await settle()
  assert.ok(nodes.length>warnBeforeFast+2,'16× fast-forward plays door-open, door-warning, and door-close instead of skipping them')
  const fastVoices=[...audio.voices].filter(v=>v.kind==='station')
  const fastOpen=fastVoices.find(v=>v.eventKind==='door-open')
  const fastWarn=fastVoices.find(v=>v.eventKind==='door-warning')
  const fastClose=fastVoices.find(v=>v.eventKind==='door-close')
  assert.ok(fastOpen && fastWarn && fastClose,'all three door sequence cues are active at 16×')
  assert.equal(fastOpen.cue.nodes.size,2,'long door-open cue uses overlapping natural-pitch sample slices at 16×')
  assert.ok([...fastOpen.cue.nodes].every(s=>s.playbackRate.value===1),'16× door-open keeps natural pitch')
  assert.ok(Math.abs(fastWarn.source.stopTime-4.80/16)<1e-6,'16× door-warning compresses wall duration to 4.80 / 16 = 0.30 s')
  assert.equal(fastWarn.source.playbackRate.value,1,'16× door-warning keeps natural pitch')
  assert.ok(fastClose.source.startArgs[1]>0.50 && fastClose.source.startArgs[1]<0.58,'16× door-close aligns onset right before the 0.58 s heavy slam')
  assert.ok(fastClose.source.stopTime<=0.45,'16× door-close decays crisply without lagging into departure')
  // Live speed change (1× -> 16×) rescales active station events immediately so nothing lags behind
  audio.stop()
  clock+=30000
  audio.updateScene({position:[0,0,2],right:[1,0,0],speed:1,sources:[],events:[{kind:'door-warning',position:[5,0,2],trainId:'t2'}]})
  await settle()
  const slowWarn=[...audio.voices].find(v=>v.kind==='station'&&v.eventKind==='door-warning')
  assert.ok(slowWarn && Math.abs(slowWarn.source.stopTime-4.80)<1e-6,'1× door-warning runs full 4.80 s')
  audio.setSpeed(16)
  assert.ok(Math.abs(slowWarn.source.stopTime-4.80/16)<1e-6,'switching 1× -> 16× mid-warning immediately compresses remaining time to 0.30 s')
  // Directional train beds at 4× / 16× / 64× sync to new runId + elapsedS and preserve offset across speed changes without wrapping past EOF
  audio.updateScene({position:[0,0,10],right:[1,0,0],speed:16,sources:[{kind:'train',position:[10,0,0],level:.68,resolved:{gain:0.6,pan:0},runId:'fast-A:a:1',elapsedS:2}]})
  await settle()
  const fastTrainA=[...audio.beds.get('train').nodes]
  assert.ok(fastTrainA.length>=1 && Math.abs(fastTrainA[0].startArgs[1]-2)<1e-6,'16× directional train starts from elapsedS')
  audio.updateScene({position:[0,0,10],right:[1,0,0],speed:16,sources:[{kind:'train',position:[10,0,0],level:.68,resolved:{gain:0.6,pan:0},runId:'fast-B:a:2',elapsedS:5}]})
  const fastTrainB=[...audio.beds.get('train').nodes]
  assert.ok(fastTrainB.length>=1 && Math.abs(fastTrainB[0].startArgs[1]-5)<1e-6,'new train runId at 16× seeks immediately to its elapsedS')
  // Advancing context clock during 1× -> 4× preserves current offset instead of rewinding to 0
  audio.updateScene({position:[0,0,10],right:[1,0,0],speed:1,sources:[{kind:'train',position:[10,0,0],level:.68,resolved:{gain:0.6,pan:0},runId:'fast-C:a:3',elapsedS:1}]})
  audio.context.currentTime+=3
  audio.setSpeed(4)
  const resumedTrain=[...audio.beds.get('train').nodes]
  assert.ok(resumedTrain.length>=1 && Math.abs(resumedTrain[0].startArgs[1]-4)<1e-6,'speed switch 1× -> 4× continues from 1 + 3 = 4 s instead of rewinding')
  audio.context.currentTime=0
  // Pausing the simulation immediately silences all ambient beds and active station events.
  audio.updateScene({...frame,speed:1,playing:true})
  await settle()
  assert.ok(audio.beds.size>0)
  audio.setPlaying(false)
  assert.equal(audio.beds.size,0,'pausing stops all ambient beds immediately')
  assert.equal(audio.voices.size,0,'pausing stops all active station events immediately')
  audio.updateScene({...frame,speed:1,playing:false})
  await settle()
  assert.equal(audio.beds.size,0,'paused frames never restart ambient beds')
  audio.setPlaying(true)
  setAudioVolume('ambient',0);setAudioVolume('ambient',.45)
  audio.cache.delete(AMBIENT_FILES.train.file);finishDecode=true
  audio.updateScene({...frame,speed:1,sources:[frame.sources[1]]});await settle()
  audio.updateScene({...frame,speed:16,sources:[frame.sources[1]]})
  finishDecode({duration:30});await settle()
  assert.equal(audio.beds.get('train').nodes.size,2,'a late decode uses the latest sample-skipping policy')
  audio.cache.delete(AMBIENT_FILES.crowd.file);finishDecode=true
  audio.updateScene({...frame,sources:[frame.sources[0]]});await settle()
  document.hidden=true;document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(audio.context.state,'suspended')
  finishDecode({});await settle();assert.equal(audio.voices.size,0,'hidden tab cannot receive a late decoded source')
  unmount();assert.equal(audio.voices.size,0)
 }finally{
  for(const key of keys){const descriptor=original.get(key);if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key]}
  setAudioVolume('master',1);setAudioVolume('effects',.65);setAudioVolume('ambient',.45)
 }
})
