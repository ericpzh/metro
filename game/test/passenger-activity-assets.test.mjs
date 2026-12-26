import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { ANIME_META as meta } from '../src/render/animeCrowdMeta.ts'
import { parseAnimeClipsBinary, parseAnimeMeshPack } from '../src/render/animeCrowdAssets.ts'
import { passengerActivityOffset } from '../src/render/passengerActivities.ts'
import { PassengerPanels, stairFrames } from '../src/render/passengerContact.ts'
import { activityStopPlaces } from '../src/sim/activityStops.ts'
import { buildModule } from '../src/render/models.ts'
import { passengerActivityClip } from '../src/render/passengerModel.ts'

const CROWD_DIR = new URL('../public/anime-crowd/', import.meta.url)
const clips = parseAnimeClipsBinary(readFileSync(new URL(meta.clipsFile, CROWD_DIR)))

function boneTranslation(frame, bone) {
  const o = (frame * clips.boneCount + bone) * 12
  return [
    THREE.DataUtils.fromHalfFloat(clips.halfMatrices[o + 3]),
    THREE.DataUtils.fromHalfFloat(clips.halfMatrices[o + 7]),
    THREE.DataUtils.fromHalfFloat(clips.halfMatrices[o + 11]),
  ]
}

test('clips.bin covers all 4 bodies x 46 Unity clips plus 2 adult bodies x 14 staff work clips with finite matrices', () => {
  assert.equal(clips.boneCount, 50)
  assert.equal(clips.totalFrames, meta.totalFrames)
  for (let i = 0; i < clips.halfMatrices.length; i++) {
    assert.ok(Number.isFinite(THREE.DataUtils.fromHalfFloat(clips.halfMatrices[i])), `non-finite matrix entry at ${i}`)
  }

  for (const body of meta.bodies) {
    assert.equal(Object.keys(body.clips).length, 46, `${body.key} has all 46 Unity clips`)
    for (const [name, c] of Object.entries(body.clips)) {
      assert.ok(c.startFrame >= 0 && c.startFrame + c.frames <= clips.totalFrames, `${body.key}/${name} in bounds`)
    }
    // Walk clip actually moves limbs relative to Idle
    const idleStart = body.clips.Idle.startFrame
    const walkMid = body.clips.Walk.startFrame + 6
    let moved = 0
    for (let b = 5; b <= 18; b++) {
      const a = boneTranslation(idleStart, b), m = boneTranslation(walkMid, b)
      if (Math.hypot(a[0] - m[0], a[1] - m[1], a[2] - m[2]) > 0.02) moved++
    }
    assert.ok(moved >= 4, `${body.key} Walk moves legs and arms`)
  }

  for (const adult of ['woman', 'man']) {
    assert.equal(Object.keys(meta.staffClips[adult]).length, 14)
    for (const clipName of meta.staffClipNames) {
      const sc = meta.staffClips[adult][clipName]
      assert.ok(sc.startFrame >= 0 && sc.startFrame + sc.frames <= clips.totalFrames)
      assert.ok(sc.duration > 0)
    }
  }
})

test('seated activities emit valid pelvis drop offsets and SeatedDrape weights for all 4 bodies', () => {
  for (let bi = 0; bi < meta.bodies.length; bi++) {
    const out = [0, 0, 0]
    passengerActivityOffset(1, 5, 1, out, bi)
    assert.ok(out[1] < -0.04 && out[1] > -0.6, `body ${bi} Sit pelvis drop=${out[1]}`)
    const act = passengerActivityClip(bi, 1, 5, 0)
    assert.ok(act[3] > 1.5 && act[3] <= 2.01, `body ${bi} Sit drives SeatedDrape weight (${act[3]})`)
    const qr = passengerActivityClip(bi, 5, 2, 1)
    assert.equal(qr[3], 3.0, 'QR gate tap uses upper-body walking overlay mode')
  }
})

test('baked payment pads reach each gate panel and stay parallel at contact', () => {
  const [outfits] = parseAnimeMeshPack(readFileSync(new URL(meta.tiers.high.crowdFile, CROWD_DIR)))
  for (const [body, definition] of meta.bodies.entries()) {
    const part = meta.outfits.findIndex(o => o.body === definition.key)
    for (const modern of [false, true]) for (const kind of [5, 6]) for (const hand of [1, 2]) {
      const mode = (kind === 5 ? 4 : 6) + hand - 1
      const [frame] = passengerActivityClip(body, kind, 2, hand, undefined, modern)
      const bone = hand === 1 ? 17 : 13
      const offset = (frame * clips.boneCount + bone) * 12
      const matrix = new THREE.Matrix3().set(...[0,1,2,4,5,6,8,9,10].map(i =>
        THREE.DataUtils.fromHalfFloat(clips.halfMatrices[offset + i])))
      const normal = (modern ? new THREE.Vector3(0, .540, -.191)
        : kind === 5 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, .170, -.232)).normalize()
      // BoxGeometry's -Y face starts after +X, -X and +Y (four vertices each).
      let start = outfits.partVertexOffsets[part]
      const end = outfits.partVertexOffsets[part + 1] ?? outfits.totalVertices
      while (start < end && outfits.vertices[start * 16 + 15] !== -mode) start++
      assert.ok(start + 15 < end)
      const face = new THREE.Vector3().fromArray(outfits.vertices, (start + 12) * 16 + 4)
        .applyMatrix3(matrix).normalize()
      // Reconstruct the pad from the exported box rather than assuming
      // the wrist origin is the antenna or top of the phone.
      const point = i => new THREE.Vector3().fromArray(outfits.vertices, (start + i) * 16).divideScalar(4096)
      const centre = new THREE.Vector3()
      for (let i = 0; i < 24; i++) centre.add(point(i))
      centre.divideScalar(24)
      const axis = point(16).add(point(17)).add(point(18)).add(point(19)).multiplyScalar(.25).sub(centre).normalize()
      const pad = centre.addScaledVector(axis, kind === 5 ? .058 : .021)
        .applyMatrix3(matrix).add(new THREE.Vector3(...boneTranslation(frame, bone)))
      const height = modern ? (kind === 5 ? .98528 : 1.03181) : (kind === 5 ? .688 : .845)
      const target = new THREE.Vector3(hand === 2 ? .44 : -.44, height, .24).addScaledVector(normal, kind === 5 ? .08 : .016)
      assert.ok(pad.distanceTo(target) < .002, [body, modern, kind, hand, pad.distanceTo(target)].join(' '))
      assert.ok(face.dot(normal) < -.99999, [body, modern, kind, hand, face.dot(normal)].join(' '))
    }
  }
})

test('stair cycles wrap at the same physical tread on each floor and stay inside the palette', () => {
  for (const [i, body] of meta.bodies.entries()) for (const down of [false, true]) {
    const a = [], b = []
    const { start, frames } = body.stairs
    const base = start + (down ? frames : 0)
    stairFrames(i, -4, down, a)
    stairFrames(i, -4 + (down ? -1 : 1) / 3 - (down ? -1 : 1) * 1e-5, down, b)
    assert.deepEqual(a.slice(0, 2), [base, base + 1])
    assert.deepEqual(b.slice(0, 2), [base + frames - 1, base])
    assert.ok(b[2] > .99 && b[0] < clips.totalFrames)
  }
})

test('machine stance reaches the model screen and keypad at every rotation', () => {
  const panels = new PassengerPanels()
  for (const rot of [0, 1, 2, 3]) for (const variant of ['tvm', 'compact', 'wide']) {
    const ticket = variant === 'tvm'
    const mod = { id: 'stop', type: ticket ? 'tvm' : 'vending', x: 2, y: -3, z: -5, rot, cfg: ticket ? {} : { variant } }
    const modules = [mod]
    const mats = new Proxy({}, { get: (o, key) => (o[key] ??= new THREE.MeshStandardMaterial()) })
    const data = { name: '', cells: [], lines: [], modules }
    const model = buildModule(mod, { data, mats, tvmScreenFace: () => mats.screen, tvmMarqueeFace: () => mats.screen })
    model.updateMatrixWorld(true)
    const box = new THREE.Box3()
    model.traverse(mesh => { if (mesh.name === (ticket ? 'tvm-screen' : 'keypad-button')) box.expandByObject(mesh) })
    assert.ok(!box.isEmpty())
    const centre = box.getCenter(new THREE.Vector3())
    const [stop] = activityStopPlaces(mod, modules)
    for (const child of [false, true]) for (const hand of [1, 2]) {
      const pos = { x: stop.x, y: stop.y, z: mod.z + 1 }
      const { yaw } = panels.align(modules, pos, stop.activity, 2, hand, child)
      const lateral = (hand === 1 ? -1 : 1) * (ticket ? .10 : .12)
      const forward = ticket ? .42 : (child ? .38 : .41) + .006
      const x = pos.x - Math.sin(yaw) * lateral + Math.cos(yaw) * forward
      const y = pos.y + Math.cos(yaw) * lateral + Math.sin(yaw) * forward
      assert.ok(Math.hypot(centre.x - x, centre.y - y) < .002, [variant, rot, x, y, centre.x, centre.y].join(' '))
    }
  }
})
