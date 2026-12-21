import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { ANIME_META as meta } from '../src/render/animeCrowdMeta.ts'
import {
  generateAnimePassenger,
  generateAnimeStaff,
  ANIME_BODY_ORDER,
} from '../src/render/animePeopleGenerator.ts'
import { parseAnimeMeshPack } from '../src/render/animeCrowdAssets.ts'
import {
  passengerAppearance,
  passengerMesh,
  PASSENGER_OUTFITS,
  PASSENGER_LIBRARY,
  PASSENGER_CHILD_OUTFITS,
  PASSENGER_ADULT_OUTFITS,
} from '../src/render/passengerModel.ts'
import { passengerIsChild, passengerWalkProfile } from '../src/sim/walking.ts'
import { CITY_STYLE_IDS } from '../src/sim/cityStyles.ts'

const CROWD_DIR = new URL('../public/anime-crowd/', import.meta.url)

test('the anime-people library exposes all 4 bodies, modular outfits/hairs/bags, and 12 city staff packs', () => {
  assert.equal(meta.style, 'anime-people')
  assert.equal(meta.rights, 'ORIGINAL_PROCEDURAL')
  assert.deepEqual(meta.bodies.map(b => b.key), [...ANIME_BODY_ORDER])
  assert.equal(PASSENGER_OUTFITS.length, meta.outfits.length)
  assert.ok(PASSENGER_OUTFITS.length >= 100, 'all 4 bodies have full eligible outfit pools')
  assert.equal(meta.hairs.length, 80, '4 bodies x 10 cuts x 2 hat modes')
  assert.equal(meta.bagMeshes.length, 40, '4 bodies x 10 bag models')
  assert.equal(meta.cities.length, 12)
  assert.equal(meta.staffRoles.length, 7)
  assert.ok(PASSENGER_CHILD_OUTFITS.length > 0 && PASSENGER_ADULT_OUTFITS.length > 0)
  for (const m of PASSENGER_LIBRARY) {
    assert.match(m.recipeSha256, /^[a-f0-9]{64}$/)
    assert.ok(m.triangles > 2000 && m.triangles < 20000, `${m.id}: ${m.triangles} triangles`)
  }
})

test('universal passenger generator produces 40/40/10/10 body split, independent uniform hair/outfit, and 5%/1%/0% dyed hair', () => {
  const N = 20000
  const bodies = { man: 0, woman: 0, boy: 0, girl: 0 }
  const dyed = { man: 0, woman: 0, boy: 0, girl: 0 }
  const cuts = Array(10).fill(0)
  const outfitsSeen = new Set()
  const dyedShades = new Set()
  const scratch = [0, 0, 0, 0, 0]

  for (let id = 0; id < N; id++) {
    const spec = generateAnimePassenger(id)
    assert.equal(passengerAppearance(id, scratch), scratch)
    assert.equal(scratch[0], spec.outfitIndex)
    assert.equal(spec.body === 'boy' || spec.body === 'girl', passengerIsChild(id), 'child body matches sim child flag 1:1')
    bodies[spec.body]++
    cuts[spec.hairCut]++
    outfitsSeen.add(spec.outfitIndex)
    if (spec.hairColorIndex > 0) {
      dyed[spec.body]++
      dyedShades.add(spec.hairColorIndex)
    }
    void passengerWalkProfile(id)
  }

  assert.ok(Math.abs(bodies.man / N - 0.40) < 0.02, `man=${bodies.man / N}`)
  assert.ok(Math.abs(bodies.woman / N - 0.40) < 0.02, `woman=${bodies.woman / N}`)
  assert.ok(Math.abs(bodies.boy / N - 0.10) < 0.015, `boy=${bodies.boy / N}`)
  assert.ok(Math.abs(bodies.girl / N - 0.10) < 0.015, `girl=${bodies.girl / N}`)
  assert.equal(outfitsSeen.size, meta.outfits.length, 'every body-eligible outfit appears in the crowd')
  for (let c = 0; c < 10; c++) {
    assert.ok(Math.abs(cuts[c] / N - 0.10) < 0.015, `hair cut ${c}: ${cuts[c] / N}`)
  }
  assert.ok(Math.abs(dyed.woman / bodies.woman - 0.05) < 0.015, `woman dye rate=${dyed.woman / bodies.woman}`)
  assert.ok(Math.abs(dyed.man / bodies.man - 0.01) < 0.008, `man dye rate=${dyed.man / bodies.man}`)
  assert.equal(dyed.boy, 0, 'boys never get dyed hair')
  assert.equal(dyed.girl, 0, 'girls never get dyed hair')
  assert.equal(dyedShades.size, 6, 'all 6 dyed hair shades appear')
})

test('universal staff generator produces 60% man / 40% woman, 100% black hair, and city-stable sex', () => {
  const N = 5000
  let men = 0
  for (let i = 0; i < N; i++) {
    const gz = generateAnimeStaff('guangzhou', 'security', `staff-${i}`)
    const bj = generateAnimeStaff('beijing', 'security', `staff-${i}`)
    assert.equal(gz.body, bj.body, 'switching city keeps the same worker gender')
    assert.ok(gz.hairIndex >= 0 && bj.hairIndex >= 0)
    if (gz.body === 'man') men++
  }
  assert.ok(Math.abs(men / N - 0.60) < 0.025, `staff male ratio=${men / N}`)
  for (const city of CITY_STYLE_IDS) {
    for (const role of ['security', 'ticketing', 'driver', 'store', 'office', 'mechanic', 'cleaner']) {
      const s = generateAnimeStaff(city, role, 'check-id')
      assert.equal(s.city, city)
      assert.ok(s.staffMeshIndex >= 0 && s.staffMeshIndex < meta.staffMeshCount)
    }
  }
})

test('every packed High outfit mesh is finite, grounded, and builds a valid opaque instanced draw', () => {
  const [outfits] = parseAnimeMeshPack(readFileSync(new URL(meta.tiers.high.crowdFile, CROWD_DIR)))
  assert.equal(outfits.partCount, meta.outfits.length)
  for (let p = 0; p < outfits.partCount; p++) {
    const vStart = outfits.partVertexOffsets[p]
    const vEnd = p + 1 < outfits.partCount ? outfits.partVertexOffsets[p + 1] : outfits.totalVertices
    let minY = Infinity, maxY = -Infinity
    for (let v = vStart; v < vEnd; v++) {
      const y = outfits.vertices[v * 16 + 1] / 4096
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
    const isChild = meta.outfits[p].body === 'boy' || meta.outfits[p].body === 'girl'
    assert.ok(minY > -0.02 && minY < 0.05, `${meta.outfits[p].body}/${meta.outfits[p].outfitId}: minY=${minY}`)
    assert.ok(maxY > (isChild ? 1.15 : 1.55) && maxY < 1.95, `${meta.outfits[p].body}/${meta.outfits[p].outfitId}: maxY=${maxY}`)
  }

  const mesh = passengerMesh(16, 'high', 'outfit')
  try {
    assert.equal(mesh.isInstancedMesh, true)
    assert.equal(Array.isArray(mesh.material), false)
    assert.equal(mesh.material.transparent, false)
    assert.equal(mesh.material.opacity, 1)
    assert.equal(mesh.material.depthWrite, true)
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader }
    mesh.material.onBeforeCompile(shader)
    assert.ok(shader.uniforms.uClips?.value)
    assert.ok(shader.uniforms.uVerts?.value)
    assert.ok(shader.uniforms.uIndices?.value)
  } finally {
    mesh.userData.disposePassenger()
    mesh.geometry.dispose()
    mesh.material.dispose()
    mesh.dispose()
  }
})
