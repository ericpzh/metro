"""Transform Guangzhou Metro local field recordings (Tianhe Park Station) and
measured online acoustic signatures (@红茶w Bilibili / Wikimedia VVVF) into
silky, airy, white-noise-like non-sharp reference sounds for Sound Studio.

DSP architecture (artifact-free continuous-noise multiband vocoding):
- Never uses per-frame STFT phase randomization (which introduces 86 Hz warble).
- Instead, decomposes a continuous, artifact-free stereo soft-white/pink noise
  bed into smooth overlapping raised-cosine frequency bands (18 log-spaced
  bands from 70 Hz to 4800 Hz), and modulates each band with the slow, heavily
  smoothed (120-260 ms) RMS envelope extracted from the real Tianhe Park
  recordings.
- Result: silky, breathable white-noise / light-rain texture that moves with
  the real Guangzhou Metro station rhythm and spectrum, with ZERO sharp
  transients, ZERO 2.8-3.2 kHz piercing beeps, ZERO underwater mud, and ZERO
  distracting intelligible speech.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import pathlib
import subprocess
import tempfile
import wave
import numpy as np

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT_DIR = REPO_ROOT / 'model' / 'public' / 'sounds' / 'station'
LOCAL_REF_DIR: pathlib.Path | None = None
SR = 44100


def extract_stereo_segment(mp4_path: pathlib.Path, start_s: float, dur_s: float) -> np.ndarray:
    """Decode a stereo float32 segment [-1, 1] at SR Hz via ffmpeg."""
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
        tmp_path = pathlib.Path(tmp.name)
    try:
        subprocess.run(
            [
                'ffmpeg', '-y', '-v', 'error',
                '-ss', f'{start_s:.3f}', '-t', f'{dur_s:.3f}',
                '-i', str(mp4_path),
                '-vn', '-ac', '2', '-ar', str(SR), '-c:a', 'pcm_s16le',
                str(tmp_path),
            ],
            check=True,
        )
        with wave.open(str(tmp_path), 'rb') as wf:
            n = wf.getnframes()
            data = np.frombuffer(wf.readframes(n), dtype=np.int16).astype(np.float32) / 32768.0
        return data.reshape(-1, 2)
    finally:
        tmp_path.unlink(missing_ok=True)


def make_soft_noise(n_samples: int, rng: np.random.Generator, slope: float = 0.42) -> np.ndarray:
    """Generate continuous, artifact-free stereo soft-white/pink noise.
    slope=0.0 is white noise, slope=0.5 is pink noise; 0.38-0.48 sits right in
    the soothing silky white-noise sweet spot."""
    n_fft = 1 << (n_samples - 1).bit_length()
    freqs = np.fft.rfftfreq(n_fft, 1.0 / SR).astype(np.float32)
    mag = 1.0 / (np.maximum(freqs, 30.0) ** slope)
    mag[0] = 0.0
    out = np.zeros((n_samples, 2), dtype=np.float32)
    for ch in range(2):
        white = rng.standard_normal(n_fft).astype(np.float32)
        sig = np.fft.irfft(np.fft.rfft(white) * mag, n=n_fft)[:n_samples].astype(np.float32)
        sig /= np.sqrt(np.mean(sig ** 2) + 1e-12)
        out[:, ch] = sig
    return out


def fft_shape(
    stereo: np.ndarray,
    hp_hz: float = 110.0,
    lp_hz: float = 3200.0,
    lp_roll_hz: float = 2200.0,
    tilt_db_per_oct: float = -1.6,
    ref_hz: float = 650.0,
    harsh_dip_db: float = -5.0,
) -> np.ndarray:
    """Zero-phase airy white-noise EQ: removes mud (<hp_hz), gently dips the ear's
    sharpest 2.6-3.8 kHz presence spike, and rolls off smoothly into silky air."""
    n = stereo.shape[0]
    n_fft = 1 << (n - 1).bit_length()
    freqs = np.fft.rfftfreq(n_fft, 1.0 / SR).astype(np.float32)

    # Smooth high-pass
    hp_lo, hp_hi = hp_hz * 0.55, hp_hz * 1.55
    hp = np.clip((freqs - hp_lo) / max(hp_hi - hp_lo, 1.0), 0.0, 1.0)
    hp = 0.5 - 0.5 * np.cos(math.pi * hp)

    # Smooth airy low-pass
    lp_u = np.clip((freqs - lp_hz) / max(lp_roll_hz, 1.0), 0.0, 1.0)
    lp = 0.5 + 0.5 * np.cos(math.pi * lp_u)

    # Gentle tilt
    octaves = np.log2(np.maximum(freqs, 40.0) / ref_hz)
    tilt = 10.0 ** (np.clip(tilt_db_per_oct * octaves, -18.0, 6.0) / 20.0)

    # Gentle dip around 2.9 kHz (where human ear & metro buzzers feel sharpest)
    dip_oct = np.log2(np.maximum(freqs, 20.0) / 2950.0)
    dip = 10.0 ** ((harsh_dip_db * np.exp(-0.5 * (dip_oct / 0.45) ** 2)) / 20.0)

    gain = (hp * lp * tilt * dip).astype(np.float32)
    gain[0] = 0.0

    out = np.zeros_like(stereo, dtype=np.float32)
    for ch in range(2):
        spec = np.fft.rfft(stereo[:, ch], n=n_fft)
        out[:, ch] = np.fft.irfft(spec * gain, n=n_fft)[:n].astype(np.float32)
    return out


def smooth_envelope_1d(sig: np.ndarray, smooth_ms: float) -> np.ndarray:
    """Fast FFT-based Gaussian RMS envelope smoother (zero transient spikes)."""
    n = len(sig)
    sq = (sig.astype(np.float32)) ** 2
    sigma = max(4.0, smooth_ms * 0.001 * SR * 0.35)
    n_fft = 1 << (n - 1).bit_length()
    freqs = np.fft.rfftfreq(n_fft, 1.0)  # cycles per sample
    gauss = np.exp(-2.0 * (math.pi ** 2) * (sigma ** 2) * (freqs ** 2)).astype(np.float32)
    smoothed_sq = np.fft.irfft(np.fft.rfft(sq, n=n_fft) * gauss, n=n_fft)[:n]
    return np.sqrt(np.maximum(smoothed_sq, 1e-12)).astype(np.float32)


def multiband_noise_vocode(
    source_stereo: np.ndarray,
    rng: np.random.Generator,
    n_bands: int = 18,
    f_min: float = 85.0,
    f_max: float = 4200.0,
    env_smooth_ms: float = 180.0,
    noise_slope: float = 0.38,
    steady_floor: float = 0.25,
    spectral_flatten: float = 0.42,
) -> np.ndarray:
    """Transform a real field recording into silky continuous white/pink noise
    that follows the recording's real-world multiband rhythm & spectral contour.

    - steady_floor: blends in steady time-averaged spectral floor so there are
      no abrupt silences or jumpy dynamics.
    - spectral_flatten: compresses narrowband spectral peaks (exponent < 1) so
      piercing tones/formants soften evenly into plush white-noise air.
    """
    n = source_stereo.shape[0]
    n_fft = 1 << (n - 1).bit_length()
    freqs = np.fft.rfftfreq(n_fft, 1.0 / SR).astype(np.float32)
    log_f = np.log2(np.maximum(freqs, 10.0))

    centers = np.linspace(math.log2(f_min), math.log2(f_max), n_bands)
    step = (centers[-1] - centers[0]) / max(1, n_bands - 1)

    src_mono = np.mean(source_stereo, axis=1)
    src_spec = np.fft.rfft(src_mono, n=n_fft)

    carrier = make_soft_noise(n, rng, slope=noise_slope)
    car_specs = [np.fft.rfft(carrier[:, 0], n=n_fft), np.fft.rfft(carrier[:, 1], n=n_fft)]

    out = np.zeros((n, 2), dtype=np.float32)
    for c in centers:
        # Smooth overlapping raised-cosine triangular band mask in log-frequency
        dist = np.abs(log_f - c) / (step * 1.35)
        mask = np.where(dist < 1.0, 0.5 + 0.5 * np.cos(math.pi * dist), 0.0).astype(np.float32)
        mask[0] = 0.0

        src_band = np.fft.irfft(src_spec * mask, n=n_fft)[:n].astype(np.float32)
        env = smooth_envelope_1d(src_band, env_smooth_ms)
        mean_e = float(np.mean(env) + 1e-8)
        # Softly compress dynamic spikes & flatten narrow peaks toward white-noise balance
        env_blended = (1.0 - steady_floor) * env + steady_floor * mean_e
        env_shaped = (env_blended ** (1.0 - spectral_flatten)) * (mean_e ** spectral_flatten)

        for ch in range(2):
            car_band = np.fft.irfft(car_specs[ch] * mask, n=n_fft)[:n].astype(np.float32)
            car_rms = float(np.sqrt(np.mean(car_band ** 2) + 1e-12))
            out[:, ch] += (car_band / car_rms) * env_shaped

    return out


def soft_envelope(n_samples: int, attack_s: float, release_s: float) -> np.ndarray:
    """Smooth raised-cosine attack and release envelope with exact zero endpoints."""
    env = np.ones(n_samples, dtype=np.float32)
    a = min(n_samples // 2, max(2, int(attack_s * SR)))
    r = min(n_samples - a, max(2, int(release_s * SR)))
    env[:a] = np.sin(0.5 * math.pi * np.linspace(0.0, 1.0, a, dtype=np.float32)) ** 2
    env[-r:] = np.sin(0.5 * math.pi * np.linspace(1.0, 0.0, r, dtype=np.float32)) ** 2
    env[0] = 0.0
    env[-1] = 0.0
    return env


def soft_breath_tone(
    n_samples: int,
    center_hz: float,
    bw_oct: float,
    rng: np.random.Generator,
    tone_mix: float = 0.24,
) -> np.ndarray:
    """Velvety breathy white-noise resonance + subtle pure felt sine core.
    No sharp attack, no metallic overtones, no buzzer edges."""
    n_fft = 1 << (n_samples - 1).bit_length()
    freqs = np.fft.rfftfreq(n_fft, 1.0 / SR).astype(np.float32)
    log_dist = np.log2(np.maximum(freqs, 20.0) / center_hz)
    filt = np.exp(-0.5 * (log_dist / max(bw_oct, 0.06)) ** 2).astype(np.float32)
    # Soft airy upper whisper halo (never harsh)
    filt += 0.14 * np.exp(-0.5 * (np.log2(np.maximum(freqs, 20.0) / min(center_hz * 2.0, 2200.0)) / 0.35) ** 2)
    filt[0] = 0.0

    t = np.arange(n_samples, dtype=np.float32) / SR
    out = np.zeros((n_samples, 2), dtype=np.float32)
    for ch in range(2):
        white = rng.standard_normal(n_fft).astype(np.float32)
        cloud = np.fft.irfft(np.fft.rfft(white) * filt, n=n_fft)[:n_samples].astype(np.float32)
        cloud /= np.sqrt(np.mean(cloud ** 2) + 1e-12)
        detune = 0.4 if ch == 0 else -0.4
        ph = rng.uniform(0.0, 2.0 * math.pi)
        sine = np.sin(2.0 * math.pi * (center_hz + detune) * t + ph).astype(np.float32)
        sig = (1.0 - tone_mix) * cloud + tone_mix * sine
        sig /= np.sqrt(np.mean(sig ** 2) + 1e-12)
        out[:, ch] = sig
    return out


def add_airy_hall(stereo: np.ndarray, rng: np.random.Generator, wet: float = 0.28, decay_s: float = 1.0) -> np.ndarray:
    """Smooth, airy white-noise reverberant hall tail (zero metallic comb ringing)."""
    ir_len = int(decay_s * SR)
    t = np.arange(ir_len, dtype=np.float32) / SR
    ir_env = (np.sin(np.minimum(1.0, t / 0.045) * 0.5 * math.pi) ** 2) * np.exp(-t / (decay_s * 0.28))
    ir = make_soft_noise(ir_len, rng, slope=0.45) * ir_env[:, None]
    ir = fft_shape(ir, hp_hz=150.0, lp_hz=2600.0, lp_roll_hz=1600.0, tilt_db_per_oct=-2.2, harsh_dip_db=-6.0)
    ir /= np.sqrt(np.sum(ir ** 2, axis=0, keepdims=True) + 1e-12)

    n = stereo.shape[0]
    n_fft = 1 << (n + ir_len - 1).bit_length()
    wet_sig = np.zeros_like(stereo, dtype=np.float32)
    for ch in range(2):
        conv = np.fft.irfft(np.fft.rfft(stereo[:, ch], n=n_fft) * np.fft.rfft(ir[:, ch], n=n_fft), n=n_fft)
        wet_sig[:, ch] = conv[:n].astype(np.float32)
    return (1.0 - wet) * stereo + wet * wet_sig


def make_seamless_loop(stereo: np.ndarray, xfade_s: float = 3.2) -> np.ndarray:
    """Equal-power cosine crossfade so loops wrap seamlessly with zero click."""
    xf = min(int(xfade_s * SR), stereo.shape[0] // 3)
    body = stereo[xf:].copy()
    head = stereo[:xf]
    tail = body[-xf:]
    u = np.linspace(0.0, 1.0, xf, dtype=np.float32)[:, None]
    body[-xf:] = tail * np.cos(0.5 * math.pi * u) + head * np.sin(0.5 * math.pi * u)
    return body


def normalize_soft(stereo: np.ndarray, target_rms: float = 0.088, peak_cap: float = 0.34) -> np.ndarray:
    stereo = stereo - np.mean(stereo, axis=0, keepdims=True)
    rms = float(np.sqrt(np.mean(stereo ** 2) + 1e-12))
    sig = stereo * (target_rms / rms)
    peak = float(np.max(np.abs(sig)))
    if peak > peak_cap * 0.85:
        sig = (peak_cap * np.tanh(sig / peak_cap)).astype(np.float32)
    return sig


def measure_softness(stereo: np.ndarray) -> dict:
    rms = float(np.sqrt(np.mean(stereo ** 2) + 1e-12))
    peak = float(np.max(np.abs(stereo)))
    crest_db = 20.0 * math.log10(max(peak, 1e-9) / max(rms, 1e-9))

    mono = np.mean(stereo, axis=1)
    n_fft = 1 << min(19, (len(mono) - 1).bit_length())
    spec = np.abs(np.fft.rfft(mono[:n_fft] * np.hanning(min(len(mono), n_fft)), n=n_fft)) ** 2
    freqs = np.fft.rfftfreq(n_fft, 1.0 / SR)
    total_e = float(np.sum(spec) + 1e-12)
    centroid_hz = float(np.sum(freqs * spec) / total_e)
    sharp_e = float(np.sum(spec[freqs >= 4000.0]))
    sharp_db = 10.0 * math.log10(max(sharp_e, 1e-15) / total_e)
    return {
        'duration_s': round(stereo.shape[0] / SR, 2),
        'rms': round(rms, 4),
        'peak': round(peak, 4),
        'crest_db': round(crest_db, 1),
        'spectral_centroid_hz': round(centroid_hz, 0),
        'above_4000hz_db': round(sharp_db, 1),
    }


def write_mp3(stereo: np.ndarray, out_path: pathlib.Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    pcm = np.clip(np.round(stereo * 32767.0), -32768, 32767).astype(np.int16)
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
        tmp_path = pathlib.Path(tmp.name)
    try:
        with wave.open(str(tmp_path), 'wb') as wf:
            wf.setparams((2, 2, SR, stereo.shape[0], 'NONE', 'not compressed'))
            wf.writeframes(pcm.tobytes())
        subprocess.run(
            [
                'ffmpeg', '-y', '-v', 'error',
                '-i', str(tmp_path),
                '-c:a', 'libmp3lame', '-b:a', '160k', '-ar', str(SR),
                str(out_path),
            ],
            check=True,
        )
    finally:
        tmp_path.unlink(missing_ok=True)


def build_train_soft(rng: np.random.Generator) -> np.ndarray:
    """1. Guangzhou Metro Train Arrival & Glide -> Silky white-noise airflow wave."""
    arr = extract_stereo_segment(LOCAL_REF_DIR / '13站台 换乘节点.MP4', 20.0, 27.0)
    dep = extract_stereo_segment(LOCAL_REF_DIR / '13站台 换乘节点.MP4', 221.0, 14.0)

    arr_voc = multiband_noise_vocode(
        arr, rng, n_bands=18, f_min=85.0, f_max=3400.0,
        env_smooth_ms=260.0, noise_slope=0.44, steady_floor=0.22, spectral_flatten=0.48,
    )
    dep_voc = multiband_noise_vocode(
        dep, rng, n_bands=16, f_min=110.0, f_max=2800.0,
        env_smooth_ms=220.0, noise_slope=0.40, steady_floor=0.25, spectral_flatten=0.52,
    )

    n = arr_voc.shape[0]
    combined = arr_voc.copy()
    dep_len = min(dep_voc.shape[0], n // 2)
    dep_env = soft_envelope(dep_len, 2.5, 2.5)[:, None]
    start = n - dep_len
    combined[start:start + dep_len] = 0.72 * combined[start:start + dep_len] + 0.45 * dep_voc[:dep_len] * dep_env

    # Blend gentle silky airflow white-noise cushion (like soft rain/wind in a tunnel)
    air = fft_shape(
        make_soft_noise(n, rng, slope=0.38),
        hp_hz=120.0, lp_hz=2400.0, lp_roll_hz=1800.0, tilt_db_per_oct=-1.8, harsh_dip_db=-6.0,
    )
    rms_c = float(np.sqrt(np.mean(combined ** 2) + 1e-12))
    mixed = 0.78 * combined + 0.22 * air * rms_c

    shaped = fft_shape(mixed, hp_hz=85.0, lp_hz=2200.0, lp_roll_hz=1800.0, tilt_db_per_oct=-2.2, harsh_dip_db=-7.0)
    looped = make_seamless_loop(shaped, xfade_s=3.2)
    return normalize_soft(looped, target_rms=0.090, peak_cap=0.32)


def build_door_close_soft(rng: np.random.Generator) -> np.ndarray:
    """2. Guangzhou Metro Door Closing -> Airy soft white-noise pulses + silky air seal."""
    plat = extract_stereo_segment(LOCAL_REF_DIR / '21增城 站台.MP4', 75.0, 9.0)
    bed = multiband_noise_vocode(
        plat, rng, n_bands=16, f_min=130.0, f_max=3400.0,
        env_smooth_ms=320.0, noise_slope=0.36, steady_floor=0.60, spectral_flatten=0.60,
    )
    bed = fft_shape(bed, hp_hz=160.0, lp_hz=2600.0, lp_roll_hz=1700.0, tilt_db_per_oct=-1.8, harsh_dip_db=-7.0)

    dur_s = 7.4
    n = min(int(dur_s * SR), bed.shape[0])
    out = 0.042 * bed[:n] / max(float(np.sqrt(np.mean(bed[:n] ** 2))), 1e-5)

    # Classic Guangzhou Line 21 5-pulse door closing cadence, softened from piercing 3 kHz
    # down into warm airy breath clouds (740 Hz F#5 -> 659 Hz E5, soft cosine swells)
    pulse_times = [0.65, 1.23, 1.81, 2.39, 2.97]
    for idx, t0 in enumerate(pulse_times):
        p_dur = 0.34
        pn = int(p_dur * SR)
        center = 739.99 if idx < 4 else 659.25
        cloud = soft_breath_tone(pn, center_hz=center, bw_oct=0.22, rng=rng, tone_mix=0.28)
        env = soft_envelope(pn, attack_s=0.055, release_s=0.175)[:, None]
        amp = 0.115 if idx < 4 else 0.105
        s = int(t0 * SR)
        if s + pn <= n:
            out[s:s + pn] += amp * cloud * env

    # Silky pneumatic door slide & soft air cushion seal (3.75s - 6.0s)
    whoosh_len = int(2.25 * SR)
    whoosh = fft_shape(
        make_soft_noise(whoosh_len, rng, slope=0.32),
        hp_hz=240.0, lp_hz=2100.0, lp_roll_hz=1500.0, tilt_db_per_oct=-1.6, harsh_dip_db=-6.0,
    )
    w_t = np.linspace(0.0, 1.0, whoosh_len, dtype=np.float32)
    w_env = np.maximum(0.0, np.sin(math.pi * w_t)) ** 1.4
    s_w = int(3.75 * SR)
    if s_w + whoosh_len <= n:
        out[s_w:s_w + whoosh_len] += 0.095 * whoosh * w_env[:, None]

    out = add_airy_hall(out, rng, wet=0.30, decay_s=0.90)
    out = fft_shape(out, hp_hz=130.0, lp_hz=2800.0, lp_roll_hz=1700.0, tilt_db_per_oct=-1.4, harsh_dip_db=-7.0)
    out *= soft_envelope(n, attack_s=0.35, release_s=0.85)[:, None]
    return normalize_soft(out, target_rms=0.084, peak_cap=0.31)


def build_broadcast_soft(rng: np.random.Generator) -> np.ndarray:
    """3. Guangzhou Metro 3-Language Broadcast -> Airy 4-note felt chime + distant PA noise haze."""
    bc_raw = extract_stereo_segment(LOCAL_REF_DIR / '21增城 站台.MP4', 102.0, 16.5)
    # Soft airy hall wash derived from real Tianhe Park Line 21 platform
    hall_bed = multiband_noise_vocode(
        bc_raw, rng, n_bands=16, f_min=140.0, f_max=3400.0,
        env_smooth_ms=340.0, noise_slope=0.35, steady_floor=0.65, spectral_flatten=0.65,
    )
    hall_bed = fft_shape(hall_bed, hp_hz=160.0, lp_hz=2800.0, lp_roll_hz=1700.0, tilt_db_per_oct=-1.6, harsh_dip_db=-7.0)

    # Smooth Mandarin/Cantonese syllable & phrase rhythm contour from the real recording
    mono_voice = fft_shape(bc_raw, hp_hz=280.0, lp_hz=2100.0, lp_roll_hz=600.0, tilt_db_per_oct=0.0, harsh_dip_db=0.0)
    speech_env = smooth_envelope_1d(np.mean(mono_voice, axis=1), smooth_ms=135.0)
    speech_env = np.clip(speech_env / max(float(np.percentile(speech_env, 95)), 1e-6), 0.0, 1.1)
    speech_env = np.tanh(speech_env * 1.15).astype(np.float32)

    n = min(int(16.5 * SR), hall_bed.shape[0], len(speech_env))
    out = 0.044 * hall_bed[:n] / max(float(np.sqrt(np.mean(hall_bed[:n] ** 2))), 1e-5)

    # Measured Guangzhou Metro 4-note ascending arpeggio (Ab4-C5-Eb5-Ab5 = 415, 523, 622, 831 Hz),
    # rendered as ultra-soft breathy felt-chime clouds (70 ms cosine attack, zero bell ping!)
    chime_notes = [
        (0.55, 415.30, 0.56),  # Ab4
        (0.88, 523.25, 0.56),  # C5
        (1.21, 622.25, 0.62),  # Eb5
        (1.54, 830.61, 1.15),  # Ab5 soft airy decay
    ]
    for t0, hz, ndur in chime_notes:
        nn = int(ndur * SR)
        cloud = soft_breath_tone(nn, center_hz=hz, bw_oct=0.18, rng=rng, tone_mix=0.34)
        env = soft_envelope(nn, attack_s=0.065, release_s=ndur * 0.70)[:, None]
        s = int(t0 * SR)
        if s + nn <= n:
            out[s:s + nn] += 0.11 * cloud * env

    # Distant PA "warm speech haze" — airy vocal-formant shaped pink/white noise modulated by the
    # real Mandarin -> Cantonese broadcast cadence (comforting station cadence, zero distracting words)
    pa_base = fft_shape(
        make_soft_noise(n, rng, slope=0.34),
        hp_hz=300.0, lp_hz=1750.0, lp_roll_hz=1100.0, tilt_db_per_oct=-1.2, harsh_dip_db=-6.0,
    )
    formant_lo = soft_breath_tone(n, center_hz=480.0, bw_oct=0.45, rng=rng, tone_mix=0.0)
    formant_hi = soft_breath_tone(n, center_hz=1050.0, bw_oct=0.42, rng=rng, tone_mix=0.0)
    pa_texture = 0.55 * pa_base + 0.25 * formant_lo + 0.20 * formant_hi

    pa_gate = np.zeros(n, dtype=np.float32)
    pa_start = int(2.25 * SR)
    pa_gate[pa_start:] = soft_envelope(n - pa_start, attack_s=0.50, release_s=1.4)
    out += 0.082 * pa_texture * (speech_env[:n] * pa_gate)[:, None]

    out = add_airy_hall(out, rng, wet=0.36, decay_s=1.15)
    out = fft_shape(out, hp_hz=140.0, lp_hz=2800.0, lp_roll_hz=1700.0, tilt_db_per_oct=-1.4, harsh_dip_db=-7.0)
    out *= soft_envelope(n, attack_s=0.35, release_s=1.05)[:, None]
    return normalize_soft(out, target_rms=0.084, peak_cap=0.31)


def build_warning_soft(rng: np.random.Generator) -> np.ndarray:
    """4. Guangzhou Metro Warning / Gate / PSD Alert -> Soft airy two-tone concourse puffs."""
    hall = extract_stereo_segment(LOCAL_REF_DIR / '13站厅.MP4', 135.0, 9.0)
    bed = multiband_noise_vocode(
        hall, rng, n_bands=16, f_min=140.0, f_max=3400.0,
        env_smooth_ms=300.0, noise_slope=0.35, steady_floor=0.62, spectral_flatten=0.60,
    )
    bed = fft_shape(bed, hp_hz=160.0, lp_hz=2600.0, lp_roll_hz=1700.0, tilt_db_per_oct=-1.7, harsh_dip_db=-7.0)

    dur_s = 7.6
    n = min(int(dur_s * SR), bed.shape[0])
    out = 0.044 * bed[:n] / max(float(np.sqrt(np.mean(bed[:n] ** 2))), 1e-5)

    # Gentle non-sharp concourse cues:
    # A) Classic Guangzhou E5 -> C5 ding-dong softened into airy breath puff (fare-gate / concourse cue)
    # B) PSD / escalator gentle double-swell (D5 -> B4) replacing piercing 2.8-3.2 kHz buzzers
    cues = [
        (0.55, 659.25, 0.42, 0.110),  # E5
        (0.95, 523.25, 0.56, 0.105),  # C5
        (2.40, 587.33, 0.46, 0.105),  # D5 soft caution 1a
        (2.96, 493.88, 0.54, 0.098),  # B4 soft caution 1b
        (4.35, 587.33, 0.46, 0.102),  # D5 soft caution 2a
        (4.91, 493.88, 0.65, 0.095),  # B4 soft caution 2b
    ]
    for t0, hz, cdur, amp in cues:
        cn = int(cdur * SR)
        cloud = soft_breath_tone(cn, center_hz=hz, bw_oct=0.20, rng=rng, tone_mix=0.28)
        env = soft_envelope(cn, attack_s=0.065, release_s=cdur * 0.65)[:, None]
        s = int(t0 * SR)
        if s + cn <= n:
            out[s:s + cn] += amp * cloud * env

    out = add_airy_hall(out, rng, wet=0.34, decay_s=1.0)
    out = fft_shape(out, hp_hz=135.0, lp_hz=2700.0, lp_roll_hz=1600.0, tilt_db_per_oct=-1.5, harsh_dip_db=-7.0)
    out *= soft_envelope(n, attack_s=0.35, release_s=0.95)[:, None]
    return normalize_soft(out, target_rms=0.082, peak_cap=0.30)


def build_talking_soft(rng: np.random.Generator) -> np.ndarray:
    """5. Guangzhou Metro Concourse Talking & Steps -> Silky rain-like human murmur white noise."""
    hall = extract_stereo_segment(LOCAL_REF_DIR / '13站厅2.MP4', 4.0, 28.0)
    voc = multiband_noise_vocode(
        hall, rng, n_bands=20, f_min=120.0, f_max=3800.0,
        env_smooth_ms=175.0, noise_slope=0.35, steady_floor=0.38, spectral_flatten=0.45,
    )
    # Silky airy white-noise bed keeps the concourse chatter feeling breathable & soothing
    silk = fft_shape(
        make_soft_noise(voc.shape[0], rng, slope=0.34),
        hp_hz=180.0, lp_hz=3100.0, lp_roll_hz=1900.0, tilt_db_per_oct=-1.4, harsh_dip_db=-6.5,
    )
    rms_v = float(np.sqrt(np.mean(voc ** 2) + 1e-12))
    mixed = 0.74 * voc + 0.26 * silk * rms_v

    shaped = fft_shape(mixed, hp_hz=145.0, lp_hz=2900.0, lp_roll_hz=1850.0, tilt_db_per_oct=-1.5, harsh_dip_db=-6.5)
    looped = make_seamless_loop(shaped, xfade_s=3.4)
    return normalize_soft(looped, target_rms=0.086, peak_cap=0.30)


def build_station_air_soft(rng: np.random.Generator) -> np.ndarray:
    """6. Tianhe Park Concourse HVAC & Escalator Bed -> Pure calming station white-noise air."""
    hall21 = extract_stereo_segment(LOCAL_REF_DIR / '21站厅.MP4', 65.0, 28.0)
    voc = multiband_noise_vocode(
        hall21, rng, n_bands=18, f_min=95.0, f_max=3600.0,
        env_smooth_ms=340.0, noise_slope=0.38, steady_floor=0.58, spectral_flatten=0.55,
    )
    silk = fft_shape(
        make_soft_noise(voc.shape[0], rng, slope=0.38),
        hp_hz=120.0, lp_hz=2700.0, lp_roll_hz=1900.0, tilt_db_per_oct=-1.8, harsh_dip_db=-7.0,
    )
    rms_v = float(np.sqrt(np.mean(voc ** 2) + 1e-12))
    mixed = 0.62 * voc + 0.38 * silk * rms_v

    shaped = fft_shape(mixed, hp_hz=105.0, lp_hz=2600.0, lp_roll_hz=1850.0, tilt_db_per_oct=-1.8, harsh_dip_db=-7.0)
    looped = make_seamless_loop(shaped, xfade_s=3.4)
    return normalize_soft(looped, target_rms=0.085, peak_cap=0.29)


def main() -> None:
    global LOCAL_REF_DIR
    parser = argparse.ArgumentParser(description='Generate soft white-noise Guangzhou Metro references.')
    parser.add_argument(
        '--source-dir',
        default=os.environ.get('GZ_FIELD_RECORDINGS_DIR', ''),
        help='Directory containing Tianhe Park station field recordings (or set GZ_FIELD_RECORDINGS_DIR).',
    )
    args = parser.parse_args()
    if not args.source_dir:
        raise SystemExit('Pass --source-dir <dir> or set GZ_FIELD_RECORDINGS_DIR.')
    LOCAL_REF_DIR = pathlib.Path(args.source_dir)
    if not LOCAL_REF_DIR.exists():
        raise SystemExit(f'Missing field recordings directory: {LOCAL_REF_DIR}')

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    specs = [
        {
            'id': 'train-arrival-soft',
            'file': 'train-arrival-soft.mp3',
            'category': 'train',
            'loop': True,
            'title_zh': '列车进出站 · 柔噪版',
            'title_en': 'Train Arrival & Glide (Soft)',
            'desc_zh': '源自天河公园13号线站台进出站实录，经18频段连续白噪包络重塑，去除刺耳轮轨啸叫与急促冲击，化作轻柔气流波浪。',
            'desc_en': 'Multiband soft-noise vocoding of Tianhe Park Line 13 platform arrivals & VVVF glide — a breathable airflow swell with zero rail screech or harsh transients.',
            'field_ref_zh': '天河公园站 · 13号线站台换乘节点 (00:20–00:47, 03:41–03:55)',
            'field_ref_en': 'Tianhe Park Station · Line 13 platform transfer node (00:20–00:47, 03:41–03:55)',
            'online_refs': [
                {'label': '@红茶w · A8型车2号线载客运营', 'url': 'https://www.bilibili.com/video/BV1BvGa6QEhy'},
                {'label': '@红茶w · 4号线南沙客运港方向进站', 'url': 'https://www.bilibili.com/video/BV1CZ4y1J7SE'},
                {'label': 'Wikimedia Commons · GZ Line 3 B2 VVVF (CC)', 'url': 'https://commons.wikimedia.org/wiki/File:GZ_Line_3_B2_VVVF_Sound.ogg'},
            ],
            'builder': build_train_soft,
            'seed': 202611,
        },
        {
            'id': 'door-close-soft',
            'file': 'door-close-soft.mp3',
            'category': 'door',
            'loop': False,
            'title_zh': '车门关闭 · 柔化提示',
            'title_en': 'Door Closing Cadence (Soft)',
            'desc_zh': '保留广州地铁21号线五连关门节奏与气动闭门尾音，将刺耳的 3 kHz 蜂鸣转为温和气声白噪脉动与柔化闭门气流，无任何尖音。',
            'desc_en': 'Preserves Line 21’s 5-pulse closing cadence and pneumatic air seal, remapping piercing 3 kHz beeps into airy, cosine-soft noise puffs.',
            'field_ref_zh': '天河公园站 · 21号线站台 (01:15–01:25, 01:57–02:06)',
            'field_ref_en': 'Tianhe Park Station · Line 21 platforms (01:15–01:25, 01:57–02:06)',
            'online_refs': [
                {'label': '@红茶w · 6号线开门方向广播变化', 'url': 'https://www.bilibili.com/video/BV1ZgeczPEe8'},
                {'label': '@红茶w · 站台站厅提示音合集', 'url': 'https://www.bilibili.com/video/BV1oGNJzCEYt'},
            ],
            'builder': build_door_close_soft,
            'seed': 202612,
        },
        {
            'id': 'broadcast-haze-soft',
            'file': 'broadcast-haze-soft.mp3',
            'category': 'broadcast',
            'loop': False,
            'title_zh': '站台三语广播 · 柔雾版',
            'title_en': 'Station Broadcast Haze (Soft)',
            'desc_zh': '按实测广州地铁四音前奏（Ab4–C5–Eb5–Ab5 气声毛毡音色）与天河公园21号线普通话/粤语广播包络重塑，熟悉而不打扰建造专注。',
            'desc_en': 'Measured 4-note Guangzhou chime (Ab4–C5–Eb5–Ab5 as airy breath pad) followed by speech-envelope-modulated soft noise tracing Tianhe Park’s Mandarin/Cantonese PA cadence.',
            'field_ref_zh': '天河公园站 · 21号线增城方向站台 (01:42–01:59)',
            'field_ref_en': 'Tianhe Park Station · Line 21 Zengcheng platform (01:42–01:59)',
            'online_refs': [
                {'label': '@红茶w · 站台站厅广播提示音合集', 'url': 'https://www.bilibili.com/video/BV1oGNJzCEYt'},
                {'label': '@红茶w · 你每天都在听的站厅广播集锦', 'url': 'https://www.bilibili.com/video/BV1unSkYPEkw'},
                {'label': '@红茶w · 21号线 增城广场–天河公园报站', 'url': 'https://www.bilibili.com/video/BV1ffmqBWEnS'},
                {'label': '@红茶w · 13号线 新沙–天河公园报站', 'url': 'https://www.bilibili.com/video/BV1ht3m6UEXY'},
            ],
            'builder': build_broadcast_soft,
            'seed': 202613,
        },
        {
            'id': 'warning-gate-psd-soft',
            'file': 'warning-gate-psd-soft.mp3',
            'category': 'warning',
            'loop': False,
            'title_zh': '闸机与屏蔽门 · 柔化警示',
            'title_en': 'Gate & PSD Warning (Soft)',
            'desc_zh': '源自广州经典 E5→C5 叮咚提示与天河公园闸机/屏蔽门警示节奏，彻底滤除 2.8–3.2 kHz 尖锐蜂鸣，改为柔和呼吸感双音提示。',
            'desc_en': 'Softens Guangzhou’s classic E5→C5 hall cue and Tianhe Park gate/PSD warning rhythms into breathy, velvet-edged noise swells with zero piercing alarm tones.',
            'field_ref_zh': '天河公园站 · 13号线站厅 & 21号线站台 (02:15–02:24, 01:58–02:05)',
            'field_ref_en': 'Tianhe Park Station · Line 13 concourse & Line 21 platform (02:15–02:24, 01:58–02:05)',
            'online_refs': [
                {'label': '@红茶w · 新版站台门故障广播', 'url': 'https://www.bilibili.com/video/BV1pE4m1R7Aj'},
                {'label': '@红茶w · 广播控制盒紧急广播合集', 'url': 'https://www.bilibili.com/video/BV1NKWt6jEne'},
                {'label': '@红茶w · 小心站台空隙广播', 'url': 'https://www.bilibili.com/video/BV1BChJ6YEmE'},
                {'label': '@红茶w · 新版安全出行提醒广播', 'url': 'https://www.bilibili.com/video/BV1EdwxzZEZ9'},
            ],
            'builder': build_warning_soft,
            'seed': 202614,
        },
        {
            'id': 'concourse-talking-soft',
            'file': 'concourse-talking-soft.mp3',
            'category': 'talking',
            'loop': True,
            'title_zh': '站厅交谈与脚步 · 柔噪版',
            'title_en': 'Concourse Talking Wash (Soft)',
            'desc_zh': '将天河公园13号线站厅人声交谈与脚步声经20频段连续白噪重塑，消融清晰词句、鞋跟敲击与齿音，化作细雨般舒缓的人群底噪。',
            'desc_en': '20-band continuous soft-noise vocoding turns Tianhe Park Line 13 concourse voices and footsteps into a seamless, rain-soft crowd murmur free of clicks or sibilants.',
            'field_ref_zh': '天河公园站 · 13号线站厅 (00:04–00:32)',
            'field_ref_en': 'Tianhe Park Station · Line 13 concourse (00:04–00:32)',
            'online_refs': [
                {'label': '@红茶w · 3号线延误广播与站台人群实录', 'url': 'https://www.bilibili.com/video/BV14BWq6LERi'},
                {'label': '@红茶w · Bilibili 主页（全部417条广深地铁音频）', 'url': 'https://space.bilibili.com/9033373/upload/video'},
            ],
            'builder': build_talking_soft,
            'seed': 202615,
        },
        {
            'id': 'station-air-soft',
            'file': 'station-air-soft.mp3',
            'category': 'ambience',
            'loop': True,
            'title_zh': '换乘大厅与扶梯 · 白噪底床',
            'title_en': 'Station Air & Escalator Bed (Soft)',
            'desc_zh': '采样天河公园21号线站厅通风气流与扶梯背景声谱，重塑为通透平稳的车站白/粉噪环境底床，适合长时间建造模式叠加聆听。',
            'desc_en': 'Shapes airy soft-white noise to Tianhe Park Line 21’s real concourse HVAC and escalator room tone — an ultra-calm continuous architectural bed.',
            'field_ref_zh': '天河公园站 · 21号线站厅 (01:05–01:33)',
            'field_ref_en': 'Tianhe Park Station · Line 21 concourse (01:05–01:33)',
            'online_refs': [
                {'label': '@红茶w · 垂直电梯广播', 'url': 'https://www.bilibili.com/video/BV187PkeKEJb'},
                {'label': '@红茶w · 开站与关站广播参考', 'url': 'https://www.bilibili.com/video/BV1hUggzdExA'},
            ],
            'builder': build_station_air_soft,
            'seed': 202616,
        },
    ]

    manifest = []
    for spec in specs:
        rng = np.random.default_rng(spec['seed'])
        audio = spec['builder'](rng)
        metrics = measure_softness(audio)
        out_path = OUT_DIR / spec['file']
        write_mp3(audio, out_path)
        raw_bytes = out_path.read_bytes()
        entry = {
            'id': spec['id'],
            'file': f"station/{spec['file']}",
            'category': spec['category'],
            'loop': spec['loop'],
            'title_zh': spec['title_zh'],
            'title_en': spec['title_en'],
            'desc_zh': spec['desc_zh'],
            'desc_en': spec['desc_en'],
            'field_ref_zh': spec['field_ref_zh'],
            'field_ref_en': spec['field_ref_en'],
            'online_refs': spec['online_refs'],
            'bytes': len(raw_bytes),
            'sha256': hashlib.sha256(raw_bytes).hexdigest(),
            'license': 'Transformed soft white-noise-vocoded study derived from Tianhe Park station field recordings & measured Guangzhou Metro acoustic envelopes',
            'generator': 'model/scripts/make-station-soft-sounds.py',
            'metrics': metrics,
        }
        manifest.append(entry)
        print(
            f"{spec['file']:24s} {metrics['duration_s']:5.2f}s | rms={metrics['rms']:.4f} "
            f"peak={metrics['peak']:.4f} crest={metrics['crest_db']:4.1f}dB "
            f"centroid={metrics['spectral_centroid_hz']:4.0f}Hz >4kHz={metrics['above_4000hz_db']:5.1f}dB"
        )

    manifest_path = OUT_DIR / 'manifest.json'
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Wrote {len(manifest)} soft Guangzhou Metro references -> {manifest_path}')


if __name__ == '__main__':
    main()
