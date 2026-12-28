import * as THREE from 'three'
import type { CityStyle } from '../sim/cityStyles.ts'
import { STOCK, type StockClass } from '../sim/stock.ts'
import type { ModelMaterials } from './models/PieceBuilder.ts'
import profiles from '../../../unity/Assets/StationDesigner/Resources/TrainCityLiveries.json' with { type: 'json' }
import detailSlots from '../../../unity/Assets/StationDesigner/Resources/TrainDetailSlots.json' with { type: 'json' }

// Exact exterior-photo matches only. Heights are metres above the car origin.
// The original lineLivery, moving leaves, glazing and insignia retain their own slots.
type Detail = 'seat' | 'expressSeat' | 'grip' | 'strap' | 'floor' | 'aisle' | 'frame' | 'lamp'
type Slot = 'body' | 'door' | 'mask' | Detail
interface Profile extends Partial<Record<Detail, string>> {
  body: string
  door: string
  mask?: string
  bands: [number, number, string][]
  divider?: number // Type B windscreen post offset from centre, in metres
}

// Blender merges by slot for the game. Studio keeps the original names
// (GLTFLoader strips the dot from Blender's numeric duplicate suffix).
function detailSlot(name: string): Detail | undefined {
  const key = name.replace(/[.\d]+$/, '')
  return (key.startsWith('static_city_') ? key.slice(12) :
    detailSlots[key as keyof typeof detailSlots]) as Detail | undefined
}

// Follow the rake of the B screen from the lower edge of its gasket.
// Work in consist coordinates so the two cabs mirror one another.
function screenPost(frame: THREE.Mesh, inverse: THREE.Matrix4, yUp: boolean) {
  const local = new THREE.Matrix4().multiplyMatrices(inverse, frame.matrixWorld)
  const bounds = new THREE.Box3()
  const p = new THREE.Vector3(), positions = frame.geometry.getAttribute('position')
  for (let i = 0; i < positions.count; i++)
    bounds.expandByPoint(p.fromBufferAttribute(positions, i).applyMatrix4(local))
  const sign = bounds.max.x > 0 ? 1 : -1
  const post = new THREE.Mesh(new THREE.BoxGeometry(.024, .086, 1.058), frame.material)
  post.name = 'b-cab-windscreen-divider'
  post.userData.cityDivider = true // keep independent through static batching
  post.rotation.y = -sign * Math.atan(.18)
  if (yUp) post.rotateOnWorldAxis(new THREE.Vector3(1, 0, 0), -Math.PI / 2)
  post.position.x = (sign > 0 ? bounds.max.x : bounds.min.x) - sign * .084
  post.position[yUp ? 'y' : 'z'] = 2.163
  return post
}

export function trainCityLivery(city: CityStyle, stock: StockClass): Profile | undefined {
  return (profiles[city] as Partial<Record<StockClass, Profile>> | undefined)?.[stock]
}

const WIDTH = 512, ROWS = 16
const projected = new WeakSet<THREE.BufferGeometry>()

// Both edges of this texture carry the same paint. Fade to plain body colour
// inboard, keeping the cab front, ceiling and display housings clear. Using
// car-local metres keeps bands level around curves and on reversed cars.
function projectBody(mesh: THREE.Mesh, inverse: THREE.Matrix4, halfWidth: number, yUp: boolean) {
  const geometry = mesh.geometry
  if (projected.has(geometry)) return
  const local = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)
  const p = new THREE.Vector3(), positions = geometry.getAttribute('position')
  const uv = new THREE.BufferAttribute(new Float32Array(positions.count * 2), 2)
  for (let i = 0; i < positions.count; i++) {
    p.fromBufferAttribute(positions, i).applyMatrix4(local)
    const side = yUp ? p.z : p.y
    const outer = THREE.MathUtils.clamp((Math.abs(side) - halfWidth + .15) * 4, 0, .5)
    uv.setXY(i, (yUp ? p.y : p.z) / 4, .5 + Math.sign(side) * outer)
  }
  geometry.setAttribute('uv', uv)
  projected.add(geometry)
}

function paintBands(map: THREE.DataTexture, profile: Profile, line: string) {
  const pixels = map.image.data as Uint8Array
  const fill = (start: number, end: number, hex: string, sidesOnly: boolean) => {
    const rgb = Number.parseInt(hex.slice(1), 16)
    for (let y = 0; y < ROWS; y++) {
      if (sidesOnly && y >= 6 && y < ROWS - 6) continue
      for (let x = Math.round(start * WIDTH / 4); x < Math.round(end * WIDTH / 4); x++) {
        const i = (y * WIDTH + x) * 4
        pixels[i] = rgb >> 16
        pixels[i + 1] = rgb >> 8
        pixels[i + 2] = rgb
        pixels[i + 3] = 255
      }
    }
  }
  fill(0, 4, profile.body, false)
  for (const [start, end, paint] of profile.bands) fill(start, end, paint === 'line' ? line : paint, true)
  map.needsUpdate = true
}

/** Bind once before batching. Studio GLBs are Y-up, game consists are Z-up.
 * Only material instances are per consist. The UV projection is city-independent. */
export function bindTrainCityPaint(root: THREE.Group, stock: StockClass, kit?: ModelMaterials) {
  const materials = new Map<Slot, { mat: THREE.MeshStandardMaterial; original: THREE.MeshStandardMaterial }>()
  const posts: THREE.Mesh[] = []
  const doors = new Set<THREE.Object3D>(root.userData.doors)
  root.updateWorldMatrix(true, true)
  const inverse = root.matrixWorld.clone().invert()
  const visit = (node: THREE.Object3D, leaf: boolean) => {
    leaf ||= doors.has(node) || /Door\d+$/.test(node.name) || node.userData.crewPanel || node.name.startsWith('metro-crew-door')
    if ((node as THREE.Mesh).isMesh) {
      const mesh = node as THREE.Mesh
      const detail = detailSlot(node.name)
      const bind = (mat: THREE.Material) => {
        const body = mat === kit?.trainBody || mat.name === 'trainBody'
        const mask = mat === kit?.bCabGraphite || mat.name === 'bCabGraphite'
        if (!detail && !body && !mask) return mat
        const slot = detail ?? (mask ? 'mask' : leaf ? 'door' : 'body')
        if (slot === 'body') projectBody(mesh, inverse, STOCK[stock].width / 2, !kit)
        const cached = materials.get(slot)
        if (cached) return cached.mat
        const original = mat as THREE.MeshStandardMaterial
        const instance = original.clone()
        if (slot === 'body') instance.userData.trainCityPaint = true
        if (detail && original.map) {
          // Game templates own their baked textures. Studio unloads the
          // individual GLB, including maps hidden by a painted floor.
          if (kit) instance.userData.sharedMap = true
          else instance.addEventListener('dispose', () => {
            if (!instance.map) original.map?.dispose()
          })
        }
        materials.set(slot, { mat: instance, original })
        root.userData.ownedMats?.push(instance)
        return instance
      }
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(bind) : bind(mesh.material)
      if (stock === 'B' && detail === 'frame') posts.push(screenPost(mesh, inverse, !kit))
    }
    for (const child of node.children) visit(child, leaf)
  }
  visit(root, false)
  for (const post of posts) root.add(post)

  let lastCity: CityStyle | undefined, lastLine: string | undefined
  return (city: CityStyle, line: string) => {
    if (city === lastCity && line === lastLine) return
    lastCity = city
    lastLine = line
    const profile = trainCityLivery(city, stock)
    for (const post of posts) {
      post.visible = !!profile?.divider
      post.position[kit ? 'y' : 'z'] = Math.sign(post.position.x) * (kit ? 1 : -1) * (profile?.divider ?? 0)
    }
    for (const [slot, { mat, original }] of materials) {
      if (slot !== 'body') {
        const paint = profile?.[slot === 'aisle' ? 'floor' : slot]
        mat.color.set(paint ?? original.color)
        if (slot === 'mask' || slot === 'door') continue
        if (paint && slot === 'aisle') mat.color.multiplyScalar(.84)
        const map = paint ? null : original.map
        if (mat.map !== map) {
          mat.map = map
          mat.needsUpdate = true
        }
        // Coloured seats are moulded or upholstered. Restore the original
        // brushed-steel shader (not copied by Material.clone) on a city switch.
        const surface = paint ? THREE.Material.prototype : original
        if (mat.onBeforeCompile !== surface.onBeforeCompile) {
          mat.onBeforeCompile = surface.onBeforeCompile
          mat.customProgramCacheKey = surface.customProgramCacheKey
          mat.needsUpdate = true
        }
        mat.metalness = paint ? .03 : original.metalness
        mat.roughness = paint && slot === 'seat' ? .44 : original.roughness
      } else if (!profile || !profile.bands.length) {
        mat.color.set(profile ? profile.body : original.color)
        if (!mat.map) continue
        mat.map.dispose()
        mat.map = null
        mat.needsUpdate = true
      } else {
        if (!mat.map) {
          mat.map = new THREE.DataTexture(new Uint8Array(WIDTH * ROWS * 4), WIDTH, ROWS)
          mat.map.colorSpace = THREE.SRGBColorSpace
          mat.map.magFilter = THREE.LinearFilter
          mat.map.minFilter = THREE.LinearMipmapLinearFilter
          mat.map.generateMipmaps = true
          mat.needsUpdate = true
        }
        mat.color.setHex(0xffffff)
        paintBands(mat.map as THREE.DataTexture, profile, line)
      }
    }
  }
}
