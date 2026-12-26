import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { ANIME_META as meta } from '../src/render/animeCrowdMeta.ts'
import { parseAnimeMeshPack } from '../src/render/animeCrowdAssets.ts'
import { generateAnimePassenger } from '../src/render/animePeopleGenerator.ts'

const CROWD_DIR = new URL('../public/anime-crowd/', import.meta.url)

test('anime game pack provenance matches model/public/anime-people/manifest.json', () => {
  const manifestText = readFileSync(new URL('../../model/public/anime-people/manifest.json', import.meta.url), 'utf8')
  const sha = createHash('sha256').update(manifestText).digest('hex')
  assert.equal(meta.sourceSha256, sha, 'manifest.json changed: run npm run bake:anime-game (or npm run sync:anime-people)')
  assert.match(meta.recipeSha256, /^[a-f0-9]{64}$/)
  assert.equal(meta.rights, 'ORIGINAL_PROCEDURAL')
})

test('flared skirt outfits retain SeatedDrape deltas and hat outfits pair with hat-compressed hair', () => {
  const [outfits] = parseAnimeMeshPack(readFileSync(new URL(meta.tiers.high.crowdFile, CROWD_DIR)))
  const drapedIndices = meta.outfits.flatMap((o, idx) => (o.hasDrape ? [idx] : []))
  assert.ok(drapedIndices.length > 0, 'flared skirt outfits carry ANPM v2 SeatedDrape morph deltas')

  for (const idx of drapedIndices) {
    const vStart = outfits.partVertexOffsets[idx]
    const vEnd = idx + 1 < outfits.partCount ? outfits.partVertexOffsets[idx + 1] : outfits.totalVertices
    let nonZero = 0
    for (let v = vStart; v < vEnd; v++) {
      const o = v * 16
      if (outfits.vertices[o + 3] !== 0 || outfits.vertices[o + 7] !== 0 || outfits.vertices[o + 10] !== 0) nonZero++
    }
    assert.ok(nonZero > 10, `${meta.outfits[idx].body}/${meta.outfits[idx].outfitId} has real SeatedDrape vertex deltas`)
  }

  // Verify hat outfits get hat-compressed hair and all 35 decoupled outfits (Daywear + Streetwear) support modular bags
  let sawHat = 0, sawDaywearBag = 0, sawStreetwear = 0, sawStreetwearBag = 0
  const defById = new Map(meta.outfitDefs.map(d => [d.id, d]))
  for (let id = 0; id < 2000; id++) {
    const spec = generateAnimePassenger(id)
    const def = defById.get(spec.outfitId)
    if (def.hasHat) {
      sawHat++
      assert.equal(meta.hairs[spec.hairIndex].hatCompressed, true, 'hat outfits pair with hat-compressed hair')
    }
    if (def.kind === 'streetwear') {
      sawStreetwear++
      assert.equal(def.supportsBags, true, 'decoupled Blender streetwear supports modular bags')
      assert.notEqual(def.bagColorHex.toLowerCase(), '#ffffff', 'streetwear bag tint is harmonized')
      if (spec.bagIndex >= 0) sawStreetwearBag++
    } else if (spec.bagIndex >= 0) {
      sawDaywearBag++
    }
  }
  assert.ok(sawHat > 0 && sawDaywearBag > 0 && sawStreetwear > 0 && sawStreetwearBag > 0)
})
