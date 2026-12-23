import * as THREE from 'three'
import type { Module } from '../../../sim/types.ts'
import { electricalCabinetVariant } from '../../../sim/electricalCabinets.ts'
import { canvasTexture, onDisposeModelMaterials, PieceBuilder, plate, slab, type ModelMaterials } from '../PieceBuilder.ts'
import { isHighDetail, isLowDetail, tierBoxGeometry, tierSegments } from '../tierGeometry.ts'
import { CabinetFace } from './CabinetFace.ts'

type Cabinet = Extract<Module, { type: 'electrical-cabinet' }>
type Paint = (face: CabinetFace) => void

const front = -.410
const bottom = .122
const top = 2.185
const colors = { switchgear: '#cacdca', regulated: '#bbc5c5', automation: '#c6cbc5', distribution: '#dddcd4' }
const controlLabels = ['printed_cabinet_fault', 'printed_cabinet_start', 'printed_cabinet_stop', 'printed_cabinet_mode', 'printed_cabinet_speed'] as const
const shared = new WeakMap<ModelMaterials, Map<string, THREE.MeshStandardMaterial>>()

function cabinetMaterial(mats: ModelMaterials, name: string, color: string, buildMap?: () => THREE.Texture) {
  let materials = shared.get(mats)
  if (!materials) {
    materials = new Map()
    shared.set(mats, materials)
    const owned = materials
    onDisposeModelMaterials(mats, () => {
      for (const material of owned.values()) {
        material.map?.dispose()
        material.dispose()
      }
      shared.delete(mats)
    })
  }
  const cached = materials.get(name)
  if (cached) return cached
  const map = buildMap?.() ?? null
  const material = new THREE.MeshStandardMaterial({ name, color: map ? '#ffffff' : color, map, metalness: 0, roughness: .87 })
  materials.set(name, material)
  return material
}

class CabinetDetails {
  readonly group: THREE.Group
  readonly mats: ModelMaterials
  readonly color: string
  readonly doorTop: number
  readonly red: THREE.MeshStandardMaterial

  constructor(group: THREE.Group, mats: ModelMaterials, color: string, doorTop: number) {
    this.group = group
    this.mats = mats
    this.color = color
    this.doorTop = doorTop
    this.red = cabinetMaterial(mats, 'cabinet-control-red', '#b83232')
  }

  box(name: string, mat: THREE.Material, x: number, z: number, w: number, h: number, d: number, face = front) {
    if (isLowDetail()) return null
    const mesh = slab(this.group, mat, x, face - d / 2, z, w, d, h)
    mesh.name = name
    return mesh
  }

  door(id: string, x: number, w: number, paint: Paint) {
    const h = this.doorTop - bottom
    if (!isLowDetail()) {
      this.box('folded-door', cabinetMaterial(this.mats, 'cabinet-powder-coat-' + this.color.slice(1), this.color),
        x, (this.doorTop + bottom) / 2, w, h, .026, front + .026)
    }
    if (typeof document === 'undefined') return
    const print = cabinetMaterial(this.mats, 'cabinet-face-' + id, this.color, () =>
      canvasTexture(Math.ceil(w * 480), Math.ceil(h * 480), ctx => paint(new CabinetFace(ctx, w, bottom, this.doorTop, this.color))))
    const face = plate(this.group, print, w, h, x, front - .0004, (this.doorTop + bottom) / 2, 0)
    face.name = 'printed-door-' + id
  }

  round(name: string, mat: THREE.Material, x: number, z: number, diameter: number, depth: number, face = front) {
    if (isLowDetail()) return null
    const radius = diameter / 2
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius * .94, radius, depth, tierSegments(24, 6, 3)), mat)
    mesh.position.set(x, face - depth / 2, z)
    // Positive cylinder Y is the visible cap.
    mesh.rotation.z = Math.PI
    mesh.name = name
    this.group.add(mesh)
    return mesh
  }

  button(x: number, z: number, mat: THREE.Material, diameter = .026, face = front, name = 'push-button') {
    if (isLowDetail()) return
    if (isHighDetail()) this.round('button-bezel', this.mats.darkSteel, x, z, diameter + .008, .009, face)
    this.round(name, mat, x, z, diameter, .009, face - .008)
  }

  selector(x: number, z: number, face = front) {
    if (isLowDetail()) return
    if (isHighDetail()) this.round('selector-collar', this.mats.darkSteel, x, z, .036, .009, face)
    this.round('selector-knob', this.mats.black, x, z, .031, .01, face - .009)
    if (isHighDetail()) this.box('selector-pointer', this.mats.white, x, z + .005, .003, .015, .002, face - .019)
  }

  key(x: number, z: number, face = front) {
    if (!isHighDetail()) return
    this.round('lock-cylinder', this.mats.binSteel, x, z, .024, .007, face)
    this.box('keyway', this.mats.rubber, x, z, .003, .009, .001, face - .007)
  }

  towerPart(name: string, mat: THREE.Material, x: number, y: number, z: number, diameter: number, height: number) {
    const mesh = this.round(name, mat, x, z, diameter, height)
    if (!mesh) return
    mesh.rotation.set(Math.PI / 2, 0, 0)
    mesh.position.set(x, y, z)
  }

  latch(x: number, z: number, silver = false) {
    if (isLowDetail()) return
    const mat = silver ? this.mats.binSteel : this.mats.black
    this.box('latch-escutcheon', this.mats.rubber, x, z, .047, .193, .007)
    this.box('swing-handle', mat, x, z + .025, .032, .128, .018, front - .007)
    this.key(x, z - .065, front - .007)
  }

  pull(x: number, z: number) {
    if (isLowDetail()) return
    if (isHighDetail()) {
      for (const dz of [-.064, .064]) this.box('pull-handle-foot', this.mats.rubber, x, z + dz, .029, .033, .042)
    }
    this.box('pull-handle-grip', this.mats.black, x, z, .022, .154, .015, front - .041)
  }

  screen(x: number, z: number, w: number, h: number, face = front) {
    if (isLowDetail()) return
    this.box('display-bezel', this.mats.black, x, z, w, h, .014, face)
    if (isHighDetail()) this.box('display-surround', this.mats.darkSteel, x, z, w * .9, h * .85, .002, face - .014)
    const lcd = cabinetMaterial(this.mats, 'cabinet-lcd', '#213740')
    this.box('lcd-glass', lcd, x, z + h * .035, w * .81, h * .67, .002, face - .016)
    if (isHighDetail()) {
      for (const i of [-1.5, -.5, .5, 1.5]) this.box('display-menu-key', this.mats.darkSteel,
        x + i * w * .15, z - h * .38, w * .12, h * .08, .002, face - .017)
    }
  }

  gauge(x: number, z: number, size = .103, face = front) {
    if (isLowDetail()) return
    this.box('meter-case', this.mats.black, x, z, size, size, .012, face)
    this.box('meter-dial', this.mats.white, x, z + .003, size * .81, size * .77, .002, face - .012)
    if (!isHighDetail()) return
    for (const tick of [-2, -1, 0, 1, 2]) {
      const angle = tick * .36
      const mark = this.box('dial-graduation', this.mats.darkSteel, x + Math.sin(angle) * size * .36,
        z - size * .18 + Math.cos(angle) * size * .48, .002, .006, .001, face - .014)
      if (mark) mark.rotation.y = angle
    }
    const needle = this.box('meter-needle', this.mats.black, x, z + .003, .002, size * .45, .001, face - .015)
    if (needle) needle.rotation.y = -.39
  }

  window(x: number, z: number, w: number, h: number) {
    if (isLowDetail()) return front - .029
    if (!isHighDetail()) {
      this.box('window-gasket', this.mats.rubber, x, z, w, h, .025, front)
      this.box('inspection-window', cabinetMaterial(this.mats, 'cabinet-window-interior', '#687779'),
        x, z, w - .041, h - .041, .004, front - .025)
      return front - .029
    }
    const rounded = (ww: number, hh: number, radius: number, depth: number, offset: number, mat: THREE.Material, name: string) => {
      const l = -ww / 2, r = ww / 2, b = -hh / 2, t = hh / 2
      const shape = new THREE.Shape()
      shape.moveTo(l + radius, b); shape.lineTo(r - radius, b); shape.quadraticCurveTo(r, b, r, b + radius)
      shape.lineTo(r, t - radius); shape.quadraticCurveTo(r, t, r - radius, t)
      shape.lineTo(l + radius, t); shape.quadraticCurveTo(l, t, l, t - radius)
      shape.lineTo(l, b + radius); shape.quadraticCurveTo(l, b, l + radius, b)
      const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth, curveSegments: 4, bevelEnabled: false }), mat)
      mesh.rotation.x = Math.PI / 2
      mesh.position.set(x, front - offset, z)
      mesh.name = name
      this.group.add(mesh)
    }
    rounded(w, h, .054, .025, 0, this.mats.rubber, 'window-gasket')
    rounded(w - .041, h - .041, .036, .004, .025,
      cabinetMaterial(this.mats, 'cabinet-window-interior', '#687779'), 'inspection-window')
    return front - .029
  }
}

function switchgear(d: CabinetDetails) {
  const labels = ['printed_cabinet_incoming', 'printed_cabinet_metering', 'printed_cabinet_outgoing'] as const
  for (const [bay, x] of [.024, 1, 1.976].entries()) {
    d.door('switchgear-' + bay, x, .963, face => {
      face.rect(0, 2.147, .963, .078, '#a52321')
      face.polygon([[-.481, 2.185], [-.086, 2.185], [-.139, 2.108], [-.481, 2.108]], '#dddeda')
      face.text('XGN15-24', -.298, 2.146, .037, .31, '#a52321')
      face.label(labels[bay], .258, 2.145, .042, .35, '#f8f7ed')
      face.rect(0, 1.713, .963, .011, '#a52321')
      face.rect(0, 1.337, .963, .018, '#444c4b')
      face.rect(0, 1.328, .963, .005, '#a4a9a5')
      if (bay !== 1) {
        face.rect(.15, 1.622, .009, .178, '#a52321')
        face.rect(.15, 1.426, .009, .115, '#a52321')
        face.polygon([[.146, 1.53], [.154, 1.528], [.203, 1.471], [.193, 1.471]], '#a52321')
        face.rect(.15, 1.405, .034, .007, '#a52321')
      }
      face.danger(0, .62, .136)
      face.grille(0, .415, .37, 8, 5, true)
      if (bay !== 1) face.grille(0, 1.165, .27, 7, 4, true)
      face.nameplate(0, .207, 'AH0' + (bay + 1), true)
    })
    d.pull(x + .34, .99)
    d.key(x - .383, 1.57)
    if (bay === 1) {
      d.screen(x, 1.586, .254, .105)
      for (const [i, mat] of [d.red, d.mats.green, d.mats.orange].entries()) {
        d.button(x + (i - 1) * .15, 1.915, mat, .028, front, 'pilot-lamp')
        d.selector(x + (i - 1) * .15, 1.785)
      }
      const inset = d.window(x, .91, .30, .34)
      d.box('breaker-case', d.mats.darkSteel, x, .91, .189, .225, .004, inset)
      d.selector(x, .947, inset - .004)
    } else {
      d.gauge(x - .16, 1.917, .117)
      d.gauge(x + .02, 1.917, .117)
      d.selector(x - .18, 1.52)
      d.button(x + .31, 1.914, d.mats.green, .023, front, 'pilot-lamp')
    }
  }
}

function regulated(d: CabinetDetails) {
  d.door('regulated-meter', .154, 1.265, face => {
    face.rect(0, 2.074, 1.265, .075, '#a7b3b4')
    face.text('DS–JT–1A', -.35, 2.074, .052, .42)
    face.label('printed_cabinet_regulated', .057, 2.074, .043, .37)
    face.bolt(-.125, .895, .21, '#b52f27')
    face.label('printed_cabinet_live', -.125, .722, .053, .43, '#a02b26')
    face.nameplate(-.31, .315, 'PS-01')
  })
  d.door('regulated-controls', 1.632, 1.64, face => {
    face.rect(0, 2.074, 1.64, .075, '#a7b3b4')
    face.danger(.12, .883, .194)
    face.nameplate(.60, 1.982, 'PS-02')
    face.grille(.13, .400, .265, 1, 10)
  })
  const meter = d.window(.105, 1.665, .75, .66)
  for (const dx of [-.205, 0, .205]) d.gauge(.105 + dx, 1.800, .139, meter)
  d.selector(.105, 1.532, meter)
  const controls = d.window(1.65, 1.665, .964, .66)
  d.screen(1.65, 1.808, .40, .233, controls)
  for (const [i, mat] of [d.mats.white, d.mats.blue, d.mats.green, d.red].entries()) {
    const x = 1.38 + i * .17
    d.button(x, 1.594, mat, .024, controls)
    d.button(x, 1.479, i % 2 === 0 ? d.red : d.mats.green, .027, controls)
  }
  d.latch(.934, 1.033)
  d.key(.643, 1.654)
  d.towerPart('alarm-beacon', d.red, 2.13, .08, 2.16, .079, .080)
}

function automation(d: CabinetDetails) {
  for (const [bay, x] of [-.107, .631, 1.369, 2.107].entries()) {
    d.door('automation-' + bay, x, .705, face => {
      face.nameplate(-.229, 1.183, 'PLC-0' + (bay + 1))
      face.danger(0, .592, .126)
      face.grille(0, .403, .178, 1, 11)
      face.label('printed_cabinet_estop', .103, 1.474, .02, .13)
    })
    d.screen(x, 1.681, .239, .183)
    d.selector(x - .09, 1.421)
    d.button(x, 1.421, d.red, .023)
    d.round('emergency-stop-yellow-collar', d.mats.psu, x + .103, 1.421, .063, .009)
    d.round('emergency-stop-red-cap', d.red, x + .103, 1.421, .039, .025, front - .009)
    d.latch(x - .276, 1.061)
    d.towerPart('signal-tower-stem', d.mats.darkSteel, x + .234, .03, 2.097, .017, .074)
    d.towerPart('signal-tower-lens', d.mats.white, x + .234, .03, 2.157, .048, .086)
  }
}

function distribution(d: CabinetDetails) {
  for (const [bay, x] of [.266, 1.734].entries()) {
    d.door('distribution-' + bay, x, 1.423, face => {
      face.rect(0, 2.134, 1.423, .101, '#525d66')
      face.text('XL–21', -.454, 2.133, .057, .36, '#f6f7f2')
      face.label('printed_cabinet_power', .458, 2.133, .05, .34, '#f6f7f2')
      face.nameplate(.563, 2.028, 'MCC-0' + (bay + 1))
      face.rect(0, .285, 1.423, .008, '#929892')
      face.grille(0, .214, 1.15, 47, 3, true)
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < (row === 3 ? 4 : 5); col++) {
          const u = -.397 + col * .18, z = 1.484 - row * .148
          face.rect(u, z + .050, .086, .034, '#aaada7')
          face.rect(u, z + .050, .082, .030, '#efefea')
          face.text((bay ? 'EF' : 'AHU') + (row + 1), u, z + .056, .010, .080)
          face.label(controlLabels[col], u, z + .043, .010, .080)
        }
      }
    })
    d.screen(x, 1.785, .174, .175)
    for (let row = 0; row < 4; row++) {
      const z = 1.484 - row * .148
      for (const [col, mat] of [d.mats.psu, d.mats.green, d.red].entries()) {
        d.button(x - .397 + col * .18, z, mat, .032)
      }
      d.selector(x + .143, z)
      if (row < 3) d.selector(x + .323, z)
    }
    d.latch(x + .570, .965, true)
  }
}

const buildDetails = { switchgear, regulated, automation, distribution }

/** Floor-standing equipment cabinets occupying a three-cell run, with the doors on local -Y. */
export class ElectricalCabinetModel extends PieceBuilder {
  readonly kind = 'electrical-cabinet'

  build(mod: Cabinet): THREE.Group {
    const group = new THREE.Group()
    const mats = this.ctx.mats
    const variant = electricalCabinetVariant(mod.cfg.variant)
    const color = colors[variant]
    const shell = cabinetMaterial(mats, 'cabinet-powder-coat-' + color.slice(1), color)
    const height = variant === 'automation' ? 2.06 : variant === 'regulated' ? 2.12 : 2.20
    const toe = new THREE.Mesh(tierBoxGeometry(2.86, .88, .12), mats.black)
    toe.position.set(1, 0, .06)
    toe.name = 'recessed-plinth'
    group.add(toe)
    // Separate return behind the door plane exposes a tidy dark reveal between bays.
    const enclosure = new THREE.Mesh(tierBoxGeometry(2.92, .80, height - .12), shell)
    enclosure.position.set(1, .025, (height + .12) / 2)
    enclosure.name = 'coated-steel-enclosure'
    group.add(enclosure)
    if (!isLowDetail()) slab(group, mats.darkSteel, 1, -.38, (height + .12) / 2, 2.905, .018, height - .13)
    buildDetails[variant](new CabinetDetails(group, mats, color, Math.min(top, height - .008)))
    return this.placeLocal(group, mod)
  }
}
