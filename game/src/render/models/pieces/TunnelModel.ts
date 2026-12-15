import * as THREE from 'three'
import type { Module, TunnelFixture } from '../../../sim/types.ts'
import type { TrackModule } from '../../../sim/track.ts'
import { TUNNEL_CENTRE, TUNNEL_FIXTURE_SIZE, TUNNEL_RADIUS, type TunnelCasing } from '../../../sim/tunnel.ts'
import { placeLocal, slab, type ModelMaterials } from '../PieceBuilder.ts'
import { atLeastBalanced, isHighDetail, isLowDetail, tierBeamGeometry, tierCylinderGeometry, tierSegments } from '../tierGeometry.ts'

/** Wall pieces use a backing plane at y=0. The conduit starts at floor z=0. */
export function buildTunnelFixture(g: THREE.Group, mats: ModelMaterials, variant: TunnelFixture, length = 1): void {
  const box = (name: string, mat: THREE.Material, x: number, y: number, z: number, w: number, d: number, h: number) => {
    slab(g, mat, x, y, z, w, d, h).name = name
  }
  const pipe = (name: string, mat: THREE.Material, y: number, z: number, r: number) => {
    const mesh = new THREE.Mesh(tierCylinderGeometry(r, r, length, 8, 5, 3, true), mat)
    mesh.name = name
    mesh.rotateZ(Math.PI / 2)
    mesh.position.set(0, y, z)
    g.add(mesh)
  }
  switch (variant) {
    case 'wall-light':
      box('tunnel-light-bracket', mats.darkSteel, 0, .025, 0, .83, .05, .18)
      box('tunnel-light-housing', mats.steel, 0, .071, 0, .79, .056, .14)
      box('tunnel-light-diffuser', mats.lightDiffuser, 0, .112, 0, .68, .033, .10)
      if (isHighDetail()) for (const x of [-.365, .365]) box('tunnel-light-end-cap', mats.darkSteel, x, .105, 0, .054, .046, .15)
      break
    case 'cable-rack':
      for (const z of [-.115, -.039, .039, .115]) pipe('tunnel-cable', z === -.039 ? mats.wood : mats.trainDark, .096, z, .026)
      for (const x of [-.36, .36]) {
        box('tunnel-cable-bracket', mats.steel, x * length, .044, 0, .055, .088, .32)
        if (isHighDetail()) box('tunnel-cable-strap', mats.darkSteel, x * length, .12, 0, .035, .033, .30)
      }
      break
    case 'floor-conduit':
      pipe('tunnel-floor-conduit', mats.darkSteel, -.065, .074, .055)
      pipe('tunnel-floor-conduit', mats.steel, .067, .052, .034)
      const saddles = Math.max(2, Math.ceil(length / 2))
      for (let i = 0; i < saddles; i++) box('tunnel-conduit-saddle', mats.steel,
        ((i + .5) / saddles - .5) * length, 0, .015, .075, .27, .03)
      break
    default:
      box('tunnel-junction-box', mats.darkSteel, 0, .065, 0, .41, .13, .52)
      box('tunnel-junction-cover', mats.steel, 0, .129, .012, .365, .055, .46)
      if (isHighDetail()) {
        box('tunnel-junction-warning', mats.psu, -.071, .158, .092, .09, .004, .08)
        box('tunnel-junction-latch', mats.trainDark, .132, .158, -.015, .04, .004, .08)
      }
      break
  }
}

export function buildStandaloneTunnelFixture(mod: Extract<Module, { type: 'tunnel-fixture' }>, mats: ModelMaterials): THREE.Group {
  const fixture = new THREE.Group()
  const group = new THREE.Group()
  const [w, d, h] = TUNNEL_FIXTURE_SIZE[mod.cfg.variant] ?? TUNNEL_FIXTURE_SIZE['junction-box']
  const floor = mod.cfg.variant === 'floor-conduit'
  if (!floor) fixture.position.set(0, -.5, h / 2)
  if (isLowDetail()) {
    const low = new THREE.PlaneGeometry(w, floor ? d : h)
    if (floor) low.translate(0, 0, h)
    else low.rotateX(-Math.PI / 2).translate(0, d, 0)
    if (mod.cfg.variant !== 'wall-light') {
      // The reverse face keeps the silhouette visible from behind with one-sided materials.
      low.setIndex([0, 2, 1, 2, 3, 1, 0, 1, 2, 2, 1, 3])
    }
    const spec: Record<TunnelFixture, readonly [string, THREE.Material]> = {
      'floor-conduit': ['tunnel-conduit-saddle', mats.steel],
      'cable-rack': ['tunnel-cable-strap', mats.darkSteel],
      'wall-light': ['tunnel-light-diffuser', mats.lightDiffuser],
      'junction-box': ['tunnel-junction-cover', mats.steel],
    }
    const [name, mat] = spec[mod.cfg.variant] ?? spec['junction-box']
    const mesh = new THREE.Mesh(low, mat)
    mesh.name = name
    fixture.add(mesh)
  } else {
    buildTunnelFixture(fixture, mats, mod.cfg.variant)
  }
  group.add(fixture)
  return placeLocal(group, mod)
}

type Point = [number, number, number]

/** A square-sided sleeve with an open, circular void cut through both ends. */
export function buildRoundTunnel(g: THREE.Group, mats: ModelMaterials, mod: TrackModule, casingDimensions: TunnelCasing, finish?: THREE.Material): void {
  const sectors = tierSegments(48, 24, 12)
  const step = 2 * Math.PI / sectors
  const high = isHighDetail()
  const low = isLowDetail()
  const depth = mod.d ?? 1
  const cy = (depth - 1) / 2, cx = (mod.w - 1) / 2
  const [left, right, casingBottom, casingTop] = casingDimensions
  const leftBore = left - .075, rightBore = right - .075
  const top = casingTop - TUNNEL_CENTRE, bottom = TUNNEL_CENTRE - casingBottom
  const start = -.5, end = mod.w - .5
  const polar = (x: number, a: number, r: number): Point => [x, cy + Math.min(rightBore, Math.max(-leftBore, r * Math.cos(a))), TUNNEL_CENTRE + r * Math.sin(a)]
  const outer = (x: number, a: number): Point => {
    const y = Math.cos(a), z = Math.sin(a)
    const r = Math.min((y >= 0 ? right : left) / Math.abs(y), (z >= 0 ? top : bottom) / Math.abs(z))
    return [x, cy + r * y, TUNNEL_CENTRE + r * z]
  }
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], indices: number[] = [], uvs: number[] = []
  const concrete = new THREE.Color(0xa8a49a)
  const joint = new THREE.Color(0x69675f)
  const casing = new THREE.Color(finish ? 0xffffff : 0x888b89)
  const lampSpacing = Math.min(5, mod.w)
  const lampCount = Math.ceil(mod.w / lampSpacing - .5)
  const lampAngle = leftBore < TUNNEL_RADIUS ? 2.24 : Math.PI * .80
  const lampX = (index: number) => start + (index + .5) * lampSpacing
  const quad = (a: Point, b: Point, c: Point, d: Point, normal: Point, shades: readonly THREE.Color[]) => {
    const first = positions.length / 3
    const cross = new THREE.Vector3().subVectors(new THREE.Vector3(...b), new THREE.Vector3(...a))
      .cross(new THREE.Vector3().subVectors(new THREE.Vector3(...c), new THREE.Vector3(...a)))
    for (const [i, point] of [a, b, c, d].entries()) {
      positions.push(...point)
      normals.push(...normal)
      colors.push(...shades[i].toArray())
      uvs.push(normal[0] ? point[1] : point[0], normal[2] ? point[1] : point[2])
    }
    if (cross.dot(new THREE.Vector3(...normal)) > 0) indices.push(first, first + 1, first + 2, first, first + 2, first + 3)
    else indices.push(first, first + 2, first + 1, first, first + 3, first + 2)
  }
  const addMesh = (name: string, material: THREE.Material) => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geometry.setIndex(indices)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = name
    // 隐藏墙壁: the bore's casing and lining are the tunnel's walls.
    if (name === 'tunnel-casing' || name === 'tunnel-concrete-lining') mesh.userData.wall = true
    g.add(mesh)
    positions.length = normals.length = colors.length = indices.length = uvs.length = 0
  }
  const flat = (a: Point, b: Point, c: Point, d: Point, normal: Point) => quad(a, b, c, d, normal, [casing, casing, casing, casing])
  // Explicit corners keep the outer faces planar even when the casing is wider than it is tall.
  const corners = [Math.atan2(top, right), Math.PI - Math.atan2(top, left), Math.PI + Math.atan2(bottom, left), 2 * Math.PI - Math.atan2(bottom, right)]
  const rimAngles = [...Array.from({ length: sectors }, (_, i) => i * step), ...corners]
    .sort((a, b) => a - b).filter((a, i, all) => i === 0 || a - all[i - 1] > 1e-7)
  const rimInner = (x: number, angle: number): Point => {
    const sector = Math.floor(angle / step) * step
    const a = polar(x, sector, TUNNEL_RADIUS), b = polar(x, sector + step, TUNNEL_RADIUS)
    const t = Math.sin(angle - sector) / (Math.sin(angle - sector) + Math.sin(sector + step - angle))
    return [x, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
  }
  for (let i = 0; i < rimAngles.length; i++) {
    const a = rimAngles[i], b = rimAngles[i + 1] ?? 2 * Math.PI
    for (const [x, sign] of [[start, -1], [end, 1]]) {
      // Recess the profile slightly behind the rail bed end to keep their concrete faces distinct.
      const innerX = x - sign * .012
      flat(outer(x, a), outer(x, b), rimInner(innerX, b), rimInner(innerX, a), [sign, 0, 0])
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4]
    const outward: Point = i === 0 ? [0, 0, 1] : i === 1 ? [0, -1, 0] : i === 2 ? [0, 0, -1] : [0, 1, 0]
    flat(outer(start, a), outer(end, a), outer(end, b), outer(start, b), outward)
  }
  addMesh('tunnel-casing', finish ?? mats.outdoorSurface)

  const ringCount = low ? 1 : Math.ceil(mod.w / 1.25)
  const panelSpan = Math.max(1, Math.round(sectors / 6))
  for (let ring = 0; ring < ringCount; ring++) {
    const lo = start + ring * mod.w / ringCount
    const hi = start + (ring + 1) * mod.w / ringCount
    const seam = ring % 2 === 0 ? 0 : Math.floor(panelSpan / 2)
    for (let i = 0; i < sectors; i++) {
      const a = i * step, b = (i + 1) * step
      const ay = polar(0, a, TUNNEL_RADIUS)[1], by = polar(0, b, TUNNEL_RADIUS)[1]
      const normal: Point = ay === by ? [0, ay > cy ? -1 : 1, 0] : [0, -Math.cos((a + b) / 2), -Math.sin((a + b) / 2)]
      const panel = Math.floor(((i - seam + sectors) % sectors) / panelSpan)
      const shade = (x: number, angle: number, base: THREE.Color) => {
        const lamp = THREE.MathUtils.clamp(Math.round((x - start) / lampSpacing - .5), 0, lampCount - 1)
        const offset = x - lampX(lamp)
        const glow = Math.exp(-offset * offset * .8 + (Math.cos(angle - lampAngle) - 1) * 5)
        const variation = .88 + .06 * Math.sin(ring * 8.31 + panel * 2.91) + .04 * Math.cos(3 * angle + ring)
        return base.clone().multiplyScalar(variation + glow * .64)
      }
      const middleStart = high && ring > 0 ? lo + .014 : lo
      const middleEnd = high && ring < ringCount - 1 ? hi - .014 : hi
      const panelJoint = high && (i - seam) % 8 === 0
      const strip = (x0: number, x1: number, r0: number, r1: number, base: THREE.Color) => {
        quad(polar(x0, a, r0), polar(x1, a, r1), polar(x1, b, r1), polar(x0, b, r0), normal,
          [shade(x0, a, base), shade(x1, a, base), shade(x1, b, base), shade(x0, b, base)])
      }
      if (high && ring > 0) strip(lo, middleStart, TUNNEL_RADIUS + .021, TUNNEL_RADIUS, joint)
      strip(middleStart, middleEnd, TUNNEL_RADIUS, TUNNEL_RADIUS, concrete)
      if (high && ring < ringCount - 1) strip(middleEnd, hi, TUNNEL_RADIUS, TUNNEL_RADIUS + .021, joint)
      if (panelJoint) {
        const r = TUNNEL_RADIUS - .005
        quad(polar(middleStart, a, r), polar(middleEnd, a, r), polar(middleEnd, a + .008, r), polar(middleStart, a + .008, r), normal, [joint, joint, joint, joint])
        const socket = (lo + hi) / 2
        const socketRadius = TUNNEL_RADIUS - .009
        quad(polar(socket - .035, a + .040, socketRadius), polar(socket + .035, a + .040, socketRadius),
          polar(socket + .035, a + .069, socketRadius), polar(socket - .035, a + .069, socketRadius), normal, [joint, joint, joint, joint])
      }
    }
  }
  addMesh('tunnel-concrete-lining', mats.outdoorSurface)

  for (const side of [-1, 1]) {
    const walkwayWidth = Math.min(.62, (side < 0 ? left : right) - 1.62)
    const walkway = new THREE.Mesh(tierBeamGeometry(mod.w - .032, walkwayWidth, .39, 'x'), mats.ballastSleeper)
    walkway.position.set(cx, cy + side * (1.62 + walkwayWidth / 2), .075)
    walkway.name = 'tunnel-service-walkway'
    g.add(walkway)
    if (high) slab(g, mats.trainDark, cx, cy + side * 1.64, .277, mod.w - .032, .043, .015).name = 'tunnel-drainage-channel'
  }
  if (!atLeastBalanced()) return
  const wallFixture = (variant: TunnelFixture, x: number, a: number, length?: number) => {
    const fixture = new THREE.Group()
    fixture.position.set(...polar(x, a, TUNNEL_RADIUS - (variant === 'cable-rack' ? .013 : .025)))
    fixture.rotation.x = a + Math.PI
    buildTunnelFixture(fixture, mats, variant, length)
    g.add(fixture)
  }
  const racks = Math.ceil(mod.w / 2)
  for (let i = 0; i < racks; i++) {
    const length = mod.w / racks
    if (rightBore >= TUNNEL_RADIUS) wallFixture('cable-rack', start + (i + .5) * length, .11, length)
    if (leftBore >= TUNNEL_RADIUS) wallFixture('cable-rack', start + (i + .5) * length, Math.PI + .13, length)
  }
  for (let i = 0; i < lampCount; i++) {
    const x = lampX(i)
    wallFixture('wall-light', x, lampAngle)
    if (high && x + .8 < end && rightBore >= TUNNEL_RADIUS) wallFixture('junction-box', x + .55, .37)
  }
  const conduit = new THREE.Group()
  conduit.position.set(cx, cy + (rightBore < TUNNEL_RADIUS ? -1.78 : 1.78), .27)
  buildTunnelFixture(conduit, mats, 'floor-conduit', mod.w)
  g.add(conduit)
}
