import assert from 'node:assert/strict'

/**
 * GLTFExporter ignores InstancedMesh instance matrices: it writes the base
 * geometry once at the node origin and drops `instanceColor`, which would export
 * a shelf with no stock. Expand every batch into ordinary meshes before export:
 * one merged geometry per authored instance colour, with the base material
 * cloned per colour and named `shelfGoods_<hex>`. Returns the colour mapping for
 * the manifest.
 */
export function expandStockInstances(root, { THREE, mergeGeometries, paletteNames, allowEmpty = process.env.METRO_MODEL_DETAIL === 'low' }) {
  const instanced = []
  root.traverse(object => { if (object.isInstancedMesh) instanced.push(object) })
  const baked = new Map()
  const matrix = new THREE.Matrix4(), local = new THREE.Matrix4(), color = new THREE.Color()
  let instances = 0
  for (const mesh of instanced) {
    assert.ok(!Array.isArray(mesh.material), `${mesh.name}: instanced batches use one material`)
    assert.ok(mesh.count > 0, `${mesh.name}: empty instanced batch`)
    mesh.updateMatrix()
    const base = mesh.material
    const baseName = paletteNames.get(base) ?? base.name ?? 'shelfGoods'
    const groups = new Map()
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix)
      mesh.getColorAt(i, color)
      const hex = color.getHexString()
      let group = groups.get(hex)
      if (!group) {
        group = { color: color.clone(), geometries: [], triangles: 0 }
        groups.set(hex, group)
      }
      const geometry = mesh.geometry.clone()
      local.multiplyMatrices(mesh.matrix, matrix)
      geometry.applyMatrix4(local)
      group.geometries.push(geometry)
      group.triangles += (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3
      instances++
    }
    const parent = mesh.parent
    assert.ok(parent, `${mesh.name}: instanced batch has no parent`)
    for (const [hex, group] of groups) {
      const key = `${base.uuid}|${hex}`
      let record = baked.get(key)
      if (!record) {
        const material = base.clone()
        material.name = `${baseName}_${hex}`
        // instanceColor already multiplies the white base colour; copy the
        // authored colour so the baked mesh renders exactly as the batch did.
        material.color.copy(group.color)
        record = { color: hex, material, instances: 0, triangles: 0 }
        baked.set(key, record)
      }
      record.instances += group.geometries.length
      record.triangles += group.triangles
      const geometry = group.geometries.length === 1
        ? group.geometries[0]
        : mergeGeometries(group.geometries, false)
      assert.ok(geometry, `${mesh.name}: could not merge ${group.geometries.length} ${hex} instances`)
      if (group.geometries.length > 1) group.geometries.forEach(clone => clone.dispose())
      const replacement = new THREE.Mesh(geometry, record.material)
      replacement.name = `${mesh.name || baseName}_${hex}`
      parent.add(replacement)
    }
    parent.remove(mesh)
    mesh.geometry.dispose()
  }
  if (!allowEmpty) {
    assert.ok(instanced.length > 0, 'the builder produced no instanced stock to expand')
  }
  return {
    instances,
    colors: [...baked.values()]
      .map(record => ({
        color: record.color,
        material: record.material.name,
        instances: record.instances,
        triangles: record.triangles,
      }))
      .sort((a, b) => (a.material < b.material ? -1 : a.material > b.material ? 1 : 0)),
  }
}
