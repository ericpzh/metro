// cctvWorker — background Web Worker for non-blocking CCTV monitor catalog assignment,
// pixel grading (linear->sRGB LUT, Y-flip, scanlines, vignette), and OffscreenCanvas HUD compositing.

import {
  assignMonitorCctvsFromInputs,
  type CctvCameraPose,
  type CctvModule,
  type MonitorAssignment,
  type MonitorModule,
} from '../../../sim/monitors.ts'
import type { FloorDef } from '../../../sim/floors.ts'

export type CctvWorkerRequest =
  | {
      type: 'assign'
      jobId: number
      levelBase: number
      storeyHeight: number
      floors?: readonly FloorDef[]
      cctvs: CctvModule[]
      monitors: MonitorModule[]
      /** Solid cell keys for the 3-cell forward sightlines of the CCTVs (empty if none). */
      solidKeys: Float64Array
      /** Precomputed ceiling local offsets per CCTV moduleId. */
      ceilingLocals: Array<[string, number]>
    }
  | {
      type: 'grade'
      jobId: number
      monitorId: string
      slotIndex: number
      camModuleId: string
      label: string
      floorCode: string
      clockText: string
      isWall: boolean
      w: number
      h: number
      pixels: Uint8Array
    }

export type CctvWorkerResponse =
  | {
      type: 'assignResult'
      jobId: number
      catalog: CctvCameraPose[]
      assignments: Array<[string, MonitorAssignment]>
    }
  | {
      type: 'gradeResult'
      jobId: number
      monitorId: string
      slotIndex: number
      camModuleId: string
      label: string
      floorCode: string
      clockText: string
      isWall: boolean
      w: number
      h: number
      bitmap?: ImageBitmap
      gradedPixels?: Uint8ClampedArray<ArrayBuffer>
    }

// Offscreen WebGLRenderTarget readback yields linear RGB bytes; map to sRGB once for CanvasTexture.
const LINEAR_TO_SRGB = (() => {
  const lut = new Uint8Array(256)
  for (let i = 0; i < 256; i++) {
    const u = i / 255
    const s = u <= 0.0031308 ? 12.92 * u : 1.055 * Math.pow(u, 1 / 2.4) - 0.055
    lut[i] = Math.min(255, Math.max(0, Math.round(s * 255)))
  }
  return lut
})()

/** Flip GL pixels top-down and apply linear->sRGB LUT, subtle security desaturation, vignette, and scanlines. */
export function gradeCctvPixels(
  pixels: Uint8Array,
  w: number,
  h: number,
  out?: Uint8ClampedArray<ArrayBuffer>,
): Uint8ClampedArray<ArrayBuffer> {
  const dst = out && out.length === w * h * 4 ? out : new Uint8ClampedArray(w * h * 4)
  const stride = w * 4
  const invW = 1 / w
  const invH = 1 / h

  for (let y = 0; y < h; y++) {
    const srcRow = (h - 1 - y) * stride
    const dstRow = y * stride
    const scan = (y & 1) === 0 ? 1.0 : 0.93
    const ny = (y * invH - 0.5) * 2
    const ny2 = ny * ny
    for (let x = 0; x < w; x++) {
      const s = srcRow + x * 4
      const d = dstRow + x * 4
      const nx = (x * invW - 0.5) * 2
      const vig = Math.max(0.74, 1.0 - 0.16 * (nx * nx + ny2)) * scan
      const r = LINEAR_TO_SRGB[pixels[s]!]!
      const g = LINEAR_TO_SRGB[pixels[s + 1]!]!
      const b = LINEAR_TO_SRGB[pixels[s + 2]!]!
      const luma = 0.299 * r + 0.587 * g + 0.114 * b
      // Subtle cool security-monitor desaturation + contrast lift (retains line & signage colour).
      const rr = (luma * 0.18 + r * 0.82) * 0.96 * vig
      const gg = (luma * 0.14 + g * 0.86) * 1.02 * vig
      const bb = (luma * 0.14 + b * 0.86) * 1.04 * vig
      dst[d] = rr > 255 ? 255 : rr
      dst[d + 1] = gg > 255 ? 255 : gg
      dst[d + 2] = bb > 255 ? 255 : bb
      dst[d + 3] = 255
    }
  }
  return dst
}

/** Paint bezel, camera HUD pill, live dot, and station clock onto a 2D canvas context. */
export function drawCctvHud(
  g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  ox: number,
  oy: number,
  w: number,
  h: number,
  isWall: boolean,
  label: string,
  floorCode: string,
  clockText: string,
): void {
  // Thin dark bezel separating panes on multi-pane walls.
  g.strokeStyle = '#04070a'
  g.lineWidth = isWall ? 3 : 4
  g.strokeRect(ox + 1.5, oy + 1.5, w - 3, h - 3)

  // Top-left camera HUD pill: `CAM-01 · B2`
  const fontSize = isWall ? 11 : 14
  g.font = `700 ${fontSize}px ui-monospace, Consolas, monospace`
  const tag = `${label} · ${floorCode}`
  const tw = Math.ceil(g.measureText(tag).width)
  const padX = 5
  const barH = fontSize + 6
  g.fillStyle = 'rgba(6, 11, 16, 0.72)'
  g.fillRect(ox + 5, oy + 5, tw + padX * 2, barH)
  g.fillStyle = '#d4f3f6'
  g.textBaseline = 'middle'
  g.fillText(tag, ox + 5 + padX, oy + 5 + barH * 0.5 + 0.5)

  // Top-right live status dot + bottom-right station clock
  g.fillStyle = '#3be880'
  g.beginPath()
  g.arc(ox + w - 11, oy + 12, isWall ? 3 : 4, 0, Math.PI * 2)
  g.fill()

  if (clockText) {
    const cw = Math.ceil(g.measureText(clockText).width)
    g.fillStyle = 'rgba(6, 11, 16, 0.68)'
    g.fillRect(ox + w - cw - padX * 2 - 5, oy + h - barH - 5, cw + padX * 2, barH)
    g.fillStyle = '#a8d8de'
    g.fillText(clockText, ox + w - cw - padX - 5, oy + h - barH * 0.5 - 4.5)
  }
  g.textBaseline = 'alphabetic'
}

let offscreen: OffscreenCanvas | null = null
let offscreenCtx: OffscreenCanvasRenderingContext2D | null = null
let offscreenW = 0
let offscreenH = 0

function ensureOffscreen(w: number, h: number): OffscreenCanvasRenderingContext2D | null {
  if (typeof OffscreenCanvas === 'undefined') return null
  if (!offscreen || offscreenW !== w || offscreenH !== h) {
    offscreen = new OffscreenCanvas(w, h)
    offscreenCtx = offscreen.getContext('2d')
    offscreenW = w
    offscreenH = h
  }
  return offscreenCtx
}

// Worker runtime entry (skipped safely when imported in Node unit tests).
const workerGlobal = typeof self !== 'undefined' && typeof (self as unknown as { document?: unknown }).document === 'undefined'
  ? (self as unknown as {
      onmessage: ((ev: MessageEvent<CctvWorkerRequest>) => void) | null
      postMessage: (msg: CctvWorkerResponse, transfer?: Transferable[]) => void
    })
  : null

if (workerGlobal && typeof workerGlobal.postMessage === 'function') {
  workerGlobal.onmessage = (ev: MessageEvent<CctvWorkerRequest>) => {
    const req = ev.data
    if (req.type === 'assign') {
      const solidSet = new Set<number>()
      for (let i = 0; i < req.solidKeys.length; i++) solidSet.add(req.solidKeys[i]!)
      const ceilingMap = new Map<string, number>(req.ceilingLocals)
      const { catalog, byMonitor } = assignMonitorCctvsFromInputs({
        cctvs: req.cctvs,
        monitors: req.monitors,
        levelBase: req.levelBase,
        storeyHeight: req.storeyHeight,
        floors: req.floors,
        solidKeys: solidSet,
        ceilingLocals: ceilingMap,
      })
      workerGlobal.postMessage({
        type: 'assignResult',
        jobId: req.jobId,
        catalog,
        assignments: [...byMonitor.entries()],
      })
      return
    }

    if (req.type === 'grade') {
      const graded = gradeCctvPixels(req.pixels, req.w, req.h)
      const ctx = ensureOffscreen(req.w, req.h)
      if (ctx && offscreen && typeof offscreen.transferToImageBitmap === 'function') {
        const img = new ImageData(graded, req.w, req.h)
        ctx.putImageData(img, 0, 0)
        drawCctvHud(ctx, 0, 0, req.w, req.h, req.isWall, req.label, req.floorCode, req.clockText)
        const bitmap = offscreen.transferToImageBitmap()
        workerGlobal.postMessage(
          {
            type: 'gradeResult',
            jobId: req.jobId,
            monitorId: req.monitorId,
            slotIndex: req.slotIndex,
            camModuleId: req.camModuleId,
            label: req.label,
            floorCode: req.floorCode,
            clockText: req.clockText,
            isWall: req.isWall,
            w: req.w,
            h: req.h,
            bitmap,
          },
          [bitmap],
        )
        return
      }
      workerGlobal.postMessage(
        {
          type: 'gradeResult',
          jobId: req.jobId,
          monitorId: req.monitorId,
          slotIndex: req.slotIndex,
          camModuleId: req.camModuleId,
          label: req.label,
          floorCode: req.floorCode,
          clockText: req.clockText,
          isWall: req.isWall,
          w: req.w,
          h: req.h,
          gradedPixels: graded,
        },
        [graded.buffer],
      )
    }
  }
}
