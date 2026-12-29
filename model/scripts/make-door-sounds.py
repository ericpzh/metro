"""Prepare generic manual hinged door open & close/slam stems from verified Freesound CC0 recordings.

Sources (both verified CC0-1.0 Public Domain on Freesound.org):
  1. `swing-door-open.mp3`:
     Freesound #400329 — "Door_Open.wav" by N-RAZM (CC0-1.0)
     https://freesound.org/people/N-RAZM/sounds/400329/
     Real metallic door handle/latch click-release and door unseat opening, trimmed of
     dead leading silence (0.13 s) and cleanly peak-normalized without destructive filtering.
  2. `swing-door-close.mp3`:
     Freesound #266682 — "door_close" by wjtaylor (CC0-1.0)
     https://freesound.org/people/wjtaylor/sounds/266682/
     Real crisp door slam & metallic latch closure, trimmed of dead leading silence (0.28 s)
     so the heavy slam peak lands cleanly at 0.18 s for animation/fast-forward sync.

Both clips are shared by regular station doors (wood/steel/glass, office doorways,
restroom cubicles, Walk Mode manual toggle) and the train driver cab crew door.
"""

from __future__ import annotations

import hashlib
import json
import math
import pathlib
import subprocess
import tempfile
import urllib.request
import wave
import numpy as np

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT_DIR = REPO_ROOT / 'model' / 'public' / 'sounds' / 'station'
SR = 44100


def fetch_freesound_cc0(author: str, sound_id: int, user_id: int) -> tuple[bytes, str, str]:
    """Verify CC0-1.0 on the Freesound sound page and download its HQ MP3 preview."""
    page_url = f'https://freesound.org/people/{author}/sounds/{sound_id}/'
    req = urllib.request.Request(page_url, headers={'User-Agent': 'Mozilla/5.0'})
    html = urllib.request.urlopen(req, timeout=20).read().decode('utf-8', 'ignore')
    if 'creativecommons.org/publicdomain/zero/1.0' not in html:
        raise RuntimeError(f'CC0-1.0 license could not be verified: {page_url}')
    mp3_url = f'https://cdn.freesound.org/previews/{sound_id // 1000}/{sound_id}_{user_id}-hq.mp3'
    data = urllib.request.urlopen(
        urllib.request.Request(mp3_url, headers={'User-Agent': 'Mozilla/5.0'}),
        timeout=20,
    ).read()
    return data, page_url, mp3_url


def decode_and_trim(mp3_bytes: bytes, trim_start_s: float) -> np.ndarray:
    """Decode MP3 bytes to float32 stereo PCM at 44.1 kHz and trim leading silence."""
    with tempfile.NamedTemporaryFile(suffix='.mp3', delete=False) as tmp_in:
        in_path = pathlib.Path(tmp_in.name)
        tmp_in.write(mp3_bytes)
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp_wav:
        wav_path = pathlib.Path(tmp_wav.name)
    try:
        subprocess.run(
            [
                'ffmpeg', '-y', '-v', 'error',
                '-i', str(in_path),
                '-ss', f'{trim_start_s:.3f}',
                '-ac', '2', '-ar', str(SR), '-c:a', 'pcm_s16le',
                str(wav_path),
            ],
            check=True,
        )
        with wave.open(str(wav_path), 'rb') as wf:
            pcm = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
        return pcm.reshape(-1, 2)
    finally:
        in_path.unlink(missing_ok=True)
        wav_path.unlink(missing_ok=True)


def clean_finish(stereo: np.ndarray, peak_target: float = 0.84) -> np.ndarray:
    """Remove DC offset, apply tiny zero-click edge fades, and cleanly peak-normalize."""
    sig = stereo - np.mean(stereo, axis=0, keepdims=True)
    peak = float(np.max(np.abs(sig)) + 1e-9)
    sig = sig * (peak_target / peak)
    n = sig.shape[0]
    env = np.ones(n, dtype=np.float32)
    a = min(n // 4, max(2, int(0.004 * SR)))
    r = min(n // 4, max(2, int(0.025 * SR)))
    env[:a] = np.sin(0.5 * math.pi * np.linspace(0.0, 1.0, a, dtype=np.float32)) ** 2
    env[-r:] = np.sin(0.5 * math.pi * np.linspace(1.0, 0.0, r, dtype=np.float32)) ** 2
    env[0] = 0.0
    env[-1] = 0.0
    return (sig * env[:, None]).astype(np.float32)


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
    peak_s = round(int(np.argmax(np.abs(mono))) / SR, 3)
    return {
        'duration_s': round(stereo.shape[0] / SR, 2),
        'peak_s': peak_s,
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


def main() -> None:
    specs = [
        {
            'id': 'swing-door-open',
            'file': 'station/swing-door-open.mp3',
            'author': 'N-RAZM',
            'sound_id': 400329,
            'user_id': 6673115,
            'trim_start_s': 0.130,
            'peak_target': 0.82,
            'meta': {
                'category': 'swing_door_open',
                'role': 'additive',
                'bus': 'effects',
                'reference_city': 'generic',
                'loop': False,
                'default_tuning': {'gain': 0.80, 'pitchSt': 0, 'hpHz': 80, 'lpHz': 14000, 'softDb': -4},
                'title_zh': '通用平开门 · 金属门锁开门声',
                'title_en': 'Manual door opening (metal latch click)',
                'desc_zh': '取自 Freesound CC0 实录（N-RAZM #400329）的真实金属门锁咔哒解锁与平开门打开原声，供车站平开门与列车驾驶室侧门共用。',
                'desc_en': 'Real CC0 metallic door latch click & opening recording (N-RAZM / Freesound #400329), shared by station swing doors and train cab crew doors.',
                'field_ref_zh': 'CC0 现场录音 · Freesound #400329 (N-RAZM)',
                'field_ref_en': 'CC0 field recording · Freesound #400329 (N-RAZM)',
            },
        },
        {
            'id': 'swing-door-close',
            'file': 'station/swing-door-close.mp3',
            'author': 'wjtaylor',
            'sound_id': 266682,
            'user_id': 4989900,
            'trim_start_s': 0.280,
            'peak_target': 0.86,
            'meta': {
                'category': 'swing_door_close',
                'role': 'additive',
                'bus': 'effects',
                'reference_city': 'generic',
                'loop': False,
                'default_tuning': {'gain': 0.88, 'pitchSt': 0, 'hpHz': 45, 'lpHz': 14000, 'softDb': -8},
                'title_zh': '通用平开门 · 关门撞击落锁声',
                'title_en': 'Manual door closing & slam',
                'desc_zh': '取自 Freesound CC0 实录（wjtaylor #266682）的真实门扇闭合撞击与金属落锁原声（撞击峰值对齐 0.18 s），供车站平开门与列车驾驶室侧门共用。',
                'desc_en': 'Real CC0 door closing slam & latch snap recording (wjtaylor / Freesound #266682, slam peak aligned at 0.18 s), shared by station doors and cab crew doors.',
                'field_ref_zh': 'CC0 现场录音 · Freesound #266682 (wjtaylor)',
                'field_ref_en': 'CC0 field recording · Freesound #266682 (wjtaylor)',
            },
        },
    ]

    manifest_path = OUT_DIR / 'manifest.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    by_id = {entry['id']: i for i, entry in enumerate(manifest)}

    for spec in specs:
        mp3_bytes, page_url, _ = fetch_freesound_cc0(spec['author'], spec['sound_id'], spec['user_id'])
        stereo = clean_finish(decode_and_trim(mp3_bytes, spec['trim_start_s']), spec['peak_target'])
        out_path = OUT_DIR / pathlib.Path(spec['file']).name
        write_mp3(stereo, out_path)
        raw = out_path.read_bytes()
        entry = {
            'id': spec['id'],
            'file': spec['file'],
            **spec['meta'],
            'online_refs': [
                {
                    'label': f"{spec['author']} / Freesound (#{spec['sound_id']})",
                    'url': page_url,
                }
            ],
            'bytes': len(raw),
            'sha256': hashlib.sha256(raw).hexdigest(),
            'license': 'CC0-1.0 (https://creativecommons.org/publicdomain/zero/1.0/)',
            'generator': 'model/scripts/make-door-sounds.py',
            'metrics': measure_audio(stereo),
        }
        if spec['id'] in by_id:
            manifest[by_id[spec['id']]] = entry
        else:
            manifest.append(entry)
        print(f"Wrote {out_path.name} ({len(raw)} bytes, metrics={entry['metrics']})")

    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    print(f'Updated {manifest_path} ({len(manifest)} stems total)')


if __name__ == '__main__':
    main()
