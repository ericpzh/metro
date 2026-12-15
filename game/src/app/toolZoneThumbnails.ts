// Real-model 3D thumbnails for the 4 工具 (`ToolsFolder.tsx`) and 9 分区 (`ZoneFolder.tsx`) tiles.
//
// Composes the game's actual procedural 3D models (`buildModule`) and meshed floor slabs
// (`blockSection`) with the exact overlay colours from `sim/zones.ts` so every tile
// looks cohesive with the rest of the build rail.

import * as THREE from 'three'
import { createModule } from '../build/model.ts'
import { buildModule, type ModuleContext } from '../render/models.ts'
import type { FinishId, Module, StationData } from '../sim/types.ts'
import { ZONE_PAINT_LIST } from '../sim/zones.ts'
import type { ToolThumbnailKey, ZoneThumbnailKey } from './moduleThumbnailAssets.ts'

export type BlockSectionFn = (width: number, depth: number, height: number, shape?: undefined, finish?: FinishId) => THREE.Group

function zoneColour(id: ZoneThumbnailKey): number {
  return ZONE_PAINT_LIST.find((z) => z.id === id)?.colour ?? 0x9aa2ab
}

function thinSlab(blockSection: BlockSectionFn, width: number, depth: number, finish?: FinishId): THREE.Group {
  const slab = blockSection(width, depth, 1, undefined, finish)
  slab.scale.z = 0.28
  slab.position.z = 0.72
  return slab
}

function addZoneTint(group: THREE.Group, width: number, depth: number, colour: number, opacity = 0.76): void {
  const mat = new THREE.MeshStandardMaterial({
    color: colour,
    roughness: 0.55,
    metalness: 0.02,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const tileGeo = new THREE.PlaneGeometry(0.95, 0.95)
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < depth; y++) {
      const q = new THREE.Mesh(tileGeo, mat)
      q.position.set(x + 0.5, y + 0.5, 1.018)
      group.add(q)
    }
  }
}

function addWireframeBox(
  group: THREE.Group,
  box: THREE.Box3,
  thickness: number,
  color: number,
  opacity = 0.92,
): void {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.3,
    metalness: 0.1,
    transparent: opacity < 0.99,
    opacity,
  })
  const { min, max } = box
  const t = thickness
  const seg = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat)
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    group.add(m)
  }
  // 4 verticals
  seg(min.x, min.y, min.z, min.x + t, min.y + t, max.z)
  seg(max.x - t, min.y, min.z, max.x, min.y + t, max.z)
  seg(min.x, max.y - t, min.z, min.x + t, max.y, max.z)
  seg(max.x - t, max.y - t, min.z, max.x, max.y, max.z)
  // Top rim
  seg(min.x, min.y, max.z - t, max.x, min.y + t, max.z)
  seg(min.x, max.y - t, max.z - t, max.x, max.y, max.z)
  seg(min.x, min.y, max.z - t, min.x + t, max.y, max.z)
  seg(max.x - t, min.y, max.z - t, max.x, max.y, max.z)
  // Bottom rim
  seg(min.x, min.y, min.z, max.x, min.y + t, min.z + t)
  seg(min.x, max.y - t, min.z, max.x, max.y, min.z + t)
  seg(min.x, min.y, min.z, min.x + t, max.y, min.z + t)
  seg(max.x - t, min.y, min.z, max.x, max.y, min.z + t)
}

function tintObject(root: THREE.Object3D, color: number, opacity: number): void {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.45,
    metalness: 0.05,
    transparent: true,
    opacity,
    depthWrite: false,
  })
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (mesh.isMesh) mesh.material = mat
  })
}

function place(group: THREE.Group, mod: Module, ctx: ModuleContext): THREE.Object3D | null {
  const built = buildModule(mod, ctx)
  if (built) group.add(built)
  return built
}

export function buildZoneThumbnail(
  key: ZoneThumbnailKey,
  ctx: ModuleContext,
  station: StationData,
  blockSection: BlockSectionFn,
): THREE.Group {
  const g = new THREE.Group()
  station.modules = []

  switch (key) {
    case 'none': {
      // Unpainted concrete floor slab + clean dashed cyan-grey outline (no zone tint)
      g.add(thinSlab(blockSection, 3, 3))
      const frameBox = new THREE.Box3(new THREE.Vector3(0.12, 0.12, 1.01), new THREE.Vector3(2.88, 2.88, 1.12))
      addWireframeBox(g, frameBox, 0.06, 0x8dbce0, 0.65)
      break
    }

    case 'outside': {
      g.add(thinSlab(blockSection, 3, 3))
      addZoneTint(g, 3, 3, zoneColour(key), 0.80)
      place(g, { id: 'z-tree', type: 'tree', x: 0, y: 1, z: 0, rot: 0, cfg: { variant: 'oak' } }, ctx)
      const exit = createModule('exit-virtual', 0, 0, 0, 'z-exit') as Extract<Module, { type: 'exit' }>
      exit.cfg.name = 'A口'
      station.modules = [exit]
      place(g, { id: 'z-post', type: 'guidepost', x: 2, y: 0, z: 0, rot: 0, cfg: { exitId: exit.id } }, ctx)
      station.modules = []
      break
    }

    case 'unpaid': {
      g.add(thinSlab(blockSection, 3, 2))
      addZoneTint(g, 3, 2, zoneColour(key), 0.76)
      place(g, { id: 'z-tvm-1', type: 'tvm', x: 0, y: 1, z: 0, rot: 0, cfg: {} }, ctx)
      place(g, { id: 'z-tvm-2', type: 'tvm', x: 1, y: 1, z: 0, rot: 0, cfg: {} }, ctx)
      break
    }

    case 'paid': {
      g.add(thinSlab(blockSection, 3, 2))
      addZoneTint(g, 3, 2, zoneColour(key), 0.76)
      place(g, { id: 'z-gate-1', type: 'gate', x: 0, y: 1, z: 0, rot: 0, cfg: { dir: 'both' } }, ctx)
      const rightGate = place(g, { id: 'z-gate-2', type: 'gate', x: 1, y: 1, z: 0, rot: 0, cfg: { dir: 'both' } }, ctx)
      const farLeaf = (rightGate?.userData.wing as THREE.Group | undefined)?.getObjectByName('right-leaf')
      if (farLeaf) farLeaf.visible = false
      break
    }

    case 'platform': {
      const length = 5
      g.add(blockSection(length, 3, 1))
      addZoneTint(g, length, 3, zoneColour(key), 0.78)
      const line = station.lines[0]
      place(g, {
        id: 'z-psd',
        type: 'platform-edge',
        x: 0,
        y: 0,
        z: 0,
        w: length,
        cfg: { name: station.name, line: line?.id ?? '1', dir: 'up', side: 'left', psd: 'full' },
      }, ctx)
      place(g, { id: 'z-track', type: 'track', x: 0, y: -2, z: 0, w: length, d: 3, cfg: { line: line?.id ?? '1', power: 'third-rail' } }, ctx)
      break
    }

    case 'restricted': {
      g.add(thinSlab(blockSection, 3, 2))
      addZoneTint(g, 3, 2, zoneColour(key), 0.78)
      const cab = createModule('electrical-cabinet', 0, 1, 0, 'z-cab')
      if (cab) place(g, cab, ctx)
      break
    }

    case 'store': {
      g.add(thinSlab(blockSection, 3, 3))
      addZoneTint(g, 3, 3, zoneColour(key), 0.78)
      const shelf = createModule('shelf', 0, 2, 0, 'z-shelf')
      if (shelf) place(g, shelf, ctx)
      const counter = createModule('checkout', 0, 0, 0, 'z-checkout')
      if (counter) place(g, counter, ctx)
      break
    }

    case 'toilet': {
      g.add(thinSlab(blockSection, 3, 2))
      addZoneTint(g, 3, 2, zoneColour(key), 0.78)
      place(g, { id: 'z-cubicle', type: 'cubicle', x: 0, y: 1, z: 0, rot: 0, cfg: {} }, ctx)
      place(g, { id: 'z-sink', type: 'sink', x: 2, y: 1, z: 0, rot: 0, cfg: {} }, ctx)
      break
    }

    case 'office': {
      g.add(thinSlab(blockSection, 2, 2))
      addZoneTint(g, 2, 2, zoneColour(key), 0.78)
      place(g, { id: 'z-desk', type: 'desk', x: 0, y: 1, z: 0, rot: 0, cfg: {} }, ctx)
      break
    }
  }

  return g
}

function build3DCursor(): THREE.Group {
  // Classic beveled 3D arrow cursor (ExtrudeGeometry) standing cleanly in 3D space
  const shape = new THREE.Shape()
  shape.moveTo(0, 0)
  shape.lineTo(0, -1.05)
  shape.lineTo(0.28, -0.78)
  shape.lineTo(0.46, -1.16)
  shape.lineTo(0.64, -1.07)
  shape.lineTo(0.46, -0.69)
  shape.lineTo(0.80, -0.69)
  shape.closePath()
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 2,
  })
  geo.center()
  const group = new THREE.Group()
  const body = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0xf4f8fc, roughness: 0.28, metalness: 0.08 }),
  )
  group.add(body)
  // Dark blueprint outline backing for contrast against light & dark themes
  const rim = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0x16283d, roughness: 0.55 }),
  )
  rim.scale.set(1.08, 1.08, 0.85)
  rim.position.z = -0.02
  group.add(rim)
  return group
}

function build3DHand(): THREE.Group {
  // Sculpted beveled 3D open/grabbing hand matching build3DCursor's crisp white + navy-rim style
  const group = new THREE.Group()
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf5f9fd, roughness: 0.28, metalness: 0.06 })
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x16283d, roughness: 0.55 })
  const creaseMat = new THREE.MeshStandardMaterial({ color: 0xc2d0de, roughness: 0.45 })

  // Smooth hand silhouette in local XY (wrist at bottom, fingers pointing up)
  const s = new THREE.Shape()
  // Start at bottom-left of wrist
  s.moveTo(-0.30, -0.62)
  // Left side of palm curving out to thumb base
  s.quadraticCurveTo(-0.42, -0.44, -0.46, -0.22)
  // Thumb extending left-upward
  s.quadraticCurveTo(-0.62, -0.06, -0.68, 0.08)
  s.quadraticCurveTo(-0.74, 0.20, -0.60, 0.26)
  s.quadraticCurveTo(-0.48, 0.30, -0.38, 0.14)
  // Web between thumb and index finger
  s.quadraticCurveTo(-0.34, 0.06, -0.32, 0.16)
  // Index finger
  s.lineTo(-0.32, 0.62)
  s.absarc(-0.23, 0.62, 0.09, Math.PI, 0, true)
  s.lineTo(-0.14, 0.22)
  // Middle finger (tallest)
  s.lineTo(-0.11, 0.72)
  s.absarc(-0.02, 0.72, 0.09, Math.PI, 0, true)
  s.lineTo(0.07, 0.22)
  // Ring finger
  s.lineTo(0.10, 0.66)
  s.absarc(0.19, 0.66, 0.09, Math.PI, 0, true)
  s.lineTo(0.28, 0.18)
  // Pinky finger
  s.lineTo(0.31, 0.48)
  s.absarc(0.39, 0.48, 0.08, Math.PI, 0, true)
  s.lineTo(0.47, -0.14)
  // Right side of palm curving down to wrist
  s.quadraticCurveTo(0.46, -0.44, 0.28, -0.62)
  // Rounded wrist bottom
  s.quadraticCurveTo(0.0, -0.68, -0.30, -0.62)
  s.closePath()

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.045,
    bevelSegments: 4,
    curveSegments: 16,
  })
  geo.center()

  const body = new THREE.Mesh(geo, whiteMat)
  group.add(body)

  // Subtle dark navy 3D backing rim (matching build3DCursor)
  const rim = new THREE.Mesh(geo, rimMat)
  rim.scale.set(1.07, 1.07, 0.88)
  rim.position.z = -0.025
  group.add(rim)

  // Subtle palm knuckle crease detail on front face
  for (const x of [-0.14, 0.08, 0.28]) {
    const crease = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.16, 4, 8), creaseMat)
    crease.position.set(x, -0.18, 0.115)
    group.add(crease)
  }

  return group
}

function build3DBulldozer(): THREE.Group {
  // Compact stylized 3D yellow & charcoal bulldozer facing +X
  const g = new THREE.Group()
  const yellow = new THREE.MeshStandardMaterial({ color: 0xf5b82e, roughness: 0.42, metalness: 0.18 })
  const dark = new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.72, metalness: 0.25 })
  const steel = new THREE.MeshStandardMaterial({ color: 0x626e7c, roughness: 0.38, metalness: 0.55 })
  const glass = new THREE.MeshStandardMaterial({ color: 0x2b455e, roughness: 0.18, metalness: 0.35 })

  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat)
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    g.add(m)
    return m
  }

  // Two heavy crawler tracks with rounded end rollers
  for (const side of [-0.46, 0.46]) {
    box(-0.62, side - 0.15, 0.02, 0.34, side + 0.15, 0.36, dark)
    for (const rx of [-0.62, 0.34]) {
      const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.30, 14), dark)
      roller.position.set(rx, side, 0.19)
      g.add(roller)
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.32, 10), yellow)
      hub.position.set(rx, side, 0.19)
      g.add(hub)
    }
  }

  // Chassis & engine hood
  box(-0.68, -0.34, 0.24, 0.38, 0.34, 0.74, yellow)
  // Dark radiator grille on front of hood
  box(0.36, -0.24, 0.34, 0.40, 0.24, 0.68, dark)
  // Exhaust stack
  const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.38, 10), dark)
  stack.rotation.x = Math.PI / 2
  stack.position.set(0.14, 0.20, 0.90)
  g.add(stack)

  // Operator cab (ROPS frame + dark tinted glass)
  box(-0.64, -0.30, 0.74, -0.04, 0.30, 1.24, yellow)
  box(-0.56, -0.31, 0.80, -0.10, 0.31, 1.16, glass)
  box(-0.65, -0.22, 0.80, -0.03, 0.22, 1.16, glass)
  // Cab roof overhang
  box(-0.70, -0.34, 1.22, 0.02, 0.34, 1.30, yellow)

  // Push arms connecting chassis to front blade
  box(0.18, -0.44, 0.14, 0.68, -0.34, 0.24, dark)
  box(0.18, 0.34, 0.14, 0.68, 0.44, 0.24, dark)

  // Curved steel bulldozer blade
  const blade = box(0.64, -0.66, 0.06, 0.78, 0.66, 0.74, yellow)
  blade.rotation.y = -0.24
  const edge = box(0.74, -0.67, 0.02, 0.82, 0.67, 0.16, steel)
  edge.rotation.y = -0.24

  return g
}

export function buildToolThumbnail(
  key: ToolThumbnailKey,
  ctx: ModuleContext,
  station: StationData,
  blockSection: BlockSectionFn,
): THREE.Group {
  const g = new THREE.Group()
  station.modules = []

  switch (key) {
    case 'select': {
      // Hero 3D Cursor (~65% of tile) pointing at a compact selected TVM in its cyan box
      const base = thinSlab(blockSection, 2, 2)
      base.scale.set(0.72, 0.72, 0.24)
      base.position.set(0.15, 0.25, 0.76)
      g.add(base)
      const tvm = place(g, { id: 't-sel-tvm', type: 'tvm', x: 0, y: 0, z: 0, rot: 0, cfg: {} }, ctx)
      if (tvm) {
        tvm.scale.setScalar(0.62)
        tvm.position.set(0.55, 0.72, 1.0)
        tvm.updateMatrixWorld(true)
        const box = new THREE.Box3().setFromObject(tvm).expandByScalar(0.08)
        addWireframeBox(g, box, 0.055, 0x38bdff, 0.96)
      }
      const cursor = build3DCursor()
      cursor.position.set(1.36, 0.16, 1.62)
      cursor.rotation.set(Math.PI / 2 - 0.36, 0, Math.atan2(1, 1.2))
      cursor.scale.setScalar(1.78)
      g.add(cursor)
      break
    }

    case 'pick': {
      // Hero 3D Glass Eyedropper (~65% of tile) dipping onto a compact blue enamel sample block
      const sample = blockSection(2, 2, 1, undefined, 'wall.enamel')
      sample.scale.set(0.75, 0.75, 0.52)
      sample.position.set(0.10, 0.10, 0.48)
      g.add(sample)
      const dropper = new THREE.Group()
      const tip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.04, 0.58, 16),
        new THREE.MeshStandardMaterial({ color: 0x38bdff, roughness: 0.25, metalness: 0.05 }),
      )
      tip.position.y = 0.29
      dropper.add(tip)

      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.17, 0.145, 1.08, 18),
        new THREE.MeshStandardMaterial({ color: 0xdff4ff, roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.58 }),
      )
      barrel.position.y = 1.08
      dropper.add(barrel)

      const liquid = new THREE.Mesh(
        new THREE.CylinderGeometry(0.115, 0.105, 0.66, 16),
        new THREE.MeshStandardMaterial({ color: 0x38bdff, roughness: 0.28 }),
      )
      liquid.position.y = 0.85
      dropper.add(liquid)

      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.27, 0.27, 0.20, 18),
        new THREE.MeshStandardMaterial({ color: 0xe6edf5, roughness: 0.35, metalness: 0.45 }),
      )
      collar.position.y = 1.68
      dropper.add(collar)

      const bulb = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.23, 0.48, 8, 16),
        new THREE.MeshStandardMaterial({ color: 0x2c3540, roughness: 0.72 }),
      )
      bulb.position.y = 2.15
      dropper.add(bulb)

      dropper.scale.setScalar(1.38)
      dropper.rotation.set(Math.PI / 2 - 0.48, 0, -0.58)
      dropper.position.set(0.82, 0.82, 1.02)
      g.add(dropper)
      break
    }

    case 'move': {
      // Hero 3D Grabbing Hand (~65% of tile) lifting a compact TVM off its ghost clone
      const slab = thinSlab(blockSection, 3, 2)
      slab.scale.set(0.72, 0.72, 0.22)
      slab.position.set(0.15, 0.18, 0.78)
      g.add(slab)
      const ghost = place(g, { id: 't-move-ghost', type: 'tvm', x: 0, y: 0, z: 0, rot: 0, cfg: {} }, ctx)
      if (ghost) {
        ghost.scale.setScalar(0.56)
        ghost.position.set(0.32, 0.68, 1.0)
        tintObject(ghost, 0x5cc4ff, 0.36)
      }
      const moved = place(g, { id: 't-move-real', type: 'tvm', x: 0, y: 0, z: 0, rot: 0, cfg: {} }, ctx)
      if (moved) {
        moved.scale.setScalar(0.56)
        moved.position.set(1.52, 0.68, 1.24)
      }
      const hand = build3DHand()
      hand.position.set(1.72, 0.14, 1.98)
      hand.rotation.order = 'ZYX'
      hand.rotation.set(Math.PI / 2 - 0.42, 0, Math.atan2(1, 1.2) + 0.22)
      hand.scale.setScalar(1.08)
      g.add(hand)
      const arrowMat = new THREE.MeshStandardMaterial({ color: 0x38bdff, roughness: 0.3, metalness: 0.1 })
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.11, 0.11), arrowMat)
      shaft.position.set(0.76, 0.80, 2.28)
      g.add(shaft)
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.20, 0.32, 4), arrowMat)
      head.rotation.z = -Math.PI / 2
      head.position.set(1.12, 0.80, 2.28)
      g.add(head)
      break
    }

    case 'delete': {
      // Hero 3D Bulldozer (~68% of tile) pushing a compact tipping red-tinted TVM
      const slab = thinSlab(blockSection, 3, 2)
      slab.scale.set(0.88, 0.88, 0.22)
      slab.position.set(0.0, 0.08, 0.78)
      g.add(slab)
      const dozer = build3DBulldozer()
      dozer.position.set(1.02, 0.96, 1.0)
      dozer.scale.setScalar(1.38)
      g.add(dozer)
      const target = place(g, { id: 't-del-tvm', type: 'tvm', x: 0, y: 0, z: 0, rot: 0, cfg: {} }, ctx)
      if (target) {
        target.scale.setScalar(0.58)
        target.position.set(2.38, 0.78, 1.0)
        target.rotation.y = 0.24
        tintObject(target, 0xef4444, 0.74)
      }
      break
    }
  }

  return g
}
