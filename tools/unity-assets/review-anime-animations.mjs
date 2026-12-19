// Local review only. Unity produces one 2400x1080 master with four tracks.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const root = resolve(import.meta.dirname, '../..')
const work = resolve(root, 'unity/Library/AnimePassengers')
const out = resolve(root, '.preview/unity/anime-passengers/animation-review')
const pilot = process.argv.includes('--pilot')
const master = pilot ? 'pilot' : 'catalogue'
const source = resolve(work, master + '.mp4')
const clips = readFileSync(resolve(work, master + '.tsv'), 'utf8').trim().split(/\r?\n/).map((line, i) => {
  const [name, start, count, fps] = line.split('\t')
  assert(/^[a-zA-Z_]+$/.test(name) && Number(count) > 0 && Number(fps) === 24)
  return { name, start: +start, count: +count, number: String(i + 1).padStart(2, '0') }
})
const fps = 24
const total = clips.reduce((sum, c) => { assert.equal(sum, c.start); return sum + c.count }, 0)
assert.equal(new Set(clips.map(c => c.name)).size, pilot ? 3 : 49)
const models = ['Lin', 'Jun', 'Haru', 'Yui']
const names = ['Lin   /   Woman', 'Jun   /   Man', 'Haru   /   Boy', 'Yui   /   Girl']
function run(args, cwd = work) {
  execFileSync('ffmpeg', ['-v','error','-y', ...args], { cwd, stdio:'inherit' })
}
function check(path, frames) {
  const info = JSON.parse(execFileSync('ffprobe', ['-v','error','-select_streams','v:0','-show_entries','stream=nb_frames,width,height,duration','-of','json',path]))
  assert.equal(Number(info.streams[0].nb_frames), frames, path)
}
check(source, total)
const time = frame => {
  const cs = Math.floor(100 * frame / fps)
  return '0:' + String(Math.floor(cs / 6000)).padStart(2,'0') + ':' +
    String(Math.floor(cs / 100) % 60).padStart(2,'0') + '.' + String(cs % 100).padStart(2,'0')
}
function labelFile(index) {
  const all=index<0
  const w=all?2400:600
  let ass = `[Script Info]
ScriptType: v4.00+
PlayResX: ${w}
PlayResY: 1224
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Title,Segoe UI Semibold,40,&H00FBFAF6,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1
Style: Caption,Segoe UI,31,&H00ECDFC2,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`
  const line = (a,b,x,y,style,text) => {
    ass += `Dialogue: 0,${time(a)},${time(b)},${style},,0,0,0,,{\\pos(${x},${y})}${text}\n`
  }
  if(all) {
    line(0,total,300,38,'Caption','METRO     /     PASSENGERS')
    line(0,total,2100,38,'Caption','BASE MODELS      •      24 FPS')
    names.forEach((n,i)=>line(0,total,i*600+300,1192,'Caption',n))
  } else line(0,total,300,1192,'Caption',names[index])
  for(const c of clips) {
    const title = c.name.replace('_','  /  ')
    line(c.start,c.start+c.count,w/2,38,'Title',c.number+'    '+title)
  }
  const file = 'review'+(index+1)+'.ass'
  writeFileSync(resolve(work,file), ass)
  return file
}
const target = pilot ? resolve(work, 'pilot-review') : out
mkdirSync(target, {recursive:true})
const keyframes=clips.slice(1).map(c=> (c.start/fps).toFixed(6)).join(',')
const splits=clips.slice(1).map(c=>c.start).join(',')
const chapters=[';FFMETADATA1']
for(const c of clips) chapters.push('[CHAPTER]','TIMEBASE=1/24','START='+c.start,'END='+(c.start+c.count),'title='+c.name)
writeFileSync(resolve(work,master+'.ffmeta'), chapters.join('\n')+'\n')
const tracks=['All',...models]
const byName = c => c.number+'-'+c.name+'.mp4'
for(const [id,track] of tracks.entries()) {
  if (process.argv.includes('--index-only')) {
    check(resolve(target,track+'.mp4'),total)
    continue
  }
  const folder=resolve(target,track)
  const path=resolve(target,track+'.mp4')
  mkdirSync(folder, {recursive:true})
  const width=id===0?2400:600
  const sourceCrop=id===0?'':'crop=600:1080:'+((id-1)*600)+':0,'
  const filter=sourceCrop+'pad='+width+':1224:0:76:0x102439,ass='+labelFile(id-1)
  if(!process.argv.includes('--resume') || !existsSync(path)) {
    console.log('Encoding',track)
    const codec=process.env.METRO_REVIEW_ENCODER?.split(' ') ??
      ['-c:v','h264_nvenc','-preset','p4','-rc','vbr','-cq','16','-b:v','0']
    run(['-i', source,'-i', master+'.ffmeta','-map','0:v','-map_chapters','1',
       '-vf',filter,...codec,'-pix_fmt','yuv420p','-g','120','-bf','0',
       '-force_key_frames',keyframes,'-forced-idr','1','-movflags','+faststart',path])
  }
  check(path,total)
  run(['-i',path,'-map','0:v','-map_chapters','-1','-c','copy','-f','segment',
    '-segment_frames',splits,'-reset_timestamps','1',resolve(folder,'part-%02d.mp4')])
  for(const [idx,c] of clips.entries()) {
    const fragment=resolve(folder,'part-'+String(idx).padStart(2,'0')+'.mp4')
    check(fragment,c.count)
    renameSync(fragment,resolve(folder,byName(c)))
  }
  console.log(track, clips.length, 'clips,',total,'frames')
}

// A self-contained local index. Each cell also works as a plain MP4 link.
run(['-ss', '0.2', '-i', resolve(target,'All.mp4'), '-frames:v', '1', '-q:v','2',resolve(target,'cover.jpg')])
const station = existsSync(resolve(target,'Lin-Station.mp4')) ?
  '<a href="Lin-Station.mp4">Dress and fixtures ↗</a>' : ''
const list = clips.map(c=>({ ...c, file: byName(c) }))
writeFileSync(resolve(target,'index.html'),`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Metro · Passenger animation review</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0b1724;color:#f5f6f7;font:16px/1.4 "Segoe UI",sans-serif}
main{max-width:1660px;margin:auto;padding:20px 3vw}h1{font-size:24px;margin:0}header,nav,footer{display:flex;align-items:center;flex-wrap:wrap;gap:10px}
header{justify-content:space-between;margin-bottom:18px}header span,small{color:#a9bfd4;font-size:14px}
section{display:grid;grid-template-columns:minmax(0,1fr) 246px;gap:20px}
aside{display:flex;flex-direction:column;gap:4px;overflow:auto;max-height:78vh;scrollbar-color:#607e90 #112436}
article{min-width:0}nav{margin:0 0 12px}button,select,a{color:inherit;font:inherit;font-size:14px;cursor:pointer;border:1px solid #30465a;border-radius:6px;background:#162c3e;padding:8px 14px;text-decoration:none}
button:hover,a:hover{background:#275267}button[aria-current="true"]{background:#96ece1;color:#102636;border-color:transparent}
aside button{text-align:left;display:flex;gap:14px;white-space:nowrap;align-items:center}aside span{font-variant-numeric:tabular-nums;opacity:.68;font-size:13px}
video{width:100%;display:block;background:#050e16;height:min(59vh,49vw);object-fit:contain;border-radius:6px}
footer{margin-top:12px}footer a{margin-left:auto}label{display:flex;align-items:center;gap:7px;font-size:14px}input{accent-color:#96ece1}
@media(max-width:860px){section{display:block}aside{margin-top:18px;max-height:38vh}main{padding:12px}button,select,a{padding:7px 10px}video{height:48vh}}
</style><main><header><h1>Passenger animation review</h1><span>Metro &nbsp; / &nbsp; ${clips.length} clips · 4 models · 24 fps</span></header>
<section><article>
<nav id="models" aria-label="Model"></nav><video controls playsinline preload="auto" poster="cover.jpg"></video>
<footer><button id="prev">Previous</button><button id="next">Next</button>
<label><input type="checkbox" id="loop" checked>Loop</label>
<select id="speed" aria-label="Playback speed"><option value=".25">0.25×</option><option value=".5">0.5×</option><option value="1" selected>1×</option></select>
${station}<a id="open">Open MP4 ↗</a></footer>
<p><small>Choose a clip to loop it. Switch models to compare the same instant. The full reel includes chapter markers.</small></p>
</article><aside aria-label="Animations"></aside></section></main>
<script>
const clips=${JSON.stringify(list)},tracks=${JSON.stringify(tracks)}
const $=s=>document.querySelector(s),video=$('video'),loop=$('#loop'),speed=$('#speed')
let actor=0,index=-1
function button(selector,caption,run){
  const b=document.createElement('button')
  b.innerHTML=caption;b.onclick=run;$(selector).append(b);return b
}
const people=tracks.map((name,id)=>button('#models',id===0?'Compare all':name,()=>show(index,id,true)))
const rows=[button('aside','Full reel',()=>show(-1,actor)),...clips.map((c,i)=>button('aside','<span>'+c.number+'</span>'+c.name.replace('_',' / '),()=>show(i,actor)))]
function show(i,id,keep=false,initial=false){
  const instant=keep?video.currentTime:0, play=!initial&&(!keep||!video.paused)
  index=i;actor=id
  const file=tracks[id]+(i<0?'.mp4':'/'+clips[i].file)
  if(!initial)video.removeAttribute('poster')
  $('#open').href=file; video.src=file
  video.onloadedmetadata=()=>{video.currentTime=instant;video.playbackRate=+speed.value;if(play)video.play().catch(()=>{})}
  people.forEach((b,k)=>b.setAttribute('aria-current',k===id))
  rows.forEach((b,k)=>b.setAttribute('aria-current',k===i+1))
  if(!initial)rows[i+1].scrollIntoView({block:'nearest'})
}
$('#prev').onclick=()=>show(index<0?clips.length-1:index-1,actor)
$('#next').onclick=()=>show((index+1)%clips.length,actor)
loop.onchange=()=>video.loop=loop.checked
speed.onchange=()=>video.playbackRate=+speed.value
video.onended=()=>{if(!loop.checked&&index>=0&&index<clips.length-1)show(index+1,actor)}
video.loop=true;show(-1,0,false,true)
</script></html>`)
