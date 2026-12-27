import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

const workerAssetLimit = 25 * 1024 * 1024

function checkPublicDir(dir: string, fail: (message: string) => void, prefix = ''): void {
  if (!existsSync(dir)) return
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      checkPublicDir(full, fail, rel)
    } else {
      const size = statSync(full).size
      if (size >= workerAssetLimit) {
        fail(`${rel} is ${(size / 1024 / 1024).toFixed(1)} MiB; Cloudflare Workers assets must be smaller than 25 MiB.`)
      }
    }
  }
}

/** Enforce Cloudflare Workers' strict < 25 MiB per-asset limit on the game bundle & anime-crowd pack. */
export function passengerAssets(): Plugin {
  return {
    name: 'passenger-assets',
    apply: 'build',
    enforce: 'pre',
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        const source = file.type === 'chunk' ? file.code : file.source
        const size = typeof source === 'string' ? Buffer.byteLength(source) : source.byteLength
        if (size >= workerAssetLimit) {
          this.error(`${file.fileName} is ${(size / 1024 / 1024).toFixed(1)} MiB; Cloudflare Workers assets must be smaller than 25 MiB.`)
        }
      }
      const animeCrowdDir = fileURLToPath(new URL('../public/anime-crowd', import.meta.url))
      checkPublicDir(animeCrowdDir, msg => this.error(msg), 'anime-crowd')
      const trainsDir = fileURLToPath(new URL('../public/trains', import.meta.url))
      checkPublicDir(trainsDir, msg => this.error(msg), 'trains')
      const dracoDir = fileURLToPath(new URL('../public/draco', import.meta.url))
      checkPublicDir(dracoDir, msg => this.error(msg), 'draco')
    },
  }
}
