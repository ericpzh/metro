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

const $ = s => document.querySelector(s);
const view = $('#view');

// Scene setup matching soft-human.html's clean daylight studio
const scene = new T.Scene();
scene.background = new T.Color('#cadbd8');
scene.fog = new T.Fog('#cadbd8', 8, 18);

const camera = new T.PerspectiveCamera(35, 1, 0.01, 45);
camera.position.set(2.3, 1.85, 4.1);

const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
renderer.setClearColor('#cadbd8');
view.prepend(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.92, 0);
controls.minDistance = 1.6;
controls.maxDistance = 9.0;
controls.maxPolarAngle = Math.PI * 0.495;
controls.update();

scene.add(new T.HemisphereLight(0xf6fbff, 0x69796e, 2.5));
const keyLight = new T.DirectionalLight(0xfff4df, 3.2);
keyLight.position.set(-3, 5, 4);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.left = -3;
keyLight.shadow.camera.right = 3;
keyLight.shadow.camera.top = 3;
keyLight.shadow.camera.bottom = -3;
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

// Station action labels matching Unity's 46 clips
const BASE_ACTIONS = [
  { id: 'Walk', label: 'Medium walk / 行走', hasHands: false },
  { id: 'WalkSlow', label: 'Slow walk / 慢走', hasHands: false },
  { id: 'WalkFast', label: 'Fast walk / 快走', hasHands: false },
  { id: 'Idle', label: 'Idle / 站立', hasHands: false },
  { id: 'Sit', label: 'Sit on bench / 候车落座', hasHands: true, equip: 'sit' },
  { id: 'Shop', label: 'Browse shelf / 逛店选购', hasHands: true, equip: 'shop' },
  { id: 'Ticket', label: 'Ticket machine / 购票机', hasHands: true, equip: 'ticket' },
  { id: 'Vending', label: 'Vending machine / 自动售货机', hasHands: true, equip: 'vending' },
  { id: 'QR', label: 'QR gate / 扫码进闸', hasHands: true, equip: 'qr' },
  { id: 'Card', label: 'Card gate / 刷卡进闸', hasHands: true, equip: 'card' },
  { id: 'Escalator', label: 'Ride escalator (right) / 扶梯右手', hasHands: true, equip: 'escalator' },
  { id: 'EscalatorLeft', label: 'Ride escalator (left) / 扶梯左手', hasHands: true, equip: 'escalator-left' },
  { id: 'Lift', label: 'Elevator / 乘电梯', hasHands: true, equip: 'lift' },
  { id: 'Toilet', label: 'Restroom / 如厕', hasHands: true, equip: 'toilet' },
  { id: 'Wash', label: 'Wash hands / 洗手', hasHands: true, equip: 'wash' },
  { id: 'Door', label: 'Open door / 推门', hasHands: true, equip: 'door' },
  { id: 'Wait', label: 'Wait / 站立等候', hasHands: true },
  { id: 'Queue', label: 'Queue at PSD / 排队候车', hasHands: true, equip: 'queue' },
  { id: 'OfficeTyping', label: 'Staff typing (desk) / 办公打字', hasHands: false, baseClip: 'Sit', duration: 8 },
];

const HAND_MODES = [
  { suffix: '', label: 'Default / 默认' },
  { suffix: '_Right', label: 'Right hand / 右手' },
  { suffix: '_Left', label: 'Left hand / 左手' },
];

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

function currentClipName() {
  const act = BASE_ACTIONS.find(a => a.id === actionId) ?? BASE_ACTIONS[0];
  if (act.baseClip) return act.baseClip;
  if (!act.hasHands) return act.id;
  // When Default handedness is selected on equipment with a fixed contact side,
  // pick the matching single-hand base clip so the opposite arm stays relaxed at her side.
  let effectiveHand = handSuffix;
  if (!effectiveHand && $('#equipment')?.checked) {
    if (act.id === 'Vending' || act.id === 'Ticket' || act.id === 'QR' || act.id === 'Card') {
      effectiveHand = '_Right';
    } else if (act.id === 'Lift') {
      effectiveHand = '_Left';
    }
  }
  const candidate = `${act.id}${effectiveHand}`;
  if (rig.clipMap.has(candidate)) return candidate;
  if (rig.clipMap.has(act.id)) return act.id;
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
    btn.onclick = () => {
      if (spec.type === 'staff') return;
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
  $('#motion').replaceChildren(...BASE_ACTIONS.map(a => new Option(a.label, a.id)));
  $('#hand-mode').replaceChildren(...HAND_MODES.map(h => new Option(h.label, h.suffix)));
  buildHairSwatches();
}

function syncUiFromSpec() {
  const isStaff = spec.type === 'staff';
  $('#person-type').value = spec.type;
  $('#passenger-controls').hidden = isStaff;
  $('#staff-controls').hidden = !isStaff;

  const allowedBodies = isStaff
    ? manifest.bodies.filter(b => !b.isChild)
    : manifest.bodies;
  $('#body').replaceChildren(...allowedBodies.map(b => new Option(b.label, b.key)));
  $('#body').value = spec.body;

  // Hairstyles
  const labels = hairLabelsForBody(manifest, spec.body);
  let allowedCuts = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  if (isStaff) {
    const info = manifest.staffCities[spec.city]?.[spec.role];
    allowedCuts = eligibleStaffCuts(manifest, spec.body, spec.role, Boolean(info?.hasHat));
  }
  $('#haircut').replaceChildren(...allowedCuts.map(i => new Option(labels[i], String(i))));
  if (!allowedCuts.includes(spec.cutIndex)) spec.cutIndex = allowedCuts[0];
  $('#haircut').value = String(spec.cutIndex);

  // Hair colour swatches (locked to black for staff)
  for (const btn of document.querySelectorAll('#hair-swatches .swatch')) {
    const key = btn.dataset.color;
    btn.classList.toggle('active', key === spec.hairColor);
    btn.disabled = isStaff && key !== 'black';
  }
  const swatch = hairColorByKey(manifest, spec.hairColor);
  $('#hair-color-label').textContent = isStaff ? 'Black (Staff 100% black)' : swatch.label;

  if (!isStaff) {
    const eligible = eligibleOutfitsForBody(manifest, spec.body);
    $('#outfit').replaceChildren(...eligible.map(o => {
      const tag = o.kind === 'streetwear' ? '[Street] ' : '';
      return new Option(`${tag}${o.label}`, o.id);
    }));
    if (!eligible.some(o => o.id === spec.outfitId)) spec.outfitId = eligible[0].id;
    $('#outfit').value = spec.outfitId;
    const outfitDef = eligible.find(o => o.id === spec.outfitId);
    spec.hatCompressed = Boolean(outfitDef?.hasHat);
    spec.bagColorHex = outfitDef?.bagColorHex ?? '#ffffff';
    $('#bag').disabled = !outfitDef?.supportsBags;
    $('#bag').value = outfitDef?.supportsBags ? spec.bagId : 'none';
  } else {
    $('#city').value = spec.city;
    $('#role').value = spec.role;
    const info = manifest.staffCities[spec.city]?.[spec.role];
    spec.hatCompressed = Boolean(info?.hasHat);
  }

  $('#motion').value = actionId;
  const act = BASE_ACTIONS.find(a => a.id === actionId) ?? BASE_ACTIONS[0];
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

async function applyCurrentSpec() {
  syncUiFromSpec();
  $('#status').textContent = 'Loading modular mesh & atlas…';
  try {
    await rig.applySpec(spec, scene);
    poseCurrent();
    const verts = (rig.bodyMesh?.geometry.attributes.position.count ?? 0)
      + (rig.hairMesh?.geometry.attributes.position.count ?? 0)
      + (rig.bagMesh?.geometry.attributes.position.count ?? 0);
    $('#status').textContent = `ORIGINAL_PROCEDURAL · ${rig.bones.length} bones · ${verts.toLocaleString()} verts · ${rig.bodyDef.baseHeightMetres.toFixed(2)} m`;
  } catch (err) {
    $('#status').textContent = 'Load failed: ' + err.message;
    console.error(err);
  }
}

function updateEquipment() {
  const act = BASE_ACTIONS.find(a => a.id === actionId);
  const showEquip = Boolean(act?.equip && $('#equipment').checked);
  equipment.root.visible = showEquip;
  if (!showEquip) return;
  const eqId = act.equip === 'escalator-left' ? 'escalator' : act.equip;
  equipment.root.scale.x = 1;
  equipment.select(eqId);
  equipment.root.scale.x = act.equip === 'escalator-left' ? -1 : 1;
  equipment.update(eqId, playTime, rig.root);
}

function poseCurrent() {
  const clipName = currentClipName();
  updateEquipment();
  const isTyping = actionId === 'OfficeTyping';
  let contact = null;
  if (isTyping) {
    rig.root.position.set(0, 0, 0);
    rig.root.rotation.set(0, 0, 0);
    contact = { mode: 'office-typing', time: playTime };
  } else {
    contact = resolveLabContact(actionId, playTime, rig, equipment, spec, handSuffix);
  }
  const sampleT = isTyping ? 5.0 : playTime;
  const state = rig.sampleClip(clipName, sampleT, contact);

  // Follow moving root cleanly on Escalator / QR / Card
  if (actionId === 'Escalator' || actionId === 'EscalatorLeft' || actionId === 'QR' || actionId === 'Card') {
    const delta = rig.root.position.clone().sub(previousRoot);
    camera.position.add(delta);
    controls.target.add(delta);
    controls.update();
  }
  previousRoot.copy(rig.root.position);

  const displayDuration = isTyping ? 8.0 : state.duration;
  const displayT = isTyping ? (((playTime % 8.0) + 8.0) % 8.0) : state.t;
  $('#timeline').max = displayDuration;
  $('#timeline').value = displayT;
  $('#phase').textContent = `${isTyping ? 'OfficeTyping' : clipName} · ${displayT.toFixed(2)} / ${displayDuration.toFixed(2)} s`;
}

function setAction(id, resetCamera = false) {
  actionId = id;
  playTime = 0;
  rig.root.position.set(0, 0, 0);
  previousRoot.set(0, 0, 0);
  syncUiFromSpec();
  poseCurrent();
  if (resetCamera) {
    const act = BASE_ACTIONS.find(a => a.id === id);
    const h = rig.bodyDef?.baseHeightMetres ?? 1.65;
    if (act?.equip) {
      camera.position.set(2.9, 2.0, -3.4);
      controls.target.set(0, h * 0.55, 0.3);
    } else {
      camera.position.set(2.3, 1.85, 4.1);
      controls.target.set(0, h * 0.55, 0);
    }
    controls.update();
  }
}

// Wire up controls
populateStaticControls();

$('#person-type').onchange = e => {
  const nextType = e.target.value;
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

$('#randomize').onclick = () => {
  spec = generateAnimePerson(manifest, {
    type: spec.type,
    seed: ++seedCounter,
    city: spec.type === 'staff' ? spec.city : undefined,
  });
  applyCurrentSpec();
};

$('#body').onchange = e => {
  const nextBody = e.target.value;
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

$('#haircut').onchange = e => {
  spec = { ...spec, cutIndex: Number(e.target.value) };
  applyCurrentSpec();
};

$('#outfit').onchange = e => {
  const outfit = manifest.outfitDefs.find(o => o.id === e.target.value);
  spec = {
    ...spec,
    outfitId: e.target.value,
    bagColorHex: outfit?.bagColorHex ?? '#ffffff',
    hatCompressed: Boolean(outfit?.hasHat),
    bagId: outfit?.supportsBags ? spec.bagId : 'none',
  };
  applyCurrentSpec();
};

$('#bag').onchange = e => {
  spec = { ...spec, bagId: e.target.value };
  applyCurrentSpec();
};

$('#city').onchange = e => {
  spec = { ...spec, city: e.target.value };
  applyCurrentSpec();
};

$('#role').onchange = e => {
  spec = { ...spec, role: e.target.value };
  applyCurrentSpec();
};

$('#motion').onchange = e => setAction(e.target.value, true);
$('#hand-mode').onchange = e => { handSuffix = e.target.value; poseCurrent(); };
$('#timeline').oninput = e => {
  playing = false;
  $('#play').textContent = 'Play / 播放';
  playTime = Number(e.target.value);
  poseCurrent();
};
$('#speed').oninput = e => { speed = Number(e.target.value); };
$('#play').onclick = () => {
  playing = !playing;
  $('#play').textContent = playing ? 'Pause / 暂停' : 'Play / 播放';
};
$('#reset').onclick = () => { playTime = 0; poseCurrent(); };
$('#equipment').onchange = () => poseCurrent();
$('#outline').onchange = e => rig.setShowOutline(e.target.checked);
$('#rig').onchange = e => rig.setShowSkeleton(e.target.checked);

for (const btn of document.querySelectorAll('[data-angle]')) {
  btn.onclick = () => {
    const a = Number(btn.dataset.angle);
    const r = 4.2;
    const h = (rig.bodyDef?.baseHeightMetres ?? 1.65) * 0.56;
    const center = rig.root.position.clone().add(new T.Vector3(0, h, 0));
    camera.position.copy(center).add(new T.Vector3(Math.sin(a) * r, 0.55, Math.cos(a) * r));
    controls.target.copy(center);
    controls.update();
  };
}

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
await applyCurrentSpec();

let last = performance.now();
renderer.setAnimationLoop(now => {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (playing && !document.hidden) {
    playTime += dt * speed;
    poseCurrent();
  }
  controls.update();
  renderer.render(scene, camera);
});

window.__animePeople = {
  ready: true,
  manifest,
  store,
  rig,
  scene,
  camera,
  renderer,
  controls,
  equipment,
  get spec() { return spec; },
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
  },
};
