import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { ANIME_META as meta } from '../src/render/animeCrowdMeta.ts'
import { parseAnimeClipsBinary, parseAnimeMeshPack } from '../src/render/animeCrowdAssets.ts'
import { passengerActivityOffset } from '../src/render/passengerActivities.ts'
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

test('baked payment faces stay parallel to each gate panel at contact', () => {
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
      assert.ok(face.dot(normal) < -.99999, [body, modern, kind, hand, face.dot(normal)].join(' '))
    }
  }
})
