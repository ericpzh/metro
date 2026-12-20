// Numbered comparisons from the skinned Unity models, in the Editor menu order.
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const input = resolve(root, 'unity/Library/AnimePassengers/cuts')
const output = resolve(root, '.preview/unity/anime-passengers/cuts')
mkdirSync(output, { recursive: true })
const names = readFileSync(resolve(input, 'names.txt'), 'utf8').trim().split(/\r?\n/)
const actors = ['Lin', 'Jun', 'Haru', 'Yui']
const views = ['front', 'angle', 'side', 'back']
const w = 480, h = 440, label = 66
for (const view of views) {
  const sheets = actors.map(() => createCanvas(5*w, 2*(h+label)))
  for (let id = 0; id < 10; id++) {
    const image = await loadImage(resolve(input, id + '-' + view + '.png'))
    for (let i = 0; i < 4; i++) {
      const ctx = sheets[i].getContext('2d')
      const x = id % 5*w, y = Math.floor(id/5)*(h+label)
      const title = names[id + (i === 1 || i === 2 ? 10 : 0)]
      ctx.drawImage(image, i*960+60, 75, 840, 770, x, y, w, h)
      ctx.fillStyle = '#f6f6f3'
      ctx.fillRect(x, y+h, w, label)
      ctx.fillStyle = '#162339'
      ctx.font = 'bold 27px Segoe UI'
      ctx.fillText(title.slice(0,3), x+22, y+h+42)
      ctx.font = '26px Segoe UI'
      ctx.fillText(title.slice(5), x+94, y+h+42)
    }
  }
  for (const [i, sheet] of sheets.entries())
    writeFileSync(resolve(output, actors[i] + '-' + view + '.png'), sheet.toBuffer('image/png'))
  if (view === 'front') {
    const grid = createCanvas(1800, 3*(h+label))
    const ctx = grid.getContext('2d')
    for (let i = 0; i < 2; i++)
      ctx.drawImage(sheets[i], 0, i*grid.height/2, grid.width, grid.height/2)
    writeFileSync(resolve(output, 'overview.png'), grid.toBuffer('image/png'))
  }
}

if (process.argv.includes('--movie')) {
  const args = Array.from({ length:10 }, (_, id) =>
    ['-framerate', '25', '-i', resolve(input, id + '-%03d.png')]).flat()
  for (const [i, actor] of actors.entries()) {
    const still = await loadImage(resolve(output, actor + '-front.png'))
    const labels = createCanvas(1920, 108)
    for (let row = 0; row < 2; row++)
      labels.getContext('2d').drawImage(still, 0, row*(h+label)+h, w*5, label, 0, row*54, 1920, 54)
    const png = resolve(input, actor + '-names.png')
    writeFileSync(png, labels.toBuffer('image/png'))
    const filters = Array.from({ length:10 }, (_, id) =>
      '['+id+':v]crop=560:514:'+(i*640+40)+':50,scale=384:352[v'+id+']')
    filters.push('[10:v]split[t][b]', '[t]crop=1920:54:0:0[a]', '[b]crop=1920:54:0:54[z]',
      '[v0][v1][v2][v3][v4]hstack=5[top]', '[v5][v6][v7][v8][v9]hstack=5[bottom]',
      '[top][a][bottom][z]vstack=4,format=yuv420p')
    execFileSync('ffmpeg', ['-v', 'error', '-y', ...args, '-i', png, '-filter_complex', filters.join(';'),
      '-c:v', 'libx264', '-crf', '15', '-preset', 'fast', '-movflags', '+faststart', resolve(output, actor + '.mp4')])
  }
}

// Keep the review local and usable from file URLs.
const options = views.concat(process.argv.includes('--movie') ? ['motion'] : [])
writeFileSync(resolve(output, 'index.html'), `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Metro · Black hair study</title>
<style>
body{background:#101822;color:#edf4fa;font:16px system-ui;margin:0 auto;width:min(96%,1880px)}
header,nav{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
header{margin:20px 0;justify-content:space-between}
h1{font:600 23px system-ui;margin:0}
button{font:inherit;background:transparent;color:#b8c6d5;border:0;padding:8px 12px;cursor:pointer;border-radius:6px;text-transform:capitalize}
[aria-pressed=true]{background:#d1f6f6;color:#101822}button:hover{outline:1px solid #d1f6f6}
img,video{display:block;max-width:100%;max-height:calc(100vh - 130px);margin:auto}
footer{margin:14px 0;color:#b8c6d5}a{color:#d1f6f6}
</style></head>
<body><header><h1>Black hair · 20 cuts</h1>
<nav aria-label="Model">${actors.map(a=>'<button>'+a+'</button>').join('')}</nav>
<nav aria-label="View">${options.map(a=>'<button>'+a+'</button>').join('')}</nav></header>
<main></main><footer><a href="overview.png">All 20 styles</a>　·　Unity passenger study　·　F01–10 on Lin and Yui　/　M01–10 on Jun and Haru</footer>
<script>
const groups = [...document.querySelectorAll('nav')]
const labels = ['Lin','front']
function show() {
  groups.forEach((group,i)=>[...group.children].forEach(button=>{
    button.setAttribute('aria-pressed',button.textContent===labels[i])
    button.onclick=()=>{ labels[i]=button.textContent; show() }
  }))
  const movie = labels[1]==='motion'
  const media = document.createElement(movie?'video':'img')
  media.src=labels[0]+(movie?'.mp4':'-'+labels[1]+'.png')
  media.alt=labels.join(' ')
  media.muted=media.autoplay=media.controls=media.loop=true
  document.querySelector('main').replaceChildren(media)
}
show()
</script></body></html>`)
