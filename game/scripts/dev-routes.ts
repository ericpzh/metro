import type { IncomingMessage, ServerResponse } from 'node:http'
import { EXAMPLE_STATION_IDS } from '../src/data/exampleStationIds.ts'

const VALID_CLIENT_ROUTES = new Set<string>([
  '/',
  '/en',
  '/lab',
  '/en/lab',
  '/benchmark',
  '/benchmark/en',
  '/en/benchmark',
  ...EXAMPLE_STATION_IDS.flatMap(id => [`/${id}`, `/en/${id}`]),
])

const PASSTHROUGH_PREFIXES = [
  '/@',
  '/__',
  '/src/',
  '/node_modules/',
  '/assets/',
  '/audio/',
  '/anime-crowd/',
  '/trains/',
  '/draco/',
  '/module-thumbnails/',
  '/generated/',
  '/wasm/',
  '/dist-wasm/',
]

/**
 * Rewrite relative asset requests issued by `/en/` and `/benchmark/en` back to
 * the game root so dev and preview match `game/worker/index.js`.
 */
export function rewriteGameAssetAliases(url: string | undefined): string | undefined {
  if (!url) return url
  if (url.startsWith('/en/assets/') || url.startsWith('/en/module-thumbnails/') || url.startsWith('/en/anime-crowd/') || url.startsWith('/en/trains/') || url.startsWith('/en/draco/')) return url.slice(3)
  if (url.startsWith('/benchmark/assets/') || url.startsWith('/benchmark/module-thumbnails/') || url.startsWith('/benchmark/anime-crowd/') || url.startsWith('/benchmark/trains/') || url.startsWith('/benchmark/draco/')) return url.slice('/benchmark'.length)
  return url
}

/**
 * Allow Vite internals, static/source assets, and known game client routes,
 * while rejecting unknown extensionless paths (such as retired `/unity` and
 * `/unity/benchmark`) with 404 instead of falling back to `index.html`.
 */
export function isAllowedGameDevPath(url: string | undefined): boolean {
  if (!url) return true
  let pathname: string
  try {
    pathname = new URL(url, 'http://localhost').pathname
  } catch {
    return false
  }
  if (PASSTHROUGH_PREFIXES.some(prefix => pathname.startsWith(prefix))) {
    return true
  }
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  const lastSegment = clean.slice(clean.lastIndexOf('/') + 1)
  if (lastSegment.includes('.')) {
    return true
  }
  return VALID_CLIENT_ROUTES.has(clean)
}

export function gameRouteMiddleware(
  request: IncomingMessage,
  response: ServerResponse,
  next: () => void,
): void {
  const rewritten = rewriteGameAssetAliases(request.url)
  if (rewritten !== undefined) request.url = rewritten
  if (!isAllowedGameDevPath(request.url)) {
    response.statusCode = 404
    response.setHeader('content-type', 'text/plain; charset=utf-8')
    response.end(`Not found: ${request.url}`)
    return
  }
  next()
}
