import type { FrontageProp } from './StationFrontage.ts'
import * as THREE from 'three'
import type { GraphicsQuality } from '../../detailPolicy.ts'
import type { GroundBounds } from '../../../sim/ground.ts'

// One mesh per 72 m tile. Sample the hills in world space so adjacent
// tiles meet, including the rotated corners. Mirrors StationForest.cs.
export function forestTile(cx:number, cy:number, scale:number, side:number, layer:number,
  col:number, columns:number, x0:number, y0:number, bounds:GroundBounds, quality:GraphicsQuality, verge:FrontageProp[],
  corridors: readonly [number, number][] = []) {
  let seed=(3217+side*77+layer*151+col*419)>>>0
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const positions:number[]=[], colors:number[]=[], indices:number[]=[]
  const cos=Math.cos(side*Math.PI/2),sin=Math.sin(side*Math.PI/2)
  const color=new THREE.Color()
  function corridorDist(x:number) {
    if (!corridors.length) return Infinity
    const sideX = cx + x * scale
    let best = Infinity
    for (const [lo, hi] of corridors) {
      const d = Math.max(0, lo - sideX, sideX - hi)
      if (d < best) best = d
    }
    return best
  }
  function elevation(x:number, y:number) {
    const u=x0+cos*(cx+x*scale)-sin*(cy+y)
    const v=y0+sin*(cx+x*scale)+cos*(cy+y)
    const dx=Math.max(0,bounds.x0-u,u-bounds.x1-1)
    const dy=Math.max(0,bounds.y0-v,v-bounds.y1-1)
    const distance=Math.hypot(dx,dy)
    const rise=THREE.MathUtils.smoothstep(distance,26,285)
    const wave=Math.sin(u*.023+Math.cos(v*.021))*10+Math.cos(v*.035+u*.012)*6+Math.sin(u*.056-v*.017)*4
    const h = rise*(32+wave)+THREE.MathUtils.smoothstep(distance,15,80)*(3+Math.sin(u*.091)*Math.cos(v*.11)*2)
    return corridors.length ? h * THREE.MathUtils.smoothstep(corridorDist(x), 3, 20) : h
  }
  function vertex(x:number, y:number, z:number, rgb:number, paint=4, light=1) {
    positions.push(x,y,z)
    color.setHex(rgb)
    colors.push(color.r*light,color.g*light,color.b*light,paint)
    return positions.length/3-1
  }
  function plane(x:number, y:number, w:number, d:number, z:number, rgb:number, paint=6) {
    const a=vertex(x,y,z,rgb,paint)
    vertex(x+w,y,z,rgb,paint);vertex(x+w,y+d,z,rgb,paint);vertex(x,y+d,z,rgb,paint)
    indices.push(a,a+1,a+2,a,a+2,a+3)
  }
  const low=quality==='low', balanced=quality==='balanced'
  const far=layer>=2, n=far?(low?5:balanced?9:14):10
  for(let j=0;j<=n;j++) for(let i=0;i<=n;i++) {
    const x=i*72/n-36, y=j*72/n
    const edge=i===0||j===0||i===n||j===n
    const h=elevation(x,y)
    const canopyCut = corridors.length ? THREE.MathUtils.smoothstep(corridorDist(x), 2.5, 10) : 1
    const z=far?h+(edge?10:8.2+rand()*3.6)*canopyCut:h+.04
    const a=vertex(x,y,z,far?0x3c6135:0x486333,far?7:6,.63+rand()*.44)
    if(i&&j) indices.push(a-n-2,a-n-1,a,a-n-2,a,a-1)
  }
  // Skirts close the edge between the mesh canopy and individual trees.
  if (far) for(let side=0;side<4;side++) for(let i=0;i<n;i++) {
    const start=[0,n,(n+1)**2-1,n*(n+1)][side], step=[1,n+1,-1,-n-1][side]
    const a=start+i*step, b=a+step
    const c=vertex(positions[a*3],positions[a*3+1],0,0x25462d,7)
    vertex(positions[b*3],positions[b*3+1],0,0x25462d,7)
    indices.push(c,c+1,b,c,b,a)
  }
  function crown(x:number, y:number, z:number, w:number, h:number, rgb:number, thin=false, omit=false) {
    const originalCount=thin?5:7
    const count=low?5:balanced?Math.min(6,originalCount):originalCount, offset=rand()*6
    const simple=low||thin
    // Advance the same random stream at every tier to keep trunk positions stable.
    const draws=originalCount*(thin?3:5)
    if (thin&&(low||(balanced && omit))) {
      for(let k=0;k<draws;k++)rand()
      return
    }
    for(let k=count*(simple?3:5);k<draws;k++)rand()
    if(low){w*=1.19;h*=1.19}
    const base=vertex(x,y,z-h,rgb,4,.3)
    for(let i=0;i<count;i++) {
      const angle=offset+i*Math.PI*2/count
      const r=w*(.77+rand()*.45)
      const nx=Math.cos(angle)*r,ny=Math.sin(angle)*r
      vertex(x+nx,y+ny,z+(rand()-.58)*h*.6,rgb,4,.66+rand()*.24)
      if(!simple)vertex(x+nx*.66,y+ny*.66,z+h*(.5+rand()*.34),rgb,4,.84+rand()*.2)
    }
    const apex=vertex(x+.12*w,y-.18*w,z+h*(simple?.73:.92),rgb,4,1.14)
    for(let i=0;i<count;i++) {
      const a=base+1+i*(simple?1:2),b=base+1+((i+1)%count)*(simple?1:2)
      indices.push(base,b,a)
      if(simple) indices.push(a,b,apex)
      else indices.push(a,b,a+1,b,b+1,a+1,a+1,b+1,apex)
    }
  }
  function trunk(x:number, y:number, z:number, h:number) {
    const a=positions.length/3
    for(let i=0;i<4;i++){
      const dx=Math.cos(i*1.571)*.2,dy=Math.sin(i*1.571)*.2
      vertex(x+dx,y+dy,z-.35,0x443d32,0)
      vertex(x+dx*.58,y+dy*.58,z+h*.73,0x655342,0)
      const b=a+i*2,c=a+(i+1)%4*2
      indices.push(b,c,b+1,c,c+1,b+1)
    }
  }
  const first=layer===0,corner=first&&col===columns
  if(first) {
    plane(-36,0,corner?5:72,5,.08,0x464c54)
    plane(-36,5,corner?7.2:72,2.2,.12,0xa29c89)
    plane(-36,4.64,corner?5:72,.12,.105,0xdedbc9)
    if(!corner) for(let i=0;i<9;i++)plane(-32+i*8,.01,3,.14,.1,0xdad4ac)
    if(corner){plane(-36,0,5,5,.13,0x464c54);plane(-31,0,2.2,7.2,.15,0xa29c89)}
  }
  const density=far?0:layer===1?12:14
  const palette=[0x2e553a,0x406539,0x335b33,0x557537,0x476941,0x68843f,0x315d47,0x597239]
  for(let j=0;j<density;j++)for(let i=0;i<density;i++){
    const x=(i+.12+rand()*.76)*72/density-36
    const y=(j+.12+rand()*.76)*72/density
    if(first&&(!corner&&y<10||corner&&x<-26&&y<10)) continue
    if(corridors.length && corridorDist(x) < 6.5) continue
    const h=elevation(x,y)
    const height=5.7+rand()*5.6+Math.cos(.14*x+.21*y)*1.6
    const w=2.4+rand()*1.9
    const rgb=palette[Math.floor(rand()*palette.length)]
    const start = indices.length
    trunk(x,y,h,height)
    crown(x,y,h+height*.7,w,height*.32,rgb,false)
    if(first) {
      for(let q=0;q<4;q++) {
        const r=q*1.57+rand()*.4
        crown(x+Math.cos(r)*w*.64,y+Math.sin(r)*w*.64,h+height*(.52+rand()*.37),w*.58,w*(.45+rand()*.27),rgb,true,q%2===1)
      }
      const bx=x+rand()*3-1.5, by=y+rand()*3-1.5, split=indices.length
      crown(bx,by,h+.6,1.3+rand(),1+rand(),0x4b6b32,true)
      if (corner ? x< -19 && y<17 : y<17) {
        const species = (i+j+side)%3
        verge.push({kind:(['ash','oak','camphor'] as const)[species],x,y,z:h,angle:x+y,
          scale:height/[4.5,5.2,4.2][species],start,end:split})
        verge.push({kind:'bush',x:bx,y:by,z:h,angle:x-y,scale:.9,start:split,end:indices.length})
      }
    }
  }
  const geo=new THREE.BufferGeometry()
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3))
  geo.setAttribute('paint',new THREE.Float32BufferAttribute(colors,4))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}
