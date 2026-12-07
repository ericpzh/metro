import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const fixture = fileURLToPath(new URL('./export-fixture.mjs', import.meta.url))
const out = process.argv[2] ?? '.preview/unity/bench-proof/export'
const result = spawnSync(process.execPath, [fixture, out, '--legacy-bench'], { stdio: 'inherit' })
if (result.error) throw result.error
process.exitCode = result.status ?? 1
