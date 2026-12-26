// Run after "npm run blender:trains:export -- --formations".
// Inspect the exported clips and mesh bounds, including Blender's sampled
// keyframes and the child nodes that Unity's TrainDoorRig resolves by name.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getAllTrainParts, STOCK_SPECS, STAGING_ROOT } from './catalog.mjs';

function checkCar(part, tier) {
  const path = join(STAGING_ROOT, tier, part.file);
  const file = readFileSync(path);
  const end = 20 + file.readUInt32LE(12);
  const doc = JSON.parse(file.subarray(20, end));
  const spec = STOCK_SPECS[part.stock];
  const express = part.stock === 'D';
  const cab = part.kind === 'cab';
  const has = name => doc.nodes.some(n => n.name === name);
  const near = (a, b, label) => assert(Math.abs(a - b) < 1e-5, path + ' ' + label + ': ' + a + ' vs ' + b);

  function sample(index, frame, component = 0) {
    const a = doc.accessors[index], v = doc.bufferViews[a.bufferView];
    assert.equal(a.componentType, 5126);
    const stride = v.byteStride ?? (a.type === 'VEC3' ? 12 : 4);
    return file.readFloatLE(end + 8 + (v.byteOffset ?? 0) + (a.byteOffset ?? 0) + stride * frame + component * 4);
  }

  const root = doc.nodes[doc.scenes[doc.scene].nodes[0]];
  assert.equal(root.name, part.id);
  near(root.rotation[0], -Math.SQRT1_2, 'Z-up car root');
  assert(has('metro-doorway-pockets-grooved'), path);
  assert.equal(has('metro-driver-cab-console-hero'), cab, path);
  assert.equal(has('metro-driver-cab-micro-controls'), cab && tier === 'high', path);
  assert.equal(has('metro-crew-door-recessed-panel'), cab && 'ABL'.includes(part.stock), path);
  assert.equal(has('metro-cab-drop-light'), cab && part.stock === 'C', path);
  assert.equal(has('metro-end-bench-window'), cab && 'AB'.includes(part.stock), path);
  assert.deepEqual(doc.animations.map(a => a.name).sort(), ['OpenMinus', 'OpenPlus']);

  const seen = new Set();
  for (const clip of doc.animations) {
    const side = clip.name === 'OpenPlus' ? 1 : -1;
    assert.equal(clip.channels.length, spec.doorsPerSide * 2 - Number(express && cab), path);
    for (const { target, sampler } of clip.channels) {
      const door = doc.nodes[target.node], children = door.children.map(i => doc.nodes[i]);
      assert.equal(target.path, 'translation');
      assert.match(door.name, /Door\d+$/);
      assert(!seen.has(door.name), path);
      seen.add(door.name);
      assert(children.some(n => n.name === 'cabin-door-leaf-warnings'), path);
      const { input, output } = clip.samplers[sampler];
      const last = doc.accessors[input].count - 1;
      const [x, y, z] = door.translation;
      const dx = sample(output, last) - x;
      const dy = side * (express ? .09 : .06);
      near(y, express ? 0 : side * (spec.width / 2 - .025), 'closed pivot');
      near(sample(input, 0), 0, 'start');
      near(sample(input, last), 1, 'duration');
      if (express) {
        const marker = children.find(n => n.name === 'd-door-motion');
        near(marker.translation[0], dx, 'D slide');
        near(marker.translation[1], dy, 'D plug');
      }
      for (let i = 0; i <= last; i++) {
        const t = sample(input, i);
        near(sample(output, i), x + dx * Math.max(0, (t - .18) / .82), 'slide');
        near(sample(output, i, 1), y + dy * Math.min(1, t / .18), 'plug');
        near(sample(output, i, 2), z, 'height');
      }
      const primitives = doc.meshes[door.mesh].primitives;
      const materials = primitives.map(p => doc.materials[p.material]);
      assert(materials.some(m => m.name === 'glass' && m.alphaMode === 'BLEND'), path);
      const bounds = primitives.map(p => doc.accessors[p.attributes.POSITION]);
      const min = axis => Math.min(...bounds.map(b => b.min[axis]));
      const max = axis => Math.max(...bounds.map(b => b.max[axis]));
      const single = express && max(0) - min(0) > .75;
      const width = single ? spec.singleEndDoorWidth : spec.doorWidth / 2;
      near(Math.abs(dx), width + (express ? (single ? .03 : .02) : 0), 'travel');
      // Collapsing a beveled edge can shift its tangent by a fraction of a mm.
      const sealedWidth = width - (single ? .012 : .006);
      assert(Math.abs(max(0) - min(0) - sealedWidth) < .0005, path + ' sealed width');
      assert(Math.max(Math.abs(min(1) + y + dy), Math.abs(max(1) + y + dy)) < spec.width / 2 + .08, path);
    }
  }
  return seen.size;
}

const cars = getAllTrainParts().filter(p => ['cab', 'mid'].includes(p.kind));
for (const tier of ['high', 'balanced', 'low']) {
  const count = cars.reduce((sum, part) => sum + checkCar(part, tier), 0);
  console.log(tier, cars.length, 'car bodies,', count, 'animated leaves checked');
}
