// Compose the local Unity staff contact sheets and a standalone, offline review.
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const source = resolve(root, 'unity/Library/AnimePassengers/staff')
const out = resolve(root, '.preview/unity/anime-passengers/staff')
const rows = readFileSync(resolve(source, 'staff.tsv'), 'utf8').trim().split(/\r?\n/).map(line => {
  const [city, role, name] = line.split('\t')
  return { city, role, name, id: city + '-' + role }
})
const cities = [...new Set(rows.map(row => row.city))]
const roles = [...new Set(rows.map(row => row.role))]
const views = { front: 'Walk', rear: 'Back', sit: 'Seated' }
const cityName = name => name === 'xian' ? 'Xi’an' : name[0].toUpperCase() + name.slice(1)
if (cities.length !== 12 || roles.length !== 7 || rows.length !== 84 || new Set(rows.map(r => r.id)).size !== 84)
  throw Error('Run AnimePassengerTests.StaffUniforms with the StaffCatalogue marker first.')
mkdirSync(resolve(out, 'renders'), { recursive: true })
for (const row of rows) {
  for (const view of Object.keys(views)) {
    const file = row.id + '-' + view + '.png'
    copyFileSync(resolve(source, file), resolve(out, 'renders', file))
  }
}

async function lineup(name, title, list) {
  const w = 330, h = 672
  const sheet = createCanvas(w * list.length, 108 + h + 104)
  const ctx = sheet.getContext('2d')
  ctx.fillStyle = '#f8f7f2'
  ctx.fillRect(0, 0, sheet.width, sheet.height)
  ctx.fillStyle = '#172838'
  ctx.font = 'bold 48px Segoe UI'
  ctx.fillText(title, 25, 68)
  ctx.font = 'bold 22px Segoe UI'
  ctx.textAlign = 'right'
  ctx.fillText('STATION DESIGNER    /    STAFF UNIFORMS', sheet.width - 25, 64)
  ctx.textAlign = 'left'
  for (const [i, row] of list.entries()) {
    const image = await loadImage(resolve(source, row.id + '-front.png'))
    const x = i * w
    const crop = image.height * w / h
    ctx.drawImage(image, (image.width - crop) / 2, 0, crop, image.height, x, 108, w, h)
    ctx.fillStyle = '#172838'
    ctx.font = 'bold 30px Segoe UI'
    ctx.fillText(row.role, x + 24, 108 + h + 44)
    ctx.fillStyle = '#4e6275'
    ctx.font = '24px Segoe UI'
    ctx.fillText(name === 'overview' ? cityName(row.city) : row.name, x + 24, 108 + h + 79)
  }
  writeFileSync(resolve(out, name + '.png'), sheet.toBuffer('image/png'))
}
for (const city of cities) await lineup(city, cityName(city), rows.filter(row => row.city === city))
const picks = readFileSync(resolve(source, 'crew.txt'), 'utf8').trim().split(/\r?\n/)
const crew = roles.map((role, i) => rows.find(r => r.city === picks[i] && r.role === role))
await lineup('overview', 'Station crew', crew)
const movie = process.argv.includes('--movie')
if (movie) {
  const labels = createCanvas(2240, 100)
  const overview = await loadImage(resolve(out, 'overview.png'))
  labels.getContext('2d').drawImage(overview, 0, overview.height - 104, overview.width, 104, 0, 0, 2240, 100)
  const strip = resolve(source, 'labels.png')
  writeFileSync(strip, labels.toBuffer('image/png'))
  const inputs = crew.flatMap(r => ['-framerate', '25', '-i', resolve(source, r.id + '-turn%03d.png')])
  const filters = crew.map((_, i) => '[' + i + ':v]crop=320:628:32:0[c' + i + ']')
  filters.push('[c0][c1][c2][c3][c4][c5][c6]hstack=inputs=7[crew]',
    '[crew][7:v]vstack=inputs=2,format=yuv420p')
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-loop', '1', '-framerate', '25', '-i', strip,
    '-filter_complex', filters.join(';'), '-frames:v', '112', '-c:v', 'libx264', '-crf', '15',
    '-movflags', '+faststart', resolve(out, 'crew.mp4')], { stdio: 'inherit' })
}

writeFileSync(resolve(out, 'index.html'), `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Station crew · Uniform study</title>
<style>
* {box-sizing:border-box}
body {margin:0; background:#f8f7f2; color:#172838; font:16px/1.45 "Segoe UI",sans-serif}
main {max-width:1920px; padding:0 3.25vw 40px; margin:auto}
header,nav,.bar,.inline {display:flex;align-items:center;gap:12px;flex-wrap:wrap}
header,.bar {justify-content:space-between}
header {border-bottom:1px solid #b7c4c9; padding:22px 0; margin-bottom:32px}
header strong {font-size:13px;letter-spacing:.14em}
em {display:inline-block; font-style:normal; color:white; background:#11635b; padding:4px 9px; border-radius:20px}
h1 {font-weight:600;font-size:clamp(34px,4vw,68px);letter-spacing:-.045em;line-height:1;margin:0}
button,a {font:inherit;color:inherit;cursor:pointer}
button {background:none;border:none;border-radius:6px;padding:9px 13px}
button:hover {background:#e2e7e5}
button[aria-pressed=true] {color:white;background:#193345}
nav {gap:3px;margin:23px 0 25px}
#group {border:1px solid #b7c4c9;padding:3px;border-radius:9px;gap:2px}
#poses {background:#e6ebe9;gap:2px;padding:4px;border-radius:9px}
#cards {display:grid;grid-template-columns:repeat(7,1fr);gap:8px}
#cards.roles {grid-template-columns:repeat(6,1fr)}
.card {border-radius:0;padding:0;overflow:hidden;text-align:left}
.card img {width:100%;aspect-ratio: .49;object-fit:cover;display:block;background:#c4dee6}
.card:hover img {filter:brightness(1.07)}
.card b,.card span {display:block;margin:9px 8px 0;font-size:clamp(16px,1.25vw,22px)}
.card span,small {color:#50677a;font-size:14px}
.card span {margin:2px 8px 12px}
footer {margin:24px 0;border-top:1px solid #b7c4c9;padding-top:16px}
dialog {padding:16px;background:#f8f7f2;color:inherit;max-width:96vw;max-height:96vh;border:0}
dialog::backdrop {background:#0d1728cc}
dialog section {display:flex;margin:12px 0 0}
dialog img {width:min(30vw,46vh);display:block}
video {display:block;width:100%;margin-top:16px}
summary {cursor:pointer;font-weight:600}
@media(max-width:1100px) {#cards,#cards.roles {grid-template-columns:repeat(auto-fit,minmax(185px,1fr))}}
@media(max-width:620px) {#cards,#cards.roles {grid-template-columns:repeat(2,1fr)} dialog section {display:block} dialog img {width:80vw} nav button {padding:7px}}
</style>
<main>
<header><strong><em>SD</em> &nbsp; STATION DESIGNER &nbsp; / &nbsp; UNIFORM STUDY</strong>
<div id="group" class="inline" aria-label="Group uniforms"></div></header>
<div class="bar"><h1></h1><div id="poses" class="inline" aria-label="Camera"></div></div>
<nav aria-label="Select lineup"></nav><section id="cards"></section>
<footer class="bar"><small>12 cities &nbsp; / &nbsp; 7 roles &nbsp; / &nbsp; 84 uniforms &nbsp; · &nbsp; Select a model to compare all three poses.</small>
<a id="sheet">Open lineup PNG ↗</a></footer>
${movie ? '<details><summary>Watch seven uniforms in motion</summary><video controls loop muted playsinline poster="overview.png" src="crew.mp4"></video></details>' : ''}
</main>
<dialog><div class="bar"><b></b><button id="close">Close ×</button></div><section></section></dialog>
<script>
const rows = ${JSON.stringify(rows)}, cities = ${JSON.stringify(cities)}, roles = ${JSON.stringify(roles)}
const views = ${JSON.stringify(views)}, cityName = ${cityName}
const find = s => document.querySelector(s)
const popup = find('dialog')
let group = 'city', selected = {city:cities[0],role:roles[0]}, pose = 'front'
function controls(target, entries, current, action) {
  find(target).replaceChildren(...Object.entries(entries).map(([key,label])=>{
    const b = document.createElement('button')
    b.textContent = label
    b.setAttribute('aria-pressed',key === current)
    b.onclick = ()=>{ action(key); render() }
    return b
  }))
}
const photo = (r,v) => '<img alt="'+cityName(r.city)+' '+r.role+' '+views[v]+'" src="renders/'+r.id+'-'+v+'.png">'
function render() {
  const byCity = group==='city'
  controls('#group', {city:'By city',role:'By role'},group,k=>group=k)
  controls('#poses', views,pose,k=>pose=k)
  const labels = Object.fromEntries((byCity?cities:roles).map(k=>[k,byCity?cityName(k):k]))
  controls('nav',labels,selected[group],k=>selected[group]=k)
  find('h1').textContent = labels[selected[group]]
  find('#sheet').href = (byCity?selected.city:'overview')+'.png'
  find('#sheet').textContent = byCity?'Open city lineup ↗':'Open crew overview ↗'
  find('#cards').className = byCity?'':'roles'
  find('#cards').replaceChildren(...rows.filter(r=>r[group]===selected[group]).map(r=>{
    const card = document.createElement('button')
    card.className='card'
    card.innerHTML=photo(r,pose)+'<b>'+(byCity?r.role:cityName(r.city))+'</b><span>'+r.name+'</span>'
    card.onclick=()=>{
      find('dialog b').textContent=cityName(r.city)+' / '+r.role+' — '+r.name
      find('dialog section').innerHTML=Object.keys(views).map(v=>'<a href="renders/'+r.id+'-'+v+'.png">'+photo(r,v)+'</a>').join('')
      popup.showModal()
    }
    return card
  }))
}
find('#close').onclick=()=>popup.close()
popup.onclick=e=>{if(e.target===popup) popup.close()}
render()
</script></html>`)
console.log('Wrote', rows.length, 'uniforms to', out)
