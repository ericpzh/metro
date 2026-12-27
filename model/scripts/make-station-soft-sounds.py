"""Transform real Guangzhou Metro field recordings (Tianhe Park Station) and
measured chime/cadence references into distinct, recognizable, yet soft and
non-sharp in-game station & train soundscapes.

Key principle: KEEP the real acoustic identity of every sound (real train
arrival/VVVF, real concourse voices & footsteps, real distant Mandarin/Cantonese
PA broadcast, real escalator/HVAC hall bed, recognizable door-closing & gate
chimes) — NEVER replace recordings with generic static noise. Softness comes
from removing sharp transients, rolling off piercing >2.5-3.5 kHz harshness,
remapping 3 kHz piezo buzzers to warm low-mid felt tones, gentle dynamic
compression, and warm station-hall spatial diffusion.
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


def extract_filtered_segment(
    mp4_path: pathlib.Path,
    start_s: float,
    dur_s: float,
    af: str,
) -> np.ndarray:
    """Extract and softly shape a real stereo segment via ffmpeg audio filters."""
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
        tmp_path = pathlib.Path(tmp.name)
    try:
        subprocess.run(
            [
                'ffmpeg', '-y', '-v', 'error',
                '-ss', f'{start_s:.3f}', '-t', f'{dur_s:.3f}',
                '-i', str(mp4_path),
                '-vn', '-af', af,
                '-ac', '2', '-ar', str(SR), '-c:a', 'pcm_s16le',
                str(tmp_path),
            ],
            check=True,
        )
        with wave.open(str(tmp_path), 'rb') as wf:
            data = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
        return data.reshape(-1, 2)
    finally:
        tmp_path.unlink(missing_ok=True)


def soft_envelope(n_samples: int, attack_s: float, release_s: float) -> np.ndarray:
    env = np.ones(n_samples, dtype=np.float32)
    a = min(n_samples // 2, max(2, int(attack_s * SR)))
    r = min(n_samples - a, max(2, int(release_s * SR)))
    env[:a] = np.sin(0.5 * math.pi * np.linspace(0.0, 1.0, a, dtype=np.float32)) ** 2
    env[-r:] = np.sin(0.5 * math.pi * np.linspace(1.0, 0.0, r, dtype=np.float32)) ** 2
    env[0] = 0.0
    env[-1] = 0.0
    return env


def make_seamless_loop(stereo: np.ndarray, xfade_s: float = 2.8) -> np.ndarray:
    xf = min(int(xfade_s * SR), stereo.shape[0] // 3)
    body = stereo[xf:].copy()
    head = stereo[:xf]
    tail = body[-xf:]
    u = np.linspace(0.0, 1.0, xf, dtype=np.float32)[:, None]
    body[-xf:] = tail * np.cos(0.5 * math.pi * u) + head * np.sin(0.5 * math.pi * u)
    return body


def warm_hall_reverb(
    stereo: np.ndarray,
    rng: np.random.Generator,
    wet: float = 0.25,
    decay_s: float = 1.1,
    lp_hz: float = 1900.0,
) -> np.ndarray:
    """Warm, low-passed station-concourse diffusion tail (softens edges & adds distance)."""
    ir_len = int(decay_s * SR)
    t = np.arange(ir_len, dtype=np.float32) / SR
    env = (np.sin(np.minimum(1.0, t / 0.032) * 0.5 * math.pi) ** 2) * np.exp(-t / (decay_s * 0.26))
    n_fft_ir = 1 << (ir_len - 1).bit_length()
    freqs = np.fft.rfftfreq(n_fft_ir, 1.0 / SR).astype(np.float32)
    lp = 1.0 / np.sqrt(1.0 + (freqs / lp_hz) ** 4)
    hp = 1.0 / np.sqrt(1.0 + (120.0 / np.maximum(freqs, 1.0)) ** 4)
    ir = np.zeros((ir_len, 2), dtype=np.float32)
    for ch in range(2):
        raw = rng.standard_normal(n_fft_ir).astype(np.float32)
        filt = np.fft.irfft(np.fft.rfft(raw) * lp * hp, n=n_fft_ir)[:ir_len].astype(np.float32)
        ir[:, ch] = filt * env
    ir /= np.sqrt(np.sum(ir ** 2, axis=0, keepdims=True) + 1e-12)

    n = stereo.shape[0]
    n_fft = 1 << (n + ir_len - 1).bit_length()
    wet_sig = np.zeros_like(stereo, dtype=np.float32)
    for ch in range(2):
        conv = np.fft.irfft(np.fft.rfft(stereo[:, ch], n=n_fft) * np.fft.rfft(ir[:, ch], n=n_fft), n=n_fft)
        wet_sig[:, ch] = conv[:n].astype(np.float32)
    return (1.0 - wet) * stereo + wet * wet_sig


def soft_felt_note(
    freq_hz: float,
    dur_s: float,
    attack_s: float = 0.022,
    decay_tau: float = 0.35,
    warmth: float = 0.14,
) -> np.ndarray:
    """Warm felt-mallet / mellow Rhodes-like metro chime tone: crystal-clear pitch,
    rounded cosine onset, zero metallic ping or harsh upper harmonics."""
    n = int(dur_s * SR)
    t = np.arange(n, dtype=np.float32) / SR
    att = np.sin(np.minimum(1.0, t / max(attack_s, 1e-3)) * 0.5 * math.pi) ** 2
    rel = np.sin(np.minimum(1.0, (dur_s - t) / min(0.18, dur_s * 0.4)) * 0.5 * math.pi) ** 2
    # Fundamental decays warmly; 2nd harmonic fades faster for plush felt character
    env1 = att * rel * np.exp(-t / decay_tau)
    env2 = att * rel * np.exp(-t / (decay_tau * 0.38))
    out = np.zeros((n, 2), dtype=np.float32)
    for ch, detune in enumerate((-0.25, 0.25)):
        f = freq_hz + detune
        s1 = np.sin(2.0 * math.pi * f * t)
        s2 = np.sin(2.0 * math.pi * (2.0 * f) * t)
        out[:, ch] = (s1 * env1 + warmth * s2 * env2).astype(np.float32)
    out[0] = 0.0
    out[-1] = 0.0
    return out


def soft_limit_normalize(stereo: np.ndarray, target_rms: float = 0.095, peak_cap: float = 0.35) -> np.ndarray:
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
    """1. REAL Line 13 train arriving into platform + REAL VVVF traction glide departing.
    Softly low-passed & dynamically smoothed so bogies, tunnel rush, and VVVF motor
    harmony stay unmistakable with zero screech or jarring slam."""
    af_arr = (
        'highpass=f=50:p=2,'
        'lowpass=f=1500:p=2,'
        'equalizer=f=2800:t=q:w=1.2:g=-14,'
        'acompressor=threshold=-22dB:ratio=3.5:attack=40:release=300'
    )
    af_dep = (
        'highpass=f=55:p=2,'
        'lowpass=f=1650:p=2,'
        'equalizer=f=3000:t=q:w=1.2:g=-16,'
        'acompressor=threshold=-24dB:ratio=3.0:attack=40:release=300'
    )
    # 13站台 换乘节点.MP4: 23-41s = real train arriving & braking; 222-236s = real VVVF departure glide
    arr = extract_filtered_segment(LOCAL_REF_DIR / '13站台 换乘节点.MP4', 23.0, 17.0, af_arr)
    dep = extract_filtered_segment(LOCAL_REF_DIR / '13站台 换乘节点.MP4', 222.0, 14.0, af_dep)

    # Match levels gently, crossfade arrival -> VVVF departure smoothly
    arr /= max(float(np.sqrt(np.mean(arr ** 2))), 1e-5)
    dep /= max(float(np.sqrt(np.mean(dep ** 2))), 1e-5)
    xf = int(3.0 * SR)
    u = np.linspace(0.0, 1.0, xf, dtype=np.float32)[:, None]
    joined = np.vstack([
        arr[:-xf],
        arr[-xf:] * np.cos(0.5 * math.pi * u) + dep[:xf] * np.sin(0.5 * math.pi * u),
        dep[xf:],
    ])
    diffused = warm_hall_reverb(joined, rng, wet=0.18, decay_s=0.95, lp_hz=1500.0)
    looped = make_seamless_loop(diffused, xfade_s=3.0)
    return soft_limit_normalize(looped, target_rms=0.095, peak_cap=0.34)


def build_door_close_soft(rng: np.random.Generator) -> np.ndarray:
    """2. REAL Tianhe Park Line 21 platform bed & pneumatic door slide + softened
    Guangzhou Metro 5-pulse door closing tone (remapped from piercing 3 kHz down
    to warm muted 784 Hz / 659 Hz felt pulses — clearly a metro door closing,
    zero shrillness)."""
    # Real platform background & pneumatic door close (with piercing 2.6-3.6 kHz buzzer notched out)
    af_door = (
        'highpass=f=90:p=2,'
        'lowpass=f=1350:p=2,'
        'equalizer=f=2950:t=q:w=0.9:g=-28,'
        'equalizer=f=3200:t=q:w=0.9:g=-28,'
        'acompressor=threshold=-24dB:ratio=3:attack=25:release=250'
    )
    # 21终点 站台.MP4 @ 121.5-128.5s captures real platform ambience + pneumatic door seal + train stir
    real_bed = extract_filtered_segment(LOCAL_REF_DIR / '21终点 站台.MP4', 121.5, 6.8, af_door)
    real_bed /= max(float(np.sqrt(np.mean(real_bed ** 2))), 1e-5)
    n = real_bed.shape[0]
    out = 0.036 * real_bed

    # Iconic Guangzhou Metro 5-pulse door-closing rhythm (0.48 s spacing),
    # voiced as warm, rounded, unmistakable soft felt pulses (G5=784 Hz, last resolves E5=659 Hz)
    for idx in range(5):
        t0 = 0.45 + idx * 0.48
        hz = 783.99 if idx < 4 else 659.25
        note = soft_felt_note(hz, dur_s=0.30, attack_s=0.020, decay_tau=0.14, warmth=0.08)
        s = int(t0 * SR)
        if s + len(note) <= n:
            out[s:s + len(note)] += (0.145 if idx < 4 else 0.130) * note

    # Subtle cushioned pneumatic air-slide swell right after the 5th pulse (3.0-4.8s)
    slide_len = int(1.9 * SR)
    slide_t = np.linspace(0.0, 1.0, slide_len, dtype=np.float32)
    slide_env = np.maximum(0.0, np.sin(math.pi * slide_t)) ** 1.5
    s_sl = int(2.95 * SR)
    if s_sl + slide_len <= n:
        # Boost the real pneumatic door/platform air naturally in that window
        out[s_sl:s_sl + slide_len] += 0.042 * real_bed[s_sl:s_sl + slide_len] * slide_env[:, None]

    out = warm_hall_reverb(out, rng, wet=0.28, decay_s=0.95, lp_hz=1800.0)
    out *= soft_envelope(n, attack_s=0.18, release_s=0.65)[:, None]
    return soft_limit_normalize(out, target_rms=0.082, peak_cap=0.32)


def build_broadcast_soft(rng: np.random.Generator) -> np.ndarray:
    """3. Classic Guangzhou Metro 4-note ascending chime (Ab4-C5-Eb5-Ab5, soft felt
    vibraphone) followed by the REAL Tianhe Park Line 21 Mandarin & Cantonese
    platform announcement filtered into a distant, echoing, non-sharp hall PA."""
    # Real Tianhe Park Line 21 platform broadcast ("请为有需要的乘客让出上车通道，多谢合作" Mandarin + Cantonese)
    # Band-limited 260-1550 Hz removes all harsh vocal sibilants while keeping real Cantonese/Mandarin melody
    af_pa = (
        'highpass=f=240:p=2,'
        'lowpass=f=1550:p=2,'
        'equalizer=f=2950:t=q:w=1.0:g=-24,'
        'equalizer=f=950:t=q:w=1.2:g=2,'
        'acompressor=threshold=-26dB:ratio=4:attack=20:release=220'
    )
    # 21增城 站台.MP4 @ 83.0-90.0s is the clean Mandarin "请为有需要的乘客..." and 75.0-79.5s is Cantonese "...多谢合作"
    pa_mandarin = extract_filtered_segment(LOCAL_REF_DIR / '21增城 站台.MP4', 83.0, 6.2, af_pa)
    pa_cantonese = extract_filtered_segment(LOCAL_REF_DIR / '21增城 站台.MP4', 75.0, 4.4, af_pa)
    pa_mandarin /= max(float(np.sqrt(np.mean(pa_mandarin ** 2))), 1e-5)
    pa_cantonese /= max(float(np.sqrt(np.mean(pa_cantonese ** 2))), 1e-5)

    # Real quiet station concourse hall floor underneath
    af_hall = 'highpass=f=100:p=2,lowpass=f=1400:p=2'
    hall = extract_filtered_segment(LOCAL_REF_DIR / '21站厅.MP4', 70.0, 15.2, af_hall)
    hall /= max(float(np.sqrt(np.mean(hall ** 2))), 1e-5)
    n = hall.shape[0]
    out = 0.024 * hall

    # Authentic Guangzhou Metro 4-note ascending chime measured from @红茶w (Ab4-C5-Eb5-Ab5)
    chime_notes = [
        (0.45, 415.30, 0.55, 0.42),  # Ab4
        (0.75, 523.25, 0.55, 0.42),  # C5
        (1.05, 622.25, 0.62, 0.46),  # Eb5
        (1.35, 830.61, 1.35, 0.72),  # Ab5 warm ringing resolve
    ]
    for t0, hz, ndur, tau in chime_notes:
        note = soft_felt_note(hz, dur_s=ndur, attack_s=0.022, decay_tau=tau, warmth=0.14)
        s = int(t0 * SR)
        if s + len(note) <= n:
            out[s:s + len(note)] += 0.135 * note

    # Place real Mandarin broadcast softly at 2.45s, then real Cantonese phrase softly at 9.3s
    s_m = int(2.45 * SR)
    m_env = soft_envelope(len(pa_mandarin), 0.30, 0.45)[:, None]
    if s_m + len(pa_mandarin) <= n:
        out[s_m:s_m + len(pa_mandarin)] += 0.072 * pa_mandarin * m_env

    s_c = int(9.35 * SR)
    c_env = soft_envelope(len(pa_cantonese), 0.25, 0.55)[:, None]
    if s_c + len(pa_cantonese) <= n:
        out[s_c:s_c + len(pa_cantonese)] += 0.068 * pa_cantonese * c_env

    # Lush distant concourse hall reverb makes the real PA feel 25m away — cozy & non-intrusive
    out = warm_hall_reverb(out, rng, wet=0.42, decay_s=1.35, lp_hz=1600.0)
    out *= soft_envelope(n, attack_s=0.22, release_s=0.95)[:, None]
    return soft_limit_normalize(out, target_rms=0.082, peak_cap=0.32)


def build_warning_soft(rng: np.random.Generator) -> np.ndarray:
    """4. Classic Guangzhou Metro concourse E5->C5 ding-dong (fare-gate / info prompt)
    + warm double caution chime (PSD / escalator reminder) over real Tianhe Park
    Line 13 concourse air — completely eliminating harsh 2.8-3.2 kHz alarm buzzers."""
    af_hall = 'highpass=f=110:p=2,lowpass=f=1500:p=2,equalizer=f=2810:t=q:w=0.8:g=-24'
    hall = extract_filtered_segment(LOCAL_REF_DIR / '13站厅.MP4', 52.0, 6.8, af_hall)
    hall /= max(float(np.sqrt(np.mean(hall ** 2))), 1e-5)
    n = hall.shape[0]
    out = 0.028 * hall

    # Part 1: Classic Guangzhou E5 -> C5 ding-dong (measured 659 Hz -> 523 Hz from @红茶w)
    # Part 2: Gentle muted double safety pulse (F5 -> D5, repeated twice softly)
    cues = [
        (0.45, 659.25, 0.52, 0.30, 0.145),  # E5 ding
        (0.85, 523.25, 0.85, 0.45, 0.135),  # C5 dong
        (2.35, 698.46, 0.34, 0.16, 0.120),  # F5 soft caution 1a
        (2.78, 587.33, 0.42, 0.22, 0.112),  # D5 soft caution 1b
        (3.85, 698.46, 0.34, 0.16, 0.118),  # F5 soft caution 2a
        (4.28, 587.33, 0.58, 0.32, 0.108),  # D5 soft caution 2b
    ]
    for t0, hz, cdur, tau, amp in cues:
        note = soft_felt_note(hz, dur_s=cdur, attack_s=0.020, decay_tau=tau, warmth=0.10)
        s = int(t0 * SR)
        if s + len(note) <= n:
            out[s:s + len(note)] += amp * note

    out = warm_hall_reverb(out, rng, wet=0.34, decay_s=1.05, lp_hz=1750.0)
    out *= soft_envelope(n, attack_s=0.20, release_s=0.75)[:, None]
    return soft_limit_normalize(out, target_rms=0.080, peak_cap=0.31)


def build_talking_soft(rng: np.random.Generator) -> np.ndarray:
    """5. REAL Tianhe Park Line 13 concourse chatter & footsteps — gently de-essed,
    de-clicked, and diffused into a warm, cozy human crowd murmur (real voices &
    steps remain audible and organic, never replaced by static)."""
    af_crowd = (
        'highpass=f=120:p=2,'
        'lowpass=f=2200:p=2,'
        'equalizer=f=3200:t=q:w=1.0:g=-12,'
        'equalizer=f=1600:t=q:w=1.0:g=-4,'
        'acompressor=threshold=-28dB:ratio=3.5:attack=18:release=220'
    )
    # 13站厅2.MP4 @ 5.0-29.0s: authentic bustling Tianhe Park concourse talking & footsteps
    crowd = extract_filtered_segment(LOCAL_REF_DIR / '13站厅2.MP4', 5.0, 24.0, af_crowd)
    diffused = warm_hall_reverb(crowd, rng, wet=0.28, decay_s=1.05, lp_hz=1700.0)
    looped = make_seamless_loop(diffused, xfade_s=3.0)
    return soft_limit_normalize(looped, target_rms=0.088, peak_cap=0.31)


def build_station_air_soft(rng: np.random.Generator) -> np.ndarray:
    """6. REAL Tianhe Park Line 21 concourse ventilation & escalator bed — gently
    leveled and warmed for continuous calm architectural ambience."""
    af_air = (
        'highpass=f=70:p=2,'
        'lowpass=f=1850:p=2,'
        'equalizer=f=2800:t=q:w=1.0:g=-14,'
        'acompressor=threshold=-26dB:ratio=3.0:attack=35:release=350'
    )
    # 21站厅.MP4 @ 66.0-90.0s: steady real Tianhe Park escalator glide + HVAC room tone
    air = extract_filtered_segment(LOCAL_REF_DIR / '21站厅.MP4', 66.0, 24.0, af_air)
    diffused = warm_hall_reverb(air, rng, wet=0.20, decay_s=0.90, lp_hz=1500.0)
    looped = make_seamless_loop(diffused, xfade_s=3.0)
    return soft_limit_normalize(looped, target_rms=0.084, peak_cap=0.29)


def main() -> None:
    global LOCAL_REF_DIR
    parser = argparse.ArgumentParser(description='Generate soft in-game station & train sounds.')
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
            'title_zh': '列车进出站 · 柔化实录',
            'title_en': 'Train arrival & glide',
            'desc_zh': '保留天河公园13号线真实列车进站制动与出站变频牵引滑行声，柔化轮轨尖噪与急促冲击，听感温暖顺滑。',
            'desc_en': 'Real Line 13 platform deceleration and VVVF traction departure gently low-passed and leveled — authentic rolling-stock character with zero rail screech.',
            'field_ref_zh': '天河公园站 · 13号线站台换乘节点 (00:23–00:40, 03:42–03:56)',
            'field_ref_en': 'Tianhe Park Station · Line 13 platform transfer node (00:23–00:40, 03:42–03:56)',
            'online_refs': [
                {'label': '@红茶w · A8型车2号线载客运营', 'url': 'https://www.bilibili.com/video/BV1BvGa6QEhy'},
                {'label': '@红茶w · 4号线南沙客运港方向进站', 'url': 'https://www.bilibili.com/video/BV1CZ4y1J7SE'},
                {'label': 'Wikimedia Commons · GZ Line 3 B2 VVVF (CC)', 'url': 'https://commons.wikimedia.org/wiki/File:GZ_Line_3_B2_VVVF_Sound.ogg'},
            ],
            'builder': build_train_soft,
            'seed': 202621,
        },
        {
            'id': 'door-close-soft',
            'file': 'door-close-soft.mp3',
            'category': 'door',
            'loop': False,
            'title_zh': '车门关闭 · 柔化提示',
            'title_en': 'Door closing cadence',
            'desc_zh': '将刺耳的 3 kHz 关门蜂鸣降调重塑为清晰温润的五连毛毡提示音，叠加真实站台气动闭门尾声，辨识度高而不刺耳。',
            'desc_en': 'Remaps piercing 3 kHz door buzzers into a warm, rounded five-pulse felt chime over real softened platform air and pneumatic door closure.',
            'field_ref_zh': '天河公园站 · 21号线站台 (02:01–02:08)',
            'field_ref_en': 'Tianhe Park Station · Line 21 platform (02:01–02:08)',
            'online_refs': [
                {'label': '@红茶w · 6号线开门方向广播变化', 'url': 'https://www.bilibili.com/video/BV1ZgeczPEe8'},
                {'label': '@红茶w · 站台站厅提示音合集', 'url': 'https://www.bilibili.com/video/BV1oGNJzCEYt'},
            ],
            'builder': build_door_close_soft,
            'seed': 202622,
        },
        {
            'id': 'broadcast-haze-soft',
            'file': 'broadcast-haze-soft.mp3',
            'category': 'broadcast',
            'loop': False,
            'title_zh': '站台广播 · 远景柔声',
            'title_en': 'Distant station broadcast',
            'desc_zh': '柔和四音前奏（Ab4–C5–Eb5–Ab5 毛毡钟声）衔接真实普通话/粤语站台广播，经远景大厅混响与去齿音滤波，如从远处站厅飘来。',
            'desc_en': 'Soft felt four-note chime (Ab4–C5–Eb5–Ab5) followed by real Mandarin & Cantonese platform announcements filtered and echoed softly as if heard across a distant concourse.',
            'field_ref_zh': '天河公园站 · 21号线增城方向站台 (01:15–01:29)',
            'field_ref_en': 'Tianhe Park Station · Line 21 Zengcheng platform (01:15–01:29)',
            'online_refs': [
                {'label': '@红茶w · 站台站厅广播提示音合集', 'url': 'https://www.bilibili.com/video/BV1oGNJzCEYt'},
                {'label': '@红茶w · 你每天都在听的站厅广播集锦', 'url': 'https://www.bilibili.com/video/BV1unSkYPEkw'},
                {'label': '@红茶w · 21号线 增城广场–天河公园报站', 'url': 'https://www.bilibili.com/video/BV1ffmqBWEnS'},
                {'label': '@红茶w · 13号线 新沙–天河公园报站', 'url': 'https://www.bilibili.com/video/BV1ht3m6UEXY'},
            ],
            'builder': build_broadcast_soft,
            'seed': 202623,
        },
        {
            'id': 'warning-gate-psd-soft',
            'file': 'warning-gate-psd-soft.mp3',
            'category': 'warning',
            'loop': False,
            'title_zh': '闸机与屏蔽门 · 柔化警示',
            'title_en': 'Gate & PSD warning',
            'desc_zh': '以经典 E5→C5 柔和叮咚提示与温润双音安全脉动替代刺耳的 2.8–3.2 kHz 蜂鸣，叠加真实站厅空间底声。',
            'desc_en': 'Replaces shrill 2.8–3.2 kHz alarms with a classic warm E5→C5 hall ding-dong and gentle double caution chimes over real quiet concourse air.',
            'field_ref_zh': '天河公园站 · 13号线站厅 (00:52–00:59)',
            'field_ref_en': 'Tianhe Park Station · Line 13 concourse (00:52–00:59)',
            'online_refs': [
                {'label': '@红茶w · 新版站台门故障广播', 'url': 'https://www.bilibili.com/video/BV1pE4m1R7Aj'},
                {'label': '@红茶w · 广播控制盒紧急广播合集', 'url': 'https://www.bilibili.com/video/BV1NKWt6jEne'},
                {'label': '@红茶w · 小心站台空隙广播', 'url': 'https://www.bilibili.com/video/BV1BChJ6YEmE'},
                {'label': '@红茶w · 新版安全出行提醒广播', 'url': 'https://www.bilibili.com/video/BV1EdwxzZEZ9'},
            ],
            'builder': build_warning_soft,
            'seed': 202624,
        },
        {
            'id': 'concourse-talking-soft',
            'file': 'concourse-talking-soft.mp3',
            'category': 'talking',
            'loop': True,
            'title_zh': '站厅人群与脚步 · 柔和实录',
            'title_en': 'Concourse talking & steps',
            'desc_zh': '源自天河公园13号线站厅真实乘客交谈与脚步回响，轻度去齿音与柔化压缩后化作自然舒缓的无缝人群底声。',
            'desc_en': 'Real Tianhe Park Line 13 concourse chatter and echoing footsteps gently de-essed, leveled, and diffused into a warm, natural seamless crowd bed.',
            'field_ref_zh': '天河公园站 · 13号线站厅 (00:05–00:29)',
            'field_ref_en': 'Tianhe Park Station · Line 13 concourse (00:05–00:29)',
            'online_refs': [
                {'label': '@红茶w · 3号线延误广播与站台人群实录', 'url': 'https://www.bilibili.com/video/BV14BWq6LERi'},
                {'label': '@红茶w · Bilibili 主页（全部417条广深地铁音频）', 'url': 'https://space.bilibili.com/9033373/upload/video'},
            ],
            'builder': build_talking_soft,
            'seed': 202625,
        },
        {
            'id': 'station-air-soft',
            'file': 'station-air-soft.mp3',
            'category': 'ambience',
            'loop': True,
            'title_zh': '车站通风与扶梯 · 平缓底床',
            'title_en': 'Station air & escalator bed',
            'desc_zh': '天河公园21号线站厅真实空调通风与扶梯平稳运行声，柔化高频毛刺后的舒适地下车站环境底床。',
            'desc_en': 'Real subterranean HVAC airflow and smooth escalator hum from Tianhe Park Line 21 concourse, warmly filtered into a calm continuous background bed.',
            'field_ref_zh': '天河公园站 · 21号线站厅 (01:06–01:30)',
            'field_ref_en': 'Tianhe Park Station · Line 21 concourse (01:06–01:30)',
            'online_refs': [
                {'label': '@红茶w · 垂直电梯广播', 'url': 'https://www.bilibili.com/video/BV187PkeKEJb'},
                {'label': '@红茶w · 开站与关站广播参考', 'url': 'https://www.bilibili.com/video/BV1hUggzdExA'},
            ],
            'builder': build_station_air_soft,
            'seed': 202626,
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
            'reference_city': 'guangzhou',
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
            'license': 'Softened station & train soundscape study derived from Tianhe Park station field recordings & measured acoustic envelopes',
            'generator': 'model/scripts/make-station-soft-sounds.py',
            'metrics': metrics,
        }
        manifest.append(entry)
        print(
            f"{spec['file']:26s} {metrics['duration_s']:5.2f}s | rms={metrics['rms']:.4f} "
            f"peak={metrics['peak']:.4f} crest={metrics['crest_db']:4.1f}dB "
            f"centroid={metrics['spectral_centroid_hz']:4.0f}Hz >4kHz={metrics['above_4000hz_db']:5.1f}dB"
        )

    manifest_path = OUT_DIR / 'manifest.json'
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Wrote {len(manifest)} distinct soft station & train sounds -> {manifest_path}')


if __name__ == '__main__':
    main()
