import * as THREE from 'three'
import profiles from '../../../unity/Assets/StationDesigner/Resources/TrainCityLiveries.json' with { type: 'json' }
import type { StockClass } from '../sim/stock.ts'

// Metres above car datum and inward metres per vertical metre.
export type Section = [waist:number, upper:number, lower:number]
// Type L uses the Guangzhou section even when a city only overrides paint.
export function trainSection(city:string, stock:StockClass):Section|undefined {
  if(stock==='L') return profiles.guangzhou.L.section as Section
  const fleet=profiles[city as keyof typeof profiles] as Record<string,{section?:Section}>|undefined
  return fleet?.[stock]?.section
}

const inner = .82
const rampSlope = .55
const foot = .40
const returnSlope = 2.2 // close below the sill, clear of the bogies

/** Fold triangles crossing a chine before moving vertices. Otherwise an entire
 * door, window or slab with only top and bottom vertices remains a flat chord.
 * Keep centre equipment and wheelsets fixed. The inboard falloff is linear so
 * independent panels sharing an edge develop the same profile. */
export function formSection(source:THREE.BufferGeometry, local:THREE.Matrix4, yUp:boolean,
  [waist,upper,lower]:Section) {
  const pos=source.getAttribute('position'), index=source.index
  if(!pos || !pos.count) return source
  if(!source.boundingBox) source.computeBoundingBox()
  const bounds=source.boundingBox!.clone().applyMatrix4(local)
  const s=yUp?'z':'y', h=yUp?'y':'z'
  if(bounds.max[h]<=foot || (bounds.min[s]>=-inner && bounds.max[s]<=inner)) return source
  const p=new THREE.Vector3()
  const side:number[]=[], height:number[]=[]
  for(let i=0;i<pos.count;i++){
    p.fromBufferAttribute(pos,i).applyMatrix4(local)
    side.push(p[s]); height.push(p[h])
  }
  const cuts:number[]=[], indices:number[]=[]
  const between=(a:number,b:number,t:number)=>{
    cuts.push(a,b,t)
    height.push(height[a]+(height[b]-height[a])*t)
    return side.push(side[a]+(side[b]-side[a])*t)-1
  }
  // Clip at each side's inner limit, the underframe, waist, lower
  // return and the intersection of the active slope with the inboard ramp.
  const fold=(a:number,b:number,c:number,start=0):void=>{
    const lo=Math.min(side[a],side[b],side[c]), hi=Math.max(side[a],side[b],side[c])
    const low=Math.min(height[a],height[b],height[c]), high=Math.max(height[a],height[b],height[c])
    if(high>foot && (lo< -inner || hi>inner)){
      const sign=hi>inner+1e-7?1:-1
      const slope=high>waist+1e-7?upper:-lower
      const returning=slope<0 && (waist-low)*lower>(low-foot)*returnSlope+1e-7
      for(let i=start;i<6;i++){
        let x=0,y=0,k=0
        if(i===0){x=1;k=-inner}
        if(i===1){x=1;k=inner}
        if(i===2){y=1;k=-foot}
        if(i===3){y=1;k=-waist}
        if(i===4){y=lower+returnSlope;k=-waist*lower-foot*returnSlope}
        if(i===5){x=sign*rampSlope;y=returning?-returnSlope:-slope;k=-inner*rampSlope-y*(returning?foot:waist)}
        const u=x*side[a]+y*height[a]+k,v=x*side[b]+y*height[b]+k,w=x*side[c]+y*height[c]+k
        if(Math.min(u,v,w)>=-1e-7 || Math.max(u,v,w)<=1e-7) continue
        const left:number[]=[], right:number[]=[]
        const edge=(m:number,n:number,f:number,g:number)=>{
          if(f<=1e-7) left.push(m)
          if(f>=-1e-7) right.push(m)
          if((f>1e-7 && g< -1e-7)||(g>1e-7 && f< -1e-7)){
            const j=between(m,n,f/(f-g))
            left.push(j); right.push(j)
          }
        }
        edge(a,b,u,v); edge(b,c,v,w); edge(c,a,w,u)
        for(const poly of [left,right]) for(let j=2;j<poly.length;j++) fold(poly[0],poly[j-1],poly[j],i+1)
        return
      }
    }
    indices.push(a,b,c)
  }
  const result=new THREE.BufferGeometry()
  const triangles=(start:number,count:number)=>{
    for(let i=start;i<start+count;i+=3) {
      if(index) fold(index.getX(i),index.getX(i+1),index.getX(i+2))
      else fold(i,i+1,i+2)
    }
  }
  if(source.groups.length) for(const group of source.groups){
    const start=indices.length
    triangles(group.start,group.count)
    result.addGroup(start,indices.length-start,group.materialIndex)
  } else triangles(0,index?.count??pos.count)
  result.setIndex(indices)
  for(const [key,attr] of Object.entries(source.attributes)){
    const size=attr.itemSize
    const out=new THREE.BufferAttribute(new (attr.array.constructor as THREE.TypedArrayConstructor)(side.length*size),size,attr.normalized)
    if(attr instanceof THREE.InterleavedBufferAttribute){
      for(let i=0;i<pos.count;i++) for(let j=0;j<size;j++) out.setComponent(i,j,attr.getComponent(i,j))
    }else out.array.set(attr.array)
    for(let i=0;i<cuts.length;i+=3) for(let j=0;j<size;j++){
      const a=out.getComponent(cuts[i],j),b=out.getComponent(cuts[i+1],j)
      out.setComponent(pos.count+i/3,j,a+(b-a)*cuts[i+2])
    }
    result.setAttribute(key,out)
  }
  const inverse=local.clone().invert()
  const normalMatrix=new THREE.Matrix3().getNormalMatrix(local)
  const back=normalMatrix.clone().invert()
  const positions=result.attributes.position, normals=result.attributes.normal
  for(let i=0;i<side.length;i++){
    const z=height[i], sign=Math.sign(side[i])
    const ramp=rampSlope*(Math.abs(side[i])-inner)
    const drop=Math.min(Math.max((z-waist)*upper,(waist-z)*lower),(z-foot)*returnSlope)
    const inset=Math.min(ramp,drop)
    if(inset<=0) continue
    p.fromBufferAttribute(positions,i).applyMatrix4(local)
    p[s]-=sign*inset
    p.applyMatrix4(inverse)
    positions.setXYZ(i,p.x,p.y,p.z)
    if(!normals) continue
    p.fromBufferAttribute(normals,i).applyMatrix3(normalMatrix)
    if(ramp<drop) p[s]/=1-rampSlope
    else p[h]+=p[s]*sign*(z>waist?upper:drop===(z-foot)*returnSlope ? returnSlope : -lower)
    p.applyMatrix3(back).normalize()
    normals.setXYZ(i,p.x,p.y,p.z)
  }
  return result
}

// Car templates are shared by consists. Cache only in the source geometry's
// lifetime, and distinguish mirrored door placements and local mesh origins.
const shared=new WeakMap<THREE.BufferGeometry,Map<string,THREE.BufferGeometry>>()
export function bindSections(root:THREE.Group, inverse:THREE.Matrix4, yUp:boolean){
  const entries:{mesh:THREE.Mesh,source:THREE.BufferGeometry,local:THREE.Matrix4}[]=[]
  const hinges:((section?:Section)=>void)[]=[]
  root.traverse(node=>{
    if(node.userData.fitSection) hinges.push(node.userData.fitSection)
    const mesh=node as THREE.Mesh
    if(!mesh.isMesh || mesh.name.startsWith('CrewHinge')) return
    const local=inverse.clone().multiply(node.matrixWorld)
    entries.push({mesh,source:mesh.geometry,local})
  })
  let active:Section|undefined
  return (section?:Section)=>{
    if(section===active) return
    active=section
    for(const fit of hinges) fit(section)
    for(const {mesh,source,local} of entries){
      if(!mesh.userData.sharedGeometry && mesh.geometry!==source) mesh.geometry.dispose()
      if(!section){ mesh.geometry=source; continue }
      if(!mesh.userData.sharedGeometry){
        mesh.geometry=formSection(source,local,yUp,section)
        continue
      }
      let variants=shared.get(source)
      if(!variants){
        const cache=new Map<string,THREE.BufferGeometry>()
        shared.set(source,cache)
        source.addEventListener('dispose',()=>{
          for(const geo of cache.values()) if(geo!==source) geo.dispose()
          cache.clear()
        })
        variants=cache
      }
      const key=section.join()+':'+local.elements.filter((_,i)=>i%4===1||i%4===2).map(v=>Math.round(v*1e6)).join()
      if(!variants.has(key)) variants.set(key,formSection(source,local,yUp,section))
      mesh.geometry=variants.get(key)!
    }
  }
}
