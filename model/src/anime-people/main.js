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
  actionGroupLabel,
  actionLabel,
  getActionById,
  handModeLabel,
  isMovingRootAction,
} from './actions.js';
import {
  createBlenderCompareBoard,
  hairCodeForSpec,
  resolveBlenderOverridesForSpec,
} from './blender-compare.js';
import {
  hasMsg,
  initStudioChrome,
  localeCompare,
  localizeCity,
  markStudioLocaleReady,
  msg,
  setMsg,
  setMsgAttr,
} from '../studio-i18n.js';
import { createStudioAudio } from '../studio-audio.js';
import { trackStudioModelViews } from '../studio-stats.js';
import { collectPeopleSoundEvents } from './sound-events.js';
import { BROADCAST_MANDARIN_DURATION_S, cityUsesCantoneseBroadcast } from '../../../game/src/sim/cityStyles.ts';

const localizeBodyShort = (key, fallback) => msg(`body_short_${key}`, null, fallback ?? key);
const localizeBodyFull = (key, fallback) => msg(`body_full_${key}`, null, fallback ?? key);
const localizeBag = bagId => msg(`bag_${bagId}`, null, bagId);
const localizeHairColor = (key, fallback) => msg(`hair_color_${key}`, null, fallback ?? key);
const localizeHairLabel = (code, fallback) => (
  hasMsg(`hair_style_${code}`) ? `${code} ${msg(`hair_style_${code}`)}` : (fallback ?? code)
);
const localizeOutfit = (id, fallback) => msg(`outfit_${id}`, null, fallback ?? id);
const localizeStaffRole = (key, fallback) => msg(`staff_role_${key}`, null, fallback ?? key);

initStudioChrome('people');
function applyPeopleLocale() {
  setMsgAttr('.page-switch', 'aria-label', 'people_studio_view_aria');
  setMsg('[data-page-view="studio"]', 'people_tab_studio');
  const compareBtn = document.querySelector('[data-page-view="blender-compare"]');
  if (compareBtn?.firstChild) {
    compareBtn.firstChild.textContent = msg('people_tab_workbench');
  }
  setMsgAttr('#type-seg', 'aria-label', 'people_type_aria');
  setMsg('[data-person-type="passenger"]', 'people_type_passenger');
  setMsg('[data-person-type="staff"]', 'people_type_staff');
  setMsg('#randomize', 'people_randomize');
  setMsgAttr('#randomize', 'title', 'people_randomize_title');
  setMsg('label[for="body"]', 'people_label_body');
  setMsgAttr('#body-pills', 'aria-label', 'people_label_body');
  setMsg('label[for="outfit"]', 'people_label_outfit');
  setMsg('label[for="bag"]', 'people_label_bag');
  setMsg('label[for="city"]', 'people_label_city');
  setMsg('label[for="role"]', 'people_label_role');
  setMsg('label[for="haircut"]', 'people_label_haircut');
  setMsgAttr('#hair-swatches', 'aria-label', 'people_label_hair_color_aria');
  setMsg('label[for="motion"]', 'people_label_motion');
  setMsgAttr('.quick-chips', 'aria-label', 'people_quick_actions_aria');
  setMsg('label[for="hand-mode"]', 'people_label_hand_mode');
  setMsg('[data-quick-action="Idle"]', 'people_quick_idle');
  setMsg('[data-quick-action="Walk"]', 'people_quick_walk');
  setMsg('[data-quick-action="WalkFast"]', 'people_quick_fast');
  setMsg('[data-quick-action="Sit"]', 'people_quick_sit');
  setMsg('[data-quick-action="StairsUp"]', 'people_quick_stairs');
  setMsgAttr('.stage-tools > .seg', 'aria-label', 'people_focus_aria');
  setMsg('[data-focus="full"]', 'people_focus_full');
  setMsg('[data-focus="head"]', 'people_focus_head');
  setMsg('[data-focus="torso"]', 'people_focus_torso');
  setMsg('[data-focus="hands"]', 'people_focus_hands');
  setMsg('[data-focus="legs"]', 'people_focus_legs');
  setMsgAttr('[data-focus="full"]', 'title', 'people_focus_full_title');
  setMsgAttr('[data-focus="head"]', 'title', 'people_focus_head_title');
  setMsgAttr('[data-focus="torso"]', 'title', 'people_focus_torso_title');
  setMsgAttr('[data-focus="hands"]', 'title', 'people_focus_hands_title');
  setMsgAttr('[data-focus="legs"]', 'title', 'people_focus_legs_title');
  setMsg('#blender-reload-btn', 'people_refresh');
  setMsgAttr('#blender-reload-btn', 'title', 'people_refresh_title');
  setMsg('[data-angle="0"]', 'people_angle_front');
  setMsg('[data-angle="0.65"]', 'people_angle_3q');
  setMsg('[data-angle="1.57"]', 'people_angle_side');
  setMsg('[data-angle="3.14"]', 'people_angle_back');
  setMsgAttr('[data-angle="0"]', 'title', 'people_angle_front_title');
  setMsgAttr('[data-angle="0.65"]', 'title', 'people_angle_3q_title');
  setMsgAttr('[data-angle="1.57"]', 'title', 'people_angle_side_title');
  setMsgAttr('[data-angle="3.14"]', 'title', 'people_angle_back_title');
  setMsg('#turntable', 'people_turntable');
  setMsgAttr('#turntable', 'title', 'people_turntable_title');
  setMsg('#play', 'people_pause');
  setMsgAttr('#play', 'title', 'people_play_title');
  setMsg('#controls-hint', 'people_controls_hint');
  setMsg('#step-back', 'people_step_back');
  setMsg('#step-fwd', 'people_step_fwd');
  setMsgAttr('#step-back', 'title', 'people_step_back_title');
  setMsgAttr('#step-fwd', 'title', 'people_step_fwd_title');
  setMsg('#reset', 'people_reset');
  setMsgAttr('#reset', 'title', 'people_reset_title');
  setMsgAttr('#timeline', 'aria-label', 'people_timeline_aria');
  setMsgAttr('#speed', 'aria-label', 'people_speed_aria');
  setMsg('.pb-label', 'people_speed_label');
  const toggleChips = document.querySelectorAll('.pb-toggles .toggle-chip');
  const toggleKeys = ['equip', 'outline', 'rig'];
  toggleChips.forEach((chip, i) => {
    const key = toggleKeys[i];
    if (!key) return;
    const span = chip.querySelector('span');
    if (span) span.textContent = msg(`people_toggle_${key}`);
    chip.title = msg(`people_toggle_${key}_title`);
  });
  setMsg('#bc-modal-title', 'people_modal_title');
  setMsg('#bc-modal-close', 'people_modal_close');
  setMsgAttr('[data-step="outfit"][data-dir="-1"]', 'title', 'people_prev_outfit');
  setMsgAttr('[data-step="outfit"][data-dir="1"]', 'title', 'people_next_outfit');
  setMsgAttr('[data-step="bag"][data-dir="-1"]', 'title', 'people_prev_bag');
  setMsgAttr('[data-step="bag"][data-dir="1"]', 'title', 'people_next_bag');
  setMsgAttr('[data-step="city"][data-dir="-1"]', 'title', 'people_prev_city');
  setMsgAttr('[data-step="city"][data-dir="1"]', 'title', 'people_next_city');
  setMsgAttr('[data-step="role"][data-dir="-1"]', 'title', 'people_prev_role');
  setMsgAttr('[data-step="role"][data-dir="1"]', 'title', 'people_next_role');
  setMsgAttr('[data-step="haircut"][data-dir="-1"]', 'title', 'people_prev_hair');
  setMsgAttr('[data-step="haircut"][data-dir="1"]', 'title', 'people_next_hair');
  setMsgAttr('[data-step="motion"][data-dir="-1"]', 'title', 'people_prev_motion');
  setMsgAttr('[data-step="motion"][data-dir="1"]', 'title', 'people_next_motion');
}
applyPeopleLocale();
markStudioLocaleReady();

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
controls.mouseButtons.MIDDLE = T.MOUSE.ROTATE;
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

const allControls = [...document.querySelectorAll('aside input, aside select, aside button, .playback-bar input, .playback-bar select, .playback-bar button')];
allControls.forEach(el => { el.disabled = true; });
$('#status').textContent = msg('people_status_loading_catalog');

const store = new AnimePeopleAssetStore('./anime-people/', {
  maxAnisotropy: Math.min(16, renderer.capabilities.getMaxAnisotropy()),
});
if (import.meta.env?.VITE_STUDIO_HOSTED === '1') {
  const r2Versions = await fetch('./r2-versions.json')
    .then(r => (r.ok ? r.json() : null))
    .catch(() => null);
  if (r2Versions) store.setVersions(r2Versions);
}
const manifest = await store.loadManifest().catch(err => {
  $('#status').textContent = msg('people_status_catalog_error', { error: err.message });
  throw err;
});

const rig = new AnimeCharacterRig(store);
scene.add(rig.root);

const studioAudio = createStudioAudio();
let lastSoundDisplayT = -1;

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

let pageView = 'studio'; // 'studio' | 'blender-compare'
let blenderCatalog = null;
let lastSeenStagingStamp = null;

// Populate static dropdowns
const handEl = $('#hand-mode');
handEl.replaceChildren(...HAND_MODES.map(h => new Option(handModeLabel(h), h.suffix)));

const motionEl = $('#motion');
for (const grp of ACTION_GROUPS) {
  const items = ALL_ACTIONS.filter(x => x.group === grp.id);
  if (!items.length) continue;
  const og = document.createElement('optgroup');
  og.label = actionGroupLabel(grp);
  for (const a of items) og.appendChild(new Option(actionLabel(a), a.id));
  motionEl.appendChild(og);
}

const swatchHost = $('#hair-swatches');
const swatchButtons = manifest.hairColors.map(c => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'swatch';
  b.title = localizeHairColor(c.key, c.label);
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

function updateBlenderStatusBanner() {
  const navPill = $('#bc-nav-pill');
  const shippedTotal = (manifest.hairs?.length ? 20 : 0)
    + (manifest.outfitDefs?.length ?? 0)
    + (manifest.cities?.length ?? 0) * (manifest.staffRoles?.length ?? 0);
  if (navPill) navPill.textContent = String(shippedTotal);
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
  bodyEl.replaceChildren(...allowedBodies.map(b => new Option(localizeBodyFull(b.key, b.label), b.key)));
  if (!allowedBodies.some(b => b.key === spec.body)) spec.body = allowedBodies[0].key;
  bodyEl.value = spec.body;

  const bodyPills = $('#body-pills');
  if (bodyPills) {
    bodyPills.replaceChildren(...manifest.bodies.map(b => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pill-btn' + (b.key === spec.body ? ' active' : '');
      btn.textContent = localizeBodyShort(b.key, b.name);
      btn.title = localizeBodyFull(b.key, b.label);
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
  const sexPrefix = (spec.body === 'man' || spec.body === 'boy') ? 'M' : 'F';

  if (isStaff) {
    const info = manifest.staffCities[spec.city]?.[spec.role];
    const allowedCuts = eligibleStaffCuts(manifest, spec.body, spec.role, Boolean(info?.hasHat));
    hairEl.replaceChildren(...allowedCuts.map(i => {
      const code = `${sexPrefix}${String(i + 1).padStart(2, '0')}`;
      return new Option(localizeHairLabel(code, labels[i]), String(i));
    }));
    if (!allowedCuts.includes(spec.cutIndex)) spec.cutIndex = allowedCuts[0];
  } else {
    hairEl.replaceChildren(...labels.map((lbl, i) => {
      const code = `${sexPrefix}${String(i + 1).padStart(2, '0')}`;
      return new Option(localizeHairLabel(code, lbl), String(i));
    }));
  }
  hairEl.value = String(spec.cutIndex);

  const canDye = !isStaff && spec.body !== 'boy' && spec.body !== 'girl';
  if (!canDye) spec.hairColor = 'black';
  const swatch = hairColorByKey(manifest, spec.hairColor);
  const colorLabel = localizeHairColor(swatch.key, swatch.label);
  $('#hair-color-label').textContent = canDye ? colorLabel : `${colorLabel}${msg('people_hair_locked_suffix')}`;
  for (const b of swatchButtons) {
    b.disabled = !canDye && b.dataset.color !== 'black';
    b.classList.toggle('active', b.dataset.color === spec.hairColor);
  }

  if (!isStaff) {
    const eligible = [...eligibleOutfitsForBody(manifest, spec.body, blenderCatalog)]
      .sort((a, b) => localeCompare(localizeOutfit(a.id, a.label), localizeOutfit(b.id, b.label)));
    const outfitEl = $('#outfit');
    outfitEl.replaceChildren(...eligible.map(o => new Option(localizeOutfit(o.id, o.label), o.id)));
    if (!eligible.some(o => o.id === spec.outfitId)) spec.outfitId = eligible[0].id;
    outfitEl.value = spec.outfitId;

    const curOutfit = eligible.find(o => o.id === spec.outfitId);
    spec.hatCompressed = Boolean(curOutfit?.hasHat);
    spec.bagColorHex = outfitBagColorHex(curOutfit, blenderCatalog);

    const canCarryBag = outfitSupportsBags(curOutfit, blenderCatalog);
    const bagEl = $('#bag');
    const sortedBags = [...manifest.bags].sort((a, b) => {
      if (a === 'none') return -1;
      if (b === 'none') return 1;
      return localeCompare(localizeBag(a), localizeBag(b));
    });
    bagEl.replaceChildren(...sortedBags.map(b => new Option(localizeBag(b), b)));
    bagEl.disabled = !canCarryBag;
    if (!canCarryBag) spec.bagId = 'none';
    bagEl.value = spec.bagId;
  } else {
    const cityEl = $('#city');
    const sortedCities = [...manifest.cities].sort((a, b) =>
      localeCompare(localizeCity(a), localizeCity(b))
    );
    cityEl.replaceChildren(...sortedCities.map(c => new Option(localizeCity(c), c)));
    cityEl.value = spec.city;

    const roleEl = $('#role');
    const sortedRoles = [...manifest.staffRoles].sort((a, b) =>
      localeCompare(localizeStaffRole(a.key, a.label), localizeStaffRole(b.key, b.label))
    );
    roleEl.replaceChildren(...sortedRoles.map(r => new Option(localizeStaffRole(r.key, r.label), r.key)));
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

  $('#seed-readout').textContent = msg('people_seed', { seed: spec.seed });
  const specTag = $('#spec-tag');
  if (specTag) {
    const bodyDef = manifest.bodies.find(b => b.key === spec.body);
    const bodyText = localizeBodyShort(spec.body, bodyDef?.name ?? spec.body);
    const hairCode = labels[spec.cutIndex]?.split(/\s+/)[0] ?? '';
    if (isStaff) {
      const roleDef = manifest.staffRoles.find(r => r.key === spec.role);
      const roleText = localizeStaffRole(spec.role, roleDef?.label ?? spec.role);
      specTag.textContent = msg('people_spec_staff', {
        body: bodyText,
        city: localizeCity(spec.city),
        role: roleText,
        hair: hairCode,
      });
    } else {
      const outfitDef = manifest.outfitDefs.find(o => o.id === spec.outfitId);
      const outfitText = localizeOutfit(spec.outfitId, outfitDef?.label ?? spec.outfitId);
      const canCarryBag = outfitSupportsBags(outfitDef, blenderCatalog);
      const bagText = canCarryBag && spec.bagId !== 'none' ? ` · ${localizeBag(spec.bagId)}` : '';
      specTag.textContent = msg('people_spec_passenger', {
        body: bodyText,
        outfit: outfitText,
        bag: bagText,
        hair: hairCode,
        color: colorLabel,
      });
    }
  }
}

async function applyCurrentSpec({ bustBlenderCache = false } = {}) {
  syncUiFromSpec();
  $('#status').textContent = msg('people_status_loading_mesh');
  try {
    // Always display the Blender model (live local Blender export when available, else the promoted Blender library).
    const resolved = resolveBlenderOverridesForSpec(blenderCatalog, spec, { bustCache: bustBlenderCache });

    await rig.applySpec(spec, scene, resolved.overrides);
    rig.root.position.x = 0;

    const viewedModels = [{ slot: 'hair', category: 'hair', modelId: hairCodeForSpec(spec) }];
    if (spec.type === 'staff' && spec.city && spec.role) {
      viewedModels.push({ slot: 'garment', category: 'staff', modelId: `${spec.city}-${spec.role}` });
    } else if (spec.type !== 'staff' && spec.outfitId) {
      viewedModels.push({ slot: 'garment', category: 'outfit', modelId: spec.outfitId });
    }
    trackStudioModelViews(viewedModels);

    poseCurrent();
    const verts = (rig.bodyMesh?.geometry.attributes.position.count ?? 0)
      + (rig.hairMesh?.geometry.attributes.position.count ?? 0)
      + (rig.bagMesh?.geometry.attributes.position.count ?? 0);
    $('#status').textContent = msg('people_status_mesh_stats', {
      verts: verts.toLocaleString(),
      height: rig.bodyDef.baseHeightMetres.toFixed(2),
    });
  } catch (err) {
    $('#status').textContent = msg('people_status_load_failed', { error: err.message });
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

function poseCurrent({ emitAudio = false } = {}) {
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

  if (emitAudio && playing && pageView === 'studio') {
    const events = collectPeopleSoundEvents(act.id, lastSoundDisplayT, displayT, {
      loop: isLoop,
      duration: displayDuration,
    });
    for (const ev of events) {
      const offset = ev.offset ?? 0;
      let maxDuration = ev.maxDuration ?? 0;
      if (ev.id === 'station-broadcast' && spec.type === 'staff' && !cityUsesCantoneseBroadcast(spec.city)) {
        const remainingMandarin = BROADCAST_MANDARIN_DURATION_S - offset;
        if (remainingMandarin <= 0.05) continue;
        maxDuration = maxDuration > 0 ? Math.min(maxDuration, remainingMandarin) : remainingMandarin;
      }
      studioAudio.trigger(ev.id, {
        gainScale: ev.gainScale ?? 1,
        offset,
        maxDuration,
        loop: Boolean(ev.loop),
        loopStart: ev.loopStart ?? 0,
        loopEnd: ev.loopEnd ?? 0,
        fadeOut: ev.fadeOut ?? 0.22,
        rateScale: ev.rateScale ?? 1,
        silentBadge: Boolean(ev.silentBadge),
      });
    }
  }
  lastSoundDisplayT = displayT;

  $('#timeline').max = displayDuration;
  $('#timeline').value = displayT;
  $('#phase').textContent = msg('people_phase', {
    action: actionLabel(act),
    t: displayT.toFixed(2),
    duration: displayDuration.toFixed(2),
  });
}

function setAction(id, resetCamera = false) {
  const act = getActionById(id);
  actionId = act.id;
  playTime = 0;
  lastSoundDisplayT = 0;
  studioAudio.stopEffects();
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
  document.body.classList.toggle('is-workbench-view', isCompare);
  for (const btn of document.querySelectorAll('[data-page-view]')) {
    btn.classList.toggle('active', btn.dataset.pageView === pageView);
  }
  if (isCompare) {
    studioAudio.stopEffects();
    blenderCompareBoard.refresh().catch(console.error);
  } else {
    requestAnimationFrame(resize);
  }
}

const blenderCompareBoard = createBlenderCompareBoard({
  container: $('#blender-compare-section'),
  modal: $('#bc-modal'),
  onCatalogUpdated(nextCatalog) {
    blenderCatalog = nextCatalog;
    if (nextCatalog?.status?.stagingUpdatedAt) {
      lastSeenStagingStamp = nextCatalog.status.stagingUpdatedAt;
    }
    updateBlenderStatusBanner();
  },
  async onLoadInStudio(req) {
    if (req.kind === 'hair') {
      const hasStagedOutfit = Boolean(
        (blenderCatalog?.outfits ?? []).find(o => o.id === spec.outfitId)?.blender?.variants?.[req.body]
      );
      const nextOutfitId = hasStagedOutfit ? spec.outfitId : 'tee-shorts';
      const nextDef = manifest.outfitDefs.find(o => o.id === nextOutfitId);
      const canBag = outfitSupportsBags(nextDef, blenderCatalog);
      spec = {
        ...spec,
        type: 'passenger',
        body: req.body,
        cutIndex: req.cutIndex,
        outfitId: nextOutfitId,
        hatCompressed: false,
        bagColorHex: outfitBagColorHex(nextDef, blenderCatalog),
        bagId: canBag ? (req.bagId ?? spec.bagId) : 'none',
      };
    } else if (req.kind === 'outfit') {
      const def = manifest.outfitDefs.find(o => o.id === req.outfitId);
      const canBag = outfitSupportsBags(def, blenderCatalog);
      spec = {
        ...spec,
        type: 'passenger',
        body: req.body,
        outfitId: req.outfitId,
        hatCompressed: Boolean(def?.hasHat),
        bagColorHex: outfitBagColorHex(def, blenderCatalog),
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
    await applyCurrentSpec({ bustBlenderCache: true });
    if (req.actionId) {
      setAction(req.actionId, false);
      if (typeof req.time === 'number' && Number.isFinite(req.time)) {
        playing = false;
        $('#play').textContent = msg('people_play');
        playTime = req.time;
        poseCurrent();
      }
    }
    const h = rig.bodyDef?.baseHeightMetres ?? 1.65;
    if (req.kind === 'hair') {
      camera.position.set(0.0, h * 0.88, 1.45);
      controls.target.set(0.0, h * 0.80, 0.0);
    } else if (req.actionId === 'Sit') {
      camera.position.set(1.9, h * 0.62, 2.2);
      controls.target.set(0.0, h * 0.42, 0.1);
    } else {
      camera.position.set(0.0, h * 0.65, 3.4);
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
      await applyCurrentSpec({ bustBlenderCache: true });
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
  spec = generateAnimePerson(manifest, { type: nextType, seed: ++seedCounter, blenderCatalog });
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
  spec = generateAnimePerson(manifest, { type: spec.type, seed: ++seedCounter, blenderCatalog });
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
  const outfit = manifest.outfitDefs.find(o => o.id === nextOutfit);
  const canBag = outfitSupportsBags(outfit, blenderCatalog);
  spec = {
    ...spec,
    outfitId: nextOutfit,
    bagColorHex: outfitBagColorHex(outfit, blenderCatalog),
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
  studioAudio.stopEffects();
  $('#play').textContent = msg('people_play');
  playTime = Number(e.target.value);
  poseCurrent();
};
$('#speed').onchange = e => { speed = Number(e.target.value); };
const togglePlay = () => {
  playing = !playing;
  if (!playing) studioAudio.stopEffects();
  $('#play').textContent = msg(playing ? 'people_pause' : 'people_play');
};
$('#play').onclick = togglePlay;
const stepFrame = delta => {
  playing = false;
  studioAudio.stopEffects();
  $('#play').textContent = msg('people_play');
  const maxT = Number($('#timeline').max) || 1;
  playTime = (((playTime + delta) % maxT) + maxT) % maxT;
  poseCurrent();
};
$('#step-back').onclick = () => stepFrame(-0.04);
$('#step-fwd').onclick = () => stepFrame(0.04);
$('#reset').onclick = () => {
  playTime = 0;
  lastSoundDisplayT = 0;
  studioAudio.stopEffects();
  poseCurrent();
};
$('#equipment').onchange = () => poseCurrent();
$('#outline').onchange = e => {
  rig.setShowOutline(e.target.checked);
};
$('#rig').onchange = e => {
  rig.setShowSkeleton(e.target.checked);
};

function frameCamera(angle = currentAngle, zone = focusZone) {
  currentAngle = angle;
  focusZone = FOCUS_PRESETS[zone] ? zone : 'full';
  const preset = FOCUS_PRESETS[focusZone];
  const r = preset.dist;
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

const heldKeys = new Set();
const MOVE_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
let shiftHeld = false;
const moveForward = new T.Vector3();
const moveRight = new T.Vector3();
const moveDelta = new T.Vector3();

function moveCameraByInput(forward, right, up, dt, boost = false) {
  if (!forward && !right && !up) return;
  if (turntable) {
    turntable = false;
    $('#turntable').classList.remove('active');
  }
  camera.getWorldDirection(moveForward);
  moveForward.y = 0;
  if (moveForward.lengthSq() < 1e-6) moveForward.set(0, 0, -1);
  else moveForward.normalize();
  moveRight.crossVectors(moveForward, camera.up).normalize();

  const dist = camera.position.distanceTo(controls.target);
  const baseSpeed = Math.min(8, Math.max(1.2, dist * 0.75));
  const moveSpeed = baseSpeed * (boost ? 2.5 : 1);

  moveDelta.set(0, 0, 0);
  if (forward) moveDelta.addScaledVector(moveForward, forward);
  if (right) moveDelta.addScaledVector(moveRight, right);
  if (up) moveDelta.y += up;
  if (moveDelta.lengthSq() > 1) moveDelta.normalize();
  moveDelta.multiplyScalar(moveSpeed * dt);

  if (camera.position.y + moveDelta.y < 0.08) {
    moveDelta.y = 0.08 - camera.position.y;
  }
  camera.position.add(moveDelta);
  controls.target.add(moveDelta);
}

window.addEventListener('keydown', e => {
  if (pageView !== 'studio') return;
  const activeEl = document.activeElement;
  const tag = activeEl?.tagName;
  const isRange = tag === 'INPUT' && activeEl?.type === 'range';
  if ((tag === 'INPUT' && !isRange) || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Shift') { shiftHeld = true; return; }
  if (!isRange && MOVE_CODES.has(e.code)) {
    heldKeys.add(e.code);
    e.preventDefault();
    return;
  }
  if (e.code === 'Space' || e.key === ' ') {
    e.preventDefault();
    if (!e.repeat) togglePlay();
    return;
  }
  if (isRange) return;
  if (e.key === '[') { stepSelect(spec.type === 'staff' ? 'city' : 'outfit', -1); }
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
window.addEventListener('keyup', e => {
  if (e.key === 'Shift') shiftHeld = false;
  heldKeys.delete(e.code);
});
window.addEventListener('blur', () => { heldKeys.clear(); shiftHeld = false; });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { heldKeys.clear(); shiftHeld = false; }
});

for (const btn of document.querySelectorAll('[data-page-view]')) {
  btn.onclick = () => setPageView(btn.dataset.pageView);
}
$('#blender-reload-btn').onclick = async () => {
  await blenderCompareBoard.refresh().catch(console.error);
  await applyCurrentSpec({ bustBlenderCache: true });
};

function applyHostedReadOnlyMode(isHosted) {
  if (!isHosted) return;
  const pageSwitch = document.querySelector('.page-switch');
  if (pageSwitch) pageSwitch.hidden = true;
  const reloadBtn = $('#blender-reload-btn');
  if (reloadBtn) reloadBtn.hidden = true;
}

allControls.forEach(el => { el.disabled = false; });
updateBlenderStatusBanner();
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
    poseCurrent({ emitAudio: true });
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
  if (pageView === 'studio' && heldKeys.size > 0 && !document.hidden) {
    const fwd = (heldKeys.has('KeyW') || heldKeys.has('ArrowUp') ? 1 : 0)
      - (heldKeys.has('KeyS') || heldKeys.has('ArrowDown') ? 1 : 0);
    const right = (heldKeys.has('KeyD') || heldKeys.has('ArrowRight') ? 1 : 0)
      - (heldKeys.has('KeyA') || heldKeys.has('ArrowLeft') ? 1 : 0);
    const up = (heldKeys.has('KeyE') ? 1 : 0) - (heldKeys.has('KeyQ') ? 1 : 0);
    moveCameraByInput(fwd, right, up, dt, shiftHeld);
  }
  controls.update();
  contactInk(renderer, scene, camera, [rig]);
  renderer.render(scene, camera);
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
  audio: studioAudio,
  get spec() { return spec; },
  get pageView() { return pageView; },
  get blenderCatalog() { return blenderCatalog; },
  setPageView,
  refreshBlenderCatalog: () => blenderCompareBoard.refresh(),
  async setSpec(next) {
    spec = { ...spec, ...next };
    await applyCurrentSpec();
    return spec;
  },
  randomize(opts = {}) {
    spec = generateAnimePerson(manifest, { type: spec.type, seed: ++seedCounter, blenderCatalog, ...opts });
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
