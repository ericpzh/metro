import {spawn,spawnSync} from 'node:child_process';
import {connect} from 'node:net';
import {resolve} from 'node:path';
if(process.argv[2]==='unity'){
 const {runUnityDev}=await import('./unity-web/start-unity.mjs');
 await runUnityDev(process.argv.slice(3));
 process.exit(0);
}
const npmCli=process.env.npm_execpath;
if(!npmCli)throw new Error('Run this launcher with npm start or npm run dev:all.');
const services=[
  {name:'web',port:5173,args:[npmCli,'--prefix','web','run','dev','--','--clearScreen','false']},
  {name:'game',port:5174,args:[npmCli,'--prefix','game','run','dev','--','--clearScreen','false']},
  {name:'model',port:5175,host:'127.0.0.1',args:[npmCli,'--prefix','model','run','dev','--','--clearScreen','false']},
  {name:'stats',port:5176,args:[npmCli,'run','dev:stats']},
],children=[];
function listening(port,host='localhost'){return new Promise(resolve=>{const socket=connect({host,port});socket.setTimeout(500);socket.once('connect',()=>{socket.destroy();resolve(true)});socket.once('error',()=>resolve(false));socket.once('timeout',()=>{socket.destroy();resolve(false)})})}
let stopping=false;
function stop(code=0){
 if(stopping)return;stopping=true;
 for(const child of children){
  if(child.exitCode!==null)continue;
  if(process.platform==='win32')spawn('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
  else child.kill('SIGTERM');
 }
 setTimeout(()=>process.exit(code),700);
}
process.on('SIGINT',()=>stop());process.on('SIGTERM',()=>stop());
for(const service of services){
 const {name,port,host='localhost',args}=service;
 if(await listening(port,host)){
  console.log(`[${name}] Reusing service at http://${host}:${port}/`);
  if(name==='stats'){
   const migration=spawnSync(process.execPath,['stats/scripts/preview.mjs','--migrate-only'],{cwd:resolve(import.meta.dirname,'..'),stdio:'inherit',windowsHide:true});
   if(migration.status!==0){console.error('[stats] Local schema update failed.');stop(migration.status||1);break}
  }
  continue
 }
 console.log(`[${name}] Starting at http://${host}:${port}/`);
 const child=spawn(process.execPath,args,{cwd:resolve(import.meta.dirname,'..'),stdio:'inherit',windowsHide:true});children.push(child);
 child.on('error',error=>{console.error(`[${name}] ${error.message}`);stop(1)});
 child.on('exit',code=>{if(!stopping){console.error(`[${name}] Stopped (${code}).`);stop(code||0)}});
}
if(children.length===0)console.log('All services are already running.');
