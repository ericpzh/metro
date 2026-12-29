import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { parseAnimeMeshBinary } from '../model/src/anime-people/loader.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url));
const source = 'model/public/anime-people/';
const manifest = JSON.parse(read(source + 'manifest.json'));

function countFaces(indices, samePosition, sameInputs) {
  let coincident = 0, collapsed = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i+1], c = indices[i+2];
    if (!samePosition(a,b) && !samePosition(b,c) && !samePosition(c,a)) continue;
    coincident++;
    if (sameInputs(a,b) || sameInputs(b,c) || sameInputs(c,a)) collapsed++;
  }
  return { triangles: indices.length / 3, coincident, collapsed };
}

function duplicateFaces(mesh, equal) {
  const pos = mesh.attributes.position;
  assert(Number.isSafeInteger(pos.count ** 3));
  const ids = new Map();
  const vertices = Array.from({ length: pos.count }, (_, i) => {
    const key = [pos.getX(i), pos.getY(i), pos.getZ(i)].join(',');
    if (!ids.has(key)) ids.set(key, i);
    return ids.get(key);
  });
  const faces = new Map();
  const idx = mesh.index.array;
  let overlaps = 0, identical = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = vertices[idx[i]], b = vertices[idx[i+1]], c = vertices[idx[i+2]];
    const lo = Math.min(a,b,c), hi = Math.max(a,b,c);
    const key = (lo * pos.count + a+b+c-lo-hi) * pos.count + hi;
    const prev = faces.get(key);
    if (prev === undefined) {
      faces.set(key,i);
      continue;
    }
    overlaps++;
    // Keep opposite winding separate even on a double-sided material.
    const earlier = Array.isArray(prev) ? prev : [prev];
    faces.set(key, [...earlier, i]);
    for (let r = 0; r < 3; r++) {
      if (earlier.some(start => [0,1,2].every(k => equal(idx[i+k],idx[start+(k+r)%3])))) {
        identical++;
        break;
      }
    }
  }
  return { overlaps, identical };
}

function auditSource(entries) {
  const totals = { parts: entries.length, triangles: 0, coincident: 0, collapsed: 0, overlaps: 0, identical: 0 };
  for (const entry of entries) {
    const buf = read(source + (entry.mesh ?? entry));
    const mesh = parseAnimeMeshBinary(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
    const inputs = [...Object.values(mesh.attributes), ...Object.values(mesh.morphAttributes).flat()];
    // Include normals and taper for the extruded ink hull and every drape stop.
    const equal = (attr,a,b) => {
      const n = attr.itemSize;
      for (let j = 0; j < n; j++) {
        if (!Object.is(attr.array[n*a+j], attr.array[n*b+j])) return false;
      }
      return true;
    };
    const counts = countFaces(mesh.index.array,
      (a,b) => equal(mesh.attributes.position,a,b),
      (a,b) => inputs.every(attr => equal(attr,a,b)));
    Object.assign(counts, duplicateFaces(mesh, (a,b) => inputs.every(attr => equal(attr,a,b))));
    for (const key in counts) totals[key] += counts[key];
    mesh.dispose();
  }
  return totals;
}

console.log('ANPM source (before runtime contact adjustments)');
console.table(Object.fromEntries(['outfitMeshes','hairs','bagMeshes','staffMeshes'].map(k => [k,auditSource(manifest[k])])));

function auditPack(tier,file,names) {
  const data = inflateSync(read('game/public/anime-crowd/meshes-' + tier + '-' + file + '.bin'));
  let offset = 0;
  const uint = () => { offset += 4; return data.readUInt32LE(offset - 4); };
  assert.equal(uint(),0x474d4e41);
  assert.equal(uint(),1);
  assert.equal(uint(),names.length);
  const rows = {};
  for (const name of names) {
    const parts = uint(), vertices = uint(), corners = uint(), length = uint();
    const starts = Array.from({length:parts}, uint);
    const sizes = Array.from({length:parts}, uint);
    assert.equal(Math.max(...sizes)*3,corners);
    assert.equal(sizes.reduce((a,b)=>a+b)*3,length);
    const values = new Int16Array(data.buffer,data.byteOffset+offset,vertices*16);
    offset += vertices*32;
    const indices = new Uint16Array(data.buffer,data.byteOffset+offset,length);
    offset += length*2;
    let cursor = 0, coincident = 0, collapsed = 0;
    for (const [p,size] of sizes.entries()) {
      const base = starts[p]*16;
      const limit = (starts[p+1] ?? vertices) - starts[p];
      for (let i = cursor; i < cursor + size*3; i++) assert(indices[i] < limit);
      const position = (a,b) => {
        a = base + a*16;
        b = base + b*16;
        return values[a] === values[b] && values[a+1] === values[b+1] && values[a+2] === values[b+2];
      };
      // Web forward pass only. Drape XYZ, all bone/weight lanes and prop mode
      // affect position. Pigment UV and shading normals do not.
      const same = (a,b) => position(a,b) && [3,7,10,11,12,13,14,15].every(
        j => values[base+a*16+j] === values[base+b*16+j]);
      const counts = countFaces(indices.subarray(cursor,cursor+size*3), position, same);
      coincident += counts.coincident;
      collapsed += counts.collapsed;
      sizes[p] -= counts.collapsed;
      cursor += size*3;
    }
    // One instance of each variant, grouped into four equal-population draws.
    const submitted = parts*corners/3;
    sizes.sort((a,b)=>a-b);
    let grouped = 0;
    for (let i = 0; i < parts; i++) {
      const end = Math.ceil((Math.floor(i*4/parts)+1)*parts/4);
      grouped += sizes[end-1];
    }
    rows[tier+' '+name] = {parts, triangles:length/3, coincident, collapsed, submitted, grouped,
      savedPct: ((1-grouped/submitted)*100).toFixed(1)};
  }
  assert.equal(offset,data.length);
  return rows;
}
console.log('Web packs, one instance per part, single pass');
console.table(Object.assign({}, ...['high','balanced','low'].flatMap(tier => [
  auditPack(tier,'crowd',['outfits']), auditPack(tier,'hairs',['hair','bags']), auditPack(tier,'staff',['staff'])
])));
