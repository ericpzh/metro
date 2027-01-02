import * as THREE from 'three'
import { INK, VehicleKit, type Point } from './VehicleKit.ts'

// Fastback, 4997 Ã— 1963 Ã— 1440 mm, 3000 mm between axles.
// Profile stations in metres from the centre of the car, nose toward +Y.
const stations = [
  // Y, half beam, bonnet/deck height, upper wing height
  [-2.4985,.846,1.022,.965], [-2.39,.919,1.037,1.006], [-2.12,.961,1.027,1.015],
  [-1.53,.9815,1.009,1.024], [-1.04,.961,.994,.985], [-.36,.941,.971,.938],
  [.48,.943,.943,.898], [1.04,.963,.905,.891], [1.47,.979,.829,.89],
  [1.87,.961,.751,.847], [2.19,.932,.686,.764], [2.41,.878,.62,.642], [2.4985,.806,.545,.543],
]
const canopy = [
  // Y, glass base half width, roof half width, belt, crown
  [-2.07,.60,.54,1.007,1.018], [-1.71,.749,.604,1.001,1.086],
  [-1.34,.806,.64,.98,1.206], [-.86,.814,.677,.947,1.354],
  [-.41,.817,.681,.927,1.428], [-.095,.82,.675,.915,1.44],
  [.215,.82,.661,.906,1.414], [.47,.824,.657,.899,1.337],
  [.82,.83,.677,.889,1.145], [1.16,.812,.714,.867,.944], [1.32,.72,.69,.854,.862],
]

// Cubic Hermite interpolation keeps reflections continuous across station boundaries.
function sample(rows: number[][], y: number, col: number) {
  let i = 0
  while (i < rows.length - 2 && rows[i+1][0] < y) i++
  const a = rows[Math.max(0,i-1)], b = rows[i], c = rows[i+1], d = rows[Math.min(rows.length-1,i+2)]
  const span = c[0]-b[0], t = THREE.MathUtils.clamp((y-b[0])/span,0,1)
  const m = span*(c[col]-a[col])/(c[0]-a[0]), n = span*(d[col]-b[col])/(d[0]-b[0])
  return b[col] + t*(m + t*(3*(c[col]-b[col])-2*m-n + t*(2*(b[col]-c[col])+m+n)))
}

export function buildFastback(k: VehicleKit) {
  const { paint, glass, rubber, metal, lamp, tail } = INK
  const low = k.low, mid = k.balanced
  const count = (high: number, balanced: number, coarse: number) => low ? coarse : mid ? balanced : high
  const grid = (ink: number, nx: number, ny: number, at: (u:number,v:number)=>Point, flip = false) => {
    const vertices: number[] = [], indices: number[] = []
    for (let j=0; j<=ny; j++) for (let i=0; i<=nx; i++) {
      vertices.push(...at(i/nx,j/ny))
      if (i && j) {
        const d = j*(nx+1)+i, c=d-1, b=d-nx-1, a=b-1
        if (flip) indices.push(a,c,b,b,c,d)
        else indices.push(a,b,c,b,d,c)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(vertices,3))
    g.setIndex(indices)
    g.computeVertexNormals()
    k.add(ink,g)
  }
  const beam = (y:number) => sample(stations,y,1)
  const wing = (y:number) => sample(stations,y,3)
  const sweep = (y:number,u:number) => y - Math.sign(y)*.219*u**4*Math.max(0,(Math.abs(y)-1.94)/.5585)**2
  const hood = (u:number,y:number,offset=0):Point => {
    const t=Math.abs(u), height=sample(stations,y,2)
    const shoulder = Math.exp(-(((t-.786)/.19)**2))
    return [u*beam(y),sweep(y,t),height+(wing(y)-height)*t*t + .046*shoulder - .068*t**12 + offset]
  }
  const axleY = [-1.53,1.47]
  const lower = (y:number) => {
    const d=Math.min(...axleY.map(a=>Math.abs(y-a)))
    return d < .399 ? .358+Math.sqrt(.399**2-d*d) : .173
  }
  const rows = stations.map(r=>r[0])
  for (const a of axleY) {
    const steps=count(20,12,6)
    for (let i=0;i<=steps;i++) rows.push(a+.39899*Math.cos(i*Math.PI/steps))
    rows.push(a-.404,a+.404)
  }
  rows.sort((a,b)=>a-b)
  const station = (t:number) => rows[Math.round(t*(rows.length-1))]
  grid(paint,count(32,18,10),rows.length-1,(u,v)=>hood(2*u-1,station(v)))
  const side = (s:number,y:number,t:number,offset=0):Point => {
    const [x,yy,z]=hood(s,y), base=lower(y)
    const waist = .018*Math.sin(2*Math.PI*t)*Math.exp(-((y/.99)**2))
    const end = Math.max(0,(Math.abs(y)-2.13)/.3685)**2
    const inset = .063*(1-t)**4 - waist - .012*Math.sin(Math.PI*t)
    return [x+s*(offset-inset),yy-Math.sign(y)*end*.069*(1-t)**3,base+(z-base)*t]
  }
  for (const s of [-1,1]) {
    grid(paint,rows.length-1,count(9,5,2),(u,t)=>side(s,station(u),t),s<0)
    grid(rubber,rows.length-1,1,(u,t)=>{
      const [x,y,z]=side(s,station(u),0)
      return [x*(1-t),y,z]
    },s<0)
    for (const a of axleY) {
      // Recessed dark wheel liners cover the gap above each tyre.
      grid(rubber,count(24,12,6),1,(u,t)=>[s*.919,a+Math.cos(Math.PI*u)*.43*t,.358+Math.sin(Math.PI*u)*.43*t],s>0)
      k.wheel(.837*s,a,.358,.254,false,true)
      grid(paint,count(26,14,7),count(2,2,1),(u,v)=>{
        const angle=u*Math.PI, r=.399+.022*v, y=a+Math.cos(angle)*r
        return [s*(beam(y)+.009*(1-v)),y,.358+Math.sin(angle)*r]
      },s>0)
      if (!low) {
        k.ellipsoid(INK.amber,[s*.966,a-.161,.358],[.006,.047,.105])
      }
    }
    grid(rubber,6,1,(u,t)=>[s*(.898+.042*t),-1.121+2.185*u,.137+.069*t],s<0)
    if (!low) {
      for (const y of [-1.079,-.225,.876]) grid(rubber,1,12,(u,t)=>side(s,y+.006*u+.046*(1-t)**2,t,.007),s<0)
      for (const y of [-.93,.013]) grid(metal,6,2,(u,t)=>side(s,y+.171*u,.79+.036*t,.013),s<0)
      grid(rubber,1,16,(u,t)=>hood(s*(.594+.005*u-.12*t),1.15+1.212*t,.004),s>0)
    }
  }

  // Wrap the front and rear fascias around the wheel haunches.
  const face = (s:number,x:number,t:number,out=0):Point => {
    const u=x/.806, [xx,yy,z]=hood(u,s*2.4985)
    const [edge] = side(1,s*2.4985,t)
    return [xx*edge/beam(s*2.4985),yy+s*(out-.069*(1-t)**3),.173+(z-.173)*t]
  }
  for (const s of [-1,1]) grid(paint,count(32,18,10),count(5,4,3),(u,t)=>face(s,(2*u-1)*.806,t),s>0)
  grid(rubber,count(16,12,6),count(3,2,1),(u,t)=>face(1,(2*u-1)*(.629-.132*t),.063+t*.521,.006),true)
  grid(rubber,count(16,12,6),count(2,2,1),(u,t)=>face(-1,(2*u-1)*.754,.018+t*.221,.008))
  for (const s of [-1,1]) {
    grid(rubber,count(4,3,2),count(3,2,1),(u,t)=>face(1,s*(.679+.079*u+.022*t),.159+t*.633,.012),s>0)
    // Swept teardrop lens, twin projector pods and perimeter running lights.
    const lens = (u:number,t:number,h:number):Point => {
      const width=.018+.208*Math.sin(Math.PI*u)**.56
      return hood(s*(.531+.281*u+(t-.5)*width*1.49),2.472-.411*u+.066*(t-.5),h)
    }
    grid(glass,count(12,8,5),count(5,3,2),(u,t)=>lens(u,t,.012),s<0)
    for (const edge of [.065,.866]) grid(lamp,count(12,8,5),1,(u,t)=>lens(u,edge+.067*t,.019),s<0)
    if (!low) for (const u of [.365,.65]) {
      k.ellipsoid(metal,lens(u,.5,.012),[.047,.043,.017])
      k.ellipsoid(lamp,lens(u,.5,.024),[.028,.026,.012])
    }
  }
  grid(glass,count(28,18,10),2,(u,t)=>face(-1,(2*u-1)*.802,.717+.135*t,.009))
  for (const edge of [.732,.821]) grid(tail,count(32,18,10),1,(u,t)=>face(-1,(2*u-1)*.799,edge+.02*t,.015))
  if (!low) for (const s of [-1,1]) {
    grid(tail,10,2,(u,t)=>side(s,-2.4985+.34*u,.736+.094*t*(1-u),.009),s<0)
    for (let i=0;i<3;i++) k.box(rubber,[s*(.34+i*.118),-2.338,.19],[.021,.219,.106])
  }
  if (!low) {
    for (let i=1;i<=5;i++) grid(glass,20,1,(u,t)=>face(1,(2*u-1)*(.63-i*.019),.084+i*.074+.014*t,.013),true)
    for (const s of [-1,1]) {
      grid(rubber,12,1,(u,t)=>face(s,(2*u-1)*.757,.013+.059*t,.022),s>0)
    }
  }
  // Glasshouse. The black roof continues the raked front and rear glass.
  const roof = (u:number,y:number):Point => {
    const h=sample(canopy,y,4), sill=sample(canopy,y,3)
    return [u*sample(canopy,y,2),y,h-Math.min(.053,(h-sill)*.22)*u*u]
  }
  const window = (s:number,y:number,t:number,lift=0):Point => {
    const [x,,z]=roof(s,y), bottom=sample(canopy,y,3)
    return [s*(THREE.MathUtils.lerp(sample(canopy,y,1),Math.abs(x),t)+.025*Math.sin(t*Math.PI)+lift),y,THREE.MathUtils.lerp(bottom,z,t)]
  }
  grid(glass,count(16,10,6),count(36,22,12),(u,t)=>roof(2*u-1,-2.07+3.39*t))
  if (!low) for (const y of [.421,-.966]) {
    grid(rubber,16,1,(u,t)=>{
      const [x,yy,z]=roof(2*u-1,y+t*.024)
      return [x,yy,z+.003]
    })
  }
  for (const s of [-1,1]) {
    grid(paint,count(36,24,12),count(5,3,2),(u,t)=>window(s,-2.07+3.39*u,t),s<0)
    const pane = (u:number,t:number,extra=0) => {
      const y = -1.604+2.689*u, height = Math.min(1,Math.min(u,1-u)*12)**.58
      return window(s,y,.38*(1-height)+height*(.047+.839*t),.006+extra)
    }
    grid(glass,count(32,20,12),count(5,3,2),(u,t)=>pane(u,t),s<0)
    grid(rubber,count(32,20,12),1,(u,t)=>pane(u,.947+.053*t,.004),s<0)
    for (const y of [-1.17,-.226]) grid(rubber,1,count(6,4,2),(u,t)=>window(s,y+.07*u-.052*t,.04+.88*t,.012),s<0)
    k.rod(rubber,[s*.85,.835,.893],[s*.992,.765,1.006],.025)
    k.ellipsoid(rubber,[s*.997,.74,1.013],[.116,.073,.049])
    k.ellipsoid(paint,[s*.996,.747,1.032],[.114,.071,.04])
    if (!low) k.ellipsoid(glass,[s*.997,.692,1.012],[.096,.027,.039])
  }
}
