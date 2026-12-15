// Reference service counters (§5): white information island / glazed ticket kiosk.
import * as THREE from 'three'
import { isLowDetail, tierBoxGeometry, tierPanelGeometry } from '../tierGeometry.ts'
import { CEILING_MOUNT_CLEARANCE, PieceBuilder, slab } from '../PieceBuilder.ts'
import type { ModuleContext } from '../PieceBuilder.ts'
import { boothCounterFittings, boothGlassDecals } from './BoothFittings.ts'
import { BOOTH_PANE_LIFT, boothCounterPanels, boothGlazingShoe, cladBoothCounter } from './BoothCounterPanels.ts'
import { DisplayFrameHardware } from './DisplayFrameHardware.ts'
import {
  BOOTH_HEADER_BOTTOM,
  BOOTH_HEADER_TOP,
  boothHeaderHang,
} from '../../../sim/booths.ts'
import type { Module } from '../../../sim/types.ts'

function boothBox(
  parent: THREE.Object3D,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(tierBoxGeometry(sx, sy, sz), mat)
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}

/** Extrude an x/z profile inward along y for the accessible counter's sloped shoulders. */
function profile(g: THREE.Group, mat: THREE.Material, points: Array<[number, number]>, y: number, depth: number): void {
  const shape = new THREE.Shape()
  points.forEach(([x, z], i) => i ? shape.lineTo(x, z) : shape.moveTo(x, z))
  shape.closePath()
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 1 })
  geo.rotateX(Math.PI / 2)
  geo.translate(0, y + depth, 0)
  g.add(new THREE.Mesh(geo, mat))
}

function buildBooth(ctx: ModuleContext, mod: Extract<Module, { type: 'booth' }>): THREE.Group {
  const front = ((mod.cfg.front ?? 0) % 4 + 4) % 4
  const headerCeilings = mod.cfg.kind === 'info'
    ? boothHeaderHang(ctx.data.cells, ctx.data.modules, mod)
    : null
  if (front === 0) return buildBoothCanonical(ctx, mod, headerCeilings)
  const centerX = mod.x + mod.w / 2
  const centerY = mod.y + mod.h / 2
  const width = front % 2 ? mod.h : mod.w
  const height = front % 2 ? mod.w : mod.h
  const canonical = buildBoothCanonical(ctx, {
    ...mod,
    x: centerX - width / 2,
    y: centerY - height / 2,
    w: width,
    h: height,
  }, headerCeilings)
  canonical.position.set(-centerX, -centerY, 0)
  const oriented = new THREE.Group()
  oriented.position.set(centerX, centerY, 0)
  oriented.rotation.z = (front * Math.PI) / 2
  oriented.add(canonical)
  return oriented
}

function buildBoothCanonical(
  ctx: ModuleContext,
  mod: Extract<Module, { type: 'booth' }>,
  headerCeilings: readonly [number, number, number, number] | null,
): THREE.Group {
  const { mats } = ctx
  const g = new THREE.Group()
  const info = mod.cfg.kind === 'info'
  const x0 = mod.x, x1 = mod.x + mod.w
  const y0 = mod.y, y1 = mod.y + mod.h
  const z = mod.z + 1
  // Measure inward from the footprint; the overhead frame fits the existing 2.4 m envelope.
  const depth = Math.min(0.55, mod.w / 3, mod.h / 3)
  const cap = 0.08
  const top = info ? 1.02 : 0.96
  const a = x0 + depth, b = x1 - depth
  const mid = (a + b) / 2
  const staffEntry = mod.w >= 3 && mod.h >= 3 ? 0.9 : 0
  const counterInset = staffEntry ? 0.014 : 0
  const rear: [number, number][] = staffEntry ? [[a, mid - staffEntry / 2], [mid + staffEntry / 2, b]] : [[a, b]]
  // Side runs own the corners; the back and service face butt between them.
  if (info) {
    const laminate = staffEntry ? 0.04 : 0
    const fullH = top + cap - 0.11 - laminate
    const fullZ = z + 0.11 + fullH / 2
    const topZ = z + top + cap - laminate / 2
    for (const x of [x0 + depth / 2, x1 - depth / 2]) {
      boothBox(g, mats.white, x, (y0 + y1) / 2, fullZ, depth, mod.h, fullH)
      if (laminate) boothBox(g, mats.boothWorktop, x, (y0 + y1) / 2, topZ, depth, mod.h, laminate)
    }
    for (const [left, right] of rear) {
      boothBox(g, mats.white, (left + right) / 2, y1 - depth / 2, fullZ, right - left, depth, fullH)
      if (laminate) boothBox(g, mats.boothWorktop, (left + right) / 2, y1 - depth / 2, topZ, right - left, depth, laminate)
    }
    const lowWidth = Math.min(0.9, (b - a) * 0.36)
    const shoulder = Math.min(0.32, (b - a) * 0.16)
    const topLine: Array<[number, number]> = [
      [a, z + top + cap], [mid - lowWidth / 2 - shoulder, z + top + cap],
      [mid - lowWidth / 2, z + 0.72 + cap], [mid + lowWidth / 2, z + 0.72 + cap],
      [mid + lowWidth / 2 + shoulder, z + top + cap], [b, z + top + cap],
    ]
    const lowered: Array<[number, number]> = topLine.map(([x, h]) => [x, h - laminate])
    profile(g, mats.white, [[a, z + 0.11], [b, z + 0.11], ...[...lowered].reverse()], y0 + counterInset, depth - counterInset)
    if (laminate) profile(g, mats.boothWorktop, [...lowered, ...[...topLine].reverse()], y0 + counterInset, depth - counterInset)
  } else {
    const panels = boothCounterPanels(ctx)
    const clad = (x: number, y: number, bottom: number, fullTop: number, span: number, inset: number, alongY = false) =>
      cladBoothCounter(g, ctx, panels, x, y, z + bottom, z + fullTop, span, inset, alongY)
    for (const x of [x0 + depth / 2, x1 - depth / 2]) {
      clad(x, (y0 + y1) / 2, 0.11, top, mod.h, depth, true)
      clad(x, (y0 + y1) / 2, top, top + cap, mod.h, depth, true)
    }
    for (const [left, right] of rear) {
      clad((left + right) / 2, y1 - depth / 2, 0.11, top, right - left, depth)
      clad((left + right) / 2, y1 - depth / 2, top, top + cap, right - left, depth)
    }
    clad(mid, y0 + (depth + counterInset) / 2, 0.11, top, b - a, depth - counterInset)
    clad(mid, y0 + depth / 2, top, top + cap, b - a, depth)
  }
  // Recessed stainless kick strips sit below the cabinet panels, avoiding coplanar faces.
  const kick = info ? mats.steel : mats.darkSteel
  const kickDepth = 0.03
  boothBox(g, kick, mid, y0 + kickDepth / 2, z + 0.055, mod.w, kickDepth, 0.11)
  const rearKick: [number, number][] = staffEntry ? [[x0, mid - staffEntry / 2], [mid + staffEntry / 2, x1]] : [[x0, x1]]
  for (const [left, right] of rearKick) {
    boothBox(g, kick, (left + right) / 2, y1 - kickDepth / 2, z + 0.055, right - left, kickDepth, 0.11)
  }
  for (const x of [x0 + kickDepth / 2, x1 - kickDepth / 2]) {
    boothBox(g, kick, x, (y0 + y1) / 2, z + 0.055, kickDepth, mod.h - 2 * kickDepth, 0.11)
  }
  const low = isLowDetail()
  const headerBottom = BOOTH_HEADER_BOTTOM
  const headerTop = BOOTH_HEADER_TOP
  if (info) {
    // Only generate the info overhead canopy when a real ceiling sits within 3 m above it,
    // hanging the rectangular frame by four corner rods from that ceiling.
    if (headerCeilings) {
      const fasciaBottom = headerBottom + 0.045
      for (const x of [x0 + 0.09, x1 - 0.09]) {
        boothBox(g, mats.darkSteel, x, (y0 + y1) / 2, z + (fasciaBottom + headerTop) / 2, 0.18, mod.h, headerTop - fasciaBottom)
        boothBox(g, mats.white, x, (y0 + y1) / 2, z + headerBottom + 0.015, 0.18, mod.h, 0.03)
        boothBox(g, mats.gateRed, x, (y0 + y1) / 2, z + headerBottom + 0.0375, 0.18, mod.h, 0.015)
      }
      for (const y of [y0 + 0.098, y1 - 0.098]) {
        boothBox(g, mats.darkSteel, mid, y, z + (fasciaBottom + headerTop) / 2, mod.w - 0.36, 0.18, headerTop - fasciaBottom)
        boothBox(g, mats.white, mid, y, z + headerBottom + 0.015, mod.w - 0.36, 0.18, 0.03)
        boothBox(g, mats.gateRed, mid, y, z + headerBottom + 0.0375, mod.w - 0.36, 0.18, 0.015)
      }
      for (const y of [y0 + 0.1, y1 - 0.1]) {
        boothBox(g, mats.headlight, mid, y, z + headerBottom - 0.015, mod.w - 0.36, 0.12, 0.03)
      }
      for (const x of [x0 + 0.1, x1 - 0.1]) {
        boothBox(g, mats.headlight, x, (y0 + y1) / 2, z + headerBottom - 0.015, 0.12, mod.h - 0.36, 0.03)
      }
      const corners: ReadonlyArray<readonly [number, number]> = [
        [x0 + 0.09, y0 + 0.098],
        [x1 - 0.09, y0 + 0.098],
        [x0 + 0.09, y1 - 0.098],
        [x1 - 0.09, y1 - 0.098],
      ]
      const rodHw = new DisplayFrameHardware()
      for (let i = 0; i < corners.length; i++) {
        const [rx, ry] = corners[i]!
        const ceilLocal = headerCeilings[i]! - z
        const drop = Math.max(0, ceilLocal - headerTop)
        if (drop > 0.04) {
          const rodH = drop - 0.04
          const rodGeo = low
            ? new THREE.CylinderGeometry(0.025, 0.025, rodH, 3, 1, true).rotateX(Math.PI / 2)
            : new THREE.BoxGeometry(0.05, 0.05, rodH)
          const rod = new THREE.Mesh(rodGeo, mats.steel)
          rod.position.set(rx, ry, z + headerTop + rodH / 2)
          rod.name = 'booth-suspension-rod'
          g.add(rod)
          if (!low) {
            const plateH = 0.04 - CEILING_MOUNT_CLEARANCE
            const plateMesh = slab(g, mats.darkSteel, rx, ry, z + ceilLocal - CEILING_MOUNT_CLEARANCE - plateH / 2, 0.16, 0.16, plateH)
            plateMesh.name = 'booth-suspension-plate'
            if (rodH > 0.06) {
              rodHw.ceilingMountHardware(rx, ry, z + ceilLocal, 0.16, 0.16, 0.04, 0.05, z + headerTop, 'steel')
            }
          }
        } else if (!low && drop > 0.005) {
          const bracketH = Math.max(0.002, drop - CEILING_MOUNT_CLEARANCE)
          const bracket = slab(g, mats.darkSteel, rx, ry, z + headerTop + bracketH / 2, 0.16, 0.16, bracketH)
          bracket.name = 'booth-suspension-plate'
        }
      }
      rodHw.flush(
        g,
        { darkSteel: mats.darkSteel, steel: mats.steel, black: mats.black },
        { prefix: 'booth-suspension-hardware' },
      )
    }
  } else {
    // Open rectangular overhead frame supported by corner posts and glazing.
    for (const x of [x0 + 0.09, x1 - 0.09]) {
      boothBox(g, mats.darkSteel, x, (y0 + y1) / 2, z + (headerBottom + headerTop) / 2, 0.18, mod.h, headerTop - headerBottom)
    }
    for (const y of [y0 + 0.098, y1 - 0.098]) {
      boothBox(g, mats.darkSteel, mid, y, z + (headerBottom + headerTop) / 2, mod.w - 0.36, 0.18, headerTop - headerBottom)
    }
    const post = 0.08
    const glassBottom = top + cap
    const glazed = (x: number, y: number, seat: number, span: number, alongY = false) => {
      const bottom = seat + BOOTH_PANE_LIFT
      const glassMesh = new THREE.Mesh(
        tierPanelGeometry(alongY ? 0.025 : span, alongY ? span : 0.025, headerBottom - bottom, alongY ? 'x' : 'y'),
        mats.glass,
      )
      glassMesh.position.set(x, y, z + (bottom + headerBottom) / 2)
      g.add(glassMesh)
      boothGlazingShoe(g, ctx, x, y, z + seat, span, alongY)
    }
    // Corner mullions frame clear glazing; the front transfer gap is an actual opening.
    for (const x of [x0 + post / 2, x1 - post / 2]) {
      for (const y of [y0 + post / 2, y1 - post / 2]) {
        boothBox(g, mats.darkSteel, x, y, z + (glassBottom + headerBottom) / 2, post, post, headerBottom - glassBottom)
      }
      glazed(x, (y0 + y1) / 2, glassBottom, mod.h - 2 * post, true)
    }
    const glassLeft = x0 + post, glassRight = x1 - post
    const rearPanes: [number, number][] = staffEntry
      ? [[glassLeft, mid - staffEntry / 2 - 0.025], [mid + staffEntry / 2 + 0.025, glassRight]]
      : [[glassLeft, glassRight]]
    for (const [left, right] of rearPanes) {
      glazed((left + right) / 2, y1 - 0.04, glassBottom, right - left)
    }
    if (staffEntry) for (const x of [mid - staffEntry / 2 - 0.025, mid + staffEntry / 2 + 0.025]) {
      boothBox(g, mats.steel, x, y1 - 0.04, z + (glassBottom + headerBottom) / 2, 0.05, 0.08, headerBottom - glassBottom)
    }
    const bays = Math.max(1, Math.floor((mod.w - 0.16) / 1.6))
    const bayWidth = (mod.w - 2 * post) / bays
    for (let i = 0; i < bays; i++) {
      const x = x0 + post + bayWidth * (i + 0.5)
      const sill = glassBottom + 0.16
      glazed(x, y0 + 0.04, sill - 0.016, bayWidth - 0.03)
      if (i > 0) boothBox(g, mats.darkSteel, x - bayWidth / 2, y0 + 0.04, z + (glassBottom + headerBottom) / 2, 0.03, 0.06, headerBottom - glassBottom)
      boothGlassDecals(g, mats, x, y0 + 0.026, z, bayWidth, i)
    }
    if (!low) slab(g, mats.headlight, mid, y0 + 0.135, z + headerBottom - 0.009, mod.w - 0.4, 0.055, 0.018)
  }
  // The editable staff chairs are separate bench records placed by the facility tool.
  boothCounterFittings(g, mats, info, x0, y0, z, mod.w, mod.h, depth, top + cap, staffEntry)
  return g
}

export class BoothModel extends PieceBuilder {
  readonly kind = 'booth'
  build(mod: Extract<Module, { type: 'booth' }>): THREE.Group {
    return buildBooth(this.ctx, mod)
  }
}
