// Export independent Balanced and Low GLB models for Unity by running every
// family exporter directly against Web's native 3-tier builders (`METRO_MODEL_DETAIL`).
//
// Usage:
//   node tools/unity-assets/export-model-tiers.mjs [unity/Build/model-tiers] [--tiers balanced,low] [--only advert,fixture]
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'

const args = process.argv.slice(2)
const positional = args.filter((a, i) => !a.startsWith('--') && !['--tiers', '--only', '--jobs'].includes(args[i - 1]))
const outRoot = resolve(positional[0] ?? 'unity/Build/model-tiers')
const tiersFlag = args.indexOf('--tiers')
const TIERS = (tiersFlag >= 0 ? args[tiersFlag + 1] : 'balanced,low').split(',').filter(Boolean)
const onlyFlag = args.indexOf('--only')
const ONLY = onlyFlag >= 0 ? new Set(args[onlyFlag + 1].split(',').filter(Boolean)) : null
const jobsFlag = args.indexOf('--jobs')
const JOBS = Math.max(1, Number(jobsFlag >= 0 ? args[jobsFlag + 1] : 4) || 4)

const EXPORTERS = [
  { name: 'advert', script: 'export-advert.mjs' },
  { name: 'barrier', script: 'export-barrier.mjs' },
  { name: 'bench', script: 'export-bench.mjs' },
  { name: 'bin', script: 'export-bin.mjs' },
  { name: 'buildings', script: 'export-buildings.mjs' },
  { name: 'canopy', script: 'export-canopy.mjs' },
  { name: 'cctv', script: 'export-cctv.mjs' },
  { name: 'city-busstops', script: 'export-city-busstops.mjs' },
  { name: 'civic', script: 'export-civic.mjs' },
  { name: 'civic-ref', script: 'export-civic.mjs', extraArgs: ['--reference-cities'] },
  { name: 'concourse', script: 'export-concourse.mjs' },
  { name: 'display', script: 'export-display.mjs' },
  { name: 'display-recharge', script: 'export-display.mjs', extraArgs: ['--recharge-only'] },
  { name: 'exit', script: 'export-exit.mjs' },
  { name: 'fitout', script: 'export-fitout.mjs' },
  { name: 'fixture', script: 'export-fixture.mjs' },
  { name: 'formations', script: 'export-formations.mjs' },
  { name: 'glass', script: 'export-glass.mjs' },
  { name: 'hanger', script: 'export-hanger.mjs' },
  { name: 'lawns', script: 'export-lawns.mjs' },
  { name: 'light', script: 'export-light.mjs' },
  { name: 'monitor', script: 'export-monitor.mjs' },
  { name: 'opening', script: 'export-opening.mjs' },
  { name: 'printed', script: 'export-printed.mjs' },
  { name: 'retail', script: 'export-retail.mjs' },
  { name: 'script', script: 'export-script.mjs' },
  { name: 'shelf', script: 'export-shelf.mjs' },
  { name: 'sidewalks', script: 'export-sidewalks.mjs' },
  { name: 'signals', script: 'export-signals.mjs' },
  { name: 'stair', script: 'export-stair.mjs' },
  { name: 'streetlamp', script: 'export-streetlamp.mjs' },
  { name: 'structure', script: 'export-structure.mjs' },
  { name: 'transit', script: 'export-transit.mjs' },
  { name: 'trees', script: 'export-trees.mjs' },
  { name: 'vehicle', script: 'export-vehicle.mjs' },
  { name: 'wayfinding', script: 'export-wayfinding.mjs' },
  { name: 'wayfinding-ref', script: 'export-wayfinding.mjs', extraArgs: ['--reference-cities'] },
  { name: 'wayside', script: 'export-wayside.mjs' },
].filter(e => !ONLY || ONLY.has(e.name))

async function collectGlbs(dir, out = []) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) await collectGlbs(full, out)
    else if (entry.name.toLowerCase().endsWith('.glb')) out.push(full)
  }
  return out
}

function runExporter(exporter, tier, workDir) {
  return new Promise(resolveRun => {
    const scriptPath = resolve('tools/unity-assets', exporter.script)
    const extra = [
      ...(exporter.extraArgs ?? []),
      ...(exporter.script === 'export-formations.mjs' || exporter.script === 'export-vehicle.mjs' ? ['--detail', tier] : []),
    ]
    const child = spawn(process.execPath, [scriptPath, workDir, ...extra], {
      env: { ...process.env, METRO_MODEL_DETAIL: tier },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', d => { stdout += d })
    child.stderr.on('data', d => { stderr += d })
    child.on('close', code => {
      resolveRun({ exporter: exporter.name, tier, code, stdout, stderr, workDir })
    })
  })
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const idx = next++
      results[idx] = await fn(items[idx])
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker))
  return results
}

const canonicalDir = resolve('unity/Assets/StationDesigner/Generated/Models')
const canonicalGlbs = new Set((await readdir(canonicalDir)).filter(f => f.toLowerCase().endsWith('.glb')))
const summary = { outRoot, tiers: {} }

for (const tier of TIERS) {
  const tierDir = join(outRoot, tier)
  const runsDir = join(outRoot, '_runs', tier)
  await rm(runsDir, { recursive: true, force: true })
  await mkdir(tierDir, { recursive: true })
  await mkdir(runsDir, { recursive: true })

  console.log(`\n=== Exporting ${tier} tier (${EXPORTERS.length} families, concurrency=${JOBS}) ===`)
  const results = await runPool(EXPORTERS, JOBS, async exporter => {
    const workDir = join(runsDir, exporter.name)
    await mkdir(workDir, { recursive: true })
    const res = await runExporter(exporter, tier, workDir)
    const glbs = await collectGlbs(workDir)
    for (const glb of glbs) {
      await copyFile(glb, join(tierDir, basename(glb)))
    }
    const status = res.code === 0 ? `OK (${glbs.length} glbs)` : `FAIL (exit ${res.code})`
    console.log(`  [${tier}] ${exporter.name.padEnd(16)} ${status}`)
    if (res.code !== 0) {
      const tail = (res.stderr || res.stdout).trim().split('\n').slice(-6).join('\n    ')
      console.error(`    ${tail}`)
    }
    return { name: exporter.name, ok: res.code === 0, code: res.code, glbs: glbs.map(g => basename(g)), error: res.code === 0 ? null : (res.stderr || res.stdout).trim().slice(-600) }
  })

  // Overlay any promoted Blender 5.3 train parts so full tier rebuilds never
  // clobber Blender-authored train LODs with legacy procedural Three.js exports.
  const promotedTrainsPath = resolve('unity/asset-recipes/blender-trains-promoted.json')
  let blenderTrainOverlay = 0
  if ((!ONLY || ONLY.has('formations')) && existsSync(promotedTrainsPath)) {
    const promotedTrains = JSON.parse(await readFile(promotedTrainsPath, 'utf8'))
    const entries = Object.values(promotedTrains.parts || {})
    for (const entry of entries) {
      const stagedPath = resolve('.preview/blender-trains', tier, entry.file)
      if (!existsSync(stagedPath)) {
        const res = spawnSync(
          process.execPath,
          [resolve('tools/blender-trains/cli.mjs'), 'export', entry.slug, '--tiers', tier],
          { encoding: 'utf8' },
        )
        if (res.status !== 0) {
          throw new Error(`Failed to re-export promoted Blender train ${entry.slug} [${tier}]: ${res.stderr || res.stdout}`)
        }
      }
      await copyFile(stagedPath, join(tierDir, entry.file))
      blenderTrainOverlay++
    }
    if (blenderTrainOverlay > 0) {
      console.log(`  [${tier}] blender-trains   OVERLAY (${blenderTrainOverlay} promoted train glbs)`)
    }
  }

  // Overlay any promoted Blender 5.3 exit models so full tier rebuilds never
  // clobber Blender-authored exit LODs with legacy procedural Three.js exports.
  const promotedExitsPath = resolve('unity/asset-recipes/blender-exits-promoted.json')
  let blenderExitOverlay = 0
  if ((!ONLY || ONLY.has('exit') || ONLY.has('civic') || ONLY.has('civic-ref')) && existsSync(promotedExitsPath)) {
    const promotedExits = JSON.parse(await readFile(promotedExitsPath, 'utf8'))
    const entries = Object.values(promotedExits.parts || {})
    for (const entry of entries) {
      const stagedPath = resolve('.preview/blender-exits', tier, entry.file)
      if (!existsSync(stagedPath)) {
        const res = spawnSync(
          process.execPath,
          [resolve('tools/blender-exits/cli.mjs'), 'export', entry.slug, '--tiers', tier],
          { encoding: 'utf8' },
        )
        if (res.status !== 0) {
          throw new Error(`Failed to re-export promoted Blender exit ${entry.slug} [${tier}]: ${res.stderr || res.stdout}`)
        }
      }
      await copyFile(stagedPath, join(tierDir, entry.file))
      blenderExitOverlay++
    }
    if (blenderExitOverlay > 0) {
      console.log(`  [${tier}] blender-exits    OVERLAY (${blenderExitOverlay} promoted exit glbs)`)
    }
  }

  const exported = new Set((await readdir(tierDir)).filter(f => f.toLowerCase().endsWith('.glb')))
  const failed = results.filter(r => !r.ok)
  const coveredCanonical = [...canonicalGlbs].filter(f => exported.has(f)).length
  summary.tiers[tier] = {
    totalExporters: results.length,
    succeeded: results.length - failed.length,
    failed: failed.map(f => ({ name: f.name, code: f.code, error: f.error })),
    blenderTrainOverlay,
    exportedGlbs: exported.size,
    coveredCanonical,
    totalCanonical: canonicalGlbs.size,
  }
  console.log(`=== ${tier} summary: ${results.length - failed.length}/${results.length} exporters OK, ${exported.size} GLBs (${coveredCanonical}/${canonicalGlbs.size} canonical) ===`)
}

await writeFile(join(outRoot, 'export-summary.json'), JSON.stringify(summary, null, 2) + '\n')
const anyFailed = Object.values(summary.tiers).some(t => t.failed.length > 0)
if (anyFailed) process.exitCode = 1
