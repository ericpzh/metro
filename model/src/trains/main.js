import { TrainViewport, buildThreeCarAssemblyItems } from './viewer.js';
import { createWorkbenchController } from './workbench.js';
import { initStudioChrome, setText, t } from '../studio-i18n.js';
import { CITY_STYLE_IDS, cityLineColourPresets } from '../../../game/src/sim/cityStyles.ts';

const CITY_LABELS = {
  guangzhou: ['广州', 'Guangzhou'],
  shenzhen: ['深圳', 'Shenzhen'],
  shanghai: ['上海', 'Shanghai'],
  beijing: ['北京', 'Beijing'],
  chengdu: ['成都', 'Chengdu'],
  chongqing: ['重庆', 'Chongqing'],
  wuhan: ['武汉', 'Wuhan'],
  nanjing: ['南京', 'Nanjing'],
  tianjin: ['天津', 'Tianjin'],
  hangzhou: ['杭州', 'Hangzhou'],
  xian: ['西安', "Xi'an"],
  zhengzhou: ['郑州', 'Zhengzhou'],
};

initStudioChrome('trains');
function applyTrainsLocale() {
  setText('[data-page-view="studio"]', '3D 预览', 'Live 3D Studio');
  const labels = document.querySelectorAll('aside .ctrl-head label');
  const labelMap = [
    ['车型', 'Stock Class'],
    ['编组模式', 'Assembly'],
    ['模块', 'Module'],
    ['受流方式', 'Power'],
    ['精细度', 'LOD Tier'],
    ['城市风格', 'City Style'],
    ['线路涂装色', 'Line Livery'],
    ['检查辅助', 'Inspection'],
  ];
  labels.forEach((el, i) => {
    if (labelMap[i]) el.textContent = t(labelMap[i][0], labelMap[i][1]);
  });
  setText('[data-stock="SHARED"]', '通用', 'Shared');
  setText('[data-assembly="single"]', '单模块', 'Single Module');
  setText('[data-assembly="consist"]', '三节编组', '3-Car Consist');
  setText('[data-power="catenary"]', '受电弓', 'Catenary (Pantograph)');
  setText('[data-power="third-rail"]', '第三轨', 'Third Rail');
  setText('[data-tier="high"]', '高模', 'High');
  setText('[data-tier="balanced"]', '均衡', 'Balanced');
  setText('[data-tier="low"]', '低模', 'Low');
  setText('[data-source="staging"]', '暂存 (Blender)', 'Staging (Blender)');
  setText('[data-source="shipped"]', '正式版 (Unity)', 'Shipped (Unity)');
  setText('[data-source="compare"]', '并排对比', 'Side-by-Side 3D');
  setText('#btn-refresh', '重载', 'Reload');
  setText('#btn-snapshot', '截图', 'Snapshot');
  setText('#btn-reset-cam', '重置视角', 'Reset');
  setText('[data-cam="cab-nose"]', '车头', 'Cab');
  setText('[data-cam="overview"]', '全列', 'Overview');
  setText('[data-cam="side"]', '侧视', 'Side');
  setText('[data-cam="driver-door"]', '司机门', 'Crew Door');
  setText('[data-cam="driver-cab"]', '驾驶室', 'Driver Cab');
  setText('[data-cam="doorway"]', '车门', 'Door');
  setText('[data-cam="interior"]', '客舱', 'Interior');
  setText('[data-cam="bogie"]', '转向架', 'Bogie');
  setText('[data-cam="pantograph"]', '受电弓', 'Panto');
  setText('[data-cam="gangway"]', '贯通道', 'Gangway');
  setText('[data-cam="coupler"]', '重联', 'Coupler');
  setText('#door-play', '开关门', 'Doors');
  setText('#door-close', '关闭', 'Closed');
  setText('#door-plug', '塞拉 18%', 'Plug 18%');
  setText('#door-open', '全开', 'Open');
  setText('[data-bank="plus"]', '+Y 站台侧', '+Y Platform');
  setText('[data-bank="minus"]', '-Y 非站台侧', '-Y Offside');
  setText('[data-bank="both"]', '两侧', 'Both');
  setText('#dlg-close', '关闭', 'Close');
  const setCheckText = (id, zh, en) => {
    const input = document.getElementById(id);
    if (input?.parentElement) {
      input.parentElement.lastChild.textContent = ' ' + t(zh, en);
    }
  };
  setCheckText('chk-guides', '轨道与站台', 'Track & Platform');
  setCheckText('chk-cutaway', '剖切车顶', 'Cutaway Roof');
  setCheckText('chk-wireframe', '线框', 'Wireframe');
  setCheckText('chk-dark', '深色背景', 'Dark Studio');
  setText('#status', 'WASD / QE 移动 · 拖拽旋转 · 右键平移 · 滚轮缩放', 'WASD / QE to move · Drag to orbit · Right-drag to pan · Scroll to zoom');
}
applyTrainsLocale();

const DEFAULT_LIVERY = { A: '#edcf3b', B: '#00679e', C: '#01824a', D: '#364c9c', L: '#c70541', SHARED: '#00679e' };

const state = {
  catalog: null,
  pageView: 'studio',
  stock: 'A',
  assembly: 'single', // 'single' | 'consist'
  partSlug: 'train-a-cab-lead',
  power: 'catenary',  // 'catenary' | 'third-rail'
  tier: 'high',       // 'high' | 'balanced' | 'low'
  source: 'staging',  // 'staging' | 'shipped' | 'compare'
  city: 'guangzhou',
  lineId: '1',
  livery: '#edcf3b',
  guides: true,
  cutaway: false,
  wireframe: false,
  dark: false,
  doorPhase: 0,
  doorBank: 'plus',
  doorPlaying: false,
  doorDir: 1,
  camPreset: 'cab-nose',
  bust: Date.now(),
  hosted: false,
};

const modal = document.getElementById('modal-dlg');
const dlgTitle = document.getElementById('dlg-title');
const dlgBody = document.getElementById('dlg-body');
document.getElementById('dlg-close').onclick = () => modal.close();
modal.addEventListener('click', e => { if (e.target === modal) modal.close(); });
function openModal(title, html) {
  dlgTitle.textContent = title;
  dlgBody.innerHTML = html;
  modal.showModal();
}

// Primary and secondary (for Side-by-Side 3D compare) viewports with lockstep camera sync
const viewPrimaryEl = document.getElementById('view-primary');
const viewSecondaryEl = document.getElementById('view-secondary');
const stagePanesEl = document.getElementById('stage-panes');

let primaryVp, secondaryVp;
primaryVp = new TrainViewport(viewPrimaryEl, {
  onCameraChange(pos, target) {
    if (state.source === 'compare' && secondaryVp) secondaryVp.copyCameraFrom(pos, target);
  },
});
secondaryVp = new TrainViewport(viewSecondaryEl, {
  onCameraChange(pos, target) {
    if (state.source === 'compare' && primaryVp) primaryVp.copyCameraFrom(pos, target);
  },
});

const workbench = createWorkbenchController({
  onSelectPart(part) {
    state.stock = part.stock || 'SHARED';
    state.assembly = 'single';
    state.partSlug = part.slug;
    state.livery = DEFAULT_LIVERY[state.stock] || '#00679e';
    switchPageView('studio');
    syncControls();
    reloadScene(true);
  },
  onExportPart: handleExportPart,
  onInspectPart: handleInspectPart,
  onPromotePart: handlePromotePart,
  openModal,
});

function setStatus(msg) {
  document.getElementById('status').textContent = msg;
}

function getPartsForStock(stock) {
  const all = state.catalog?.parts || [];
  return stock === 'SHARED' ? all.filter(p => !p.stock) : all.filter(p => p.stock === stock);
}

function getActivePart() {
  return (state.catalog?.parts || []).find(p => p.slug === state.partSlug) || getPartsForStock(state.stock)[0] || null;
}

function buildGlbUrl(source, tier, file) {
  if (source === 'shipped') {
    return state.hosted ? `./train-unity-models/${file}` : `./train-unity-models/${file}?v=${state.bust}`;
  }
  return `./train-blender-staging/${tier}/${file}?v=${state.bust}`;
}

function buildItemsForSource(source) {
  const tier = source === 'shipped' ? 'high' : state.tier;
  if (state.assembly === 'consist' && state.stock !== 'SHARED') {
    const spec = state.catalog?.stocks?.[state.stock];
    return buildThreeCarAssemblyItems(state.stock, state.power, f => buildGlbUrl(source, tier, f), spec);
  }
  const part = getActivePart();
  if (!part) return [];
  return [{ url: buildGlbUrl(source, tier, part.file), x: 0, rotY: 0 }];
}

let loadSeq = 0;
async function reloadScene(resetCam = false) {
  const seq = ++loadSeq;
  const part = getActivePart();
  const stockSpec = state.stock !== 'SHARED' ? state.catalog?.stocks?.[state.stock] : null;
  const statsPill = document.getElementById('stats-pill');
  const specTag = document.getElementById('spec-tag');
  const badgePrimary = document.getElementById('badge-primary');
  const badgeSecondary = document.getElementById('badge-secondary');

  const isCompare = state.source === 'compare';
  viewSecondaryEl.hidden = !isCompare;
  stagePanesEl.classList.toggle('compare-mode', isCompare);
  primaryVp.resize();
  if (isCompare) secondaryVp.resize();

  const primarySource = state.source === 'shipped' ? 'shipped' : 'staging';
  badgePrimary.textContent = primarySource === 'shipped'
    ? 'SHIPPED · UNITY'
    : `STAGING · BLENDER (${state.tier.toUpperCase()})`;
  badgePrimary.classList.toggle('badge-unity', primarySource === 'shipped');
  badgeSecondary.textContent = 'SHIPPED · UNITY';

  const label = state.assembly === 'consist' && state.stock !== 'SHARED'
    ? `Type ${state.stock} · 3-Car ${state.power === 'catenary' ? 'Overhead' : 'Third-Rail'} Consist`
    : (part ? `${part.stock ? 'Type ' + part.stock : 'Shared'} · ${part.slug}` : '—');
  specTag.textContent = label;
  statsPill.textContent = 'Loading GLB…';
  setStatus(`Loading ${label}…`);

  const opts = {
    stockSpec,
    liveryHex: state.livery,
    city: state.city,
    lineId: state.lineId,
    wireframe: state.wireframe,
    cutaway: state.cutaway,
    doorPhase: state.doorPhase,
    doorBank: state.doorBank,
  };

  try {
    const pItems = buildItemsForSource(primarySource);
    const pMeta = await primaryVp.loadAssembly(pItems, opts);
    if (seq !== loadSeq) return;

    primaryVp.setGuidesVisible(state.guides, stockSpec?.width || 3.0);
    primaryVp.setDarkTheme(state.dark);

    if (isCompare) {
      const sItems = buildItemsForSource('shipped');
      const sMeta = await secondaryVp.loadAssembly(sItems, opts);
      if (seq !== loadSeq) return;
      secondaryVp.setGuidesVisible(state.guides, stockSpec?.width || 3.0);
      secondaryVp.setDarkTheme(state.dark);
      document.getElementById('spec-tag-secondary').textContent = `${sMeta.triangles.toLocaleString()} tris · ${sMeta.doors} doors`;
    }

    statsPill.textContent = `${pMeta.triangles.toLocaleString()} tris · ${pMeta.meshes} meshes · ${pMeta.doors} doors`;
    document.getElementById('lod-tri-meta').textContent = `${pMeta.triangles.toLocaleString()} tris`;
    setStatus(`Ready · ${pMeta.clips.length ? pMeta.clips.join(' / ') : 'Static module'}`);

    if (resetCam) {
      const kind = state.assembly === 'consist' ? 'cab' : (part?.kind || 'cab');
      const lamp = state.assembly === 'consist' ? 'head' : (part?.lamp || 'head');
      const preset = state.assembly === 'consist' ? 'overview' : (kind === 'cab' ? state.camPreset : 'overview');
      primaryVp.flyToPreset(preset, kind, lamp, true);
      if (isCompare) secondaryVp.copyCameraFrom(primaryVp.camera.position, primaryVp.controls.target);
    }
  } catch (err) {
    statsPill.textContent = 'Load failed';
    setStatus(`Error: ${err.message}`);
  }
}

function updateDoorPhaseUI() {
  document.getElementById('door-scrub').value = String(state.doorPhase);
  const pct = Math.round(state.doorPhase * 100);
  const label = state.doorPhase <= 0.005
    ? 'Closed · 0.00'
    : state.doorPhase <= 0.185
      ? `Plug · ${pct}%`
      : state.doorPhase >= 0.995
        ? 'Open · 1.00'
        : `Slide · ${pct}%`;
  document.getElementById('door-phase').textContent = label;
  primaryVp.setDoorPose(state.doorPhase, state.doorBank);
  if (state.source === 'compare') secondaryVp.setDoorPose(state.doorPhase, state.doorBank);
}

function syncControls() {
  // Stock pills
  for (const b of document.querySelectorAll('#stock-pills button')) {
    b.classList.toggle('active', b.dataset.stock === state.stock);
  }
  const spec = state.catalog?.stocks?.[state.stock];
  document.getElementById('stock-spec-meta').textContent = spec
    ? `${spec.width}m × ${spec.length}m · ${spec.doorsPerSide} doors`
    : 'Shared Parts';

  const isShared = state.stock === 'SHARED';
  if (isShared) state.assembly = 'single';
  document.getElementById('assembly-block').hidden = isShared;
  document.getElementById('module-block').hidden = state.assembly === 'consist';
  document.getElementById('power-block').hidden = state.assembly !== 'consist';
  document.getElementById('assembly-meta').textContent = state.assembly === 'consist' ? '3-Car Live Assembly' : 'Single Module';

  for (const b of document.querySelectorAll('#assembly-seg button')) {
    b.classList.toggle('active', b.dataset.assembly === state.assembly);
  }
  for (const b of document.querySelectorAll('#power-seg button')) {
    b.classList.toggle('active', b.dataset.power === state.power);
  }
  for (const b of document.querySelectorAll('#tier-seg button')) {
    b.classList.toggle('active', b.dataset.tier === state.tier);
    b.disabled = state.source === 'shipped';
  }
  for (const b of document.querySelectorAll('#source-seg button')) {
    b.classList.toggle('active', b.dataset.source === state.source);
  }
  for (const b of document.querySelectorAll('#bank-seg button')) {
    b.classList.toggle('active', b.dataset.bank === state.doorBank);
  }

  // Populate module select
  const list = getPartsForStock(state.stock);
  const sel = document.getElementById('part-select');
  sel.innerHTML = '';
  if (!list.some(p => p.slug === state.partSlug) && list.length > 0) {
    state.partSlug = list[0].slug;
  }
  list.forEach((p, idx) => {
    const opt = document.createElement('option');
    opt.value = p.slug;
    opt.textContent = `${p.slug} (${p.kind})`;
    if (p.slug === state.partSlug) {
      opt.selected = true;
      document.getElementById('part-count').textContent = `${idx + 1} / ${list.length}`;
    }
    sel.appendChild(opt);
  });

  // City style selector
  const citySel = document.getElementById('city-style');
  if (citySel) {
    citySel.value = state.city;
    const cityIdx = Math.max(0, CITY_STYLE_IDS.indexOf(state.city));
    document.getElementById('city-count').textContent = `${cityIdx + 1} / ${CITY_STYLE_IDS.length}`;
  }

  // Swatches
  document.getElementById('livery-label').textContent = state.livery.toLowerCase();
  document.getElementById('livery-custom').value = state.livery;
  for (const b of document.querySelectorAll('#livery-swatches button')) {
    b.classList.toggle('active', b.dataset.hex.toLowerCase() === state.livery.toLowerCase());
  }
}

function switchPageView(view) {
  state.pageView = view;
  document.getElementById('studio-workspace').hidden = view !== 'studio';
  document.getElementById('workbench-panel').hidden = view !== 'workbench';
  for (const b of document.querySelectorAll('.page-switch button')) {
    b.classList.toggle('active', b.dataset.pageView === view);
  }
  if (view === 'studio') {
    primaryVp.resize();
    if (state.source === 'compare') secondaryVp.resize();
  }
}

function applyHostedReadOnlyMode() {
  state.hosted = true;
  state.source = 'shipped';
  const pageSwitch = document.querySelector('.page-switch');
  if (pageSwitch) pageSwitch.hidden = true;
  for (const sel of ['#blender-status-box', '[data-source="staging"]', '[data-source="compare"]', '#btn-refresh']) {
    const el = document.querySelector(sel);
    if (el) el.hidden = true;
  }
}

async function fetchCatalog() {
  const pill = document.getElementById('blender-status-pill');
  const summary = document.getElementById('blender-status-summary');
  try {
    const r = await fetch('./api/blender-trains/catalog');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    state.catalog = await r.json();
    const st = state.catalog.status;
    pill.textContent = st.blender?.available ? `Blender ${st.blender.version}` : 'Offline';
    pill.className = 'status-pill ' + (st.blender?.available ? 'ready' : 'offline');
    summary.textContent = `${st.migratedBlends}/${st.totalParts} .blend · Staged H:${st.staged.high} B:${st.staged.balanced} L:${st.staged.low} · Promoted:${st.promotedParts}`;
    workbench.setCatalog(state.catalog);
  } catch (err) {
    try {
      const staticRes = await fetch('./train-catalog.json');
      if (!staticRes.ok) throw new Error(`HTTP ${staticRes.status}`);
      state.catalog = await staticRes.json();
      applyHostedReadOnlyMode();
    } catch {
      pill.textContent = 'API error';
      pill.className = 'status-pill offline';
      summary.textContent = err.message;
    }
  }
}

async function handleExportPart(slug) {
  const target = slug || state.partSlug;
  const pill = document.getElementById('blender-status-pill');
  pill.textContent = 'Exporting…';
  pill.className = 'status-pill busy';
  setStatus(`Running Blender 5.3 export + render for ${target}…`);
  try {
    const r = await fetch('./api/blender-trains/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: target, tiers: 'high,balanced,low', render: true }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
    state.bust = Date.now();
    await fetchCatalog();
    if (target === state.partSlug || state.assembly === 'consist') await reloadScene(false);
    setStatus(`Exported ${target} (glTF 0e/0w)`);
  } catch (err) {
    openModal(`Export Failed: ${target}`, `<pre>${err.message}</pre>`);
    await fetchCatalog();
  }
}

async function handleInspectPart(slug) {
  const target = slug || state.partSlug;
  setStatus(`Auditing ${target} in Blender 5.3…`);
  try {
    const r = await fetch('./api/blender-trains/inspect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: target }),
    });
    const data = await r.json();
    openModal(`Blender Audit · ${target}`, `<pre>${JSON.stringify(data, null, 2)}</pre>`);
    setStatus(`Audit complete for ${target}`);
  } catch (err) {
    openModal(`Audit Error · ${target}`, `<pre>${err.message}</pre>`);
  }
}

async function handlePromotePart(slug) {
  const target = slug || state.partSlug;
  if (!confirm(`Promote validated Blender GLBs for "${target}" into Unity Generated/Models/? (Existing .meta GUIDs are preserved.)`)) return;
  setStatus(`Promoting ${target} to Unity…`);
  try {
    const r = await fetch('./api/blender-trains/promote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: target }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
    state.bust = Date.now();
    await fetchCatalog();
    openModal(`Promoted · ${target}`, `<pre>${JSON.stringify(data, null, 2)}</pre>`);
    setStatus(`Promoted ${target} to Unity`);
  } catch (err) {
    openModal(`Promote Error · ${target}`, `<pre>${err.message}</pre>`);
  }
}

// Populate City Style select + dynamic city line livery swatches
const citySelectEl = document.getElementById('city-style');
for (const cid of CITY_STYLE_IDS) {
  const opt = document.createElement('option');
  opt.value = cid;
  const pair = CITY_LABELS[cid];
  opt.textContent = pair ? t(pair[0], pair[1]) : cid;
  citySelectEl.appendChild(opt);
}

const swatchWrap = document.getElementById('livery-swatches');
function rebuildCitySwatches(pickFirstLine = false) {
  const presets = cityLineColourPresets(state.city).slice(0, 8);
  swatchWrap.innerHTML = '';
  if (pickFirstLine && presets.length) {
    state.lineId = presets[0].id;
    state.livery = presets[0].colour;
  }
  const cityPair = CITY_LABELS[state.city];
  const cityLabel = cityPair ? t(cityPair[0], cityPair[1]) : state.city;
  for (const preset of presets) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.dataset.hex = preset.colour;
    b.dataset.lineId = preset.id;
    b.title = `${cityLabel} L${preset.id} (${preset.colour})`;
    b.style.background = preset.colour;
    b.onclick = () => {
      state.lineId = preset.id;
      state.livery = preset.colour;
      syncControls();
      primaryVp.applyLivery(preset.colour);
      primaryVp.applyCityStyle(state.city, state.lineId, state.livery);
      if (state.source === 'compare') {
        secondaryVp.applyLivery(preset.colour);
        secondaryVp.applyCityStyle(state.city, state.lineId, state.livery);
      }
    };
    swatchWrap.appendChild(b);
  }
}

function setCityStyle(nextCity, pickFirstLine = true) {
  state.city = CITY_STYLE_IDS.includes(nextCity) ? nextCity : 'guangzhou';
  rebuildCitySwatches(pickFirstLine);
  syncControls();
  primaryVp.applyLivery(state.livery);
  primaryVp.applyCityStyle(state.city, state.lineId, state.livery);
  if (state.source === 'compare') {
    secondaryVp.applyLivery(state.livery);
    secondaryVp.applyCityStyle(state.city, state.lineId, state.livery);
  }
}

citySelectEl.addEventListener('change', e => setCityStyle(e.target.value, true));
for (const b of document.querySelectorAll('.step-btn[data-step="city"]')) {
  b.onclick = () => {
    const i = Math.max(0, CITY_STYLE_IDS.indexOf(state.city));
    const next = (i + Number(b.dataset.dir) + CITY_STYLE_IDS.length) % CITY_STYLE_IDS.length;
    setCityStyle(CITY_STYLE_IDS[next], true);
  };
}
rebuildCitySwatches(false);

// Wire UI events
document.querySelector('.page-switch').addEventListener('click', e => {
  const b = e.target.closest('button[data-page-view]');
  if (b) switchPageView(b.dataset.pageView);
});

document.getElementById('stock-pills').addEventListener('click', e => {
  const b = e.target.closest('button[data-stock]');
  if (!b) return;
  state.stock = b.dataset.stock;
  state.livery = DEFAULT_LIVERY[state.stock] || state.livery;
  const list = getPartsForStock(state.stock);
  if (list.length) state.partSlug = list[0].slug;
  syncControls();
  reloadScene(true);
});

document.getElementById('assembly-seg').addEventListener('click', e => {
  const b = e.target.closest('button[data-assembly]');
  if (!b) return;
  state.assembly = b.dataset.assembly;
  syncControls();
  reloadScene(true);
});

document.getElementById('power-seg').addEventListener('click', e => {
  const b = e.target.closest('button[data-power]');
  if (!b) return;
  state.power = b.dataset.power;
  syncControls();
  reloadScene(false);
});

document.getElementById('tier-seg').addEventListener('click', e => {
  const b = e.target.closest('button[data-tier]');
  if (!b || b.disabled) return;
  state.tier = b.dataset.tier;
  syncControls();
  reloadScene(false);
});

document.getElementById('source-seg').addEventListener('click', e => {
  const b = e.target.closest('button[data-source]');
  if (!b) return;
  state.source = b.dataset.source;
  syncControls();
  reloadScene(false);
});

document.getElementById('part-select').addEventListener('change', e => {
  state.partSlug = e.target.value;
  syncControls();
  reloadScene(true);
});

for (const b of document.querySelectorAll('.step-btn[data-step="part"]')) {
  b.onclick = () => {
    const list = getPartsForStock(state.stock);
    if (!list.length) return;
    const i = list.findIndex(p => p.slug === state.partSlug);
    const next = (i + Number(b.dataset.dir) + list.length) % list.length;
    state.partSlug = list[next].slug;
    syncControls();
    reloadScene(true);
  };
}

document.getElementById('livery-custom').addEventListener('input', e => {
  state.livery = e.target.value;
  syncControls();
  primaryVp.applyLivery(state.livery);
  primaryVp.applyCityStyle(state.city, state.lineId, state.livery);
  if (state.source === 'compare') {
    secondaryVp.applyLivery(state.livery);
    secondaryVp.applyCityStyle(state.city, state.lineId, state.livery);
  }
});

document.getElementById('chk-guides').addEventListener('change', e => {
  state.guides = e.target.checked;
  const w = state.catalog?.stocks?.[state.stock]?.width || 3.0;
  primaryVp.setGuidesVisible(state.guides, w);
  secondaryVp.setGuidesVisible(state.guides, w);
});
document.getElementById('chk-cutaway').addEventListener('change', e => {
  state.cutaway = e.target.checked;
  primaryVp.setCutaway(state.cutaway);
  secondaryVp.setCutaway(state.cutaway);
});
document.getElementById('chk-wireframe').addEventListener('change', e => {
  state.wireframe = e.target.checked;
  primaryVp.setWireframe(state.wireframe);
  secondaryVp.setWireframe(state.wireframe);
});
document.getElementById('chk-dark').addEventListener('change', e => {
  state.dark = e.target.checked;
  primaryVp.setDarkTheme(state.dark);
  secondaryVp.setDarkTheme(state.dark);
});

// Class 700/0 camera preset bar
document.getElementById('cam-presets').addEventListener('click', e => {
  const b = e.target.closest('button[data-cam]');
  if (!b) return;
  state.camPreset = b.dataset.cam;
  for (const btn of document.querySelectorAll('#cam-presets button')) btn.classList.toggle('active', btn === b);
  const part = getActivePart();
  const kind = state.assembly === 'consist' ? 'cab' : (part?.kind || 'cab');
  const lamp = state.assembly === 'consist' ? 'head' : (part?.lamp || 'head');
  primaryVp.flyToPreset(state.camPreset, kind, lamp, false);
});

document.getElementById('btn-reset-cam').onclick = () => {
  const part = getActivePart();
  const kind = state.assembly === 'consist' ? 'cab' : (part?.kind || 'cab');
  const lamp = state.assembly === 'consist' ? 'head' : (part?.lamp || 'head');
  primaryVp.flyToPreset(state.camPreset, kind, lamp, false);
};
document.getElementById('btn-refresh').onclick = async () => {
  state.bust = Date.now();
  await fetchCatalog();
  await reloadScene(false);
};
document.getElementById('btn-snapshot').onclick = () => {
  const a = document.createElement('a');
  a.href = primaryVp.snapshotDataUrl();
  a.download = `${state.assembly === 'consist' ? `consist-${state.stock}` : state.partSlug}-${state.camPreset}.png`;
  a.click();
};

// Door playback bar
const playBtn = document.getElementById('door-play');
playBtn.onclick = () => {
  state.doorPlaying = !state.doorPlaying;
  if (state.doorPlaying) {
    state.doorDir = state.doorPhase >= 0.99 ? -1 : 1;
  }
  playBtn.textContent = state.doorPlaying ? t('暂停', 'Pause') : t('开关门', 'Doors');
};
document.getElementById('door-close').onclick = () => { state.doorPlaying = false; playBtn.textContent = t('开关门', 'Doors'); state.doorPhase = 0; updateDoorPhaseUI(); };
document.getElementById('door-plug').onclick = () => { state.doorPlaying = false; playBtn.textContent = t('开关门', 'Doors'); state.doorPhase = 0.18; updateDoorPhaseUI(); };
document.getElementById('door-open').onclick = () => { state.doorPlaying = false; playBtn.textContent = t('开关门', 'Doors'); state.doorPhase = 1; updateDoorPhaseUI(); };
document.getElementById('door-scrub').addEventListener('input', e => {
  state.doorPlaying = false;
  playBtn.textContent = t('开关门', 'Doors');
  state.doorPhase = parseFloat(e.target.value);
  updateDoorPhaseUI();
});
document.getElementById('bank-seg').addEventListener('click', e => {
  const b = e.target.closest('button[data-bank]');
  if (!b) return;
  state.doorBank = b.dataset.bank;
  syncControls();
  updateDoorPhaseUI();
});

// Blender footer buttons
document.getElementById('btn-reexport').onclick = () => handleExportPart(state.partSlug);
document.getElementById('btn-inspect').onclick = () => handleInspectPart(state.partSlug);
document.getElementById('btn-promote').onclick = () => handlePromotePart(state.partSlug);
document.getElementById('wb-refresh').onclick = fetchCatalog;

// Keyboard shortcuts + WASD / QE camera movement
const heldKeys = new Set();
const MOVE_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
let shiftHeld = false;

window.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Shift') { shiftHeld = true; return; }
  if (state.pageView === 'studio' && MOVE_CODES.has(e.code)) {
    heldKeys.add(e.code);
    e.preventDefault();
    return;
  }
  if (e.key === ' ') { e.preventDefault(); playBtn.click(); }
  else if (e.key === 'r' || e.key === 'R') document.getElementById('btn-reset-cam').click();
  else if (e.key === '[') document.querySelector('.step-btn[data-dir="-1"]')?.click();
  else if (e.key === ']') document.querySelector('.step-btn[data-dir="1"]')?.click();
});
window.addEventListener('keyup', e => {
  if (e.key === 'Shift') shiftHeld = false;
  heldKeys.delete(e.code);
});
window.addEventListener('blur', () => { heldKeys.clear(); shiftHeld = false; });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { heldKeys.clear(); shiftHeld = false; }
});

// Animation loop
let lastTs = performance.now();
function frame(ts) {
  const dt = Math.min(0.1, (ts - lastTs) / 1000);
  lastTs = ts;
  if (state.pageView === 'studio' && heldKeys.size > 0) {
    const fwd = (heldKeys.has('KeyW') || heldKeys.has('ArrowUp') ? 1 : 0)
      - (heldKeys.has('KeyS') || heldKeys.has('ArrowDown') ? 1 : 0);
    const right = (heldKeys.has('KeyD') || heldKeys.has('ArrowRight') ? 1 : 0)
      - (heldKeys.has('KeyA') || heldKeys.has('ArrowLeft') ? 1 : 0);
    const up = (heldKeys.has('KeyE') ? 1 : 0) - (heldKeys.has('KeyQ') ? 1 : 0);
    primaryVp.moveByInput(fwd, right, up, dt, shiftHeld);
  }
  if (state.doorPlaying) {
    state.doorPhase += dt * 0.5 * state.doorDir; // 2s full cycle matching sim TRAIN_DOOR_TRAVEL
    if (state.doorPhase >= 1) {
      state.doorPhase = 1;
      state.doorDir = -1;
    } else if (state.doorPhase <= 0) {
      state.doorPhase = 0;
      state.doorDir = 1;
    }
    updateDoorPhaseUI();
  }
  primaryVp.tick(dt);
  if (state.source === 'compare') secondaryVp.tick(dt);
  requestAnimationFrame(frame);
}

// Init
(async function init() {
  const params = new URLSearchParams(location.search);
  if (params.get('stock')) state.stock = params.get('stock').toUpperCase();
  if (params.get('part')) state.partSlug = params.get('part');
  if (params.get('city') && CITY_STYLE_IDS.includes(params.get('city').toLowerCase())) {
    state.city = params.get('city').toLowerCase();
    rebuildCitySwatches(true);
  }
  await fetchCatalog();
  syncControls();
  await reloadScene(true);
  requestAnimationFrame(frame);
})();
