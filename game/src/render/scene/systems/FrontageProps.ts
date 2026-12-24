import * as THREE from 'three'
import { TREE_VARIANTS } from '../../../sim/trees.ts'
import { batchStaticParts } from '../../batchStaticModule.ts'
import type { GraphicsQuality } from '../../detailPolicy.ts'
import { disposeObject, type ModelMaterials } from '../../models/PieceBuilder.ts'
import { grassBlades } from '../../models/pieces/OutdoorGrassGeometry.ts'
import { woodBench } from '../../models/pieces/BenchModel.ts'
import { treeGeometriesFor } from '../../models/pieces/TreeModel.ts'
import { withModelDetail } from '../../models/tierGeometry.ts'
import type { FrontageProp } from './StationFrontage.ts'
import { STREET_TOP } from './PanoramaGround.ts'

type Kind = FrontageProp['kind']

// Render the nearest props with the station assets. Collapse just their
// corresponding proxy triangles in the single, otherwise static apron mesh.
export class FrontageProps {
  private batches = new Map<Kind, {mesh: THREE.InstancedMesh; local: THREE.Matrix4}[]>()
  private near: boolean[]
  private bench?: THREE.Group
  private grass?: THREE.BufferGeometry
  private world = new THREE.Vector3()
  private view = new THREE.Frustum()
  private sphere = new THREE.Sphere()
  private original?: THREE.BufferAttribute['array']
  private focus = new THREE.Vector3()
  private transform = new THREE.Matrix4()
  private instance = new THREE.Matrix4()

  private apron: THREE.Mesh
  private props: FrontageProp[]
  private offsets: number[] | null
  private mats: ModelMaterials
  private quality: GraphicsQuality
  private resolveMaterial: (material: THREE.Material) => THREE.Material
  private scale = new THREE.Vector3()

  constructor(apron: THREE.Mesh, props: FrontageProp[], offsets: number[] | null,
    mats: ModelMaterials, quality: GraphicsQuality,
    resolveMaterial: (material: THREE.Material) => THREE.Material = m => m) {
    this.apron = apron
    this.props = props
    this.offsets = offsets
    this.mats = mats
    this.quality = quality
    this.resolveMaterial = resolveMaterial
    this.near = props.map(()=>false)
    if (props.some(p=>p.end>p.start)) this.original = apron.geometry.index!.array.slice()
  }

  private create(kind: Kind) {
    const count = this.props.filter(p=>p.kind===kind).length * (kind==='grass' ? 21 : 1)
    const batches: {mesh: THREE.InstancedMesh; local: THREE.Matrix4}[] = []
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], local = new THREE.Matrix4()) => {
      const resolved = Array.isArray(material)
        ? material.map(m => this.resolveMaterial(m))
        : this.resolveMaterial(material)
      const mesh = new THREE.InstancedMesh(geometry,resolved,count)
      mesh.name = 'Frontage '+kind
      mesh.count = 0
      mesh.raycast = () => {}
      this.apron.add(mesh)
      batches.push({mesh,local})
    }
    // Step backdrop prop geometry down one tier relative to in-station models
    // so distant exterior parks/verges stay lightweight without touching station detail.
    const propDetail: GraphicsQuality = this.quality === 'high' ? 'balanced' : 'low'
    if (kind==='grass') {
      this.grass = grassBlades(0,undefined,'balanced')
      add(this.grass,this.mats.outdoorSurface)
    } else if (kind==='bench') {
      const bench = this.bench = withModelDetail(propDetail,()=>woodBench(this.mats,2))
      batchStaticParts(bench)
      bench.updateMatrixWorld()
      bench.traverse(m=>{ if (m instanceof THREE.Mesh) add(m.geometry,m.material,m.matrixWorld) })
    } else {
      const index = TREE_VARIANTS.indexOf(kind)
      const tree = treeGeometriesFor(kind,propDetail)
      add(tree.branches,this.mats.treeVariantBark[index])
      add(tree.leaves,this.mats.treeVariantLeaves[index])
    }
    this.batches.set(kind,batches)
    return batches
  }

  update(camera: THREE.Camera): void {
    const focus = this.focus.copy(camera.position)
    if (camera instanceof THREE.OrthographicCamera) {
      // In parallel projection the camera can be far behind a close crop.
      const direction = camera.getWorldDirection(this.focus)
      if (direction.z < -.05) {
        direction.multiplyScalar((STREET_TOP-camera.position.z)/direction.z).add(camera.position)
        focus.z = STREET_TOP+(camera.top-camera.bottom)/(2*camera.zoom)
      } else focus.copy(camera.position)
    }
    const radius = this.quality==='high' ? 52 : this.quality==='balanced' ? 50 : 48
    this.view.setFromProjectionMatrix(this.instance.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    this.apron.updateWorldMatrix(true,false)
    const index = this.apron.geometry.index!
    let changed = false
    for (let i=0;i<this.props.length;i++) {
      const p = this.props[i]
      const distance2 = this.world.set(p.x,p.y,p.z).applyMatrix4(this.apron.matrixWorld).distanceToSquared(focus)
      // The opposite verge is another road width beyond the park.
      const reach = this.offsets ? radius : radius+18
      // Instancing batches many plants together. Exclude offscreen plants
      // with generous padding so rotations never reveal a missing crown.
      this.sphere.set(this.world,p.kind==='grass' ? p.scale : this.offsets ? 9 : 16)
      const near = distance2 < (reach+(this.near[i] ? 5 : 0))**2 && this.view.intersectsSphere(this.sphere)
      if (this.near[i]===near) continue
      this.near[i] = near
      const a = this.offsets?.[p.start] ?? p.start, b = this.offsets?.[p.end] ?? p.end
      if (a!==b) {
        if (near) index.array.fill(0,a,b)
        else index.array.set(this.original!.subarray(a,b),a)
        index.needsUpdate = true
      }
      changed = true
    }
    if (!changed) return
    for (const batch of this.batches.values()) for (const {mesh} of batch) mesh.count = 0
    for (let i=0;i<this.props.length;i++) {
      if (!this.near[i]) continue
      const p = this.props[i]
      const batch = this.batches.get(p.kind) ?? this.create(p.kind)
      this.transform.makeRotationZ(p.angle)
      if (p.kind==='grass') {
        const mesh = batch[0].mesh
        this.transform.setPosition(p.x,p.y,p.z)
        this.transform.scale(this.scale.set(p.scale/7,p.depth!/3,1.35))
        for (let x=-3;x<=3;x++) for (let y=-1;y<=1;y++) {
          this.instance.makeTranslation(x,y,0).premultiply(this.transform)
          mesh.setMatrixAt(mesh.count++,this.instance)
        }
        continue
      }
      this.transform.scale(this.scale.setScalar(p.scale))
      this.transform.setPosition(p.x,p.y,p.z)
      for (const {mesh,local} of batch) {
        mesh.setMatrixAt(mesh.count++,this.instance.multiplyMatrices(this.transform,local))
      }
    }
    for (const batch of this.batches.values()) for (const {mesh} of batch) {
      mesh.visible = mesh.count>0
      mesh.instanceMatrix.needsUpdate = true
      mesh.boundingSphere = null
    }
  }

  dispose(): void {
    for (const batch of this.batches.values()) for (const {mesh} of batch) mesh.dispose()
    this.grass?.dispose()
    if (this.bench) disposeObject(this.bench)
  }
}
