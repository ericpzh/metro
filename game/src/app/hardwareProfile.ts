import type { GraphicsQuality } from '../render/detailPolicy.ts'

export interface WebHardwareSignals {
  gpuRenderer: string | null
  cpuCores: number | null
  memoryGb: number | null
  devicePixelRatio: number | null
  screenWidth: number | null
  screenHeight: number | null
  maxTouchPoints?: number | null
}

let cachedRenderer: string | null | undefined

/** Record the live WebGL renderer string so auto LOD never opens a spare probe context. */
export function recordWebglRenderer(renderer: string | null | undefined): void {
  if (typeof renderer === 'string' && renderer.trim().length > 0) {
    cachedRenderer = renderer.trim()
  }
}

export function readWebglRendererFromContext(gl: WebGLRenderingContext | WebGL2RenderingContext): string | null {
  try {
    const debug = gl.getExtension('WEBGL_debug_renderer_info') as { UNMASKED_RENDERER_WEBGL: number } | null
    const raw = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
    return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : null
  } catch {
    return null
  }
}

function probeWebglRenderer(): string | null {
  if (cachedRenderer !== undefined) return cachedRenderer
  if (typeof document === 'undefined') {
    cachedRenderer = null
    return null
  }
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    const gl = canvas.getContext('webgl2', { powerPreference: 'high-performance' })
      ?? canvas.getContext('webgl', { powerPreference: 'high-performance' })
    if (!gl) {
      cachedRenderer = null
      return null
    }
    cachedRenderer = readWebglRendererFromContext(gl)
    try {
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    } catch { /* optional cleanup */ }
    return cachedRenderer
  } catch {
    cachedRenderer = null
    return null
  }
}

export function readWebHardwareSignals(probeGpu = true): WebHardwareSignals {
  const nav = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { deviceMemory?: number })
    : null
  const win = typeof window !== 'undefined' ? window : null
  const scr = typeof screen !== 'undefined' ? screen : null
  const cpuCores = nav && typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0
    ? nav.hardwareConcurrency
    : null
  const memoryGb = nav && typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0
    ? nav.deviceMemory
    : null
  const maxTouchPoints = nav && typeof nav.maxTouchPoints === 'number' && nav.maxTouchPoints >= 0
    ? nav.maxTouchPoints
    : null
  const devicePixelRatio = win && typeof win.devicePixelRatio === 'number' && win.devicePixelRatio > 0
    ? win.devicePixelRatio
    : null
  const screenWidth = scr && typeof scr.width === 'number' && scr.width > 0 ? scr.width : null
  const screenHeight = scr && typeof scr.height === 'number' && scr.height > 0 ? scr.height : null
  const gpuRenderer = probeGpu ? probeWebglRenderer() : (cachedRenderer ?? null)
  return { gpuRenderer, cpuCores, memoryGb, devicePixelRatio, screenWidth, screenHeight, maxTouchPoints }
}

const SOFTWARE_GPU_RE = /swiftshader|llvmpipe|softpipe|microsoft basic render|software renderer|subzero/i
const WEAK_GPU_RE = /intel.*\bhd\s*graphics\s*[2-5]\d{2,3}\b|mali-(?:4|t\d|g(?:3|5)\d)\b|adreno\s*(?:[2-5]\d{2}|6[01]\d)\b|powervr|geforce\s*(?:gt|mx)\s*\d{3,4}\b|radeon\s*(?:r[2-5]|hd\s*[2-7]\d{3}|rx\s*550)\b/i
const DISCRETE_INTEL_ARC_RE = /intel.*\barc(?:\(tm\))?\s*(?:a\d{3}|b\d{3}|pro\s*[ab]\d{2,3})\b/i
const INTEGRATED_GPU_RE = /intel.*\b(?:uhd|iris|xe|hd\s*graphics|arc(?:\(tm\))?\s*graphics)\b|radeon.*\b(?:graphics|vega\s*(?:[3-9]|1[01])|6[168]0m|7[468]0m|8[4689]0m)\b/i
const ENTRY_DISCRETE_GPU_RE = /\brtx\s*(?:2050|3050)\b|\bgtx\s*(?:1050|1650)\b|\brx\s*(?:6400|6500)\b/i
const GENERIC_APPLE_GPU_RE = /^apple\s*gpu$/i

/**
 * Deterministic model-detail recommendation from browser hardware signals.
 * Denylist-first: unknown or privacy-masked desktop GPUs default to `high`,
 * stepping down only when weak, integrated, mobile, or low-spec signals are present.
 */
export function recommendWebGraphicsQuality(signals: WebHardwareSignals): GraphicsQuality {
  const gpu = (signals.gpuRenderer ?? '').trim()
  const cores = signals.cpuCores
  const mem = signals.memoryGb
  const isTouchMobile = (signals.maxTouchPoints ?? 0) > 1
    && signals.screenWidth !== null
    && signals.screenHeight !== null
    && Math.min(signals.screenWidth, signals.screenHeight) <= 1024

  if (gpu && SOFTWARE_GPU_RE.test(gpu)) return 'low'
  if ((mem !== null && mem <= 2) || (cores !== null && cores <= 2)) return 'low'
  if (gpu && WEAK_GPU_RE.test(gpu)) return 'low'

  if (gpu && GENERIC_APPLE_GPU_RE.test(gpu)) {
    if (isTouchMobile) return 'balanced'
    if ((mem !== null && mem <= 4) || (cores !== null && cores <= 4)) return 'balanced'
    return 'high'
  }

  if (gpu && !DISCRETE_INTEL_ARC_RE.test(gpu) && INTEGRATED_GPU_RE.test(gpu)) {
    if ((mem !== null && mem <= 4) || (cores !== null && cores <= 4)) return 'low'
    return 'balanced'
  }

  if (gpu && ENTRY_DISCRETE_GPU_RE.test(gpu)) return 'balanced'

  // Unknown, privacy-masked, or unrecognized discrete GPU: step down only on low-spec hints.
  if (isTouchMobile) return 'balanced'
  if ((mem !== null && mem <= 4) || (cores !== null && cores <= 4)) return 'balanced'
  return 'high'
}

export function detectWebGraphicsQuality(probeGpu = true): GraphicsQuality {
  return recommendWebGraphicsQuality(readWebHardwareSignals(probeGpu))
}
