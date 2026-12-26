"""Reusable HoYoverse / Genshin-style Soft Anime Fabric & Cel-Fold Atlas Engine.

Provides vectorized numpy painting primitives designed specifically for Station Designer's
`StationAnimePerson.shader` (which uses a gentle two-step cel wrap `0.92..1.04`, meaning the
majority of soft-cloth weight, drape folds, wrinkle ink lines, seam channels, and tactile
cotton/fleece softness must live crisply inside the 2048x2048 sRGB outfit atlas).

Key visual principles distilled from Genshin Impact full-body cosmetic sheets
(`Resolute Spirit`, `Sonic Ruins`, `White Flash`, `Sleek Sprint`, `Free Silver Star`):
  1. Never leave large flat solid-color fabric blocks — apply broad matte-cloth form shading
     (cool-lifted upper highlight -> rich midtone -> deep inner/under-fold shadow).
  2. Paint cloth folds as crisp, tapered Bezier cel shadow wedges + razor-tapered dark-ink
     valley creases + adjacent lifted cloth highlight ridges (never blurry horizontal smudges!).
  3. Apply a subtle multi-frequency cotton/fleece micro-weave grain so fabric feels soft and
     tactile rather than smooth plastic.
  4. Apply cloth fold lighting/shadows AFTER patterns & stripes (via luminance modulation) so
     racing stripes, chevrons, and prints bend and shade naturally WITH the soft cloth!
"""

from __future__ import annotations

import math
import numpy as np


def smoothstep(e0: float | np.ndarray, e1: float | np.ndarray, x: np.ndarray) -> np.ndarray:
    """Crisp anime-cel smoothstep with automatic pixel-accurate edge tightening.

    Broad lighting/sheen gradients (`|e1 - e0| > 0.065`) and soft AO fades near 0 stay smooth,
    while narrow stripe/seam/color-block/SDF transitions tighten around their midpoint to ~1.7 px
    anti-aliasing using the local pixel derivative `fwidth(x)` so lines stay razor-sharp at 2048px.
    """
    if isinstance(x, np.ndarray) and x.ndim == 2 and np.isscalar(e0) and np.isscalar(e1):
        a = float(e0)
        b = float(e1)
        span = abs(b - a)
        is_crisp_edge = (
            (a * b <= 0.0 and 0.0015 < span <= 0.045)
            or (0.0015 < span <= 0.022)
            or (min(abs(a), abs(b)) >= 0.012 and span <= 0.065)
        )
        if is_crisp_edge and x.shape[0] >= 8 and x.shape[1] >= 8:
            # Estimate pixel derivative fwidth(x) along U and V cheaply on a strided subsample
            du = float(np.median(np.abs(x[::4, 1::4] - x[::4, :-1:4])))
            dv = float(np.median(np.abs(x[1::4, ::4] - x[:-1:4, ::4])))
            fw = max(du, dv)
            if fw > 1e-7:
                target_span = max(1.7 * fw, 0.0006)
                if target_span < span:
                    mid = 0.5 * (a + b)
                    half = 0.5 * target_span
                    if b >= a:
                        e0, e1 = mid - half, mid + half
                    else:
                        e0, e1 = mid + half, mid - half
    denom = np.where(np.abs(e1 - e0) < 1e-8, 1e-8, (e1 - e0))
    t = np.clip((x - e0) / denom, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def blend_rgb(buf: np.ndarray, mask: np.ndarray, rgb: tuple[float, float, float]) -> None:
    m = np.clip(mask, 0.0, 1.0)[..., None]
    col = np.array(rgb, dtype=np.float32)[None, None, :]
    buf[..., :3] = buf[..., :3] * (1.0 - m) + col * m


def modulate_lighting(
    buf: np.ndarray,
    shadow_mask: np.ndarray,
    highlight_mask: np.ndarray | None = None,
    shadow_tint: tuple[float, float, float] = (0.62, 0.61, 0.68),
    highlight_tint: tuple[float, float, float] = (1.13, 1.13, 1.15),
) -> None:
    """Multiply soft cel cloth shadow/highlight modulation OVER already-painted cloth & stripes.

    This guarantees stripes, chevrons, seams, and prints shade naturally WITH the cloth folds
    instead of floating flatly on top of shadows!
    """
    sm = np.clip(shadow_mask, 0.0, 1.0)[..., None]
    s_col = np.array(shadow_tint, dtype=np.float32)[None, None, :]
    factor = 1.0 * (1.0 - sm) + s_col * sm

    if highlight_mask is not None:
        hm = np.clip(highlight_mask, 0.0, 1.0)[..., None]
        h_col = np.array(highlight_tint, dtype=np.float32)[None, None, :]
        factor = factor * (1.0 - hm) + (factor * h_col) * hm

    buf[..., :3] = np.clip(buf[..., :3] * factor, 0.0, 1.0)


def apply_soft_fabric_weave(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    strength: float = 0.022,
    weave_freq_u: float = 160.0,
    weave_freq_v: float = 190.0,
    fleece_mottle: float = 0.016,
    seed: int = 17,
) -> None:
    """Add subtle, tactile cotton/fleece micro-weave & soft heather mottle (eliminates plastic sheen)."""
    h, w = u.shape
    # Prevent Nyquist aliasing when a zone is packed into a narrower portrait or shorter strip
    # (~5 px/cycle minimum keeps micro-weave smooth and eliminates mosaic shimmer).
    fu = min(float(weave_freq_u), max(8.0, float(w) / 5.0))
    fv = min(float(weave_freq_v), max(8.0, float(h) / 5.0))
    # Fine woven cotton/fleece twill micro-pattern
    twill = (
        0.55 * np.sin((u * fu + v * fv * 0.35) * math.pi * 2.0)
        + 0.45 * np.sin((v * fv - u * fu * 0.25) * math.pi * 2.0)
    )
    # Soft multi-scale fleece heather variation (purely analytic smooth noise, fast & deterministic)
    p1 = math.pi * 2.0
    mottle = (
        0.50 * np.sin(u * 13.0 * p1 + seed) * np.cos(v * 11.0 * p1 + seed * 0.7)
        + 0.32 * np.sin((u * 29.0 + v * 23.0) * p1 + seed * 1.3)
        + 0.18 * np.cos((u * 47.0 - v * 41.0) * p1 + seed * 2.1)
    )
    delta = (twill * strength + mottle * fleece_mottle)[..., None]
    # Apply subtly preserving deep blacks and bright whites cleanly
    buf[..., :3] = np.clip(buf[..., :3] * (1.0 + delta), 0.0, 1.0)


def _eval_quad_bezier_dist(
    u: np.ndarray,
    v: np.ndarray,
    p0: tuple[float, float],
    p1: tuple[float, float],
    p2: tuple[float, float],
    samples: int = 12,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Compute approximate signed distance, closest parameter t in [0,1], and perpendicular side
    to a smooth quadratic Bezier curve p0 -> p1 -> p2.

    Returns (unsigned_dist, signed_perp, t_closest).
    """
    best_d2 = np.full_like(u, 1e9, dtype=np.float32)
    best_t = np.zeros_like(u, dtype=np.float32)
    best_side = np.zeros_like(u, dtype=np.float32)

    pts = []
    for k in range(samples + 1):
        t = k / float(samples)
        mt = 1.0 - t
        x = mt * mt * p0[0] + 2.0 * mt * t * p1[0] + t * t * p2[0]
        y = mt * mt * p0[1] + 2.0 * mt * t * p1[1] + t * t * p2[1]
        pts.append((x, y, t))

    for i in range(samples):
        ax, ay, ta = pts[i]
        bx, by, tb = pts[i + 1]
        ex, ey = bx - ax, by - ay
        elen2 = max(1e-10, ex * ex + ey * ey)
        wx, wy = u - ax, v - ay
        h = np.clip((wx * ex + wy * ey) / elen2, 0.0, 1.0)
        dx = wx - ex * h
        dy = wy - ey * h
        d2 = dx * dx + dy * dy
        # Signed cross product gives consistent side of curve (left/right or above/below)
        cross = (ex * wy - ey * wx) / math.sqrt(elen2)
        better = d2 < best_d2
        best_d2 = np.where(better, d2, best_d2)
        best_t = np.where(better, ta + (tb - ta) * h, best_t)
        best_side = np.where(better, cross, best_side)

    return np.sqrt(best_d2), best_side, best_t


def paint_cel_fold(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    p0: tuple[float, float],
    p1: tuple[float, float],
    p2: tuple[float, float],
    shadow_width: float = 0.032,
    highlight_width: float = 0.022,
    ink_width: float = 0.0038,
    shadow_side: float = -1.0,
    shadow_strength: float = 0.72,
    highlight_strength: float = 0.45,
    ink_strength: float = 0.80,
    ink_rgb: tuple[float, float, float] = (0.09, 0.09, 0.12),
    shadow_tint: tuple[float, float, float] = (0.64, 0.63, 0.71),
    highlight_tint: tuple[float, float, float] = (1.16, 1.16, 1.19),
    samples: int = 10,
) -> None:
    """Paint one authentic HoYoverse-style anime cloth fold along a curved quadratic Bezier!

    Produces:
      - A crisp-edged cel shadow wedge on `shadow_side` (widest in middle, tapering smoothly to tips)
      - A soft lifted cloth highlight crest on the opposite side (`-shadow_side`)
      - A fine tapered dark-ink crease stroke right inside the fold valley
    """
    dist, signed_perp, t = _eval_quad_bezier_dist(u, v, p0, p1, p2, samples=samples)
    # Taper envelope: 0 at both endpoints, peaking smoothly at center of fold!
    # Clamp sin >= 0.0 so float32 sin(pi) = -8.7e-8 never produces NaN when raised to fractional power!
    sin_t = np.maximum(0.0, np.sin(np.clip(t, 0.0, 1.0) * math.pi))
    taper = sin_t ** 0.75
    s_coord = signed_perp * shadow_side  # > 0 on shadow side, < 0 on highlight side

    # 1. Crisp-edged cel shadow wedge (hard cel edge along crease, crisp anime step at outer edge)
    sw = np.maximum(1e-5, shadow_width * taper)
    in_shd = smoothstep(-0.0012, 0.0018, s_coord) * (1.0 - smoothstep(sw * 0.78, sw * 1.02, s_coord))
    # Cap ends cleanly so shadow doesn't blob past endpoints
    end_cap = smoothstep(0.0, 0.08, t) * smoothstep(0.0, 0.08, 1.0 - t)
    shd_mask = in_shd * end_cap * shadow_strength

    # 2. Lifted cloth highlight ridge on opposite crest (-s_coord > 0)
    hw = np.maximum(1e-5, highlight_width * taper)
    h_coord = -s_coord
    in_hi = smoothstep(0.001, hw * 0.30, h_coord) * (1.0 - smoothstep(hw * 0.65, hw * 1.08, h_coord))
    hi_mask = in_hi * end_cap * highlight_strength

    modulate_lighting(buf, shd_mask, hi_mask, shadow_tint=shadow_tint, highlight_tint=highlight_tint)

    # 3. Crisp tapered anime ink crease line tucked inside the valley (s_coord ~ 0)
    if ink_strength > 0.01 and ink_width > 0.0:
        iw = ink_width * (sin_t ** 0.85)
        ink_mask = (1.0 - smoothstep(iw * 0.68, iw * 1.08 + 0.0004, dist)) * end_cap * min(1.0, ink_strength * 1.08)
        blend_rgb(buf, ink_mask, ink_rgb)


def paint_seam_line(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    p0: tuple[float, float],
    p1: tuple[float, float],
    p2: tuple[float, float],
    width: float = 0.0028,
    ink_rgb: tuple[float, float, float] = (0.12, 0.13, 0.18),
    ink_strength: float = 0.72,
    stitch_dash_count: int = 0,
    samples: int = 10,
) -> None:
    """Paint a crisp tailored garment seam line (optionally with fine topstitch dashes + subtle bevel)."""
    dist, signed_perp, t = _eval_quad_bezier_dist(u, v, p0, p1, p2, samples=samples)
    # Subtle soft highlight & shadow hugging either side of seam (makes cloth look sewn!)
    shd = (1.0 - smoothstep(width * 0.5, width * 3.5, np.abs(signed_perp - width * 1.2))) * 0.25
    hi = (1.0 - smoothstep(width * 0.5, width * 3.2, np.abs(signed_perp + width * 1.5))) * 0.20
    modulate_lighting(buf, shd, hi, shadow_tint=(0.76, 0.76, 0.82), highlight_tint=(1.08, 1.08, 1.10))

    line_m = (1.0 - smoothstep(width * 0.72, width * 1.08, dist)) * min(1.0, ink_strength * 1.08)
    if stitch_dash_count > 0:
        phase = (t * stitch_dash_count) % 1.0
        dash = (phase < 0.58).astype(np.float32)
        line_m *= dash
    blend_rgb(buf, line_m, ink_rgb)


def paint_gathered_drape_zone(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    v_cuff: float,
    v_top: float,
    num_pleats: int = 7,
    phase_offset: float = 0.2,
    shadow_strength: float = 0.52,
    highlight_strength: float = 0.34,
    ink_rgb: tuple[float, float, float] = (0.12, 0.13, 0.17),
    shadow_tint: tuple[float, float, float] = (0.64, 0.64, 0.72),
    highlight_tint: tuple[float, float, float] = (1.14, 1.14, 1.17),
    ink_strength: float = 0.58,
) -> None:
    """Paint soft radiating cloth gathering pleats above a cinched ribbed cuff or waistband!

    Matches the exact gathered puff creases above cuffs in `Resolute Spirit` & `White Flash`.
    """
    span = max(1e-5, v_top - v_cuff)
    tv = np.clip((v - v_cuff) / span, 0.0, 1.0)
    in_band = smoothstep(0.0, 0.08, tv) * (1.0 - smoothstep(0.55, 1.0, tv))

    # Slightly irregular organic pleat wave (mix fundamental + 2nd harmonic so pleats aren't robotic!)
    ang = u * math.pi * 2.0 * num_pleats + phase_offset + 0.35 * np.sin(u * math.pi * 4.0)
    # Slight curved tilt as pleats rise from cuff
    ang_tilted = ang + 0.45 * np.sin(u * math.pi * 2.0) * tv
    wave = np.cos(ang_tilted)

    # Crisp anime shadow valleys in troughs, soft lifted highlights on ridges
    shd = smoothstep(-0.24, -0.58, wave) * in_band * shadow_strength
    hi = smoothstep(0.22, 0.78, wave) * in_band * highlight_strength
    # Extra dark pooling overhang shadow right along the cuff lip (tv < 0.22)
    lip_shd = smoothstep(0.0, 0.04, tv) * (1.0 - smoothstep(0.08, 0.22, tv)) * (shadow_strength * 0.82)
    modulate_lighting(buf, np.maximum(shd, lip_shd), hi, shadow_tint=shadow_tint, highlight_tint=highlight_tint)

    # Crisp thin dark crease ticks tucked right at the base of each gather trough
    trough_ink = smoothstep(-0.92, -0.985, wave) * smoothstep(0.01, 0.06, tv) * (1.0 - smoothstep(0.24, 0.52, tv))
    blend_rgb(buf, trough_ink * ink_strength, ink_rgb)
