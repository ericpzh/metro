import assert from 'node:assert/strict'
import test from 'node:test'
import { camera, framesFor, preRoll, shots } from './plan.mjs'

test('Xilang keeps one continuous minute across both drones, halls and all four lines', () => {
  assert.equal(preRoll, 264)
  assert.equal(shots[0].mode, 'drone')
  assert.equal(shots.at(-1).mode, 'drone')
  assert.deepEqual(shots.filter(s => s.mode === 'walk').map(s => s.id),
    ['entrance-a', 'gates', 'line-1', 'line-10', 'line-22', 'island', 'guangfo-hall', 'guangfo'])
  assert.equal(shots.at(-1).end, 60)
  assert.equal(new Set(shots.map(s => s.id)).size, shots.length)
})

for (const fps of [30, 60]) test('1× offline frames and stable camera paths at ' + fps + ' fps', () => {
  let count = 0, clock = 0
  for (const shot of shots) {
    assert.equal(shot.start, count / fps)
    assert.deepEqual(camera(shot, 0).position, shot.from[0])
    let previous
    for (const frame of framesFor(shot, fps)) {
      assert(!frame.compositeUi)
      assert(Math.abs(frame.simDeltaSeconds - 1 / fps) < 1e-9)
      clock += frame.simDeltaSeconds
      count++
      const { position, target, fov } = frame.camera
      assert(fov >= 30 && fov <= 75)
      assert(Math.hypot(...position.map((v, i) => v - target[i])) > 4)
      if (previous && shot.mode === 'walk') {
        const speed = fps * Math.hypot(...position.map((v, i) => v - previous[i]))
        assert(speed > 1.3 && speed < 1.7, shot.id)
      }
      previous = position
    }
    assert.equal(count / fps, shot.end)
    assert.equal(Math.floor(clock), Math.floor(shot.end))
  }
  assert.equal(count, fps * 60)
  assert(Math.abs(clock - 60) < 1e-8)
})
