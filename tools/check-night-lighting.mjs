// Web day/night lighting probe: one browser, the same camera pose, rendered at noon and at
// night in Hide UI mode. Writes <out>/day.png, <out>/night.png, <out>/side-by-side.png and
// prints mean luminance for the whole frame and for floor / wall / ceiling bands.
//
//   node tools/check-night-lighting.mjs [--url http://127.0.0.1:5174/en] [--station tanwei]
//     [--pos x,y,z] [--target x,y,z] [--level -10] [--day 14] [--night 22] [--out .preview/night-lighting]
//
// Coordinates are station document axes (Z up), the same as the in-game camera.
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { withPage, waitFor, loadExampleStation } from './browser-harness.mjs'

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name)
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback
}
const vec = text => text.split(',').map(Number)
const url = arg('url', 'http://localhost:5174/')
const station = arg('station', 'tanwei')
const pos = vec(arg('pos', '15.5,5,-7.4'))
const target = vec(arg('target', '15.5,38,-7.6'))
const level = Number(arg('level', '-10'))
const dayHour = Number(arg('day', '14'))
const nightHour = Number(arg('night', '22'))
const out = resolve(arg('out', '.preview/night-lighting'))
mkdirSync(out, { recursive: true })

const page = await withPage({ url, profile: resolve(out, 'browser'), debugPort: 9411, windowSize: '1280,800', softwareGpu: false })
try {
  await page.send('Page.enable')
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `localStorage.setItem('metro-game.tutorial.v1',JSON.stringify({step:0,hidden:true}))`,
  })
  await page.send('Page.reload')
  // Dismiss the first-run language picker if it is showing.
  for (let i = 0; i < 40; i++) {
    const ready = await page.evaluate(`(() => {
      if (window.__scene && window.__metro) return true;
      const b = [...document.querySelectorAll('button')].find(b => /English interface|Start New Station/.test(b.innerText));
      b?.click();
      return false;
    })()`)
    if (ready) break
    await new Promise(r => setTimeout(r, 1000))
  }
  await loadExampleStation(page, station)
  await page.evaluate(`(() => {
    const s = __metro.getState();
    s.setPlaying?.(false);
    s.setHideUI(true);
    s.setActiveZ(${level});
  })()`)
  await waitFor(page.evaluate, `__scene.ctx.hideUI === true && __scene.ctx.activeZ === ${level}`, { what: 'hide UI + level' })

  const shot = async hour => {
    // Pin the pose and the clock, then render twice so the night light pool settles.
    const b64 = await page.evaluate(`(async () => {
      const scene = __scene, cam = scene.cameraSys;
      const frame = () => new Promise(r => { scene.onNextFrame = r; scene.requestRender() });
      for (let i = 0; i < 3; i++) {
        cam.camera.position.set(${pos.join(',')});
        cam.controls.target.set(${target.join(',')});
        cam.controls.update?.();
        cam.camera.lookAt(cam.controls.target);
        scene.setSimClock(${hour} * 3600);
        await frame();
      }
      return scene.renderer.domElement.toDataURL('image/png').split(',')[1];
    })()`)
    return Buffer.from(b64, 'base64')
  }

  const day = await shot(dayHour)
  const night = await shot(nightHour)
  writeFileSync(resolve(out, 'day.png'), day)
  writeFileSync(resolve(out, 'night.png'), night)

  // Measure in the page: whole frame + horizontal bands (ceiling top, walls middle, floor bottom).
  const stats = await page.evaluate(`(async () => {
    const load = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + src });
    const measure = async src => {
      const img = await load(src), c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      const band = (y0, y1) => { let s = 0, n = 0;
        for (let y = Math.floor(c.height * y0); y < c.height * y1; y += 3)
          for (let x = 0; x < c.width; x += 3) { const i = (y * c.width + x) * 4;
            s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; n++ }
        return +(s / n / 255).toFixed(3) };
      return { frame: band(0, 1), ceiling: band(0, .3), wall: band(.3, .6), floor: band(.6, 1) };
    };
    const side = document.createElement('canvas');
    const a = await load(${JSON.stringify(day.toString('base64'))}), b = await load(${JSON.stringify(night.toString('base64'))});
    side.width = a.width * 2; side.height = a.height;
    const g = side.getContext('2d'); g.drawImage(a, 0, 0); g.drawImage(b, a.width, 0);
    g.fillStyle = '#fff'; g.font = '28px sans-serif'; g.fillText('day ${dayHour}:00', 20, 40); g.fillText('night ${nightHour}:00', a.width + 20, 40);
    return { day: await measure(${JSON.stringify(day.toString('base64'))}), night: await measure(${JSON.stringify(night.toString('base64'))}),
      side: side.toDataURL('image/png').split(',')[1] };
  })()`)
  writeFileSync(resolve(out, 'side-by-side.png'), Buffer.from(stats.side, 'base64'))
  const ratio = k => +(stats.night[k] / Math.max(stats.day[k], 1e-3)).toFixed(2)
  const report = { station, pos, target, level, day: stats.day, night: stats.night,
    nightOverDay: { frame: ratio('frame'), ceiling: ratio('ceiling'), wall: ratio('wall'), floor: ratio('floor') } }
  writeFileSync(resolve(out, 'report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report))
} finally {
  await page.close?.()
}
