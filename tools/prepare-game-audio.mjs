// Bake the approved preview set + 8 Guangzhou station/train stems into game-ready audio; runtime never imports model/.
import {serveDir,withPage} from './browser-harness.mjs';
import {readFileSync,writeFileSync,copyFileSync,mkdirSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
const output=resolve('game/public/audio');
const stationOut=resolve(output,'station');
mkdirSync(stationOut,{recursive:true});
for(const legacy of ['crowd.mp3','train.mp3'])rmSync(resolve(output,legacy),{force:true});
const server=await serveDir(resolve('model'),4191);let page;
try{
 page=await withPage({url:'http://127.0.0.1:4191/sounds.html',profile:resolve('.preview/audio-bake/browser'),debugPort:9396});
 const cues=await page.evaluate(`(async()=>{const {EFFECTS,TUNING,shapeEffect}=await import('./src/sound-preview/effects.js');const results=[];for(const cue of EFFECTS){const decoder=new OfflineAudioContext(2,1,44100);const raw=await decoder.decodeAudioData(await fetch('./public/sounds/'+cue.file).then(r=>r.arrayBuffer()));const shaped=shapeEffect(decoder,raw,TUNING[cue.file]);const rate=TUNING[cue.file]?.rate??1;const context=new OfflineAudioContext(shaped.numberOfChannels,Math.ceil(shaped.length/rate),shaped.sampleRate);const source=context.createBufferSource();source.buffer=shaped;source.playbackRate.value=rate;source.connect(context.destination);source.start();const rendered=await context.startRendering();const bytes=new Uint8Array(rendered.length*rendered.numberOfChannels*2);const view=new DataView(bytes.buffer);for(let i=0;i<rendered.length;i++)for(let ch=0;ch<rendered.numberOfChannels;ch++)view.setInt16((i*rendered.numberOfChannels+ch)*2,Math.round(Math.max(-1,Math.min(1,rendered.getChannelData(ch)[i]))*32767),true);let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));results.push({name:cue.name.toLowerCase(),source:cue.file,label:cue.label,tuning:TUNING[cue.file],rate:rendered.sampleRate,channels:rendered.numberOfChannels,pcm:btoa(binary)});}return results;})()`);
 const manifest=[];
 const originals=[...JSON.parse(readFileSync('model/public/sounds/manifest.json','utf8')),...JSON.parse(readFileSync('model/public/sounds/soft-manifest.json','utf8'))];
 for(const cue of cues){
  const data=Buffer.from(cue.pcm,'base64');const header=Buffer.alloc(44);
  header.write('RIFF');header.writeUInt32LE(36+data.length,4);header.write('WAVEfmt ',8);header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(cue.channels,22);header.writeUInt32LE(cue.rate,24);header.writeUInt32LE(cue.rate*cue.channels*2,28);header.writeUInt16LE(cue.channels*2,32);header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(data.length,40);
  const file=cue.name+'.wav';const bytes=Buffer.concat([header,data]);writeFileSync(resolve(output,file),bytes);
  manifest.push({file,label:cue.label,source:originals.find(s=>s.file===cue.source),tuning:cue.tuning,sha256:createHash('sha256').update(bytes).digest('hex')});
 }
 // Surface street traffic CC0 recording
 copyFileSync('model/public/sounds/traffic.mp3',resolve(output,'traffic.mp3'));
 manifest.push({file:'traffic.mp3',source:originals.find(s=>s.file==='traffic.mp3')});
 // Eight tuned Guangzhou Metro station & train stems
 const stationManifest=JSON.parse(readFileSync('model/public/sounds/station/manifest.json','utf8'));
 for(const stem of stationManifest){
  const srcPath=resolve('model/public/sounds',stem.file);
  const dstPath=resolve(output,stem.file);
  copyFileSync(srcPath,dstPath);
  const bytes=readFileSync(dstPath);
  manifest.push({
   id:stem.id,
   file:stem.file,
   category:stem.category,
   role:stem.role,
   bus:stem.bus,
   tuning:stem.default_tuning,
   sha256:createHash('sha256').update(bytes).digest('hex'),
   source:{
    license:stem.license,
    source:stem.online_refs?.[0]?.url ?? stem.generator ?? 'https://space.bilibili.com/9033373/upload/video',
    reference:stem.field_ref_en,
   },
  });
 }
 for(const file of ['interface-License.txt','impact-License.txt'])copyFileSync('model/public/sounds/'+file,resolve(output,file));
 writeFileSync(resolve(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
 console.log(`Baked ${cues.length} cues, copied traffic.mp3 and ${stationManifest.length} station & train stems.`);
}finally{await page?.close();server.close();}
