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


def _is_closed_front_skirt(
    pos: np.ndarray,
    si: np.ndarray,
    sw: np.ndarray,
    s: float,
) -> tuple[np.ndarray, np.ndarray, np.ndarray] | None:
    """Identify closed-front skirt vertices weighted to SkirtFront(20)/SkirtBack(21)."""
    w_sf = np.sum(np.where(si == SKIRT_FRONT_BONE, sw, 0.0), axis=1)
    w_sb = np.sum(np.where(si == SKIRT_BACK_BONE, sw, 0.0), axis=1)
    w_skirt = w_sf + w_sb
    non_skirt_mask = (si != 0) & (si != SKIRT_FRONT_BONE) & (si != SKIRT_BACK_BONE)
    w_other = np.sum(np.where(non_skirt_mask, sw, 0.0), axis=1)

    skirt_idx = np.nonzero((w_skirt > 0.001) & (w_other < 0.05))[0]
    if len(skirt_idx) < 48:
        return None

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
    if y_top - y_hem < 0.10 * s:
        return None
    return skirt_idx, w_skirt, w_other


def _blend_skin_pair(
    si_a: tuple[int, int, int, int],
    sw_a: tuple[float, float, float, float],
    si_b: tuple[int, int, int, int],
    sw_b: tuple[float, float, float, float],
) -> tuple[tuple[int, int, int, int], tuple[float, float, float, float]]:
    """Average two 4-bone skin weight entries, keeping the top 4 normalized to 1.0."""
    acc: dict[int, float] = {}
    for bi, w in zip(si_a, sw_a):
        if w > 1e-6:
            acc[int(bi)] = acc.get(int(bi), 0.0) + 0.5 * float(w)
    for bi, w in zip(si_b, sw_b):
        if w > 1e-6:
            acc[int(bi)] = acc.get(int(bi), 0.0) + 0.5 * float(w)
    items = sorted(acc.items(), key=lambda kv: kv[1], reverse=True)[:4]
    total = sum(w for _, w in items)
    if total <= 1e-8:
        return (0, 0, 0, 0), (1.0, 0.0, 0.0, 0.0)
    idx_out = [0, 0, 0, 0]
    w_out = [0.0, 0.0, 0.0, 0.0]
    for k, (bi, w) in enumerate(items):
        idx_out[k] = bi
        w_out[k] = w / total
    return (
        (idx_out[0], idx_out[1], idx_out[2], idx_out[3]),
        (w_out[0], w_out[1], w_out[2], w_out[3]),
    )


def refine_skirt_bend_mesh(
    positions_three: list[tuple[float, float, float]],
    normals_three: list[tuple[float, float, float]],
    uv0_three: list[tuple[float, float]],
    uv1_three: list[tuple[float, float]],
    skin_indices: list[tuple[int, int, int, int]],
    skin_weights: list[tuple[float, float, float, float]],
    triangles: list[tuple[int, int, int]],
    body_def: dict[str, Any],
    max_dy_base: float = 0.044,
    max_passes: int = 2,
    max_total_tris: int = 19200,
) -> dict[str, Any]:
    """Adaptively subdivide tall vertical edges inside the seated knee/bench bend zone on
    closed-front skirts so 90° seated bends stay silky smooth (~30 mm ring spacing) with zero
    T-junctions while staying strictly inside the in-game `< 20,000` triangle crowd budget.

    Returns a dict with refined arrays (or the untouched inputs for non-skirt meshes).
    """
    v_count = len(positions_three)
    if v_count < 64 or not triangles:
        return {
            "positions": positions_three,
            "normals": normals_three,
            "uv0": uv0_three,
            "uv1": uv1_three,
            "skin_indices": skin_indices,
            "skin_weights": skin_weights,
            "triangles": triangles,
            "refined": False,
        }

    bones = body_def["bones"]
    hip_y = float(bones[0]["pos"][1])
    s = hip_y / 0.972
    # Approximate world knee Y from canonical bone hierarchy (Hips -> LeftThigh -> LeftLeg)
    world_y = [0.0] * len(bones)
    for bi, b in enumerate(bones):
        par = int(b["parent"])
        world_y[bi] = float(b["pos"][1]) + (world_y[par] if par >= 0 else 0.0)
    knee_y = world_y[6] if len(world_y) > 6 else (hip_y - 0.44 * s)

    pos_arr = np.asarray(positions_three, dtype=np.float64)
    si_arr = np.asarray(skin_indices, dtype=np.int32)
    sw_arr = np.asarray(skin_weights, dtype=np.float64)
    check = _is_closed_front_skirt(pos_arr, si_arr, sw_arr, s)
    if check is None:
        return {
            "positions": positions_three,
            "normals": normals_three,
            "uv0": uv0_three,
            "uv1": uv1_three,
            "skin_indices": skin_indices,
            "skin_weights": skin_weights,
            "triangles": triangles,
            "refined": False,
        }

    pos_list = list(positions_three)
    nrm_list = list(normals_three)
    uv0_list = list(uv0_three)
    uv1_list = list(uv1_three)
    si_list = list(skin_indices)
    sw_list = list(skin_weights)
    tri_list = list(triangles)
    any_refined = False

    # Seated bend zone spans the knee arc and bench-edge arc (plus any tall >75 mm inner lining).
    # Focus refinement here first so flat waist/lower-hem bands don't burn crowd triangle budget!
    band_tiers = [
        (max_dy_base * s, 0.075 * s, knee_y - 0.14 * s, hip_y - 0.08 * s),
        (0.052 * s, 0.085 * s, knee_y - 0.10 * s, hip_y - 0.14 * s),
        (0.056 * s, 0.095 * s, knee_y - 0.06 * s, hip_y - 0.18 * s),
        (0.058 * s, 0.110 * s, knee_y - 0.05 * s, knee_y + 0.13 * s),
    ]

    for _pass in range(max_passes):
        if len(tri_list) >= max_total_tris:
            break
        n_v = len(pos_list)
        w_sk = [0.0] * n_v
        w_oth = [0.0] * n_v
        for vi in range(n_v):
            si_v = si_list[vi]
            sw_v = sw_list[vi]
            sk = 0.0
            ot = 0.0
            for b, w in zip(si_v, sw_v):
                if b == SKIRT_FRONT_BONE or b == SKIRT_BACK_BONE:
                    sk += w
                elif b != 0:
                    ot += w
            w_sk[vi] = sk
            w_oth[vi] = ot

        # Choose the finest bend band tier that fits cleanly inside `max_total_tris`!
        chosen_edges: set[tuple[int, int]] = set()
        for dy_outer, dy_inner, y_lo, y_hi in band_tiers:
            cand: set[tuple[int, int]] = set()
            for a, b, c in tri_list:
                for u, v in ((a, b), (b, c), (c, a)):
                    key = (u, v) if u < v else (v, u)
                    if key in cand:
                        continue
                    if w_oth[u] >= 0.05 or w_oth[v] >= 0.05:
                        continue
                    if w_sk[u] <= 0.001 and w_sk[v] <= 0.001:
                        continue
                    yu, yv = pos_list[u][1], pos_list[v][1]
                    dy = abs(yu - yv)
                    is_inner = (uv1_list[u][1] >= 0.85 and uv1_list[v][1] >= 0.85)
                    thr = dy_inner if is_inner else dy_outer
                    if dy <= thr:
                        continue
                    y_min_e = yu if yu < yv else yv
                    y_max_e = yv if yu < yv else yu
                    # Always split ultra-tall (> 75mm) lining/panel edges; for normal rings require bend-zone overlap
                    if dy <= 0.075 * s and (y_max_e < y_lo or y_min_e > y_hi):
                        continue
                    cand.add(key)
            if not cand:
                chosen_edges = set()
                break
            # Exact projected triangle count for this candidate split set
            extra_tris = 0
            for a, b, c in tri_list:
                n_sp = (
                    (((a, b) if a < b else (b, a)) in cand)
                    + (((b, c) if b < c else (c, b)) in cand)
                    + (((c, a) if c < a else (a, c)) in cand)
                )
                extra_tris += n_sp
            if len(tri_list) + extra_tris <= max_total_tris:
                chosen_edges = cand
                break

        if not chosen_edges:
            break

        edge_mid: dict[tuple[int, int], int] = {}
        for u, v in chosen_edges:
            pu, pv = pos_list[u], pos_list[v]
            nu, nv = nrm_list[u], nrm_list[v]
            nx, ny, nz = nu[0] + nv[0], nu[1] + nv[1], nu[2] + nv[2]
            nl = math.sqrt(nx * nx + ny * ny + nz * nz)
            if nl > 1e-8:
                nx, ny, nz = nx / nl, ny / nl, nz / nl
            else:
                nx, ny, nz = 0.0, 0.0, 1.0
            idx_new = len(pos_list)
            pos_list.append((0.5 * (pu[0] + pv[0]), 0.5 * (pu[1] + pv[1]), 0.5 * (pu[2] + pv[2])))
            nrm_list.append((nx, ny, nz))
            u0, v0 = uv0_list[u]
            u1, v1 = uv0_list[v]
            uv0_list.append((0.5 * (u0 + u1), 0.5 * (v0 + v1)))
            t0, q0 = uv1_list[u]
            t1, q1 = uv1_list[v]
            uv1_list.append((0.5 * (t0 + t1), 0.5 * (q0 + q1)))
            nsi, nsw = _blend_skin_pair(si_list[u], sw_list[u], si_list[v], sw_list[v])
            si_list.append(nsi)
            sw_list.append(nsw)
            edge_mid[(u, v)] = idx_new

        any_refined = True

        def _get_mid(u: int, v: int) -> int | None:
            return edge_mid.get((u, v) if u < v else (v, u))

        def _dist2(u: int, v: int) -> float:
            pu, pv = pos_list[u], pos_list[v]
            dx, dy, dz = pu[0] - pv[0], pu[1] - pv[1], pu[2] - pv[2]
            return dx * dx + dy * dy + dz * dz

        new_tris: list[tuple[int, int, int]] = []
        for a, b, c in tri_list:
            mab = _get_mid(a, b)
            mbc = _get_mid(b, c)
            mca = _get_mid(c, a)
            n_sp = (mab is not None) + (mbc is not None) + (mca is not None)
            if n_sp == 0:
                new_tris.append((a, b, c))
            elif n_sp == 1:
                if mab is not None:
                    new_tris.append((a, mab, c))
                    new_tris.append((mab, b, c))
                elif mbc is not None:
                    new_tris.append((a, b, mbc))
                    new_tris.append((a, mbc, c))
                else:
                    new_tris.append((a, b, mca))
                    new_tris.append((mca, b, c))
            elif n_sp == 2:
                # Rotate vertices so unsplit edge is (v1, v2) and split edges are (v0, v1) & (v0, v2)
                if mbc is None:
                    v0, v1, v2, m1, m2 = a, b, c, mab, mca
                elif mca is None:
                    v0, v1, v2, m1, m2 = b, c, a, mbc, mab
                else:
                    v0, v1, v2, m1, m2 = c, a, b, mca, mbc
                new_tris.append((v0, m1, m2))
                if _dist2(m1, v2) <= _dist2(m2, v1):
                    new_tris.append((m1, v1, v2))
                    new_tris.append((m1, v2, m2))
                else:
                    new_tris.append((m1, v1, m2))
                    new_tris.append((m2, v1, v2))
            else:
                new_tris.append((a, mab, mca))
                new_tris.append((mab, b, mbc))
                new_tris.append((mca, mbc, c))
                new_tris.append((mab, mbc, mca))

        tri_list = new_tris

    return {
        "positions": pos_list,
        "normals": nrm_list,
        "uv0": uv0_list,
        "uv1": uv1_list,
        "skin_indices": si_list,
        "skin_weights": sw_list,
        "triangles": tri_list,
        "refined": any_refined,
    }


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
    check = _is_closed_front_skirt(pos, si, sw, s)
    if check is None:
        return None
    skirt_idx, w_skirt, _w_other = check
    sk_pos = pos[skirt_idx]

    y_hem = float(np.min(sk_pos[:, 1]))
    y_top = float(np.max(sk_pos[:, 1]))
    skirt_len = y_top - y_hem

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

    # Knee & bench-edge bend geometry constants (pelvis/thigh-origin local):
    # At pitch = 90°, the thigh runs from (x, thigh_origin_y, 0) to (x, thigh_origin_y, thigh_len).
    # Both the front knee wrap and the back bench-lip drop use generous C1 quadratic Bezier arcs
    # aligned in `dist` so front, sides, and back roll smoothly with zero 90° L-notches!
    seat_depth = max(r_b_upper + 0.012 * s, 0.096 * s)
    lap_clear = max(0.018 * s, 0.0175)  # Clean fabric clearance above thighs/under-shorts (incl. child)
    knee_clear = 0.025 * s  # Clean drape clearance past kneecap & shins
    s_knee_bend_start = max(0.18 * s, thigh_len - 0.042 * s)
    s_knee_arc = 0.148 * s  # Broad smooth arc rounding gracefully over the kneecap
    s_bench_start = max(0.22 * s, thigh_len - 0.018 * s)
    s_bench_arc = 0.138 * s  # Broad C1 fillet rounding smoothly over the front lip of the bench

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
            # Broad smooth elliptical transition from lap top -> rounded outer thigh -> bench seat
            front = _smoothstep(-0.68, 0.68, ca)
            side_amt = (abs(sa) ** 1.70)

            # Local pleat/lining offset (keep inner lining strictly ~4.5 mm inside outer surface)
            lining_shift = -0.0045 * s if is_inner_lining[local_i] else 0.0
            pleat_off = float(dr_local[local_i]) * (0.45 if is_inner_lining[local_i] else 0.72) + lining_shift

            # --- 1. FRONT / LAP / KNEE-DROP CURVE (C1 smooth Bezier in thigh_origin_y local frame) ---
            t_th = _clamp01(dist / max(1e-4, thigh_len))
            r_top = (r_f_upper * (1.0 - t_th) + r_f_knee * t_th) + lap_clear
            # Smooth rounded drape over outer thighs + subtle organic valley between twin thighs
            side_drop = side_amt * 0.028 * s
            center_dip = (
                0.0040 * s
                * math.exp(-((x0 / max(1e-4, 0.052 * s)) ** 2))
                * sin_p
                * _smoothstep(0.08 * s, 0.24 * s, dist)
                * (1.0 - _smoothstep(thigh_len - 0.06 * s, thigh_len + 0.08 * s, dist))
            )
            # Gravity relaxation near the free hem of short/medium skirts so the front edge rests
            # flush on the thighs / gently rounds onto the knee rather than jutting out like a shelf!
            is_short_or_mid = skirt_len < (thigh_len + 0.06 * s)
            hem_frac = _clamp01(dist / max(1e-4, skirt_len))
            hem_relax = 0.0
            if is_short_or_mid:
                hem_relax = 0.015 * s * _smoothstep(0.55, 1.0, hem_frac) * sin_p
            lap_h = r_top - side_drop - center_dip - hem_relax

            eff_knee_start = s_knee_bend_start
            if is_short_or_mid and skirt_len > 0.72 * thigh_len:
                eff_knee_start = min(s_knee_bend_start, skirt_len - 0.095 * s)

            # Precompute front knee Bezier endpoints & tangents
            p0_f_y = thigh_origin_y + along_y * eff_knee_start + up_y * lap_h
            p0_f_z = along_z * eff_knee_start + up_z * lap_h
            if is_short_or_mid:
                c_f_z = along_z * (eff_knee_start + 0.062 * s) + up_z * (lap_h * 0.86)
                c_f_y = thigh_origin_y + along_y * (eff_knee_start + 0.050 * s) + up_y * (lap_h * 0.74)
                h_f_z = along_z * (eff_knee_start + 0.094 * s) + up_z * (lap_h * 0.24)
                h_f_y = thigh_origin_y + along_y * (eff_knee_start + 0.052 * s) + up_y * (lap_h * 0.14) - 0.036 * s * sin_p
            else:
                # C1 corner control point lies cleanly along thigh top crest -> vertical shin hang
                c_f_z = along_z * (thigh_len + r_f_knee + knee_clear * 0.85) + up_z * (r_f_knee + knee_clear * 0.72)
                c_f_y = thigh_origin_y + along_y * (thigh_len + r_f_knee * 0.08) + up_y * (lap_h * 0.94)
                h_f_z = along_z * (thigh_len + r_f_knee + knee_clear) + up_z * (r_f_knee * 0.26)
                h_f_y = thigh_origin_y + along_y * thigh_len - 0.048 * s * sin_p - (1.0 - sin_p) * s_knee_arc

            if dist <= eff_knee_start:
                p_f_y = thigh_origin_y + along_y * dist + up_y * lap_h
                p_f_z = along_z * dist + up_z * lap_h
                nf_y, nf_z = up_y, up_z
            elif dist <= eff_knee_start + s_knee_arc:
                u_arc = (dist - eff_knee_start) / s_knee_arc
                inv_u = 1.0 - u_arc
                p_f_y = inv_u * inv_u * p0_f_y + 2.0 * inv_u * u_arc * c_f_y + u_arc * u_arc * h_f_y
                p_f_z = inv_u * inv_u * p0_f_z + 2.0 * inv_u * u_arc * c_f_z + u_arc * u_arc * h_f_z
                # Local outward normal along the Bezier curve so pleats stay crisp across the 90° bend!
                ty = 2.0 * inv_u * (c_f_y - p0_f_y) + 2.0 * u_arc * (h_f_y - c_f_y)
                tz = 2.0 * inv_u * (c_f_z - p0_f_z) + 2.0 * u_arc * (h_f_z - c_f_z)
                tl = math.hypot(ty, tz)
                if tl > 1e-6:
                    # Outward normal = (+tz, -ty) / tl (points +Y on lap, +Z on downward shin hang)
                    nf_y, nf_z = tz / tl, -ty / tl
                else:
                    nf_y, nf_z = up_y, up_z
            else:
                excess = dist - (eff_knee_start + s_knee_arc)
                # Gentle natural A-line forward flare as the skirt hangs freely below the knee
                p_f_y = h_f_y - excess * 0.985
                p_f_z = h_f_z + excess * (0.10 * sin_p + 0.04)
                nf_y, nf_z = 0.10 * sin_p, 0.995

            p_f_y += pleat_off * 0.58 * nf_y
            p_f_z += pleat_off * 0.58 * nf_z

            # --- 2. BACK / UNDER-SEAT / ROUNDED BENCH-LIP CURVE (Zero 90° L-Notch!) ---
            # 4 C1-continuous stages: smooth glute wrap -> flat bench seat -> rounded Bezier lip -> calf hang
            back_h = -(seat_depth - 0.008 * s)
            z_start_b = z0 * (1.0 - 0.22 * sin_p)
            z_lip_b = along_z * (thigh_len - r_b_knee * 0.25) - up_z * (r_b_knee * 0.30)
            y_seat_start = thigh_origin_y + back_h
            y_seat_lip = thigh_origin_y + back_h + 0.008 * s
            # Bench-lip Bezier control points (tangent-matched horizontal bench -> vertical hang)
            b_u_start = max(0.0, (s_bench_start - 0.16 * s) / max(1e-4, s_bench_start - 0.16 * s + 0.04 * s))
            p0_b_z = z_start_b + (z_lip_b - z_start_b) * (0.78 if s_bench_start > 0.16 * s else 0.5)
            p0_b_y = y_seat_start + 0.006 * s * b_u_start
            c_b_z = z_lip_b + 0.014 * s * sin_p
            c_b_y = y_seat_lip
            h_b_z = z_lip_b + 0.008 * s * sin_p
            h_b_y = y_seat_lip - 0.048 * s * sin_p - (1.0 - sin_p) * s_bench_arc

            if dist <= 0.16 * s:
                # Smooth C1 glute wrap down onto bench top (cubic ease-out into horizontal tangent)
                u_gl = dist / (0.16 * s)
                ease_gl = 1.0 - ((1.0 - u_gl) ** 2.4)
                p_b_z = z0 * (1.0 - 0.22 * u_gl * sin_p)
                p_b_y = y0 * (1.0 - sin_p) + (y_waist + (y_seat_start - y_waist) * ease_gl) * sin_p
                nb_y, nb_z = -0.55 * sin_p, -0.83
            elif dist <= s_bench_start:
                # Glide smoothly forward along bench surface under thighs
                u_seat = (dist - 0.16 * s) / max(1e-4, s_bench_start - 0.16 * s)
                p_b_z = z_start_b + (p0_b_z - z_start_b) * u_seat
                p_b_y = y_seat_start + (p0_b_y - y_seat_start) * u_seat
                nb_y, nb_z = -1.0, 0.0
            elif dist <= s_bench_start + s_bench_arc:
                # C1 quadratic Bezier fillet rounding organically over the front edge of the bench!
                u_b = (dist - s_bench_start) / s_bench_arc
                inv_b = 1.0 - u_b
                p_b_z = inv_b * inv_b * p0_b_z + 2.0 * inv_b * u_b * c_b_z + u_b * u_b * h_b_z
                p_b_y = inv_b * inv_b * p0_b_y + 2.0 * inv_b * u_b * c_b_y + u_b * u_b * h_b_y
                nb_y = -(1.0 - u_b)
                nb_z = -u_b
                nbl = math.hypot(nb_y, nb_z)
                if nbl > 1e-6:
                    nb_y, nb_z = nb_y / nbl, nb_z / nbl
            else:
                # Free back hem hanging cleanly down behind calves / front of bench (level with front hem)
                excess_b = dist - (s_bench_start + s_bench_arc)
                p_b_z = h_b_z - excess_b * 0.04
                p_b_y = h_b_y - excess_b * 0.68
                nb_y, nb_z = -0.05, -0.998

            p_b_y += pleat_off * 0.42 * nb_y
            p_b_z += pleat_off * 0.42 * nb_z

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
            target_abs_x = max(cur_abs_x, min_seat_half_x * abs(sa) + pleat_off * 0.48 * abs(sa))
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

            # Safety floor clamp on front lap at 60°/90°: ensure front skirt NEVER dips below
            # thigh top surface + inner lining margin along the thigh span (including small child bodies)!
            if frame >= 2 and front > 0.30 and 0.04 * s < dist < thigh_len + 0.03 * s:
                s_along_check = max(0.0, new_z)
                if s_along_check <= thigh_len + 0.02 * s:
                    t_c = _clamp01(s_along_check / max(1e-4, thigh_len))
                    r_c = (r_f_upper * (1.0 - t_c) + r_f_knee * t_c)
                    min_lap_y = thigh_origin_y + (r_c + max(0.015 * s, 0.014) + lining_shift) * sin_p - side_drop * 0.80
                    # Blend floor clamp smoothly across front mask so sides don't step
                    f_guard = _smoothstep(0.30, 0.68, front) * waist_blend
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
