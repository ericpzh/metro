import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';
import {createReadStream,existsSync,statSync} from 'node:fs';
import {extname,join,normalize,resolve} from 'node:path';
import {
 HAIR_SRC_DIR,
 OUTFIT_SRC_DIR,
 STAFF_SRC_DIR,
 PY_DIR,
 REF_ROOT,
 STAGING_ROOT,
 buildBlenderCatalog,
 getBlenderStatus,
 runBlenderPythonAsync,
} from '../tools/blender-anime/catalog.mjs';

const MIME={
 '.png':'image/png',
 '.jpg':'image/jpeg',
 '.jpeg':'image/jpeg',
 '.mp4':'video/mp4',
 '.json':'application/json; charset=utf-8',
 '.webp':'image/webp',
 '.bin':'application/octet-stream',
 '.glb':'model/gltf-binary',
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

function serveFileFromRoot(req,res,rootDir,relUrl,cacheControl='public, max-age=31536000, immutable'){
 const clean=normalize(decodeURIComponent(relUrl)).replace(/^([/\\]|\.\.[/\\])+/,'');
 const full=resolve(rootDir,clean);
 if(!full.startsWith(rootDir)||!existsSync(full)){
  res.statusCode=404;res.end('Not found');return;
 }
 const st=statSync(full);
 if(!st.isFile()){res.statusCode=404;res.end('Not found');return;}
 const type=MIME[extname(full).toLowerCase()]||'application/octet-stream';
 const range=req.headers.range;
 res.setHeader('Accept-Ranges','bytes');
 res.setHeader('Content-Type',type);
 res.setHeader('Cache-Control',cacheControl);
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

function attachBlenderMiddleware(server){
 server.middlewares.use(async (req,res,next)=>{
  const url=new URL(req.url||'/','http://127.0.0.1');
  if(url.pathname==='/api/blender/status'&&req.method==='GET'){
   try{sendJson(res,200,getBlenderStatus());}
   catch(err){sendJson(res,500,{error:err.message});}
   return;
  }
  if(url.pathname==='/api/blender/catalog'&&req.method==='GET'){
   try{sendJson(res,200,buildBlenderCatalog());}
   catch(err){sendJson(res,500,{error:err.message});}
   return;
  }
  if(url.pathname==='/api/blender/export'&&req.method==='POST'){
   try{
    const body=await readBody(req);
    if(body.kind==='hair'&&typeof body.id==='string'){
     const code=body.id.trim().toUpperCase();
     if(!/^[FM](0[1-9]|10)$/.test(code))throw new Error('Invalid hair code');
     const blend=join(HAIR_SRC_DIR,`${code}.blend`);
     if(!existsSync(blend))throw new Error(`Missing source blend: ${blend}`);
     const pyArgs=['--blend',blend,'--cut',code];
     if(body.noRender)pyArgs.push('--no-render');
     const result=await runBlenderPythonAsync(join(PY_DIR,'export_hair.py'),pyArgs);
     sendJson(res,200,result);
     return;
    }
    if(body.kind==='outfit'&&typeof body.id==='string'){
     const id=body.id.trim();
     if(!/^[a-z0-9-]+$/i.test(id))throw new Error('Invalid outfit id');
     const blend=join(OUTFIT_SRC_DIR,`${id}.blend`);
     if(!existsSync(blend))throw new Error(`Missing source blend: ${blend}`);
     const pyArgs=['--blend',blend,'--outfit',id];
     if(body.noRender)pyArgs.push('--no-render');
     const result=await runBlenderPythonAsync(join(PY_DIR,'export_outfit.py'),pyArgs);
     sendJson(res,200,result);
     return;
    }
    if(body.kind==='staff'){
     let city=typeof body.city==='string'?body.city.trim().toLowerCase():'';
     let role=typeof body.role==='string'?body.role.trim().toLowerCase():'';
     if((!city||!role)&&typeof body.id==='string'){
      const parts=body.id.trim().toLowerCase().split('-');
      if(parts.length>=2){
       role=parts.pop();
       city=parts.join('-');
      }
     }
     if(!/^[a-z0-9-]+$/i.test(city)||!/^[a-z0-9]+$/i.test(role))throw new Error('Invalid staff city/role');
     const womanBlend=join(STAFF_SRC_DIR,role,`${city}-${role}-woman.blend`);
     const manBlend=join(STAFF_SRC_DIR,role,`${city}-${role}-man.blend`);
     if(!existsSync(womanBlend)&&!existsSync(manBlend)){
      throw new Error(`Missing staff source blend for ${city}-${role}`);
     }
     const pyArgs=['--city',city,'--role',role,'--render-size',String(body.renderSize||1024)];
     if(body.bodies)pyArgs.push('--bodies',String(body.bodies));
     if(body.noRender)pyArgs.push('--no-render');
     const result=await runBlenderPythonAsync(join(PY_DIR,'export_staff.py'),pyArgs);
     sendJson(res,200,result);
     return;
    }
    throw new Error('Expected { kind: "hair"|"outfit"|"staff", id: string }');
   }catch(err){
    sendJson(res,400,{error:err.message});
   }
   return;
  }
  if(url.pathname.startsWith('/blender-staging/')){
   serveFileFromRoot(req,res,STAGING_ROOT,url.pathname.slice('/blender-staging/'.length),'no-store');
   return;
  }
  if(url.pathname.startsWith('/ref-assets/')){
   serveFileFromRoot(req,res,REF_ROOT,url.pathname.slice('/ref-assets/'.length),'public, max-age=3600');
   return;
  }
  next();
 });
}

const rootToSounds={
 name:'root-to-sounds',
 configureServer(server){
  attachBlenderMiddleware(server);
  server.middlewares.use((req,_res,next)=>{
   if(req.url==='/'||req.url?.startsWith('/?'))req.url='/sounds.html'+req.url.slice(1);
   next();
  });
 },
 configurePreviewServer(server){
  attachBlenderMiddleware(server);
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
 build:{outDir:'dist',assetsInlineLimit:0,target:'es2022',rollupOptions:{input:{sounds:'sounds.html',animePeople:'anime-people.html'}}},
});
