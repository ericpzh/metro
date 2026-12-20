// Contact sheets of the actual Unity poses. Keep the local catalogue renders private.
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'

const repo = resolve(import.meta.dirname, '../..')
const src = resolve(repo, 'unity/Library/AnimePassengers')
const out = resolve(repo, '.preview/unity/anime-passengers/streetwear')
mkdirSync(out, { recursive: true })
const titles = ['Trench & jeans', 'Business suit', 'Field parka', 'Cardigan & pleats', 'Denim & hood',
  'Puffer vest', 'Raincoat & wellies', 'Breton stripes', 'Hoodie & cargos', 'Quilted bomber']
const models = ['Lin', 'Jun', 'Jun', 'Lin', 'Jun', 'Lin', 'Yui', 'Haru', 'Yui', 'Haru']
const width = 490, height = 800, line = 76
for (const pose of ['walk', 'side', 'back', 'sit']) {
  const sheet = createCanvas(5 * width, 2 * (height + line))
  const ctx = sheet.getContext('2d')
  ctx.fillStyle = '#f8f6f2'
  ctx.fillRect(0, 0, sheet.width, sheet.height)
  for (let i = 0; i < titles.length; i++) {
    const id = String(i + 1).padStart(2, '0')
    const x = i % 5 * width, y = Math.floor(i / 5) * (height + line)
    const image = await loadImage(resolve(src, `look-${id}-${pose}.png`))
    ctx.drawImage(image, x, y, width, height)
    ctx.fillStyle = '#161e31'
    ctx.font = 'bold 29px Segoe UI'
    ctx.fillText(id, x + 24, y + height + 48)
    ctx.font = '25px Segoe UI'
    ctx.fillText(titles[i], x + 86, y + height + 47)
    ctx.textAlign = 'right'
    ctx.fillStyle = '#536379'
    ctx.fillText(models[i], x + width - 26, y + height + 47)
    ctx.textAlign = 'left'
  }
  writeFileSync(resolve(out, pose + '.png'), sheet.toBuffer('image/png'))
}


if (process.argv.includes('--movie')) {
  // Copy the caption bands so numbering stays identical in stills and motion.
  const sheet = await loadImage(resolve(out, 'walk.png'))
  const caption = createCanvas(1920, 60)
  const ctx = caption.getContext('2d')
  const inputs = titles.flatMap((_, index) => [
    '-framerate', '25', '-i', resolve(src, `look-${String(index + 1).padStart(2, '0')}-cycle%02d.png`)
  ])
  for (let row = 0; row < 2; row++) {
    const file = resolve(src, `looks-caption${row}.png`)
    ctx.drawImage(sheet, 0, row * (height + line) + height, sheet.width, line, 0, 0, 1920, 60)
    writeFileSync(file, caption.toBuffer('image/png'))
    inputs.push('-i', file)
  }
  const filters = [
    '[0:v][1:v][2:v][3:v][4:v]hstack=inputs=5[a]',
    '[5:v][6:v][7:v][8:v][9:v]hstack=inputs=5[b]',
    '[a][10:v][b][11:v]vstack=inputs=4,loop=loop=2:size=56:start=0,setpts=N/(25*TB),format=yuv420p'
  ]
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', filters.join(';'),
    '-frames:v', '168', '-c:v', 'libx264', '-crf', '15', '-movflags', '+faststart',
    resolve(out, 'Walk.mp4')], { stdio: 'inherit' })
}

const entries = [['walk', 'Front'], ['side', 'Profile'], ['back', 'Back'], ['sit', 'Seated']]
if (process.argv.includes('--movie')) entries.unshift(['Walk', 'Motion'])
if (process.argv.includes('--seating')) {
  const samples = ['01', '03', '04', '07']
  const labels = createCanvas(1536, 60)
  const ctx = labels.getContext('2d')
  ctx.fillStyle = '#f8f6f2'
  ctx.fillRect(0, 0, 1536, 60)
  ctx.fillStyle = '#161e31'
  ctx.font = '22px Segoe UI'
  ctx.textAlign = 'center'
  samples.forEach((id, i) => ctx.fillText(id + '   ' + titles[Number(id) - 1], 192 + 384 * i, 37))
  const caption = resolve(src, 'sit-caption.png')
  writeFileSync(caption, labels.toBuffer('image/png'))
  const inputs = samples.flatMap(id => [
    '-framerate', '24', '-i', resolve(src, `look-${id}-seat%03d.png`)
  ])
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-framerate', '24', '-i', caption,
    '-filter_complex', '[0:v][1:v][2:v][3:v]hstack=inputs=4[row];[row][4:v]vstack=inputs=2,format=yuv420p',
    '-frames:v', '144', '-r', '24', '-c:v', 'libx264', '-crf', '14', '-movflags', '+faststart',
    resolve(out, 'Sit.mp4')], { stdio: 'inherit' })
  entries.push(['Sit', 'Sit & rise'])
}
if (process.argv.includes('--faces')) {
  const faces = createCanvas(2160, 2160)
  const ctx = faces.getContext('2d')
  for (const [i, view] of ['front', 'angle', 'side'].entries()) {
    const image = await loadImage(resolve(src, 'hair-' + view + '.png'))
    ctx.drawImage(image, 0, i * 720, 2160, 720)
  }
  writeFileSync(resolve(out, 'faces.png'), faces.toBuffer('image/png'))
  entries.push(['faces', 'Faces'])
}
// Optionally compare the preceding Unity captures at the same scale.
if (process.argv.includes('--compare')) {
  const sheet = createCanvas(1920, 1728)
  const ctx = sheet.getContext('2d')
  ctx.fillStyle = '#f8f6f2'
  ctx.fillRect(0, 0, sheet.width, sheet.height)
  for (const [row, label] of ['Previous', 'Revised'].entries()) {
    const dir = row ? out : resolve(out, 'before')
    const sit = await loadImage(resolve(dir, 'sit.png'))
    const back = await loadImage(resolve(dir, 'back.png'))
    const head = await loadImage(resolve(row ? src : dir, 'hair-side.png'))
    const y = row * 864
    ctx.fillStyle = '#161e31'
    ctx.font = 'bold 26px Segoe UI'
    ctx.fillText(label, 16, y + 38)
    ctx.font = '23px Segoe UI'
    ctx.fillText('01   Trench', 248, y + 38)
    ctx.fillText('03   Field parka', 664, y + 38)
    ctx.fillText('04   Cardigan & pleats', 1110, y + 38)
    ctx.fillText('07   Raincoat', 1630, y + 38)
    for (const [col, index] of [0, 2, 3, 6].entries()) {
      const x = (index % 5) * width
      const top = Math.floor(index / 5) * (height + line)
      ctx.drawImage(sit, x + 5, top + [310, 292, 310, 202][col], 480, 360, col * 480, y + 54, 480, 360)
      ctx.drawImage(back, x + 5, top + [244, 460, 234, 218][col], 480, 250, col * 480, y + 418, 480, 250)
      ctx.drawImage(head, col * 720 + 56, 85, 608, 550, col * 480 + 135, y + 672, 210, 190)
      ctx.fillText(['Lin', 'Jun', 'Haru', 'Yui'][col], col * 480 + 42, y + 772)
    }
  }
  writeFileSync(resolve(out, 'compare.png'), sheet.toBuffer('image/png'))
  entries.push(['compare', 'Before & after'])
}
const files = readdirSync(out).filter(name => name.endsWith('.glb')).sort((a, b) => a.slice(-6).localeCompare(b.slice(-6)))
writeFileSync(resolve(out, 'index.html'), `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Metro · Commuter wardrobe</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;padding:1.1rem 1.5rem;max-width:1800px;color:#172333;background:#f8f6f2;font:16px system-ui}
header,nav,footer{display:flex;align-items:center;gap:.6rem;flex-wrap:wrap}header,footer{justify-content:space-between}
h1{font-size:1.25rem;font-weight:600;letter-spacing:-.03em;margin:0}a,button{font:inherit;color:inherit;cursor:pointer;background:none;border:none;padding:.45rem .85rem;border-radius:6px}
button[aria-pressed=true]{background:#193f58;color:white}a:hover,button:hover:not([aria-pressed=true]){background:#e1e5e6}
main{margin:1rem 0}video,img{display:block;width:100%;height:auto;max-height:calc(100vh - 11rem);object-fit:contain}
img{cursor:zoom-in}img.large{max-height:none;cursor:zoom-out}details{border-top:1px solid #d7d6d3;padding:.75rem 0}
summary{cursor:pointer}aside{display:grid;grid-template-columns:repeat(auto-fit,minmax(245px,1fr));gap:.3rem;padding:.5rem 0}
footer{font-size:.84rem;color:#536379}@media(max-width:720px){body{padding:1rem}button{padding:.4rem}nav{gap:.2rem}}
</style>
<header><h1>Commuter wardrobe</h1><nav>${entries.map(([key, title]) => `<button data-view="${key}">${title}</button>`).join('')}</nav></header>
<main></main>
${files.length === 10 ? `<details><summary>Animated models · GLB</summary><aside>${files.map((file, i) =>
  `<a download href="${file}">${file.slice(-6,-4)} &nbsp; ${models[i]} · ${titles[i]}</a>`).join('')}</aside></details>` : ''}
<footer><span>Metro &nbsp; / &nbsp; Unity passenger study</span><span>Internal review only</span></footer>
<script>
const controls = [...document.querySelectorAll('button')]
const stage = document.querySelector('main')
function select(el) {
  for (const button of controls) button.setAttribute('aria-pressed', button === el)
  const view = el.dataset.view
  if (view === 'Walk' || view === 'Sit') {
    const video = document.createElement('video')
    video.muted = video.autoplay = video.loop = video.playsInline = video.controls = true
    video.src = view + '.mp4'
    stage.replaceChildren(video)
  }
  else {
    const image = new Image()
    image.alt = ({ faces: 'Front, angled and profile views of all four heads',
      compare: 'Cloth and profile changes in the Unity captures' })[view] || el.textContent + ' view of the ten passenger outfits'
    image.src = view + '.png'
    image.onclick = () => image.classList.toggle('large')
    stage.replaceChildren(image)
  }
}
for (const el of controls) el.onclick = () => select(el)
select(controls[0])
</script></html>`)
