import test from 'node:test'
import assert from 'node:assert/strict'
import { serialize } from '../src/persistence/save.ts'
import { emptyStation } from '../src/data/reference-station.ts'
import { toState } from '../src/build/model.ts'

const messages = []
const originalWorker = globalThis.Worker
test.before(() => {
  globalThis.Worker = class {
    postMessage(msg) {
      messages.push(msg)
    }
  }
})
test.after(() => {
  globalThis.Worker = originalWorker
})

const { useStore, initSim } = await import('../src/app/store.ts')

test('loading a save, demo save, new station, or exploded view stops the simulation clock', () => {
  const saved = serialize(toState(emptyStation('Saved')))

  // Opening a save file while playing must stop the clock in both store and worker.
  useStore.getState().setPlaying(true)
  assert.equal(useStore.getState().playing, true)
  messages.length = 0
  useStore.getState().loadFromText(saved)
  assert.equal(useStore.getState().playing, false, 'loadFromText stops playing in store')
  const openInit = messages.find(m => m.type === 'init')
  assert.ok(openInit, 'loadFromText posts init to worker')
  assert.equal(openInit.playing, false, 'loadFromText starts worker paused')

  // Loading a demo save while playing must stop the clock.
  useStore.getState().setPlaying(true)
  assert.equal(useStore.getState().playing, true)
  messages.length = 0
  useStore.getState().loadReference('zoo')
  assert.equal(useStore.getState().playing, false, 'loadReference stops playing in store')
  const demoInit = messages.find(m => m.type === 'init')
  assert.ok(demoInit, 'loadReference posts init to worker')
  assert.equal(demoInit.playing, false, 'loadReference starts worker paused')

  // Starting a new station while playing must stop the clock.
  useStore.getState().setPlaying(true)
  messages.length = 0
  useStore.getState().newStation()
  assert.equal(useStore.getState().playing, false, 'newStation stops playing in store')
  const newInit = messages.find(m => m.type === 'init')
  assert.ok(newInit, 'newStation posts init to worker')
  assert.equal(newInit.playing, false, 'newStation starts worker paused')

  // Direct initSim (e.g. autosave restore) while playing must stop the clock.
  useStore.setState({ playing: true })
  messages.length = 0
  initSim(emptyStation('Autosave'), 1)
  assert.equal(useStore.getState().playing, false, 'initSim stops playing in store')
  const bootInit = messages.find(m => m.type === 'init')
  assert.ok(bootInit, 'initSim posts init to worker')
  assert.equal(bootInit.playing, false, 'initSim starts worker paused')

  // Opening exploded view while playing must pause the simulation clock.
  useStore.getState().setPlaying(true)
  assert.equal(useStore.getState().playing, true)
  messages.length = 0
  useStore.getState().setExplodedView(true)
  assert.equal(useStore.getState().explodedView, true)
  assert.equal(useStore.getState().playing, false, 'setExplodedView(true) stops playing in store')
  const pauseControl = messages.find(m => m.type === 'control')
  assert.ok(pauseControl, 'setExplodedView(true) sends control pause to worker')
  assert.equal(pauseControl.playing, false, 'setExplodedView(true) pauses worker clock')
  useStore.getState().setExplodedView(false)
})
