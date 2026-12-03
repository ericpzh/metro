// Turnstile (闸机) housings and opposing retracting leaves — GAME-SPEC.md §5.2; extended for 12-city styles.

import * as THREE from 'three'
import { C, PieceBuilder, ownedMaterial, slab, plate, plateOf, prism, placeLocal, drawFence, fencePost } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import { gateStyleFor } from '../../../sim/cityStyles.ts'
import {
  gateUsesPrimaryLine,
  primaryStationLineHex,
  resolveGatePalette,
  type GateAccentKind,
} from '../../../sim/concourseEquipmentStyles.ts'
import { gateHasLane, gateSolidFaces } from '../../../sim/gates.ts'
import { rotateLocal } from '../../../sim/track.ts'
import type { Module } from '../../../sim/types.ts'
import { boxModelDetail, omitModelDetail, setModelDetail } from '../../modelDetail.ts'

/* ------------------------------------------------------------------ gate */

const GATE_W = 0.30
const GATE_D = 0.9
const GATE_PLINTH_H = 0.08
const GATE_BODY_TOP = 0.62
const GATE_SHOULDER = 0.80
const GATE_H = 1.02
// The older reader keeps the reference's shoulder angle, cut shorter: the same
// 0.33 inset over the original 0.45 rise, so the crown lands wider and lower.
const GATE_SHOULDER_TILT = Math.atan(0.33 / 0.45)
/** The machine's depth at a height up in the tapered head. */
function gateDepthAt(z: number): number {
  return GATE_D - 2 * (z - GATE_SHOULDER) * Math.tan(GATE_SHOULDER_TILT)
}

/** Add lightweight photo-verified city trim/LED/terminal accents strictly within the cabinet envelope (`z <= 1.295`). */
function addCityGateAccents(
  g: THREE.Group,
  accent: GateAccentKind,
  cx: number,
  lineHex: string,
  painted: (hex: string, roughness?: number, metalness?: number) => THREE.MeshStandardMaterial,
  unlit: (hex: string) => THREE.MeshBasicMaterial,
  blackMat: THREE.Material,
): void {
  if (accent === 'none') return
  const mark = (mesh: THREE.Mesh, name: string): THREE.Mesh => {
    mesh.name = name
    omitModelDetail(mesh, true)
    return mesh
  }
  const addBox = (mat: THREE.Material, x: number, y: number, z: number, w: number, d: number, h: number, name = 'gate-city-accent') =>
    mark(slab(g, mat, x, y, z, w, d, h), name)

  switch (accent) {
    case 'shenzhen-qr-box':
      for (const fy of [-1, 1] as const) {
        addBox(blackMat, cx, fy * 0.464, 0.70, 0.115, 0.022, 0.085)
        addBox(unlit('#f8fafc'), cx, fy * 0.476, 0.70, 0.078, 0.006, 0.052)
      }
      break
    case 'shenzhen-green-wrap':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#1ea846', 0.42, 0.08), cx, fy * 0.454, 0.21, 0.24, 0.012, 0.24)
        addBox(painted('#1ea846', 0.42, 0.08), cx, fy * 0.454, 0.70, 0.24, 0.012, 0.26)
        addBox(blackMat, cx, fy * 0.464, 0.76, 0.12, 0.020, 0.085)
        addBox(unlit('#f8fafc'), cx, fy * 0.475, 0.76, 0.082, 0.006, 0.054)
      }
      break
    case 'shanghai-amber-strip':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#e8ac14', 0.4, 0.08), cx, fy * 0.456, 0.60, 0.14, 0.012, 0.052)
        addBox(unlit('#1ef562'), cx, fy * 0.456, 0.21, 0.028, 0.012, 0.20)
      }
      break
    case 'shanghai-vertical-led':
      for (const fy of [-1, 1] as const) {
        addBox(unlit('#1ef562'), cx, fy * 0.456, 0.21, 0.032, 0.014, 0.24, 'gate-city-led')
        addBox(unlit('#1ef060'), cx, fy * 0.456, 0.64, 0.11, 0.014, 0.022, 'gate-city-led')
        addBox(blackMat, cx, fy * 0.457, 0.77, 0.11, 0.016, 0.08)
        addBox(unlit('#f0eef0'), cx, fy * 0.466, 0.77, 0.072, 0.006, 0.05)
      }
      break
    case 'beijing-yellow-hood':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#f5c216', 0.4, 0.08), cx, fy * 0.462, 0.70, 0.165, 0.030, 0.11)
        addBox(blackMat, cx, fy * 0.476, 0.70, 0.10, 0.008, 0.062)
      }
      break
    case 'beijing-yellow-stripe':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#f4c826', 0.38, 0.08), cx, fy * 0.456, 0.84, 0.28, 0.016, 0.048)
      }
      addBox(unlit('#e8eef4'), cx, 0, 1.255, 0.14, 0.10, 0.016, 'gate-city-led')
      break
    case 'chengdu-sunbird-ring':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#ea8020', 0.42, 0.08), cx, fy * 0.458, 0.70, 0.14, 0.020, 0.074)
      }
      break
    case 'chengdu-top-led':
      addBox(unlit('#e4e8ec'), cx, 0, 1.255, 0.18, 0.12, 0.016, 'gate-city-led')
      for (const fy of [-1, 1] as const) {
        addBox(painted('#f5c418', 0.36, 0.1), cx, fy * 0.456, 0.74, 0.12, 0.014, 0.12)
        addBox(blackMat, cx, fy * 0.464, 0.74, 0.072, 0.006, 0.072)
      }
      break
    case 'chongqing-sky-accent':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#2793d8', 0.38, 0.08), cx, fy * 0.458, 0.71, 0.16, 0.020, 0.095)
        addBox(painted('#e2a41e', 0.42, 0.08), cx, fy * 0.456, 0.62, 0.12, 0.016, 0.032)
      }
      break
    case 'chongqing-crt-green':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#0fa67e', 0.42, 0.08), cx, fy * 0.454, 0.21, 0.24, 0.012, 0.24)
        addBox(painted('#0fa67e', 0.42, 0.08), cx, fy * 0.454, 0.69, 0.24, 0.012, 0.24)
        addBox(unlit('#1ee85a'), cx, fy * 0.458, 0.84, 0.25, 0.018, 0.036, 'gate-city-led')
      }
      break
    case 'wuhan-yellow-qr':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#e6d624', 0.38, 0.06), cx, fy * 0.462, 0.71, 0.155, 0.028, 0.112)
        addBox(unlit('#f8fff0'), cx, fy * 0.476, 0.71, 0.10, 0.008, 0.072, 'gate-city-led')
      }
      break
    case 'nanjing-yellow-deck':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#e0cc22', 0.42, 0.06), cx, fy * 0.456, 0.72, 0.20, 0.014, 0.13)
        addBox(painted('#1e2e58', 0.35, 0.08), cx, fy * 0.463, 0.755, 0.14, 0.008, 0.042)
      }
      break
    case 'tianjin-crimson-band':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#b61e2e', 0.42, 0.08), cx, fy * 0.456, 0.59, 0.24, 0.014, 0.07)
      }
      break
    case 'tianjin-cobalt-vermilion':
      addBox(painted('#2a64ad', 0.4, 0.1), cx, 0, 1.255, 0.24, 0.12, 0.022)
      for (const fy of [-1, 1] as const) {
        addBox(painted('#de3128', 0.42, 0.08), cx, fy * 0.454, 0.21, 0.24, 0.012, 0.24)
        addBox(painted('#de3128', 0.42, 0.08), cx, fy * 0.454, 0.70, 0.24, 0.012, 0.26)
      }
      break
    case 'hangzhou-alipay-wrap':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#108ee9', 0.4, 0.08), cx, fy * 0.454, 0.21, 0.24, 0.012, 0.24)
        addBox(painted('#c82e3a', 0.4, 0.08), cx, fy * 0.460, 0.70, 0.15, 0.024, 0.10)
      }
      break
    case 'hangzhou-green-pill':
      for (const fy of [-1, 1] as const) {
        addBox(unlit('#24f06a'), cx, fy * 0.456, 0.68, 0.15, 0.016, 0.036, 'gate-city-led')
        addBox(unlit('#24f06a'), cx, fy * 0.456, 0.24, 0.05, 0.014, 0.05, 'gate-city-led')
      }
      break
    case 'xian-crimson-spine':
      addBox(painted('#d61c1c', 0.4, 0.08), cx, 0, 1.028, 0.075, 0.52, 0.014)
      for (const fy of [-1, 1] as const) {
        addBox(painted('#246b48', 0.42, 0.08), cx, fy * 0.458, 0.68, 0.14, 0.018, 0.07)
      }
      break
    case 'xian-facial-tablet':
      addBox(painted('#d0d5da', 0.32, 0.35), cx, 0, 1.256, 0.125, 0.024, 0.084, 'gate-facial-tablet')
      for (const fy of [-1, 1] as const) {
        addBox(unlit('#58b8f2'), cx, fy * 0.014, 1.264, 0.102, 0.006, 0.056, 'gate-facial-screen')
        addBox(painted('#1a68e8', 0.38, 0.08), cx, fy * 0.458, 0.74, 0.14, 0.018, 0.09)
      }
      break
    case 'zhengzhou-blue-collar':
      for (const fy of [-1, 1] as const) {
        addBox(painted('#2b5ea8', 0.4, 0.1), cx, fy * 0.458, 0.70, 0.16, 0.022, 0.10)
        addBox(painted('#e07828', 0.4, 0.08), cx, fy * 0.464, 0.77, 0.11, 0.012, 0.028)
      }
      break
    case 'zhengzhou-facial-tablet':
      addBox(blackMat, cx, 0, 1.256, 0.125, 0.024, 0.082, 'gate-facial-tablet')
      for (const fy of [-1, 1] as const) {
        addBox(unlit('#58b8f2'), cx, fy * 0.014, 1.264, 0.102, 0.006, 0.054, 'gate-facial-screen')
        addBox(painted(lineHex, 0.42, 0.1), cx, fy * 0.454, 0.70, 0.24, 0.012, 0.24)
      }
      break
  }
}

// §5.2: the cabinet hugs the cell edge; the two leaves meet inside its lane.
function buildGate(ctx: ModuleContext, mod: Extract<Module, { type: 'gate' }>): THREE.Group {
  const mats = ctx.mats
  const lane = gateHasLane(mod)
  const modern = mod.cfg.variant === 'new'
  const variant = modern ? 'new' : 'old'
  const city = gateStyleFor(ctx.data?.cityStyle)
  const isGuangzhou = city === 'guangzhou'
  const lineHex = primaryStationLineHex(ctx.data)
  const pal = resolveGatePalette(city, variant, lineHex)

  const stdCache = new Map<string, THREE.MeshStandardMaterial>()
  const painted = (hex: string, roughness = 0.42, metalness = 0.1): THREE.MeshStandardMaterial => {
    const key = `${hex}|${roughness}|${metalness}`
    let m = stdCache.get(key)
    if (!m) {
      m = ownedMaterial(ctx, new THREE.MeshStandardMaterial({ color: hex, roughness, metalness }))
      stdCache.set(key, m)
    }
    return m
  }
  const basicCache = new Map<string, THREE.MeshBasicMaterial>()
  const unlit = (hex: string): THREE.MeshBasicMaterial => {
    let m = basicCache.get(hex)
    if (!m) {
      m = ownedMaterial(ctx, new THREE.MeshBasicMaterial({ color: hex }))
      basicCache.set(hex, m)
    }
    return m
  }

  // Keep Guangzhou byte-identical to its original exported palette materials.
  const bodyMat = isGuangzhou || !pal.bodyHex ? mats.steel : painted(pal.bodyHex, 0.38, 0.12)
  const beltMat = isGuangzhou ? (modern ? mats.blue : mats.gateNavy) : painted(pal.beltHex, 0.42, 0.12)
  const headMat = isGuangzhou
    ? (modern ? mats.steel : mats.gateNavy)
    : (pal.headHex ? painted(pal.headHex, 0.4, 0.12) : mats.steel)
  const capMat = isGuangzhou
    ? (modern ? mats.blue : mats.darkSteel)
    : painted(pal.capHex, 0.42, 0.14)
  const readerMat = isGuangzhou ? mats.blue : painted(pal.readerHex, 0.4, 0.08)
  const stickerMat = isGuangzhou ? mats.white : painted(pal.stickerHex, 0.42, 0.06)
  const lcdMat = isGuangzhou ? mats.trainGlass : painted(pal.lcdHex, 0.2, 0.15)

  const g = new THREE.Group()
  const cx = -(0.5 - GATE_W / 2)
  const inner = -(0.5 - GATE_W)
  const front = GATE_D / 2
  const capBase = GATE_H - 0.04
  const headFront = gateDepthAt(capBase) / 2
  const topFront = gateDepthAt(GATE_H) / 2
  slab(g, mats.darkSteel, cx, 0, GATE_PLINTH_H / 2, GATE_W - 0.02, GATE_D - 0.03, GATE_PLINTH_H).name = 'gate-plinth'
  if (modern) {
    // Rounded stainless (or Xi'an scarlet-wrapped) ends, continuous belt, and a long reader ramp.
    const shape = new THREE.Shape()
    const x0 = cx - GATE_W / 2, x1 = cx + GATE_W / 2
    const y0 = -front, y1 = front, r = 0.075
    shape.moveTo(x0 + r, y0)
    shape.lineTo(x1 - r, y0); shape.quadraticCurveTo(x1, y0, x1, y0 + r)
    shape.lineTo(x1, y1 - r); shape.quadraticCurveTo(x1, y1, x1 - r, y1)
    shape.lineTo(x0 + r, y1); shape.quadraticCurveTo(x0, y1, x0, y1 - r)
    shape.lineTo(x0, y0 + r); shape.quadraticCurveTo(x0, y0, x0 + r, y0)
    const body = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.80, bevelEnabled: false, curveSegments: 8 }), bodyMat)
    body.position.z = GATE_PLINTH_H
    boxModelDetail(body)
    body.name = 'gate-body'; g.add(body)
    slab(g, beltMat, cx, 0, 0.90, GATE_W, GATE_D - 0.02, 0.045).name = 'gate-belt'
    const hood = prism(g, headMat, GATE_W, -front + 0.02, front - 0.02, -0.13, 0.13, 0.923, 1.12)
    hood.position.x = cx
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, GATE_W * 0.94, 24), headMat)
    crown.rotation.z = Math.PI / 2
    setModelDetail(crown, new THREE.CylinderGeometry(0.13, 0.13, GATE_W * 0.94, 3))
    crown.position.set(cx, 0, 1.12)
    g.add(crown)
    for (const x of [cx - GATE_W / 2 + 0.004, cx + GATE_W / 2 - 0.004]) {
      const end = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.006, 24), capMat)
      end.rotation.z = Math.PI / 2
      end.position.set(x, 0, 1.12)
      omitModelDetail(end)
      g.add(end)
    }
  } else {
    slab(g, bodyMat, cx, 0, (GATE_PLINTH_H + GATE_BODY_TOP) / 2, GATE_W, GATE_D, GATE_BODY_TOP - GATE_PLINTH_H).name = 'gate-body'
    slab(g, beltMat, cx, 0, (GATE_BODY_TOP + GATE_SHOULDER) / 2, GATE_W, GATE_D, GATE_SHOULDER - GATE_BODY_TOP).name = 'gate-belt'
    const head = prism(g, headMat, GATE_W, -front, front, -headFront, headFront, GATE_SHOULDER, capBase)
    head.position.x = cx
    const cap = prism(g, capMat, GATE_W * 0.94, -headFront * 0.94, headFront * 0.94, -topFront, topFront, capBase, GATE_H)
    cap.position.x = cx
    omitModelDetail(cap)
  }
  for (const [fy, yaw] of [
    [-1, 0],
    [1, Math.PI],
  ] as const) {
    // `at(d, depth)` stands `d` off a face, outward, on this face.
    const at = (d: number, depth = GATE_D): number => fy * (depth / 2 + d)
    if (modern) {
      const tilt = Math.atan((front - 0.02 - 0.13) / (1.12 - 0.923))
      const panel = plate(g, mats.black, 0.235, 0.35, cx, fy * 0.292, 1.025, yaw, tilt)
      panel.renderOrder = 1
      plate(g, lcdMat, 0.17, 0.09, cx, fy * 0.235, 1.067, yaw, tilt)
      plate(g, readerMat, 0.13, 0.065, cx, fy * 0.337, 1.00, yaw, tilt)
      plate(g, stickerMat, 0.11, 0.035, cx, fy * 0.390, 0.965, yaw, tilt)
      plate(g, mats.black, 0.14, 0.055, cx, fy * 0.125, 1.17, yaw, 25 * Math.PI / 180)
    } else {
      // All reader details follow the fascia plane, rather than standing on
      // the vertical front. The NFC circle is printed ink, not a raised button.
      const onSlope = (z: number, offset = 0.002) => fy * (gateDepthAt(z) / 2 + offset)
      const fascia = plate(g, headMat, 0.22, 0.18, cx, onSlope(0.89), 0.89, yaw, GATE_SHOULDER_TILT)
      fascia.name = 'old-reader-fascia'
      plate(g, mats.black, 0.18, 0.075, cx, onSlope(0.93, 0.004), 0.93, yaw, GATE_SHOULDER_TILT)
      plate(g, lcdMat, 0.15, 0.055, cx, onSlope(0.93, 0.005), 0.93, yaw, GATE_SHOULDER_TILT)
      const sticker = plateOf(g, new THREE.CircleGeometry(0.038, 32), stickerMat, cx, onSlope(0.845, 0.004), 0.845, yaw, GATE_SHOULDER_TILT)
      sticker.name = 'reader-sticker'
      setModelDetail(sticker, new THREE.CircleGeometry(0.038, 4))
      for (const radius of [0.014, 0.023]) {
        omitModelDetail(plateOf(g, new THREE.RingGeometry(radius, radius + 0.002, 32), headMat, cx, onSlope(0.845, 0.0045), 0.845, yaw, GATE_SHOULDER_TILT))
      }
      plate(g, headMat, 0.013, 0.015, cx, onSlope(0.845, 0.005), 0.845, yaw, GATE_SHOULDER_TILT)
      // QR/token reader below the sloped card reader, inset into its dark bezel.
      slab(g, mats.black, cx, at(0.005), 0.70, 0.11, 0.018, 0.08)
      plate(g, readerMat, 0.088, 0.058, cx, at(0.015), 0.70, yaw)
      plate(g, mats.white, 0.070, 0.044, cx, at(0.016), 0.70, yaw)
      plate(g, mats.black, 0.014, 0.014, cx, at(0.017), 0.70, yaw)
    }
    // Each approach face points diagonally down toward the lane beside it.
    slab(g, mats.black, cx, at(0.008), 0.44, 0.15, 0.024, 0.20)
    const allowed = lane && (mod.cfg.dir === 'both' || (fy === -1 ? mod.cfg.dir === 'in' : mod.cfg.dir === 'out'))
    const indicator = plate(g, allowed ? (fy === -1 ? mats.gatePanel : mats.gatePanelBack) : mats.gateCross, 0.13, 0.17, cx, at(0.022), 0.44, yaw)
    indicator.name = allowed ? 'entry-arrow' : 'no-entry-cross'
    indicator.renderOrder = 3
  }
  if (!isGuangzhou) addCityGateAccents(g, pal.accent, cx, lineHex, painted, unlit, mats.black)
  for (const mesh of g.children) if (mesh instanceof THREE.Mesh) {
    if (mesh.geometry instanceof THREE.BoxGeometry && mesh.name !== 'gate-body' && mesh.name !== 'gate-belt') omitModelDetail(mesh, true)
    if (mesh.geometry instanceof THREE.PlaneGeometry && mesh.geometry.parameters.width < .02 && mesh.geometry.parameters.height < .02) omitModelDetail(mesh)
  }
  if (lane) {
    const wings = new THREE.Group()
    wings.name = 'wing'
    g.add(wings)
    g.userData.wing = wings
    // The leaves are solid enamel (or translucent smoked/clear acrylic for Chengdu new / Nanjing / Zhengzhou new).
    const translucent = !isGuangzhou && pal.wingOpacity < 0.999
    const leafMat = ownedMaterial(
      ctx,
      isGuangzhou
        ? new THREE.MeshStandardMaterial({ color: C.gateRed, roughness: 0.35, metalness: 0.1, side: THREE.DoubleSide })
        : translucent
          ? new THREE.MeshStandardMaterial({
              color: pal.wingHex,
              roughness: 0.18,
              metalness: 0.05,
              transparent: true,
              opacity: pal.wingOpacity,
              depthWrite: false,
              side: THREE.DoubleSide,
            })
          : new THREE.MeshStandardMaterial({ color: pal.wingHex, roughness: 0.35, metalness: 0.1, side: THREE.DoubleSide }),
    )
    const fullW = (0.5 - inner) / 2
    for (const [edgeX, sign] of [[inner, 1], [0.5, -1]]) {
      // Fan-shaped flaps: broad curved top, short lower edge and an angled
      // free edge. Extrusion gives the same thin panel on both approach sides.
      const flap = new THREE.Shape()
      const w = fullW - 0.006
      flap.moveTo(0, -0.215)
      flap.lineTo(w * 0.40, -0.215)
      flap.quadraticCurveTo(w * 0.46, -0.205, w * 0.49, -0.16)
      flap.lineTo(w, 0.15)
      flap.quadraticCurveTo(w * 0.55, 0.24, 0, 0.205)
      flap.closePath()
      const geom = new THREE.ExtrudeGeometry(flap, { depth: 0.035, bevelEnabled: false, curveSegments: 12 })
      // Shape coordinates are (reach, height); the thin extrusion runs along y.
      const pos = geom.getAttribute('position')
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), height = pos.getY(i), thickness = pos.getZ(i)
        pos.setXYZ(i, sign * (x - fullW / 2), thickness - 0.0175, height)
      }
      geom.computeVertexNormals()
      const wing = new THREE.Mesh(geom, leafMat)
      wing.position.z = 0.64
      wings.add(wing)
      wing.name = sign === 1 ? 'left-leaf' : 'right-leaf'
      wing.userData = { fullW, edgeX, sign }
      const outline = new THREE.Shape([new THREE.Vector2(0, -.215), new THREE.Vector2(w * .4, -.215), new THREE.Vector2(w, .15), new THREE.Vector2(0, .205)])
      const simple = new THREE.ShapeGeometry(outline)
      const flat = simple.getAttribute('position')
      for (let i = 0; i < flat.count; i++) flat.setXYZ(i, sign * (flat.getX(i) - fullW / 2), 0, flat.getY(i))
      simple.computeVertexNormals()
      setModelDetail(wing, simple)
    }
    setGateWing(g, 0)
  } else {
    // Doorless: the lane's half is fence, so the barrier carries on through this
    // cell. The panel meets the neighbouring run at the cell edge — and caps
    // itself there when that neighbour is nothing at all — and a jamb post stands
    // where it leaves the machine.
    const [ox, oy] = rotateLocal(mod.rot, 1, 0)
    const carried = ctx.data.modules.some((m) => {
      if (m.z !== mod.z || m.x !== mod.x + ox || m.y !== mod.y + oy) return false
      if (m.type === 'fence') return true
      // `gateSolidFaces` reads the offset from the other gate back to this cell.
      return m.type === 'gate' && gateSolidFaces(m, -ox, -oy)
    })
    drawFence(
      g,
      mats,
      {
        x0: inner,
        x1: 0.5,
        y0: 0,
        y1: 0,
        capE: !carried,
        capW: false,
        capN: false,
        capS: false,
      },
      false,
    )
    fencePost(g, mats, inner, 0)
  }
  g.userData.gateCityStyle = city
  if (gateUsesPrimaryLine(city, variant)) g.userData.gateLineHex = lineHex
  return g
}

/** §5.2: opposing leaves retract into both sides of the passage. */
export function setGateWing(root: THREE.Object3D, open: number): void {
  const wings = root.userData.wing as THREE.Group | undefined
  if (!wings) return
  const t = Math.max(0, Math.min(1, open))
  for (const leaf of wings.children) {
    const { fullW, edgeX, sign } = leaf.userData
    const width = fullW * (1 - t) + 0.025 * t
    leaf.scale.x = width / fullW
    leaf.position.x = edgeX + sign * width / 2
  }
}

export class GateModel extends PieceBuilder {
  readonly kind = 'gate'
  build(mod: Extract<Module, { type: 'gate' }>): THREE.Group {
    return placeLocal(buildGate(this.ctx, mod), mod)
  }
}
