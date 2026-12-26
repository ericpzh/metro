import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createInteractionEquipment } from '../interaction-equipment.js';
import {
  generateAnimePerson,
  eligibleOutfitsForBody,
  eligibleStaffCuts,
  hairLabelsForBody,
  hairColorByKey,
  outfitSupportsBags,
  outfitBagColorHex,
} from './generator.js';
import { AnimePeopleAssetStore, AnimeCharacterRig } from './loader.js';
import { createContactInkPass } from './material.js';
import { resolveLabContact } from './contact-rig.js';
import {
  ACTION_GROUPS,
  ALL_ACTIONS,
  HAND_MODES,
  getActionById,
  isMovingRootAction,
} from './actions.js';
import {
  createBlenderCompareBoard,
  resolveBlenderOverridesForSpec,
} from './blender-compare.js';
import { initStudioChrome, setText, t } from '../studio-i18n.js';

initStudioChrome('people');
function applyPeopleLocale() {
  setText('[data-page-view="studio"]', '3D 预览', 'Live 3D Studio');
  setText('[data-person-type="passenger"]', '乘客', 'Passenger');
  setText('[data-person-type="staff"]', '员工', 'Staff');
  setText('#randomize', '随机', 'Random');
  setText('label[for="body"]', '体型', 'Body');
  setText('label[for="outfit"]', '服装', 'Outfit');
  setText('label[for="bag"]', '包袋', 'Bag');
  setText('label[for="city"]', '城市', 'City');
  setText('label[for="role"]', '岗位', 'Role');
  setText('label[for="haircut"]', '发型', 'Hairstyle');
  setText('label[for="motion"]', '动作', 'Action');
  setText('label[for="hand-mode"]', '惯用手', 'Handedness');
  setText('[data-quick-action="Idle"]', '站立', 'Idle');
  setText('[data-quick-action="Walk"]', '行走', 'Walk');
  setText('[data-quick-action="WalkFast"]', '快走', 'Fast');
  setText('[data-quick-action="Sit"]', '坐姿', 'Sit');
  setText('[data-quick-action="StairsUp"]', '楼梯', 'Stairs');
  setText('[data-model-source="current"]', '正式版', 'Shipped (In-Game)');
  setText('[data-model-source="blender"]', '暂存版', 'Staging (.preview)');
  setText('[data-model-source="side-by-side"]', '并排对比', 'Side-by-Side 3D');
  setText('[data-focus="full"]', '全身', 'Full');
  setText('[data-focus="head"]', '头部', 'Head');
  setText('[data-focus="torso"]', '上身', 'Torso');
  setText('[data-focus="hands"]', '手部', 'Hands');
  setText('[data-focus="legs"]', '腿部', 'Legs');
  setText('[data-angle="0"]', '正面', 'Front');
  setText('[data-angle="0.65"]', '四分之三', '3/4');
  setText('[data-angle="1.57"]', '侧面', 'Side');
  setText('[data-angle="3.14"]', '背面', 'Back');
  setText('#turntable', '旋转', 'Spin');
  setText('#play', '暂停', 'Pause');
  setText('#reset', '重置', 'Reset');
  setText('.pb-label', '速度', 'Speed');
  const toggleSpans = document.querySelectorAll('.pb-toggles .toggle-chip span');
  if (toggleSpans[0]) toggleSpans[0].textContent = t('设备', 'Equip');
  if (toggleSpans[1]) toggleSpans[1].textContent = t('描边', 'Outline');
  if (toggleSpans[2]) toggleSpans[2].textContent = t('骨骼', 'Rig');
}
applyPeopleLocale();

const $ = s => document.querySelector(s);
const view = $('#view');

// Clean daylight studio scene setup
const scene = new T.Scene();
scene.background = new T.Color('#cadbd8');
scene.fog = new T.Fog('#cadbd8', 8, 22);

const camera = new T.PerspectiveCamera(35, 1, 0.01, 60);
camera.position.set(2.3, 1.85, 4.1);

const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
renderer.setClearColor('#cadbd8');
view.prepend(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.92, 0);
controls.minDistance = 0.85;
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

const allControls = [...document.querySelectorAll('aside input, aside select, aside button, .playback-bar input, .playback-bar select, .playback-bar button')];
allControls.forEach(el => { el.disabled = true; });
$('#status').textContent = 'Loading anime-people catalogue…';

const store = new AnimePeopleAssetStore('./anime-people/', {
  maxAnisotropy: Math.min(16, renderer.capabilities.getMaxAnisotropy()),
});
const manifest = await store.loadManifest().catch(err => {
  $('#status').textContent = 'Could not load anime-people assets: ' + err.message;
  throw err;
});

const rig = new AnimeCharacterRig(store);
scene.add(rig.root);

const blenderRig = new AnimeCharacterRig(store);
blenderRig.root.visible = false;
scene.add(blenderRig.root);

const equipment = createInteractionEquipment(scene, { softBody: false });
equipment.root.visible = false;

let seedCounter = 101;
let spec = generateAnimePerson(manifest, { type: 'passenger', seed: seedCounter, body: 'woman' });
let actionId = 'Walk';
let handSuffix = '';
let playTime = 0;
let playing = true;
let speed = 1.0;
let turntable = false;
let focusZone = 'full';
let currentAngle = 0.52;
const previousRoot = new T.Vector3();

const BODY_SHORT = { woman: 'Woman', man: 'Man', boy: 'Boy', girl: 'Girl' };
const FOCUS_PRESETS = {
  full:  { yFrac: 0.54, dist: 3.15, lift: 0.30 },
  head:  { yFrac: 0.87, dist: 1.05, lift: 0.04 },
  torso: { yFrac: 0.67, dist: 1.55, lift: 0.08 },
  hands: { yFrac: 0.48, dist: 1.15, lift: 0.02 },
  legs:  { yFrac: 0.28, dist: 1.50, lift: 0.04 },
};

controls.addEventListener('start', () => {
  if (turntable) {
    turntable = false;
    $('#turntable')?.classList.remove('active');
  }
});

let modelSource = 'current'; // 'current' (Shipped In-Game) | 'blender' (Staging .preview) | 'side-by-side'
let pageView = 'studio'; // 'studio' | 'blender-compare'
let blenderCatalog = null;
let lastSeenStagingStamp = null;

// Populate static dropdowns
const handEl = $('#hand-mode');
handEl.replaceChildren(...HAND_MODES.map(h => new Option(h.label, h.suffix)));

const motionEl = $('#motion');
for (const grp of ACTION_GROUPS) {
  const items = ALL_ACTIONS.filter(x => x.group === grp.id);
  if (!items.length) continue;
  const og = document.createElement('optgroup');
  og.label = grp.label;
  for (const a of items) og.appendChild(new Option(a.label, a.id));
  motionEl.appendChild(og);
}

const swatchHost = $('#hair-swatches');
const swatchButtons = manifest.hairColors.map(c => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'swatch';
  b.title = c.label;
  b.dataset.color = c.key;
  b.style.background = `radial-gradient(circle at 35% 30%, ${c.highlightHex}, ${c.midHex} 55%, ${c.shadowHex})`;
  b.onclick = () => {
    if (spec.type === 'staff' || spec.body === 'boy' || spec.body === 'girl') return;
    spec = { ...spec, hairColor: c.key };
    applyCurrentSpec();
  };
  swatchHost.appendChild(b);
  return b;
});

function currentClipName() {
  const act = getActionById(actionId);
  const base = act.baseClip || act.id;
  return act.hasHands ? base + handSuffix : base;
}

function updateBlenderStatusBanner(catalog) {
  const pill = $('#blender-status-pill');
  const sum = $('#blender-status-summary');
  const navPill = $('#bc-nav-pill');
  const shippedTotal = (manifest.hairs?.length ? 20 : 0)
    + (manifest.outfitDefs?.length ?? 0)
    + (manifest.cities?.length ?? 0) * (manifest.staffRoles?.length ?? 0);
  if (navPill) navPill.textContent = String(shippedTotal);
  if (!catalog?.status) {
    if (pill) {
      pill.textContent = 'Shipped · Live';
      pill.className = 'status-pill ready';
    }
    if (sum) {
      sum.textContent = `Live in Unity & Web: 20H · ${manifest.outfitDefs.length}O (${manifest.outfitMeshes.length}) · ${manifest.bagMeshes.length}B · 84S`;
    }
    return;
  }
  const st = catalog.status;
  if (pill) {
    pill.textContent = st.blender?.available ? `Live · Blender ${st.blender.version}` : 'Live · Shipped';
    pill.className = `status-pill ${st.blender?.available && st.templatesReady ? 'ready' : 'batch'}`;
  }
  if (sum) {
    sum.textContent = `Shipped: 20H · ${manifest.outfitDefs.length}O (${manifest.outfitMeshes.length}) · ${manifest.bagMeshes.length}B · 84S · Staging: ${st.stagedCounts.hairs}H/${st.stagedCounts.outfits}O/${st.stagedCounts.staff ?? 0}S`;
  }
}

function syncUiFromSpec() {
  const isStaff = spec.type === 'staff';
  $('#person-type').value = spec.type;
  for (const btn of document.querySelectorAll('[data-person-type]')) {
    btn.classList.toggle('active', btn.dataset.personType === spec.type);
  }
  $('#passenger-controls').hidden = isStaff;
  $('#staff-controls').hidden = !isStaff;

  const allowedBodies = isStaff
    ? manifest.bodies.filter(b => !b.isChild)
    : manifest.bodies;
  const bodyEl = $('#body');
  bodyEl.replaceChildren(...allowedBodies.map(b => new Option(b.label, b.key)));
  if (!allowedBodies.some(b => b.key === spec.body)) spec.body = allowedBodies[0].key;
  bodyEl.value = spec.body;

  const bodyPills = $('#body-pills');
  if (bodyPills) {
    bodyPills.replaceChildren(...manifest.bodies.map(b => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pill-btn' + (b.key === spec.body ? ' active' : '');
      btn.textContent = BODY_SHORT[b.key] ?? b.name;
      btn.title = b.label;
      btn.disabled = isStaff && Boolean(b.isChild);
      btn.onclick = () => {
        if (btn.disabled || spec.body === b.key) return;
        spec = { ...spec, body: b.key };
        applyCurrentSpec();
      };
      return btn;
    }));
  }

  const labels = hairLabelsForBody(manifest, spec.body);
  const hairEl = $('#haircut');
  const showStagingMarks = modelSource !== 'current';
  const stagedHairs = new Set(
    [...(blenderCatalog?.femaleHairs ?? []), ...(blenderCatalog?.maleHairs ?? [])]
      .filter(h => h.blender)
      .map(h => h.code)
  );
  const sexPrefix = (spec.body === 'man' || spec.body === 'boy') ? 'M' : 'F';

  if (isStaff) {
    const info = manifest.staffCities[spec.city]?.[spec.role];
    const allowedCuts = eligibleStaffCuts(manifest, spec.body, spec.role, Boolean(info?.hasHat));
    hairEl.replaceChildren(...allowedCuts.map(i => {
      const code = `${sexPrefix}${String(i + 1).padStart(2, '0')}`;
      const mark = showStagingMarks && stagedHairs.has(code) ? '* ' : '';
      return new Option(`${mark}${labels[i]}`, String(i));
    }));
    if (!allowedCuts.includes(spec.cutIndex)) spec.cutIndex = allowedCuts[0];
  } else {
    hairEl.replaceChildren(...labels.map((lbl, i) => {
      const code = `${sexPrefix}${String(i + 1).padStart(2, '0')}`;
      const mark = showStagingMarks && stagedHairs.has(code) ? '* ' : '';
      return new Option(`${mark}${lbl}`, String(i));
    }));
  }
  hairEl.value = String(spec.cutIndex);

  const canDye = !isStaff && spec.body !== 'boy' && spec.body !== 'girl';
  if (!canDye) spec.hairColor = 'black';
  const swatch = hairColorByKey(manifest, spec.hairColor);
  $('#hair-color-label').textContent = canDye ? swatch.label : `${swatch.label} (locked)`;
  for (const b of swatchButtons) {
    b.disabled = !canDye && b.dataset.color !== 'black';
    b.classList.toggle('active', b.dataset.color === spec.hairColor);
  }

  if (!isStaff) {
    const activeBlenderCat = showStagingMarks ? blenderCatalog : null;
    const stagedOutfits = new Set(
      (blenderCatalog?.outfits ?? [])
        .filter(o => o.blender?.variants?.[spec.body])
        .map(o => o.id)
    );
    const eligible = [...eligibleOutfitsForBody(manifest, spec.body, activeBlenderCat)]
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
    const outfitEl = $('#outfit');
    outfitEl.replaceChildren(...eligible.map(o => {
      const mark = showStagingMarks && stagedOutfits.has(o.id) ? '* ' : '';
      return new Option(`${mark}${o.label}`, o.id);
    }));
    if (!eligible.some(o => o.id === spec.outfitId)) spec.outfitId = eligible[0].id;
    outfitEl.value = spec.outfitId;

    const curOutfit = eligible.find(o => o.id === spec.outfitId);
    spec.hatCompressed = Boolean(curOutfit?.hasHat);
    spec.bagColorHex = outfitBagColorHex(curOutfit, activeBlenderCat);

    const canCarryBag = outfitSupportsBags(curOutfit, activeBlenderCat);
    const bagEl = $('#bag');
    const sortedBags = [...manifest.bags].sort((a, b) => {
      if (a === 'none') return -1;
      if (b === 'none') return 1;
      return (BAG_LABELS[a] ?? a).localeCompare(BAG_LABELS[b] ?? b, undefined, { sensitivity: 'base' });
    });
    bagEl.replaceChildren(...sortedBags.map(b => new Option(BAG_LABELS[b] ?? b, b)));
    bagEl.disabled = !canCarryBag;
    if (!canCarryBag) spec.bagId = 'none';
    bagEl.value = spec.bagId;
  } else {
    const stagedStaff = new Set(
      (blenderCatalog?.staff ?? [])
        .filter(s => s.blender?.variants?.[spec.body])
        .map(s => s.id)
    );
    const cityEl = $('#city');
    const sortedCities = [...manifest.cities].sort((a, b) =>
      (CITY_LABELS[a] ?? a).localeCompare(CITY_LABELS[b] ?? b, undefined, { sensitivity: 'base' })
    );
    cityEl.replaceChildren(...sortedCities.map(c => {
      const mark = showStagingMarks && stagedStaff.has(`${c}-${spec.role}`) ? '* ' : '';
      return new Option(`${mark}${CITY_LABELS[c] ?? c}`, c);
    }));
    cityEl.value = spec.city;

    const roleEl = $('#role');
    const sortedRoles = [...manifest.staffRoles].sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })
    );
    roleEl.replaceChildren(...sortedRoles.map(r => {
      const mark = showStagingMarks && stagedStaff.has(`${spec.city}-${r.key}`) ? '* ' : '';
      return new Option(`${mark}${r.label}`, r.key);
    }));
    roleEl.value = spec.role;

    const info = manifest.staffCities[spec.city]?.[spec.role];
    spec.hatCompressed = Boolean(info?.hasHat);
  }

  const act = getActionById(actionId);
  $('#motion').value = act.id;
  for (const btn of document.querySelectorAll('[data-quick-action]')) {
    btn.classList.toggle('active', btn.dataset.quickAction === act.id);
  }
  $('#hand-mode').disabled = !act.hasHands;
  $('#hand-mode').value = handSuffix;
  const handBlock = $('#hand-mode-block');
  if (handBlock) handBlock.hidden = !act.hasHands;
  $('#equipment').disabled = !act.equip;

  const updateCount = (selId, countId) => {
    const sel = $(selId);
    const out = $(countId);
    if (!sel || !out) return;
    const total = sel.options.length;
    const idx = Math.max(0, sel.selectedIndex) + 1;
    out.textContent = total > 0 ? `${idx} / ${total}` : '0 / 0';
  };
  updateCount('#outfit', '#outfit-count');
  updateCount('#bag', '#bag-count');
  updateCount('#haircut', '#haircut-count');
  updateCount('#city', '#city-count');
  updateCount('#role', '#role-count');
  updateCount('#motion', '#motion-count');

  for (const btn of document.querySelectorAll('[data-step="bag"]')) {
    btn.disabled = $('#bag').disabled;
  }

  $('#seed-readout').textContent = `Seed #${spec.seed}`;
  const specTag = $('#spec-tag');
  if (specTag) {
    const bodyDef = manifest.bodies.find(b => b.key === spec.body);
    const hairCode = labels[spec.cutIndex]?.split(/\s+/)[0] ?? '';
    if (isStaff) {
      specTag.textContent = `Staff · ${bodyDef?.name ?? spec.body} · ${spec.city} ${spec.role} · ${hairCode} · Black`;
    } else {
      const outfitDef = manifest.outfitDefs.find(o => o.id === spec.outfitId);
      const canCarryBag = outfitSupportsBags(outfitDef, modelSource !== 'current' ? blenderCatalog : null);
      const bagText = canCarryBag && spec.bagId !== 'none' ? ` · ${spec.bagId}` : '';
      specTag.textContent = `Passenger · ${bodyDef?.name ?? spec.body} · ${outfitDef?.label ?? spec.outfitId}${bagText} · ${hairCode} (${swatch.label})`;
    }
  }
}

async function applyCurrentSpec({ bustBlenderCache = false } = {}) {
  syncUiFromSpec();
  $('#status').textContent = 'Loading modular mesh & atlas…';
  try {
    const resolved = resolveBlenderOverridesForSpec(blenderCatalog, spec, { bustCache: bustBlenderCache });
    const hasBlender = Boolean(resolved.overrides);
    const blenderParts = [
      resolved.hair ? `Hair:${resolved.hair.code}` : null,
      resolved.outfit ? `Outfit:${resolved.outfit.id}` : null,
    ].filter(Boolean);

    const badge = $('#blender-meta-badge');
    if (badge) {
      if (modelSource === 'current') {
        badge.textContent = 'Shipped · Unity 2048/1024/512 · Web 512 px';
      } else {
        badge.textContent = hasBlender
          ? `Staging match: ${blenderParts.join(' + ')}`
          : 'No staged .preview override for this slot';
      }
    }

    // Enable sidebar quick re-export buttons whenever a .blend source exists for the active hair/outfit
    const sexPrefix = (spec.body === 'man' || spec.body === 'boy') ? 'M' : 'F';
    const activeHairCode = `${sexPrefix}${String(Number(spec.cutIndex || 0) + 1).padStart(2, '0')}`;
    const hairRow = [...(blenderCatalog?.femaleHairs ?? []), ...(blenderCatalog?.maleHairs ?? [])]
      .find(h => h.code === activeHairCode);
    const outfitRow = spec.type === 'staff'
      ? (blenderCatalog?.staff ?? []).find(s => s.id === `${spec.city}-${spec.role}`)
      : (blenderCatalog?.outfits ?? []).find(o => o.id === spec.outfitId);
    const reHairBtn = $('#blender-reexport-hair');
    const reOutfitBtn = $('#blender-reexport-outfit');
    if (reHairBtn) {
      reHairBtn.disabled = !hairRow?.sourceBlend;
      reHairBtn.textContent = `↻ ${activeHairCode}`;
      reHairBtn.dataset.kind = 'hair';
      reHairBtn.dataset.id = activeHairCode;
    }
    if (reOutfitBtn) {
      reOutfitBtn.disabled = !outfitRow?.sourceBlend;
      reOutfitBtn.textContent = outfitRow ? `↻ ${outfitRow.id}` : (spec.type === 'staff' ? '↻ Staff' : '↻ Outfit');
      reOutfitBtn.dataset.kind = spec.type === 'staff' ? 'staff' : 'outfit';
      reOutfitBtn.dataset.id = outfitRow?.id || '';
    }

    const hasCurrentOutfit = spec.type === 'staff'
      || manifest.outfitMeshes.some(o => o.body === spec.body && o.outfitId === spec.outfitId);
    const currentDef = manifest.outfitDefs.find(o => o.id === (hasCurrentOutfit ? spec.outfitId : 'tee-shorts'));
    const currentSpec = hasCurrentOutfit
      ? { ...spec, bagId: currentDef?.supportsBags ? spec.bagId : 'none' }
      : { ...spec, outfitId: 'tee-shorts', bagId: currentDef?.supportsBags ? spec.bagId : 'none' };

    if (modelSource === 'blender') {
      await rig.applySpec(spec, scene, resolved.overrides);
      rig.root.position.x = 0;
      blenderRig.root.visible = false;
      if (blenderRig.skeletonHelper) blenderRig.skeletonHelper.visible = false;
    } else if (modelSource === 'side-by-side') {
      await Promise.all([
        rig.applySpec(currentSpec, scene, null),
        blenderRig.applySpec(spec, scene, resolved.overrides),
      ]);
      rig.root.position.x = -0.46;
      blenderRig.root.position.x = 0.46;
      blenderRig.root.visible = true;
      blenderRig.setShowOutline($('#outline').checked);
      blenderRig.setShowSkeleton($('#rig').checked);
    } else {
      await rig.applySpec(currentSpec, scene, null);
      rig.root.position.x = 0;
      blenderRig.root.visible = false;
      if (blenderRig.skeletonHelper) blenderRig.skeletonHelper.visible = false;
    }

    poseCurrent();
    const activeRig = modelSource === 'side-by-side' ? blenderRig : rig;
    const verts = (activeRig.bodyMesh?.geometry.attributes.position.count ?? 0)
      + (activeRig.hairMesh?.geometry.attributes.position.count ?? 0)
      + (activeRig.bagMesh?.geometry.attributes.position.count ?? 0);
    const sourcePrefix = modelSource === 'side-by-side'
      ? 'L:Shipped · R:Staging · '
      : modelSource === 'blender'
        ? (hasBlender ? 'Staging · ' : 'Fallback · ')
        : '';
    $('#status').textContent = `${sourcePrefix}${verts.toLocaleString()} verts · ${rig.bodyDef.baseHeightMetres.toFixed(2)} m`;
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
    if (contact?.mode === 'stairs') sampleT = contact.walkTime;
  }

  const state = rig.sampleClip(clipName, sampleT, contact);
  if (modelSource === 'side-by-side' && blenderRig.root.visible) {
    blenderRig.sampleClip(clipName, sampleT, contact);
    rig.root.position.x = -0.46;
    blenderRig.root.position.set(0.46, rig.root.position.y, rig.root.position.z);
    blenderRig.root.rotation.copy(rig.root.rotation);
  }
  if (!act.staffTask && contact?.mode !== 'stairs') {
    displayDuration = state.duration;
  }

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

function setPageView(nextView) {
  pageView = nextView === 'blender-compare' ? 'blender-compare' : 'studio';
  const isCompare = pageView === 'blender-compare';
  $('#studio-workspace').hidden = isCompare;
  $('#blender-compare-section').hidden = !isCompare;
  for (const btn of document.querySelectorAll('[data-page-view]')) {
    btn.classList.toggle('active', btn.dataset.pageView === pageView);
  }
  if (isCompare) {
    blenderCompareBoard.refresh().catch(console.error);
  } else {
    requestAnimationFrame(resize);
  }
}

function setModelSource(nextSource, { bustCache = false } = {}) {
  modelSource = (nextSource === 'blender' || nextSource === 'side-by-side') ? nextSource : 'current';
  for (const btn of document.querySelectorAll('[data-model-source]')) {
    btn.classList.toggle('active', btn.dataset.modelSource === modelSource);
  }
  return applyCurrentSpec({ bustBlenderCache: bustCache });
}

const blenderCompareBoard = createBlenderCompareBoard({
  container: $('#blender-compare-section'),
  modal: $('#bc-modal'),
  onCatalogUpdated(nextCatalog) {
    blenderCatalog = nextCatalog;
    if (nextCatalog?.status?.stagingUpdatedAt) {
      lastSeenStagingStamp = nextCatalog.status.stagingUpdatedAt;
    }
    updateBlenderStatusBanner(nextCatalog);
  },
  async onLoadInStudio(req) {
    const activeCat = (req.source || 'side-by-side') !== 'current' ? blenderCatalog : null;
    if (req.kind === 'hair') {
      const hasStagedOutfit = Boolean(
        (blenderCatalog?.outfits ?? []).find(o => o.id === spec.outfitId)?.blender?.variants?.[req.body]
      );
      const nextOutfitId = hasStagedOutfit ? spec.outfitId : 'tee-shorts';
      const nextDef = manifest.outfitDefs.find(o => o.id === nextOutfitId);
      const canBag = outfitSupportsBags(nextDef, activeCat);
      spec = {
        ...spec,
        type: 'passenger',
        body: req.body,
        cutIndex: req.cutIndex,
        outfitId: nextOutfitId,
        hatCompressed: false,
        bagColorHex: outfitBagColorHex(nextDef, activeCat),
        bagId: canBag ? (req.bagId ?? spec.bagId) : 'none',
      };
    } else if (req.kind === 'outfit') {
      const def = manifest.outfitDefs.find(o => o.id === req.outfitId);
      const canBag = outfitSupportsBags(def, activeCat);
      spec = {
        ...spec,
        type: 'passenger',
        body: req.body,
        outfitId: req.outfitId,
        hatCompressed: Boolean(def?.hasHat),
        bagColorHex: outfitBagColorHex(def, activeCat),
        bagId: canBag ? (req.bagId ?? spec.bagId) : 'none',
      };
    } else if (req.kind === 'staff') {
      const targetBody = req.body === 'man' ? 'man' : 'woman';
      const info = manifest.staffCities[req.city]?.[req.role];
      const hasHat = Boolean(info?.hasHat);
      const allowedCuts = eligibleStaffCuts(manifest, targetBody, req.role, hasHat);
      const defaultCut = targetBody === 'woman'
        ? (allowedCuts.includes(0) ? 0 : allowedCuts[0])
        : (allowedCuts.includes(1) ? 1 : allowedCuts[0]);
      spec = {
        ...spec,
        type: 'staff',
        body: targetBody,
        city: req.city,
        role: req.role,
        cutIndex: defaultCut,
        hairColor: 'black',
        hatCompressed: hasHat,
        outfitId: null,
        bagId: 'none',
        bagColorHex: '#ffffff',
      };
    }
    setPageView('studio');
    await setModelSource(req.source || 'side-by-side', { bustCache: true });
    if (req.actionId) {
      setAction(req.actionId, false);
      if (typeof req.time === 'number' && Number.isFinite(req.time)) {
        playing = false;
        $('#play').textContent = '▶ Play';
        playTime = req.time;
        poseCurrent();
      }
    }
    const h = rig.bodyDef?.baseHeightMetres ?? 1.65;
    if (req.kind === 'hair') {
      camera.position.set(0.0, h * 0.88, req.source === 'side-by-side' ? 2.1 : 1.45);
      controls.target.set(0.0, h * 0.80, 0.0);
    } else if (req.actionId === 'Sit') {
      camera.position.set(1.9, h * 0.62, 2.2);
      controls.target.set(0.0, h * 0.42, 0.1);
    } else {
      camera.position.set(0.0, h * 0.65, req.source === 'side-by-side' ? 4.4 : 3.4);
      controls.target.set(0.0, h * 0.54, 0.0);
    }
    controls.update();
  },
});

async function checkBlenderStagingFreshness() {
  if (!blenderCatalog) return;
  try {
    const res = await fetch('./api/blender/status', { cache: 'no-store' });
    if (!res.ok) return;
    const st = await res.json();
    if (st.stagingUpdatedAt && st.stagingUpdatedAt !== lastSeenStagingStamp) {
      lastSeenStagingStamp = st.stagingUpdatedAt;
      await blenderCompareBoard.refresh();
      if (modelSource !== 'current') {
        await applyCurrentSpec({ bustBlenderCache: true });
      }
    }
  } catch {
    // ignore transient offline/dev-reload errors
  }
}
window.addEventListener('focus', () => { checkBlenderStagingFreshness(); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkBlenderStagingFreshness();
});

// UI Control Bindings
function switchPersonType(nextType) {
  const activeBlenderCat = modelSource !== 'current' ? blenderCatalog : null;
  spec = generateAnimePerson(manifest, { type: nextType, seed: ++seedCounter, blenderCatalog: activeBlenderCat });
  if (nextType === 'staff' && !getActionById(actionId).staffTask) {
    actionId = 'Walk';
  }
  applyCurrentSpec();
}

$('#person-type').onchange = e => switchPersonType(e.target.value);
for (const btn of document.querySelectorAll('[data-person-type]')) {
  btn.onclick = () => {
    if (spec.type === btn.dataset.personType) return;
    switchPersonType(btn.dataset.personType);
  };
}

function stepSelect(selectId, delta) {
  const sel = $(`#${selectId}`);
  if (!sel || sel.disabled || sel.options.length === 0) return;
  const n = sel.options.length;
  const next = (Math.max(0, sel.selectedIndex) + delta + n) % n;
  sel.selectedIndex = next;
  sel.dispatchEvent(new Event('change'));
}

for (const btn of document.querySelectorAll('[data-step]')) {
  btn.onclick = () => stepSelect(btn.dataset.step, Number(btn.dataset.dir));
}

for (const btn of document.querySelectorAll('[data-quick-action]')) {
  btn.onclick = () => setAction(btn.dataset.quickAction, true);
}

$('#randomize').onclick = () => {
  const activeBlenderCat = modelSource !== 'current' ? blenderCatalog : null;
  spec = generateAnimePerson(manifest, { type: spec.type, seed: ++seedCounter, blenderCatalog: activeBlenderCat });
  applyCurrentSpec();
};

$('#body').onchange = e => {
  spec = { ...spec, body: e.target.value };
  applyCurrentSpec();
};

$('#haircut').onchange = e => {
  spec = { ...spec, cutIndex: Number(e.target.value) };
  applyCurrentSpec();
};

$('#outfit').onchange = e => {
  const nextOutfit = e.target.value;
  const activeBlenderCat = modelSource !== 'current' ? blenderCatalog : null;
  const outfit = manifest.outfitDefs.find(o => o.id === nextOutfit);
  const canBag = outfitSupportsBags(outfit, activeBlenderCat);
  spec = {
    ...spec,
    outfitId: nextOutfit,
    bagColorHex: outfitBagColorHex(outfit, activeBlenderCat),
    hatCompressed: Boolean(outfit?.hasHat),
    bagId: canBag ? spec.bagId : 'none',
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
$('#hand-mode').onchange = e => {
  handSuffix = e.target.value;
  poseCurrent();
};

$('#timeline').oninput = e => {
  playing = false;
  $('#play').textContent = t('播放', 'Play');
  playTime = Number(e.target.value);
  poseCurrent();
};
$('#speed').onchange = e => { speed = Number(e.target.value); };
const togglePlay = () => {
  playing = !playing;
  $('#play').textContent = playing ? t('暂停', 'Pause') : t('播放', 'Play');
};
$('#play').onclick = togglePlay;
const stepFrame = delta => {
  playing = false;
  $('#play').textContent = t('播放', 'Play');
  const maxT = Number($('#timeline').max) || 1;
  playTime = (((playTime + delta) % maxT) + maxT) % maxT;
  poseCurrent();
};
$('#step-back').onclick = () => stepFrame(-0.04);
$('#step-fwd').onclick = () => stepFrame(0.04);
$('#reset').onclick = () => {
  playTime = 0;
  poseCurrent();
};
$('#equipment').onchange = () => poseCurrent();
$('#outline').onchange = e => {
  rig.setShowOutline(e.target.checked);
  if (modelSource === 'side-by-side') blenderRig.setShowOutline(e.target.checked);
};
$('#rig').onchange = e => {
  rig.setShowSkeleton(e.target.checked);
  if (modelSource === 'side-by-side') blenderRig.setShowSkeleton(e.target.checked);
};

function frameCamera(angle = currentAngle, zone = focusZone) {
  currentAngle = angle;
  focusZone = FOCUS_PRESETS[zone] ? zone : 'full';
  const preset = FOCUS_PRESETS[focusZone];
  const r = preset.dist * (modelSource === 'side-by-side' ? 1.25 : 1.0);
  const h = (rig.bodyDef?.baseHeightMetres ?? 1.65) * preset.yFrac;
  const center = new T.Vector3(0, rig.root.position.y + h, rig.root.position.z);
  camera.position.copy(center).add(new T.Vector3(Math.sin(angle) * r, preset.lift, Math.cos(angle) * r));
  controls.target.copy(center);
  controls.update();
  for (const b of document.querySelectorAll('[data-focus]')) {
    b.classList.toggle('active', b.dataset.focus === focusZone);
  }
}

for (const btn of document.querySelectorAll('[data-angle]')) {
  btn.onclick = () => frameCamera(Number(btn.dataset.angle), focusZone);
}
for (const btn of document.querySelectorAll('[data-focus]')) {
  btn.onclick = () => {
    const dx = camera.position.x - controls.target.x;
    const dz = camera.position.z - controls.target.z;
    const az = Math.atan2(dx, dz);
    frameCamera(az, btn.dataset.focus);
  };
}
$('#turntable').onclick = () => {
  turntable = !turntable;
  $('#turntable').classList.toggle('active', turntable);
};

window.addEventListener('keydown', e => {
  if (pageView !== 'studio') return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  else if (e.key === '[') { stepSelect(spec.type === 'staff' ? 'city' : 'outfit', -1); }
  else if (e.key === ']') { stepSelect(spec.type === 'staff' ? 'city' : 'outfit', 1); }
  else if (e.key === ',') { stepFrame(-0.04); }
  else if (e.key === '.') { stepFrame(0.04); }
  else if (e.key === '1') { frameCamera(0, focusZone); }
  else if (e.key === '2') { frameCamera(0.65, focusZone); }
  else if (e.key === '3') { frameCamera(1.57, focusZone); }
  else if (e.key === '4') { frameCamera(3.14, focusZone); }
  else if (e.key === 't' || e.key === 'T') { $('#turntable').click(); }
  else if (e.key === 'r' || e.key === 'R') { $('#randomize').click(); }
});

for (const btn of document.querySelectorAll('[data-page-view]')) {
  btn.onclick = () => setPageView(btn.dataset.pageView);
}
for (const btn of document.querySelectorAll('[data-model-source]')) {
  btn.onclick = () => setModelSource(btn.dataset.modelSource);
}
$('#blender-reload-btn').onclick = async () => {
  await blenderCompareBoard.refresh().catch(console.error);
  await applyCurrentSpec({ bustBlenderCache: true });
};

async function runQuickReexport(btn, kind) {
  const id = btn?.dataset?.id;
  if (!id) return;
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Exporting…';
  $('#status').textContent = `Exporting ${kind} ${id} from Blender 5.3 (2048 px)…`;
  try {
    const res = await fetch('./api/blender/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, id }),
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
    await blenderCompareBoard.refresh();
    await applyCurrentSpec({ bustBlenderCache: true });
  } catch (err) {
    $('#status').textContent = `Blender export failed: ${err.message}`;
  } finally {
    btn.textContent = orig;
    syncUiFromSpec();
  }
}
$('#blender-reexport-hair').onclick = e => runQuickReexport(e.currentTarget, 'hair');
$('#blender-reexport-outfit').onclick = e => runQuickReexport(e.currentTarget, e.currentTarget.dataset.kind || 'outfit');

function applyHostedReadOnlyMode(isHosted) {
  if (!isHosted) return;
  const pageSwitch = document.querySelector('.page-switch');
  if (pageSwitch) pageSwitch.hidden = true;
  for (const sel of ['[data-model-source="blender"]', '[data-model-source="side-by-side"]', '#blender-reload-btn', '#blender-status-box']) {
    const el = document.querySelector(sel);
    if (el) el.hidden = true;
  }
}

allControls.forEach(el => { el.disabled = false; });
updateBlenderStatusBanner(null);
await blenderCompareBoard.refresh().catch(() => {});
applyHostedReadOnlyMode(!blenderCatalog);
await applyCurrentSpec();

const contactInk = createContactInkPass();
let last = performance.now();
renderer.setAnimationLoop(now => {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (playing && !document.hidden) {
    playTime += dt * speed;
    poseCurrent();
  }
  if (turntable && !document.hidden) {
    const off = camera.position.clone().sub(controls.target);
    const cos = Math.cos(dt * 0.72);
    const sin = Math.sin(dt * 0.72);
    const nx = off.x * cos + off.z * sin;
    const nz = -off.x * sin + off.z * cos;
    off.x = nx;
    off.z = nz;
    camera.position.copy(controls.target).add(off);
  }
  controls.update();
  contactInk(renderer, scene, camera, [rig, blenderRig]);
  renderer.render(scene, camera);
});

window.__animePeople = {
  ready: true,
  manifest,
  actions: ALL_ACTIONS,
  store,
  rig,
  blenderRig,
  scene,
  camera,
  renderer,
  controls,
  equipment,
  get spec() { return spec; },
  get modelSource() { return modelSource; },
  get pageView() { return pageView; },
  get blenderCatalog() { return blenderCatalog; },
  setPageView,
  setModelSource,
  refreshBlenderCatalog: () => blenderCompareBoard.refresh(),
  async setSpec(next) {
    spec = { ...spec, ...next };
    await applyCurrentSpec();
    return spec;
  },
  randomize(opts = {}) {
    const activeBlenderCat = modelSource !== 'current' ? blenderCatalog : null;
    spec = generateAnimePerson(manifest, { type: spec.type, seed: ++seedCounter, blenderCatalog: activeBlenderCat, ...opts });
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
