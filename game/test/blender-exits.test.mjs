import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { CITY_STYLE_IDS } from '../src/sim/cityStyles.ts'
import { resolveBlenderExitSlug } from '../src/render/blenderExits.ts'

const REPO = resolve(import.meta.dirname, '..', '..')
const PROMOTED_PATH = resolve(REPO, 'unity/asset-recipes/blender-exits-promoted.json')
const WEB_MANIFEST_PATH = resolve(REPO, 'game/public/exits/manifest.json')
const UNITY_MODELS_DIR = resolve(REPO, 'unity/Assets/StationDesigner/Generated/Models')

test('resolveBlenderExitSlug maps every city style and bay count to a promoted Blender exit', () => {
  const promoted = JSON.parse(readFileSync(PROMOTED_PATH, 'utf8'))
  const webManifest = JSON.parse(readFileSync(WEB_MANIFEST_PATH, 'utf8'))
  assert.equal(Object.keys(promoted.parts).length, 30)
  assert.equal(Object.keys(webManifest.parts).length, 30)

  for (const city of CITY_STYLE_IDS) {
    for (const covered of [true, false]) {
      for (const bays of [1, 2, 3, 4]) {
        const { slug } = resolveBlenderExitSlug(city, covered, bays)
        assert.ok(promoted.parts[slug], `${city} covered=${covered} bays=${bays} -> ${slug} missing from promoted manifest`)
        assert.ok(webManifest.parts[slug], `${slug} missing from web manifest`)
      }
    }
  }
})

test('all 30 promoted Blender exit models have .blend sources, Unity GLBs, Web Draco tiers, and pass Low/High LOD budgets', () => {
  const promoted = JSON.parse(readFileSync(PROMOTED_PATH, 'utf8'))
  const webManifest = JSON.parse(readFileSync(WEB_MANIFEST_PATH, 'utf8'))

  for (const [slug, entry] of Object.entries(promoted.parts)) {
    assert.ok(existsSync(resolve(REPO, entry.blend)), `missing blend source ${entry.blend}`)
    const unityGlb = resolve(UNITY_MODELS_DIR, entry.file)
    assert.ok(existsSync(unityGlb), `missing Unity GLB ${unityGlb}`)
    assert.ok(existsSync(`${unityGlb}.meta`), `missing Unity GLB meta ${unityGlb}.meta`)

    const webEntry = webManifest.parts[slug]
    assert.ok(webEntry, `missing web manifest entry for ${slug}`)
    for (const tier of ['high', 'balanced', 'low']) {
      const webGlb = resolve(REPO, 'game/public/exits', tier, entry.file)
      assert.ok(existsSync(webGlb), `missing Web Draco GLB ${webGlb}`)
      assert.ok(webEntry.tiers[tier].bytes > 0 && webEntry.tiers[tier].bytes < 25 * 1024 * 1024)
    }
    const ratio = webEntry.tiers.low.triangles / webEntry.tiers.high.triangles
    assert.ok(ratio <= 0.5, `${slug}: Low/High ratio ${(ratio * 100).toFixed(1)}% exceeds 50% target`)

    // Verify Unity GLB keeps exit-threshold node and basis anchors
    const buf = readFileSync(unityGlb)
    const jLen = buf.readUInt32LE(12)
    const j = JSON.parse(buf.subarray(20, 20 + jLen).toString('utf8'))
    const names = new Set((j.nodes || []).map(n => n.name))
    assert.ok(names.has('exit-threshold'), `${slug}: Unity GLB missing exit-threshold node`)
    for (const anchor of ['AxisX', 'Front', 'Up', 'Approach']) {
      assert.ok(names.has(anchor), `${slug}: Unity GLB missing basis anchor ${anchor}`)
    }
    if (slug.startsWith('city-exit-hangzhou-')) {
      assert.equal([...names].some(n => n && n.startsWith('exit-eave-lining')), false,
        `${slug}: opaque eave lining must be removed under Hangzhou glass roof`)
    }
    if (slug.startsWith('exit-uncovered-')) {
      assert.equal([...names].some(n => n && (n.startsWith('exit-open-portal-') || n.startsWith('exit-shutter-box'))), false,
        `${slug}: uncovered exit must not carry the freestanding front portal frame`)
      assert.ok(names.has('exit-sign-board'), `${slug}: uncovered exit missing rear exit-sign-board`)
      const signNode = (j.nodes || []).find(n => n.name === 'exit-entrance-sign')
      assert.ok(signNode && signNode.translation && signNode.translation[1] < -5.0 && signNode.translation[2] < 1.5,
        `${slug}: uncovered exit-entrance-sign must sit on the rear guardrail`)
    }
  }
})

test('exit sign plates keep upright UVs (vTop=1, vBot=0) and Web blenderExits keeps CanvasTexture flipY=true', () => {
  const promoted = JSON.parse(readFileSync(PROMOTED_PATH, 'utf8'))
  const readVec = (gltf, bin, accIdx) => {
    const acc = gltf.accessors[accIdx]
    const bv = gltf.bufferViews[acc.bufferView]
    const off = (bv.byteOffset || 0) + (acc.byteOffset || 0)
    const comps = acc.type === 'VEC3' ? 3 : 2
    const stride = bv.byteStride || comps * 4
    const out = []
    for (let i = 0; i < acc.count; i++) {
      const row = []
      for (let c = 0; c < comps; c++) row.push(bin.readFloatLE(off + i * stride + c * 4))
      out.push(row)
    }
    return out
  }

  let checkedSigns = 0
  for (const [slug, entry] of Object.entries(promoted.parts)) {
    const buf = readFileSync(resolve(UNITY_MODELS_DIR, entry.file))
    const jLen = buf.readUInt32LE(12)
    const gltf = JSON.parse(buf.subarray(20, 20 + jLen).toString('utf8'))
    const bin = buf.subarray(20 + jLen + 8)
    for (const node of gltf.nodes || []) {
      if (node.mesh === undefined) continue
      const n = (node.name || '').toLowerCase()
      if (!n.includes('entrance-sign') && !n.includes('rooftop-front-sign') &&
          !n.includes('rooftop-side-sign') && !n.includes('nanjing-portal-live-label')) continue
      const prim = gltf.meshes[node.mesh].primitives[0]
      const pos = readVec(gltf, bin, prim.attributes.POSITION)
      const uv = readVec(gltf, bin, prim.attributes.TEXCOORD_0)
      let minZ = Infinity
      let maxZ = -Infinity
      for (const p of pos) {
        if (p[2] < minZ) minZ = p[2]
        if (p[2] > maxZ) maxZ = p[2]
      }
      let topV = 0, topN = 0, botV = 0, botN = 0
      for (let i = 0; i < pos.length; i++) {
        if (pos[i][2] >= maxZ - 1e-3) { topV += uv[i][1]; topN++ }
        if (pos[i][2] <= minZ + 1e-3) { botV += uv[i][1]; botN++ }
      }
      assert.ok(topN > 0 && botN > 0, `${slug}/${node.name}: degenerate vertical sign`)
      assert.ok(topV / topN > 0.9, `${slug}/${node.name}: expected vTop≈1, got ${(topV / topN).toFixed(3)}`)
      assert.ok(botV / botN < 0.1, `${slug}/${node.name}: expected vBot≈0, got ${(botV / botN).toFixed(3)}`)
      checkedSigns++
    }
  }
  assert.ok(checkedSigns >= 34, `expected >= 34 primary sign plates across 30 exits, checked ${checkedSigns}`)

  const loaderSrc = readFileSync(resolve(REPO, 'game/src/render/blenderExits.ts'), 'utf8')
  assert.equal(/flipY\s*=\s*false/.test(loaderSrc), false,
    'blenderExits.ts must keep CanvasTexture default flipY=true so vTop=1 samples canvas top y=0')
})

test('SceneRenderer async Blender exit upgrade re-applies level slicing and section clipping', () => {
  const rendererSrc = readFileSync(resolve(REPO, 'game/src/render/scene/SceneRenderer.ts'), 'utf8')
  const start = rendererSrc.indexOf('this.unsubBlenderExits = subscribeBlenderExits(')
  assert.ok(start >= 0, 'expected subscribeBlenderExits hook in SceneRenderer.ts')
  const block = rendererSrc.slice(start, start + 1400)
  assert.ok(block.includes('this.ctx.levelKey = \'\''), 'async exit upgrade must invalidate levelKey before applyLevel')
  assert.ok(block.includes('this.level.applyLevel()'), 'async exit upgrade must re-apply level slicing so upper/ground modules stay hidden on underground floors')
  assert.ok(block.includes('this.sectionSys.applyClip()'), 'async exit upgrade must preserve active section clipping')
  assert.equal(block.includes('this.modules.syncBatches()'), false,
    'async exit upgrade should let LevelSystem.applyLevel() sync batches after slicing instead of calling syncBatches() on unsliced roots')
})
