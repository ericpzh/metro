import { TrainViewport, buildConsistAssemblyItems } from './viewer.js';
import { STUDIO_TRACK_LENGTH } from './track.js';
import { stockSupportsPsd } from './psd.js';
import { DEFAULT_LIGHTING_PRESET, DEFAULT_SUN_AZIMUTH_DEG, LIGHTING_PRESET_IDS } from './lighting.js';
import { createWorkbenchController } from './workbench.js';
import { initStudioChrome, localizeCity, markStudioLocaleReady, msg, setMsg, setMsgAttr } from '../studio-i18n.js';
import { BROADCAST_MANDARIN_DURATION_S, CITY_STYLE_IDS, cityLineColourPresets, cityUsesCantoneseBroadcast } from '../../../game/src/sim/cityStyles.ts';
import { createStudioAudio } from '../studio-audio.js';
import { trackStudioModelViews } from '../studio-stats.js';
import { createDoorCycleController, createStationRunController, STATION_RUN_PHASES } from './sound-events.js';

const RUN_TOTAL_DURATION_S = STATION_RUN_PHASES.reduce((sum, p) => sum + p.duration, 0);
const RUN_PHASE_STARTS = [];
{
  let cursor = 0;
  for (const phase of STATION_RUN_PHASES) {
    RUN_PHASE_STARTS.push({ ...phase, start: cursor, end: cursor + phase.duration });
    cursor += phase.duration;
  }
}

function formatRunTime(sec) {
  const s = Math.max(0, Math.round(Number.isFinite(sec) ? sec : 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const DELAYED_CUE_SPANS = Object.freeze({
  'swing-door-open': 0.56,
  'swing-door-close': 0.41,
  'door-close-movement': 1.45,
  'door-open-movement': 3.60,
});

function resolveRunCuesAt(timeS) {
  const t = Math.max(0, Math.min(RUN_TOTAL_DURATION_S, timeS));
  const out = [];
  for (const p of RUN_PHASE_STARTS) {
    const local = t - p.start;
    if (local < 0) break;
    if (p.cue) {
      const naturalSpan = p.cue.maxDuration > 0 ? p.cue.maxDuration : p.duration;
      // Only loop warning alarms intentionally bridge into the next phase; other cues stop with their phase.
      const span = p.cue.loop ? naturalSpan : Math.min(naturalSpan, p.duration);
      if (local < span - 0.04) {
        let offset = (p.cue.offset ?? 0) + local;
        if (p.cue.loop && p.cue.loopEnd > p.cue.loopStart && offset >= p.cue.loopEnd) {
          offset = p.cue.loopStart + ((offset - p.cue.loopStart) % (p.cue.loopEnd - p.cue.loopStart));
        }
        out.push({
          ...p.cue,
          offset,
          maxDuration: p.cue.maxDuration > 0 ? Math.max(0.08, p.cue.maxDuration - local) : 0,
        });
      }
    }
    const delayedList = p.delayedCues ?? (p.delayedCue ? [p.delayedCue] : []);
    for (const d of delayedList) {
      if (local < d.at) continue;
      const dLocal = local - d.at;
      const span = d.cue.maxDuration > 0 ? d.cue.maxDuration : (DELAYED_CUE_SPANS[d.cue.id] ?? 1.2);
      if (dLocal < span - 0.04) {
        let offset = (d.cue.offset ?? 0) + dLocal;
        if (d.cue.loop && d.cue.loopEnd > d.cue.loopStart && offset >= d.cue.loopEnd) {
          offset = d.cue.loopStart + ((offset - d.cue.loopStart) % (d.cue.loopEnd - d.cue.loopStart));
        }
        out.push({
          ...d.cue,
          offset,
          maxDuration: d.cue.maxDuration > 0 ? Math.max(0.08, d.cue.maxDuration - dLocal) : 0,
        });
      }
    }
  }
  return out;
}

function localizeClipName(name) {
  if (name === 'OpenPlus') return msg('trains_clip_open_plus');
  if (name === 'OpenMinus') return msg('trains_clip_open_minus');
  return name;
}

function localizeTrainPart(part) {
  if (!part) return '—';
  if (part.slug === 'pantograph') return msg('trains_part_kind_pantograph');
  if (part.slug === 'collector-shoe') return msg('trains_part_kind_collector_shoe');
  if (part.kind === 'mark') {
    const cityKey = part.slug.replace(/^train-mark-/, '');
    return msg('trains_part_city_mark', { city: localizeCity(cityKey) });
  }
  const stockPrefix = part.stock
    ? msg('trains_part_stock_prefix', { stock: part.stock })
    : msg('trains_part_shared_prefix');
  if (part.kind === 'cab') {
    return `${stockPrefix}${msg(part.lamp === 'tail' ? 'trains_part_cab_trail' : 'trains_part_cab_lead')}`;
  }
  const kindLabel = msg(`trains_part_kind_${part.kind}`, null, part.kind);
  return `${stockPrefix}${kindLabel}`;
}

function localizePartOption(part) {
  if (!part) return '';
  if (part.slug === 'pantograph') return msg('trains_part_kind_pantograph');
  if (part.slug === 'collector-shoe') return msg('trains_part_kind_collector_shoe');
  if (part.kind === 'mark') {
    const cityKey = part.slug.replace(/^train-mark-/, '');
    return msg('trains_part_city_mark', { city: localizeCity(cityKey) });
  }
  if (part.kind === 'cab') {
    return msg(part.lamp === 'tail' ? 'trains_part_cab_trail' : 'trains_part_cab_lead');
  }
  return msg(`trains_part_kind_${part.kind}`, null, part.kind);
}

initStudioChrome('trains');
function applyTrainsLocale() {
  setMsgAttr('.page-switch', 'aria-label', 'trains_view_aria');
  setMsg('[data-page-view="studio"]', 'trains_tab_studio');
  const wbBtn = document.querySelector('[data-page-view="workbench"]');
  if (wbBtn?.firstChild) {
    wbBtn.firstChild.textContent = msg('trains_tab_library') + ' ';
  }
  const labels = document.querySelectorAll('aside .ctrl-head label');
  const labelKeys = [
    'trains_label_stock',
    'trains_label_assembly',
    'trains_label_module',
    'trains_label_power',
    'trains_label_tier',
    'trains_label_city',
    'trains_label_livery',
    'trains_label_inspection',
    'trains_label_lighting',
    'trains_label_fov',
    'trains_label_psd',
    'trains_label_doors',
  ];
  labels.forEach((el, i) => {
    if (labelKeys[i]) el.textContent = msg(labelKeys[i]);
  });
  setMsgAttr('#stock-pills', 'aria-label', 'trains_stock_aria');
  setMsgAttr('#assembly-seg', 'aria-label', 'trains_assembly_aria');
  setMsgAttr('#power-seg', 'aria-label', 'trains_power_aria');
  setMsgAttr('#tier-seg', 'aria-label', 'trains_tier_aria');
  setMsg('[data-tier="ultra"]', 'trains_tier_ultra');
  setMsg('[data-tier="high"]', 'trains_tier_high');
  setMsg('[data-tier="balanced"]', 'trains_tier_balanced');
  setMsg('[data-tier="low"]', 'trains_tier_low');
  setMsgAttr('#livery-swatches', 'aria-label', 'trains_livery_aria');
  setMsgAttr('#livery-custom', 'title', 'trains_livery_custom_title');
  setMsgAttr('#cam-presets', 'aria-label', 'trains_cam_aria');
  setMsgAttr('#lighting-seg', 'aria-label', 'trains_label_lighting');
  setMsg('[data-lighting="studio"]', 'trains_light_studio');
  setMsg('[data-lighting="daylight"]', 'trains_light_daylight');
  setMsg('[data-lighting="station"]', 'trains_light_station');
  setMsg('[data-lighting="night"]', 'trains_light_night');
  setMsgAttr('#sun-angle-slider', 'aria-label', 'trains_sun_angle_aria');
  setMsgAttr('#psd-seg', 'aria-label', 'trains_psd_aria');
  setMsg('#psd-meta', 'trains_psd_meta');
  setMsg('[data-psd="none"]', 'trains_psd_none');
  setMsg('[data-psd="full"]', 'trains_psd_full');
  setMsg('[data-psd="half"]', 'trains_psd_half');
  setMsgAttr('#bank-seg', 'aria-label', 'trains_bank_aria');
  setMsgAttr('[data-step="part"][data-dir="-1"]', 'title', 'trains_prev_part');
  setMsgAttr('[data-step="part"][data-dir="1"]', 'title', 'trains_next_part');
  setMsgAttr('[data-step="city"][data-dir="-1"]', 'title', 'trains_prev_city');
  setMsgAttr('[data-step="city"][data-dir="1"]', 'title', 'trains_next_city');
  setMsg('#power-block .ctrl-meta', 'trains_power_meta');
  setMsg('[data-stock="SHARED"]', 'trains_stock_shared');
  setMsg('[data-assembly="single"]', 'trains_assembly_single');
  setMsg('[data-assembly="consist"]', 'trains_assembly_consist');
  setMsg('[data-assembly="consist6"]', 'trains_assembly_consist6');
  setMsg('[data-power="catenary"]', 'trains_power_catenary');
  setMsg('[data-power="third-rail"]', 'trains_power_third_rail');
  setMsg('#btn-refresh', 'trains_btn_refresh');
  setMsgAttr('#btn-refresh', 'title', 'trains_btn_refresh_title');
  setMsg('#btn-snapshot', 'trains_btn_snapshot');
  setMsgAttr('#btn-snapshot', 'title', 'trains_btn_snapshot_title');
  setMsg('#btn-reset-cam', 'trains_btn_reset_cam');
  setMsgAttr('#btn-reset-cam', 'title', 'trains_btn_reset_cam_title');
  setMsg('[data-cam="cab-nose"]', 'trains_cam_cab_nose');
  setMsg('[data-cam="overview"]', 'trains_cam_overview');
  setMsg('[data-cam="side"]', 'trains_cam_side');
  setMsg('[data-cam="driver-door"]', 'trains_cam_driver_door');
  setMsg('[data-cam="driver-cab"]', 'trains_cam_driver_cab');
  setMsg('[data-cam="doorway"]', 'trains_cam_doorway');
  setMsg('[data-cam="interior"]', 'trains_cam_interior');
  setMsg('[data-cam="bogie"]', 'trains_cam_bogie');
  setMsg('[data-cam="pantograph"]', 'trains_cam_pantograph');
  setMsg('[data-cam="gangway"]', 'trains_cam_gangway');
  setMsg('[data-cam="coupler"]', 'trains_cam_coupler');
  setMsg('#door-play', 'trains_door_play');
  setMsg('#train-run', 'trains_run_play');
  setMsgAttr('#train-run', 'title', 'trains_run_title');
  setMsgAttr('#run-reset', 'title', 'trains_run_reset_title');
  setMsgAttr('#run-reset', 'aria-label', 'trains_run_reset_title');
  setMsgAttr('#run-scrub', 'aria-label', 'trains_run_scrub_aria');
  setMsgAttr('#run-segments', 'aria-label', 'trains_run_play');
  setMsgAttr('#door-scrub', 'aria-label', 'trains_label_doors');
  setMsgAttr('#fov-slider', 'aria-label', 'trains_fov_aria');
  setMsg('#door-close', 'trains_door_close');
  setMsgAttr('#door-close', 'title', 'trains_door_close_title');
  setMsg('#door-plug', 'trains_door_plug');
  setMsgAttr('#door-plug', 'title', 'trains_door_plug_title');
  setMsg('#door-open', 'trains_door_open');
  setMsgAttr('#door-open', 'title', 'trains_door_open_title');
  setMsg('#door-phase', 'trains_phase_closed');
  setMsg('[data-bank="plus"]', 'trains_bank_plus');
  setMsg('[data-bank="minus"]', 'trains_bank_minus');
  setMsg('[data-bank="both"]', 'trains_bank_both');
  setMsg('#dlg-close', 'trains_dlg_close');
  const setCheckText = (id, key) => {
    const input = document.getElementById(id);
    if (input?.parentElement) {
      input.parentElement.lastChild.textContent = ' ' + msg(key);
    }
  };
  setCheckText('chk-guides', 'trains_chk_guides');
  setCheckText('chk-cutaway', 'trains_chk_cutaway');
  setCheckText('chk-wireframe', 'trains_chk_wireframe');
  setCheckText('chk-dark', 'trains_chk_dark');
  setCheckText('chk-shadows', 'trains_chk_shadows');
  setCheckText('chk-door-sound', 'trains_chk_door_sound');
  setMsg('#status', 'trains_status_hint');
  setMsg('#controls-hint', 'trains_controls_hint');
  setMsg('#loading-title', 'trains_status_loading_glb');
  setMsg('#loading-sub', 'trains_loading_preparing');
  setMsg('#stats-pill', 'trains_status_loading_pill');
  setMsg('#wb-refresh', 'trains_wb_refresh');
  setMsg('[data-wb-stock="ALL"]', 'trains_wb_all');
  for (const s of ['A', 'B', 'C', 'D', 'L']) {
    setMsg(`[data-wb-stock="${s}"]`, 'trains_wb_type', { stock: s });
  }
  setMsg('[data-wb-stock="SHARED"]', 'trains_stock_shared');
  setMsg('#workbench-panel .board-header h2', 'trains_wb_heading');
  setMsg('#workbench-panel .board-sub', 'trains_wb_sub_hosted');
}
applyTrainsLocale();
markStudioLocaleReady();

const DEFAULT_LIVERY = { A: '#edcf3b', B: '#00679e', C: '#01824a', D: '#364c9c', L: '#c70541', SHARED: '#00679e' };

const state = {
  catalog: null,
  pageView: 'studio',
  stock: 'A',
  assembly: 'consist', // 'single' | 'consist'
  partSlug: 'train-a-cab-lead',
  power: 'catenary',  // 'catenary' | 'third-rail'
  tier: 'ultra',      // 'ultra' | 'high' | 'balanced' | 'low'
  city: 'guangzhou',
  lineId: '1',
  livery: '#edcf3b',
  guides: true,
  psd: 'none',        // 'none' | 'full' | 'half'
  cutaway: false,
  wireframe: false,
  dark: false,
  lighting: DEFAULT_LIGHTING_PRESET,
  shadows: true,
  sunAzimuth: DEFAULT_SUN_AZIMUTH_DEG,
  fov: 40,
  doorPhase: 0,
  doorBank: 'plus',
  doorSound: false,
  doorPlaying: false,
  doorCycleState: 'idle',
  doorAnimTime: 0,
  runActive: false,
  runPaused: false,
  runTime: 0,
  runPhase: 'idle',
  runPhaseProgress: 0,
  runSpeedKmh: 0,
  camPreset: 'overview',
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

const viewPrimaryEl = document.getElementById('view-primary');
const primaryVp = new TrainViewport(viewPrimaryEl);

const studioAudio = createStudioAudio();
const doorCycle = createDoorCycleController();
const stationRun = createStationRunController();

let lastRunBedScale = -1;

function emitTrainCues(events) {
  const allowCantonese = cityUsesCantoneseBroadcast(state.city);
  for (const ev of events || []) {
    const offset = ev.offset ?? 0;
    let maxDuration = ev.maxDuration ?? 0;
    if (ev.id === 'station-broadcast' && !allowCantonese) {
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
      fadeIn: ev.fadeIn ?? 0,
      fadeOut: ev.fadeOut ?? 0.25,
    });
  }
}

function stopTrainAnimations({ resetOffset = true } = {}) {
  if (state.doorPlaying || doorCycle.active) {
    doorCycle.stop();
    state.doorPlaying = false;
    state.doorCycleState = 'idle';
  }
  if (state.runActive || state.runPaused || stationRun.active) {
    stationRun.stop();
    state.runActive = false;
    state.runPaused = false;
    state.runTime = 0;
    state.runPhase = 'idle';
    state.runPhaseProgress = 0;
    state.runSpeedKmh = 0;
    lastRunBedScale = -1;
    studioAudio.setRunBed(false, { fadeOut: 0.45 });
  }
  if (resetOffset) primaryVp.setTrainOffset(0);
  primaryVp.driver?.pose(primaryVp.driverCab, 'idle', 0, state.doorBank, 0);
  primaryVp.setDoorWarningState('off', 0, state.doorBank);
  studioAudio.stopEffects();
  syncTransportButtons();
  updateRunTimelineUI();
}

function getRunTravel() {
  const halfLen = Math.max(4, (primaryVp.currentBounds.max.x - primaryVp.currentBounds.min.x) * 0.5);
  const maxTravel = Math.max(80, STUDIO_TRACK_LENGTH * 0.5 - halfLen - 12);
  // Fast-entry + strong mid-phase braking & VVVF punchy departure tuned for a 3-car consist:
  //   - 200 m approach over 15 s -> ~82.5 km/h fast entry, -1.96 m/s^2 mid-platform braking to 7.4 km/h creep then crisp stop
  //   - 200 m depart over 15 s -> 2.21 m/s^2 VVVF launch to ~54 km/h past platform, climbing smoothly to ~76.8 km/h exit
  return {
    approachM: Math.min(200, maxTravel),
    departM: Math.min(200, maxTravel),
  };
}

function updateRunTimelineUI() {
  const scrub = document.getElementById('run-scrub');
  if (scrub) {
    scrub.max = RUN_TOTAL_DURATION_S.toFixed(1);
    scrub.value = String(Math.max(0, Math.min(RUN_TOTAL_DURATION_S, state.runTime)));
    scrub.disabled = state.stock === 'SHARED';
  }
  const timeStr = `${formatRunTime(state.runTime)} / ${formatRunTime(RUN_TOTAL_DURATION_S)}`;
  const phaseEl = document.getElementById('run-phase');
  if (phaseEl) {
    if (state.runActive || state.runPaused) {
      const runPct = Math.round(state.runPhaseProgress * 100);
      const kmh = Math.round(state.runSpeedKmh || 0);
      const phaseLabel = msg(`trains_run_phase_${state.runPhase}`, { pct: runPct, kmh }, msg('trains_phase_closed'));
      phaseEl.textContent = `${phaseLabel} · ${timeStr}`;
    } else {
      phaseEl.textContent = msg('trains_run_idle', { cur: formatRunTime(state.runTime), total: formatRunTime(RUN_TOTAL_DURATION_S) });
    }
  }
  const segWrap = document.getElementById('run-segments');
  const ratio = RUN_TOTAL_DURATION_S > 0
    ? Math.max(0, Math.min(1, state.runTime / RUN_TOTAL_DURATION_S))
    : 0;
  const timelineWrap = segWrap?.closest('.pb-timeline');
  if (timelineWrap) {
    timelineWrap.style.setProperty('--run-progress', ratio.toFixed(4));
  }
  if (segWrap) {
    const activeIdx = (state.runActive || state.runPaused)
      ? RUN_PHASE_STARTS.findIndex(p => p.id === state.runPhase)
      : -1;
    segWrap.style.setProperty('--run-progress', ratio.toFixed(4));
    segWrap.querySelectorAll('.run-seg').forEach((btn, idx) => {
      btn.classList.toggle('active', idx === activeIdx);
      btn.classList.toggle('done', activeIdx >= 0 && idx < activeIdx);
      btn.disabled = state.stock === 'SHARED';
    });
  }
}

function doorWarnModeForPhase(phase) {
  if (phase === 'opening-warn' || phase === 'opening' || phase === 'closing-warn' || phase === 'closing') return phase;
  return 'off';
}

function seekRunTo(targetTimeS, { keepPlaying = false } = {}) {
  if (state.stock === 'SHARED') return;
  if (state.doorPlaying || doorCycle.active) {
    doorCycle.stop();
    state.doorPlaying = false;
    state.doorCycleState = 'idle';
  }
  studioAudio.stopEffects();
  const clamped = Math.max(0, Math.min(RUN_TOTAL_DURATION_S, Number(targetTimeS) || 0));
  stationRun.stop();
  const res0 = stationRun.start(getRunTravel());
  const res = clamped > 0.001 ? stationRun.step(clamped) : res0;
  if (!res.active) {
    state.runActive = false;
    state.runPaused = false;
    state.runTime = 0;
    state.runPhase = 'idle';
    state.runPhaseProgress = 0;
    state.runSpeedKmh = 0;
    state.doorPhase = 0;
    primaryVp.setTrainOffset(0);
    primaryVp.setDoorWarningState('off', 0, state.doorBank);
    lastRunBedScale = -1;
    studioAudio.setRunBed(false, { fadeOut: 0.35 });
    syncTransportButtons();
    updateDoorPhaseUI();
    updateRunTimelineUI();
    return;
  }
  state.runTime = clamped;
  state.runPhase = res.phase;
  state.runPhaseProgress = res.phaseProgress;
  state.runSpeedKmh = res.speedKmh;
  state.doorPhase = res.doorPhase;
  primaryVp.setTrainOffset(res.trainX);
  primaryVp.setDoorWarningState(doorWarnModeForPhase(res.phase), clamped, state.doorBank);
  if (keepPlaying) {
    state.runActive = true;
    state.runPaused = false;
    lastRunBedScale = res.bedScale;
    studioAudio.setRunBed(true, { scale: res.bedScale, fadeIn: 0.25 });
    const cues = resolveRunCuesAt(clamped);
    if (cues.length > 0) emitTrainCues(cues);
  } else {
    state.runActive = false;
    state.runPaused = true;
    lastRunBedScale = -1;
    studioAudio.setRunBed(false, { fadeOut: 0.2 });
  }
  syncTransportButtons();
  updateDoorPhaseUI();
  updateRunTimelineUI();
}

function syncTransportButtons() {
  const dp = document.getElementById('door-play');
  if (dp) dp.textContent = msg(state.doorPlaying ? 'trains_door_pause' : 'trains_door_play');
  const rb = document.getElementById('train-run');
  if (rb) {
    const key = state.runActive ? 'trains_run_pause' : (state.runPaused ? 'trains_run_resume' : 'trains_run_play');
    rb.textContent = msg(key);
    rb.classList.toggle('active', state.runActive);
    rb.disabled = state.stock === 'SHARED';
  }
  const resetBtn = document.getElementById('run-reset');
  if (resetBtn) resetBtn.disabled = state.stock === 'SHARED';
  const inRun = Boolean(state.runActive || state.runPaused);
  const doorBlock = document.getElementById('door-block');
  if (doorBlock) {
    doorBlock.classList.toggle('is-disabled', inRun);
    for (const el of doorBlock.querySelectorAll('button, input')) {
      el.disabled = inRun;
    }
  }
}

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
  openModal,
});

function setStatus(text) {
  document.getElementById('status').textContent = text;
}

function syncStagePaneTheme() {
  const stagePanes = document.getElementById('stage-panes');
  if (stagePanes) {
    stagePanes.classList.toggle('is-dark', Boolean(state.dark || state.lighting === 'night'));
  }
}

function hexLuminance(hex) {
  const m = String(hex || '').trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return 0.25;
  const n = parseInt(m[1], 16);
  const toLin = v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin((n >> 16) & 255) + 0.7152 * toLin((n >> 8) & 255) + 0.0722 * toLin(n & 255);
}

function syncLineAccent() {
  const hex = state.livery || '#356b60';
  const lum = hexLuminance(hex);
  const root = document.documentElement;
  root.style.setProperty('--studio-line', hex);
  root.style.setProperty('--studio-line-ink', lum > 0.46 ? '#233b3d' : '#ffffff');

  const badge = document.getElementById('line-badge');
  if (!badge) return;
  const isShared = state.stock === 'SHARED';
  badge.hidden = isShared;
  if (isShared) return;
  const rawId = String(state.lineId || '1').trim();
  const numEl = document.getElementById('line-badge-num');
  const zhEl = document.getElementById('line-badge-zh');
  const enEl = document.getElementById('line-badge-en');
  const isNumeric = /^\d+[a-z]?$/i.test(rawId);
  if (numEl) numEl.textContent = rawId;
  if (zhEl) {
    zhEl.textContent = isNumeric ? '号线' : '';
    zhEl.hidden = !isNumeric;
  }
  if (enEl) {
    enEl.textContent = isNumeric ? `Line ${rawId}` : '';
    enEl.hidden = !isNumeric;
  }
  badge.classList.toggle('is-compact', !isNumeric);
}

function showLoadingOverlay(label) {
  syncStagePaneTheme();
  const overlay = document.getElementById('train-loading-overlay');
  const titleEl = document.getElementById('loading-title');
  const subEl = document.getElementById('loading-sub');
  const barEl = document.getElementById('loading-progress-bar');
  if (titleEl) titleEl.textContent = msg('trains_status_loading_label', { label });
  if (subEl) subEl.textContent = msg('trains_loading_preparing');
  if (barEl) {
    barEl.classList.add('is-indeterminate');
    barEl.style.width = '';
  }
  if (overlay) {
    overlay.setAttribute('aria-busy', 'true');
    overlay.classList.remove('is-hidden');
  }
}

function updateLoadingProgress(progress) {
  if (!progress) return;
  const subEl = document.getElementById('loading-sub');
  const barEl = document.getElementById('loading-progress-bar');
  const total = Math.max(0, Number(progress.total) || 0);
  const done = Math.max(0, Math.min(total, Number(progress.done) || 0));
  if (progress.phase === 'assemble') {
    if (subEl) subEl.textContent = msg('trains_loading_assembling');
    if (barEl) {
      barEl.classList.remove('is-indeterminate');
      barEl.style.width = '100%';
    }
    return;
  }
  if (total > 0 && done > 0) {
    if (subEl) subEl.textContent = msg('trains_loading_parts', { done, total });
    if (barEl) {
      barEl.classList.remove('is-indeterminate');
      const pct = Math.min(92, Math.round((done / total) * 92));
      barEl.style.width = `${pct}%`;
    }
  } else {
    if (subEl) subEl.textContent = msg('trains_loading_preparing');
    if (barEl) {
      barEl.classList.add('is-indeterminate');
      barEl.style.width = '';
    }
  }
}

function hideLoadingOverlay() {
  const overlay = document.getElementById('train-loading-overlay');
  if (!overlay) return;
  overlay.setAttribute('aria-busy', 'false');
  overlay.classList.add('is-hidden');
}

function getPartsForStock(stock) {
  const all = state.catalog?.parts || [];
  return stock === 'SHARED' ? all.filter(p => !p.stock) : all.filter(p => p.stock === stock);
}

function getActivePart() {
  return (state.catalog?.parts || []).find(p => p.slug === state.partSlug) || getPartsForStock(state.stock)[0] || null;
}

function hasStagedGlb(file, tier) {
  const part = (state.catalog?.parts || []).find(p => p.file === file);
  if (!part) return false;
  if (tier === 'ultra') return Boolean(part.hasStagedUltra);
  if (tier === 'high') return Boolean(part.hasStagedHigh);
  if (tier === 'balanced') return Boolean(part.hasStagedBalanced);
  if (tier === 'low') return Boolean(part.hasStagedLow);
  return false;
}

function hasUnityTierGlb(file, tier) {
  const part = (state.catalog?.parts || []).find(p => p.file === file);
  if (!part) return false;
  if (tier === 'ultra') return Boolean(part.hasUnityUltra || part.tierVersions?.ultra);
  if (tier === 'balanced') return Boolean(part.hasUnityBalanced || part.tierVersions?.balanced);
  if (tier === 'low') return Boolean(part.hasUnityLow || part.tierVersions?.low);
  return Boolean(part.hasUnityGlb);
}

function buildGlbUrl(tier, file) {
  if (state.hosted) {
    const part = (state.catalog?.parts || []).find(p => p.file === file);
    if (tier !== 'high' && hasUnityTierGlb(file, tier)) {
      const tv = part?.tierVersions?.[tier];
      return tv ? `./train-unity-tiers/${tier}/${file}?v=${encodeURIComponent(tv)}` : `./train-unity-tiers/${tier}/${file}`;
    }
    const v = part?.version;
    return v ? `./train-unity-models/${file}?v=${encodeURIComponent(v)}` : `./train-unity-models/${file}`;
  }
  if (hasStagedGlb(file, tier)) return `./train-blender-staging/${tier}/${file}?v=${state.bust}`;
  if (tier !== 'high' && hasUnityTierGlb(file, tier)) return `./train-unity-tiers/${tier}/${file}?v=${state.bust}`;
  return `./train-unity-models/${file}?v=${state.bust}`;
}

function isConsistAssembly(assembly = state.assembly) {
  return assembly === 'consist' || assembly === 'consist6';
}

function consistCarCount(assembly = state.assembly) {
  return assembly === 'consist6' ? 6 : assembly === 'consist' ? 3 : 1;
}

function buildItems() {
  if (isConsistAssembly() && state.stock !== 'SHARED') {
    const spec = state.catalog?.stocks?.[state.stock];
    return buildConsistAssemblyItems(state.stock, consistCarCount(), state.power, f => buildGlbUrl(state.tier, f), spec);
  }
  const part = getActivePart();
  if (!part) return [];
  return [{ url: buildGlbUrl(state.tier, part.file), x: 0, rotY: 0 }];
}

function refreshPsd() {
  primaryVp.setPsdConfig({
    mode: state.psd,
    stock: state.stock,
    assembly: state.assembly,
    partSlug: state.partSlug,
    city: state.city,
    lineId: state.lineId,
    liveryHex: state.livery,
  });
}

let loadSeq = 0;
async function reloadScene(resetCam = false) {
  stopTrainAnimations({ resetOffset: true });
  const seq = ++loadSeq;
  const part = getActivePart();
  const stockSpec = state.stock !== 'SHARED' ? state.catalog?.stocks?.[state.stock] : null;
  const statsPill = document.getElementById('stats-pill');
  const specTag = document.getElementById('spec-tag');

  const label = isConsistAssembly() && state.stock !== 'SHARED'
    ? msg(state.assembly === 'consist6' ? 'trains_consist6_label' : 'trains_consist_label', {
      stock: state.stock,
      power: msg(state.power === 'catenary' ? 'trains_consist_power_catenary' : 'trains_consist_power_third_rail'),
    })
    : localizeTrainPart(part);
  specTag.textContent = label;
  statsPill.textContent = msg('trains_status_loading_glb');
  setStatus(msg('trains_status_loading_label', { label }));
  showLoadingOverlay(label);

  const opts = {
    stockSpec,
    liveryHex: state.livery,
    city: state.city,
    lineId: state.lineId,
    wireframe: state.wireframe,
    cutaway: state.cutaway,
    doorPhase: state.doorPhase,
    doorBank: state.doorBank,
    onProgress: progress => {
      if (seq === loadSeq) updateLoadingProgress(progress);
    },
  };

  try {
    const pMeta = await primaryVp.loadAssembly(buildItems(), opts);
    if (!pMeta || seq !== loadSeq) return;

    const viewedTrainId = isConsistAssembly() && state.stock !== 'SHARED'
      ? `${state.stock}-${state.assembly}`
      : part?.slug;
    if (viewedTrainId) {
      trackStudioModelViews([{ slot: 'train', category: 'train', modelId: viewedTrainId }]);
    }

    primaryVp.setGuidesVisible(state.guides, stockSpec?.width || 3.0, consistCarCount());
    primaryVp.setShadowsEnabled(state.shadows);
    primaryVp.setLightingPreset(state.lighting);
    primaryVp.setSunAzimuth(state.sunAzimuth);
    primaryVp.setDarkTheme(state.dark);
    primaryVp.setFov(state.fov);
    syncStagePaneTheme();
    refreshPsd();

    statsPill.textContent = msg('trains_stats_pill', {
      tris: pMeta.triangles.toLocaleString(),
      meshes: pMeta.meshes,
      doors: pMeta.doors,
    });
    const clipsText = pMeta.clips.length
      ? pMeta.clips.map(localizeClipName).join(' / ')
      : msg('trains_clip_static');
    setStatus(msg('trains_status_ready', { clips: clipsText }));

    if (resetCam) {
      const kind = isConsistAssembly() ? 'cab' : (part?.kind || 'cab');
      const lamp = isConsistAssembly() ? 'head' : (part?.lamp || 'head');
      const preset = isConsistAssembly() ? 'overview' : (kind === 'cab' ? state.camPreset : 'overview');
      primaryVp.flyToPreset(preset, kind, lamp, true);
    }
    hideLoadingOverlay();
  } catch (err) {
    if (seq !== loadSeq) return;
    hideLoadingOverlay();
    statsPill.textContent = msg('trains_status_load_failed');
    setStatus(msg('trains_status_error', { error: err.message }));
  }
}

function updateDoorPhaseUI() {
  document.getElementById('door-scrub').value = String(state.doorPhase);
  const pct = Math.round(state.doorPhase * 100);
  let label;
  if (state.doorPlaying && state.doorCycleState === 'closing-warn') {
    label = msg('trains_phase_closing_warn');
  } else {
    label = state.doorPhase <= 0.005
      ? msg('trains_phase_closed')
      : state.doorPhase <= 0.185
        ? msg('trains_phase_plug', { pct })
        : state.doorPhase >= 0.995
          ? msg('trains_phase_open')
          : msg('trains_phase_slide', { pct });
  }
  document.getElementById('door-phase').textContent = label;
  primaryVp.setDoorPose(state.doorPhase, state.doorBank);
  primaryVp.driverBank = state.doorBank;
  primaryVp.driver?.pose(primaryVp.driverCab, state.runPhase, state.runPhaseProgress, state.doorBank, state.runTime);
  if (state.runPhase !== 'idle' && state.runPhase !== 'done') {
    primaryVp.markShadowsDirty();
  }
}

function syncControls() {
  // Stock pills
  for (const b of document.querySelectorAll('#stock-pills button')) {
    b.classList.toggle('active', b.dataset.stock === state.stock);
  }
  const spec = state.catalog?.stocks?.[state.stock];
  document.getElementById('stock-spec-meta').textContent = spec
    ? msg('trains_stock_spec', { width: spec.width, length: spec.length, doors: spec.doorsPerSide })
    : msg('trains_stock_shared_parts');

  const isShared = state.stock === 'SHARED';
  if (isShared) state.assembly = 'single';
  document.getElementById('assembly-block').hidden = isShared;
  document.getElementById('module-block').hidden = isConsistAssembly();
  document.getElementById('power-block').hidden = !isConsistAssembly();
  document.getElementById('assembly-meta').textContent = msg(
    state.assembly === 'consist6'
      ? 'trains_assembly_consist6_live'
      : state.assembly === 'consist'
        ? 'trains_assembly_consist_live'
        : 'trains_assembly_single'
  );

  for (const b of document.querySelectorAll('#assembly-seg button')) {
    b.classList.toggle('active', b.dataset.assembly === state.assembly);
  }
  for (const b of document.querySelectorAll('#power-seg button')) {
    b.classList.toggle('active', b.dataset.power === state.power);
  }
  for (const b of document.querySelectorAll('#tier-seg button')) {
    b.classList.toggle('active', b.dataset.tier === state.tier);
  }
  const tierMetaEl = document.getElementById('tier-meta');
  if (tierMetaEl) {
    tierMetaEl.textContent = msg('trains_tier_meta', { tier: msg(`trains_tier_${state.tier}`) });
  }
  for (const b of document.querySelectorAll('#bank-seg button')) {
    b.classList.toggle('active', b.dataset.bank === state.doorBank);
  }
  const psdSupported = stockSupportsPsd(state.stock, state.assembly, state.partSlug);
  const psdBlock = document.getElementById('psd-block');
  if (psdBlock) psdBlock.hidden = !psdSupported;
  for (const b of document.querySelectorAll('#psd-seg button')) {
    b.classList.toggle('active', b.dataset.psd === state.psd);
  }
  for (const b of document.querySelectorAll('#lighting-seg button')) {
    b.classList.toggle('active', b.dataset.lighting === state.lighting);
  }
  const chkShadowsEl = document.getElementById('chk-shadows');
  if (chkShadowsEl) chkShadowsEl.checked = Boolean(state.shadows);
  const sunSliderEl = document.getElementById('sun-angle-slider');
  if (sunSliderEl) sunSliderEl.value = String(state.sunAzimuth);
  const sunValueEl = document.getElementById('sun-angle-value');
  if (sunValueEl) sunValueEl.textContent = `${state.sunAzimuth}°`;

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
    opt.textContent = localizePartOption(p);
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
  syncLineAccent();
  syncTransportButtons();
  updateRunTimelineUI();
}

function switchPageView(view) {
  state.pageView = view;
  document.getElementById('studio-workspace').hidden = view !== 'studio';
  document.getElementById('workbench-panel').hidden = view !== 'workbench';
  document.body.classList.toggle('is-workbench-view', view !== 'studio');
  for (const b of document.querySelectorAll('.page-switch button')) {
    b.classList.toggle('active', b.dataset.pageView === view);
  }
  if (view === 'studio') {
    primaryVp.resize();
  } else {
    stopTrainAnimations({ resetOffset: true });
  }
}

function applyHostedReadOnlyMode() {
  state.hosted = true;
  const wbBtn = document.querySelector('[data-page-view="workbench"]');
  if (wbBtn?.firstChild) {
    wbBtn.firstChild.textContent = msg('trains_tab_library') + ' ';
  }
  setMsg('#workbench-panel .board-sub', 'trains_wb_sub_hosted');
  const refreshBtn = document.getElementById('btn-refresh');
  if (refreshBtn) refreshBtn.hidden = true;
  const wbRefreshBtn = document.getElementById('wb-refresh');
  if (wbRefreshBtn) wbRefreshBtn.hidden = true;
}

async function fetchCatalog() {
  try {
    const r = await fetch('./api/blender-trains/catalog');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    state.catalog = await r.json();
    workbench.setCatalog(state.catalog);
  } catch (err) {
    try {
      const staticRes = await fetch('./train-catalog.json');
      if (!staticRes.ok) throw new Error(`HTTP ${staticRes.status}`);
      state.catalog = await staticRes.json();
      applyHostedReadOnlyMode();
      workbench.setCatalog(state.catalog);
    } catch {
      hideLoadingOverlay();
      setStatus(msg('trains_status_error', { error: err.message }));
    }
  }
}

// Populate City Style select + dynamic city line livery swatches
const citySelectEl = document.getElementById('city-style');
citySelectEl.innerHTML = '';
for (const cid of CITY_STYLE_IDS) {
  const opt = document.createElement('option');
  opt.value = cid;
  opt.textContent = localizeCity(cid);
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
  const cityLabel = localizeCity(state.city);
  for (const preset of presets) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.dataset.hex = preset.colour;
    b.dataset.lineId = preset.id;
    b.title = msg('trains_livery_tooltip', { city: cityLabel, line: preset.id, hex: preset.colour });
    b.style.background = preset.colour;
    b.onclick = () => {
      state.lineId = preset.id;
      state.livery = preset.colour;
      syncControls();
      primaryVp.applyLivery(preset.colour);
      primaryVp.applyCityStyle(state.city, state.lineId, state.livery);
      refreshPsd();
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
  refreshPsd();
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

document.getElementById('tier-seg')?.addEventListener('click', e => {
  const b = e.target.closest('button[data-tier]');
  if (!b || b.dataset.tier === state.tier) return;
  state.tier = b.dataset.tier;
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
  refreshPsd();
});

document.getElementById('psd-seg')?.addEventListener('click', e => {
  const b = e.target.closest('button[data-psd]');
  if (!b) return;
  state.psd = b.dataset.psd;
  if (state.psd !== 'none' && !state.guides) {
    state.guides = true;
    const chk = document.getElementById('chk-guides');
    if (chk) chk.checked = true;
    const w = state.catalog?.stocks?.[state.stock]?.width || 3.0;
    primaryVp.setGuidesVisible(true, w, consistCarCount());
  }
  syncControls();
  refreshPsd();
});

document.getElementById('chk-guides').addEventListener('change', e => {
  state.guides = e.target.checked;
  const w = state.catalog?.stocks?.[state.stock]?.width || 3.0;
  primaryVp.setGuidesVisible(state.guides, w, consistCarCount());
});
document.getElementById('chk-cutaway').addEventListener('change', e => {
  state.cutaway = e.target.checked;
  primaryVp.setCutaway(state.cutaway);
});
document.getElementById('chk-wireframe').addEventListener('change', e => {
  state.wireframe = e.target.checked;
  primaryVp.setWireframe(state.wireframe);
});
document.getElementById('chk-dark').addEventListener('change', e => {
  state.dark = e.target.checked;
  primaryVp.setDarkTheme(state.dark);
  syncStagePaneTheme();
});
document.getElementById('lighting-seg')?.addEventListener('click', e => {
  const b = e.target.closest('button[data-lighting]');
  if (!b) return;
  state.lighting = primaryVp.setLightingPreset(b.dataset.lighting);
  syncStagePaneTheme();
  syncControls();
});
document.getElementById('chk-shadows')?.addEventListener('change', e => {
  state.shadows = Boolean(e.target.checked);
  primaryVp.setShadowsEnabled(state.shadows);
});
const sunSliderEl = document.getElementById('sun-angle-slider');
const sunValueEl = document.getElementById('sun-angle-value');
function applySunAzimuth(nextDeg) {
  const deg = primaryVp.setSunAzimuth(nextDeg);
  state.sunAzimuth = deg;
  if (sunSliderEl) sunSliderEl.value = String(deg);
  if (sunValueEl) sunValueEl.textContent = `${deg}°`;
}
sunSliderEl?.addEventListener('input', e => applySunAzimuth(e.target.value));
const fovSliderEl = document.getElementById('fov-slider');
const fovValueEl = document.getElementById('fov-value');
function applyFov(nextFov) {
  const fov = primaryVp.setFov(nextFov);
  state.fov = fov;
  if (fovSliderEl) fovSliderEl.value = String(fov);
  if (fovValueEl) fovValueEl.textContent = `${fov}°`;
}
fovSliderEl?.addEventListener('input', e => applyFov(e.target.value));

// Class 700/0 camera preset bar
document.getElementById('cam-presets').addEventListener('click', e => {
  const b = e.target.closest('button[data-cam]');
  if (!b) return;
  state.camPreset = b.dataset.cam;
  for (const btn of document.querySelectorAll('#cam-presets button')) btn.classList.toggle('active', btn === b);
  const part = getActivePart();
  const kind = isConsistAssembly() ? 'cab' : (part?.kind || 'cab');
  const lamp = isConsistAssembly() ? 'head' : (part?.lamp || 'head');
  primaryVp.flyToPreset(state.camPreset, kind, lamp, false);
});

document.getElementById('btn-reset-cam').onclick = () => {
  const part = getActivePart();
  const kind = isConsistAssembly() ? 'cab' : (part?.kind || 'cab');
  const lamp = isConsistAssembly() ? 'head' : (part?.lamp || 'head');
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
  a.download = `${isConsistAssembly() ? `consist${consistCarCount()}-${state.stock}` : state.partSlug}-${state.camPreset}.png`;
  a.click();
};

// Door & Station Stop playback bar
const playBtn = document.getElementById('door-play');
playBtn.onclick = async () => {
  if (state.runActive || state.runPaused) return;
  if (state.doorSound) await studioAudio.unlock();
  if (state.doorPlaying) {
    stopTrainAnimations({ resetOffset: false });
    updateDoorPhaseUI();
    return;
  }
  stopTrainAnimations({ resetOffset: true });
  const res = doorCycle.start(state.doorPhase);
  state.doorPlaying = true;
  state.doorCycleState = res.state;
  state.doorAnimTime = 0;
  primaryVp.setDoorWarningState(doorWarnModeForPhase(res.state), 0, state.doorBank);
  syncTransportButtons();
  updateDoorPhaseUI();
  if (state.doorSound) emitTrainCues(res.events);
};

// Build clickable phase segments for the Station Run timeline
const runSegmentsEl = document.getElementById('run-segments');
if (runSegmentsEl) {
  runSegmentsEl.innerHTML = '';
  for (const p of RUN_PHASE_STARTS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'run-seg';
    btn.dataset.phaseId = p.id;
    btn.dataset.phaseKind = (p.id === 'berth-hold' || p.id === 'depart-hold') ? 'hold' : 'active';
    btn.style.setProperty('--dur', String(p.duration));
    btn.textContent = msg(`trains_run_seg_${p.id}`, null, p.id);
    btn.title = `${btn.textContent} (${p.duration} s)`;
    btn.onclick = async () => {
      await studioAudio.unlock();
      seekRunTo(p.start, { keepPlaying: true });
    };
    runSegmentsEl.appendChild(btn);
  }
}

const runBtn = document.getElementById('train-run');
runBtn.onclick = async () => {
  if (state.stock === 'SHARED') return;
  await studioAudio.unlock();
  if (state.runActive) {
    seekRunTo(state.runTime, { keepPlaying: false });
    return;
  }
  const resumeAt = state.runPaused && state.runTime < RUN_TOTAL_DURATION_S - 0.1 ? state.runTime : 0;
  seekRunTo(resumeAt, { keepPlaying: true });
};

document.getElementById('run-reset').onclick = () => {
  stopTrainAnimations({ resetOffset: true });
  state.doorPhase = 0;
  updateDoorPhaseUI();
  updateRunTimelineUI();
};

const runScrubEl = document.getElementById('run-scrub');
runScrubEl.addEventListener('input', e => {
  seekRunTo(parseFloat(e.target.value), { keepPlaying: false });
});
updateRunTimelineUI();

document.getElementById('door-close').onclick = async () => {
  if (state.runActive || state.runPaused) return;
  if (state.doorSound) await studioAudio.unlock();
  const wasOpen = state.doorPhase > 0.05;
  stopTrainAnimations({ resetOffset: false });
  state.doorPhase = 0;
  updateDoorPhaseUI();
  if (wasOpen && state.doorSound) studioAudio.trigger('door-close-movement', { gainScale: 1.0 });
};
document.getElementById('door-plug').onclick = async () => {
  if (state.runActive || state.runPaused) return;
  if (state.doorSound) await studioAudio.unlock();
  stopTrainAnimations({ resetOffset: false });
  state.doorPhase = 0.18;
  updateDoorPhaseUI();
  if (state.doorSound) studioAudio.trigger('door-open-movement', { gainScale: 0.72, maxDuration: 0.7, fadeOut: 0.2 });
};
document.getElementById('door-open').onclick = async () => {
  if (state.runActive || state.runPaused) return;
  if (state.doorSound) await studioAudio.unlock();
  const wasClosed = state.doorPhase < 0.95;
  stopTrainAnimations({ resetOffset: false });
  state.doorPhase = 1;
  updateDoorPhaseUI();
  if (wasClosed && state.doorSound) studioAudio.trigger('door-open-movement', { gainScale: 1.0, fadeOut: 0.25 });
};
document.getElementById('chk-door-sound').addEventListener('change', async e => {
  state.doorSound = Boolean(e.target.checked);
  if (state.doorSound) await studioAudio.unlock();
  else if (!state.runActive) studioAudio.stopEffects();
});
document.getElementById('door-scrub').addEventListener('input', e => {
  if (state.runActive || state.runPaused) return;
  stopTrainAnimations({ resetOffset: false });
  state.doorPhase = parseFloat(e.target.value);
  updateDoorPhaseUI();
});
document.getElementById('bank-seg').addEventListener('click', e => {
  if (state.runActive || state.runPaused) return;
  const b = e.target.closest('button[data-bank]');
  if (!b) return;
  state.doorBank = b.dataset.bank;
  syncControls();
  updateDoorPhaseUI();
});

document.getElementById('wb-refresh').onclick = fetchCatalog;

// Keyboard shortcuts + WASD / QE camera movement
const heldKeys = new Set();
const MOVE_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
let shiftHeld = false;

window.addEventListener('keydown', e => {
  const isRange = e.target.tagName === 'INPUT' && e.target.type === 'range';
  if ((e.target.tagName === 'INPUT' && !isRange) || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Shift') { shiftHeld = true; return; }
  if (state.pageView !== 'studio') return;
  if (!isRange && MOVE_CODES.has(e.code)) {
    heldKeys.add(e.code);
    e.preventDefault();
    return;
  }
  if (e.code === 'Space' || e.key === ' ') {
    e.preventDefault();
    if (e.repeat) return;
    if (state.doorPlaying) {
      playBtn.click();
    } else if (state.stock !== 'SHARED') {
      runBtn.click();
    }
    return;
  }
  if (isRange) return;
  if (e.key === 'r' || e.key === 'R') document.getElementById('btn-reset-cam').click();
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
  if (state.runActive && !document.hidden) {
    const res = stationRun.step(dt);
    state.runTime = Math.min(RUN_TOTAL_DURATION_S, state.runTime + dt);
    state.runActive = res.active;
    state.runPhase = res.phase;
    state.runPhaseProgress = res.phaseProgress;
    state.runSpeedKmh = res.speedKmh;
    state.doorPhase = res.doorPhase;
    primaryVp.setTrainOffset(res.trainX);
    primaryVp.setDoorWarningState(doorWarnModeForPhase(res.phase), state.runTime, state.doorBank);
    if (!res.active) {
      state.runPaused = false;
      state.runTime = 0;
      lastRunBedScale = -1;
      primaryVp.setDoorWarningState('off', 0, state.doorBank);
      studioAudio.setRunBed(false, { fadeOut: 0.6 });
      syncTransportButtons();
    } else if (res.bedScale !== lastRunBedScale) {
      lastRunBedScale = res.bedScale;
      studioAudio.setRunBedScale(res.bedScale, 0.25);
    }
    updateDoorPhaseUI();
    updateRunTimelineUI();
    emitTrainCues(res.events);
  } else if (state.doorPlaying && !document.hidden) {
    state.doorAnimTime += dt;
    const res = doorCycle.step(dt);
    state.doorCycleState = res.state;
    state.doorPhase = res.doorPhase;
    primaryVp.setDoorWarningState(doorWarnModeForPhase(res.state), state.doorAnimTime, state.doorBank);
    updateDoorPhaseUI();
    if (state.doorSound) emitTrainCues(res.events);
  }
  primaryVp.tick(dt);
  requestAnimationFrame(frame);
}

window.__trainStudio = {
  state,
  viewport: primaryVp,
  audio: studioAudio,
  doorCycle,
  stationRun,
  stopTrainAnimations,
};

// Init
(async function init() {
  const params = new URLSearchParams(location.search);
  if (params.get('stock')) state.stock = params.get('stock').toUpperCase();
  if (params.get('part')) state.partSlug = params.get('part');
  const asmParam = (params.get('assembly') || params.get('cars') || '').toLowerCase();
  if (asmParam === '6' || asmParam === 'consist6') state.assembly = 'consist6';
  else if (asmParam === '3' || asmParam === 'consist') state.assembly = 'consist';
  else if (asmParam === '1' || asmParam === 'single') state.assembly = 'single';
  const tierParam = (params.get('tier') || params.get('lod') || '').toLowerCase();
  if (['ultra', 'high', 'balanced', 'low'].includes(tierParam)) state.tier = tierParam;
  if (['none', 'full', 'half'].includes((params.get('psd') || '').toLowerCase())) {
    state.psd = params.get('psd').toLowerCase();
  }
  if (params.get('city') && CITY_STYLE_IDS.includes(params.get('city').toLowerCase())) {
    state.city = params.get('city').toLowerCase();
    rebuildCitySwatches(true);
  }
  if (params.get('light') && LIGHTING_PRESET_IDS.includes(params.get('light').toLowerCase())) {
    state.lighting = params.get('light').toLowerCase();
  }
  if (params.get('shadows') === '0' || params.get('shadows') === 'false') {
    state.shadows = false;
  }
  if (params.get('sun') !== null && params.get('sun') !== '') {
    const parsed = Number(params.get('sun'));
    if (Number.isFinite(parsed)) state.sunAzimuth = ((Math.round(parsed) % 360) + 360) % 360;
  }
  syncStagePaneTheme();
  await fetchCatalog();
  syncControls();
  await reloadScene(true);
  requestAnimationFrame(frame);
})();
