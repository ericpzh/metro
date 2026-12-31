import type { BuildingVariant } from '../../../sim/buildings.ts'
import type { ModelDetail } from '../../detailPolicy.ts'

type Point = [number, number, number]
type Quad = (rgb: number, glass: boolean, a: Point, b: Point, c: Point, d: Point) => void
type GuangzhouVariant = Exclude<BuildingVariant, 'short' | 'tall'>

const stone = 0xefe6cf, ivory = 0xfff4df, charcoal = 0x364856, zinc = 0x85979b
const clay = 0xb15e45, bronze = 0xb68754, jade = 0x38766c, leaves = 0x54845a
const panes = [0x527582, 0x69899a, 0x415e70, 0x86a4ac, 0x547384]

/** Front is -Y. Retain the massing, occupied floors and roofline even at a distance. */
export function guangzhouBuilding(variant: GuangzhouVariant, detail: ModelDetail, quad: Quad) {
  const high = detail === 'high', low = detail === 'low'

  function box(x: number, y: number, z: number, w: number, d: number, h: number, rgb: number, glass = false) {
    const r = x + w, t = z + h, b = y + d
    quad(rgb, glass, [x,y,z], [r,y,z], [r,y,t], [x,y,t])
    quad(rgb, glass, [r,y,z], [r,b,z], [r,b,t], [r,y,t])
    quad(rgb, glass, [r,b,z], [x,b,z], [x,b,t], [r,b,t])
    quad(rgb, glass, [x,b,z], [x,y,z], [x,y,t], [x,b,t])
    quad(rgb, glass, [x,y,t], [r,y,t], [r,b,t], [x,b,t])
    quad(rgb, glass, [x,b,z], [r,b,z], [r,y,z], [x,y,z])
  }

  // Oriented strips keep windows, split panes and mullions to a single quad apiece.
  function windows(x: number, y: number, dx: number, dy: number, z: number, h: number, count: number, seed: number, gap = .36) {
    const length = Math.hypot(dx, dy), nx = dy / length, ny = -dx / length
    function strip(u: number, v: number, bottom: number, height: number, depth: number, rgb: number, glass: boolean) {
      const point = (s: number, level: number): Point => [x - ny * s + nx * depth, y + nx * s + ny * depth, level]
      quad(rgb, glass, point(u, bottom), point(v, bottom), point(v, bottom + height), point(u, bottom + height))
    }
    const n = low ? 1 : count
    for (let i = 0; i < n; i++) {
      const u = i * length / n + gap / 2, v = (i + 1) * length / n - gap / 2
      const tint = panes[(i * 3 + seed + Math.floor(seed / 3)) % panes.length]!
      strip(u, v, z, h, .035, tint, true)
      if (!high) continue
      strip(u, v, z + h * .74, h * .26, .05, 0x94adb2, true)
      strip((u + v) / 2 - .04, (u + v) / 2 + .04, z, h, .085, stone, false)
      strip(u, v, Math.max(0, z - .07), .09, .07, charcoal, false)
    }
  }

  function parapet(x: number, y: number, z: number, w: number, d: number, height: number, rgb: number) {
    if (low) return box(x, y, z, w, d, height, rgb)
    box(x, y, z, w, .22, height, rgb)
    box(x, y + d - .22, z, w, .22, height, rgb)
    box(x, y + .22, z, .22, d - .44, height, rgb)
    box(x + w - .22, y + .22, z, .22, d - .44, height, rgb)
  }

  function plant(x: number, y: number, z: number, w: number) {
    box(x, y, z, w, .6, .4, 0x97644d)
    box(x + .05, y + .04, z + .4, w - .1, .52, .45, leaves)
    if (high) for (let i = .2; i < w - .5; i += .8) box(x + i, y + .1, z + .85, .44, .38, .16, 0x7aa45b)
  }

  function condenser(x: number, y: number, z: number) {
    if (!high) return
    box(x, y, z, .98, .44, .62, 0xd5d4c7)
    box(x + .08, y - .025, z + .08, .56, .03, .46, zinc)
    for (let j = 0; j < 3; j++) box(x + .1, y - .04, z + .14 + .13 * j, .52, .02, .04, charcoal)
  }

  function balcony(x: number, y: number, z: number, w: number, rail: number) {
    if (low) return box(x, y, z, w, 1.38, 1.02, rail)
    box(x, y, z, w, 1.38, .19, stone)
    box(x, y, z + .19, w, .12, .83, rail)
    for (const edge of [x, x + w - .12]) box(edge, y + .12, z + .19, .12, 1.26, .83, rail)
    box(x - .03, y - .04, z + 1.02, w + .06, .2, .09, ivory)
    if (high) for (let i = .24; i < w; i += .5) box(x + i, y - .035, z + .215, .045, .08, .78, charcoal)
  }

  function shops(x: number, y: number, w: number, n: number, h: number) {
    for (let i = 0; i < n; i++) {
      const left = x + w * i / n, span = w / n
      const sign = [jade, clay, 0x335773, bronze][i % 4]!
      windows(left, y, span, 0, .15, h - 1.17, 3, i, .15)
      box(left + .08, y - .28, h - .94, span - .16, .32, .77, sign)
      if (low) continue
      box(left + .05, y - .18, 0, .22, .23, h - .94, stone)
      box(left + .03, y - .86, h - 1.12, span - .06, .88, .14, sign)
      if (high) {
        for (let j = 0; j < 4; j++) box(left + span / 2 - .92 + j * .5, y - .31, h - .76, .32, .04, .35, ivory)
        box(left + span / 2 - .65, y - .15, 0, 1.3, .16, 2.5, charcoal)
        windows(left + span / 2 - .62, y - .15, 1.24, 0, .1, 2.3, 2, i + 1, .06)
      }
    }
  }

  // A slender infill house with projecting upper floors and a stainless rooftop tank.
  function village() {
    box(.6, 1.9, 0, 6.8, 8.45, 3.4, 0x877970)
    shops(.6, 1.9, 6.8, 1, 3.4)
    windows(7.4, 2.4, 0, 4.8, .44, 2.24, 3, 2, .14)
    windows(.6, 7.2, 0, -4.8, .44, 2.24, 3, 2, .14)
    box(.25, 1.55, 3.4, 7.5, 9.15, 8.7, 0xcbdad3)
    for (let f = 0; f < 3; f++) {
      const z = 3.4 + f * 2.9
      windows(.48, 1.55, 7, 0, z + .55, 1.95, 3, f)
      windows(7.75, 2, 0, 8, z + .8, 1.5, 3, f + 1, 1.05)
      windows(.25, 10, 0, -8, z + .8, 1.5, 3, f + 1, 1.05)
      windows(7.3, 10.7, -6.6, 0, z + .75, 1.65, 3, f)
      balcony(.36, .21, z - .04, 4.8, jade)
      if (!low) {
        box(.16, 1.48, z + .035, 7.68, 9.32, .105, 0x639d97)
        condenser(5.8, 1.14, z + .05)
        if (f !== 1) plant(.7 + f, .42, z + .15, 1.8)
      }
    }
    box(.16, .14, 12.1, 7.68, 10.68, .2, jade)
    parapet(.28, .25, 12.3, 7.44, 10.4, .55, stone)
    box(.6, 6.5, 12.3 + (low ? .55 : 0), 3, 3.4, low ? 1.03 : 1.58, 0xcbdad3)
    box(.48, 6.38, 13.88, 3.24, 3.64, .12, jade)
    if (low) return
    box(4.95, 7, 12.3, 1.7, 1.7, .26, charcoal)
    const steps = high ? 16 : 8
    for (let i = 0; i < steps; i++) {
      const rim = (j: number, z: number): Point => [5.8 + .78 * Math.cos(2*Math.PI*j/steps), 7.85 + .78 * Math.sin(2*Math.PI*j/steps), z]
      quad(i % 2 ? zinc : 0xbccacc, false, rim(i, 12.56), rim(i+1, 12.56), rim(i+1, 13.92), rim(i, 13.92))
      if (i % 2 === 0) quad(zinc, false, [5.8,7.85,13.92], rim(i,13.92), rim(i+1,13.92), rim(i+2,13.92))
    }
    if (high) {
      for (let i = 0; i < 2; i++) box(7.71, 7.18 + .17*i, .1, .1, .1, 11.95, zinc)
      plant(1, .6, 12.3, 4.5)
    }
  }

  // Paired narrow Xiguan fronts. Each opening has a curved soffit under a stepped crown.
  function qilou() {
    for (let bay = 0; bay < 2; bay++) {
      const x = bay * 5.8 + .2, y = .65, rgb = bay ? 0xe6b880 : 0x9ac2af
      const roof = bay ? 11.25 : 12
      box(x, 3.6, 0, 5.8, 12.15, 4.4, 0x958473)
      shops(x, 3.6, 5.8, 1, 4.4)
      const right = bay === 1
      windows(right ? 11.8 : .2, right ? 4.2 : 14.8, 0, right ? 10.6 : -10.6, .49, 2.78, 4, bay, .53)
      if (!low) {
        box(right ? 11.72 : .04, 3.48, 3.5, .24, 12.3, .52, bay ? clay : jade)
        for (let j = 0; j < 5; j++) box(right ? 11.66 : .04, 3.96 + j*2.65, 0, .3, .32, 3.5, stone)
        // Hanging enamel blade, brass frame and studs on the arcade pier.
        const u = x + (right ? 5.35 : .05)
        box(u, .11, 2.05, .37, .41, 2.07, bronze)
        box(u + .03, .08, 2.1, .31, .05, 1.97, bay ? clay : jade)
        if (high) for (let j = 0; j < 4; j++) box(u + .1, .06, 2.38 + j*.41, .17, .03, .22, ivory)
      }
      box(x, y, 4.4, 5.8, 15.1, roof - 4.4, rgb)
      for (const edge of [x, x + 5.34]) {
        const foot = low ? 0 : .65
        box(edge, .46, foot, .46, .71, 4.4 - foot, stone)
        if (!low) box(edge, .42, 0, .46, .8, .65, charcoal)
        if (!low) box(edge + .025, .48, 4.54, .41, .22, roof - 4.58, ivory)
      }
      const steps = high ? 16 : low ? 4 : 8
      const arch = (i: number, back: boolean): Point => [x + 2.9 - 2.44 * Math.cos(Math.PI*i/steps), back ? 1.15 : .48, 3 + 1.13 * Math.sin(Math.PI*i/steps)]
      for (let j = 0; j < steps; j++) {
        const a = arch(j, false), b = arch(j + 1, false)
        quad(stone, false, a, b, [b[0],.48,4.4], [a[0],.48,4.4])
        quad(stone, false, b, a, arch(j,true), arch(j+1,true))
        if (!low) quad(stone, false, arch(j+1,true), arch(j,true), [a[0],1.15,4.4], [b[0],1.15,4.4])
      }
      for (let f = 0; f < 2; f++) {
        const z = 4.4 + f * 3.35
        windows(x + .55, y, 4.7, 0, z + .69, 2.32, 3, bay, .32)
        windows(x + 5.45, 15.75, -5.1, 0, z + .87, 1.86, 3, f)
        windows(right ? 11.8 : .2, right ? 1.2 : 15.2, 0, right ? 14 : -14, z + .77, 2.1, 5, f, 1.3)
        if (!low) box(x - .03, .32, z - .04, 5.86, .52, .26, ivory)
        if (!low) for (let j = 0; j < 3; j++) {
          const u = x + .6 + j * 4.7 / 3
          box(u, .44, z + .49, 1.45, .29, .19, stone)
          if (high) for (const side of [u, u + 1.3]) box(side, .52, z + .68, .14, .16, 2.39, ivory)
        }
      }
      if (low) {
        box(x, .24, roof, 5.8, 15.6, .75, stone)
        box(x + .55, .34, roof + .75, 4.7, .66, 1.17, ivory)
        continue
      }
      box(x, .24, roof, 5.8, 15.6, .24, stone)
      parapet(x, .45, roof + .24, 5.8, 15.2, .51, rgb)
      for (let j = 0; j < 3; j++) box(x + .55*j, .34, roof + .75 + .39*j, 5.8 - 1.1*j, .66, .39, j === 1 ? rgb : ivory)
      if (!low) {
        box(x + 1, 5, roof + .24, 3.8, 7, .26, charcoal)
        for (let j = 0; j < 5; j++) box(x + 1.1 + j * .74, 5, roof + .5, .56, 7, .1, zinc)
        if (high) for (let j = 0; j < 9; j++) box(x + .38 + .6*j, .24, roof - .22, .26, .43, .19, ivory)
      }
    }
  }

  // Repeating flats flank projecting stair cores. The tower has deeper wings and a central lift lobby.
  function housing(tower: boolean) {
    const floors = tower ? 20 : 7, pitch = tower ? 3.12 : 3.1, base = tower ? 3.4 : 1
    const top = base + floors * pitch, width = tower ? 24 : 36, depth = tower ? 21 : 14
    const render = tower ? 0xecd5b7 : 0xe1d2b6, accent = tower ? 0x94654b : clay
    const spans = tower ? 1 : 3, span = width / spans
    box(.45, 2.55, 0, width - .9, depth - 3.35, top, render)
    box(.38, 2.49, 0, width - .76, depth - 3.23, base, charcoal)
    if (tower) {
      windows(.7, 2.49, 8.7, 0, .17, 2.93, 4, 1)
      windows(14.6, 2.49, 8.7, 0, .17, 2.93, 4, 1)
      for (const x of [1, 18]) plant(x, 1.36, 0, 5)
    }
    for (let j = 0; j < spans; j++) {
      const cx = span * (j + .5), core = tower ? 4.6 : 2.6
      const left = cx - core / 2
      box(left, 1, 0, core, 1.6, top + 1.68, accent)
      box(left - .12, .87, top + 1.68, core + .24, 5.3, .3, stone)
      box(left, 2.6, top + .04, core, 3.4, 1.64, accent)
      windows(left + .22, 1, core - .44, 0, .06, 2.56, 2, j, .1)
      box(left - .44, .1, 2.81, core + .88, 1.1, .2, stone)
      if (!low) {
        for (const edge of [left + .1, left + core - .32]) box(edge, .85, 3.1, .22, .21, top - 1.5, ivory)
        if (tower) plant(left + .4, 6.5, top + .29, 3.8)
      }
      for (let f = 0; f < floors; f++) {
        const z = base + f * pitch
        if (z > 3) windows(left + .48, 1, core - .96, 0, z + .32, 2.26, tower ? 2 : 1, f, .1)
        for (const side of [-1, 1]) {
          const start = side < 0 ? j * span + .6 : cx + core / 2 + .25
          const w = (span - core) / 2 - .85
          const bx = side < 0 ? start : start + w - 3.45
          windows(start, 2.55, w, 0, z + .48, 2.13, tower ? 4 : 2, f + j, .22)
          windows(start + w, depth - .8, -w, 0, z + .82, 1.68, tower ? 3 : 2, f + j + 1, .54)
          balcony(bx, 1.2, z, 3.45, tower ? 0x587988 : 0xd09572)
          if (high && (f + j + side) % 4 === 1) plant(bx + .28, 1.45, z + .19, 2.46)
          if (tower) {
            const u = side < 0 ? start + 4.07 : start + .08
            if (low) box(u, 1.64, z + .42, 3.42, .94, 2.17, panes[f % panes.length]!, true)
            else {
              box(u, 1.64, z + .42, 3.42, .94, 2.17, stone)
              windows(u, 1.64, 3.42, 0, z + .56, 1.88, 2, f + 2, .12)
            }
            condenser(side < 0 ? u + 3.56 : u - 1.18, 2.12, z + .17)
          } else if (f % 2 === 0) condenser(bx + 2.25, 1.39, z + 2.1)
        }
      }
    }
    for (const right of [false, true]) {
      const x = right ? width - .45 : .45, len = depth - 4.5
      box(right ? x - .02 : x - .23, depth * .52, 0, .25, 1.65, top - .05, accent)
      for (let f = 0; f < floors; f++) {
        const z = base + f * pitch
        windows(x, right ? 3 : depth - 1.5, 0, right ? len : -len, z + .88, 1.54, tower ? 6 : 4, f, 1.05)
        if (!low) box(right ? x : x - .24, 2.9, z + .58, .24, len + .2, .17, stone)
      }
      if (tower) {
        const u = right ? width - 4.45 : .48
        box(u, .87, base + .04, .32, 1.7, top - base - .08, accent)
        box(u + 3.17, .87, base + .04, .32, 1.7, top - base - .08, accent)
        box(u - .14, .72, top - .04, 3.77, 5, .48, stone)
      }
    }
    box(.24, 2.31, top, width - .48, depth - 2.93, .29, ivory)
    parapet(.44, 2.67, top + .29, width - .88, depth - 3.52, .65, render)
    if (!low) for (let i = 0; i < spans * 2; i++) {
      const x = 2.2 + i * span / 2
      box(x, depth - 5, top + .29, 2.5, 2, .97, zinc)
      if (high) for (let n = 0; n < 5; n++) box(x + .15, depth - 4.9 + n * .36, top + 1.26, 2.2, .21, .065, charcoal)
    }
  }

  // Single corner convenience store or paired street shops with an upstairs dining terrace.
  function retail(upstairs: boolean) {
    const w = upstairs ? 14 : 9, d = upstairs ? 12 : 10
    const roof = upstairs ? 7.82 : 4.12, bays = upstairs ? 2 : 1
    const span = (w - .6) / bays, accent = upstairs ? clay : jade
    box(.3, 1.95, 0, w - .6, d - 2.25, 3.92, charcoal)
    shops(.3, 1.95, w - .6, bays, 3.92)
    windows(w - .3, 2.2, 0, d - 3, .28, 2.46, 4, 2, .2)
    windows(.3, d - .8, 0, 3 - d, .28, 2.46, 4, 3, .2)
    windows(w - .6, d - .3, 1.8 - w, 0, 1.3, 1.22, 4, 1)
    box(.1, .24, 3.92, w - .2, d - .34, .2, ivory)
    if (upstairs) {
      box(.3, 1.72, 4.12, w - .6, d - 2.02, 3.45, 0xe1b481)
      windows(.55, 1.72, w - 1.1, 0, 4.36, 2.72, 8, 3, .14)
      windows(w - .3, 2, 0, d - 2.8, 4.84, 2.12, 5, 3)
      windows(.3, d - .8, 0, 2.8 - d, 4.84, 2.12, 5, 3)
      windows(w - .6, d - .3, 1.2 - w, 0, 4.84, 2.12, 6, 1)
      box(.12, .16, 7.57, w - .24, d - .28, .25, clay)
      box(.32, .39, 4.12, w - .64, .14, .94, jade)
      if (!low) {
        box(.26, .35, 5.06, w - .52, .22, .1, bronze)
        for (const x of [.32, 6.82, 13.32]) box(x, .61, 4.12, .36, 1.08, 3.45, ivory)
        for (const x of [1, 9]) plant(x, .74, 4.12, 4)
        if (high) for (let i = 0; i < 33; i++) box(.5 + .4*i, .33, 4.14, .045, .08, .9, ivory)
      }
    }
    parapet(.26, .46, roof, w - .52, d - .72, .63, accent)
    if (low) return
    for (let i = 0; i < bays; i++) {
      const x = .3 + span*i, color = upstairs ? (i ? jade : clay) : 0xdb7948
      // Striped canvas over the footpath, with a matching valance.
      const n = high ? 15 : 7
      for (let j = 0; j < n; j++) {
        const a = x + .1 + (span - .2)*j/n, b = x + .1 + (span - .2)*(j+1)/n
        const tint = j % 2 ? ivory : color
        quad(tint, false, [a,.12,2.51],[b,.12,2.51],[b,1.14,2.8],[a,1.14,2.8])
        box(a, .12, 2.3, b-a, .08, .21, tint)
      }
      for (const edge of [x+.12, x+span-.24]) box(edge, .25, 0, .12, .12, 2.56, bronze)
      box(x + 1, 4, roof, 2.32, 1.55, .72, zinc)
      if (high) {
        for (let k = 0; k < 9; k++) box(x + 1.1 + .24*k, 4.1, roof + .72, .13, 1.35, .06, charcoal)
        if (i === 0) for (const side of [.18, w - .38]) {
          for (let k = 0; k < 6; k++) box(side, 2.18 + k*1.39, .03, .2, .13, 2.88, stone)
          box(side - .03, 1.91, 2.91, .26, d - 2.15, .77, accent)
        }
        plant(x + .62, .34, 0, 1.65)
        condenser(x + 3.6, 5, roof)
      }
    }
  }

  function mall() {
    box(.65, 2.48, 0, 42.7, 28.8, 4.03, charcoal)
    shops(.9, 2.48, 15.4, 3, 5)
    shops(27.7, 2.48, 15.4, 3, 5)
    for (const f of [0, 1, 2, 3]) {
      const inset = f === 3 ? 3.5 : .65, y = f === 3 ? 5.2 : 2.48, z = f * 5
      if (f) box(inset, y, z, 44 - 2*inset, 31.28 - y, 4.03, f === 2 ? 0xd3b086 : stone)
      windows(44 - inset, y + .2, 0, 30.78 - y, z + .25, 3.7, 11, f, .15)
      windows(inset, 30.98, 0, y - 30.78, z + .25, 3.7, 11, f + 1, .15)
      windows(43 - inset, 31.28, -(42 - 2*inset), 0, z + .25, 3.7, 14, f + 2, .15)
      if (f) windows(inset + .2, y, 43.6 - 2*inset, 0, z + .25, 3.7, 15, f, .15)
      box(inset - .42, y - .64, z + 4.03, 44.84 - 2*inset, 32.28 - y, .97, ivory)
      if (!low) box(inset - .45, y - .67, z + 4.08, 44.9 - 2*inset, 32.34 - y, .14, bronze)
    }
    box(16.42, .68, 0, 11.16, 4.6, 16, 0x528694, true)
    for (const x of [15.9, 27.55]) box(x, .47, 0, .55, 5.12, 15.96, stone)
    box(15.9, .47, 16, 12.2, 5.12, .54, ivory)
    box(15, .12, 4.12, 14, 2.46, .42, bronze)
    windows(16.8, .68, 10.4, 0, .05, 3.9, 5, 0, .12)
    for (const x of [3.8, 29.6]) {
      box(x, 1.78, 5.4, 10.6, .76, 8.2, x < 10 ? 0xa44738 : jade)
      if (!low) for (let i = 0; i < 15; i++) box(x + .22 + i*.72, 1.58, 5.45, .16, .24, 8.1, bronze)
      plant(x, 2.4, 15, 10)
    }
    if (!low) {
      for (let j = 1; j <= 6; j++) box(16.4 + j * 1.58, .51, 4.54, .11, .19, 11.42, ivory)
      for (let j = 1; j <= 4; j++) box(16.45, .54, 4.54 + j * 2.24, 11.1, .16, .12, ivory)
      for (const x of [.55, 42.74]) for (let i = 0; i < 12; i++) box(x, 3 + 2.44*i, 0, .72, .32, 14.5, stone)
      for (const x of [4.8, 31]) plant(x, 7, 20, 7)
    }
    parapet(3.4, 5, 20, 37.2, 26.28, low ? .5 : .82, ivory)
    // Ridge skylight with exposed transverse ribs.
    if (!low) box(12, 10, 20, 20, 12, .5, charcoal)
    for (const side of [-1, 1]) {
      const a = side < 0 ? 10 : 16.2, b = a + 5.8
      const za = side < 0 ? 20.5 : 22.8, zb = side < 0 ? 22.8 : 20.5
      quad(0x729eae, true, [12,a,za], [32,a,za], [32,b,zb], [12,b,zb])
      if (!low) for (let i = 0; i <= 10; i++) {
        const x = 11.94 + 2*i
        quad(ivory, false, [x,a,za+.06], [x+.12,a,za+.06], [x+.12,b,zb+.06], [x,b,zb+.06])
      }
    }
    box(12.04, 15.8, 22.7, 19.92, .4, .1, ivory)
    for (const x of [12,32]) {
      const a = x === 12 ? 22 : 10
      quad(zinc, false, [x,a,20.5], [x,32-a,20.5], [x,x === 12 ? 15.8 : 16.2,22.8], [x,x === 12 ? 16.2 : 15.8,22.8])
    }
  }

  // A glazed octagonal shaft, silver fins and a recessed mechanical crown.
  function office() {
    box(.55, 2.15, 0, 28.9, 25.3, 7.62, charcoal)
    windows(.8, 2.15, 28.4, 0, .24, 7.3, 10, 1, .15)
    windows(29.45, 2.4, 0, 24.7, .24, 7.3, 9, 2, .15)
    windows(.55, 27.1, 0, -24.7, .24, 7.3, 9, 2, .15)
    windows(29.2, 27.45, -28.4, 0, .24, 7.3, 10, 1, .15)
    box(.22, 1.86, 7.62, 29.56, 25.88, .38, stone)
    box(8, .18, 4.55, 14, 2.62, .36, bronze)
    for (const x of [1.05, 7.7, 21.65, 28.3]) box(x, 1.44, 0, .65, .78, 7.67, stone)
    if (!low) for (const x of [1.2, 22.2]) plant(x, 2.55, 8, 6.6)

    const corners = [[6,4],[24,4],[27,7],[27,22],[24,25],[6,25],[3,22],[3,7]] as const
    for (let i = 0; i < corners.length; i++) {
      const [x,y] = corners[i]!, [r,b] = corners[(i+1) % corners.length]!
      const len = Math.hypot(r-x,b-y), dx = (r-x)/len, dy = (b-y)/len
      const p = (s: number, z: number, offset = 0): Point => [x + s*dx + offset*dy, y + s*dy - offset*dx, z]
      const face = (u: number, v: number, z: number, h: number, depth: number, rgb: number, glass: boolean) =>
        quad(rgb, glass, p(u,z,depth), p(v,z,depth), p(v,z+h,depth), p(u,z+h,depth))
      const diagonal = i % 2 !== 0
      const n = diagonal ? 3 : Math.round(len / 1.5)
      const colors = diagonal ? [0x324e64,0x395a72] : [0x467797,0x588aa7,0x719aae,0x53859e]
      // Read diagonals as continuous dark glass at distance, with alternating floors on the broad faces.
      if (low && diagonal) face(0, len, 8, 84, 0, colors[0]!, true)
      else for (let f = 0; f < 21; f++) {
        const z = 8 + 4*f
        const bays = high ? n : 1
        for (let j = 0; j < bays; j++) {
          const tint = colors[(f + Math.floor(j / 3)) % colors.length]!
          face(j * len / bays, (j + 1) * len / bays, z, low ? 4 : 3.37, 0, tint, true)
        }
        if (low) continue
        face(0, len, z + 3.37, .63, 0, diagonal ? charcoal : 0x37576a, false)
        if (!low) face(0, len, z + 3.4, .11, .05, zinc, false)
      }
      face(0, len, 92, 2.55, 0, charcoal, false)
      face(0, len, 94.55, 1.18, 0, 0x55778b, true)
      face(0, len, 95.73, .27, 0, stone, false)
      if (!low) {
        face(len, 0, 94.55, 1.45, -.16, zinc, false)
        quad(stone, false, p(0,96), p(len,96), p(len,96,-.16), p(0,96,-.16))
      }
      const mid = (s: number): Point => {
        const [a,b] = p(s,94.55)
        return [15 + (a-15)*.45, 14.5 + (b-14.5)*.45, 94.55]
      }
      quad(zinc, false, p(0,94.55), p(len,94.55), mid(len), mid(0))
      if (!diagonal) {
        for (let j = 0; j <= n; j++) {
          if (low && j !== 0 && j !== n) continue
          const major = j % 3 === 0 || j === n
          if (!high && !major) continue
          const u = j * (len - .2) / n, v = u + (major ? .2 : .075)
          const d = major ? .42 : .13, top = major ? 96 : 92
          face(u,v,8,top-8,d,major ? ivory : zinc,false)
          if (major && !low) {
            quad(zinc,false,p(u,8),p(u,8,d),p(u,top,d),p(u,top))
            quad(zinc,false,p(v,8,d),p(v,8),p(v,top),p(v,top,d))
            quad(ivory,false,p(u,top,d),p(v,top,d),p(v,top),p(u,top))
          }
        }
      }
    }
    box(9, 9, 93, 12, 11, 2.97, charcoal)
    if (!low) for (let j = 0; j < 8; j++) box(9.35, 9.38+j*1.38, 95.97, 11.3, .24, .03, zinc)
  }

  switch (variant) {
    case 'village': return village()
    case 'qilou': return qilou()
    case 'apartments': return housing(false)
    case 'residence': return housing(true)
    case 'store': return retail(false)
    case 'shopfront': return retail(true)
    case 'mall': return mall()
    case 'office': return office()
  }
}
