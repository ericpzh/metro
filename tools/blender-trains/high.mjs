// High car preset, applied once to the losslessly packed Blender export.
// Only static fittings are eligible. Door rigs, shell, glass, printed details,
// instruments, micro-controls and seat anchors retain their original geometry.
import { createHash } from 'node:crypto';
import { MeshoptSimplifier } from '../unity-assets/node_modules/meshoptimizer/index.js';

const eligible = /^(bogie-|underframe-|metro-(door-portal|door-indicators|cabinet-hardware|bogie-hardware|handle-pivots|interior-mounts|seat-windscreen|driver-cab-console|underframe-piping|hvac-screens|coupler-details|cab-partition-fittings|pillar-fittings|d-undertray-fittings)|seat-end-|hanging-strap|cabin-(bench|ring-light|centre-grip|pole-foot|rail-hanger)|d-(transverse-seat|seatback-grab-handle|seat-armrest))/;
const protectedMaterial = /cabPrint|cabBreakerRed|cabEmergencyRed|glass|livery|decal|artwork|screen|light|label|display|trainbody/i;
const portalTolerance = { A: .75, B: .95, C: .75, D: .75, L: .55 };

function tolerance(name, base) {
  if (/driver-cab/.test(name)) return .69;
  if (/cab-partition/.test(name)) return .7;
  if (/bogie-damper-body/.test(name)) return .5;
  if (/underframe-access-lid|underframe-air-reservoir|bogie-bearing-cap|bogie-traction-motor/.test(name)) return 1.05;
  if (/^bogie-(wheel-(tyre|web)|side-frame|primary-coil-spring|secondary-air-cushion|axle-box)|^d-transverse|^cabin-bench/.test(name)) return base * .45;
  if (/^(?:metro-)?bogie-/.test(name)) return base * .65;
  if (/cabinet-hardware/.test(name)) return Math.min(base * 1.4, 3.15);
  return /^underframe/.test(name) ? base * 1.4 : base;
}

// Repack all views, including untouched images and animations, sharing identical payloads.
function encode(doc, chunks) {
  const offsets = new Map(), bin = [];
  let length = 0;
  for (const [i, bytes] of chunks.entries()) {
    const key = createHash('sha256').update(bytes).digest('hex');
    if (!offsets.has(key)) {
      offsets.set(key, length);
      const pad = Buffer.alloc((-bytes.length) & 3);
      bin.push(bytes, pad);
      length += bytes.length + pad.length;
    }
    Object.assign(doc.bufferViews[i], { byteOffset: offsets.get(key), byteLength: bytes.length });
  }
  doc.buffers[0].byteLength = length;
  const json = Buffer.from(JSON.stringify(doc)), pad = Buffer.alloc((-json.length) & 3, 32);
  const head = Buffer.alloc(20), tail = Buffer.alloc(8);
  head.write('glTF');
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + json.length + pad.length + length, 8);
  head.writeUInt32LE(json.length + pad.length, 12);
  head.write('JSON', 16);
  tail.writeUInt32LE(length);
  tail.write('BIN', 4);
  return Buffer.concat([head, json, pad, tail, ...bin]);
}

export async function simplifyHigh(src, stock, scale = 1) {
  await MeshoptSimplifier.ready;
  const size = src.readUInt32LE(12);
  const doc = JSON.parse(src.subarray(20, 20 + size));
  const { accessors, bufferViews, nodes } = doc;
  const base = stock === 'D' ? 3.45 : 1.92;
  if (doc.skins?.length || doc.buffers.length !== 1 || doc.asset.extras?.metroHighPreset)
    throw Error('Expected an original rigid Blender car export');
  const chunks = bufferViews.map(v => {
    const start = 28 + size + (v.byteOffset ?? 0);
    return src.subarray(start, start + v.byteLength);
  });
  const uses = new Uint32Array(accessors.length), owners = new Uint32Array(chunks.length);
  for (const a of accessors) owners[a.bufferView]++;
  for (const image of doc.images ?? []) owners[image.bufferView]++;
  for (const anim of doc.animations ?? []) for (const s of anim.samplers) {
    uses[s.input]++;
    uses[s.output]++;
  }
  for (const m of doc.meshes) for (const p of m.primitives) {
    uses[p.indices]++;
    for (const attrs of [p.attributes, ...p.targets ?? []]) for (const i of Object.values(attrs)) uses[i]++;
  }
  const meshes = new Map();
  for (const n of nodes) if (n.mesh != null) {
    if (!meshes.has(n.mesh)) meshes.set(n.mesh, []);
    meshes.get(n.mesh).push(n);
  }
  function array(a, Type) {
    const bytes = chunks[a.bufferView];
    return new Type(bytes.buffer, bytes.byteOffset, bytes.length / Type.BYTES_PER_ELEMENT);
  }
  function replace(a, values, width) {
    chunks[a.bufferView] = Buffer.from(values.buffer, values.byteOffset, values.byteLength);
    a.count = values.length / width;
    for (const key of ['min', 'max']) if (a[key]) {
      const op = key === 'min' ? Math.min : Math.max;
      const bounds = Array.from(values.subarray(0, width));
      for (let i = width; i < values.length; i++) bounds[i % width] = op(bounds[i % width], values[i]);
      a[key] = bounds;
    }
  }
  const parts = new Map();
  let before = 0, after = 0;
  for (const [mi, mesh] of doc.meshes.entries()) {
    const instances = meshes.get(mi) ?? [];
    for (const p of mesh.primitives) {
      let idx = accessors[p.indices];
      if (!idx || (p.mode ?? 4) !== 4) throw Error('Expected indexed train triangles');
      before += idx.count / 3;
      after += idx.count / 3;
      if (!instances.length || !instances.every(n => eligible.test(n.name) && !n.scale && !n.matrix) ||
          p.targets || p.extensions || idx.count < 72 || protectedMaterial.test(doc.materials[p.material]?.name)) continue;
      const ids = Object.values(p.attributes);
      const Type = {5123: Uint16Array, 5125: Uint32Array}[idx.componentType];
      const pos = accessors[p.attributes.POSITION], normal = accessors[p.attributes.NORMAL];
      if (!Type || pos?.type !== 'VEC3' || normal?.type !== 'VEC3' ||
          ids.some(i => uses[i] !== 1 || accessors[i].componentType !== 5126 || accessors[i].count !== pos.count) ||
          [idx, ...ids.map(i => accessors[i])].some(a => a.sparse || a.byteOffset ||
            owners[a.bufferView] !== 1 || bufferViews[a.bufferView].byteStride)) continue;

      const name = instances[0].name.replace(/\.\d+$/, '');
      const portal = name === 'metro-door-portal';
      const locks = portal
        ? Uint8Array.from({ length: pos.count }, (_, i) => Number(array(pos, Float32Array)[3 * i + 2] < 0.76))
        : null;
      if (portal) {
        const triIds = array(idx, Type);
        const orig = locks.slice();
        for (let i = 0; i < triIds.length; i += 3) {
          if (orig[triIds[i]] || orig[triIds[i + 1]] || orig[triIds[i + 2]]) {
            locks[triIds[i]] = locks[triIds[i + 1]] = locks[triIds[i + 2]] = 1;
          }
        }
      }
      const errMm = (portal || name === 'metro-door-indicators')
        ? (portalTolerance[stock] ?? 0.75) * scale
        : tolerance(name, base) * scale;
      const [out] = MeshoptSimplifier.simplifyWithAttributes(
        new Uint32Array(array(idx, Type)), array(pos, Float32Array), 3, array(normal, Float32Array), 3,
        [.002, .002, .002], locks, Math.ceil(idx.count / 3 * .18) * 3,
        errMm * .001, ['ErrorAbsolute', 'Permissive', 'LockBorder']);
      if (!out.length || out.length >= idx.count) continue;
      const saved = (idx.count - out.length) / 3;
      after -= saved;
      for (const n of instances) parts.set(n.name, (parts.get(n.name) ?? 0) + saved);

      // Copy on write for shared indices. Keep vertices in original order and
      // apply one identical remap to every attribute, including UV seams.
      if (uses[p.indices] > 1) {
        uses[p.indices]--;
        const view = bufferViews.push({...bufferViews[idx.bufferView]}) - 1;
        idx = {...idx, bufferView: view};
        p.indices = accessors.push(idx) - 1;
      }
      const remap = new Int32Array(pos.count).fill(-1), keep = [];
      for (const i of out) remap[i] = 0;
      for (let i = 0; i < remap.length; i++) if (remap[i] === 0) remap[i] = keep.push(i) - 1;
      for (const id of ids) {
        const a = accessors[id], data = array(a, Float32Array), width = data.length / a.count;
        const packed = new Float32Array(keep.length * width);
        for (let i = 0; i < keep.length; i++)
          packed.set(data.subarray(keep[i] * width, (keep[i] + 1) * width), i * width);
        replace(a, packed, width);
      }
      idx.componentType = keep.length <= 65535 ? 5123 : 5125;
      const Indices = idx.componentType === 5123 ? Uint16Array : Uint32Array;
      replace(idx, Indices.from(out, i => remap[i]), 1);
    }
  }
  doc.asset.extras = {...doc.asset.extras, metroHighPreset: 'one-percent-v1'};
  return { bytes: encode(doc, chunks), before, after, parts: Object.fromEntries(parts), scale };
}
