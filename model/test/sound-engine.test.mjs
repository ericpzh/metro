import test from 'node:test';
import assert from 'node:assert/strict';
import {SoundEngine} from '../src/sound-preview/audio.js';

function harness() {
 const engine=new SoundEngine();
 const node=()=>({gain:{value:0},pan:{value:0},connect(){return this;},disconnect(){},start(){},stop(){this.onended?.();}});
 engine.context={createBufferSource:node,createGain:node,createStereoPanner:node};
 engine.buses={effects:node(),crowd:node()};
 engine.load=async()=>({});
 return engine;
}
test('bursts stay within eight one-shots and release their audio nodes',async()=>{
 const engine=harness();
 await Promise.all(Array.from({length:30},()=>engine.play('click')));
 assert.equal(engine.voices.size,8);
 engine.voices.values().next().value.source.stop();
 assert.equal(engine.voices.size,7);
 assert.ok(await engine.play('click'));
 engine.stop();assert.equal(engine.voices.size,0);
});
test('stop during a cold decode prevents the late source from starting',async()=>{
 const engine=harness();let finish;
 engine.load=()=>new Promise(resolve=>{finish=resolve;});
 const playing=engine.play('slow.mp3','crowd',{loop:true});
 engine.stop();finish({});
 assert.equal(await playing,null);
 assert.equal(engine.voices.size,0);
});
test('play respects seek offset for both looping and one-shot voices',async()=>{
 const engine=harness();
 const starts=[];
 const origCreate=engine.context.createBufferSource;
 engine.context.createBufferSource=()=>{const n=origCreate();n.start=(...args)=>starts.push(args);return n;};
 engine.context.currentTime=10;
 engine.load=async()=>({duration:25});
 const v1=await engine.play('train.mp3','crowd',{loop:true,offset:12.5});
 assert.equal(v1.offset,12.5);
 assert.deepEqual(starts.at(-1),[0,12.5]);
 const v2=await engine.play('door.mp3','effects',{loop:false,offset:30});
 assert.ok(v2.offset<25 && v2.offset>24.9);
 engine.stop();
});
