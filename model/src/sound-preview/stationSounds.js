import { IS_EN, msg } from '../studio-i18n.js';

const LOOP_MIX_WEIGHTS = {
  'station-air-soft': 0.55,
  'concourse-talking-soft': 0.50,
  'train-arrival-soft': 0.42,
};

function pickLocale(zh, en) {
  return IS_EN ? (en ?? zh) : (zh ?? en);
}

export function setupStationSounds({ ready, engine, onStatus, onFail }) {
  const root = document.getElementById('station-tracks');
  const mixBtn = document.getElementById('station-mix-play');
  const seqBtn = document.getElementById('station-seq-play');
  const stopBtn = document.getElementById('station-stop');
  const nowEl = document.getElementById('station-now');
  if (!root) return { stop() {} };

  let items = [];
  const active = new Map(); // id -> { voice, button, item }
  let runToken = 0;

  function playLabel(item) {
    return msg(item.loop ? 'sounds_station_play_loop' : 'sounds_station_play_cue');
  }

  function updateControls() {
    const names = [...active.values()].map(a => pickLocale(a.item.title_zh, a.item.title_en));
    const anyLoop = [...active.values()].some(a => a.item.loop);
    if (mixBtn) {
      mixBtn.setAttribute('aria-pressed', String(
        Object.keys(LOOP_MIX_WEIGHTS).every(id => active.has(id)),
      ));
    }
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

  function stopOne(id) {
    const entry = active.get(id);
    if (!entry) return;
    active.delete(id);
    try { entry.voice.source.stop(); } catch {}
    entry.button.setAttribute('aria-pressed', 'false');
    entry.button.textContent = playLabel(entry.item);
    updateControls();
  }

  function stop() {
    ++runToken;
    for (const id of [...active.keys()]) stopOne(id);
    updateControls();
  }

  async function startItem(item, button, { gain = 0.72 } = {}) {
    const epoch = engine.epoch;
    await ready();
    if (epoch !== engine.epoch) return null;
    if (active.has(item.id)) stopOne(item.id);
    const bus = item.loop ? 'ambience' : 'effects';
    const voice = await engine.play(item.file, bus, { loop: item.loop, epoch, gain });
    if (!voice) return null;
    active.set(item.id, { voice, button, item });
    button.setAttribute('aria-pressed', 'true');
    button.textContent = msg('sounds_station_btn_stop');
    const prevEnded = voice.source.onended;
    voice.source.onended = () => {
      prevEnded?.();
      if (active.get(item.id)?.voice === voice) {
        active.delete(item.id);
        button.setAttribute('aria-pressed', 'false');
        button.textContent = playLabel(item);
        updateControls();
      }
    };
    updateControls();
    return voice;
  }

  if (mixBtn) {
    mixBtn.onclick = async () => {
      const allOn = Object.keys(LOOP_MIX_WEIGHTS).every(id => active.has(id));
      if (allOn) {
        for (const id of Object.keys(LOOP_MIX_WEIGHTS)) stopOne(id);
        return;
      }
      const token = ++runToken;
      try {
        await ready();
        if (token !== runToken) return;
        for (const [id, gain] of Object.entries(LOOP_MIX_WEIGHTS)) {
          const item = items.find(x => x.id === id);
          const button = root.querySelector(`[data-station-play="${id}"]`);
          if (item && button && !active.has(id)) {
            await startItem(item, button, { gain });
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
        const airItem = items.find(x => x.id === 'station-air-soft');
        const airBtn = root.querySelector('[data-station-play="station-air-soft"]');
        if (airItem && airBtn) await startItem(airItem, airBtn, { gain: 0.45 });
        for (const id of ['door-close-soft', 'broadcast-haze-soft', 'warning-gate-psd-soft']) {
          if (myToken !== runToken) return;
          const item = items.find(x => x.id === id);
          const button = root.querySelector(`[data-station-play="${id}"]`);
          if (!item || !button) continue;
          await startItem(item, button, { gain: 0.78 });
          const waitMs = Math.min(6200, Math.max(2500, Math.round((item.metrics?.duration_s ?? 5) * 450)));
          await new Promise(r => setTimeout(r, waitMs));
        }
      } catch (err) {
        onFail?.(err);
      }
    };
  }

  if (stopBtn) stopBtn.onclick = stop;

  fetch(new URL('./sounds/station/manifest.json', document.baseURI))
    .then(r => {
      if (!r.ok) throw Error(r.status);
      return r.json();
    })
    .then(data => {
      items = data;
      root.innerHTML = '';
      for (const item of items) {
        const card = document.createElement('article');
        card.className = 'station-card';

        const eyebrow = document.createElement('p');
        eyebrow.className = 'eyebrow';
        eyebrow.textContent = msg(`sounds_station_cat_${item.category}`, null, item.category.toUpperCase());

        const title = document.createElement('h3');
        title.textContent = pickLocale(item.title_zh, item.title_en);

        const desc = document.createElement('p');
        desc.textContent = pickLocale(item.desc_zh, item.desc_en);

        const actions = document.createElement('div');
        actions.className = 'station-actions';
        const button = document.createElement('button');
        button.dataset.stationPlay = item.id;
        button.setAttribute('aria-pressed', 'false');
        button.textContent = playLabel(item);
        button.onclick = async () => {
          try {
            if (active.has(item.id)) {
              stopOne(item.id);
              return;
            }
            await startItem(item, button, { gain: item.loop ? 0.58 : 0.78 });
          } catch (err) {
            onFail?.(err);
          }
        };
        actions.append(button);

        const m = item.metrics || {};
        const stats = document.createElement('small');
        stats.className = 'station-metrics';
        stats.textContent = msg('sounds_station_metrics', {
          dur: m.duration_s ?? '—',
          crest: m.crest_db ?? '—',
          hi: m.above_4000hz_db ?? '—',
        });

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

        card.append(eyebrow, title, desc, actions, stats, refs);
        root.append(card);
      }
      if (mixBtn) mixBtn.disabled = false;
      if (seqBtn) seqBtn.disabled = false;
      updateControls();
    })
    .catch(() => {
      if (nowEl) nowEl.textContent = msg('sounds_station_load_error');
    });

  return { stop };
}
