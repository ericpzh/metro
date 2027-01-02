// Background Web Worker for progressive whole-face (`surface`) and whole-block
// (`volume`) paint hover previews. Keeps the synced StationState resident so
// hovering across cells sends only a tiny search message per cell and streams
// discovered targets back in progressive batches (10, 50, 100, 200, 500, 1000).

import {
  surfaceRegionProgressive,
  volumeFacesProgressive,
  type StationState,
  type VolumeFaceTarget,
} from '../../build/model.ts'
import type { Face, GroundFaceTarget } from '../../sim/types.ts'

export type ToPaintPreviewWorker =
  | { type: 'sync'; stationGen: number; station: StationState }
  | {
      type: 'search'
      jobId: number
      stationGen: number
      mode: 'surface' | 'volume'
      cell: [number, number, number]
      face: Face
      hitPoint?: [number, number]
      anchorGroundFace?: GroundFaceTarget
    }

export type FromPaintPreviewWorker =
  | { type: 'batch'; jobId: number; mode: 'surface'; cells: Array<[number, number, number]>; groundFaces?: GroundFaceTarget[] }
  | { type: 'batch'; jobId: number; mode: 'volume'; targets: VolumeFaceTarget[] }
  | { type: 'done'; jobId: number; mode: 'surface'; overLimit: boolean; anchorExposed: boolean }
  | { type: 'done'; jobId: number; mode: 'volume'; valid: boolean }

let currentStation: StationState | null = null
let currentStationGen = -1

const scope = self as unknown as {
  onmessage: ((ev: MessageEvent<ToPaintPreviewWorker>) => void) | null
  postMessage: (msg: FromPaintPreviewWorker) => void
}

scope.onmessage = (ev: MessageEvent<ToPaintPreviewWorker>) => {
  const msg = ev.data
  if (msg.type === 'sync') {
    currentStation = msg.station
    currentStationGen = msg.stationGen
    return
  }
  if (!currentStation || msg.stationGen !== currentStationGen) {
    if (msg.mode === 'surface') {
      scope.postMessage({ type: 'done', jobId: msg.jobId, mode: 'surface', overLimit: false, anchorExposed: false })
    } else {
      scope.postMessage({ type: 'done', jobId: msg.jobId, mode: 'volume', valid: false })
    }
    return
  }
  const [x, y, z] = msg.cell
  if (msg.mode === 'surface') {
    const { overLimit, anchorExposed } = surfaceRegionProgressive(
      currentStation,
      x,
      y,
      z,
      msg.face,
      (cells, groundFaces) => {
        scope.postMessage({
          type: 'batch',
          jobId: msg.jobId,
          mode: 'surface',
          cells,
          ...(groundFaces && groundFaces.length > 0 ? { groundFaces } : {}),
        })
      },
      undefined,
      undefined,
      msg.hitPoint,
      msg.anchorGroundFace,
    )
    scope.postMessage({ type: 'done', jobId: msg.jobId, mode: 'surface', overLimit, anchorExposed })
  } else {
    const { valid } = volumeFacesProgressive(
      currentStation,
      x,
      y,
      z,
      msg.face,
      (targets) => {
        scope.postMessage({ type: 'batch', jobId: msg.jobId, mode: 'volume', targets })
      },
    )
    scope.postMessage({ type: 'done', jobId: msg.jobId, mode: 'volume', valid })
  }
}
