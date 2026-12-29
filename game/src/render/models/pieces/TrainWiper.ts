import * as THREE from 'three'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { isHighDetail } from '../tierGeometry.ts'

type Point = [number, number]
type Surface = (y:number, z:number, lift:number) => THREE.Vector3
const lerp = (a:Point, b:Point, t:number):Point => [a[0]+t*(b[0]-a[0]), a[1]+t*(b[1]-a[1])]

/** Parallel linkage, two sprung blade carriers and a continuous wiping lip.
 * Heights are offsets from the glazing, before the cab rake is applied. */
export function wiperParts(surface:Surface, pivot:Point, joint:Point, tip:Point, heel:Point) {
  const parts = {pivot:[] as number[], arm:[] as number[], blade:[] as number[]}
  const outward = Math.sign(surface(...pivot,.01).x-surface(...pivot,0).x)
  const solid = (dst:number[], ring:Point[], low:number[], high:number[]) => {
    const p = [...low,...high].map((h,i)=>surface(...ring[i%ring.length],h))
    const face = (a:number,b:number,c:number) => {
      for (const i of outward>0 ? [a,b,c] : [a,c,b]) dst.push(p[i].x,p[i].y,p[i].z)
    }
    const n=ring.length
    for(let i=0;i<n;i++){
      const j=(i+1)%n
      face(i,j,j+n); face(i,j+n,i+n)
      if(i>0 && j){ face(0,j,i); face(n,n+i,n+j) }
    }
  }
  const pin = (dst:number[], [y,z]:Point, r:number, low:number, high:number, n=12) =>
    solid(dst, Array.from({length:n},(_,i)=>[y+r*Math.cos(i*2*Math.PI/n),z+r*Math.sin(i*2*Math.PI/n)]),
      Array(n).fill(low),Array(n).fill(high))
  const bar = (dst:number[], a:Point,b:Point,width:number,h:number,k:number,depth:number) => {
    const angle=Math.atan2(b[1]-a[1],b[0]-a[0])
    const y=-Math.sin(angle)*width/2,z=Math.cos(angle)*width/2
    const offset=(p:Point,d:number):Point=>[p[0]+y*d,p[1]+z*d]
    solid(dst,[offset(a,-1),offset(b,-1),offset(b,1),offset(a,1)],
      [h,k,k,h],[h+depth,k+depth,k+depth,h+depth])
  }
  const across=(p:Point,d:number):Point=>[p[0]+d,p[1]]
  for(const d of [-.034,.034]){
    const a=across(pivot,d), b=across(joint,d), elbow=lerp(a,b,.29)
    pin(parts.pivot,a,.031,-.029,.018,16)
    pin(parts.pivot,a,.022,.017,.071)
    pin(parts.pivot,a,.012,.070,.078,6)
    bar(parts.arm,a,elbow,.032,.046,.056,.023)
    bar(parts.arm,elbow,b,.017,.058,.049,.015)
    pin(parts.arm,elbow,.016,.054,.078)
    pin(parts.arm,b,.014,.042,.071)
  }
  bar(parts.arm,across(joint,-.04),across(joint,.04),.024,.038,.038,.014)
  pin(parts.arm,joint,.022,.024,.059)
  const at=(t:number)=>lerp(heel,tip,t)
  for(let i=0;i<10;i++) bar(parts.blade,at(i/10),at((i+1)/10),.021,0,0,.012)
  // Pintle cover and articulated end caps break up the blade silhouette.
  for(const t of [0,1]) bar(parts.blade,at(t),at(t===0?.04:.96),.025,.003,.003,.014)
  for(const d of [-1,1]){
    const shoe=at(.5+d*.247)
    bar(parts.blade,joint,shoe,.034,.032,.019,.013)
    for(const t of [.5+d*.06,.5+d*.45]){
      bar(parts.blade,shoe,at(t),.025,.019,.009,.008)
      pin(parts.blade,at(t),.014,.006,.020,8)
    }
  }
  const geometry=(data:number[])=>{
    const g=new THREE.BufferGeometry()
    g.setAttribute('position',new THREE.Float32BufferAttribute(data,3))
    g.computeVertexNormals()
    return g
  }
  return {pivot:geometry(parts.pivot),arm:geometry(parts.arm),blade:geometry(parts.blade)}
}

export function buildTrainWiper(parent: THREE.Group, mats: ModelMaterials,
  surface: Surface, pivotY: number, pivotZ: number, bladeY: number, bladeZ: number, tipY: number, tipZ: number, heelZ: number): void {
  if (!isHighDetail()) return
  const joint:Point=[bladeY,bladeZ], tip:Point=[tipY,tipZ]
  const heel=lerp(joint,tip,(heelZ-bladeZ)/(tipZ-bladeZ))
  const parts=wiperParts(surface,[pivotY,pivotZ],joint,tip,heel)
  for(const [name,g] of Object.entries(parts)){
    const mesh=new THREE.Mesh(g,name==='pivot'?mats.darkSteel:mats.rubber)
    mesh.name='cab-wiper-'+name
    if(name==='pivot'){
      mesh.position.copy(surface(pivotY,pivotZ,0))
      g.translate(-mesh.position.x,-mesh.position.y,-mesh.position.z)
    }
    parent.add(mesh)
  }
}
