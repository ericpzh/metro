import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { passengerAssets } from '../scripts/passenger-assets.ts'
import { ANIME_META as meta } from '../src/render/animeCrowdMeta.ts'
import { parseAnimeClipsBinary, parseAnimeMeshPack } from '../src/render/animeCrowdAssets.ts'

const CROWD_DIR = new URL('../public/anime-crowd/', import.meta.url)
const LIMIT = 25 * 1024 * 1024

test('all baked anime-crowd binary packs and texture sheets stay strictly below Cloudflare Workers 25 MiB limit', () => {
  const files = [
    meta.clipsFile,
    meta.sharedTextures.hairRamp,
    meta.sharedTextures.bagAtlas,
    ...meta.outfitSheets,
    ...(meta.hairSheets ?? []),
    ...Object.values(meta.staffCitySheets),
    ...Object.values(meta.tiers).flatMap(t => [t.crowdFile, ...(t.hairsFile ? [t.hairsFile] : []), t.staffFile]),
  ]
  for (const rel of files) {
    const url = new URL(rel, CROWD_DIR)
    assert.ok(existsSync(url), `missing anime-crowd asset: ${rel}`)
    const size = statSync(url).size
    assert.ok(size > 0 && size < LIMIT, `${rel} (${(size / 1048576).toFixed(2)} MiB) must be < 25 MiB`)
  }
  const clips = parseAnimeClipsBinary(readFileSync(new URL(meta.clipsFile, CROWD_DIR)))
  assert.equal(clips.totalFrames, meta.totalFrames)
  assert.equal(clips.boneCount, meta.boneCount)
  assert.equal(clips.halfMatrices.length, meta.totalFrames * meta.boneCount * 12)

  for (const tierName of ['high', 'balanced', 'low']) {
    const tier = meta.tiers[tierName]
    const crowdPools = parseAnimeMeshPack(readFileSync(new URL(tier.crowdFile, CROWD_DIR)))
    const outfits = crowdPools[0]
    const [hairs, bags] = tier.hairsFile
      ? parseAnimeMeshPack(readFileSync(new URL(tier.hairsFile, CROWD_DIR)))
      : [crowdPools[1], crowdPools[2]]
    const [staff] = parseAnimeMeshPack(readFileSync(new URL(tier.staffFile, CROWD_DIR)))
    assert.equal(outfits.partCount, tier.outfits.parts)
    assert.equal(hairs.partCount, tier.hairs.parts)
    assert.equal(bags.partCount, tier.bags.parts)
    assert.equal(staff.partCount, tier.staff.parts)
  }
})

test('the production build rejects oversized assets and JavaScript chunks', () => {
  const plugin = passengerAssets()
  const context = { error(message) { throw new Error(message) } }
  const source = new Uint8Array(LIMIT)
  assert.throws(() => plugin.generateBundle.call(context, {}, {
    asset: { type: 'asset', fileName: 'at-limit.bin', source },
  }), /at-limit.bin.*smaller than 25 MiB/)
  plugin.generateBundle.call(context, {}, {
    asset: { type: 'asset', fileName: 'under-limit.bin', source: new Uint8Array(source.length - 1) },
  })
  assert.throws(() => plugin.generateBundle.call(context, {}, {
    asset: { type: 'asset', fileName: 'too-large.bin', source: new Uint8Array(source.length + 1) },
  }), /too-large.bin.*25 MiB/)
  assert.throws(() => plugin.generateBundle.call(context, {}, {
    chunk: { type: 'chunk', fileName: 'too-large.js', code: 'x'.repeat(source.length + 1) },
  }), /too-large.js.*25 MiB/)
})
