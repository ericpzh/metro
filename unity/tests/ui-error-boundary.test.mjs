import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

test('Unity shell and standalone web shell wrap their root trees in UiErrorBoundary', () => {
  const unityMain = readFileSync(resolve(root, 'game/src/unity-web/main.tsx'), 'utf8')
  const webBoot = readFileSync(resolve(root, 'game/src/app/boot.tsx'), 'utf8')
  const boundary = readFileSync(resolve(root, 'game/src/app/UiErrorBoundary.tsx'), 'utf8')

  assert.match(unityMain, /<UiErrorBoundary\s+canvas=\{canvas\}\s+onRecover=\{recoverUi\}>/)
  assert.match(unityMain, /stationBridge\.send\('edit\.cancel',\s*\{\}\)/)
  assert.match(webBoot, /<UiErrorBoundary\s+onRecover=/)
  assert.match(boundary, /static getDerivedStateFromError\(/)
  assert.match(boundary, /FallbackCanvasHost/)
  assert.match(boundary, /data-testid="ui-error-recovery"/)
  assert.match(boundary, /stage\.appendChild\(canvas\)/)
})
