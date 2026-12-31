import type { GraphicsQuality } from '../../detailPolicy.ts'
import * as THREE from 'three'
import type { ModelMaterials } from '../../models/PieceBuilder.ts'
import { FrontageProps } from './FrontageProps.ts'
import { forestTile } from './ForestTile.ts'
import {
  emitTrackExtensionParts,
  mergeSpans,
  stationFrontage,
  trackCorridorBounds,
  type FrontageProp,
  type TrackExtension,
} from './StationFrontage.ts'
import { GROUND_TRACK_MAX_Z } from '../../../sim/structures.ts'
import type { StationData } from '../../../sim/types.ts'
import kit from '../../../../../unity/Assets/StationDesigner/Resources/SkyPanoramas/CityBlocks.json' with { type: 'json' }
import type { GroundBounds } from '../../../sim/ground.ts'
import type { SkyStyle } from '../../../sim/skyStyles.ts'
import { STREET_TOP, PHOTO_DEPTH } from './PanoramaGround.ts'

type SideTrack = TrackExtension & { localLo: number; localHi: number; cLo: number; cHi: number }

function overlapsSpans(a: number, b: number, spans: readonly [number, number][], pad = 0): boolean {
  for (const [lo, hi] of spans) if (b > lo - pad && a < hi + pad) return true
  return false
}

function splitHorizontal(a: number, b: number, cutouts: readonly [number, number][]): [number, number][] {
  let segs: [number, number][] = [[a, b]]
  for (const [c0, c1] of cutouts) {
    if (c1 <= a || c0 >= b) continue
    const next: [number, number][] = []
    for (const [s0, s1] of segs) {
      if (c1 <= s0 || c0 >= s1) { next.push([s0, s1]); continue }
      if (c0 > s0 + 0.1) next.push([s0, c0])
      if (c1 < s1 - 0.1) next.push([c1, s1])
    }
    segs = next
  }
  return segs
}

function filterDistrictParts(
  parts: readonly number[],
  cx: number,
  scale: number,
  allCorridors: readonly [number, number][],
  groundCorridors: readonly [number, number][],
): { parts: number[]; partMap: number[] } {
  const out: number[] = []
  const partCount = parts.length / 8
  const partMap = new Array<number>(partCount + 1)
  const localCutouts = (spans: readonly [number, number][], pad: number): [number, number][] =>
    spans.map(([lo, hi]) => [(lo - pad - cx) / scale, (hi + pad - cx) / scale])
  const groundCut = localCutouts(groundCorridors, 0.2)
  const planterCut = localCutouts(allCorridors, 1.0)
  let inBuildings = false
  let dropBuilding = false
  let dropTree = false
  let dropLamp = false

  for (let p = 0; p < partCount; p++) {
    partMap[p] = out.length / 8
    const idx = p * 8
    const px = parts[idx]!, py = parts[idx + 1]!, pz = parts[idx + 2]!
    const pw = parts[idx + 3]!, pd = parts[idx + 4]!, ph = parts[idx + 5]!
    const rgb = parts[idx + 6]!, paint = parts[idx + 7]!

    // Layer >= 1 buildings are emitted last, each beginning with paint === 5.
    if (paint === 5) {
      inBuildings = true
      const bx0 = cx + ((px - Math.abs(pw) / 2) / 100) * scale
      const bx1 = cx + ((px + Math.abs(pw) / 2) / 100) * scale
      dropBuilding = overlapsSpans(bx0, bx1, allCorridors, 1.5)
      if (!dropBuilding) out.push(px, py, pz, pw, pd, ph, rgb, paint)
      continue
    }
    if (inBuildings) {
      if (!dropBuilding) out.push(px, py, pz, pw, pd, ph, rgb, paint)
      continue
    }

    // Street trees: trunk (0x554737) followed immediately by crown boxes (ph < 0).
    if (rgb === 0x554737) {
      const tx = cx + (px / 100) * scale
      dropTree = overlapsSpans(tx, tx, allCorridors, 2.2)
      if (!dropTree) out.push(px, py, pz, pw, pd, ph, rgb, paint)
      continue
    }
    if (ph < 0) {
      if (!dropTree) out.push(px, py, pz, pw, pd, ph, rgb, paint)
      continue
    }
    dropTree = false

    // Street lamps: pole (0x596168) followed by arm (0x677079) and luminaire (0xdedcd2).
    if (rgb === 0x596168) {
      const lx = cx + (px / 100) * scale
      dropLamp = overlapsSpans(lx, lx, allCorridors, 1.5)
      if (!dropLamp) out.push(px, py, pz, pw, pd, ph, rgb, paint)
      continue
    }
    if (dropLamp && (rgb === 0x677079 || rgb === 0xdedcd2)) continue
    dropLamp = false

    // Base road asphalt (72 x 72 m) stays intact beneath everything.
    if (px === 0 && py === 0 && pw === 7200 && pd === 7200 && ph === 0) {
      out.push(px, py, pz, pw, pd, ph, rgb, paint)
      continue
    }

    // Wide horizontal slabs: sidewalks, inner pavement, horizontal lane lines, horizontal planters.
    const isHorizontalSidewalk = px === 0 && pw >= 6000 && pd >= 6000
    const isHorizontalEdgeLine = px === 0 && pw >= 6000 && pd <= 20 && ph === 0
    const isHorizontalPlanter = px === 0 && pw >= 4500 && rgb === 0x516740
    if (isHorizontalSidewalk || isHorizontalEdgeLine || isHorizontalPlanter) {
      const cuts = isHorizontalPlanter ? planterCut : groundCut
      if (cuts.length === 0) {
        out.push(px, py, pz, pw, pd, ph, rgb, paint)
      } else {
        const half = Math.abs(pw) / 200
        for (const [s0, s1] of splitHorizontal(-half, half, cuts)) {
          out.push(Math.round(((s0 + s1) / 2) * 100), py, pz, Math.round((s1 - s0) * 100), pd, ph, rgb, paint)
        }
      }
      continue
    }

    const wx0 = cx + ((px - Math.abs(pw) / 2) / 100) * scale
    const wx1 = cx + ((px + Math.abs(pw) / 2) / 100) * scale

    // Vertical planter strips & middle pedestrian lane.
    if (rgb === 0x506239 || rgb === 0x475c35) {
      if (overlapsSpans(wx0, wx1, allCorridors, 1.0)) continue
      out.push(px, py, pz, pw, pd, ph, rgb, paint)
      continue
    }

    // Road dashes, lane edges & crosswalks: clear only where a ground track crosses.
    if (ph === 0 && (rgb === 0xe3d5ab || rgb === 0xd7d4bb)) {
      if (groundCorridors.length > 0 && overlapsSpans(wx0, wx1, groundCorridors, 0.4)) continue
      out.push(px, py, pz, pw, pd, ph, rgb, paint)
      continue
    }

    out.push(px, py, pz, pw, pd, ph, rgb, paint)
  }
  partMap[partCount] = out.length / 8
  return { parts: out, partMap }
}

function buildSideTrackParts(
  sideTracks: readonly SideTrack[],
  style: SkyStyle,
  reach: number,
  quality: GraphicsQuality,
): number[] {
  const parts: number[] = []
  const size = kit.size
  // Road crossing intervals in side-local Y coordinates: perimeter road [-5, 5], plus 72 m cross-streets in urban styles.
  const localRoads: [number, number][] = [[-5, 5]]
  if (style !== 'trees') {
    for (let y = size; y - 5 < reach; y += size) localRoads.push([y - 5, Math.min(reach, y + 5)])
  }
  const emitLocal = (
    uCenter: number,
    localYStart: number,
    localYLen: number,
    widthU: number,
    zBottom: number,
    heightZ: number,
    rgb: number,
    paint = 0,
  ) => {
    parts.push(
      Math.round(uCenter * 100),
      Math.round(localYStart * 100),
      Math.round(zBottom * 100),
      Math.round(widthU * 100),
      Math.round(localYLen * 100),
      Math.round(heightZ * 100),
      rgb,
      paint,
    )
  }

  // Merge nearby ground tracks into continuous rail corridors for inter-track ballast fill & outer corridor fencing.
  const groundTracks = sideTracks.filter(t => t.z <= GROUND_TRACK_MAX_Z).sort((a, b) => a.cLo - b.cLo)
  const groundGroups: { lo: number; hi: number; ballast: boolean }[] = []
  for (const gt of groundTracks) {
    const prev = groundGroups[groundGroups.length - 1]
    if (prev && gt.cLo <= prev.hi + 4) {
      prev.hi = Math.max(prev.hi, gt.cHi)
      prev.ballast = prev.ballast || gt.ballast
    } else {
      groundGroups.push({ lo: gt.cLo, hi: gt.cHi, ballast: gt.ballast })
    }
  }
  const nonRoadSegs = splitHorizontal(-5, reach, localRoads)
  for (const g of groundGroups) {
    const gc = (g.lo + g.hi) / 2
    const gw = g.hi - g.lo
    for (const [y0, y1] of nonRoadSegs) {
      if (y1 <= 5) continue
      emitLocal(gc, y0, y1 - y0, gw, 0.02, 0.02, g.ballast ? 0x6b6d6a : 0x8e908b, g.ballast ? 8 : 6)
      // Subtle railway boundary curb & low security rail along outer corridor edges (between cross-streets).
      for (const edgeX of [g.lo - 0.10, g.hi + 0.10]) {
        emitLocal(edgeX, y0, y1 - y0, 0.16, 0.03, 0.18, 0x9ea09a, 6)
        if (quality !== 'low') {
          emitLocal(edgeX, y0, y1 - y0, 0.06, 1.05, 0.06, 0x4c535a, 0)
          emitLocal(edgeX, y0, y1 - y0, 0.05, 0.62, 0.05, 0x4c535a, 0)
          const postPitch = quality === 'balanced' ? 8 : 4
          const postMax = Math.min(y1 - 0.5, 140)
          for (let py = Math.ceil((y0 + 0.5) / postPitch) * postPitch; py <= postMax; py += postPitch) {
            emitLocal(edgeX, py - 0.04, 0.08, 0.08, 0.21, 0.92, 0x464d54, 0)
          }
        }
      }
    }
  }

  for (const t of sideTracks) {
    const uc = (t.localLo + t.localHi) / 2
    const distBase = t.length
    const distEnd = distBase + reach + 5
    const crossings: [number, number][] = localRoads.map(([r0, r1]) => [distBase + r0 + 5, distBase + r1 + 5])
    const isRoad = (dist: number) => {
      const ly = dist - distBase - 5
      for (const [r0, r1] of localRoads) if (ly >= r0 - 0.5 && ly <= r1 + 0.5) return true
      return false
    }
    emitTrackExtensionParts(
      (uCenter, distStart, distLen, widthU, zBottom, heightZ, rgb, paint = 0) => {
        emitLocal(uCenter, -5 + (distStart - distBase), distLen, widthU, zBottom, heightZ, rgb, paint)
      },
      uc, t, distBase, distEnd, quality, crossings, isRoad,
    )
  }
  return parts
}

// Shared with StationCityBlocks.cs. Decode each model once, including the
// recessed window frames. Only the opaque architectural parts need six faces.
function model(parts: number[], quality: GraphicsQuality, offsets?: number[], frontage = false, variant = ''): THREE.BufferGeometry {
  const sides = quality === 'low' ? (frontage ? 5 : 4) : quality === 'balanced' ? 5 : 6
  const positions: number[] = [], colors: number[] = [], indices: number[] = []
  const color = new THREE.Color()
  // Named lots store millimetre quads. Legacy lots and street props use centimetre boxes.
  const stride = variant ? 14 : 8
  for (let i = 0; i < parts.length; i += stride) {
    offsets?.push(indices.length)
    color.setHex(parts[i+stride-2])
    const lamp = parts[i+stride-1]
    function face(...coords: number[]) {
      const base = positions.length/3
      positions.push(...coords)
      for (let j=0; j<coords.length; j+=3) colors.push(color.r,color.g,color.b,lamp)
      indices.push(base,base+1,base+2)
      if (coords.length===12) indices.push(base,base+2,base+3)
    }
    if (variant) {
      face(...parts.slice(i,i+12).map(mm=>mm/1000))
      continue
    }
    const x = parts[i]/100, y = parts[i+1]/100, z = parts[i+2]/100
    const w = parts[i+3]/100, d = parts[i+4]/100, h = parts[i+5]/100
    const a = x - w/2, b = x + w/2
    if (h < 0) {
      // A low-poly crown with a narrow base and a broad middle ring.
      const point = (j: number, level: number) => {
        const angle = j*2*Math.PI/sides + x
        const radius = level === 1 ? 1 : .38
        return [x+w*radius*Math.cos(angle), y+d*radius*Math.sin(angle), z-h*(level-1)]
      }
      for (let j=0; j<sides; j++) {
        if (quality==='low') {
          // A second ring rounds out the trees closest to the station.
          const ring = (i: number, sign: number) => {
            if (!frontage) return point(i,1)
            const angle = i*2*Math.PI/sides + x + sign*.18
            return [x+w*Math.cos(angle)*.88, y+d*Math.sin(angle)*.88, z-sign*h*.46]
          }
          if (frontage) face(...ring(j,-1),...ring(j+1,-1),...ring(j+1,1),...ring(j,1))
          face(...ring(j,1),...ring(j+1,1),x,y,z-h)
          face(...ring(j+1,-1),...ring(j,-1),x,y,z+h)
          continue
        }
        for (let k=0; k<2; k++) face(...point(j,k),...point(j+1,k),...point(j+1,k+1),...point(j,k+1))
        face(x,y,z-h,...point(j,2),...point(j+1,2),x,y,z-h)
        face(x,y,z+h,...point(j+1,0),...point(j,0),x,y,z+h)
      }
      continue
    }
    if (!h) {
      face(a,y,z, b,y,z, b,y+d,z, a,y+d,z)
      continue
    }
    if (w) face(a,y,z, b,y,z, b,y,z+h, a,y,z+h)
    if (d) {
      const start = d < 0 ? y-d : y, end = d < 0 ? y : y+d
      face(b,start,z, b,end,z, b,end,z+h, b,start,z+h)
    }
    if (!d || !w) continue
    face(b,y+d,z, a,y+d,z, a,y+d,z+h, b,y+d,z+h)
    face(a,y+d,z, a,y,z, a,y,z+h, a,y+d,z+h)
    face(a,y,z+h, b,y,z+h, b,y+d,z+h, a,y+d,z+h)
    if (quality==='high' || lamp!==5) face(a,y+d,z, b,y+d,z, b,y,z, a,y,z)
  }
  offsets?.push(indices.length)
  const geo = new THREE.BufferGeometry()
  if (variant) geo.name = 'building-' + variant
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions,3))
  geo.setAttribute('paint', new THREE.Float32BufferAttribute(colors,4))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function frontageSignature(frontage: ReturnType<typeof stationFrontage> | null | undefined, quality: GraphicsQuality): string {
  if (!frontage) return `none:${quality}`
  let h = 2166136261
  const mix = (n: number) => { h = Math.imul(h ^ (n | 0), 16777619) }
  const b = frontage.bounds
  mix(b.x0); mix(b.x1); mix(b.y0); mix(b.y1)
  const parts = frontage.parts
  mix(parts.length)
  for (let i = 0; i < parts.length; i++) mix(parts[i])
  const props = frontage.props
  mix(props.length)
  for (let i = 0; i < props.length; i++) {
    const p = props[i]
    mix(p.kind.charCodeAt(0)); mix(Math.round(p.x * 100)); mix(Math.round(p.y * 100)); mix(Math.round(p.z * 100))
    mix(Math.round(p.scale * 100)); mix(p.start); mix(p.end)
  }
  const tracks = frontage.tracks
  mix(tracks.length)
  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i]
    mix(t.vertical ? 1 : 0); mix(t.high ? 1 : 0); mix(t.lo); mix(t.hi); mix(t.cap); mix(t.z); mix(t.d); mix(t.span)
  }
  return `${quality}:${parts.length}:${props.length}:${tracks.length}:${h >>> 0}`
}

export class CityBlocks extends THREE.Group {
  private models = new Map<number, THREE.BufferGeometry>()
  private quality: GraphicsQuality = 'high'
  private layout = ''
  private sourceCells?: StationData['cells'] | null
  private sourceModules?: StationData['modules'] | null
  private frontage?: ReturnType<typeof stationFrontage>
  private frontageKey = ''
  private apron?: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private readonly streets = new THREE.Group()
  private readonly shops = new THREE.Group()
  private forward = new THREE.Vector3()
  private facade: THREE.ShaderMaterial

  private props?: FrontageProps
  private verges: FrontageProps[] = []
  private mats?: ModelMaterials
  private readonly horizon: THREE.Color
  private readonly innerBounds = new THREE.Vector4()
  private readonly propMaterials = new Map<THREE.Material, THREE.Material>()

  constructor(lighting: THREE.Vector4, horizon: THREE.Color, mats?: ModelMaterials) {
    super()
    this.mats = mats
    this.horizon = horizon
    this.name = 'Panorama streets'
    this.visible = false
    this.facade = new THREE.ShaderMaterial({
      uniforms: { lightPhase: {value:lighting}, haze: {value:horizon}, depthLimit: {value:PHOTO_DEPTH}, innerBounds: {value:this.innerBounds} },
      vertexShader: `
        attribute vec4 paint;
        uniform vec4 lightPhase;
        varying vec3 shade;
        varying float distanceZ;
        varying vec4 surface;
        void main() {
          vec4 view = modelViewMatrix * vec4(position,1.);
          gl_Position = projectionMatrix * view;
          distanceZ = -view.z;
          vec3 n = normalize(mat3(modelMatrix)*normal);
          surface = vec4((modelMatrix*vec4(position,1.)).xyz,paint.w);
          if (paint.w==5. && abs(n.z)>.5) surface.w = 0.;
          float sun = max(0.,dot(n,normalize(vec3(lightPhase.z,-.56,.92))));
          vec3 direct = mix(vec3(1.),vec3(1.3,.78,.49),lightPhase.y);
          vec3 tint = vec3(.014,.022,.04) + lightPhase.x*(vec3(.42,.48,.56)+sun*direct*.68);
          shade = paint.rgb*tint*(.65+.35*smoothstep(0.,14.,position.z));
          if(paint.w>0. && paint.w<3.5) shade += lightPhase.w*(paint.w>2.5?vec3(.125,.095,.065):paint.w>1.5?vec3(.33,.34,.29):vec3(.54,.32,.13));
        }`,
      fragmentShader: `
        uniform vec3 haze;
        uniform float depthLimit;
        uniform vec4 lightPhase;
        uniform vec4 innerBounds;
        varying vec4 surface;
        varying vec3 shade;
        varying float distanceZ;
        float hashCell(vec3 p) {
          p = fract(p*.1031);
          p += dot(p,p.yzx+33.33);
          return fract((p.x+p.y)*p.z);
        }
        void main() {
          vec2 outDelta = max(vec2(0.0), max(innerBounds.xy - surface.xy, surface.xy - innerBounds.zw));
          float outDist = length(outDelta);
          vec3 color = shade;
          if (surface.w>9.5) {
            float edgeBlend = smoothstep(0.0, 5.5, outDist);
            vec3 stationGround = mix(vec3(0.009, 0.013, 0.021), vec3(0.165, 0.168, 0.184), lightPhase.x);
            color *= mix(1.0, .84+.32*hashCell(floor(surface.xyz*12.)), edgeBlend);
            color = mix(stationGround, color, edgeBlend);
          } else if (surface.w>8.5) {
            color *= .48+.88*hashCell(floor(surface.xyz*17.))+.32*hashCell(floor(surface.xyz*4.));
          } else if (surface.w>7.5) {
            color *= .65+.55*hashCell(floor(surface.xyz*38.))+.22*hashCell(floor(surface.xyz*3.));
          } else if (surface.w>6.5) {
            color *= .74+.55*hashCell(floor(surface.xyz*1.2));
          } else if (surface.w>5.5) {
            color *= .84+.32*hashCell(floor(surface.xyz*12.));
          } else if (surface.w>4.5) {
            vec2 uv = vec2((surface.x+surface.y)/3.1,(surface.z-1.)/3.45);
            vec2 mask = 1.-smoothstep(vec2(.34,.26),vec2(.42,.34),abs(fract(uv)-.5));
            float room = hashCell(vec3(floor(uv),17.));
            vec3 glass = color*vec3(.33,.46,.58)*(.65+.55*room);
            if (room>.78) glass += lightPhase.w*vec3(.39,.25,.12);
            color = mix(color,glass,mask.x*mask.y);
          } else if (surface.w>3.5) {
            float leaf = hashCell(floor(surface.xyz*8.));
            if (leaf<.12) discard;
            color *= .58+.64*leaf+.36*hashCell(floor(surface.xyz*2.));
          }
          float t = clamp(outDist / max(1.0, depthLimit), 0.0, 1.0);
          float edgeEase = smoothstep(0.0, 18.0, outDist);
          float backdropHaze = clamp((1.0 - exp(-outDist * 0.0085)) * mix(0.55, 1.0, edgeEase), 0.0, 1.0);
          backdropHaze = mix(backdropHaze, 1.0, smoothstep(0.55, 0.96, t));
          float sceneFog = smoothstep(120.0, depthLimit, distanceZ);
          float totalHaze = 1.0 - (1.0 - sceneFog) * (1.0 - backdropHaze);
          gl_FragColor = vec4(mix(color, haze, totalHaze), 1.);
          #include <colorspace_fragment>
        }`,
    })
  }

  update(style: SkyStyle, street?: GroundBounds | null, camera?: THREE.Camera, data?: StationData | null,
    quality: GraphicsQuality = 'high'): void {
    this.visible = false
    if (quality !== this.quality) {
      this.clearModels()
      this.quality = quality
    }
    if (!street || !camera || (style !== 'cbd' && style !== 'apartments' && style !== 'trees')) return
    if ((data?.cells ?? null) !== this.sourceCells || (data?.modules ?? null) !== this.sourceModules) {
      this.sourceCells = data?.cells ?? null
      this.sourceModules = data?.modules ?? null
      const nextFrontage = data && stationFrontage(data, quality)
      const nextKey = frontageSignature(nextFrontage, quality)
      if (nextKey !== this.frontageKey) {
        this.frontageKey = nextKey
        this.frontage = nextFrontage
        this.props?.dispose()
        this.props = undefined
        this.apron?.removeFromParent()
        this.apron?.geometry.dispose()
        this.apron = undefined
        if (this.frontage) {
          const offsets: number[] = []
          this.apron = new THREE.Mesh(model(this.frontage.parts, quality, offsets, true), this.facade)
          if (this.mats) this.props = new FrontageProps(this.apron,this.frontage.props,offsets,this.mats,quality,m=>this.backdropMaterial(m))
          this.apron.name = 'Station frontage'
          this.apron.position.z = STREET_TOP
          this.apron.raycast = () => {}
        }
      }
    }
    this.props?.update(camera)
    const {x0,y0,x1,y1} = this.frontage?.bounds ?? street
    if (this.frontage) this.innerBounds.set(x0 + 14, y0 + 14, x1 + 1 - 14, y1 + 1 - 14)
    else this.innerBounds.set(x0, y0, x1 + 1, y1 + 1)
    const extTracks = this.frontage?.tracks ?? []
    const tracksKey = extTracks.length === 0 ? '' : extTracks
      .map(t => `${t.vertical?1:0},${t.high?1:0},${t.lo},${t.hi},${t.cap},${t.z},${t.d},${t.span},${t.ballast?1:0},${t.power},${t.catenaryStyle},${t.railing},${t.mastSign}`)
      .join(';')
    const key = tracksKey ? [style,x0,y0,x1,y1,tracksKey].join('/') : [style,x0,y0,x1,y1].join('/')
    if (this.layout !== key) {
      this.clear()
      this.streets.clear()
      this.shops.clear()
      this.clearVerges()
      // Only per-tile forest/verge/corridor geometries (id <= -2) depend on bounds/style/tracks;
      // retain shared architectural block/district geometries (id >= -1) across style switches.
      for (const [id, geo] of this.models) {
        if (id <= -2) {
          geo.dispose()
          this.models.delete(id)
        }
      }
      this.layout = key
      const bySide: SideTrack[][] = [[], [], [], []]
      for (const t of extTracks) {
        let side: number, localLo: number, localHi: number, mastSign: 1 | -1
        if (t.vertical && t.high) {
          side = 0; localLo = t.lo - (x0 - 5); localHi = t.hi - (x0 - 5); mastSign = t.mastSign
        } else if (!t.vertical && !t.high) {
          side = 1; localLo = t.lo - (y0 - 5); localHi = t.hi - (y0 - 5); mastSign = t.mastSign
        } else if (t.vertical && !t.high) {
          side = 2; localLo = (x1 + 6) - t.hi; localHi = (x1 + 6) - t.lo; mastSign = t.mastSign === 1 ? -1 : 1
        } else {
          side = 3; localLo = (y1 + 6) - t.hi; localHi = (y1 + 6) - t.lo; mastSign = t.mastSign === 1 ? -1 : 1
        }
        const [cLo, cHi] = trackCorridorBounds({ lo: localLo, hi: localHi, span: t.span })
        bySide[side]!.push({ ...t, mastSign, localLo, localHi, cLo, cHi })
      }
      this.row(x0-5,y1+6,x1+11-x0,0,style,{x0,y0,x1,y1},bySide[0]!)
      this.row(x0-5,y0-5,y1+11-y0,1,style,{x0,y0,x1,y1},bySide[1]!)
      this.row(x1+6,y0-5,x1+11-x0,2,style,{x0,y0,x1,y1},bySide[2]!)
      this.row(x1+6,y1+6,y1+11-y0,3,style,{x0,y0,x1,y1},bySide[3]!)
      this.add(this.streets,this.shops)
    }
    for (const verge of this.verges) verge.update(camera)
    if (this.apron && !this.apron.parent) this.add(this.apron)
    // A shallow orthographic orbit can start behind the near street.
    // In perspective, retain side streets in the peripheral field of view.
    const perspective = camera instanceof THREE.PerspectiveCamera
    const eye = camera.position
    camera.getWorldDirection(this.forward)
    const {x,y} = this.forward
    const overhead = this.forward.z < -.86
    const facing = [y,-x,-y,x]
    const inside = [eye.y<=y1+1,eye.x>=x0,eye.y>=y0,eye.x<=x1+1]
    for (let i=0;i<4;i++) {
      this.children[i].visible = overhead || facing[i] > .001 || (perspective && inside[i])
      this.shops.children[i].visible = this.children[i].visible || this.forward.z < -.53
    }
    this.visible = true
  }

  private row(x: number, y: number, length: number, side: number, style: SkyStyle, bounds: GroundBounds, sideTracks: readonly SideTrack[] = []): void {
    const group = new THREE.Group()
    group.rotation.z = side*Math.PI/2
    group.position.set(x,y,STREET_TOP)
    this.add(group)
    const street = group.clone(false), shops = group.clone(false)
    this.streets.add(street)
    this.shops.add(shops)
    const {size, variants, blocks, districts} = kit
    const columns = Math.max(1, Math.round(length/size))
    const allCorridors = mergeSpans(sideTracks.map(t => [t.cLo, t.cHi] as [number, number]))
    const groundCorridors = mergeSpans(sideTracks.filter(t => t.z <= GROUND_TRACK_MAX_Z).map(t => [t.cLo, t.cHi] as [number, number]), 4)
    const place = (id: number, parts: number[] | THREE.BufferGeometry, cx: number, cy: number, scale: number, parent=group) => {
      if (!this.models.has(id)) {
        const block = blocks[id]
        const variant = block && 'variant' in block ? block.variant : ''
        this.models.set(id,Array.isArray(parts) ? model(parts,this.quality,undefined,false,variant) : parts)
      }
      const mesh = new THREE.Mesh(this.models.get(id),this.facade)
      if (id < -1) mesh.name = style==='trees' ? 'Forest tile' : 'City verge'
      mesh.position.set(cx,cy,0)
      mesh.scale.x = scale
      mesh.raycast = () => {}
      parent.add(mesh)
      return mesh
    }
    const detail = this.quality === 'high' ? 'parts' : this.quality
    const planting = this.quality==='high' ? 'plants' : this.quality==='balanced' ? 'balancedPlants' : 'lowPlants'
    place(-1,kit.edge.parts,(length-5)/2,-5,(length-5)/size,street)
    // Fit the central columns once. Extend both ends in whole tiles,
    // with one extra corner per side so adjoining streets never overlap.
    for (let layer=0; layer*size<PHOTO_DEPTH; layer++) {
      const tier = Math.min(2,layer) + (style === 'cbd' ? 3 : 0)
      for (let col=-layer; col<=columns+layer; col++) {
        const scale = col<0 || col>=columns ? 1 : length/(columns*size)
        const cx = col>=columns ? length+(col-columns+.5)*size : (col+.5)*size*scale
        const cy = layer*size
        if (style==='trees') {
          const verge: FrontageProp[] = []
          const tile = forestTile(cx,cy,scale,side,layer,col,columns,x,y,bounds,this.quality,verge,allCorridors)
          const mesh = place(-2-this.models.size,tile,cx,cy,scale,street)
          if (this.mats && verge.length) this.verges.push(new FrontageProps(mesh,verge,null,this.mats,this.quality,m=>this.backdropMaterial(m)))
          continue
        }
        const variant = (side*7+layer*11+(col+layer)*5+Math.floor((col+layer)/4))%variants
        const index = tier*variants+variant
        const district = districts[index]
        const {lots} = district
        const tileHitsCorridor = allCorridors.length > 0 && overlapsSpans(cx - 36 * scale, cx + 36 * scale, allCorridors, 3)
        if (tileHitsCorridor) {
          const filtered = filterDistrictParts(district[detail], cx, scale, allCorridors, groundCorridors)
          if (layer === 0 && this.mats) {
            const offsets: number[] = []
            const tile = model(filtered.parts, this.quality, offsets)
            const mesh = place(-2 - this.models.size, tile, cx, cy, scale, street)
            const verge: FrontageProp[] = []
            for (const p of district[planting]) {
              const wx = cx + p.x * scale
              const halfW = p.kind === 'grass'
                ? (Math.abs(p.angle) < 0.5 ? p.scale * 0.5 * scale : (p.depth ?? 1.9) * 0.5 * scale) + 0.8
                : 2.2
              if (overlapsSpans(wx - halfW, wx + halfW, allCorridors)) continue
              verge.push({
                ...p,
                start: offsets[filtered.partMap[p.start]!] ?? 0,
                end: offsets[filtered.partMap[p.end]!] ?? 0,
              } as FrontageProp)
            }
            if (verge.length) this.verges.push(new FrontageProps(mesh, verge, null, this.mats, this.quality, m => this.backdropMaterial(m)))
          } else {
            const tile = model(filtered.parts, this.quality)
            const mesh = place(-2 - this.models.size, tile, cx, cy, scale, layer === 0 ? street : group)
            if (layer > 0) mesh.name = ''
          }
        } else if (layer===0 && this.mats) {
          // Only the nearest tiles need independent, writable tree indices.
          const offsets: number[] = []
          const tile = model(district[detail],this.quality,offsets)
          const mesh = place(-2-this.models.size,tile,cx,cy,scale,street)
          const verge = district[planting].map(p=>({...p,start:offsets[p.start],end:offsets[p.end]}))
          this.verges.push(new FrontageProps(mesh,verge as FrontageProp[],null,this.mats,this.quality,m=>this.backdropMaterial(m)))
        } else {
          place(blocks.length+index,district[detail],cx,cy,scale,layer===0 ? street : group)
        }
        for (let i=0; i<lots.length; i+=4) {
          const id = lots[i]
          const lotCx = cx + lots[i+1]*scale
          const lotScale = scale * lots[i+3]
          if (allCorridors.length > 0) {
            const halfW = (blocks[id].width + 1.4) * 0.5 * lotScale
            if (overlapsSpans(lotCx - halfW, lotCx + halfW, allCorridors, 1.5)) continue
          }
          const shop = place(id,blocks[id][detail],lotCx,cy+lots[i+2],lotScale,i<8 ? shops : group)
          const shrubs = blocks[id][planting]
          if (this.mats && i<8 && shrubs?.length)
            this.verges.push(new FrontageProps(shop,shrubs as FrontageProp[],null,this.mats,this.quality,m=>this.backdropMaterial(m)))
        }
      }
    }
    if (sideTracks.length > 0) {
      const reach = Math.ceil(PHOTO_DEPTH / size) * size
      const trackParts = buildSideTrackParts(sideTracks, style, reach, this.quality)
      if (trackParts.length > 0) {
        const mesh = place(-2 - this.models.size, model(trackParts, this.quality), 0, 0, 1, street)
        mesh.name = 'Backdrop tracks'
      }
    }
  }

  private backdropMaterial(source: THREE.Material): THREE.Material {
    let cloned = this.propMaterials.get(source)
    if (cloned) return cloned
    cloned = source.clone()
    cloned.name = `${source.name || 'backdrop'} (backdrop)`
    if ('fog' in cloned) (cloned as THREE.MeshStandardMaterial).fog = true
    const prevCacheKey = source.customProgramCacheKey?.bind(source)
    const prevCompile = source.onBeforeCompile?.bind(source)
    const haze = this.horizon
    const inner = this.innerBounds
    cloned.customProgramCacheKey = () => `${prevCacheKey ? prevCacheKey() : ''}|backdrop-haze`
    cloned.onBeforeCompile = (shader, renderer) => {
      prevCompile?.(shader, renderer)
      shader.uniforms.backdropHaze = { value: haze }
      shader.uniforms.backdropDepthLimit = { value: PHOTO_DEPTH }
      shader.uniforms.backdropInnerBounds = { value: inner }
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec2 vBackdropWorldXY;`,
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          vec4 bdWorld = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
            bdWorld = instanceMatrix * bdWorld;
          #endif
          bdWorld = modelMatrix * bdWorld;
          vBackdropWorldXY = bdWorld.xy;`,
        )
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <fog_pars_fragment>',
          `#include <fog_pars_fragment>
          varying vec2 vBackdropWorldXY;
          uniform vec3 backdropHaze;
          uniform float backdropDepthLimit;
          uniform vec4 backdropInnerBounds;`,
        )
        .replace(
          '#include <fog_fragment>',
          `#include <fog_fragment>
          vec2 bdOutDelta = max(vec2(0.0), max(backdropInnerBounds.xy - vBackdropWorldXY, vBackdropWorldXY - backdropInnerBounds.zw));
          float bdOutDist = length(bdOutDelta);
          float bdT = clamp(bdOutDist / max(1.0, backdropDepthLimit), 0.0, 1.0);
          float bdEase = smoothstep(0.0, 18.0, bdOutDist);
          float bdHaze = clamp((1.0 - exp(-bdOutDist * 0.0085)) * mix(0.55, 1.0, bdEase), 0.0, 1.0);
          bdHaze = mix(bdHaze, 1.0, smoothstep(0.55, 0.96, bdT));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, backdropHaze, bdHaze);`,
        )
    }
    this.propMaterials.set(source, cloned)
    return cloned
  }

  dispose(): void {
    this.removeFromParent()
    this.facade.dispose()
    this.clearModels()
    for (const mat of this.propMaterials.values()) mat.dispose()
    this.propMaterials.clear()
  }

  private clearVerges(): void {
    for (const verge of this.verges) verge.dispose()
    this.verges.length = 0
  }

  private clearModels(): void {
    this.clearVerges()
    this.clear()
    this.streets.clear()
    this.shops.clear()
    this.layout = ''
    this.sourceCells = undefined
    this.sourceModules = undefined
    this.frontage = undefined
    this.frontageKey = ''
    this.props?.dispose()
    this.props = undefined
    this.apron?.geometry.dispose()
    this.apron = undefined
    for (const model of this.models.values()) model.dispose()
    this.models.clear()
  }
}
