import { formSection, trainSection } from '../../trainSection.ts'
import { wiperParts } from './TrainWiper.ts'
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { STOCK, type StockClass } from '../../../sim/stock.ts'
import { cabSkinGeometry, seatCabFront } from './CabSkin.ts'
import { cabShellGeometry } from './TrainShell.ts'
import { cabPaneOutline, cutCabApertures } from './CabApertures.ts'
import { CAB_RECESS_BACK, cabBumperOpenings } from './CabBumper.ts'
import { cabRakeForStock, rakeCabFittings } from './CabRake.ts'
import { cabLights } from './CityCabLights.ts'
import profiles from '../../../../../unity/Assets/StationDesigner/Resources/TrainCityLiveries.json' with { type: 'json' }

// Metres in front elevation, measured from the centreline and car datum.
// See blender/trains/city-details.md for the source photograph of each fleet.
export type Point = [number, number]
export type CabFinish = 'body' | 'mask' | 'accent' | 'insert' | 'lining' | 'seam' | 'housing' |
  'rubber' | 'glass' | 'chrome' | 'rim' | 'head' | 'tail' | 'marker' | 'amber' | 'panel'
export type Panel = (role: CabFinish, shape: THREE.Shape, lift: number, depth?: number) => void
type Boundary = [number, number, number, number, number]
interface Face {
  // Half-width, centre sill, corner rise, top and shoulder radius.
  mask: Boundary
  // Half-width, bottom and top of the clear opening.
  pane: [number, number, number]
  glazing: 'panorama' | 'escape' | 'offset' | 'chamfer' | 'wrap' | 'blind'
  // Outside jamb (or half-width of a centre door), sill, header.
  door?: [number, number, number]
  brow?: Point
  display?: number
}

export const cabFaces: Record<string, Face> = {
  shenzhenA:  { mask:[1.31,1.66,.055,3.14,.28], pane:[1.19,1.75,2.65], glazing:'escape', door:[.435,1.04,2.91], brow:[.99,2.74] },
  shanghaiA:  { mask:[1.36,1.40,.27,2.97,.24], pane:[1.18,1.74,2.67], glazing:'blind', door:[.434,1.04,2.91], display:.80 },
  beijingA:   { mask:[1.31,1.83,.10,3.17,.29], pane:[1.035,1.845,2.59], glazing:'offset', door:[1.247,.981,2.96], display:-.49 },
  chengduA:   { mask:[1.01,1.25,.045,2.99,.06], pane:[.887,1.78,2.64], glazing:'panorama', display:0 },
  wuhanA:     { mask:[1.30,1.24,.40,3.16,.31], pane:[1.138,1.84,2.62], glazing:'escape', door:[.43,.96,2.93], brow:[1.09,2.78], display:-.74 },
  nanjingA:   { mask:[1.155,1.76,.025,3.01,.07], pane:[1.044,1.88,2.68], glazing:'offset', door:[1.21,.97,3.01], display:-.40 },
  hangzhouA:  { mask:[1.235,1.69,.19,3.2,.36], pane:[1.08,1.90,2.72], glazing:'panorama', display:0 },
  zhengzhouA: { mask:[1.41,1.22,.29,3.09,.29], pane:[1.18,1.81,2.67], glazing:'chamfer', brow:[.87,2.85], display:0 },

  shenzhenB:  { mask:[1.205,1.06,.51,3.13,.39], pane:[.89,1.72,2.60], glazing:'wrap', display:0 },
  beijingB:   { mask:[1.063,1.29,.08,2.96,.055], pane:[.955,1.76,2.63], glazing:'offset', door:[1.049,1.041,2.95], display:-.377 },
  chengduB:   { mask:[1.252,1.055,.22,3.11,.39], pane:[1.056,1.74,2.64], glazing:'wrap', display:0 },
  chongqingB: { mask:[1.20,1.665,.08,3.15,.255], pane:[1.02,1.81,2.625], glazing:'offset', door:[1.174,1.16,2.946], display:-.399 },
  wuhanB:     { mask:[.887,1.134,.03,2.935,.04], pane:[.781,1.737,2.675], glazing:'panorama', brow:[.684,2.816], display:0 },
  nanjingB:   { mask:[1.19,1.747,.04,3.15,.23], pane:[1.081,1.835,2.763], glazing:'offset', door:[1.235,1.024,2.948] },
  tianjinB:   { mask:[1.24,1.12,.10,3.12,.25], pane:[1.02,1.77,2.67], glazing:'offset', door:[1.25,1.075,2.958], display:-.38 },
  hangzhouB:  { mask:[1.115,1.603,.223,3.15,.34], pane:[.991,1.846,2.71], glazing:'panorama', display:0 },
  xianB:      { mask:[1.131,1.56,.22,3.01,.35], pane:[.998,1.713,2.67], glazing:'offset', door:[1.192,1.009,2.912], display:-.35 },
  zhengzhouB: { mask:[.907,1.43,.066,3.153,.24], pane:[.796,1.792,2.649], glazing:'panorama', brow:[.713,2.822], display:0 },

  shanghaiC:  { mask:[1.016,1.665,.035,2.924,.043], pane:[.905,1.78,2.632], glazing:'offset', door:[1.003,.96,2.944], display:-.38 },
  beijingL:   { mask:[.846,1.01,.04,3.09,.14], pane:[.739,1.793,2.667], glazing:'panorama', display:0 },
}

const poly = (points: Point[]) => new THREE.Shape(points.map(([y,z]) => new THREE.Vector2(y,z)))
const outline = (shape: THREE.Shape) => {
  const points = shape.getPoints(4)
  if (points[0].equals(points[points.length - 1])) points.pop()
  if (THREE.ShapeUtils.isClockWise(points)) points.reverse()
  return points
}

function paintBoundary([w,base,rise,top,r]: Face['mask'], border = 0) {
  w += border
  base -= border
  const shoulder = base + rise
  const s = new THREE.Shape()
  s.moveTo(-w + r, top)
  s.quadraticCurveTo(-w, top, -w, top-r)
  s.lineTo(-w, shoulder + r*.55)
  s.quadraticCurveTo(-w, shoulder, -w*.83, base + rise*.52)
  s.lineTo(-w*.46,base)
  s.lineTo(w*.46,base)
  s.lineTo(w*.83,base + rise*.52)
  s.quadraticCurveTo(w, shoulder, w, shoulder+r*.55)
  s.lineTo(w, top-r)
  s.quadraticCurveTo(w, top, w-r, top)
  return outline(s)
}

function panes(face: Face, divider: number) {
  const [w,b,t] = face.pane
  const rect = (lo:number, hi:number, bottom=b, radius=.045) =>
    cabPaneOutline(hi-lo, t-bottom, (lo+hi)/2, (bottom+t)/2, radius)
  switch (face.glazing) {
    case 'blind': return [rect(-w,-.495),rect(.495,w)]
    case 'escape': return [rect(-w,-.499,b+.04), rect(-.323,.323,b), rect(.499,w,b+.04)]
    case 'offset': return [rect(-w,divider-.088),rect(divider+.103,w,b+.03)]
    case 'panorama': return [rect(-w,w,b,.05)]
    case 'wrap': return [rect(-w,w,b,.19)]
    case 'chamfer': return [poly([[-w,t-.04],[-w+.05,t],[w-.05,t],[w,t-.04],[w-.025,b+.18],
      [w*.69,b],[-w*.69,b],[-w+.025,b+.18]])]
  }
}

// Split the original cab skin into non-overlapping paint fields. Earlier
// contours take priority. Each cut is convex, including the left/right
// sections of motifs with an inward corner or a gap around a badge.
function cabPaint(key: string, face: Face, width: number) {
  const regions: THREE.Vector2[][] = []
  const finishes: CabFinish[] = ['body']
  function field(role: CabFinish, contour: THREE.Vector2[]) {
    finishes.push(role)
    regions.push(contour)
  }
  const patch = (role: CabFinish, pts: Point[]) => field(role, outline(poly(pts)))
  const pair = (role: CabFinish, pts: Point[]) => {
    patch(role,pts)
    patch(role,pts.map(([y,z]) => [-y,z]))
  }
  const edge = width/2+.01
  const band = (role: CabFinish, low: number, high = 3.4) =>
    patch(role,[[-edge,low],[edge,low],[edge,high],[-edge,high]])

  if (key === 'hangzhouA') {
    patch('insert',[[-.48,1.755],[.48,1.755],[1.008,1.884],[-1.008,1.884]])
  }
  if (key === 'beijingA') {
    // The black nose pinches in above the coupler and flares out below
    // the lights. The triangular projectors sit entirely in yellow.
    const shoulder = face.mask[0]
    patch('mask',[[-shoulder,3.34],[shoulder,3.34],[1.29,2.42],[1.144,1.825],
      [.504,1.27],[-.504,1.27],[-1.144,1.825],[-1.29,2.42]])
    patch('mask',[[-.721,.82],[.721,.82],[.504,1.27],[-.504,1.27]])
  } else {
    field('mask',paintBoundary(face.mask))
  }
  switch (key) {
    case 'shenzhenA':
    case 'chengduB':
    case 'chongqingB':
    case 'beijingA':
    case 'beijingL':
      band('accent',.40)
      break
    case 'shanghaiA':
      pair('accent',[[.86,.94],[edge,1.167],[edge,.94]])
      break
    case 'shanghaiC':
      band('accent',.89)
      break
    case 'chengduA':
      band('accent',1.246)
      band('insert',1.028)
      break
    case 'shenzhenB':
      band('accent',1.585,1.682)
      band('insert',.996,1.585)
      break
    case 'beijingB':
      pair('accent',[[1.06,1.043],[edge,1.043],[edge,2.91],[1.25,2.89],[1.06,2.59]])
      field('accent',paintBoundary([1.31,.505,.27,1.044,.02]))
      break
    case 'wuhanB':
      pair('accent',[[.84,1.51],[edge,1.51],[edge,2.87],[1.063,2.94],[.84,2.94]])
      break
    case 'nanjingA':
      pair('insert',[[.755,1.14],[1.275,1.14],[1.155,1.802],[.852,1.802]])
      band('accent',1.14)
      break
    case 'nanjingB':
      band('accent',1.202)
      band('mask',1.14)
      break
    case 'hangzhouA':
      // The silver fascia interrupts the dark glass before the gold chevron.
      patch('body',[[-.70,1.263],[.70,1.263],[1.318,1.728],[1.318,1.861],[-1.318,1.861],[-1.318,1.728]])
      patch('accent',[[-.744,.94],[.744,.94],[edge,1.465],[edge,3.4],[-edge,3.4],[-edge,1.465]])
      break
    case 'hangzhouB':
      field('insert', paintBoundary([1.104,1.183,.069,1.88,.04]))
      field('body',paintBoundary([1.249,1.085,.24,3.4,.22]))
      field('accent',paintBoundary([1.304,1.031,.24,3.4,.22]))
      break
    case 'xianB':
      pair('accent',[[.412,1.115],[1.042,1.257],[1.26,1.527],[1.26,2.63],[1.123,2.839],[.598,2.839]])
      break
    case 'zhengzhouB':
      patch('accent',[[-.72,1.065],[.72,1.065],[.92,1.679],[-.92,1.679]])
      break
  }
  return {regions, finishes}
}

// The front escape hatch is a closed panel, independent of passenger-door
// animation. Both jambs continue through the painted sill below its glass.
function escapeDoor(face: Face, divider: number, panel: Panel) {
  if (!face.door) return
  const [right,bottom,top] = face.door
  const left = face.glazing === 'offset' ? divider : -right
  const w = right-left, h = top-bottom, y = (left+right)/2, z = (bottom+top)/2
  const perimeter = (d: number) => cabPaneOutline(w-2*d,h-2*d,y,z,.053-d)
  const seal = perimeter(0)
  seal.holes.push(perimeter(.016))
  panel('seam',seal,.008,.01)
  const reveal = perimeter(.016)
  reveal.holes.push(perimeter(.022))
  panel('housing',reveal,.012,.006)
  // Recessed latch on the inner jamb, just below the door glazing.
  const sill = face.pane[1]-.093
  panel('seam',cabPaneOutline(.064,.128,left+.074,sill,.021),.01,.01)
  panel('chrome',cabPaneOutline(.019,.089,left+.081,sill,.008),.022,.013)
}

export function makeCabFace(key: string, stock: StockClass): Map<CabFinish,THREE.BufferGeometry> {
  const face = cabFaces[key], width = STOCK[stock].width
  const profile = profiles[key.slice(0,-1) as keyof typeof profiles] as Record<string,{ divider?:number }>
  const divider = profile[stock].divider ?? .23
  const windows = panes(face,divider)
  const openings = windows.map(outline)
  const { regions, finishes } = cabPaint(key,face,width)
  const parts: { mesh: THREE.Mesh; role: CabFinish }[] = []
  const add = (mesh: THREE.Mesh, role: CabFinish) => parts.push({mesh,role})
  const shell = new THREE.Mesh(cabShellGeometry(width,5), new THREE.MeshBasicMaterial())
  shell.position.set(-1.4,0,1.82)
  const skins = cabSkinGeometry(width,5,regions,true)
  for (const [i,geometry] of skins.entries()) {
    const mesh = new THREE.Mesh(geometry,shell.material)
    mesh.position.copy(shell.position)
    cutCabApertures(mesh, openings)
    if (stock==='A'||stock==='B') cutCabApertures(mesh,cabBumperOpenings(stock),1,CAB_RECESS_BACK)
    if (mesh.geometry.attributes.position.count) add(mesh,finishes[i])
    else mesh.geometry.dispose()
  }
  // Inset interior cab lining so exterior nose livery (mask/accent/insert) never shows inside the cab.
  {
    const lining = new THREE.Mesh(cabShellGeometry(width, 5), shell.material)
    lining.position.copy(shell.position)
    cutCabApertures(lining, openings)
    if (stock === 'A' || stock === 'B') cutCabApertures(lining, cabBumperOpenings(stock), 1, CAB_RECESS_BACK)
    const geo = lining.geometry
    const pos = geo.getAttribute('position'), nrm = geo.getAttribute('normal')
    const p = new THREE.Vector3(), n = new THREE.Vector3()
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i)
      n.fromBufferAttribute(nrm, i)
      p.addScaledVector(n, -.012)
      pos.setXYZ(i, p.x, p.y, p.z)
      nrm.setXYZ(i, -n.x, -n.y, -n.z)
    }
    for (let i = 0; i < pos.count; i += 3) for (const attr of [pos, nrm]) {
      p.fromBufferAttribute(attr, i + 1)
      n.fromBufferAttribute(attr, i + 2)
      attr.setXYZ(i + 1, n.x, n.y, n.z)
      attr.setXYZ(i + 2, p.x, p.y, p.z)
    }
    if (pos.count) add(lining, 'lining')
    else geo.dispose()
  }
  const panel: Panel = (role,shape,lift,depth = 0) => {
    const geometry = depth
      ? new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:false,curveSegments:shape.curves.length === 1 ? 14 : 5})
      : new THREE.ShapeGeometry(shape,8)
    const mesh = new THREE.Mesh(geometry,shell.material)
    mesh.quaternion.set(.5,.5,.5,.5) // XY drawing plane -> lateral / vertical
    seatCabFront(mesh,shell,0,1,0,lift-depth,1)
    if (depth) mesh.geometry.computeVertexNormals()
    add(mesh,role)
  }
  for (const opening of openings) {
    const centre = new THREE.Box2().setFromPoints(opening).getCenter(new THREE.Vector2())
    const scaled = (factor:number) => opening.map(p=>p.clone().sub(centre).multiplyScalar(factor).add(centre))
    const seal = new THREE.Shape(scaled(1.058))
    seal.holes.push(new THREE.Path(scaled(.967)))
    panel('rubber',seal,.014)
    panel('glass',new THREE.Shape(opening),.009)
  }
  if (face.display !== undefined) {
    const w = face.display === 0 ? .86 : face.glazing === 'escape' || face.glazing === 'blind' ? .45 : .56
    panel('rubber',cabPaneOutline(w,.146,face.display,2.851,.024),.018)
    panel('panel',cabPaneOutline(w-.045,.107,face.display,2.851,.013),.023)
  }
  escapeDoor(face,divider,panel)
  cabLights(key,panel,face.brow)
  const [w,b,t] = face.pane
  const single = face.glazing === 'offset' && key !== 'nanjingA' && key !== 'nanjingB'
  const wipers = key === 'shenzhenA' ? [-1] : single || !face.door ? [key === 'hangzhouB' ? -1 : 1] : [-1,1]
  for (const side of wipers) {
    const split = !!face.door && !single
    const pivot: Point = [key === 'chengduA' ? -.10 : single ? -.387 : split ? side*w*.57 : 0,b-.085]
    const y = single ? divider-.24 : side*w*(split ? .797 : .56)
    const lean = key === 'zhengzhouA' ? .205 : key === 'chengduA' ? .009 : single ? .085 : side*.056
    const joint: Point = [y,(b+t)/2]
    const assembly = wiperParts((y,z,h)=>new THREE.Vector3(h,y,z),pivot,joint,
      [y+lean,t-.052],[y-lean,b+(split ? .088 : .056)])
    for (const [name,geometry] of Object.entries(assembly)) {
      const mesh = new THREE.Mesh(geometry,shell.material)
      seatCabFront(mesh,shell,0,1,0,.009,1)
      mesh.geometry.computeVertexNormals()
      add(mesh,name==='pivot'?'housing':'rubber')
    }
  }
  shell.geometry.dispose()
  shell.material.dispose()
  rakeCabFittings(parts.map(p=>p.mesh),0,1,cabRakeForStock(stock))
  const groups = new Map<CabFinish,THREE.BufferGeometry[]>()
  for (const {mesh,role} of parts) {
    mesh.updateMatrix()
    const geometry = mesh.geometry.applyMatrix4(mesh.matrix)
    geometry.deleteAttribute('uv')
    if (!groups.has(role)) groups.set(role,[])
    groups.get(role)!.push(geometry)
  }
  const result = new Map<CabFinish,THREE.BufferGeometry>()
  for (const [role,pieces] of groups) {
    const merged = mergeGeometries(pieces)
    const original=mergeVertices(merged,.00001)
    const section=trainSection(key.slice(0,-1),stock)
    const shaped=section ? formSection(original,new THREE.Matrix4(),false,section) : original
    if(shaped!==original) original.dispose()
    result.set(role,shaped)
    merged.dispose()
    pieces.forEach(p=>p.dispose())
  }
  return result
}
