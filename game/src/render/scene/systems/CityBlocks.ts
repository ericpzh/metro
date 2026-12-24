import type { GraphicsQuality } from '../../detailPolicy.ts'
import * as THREE from 'three'
import type { ModelMaterials } from '../../models/PieceBuilder.ts'
import { FrontageProps } from './FrontageProps.ts'
import { forestTile } from './ForestTile.ts'
import { stationFrontage, type FrontageProp } from './StationFrontage.ts'
import type { StationData } from '../../../sim/types.ts'
import kit from '../../../../../unity/Assets/StationDesigner/Resources/SkyPanoramas/CityBlocks.json' with { type: 'json' }
import type { GroundBounds } from '../../../sim/ground.ts'
import type { SkyStyle } from '../../../sim/skyStyles.ts'
import { STREET_TOP, PHOTO_DEPTH } from './PanoramaGround.ts'

// Shared with StationCityBlocks.cs. Decode each model once, including the
// recessed window frames. Only the opaque architectural parts need six faces.
function model(parts: number[], quality: GraphicsQuality, offsets?: number[], frontage = false): THREE.BufferGeometry {
  const sides = quality === 'low' ? (frontage ? 5 : 4) : quality === 'balanced' ? 5 : 6
  const positions: number[] = [], colors: number[] = [], indices: number[] = []
  const color = new THREE.Color()
  for (let i = 0; i < parts.length; i += 8) {
    offsets?.push(indices.length)
    const x = parts[i]/100, y = parts[i+1]/100, z = parts[i+2]/100
    const w = parts[i+3]/100, d = parts[i+4]/100, h = parts[i+5]/100
    color.setHex(parts[i+6])
    const lamp = parts[i+7]
    const a = x - w/2, b = x + w/2
    function face(...coords: number[]) {
      const base = positions.length/3
      positions.push(...coords)
      for (let j=0; j<coords.length; j+=3) colors.push(color.r,color.g,color.b,lamp)
      indices.push(base,base+1,base+2)
      if (coords.length===12) indices.push(base,base+2,base+3)
    }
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
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions,3))
  geo.setAttribute('paint', new THREE.Float32BufferAttribute(colors,4))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

export class CityBlocks extends THREE.Group {
  private models = new Map<number, THREE.BufferGeometry>()
  private quality: GraphicsQuality = 'high'
  private layout = ''
  private sourceCells?: StationData['cells'] | null
  private sourceModules?: StationData['modules'] | null
  private frontage?: ReturnType<typeof stationFrontage>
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
      this.frontage = data && stationFrontage(data, quality)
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
    this.props?.update(camera)
    const {x0,y0,x1,y1} = this.frontage?.bounds ?? street
    if (this.frontage) this.innerBounds.set(x0 + 14, y0 + 14, x1 + 1 - 14, y1 + 1 - 14)
    else this.innerBounds.set(x0, y0, x1 + 1, y1 + 1)
    const key = [style,x0,y0,x1,y1].join('/')
    if (this.layout !== key) {
      this.clear()
      this.streets.clear()
      this.shops.clear()
      this.clearVerges()
      // Only per-tile forest/verge geometries (id <= -2) depend on bounds/style;
      // retain shared architectural block/district geometries (id >= -1) across style switches.
      for (const [id, geo] of this.models) {
        if (id <= -2) {
          geo.dispose()
          this.models.delete(id)
        }
      }
      this.layout = key
      this.row(x0-5,y1+6,x1+11-x0,0,style,{x0,y0,x1,y1})
      this.row(x0-5,y0-5,y1+11-y0,1,style,{x0,y0,x1,y1})
      this.row(x1+6,y0-5,x1+11-x0,2,style,{x0,y0,x1,y1})
      this.row(x1+6,y1+6,y1+11-y0,3,style,{x0,y0,x1,y1})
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

  private row(x: number, y: number, length: number, side: number, style: SkyStyle, bounds: GroundBounds): void {
    const group = new THREE.Group()
    group.rotation.z = side*Math.PI/2
    group.position.set(x,y,STREET_TOP)
    this.add(group)
    const street = group.clone(false), shops = group.clone(false)
    this.streets.add(street)
    this.shops.add(shops)
    const {size, variants, blocks, districts} = kit
    const columns = Math.max(1, Math.round(length/size))
    const place = (id: number, parts: number[] | THREE.BufferGeometry, cx: number, cy: number, scale: number, parent=group) => {
      if (!this.models.has(id)) this.models.set(id,Array.isArray(parts) ? model(parts,this.quality) : parts)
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
          const tile = forestTile(cx,cy,scale,side,layer,col,columns,x,y,bounds,this.quality,verge)
          const mesh = place(-2-this.models.size,tile,cx,cy,scale,street)
          if (this.mats && verge.length) this.verges.push(new FrontageProps(mesh,verge,null,this.mats,this.quality,m=>this.backdropMaterial(m)))
          continue
        }
        const variant = (side*7+layer*11+(col+layer)*5+Math.floor((col+layer)/4))%variants
        const index = tier*variants+variant
        const district = districts[index]
        const {lots} = district
        if (layer===0 && this.mats) {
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
          const shop = place(id,blocks[id][detail],cx+lots[i+1]*scale,cy+lots[i+2],scale*lots[i+3],i<8 ? shops : group)
          const shrubs = blocks[id][planting]
          if (this.mats && i<8 && shrubs?.length)
            this.verges.push(new FrontageProps(shop,shrubs as FrontageProp[],null,this.mats,this.quality,m=>this.backdropMaterial(m)))
        }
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
    this.props?.dispose()
    this.props = undefined
    this.apron?.geometry.dispose()
    this.apron = undefined
    for (const model of this.models.values()) model.dispose()
    this.models.clear()
  }
}
