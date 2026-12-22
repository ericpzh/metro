import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';
import {createReadStream,existsSync,statSync} from 'node:fs';
import {extname,normalize,resolve} from 'node:path';
import {
 CACHE_ROOT,
 enqueueCapture,
 getCaptureJob,
 getUnityBackendStatus,
 listCachedCaptures,
} from '../tools/unity-anime-capture.mjs';

const MIME={
 '.png':'image/png',
 '.mp4':'video/mp4',
 '.json':'application/json; charset=utf-8',
 '.webp':'image/webp',
};

function sendJson(res,status,data){
 res.statusCode=status;
 res.setHeader('Content-Type','application/json; charset=utf-8');
 res.setHeader('Cache-Control','no-store');
 res.end(JSON.stringify(data));
}

function readBody(req){
 return new Promise((ok,bad)=>{
  let buf='';
  req.on('data',chunk=>{buf+=chunk;if(buf.length>2_000_000)bad(new Error('Body too large'));});
  req.on('end',()=>{try{ok(buf?JSON.parse(buf):{});}catch(e){bad(e);}});
  req.on('error',bad);
 });
}

function serveCachedFile(req,res,relUrl){
 const clean=normalize(decodeURIComponent(relUrl)).replace(/^([/\\]|\.\.[/\\])+/,'');
 const full=resolve(CACHE_ROOT,clean);
 if(!full.startsWith(CACHE_ROOT)||!existsSync(full)){
  res.statusCode=404;res.end('Not found');return;
 }
 const st=statSync(full);
 if(!st.isFile()){res.statusCode=404;res.end('Not found');return;}
 const type=MIME[extname(full).toLowerCase()]||'application/octet-stream';
 const range=req.headers.range;
 res.setHeader('Accept-Ranges','bytes');
 res.setHeader('Content-Type',type);
 res.setHeader('Cache-Control','public, max-age=31536000, immutable');
 if(range){
  const m=/bytes=(\d*)-(\d*)/.exec(range);
  if(m){
   const start=m[1]?parseInt(m[1],10):0;
   const end=m[2]?Math.min(st.size-1,parseInt(m[2],10)):st.size-1;
   if(start<=end&&start<st.size){
    res.statusCode=206;
    res.setHeader('Content-Range',`bytes ${start}-${end}/${st.size}`);
    res.setHeader('Content-Length',String(end-start+1));
    createReadStream(full,{start,end}).pipe(res);
    return;
   }
  }
 }
 res.statusCode=200;
 res.setHeader('Content-Length',String(st.size));
 createReadStream(full).pipe(res);
}

function attachUnityCaptureMiddleware(server){
 server.middlewares.use(async (req,res,next)=>{
  const url=new URL(req.url||'/','http://127.0.0.1');
  if(url.pathname==='/api/unity/status'&&req.method==='GET'){
   try{sendJson(res,200,getUnityBackendStatus());}
   catch(err){sendJson(res,500,{error:err.message});}
   return;
  }
  if(url.pathname==='/api/unity/cache'&&req.method==='GET'){
   try{sendJson(res,200,{items:listCachedCaptures()});}
   catch(err){sendJson(res,500,{error:err.message});}
   return;
  }
  if(url.pathname==='/api/unity/capture'&&req.method==='POST'){
   try{
    const body=await readBody(req);
    const job=enqueueCapture(body);
    sendJson(res,200,job);
   }catch(err){
    sendJson(res,400,{error:err.message});
   }
   return;
  }
  if(url.pathname.startsWith('/api/unity/job/')&&req.method==='GET'){
   const id=decodeURIComponent(url.pathname.slice('/api/unity/job/'.length));
   const job=getCaptureJob(id);
   if(!job)sendJson(res,404,{error:'Job not found'});
   else sendJson(res,200,job);
   return;
  }
  if(url.pathname.startsWith('/unity-captures/')){
   serveCachedFile(req,res,url.pathname.slice('/unity-captures/'.length));
   return;
  }
  next();
 });
}

const rootToSounds={
 name:'root-to-sounds',
 configureServer(server){
  attachUnityCaptureMiddleware(server);
  server.middlewares.use((req,_res,next)=>{
   if(req.url==='/'||req.url?.startsWith('/?'))req.url='/sounds.html'+req.url.slice(1);
   next();
  });
 },
 configurePreviewServer(server){
  attachUnityCaptureMiddleware(server);
  server.middlewares.use((req,_res,next)=>{
   if(req.url==='/'||req.url?.startsWith('/?'))req.url='/sounds.html'+req.url.slice(1);
   next();
  });
 },
};
export default defineConfig({
 base:'./',
 plugins:[rootToSounds],
 resolve:{dedupe:['three']},
 server:{host:'127.0.0.1',port:5175,strictPort:true,fs:{allow:[fileURLToPath(new URL('..',import.meta.url))]}},
 preview:{host:'127.0.0.1',port:4175,strictPort:true},
 build:{outDir:'dist',assetsInlineLimit:0,target:'es2022',rollupOptions:{input:{sounds:'sounds.html',animePeople:'anime-people.html',animeCompare:'anime-compare.html'}}},
});
