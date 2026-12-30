import { shots, camera, framesFor, preRoll } from './plan.mjs'
import { edit } from './edit.mjs'
import { connectUnityCapture, resolveUnityExe } from '../demo-video/unity-capture.mjs'
import { resolve } from 'node:path'
import { homedir } from 'node:os'
import { parseArgs } from 'node:util'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const { values } = parseArgs({ options: {
  save: { type: 'string', default: resolve(homedir(), 'Downloads/西塱.metro.json') },
  exe: { type: 'string', default: '.preview/unity/StationDesigner.exe' },
  output: { type: 'string', default: '.preview/xilang-video' },
  proof: { type: 'boolean' }, fps: { type: 'string', default: '60' },
  plan: { type: 'boolean' }, edit: { type: 'boolean' },
} })
const output = resolve(values.output)
assert([values.plan, values.proof, values.edit].filter(Boolean).length <= 1, 'Select only one mode')
const proof = values.proof
const width = proof ? 960 : 2560, height = proof ? 540 : 1440
const fps = Number(values.fps)
assert([30, 60].includes(fps))
mkdirSync(output, { recursive: true })
const json = (name, data) => writeFileSync(resolve(output, name), JSON.stringify(data, null, 2) + '\n')
const plan = { preRoll, simSpeed: 1, seconds: shots.at(-1).end, shots }
if (!values.edit) json('timeline.json', plan)
if (values.plan) {
  console.table(shots.map(({ start, end, mode, cue }) => ({ start, end, mode, cue })))
  process.exit(0)
}

async function capture() {
  const exePath = resolveUnityExe(values.exe)
  const document = readFileSync(values.save, 'utf8')
  const saveHash = createHash('sha256').update(document).digest('hex')
  const { call, close } = await connectUnityCapture({ exePath, language: 'zh', width, height, output })
  const report = { saveHash, exePath, width, height, fps, ...plan, checkpoints: [] }
  try {
    report.station = await call('openDocument', { document, sourceId: 'xilang', waitArtwork: true, publishToUi: false })
    assert.equal(report.station.station, '西塱')
    await call('setPresentation', {
      quality: 'ultra', upscaling: 'native', hideUi: true, hideUiCanvas: true, gridVisible: false,
      hideGround: false, hideRoof: false, hideWalls: false, autoCeiling: false, showLevels: false, cutaway: false,
    })
    const warm = await call('simFastForward', {
      minSimSeconds: preRoll, maxSimSeconds: preRoll, stepSimSeconds: 1, pauseAfter: false,
    })
    assert(warm.matched)
    // The host reports the last whole tick. Fractional time drives interpolated poses.
    async function checkpoint(id, elapsed) {
      const state = await call('query')
      console.log(id, elapsed, state.simTime, state.population, new Date().toISOString())
      assert(state.playing && state.simSpeed === 1 && state.simTime - warm.simTime === Math.floor(elapsed),
        'Unexpected simulation clock at ' + id)
      assert.deepEqual(state.errors, [])
      report.checkpoints.push({ id, elapsed, state })
    }
    const settings = { width, height, compositeUi: false }
    // An interrupted retake must leave the previous complete take available for --edit.
    const pending = resolve(output, 'clean.partial.mp4')
    if (!proof) await call('capture.start', { ...settings, outputMp4: pending, fps, crf: 16 })
    let level, elapsed = 0
    for (const [i, shot] of shots.entries()) {
      if (level !== shot.level) {
        level = shot.level
        await call('setPresentation', { activeLevel: level })
      }
      await call('setCamera', { ...camera(shot, 0), aspect: width / height })
      await checkpoint(shot.id, elapsed)
      if (proof) {
        for (let j = 0; j < 5; j++) {
          const local = (shot.end - shot.start) * j / 4
          const delta = shot.start + local - elapsed
          if (delta > 0.0001) await call('simFastForward', {
            minSimSeconds: delta, maxSimSeconds: delta + 1e-10, stepSimSeconds: delta + 1e-10,
          })
          elapsed = shot.start + local
          await call('setCamera', { ...camera(shot, local), aspect: width / height })
          const name = 'proof-' + String(i + 1).padStart(2, '0') + '-' + j + '.png'
          await call('capture.still', { ...settings, path: resolve(output, name) })
        }
      } else {
        for (const frame of framesFor(shot, fps)) await call('capture.frame', frame)
        elapsed = shot.end
      }
    }
    if (!proof) {
      report.recording = await call('capture.finish')
      assert.equal(report.recording.frames, plan.seconds * fps)
    }
    await checkpoint('end', plan.seconds)
    if (!proof) renameSync(pending, resolve(output, 'clean.mp4'))
    json(proof ? 'proof.json' : 'capture.json', report)
  } finally {
    await close()
  }
}
if (!values.edit) await capture()
if (!proof) await edit(output, plan)
