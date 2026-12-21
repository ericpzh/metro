// Unity desktop React UI bundle (`game/dist-unity-ui`) contract:
// guards against Three.js crowd/map payload leaks and checks bundled calligraphy fonts,
// module thumbnails, audio assets, and CSS shell rules.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { MODULE_OPTIONS } from '../../game/src/app/store/catalog.ts'
import { FINISH_THUMBNAILS, TUNNEL_LINING_THUMBNAILS } from '../../game/src/app/moduleThumbnailAssets.ts'

const repo = resolve(import.meta.dirname, '../..')

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walkFiles(full, out)
    else if (entry.isFile()) out.push(full)
  }
  return out.sort()
}

test('Unity desktop UI bundle excludes Three.js crowd/map payloads and ships valid calligraphy fonts, thumbnails, and CSS', () => {
  const build = spawnSync(
    process.platform === 'win32' ? 'cmd.exe' : 'npm',
    process.platform === 'win32'
      ? ['/d', '/s', '/c', 'npm --prefix game run build:unity-ui']
      : ['--prefix', 'game', 'run', 'build:unity-ui'],
    { cwd: repo, encoding: 'utf8', windowsHide: true },
  )
  assert.equal(build.status, 0, `build:unity-ui failed:\n${build.stdout}\n${build.stderr}`)

  const distDir = join(repo, 'game/dist-unity-ui')
  const manifestPath = join(distDir, '.vite/manifest.json')
  assert.equal(existsSync(manifestPath), true, 'dist-unity-ui/.vite/manifest.json must exist')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const entry = manifest['src/unity-ui/main.tsx']
  assert.ok(entry?.file, 'manifest must expose src/unity-ui/main.tsx entry')
  assert.match(entry.file, /^assets\/(station|main)-.*\.js$/)
  const cssFile = manifest['style.css']?.file ?? entry.css?.[0]
  assert.ok(cssFile, 'manifest must expose a single combined stylesheet')

  const files = walkFiles(distDir)
  const relPaths = files.map(f => relative(distDir, f).replaceAll('\\', '/'))
  assert.ok(!relPaths.some(p => /passenger-.*\.bin$/.test(p)), 'Three.js passenger binary chunks leaked into Unity UI')
  assert.ok(!relPaths.some(p => /beijing-map|chengdu-map|shanghai-map/.test(p)), 'Three.js city line maps leaked into Unity UI')

  const fontRoot = join(repo, 'game/src/assets/fonts/calligraphy')
  const sourceFonts = readdirSync(fontRoot, { withFileTypes: true })
    .filter(e => e.isFile() && e.name.endsWith('.ttf'))
    .map(e => e.name)
  const packedFonts = relPaths.filter(p => /^assets\/.*\.ttf$/.test(p))
  assert.equal(packedFonts.length, sourceFonts.length, `Unity UI calligraphy font count mismatch (${packedFonts.length} vs ${sourceFonts.length})`)
  for (const fontRel of packedFonts) {
    const bytes = readFileSync(join(distDir, fontRel))
    const sig = bytes.subarray(0, 4).toString('hex')
    assert.ok(sig === '00010000' || sig === '4f54544f' || sig === '74727565', `${fontRel} must have a valid TTF/OTF header (got ${sig})`)
  }

  for (const rel of relPaths) {
    if (/^assets\/.*\.ttf$/.test(rel)) continue
    const bytes = readFileSync(join(distDir, rel))
    assert.ok(bytes.byteLength < 10 * 1024 * 1024, `Unity UI asset unexpectedly large (${bytes.byteLength} bytes): ${rel}`)
  }

  const pngMagic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  assert.ok(MODULE_OPTIONS.length > 0, 'Expected MODULE_OPTIONS catalogue entries')
  for (const id of [...MODULE_OPTIONS.map(o => o.id), ...Object.values(TUNNEL_LINING_THUMBNAILS), ...Object.values(FINISH_THUMBNAILS)]) {
    const sourcePath = join(repo, 'game/public/module-thumbnails', `${id}.png`)
    assert.equal(existsSync(sourcePath), true, `Missing module thumbnail for Unity UI: ${id}.png`)
    const bytes = readFileSync(sourcePath)
    assert.deepEqual(bytes.subarray(0, 8), pngMagic, `${id}.png must be a valid PNG`)
  }

  const audioRoot = join(repo, 'game/public/audio')
  const audioFiles = walkFiles(audioRoot)
  assert.ok(audioFiles.length > 0, 'Expected game/public/audio assets staged for Unity desktop UI')

  const css = readFileSync(join(distDir, cssFile), 'utf8')
  assert.match(css, /#unity-container[\s\S]*z-index:\s*15/)
  assert.match(css, /pointer-events:\s*none/)
})
