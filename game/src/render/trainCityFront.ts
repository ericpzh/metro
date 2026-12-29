import * as THREE from 'three'
import type { StockClass } from '../sim/stock.ts'
import { onDisposeModelMaterials, type ModelMaterials } from './models/PieceBuilder.ts'
import { cabFaces, makeCabFace, type CabFinish } from './models/pieces/CityCabFace.ts'
import { withModelDetail } from './models/tierGeometry.ts'

const shared = new WeakMap<ModelMaterials, Map<string, ReturnType<typeof makeCabFace>>>()

// Like the Blender templates, these buffers are immutable across consists.
// Studio loads standalone GLBs and owns its geometry directly.
function frontGeometry(key: string, stock: StockClass, kit?: ModelMaterials) {
  const build = () => withModelDetail('high', () => makeCabFace(key, stock))
  if (!kit) return build()
  let cache = shared.get(kit)
  if (!cache) {
    const entries = new Map<string, ReturnType<typeof makeCabFace>>()
    cache = entries
    shared.set(kit, entries)
    onDisposeModelMaterials(kit, () => {
      for (const parts of entries.values()) for (const geometry of parts.values()) geometry.dispose()
      shared.delete(kit)
    })
  }
  if (!cache.has(key)) cache.set(key, build())
  return cache.get(key)!
}

// The shell's square rear edge is exactly two metres behind the nose.
// Use the actual transformed edge so single Studio parts, reversed consists
// and the procedural fallback all use the same cab coordinates.
export function bindCityFront(root: THREE.Group, stock: StockClass, originals: THREE.Mesh[],
  inverse: THREE.Matrix4, kit?: ModelMaterials) {
  const shells = originals.filter(m=>m.name==='cab-shell'||m.name==='static_front_trainBody')
  if (!shells.length) return
  const location = (mesh: THREE.Mesh) => {
    const local = new THREE.Matrix4().multiplyMatrices(inverse,mesh.matrixWorld)
    const geometry = mesh.geometry
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    return geometry.boundingBox!.clone().applyMatrix4(local)
  }
  const active = originals.filter(m=>m.material===kit?.headlight || (m.material as THREE.Material).name==='headlight')
  const ends = shells.map(mesh=>{
    const bounds = location(mesh)
    const sign = Math.sign(bounds.max.x+bounds.min.x)
    // The cab-shell rear seam sits exactly 2.0 m behind the nose datum (driver-cab-lining uses cabinLining).
    const depth = 2
    const nose = sign > 0 ? bounds.min.x + depth : bounds.max.x - depth
    const lead = active.some(lamp=>Math.sign(location(lamp).max.x)===sign)
    const group = new THREE.Group()
    group.name = 'city-cab'
    group.position.x = nose
    if (sign<0) group.rotation.z=Math.PI
    if (!kit) group.rotateOnWorldAxis(new THREE.Vector3(1,0,0),-Math.PI/2)
    root.add(group)
    return {group,lead}
  })
  const materials = new Map<string,THREE.MeshStandardMaterial>()
  let current = ''
  const owned = root.userData.ownedMats as THREE.Material[] | undefined
  return (city: string, profile?: {body:string; mask?:string; lamp?:string; frontAccent?:string; frontPanel?:string}) => {
    const key = city+stock
    if (key===current) return false
    current=key
    for (const {group} of ends) {
      if (!kit && group === ends[0].group)
        for (const child of group.children) (child as THREE.Mesh).geometry.dispose()
      group.clear()
    }
    for (const mat of materials.values()) {
      mat.dispose()
      if (owned?.includes(mat)) owned.splice(owned.indexOf(mat),1)
    }
    materials.clear()
    const custom = !!profile && !!cabFaces[key]
    for (const part of originals) part.visible=!custom
    if (!custom) return true

    const finishes: Record<CabFinish,string> = {
      body:profile.body, mask:profile.mask??'#202731', rim:profile.lamp??'#c5c8cc',
      accent:profile.frontAccent ?? profile.body, insert:profile.frontPanel ?? profile.body,
      lining:'#edf0f4',
      chrome:'#c3ced5', glass:'#1c394a', rubber:'#111720', panel:'#34282b',
      seam:'#060a10', housing:'#47505c',
      head:'#fff7df', tail:'#ff283b', marker:'#edf6ff', amber:'#ff981e',
    }
    const surface = (role:CabFinish,lead:boolean) => {
      const name = role==='marker'||role==='head' ? 'headlight' : role==='tail' ? 'taillight' : 'cab-'+role
      const id = role==='head'&&!lead ? 'unlit' : role==='tail'&&lead ? 'redLens' : role
      const cached = materials.get(id)
      if (cached) return cached
      const lit = id==='head'||id==='tail'||id==='marker'||id==='amber'
      const mat = new THREE.MeshStandardMaterial({
        name: id===role ? name : id, color: id==='unlit'?'#35424d':id==='redLens'?'#982633':finishes[role],
        emissive: lit ? finishes[role] : 0, emissiveIntensity: lit ? 1.3 : 0,
        roughness: role === 'glass' ? .12 : role === 'rubber' ? .7 : role === 'lining' ? .62 : .36,
        metalness: role === 'chrome' ? .38 : role === 'lining' ? .02 : .04,
        side: role === 'lining' ? THREE.FrontSide : THREE.DoubleSide, transparent: role === 'glass',
        opacity: role === 'glass' ? .76 : 1, depthWrite: role !== 'glass',
      })
      materials.set(id,mat)
      owned?.push(mat)
      return mat
    }
    const geometry = frontGeometry(key,stock,kit)
    for (const {group,lead} of ends) for (const [role,geo] of geometry) {
      const mesh = new THREE.Mesh(geo,surface(role==='marker'&&!lead?'tail':role,lead))
      mesh.name='city-cab-'+role
      mesh.userData.cabFront=true
      mesh.userData.sharedGeometry=!!kit
      mesh.castShadow=role!=='glass'
      mesh.receiveShadow=true
      group.add(mesh)
    }
    return true
  }
}
