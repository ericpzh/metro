import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildGpuMeshPool, parseAnimeMeshPack, animeCrowdAssets } from '../src/render/animeCrowdAssets.ts'
import { passengerMesh } from '../src/render/passengerModel.ts'
import { updatePassengerDraws } from '../src/render/passengerDraws.ts'

test('Web compaction keeps faces that can open with joint, weight, prop or drape changes', () => {
  const vertices = new Int16Array(3 * 16)
  vertices[32] = 42
  const pool = { partCount: 1, totalVertices: 3, maxCorners: 3, vertices,
    partVertexOffsets: Uint32Array.of(0), partTriangleCounts: Uint32Array.of(1), indices: Uint16Array.of(0,1,2) }
  for (const lane of [0,1,2,3,7,10,11,12,13,14,15,4,8]) {
    vertices[lane] = 1
    const gpu = buildGpuMeshPool(pool)
    assert.equal(gpu.drawCorners[0], lane === 4 || lane === 8 ? 0 : 3)
    gpu.dispose()
    vertices[lane] = 0
  }
})

for (const tier of ['high', 'balanced', 'low']) {
  test(tier + ' crowd preserves active instances and trims only collapsed or padded corners', t => {
    const load = name => parseAnimeMeshPack(readFileSync(new URL('../public/anime-crowd/meshes-' + tier + '-' + name + '.bin', import.meta.url)))
    const [outfits] = load('crowd'), [hairs,bags] = load('hairs'), [staff] = load('staff')
    const pools = { outfits, hairs, bags, staff }
    const gpu = {}
    t.mock.method(animeCrowdAssets, 'getCrowdTier', () => gpu)
    t.mock.method(animeCrowdAssets, 'getStaffTier', () => gpu)
    let before = 0, after = 0, removed = 0
    for (const [kind,key] of Object.entries({outfit:'outfits', hair:'hairs', bag:'bags', staff:'staff'})) {
      const pool = pools[key]
      const { drawCorners, indexTex, maxCorners } = gpu[key] = buildGpuMeshPool(pool)
      const mesh = passengerMesh(pool.partCount, tier, kind)
      const attrs = ['animePart','animeTile','passengerActivity','passengerPose']
      let src = 0
      for (let p = 0; p < pool.partCount; p++) {
        const row = p * maxCorners
        let cursor = row
        const end = src + pool.partTriangleCounts[p] * 3
        const offset = pool.partVertexOffsets[p]
        const match = (i,j) => {
          const a = (offset + pool.indices[i])*16, b = (offset + pool.indices[j])*16
          return [0,1,2,3,7,10,11,12,13,14,15].every(k => pool.vertices[a+k] === pool.vertices[b+k])
        }
        for (; src < end; src += 3) {
          if (match(src,src+1) || match(src+1,src+2) || match(src,src+2)) { removed++; continue }
          for (let k = 0; k < 3; k++) assert.equal(indexTex.image.data[cursor++],pool.indices[src+k])
        }
        assert.equal(cursor-row,drawCorners[p])
        for (; cursor < row+maxCorners; cursor++) assert.equal(indexTex.image.data[cursor],indexTex.image.data[row+maxCorners-1])
        for (const [j,name] of attrs.entries()) mesh.geometry.attributes[name].setXYZW(p,p,j,p+j,7-p)
        mesh.instanceMatrix.array[p*16+12] = p
        mesh.instanceColor.setXYZ(p,p,1,2)
      }
      mesh.count = pool.partCount
      updatePassengerDraws(mesh)
      const seen = new Set()
      assert.equal(mesh.layers.mask,0)
      assert.equal(mesh.children.length,4)
      for (const draw of mesh.children) {
        const corners = draw.geometry.drawRange.count
        before += draw.count * maxCorners / 3
        after += draw.count * corners / 3
        for (let i = 0; i < draw.count; i++) {
          const p = draw.geometry.attributes.animePart.getX(i)
          assert.ok(corners >= drawCorners[p] && corners <= maxCorners)
          seen.add(p)
          for (const name of attrs) {
            assert.deepEqual(draw.geometry.attributes[name].array.slice(i*4,i*4+4),mesh.geometry.attributes[name].array.slice(p*4,p*4+4))
          }
          assert.equal(draw.instanceMatrix.array[i*16+12],p)
          assert.equal(draw.instanceColor.getX(i),p)
        }
      }
      assert.equal(seen.size,pool.partCount)
      mesh.count = 1
      updatePassengerDraws(mesh)
      assert.equal(mesh.layers.mask,1)
      assert.equal(mesh.geometry.drawRange.count,drawCorners[0])
      assert.ok(mesh.children.every(draw => !draw.visible))
      mesh.dispose()
      assert.equal(mesh.children.length,0)
      mesh.geometry.dispose()
      mesh.material.dispose()
      gpu[key].dispose()
    }
    assert.ok(after < before)
    t.diagnostic(JSON.stringify({tier,before,after,removed}))
  })
}
