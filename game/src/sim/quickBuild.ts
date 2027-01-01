/** Quick Build describes an editor gesture. Only its normal cells and modules are saved. */
export const layouts = ['island', 'side', 'spanish', 'split', 'stacked', 'mixed'] as const
export const finishes = ['marble', 'sand', 'slate'] as const
export const endStyles = ['none','parallel','mergeTop','mergeBottom','cross'] as const
export type EndStyle = typeof endStyles[number]
export type Layout = typeof layouts[number]
type Fixture = 'seat' | 'column' | 'machine' | 'gate'
export type QuickSource = 'platform' | 'bridge' | 'tunnel'
export type Prefab = {
  source?: QuickSource
  kind: 'platform' | 'hall' | 'passage'
  layout: Layout
  width: number
  length: number
  height: number
  angle: number
  bend: number
  finish: typeof finishes[number]
  furnished: boolean
  tracks: boolean
  start: EndStyle
  end: EndStyle
  run: number
}
export type QuickDraft = { x: number; y: number; spec: Prefab; roof?: boolean; snap?: string }
export const deg = Math.PI / 180
export function room(kind: Prefab['kind'], layout: Layout = 'island'): Prefab {
  return { kind, layout, width: kind === 'hall' ? 24 : kind === 'passage' ? 5 : 14,
    length: kind === 'hall' ? 44 : kind === 'passage' ? 20 : 72, height: 5,
    angle: 0, bend: 0, tracks:true, start:'none', end:'none', run:48, finish: 'marble', furnished: true }
}

export const tracksOnly = (p: Prefab) => p.source === 'bridge' || p.source === 'tunnel'

export function heading(angle: number): number {
  return (Math.round(angle) % 360 + 360) % 360
}

type Band = { y: number; z: number; width: number; rail: boolean; edges: number[] }
/** Width specifies the main deck. Ancillary decks share the same cross-section rules in every view. */
export function bands(p: Prefab, railWidth = 3): Band[] {
  const w = p.width
  if (p.kind !== 'platform') return [{ y: 0, z: 0, width: w, rail: false, edges: [] }]
  if (!p.tracks) {
    const deck = { y:0, z:0, width:w, rail:false, edges:[] }
    return p.layout==='stacked' ? [deck,{...deck,z:-p.height}] : [deck]
  }
  const side = Math.max(5, Math.round(w / 2))
  // Zero is a track, a positive number is the width of a walkable deck.
  const pattern = {
    island: [0, w, 0], side: [w, 0, 0, w], spanish: [side, 0, w, 0, side],
    split: [0, w, 0, 0, w, 0], stacked: [0, w, 0], mixed: [0, w, 0, side],
  }[p.layout]
  let left = -pattern.reduce((sum, n) => sum + (n || railWidth), 0) / 2
  const row = pattern.map((n, i) => {
    const width = n || railWidth
    const y = left + width / 2
    left += width
    const edges = n ? [-1, 1].filter(sign => pattern[i + sign] === 0) : []
    return { y, width, rail: !n, z: 0, edges }
  })
  return p.layout === 'stacked' ? [...row, ...row.map(b => ({ ...b, z: -p.height }))] : row
}
export function halfSpan(p: Prefab): number {
  return Math.max(...bands(p).map(b => Math.abs(b.y) + b.width / 2))
}

/** Furnishing centres in the local frame of one deck. */
export function furnishings(p: Prefab, width: number) {
  const items: { type: Fixture | 'board'; x: number; y: number }[] = []
  if (!p.furnished || p.kind === 'passage') return items
  const half = p.length / 2
  const hall = p.kind === 'hall'
  if (hall) {
    const gates = Math.min(8, width - 2)
    for (let i=0; i<gates; i++) items.push({ type:'gate',x:0,y:i-(gates-1)/2 })
    for (let i=0; i<4; i++) items.push({ type:'machine',x:-half+2+i,y:width/2-1 })
  }
  const count = Math.max(2,Math.round(p.length/10))
  const pitch = (p.length-8)/(count-1)
  for (let i=0; i<count; i++) {
    const x = -half+4+i*pitch
    const y = width >= 10 ? width*.18 : 0
    for (const offset of y ? [-y,y] : [0]) {
      if (!hall || Math.abs(x)>1.6) items.push({ type:'column',x,y:offset })
    }
    if (width >= 10 && (i===0 || i===count-1)) items.push({type:'board',x,y:0})
    if (i===count-1) continue
    if (!hall || Math.abs(x+pitch/2)>2) items.push({type:'seat',x:x+pitch/2,y:0})
  }
  return items
}
// Prevent the inner edge from reversing on short, broad curves.
export function bendLimit(p: Prefab): number {
  return Math.min(60, Math.floor(p.length / ((halfSpan(p) + 6) * deg)))
}
export function pose(p: Prefab, s: number, offset = 0) {
  const heading = p.angle * deg
  const k = p.bend * deg / p.length
  const arc = Math.max(-p.length / 2, Math.min(p.length / 2, s))
  const yaw = heading + arc * k
  const dx = k ? (Math.sin(yaw) - Math.sin(heading)) / k : arc * Math.cos(heading)
  const dy = k ? (Math.cos(heading) - Math.cos(yaw)) / k : arc * Math.sin(heading)
  return { x: dx + (s - arc) * Math.cos(yaw) - offset * Math.sin(yaw),
    y: dy + (s - arc) * Math.sin(yaw) + offset * Math.cos(yaw), yaw }
}

/** Invert the curved centreline at voxel centres, avoiding gaps along the outside of a bend. */
export function roomCoordinates(p: Prefab) {
  const k = p.bend * deg / p.length
  const c = Math.cos(p.angle * deg), s = Math.sin(p.angle * deg)
  return (i:number,j:number):[number,number] => {
    const x = i*c+j*s, y = j*c-i*s
    return [k ? Math.atan2(k*x,1-k*y)/k : x,k ? (1-Math.hypot(k*x,1-k*y))/k : y]
  }
}

export function roomFloor(p: Prefab, put: (x: number, y: number, station: number, lateral: number) => void) {
  const radius = Math.ceil((p.length + p.width) / 2)
  const local = roomCoordinates(p)
  for (let i = -radius; i < radius; i++) {
    for (let j = -radius; j < radius; j++) {
      const [along,across] = local(i+.5,j+.5)
      if (Math.abs(along + 1e-7) < p.length/2 && Math.abs(across + 1e-7) < p.width/2) {
        put(i, j, along, across)
      }
    }
  }
}
/** Allow more lead length on broad platforms so the two turnouts stay gentle. */
export function minimumRun(p: Prefab) {
  const turns = [p.start,p.end].some(s=>s!=='none' && s!=='parallel')
  return turns ? Math.max(24, (p.layout==='side' ? 0 : p.width)*2+10) : 4
}

export function previewSpan(p: Prefab) {
  if (tracksOnly(p)) return Math.max(p.run,p.width+8)
  const extended = p.kind==='platform' && p.tracks && (p.start!=='none'||p.end!=='none')
  return Math.max(p.width,p.length + (extended ? 2*p.run : 0))
}
