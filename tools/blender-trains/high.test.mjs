import test from 'node:test';
import assert from 'node:assert/strict';
import { simplifyHigh } from './high.mjs';

// Two planar grids share one index accessor, as Blender does for identical
// topology. Only the bogie is eligible. UVs identify each original vertex.
function fixture() {
  const positions = [], normals = [], uv = [], triangles = [];
  for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
    positions.push(x, y, 0);
    normals.push(0, 0, 1);
    uv.push(x / 8, y / 8);
    const i = 9 * y + x;
    if (x < 8 && y < 8) triangles.push(i, i+1, i+9, i+9, i+1, i+10);
  }
  const chunks = [], accessors = [], bufferViews = [];
  let offset = 0;
  function add(values, type, width, Type = Float32Array) {
    const data = Buffer.from(new Type(values).buffer);
    chunks.push(data);
    const bufferView = bufferViews.push({byteOffset: offset, byteLength: data.length, buffer: 0}) - 1;
    offset += data.length;
    return accessors.push({type, count: values.length / width, bufferView,
      componentType: Type === Float32Array ? 5126 : 5123}) - 1;
  }
  const indices = add(triangles, 'SCALAR', 1, Uint16Array);
  const nodes = [{name:'bogie-frame', mesh:0}, {name:'metro-cab-instruments', mesh:1}];
  const meshes = nodes.map(() => ({primitives:[{material:0, indices, attributes:{
    POSITION:add(positions, 'VEC3', 3), NORMAL:add(normals, 'VEC3', 3), TEXCOORD_0:add(uv, 'VEC2', 2)
  }}]}));
  const json = Buffer.from(JSON.stringify({asset:{version:'2.0'}, accessors, bufferViews,
    buffers:[{byteLength:offset}], nodes, meshes, materials:[{name:'steel'}]}));
  const pad = Buffer.alloc(-json.length & 3, 32);
  const header = Buffer.alloc(20), bin = Buffer.alloc(8);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + json.length + pad.length + offset, 8);
  header.writeUInt32LE(json.length + pad.length, 12);
  header.write('JSON', 16);
  bin.writeUInt32LE(offset);
  bin.write('BIN', 4);
  return Buffer.concat([header, json, pad, bin, ...chunks]);
}

test('High separates shared indices and compacts attributes together', async () => {
  const source = fixture();
  const {bytes, before, after} = await simplifyHigh(source, 'D');
  assert.equal(before, 256);
  assert(after < before);
  const size = bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.subarray(20, 20+size));
  function read(id, Type = Float32Array) {
    const v = doc.bufferViews[doc.accessors[id].bufferView];
    return new Type(bytes.buffer, bytes.byteOffset + 28 + size + v.byteOffset, v.byteLength / Type.BYTES_PER_ELEMENT);
  }
  const [part, fixed] = doc.meshes.map(m => m.primitives[0]);
  assert.notEqual(part.indices, fixed.indices);
  assert.equal(read(fixed.indices, Uint16Array).length, 384);
  assert.equal(read(fixed.attributes.POSITION).length, 243);
  const pos = read(part.attributes.POSITION), uv = read(part.attributes.TEXCOORD_0);
  assert.equal(new Set(read(part.indices, Uint16Array)).size, pos.length / 3);
  for (let i = 0; i < pos.length / 3; i++) {
    assert.equal(pos[i*3], uv[i*2]*8);
    assert.equal(pos[i*3+1], uv[i*2+1]*8);
  }
  assert.deepEqual((await simplifyHigh(source, 'D')).bytes, bytes);
  await assert.rejects(simplifyHigh(bytes, 'D'), /original rigid/);
});
