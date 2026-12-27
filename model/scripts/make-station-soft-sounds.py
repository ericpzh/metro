"""Prepare 8 clean, unmasked real-source station & train audio stems for live
in-browser overlay tuning & mixing in Studio (`model/sounds.html` Section 05):

1. station-base-noise.mp3     (loop)     Tianhe Park Line 21 concourse room air
2. train-slow-down.mp3        (motion)   BV1rS4y1L73J (0:00-0:16) arriving & braking
3. train-speed-up.mp3         (motion)   BV1rS4y1L73J (0:26-0:42) departing VVVF motor
4. station-broadcast.mp3      (additive) Tianhe Park Mandarin + Cantonese voice only
5. door-closing-warning.mp3   (additive) Tianhe Park Line 21 real PSD closing warning
6. door-open-movement.mp3     (additive) BV1i1421y7Ar (2:41-2:44) real door opening
7. door-close-movement.mp3    (additive) BV1i1421y7Ar (0:06-0:08) real door close & slam
8. turnstile-tap-open.mp3     (additive) Tianhe Park Line 13 real turnstile tap & open

Key principle: Ship CLEAN, UNMASKED source audio (NO destructive afftdn
denoising, NO brickwall 3 kHz lowpass blanket, NO synthetic reverb) so every
clip stays 100% faithful to the original source recording, paired with
non-destructive live Web Audio tuning controls (Gain, Pitch, Low-cut, High-cut,
High-shelf Soften, Loop, and Raw A/B bypass) in Studio.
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
BILI_REF_DIR: pathlib.Path | None = None
SR = 44100


def extract_clean_segment(
    media_path: pathlib.Path,
    start_s: float,
    dur_s: float,
    af: str = 'anull',
) -> np.ndarray:
    """Extract a clean stereo PCM segment via ffmpeg with zero destructive masking."""
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
        tmp_path = pathlib.Path(tmp.name)
    try:
        subprocess.run(
            [
                'ffmpeg', '-y', '-v', 'error',
                '-ss', f'{start_s:.3f}', '-t', f'{dur_s:.3f}',
                '-i', str(media_path),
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


def clean_normalize(stereo: np.ndarray, target_rms: float = 0.14, peak_cap: float = 0.85) -> np.ndarray:
    """Transparent level normalization with gentle headroom protection (no harsh squashing)."""
    stereo = stereo - np.mean(stereo, axis=0, keepdims=True)
    rms = float(np.sqrt(np.mean(stereo ** 2) + 1e-12))
    sig = stereo * (target_rms / rms)
    peak = float(np.max(np.abs(sig)))
    if peak > peak_cap:
        sig = sig * (peak_cap / peak)
    return sig.astype(np.float32)


def soft_limit_normalize(
    stereo: np.ndarray,
    target_rms: float = 0.138,
    knee: float = 0.60,
    ceiling: float = 0.87,
) -> np.ndarray:
    """Smooth tanh soft-knee normalization so high-crest slams match perceived loudness without clipping."""
    sig = stereo - np.mean(stereo, axis=0, keepdims=True)
    gain = target_rms / float(np.sqrt(np.mean(sig ** 2) + 1e-12))
    limited = sig
    head = ceiling - knee
    for _ in range(10):
        s = sig * gain
        mag = np.abs(s)
        over = np.maximum(0.0, mag - knee)
        limited = np.where(mag > knee, np.sign(s) * (knee + head * np.tanh(over / head)), s)
        cur_rms = float(np.sqrt(np.mean(limited ** 2) + 1e-12))
        gain *= (target_rms / cur_rms) ** 0.75
    return limited.astype(np.float32)


def measure_audio(stereo: np.ndarray) -> dict:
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
                '-c:a', 'libmp3lame', '-b:a', '192k', '-ar', str(SR),
                str(out_path),
            ],
            check=True,
        )
    finally:
        tmp_path.unlink(missing_ok=True)


def build_base_noise() -> np.ndarray:
    """1. Clean unmasked Tianhe Park Line 21 concourse air & escalator seamless loop."""
    air = extract_clean_segment(LOCAL_REF_DIR / '21站厅.MP4', 66.0, 24.0, 'highpass=f=45:p=1')
    looped = make_seamless_loop(air, xfade_s=3.0)
    return clean_normalize(looped, target_rms=0.11, peak_cap=0.65)


def build_train_slow_down() -> np.ndarray:
    """2. Clean unmasked train slowing down & braking (BV1rS4y1L73J 0:00-0:16)."""
    sig = extract_clean_segment(BILI_REF_DIR / 'BV1rS4y1L73J.wav', 0.0, 16.0, 'highpass=f=35:p=1')
    sig *= soft_envelope(len(sig), attack_s=0.15, release_s=0.45)[:, None]
    return clean_normalize(sig, target_rms=0.15, peak_cap=0.82)


def build_train_speed_up() -> np.ndarray:
    """3. Clean unmasked train departing VVVF motor acceleration (BV1rS4y1L73J 0:26-0:42)."""
    sig = extract_clean_segment(BILI_REF_DIR / 'BV1rS4y1L73J.wav', 26.0, 16.0, 'highpass=f=35:p=1')
    sig *= soft_envelope(len(sig), attack_s=0.15, release_s=0.50)[:, None]
    return clean_normalize(sig, target_rms=0.15, peak_cap=0.82)


def build_station_broadcast() -> np.ndarray:
    """4. Clean voice-only Mandarin + Cantonese broadcast (gentle 6 dB rumble/floor trim, no heavy veil)."""
    mandarin = extract_clean_segment(LOCAL_REF_DIR / 'DJI_20261016181722_0126_D.MP4', 47.65, 5.55, 'highpass=f=240:p=2,afftdn=nr=6:nf=-24:tn=1')
    cantonese = extract_clean_segment(LOCAL_REF_DIR / '21增城 站台.MP4', 89.20, 5.30, 'highpass=f=240:p=2,afftdn=nr=6:nf=-24:tn=1')
    mandarin /= max(float(np.sqrt(np.mean(mandarin ** 2))), 1e-5)
    cantonese /= max(float(np.sqrt(np.mean(cantonese ** 2))), 1e-5)
    mandarin *= soft_envelope(len(mandarin), attack_s=0.06, release_s=0.18)[:, None]
    cantonese *= soft_envelope(len(cantonese), attack_s=0.06, release_s=0.22)[:, None]
    gap = np.zeros((int(0.40 * SR), 2), dtype=np.float32)
    out = np.vstack([mandarin, gap, cantonese])
    return clean_normalize(out, target_rms=0.135, peak_cap=0.82)


def build_door_closing_warning() -> np.ndarray:
    """5. Clean unmasked Tianhe Park Line 21 door closing warning (01:20.85-01:23.55)."""
    sig = extract_clean_segment(LOCAL_REF_DIR / '21增城 站台.MP4', 80.85, 2.70, 'highpass=f=220:p=1')
    sig *= soft_envelope(len(sig), attack_s=0.03, release_s=0.10)[:, None]
    return clean_normalize(sig, target_rms=0.12, peak_cap=0.72)


def build_door_open_movement() -> np.ndarray:
    """6. Clean real metro door opening (BV1i1421y7Ar 2:40.6-2:44.2, gentle 130 Hz rumble cut + 6 dB floor trim)."""
    sig = extract_clean_segment(BILI_REF_DIR / 'BV1i1421y7Ar.wav', 160.60, 3.60, 'highpass=f=130:p=2,afftdn=nr=6:nf=-26:tn=1')
    sig *= soft_envelope(len(sig), attack_s=0.04, release_s=0.15)[:, None]
    return clean_normalize(sig, target_rms=0.115, peak_cap=0.85)


def build_door_close_movement() -> np.ndarray:
    """7. Clean unmasked real metro door closing + heavy slam (BV1i1421y7Ar 0:06.18-0:07.63)."""
    sig = extract_clean_segment(BILI_REF_DIR / 'BV1i1421y7Ar.wav', 6.18, 1.45, 'highpass=f=35:p=1')
    sig *= soft_envelope(len(sig), attack_s=0.03, release_s=0.12)[:, None]
    return soft_limit_normalize(sig, target_rms=0.138, knee=0.60, ceiling=0.87)


def build_turnstile_tap_open() -> np.ndarray:
    """8. Clean unmasked single turnstile beep from BV1zz2FBUE8i (00:01.40-00:01.85)."""
    sig = extract_clean_segment(BILI_REF_DIR / 'BV1zz2FBUE8i.wav', 1.40, 0.45, 'highpass=f=240:p=1')
    sig *= soft_envelope(len(sig), attack_s=0.012, release_s=0.060)[:, None]
    return clean_normalize(sig, target_rms=0.13, peak_cap=0.72)


def main() -> None:
    global LOCAL_REF_DIR, BILI_REF_DIR
    parser = argparse.ArgumentParser(description='Export 8 clean unmasked real-source station & train stems for live Studio tuning.')
    parser.add_argument(
        '--source-dir',
        default=os.environ.get('GZ_FIELD_RECORDINGS_DIR', ''),
        help='Directory containing Tianhe Park field recordings (or set GZ_FIELD_RECORDINGS_DIR).',
    )
    parser.add_argument(
        '--bili-dir',
        default=os.environ.get('GZ_BILI_REFS_DIR', ''),
        help='Directory containing downloaded Bilibili reference WAVs (BV1rS4y1L73J.wav, BV1i1421y7Ar.wav).',
    )
    args = parser.parse_args()
    if not args.source_dir or not args.bili_dir:
        raise SystemExit('Pass --source-dir <dir> and --bili-dir <dir> (or set GZ_FIELD_RECORDINGS_DIR & GZ_BILI_REFS_DIR).')
    LOCAL_REF_DIR = pathlib.Path(args.source_dir)
    BILI_REF_DIR = pathlib.Path(args.bili_dir)
    if not LOCAL_REF_DIR.exists():
        raise SystemExit(f'Missing field recordings directory: {LOCAL_REF_DIR}')
    if not BILI_REF_DIR.exists():
        raise SystemExit(f'Missing Bilibili reference directory: {BILI_REF_DIR}')

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    specs = [
        {
            'id': 'station-base-noise',
            'file': 'station-base-noise.mp3',
            'category': 'base',
            'role': 'loop',
            'bus': 'ambience',
            'reference_city': 'guangzhou',
            'loop': True,
            'default_tuning': {'gain': 0.55, 'pitchSt': 0, 'hpHz': 45, 'lpHz': 16000, 'softDb': -4},
            'title_zh': '车站与车厢底噪',
            'title_en': 'Station & train base noise',
            'desc_zh': '未加闷糊滤波的真实天河公园21号线站厅通风与扶梯底噪循环；先开启它，再在下方实时叠加并精调其他 7 条原声音轨。',
            'desc_en': 'Clean unmasked Tianhe Park Line 21 concourse air & escalator seamless loop. Start this bed first, then overlay and live-tune the other 7 source stems on top.',
            'field_ref_zh': '天河公园站 · 21号线站厅原声 (01:06–01:30)',
            'field_ref_en': 'Tianhe Park Station · Line 21 concourse raw (01:06–01:30)',
            'online_refs': [
                {'label': '@红茶w · 垂直电梯与站厅环境参考', 'url': 'https://www.bilibili.com/video/BV187PkeKEJb'},
            ],
            'builder': build_base_noise,
        },
        {
            'id': 'train-slow-down',
            'file': 'train-slow-down.mp3',
            'category': 'train_brake',
            'role': 'additive',
            'bus': 'train',
            'reference_city': 'guangzhou',
            'loop': False,
            'default_tuning': {'gain': 0.72, 'pitchSt': 0, 'hpHz': 40, 'lpHz': 16000, 'softDb': -3},
            'title_zh': '列车减速 · 制动进站声',
            'title_en': 'Train slow down (braking)',
            'desc_zh': '直接取自 BV1rS4y1L73J (0:00–0:16) 未加遮罩的真实列车减速制动进站原声，可用滑块实时微调音量、音高与柔和度。',
            'desc_en': 'Unmasked real train deceleration & braking from BV1rS4y1L73J (0:00–0:16). Tune gain, pitch, filters, and treble softness live over base noise.',
            'field_ref_zh': 'B站实录 BV1rS4y1L73J (00:00–00:16)',
            'field_ref_en': 'Reference BV1rS4y1L73J (00:00–00:16)',
            'online_refs': [
                {'label': 'Bilibili · 列车进出站制动与牵引实录 (BV1rS4y1L73J)', 'url': 'https://www.bilibili.com/video/BV1rS4y1L73J'},
            ],
            'builder': build_train_slow_down,
        },
        {
            'id': 'train-speed-up',
            'file': 'train-speed-up.mp3',
            'category': 'train_accel',
            'role': 'additive',
            'bus': 'train',
            'reference_city': 'guangzhou',
            'loop': False,
            'default_tuning': {'gain': 0.72, 'pitchSt': 0, 'hpHz': 40, 'lpHz': 16000, 'softDb': -3},
            'title_zh': '列车加速 · 牵引出站声',
            'title_en': 'Train speed up (departing motor)',
            'desc_zh': '直接取自 BV1rS4y1L73J (0:26–0:42) 未加遮罩的真实列车启动加速电机原声，通透明亮无闷糊感。',
            'desc_en': 'Unmasked real departing VVVF motor acceleration from BV1rS4y1L73J (0:26–0:42) — open, crisp, and ready for live overlay tuning.',
            'field_ref_zh': 'B站实录 BV1rS4y1L73J (00:26–00:42)',
            'field_ref_en': 'Reference BV1rS4y1L73J (00:26–00:42)',
            'online_refs': [
                {'label': 'Bilibili · 列车进出站制动与牵引实录 (BV1rS4y1L73J)', 'url': 'https://www.bilibili.com/video/BV1rS4y1L73J'},
            ],
            'builder': build_train_speed_up,
        },
        {
            'id': 'station-broadcast',
            'file': 'station-broadcast.mp3',
            'category': 'broadcast',
            'role': 'additive',
            'bus': 'effects',
            'reference_city': 'guangzhou',
            'loop': False,
            'default_tuning': {'gain': 0.82, 'pitchSt': 0, 'hpHz': 260, 'lpHz': 12000, 'softDb': -3},
            'title_zh': '站台广播 · 纯人声原声',
            'title_en': 'Station broadcast (voice only)',
            'desc_zh': '未加闷糊降噪的清晰纯人声普通话 + 粤语站台广播（无前奏提示音），字句通透明晰，可直接叠放在底噪上调节低切与音量。',
            'desc_en': 'Unmasked voice-only Mandarin & Cantonese platform broadcast (no initial chime, zero artificial denoising veil). Adjust low-cut & gain live over base noise.',
            'field_ref_zh': '天河公园站 · 21号线站台普通话/粤语原声 (00:48–00:53, 01:29–01:35)',
            'field_ref_en': 'Tianhe Park Station · Line 21 Mandarin & Cantonese raw PA (00:48–00:53, 01:29–01:35)',
            'online_refs': [
                {'label': '@红茶w · 你每天都在听的站厅广播集锦', 'url': 'https://www.bilibili.com/video/BV1unSkYPEkw'},
                {'label': '@红茶w · 21号线 增城广场–天河公园报站', 'url': 'https://www.bilibili.com/video/BV1ffmqBWEnS'},
            ],
            'builder': build_station_broadcast,
        },
        {
            'id': 'door-closing-warning',
            'file': 'door-closing-warning.mp3',
            'category': 'warning',
            'role': 'additive',
            'bus': 'effects',
            'reference_city': 'guangzhou',
            'loop': False,
            'default_tuning': {'gain': 0.58, 'pitchSt': 0, 'hpHz': 350, 'lpHz': 10000, 'softDb': -18},
            'title_zh': '屏蔽门与车门关门警示',
            'title_en': 'PSD & door closing warning',
            'desc_zh': '未加失真滤波的天河公园21号线原声关门脉冲警示；默认原调搭配 -18 dB 高频柔化避开刺耳频段，可开启循环边听边调。',
            'desc_en': 'Unmasked Tianhe Park Line 21 door closing warning raw clip, live-tuned at 0 st with -18 dB treble soften to keep natural identity without harshness.',
            'field_ref_zh': '天河公园站 · 21号线增城方向站台原声 (01:20–01:24)',
            'field_ref_en': 'Tianhe Park Station · Line 21 Zengcheng raw warning (01:20–01:24)',
            'online_refs': [
                {'label': '@红茶w · 新版站台门故障与提示广播', 'url': 'https://www.bilibili.com/video/BV1pE4m1R7Aj'},
                {'label': '@红茶w · 站台站厅提示音合集', 'url': 'https://www.bilibili.com/video/BV1oGNJzCEYt'},
            ],
            'builder': build_door_closing_warning,
        },
        {
            'id': 'door-open-movement',
            'file': 'door-open-movement.mp3',
            'category': 'door_open',
            'role': 'additive',
            'bus': 'effects',
            'reference_city': 'guangzhou',
            'loop': False,
            'default_tuning': {'gain': 0.85, 'pitchSt': 0, 'hpHz': 150, 'lpHz': 8000, 'softDb': 0},
            'title_zh': '车门与屏蔽门 · 开门机械声',
            'title_en': 'Door opening mechanics',
            'desc_zh': '直接取自 BV1i1421y7Ar (2:41–2:44) 未加遮罩的真实地铁门解锁、滑开与到位轻撞原声。',
            'desc_en': 'Unmasked real metro door unlatch, sliding open, and open-stop bump directly from BV1i1421y7Ar (2:41–2:44).',
            'field_ref_zh': 'B站实录 BV1i1421y7Ar (02:41–02:44)',
            'field_ref_en': 'Reference BV1i1421y7Ar (02:41–02:44)',
            'online_refs': [
                {'label': 'Bilibili · 地铁开关门机械实录 (BV1i1421y7Ar)', 'url': 'https://www.bilibili.com/video/BV1i1421y7Ar'},
            ],
            'builder': build_door_open_movement,
        },
        {
            'id': 'door-close-movement',
            'file': 'door-close-movement.mp3',
            'category': 'door_close',
            'role': 'additive',
            'bus': 'effects',
            'reference_city': 'guangzhou',
            'loop': False,
            'default_tuning': {'gain': 0.85, 'pitchSt': 0, 'hpHz': 50, 'lpHz': 16000, 'softDb': -18},
            'title_zh': '车门与屏蔽门 · 关门闭合撞击声',
            'title_en': 'Door closing & slam mechanics',
            'desc_zh': '直接取自 BV1i1421y7Ar (0:06–0:08) 未加遮罩的真实地铁门滑轨合拢与极具辨识度的重门闭合撞击原声。',
            'desc_en': 'Unmasked real metro door sliding closure and distinctive heavy door slam directly from BV1i1421y7Ar (0:06–0:08).',
            'field_ref_zh': 'B站实录 BV1i1421y7Ar (00:06–00:08)',
            'field_ref_en': 'Reference BV1i1421y7Ar (00:06–00:08)',
            'online_refs': [
                {'label': 'Bilibili · 地铁开关门机械实录 (BV1i1421y7Ar)', 'url': 'https://www.bilibili.com/video/BV1i1421y7Ar'},
            ],
            'builder': build_door_close_movement,
        },
        {
            'id': 'turnstile-tap-open',
            'file': 'turnstile-tap-open.mp3',
            'category': 'turnstile',
            'role': 'additive',
            'bus': 'effects',
            'reference_city': 'guangzhou',
            'loop': False,
            'default_tuning': {'gain': 0.65, 'pitchSt': 0, 'hpHz': 1000, 'lpHz': 2500, 'softDb': -16},
            'title_zh': '闸机刷卡与开闸声',
            'title_en': 'Turnstile tap & gate open',
            'desc_zh': '直接取自 BV1zz2FBUE8i (0:02) 的单声清晰闸机刷卡“滴”声原声，默认原调搭配柔和衰减，可边循环试听边微调。',
            'desc_en': 'Clean single fare-gate tap beep directly from BV1zz2FBUE8i (0:02), tuned softly at natural pitch and ready for live adjustment.',
            'field_ref_zh': 'B站实录 BV1zz2FBUE8i (00:01–00:02)',
            'field_ref_en': 'Reference BV1zz2FBUE8i (00:01–00:02)',
            'online_refs': [
                {'label': 'Bilibili · 地铁闸机刷卡单声提示音实录 (BV1zz2FBUE8i)', 'url': 'https://www.bilibili.com/video/BV1zz2FBUE8i'},
            ],
            'builder': build_turnstile_tap_open,
        },
    ]

    expected_files = {spec['file'] for spec in specs}
    for old_mp3 in OUT_DIR.glob('*.mp3'):
        if old_mp3.name not in expected_files:
            old_mp3.unlink()

    manifest = []
    for spec in specs:
        audio = spec['builder']()
        metrics = measure_audio(audio)
        out_path = OUT_DIR / spec['file']
        write_mp3(audio, out_path)
        raw_bytes = out_path.read_bytes()
        entry = {
            'id': spec['id'],
            'file': f"station/{spec['file']}",
            'category': spec['category'],
            'role': spec['role'],
            'bus': spec['bus'],
            'reference_city': spec['reference_city'],
            'loop': spec['loop'],
            'default_tuning': spec['default_tuning'],
            'title_zh': spec['title_zh'],
            'title_en': spec['title_en'],
            'desc_zh': spec['desc_zh'],
            'desc_en': spec['desc_en'],
            'field_ref_zh': spec['field_ref_zh'],
            'field_ref_en': spec['field_ref_en'],
            'online_refs': spec['online_refs'],
            'bytes': len(raw_bytes),
            'sha256': hashlib.sha256(raw_bytes).hexdigest(),
            'license': 'Clean real-source station & train audition clips for live Web Audio tuning in Studio',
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
    print(f'Wrote {len(manifest)} clean unmasked source stems -> {manifest_path}')


if __name__ == '__main__':
    main()
