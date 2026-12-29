import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  applyUnderSeatOcclusion,
  classifyTrainMeshShadow,
  computeInteriorLightPositions,
  computeKeyLightDirection,
  computeShadowFrustum,
  extractCeilingLightStrips,
  findUnderSeatMeshes,
  LIGHTING_PRESET_IDS,
  LIGHTING_PRESETS,
  resolveLightingPreset,
} from '../src/trains/lighting.js';
import { buildStudioPsd } from '../src/trains/psd.js';
import { STOCK } from '../../game/src/sim/stock.ts';

const stubCanvas = () => ({
  width: 256,
  height: 256,
  getContext: () => new Proxy({}, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'measureText') return text => ({ width: String(text ?? '').length * 8 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      return () => undefined;
    },
  }),
});

if (typeof globalThis.document === 'undefined') {
  globalThis.document = { createElement: () => stubCanvas() };
}

test('lighting presets cover all 4 studio moods with coherent interior & lamp progression', () => {
  assert.deepEqual(LIGHTING_PRESET_IDS, ['studio', 'daylight', 'station', 'night']);
  for (const id of LIGHTING_PRESET_IDS) {
    const p = LIGHTING_PRESETS[id];
    assert.ok(p, `preset ${id} exists`);
    assert.equal(resolveLightingPreset(id).id, id);
    assert.ok(p.key.intensity > 0);
    assert.ok(p.interior.spotIntensity > 0);
    assert.ok(p.exposure > 0.5 && p.exposure < 2);
  }
  assert.equal(resolveLightingPreset('unknown').id, 'studio');
  assert.ok(LIGHTING_PRESETS.station.interior.spotIntensity > LIGHTING_PRESETS.studio.interior.spotIntensity);
  assert.ok(LIGHTING_PRESETS.night.interior.spotIntensity > LIGHTING_PRESETS.station.interior.spotIntensity);
  assert.ok(LIGHTING_PRESETS.night.lamps.beamOpacity > 0);
  assert.equal(LIGHTING_PRESETS.studio.lamps.beamOpacity, 0);
});

test('classifyTrainMeshShadow filters glazing, screens, lamps, ceiling light housings, and decals cleanly', () => {
  const mk = (name, matProps) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial(matProps),
    );
    m.name = name;
    return m;
  };

  assert.deepEqual(classifyTrainMeshShadow(mk('cab-shell', { name: 'trainBody' })), { castShadow: true, receiveShadow: true });
  assert.deepEqual(classifyTrainMeshShadow(mk('window-glass', { name: 'trainGlass', transparent: true, opacity: 0.35 })), { castShadow: false, receiveShadow: false });
  assert.deepEqual(classifyTrainMeshShadow(mk('cabin-route-display', { name: 'cabinRouteArtwork' })), { castShadow: false, receiveShadow: false });
  assert.deepEqual(classifyTrainMeshShadow(mk('headlight-lens', { name: 'headlight' })), { castShadow: false, receiveShadow: false });
  assert.deepEqual(classifyTrainMeshShadow(mk('gz-cab-mark', { name: 'trainMark', transparent: true })), { castShadow: false, receiveShadow: false });
  assert.deepEqual(classifyTrainMeshShadow(mk('cabin-light-01', { name: 'cabinLight' })), { castShadow: false, receiveShadow: false });
  assert.deepEqual(classifyTrainMeshShadow(mk('metro-light-housings', { name: 'cabinLining' })), { castShadow: false, receiveShadow: true });

  // Multi-material unified door leaf (opaque body + glass) still casts & receives via opaque slots
  const door = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 0.08), [
    new THREE.MeshStandardMaterial({ name: 'trainBody' }),
    new THREE.MeshStandardMaterial({ name: 'trainGlass', transparent: true, opacity: 0.3 }),
  ]);
  door.name = 'TrainACabLeadDoor01';
  assert.deepEqual(classifyTrainMeshShadow(door), { castShadow: true, receiveShadow: true });
});

test('computeShadowFrustum fits consist vs small parts and tracks Station Run X offset cleanly', () => {
  const dir = computeKeyLightDirection(42, 46);
  assert.ok(Math.abs(dir.length() - 1) < 1e-6);
  assert.ok(dir.y > 0.5 && dir.x > 0 && dir.z < 0);

  const consistBox = new THREE.Box3(new THREE.Vector3(-33, -0.7, -1.5), new THREE.Vector3(33, 3.6, 1.5));
  const f0 = computeShadowFrustum(consistBox, dir, { trainOffsetX: 0, mapSize: 4096 });
  const fMoved = computeShadowFrustum(consistBox, dir, { trainOffsetX: -145, mapSize: 4096 });

  assert.ok(f0.near > 0 && f0.far > f0.near);
  assert.ok(f0.right - f0.left > 45 && f0.right - f0.left < 90);
  assert.ok(f0.normalBias >= 0.004 && f0.normalBias <= 0.028);

  assert.ok(Math.abs((fMoved.right - fMoved.left) - (f0.right - f0.left)) < 1e-4);
  assert.ok(Math.abs((fMoved.target.x - f0.target.x) - (-145)) < f0.texelSize * 2);
  assert.ok(Math.abs((fMoved.position.x - f0.position.x) - (-145)) < f0.texelSize * 2);

  const pantoBox = new THREE.Box3(new THREE.Vector3(-1.2, 2.8, -0.9), new THREE.Vector3(1.2, 3.6, 0.9));
  const fSmall = computeShadowFrustum(pantoBox, dir, { trainOffsetX: 0, mapSize: 4096, includePlatform: false });
  assert.ok((fSmall.right - fSmall.left) < 12);
  assert.ok(fSmall.texelSize < f0.texelSize * 0.25);
});

test('in-car ceiling fixtures are fixed per car (camera-independent) and stay clear of center poles', () => {
  const consistBox = new THREE.Box3(new THREE.Vector3(-33, -0.7, -1.5), new THREE.Vector3(33, 3.6, 1.5));
  const fixtures = computeInteriorLightPositions(consistBox, STOCK.A);
  // 3-car consist: 1 shadow-casting spot per car + 2 cab spots = 5 fixed spot fixtures (paired with RectAreaLight strips)
  assert.equal(fixtures.length, 5);
  const shadowSpots = fixtures.filter(f => f.castShadow);
  assert.equal(shadowSpots.length, 3);
  assert.deepEqual(shadowSpots.map(f => f.carIndex), [0, 1, 2]);
  assert.equal(fixtures.filter(f => f.role === 'cab').length, 2);
  const saloons = fixtures.filter(f => f.role !== 'cab');
  assert.ok(saloons.every(f => Math.abs(f.z) >= 0.25));

  // Single car gets 3 fixed shadow-casting ceiling spots spanning the car
  const singleCar = new THREE.Box3(new THREE.Vector3(-11, -0.7, -1.5), new THREE.Vector3(11, 3.2, 1.5));
  const singleFixtures = computeInteriorLightPositions(singleCar, STOCK.A);
  assert.equal(singleFixtures.length, 3);
  assert.ok(singleFixtures.every(f => f.castShadow));

  // 6-car consist: 6 saloon spots centered in every car (3 shadow-casting + 3 saloon fills) + 2 cab spots = 8
  const consist6Box = new THREE.Box3(new THREE.Vector3(-66, -0.7, -1.5), new THREE.Vector3(66, 3.6, 1.5));
  const fixtures6 = computeInteriorLightPositions(consist6Box, STOCK.A);
  assert.equal(fixtures6.length, 8);
  const saloons6 = fixtures6.filter(f => f.role === 'saloon');
  assert.equal(saloons6.length, 6);
  assert.deepEqual(saloons6.map(f => f.carIndex), [0, 1, 2, 3, 4, 5]);
  assert.equal(saloons6.filter(f => f.castShadow).length, 3);
  assert.ok(saloons6.every(f => Math.abs(f.z) >= 0.25));
  const expectedCenters6 = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].map(k => k * STOCK.A.length);
  saloons6.forEach((f, i) => {
    assert.ok(Math.abs(f.x - expectedCenters6[i]) < 2.0, `car ${i} light ${f.x} near center ${expectedCenters6[i]}`);
  });
  assert.equal(fixtures6.filter(f => f.role === 'cab').length, 2);

  // 6-car shadow frustum covers full 132 m consist and tracks Station Run X offset cleanly
  const dir6 = computeKeyLightDirection(42, 46);
  const f6 = computeShadowFrustum(consist6Box, dir6, { trainOffsetX: 0, mapSize: 4096 });
  const f6Moved = computeShadowFrustum(consist6Box, dir6, { trainOffsetX: -200, mapSize: 4096 });
  assert.ok(f6.right - f6.left > 95 && f6.right - f6.left < 165);
  assert.ok(Math.abs((f6Moved.target.x - f6.target.x) - (-200)) < f6.texelSize * 2);

  // Small shared parts get no interior lights
  const panto = new THREE.Box3(new THREE.Vector3(-1.2, 2.8, -0.9), new THREE.Vector3(1.2, 3.6, 0.9));
  assert.equal(computeInteriorLightPositions(panto, null).length, 0);
});

test('extractCeilingLightStrips anchors outward-tilted RectAreaLight bars along every cabin-light-strip mesh', () => {
  const root = new THREE.Group();
  const sLeft = new THREE.Mesh(new THREE.BoxGeometry(21.4, 0.026, 0.15), new THREE.MeshStandardMaterial({ name: 'cabinLight' }));
  sLeft.name = 'cabin-light-strip';
  sLeft.position.set(0, 2.907, -0.83);
  const sRight = new THREE.Mesh(new THREE.BoxGeometry(21.4, 0.026, 0.15), new THREE.MeshStandardMaterial({ name: 'cabinLight' }));
  sRight.name = 'cabin-light-strip.001';
  sRight.position.set(0, 2.907, 0.83);
  root.add(sLeft, sRight);

  const strips = extractCeilingLightStrips(root);
  assert.equal(strips.length, 2);
  const left = strips.find(s => s.side === -1);
  const right = strips.find(s => s.side === 1);
  assert.ok(left && right);
  assert.ok(Math.abs(left.width - 21.4) < 1e-4);
  assert.ok(left.y < 2.907 && left.y > 2.86);
  // Check local -Z emission vector under rotX points downward (-Y) and outward (matching side)
  const dirLeft = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(left.rotX, 0, 0));
  const dirRight = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(right.rotX, 0, 0));
  assert.ok(dirLeft.y < -0.9 && dirLeft.z < -0.15, `left strip emits down & -Z: ${dirLeft.toArray()}`);
  assert.ok(dirRight.y < -0.9 && dirRight.z > 0.15, `right strip emits down & +Z: ${dirRight.toArray()}`);
});

test('under-seat occlusion detects recessed heater enclosures beneath cabin benches without touching upper walls', () => {
  const root = new THREE.Group();
  const sharedLining = new THREE.MeshStandardMaterial({ name: 'cabinLining', color: 0xe6e8e6 });

  const bench = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.52, 0.56), new THREE.MeshStandardMaterial({ name: 'cabinBrushedMetal' }));
  bench.name = 'cabin-bench.001';
  bench.position.set(2.05, 1.30, -1.15); // min.y = 1.04

  const heaterBox = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.35, 0.42), sharedLining);
  heaterBox.name = 'Mesh_111';
  heaterBox.position.set(2.05, 0.85, -1.18); // y = 0.675..1.025 (strictly below bench)

  const upperWall = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.2, 0.05), sharedLining);
  upperWall.name = 'cabin-wall-panel';
  upperWall.position.set(2.05, 1.9, -1.42);

  root.add(bench, heaterBox, upperWall);

  const found = findUnderSeatMeshes(root);
  assert.equal(found.length, 1);
  assert.equal(found[0].mesh, heaterBox);

  const count = applyUnderSeatOcclusion(root, { value: 1.0 });
  assert.equal(count, 1);
  // Cloned material patched on heater box, original sharedLining on upperWall untouched
  assert.notEqual(heaterBox.material, sharedLining);
  assert.equal(upperWall.material, sharedLining);
  assert.ok(heaterBox.material.customProgramCacheKey().startsWith('metro-underseat-ao-'));
});

test('Studio PSD assigns shadow flags to opaque frames while keeping glazing non-casting', () => {
  const built = buildStudioPsd({ mode: 'full', stock: 'A', assembly: 'consist', batch: false });
  assert.ok(built);
  try {
    let opaqueCasters = 0;
    let glassFound = 0;
    built.root.traverse(o => {
      if (!o.isMesh) return;
      if (o.name === 'psd-door-glass') {
        glassFound++;
        assert.equal(o.castShadow, false);
        assert.equal(o.receiveShadow, false);
      } else if (o.name === 'platform-yellow-line') {
        assert.equal(o.castShadow, false);
        assert.equal(o.receiveShadow, true);
      } else if (o.castShadow) {
        opaqueCasters++;
      }
    });
    assert.ok(glassFound > 0, 'PSD glass panels inspected');
    assert.ok(opaqueCasters > 0, 'PSD opaque structure casts shadows');
  } finally {
    built.dispose();
  }
});
