// Regenerate with node tools/city-blocks.mjs. Local X runs along the pavement,
// +Y points away from the station. Dimensions in metres, Z starts at grade.
import { writeFileSync } from 'node:fs'
import { BUILDINGS } from '../game/src/sim/buildings.ts'
import { guangzhouBuilding } from '../game/src/render/models/pieces/GuangzhouBuildings.ts'

// Every tier shares the same lots. Consume the district RNG in the same
// order even when omitting geometry so towers and trees stay put.
function tiers(make) {
  const high = make(0), balanced = make(1), low = make(2)
  return {...high, balanced:balanced.parts, low:low.parts,
    balancedPlants:balanced.plants, lowPlants:low.plants}
}

// Plant records are local to their tile. Start/end are half-open part
// ranges to hide when the station assets replace a simplified tree.
function plant(kind,x,y,z,angle,scale,depth=0,start=0,end=0) {
  return {kind,x,y,z,angle,scale,depth,start,end}
}

function building(id, bays, floors, wall, glass, kind, detail) {
  const tower = floors > 7
  const pitch = tower ? 3.65 : 3.05
  const w = bays * 3.2, d = tower ? 20 : 13, h = 4.4 + floors * pitch
  const trim = 0xd3d1c7, frame = 0x43505a, roof = 0x868885
  let seed = id + 432
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  const fasciaColor = i => [0x265358,0x8e3731,0x354763,0xb07740,0x43403e][(id+Math.floor(i/2))%5]
  const parts = []
  // Boxes use centre X and minimum Y/Z. Zero depth or width is a facade
  // panel. Signed panel extent selects the outward-facing side.
  function box(x, y, z, width, depth, height, rgb, lamp = 0) {
    parts.push(...[x,y,z,width,depth,height].map(v => Math.round(v * 100)), rgb, lamp)
  }
  box(0, 0, 0, w, d, h, wall, detail ? 5 : 0)
  if (detail!==2) box(0, -.24, h, w+.48, d+.48, .34, trim)
  if (detail!==2) box(0, .24, h+.34, w-.48, d-.48, .04, roof)
  box(w*.16, d*.32, detail===2 ? h : h+.38, w*.36, d*.48, tower ? 3.6 : 2.2, wall)
  if (detail!==2) box(w*.16, d*.32-.1, h+(tower ? 3.98 : 2.58), w*.36+.3, d*.48+.2, .2, frame)
  if (detail===2) {
    // Keep the sidewalk, canopy and lit shop bays against a shaded facade.
    box(0,-3.7,0,w+1.4,d+4.4,.16,0x858786)
    box(0,-1.28,3,w,1.29,.14,frame)
    for (let i=0;i<bays;i++) {
      const x = (i+.5)*3.2-w/2
      box(x,-.08,.2,3,0,2.8,glass,(i+id)%3 ? 3 : 0)
      box(x,-.12,3.14,3.18,0,.86,fasciaColor(i))
    }
    return {parts,plants:[]}
  }
  for (let i=0; i<3; i++) {
    box(-w*.3, 2+i*2.1, h+.38, 2.6, 1.7, 1.1, 0xb6b7af)
    box(-w*.3, 2+i*2.1, h+1.48, 2.2, 1.4, .08, frame)
  }
  if (id%3) box(w*.24, d*.55, h+2, .12, .12, 3+random()*6, frame)

  // Recessed storefront glazing under projecting coloured canopies.
  box(0,-3.7,0,w+1.4,d+4.4,.16,0x858786)
  box(0,-3.8,0,w+1.4,.12,.18,trim)
  const plants = []
  for (const sign of [-1,1]) {
    const cx = sign*(w*.5-2.5)
    box(cx,-3.48,.16,4.2,1.12,.45,0x696967)
    for (let i=-1;i<=1;i++) plants.push(plant('bush',cx+i*1.32,-2.92,.61,id+i,.65))
    for (let k=0;k<7;k++) {
      box(cx+(k-3)*.58,-3.42,.61,.59,1,.51+.17*Math.sin(k+id),k%2 ? 0x445c37 : 0x405732,9)
    }
  }
  for (let i=0; i<bays; i++) {
    const x = (i+.5)*3.2-w/2
    const fascia = fasciaColor(i)
    box(x, -.05, .16, 3.12, 0, 3, frame)
    const open = random()<.75
    for (const dx of [-.74,.74]) {
      box(x+dx,-.08,.28,1.4,0,2.04,0x476373,open ? 3 : 0)
      box(x+dx,-.09,2.38,1.4,0,.55,0x78909c,open ? 2 : 0)
      box(x+dx,-.12,1.06,1.4,0,.06,trim)
    }
    if (i%2) {
      for (const dx of [-.18,.18]) box(x+dx,-.19,.8,.055,.12,.85,trim)
    } else {
      box(x,-.36,.16,3.1,.37,.52,frame)
      for (let j=0;j<5;j++) box(x+(j-2)*.53,-.17,.68,.4,0,.21+.15*(j%3),j%2?trim:fascia)
    }
    box(x,-.65,3.1,3.19,.66,.86,fascia)
    box(x,-1.28,3,3.19,1.29,.14,frame)
    box(x,-.67,3.25,2.65,0,.055,trim,2)
    if (i%2===0) box(x-1.45,-.47,0,.3,.48,4.4,trim)
  }
  box(0,-.48,4,w+.4,d+.68,.4,trim)
  for (let f=0; f<floors; f++) {
    const z = 4.4 + f*pitch
    const balcony = kind===1
    if (kind===2 || balcony) box(0,balcony ? -1.14 : -.2,z+.06,w+.16,balcony ? 1.16 : .22,.18,trim)
    if (!detail) for (let face=0; face<4; face++) {
      const side = face%2===1, span = side ? d : w
      const n = side ? (tower ? 6 : 4) : bays
      for (let i=0;i<n;i++) {
        const u = (i+.5)*span/n
        const panel = (dx,dz,width,height,color,lamp,offset) => {
          if (side) box(face===1?w/2+offset:-w/2-offset,u+dx-width/2,z+dz,0,face===1?width:-width,height,color,lamp)
          else box(u+dx-w/2,face===0?-offset:d+offset,z+dz,face===0?width:-width,0,height,color,lamp)
        }
        const wide = kind===2 || kind===3
        const width = wide ? span/n-.09 : kind===0 ? 1.92 : 2.48
        const sill = wide ? .32 : .77, height = pitch-sill-(wide ? .32 : .54)
        const lit = random() < (tower?.24:.34)
        const pane = random()<.16 ? 0x849397 : random()<.35 ? 0x394955 : glass
        panel(0,sill,width,height,frame,0,.035)
        for (const sign of [-1,1]) panel(sign*width*.24,sill+.09,width*.45,height-.18,pane,lit ? (i%3===0?2:1) : 0,.065)
        panel(0,sill+height*.72,width,.065,frame,0,.095)
        if ((i+id+f*3)%5===1) panel(.24*width,sill+height*.52,width*.45,height*.46,0x98a3a5,0,.082)
        if (face===0 && !tower && random()<.23) {
          box(u-w/2+.62,-.48,z+.22,.83,.5,.48,0xbdbdb6)
          box(u-w/2+.62,-.5,z+.27,.66,0,.35,frame)
        }
      }
    }
    if (balcony) {
      box(0,-1.1,z+.23,w,.12,.77,0x75838a)
      box(0,-1.13,z+1,w,.18,.075,trim)
    }
  }
  if (kind!==2) for (let i=0;i<=bays;i+=kind===1?2:1) {
    const depth = kind===1?1.18:kind===3?.54:.27
    box(i*3.2-w/2,-depth,4.4,kind===3?.34:.19,depth+.02,h-4.4,kind===0?wall:trim)
  }
  return {width:w, parts, plants}
}

const blocks = [
  [7,4,0xc6b797,0x617381,1], [9,5,0xb7b8b5,0x49606a,0],
  [6,5,0xd3c9b9,0x57747a,2], [8,4,0xb28e76,0x55656a,0],
  [10,5,0xbfc6c4,0x506872,1], [5,4,0xd0cbbb,0x485963,3],
  [8,10,0x88999f,0x597789,3], [10,17,0x566574,0x658596,2],
  [7,13,0xc4b59e,0x51697b,0], [9,22,0x466177,0x56758a,3],
  [11,8,0xbfc2bd,0x4e676d,2],
].map((args,i)=>tiers(detail=>building(i,...args,detail)))

// Preserve the original block indices (including placeable short/tall at 0/6).
// These facades include arches, sloping roofs and angled glass. Store four
// XYZ corners in millimetres per face, then the same RGB and night paint as boxes.
const guangzhou = {}
for (const variant of Object.keys(BUILDINGS)) {
  if (variant==='short' || variant==='tall') continue
  const {w,d} = BUILDINGS[variant]
  const depthScale = Math.min(1,21/d)
  guangzhou[variant] = blocks.length
  blocks.push(tiers(detail=>{
    const parts = []
    guangzhouBuilding(variant,['high','balanced','low'][detail],(rgb,glass,a,b,c,e)=>{
      // Low keeps roofs and silhouettes but skips undersides, as for street boxes.
      if (detail===2 && a[2]===b[2] && b[2]===c[2] && c[2]===e[2] &&
          (b[0]-a[0])*(c[1]-a[1]) < (b[1]-a[1])*(c[0]-a[0])) return
      for (const [x,y,z] of [a,b,c,e])
        parts.push(Math.round((x-w/2)*1000),Math.round(y*depthScale*1000),Math.round(z*1000)+180)
      // Stable pane lighting independent of which trim the tier emits.
      const seed = Number(variant==='store')+Math.floor(a[0]*7)+Math.floor(a[1]*11)+Math.floor(a[2]*13)
      parts.push(rgb,glass && a[2]===b[2] && c[2]>b[2] ? [1,0,2,0,3,0,0][seed%7] : 0)
    })
    return {width:w,variant,parts,plants:[]}
  }))
}

// Alternate new and original lots without consuming the district RNG.
const residentialFront = ['village','qilou','apartments','store','qilou','shopfront']
const residentialRear = ['apartments','village','village','apartments','qilou','apartments']
const commercialFront = ['mall','qilou','apartments','village','store','shopfront']
const commercialRear = ['residence','store','office','residence','office','office']

// Each 72 m block contributes half of the surrounding streets. Adjacent
// tiles meet at lane centres, including the four rotated corner blocks.
const size = 72
function district(id, cbd, layer, detail) {
  let seed = 5657 + id*919 + layer*73
  const rand = () => ((seed = (Math.imul(seed,1664525)+1013904223) >>> 0) / 2**32)
  const parts = [], lots = [], plants = []
  const near = layer===0
  const box = (x,y,z,w,d,h,color,light=0) =>
    parts.push(...[x,y,z,w,d,h].map(v=>Math.round(v*100)),color,light)
  // A zero height emits just the upper face. Negative height encodes a crown.
  box(0,0,.025,size,size,0,0x464c54)
  if (layer+detail>=3) box(0,5,.17,62,62,0,0x91918c)
  else box(0,5,.03,62,62,.14,0x999892)
  if (!detail || near) box(0,5.35,.18,61.3,61.3,0,0x898a85)
  const line = 0xd7d4bb
  if (layer+detail<3) for (let j=0;j<9;j++) {
    box(-24+j*6,0,.06,3,.15,0,0xe3d5ab)
    box(-35.92,10+j*6,.06,.16,3,0,0xe3d5ab)
  }
  if (layer+detail<4) for (const sign of [-1,1]) {
    box(30.65*sign,5,.055,.12,62,0,line)
    box(0,36+31.35*sign,.055,62,.12,0,line)
    if (layer<2 && layer+detail<3) {
      for (let j=0;j<8;j++) {
        // At the station boundary the inner lane belongs to the apron.
        // Include both halves here. Subsequent streets share the markings.
        for (const y of near ? [-4.55,.32,67.4] : [.32]) box(sign*28.6,y+j*.56,.08,2.2,.28,0,line)
        for (const y of [6.4,63.4]) box(sign*(35.6-j*.56),y,.08,.27,2.2,0,line)
      }
    }
  }
  function tree(x,y,height,skip) {
    const green = [0x476837,0x3c633c,0x577440,0x385c3f,0x526a32][Math.floor(rand()*5)]
    const radius = height*(.27+.09*rand())
    if (layer===1 && detail===2 && skip) return
    const start = parts.length/8
    if (detail===2) {
      // Crossed bark planes keep a silhouette from either street.
      for (const sign of [-1,1]) {
        box(x,y,.19,sign*.29,0,height*.65,0x554737)
        box(x,y-.15,.19,0,sign*.3,height*.65,0x554737)
      }
    } else box(x,y-.15,.19,.29,.3,height*.65,0x554737)
    const size = near && detail===2 ? radius*1.18 : radius
    box(x,y,height*.67,size,size*.91,-height*.28,green,4)
    if (near) for (let i=0; i<6; i++) {
      const angle = i*1.047 + x
      const r = radius*(.43+rand()*.32)
      const z = height*(.52+rand()*.27)
      if (!detail || (detail===1 && i%2===0))
        box(x+radius*.67*Math.cos(angle),y+radius*.65*Math.sin(angle),z,r,r,-r,green+0x050805,4)
    }
    if (near && y<28) {
      const species = Math.abs(Math.floor(x*13+y*7))%3
      plants.push(plant(['ash','oak','camphor'][species],x,y,.2+bed,x+y,
        height/[4.5,5.2,4.2][species],0,start,parts.length/8))
    }
  }
  const bed = detail===2 ? 0 : .12
  for (const sign of [-1,1]) {
    const y = sign===1 ? 64.8 : 7.2
    if (layer+detail<4) {
      box(0,y-.85,.2,48,1.7,bed,0x516740,near ? 8 : 0)
      box(29*sign,11,.2,1.9,50,bed,0x506239,near ? 8 : 0)
      if (near && detail!==2) {
        if (sign<0) for (const x of [-18,-6,6,18]) plants.push(plant('grass',x,y,.32,0,12,1.7))
        plants.push(plant('grass',29*sign,19,.32,Math.PI/2,16,1.9))
      }
    }
    if (layer<2) for (let i=0;i<6;i++) {
      tree(i*8-20+rand()*2,y,5+rand()*4,i%2)
      tree(29*sign,14+i*8+rand()*2,5+rand()*5,i%2)
    }
    if (near) for (const x of [-23,0,23]) {
      box(x,y,0,.15,.15,7.5,0x596168)
      box(x,y-(sign<0?2:0),7.4,.18,2.1,.14,0x677079)
      box(x,y+sign*2,7.29,.45,.8,.15,0xdedcd2,2)
    }
  }
  // Two frontages and a planted pedestrian lane through the middle.
  if (layer+detail<4) box(0,11,.2,2.4,48,detail===2 ? 0 : .15,0x475c35)
  if (layer<2) for (let i=0;i<6;i++) tree(0,14+i*8,6+rand()*5,i%2)
  for (let lot=0;lot<4;lot++) {
    const x = lot%2 ? 14.3 : -14.3
    const rear = lot>=2
    const y = (rear ? 39 : 14)+rand()*3
    const tower = cbd && (rear || (!near && rand()>.58))
    if (near) {
      const mix = cbd ? (rear ? commercialRear : commercialFront) : (rear ? residentialRear : residentialFront)
      const original = tower ? 6+(id+lot*3)%5 : (id+lot*2+Number(rear))%6
      const model = (id+lot+Number(rear))%2 ? original : guangzhou[mix[id]]
      lots.push(model,x,y,Math.min(1,24/blocks[model].width))
      continue
    }
    const w = 17+rand()*7, d = 14+rand()*7
    const floors = tower ? 9+Math.floor(rand()*22) : 4+Math.floor(rand()*3)
    const h = floors*(tower ? 3.6 : 3.15)
    const wall = (tower ? [0x687b8a,0x80949d,0x98a2a9] : [0xb9b5a9,0xb2b4b3,0xc3b09a])[Math.floor(rand()*3)]
    box(x,y,.2,w,d,h,wall,5)
    if (layer+detail<3) box(x,y-.16,h+.2,w+.32,d+.32,.4,0x868e93)
    const plantHeight = 1.6+rand()*4
    if (detail!==2) box(x-2,y+3,h+(layer+detail<3 ? .6 : .2),w*.49,d*.43,plantHeight,wall)
    // Distant windows are shaded on the wall. Only the middle tier has fins.
    if (layer===1 && !detail) for (const offset of [-.47,-.24,0,.24,.47]) {
      box(x+w*offset,y-.27,.2,.26,.3,h,0xc3c6c1)
    }
  }
  return {parts,lots,plants}
}
const variants = 6
const districts = []
for (const cbd of [false,true]) for (let layer=0;layer<3;layer++) {
  for (let id=0;id<variants;id++) districts.push(tiers(detail=>district(id,cbd,layer,detail)))
}
writeFileSync(new URL('../unity/Assets/StationDesigner/Resources/SkyPanoramas/CityBlocks.json',import.meta.url),
  JSON.stringify({size,variants,blocks,districts,edge:{parts:[0,0,3,7200,500,0,0x464c54,0,0,40,6,7200,12,0,0xd7d4bb,0]}}))
