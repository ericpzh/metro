// Demo deep links: `/game/zoo`, `/game/tanwei` and `/game/tianhe` (and their
// `/game/en/…` twins) open the game on that example station, then leave the plain
// game URL behind so a reload restores the player's own autosave. The Worker
// serves those paths with no trailing slash; the app turns the segment into a
// document.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { demoStationForPath, gamePathFor } from '../src/app/demoRoute.ts'
import { gameRouteMiddleware, isAllowedGameDevPath } from '../scripts/dev-routes.ts'
import worker from '../worker/index.js'

test('a demo URL names its station in any game path', () => {
  for (const [path, id] of [
    ['/game/zoo', 'zoo'],
    ['/game/zoo/', 'zoo'],
    ['/game/tanwei', 'tanwei'],
    ['/game/tianhe', 'tianhe'],
    ['/game/en/zoo', 'zoo'],
    ['/game/en/tanwei/', 'tanwei'],
    ['/game/en/tianhe/', 'tianhe'],
    ['/zoo', 'zoo'],
    ['/en/tanwei', 'tanwei'],
    ['/en/tianhe', 'tianhe'],
  ]) {
    assert.equal(demoStationForPath(path), id, path)
  }
  for (const path of ['/', '/game/', '/game/en/', '/game/lab', '/game/zoofoo', '/game/example-tanwei', '/']) {
    assert.equal(demoStationForPath(path), null, path)
  }
})

test('taking a demo link leaves the plain game path behind, keeping the language', () => {
  assert.equal(gamePathFor('/game/zoo'), '/game/')
  assert.equal(gamePathFor('/game/zoo/'), '/game/')
  assert.equal(gamePathFor('/game/en/zoo'), '/game/en/')
  assert.equal(gamePathFor('/game/en/tanwei/'), '/game/en/')
  assert.equal(gamePathFor('/game/tianhe'), '/game/')
  assert.equal(gamePathFor('/game/en/tianhe/'), '/game/en/')
  assert.equal(gamePathFor('/zoo'), '/')
  assert.equal(gamePathFor('/en/tanwei'), '/en/')
  assert.equal(gamePathFor('/en/tianhe'), '/en/')
})

test('the game Worker serves demo routes and drops their trailing slash', async () => {
  const fetched = []
  const env = { ASSET_PREFIX: '/game', ASSETS: { fetch: async (request) => {
    const path = new URL(request.url).pathname
    fetched.push(path)
    return new Response(path, { status: path === '/' || path === '/assets/game.js' ? 200 : 404 })
  } } }
  const game = (path) => worker.fetch(new Request(`https://stationdesigner.com${path}`), env)

  // A demo path has no file behind it: the SPA fallback serves the document.
  for (const path of ['/game/zoo', '/game/tanwei', '/game/tianhe', '/game/en/zoo', '/game/en/tanwei', '/game/en/tianhe']) {
    const response = await game(path)
    assert.equal(response.status, 200, path)
    assert.equal(await response.text(), '/', `${path} serves the game document`)
  }

  // A trailing slash would send the document's relative `./assets/...` inside the
  // route, so the Worker redirects it away instead.
  for (const [path, location] of [
    ['/game/zoo/', 'https://stationdesigner.com/game/zoo'],
    ['/game/tanwei/', 'https://stationdesigner.com/game/tanwei'],
    ['/game/tianhe/', 'https://stationdesigner.com/game/tianhe'],
    ['/game/en/zoo/', 'https://stationdesigner.com/game/en/zoo'],
    ['/game/en/tanwei/', 'https://stationdesigner.com/game/en/tanwei'],
    ['/game/en/tianhe/', 'https://stationdesigner.com/game/en/tianhe'],
    ['/game/lab/', 'https://stationdesigner.com/game/lab'],
  ]) {
    const response = await game(path)
    assert.equal(response.status, 308, path)
    assert.equal(response.headers.get('location'), location, path)
  }

  // A demo document asks for its bundle at the game root, not inside the route.
  assert.equal((await game('/game/assets/game.js')).status, 200)
  assert.equal(fetched.at(-1), '/assets/game.js')
  assert.equal((await game('/game/en/assets/game.js')).status, 200)
  assert.equal(fetched.at(-1), '/assets/game.js')
  assert.equal((await game('/game/zoo/assets/game.js')).status, 404, 'the route is not a directory')

  // The Worker's own workers.dev root has no `/game` prefix to strip.
  const root = { ASSET_PREFIX: '', ASSETS: env.ASSETS }
  assert.equal((await worker.fetch(new Request('https://game.test/zoo'), root)).status, 200)
  const slash = await worker.fetch(new Request('https://game.test/zoo/'), root)
  assert.equal(slash.status, 308)
  assert.equal(slash.headers.get('location'), 'https://game.test/zoo')

  // Retired Unity WebGL paths and other unknown routes stay 404 (never SPA fallback or 308).
  for (const path of ['/game/unity', '/game/unity/', '/game/unity/benchmark', '/game/unity/benchmark/en', '/game/en/unity', '/game/unknown', '/game/unknown/']) {
    const response = await game(path)
    assert.equal(response.status, 404, path)
  }
  for (const path of ['/unity', '/unity/', '/unity/benchmark', '/unity/benchmark/en', '/en/unity', '/unknown']) {
    const response = await worker.fetch(new Request(`https://game.test${path}`), root)
    assert.equal(response.status, 404, path)
  }
})

test('Vite dev/preview route middleware rejects retired /unity routes with 404 and allows real game routes', () => {
  for (const path of ['/', '/?capture-passengers', '/en', '/en/', '/lab', '/en/lab', '/zoo', '/tanwei', '/tianhe', '/en/tianhe', '/benchmark', '/benchmark/en', '/en/benchmark', '/@vite/client', '/src/main.tsx', '/node_modules/.vite/deps/react.js', '/index.html']) {
    assert.equal(isAllowedGameDevPath(path), true, path)
  }
  for (const path of ['/unity', '/unity/', '/unity/benchmark', '/unity/benchmark/', '/unity/benchmark/en', '/en/unity', '/game/unity', '/game/unity/benchmark', '/unknown']) {
    assert.equal(isAllowedGameDevPath(path), false, path)
    let nextCalled = false
    let statusCode = 200
    let body = ''
    const req = { url: path }
    const res = {
      setHeader() {},
      end(chunk = '') { body = String(chunk) },
      set statusCode(code) { statusCode = code },
      get statusCode() { return statusCode },
    }
    gameRouteMiddleware(req, res, () => { nextCalled = true })
    assert.equal(nextCalled, false, `${path} must not reach Vite SPA fallback`)
    assert.equal(statusCode, 404, `${path} must return 404`)
    assert.match(body, /Not found/)
  }

  for (const [before, after] of [
    ['/en/assets/game.js', '/assets/game.js'],
    ['/en/module-thumbnails/gate.png', '/module-thumbnails/gate.png'],
    ['/benchmark/assets/game.js', '/assets/game.js'],
    ['/benchmark/module-thumbnails/gate.png', '/module-thumbnails/gate.png'],
  ]) {
    let nextCalled = false
    const req = { url: before }
    gameRouteMiddleware(req, { setHeader() {}, end() {} }, () => { nextCalled = true })
    assert.equal(nextCalled, true, before)
    assert.equal(req.url, after, before)
  }
})

test('boot opens a demo link instead of the autosave, and loads it once', () => {
  const boot = readFileSync(new URL('../src/app/boot.tsx', import.meta.url), 'utf8')
  assert.match(boot, /demoStationForPath\(location\.pathname\)/, 'the path decides the station')
  assert.match(boot, /loadReference\(demo\)/, 'the named example is opened')
  assert.match(boot, /gamePathFor\(/, 'the demo segment is replaced by the plain game path')
  assert.match(boot, /if \(!demo\) \{[\s\S]{0,80}readAutosave/, 'a demo link never restores the autosave')
  assert.match(boot, /if \(!isLab && !demo\)[\s\S]{0,160}initSim/, 'the demo loaded its own worker; it is not init-ed twice')
})
