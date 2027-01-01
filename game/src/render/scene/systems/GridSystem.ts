import { contours, plannedCells } from '../../../sim/blockPlans.ts'
import type { Cell } from '../../../sim/types.ts'
import { axisAddress } from '../../../sim/blockAxis.ts'
// GridSystem — the editing grid and the placement cursor (moved verbatim from
// `render/scene.ts`: `clearGrid`, `buildGrid`, `setGridVisible`, `setCursor`).
//
// The grid is drawn as one anti-aliased procedural quad (analytic box-filtered
// 1 m minor + 5 m major lines with Nyquist & grazing-angle fade) over the
// station bounds at the active storey and rebuilt only when its extent key
// moves — most edits rebuild an identical grid, so the key check skips VBO churn.

import * as THREE from 'three'
import { SceneSystem } from './SceneSystem.ts'
import { packKey, wallShapeBounds } from '../../../sim/types.ts'
import type { SceneContext } from './SceneSystem.ts'

const GRID_VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldPos;
varying float vIsOrtho;
varying float vOrthoViewUp;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  vIsOrtho = projectionMatrix[3][3] > 0.5 ? 1.0 : 0.0;
  vOrthoViewUp = normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])).z;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`

const GRID_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;
uniform float uMinorOpacity;
uniform float uMajorOpacity;
uniform float uMajorStep;
uniform vec2 uAxis;

varying vec3 vWorldPos;
varying float vIsOrtho;
varying float vOrthoViewUp;

// Exact analytic box-filter integral of a 1-period pulse of width w centered on
// integers. Shifting by fract(p) keeps float precision intact at large coords.
vec2 gridBoxFilter(vec2 p, vec2 filterW, vec2 w) {
  vec2 fw = max(filterW, vec2(1e-5));
  vec2 base = fract(p) + 0.5 * w;
  vec2 a = base + 0.5 * fw;
  vec2 b = base - 0.5 * fw;
  vec2 Fa = w * floor(a) + min(fract(a), w);
  vec2 Fb = w * floor(b) + min(fract(b), w);
  return clamp((Fa - Fb) / fw, 0.0, 1.0);
}

float gridLayer(vec2 p, vec2 deriv, float targetPx, float worldCap) {
  vec2 fw = max(deriv, vec2(1e-5));
  vec2 w = min(vec2(worldCap), fw * targetPx);
  vec2 cov = gridBoxFilter(p, fw * 1.25, w);
  // Fade each axis smoothly to 0 before the 2 px Nyquist limit (deriv = 0.5)
  // so distant foreshortened lines never beat into moire waves.
  vec2 fade = 1.0 - smoothstep(vec2(0.10), vec2(0.34), fw);
  cov *= fade;
  return max(cov.x, cov.y);
}

void main() {
  vec2 p = mat2(uAxis.x,-uAxis.y,uAxis.y,uAxis.x)*(vWorldPos.xy-0.5)+0.5;
  vec2 ddxP = dFdx(p);
  vec2 ddyP = dFdy(p);
  vec2 deriv1 = vec2(length(vec2(ddxP.x, ddyP.x)), length(vec2(ddxP.y, ddyP.y)));

  float minorCov = gridLayer(p, deriv1, 1.25, 0.032);
  float majorCov = gridLayer(p / uMajorStep, deriv1 / uMajorStep, 1.50, 0.042);

  float viewDirUp = vIsOrtho > 0.5
    ? vOrthoViewUp
    : normalize(cameraPosition - vWorldPos).z;
  float grazing = smoothstep(0.03, 0.16, abs(viewDirUp));

  float alpha = max(minorCov * uMinorOpacity, majorCov * uMajorOpacity) * grazing;
  if (alpha < 0.002) discard;

  gl_FragColor = vec4(uColor, alpha);
  #include <colorspace_fragment>
}
`

export function createGridMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0x2a3444) },
      uMinorOpacity: { value: 0.8 },
      uMajorOpacity: { value: 0.85 },
      uAxis: { value:new THREE.Vector2(1,0) },
      uMajorStep: { value: 5.0 },
    },
    vertexShader: GRID_VERTEX_SHADER,
    fragmentShader: GRID_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  })
}

export class GridSystem extends SceneSystem {
  grid: THREE.Group = new THREE.Group()
  /** The horizontal extent; storey changes only translate the group. */
  private gridKey = ''
  private readonly gridMaterial: THREE.ShaderMaterial = createGridMaterial()
  cursor: THREE.Mesh
  /** 隐藏界面: the lattice and its cell cursor are put away. */
  private hideUI = false

  constructor(ctx: SceneContext) {
    super(ctx)
    this.ctx.scene.add(this.grid)
    // A 1 m square that lines up with the block grid: the 4-segment ring starts
    // at 45° so its corners are the cell corners, and it is never rotated, so it
    // highlights exactly the cell under the pointer at any camera angle.
    const cursorGeo = this.squareRing
    this.cursor = new THREE.Mesh(cursorGeo, new THREE.MeshBasicMaterial({ color: 0x6ee7ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide }))
    this.cursor.visible = false
    this.ctx.scene.add(this.cursor)
  }

  clearGrid(): void {
    // `Group.clear()` only unparents: release each old VBO while the grid's
    // scene-lifetime material keeps its compiled program across resizes.
    for (const child of this.grid.children) {
      const mesh = child as THREE.Mesh
      mesh.geometry?.dispose()
    }
    this.grid.clear()
  }

  buildGrid(): void {
    const box = this.ctx.bounds
    const x0 = Math.floor(box.min.x / 5) * 5 - 5
    const x1 = Math.ceil(box.max.x / 5) * 5 + 5
    const y0 = Math.floor(box.min.y / 5) * 5 - 5
    const y1 = Math.ceil(box.max.y / 5) * 5 + 5
    const z = this.ctx.activeZ + 1.002
    // Q/E only translates the lattice; retain its geometry, material and GPU buffer.
    this.grid.position.z = z
    // Only a horizontal extent change needs new vertices. Both setStation and
    // setLevel call this; neither needs another allocation for unchanged bounds.
    const key = `${x0},${x1},${y0},${y1}`
    if (key === this.gridKey && this.grid.children.length > 0) return
    this.clearGrid()
    this.gridKey = key
    const positions = new Float32Array([
      x0, y0, 0,
      x1, y0, 0,
      x1, y1, 0,
      x0, y1, 0,
    ])
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geo.setIndex([0, 1, 2, 0, 2, 3])
    geo.computeBoundingBox()
    geo.computeBoundingSphere()
    const mesh = new THREE.Mesh(geo, this.gridMaterial)
    mesh.frustumCulled = true
    this.grid.add(mesh)
  }

  /**
   * Draw or drop the lattice. The cell cursor is the grid's own pointer mark, so
   * it goes with it: a highlight ring floating on an invisible grid says nothing.
   */
  setGridVisible(on: boolean): void {
    this.grid.visible = on
    if (!on) this.cursor.visible = false
  }

  get gridVisible(): boolean {
    return this.grid.visible
  }

  /** 隐藏界面: take the drawing lattice and its cell cursor away, or put them back. */
  setHideUI(on: boolean): void {
    this.hideUI = on
    this.setGridVisible(!on)
  }

  private axis = 0
  private cursorPlan?:Cell
  private readonly squareRing = new THREE.RingGeometry(.6,Math.SQRT1_2,4,1,Math.PI/4)

  private matchCursor(tile?:Cell) {
    if (this.cursorPlan===tile) return
    if (this.cursor.geometry!==this.squareRing) this.cursor.geometry.dispose()
    this.cursorPlan=tile
    if (!tile) {
      this.cursor.geometry=this.squareRing
      return
    }
    const points:number[]=[]
    for(const poly of contours(tile)) {
      const n=poly.length
      let cx=0,cy=0
      for(let i=0;i<n;i+=2) { cx+=poly[i]*2/n; cy+=poly[i+1]*2/n }
      for(let i=0;i<n;i+=2) {
        const j=(i+2)%n
        const x=poly[i]-.5,y=poly[i+1]-.5,u=poly[j]-.5,v=poly[j+1]-.5
        const a=x+.13*(cx-poly[i]), b=y+.13*(cy-poly[i+1])
        const c=u+.13*(cx-poly[j]), d=v+.13*(cy-poly[j+1])
        points.push(x,y,0,u,v,0,c,d,0,x,y,0,c,d,0,a,b,0)
      }
    }
    this.cursor.geometry=new THREE.BufferGeometry()
    this.cursor.geometry.setAttribute('position',new THREE.Float32BufferAttribute(points,3))
  }
  setBuildAxis(axis:number) {
    this.axis = axis
    const a = axis*Math.PI/180
    this.gridMaterial.uniforms.uAxis.value.set(Math.cos(a),Math.sin(a))
  }

  setCursor(cell: [number, number, number] | null, valid = true, matchShape = false): void {
    // Nothing to aim at while the lattice is hidden, so a pick under the pointer
    // does not put the ring back: 隐藏界面 draws no editing furniture at all.
    if (!cell || this.hideUI) {
      this.cursor.visible = false
      return
    }
    this.cursor.visible = true
    const tile = plannedCells(this.ctx.stationData?.cells)?.get(packKey(...cell))
    this.matchCursor(tile)
    const bounds = matchShape ? wallShapeBounds(this.ctx.thinSides.get(packKey(...cell))) : null
    this.cursor.position.set(cell[0] + (bounds ? (bounds.x0 + bounds.x1) / 2 : 0.5), cell[1] + (bounds ? (bounds.y0 + bounds.y1) / 2 : 0.5), cell[2] + 1.02)
    this.cursor.rotation.z = 0
    if (this.axis && !matchShape && !tile) {
      const [x,y] = axisAddress(this.axis,cell,true)
      const a = this.axis*Math.PI/180
      this.cursor.position.x = .5+x*Math.cos(a)-y*Math.sin(a)
      this.cursor.position.y = .5+x*Math.sin(a)+y*Math.cos(a)
      this.cursor.rotation.z = a
    }
    this.cursor.scale.set(bounds ? bounds.x1 - bounds.x0 : 1, bounds ? bounds.y1 - bounds.y0 : 1, 1)
    const mat = this.cursor.material as THREE.MeshBasicMaterial
    mat.color.setHex(valid ? 0x6ee7ff : 0xff5d5d)
  }

  override dispose(): void {
    // Scene-lifetime objects: the lattice group, the cursor ring and its
    // material. `clearGrid` disposes the replaced quad geometries.
    this.clearGrid()
    this.gridMaterial.dispose()
    this.ctx.scene.remove(this.grid)
    this.ctx.scene.remove(this.cursor)
    if(this.cursor.geometry!==this.squareRing) this.squareRing.dispose()
    this.cursor.geometry.dispose()
    ;(this.cursor.material as THREE.Material).dispose()
  }
}
