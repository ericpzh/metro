import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { attributeKey, bakedGeometry, geometryKey } from './batchGeometry.ts'
import { canonicalUntexturedMaterialKey, isOpaqueCanonicalSurface } from './materialCanonical.ts'
import { PanelAtlas, atlasUV } from './panelAtlas.ts'
import { STOREY_HEIGHT } from '../sim/constants.ts'
import { floorBand, floorHeightAt, type FloorDef } from '../sim/floors.ts'
import { ExplodedConnections } from './explodedConnections.ts'
import { buildPlanIndex, pointInPolygon, type PlanIndex } from '../sim/blockPlans.ts'
import { packKey } from '../sim/types.ts'
import type { Cell, Module } from '../sim/types.ts'

/** Cut complete triangles once, before the resulting floor becomes a rigid object. */
export function clipFloorGeometry(source: THREE.BufferGeometry, planes: readonly THREE.Plane[]): THREE.BufferGeometry {
  if (!planes.length) return source
  const geometry = source.index ? source.toNonIndexed() : source
  const attributes = Object.entries(geometry.attributes)
  const sizes = attributes.map(([, a]) => a.itemSize)
  const positionIndex = attributes.findIndex(([name]) => name === 'position')
  const positionOffset = sizes.slice(0, positionIndex).reduce((a, b) => a + b, 0)
  const output = attributes.map(() => [] as number[])
  const vertex = (index: number): number[] => attributes.flatMap(([, a]) => Array.from({length:a.itemSize}, (_, i) => a.getComponent(index, i)))
  const distance = (v: number[], plane: THREE.Plane): number => plane.normal.x*v[positionOffset]+plane.normal.y*v[positionOffset+1]+plane.normal.z*v[positionOffset+2]+plane.constant
  for (let i = 0; i < geometry.getAttribute('position').count; i += 3) {
    let polygon = [vertex(i), vertex(i+1), vertex(i+2)]
    for (const plane of planes) {
      const cut: number[][] = []
      for (let j = 0; j < polygon.length; j++) {
        const a = polygon[j], b = polygon[(j+1)%polygon.length], da = distance(a, plane), db = distance(b, plane)
        if (da >= -1e-6) cut.push(a)
        if ((da < -1e-6) !== (db < -1e-6)) {
          const t = da / (da-db)
          cut.push(a.map((value,k) => value + (b[k]-value)*t))
        }
      }
      polygon = cut
    }
    for (let j = 1; j+1 < polygon.length; j++) for (const v of [polygon[0], polygon[j], polygon[j+1]]) {
      let offset = 0
      for (let k = 0; k < attributes.length; k++) { output[k].push(...v.slice(offset,offset+sizes[k])); offset += sizes[k] }
    }
  }
  const result = new THREE.BufferGeometry()
  attributes.forEach(([name], i) => result.setAttribute(name, new THREE.Float32BufferAttribute(output[i],sizes[i])))
  if (geometry !== source) geometry.dispose()
  source.dispose()
  return result
}

/** Split the baked chunk by owned cell, independent of its painted finish. */
export function splitFrontWalls(source: THREE.BufferGeometry, cells: ReadonlySet<number>, planIndex?: PlanIndex): Array<{geometry:THREE.BufferGeometry;wall:boolean}> {
  const geometry=source.index?source.toNonIndexed():source
  const position=geometry.getAttribute('position'), normal=geometry.getAttribute('normal')
  const indices:number[][]=[[],[]]
  const center=new THREE.Vector3(),vertex=new THREE.Vector3()
  for(let i=0;i<position.count;i+=3) {
    center.set(0,0,0)
    for(let j=0;j<3;j++)center.add(vertex.fromBufferAttribute(position,i+j))
    center.multiplyScalar(1/3)
    // Nudge boundary faces into their owning voxel, including top/bottom caps.
    if(normal)center.addScaledVector(vertex.fromBufferAttribute(normal,i),-1e-4)
    const bx=Math.floor(center.x), by=Math.floor(center.y), bz=Math.floor(center.z)
    const k=packKey(bx,by,bz)
    let wall=false
    if (planIndex) {
      const bucket=planIndex.buckets.get(k)
      if (bucket) {
        for (let b=0;b<bucket.length && !wall;b++) {
          const e=bucket[b]
          if (center.x<e.x0-1e-6 || center.x>e.x1+1e-6 || center.y<e.y0-1e-6 || center.y>e.y1+1e-6) continue
          for (let p=0;p<e.polys.length;p++) if (pointInPolygon(center.x,center.y,e.polys[p])) { wall=true; break }
        }
      }
      if (!wall && !planIndex.planByKey.has(k)) wall=cells.has(k)
    } else {
      wall=cells.has(k)
    }
    indices[wall?1:0].push(i,i+1,i+2)
  }
  if(!indices[0].length || !indices[1].length) {
    if(geometry!==source)geometry.dispose()
    return [{geometry:source,wall:indices[1].length>0}]
  }
  const result=indices.flatMap((keep,index)=>{
    if(!keep.length)return []
    const part=new THREE.BufferGeometry()
    for(const [name,attribute] of Object.entries(geometry.attributes)) {
      const values=new Float32Array(keep.length*attribute.itemSize)
      for(let j=0;j<keep.length;j++)for(let k=0;k<attribute.itemSize;k++)values[j*attribute.itemSize+k]=attribute.getComponent(keep[j],k)
      part.setAttribute(name,new THREE.Float32BufferAttribute(values,attribute.itemSize))
    }
    return [{geometry:part,wall:index===1}]
  })
  if(geometry!==source)geometry.dispose()
  source.dispose()
  return result
}

/** Generated once. A tray is ordinary immutable geometry under one translated Group. */
export class ExplodedLayout {
  readonly root = new THREE.Group()
  readonly floors: THREE.Group[]
  readonly shifts: THREE.Vector3[]
  readonly floorVisible:boolean[]
  readonly wallsVisible:boolean[]
  readonly floorBounds:THREE.Box3[]
  selected: number | null = null
  connections: ExplodedConnections | null = null
  setConnections(modules:readonly Module[],offsets:ReadonlyMap<number,number>,direction:readonly [number,number]):void {
    this.connections?.dispose()
    this.connections=new ExplodedConnections(modules,this.levels,offsets,direction,this.shifts,this.floorVisible,this.floorDefs)
    this.root.add(this.connections.lines)
  }
  private readonly materials = new Map<THREE.Material, {color?: THREE.Color; emissive?: THREE.Color}>()
  private readonly hidden: Array<[THREE.Object3D, boolean]> = []
  private readonly raycaster = new THREE.Raycaster()
  private readonly pendingBuckets = new Map<string, {owner:number; wall:boolean; material:THREE.Material; geometries:THREE.BufferGeometry[]; vertices:number}>()
  private readonly pendingInstanceBuckets = new Map<string, {owner:number; material:THREE.Material; geometry:THREE.BufferGeometry; matrices:THREE.Matrix4[]}>()
  private readonly geomKeys = new WeakMap<THREE.BufferGeometry, string>()
  readonly atlas = typeof document !== 'undefined' ? new PanelAtlas() : null
  readonly floorDefs?: readonly FloorDef[]
  constructor(readonlyLevels: readonly number[], floorDefs?: readonly FloorDef[]) {
    this.levels = [...readonlyLevels]
    this.floorDefs = floorDefs
    this.floors = this.levels.map((level,index) => { const floor = new THREE.Group();floor.userData.floorIndex=index;floor.userData.levelZ=level;this.root.add(floor);return floor })
    this.shifts = this.floors.map(floor => floor.position)
    this.floorVisible=this.levels.map(()=>true)
    this.wallsVisible=this.levels.map(()=>true)
    this.floorBounds=this.levels.map(()=>new THREE.Box3())
  }
  readonly levels: readonly number[]

  hasPending(): boolean {
    return this.pendingBuckets.size > 0 || this.pendingInstanceBuckets.size > 0
  }

  private geometryKeyOf(geometry: THREE.BufferGeometry): string {
    let key = this.geomKeys.get(geometry)
    if (!key) {
      key = geometryKey(geometry)
      this.geomKeys.set(geometry, key)
    }
    return key
  }

  private flushBucket(bucket: {owner:number; wall:boolean; material:THREE.Material; geometries:THREE.BufferGeometry[]; vertices:number}): void {
    if(!bucket.geometries.length)return
    const geometry=mergeGeometries(bucket.geometries)!
    for(const part of bucket.geometries)part.dispose()
    bucket.geometries=[];bucket.vertices=0
    geometry.computeBoundingBox();geometry.computeBoundingSphere()
    const material=bucket.material.clone()
    material.onBeforeCompile=bucket.material.onBeforeCompile
    material.customProgramCacheKey=bucket.material.customProgramCacheKey
    material.clippingPlanes=null
    const color=(material as THREE.MeshBasicMaterial).color
    const emissive=(material as THREE.MeshStandardMaterial).emissive
    this.materials.set(material,{color:color?.clone(),emissive:emissive?.clone()})
    const mesh=new THREE.Mesh(geometry,material)
    mesh.userData.wall=bucket.wall
    if(bucket.wall)mesh.visible=this.wallsVisible[bucket.owner]
    mesh.matrixAutoUpdate=false
    mesh.updateMatrix()
    this.floorBounds[bucket.owner].union(geometry.boundingBox!)
    this.floors[bucket.owner].add(mesh)
  }

  private flushInstanceBucket(bucket: {owner:number; material:THREE.Material; geometry:THREE.BufferGeometry; matrices:THREE.Matrix4[]}): void {
    if(!bucket.matrices.length)return
    const material=bucket.material.clone()
    material.onBeforeCompile=bucket.material.onBeforeCompile
    material.customProgramCacheKey=bucket.material.customProgramCacheKey
    material.clippingPlanes=null
    const color=(material as THREE.MeshBasicMaterial).color
    const emissive=(material as THREE.MeshStandardMaterial).emissive
    this.materials.set(material,{color:color?.clone(),emissive:emissive?.clone()})
    const mesh=new THREE.InstancedMesh(bucket.geometry.clone(),material,bucket.matrices.length)
    bucket.matrices.forEach((matrix,index)=>mesh.setMatrixAt(index,matrix))
    mesh.instanceMatrix.needsUpdate=true
    mesh.matrixAutoUpdate=false
    mesh.updateMatrix()
    mesh.computeBoundingBox();mesh.computeBoundingSphere()
    this.floorBounds[bucket.owner].union(mesh.boundingBox!)
    this.floors[bucket.owner].add(mesh)
  }

  flushPending(): void {
    for (const bucket of this.pendingBuckets.values()) this.flushBucket(bucket)
    this.pendingBuckets.clear()
    for (const bucket of this.pendingInstanceBuckets.values()) this.flushInstanceBucket(bucket)
    this.pendingInstanceBuckets.clear()
  }

  /** Incrementally flush deferred equipment buckets within a frame budget. */
  flushPendingStep(budgetMs = 6): boolean {
    const start = typeof performance !== 'undefined' ? performance.now() : 0
    let flushed = 0
    for (const [key, bucket] of this.pendingBuckets) {
      this.pendingBuckets.delete(key)
      this.flushBucket(bucket)
      flushed++
      if (flushed >= 1 && typeof performance !== 'undefined' && performance.now() - start >= budgetMs) return !this.hasPending()
    }
    for (const [key, bucket] of this.pendingInstanceBuckets) {
      this.pendingInstanceBuckets.delete(key)
      this.flushInstanceBucket(bucket)
      flushed++
      if (flushed >= 1 && typeof performance !== 'undefined' && performance.now() - start >= budgetMs) return !this.hasPending()
    }
    return !this.hasPending()
  }

  generate(sources: readonly THREE.Object3D[], hidden: readonly THREE.Object3D[], base = 0, frontWalls?: readonly Cell[], deferFlush = false, floorDefs?: readonly FloorDef[]): void {
    const activeFloors = floorDefs ?? this.floorDefs
    const frontKeys=frontWalls && new Set(frontWalls.map(c=>packKey(c.x,c.y,c.z)))
    const frontPlanIndex = frontWalls?.some(c => c.plan || c.patches) ? buildPlanIndex(frontWalls) : undefined
    const buckets = this.pendingBuckets
    const instanceBuckets = this.pendingInstanceBuckets
    const seen = new Set<THREE.Object3D>()
    for (const source of sources) {
      source.updateWorldMatrix(true,true)
      source.traverseVisible(object => {
        if (!(object instanceof THREE.Mesh) || object instanceof THREE.BatchedMesh || seen.has(object)) return
        seen.add(object)
        const mesh = object
        let level: number | undefined
        for (let parent:THREE.Object3D|null=mesh;parent && level===undefined;parent=parent.parent) {
          level = parent.userData.levelZ
          if (level===undefined && parent.userData.levelZs?.length) level=Math.min(...parent.userData.levelZs)
        }
        const materials:THREE.Material[] = Array.isArray(mesh.material)?mesh.material:[mesh.material]
        for (let materialIndex=0;materialIndex<materials.length;materialIndex++) {
          const material = materials[materialIndex]
          const plane = material.clippingPlanes?.find(p=>p.normal.z===1 && p.normal.x===0 && p.normal.y===0)
          const owner = this.levels.indexOf(plane ? -plane.constant : level ?? floorBand(mesh.getWorldPosition(new THREE.Vector3()).z, activeFloors, base, STOREY_HEIGHT))
          if (owner<0) continue
          const instances = mesh instanceof THREE.InstancedMesh ? mesh.count : 1
          // Whole instances inside a ramp slice remain instanced; only the
          // ones crossing a clipping plane need individual triangle cuts.
          const canInstance = mesh instanceof THREE.InstancedMesh && materials.length === 1 &&
            typeof mesh.userData.wall !== 'boolean'
          const planes = material.clippingPlanes ?? []
          if(canInstance && planes.length && !mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
          const instanceBox = canInstance && planes.length ? new THREE.Box3() : null
          const local = mesh instanceof THREE.InstancedMesh ? new THREE.Matrix4() : null
          // Resolve canvas panels into the exploded atlas only for opaque surfaces
          // so transparent meshes preserve independent back-to-front depth sorting.
          const opaque = isOpaqueCanonicalSurface(material)
          let atlasRegion = null
          if (this.atlas && opaque && !canInstance && materials.length === 1 && !planes.length) {
            const uv = mesh.geometry.getAttribute('uv')
            let boundedUV = !!uv
            if (uv) for (let u = 0; u < uv.count && boundedUV; u++) boundedUV = uv.getX(u) >= 0 && uv.getX(u) <= 1 && uv.getY(u) >= 0 && uv.getY(u) <= 1
            if (boundedUV) atlasRegion = this.atlas.resolve(material)
          }
          const bucketMaterial = atlasRegion?.material ?? material
          const materialKey = atlasRegion ? bucketMaterial.uuid : (canonicalUntexturedMaterialKey(bucketMaterial, false) ?? bucketMaterial.uuid)
          for (let instance=0;instance<instances;instance++) {
            const matrix=mesh.matrixWorld.clone()
            if(mesh instanceof THREE.InstancedMesh) {
              mesh.getMatrixAt(instance,local!)
              matrix.multiply(local!)
            }
            let inside = canInstance && matrix.determinant() >= 0
            let outside = false
            if(inside && instanceBox) {
              instanceBox.copy(mesh.geometry.boundingBox!).applyMatrix4(matrix)
              for(const plane of planes) {
                const n=plane.normal, min=instanceBox.min, max=instanceBox.max
                const low=plane.constant+n.x*(n.x>=0?min.x:max.x)+n.y*(n.y>=0?min.y:max.y)+n.z*(n.z>=0?min.z:max.z)
                const high=plane.constant+n.x*(n.x>=0?max.x:min.x)+n.y*(n.y>=0?max.y:min.y)+n.z*(n.z>=0?max.z:min.z)
                if(high < -1e-6){outside=true;break}
                if(low < -1e-6)inside=false
              }
            }
            if(outside)continue
            if(inside) {
              const key=`${owner}:${materialKey}:${opaque ? this.geometryKeyOf(mesh.geometry) : mesh.geometry.uuid}`
              let bucket=instanceBuckets.get(key)
              if(!bucket){bucket={owner,material:bucketMaterial,geometry:mesh.geometry,matrices:[]};instanceBuckets.set(key,bucket)}
              bucket.matrices.push(matrix)
              continue
            }
            let geometry=bakedGeometry(mesh.geometry,matrix)
            if (materials.length>1) {
              const groups=(mesh.geometry as THREE.BufferGeometry).groups.filter(group=>group.materialIndex===materialIndex)
              const keep:number[]=[]
              for(const group of groups) for(let i=group.start;i<group.start+group.count;i++) keep.push(i)
              geometry.setIndex(keep)
              const expanded=geometry.toNonIndexed();geometry.dispose();geometry=expanded
            }
            geometry=clipFloorGeometry(geometry,material.clippingPlanes??[])
            if (!geometry.getAttribute('position').count) {geometry.dispose();continue}
            if (atlasRegion) atlasUV(geometry, atlasRegion)
            // Chunk meshes carry a boolean wall marker; equipment must stay visible.
            const parts=frontKeys && typeof mesh.userData.wall==='boolean'
              ? splitFrontWalls(geometry,frontKeys,frontPlanIndex)
              : [{geometry,wall:!frontKeys && mesh.userData.wall===true}]
            for(const {geometry,wall} of parts) {
              const key=`${owner}:${wall}:${materialKey}:${attributeKey(geometry)}`
              let bucket=buckets.get(key)
              if(!bucket){bucket={owner,wall,material:bucketMaterial,geometries:[],vertices:0};buckets.set(key,bucket)}
              bucket.geometries.push(geometry)
              bucket.vertices+=geometry.getAttribute('position').count
              // Bound the temporary inputs retained before each merge. Large
              // stations otherwise keep every baked mesh alive at once.
              if(bucket.vertices>=131072 || bucket.geometries.length>=1024)this.flushBucket(bucket)
            }
          }
        }
      })
    }
    if (!deferFlush) this.flushPending()
    for(const object of hidden)this.hidden.push([object,object.visible])
    this.hideSources()
  }
  hideSources(): void { for(const [object] of this.hidden)object.visible=false }
  setVisibility(index:number,visible:boolean,walls:boolean):void {
    if(!this.floors[index])return
    this.floorVisible[index]=visible;this.wallsVisible[index]=walls
    this.floors[index].visible=visible
    for(const mesh of this.floors[index].children)if(mesh.userData.wall)mesh.visible=walls
    this.connections?.update()
  }
  select(index:number|null):void {
    this.selected=index
    this.floors.forEach((floor,i)=>floor.traverse(object=>{
      if(!(object instanceof THREE.Mesh))return
      const material=object.material as THREE.MeshStandardMaterial, original=this.materials.get(material)!
      if(original.color)material.color.copy(original.color)
      if(original.emissive)material.emissive.copy(original.emissive)
      if(i===index) {
        if(original.color)material.color.lerp(new THREE.Color(0x58caff),.28)
        if(original.emissive)material.emissive.add(new THREE.Color(0x12364c))
      }
    }))
  }
  screenAnchor(camera:THREE.Camera,width:number,height:number):[number,number]|null {
    const index=this.selected
    if(index===null)return null
    const bounds=this.floorBounds[index],shift=this.shifts[index]
    if(bounds.isEmpty())return null
    let right=-Infinity,top=Infinity,bottom=-Infinity
    for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z]) {
      const p=new THREE.Vector3(x+shift.x,y+shift.y,z+shift.z).project(camera)
      right=Math.max(right,p.x);top=Math.min(top,p.y);bottom=Math.max(bottom,p.y)
    }
    return [(right+1)*width/2,(1-(top+bottom)/2)*height/2]
  }
  pick(x:number,y:number,camera:THREE.Camera):number|null {
    this.root.updateWorldMatrix(true,true)
    this.raycaster.setFromCamera(new THREE.Vector2(x,y),camera)
    const hit=this.raycaster.intersectObjects(this.floors.filter(floor=>floor.visible),true).find(hit=>hit.object.visible)
    return hit ? hit.object.parent!.userData.floorIndex as number : null
  }
  reset():void { for(const shift of this.shifts)shift.set(0,0,0);this.select(null);this.connections?.update() }
  offsetPoses(source:Float32Array,stride:number,floorLift=0,owners?:Map<number,number>):Float32Array {
    owners?.clear()
    const result=source.slice()
    let write=0
    for(let i=0;i+stride<=result.length;i+=stride) {
      const height=floorLift ? Math.round(source[i+2]-floorLift) : source[i+2]
      const index=this.levels.findIndex(z=>height>=z && height<z+floorHeightAt(z,this.floorDefs,0,STOREY_HEIGHT))
      if(index>=0&&!this.floorVisible[index])continue
      if(owners&&index>=0)owners.set(source[i+5],this.levels[index])
      result.set(source.subarray(i,i+stride),write)
      const shift=this.shifts[index]
      if(shift){result[write]+=shift.x;result[write+1]+=shift.y;result[write+2]+=shift.z}
      write+=stride
    }
    return result.subarray(0,write)
  }
  dispose():void {
    this.connections?.dispose()
    for (const bucket of this.pendingBuckets.values()) for (const g of bucket.geometries) g.dispose()
    this.pendingBuckets.clear()
    this.pendingInstanceBuckets.clear()
    for(const [object,visible]of this.hidden)object.visible=visible
    this.root.traverse(object=>{
      if(object instanceof THREE.InstancedMesh)object.dispose()
      if(object instanceof THREE.Mesh)object.geometry.dispose()
    })
    for(const material of this.materials.keys())material.dispose()
    this.atlas?.dispose()
    this.root.removeFromParent();this.root.clear();this.materials.clear()
  }
}
