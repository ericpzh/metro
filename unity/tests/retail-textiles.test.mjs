import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const models = new URL('../Assets/StationDesigner/Generated/Models/', import.meta.url)
const { families } = JSON.parse(readFileSync(new URL('../asset-recipes/catalogue.json', import.meta.url), 'utf8'))

function readModel(name) {
  const bytes = readFileSync(new URL(`${name}.glb`, models))
  return JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
}

for (const [variant, fabrics] of [
  ['rail', ['stock-garments', 'stock-sweaters', 'stock-jackets', 'stock-folded-knit']],
  ['table', ['stock-folded-cotton', 'stock-folded-knit', 'stock-folded-denim']],
  ['wall', ['stock-garments', 'stock-sweaters', 'stock-jackets', 'stock-folded-knit', 'stock-folded-denim']],
]) {
  test(`Unity clothing ${variant} embeds matte textiles and contoured stock`, () => {
    const name = `shelf-clothing-${variant}`
    const gltf = readModel(name)
    const recipe = families.find(asset => asset.catalogueId === name)
    const imageIndices = new Set()
    for (const fabric of fabrics) {
      const stock = gltf.nodes.filter(node => node.mesh !== undefined && node.name?.startsWith(`${fabric}_`))
      assert.ok(stock.length, `missing ${fabric} meshes`)
      for (const node of stock) for (const primitive of gltf.meshes[node.mesh].primitives) {
        const material = gltf.materials[primitive.material]
        const pbr = material.pbrMetallicRoughness
        assert.match(material.name, /^shelfGoodsTextile_[0-9a-f]{6}$/)
        assert.equal(pbr.metallicFactor, 0)
        assert.ok(pbr.roughnessFactor > .9)
        for (const map of [pbr.baseColorTexture, material.normalTexture]) {
          const source = gltf.textures[map.index].source
          assert.equal(typeof gltf.images[source].bufferView, 'number')
          imageIndices.add(source)
        }
        for (const attribute of ['NORMAL', 'TANGENT', 'TEXCOORD_0', 'COLOR_0']) {
          assert.equal(typeof primitive.attributes[attribute], 'number', `${node.name} lacks ${attribute}`)
        }
        assert.ok(gltf.accessors[primitive.indices].count > 1000, `${node.name} lost its contoured surface`)
      }
    }
    assert.equal(imageIndices.size, 2, 'garments should share one albedo and one normal atlas')
    assert.equal(recipe.textures, gltf.images.length)
    const triangles = gltf.meshes.flatMap(mesh => mesh.primitives)
      .reduce((count, primitive) => count + gltf.accessors[primitive.indices ?? primitive.attributes.POSITION].count / 3, 0)
    assert.equal(recipe.triangles, triangles)
  })
}

for (const [model, parts] of [
  ['shelf-clothing-shoes', [
    ['stock-sneakers', 'Matte'], ['stock-sneakers-midsoles', 'Matte'], ['stock-sneakers-trim', 'Matte'],
    ['stock-loafers', 'Leather'], ['stock-boots', 'Leather'], ['stock-boots-outsoles', 'Matte'],
    ['stock-totes', 'Leather'], ['stock-flaps-front-panels', 'Leather'], ['stock-bag-handles-tote', 'Leather'],
  ]],
  ['shelf-bags', [
    ['stock-bags', 'Leather'], ['stock-bags-seams', 'Leather'], ['stock-bucket-bags', 'Leather'],
    ['stock-bucket-bags-drawcord', 'Leather'], ['stock-flap-bags-front-panels', 'Leather'],
    ['stock-saddle-bags-front-panels', 'Leather'], ['stock-bag-handles-saddle', 'Leather'],
  ]],
]) {
  test(`${model} ships its footwear or leather components with their authored finishes`, () => {
    const gltf = readModel(model)
    for (const [name, finish] of parts) {
      const nodes = gltf.nodes.filter(node => node.mesh !== undefined && node.name?.startsWith(`${name}_`))
      assert.ok(nodes.length, `missing ${name}`)
      for (const node of nodes) for (const primitive of gltf.meshes[node.mesh].primitives) {
        const { name, pbrMetallicRoughness: pbr } = gltf.materials[primitive.material]
        assert.ok(name.startsWith(`shelfGoods${finish}_`))
        assert.equal(pbr.metallicFactor, 0)
        assert.equal(typeof primitive.attributes.COLOR_0, 'number')
        assert.ok(finish === 'Leather' ? pbr.roughnessFactor < .65 : pbr.roughnessFactor > .8)
      }
    }
  })
}
