// Browser font loader for bundled SIL OFL station-name calligraphy `.ttf` faces.
//
// `@font-face` declarations live in `src/calligraphyFonts.css` so Vite emits the
// `.ttf` assets into both the web build (`dist/assets/`) and the Unity UI shell
// (`dist-unity-ui/assets/`). Browsers fetch `@font-face` binaries lazily on first
// use, so painting a canvas before a face loads would draw a fallback glyph unless
// the face is explicitly loaded and the plate repainted once ready.
//
// Headless Node environments (unit tests) have no `document.fonts.load` and resolve
// immediately without touching the network or DOM.

import {
  CALLIGRAPHY_FONT_STYLES,
  calligraphyFontFace,
} from '../sim/calligraphyFonts.ts'
import type { CalligraphyStyle } from '../sim/types.ts'

const loadedFamilies = new Set<string>()
const inflightLoads = new Map<string, Promise<boolean>>()

const DEFAULT_PROBE_SAMPLE = '地铁站动物园'

function bundledFamilyFor(style: CalligraphyStyle | undefined): string | null {
  return calligraphyFontFace(style).bundledFamily ?? null
}

/** True when `style` has no bundled `.ttf` or its bundled face is already loaded. */
export function isCalligraphyFontLoaded(style: CalligraphyStyle | undefined): boolean {
  const family = bundledFamilyFor(style)
  if (!family) return true
  if (loadedFamilies.has(family)) return true
  const fonts = (globalThis as { document?: Document }).document?.fonts
  if (!fonts || typeof fonts.load !== 'function') return true
  return false
}

/**
 * Ensure the bundled `.ttf` face for `style` is fetched and decoded in the browser.
 * Resolves `true` once ready (or when no bundled face / DOM font API exists), and
 * `false` if loading times out or fails.
 */
export async function loadCalligraphyFont(
  style: CalligraphyStyle | undefined,
  options: { sample?: string; timeoutMs?: number } = {},
): Promise<boolean> {
  const face = calligraphyFontFace(style)
  const family = face.bundledFamily
  if (!family) return true
  if (loadedFamilies.has(family)) return true
  const fonts = (globalThis as { document?: Document }).document?.fonts
  if (!fonts || typeof fonts.load !== 'function') {
    loadedFamilies.add(family)
    return true
  }
  const existing = inflightLoads.get(family)
  if (existing) return existing
  const sample = options.sample && options.sample.trim().length > 0 ? options.sample : DEFAULT_PROBE_SAMPLE
  const timeoutMs = options.timeoutMs ?? 8000
  const descriptor = `${face.italic ? 'italic ' : ''}${face.weight} 64px "${family}"`
  const promise: Promise<boolean> = (async () => {
    try {
      const loaded = await Promise.race([
        fonts.load(descriptor, sample).then((list) => Array.isArray(list) ? list.length > 0 : true),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs)),
      ])
      if (loaded) loadedFamilies.add(family)
      return loaded
    } catch {
      return false
    }
  })()
  inflightLoads.set(family, promise)
  void promise.finally(() => {
    if (inflightLoads.get(family) === promise) inflightLoads.delete(family)
  })
  return promise
}

/** Load every unique bundled calligraphy `.ttf` face (used by palette thumbnail capture). */
export async function loadAllCalligraphyFonts(sample: string = DEFAULT_PROBE_SAMPLE): Promise<void> {
  const seen = new Set<string>()
  const jobs: Array<Promise<boolean>> = []
  for (const style of CALLIGRAPHY_FONT_STYLES) {
    const family = bundledFamilyFor(style)
    if (!family || seen.has(family)) continue
    seen.add(family)
    jobs.push(loadCalligraphyFont(style, { sample, timeoutMs: 15000 }))
  }
  await Promise.all(jobs)
  const fonts = (globalThis as { document?: Document }).document?.fonts
  if (fonts?.ready) {
    await Promise.race([
      fonts.ready.catch(() => null),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ])
  }
}
