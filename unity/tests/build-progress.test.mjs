import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  createBuildProgress,
  createUnityLogTailer,
  formatDuration,
  renderBar,
} from '../../tools/unity-desktop/build-progress.mjs'

test('formatDuration and renderBar handle edge cases', () => {
  assert.equal(formatDuration(0), '0s')
  assert.equal(formatDuration(12_500), '12s')
  assert.equal(formatDuration(184_000), '3m04s')
  assert.equal(formatDuration(3_725_000), '1h02m05s')

  assert.equal(renderBar(0, 10), '[░░░░░░░░░░]')
  assert.equal(renderBar(50, 10), '[█████░░░░░]')
  assert.equal(renderBar(100, 10), '[██████████]')
  assert.equal(renderBar(150, 10), '[██████████]')
  assert.equal(renderBar(-10, 10), '[░░░░░░░░░░]')
})

test('createBuildProgress writes TTY updates and non-TTY lines', () => {
  const chunks = []
  const stream = {
    columns: 120,
    write(s) { chunks.push(s) },
  }
  const bar = createBuildProgress({ totalSteps: 5, isTTY: true, stream })
  bar.setStage(1, 'Step One', 10)
  bar.update(55, 'compiling')
  bar.finish('Done')

  const joined = chunks.join('')
  assert.match(joined, /\[1\/5\] Step One/)
  assert.match(joined, /55%/)
  assert.match(joined, /compiling/)
  assert.match(joined, /100%\s+Done/)

  const logLines = []
  const nonTty = createBuildProgress({ totalSteps: 5, isTTY: false, stream: { write: s => logLines.push(s) } })
  nonTty.setStage(4, 'Building', 10, 'starting Unity')
  nonTty.update(12, 'small change') // throttled
  nonTty.update(25, 'bigger jump') // emitted (>=10%)
  nonTty.finish('Done')
  assert.equal(logLines.length, 3)
  assert.match(logLines[0], /10%/)
  assert.match(logLines[1], /25%.*bigger jump/)
  assert.match(logLines[2], /100%.*Done/)
})

test('createUnityLogTailer parses shaders, variants, size stats, and cleanup incrementally', () => {
  const dir = mkdtempSync(join(tmpdir(), 'metro-build-prog-'))
  const logFile = join(dir, 'build.log')
  const events = []
  const tailer = createUnityLogTailer(logFile, ev => events.push(ev), { pollMs: 60_000 })
  try {
    writeFileSync(logFile, [
      'Compiling shader "Metro/Station Finish"',
      '    [120s] 24 / 128 variants ready',
      '    [240s] 87 / 128 variants ready',
    ].join('\n') + '\n', 'utf8')
    tailer.readNew()

    appendFileSync(logFile, [
      '***Player size statistics***',
      'SpriteAtlasDatabase::Cleanup',
    ].join('\n') + '\n', 'utf8')
    tailer.readNew()

    assert.equal(events.length, 5)
    assert.equal(events[0].shader, 'Metro/Station Finish')
    assert.equal(events[1].done, 24)
    assert.equal(events[1].total, 128)
    assert.equal(events[2].done, 87)
    assert.equal(events[3].phase, 'size-stats')
    assert.equal(events[4].phase, 'cleanup')
    assert.ok(events[2].fraction > events[1].fraction)
    assert.ok(events[4].fraction > events[3].fraction)
  } finally {
    tailer.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
