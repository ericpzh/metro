"""Batch-author all 19 remaining Phase 1 hairstyles (F02–F10, M01–M10) in Blender 5.3.

Every hairstyle follows the proven 2.5D Genshin/anime cel technique established in F01 v6:
- Smooth unified dome/mantle + 90% smooth head-ellipsoid normal transfer (`metro_hair_normal_smooth = 0.90`)
- Dedicated 1024x1024 dye-compatible 2D anime ink-line atlas (`<CODE>_hair_atlas.png`, alpha = 0.5)
  with crisp drawn parting, lock-division ink lines, and ribbon border ink lines
- 100% 3D-continuous tapered roots tucked cleanly into the crown/parting (zero blunt cut-offs or broken lines)
- Exact head metrics for woman (crown z=1.644) and man (crown z=1.776), with export_hair.py
  auto-fitting girl/boy and generating hatCompressed variants + 1024x1024 4-angle cel renders.

Run via:
  npm run blender:exec -- --script blender/anime-people/hair/build_all_hairs.py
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
from mathutils import Vector

from common import (
    HAIR_SRC_DIR,
    MODEL_PUBLIC_ROOT,
    TEMPLATES_DIR,
    create_anime_material,
    ensure_collection,
    import_anpm_as_mesh_object,
    load_game_manifest,
)


def clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def smoothstep(e0: float, e1: float, x: float) -> float:
    if abs(e1 - e0) < 1e-6:
        return 0.0
    t = clamp01((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def tone_to_srgb_hair(tone: float) -> tuple[float, float, float, float]:
    """Encode 0..1 hair tone into StationAnimePerson.shader's dye-compatible RGB + alpha=0.5."""
    if tone <= 0.72:
        k = clamp01(tone / 0.72)
        r = 0.044 + k * (0.153 - 0.044)
        g = 0.047 + k * (0.166 - 0.047)
        b = 0.068 + k * (0.222 - 0.068)
    else:
        k = clamp01((tone - 0.72) / 0.28)
        r = 0.155 + k * (0.255 - 0.155)
        g = 0.168 + k * (0.275 - 0.168)
        b = 0.224 + k * (0.352 - 0.224)
    return (r, g, b, 0.5)


def generate_shared_ink_atlas(
    out_path: Path,
    part_u: float = 0.50,
    line_count: int = 12,
    halo_v: float = 0.24,
    size: int = 2048,
) -> Path:
    """Paint a crisp 1024x1024 dye-compatible 2D anime hair ink-line atlas."""
    half = size // 2
    pixels = [0.0] * (size * size * 4)

    # Build continuous full-length lock-division ink lines around the dome
    crown_lines = [(part_u, 0.0, 0.0058, 0.00, 0.40, 0.96)]
    for k in range(1, line_count):
        u0 = (k / line_count)
        if abs(u0 - part_u) < 0.032:
            continue
        drift = -0.014 if u0 < part_u else 0.014
        crown_lines.append((u0, drift, 0.0032, 0.04, 1.00, 0.78))

    for py in range(size):
        v_bl = (py + 0.5) / size
        v_top = 1.0 - v_bl
        row_off = py * size * 4

        # Left half: Dome / Mantle
        for px in range(half):
            u_c = (px + 0.5) / half
            tone = 0.69 - 0.08 * smoothstep(0.62, 1.0, v_top)
            dist_part = abs(u_c - part_u)
            tone -= 0.15 * math.exp(-((dist_part / 0.028) ** 2)) * (1.0 - smoothstep(0.18, 0.36, v_top))

            wave_u = math.sin((u_c - part_u) * math.pi * 10.0)
            halo = math.exp(-(((v_top - (halo_v + 0.018 * wave_u)) / 0.032) ** 2)) * (
                0.55 + 0.45 * max(0.0, math.cos((u_c - part_u) * math.pi * 14.0))
            )
            tone += 0.22 * halo * smoothstep(0.025, 0.09, dist_part)

            ink = 0.0
            for uc0, drift, lw, vs, ve, strength in crown_lines:
                if v_top < vs or v_top > ve:
                    continue
                t_seg = (v_top - vs) / max(1e-4, ve - vs)
                s_bend = 0.006 * math.sin(v_top * math.pi * 2.0) * smoothstep(0.25, 0.90, v_top)
                uc_line = uc0 + drift * smoothstep(0.0, 0.85, t_seg) + s_bend
                d = abs(u_c - uc_line)
                stroke = (1.0 - smoothstep(lw * 0.45, lw * 1.15, d)) * strength
                ink = max(ink, stroke * smoothstep(0.0, 0.06, t_seg))

            if dist_part < 0.038 and v_top < 0.24:
                tp = v_top * 56.0
                ti = math.floor(tp)
                tl = tp - ti
                sgn = 1.0 if (ti % 2 == 0) else -1.0
                exp_u = part_u + sgn * (0.004 + 0.018 * (1.0 - tl))
                if 0.15 < tl < 0.72:
                    ink = max(ink, (1.0 - smoothstep(0.0012, 0.0030, abs(u_c - exp_u))) * 0.65 * (1.0 - smoothstep(0.15, 0.24, v_top)))

            if v_top > 0.972:
                ink = max(ink, smoothstep(0.972, 0.995, v_top) * 0.85)

            r, g, b, a = tone_to_srgb_hair(tone * (1.0 - ink) + 0.04 * ink)
            idx = row_off + px * 4
            pixels[idx : idx + 4] = (r, g, b, a)

        # Right half: Ribbon strips (bangs, curls, ponytails, braids)
        for px in range(half, size):
            u_r = (px - half + 0.5) / half
            tone = 0.70 - 0.08 * smoothstep(0.55, 1.0, v_top)
            halo_r = math.exp(-(((v_top - 0.30) / 0.045) ** 2)) * (1.0 - smoothstep(0.32, 0.46, abs(u_r - 0.50)))
            tone += 0.22 * halo_r

            edge_dist = min(u_r, 1.0 - u_r)
            tone -= (1.0 - smoothstep(0.03, 0.13, edge_dist)) * 0.09
            border_w = 0.022 * (1.0 - 0.25 * smoothstep(0.80, 1.0, v_top))
            root_fade = smoothstep(0.0, 0.07, v_top)
            ink = (1.0 - smoothstep(border_w * 0.45, border_w * 1.15, edge_dist)) * 0.86 * root_fade

            for line_u, lw, vs, ve, strength in (
                (0.42, 0.0078, 0.05, 0.94, 0.62),
                (0.70, 0.0068, 0.10, 0.90, 0.50),
            ):
                if vs <= v_top <= ve:
                    t_seg = (v_top - vs) / max(1e-4, ve - vs)
                    taper = smoothstep(0.0, 0.08, t_seg) * (1.0 - smoothstep(0.88, 1.0, t_seg))
                    ink = max(ink, (1.0 - smoothstep(lw * 0.4, lw * 1.15, abs(u_r - line_u))) * strength * taper)

            if v_top > 0.96:
                ink = max(ink, smoothstep(0.96, 0.995, v_top) * 0.78)

            r, g, b, a = tone_to_srgb_hair(tone * (1.0 - ink) + 0.03 * ink)
            idx = row_off + px * 4
            pixels[idx : idx + 4] = (r, g, b, a)

    old = bpy.data.images.get(out_path.stem)
    if old:
        bpy.data.images.remove(old)
    img = bpy.data.images.new(out_path.stem, width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


# ------------------------------------------------------------------
# Shared geometry primitives (Mantle/Dome, Ribbons, Ponytail, Bun, Braid)
# ------------------------------------------------------------------

class HeadFrame:
    """Head-relative coordinate helper so recipes work cleanly on both Woman and Man heads."""
    def __init__(self, body_key: str):
        self.body_key = body_key
        if body_key == "man":
            self.cx = 0.0
            self.cy = 0.004
            self.crown_z = 1.780
            self.center_z = 1.658
            self.r_skull = 0.123
            self.chin_z = 1.525
            self.nape_z = 1.535
            self.shoulder_z = 1.410
        else:
            self.cx = 0.0
            self.cy = 0.005
            self.crown_z = 1.648
            self.center_z = 1.530
            self.r_skull = 0.120
            self.chin_z = 1.402
            self.nape_z = 1.415
            self.shoulder_z = 1.300

    def pt(self, az_deg: float, drop_from_crown: float, r_mul: float = 1.0, r_add: float = 0.0) -> tuple[float, float, float]:
        """Point at azimuth (0=front -Y, 90=left +X, 180=back +Y) and vertical drop below crown."""
        az = math.radians(az_deg)
        z = self.crown_z - drop_from_crown
        # Approximate skull radius at height z
        dz = z - self.center_z
        norm_h = max(-1.0, min(1.0, dz / self.r_skull))
        if norm_h >= 0.0:
            skull_r = self.r_skull * math.sqrt(max(0.02, 1.0 - norm_h * norm_h))
        else:
            skull_r = self.r_skull * (1.0 - 0.14 * (-norm_h))
        r = skull_r * r_mul + r_add
        x = self.cx + math.sin(az) * r * 0.99
        y = self.cy - math.cos(az) * r * 1.03
        return (x, y, z)


def build_dome_or_mantle(
    name: str,
    hf: HeadFrame,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    back_drop: float = 0.24,
    side_drop: float = 0.20,
    front_drop: float = 0.055,
    flare_bottom: float = 0.0,
    tuck_bottom: float = 0.0,
    flip_out: float = 0.0,
    part_az_deg: float = 0.0,
    crown_lift: float = 0.004,
    front_open_deg: float = 40.0,
    hem_scallop: float = 0.010,
    segs_u: int = 44,
    segs_v: int = 16,
) -> tuple[bpy.types.Object, Any]:
    """Build a smooth 2D-contoured anime dome/bob/lob/mantle UV-mapped onto the left half of the ink atlas."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    def eval_pt(az: float, t: float, rad_off: float = 0.0) -> Vector:
        ang_front = ((az + math.pi) % (2.0 * math.pi)) - math.pi
        abs_front = abs(ang_front)
        back_w = smoothstep(math.radians(front_open_deg), math.radians(front_open_deg + 52.0), abs_front)
        side_w = math.sin(az) ** 2

        scallop = hem_scallop * (math.sin(5.0 * az + 0.5) + 0.5 * math.cos(9.0 * az)) * back_w
        target_drop = front_drop * (1.0 - back_w) + (back_drop * (1.0 - 0.22 * side_w) + side_drop * 0.22 * side_w + scallop) * back_w
        z_end = hf.crown_z - target_drop

        if t <= 0.36:
            uc = t / 0.36
            phi_max = math.radians(46.0) * (1.0 - back_w) + math.radians(82.0) * back_w
            phi = uc * phi_max
            z = hf.crown_z + crown_lift - hf.r_skull * (1.0 - math.cos(phi))
            base_r = hf.r_skull * math.sin(phi)
        else:
            uf = (t - 0.36) / 0.64
            phi_j = math.radians(46.0) * (1.0 - back_w) + math.radians(82.0) * back_w
            z_j = hf.crown_z + crown_lift - hf.r_skull * (1.0 - math.cos(phi_j))
            r_j = hf.r_skull * math.sin(phi_j)
            z = z_j * (1.0 - uf) + z_end * uf

            # Smooth lower profile: bob tuck-in, lob flip-out, or long romantic flare
            clear_sh = (0.018 if back_drop > 0.34 else 0.004) * smoothstep(0.18, 0.58, uf) * back_w
            tuck = -tuck_bottom * (uf ** 1.6) * back_w
            flare = flare_bottom * (uf ** 1.65) * back_w
            flip = flip_out * smoothstep(0.65, 1.0, uf) * back_w
            wave = (0.008 if back_drop > 0.38 else 0.0) * math.sin(uf * math.pi * 2.1 - 0.4) * smoothstep(0.2, 0.9, uf) * back_w
            base_r = r_j + clear_sh + tuck + flare + flip + wave

        # Very gentle parting crease (drawn line carries the crisp parting detail)
        part_rad = math.radians(part_az_deg)
        d_part = abs(((az - part_rad + math.pi) % (2.0 * math.pi)) - math.pi)
        cz = smoothstep(hf.crown_z - 0.13, hf.crown_z - 0.01, z)
        groove = 0.0020 * math.exp(-((d_part / 0.12) ** 2)) * cz * (1.0 - t * 0.5)
        puff = 0.0042 * math.exp(-(((d_part - 0.48) / 0.45) ** 2)) * cz * smoothstep(0.06, 0.30, t)

        r = max(0.012, base_r + puff - groove + rad_off)
        x = hf.cx + math.sin(az) * r * 0.99
        y = hf.cy - math.cos(az) * r * 1.03
        if back_drop > 0.34 and z < hf.shoulder_z + 0.08 and y > 0.02:
            y += 0.010 * smoothstep(hf.shoulder_z + 0.08, hf.shoulder_z - 0.08, z) * back_w
        return Vector((x, y, z))

    grid_v = []
    grid_uv = []
    for iv in range(segs_v + 1):
        t = max(0.015, iv / segs_v)
        rv, ruv = [], []
        for iu in range(segs_u + 1):
            uc = iu / segs_u
            az = ((uc - 0.5) * 2.0 * math.pi) % (2.0 * math.pi)
            co = Vector((hf.cx, hf.cy - 0.004, hf.crown_z + crown_lift - 0.001)) if iv == 0 else eval_pt(az, t)
            rv.append(bm.verts.new(co))
            ruv.append((0.004 + uc * 0.492, 1.0 - (iv / segs_v)))
        grid_v.append(rv)
        grid_uv.append(ruv)

    for iv in range(segs_v):
        for iu in range(segs_u):
            f = bm.faces.new((grid_v[iv][iu], grid_v[iv][iu + 1], grid_v[iv + 1][iu + 1], grid_v[iv + 1][iu]))
            uvs = (grid_uv[iv][iu], grid_uv[iv][iu + 1], grid_uv[iv + 1][iu + 1], grid_uv[iv + 1][iu])
            u_mid = (iu + 0.5) / segs_u
            is_forehead = abs(u_mid - 0.5) < 0.16 and iv > segs_v - 4
            taper_val = 0.78 if is_forehead else 0.0
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    # Inner hem return
    outer_hem = grid_v[-1]
    inner_hem = []
    for v in outer_hem:
        rad = Vector((v.co.x - hf.cx, v.co.y - hf.cy, 0.0))
        if rad.length > 0.02:
            rad.normalize()
        inner_hem.append(bm.verts.new(v.co - rad * 0.008 + Vector((0.0, 0.0, 0.005))))
    for iu in range(segs_u):
        f = bm.faces.new((outer_hem[iu], outer_hem[iu + 1], inner_hem[iu + 1], inner_hem[iu]))
        for loop in f.loops:
            loop[uv_layer].uv = (0.04, 0.02)
            loop[taper_layer].uv = (1.0, 0.35)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)
    return obj, eval_pt


def eval_catmull_rom(points: list[Vector], samples_per_seg: int) -> list[tuple[Vector, float]]:
    n = len(points)
    if n < 2:
        return [(points[0], 0.0)]
    ext = [points[0] * 2.0 - points[1]] + points + [points[-1] * 2.0 - points[-2]]
    out = []
    segs = n - 1
    for i in range(segs):
        p0, p1, p2, p3 = ext[i], ext[i + 1], ext[i + 2], ext[i + 3]
        steps = samples_per_seg if i < segs - 1 else samples_per_seg + 1
        for s in range(steps):
            u = s / samples_per_seg
            u2, u3 = u * u, u * u * u
            co = 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3)
            out.append((co, (i + u) / segs))
    return out


def interp_scalar(vals: list[float], t: float) -> float:
    n = len(vals)
    if n == 1:
        return vals[0]
    f = clamp01(t) * (n - 1)
    i0 = min(n - 2, int(math.floor(f)))
    a = f - i0
    return vals[i0] * (1.0 - a) + vals[i0 + 1] * a


def add_ribbon(
    name: str,
    ctrl: list[tuple[tuple[float, float, float], float, float]],
    hf: HeadFrame,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    samples_per_seg: int = 4,
    half_width: float = 0.026,
    thickness: float = 0.0046,
    taper_outline: float = 0.14,
) -> bpy.types.Object:
    """Twist-free flat 2D-anime ribbon with continuous edge ink lines and tapered root/tip."""
    pts_in = [Vector(p[0]) for p in ctrl]
    rads_in = [float(p[1]) for p in ctrl]
    tilts_in = [float(p[2]) for p in ctrl]
    sampled = eval_catmull_rom(pts_in, samples_per_seg)
    m = len(sampled)

    prof = [
        (-1.00, -0.15, 0.00),
        (-0.55,  0.65, 0.22),
        ( 0.00,  1.00, 0.50),
        ( 0.55,  0.65, 0.78),
        ( 1.00, -0.15, 1.00),
        ( 0.45, -0.55, 0.55),
        (-0.45, -0.55, 0.45),
    ]
    n_prof = len(prof)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    rings, t_vals = [], []
    prev_x = None
    for i, (co, t_along) in enumerate(sampled):
        tang = sampled[1][0] - sampled[0][0] if i == 0 else (sampled[-1][0] - sampled[-2][0] if i == m - 1 else sampled[i + 1][0] - sampled[i - 1][0])
        tang = tang.normalized() if tang.length_squared > 1e-10 else Vector((0.0, 0.0, -1.0))

        radial = Vector((co.x - hf.cx, co.y - hf.cy, 0.0))
        radial = radial.normalized() if radial.length_squared > 1e-6 else Vector((0.0, -1.0, 0.0))
        cb = clamp01((co.z - (hf.crown_z - 0.08)) / 0.085)
        out_dir = (radial * (1.0 - 0.50 * cb) + Vector((0.0, 0.0, 0.50 * cb))).normalized()

        out_ax = out_dir - tang * out_dir.dot(tang)
        out_ax = out_ax.normalized() if out_ax.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
        x_ax = tang.cross(out_ax).normalized()
        if prev_x is not None and x_ax.dot(prev_x) < 0.0:
            x_ax, out_ax = -x_ax, -out_ax
        prev_x = x_ax

        ex = math.radians(interp_scalar(tilts_in, t_along))
        if abs(ex) > 1e-5:
            ca, sa = math.cos(ex), math.sin(ex)
            x_ax, out_ax = x_ax * ca + out_ax * sa, -x_ax * sa + out_ax * ca

        rv = interp_scalar(rads_in, t_along)
        w = half_width * rv
        th = thickness * (0.35 + 0.65 * rv)
        rings.append([bm.verts.new(co + x_ax * (px * w) + out_ax * (py * th)) for px, py, _ in prof])
        t_vals.append(t_along)

    for i in range(m - 1):
        r0, r1 = rings[i], rings[i + 1]
        v0, v1 = 1.0 - t_vals[i], 1.0 - t_vals[i + 1]
        ef0 = max(1.0 - smoothstep(0.0, 0.12, t_vals[i]), smoothstep(0.84, 1.0, t_vals[i])) * 0.70
        ef1 = max(1.0 - smoothstep(0.0, 0.12, t_vals[i + 1]), smoothstep(0.84, 1.0, t_vals[i + 1])) * 0.70
        tp0 = taper_outline + (1.0 - taper_outline) * ef0
        tp1 = taper_outline + (1.0 - taper_outline) * ef1
        for k in range(n_prof):
            nk = (k + 1) % n_prof
            f = bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
            uk = 0.65 if k >= 4 else (0.504 + prof[k][2] * 0.492)
            unk = 0.65 if k >= 4 else (0.504 + prof[nk][2] * 0.492)
            f.loops[0][uv_layer].uv = (uk, v0)
            f.loops[1][uv_layer].uv = (unk, v0)
            f.loops[2][uv_layer].uv = (unk, v1)
            f.loops[3][uv_layer].uv = (uk, v1)
            f.loops[0][taper_layer].uv = (1.0, 1.0 - tp0)
            f.loops[1][taper_layer].uv = (1.0, 1.0 - tp0)
            f.loops[2][taper_layer].uv = (1.0, 1.0 - tp1)
            f.loops[3][taper_layer].uv = (1.0, 1.0 - tp1)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)
    return obj


def mirror_ctrl(ctrl: list[tuple[tuple[float, float, float], float, float]]):
    return [((-x, y, z), r, -t) for ((x, y, z), r, t) in ctrl]


def add_sculpted_bun(
    name: str,
    center: tuple[float, float, float],
    radii: tuple[float, float, float],
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
) -> bpy.types.Object:
    """Smooth sculpted chignon/bun ellipsoid mapped onto the left half of the ink atlas."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")
    bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=1.0)
    cx, cy, cz = center
    rx, ry, rz = radii
    for v in bm.verts:
        ang = math.atan2(v.co.y, v.co.x)
        twirl = 1.0 + 0.05 * math.sin(6.0 * ang + v.co.z * 3.0)
        v.co = Vector((cx + v.co.x * rx * twirl, cy + v.co.y * ry * twirl, cz + v.co.z * rz))
    for f in bm.faces:
        for loop in f.loops:
            p = loop.vert.co - Vector(center)
            u = ((math.atan2(p.x, -p.y) / (2.0 * math.pi)) + 0.5) * 0.48 + 0.01
            vv = clamp01(0.5 + p.z / (2.2 * rz))
            loop[uv_layer].uv = (u, vv)
            loop[taper_layer].uv = (1.0, 1.0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)
    return obj


def add_braid(
    name: str,
    start: Vector,
    end: Vector,
    hf: HeadFrame,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    links: int = 8,
    radius: float = 0.018,
    side_sign: float = 1.0,
) -> None:
    """Build a crisp interlocking anime braid from alternating sculpted plait beads + wispy tail tip."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    for i in range(links):
        t = i / max(1, links - 1)
        pos = start.lerp(end, t)
        # Bow gracefully around the front of the shoulder/collarbone so braids sit cleanly over the shirt
        pos.x += side_sign * 0.048 * math.sin(t * math.pi)
        pos.y -= 0.064 * math.sin(t * math.pi * 0.78)
        r = radius * (1.0 - 0.30 * t)
        off_x = (0.0075 if i % 2 == 0 else -0.0075) * (1.0 - 0.25 * t)
        sub = bmesh.new()
        bmesh.ops.create_uvsphere(sub, u_segments=12, v_segments=8, radius=1.0)
        for v in sub.verts:
            v.co = Vector((pos.x + off_x + v.co.x * r * 1.15, pos.y + v.co.y * r * 0.90, pos.z + v.co.z * r * 1.38))
        # Copy into main bm
        vmap = [bm.verts.new(v.co) for v in sub.verts]
        for f in sub.faces:
            nf = bm.faces.new([vmap[v.index] for v in f.verts])
            for loop in nf.loops:
                u_a = 0.56 + 0.38 * clamp01(0.5 + (loop.vert.co.x - pos.x) / (2.4 * r))
                v_a = clamp01(1.0 - t)
                loop[uv_layer].uv = (u_a, v_a)
                loop[taper_layer].uv = (1.0, 0.90)
        sub.free()

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)

    # Wispy brush tip below the braid tie
    tip_ctrl = [
        ((end.x, end.y, end.z + 0.012), 0.52, 0.0),
        ((end.x + side_sign * 0.010, end.y - 0.006, end.z - 0.032), 0.72, side_sign * 8.0),
        ((end.x + side_sign * 0.022, end.y - 0.004, end.z - 0.072), 0.06, side_sign * 14.0),
    ]
    add_ribbon(name + "_Tip", tip_ctrl, hf, hair_col, hair_mat, samples_per_seg=4, half_width=0.020, thickness=0.0045, taper_outline=0.16)


def add_airy_bangs(
    prefix: str,
    hf: HeadFrame,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    drop: float = 0.125,
    span_deg: float = 42.0,
    count: int = 7,
    width: float = 0.019,
    part_bias_deg: float = 0.0,
    sweep_deg: float = 0.0,
    lift_root: float = 0.0,
) -> None:
    """Varied-width airy anime bangs with natural forehead breathing gaps (never a solid helmet wall!)."""
    for i in range(count):
        frac = -1.0 + 2.0 * i / max(1, count - 1)
        az0 = part_bias_deg + frac * span_deg
        # Vary lock lengths & widths organically so bangs breathe naturally
        is_outer = abs(frac) > 0.72
        d_cur = drop * (1.28 if is_outer else (0.94 + 0.12 * math.sin(i * 2.3 + 0.6)))
        w_cur = width * (1.22 if is_outer else (0.76 + 0.28 * abs(math.cos(i * 1.7))))
        az_mid = az0 + sweep_deg * 0.55 + (frac * 5.0 if is_outer else 0.0)
        az_tip = az0 + sweep_deg + (frac * 8.0 if is_outer else 0.0)

        p0 = hf.pt(az0 * 0.45, 0.026, r_mul=0.92, r_add=-0.004)  # tucked inside crown
        p1 = hf.pt(az0 * 0.85, 0.042 - lift_root, r_mul=1.02, r_add=0.010)
        p2 = hf.pt(az_mid, d_cur * 0.64, r_mul=1.03, r_add=0.013)
        p3 = hf.pt(az_tip, d_cur, r_mul=1.01, r_add=0.008)
        ctrl = [
            (p0, 0.16, 0.0),
            (p1, 0.92, 0.0),
            (p2, 0.86, 0.0),
            (p3, 0.08, 0.0),
        ]
        add_ribbon(f"{prefix}_Bang_{i}", ctrl, hf, hair_col, hair_mat, samples_per_seg=4, half_width=w_cur, thickness=0.0042, taper_outline=0.28)


def add_curtain_pair(
    prefix: str,
    hf: HeadFrame,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    drop: float = 0.24,
    part_az_deg: float = 0.0,
    width: float = 0.028,
    inward_hook: float = 0.016,
) -> None:
    """Sweeping centre/off-centre curtain bangs arching cleanly off the forehead."""
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        p0 = hf.pt(part_az_deg + sgn * 2.0, 0.030, r_mul=0.88, r_add=-0.005)
        p1 = hf.pt(part_az_deg + sgn * 16.0, 0.048, r_mul=1.02, r_add=0.010)
        p2 = hf.pt(part_az_deg + sgn * 36.0, drop * 0.44, r_mul=1.04, r_add=0.014)
        p3 = hf.pt(part_az_deg + sgn * 50.0, drop * 0.78, r_mul=1.04, r_add=0.012)
        p4_raw = hf.pt(part_az_deg + sgn * 44.0, drop, r_mul=1.01, r_add=0.006)
        p4 = (p4_raw[0] - sgn * inward_hook, p4_raw[1] - 0.004, p4_raw[2])
        ctrl = [
            (p0, 0.16, 0.0),
            (p1, 0.96, sgn * 3.0),
            (p2, 1.08, sgn * 6.0),
            (p3, 0.72, -sgn * 4.0),
            (p4, 0.06, -sgn * 10.0),
        ]
        add_ribbon(f"{prefix}_Curtain_{tag}", ctrl, hf, hair_col, hair_mat, samples_per_seg=5, half_width=width, thickness=0.0046, taper_outline=0.22)


def add_cheek_locks(
    prefix: str,
    hf: HeadFrame,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    drop: float = 0.28,
    width: float = 0.024,
    curl_in: float = 0.012,
) -> None:
    """Soft face-framing cheek locks emerging cleanly from inside temples."""
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        p0 = hf.pt(sgn * 54.0, 0.055, r_mul=0.92, r_add=-0.004)
        p1 = hf.pt(sgn * 62.0, 0.115, r_mul=1.04, r_add=0.011)
        p2 = hf.pt(sgn * 64.0, drop * 0.68, r_mul=1.05, r_add=0.012)
        p3_raw = hf.pt(sgn * 56.0, drop, r_mul=1.02, r_add=0.007)
        p3 = (p3_raw[0] - sgn * curl_in, p3_raw[1] - 0.008, p3_raw[2])
        ctrl = [
            (p0, 0.14, 0.0),
            (p1, 0.96, sgn * 4.0),
            (p2, 0.88, -sgn * 3.0),
            (p3, 0.06, -sgn * 10.0),
        ]
        add_ribbon(f"{prefix}_Cheek_{tag}", ctrl, hf, hair_col, hair_mat, samples_per_seg=4, half_width=width, thickness=0.0046, taper_outline=0.18)


def add_ponytail(
    prefix: str,
    anchor: Vector,
    hf: HeadFrame,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    length: float = 0.42,
    arch_out: float = 0.11,
    strand_count: int = 5,
    width: float = 0.032,
) -> None:
    """Lush cascading ponytail emerging from a small hair-tie knot at `anchor`."""
    # Small neat hair-tie knot
    add_sculpted_bun(f"{prefix}_Knot", (anchor.x, anchor.y, anchor.z), (0.026, 0.024, 0.022), hair_col, hair_mat)

    for i in range(strand_count):
        frac = -1.0 + 2.0 * i / max(1, strand_count - 1)
        spread_x = frac * 0.065
        spread_y = 0.018 * (1.0 - abs(frac))
        len_i = length * (1.0 - 0.10 * abs(frac))
        p0 = (anchor.x, anchor.y - 0.006, anchor.z)
        p1 = (anchor.x + spread_x * 0.35, anchor.y + arch_out * 0.72 + spread_y, anchor.z + arch_out * 0.25)
        p2 = (anchor.x + spread_x * 0.78, anchor.y + arch_out * 1.10 + spread_y, anchor.z - len_i * 0.36)
        p3 = (anchor.x + spread_x * 1.05, anchor.y + arch_out * 1.18 + spread_y * 0.6, anchor.z - len_i * 0.74)
        p4 = (anchor.x + spread_x * 1.18, anchor.y + arch_out * 1.32 + spread_y * 0.4, anchor.z - len_i)
        ctrl = [
            (p0, 0.28, 0.0),
            (p1, 0.96, 0.0),
            (p2, 1.15, 0.0),
            (p3, 0.78, 0.0),
            (p4, 0.08, 0.0),
        ]
        add_ribbon(f"{prefix}_Tail_{i}", ctrl, hf, hair_col, hair_mat, samples_per_seg=5, half_width=width, thickness=0.0052, taper_outline=0.10)


def add_mantle_accents(
    prefix: str,
    eval_mantle: Any,
    hf: HeadFrame,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    azimuths: list[float],
    t_start: float = 0.34,
    width: float = 0.027,
    flare_add: float = 0.010,
    drop_past_hem: float = 0.018,
) -> None:
    """Strictly-outside mantle-hugging wave ribbons (100% continuous in 3D space)."""
    for idx, az_deg in enumerate(azimuths):
        t_stops = [t_start, t_start + 0.10, t_start + 0.32, t_start + 0.56, 1.00, 1.04]
        rads = [0.12, 0.72, 1.00, 0.86, 0.42, 0.06]
        base_off = 0.008 if drop_past_hem > 0.005 else 0.006
        offs = [-0.004, base_off, base_off + 0.002, base_off + 0.004 + flare_add * 0.4, base_off + 0.006 + flare_add, base_off + 0.007 + flare_add]
        wave_sgn = 1.0 if idx % 2 == 0 else -1.0
        pts = []
        for k, t in enumerate(t_stops):
            tc = min(1.0, t)
            kk = (tc - t_start) / max(1e-4, 1.0 - t_start)
            az = math.radians(az_deg + wave_sgn * 4.0 * math.sin(kk * math.pi * 1.8))
            p = eval_mantle(az, tc, offs[k])
            if t > 1.0:
                p.z -= drop_past_hem
            pts.append(((p.x, p.y, p.z), rads[k], 0.0))
        add_ribbon(f"{prefix}_Wave_{idx}", pts, hf, hair_col, hair_mat, samples_per_seg=4, half_width=width, thickness=0.0048, taper_outline=0.12)


# ------------------------------------------------------------------
# Per-cut recipes (F02–F10 & M01–M10)
# ------------------------------------------------------------------

def build_cut_geometry(code: str, hf: HeadFrame, hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> None:
    # ---- FEMALE (F02–F10) ----
    if code == "F02":  # Tulip bob (Unfussed): smooth rounded chin-length bob + airy straight bangs
        build_dome_or_mantle("F02_Bob", hf, hair_col, hair_mat, back_drop=0.255, side_drop=0.235, front_drop=0.055, tuck_bottom=0.022, hem_scallop=0.005)
        add_airy_bangs("F02", hf, hair_col, hair_mat, drop=0.122, span_deg=44.0, count=7, width=0.020)
        add_cheek_locks("F02", hf, hair_col, hair_mat, drop=0.245, width=0.024, curl_in=0.018)

    elif code == "F03":  # High cascade (Boundless Resolve Long Hair): sleek tied-back crown + high cascading ponytail
        build_dome_or_mantle("F03_Crown", hf, hair_col, hair_mat, back_drop=0.225, side_drop=0.200, front_drop=0.050, tuck_bottom=0.012, front_open_deg=44.0, hem_scallop=0.004)
        add_curtain_pair("F03", hf, hair_col, hair_mat, drop=0.215, part_az_deg=6.0, width=0.024, inward_hook=0.010)
        add_airy_bangs("F03", hf, hair_col, hair_mat, drop=0.112, span_deg=26.0, count=4, width=0.014, sweep_deg=8.0)
        add_ponytail("F03", Vector((0.0, 0.118, hf.crown_z - 0.032)), hf, hair_col, hair_mat, length=0.45, arch_out=0.11, strand_count=5, width=0.030)

    elif code == "F04":  # Flipped layers (Orange Passion Mid-length): shoulder-length lob with soft outward-flipped ends
        _, ev = build_dome_or_mantle("F04_Lob", hf, hair_col, hair_mat, back_drop=0.365, side_drop=0.330, front_drop=0.055, flare_bottom=0.018, flip_out=0.028, hem_scallop=0.010)
        add_curtain_pair("F04", hf, hair_col, hair_mat, drop=0.235, part_az_deg=-4.0, width=0.028, inward_hook=0.012)
        add_cheek_locks("F04", hf, hair_col, hair_mat, drop=0.320, width=0.026, curl_in=-0.016)  # outward flip!
        add_mantle_accents("F04", ev, hf, hair_col, hair_mat, [104.0, 146.0, 214.0, 256.0], t_start=0.36, width=0.026, flare_add=0.014)

    elif code == "F05":  # Half-up waves (Polyphonic Variations Long): long flowing waves + half-up gathered back knot & tail
        _, ev = build_dome_or_mantle("F05_Long", hf, hair_col, hair_mat, back_drop=0.475, side_drop=0.420, front_drop=0.055, flare_bottom=0.034, hem_scallop=0.012)
        add_curtain_pair("F05", hf, hair_col, hair_mat, drop=0.240, part_az_deg=8.0, width=0.026, inward_hook=0.012)
        add_cheek_locks("F05", hf, hair_col, hair_mat, drop=0.350, width=0.025, curl_in=0.010)
        add_ponytail("F05_Half", Vector((0.0, 0.130, hf.crown_z - 0.110)), hf, hair_col, hair_mat, length=0.34, arch_out=0.075, strand_count=3, width=0.026)
        add_mantle_accents("F05", ev, hf, hair_col, hair_mat, [105.0, 255.0], t_start=0.34, width=0.026, flare_add=0.012)

    elif code == "F06":  # Side pixie (Fervent Fighter Short Hair): sleek short feathered pixie/tomboy cut
        build_dome_or_mantle("F06_Pixie", hf, hair_col, hair_mat, back_drop=0.228, side_drop=0.190, front_drop=0.050, tuck_bottom=0.014, part_az_deg=-18.0, hem_scallop=0.006)
        add_airy_bangs("F06", hf, hair_col, hair_mat, drop=0.118, span_deg=44.0, count=7, width=0.018, part_bias_deg=-6.0, sweep_deg=14.0)
        add_cheek_locks("F06", hf, hair_col, hair_mat, drop=0.195, width=0.019, curl_in=0.010)

    elif code == "F07":  # Low chignon (Fireflies of Hope Long Hair): sleek low nape bun + soft front wisps
        build_dome_or_mantle("F07_Crown", hf, hair_col, hair_mat, back_drop=0.232, side_drop=0.195, front_drop=0.052, tuck_bottom=0.016, hem_scallop=0.004)
        add_airy_bangs("F07", hf, hair_col, hair_mat, drop=0.115, span_deg=38.0, count=6, width=0.018, sweep_deg=5.0)
        add_cheek_locks("F07", hf, hair_col, hair_mat, drop=0.225, width=0.020, curl_in=0.012)
        add_sculpted_bun("F07_Chignon", (0.0, 0.132, hf.crown_z - 0.215), (0.052, 0.044, 0.046), hair_col, hair_mat)

    elif code == "F08":  # Princess fringe (Long Hair With Bangs): sleek hime long hair + wispy bangs + cheek hime locks
        _, ev = build_dome_or_mantle("F08_Long", hf, hair_col, hair_mat, back_drop=0.490, side_drop=0.450, front_drop=0.052, flare_bottom=0.022, hem_scallop=0.007)
        add_airy_bangs("F08", hf, hair_col, hair_mat, drop=0.126, span_deg=44.0, count=8, width=0.019)
        add_cheek_locks("F08", hf, hair_col, hair_mat, drop=0.255, width=0.026, curl_in=0.010)  # classic hime locks!
        add_mantle_accents("F08", ev, hf, hair_col, hair_mat, [104.0, 148.0, 212.0, 256.0], t_start=0.34, width=0.026, flare_add=0.008)

    elif code == "F09":  # Low ponytail (Gentle Ponytail): sleek parted crown + gentle low nape ponytail
        build_dome_or_mantle("F09_Crown", hf, hair_col, hair_mat, back_drop=0.235, side_drop=0.200, front_drop=0.052, tuck_bottom=0.016, part_az_deg=12.0, hem_scallop=0.004)
        add_curtain_pair("F09", hf, hair_col, hair_mat, drop=0.210, part_az_deg=10.0, width=0.024, inward_hook=0.012)
        add_airy_bangs("F09", hf, hair_col, hair_mat, drop=0.112, span_deg=30.0, count=5, width=0.016, sweep_deg=-8.0)
        add_ponytail("F09", Vector((0.0, 0.126, hf.crown_z - 0.220)), hf, hair_col, hair_mat, length=0.26, arch_out=0.065, strand_count=4, width=0.026)

    elif code == "F10":  # Twin braids (Autumn Veins Long Hair): sleek crown + airy bangs + twin forward-draped braids
        build_dome_or_mantle("F10_Crown", hf, hair_col, hair_mat, back_drop=0.242, side_drop=0.215, front_drop=0.052, tuck_bottom=0.018, hem_scallop=0.005)
        add_airy_bangs("F10", hf, hair_col, hair_mat, drop=0.122, span_deg=44.0, count=7, width=0.019)
        add_cheek_locks("F10", hf, hair_col, hair_mat, drop=0.215, width=0.019, curl_in=0.012)
        add_braid("F10_Braid_L", Vector((0.106, 0.036, hf.crown_z - 0.205)), Vector((0.118, -0.102, hf.crown_z - 0.420)), hf, hair_col, hair_mat, links=11, radius=0.019, side_sign=1.0)
        add_braid("F10_Braid_R", Vector((-0.106, 0.036, hf.crown_z - 0.205)), Vector((-0.118, -0.102, hf.crown_z - 0.420)), hf, hair_col, hair_mat, links=11, radius=0.019, side_sign=-1.0)

    # ---- MALE (M01–M10) ----
    elif code == "M01":  # Side part: clean 7:3 side part exposing forehead + swept bangs + neat tapered nape
        build_dome_or_mantle("M01_Crown", hf, hair_col, hair_mat, back_drop=0.232, side_drop=0.185, front_drop=0.050, tuck_bottom=0.014, part_az_deg=24.0, front_open_deg=46.0, hem_scallop=0.004)
        add_airy_bangs("M01", hf, hair_col, hair_mat, drop=0.112, span_deg=44.0, count=6, width=0.020, part_bias_deg=4.0, sweep_deg=-18.0, lift_root=0.008)
        add_cheek_locks("M01", hf, hair_col, hair_mat, drop=0.185, width=0.017, curl_in=0.008)

    elif code == "M02":  # Tousled crop (Everyday Short Hair): soft layered everyday commuter short cut
        build_dome_or_mantle("M02_Crown", hf, hair_col, hair_mat, back_drop=0.238, side_drop=0.195, front_drop=0.052, tuck_bottom=0.012, hem_scallop=0.006)
        add_airy_bangs("M02", hf, hair_col, hair_mat, drop=0.122, span_deg=46.0, count=8, width=0.018, sweep_deg=5.0)
        add_cheek_locks("M02", hf, hair_col, hair_mat, drop=0.195, width=0.018, curl_in=0.008)

    elif code == "M03":  # Centre wings (Offbeat District Short Hair): Korean/anime comma-curtain centre part
        build_dome_or_mantle("M03_Crown", hf, hair_col, hair_mat, back_drop=0.246, side_drop=0.205, front_drop=0.052, tuck_bottom=0.010, part_az_deg=0.0, front_open_deg=44.0, hem_scallop=0.006)
        add_curtain_pair("M03", hf, hair_col, hair_mat, drop=0.175, part_az_deg=0.0, width=0.026, inward_hook=0.016)
        add_airy_bangs("M03", hf, hair_col, hair_mat, drop=0.115, span_deg=38.0, count=5, width=0.016)
        add_cheek_locks("M03", hf, hair_col, hair_mat, drop=0.205, width=0.019, curl_in=0.010)

    elif code == "M04":  # Long sweep (Boundless Resolve Short): relaxed medium-short layered sweep
        _, ev = build_dome_or_mantle("M04_Crown", hf, hair_col, hair_mat, back_drop=0.285, side_drop=0.235, front_drop=0.054, flare_bottom=0.008, hem_scallop=0.008)
        add_curtain_pair("M04", hf, hair_col, hair_mat, drop=0.205, part_az_deg=-6.0, width=0.026, inward_hook=0.012)
        add_cheek_locks("M04", hf, hair_col, hair_mat, drop=0.235, width=0.021, curl_in=0.008)
        add_mantle_accents("M04", ev, hf, hair_col, hair_mat, [132.0, 180.0, 228.0], t_start=0.45, width=0.022, flare_add=0.0, drop_past_hem=0.0)

    elif code == "M05":  # Textured quiff (Hedgehog): sleek undercut sides + brushed-up quiff covering hairline cleanly
        build_dome_or_mantle("M05_Crown", hf, hair_col, hair_mat, back_drop=0.218, side_drop=0.180, front_drop=0.088, tuck_bottom=0.016, crown_lift=0.010, front_open_deg=26.0, hem_scallop=0.003)
        # Sleek brushed-up quiff locks rising cleanly right from the forehead hairline!
        for i in range(7):
            frac = -1.0 + 2.0 * i / 6.0
            az = frac * 42.0
            p0 = hf.pt(az * 0.85, 0.092, r_mul=0.98, r_add=0.004)
            p1 = hf.pt(az * 0.94, 0.050, r_mul=1.06, r_add=0.014)
            p2 = hf.pt(az * 0.82 + 10.0, -0.004 - 0.012 * (1.0 - abs(frac)), r_mul=0.94, r_add=0.018)
            p3 = hf.pt(az * 0.60 + 18.0, -0.018 - 0.012 * (1.0 - abs(frac)), r_mul=0.68, r_add=0.012)
            add_ribbon(f"M05_Quiff_{i}", [(p0, 0.35, 0.0), (p1, 1.02, 0.0), (p2, 0.90, 0.0), (p3, 0.08, 0.0)], hf, hair_col, hair_mat, samples_per_seg=4, half_width=0.022, thickness=0.0052, taper_outline=0.20)
        add_cheek_locks("M05", hf, hair_col, hair_mat, drop=0.165, width=0.016, curl_in=0.006)

    elif code == "M06":  # Wolf cut (Wildpeak Echoes Short Hair): feathered bangs + soft tapered wolf nape
        _, ev = build_dome_or_mantle("M06_Wolf", hf, hair_col, hair_mat, back_drop=0.315, side_drop=0.220, front_drop=0.054, flare_bottom=0.016, flip_out=0.014, hem_scallop=0.010)
        add_airy_bangs("M06", hf, hair_col, hair_mat, drop=0.130, span_deg=46.0, count=8, width=0.018, sweep_deg=-6.0)
        add_cheek_locks("M06", hf, hair_col, hair_mat, drop=0.225, width=0.021, curl_in=0.006)
        add_mantle_accents("M06", ev, hf, hair_col, hair_mat, [138.0, 168.0, 192.0, 222.0], t_start=0.42, width=0.022, flare_add=0.002, drop_past_hem=0.0)

    elif code == "M07":  # Tapered crop (Grounded): clean short tapered commuter crop
        build_dome_or_mantle("M07_Crop", hf, hair_col, hair_mat, back_drop=0.218, side_drop=0.172, front_drop=0.048, tuck_bottom=0.016, front_open_deg=48.0, hem_scallop=0.004)
        add_airy_bangs("M07", hf, hair_col, hair_mat, drop=0.104, span_deg=42.0, count=7, width=0.017, sweep_deg=10.0)

    elif code == "M08":  # Round crop (White Flash Short Hair): neat rounded straight-fringe cut with wispy gaps
        build_dome_or_mantle("M08_Round", hf, hair_col, hair_mat, back_drop=0.242, side_drop=0.205, front_drop=0.052, tuck_bottom=0.018, hem_scallop=0.005)
        add_airy_bangs("M08", hf, hair_col, hair_mat, drop=0.128, span_deg=48.0, count=8, width=0.019)
        add_cheek_locks("M08", hf, hair_col, hair_mat, drop=0.200, width=0.019, curl_in=0.012)

    elif code == "M09":  # Spiky crop (Spikey Hair): crisp short athletic buzz-tapered sides + forward short spikes
        build_dome_or_mantle("M09_Buzz", hf, hair_col, hair_mat, back_drop=0.212, side_drop=0.172, front_drop=0.084, tuck_bottom=0.016, crown_lift=0.006, front_open_deg=26.0, hem_scallop=0.003)
        for i in range(8):
            frac = -1.0 + 2.0 * i / 7.0
            az = frac * 44.0
            p0 = hf.pt(az * 0.85, 0.088, r_mul=0.98, r_add=0.004)
            p1 = hf.pt(az * 0.94, 0.044, r_mul=1.05, r_add=0.013)
            p2 = hf.pt(az, 0.002 - 0.008 * (1.0 - abs(frac)), r_mul=0.96, r_add=0.018)
            add_ribbon(f"M09_Spike_{i}", [(p0, 0.34, 0.0), (p1, 0.94, 0.0), (p2, 0.08, 0.0)], hf, hair_col, hair_mat, samples_per_seg=3, half_width=0.020, thickness=0.0050, taper_outline=0.22)
        add_cheek_locks("M09", hf, hair_col, hair_mat, drop=0.160, width=0.015, curl_in=0.006)

    elif code == "M10":  # Comma part (Sun-Veiled Stealth Short): sleek modern asymmetric comma-part cut
        build_dome_or_mantle("M10_Crown", hf, hair_col, hair_mat, back_drop=0.244, side_drop=0.202, front_drop=0.052, tuck_bottom=0.012, part_az_deg=-16.0, front_open_deg=44.0, hem_scallop=0.005)
        add_curtain_pair("M10", hf, hair_col, hair_mat, drop=0.168, part_az_deg=-14.0, width=0.025, inward_hook=0.022)
        add_airy_bangs("M10", hf, hair_col, hair_mat, drop=0.118, span_deg=34.0, count=5, width=0.017, part_bias_deg=6.0, sweep_deg=-10.0)
        add_cheek_locks("M10", hf, hair_col, hair_mat, drop=0.205, width=0.020, curl_in=0.012)


ALL_REMAINING_CUTS = [
    "F02", "F03", "F04", "F05", "F06", "F07", "F08", "F09", "F10",
    "M01", "M02", "M03", "M04", "M05", "M06", "M07", "M08", "M09", "M10",
]


def main() -> None:
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]
    built = []

    # Generate two crisp shared-quality dye-compatible 1024x1024 ink atlases per cut (customized part_u)
    part_u_map = {
        "F02": 0.50, "F03": 0.52, "F04": 0.49, "F05": 0.52, "F06": 0.44,
        "F07": 0.50, "F08": 0.50, "F09": 0.53, "F10": 0.50,
        "M01": 0.57, "M02": 0.50, "M03": 0.50, "M04": 0.48, "M05": 0.50,
        "M06": 0.50, "M07": 0.52, "M08": 0.50, "M09": 0.50, "M10": 0.45,
    }

    for code in ALL_REMAINING_CUTS:
        is_male = code.startswith("M")
        cut_idx = int(code[1:]) - 1
        body_key = "man" if is_male else "woman"
        template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
        bpy.ops.wm.open_mainfile(filepath=str(template_path))

        scene = bpy.context.scene
        scene["metro_asset_kind"] = "hair"
        scene["metro_asset_id"] = code
        scene["metro_source_body"] = body_key
        scene["metro_hair_normal_smooth"] = 0.90

        atlas_path = HAIR_SRC_DIR / f"{code}_hair_atlas.png"
        if not atlas_path.exists():
            generate_shared_ink_atlas(atlas_path, part_u=part_u_map.get(code, 0.50), size=2048)
        hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)

        # Keep current procedural hair in CurrentReference for artist comparison
        cur_entry = next(
            (h for h in manifest["hairs"] if h["body"] == body_key and h["cutIndex"] == cut_idx and not h["hatCompressed"]),
            None,
        )
        if cur_entry is not None:
            cur_col = ensure_collection("CurrentReference")
            cur_obj = import_anpm_as_mesh_object(
                MODEL_PUBLIC_ROOT / cur_entry["mesh"],
                name=f"Current_{code}",
                bone_names=bone_names,
                armature_obj=bpy.data.objects.get("Armature"),
                material=hair_mat,
                collection=cur_col,
            )
            cur_obj.hide_render = True
            cur_obj.hide_viewport = True

        hair_col = ensure_collection("Hair")
        hf = HeadFrame(body_key)
        build_cut_geometry(code, hf, hair_col, hair_mat)

        out_blend = HAIR_SRC_DIR / f"{code}.blend"
        bpy.ops.wm.save_as_mainfile(filepath=str(out_blend))
        built.append({"code": code, "body": body_key, "objects": len(hair_col.objects)})
        print(f"BUILT_HAIR {code} objects={len(hair_col.objects)}")

    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "count": len(built), "hairs": built}))


if __name__ == "__main__":
    main()
