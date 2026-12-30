import * as THREE from 'three'
import type { Module, TunnelFixture } from '../../../sim/types.ts'
import { rotateLocal, type TrackModule } from '../../../sim/track.ts'
import { TUNNEL_CENTRE, TUNNEL_FIXTURE_SIZE, TUNNEL_RADIUS, type TunnelCasing } from '../../../sim/tunnel.ts'
import { placeLocal, slab, type ModelMaterials } from '../PieceBuilder.ts'
import { atLeastBalanced, isHighDetail, isLowDetail, tierBeamGeometry, tierCylinderGeometry, tierSegments } from '../tierGeometry.ts'

/** Wall pieces use a backing plane at y=0. The conduit starts at floor z=0. */
export function buildTunnelFixture(g: THREE.Group, mats: ModelMaterials, variant: TunnelFixture, length = 1): void {
  const high = isHighDetail()
  const box = (name: string, mat: THREE.Material, x: number, y: number, z: number, w: number, d: number, h: number) => {
    slab(g, mat, x, y, z, w, d, h).name = name
  }
  const pipe = (name: string, mat: THREE.Material, x0: number, x1: number, y: number, z: number, r: number, highSeg = 10, balSeg = 6, openEnded = false) => {
    const span = Math.abs(x1 - x0)
    if (span < 1e-5) return
    const mesh = new THREE.Mesh(tierCylinderGeometry(r, r, span, Math.min(12, highSeg), Math.min(8, balSeg), 5, openEnded), mat)
    mesh.name = name
    mesh.rotateZ(Math.PI / 2)
    mesh.position.set((x0 + x1) / 2, y, z)
    g.add(mesh)
  }
  const cylY = (name: string, mat: THREE.Material, x: number, y0: number, y1: number, z: number, r: number, seg = 8) => {
    const span = Math.abs(y1 - y0)
    if (span < 1e-5) return
    const mesh = new THREE.Mesh(tierCylinderGeometry(r, r, span, seg, Math.max(6, seg >> 1), 4, false), mat)
    mesh.name = name
    mesh.position.set(x, (y0 + y1) / 2, z)
    g.add(mesh)
  }
  const cylZ = (name: string, mat: THREE.Material, x: number, y: number, z0: number, z1: number, r: number, seg = 8) => {
    const span = Math.abs(z1 - z0)
    if (span < 1e-5) return
    const mesh = new THREE.Mesh(tierCylinderGeometry(r, r, span, seg, Math.max(6, seg >> 1), 4, false), mat)
    mesh.name = name
    mesh.rotateX(Math.PI / 2)
    mesh.position.set(x, y, (z0 + z1) / 2)
    g.add(mesh)
  }
  switch (variant) {
    case 'wall-light':
      // Mounting channel + stamped wall ears + 4 corner hex anchor bolts
      box('tunnel-light-bracket', mats.darkSteel, 0, .013, 0, .79, .026, .166)
      for (const sx of [-1, 1]) {
        box('tunnel-light-ear', mats.darkSteel, sx * .392, .007, 0, .046, .014, .180)
        if (high) for (const sz of [-.064, .064]) {
          cylY('tunnel-light-bolt-washer', mats.steel, sx * .395, .014, .018, sz, .011, 6)
          cylY('tunnel-light-bolt', mats.steel, sx * .395, .018, .026, sz, .007, 6)
        }
      }
      // Cast-aluminium ribbed body + upper/lower gasket flanges
      box('tunnel-light-housing', mats.steel, 0, .052, 0, .76, .054, .138)
      for (const sz of [-.070, .070]) box('tunnel-light-flange', mats.darkSteel, 0, .068, sz, .74, .034, .012)
      // Rounded cylindrical polycarbonate diffuser lens (y = 0.080..0.128)
      pipe('tunnel-light-diffuser', mats.lightDiffuser, -.336, .336, .080, 0, .048, 16, 10, false)
      // Waterproof end caps + 4 stainless hex screws
      for (const sx of [-1, 1]) {
        box('tunnel-light-end-cap', mats.darkSteel, sx * .364, .092, 0, .056, .068, .150)
        if (high) for (const sz of [-.052, .052]) {
          cylY('tunnel-light-cap-screw', mats.steel, sx * .364, .125, .130, sz, .006, 6)
        }
      }
      if (high) {
        // Stainless diffuser retention toggle clips along top & bottom rails
        for (const x of [-.24, -.08, .08, .24]) {
          for (const sz of [-1, 1]) {
            box('tunnel-light-clip', mats.steel, x, .098, sz * .066, .020, .036, .014)
            box('tunnel-light-clip-latch', mats.darkSteel, x, .116, sz * .058, .014, .010, .018)
          }
        }
        // Right-side PG cable gland + locknut + flexible cable stub; left-side blind plug
        pipe('tunnel-light-gland-nut', mats.steel, .392, .401, .052, 0, .014, 6, 6)
        pipe('tunnel-light-gland', mats.darkSteel, .401, .412, .052, 0, .010, 10, 6)
        pipe('tunnel-light-cable-stub', mats.trainDark, .412, .415, .052, 0, .007, 8, 6)
        pipe('tunnel-light-plug', mats.darkSteel, -.404, -.392, .052, 0, .011, 8, 6)
      }
      break
    case 'cable-rack': {
      const cableZs = [-.115, -.039, .039, .115] as const
      for (const z of cableZs) {
        pipe('tunnel-cable', z === -.039 ? mats.wood : mats.trainDark, -length / 2, length / 2, .096, z, .026, 16, 10, true)
      }
      for (const x of [-.36, .36]) {
        const bx = x * length
        // Wall anchor plate + C-channel stanchion spine
        box('tunnel-cable-anchor-plate', mats.steel, bx, .007, 0, .072, .014, .320)
        box('tunnel-cable-bracket', mats.steel, bx, .038, 0, .048, .056, .292)
        // Front retaining strap bar
        box('tunnel-cable-strap', mats.darkSteel, bx, .128, 0, .030, .016, .300)
        if (high) {
          // Wall anchor bolts + washers at top and bottom of stanchion
          for (const sz of [-.142, .142]) {
            cylY('tunnel-cable-bolt-washer', mats.darkSteel, bx, .014, .018, sz, .011, 6)
            cylY('tunnel-cable-bolt', mats.darkSteel, bx, .018, .026, sz, .007, 6)
          }
          // Cantilever cradle arms + cable saddle clamp collars + clamping bolts
          for (const z of cableZs) {
            box('tunnel-cable-arm', mats.steel, bx, .082, z - .030, .040, .078, .012)
            pipe('tunnel-cable-collar', mats.darkSteel, bx - .013, bx + .013, .096, z, .029, 12, 8)
            cylY('tunnel-cable-clamp-bolt', mats.steel, bx, .134, .140, z, .0055, 6)
          }
          // Lower earthing lug clip
          box('tunnel-cable-earth-lug', mats.wood, bx, .024, -.154, .022, .020, .010)
        }
      }
      break
    }
    case 'floor-conduit': {
      // Main HV conduit and secondary signal conduit with smooth circular cross-sections
      pipe('tunnel-floor-conduit', mats.darkSteel, -length / 2, length / 2, -.065, .074, .055, 18, 10, true)
      pipe('tunnel-floor-conduit', mats.steel, -length / 2, length / 2, .067, .052, .034, 16, 10, true)
      const saddles = Math.max(2, Math.ceil(length / 2))
      for (let i = 0; i < saddles; i++) {
        const sx = ((i + .5) / saddles - .5) * length
        // Floor anchor baseplate + pipe cradles
        box('tunnel-conduit-saddle', mats.steel, sx, 0, .008, .080, .268, .016)
        box('tunnel-conduit-cradle', mats.darkSteel, sx, -.065, .022, .062, .096, .018)
        box('tunnel-conduit-cradle', mats.steel, sx, .067, .020, .056, .064, .014)
        if (high) {
          // 3 floor anchor hex bolts + washers
          for (const sy of [-.120, .012, .120]) {
            cylZ('tunnel-conduit-bolt-washer', mats.darkSteel, sx, sy, .016, .020, .011, 6)
            cylZ('tunnel-conduit-bolt', mats.darkSteel, sx, sy, .020, .028, .007, 6)
          }
          // Wrap-around U-bolt pipe clamp collars + clamping lugs
          pipe('tunnel-conduit-clamp', mats.steel, sx - .013, sx + .013, -.065, .074, .060, 16, 8)
          pipe('tunnel-conduit-clamp', mats.darkSteel, sx - .011, sx + .011, .067, .052, .039, 14, 8)
          for (const sy of [-.124, -.004]) {
            box('tunnel-conduit-clamp-ear', mats.steel, sx, sy, .048, .024, .016, .014)
            cylZ('tunnel-conduit-clamp-nut', mats.darkSteel, sx, sy, .055, .063, .0055, 6)
          }
          for (const sy of [.028, .106]) {
            box('tunnel-conduit-clamp-ear', mats.darkSteel, sx, sy, .036, .020, .014, .012)
            cylZ('tunnel-conduit-clamp-nut', mats.steel, sx, sy, .042, .049, .005, 6)
          }
        }
      }
      if (high) {
        // Threaded mechanical union couplings near the end of each conduit span
        const ux = length / 2 - .14
        pipe('tunnel-conduit-union', mats.steel, ux - .024, ux + .024, -.065, .074, .062, 16, 8)
        for (const dx of [-.020, .020]) pipe('tunnel-conduit-union-nut', mats.darkSteel, ux + dx - .005, ux + dx + .005, -.065, .074, .066, 8, 6)
        pipe('tunnel-conduit-union', mats.darkSteel, ux - .020, ux + .020, .067, .052, .040, 14, 8)
        for (const dx of [-.016, .016]) pipe('tunnel-conduit-union-nut', mats.steel, ux + dx - .004, ux + dx + .004, .067, .052, .044, 8, 6)
      }
      break
    }
    default: {
      // Enclosure shifted slightly up (+0.024) so bottom cable glands fit cleanly within the 0.52 m envelope
      const cz = .024
      // 4 corner wall mounting lugs + hex anchor bolts
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          box('tunnel-junction-lug', mats.darkSteel, sx * .176, .008, cz + sz * .210, .056, .016, .044)
          if (high) {
            cylY('tunnel-junction-lug-washer', mats.steel, sx * .182, .016, .020, cz + sz * .212, .010, 6)
            cylY('tunnel-junction-lug-bolt', mats.steel, sx * .182, .020, .028, cz + sz * .212, .0065, 6)
          }
        }
      }
      // Deep cast-steel body + neoprene perimeter weather gasket
      box('tunnel-junction-box', mats.darkSteel, 0, .058, cz, .396, .112, .456)
      box('tunnel-junction-gasket', mats.trainDark, 0, .118, cz, .384, .012, .444)
      // Hinged front access hatch door + stepped perimeter bezel frame
      box('tunnel-junction-cover', mats.steel, 0, .135, cz, .372, .026, .432)
      if (high) {
        // Raised bezel lip around door perimeter creating a recessed front hatch face
        for (const sz of [-.204, .204]) box('tunnel-junction-bezel', mats.steel, 0, .150, cz + sz, .370, .008, .022)
        for (const sx of [-.174, .174]) box('tunnel-junction-bezel', mats.steel, sx, .150, cz, .022, .008, .388)
        // 4 corner cover screws
        for (const sx of [-.172, .172]) {
          for (const sz of [-.202, .202]) {
            cylY('tunnel-junction-screw', mats.darkSteel, sx, .153, .158, cz + sz, .006, 6)
          }
        }
        // 2 cylindrical barrel hinges on the left edge
        for (const sz of [-.135, .135]) {
          cylZ('tunnel-junction-hinge', mats.steel, -.196, .122, cz + sz - .024, cz + sz + .024, .010, 10)
          box('tunnel-junction-hinge-leaf', mats.darkSteel, -.186, .122, cz + sz, .018, .022, .040)
        }
        // 2 quarter-turn cam locks + central recessed pull handle on the right edge
        for (const sz of [-.130, .130]) {
          cylY('tunnel-junction-lock', mats.darkSteel, .148, .148, .157, cz + sz, .012, 10)
          box('tunnel-junction-lock-slot', mats.steel, .148, .158, cz + sz, .016, .003, .004)
        }
        box('tunnel-junction-latch', mats.trainDark, .148, .153, cz, .028, .010, .092)
        box('tunnel-junction-latch-grip', mats.darkSteel, .148, .158, cz, .014, .006, .064)
        // High-voltage warning plate with dark border + lower engraved nameplate with rivets
        box('tunnel-junction-warning-frame', mats.trainDark, -.066, .150, cz + .088, .102, .004, .090)
        box('tunnel-junction-warning', mats.psu, -.066, .153, cz + .088, .092, .004, .080)
        box('tunnel-junction-nameplate', mats.darkSteel, -.066, .151, cz - .092, .112, .004, .038)
        for (const rx of [-.112, -.020]) cylY('tunnel-junction-rivet', mats.steel, rx, .153, .156, cz - .092, .0035, 6)
        // Side breather louver slats
        for (const sz of [-.024, 0, .024]) box('tunnel-junction-louver', mats.trainDark, .199, .060, cz + sz, .006, .064, .010)
        // 3 bottom cable glands + locknuts + strain-relief cable stubs (within z >= -0.26)
        for (const gx of [-.095, 0, .095]) {
          cylZ('tunnel-junction-gland-nut', mats.steel, gx, .062, -.218, -.204, .018, 6)
          cylZ('tunnel-junction-gland', mats.darkSteel, gx, .062, -.240, -.218, .013, 10)
          cylZ('tunnel-junction-cable-stub', mats.trainDark, gx, .062, -.260, -.240, .009, 10)
        }
        // Copper earthing stud on lower right side
        pipe('tunnel-junction-earth', mats.wood, .198, .205, .058, cz - .175, .009, 8, 6)
      } else {
        box('tunnel-junction-warning', mats.psu, -.066, .150, cz + .088, .092, .004, .080)
        box('tunnel-junction-latch', mats.trainDark, .148, .150, cz, .028, .006, .088)
      }
      break
    }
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
export function buildRoundTunnel(
  g: THREE.Group,
  mats: ModelMaterials,
  mod: TrackModule,
  casingDimensions: TunnelCasing,
  finish?: THREE.Material | readonly (THREE.Material | undefined)[],
): void {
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
  const unpaintedCasing = new THREE.Color(0x888b89)
  const paintedCasing = new THREE.Color(0xffffff)
  const paintedBottomCasing = new THREE.Color(0.6, 0.6, 0.6)
  // Per-local-face finish materials: [+x, -x, +y, -y, +z, -z]
  const faceFinishes: readonly (THREE.Material | undefined)[] = Array.isArray(finish)
    ? finish
    : [finish, finish, finish, finish, finish, finish]
  const rot = ((mod.rot ?? 0) % 4 + 4) % 4
  const ox = mod.x + 0.5, oy = mod.y + 0.5, oz = mod.z
  const lampSpacing = Math.min(5, mod.w)
  const lampCount = Math.ceil(mod.w / lampSpacing - .5)
  const lampAngle = leftBore < TUNNEL_RADIUS ? 2.24 : Math.PI * .80
  const lampX = (index: number) => start + (index + .5) * lampSpacing
  const quad = (a: Point, b: Point, c: Point, d: Point, normal: Point, shades: readonly THREE.Color[], docUv = false, bucket?: number[]) => {
    const first = positions.length / 3
    const cross = new THREE.Vector3().subVectors(new THREE.Vector3(...b), new THREE.Vector3(...a))
      .cross(new THREE.Vector3().subVectors(new THREE.Vector3(...c), new THREE.Vector3(...a)))
    const [rnx, rny] = docUv ? rotateLocal(rot, normal[0], normal[1]) : [0, 0]
    const anx = Math.abs(rnx), any = Math.abs(rny), anz = Math.abs(normal[2])
    const horizontal = anz >= Math.max(anx, any)
    for (const [i, point] of [a, b, c, d].entries()) {
      positions.push(...point)
      normals.push(...normal)
      colors.push(...shades[i].toArray())
      if (docUv) {
        const [rx, ry] = rotateLocal(rot, point[0], point[1])
        const docX = ox + rx, docY = oy + ry, docZ = oz + point[2]
        uvs.push(horizontal || any > anx ? docX : docY, horizontal ? docY : docZ)
      } else {
        uvs.push(normal[0] ? point[1] : point[0], normal[2] ? point[1] : point[2])
      }
    }
    const target = bucket ?? indices
    if (cross.dot(new THREE.Vector3(...normal)) > 0) target.push(first, first + 1, first + 2, first, first + 2, first + 3)
    else target.push(first, first + 2, first + 1, first, first + 3, first + 2)
  }
  const addMesh = (name: string, material: THREE.Material | THREE.Material[], groups?: readonly { start: number; count: number; materialIndex: number }[], tunnelTop = false) => {
    if (positions.length === 0 || indices.length === 0) {
      positions.length = normals.length = colors.length = indices.length = uvs.length = 0
      return
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geometry.setIndex(indices)
    if (groups) {
      for (const grp of groups) geometry.addGroup(grp.start, grp.count, grp.materialIndex)
    }
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = name
    // 隐藏墙壁: the bore's casing and lining are the tunnel's walls.
    if (name === 'tunnel-casing' || name === 'tunnel-casing-top' ||
        name === 'tunnel-concrete-lining' || name === 'tunnel-concrete-lining-top') {
      mesh.userData.wall = true
    }
    if (tunnelTop) mesh.userData.tunnelTop = true
    g.add(mesh)
    positions.length = normals.length = colors.length = indices.length = uvs.length = 0
  }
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
  // Split the casing at z = TUNNEL_CENTRE (angles 0 and π) so 隐藏天花板 and 隐藏屋顶
  // can hide the top half of the tunnel while keeping the lower cradle visible.
  for (const isTop of [false, true]) {
    const casingBuckets = new Map<THREE.Material, number[]>()
    const casingMatOrder: THREE.Material[] = []
    const casingBucketFor = (mat: THREE.Material): number[] => {
      let list = casingBuckets.get(mat)
      if (!list) {
        list = []
        casingBuckets.set(mat, list)
        casingMatOrder.push(mat)
      }
      return list
    }
    const flatFace = (a: Point, b: Point, c: Point, d: Point, normal: Point, localFaceIndex: number) => {
      const faceMat = faceFinishes[localFaceIndex]
      const mat = faceMat ?? mats.outdoorSurface
      const shade = faceMat ? (normal[2] < -0.5 ? paintedBottomCasing : paintedCasing) : unpaintedCasing
      quad(a, b, c, d, normal, [shade, shade, shade, shade], !!faceMat, casingBucketFor(mat))
    }
    for (let i = 0; i < rimAngles.length; i++) {
      const a = rimAngles[i], b = rimAngles[i + 1] ?? 2 * Math.PI
      if (((a + b) / 2 < Math.PI) !== isTop) continue
      for (const [x, sign, faceIdx] of [[start, -1, 1], [end, 1, 0]] as const) {
        // Recess the profile slightly behind the rail bed end to keep their concrete faces distinct.
        const innerX = x - sign * .012
        flatFace(outer(x, a), outer(x, b), rimInner(innerX, b), rimInner(innerX, a), [sign, 0, 0], faceIdx)
      }
    }
    if (isTop) {
      // +z top face (idx 4), upper half of -y left face (idx 3), upper half of +y right face (idx 2)
      flatFace(outer(start, corners[0]), outer(end, corners[0]), outer(end, corners[1]), outer(start, corners[1]), [0, 0, 1], 4)
      flatFace(outer(start, corners[1]), outer(end, corners[1]), outer(end, Math.PI), outer(start, Math.PI), [0, -1, 0], 3)
      flatFace(outer(start, 0), outer(end, 0), outer(end, corners[0]), outer(start, corners[0]), [0, 1, 0], 2)
    } else {
      // lower half of -y left face (idx 3), -z bottom face (idx 5), lower half of +y right face (idx 2)
      flatFace(outer(start, Math.PI), outer(end, Math.PI), outer(end, corners[2]), outer(start, corners[2]), [0, -1, 0], 3)
      flatFace(outer(start, corners[2]), outer(end, corners[2]), outer(end, corners[3]), outer(start, corners[3]), [0, 0, -1], 5)
      flatFace(outer(start, corners[3]), outer(end, corners[3]), outer(end, 0), outer(start, 0), [0, 1, 0], 2)
    }
    const meshName = isTop ? 'tunnel-casing-top' : 'tunnel-casing'
    if (casingMatOrder.length <= 1) {
      const only = casingMatOrder[0] ?? mats.outdoorSurface
      const list = casingBuckets.get(only)
      if (list) indices.push(...list)
      addMesh(meshName, only, undefined, isTop)
    } else {
      const groups: { start: number; count: number; materialIndex: number }[] = []
      for (let m = 0; m < casingMatOrder.length; m++) {
        const list = casingBuckets.get(casingMatOrder[m]!)!
        const groupStart = indices.length
        indices.push(...list)
        groups.push({ start: groupStart, count: list.length, materialIndex: m })
      }
      addMesh(meshName, casingMatOrder, groups, isTop)
    }
  }

  const ringCount = low ? 1 : Math.ceil(mod.w / 1.25)
  const panelSpan = Math.max(1, Math.round(sectors / 6))
  const halfSectors = sectors / 2
  for (const isTop of [false, true]) {
    const startSector = isTop ? 0 : halfSectors
    const endSector = isTop ? halfSectors : sectors
    for (let ring = 0; ring < ringCount; ring++) {
      const lo = start + ring * mod.w / ringCount
      const hi = start + (ring + 1) * mod.w / ringCount
      const seam = ring % 2 === 0 ? 0 : Math.floor(panelSpan / 2)
      for (let i = startSector; i < endSector; i++) {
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
    addMesh(isTop ? 'tunnel-concrete-lining-top' : 'tunnel-concrete-lining', mats.outdoorSurface, undefined, isTop)
  }

  for (const side of [-1, 1]) {
    const walkwayWidth = Math.min(.62, (side < 0 ? left : right) - 1.62)
    const walkway = new THREE.Mesh(tierBeamGeometry(mod.w - .032, walkwayWidth, .39, 'x'), mats.ballastSleeper)
    walkway.position.set(cx, cy + side * (1.62 + walkwayWidth / 2), .075)
    walkway.name = 'tunnel-service-walkway'
    g.add(walkway)
    if (high) slab(g, mats.trainDark, cx, cy + side * 1.64, .277, mod.w - .032, .043, .015).name = 'tunnel-drainage-channel'
  }
  if (!atLeastBalanced()) return
  const wallFixture = (variant: TunnelFixture, x: number, a: number, length?: number, tunnelTop = false) => {
    const fixture = new THREE.Group()
    fixture.position.set(...polar(x, a, TUNNEL_RADIUS - (variant === 'cable-rack' ? .013 : .025)))
    fixture.rotation.x = a + Math.PI
    buildTunnelFixture(fixture, mats, variant, length)
    if (tunnelTop) {
      fixture.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.userData.tunnelTop = true
      })
    }
    g.add(fixture)
  }
  const racks = Math.ceil(mod.w / 2)
  // Mount angle aligns the bore cable rack centre to local z = 1.50 m (the 2nd concrete block course).
  const rackAngle = .108
  for (let i = 0; i < racks; i++) {
    const length = mod.w / racks
    if (rightBore >= TUNNEL_RADIUS) wallFixture('cable-rack', start + (i + .5) * length, -rackAngle, length)
    if (leftBore >= TUNNEL_RADIUS) wallFixture('cable-rack', start + (i + .5) * length, Math.PI + rackAngle, length)
  }
  for (let i = 0; i < lampCount; i++) {
    const x = lampX(i)
    wallFixture('wall-light', x, lampAngle, undefined, true)
    if (high && x + .8 < end && rightBore >= TUNNEL_RADIUS) wallFixture('junction-box', x + .55, .37, undefined, true)
  }
  const conduit = new THREE.Group()
  conduit.position.set(cx, cy + (rightBore < TUNNEL_RADIUS ? -1.78 : 1.78), .27)
  buildTunnelFixture(conduit, mats, 'floor-conduit', mod.w)
  g.add(conduit)
}
