"""ANPM v2 Seated Skirt Drape morph target baker for Blender Phase 2/3 outfits.

Generates 3 sparse morph target frames (`stops = [1/3, 2/3, 1.0]`, corresponding to
thigh pitch `30°, 60°, 90°`) compatible with `model/src/anime-people/loader.js`
(`_seatSkirt`) and Unity's `AnimeSkirtDrape.Apply`.

Key invariants:
- Activates automatically on closed-front skirted outfits weighted to
  `SkirtFront` (bone 20) / `SkirtBack` (bone 21) + `Hips` (bone 0), skipping
  open-front coats (`street-trench`, `sage-stone` man) where front knees are exposed.
- Preserves each skirt's exact rest fabric length:
  * Short/mini skirts drape naturally across the lap/thighs without stretching to the knee.
  * Knee/midi skirts ride cleanly across the thighs, wrap smoothly over the kneecap
    with a quadratic Bezier bend, and hang naturally past the knee in front of the shins.
- Tucks back skirt panels cleanly under the seated glutes/thighs so fabric never stabs
  through a bench seat.
- Preserves local pleat amplitude & inner-lining radial offset so knife pleats stay crisp
  and inner linings never Z-fight through the outer skirt while seated.
- Recomputes smooth triangle-weighted vertex normal deltas so cel shading and inverted-hull
  outlines render cleanly on the seated bend.
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np


SKIRT_FRONT_BONE = 20
SKIRT_BACK_BONE = 21
THIGH_LEG_BONES = (5, 6, 8, 9)  # LeftThigh, LeftLeg, RightThigh, RightLeg


def _clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def _smoothstep(e0: float, e1: float, x: float) -> float:
    if abs(e1 - e0) < 1e-8:
        return 0.0
    t = _clamp01((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def _compute_smooth_vertex_normals(
    positions: np.ndarray,
    triangles: np.ndarray,
) -> np.ndarray:
    """Compute area-weighted smooth vertex normals for (V, 3) positions and (T, 3) tris."""
    v0 = positions[triangles[:, 0]]
    v1 = positions[triangles[:, 1]]
    v2 = positions[triangles[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    acc = np.zeros_like(positions, dtype=np.float64)
    np.add.at(acc, triangles[:, 0], fn)
    np.add.at(acc, triangles[:, 1], fn)
    np.add.at(acc, triangles[:, 2], fn)
    lengths = np.linalg.norm(acc, axis=1, keepdims=True)
    safe = np.where(lengths > 1e-10, lengths, 1.0)
    out = acc / safe
    zero_mask = (lengths[:, 0] <= 1e-10)
    if np.any(zero_mask):
        out[zero_mask] = np.array([0.0, 0.0, 1.0], dtype=np.float64)
    return out


def compute_seated_skirt_morphs(
    positions_three: list[tuple[float, float, float]],
    normals_three: list[tuple[float, float, float]],
    skin_indices: list[tuple[int, int, int, int]],
    skin_weights: list[tuple[float, float, float, float]],
    triangles: list[tuple[int, int, int]],
    body_def: dict[str, Any],
) -> list[dict[str, Any]] | None:
    """Compute 3-frame ANPM v2 SeatedDrape morphs if this mesh has a closed-front skirt.

    Returns `None` for trousers/shorts/open-front coats so they stay compact ANPM v1.
    """
    v_count = len(positions_three)
    if v_count < 64 or not triangles:
        return None

    pos = np.asarray(positions_three, dtype=np.float64)
    nrm = np.asarray(normals_three, dtype=np.float64)
    si = np.asarray(skin_indices, dtype=np.int32)
    sw = np.asarray(skin_weights, dtype=np.float64)
    tris = np.asarray(triangles, dtype=np.int32)

    bones = body_def["bones"]
    hip_y = float(bones[0]["pos"][1])
    s = hip_y / 0.972
    th_pos = bones[5]["pos"]
    kn_rel = bones[6]["pos"]
    ft_rel = bones[7]["pos"]
    thigh_origin_y = hip_y + float(th_pos[1])
    thigh_x = abs(float(th_pos[0]))
    thigh_len = math.sqrt(kn_rel[0] ** 2 + kn_rel[1] ** 2 + kn_rel[2] ** 2)
    shin_len = math.sqrt(ft_rel[0] ** 2 + ft_rel[1] ** 2 + ft_rel[2] ** 2)

    # 1. Identify vertices weighted to SkirtFront (20) / SkirtBack (21) with zero non-(Hips/20/21) weights
    w_sf = np.sum(np.where(si == SKIRT_FRONT_BONE, sw, 0.0), axis=1)
    w_sb = np.sum(np.where(si == SKIRT_BACK_BONE, sw, 0.0), axis=1)
    w_skirt = w_sf + w_sb
    non_skirt_mask = (si != 0) & (si != SKIRT_FRONT_BONE) & (si != SKIRT_BACK_BONE)
    w_other = np.sum(np.where(non_skirt_mask, sw, 0.0), axis=1)

    skirt_idx = np.nonzero((w_skirt > 0.001) & (w_other < 0.05))[0]
    if len(skirt_idx) < 48:
        return None

    # Require a closed-front skirt curtain (skips open-front coats like street-trench / sage-stone-man)
    sk_pos = pos[skirt_idx]
    front_ctr_mask = (
        (np.abs(sk_pos[:, 0]) < 0.048 * s)
        & (sk_pos[:, 2] > 0.050 * s)
        & (w_sf[skirt_idx] >= 0.18)
    )
    if int(np.sum(front_ctr_mask)) < 12:
        return None

    y_hem = float(np.min(sk_pos[:, 1]))
    y_top = float(np.max(sk_pos[:, 1]))
    skirt_len = y_top - y_hem
    if skirt_len < 0.10 * s:
        return None

    # Effective waist anchor (clamped near hips so dresses/waistbands stay cleanly anchored)
    y_waist = min(y_top, hip_y + 0.015 * s)
    if y_waist - y_hem < 0.10 * s:
        y_waist = y_top

    # 2. Measure actual leg/thigh/under-short front & back radii from mesh leg vertices
    #    so seated drape clears the exact leg/tights/under-short volume of this outfit & body!
    w_leg = np.sum(np.where(np.isin(si, THIGH_LEG_BONES), sw, 0.0), axis=1)
    leg_mask = (w_leg >= 0.40) & (pos[:, 1] <= hip_y + 0.02 * s) & (pos[:, 1] >= thigh_origin_y - thigh_len - 0.08 * s)
    leg_pos = pos[leg_mask]

    def _leg_radius_at(dist_from_hip: float) -> tuple[float, float, float]:
        """Return (r_front, r_back, max_outer_x) of leg/under-short at distance below thigh_origin_y."""
        y_q = thigh_origin_y - dist_from_hip
        t_th = _clamp01(dist_from_hip / max(1e-4, thigh_len))
        # Anatomical fallback radii (Three.js +Z = front, -Z = back)
        def_f = (0.074 * (1.0 - t_th) + 0.056 * t_th) * s
        def_b = (0.088 * (1.0 - t_th) + 0.056 * t_th) * s
        def_x = (thigh_x + (0.068 * (1.0 - t_th) + 0.048 * t_th) * s)
        if len(leg_pos) < 16:
            return def_f, def_b, def_x
        band = leg_pos[np.abs(leg_pos[:, 1] - y_q) <= 0.045 * s]
        if len(band) < 6:
            return def_f, def_b, def_x
        rf = float(np.percentile(band[:, 2], 97))
        rb = float(np.percentile(-band[:, 2], 97))
        rx = float(np.percentile(np.abs(band[:, 0]), 97))
        return (
            max(def_f, min(0.115 * max(s, 0.78), rf)),
            max(def_b, min(0.130 * max(s, 0.78), rb)),
            max(def_x, min(0.215 * max(s, 0.80), rx)),
        )

    r_f_upper, r_b_upper, x_leg_upper = _leg_radius_at(0.08 * s)
    r_f_mid, r_b_mid, x_leg_mid = _leg_radius_at(0.50 * thigh_len)
    r_f_knee, r_b_knee, x_leg_knee = _leg_radius_at(0.95 * thigh_len)

    # Measure rest skirt geometry per vertical height slice so we preserve pleats & inner lining depth
    # without flattening knife pleats or causing inner lining Z-fighting.
    z_center = 0.0
    r_xz_all = np.hypot(sk_pos[:, 0], sk_pos[:, 2] - z_center)
    az_all = np.arctan2(sk_pos[:, 0], sk_pos[:, 2] - z_center)

    # Estimate smooth reference elliptical radius at each height slice (using 65th percentile per slice)
    n_slices = 14
    slice_edges = np.linspace(y_hem - 1e-4, y_top + 1e-4, n_slices + 1)
    slice_rx = np.zeros(n_slices, dtype=np.float64)
    slice_rz_f = np.zeros(n_slices, dtype=np.float64)
    slice_rz_b = np.zeros(n_slices, dtype=np.float64)
    for si_idx in range(n_slices):
        m = (sk_pos[:, 1] >= slice_edges[si_idx]) & (sk_pos[:, 1] <= slice_edges[si_idx + 1])
        pts = sk_pos[m]
        if len(pts) >= 6:
            slice_rx[si_idx] = float(np.percentile(np.abs(pts[:, 0]), 90))
            f_pts = pts[pts[:, 2] >= 0.0]
            b_pts = pts[pts[:, 2] < 0.0]
            slice_rz_f[si_idx] = float(np.percentile(f_pts[:, 2], 85)) if len(f_pts) >= 3 else 0.14 * s
            slice_rz_b[si_idx] = float(np.percentile(-b_pts[:, 2], 85)) if len(b_pts) >= 3 else 0.15 * s
        else:
            t_f = 1.0 - (si_idx + 0.5) / n_slices
            slice_rx[si_idx] = (0.175 + 0.06 * t_f) * s
            slice_rz_f[si_idx] = (0.125 + 0.05 * t_f) * s
            slice_rz_b[si_idx] = (0.135 + 0.06 * t_f) * s

    # Determine inner-lining vs outer-skirt vertices cleanly:
    # A vertex whose radial distance is significantly inside the slice's outer ellipse (and whose
    # rest normal points inward toward the pelvis centerline) is an inner lining face.
    r_expected = np.empty(len(skirt_idx), dtype=np.float64)
    for idx_local in range(len(skirt_idx)):
        yv = sk_pos[idx_local, 1]
        sl = int(np.clip((yv - y_hem) / max(1e-5, y_top - y_hem) * n_slices, 0, n_slices - 1))
        ca = math.cos(az_all[idx_local])
        sa = math.sin(az_all[idx_local])
        rz = slice_rz_f[sl] if ca >= 0.0 else slice_rz_b[sl]
        rx = max(0.08 * s, slice_rx[sl])
        r_expected[idx_local] = math.hypot(rx * sa, rz * ca)

    # Radial local offset (pleat ridge/trough or inner lining inset) clamped safely
    dr_local = np.clip(r_xz_all - r_expected, -0.022 * s, 0.022 * s)
    # Detect explicit inner lining via inward rest normal dot radial vector
    rad_dir_x = sk_pos[:, 0] / np.maximum(1e-5, r_xz_all)
    rad_dir_z = (sk_pos[:, 2] - z_center) / np.maximum(1e-5, r_xz_all)
    sk_nrm = nrm[skirt_idx]
    is_inner_lining = (sk_nrm[:, 0] * rad_dir_x + sk_nrm[:, 2] * rad_dir_z) < -0.25

    # Precompute rest smooth normals for clean delta computation
    rest_smooth_nrm = _compute_smooth_vertex_normals(pos, tris)

    # Knee bend geometry constants (pelvis/thigh-origin local):
    # At pitch = 90°, the thigh runs from (x, thigh_origin_y, 0) to (x, thigh_origin_y, thigh_len).
    # Kneecap front sits at z = thigh_len + r_f_knee; seat rests around y = thigh_origin_y - seat_depth.
    seat_depth = max(r_b_upper + 0.012 * s, 0.096 * s)
    lap_clear = 0.018 * s  # Clean fabric clearance above thighs/under-shorts
    knee_clear = 0.026 * s  # Clean drape clearance past kneecap & shins
    s_knee_bend_start = max(0.20 * s, thigh_len - 0.012 * s)
    s_knee_arc = 0.105 * s  # Arc length spent rounding smoothly over the front of the knee

    morphs: list[dict[str, Any]] = []

    for frame in (1, 2, 3):
        stop = frame / 3.0
        pitch = frame * math.pi / 6.0  # 30°, 60°, 90°
        sin_p = math.sin(pitch)
        cos_p = math.cos(pitch)

        # Unit vectors in YZ plane for thigh axis and upward-front thigh normal:
        # at pitch=0: along=(0, -1, 0), up_f=(0, 0, 1)
        # at pitch=90°: along=(0, 0, 1), up_f=(0, 1, 0)
        along_y = -cos_p
        along_z = sin_p
        up_y = sin_p
        up_z = cos_p

        posed = pos.copy()

        for local_i, vi in enumerate(skirt_idx):
            x0, y0, z0 = float(pos[vi, 0]), float(pos[vi, 1]), float(pos[vi, 2])
            dist = max(0.0, y_waist - y0)
            if dist <= 1e-5:
                continue

            # Waist pinning transition: smoothly release over top ~7.5 cm below waist
            # and also respect vertex's actual skirt mobility weight (w_sf + w_sb) so the
            # waistband stays 100% locked with zero seam crease.
            w_mob = float(w_skirt[vi])
            waist_blend = _smoothstep(0.0, 0.075 * s, dist) * _smoothstep(0.02, 0.35, w_mob)
            if waist_blend <= 1e-5:
                continue

            az = float(az_all[local_i])
            ca = math.cos(az)  # +1 front, 0 side, -1 back
            sa = math.sin(az)  # +1 left, -1 right
            front = _smoothstep(-0.52, 0.50, ca)
            side_amt = (abs(sa) ** 2.2)

            # Local pleat/lining offset (keep inner lining strictly ~4.5 mm inside outer surface)
            lining_shift = -0.0045 * s if is_inner_lining[local_i] else 0.0
            pleat_off = float(dr_local[local_i]) * (0.45 if is_inner_lining[local_i] else 0.65) + lining_shift

            # --- 1. FRONT / LAP / KNEE-DROP CURVE (in thigh_origin_y local frame) ---
            # Fabric length `dist` runs along top of thigh up to the knee, then rounds over the
            # kneecap and hangs down past the knee in front of the shins!
            t_th = _clamp01(dist / max(1e-4, thigh_len))
            r_top = (r_f_upper * (1.0 - t_th) + r_f_knee * t_th) + lap_clear
            # Slight dome across twin thighs + gentle side drop around outer thighs
            side_drop = side_amt * 0.028 * s
            # Gravity relaxation near the free hem of short/medium skirts so the front edge rests
            # flush on the thighs / gently rounds onto the knee rather than jutting out like a shelf!
            is_short_or_mid = skirt_len < (thigh_len + 0.06 * s)
            hem_frac = _clamp01(dist / max(1e-4, skirt_len))
            hem_relax = 0.0
            if is_short_or_mid:
                hem_relax = 0.014 * s * _smoothstep(0.55, 1.0, hem_frac) * sin_p
            lap_h = r_top - side_drop - hem_relax + pleat_off * 0.50

            # Start the smooth knee wrap slightly earlier on knee-length skirts (~thigh_len)
            # so their free hem rounds gracefully down onto the kneecap instead of sticking out flat!
            eff_knee_start = s_knee_bend_start
            if is_short_or_mid and skirt_len > 0.72 * thigh_len:
                eff_knee_start = min(s_knee_bend_start, skirt_len - 0.085 * s)

            if dist <= eff_knee_start:
                # Riding smoothly along the upper thigh / lap
                p_f_y = thigh_origin_y + along_y * dist + up_y * lap_h
                p_f_z = along_z * dist + up_z * lap_h
            elif dist <= eff_knee_start + s_knee_arc:
                # Quadratic Bezier arc rounding smoothly over the kneecap
                u_arc = (dist - eff_knee_start) / s_knee_arc
                # P0: end of straight lap
                p0_y = thigh_origin_y + along_y * eff_knee_start + up_y * lap_h
                p0_z = along_z * eff_knee_start + up_z * lap_h
                # P1: kneecap corner just past knee axis (keeps full height right over kneecap crest!)
                if is_short_or_mid:
                    # Knee-length hem drapes gently downward onto the thigh/knee front
                    corner_z = along_z * (eff_knee_start + 0.055 * s) + up_z * (lap_h * 0.85)
                    corner_y = thigh_origin_y + along_y * (eff_knee_start + 0.045 * s) + up_y * (lap_h * 0.72)
                    hang_z = along_z * (eff_knee_start + 0.082 * s) + up_z * (lap_h * 0.25) + pleat_off * 0.45
                    hang_y = thigh_origin_y + along_y * (eff_knee_start + 0.045 * s) + up_y * (lap_h * 0.15) - 0.032 * s * sin_p
                else:
                    corner_z = along_z * (thigh_len + r_f_knee * 0.92) + up_z * (r_f_knee + knee_clear * 0.75)
                    corner_y = thigh_origin_y + along_y * (thigh_len + r_f_knee * 0.12) + up_y * (r_f_knee + knee_clear * 0.88 - side_drop)
                    # P2: tangent exit hanging downward in front of shin
                    hang_z = along_z * (thigh_len + r_f_knee + knee_clear) + up_z * (r_f_knee * 0.30) + pleat_off * 0.60
                    hang_y = thigh_origin_y + along_y * thigh_len - 0.025 * s * sin_p - (1.0 - sin_p) * s_knee_arc
                inv_u = 1.0 - u_arc
                p_f_y = inv_u * inv_u * p0_y + 2.0 * inv_u * u_arc * corner_y + u_arc * u_arc * hang_y
                p_f_z = inv_u * inv_u * p0_z + 2.0 * inv_u * u_arc * corner_z + u_arc * u_arc * hang_z
            else:
                # Hanging naturally downward past the knee in front of the shins
                excess = dist - (eff_knee_start + s_knee_arc)
                hang_z0 = along_z * (thigh_len + r_f_knee + knee_clear) + up_z * (r_f_knee * 0.30) + pleat_off * 0.60
                hang_y0 = thigh_origin_y + along_y * thigh_len - 0.025 * s * sin_p - (1.0 - sin_p) * s_knee_arc
                # Gentle natural A-line forward flare as the skirt hangs freely below the knee
                p_f_y = hang_y0 - excess * 0.985
                p_f_z = hang_z0 + excess * (0.10 * sin_p + 0.04)

            # --- 2. BACK / UNDER-SEAT CURVE ---
            # Back fabric eases around the seated glutes and tucks cleanly under the thighs
            # along the bench top (y = thigh_origin_y - seat_depth), then hangs cleanly past the knee!
            back_h = -(seat_depth - 0.008 * s) + pleat_off * 0.35
            if dist <= 0.14 * s:
                # Smooth glute wrap down to bench top
                u_gl = dist / (0.14 * s)
                gl_z = z0 * (1.0 - 0.25 * u_gl * sin_p)
                gl_y = y0 * (1.0 - sin_p) + (y_waist + (thigh_origin_y + back_h - y_waist) * (1.0 - (1.0 - u_gl) ** 2)) * sin_p
                p_b_y = gl_y
                p_b_z = gl_z
            elif dist <= thigh_len + 0.08 * s:
                # Tuck forward along underside of thighs / bench seat
                u_seat = (dist - 0.14 * s) / max(1e-4, thigh_len - 0.06 * s)
                z_start_b = z0 * (1.0 - 0.25 * sin_p)
                z_end_b = along_z * (thigh_len - r_b_knee * 0.55) - up_z * (r_b_knee * 0.45)
                p_b_z = z_start_b + (z_end_b - z_start_b) * u_seat
                p_b_y = thigh_origin_y + back_h + 0.008 * s * u_seat
            else:
                # Free back hem hanging cleanly down behind calves / front of bench
                excess_b = dist - (thigh_len + 0.08 * s)
                z_end_b = along_z * (thigh_len - r_b_knee * 0.55) - up_z * (r_b_knee * 0.45)
                p_b_z = z_end_b - excess_b * 0.06 + pleat_off * 0.45
                p_b_y = thigh_origin_y + back_h + 0.008 * s - excess_b * 0.96

            # Blend front lap curve and back under-seat curve smoothly around the sides
            target_y = p_b_y * (1.0 - front) + p_f_y * front
            target_z = p_b_z * (1.0 - front) + p_f_z * front

            # --- 3. LATERAL WIDTH (X) ---
            # Keep the skirt wide enough across seated thighs/knees (no lateral thigh poke-through)
            # while smoothly tapering from rest hip width and preserving pleats!
            min_seat_half_x = (
                x_leg_upper * (1.0 - t_th) + x_leg_knee * t_th
            ) + 0.022 * s
            cur_abs_x = abs(x0)
            target_abs_x = max(cur_abs_x, min_seat_half_x * abs(sa) + pleat_off * 0.40 * abs(sa))
            # Softly widen slightly around seated hips/thighs when sin_p approaches 1
            x_seated = math.copysign(cur_abs_x + (target_abs_x - cur_abs_x) * sin_p, x0) if abs(x0) > 1e-6 else x0

            # Blend between rest pose and seated pose by pitch sin_p (so 30°/60° are super natural)
            # and waist_blend so waist stays 100% locked!
            # Note: at frame=1 (30°) sin_p=0.50, frame=2 (60°) sin_p=0.866, frame=3 (90°) sin_p=1.0.
            # Front/back curves already use (sin_p, cos_p), so blend smoothly from rest with
            # `pose_mix = _smoothstep(0.0, 0.35, sin_p)` (1.0 for all 3 frames) * waist_blend.
            pose_mix = waist_blend * _smoothstep(0.0, 0.38, sin_p)

            # For shallow frame=1 (30°), keep back hem closer to standing drop so standing-to-sit
            # transition doesn't abruptly snap backward; sin_p handles the smooth glide!
            if frame == 1:
                back_damp = 1.0 - 0.45 * (1.0 - front)
                pose_mix *= back_damp

            new_x = x0 + (x_seated - x0) * pose_mix
            new_y = y0 + (target_y - y0) * pose_mix
            new_z = z0 + (target_z - z0) * pose_mix

            # Safety floor clamp on front lap at 90°: ensure front skirt NEVER dips below
            # thigh top surface + inner lining margin along the thigh span!
            if frame >= 2 and front > 0.35 and 0.04 * s < dist < thigh_len + 0.02 * s:
                s_along_check = max(0.0, new_z)
                if s_along_check <= thigh_len + 0.01 * s:
                    t_c = _clamp01(s_along_check / max(1e-4, thigh_len))
                    r_c = (r_f_upper * (1.0 - t_c) + r_f_knee * t_c)
                    min_lap_y = thigh_origin_y + (r_c + 0.012 * s + lining_shift) * sin_p - side_drop
                    # Blend floor clamp smoothly across front mask so sides don't step
                    f_guard = _smoothstep(0.35, 0.72, front) * waist_blend
                    floor_y = new_y + max(0.0, min_lap_y - new_y) * f_guard
                    new_y = floor_y

            posed[vi, 0] = new_x
            posed[vi, 1] = new_y
            posed[vi, 2] = new_z

        # Recompute smooth vertex normal deltas for moved vertices
        posed_smooth_nrm = _compute_smooth_vertex_normals(posed, tris)
        deltas: dict[int, tuple[tuple[float, float, float], tuple[float, float, float]]] = {}
        for vi in skirt_idx:
            dp = posed[vi] - pos[vi]
            if float(dp[0] * dp[0] + dp[1] * dp[1] + dp[2] * dp[2]) < 1e-10:
                continue
            dn = posed_smooth_nrm[vi] - rest_smooth_nrm[vi]
            deltas[int(vi)] = (
                (float(dp[0]), float(dp[1]), float(dp[2])),
                (float(dn[0]), float(dn[1]), float(dn[2])),
            )

        morphs.append({
            "stop": float(stop),
            "deltas": deltas,
        })

    if not morphs or all(len(m["deltas"]) == 0 for m in morphs):
        return None
    return morphs
