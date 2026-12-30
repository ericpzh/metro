import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { withPage } from '../browser-harness.mjs'

// Compact Studio plates leave the signs and the centre of the frame unobstructed.
const lines = [
  ['1', '#f3d03e'], ['10', '#6e90b6'], ['22', '#d14d23'], ['GF', '#bbd80a'],
]
const css = `
*{box-sizing:border-box}
body{margin:0;background:transparent;color:#303a30;font-family:"Microsoft YaHei",sans-serif}
article{display:flex;align-items:center;gap:24px;position:absolute;left:16px;bottom:16px;
 background:rgba(253,254,249,.96);border:1px solid #d8dbce;box-shadow:0 5px 16px #16221a26;
 border-radius:14px;padding:21px 30px}
aside{display:flex;align-items:center;gap:17px;font-size:25px;letter-spacing:3px;color:#596653}
img{background:#303a30;width:54px;height:54px;border-radius:10px;padding:7px}
h1{font-size:76px;margin:8px 0 0;font-weight:650;line-height:1.35}
span{font:500 37px "Segoe UI";color:#576552;margin-left:22px}
b{display:grid;place-items:center;width:74px;height:74px;border-radius:50%;font:700 36px "Segoe UI"}
h2{font-size:35px;line-height:1.38;margin:0}
p{font:500 24px "Segoe UI";letter-spacing:1px;margin:3px 0 0;color:#586750}
footer{display:flex;gap:6px;margin:20px 0 6px}i{height:7px;flex:1}
.credit{font-size:38px;margin-top:8px}`

export async function plates(output, shots) {
  const mark = readFileSync('web/src/assets/brand/station-designer-mark.png').toString('base64')
  const brand = '<aside><img src="data:image/png;base64,' + mark + '">车站设计师　STATION DESIGNER</aside>'
  const stripe = '<footer>' + lines.map(([, color]) => '<i style="background:' + color + '"></i>').join('') + '</footer>'
  const cards = []
  function card(id, html, seconds = 3.2) {
    const { start, end } = shots.find(shot => shot.id === id)
    cards.push({ file: resolve(output, id + '.png'), html, at: start + 0.12, duration: Math.min(seconds, end - start - 0.25) })
  }
  function label(id, index, zh, en) {
    const [name, color] = lines[index]
    const ink = index === 1 || index === 2 ? '#fff' : '#303a30'
    card(id, `<b style="background:${color};color:${ink}">${name}</b><div><h2>${zh}</h2><p>${en}</p></div>`)
  }
  card('frontage', `<div>${brand}<h1>西塱站<span>Xilang Station</span></h1>${stripe}</div>`, 4.3)
  label('gates', 0, '1 号线站厅', 'Line 1 · Concourse')
  label('line-1', 0, '1 号线站台', 'Line 1 · Platform')
  label('line-10', 1, '10 号线站台', 'Line 10 · Platform')
  label('line-22', 2, '22 号线站台', 'Line 22 · Platform')
  label('guangfo-hall', 3, '广佛线站厅', 'Guangfo Line · Concourse')
  label('guangfo', 3, '广佛线站台', 'Guangfo Line · Platform')
  card('pullback', `<div>${brand}<h2 class="credit">西塱 · Xilang</h2><p>配乐　Through Xilang</p>${stripe}</div>`, 4.1)

  const width = 760, height = 300
  const page = await withPage({ url: 'about:blank', profile: resolve(output, 'plates-' + process.pid),
    debugPort: 18400 + process.pid % 1000, softwareGpu: true })
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    await page.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
    for (const { file, html } of cards) {
      const markup = '<style>' + css + '</style><article>' + html + '</article>'
      const ok = await page.evaluate(`(async () => {
        document.body.innerHTML = ${JSON.stringify(markup)}
        await Promise.all([...document.images].map(img => img.decode()))
        await document.fonts.ready
        const r = document.querySelector('article').getBoundingClientRect()
        return r.top >= 10 && r.right < innerWidth - 10
      })()`)
      if (!ok) throw Error('Plate overflow in ' + file)
      const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(file, Buffer.from(data, 'base64'))
    }
  } finally {
    await page.close()
  }
  return cards
}
