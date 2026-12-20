// INTERNAL_REVIEW_ONLY. The motion samples use the local passenger catalogue.
// Read the right-handed bind mesh and local bone tracks from AnimePassengerTests.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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
const wardrobe = process.argv.find(option => option.startsWith('--outfits='))?.split('=')[1]
if (wardrobe) assert(['1', '4', '6'].includes(wardrobe))
const bases = !!wardrobe || process.argv.includes('--bases')
const data = readFileSync(resolve(root, 'unity/Library/AnimePassengers', wardrobe ? `outfits${wardrobe}.bin` : bases ? 'bases.bin' : 'study.bin'))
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

const version = int()
assert([2, 3, 4].includes(version), 'Record the current version of AnimePassengerTests first')
const people = array(int(), (_, index) => {
  const name = (bases ? ['LinWoman', 'JunMan', 'HaruBoy', 'YuiGirl'] : ['Lin', 'Jun', 'Haru', 'Mei'])[index]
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
    const ids = array(version >= 3 ? 4 : 3, int)
    const w = array(ids.length, float)
    assert(Math.abs(w.reduce((a, b) => a + b, 0) - 1) < .0001)
    const influences = new Map()
    ids.forEach((id, i) => {
      assert(id >= 0 && id < count && w[i] >= 0)
      if (w[i]) influences.set(id, (influences.get(id) ?? 0) + w[i])
    })
    for (const [id, weight] of influences) {
      joints.push(id)
      weights.push(weight)
    }
    for (let i = influences.size; i < 4; i++) {
      joints.push(0)
      weights.push(0)
    }
  }
  geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute(joints, 4))
  geometry.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4))
  const outfits = array(version >= 3 ? int() : 1, () => ({
    suffix: version >= 3 ? label() : '',
    indices: array(int(), int)
  }))
  const mesh = new T.SkinnedMesh(geometry, material)
  mesh.name = name
  mesh.userData = { rights: 'INTERNAL_REVIEW_ONLY', motion: 'Metro local passenger catalogue' }
  scene.add(mesh)
  scene.updateMatrixWorld(true)
  mesh.bind(new T.Skeleton(bones))
  return { scene, name, bones, animations: [], geometry, mesh, outfits, png, material }
})

// The articulated take uses the same interchange as the v2 wardrobe.
const articulated = people[0].bones.some(b => b.name === 'RightIndexMid')
if (bases) {
  assert.equal(people.length, wardrobe === '6' ? 2 : 4)
  const rig = people[0].bones.map(b => b.name)
  for (const person of people) {
    assert(articulated && person.png && person.outfits.length === 1, 'Record AnimePassengerTests.BaseModels first')
    const common = names => names.filter(name => !wardrobe || (!name.startsWith('Cloth') && name !== 'Satchel'))
    assert.deepEqual(common(person.bones.map(b => b.name)), common(rig))
  }
}
const out = resolve(root, '.preview/unity/anime-passengers', wardrobe ? 'streetwear' : bases ? 'bases' : articulated ? 'v3' : version >= 3 ? 'v2' : '')
mkdirSync(out, { recursive: true })
for (const person of people) {
  person.translations = version >= 4 ? array(int(), label) : ['Hips', 'LeftFoot', 'RightFoot']
  assert(person.translations.every(key => person.bones.some(b => b.name === key)))
}
const clips = int()
for (let i = 0; i < clips; i++) {
  const name = label(), duration = float(), steps = int()
  const times = array(steps + 1, (_, j) => duration * j / steps)
  const tracks = people.map(({ bones, translations }) => [
    ...translations.map(key =>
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
// Drop occluded regions and inactive clothing. The named variations reuse
// identical bind transforms, UV layout and motion samples.
function visibleGeometry(source, indices) {
  const geometry = new T.BufferGeometry()
  const remap = new Map()
  geometry.setIndex(indices.map(id => {
    assert(id >= 0 && id < source.attributes.position.count)
    if (!remap.has(id)) remap.set(id, remap.size)
    return remap.get(id)
  }))
  for (const [name, attr] of Object.entries(source.attributes)) {
    const values = new attr.array.constructor(remap.size * attr.itemSize)
    for (const [src, dst] of remap) {
      for (let k = 0; k < attr.itemSize; k++) {
        values[dst * attr.itemSize + k] = attr.array[src * attr.itemSize + k]
      }
    }
    geometry.setAttribute(name, new T.BufferAttribute(values, attr.itemSize))
  }
  return geometry
}

for (const { scene, name: actor, animations, geometry, mesh, outfits, material, png } of people) {
  if (png) {
    material.map = new T.Texture(await loadImage(png))
    material.map.colorSpace = T.SRGBColorSpace
    material.map.flipY = false
    material.map.needsUpdate = true
    if (articulated && !wardrobe) writeFileSync(resolve(out, actor + '-atlas.png'), png)
  }
  // Lead with a moving cycle in single-animation viewers.
  const walk = animations.findIndex(a => a.name === 'Walk')
  assert(walk >= 0)
  animations.unshift(...animations.splice(walk, 1))
  for (const { suffix, indices } of outfits) {
    const name = actor + suffix
    mesh.name = name
    mesh.geometry = visibleGeometry(geometry, indices)
    const vertices = mesh.geometry.attributes.position.count
    const glb = await new GLTFExporter().parseAsync(scene, { binary: true, animations })
    const report = await validator.validateBytes(new Uint8Array(glb), { maxIssues: 10 })
    assert.equal(report.issues.numErrors, 0, JSON.stringify(report.issues.messages))
    const loaded = await new GLTFLoader().parseAsync(glb, '')
    if (png) assert.equal(loaded.scene.getObjectByName(name).material.map.image.width, version >= 3 ? 4096 : 2048)
    assert.equal(loaded.animations.length, 49)
    for (const clip of loaded.animations) {
      assert(clip.tracks.every(t => t.values.every(Number.isFinite)), name + ' invalid pose in ' + clip.name)
      assert(clip.tracks.some(t => t.values.some((value, i) =>
        Math.abs(value - t.values[i % t.getValueSize()]) > .001)), name + ' static clip ' + clip.name)
    }
    assert.equal(loaded.scene.getObjectByName(name).geometry.attributes.position.count, vertices)
    writeFileSync(resolve(out, name + '.glb'), new Uint8Array(glb))
    console.log(name, { vertices, clips, warnings: report.issues.numWarnings })
  }
}

if (process.argv.includes('--movies')) {
  assert(version >= 3 && people[0].png, 'Record the fitted Wardrobe review first')
  const frames = resolve(root, 'unity/Library/AnimePassengers')
  if (bases) {
    for (const still of ['front', 'side', 'back', 'walk', 'idle', 'seat0', 'seat1', 'seat2', 'seat3']) {
      copyFileSync(resolve(frames, 'bases-' + still + '.png'), resolve(out, still + '.png'))
    }
    if (process.argv.includes('--hair')) {
      const hair = resolve(out, '../hair')
      mkdirSync(hair, { recursive: true })
      for (const view of ['front', 'angle', 'side', 'back']) {
        copyFileSync(resolve(frames, 'hair-' + view + '.png'), resolve(hair, view + '.png'))
      }
      execFileSync('ffmpeg', [
        '-v', 'error', '-y', '-framerate', '25', '-i', resolve(frames, 'hair-%03d.png'),
        '-frames:v', '168', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', '14',
        '-movflags', '+faststart', resolve(hair, 'Turnaround.mp4')
      ], { stdio: 'inherit' })
    }
  } else if (articulated) {
    for (const still of ['detail', 'nose', 'frontFace', 'handFront', 'handBack', 'handForward',
      'handPassing', 'base', 'mix', 'pullover', 'lin', 'linStride', 'fitted', 'fittedSide',
      'fittedLarge', 'fittedBack', 'walkRear', 'step0', 'step2', 'step6']) {
      copyFileSync(resolve(frames, still + '.png'), resolve(out, still + '.png'))
    }
  }
  function movie(name, sequences, fps = 50) {
    const stack = sequences.length === 1 ? '[0:v]null'
      : sequences.map((_, i) => `[${i}:v]`).join('') + 'hstack=inputs=' + sequences.length
    const inputs = sequences.flatMap(seq => ['-framerate', String(fps), '-i', resolve(frames, seq + '%02d.png')])
    execFileSync('ffmpeg', [
      '-v', 'error', '-y', ...inputs,
      '-filter_complex', `${stack},loop=loop=5:size=56:start=0,setpts=N/(${fps}*TB),format=yuv420p`,
      '-frames:v', '336', '-c:v', 'libx264', '-preset', 'veryfast', '-threads', '6', '-crf', '15',
      '-movflags', '+faststart', resolve(out, name + '.mp4')
    ], { stdio: 'inherit' })
  }
  if (bases) movie('Walk', ['bases-cycle'])
  else {
    movie('Walk', ['obliqueWalk', 'profileWalk', 'rearWalk'])
    if (articulated) movie('Hands', ['handAngle', 'handWalk'], 25)
    movie('Wardrobe', ['baseWalk', 'mixWalk', 'knitWalk'])
  }
}
