import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Module, SidewalkVariant } from '../../../sim/types.ts'
import { isFlatSidewalk, sidewalkVariant } from '../../../sim/outdoorSurfaces.ts'
import { outdoorSurfaceHidden } from '../../../sim/placement.ts'
import { OUTDOOR_SURFACE_FLAT_HEIGHT, OUTDOOR_SURFACE_HEIGHT, OUTDOOR_TILE_DETAIL_PX } from '../../../sim/constants.ts'
import { PieceBuilder, placeLocal } from '../PieceBuilder.ts'

type Surface = Extract<Module, { type: 'sidewalk' | 'lawn' }>
const geometryCache = new Map<string, THREE.BufferGeometry>()
const coarseCache = new Map<string, THREE.BufferGeometry>()

const COARSE_PALETTE: Record<SidewalkVariant, { top: number; side: number }> = {
  standard: { top: 0xaeb5b7, side: 0x8f9699 },
  granite: { top: 0xd0d4d7, side: 0x989fa3 },
  slate: { top: 0x61676f, side: 0x484d53 },
  'warm-stone': { top: 0xd1c2a5, side: 0x968973 },
  'red-brick': { top: 0xb05f4a, side: 0x7c574a },
  'rose-granite': { top: 0xc5a6a1, side: 0x947d7a },
  basketweave: { top: 0xbab3a6, side: 0x878177 },
  cobble: { top: 0x9b958d, side: 0x6c6862 },
  checker: { top: 0x9ba2a8, side: 0x7c8288 },
  stripe: { top: 0xa2a9af, side: 0x757b82 },
}

function surfaceCacheKey(type: Surface['type'], variant?: string, flat = false): string {
  return type === 'lawn' ? 'lawn' : `sidewalk:${sidewalkVariant(variant)}${flat ? ':flat' : ''}`
}

/** A subpixel paver seam needs no box faces; keep the same raised or flush tile envelope. */
export function outdoorSurfaceCoarseGeometry(type: Surface['type'], variant?: string, flat = false): THREE.BufferGeometry {
  const isFlat = type === 'sidewalk' && flat
  const key = surfaceCacheKey(type, variant, isFlat)
  const cached = coarseCache.get(key)
  if (cached) return cached
  const h = isFlat ? OUTDOOR_SURFACE_FLAT_HEIGHT : OUTDOOR_SURFACE_HEIGHT
  const geometry = new THREE.BoxGeometry(1, 1, h)
  geometry.translate(0, 0, h / 2)
  const normal = geometry.getAttribute('normal')
  const tone = type === 'lawn' ? { top: 0x70964a, side: 0x6a6046 } : COARSE_PALETTE[sidewalkVariant(variant)]
  const top = new THREE.Color(tone.top)
  const side = new THREE.Color(tone.side)
  const colours = new Float32Array(normal.count * 3)
  for (let i = 0; i < normal.count; i++) (normal.getZ(i) > .5 ? top : side).toArray(colours, i * 3)
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
  coarseCache.set(key, geometry)
  return geometry
}

/** Immutable shared meshes, one per surface finish / sidewalk variant / thickness profile. §4.3. */
export function outdoorSurfaceGeometry(type: Surface['type'], variant?: string, flat = false): THREE.BufferGeometry {
  const isFlat = type === 'sidewalk' && flat
  const key = surfaceCacheKey(type, variant, isFlat)
  const held = geometryCache.get(key)
  if (held) return held
  const h = isFlat ? OUTDOOR_SURFACE_FLAT_HEIGHT : OUTDOOR_SURFACE_HEIGHT
  const baseH = isFlat ? h * .5 : h - .02
  const paverH = isFlat ? h * .5 : .018
  const paverZ = h - paverH / 2
  const parts: THREE.BufferGeometry[] = []
  const slab = (colour: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const geometry = new THREE.BoxGeometry(sx, sy, sz)
    geometry.translate(x, y, z)
    const color = new THREE.Color(colour), values = new Float32Array(geometry.getAttribute('position').count * 3)
    for (let i = 0; i < values.length; i += 3) { values[i] = color.r; values[i + 1] = color.g; values[i + 2] = color.b }
    geometry.setAttribute('color', new THREE.BufferAttribute(values, 3)); parts.push(geometry)
  }
  const paver = (
    colour: number,
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    gapX0 = .004,
    gapX1 = .004,
    gapY0 = .004,
    gapY1 = .004,
  ) => {
    const lx = x0 + gapX0, rx = x1 - gapX1, by = y0 + gapY0, ty = y1 - gapY1
    slab(colour, (lx + rx) / 2, (by + ty) / 2, paverZ, rx - lx, ty - by, paverH)
  }
  const style = sidewalkVariant(variant)
  const baseColour = type === 'lawn' ? 0x6a6046 : COARSE_PALETTE[style].side
  slab(baseColour, 0, 0, baseH / 2, 1, 1, baseH)
  if (type === 'sidewalk') {
    switch (style) {
      case 'standard': {
        const colours = [0xaeb5b7, 0xb8bec0, 0xa4adaf]
        for (let row = 0; row < 4; row++) {
          const cuts = row % 2 ? [-.5, -.25, .25, .5] : [-.5, 0, .5]
          for (let i = 0; i < cuts.length - 1; i++) {
            const left = cuts[i], right = cuts[i + 1]
            slab(colours[(row + i) % colours.length], (left + right) / 2, -.375 + row * .25, paverZ, right - left - .008, .242, paverH)
          }
        }
        break
      }
      case 'granite': {
        const colours = [0xd2d6d8, 0xc7ccd0, 0xd9dddf, 0xccd1d4]
        const cuts = [-.5, 0, .5]
        for (let row = 0; row < 2; row++) {
          for (let col = 0; col < 2; col++) {
            paver(colours[row * 2 + col], cuts[col], cuts[col + 1], cuts[row], cuts[row + 1])
          }
        }
        break
      }
      case 'slate': {
        const colours = [0x60666d, 0x6a7179, 0x565c63, 0x656c74]
        const cuts = [-.5, -1 / 6, 1 / 6, .5]
        for (let row = 0; row < 3; row++) {
          for (let col = 0; col < 3; col++) {
            paver(colours[(row * 3 + col * 2) % colours.length], cuts[col], cuts[col + 1], cuts[row], cuts[row + 1], .0045, .0045, .0045, .0045)
          }
        }
        break
      }
      case 'warm-stone': {
        const colours = [0xd5c7ab, 0xccbca0, 0xded2b8, 0xc3b295]
        const ys = [-.5, -1 / 6, 1 / 6, .5]
        const rows = [
          [-.5, .1, .5],
          [-.5, -.15, .5],
          [-.5, -.35, .25, .5],
        ]
        for (let row = 0; row < 3; row++) {
          const cuts = rows[row]
          for (let i = 0; i < cuts.length - 1; i++) {
            paver(colours[(row * 2 + i) % colours.length], cuts[i], cuts[i + 1], ys[row], ys[row + 1])
          }
        }
        break
      }
      case 'red-brick': {
        const colours = [0xb4624c, 0xa85843, 0xbf6c55, 0x9e523f]
        const g = .005
        const u = (k: number) => -.5 + k * .25
        // Periodic 4×4 90° herringbone of 50×25 cm bricks; the two bricks crossing ±0.5
        // stay flush on their split edge so adjacent tiles fuse into a continuous weave.
        paver(colours[0], u(0), u(2), u(0), u(1), g, g, g, g)
        paver(colours[1], u(1), u(3), u(1), u(2), g, g, g, g)
        paver(colours[2], u(2), u(4), u(2), u(3), g, g, g, g)
        paver(colours[3], u(3), u(4), u(3), u(4), g, 0, g, g)
        paver(colours[3], u(0), u(1), u(3), u(4), 0, g, g, g)
        paver(colours[2], u(3), u(4), u(0), u(2), g, g, g, g)
        paver(colours[3], u(0), u(1), u(1), u(3), g, g, g, g)
        paver(colours[0], u(1), u(2), u(2), u(4), g, g, g, g)
        paver(colours[1], u(2), u(3), u(3), u(4), g, g, g, 0)
        paver(colours[1], u(2), u(3), u(0), u(1), g, g, 0, g)
        break
      }
      case 'rose-granite': {
        const colours = [0xc7a8a3, 0xd0b3ae, 0xbd9d98, 0xc3a39e]
        const ys = [-.5, -1 / 6, 1 / 6, .5]
        for (let row = 0; row < 3; row++) {
          const cuts = row % 2 ? [-.5, -.25, .25, .5] : [-.5, 0, .5]
          for (let i = 0; i < cuts.length - 1; i++) {
            paver(colours[(row * 2 + i) % colours.length], cuts[i], cuts[i + 1], ys[row], ys[row + 1])
          }
        }
        break
      }
      case 'basketweave': {
        const colours = [0xbcb5a8, 0xb2ab9d, 0xc5beb2, 0xa9a294]
        const g = .0045
        // Bottom-left: horizontal twin bricks
        paver(colours[0], -.5, 0, -.5, -.25, g, g, g, g)
        paver(colours[1], -.5, 0, -.25, 0, g, g, g, g)
        // Bottom-right: vertical twin bricks
        paver(colours[2], 0, .25, -.5, 0, g, g, g, g)
        paver(colours[3], .25, .5, -.5, 0, g, g, g, g)
        // Top-left: vertical twin bricks
        paver(colours[3], -.5, -.25, 0, .5, g, g, g, g)
        paver(colours[2], -.25, 0, 0, .5, g, g, g, g)
        // Top-right: horizontal twin bricks
        paver(colours[1], 0, .5, 0, .25, g, g, g, g)
        paver(colours[0], 0, .5, .25, .5, g, g, g, g)
        break
      }
      case 'cobble': {
        const colours = [0x9a958d, 0xa8a197, 0x8c8882, 0xb0a79b, 0x928e88]
        const g = .007
        for (let row = 0; row < 4; row++) {
          const y0 = -.5 + row * .25, y1 = y0 + .25
          if (row % 2 === 0) {
            for (let col = 0; col < 4; col++) {
              paver(colours[(row * 3 + col * 2) % colours.length], -.5 + col * .25, -.25 + col * .25, y0, y1, g, g, g, g)
            }
          } else {
            const cuts = [-.5, -.375, -.125, .125, .375, .5]
            const wrapColour = colours[(row * 3 + 4) % colours.length]
            for (let i = 0; i < cuts.length - 1; i++) {
              const first = i === 0, last = i === cuts.length - 2
              const col = first || last ? wrapColour : colours[(row * 3 + i * 2) % colours.length]
              paver(col, cuts[i], cuts[i + 1], y0, y1, first ? 0 : g, last ? 0 : g, g, g)
            }
          }
        }
        break
      }
      case 'checker': {
        const light = [0xd1d6d9, 0xc9cfd2]
        const dark = [0x697078, 0x616870]
        const cuts = [-.5, 0, .5]
        for (let row = 0; row < 2; row++) {
          for (let col = 0; col < 2; col++) {
            const palette = (row + col) % 2 === 0 ? light : dark
            paver(palette[row], cuts[col], cuts[col + 1], cuts[row], cuts[row + 1])
          }
        }
        break
      }
      case 'stripe': {
        const light = [0xcbd0d3, 0xc3c9cc]
        const dark = [0x777e86, 0x6f767e]
        for (let row = 0; row < 4; row++) {
          const y0 = -.5 + row * .25, y1 = y0 + .25
          const isDark = row % 2 === 1
          const cuts = isDark ? [-.5, -.25, .25, .5] : [-.5, 0, .5]
          const palette = isDark ? dark : light
          for (let i = 0; i < cuts.length - 1; i++) {
            paver(palette[(row + i) % palette.length], cuts[i], cuts[i + 1], y0, y1)
          }
        }
        break
      }
    }
  } else {
    const colours = [0x6b9343, 0x70994a, 0x769b4c]
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) slab(colours[(x * 7 + y * 3) % 3], -.375 + x * .25, -.375 + y * .25, h - .01, .25, .25, .02)
  }
  const geometry = mergeGeometries(parts)!
  for (const part of parts) part.dispose()
  geometryCache.set(key, geometry)
  return geometry
}

export class OutdoorSurfaceModel extends PieceBuilder {
  readonly kind = 'sidewalk'
  build(mod: Surface): THREE.Group {
    const group = new THREE.Group()
    // Re-evaluate saved tiles too: placing an exit after paving must expose its wellway.
    if (outdoorSurfaceHidden(this.ctx.data.cells, this.ctx.data.modules, mod)) return placeLocal(group, mod)
    const variant = mod.type === 'sidewalk' ? sidewalkVariant(mod.cfg.variant) : undefined
    const flat = isFlatSidewalk(mod)
    const material = this.ctx.mats.outdoorSurface ?? this.ownedMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 }))
    const mesh = new THREE.Mesh(outdoorSurfaceGeometry(mod.type, variant, flat), material)
    mesh.name = 'raised-surface'; mesh.userData.sharedGeometry = true
    mesh.userData.staticInstances = true
    mesh.userData.staticDetailGeometry = outdoorSurfaceCoarseGeometry(mod.type, variant, flat)
    mesh.userData.staticDetailSize = 1
    mesh.userData.staticDetailPixels = OUTDOOR_TILE_DETAIL_PX
    group.add(mesh)
    return placeLocal(group, mod)
  }
}
