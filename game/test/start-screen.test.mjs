import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  WEB_AUTOSAVE_KEY,
  readWebAutosaveSummary,
  resolveEditorEscapeAction,
  shouldShowStartScreen,
} from '../src/app/startScreenState.ts'
import { demoStationForPath } from '../src/app/demoRoute.ts'
import { serialize } from '../src/persistence/save.ts'
import { toState } from '../src/build/model.ts'

function readSrc(rel) {
  return readFileSync(new URL(`../src/${rel}`, import.meta.url), 'utf8')
}

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null },
    setItem(key, value) { map.set(key, String(value)) },
    removeItem(key) { map.delete(key) },
  }
}

test('shouldShowStartScreen maps /game and /game/en to the start menu while demo routes load directly', () => {
  // Plain game roots show the start menu.
  for (const pathname of ['/', '/en/', '/game', '/game/', '/game/en', '/game/en/']) {
    const demoId = demoStationForPath(pathname)
    assert.equal(demoId, null, `${pathname} is not a demo route`)
    assert.equal(shouldShowStartScreen({ isBenchmark: false, isLab: false, demoId, search: '' }), true, pathname)
  }

  // Demo routes bypass the start menu and load the station directly.
  for (const pathname of ['/zoo', '/en/zoo', '/game/zoo', '/game/tanwei', '/game/tianhe', '/game/en/zoo']) {
    const demoId = demoStationForPath(pathname)
    assert.notEqual(demoId, null, `${pathname} resolves to a demo id`)
    assert.equal(shouldShowStartScreen({ isBenchmark: false, isLab: false, demoId, search: '' }), false, pathname)
  }

  // Lab, benchmark, and explicit skip query bypass the start menu.
  assert.equal(shouldShowStartScreen({ isBenchmark: false, isLab: true, demoId: null, search: '' }), false)
  assert.equal(shouldShowStartScreen({ isBenchmark: true, isLab: false, demoId: null, search: '' }), false)
  assert.equal(shouldShowStartScreen({ isBenchmark: false, isLab: false, demoId: null, search: '?skipStartScreen=1' }), false)
})

test('readWebAutosaveSummary extracts station names without importing full save/build parsers', () => {
  assert.equal(readWebAutosaveSummary(null), null)
  assert.equal(readWebAutosaveSummary(memoryStorage()), null)
  assert.equal(readWebAutosaveSummary(memoryStorage({ [WEB_AUTOSAVE_KEY]: '{bad json' })), null)
  assert.equal(
    readWebAutosaveSummary(memoryStorage({
      [WEB_AUTOSAVE_KEY]: JSON.stringify({ format: 'other', formatVersion: 1, static: { cells: [], modules: [], lines: [] } }),
    })),
    null,
  )
  assert.equal(
    readWebAutosaveSummary(memoryStorage({
      [WEB_AUTOSAVE_KEY]: JSON.stringify({ format: 'metro-save', formatVersion: 2, name: 'Future', static: { cells: [] } }),
    })),
    null,
  )
  assert.equal(
    readWebAutosaveSummary(memoryStorage({
      [WEB_AUTOSAVE_KEY]: JSON.stringify({ format: 'metro-save', formatVersion: 1, name: 'Broken', static: {} }),
    })),
    null,
  )

  const state = toState({ name: '珠江新城', nameEn: 'Zhujiang New Town', seed: 1, cells: [], modules: [], lines: [] })
  const serialized = serialize(state)
  const valid = readWebAutosaveSummary(memoryStorage({ [WEB_AUTOSAVE_KEY]: serialized }))
  assert.deepEqual(valid, { name: '珠江新城', nameEn: 'Zhujiang New Town' })
})

test('Web start screen stays lightweight and never statically imports Three.js, store, or station JSONs', () => {
  const lightweightFiles = [
    'main.tsx',
    'app/WebStartScreen.tsx',
    'app/StartScreenSettings.tsx',
    'app/StartScreenCredits.tsx',
    'app/startScreenState.ts',
    'app/demoRoute.ts',
    'app/windows/topbar/exampleStationMeta.ts',
  ]
  for (const rel of lightweightFiles) {
    const src = readSrc(rel)
    // Strip type-only imports (`import type ...`) before checking runtime dependencies.
    const runtimeImports = src
      .split('\n')
      .filter(line => /^\s*import\s+(?!type\b)/.test(line))
      .join('\n')
    assert.doesNotMatch(runtimeImports, /['"]three['"]/, `${rel} must not statically import three`)
    assert.doesNotMatch(runtimeImports, /reference-station\.ts/, `${rel} must not statically import demo station JSONs`)
    assert.doesNotMatch(runtimeImports, /store\.ts/, `${rel} must not statically import Zustand store/worker`)
    assert.doesNotMatch(runtimeImports, /boot\.tsx/, `${rel} must not statically import boot.tsx`)
    assert.doesNotMatch(runtimeImports, /SceneRenderer|render\/scene/, `${rel} must not statically import 3D renderer`)
  }
})

test('Web start screen, TopBar, AppShell, and boot wire full menu actions and return-to-menu flow', () => {
  const startSrc = readSrc('app/WebStartScreen.tsx')
  const settingsSrc = readSrc('app/StartScreenSettings.tsx')
  const creditsSrc = readSrc('app/StartScreenCredits.tsx')
  const mainSrc = readSrc('main.tsx')
  const bootSrc = readSrc('app/boot.tsx')
  const topBarSrc = readSrc('app/windows/topbar/TopBar.tsx')
  const appShellSrc = readSrc('app/windows/AppShell.tsx')

  assert.match(startSrc, /data-start-view="language"/)
  assert.match(startSrc, /data-start-action="continue"/)
  assert.match(startSrc, /data-start-action="new-station"/)
  assert.match(startSrc, /data-start-action="load-station"/)
  assert.match(startSrc, /data-start-action="view-demo"/)
  assert.match(startSrc, /data-start-action="settings"/)
  assert.match(startSrc, /data-start-action="credits"/)
  assert.match(startSrc, /<StartScreenCredits\b/)
  assert.match(startSrc, /webStartBackdrop/)
  assert.doesNotMatch(startSrc, /<canvas\b/, 'Web start menu does not mount a 3D canvas')

  assert.match(creditsSrc, /data-start-view="credits"/)
  assert.match(creditsSrc, /data-start-action="credits-back"/)
  assert.match(creditsSrc, /deepseek-chan\.webp/)
  assert.match(creditsSrc, /gpt-chan\.webp/)
  assert.match(creditsSrc, /claude-chan\.webp/)
  assert.match(creditsSrc, /gemini-chan\.webp/)
  assert.doesNotMatch(creditsSrc, /娘/)
  assert.doesNotMatch(creditsSrc, /-chan(?!\.webp)\b/)
  assert.doesNotMatch(creditsSrc, /start_credits_art/)
  for (const name of [
    'Erikaze',
    'Claude Opus 5.5',
    'Claude Sonnet 5.5',
    'DeepSeek V4',
    'DeepSeek V4.1 Flash',
    'DeepSeek V4.1 Flash 1017',
    'DeepSeek V4.1 Flash 1214',
    'Gemini Argon',
    'Gemini Carbon',
    'Gemini Helium',
    'Gemini Hydrogen',
    'Gemini Neon',
    'GPT-6.3 Astra',
    'GPT-6.2 Sol',
    'GPT-6.1 Terra',
    'GPT-6.1 Sol',
    'GPT-6 Sol',
    'GPT-6 Luna',
  ]) {
    assert.ok(creditsSrc.includes(name), `Credits include ${name}`)
  }

  assert.match(settingsSrc, /data-setting="graphics-quality"/)
  assert.match(settingsSrc, /data-setting="upscaling"/)
  assert.match(settingsSrc, /data-setting="audio-master"/)
  assert.match(settingsSrc, /data-setting="music-toggle"/)
  assert.match(settingsSrc, /onSyncPreferencesRef\.current\s*=\s*onSyncPreferences/, 'revertToSnapshot keeps callback in a ref so parent re-renders never trigger unmount revert')
  assert.match(startSrc, /gameMusic\.mount\(\)/, 'Web start screen mounts gameMusic so settings music preview works')
  assert.match(mainSrc, /shouldShowStartScreen\(/)
  assert.match(mainSrc, /import\('\.\/app\/boot\.tsx'\)/)
  assert.match(bootSrc, /dialogTestId="return-to-start"/)
  assert.match(bootSrc, /<WebStartScreen\b/)
  assert.match(topBarSrc, /onReturnToStartScreen/)
  assert.match(appShellSrc, /resolveEditorEscapeAction\(/)

  assert.equal(resolveEditorEscapeAction({
    hostCancelled: false,
    hasPickDraft: false,
    tool: 'select',
    hasSelection: false,
    canReturnToStart: true,
  }), 'return-to-start')
})
