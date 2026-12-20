// Build the offline clothing review from fresh Unity Editor captures.
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { OUTFITS } from '../../model/src/soft-human/wardrobe.js'
import { SOFT_MODEL_LIBRARY } from '../../model/src/soft-human/catalog.js'

const root = resolve(import.meta.dirname, '../..')
const source = resolve(root, 'unity/Library/AnimePassengers/clothing')
const out = resolve(root, '.preview/unity/anime-passengers/clothing')
const views = ['front','rear','sit']
const models = ['Lin','Jun','Haru','Yui']
const outfits = OUTFITS.filter(o => !o.baseOnly)
const rows = readFileSync(resolve(source,'clothing.tsv'),'utf8').trim().split(/\r?\n/).map(line => {
  const [name,recipe,cut] = line.split('\t')
  const {outfit,character,bagStyle} = SOFT_MODEL_LIBRARY.find(r => r.id===recipe)
  const label = outfits.find(o => o.id===outfit).label.split(' / ')[0]
  const hair = (character==='male'?'M':'F')+cut
  return { name, recipe, outfit, hair, label, bag:bagStyle.replaceAll('-',' '), id:name+'-'+outfit }
})
for (const name of models) {
  const sex = ['Jun','Haru'].includes(name)?'male':'female'
  const expected = new Set(SOFT_MODEL_LIBRARY.filter(r=>r.character===sex).map(r=>r.outfit))
  const entries = rows.filter(r=>r.name===name)
  if (entries.length!==expected.size || entries.some(r=>!expected.delete(r.outfit)))
    throw Error('Missing or duplicate outfits for '+name)
}
mkdirSync(resolve(out,'renders'),{recursive:true})
for(const row of rows) for(const view of views) {
  const file = row.id+'-'+view+'.png'
  copyFileSync(resolve(source,file),resolve(out,'renders',file))
}

// Give each distinct outfit a single place on the printed sheet.
const featured = outfits.map(({id},i)=>{
  const fits=rows.filter(r=>r.outfit===id)
  return fits[i%fits.length]
})
const w=334, h=554, line=79, pad=16
const sheet=createCanvas(w*5+pad*6,126+(h+line+pad)*5)
const ctx=sheet.getContext('2d')
ctx.fillStyle='#f4f3ed'
ctx.fillRect(0,0,sheet.width,sheet.height)
ctx.fillStyle='#172938'
ctx.font='bold 52px Segoe UI'
ctx.fillText('Passenger wardrobe',28,82)
ctx.textAlign='right'
ctx.font='bold 21px Segoe UI'
ctx.fillText('STATION DESIGNER    /    25 OUTFITS     ·     4 MODELS',sheet.width-28,76)
ctx.textAlign='left'
for(const [i,r] of featured.entries()) {
  const x=pad+i%5*(w+pad), y=126+Math.floor(i/5)*(h+line+pad)
  const image=await loadImage(resolve(out,'renders',r.id+'-front.png'))
  ctx.drawImage(image,x,y,w,h)
  ctx.fillStyle='#172938'
  ctx.font='bold 22px Segoe UI'
  ctx.fillText(r.label,x+6,y+h+31,w-9)
  ctx.fillStyle='#526777'
  ctx.font='19px Segoe UI'
  ctx.fillText([r.name,r.hair,r.bag==='none'?'no bag':r.bag].join('   ·   '),x+6,y+h+58)
}
writeFileSync(resolve(out,'overview.png'),sheet.toBuffer('image/png'))
const movie=process.argv.includes('--movie')
if(movie) execFileSync('ffmpeg',['-v','error','-y','-framerate','25','-i',resolve(source,'turn%03d.png'),
  '-frames:v','112','-c:v','libx264','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',resolve(out,'lineup.mp4')])

writeFileSync(resolve(out,'index.html'),`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Passenger wardrobe · Station Designer</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;max-width:1700px;background:#f4f3ed;color:#172938;font:16px 'Segoe UI',sans-serif}
header,nav,main{padding:18px 3vw}header{display:flex;gap:12px;flex-wrap:wrap;align-items:baseline;padding-bottom:0}
h1{letter-spacing:-1.4px;margin:4px 0;font-size:clamp(29px,4vw,50px)}span,p{color:#496576}
nav,div{display:flex;gap:6px;flex-wrap:wrap}nav{position:sticky;top:0;background:#f4f3ed;justify-content:space-between;border-bottom:1px solid #cad0cc}
button{font:inherit;cursor:pointer;border:1px solid #c0c9c8;border-radius:7px;color:inherit;background:transparent;padding:7px 13px}
button[aria-pressed=true]{background:#173a4a;color:white}button:hover{border-color:#285d71}
main{display:grid;grid-template-columns:repeat(5,1fr);gap:26px 15px}
figure{margin:0;min-width:0}figure button{padding:0;border:0;display:block;width:100%}img{width:100%;display:block;border-radius:8px;aspect-ratio:624/1016}
b,small{display:block;margin:6px 0}small{color:#496576;text-transform:capitalize}
dialog{width:min(96vw,1500px);border:none;border-radius:12px;padding:16px;background:#f4f3ed;color:inherit}
dialog::backdrop{background:#102130cc}dialog div{display:grid;grid-template-columns:repeat(3,1fr)}dialog img{max-height:78vh;object-fit:contain}
dialog button{float:right}dialog p{margin:8px 0 17px}
@media(max-width:1050px){main{grid-template-columns:repeat(3,1fr)}}@media(max-width:660px){main{grid-template-columns:repeat(2,1fr)}dialog div{grid-template-columns:1fr}button{font-size:14px;padding:6px 8px}nav{padding-block:8px}}
</style>
<header><h1>Passenger wardrobe</h1><span>25 outfits · 80 fittings · 4 models</span>
${movie?'<a href="lineup.mp4">Watch the lineup</a>':''}</header>
<nav><div id="models"></div><div id="views"></div></nav>
<main></main>
<dialog><button onclick="this.parentElement.close()">Close</button><b></b><p></p><div></div></dialog>
<script>
const rows=${JSON.stringify(rows)}, featured=${JSON.stringify(featured.map(r=>r.id))}, views=${JSON.stringify(views)}
let model=0, view=0
const dialog=document.querySelector('dialog')
function picture(r,v){
  const img=new Image()
  img.src='renders/'+r.id+'-'+views[v]+'.png'
  img.alt=r.name+' · '+r.label+' · '+views[v]
  return img
}
function controls(id,labels,active,change){
  document.getElementById(id).replaceChildren(...labels.map((label,i)=>{
    const b=document.createElement('button')
    b.textContent=label
    b.setAttribute('aria-pressed',i===active)
    b.onclick=()=>{change(i);render();window.scrollTo(0,0)}
    return b
  }))
}
function render(){
  const names=['Collection','Lin','Jun','Haru','Yui']
  controls('models',names,model,i=>model=i)
  controls('views',['Walk','Back','Seated'],view,i=>view=i)
  const list=model?rows.filter(r=>r.name===names[model]):featured.map(id=>rows.find(r=>r.id===id))
  document.querySelector('main').replaceChildren(...list.map(r=>{
    const figure=document.createElement('figure'),button=document.createElement('button')
    const title=document.createElement('b'),meta=document.createElement('small')
    title.textContent=r.label
    meta.textContent=r.name+' · '+r.hair+' · '+(r.bag==='none'?'No bag':r.bag)
    button.append(picture(r,view))
    button.onclick=()=>{
      dialog.querySelector('b').textContent=r.label+' · '+r.name+' · '+r.hair
      dialog.querySelector('p').textContent=r.recipe
      dialog.querySelector('div').replaceChildren(...views.map((_,i)=>picture(r,i)))
      dialog.showModal()
    }
    figure.append(button,title,meta)
    return figure
  }))
}
render()
</script></html>`)
console.log(out)
