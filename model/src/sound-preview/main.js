import './style.css';
import { SoundEngine } from './audio.js';
import { EFFECTS as effects } from './effects.js';
import { sanitizeMix, spatialMix } from './spatial.js';
import { setupMusic } from './music.js';
import { setupStationSounds } from './stationSounds.js';
import { SPEEDS, TACTICS, sanitizeTactics, defaultTactics, ambientPolicy } from './ambient.js';
import { createTrainSequenceAudio, TRAIN_CUE_FILES, trainRunState } from './trainSequence.js';
import { initStudioChrome, markStudioLocaleReady, msg, setMsg, setMsgAttr } from '../studio-i18n.js';

const PASS_PHASE_KEYS = {
  'Held at platform': 'sounds_phase_held',
  'Between trains': 'sounds_phase_gap',
  arriving: 'sounds_phase_arriving',
  'berth-hold': 'sounds_phase_berth_hold',
  opening: 'sounds_phase_opening',
  boarding: 'sounds_phase_boarding',
  'closing-warn': 'sounds_phase_closing_warn',
  closing: 'sounds_phase_closing',
  'depart-hold': 'sounds_phase_depart_hold',
  departing: 'sounds_phase_departing',
};

initStudioChrome('sounds');
function applySoundsLocale() {
  setMsg('#settings-toggle', 'sounds_mixer_toggle');
  setMsg('.intro .eyebrow', 'sounds_intro_eyebrow');
  setMsg('.intro h1', 'sounds_intro_h1');
  setMsg('.intro p:not(.eyebrow)', 'sounds_intro_desc');
  setMsg('#enable', 'sounds_enable');
  setMsg('#stop', 'sounds_stop');
  setMsg('#status', 'sounds_status_off');
  setMsg('#interactions .eyebrow', 'sounds_interactions_eyebrow');
  setMsg('#interactions h2', 'sounds_interactions_h2');
  setMsg('#interactions .tag', 'sounds_interactions_tag');
  setMsg('#interactions > p.muted', 'sounds_interactions_desc');
  setMsg('#last-action', 'sounds_last_action_default');
  setMsg('#last-detail', 'sounds_last_detail_default');
  setMsg('#sequence', 'sounds_sequence');
  setMsg('#ambience-section .eyebrow', 'sounds_ambience_eyebrow');
  setMsg('#ambience-section h2', 'sounds_ambience_h2');
  setMsg('#ambience-section .tag', 'sounds_ambience_tag');
  setMsg('.speed-heading strong', 'sounds_speed_heading');
  setMsgAttr('#speeds', 'aria-label', 'sounds_speeds_aria');
  setMsg('#replay-pass', 'sounds_replay_pass');
  setMsg('.speed-lab > p.muted', 'sounds_speed_desc');
  setMsg('.tactic-presets > span', 'sounds_presets_label');
  document.querySelectorAll('[data-preset]').forEach(btn => {
    btn.textContent = msg(`sounds_preset_${btn.dataset.preset}`);
  });
  setMsg('.tactic-table caption', 'sounds_tactics_caption');
  setMsg('.tactic-table thead th:first-child', 'sounds_tactics_col_sound');
  const speedFootnotes = document.querySelectorAll('.speed-lab > .footnote');
  if (speedFootnotes[1]) speedFootnotes[1].textContent = msg('sounds_speed_footnote');
  const mapTexts = document.querySelectorAll('#map text');
  if (mapTexts[0]) mapTexts[0].textContent = msg('sounds_map_street');
  if (mapTexts[1]) mapTexts[1].textContent = msg('sounds_map_concourse');
  if (mapTexts[2]) mapTexts[2].textContent = msg('sounds_map_platform');
  const listenerText = document.querySelector('#listener text');
  if (listenerText) listenerText.textContent = msg('sounds_map_camera');
  const mapCaps = document.querySelectorAll('.map-caption span');
  if (mapCaps[0]) mapCaps[0].textContent = msg('sounds_map_caption_drag');
  if (mapCaps[1]) mapCaps[1].textContent = msg('sounds_map_caption_scale');
  const setLabelPrefix = (id, key) => {
    const label = document.getElementById(id)?.closest('label');
    if (label?.firstChild) label.firstChild.textContent = msg(key);
  };
  setLabelPrefix('height', 'sounds_height_label');
  setLabelPrefix('bearing', 'sounds_bearing_label');
  const motionLabel = document.getElementById('motion')?.closest('label');
  if (motionLabel?.lastChild) motionLabel.lastChild.textContent = ' ' + msg('sounds_motion_label');
  setMsg('#ambience', 'sounds_play_scene');
  const ambFootnotes = document.querySelectorAll('#ambience-section > .footnote');
  if (ambFootnotes[0]) ambFootnotes[0].textContent = msg('sounds_ambience_footnote');
  setMsg('#settings .eyebrow', 'sounds_settings_eyebrow');
  setMsg('#settings h2', 'sounds_settings_h2');
  setMsg('#settings > p.muted', 'sounds_settings_desc');
  setMsg('#reset', 'sounds_reset_mix');
  setMsg('#settings .note strong', 'sounds_note_title');
  setMsg('#settings .note p', 'sounds_note_desc');
  setMsg('#settings > .footnote', 'sounds_settings_footnote');
  setMsg('#music .eyebrow', 'sounds_music_eyebrow');
  setMsg('#music h2', 'sounds_music_h2');
  setMsg('#music .tag', 'sounds_music_tag');
  setMsg('#music > p.muted', 'sounds_music_desc');
  setMsg('#music-start', 'sounds_music_start');
  setMsg('#music-next', 'sounds_music_next');
  const cycleLabel = document.getElementById('music-cycle')?.closest('label');
  if (cycleLabel?.lastChild) cycleLabel.lastChild.textContent = ' ' + msg('sounds_music_cycle');
  setMsg('#music-now', 'sounds_music_now_default');
  setMsgAttr('#music-player', 'aria-label', 'sounds_music_player_aria');
  const musicFootnotes = document.querySelectorAll('#music > .footnote');
  if (musicFootnotes[0]) musicFootnotes[0].textContent = msg('sounds_music_footnote');
  if (musicFootnotes[1]) {
    const link = musicFootnotes[1].querySelector('a');
    if (link) link.textContent = msg('sounds_music_manifest_link');
  }
  setMsg('#library .eyebrow', 'sounds_library_eyebrow');
  setMsg('#library h2', 'sounds_library_h2');
  setMsg('#library .tag', 'sounds_library_tag');
  setMsg('#library > p.muted', 'sounds_library_desc');
  setMsg('#library details summary', 'sounds_library_summary');
  const detailPs = document.querySelectorAll('#library details > p');
  if (detailPs[0]) detailPs[0].innerHTML = msg('sounds_library_packs_html');
  if (detailPs[1]) {
    const btn = detailPs[1].querySelector('button');
    if (btn) btn.textContent = msg('sounds_library_footstep_btn');
  }
  if (detailPs[2]) detailPs[2].innerHTML = msg('sounds_library_manifest_html');
  setMsg('#station-sounds .eyebrow', 'sounds_station_eyebrow');
  setMsg('#station-sounds h2', 'sounds_station_h2');
  setMsg('#station-sounds .tag', 'sounds_station_tag');
  setMsg('#station-sounds > p.muted', 'sounds_station_desc');
  setMsg('#station-mix-play', 'sounds_station_mix_play');
  setMsg('#station-seq-play', 'sounds_station_seq_play');
  setMsg('#station-stop', 'sounds_station_stop');
  setMsg('#station-raw-all', 'sounds_station_raw_all');
  setMsg('#station-copy-tuning', 'sounds_station_copy_tuning');
  setMsg('#station-reset-tuning', 'sounds_station_reset_tuning');
  setMsg('#station-now', 'sounds_station_now_default');
  setMsg('#station-sounds details summary', 'sounds_station_summary');
  const stationDetailPs = document.querySelectorAll('#station-sounds details > p');
  if (stationDetailPs[0]) stationDetailPs[0].innerHTML = msg('sounds_station_bili_html');
  if (stationDetailPs[1]) stationDetailPs[1].innerHTML = msg('sounds_station_field_html');
  if (stationDetailPs[2]) stationDetailPs[2].innerHTML = msg('sounds_station_manifest_html');
  const footer = document.querySelector('footer');
  if (footer) footer.innerHTML = msg('sounds_footer_html');
}
applySoundsLocale();
markStudioLocaleReady();

const $ = id => document.getElementById(id);
const audio = new SoundEngine();
const music = setupMusic({ ready, engine: audio });
const sources = [
  { id: 'crowd', tuningId: 'station-base-noise', label: msg('sounds_source_crowd'), color: '#78866b', x: -15, y: -6, z: 0, reference: 12, radius: 95, file: 'station/station-base-noise.mp3' },
  { id: 'train', tuningId: 'train-speed-up', label: msg('sounds_source_train'), color: '#64869b', x: 0, y: -8, z: 25, reference: 10, radius: 130, file: 'station/train-speed-up.mp3' },
  { id: 'traffic', tuningId: 'street-traffic', label: msg('sounds_source_traffic'), color: '#ac8d5c', x: 15, y: 0, z: -35, reference: 14, radius: 150, file: 'traffic.mp3' },
];
let mix = sanitizeMix(null);
try { mix = sanitizeMix(JSON.parse(localStorage.getItem('metro-sound-study'))); } catch {}
const listener = { x: 0, y: 8, z: 12, bearing: 0 };
let scene = 1, playing = false, starting = false, run = 0, sequenceRun = 0;
let speed = 1, solo = null, travel = 0, tactics = defaultTactics();
try { tactics = sanitizeTactics(JSON.parse(localStorage.getItem('metro-sound-tactics-v2'))); } catch {}
function saveTactics() { try { localStorage.setItem('metro-sound-tactics-v2', JSON.stringify(tactics)); } catch {} }
function policy(id) { return ambientPolicy(tactics[id][speed], speed); }
const trainSeq = createTrainSequenceAudio(audio, {
  getTuning: id => stationSounds.getTuning(id),
  getPolicy: () => policy('train'),
});
const stationSounds = setupStationSounds({
  ready,
  engine: audio,
  onStatus: status,
  onFail: fail,
  onTuningChange: (tuningId, tuning) => {
    const src = sources.find(s => s.tuningId === tuningId);
    if (src) audio.loops.get(src.id)?.applyTuning?.(tuning);
    if (tuningId in TRAIN_CUE_FILES) trainSeq.applyTuning(tuningId, tuning);
  },
});
const scenarios = [0, 1, 2, 3].map(i => ({
  name: msg(`sounds_scenario_${i}_name`),
  detail: msg(`sounds_scenario_${i}_detail`),
  weights: [[0.45, 0, 0], [1, 0.85, 0.6], [0.55, 1, 0.15], [0.3, 0.3, 1]][i],
  camera: [[0, 8, 12], [0, 8, 12], [0, -5, 20], [12, 3, -25]][i],
}));
function applyTactics() {
  for (const s of sources) {
    if (s.id === 'train') trainSeq.setPolicy(policy(s.id));
    else audio.loops.get(s.id)?.setPolicy(policy(s.id));
  }
  updateSpatial();
}
function drawTactics() {
  $('speeds').innerHTML = SPEEDS.map(value => `<button data-speed="${value}" aria-pressed="${value === speed}">${value}×</button>`).join('');
  $('speeds').querySelectorAll('button').forEach(button => button.onclick = () => { speed = Number(button.dataset.speed); drawTactics(); applyTactics(); });
  $('tactics').innerHTML = sources.map(s => `<tr><th scope="row">${s.label}<button class="solo" data-solo="${s.id}" aria-pressed="${solo === s.id}" aria-label="${msg('sounds_solo_aria', { label: s.label })}">${msg('sounds_solo')}</button></th>${SPEEDS.map(value => `<td class="${value === speed ? 'active-speed' : ''}"><select data-tactic="${s.id}" data-at-speed="${value}" aria-label="${msg('sounds_tactic_aria', { label: s.label, speed: value })}">${TACTICS.map(tc => `<option value="${tc.id}" ${tactics[s.id][value] === tc.id ? 'selected' : ''}>${msg(`sounds_tactic_${tc.id}_label`)}</option>`).join('')}</select></td>`).join('')}</tr>`).join('');
  $('tactics').querySelectorAll('select').forEach(select => select.onchange = () => { tactics[select.dataset.tactic][select.dataset.atSpeed] = select.value; saveTactics(); drawTactics(); applyTactics(); });
  $('tactics').querySelectorAll('[data-solo]').forEach(button => button.onclick = () => { solo = solo === button.dataset.solo ? null : button.dataset.solo; drawTactics(); updateSpatial(); });
  $('tactic-details').innerHTML = sources.map(s => `<p><strong>${s.label} · ${speed}×</strong><span>${msg(`sounds_tactic_${tactics[s.id][speed]}_detail`)}</span></p>`).join('');
}
document.querySelectorAll('[data-preset]').forEach(button => button.onclick = () => {
  const preset = button.dataset.preset, defaults = defaultTactics();
  for (const s of sources) tactics[s.id][speed] = preset === 'game' ? defaults[s.id][speed] : preset === 'skip' ? (s.id === 'train' ? 'skip' : defaults[s.id][speed]) : preset;
  saveTactics(); drawTactics(); applyTactics();
});
function replayPass() { travel = 0; trainSeq.replay(); updateSpatial(); }
$('replay-pass').onclick = replayPass;
$('replay-pass').before($('ambience'));
function status(text) { $('status').textContent = text; }
function fail(error) { status(msg('sounds_status_unavailable', { error: error.message })); console.error(error); }
async function ready() { await audio.enable(mix); $('enable').textContent = msg('sounds_enabled'); }
$('enable').onclick = () => ready().then(() => status(msg('sounds_status_ready'))).catch(fail);
function persist() { try { localStorage.setItem('metro-sound-study', JSON.stringify(mix)); } catch {} audio.apply(mix); }
function drawMixer() {
  $('mixer').innerHTML = Object.entries(mix).map(([id, v]) => {
    const label = msg(`sounds_mixer_${id}`, null, id);
    return `<div class="mixer-row"><label class="mix-title"><input type="checkbox" data-enable="${id}" ${v.enabled ? 'checked' : ''}>${label}</label><output id="${id}-value">${Math.round(v.volume * 100)}%</output><input aria-label="${msg('sounds_volume_aria', { label, id })}" type="range" min="0" max="100" value="${v.volume * 100}" data-volume="${id}"></div>`;
  }).join('');
  $('mixer').querySelectorAll('[data-enable]').forEach(el => el.onchange = () => { mix[el.dataset.enable].enabled = el.checked; persist(); });
  $('mixer').querySelectorAll('[data-volume]').forEach(el => el.oninput = () => { mix[el.dataset.volume].volume = Number(el.value) / 100; $(el.dataset.volume + '-value').textContent = el.value + '%'; persist(); });
}
drawMixer();
$('reset').onclick = () => { mix = sanitizeMix(null); drawMixer(); persist(); };
$('settings-toggle').onclick = () => { const hidden = $('settings').hidden = !$('settings').hidden; $('settings-toggle').setAttribute('aria-expanded', String(!hidden)); document.body.classList.toggle('settings-hidden', hidden); document.querySelector('.workspace').classList.toggle('settings-hidden', hidden); };
$('effects').innerHTML = effects.map(({ icon }, i) => {
  const n = msg(`sounds_effect_${i}_name`);
  const h = msg(`sounds_effect_${i}_hint`);
  const l = msg(`sounds_effect_${i}_label`);
  return `<article class="effect"><button class="effect-play" data-effect="${i}" aria-label="${msg('sounds_effect_play_aria', { name: n })}"><span>${icon}</span>${n} <small>▶</small></button><p>${h}</p><div class="chosen-sound">${l}</div></article>`;
}).join('');
async function effect(i) {
  const epoch = audio.epoch; await ready(); if (epoch !== audio.epoch) return; await audio.play(effects[i].file, 'effects', { epoch });
  const n = msg(`sounds_effect_${i}_name`);
  const h = msg(`sounds_effect_${i}_hint`);
  const l = msg(`sounds_effect_${i}_label`);
  $('last-action').textContent = n; $('last-detail').textContent = h; $('block-icon').textContent = effects[i].icon;
  status(`${n} · ${l}`);
}
$('effects').querySelectorAll('button').forEach(button => button.onclick = () => effect(Number(button.dataset.effect)).catch(fail));
$('sequence').onclick = async () => { const token = ++sequenceRun; try { await ready(); for (const i of [0, 3, 1, 2, 4, 5]) { if (token !== sequenceRun) return; await effect(i); await new Promise(r => setTimeout(r, 450)); } } catch (error) { fail(error); } };
function stop() { ++run; ++sequenceRun; playing = false; starting = false; music.stop(); stationSounds.stop(); trainSeq.stop(); audio.stop(); $('ambience').textContent = msg('sounds_play_scene'); status(msg('sounds_status_stopped')); }
$('stop').onclick = stop;
$('scenarios').innerHTML = scenarios.map((s, i) => `<button data-scene="${i}" aria-pressed="${i === scene}">${s.name}</button>`).join('');
$('scenarios').querySelectorAll('button').forEach(button => button.onclick = () => {
  scene = Number(button.dataset.scene); const c = scenarios[scene].camera; [listener.x, listener.y, listener.z] = c;
  $('height').value = listener.y; updateScene(); updateSpatial();
});
function updateScene() {
  $('scenario-description').textContent = scenarios[scene].detail;
  $('scenarios').querySelectorAll('button').forEach((button, i) => button.setAttribute('aria-pressed', String(i === scene)));
}
updateScene();
$('ambience').onclick = async () => {
  if (playing || starting) { stop(); return; }
  audio.stop();
  starting = true; const token = ++run; $('ambience').textContent = msg('sounds_cancel_loading'); status(msg('sounds_status_loading_ambience'));
  try {
    await ready(); if (token !== run) return;
    await Promise.all([
      ...sources.filter(s => s.id !== 'train').map(s => audio.load(s.file)),
      trainSeq.preload(),
    ]); if (token !== run) return;
    for (const s of sources) {
      if (s.id === 'train') continue;
      const voice = await audio.ambient(s.file, s.id, policy(s.id), stationSounds.getTuning(s.tuningId));
      if (token !== run) { voice?.stop(); return; }
    }
    travel = 0;
    trainSeq.start(0);
    playing = true; starting = false; $('ambience').textContent = msg('sounds_stop_scene'); updateSpatial(); status(msg('sounds_status_playing_scene'));
  } catch (error) { if (token === run) { stop(); fail(error); } }
};
const svgNS = 'http://www.w3.org/2000/svg';
sources.forEach(s => {
  const group = document.createElementNS(svgNS, 'g'); group.id = 'marker-' + s.id;
  group.innerHTML = `<circle class="marker-halo" r="32" fill="${s.color}" opacity=".12"/>${s.id === 'train' ? `<circle class="marker-door-ring" r="14" fill="none" stroke="${s.color}" stroke-width="2" stroke-dasharray="4 3" opacity="0"/>` : ''}<circle class="marker-dot" r="7" fill="${s.color}"/><text x="14" y="-8">${s.label.toUpperCase()}</text>`;
  $('source-markers').append(group);
});
$('sources').innerHTML = sources.map(s => `<div><span class="dot" style="background:${s.color}"></span><strong>${s.label}</strong><span id="distance-${s.id}"></span><meter id="level-${s.id}" min="0" max="1" value="0" aria-label="${msg('sounds_distance_gain_aria', { label: s.label })}"></meter></div>`).join('');
function updateSpatial() {
  const pass = trainRunState(travel, $('motion').checked); sources[1].x = pass.x;
  const phaseText = msg(PASS_PHASE_KEYS[pass.phase], null, pass.phase);
  const soloText = solo ? msg('sounds_pass_solo_suffix', { label: sources.find(s => s.id === solo).label }) : '';
  $('pass-status').textContent = msg('sounds_pass_status', { speed, phase: phaseText, travel: travel.toFixed(1), solo: soloText });
  const px = x => 380 + x * 7.6, pz = z => 175 + z * 3.5;
  $('listener').setAttribute('transform', `translate(${px(listener.x)} ${pz(listener.z)})`);
  $('heading').setAttribute('transform', `rotate(${-listener.bearing * 180 / Math.PI})`);
  $('height-value').textContent = `${listener.y} ${msg('sounds_unit_m')}`;
  $('bearing-value').textContent = `${Math.round(listener.bearing * 180 / Math.PI)}°`;
  const trainMarker = $('marker-train');
  if (trainMarker) {
    trainMarker.classList.toggle('is-gap', pass.phase === 'Between trains');
    trainMarker.classList.toggle('is-doors-open', pass.doorPhase > 0.02);
    const doorRing = trainMarker.querySelector('.marker-door-ring');
    if (doorRing) {
      doorRing.setAttribute('r', String(11 + pass.doorPhase * 8));
      doorRing.setAttribute('opacity', pass.doorPhase > 0.02 ? String(0.35 + pass.doorPhase * 0.55) : '0');
    }
  }
  sources.forEach((s, i) => {
    const spatial = spatialMix(listener, s, s), gain = spatial.gain * scenarios[scene].weights[i] * (s.id === 'train' ? pass.gain : 1) * (solo && solo !== s.id ? 0 : 1) * (policy(s.id).mode === 'mute' ? 0 : 1);
    const ct = audio.context?.currentTime ?? 0;
    if (s.id === 'train') {
      if (trainSeq.level && trainSeq.pan) {
        trainSeq.level.gain.setTargetAtTime(gain * 0.65, ct, 0.015);
        trainSeq.pan.pan.setTargetAtTime(spatial.pan, ct, 0.025);
      }
    } else {
      const voice = audio.loops.get(s.id);
      if (voice) { voice.tick(); voice.level.gain.setTargetAtTime(gain * 0.65, ct, 0.08); voice.pan.pan.setTargetAtTime(spatial.pan, ct, 0.025); }
    }
    $('marker-' + s.id).setAttribute('transform', `translate(${px(s.x)} ${pz(s.z)})`);
    $('distance-' + s.id).textContent = `${spatial.distance.toFixed(1)} ${msg('sounds_unit_m')} · ${Math.round(gain * 100)}%`;
    $('level-' + s.id).value = gain;
  });
}
$('height').oninput = () => { listener.y = Number($('height').value); updateSpatial(); };
$('bearing').oninput = () => { listener.bearing = Number($('bearing').value) * Math.PI / 180; updateSpatial(); };
$('motion').onchange = updateSpatial;
function move(event) { const rect = $('map').getBoundingClientRect(); listener.x = Math.max(-50, Math.min(50, ((event.clientX - rect.left) / rect.width * 760 - 380) / 7.6)); listener.z = Math.max(-50, Math.min(50, ((event.clientY - rect.top) / rect.height * 350 - 175) / 3.5)); updateSpatial(); }
$('map').onpointerdown = event => { if (event.button !== 0) return; $('map').setPointerCapture(event.pointerId); move(event); };
$('map').onpointermove = event => { if ($('map').hasPointerCapture(event.pointerId)) move(event); };
$('map').setAttribute('tabindex', '0');
$('map').setAttribute('aria-label', msg('sounds_map_aria'));
$('map').onkeydown = event => { const d = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] }[event.key]; if (d) { event.preventDefault(); listener.x = Math.max(-50, Math.min(50, listener.x + d[0])); listener.z = Math.max(-50, Math.min(50, listener.z + d[1])); updateSpatial(); } };
let last = 0;
function frame(now) { const dt = Math.min((now - last) / 1000, 0.25); last = now; if (playing) { if ($('motion').checked) { travel += dt * speed; trainSeq.step(dt, speed, true); } updateSpatial(); } requestAnimationFrame(frame); }
drawTactics();
requestAnimationFrame(frame);
updateSpatial();
document.querySelectorAll('[data-sample]').forEach(button => button.onclick = async () => { try { const epoch = audio.epoch; await ready(); if (epoch === audio.epoch) { await audio.play(button.dataset.sample, 'effects', { epoch }); status(msg('sounds_sample_footstep_status')); } } catch (error) { fail(error); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) { stop(); audio.context?.suspend(); } });
