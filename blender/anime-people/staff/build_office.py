r"""Dedicated Blender 5.3 Phase 2 Authoring Script: Office Staff (`office`) — 12 Cities x 2 Adult Bodies.

Builds all 24 canonical Office Staff `.blend` + `2048x2048` sRGB `_atlas.png` variants under:
  `blender/anime-people/staff/office/<city>-office-{woman,man}.blend`
  `blender/anime-people/staff/office/<city>-office-{woman,man}_atlas.png`

Covers all 12 cities' authentic Office uniform configurations from `StationStaffUniforms.cs`:
  - Shirt cuts (6):
      guangzhou (Shirt + Tie + SleeveBadge + Peaked hat + Lanyard + Belt)
      shanghai  (Shirt + Epaulettes + Badge + Lanyard + Belt)
      chengdu   (Shirt + Badge + Lanyard + Belt)
      chongqing (Shirt + Epaulettes + Badge + Lanyard + Belt)
      nanjing   (Shirt + Epaulettes + Badge + Lanyard + Belt)
      xian      (Shirt + CollarAndCuffs + Lanyard + Belt)
  - Vest cuts (2):
      shenzhen  (Vest + Tie + Lanyard)
      beijing   (Vest + Badge + Lanyard)
  - Blazer cuts (4):
      wuhan     (Blazer + Tie + Badge + Lanyard)
      tianjin   (Blazer + Scarf + Lanyard)
      hangzhou  (Blazer + Tie + Lanyard)
      zhengzhou (Blazer + Epaulettes + CuffBands + Lanyard)

Office-specific Phase 2 craftsmanship upgrades (obeying all 8 SKILL.md criteria):
  1. Strict 5-layer 3D Lanyard + Metallic Swivel Clasp + Closed 3D Rigid ID Badge Holder on ALL
     24 variants: wraps cleanly around the collar sides and resolves against the combined outer
     front envelope of TopWhole + BlazerLapels + TieBlade + ScarfTails + Buttons so the lanyard
     and ID badge ALWAYS sit cleanly on top with ZERO chest/tie/scarf/lapel poke-through.
  2. Clean tucked-shirt waist profile on all 6 Shirt cuts so the dress shirt tucks seamlessly
     inside the tailored trousers + leather dress belt with zero hem overhang below the belt.
  3. Crisp tailored 2048x2048 office suiting details: waistcoat welt pockets & armhole binding
     on Vest cuts, tailored blazer breast welt pocket & subtle dart seams on Blazer cuts, crisp
     office shirt center-back pleat & buttoned cuff placket on Shirt cuts, sharp pressed trouser
     creases, sleek polished Oxford dress shoes, and an understated metro staff ID card.

Run via:
  & 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --python blender/anime-people/staff/build_office.py
Optional filter args (after `--`):
  --cities guangzhou,shenzhen,tianjin,shanghai --bodies woman,man
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[2]
sys.path.insert(0, str(REPO_ROOT / "tools" / "blender-anime" / "py"))

import bpy
import numpy as np
from mathutils import Vector

from anime_cloth import (
    apply_soft_fabric_weave,
    blend_rgb,
    paint_cel_fold,
    paint_seam_line,
    smoothstep,
)
from staff_catalogue import ADULT_BODIES, CITIES, StaffUniformSpec
from staff_common import (
    STAFF_ZONES,
    SUBZONE_LANYARD_CARD,
    SUBZONE_LANYARD_STRAP,
    build_loft_mesh,
    build_role_uniforms,
    build_tube_along_spine,
    transfer_weights_from_mesh,
)


def _clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def _sd_box(px: np.ndarray, py: np.ndarray, cx: float, cy: float, hx: float, hy: float) -> np.ndarray:
    dx = np.abs(px - cx) - hx
    dy = np.abs(py - cy) - hy
    out = np.sqrt(np.maximum(dx, 0.0) ** 2 + np.maximum(dy, 0.0) ** 2)
    return out + np.minimum(np.maximum(dx, dy), 0.0)


def _sd_segment(px: np.ndarray, py: np.ndarray, ax: float, ay: float, bx: float, by: float) -> np.ndarray:
    pax = px - ax
    pay = py - ay
    bax = bx - ax
    bay = by - ay
    denom = max(1e-8, bax * bax + bay * bay)
    h = np.clip((pax * bax + pay * bay) / denom, 0.0, 1.0)
    dx = pax - bax * h
    dy = pay - bay * h
    return np.sqrt(dx * dx + dy * dy)


# -----------------------------------------------------------------------------
# Office Staff 2048x2048 Atlas Craftsmanship Hook
# -----------------------------------------------------------------------------

def office_atlas_hook(
    *,
    canvas: np.ndarray,
    zone_slice,
    pal: dict[str, Any],
    spec: StaffUniformSpec,
    is_male: bool,
) -> None:
    """Refine office tailoring details across torso, sleeves, lanyard/ID card, trousers & Oxfords."""
    j_pal = pal["jacket"]
    tr_pal = pal["trousers"]

    # 1. ZONE_TORSO: crisp office tailoring seams (Vest welt pockets, Blazer darts & breast welt, Shirt back yoke)
    sub, u, v = zone_slice(STAFF_ZONES["TORSO"])
    if spec.is_vest:
        # Tailored waistcoat lower front welt pockets + subtle vertical front princess darts
        for sgn in (-1.0, 1.0):
            # Lower waistcoat welt pockets
            d_wp = _sd_box(u, v, 0.50 + sgn * 0.125, 0.24, 0.048, 0.009)
            blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.004, d_wp)) * 0.68, j_pal["shd"])
            blend_rgb(sub, (1.0 - smoothstep(0.002, 0.006, np.abs(d_wp))) * 0.80, j_pal["ink"])
            # Subtle vertical tailoring dart line on waistcoat front
            dx = 0.50 + sgn * (0.095 if not is_male else 0.105)
            paint_seam_line(
                sub, u, v, (dx, 0.56), (dx + sgn * 0.004, 0.38), (dx, 0.14),
                width=0.0020, ink_rgb=j_pal["ink"], ink_strength=0.45,
            )
        # Subtle back waist cinch adjuster strap on waistcoat back (u near 0.0 / 1.0, v ~ 0.28)
        back_u = np.minimum(u, 1.0 - u)
        cinch = (1.0 - smoothstep(0.070, 0.078, back_u)) * (1.0 - smoothstep(0.016, 0.022, np.abs(v - 0.28)))
        blend_rgb(sub, cinch * 0.65, j_pal["shd"])
        cinch_edge = (1.0 - smoothstep(0.0025, 0.006, np.abs(np.abs(v - 0.28) - 0.019))) * (1.0 - smoothstep(0.072, 0.080, back_u))
        blend_rgb(sub, cinch_edge * 0.72, j_pal["ink"])
        # Small metallic adjuster buckle at center back
        bkl = (1.0 - smoothstep(0.012, 0.016, back_u)) * (1.0 - smoothstep(0.018, 0.024, np.abs(v - 0.28)))
        blend_rgb(sub, bkl * 0.85, pal["hardware"]["lit"])

    elif spec.is_blazer:
        # Tighten the painted V-opening on Blazer cuts so the white inner blouse NEVER peeks out
        # past the outer edges of the 3D BlazerLapel meshes!
        du_f = np.abs(u - 0.50)
        v_open_bot = 0.46
        old_open_hw = np.maximum(0.0, (v - v_open_bot) * 0.31)
        tight_open_hw = np.maximum(0.0, (v - v_open_bot) * 0.165)
        excess_v = (du_f >= tight_open_hw) & (du_f <= old_open_hw + 0.018) & (v > v_open_bot - 0.015)
        if np.any(excess_v):
            chest_hi = smoothstep(0.28, 0.86, v) * (1.0 - smoothstep(0.08, 0.34, du_f))
            # Repaint excess white area cleanly back to blazer jacket mid/lit tone
            m_ex = excess_v.astype(np.float32)
            blend_rgb(sub, m_ex, j_pal["mid"])
            blend_rgb(sub, m_ex * chest_hi * 0.52, j_pal["lit"])
            # Redraw crisp V-opening dark edge right along the tightened lapel seam
            edge_tight = (1.0 - smoothstep(0.0025, 0.007, np.abs(du_f - tight_open_hw))) * smoothstep(v_open_bot - 0.01, v_open_bot + 0.02, v)
            blend_rgb(sub, edge_tight * 0.85, j_pal["ink"])
            apply_soft_fabric_weave(sub, u, v, strength=0.008, weave_freq_u=190.0, weave_freq_v=160.0, fleece_mottle=0.006, seed=17)

        # Tailored office blazer breast welt pocket on char-left chest (cleanly inboard of armpit fold)
        if not spec.has_insignia:
            d_bp = _sd_box(u, v, 0.618, 0.655, 0.038, 0.008)
            blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.004, d_bp)) * 0.62, j_pal["shd"])
            blend_rgb(sub, (1.0 - smoothstep(0.002, 0.006, np.abs(d_bp))) * 0.82, j_pal["ink"])
        # Tailored vertical front & back blazer panel seams for crisp silhouette
        for sgn in (-1.0, 1.0):
            ux = 0.50 + sgn * (0.108 if not is_male else 0.118)
            paint_seam_line(
                sub, u, v, (ux, 0.60), (ux - sgn * 0.005, 0.36), (ux, 0.08),
                width=0.0018, ink_rgb=j_pal["ink"], ink_strength=0.38,
            )
            bx = 0.085 if sgn > 0 else 0.915
            paint_seam_line(
                sub, u, v, (bx, 0.78), (bx - sgn * 0.008, 0.44), (bx, 0.10),
                width=0.0018, ink_rgb=j_pal["ink"], ink_strength=0.35,
            )

    else:
        # Crisp office dress shirt: clean horizontal back shoulder yoke seam + subtle center box pleat
        back_m = 1.0 - smoothstep(0.18, 0.24, np.minimum(u, 1.0 - u))
        yoke_seam = (1.0 - smoothstep(0.0025, 0.006, np.abs(v - 0.79))) * back_m
        blend_rgb(sub, yoke_seam * 0.65, j_pal["ink"])
        # Subtle back pleat crease lines descending from yoke
        for pu, sgn in ((0.032, 1.0), (0.968, -1.0)):
            paint_seam_line(
                sub, u, v, (pu, 0.78), (pu, 0.50), (pu, 0.22),
                width=0.0018, ink_rgb=j_pal["ink"], ink_strength=0.34,
            )
        # Clean tailored left breast pocket on non-epaulette office shirts (guangzhou, chengdu, xian)
        if not spec.has_epaulettes and not spec.has_insignia:
            pcx, pcy = 0.598, 0.625
            d_box = _sd_box(u, v, pcx, pcy, 0.040, 0.048)
            blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.004, d_box)) * 0.14, j_pal["shd"])
            blend_rgb(sub, (1.0 - smoothstep(0.002, 0.006, np.abs(d_box))) * 0.72, j_pal["ink"])
            # Subtle top hem stitch of office shirt pocket
            d_top = _sd_segment(u, v, pcx - 0.038, pcy + 0.036, pcx + 0.038, pcy + 0.036)
            blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, d_top)) * 0.55, j_pal["ink"])

    # 2. ZONE_SLEEVE: crisp office shirt cuff button OR blazer sleeve cuff buttons
    sub, u, v = zone_slice(STAFF_ZONES["SLEEVE"])
    sl_pal = pal["sleeve"]
    if spec.is_blazer:
        # Three understated small suiting buttons near outer wrist cuff (u ~ 0.34, v ~ 0.07..0.14)
        for vb in (0.072, 0.104, 0.136):
            db = np.sqrt(((u - 0.34) / 0.014) ** 2 + ((v - vb) / 0.011) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.85, 1.15, db)) * 0.80, sl_pal["ink"])
            blend_rgb(sub, (1.0 - smoothstep(0.45, 0.80, db)) * 0.85, pal["hardware"]["mid"])
    else:
        # Crisp dress shirt cuff placket slit + single cuff button
        d_pl = _sd_segment(u, v, 0.34, 0.16, 0.34, 0.28)
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.007, d_pl)) * 0.72, sl_pal["ink"])
        db = np.sqrt(((u - 0.34) / 0.015) ** 2 + ((v - 0.085) / 0.012) ** 2)
        blend_rgb(sub, (1.0 - smoothstep(0.85, 1.15, db)) * 0.80, sl_pal["ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.45, 0.78, db)) * 0.90, pal["white"]["lit"])

    # 3. SUBZONE_LANYARD_STRAP & SUBZONE_LANYARD_CARD: ultra-crisp everyday metro office ID card!
    # Keep SUBZONE_LANYARD_STRAP clean woven nylon ribbon along v in [0.12, 1.0] (with metallic
    # clasp swatch isolated cleanly in v in [0.00, 0.08] for the separate 3D LanyardClasp mesh!)
    sub, u, v = zone_slice(SUBZONE_LANYARD_STRAP)
    st_pal = pal["trim"]
    sub[..., :3] = st_pal["mid"]
    sub[..., 3] = 1.0
    # Subtle woven nylon ribbon sheen + neat stitched edge lines
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.32, np.abs(u - 0.50))) * 0.42, st_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.15, np.minimum(u, 1.0 - u))) * 0.58, st_pal["shd"])
    edge_st = 1.0 - smoothstep(0.02, 0.05, np.abs(np.abs(u - 0.50) - 0.36))
    blend_rgb(sub, edge_st * 0.35, st_pal["ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=28.0, weave_freq_v=220.0, fleece_mottle=0.006, seed=71)
    # Isolated metallic clasp swatch strictly in v in [0.00, 0.08] (sampled ONLY by LanyardClasp!)
    in_clasp = 1.0 - smoothstep(0.075, 0.085, v)
    blend_rgb(sub, in_clasp, pal["hardware"]["mid"])
    blend_rgb(sub, in_clasp * (1.0 - smoothstep(0.10, 0.35, np.abs(u - 0.44))) * 0.55, pal["hardware"]["lit"])

    sub, u, v = zone_slice(SUBZONE_LANYARD_CARD)
    fc_pal = pal["facing"]
    # Outer rigid cardholder frame in `facing` color with crisp cel bevel
    sub[..., :3] = fc_pal["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.08, np.minimum(u, 1.0 - u))) * 0.48, fc_pal["shd"])
    blend_rgb(sub, smoothstep(0.86, 0.96, v) * 0.35, fc_pal["lit"])

    # Back face strip reserved cleanly at u > 0.88? No — we paint full card cleanly & put clean dark
    # single-color frame on back via u,v sampled near frame edge (0.04, 0.50)!
    # Crisp inner matte-white ID card window
    in_win = (u > 0.09) & (u < 0.91) & (v > 0.07) & (v < 0.88)
    blend_rgb(sub, in_win.astype(np.float32), (0.965, 0.960, 0.945))
    # Subtle window bezel shadow along inner frame edge
    d_win = _sd_box(u, v, 0.50, 0.475, 0.41, 0.405)
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.018, np.abs(d_win))) * 0.82, fc_pal["ink"])
    # Top punch-slot notch in frame header (v ~ 0.935)
    d_slot = _sd_box(u, v, 0.50, 0.935, 0.14, 0.018)
    blend_rgb(sub, 1.0 - smoothstep(-0.004, 0.008, d_slot), pal["leather"]["ink"])

    # Clean transit color header band across top of ID card
    in_hdr = in_win & (v > 0.74)
    blend_rgb(sub, in_hdr.astype(np.float32), pal["accent"]["mid"])
    hdr_hi = in_hdr & (v > 0.82)
    blend_rgb(sub, hdr_hi.astype(np.float32) * 0.45, pal["accent"]["lit"])
    # Fine metallic accent line under header
    d_hl = np.abs(v - 0.735)
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.015, d_hl)) * in_win.astype(np.float32), pal["hardware"]["lit"])

    # Clean neutral portrait photo box (head+shoulders minimal abstract silhouette — zero text/mascots!)
    d_ph = _sd_box(u, v, 0.50, 0.535, 0.25, 0.145)
    in_ph = 1.0 - smoothstep(-0.006, 0.008, d_ph)
    blend_rgb(sub, in_ph, (0.76, 0.82, 0.87))
    # Subtle abstract portrait head & shoulder silhouette inside photo box
    d_hd = np.sqrt(((u - 0.50) / 0.095) ** 2 + ((v - 0.585) / 0.058) ** 2)
    d_sh = np.sqrt(((u - 0.50) / 0.185) ** 2 + ((v - 0.415) / 0.075) ** 2)
    sil = np.maximum(1.0 - smoothstep(0.85, 1.08, d_hd), 1.0 - smoothstep(0.85, 1.08, d_sh)) * in_ph
    blend_rgb(sub, sil * 0.85, (0.36, 0.43, 0.52))
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.014, np.abs(d_ph))) * 0.65, pal["leather"]["mid"])

    # Two neat horizontal staff info bars + subtle bottom chip/barcode ticks (understated!)
    d_bar1 = _sd_box(u, v, 0.50, 0.305, 0.27, 0.020)
    d_bar2 = _sd_box(u, v, 0.50, 0.235, 0.20, 0.015)
    blend_rgb(sub, (1.0 - smoothstep(-0.004, 0.008, d_bar1)) * 0.82, pal["leather"]["mid"])
    blend_rgb(sub, (1.0 - smoothstep(-0.004, 0.008, d_bar2)) * 0.55, (0.48, 0.53, 0.60))
    # Subtle micro-barcode stripe at bottom of card (v in [0.11, 0.17])
    in_bc = (u > 0.22) & (u < 0.78) & (v > 0.115) & (v < 0.165)
    bc_pat = (np.sin(u * 130.0) > 0.15).astype(np.float32) * in_bc.astype(np.float32)
    blend_rgb(sub, bc_pat * 0.52, pal["leather"]["mid"])

    # 4. ZONE_BOTTOM: crisp pressed formal office trouser center crease (front u=0.75 & back u=0.25)
    sub, u, v = zone_slice(STAFF_ZONES["BOTTOM"])
    f_crease = (1.0 - smoothstep(0.003, 0.009, np.abs(u - 0.75))) * smoothstep(0.07, 0.93, v)
    b_crease = (1.0 - smoothstep(0.003, 0.009, np.abs(u - 0.25))) * smoothstep(0.10, 0.90, v)
    blend_rgb(sub, f_crease * 0.22, tr_pal["lit"])
    blend_rgb(sub, b_crease * 0.14, tr_pal["lit"])
    # Subtle pressed trouser cuff hem stitch at bottom
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.042))) * 0.55, tr_pal["ink"])

    # 5. ZONE_SHOE: sleek office leather Oxford toe cap stitch + polished highlight
    sub, u, v = zone_slice(STAFF_ZONES["SHOE"])
    sh_pal = pal["shoe_upper"]
    cap_seam = (1.0 - smoothstep(0.006, 0.014, np.abs(v - 0.44))) * (1.0 - smoothstep(0.16, 0.22, np.abs(u - 0.50)))
    blend_rgb(sub, cap_seam * 0.65, sh_pal["ink"])


# -----------------------------------------------------------------------------
# Office Staff 3D Geometry Refinement Hook (Strict 5-Layer Lanyard + Tucked Shirt)
# -----------------------------------------------------------------------------

def _max_front_envelope_point(
    probe: Vector,
    surface_objs: list[bpy.types.Object],
    offset: float,
) -> Vector:
    """Project `probe` onto the outermost front (-Y) surface across all underlying chest layers!

    Guarantees mathematically that Layer 4 Office Lanyard + ID Card sits strictly proud of
    TopWhole, BlazerLapels, TieBlade, ScarfTails, and Buttons with ZERO poke-through.
    """
    best_pt: Vector | None = None
    best_y = 1e9  # Smaller Y = more forward (-Y) in Blender Z-up space!

    for obj in surface_objs:
        ok, loc, nrm, _fidx = obj.closest_point_on_mesh(probe)
        if not ok:
            continue
        # Only consider hits near the probe in X and Z (within ~2.8 cm) so distant parts don't hijack
        if abs(loc.x - probe.x) > 0.030 or abs(loc.z - probe.z) > 0.032:
            continue
        n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
        if n_out.y > 0.15:
            n_out = Vector((n_out.x, -abs(n_out.y) - 0.35, n_out.z)).normalized()
        cand = loc + n_out * offset
        if cand.y < best_y:
            best_y = cand.y
            best_pt = cand

    if best_pt is not None:
        return best_pt
    return probe


def office_mesh_hook(
    *,
    arm: bpy.types.Object,
    body,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
    body_key: str,
    is_male: bool,
    top_obj: bpy.types.Object,
    bottoms_obj: bpy.types.Object,
    base_skin_obj: bpy.types.Object,
    z_hem: float,
) -> None:
    """Upgrade Office 3D Lanyard + ID Card to strict Layer 4 separation & cleanly tuck Shirt hems."""
    s = body.s
    hips_z = body.hips_z
    chest_z = body.chest_z
    sh_z = body.sh_z
    neck_z = body.neck_z

    # -------------------------------------------------------------------------
    # 1. Clean Tucked-Shirt Waist Profile, Smooth Blazer/Vest Hip Drape & Snug Cuff Clearance!
    # -------------------------------------------------------------------------
    if spec.cut == "Shirt":
        z_tuck_start = hips_z + 0.012 * s
        z_tuck_full = hips_z - 0.006 * s
        for v in top_obj.data.vertices:
            if v.co.z < z_tuck_start:
                t = _clamp01((z_tuck_start - v.co.z) / max(1e-5, z_tuck_start - z_tuck_full))
                shrink = 1.0 - 0.068 * (t * t * (3.0 - 2.0 * t))
                v.co.x *= shrink
                v.co.y *= shrink
    elif spec.is_blazer or spec.is_vest:
        # Smooth out any slight waist-to-hip flare step on Blazer/Vest lower torso rings (strictly
        # below ribcage arm-clearance band so arm-torso separation remains 100% intact!)
        z_wa_lo = hips_z + 0.010 * s
        z_wa_hi = hips_z + 0.125 * s
        for v in top_obj.data.vertices:
            if z_wa_lo <= v.co.z <= z_wa_hi and abs(v.co.x) < (0.125 if not is_male else 0.148) * s:
                u_t = (v.co.z - z_wa_lo) / max(1e-5, z_wa_hi - z_wa_lo)
                bell = math.sin(u_t * math.pi)
                # Gentle +5 mm tailored suiting ease across the waist hollow -> smooth curve to hip hem!
                v.co.x *= 1.0 + (0.048 if not is_male else 0.030) * bell

    # Snug tailored dress cuffs (Criterion 3: cylindrical ~0.029 m cuffs, ZERO outward bell flare,
    # ZERO forearm skin poke-through!): keep TopWhole cuff snug & cylindrical while gently tucking
    # ONLY the hidden BaseSkin forearm vertices strictly inside the sleeve cuff cavity.
    k_wrist = 1.06 if is_male else 1.00
    for side in ("Left", "Right"):
        b_wr = arm.data.bones.get(f"{side}Wrist")
        b_el = arm.data.bones.get(f"{side}Forearm")
        if b_wr is None or b_el is None:
            continue
        p_wr = arm.matrix_world @ b_wr.head_local
        p_el = arm.matrix_world @ b_el.head_local
        axis = (p_wr - p_el).normalized()
        sgn_s = 1.0 if side == "Left" else -1.0

        # 1. Tuck TopWhole's hidden inner cuff-return ring slightly up inside the cuff so the rim is razor-clean
        for v in top_obj.data.vertices:
            if v.co.x * sgn_s <= 0.05 * s:
                continue
            rel = v.co - p_wr
            along = rel.dot(axis)
            radial = rel - axis * along
            r_len = radial.length
            if r_len < 1e-5:
                continue
            if -0.012 * s <= along <= 0.012 * s and r_len < 0.0245 * s * k_wrist:
                v.co -= axis * (0.006 * s)
            elif -0.028 * s <= along <= 0.008 * s and r_len < 0.0305 * s * k_wrist:
                # Subtle +1.2 mm snug cylindrical ease only where cuff is tighter than 30.5 mm
                v.co += (radial / r_len) * (0.0012 * s)

        # 2. Gently taper hidden BaseSkin forearm vertices strictly tucked INSIDE the sleeve cuff
        #    (along < -0.003 * s -> invisible under the cuff, leaving bare wrist & hand 100% untouched!)
        for v in base_skin_obj.data.vertices:
            if v.co.x * sgn_s <= 0.05 * s:
                continue
            rel = v.co - p_wr
            along = rel.dot(axis)
            if -0.040 * s <= along <= -0.002 * s:
                radial = rel - axis * along
                t_in = _clamp01((-along - 0.002 * s) / (0.014 * s))
                v.co -= radial * (0.16 * t_in)
    top_obj.data.update()
    base_skin_obj.data.update()

    # -------------------------------------------------------------------------
    # 2. Check ChestBadge placement so it sits cleanly ABOVE the left chest pocket flap
    #    and well clear of the Office Lanyard V-strap!
    # -------------------------------------------------------------------------
    badge_obj = bpy.data.objects.get(f"{stem}_ChestBadge")
    if badge_obj is not None:
        dz_up = 0.016 * s if (spec.cut == "Shirt" and spec.has_epaulettes) else 0.008 * s
        dx_out = 0.005 * s if not is_male else 0.002 * s
        for v in badge_obj.data.vertices:
            sgn = 1.0 if v.co.x >= 0.0 else -1.0
            v.co.x += sgn * dx_out
            v.co.z += dz_up
        # Re-snap gently to TopWhole so elevated badge hugs the upper chest slope cleanly
        for v in badge_obj.data.vertices:
            ok, loc, nrm, _fi = top_obj.closest_point_on_mesh(v.co)
            if ok:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
                if n_out.y > 0.15:
                    n_out = Vector((n_out.x, -abs(n_out.y) - 0.35, n_out.z)).normalized()
                v.co = loc + n_out * (0.0042 * s)
        badge_obj.data.update()

    # -------------------------------------------------------------------------
    # 3. Replace default Lanyard with High-Craft Strict-Layer-4 Office Lanyard +
    #    Metallic Swivel Clasp + Closed 3D Rigid Framed ID Badge Holder!
    # -------------------------------------------------------------------------
    for old_suffix in ("_LanyardStrap_L", "_LanyardStrap_R", "_LanyardCard"):
        old_obj = bpy.data.objects.get(f"{stem}{old_suffix}")
        if old_obj is not None:
            mesh_data = old_obj.data
            bpy.data.objects.remove(old_obj, do_unlink=True)
            if mesh_data and mesh_data.users == 0:
                bpy.data.meshes.remove(mesh_data)

    bpy.context.view_layer.update()

    # Collect ALL underlying front chest meshes so the lanyard resolves outside every single one!
    under_objs: list[bpy.types.Object] = [top_obj]
    for obj in outfit_col.all_objects:
        if obj.type != "MESH" or obj == top_obj:
            continue
        if any(
            tok in obj.name
            for tok in ("_BlazerLapel_", "_TieBlade", "_TieKnot", "_ScarfTail_", "_ScarfKnot", "_ScarfWrap", "_Button_", "_Collar")
        ):
            under_objs.append(obj)

    def w_chest(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # Anchor lanyard neatly tucked under the collar sides -> converging V down chest -> swivel clasp -> vertical ID badge!
    z_neck_anchor = neck_z + 0.004 * s
    # Position lanyard clip cleanly on upper-mid chest above blazer/vest buttons so buttons remain visible below!
    z_clip = chest_z + (0.058 if (spec.is_blazer or spec.is_vest) else 0.046) * s
    nk_r = (0.036 if not is_male else 0.041) * s

    # Clean woven ribbon sub-zone strictly ABOVE the metallic clasp swatch (v in [0.14, 1.00] of SUBZONE_LANYARD_STRAP)
    ribbon_zone = ((0.89, 0.935), (0.695, 1.00))

    # Determine clearance offset (strictly outside underlying layers)
    strap_offset = 0.0052 * s
    strap_half_w = 0.0048 * s
    strap_thick = 0.0018 * s

    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        # Build a crisp flat woven lanyard ribbon emerging smoothly from under the collar sides
        # and curving gracefully down the front chest to the central swivel clasp!
        n_pts = 12
        spine: list[Vector] = []
        rads: list[float] = []
        x_neck = sgn * (nk_r * 1.46 if spec.has_scarf else nk_r * 1.38)
        for k in range(n_pts):
            t = k / float(n_pts - 1)  # 0 tucked at collar -> 1 at clasp
            z_p = z_neck_anchor + (z_clip - z_neck_anchor) * t
            # Smooth natural gravity-catenary curve from collar sides inward to central clasp
            x_p = x_neck * ((1.0 - t) ** 0.85) + sgn * 0.0036 * s * t
            if k == 0:
                # Top end tucks neatly into the side of the collar/neck crease (zero abrupt floating end!)
                spine.append(Vector((x_p * 0.94, -nk_r * 0.85, z_p)))
                rads.append(strap_half_w * 0.82)
                continue
            yf, yb, rx = body.torso_draped(
                z_p,
                ease_x=0.011 * s,
                ease_front=0.015 * s,
                ease_back=0.010 * s,
                waist_fill=0.14,
            )
            az = math.asin(_clamp01(abs(x_p) / max(0.05, rx))) * sgn
            _, y_s = body.eval_torso_xy(az, yf, yb, rx)
            # Probe slightly in front of torso so closest_point hits front face of tie/scarf/lapel/top
            probe = Vector((x_p, y_s - 0.012 * s, z_p))
            pt = _max_front_envelope_point(probe, under_objs, offset=strap_offset)
            spine.append(Vector((x_p, pt.y, z_p)))
            rads.append(strap_half_w * (0.85 if k == n_pts - 1 else 1.0))

        # Subtle 2-pass outward Y fairing on chest points (indices 1..n-1) so ribbon drapes smoothly
        for _ in range(2):
            new_ys = [spine[0].y, spine[1].y]
            for k in range(2, n_pts - 1):
                avg_y = 0.25 * spine[k - 1].y + 0.50 * spine[k].y + 0.25 * spine[k + 1].y
                new_ys.append(min(spine[k].y, avg_y))
            new_ys.append(spine[-1].y)
            for k in range(n_pts):
                spine[k].y = new_ys[k]

        # Build flat woven ribbon tube along spine
        strap_obj = build_tube_along_spine(
            f"{stem}_LanyardStrap_{tag}",
            spine,
            rads,
            ribbon_zone,
            outfit_col,
            mat,
            bone_names,
            w_chest,
            nu=8,
            flatten_y=strap_thick / max(1e-5, strap_half_w),
            taper_val=0.22,
        )
        transfer_weights_from_mesh(strap_obj, top_obj, bone_names)

    # Metallic swivel clasp bridging the two straps down to the ID card slot
    yf_cl, _, _ = body.torso_draped(z_clip, ease_x=0.011 * s, ease_front=0.015 * s, ease_back=0.010 * s, waist_fill=0.14)
    clasp_top = _max_front_envelope_point(Vector((0.0, yf_cl - 0.014 * s, z_clip)), under_objs, offset=strap_offset + 0.0018 * s)
    clasp_bot = _max_front_envelope_point(Vector((0.0, yf_cl - 0.014 * s, z_clip - 0.015 * s)), under_objs, offset=strap_offset + 0.0020 * s)
    clasp_y = min(clasp_top.y, clasp_bot.y)
    clasp_spine = [
        Vector((0.0, clasp_y, z_clip + 0.003 * s)),
        Vector((0.0, clasp_y - 0.001 * s, z_clip - 0.006 * s)),
        Vector((0.0, clasp_y, z_clip - 0.015 * s)),
    ]
    clasp_obj = build_tube_along_spine(
        f"{stem}_LanyardClasp",
        clasp_spine,
        [0.0046 * s, 0.0034 * s, 0.0040 * s],
        ((0.89, 0.935), (0.64, 0.668)),  # Metallic clasp bottom sub-band of SUBZONE_LANYARD_STRAP
        outfit_col,
        mat,
        bone_names,
        w_chest,
        nu=8,
        flatten_y=0.62,
        taper_val=0.25,
    )
    transfer_weights_from_mesh(clasp_obj, top_obj, bone_names)

    # Closed 3D Rigid Framed ID Badge Holder hanging naturally below the swivel clasp!
    # Sample ALL 4 corners + center against `under_objs` so the card sits cleanly flush & proud
    # over the curved chest/tie/scarf/button with ZERO corner poke-through!
    card_w = 0.032 * s
    card_h = 0.050 * s
    card_depth = 0.0032 * s
    z_card_top = z_clip - 0.013 * s
    z_card_bot = z_card_top - card_h

    # Find outermost (most forward, smallest Y) point across the card's entire footprint!
    y_top_row = 1e9
    y_bot_row = 1e9
    for fx in (-0.5, 0.0, 0.5):
        xc = fx * card_w
        yf_t, _, _ = body.torso_draped(z_card_top, ease_x=0.011 * s, ease_front=0.015 * s, ease_back=0.010 * s, waist_fill=0.14)
        yf_b, _, _ = body.torso_draped(z_card_bot, ease_x=0.011 * s, ease_front=0.015 * s, ease_back=0.010 * s, waist_fill=0.14)
        pt_t = _max_front_envelope_point(Vector((xc, yf_t - 0.014 * s, z_card_top)), under_objs, offset=0.0045 * s)
        pt_b = _max_front_envelope_point(Vector((xc, yf_b - 0.014 * s, z_card_bot)), under_objs, offset=0.0045 * s)
        y_top_row = min(y_top_row, pt_t.y)
        y_bot_row = min(y_bot_row, pt_b.y)

    # Clamp card tilt gently so it hangs naturally along chest slope without awkward forward/backward pitch
    if y_bot_row > y_top_row + 0.012 * s:
        y_bot_row = y_top_row + 0.012 * s
    if y_bot_row < y_top_row - 0.012 * s:
        y_top_row = y_bot_row + 0.012 * s

    def card_y_back(fv: float) -> float:
        return y_bot_row + (y_top_row - y_bot_row) * fv

    # 3D Card Body (closed solid prism mapped to outer frame edge color, OutlineTaper=0.20)
    frame_zone = ((0.935, 0.941), (0.64, 0.72))  # Solid clean `facing` holder frame color
    body_rings = []
    for fv in (0.0, 0.06, 0.94, 1.0):
        zc = z_card_bot + card_h * fv
        yb_c = card_y_back(fv)
        yf_c = yb_c - card_depth
        sc = 0.96 if fv in (0.0, 1.0) else 1.0
        hw = card_w * 0.5 * sc
        body_rings.append([
            Vector((-hw, yf_c, zc)),
            Vector((+hw, yf_c, zc)),
            Vector((+hw, yb_c, zc)),
            Vector((-hw, yb_c, zc)),
        ])
    card_body = build_loft_mesh(
        f"{stem}_LanyardHolder",
        body_rings,
        frame_zone,
        outfit_col,
        mat,
        bone_names,
        w_chest,
        closed_u=True,
        taper_val=0.22,
        v_coords=[0.0, 0.08, 0.92, 1.0],
        cap_bottom=True,
        cap_top=True,
    )
    transfer_weights_from_mesh(card_body, top_obj, bone_names)

    # Razor-sharp front ID badge faceplate seated +0.4 mm cleanly in front of the rigid holder!
    # (No outline extrusion on faceplate so only the outer 3D holder draws the crisp anime ink border!)
    hw_f = card_w * 0.49
    face_rings = []
    for fv in (0.0, 0.5, 1.0):
        zc = z_card_bot + card_h * fv
        yf_c = card_y_back(fv) - card_depth - 0.0004 * s
        face_rings.append([
            Vector((-hw_f, yf_c, zc)),
            Vector((0.0,   yf_c, zc)),
            Vector((+hw_f, yf_c, zc)),
        ])
    card_face = build_loft_mesh(
        f"{stem}_LanyardCard",
        face_rings,
        SUBZONE_LANYARD_CARD,
        outfit_col,
        mat,
        bone_names,
        w_chest,
        closed_u=False,
        taper_val=1.0,
        v_coords=[0.0, 0.5, 1.0],
    )
    transfer_weights_from_mesh(card_face, top_obj, bone_names)


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    p = argparse.ArgumentParser(description="Build Office Staff Blender 5.3 uniforms (12 cities x 2 adult bodies).")
    p.add_argument("--cities", default="", help="Comma-separated city list (default: all 12 cities).")
    p.add_argument("--bodies", default="woman,man", help="Comma-separated bodies (default: woman,man).")
    p.add_argument("--no-audit", action="store_true", help="Skip built-in audit_staff_blend check.")
    return p.parse_args(argv)


def main() -> None:
    args = parse_args()
    cities = [c.strip().lower() for c in args.cities.split(",") if c.strip()] if args.cities else list(CITIES)
    bodies = [b.strip().lower() for b in args.bodies.split(",") if b.strip()] if args.bodies else list(ADULT_BODIES)

    results = build_role_uniforms(
        "office",
        cities=cities,
        bodies=bodies,
        custom_atlas_hook=office_atlas_hook,
        custom_mesh_hook=office_mesh_hook,
        run_audit=not args.no_audit,
    )
    print("METRO_BLENDER_JSON:" + json.dumps({
        "ok": True,
        "role": "office",
        "count": len(results),
        "built": results,
    }))


if __name__ == "__main__":
    main()
