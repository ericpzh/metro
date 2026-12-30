import { SoundEngine } from './sound-preview/audio.js';
import { DEFAULT_MIX } from './sound-preview/spatial.js';
import { IS_EN, msg } from './studio-i18n.js';

export const STUDIO_AUDIO_STORAGE_KEY = 'metro-studio-audio-v1';
export const STATION_TUNING_STORAGE_KEY = 'metro-station-sound-tuning-v3';

const BUILTIN_EXTRA_CUES = Object.freeze({
  footstep: {
    id: 'footstep',
    file: 'footstep_concrete_000.ogg',
    bus: 'effects',
    title_zh: '脚步声',
    title_en: 'Footstep',
    default_tuning: { gain: 0.16, pitchSt: -2, hpHz: 90, lpHz: 4200, softDb: -8 },
  },
  'ui-tap': {
    id: 'ui-tap',
    file: 'soft-select.wav',
    bus: 'effects',
    title_zh: '按键轻触',
    title_en: 'Button tap',
    default_tuning: { gain: 0.28, pitchSt: 0, hpHz: 80, lpHz: 9000, softDb: -4 },
  },
});

export function sanitizeAudioPrefs(raw) {
  const muted = typeof raw?.muted === 'boolean' ? raw.muted : false;
  const volume = Number.isFinite(raw?.volume) ? Math.max(0, Math.min(1, raw.volume)) : 0.72;
  const ambience = typeof raw?.ambience === 'boolean' ? raw.ambience : false;
  return { muted, volume, ambience };
}

function loadPrefs() {
  try {
    return sanitizeAudioPrefs(JSON.parse(localStorage.getItem(STUDIO_AUDIO_STORAGE_KEY) || '{}'));
  } catch {
    return sanitizeAudioPrefs(null);
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem(STUDIO_AUDIO_STORAGE_KEY, JSON.stringify(prefs));
  } catch {}
}

function loadSavedStationTunings() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STATION_TUNING_STORAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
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

function buildMixForPrefs(prefs) {
  const enabled = !prefs.muted && prefs.volume > 0.001;
  return {
    master: { enabled, volume: prefs.volume },
    effects: { enabled: true, volume: 0.92 },
    ambience: { enabled: true, volume: 0.85 },
    crowd: { enabled: true, volume: DEFAULT_MIX.crowd.volume },
    train: { enabled: true, volume: 0.92 },
    traffic: { enabled: true, volume: DEFAULT_MIX.traffic.volume },
  };
}

/**
 * Shared Studio Audio Controller + Floating Volume/Mute Dock for People & Trains.
 * Automatically consumes the user's live per-clip tuning from `sounds.html`
 * (`localStorage['metro-station-sound-tuning-v3']`) layered over
 * `./sounds/station/manifest.json`.
 */
export function createStudioAudio({ engine = new SoundEngine(), mount = true } = {}) {
  let prefs = loadPrefs();
  let savedTunings = loadSavedStationTunings();
  let manifestMap = new Map();
  let manifestPromise = null;
  let unlocked = false;
  let ambienceVoice = null;
  let ambienceStarting = false;
  let runBedActive = false;
  let runBedScale = 0.85;
  const activeEffectVoices = new Set();
  let effectEpoch = 0;
  let lastCueTimer = 0;
  let dockEl = null;
  let muteBtn = null;
  let volInput = null;
  let volOut = null;
  let ambBtn = null;
  let cueBadge = null;

  function ensureManifest() {
    if (manifestMap.size > 0) return Promise.resolve(manifestMap);
    if (!manifestPromise) {
      manifestPromise = fetch(new URL('./sounds/station/manifest.json', document.baseURI))
        .then(r => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then(list => {
          const next = new Map();
          for (const item of list) next.set(item.id, item);
          manifestMap = next;
          return manifestMap;
        })
        .catch(() => manifestMap);
    }
    return manifestPromise;
  }

  function resolveEntry(id) {
    if (manifestMap.has(id)) return manifestMap.get(id);
    if (BUILTIN_EXTRA_CUES[id]) return BUILTIN_EXTRA_CUES[id];
    return null;
  }

  function resolveTuning(entry, gainScale = 1) {
    const saved = savedTunings[entry.id];
    const base = clampTuning(saved, entry.default_tuning);
    return { ...base, gain: Math.max(0, Math.min(2.2, base.gain * gainScale)) };
  }

  function cueLabel(entry) {
    if (!entry) return '';
    return IS_EN ? (entry.title_en || entry.title_zh || entry.id) : (entry.title_zh || entry.title_en || entry.id);
  }

  function flashCue(text) {
    if (!cueBadge) return;
    clearTimeout(lastCueTimer);
    cueBadge.textContent = text ? `♪ ${text}` : '';
    cueBadge.classList.toggle('is-active', Boolean(text));
    if (text) {
      lastCueTimer = setTimeout(() => {
        if (cueBadge) {
          cueBadge.classList.remove('is-active');
          updateIdleReadout();
        }
      }, 2400);
    }
  }

  function updateIdleReadout() {
    if (!cueBadge || cueBadge.classList.contains('is-active')) return;
    if (prefs.muted || prefs.volume <= 0.001) {
      cueBadge.textContent = msg('studio_audio_state_muted');
    } else if (!unlocked) {
      cueBadge.textContent = msg('studio_audio_state_tap');
    } else if (prefs.ambience) {
      cueBadge.textContent = msg('studio_audio_state_ambience');
    } else {
      cueBadge.textContent = msg('studio_audio_state_ready');
    }
  }

  function syncDockUi() {
    if (!dockEl) return;
    const effectivelyMuted = prefs.muted || prefs.volume <= 0.001;
    if (muteBtn) {
      muteBtn.setAttribute('aria-pressed', String(effectivelyMuted));
      muteBtn.textContent = effectivelyMuted ? '🔇' : (prefs.volume < 0.45 ? '🔉' : '🔊');
      muteBtn.title = msg(effectivelyMuted ? 'studio_audio_unmute_title' : 'studio_audio_mute_title');
      muteBtn.setAttribute('aria-label', muteBtn.title);
    }
    if (volInput) volInput.value = String(Math.round(prefs.volume * 100));
    if (volOut) volOut.textContent = `${Math.round(prefs.volume * 100)}%`;
    if (ambBtn) {
      ambBtn.setAttribute('aria-pressed', String(Boolean(prefs.ambience)));
      ambBtn.title = msg('studio_audio_ambience_title');
    }
    dockEl.classList.toggle('is-muted', effectivelyMuted);
    dockEl.classList.toggle('is-locked', !unlocked && !effectivelyMuted);
    updateIdleReadout();
  }

  function currentAmbienceScale() {
    return runBedActive ? runBedScale : 0.85;
  }

  function stopAmbience({ fadeOut = 0 } = {}) {
    ambienceStarting = false;
    if (ambienceVoice) {
      const voice = ambienceVoice;
      ambienceVoice = null;
      if (fadeOut > 0 && engine.context && typeof voice.level?.gain?.cancelScheduledValues === 'function') {
        const now = engine.context.currentTime ?? 0;
        const cur = Math.max(0.0001, voice.level.gain.value);
        voice.level.gain.cancelScheduledValues(now);
        voice.level.gain.setValueAtTime(cur, now);
        voice.level.gain.linearRampToValueAtTime(0.0001, now + fadeOut);
        try { voice.source.stop(now + fadeOut + 0.02); } catch {}
      } else {
        try { voice.source.stop(); } catch {}
      }
    }
  }

  async function syncAmbience({ fadeIn = 0.25, fadeOut = 0.45, rampS = 0.18 } = {}) {
    const wantsAmbience = prefs.ambience || runBedActive;
    if (!wantsAmbience || prefs.muted || prefs.volume <= 0.001 || !unlocked || document.hidden) {
      stopAmbience({ fadeOut: document.hidden || prefs.muted ? 0 : fadeOut });
      return;
    }
    if (ambienceVoice) {
      const entry = resolveEntry('station-base-noise');
      if (entry) ambienceVoice.applyTuning?.(resolveTuning(entry, currentAmbienceScale()), false, rampS);
      return;
    }
    if (ambienceStarting) return;
    ambienceStarting = true;
    try {
      await ensureManifest();
      if (!ambienceStarting || !(prefs.ambience || runBedActive) || prefs.muted || document.hidden) return;
      const entry = resolveEntry('station-base-noise');
      if (!entry) return;
      const tuning = resolveTuning(entry, currentAmbienceScale());
      const voice = await engine.play(entry.file, entry.bus || 'ambience', {
        loop: true,
        gain: tuning.gain,
        tuning,
        fadeIn,
      });
      if (!ambienceStarting || !(prefs.ambience || runBedActive) || prefs.muted || document.hidden) {
        try { voice?.source.stop(); } catch {}
        return;
      }
      ambienceVoice = voice;
      if (voice) {
        const prevEnded = voice.source.onended;
        voice.source.onended = () => {
          prevEnded?.();
          if (ambienceVoice === voice) ambienceVoice = null;
        };
      }
    } catch {
      // ignore decode/autoplay failures
    } finally {
      ambienceStarting = false;
    }
  }

  function setRunBed(active, { scale = 0.85, fadeIn = 0.35, fadeOut = 0.55 } = {}) {
    runBedActive = Boolean(active);
    if (Number.isFinite(scale)) runBedScale = Math.max(0, Math.min(1.6, scale));
    if (runBedActive) {
      void syncAmbience({ fadeIn, rampS: 0.2 });
    } else {
      void syncAmbience({ fadeOut, rampS: 0.25 });
    }
  }

  function setRunBedScale(scale, rampS = 0.22) {
    if (!runBedActive || !Number.isFinite(scale)) return;
    runBedScale = Math.max(0, Math.min(1.6, scale));
    if (ambienceVoice) {
      const entry = resolveEntry('station-base-noise');
      if (entry) ambienceVoice.applyTuning?.(resolveTuning(entry, currentAmbienceScale()), false, rampS);
    }
  }

  async function unlock() {
    if (unlocked && engine.context?.state === 'running') return true;
    try {
      await engine.enable(buildMixForPrefs(prefs));
      unlocked = engine.context?.state === 'running';
      ensureManifest();
      syncDockUi();
      if (unlocked && prefs.ambience && !prefs.muted) {
        syncAmbience();
      }
      return unlocked;
    } catch {
      return false;
    }
  }

  function applyPrefs() {
    savePrefs(prefs);
    if (engine.context) engine.apply(buildMixForPrefs(prefs));
    if (prefs.muted || prefs.volume <= 0.001) {
      stopEffects();
      stopAmbience();
    } else if (unlocked) {
      syncAmbience();
    }
    syncDockUi();
  }

  function stopEffects() {
    effectEpoch++;
    for (const voice of [...activeEffectVoices]) {
      activeEffectVoices.delete(voice);
      try { voice.source.stop(); } catch {}
    }
  }

  async function trigger(id, {
    gainScale = 1,
    offset = 0,
    maxDuration = 0,
    loop = false,
    loopStart = 0,
    loopEnd = 0,
    fadeIn = 0,
    fadeOut = 0.22,
    rateScale = 1,
    silentBadge = false,
  } = {}) {
    if (prefs.muted || prefs.volume <= 0.001 || document.hidden) return null;
    if (!unlocked || engine.context?.state !== 'running') {
      // Do not throw on blocked autoplay; wait for first user gesture.
      return null;
    }
    const callEpoch = effectEpoch;
    await ensureManifest();
    if (callEpoch !== effectEpoch) return null;
    const entry = resolveEntry(id);
    if (!entry) return null;
    if (!silentBadge) flashCue(cueLabel(entry));
    const tuning = resolveTuning(entry, gainScale);
    try {
      const voice = await engine.play(entry.file, entry.bus || 'effects', {
        loop,
        loopStart,
        loopEnd,
        gain: tuning.gain,
        offset,
        tuning,
        maxDuration,
        fadeIn,
        fadeOut,
        rateScale,
      });
      if (!voice) return null;
      if (callEpoch !== effectEpoch) {
        try { voice.source.stop(); } catch {}
        return null;
      }
      activeEffectVoices.add(voice);
      const prevEnded = voice.source.onended;
      voice.source.onended = () => {
        prevEnded?.();
        activeEffectVoices.delete(voice);
      };
      return voice;
    } catch {
      return null;
    }
  }

  function setMuted(nextMuted) {
    prefs = { ...prefs, muted: Boolean(nextMuted) };
    if (!prefs.muted && prefs.volume <= 0.001) prefs.volume = 0.72;
    applyPrefs();
    if (!prefs.muted) unlock();
  }

  function setVolume(nextVol) {
    const v = Math.max(0, Math.min(1, Number(nextVol) || 0));
    prefs = { ...prefs, volume: v, muted: v <= 0.001 ? true : false };
    applyPrefs();
    if (!prefs.muted) unlock();
  }

  function setAmbience(nextAmb) {
    prefs = { ...prefs, ambience: Boolean(nextAmb) };
    if (prefs.ambience && prefs.muted) {
      prefs.muted = false;
      if (prefs.volume <= 0.001) prefs.volume = 0.72;
    }
    applyPrefs();
    unlock().then(() => syncAmbience());
  }

  function mountFloatingDock() {
    if (dockEl || typeof document === 'undefined') return dockEl;
    dockEl = document.createElement('div');
    dockEl.id = 'studio-audio-dock';
    dockEl.className = 'studio-audio-dock';
    dockEl.setAttribute('role', 'region');
    dockEl.setAttribute('aria-label', msg('studio_audio_dock_aria'));

    const row = document.createElement('div');
    row.className = 'studio-audio-row';

    muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.id = 'studio-audio-mute';
    muteBtn.className = 'studio-audio-mute';
    muteBtn.onclick = () => {
      if (!unlocked && !prefs.muted) {
        unlock();
        return;
      }
      setMuted(!prefs.muted);
    };

    volInput = document.createElement('input');
    volInput.type = 'range';
    volInput.id = 'studio-audio-volume';
    volInput.className = 'studio-audio-slider';
    volInput.min = '0';
    volInput.max = '100';
    volInput.step = '1';
    volInput.setAttribute('aria-label', msg('studio_audio_volume_aria'));
    volInput.oninput = () => setVolume(Number(volInput.value) / 100);

    volOut = document.createElement('output');
    volOut.id = 'studio-audio-pct';
    volOut.className = 'studio-audio-pct';

    ambBtn = document.createElement('button');
    ambBtn.type = 'button';
    ambBtn.id = 'studio-audio-ambience';
    ambBtn.className = 'studio-audio-amb';
    ambBtn.textContent = msg('studio_audio_ambience_btn');
    ambBtn.onclick = () => setAmbience(!prefs.ambience);

    row.append(muteBtn, volInput, volOut, ambBtn);

    cueBadge = document.createElement('div');
    cueBadge.id = 'studio-audio-cue';
    cueBadge.className = 'studio-audio-cue';
    cueBadge.setAttribute('aria-live', 'off');

    dockEl.append(row, cueBadge);
    document.body.append(dockEl);
    syncDockUi();
    return dockEl;
  }

  if (typeof window !== 'undefined') {
    ensureManifest();
    const onGesture = e => {
      if (e?.target?.closest?.('#studio-audio-mute')) return;
      if (!prefs.muted) unlock();
    };
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', e => {
      if (!prefs.muted) unlock();
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'm' || e.key === 'M') {
        setMuted(!prefs.muted);
      }
    });
    window.addEventListener('storage', e => {
      if (e.key === STATION_TUNING_STORAGE_KEY) {
        savedTunings = loadSavedStationTunings();
        if (ambienceVoice) {
          const entry = resolveEntry('station-base-noise');
          if (entry) ambienceVoice.applyTuning?.(resolveTuning(entry, currentAmbienceScale()));
        }
      } else if (e.key === STUDIO_AUDIO_STORAGE_KEY) {
        prefs = loadPrefs();
        if (engine.context) engine.apply(buildMixForPrefs(prefs));
        syncAmbience();
        syncDockUi();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        stopEffects();
        stopAmbience();
        engine.context?.suspend?.().catch(() => {});
      } else if (unlocked && !prefs.muted) {
        engine.context?.resume?.().then(() => syncAmbience()).catch(() => {});
      }
    });
  }

  if (mount && typeof document !== 'undefined') {
    mountFloatingDock();
  }

  return {
    engine,
    get prefs() { return { ...prefs }; },
    get unlocked() { return unlocked; },
    unlock,
    trigger,
    stopEffects,
    stopAmbience,
    setRunBed,
    setRunBedScale,
    setMuted,
    setVolume,
    setAmbience,
    mountFloatingDock,
    ensureManifest,
  };
}
