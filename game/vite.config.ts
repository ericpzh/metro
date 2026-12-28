import { fileURLToPath } from 'node:url'
import { defineConfig, searchForWorkspaceRoot } from 'vite'
import react from '@vitejs/plugin-react'
import { passengerAssets } from './scripts/passenger-assets.ts'
import { editorBenchmarkBuild } from './scripts/editor-benchmark-build.ts'
import { gameRouteMiddleware } from './scripts/dev-routes.ts'

// Local CPU attribution uses compact maps plus the benchmark's source snapshot.
// Embedded demo JSON would push ordinary sourcesContent maps over the asset cap.
const benchmarkMaps = process.env.BENCH_SOURCE_MAP === '1'

// The game is its own app, its own build and its own Worker (PLAN.md §1.2).
// `base: './'` keeps the build portable if it is ever served from a path prefix
// instead of the Worker's own domain root (PLAN.md §5).
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), passengerAssets(), editorBenchmarkBuild(), {
    name: 'game-routes-and-assets',
    // Production, development, and preview need aliases because the portable
    // build uses relative assets on the /en/ and /benchmark/en routes, and
    // unknown routes (such as retired /unity and /unity/benchmark) must 404
    // rather than falling back to index.html.
    configureServer(server) {
      server.middlewares.use(gameRouteMiddleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(gameRouteMiddleware)
    },
  }],
  // The art site owns 5173; the game sits beside it. In development the site
  // links straight at this server (http://localhost:5174/ and /en/) instead of
  // going through the deployed /game prefix.
  server: {
    port: 5174,
    strictPort: false,
    fs: {
      allow: [
        searchForWorkspaceRoot(fileURLToPath(new URL('.', import.meta.url))),
        fileURLToPath(new URL('../unity/Assets/StationDesigner/Resources/SkyPanoramas/', import.meta.url)),
        fileURLToPath(new URL('../unity/Assets/StationDesigner/Resources/TrainCityLiveries.json', import.meta.url)),
        fileURLToPath(new URL('../unity/Assets/StationDesigner/Resources/TrainDetailSlots.json', import.meta.url)),
      ],
    },
  },
  preview: { port: 4174 },
  build: {
    outDir: mode === 'wasm-experiment' ? 'dist-wasm' : 'dist',
    assetsInlineLimit: 0,
    target: 'es2022',
    sourcemap: benchmarkMaps,
    rolldownOptions: benchmarkMaps ? { output: { sourcemapExcludeSources: true } } : undefined,
  },
  worker: {
    format: 'es',
  },
}))
