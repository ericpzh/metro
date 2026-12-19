// Out-of-band browser canvas painter for Unity direction floor-mark arrows
// (`floor-mark` with `variant: 'direction'`). Mirrors `trainMarkProvider.ts`
// using the exact Web painter (`drawFloorMark` in `render/floorMarkArt.ts`) with
// zero runtime Three.js imports.
//
//   C# → TS  `{ schemaVersion: 2, kind: 'floorMarkRequest', id, sessionId, revision,
//               payload: { requestId, marks: FloorMarkRequestItem[] } }`
//   TS → C#  `floorMark.chunk` (bounded 48 KiB base64 slices, one key) and
//            `floorMark.ready` (completed metadata per key)

import { drawFloorMark } from '../render/floorMarkArt.ts'
import { SIGN_FACE_CHUNK_CHARS } from './signFaceProvider.ts'
import { stationBridge } from './stationBridge.ts'

export const FLOOR_MARK_WIDTH = 768
export const FLOOR_MARK_HEIGHT = 512
export const FLOOR_MARK_DEFAULT_COLOUR = '#c8102e'

export interface FloorMarkRequestItem {
  key: string
  lineId: string
  lineName: string
  colour: string
}

export interface FloorMarkRequestEnvelope {
  schemaVersion?: number
  kind?: string
  type?: string
  id?: string
  sessionId?: string
  revision?: number
  payload?: {
    requestId?: string
    marks?: FloorMarkRequestItem[]
  }
}

export interface FloorMarkSurface {
  readonly width: number
  readonly height: number
  readonly context: CanvasRenderingContext2D
  pngBase64(): string
}

export interface FloorMarkPort {
  receive(message: unknown): boolean
  dispose(): void
}

function parseMessage(message: unknown): FloorMarkRequestEnvelope | null {
  if (typeof message === 'string') {
    try {
      const parsed = JSON.parse(message)
      return parsed && typeof parsed === 'object' ? parsed as FloorMarkRequestEnvelope : null
    } catch {
      return null
    }
  }
  if (message && typeof message === 'object') return message as FloorMarkRequestEnvelope
  return null
}

export function isFloorMarkRequest(message: unknown): boolean {
  const env = parseMessage(message)
  if (!env) return false
  return env.kind === 'floorMarkRequest' || env.type === 'floorMark.request'
}

function defaultCreateSurface(width: number, height: number): FloorMarkSurface | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const g = canvas.getContext('2d')
  if (!g) return null
  return {
    width,
    height,
    context: g,
    pngBase64(): string {
      const dataUrl = canvas.toDataURL('image/png')
      const comma = dataUrl.indexOf(',')
      return comma >= 0 ? dataUrl.slice(comma + 1) : ''
    },
  }
}

export function floorMarkColour(value?: string): string {
  const s = (value ?? '').trim()
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s)) return s.toLowerCase()
  return FLOOR_MARK_DEFAULT_COLOUR
}

export function paintFloorMarkCanvas(
  item: FloorMarkRequestItem,
  options?: { createSurface?: (width: number, height: number) => FloorMarkSurface | null },
): { width: number; height: number; pngBase64: string } | null {
  const factory = options?.createSurface ?? defaultCreateSurface
  const surface = factory(FLOOR_MARK_WIDTH, FLOOR_MARK_HEIGHT)
  if (!surface) return null
  const id = (item.lineId ?? '').trim() || '5'
  const name = (item.lineName ?? '').trim() || `Line ${id}`
  const colour = floorMarkColour(item.colour)
  drawFloorMark(surface.context, 'direction', { id, name, colour })
  const pngBase64 = surface.pngBase64()
  if (!pngBase64) return null
  return { width: surface.width, height: surface.height, pngBase64 }
}

export function createFloorMarkPort(
  send: (type: string, payload: Record<string, unknown>) => void = (t, p) => { stationBridge.send(t, p) },
  paint: (item: FloorMarkRequestItem) => { width: number; height: number; pngBase64: string } | null = paintFloorMarkCanvas,
): FloorMarkPort {
  let disposed = false
  return {
    receive(message: unknown): boolean {
      if (disposed || !isFloorMarkRequest(message)) return false
      const env = parseMessage(message)
      const marks = env?.payload?.marks
      if (!Array.isArray(marks) || marks.length === 0) return true
      const ready: Array<{ key: string; width: number; height: number }> = []
      for (const item of marks) {
        if (!item || typeof item.key !== 'string' || item.key.length === 0) continue
        const painted = paint(item)
        if (!painted || !painted.pngBase64) continue
        const b64 = painted.pngBase64
        let idx = 0
        for (let off = 0; off < b64.length; off += SIGN_FACE_CHUNK_CHARS) {
          send('floorMark.chunk', {
            key: item.key,
            index: idx++,
            data: b64.slice(off, off + SIGN_FACE_CHUNK_CHARS),
          })
        }
        ready.push({ key: item.key, width: painted.width, height: painted.height })
      }
      send('floorMark.ready', {
        requestId: env?.payload?.requestId ?? env?.id ?? '',
        marks: ready,
      })
      return true
    },
    dispose(): void {
      disposed = true
    },
  }
}
