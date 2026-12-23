import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { createInteractionEquipment } from '../interaction-equipment.js';
import {
  generateAnimePerson,
  eligibleOutfitsForBody,
  eligibleStaffCuts,
  hairLabelsForBody,
  hairColorByKey,
} from './generator.js';
import { AnimePeopleAssetStore, AnimeCharacterRig } from './loader.js';
import { resolveLabContact } from './contact-rig.js';
import {
  ACTION_GROUPS,
  ALL_ACTIONS,
  HAND_MODES,
  getActionById,
  isMovingRootAction,
} from './actions.js';
import {
  findBestCapture,
  resolveFilteredCapture,
  summarizeCapturedInventory,
} from './capture-filter.js';

const $ = s => document.querySelector(s);
const view = $('#view');
const stageEl = $('#stage');

// Clean daylight studio scene setup
const scene = new T.Scene();
scene.background = new T.Color('#cadbd8');
scene.fog = new T.Fog('#cadbd8', 8, 22);

const camera = new T.PerspectiveCamera(35, 1, 0.01, 60);
camera.position.set(2.3, 1.85, 4.1);

const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
renderer.setClearColor('#cadbd8');
view.prepend(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.92, 0);
controls.minDistance = 1.4;
controls.maxDistance = 10.0;
controls.maxPolarAngle = Math.PI * 0.495;
controls.update();

scene.add(new T.HemisphereLight(0xf6fbff, 0x69796e, 2.5));
const keyLight = new T.DirectionalLight(0xfff4df, 3.2);
keyLight.position.set(-3, 5, 4);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.left = -4;
keyLight.shadow.camera.right = 4;
keyLight.shadow.camera.top = 4;
keyLight.shadow.camera.bottom = -4;
keyLight.shadow.bias = -0.0003;
scene.add(keyLight);

const floor = new T.Mesh(
  new T.PlaneGeometry(200, 200),
  new T.MeshStandardMaterial({ color: 0xcadbd8, roughness: 1 })
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.004;
floor.receiveShadow = true;
scene.add(floor);

const resize = () => {
  const { width, height } = view.getBoundingClientRect();
  if (width <= 0 || height <= 0) return;
  renderer.setSize(width, height);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
};
new ResizeObserver(resize).observe(view);
resize();

const CITY_LABELS = {
  guangzhou: 'Guangzhou / 广州',
  beijing: 'Beijing / 北京',
  shanghai: 'Shanghai / 上海',
  shenzhen: 'Shenzhen / 深圳',
  chengdu: 'Chengdu / 成都',
  chongqing: 'Chongqing / 重庆',
  wuhan: 'Wuhan / 武汉',
  nanjing: 'Nanjing / 南京',
  tianjin: 'Tianjin / 天津',
  hangzhou: 'Hangzhou / 杭州',
  xian: "Xi'an / 西安",
  zhengzhou: 'Zhengzhou / 郑州',
};

const BAG_LABELS = {
  none: 'None / 无包',
  daypack: 'Daypack / 双肩包',
  hiking: 'Hiking pack / 登山包',
  'shoulder-left': 'Shoulder bag (L) / 左单肩包',
  'shoulder-right': 'Shoulder bag (R) / 右单肩包',
  'crossbody-left': 'Crossbody (L) / 左斜挎包',
  'crossbody-right': 'Crossbody (R) / 右斜挎包',
  'handbag-left': 'Handbag (L) / 左手提包',
  'handbag-right': 'Handbag (R) / 右手提包',
  'purse-left': 'Purse (L) / 左小包',
  'purse-right': 'Purse (R) / 右小包',
};

const allControls = [...document.querySelectorAll('aside input, aside select, aside button')];
allControls.forEach(el => { el.disabled = true; });
$('#status').textContent = 'Loading anime-people catalogue…';

const store = new AnimePeopleAssetStore('./anime-people/');
const manifest = await store.loadManifest().catch(err => {
  $('#status').textContent = 'Could not load anime-people assets: ' + err.message;
  throw err;
});

const rig = new AnimeCharacterRig(store);
scene.add(rig.root);

const equipment = createInteractionEquipment(scene, { softBody: false });
equipment.root.visible = false;

let seedCounter = 101;
let spec = generateAnimePerson(manifest, { type: 'passenger', seed: seedCounter, body: 'woman' });
let actionId = 'Walk';
let handSuffix = '';
let playTime = 0;
let playing = true;
let speed = 1.0;
const previousRoot = new T.Vector3();

// Unity URP capture state
let stageMode = 'web'; // 'web' | 'split' | 'unity' | 'swipe'
let unityOnlyFilter = true;
let unityStatus = null;
let currentCapture = null;
let cachedCaptures = [];
let initialAutoLoaded = false;
let capturing = false;
let unityZoom = 1.0;
let unityPanX = 0.0;
let unityPanY = 0.0;
let unityAzimuthDeg = 30.0;
let unityOrbitIndex = 0;
let orbitElements = [];
let syncingOrbit = false;
let swipePercent = 50;

function wrap360(deg) {
  return ((Number(deg) % 360) + 360) % 360;
}

function angularDistDeg(a, b) {
  return Math.abs(((a - b + 540) % 360) - 180);
}

function isOrbitCapture(meta) {
  return Boolean(meta && (meta.mode === 'orbit360' || meta.mode === 'orbit360-still') && Array.isArray(meta.angles) && meta.angles.length > 1);
}

function findNearestAngleIndex(angles, deg) {
  if (!Array.isArray(angles) || !angles.length) return 0;
  const target = wrap360(deg);
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < angles.length; i++) {
    const d = angularDistDeg(Number(angles[i].azimuthDeg || 0), target);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function getActiveUnityVideo() {
  if (!currentCapture) return null;
  if (stageMode === 'swipe') {
    const sv = $('#swipe-unity-video');
    return sv && !sv.hidden ? sv : null;
  }
  if (currentCapture.mode === 'video') {
    const v = $('#unity-video');
    return v && !v.hidden ? v : null;
  }
  if (currentCapture.mode === 'orbit360') {
    return orbitElements[unityOrbitIndex] ?? null;
  }
  return null;
}

function azimuthFromWebCamera() {
  const dx = camera.position.x - controls.target.x;
  const dz = camera.position.z - controls.target.z;
  return wrap360((Math.atan2(dx, dz) * 180) / Math.PI);
}

function setWebCameraAzimuth(deg) {
  const offset = camera.position.clone().sub(controls.target);
  const horizR = Math.hypot(offset.x, offset.z);
  if (horizR < 1e-4) return;
  const rad = (wrap360(deg) * Math.PI) / 180;
  syncingOrbit = true;
  camera.position.set(
    controls.target.x + Math.sin(rad) * horizR,
    camera.position.y,
    controls.target.z + Math.cos(rad) * horizR
  );
  controls.update();
  syncingOrbit = false;
}

function currentClipName() {
  const act = getActionById(actionId);
  if (act.baseClip && !act.hasHands) return act.baseClip;
  const baseName = act.baseClip ?? act.id;
  if (!act.hasHands) return baseName;
  let effectiveHand = handSuffix;
  if (!effectiveHand && $('#equipment')?.checked) {
    if (act.id === 'Vending' || act.id === 'Ticket' || act.id === 'QR' || act.id === 'Card') {
      effectiveHand = '_Right';
    } else if (act.id === 'Lift') {
      effectiveHand = '_Left';
    }
  }
  const candidate = `${baseName}${effectiveHand}`;
  if (rig.clipMap.has(candidate)) return candidate;
  if (rig.clipMap.has(baseName)) return baseName;
  return 'Walk';
}

function buildHairSwatches() {
  const host = $('#hair-swatches');
  host.replaceChildren();
  for (const s of manifest.hairColors) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch';
    btn.title = s.label;
    btn.dataset.color = s.key;
    btn.style.background = `linear-gradient(135deg, ${s.highlightHex} 0%, ${s.midHex} 55%, ${s.shadowHex} 100%)`;
    btn.onclick = async () => {
      if (spec.type === 'staff') return;
      if (isFilterActive()) {
        const match = resolveFilteredCapture(
          cachedCaptures,
          c => c.spec?.type === 'passenger' && (c.spec?.hairColor || 'black') === s.key,
          { ...spec, hairColor: s.key },
          actionId
        );
        if (match) {
          await adoptCapturedItem(match, { switchStage: false, syncCamera: true });
          return;
        }
      }
      spec = { ...spec, hairColor: s.key };
      applyCurrentSpec();
    };
    host.appendChild(btn);
  }
}

function populateStaticControls() {
  $('#city').replaceChildren(...manifest.cities.map(c => new Option(CITY_LABELS[c] ?? c, c)));
  $('#role').replaceChildren(...manifest.staffRoles.map(r => new Option(r.label, r.key)));
  $('#bag').replaceChildren(...manifest.bags.map(b => new Option(BAG_LABELS[b] ?? b, b)));

  const motionEl = $('#motion');
  motionEl.replaceChildren();
  for (const grp of ACTION_GROUPS) {
    const og = document.createElement('optgroup');
    og.label = grp.label;
    for (const a of ALL_ACTIONS.filter(x => x.group === grp.id)) {
      og.appendChild(new Option(a.label, a.id));
    }
    motionEl.appendChild(og);
  }

  $('#hand-mode').replaceChildren(...HAND_MODES.map(h => new Option(h.label, h.suffix)));
  buildHairSwatches();
}

function isFilterActive() {
  return Boolean(unityOnlyFilter && cachedCaptures.length > 0);
}

function updateFilterSummary(inv) {
  const box = $('#unity-filter-box');
  const cb = $('#unity-only-filter');
  const sum = $('#unity-filter-summary');
  if (!box || !cb || !sum) return;
  cb.checked = unityOnlyFilter;
  if (!cachedCaptures.length) {
    sum.textContent = 'No pre-captured Unity assets yet — run npm run capture:anime-showcase or capture below.';
    return;
  }
  const active = isFilterActive();
  const modeNote = active ? 'Showing captured models & actions' : 'All 86k+ models unlocked (🎬 = captured)';
  sum.textContent = `${cachedCaptures.length} 4K captures · ${inv.actions.size}/${ALL_ACTIONS.length} actions · ${modeNote}`;
}

function rebuildActionDropdown(inv) {
  const motionEl = $('#motion');
  const filterOn = isFilterActive();
  motionEl.replaceChildren();
  for (const grp of ACTION_GROUPS) {
    const items = ALL_ACTIONS.filter(x => x.group === grp.id && (!filterOn || inv.actions.has(x.id)));
    if (!items.length) continue;
    const og = document.createElement('optgroup');
    og.label = grp.label;
    for (const a of items) {
      const hasCap = inv.actions.has(a.id);
      const prefix = !filterOn && hasCap ? '🎬 ' : '';
      og.appendChild(new Option(`${prefix}${a.label}`, a.id));
    }
    motionEl.appendChild(og);
  }
}

function syncUiFromSpec() {
  const inv = summarizeCapturedInventory(cachedCaptures, spec);
  const filterOn = isFilterActive();
  updateFilterSummary(inv);

  const isStaff = spec.type === 'staff';
  const typeEl = $('#person-type');
  const paxCount = cachedCaptures.filter(c => c.spec?.type === 'passenger').length;
  const staffCount = cachedCaptures.filter(c => c.spec?.type === 'staff').length;
  typeEl.options[0].text = paxCount ? `Passenger / 乘客 (${paxCount} captured)` : 'Passenger / 乘客';
  typeEl.options[1].text = staffCount ? `Staff / 员工 (${staffCount} captured)` : 'Staff / 员工';
  typeEl.value = spec.type;
  $('#passenger-controls').hidden = isStaff;
  $('#staff-controls').hidden = !isStaff;

  let allowedBodies = isStaff
    ? manifest.bodies.filter(b => !b.isChild)
    : manifest.bodies;
  if (filterOn && inv.bodiesForType.size > 0) {
    allowedBodies = allowedBodies.filter(b => inv.bodiesForType.has(b.key));
  }
  $('#body').replaceChildren(...allowedBodies.map(b => {
    const mark = !filterOn && inv.bodiesForType.has(b.key) ? '🎬 ' : '';
    return new Option(`${mark}${b.label}`, b.key);
  }));
  if (!allowedBodies.some(b => b.key === spec.body) && allowedBodies.length) {
    spec.body = allowedBodies[0].key;
  }
  $('#body').value = spec.body;

  // Hairstyles
  const labels = hairLabelsForBody(manifest, spec.body);
  let allowedCuts = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  if (isStaff) {
    const info = manifest.staffCities[spec.city]?.[spec.role];
    allowedCuts = eligibleStaffCuts(manifest, spec.body, spec.role, Boolean(info?.hasHat));
  }
  if (filterOn && inv.cutsForCurrent.size > 0) {
    const filteredCuts = allowedCuts.filter(i => inv.cutsForCurrent.has(i));
    if (filteredCuts.length) allowedCuts = filteredCuts;
  }
  $('#haircut').replaceChildren(...allowedCuts.map(i => new Option(labels[i], String(i))));
  if (!allowedCuts.includes(spec.cutIndex)) spec.cutIndex = allowedCuts[0];
  $('#haircut').value = String(spec.cutIndex);

  // Hair colour swatches (locked to black for staff; enabled for any captured passenger shade when filtered)
  for (const btn of document.querySelectorAll('#hair-swatches .swatch')) {
    const key = btn.dataset.color;
    btn.classList.toggle('active', key === spec.hairColor);
    const unavailableFiltered = filterOn && !isStaff && inv.hairColorsForPassengers.size > 0 && !inv.hairColorsForPassengers.has(key);
    btn.disabled = (isStaff && key !== 'black') || unavailableFiltered;
  }
  const swatch = hairColorByKey(manifest, spec.hairColor);
  $('#hair-color-label').textContent = isStaff ? 'Black (Staff 100% black)' : swatch.label;

  if (!isStaff) {
    let eligible = eligibleOutfitsForBody(manifest, spec.body);
    if (filterOn && inv.outfitsForBody.size > 0) {
      eligible = eligible.filter(o => inv.outfitsForBody.has(o.id));
    }
    $('#outfit').replaceChildren(...eligible.map(o => {
      const tag = o.kind === 'streetwear' ? '[Street] ' : '';
      const mark = !filterOn && inv.outfitsForBody.has(o.id) ? '🎬 ' : '';
      return new Option(`${mark}${tag}${o.label}`, o.id);
    }));
    if (!eligible.some(o => o.id === spec.outfitId) && eligible.length) spec.outfitId = eligible[0].id;
    $('#outfit').value = spec.outfitId;
    const outfitDef = manifest.outfitDefs.find(o => o.id === spec.outfitId);
    spec.hatCompressed = Boolean(outfitDef?.hasHat);
    spec.bagColorHex = outfitDef?.bagColorHex ?? '#ffffff';

    let allowedBags = manifest.bags;
    if (filterOn && inv.bagsForCurrent.size > 0) {
      allowedBags = manifest.bags.filter(b => inv.bagsForCurrent.has(b));
    }
    $('#bag').replaceChildren(...allowedBags.map(b => new Option(BAG_LABELS[b] ?? b, b)));
    $('#bag').disabled = !outfitDef?.supportsBags;
    if (!allowedBags.includes(spec.bagId) && allowedBags.length) spec.bagId = allowedBags[0];
    $('#bag').value = outfitDef?.supportsBags ? spec.bagId : 'none';
  } else {
    const allowedCities = filterOn && inv.cities.size > 0
      ? manifest.cities.filter(c => inv.cities.has(c))
      : manifest.cities;
    $('#city').replaceChildren(...allowedCities.map(c => {
      const mark = !filterOn && inv.cities.has(c) ? '🎬 ' : '';
      return new Option(`${mark}${CITY_LABELS[c] ?? c}`, c);
    }));
    if (!allowedCities.includes(spec.city) && allowedCities.length) spec.city = allowedCities[0];
    $('#city').value = spec.city;

    const allowedRoles = filterOn && inv.roles.size > 0
      ? manifest.staffRoles.filter(r => inv.roles.has(r.key))
      : manifest.staffRoles;
    $('#role').replaceChildren(...allowedRoles.map(r => {
      const mark = !filterOn && inv.roles.has(r.key) ? '🎬 ' : '';
      return new Option(`${mark}${r.label}`, r.key);
    }));
    if (!allowedRoles.some(r => r.key === spec.role) && allowedRoles.length) spec.role = allowedRoles[0].key;
    $('#role').value = spec.role;

    const info = manifest.staffCities[spec.city]?.[spec.role];
    spec.hatCompressed = Boolean(info?.hasHat);
  }

  rebuildActionDropdown(inv);
  const act = getActionById(actionId);
  $('#motion').value = act.id;
  $('#hand-mode').disabled = !act.hasHands;
  $('#hand-mode').value = handSuffix;
  $('#equipment').disabled = !act.equip;

  $('#seed-readout').textContent = `Seed #${spec.seed}`;
  const bodyDef = manifest.bodies.find(b => b.key === spec.body);
  const hairCode = labels[spec.cutIndex]?.split(/\s+/)[0] ?? '';
  if (isStaff) {
    $('#spec-tag').textContent = `Staff · ${bodyDef?.name ?? spec.body} · ${spec.city} ${spec.role} · ${hairCode} · Black`;
  } else {
    const outfitDef = manifest.outfitDefs.find(o => o.id === spec.outfitId);
    const bagText = outfitDef?.supportsBags && spec.bagId !== 'none' ? ` · ${spec.bagId}` : '';
    $('#spec-tag').textContent = `Passenger · ${bodyDef?.name ?? spec.body} · ${outfitDef?.label ?? spec.outfitId}${bagText} · ${hairCode} (${swatch.label})`;
  }
}

function clearOrbitPool() {
  for (const el of orbitElements) {
    if (el.tagName === 'VIDEO') {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
  }
  orbitElements = [];
  const pool = $('#unity-orbit-pool');
  if (pool) {
    pool.replaceChildren();
    pool.hidden = true;
  }
}

function clearUnityDisplay(hintText = 'Unity: not captured for this combo yet') {
  currentCapture = null;
  clearOrbitPool();
  $('#unity-empty').hidden = false;
  $('#unity-media-wrap').hidden = true;
  $('#unity-turnaround').hidden = true;
  $('#unity-orbit-hud').hidden = true;
  $('#unity-single-hud').hidden = true;
  $('#unity-img').hidden = true;
  const vid = $('#unity-video');
  vid.hidden = true;
  vid.pause();
  $('#unity-download').disabled = true;
  $('#unity-meta-badge').textContent = hintText;
  if (stageMode === 'swipe') syncSwipeMedia();
  renderCacheList();
}

function alignWebCameraToCapture(meta) {
  const camSpec = meta?.camera;
  if (!camSpec) return;
  const bodyH = rig.bodyDef?.baseHeightMetres ?? 1.65;
  const base = rig.root.position;
  syncingOrbit = true;
  if (camSpec.mode === 'exact' && Array.isArray(camSpec.threePosition) && Array.isArray(camSpec.threeTarget)) {
    camera.fov = camSpec.fov ?? 35;
    camera.position.set(base.x + camSpec.threePosition[0], base.y + camSpec.threePosition[1], base.z + camSpec.threePosition[2]);
    controls.target.set(base.x + camSpec.threeTarget[0], base.y + camSpec.threeTarget[1], base.z + camSpec.threeTarget[2]);
  } else {
    const targetY = bodyH * 0.54;
    const radius = bodyH * 2.15;
    const camOffsetY = bodyH * 0.14;
    let deg = camSpec.azimuthDeg ?? 37;
    if (isOrbitCapture(meta)) {
      deg = meta.angles?.[unityOrbitIndex]?.azimuthDeg ?? unityAzimuthDeg;
    } else if (meta.mode === 'turnaround') {
      deg = meta.angles?.[0]?.azimuthDeg ?? 0;
    }
    const rad = (deg * Math.PI) / 180;
    camera.fov = camSpec.fov ?? 32;
    camera.position.set(base.x + Math.sin(rad) * radius, base.y + targetY + camOffsetY, base.z + Math.cos(rad) * radius);
    controls.target.set(base.x, base.y + targetY, base.z);
  }
  camera.updateProjectionMatrix();
  controls.update();
  syncingOrbit = false;
}

function autoMatchUnityCapture({ switchStage = false, syncCamera = false } = {}) {
  const hit = findBestCapture(cachedCaptures, spec, actionId, handSuffix);
  if (hit) {
    if (currentCapture?.key !== hit.key) {
      displayUnityCapture(hit, { autoSwitchStage: switchStage });
    }
    if (syncCamera) alignWebCameraToCapture(hit);
    return hit;
  }
  if (currentCapture) {
    clearUnityDisplay();
  }
  return null;
}

async function adoptCapturedItem(item, { switchStage = false, syncCamera = true } = {}) {
  if (!item?.spec) return;
  spec = { ...spec, ...item.spec };
  actionId = item.action || actionId;
  handSuffix = item.handSuffix || '';
  $('#equipment').checked = item.showEquipment !== false;
  const isStillMode = item.mode === 'still' || item.mode === 'orbit360-still' || item.mode === 'turnaround';
  playTime = isStillMode ? Number(item.sampleTime || 0) : 0;
  rig.root.position.set(0, 0, 0);
  rig.root.rotation.set(0, 0, 0);
  previousRoot.set(0, 0, 0);
  await applyCurrentSpec({ skipAutoMatch: true });
  if (isStillMode) {
    playing = false;
    $('#play').textContent = 'Play / 播放';
    poseCurrent();
  } else {
    playing = true;
    $('#play').textContent = 'Pause / 暂停';
  }
  displayUnityCapture(item, { autoSwitchStage: switchStage });
  if (syncCamera) alignWebCameraToCapture(item);
}

async function applyCurrentSpec({ skipAutoMatch = false } = {}) {
  syncUiFromSpec();
  $('#status').textContent = 'Loading modular mesh & atlas…';
  try {
    await rig.applySpec(spec, scene);
    poseCurrent();
    const verts = (rig.bodyMesh?.geometry.attributes.position.count ?? 0)
      + (rig.hairMesh?.geometry.attributes.position.count ?? 0)
      + (rig.bagMesh?.geometry.attributes.position.count ?? 0);
    $('#status').textContent = `ORIGINAL_PROCEDURAL · ${rig.bones.length} bones · ${verts.toLocaleString()} verts · ${rig.bodyDef.baseHeightMetres.toFixed(2)} m`;
    if (!skipAutoMatch) {
      autoMatchUnityCapture({ switchStage: false, syncCamera: false });
    }
  } catch (err) {
    $('#status').textContent = 'Load failed: ' + err.message;
    console.error(err);
  }
}

function updateEquipment() {
  const act = getActionById(actionId);
  const showEquip = Boolean(act?.equip && $('#equipment').checked);
  equipment.root.visible = showEquip;
  if (!showEquip) return;
  const isEscalator = act.equip === 'escalator' || act.equip === 'escalator-left'
    || act.equip === 'escalator-down' || act.equip === 'escalator-down-left';
  const eqId = isEscalator ? 'escalator' : act.equip;
  equipment.root.scale.x = 1;
  equipment.select(eqId);
  equipment.root.scale.x = (act.equip === 'escalator-left' || act.equip === 'escalator-down-left') ? -1 : 1;
  const eqTime = (act.equip === 'escalator-down' || act.equip === 'escalator-down-left')
    ? Math.max(0, 10 - playTime)
    : playTime;
  equipment.update(eqId, eqTime, rig.root);
}

function poseCurrent() {
  const act = getActionById(actionId);
  const clipName = currentClipName();
  updateEquipment();

  let contact = null;
  let sampleT = playTime;
  let displayDuration = act.duration;

  if (act.staffTask) {
    rig.root.position.set(0, 0, 0);
    rig.root.rotation.set(0, 0, 0);
    contact = { mode: 'staff-work', task: act.staffTask, time: playTime };
    sampleT = act.seated ? 5.0 : 0.0;
  } else {
    contact = resolveLabContact(act.id, playTime, rig, equipment, spec, handSuffix);
    if (contact?.mode === 'stairs') {
      sampleT = contact.walkTime;
    }
  }

  const state = rig.sampleClip(clipName, sampleT, contact);
  if (!act.staffTask && contact?.mode !== 'stairs') {
    displayDuration = state.duration;
  }

  // Follow moving root cleanly on Stairs / Escalator / QR / Card
  if (isMovingRootAction(act.id)) {
    const delta = rig.root.position.clone().sub(previousRoot);
    camera.position.add(delta);
    controls.target.add(delta);
    controls.update();
  }
  previousRoot.copy(rig.root.position);

  const isLoop = Boolean(act.loop ?? state.loop);
  const displayT = isLoop
    ? (((playTime % displayDuration) + displayDuration) % displayDuration)
    : Math.max(0, Math.min(displayDuration, playTime));
  $('#timeline').max = displayDuration;
  $('#timeline').value = displayT;
  const labelName = act.staffTask ? act.id : (contact?.mode === 'stairs' ? act.id : clipName);
  $('#phase').textContent = `${labelName} · ${displayT.toFixed(2)} / ${displayDuration.toFixed(2)} s`;
}

function setAction(id, resetCamera = false) {
  const act = getActionById(id);
  actionId = act.id;
  playTime = 0;
  rig.root.position.set(0, 0, 0);
  rig.root.rotation.set(0, 0, 0);
  previousRoot.set(0, 0, 0);
  syncUiFromSpec();
  poseCurrent();
  if (resetCamera) {
    const h = rig.bodyDef?.baseHeightMetres ?? 1.65;
    const base = rig.root.position;
    if (act.id === 'StairsUp' || act.id === 'StairsDown') {
      camera.position.set(base.x + 2.8, base.y + 1.9, base.z + 2.6);
      controls.target.set(base.x, base.y + h * 0.55, base.z);
    } else if (act?.equip && !act.staffTask) {
      camera.position.set(base.x + 2.9, base.y + 2.0, base.z - 3.4);
      controls.target.set(base.x, base.y + h * 0.55, base.z + 0.3);
    } else {
      camera.position.set(base.x + 2.3, base.y + 1.85, base.z + 4.1);
      controls.target.set(base.x, base.y + h * 0.55, base.z);
    }
    controls.update();
  }
}

// ------------------------------------------------------------------ Unity URP Capture Integration

function applyUnityZoomPan() {
  const rect = $('#unity-media-wrap')?.getBoundingClientRect();
  const w = rect?.width || 600;
  const h = rect?.height || 600;
  const limX = Math.max(w * 0.45, (w * (unityZoom - 1)) / 2 + w * 0.25);
  const limY = Math.max(h * 0.45, (h * (unityZoom - 1)) / 2 + h * 0.25);
  unityPanX = Math.max(-limX, Math.min(limX, unityPanX));
  unityPanY = Math.max(-limY, Math.min(limY, unityPanY));
  const layer = $('#unity-zoom-layer');
  if (layer) {
    const pct = `${(unityZoom * 100).toFixed(2)}%`;
    layer.style.width = pct;
    layer.style.height = pct;
    layer.style.transform = `translate(${unityPanX.toFixed(1)}px, ${unityPanY.toFixed(1)}px)`;
  }
  for (const btn of document.querySelectorAll('[data-uzoom]')) {
    btn.classList.toggle('active', Math.abs(unityZoom - Number(btn.dataset.uzoom)) < 0.05);
  }
}

function setStageMode(mode) {
  stageMode = mode;
  stageEl.dataset.mode = mode;
  for (const b of document.querySelectorAll('[data-stage-mode]')) {
    b.classList.toggle('active', b.dataset.stageMode === mode);
  }
  $('#unity-pane').hidden = !(mode === 'split' || mode === 'unity');
  $('#swipe-pane').hidden = mode !== 'swipe';
  resize();
  if (mode === 'swipe') {
    syncSwipeMedia();
    renderSwipeWebFrame();
  }
}

function applySwipeSplit(pct) {
  swipePercent = Math.max(0, Math.min(100, Number(pct)));
  $('#swipe-range').value = String(swipePercent);
  $('#swipe-pct').textContent = `${Math.round(swipePercent)}%`;
  $('#swipe-web-clip').style.clipPath = `inset(0 0 0 ${swipePercent}%)`;
  $('#swipe-divider').style.left = `${swipePercent}%`;
}

// Dedicated offscreen camera for exact pixel-matched Swipe Compare against Unity captures
const swipeCamera = new T.PerspectiveCamera(32, 1, 0.05, 80);

function syncSwipeMedia() {
  const sEmpty = $('#swipe-empty');
  const sWrap = $('#swipe-canvas-wrap');
  const sImg = $('#swipe-unity-img');
  const sVid = $('#swipe-unity-video');
  sImg.hidden = true;
  sVid.hidden = true;
  sVid.pause();
  if (!currentCapture) {
    sEmpty.hidden = false;
    sWrap.hidden = true;
    return;
  }
  sEmpty.hidden = true;
  sWrap.hidden = false;
  const w = currentCapture.width || 1024;
  const h = currentCapture.height || 1024;
  sWrap.style.aspectRatio = `${w} / ${h}`;
  if (currentCapture.mode === 'video' || currentCapture.mode === 'orbit360') {
    const srcUrl = currentCapture.mode === 'orbit360'
      ? currentCapture.angles?.[unityOrbitIndex]?.url
      : currentCapture.url;
    if (srcUrl) {
      if (sVid.src !== new URL(srcUrl, location.href).href) {
        sVid.src = srcUrl;
      }
      sVid.playbackRate = speed;
      const curVid = currentCapture.mode === 'orbit360' ? orbitElements[unityOrbitIndex] : $('#unity-video');
      sVid.currentTime = Number(curVid?.currentTime || playTime || 0);
      sVid.hidden = false;
      if (playing) sVid.play().catch(() => {});
    }
  } else if (currentCapture.mode === 'still') {
    sImg.src = currentCapture.url;
    sImg.hidden = false;
  } else if (currentCapture.mode === 'orbit360-still' && currentCapture.angles?.[unityOrbitIndex]) {
    sImg.src = currentCapture.angles[unityOrbitIndex].url;
    sImg.hidden = false;
  } else if (currentCapture.mode === 'turnaround' && currentCapture.angles?.[0]) {
    sImg.src = currentCapture.angles[0].url;
    sImg.hidden = false;
  }
}

function renderSwipeWebFrame() {
  if (stageMode !== 'swipe' || !currentCapture) return;
  const swCanvas = $('#swipe-web-canvas');
  const capW = currentCapture.width || 1024;
  const capH = currentCapture.height || 1024;
  const aspect = capW / capH;
  const targetH = 1024;
  const targetW = Math.round(targetH * aspect);

  // Position swipeCamera to match the Unity capture camera 1:1
  const camSpec = currentCapture.camera || { mode: 'angle', azimuthDeg: 37, fov: 32 };
  swipeCamera.fov = camSpec.fov ?? 32;
  swipeCamera.aspect = aspect;
  swipeCamera.updateProjectionMatrix();

  if (camSpec.mode === 'exact' && Array.isArray(camSpec.threePosition) && Array.isArray(camSpec.threeTarget)) {
    swipeCamera.position.set(
      rig.root.position.x + camSpec.threePosition[0],
      rig.root.position.y + camSpec.threePosition[1],
      rig.root.position.z + camSpec.threePosition[2]
    );
    swipeCamera.lookAt(
      rig.root.position.x + camSpec.threeTarget[0],
      rig.root.position.y + camSpec.threeTarget[1],
      rig.root.position.z + camSpec.threeTarget[2]
    );
  } else {
    const bodyH = rig.bodyDef?.baseHeightMetres ?? 1.65;
    const targetY = bodyH * 0.54;
    const radius = bodyH * 2.15;
    const camOffsetY = bodyH * 0.14;
    let deg = camSpec.azimuthDeg ?? 37;
    if (isOrbitCapture(currentCapture)) {
      deg = currentCapture.angles?.[unityOrbitIndex]?.azimuthDeg ?? unityAzimuthDeg;
    } else if (currentCapture.mode === 'turnaround') {
      deg = currentCapture.angles?.[0]?.azimuthDeg ?? 0;
    }
    const rad = (deg * Math.PI) / 180;
    swipeCamera.position.set(
      rig.root.position.x + Math.sin(rad) * radius,
      rig.root.position.y + targetY + camOffsetY,
      rig.root.position.z + Math.cos(rad) * radius
    );
    swipeCamera.lookAt(rig.root.position.x, rig.root.position.y + targetY, rig.root.position.z);
  }

  // Render at exact capture aspect ratio onto the main renderer temporarily, then restore
  const prevSize = renderer.getSize(new T.Vector2());
  const prevPixelRatio = renderer.getPixelRatio();
  renderer.setPixelRatio(1);
  renderer.setSize(targetW, targetH, false);
  renderer.render(scene, swipeCamera);

  if (swCanvas.width !== targetW || swCanvas.height !== targetH) {
    swCanvas.width = targetW;
    swCanvas.height = targetH;
  }
  const ctx = swCanvas.getContext('2d');
  ctx.clearRect(0, 0, targetW, targetH);
  ctx.drawImage(renderer.domElement, 0, 0, targetW, targetH);

  renderer.setPixelRatio(prevPixelRatio);
  if (prevSize.x > 0 && prevSize.y > 0) {
    renderer.setSize(prevSize.x, prevSize.y, false);
  }
}

function updateOrbitHudAndBadge() {
  const badge = $('#unity-badge-text');
  const metaBadge = $('#unity-meta-badge');
  const hud = $('#unity-orbit-hud');
  const singleHud = $('#unity-single-hud');
  if (!currentCapture) return;

  if (isOrbitCapture(currentCapture)) {
    const angles = currentCapture.angles;
    const ang = angles[unityOrbitIndex] || angles[0];
    const deg = Math.round(Number(ang?.azimuthDeg ?? 0));
    $('#unity-orbit-readout').textContent = `360° · ${deg}° (${unityOrbitIndex + 1}/${angles.length})`;
    hud.hidden = false;
    singleHud.hidden = true;
    badge.textContent = `UNITY 6 URP · 360° ORBIT (${deg}°) · Drag spin · Right-drag pan · Scroll zoom`;
    const mb = ((currentCapture.bytes || 0) / (1024 * 1024)).toFixed(2);
    const kind = currentCapture.mode === 'orbit360'
      ? `Unity 360° MP4 (${angles.length}×) · ${currentCapture.width}×${currentCapture.height} @ ${currentCapture.fps}fps`
      : `Unity 360° PNG (${angles.length}×) · ${currentCapture.width}×${currentCapture.height}`;
    metaBadge.textContent = `${kind} · ${currentCapture.action} · ${deg}° · ${mb} MB`;
  } else {
    hud.hidden = true;
    singleHud.hidden = currentCapture.mode === 'turnaround';
    badge.textContent = currentCapture.mode === 'turnaround'
      ? 'UNITY 6 URP · 4-Angle Turnaround'
      : 'UNITY 6 URP · Single angle · Drag pan · Scroll zoom';
  }
}

function selectOrbitIndex(nextIdx, { syncWeb = false } = {}) {
  if (!isOrbitCapture(currentCapture) || !orbitElements.length) return;
  const count = orbitElements.length;
  const idx = ((nextIdx % count) + count) % count;
  const prevIdx = unityOrbitIndex;
  const prevEl = orbitElements[prevIdx];
  const nextEl = orbitElements[idx];
  unityOrbitIndex = idx;

  if (currentCapture.mode === 'orbit360' && nextEl && nextEl.tagName === 'VIDEO') {
    const targetTime = (prevEl && prevEl.tagName === 'VIDEO' && prevEl.readyState >= 1)
      ? prevEl.currentTime
      : playTime;
    nextEl.playbackRate = speed;
    if (Number.isFinite(nextEl.duration) && nextEl.duration > 0) {
      nextEl.currentTime = ((targetTime % nextEl.duration) + nextEl.duration) % nextEl.duration;
    } else {
      const seekOnce = () => {
        if (Number.isFinite(nextEl.duration) && nextEl.duration > 0) {
          nextEl.currentTime = ((playTime % nextEl.duration) + nextEl.duration) % nextEl.duration;
        }
      };
      nextEl.addEventListener('loadedmetadata', seekOnce, { once: true });
    }
    if (prevEl && prevEl !== nextEl) {
      prevEl.classList.remove('active');
      prevEl.pause();
    }
    nextEl.classList.add('active');
    if (playing) nextEl.play().catch(() => {});
  } else {
    for (let i = 0; i < orbitElements.length; i++) {
      orbitElements[i].classList.toggle('active', i === idx);
    }
  }

  updateOrbitHudAndBadge();
  if (syncWeb) {
    setWebCameraAzimuth(unityAzimuthDeg);
  }
  if (stageMode === 'swipe') {
    syncSwipeMedia();
    renderSwipeWebFrame();
  }
}

function selectOrbitAngle(deg, { syncWeb = false } = {}) {
  unityAzimuthDeg = wrap360(deg);
  if (!isOrbitCapture(currentCapture)) return;
  const idx = findNearestAngleIndex(currentCapture.angles, unityAzimuthDeg);
  if (idx !== unityOrbitIndex) {
    selectOrbitIndex(idx, { syncWeb });
  } else if (syncWeb) {
    setWebCameraAzimuth(unityAzimuthDeg);
  }
}

function displayUnityCapture(meta, { autoSwitchStage = true } = {}) {
  currentCapture = meta;
  clearOrbitPool();
  const empty = $('#unity-empty');
  const wrap = $('#unity-media-wrap');
  const turn = $('#unity-turnaround');
  const pool = $('#unity-orbit-pool');
  const img = $('#unity-img');
  const vid = $('#unity-video');

  empty.hidden = true;
  wrap.hidden = true;
  turn.hidden = true;
  pool.hidden = true;
  img.hidden = true;
  vid.hidden = true;
  vid.pause();

  unityZoom = 1.0;
  unityPanX = 0;
  unityPanY = 0;
  applyUnityZoomPan();

  if (isOrbitCapture(meta)) {
    const angles = meta.angles;
    for (const ang of angles) {
      if (meta.mode === 'orbit360') {
        const v = document.createElement('video');
        v.playsInline = true;
        v.muted = true;
        v.loop = meta.loop !== false;
        v.preload = 'auto';
        v.src = ang.url;
        v.dataset.azimuth = String(ang.azimuthDeg);
        pool.append(v);
        orbitElements.push(v);
      } else {
        const im = document.createElement('img');
        im.src = ang.url;
        im.alt = `${meta.action} — ${ang.label}`;
        im.dataset.azimuth = String(ang.azimuthDeg);
        pool.append(im);
        orbitElements.push(im);
      }
    }
    pool.hidden = false;
    wrap.hidden = false;
    const initIdx = findNearestAngleIndex(angles, unityAzimuthDeg);
    unityOrbitIndex = -1;
    if (meta.mode === 'orbit360') {
      playTime = 0;
      poseCurrent();
    }
    selectOrbitIndex(initIdx, { syncWeb: false });
  } else if (meta.mode === 'turnaround') {
    turn.replaceChildren();
    for (const ang of meta.angles || []) {
      const cell = document.createElement('div');
      cell.className = 'turnaround-cell';
      const im = document.createElement('img');
      im.src = ang.url;
      im.alt = `${meta.action} — ${ang.label}`;
      const lbl = document.createElement('span');
      lbl.textContent = ang.label;
      cell.append(im, lbl);
      turn.append(cell);
    }
    turn.hidden = false;
    $('#unity-meta-badge').textContent = `Unity 4-Angle · ${meta.width}×${meta.height} (${meta.msaa}× MSAA) · ${meta.action}`;
    updateOrbitHudAndBadge();
  } else if (meta.mode === 'video') {
    vid.src = meta.url;
    vid.loop = meta.loop !== false;
    vid.playbackRate = speed;
    vid.currentTime = 0;
    vid.hidden = false;
    wrap.hidden = false;
    playTime = 0;
    poseCurrent();
    if (playing) vid.play().catch(() => {});
    const mb = ((meta.bytes || 0) / (1024 * 1024)).toFixed(2);
    $('#unity-meta-badge').textContent = `Unity MP4 · ${meta.width}×${meta.height} @ ${meta.fps}fps (${meta.msaa}× MSAA) · ${meta.action} · ${mb} MB`;
    updateOrbitHudAndBadge();
  } else {
    img.src = meta.url;
    img.hidden = false;
    wrap.hidden = false;
    const mb = ((meta.bytes || 0) / (1024 * 1024)).toFixed(2);
    $('#unity-meta-badge').textContent = `Unity PNG · ${meta.width}×${meta.height} (${meta.msaa}× MSAA) · ${meta.action} @ ${Number(meta.sampleTime || 0).toFixed(2)}s · ${mb} MB`;
    updateOrbitHudAndBadge();
  }

  $('#unity-download').disabled = false;
  if (autoSwitchStage && stageMode === 'web') setStageMode('split');
  if (stageMode === 'swipe') syncSwipeMedia();
  renderCacheList();
}

function buildCapturePayload(requestedMode) {
  const resStr = $('#unity-res').value || '2160x2160';
  const [wStr, hStr] = resStr.split('x');
  let width = Number(wStr) || 2160;
  let height = Number(hStr) || 2160;
  const camSel = $('#unity-cam').value || 'orbit360';
  const act = getActionById(actionId);
  let mode = requestedMode;
  let orbitSteps;

  if (camSel === 'orbit360') {
    mode = requestedMode === 'video' ? 'orbit360' : 'orbit360-still';
    orbitSteps = requestedMode === 'video' ? (act.duration <= 2.2 ? 12 : 8) : 12;
  } else if (requestedMode === 'still' && camSel === 'turnaround') {
    mode = 'turnaround';
  }

  if ((mode === 'video' || mode === 'orbit360') && (width > 3840 || height > 2160)) {
    // Cap video at browser-safe 4K square 2160x2160 when 4096x4096 Ultra PNG is selected.
    width = 2160;
    height = 2160;
  }

  let cameraPayload;
  if (camSel === 'match' && mode !== 'turnaround' && mode !== 'orbit360' && mode !== 'orbit360-still') {
    const relPos = camera.position.clone().sub(rig.root.position);
    const relTgt = controls.target.clone().sub(rig.root.position);
    cameraPayload = {
      mode: 'exact',
      fov: camera.fov,
      threePosition: [relPos.x, relPos.y, relPos.z],
      threeTarget: [relTgt.x, relTgt.y, relTgt.z],
    };
  } else {
    const deg = (camSel === 'turnaround' || camSel === 'match' || camSel === 'orbit360') ? 37 : Number(camSel);
    cameraPayload = { mode: 'angle', azimuthDeg: deg, fov: 32 };
  }

  return {
    mode,
    width,
    height,
    ...(orbitSteps ? { orbitSteps } : {}),
    fps: Number($('#unity-fps').value) || 30,
    crf: 14,
    msaa: 8,
    spec: { ...spec },
    action: actionId,
    handSuffix,
    showEquipment: Boolean($('#equipment').checked),
    sampleTime: playTime,
    camera: cameraPayload,
  };
}

function setCaptureBusy(busy, message = '', pct = 0) {
  capturing = busy;
  $('#unity-capture-still').disabled = busy || !unityStatus?.ready;
  $('#unity-capture-video').disabled = busy || !unityStatus?.ready || !unityStatus?.ffmpegAvailable;
  const upg = $('#unity-upgrade-orbit');
  if (upg) upg.disabled = busy || !unityStatus?.ready || !unityStatus?.ffmpegAvailable;
  $('#unity-progress-wrap').hidden = !busy && !message;
  if (busy) {
    $('#unity-progress').value = Math.max(0, Math.min(1, pct));
    $('#unity-progress-text').textContent = message;
  } else if (message) {
    $('#unity-progress').value = 1;
    $('#unity-progress-text').textContent = message;
  }
}

async function triggerUnityCapture(mode, overrides = {}) {
  if (capturing) return null;
  const payload = { ...buildCapturePayload(mode), ...overrides };
  setCaptureBusy(true, `Submitting ${payload.mode} (${payload.width}×${payload.height}) to Unity…`, 0.05);
  try {
    const res = await fetch('./api/unity/capture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const job = await res.json();
    if (!res.ok) throw new Error(job.error || `HTTP ${res.status}`);

    if (job.status === 'done' && job.result) {
      displayUnityCapture(job.result);
      setCaptureBusy(false, job.cached ? '⚡ Loaded instantly from cache' : 'Capture complete');
      await refreshUnityCache();
      return job.result;
    }

    // Poll job progress until complete
    while (true) {
      await new Promise(r => setTimeout(r, 350));
      const jr = await fetch(`./api/unity/job/${encodeURIComponent(job.id)}`);
      const state = await jr.json();
      if (!jr.ok) throw new Error(state.error || `Poll failed (${jr.status})`);
      const p = state.progress || {};
      const frac = p.total > 0 ? p.current / p.total : 0.1;
      setCaptureBusy(true, p.message || `Unity ${state.status}…`, frac);
      if (state.status === 'done') {
        displayUnityCapture(state.result);
        setCaptureBusy(false, `✓ Captured in ${((state.result.elapsedMs || 0) / 1000).toFixed(1)}s`);
        await refreshUnityCache();
        return state.result;
      }
      if (state.status === 'error') {
        throw new Error(state.error || 'Unity capture failed');
      }
    }
  } catch (err) {
    setCaptureBusy(false, `Capture error: ${err.message}`);
    console.error('[unity-capture]', err);
    return null;
  }
}

function renderCacheList() {
  const host = $('#unity-cache-list');
  $('#unity-cache-count').textContent = String(cachedCaptures.length);
  if (!cachedCaptures.length) {
    host.innerHTML = '<p class="note">No cached Unity captures yet.</p>';
    return;
  }
  host.replaceChildren();
  for (const item of cachedCaptures.slice(0, 40)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cache-item' + (currentCapture?.key === item.key ? ' active' : '');
    const who = item.spec?.type === 'staff'
      ? `Staff · ${item.spec.city} ${item.spec.role} (${item.spec.body})`
      : `Pax · ${item.spec?.body} · ${item.spec?.outfitId}`;
    const tag = item.mode === 'orbit360'
      ? `360° MP4 (${item.angles?.length || 8}×)`
      : item.mode === 'orbit360-still'
        ? `360° PNG (${item.angles?.length || 12}×)`
        : item.mode === 'video'
          ? `MP4 ${item.fps}fps`
          : item.mode === 'turnaround'
            ? '4-Angle'
            : 'PNG';
    btn.innerHTML = `<strong>${item.action} · ${tag} · ${item.width}×${item.height}</strong><span>${who}</span>`;
    btn.onclick = () => adoptCapturedItem(item, { switchStage: true, syncCamera: true });
    host.appendChild(btn);
  }
}

async function refreshUnityStatus() {
  const pill = $('#unity-status-pill');
  try {
    const res = await fetch('./api/unity/status');
    if (!res.ok) throw new Error('API unavailable');
    unityStatus = await res.json();
    if (unityStatus.liveEditor) {
      pill.textContent = '● Unity Editor ready';
      pill.className = 'status-pill ready';
    } else if (unityStatus.batchAvailable) {
      pill.textContent = '◐ Unity Batch ready';
      pill.className = 'status-pill batch';
    } else {
      pill.textContent = '○ Unity not found';
      pill.className = 'status-pill offline';
    }
    $('#unity-capture-still').disabled = !unityStatus.ready;
    $('#unity-capture-video').disabled = !unityStatus.ready || !unityStatus.ffmpegAvailable;
    const upg = $('#unity-upgrade-orbit');
    if (upg) upg.disabled = !unityStatus.ready || !unityStatus.ffmpegAvailable;
  } catch {
    unityStatus = { ready: false, liveEditor: false, batchAvailable: false, ffmpegAvailable: false };
    pill.textContent = '○ Dev server API off';
    pill.className = 'status-pill offline';
    $('#unity-capture-still').disabled = true;
    $('#unity-capture-video').disabled = true;
    const upg = $('#unity-upgrade-orbit');
    if (upg) upg.disabled = true;
  }
}

async function refreshUnityCache() {
  try {
    const res = await fetch('./api/unity/cache');
    if (!res.ok) return;
    const data = await res.json();
    cachedCaptures = data.items || [];
    syncUiFromSpec();
    renderCacheList();
    if (!initialAutoLoaded && cachedCaptures.length > 0) {
      initialAutoLoaded = true;
      // Prefer a pre-captured 360° orbit Walk animation on initial load so users can drag 360° immediately!
      const match = resolveFilteredCapture(cachedCaptures, c => isOrbitCapture(c) && c.action === 'Walk' && c.spec?.type === 'passenger', spec, 'Walk')
        ?? resolveFilteredCapture(cachedCaptures, c => isOrbitCapture(c), spec, actionId)
        ?? findBestCapture(cachedCaptures, spec, actionId, handSuffix)
        ?? resolveFilteredCapture(cachedCaptures, c => c.action === 'Walk' && c.spec?.type === 'passenger', spec, 'Walk')
        ?? cachedCaptures[0];
      if (match) {
        await adoptCapturedItem(match, { switchStage: true, syncCamera: true });
      }
    }
  } catch {
    // ignore when served statically without Vite middleware
  }
}

// 360° Orbit + Zoom + 2D Pan on Unity pane:
// - Left-drag on 360° orbit captures rotates 360° around the model (synced with WebGL)
// - Right-drag or Shift+Left-drag (or Left-drag on single-angle captures) pans 2D
// - Scroll zooms toward cursor; double-click resets zoom & pan
const unityWrap = $('#unity-media-wrap');
let unityDragMode = null; // 'orbit' | 'pan' | null
let uLastX = 0;
let uLastY = 0;
let orbitStartX = 0;
let orbitStartAzimuth = 0;

unityWrap.addEventListener('dragstart', e => e.preventDefault());
unityWrap.addEventListener('contextmenu', e => e.preventDefault());

unityWrap.addEventListener('wheel', e => {
  e.preventDefault();
  const rect = unityWrap.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const prev = unityZoom;
  const next = Math.max(1, Math.min(6, prev * Math.exp(-e.deltaY * 0.0018)));
  const cx = e.clientX - (rect.left + rect.width * 0.5);
  const cy = e.clientY - (rect.top + rect.height * 0.5);
  if (next > 1.001) {
    const ratio = next / prev;
    unityPanX = cx - (cx - unityPanX) * ratio;
    unityPanY = cy - (cy - unityPanY) * ratio;
  } else {
    unityPanX = 0;
    unityPanY = 0;
  }
  unityZoom = next;
  applyUnityZoomPan();
}, { passive: false });

unityWrap.addEventListener('pointerdown', e => {
  if (e.button !== 0 && e.button !== 2) return;
  e.preventDefault();
  const wantPan = e.button === 2 || e.shiftKey || !isOrbitCapture(currentCapture);
  unityDragMode = wantPan ? 'pan' : 'orbit';
  uLastX = e.clientX;
  uLastY = e.clientY;
  orbitStartX = e.clientX;
  orbitStartAzimuth = unityAzimuthDeg;
  unityWrap.classList.toggle('panning', wantPan);
  unityWrap.classList.toggle('orbiting', !wantPan);
  try { unityWrap.setPointerCapture(e.pointerId); } catch {}
});

unityWrap.addEventListener('pointermove', e => {
  if (!unityDragMode) return;
  if (unityDragMode === 'orbit') {
    const rect = unityWrap.getBoundingClientRect();
    const degPerPx = 360 / Math.max(260, rect.width * 0.85);
    const dx = e.clientX - orbitStartX;
    selectOrbitAngle(orbitStartAzimuth - dx * degPerPx, { syncWeb: true });
  } else {
    unityPanX += e.clientX - uLastX;
    unityPanY += e.clientY - uLastY;
    uLastX = e.clientX;
    uLastY = e.clientY;
    applyUnityZoomPan();
  }
});

const endUnityDrag = e => {
  if (!unityDragMode) return;
  unityDragMode = null;
  unityWrap.classList.remove('panning', 'orbiting');
  if (e?.pointerId != null) {
    try { unityWrap.releasePointerCapture(e.pointerId); } catch {}
  }
};
unityWrap.addEventListener('pointerup', endUnityDrag);
unityWrap.addEventListener('pointercancel', endUnityDrag);
unityWrap.addEventListener('lostpointercapture', endUnityDrag);

unityWrap.addEventListener('dblclick', () => {
  unityZoom = 1.0;
  unityPanX = 0;
  unityPanY = 0;
  applyUnityZoomPan();
});

// Bi-directional WebGL -> Unity 360° orbit sync
controls.addEventListener('change', () => {
  if (syncingOrbit || unityDragMode === 'orbit' || !isOrbitCapture(currentCapture)) return;
  selectOrbitAngle(azimuthFromWebCamera(), { syncWeb: false });
});

// Swipe drag handling
const swipeWrap = $('#swipe-canvas-wrap');
let swiping = false;
swipeWrap.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  swiping = true;
  swipeWrap.setPointerCapture(e.pointerId);
  const rect = swipeWrap.getBoundingClientRect();
  applySwipeSplit(((e.clientX - rect.left) / rect.width) * 100);
});
swipeWrap.addEventListener('pointermove', e => {
  if (!swiping) return;
  const rect = swipeWrap.getBoundingClientRect();
  applySwipeSplit(((e.clientX - rect.left) / rect.width) * 100);
});
swipeWrap.addEventListener('pointerup', () => { swiping = false; });
swipeWrap.addEventListener('pointercancel', () => { swiping = false; });

// ------------------------------------------------------------------ Wire up controls

populateStaticControls();

$('#unity-only-filter').onchange = async e => {
  unityOnlyFilter = e.target.checked;
  if (isFilterActive()) {
    const match = findBestCapture(cachedCaptures, spec, actionId, handSuffix)
      ?? resolveFilteredCapture(cachedCaptures, () => true, spec, actionId);
    if (match) {
      await adoptCapturedItem(match, { switchStage: false, syncCamera: true });
      return;
    }
  }
  syncUiFromSpec();
};

$('#person-type').onchange = async e => {
  const nextType = e.target.value;
  if (isFilterActive()) {
    const match = resolveFilteredCapture(cachedCaptures, c => c.spec?.type === nextType, { ...spec, type: nextType }, actionId);
    if (match) {
      await adoptCapturedItem(match, { switchStage: false, syncCamera: true });
      return;
    }
  }
  if (nextType === 'staff') {
    spec = generateAnimePerson(manifest, {
      type: 'staff',
      seed: ++seedCounter,
      city: spec.city ?? 'guangzhou',
      role: spec.role ?? 'security',
    });
  } else {
    spec = generateAnimePerson(manifest, {
      type: 'passenger',
      seed: ++seedCounter,
    });
  }
  applyCurrentSpec();
};

$('#randomize').onclick = async () => {
  if (isFilterActive()) {
    const pool = cachedCaptures.filter(c => c.spec?.type === spec.type && c.key !== currentCapture?.key);
    const choices = pool.length ? pool : cachedCaptures;
    if (choices.length) {
      seedCounter++;
      const pick = choices[Math.floor(Math.random() * choices.length)];
      await adoptCapturedItem(pick, { switchStage: false, syncCamera: true });
      return;
    }
  }
  spec = generateAnimePerson(manifest, {
    type: spec.type,
    seed: ++seedCounter,
    city: spec.type === 'staff' ? spec.city : undefined,
  });
  applyCurrentSpec();
};

$('#body').onchange = async e => {
  const nextBody = e.target.value;
  if (isFilterActive()) {
    const match = resolveFilteredCapture(
      cachedCaptures,
      c => c.spec?.type === spec.type && c.spec?.body === nextBody,
      { ...spec, body: nextBody },
      actionId
    );
    if (match) {
      await adoptCapturedItem(match, { switchStage: false, syncCamera: true });
      return;
    }
  }
  if (spec.type === 'passenger') {
    const eligible = eligibleOutfitsForBody(manifest, nextBody);
    const outfit = eligible.find(o => o.id === spec.outfitId) ?? eligible[0];
    const isChild = nextBody === 'boy' || nextBody === 'girl';
    spec = {
      ...spec,
      body: nextBody,
      outfitId: outfit.id,
      bagId: outfit.supportsBags ? spec.bagId : 'none',
      bagColorHex: outfit.bagColorHex,
      hatCompressed: Boolean(outfit.hasHat),
      hairColor: isChild ? 'black' : spec.hairColor,
    };
  } else {
    spec = { ...spec, body: nextBody };
  }
  applyCurrentSpec();
};

$('#haircut').onchange = async e => {
  const nextCut = Number(e.target.value);
  if (isFilterActive()) {
    const match = resolveFilteredCapture(
      cachedCaptures,
      c => c.spec?.type === spec.type && c.spec?.body === spec.body && Number(c.spec?.cutIndex) === nextCut,
      { ...spec, cutIndex: nextCut },
      actionId
    );
    if (match) {
      await adoptCapturedItem(match, { switchStage: false, syncCamera: true });
      return;
    }
  }
  spec = { ...spec, cutIndex: nextCut };
  applyCurrentSpec();
};

$('#outfit').onchange = async e => {
  const nextOutfit = e.target.value;
  if (isFilterActive()) {
    const match = resolveFilteredCapture(
      cachedCaptures,
      c => c.spec?.type === 'passenger' && c.spec?.body === spec.body && c.spec?.outfitId === nextOutfit,
      { ...spec, outfitId: nextOutfit },
      actionId
    );
    if (match) {
      await adoptCapturedItem(match, { switchStage: false, syncCamera: true });
      return;
    }
  }
  const outfit = manifest.outfitDefs.find(o => o.id === nextOutfit);
  spec = {
    ...spec,
    outfitId: nextOutfit,
    bagColorHex: outfit?.bagColorHex ?? '#ffffff',
    hatCompressed: Boolean(outfit?.hasHat),
    bagId: outfit?.supportsBags ? spec.bagId : 'none',
  };
  applyCurrentSpec();
};

$('#bag').onchange = async e => {
  const nextBag = e.target.value;
  if (isFilterActive()) {
    const match = resolveFilteredCapture(
      cachedCaptures,
      c => c.spec?.type === 'passenger' && c.spec?.body === spec.body && c.spec?.outfitId === spec.outfitId && (c.spec?.bagId || 'none') === nextBag,
      { ...spec, bagId: nextBag },
      actionId
    );
    if (match) {
      await adoptCapturedItem(match, { switchStage: false, syncCamera: true });
      return;
    }
  }
  spec = { ...spec, bagId: nextBag };
  applyCurrentSpec();
};

$('#city').onchange = async e => {
  const nextCity = e.target.value;
  if (isFilterActive()) {
    const match = resolveFilteredCapture(
      cachedCaptures,
      c => c.spec?.type === 'staff' && c.spec?.city === nextCity,
      { ...spec, city: nextCity },
      actionId
    );
    if (match) {
      await adoptCapturedItem(match, { switchStage: false, syncCamera: true });
      return;
    }
  }
  spec = { ...spec, city: nextCity };
  applyCurrentSpec();
};

$('#role').onchange = async e => {
  const nextRole = e.target.value;
  if (isFilterActive()) {
    const match = resolveFilteredCapture(
      cachedCaptures,
      c => c.spec?.type === 'staff' && c.spec?.role === nextRole,
      { ...spec, role: nextRole },
      actionId
    );
    if (match) {
      await adoptCapturedItem(match, { switchStage: false, syncCamera: true });
      return;
    }
  }
  spec = { ...spec, role: nextRole };
  applyCurrentSpec();
};

$('#motion').onchange = async e => {
  const nextAction = e.target.value;
  if (isFilterActive()) {
    const match = resolveFilteredCapture(
      cachedCaptures,
      c => c.action === nextAction,
      spec,
      nextAction
    );
    if (match) {
      await adoptCapturedItem(match, { switchStage: false, syncCamera: true });
      return;
    }
  }
  setAction(nextAction, true);
  autoMatchUnityCapture({ switchStage: false, syncCamera: false });
};
$('#hand-mode').onchange = e => {
  handSuffix = e.target.value;
  poseCurrent();
  autoMatchUnityCapture({ switchStage: false, syncCamera: false });
};

function syncUnityVideos(seekTime = null) {
  const targets = [$('#unity-video'), $('#swipe-unity-video')];
  if (currentCapture?.mode === 'orbit360' && orbitElements[unityOrbitIndex]) {
    targets.push(orbitElements[unityOrbitIndex]);
  }
  for (const vid of targets) {
    if (!vid || vid.tagName !== 'VIDEO' || vid.hidden || !vid.src) continue;
    vid.playbackRate = speed;
    if (seekTime !== null && Number.isFinite(vid.duration) && vid.duration > 0) {
      vid.currentTime = Math.max(0, Math.min(vid.duration - 0.001, seekTime));
    }
    if (playing) vid.play().catch(() => {});
    else vid.pause();
  }
}

$('#timeline').oninput = e => {
  playing = false;
  $('#play').textContent = 'Play / 播放';
  playTime = Number(e.target.value);
  poseCurrent();
  syncUnityVideos(playTime);
};
$('#speed').oninput = e => {
  speed = Number(e.target.value);
  syncUnityVideos();
};
$('#play').onclick = () => {
  playing = !playing;
  $('#play').textContent = playing ? 'Pause / 暂停' : 'Play / 播放';
  syncUnityVideos();
};
$('#reset').onclick = () => {
  playTime = 0;
  poseCurrent();
  syncUnityVideos(0);
};
$('#equipment').onchange = () => poseCurrent();
$('#outline').onchange = e => rig.setShowOutline(e.target.checked);
$('#rig').onchange = e => rig.setShowSkeleton(e.target.checked);

for (const btn of document.querySelectorAll('[data-angle]')) {
  btn.onclick = () => {
    const a = Number(btn.dataset.angle);
    const r = 4.2;
    const h = (rig.bodyDef?.baseHeightMetres ?? 1.65) * 0.56;
    const center = rig.root.position.clone().add(new T.Vector3(0, h, 0));
    syncingOrbit = true;
    camera.position.copy(center).add(new T.Vector3(Math.sin(a) * r, 0.55, Math.cos(a) * r));
    controls.target.copy(center);
    controls.update();
    syncingOrbit = false;
    if (isOrbitCapture(currentCapture)) {
      selectOrbitAngle((a * 180) / Math.PI, { syncWeb: false });
    }
  };
}

$('#unity-orbit-prev').onclick = () => {
  if (!isOrbitCapture(currentCapture)) return;
  const count = currentCapture.angles.length;
  const nextIdx = (unityOrbitIndex - 1 + count) % count;
  unityAzimuthDeg = wrap360(currentCapture.angles[nextIdx].azimuthDeg);
  selectOrbitIndex(nextIdx, { syncWeb: true });
};
$('#unity-orbit-next').onclick = () => {
  if (!isOrbitCapture(currentCapture)) return;
  const count = currentCapture.angles.length;
  const nextIdx = (unityOrbitIndex + 1) % count;
  unityAzimuthDeg = wrap360(currentCapture.angles[nextIdx].azimuthDeg);
  selectOrbitIndex(nextIdx, { syncWeb: true });
};
for (const btn of document.querySelectorAll('[data-uorbit]')) {
  btn.onclick = () => {
    if (!isOrbitCapture(currentCapture)) return;
    const deg = Number(btn.dataset.uorbit);
    selectOrbitAngle(deg, { syncWeb: true });
  };
}
$('#unity-upgrade-orbit').onclick = () => {
  $('#unity-cam').value = 'orbit360';
  const reqMode = currentCapture?.mode === 'still' ? 'still' : 'video';
  triggerUnityCapture(reqMode);
};

for (const btn of document.querySelectorAll('[data-stage-mode]')) {
  btn.onclick = () => setStageMode(btn.dataset.stageMode);
}
for (const btn of document.querySelectorAll('[data-uzoom]')) {
  btn.onclick = () => {
    unityZoom = Number(btn.dataset.uzoom);
    if (unityZoom <= 1.01) { unityPanX = 0; unityPanY = 0; }
    applyUnityZoomPan();
  };
}
$('#swipe-range').oninput = e => applySwipeSplit(e.target.value);

$('#unity-capture-still').onclick = () => triggerUnityCapture('still');
$('#unity-capture-video').onclick = () => triggerUnityCapture('video');

$('#unity-download').onclick = () => {
  if (!currentCapture) return;
  let url = currentCapture.url;
  let suffix = '';
  if (isOrbitCapture(currentCapture)) {
    const ang = currentCapture.angles?.[unityOrbitIndex];
    url = ang?.url;
    suffix = ang ? `_${ang.id}` : '';
  } else if (currentCapture.mode === 'turnaround') {
    url = currentCapture.angles?.[0]?.url;
  }
  if (!url) return;
  const a = document.createElement('a');
  a.href = url;
  const ext = (currentCapture.mode === 'video' || currentCapture.mode === 'orbit360') ? 'mp4' : 'png';
  a.download = `${currentCapture.key}${suffix}.${ext}`;
  a.click();
};

$('#download').onclick = async () => {
  const btn = $('#download');
  btn.disabled = true;
  const wasPlaying = playing;
  playing = false;
  try {
    const exportScene = rig.buildGltfExportScene();
    if (!exportScene) throw new Error('Character not ready');
    const data = await new GLTFExporter().parseAsync(exportScene, { binary: true, onlyVisible: true });
    const url = URL.createObjectURL(new Blob([data], { type: 'model/gltf-binary' }));
    const a = document.createElement('a');
    a.href = url;
    const stem = spec.type === 'staff'
      ? `anime-staff-${spec.city}-${spec.role}-${spec.body}`
      : `anime-passenger-${spec.body}-${spec.outfitId}-${spec.bagId}-${spec.hairColor}`;
    a.download = `${stem}.glb`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    $('#status').textContent = `GLB exported · ${stem}.glb`;
  } catch (err) {
    $('#status').textContent = 'Export failed: ' + err.message;
  } finally {
    btn.disabled = false;
    playing = wasPlaying;
  }
};

allControls.forEach(el => { el.disabled = false; });
$('#unity-download').disabled = true;
applySwipeSplit(50);
await applyCurrentSpec();
refreshUnityStatus();
refreshUnityCache();

let last = performance.now();
renderer.setAnimationLoop(now => {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  const activeUnityVideo = getActiveUnityVideo();
  const isVideoCap = currentCapture?.mode === 'video' || currentCapture?.mode === 'orbit360';
  const videoSynced = Boolean(
    isVideoCap &&
    currentCapture?.action === actionId &&
    activeUnityVideo &&
    !activeUnityVideo.hidden &&
    activeUnityVideo.readyState >= 2 &&
    !activeUnityVideo.paused
  );
  if (videoSynced) {
    playTime = activeUnityVideo.currentTime;
    poseCurrent();
  } else if (playing && !document.hidden) {
    playTime += dt * speed;
    poseCurrent();
  }
  controls.update();
  renderer.render(scene, camera);
  if (stageMode === 'swipe') renderSwipeWebFrame();
});

window.__animePeople = {
  ready: true,
  manifest,
  actions: ALL_ACTIONS,
  store,
  rig,
  scene,
  camera,
  renderer,
  controls,
  equipment,
  get spec() { return spec; },
  get currentCapture() { return currentCapture; },
  get unityStatus() { return unityStatus; },
  get unityAzimuthDeg() { return unityAzimuthDeg; },
  get unityOrbitIndex() { return unityOrbitIndex; },
  setUnityOrbitAngle(deg, syncWeb = true) { selectOrbitAngle(deg, { syncWeb }); },
  orbitStep(delta) {
    if (!isOrbitCapture(currentCapture)) return;
    const count = currentCapture.angles.length;
    const nextIdx = (unityOrbitIndex + delta + count) % count;
    unityAzimuthDeg = wrap360(currentCapture.angles[nextIdx].azimuthDeg);
    selectOrbitIndex(nextIdx, { syncWeb: true });
  },
  async setSpec(next) {
    spec = { ...spec, ...next };
    await applyCurrentSpec();
    return spec;
  },
  randomize(opts = {}) {
    spec = generateAnimePerson(manifest, { type: spec.type, seed: ++seedCounter, ...opts });
    return applyCurrentSpec();
  },
  selectAction(id, hand = '') {
    handSuffix = hand;
    setAction(id, false);
  },
  setTime(t) {
    playing = false;
    playTime = Number(t);
    poseCurrent();
    syncUnityVideos(playTime);
  },
  get unityOnlyFilter() { return unityOnlyFilter; },
  setUnityOnlyFilter(v) {
    unityOnlyFilter = Boolean(v);
    $('#unity-only-filter').checked = unityOnlyFilter;
    $('#unity-only-filter').dispatchEvent(new Event('change'));
  },
  setStageMode,
  captureUnity: triggerUnityCapture,
  refreshUnityStatus,
  refreshUnityCache,
};
