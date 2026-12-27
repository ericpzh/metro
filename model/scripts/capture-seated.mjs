// Photograph seated passengers in the running studio (npm run dev:model, port 5175).
// usage: node model/scripts/capture-seated.mjs [outDir] [outfit:body ...]
// Shots: three-quarter front, side and close lap views at Sit t=5 s.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { withPage, waitFor } from '../../tools/browser-harness.mjs';

const root = resolve(import.meta.dirname, '../..');
const args = process.argv.slice(2);
const out = resolve(root, args[0] && !args[0].includes(':') ? args.shift() : '.preview/seated-capture');
const source = process.env.SEATED_SOURCE ?? 'current';
const cases = (args.length ? args : ['trail:woman', 'street-field:woman', 'street-trench:woman', 'commuter:woman'])
  .map(s => s.split(':'));
mkdirSync(out, { recursive: true });

const page = await withPage({
  url: 'http://localhost:5175/anime-people.html',
  profile: resolve(root, '.preview/seated-capture-profile'),
  windowSize: '1100,1000',
  softwareGpu: false,
});
try {
  await waitFor(page.evaluate, 'window.__animePeople?.ready === true', { what: 'studio' });
  await page.evaluate(`window.__animePeople.setModelSource?.(${JSON.stringify(source)})`);
  if (process.env.SEATED_EVAL) await page.evaluate(process.env.SEATED_EVAL);
  for (const [outfitId, body, bagId = 'none'] of cases) {
    await page.evaluate(`(async () => {
      const s = window.__animePeople;
      await s.setSpec({ type: 'passenger', body: ${JSON.stringify(body)}, outfitId: ${JSON.stringify(outfitId)}, bagId: ${JSON.stringify(bagId)} });
      s.selectAction('Sit');
      s.setTime(5);
    })()`);
    await new Promise(r => setTimeout(r, 600));
    const views = {
      front: [0.9, 1.0, 1.6, 0.0, 0.55, 0.0],
      side: [1.7, 0.75, 0.15, 0.0, 0.55, 0.0],
      lap: [0.55, 0.95, 0.75, 0.0, 0.55, 0.05],
      low: [-0.9, 0.45, 0.9, 0.0, 0.5, 0.0],
      // Close elbow and sleeve views from either side, aimed at the elbow.
      armL: [0.55, 0.12, -0.45, 12],
      armR: [-0.55, 0.12, -0.45, 16],
    };
    const h = await page.evaluate('window.__animePeople.rig.bodyDef?.baseHeightMetres ?? 1.64');
    for (const [name, view] of Object.entries(views)) {
      if (view.length === 4) {
        const [x, y, z, bone] = view;
        const k = h / 1.64;
        await page.evaluate(`(() => {
          const s = window.__animePeople, e = s.rig.bones[${bone}].getWorldPosition(s.camera.position.clone());
          s.camera.position.set(e.x + ${x * k}, e.y + ${y * k}, e.z + ${z * k});
          s.controls.target.copy(e);
          s.controls.update();
        })()`);
        await new Promise(r => setTimeout(r, 300));
        const shot = await page.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(resolve(out, `${outfitId}-${body}${bagId === 'none' ? '' : '-' + bagId}-${name}.png`), Buffer.from(shot.data, 'base64'));
        continue;
      }
      const [x, y, z, tx, ty, tz] = view.map((v, i) => i === 1 || i === 4 ? v * h / 1.64 : v);
      await page.evaluate(`(() => {
        const s = window.__animePeople, b = s.rig.root.position;
        s.camera.position.set(b.x + ${x}, b.y + ${y}, b.z + ${z});
        s.controls.target.set(b.x + ${tx}, b.y + ${ty}, b.z + ${tz});
        s.controls.update();
      })()`);
      await new Promise(r => setTimeout(r, 300));
      const shot = await page.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(resolve(out, `${outfitId}-${body}${bagId === 'none' ? '' : '-' + bagId}-${name}.png`), Buffer.from(shot.data, 'base64'));
    }
  }
} finally {
  await page.close();
}
console.log(out);
