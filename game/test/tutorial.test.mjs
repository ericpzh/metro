import test from 'node:test'
import assert from 'node:assert/strict'
import { readTutorialPreference, writeTutorialPreference, TUTORIAL_STORAGE_KEY, TUTORIAL_STEPS, tutorialAutoDisabled, tutorialStepsFor } from '../src/app/windows/tutorial/steps.ts'
import { messages } from '../src/sim/i18n/messages.ts'
import { useStore } from '../src/app/store.ts'
import { createStationSlice } from '../src/app/store/slices/StationSlice.ts'
import { createViewSlice } from '../src/app/store/slices/ViewSlice.ts'
import { createSimSlice } from '../src/app/store/slices/SimSlice.ts'

test('startup is an empty station at ground level, ready to build', () => {
  // Own the initial slice state: the one-process runner shares the live store
  // with suites that have already loaded and edited their own stations.
  const args = [() => {}, () => ({}), {}]
  const { station, past } = createStationSlice(...args)
  const { activeZ } = createViewSlice(...args)
  const { playing } = createSimSlice(...args)
  assert.deepEqual(station.cells, [])
  assert.deepEqual(station.modules, [])
  assert.deepEqual(station.lines, [])
  assert.equal(activeZ, station.levelBase)
  assert.equal(playing, false)
  assert.equal(past.length, 0)
})

test('tutorial progress and opt-out survive storage without touching the station', () => {
  const values = new Map()
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
  const document = useStore.getState().station
  assert.deepEqual(readTutorialPreference(storage), { step: 0, hidden: false })
  writeTutorialPreference(storage, { step: 8, hidden: true })
  assert.deepEqual(readTutorialPreference(storage), { step: 8, hidden: true })
  writeTutorialPreference(storage, { step: TUTORIAL_STEPS.length - 1, hidden: false })
  assert.deepEqual(readTutorialPreference(storage), { step: TUTORIAL_STEPS.length - 1, hidden: false })
  assert.equal(useStore.getState().station, document)
})

test('corrupt, stale or blocked storage does not prevent onboarding', () => {
  for (const value of ['bad JSON', 'null', '{}', '{"step":-1}', '{"step":999}', '{"step":2.5}', '{"step":"3","hidden":"true"}']) {
    assert.deepEqual(readTutorialPreference({ getItem: () => value }), { step: 0, hidden: false }, value)
  }
  const blocked = { getItem() { throw new Error('blocked') }, setItem() { throw new Error('full') } }
  assert.deepEqual(readTutorialPreference(blocked), { step: 0, hidden: false })
  assert.doesNotThrow(() => writeTutorialPreference(blocked, { step: 3, hidden: true }))
  assert.equal(TUTORIAL_STORAGE_KEY, 'metro-game.tutorial.v1')
})

test('benchmark routes auto-disable the tutorial, including trailing slashes and English', () => {
  for (const path of ['/game/benchmark', '/game/benchmark/', '/game/benchmark/en', '/benchmark']) {
    assert.equal(tutorialAutoDisabled(path), true, path)
  }
  for (const path of ['/game/', '/game/en/', '/game/benchmark-results', '/game/lab']) {
    assert.equal(tutorialAutoDisabled(path), false, path)
  }
})

test('every tutorial step has both languages and a spotlight target', () => {
  for (const step of TUTORIAL_STEPS) {
    assert.ok(step.targets.length)
    for (const key of [step.title, step.body]) {
      assert.ok(messages[key].zh.trim(), `${key}: Chinese`)
      assert.ok(messages[key].en.trim(), `${key}: English`)
    }
  }
  const moveStep = TUTORIAL_STEPS[0]
  assert.equal(moveStep.title, 'tutorial_move')
  assert.deepEqual(moveStep.keys, ['W', 'A', 'S', 'D', 'Shift', 'Alt'])
  assert.match(messages.tutorial_move_body.zh, /Shift/)
  assert.match(messages.tutorial_move_body.zh, /Alt/)
  assert.match(messages.tutorial_move_body.en, /Shift/)
  assert.match(messages.tutorial_move_body.en, /Alt/)
})

test('desktop Unity executable omits the browser-only GPU step and clamps stale saved indices', () => {
  const browserSteps = tutorialStepsFor({ desktop: false })
  const desktopSteps = tutorialStepsFor({ desktop: true })
  assert.equal(browserSteps.at(-1)?.title, 'tutorial_gpu')
  assert.equal(desktopSteps.length, browserSteps.length - 1)
  assert.equal(desktopSteps.at(-1)?.title, 'tutorial_examples')
  assert.equal(desktopSteps.some((step) => step.title === 'tutorial_gpu'), false)

  for (const steps of [browserSteps, desktopSteps]) {
    const cityIndex = steps.findIndex((step) => step.title === 'tutorial_city_style')
    const examplesIndex = steps.findIndex((step) => step.title === 'tutorial_examples')
    assert.ok(cityIndex >= 0, 'city style step is present')
    assert.equal(cityIndex, examplesIndex - 1, 'city style step immediately precedes example stations step')
    assert.deepEqual(steps[cityIndex].targets, ['[data-tutorial="city-style"]'])
  }

  const storage = { getItem: () => JSON.stringify({ step: browserSteps.length - 1, hidden: false }) }
  assert.deepEqual(readTutorialPreference(storage, browserSteps.length), { step: browserSteps.length - 1, hidden: false })
  assert.deepEqual(readTutorialPreference(storage, desktopSteps.length), { step: 0, hidden: false })
})
