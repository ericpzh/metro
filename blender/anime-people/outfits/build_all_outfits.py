"""Batch-author all 12 proposed Phase 2 outfit swaps in Blender 5.3.

Each outfit builds real 3D layered anime garments over the canonical 50-bone mannequin
(preserving exact face, hairline-safe alpha=0.5 scalp mask, 28-bone hands, and automatic
50-bone vertex weight transfer via export_outfit.py) plus a crisp 2048x2048 2-zone composite
cel + drawn-ink-seam atlas (`<outfitId>_atlas.png`):
  - Left half  u in [0.0, 0.5]: canonical MannequinBody face/scalp/hands/skin (alpha=0.5 preserved!)
  - Right half u in [0.5, 1.0]: crisp painted 2D anime cel fabric zones (top, inner shirt,
    bottoms, collar/trim/accents, scarf/hood/cap, footwear/socks) with crisp ink seams & patterns!

12 Proposed Outfit Swaps (from compare.html):
  1. burgundy-sand   -> Autumn Academia (Navy V-neck argyle sweater + collared shirt + tie + tan skirt/trousers + loafers)
  2. beach           -> Grand Slam Passion (Cream/navy/red varsity jacket + ribbed trim + navy shorts + cap)
  3. blue-cream      -> Resolute Spirit (Forest-teal East Asian school zip tracksuit + twin white stripes)
  4. trail           -> Evening Seabreeze (Navy/ice-blue raglan zip hoodie + 3D hood + drawstrings + dark bottoms)
  5. black-khaki     -> Salted Lemon Fizz (Open lemon-yellow short-sleeve shirt over white tee + khaki shorts)
  6. navy-sand       -> Free Silver Star (Cropped sky-denim jacket + lapels + tie + denim bottoms + blue boots)
  7. sage-stone      -> Sleek Sprint (White/navy high-contrast techwear zip windbreaker + stand collar + dark trousers)
  8. rose-slate-skirt-> Leisurely Holiday (Sleeveless cream/mint floral one-piece summer sundress + waist sash)
  9. coral-navy      -> Serene Sky (Smart-casual sky-blue open blazer/cardigan over cream top + navy bottoms)
 10. street-rain     -> Autumn Veins (Cozy olive autumn cardigan-coat + wrapped 3D knit scarf + brown ankle boots)
 11. olive-charcoal  -> Scary Cat (Relaxed charcoal-black graphic street tee + street trousers + chunky sneakers)
 12. slate-suit      -> Verdant Chase (Teal/white/amber athletic sport jersey #10 + black sport shorts + sneakers)

Run via:
  npm run blender:exec -- --script blender/anime-people/outfits/build_all_outfits.py
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[2]
sys.path.insert(0, str(REPO_ROOT / "tools" / "blender-anime" / "py"))

import bmesh
import bpy
import numpy as np
from mathutils import Vector

from common import (
    MODEL_PUBLIC_ROOT,
    OUTFIT_SRC_DIR,
    TEMPLATES_DIR,
    create_anime_material,
    ensure_collection,
    import_anpm_as_mesh_object,
    load_game_manifest,
)


def hex_rgb(h: str) -> tuple[float, float, float]:
    h = h.lstrip("#")
    return (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)


def darken(c: tuple[float, float, float], f: float = 0.52) -> tuple[float, float, float]:
    return (c[0] * f, c[1] * f, c[2] * f)


def build_composite_outfit_atlas(
    base_atlas_path: Path,
    out_path: Path,
    spec: dict[str, Any],
    size: int = 2048,
) -> Path:
    """Fast numpy 2048x2048 2-zone composite atlas (Left: base face/scalp/skin, Right: crisp cel garments).

    Right half UV layout (u in [0.5, 1.0], Blender bottom-up v in [0.0, 1.0]):
      Zone 0 (v in [0.68, 1.00]): Outer Top / Jacket / Sweater / Dress Bodice
      Zone 1 (v in [0.46, 0.68]): Sleeves / Cuffs (with optional twin stripes or ribbed cuffs)
      Zone 2 (v in [0.18, 0.46]): Bottoms / Trousers / Shorts / Pleated Skirt / Dress Skirt
      Zone 3 (v in [0.08, 0.18]): Inner Shirt / Collar / Tie / Lapel / Belt Trim
      Zone 4 (v in [0.00, 0.08]): Footwear / Socks / Scarf / Hood / Cap Accent
    """
    half = size // 2

    # Load base mannequin atlas (2048x2048 RGBA) and horizontally downsample into left half (1024x2048)
    src_img = bpy.data.images.load(str(base_atlas_path), check_existing=False)
    sw, sh = src_img.size[0], src_img.size[1]
    src_arr = np.empty(sw * sh * 4, dtype=np.float32)
    src_img.pixels.foreach_get(src_arr)
    src_arr = src_arr.reshape((sh, sw, 4))
    bpy.data.images.remove(src_img)

    # Bilinear/nearest box-sample left half preserving alpha=0.5 hairline mask cleanly
    canvas = np.ones((size, size, 4), dtype=np.float32)
    ys = (np.arange(size) * sh // size)
    xs = (np.arange(half) * sw // half)
    canvas[:, :half, :] = src_arr[np.ix_(ys, xs)]

    # Right half garment painting
    def fill_zone(v0: float, v1: float, rgb: tuple[float, float, float], u0: float = 0.0, u1: float = 1.0):
        y0, y1 = int(v0 * size), int(v1 * size)
        x0, x1 = half + int(u0 * half), half + int(u1 * half)
        canvas[y0:y1, x0:x1, 0] = rgb[0]
        canvas[y0:y1, x0:x1, 1] = rgb[1]
        canvas[y0:y1, x0:x1, 2] = rgb[2]
        canvas[y0:y1, x0:x1, 3] = 1.0

    def draw_hline(v_pos: float, thickness_px: int, rgb: tuple[float, float, float], u0: float = 0.0, u1: float = 1.0):
        yc = int(v_pos * size)
        y0 = max(0, yc - thickness_px // 2)
        y1 = min(size, y0 + max(1, thickness_px))
        x0, x1 = half + int(u0 * half), half + int(u1 * half)
        canvas[y0:y1, x0:x1, :3] = rgb

    def draw_vline(u_pos: float, thickness_px: int, rgb: tuple[float, float, float], v0: float, v1: float):
        xc = half + int(u_pos * half)
        x0 = max(half, xc - thickness_px // 2)
        x1 = min(size, x0 + max(1, thickness_px))
        y0, y1 = int(v0 * size), int(v1 * size)
        canvas[y0:y1, x0:x1, :3] = rgb

    c_top = hex_rgb(spec["topColor"])
    c_sleeve = hex_rgb(spec.get("sleeveColor", spec["topColor"]))
    c_bot = hex_rgb(spec["bottomColor"])
    c_inner = hex_rgb(spec.get("innerColor", "#f4f2ec"))
    c_accent = hex_rgb(spec.get("accentColor", "#d8a84a"))
    c_accent2 = hex_rgb(spec.get("accent2Color", "#c84642"))
    c_shoe = hex_rgb(spec.get("shoeColor", "#2b2f3a"))
    c_sock = hex_rgb(spec.get("sockColor", "#f3f2ed"))

    ink_top = darken(c_top, 0.45)
    ink_bot = darken(c_bot, 0.45)
    ink_slv = darken(c_sleeve, 0.48)

    # Zone 0: Outer Top (v: 0.68..1.00)
    fill_zone(0.68, 1.00, c_top)
    # Soft vertical cel crease shading + bottom hem ink seam
    draw_hline(0.685, 6, ink_top)
    draw_hline(0.994, 6, ink_top)

    pat = spec.get("topPattern", "clean")
    if pat == "argyle":
        # Preppy argyle diamonds on front chest + dark ribbed hem
        fill_zone(0.68, 0.725, darken(c_top, 0.68))
        for k in range(18):
            draw_vline(k / 18.0, 4, darken(c_top, 0.48), 0.68, 0.725)
        y_grid, x_grid = np.mgrid[int(0.75 * size):int(0.92 * size), half:size]
        u_local = (x_grid - half) / float(half)
        v_local = (y_grid - int(0.75 * size)) / float(int(0.17 * size))
        # Subtle argyle diamonds across front chest (u in [0.28, 0.72])
        du = ((u_local * 9.0) % 1.0) - 0.5
        dv = ((v_local * 2.0) % 1.0) - 0.5
        mask = (np.abs(du) + np.abs(dv) < 0.28) & (u_local > 0.28) & (u_local < 0.72)
        c_dia = (min(1.0, c_top[0] + 0.14), min(1.0, c_top[1] + 0.14), min(1.0, c_top[2] + 0.16))
        canvas[int(0.75 * size):int(0.92 * size), half:size, 0][mask] = c_dia[0]
        canvas[int(0.75 * size):int(0.92 * size), half:size, 1][mask] = c_dia[1]
        canvas[int(0.75 * size):int(0.92 * size), half:size, 2][mask] = c_dia[2]
        # Gold & crimson V-trim bands near top neckline
        draw_hline(0.965, 16, c_accent)
        draw_hline(0.977, 14, c_accent2)
    elif pat == "varsity":
        # Ribbed striped hem + snap buttons down center
        fill_zone(0.68, 0.72, c_accent2)
        draw_hline(0.70, 8, c_inner)
        draw_vline(0.50, 8, ink_top, 0.68, 1.00)
        for by in (0.76, 0.82, 0.88, 0.94):
            fill_zone(by - 0.008, by + 0.008, c_accent, 0.485, 0.515)
    elif pat == "tracksuit":
        # Classic school zip tracksuit: crisp white center zipper + chest band
        draw_vline(0.50, 12, c_inner, 0.68, 1.00)
        draw_vline(0.50, 3, ink_top, 0.68, 1.00)
        fill_zone(0.68, 0.715, darken(c_top, 0.78))
        draw_hline(0.715, 5, ink_top)
        # Subtle chest emblem stripes
        draw_hline(0.86, 10, c_inner, 0.36, 0.46)
        draw_hline(0.86, 10, c_inner, 0.54, 0.64)
    elif pat == "hoodie":
        # Kangaroo pocket outline + ribbed hem + graphic accent
        fill_zone(0.68, 0.72, darken(c_top, 0.80))
        for k in range(20):
            draw_vline(k / 20.0, 3, ink_top, 0.68, 0.72)
        # Pocket box on front center (u in [0.36, 0.64], v in [0.73, 0.82])
        draw_hline(0.82, 5, ink_top, 0.38, 0.62)
        draw_vline(0.38, 5, ink_top, 0.72, 0.82)
        draw_vline(0.62, 5, ink_top, 0.72, 0.82)
        # Clean chest stripe/badge
        fill_zone(0.865, 0.895, c_accent, 0.40, 0.60)
        fill_zone(0.875, 0.885, c_inner, 0.42, 0.58)
    elif pat == "windbreaker":
        # High-contrast modern techwear color block (white upper + navy lower + cyan/amber accent)
        fill_zone(0.68, 0.80, c_accent)
        draw_hline(0.80, 12, c_accent2)
        draw_vline(0.50, 10, ink_top, 0.68, 1.00)
    elif pat == "denim":
        # Cropped denim jacket pockets, vertical princess seams & metal buttons
        for seam_u in (0.38, 0.62):
            draw_vline(seam_u, 4, ink_top, 0.68, 1.00)
        draw_hline(0.84, 5, ink_top, 0.34, 0.46)
        draw_hline(0.84, 5, ink_top, 0.54, 0.66)
        draw_vline(0.50, 6, ink_top, 0.68, 1.00)
        fill_zone(0.68, 0.71, darken(c_top, 0.85))
    elif pat == "sundress":
        # Crisp sleeveless cream/mint sundress with front placket buttons + botanical hem motifs
        draw_vline(0.47, 4, ink_top, 0.68, 1.00)
        draw_vline(0.53, 4, ink_top, 0.68, 1.00)
        for by in (0.86, 0.91):
            fill_zone(by - 0.008, by + 0.008, c_accent, 0.488, 0.512)
    elif pat == "graphic_tee":
        # Clean relaxed charcoal street tee with crisp white/coral chest graphic emblem
        fill_zone(0.81, 0.90, c_accent, 0.40, 0.60)
        fill_zone(0.83, 0.88, c_top, 0.42, 0.58)
        fill_zone(0.845, 0.865, c_accent2, 0.44, 0.56)
    elif pat == "jersey":
        # Crisp athletic sport jersey (teal upper + diagonal/lower amber block + bold dark stripe)
        fill_zone(0.68, 0.77, c_accent2)
        draw_hline(0.77, 14, c_inner)
        # Bold center "10" style graphic block
        fill_zone(0.82, 0.90, c_inner, 0.43, 0.46)
        fill_zone(0.82, 0.90, c_inner, 0.49, 0.57)
        fill_zone(0.835, 0.885, c_top, 0.51, 0.55)
    elif pat == "coat":
        # Cozy buttoned cardigan/coat with front pocket outlines & ribbed border
        draw_vline(0.50, 6, ink_top, 0.68, 1.00)
        draw_hline(0.78, 5, ink_top, 0.34, 0.45)
        draw_hline(0.78, 5, ink_top, 0.55, 0.66)
        for by in (0.76, 0.83, 0.90):
            fill_zone(by - 0.006, by + 0.006, c_accent, 0.485, 0.515)

    # Zone 1: Sleeves (v: 0.46..0.68)
    fill_zone(0.46, 0.68, c_sleeve)
    # Ribbed cuff band at bottom of sleeve (v: 0.46..0.495)
    c_cuff = hex_rgb(spec.get("cuffColor", spec.get("accentColor", spec["topColor"])))
    if spec.get("ribbedCuff", False):
        fill_zone(0.46, 0.495, c_cuff)
        draw_hline(0.478, 6, c_inner)
        draw_hline(0.495, 4, ink_slv)
    else:
        draw_hline(0.466, 5, ink_slv)
    if spec.get("sleeveStripes", False):
        draw_vline(0.44, 14, c_inner, 0.49, 0.68)
        draw_vline(0.56, 14, c_inner, 0.49, 0.68)

    # Zone 2: Bottoms / Skirt (v: 0.18..0.46)
    fill_zone(0.18, 0.46, c_bot)
    draw_hline(0.184, 6, ink_bot)
    draw_hline(0.454, 6, ink_bot)
    bot_pat = spec.get("bottomPattern", "clean")
    if bot_pat == "pleated":
        # Crisp drawn pleat valley ink lines for pleated skirt!
        for k in range(16):
            u_p = k / 16.0
            draw_vline(u_p, 6, ink_bot, 0.18, 0.46)
            draw_vline(u_p + 0.014, 10, darken(c_bot, 0.86), 0.18, 0.46)
    elif bot_pat == "track_stripes":
        draw_vline(0.25, 14, c_inner, 0.18, 0.46)
        draw_vline(0.75, 14, c_inner, 0.18, 0.46)
    elif bot_pat == "floral_hem":
        # Delicate circular botanical blossoms & sage leaves along the lower sundress hem
        fill_zone(0.18, 0.25, darken(c_bot, 0.94))
        draw_hline(0.184, 5, darken(c_accent, 0.55))
        draw_hline(0.246, 3, darken(c_accent, 0.72))
        yg, xg = np.mgrid[int(0.185 * size):int(0.255 * size), half:size]
        u_l = (xg - half) / float(half)
        v_l = (yg - int(0.185 * size)) / float(int(0.070 * size))
        sub = canvas[int(0.185 * size):int(0.255 * size), half:size]
        for k in range(12):
            cu = (k + 0.5) / 12.0
            cv = 0.52 + 0.10 * math.sin(k * 1.9)
            # Twin sage leaves flanking each blossom
            for sgn in (-1.0, 1.0):
                dl = ((u_l - (cu + sgn * 0.022)) / 0.016) ** 2 + ((v_l - (cv - 0.14)) / 0.13) ** 2
                lm = dl < 1.0
                sub[lm, 0], sub[lm, 1], sub[lm, 2] = c_accent
            # Soft 5-petal circular blossom + warm cream center
            du = (u_l - cu) / 0.018
            dv = (v_l - cv) / 0.24
            ang = np.arctan2(dv, du)
            rad = np.sqrt(du * du + dv * dv)
            pm = rad < (0.82 + 0.22 * np.cos(5.0 * ang))
            sub[pm, 0], sub[pm, 1], sub[pm, 2] = c_accent2
            cm = rad < 0.30
            sub[cm, 0], sub[cm, 1], sub[cm, 2] = (0.98, 0.94, 0.80)
    elif bot_pat == "denim_cuff":
        fill_zone(0.18, 0.22, darken(c_bot, 0.68))
        draw_hline(0.22, 5, ink_bot)

    # Zone 3: Inner Shirt (0..0.42) / Accent1 (0.42..0.64) / Accent2 (0.64..0.84) / Clean Skin Swatch (0.84..1.00)
    fill_zone(0.08, 0.18, c_inner, 0.0, 0.42)
    draw_hline(0.176, 4, darken(c_inner, 0.65), 0.0, 0.42)
    fill_zone(0.08, 0.18, c_accent, 0.42, 0.64)
    fill_zone(0.08, 0.18, c_accent2, 0.64, 0.84)
    # Canonical warm anime skin swatch matching MannequinBody face/arms (used for sleeveless shoulders)
    fill_zone(0.08, 0.18, (0.975, 0.875, 0.835), 0.84, 1.00)

    # Zone 4: Footwear (left) / Socks (mid) / Scarf/Hood/Cap (right) (v: 0.00..0.08)
    fill_zone(0.00, 0.08, c_shoe, 0.0, 0.36)
    fill_zone(0.00, 0.022, hex_rgb("#e8e6e0"), 0.0, 0.36)  # crisp sneaker/boot sole!
    draw_hline(0.022, 4, darken(c_shoe, 0.45), 0.0, 0.36)
    fill_zone(0.00, 0.08, c_sock, 0.36, 0.62)
    draw_hline(0.068, 5, c_accent, 0.36, 0.62)
    c_extra = hex_rgb(spec.get("extraColor", spec.get("accent2Color", "#c85840")))
    fill_zone(0.00, 0.08, c_extra, 0.62, 1.00)
    draw_hline(0.02, 6, c_inner, 0.62, 1.00)
    draw_hline(0.06, 6, darken(c_extra, 0.75), 0.62, 1.00)

    old = bpy.data.images.get(out_path.stem)
    if old:
        bpy.data.images.remove(old)
    img = bpy.data.images.new(out_path.stem, width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(canvas.ravel())
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


# ------------------------------------------------------------------
# 3D Layered Garment Builders (aligned directly to MannequinBody + Armature bones)
# ------------------------------------------------------------------

def bone_world_pos(arm_obj: bpy.types.Object, name: str) -> Vector:
    b = arm_obj.data.bones.get(name)
    if b is None:
        return Vector((0.0, 0.0, 1.0))
    return arm_obj.matrix_world @ b.head_local


def make_zone_uv(u01: float, v01: float, v_min: float, v_max: float, u_min: float = 0.0, u_max: float = 1.0) -> tuple[float, float]:
    """Map local (u01, v01) into the right half (u in [0.5, 1.0]) garment atlas zone."""
    u = 0.5 + (u_min + (u_max - u_min) * (0.015 + 0.97 * u01)) * 0.5
    v = v_min + (v_max - v_min) * (0.02 + 0.96 * v01)
    return (u, v)


def build_loft_shell(
    name: str,
    rings_pts: list[list[Vector]],
    v_zone: tuple[float, float],
    u_sub: tuple[float, float],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    closed_u: bool = True,
    taper_val: float = 0.0,
) -> bpy.types.Object:
    """Create a smooth double-sided UV-mapped garment shell from ordered contour rings."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    nv = len(rings_pts)
    nu = len(rings_pts[0])
    verts = [[bm.verts.new(p) for p in ring] for ring in rings_pts]

    for iv in range(nv - 1):
        v0 = iv / max(1, nv - 1)
        v1 = (iv + 1) / max(1, nv - 1)
        u_steps = nu if closed_u else (nu - 1)
        for iu in range(u_steps):
            niu = (iu + 1) % nu
            u0 = iu / float(u_steps)
            u1 = (iu + 1) / float(u_steps)
            f = bm.faces.new((verts[iv][iu], verts[iv][niu], verts[iv + 1][niu], verts[iv + 1][iu]))
            uvs = (
                make_zone_uv(u0, v0, v_zone[0], v_zone[1], u_sub[0], u_sub[1]),
                make_zone_uv(u1, v0, v_zone[0], v_zone[1], u_sub[0], u_sub[1]),
                make_zone_uv(u1, v1, v_zone[0], v_zone[1], u_sub[0], u_sub[1]),
                make_zone_uv(u0, v1, v_zone[0], v_zone[1], u_sub[0], u_sub[1]),
            )
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    outfit_col.objects.link(obj)
    return obj


def build_torso_and_collar(
    outfit_id: str,
    spec: dict[str, Any],
    mannequin: bpy.types.Object,
    arm: bpy.types.Object,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
) -> None:
    """Measure mannequin torso cross-sections & build layered 3D top + open jacket/V-neck + collar/hood/scarf."""
    hips_z = bone_world_pos(arm, "Hips").z
    chest_z = bone_world_pos(arm, "Chest").z
    head_z = bone_world_pos(arm, "Head").z
    neck_z = head_z - 0.042
    sh_l = bone_world_pos(arm, "LeftArm")
    sh_z = sh_l.z
    sh_half_x = abs(sh_l.x) + 0.006

    # Body scale relative to woman (1.644 m)
    s = head_z / 1.372
    style = spec["topStyle"]

    # Sample clean elliptical torso profile from hem up to neck
    z_hem = hips_z - 0.04 * s
    if style == "cropped_jacket":
        z_hem = hips_z + 0.04 * s
    elif style == "coat_scarf":
        z_hem = hips_z - 0.20 * s
    elif style == "sundress":
        z_hem = hips_z - 0.30 * s
    elif style == "relaxed_tee":
        z_hem = hips_z - 0.07 * s

    def torso_radii(z: float) -> tuple[float, float]:
        if z >= sh_z:
            t = max(0.0, min(1.0, (z - sh_z) / max(0.02, neck_z - sh_z)))
            # Smooth rounded shoulder/trapezius slope (no boxy shelf)
            ts = t * t * (3.0 - 2.0 * t)
            rx = sh_half_x * (1.0 - ts) + (0.062 * s) * ts
            ry = (0.102 * s) * (1.0 - ts) + (0.060 * s) * ts
            return rx, ry
        elif z >= hips_z:
            t = (z - hips_z) / max(0.05, sh_z - hips_z)
            # Subtle waist cinch near t=0.35
            cinch = -0.012 * s * math.sin(t * math.pi)
            rx = (0.136 * s) * (1.0 - t) + sh_half_x * t + cinch
            ry = (0.104 * s) * (1.0 - t) + (0.102 * s) * t + cinch * 0.6
            return rx, ry
        else:
            # Below hips (coat / sundress flare!)
            d = hips_z - z
            flare = 0.45 if style == "sundress" else 0.24
            rx = 0.138 * s + d * flare
            ry = 0.106 * s + d * flare * 0.85
            return rx, ry

    # Inner shirt layer when jacket/cardigan/sweater is open or V-necked
    if style in ("open_jacket", "cropped_jacket", "sweater_vneck", "coat_scarf"):
        in_rings = []
        z_in_bot = hips_z - 0.02 * s
        z_in_top = neck_z + 0.004 * s
        for iv in range(8):
            z = z_in_bot + (z_in_top - z_in_bot) * (iv / 7.0)
            rx, ry = torso_radii(z)
            rx += 0.006 * s
            ry += 0.006 * s
            ring = []
            for iu in range(24):
                az = (2.0 * math.pi * iu) / 24.0
                ring.append(Vector((math.sin(az) * rx, -math.cos(az) * ry, z)))
            in_rings.append(ring)
        build_loft_shell(f"{outfit_id}_InnerShirt", in_rings, (0.08, 0.18), (0.0, 0.42), outfit_col, mat, closed_u=True, taper_val=0.25)

    # For sleeveless sundress, add bare skin shoulder yoke connecting neck cleanly down into the bodice!
    if style == "sundress":
        yoke_rings = []
        z_y0 = sh_z - 0.05 * s
        z_y1 = neck_z + 0.010 * s
        for iv in range(6):
            z = z_y0 + (z_y1 - z_y0) * (iv / 5.0)
            rx, ry = torso_radii(z)
            rx -= 0.004 * s
            ry -= 0.004 * s
            yoke_rings.append([Vector((math.sin(2 * math.pi * iu / 22) * rx, -math.cos(2 * math.pi * iu / 22) * ry, z)) for iu in range(22)])
        build_loft_shell(f"{outfit_id}_BareYoke", yoke_rings, (0.08, 0.18), (0.84, 1.00), outfit_col, mat, closed_u=True, taper_val=0.35)

    # Main outer garment torso shell (open front gap for open_jacket / cropped_jacket / coat_scarf!)
    is_open_front = style in ("open_jacket", "cropped_jacket", "coat_scarf")
    outer_rings = []
    n_v = 12 if style in ("sundress", "coat_scarf") else 9
    n_u = 28
    for iv in range(n_v):
        t = iv / float(n_v - 1)
        z = z_hem + (neck_z - 0.006 * s - z_hem) * t
        rx, ry = torso_radii(z)
        pad = 0.016 * s if is_open_front else 0.013 * s
        if style == "hoodie" or style == "varsity":
            pad = 0.018 * s
        rx += pad
        ry += pad

        ring = []
        if is_open_front:
            # Open front V/parallel gap from -22 deg to +22 deg at front (-Y)
            gap_deg = 16.0 + 6.0 * t
            for iu in range(n_u):
                frac = iu / float(n_u - 1)
                az_deg = gap_deg + (360.0 - 2.0 * gap_deg) * frac
                az = math.radians(az_deg)
                ring.append(Vector((math.sin(az) * rx, -math.cos(az) * ry, z)))
        else:
            for iu in range(n_u):
                az = (2.0 * math.pi * iu) / n_u
                # Dip front neckline slightly for V-neck sweater / jersey / sundress
                z_cur = z
                if t > 0.78:
                    front_f = max(0.0, math.cos(az)) ** 2.2
                    if style in ("sweater_vneck", "jersey"):
                        z_cur -= 0.085 * s * front_f * ((t - 0.78) / 0.22)
                    elif style == "sundress":
                        z_cur -= 0.055 * s * front_f * ((t - 0.78) / 0.22)
                # Subtle hem wave for sundress
                r_mod = 1.0
                if style == "sundress" and t < 0.45:
                    r_mod += 0.055 * math.cos(10.0 * az) * (1.0 - t / 0.45)
                ring.append(Vector((math.sin(az) * rx * r_mod, -math.cos(az) * ry * r_mod, z_cur)))
        outer_rings.append(ring)

    v_zone_outer = (0.18, 0.46) if style == "sundress" else (0.68, 1.00)
    # For sundress, split bodice (top zone) vs flared skirt (bottom floral zone) cleanly!
    if style == "sundress":
        build_loft_shell(f"{outfit_id}_DressSkirt", outer_rings[:7], (0.18, 0.46), (0.0, 1.0), outfit_col, mat, closed_u=True)
        build_loft_shell(f"{outfit_id}_DressBodice", outer_rings[6:], (0.68, 1.00), (0.0, 1.0), outfit_col, mat, closed_u=True)
        # Waist ribbon sash!
        sash_rings = []
        for iv in range(3):
            z = hips_z + (0.02 + 0.03 * iv / 2.0) * s
            rx, ry = torso_radii(z)
            sash_rings.append([Vector((math.sin(2 * math.pi * iu / 24) * (rx + 0.018 * s), -math.cos(2 * math.pi * iu / 24) * (ry + 0.018 * s), z)) for iu in range(24)])
        build_loft_shell(f"{outfit_id}_Sash", sash_rings, (0.08, 0.18), (0.42, 0.64), outfit_col, mat, closed_u=True)
        # Delicate shoulder straps for the sleeveless sundress!
        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            st_rings = []
            for iv in range(6):
                f = iv / 5.0
                ang = f * math.pi  # front chest -> over shoulder -> upper back
                z_s = (sh_z - 0.03 * s) + 0.075 * s * math.sin(ang)
                y_s = -0.095 * s * math.cos(ang)
                x_s = sgn * (0.092 * s)
                w_st = 0.014 * s
                st_rings.append([Vector((x_s - w_st, y_s, z_s)), Vector((x_s + w_st, y_s, z_s))])
            build_loft_shell(f"{outfit_id}_Strap_{tag}", st_rings, (0.68, 1.00), (0.10, 0.22), outfit_col, mat, closed_u=False)
    else:
        build_loft_shell(f"{outfit_id}_TorsoOuter", outer_rings, (0.68, 1.00), (0.0, 1.0), outfit_col, mat, closed_u=(not is_open_front))

    # 3D Folded Shirt Collar + Tie (for Autumn Academia, Free Silver Star, Serene Sky, Open Shirt)
    if spec.get("hasCollar", False):
        col_rings = []
        for iv in range(3):
            f = iv / 2.0
            z = neck_z + (-0.015 + 0.036 * (1.0 - f)) * s
            r_x = (0.068 + 0.024 * f) * s
            r_y = (0.066 + 0.022 * f) * s
            ring = []
            for iu in range(20):
                az = math.radians(18.0 + 324.0 * iu / 19.0)
                ring.append(Vector((math.sin(az) * r_x, -math.cos(az) * r_y, z)))
            col_rings.append(ring)
        u_col = (0.0, 0.42) if style in ("sweater_vneck", "open_jacket") else (0.42, 0.64)
        build_loft_shell(f"{outfit_id}_Collar", col_rings, (0.08, 0.18), u_col, outfit_col, mat, closed_u=False)

    if spec.get("hasStandCollar", False):
        # High crisp zip stand collar (tracksuit / windbreaker / varsity)
        sc_rings = []
        for iv in range(3):
            z = neck_z - 0.012 * s + 0.044 * s * (iv / 2.0)
            r = (0.075 - 0.004 * (iv / 2.0)) * s
            sc_rings.append([Vector((math.sin(2 * math.pi * iu / 22) * r, -math.cos(2 * math.pi * iu / 22) * r, z)) for iu in range(22)])
        build_loft_shell(f"{outfit_id}_StandCollar", sc_rings, (0.08, 0.18), (0.42, 0.64), outfit_col, mat, closed_u=True)

    if spec.get("hasTie", False):
        # Crisp 3D necktie hanging cleanly on chest
        tie_rings = []
        z_t = [neck_z - 0.015 * s, neck_z - 0.045 * s, chest_z + 0.02 * s, hips_z + 0.06 * s, hips_z + 0.03 * s]
        w_t = [0.016 * s, 0.012 * s, 0.020 * s, 0.024 * s, 0.004 * s]
        for z, w in zip(z_t, w_t):
            _, ry = torso_radii(z)
            y_front = -(ry + 0.014 * s)
            tie_rings.append([
                Vector((-w, y_front, z)),
                Vector((0.0, y_front - 0.005 * s, z)),
                Vector((w, y_front, z)),
            ])
        build_loft_shell(f"{outfit_id}_Tie", tie_rings, (0.08, 0.18), (0.42, 0.64), outfit_col, mat, closed_u=False)

    if spec.get("hasHood", False):
        # Volumetric 3D hoodie hood draped naturally behind the neck + drawstring cords!
        hood_rings = []
        for iv in range(5):
            f = iv / 4.0
            z = neck_z - 0.045 * s + 0.065 * s * math.sin(f * math.pi * 0.85)
            ry_back = (0.085 + 0.065 * math.sin(f * math.pi)) * s
            rx_side = (0.095 + 0.025 * math.sin(f * math.pi)) * s
            ring = []
            for iu in range(16):
                az = math.radians(55.0 + 250.0 * iu / 15.0)
                ring.append(Vector((math.sin(az) * rx_side, -math.cos(az) * ry_back + 0.022 * s * f, z)))
            hood_rings.append(ring)
        build_loft_shell(f"{outfit_id}_Hood", hood_rings, (0.00, 0.08), (0.62, 1.00), outfit_col, mat, closed_u=False)

    if spec.get("hasScarf", False):
        # Cozy wrapped 3D knit scarf around neck + hanging front & back tails!
        scarf_rings = []
        for iv in range(5):
            f = iv / 4.0
            z = neck_z - 0.032 * s + 0.062 * s * f
            bulge = 0.016 * s * math.sin(f * math.pi)
            rx = 0.095 * s + bulge
            ry = 0.092 * s + bulge
            scarf_rings.append([Vector((math.sin(2 * math.pi * iu / 24) * rx, -math.cos(2 * math.pi * iu / 24) * ry, z)) for iu in range(24)])
        build_loft_shell(f"{outfit_id}_ScarfWrap", scarf_rings, (0.00, 0.08), (0.62, 1.00), outfit_col, mat, closed_u=True)
        # Hanging front scarf tail
        tail_rings = []
        for iv in range(5):
            f = iv / 4.0
            z = neck_z - 0.02 * s - 0.24 * s * f
            _, ry = torso_radii(z)
            yf = -(ry + 0.024 * s + 0.008 * s * math.sin(f * math.pi))
            cx = 0.048 * s + 0.012 * s * f
            w = 0.034 * s * (1.0 + 0.12 * f)
            tail_rings.append([Vector((cx - w, yf, z)), Vector((cx, yf - 0.007 * s, z)), Vector((cx + w, yf, z))])
        build_loft_shell(f"{outfit_id}_ScarfTail", tail_rings, (0.00, 0.08), (0.62, 1.00), outfit_col, mat, closed_u=False)

    if spec.get("hasCap", False):
        # Sculpted 3D baseball cap (Grand Slam Passion!)
        crown_z = head_z + 0.275 * s
        cap_rings = []
        for iv in range(6):
            f = iv / 5.0
            phi = f * math.radians(78.0)
            r = 0.128 * s * math.sin(phi)
            z = crown_z + 0.012 * s - 0.118 * s * (1.0 - math.cos(phi))
            cap_rings.append([Vector((math.sin(2 * math.pi * iu / 22) * r, -math.cos(2 * math.pi * iu / 22) * r * 1.04, z)) for iu in range(22)])
        build_loft_shell(f"{outfit_id}_CapCrown", cap_rings, (0.00, 0.08), (0.62, 1.00), outfit_col, mat, closed_u=True)
        # Curved front visor brim
        brim_rings = []
        z_brim = crown_z - 0.082 * s
        for iv in range(3):
            ext = 0.068 * s * (iv / 2.0)
            ring = []
            for iu in range(12):
                az = math.radians(-58.0 + 116.0 * iu / 11.0)
                r = 0.126 * s + ext * math.cos(az)
                ring.append(Vector((math.sin(az) * r, -math.cos(az) * r, z_brim - 0.014 * s * (iv / 2.0))))
            brim_rings.append(ring)
        build_loft_shell(f"{outfit_id}_CapBrim", brim_rings, (0.08, 0.18), (0.42, 0.64), outfit_col, mat, closed_u=False)


def build_sleeves(
    outfit_id: str,
    spec: dict[str, Any],
    arm: bpy.types.Object,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
) -> None:
    """Build smooth rounded anatomical 3D sleeves (or bare skin upper arms for sleeveless sundress)."""
    slv_mode = spec.get("sleeveStyle", "long")
    s = bone_world_pos(arm, "Head").z / 1.372

    for side in ("Left", "Right"):
        p_sh = bone_world_pos(arm, f"{side}Arm")
        p_el = bone_world_pos(arm, f"{side}Forearm")
        p_wr = bone_world_pos(arm, f"{side}Wrist")
        side_sgn = 1.0 if p_sh.x >= 0.0 else -1.0

        # Smooth anatomical shoulder cap tucking cleanly inside the torso shoulder (zero boxy shoulder pads!)
        p_cap_in = p_sh + Vector((-side_sgn * 0.036 * s, 0.0, 0.008 * s))
        p_cap_mid = p_sh + Vector((-side_sgn * 0.012 * s, 0.0, 0.002 * s))
        p_deltoid = p_sh.lerp(p_el, 0.16)

        if slv_mode == "sleeveless":
            # Smooth bare skin upper arm replacing the mannequin's covered t-shirt sleeve!
            spine = [p_cap_in, p_cap_mid, p_deltoid, p_sh.lerp(p_el, 0.55), p_el]
            rads = [0.022 * s, 0.040 * s, 0.042 * s, 0.038 * s, 0.035 * s]
            v_zone = (0.08, 0.18)
            u_sub = (0.84, 1.00)
        elif slv_mode == "short":
            spine = [p_cap_in, p_cap_mid, p_deltoid, p_sh.lerp(p_el, 0.45), p_sh.lerp(p_el, 0.78)]
            rads = [0.024 * s, 0.048 * s, 0.056 * s, 0.054 * s, 0.053 * s]
            v_zone = (0.46, 0.68)
            u_sub = (0.0, 1.0)
        else:
            # Long sleeve with smooth rounded shoulder cap + gentle blouse above ribbed cuff
            blouse = 0.009 * s if spec.get("ribbedCuff") else 0.002 * s
            spine = [
                p_cap_in,
                p_cap_mid,
                p_deltoid,
                p_sh.lerp(p_el, 0.52),
                p_el,
                p_el.lerp(p_wr, 0.66),
                p_el.lerp(p_wr, 0.88),
                p_el.lerp(p_wr, 0.96),
            ]
            rads = [0.024 * s, 0.048 * s, 0.056 * s, 0.052 * s, 0.048 * s, 0.049 * s + blouse, 0.041 * s, 0.037 * s]
            v_zone = (0.46, 0.68)
            u_sub = (0.0, 1.0)

        rings = []
        # Reverse order so v=0 is cuff (bottom of sleeve zone) and v=1 is shoulder cap!
        spine_rev = list(reversed(spine))
        rads_rev = list(reversed(rads))
        for i, (pt, rad) in enumerate(zip(spine_rev, rads_rev)):
            tang = (spine_rev[min(len(spine_rev) - 1, i + 1)] - spine_rev[max(0, i - 1)]).normalized()
            ref = Vector((0.0, 1.0, 0.0))
            u_ax = tang.cross(ref).normalized()
            v_ax = u_ax.cross(tang).normalized()
            ring = []
            for iu in range(16):
                a = 2.0 * math.pi * iu / 16.0
                ring.append(pt + (u_ax * math.cos(a) + v_ax * math.sin(a)) * rad)
            rings.append(ring)
        build_loft_shell(f"{outfit_id}_Sleeve_{side}", rings, v_zone, u_sub, outfit_col, mat, closed_u=True)


def build_bottoms_and_shoes(
    outfit_id: str,
    spec: dict[str, Any],
    arm: bpy.types.Object,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
) -> None:
    """Build 3D bottoms (trousers / shorts / pleated skirt) + upgraded footwear."""
    hips = bone_world_pos(arm, "Hips")
    s = bone_world_pos(arm, "Head").z / 1.372
    bot_style = spec.get("bottomStyle", "trousers")

    if bot_style == "pleated_skirt":
        # Sculpted 16-pleat flared anime skirt
        z_top = hips.z + 0.015 * s
        z_bot = hips.z - 0.34 * s
        rings = []
        n_u = 32
        for iv in range(6):
            f = iv / 5.0  # 0=hem -> 1=waist
            z = z_bot + (z_top - z_bot) * f
            rx = (0.215 - 0.072 * f) * s
            ry = (0.185 - 0.070 * f) * s
            pleat_amp = 0.012 * s * (1.0 - 0.72 * f)
            ring = []
            for iu in range(n_u):
                az = 2.0 * math.pi * iu / n_u
                pm = pleat_amp if (iu % 2 == 0) else -pleat_amp
                ring.append(Vector((math.sin(az) * (rx + pm), -math.cos(az) * (ry + pm), z)))
            rings.append(ring)
        build_loft_shell(f"{outfit_id}_Skirt", rings, (0.18, 0.46), (0.0, 1.0), outfit_col, mat, closed_u=True)
    elif bot_style in ("trousers", "shorts"):
        # Pelvis waistband
        waist_rings = []
        for iv in range(3):
            z = hips.z - 0.09 * s + 0.11 * s * (iv / 2.0)
            rx = (0.148 - 0.008 * (iv / 2.0)) * s
            ry = (0.114 - 0.006 * (iv / 2.0)) * s
            waist_rings.append([Vector((math.sin(2 * math.pi * iu / 22) * rx, -math.cos(2 * math.pi * iu / 22) * ry, z)) for iu in range(22)])
        build_loft_shell(f"{outfit_id}_Waist", waist_rings, (0.18, 0.46), (0.0, 1.0), outfit_col, mat, closed_u=True)

        # Two tailored trouser or short legs aligned to Thigh -> Leg -> Foot bones
        for side in ("Left", "Right"):
            p_th = bone_world_pos(arm, f"{side}Thigh")
            p_kn = bone_world_pos(arm, f"{side}Leg")
            p_ft = bone_world_pos(arm, f"{side}Foot")

            if bot_style == "shorts":
                spine = [p_th.lerp(p_kn, 0.76), p_th.lerp(p_kn, 0.38), p_th + Vector((0, 0, 0.02 * s))]
                rads = [0.072 * s, 0.078 * s, 0.084 * s]
            else:
                wide = 0.012 * s if spec.get("wideTrousers") else 0.0
                spine = [p_ft + Vector((0, 0, 0.02 * s)), p_kn.lerp(p_ft, 0.50), p_kn, p_th.lerp(p_kn, 0.45), p_th + Vector((0, 0, 0.02 * s))]
                rads = [0.060 * s + wide, 0.064 * s + wide, 0.070 * s + wide * 0.6, 0.078 * s, 0.084 * s]

            rings = []
            for i, (pt, rad) in enumerate(zip(spine, rads)):
                rings.append([Vector((pt.x + math.sin(2 * math.pi * iu / 16) * rad, pt.y - math.cos(2 * math.pi * iu / 16) * rad * 1.04, pt.z)) for iu in range(16)])
            build_loft_shell(f"{outfit_id}_Leg_{side}", rings, (0.18, 0.46), (0.0, 1.0), outfit_col, mat, closed_u=True)

        # Crisp belt + buckle if requested
        if spec.get("hasBelt", False):
            b_rings = []
            for iv in range(3):
                z = hips.z - 0.005 * s + 0.028 * s * (iv / 2.0)
                rx, ry = 0.146 * s, 0.114 * s
                b_rings.append([Vector((math.sin(2 * math.pi * iu / 22) * rx, -math.cos(2 * math.pi * iu / 22) * ry, z)) for iu in range(22)])
            build_loft_shell(f"{outfit_id}_Belt", b_rings, (0.08, 0.18), (0.42, 0.64), outfit_col, mat, closed_u=True)

    # Upgraded 3D Footwear (cleanly wraps foot & ankle!)
    shoe_style = spec.get("shoeStyle", "chunky_sneakers")
    for side in ("Left", "Right"):
        p_ft = bone_world_pos(arm, f"{side}Foot")
        p_kn = bone_world_pos(arm, f"{side}Leg")

        # Crew socks for skirts & shorts!
        if shoe_style in ("loafers_socks", "sport_socks"):
            sock_rings = []
            z_s0 = p_ft.z + 0.01 * s
            z_s1 = p_ft.z + (0.20 if shoe_style == "sport_socks" else 0.15) * s
            for iv in range(4):
                f = iv / 3.0
                pt = p_ft.lerp(p_kn, f * (0.45 if shoe_style == "sport_socks" else 0.34))
                rad = (0.044 + 0.008 * f) * s
                sock_rings.append([Vector((pt.x + math.sin(2 * math.pi * iu / 14) * rad, pt.y - math.cos(2 * math.pi * iu / 14) * rad, z_s0 + (z_s1 - z_s0) * f)) for iu in range(14)])
            build_loft_shell(f"{outfit_id}_Sock_{side}", sock_rings, (0.00, 0.08), (0.36, 0.62), outfit_col, mat, closed_u=True)

        # Boot cuff or closed-toe shoe upper (tapers smoothly closed at sole & ankle!)
        shoe_h = 0.16 * s if shoe_style == "boots" else 0.082 * s
        shoe_rings = []
        levels = [
            (0.002, 0.044, 0.132, 0.046),
            (0.022, 0.055, 0.146, 0.054),
            (0.050, 0.052, 0.125, 0.052),
            (shoe_h * 0.72, 0.047, 0.072, 0.048),
            (shoe_h, 0.042, 0.052, 0.044),
        ]
        for z_l, rx_b, ry_f_b, ry_b_b in levels:
            rx = rx_b * s
            ry_f = ry_f_b * s
            ry_b = ry_b_b * s
            ring = []
            for iu in range(14):
                az = 2.0 * math.pi * iu / 14.0
                ry = ry_f if math.cos(az) > 0 else ry_b
                ring.append(Vector((p_ft.x + math.sin(az) * rx, p_ft.y - math.cos(az) * ry, z_l)))
            shoe_rings.append(ring)
        build_loft_shell(f"{outfit_id}_Shoe_{side}", shoe_rings, (0.00, 0.08), (0.0, 0.36), outfit_col, mat, closed_u=True)


def cull_covered_mannequin_faces(
    base_obj: bpy.types.Object,
    arm: bpy.types.Object,
    spec: dict[str, Any],
) -> None:
    """Remove MannequinBody cloth/limb faces covered by our new Blender garments so nothing ever pokes through!"""
    head_z = bone_world_pos(arm, "Head").z
    hips_z = bone_world_pos(arm, "Hips").z
    sh_l = bone_world_pos(arm, "LeftArm")
    el_l = bone_world_pos(arm, "LeftForearm")
    wr_l = bone_world_pos(arm, "LeftWrist")
    th_l = bone_world_pos(arm, "LeftThigh")
    kn_l = bone_world_pos(arm, "LeftLeg")
    ft_l = bone_world_pos(arm, "LeftFoot")
    s = head_z / 1.372

    neck_keep_z = head_z - 0.032 * s
    slv_mode = spec.get("sleeveStyle", "long")
    bot_style = spec.get("bottomStyle", "trousers")
    top_style = spec.get("topStyle", "zip_top")
    shoe_style = spec.get("shoeStyle", "chunky_sneakers")

    # Map vertex group index -> bone name
    vg_names = {vg.index: vg.name for vg in base_obj.vertex_groups}
    torso_bones = {"Hips", "Spine", "Chest", "UpperChest", "LeftShoulder", "RightShoulder"}
    arm_upper_bones = {"LeftArm", "RightArm"}
    forearm_bones = {"LeftForearm", "RightForearm"}
    thigh_bones = {"LeftThigh", "RightThigh"}
    leg_bones = {"LeftLeg", "RightLeg"}
    foot_bones = {"LeftFoot", "RightFoot", "LeftToes", "RightToes"}

    # Precompute dominant bone per vertex
    mesh = base_obj.data
    vert_bone: list[str] = []
    for v in mesh.vertices:
        best_n = ""
        best_w = -1.0
        for g in v.groups:
            if g.weight > best_w:
                best_w = g.weight
                best_n = vg_names.get(g.group, "")
        vert_bone.append(best_n)

    # Compute exact z thresholds for shorts/skirt/boots
    z_short_hem = th_l.lerp(kn_l, 0.72).z
    z_skirt_hem = hips_z - 0.28 * s
    z_shoe_cut = (0.145 if shoe_style == "boots" else 0.072) * s
    z_sock_cut = ft_l.z + (0.18 if shoe_style == "sport_socks" else (0.135 if shoe_style == "loafers_socks" else 0.0)) * s
    z_arm_cut = sh_l.lerp(el_l, 0.72).z if slv_mode == "short" else (el_l.z + 0.015 * s if slv_mode == "sleeveless" else wr_l.z - 0.01 * s)

    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    to_del = []

    for f in bm.faces:
        c = f.calc_center_median()
        # Never touch Head / Neck / Face / Scalp!
        if c.z >= neck_keep_z:
            continue
        bones = [vert_bone[v.index] for v in f.verts]
        dom = max(set(bones), key=bones.count)

        # Always delete torso & pelvis (replaced 100% by Blender garments + InnerShirt / BareYoke)
        if dom in torso_bones:
            to_del.append(f)
            continue

        # Delete covered arm faces
        if dom in arm_upper_bones:
            if slv_mode == "long" or c.z > z_arm_cut:
                to_del.append(f)
            continue
        if dom in forearm_bones:
            if slv_mode == "long" and c.z > wr_l.z + 0.012 * s:
                to_del.append(f)
            continue

        # Delete covered thigh/leg/foot faces
        if dom in thigh_bones:
            if bot_style == "trousers":
                to_del.append(f)
            elif bot_style == "shorts" and c.z > z_short_hem:
                to_del.append(f)
            elif (bot_style == "pleated_skirt" or top_style == "sundress") and c.z > z_skirt_hem:
                to_del.append(f)
            continue
        if dom in leg_bones:
            if bot_style == "trousers" or c.z < max(z_shoe_cut, z_sock_cut):
                to_del.append(f)
            continue
        if dom in foot_bones or c.z < z_shoe_cut:
            to_del.append(f)
            continue

    bmesh.ops.delete(bm, geom=to_del, context="FACES")
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


# ------------------------------------------------------------------
# All 12 Proposed Outfit Swap Specifications (matching compare-data.js)
# ------------------------------------------------------------------

OUTFIT_SWAPS: list[dict[str, Any]] = [
    {
        "id": "burgundy-sand",
        "title": "Autumn Academia — Preppy Knit Sweater & Shirt",
        "sourceBody": "woman",
        "topStyle": "sweater_vneck",
        "topPattern": "argyle",
        "topColor": "#283552",
        "sleeveStyle": "long",
        "sleeveColor": "#283552",
        "ribbedCuff": True,
        "cuffColor": "#d9a638",
        "innerColor": "#f4f1ea",
        "accentColor": "#2b78a8",
        "accent2Color": "#b83c38",
        "hasCollar": True,
        "hasTie": True,
        "bottomStyle": "pleated_skirt",
        "bottomPattern": "pleated",
        "bottomColor": "#b8824e",
        "shoeStyle": "loafers_socks",
        "shoeColor": "#3b2822",
        "sockColor": "#f4f2ec",
    },
    {
        "id": "beach",
        "title": "Grand Slam Passion — Varsity Jacket & Cap",
        "sourceBody": "man",
        "topStyle": "open_jacket",
        "topPattern": "varsity",
        "topColor": "#dcd4c4",
        "sleeveStyle": "long",
        "sleeveColor": "#263a5c",
        "ribbedCuff": True,
        "cuffColor": "#b83834",
        "innerColor": "#f4f1ea",
        "accentColor": "#d8a84a",
        "accent2Color": "#b83834",
        "extraColor": "#243b64",
        "hasStandCollar": True,
        "hasCap": True,
        "bottomStyle": "shorts",
        "bottomPattern": "clean",
        "bottomColor": "#263a5c",
        "shoeStyle": "sport_socks",
        "shoeColor": "#363c4c",
        "sockColor": "#263248",
    },
    {
        "id": "blue-cream",
        "title": "Resolute Spirit — Retro School / Sport Zip Tracksuit",
        "sourceBody": "man",
        "topStyle": "zip_top",
        "topPattern": "tracksuit",
        "topColor": "#1e6358",
        "sleeveStyle": "long",
        "sleeveColor": "#1e6358",
        "sleeveStripes": True,
        "ribbedCuff": True,
        "cuffColor": "#174e45",
        "innerColor": "#f5f7f6",
        "accentColor": "#174e45",
        "accent2Color": "#f5f7f6",
        "hasStandCollar": True,
        "bottomStyle": "trousers",
        "bottomPattern": "track_stripes",
        "bottomColor": "#1e6358",
        "shoeStyle": "chunky_sneakers",
        "shoeColor": "#eceee9",
    },
    {
        "id": "trail",
        "title": "Evening Seabreeze — Unisex Raglan Zip Hoodie",
        "sourceBody": "woman",
        "topStyle": "hoodie",
        "topPattern": "hoodie",
        "topColor": "#4c5d78",
        "sleeveStyle": "long",
        "sleeveColor": "#d8e4ee",
        "ribbedCuff": True,
        "cuffColor": "#44546d",
        "innerColor": "#f5f7fa",
        "accentColor": "#58a8e2",
        "accent2Color": "#2b3240",
        "extraColor": "#323b4c",
        "hasHood": True,
        "bottomStyle": "trousers",
        "bottomPattern": "track_stripes",
        "bottomColor": "#2b303a",
        "shoeStyle": "chunky_sneakers",
        "shoeColor": "#323a4a",
    },
    {
        "id": "black-khaki",
        "title": "Salted Lemon Fizz — Open Short-Sleeve Shirt Over Tee",
        "sourceBody": "man",
        "topStyle": "open_jacket",
        "topPattern": "clean",
        "topColor": "#e8cf6a",
        "sleeveStyle": "short",
        "sleeveColor": "#e8cf6a",
        "innerColor": "#f8f8f5",
        "accentColor": "#f5e398",
        "accent2Color": "#4a78a8",
        "hasCollar": True,
        "bottomStyle": "shorts",
        "bottomPattern": "clean",
        "bottomColor": "#b89f7c",
        "shoeStyle": "chunky_sneakers",
        "shoeColor": "#f0eee8",
    },
    {
        "id": "navy-sand",
        "title": "Free Silver Star — Cropped Denim Jacket Set",
        "sourceBody": "woman",
        "topStyle": "cropped_jacket",
        "topPattern": "denim",
        "topColor": "#4d7ea8",
        "sleeveStyle": "long",
        "sleeveColor": "#4d7ea8",
        "ribbedCuff": True,
        "cuffColor": "#28364c",
        "innerColor": "#dce6f0",
        "accentColor": "#262d3d",
        "accent2Color": "#8cb6dc",
        "hasCollar": True,
        "hasTie": True,
        "hasBelt": True,
        "bottomStyle": "trousers",
        "bottomPattern": "denim_cuff",
        "bottomColor": "#3e6c96",
        "wideTrousers": True,
        "shoeStyle": "boots",
        "shoeColor": "#2b4d82",
    },
    {
        "id": "sage-stone",
        "title": "Sleek Sprint — Modern Color-Block Windbreaker",
        "sourceBody": "man",
        "topStyle": "zip_top",
        "topPattern": "windbreaker",
        "topColor": "#edf0f4",
        "sleeveStyle": "long",
        "sleeveColor": "#283244",
        "ribbedCuff": True,
        "cuffColor": "#d9922e",
        "innerColor": "#222732",
        "accentColor": "#283244",
        "accent2Color": "#3a8ee2",
        "hasStandCollar": True,
        "bottomStyle": "trousers",
        "bottomPattern": "clean",
        "bottomColor": "#424a58",
        "shoeStyle": "chunky_sneakers",
        "shoeColor": "#e6e8ec",
    },
    {
        "id": "rose-slate-skirt",
        "title": "Leisurely Holiday — One-Piece Summer Sundress",
        "sourceBody": "woman",
        "topStyle": "sundress",
        "topPattern": "sundress",
        "topColor": "#ebf3ec",
        "sleeveStyle": "sleeveless",
        "innerColor": "#ffffff",
        "accentColor": "#4c7d63",
        "accent2Color": "#d99888",
        "bottomStyle": "none",
        "bottomPattern": "floral_hem",
        "bottomColor": "#e2efe5",
        "shoeStyle": "loafers_socks",
        "shoeColor": "#b88a68",
        "sockColor": "#f7f5f0",
    },
    {
        "id": "coral-navy",
        "title": "Serene Sky — Smart-Casual Open Cardigan / Blazer",
        "sourceBody": "woman",
        "topStyle": "open_jacket",
        "topPattern": "coat",
        "topColor": "#729cc2",
        "sleeveStyle": "long",
        "sleeveColor": "#729cc2",
        "innerColor": "#f7f5ef",
        "accentColor": "#e8dec8",
        "accent2Color": "#384c68",
        "hasCollar": True,
        "bottomStyle": "pleated_skirt",
        "bottomPattern": "pleated",
        "bottomColor": "#283348",
        "shoeStyle": "loafers_socks",
        "shoeColor": "#2b282a",
        "sockColor": "#f5f4f0",
    },
    {
        "id": "street-rain",
        "title": "Autumn Veins — Cozy Autumn Coat & Knit Scarf",
        "sourceBody": "woman",
        "topStyle": "coat_scarf",
        "topPattern": "coat",
        "topColor": "#5c7a48",
        "sleeveStyle": "long",
        "sleeveColor": "#5c7a48",
        "ribbedCuff": True,
        "cuffColor": "#455c36",
        "innerColor": "#ede8d8",
        "accentColor": "#c9964e",
        "accent2Color": "#c85c38",
        "extraColor": "#8db874",
        "hasScarf": True,
        "bottomStyle": "pleated_skirt",
        "bottomPattern": "pleated",
        "bottomColor": "#d8d6b8",
        "shoeStyle": "boots",
        "shoeColor": "#7a5440",
    },
    {
        "id": "olive-charcoal",
        "title": "Scary Cat — Black Graphic Street Tee",
        "sourceBody": "woman",
        "topStyle": "relaxed_tee",
        "topPattern": "graphic_tee",
        "topColor": "#242730",
        "sleeveStyle": "short",
        "sleeveColor": "#242730",
        "innerColor": "#f5f5f2",
        "accentColor": "#f0ece2",
        "accent2Color": "#d95848",
        "bottomStyle": "trousers",
        "bottomPattern": "denim_cuff",
        "bottomColor": "#3e4452",
        "wideTrousers": True,
        "shoeStyle": "chunky_sneakers",
        "shoeColor": "#1f222a",
    },
    {
        "id": "slate-suit",
        "title": "Verdant Chase — Athletic Sport Jersey & Shorts",
        "sourceBody": "man",
        "topStyle": "jersey",
        "topPattern": "jersey",
        "topColor": "#3aa69b",
        "sleeveStyle": "short",
        "sleeveColor": "#3aa69b",
        "innerColor": "#f6f8f7",
        "accentColor": "#223036",
        "accent2Color": "#e59238",
        "bottomStyle": "shorts",
        "bottomPattern": "clean",
        "bottomColor": "#262b32",
        "shoeStyle": "sport_socks",
        "shoeColor": "#2f8aa8",
        "sockColor": "#58b4ab",
    },
]


def main() -> None:
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]
    built = []

    for spec in OUTFIT_SWAPS:
        oid = spec["id"]
        body_key = spec["sourceBody"]
        template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
        bpy.ops.wm.open_mainfile(filepath=str(template_path))

        scene = bpy.context.scene
        scene["metro_asset_kind"] = "outfit"
        scene["metro_asset_id"] = oid
        scene["metro_source_body"] = body_key

        arm = bpy.data.objects.get("Armature")
        mannequin = bpy.data.objects.get("MannequinBody")

        # Resolve base mannequin atlas (prefer updated anime-face template atlas for left-half face/ears/scalp/hands)
        template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
        if template_atlas.exists():
            base_atlas_src = template_atlas
        else:
            base_entry = next(o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "tee-shorts")
            base_atlas_src = MODEL_PUBLIC_ROOT / base_entry["atlas"]
        atlas_path = OUTFIT_SRC_DIR / f"{oid}_atlas.png"
        build_composite_outfit_atlas(base_atlas_src, atlas_path, spec, size=2048)
        mat = create_anime_material(f"OutfitMat_{oid}", image_path=atlas_path, cel_shaded=True)

        # Keep current procedural outfit in CurrentReference for comparison
        cur_entry = next((o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == oid), None)
        if cur_entry is not None:
            cur_col = ensure_collection("CurrentReference")
            cur_mat = create_anime_material(f"CurMat_{oid}", MODEL_PUBLIC_ROOT / cur_entry["atlas"], cel_shaded=True)
            cur_obj = import_anpm_as_mesh_object(
                MODEL_PUBLIC_ROOT / cur_entry["mesh"],
                name=f"Current_{oid}",
                bone_names=bone_names,
                armature_obj=arm,
                material=cur_mat,
                collection=cur_col,
            )
            cur_obj.hide_render = True
            cur_obj.hide_viewport = True

        outfit_col = ensure_collection("Outfit")

        # Duplicate MannequinBody as the canonical face/scalp/hands/skin base, shifting UVs into Left Half (u * 0.5)
        base_copy = mannequin.copy()
        base_copy.data = mannequin.data.copy()
        base_copy.name = f"{oid}_BaseSkin"
        uv0 = base_copy.data.uv_layers.get("UVMap")
        if uv0 is not None:
            for item in uv0.data:
                item.uv.x = item.uv.x * 0.5
        base_copy.data.materials.clear()
        base_copy.data.materials.append(mat)
        cull_covered_mannequin_faces(base_copy, arm, spec)
        outfit_col.objects.link(base_copy)
        mannequin.hide_viewport = True

        # Build layered 3D garments (unweighted -> export_outfit.py auto-transfers 50-bone weights from MannequinBody!)
        build_torso_and_collar(oid, spec, mannequin, arm, outfit_col, mat)
        build_sleeves(oid, spec, arm, outfit_col, mat)
        build_bottoms_and_shoes(oid, spec, arm, outfit_col, mat)

        out_blend = OUTFIT_SRC_DIR / f"{oid}.blend"
        bpy.ops.wm.save_as_mainfile(filepath=str(out_blend))
        built.append({"id": oid, "body": body_key, "objects": len(outfit_col.objects)})
        print(f"BUILT_OUTFIT {oid} objects={len(outfit_col.objects)}")

    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "count": len(built), "outfits": built}))


if __name__ == "__main__":
    main()
