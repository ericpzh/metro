"""Universal hand & wrist mesh cleanup for exported Blender Phase 2/3 outfits & staff uniforms.

Fixes two structural artifacts inherited from legacy MannequinBody culling & separate palm geometry:
1. Distal palm overhang (`Comp 5` palm box weighted 100% Wrist extending 8-25 mm past the finger
   MCP pivots): smoothly tucks overhanging distal palm vertices back onto the rounded MCP knuckle
   arch and blends their skin weights (`Wrist <-> adjacent MCP finger bones`) over the last 18 mm
   so the back of the hand curves smoothly with curled fingers (handbag/purse grip, reaching,
   typing) with zero rigid flat-cut palm flap sticking past the knuckles.
2. Jagged sawtooth wrist boundary spikes on short-sleeve outfits where `BaseSkin` deleted
   `Forearm` faces by majority-vote while an overlapping `BareArm` tube covers the wrist:
   removes the jagged `BaseSkin` spike faces poking above the wrist joint into `BareArm`, tucks
   the remaining clean `BaseSkin` wrist rim snugly inside `BareArm` with suppressed outline, and
   synchronizes `(Forearm, Wrist)` blend weights smoothly across the wrist joint so bare arms and
   hands bend as one unbroken surface with zero sawtooth tearing.
"""

from __future__ import annotations

import math
from collections import defaultdict
from typing import Any

import numpy as np


def _clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def _smoothstep(e0: float, e1: float, x: float) -> float:
    if abs(e1 - e0) < 1e-8:
        return 0.0
    t = _clamp01((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def _compute_world_bones(body_def: dict[str, Any]) -> list[np.ndarray]:
    bones = body_def["bones"]
    bw: list[np.ndarray] = [np.zeros(3, dtype=np.float64)] * len(bones)
    for i, b in enumerate(bones):
        p = np.asarray(b["pos"], dtype=np.float64)
        par = int(b["parent"])
        bw[i] = p if par < 0 else (bw[par] + p)
    return bw


def _set_weights_dict(w_map: dict[int, float]) -> tuple[tuple[int, int, int, int], tuple[float, float, float, float]]:
    items = sorted(((bi, w) for bi, w in w_map.items() if w > 1e-6), key=lambda kv: kv[1], reverse=True)[:4]
    total = sum(w for _, w in items)
    if total <= 1e-8:
        return (0, 0, 0, 0), (1.0, 0.0, 0.0, 0.0)
    bi_out = [0, 0, 0, 0]
    bw_out = [0.0, 0.0, 0.0, 0.0]
    for k, (bi, w) in enumerate(items):
        bi_out[k] = int(bi)
        bw_out[k] = float(w / total)
    return (
        (bi_out[0], bi_out[1], bi_out[2], bi_out[3]),
        (bw_out[0], bw_out[1], bw_out[2], bw_out[3]),
    )


def fix_hand_palm_and_wrist(
    positions_three: list[tuple[float, float, float]],
    normals_three: list[tuple[float, float, float]],
    uv0_three: list[tuple[float, float]],
    uv1_three: list[tuple[float, float]],
    skin_indices: list[tuple[int, int, int, int]],
    skin_weights: list[tuple[float, float, float, float]],
    triangles: list[tuple[int, int, int]],
    body_def: dict[str, Any],
) -> dict[str, Any]:
    """Fix distal palm overhang/knuckle weights and jagged short-sleeve wrist cuts."""
    vc = len(positions_three)
    if vc < 32 or not triangles:
        return {
            "positions": positions_three,
            "normals": normals_three,
            "uv0": uv0_three,
            "uv1": uv1_three,
            "skin_indices": skin_indices,
            "skin_weights": skin_weights,
            "triangles": triangles,
        }

    bw = _compute_world_bones(body_def)
    hip_y = float(bw[0][1])
    s = hip_y / 0.972

    pos = np.asarray(positions_three, dtype=np.float64).copy()
    nrm = np.asarray(normals_three, dtype=np.float64).copy()
    uv0 = np.asarray(uv0_three, dtype=np.float64).copy()
    uv1 = np.asarray(uv1_three, dtype=np.float64).copy()
    si_list = list(skin_indices)
    sw_list = list(skin_weights)
    tri_list = list(triangles)

    # -------------------------------------------------------------------------
    # 1. Fix distal palm overhang & smooth Wrist -> MCP knuckle weights (Left & Right)
    # -------------------------------------------------------------------------
    sides = [
        # (side_sign, fore_idx, wrist_idx, finger_mcp_indices, finger_range)
        (1, 12, 13, (24, 27, 30, 33), range(22, 36)),
        (-1, 16, 17, (38, 41, 44, 47), range(36, 50)),
    ]

    for side_sgn, fore_idx, wrist_idx, mcp_bones, finger_range in sides:
        w_pos = bw[wrist_idx]
        f_pos = bw[fore_idx]
        hand_scale = float(np.linalg.norm(bw[mcp_bones[1]] - w_pos)) / 0.0742

        # Finger extension unit vector along proximal index phalanx
        along_vec = bw[mcp_bones[0] + 1] - bw[mcp_bones[0]]
        along_len = float(np.linalg.norm(along_vec))
        if along_len < 1e-6:
            continue
        along = along_vec / along_len

        mcps = [bw[bi] for bi in mcp_bones]
        # Across vector from Index MCP -> Little MCP
        acc_vec = mcps[3] - mcps[0]
        acc_len = float(np.linalg.norm(acc_vec))
        if acc_len < 1e-6:
            continue
        acc_dir = acc_vec / acc_len
        mcp_u = [float(np.dot(m - mcps[0], acc_dir)) for m in mcps]

        # Palm-inward normal pointing from back of hand toward palm face; dorsal = -palm_in
        axis_curl = acc_dir * side_sgn
        palm_in = np.cross(axis_curl, along)
        pi_len = float(np.linalg.norm(palm_in))
        palm_in = (palm_in / pi_len) if pi_len > 1e-6 else np.array([-side_sgn, 0.0, 0.0])
        dorsal = -palm_in

        finger_set = set(finger_range)

        # Measure each finger root's exact dorsal & palmar half-thickness right at its MCP joint
        # so the distal palm tapers flush onto the finger tubes with zero dorsal/palmar step-off!
        r_dorsal: list[float] = []
        r_palmar: list[float] = []
        for k, bi in enumerate(mcp_bones):
            d_list: list[float] = []
            p_list: list[float] = []
            for vi in range(vc):
                w_bi = sum(w for b, w in zip(si_list[vi], sw_list[vi]) if b == bi)
                if w_bi < 0.40:
                    continue
                rel_m = pos[vi] - mcps[k]
                if abs(float(np.dot(rel_m, along))) <= 0.015 * hand_scale:
                    d_list.append(float(np.dot(rel_m, dorsal)))
                    p_list.append(float(np.dot(rel_m, palm_in)))
            r_dorsal.append(float(np.percentile(d_list, 95)) if len(d_list) >= 4 else 0.0075 * hand_scale)
            r_palmar.append(float(np.percentile(p_list, 95)) if len(p_list) >= 4 else 0.0075 * hand_scale)

        for vi in range(vc):
            si_v = si_list[vi]
            sw_v = sw_list[vi]
            w_wr = 0.0
            w_fg = 0.0
            for b, w in zip(si_v, sw_v):
                if b == wrist_idx:
                    w_wr += w
                elif b in finger_set:
                    w_fg += w
            # Target ONLY pure-Wrist palm vertices (excludes wrist cuff & finger tubes)
            if w_wr < 0.85 or w_fg > 0.05:
                continue
            rel = pos[vi] - w_pos
            if float(np.linalg.norm(rel)) > 0.11 * hand_scale:
                continue
            s_from_wrist = float(np.dot(rel, along))
            if s_from_wrist < 0.018 * hand_scale:
                continue

            # Project onto the 4-finger MCP knuckle curve
            u_val = float(np.dot(pos[vi] - mcps[0], acc_dir))
            if u_val <= mcp_u[0]:
                k0, k1, frac = 0, 1, 0.0
            elif u_val >= mcp_u[3]:
                k0, k1, frac = 2, 3, 1.0
            else:
                k0 = 0
                for k in range(3):
                    if u_val <= mcp_u[k + 1]:
                        k0 = k
                        break
                k1 = k0 + 1
                span = max(1e-6, mcp_u[k1] - mcp_u[k0])
                frac = _clamp01((u_val - mcp_u[k0]) / span)

            p_mcp = mcps[k0] * (1.0 - frac) + mcps[k1] * frac
            d_along = float(np.dot(pos[vi] - p_mcp, along))

            # 1a) Eliminate distal overhang past the MCP knuckle line (tucks flat palm box cleanly
            #     onto the rounded MCP knuckle line so no rigid blade sticks out when fingers curl!)
            limit = 0.0010 * hand_scale
            if d_along > limit:
                excess = d_along - limit
                new_d = limit + min(0.0018 * hand_scale, excess * 0.12)
                pull_back = d_along - new_d
                pos[vi] -= along * pull_back
                d_along = new_d

            # 1b) Flush dorsal & palmar thickness taper across the last 22 mm of the palm so the
            #     back/front of the palm meets the 4 finger tubes smoothly with ZERO step-off jump!
            if d_along > -0.022 * hand_scale:
                t_tap = _smoothstep(-0.022 * hand_scale, -0.001 * hand_scale, d_along)
                r_d_tgt = (r_dorsal[k0] * (1.0 - frac) + r_dorsal[k1] * frac) * 0.94
                r_p_tgt = (r_palmar[k0] * (1.0 - frac) + r_palmar[k1] * frac) * 0.94
                d_dor = float(np.dot(pos[vi] - p_mcp, dorsal))
                if d_dor > r_d_tgt:
                    pos[vi] += dorsal * ((r_d_tgt - d_dor) * t_tap)
                elif -d_dor > r_p_tgt:
                    pos[vi] += dorsal * ((-r_p_tgt - d_dor) * t_tap)

            # 1c) Smoothly blend Wrist -> nearest MCP finger bone weights across the last 18 mm
            #     approaching the knuckle line so the back of the palm rolls naturally with grip,
            #     and suppress the hidden tucked end-cap outline so no dark ink line cuts the knuckles!
            blend_start = -0.018 * hand_scale
            blend_end = 0.002 * hand_scale
            if d_along > blend_start:
                t_kn = _smoothstep(blend_start, blend_end, d_along)
                f_w = 0.72 * t_kn
                w_map: dict[int, float] = {wrist_idx: max(0.0, 1.0 - f_w)}
                if f_w > 1e-4:
                    b0, b1 = mcp_bones[k0], mcp_bones[k1]
                    w_map[b0] = w_map.get(b0, 0.0) + f_w * (1.0 - frac)
                    w_map[b1] = w_map.get(b1, 0.0) + f_w * frac
                si_list[vi], sw_list[vi] = _set_weights_dict(w_map)
            if d_along > -0.0025 * hand_scale:
                uv1[vi, 0] = 1.0
                uv1[vi, 1] = 1.0

    # -------------------------------------------------------------------------
    # 2. Remove jagged BaseSkin sawtooth wrist spikes on short-sleeve outfits
    #    where an overlapping BareArm tube (`u > 0.5`) already covers the forearm/wrist!
    # -------------------------------------------------------------------------
    # Build welded geometric edge counts to detect open boundary vertices on BaseSkin (`u <= 0.5`)
    vmap: dict[tuple[int, int, int], int] = {}
    qpos = np.round(pos * 20000.0).astype(np.int64)
    canon = np.zeros(vc, dtype=np.int32)
    for vi in range(vc):
        key = (int(qpos[vi, 0]), int(qpos[vi, 1]), int(qpos[vi, 2]))
        if key not in vmap:
            vmap[key] = vi
        canon[vi] = vmap[key]

    edge_cnt: dict[tuple[int, int], int] = defaultdict(int)
    for a, b, c in tri_list:
        ca, cb, cc = int(canon[a]), int(canon[b]), int(canon[c])
        for u, v in ((ca, cb), (cb, cc), (cc, ca)):
            if u != v:
                edge_cnt[(u, v) if u < v else (v, u)] += 1

    open_canon = {x for (u, v), cnt in edge_cnt.items() if cnt == 1 for x in (u, v)}
    drop_tris: set[int] = set()

    for side_sgn, fore_idx, wrist_idx, _mcp_bones, _finger_range in sides:
        w_pos = bw[wrist_idx]
        f_pos = bw[fore_idx]
        arm_vec = w_pos - f_pos
        arm_len = float(np.linalg.norm(arm_vec))
        if arm_len < 1e-5:
            continue
        arm_axis = arm_vec / arm_len  # negative = toward elbow, positive = into hand

        # Only trigger jagged wrist-spike cleanup when BaseSkin actually ENDS at the wrist
        # (short-sleeve outfits that culled Forearm: bs_min_al > -22 mm/s) rather than long-sleeve
        # outfits whose BaseSkin forearm stub extends 30+ mm deep inside the sleeve cuff!
        bs_all_al = [
            float(np.dot(pos[vi] - w_pos, arm_axis))
            for vi in range(vc)
            if uv0[vi, 0] <= 0.50
            and float(np.linalg.norm(pos[vi] - w_pos)) < 0.055 * s
            and sum(w for b, w in zip(si_list[vi], sw_list[vi]) if b in (fore_idx, wrist_idx)) >= 0.65
        ]
        if not bs_all_al or min(bs_all_al) <= -0.022 * s:
            continue

        # Check whether a separate skin-tight BareArm mesh (`u > 0.5`) actually extends PAST
        # the wrist joint into the hand (al > +2.8 mm/s, with skin-tight inner/end radius < 17.5 mm/s).
        # Long-sleeve cuffs stop at/above the wrist (`al <= +1.1 mm/s`) with `r_min >= 18 mm/s`,
        # so they are NEVER mistaken for bare arms!
        bare_near = []
        r_min_u5 = 1e9
        for vi in range(vc):
            if uv0[vi, 0] <= 0.50:
                continue
            d = pos[vi] - w_pos
            if float(np.linalg.norm(d)) < 0.045 * s:
                al = float(np.dot(d, arm_axis))
                rad = float(np.linalg.norm(d - arm_axis * al))
                w_wf = sum(w for b, w in zip(si_list[vi], sw_list[vi]) if b in (fore_idx, wrist_idx))
                if w_wf > 0.70 and -0.025 * s < al < 0.025 * s:
                    if rad < r_min_u5:
                        r_min_u5 = rad
                    if rad < 0.024 * s:
                        bare_near.append((vi, al))

        bare_at_wrist = [vi for vi, al in bare_near if al > 0.0028 * s]
        if len(bare_at_wrist) < 8 or r_min_u5 > 0.0175 * s:
            continue

        # Check if BaseSkin (`u <= 0.5`) has jagged open boundary spikes extending up into Forearm (`al < -0.003*s`)
        spike_verts: set[int] = set()
        bs_wrist_verts: list[tuple[int, float]] = []
        for vi in range(vc):
            if uv0[vi, 0] > 0.50:
                continue
            d = pos[vi] - w_pos
            if float(np.linalg.norm(d)) > 0.045 * s:
                continue
            al = float(np.dot(d, arm_axis))
            w_f = sum(w for b, w in zip(si_list[vi], sw_list[vi]) if b == fore_idx)
            w_w = sum(w for b, w in zip(si_list[vi], sw_list[vi]) if b == wrist_idx)
            if w_f + w_w < 0.65:
                continue
            bs_wrist_verts.append((vi, al))
            if int(canon[vi]) in open_canon and al < -0.002 * s and w_f > 0.40:
                spike_verts.add(vi)

        if not spike_verts:
            continue

        # 2a) Drop any BaseSkin triangle that contains a protruding sawtooth Forearm spike vertex!
        for ti, (a, b, c) in enumerate(tri_list):
            if a in spike_verts or b in spike_verts or c in spike_verts:
                drop_tris.add(ti)

        # 2b) Compute the exact BareArm wrist cross-section radius at al in [-0.005*s, +0.014*s]
        bare_rads = []
        for vi, al in bare_near:
            if -0.004 * s <= al <= 0.012 * s:
                d = pos[vi] - w_pos
                rad_v = d - arm_axis * al
                bare_rads.append(float(np.linalg.norm(rad_v)))
        bare_r_med = float(np.median(bare_rads)) if bare_rads else (0.0165 * s)

        # 2c) Synchronize (Forearm, Wrist) skin weights across BOTH BaseSkin and BareArm
        #     in the overlap band `al in [-0.018*s, +0.016*s]` so forearm & hand bend together
        #     with ZERO relative shear or step!
        for vi, al in bare_near:
            if -0.022 * s <= al <= 0.018 * s:
                w_wr_new = _smoothstep(-0.016 * s, 0.012 * s, al)
                si_list[vi], sw_list[vi] = _set_weights_dict({fore_idx: 1.0 - w_wr_new, wrist_idx: w_wr_new})

        # Recompute new BaseSkin open boundary after removing spikes so we can tuck the clean rim
        # 0.8 mm snugly inside BareArm with OutlineTaper suppressed (uv1.y = 1.0)!
        ec2: dict[tuple[int, int], int] = defaultdict(int)
        for ti, (a, b, c) in enumerate(tri_list):
            if ti in drop_tris:
                continue
            ca, cb, cc = int(canon[a]), int(canon[b]), int(canon[c])
            for u, v in ((ca, cb), (cb, cc), (cc, ca)):
                if u != v:
                    ec2[(u, v) if u < v else (v, u)] += 1
        new_open_canon = {x for (u, v), cnt in ec2.items() if cnt == 1 for x in (u, v)}

        for vi, al in bs_wrist_verts:
            if vi in spike_verts:
                continue
            if -0.016 * s <= al <= 0.018 * s:
                w_wr_new = _smoothstep(-0.016 * s, 0.012 * s, al)
                si_list[vi], sw_list[vi] = _set_weights_dict({fore_idx: 1.0 - w_wr_new, wrist_idx: w_wr_new})
                if int(canon[vi]) in new_open_canon and al < 0.012 * s:
                    d = pos[vi] - w_pos
                    rad_v = d - arm_axis * al
                    r_cur = float(np.linalg.norm(rad_v))
                    target_r = min(r_cur, bare_r_med - 0.0010 * s)
                    if r_cur > 1e-6 and target_r < r_cur:
                        pos[vi] = w_pos + arm_axis * al + rad_v * (target_r / r_cur)
                    uv1[vi, 0] = 1.0
                    uv1[vi, 1] = 1.0

    if drop_tris:
        tri_list = [t for ti, t in enumerate(tri_list) if ti not in drop_tris]

    return {
        "positions": [(float(p[0]), float(p[1]), float(p[2])) for p in pos],
        "normals": [(float(n[0]), float(n[1]), float(n[2])) for n in nrm],
        "uv0": [(float(u[0]), float(u[1])) for u in uv0],
        "uv1": [(float(u[0]), float(u[1])) for u in uv1],
        "skin_indices": si_list,
        "skin_weights": sw_list,
        "triangles": tri_list,
    }


def _blender_arm_palm_component_verts(obj, wrist_bone_name: str, wrist_head) -> set[int]:
    """Return vertex indices belonging to the connected wrist+palm (+optional forearm) component
    on `obj`, excluding separate finger tubes (`LeftIndex`..`LeftThumb`)."""
    vg = {g.index: g.name for g in obj.vertex_groups}
    side_prefix = "Left" if wrist_bone_name.startswith("Left") else "Right"
    finger_prefixes = (
        f"{side_prefix}Thumb", f"{side_prefix}Index", f"{side_prefix}Middle",
        f"{side_prefix}Ring", f"{side_prefix}Little",
    )

    vmap: dict[tuple[int, int, int], int] = {}
    canon: dict[int, int] = {}
    for v in obj.data.vertices:
        k = (round(v.co.x * 10000), round(v.co.y * 10000), round(v.co.z * 10000))
        if k not in vmap:
            vmap[k] = v.index
        canon[v.index] = vmap[k]

    adj: dict[int, set[int]] = defaultdict(set)
    for poly in obj.data.polygons:
        vs = [canon[vi] for vi in poly.vertices]
        for u in vs:
            for w in vs:
                if u != w:
                    adj[u].add(w)

    # Seed from pure wrist palm vertices (zero finger weight, below wrist_head.z + 0.01)
    seeds = set()
    for v in obj.data.vertices:
        w_wr = 0.0
        w_fg = 0.0
        for g in v.groups:
            bn = vg.get(g.group, "")
            if bn == wrist_bone_name:
                w_wr += g.weight
            elif bn.startswith(finger_prefixes):
                w_fg += g.weight
        if w_wr > 0.85 and w_fg < 0.05 and (v.co - wrist_head).length < 0.065:
            seeds.add(canon[v.index])

    if not seeds:
        return set()

    seen = set(seeds)
    q = list(seeds)
    while q:
        cur = q.pop()
        for nb in adj[cur]:
            if nb not in seen:
                seen.add(nb)
                q.append(nb)

    return {v.index for v in obj.data.vertices if canon[v.index] in seen}


def weld_continuous_bare_arms_in_blender(
    outfit_objs: list[Any],
    mannequin_obj: Any,
    arm_obj: Any,
    bone_names: list[str],
) -> list[Any]:
    """Ensure every bare-arm / short-sleeve / sleeveless outfit has a 100% continuous,
    watertight arm->forearm->wrist->palm mesh with ZERO horizontal step or disconnection at
    the wrist:
    - Short-sleeve outfits (`*_BareArm_Left` / `*_BareArm_Right`): replaces disconnected
      `BareArm` tubes + severed `BaseSkin` palm stubs with `MannequinBody`'s unbroken
      `Comp 1` (arm+elbow+forearm+wrist+palm) extended +30 mm cleanly inside the short sleeve.
    - Sleeveless outfits (`*_BareUpperArms`, e.g. `rose-slate-skirt`): trims `BareUpperArms`
      at the lower wrist (below bracelet) and bridges its open loop vertex-for-vertex onto
      `MannequinBody`'s unbroken wrist+palm loop into one single watertight mesh!
    """
    import bmesh
    import bpy
    from mathutils import Vector

    if mannequin_obj is None or arm_obj is None:
        return outfit_objs

    bare_arms = [o for o in outfit_objs if o.type == "MESH" and ("_BareArm_" in o.name)]
    bare_upper = [o for o in outfit_objs if o.type == "MESH" and ("_BareUpperArms" in o.name)]
    if not bare_arms and not bare_upper:
        return outfit_objs

    base_skin = next((o for o in outfit_objs if o.type == "MESH" and o.name.endswith("_BaseSkin")), None)
    if base_skin is None or not base_skin.data.materials:
        return outfit_objs
    mat = base_skin.data.materials[0]

    hip_z = float(arm_obj.data.bones["Hips"].head_local.z)
    s = hip_z / 0.972

    # 0. Sample the outfit's EXACT clean uniform skin UV from its existing BareArm / BareUpperArms
    #    left forearm (away from any right-wrist bracelet, e.g. rose-slate-skirt!) BEFORE trimming
    #    or replacing bare arms. Applying this single clean skin UV across the continuous arm,
    #    bridged wrist, palm, and all 10 fingers guarantees 100% identical skin color with ZERO
    #    baked MannequinBody shadow seam at the wrist or knuckles!
    def _sample_bare_arm_skin_uv() -> tuple[float, float] | None:
        p_wr_l = arm_obj.data.bones["LeftWrist"].head_local
        p_el_l = arm_obj.data.bones["LeftForearm"].head_local
        ax_l = (p_wr_l - p_el_l).normalized()
        src_objs = bare_upper if bare_upper else [
            o for o in bare_arms if "Left" in o.name
        ] or bare_arms
        u_vals: list[float] = []
        v_vals: list[float] = []
        # For sleeveless BareUpperArms, sample right above the wrist cut (`[-45mm, -15mm]`) on
        # the left forearm so the bridged wrist+palm matches the forearm color 1:1; for short-sleeve
        # BareArm, sample the clean mid-forearm (`[-140mm, -20mm]`).
        al_lo = -0.045 * s if bare_upper else -0.140 * s
        al_hi = -0.015 * s if bare_upper else -0.020 * s
        for src in src_objs:
            uv_src = src.data.uv_layers.get("UVMap")
            if uv_src is None:
                continue
            for poly in src.data.polygons:
                for li in poly.loop_indices:
                    v_co = src.data.vertices[src.data.loops[li].vertex_index].co
                    if v_co.x > 0.08:
                        al = float((v_co - p_wr_l).dot(ax_l))
                        if al_lo <= al <= al_hi:
                            u_vals.append(uv_src.data[li].uv.x)
                            v_vals.append(uv_src.data[li].uv.y)
        if u_vals:
            return (float(np.median(u_vals)), float(np.median(v_vals)))
        return None

    skin_uv = _sample_bare_arm_skin_uv()

    # 1. Remove the severed palm-wrist components from BaseSkin (keeping Head & all 10 Fingers!)
    #    and unify all 10 fingers on BaseSkin to `skin_uv` so palm and fingers share the exact
    #    same clean skin tone as the bare forearm!
    bm_bs = bmesh.new()
    bm_bs.from_mesh(base_skin.data)
    bm_bs.verts.ensure_lookup_table()
    drop_bs_verts: set[int] = set()
    for side in ("Left", "Right"):
        pw = arm_obj.data.bones[f"{side}Wrist"].head_local
        drop_bs_verts |= _blender_arm_palm_component_verts(base_skin, f"{side}Wrist", pw)
    if drop_bs_verts:
        drop_faces = [f for f in bm_bs.faces if any(v.index in drop_bs_verts for v in f.verts)]
        bmesh.ops.delete(bm_bs, geom=drop_faces, context="FACES")
        bm_bs.to_mesh(base_skin.data)
        base_skin.data.update()
    bm_bs.free()

    if skin_uv is not None:
        vg_bs = {g.index: g.name for g in base_skin.vertex_groups}
        finger_prefixes = (
            "LeftThumb", "LeftIndex", "LeftMiddle", "LeftRing", "LeftLittle",
            "RightThumb", "RightIndex", "RightMiddle", "RightRing", "RightLittle",
        )
        finger_v_idx = {
            v.index for v in base_skin.data.vertices
            if any(
                vg_bs.get(g.group, "").startswith(finger_prefixes) and g.weight > 0.35
                for g in v.groups
            )
        }
        uv_bs = base_skin.data.uv_layers.get("UVMap")
        if uv_bs is not None and finger_v_idx:
            for poly in base_skin.data.polygons:
                if any(base_skin.data.loops[li].vertex_index in finger_v_idx for li in poly.loop_indices):
                    for li in poly.loop_indices:
                        uv_bs.data[li].uv = skin_uv

    # 2. Extract MannequinBody's unbroken Left & Right Arm+Elbow+Forearm+Wrist+Palm (`Comp 1`)
    man_arm_verts: set[int] = set()
    for side in ("Left", "Right"):
        pw = arm_obj.data.bones[f"{side}Wrist"].head_local
        man_arm_verts |= _blender_arm_palm_component_verts(mannequin_obj, f"{side}Wrist", pw)

    arm_copy = mannequin_obj.copy()
    arm_copy.data = mannequin_obj.data.copy()
    arm_copy.name = "ContinuousMannequinArms"
    arm_copy.hide_viewport = False
    arm_copy.hide_render = False
    arm_copy.data.materials.clear()
    arm_copy.data.materials.append(mat)
    # Use the outfit's clean uniform skin swatch so the welded arm/wrist/palm has ZERO baked
    # MannequinBody directional shadow seam (falls back to left-half BaseSkin UV if unavailable).
    uv0_ac = arm_copy.data.uv_layers.get("UVMap")
    if uv0_ac is not None:
        if skin_uv is not None:
            for item in uv0_ac.data:
                item.uv = skin_uv
        else:
            for item in uv0_ac.data:
                item.uv.x = item.uv.x * 0.5

    bm_ac = bmesh.new()
    bm_ac.from_mesh(arm_copy.data)
    bm_ac.verts.ensure_lookup_table()
    keep_faces = [f for f in bm_ac.faces if all(v.index in man_arm_verts for v in f.verts)]
    del_faces = [f for f in bm_ac.faces if f not in keep_faces]
    bmesh.ops.delete(bm_ac, geom=del_faces, context="FACES")
    loose_v = [v for v in bm_ac.verts if not v.link_faces]
    if loose_v:
        bmesh.ops.delete(bm_ac, geom=loose_v, context="VERTS")
    # Weld MannequinBody's UV-split longitudinal seam vertices (preserving UV loops!) so
    # inverted-hull SOLIDIFY outlines never draw an internal seam line down the bare forearm!
    bmesh.ops.remove_doubles(bm_ac, verts=list(bm_ac.verts), dist=0.0001)
    bm_ac.verts.ensure_lookup_table()
    bm_ac.edges.ensure_lookup_table()

    # =========================================================================
    # CASE A: Short-sleeve outfits (`*_BareArm_Left` / `*_BareArm_Right`)
    # Replace disconnected BareArm tubes with unbroken MannequinBody Comp 1,
    # extruding the flat top open bicep ring +32 mm up along upper arm so it
    # tucks cleanly inside even the shortest short sleeves!
    # =========================================================================
    if bare_arms and not bare_upper:
        uv1_layer = bm_ac.loops.layers.uv.get("OutlineTaper")
        for side in ("Left", "Right"):
            p_sh = arm_obj.data.bones[f"{side}Arm"].head_local
            p_el = arm_obj.data.bones[f"{side}Forearm"].head_local
            p_wr = arm_obj.data.bones[f"{side}Wrist"].head_local
            up_dir = (p_sh - p_el).normalized()
            sgn = 1.0 if side == "Left" else -1.0
            top_edges = [
                e for e in bm_ac.edges
                if len(e.link_faces) == 1
                and (e.verts[0].co.x * sgn > 0.05)
                and (e.verts[0].co.z > p_wr.z + 0.15 * s)
                and (e.verts[1].co.z > p_wr.z + 0.15 * s)
            ]
            if top_edges:
                ext = bmesh.ops.extrude_edge_only(bm_ac, edges=top_edges)
                ext_verts = [g for g in ext["geom"] if isinstance(g, bmesh.types.BMVert)]
                ext_faces = [g for g in ext["geom"] if isinstance(g, bmesh.types.BMFace)]
                # Slightly taper top tucked ring inward so it never pokes through tight sleeves
                c_top = sum((v.co for v in ext_verts), Vector((0, 0, 0))) / max(1, len(ext_verts))
                for v in ext_verts:
                    rad_v = v.co - c_top
                    v.co = c_top + rad_v * 0.90 + up_dir * (0.032 * s)
                if uv1_layer is not None:
                    for f in ext_faces:
                        for loop in f.loops:
                            loop[uv1_layer].uv = (1.0, 0.0)

        for f in bm_ac.faces:
            f.smooth = True
        bm_ac.to_mesh(arm_copy.data)
        bm_ac.free()
        arm_copy.data.update()
        bpy.context.scene.collection.objects.link(arm_copy)

        out_objs = [o for o in outfit_objs if o not in bare_arms]
        out_objs.append(arm_copy)
        return out_objs

    # =========================================================================
    # CASE B: Sleeveless outfits (`*_BareUpperArms`, e.g. `rose-slate-skirt`)
    # Trim BareUpperArms just below wrist joint (preserving upper chest,
    # shoulders, upper arms & painted bracelet!), trim Comp 1 to wrist+palm,
    # and bridge the two wrist loops with `bmesh.ops.bridge_loops` into ONE
    # single watertight shoulder-to-palm mesh!
    # =========================================================================
    bu_obj = bare_upper[0]
    wrist_uv = skin_uv if skin_uv is not None else (0.94, 0.21)

    # Keep ONLY wrist+palm on Comp 1 (`al >= -0.004 * s`)
    cut_faces_ac = []
    for f in bm_ac.faces:
        side = "Left" if f.calc_center_median().x >= 0.0 else "Right"
        p_el = arm_obj.data.bones[f"{side}Forearm"].head_local
        p_wr = arm_obj.data.bones[f"{side}Wrist"].head_local
        ax = (p_wr - p_el).normalized()
        al_min = min((v.co - p_wr).dot(ax) for v in f.verts)
        if al_min < -0.010 * s:
            cut_faces_ac.append(f)
    if cut_faces_ac:
        bmesh.ops.delete(bm_ac, geom=cut_faces_ac, context="FACES")
    loose_v = [v for v in bm_ac.verts if not v.link_faces]
    if loose_v:
        bmesh.ops.delete(bm_ac, geom=loose_v, context="VERTS")
    bm_ac.to_mesh(arm_copy.data)
    bm_ac.free()
    arm_copy.data.update()

    # Trim BareUpperArms below `al = -0.015 * s` (just below the brown right-wrist bracelet!)
    bm_bu = bmesh.new()
    bm_bu.from_mesh(bu_obj.data)
    bm_bu.verts.ensure_lookup_table()
    cut_faces_bu = []
    for f in bm_bu.faces:
        c = f.calc_center_median()
        if c.z > hip_z + 0.10 * s:
            continue
        side = "Left" if c.x >= 0.0 else "Right"
        p_el = arm_obj.data.bones[f"{side}Forearm"].head_local
        p_wr = arm_obj.data.bones[f"{side}Wrist"].head_local
        ax = (p_wr - p_el).normalized()
        al_max = max((v.co - p_wr).dot(ax) for v in f.verts)
        if al_max > -0.014 * s:
            cut_faces_bu.append(f)
    if cut_faces_bu:
        bmesh.ops.delete(bm_bu, geom=cut_faces_bu, context="FACES")
    loose_bu = [v for v in bm_bu.verts if not v.link_faces]
    if loose_bu:
        bmesh.ops.delete(bm_bu, geom=loose_bu, context="VERTS")
    bm_bu.to_mesh(bu_obj.data)
    bm_bu.free()
    bu_obj.data.update()

    # Ensure both objects share all canonical bone vertex groups before joining
    for o_t in (bu_obj, arm_copy):
        existing_vg = {g.name for g in o_t.vertex_groups}
        for bn in bone_names:
            if bn not in existing_vg:
                o_t.vertex_groups.new(name=bn)
    bpy.context.scene.collection.objects.link(arm_copy)

    # Join arm_copy into bu_obj and bridge the two open wrist loops seamlessly!
    bu_obj.hide_viewport = False
    arm_copy.hide_viewport = False
    bpy.ops.object.select_all(action="DESELECT")
    bu_obj.select_set(True)
    arm_copy.select_set(True)
    bpy.context.view_layer.objects.active = bu_obj
    bpy.ops.object.join()

    bm_j = bmesh.new()
    bm_j.from_mesh(bu_obj.data)
    bm_j.verts.ensure_lookup_table()
    bm_j.edges.ensure_lookup_table()
    uv_j = bm_j.loops.layers.uv.get("UVMap")
    uv1_j = bm_j.loops.layers.uv.get("OutlineTaper")

    for side in ("Left", "Right"):
        p_el = arm_obj.data.bones[f"{side}Forearm"].head_local
        p_wr = arm_obj.data.bones[f"{side}Wrist"].head_local
        ax = (p_wr - p_el).normalized()
        sgn = 1.0 if side == "Left" else -1.0
        # Collect the two open boundary edge loops near this wrist (`al in [-30mm, +14mm]`)
        wrist_open_edges = [
            e for e in bm_j.edges
            if len(e.link_faces) == 1
            and (e.verts[0].co.x * sgn > 0.08)
            and -0.032 * s < (e.verts[0].co - p_wr).dot(ax) < 0.015 * s
            and -0.032 * s < (e.verts[1].co - p_wr).dot(ax) < 0.015 * s
            and (e.verts[0].co - p_wr).length < 0.045 * s
        ]
        if len(wrist_open_edges) >= 8:
            # First remove doubles on overlapping UV seam verts along each loop so bridge_loops sees 2 clean rings!
            loop_verts = list({v for e in wrist_open_edges for v in e.verts})
            bmesh.ops.remove_doubles(bm_j, verts=loop_verts, dist=0.0002)
            bm_j.edges.ensure_lookup_table()
            wrist_open_edges = [
                e for e in bm_j.edges
                if len(e.link_faces) == 1
                and (e.verts[0].co.x * sgn > 0.08)
                and -0.032 * s < (e.verts[0].co - p_wr).dot(ax) < 0.015 * s
                and -0.032 * s < (e.verts[1].co - p_wr).dot(ax) < 0.015 * s
                and (e.verts[0].co - p_wr).length < 0.045 * s
            ]
            res = bmesh.ops.bridge_loops(bm_j, edges=wrist_open_edges)
            bridge_verts = set()
            for f in res.get("faces", []):
                f.smooth = True
                for l in f.loops:
                    bridge_verts.add(l.vert)
                    if uv_j is not None:
                        l[uv_j].uv = wrist_uv
                    if uv1_j is not None:
                        l[uv1_j].uv = (0.0, 1.0)  # full outline (Blender v=1 -> Three uv1.y=0)
            if bridge_verts:
                bmesh.ops.smooth_vert(bm_j, verts=list(bridge_verts), factor=0.55, use_axis_x=True, use_axis_y=True, use_axis_z=True)
                bmesh.ops.smooth_vert(bm_j, verts=list(bridge_verts), factor=0.45, use_axis_x=True, use_axis_y=True, use_axis_z=True)

    for f in bm_j.faces:
        f.smooth = True
    bm_j.to_mesh(bu_obj.data)
    bm_j.free()
    bu_obj.data.update()

    # Smooth continuous (Forearm, Wrist) skin weights across the bridged wrist band (`al in [-20mm, +14mm]`)!
    for side in ("Left", "Right"):
        p_el = arm_obj.data.bones[f"{side}Forearm"].head_local
        p_wr = arm_obj.data.bones[f"{side}Wrist"].head_local
        ax = (p_wr - p_el).normalized()
        sgn = 1.0 if side == "Left" else -1.0
        vg_f = bu_obj.vertex_groups[f"{side}Forearm"]
        vg_w = bu_obj.vertex_groups[f"{side}Wrist"]
        for v in bu_obj.data.vertices:
            if v.co.x * sgn <= 0.08:
                continue
            d = v.co - p_wr
            if d.length > 0.045 * s:
                continue
            al = float(d.dot(ax))
            if -0.022 * s <= al <= 0.014 * s:
                w_w = _smoothstep(-0.018 * s, 0.010 * s, al)
                for g in bu_obj.vertex_groups:
                    g.remove([v.index])
                vg_f.add([v.index], 1.0 - w_w, "REPLACE")
                vg_w.add([v.index], w_w, "REPLACE")

    return outfit_objs

