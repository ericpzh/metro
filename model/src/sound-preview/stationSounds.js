import { IS_EN, msg } from '../studio-i18n.js';

const STORAGE_KEY = 'metro-station-sound-tuning-v3';
const RAW_TUNING = Object.freeze({ gain: 0.85, pitchSt: 0, hpHz: 20, lpHz: 18000, softDb: 0 });
const LOOP_MIX_IDS = ['station-base-noise'];
const EXTRA_TRAFFIC_ITEM = Object.freeze({
  id: 'street-traffic',
  file: 'traffic.mp3',
  category: 'traffic',
  role: 'loop',
  bus: 'traffic',
  loop: true,
  default_tuning: { gain: 1.0, pitchSt: 0, hpHz: 40, lpHz: 16000, softDb: 0 },
  title_zh: '轻度街道交通',
  title_en: 'Light street traffic',
  desc_zh: '在路边录下的车流声。用它来表现整条路的车流，比给每辆车都加声音更自然。',
  desc_en: 'Traffic recorded at the roadside. Using it for a whole road sounds more natural than putting a sound on every car.',
  field_ref_zh: 'CC0 现场录音 · Freesound #66794',
  field_ref_en: 'CC0 field recording · Freesound #66794',
  online_refs: [
    {
      label: 'ViaTorci / Freesound (66794)',
      url: 'https://freesound.org/people/ViaTorci/sounds/66794/',
    },
  ],
  metrics: { duration_s: 62.07 },
});

function pickLocale(zh, en) {
  return IS_EN ? (en ?? zh) : (zh ?? en);
}

function formatTime(seconds, precise = false) {
  const s = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  if (precise) return `${s.toFixed(1)}s`;
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function clampTuning(raw, fallback) {
  const base = fallback || { gain: 0.75, pitchSt: 0, hpHz: 40, lpHz: 16000, softDb: 0 };
  const n = (v, fb, lo, hi) => {
    const x = Number(v);
    return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : fb;
  };
  return {
    gain: n(raw?.gain, base.gain, 0, 2),
    pitchSt: n(raw?.pitchSt, base.pitchSt, -18, 6),
    hpHz: n(raw?.hpHz, base.hpHz, 20, 1500),
    lpHz: n(raw?.lpHz, base.lpHz, 1000, 16000),
    softDb: n(raw?.softDb, base.softDb, -18, 0),
  };
}

function loadSavedTunings() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function formatHz(hz) {
  return hz >= 1000 ? `${(hz / 1000).toFixed(hz >= 10000 ? 0 : 1)} kHz` : `${Math.round(hz)} Hz`;
}

function formatPitch(st) {
  const rounded = Math.round(st * 2) / 2;
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toFixed(1)} st`;
}

export function setupStationSounds({ ready, engine, onStatus, onFail, onTuningChange }) {
  const root = document.getElementById('station-tracks');
  const mixBtn = document.getElementById('station-mix-play');
  const seqBtn = document.getElementById('station-seq-play');
  const stopBtn = document.getElementById('station-stop');
  const rawAllBtn = document.getElementById('station-raw-all');
  const copyBtn = document.getElementById('station-copy-tuning');
  const resetAllBtn = document.getElementById('station-reset-tuning');
  const nowEl = document.getElementById('station-now');
  if (!root) return { stop() {}, getTuning() { return null; } };

  let items = [];
  let globalRaw = false;
  const savedTunings = loadSavedTunings();
  const cards = new Map(); // id -> state
  const active = new Map(); // id -> { voice, button, item }
  let runToken = 0;
  let rafId = 0;

  function persistTunings() {
    const out = {};
    for (const [id, card] of cards.entries()) out[id] = { ...card.tuning };
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(out)); } catch {}
  }

  function effectiveTuning(card) {
    if (globalRaw || card.raw) return { ...RAW_TUNING, gain: card.tuning.gain };
    return card.tuning;
  }

  function playLabel(card) {
    return msg(card.loop ? 'sounds_station_play_loop' : 'sounds_station_play_cue');
  }

  function updateCardProgress(card, pos) {
    const dur = Math.max(card.duration, 0.01);
    const clamped = Math.max(0, Math.min(dur, pos));
    const precise = dur < 10;
    card.pos = clamped;
    card.seek.max = dur.toFixed(2);
    card.seek.value = clamped.toFixed(2);
    card.timeOut.textContent = `${formatTime(clamped, precise)} / ${formatTime(dur, precise)}`;
  }

  function syncVoiceTuning(id) {
    const card = cards.get(id);
    if (!card) return;
    const tuning = effectiveTuning(card);
    const entry = active.get(id);
    if (entry) entry.voice.applyTuning?.(tuning);
    onTuningChange?.(id, tuning);
  }

  function syncCardControls(card) {
    const t = card.tuning;
    card.controls.gain.input.value = String(Math.round(t.gain * 100));
    card.controls.gain.out.textContent = `${Math.round(t.gain * 100)}%`;
    card.controls.pitchSt.input.value = String(t.pitchSt);
    card.controls.pitchSt.out.textContent = formatPitch(t.pitchSt);
    card.controls.hpHz.input.value = String(Math.round(t.hpHz));
    card.controls.hpHz.out.textContent = formatHz(t.hpHz);
    card.controls.lpHz.input.value = String(Math.round(t.lpHz));
    card.controls.lpHz.out.textContent = t.lpHz >= 16000 ? msg('sounds_station_tune_open') : formatHz(t.lpHz);
    card.controls.softDb.input.value = String(t.softDb);
    card.controls.softDb.out.textContent = `${t.softDb.toFixed(1)} dB`;
    card.loopBtn.setAttribute('aria-pressed', String(card.loop));
    card.rawBtn.setAttribute('aria-pressed', String(globalRaw || card.raw));
    card.tunerEl.classList.toggle('is-raw', globalRaw || card.raw);
    if (!active.has(card.item.id)) card.button.textContent = playLabel(card);
  }

  function ensureTicker() {
    if (rafId || active.size === 0) return;
    const tick = () => {
      rafId = 0;
      if (active.size === 0) return;
      const now = engine.context?.currentTime ?? 0;
      for (const [id, entry] of active.entries()) {
        const card = cards.get(id);
        if (!card || card.dragging) continue;
        const dur = entry.voice.duration || card.duration;
        if (dur > 0) card.duration = dur;
        const rate = entry.voice.rate ?? 1;
        const anchor = entry.voice.anchorTime ?? entry.voice.startTime ?? 0;
        const anchorPos = entry.voice.posAtAnchor ?? entry.voice.offset ?? 0;
        const elapsed = Math.max(0, now - anchor) * rate;
        const rawPos = anchorPos + elapsed;
        const pos = entry.voice.loop && dur > 0
          ? ((rawPos % dur) + dur) % dur
          : Math.min(dur, rawPos);
        updateCardProgress(card, pos);
      }
      if (active.size > 0) rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  function updateControls() {
    const names = [...active.values()].map(a => pickLocale(a.item.title_zh, a.item.title_en));
    const anyLoop = [...active.values()].some(a => a.voice.loop);
    if (mixBtn) {
      mixBtn.setAttribute('aria-pressed', String(LOOP_MIX_IDS.every(id => active.has(id))));
    }
    if (rawAllBtn) rawAllBtn.setAttribute('aria-pressed', String(globalRaw));
    if (stopBtn) stopBtn.disabled = active.size === 0;
    if (nowEl) {
      nowEl.textContent = names.length
        ? msg('sounds_station_now_playing', { names: names.join(' + ') })
        : msg('sounds_station_now_default');
    }
    if (onStatus && names.length && anyLoop) {
      onStatus(msg('sounds_station_status_active', { count: names.length }));
    }
  }

  function stopOne(id, { resetPos = true } = {}) {
    const entry = active.get(id);
    if (!entry) return;
    active.delete(id);
    try { entry.voice.source.stop(); } catch {}
    const card = cards.get(id);
    entry.button.setAttribute('aria-pressed', 'false');
    if (card) {
      entry.button.textContent = playLabel(card);
      if (resetPos) updateCardProgress(card, 0);
    }
    if (active.size === 0 && rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    updateControls();
  }

  function stop() {
    ++runToken;
    for (const id of [...active.keys()]) stopOne(id, { resetPos: true });
    for (const card of cards.values()) {
      if (!card.dragging) updateCardProgress(card, 0);
    }
    updateControls();
  }

  async function startItem(item, button, { offset = 0, forceLoop = null } = {}) {
    const card = cards.get(item.id);
    const epoch = engine.epoch;
    await ready();
    if (epoch !== engine.epoch) return null;
    if (active.has(item.id)) stopOne(item.id, { resetPos: false });
    const bus = item.bus || (item.loop ? 'ambience' : 'effects');
    const tuning = card ? effectiveTuning(card) : (item.default_tuning || RAW_TUNING);
    const useLoop = forceLoop !== null ? forceLoop : (card ? card.loop : item.loop);
    const voice = await engine.play(item.file, bus, {
      loop: useLoop,
      epoch,
      gain: tuning.gain,
      offset,
      tuning,
    });
    if (!voice) return null;
    active.set(item.id, { voice, button, item });
    if (card) {
      if (voice.duration > 0) card.duration = voice.duration;
      updateCardProgress(card, voice.offset);
    }
    button.setAttribute('aria-pressed', 'true');
    button.textContent = msg('sounds_station_btn_stop');
    const prevEnded = voice.source.onended;
    voice.source.onended = () => {
      prevEnded?.();
      if (active.get(item.id)?.voice === voice) {
        active.delete(item.id);
        button.setAttribute('aria-pressed', 'false');
        const endedCard = cards.get(item.id);
        if (endedCard) {
          button.textContent = playLabel(endedCard);
          if (!endedCard.dragging) updateCardProgress(endedCard, 0);
        }
        if (active.size === 0 && rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        updateControls();
      }
    };
    ensureTicker();
    updateControls();
    return voice;
  }

  if (mixBtn) {
    mixBtn.onclick = async () => {
      const allOn = LOOP_MIX_IDS.every(id => active.has(id));
      if (allOn) {
        for (const id of LOOP_MIX_IDS) stopOne(id);
        return;
      }
      const token = ++runToken;
      try {
        await ready();
        if (token !== runToken) return;
        for (const id of LOOP_MIX_IDS) {
          const item = items.find(x => x.id === id);
          const button = root.querySelector(`[data-station-play="${id}"]`);
          if (item && button && !active.has(id)) {
            await startItem(item, button, { forceLoop: true });
            if (token !== runToken) return;
          }
        }
      } catch (err) {
        onFail?.(err);
      }
    };
  }

  if (seqBtn) {
    seqBtn.onclick = async () => {
      try {
        stop();
        const myToken = ++runToken;
        await ready();
        if (myToken !== runToken) return;
        const trigger = async (id, forceLoop = false) => {
          if (myToken !== runToken) return;
          const item = items.find(x => x.id === id);
          const button = root.querySelector(`[data-station-play="${id}"]`);
          if (item && button) await startItem(item, button, { forceLoop });
        };
        const wait = ms => new Promise(r => setTimeout(r, ms));
        await trigger('station-base-noise', true);
        await wait(600);
        await trigger('turnstile-tap-open', false);
        await wait(850);
        await trigger('train-slow-down', false);
        await wait(4500);
        await trigger('door-open-movement', false);
        await wait(2400);
        await trigger('station-broadcast', false);
        await wait(5800);
        await trigger('door-closing-warning', false);
        await wait(2200);
        await trigger('door-close-movement', false);
        await wait(1600);
        await trigger('train-speed-up', false);
      } catch (err) {
        onFail?.(err);
      }
    };
  }

  if (stopBtn) stopBtn.onclick = stop;

  if (rawAllBtn) {
    rawAllBtn.onclick = () => {
      globalRaw = !globalRaw;
      for (const [id, card] of cards.entries()) {
        syncCardControls(card);
        syncVoiceTuning(id);
      }
      updateControls();
    };
  }

  if (copyBtn) {
    copyBtn.onclick = async () => {
      const payload = {};
      for (const [id, card] of cards.entries()) {
        payload[id] = {
          gain: Number(card.tuning.gain.toFixed(2)),
          pitchSt: Number(card.tuning.pitchSt.toFixed(1)),
          hpHz: Math.round(card.tuning.hpHz),
          lpHz: Math.round(card.tuning.lpHz),
          softDb: Number(card.tuning.softDb.toFixed(1)),
        };
      }
      const text = JSON.stringify(payload, null, 2);
      try {
        await navigator.clipboard.writeText(text);
        if (nowEl) nowEl.textContent = msg('sounds_station_copied');
        onStatus?.(msg('sounds_station_copied'));
      } catch {
        window.prompt(msg('sounds_station_copy_fallback'), text);
      }
    };
  }

  if (resetAllBtn) {
    resetAllBtn.onclick = () => {
      globalRaw = false;
      for (const [id, card] of cards.entries()) {
        card.raw = false;
        card.loop = Boolean(card.item.loop);
        card.tuning = clampTuning(card.item.default_tuning, card.item.default_tuning);
        syncCardControls(card);
        syncVoiceTuning(id);
      }
      persistTunings();
      updateControls();
      if (nowEl) nowEl.textContent = msg('sounds_station_reset_done');
    };
  }

  function makeSliderRow(labelKey, { min, max, step, onInput }) {
    const row = document.createElement('label');
    row.className = 'station-tune-row';
    const name = document.createElement('span');
    name.textContent = msg(labelKey);
    const out = document.createElement('output');
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.oninput = () => onInput(Number(input.value));
    row.append(name, out, input);
    return { row, input, out };
  }

  fetch(new URL('./sounds/station/manifest.json', document.baseURI))
    .then(r => {
      if (!r.ok) throw Error(r.status);
      return r.json();
    })
    .then(data => {
      items = [...data, EXTRA_TRAFFIC_ITEM];
      root.innerHTML = '';
      cards.clear();
      for (const item of items) {
        const cardEl = document.createElement('article');
        cardEl.className = 'station-card';

        const eyebrow = document.createElement('p');
        eyebrow.className = 'eyebrow';
        eyebrow.textContent = msg(`sounds_station_cat_${item.category}`, null, item.category.toUpperCase());

        const title = document.createElement('h3');
        const titleText = pickLocale(item.title_zh, item.title_en);
        title.textContent = titleText;

        const desc = document.createElement('p');
        desc.textContent = pickLocale(item.desc_zh, item.desc_en);

        const actions = document.createElement('div');
        actions.className = 'station-actions';
        const button = document.createElement('button');
        button.dataset.stationPlay = item.id;
        button.setAttribute('aria-pressed', 'false');

        const loopBtn = document.createElement('button');
        loopBtn.type = 'button';
        loopBtn.className = 'station-pill';
        loopBtn.dataset.stationLoop = item.id;
        loopBtn.textContent = msg('sounds_station_loop_toggle');

        const rawBtn = document.createElement('button');
        rawBtn.type = 'button';
        rawBtn.className = 'station-pill';
        rawBtn.dataset.stationRaw = item.id;
        rawBtn.textContent = msg('sounds_station_raw_toggle');

        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.className = 'station-pill station-reset-one';
        resetBtn.textContent = msg('sounds_station_reset_one');

        actions.append(button, loopBtn, rawBtn, resetBtn);

        const m = item.metrics || {};
        const duration = Number(m.duration_s) > 0 ? Number(m.duration_s) : 10;

        const scrubber = document.createElement('div');
        scrubber.className = 'station-scrubber';
        const seek = document.createElement('input');
        seek.type = 'range';
        seek.className = 'station-seek';
        seek.min = '0';
        seek.max = duration.toFixed(2);
        seek.step = '0.05';
        seek.value = '0';
        seek.dataset.stationSeek = item.id;
        seek.setAttribute('aria-label', msg('sounds_station_seek_aria', { title: titleText }));
        const timeOut = document.createElement('output');
        timeOut.className = 'station-time';
        const precise = duration < 10;
        timeOut.textContent = `${formatTime(0, precise)} / ${formatTime(duration, precise)}`;
        scrubber.append(seek, timeOut);

        const tuning = clampTuning(savedTunings[item.id], item.default_tuning);

        const tunerEl = document.createElement('div');
        tunerEl.className = 'station-tuner';
        const onTuneChange = () => {
          syncCardControls(cardState);
          syncVoiceTuning(item.id);
          persistTunings();
        };
        const controls = {
          gain: makeSliderRow('sounds_station_tune_gain', {
            min: 0, max: 200, step: 1,
            onInput: v => { cardState.tuning.gain = v / 100; onTuneChange(); },
          }),
          pitchSt: makeSliderRow('sounds_station_tune_pitch', {
            min: -18, max: 6, step: 0.5,
            onInput: v => { cardState.tuning.pitchSt = v; onTuneChange(); },
          }),
          hpHz: makeSliderRow('sounds_station_tune_hp', {
            min: 20, max: 1500, step: 10,
            onInput: v => { cardState.tuning.hpHz = v; onTuneChange(); },
          }),
          lpHz: makeSliderRow('sounds_station_tune_lp', {
            min: 1000, max: 16000, step: 100,
            onInput: v => { cardState.tuning.lpHz = v; onTuneChange(); },
          }),
          softDb: makeSliderRow('sounds_station_tune_soft', {
            min: -18, max: 0, step: 0.5,
            onInput: v => { cardState.tuning.softDb = v; onTuneChange(); },
          }),
        };
        for (const c of Object.values(controls)) tunerEl.append(c.row);

        const cardState = {
          item, button, loopBtn, rawBtn, tunerEl, controls,
          seek, timeOut, duration, pos: 0, dragging: false,
          loop: Boolean(item.loop), raw: false, tuning,
        };
        cards.set(item.id, cardState);
        syncCardControls(cardState);

        button.onclick = async () => {
          try {
            if (active.has(item.id)) {
              stopOne(item.id, { resetPos: true });
              return;
            }
            const startAt = cardState.pos >= cardState.duration - 0.1 ? 0 : cardState.pos;
            await startItem(item, button, { offset: startAt });
          } catch (err) {
            onFail?.(err);
          }
        };

        loopBtn.onclick = () => {
          cardState.loop = !cardState.loop;
          const entry = active.get(item.id);
          if (entry) {
            entry.voice.loop = cardState.loop;
            entry.voice.source.loop = cardState.loop;
          }
          syncCardControls(cardState);
          updateControls();
        };

        rawBtn.onclick = () => {
          if (globalRaw) {
            globalRaw = false;
            for (const [oid, ocard] of cards.entries()) {
              ocard.raw = oid === item.id;
              syncCardControls(ocard);
              syncVoiceTuning(oid);
            }
          } else {
            cardState.raw = !cardState.raw;
            syncCardControls(cardState);
            syncVoiceTuning(item.id);
          }
          updateControls();
        };

        resetBtn.onclick = () => {
          cardState.raw = false;
          cardState.tuning = clampTuning(item.default_tuning, item.default_tuning);
          syncCardControls(cardState);
          syncVoiceTuning(item.id);
          persistTunings();
        };

        seek.addEventListener('pointerdown', () => { cardState.dragging = true; });
        const endDrag = () => { cardState.dragging = false; };
        seek.addEventListener('pointerup', endDrag);
        seek.addEventListener('pointercancel', endDrag);

        seek.oninput = () => {
          cardState.dragging = true;
          const target = Number(seek.value);
          cardState.pos = target;
          const isPrecise = cardState.duration < 10;
          timeOut.textContent = `${formatTime(target, isPrecise)} / ${formatTime(cardState.duration, isPrecise)}`;
        };

        seek.onchange = async () => {
          cardState.dragging = false;
          const target = Number(seek.value);
          cardState.pos = target;
          try {
            await startItem(item, button, { offset: target });
          } catch (err) {
            onFail?.(err);
          }
        };

        const refs = document.createElement('div');
        refs.className = 'station-refs';
        const fieldRefText = pickLocale(item.field_ref_zh, item.field_ref_en);
        if (fieldRefText) {
          const fieldNote = document.createElement('small');
          fieldNote.className = 'station-field-ref';
          fieldNote.textContent = msg('sounds_station_field_ref', { ref: fieldRefText });
          refs.append(fieldNote);
        }
        for (const ref of item.online_refs || []) {
          const a = document.createElement('a');
          a.href = ref.url;
          a.target = '_blank';
          a.rel = 'noreferrer';
          a.textContent = `${ref.label} ↗`;
          refs.append(a);
        }

        cardEl.append(eyebrow, title, desc, actions, scrubber, tunerEl, refs);
        root.append(cardEl);
      }
      if (mixBtn) mixBtn.disabled = false;
      if (seqBtn) seqBtn.disabled = false;
      if (rawAllBtn) rawAllBtn.disabled = false;
      if (copyBtn) copyBtn.disabled = false;
      if (resetAllBtn) resetAllBtn.disabled = false;
      updateControls();
      for (const [id, card] of cards.entries()) {
        onTuningChange?.(id, effectiveTuning(card));
      }
    })
    .catch(() => {
      if (nowEl) nowEl.textContent = msg('sounds_station_load_error');
    });

  return {
    stop,
    getTuning(id) {
      const card = cards.get(id);
      return card ? effectiveTuning(card) : null;
    },
  };
}
