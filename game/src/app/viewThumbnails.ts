// 3D miniature dioramas for the 12 RHS 视图 (`ViewFolder.tsx`) tiles.
//
// Baked offline into 132 px transparent PNGs via `moduleThumbnails.ts` and
// `tools/render-menu-thumbnails.mjs` so both Web and Unity UI share the exact
// same crisp isometric renders with zero runtime WebGL overhead.

import * as THREE from 'three'
import type { ViewThumbnailKey } from './moduleThumbnailAssets.ts'

function stdMat(
  color: number,
  opts: { roughness?: number; metalness?: number; opacity?: number; doubleSided?: boolean; depthWrite?: boolean } = {},
): THREE.MeshStandardMaterial {
  const transparent = opts.opacity !== undefined && opts.opacity < 0.99
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.72,
    metalness: opts.metalness ?? 0.06,
    transparent,
    opacity: opts.opacity ?? 1,
    depthWrite: opts.depthWrite ?? !transparent,
    side: opts.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  })
}

function addBox(
  parent: THREE.Group,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  mat: THREE.Material,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat)
  mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
  parent.add(mesh)
  return mesh
}

function addWireBox(
  parent: THREE.Group,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  t: number,
  mat: THREE.Material,
): void {
  // 4 vertical posts
  addBox(parent, x0, y0, z0, x0 + t, y0 + t, z1, mat)
  addBox(parent, x1 - t, y0, z0, x1, y0 + t, z1, mat)
  addBox(parent, x0, y1 - t, z0, x0 + t, y1, z1, mat)
  addBox(parent, x1 - t, y1 - t, z0, x1, y1, z1, mat)
  // Top rim
  addBox(parent, x0, y0, z1 - t, x1, y0 + t, z1, mat)
  addBox(parent, x0, y1 - t, z1 - t, x1, y1, z1, mat)
  addBox(parent, x0, y0, z1 - t, x0 + t, y1, z1, mat)
  addBox(parent, x1 - t, y0, z1 - t, x1, y1, z1, mat)
  // Bottom rim
  addBox(parent, x0, y0, z0, x1, y0 + t, z0 + t, mat)
  addBox(parent, x0, y1 - t, z0, x1, y1, z0 + t, mat)
  addBox(parent, x0, y0, z0, x0 + t, y1, z0 + t, mat)
  addBox(parent, x1 - t, y0, z0, x1, y1, z0 + t, mat)
}

function addCylinder(
  parent: THREE.Group,
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  radius: number,
  mat: THREE.Material,
  segments = 12,
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(radius, radius, z1 - z0, segments)
  geo.rotateX(Math.PI / 2) // Z-up
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.set(cx, cy, (z0 + z1) / 2)
  parent.add(mesh)
  return mesh
}

function addPitchedRoof(
  parent: THREE.Group,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  zRidge: number,
  mat: THREE.Material,
): void {
  const ym = (y0 + y1) / 2
  const positions = new Float32Array([
    // Front slope (-Y)
    x0, y0, z0, x1, y0, z0, x1, ym, zRidge,
    x0, y0, z0, x1, ym, zRidge, x0, ym, zRidge,
    // Back slope (+Y)
    x1, y1, z0, x0, y1, z0, x0, ym, zRidge,
    x1, y1, z0, x0, ym, zRidge, x1, ym, zRidge,
    // Gables
    x1, y0, z0, x1, y1, z0, x1, ym, zRidge,
    x0, y1, z0, x0, y0, z0, x0, ym, zRidge,
  ])
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.computeVertexNormals()
  parent.add(new THREE.Mesh(geo, mat))
}

function heatColor(v: number): [number, number, number] {
  if (v < 0.25) {
    const t = v / 0.25
    return [0.10, 0.32 + 0.48 * t, 0.85 + 0.10 * t]
  }
  if (v < 0.5) {
    const t = (v - 0.25) / 0.25
    return [0.10 + 0.25 * t, 0.80 + 0.12 * t, 0.95 - 0.65 * t]
  }
  if (v < 0.75) {
    const t = (v - 0.5) / 0.25
    return [0.35 + 0.63 * t, 0.92 - 0.14 * t, 0.30 - 0.22 * t]
  }
  const t = (v - 0.75) / 0.25
  return [0.98, 0.78 - 0.58 * t, 0.08 + 0.06 * t]
}

export function buildViewThumbnail(key: ViewThumbnailKey): THREE.Group {
  const g = new THREE.Group()

  const concrete = () => stdMat(0xa3adb8, { roughness: 0.84, metalness: 0.02 })
  const concreteDark = () => stdMat(0x75808c, { roughness: 0.86, metalness: 0.02 })
  const wall = () => stdMat(0xc4cbd4, { roughness: 0.78, metalness: 0.02 })
  const wallCut = () => stdMat(0x4d5968, { roughness: 0.88 })
  const yellow = () => stdMat(0xf2c224, { roughness: 0.55 })
  const steel = () => stdMat(0x343e4a, { roughness: 0.42, metalness: 0.45 })
  const glass = () => stdMat(0x99d1f0, { roughness: 0.18, metalness: 0.1, opacity: 0.52, doubleSided: true })
  const ghost = () => stdMat(0x8fccfa, { roughness: 0.45, opacity: 0.34, doubleSided: true })
  const ghostRim = () => stdMat(0x6bc7ff, { roughness: 0.35, opacity: 0.78 })
  const cyan = () => stdMat(0x38bdff, { roughness: 0.35, metalness: 0.1 })
  const cyanPlane = () => stdMat(0x38c2ff, { roughness: 0.25, opacity: 0.34, doubleSided: true })

  switch (key) {
    case 'ghost': {
      // Solid lower storey (B1 platform + back walls + yellow edge)
      addBox(g, -1.0, -1.0, -0.85, 1.0, 1.0, -0.68, concrete())
      addBox(g, -1.0, 0.82, -0.68, 1.0, 1.0, 0.02, wall())
      addBox(g, -1.0, -1.0, -0.68, -0.82, 1.0, 0.02, wall())
      addBox(g, -0.78, -0.94, -0.68, 0.96, -0.82, -0.64, yellow())
      addBox(g, -0.15, -0.15, -0.68, 0.05, 0.05, 0.02, concreteDark())
      addBox(g, 0.45, 0.35, -0.68, 0.65, 0.55, 0.02, concreteDark())
      // Upper storey (1F) in 35% translucent ghost
      addBox(g, -1.0, -1.0, 0.20, 1.0, 1.0, 0.34, ghost())
      addBox(g, -1.0, 0.84, 0.34, 1.0, 1.0, 0.95, ghost())
      addBox(g, -1.0, -1.0, 0.34, -0.84, 1.0, 0.95, ghost())
      addBox(g, -0.45, -0.45, 0.34, 0.55, 0.35, 0.76, ghost())
      addWireBox(g, -1.0, -1.0, 0.20, 1.0, 1.0, 0.95, 0.03, ghostRim())
      break
    }

    case 'cutaway': {
      // Half-sliced 3D station block on -X side
      addBox(g, -1.0, -0.95, -0.75, 0.08, 0.95, -0.56, concrete())
      addBox(g, -1.0, 0.76, -0.56, 0.08, 0.95, 0.55, wall())
      addBox(g, -1.0, -0.95, -0.56, -0.82, 0.95, 0.55, wall())
      addBox(g, -1.0, -0.95, 0.55, 0.08, 0.95, 0.72, concrete())
      // Dark cut-section faces right at x=0.08
      addBox(g, 0.04, 0.76, -0.56, 0.09, 0.95, 0.55, wallCut())
      addBox(g, 0.04, -0.95, 0.55, 0.09, 0.95, 0.72, wallCut())
      addBox(g, 0.04, -0.95, -0.75, 0.09, 0.95, -0.56, wallCut())
      // Interior platform yellow strip & mini bench
      addBox(g, -0.78, -0.88, -0.56, 0.04, -0.74, -0.52, yellow())
      addBox(g, -0.55, 0.15, -0.56, -0.15, 0.38, -0.34, steel())
      // Ghosted cut-away outline on +X
      addWireBox(g, 0.14, -0.95, -0.75, 1.0, 0.95, 0.72, 0.025, stdMat(0x73bfff, { opacity: 0.26 }))
      // Glowing cyan section plane at x = 0.12 (rotation.y = π/2 maps local X -> -Z, local Y -> Y)
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(1.76, 2.24), cyanPlane())
      plane.rotation.y = Math.PI / 2
      plane.position.set(0.12, 0, 0)
      g.add(plane)
      addBox(g, 0.10, -1.12, -0.90, 0.14, 1.12, -0.85, cyan())
      addBox(g, 0.10, -1.12, 0.85, 0.14, 1.12, 0.90, cyan())
      addBox(g, 0.10, -1.12, -0.90, 0.14, -1.07, 0.90, cyan())
      addBox(g, 0.10, 1.07, -0.90, 0.14, 1.12, 0.90, cyan())
      break
    }

    case 'hideUI': {
      // Photo mode: hero 3D camera as the focal point over a compact sunlit station backdrop
      addBox(g, -1.04, -0.96, -0.74, 1.04, 1.00, -0.58, concrete())
      // Compact background station pavilion + tree behind the camera
      addBox(g, -0.96, 0.36, -0.58, -0.44, 0.92, -0.52, stdMat(0x57a357, { roughness: 0.85 }))
      addCylinder(g, -0.70, 0.64, -0.52, -0.14, 0.055, stdMat(0x75573d, { roughness: 0.9 }), 10)
      addCylinder(g, -0.70, 0.64, -0.16, 0.22, 0.24, stdMat(0x479e57, { roughness: 0.8 }), 12)
      addCylinder(g, -0.70, 0.64, 0.14, 0.34, 0.16, stdMat(0x5cb861, { roughness: 0.78 }), 12)
      addBox(g, -0.16, 0.12, -0.58, 0.90, 0.86, 0.04, glass())
      addBox(g, -0.14, 0.74, -0.58, 0.88, 0.86, 0.04, wall())
      addBox(g, -0.22, 0.06, 0.04, 0.96, 0.92, 0.18, steel())
      addBox(g, -0.23, 0.05, 0.08, 0.97, 0.07, 0.14, cyan())
      addBox(g, 0.95, 0.05, 0.08, 0.97, 0.93, 0.14, cyan())

      // Hero 3D camera: large, centered focal point facing the isometric viewer
      const cam = new THREE.Group()
      cam.position.set(-0.08, -0.28, -0.58)
      cam.rotation.z = Math.PI * 0.20
      const camBody = stdMat(0x232a34, { roughness: 0.45, metalness: 0.30 })
      const camSilver = stdMat(0xd5dee8, { roughness: 0.26, metalness: 0.68 })
      const camGrip = stdMat(0x161b22, { roughness: 0.86, metalness: 0.05 })
      const camLensGlass = stdMat(0x52d4ff, { roughness: 0.10, metalness: 0.25 })
      const camLensInner = stdMat(0x0d263d, { roughness: 0.15, metalness: 0.35 })
      // Main body + brushed silver top plate + contoured right grip
      addBox(cam, -0.66, -0.26, 0.0, 0.66, 0.26, 0.74, camBody)
      addBox(cam, -0.66, -0.26, 0.64, 0.66, 0.26, 0.80, camSilver)
      addBox(cam, 0.42, -0.34, 0.03, 0.68, -0.20, 0.62, camGrip)
      // Viewfinder pentaprism hump
      addBox(cam, -0.26, -0.24, 0.80, 0.26, 0.22, 1.02, camBody)
      addBox(cam, -0.22, -0.24, 0.97, 0.22, 0.20, 1.05, camSilver)
      // Shutter button (cyan accent) + mode dial
      addCylinder(cam, 0.48, -0.04, 0.80, 0.91, 0.082, cyan(), 14)
      addCylinder(cam, -0.44, 0.02, 0.80, 0.88, 0.095, camBody, 14)
      // Flash window on upper-left front
      addBox(cam, -0.56, -0.285, 0.67, -0.36, -0.25, 0.76, stdMat(0xffffff, { roughness: 0.18 }))
      // Protruding multi-ring lens barrel along -Y
      const addLensCyl = (y0: number, y1: number, r: number, mat: THREE.Material) => {
        const geo = new THREE.CylinderGeometry(r, r, y1 - y0, 24)
        const mesh = new THREE.Mesh(geo, mat)
        mesh.position.set(0.0, (y0 + y1) / 2, 0.38)
        cam.add(mesh)
      }
      addLensCyl(-0.44, -0.24, 0.33, camBody)
      addLensCyl(-0.56, -0.42, 0.32, camSilver)
      addLensCyl(-0.72, -0.55, 0.305, camBody)
      addLensCyl(-0.745, -0.70, 0.245, camLensInner)
      addLensCyl(-0.758, -0.728, 0.185, camLensGlass)
      // Subtle specular catchlight dot on lens glass
      addCylinder(cam, -0.07, -0.762, 0.44, 0.48, 0.036, stdMat(0xe8fbff, { roughness: 0.1 }), 10)
      g.add(cam)
      break
    }

    case 'ceiling': {
      // Solid room floor + back walls + columns + bench
      addBox(g, -0.98, -0.98, -0.82, 0.98, 0.98, -0.64, concrete())
      addBox(g, -0.98, 0.80, -0.64, 0.98, 0.98, 0.14, wall())
      addBox(g, -0.98, -0.98, -0.64, -0.80, 0.98, 0.14, wall())
      addBox(g, -0.18, -0.18, -0.64, 0.02, 0.02, 0.14, concreteDark())
      addBox(g, 0.45, 0.30, -0.64, 0.65, 0.50, 0.14, concreteDark())
      addBox(g, -0.45, -0.65, -0.64, 0.35, -0.45, -0.46, steel())
      // Lifted ghost ceiling grid floating above
      addBox(g, -0.96, -0.96, 0.58, 0.96, 0.96, 0.72, ghost())
      addWireBox(g, -0.96, -0.96, 0.58, 0.96, 0.96, 0.72, 0.03, ghostRim())
      for (let x = -0.6; x <= 0.61; x += 0.4) {
        addBox(g, x - 0.015, -0.92, 0.56, x + 0.015, 0.92, 0.60, ghostRim())
      }
      const stem = stdMat(0x6bc7ff, { opacity: 0.5 })
      addBox(g, -0.96, 0.92, 0.22, -0.92, 0.96, 0.52, stem)
      addBox(g, 0.92, -0.96, 0.22, 0.96, -0.92, 0.52, stem)
      break
    }

    case 'wall': {
      // Solid floor slab + tactile + turnstile row
      addBox(g, -1.0, -1.0, -0.68, 1.0, 1.0, -0.50, concrete())
      addBox(g, -0.88, -0.88, -0.50, 0.88, -0.78, -0.47, yellow())
      for (let i = -2; i <= 2; i++) {
        const x = i * 0.30
        addBox(g, x - 0.06, -0.22, -0.50, x + 0.06, 0.22, -0.14, steel())
        addBox(g, x - 0.04, -0.23, -0.18, x + 0.04, 0.23, -0.14, cyan())
      }
      // Ghosted perimeter walls standing on the slab
      addBox(g, -1.0, 0.84, -0.50, 1.0, 1.0, 0.52, ghost())
      addBox(g, -1.0, -1.0, -0.50, -0.84, 1.0, 0.52, ghost())
      addBox(g, 0.84, -1.0, -0.50, 1.0, 1.0, 0.52, ghost())
      addWireBox(g, -1.0, 0.84, -0.50, 1.0, 1.0, 0.52, 0.028, ghostRim())
      addWireBox(g, -1.0, -1.0, -0.50, -0.84, 1.0, 0.52, 0.028, ghostRim())
      break
    }

    case 'ground': {
      // Underground B1 station chamber clearly exposed below
      addBox(g, -0.92, -0.92, -0.88, 0.92, 0.92, -0.72, concrete())
      addBox(g, -0.92, 0.76, -0.72, 0.92, 0.92, -0.12, wall())
      addBox(g, -0.92, -0.92, -0.72, -0.76, 0.92, -0.12, wall())
      addBox(g, -0.72, -0.82, -0.72, 0.86, -0.68, -0.68, yellow())
      addBox(g, -0.72, -0.35, -0.72, 0.86, -0.27, -0.66, steel())
      addBox(g, -0.72, 0.05, -0.72, 0.86, 0.13, -0.66, steel())
      // Lifted ghost z=0 street plane (asphalt + sidewalks + lane dashes)
      addBox(g, -1.05, -1.05, 0.44, 1.05, 1.05, 0.56, stdMat(0x474f59, { opacity: 0.54, doubleSided: true }))
      addBox(g, -1.05, 0.55, 0.56, 1.05, 1.05, 0.62, stdMat(0xadb3b8, { opacity: 0.56, doubleSided: true }))
      addBox(g, -1.05, -1.05, 0.56, 1.05, -0.58, 0.62, stdMat(0xadb3b8, { opacity: 0.56, doubleSided: true }))
      const dashMat = stdMat(0xebf2fa, { opacity: 0.68 })
      for (let x = -0.75; x <= 0.75; x += 0.5) {
        addBox(g, x - 0.14, -0.04, 0.565, x + 0.14, 0.04, 0.58, dashMat)
      }
      addWireBox(g, -1.05, -1.05, 0.44, 1.05, 1.05, 0.56, 0.025, ghostRim())
      break
    }

    case 'roof': {
      // Above-ground station hall with glass facade
      addBox(g, -0.96, -0.82, -0.82, 0.96, 0.82, -0.66, concrete())
      addBox(g, -0.90, 0.66, -0.66, 0.90, 0.78, 0.05, wall())
      addBox(g, -0.90, -0.78, -0.66, -0.78, 0.78, 0.05, wall())
      addBox(g, 0.78, -0.78, -0.66, 0.90, 0.78, 0.05, glass())
      addBox(g, -0.78, -0.78, -0.66, 0.78, -0.68, 0.05, glass())
      // Lifted pitched canopy roof
      addPitchedRoof(g, -1.04, -0.92, 0.44, 1.04, 0.92, 0.92, ghost())
      addBox(g, -1.04, -0.02, 0.89, 1.04, 0.02, 0.95, ghostRim())
      addBox(g, -1.04, -0.94, 0.41, 1.04, -0.89, 0.46, ghostRim())
      addBox(g, -1.04, 0.89, 0.41, 1.04, 0.94, 0.46, ghostRim())
      break
    }

    case 'zone': {
      // 3D station floor plan slab with low cut walls + fare-gate divider
      addBox(g, -1.02, -1.02, -0.34, 1.02, 1.02, -0.14, concrete())
      addBox(g, -1.02, 0.90, -0.14, 1.02, 1.02, 0.24, wall())
      addBox(g, -1.02, -1.02, -0.14, -0.90, 1.02, 0.24, wall())
      addBox(g, -0.04, -0.96, -0.14, 0.04, 0.88, 0.08, steel())
      // 4 coloured translucent zone pads matching Station Designer's zone palette
      addBox(g, -0.86, -0.94, -0.13, -0.08, 0.86, -0.07, stdMat(0x33adfa, { opacity: 0.84 }))
      addBox(g, 0.08, -0.94, -0.13, 0.96, 0.04, -0.07, stdMat(0x3dcc85, { opacity: 0.84 }))
      addBox(g, 0.08, 0.12, -0.13, 0.50, 0.86, -0.07, stdMat(0xf5ad38, { opacity: 0.86 }))
      addBox(g, 0.56, 0.12, -0.13, 0.96, 0.86, -0.07, stdMat(0xeb6b7a, { opacity: 0.86 }))
      break
    }

    case 'heatmap': {
      // 3D concourse slab + subtle low back walls
      addBox(g, -1.04, -1.04, -0.34, 1.04, 1.04, -0.14, concreteDark())
      addBox(g, -1.04, 0.92, -0.14, 1.04, 1.04, 0.18, wall())
      addBox(g, -1.04, -1.04, -0.14, -0.92, 1.04, 0.18, wall())
      // Smooth 12x12 vertex-coloured 3D heatmap sheet with subtle relief bump
      const n = 12
      const minX = -0.88
      const maxX = 0.98
      const minY = -0.98
      const maxY = 0.88
      const positions: number[] = []
      const colors: number[] = []
      const indices: number[] = []
      for (let iy = 0; iy <= n; iy++) {
        for (let ix = 0; ix <= n; ix++) {
          const x = minX + (maxX - minX) * (ix / n)
          const y = minY + (maxY - minY) * (iy / n)
          const d1 = Math.hypot(x + 0.08, y + 0.06)
          const d2 = Math.hypot(x - 0.48, y - 0.36)
          const v = Math.min(1, Math.exp(-d1 * d1 * 2.4) * 1.08 + Math.exp(-d2 * d2 * 3.8) * 0.62)
          positions.push(x, y, -0.12 + v * 0.24)
          const [r, gr, b] = heatColor(v)
          colors.push(r, gr, b)
        }
      }
      const row = n + 1
      for (let iy = 0; iy < n; iy++) {
        for (let ix = 0; ix < n; ix++) {
          const a = iy * row + ix
          const b = a + 1
          const c = a + row
          const d = c + 1
          indices.push(a, b, d, a, d, c)
        }
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
      geo.setIndex(indices)
      geo.computeVertexNormals()
      const heatMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.45,
        metalness: 0.04,
        side: THREE.DoubleSide,
      })
      g.add(new THREE.Mesh(geo, heatMat))
      break
    }

    case 'exploded': {
      // Tray 1: B2 Platform (bottom)
      addBox(g, -0.92, -0.92, -1.04, 0.92, 0.92, -0.90, concrete())
      addBox(g, -0.88, -0.86, -0.90, 0.88, -0.74, -0.86, yellow())
      addBox(g, -0.88, 0.24, -0.90, 0.88, 0.34, -0.84, steel())
      addBox(g, -0.88, 0.56, -0.90, 0.88, 0.66, -0.84, steel())
      // Tray 2: B1 Concourse (middle)
      addBox(g, -0.92, -0.92, -0.10, 0.92, 0.92, 0.04, concrete())
      addBox(g, -0.92, 0.78, 0.04, 0.92, 0.92, 0.30, wall())
      addBox(g, -0.92, -0.92, 0.04, -0.78, 0.92, 0.30, wall())
      addBox(g, -0.35, -0.25, 0.04, 0.35, 0.15, 0.22, cyan())
      // Tray 3: 1F Street & Canopy (top)
      addBox(g, -0.92, -0.92, 0.84, 0.92, 0.92, 0.96, concreteDark())
      addBox(g, -0.46, -0.44, 0.96, 0.46, 0.44, 1.24, glass())
      addBox(g, -0.52, -0.48, 1.24, 0.52, 0.48, 1.32, steel())
      // Corner alignment rods
      const guide = stdMat(0x59c7ff, { opacity: 0.46 })
      addBox(g, -0.92, 0.88, -0.90, -0.88, 0.92, 0.84, guide)
      addBox(g, 0.88, -0.92, -0.90, 0.92, -0.88, 0.84, guide)
      break
    }

    case 'charts': {
      // 3D isometric telemetry bar chart on concrete plinth
      addBox(g, -1.04, -0.86, -0.76, 1.04, 0.86, -0.58, concreteDark())
      addBox(g, -1.04, 0.76, -0.58, 1.04, 0.86, 0.84, stdMat(0x384d61, { opacity: 0.65 }))
      const bars = [
        { x: -0.68, h: 0.56, c: 0x3da8f5 },
        { x: -0.23, h: 1.08, c: 0x33d1e0 },
        { x: 0.22, h: 0.78, c: 0x57dba3 },
        { x: 0.67, h: 1.32, c: 0xf5b838 },
      ]
      for (const b of bars) {
        addBox(g, b.x - 0.16, -0.32, -0.58, b.x + 0.16, 0.32, -0.58 + b.h, stdMat(b.c, { roughness: 0.42 }))
      }
      addBox(g, -0.96, -0.76, -0.58, 0.96, -0.70, -0.55, cyan())
      break
    }

    case 'walk': {
      // Google Maps Pegman drop-in over a sunlit station platform tile with glowing green/cyan target ring
      addBox(g, -1.04, -0.96, -0.78, 1.04, 0.96, -0.60, concrete())
      addBox(g, -1.00, 0.56, -0.60, 1.00, 0.68, -0.57, yellow())
      // Subtle low back platform wall so it reads unmistakably as a station floor
      addBox(g, -1.04, 0.80, -0.60, 1.04, 0.96, -0.10, wall())
      addBox(g, -1.04, -0.96, -0.60, -0.88, 0.96, -0.10, wall())

      // Glowing green-cyan landing pad & concentric drop ring on the platform
      const ringDisc = new THREE.Mesh(
        new THREE.CircleGeometry(0.56, 28),
        stdMat(0x2fd06a, { roughness: 0.3, opacity: 0.34, doubleSided: true }),
      )
      ringDisc.position.set(0.06, -0.10, -0.585)
      g.add(ringDisc)
      const ringOuter = new THREE.Mesh(
        new THREE.RingGeometry(0.50, 0.60, 32),
        stdMat(0x24d17c, { roughness: 0.25, doubleSided: true }),
      )
      ringOuter.position.set(0.06, -0.10, -0.578)
      g.add(ringOuter)
      const ringInner = new THREE.Mesh(
        new THREE.RingGeometry(0.18, 0.24, 24),
        stdMat(0x38c2ff, { roughness: 0.25, doubleSided: true }),
      )
      ringInner.position.set(0.06, -0.10, -0.575)
      g.add(ringInner)

      // Golden Google Maps Pegman figure hovering slightly above the drop ring, facing the isometric viewer
      const peg = new THREE.Group()
      peg.position.set(0.06, -0.10, -0.34)
      peg.rotation.z = Math.PI * 0.22
      const gold = stdMat(0xffc107, { roughness: 0.34, metalness: 0.04 })
      const goldShade = stdMat(0xe69500, { roughness: 0.42, metalness: 0.04 })
      const scarf = stdMat(0xe04826, { roughness: 0.5 })

      // Two legs
      addCylinder(peg, -0.12, 0, 0.0, 0.38, 0.095, gold, 14)
      addCylinder(peg, 0.12, 0, 0.0, 0.38, 0.095, gold, 14)
      // Torso
      addBox(peg, -0.22, -0.12, 0.34, 0.22, 0.12, 0.86, gold)
      // Side shading edge + red-orange collar/scarf V on front (-Y)
      addBox(peg, 0.19, -0.12, 0.34, 0.24, 0.12, 0.86, goldShade)
      addBox(peg, -0.12, -0.135, 0.70, 0.12, -0.11, 0.86, scarf)
      addBox(peg, -0.07, -0.138, 0.62, 0.07, -0.11, 0.72, scarf)
      // Left arm lowered slightly out
      const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.068, 0.44, 12), gold)
      leftArm.rotation.x = Math.PI / 2
      leftArm.rotation.y = 0.24
      leftArm.position.set(-0.31, 0, 0.62)
      peg.add(leftArm)
      // Right arm raised high waving (iconic Pegman pose)
      addCylinder(peg, 0.29, 0, 0.74, 1.24, 0.075, gold, 12)
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.078, 12, 10), gold)
      hand.position.set(0.29, 0, 1.24)
      peg.add(hand)
      // Rounded Pegman head
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 14), gold)
      head.position.set(0, 0, 1.07)
      peg.add(head)
      g.add(peg)
      break
    }
  }

  return g
}
