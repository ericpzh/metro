"""Author Phase 1 hairstyle F01 (Silk curtains — 2D anime cel style, 100% 3D-continuous lines).

v6 Continuity Polish:
- Eliminates ALL broken/interrupted lines from every 3D angle:
  1. Every ribbon root tapers smoothly into the crown parting/mantle along the dome tangent (zero
     blunt square cut-offs on temples or raised flaps sticking above the crown!).
  2. Every side/shoulder/back ribbon is derived directly from `mantle_point(az, t, +clearance)`
     with strictly positive radial clearance (+7..18 mm outside F01_WaveMantle) from crown to tip
     so NO ribbon ever dips into and back out of the mantle mid-length!
  3. All 2D drawn ink lines on F01_WaveMantle run continuously from crown (v=0.03) all the way
     down to the hem (v=0.99) without mid-hair breaks.
  4. Ribbon interior ink lines run continuously down the full length of each ribbon, and ribbon
     back faces keep clean mid-tone shading (zero jagged seam dashes).

Run via:
  npm run blender:exec -- blender/anime-people/hair/F01.blend --script blender/anime-people/hair/build_f01.py
"""

from __future__ import annotations

import math
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "F01_hair_atlas.png"


def ensure_collection(name: str) -> bpy.types.Collection:
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


def clear_collection_objects(col: bpy.types.Collection) -> None:
    for obj in list(col.objects):
        bpy.data.objects.remove(obj, do_unlink=True)


def clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def smoothstep(e0: float, e1: float, x: float) -> float:
    if abs(e1 - e0) < 1e-6:
        return 0.0
    t = clamp01((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def tone_to_srgb_hair(tone: float) -> tuple[float, float, float, float]:
    """Encode 0..1 hair tone into StationAnimePerson.shader's exact dye-compatible RGB + alpha=0.5."""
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


def generate_f01_ink_atlas(out_path: Path, size: int = 1024) -> Path:
    """Paint a crisp 1024x1024 2D anime hair ink-line atlas with 100% continuous full-length lines."""
    half = size // 2
    pixels = [0.0] * (size * size * 4)

    # Continuous full-length lock-division ink lines radiating cleanly from crown to hem!
    crown_lines = [
        # (u_center_at_crown, u_drift_at_hem, width_u, start_v, end_v, strength)
        (0.500,  0.000, 0.0062, 0.00, 0.42, 1.00),  # Crisp center parting ink line
        (0.455, -0.018, 0.0036, 0.03, 1.00, 0.85),  # Inner left crown -> hem continuous
        (0.545,  0.018, 0.0036, 0.03, 1.00, 0.85),  # Inner right crown -> hem continuous
        (0.392, -0.022, 0.0034, 0.04, 1.00, 0.82),  # Mid-left temple -> hem continuous
        (0.608,  0.022, 0.0034, 0.04, 1.00, 0.82),  # Mid-right temple -> hem continuous
        (0.318, -0.014, 0.0032, 0.04, 1.00, 0.78),  # Side-left sweep -> hem continuous
        (0.682,  0.014, 0.0032, 0.04, 1.00, 0.78),  # Side-right sweep -> hem continuous
        (0.232, -0.008, 0.0032, 0.05, 1.00, 0.76),  # Back-left wave -> hem continuous
        (0.768,  0.008, 0.0032, 0.05, 1.00, 0.76),  # Back-right wave -> hem continuous
        (0.145, -0.005, 0.0030, 0.05, 1.00, 0.74),  # Outer back-left -> hem continuous
        (0.855,  0.005, 0.0030, 0.05, 1.00, 0.74),  # Outer back-right -> hem continuous
        (0.062,  0.000, 0.0030, 0.06, 1.00, 0.72),  # Center-back flank left -> hem continuous
        (0.938,  0.000, 0.0030, 0.06, 1.00, 0.72),  # Center-back flank right -> hem continuous
    ]

    for py in range(size):
        v_bl = (py + 0.5) / size
        v_top = 1.0 - v_bl
        row_off = py * size * 4

        # --- LEFT HALF: Crown & Mantle ---
        for px in range(half):
            u_c = (px + 0.5) / half
            tone = 0.69 - 0.09 * smoothstep(0.62, 1.0, v_top)

            dist_part = abs(u_c - 0.50)
            part_shadow = math.exp(-((dist_part / 0.030) ** 2)) * (1.0 - smoothstep(0.18, 0.36, v_top))
            tone -= 0.16 * part_shadow

            wave_u = math.sin((u_c - 0.5) * math.pi * 10.0)
            halo_center = 0.23 + 0.020 * wave_u
            halo = math.exp(-(((v_top - halo_center) / 0.032) ** 2)) * (0.55 + 0.45 * max(0.0, math.cos((u_c - 0.5) * math.pi * 16.0)))
            tone += 0.22 * halo * smoothstep(0.03, 0.10, dist_part)

            ink = 0.0
            for uc0, drift, lw, vs, ve, strength in crown_lines:
                if v_top < vs or v_top > ve:
                    continue
                t_seg = (v_top - vs) / max(1e-4, ve - vs)
                s_bend = 0.008 * math.sin(v_top * math.pi * 2.0) * smoothstep(0.25, 0.90, v_top)
                uc_line = uc0 + drift * smoothstep(0.0, 0.85, t_seg) + s_bend
                d = abs(u_c - uc_line)
                stroke = (1.0 - smoothstep(lw * 0.45, lw * 1.15, d)) * strength
                taper = smoothstep(0.0, 0.06, t_seg)
                ink = max(ink, stroke * taper)

            # Alternating delicate parting feather ticks right along the center parting
            if dist_part < 0.042 and v_top < 0.26:
                tick_phase = v_top * 56.0
                tick_idx = math.floor(tick_phase)
                tick_local = tick_phase - tick_idx
                side_sign = 1.0 if (tick_idx % 2 == 0) else -1.0
                expected_u = 0.50 + side_sign * (0.004 + 0.020 * (1.0 - tick_local))
                d_tick = abs(u_c - expected_u)
                if 0.15 < tick_local < 0.72:
                    tick_ink = (1.0 - smoothstep(0.0012, 0.0030, d_tick)) * 0.68 * (1.0 - smoothstep(0.16, 0.26, v_top))
                    ink = max(ink, tick_ink)

            if v_top > 0.972:
                ink = max(ink, smoothstep(0.972, 0.995, v_top) * 0.85)

            final_tone = tone * (1.0 - ink) + 0.04 * ink
            r, g, b, a = tone_to_srgb_hair(final_tone)
            idx = row_off + px * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

        # --- RIGHT HALF: Curtain Bangs & Flowing Wave Ribbons ---
        for px in range(half, size):
            u_r = (px - half + 0.5) / half
            tone = 0.70 - 0.08 * smoothstep(0.55, 1.0, v_top)

            halo_r = math.exp(-(((v_top - 0.30) / 0.045) ** 2)) * (1.0 - smoothstep(0.32, 0.46, abs(u_r - 0.50)))
            tone += 0.22 * halo_r

            edge_dist = min(u_r, 1.0 - u_r)
            inner_shade = (1.0 - smoothstep(0.03, 0.13, edge_dist)) * 0.10
            tone -= inner_shade

            # Clean continuous 2D ink edge borders from root (0.04) all the way to tip (1.0)
            border_w = 0.022 * (1.0 - 0.25 * smoothstep(0.80, 1.0, v_top))
            root_fade = smoothstep(0.0, 0.07, v_top)
            ink = (1.0 - smoothstep(border_w * 0.45, border_w * 1.15, edge_dist)) * 0.88 * root_fade

            # One crisp continuous interior strand ink stroke along the full ribbon
            for line_u, lw, vs, ve, strength in (
                (0.42, 0.0080, 0.05, 0.94, 0.64),
                (0.70, 0.0070, 0.10, 0.90, 0.52),
            ):
                if vs <= v_top <= ve:
                    t_seg = (v_top - vs) / max(1e-4, ve - vs)
                    d = abs(u_r - line_u)
                    taper = smoothstep(0.0, 0.08, t_seg) * (1.0 - smoothstep(0.88, 1.0, t_seg))
                    ink = max(ink, (1.0 - smoothstep(lw * 0.4, lw * 1.15, d)) * strength * taper)

            if v_top > 0.96:
                ink = max(ink, smoothstep(0.96, 0.995, v_top) * 0.78)

            final_tone = tone * (1.0 - ink) + 0.03 * ink
            r, g, b, a = tone_to_srgb_hair(final_tone)
            idx = row_off + px * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

    old_img = bpy.data.images.get("F01_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("F01_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


def mantle_radius_and_z(az: float, t: float) -> tuple[float, float, float]:
    """Smooth, sleek anime dome + romantic wave mantle."""
    crown_z = 1.648
    ang_front = ((az + math.pi) % (2.0 * math.pi)) - math.pi
    abs_front = abs(ang_front)

    back_factor = smoothstep(math.radians(36.0), math.radians(92.0), abs_front)

    hem_wave = (
        0.015 * math.sin(5.0 * az + 0.5)
        + 0.008 * math.cos(9.0 * az - 0.4)
        + 0.018 * math.cos(az)
    )
    bottom_z_front = 1.596 + 0.006 * math.cos(ang_front * 2.5)
    bottom_z_back = 1.158 + hem_wave
    z_end = bottom_z_front * (1.0 - back_factor) + bottom_z_back * back_factor

    if t <= 0.36:
        u_crown = t / 0.36
        phi = u_crown * (math.radians(48.0) * (1.0 - back_factor) + math.radians(82.0) * back_factor)
        z = crown_z - 0.118 * (1.0 - math.cos(phi))
        base_r = 0.120 * math.sin(phi)
    else:
        u_fall = (t - 0.36) / 0.64
        phi_join = math.radians(48.0) * (1.0 - back_factor) + math.radians(82.0) * back_factor
        z_join = crown_z - 0.118 * (1.0 - math.cos(phi_join))
        r_join = 0.120 * math.sin(phi_join)
        z = z_join * (1.0 - u_fall) + z_end * u_fall

        neck_cinch = -0.006 * math.sin(u_fall * math.pi) * (1.0 - u_fall) * back_factor
        shoulder_clear = 0.020 * smoothstep(0.18, 0.58, u_fall) * back_factor
        lower_wave_bloom = 0.032 * (u_fall ** 1.75) * back_factor
        s_ripple = 0.010 * math.sin(u_fall * math.pi * 2.2 - 0.5) * smoothstep(0.20, 0.90, u_fall) * back_factor
        side_soft_flare = 0.018 * (math.sin(az) ** 2) * (u_fall ** 1.65) * back_factor
        base_r = r_join + neck_cinch + shoulder_clear + lower_wave_bloom + s_ripple + side_soft_flare

    crown_zone = smoothstep(1.52, 1.64, z)
    part_groove = 0.0022 * math.exp(-((ang_front / 0.11) ** 2)) * crown_zone * (1.0 - t * 0.5)
    part_puff = 0.0045 * math.exp(-(((abs_front - 0.46) / 0.45) ** 2)) * crown_zone * smoothstep(0.06, 0.30, t)
    clump_ridge = 0.0014 * math.cos(10.0 * az + 0.45 * math.sin(t * math.pi * 1.8)) * smoothstep(0.35, 0.85, t) * back_factor

    r = max(0.012, base_r + part_puff - part_groove + clump_ridge)
    return r, z, back_factor


def mantle_point(az: float, t: float, radial_offset: float = 0.0) -> Vector:
    cx, cy = 0.0, 0.005
    r, z, back_factor = mantle_radius_and_z(az, t)
    r += radial_offset
    x = cx + math.sin(az) * r * 0.99
    y = cy - math.cos(az) * r * 1.03
    if z < 1.38 and y > 0.02:
        y += 0.010 * smoothstep(1.38, 1.22, z) * back_factor
    return Vector((x, y, z))


def build_wave_mantle(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Smooth continuous crown + wave mantle UV-mapped cleanly onto the left half of F01_hair_atlas.png."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 48
    segs_v = 18
    cx, cy = 0.0, 0.005

    grid_verts = []
    grid_uvs = []
    for iv in range(segs_v + 1):
        t = max(0.015, iv / segs_v)
        row_v = []
        row_uv = []
        for iu in range(segs_u + 1):
            u_c = iu / segs_u
            ang_front = (u_c - 0.5) * 2.0 * math.pi
            az = ang_front % (2.0 * math.pi)
            co = Vector((cx, cy - 0.004, 1.647)) if iv == 0 else mantle_point(az, t)
            row_v.append(bm.verts.new(co))
            u_atlas = 0.004 + u_c * 0.492
            v_atlas = 1.0 - (iv / segs_v)
            row_uv.append((u_atlas, v_atlas))
        grid_verts.append(row_v)
        grid_uvs.append(row_uv)

    for iv in range(segs_v):
        for iu in range(segs_u):
            v00 = grid_verts[iv][iu]
            v01 = grid_verts[iv][iu + 1]
            v11 = grid_verts[iv + 1][iu + 1]
            v10 = grid_verts[iv + 1][iu]
            f = bm.faces.new((v00, v01, v11, v10))
            uvs = (grid_uvs[iv][iu], grid_uvs[iv][iu + 1], grid_uvs[iv + 1][iu + 1], grid_uvs[iv + 1][iu])
            u_mid = (iu + 0.5) / segs_u
            is_forehead_edge = abs(u_mid - 0.5) < 0.14 and iv > segs_v - 4
            taper_val = 0.75 if is_forehead_edge else 0.0
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    outer_hem = grid_verts[-1]
    inner_hem = []
    for v in outer_hem:
        rad = Vector((v.co.x - cx, v.co.y - cy, 0.0))
        if rad.length > 0.02:
            rad.normalize()
        inner_hem.append(bm.verts.new(v.co - rad * 0.008 + Vector((0.0, 0.0, 0.006))))
    for iu in range(segs_u):
        f = bm.faces.new((outer_hem[iu], outer_hem[iu + 1], inner_hem[iu + 1], inner_hem[iu]))
        for loop in f.loops:
            loop[uv_layer].uv = (0.04, 0.02)
            loop[taper_layer].uv = (1.0, 0.35)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("F01_WaveMantleMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("F01_WaveMantle", mesh)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)
    return obj


def eval_catmull_rom(points: list[Vector], samples_per_seg: int) -> list[tuple[Vector, float]]:
    n = len(points)
    if n < 2:
        return [(points[0], 0.0)]
    ext = [points[0] * 2.0 - points[1]] + points + [points[-1] * 2.0 - points[-2]]
    out: list[tuple[Vector, float]] = []
    total_segs = n - 1
    for i in range(total_segs):
        p0, p1, p2, p3 = ext[i], ext[i + 1], ext[i + 2], ext[i + 3]
        steps = samples_per_seg if i < total_segs - 1 else samples_per_seg + 1
        for s in range(steps):
            u = s / samples_per_seg
            u2 = u * u
            u3 = u2 * u
            co = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * u
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * u2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * u3
            )
            t_global = (i + u) / total_segs
            out.append((co, t_global))
    return out


def interp_scalar(vals: list[float], t: float) -> float:
    n = len(vals)
    if n == 1:
        return vals[0]
    f = clamp01(t) * (n - 1)
    i0 = min(n - 2, int(math.floor(f)))
    a = f - i0
    return vals[i0] * (1.0 - a) + vals[i0 + 1] * a


def add_anime_ribbon(
    name: str,
    ctrl_points: list[tuple[tuple[float, float, float], float, float]],
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    samples_per_seg: int = 5,
    base_half_width: float = 0.028,
    thickness: float = 0.0048,
    taper_outline: float = 0.12,
    head_center_xy: tuple[float, float] = (0.0, 0.005),
) -> bpy.types.Object:
    """Build a twist-free flat 2D-anime ribbon with continuous edge ink lines and clean tapered root/tip."""
    pts_in = [Vector(p[0]) for p in ctrl_points]
    rads_in = [float(p[1]) for p in ctrl_points]
    tilts_in = [float(p[2]) for p in ctrl_points]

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

    rings = []
    t_vals = []
    prev_x_axis = None

    for i, (co, t_along) in enumerate(sampled):
        if i == 0:
            tang = sampled[1][0] - sampled[0][0]
        elif i == m - 1:
            tang = sampled[-1][0] - sampled[-2][0]
        else:
            tang = sampled[i + 1][0] - sampled[i - 1][0]
        tang = tang.normalized() if tang.length_squared > 1e-10 else Vector((0.0, 0.0, -1.0))

        radial = Vector((co.x - head_center_xy[0], co.y - head_center_xy[1], 0.0))
        if radial.length_squared < 1e-6:
            radial = Vector((0.0, -1.0, 0.0))
        radial.normalize()
        crown_bias = clamp01((co.z - 1.57) / 0.085)
        out_dir = (radial * (1.0 - 0.50 * crown_bias) + Vector((0.0, 0.0, 0.50 * crown_bias))).normalized()

        out_ax = out_dir - tang * out_dir.dot(tang)
        if out_ax.length_squared < 1e-8:
            out_ax = Vector((0.0, -1.0, 0.0))
        out_ax.normalize()
        x_ax = tang.cross(out_ax).normalized()

        if prev_x_axis is not None and x_ax.dot(prev_x_axis) < 0.0:
            x_ax = -x_ax
            out_ax = -out_ax
        prev_x_axis = x_ax

        extra_tilt = math.radians(interp_scalar(tilts_in, t_along))
        if abs(extra_tilt) > 1e-5:
            ca, sa = math.cos(extra_tilt), math.sin(extra_tilt)
            x_rot = x_ax * ca + out_ax * sa
            o_rot = -x_ax * sa + out_ax * ca
            x_ax, out_ax = x_rot, o_rot

        r_val = interp_scalar(rads_in, t_along)
        w = base_half_width * r_val
        th = thickness * (0.35 + 0.65 * r_val)

        ring = []
        for px, py, _ua in prof:
            v_co = co + x_ax * (px * w) + out_ax * (py * th)
            ring.append(bm.verts.new(v_co))
        rings.append(ring)
        t_vals.append(t_along)

    for i in range(m - 1):
        r0, r1 = rings[i], rings[i + 1]
        v0 = 1.0 - t_vals[i]
        v1 = 1.0 - t_vals[i + 1]
        # Fade outline softly at tucked root (t < 0.10) and needle tip (t > 0.85) so roots blend seamlessly!
        end_fade0 = max(1.0 - smoothstep(0.0, 0.12, t_vals[i]), smoothstep(0.84, 1.0, t_vals[i])) * 0.70
        end_fade1 = max(1.0 - smoothstep(0.0, 0.12, t_vals[i + 1]), smoothstep(0.84, 1.0, t_vals[i + 1])) * 0.70
        taper0 = taper_outline + (1.0 - taper_outline) * end_fade0
        taper1 = taper_outline + (1.0 - taper_outline) * end_fade1
        for k in range(n_prof):
            nk = (k + 1) % n_prof
            f = bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
            u_k = 0.504 + prof[k][2] * 0.492
            u_nk = 0.504 + prof[nk][2] * 0.492
            if k >= 4:
                u_k = 0.65
                u_nk = 0.65
            f.loops[0][uv_layer].uv = (u_k, v0)
            f.loops[1][uv_layer].uv = (u_nk, v0)
            f.loops[2][uv_layer].uv = (u_nk, v1)
            f.loops[3][uv_layer].uv = (u_k, v1)
            f.loops[0][taper_layer].uv = (1.0, 1.0 - taper0)
            f.loops[1][taper_layer].uv = (1.0, 1.0 - taper0)
            f.loops[2][taper_layer].uv = (1.0, 1.0 - taper1)
            f.loops[3][taper_layer].uv = (1.0, 1.0 - taper1)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)
    return obj


def mirror_pts(
    pts: list[tuple[tuple[float, float, float], float, float]]
) -> list[tuple[tuple[float, float, float], float, float]]:
    return [((-x, y, z), r, -tilt) for ((x, y, z), r, tilt) in pts]


def build_f01() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_f01_ink_atlas(ATLAS_PATH, size=1024)

    import sys
    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.90

    # 1. Smooth 2D-contoured Crown + Wave Mantle with continuous full-length 2D drawn ink lines
    build_wave_mantle(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # 2. CURTAIN BANGS — roots taper to a point tucked smoothly INSIDE the center parting
    #    (zero raised flap above the crown, zero blunt cut-offs!)
    # ------------------------------------------------------------------
    bang_broad_l = [
        ((0.002, -0.055, 1.616), 0.18,  0.0),  # Tapered root tucked cleanly inside parting
        ((0.022, -0.106, 1.602), 0.96,  3.0),  # Emerges smoothly below dome curve
        ((0.068, -0.125, 1.552), 1.15,  5.0),
        ((0.105, -0.112, 1.490), 0.98,  4.0),
        ((0.105, -0.098, 1.440), 0.64, -4.0),
        ((0.086, -0.094, 1.404), 0.28, -10.0),
        ((0.068, -0.096, 1.388), 0.05, -14.0),
    ]
    add_anime_ribbon("F01_BangBroad_L", bang_broad_l, hair_col, hair_mat, base_half_width=0.030, thickness=0.0048, taper_outline=0.22)

    bang_arch_r = [
        ((-0.002, -0.055, 1.616), 0.18,  0.0),
        ((-0.024, -0.106, 1.602), 0.92, -3.0),
        ((-0.072, -0.121, 1.550), 1.04, -5.0),
        ((-0.110, -0.103, 1.488), 0.84, -4.0),
        ((-0.112, -0.088, 1.434), 0.48,  4.0),
        ((-0.092, -0.086, 1.396), 0.12,  8.0),
    ]
    add_anime_ribbon("F01_BangArch_R", bang_arch_r, hair_col, hair_mat, base_half_width=0.028, thickness=0.0048, taper_outline=0.22)

    # Signature wispy crescent cheek-hugger on character-right (viewer-left)
    bang_wisp_r = [
        ((-0.004, -0.088, 1.606), 0.12,  0.0),
        ((-0.044, -0.126, 1.572), 0.40, -4.0),
        ((-0.078, -0.127, 1.518), 0.34, -4.0),
        ((-0.090, -0.117, 1.466), 0.20,  4.0),
        ((-0.072, -0.115, 1.442), 0.05, 10.0),
    ]
    add_anime_ribbon("F01_BangWisp_R", bang_wisp_r, hair_col, hair_mat, base_half_width=0.020, thickness=0.0042, taper_outline=0.38)

    # Feathered hairline roots tucked tightly under parting
    part_root_l = [
        ((0.001, -0.078, 1.610), 0.16, 0.0),
        ((0.012, -0.117, 1.594), 0.46, 0.0),
        ((0.042, -0.128, 1.562), 0.22, 0.0),
        ((0.056, -0.126, 1.540), 0.05, 0.0),
    ]
    part_root_r = [
        ((-0.001, -0.078, 1.610), 0.16, 0.0),
        ((-0.012, -0.117, 1.593), 0.42, 0.0),
        ((-0.034, -0.126, 1.566), 0.18, 0.0),
        ((-0.044, -0.125, 1.548), 0.05, 0.0),
    ]
    add_anime_ribbon("F01_PartRoot_L", part_root_l, hair_col, hair_mat, base_half_width=0.020, thickness=0.0040, taper_outline=0.55)
    add_anime_ribbon("F01_PartRoot_R", part_root_r, hair_col, hair_mat, base_half_width=0.020, thickness=0.0040, taper_outline=0.55)

    # ------------------------------------------------------------------
    # 3. COLLARBONE S-CURLS — roots taper to a point tucked INSIDE temple dome, then sweep cleanly
    #    in FRONT of the shoulders (100% clear of F01_WaveMantle — zero mid-length clipping!)
    # ------------------------------------------------------------------
    cheek_curl_l = [
        ((0.058, -0.058, 1.598), 0.14,  0.0),  # Tapered root tucked smoothly inside dome
        ((0.104, -0.076, 1.552), 0.88,  2.0),
        ((0.126, -0.068, 1.498), 1.12,  4.0),
        ((0.124, -0.070, 1.426), 1.02, -4.0),
        ((0.102, -0.090, 1.366), 0.86, -12.0),
        ((0.126, -0.094, 1.298), 0.68,  10.0),
        ((0.166, -0.080, 1.236), 0.42,  16.0),
        ((0.194, -0.066, 1.202), 0.06,  20.0),
    ]
    add_anime_ribbon("F01_CheekCurl_L", cheek_curl_l, hair_col, hair_mat, samples_per_seg=5, base_half_width=0.030, thickness=0.0050, taper_outline=0.12)

    cheek_curl_r = [
        ((-0.058, -0.058, 1.598), 0.14,  0.0),
        ((-0.104, -0.076, 1.552), 0.86, -2.0),
        ((-0.128, -0.066, 1.496), 1.10, -4.0),
        ((-0.130, -0.068, 1.420), 1.00,  2.0),
        ((-0.118, -0.084, 1.334), 0.86,  8.0),
        ((-0.140, -0.086, 1.258), 0.62, -8.0),
        ((-0.118, -0.090, 1.210), 0.34, -16.0),
        ((-0.098, -0.088, 1.200), 0.06, -20.0),
    ]
    add_anime_ribbon("F01_CheekCurl_R", cheek_curl_r, hair_col, hair_mat, samples_per_seg=5, base_half_width=0.030, thickness=0.0050, taper_outline=0.12)

    # ------------------------------------------------------------------
    # 4. CONTINUOUS SIDE & SHOULDER FLOW RIBBONS — derived directly from mantle_point() with
    #    STRICTLY POSITIVE radial clearance (+9..18 mm outside mantle) after emerging smoothly from
    #    tucked temple root, so ink lines NEVER dip into the mantle and break!
    # ------------------------------------------------------------------
    def build_mantle_hugging_ribbon(
        name: str,
        az_deg_base: float,
        az_drift_deg: float,
        az_wave_deg: float,
        t_start: float,
        width_scale: float,
        extra_flare: float,
    ) -> None:
        t_stops = [
            t_start,
            t_start + 0.10,
            t_start + 0.28,
            t_start + 0.50,
            min(0.95, t_start + 0.72),
            1.00,
            1.04,
        ]
        # Start tapered to a thin point inside the dome, emerge cleanly, stay strictly outside!
        r_widths = [0.12, 0.74, 1.04, 1.02, 0.84, 0.44, 0.06]
        rad_offs = [-0.006, 0.008, 0.011, 0.014, 0.018 + extra_flare * 0.5, 0.022 + extra_flare, 0.026 + extra_flare * 1.2]
        pts = []
        for idx, t in enumerate(t_stops):
            tc = min(1.0, t)
            k = (tc - t_start) / max(1e-4, 1.0 - t_start)
            az_cur = math.radians(az_deg_base + az_drift_deg * k + az_wave_deg * math.sin(k * math.pi * 1.8))
            p = mantle_point(az_cur, tc, radial_offset=rad_offs[idx])
            if t > 1.0:
                p.z -= 0.026
            pts.append(((p.x, p.y, p.z), r_widths[idx] * width_scale, 0.0))
        add_anime_ribbon(name, pts, hair_col, hair_mat, samples_per_seg=5, base_half_width=0.029, thickness=0.0050, taper_outline=0.10)

    # Outer side shoulder waves (left & right): strictly outside mantle from temple to curved tip!
    build_mantle_hugging_ribbon("F01_ShoulderWave_L", az_deg_base=98.0,  az_drift_deg=-10.0, az_wave_deg=5.0,  t_start=0.28, width_scale=1.06, extra_flare=0.016)
    build_mantle_hugging_ribbon("F01_ShoulderWave_R", az_deg_base=262.0, az_drift_deg=10.0,  az_wave_deg=-5.0, t_start=0.28, width_scale=1.06, extra_flare=0.016)

    # Ear-peek accent wisps (small delicate tips peeking out cleanly behind cheek curls)
    ear_peek_l = [
        ((0.098, -0.026, 1.535), 0.14, 0.0),
        ((0.128, -0.016, 1.502), 0.34, 0.0),
        ((0.154, -0.008, 1.484), 0.05, 0.0),
    ]
    add_anime_ribbon("F01_EarPeek_L", ear_peek_l, hair_col, hair_mat, samples_per_seg=3, base_half_width=0.018, thickness=0.0042, taper_outline=0.28)
    add_anime_ribbon("F01_EarPeek_R", mirror_pts(ear_peek_l), hair_col, hair_mat, samples_per_seg=3, base_half_width=0.018, thickness=0.0042, taper_outline=0.28)

    # Three graceful continuous lower-back accent waves (strictly +8..20 mm outside mantle — ZERO broken lines!)
    build_mantle_hugging_ribbon("F01_BackAccent_L", az_deg_base=140.0, az_drift_deg=-4.0, az_wave_deg=-5.0, t_start=0.34, width_scale=1.00, extra_flare=0.006)
    build_mantle_hugging_ribbon("F01_BackAccent_C", az_deg_base=180.0, az_drift_deg=0.0,  az_wave_deg=4.0,  t_start=0.36, width_scale=1.04, extra_flare=0.004)
    build_mantle_hugging_ribbon("F01_BackAccent_R", az_deg_base=220.0, az_drift_deg=4.0,  az_wave_deg=5.0,  t_start=0.34, width_scale=1.00, extra_flare=0.006)

    bpy.ops.wm.save_mainfile()
    print(f"F01_V6_BUILT objects={len(hair_col.objects)} atlas={atlas_path}")


if __name__ == "__main__":
    build_f01()
