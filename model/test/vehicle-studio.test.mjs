import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as THREE from 'three';

import {
  classifyVehicleMeshShadow,
  computeKeyLightDirection,
  computeVehicleLampRig,
  computeVehicleShadowFrustum,
  DEFAULT_LIGHTING_PRESET,
  resolveVehicleLightingPreset,
  VEHICLE_LIGHTING_ORDER,
  VEHICLE_LIGHTING_PRESETS,
  vehicleAmberIsBrakeCaliper,
  vehicleAmberIsNonEmissive,
  vehicleLampClass,
} from '../src/vehicles/lighting.js';
import { normalizeVehicleUpAxis } from '../src/vehicles/viewer.js';
import {
  buildVehicleAssetUrl,
  parseVehicleQueryParams,
  resolveEffectiveTier,
  vehicleDisplayName,
} from '../src/vehicles/main.js';
import { CITY_STYLE_IDS } from '../../game/src/sim/cityStyles.ts';
import { PARKED_VEHICLES } from '../../game/src/sim/parkedVehicles.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('vehicle lighting presets cover all 4 moods with coherent night lamps and autoLamps', () => {
  assert.deepEqual(VEHICLE_LIGHTING_ORDER, ['studio', 'daylight', 'dusk', 'night']);
  assert.equal(DEFAULT_LIGHTING_PRESET, 'studio');
  for (const id of VEHICLE_LIGHTING_ORDER) {
    const p = VEHICLE_LIGHTING_PRESETS[id];
    assert.ok(p, `preset ${id} exists`);
    assert.equal(resolveVehicleLightingPreset(id).id, id);
    assert.ok(p.key.intensity > 0);
    assert.ok(p.exposure > 0.5 && p.exposure < 2);
    assert.ok(p.environmentIntensity > 0 && p.environmentIntensity <= 1.5);
  }
  assert.equal(resolveVehicleLightingPreset('unknown').id, 'studio');

  // Night & Dusk auto-enable vehicle lamps; Studio & Daylight keep them off by default
  assert.equal(VEHICLE_LIGHTING_PRESETS.studio.autoLamps, false);
  assert.equal(VEHICLE_LIGHTING_PRESETS.daylight.autoLamps, false);
  assert.equal(VEHICLE_LIGHTING_PRESETS.dusk.autoLamps, true);
  assert.equal(VEHICLE_LIGHTING_PRESETS.night.autoLamps, true);

  // Night preset has strong headlamp/taillamp emissives, spotlight throw, and visible beams
  assert.ok(VEHICLE_LIGHTING_PRESETS.night.lamps.headEmissive >= 3.5);
  assert.ok(VEHICLE_LIGHTING_PRESETS.night.lamps.tailEmissive >= 2.5);
  assert.ok(VEHICLE_LIGHTING_PRESETS.night.lamps.headSpotIntensity > VEHICLE_LIGHTING_PRESETS.dusk.lamps.headSpotIntensity);
  assert.ok(VEHICLE_LIGHTING_PRESETS.night.lamps.beamOpacity > VEHICLE_LIGHTING_PRESETS.dusk.lamps.beamOpacity);
  assert.ok(VEHICLE_LIGHTING_PRESETS.night.lamps.taxiRoofGlow > 1.0);
  assert.ok(VEHICLE_LIGHTING_PRESETS.night.environmentIntensity < VEHICLE_LIGHTING_PRESETS.studio.environmentIntensity);
});

test('computeVehicleLampRig configures dual car/bus beams, taxi roof glow, single moped beam, and zero bicycle beams', () => {
  const carBounds = { min: { x: -1.1, y: 0, z: -2.49 }, max: { x: 1.1, y: 1.44, z: 2.5 } };
  const sedanRig = computeVehicleLampRig(carBounds, 'sedan');
  assert.equal(sedanRig.hasLamps, true);
  assert.equal(sedanRig.lampClass, 'car');
  assert.equal(sedanRig.headSpots.length, 2);
  assert.equal(sedanRig.beams.length, 2);
  assert.equal(sedanRig.headGlows.length, 2);
  assert.equal(sedanRig.tailSpots.length, 2);
  assert.ok(sedanRig.tailGlows.length >= 2);
  assert.equal(sedanRig.taxiRoofGlow, null);
  // Headlights aim forward toward -Z and down toward the ground
  for (const hs of sedanRig.headSpots) {
    assert.ok(hs.target.z < hs.position.z - 5, 'headlight aims forward along -Z');
    assert.ok(hs.target.y < hs.position.y, 'headlight aims downward toward ground');
  }
  for (const ts of sedanRig.tailSpots) {
    assert.ok(ts.target.z > ts.position.z + 2, 'taillight aims rearward along +Z');
  }

  // Taxi adds dorsal roof lightbox glow
  const taxiRig = computeVehicleLampRig(carBounds, 'taxi-yellow');
  assert.equal(taxiRig.lampClass, 'taxi');
  assert.ok(taxiRig.taxiRoofGlow, 'taxi has roof lightbox glow');
  assert.ok(taxiRig.taxiRoofGlow.position.y > carBounds.max.y);

  // Heavy bus scales beam length & intensity above car
  const busBounds = { min: { x: -1.28, y: 0, z: -5.2 }, max: { x: 1.28, y: 3.15, z: 5.2 } };
  const busRig = computeVehicleLampRig(busBounds, 'bus-mosaic');
  assert.equal(busRig.lampClass, 'heavy');
  assert.equal(busRig.headSpots.length, 2);
  assert.ok(busRig.beams[0].length > sedanRig.beams[0].length);

  // Moped gets single centered headlamp & single rear tail
  const mopedBounds = { min: { x: -0.4, y: 0, z: -0.95 }, max: { x: 0.4, y: 1.18, z: 0.91 } };
  const mopedRig = computeVehicleLampRig(mopedBounds, 'moped-rider');
  assert.equal(mopedRig.hasLamps, true);
  assert.equal(mopedRig.lampClass, 'moped');
  assert.equal(mopedRig.headSpots.length, 1);
  assert.equal(mopedRig.beams.length, 1);
  assert.equal(mopedRig.tailSpots.length, 1);

  // Bicycle disables headlamp beams cleanly
  const bikeBounds = { min: { x: -0.35, y: 0, z: -0.94 }, max: { x: 0.35, y: 1.15, z: 0.94 } };
  const bikeRig = computeVehicleLampRig(bikeBounds, 'bicycle');
  assert.equal(bikeRig.hasLamps, false);
  assert.equal(bikeRig.headSpots.length, 0);
  assert.equal(bikeRig.beams.length, 0);
  assert.equal(bikeRig.tailSpots.length, 0);

  // Non-emissive amber guard keeps sedan/suv calipers and box-truck yellow underride rails unlit while buses/flatbeds/moped markers glow
  assert.equal(vehicleAmberIsBrakeCaliper('sedan'), true);
  assert.equal(vehicleAmberIsBrakeCaliper('sedan-red'), true);
  assert.equal(vehicleAmberIsBrakeCaliper('suv'), true);
  assert.equal(vehicleAmberIsBrakeCaliper('suv-blue'), true);
  assert.equal(vehicleAmberIsNonEmissive('sedan'), true);
  assert.equal(vehicleAmberIsNonEmissive('suv-blue'), true);
  assert.equal(vehicleAmberIsNonEmissive('box-truck'), true);
  assert.equal(vehicleAmberIsNonEmissive('box-truck-orange'), true);
  assert.equal(vehicleAmberIsNonEmissive('bus-mosaic'), false);
  assert.equal(vehicleAmberIsNonEmissive('flatbed'), false);
  assert.equal(vehicleAmberIsNonEmissive('mixer'), false);
  assert.equal(vehicleAmberIsNonEmissive('moped-rider'), false);
  assert.equal(vehicleLampClass('mpv'), 'car');
});

test('computeVehicleShadowFrustum scales from bicycles to city buses and classifyVehicleMeshShadow filters beams', () => {
  const dir = computeKeyLightDirection(42, 38);
  const mag = Math.hypot(dir.x, dir.y, dir.z);
  assert.ok(Math.abs(mag - 1) < 1e-6);
  assert.ok(dir.y > 0.5);

  const bikeBox = { min: { x: -0.35, y: 0, z: -0.94 }, max: { x: 0.35, y: 1.15, z: 0.94 } };
  const busBox = { min: { x: -1.28, y: 0, z: -5.2 }, max: { x: 1.28, y: 3.15, z: 5.2 } };
  const fBike = computeVehicleShadowFrustum(bikeBox, dir, { mapSize: 2048 });
  const fBus = computeVehicleShadowFrustum(busBox, dir, { mapSize: 2048 });

  assert.ok(fBike.near > 0 && fBike.far > fBike.near);
  assert.ok(fBus.near > 0 && fBus.far > fBus.near);
  assert.ok((fBus.right - fBus.left) > (fBike.right - fBike.left) * 2);

  const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ name: 'paint' }));
  bodyMesh.name = 'body';
  assert.deepEqual(classifyVehicleMeshShadow(bodyMesh), { castShadow: true, receiveShadow: true });

  const beamMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ name: 'beam' }));
  beamMesh.name = 'vehicle-headlight-beam';
  assert.deepEqual(classifyVehicleMeshShadow(beamMesh), { castShadow: false, receiveShadow: false });

  const lampMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ name: 'lamp' }));
  lampMesh.name = 'lamp';
  assert.deepEqual(classifyVehicleMeshShadow(lampMesh), { castShadow: false, receiveShadow: true });
});

test('normalizeVehicleUpAxis preserves Y-up Ultra and rotates Z-up game tiers to Y-up', () => {
  const ultraScene = new THREE.Group();
  const ultraWrap = normalizeVehicleUpAxis(ultraScene, 'Y');
  assert.equal(ultraWrap.rotation.x, 0);

  const highScene = new THREE.Group();
  const highWrap = normalizeVehicleUpAxis(highScene, 'Z');
  assert.ok(Math.abs(highWrap.rotation.x - (-Math.PI / 2)) < 1e-6);
});

test('URL query parsing, LOD fallback, R2 versioning, and 12-city bus labels work cleanly', () => {
  const parsed = parseVehicleQueryParams('?vehicle=taxi-yellow&city=beijing&tier=balanced&light=night&shadows=0&sun=215&motion=drive&cam=rear');
  assert.equal(parsed.variant, 'taxi-yellow');
  assert.equal(parsed.city, 'beijing');
  assert.equal(parsed.tier, 'balanced');
  assert.equal(parsed.lighting, 'night');
  assert.equal(parsed.shadows, false);
  assert.equal(parsed.sunAzimuth, 215);
  assert.equal(parsed.motion, 'drive');
  assert.equal(parsed.camPreset, 'rear');

  // Invalid values are ignored gracefully
  const fallbackParsed = parseVehicleQueryParams('?vehicle=nonexistent&city=mars&tier=mega&light=invalid');
  assert.equal(fallbackParsed.variant, undefined);
  assert.equal(fallbackParsed.city, undefined);
  assert.equal(fallbackParsed.tier, undefined);
  assert.equal(fallbackParsed.lighting, 'studio');

  // Low tier falls back to balanced on unoccupied moped/bicycle, stays low on sedan & moped-rider
  assert.deepEqual(resolveEffectiveTier({ variant: 'sedan', tiers: ['ultra', 'high', 'balanced', 'low'] }, 'low'), { tier: 'low', fallback: false });
  assert.deepEqual(resolveEffectiveTier({ variant: 'moped', tiers: ['ultra', 'high', 'balanced'] }, 'low'), { tier: 'balanced', fallback: true });
  assert.deepEqual(resolveEffectiveTier({ variant: 'bicycle', tiers: ['ultra', 'high', 'balanced'] }, 'low'), { tier: 'balanced', fallback: true });
  assert.deepEqual(resolveEffectiveTier({ variant: 'moped-rider', tiers: ['ultra', 'high', 'balanced', 'low'] }, 'low'), { tier: 'low', fallback: false });

  // Asset URLs use ./vehicle-models/ and append ?v= only when r2-versions.json has an entry
  assert.equal(buildVehicleAssetUrl('ultra/sedan.glb', null), './vehicle-models/ultra/sedan.glb');
  assert.equal(
    buildVehicleAssetUrl('ultra/sedan.glb', { 'vehicle-models/ultra/sedan.glb': 'abc123def456' }),
    './vehicle-models/ultra/sedan.glb?v=abc123def456',
  );

  // Every vehicle variant and every 12-city bus livery resolves to a clean non-empty single-language name
  for (const { variant } of PARKED_VEHICLES) {
    const name = vehicleDisplayName(variant, 'guangzhou');
    assert.ok(name && name !== variant, `display name exists for ${variant}`);
    assert.ok(!name.includes(' / '), `no bilingual slash in ${name}`);
  }
  for (const city of CITY_STYLE_IDS) {
    for (const bus of ['bus-orange', 'bus-red', 'bus-mosaic']) {
      const name = vehicleDisplayName(bus, city);
      assert.ok(name && name !== bus, `bus name exists for ${city}/${bus}`);
      assert.ok(!name.includes(' / '), `no bilingual slash in ${name}`);
    }
  }
});

test('model/vehicles.html obeys Studio 4-tab nav, zh-CN static defaults, zero-FOUC, and required controls', () => {
  const html = readFileSync(path.join(ROOT, 'vehicles.html'), 'utf8');
  assert.match(html, /<html lang="zh-CN">/);
  assert.match(html, /<title>车辆 — 街景车辆工坊 · 车站设计师<\/title>/);
  assert.match(html, /<link rel="stylesheet" href="\/src\/vehicles\/style\.css"\s*\/>/);
  assert.match(html, /data-i18n-pending/);
  assert.match(html, /class="topbar-left"/);
  assert.match(html, /class="topbar-sep"/);
  assert.match(html, /class="topbar-right"/);
  assert.doesNotMatch(html, /class="lang-switch"/, 'lang-switch must be mounted dynamically by initStudioChrome');
  assert.match(html, /id="controls-hint"/);

  // Exact 4-tab nav order with plain-text anchors and Vehicles active
  const navMatch = html.match(/<nav>([\s\S]*?)<\/nav>/);
  assert.ok(navMatch, '<nav> exists');
  const anchors = [...navMatch[1].matchAll(/<a([^>]*)>([^<]*)<\/a>/g)].map(m => ({
    attrs: m[1],
    text: m[2].trim(),
  }));
  assert.equal(anchors.length, 4);
  assert.match(anchors[0].attrs, /href="\.\/"/);
  assert.match(anchors[1].attrs, /class="active"/);
  assert.match(anchors[1].attrs, /href="\.\/vehicles\.html"/);
  assert.match(anchors[2].attrs, /href="\.\/anime-people\.html"/);
  assert.match(anchors[3].attrs, /href="\.\/sounds\.html"/);

  // Verify all 4 lighting presets, 4 tiers, 3 motion modes, 7 cameras
  for (const light of ['studio', 'daylight', 'dusk', 'night']) {
    assert.match(html, new RegExp(`data-light="${light}"`));
  }
  for (const tier of ['ultra', 'high', 'balanced', 'low']) {
    assert.match(html, new RegExp(`data-tier="${tier}"`));
  }
  for (const motion of ['static', 'turntable', 'drive']) {
    assert.match(html, new RegExp(`data-motion="${motion}"`));
  }
  for (const cam of ['front-3q', 'rear-3q', 'side', 'front', 'rear', 'windshield', 'top']) {
    assert.match(html, new RegExp(`data-cam="${cam}"`));
  }
});
