import * as THREE from 'three'

/** Small repeatable surface maps shared by the game and the Unity GLB exporter. */
function surface(width: number, height: number, sample: (x: number, y: number) => number): THREE.DataTexture {
  const pixels = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4
      pixels.fill(sample(x / width, y / height), offset, offset + 3)
      pixels[offset + 3] = 255
    }
  }
  const texture = new THREE.DataTexture(pixels, width, height)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

export function createBenchFinishes() {
  const woodGrain = surface(256, 64, (x, y) => {
    const t = 2 * Math.PI
    const grain = t * y + .065 * Math.sin(t * x) + .025 * Math.sin(3 * t * x + 2 * t * y)
    return 225 + 13 * Math.sin(4 * grain) + 6 * Math.cos(15 * grain) + 5 * Math.sin(24 * grain + t * x)
  })
  const vinylGrain = surface(64, 64, (x, y) => {
    const t = 2 * Math.PI
    return 241 + 5 * Math.cos(t * (12 * x + 7 * y)) * Math.cos(t * (11 * y - 4 * x))
      + 4 * Math.sin(t * (13 * x - 9 * y))
  })
  return {
    benchWood: new THREE.MeshStandardMaterial({ name: 'benchWood', color: 0xb37649, map: woodGrain, roughness: .47 }),
    benchVinyl: new THREE.MeshStandardMaterial({ name: 'benchVinyl', color: 0x267aa5, map: vinylGrain, roughness: .59 }),
    benchPowderCoat: new THREE.MeshStandardMaterial({ name: 'benchPowderCoat', color: 0x293137, roughness: .45 }),
    benchWeld: new THREE.MeshStandardMaterial({ name: 'benchWeld', color: 0x414951, roughness: .56 }),
  }
}
