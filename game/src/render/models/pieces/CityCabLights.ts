import * as THREE from 'three'
import type { CabFinish, Panel, Point } from './CityCabFace.ts'

// The points describe the right-hand unit in front elevation. Mirror the
// assembly as a whole so its optical axes and the rear lamps stay paired.
export function cabLights(key: string, panel: Panel, brow?: Point) {
  for (const side of [-1, 1]) {
    function disc(role: CabFinish, y: number, z: number, r: number, lift: number, depth = 0) {
      const s = new THREE.Shape()
      s.absarc(side*y, z, r, 0, Math.PI*2, false)
      panel(role, s, lift, depth)
    }

    function rounded(points: Point[], round = .12) {
      const pts = points.map(([y,z]) => new THREE.Vector2(side*y,z))
      const path = new THREE.Shape()
      pts.forEach((p,i) => {
        const before = p.clone().lerp(pts[(i+pts.length-1)%pts.length],round)
        const after = p.clone().lerp(pts[(i+1)%pts.length],round)
        if (i === 0) path.moveTo(before.x,before.y)
        else path.lineTo(before.x,before.y)
        path.quadraticCurveTo(p.x,p.y,after.x,after.y)
      })
      path.closePath()
      return path
    }

    // The seal ends at the edge of the casting. A raised return surrounds
    // the recessed reflector, with no body-coloured plate under the unit.
    function housing(points: Point[], bed: CabFinish = 'chrome', trim: CabFinish = 'rim', round = .12) {
      const box = new THREE.Box2().setFromPoints(points.map(p => new THREE.Vector2(...p)))
      const c = box.getCenter(new THREE.Vector2())
      const size = box.getSize(new THREE.Vector2())
      const inset = (d: number) => rounded(points.map(([y,z]) => [
        y + (c.x-y)*2*d/size.x, z + (c.y-z)*2*d/size.y,
      ]), round)
      panel('housing', inset(0), .008, .011)
      panel(bed, inset(.009), .012, .005)
      const lip = inset(.009)
      lip.holes.push(inset(.024))
      panel(trim, lip, .021, .010)
    }

    function lens(y: number, z: number, r: number, role: 'head' | 'tail' = 'head') {
      disc('rubber',y,z,r+.019,.018,.008)
      disc('chrome',y,z,r+.010,.024,.007)
      disc(role,y,z,r,.028,.005)
    }
    function bar(role: CabFinish, points: Point[]) {
      panel(role,rounded(points),.024,.013)
    }

    if (brow) {
      disc('rubber',brow[0],brow[1],.058,.012,.013)
      disc(key === 'wuhanA' ? 'amber' : 'marker',brow[0],brow[1],.039,.019,.008)
    }
    switch (key) {
      case 'shenzhenA':
        housing([[.61,1.17],[.72,1.41],[1.33,1.62],[1.24,1.19]], 'accent', 'chrome')
        lens(.84,1.30,.056)
        for (let i=0; i<5; i++) {
          const a = i*2*Math.PI/5
          disc('housing',1.10+.054*Math.sin(a),1.37+.054*Math.cos(a),.039,.018)
        }
        lens(1.10,1.37,.034,'tail')
        break
      case 'shanghaiA':
        housing([[.72,1.20],[.72,1.40],[1.16,1.56],[1.35,1.45],[1.29,1.25],[.86,1.16]],'chrome','rim',.33)
        lens(.88,1.30,.078)
        lens(1.15,1.37,.074)
        disc('tail',1.02,1.32,.028,.025)
        break
      case 'beijingA':
        housing([[.709,1.316],[1.192,1.743],[.906,1.047]],'rubber','rim',.07)
        bar('tail',[[.910,1.12],[1.059,1.47],[1.131,1.616],[.953,1.16]])
        lens(.864,1.321,.042)
        lens(.948,1.435,.035)
        break
      case 'chengduA':
        housing([[.95,1.26],[1.37,1.36],[1.41,1.59],[.95,1.48]],'chrome','chrome')
        bar('head',[[1.09,1.32],[1.34,1.39],[1.35,1.54],[1.09,1.47]])
        lens(1.02,1.385,.034,'tail')
        break
      case 'wuhanA':
        // The light guide turns up beside the glass. Its narrow vertical
        // section has a constant width, unlike the tapered reflector below.
        panel('housing',rounded([[.616,1.197],[.728,1.546],[1.217,1.708],[1.232,2.148],
          [1.311,2.148],[1.321,1.483]]),.009,.011)
        panel('amber',rounded([[.642,1.226],[.747,1.524],[1.234,1.686],[1.252,2.125],
          [1.288,2.125],[1.298,1.498]]),.014,.006)
        panel('rubber',rounded([[.673,1.269],[.770,1.498],[1.264,1.662],[1.264,1.516]]),.021,.008)
        lens(.89,1.43,.053)
        lens(1.12,1.525,.052)
        lens(.742,1.36,.030,'tail')
        break
      case 'nanjingA':
        disc('housing',1.00,1.32,.147,.009,.011)
        lens(1.00,1.32,.100)
        lens(.97,1.63,.043,'tail')
        break
      case 'hangzhouA':
        housing([[.69,1.28],[.91,1.57],[1.34,1.78],[1.28,1.50],[.91,1.12]],'chrome','rim',.22)
        lens(.91,1.33,.070)
        lens(1.09,1.49,.081)
        lens(1.23,1.61,.031,'tail')
        break
      case 'zhengzhouA':
        housing([[.71,1.23],[.89,1.38],[1.34,1.74],[1.36,1.52],[1.08,1.27]],'rubber','rim')
        bar('chrome',[[.89,1.32],[1.31,1.65],[1.32,1.54],[1.09,1.32]])
        bar('head',[[1.01,1.35],[1.28,1.59],[1.29,1.54],[1.09,1.35]])
        bar('tail',[[.77,1.26],[.91,1.34],[1.04,1.30],[.94,1.27]])
        break
      case 'shenzhenB':
        housing([[.78,1.11],[.94,1.68],[1.24,1.68],[1.15,1.33],[.98,1.15]],'chrome','housing',.23)
        lens(1.064,1.48,.067)
        lens(.981,1.30,.048,'tail')
        break
      case 'beijingB':
        housing([[1.055,1.38],[1.055,1.81],[1.32,1.81],[1.32,1.49]],'housing','chrome',.06)
        lens(1.185,1.69,.073)
        lens(1.185,1.515,.052,'tail')
        break
      case 'chengduB':
        housing([[.37,1.17],[.59,1.42],[1.19,1.55],[1.06,1.31],[.67,1.17]],'rubber','rim',.28)
        bar('tail',[[.44,1.21],[.63,1.39],[.82,1.41],[.72,1.23]])
        bar('tail',[[.84,1.44],[1.13,1.51],[1.04,1.35],[.87,1.31]])
        lens(.81,1.35,.071)
        break
      case 'chongqingB':
        housing([[.72,1.19],[1.12,1.66],[1.12,1.19]],'chrome','rim',.06)
        lens(.985,1.30,.069)
        lens(1.044,1.453,.028,'tail')
        break
      case 'wuhanB':
        housing([[.88,1.145],[.88,1.52],[1.35,1.52],[1.30,1.34],[1.16,1.21]],'chrome','rim',.09)
        lens(1.017,1.403,.062)
        lens(1.205,1.428,.050)
        lens(.978,1.253,.030,'tail')
        break
      case 'nanjingB':
        housing([[.51,1.255],[.72,1.535],[1.19,1.706],[1.16,1.36]],'chrome','rim',.18)
        lens(.982,1.49,.089)
        lens(.745,1.39,.048,'tail')
        break
      case 'tianjinB':
        housing([[.43,1.16],[.43,1.39],[.74,1.43],[1.205,1.81],[1.205,1.35],[.74,1.18]],'rubber','chrome',.13)
        bar('tail',[[.49,1.21],[.49,1.35],[.665,1.366],[.665,1.224]])
        lens(.798,1.335,.060)
        lens(1.05,1.476,.092)
        break
      case 'hangzhouB':
        housing([[.649,1.237],[.78,1.495],[1.08,1.698],[1.035,1.44],[.91,1.237]],'chrome','rim',.16)
        lens(.832,1.335,.047)
        lens(.935,1.46,.045)
        disc('tail',1.002,1.58,.029,.025)
        break
      case 'xianB':
        housing([[.482,1.207],[.53,1.423],[1.172,1.635],[1.094,1.365]],'rubber','chrome',.19)
        lens(.657,1.348,.046)
        lens(.822,1.397,.044)
        bar('tail',[[.924,1.39],[.925,1.49],[1.111,1.565],[1.059,1.436]])
        break
      case 'zhengzhouB':
        housing([[.858,1.10],[.99,1.588],[1.29,1.659],[1.2,1.258]],'chrome','rim',.09)
        lens(1.109,1.464,.078)
        lens(1.024,1.28,.050,'tail')
        break
      case 'shanghaiC':
        housing([[1.02,1.21],[1.02,1.465],[1.285,1.465],[1.285,1.21]],'rubber','rim')
        bar('head',[[1.062,1.271],[1.062,1.408],[1.19,1.408],[1.19,1.271]])
        bar('tail',[[1.205,1.271],[1.205,1.408],[1.243,1.408],[1.243,1.271]])
        break
      case 'beijingL':
        housing([[.795,1.317],[.825,1.511],[1.24,1.574],[1.151,1.42]],'chrome','rim')
        bar('head',[[.91,1.39],[.91,1.495],[1.195,1.544],[1.114,1.442]])
        disc('tail',.863,1.424,.036,.024)
        break
    }
  }
}
