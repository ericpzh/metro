// INTERNAL_REVIEW_ONLY. The motion samples use the local passenger catalogue.
// Read the right-handed bind mesh and local bone tracks from AnimePassengerTests.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createCanvas, Image, loadImage } from '@napi-rs/canvas'
import validator from 'gltf-validator'
import * as T from '../../model/node_modules/three/build/three.module.js'
import { GLTFExporter } from '../../model/node_modules/three/examples/jsm/exporters/GLTFExporter.js'
import { GLTFLoader } from '../../model/node_modules/three/examples/jsm/loaders/GLTFLoader.js'

// Use the same headless canvas backing for glTF image export and import.
globalThis.self = globalThis
globalThis.HTMLImageElement = Image
globalThis.document = { createElement: () => createCanvas(1, 1) }
globalThis.createImageBitmap = async blob => loadImage(Buffer.from(await blob.arrayBuffer()))
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend()
  }
}

const root = resolve(import.meta.dirname, '../..')
const out = resolve(root, '.preview/unity/anime-passengers')
mkdirSync(out, { recursive: true })
const data = readFileSync(resolve(root, 'unity/Library/AnimePassengers/study.bin'))
let offset = 0
const int = () => data.readInt32LE((offset += 4) - 4)
const float = () => data.readFloatLE((offset += 4) - 4)
const array = (length, read) => Array.from({ length }, read)
function label() {
  const length = data[offset++] // BinaryWriter short ASCII names
  assert(length < 128)
  const start = offset
  offset += length
  return data.toString('utf8', start, offset)
}

assert.equal(int(), 2, 'Record the current version of AnimePassengerTests first')
const people = array(int(), (_, index) => {
  const name = ['Lin', 'Jun', 'Haru', 'Mei'][index]
  const scene = new T.Scene()
  const bones = []
  const count = int()
  for (let j = 0; j < count; j++) {
    const bone = new T.Bone()
    bone.name = label()
    const parent = int()
    bone.position.set(float(), float(), float())
    const owner = parent < 0 ? scene : bones[parent]
    owner.add(bone)
    bones.push(bone)
  }
  const geometry = new T.BufferGeometry()
  const vertices = int()
  geometry.setAttribute('position', new T.Float32BufferAttribute(array(vertices * 3, float), 3))
  const material = new T.MeshBasicMaterial({ side: T.DoubleSide })
  let png
  if (data[offset++]) {
    const length = int()
    png = data.subarray(offset, offset + length)
    offset += length
    geometry.setAttribute('uv', new T.Float32BufferAttribute(array(vertices * 2, float), 2))
  } else {
    geometry.setAttribute('color', new T.Float32BufferAttribute(array(vertices * 3, float), 3))
    material.vertexColors = true
  }
  const joints = [], weights = []
  for (let j = 0; j < vertices; j++) {
    const ids = array(3, int)
    const w = array(3, float)
    joints.push(...ids.map((id, i) => w[i] ? id : 0), 0)
    weights.push(...w, 0)
  }
  geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute(joints, 4))
  geometry.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4))
  geometry.setIndex(array(int(), int))
  const mesh = new T.SkinnedMesh(geometry, material)
  mesh.name = name
  mesh.userData = { rights: 'INTERNAL_REVIEW_ONLY', motion: 'Metro local passenger catalogue' }
  scene.add(mesh)
  scene.updateMatrixWorld(true)
  mesh.bind(new T.Skeleton(bones))
  return { scene, name, bones, animations: [], vertices, png, material }
})

const clips = int()
for (let i = 0; i < clips; i++) {
  const name = label(), duration = float(), steps = int()
  const times = array(steps + 1, (_, j) => duration * j / steps)
  const tracks = people.map(({ bones }) => [
    ...['Hips', 'LeftFoot', 'RightFoot'].map(key =>
      new T.VectorKeyframeTrack(key + '.position', times, new Float32Array(times.length * 3))),
    ...bones.map(b => new T.QuaternionKeyframeTrack(b.name + '.quaternion', times, new Float32Array(times.length * 4)))
  ])
  for (let j = 0; j <= steps; j++) {
    for (const person of tracks) {
      for (const track of person) {
        const size = track.getValueSize()
        for (let k = 0; k < size; k++) track.values[j * size + k] = float()
      }
    }
  }
  people.forEach(({ animations }, j) => animations.push(new T.AnimationClip(name, duration, tracks[j])))
}
assert.equal(offset, data.length)
for (const { scene, name, animations, vertices, material, png } of people) {
  if (png) {
    material.map = new T.Texture(await loadImage(png))
    material.map.colorSpace = T.SRGBColorSpace
    material.map.flipY = false
    material.map.needsUpdate = true
  }
  // Lead with a moving cycle in single-animation viewers.
  const walk = animations.findIndex(a => a.name === 'Walk')
  assert(walk >= 0)
  animations.unshift(...animations.splice(walk, 1))
  const glb = await new GLTFExporter().parseAsync(scene, { binary: true, animations })
  const report = await validator.validateBytes(new Uint8Array(glb), { maxIssues: 10 })
  assert.equal(report.issues.numErrors, 0, JSON.stringify(report.issues.messages))
  const loaded = await new GLTFLoader().parseAsync(glb, '')
  if (png) assert.equal(loaded.scene.getObjectByName(name).material.map.image.width, 2048)
  assert.equal(loaded.animations.length, 49)
  for (const clip of loaded.animations) {
    assert(clip.tracks.some(t => t.values.some((value, i) =>
      Math.abs(value - t.values[i % t.getValueSize()]) > .001)), name + ' static clip ' + clip.name)
  }
  assert.equal(loaded.scene.getObjectByName(name).geometry.attributes.position.count, vertices)
  writeFileSync(resolve(out, name + '.glb'), new Uint8Array(glb))
  console.log(name, { vertices, clips, warnings: report.issues.numWarnings })
}
