import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { serveDir, withPage, waitFor } from './browser-harness.mjs'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
}

function serveUnityUiHarness(distDir) {
  const manifest = JSON.parse(readFileSync(join(distDir, '.vite/manifest.json'), 'utf8'))
  const entryFile = manifest['src/unity-web/main.tsx']?.file
  const styleFile = manifest['style.css']?.file
  if (!entryFile || !styleFile) {
    throw new Error('Missing src/unity-web/main.tsx or style.css in dist-unity-ui/.vite/manifest.json')
  }
  return new Promise((resolveServer, reject) => {
    const server = createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0]
      if (urlPath === '/unity-start-harness.html' || urlPath === '/game/unity/en/' || urlPath === '/game/unity/') {
        const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <link rel="stylesheet" href="/${styleFile}" />
</head>
<body>
  <div id="game-loading" hidden><div id="loading-title"></div><div id="loading-detail"></div></div>
  <div id="unity-fullscreen-container">
    <canvas id="unity-canvas" width="1280" height="720"></canvas>
    <div id="unity-ui-root"></div>
  </div>
  <script type="module">
    const sentCommands = []
    const graphics = { profile: 'high', upscaling: 'native', antialiasing: 'msaa4' }
    let savedLanguage = 'en'
    let revision = 0

    function emitReply(obj) {
      window.dispatchEvent(new CustomEvent('metro:station-state', { detail: JSON.stringify(obj) }))
    }

    function ack(cmd, payload = {}) {
      emitReply({
        schemaVersion: 2,
        kind: 'ack',
        id: cmd.id,
        sessionId: cmd.sessionId,
        revision,
        payload,
      })
    }

    const fakeUnity = {
      SendMessage(_go, _method, rawJson) {
        const cmd = JSON.parse(rawJson)
        sentCommands.push(cmd)
        queueMicrotask(() => {
          if (cmd.type === 'prefs.get') {
            ack(cmd, {
              hasSavedLanguage: true,
              language: savedLanguage,
              steamLanguage: 'en',
              hasAutosave: false,
              autosaveName: '',
              autosaveNameEn: '',
            })
            return
          }
          if (cmd.type === 'prefs.setLanguage') {
            savedLanguage = cmd.payload?.language || savedLanguage
            ack(cmd, { hasSavedLanguage: true, language: savedLanguage })
            return
          }
          if (cmd.type === 'graphics.get') {
            ack(cmd, { ...graphics })
            return
          }
          if (cmd.type === 'graphics.set') {
            if (cmd.payload?.profile) graphics.profile = cmd.payload.profile
            if (cmd.payload?.upscaling) graphics.upscaling = cmd.payload.upscaling
            if (cmd.payload?.antialiasing) graphics.antialiasing = cmd.payload.antialiasing
            ack(cmd, { ...graphics })
            return
          }
          if (cmd.type === 'station.openDemo') {
            revision += 1
            emitReply({
              schemaVersion: 2,
              kind: 'commit',
              id: cmd.id,
              sessionId: cmd.sessionId,
              revision,
              payload: {
                stationEpoch: 1,
                sourceId: cmd.payload?.id || 'tanwei',
                state: { level: 0, speed: 4, playing: true },
              },
            })
            return
          }
          ack(cmd, {})
        })
      },
    }

    window.__testHarness = {
      sentCommands,
      graphics,
      getSavedLanguage: () => savedLanguage,
      clearCommands: () => { sentCommands.length = 0 },
    }
    window.__metroDesktopOverlay = true

    const mod = await import('/${entryFile}')
    mod.stationBridge.register(fakeUnity)
    const root = document.getElementById('unity-ui-root')
    const canvas = document.getElementById('unity-canvas')
    mod.mountUnityUI(root, canvas)
    window.__harnessMounted = true
  </script>
</body>
</html>`
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(html)
        return
      }
      const clean = urlPath.replace(/^\/+/, '')
      const full = join(distDir, clean)
      if (!existsSync(full) || !statSync(full).isFile()) {
        res.writeHead(404)
        res.end('not found')
        return
      }
      res.writeHead(200, { 'Content-Type': MIME[extname(full)] || 'application/octet-stream' })
      res.end(readFileSync(full))
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => resolveServer(server))
  })
}

async function setRangeValue(page, selector, value) {
  await page.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)})
    if (!el) throw new Error('Missing slider: ' + ${JSON.stringify(selector)})
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(el, String(${JSON.stringify(value)}))
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
}

async function click(page, selector) {
  await page.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)})
    if (!el) throw new Error('Missing element: ' + ${JSON.stringify(selector)})
    el.click()
  })()`)
}

async function waitFrames(page) {
  await page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))')
}

async function checkWebStartSettings(page, baseUrl) {
  await page.send('Page.navigate', { url: `${baseUrl}/en` })
  await waitFor(page.evaluate, `!!document.querySelector('[data-start-view="language"]')`, { what: 'Web first-run language picker' })

  // Select English on first run -> enters main menu
  await click(page, '[data-language-choice="en"]')
  await waitFor(page.evaluate, `!!document.querySelector('[data-start-view="menu"]')`, { what: 'Web start menu' })
  assert.equal(await page.evaluate(`document.querySelector('.startMainTitle').textContent`), 'Station Designer')

  // Open Settings
  await click(page, '[data-start-action="settings"]')
  await waitFor(page.evaluate, `!!document.querySelector('[data-start-view="settings"]')`, { what: 'Web settings view' })
  assert.equal(await page.evaluate(`document.querySelector('#start-settings-heading').textContent`), 'Settings')

  // 1. Live preview: Language toggle -> zh-CN
  await click(page, '[data-setting="language"][data-value="zh-CN"]')
  await waitFrames(page)
  const zhPreview = await page.evaluate(`({
    heading: document.querySelector('#start-settings-heading').textContent,
    lang: document.documentElement.lang,
    zhPressed: document.querySelector('[data-setting="language"][data-value="zh-CN"]').getAttribute('aria-pressed'),
    enPressed: document.querySelector('[data-setting="language"][data-value="en"]').getAttribute('aria-pressed'),
    benchHref: document.querySelector('[data-setting="benchmark"]').getAttribute('href'),
    reportHref: document.querySelector('[data-setting="report-issue"]').getAttribute('href'),
  })`)
  assert.equal(zhPreview.heading, '设置', 'Web settings heading switches immediately to Chinese')
  assert.equal(zhPreview.lang, 'zh-CN')
  assert.equal(zhPreview.zhPressed, 'true')
  assert.equal(zhPreview.enPressed, 'false')
  assert.equal(zhPreview.benchHref, '/benchmark')
  assert.match(zhPreview.reportHref, /\/stats\/report$/)

  // 2. Live preview: UI theme, UI scale, Web graphics, FSR, Audio sliders, Music toggle, Edge scrolling, Share stats
  await click(page, '[data-setting="ui-theme"][data-value="studio"]')
  await setRangeValue(page, '[data-setting="ui-scale"]', 120)
  await click(page, '[data-setting="graphics-quality"][data-value="balanced"]')
  await click(page, '[data-setting="upscaling"][data-value="quality"]')
  await setRangeValue(page, '[data-setting="audio-master"]', 40)
  await setRangeValue(page, '[data-setting="audio-effects"]', 30)
  await setRangeValue(page, '[data-setting="audio-ambient"]', 20)
  await setRangeValue(page, '[data-setting="audio-music"]', 50)
  await click(page, '[data-setting="music-toggle"]')
  await click(page, '[data-setting="edge-scrolling"][data-value="off"]')
  await click(page, '[data-setting="share-stats"][data-value="off"]')
  await waitFrames(page)

  // Verify live preview state BEFORE Back
  const beforeBack = await page.evaluate(`({
    theme: document.documentElement.dataset.uiTheme,
    scale: document.documentElement.dataset.uiScale,
    heading: document.querySelector('#start-settings-heading').textContent,
    audio: JSON.parse(localStorage.getItem('metro-game.audio') || '{}'),
    musicPaused: localStorage.getItem('metro-game.music-paused'),
  })`)
  assert.equal(beforeBack.theme, 'studio')
  assert.equal(beforeBack.scale, '120')
  assert.equal(beforeBack.heading, '设置')
  assert.equal(Math.round(beforeBack.audio.master * 100), 40)
  assert.equal(beforeBack.musicPaused, 'true')

  // 3. Click Back -> EVERY setting must revert cleanly
  await click(page, '[data-start-action="settings-back"]')
  await waitFor(page.evaluate, `!!document.querySelector('[data-start-view="menu"]')`, { what: 'Return to Web menu on Back' })
  const afterBack = await page.evaluate(`({
    title: document.querySelector('.startMainTitle').textContent,
    lang: document.documentElement.lang,
    theme: document.documentElement.dataset.uiTheme,
    scaleStorage: localStorage.getItem('metro-game.ui-scale'),
    graphicsStorage: localStorage.getItem('metro-game.graphics-quality'),
    upscalingStorage: localStorage.getItem('metro-game.upscaling'),
    edgeStorage: localStorage.getItem('metro-game.edge-scrolling'),
    statsStorage: localStorage.getItem('metro-game.share-stats.v1'),
    audio: JSON.parse(localStorage.getItem('metro-game.audio') || '{}'),
    musicPaused: localStorage.getItem('metro-game.music-paused'),
  })`)
  assert.equal(afterBack.title, 'Station Designer', 'Back reverts menu language to English')
  assert.equal(afterBack.lang, 'en')
  assert.equal(afterBack.theme, 'blueprint', 'Back reverts UI theme')
  assert.equal(afterBack.scaleStorage, null, 'Back leaves auto UI scale unset in localStorage')
  assert.equal(afterBack.graphicsStorage, 'high', 'Back preserves original graphics quality')
  assert.equal(afterBack.upscalingStorage, 'native', 'Back preserves original upscaling')
  assert.equal(afterBack.edgeStorage, 'on', 'Back preserves original edge scrolling')
  assert.equal(afterBack.statsStorage, 'on', 'Back preserves original share stats')
  assert.equal(Math.round(afterBack.audio.master * 100), 100, 'Back reverts master volume')
  assert.equal(afterBack.musicPaused, 'false', 'Back reverts music paused state')

  // 4. Open Settings again, change everything, and test Escape key revert
  await click(page, '[data-start-action="settings"]')
  await waitFor(page.evaluate, `!!document.querySelector('[data-start-view="settings"]')`)
  await click(page, '[data-setting="language"][data-value="zh-CN"]')
  await click(page, '[data-setting="ui-theme"][data-value="site"]')
  await waitFrames(page)
  await page.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`)
  await waitFor(page.evaluate, `!!document.querySelector('[data-start-view="menu"]')`, { what: 'Escape closes Web settings' })
  assert.equal(await page.evaluate(`document.documentElement.lang`), 'en', 'Escape reverts language')
  assert.equal(await page.evaluate(`document.documentElement.dataset.uiTheme`), 'blueprint', 'Escape reverts theme')

  // 5. Open Settings again, change EVERY setting, and click Confirm -> verify persistence across reload
  await click(page, '[data-start-action="settings"]')
  await waitFor(page.evaluate, `!!document.querySelector('[data-start-view="settings"]')`)
  await click(page, '[data-setting="language"][data-value="zh-CN"]')
  await click(page, '[data-setting="ui-theme"][data-value="studio"]')
  await setRangeValue(page, '[data-setting="ui-scale"]', 115)
  await click(page, '[data-setting="graphics-quality"][data-value="low"]')
  await click(page, '[data-setting="upscaling"][data-value="performance"]')
  await setRangeValue(page, '[data-setting="audio-master"]', 55)
  await setRangeValue(page, '[data-setting="audio-effects"]', 45)
  await setRangeValue(page, '[data-setting="audio-ambient"]', 35)
  await setRangeValue(page, '[data-setting="audio-music"]', 25)
  await click(page, '[data-setting="edge-scrolling"][data-value="off"]')
  await click(page, '[data-setting="share-stats"][data-value="off"]')
  await waitFrames(page)
  await click(page, '[data-start-action="settings-confirm"]')
  await waitFor(page.evaluate, `!!document.querySelector('[data-start-view="menu"]')`, { what: 'Confirm returns to Web menu' })

  assert.equal(await page.evaluate(`document.querySelector('.startMainTitle').textContent`), '车站设计师')
  assert.equal(await page.evaluate(`document.documentElement.dataset.uiTheme`), 'studio')

  // Reload and re-open Settings to verify every single setting persisted
  await page.send('Page.reload')
  await waitFor(page.evaluate, `!!document.querySelector('[data-start-view="menu"]')`, { what: 'Reloaded Web start menu' })
  await click(page, '[data-start-action="settings"]')
  await waitFor(page.evaluate, `!!document.querySelector('[data-start-view="settings"]')`)
  const persisted = await page.evaluate(`({
    heading: document.querySelector('#start-settings-heading').textContent,
    theme: document.documentElement.dataset.uiTheme,
    scale: document.querySelector('[data-setting="ui-scale"]').value,
    zhPressed: document.querySelector('[data-setting="language"][data-value="zh-CN"]').getAttribute('aria-pressed'),
    studioPressed: document.querySelector('[data-setting="ui-theme"][data-value="studio"]').getAttribute('aria-pressed'),
    lowPressed: document.querySelector('[data-setting="graphics-quality"][data-value="low"]').getAttribute('aria-pressed'),
    perfPressed: document.querySelector('[data-setting="upscaling"][data-value="performance"]').getAttribute('aria-pressed'),
    edgeOffPressed: document.querySelector('[data-setting="edge-scrolling"][data-value="off"]').getAttribute('aria-pressed'),
    statsOffPressed: document.querySelector('[data-setting="share-stats"][data-value="off"]').getAttribute('aria-pressed'),
    masterVal: document.querySelector('[data-setting="audio-master"]').value,
    effectsVal: document.querySelector('[data-setting="audio-effects"]').value,
    ambientVal: document.querySelector('[data-setting="audio-ambient"]').value,
    musicVal: document.querySelector('[data-setting="audio-music"]').value,
    musicPaused: localStorage.getItem('metro-game.music-paused'),
  })`)
  assert.equal(persisted.heading, '设置')
  assert.equal(persisted.theme, 'studio')
  assert.equal(persisted.scale, '115')
  assert.equal(persisted.zhPressed, 'true')
  assert.equal(persisted.studioPressed, 'true')
  assert.equal(persisted.lowPressed, 'true')
  assert.equal(persisted.perfPressed, 'true')
  assert.equal(persisted.edgeOffPressed, 'true')
  assert.equal(persisted.statsOffPressed, 'true')
  assert.equal(persisted.masterVal, '55')
  assert.equal(persisted.effectsVal, '45')
  assert.equal(persisted.ambientVal, '35')
  assert.equal(persisted.musicVal, '25')

  // 6. Test UI Scale Reset preview doesn't clobber localStorage before Confirm, and Back restores custom scale
  await click(page, '[data-setting="ui-scale-reset"]')
  await waitFrames(page)
  assert.equal(await page.evaluate(`localStorage.getItem('metro-game.ui-scale')`), '1.15', 'UI scale reset preview keeps localStorage intact until Confirm')
  await click(page, '[data-start-action="settings-back"]')
  await waitFor(page.evaluate, `!!document.querySelector('[data-start-view="menu"]')`)
  assert.equal(await page.evaluate(`document.documentElement.dataset.uiScale`), '115', 'Back restores custom UI scale after preview reset')

  console.log('Web StartScreenSettings checks passed.')
}

async function checkUnityStartSettings(page, baseUrl) {
  await page.send('Page.navigate', { url: `${baseUrl}/game/unity/en/` })
  await waitFor(page.evaluate, `window.__harnessMounted === true && !!document.querySelector('[data-start-view="menu"]')`, {
    tries: 80,
    every: 100,
    what: 'UnityStartScreen menu',
  })

  // Open Settings from UnityStartScreen (this is the exact flow where inline onSyncPreferences caused live preview revert!)
  await click(page, '[data-start-action="settings"]')
  await waitFor(page.evaluate, `!!document.querySelector('[data-start-view="settings"]') && document.querySelector('[data-setting="model-detail"][data-value="high"]').getAttribute('aria-pressed') === 'true'`, {
    what: 'Unity settings loaded host graphics',
  })
  await page.evaluate(`window.__testHarness.clearCommands()`)

  // 1. Click 中文 toggle and verify EVERY label switches to Chinese and STAYS Chinese!
  await click(page, '[data-setting="language"][data-value="zh-CN"]')
  await waitFrames(page)
  const afterLangClick = await page.evaluate(`({
    heading: document.querySelector('#start-settings-heading').textContent,
    lang: document.documentElement.lang,
    zhPressed: document.querySelector('[data-setting="language"][data-value="zh-CN"]').getAttribute('aria-pressed'),
    enPressed: document.querySelector('[data-setting="language"][data-value="en"]').getAttribute('aria-pressed'),
    backText: document.querySelector('[data-start-action="settings-back"]').textContent,
    confirmText: document.querySelector('[data-start-action="settings-confirm"]').textContent,
  })`)
  assert.equal(afterLangClick.heading, '设置', 'Unity Settings language toggle switches heading to Chinese without reverting')
  assert.equal(afterLangClick.lang, 'zh-CN', 'Unity Settings language toggle updates document lang without reverting')
  assert.equal(afterLangClick.zhPressed, 'true')
  assert.equal(afterLangClick.enPressed, 'false')
  assert.equal(afterLangClick.backText, '返回')
  assert.equal(afterLangClick.confirmText, '确定')

  // 2. Also change UI theme, UI scale, audio, music, AND toggle language again to confirm NO cross-setting revert!
  await click(page, '[data-setting="ui-theme"][data-value="site"]')
  await setRangeValue(page, '[data-setting="ui-scale"]', 125)
  await setRangeValue(page, '[data-setting="audio-master"]', 20)
  await click(page, '[data-setting="language"][data-value="en"]')
  await waitFrames(page)
  await click(page, '[data-setting="language"][data-value="zh-CN"]')
  await waitFrames(page)

  const afterMultiPreview = await page.evaluate(`({
    heading: document.querySelector('#start-settings-heading').textContent,
    theme: document.documentElement.dataset.uiTheme,
    scale: document.documentElement.dataset.uiScale,
    audio: JSON.parse(localStorage.getItem('metro-game.audio') || '{}'),
  })`)
  assert.equal(afterMultiPreview.heading, '设置')
  assert.equal(afterMultiPreview.theme, 'site', 'UI theme preview survives subsequent language toggles')
  assert.equal(afterMultiPreview.scale, '125', 'UI scale preview survives subsequent language toggles')
  assert.equal(Math.round(afterMultiPreview.audio.master * 100), 20, 'Audio volume preview survives subsequent language toggles')

  // 3. Select Unity graphics options, then click Back -> must revert live previews and NOT send prefs.setLanguage or graphics.set
  await click(page, '[data-setting="model-detail"][data-value="balanced"]')
  await click(page, '[data-setting="upscaling"][data-value="quality"]')
  await click(page, '[data-setting="antialiasing"][data-value="smaa"]')
  await click(page, '[data-start-action="settings-back"]')
  await waitFor(page.evaluate, `!!document.querySelector('[data-start-view="menu"]')`, { what: 'Back returns to Unity menu' })

  const afterUnityBack = await page.evaluate(`({
    title: document.querySelector('.startMainTitle').textContent,
    lang: document.documentElement.lang,
    theme: document.documentElement.dataset.uiTheme,
    commands: window.__testHarness.sentCommands.map(c => c.type),
    graphics: { ...window.__testHarness.graphics },
  })`)
  assert.equal(afterUnityBack.title, 'Station Designer', 'Back reverts Unity menu to English')
  assert.equal(afterUnityBack.lang, 'en')
  assert.equal(afterUnityBack.theme, 'blueprint')
  assert.equal(afterUnityBack.commands.includes('prefs.setLanguage'), false, 'Back does not send prefs.setLanguage')
  assert.equal(afterUnityBack.commands.includes('graphics.set'), false, 'Back does not send graphics.set')
  assert.deepEqual(afterUnityBack.graphics, { profile: 'high', upscaling: 'native', antialiasing: 'msaa4' })

  // 4. Open Settings again, change ALL Unity settings (language, theme, scale, modelDetail, FSR, AA, audio, edge, stats), and Confirm
  await click(page, '[data-start-action="settings"]')
  await waitFor(page.evaluate, `!!document.querySelector('[data-start-view="settings"]') && document.querySelector('[data-setting="model-detail"][data-value="high"]').getAttribute('aria-pressed') === 'true'`)
  await page.evaluate(`window.__testHarness.clearCommands()`)

  await click(page, '[data-setting="language"][data-value="zh-CN"]')
  await click(page, '[data-setting="ui-theme"][data-value="studio"]')
  await setRangeValue(page, '[data-setting="ui-scale"]', 110)
  await click(page, '[data-setting="model-detail"][data-value="balanced"]')
  await click(page, '[data-setting="upscaling"][data-value="quality"]')
  await click(page, '[data-setting="antialiasing"][data-value="smaa"]')
  await setRangeValue(page, '[data-setting="audio-master"]', 70)
  await setRangeValue(page, '[data-setting="audio-effects"]', 60)
  await setRangeValue(page, '[data-setting="audio-ambient"]', 50)
  await setRangeValue(page, '[data-setting="audio-music"]', 40)
  await click(page, '[data-setting="edge-scrolling"][data-value="off"]')
  await click(page, '[data-setting="share-stats"][data-value="off"]')
  await waitFrames(page)

  await click(page, '[data-start-action="settings-confirm"]')
  await waitFor(page.evaluate, `!!document.querySelector('[data-start-view="menu"]')`, { what: 'Confirm returns to Unity menu' })

  const afterUnityConfirm = await page.evaluate(`({
    title: document.querySelector('.startMainTitle').textContent,
    lang: document.documentElement.lang,
    theme: document.documentElement.dataset.uiTheme,
    scale: document.documentElement.dataset.uiScale,
    savedLang: window.__testHarness.getSavedLanguage(),
    graphics: { ...window.__testHarness.graphics },
    storeEdge: window.__metro?.getState().edgeScrolling,
    storeStats: window.__metro?.getState().shareStats,
    sentTypes: window.__testHarness.sentCommands.map(c => c.type),
  })`)
  assert.equal(afterUnityConfirm.title, '车站设计师')
  assert.equal(afterUnityConfirm.lang, 'zh-CN')
  assert.equal(afterUnityConfirm.theme, 'studio')
  assert.equal(afterUnityConfirm.scale, '110')
  assert.equal(afterUnityConfirm.savedLang, 'zh-CN', 'Confirm sends prefs.setLanguage to Unity host')
  assert.deepEqual(afterUnityConfirm.graphics, { profile: 'balanced', upscaling: 'quality', antialiasing: 'smaa' })
  assert.equal(afterUnityConfirm.storeEdge, false, 'Confirm syncs edgeScrolling into store')
  assert.equal(afterUnityConfirm.storeStats, false, 'Confirm syncs shareStats into store')
  assert.ok(afterUnityConfirm.sentTypes.includes('prefs.setLanguage'))
  assert.ok(afterUnityConfirm.sentTypes.includes('graphics.set'))
  assert.ok(afterUnityConfirm.sentTypes.includes('view.set'))

  console.log('Unity StartScreenSettings checks passed.')
}

const webDist = resolve('game/dist')
const unityUiDist = resolve('game/dist-unity-ui')
if (!existsSync(webDist)) throw new Error(`Missing ${webDist}; run npm --prefix game run build first.`)
if (!existsSync(unityUiDist)) throw new Error(`Missing ${unityUiDist}; run npm --prefix game run build:unity-ui first.`)

const webServer = await serveDir(webDist, 0)
const unityServer = await serveUnityUiHarness(unityUiDist)
let page
try {
  page = await withPage({
    url: 'about:blank',
    profile: resolve('.preview', `start-settings-check-${process.pid}`),
    debugPort: 9446,
    windowSize: '1440,900',
  })
  await page.send('Page.enable')
  const webBase = `http://127.0.0.1:${webServer.address().port}`
  const unityBase = `http://127.0.0.1:${unityServer.address().port}`
  await checkWebStartSettings(page, webBase)
  await checkUnityStartSettings(page, unityBase)
  console.log('All StartScreenSettings browser checks passed.')
} finally {
  await page?.close()
  await new Promise(resolveClose => webServer.close(resolveClose))
  await new Promise(resolveClose => unityServer.close(resolveClose))
}
