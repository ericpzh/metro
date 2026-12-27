import { IS_EN, msg } from '../studio-i18n.js';

const LOOP_MIX_WEIGHTS = {
  'station-air-soft': 0.55,
  'concourse-talking-soft': 0.50,
  'train-arrival-soft': 0.42,
};

function pickLocale(zh, en) {
  return IS_EN ? (en ?? zh) : (zh ?? en);
}

function formatTime(seconds) {
  const s = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function setupStationSounds({ ready, engine, onStatus, onFail }) {
  const root = document.getElementById('station-tracks');
  const mixBtn = document.getElementById('station-mix-play');
  const seqBtn = document.getElementById('station-seq-play');
  const stopBtn = document.getElementById('station-stop');
  const nowEl = document.getElementById('station-now');
  if (!root) return { stop() {} };

  let items = [];
  const cards = new Map(); // id -> { item, button, seek, timeOut, duration, pos, dragging }
  const active = new Map(); // id -> { voice, button, item, gain }
  let runToken = 0;
  let rafId = 0;

  function playLabel(item) {
    return msg(item.loop ? 'sounds_station_play_loop' : 'sounds_station_play_cue');
  }

  function updateCardProgress(card, pos) {
    const dur = Math.max(card.duration, 0.01);
    const clamped = Math.max(0, Math.min(dur, pos));
    card.pos = clamped;
    card.seek.max = dur.toFixed(2);
    card.seek.value = clamped.toFixed(2);
    card.timeOut.textContent = `${formatTime(clamped)} / ${formatTime(dur)}`;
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
        const elapsed = Math.max(0, now - entry.voice.startTime);
        const pos = entry.item.loop && dur > 0
          ? (entry.voice.offset + elapsed) % dur
          : Math.min(dur, entry.voice.offset + elapsed);
        updateCardProgress(card, pos);
      }
      if (active.size > 0) rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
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

  function stopOne(id, { resetPos = true } = {}) {
    const entry = active.get(id);
    if (!entry) return;
    active.delete(id);
    try { entry.voice.source.stop(); } catch {}
    entry.button.setAttribute('aria-pressed', 'false');
    entry.button.textContent = playLabel(entry.item);
    const card = cards.get(id);
    if (card && resetPos) updateCardProgress(card, 0);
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

  async function startItem(item, button, { gain = 0.72, offset = 0 } = {}) {
    const epoch = engine.epoch;
    await ready();
    if (epoch !== engine.epoch) return null;
    if (active.has(item.id)) stopOne(item.id, { resetPos: false });
    const bus = item.loop ? 'ambience' : 'effects';
    const voice = await engine.play(item.file, bus, { loop: item.loop, epoch, gain, offset });
    if (!voice) return null;
    active.set(item.id, { voice, button, item, gain });
    const card = cards.get(item.id);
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
        button.textContent = playLabel(item);
        const endedCard = cards.get(item.id);
        if (endedCard && !endedCard.dragging) updateCardProgress(endedCard, 0);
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
        button.textContent = playLabel(item);
        actions.append(button);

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
        timeOut.textContent = `0:00 / ${formatTime(duration)}`;
        scrubber.append(seek, timeOut);

        const cardState = { item, button, seek, timeOut, duration, pos: 0, dragging: false };
        cards.set(item.id, cardState);

        button.onclick = async () => {
          try {
            if (active.has(item.id)) {
              stopOne(item.id, { resetPos: true });
              return;
            }
            const startAt = cardState.pos >= cardState.duration - 0.1 ? 0 : cardState.pos;
            await startItem(item, button, { gain: item.loop ? 0.58 : 0.78, offset: startAt });
          } catch (err) {
            onFail?.(err);
          }
        };

        seek.addEventListener('pointerdown', () => { cardState.dragging = true; });
        const endDrag = () => { cardState.dragging = false; };
        seek.addEventListener('pointerup', endDrag);
        seek.addEventListener('pointercancel', endDrag);

        seek.oninput = () => {
          cardState.dragging = true;
          const target = Number(seek.value);
          cardState.pos = target;
          timeOut.textContent = `${formatTime(target)} / ${formatTime(cardState.duration)}`;
        };

        seek.onchange = async () => {
          cardState.dragging = false;
          const target = Number(seek.value);
          cardState.pos = target;
          const gain = active.get(item.id)?.gain ?? (item.loop ? 0.58 : 0.78);
          try {
            await startItem(item, button, { gain, offset: target });
          } catch (err) {
            onFail?.(err);
          }
        };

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

        cardEl.append(eyebrow, title, desc, actions, scrubber, stats, refs);
        root.append(cardEl);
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
