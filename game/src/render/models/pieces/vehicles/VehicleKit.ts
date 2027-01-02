import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { ModelDetail } from '../../../detailPolicy.ts'

export const INK = {
  paint: 0xf47726, pale: 0xf8f4e9, accent: 0x138f92, glass: 0x142432,
  rubber: 0x171d26, metal: 0xb5c4cf, lamp: 0xfff6da, tail: 0xe32030,
  skin: 0xd69971, amber: 0xffac26, rotor: 0x68717a,
}
export type Point = [number, number, number]

// A Z-up horizon reflected in clearcoat and glazing. The ambient term follows the
// scene's day/night rig. Studio renders supply their own physical environment.
export function streetReflections(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
    #ifndef USE_ENVMAP
      vec3 eye = normalize(vViewPosition);
      vec3 reflected = inverseTransformDirection(reflect(-eye, normal), viewMatrix);
      float horizon = smoothstep(-0.04, 0.09, reflected.z);
      float skylight = horizon * (1.0 - smoothstep(0.08, 0.90, reflected.z));
      float glancing = pow(1.0 - clamp(dot(normal, eye), 0.0, 1.0), 4.0);
      outgoingLight += ambientLightColor * vec3(0.73, 0.87, 1.0)
        * (0.065 + 0.32 * glancing) * (skylight + 0.16 * horizon);
    #endif
    #include <opaque_fragment>
  `)
}

export class VehicleKit {
  readonly detail: ModelDetail
  readonly low: boolean
  readonly balanced: boolean
  private readonly rolling: boolean
  private readonly paint: number
  private axle = 0
  private readonly radii = new Map<number, number>()
  constructor(detail: ModelDetail | boolean = 'high', paint = INK.paint, rolling = false) {
    this.paint = paint
    this.rolling = rolling
    this.detail = typeof detail === 'boolean' ? (detail ? 'low' : 'high') : detail
    this.low = this.detail === 'low'
    this.balanced = this.detail === 'balanced'
  }
  private bins = new Map<string, THREE.BufferGeometry[]>()
  add(c: number, geo: THREE.BufferGeometry, p: Point = [0, 0, 0]): void {
    if (!geo.index) geo.setIndex(Array.from({ length: geo.getAttribute('position').count }, (_, i) => i))
    if (!geo.getAttribute('uv')) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.getAttribute('position').count * 2), 2))
    geo.translate(...p)
    const key = c + ':' + this.axle
    const list = this.bins.get(key) ?? []; list.push(geo); this.bins.set(key, list)
  }
  box(c: number, p: Point, size: Point): void {
    const geometry = new THREE.BoxGeometry(...size)
    const axes = size.map((value, axis) => ({ value, axis })).sort((a,b)=>a.value-b.value)
    if (this.low && (axes[0].value <= .09 || axes[0].value <= axes[1].value * .3)) {
      const axis = axes[0].axis, offset = axis * 12 + (p[axis] < 0 ? 6 : 0)
      geometry.setIndex(Array.from(geometry.index!.array.slice(offset, offset + 6))); geometry.clearGroups()
    }
    this.add(c, geometry, p)
  }
  ellipsoid(c: number, p: Point, size: Point): void {
    const geo = this.low ? new THREE.OctahedronGeometry(1) : this.balanced ? new THREE.SphereGeometry(1, 8, 5) : new THREE.SphereGeometry(1, 20, 14)
    geo.scale(...size); this.add(c, geo, p)
  }
  rod(c: number, a: Point, b: Point, r: number, segments = 8, caps = false): void {
    const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), delta = to.clone().sub(from)
    const segs = this.low ? 3 : this.balanced ? Math.max(4, Math.ceil(segments * .5)) : segments <= 5 ? segments : Math.max(16, segments)
    const geo = new THREE.CylinderGeometry(r, r, delta.length(), segs, 1, this.low && !caps)
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize()))
    this.add(c, geo, from.add(to).multiplyScalar(.5).toArray() as Point)
  }
  panel(c: number, points: Point[]): void {
    const vertices: number[] = []
    for (let i = 1; i < points.length - 1; i++) vertices.push(...points[0], ...points[i], ...points[i + 1])
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
    geo.computeVertexNormals(); geo.setIndex(Array.from({ length: vertices.length / 3 }, (_, i) => i)); this.add(c, geo)
  }
  sidePanel(c: number, side: number, points: Point[]): void {
    // Side profiles are clockwise in the length/height plane.
    this.panel(c, side > 0 ? [...points].reverse() : points)
  }
  shell(c: number, rings: Point[][]): void {
    this.panel(c, rings[0])
    this.panel(c, [...rings.at(-1)!].reverse())
    for (let i = 1; i < rings.length; i++) {
      const previous = rings[i - 1], current = rings[i]
      for (let j = this.low ? 1 : 0; j < current.length; j++) {
        const next = (j + 1) % current.length
        this.panel(c, [previous[next], previous[j], current[j], current[next]])
      }
    }
  }
  /** Closed cross sections along Y: chamfered in High, four corners in Low. */
  loft(c: number, sections: Array<[number, number, number, number]>): void {
    const rings = sections.map(([y, half, bottom, top]) => {
      if (this.low) return [[-half, y, bottom], [half, y, bottom], [half, y, top], [-half, y, top]] as Point[]
      const bevel = Math.min(.07, (top - bottom) * .25)
      return [
        [-half * .83, y, bottom], [half * .83, y, bottom], [half, y, bottom + bevel],
        [half, y, top - bevel], [half * .85, y, top], [-half * .85, y, top],
        [-half, y, top - bevel], [-half, y, bottom + bevel],
      ] as Point[]
    })
    this.shell(c, rings)
  }
  /** A thin curved fender wrapping over the tread on both sides of a cycle. */
  fender(c: number, y: number, axleHeight: number, radius: number, halfWidth: number, start: number, end: number): void {
    const steps = this.low ? 3 : this.balanced ? 6 : 20
    const edge = (x: number, step: number, r: number): Point => {
      const a = start + (end - start) * step / steps
      return [x, y + Math.cos(a) * r, axleHeight + Math.sin(a) * r]
    }
    for (let i = 0; i < steps; i++) {
      this.panel(c, [edge(-halfWidth, i, radius), edge(-halfWidth, i + 1, radius),
        edge(halfWidth, i + 1, radius), edge(halfWidth, i, radius)])
      if (this.low) continue
      for (const side of [-1, 1]) {
        const x = side * halfWidth
        this.sidePanel(c, side, [edge(x, i + 1, radius), edge(x, i, radius),
          edge(x, i, radius - .022), edge(x, i + 1, radius - .022)])
      }
    }
  }
  wheel(x: number, y: number, radius: number, depth: number, bicycle = false, sport = false): void {
    if (this.rolling) {
      this.axle = y
      this.radii.set(y, radius)
    }
    if (bicycle) {
      if (this.low) {
        for (const side of [-1,1]) for (let i=0;i<8;i++) {
          const points: Point[] = [[radius, i], [radius-.05, i], [radius-.05, i+1], [radius, i+1]].map(([r,n])=>[x+side*.025,y+Math.cos(n*Math.PI/4)*r,radius+Math.sin(n*Math.PI/4)*r])
          this.panel(INK.rubber, side>0?points.reverse():points)
        }
      } else {
        const tire = new THREE.TorusGeometry(radius - .025, .025, this.balanced ? 4 : 12, this.balanced ? 14 : 32); tire.rotateY(Math.PI / 2)
        this.add(INK.rubber, tire, [x, y, radius])
      }
      if (!this.low && !this.balanced) {
        const rim = new THREE.TorusGeometry(radius - .055, .012, 8, 32); rim.rotateY(Math.PI / 2)
        this.add(INK.metal, rim, [x, y, radius])
      }
      const spokeCount = this.low ? 4 : this.balanced ? 6 : 12
      for (let i = 0; i < spokeCount; i++) {
        const a = i * Math.PI / (spokeCount / 2)
        if (this.low) {
          const dy=Math.cos(a)*(radius-.06),dz=Math.sin(a)*(radius-.06),w=.007
          for(const side of [-1,1]) {
            const points: Point[]=[[x+side*.005,y-Math.sin(a)*w,radius+Math.cos(a)*w], [x+side*.005,y+dy-Math.sin(a)*w,radius+dz+Math.cos(a)*w], [x+side*.005,y+dy+Math.sin(a)*w,radius+dz-Math.cos(a)*w], [x+side*.005,y+Math.sin(a)*w,radius-Math.cos(a)*w]]
            this.panel(INK.metal,side>0?points.reverse():points)
          }
        } else this.rod(INK.metal, [x, y, radius], [x, y + Math.cos(a) * (radius - .06), radius + Math.sin(a) * (radius - .06)], .007, 4)
      }
    } else if(this.low&&x!==0) {
      const ring = (face: number, i: number): Point =>
        [face, y + Math.sin(i * Math.PI / 4) * radius, radius + Math.cos(i * Math.PI / 4) * radius]
      for (let i = 0; i < 8; i++) {
        this.panel(INK.rubber, [ring(x - depth / 2, i), ring(x + depth / 2, i),
          ring(x + depth / 2, i + 1), ring(x - depth / 2, i + 1)])
      }
      const face = Array.from({ length: 8 }, (_, i) => ring(x + Math.sign(x) * depth / 2, i))
      this.panel(INK.rubber, x > 0 ? face.reverse() : face)
    } else if (this.low) {
      const tire = new THREE.CylinderGeometry(radius, radius, depth, 8)
      tire.rotateZ(Math.PI / 2)
      this.add(INK.rubber, tire, [x, y, radius])
    } else if (this.balanced) {
      const tire = new THREE.CylinderGeometry(radius, radius, depth, 12)
      tire.rotateZ(Math.PI / 2)
      this.add(INK.rubber, tire, [x, y, radius])
    } else {
      const width = depth / 2
      const profile = [
        [.001, -1], [.64, -1], [.86, -1], [.96, -.84], [1, -.5],
        [1, .5], [.96, .84], [.86, 1], [.64, 1], [.001, 1],
      ].map(([r, offset]) => new THREE.Vector2(radius * r, width * offset))
      const tire = new THREE.LatheGeometry(profile, 28)
      tire.rotateZ(-Math.PI / 2)
      this.add(INK.rubber, tire, [x, y, radius])
    }
    if ((this.low || this.balanced) && !bicycle) {
      // Flat hubs retain the exposed wheel face without an axle tube.
      for (const side of [-1, 1]) {
        if(x!==0&&Math.sign(x)!==side)continue // axle-side hub is inside the body
        const points: Point[] = Array.from({ length: 6 }, (_, i) => {
          const a = i * Math.PI / 3
          return [x + side * depth * .52, y + Math.sin(a) * radius * .57, radius + Math.cos(a) * radius * .57]
        })
        this.panel(INK.metal, side === 1 ? points.reverse() : points)
      }
    } else if (bicycle) {
      this.rod(INK.metal, [x - .035, y, radius], [x + .035, y, radius], .04, 20)
    } else {
      for (const side of x === 0 ? [-1, 1] : [Math.sign(x)]) {
        const face = x + side * depth * .52
        const hub = (r: number, a: number, offset = 0): Point =>
          [face + side * offset, y + r * radius * Math.sin(a), radius + r * radius * Math.cos(a)]
        if (sport) {
          const rim = new THREE.TorusGeometry(.248,.008,6,48)
          rim.rotateY(Math.PI/2)
          this.add(INK.metal,rim,[face,y,radius])
          this.rod(INK.rotor,hub(0,0),hub(0,0,.002),.188,40)
          this.rod(INK.metal,hub(0,0),hub(0,0,.013),.049,20)
          this.rod(INK.rubber,hub(0,0,.013),hub(0,0,.016),.027,16)
          for (let i=0;i<10;i++) {
            const a=i*Math.PI*.2
            this.sidePanel(INK.rotor,side,[hub(.155,a+.21,.014),hub(.685,a+.17,.005),
              hub(.685,a+.28,.005),hub(.155,a+.34,.014)])
            this.sidePanel(INK.metal,side,[hub(.12,a-.25,.012),hub(.693,a+.013,.003),
              hub(.693,a+.175,.003),hub(.12,a+.223,.012)])
          }
          continue
        }
        const rim = new THREE.TorusGeometry(radius * .59, radius * .035, 8, 28)
        rim.rotateY(Math.PI / 2)
        this.add(INK.metal, rim, [face, y, radius])
        this.rod(INK.metal, hub(0, 0), hub(0, 0, .025), radius * .19, 20)
        for (let i = 0; i < 5; i++) {
          const a = i * Math.PI * .4
          this.sidePanel(INK.metal, side, [
            hub(.14, a - .35, .018), hub(.56, a + .12, .004),
            hub(.56, a + .29, .004), hub(.14, a + .43, .018),
          ])
        }
      }
    }
    this.axle = 0
  }
  finish(): Array<{ geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }> {
    return [...this.bins].map(([key, parts]) => {
      const [ink, axle] = key.split(':').map(Number)
      const color = ink === INK.paint ? this.paint : ink
      const geometry = mergeGeometries(parts)!
      for (const part of parts) part.dispose()
      if (axle) {
        const radius = this.radii.get(axle)!
        geometry.translate(0, -axle, -radius)
        geometry.userData.axle = { y: axle, radius }
      }
      const polished = ink === INK.paint || ink === INK.pale || ink === INK.accent
      const lit = ink === INK.lamp || ink === INK.tail || ink === INK.amber
      const material = new THREE.MeshStandardMaterial({
        color, roughness: ink === INK.rubber ? .91 : ink === INK.glass ? .115 : polished ? .21 : .38,
        metalness: ink === INK.metal || ink === INK.rotor ? .64 : polished ? .22 : .04,
        emissive: lit ? color : 0, emissiveIntensity: !lit ? 1 : ink === INK.lamp ? 1.35 : .55,
      })
      if (polished || ink === INK.glass) material.onBeforeCompile = streetReflections
      material.name = Object.keys(INK).find(k => INK[k as keyof typeof INK] === ink)!
      return { geometry, material }
    })
  }
}
