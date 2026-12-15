import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { addStationLights } from '../src/render/scene/lightRig.ts'
import { outdoorDaylight, skyIntensity } from '../src/render/scene/systems/SkySystem.ts'
import { cloneState, toState } from '../src/build/model/State.ts'
import { parse, serialize } from '../src/persistence/save.ts'
import { normalizeSkyStyle, SKY_STYLES } from '../src/sim/skyStyles.ts'

const HOUR = 3600

test('outdoor lights dim at dusk and can restore their daytime intensities', () => {
  const scene = new Scene()
  const setDaylight = addStationLights(scene)
  const noon = scene.children.map(light => light.intensity)
  setDaylight(outdoorDaylight(18 * HOUR))
  const dusk = scene.children.map(light => light.intensity)
  setDaylight(outdoorDaylight(0))
  scene.children.forEach((light, index) => {
    assert.ok(dusk[index] < noon[index] && dusk[index] > light.intensity)
    assert.ok(light.intensity < noon[index] / 10)
  })
  setDaylight(outdoorDaylight(12 * HOUR))
  assert.deepEqual(scene.children.map(light => light.intensity), noon)
})

test('sky style survives cloning and save/reopen, with clouds for legacy saves', () => {
  const legacy = toState({ name: 'Station', seed: 1, cells: [], modules: [], lines: [] })
  for (const skyStyle of SKY_STYLES) {
    const saved = serialize(cloneState({ ...legacy, skyStyle }))
    const opened = parse(saved)
    assert.ok(opened.ok)
    assert.equal(opened.state.skyStyle, skyStyle)
  }
  const opened = parse(serialize(legacy))
  assert.ok(opened.ok)
  assert.equal(normalizeSkyStyle(opened.state.skyStyle), 'clouds')
})

test('sky has bright days, dark nights and gradual dawn/dusk', () => {
  const noon = skyIntensity(12 * HOUR)
  const midnight = skyIntensity(0)
  assert.equal(noon, 1)
  assert.ok(midnight > 0 && midnight < noon / 20, 'cloud silhouettes remain faintly visible at night')
  assert.equal(skyIntensity(23 * HOUR), midnight)
  for (const hour of [5.25, 5.5, 6, 6.5, 6.75]) {
    assert.ok(skyIntensity((hour - .01) * HOUR) < skyIntensity(hour * HOUR), 'dawn brightens gradually')
    assert.ok(skyIntensity((hour + 12 - .01) * HOUR) > skyIntensity((hour + 12) * HOUR), 'dusk darkens gradually')
  }
})

test('sky follows SIM time across midnight, backwards seeks and multiple days', () => {
  for (const hour of [0, 5.5, 6, 12, 17.5, 18.5, 23.99]) {
    const expected = skyIntensity(hour * HOUR)
    for (const day of [-2, -1, 0, 1, 12]) {
      assert.ok(Math.abs(skyIntensity((day * 24 + hour) * HOUR) - expected) < 1e-10)
    }
  }
  const paused = skyIntensity(18 * HOUR)
  skyIntensity(12 * HOUR)
  assert.equal(skyIntensity(18 * HOUR), paused, 'seeking back restores the same sky')
  assert.equal(skyIntensity(24 * HOUR - 1), skyIntensity(24 * HOUR), 'no midnight flash')
})
