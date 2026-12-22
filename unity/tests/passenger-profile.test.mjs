// Passenger asset hygiene guard for Station Designer Unity builds.
//
// All characters now ship from the procedural anime people library under
// `unity/Assets/StationDesigner/Resources/AnimePeople/`. Legacy soft-human
// assets, catalogues, and source files have been permanently removed.
//
//   node --test unity/tests/passenger-profile.test.mjs
//       Runs source guards: no legacy soft-human files remain, AnimePeopleCatalogue
//       exists as ORIGINAL_PROCEDURAL, the shipped scene/build scripts carry zero
//       legacy markers, and the Unity Web UI never imports Three crowd modules.
//
//   node unity/tests/passenger-profile.test.mjs --pack <pack-output-directory>
//       Additionally scans a produced public pack (Windows player, UI bundle,
//       MSIX, or Steam depot) for retired legacy passenger file names and markers.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const repo = resolve(import.meta.dirname, '../..')
const scene = 'unity/Assets/StationDesigner/Scenes/StationGameLocal.unity'
const animeCataloguePath = 'unity/Assets/StationDesigner/Resources/AnimePeople/AnimePeopleCatalogue.asset'

const LEGACY_MARKERS = [
  'passenger-library',
  'passenger-catalogue',
  'passenger-approved',
  'passenger-activities',
  'passenger-adult-commuter-daypack-low',
  'Generated/Passengers',
  'StationGameLocalCohort',
  'soft-male-',
  'soft-female-',
  'soft-human',
]

const PUBLIC_BUILD_INPUTS = [
  'unity/scripts/metro-unity.ps1',
  'unity/Assets/StationDesigner/Editor/BuildWindows.cs',
  'unity/Assets/StationDesigner/Editor/StationGameScene.cs',
]

const read = path => readFileSync(resolve(repo, path), 'utf8')
const repoPath = absolute => relative(repo, absolute).replaceAll('\\', '/')

function walk(directory) {
  const out = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) { out.push(...walk(path)); continue }
    out.push(path)
  }
  return out
}

test('no legacy soft-human assets or source folders remain in the repository', () => {
  const retiredPaths = [
    'unity/Assets/StationDesigner/Generated/Passengers',
    'unity/Assets/StationDesigner/Generated/Models/soft-human-adult-commuter-daypack-low.glb',
    'unity/Assets/StationDesigner/Resources/StationStaffUniform.shader',
    'unity/Assets/StationDesigner/Runtime/View/PassengerCatalogue.cs',
    'unity/Assets/StationDesigner/Runtime/View/PassengerCatalogueAnchor.cs',
    'unity/Assets/StationDesigner/Editor/PassengerCatalogueBuilder.cs',
    'unity/Assets/StationDesigner/Editor/LocalPassengerInjection.cs',
    'unity/Assets/StationDesigner/Editor/StationLocalProfile.cs',
    'model/soft-human.html',
    'model/src/soft-human',
    'model/public/soft-human',
    'model/public/human-candidates',
  ]
  for (const rel of retiredPaths) {
    assert.ok(!existsSync(resolve(repo, rel)), `retired legacy path must not exist: ${rel}`)
  }
})

test('AnimePeopleCatalogue ships under Resources/AnimePeople with ORIGINAL_PROCEDURAL rights', () => {
  assert.ok(existsSync(resolve(repo, animeCataloguePath)), `missing ${animeCataloguePath}`)
  const text = read(animeCataloguePath)
  assert.match(text, /rights:\s*ORIGINAL_PROCEDURAL/)
})

test('the shipped scene and build inputs never reference retired legacy passenger markers', () => {
  for (const path of [scene, ...PUBLIC_BUILD_INPUTS]) {
    assert.ok(existsSync(resolve(repo, path)), `missing build input ${path}`)
    const text = read(path)
    for (const marker of LEGACY_MARKERS) {
      assert.ok(!text.includes(marker), `${path} mentions retired marker "${marker}"`)
    }
  }
  const buildSettings = 'unity/ProjectSettings/EditorBuildSettings.asset'
  const buildText = existsSync(resolve(repo, buildSettings)) ? read(buildSettings) : ''
  assert.ok(!buildText.includes('StationGameLocalCohort.unity'), 'StationGameLocalCohort.unity must not be in build settings')
})

test('the Unity Web UI does not import web crowd modules', () => {
  const webRoot = resolve(repo, 'game/src/unity-ui')
  const forbidden = ['passengerModel.ts', 'passenger-approved.json', 'passenger-activities.json', 'capturePassengers.ts']
  const offenders = []
  for (const absolute of walk(webRoot)) {
    if (!/\.(ts|tsx|mjs|js)$/.test(absolute)) continue
    const path = repoPath(absolute)
    const text = readFileSync(absolute, 'utf8')
    for (const token of forbidden) {
      if (text.includes(token)) offenders.push(`${path} references ${token}`)
    }
  }
  assert.deepEqual(offenders, [], `Unity Web UI must not import web crowd modules:\n${offenders.join('\n')}`)
})

const packFlag = process.argv.indexOf('--pack')
if (packFlag >= 0) {
  const packDir = process.argv[packFlag + 1]
  assert.ok(packDir && existsSync(packDir), `--pack requires an existing directory, got ${packDir}`)
  const offenders = []
  for (const absolute of walk(packDir)) {
    const rel = relative(packDir, absolute).replaceAll('\\', '/')
    for (const marker of LEGACY_MARKERS) {
      if (rel.includes(marker)) offenders.push(`pack file name "${rel}" matches "${marker}"`)
    }
    if (/\.(json|txt|xml|html|js|css|manifest)$/i.test(rel)) {
      const text = readFileSync(absolute, 'utf8')
      for (const marker of LEGACY_MARKERS) {
        if (text.includes(marker)) offenders.push(`pack file "${rel}" contains "${marker}"`)
      }
    }
  }
  assert.deepEqual(offenders, [], `pack "${packDir}" leaked retired legacy passenger markers:\n${offenders.join('\n')}`)
  console.log(`passenger-profile pack check passed: ${packDir}`)
}
