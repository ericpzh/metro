import { CITY_STYLE_IDS, normalizeCityStyle } from '../../../game/src/sim/cityStyles.ts';
import { PARKED_VEHICLES, isBusLiveryVariant, vehicleBody, hasVehicleMesh } from '../../../game/src/sim/parkedVehicles.ts';
import { initStudioChrome, markStudioLocaleReady, msg, setMsg, setMsgAttr } from '../studio-i18n.js';
import { createStudioAudio } from '../studio-audio.js';
import { trackStudioModelViews } from '../studio-stats.js';
import { VehicleViewport } from './viewer.js';
import {
  DEFAULT_LIGHTING_PRESET,
  DEFAULT_SUN_AZIMUTH_DEG,
  resolveVehicleLightingPreset,
} from './lighting.js';

const ASSET_PREFIX = 'vehicle-models';
const TIERS = ['ultra', 'high', 'balanced', 'low'];
const MOTION_MODES = ['static', 'turntable', 'drive'];
const CAMERA_PRESETS = ['front-3q', 'rear-3q', 'side', 'front', 'rear', 'windshield', 'top'];

export function parseVehicleQueryParams(search) {
  const params = new URLSearchParams(search || '');
  const out = {};

  const v = params.get('vehicle') || params.get('v');
  if (v && PARKED_VEHICLES.some(item => item.variant === v)) out.variant = v;

  const cat = params.get('cat') || params.get('category');
  if (cat && ['all', 'cars', 'vans', 'buses', 'trucks', 'cycles'].includes(cat)) out.category = cat;

  const city = params.get('city');
  if (city && CITY_STYLE_IDS.includes(city)) out.city = normalizeCityStyle(city);

  const tier = (params.get('tier') || params.get('lod') || '').toLowerCase();
  if (TIERS.includes(tier)) out.tier = tier;

  const light = (params.get('light') || params.get('lighting') || '').toLowerCase();
  if (light) out.lighting = resolveVehicleLightingPreset(light).id;

  const motion = (params.get('motion') || '').toLowerCase();
  if (MOTION_MODES.includes(motion)) out.motion = motion;

  const shadows = params.get('shadows');
  if (shadows === '0' || shadows === 'false' || shadows === 'off') out.shadows = false;
  else if (shadows === '1' || shadows === 'true' || shadows === 'on') out.shadows = true;

  const lamps = params.get('lamps');
  if (lamps === '0' || lamps === 'false' || lamps === 'off') out.lamps = false;
  else if (lamps === '1' || lamps === 'true' || lamps === 'on') out.lamps = true;

  const sun = params.get('sun');
  if (sun !== null && sun !== '' && Number.isFinite(Number(sun))) {
    out.sunAzimuth = ((Math.round(Number(sun)) % 360) + 360) % 360;
  }

  const cam = params.get('cam');
  if (cam && CAMERA_PRESETS.includes(cam)) out.camPreset = cam;

  return out;
}

export function resolveEffectiveTier(vehicleEntry, requestedTier) {
  const tier = TIERS.includes(requestedTier) ? requestedTier : 'ultra';
  const available = Array.isArray(vehicleEntry?.tiers) && vehicleEntry.tiers.length > 0
    ? vehicleEntry.tiers
    : TIERS.filter(t => t === 'ultra' || hasVehicleMesh(vehicleEntry?.variant || 'mpv', t));
  if (available.includes(tier)) {
    return { tier, fallback: false };
  }
  const fallbackTier = available.includes('balanced') ? 'balanced' : (available[available.length - 1] || 'ultra');
  return { tier: fallbackTier, fallback: true };
}

export function vehicleDisplayName(variant, city) {
  if (isBusLiveryVariant(variant)) {
    const key = `vehicles_bus_${normalizeCityStyle(city)}_${variant}`;
    const localized = msg(key, null, '');
    if (localized) return localized;
  }
  return msg(`vehicles_name_${variant}`, null, variant);
}

export function buildVehicleAssetUrl(relPath, r2Versions = null) {
  const cleanRel = String(relPath || '').replace(/^\/+/, '');
  const fullKey = `${ASSET_PREFIX}/${cleanRel}`;
  const ver = r2Versions && r2Versions[fullKey];
  return ver ? `./${fullKey}?v=${encodeURIComponent(ver)}` : `./${fullKey}`;
}

function initVehicleStudioApp() {
  initStudioChrome('vehicles');

  const query = parseVehicleQueryParams(window.location.search);
  const initialPreset = resolveVehicleLightingPreset(query.lighting || DEFAULT_LIGHTING_PRESET);

  const state = {
    category: query.category || 'all',
    variant: query.variant || 'mpv',
    city: query.city || 'guangzhou',
    tier: query.tier || 'ultra',
    effectiveTier: query.tier || 'ultra',
    tierFallback: false,
    motion: query.motion || 'turntable',
    paused: false,
    lighting: initialPreset.id,
    lamps: query.lamps !== undefined ? query.lamps : Boolean(initialPreset.autoLamps),
    lampsUserOverride: query.lamps !== undefined,
    shadows: query.shadows !== undefined ? query.shadows : true,
    sunAzimuth: query.sunAzimuth !== undefined ? query.sunAzimuth : DEFAULT_SUN_AZIMUTH_DEG,
    road: true,
    wireframe: false,
    fov: 38,
    camPreset: query.camPreset || 'front-3q',
    plateSeed: 1,
    lastPlate: null,
  };

  let manifest = null;
  let r2Versions = null;
  let loadSerial = 0;

  function applyVehiclesLocale() {
    setMsg('#lbl-category', 'vehicles_label_category');
    setMsgAttr('#category-seg', 'aria-label', 'vehicles_category_aria');
    document.querySelectorAll('#category-seg .pill-btn').forEach(btn => {
      btn.textContent = msg(`vehicles_cat_${btn.dataset.category}`);
    });

    setMsg('#lbl-vehicle', 'vehicles_label_vehicle');
    setMsgAttr('#sel-vehicle', 'aria-label', 'vehicles_label_vehicle');
    setMsgAttr('#btn-prev-vehicle', 'title', 'vehicles_prev_vehicle');
    setMsgAttr('#btn-prev-vehicle', 'aria-label', 'vehicles_prev_vehicle');
    setMsgAttr('#btn-next-vehicle', 'title', 'vehicles_next_vehicle');
    setMsgAttr('#btn-next-vehicle', 'aria-label', 'vehicles_next_vehicle');

    setMsg('#lbl-city', 'vehicles_label_city');
    setMsgAttr('#sel-city', 'aria-label', 'vehicles_label_city');
    setMsgAttr('#btn-prev-city', 'title', 'vehicles_prev_city');
    setMsgAttr('#btn-prev-city', 'aria-label', 'vehicles_prev_city');
    setMsgAttr('#btn-next-city', 'title', 'vehicles_next_city');
    setMsgAttr('#btn-next-city', 'aria-label', 'vehicles_next_city');

    setMsg('#btn-plate-new', 'vehicles_plate_new');
    setMsgAttr('#btn-plate-new', 'title', 'vehicles_plate_new_title');

    setMsg('#lbl-tier', 'vehicles_label_tier');
    setMsgAttr('#tier-seg', 'aria-label', 'vehicles_tier_aria');
    document.querySelectorAll('#tier-seg .pill-btn').forEach(btn => {
      btn.textContent = msg(`vehicles_tier_${btn.dataset.tier}`);
    });

    setMsg('#lbl-motion', 'vehicles_label_motion');
    setMsgAttr('#motion-seg', 'aria-label', 'vehicles_motion_aria');
    document.querySelectorAll('#motion-seg .pill-btn').forEach(btn => {
      btn.textContent = msg(`vehicles_motion_${btn.dataset.motion}`);
    });

    setMsg('#lbl-lighting', 'vehicles_label_lighting');
    setMsgAttr('#lighting-seg', 'aria-label', 'vehicles_lighting_aria');
    document.querySelectorAll('#lighting-seg .pill-btn').forEach(btn => {
      btn.textContent = msg(`vehicles_light_${btn.dataset.light}`);
    });
    setMsgAttr('#sun-angle-slider', 'aria-label', 'vehicles_sun_angle_aria');

    setMsg('#lbl-inspection', 'vehicles_label_inspection');
    setMsg('#lbl-chk-lamps', 'vehicles_chk_lamps');
    setMsgAttr('#lbl-wrap-lamps', 'title', 'vehicles_chk_lamps_title');
    setMsg('#lbl-chk-shadows', 'vehicles_chk_shadows');
    setMsg('#lbl-chk-road', 'vehicles_chk_road');
    setMsg('#lbl-chk-wire', 'vehicles_chk_wireframe');
    setMsg('#lbl-fov', 'vehicles_label_fov');
    setMsgAttr('#fov-slider', 'aria-label', 'vehicles_fov_aria');

    setMsg('#btn-refresh', 'vehicles_btn_refresh');
    setMsgAttr('#btn-refresh', 'title', 'vehicles_btn_refresh_title');
    setMsg('#btn-snapshot', 'vehicles_btn_snapshot');
    setMsgAttr('#btn-snapshot', 'title', 'vehicles_btn_snapshot_title');
    setMsg('#btn-reset-cam', 'vehicles_btn_reset_cam');
    setMsgAttr('#btn-reset-cam', 'title', 'vehicles_btn_reset_cam_title');

    setMsgAttr('#cam-presets', 'aria-label', 'vehicles_cam_aria');
    document.querySelectorAll('#cam-presets button').forEach(btn => {
      btn.textContent = msg(`vehicles_cam_${btn.dataset.cam}`);
    });

    setMsg('#controls-hint', 'vehicles_controls_hint');
    setMsg('#loading-text', 'vehicles_loading_preparing');
    setMsg('#status', 'vehicles_status_hint');
    setMsg('#stats-pill', 'vehicles_status_loading_pill');
  }

  // Apply locale & reveal body synchronously BEFORE any await to prevent FOUC on /en/
  applyVehiclesLocale();
  markStudioLocaleReady();

  const viewPrimaryEl = document.getElementById('view-primary');
  const viewport = new VehicleViewport(viewPrimaryEl);
  const studioAudio = createStudioAudio();

  const statusEl = document.getElementById('status');
  const loadingOverlay = document.getElementById('loading-overlay');
  const loadingTextEl = document.getElementById('loading-text');
  const statsPillEl = document.getElementById('stats-pill');
  const stageTitleEl = document.getElementById('stage-title');
  const stageSubEl = document.getElementById('stage-sub');

  function setStatus(text, isErr = false) {
    if (!statusEl) return;
    statusEl.textContent = text || '';
    statusEl.classList.toggle('err', Boolean(isErr));
  }

  function setLoading(show, text = '') {
    if (!loadingOverlay) return;
    if (text && loadingTextEl) loadingTextEl.textContent = text;
    loadingOverlay.classList.toggle('is-hidden', !show);
  }

  function getVehiclesList() {
    if (manifest?.vehicles?.length) return manifest.vehicles;
    return PARKED_VEHICLES.map(p => ({
      variant: p.variant,
      body: vehicleBody(p.variant),
      category: 'cars',
      isBus: isBusLiveryVariant(p.variant),
      isTaxi: p.variant === 'taxi' || p.variant === 'taxi-yellow',
      isCycle: p.variant.startsWith('moped') || p.variant.startsWith('bicycle'),
      isBicycle: p.variant.startsWith('bicycle'),
      hasLamps: !p.variant.startsWith('bicycle'),
      hasRider: p.variant.includes('-rider'),
      riderAtlas: p.variant.includes('-rider') ? `${vehicleBody(p.variant)}.png` : null,
      tiers: TIERS.filter(t => t === 'ultra' || hasVehicleMesh(p.variant, t)),
    }));
  }

  function getFilteredVehicles() {
    const all = getVehiclesList();
    if (state.category === 'all') return all;
    return all.filter(v => v.category === state.category);
  }

  function findVehicleEntry(variant) {
    return getVehiclesList().find(v => v.variant === variant) || getVehiclesList()[0];
  }

  function populateCitySelect() {
    const sel = document.getElementById('sel-city');
    if (!sel) return;
    sel.innerHTML = '';
    for (const cid of CITY_STYLE_IDS) {
      const opt = document.createElement('option');
      opt.value = cid;
      opt.textContent = msg(`city_${cid}`, null, cid);
      sel.appendChild(opt);
    }
    sel.value = state.city;
  }

  function populateVehicleSelect() {
    const sel = document.getElementById('sel-vehicle');
    if (!sel) return;
    const list = getFilteredVehicles();
    sel.innerHTML = '';
    for (const v of list) {
      const opt = document.createElement('option');
      opt.value = v.variant;
      opt.textContent = vehicleDisplayName(v.variant, state.city);
      sel.appendChild(opt);
    }
    if (!list.some(v => v.variant === state.variant) && list.length > 0) {
      state.variant = list[0].variant;
    }
    sel.value = state.variant;
    const idx = Math.max(0, list.findIndex(v => v.variant === state.variant));
    const countEl = document.getElementById('category-count');
    if (countEl) countEl.textContent = String(list.length);
    const idxEl = document.getElementById('vehicle-index');
    if (idxEl) idxEl.textContent = `${idx + 1} / ${list.length}`;
  }

  function syncCategoryPills() {
    document.querySelectorAll('#category-seg .pill-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.category === state.category);
    });
  }

  function syncTierUI() {
    const entry = findVehicleEntry(state.variant);
    const available = entry?.tiers || TIERS;
    document.querySelectorAll('#tier-seg .pill-btn').forEach(btn => {
      const t = btn.dataset.tier;
      btn.classList.toggle('active', t === state.tier);
      btn.disabled = !available.includes(t);
    });
    const tierMeta = document.getElementById('tier-meta');
    if (tierMeta) {
      const tierLabel = msg(`vehicles_tier_${state.effectiveTier}`);
      tierMeta.textContent = state.tierFallback
        ? msg('vehicles_tier_fallback', { tier: tierLabel })
        : msg('vehicles_tier_meta', { tier: tierLabel });
    }
  }

  function syncMotionUI() {
    document.querySelectorAll('#motion-seg .pill-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.motion === state.motion);
    });
    const meta = document.getElementById('motion-meta');
    if (meta) {
      meta.textContent = state.paused
        ? msg('vehicles_motion_meta_paused')
        : msg(`vehicles_motion_meta_${state.motion}`);
    }
  }

  function syncLightingUI() {
    document.querySelectorAll('#lighting-seg .pill-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.light === state.lighting);
    });
    const meta = document.getElementById('lighting-meta');
    if (meta) meta.textContent = msg(`vehicles_light_${state.lighting}`);

    const chkShadows = document.getElementById('chk-shadows');
    if (chkShadows) chkShadows.checked = state.shadows;

    const sunSlider = document.getElementById('sun-angle-slider');
    const sunVal = document.getElementById('sun-angle-val');
    if (sunSlider) sunSlider.value = String(state.sunAzimuth);
    if (sunVal) sunVal.textContent = `${state.sunAzimuth}°`;

    const entry = findVehicleEntry(state.variant);
    const hasLamps = entry ? entry.hasLamps !== false : true;
    const chkLamps = document.getElementById('chk-lamps');
    if (chkLamps) {
      chkLamps.checked = hasLamps && state.lamps;
      chkLamps.disabled = !hasLamps;
    }
  }

  function syncPlateUI(plate) {
    state.lastPlate = plate || null;
    const badge = document.getElementById('plate-badge');
    const btnNew = document.getElementById('btn-plate-new');
    const styleMeta = document.getElementById('plate-style-meta');

    if (!plate) {
      if (badge) {
        badge.className = 'plate-badge plate-none';
        badge.textContent = msg('vehicles_plate_none');
      }
      if (btnNew) btnNew.hidden = true;
      if (styleMeta) styleMeta.textContent = '';
      return;
    }

    if (badge) {
      badge.className = `plate-badge plate-${plate.style}`;
      badge.textContent = plate.full;
    }
    if (btnNew) btnNew.hidden = false;
    if (styleMeta) {
      styleMeta.textContent = msg(`vehicles_plate_style_${plate.style}`, null, '');
    }
  }

  function syncStageHeader(entry, meta) {
    const name = vehicleDisplayName(state.variant, state.city);
    if (stageTitleEl) stageTitleEl.textContent = name;
    if (stageSubEl) {
      const dims = entry?.dimensions;
      if (dims) {
        stageSubEl.textContent = msg('vehicles_spec_dims', {
          length: dims.length.toFixed(2),
          width: dims.width.toFixed(2),
          height: dims.height.toFixed(2),
        });
      } else {
        stageSubEl.textContent = '';
      }
    }
    if (statsPillEl && meta) {
      statsPillEl.textContent = msg('vehicles_stats_pill', {
        tris: (meta.triangles || 0).toLocaleString(),
        meshes: String(meta.meshes || 0),
      });
    }
  }

  function syncCamButtons() {
    document.querySelectorAll('#cam-presets button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.cam === state.camPreset);
    });
  }

  function updateUrlParams() {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('vehicle', state.variant);
      url.searchParams.set('city', state.city);
      url.searchParams.set('tier', state.tier);
      url.searchParams.set('light', state.lighting);
      if (!state.shadows) url.searchParams.set('shadows', '0');
      else url.searchParams.delete('shadows');
      if (state.sunAzimuth !== DEFAULT_SUN_AZIMUTH_DEG) url.searchParams.set('sun', String(state.sunAzimuth));
      else url.searchParams.delete('sun');
      window.history.replaceState(null, '', url.toString());
    } catch {
      // Ignore history restrictions in sandboxed environments
    }
  }

  async function loadCurrentVehicle({ resetCamera = false, forceReload = false } = {}) {
    const serial = ++loadSerial;
    const entry = findVehicleEntry(state.variant);
    if (!entry) return;

    const { tier: effTier, fallback } = resolveEffectiveTier(entry, state.tier);
    state.effectiveTier = effTier;
    state.tierFallback = fallback;
    syncTierUI();
    syncLightingUI();

    const baseInfo = manifest?.bases?.[entry.body];
    const tierStat = baseInfo?.tierStats?.[effTier];
    const relGlb = tierStat?.file || `${effTier}/${entry.body}.glb`;
    const upAxis = tierStat?.upAxis || (effTier === 'ultra' ? 'Y' : 'Z');
    const url = buildVehicleAssetUrl(relGlb, r2Versions);
    const riderAtlasUrl = entry.riderAtlas ? buildVehicleAssetUrl(entry.riderAtlas, r2Versions) : null;

    const alreadySameBody = !forceReload && viewport._loadedKey === `${effTier}:${entry.body}:${url}`;
    if (!alreadySameBody) {
      setLoading(true, msg('vehicles_status_loading_glb'));
      setStatus(msg('vehicles_status_loading_glb'));
      if (statsPillEl) statsPillEl.textContent = msg('vehicles_status_loading_pill');
    }

    try {
      const result = await viewport.loadVehicle({
        url,
        body: entry.body,
        variant: entry.variant,
        city: state.city,
        tier: effTier,
        upAxis,
        riderAtlasUrl,
        plateSeed: state.plateSeed,
        forceReload,
      });
      if (serial !== loadSerial) return;

      syncPlateUI(result.plate);
      syncStageHeader(entry, result.meta);
      if (resetCamera || !result.reusedGeometry) {
        viewport.flyToPreset(state.camPreset, resetCamera);
      }
      setLoading(false);
      setStatus(msg('vehicles_status_ready', { name: vehicleDisplayName(entry.variant, state.city) }));
      updateUrlParams();
      trackStudioModelViews([
        { slot: 'vehicle', category: 'vehicle', modelId: entry.variant },
      ]);
    } catch (err) {
      if (serial !== loadSerial) return;
      setLoading(false);
      setStatus(msg('vehicles_status_error', { error: err?.message || String(err) }), true);
    }
  }

  function stepVehicle(delta) {
    const list = getFilteredVehicles();
    if (list.length === 0) return;
    const cur = Math.max(0, list.findIndex(v => v.variant === state.variant));
    const next = list[(cur + delta + list.length) % list.length];
    state.variant = next.variant;
    populateVehicleSelect();
    void loadCurrentVehicle({ resetCamera: false });
  }

  function stepCity(delta) {
    const cur = Math.max(0, CITY_STYLE_IDS.indexOf(state.city));
    state.city = CITY_STYLE_IDS[(cur + delta + CITY_STYLE_IDS.length) % CITY_STYLE_IDS.length];
    const selCity = document.getElementById('sel-city');
    if (selCity) selCity.value = state.city;
    populateVehicleSelect();
    void loadCurrentVehicle({ resetCamera: false });
  }

  function applyLightingPreset(presetId, { respectUserLamps = false } = {}) {
    const preset = viewport.setLightingPreset(presetId);
    state.lighting = preset.id;
    if (!respectUserLamps) {
      state.lamps = Boolean(preset.autoLamps);
      state.lampsUserOverride = false;
      viewport.setLampsEnabled(state.lamps);
    }
    syncLightingUI();
    updateUrlParams();
  }

  function togglePause() {
    if (state.motion === 'static') {
      state.motion = 'turntable';
      state.paused = false;
      viewport.setMotionMode('turntable');
      viewport.setMotionPaused(false);
    } else {
      state.paused = !state.paused;
      viewport.setMotionPaused(state.paused);
    }
    syncMotionUI();
    if (state.paused) {
      setStatus(msg('vehicles_status_paused'));
    } else {
      setStatus(msg('vehicles_status_ready', { name: vehicleDisplayName(state.variant, state.city) }));
    }
  }

  // Bind UI controls
  document.querySelectorAll('#category-seg .pill-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.category = btn.dataset.category;
      syncCategoryPills();
      populateVehicleSelect();
      void loadCurrentVehicle({ resetCamera: false });
    });
  });

  document.getElementById('sel-vehicle')?.addEventListener('change', e => {
    state.variant = e.target.value;
    populateVehicleSelect();
    void loadCurrentVehicle({ resetCamera: false });
  });
  document.getElementById('btn-prev-vehicle')?.addEventListener('click', () => stepVehicle(-1));
  document.getElementById('btn-next-vehicle')?.addEventListener('click', () => stepVehicle(1));

  document.getElementById('sel-city')?.addEventListener('change', e => {
    state.city = normalizeCityStyle(e.target.value);
    populateVehicleSelect();
    void loadCurrentVehicle({ resetCamera: false });
  });
  document.getElementById('btn-prev-city')?.addEventListener('click', () => stepCity(-1));
  document.getElementById('btn-next-city')?.addEventListener('click', () => stepCity(1));

  document.getElementById('btn-plate-new')?.addEventListener('click', () => {
    state.plateSeed += 1;
    const plate = viewport.applyAppearance({
      variant: state.variant,
      city: state.city,
      plateSeed: state.plateSeed,
    });
    syncPlateUI(plate);
  });

  document.querySelectorAll('#tier-seg .pill-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.tier = btn.dataset.tier;
      void loadCurrentVehicle({ resetCamera: false });
    });
  });

  document.querySelectorAll('#motion-seg .pill-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.motion = viewport.setMotionMode(btn.dataset.motion);
      state.paused = false;
      viewport.setMotionPaused(false);
      syncMotionUI();
    });
  });

  document.querySelectorAll('#lighting-seg .pill-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      applyLightingPreset(btn.dataset.light);
    });
  });

  document.getElementById('chk-shadows')?.addEventListener('change', e => {
    state.shadows = Boolean(e.target.checked);
    viewport.setShadowsEnabled(state.shadows);
    updateUrlParams();
  });

  document.getElementById('sun-angle-slider')?.addEventListener('input', e => {
    state.sunAzimuth = viewport.setSunAzimuth(Number(e.target.value));
    const valEl = document.getElementById('sun-angle-val');
    if (valEl) valEl.textContent = `${state.sunAzimuth}°`;
  });
  document.getElementById('sun-angle-slider')?.addEventListener('change', () => updateUrlParams());

  document.getElementById('chk-lamps')?.addEventListener('change', e => {
    state.lamps = Boolean(e.target.checked);
    state.lampsUserOverride = true;
    viewport.setLampsEnabled(state.lamps);
  });

  document.getElementById('chk-road')?.addEventListener('change', e => {
    state.road = Boolean(e.target.checked);
    viewport.setRoadVisible(state.road);
  });

  document.getElementById('chk-wire')?.addEventListener('change', e => {
    state.wireframe = Boolean(e.target.checked);
    viewport.setWireframe(state.wireframe);
  });

  document.getElementById('fov-slider')?.addEventListener('input', e => {
    state.fov = Number(e.target.value) || 38;
    viewport.setFov(state.fov);
    const valEl = document.getElementById('fov-val');
    if (valEl) valEl.textContent = `${state.fov}°`;
  });

  document.querySelectorAll('#cam-presets button').forEach(btn => {
    btn.addEventListener('click', () => {
      state.camPreset = btn.dataset.cam;
      syncCamButtons();
      viewport.flyToPreset(state.camPreset, false);
    });
  });

  document.getElementById('btn-refresh')?.addEventListener('click', () => {
    void loadCurrentVehicle({ resetCamera: false, forceReload: true });
  });

  document.getElementById('btn-snapshot')?.addEventListener('click', () => {
    const dataUrl = viewport.snapshotDataUrl();
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `vehicle-${state.variant}-${state.city}-${state.lighting}.png`;
    a.click();
  });

  document.getElementById('btn-reset-cam')?.addEventListener('click', () => {
    state.camPreset = 'front-3q';
    syncCamButtons();
    viewport.flyToPreset('front-3q', false);
  });

  // Keyboard navigation: WASD/QE flight, Space pause/resume, [ / ] vehicle step, P plate, L lamps, R reset cam
  const pressedKeys = new Set();
  function isTextInputTarget(el) {
    if (!el) return false;
    const tag = el.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) return true;
    if (tag === 'INPUT') {
      const t = (el.type || 'text').toLowerCase();
      return t !== 'range' && t !== 'checkbox' && t !== 'radio' && t !== 'button';
    }
    return false;
  }

  window.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (isTextInputTarget(e.target)) return;

    const code = e.code;
    if (code === 'Space') {
      if (e.repeat) return;
      e.preventDefault();
      togglePause();
      return;
    }
    if (code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' || code === 'KeyQ' || code === 'KeyE' || code === 'ShiftLeft' || code === 'ShiftRight') {
      pressedKeys.add(code);
      return;
    }
    if (e.repeat) return;
    if (e.key === '[') { e.preventDefault(); stepVehicle(-1); }
    else if (e.key === ']') { e.preventDefault(); stepVehicle(1); }
    else if (code === 'KeyR') {
      e.preventDefault();
      state.camPreset = 'front-3q';
      syncCamButtons();
      viewport.flyToPreset('front-3q', false);
    } else if (code === 'KeyL') {
      const entry = findVehicleEntry(state.variant);
      if (entry && entry.hasLamps !== false) {
        e.preventDefault();
        state.lamps = !state.lamps;
        state.lampsUserOverride = true;
        viewport.setLampsEnabled(state.lamps);
        syncLightingUI();
      }
    } else if (code === 'KeyP') {
      if (state.lastPlate) {
        e.preventDefault();
        state.plateSeed += 1;
        const plate = viewport.applyAppearance({
          variant: state.variant,
          city: state.city,
          plateSeed: state.plateSeed,
        });
        syncPlateUI(plate);
      }
    }
  });

  window.addEventListener('keyup', e => {
    pressedKeys.delete(e.code);
  });
  window.addEventListener('blur', () => pressedKeys.clear());

  // Main animation loop
  let lastNow = performance.now();
  function frame(now) {
    const dt = Math.min(0.08, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;
    const fwd = (pressedKeys.has('KeyW') ? 1 : 0) - (pressedKeys.has('KeyS') ? 1 : 0);
    const right = (pressedKeys.has('KeyD') ? 1 : 0) - (pressedKeys.has('KeyA') ? 1 : 0);
    const up = (pressedKeys.has('KeyE') ? 1 : 0) - (pressedKeys.has('KeyQ') ? 1 : 0);
    const boost = pressedKeys.has('ShiftLeft') || pressedKeys.has('ShiftRight');
    if (fwd || right || up) {
      viewport.moveByInput(fwd, right, up, dt, boost);
    }
    viewport.tick(dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Sync initial viewport settings
  viewport.setLightingPreset(state.lighting);
  viewport.setLampsEnabled(state.lamps);
  viewport.setShadowsEnabled(state.shadows);
  viewport.setSunAzimuth(state.sunAzimuth);
  viewport.setMotionMode(state.motion);
  viewport.setRoadVisible(state.road);
  viewport.setFov(state.fov);

  populateCitySelect();
  syncCategoryPills();
  syncMotionUI();
  syncLightingUI();
  syncCamButtons();

  // Expose live inspection & QA handle
  window.__vehicleStudio = {
    state,
    viewport,
    audio: studioAudio,
    setVehicle: (variant, opts = {}) => {
      if (!PARKED_VEHICLES.some(v => v.variant === variant)) return false;
      state.variant = variant;
      const entry = findVehicleEntry(variant);
      if (state.category !== 'all' && entry && entry.category !== state.category) {
        state.category = 'all';
        syncCategoryPills();
      }
      populateVehicleSelect();
      return loadCurrentVehicle({ resetCamera: Boolean(opts.resetCamera) });
    },
    setCity: city => {
      state.city = normalizeCityStyle(city);
      const selCity = document.getElementById('sel-city');
      if (selCity) selCity.value = state.city;
      populateVehicleSelect();
      return loadCurrentVehicle({ resetCamera: false });
    },
    setTier: tier => {
      if (!TIERS.includes(tier)) return false;
      state.tier = tier;
      return loadCurrentVehicle({ resetCamera: false });
    },
    setLighting: presetId => {
      applyLightingPreset(presetId);
      return state.lighting;
    },
    setLamps: enabled => {
      state.lamps = Boolean(enabled);
      state.lampsUserOverride = true;
      viewport.setLampsEnabled(state.lamps);
      syncLightingUI();
      return state.lamps;
    },
    setMotion: mode => {
      state.motion = viewport.setMotionMode(mode);
      state.paused = false;
      viewport.setMotionPaused(false);
      syncMotionUI();
      return state.motion;
    },
    setCamera: (preset, immediate = true) => {
      if (!CAMERA_PRESETS.includes(preset)) return false;
      state.camPreset = preset;
      syncCamButtons();
      viewport.flyToPreset(preset, immediate);
      return true;
    },
    rerollPlate: () => {
      state.plateSeed += 1;
      const plate = viewport.applyAppearance({
        variant: state.variant,
        city: state.city,
        plateSeed: state.plateSeed,
      });
      syncPlateUI(plate);
      return plate;
    },
    getDebugState: () => viewport.getDebugState(),
  };

  // Bootstrap manifest + optional R2 cache-busting versions
  (async () => {
    try {
      const [mResp, vResp] = await Promise.all([
        fetch(`./${ASSET_PREFIX}/manifest.json`),
        fetch('./r2-versions.json').catch(() => null),
      ]);
      if (mResp.ok) {
        manifest = await mResp.json();
      }
      if (vResp && vResp.ok) {
        r2Versions = await vResp.json().catch(() => null);
      }
    } catch {
      // Fallback smoothly to PARKED_VEHICLES table if manifest fetch fails
    }

    if (!query.variant && manifest?.defaultVehicle) {
      state.variant = manifest.defaultVehicle;
    }
    if (query.variant && !query.category) {
      state.category = 'all';
    }
    syncCategoryPills();
    populateVehicleSelect();
    await loadCurrentVehicle({ resetCamera: true });
  })();
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.getElementById('view-primary')) {
  initVehicleStudioApp();
}
