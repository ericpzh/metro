import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// The last vector sheets before the Unity art replaced them. Their typography
// and panel positions are still the templates for the new captures.
const referenceRevision = '6b7be50c03f06274d85f913ef886a59de231fbbc'
const repo = fileURLToPath(new URL('../', import.meta.url))

export function readArtReference(file) {
  return execFileSync('git', ['show', `${referenceRevision}:art/${file}`], {
    cwd: repo, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
  })
}
