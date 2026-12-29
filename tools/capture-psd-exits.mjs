import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createServer } from '../game/node_modules/vite/dist/node/index.js'
import sharp from 'sharp'
import { serveDir, withPage, waitFor } from './browser-harness.mjs'

const out = resolve('.preview/perf/psd-exits')
mkdirSync(out, { recursive: true })
const baseline = '6da7f133'
const original = path => execFileSync('git', ['show', baseline + ':' + path])
const frames = ['full-closed', 'full-opening', 'full-open', 'half-closed', 'half-opening', 'half-open', 'exit', 'exit-uncovered-3', 'city-exit-shenzhen']
const results = {}
for (const version of ['before', 'after']) {
  // Substitute only the edited geometry producers. Both runs share the same Studio fixture.
  const server = await createServer({
    configFile: false, root: process.cwd(), publicDir: 'game/public', logLevel: 'error',
    resolve: { alias: { 'three/addons': resolve('game/node_modules/three/examples/jsm').replaceAll('\\', '/'), three: resolve('game/node_modules/three').replaceAll('\\', '/') } },
    server: { host: '127.0.0.1', port: 5387, hmr: false, watch: null },
    plugins: [{
      name: 'comparison', enforce: 'pre',
      load(id) {
        if (version !== 'before') return
        const path = id.match(/game\/src\/render\/models\/pieces\/(PsdHousing|PsdModel|PsdMechanics|HalfPsdWarningLight)\.ts$/)
        if (path) return original(path[0]).toString()
      },
      configureServer(vite) {
        vite.middlewares.use((req, res, next) => {
          if (req.url === '/') {
            res.setHeader('Content-Type', 'text/html')
            return res.end('<meta charset="utf-8"><script type="module">import("/tools/psd-exit-scene.js").catch(e=>window.failure=String(e))</script>')
          }
          if (version === 'before' && /^\/exits\/high\/[a-z0-9-]+\.glb$/.test(req.url)) {
            res.setHeader('Content-Type', 'model/gltf-binary')
            return res.end(original('game/public' + req.url))
          }
          next()
        })
      }
    }]
  })
  await server.listen()
  let page
  try {
    page = await withPage({ url: server.resolvedUrls.local[0], profile: resolve(out, 'chrome-' + process.pid + version), debugPort: 9437 })
    await waitFor(page.evaluate, '!!window.capture || !!window.failure', { tries: 60 })
    const error = await page.evaluate('window.failure')
    if (error) throw Error(error)
    for (const name of frames) {
      const { image, triangles } = await page.evaluate('capture(' + JSON.stringify(name) + ')')
      writeFileSync(resolve(out, name + '-' + version + '.png'), Buffer.from(image.split(',')[1], 'base64'))
      ;(results[name] ??= {})[version] = triangles
      console.log(version, name, triangles)
    }
  } finally {
    await page?.close()
    await server.close()
  }
}
const labels = ['Closed  /  Platform side', '50% open  /  Track side', 'Fully open  /  Platform side',
  'Guangzhou  /  Covered, two bays', 'Guangzhou  /  Uncovered, three bays', 'Shenzhen  /  Covered, two bays']
const sheets = ['Full-height screen doors', 'Half-height screen doors', 'Ground exits']
const fmt = n => n.toLocaleString('en-US')
const cards = []
for (const [i, name] of frames.entries()) {
  const pair = ['before', 'after'].map(v => readFileSync(resolve(out, name + '-' + v + '.png')))
  const [a,b] = await Promise.all(pair.map(bytes => sharp(bytes).removeAlpha().raw().toBuffer()))
  let changed = 0, over10 = 0
  for (let j = 0; j < a.length; j += 3) {
    const delta = Math.max(Math.abs(a[j]-b[j]), Math.abs(a[j+1]-b[j+1]), Math.abs(a[j+2]-b[j+2]))
    if (delta) changed++
    if (delta > 10) over10++
  }
  const {before,after} = results[name]
  if (after >= before) throw Error('Expected a reduction for ' + name)
  Object.assign(results[name], {changed, over10})
  const title = labels[i < 6 ? i % 3 : i - 3]
  cards.push(`<article><h2>${title}<span>−${fmt(before-after)} triangles &nbsp; · &nbsp; ${((1-after/before)*100).toFixed(1)}% reduction</span></h2>
    <div class="pair">${pair.map((bytes,k) => `<button aria-label="Inspect ${title}"><img src="data:image/png;base64,${bytes.toString('base64')}"><b>${k?'AFTER':'BEFORE'} &nbsp; ${fmt(k?after:before)}</b></button>`).join('')}</div>
    <small>${fmt(changed)} of 1,296,000 pixels differ &nbsp; · &nbsp; ${fmt(over10)} differ by more than 10 levels in any RGB channel</small></article>`)
}
writeFileSync(resolve(out, 'counts.json'), JSON.stringify(results, null, 2))
const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Station Designer | Geometry comparison</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#eef2f5;font:16px "Segoe UI",sans-serif;color:#152a40}
section{margin:auto auto 28px;max-width:1440px;padding:32px 40px;background:white}
header{display:flex;align-items:center;justify-content:space-between;color:#136359;letter-spacing:2px;font-weight:700;font-size:14px}
h1{font-size:36px;letter-spacing:-1px;margin:8px 0 4px}p,small{color:#516477;margin:0}small{display:block;font-size:14px;padding:6px 0 14px}
h2{font-size:19px;display:flex;justify-content:space-between;margin:13px 0 9px;align-items:center}span{font-size:16px;color:#097264}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}button{cursor:zoom-in;padding:0;border:0;position:relative;background:#13293f;color:white}
img{width:100%;display:block}b{position:absolute;top:12px;left:12px;background:#13293f;color:white;font:600 15px "Segoe UI";padding:6px 12px;border-radius:4px}
button+button b{background:#075e56}article+article{border-top:1px solid #dae2e9}
dialog{max-width:96vw;width:1440px;border:none;padding:0;background:#13293f;color:white}dialog::backdrop{background:#091723df}
nav{display:flex;gap:16px;align-items:center;padding:12px 16px}input{flex:1}nav button{cursor:pointer;font-size:18px}
#compare{position:relative}#compare img+img{position:absolute;inset:0;clip-path:inset(0 0 0 50%)}
#line{position:absolute;inset:0 auto 0 50%;width:2px;background:white}
@media(max-width:760px){section{padding:16px}.pair{grid-template-columns:1fr}h2{align-items:start;flex-direction:column}h1{font-size:26px}}
</style>
${sheets.map((title,i)=>`<section><header>STATION DESIGNER &nbsp; / &nbsp; MODEL REVIEW <div>HIGH &nbsp; · &nbsp; 0${i+1} / 03</div></header>
<h1>${title}</h1><p>${i<2?'Guangzhou · Type A · Triangle counts cover the entire three-car run.':'Web models · Triangle counts cover each exit shell.'} &nbsp; Select an image to slide between versions.</p>
${cards.slice(i*3,i*3+3).join('')}</section>`).join('')}
<dialog><div id="compare"><img><img><div id="line"></div></div><nav>Before<input aria-label="Compare" type="range" min="0" max="100" value="50">After<button onclick="this.closest('dialog').close()">Close ×</button></nav></dialog>
<script>
const dialog=document.querySelector('dialog'),slider=dialog.querySelector('input')
slider.oninput=()=>{dialog.querySelector('img+img').style.clipPath='inset(0 0 0 '+slider.value+'%)';document.querySelector('#line').style.left=slider.value+'%'}
document.querySelectorAll('.pair').forEach(pair=>pair.onclick=()=>{
  pair.querySelectorAll('img').forEach((img,i)=>dialog.querySelectorAll('img')[i].src=img.src)
  slider.value=50;slider.oninput();dialog.showModal();slider.focus()
})
</script>`
writeFileSync(resolve(out, 'index.html'), html)
const server = await serveDir(out, 0)
let page
try {
  page = await withPage({url:'http://127.0.0.1:' + server.address().port, profile:resolve(out,'proof-'+process.pid), debugPort:9437})
  await page.send('Emulation.setDeviceMetricsOverride', {width:1440,height:1800,deviceScaleFactor:1,mobile:false})
  await waitFor(page.evaluate, "document.readyState === 'complete' && document.querySelectorAll('article img').length === 18")
  const clips = await page.evaluate(`(async()=>{
    await Promise.all([...document.querySelectorAll('article img')].map(img=>img.decode()))
    document.querySelector('.pair button').click()
    const dialog = document.querySelector('dialog')
    if (!dialog.open || !dialog.querySelector('img').src) throw Error('Comparison slider failed')
    dialog.close()
    document.querySelectorAll('section p').forEach(p=>p.textContent=p.textContent.split('Select an image')[0]+'   Baseline ${baseline} · Matched cameras')
    return [...document.querySelectorAll('section')].map(s=>({x:0,y:s.offsetTop,width:s.offsetWidth,height:s.offsetHeight,scale:1}))
  })()`)
  for (const [i,clip] of clips.entries()) {
    if (clip.height < 1500) throw Error('Incomplete comparison sheet')
    const {data} = await page.send('Page.captureScreenshot',{clip,captureBeyondViewport:true})
    writeFileSync(resolve(out,['full','half','exits'][i]+'.png'), Buffer.from(data,'base64'))
  }
} finally {
  await page?.close()
  server.close()
}
