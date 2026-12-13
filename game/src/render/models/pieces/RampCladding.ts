import * as THREE from 'three'

/**
 * Shared dark satin-brushed architectural steel cladding finish for stair
 * soffits/stringers/landings and escalator trusses/undercrofts.
 *
 * Replaces flat untextured colour blocks with a subtle, logical, seamless
 * 256×256 repeating rolled/brushed powder-coated dark metal texture (fine
 * directional satin grain, micro-speckle powder coat, and gentle rolled-sheet
 * tonal variation — no arbitrary baked grids or rivets that would clash with
 * sloped or triangular geometry).
 *
 * Mirrors Unity's `StationCommonMaterials.RampCladdingTexture` pixel-for-pixel.
 */

const CLADDING_SIZE = 256

function hash2i(x: number, y: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v)
}

/**
 * Sample the satin dark-steel luminance (0..255) at integer texel `(x, y)` in `[0, 256)`.
 * Pure deterministic math — no canvas or `Math.random()` required.
 */
export function sampleRampCladdingTexel(x: number, y: number): number {
  const px = ((x % CLADDING_SIZE) + CLADDING_SIZE) % CLADDING_SIZE
  const py = ((y % CLADDING_SIZE) + CLADDING_SIZE) % CLADDING_SIZE

  const u = px / CLADDING_SIZE
  const v = py / CLADDING_SIZE
  const tau = 2 * Math.PI

  // Gentle large-scale rolled-metal tonal variation (tileable periodic harmonics)
  const sheetWave =
    Math.sin(tau * (u * 1 + v * 1)) * 7.0 +
    Math.cos(tau * (u * 2 - v * 1)) * 4.5 +
    Math.sin(tau * (v * 3 + 0.35)) * 3.5

  // Fine directional satin-brushed metal hairlines along the sheet
  const rowA = (hash2i(0, py) - 0.5) * 14
  const rowB = (hash2i(1, py >> 1) - 0.5) * 8
  const rowC = (hash2i(2, (py + 1) >> 2) - 0.5) * 5
  const brush =
    Math.sin(tau * (v * 29 + u * 1)) * 3.5 +
    Math.cos(tau * (v * 61 - u * 2)) * 2.2

  // Fine powder-coat micro-speckle
  const micro = (hash2i(px, py) - 0.5) * 9

  return clampByte(208 + sheetWave + rowA + rowB + rowC + brush + micro)
}

export function createRampCladdingTexture(): THREE.DataTexture {
  const pixels = new Uint8Array(CLADDING_SIZE * CLADDING_SIZE * 4)
  for (let y = 0; y < CLADDING_SIZE; y++) {
    for (let x = 0; x < CLADDING_SIZE; x++) {
      const lum = sampleRampCladdingTexel(x, y)
      const offset = (y * CLADDING_SIZE + x) * 4
      // Subtle cool gunmetal-slate balance
      pixels[offset] = clampByte(lum * 0.96)
      pixels[offset + 1] = clampByte(lum * 0.99)
      pixels[offset + 2] = clampByte(lum * 1.03)
      pixels[offset + 3] = 255
    }
  }
  const texture = new THREE.DataTexture(pixels, CLADDING_SIZE, CLADDING_SIZE)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.anisotropy = 8
  texture.needsUpdate = true
  return texture
}

export function createRampCladdingMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    name: 'rampCladding',
    color: 0x4b535c,
    map: createRampCladdingTexture(),
    roughness: 0.52,
    metalness: 0.14,
  })
}

/**
 * Project planar metric UVs onto a geometry from its local vertex positions and
 * normals so the satin cladding grain stays true-to-scale on arbitrary spans.
 */
export function applyMetricCladdingUVs(geometry: THREE.BufferGeometry, tilePerMetre = 1): THREE.BufferGeometry {
  const pos = geometry.getAttribute('position')
  if (!pos) return geometry
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals()
  const norm = geometry.getAttribute('normal')
  const uvs = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const ax = Math.abs(norm.getX(i))
    const ay = Math.abs(norm.getY(i))
    const az = Math.abs(norm.getZ(i))
    if (ax >= ay && ax >= az) {
      uvs[i * 2] = y * tilePerMetre
      uvs[i * 2 + 1] = z * tilePerMetre
    } else if (ay >= ax && ay >= az) {
      uvs[i * 2] = x * tilePerMetre
      uvs[i * 2 + 1] = z * tilePerMetre
    } else {
      uvs[i * 2] = x * tilePerMetre
      uvs[i * 2 + 1] = y * tilePerMetre
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  return geometry
}
