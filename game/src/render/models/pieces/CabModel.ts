// Train cab end (车头) builder. Lane E split of render/models.ts: moved verbatim, see PieceBuilder.ts.

import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { PieceBuilder, slab, plate } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { boxModelDetail, omitModelDetail, panelModelDetail, setModelDetail } from '../../modelDetail.ts'
import type { Stock } from '../../../sim/stock.ts'
import { cabShellGeometry } from './TrainShell.ts'
import { cabSkinGeometry, seatCabFront } from './CabSkin.ts'
import { cabRakeForStock, rakeCabFittings } from './CabRake.ts'
import { trainMarkAtlasUV } from '../../trainMarkAtlas.ts'
import { aCabApertures, aCabPaintRegions, buildACabFace } from './ACabFace.ts'
import { bCabPaintRegions, bCabWindscreen, buildBCabFace } from './BCabFace.ts'
import { buildCCabFace, cCabApertures, cCabPaintRegions } from './CCabFace.ts'
import { CAB_RECESS_BACK, cabBumperOpenings, buildCabBumper } from './CabBumper.ts'
import { buildLCabFace, lCabPaintRegions, lCabWindscreen } from './LCabFace.ts'
import { cutCabApertures } from './CabApertures.ts'
import { buildDriverCab } from './DriverCab.ts'
import { trainCabinRefitFor } from './TrainCabinRefit.ts'
import type { TrainCabinRefit } from './TrainCabinRefit.ts'

/**
 * One cab end (车头), the assembly the reference photographs show: the silver
 * shell carried on to the nose, the dark face mask with the tall centre
 * windscreen and the two crew-door windows, the red 广州 mark, the twin lamp
 * clusters low at the corners, the marker bars high at the corners, the
 * line-coloured bumper band, the number plates and the coupler hanging under
 * the nose.
 *
 * `nose` is the consist-local x of the end face and `outward` the sign that end
 * faces (+1 for the leading end of a `dirSign >= 0` train). `head` selects the
 * lamps: white head lamps on the end that leads, red tail lamps on the end that
 * trails. Both ends wear the same body.
 */
export function buildCab(g: THREE.Group, mats: ModelMaterials, s: Stock, nose: number, outward: number, head: boolean,
  livery: THREE.Material = mats.trainTrim, chongqing?: THREE.Material,
  refit: TrainCabinRefit = trainCabinRefitFor(mats), cabAccent: THREE.Material = mats.bCabAccent): void {
  const firstPart = g.children.length
  const d = outward
  const hasACabFace = s.cls === 'A'
  const hasBCabFace = s.cls === 'B'
  const hasCCabFace = s.cls === 'C'
  const hasLCabFace = s.cls === 'L'
  const bumperStock = hasACabFace ? 'A' : hasBCabFace ? 'B' : undefined
  const frontParts: Array<{mesh: THREE.Mesh; reference: number; lift: number; scale?: number}> = []
  /** A box `dist` metres out along the nose's own axis, thickness `sx`. */
  const out = (mat: THREE.Material, dist: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Mesh =>
    slab(g, mat, nose + d * dist, y, z, sx, sy, sz)
  const rounded = (mat: THREE.Material, dist: number, y: number, z: number, sx: number, sy: number, sz: number, radius: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(sx, sy, sz, 5, radius), mat)
    mesh.position.set(nose + d * dist, y, z)
    // Five-segment rounded boxes are 1,450 triangles each, and a cab carries ten
    // of them. Low keeps the fitting's own envelope (mask, bumper, glazing,
    // housing) as one box: the rounded corners are under a pixel at any distance
    // the camera needs the approximation.
    boxModelDetail(mesh)
    g.add(mesh)
    return mesh
  }

  // Shell, roof cap and underframe continue the car's silhouette to the nose.
  const paintRegions = hasACabFace ? aCabPaintRegions(s.width) : hasBCabFace
    ? bCabPaintRegions(s.width) : hasCCabFace ? cCabPaintRegions(s.width) : lCabPaintRegions(s.width)
  const lowPaintRegions = hasCCabFace ? cCabPaintRegions(s.width, true) : paintRegions
  const frontPaintOnly = bumperStock !== undefined || hasCCabFace
  const skins = cabSkinGeometry(s.width, 5, paintRegions, frontPaintOnly)
  const lowSkins = cabSkinGeometry(s.width, 1, lowPaintRegions, frontPaintOnly)
  const skinMaterials = hasCCabFace
    ? [mats.trainBody, mats.trainDark, mats.trainDark, mats.trainDark, livery, livery, livery, mats.darkSteel]
    : [mats.trainBody, bumperStock ? mats.bCabGraphite : mats.trainDark, livery, hasACabFace ? mats.darkSteel : cabAccent]
  const names = hasCCabFace
    ? ['cab-shell', 'cab-face-paint', 'c-cab-cheek-paint', 'c-cab-cheek-paint', 'cab-livery-paint',
      'c-cab-cheek-livery', 'c-cab-cheek-livery', 'c-cab-skirt-paint']
    : ['cab-shell', 'cab-face-paint', 'cab-livery-paint', hasACabFace ? 'a-cab-apron-paint' : 'b-cab-accent-paint']
  for (let i = 0; i < skins.length; i++) {
    const mesh = new THREE.Mesh(skins[i], skinMaterials[i])
    mesh.name = names[i]; mesh.rotation.z = d > 0 ? 0 : Math.PI
    mesh.position.set(nose - d * 1.4, 0, 1.82)
    setModelDetail(mesh, lowSkins[i]); g.add(mesh)
  }
  // Unpainted surface used only while seating the flush fittings.
  const referenceShell = new THREE.Mesh(cabShellGeometry(s.width), mats.trainBody)
  referenceShell.rotation.z = d > 0 ? 0 : Math.PI
  referenceShell.position.set(nose - d * 1.4, 0, 1.82)
  if (bumperStock) out(mats.trainDark, -1.19, 0, 0.39, 1.62, 1.25, 0.22)
  else out(mats.trainDark, -1, 0, 0.39, 2, 1.25, 0.22)
  const apertures: THREE.Vector2[][] = []
  if (hasACabFace) {
    buildACabFace(g, mats, referenceShell, s.width, nose, d, head)
    apertures.push(...aCabApertures(s.width))
  } else if (hasBCabFace) {
    buildBCabFace(g, mats, referenceShell, s.width, nose, d, head)
    apertures.push(bCabWindscreen(s.width, .018).getPoints(8).slice(0, -1))
  } else if (hasLCabFace) {
    buildLCabFace(g, mats, referenceShell, s.width, nose, d, head)
    apertures.push(lCabWindscreen(s.width, .018).getPoints(8).slice(0, -1))
  } else {
    buildCCabFace(g, mats, referenceShell, s.width, nose, d, head)
    apertures.push(...cCabApertures(s.width))
    for (const side of [-1, 1]) {
      const sideWindow = rounded(mats.trainGlass, -1.48, side * (s.width / 2 + 0.012), 2.1, 0.66, 0.035, 0.82, 0.06)
      sideWindow.name = 'c-cab-side-window'
      panelModelDetail(sideWindow, 'y')
    }
  }
  // Glazed cab crew doors on both sides, before the first passenger doorway.
  if (s.cls !== 'C') for (const side of [-1, 1]) {
    const prefix = s.cls.toLowerCase()
    const y = side * (s.width / 2 + 0.012)
    rounded(mats.rubber, -1.015, y, 1.66, 0.56, 0.028, 1.80, 0.045).name = `${prefix}-crew-door-frame`
    rounded(mats.trainBody, -1.015, y + side * 0.016, 1.66, 0.505, 0.025, 1.74, 0.035).name = `${prefix}-crew-door`
    const crewSeal = rounded(mats.rubber, -1.015, y + side * 0.032, 2.08, 0.49, 0.018, 0.79, 0.05)
    crewSeal.name = `${prefix}-crew-window-seal`; omitModelDetail(crewSeal, true)
    rounded(mats.trainGlass, -1.015, y + side * 0.041, 2.08, 0.44, 0.019, 0.74, 0.04).name = `${prefix}-cab-side-window`
    const crewHandle = out(mats.steel, -0.82, y + side * 0.058, 1.51, 0.028, 0.04, 0.15)
    crewHandle.name = `${prefix}-crew-door-handle`; omitModelDetail(crewHandle)
    const crewSill = out(mats.darkSteel, -1.015, y + side * 0.035, 0.77, 0.54, 0.10, 0.035)
    crewSill.name = `${prefix}-crew-door-sill`; omitModelDetail(crewSill)
  }
  // Shared small emblem, centred below the glass and beside C's narrower door.
  const mark = plate(g, mats.trainMark, 0.24, 0.28,
    nose + d * 0.2, 0, 1.43, d > 0 ? Math.PI / 2 : -Math.PI / 2)
  mark.name = `${s.cls.toLowerCase()}-cab-mark`
  trainMarkAtlasUV(mark)
  frontParts.push({mesh: mark, reference: .2, lift: .004, scale: 1})
  const beijingMark = plate(g, mats.trainMark, .36, .42,
    nose + d * .2, 0, s.cls === 'C' ? .99 : 1.38, d > 0 ? Math.PI / 2 : -Math.PI / 2)
  beijingMark.name = `${s.cls.toLowerCase()}-beijing-cab-mark`
  trainMarkAtlasUV(beijingMark, true)
  frontParts.push({mesh: beijingMark, reference: .2, lift: .004, scale: 1})
  // Chengdu's black METRO lettering sits on the lower bumper, below the dark mask.
  const bumperMarkZ = bumperStock ? 1.106 : .99
  const chengduMark = plate(g, mats.trainMark, .32, .30,
    nose + d * .2, 0, bumperMarkZ, d > 0 ? Math.PI / 2 : -Math.PI / 2)
  chengduMark.name = `${s.cls.toLowerCase()}-chengdu-cab-mark`
  trainMarkAtlasUV(chengduMark, 'chengdu')
  frontParts.push({mesh: chengduMark, reference: .2, lift: .008, scale: 1})
  if(chongqing){
    const badge=plate(g,chongqing,.62,.155,nose+d*.2,0,bumperMarkZ,d>0?Math.PI/2:-Math.PI/2)
    badge.name=`${s.cls.toLowerCase()}-chongqing-cab-mark`
    frontParts.push({mesh:badge,reference:.2,lift:.010,scale:1})
  }
  for (const part of g.children.slice(firstPart) as THREE.Mesh[]) {
    if (part.name.startsWith('cab-wiper-')) frontParts.push({mesh: part, reference: .24, lift: .022, scale: 1})
  }
  for (const {mesh, reference, lift, scale} of frontParts) seatCabFront(mesh, referenceShell, nose, d, reference, lift, scale)
  referenceShell.geometry.dispose()
  const crewPart = (part: THREE.Object3D) => part.name.includes('-crew-') || part.name.endsWith('-cab-side-window')
  const cabParts = g.children.slice(firstPart) as THREE.Mesh[]
  const bumperOpenings = bumperStock && cabBumperOpenings(bumperStock)
  for (const part of cabParts) {
    if (names.includes(part.name) || part.name.endsWith('windscreen-seal'))
      cutCabApertures(part, apertures, d)
    if (bumperOpenings && (part.name === 'cab-shell' || part.name === 'a-cab-apron-paint'))
      cutCabApertures(part, bumperOpenings, d, d * nose + CAB_RECESS_BACK)
  }
  rakeCabFittings(cabParts.filter(part=>!crewPart(part)), nose, d, cabRakeForStock(s.cls))
  if (bumperStock) buildCabBumper(g, mats, bumperStock, s.width, nose, d)
  buildDriverCab(g, mats, refit, s, nose, d,
    cabShellGeometry(s.width, 3).translate(-1.4, 0, 1.82), cabShellGeometry(s.width, 1).translate(-1.4, 0, 1.82),
    apertures, bumperOpenings && { contours: bumperOpenings, back: CAB_RECESS_BACK })
  // Automatic coupler: drawgear, projecting shaft and a metal head with the
  // separate guide cone / receiving socket visible in the reference (§1.12).
  const firstCouplerPart = g.children.length
  out(mats.darkSteel, -0.05, 0, 0.32, 0.34, 0.32, 0.2)
  out(mats.steel, 0.26, 0, 0.32, 0.5, 0.16, 0.14)
  rounded(mats.darkSteel, 0.57, 0, 0.34, 0.24, 0.56, 0.32, 0.06)
  omitModelDetail(out(mats.steel, 0.7, 0, 0.34, 0.035, 0.5, 0.27))
  const axial = (geometry: THREE.BufferGeometry, material: THREE.Material, dist: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.rotation.z = -d * Math.PI / 2
    mesh.position.set(nose + d * dist, y, z)
    g.add(mesh)
    return mesh
  }
  const cone = axial(new THREE.ConeGeometry(0.105, 0.16, 16), mats.steel, 0.79, -0.13, 0.35)
  omitModelDetail(cone)
  const socketPlate = axial(new THREE.CylinderGeometry(0.09, 0.09, 0.012, 20), mats.black, 0.726, 0.13, 0.35)
  omitModelDetail(socketPlate)
  const socket = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.018, 8, 20), mats.steel)
  socket.rotation.y = Math.PI / 2
  socket.position.set(nose + d * 0.74, 0.13, 0.35)
  omitModelDetail(socket)
  g.add(socket)
  omitModelDetail(out(mats.black, 0.56, 0, 0.13, 0.22, 0.36, 0.09))
  for (const side of [-1, 1]) {
    const hose = new THREE.CatmullRomCurve3([
      new THREE.Vector3(nose - d * 0.1, side * 0.36, 0.48),
      new THREE.Vector3(nose + d * 0.22, side * 0.42, 0.19),
      new THREE.Vector3(nose + d * 0.48, side * 0.31, 0.2),
      new THREE.Vector3(nose + d * 0.56, side * 0.28, 0.35),
    ])
    const hoseMesh = new THREE.Mesh(new THREE.TubeGeometry(hose, 12, 0.023, 6, false), mats.rubber)
    omitModelDetail(hoseMesh)
    g.add(hoseMesh)
  }
  // The Type A drawgear sits higher within the apron cutout.
  if (hasACabFace) for (const part of g.children.slice(firstCouplerPart)) part.position.z += .145
}

export class CabModel extends PieceBuilder {
  readonly kind = 'cab'
  build(g: THREE.Group, s: Stock, nose: number, outward: number, head: boolean): void {
    buildCab(g, this.ctx.mats, s, nose, outward, head)
  }
}

