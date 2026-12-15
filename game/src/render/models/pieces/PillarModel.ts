import * as THREE from 'three'
import { modelNeighbours } from '../../modelNeighbours.ts'
import { atLeastBalanced, isHighDetail, isLowDetail, tierPanelGeometry, tierSegments } from '../tierGeometry.ts'
import { DEFAULT_MATERIAL } from '../../../sim/finishes.ts'
import { PieceBuilder, finishSlab, slab } from '../PieceBuilder.ts'
import { pillarWidth, pillarOffset, pillarSupportsBridge, BRIDGE_DECK_DEPTH } from '../../../sim/structures.ts'
import type { PillarModule } from '../../../sim/structures.ts'
import { DisplayFrameHardware } from './DisplayFrameHardware.ts'

export class PillarModel extends PieceBuilder {
  readonly kind = 'pillar'
  build(mod: PillarModule): THREE.Group {
    const g = new THREE.Group()
    const w = pillarWidth(mod)
    const offset = pillarOffset(mod)
    const bridge = modelNeighbours(this.ctx, 'track').find((m) => pillarSupportsBridge(mod, m))
    const h = bridge ? bridge.z - BRIDGE_DECK_DEPTH - mod.z - 1 : mod.cfg.height - (mod.cfg.bridgeId ? BRIDGE_DECK_DEPTH + 1 : 0)
    const mat = mod.cfg.finish ? this.ctx.finish(mod.cfg.finish) : mod.cfg.size === 'thick' ? this.ctx.finish(DEFAULT_MATERIAL) : this.ctx.mats.darkSteel
    const steel = this.ctx.mats.steel
    const darkSteel = this.ctx.mats.darkSteel ?? steel
    const black = this.ctx.mats.black ?? darkSteel

    if (mod.cfg.size === 'thick') {
      const cylinder = (material: THREE.Material, radius: number, height: number, z: number, finish = false): void => {
        const segments = finish ? tierSegments(48, 16, 8) : tierSegments(48, 16, 4)
        const geometry = new THREE.CylinderGeometry(radius, radius, height, segments)
        if (finish) {
          // Match the painted box's one texture repeat per metre around the shaft.
          const uv = geometry.attributes.uv as THREE.BufferAttribute
          const scaled = new Set<number>()
          for (const group of geometry.groups) {
            const uScale = group.materialIndex === 0 ? 2 * Math.PI * radius : 2 * radius
            const vScale = group.materialIndex === 0 ? height : 2 * radius
            for (let i = group.start; i < group.start + group.count; i++) {
              // Cylinder vertices are shared by adjacent triangles; scale each once.
              const vertex = geometry.index!.getX(i)
              if (scaled.has(vertex)) continue
              scaled.add(vertex)
              uv.setXY(vertex, uv.getX(vertex) * uScale, uv.getY(vertex) * vScale)
            }
          }
          geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 3).fill(1), 3))
        }
        geometry.rotateX(Math.PI / 2)
        if (isLowDetail()) {
          // The round shaft keeps eight sides; its caps are buried in the collars.
          // Four-sided collars retain their outer extent without dense cap fans.
          if (finish) geometry.setIndex(Array.from(geometry.index!.array.slice(0, 8 * 6)))
          geometry.clearGroups()
        }
        const mesh = new THREE.Mesh(geometry, material)
        mesh.position.set(offset.x, offset.y, z)
        g.add(mesh)
      }
      // Recess the round shaft beneath its round steel collars to avoid coincident faces.
      if (h > 0.2) cylinder(mat, w / 2 - 0.01, h - 0.2, h / 2, true)
      // One continuous column: collars cap the ends only, so a 长 5 m or 超长
      // 6 m section never reads as two shorter pillars stacked on each other.
      const collar = (z: number) => cylinder(steel, w / 2, 0.1, Math.max(0.05, Math.min(h - 0.05, z)))
      collar(0)
      if (h > 0.1) collar(h)

      // Architectural shadow reveals, collar fasteners, cladding bands, and lower service hatch
      // kept strictly inside the canonical Ø w × h cylinder envelope.
      if (atLeastBalanced() && h > 0.35) {
        const hw = new DisplayFrameHardware()
        const rShaft = w / 2 - 0.01
        // Match the 48-segment High / 16-segment Balanced shaft (DisplayFrameHardware halves segs in Balanced).
        const ringSegs = isHighDetail() ? 48 : 32
        hw.cyl('black', offset.x, offset.y, 0.109, rShaft + 0.005, 0.018, 'z', ringSegs)
        hw.cyl('darkSteel', offset.x, offset.y, 0.126, rShaft + 0.008, 0.016, 'z', ringSegs)
        hw.cyl('black', offset.x, offset.y, h - 0.109, rShaft + 0.005, 0.018, 'z', ringSegs)
        hw.cyl('darkSteel', offset.x, offset.y, h - 0.126, rShaft + 0.008, 0.016, 'z', ringSegs)
        if (isHighDetail()) {
          // 12 vertical stainless anchor bolts seated cleanly on the stepped collar ledges (strictly <= w/2).
          for (const [bz, dir] of [[0.134, 1], [h - 0.134, -1]] as const) {
            for (let i = 0; i < 12; i++) {
              const a = (i * Math.PI * 2) / 12
              const bx = offset.x + Math.cos(a) * (rShaft + 0.004)
              const by = offset.y + Math.sin(a) * (rShaft + 0.004)
              hw.cyl('steel', bx, by, bz + dir * 0.004, 0.0055, 0.008, 'z', 6)
            }
          }
        }
        // Horizontal architectural cladding reveal bands every 2 m along tall shafts.
        for (let rz = 2.0; rz < h - 0.6; rz += 2.0) {
          hw.cyl('black', offset.x, offset.y, rz, rShaft + 0.005, 0.012, 'z', ringSegs)
          if (isHighDetail()) hw.cyl('steel', offset.x, offset.y, rz + 0.010, rShaft + 0.007, 0.008, 'z', ringSegs)
        }
        // Flush lower electrical/drainage access cover on the -y face (housing embedded into
        // the curved cylinder so its edges sit solid, outer hardware strictly inside r <= w/2).
        if (isHighDetail() && h >= 1.5) {
          const hatchY = offset.y - rShaft
          hw.box('black', offset.x, hatchY + 0.004, 0.72, 0.168, 0.014, 0.258)
          hw.box('darkSteel', offset.x, hatchY - 0.0035, 0.72, 0.156, 0.005, 0.246)
          for (const sx of [-0.062, 0.062]) {
            for (const sz of [-0.104, 0.104]) {
              hw.screw('-y', offset.x + sx, hatchY - 0.006, 0.72 + sz, 0.0042, 0.0020)
            }
          }
          hw.camLock('-y', offset.x + 0.052, hatchY - 0.006, 0.72, 0.0075, 0.0022)
        }
        hw.flush(g, { darkSteel, steel, black }, { prefix: 'pillar-thick-hardware' })
      }
      return this.placeLocal(g, mod)
    }

    // Keep the slim shaft inside its steel collars. Coincident outer faces and
    // end caps otherwise z-fight, most visibly at the top and every 4 m joint.
    const shaftInset = mod.cfg.size === 'slim' ? 0.04 : 0
    const shaftStart = mod.cfg.size === 'slim' ? 0.1 : 0
    const shaftEnd = mod.cfg.size === 'slim' ? Math.max(shaftStart, h - 0.1) : h
    const shaftH = shaftEnd - shaftStart
    const shaftW = w - shaftInset * 2
    if (shaftH > 0) {
      const shaft = mod.cfg.finish
        ? finishSlab(g, mat, offset.x, offset.y, (shaftStart + shaftEnd) / 2, shaftW, shaftW, shaftH)
        : slab(g, mat, offset.x, offset.y, (shaftStart + shaftEnd) / 2, shaftW, shaftW, shaftH)
      if (isLowDetail() && shaft.geometry.index) {
        // Omit buried +z/-z end caps in Low detail (8 tris instead of 12).
        shaft.geometry.setIndex(Array.from(shaft.geometry.index.array.slice(0, 24)))
        shaft.geometry.clearGroups()
      }
    }
    // One continuous column: collars cap the ends only, so a 长 5 m or 超长
    // 6 m section never reads as two shorter pillars stacked on each other.
    const collar = (z: number) => {
      const mesh = new THREE.Mesh(tierPanelGeometry(w, w, .1, 'z'), steel)
      mesh.position.set(offset.x, offset.y, Math.max(.05, Math.min(h - .05, z)))
      g.add(mesh)
    }
    collar(0)
    if (h > .1) collar(h)

    // Industrial structural steel column detailing for `pillar-slim`, strictly inside
    // the canonical `offset ± w/2` (0.30 × 0.30 m) footprint and `[0, h]` vertical span
    // so edge- and corner-offset columns stay cleanly inside their cell.
    if (atLeastBalanced() && h > 0.30) {
      const hw = new DisplayFrameHardware()
      const cx = offset.x
      const cy = offset.y
      const halfShaft = shaftW / 2 // 0.11

      // 1. Base & capital neck shadow reveals, 4 corner anchor bolts + washers, and 4 gusset fins.
      hw.box('black', cx, cy, 0.107, shaftW + 0.016, shaftW + 0.016, 0.014)
      hw.box('darkSteel', cx, cy, 0.122, shaftW + 0.028, shaftW + 0.028, 0.016)
      if (isHighDetail()) {
        for (const sx of [-0.124, 0.124]) {
          for (const sy of [-0.124, 0.124]) {
            hw.cyl('steel', cx + sx, cy + sy, 0.103, 0.012, 0.006, 'z', 8)
            hw.cyl('steel', cx + sx, cy + sy, 0.111, 0.0085, 0.010, 'z', 6)
          }
        }
      }
      if (h > 0.55) {
        // 4 stepped gusset stiffener ribs bridging the 0.22 shaft onto the 0.30 baseplate.
        for (const s of [-1, 1]) {
          hw.box('darkSteel', cx + s * 0.126, cy, 0.155, 0.036, 0.016, 0.11)
          hw.box('darkSteel', cx, cy + s * 0.126, 0.155, 0.016, 0.036, 0.11)
        }
      }

      // Mirrored top capital collar neck, 4 downward structural bolts, and 4 upper gusset fins.
      hw.box('black', cx, cy, h - 0.107, shaftW + 0.016, shaftW + 0.016, 0.014)
      hw.box('darkSteel', cx, cy, h - 0.122, shaftW + 0.028, shaftW + 0.028, 0.016)
      if (isHighDetail()) {
        for (const sx of [-0.124, 0.124]) {
          for (const sy of [-0.124, 0.124]) {
            hw.cyl('steel', cx + sx, cy + sy, h - 0.103, 0.012, 0.006, 'z', 8)
            hw.cyl('steel', cx + sx, cy + sy, h - 0.111, 0.0085, 0.010, 'z', 6)
          }
        }
      }
      if (h > 0.55) {
        for (const s of [-1, 1]) {
          hw.box('darkSteel', cx + s * 0.126, cy, h - 0.155, 0.036, 0.016, 0.11)
          hw.box('darkSteel', cx, cy + s * 0.126, h - 0.155, 0.016, 0.036, 0.11)
        }
      }

      // 2. Column shaft architectural corner vertical reveals, flange trim lips, and cladding seams.
      if (shaftH > 0.30) {
        if (isHighDetail()) {
          const midZ = (shaftStart + shaftEnd) / 2
          const stripH = shaftH - 0.08
          for (const face of ['-y', '+y', '-x', '+x'] as const) {
            const isY = face === '-y' || face === '+y'
            const sign = face === '-y' || face === '-x' ? -1 : 1
            const ox = isY ? cx : cx + sign * halfShaft
            const oy = isY ? cy + sign * halfShaft : cy
            // Twin recessed vertical edge grooves framing each shaft face.
            for (const side of [-halfShaft + 0.018, halfShaft - 0.018]) {
              hw.faceBox('black', face, ox, oy, midZ, side, 0, 0.0014, 0.007, stripH, 0.0028)
            }
            // Center steel reveal spine running between cladding panels (interrupted across the
            // lower access-hatch + nameplate zone on `-y` so it never clips through the hatch).
            if (face === '-y' && h >= 1.5) {
              const lowerTop = 0.50
              const lowerBot = shaftStart + 0.04
              if (lowerTop > lowerBot + 0.06) {
                hw.faceBox('steel', face, ox, oy, (lowerBot + lowerTop) / 2, 0, 0, 0.0018, 0.012, lowerTop - lowerBot, 0.0036)
              }
              const upperBot = 1.04
              const upperTop = shaftEnd - 0.04
              if (upperTop > upperBot + 0.06) {
                hw.faceBox('steel', face, ox, oy, (upperBot + upperTop) / 2, 0, 0, 0.0018, 0.012, upperTop - upperBot, 0.0036)
              }
            } else {
              hw.faceBox('steel', face, ox, oy, midZ, 0, 0, 0.0018, 0.012, stripH, 0.0036)
            }
          }
        }
        // Horizontal architectural cladding joints every 1.5 m along the column shaft.
        for (let sz = 1.5; sz < h - 0.5; sz += 1.5) {
          hw.box('black', cx, cy, sz, shaftW + 0.010, shaftW + 0.010, 0.008)
          if (isHighDetail()) hw.box('steel', cx, cy, sz + 0.008, shaftW + 0.014, shaftW + 0.014, 0.006)
        }
      }

      // 3. Mid-height bolted structural splice collar on taller pillars (h >= 2.8 m).
      if (h >= 2.8) {
        const spZ = h * 0.5
        hw.box('black', cx, cy, spZ, shaftW + 0.026, shaftW + 0.026, 0.005)
        for (const dz of [-0.024, 0.024]) {
          hw.box('steel', cx, cy, spZ + dz, shaftW + 0.032, shaftW + 0.032, 0.038)
        }
        if (isHighDetail()) {
          const boltOff = halfShaft + 0.016
          for (const face of ['-y', '+y', '-x', '+x'] as const) {
            const isY = face === '-y' || face === '+y'
            const sign = face === '-y' || face === '-x' ? -1 : 1
            const bx = isY ? cx : cx + sign * boltOff
            const by = isY ? cy + sign * boltOff : cy
            for (const along of [-0.062, 0.062]) {
              for (const dz of [-0.024, 0.024]) {
                hw.screw(face, isY ? bx + along : bx, isY ? by : by + along, spZ + dz, 0.0046, 0.0026)
              }
            }
          }
        }
      }

      // 4. Lower electrical/drainage maintenance hatch + rating nameplate on -y face.
      if (isHighDetail() && h >= 1.5) {
        hw.accessHatch('-y', cx, cy - halfShaft, 0.68, 0.132, 0.25, {
          hingeSide: 'left',
          hinges: 2,
          locks: 1,
          proud: 0.0045,
        })
        hw.nameplate('-y', cx, cy - halfShaft, 0.96, 0.076, 0.044, 0.0024)
      }

      hw.flush(g, { darkSteel, steel, black }, { prefix: 'pillar-slim-hardware' })
    }

    // Slim pillar `rot` selects one of nine in-cell positions; the offset above
    // already expresses that position, so applying it again as a model turn
    // would collapse several edge and corner choices onto the same locations.
    return this.placeLocal(g, mod.cfg.size === 'slim' ? { ...mod, rot: 0 } : mod)
  }
}
