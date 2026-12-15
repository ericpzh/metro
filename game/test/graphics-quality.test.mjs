import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createStore } from 'zustand/vanilla'
import { MODEL_DETAILS, isDenseStation, isGraphicsQuality, nextGraphicsQuality } from '../src/render/detailPolicy.ts'
import { createViewSlice } from '../src/app/store/slices/ViewSlice.ts'
import { readGraphicsQuality } from '../src/app/graphicsQuality.ts'
import { switchModelDetailWithLoading } from '../src/app/gameLoading.ts'

test('graphics quality defines three independent tiers and cycles high -> balanced -> low -> high', () => {
  assert.deepEqual([...MODEL_DETAILS], ['high', 'balanced', 'low'])
  for (const tier of ['high', 'balanced', 'low']) assert.equal(isGraphicsQuality(tier), true)
  for (const bad of ['ultra', 'medium', '', null, undefined, 1]) assert.equal(isGraphicsQuality(bad), false)
  assert.equal(nextGraphicsQuality('high'), 'balanced')
  assert.equal(nextGraphicsQuality('balanced'), 'low')
  assert.equal(nextGraphicsQuality('low'), 'high')
  assert.equal(isDenseStation(19_999), false)
  assert.equal(isDenseStation(20_000), true)
})

test('quality persists all three tiers separately from station saves and survives unavailable/invalid storage', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), values = new Map()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) } })
  try {
    assert.equal(readGraphicsQuality(), 'high')
    const store = createStore((...args) => ({ ...createViewSlice(...args), version: 7, stationEpoch: 3 }))
    assert.equal(store.getState().graphicsQuality, 'high', 'a fresh store defaults to high with no stored preference')
    for (const tier of ['balanced', 'low', 'high']) {
      store.getState().setGraphicsQuality(tier)
      assert.equal(readGraphicsQuality(), tier)
      assert.equal(store.getState().version, 7)
      assert.equal(store.getState().stationEpoch, 3)
      assert.equal(
        createStore((...args) => ({ ...createViewSlice(...args), version: 7, stationEpoch: 3 })).getState().graphicsQuality,
        tier,
        `a reloaded store restores persisted ${tier} quality`,
      )
    }
    values.set('metro-game.graphics-quality', 'bad')
    assert.equal(readGraphicsQuality(), 'high')
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw Error('blocked') } })
    assert.equal(readGraphicsQuality(), 'high')
    store.getState().setGraphicsQuality('balanced')
    assert.equal(store.getState().graphicsQuality, 'balanced')
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
    else delete globalThis.localStorage
  }
})

test('switchModelDetailWithLoading shows the loading shell before switching models and hides it after completion or failure', async () => {
  const prevDoc = globalThis.document
  const screen = { hidden: true }
  const title = { textContent: '' }
  const detail = { textContent: '' }
  const elements = { 'game-loading': screen, 'loading-title': title, 'loading-detail': detail }
  globalThis.document = {
    documentElement: { lang: 'en' },
    getElementById: id => elements[id] ?? null,
  }
  try {
    let seenHiddenDuringSwitch = null
    await switchModelDetailWithLoading(async () => {
      seenHiddenDuringSwitch = screen.hidden
    })
    assert.equal(seenHiddenDuringSwitch, false, 'loading overlay is visible while old tier unloads and new tier builds')
    assert.equal(screen.hidden, true, 'loading overlay dismisses once rebuild finishes')
    assert.ok(title.textContent.length > 0 && detail.textContent.length > 0)

    await assert.rejects(() => switchModelDetailWithLoading(async () => { throw new Error('switch failed') }), /switch failed/)
    assert.equal(screen.hidden, true, 'loading overlay still dismisses if switching throws')
  } finally {
    globalThis.document = prevDoc
  }
})

test('settings dropdown owns 3-tier model detail slider, native opposite language, gear icon, Escape/outside dismissal, and Viewport reload hook', () => {
  const menu = readFileSync(new URL('../src/app/windows/topbar/SettingsMenu.tsx', import.meta.url), 'utf8')
  assert.match(menu, /import \{ FaGear \} from 'react-icons\/fa6'/)
  assert.match(menu, /<FaGear aria-hidden="true" \/>/)
  assert.match(menu, /const modelDetailProfiles: readonly ModelDetailProfile\[\] = \['low', 'balanced', 'high'\]/)
  assert.match(menu, /data-setting="model-detail"/)
  assert.match(menu, /onDragEnd=/)
  assert.match(menu, /setQuality\(next\)/)
  assert.match(menu, /t\('model_detail_high'\)/)
  assert.match(menu, /t\('model_detail_balanced'\)/)
  assert.match(menu, /t\('model_detail_low'\)/)
  assert.match(menu, /language === 'en' \? t\('language_native_chinese'\) : t\('language_native_english'\)/)
  for (const key of ['restart', 'report_issue']) assert.match(menu, new RegExp(`<span>\\{t\\('${key}'\\)\\}</span>`))
  assert.match(menu, /event.key !== 'Escape'/); assert.match(menu, /contains\(event.target as Node\)/)
  const viewport = readFileSync(new URL('../src/app/Viewport.tsx', import.meta.url), 'utf8')
  assert.match(viewport, /scene\.setGraphicsQuality\(initialQuality\)/, 'persisted quality applies before the first scene build')
  assert.match(viewport, /switchModelDetailWithLoading\([\s\S]*?scene\.switchGraphicsQuality\(graphicsQuality\)/, 'runtime quality change reloads models under the loading overlay')
})

test('Hide UI selected before renderer startup is applied before the first station level walk', () => {
  const viewport = readFileSync(new URL('../src/app/Viewport.tsx', import.meta.url), 'utf8')
  const stationEffect = viewport.slice(viewport.indexOf('const renderedStationRef'), viewport.indexOf('// A lifted piece'))
  assert.ok(stationEffect.indexOf('scene.setHideUI(st.hideUI)') < stationEffect.indexOf('scene.setStation('),
    'the initial scene applies the selected view mode before installing meshes')
})
