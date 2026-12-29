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
  const concealed = express || part.stock === 'L';
  const cab = part.kind === 'cab';
  const has = name => doc.nodes.some(n => n.name === name);
  const near = (a, b, label) => assert(Math.abs(a - b) < 1e-5, path + ' ' + label + ': ' + a + ' vs ' + b);

  function sample(index, frame, component = 0) {
    const a = doc.accessors[index], v = doc.bufferViews[a.bufferView];
    assert.equal(a.componentType, 5126);
    const stride = v.byteStride ?? ({ VEC4: 16, VEC3: 12 }[a.type] ?? 4);
    return file.readFloatLE(end + 8 + (v.byteOffset ?? 0) + (a.byteOffset ?? 0) + stride * frame + component * 4);
  }

  const root = doc.nodes[doc.scenes[doc.scene].nodes[0]];
  assert.equal(root.name, part.id);
  near(root.rotation[0], -Math.SQRT1_2, 'Z-up car root');
  const position = node => doc.accessors[doc.meshes[node.mesh].primitives[0].attributes.POSITION];
  if (part.kind === 'gangway') {
    const bellows = doc.nodes.find(n => n.name?.endsWith('intercar-gangway'));
    const { min, max } = position(bellows);
    assert(min[0] < -.20 && max[0] > .20, path + ' retaining lips');
    assert(max[1] > spec.width / 2 + .015, path + ' clamp must cover livery');
    return 0;
  }
  assert(has('metro-doorway-pockets-grooved'), path);
  assert(has('metro-gangway-threshold'), path);
  assert.equal(has('metro-interior-mounts'), tier === 'high', path);
  assert.equal(has('metro-gangway-display-housing') && has('metro-gangway-display-screen'), tier !== 'low', path);
  assert.equal(has('metro-network-map-frame') && has('metro-network-map-screen'), tier !== 'low', path);
  assert.equal(has('metro-seat-windscreen'), tier !== 'low', path);
  assert.equal(has('metro-pillar-fittings'), tier === 'high', path);
  assert.equal(has('metro-light-housings'), tier === 'high', path);
  assert.equal(has('metro-bogie-hardware'), tier === 'high', path);
  assert.equal(has('metro-d-undertray'), express, path);
  assert.equal(has('metro-d-undertray-fittings'), express && tier === 'high', path);
  if (express) {
    assert(!doc.nodes.some(n => n.name?.startsWith('underframe-')), path + ' concealed equipment');
    const tray = doc.nodes.find(n => n.name === 'metro-d-undertray');
    const { min, max } = position(tray);
    near(min[2], -.38, 'belly pan height');
    assert(min[1] > -spec.width/2 && max[1] < spec.width/2, path + ' casing width');
    const lead = part.slug.endsWith('-cab-lead');
    near(min[0], cab && !lead ? -9.82 : -9.83, 'left pilot');
    near(max[0], lead ? 9.82 : 9.83, 'right pilot');
    const coords = doc.meshes[tray.mesh].primitives[0].attributes.POSITION;
    for (let i = 0; i < doc.accessors[coords].count; i++) {
      const x = sample(coords, i), z = sample(coords, i, 2);
      if (z >= .22) continue;
      for (const centre of [cab && !lead ? -4.5 : -7, lead ? 4.5 : 7]) {
        assert(Math.abs(x - centre) > 1.2, path + ' bogie opening');
      }
    }
  }
  for (const name of ['metro-hvac-screens', 'metro-cabinet-hardware']) {
    const equipment = doc.nodes.filter(n => n.name === name);
    assert.equal(equipment.length, tier === 'high' && !(express && name === 'metro-cabinet-hardware') ? 1 : 0, path + ' ' + name);
    if (!equipment.length) continue;
    const roof = name === 'metro-hvac-screens';
    const surfaces = doc.meshes[equipment[0].mesh].primitives;
    assert(surfaces.some(p => doc.materials[p.material].name === (roof ? 'steel' : 'cabSafetyYellow')), path);
    for (const surface of surfaces) {
      const { min, max } = doc.accessors[surface.attributes.POSITION];
      assert(min[1] > -spec.width/2 && max[1] < spec.width/2, path + ' equipment width');
      if (roof) {
        const minH = part.stock === 'L' ? spec.roofCrown - .18 : spec.roofCrown;
        const maxH = part.stock === 'L'
          ? spec.roofCrown + .42
          : spec.roofCrown + .32;
        assert(min[2] >= minH && max[2] < maxH, path + ' HVAC clearance');
        assert(min[0] < 0 && max[0] > 0, path + ' both roof units');
      } else {
        assert(min[2] > -.34 && max[2] < .44, path + ' cabinet clearance');
        assert(min[1] < 0 && max[1] > 0, path + ' both cabinet rows');
      }
    }
  }
  const metal = doc.materials.find(m => m.name === 'cabinBrushedMetal').pbrMetallicRoughness;
  assert(metal.metallicFactor >= .7 && metal.roughnessFactor < .4, path + ' cabin stainless');
  for (const [material, image] of [
    ['cabinRouteArtwork', 'MetroPassengerRoute'],
    ...(tier !== 'low' ? [
      ['cabinTvArtwork', 'MetroPassengerSafety'],
      ['cabinGangwayArtwork', 'MetroPassengerGangway'],
      ['cabinNetworkMap', 'MetroPassengerNetworkMap'],
    ] : []),
    ['cabinFloor', 'MetroVinyl_cabinFloor'], ['cabinAisle', 'MetroVinyl_cabinAisle'],
    ...(cab ? [['driverCabDisplay', 'cab-displays'], ['cabPrint', 'cab-print']] : []),
  ]) {
    const pbr = doc.materials.find(m => m.name === material)?.pbrMetallicRoughness;
    const texture = doc.textures[pbr?.baseColorTexture?.index];
    assert.equal(doc.images[texture?.source]?.name, image, path + ' ' + material);
  }
  const node = name => doc.nodes.find(n => n.name === name);
  // A backface-culled view from the aisle must see both inner walls.
  const lining = doc.nodes.filter(n => n.name?.startsWith('cabin-wall-lining'));
  assert(lining.length >= 2, path + ' missing side linings');
  for (const panel of lining) {
    const { POSITION, NORMAL } = doc.meshes[panel.mesh].primitives[0].attributes;
    for (let i = 0; i < doc.accessors[POSITION].count; i++) {
      const y = sample(POSITION, i, 1) + (panel.translation?.[1] ?? 0);
      assert(y * sample(NORMAL, i, 1) < 0, path + ' outward-facing ' + panel.name);
    }
  }
  // The underfloor must reach both rolled edges all the way to the end of
  // the straight body. Test the actual panel joins, including the D sill.
  assert(has('metro-underfloor'), path + ' missing underfloor');
  const belly = position(node('metro-underfloor'));
  const sillName = express ? 'd-car-sill' : 'car-side-skin';
  const sills = doc.nodes.filter(n => n.name?.startsWith(sillName) && position(n).max[2] < .571);
  assert.equal(sills.length, 2, path + ' lower edges');
  for (const sill of sills) {
    const box = position(sill);
    for (const end of ['min', 'max'])
      near(box[end][0] + (sill.translation?.[0] ?? 0), belly[end][0], 'underfloor length');
    const side = box.max[1] > 0 ? 'max' : 'min';
    const inside = side === 'max' ? 'min' : 'max';
    near(box[inside][1], belly[side][1], 'underfloor width');
    near(box.min[2], belly.min[2], 'underfloor height');
    if (express) {
      const skin = position(node('d-car-lower-skin'));
      near(Math.abs(box[side][1]), Math.min(Math.abs(skin.min[1]), Math.abs(skin.max[1])), 'D sill joint');
    }
  }
  function triangleIndices(p) {
    const a = doc.accessors[p.indices], view = doc.bufferViews[a.bufferView];
    const bytes = { 5121: 1, 5123: 2, 5125: 4 }[a.componentType];
    assert(bytes, path + ' invalid index format');
    const offset = end + 8 + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return { count: a.count, index: i => file.readUIntLE(offset + i * bytes, bytes) };
  }
  if (express) {
    // No triangle may bridge the open space from the pan to the upper back.
    for (const seat of doc.nodes.filter(n => n.name?.startsWith('d-transverse-seat'))) {
      const p = doc.meshes[seat.mesh].primitives[0];
      const { count, index } = triangleIndices(p);
      const pos = p.attributes.POSITION;
      for (let i = 0; i < count; i += 3) {
        for (let j = 0; j < 3; j++) {
          const u = index(i + j), v = index(i + (j + 1) % 3);
          assert(Math.abs(sample(pos, u, 2) - sample(pos, v, 2)) < .35 ||
                 Math.abs(sample(pos, u) - sample(pos, v)) < .25, path + ' diagonal cap on ' + seat.name);
        }
      }
    }
  }
  if (express && cab) {
    // A continuous annulus pierced by two quarter lights has Euler characteristic -2.
    // The old paint exported thousands of separately displaced triangles.
    const p = doc.meshes[node('d-cab-livery').mesh].primitives[0];
    const { count, index } = triangleIndices(p);
    const edges = new Set();
    for (let i = 0; i < count; i += 3) {
      for (let j = 0; j < 3; j++) {
        const u = index(i + j), v = index(i + (j + 1) % 3);
        edges.add(Math.min(u, v) + ',' + Math.max(u, v));
      }
    }
    assert.equal(doc.accessors[p.attributes.POSITION].count - edges.size + count / 3, -2,
      path + ' torn nose paint or blocked quarter lights');
  }
  assert(has('metro-door-portal') && has('metro-operator-fascia'), path);
  assert.equal(has('metro-door-guides'), !concealed && tier !== 'low', path);
  const guides = has('metro-door-guides') ? doc.meshes[node('metro-door-guides').mesh].primitives : [];
  function verticesAt(primitives, height) {
    const points = [];
    for (const p of primitives) {
      const a = p.attributes.POSITION;
      for (let i = 0; i < doc.accessors[a].count; i++) {
        if (Math.abs(sample(a, i, 2) - height) < .0001)
          points.push([sample(a, i), sample(a, i, 1)]);
      }
    }
    return points;
  }
  const ways = [[.626, verticesAt(guides, .633)], [2.621, verticesAt(guides, 2.612)]];
  assert(!has('cabin-door-jamb-handle'), path + ' obsolete surface-mounted grab');
  // Check the floor-level housing against the narrowest part of the new
  // skirt. The stainless tread itself intentionally projects past the skirt.
  for (const name of ['metro-door-portal', 'metro-pillar-fittings']) {
    if (!has(name)) continue;
    for (const p of doc.meshes[node(name).mesh].primitives) {
      const xyz = p.attributes.POSITION;
      for (let i = 0; i < doc.accessors[xyz].count; i++) {
        if (sample(xyz, i, 2) < .75)
          assert(Math.abs(sample(xyz, i, 1)) < spec.width / 2 - (express ? .13 : .08), path + ' exposed plinth');
      }
    }
  }
  const routes = doc.nodes.filter(n => n.name?.startsWith('cabin-route-display-screen'));
  assert.equal(routes.length, (spec.doorsPerSide - Number(express && cab)) * 2, path + ' route LCD count');
  if (express) {
    assert(has('metro-d-sidewall-finishes'), path + ' Type D sidewall finishes');
    const swMats = doc.meshes[node('metro-d-sidewall-finishes').mesh].primitives
      .map(p => doc.materials[p.material]?.name);
    for (const expected of ['cabinLining', 'rubber', 'dLowerWallGrey', 'cabinBrushedMetal', 'trainDark', 'darkSteel'])
      assert(swMats.includes(expected), path + ' missing D sidewall material ' + expected);
    assert.equal(has('metro-d-sidewall-vents'), tier !== 'low', path + ' D sidewall vent slats tier');
  }
  if (express && cab) {
    const wall = doc.nodes.find(n => n.name === 'd-driver-cab-partition');
    const sign = part.lamp === 'tail' ? -1 : 1;
    const extent = n => [position(n).min, position(n).max].map(p => sign*(p[0]+(n.translation?.[0] ?? 0)));
    near(Math.min(...extent(wall)), 4.10, 'D passenger bulkhead');
    assert(Math.max(...extent(wall)) < 4.35, path + ' crew opening blocked');
    for (const endCap of doc.nodes.filter(n => n.name === 'd-driver-cab-partition' || n.name?.startsWith('driver-cab-crew-door'))) {
      const mats = doc.meshes[endCap.mesh].primitives.map(p => doc.materials[p.material]?.name);
      if (endCap.name === 'd-driver-cab-partition') {
        assert(mats.includes('floor.hardwood') && mats.includes('cabinLining'),
          path + ' D partition needs hardwood passenger face and white cab face');
      } else {
        const cx = (extent(endCap)[0] + extent(endCap)[1]) * 0.5;
        const expected = cx > 4.14 ? 'cabinLining' : 'floor.hardwood';
        assert(mats.every(m => m === expected), path + ` ${expected} finish on ` + endCap.name);
      }
    }
    const rails = doc.nodes.filter(n => n.name?.startsWith('overhead-handrail'));
    assert.equal(rails.length, 2, path);
    for (const rail of rails) {
      // A folded tube can have the right bounds but several overlapping
      // spans. The straight shaft should run uninterrupted to its collar.
      const xyz = doc.meshes[rail.mesh].primitives[0].attributes.POSITION;
      for (let i = 0; i < doc.accessors[xyz].count; i++) {
        const x = sign*(sample(xyz, i, 0)+(rail.translation?.[0] ?? 0));
        assert(x < 3.2 || x >= 4.04, path + ' overlapping rail end ' + rail.name);
      }
      near(Math.max(...extent(rail)), 4.091, 'rail seats in partition socket');
    }
    for (const n of doc.nodes.filter(n => /^(overhead-handrail|cabin-centre-pole|hanging-strap)/.test(n.name)))
      assert(Math.max(...extent(n)) <= 4.10, path + ' passenger hardware inside cab ' + n.name);
  }
  for (const n of routes) {
    const { min, max } = position(n);
    const y = n.translation?.[1] ?? 0;
    assert(Math.max(Math.abs(min[1]+y), Math.abs(max[1]+y)) < spec.width/2-.26, path + ' LCD setback');
  }
  for (const n of doc.nodes.filter(n => n.name?.startsWith('cabin-tv-housing'))) {
    const { min, max } = position(n);
    assert(max[1]-min[1] < (express ? .09 : .025), path + ' deep TV box');
  }
  // Door jamb hazard stripes and emergency intercom/usage stickers must sit flush (<= 1.2 mm)
  // on their host portal wall or red box front rather than floating into the doorway/aisle.
  const jambFace = spec.width / 2 - (express ? .215 : .172);
  for (const n of doc.nodes.filter(n => n.name?.startsWith('cabin-door-jamb-stripe'))) {
    const { min, max } = position(n);
    const ty = n.translation?.[1] ?? 0;
    const absY = Math.abs((min[1] + max[1]) * 0.5 + ty);
    const gap = (jambFace - .063) - absY;
    assert(gap >= .0004 && gap <= .0012, `${path} floating jamb stripe gap=${(gap * 1000).toFixed(2)}mm on ${n.name}`);
  }
  for (const n of doc.nodes.filter(n => n.name?.startsWith('cabin-door-emergency-label'))) {
    const p = doc.meshes[n.mesh].primitives[0];
    const xyz = p.attributes.POSITION;
    const ty = n.translation?.[1] ?? 0;
    const tz = n.translation?.[2] ?? 0;
    let upperCount = 0, lowerCount = 0;
    for (let i = 0; i < doc.accessors[xyz].count; i++) {
      const absY = Math.abs(sample(xyz, i, 1) + ty);
      const z = sample(xyz, i, 2) + tz;
      if (z > 2.16) {
        const gap = (jambFace - .084) - absY;
        assert(gap >= .0004 && gap <= .0012, `${path} floating emergency faceplate gap=${(gap * 1000).toFixed(2)}mm on ${n.name}`);
        upperCount++;
      } else {
        const gap = (jambFace - .062) - absY;
        assert(gap >= .0004 && gap <= .0012, `${path} floating emergency usage sticker gap=${(gap * 1000).toFixed(2)}mm on ${n.name}`);
        lowerCount++;
      }
    }
    assert(upperCount >= 4 && lowerCount >= 4, `${path} emergency label must have flush upper + lower quads on ${n.name}`);
  }
  assert.equal(has('metro-door-indicators'), !express && tier !== 'low', path);
  assert.equal(has('metro-d-door-led'), express, path);
  if (express) {
    const lens = doc.meshes[node('metro-d-door-led').mesh].primitives.find(p => doc.materials[p.material].name === 'cabButtonAmber');
    const { min, max } = doc.accessors[lens.attributes.POSITION];
    near(min[2], 2.6285, 'LED face');
    near(max[2], 2.629, 'LED rim');
  }
  assert.equal(has('metro-d-flank'), cab && express, path);
  assert.equal(has('metro-handle-pivots'), tier === 'high', path);
  assert.equal(doc.nodes.some(n => n.name?.startsWith('hanging-strap')), has('metro-handle-pivots'), path);
  for (const grip of doc.nodes.filter(n => n.name?.startsWith('hanging-strap'))) {
    const z = grip.translation?.[2] ?? 0;
    const { min, max } = position(grip);
    assert(Math.abs(min[2] + z - 2.225) < .002 && max[2] + z >= 2.395, path + ' grip height');
  }
  // Check the actual liner below the pantograph, including the mirrored return cab.
  const liner = node('cabin-ceiling');
  const xyz = doc.meshes[liner.mesh].primitives[0].attributes.POSITION;
  const wellX = (part.lamp === 'tail' ? 1 : -1) * ((spec.length - .25) / 2 - 2);
  const corners = new Set();
  for (let i = 0; i < doc.accessors[xyz].count; ++i) {
    const [x, y, z] = [0, 1, 2].map(k => sample(xyz, i, k) + (liner.translation?.[k] ?? 0));
    if (Math.abs(z - 2.80) < .001 && Math.abs(Math.abs(x - wellX) - 1.12) < .001
        && Math.abs(Math.abs(y) - .55) < .001) corners.add(Math.sign(x - wellX) + ',' + Math.sign(y));
  }
  assert.equal(corners.size, 4, path + ' pantograph cover');
  if (cab && part.stock === 'A') {
    assert(!has('a-cab-bumper-panel-seam'), path + ' unwanted Type A bumper seam line');
    const y = n => (position(n).min[1] + position(n).max[1]) / 2 + (n.translation?.[1] ?? 0);
    assert(Math.abs(y(node('driver-cab-seat')) - y(node('cab-wiper-blade'))) < .10, path + ' sightline');
  }
  if (cab && 'AB'.includes(part.stock)) {
    const pre = part.stock.toLowerCase();
    const recesses = doc.nodes.filter(n => n.name?.startsWith(`${pre}-cab-bumper-grille-recess`));
    const slats = doc.nodes.filter(n => n.name?.startsWith(`${pre}-cab-bumper-grille-slat`));
    assert.equal(slats.length, 0, `${path} legacy bumper grille slats should be replaced by anti-climbers`);
    const ac = node('metro-cab-anti-climbers');
    const acBox = position(ac);
    const acTx = ac.translation?.[0] ?? 0;
    const acMinX = acBox.min[0] + acTx, acMaxX = acBox.max[0] + acTx;
    for (const rec of recesses) {
      const rBox = position(rec);
      const rtx = rec.translation?.[0] ?? 0;
      const rMinX = rBox.min[0] + rtx, rMaxX = rBox.max[0] + rtx;
      if (part.lamp === 'tail') {
        assert(acMinX < rMinX - .02, `${path} anti-climbers should protrude forward of tail pocket`);
      } else {
        assert(acMaxX > rMaxX + .02, `${path} anti-climbers should protrude forward of lead pocket`);
      }
    }
  }
  if (cab && 'ABCL'.includes(part.stock)) {
    assert(has('metro-coupler-head'), `${path} missing sculpted Scharfenberg coupler head`);
  }
  if (cab && part.stock === 'A') {
    // Eight-car A at the Tianhe screen ends. Even the rear grab-iron
    // mounting plates have to sit outside the 173-cell screen line.
    const mounts = doc.meshes[node('metro-crew-door-recessed-surround').mesh].primitives;
    const inner = Math.min(...mounts.map(p => {
      const box = doc.accessors[p.attributes.POSITION];
      return Math.min(Math.abs(box.min[0]), Math.abs(box.max[0]));
    }));
    assert((3.5 * spec.length + inner) * .98 > 173 / 2, path + ' crew door clearance');
  }
  // The underframe cap used to share the bulkhead plane and flicker at eye level.
  // Measure both ends of middle cars and only the gangway end of driving cars,
  // and verify no duplicate coplanar cab underframe beam overlaps the main beam.
  const underBeams = doc.nodes.filter(n => {
    if (!n.name?.startsWith('Mesh_') || n.mesh == null) return false;
    const { min, max } = position(n);
    const minZ = min[2] + (n.translation?.[2] ?? 0);
    return Math.abs(max[1] - min[1] - 1.25) < .01 && Math.abs(max[2] - min[2] - .22) < .01
      && Math.abs(minZ - .28) < .01;
  });
  assert.equal(underBeams.length, 1, `${path} duplicate coplanar underframe center beams (${underBeams.length})`);
  const beam = underBeams[0];
  assert(beam, path + ' underframe');
  const walls = doc.nodes.filter(n => n.name?.startsWith('car-end-bulkhead'));
  assert.equal(walls.length, cab ? 1 : 2, path);
  for (const wall of walls) {
    const side = Math.sign(wall.translation[0]);
    const extent = node => (node.translation?.[0] ?? 0) + position(node)[side > 0 ? 'max' : 'min'][0];
    near(side * (extent(wall) - extent(beam)), .03, 'underframe setback');
  }
  assert.equal(has('metro-driver-cab-console-hero'), cab, path);
  assert.equal(has('metro-driver-cab-micro-controls'), cab && tier === 'high', path);
  assert.equal(has('metro-cab-rear-panels'), cab, path + ' rear bulkhead cabinets & panel doors');
  assert.equal(has('metro-cab-rear-panel-details'), cab && tier !== 'low', path + ' rear bulkhead breaker/gauge details');
  if (cab) {
    const cabLining = node('driver-cab-lining');
    assert(cabLining, path + ' missing driver-cab-lining');
    const cabLiningMats = doc.meshes[cabLining.mesh].primitives.map(p => doc.materials[p.material]?.name);
    assert(cabLiningMats.every(m => m === 'cabinLining'), path + ' driver-cab-lining must use cabinLining, not exterior trainBody');
    const rearMats = doc.meshes[node('metro-cab-rear-panels').mesh].primitives.map(p => doc.materials[p.material]?.name);
    assert(rearMats.includes('cabPanelGlass') && rearMats.includes('cabConsoleWhite'), path + ' rear bulkhead panels must include glazed glass cover & panel doors');
  }
  for (const hName of ['cabin-tv-housing', 'cabin-route-display-housing', 'metro-gangway-display-housing']) {
    for (const hNode of doc.nodes.filter(n => n.name?.startsWith(hName))) {
      const hMats = doc.meshes[hNode.mesh].primitives.map(p => doc.materials[p.material]?.name);
      assert(!hMats.includes('trainBody'), path + ' interior housing must not use exterior trainBody: ' + hNode.name);
    }
  }
  const lead = part.slug.endsWith('-cab-lead');
  assert.equal(has('metro-cab-instruments'), cab, path);
  if (cab) {
    const sign = lead ? 1 : -1;
    const instruments = doc.meshes[node('metro-cab-instruments').mesh].primitives;
    const surface = name => instruments.find(p => doc.materials[p.material].name === name);
    const screens = surface('driverCabDisplay');
    assert.equal(doc.accessors[screens.indices].count, 12, path + ' twin displays');
    assert(screens.attributes.TEXCOORD_0 != null && surface('cabPrint').attributes.TEXCOORD_0 != null, path);
    for (let i = 0; i < doc.accessors[screens.attributes.NORMAL].count; ++i) {
      assert(sign * sample(screens.attributes.NORMAL, i) < -.8, path + ' display faces driver');
    }
    if (part.stock === 'A') {
      const bounds = name => doc.accessors[surface(name).attributes.POSITION];
      const side = name => [bounds(name).min[1], bounds(name).max[1]].map(y => y * sign);
      assert(Math.max(...side('driverCabDisplay')) < -.31, path + ' right-hand desk');
      assert(Math.max(...side('cabConsoleSlate')) > 1.2, path + ' left equipment cabinet');
      const ladder = side('cabinLining');
      near(Math.min(...ladder), -.27, 'left edge of ladder cover');
      near(Math.max(...ladder), .27, 'right edge of ladder cover');
    }
  }
  assert(!has('metro-crew-door-recessed-panel'), path);
  for (const side of ['plus', 'minus']) {
    const name = 'metro-crew-door-' + side;
    assert.equal(has(name), cab && !express, path);
    if (has(name)) assert(side === 'plus' ? position(node(name)).min[1] > 0 : position(node(name)).max[1] < 0, path);
  }
  if (cab && part.stock === 'L') {
    for (const suffix of ['plus', 'minus', 'recessed-surround']) {
      const parts = doc.meshes[node('metro-crew-door-' + suffix).mesh].primitives;
      for (const p of parts) {
        const { min, max } = doc.accessors[p.attributes.POSITION];
        assert(min[2] >= .7579 && max[2] <= 2.5621, path + ' projecting crew step or header');
        assert(Math.max(-min[1], max[1]) <= spec.width/2 + .0001, path + ' projecting crew fitting');
      }
      if (suffix === 'recessed-surround') {
        assert(parts.some(p => doc.materials[p.material].name === 'cabinLining'), path + ' missing hinge post');
      } else {
        const skin = parts.find(p => doc.materials[p.material].name === 'trainBody');
        const { min, max } = doc.accessors[skin.attributes.POSITION];
        assert(Math.max(-min[1], max[1]) >= spec.width/2 - .0021, path + ' recessed crew door');
      }
    }
  }
  assert(!has('metro-cab-drop-light'), path);
  assert.equal(has('metro-end-bench-window'), cab && 'AB'.includes(part.stock), path);
  assert.deepEqual(doc.animations.map(a => a.name).sort(), ['OpenMinus', 'OpenPlus']);

  if (express) {
    // Only the sliding pairs carry shoes in the recessed header and sill.
    for (const door of doc.nodes.filter(n => /Door\d+$/.test(n.name ?? ''))) {
      const parts = doc.meshes[door.mesh].primitives;
      const skin = parts.find(p => doc.materials[p.material].name === 'trainBody');
      for (const p of parts) {
        const { min, max } = doc.accessors[p.attributes.POSITION];
        const hanger = ['doorSatin','cabinBrushedMetal'].includes(doc.materials[p.material].name)
          && !door.extras?.metro_crew_only;
        if (!hanger) assert(min[2] >= .6367 && max[2] <= 2.5913, path + ' exposed guide on ' + door.name);
        assert(Math.max(Math.abs(min[1]),Math.abs(max[1])) <= spec.width/2 + .0001, path + ' proud fitting');
      }
      const crew = !door.children?.some(i => doc.nodes[i].name === 'cabin-door-leaf-warnings');
      if (crew) near(Math.abs(door.translation[0]), 5.95, 'forward crew entry');
      const section = crew ? [[.75,1.574],[1.05,1.617],[1.85,1.648],[2.51,1.619]]
                           : [[.75,1.58],[1.05,1.6194],[1.85,1.65],[2.51,1.6216]];
      for (const [height, wall] of section) {
        const face = Math.max(...verticesAt([skin],height).map(([,y])=>Math.abs(y)));
        assert(Math.abs(face-wall)<.002, path + ' recessed skin ' + door.name + ' at ' + height);
      }
    }
  }
  const seen = new Set();
  for (const clip of doc.animations) {
    const side = clip.name === 'OpenPlus' ? 1 : -1;
    // Type D cab-end single doors are crew-only and decoupled from passenger OpenPlus/OpenMinus clips.
    const runners = new Map(), leaves = [];
    for (const c of clip.channels) {
      const name = doc.nodes[c.target.node].name;
      if (name.startsWith('metro-runner-')) runners.set(name.slice(-2), c);
      else leaves.push(c);
    }
    assert.equal(leaves.length, (spec.doorsPerSide - Number(express && cab)) * 2, path);
    assert.equal(runners.size, concealed ? leaves.length : 0, path);
    for (const { target, sampler } of leaves) {
      const door = doc.nodes[target.node], children = door.children.map(i => doc.nodes[i]);
      assert.equal(target.path, 'translation');
      assert.match(door.name, /Door\d+$/);
      assert(!seen.has(door.name), path);
      seen.add(door.name);
      assert(children.some(n => n.name === 'cabin-door-leaf-warnings'), path);
      const warnChild = children.find(n => n.name === 'cabin-door-leaf-warnings');
      if (warnChild) {
        const wBox = position(warnChild);
        const wAbsY = Math.abs((wBox.min[1] + wBox.max[1]) * 0.5 + (warnChild.translation?.[1] ?? 0) + door.translation[1]);
        const doorSkinAbsY = spec.width / 2 - .048 - (express ? .006 : 0);
        const gap = doorSkinAbsY - wAbsY;
        assert(gap >= .0004 && gap <= .0012, `${path} floating door leaf sticker gap=${(gap * 1000).toFixed(2)}mm on ${door.name}`);
      }
      const { input, output } = clip.samplers[sampler];
      const last = doc.accessors[input].count - 1;
      const [x, y, z] = door.translation;
      const dx = sample(output, last) - x;
      const dy = side * (express ? .077 : .06);
      if (concealed) {
        const runner = runners.get(door.name.slice(-2));
        const box = doc.nodes[runner.target.node];
        assert.equal(runner.target.path, 'rotation', path + ' fixed jamb pivot');
        const track = clip.samplers[runner.sampler];
        const sign = Math.sign(dx);
        const [pin, pinY, pinZ] = box.translation;
        const jamb = x + sign * spec.doorWidth / (express ? 2 : 4);
        near(pin, jamb + sign * .081, 'hinge pin');
        near(pinZ, .716, 'roller height');
        const groove = doc.meshes[door.mesh].primitives.find(p => doc.materials[p.material].name === 'trainDark');
        const rail = verticesAt([groove], .7115-z).concat(verticesAt([groove], .7205-z));
        assert(rail.length, path + ' missing door track');
        const xs = rail.map(([u]) => x+u);
        const start = Math.asin(Math.sin(86*Math.PI/180) - Math.abs(dy)/.190);
        for (let i = 0; i < doc.accessors[track.input].count; i++) {
          const t = sample(track.input, i);
          const slide = Math.max(0, (t - .18) / .82);
          const plug = Math.min(1, t / .18);
          const turn = 2*Math.atan2(sample(track.output,i,2),sample(track.output,i,3));
          const angle = start - side*sign*turn;
          const rollerX = pin - sign*.190*Math.cos(angle);
          const rollerY = side*pinY + .190*Math.sin(angle);
          near(.190*(Math.sin(angle)-Math.sin(start)), plug*Math.abs(dy), 'rotating box stroke');
          if (t >= .18) near(angle, 86*Math.PI/180, 'fixed angle during slide');
          assert(rollerX >= Math.min(...xs)+dx*slide+.010 && rollerX <= Math.max(...xs)+dx*slide-.010,
            path + ' roller beyond groove ' + door.name);
          const face = Math.min(...rail.map(([,v]) => side*(v+y))) + plug*Math.abs(dy);
          assert(Math.abs(rollerY + .010 - face) < .0035, path + ' roller detached from groove ' + door.name);
        }
      }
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
      const seal = bounds[materials.findIndex(m => m.name === 'rubber')];
      const single = express && seal.max[0] - seal.min[0] > .75;
      assert(!single, path + ' crew-only single door must not animate in ' + clip.name + ': ' + door.name);
      if (!single) {
        // Only rubber may reach the meeting plane. A coincident folded
        // metal return produces a flickering vertical line when open.
        const skin = bounds[materials.findIndex(m => m.name === 'trainBody')];
        const recess = dx > 0 ? skin.min[0]-min(0) : max(0)-skin.max[0];
        assert(recess > .005, path + ' exposed meeting stile ' + door.name);
      }
      if (express) assert(materials.some(m => m.name === 'lineLivery'), path + ' moving stripe');
      const width = single ? spec.singleEndDoorWidth : spec.doorWidth / 2;
      near(Math.abs(dx), width + (express ? (single ? .03 : .02) : 0), 'travel');
      // Collapsing a beveled edge can shift its tangent by a fraction of a mm.
      const sealedWidth = width - (single ? .012 : .006);
      // The leaf skin ends at .637/2.591. Only the attached journals should
      // extend into the guide slots, without reaching the channel beds.
      if (concealed) {
        assert(Math.max(Math.abs(min(1)+y),Math.abs(max(1)+y)) <= spec.width/2+.0001,
          path + ' projecting passenger door ' + door.name);
        const skin = bounds[materials.findIndex(m => m.name === 'trainBody')];
        near(Math.max(Math.abs(skin.min[1]+y),Math.abs(skin.max[1]+y)),spec.width/2-.0015,'flush bodyside');
        const pocket = doc.meshes[node('metro-doorway-pockets-grooved').mesh].primitives;
        const seam = x + (dx > 0 ? min(0) : max(0));
        for (const [floor,roof] of [[.622,.634],[2.594,2.611]]) {
          const shoe = verticesAt(primitives, floor+.0003-z);
          assert(shoe.length && verticesAt(primitives,roof-.0003-z).length, path + ' missing slide shoe');
          // The shallow end stop is 6 mm behind the wall. Check the
          // inboard and outboard corners at every sampled animation pose.
          const ends = verticesAt(pocket,floor).filter(([u,v]) =>
            side*v>0 && Math.abs(u-seam-dx-Math.sign(dx)*.11)<.0001);
          assert(ends.length, path + ' missing stop at ' + (seam+dx));
          const wall = Math.max(...ends.map(([,v])=>side*v)) + .006;
          for (let i=0;i<=last;i++) for (const [u,v] of shoe) {
            const depth = wall - side*(sample(output,i,1)+v);
            const distance = Math.abs(sample(output,i)+u-seam);
            assert(distance < Math.abs(dx)+.106, path+' shoe past stop');
            assert(depth >= .0179 && depth <= (distance > width ? .037 : Math.abs(dy)+.034),
              path+' shoe outside channel '+door.name+' at '+i);
          }
        }
      } else assert(Math.abs(min(2)+z-.626) < .002 && Math.abs(max(2)+z-2.621) < .002,
        path + ' missing guide journal on ' + door.name);
      // Register both journal centres to the cross-slots, then check that
      // the outer guide lip spans the full slide after the plug stroke.
      if (!concealed && tier === 'high') for (const [height, rail] of ways) {
        const ring = verticesAt(primitives, height-z);
        const center = axis => {
          const values = ring.map(v => v[axis]);
          return (Math.min(...values) + Math.max(...values))/2;
        };
        const px = x+center(0), py = y+center(1);
        for (const edge of [-.010, .010]) {
          assert(rail.some(([u,v]) => Math.abs(u-px-edge) < .0001 && Math.abs(v-py+side*.011) < .0001),
            path + ' plug slot ' + door.name);
        }
        const lip = rail.filter(([,v]) => Math.abs(v-py-dy-side*.009) < .0001);
        for (const direction of [-1,1])
          assert(lip.some(([u]) => direction*(u-px-dx) > .006), path + ' short guide ' + door.name);
      }
      const span = concealed ? seal.max[0]-seal.min[0] : max(0)-min(0);
      assert(Math.abs(span - sealedWidth) < .0005, path + ' sealed width');
      assert(Math.max(Math.abs(min(1) + y + dy), Math.abs(max(1) + y + dy)) < spec.width / 2 + .08, path);
    }
  }
  if (express && cab) {
    const crewLeaves = doc.nodes.filter(n => /Door\d+$/.test(n.name ?? '') && !seen.has(n.name));
    assert.equal(crewLeaves.length, 2, path + ' two static crew doors decoupled from passenger animation');
    for (const door of crewLeaves) {
      const children = (door.children ?? []).map(i => doc.nodes[i]);
      const marker = children.find(n => n.name === 'd-door-motion');
      assert(marker && Math.abs(Math.abs(marker.translation[0]) - (spec.singleEndDoorWidth + .03)) < .001,
        path + ' crew door retains d-door-motion marker');
    }
  }
  return seen.size;
}

const cars = getAllTrainParts().filter(p => ['cab', 'mid'].includes(p.kind));
for (const tier of ['high', 'balanced', 'low']) {
  for (const joint of getAllTrainParts().filter(p => p.kind === 'gangway')) checkCar(joint, tier);
  const count = cars.reduce((sum, part) => sum + checkCar(part, tier), 0);
  console.log(tier, cars.length, 'car bodies,', count, 'animated leaves checked');
}
