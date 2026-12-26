import { officeChair } from './OfficeChair.ts'
import * as THREE from 'three'
import { PieceBuilder, slab, plate, placeLocal } from '../PieceBuilder.ts'
import type { ModelMaterials } from '../PieceBuilder.ts'
import { applyDesktopScreenTile, pickDeskScreenTile } from '../desktopScreen.ts'
import { hashString } from '../../../sim/rng.ts'
import type { Module } from '../../../sim/types.ts'
import { DESK_HEIGHT } from '../../../sim/constants.ts'
import {
  isHighDetail,
  isLowDetail,
  tierBoxGeometry,
  tierCylinderGeometry,
  tierRoundedBoxGeometry,
  tierSegments,
} from '../tierGeometry.ts'

function deskBox(
  parent: THREE.Object3D,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  name?: string,
): THREE.Mesh {
  const mesh = new THREE.Mesh(tierBoxGeometry(sx, sy, sz), mat)
  mesh.position.set(x, y, z)
  if (name) mesh.name = name
  parent.add(mesh)
  return mesh
}

function addMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  name?: string,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.set(x, y, z)
  if (name) mesh.name = name
  parent.add(mesh)
  return mesh
}

function bolt(
  parent: THREE.Object3D,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  axis: 'x' | 'y' | 'z' = 'y',
  radius = 0.0055,
): void {
  const head = new THREE.CylinderGeometry(radius, radius, 0.005, 6)
  if (axis === 'x') head.rotateZ(Math.PI / 2)
  else if (axis === 'z') head.rotateX(Math.PI / 2)
  addMesh(parent, head, mat, x, y, z, 'desk-bolt')
}

function cable(
  parent: THREE.Object3D,
  mat: THREE.Material,
  points: readonly (readonly [number, number, number])[],
  radius = 0.004,
  name = 'desk-cable',
): void {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(p[0], p[1], p[2])))
  const tubular = tierSegments(14, 6, 4)
  const radial = tierSegments(6, 4, 4)
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, tubular, radius, radial, false), mat)
  mesh.name = name
  parent.add(mesh)
}

function grommet(parent: THREE.Object3D, mats: ModelMaterials, x: number, y: number, z: number): void {
  const outer = tierCylinderGeometry(0.028, 0.028, 0.006, 12)
  outer.rotateX(Math.PI / 2)
  addMesh(parent, outer, mats.darkSteel, x, y, z, 'cable-grommet')
  const inner = tierCylinderGeometry(0.02, 0.02, 0.008, 10)
  inner.rotateX(Math.PI / 2)
  addMesh(parent, inner, mats.black, x, y, z + 0.0005)
}

function levelingFoot(parent: THREE.Object3D, mats: ModelMaterials, x: number, y: number): void {
  const pad = tierCylinderGeometry(0.019, 0.022, 0.012, 10)
  pad.rotateX(Math.PI / 2)
  addMesh(parent, pad, mats.rubber, x, y, 0.006, 'desk-leveling-foot')
  const stud = tierCylinderGeometry(0.0055, 0.0055, 0.02, 6)
  stud.rotateX(Math.PI / 2)
  addMesh(parent, stud, mats.steel, x, y, 0.019)
}

function drawerPull(
  parent: THREE.Object3D,
  mats: ModelMaterials,
  x: number,
  y: number,
  z: number,
  width: number,
  dir: 1 | -1,
): void {
  // Brushed stainless U-bar pull with twin standoff posts.
  slab(parent, mats.steel, x, y + dir * 0.014, z, width, 0.008, 0.009)
  for (const dx of [-width * 0.42, width * 0.42]) {
    slab(parent, mats.steel, x + dx, y + dir * 0.006, z, 0.008, 0.012, 0.009)
  }
}

interface MonitorOptions {
  x: number
  y: number
  deskTopZ: number
  centerZ: number
  width: number
  height: number
  baseW: number
  baseD: number
  /** +1 when the screen faces +y (standard desk pre-PI rotation), -1 when facing -y (screening desk). */
  frontSign: 1 | -1
  grommetX: number
  grommetY: number
  trayX: number
  trayY: number
  trayZ: number
  screenTile: number
}

/** Commercial ergonomic workstation monitor with stepped bezels, VESA hinge, I/O bay, and routed cables. */
function buildMonitor(parent: THREE.Object3D, mats: ModelMaterials, o: MonitorOptions): void {
  const high = isHighDetail()
  const low = isLowDetail()
  const f = o.frontSign
  const rear = -f
  const screenRot = f > 0 ? Math.PI : 0
  const stemY = o.y + rear * 0.036
  const stemH = Math.max(0.18, o.centerZ - o.deskTopZ - 0.01)
  const stemZ = o.deskTopZ + stemH * 0.5 + 0.012

  if (low) {
    deskBox(parent, mats.darkSteel, o.x, stemY, stemZ, 0.038, 0.034, stemH, 'monitor-stem')
    deskBox(parent, mats.rubber, o.x, o.y, o.centerZ, o.width, 0.042, o.height, 'monitor-housing')
    const lowScreen = applyDesktopScreenTile(
      plate(parent, mats.desktopScreen, o.width - 0.04, o.height - 0.045, o.x, o.y + f * 0.022, o.centerZ, screenRot),
      o.screenTile,
    )
    lowScreen.name = 'monitor-screen'
    return
  }

  // Contoured metal baseplate with beveled edge, swivel collar, and rubber foot pads.
  addMesh(
    parent,
    tierRoundedBoxGeometry(o.baseW, o.baseD, 0.014, 1, 0.005),
    mats.darkSteel,
    o.x,
    o.y + rear * 0.004,
    o.deskTopZ + 0.009,
    'monitor-base',
  )
  if (high) {
    slab(parent, mats.rubber, o.x, o.y + rear * 0.004, o.deskTopZ + 0.0015, o.baseW - 0.012, o.baseD - 0.012, 0.003)
    // Brushed steel swivel base collar + 2 mounting bolts where column attaches to foot.
    const collar = tierCylinderGeometry(0.026, 0.03, 0.014, 12)
    collar.rotateX(Math.PI / 2)
    addMesh(parent, collar, mats.steel, o.x, stemY, o.deskTopZ + 0.02)
    for (const bx of [-0.018, 0.018]) {
      bolt(parent, mats.steel, o.x + bx, stemY + f * 0.022, o.deskTopZ + 0.017, 'z', 0.0035)
    }
  }

  // Ergonomic height-adjust column with recessed vertical cable-routing channel.
  addMesh(
    parent,
    tierRoundedBoxGeometry(0.044, 0.026, stemH, 1, 0.005),
    mats.darkSteel,
    o.x,
    stemY,
    stemZ,
    'monitor-stem',
  )
  if (high) {
    // Slotted pass-through cable window and brushed steel trim rails along the column.
    slab(parent, mats.black, o.x, stemY + rear * 0.012, o.deskTopZ + 0.085, 0.016, 0.008, 0.068)
    for (const sx of [-0.014, 0.014]) {
      slab(parent, mats.steel, o.x + sx, stemY + rear * 0.012, o.deskTopZ + 0.085, 0.004, 0.008, 0.072)
    }
    // Articulated tilt-and-swivel knuckle hinge connecting the column to the VESA plate.
    slab(parent, mats.darkSteel, o.x, o.y + rear * 0.032, o.centerZ, 0.056, 0.028, 0.038).name = 'monitor-hinge'
    const pivot = tierCylinderGeometry(0.007, 0.007, 0.066, 8)
    pivot.rotateZ(Math.PI / 2)
    addMesh(parent, pivot, mats.steel, o.x, o.y + rear * 0.032, o.centerZ)
  }

  // Slim display chassis + stepped rear electronics hump.
  const panelDepth = 0.022
  const panelY = o.y + f * 0.004
  addMesh(
    parent,
    tierRoundedBoxGeometry(o.width, panelDepth, o.height, 1, 0.006),
    mats.rubber,
    o.x,
    panelY,
    o.centerZ,
    'monitor-housing',
  )

  // Raised perimeter bezel framing the recessed display panel (never occluding monitor-screen).
  const sideBezel = 0.011
  const topBezel = 0.012
  const chinBezel = 0.022
  const screenW = o.width - sideBezel * 2
  const screenH = o.height - topBezel - chinBezel
  const screenZ = o.centerZ + (chinBezel - topBezel) * 0.5
  const screenY = panelY + f * (panelDepth * 0.5 + 0.0015)

  const screenMesh = applyDesktopScreenTile(
    plate(parent, mats.desktopScreen, screenW, screenH, o.x, screenY, screenZ, screenRot),
    o.screenTile,
  )
  screenMesh.name = 'monitor-screen'

  if (high) {
    const bezelY = panelY + f * (panelDepth * 0.5 + 0.003)
    const bezelD = 0.006
    // Left, right, top, and thicker bottom chin bezel strips.
    for (const sx of [-1, 1]) {
      slab(parent, mats.rubber, o.x + sx * (o.width * 0.5 - sideBezel * 0.5), bezelY, o.centerZ, sideBezel, bezelD, o.height)
    }
    slab(parent, mats.rubber, o.x, bezelY, o.centerZ + o.height * 0.5 - topBezel * 0.5, o.width, bezelD, topBezel)
    const chinZ = o.centerZ - o.height * 0.5 + chinBezel * 0.5
    slab(parent, mats.rubber, o.x, bezelY, chinZ, o.width, bezelD, chinBezel)
    // Brushed metallic chin trim & tiny centered emblem pill.
    slab(parent, mats.darkSteel, o.x, bezelY + f * 0.0025, chinZ - 0.006, o.width - 0.02, 0.002, 0.003)
    slab(parent, mats.steel, o.x, bezelY + f * 0.0032, chinZ + 0.001, 0.028, 0.002, 0.005)
    // Top webcam / ambient sensor lens module.
    slab(parent, mats.black, o.x, bezelY + f * 0.0025, o.centerZ + o.height * 0.5 - topBezel * 0.5, 0.026, 0.003, 0.006)
    const lens = tierCylinderGeometry(0.0022, 0.0022, 0.003, 8)
    addMesh(parent, lens, mats.steel, o.x, bezelY + f * 0.0035, o.centerZ + o.height * 0.5 - topBezel * 0.5)
    // Bottom-right OSD tactile buttons & green power status LED.
    const ledSide = -f
    slab(parent, mats.green, o.x + ledSide * (o.width * 0.41), bezelY + f * 0.003, chinZ, 0.008, 0.002, 0.0035)
    for (let b = 0; b < 4; b++) {
      slab(
        parent,
        mats.darkSteel,
        o.x + ledSide * (o.width * 0.35 - b * 0.015),
        panelY + f * 0.004,
        o.centerZ - o.height * 0.5 - 0.002,
        0.008,
        0.006,
        0.004,
      )
    }

    // Tapered rear electronics housing hump, cooling louvers, VESA plate + 4 screws, and recessed I/O port bay.
    const humpY = panelY + rear * 0.015
    addMesh(
      parent,
      tierRoundedBoxGeometry(o.width * 0.72, 0.018, o.height * 0.68, 1, 0.006),
      mats.darkSteel,
      o.x,
      humpY,
      o.centerZ - 0.006,
      'monitor-rear-hump',
    )
    // VESA 100x100 mount plate + 4 stainless screws.
    const vesaY = humpY + rear * 0.011
    slab(parent, mats.darkSteel, o.x, vesaY, o.centerZ, 0.102, 0.008, 0.102).name = 'monitor-vesa'
    for (const dx of [-0.039, 0.039]) {
      for (const dz of [-0.039, 0.039]) {
        bolt(parent, mats.steel, o.x + dx, vesaY + rear * 0.005, o.centerZ + dz, 'y', 0.0038)
      }
    }
    // Upper rear heat-dissipation louver grille.
    for (let i = 0; i < 5; i++) {
      slab(parent, mats.black, o.x, humpY + rear * 0.0095, o.centerZ + o.height * 0.21 + i * 0.0085, o.width * 0.54, 0.003, 0.004)
    }
    // Recessed lower I/O port bay (AC power + DisplayPort connectors & strain-relief boots).
    const ioZ = o.centerZ - o.height * 0.30
    slab(parent, mats.black, o.x, humpY + rear * 0.004, ioZ, 0.13, 0.014, 0.022).name = 'monitor-io-bay'
    for (const px of [-0.032, 0.028]) {
      slab(parent, mats.rubber, o.x + px, humpY + rear * 0.004, ioZ - 0.014, 0.012, 0.012, 0.018)
    }

    // Dual cables (Power + DisplayPort) leaving the I/O bay, passing through the stand channel into the grommet & tray.
    cable(
      parent,
      mats.black,
      [
        [o.x - 0.032, humpY + rear * 0.004, ioZ - 0.02],
        [o.x - 0.01, stemY + rear * 0.018, o.deskTopZ + 0.085],
        [o.grommetX, o.grommetY, o.deskTopZ + 0.025],
        [o.grommetX, o.grommetY, o.deskTopZ - 0.04],
        [o.trayX, o.trayY, o.trayZ],
      ],
      0.0045,
      'monitor-cable',
    )
    cable(
      parent,
      mats.rubber,
      [
        [o.x + 0.028, humpY + rear * 0.004, ioZ - 0.02],
        [o.x + 0.01, stemY + rear * 0.016, o.deskTopZ + 0.08],
        [o.grommetX + 0.007, o.grommetY, o.deskTopZ + 0.02],
        [o.grommetX + 0.007, o.grommetY, o.deskTopZ - 0.04],
      ],
      0.0035,
      'monitor-dp-cable',
    )
  }
}

interface MouseOptions {
  x: number
  y: number
  deskTopZ: number
  /** -1 when mouse nose/cable points toward -y (standard desk pre-PI), +1 when pointing toward +y (screening desk). */
  noseSign: 1 | -1
  grommetX: number
  grommetY: number
}

/** Sculpted ergonomic optical mouse with split buttons, rimmed scroll wheel, DPI button, thumb keys, and cable. */
function buildMouse(parent: THREE.Object3D, mats: ModelMaterials, o: MouseOptions): void {
  const high = isHighDetail()
  const n = o.noseSign
  const padTopZ = o.deskTopZ + 0.004

  if (high) {
    // Stitched-edge rounded mousepad.
    addMesh(
      parent,
      tierRoundedBoxGeometry(0.15, 0.16, 0.004, 1, 0.002),
      mats.darkSteel,
      o.x,
      o.y,
      o.deskTopZ + 0.002,
      'mouse-pad',
    )
    slab(parent, mats.black, o.x, o.y, o.deskTopZ + 0.001, 0.154, 0.164, 0.0025)
  }

  if (!high) {
    addMesh(
      parent,
      tierRoundedBoxGeometry(0.052, 0.088, 0.026, 1, 0.01),
      mats.rubber,
      o.x,
      o.y,
      padTopZ + 0.013,
      'mouse',
    )
    return
  }

  // Lower black optical base skirt + subtle rear PTFE glide strip.
  addMesh(
    parent,
    tierRoundedBoxGeometry(0.054, 0.094, 0.008, 1, 0.004),
    mats.black,
    o.x,
    o.y,
    padTopZ + 0.004,
    'mouse-base',
  )

  // Arched rear palm-rest dome (tilted slightly down toward the nose).
  const palm = addMesh(
    parent,
    tierRoundedBoxGeometry(0.056, 0.062, 0.024, 1, 0.011),
    mats.rubber,
    o.x,
    o.y - n * 0.015,
    padTopZ + 0.017,
    'mouse',
  )
  palm.rotation.x = -n * 0.12

  // Split left and right primary click buttons with crisp center parting seam.
  for (const bx of [-0.0135, 0.0135]) {
    const btn = addMesh(
      parent,
      tierRoundedBoxGeometry(0.0245, 0.042, 0.013, 1, 0.005),
      mats.rubber,
      o.x + bx,
      o.y + n * 0.025,
      padTopZ + 0.015,
      'mouse-button',
    )
    btn.rotation.x = n * 0.16
  }
  // Center recessed scroll-wheel well + brow seam between buttons and palm.
  slab(parent, mats.black, o.x, o.y + n * 0.024, padTopZ + 0.0205, 0.009, 0.038, 0.004)
  slab(parent, mats.black, o.x, o.y + n * 0.004, padTopZ + 0.0245, 0.052, 0.0025, 0.003)

  // Cylindrical rubberized scroll wheel with brushed-steel side rims.
  const wheelY = o.y + n * 0.026
  const wheelZ = padTopZ + 0.022
  const wheelGeo = tierCylinderGeometry(0.0068, 0.0068, 0.0052, 12)
  wheelGeo.rotateZ(Math.PI / 2)
  addMesh(parent, wheelGeo, mats.darkSteel, o.x, wheelY, wheelZ, 'mouse-wheel')
  for (const rx of [-0.003, 0.003]) {
    const rim = tierCylinderGeometry(0.0062, 0.0062, 0.001, 12)
    rim.rotateZ(Math.PI / 2)
    addMesh(parent, rim, mats.steel, o.x + rx, wheelY, wheelZ)
  }
  // Tiny DPI switch pill behind the scroll wheel.
  slab(parent, mats.darkSteel, o.x, o.y + n * 0.011, padTopZ + 0.0255, 0.0055, 0.009, 0.003)

  // Textured side thumb grip & twin forward/back thumb navigation buttons.
  const thumbSide = n < 0 ? -1 : 1
  slab(parent, mats.black, o.x + thumbSide * 0.0275, o.y - n * 0.002, padTopZ + 0.012, 0.003, 0.044, 0.009)
  for (const dy of [-0.007, 0.009]) {
    slab(parent, mats.darkSteel, o.x + thumbSide * 0.0288, o.y + n * dy, padTopZ + 0.0185, 0.003, 0.012, 0.004)
  }

  // Molded front strain-relief boot + routed USB cable into desktop grommet.
  const boot = tierCylinderGeometry(0.0035, 0.005, 0.014, 8)
  addMesh(parent, boot, mats.black, o.x, o.y + n * 0.051, padTopZ + 0.0075)
  const midY = (o.y + o.grommetY) * 0.5
  cable(
    parent,
    mats.black,
    [
      [o.x, o.y + n * 0.056, padTopZ + 0.006],
      [(o.x + o.grommetX) * 0.5, midY, o.deskTopZ + 0.005],
      [o.grommetX, o.grommetY - n * 0.03, o.deskTopZ + 0.005],
      [o.grommetX, o.grommetY, o.deskTopZ - 0.004],
    ],
    0.0028,
    'mouse-cable',
  )
}

/** Control-room workstation, with the chair tucked into its own cell (§5.7). */
export class DeskModel extends PieceBuilder {
  readonly kind = 'desk'
  build(mod: Extract<Module, { type: 'desk' }>): THREE.Group {
    if (mod.cfg.variant === 'screening') return this.buildScreeningDesk(mod)
    const g = new THREE.Group(), mats = this.ctx.mats
    const high = isHighDetail()
    const low = isLowDetail()

    // Desktop with chamfered front edge, structural steel underframe, and cable grommets.
    deskBox(g, mats.white, 0, -0.18, 0.74, 0.98, 0.6, 0.042, 'desktop')
    if (high) {
      slab(g, mats.darkSteel, 0, -0.18, 0.71, 0.94, 0.56, 0.016).name = 'desk-underframe'
      // Front and rear steel apron beams with corner mounting bolts.
      for (const y of [-0.455, 0.095]) {
        slab(g, mats.darkSteel, 0, y, 0.695, 0.84, 0.022, 0.032)
        for (const x of [-0.39, 0.39]) bolt(g, mats.steel, x, y + (y > 0 ? 0.012 : -0.012), 0.695, 'y', 0.005)
      }
      grommet(g, mats, -0.26, -0.37, 0.761)
      grommet(g, mats, 0.26, -0.37, 0.761)
    }

    // End panels with leveling glides and L-bracket bolts; knee space stays open on the chair side.
    for (const x of [-0.44, 0.44]) {
      const sign = Math.sign(x)
      deskBox(g, mats.white, x, -0.2, 0.37, 0.052, 0.52, 0.69, 'desk-end-panel')
      if (high) {
        slab(g, mats.darkSteel, x, -0.2, 0.028, 0.062, 0.50, 0.018)
        for (const fy of [-0.41, 0.01]) levelingFoot(g, mats, x, fy)
        // Exposed stainless structural bolts on the inner/outer panel joints.
        for (const bz of [0.12, 0.66]) {
          bolt(g, mats.steel, x + sign * 0.028, -0.42, bz, 'x', 0.0055)
          bolt(g, mats.steel, x + sign * 0.028, 0.02, bz, 'x', 0.0055)
        }
      }
    }

    // Modesty panel + under-desk steel cable tray & power strip.
    deskBox(g, mats.darkSteel, 0, -0.43, 0.43, 0.84, 0.024, 0.42, 'modesty-panel')
    if (high) {
      // Four steel mounting L-brackets + bolts securing the modesty panel to the end panels.
      for (const x of [-0.405, 0.405]) {
        for (const z of [0.27, 0.58]) {
          slab(g, mats.darkSteel, x, -0.414, z, 0.024, 0.028, 0.034)
          bolt(g, mats.steel, x, -0.399, z, 'y', 0.005)
        }
      }
      // Under-desk steel cable trough.
      slab(g, mats.darkSteel, 0, -0.375, 0.585, 0.76, 0.085, 0.012).name = 'cable-tray'
      slab(g, mats.darkSteel, 0, -0.334, 0.608, 0.76, 0.012, 0.058)
      // Surge-protector power strip seated inside the trough.
      slab(g, mats.black, 0.04, -0.375, 0.604, 0.28, 0.052, 0.026).name = 'power-strip'
      for (let i = 0; i < 4; i++) {
        slab(g, mats.darkSteel, -0.05 + i * 0.052, -0.375, 0.619, 0.028, 0.026, 0.004)
      }
      slab(g, mats.exitRed, 0.155, -0.375, 0.619, 0.016, 0.012, 0.005)
      // Mains power cord dropping from power strip down the rear leg to the floor.
      cable(
        g,
        mats.black,
        [
          [0.18, -0.375, 0.604],
          [0.34, -0.39, 0.56],
          [0.40, -0.41, 0.34],
          [0.41, -0.41, 0.04],
        ],
        0.005,
        'mains-power-cable',
      )
    }

    if (!low) {
      slab(g, mats.white, -0.325, -0.22, 0.52, 0.16, 0.36, 0.37).name = 'drawer-pedestal'
      if (high) {
        // Drawer front reveal seams, brushed stainless U-bar pulls, and top cam lock.
        for (const z of [0.345, 0.515, 0.685]) {
          slab(g, mats.black, -0.325, -0.039, z, 0.154, 0.004, 0.005)
        }
        for (const z of [0.43, 0.60]) drawerPull(g, mats, -0.325, -0.039, z, 0.072, 1)
        const lock = tierCylinderGeometry(0.008, 0.008, 0.008, 10)
        addMesh(g, lock, mats.steel, -0.268, -0.038, 0.652, 'drawer-lock')
      }
      // Rear privacy/cable partition pushed cleanly to the back edge with steel C-clamps.
      slab(g, mats.darkSteel, 0, -0.455, 0.89, 0.84, 0.03, 0.24).name = 'cable-partition'
      if (high) {
        for (const x of [-0.34, 0.34]) {
          slab(g, mats.steel, x, -0.455, 0.775, 0.034, 0.048, 0.026)
          bolt(g, mats.steel, x, -0.43, 0.775, 'y', 0.0045)
        }
      }
    }

    // Dual widescreen monitors shifted slightly toward the rear so the keyboard & operator shift forward.
    const deskSeed = hashString(`${mod.id}:${mod.x}:${mod.y}:${mod.z}`)
    for (let mi = 0; mi < 2; mi++) {
      const x = mi === 0 ? -0.225 : 0.225
      const gx = x < 0 ? -0.26 : 0.26
      buildMonitor(g, mats, {
        x,
        y: -0.335,
        deskTopZ: 0.761,
        centerZ: DESK_HEIGHT - 0.135,
        width: 0.42,
        height: 0.27,
        baseW: 0.20,
        baseD: 0.125,
        frontSign: 1,
        grommetX: gx,
        grommetY: -0.37,
        trayX: gx * 0.55,
        trayY: -0.375,
        trayZ: 0.615,
        screenTile: pickDeskScreenTile(deskSeed, mi),
      })
    }

    // Keyboard, mouse, mousepad, and paperwork shifted forward (+0.16 m toward rear of desk)
    // so the seated operator sits cleanly inside the chair with hands over the keys.
    if (!low) {
      const kbY = -0.14
      slab(g, mats.rubber, -0.07, kbY, 0.772, 0.31, 0.115, 0.02).name = 'keyboard'
      if (high) {
        for (let row = 0; row < 4; row++) {
          slab(g, mats.darkSteel, -0.07, kbY - 0.036 + row * 0.024, 0.784, 0.278, 0.014, 0.005)
        }
        // Keyboard status LEDs and USB cable routed into the left grommet.
        slab(g, mats.green, -0.20, kbY - 0.048, 0.783, 0.016, 0.006, 0.003)
        cable(
          g,
          mats.black,
          [
            [-0.12, kbY - 0.058, 0.771],
            [-0.18, -0.26, 0.768],
            [-0.25, -0.34, 0.768],
            [-0.26, -0.37, 0.758],
          ],
          0.0032,
          'keyboard-cable',
        )
      }
      buildMouse(g, mats, {
        x: 0.22,
        y: kbY,
        deskTopZ: 0.761,
        noseSign: -1,
        grommetX: 0.26,
        grommetY: -0.37,
      })
      if (high) {
        // Paperwork stack + metal clip + pen.
        slab(g, mats.white, -0.34, kbY + 0.01, 0.764, 0.14, 0.16, 0.006).name = 'paperwork'
        slab(g, mats.steel, -0.34, kbY - 0.062, 0.769, 0.045, 0.014, 0.004)
        const pen = tierCylinderGeometry(0.004, 0.004, 0.11, 6)
        const penMesh = addMesh(g, pen, mats.darkSteel, -0.295, kbY + 0.02, 0.771)
        penMesh.rotation.z = 0.22
      }
    }

    const chair = officeChair(mats)
    chair.position.y = 0.265
    g.add(chair)
    // Default approach is −y, matching other floor furniture and the rail preview.
    g.rotation.z = Math.PI
    const placed = new THREE.Group()
    placed.add(g)
    return placeLocal(placed, mod)
  }

  private buildScreeningDesk(mod: Extract<Module, { type: 'desk' }>): THREE.Group {
    const g = new THREE.Group(), mats = this.ctx.mats
    const high = isHighDetail()
    const low = isLowDetail()

    // Brushed stainless worktop + structural steel underframe.
    deskBox(g, mats.steel, 1, 0.15, 0.755, 2.94, 0.67, 0.05, 'screening-worktop')
    if (high) {
      slab(g, mats.darkSteel, 1, 0.15, 0.712, 2.90, 0.62, 0.04)
      grommet(g, mats, 1.48, 0.36, 0.781)
      // Underframe perimeter bolts.
      for (const x of [-0.25, 0.45, 1.15, 1.85]) {
        bolt(g, mats.steel, x, -0.162, 0.712, 'y', 0.0055)
      }
    }
    deskBox(g, mats.white, 1, 0.438, 0.412, 2.84, 0.05, 0.57, 'modesty-panel')
    for (const x of [-0.385, 2.385]) {
      const sign = x < 1 ? -1 : 1
      deskBox(g, mats.white, x, 0.15, 0.37, 0.085, 0.60, 0.66, 'desk-end-panel')
      if (high) {
        slab(g, mats.darkSteel, x, 0.15, 0.025, 0.10, 0.62, 0.025)
        for (const fy of [-0.11, 0.41]) levelingFoot(g, mats, x, fy)
        for (const bz of [0.14, 0.64]) {
          bolt(g, mats.steel, x + sign * 0.044, -0.10, bz, 'x', 0.0055)
          bolt(g, mats.steel, x + sign * 0.044, 0.40, bz, 'x', 0.0055)
        }
      }
    }

    // Under-desk cable tray & power strip behind the operator knee bay.
    if (high) {
      slab(g, mats.darkSteel, 1.34, 0.36, 0.60, 0.72, 0.08, 0.012).name = 'cable-tray'
      slab(g, mats.black, 1.34, 0.36, 0.62, 0.24, 0.048, 0.024).name = 'power-strip'
      slab(g, mats.exitRed, 1.44, 0.36, 0.634, 0.016, 0.012, 0.004)
    }

    // Right-hand tray storage cabinet with drawer seams, stainless pulls, and top lock.
    deskBox(g, mats.white, 2.10, 0.15, 0.365, 0.47, 0.57, 0.65, 'tray-cabinet')
    if (high) {
      for (const z of [0.22, 0.41, 0.60]) {
        slab(g, mats.black, 2.10, -0.137, z, 0.44, 0.006, 0.006)
        drawerPull(g, mats, 2.10, -0.137, z + 0.045, 0.125, -1)
      }
      const lock = tierCylinderGeometry(0.009, 0.009, 0.008, 10)
      addMesh(g, lock, mats.steel, 2.28, -0.137, 0.66, 'drawer-lock')
    }

    // Keep one end open for bags. Low rails define the shallow return tray.
    if (!low) {
      for (const x of [-0.30, 0.60]) {
        slab(g, mats.steel, x, 0.20, 0.804, 0.025, 0.50, 0.048)
        if (high) {
          for (const ry of [-0.02, 0.42]) bolt(g, mats.steel, x, ry, 0.829, 'z', 0.005)
        }
      }
      slab(g, mats.steel, 0.15, 0.441, 0.804, 0.90, 0.025, 0.048)
    }

    // Inspection monitor shifted slightly back so the keyboard & operator shift forward.
    const screenSeed = hashString(`${mod.id}:${mod.x}:${mod.y}:${mod.z}`)
    buildMonitor(g, mats, {
      x: 1.34,
      y: 0.34,
      deskTopZ: 0.78,
      centerZ: 1.05,
      width: 0.49,
      height: 0.30,
      baseW: 0.28,
      baseD: 0.16,
      frontSign: -1,
      grommetX: 1.48,
      grommetY: 0.36,
      trayX: 1.40,
      trayY: 0.36,
      trayZ: 0.625,
      screenTile: pickDeskScreenTile(screenSeed, 0),
    })

    // Keyboard & mouse shifted forward (+0.155 m) so the seated operator clears the chair back.
    if (!low) {
      const kbY = 0.135
      slab(g, mats.rubber, 1.32, kbY, 0.793, 0.34, 0.13, 0.024).name = 'keyboard'
      if (high) {
        for (let row = 0; row < 4; row++) {
          slab(g, mats.darkSteel, 1.32, kbY - 0.038 + row * 0.025, 0.807, 0.30, 0.015, 0.005)
        }
        slab(g, mats.green, 1.46, kbY + 0.048, 0.806, 0.016, 0.006, 0.003)
        cable(
          g,
          mats.black,
          [
            [1.38, kbY + 0.066, 0.79],
            [1.44, 0.26, 0.786],
            [1.48, 0.36, 0.778],
          ],
          0.0035,
          'keyboard-cable',
        )
      }
      buildMouse(g, mats, {
        x: 1.60,
        y: kbY + 0.005,
        deskTopZ: 0.78,
        noseSign: 1,
        grommetX: 1.48,
        grommetY: 0.36,
      })
    }

    const chair = officeChair(mats)
    chair.position.set(1.34, -0.267, 0)
    chair.rotation.z = Math.PI
    g.add(chair)
    return placeLocal(g, mod)
  }
}
