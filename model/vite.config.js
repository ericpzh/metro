import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';
const rootToSounds={
 name:'root-to-sounds',
 configureServer(server){
  server.middlewares.use((req,_res,next)=>{
   if(req.url==='/'||req.url?.startsWith('/?'))req.url='/sounds.html'+req.url.slice(1);
   next();
  });
 },
 configurePreviewServer(server){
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
 build:{outDir:'dist',assetsInlineLimit:0,target:'es2022',rollupOptions:{input:{sounds:'sounds.html',softHuman:'soft-human.html',animePeople:'anime-people.html',animeCompare:'anime-compare.html'}}},
});
