"""Author Phase 1 male hairstyle M01 (Side part — Side Part.png, F01 v9.2 standard).

v2 Polish:
- Covers the horizontal MannequinBody forehead scalp seam cleanly right at the 7:3 parting peak
  (z ~ 1.702 m) while exposing a clean, bright skin forehead triangle & varied-width curved swept bangs.
- Replaces the boxy bob-like back overhang with a sleek, tailored male occipital taper:
  back/side strands hug the real canonical Man occiput curve (y = +0.105 at z=1.58 -> +0.072 at
  z=1.56 -> +0.052 at z=1.535, |X| tapering smoothly into the neck) with neat layered feathered
  nape tips peeking cleanly behind the jaw above the burgundy-sand collar (z >= 1.512 m).
- Harmonizes ALL outer back/side crown strands onto ONE uniform radial surface (radial_off=0.0062,
  flush_crescent=True, suppress_edge_until_t=0.76) with staggered lengths (eliminating floating L3
  crown double-layering) for guaranteed zero Honey-blonde back-crown vertical striping.
- Smooth monotonic crown dome profile from front to back (z_apex ~ 1.783 m, zero step or twin bumps).
- Optimized triangle count (~9,500-11,500 tris, strictly within 2,500-13,000 budget, 0 warnings).

Run via:
  npm run blender:exec -- blender/anime-people/hair/M01.blend --script blender/anime-people/hair/build_m01.py
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "M01_hair_atlas.png"

# Exact measured canonical MAN head bounds (baseHeight=1.7760, eyeHeight=1.64, headMax|X|=0.1152)
HEAD_CX = 0.0
HEAD_CY = 0.0
HEAD_CZ = 1.662
SKULL_RX = 0.1152
SKULL_RY = 0.1209
SKULL_RZ_UP = 0.1140
SKULL_RZ_DN = 0.1200

# 7:3 side part on character's left (+X = viewer's right in front view)
PART_X_FRONT = 0.028
PART_X_CROWN = 0.022
PART_X_WHORL = 0.014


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
    t = clamp01(tone)
    if t <= 0.72:
        k = clamp01(t / 0.72)
        r = 0.044 + k * (0.153 - 0.044)
        g = 0.047 + k * (0.166 - 0.047)
        b = 0.068 + k * (0.222 - 0.068)
    else:
        k = clamp01((t - 0.72) / 0.28)
        r = 0.155 + k * (0.255 - 0.155)
        g = 0.168 + k * (0.275 - 0.168)
        b = 0.224 + k * (0.352 - 0.224)
    return (r, g, b, 0.5)


def man_skull_point(az_rad: float, phi_rad: float, radial_offset: float = 0.0) -> Vector:
    """Evaluate a smooth point on or offset outside the measured canonical Man skull surface.

    Calibrated to measured MannequinBody back/side occiput profile:
      z=1.76: r~0.060 | z=1.74: r~0.092 | z=1.70: r~0.114 | z=1.66: r~0.121
      z=1.62: backY=0.118 | z=1.60: backY=0.109 | z=1.58: backY=0.098
      z=1.56: backY=0.065 | z=1.54: backY=0.043 (sleek occipital tuck!)
    """
    sin_p = math.sin(phi_rad)
    cos_p = math.cos(phi_rad)

    # Measured upper dome fullness around z=1.74 (phi ~ 44 deg)
    upper_fullness = 0.0044 * math.exp(-(((phi_rad - math.radians(44.0)) / math.radians(22.0)) ** 2))

    # Tailored occipital tuck below equator (phi > 96 deg) matching real Man skull curvature
    ang_from_front = abs(((az_rad + math.pi) % (2.0 * math.pi)) - math.pi)
    back_w = smoothstep(math.radians(65.0), math.radians(130.0), ang_from_front)
    tuck_t = smoothstep(math.radians(94.0), math.radians(146.0), phi_rad)
    occiput_tuck_y = 1.0 - (0.44 * tuck_t * (0.40 + 0.60 * back_w))
    occiput_tuck_x = 1.0 - (0.34 * tuck_t * (0.45 + 0.55 * back_w))

    rx = (SKULL_RX + upper_fullness + radial_offset) * occiput_tuck_x
    ry = (SKULL_RY + upper_fullness + radial_offset) * occiput_tuck_y
    rz = (SKULL_RZ_UP + radial_offset) if cos_p >= 0.0 else (SKULL_RZ_DN + radial_offset * 0.45)

    x = HEAD_CX + math.sin(az_rad) * rx * sin_p
    y = HEAD_CY - math.cos(az_rad) * ry * sin_p
    z = HEAD_CZ + rz * cos_p
    return Vector((x, y, z))


def generate_m01_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas for M01 Side part (alpha=0.5)."""
    pixels = [0.0] * (size * size * 4)

    b0_end = int(size * 0.18)
    b1_end = int(size * 0.45)
    b2_end = int(size * 0.72)

    def eval_strand_pixel(
        u_local: float,
        v_top: float,
        base_tone: float,
        halo_amp: float,
        edge_ink_strength: float,
        border_width: float,
        inner_line_strength: float,
        curve_dir: float,
    ) -> float:
        root_ao = (1.0 - smoothstep(0.0, 0.085, v_top)) * 0.095
        tip_grad = smoothstep(0.82, 1.0, v_top) * 0.055
        tone = base_tone - root_ao - tip_grad

        # Subtle longitudinal sub-strand silk ribbing
        sub_rib = 0.026 * math.cos(
            (u_local - 0.5) * math.pi * 6.0 + curve_dir * 0.42 * math.sin(v_top * math.pi * 1.4)
        )
        tone += sub_rib

        # Crisp Genshin-style sawtooth/faceted anime specular highlight gleam (matches Side Part.png!)
        halo_u_mask = 1.0 - smoothstep(0.22, 0.44, abs(u_local - 0.50))
        zig = (
            0.024 * math.sin((u_local - 0.5) * math.pi * 6.5 + curve_dir * 0.6)
            + 0.012 * math.cos((u_local - 0.5) * math.pi * 11.5)
        )
        v_crown_center = 0.35 + zig
        halo_crown = math.exp(-(((v_top - v_crown_center) / 0.044) ** 2))
        v_lower_center = 0.67 + 0.014 * math.cos((u_local - 0.5) * math.pi * 3.0)
        halo_lower = math.exp(-(((v_top - v_lower_center) / 0.062) ** 2)) * 0.46
        tone += halo_amp * (halo_crown + halo_lower) * halo_u_mask

        # Crisp edge bevel framing the bold stylized ink border
        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.024, 0.155, edge_dist)) * 0.066

        # Continuous bold stylized anime ink border (faded softly right at crown root)
        root_ink_fade = smoothstep(0.020, 0.095, v_top)
        bw = border_width * (1.0 - 0.16 * smoothstep(0.86, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.48, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

        # Two delicate gently curving interior strand lines (v=0.06..0.94)
        ink = edge_ink
        for u0, amp, freq, phase, lw0, str_mult in (
            (0.35, 0.036, 1.35, 0.25, 0.0080, 1.00),
            (0.67, 0.034, 1.45, 1.35, 0.0070, 0.78),
        ):
            if 0.06 <= v_top <= 0.94:
                t_seg = (v_top - 0.06) / 0.88
                u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                d_line = abs(u_local - u_curve)
                lw = lw0 * (1.0 - 0.25 * smoothstep(0.75, 1.0, t_seg))
                taper = smoothstep(0.0, 0.10, t_seg) * (1.0 - smoothstep(0.86, 1.0, t_seg))
                halo_break = 1.0 - 0.60 * halo_crown
                ink = max(
                    ink,
                    (1.0 - smoothstep(lw * 0.38, lw * 1.15, d_line))
                    * inner_line_strength
                    * str_mult
                    * taper
                    * halo_break,
                )

        # Clean anime tip ink
        if v_top > 0.955:
            ink = max(ink, smoothstep(0.955, 0.992, v_top) * 0.78)

        return tone * (1.0 - ink) + 0.048 * ink

    for py in range(size):
        v_bl = (py + 0.5) / size
        v_top = 1.0 - v_bl
        row_off = py * size * 4

        for px in range(size):
            if px < b0_end:
                u0 = (px + 0.5) / max(1, b0_end)
                part_crease = 0.12 * math.exp(-(((u0 - 0.55) / 0.085) ** 2)) * (1.0 - smoothstep(0.22, 0.55, v_top))
                final_tone = 0.58 - 0.07 * v_top - part_crease
            elif px < b1_end:
                u_l = (px - b0_end + 0.5) / max(1, b1_end - b0_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.63, halo_amp=0.14,
                    edge_ink_strength=0.64, border_width=0.019,
                    inner_line_strength=0.36, curve_dir=1.0,
                )
            elif px < b2_end:
                u_l = (px - b1_end + 0.5) / max(1, b2_end - b1_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.69, halo_amp=0.20,
                    edge_ink_strength=0.76, border_width=0.021,
                    inner_line_strength=0.46, curve_dir=-1.0,
                )
            else:
                u_l = (px - b2_end + 0.5) / max(1, size - b2_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.72, halo_amp=0.27,
                    edge_ink_strength=0.88, border_width=0.023,
                    inner_line_strength=0.54, curve_dir=1.0,
                )

            r, g, b, a = tone_to_srgb_hair(final_tone)
            idx = row_off + px * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

    old_img = bpy.data.images.get("M01_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("M01_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact hidden inner scalp core (OutlineTaper=1.0, v_blender=0.0) hugging canonical Man skull."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 24
    segs_v = 8

    grid = []
    for iv in range(segs_v + 1):
        t = iv / segs_v
        row = []
        for iu in range(segs_u + 1):
            u_c = iu / segs_u
            ang_front = (u_c - 0.5) * 2.0 * math.pi
            az = ang_front % (2.0 * math.pi)
            abs_front = abs(ang_front)

            side_w = smoothstep(math.radians(34.0), math.radians(82.0), abs_front)
            back_w = smoothstep(math.radians(84.0), math.radians(136.0), abs_front)

            # High stop at the 7:3 open forehead notch so inner core never shows in front
            part_notch = math.exp(-(((ang_front - math.radians(14.0)) / math.radians(24.0)) ** 2))
            front_phi = math.radians(38.0) - math.radians(7.0) * part_notch

            max_phi = (
                front_phi * (1.0 - side_w)
                + (math.radians(92.0) * (1.0 - back_w) + math.radians(122.0) * back_w) * side_w
            )
            phi = t * max_phi
            p = man_skull_point(az, phi, radial_offset=0.0012)
            if p.z < 1.556:
                p.z = 1.556
            row.append(bm.verts.new(p))
        grid.append(row)

    for iv in range(segs_v):
        for iu in range(segs_u):
            f = bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            u0 = 0.01 + (iu / segs_u) * 0.16
            u1 = 0.01 + ((iu + 1) / segs_u) * 0.16
            v0 = 1.0 - (iv / segs_v)
            v1 = 1.0 - ((iv + 1) / segs_v)
            for loop, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("M01_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("M01_InnerScalpCore", mesh)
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


def add_continuous_lock(
    name: str,
    ctrl_points: list[tuple[tuple[float, float, float], float, float]],
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float] = (0.725, 0.995),
    samples_per_seg: int = 3,
    base_half_width: float = 0.025,
    thickness: float = 0.0048,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.14,
    tip_outline_fade_t: float = 0.94,
    suppress_outline_until_t: float = 0.0,
    suppress_edge_outlines: bool = False,
    suppress_edge_until_t: float = 0.0,
    flush_crescent: bool = False,
    head_center: tuple[float, float, float] = (HEAD_CX, HEAD_CY, HEAD_CZ),
) -> bpy.types.Object:
    """Build a solid, twist-free continuous crescent-section anime hair strand."""
    pts_in = [Vector(p[0]) for p in ctrl_points]
    rads_in = [float(p[1]) for p in ctrl_points]
    tilts_in = [float(p[2]) for p in ctrl_points]

    sampled = eval_catmull_rom(pts_in, samples_per_seg)
    m = len(sampled)

    if flush_crescent:
        prof = [
            (-1.00,  0.10, 0.00, 1.00),
            (-0.52,  0.80, 0.24, 0.42),
            ( 0.00,  1.00, 0.50, 0.00),
            ( 0.52,  0.80, 0.76, 0.42),
            ( 1.00,  0.10, 1.00, 1.00),
            ( 0.00, -0.35, 0.50, 1.00),
        ]
    else:
        prof = [
            (-1.00, -0.14, 0.00, 1.00),
            (-0.52,  0.76, 0.24, 0.42),
            ( 0.00,  1.00, 0.50, 0.00),
            ( 0.52,  0.76, 0.76, 0.42),
            ( 1.00, -0.14, 1.00, 1.00),
            ( 0.00, -0.45, 0.50, 1.00),
        ]
    n_prof = len(prof)
    u_min, u_max = uv_band
    u_span = u_max - u_min
    center_ref = Vector(head_center)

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

        sph_dir = co - center_ref
        if sph_dir.length_squared > 1e-8:
            sph_dir.normalize()
        else:
            sph_dir = Vector((0.0, 0.0, 1.0))

        radial_xy = Vector((co.x - center_ref.x, co.y - center_ref.y, 0.0))
        if radial_xy.length_squared < 1e-6:
            radial_xy = Vector((0.0, -1.0, 0.0))
        else:
            radial_xy.normalize()

        crown_w = smoothstep(1.62, 1.75, co.z)
        nape_w = smoothstep(1.61, 1.54, co.z) * smoothstep(0.01, 0.08, co.y)
        sph_w = max(crown_w, nape_w * 0.76)
        out_dir = radial_xy * (1.0 - sph_w) + sph_dir * sph_w
        if out_dir.length_squared > 1e-6:
            out_dir.normalize()
        else:
            out_dir = Vector((0.0, 0.0, 1.0))

        out_ax = out_dir - tang * out_dir.dot(tang)
        if out_ax.length_squared < 1e-8:
            fallback = Vector((0.0, 0.0, 1.0)) if abs(tang.z) < 0.85 else Vector((0.0, -1.0, 0.0))
            out_ax = fallback - tang * fallback.dot(tang)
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
        th = thickness * (0.34 + 0.66 * min(1.12, r_val))

        ring = []
        for px, py, _ua, _ct in prof:
            v_co = co + x_ax * (px * w) + out_ax * (py * th)
            ring.append(bm.verts.new(v_co))
        rings.append(ring)
        t_vals.append(t_along)

    for i in range(m - 1):
        r0, r1 = rings[i], rings[i + 1]
        v0 = 1.0 - t_vals[i]
        v1 = 1.0 - t_vals[i + 1]

        def calc_vertex_taper(t_v: float, prof_idx: int) -> float:
            if suppress_outline_until_t >= 0.999:
                return 1.0
            if suppress_outline_until_t > 0.0:
                if t_v <= suppress_outline_until_t:
                    return 1.0
                ramp = smoothstep(suppress_outline_until_t, min(0.96, suppress_outline_until_t + 0.14), t_v)
                base_t = 1.0 * (1.0 - ramp) + taper_outline * ramp
            else:
                root_fade = (1.0 - smoothstep(0.0, root_outline_fade_t, t_v)) * 0.85
                base_t = taper_outline + (1.0 - taper_outline) * root_fade
            if tip_outline_fade_t < 1.0:
                tip_fade = smoothstep(tip_outline_fade_t, 1.0, t_v) * 0.36
                base_t = min(1.0, base_t + (1.0 - base_t) * tip_fade)
            cross_w = 0.0
            if suppress_edge_outlines:
                cross_w = 1.0
            elif suppress_edge_until_t > 0.0:
                cross_w = 1.0 - smoothstep(suppress_edge_until_t * 0.72, suppress_edge_until_t, t_v)
            if cross_w > 0.0:
                ct = prof[prof_idx][3] * cross_w
                base_t = max(base_t, ct)
            return min(1.0, base_t)

        for k in range(n_prof):
            nk = (k + 1) % n_prof
            f = bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
            if k < 4:
                u_k = u_min + prof[k][2] * u_span
                u_nk = u_min + prof[nk][2] * u_span
                ft0_k = calc_vertex_taper(t_vals[i], k)
                ft0_nk = calc_vertex_taper(t_vals[i], nk)
                ft1_nk = calc_vertex_taper(t_vals[i + 1], nk)
                ft1_k = calc_vertex_taper(t_vals[i + 1], k)
            else:
                # Underside of every ribbon: outline strictly disabled!
                u_k = u_min + 0.50 * u_span
                u_nk = u_min + 0.50 * u_span
                ft0_k = ft0_nk = ft1_nk = ft1_k = 1.0

            f.loops[0][uv_layer].uv = (u_k, v0)
            f.loops[1][uv_layer].uv = (u_nk, v0)
            f.loops[2][uv_layer].uv = (u_nk, v1)
            f.loops[3][uv_layer].uv = (u_k, v1)
            f.loops[0][taper_layer].uv = (1.0, 1.0 - ft0_k)
            f.loops[1][taper_layer].uv = (1.0, 1.0 - ft0_nk)
            f.loops[2][taper_layer].uv = (1.0, 1.0 - ft1_nk)
            f.loops[3][taper_layer].uv = (1.0, 1.0 - ft1_k)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)
    return obj


def crown_nape_point(
    az_deg: float,
    s: float,
    radial_off: float,
    z_tip: float,
    az_drift_deg: float = 0.0,
    tip_flare: float = 0.0,
    tip_side_kick: float = 0.0,
    root_x: float = PART_X_WHORL,
    root_y: float = 0.018,
    crown_z_apex: float = 1.7785,
) -> Vector:
    """Evaluate a sleek, skull-hugging crown-to-nape spine for tailored male short hair.

    Curves snugly around the lower occiput (phi up to 144 deg) so the back silhouette tapers
    inward cleanly toward the neck (ZERO boxy bob overhang!), with only delicate anime tips
    peeking gently at the lower nape/neck sides above the burgundy-sand collar (z >= 1.512 m).
    """
    az_cur = math.radians(az_deg + az_drift_deg * smoothstep(0.18, 0.96, s))

    # Map z_tip -> target end polar angle on the tailored occipital curve (higher tips end higher on skull!)
    # z=1.59 -> phi~120 deg; z=1.54 -> phi~138 deg; z=1.515 -> phi~146 deg
    phi_end = math.radians(118.0 + 30.0 * clamp01((1.595 - z_tip) / 0.085))
    phi = s * phi_end

    p_dome = man_skull_point(az_cur, phi, radial_offset=radial_off)

    # Smooth monotonic root blend from the crown whorl / part line onto the skull dome
    root_w = smoothstep(0.0, 0.26, s)
    p_root = Vector((root_x, root_y, crown_z_apex))
    p = p_root * (1.0 - root_w) + p_dome * root_w

    # Blend final tip height cleanly onto z_tip
    nape_w = smoothstep(0.70, 1.0, s)
    p.z = p.z * (1.0 - nape_w) + z_tip * nape_w

    # Crisp subtle outward feathering ONLY at the final tapered tips (s > 0.78)
    if abs(tip_flare) > 1e-6 or abs(tip_side_kick) > 1e-6:
        flick_w = smoothstep(0.76, 1.0, s) ** 1.45
        out_xy = Vector((math.sin(az_cur), -math.cos(az_cur), 0.0))
        tang_xy = Vector((math.cos(az_cur), math.sin(az_cur), 0.0))
        p += out_xy * (tip_flare * flick_w) + tang_xy * (tip_side_kick * flick_w)

    # Guarantee generous clearance above burgundy-sand collar (z=1.46, backY=0.058)
    if p.z < 1.510:
        p.z = 1.510
    return p


def build_crown_nape_lock(
    name: str,
    az_deg: float,
    radial_off: float,
    z_tip: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.026,
    thickness: float = 0.0044,
    az_drift_deg: float = 0.0,
    tip_flare: float = 0.006,
    tip_side_kick: float = 0.0,
    root_x: float = PART_X_WHORL,
    root_y: float = 0.018,
    crown_z_apex: float = 1.7785,
    is_outer_hero: bool = False,
    suppress_until_t: float = 0.78,
    suppress_edge_until_t: float = 0.76,
    flush_crescent: bool = True,
    samples_per_seg: int = 3,
) -> bpy.types.Object:
    """Create one continuous crown-to-nape strand for M01."""
    if is_outer_hero:
        s_stops = [0.00, 0.12, 0.26, 0.42, 0.58, 0.74, 0.88, 1.00]
        w_prof  = [0.46, 0.86, 1.02, 1.06, 1.02, 0.88, 0.52, 0.05]
    else:
        s_stops = [0.00, 0.16, 0.34, 0.54, 0.72, 0.88, 1.00]
        w_prof  = [0.48, 0.90, 1.04, 1.04, 0.92, 0.56, 0.05]

    tilt_dir = 1.4 if az_deg < 180.0 else (-1.4 if az_deg > 180.0 else 0.0)
    tilts = [tilt_dir * math.sin(s * math.pi) for s in s_stops]

    ctrl = []
    for s, w, tilt in zip(s_stops, w_prof, tilts):
        p = crown_nape_point(
            az_deg=az_deg,
            s=s,
            radial_off=radial_off,
            z_tip=z_tip,
            az_drift_deg=az_drift_deg,
            tip_flare=tip_flare,
            tip_side_kick=tip_side_kick,
            root_x=root_x,
            root_y=root_y,
            crown_z_apex=crown_z_apex,
        )
        ctrl.append(((p.x, p.y, p.z), w, tilt))

    if is_outer_hero:
        return add_continuous_lock(
            name=name,
            ctrl_points=ctrl,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=uv_band,
            samples_per_seg=samples_per_seg,
            base_half_width=half_width,
            thickness=thickness,
            taper_outline=0.0,
            root_outline_fade_t=0.14,
            suppress_outline_until_t=0.0,
            suppress_edge_outlines=False,
            suppress_edge_until_t=suppress_edge_until_t,
            flush_crescent=flush_crescent,
        )
    else:
        return add_continuous_lock(
            name=name,
            ctrl_points=ctrl,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=uv_band,
            samples_per_seg=samples_per_seg,
            base_half_width=half_width,
            thickness=thickness,
            taper_outline=0.04,
            root_outline_fade_t=0.22,
            suppress_outline_until_t=suppress_until_t,
            suppress_edge_outlines=True,
            flush_crescent=True,
        )


def build_m01() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_m01_ink_atlas(ATLAS_PATH, size=2048)

    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_INNER = (0.185, 0.445)
    BAND_MID   = (0.455, 0.715)
    BAND_OUTER = (0.725, 0.995)

    # ------------------------------------------------------------------
    # 0. COMPACT HIDDEN INNER SCALP CORE (OutlineTaper = 1.0)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # TIER 0 (L0) — FLUSH UNDER-CASCADE SEAM SEAL (9 continuous crown-to-nape strands)
    # Hugs the occipital taper snugly into the nape; outline suppressed above s=0.78.
    # ------------------------------------------------------------------
    l0_specs = [
        # (name, az_deg, z_tip, hw, drift, flare, side_kick, root_x, root_y)
        ("M01_L0_NapeC",    180.0, 1.522, 0.040,  0.0, 0.002,  0.000, 0.014, 0.022),
        ("M01_L0_NapeL1",   156.0, 1.524, 0.038,  1.5, 0.003,  0.002, 0.016, 0.020),
        ("M01_L0_NapeR1",   204.0, 1.524, 0.038, -1.5, 0.003, -0.002, 0.012, 0.020),
        ("M01_L0_NapeL2",   132.0, 1.530, 0.036,  3.0, 0.005,  0.003, 0.018, 0.014),
        ("M01_L0_NapeR2",   228.0, 1.530, 0.036, -3.0, 0.005, -0.003, 0.010, 0.014),
        ("M01_L0_EarBackL", 108.0, 1.548, 0.034,  4.0, 0.004,  0.002, 0.020, 0.002),
        ("M01_L0_EarBackR", 252.0, 1.548, 0.034, -4.0, 0.004, -0.002, 0.008, 0.002),
        ("M01_L0_SideL",     86.0, 1.578, 0.032,  3.0, 0.002,  0.001, 0.024, -0.010),
        ("M01_L0_SideR",    274.0, 1.578, 0.032, -3.0, 0.002, -0.001, 0.006, -0.010),
    ]
    for name, az, zt, hw, drift, flare, kick, rx, ry in l0_specs:
        build_crown_nape_lock(
            name=name, az_deg=az, radial_off=0.0032, z_tip=zt,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0038, az_drift_deg=drift,
            tip_flare=flare, tip_side_kick=kick, root_x=rx, root_y=ry,
            crown_z_apex=1.7775, is_outer_hero=False, suppress_until_t=0.78,
            samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # TIER 1 (L1) — MID LAYERED FEATHERED NAPE STRANDS (8 continuous strands)
    # Creates neat staggered tapered nape locks peeking gently at the lower neck sides
    # just like Side Part.png; outline suppressed above s=0.78 (tips get crisp outlines!).
    # ------------------------------------------------------------------
    l1_specs = [
        ("M01_L1_MidL1",  168.0, 1.515, 0.027,  2.0, 0.006,  0.003, 0.015, 0.022),
        ("M01_L1_MidR1",  192.0, 1.515, 0.027, -2.0, 0.006, -0.003, 0.013, 0.022),
        ("M01_L1_MidL2",  144.0, 1.518, 0.026,  3.5, 0.012,  0.008, 0.017, 0.018),
        ("M01_L1_MidR2",  216.0, 1.518, 0.026, -3.5, 0.012, -0.008, 0.011, 0.018),
        ("M01_L1_MidL3",  120.0, 1.526, 0.025,  4.5, 0.014,  0.009, 0.019, 0.008),
        ("M01_L1_MidR3",  240.0, 1.526, 0.025, -4.5, 0.014, -0.009, 0.009, 0.008),
        ("M01_L1_SideL",   98.0, 1.556, 0.024,  4.0, 0.008,  0.005, 0.022, -0.004),
        ("M01_L1_SideR",  262.0, 1.556, 0.024, -4.0, 0.008, -0.005, 0.006, -0.004),
    ]
    for name, az, zt, hw, drift, flare, kick, rx, ry in l1_specs:
        build_crown_nape_lock(
            name=name, az_deg=az, radial_off=0.0046, z_tip=zt,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_MID,
            half_width=hw, thickness=0.0040, az_drift_deg=drift,
            tip_flare=flare, tip_side_kick=kick, root_x=rx, root_y=ry,
            crown_z_apex=1.7782, is_outer_hero=False, suppress_until_t=0.78,
            samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # TIER 2 (L2) — HARMONIZED OUTER HERO CROWN-TO-NAPE STRANDS (15 parallel strands)
    # ALL harmonized onto ONE single uniform radial surface (radial_off=0.0062, flush_crescent=True)
    # with natural staggered nape lengths (1.530..1.592 m) and lateral edge outlines suppressed
    # across the crown dome (suppress_edge_until_t=0.76) -> ZERO Honey-blonde crown vertical striping!
    # ------------------------------------------------------------------
    l2_specs = [
        # (name, az_deg, z_tip, hw, drift, flare, side_kick, root_x, root_y)
        ("M01_L2_OuterC",   180.0, 1.534, 0.024,  0.0, 0.006,  0.000, 0.015, 0.020),
        ("M01_L2_OuterL1",  164.0, 1.550, 0.024,  1.0, 0.008,  0.003, 0.017, 0.018),
        ("M01_L2_OuterR1",  196.0, 1.550, 0.024, -1.0, 0.008, -0.003, 0.013, 0.018),
        ("M01_L2_OuterL2",  148.0, 1.536, 0.024,  2.0, 0.011,  0.006, 0.019, 0.015),
        ("M01_L2_OuterR2",  212.0, 1.536, 0.024, -2.0, 0.011, -0.006, 0.011, 0.015),
        ("M01_L2_OuterL3",  132.0, 1.552, 0.024,  3.5, 0.013,  0.008, 0.020, 0.010),
        ("M01_L2_OuterR3",  228.0, 1.552, 0.024, -3.5, 0.013, -0.008, 0.010, 0.010),
        ("M01_L2_OuterL4",  116.0, 1.546, 0.024,  4.0, 0.014,  0.007, 0.022, 0.002),
        ("M01_L2_OuterR4",  244.0, 1.546, 0.024, -4.0, 0.014, -0.007, 0.010, 0.002),
        ("M01_L2_OuterL5",  100.0, 1.572, 0.024,  4.0, 0.012,  0.005, 0.024, -0.006),
        ("M01_L2_OuterR5",  260.0, 1.572, 0.024, -4.0, 0.010, -0.005, 0.012, -0.006),
        ("M01_L2_SideL1",    84.0, 1.590, 0.023,  3.0, 0.014,  0.004, 0.026, -0.016),
        ("M01_L2_SideR1",   276.0, 1.592, 0.023, -3.0, 0.008, -0.004, 0.014, -0.016),
        ("M01_L2_SideL2",    70.0, 1.606, 0.022,  2.0, 0.016,  0.003, 0.027, -0.028),
        ("M01_L2_SideR2",   290.0, 1.608, 0.022, -2.0, 0.007, -0.003, 0.018, -0.028),
    ]
    for name, az, zt, hw, drift, flare, kick, rx, ry in l2_specs:
        build_crown_nape_lock(
            name=name, az_deg=az, radial_off=0.0062, z_tip=zt,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_OUTER,
            half_width=hw, thickness=0.0044, az_drift_deg=drift,
            tip_flare=flare, tip_side_kick=kick, root_x=rx, root_y=ry,
            crown_z_apex=1.7790, is_outer_hero=True, suppress_edge_until_t=0.76,
            flush_crescent=True, samples_per_seg=3,
        )

    # ------------------------------------------------------------------
    # TIER 3 (L3) — HAIRLINE UNDER-SEAL (100% outline-suppressed, tucked 12-15 mm above brow!)
    # Covers MannequinBody's upper forehead scalp boundary cleanly behind the 7:3 swept bangs
    # while leaving the open forehead triangle 100% clean skin with zero inner micro-teeth!
    # ------------------------------------------------------------------
    seal_70 = [
        (( 0.027, -0.078, 1.748), 0.56,  0.0),
        (( 0.002, -0.102, 1.728), 0.96,  2.0),
        ((-0.036, -0.112, 1.704), 1.00,  3.0),
        ((-0.078, -0.096, 1.684), 0.86,  2.0),
        ((-0.106, -0.064, 1.664), 0.54,  0.0),
        ((-0.114, -0.044, 1.648), 0.14, -2.0),
    ]
    seal_30 = [
        (( 0.029, -0.078, 1.748), 0.50,  0.0),
        (( 0.056, -0.094, 1.726), 0.88, -2.0),
        (( 0.086, -0.084, 1.700), 0.86, -3.0),
        (( 0.108, -0.056, 1.672), 0.62, -2.0),
        (( 0.114, -0.036, 1.650), 0.16,  0.0),
    ]
    add_continuous_lock(
        "M01_L3_HairlineSeal_70", seal_70, hair_col, hair_mat,
        uv_band=BAND_INNER, samples_per_seg=3, base_half_width=0.024, thickness=0.0036,
        taper_outline=1.0, suppress_outline_until_t=1.0, flush_crescent=True,
    )
    add_continuous_lock(
        "M01_L3_HairlineSeal_30", seal_30, hair_col, hair_mat,
        uv_band=BAND_INNER, samples_per_seg=3, base_half_width=0.022, thickness=0.0036,
        taper_outline=1.0, suppress_outline_until_t=1.0, flush_crescent=True,
    )

    # ------------------------------------------------------------------
    # TIER 4 (L4) — SLEEK TAPERED SIDES, TEMPLES & SIDEBURNS (both 30% +X and 70% -X sides)
    # Explicit convex mid-crown arches on every spline (zero crown chord dip!).
    # Matches Side Part.png:
    #   * Viewer's right (+X, 30% side): clean forehead arc sweeping back/out into a sleek,
    #     crisp outward-flared anime wing past the ear (z ~ 1.605) + tapered cheek sideburn.
    #   * Viewer's left (-X, 70% side): smooth crown dome sweep with a graceful outward-flicked
    #     upper lock (z ~ 1.682) + sleek tapered temple/sideburn framing the cheek.
    # ------------------------------------------------------------------

    # 4A. 30% side (+X, viewer's right) — Signature winged side sweep (Side Part.png!)
    side_l_wing = [
        (( 0.026, -0.044, 1.773), 0.46,  0.0),
        (( 0.062, -0.052, 1.754), 0.96, -3.0),   # Convex crown arch
        (( 0.094, -0.056, 1.718), 1.06, -5.0),
        (( 0.114, -0.048, 1.674), 1.02, -4.0),
        (( 0.123, -0.032, 1.636), 0.82,  6.0),
        (( 0.136, -0.018, 1.612), 0.38, 14.0),
        (( 0.148, -0.008, 1.604), 0.05, 18.0),
    ]
    add_continuous_lock(
        "M01_L4_SideWing_L", side_l_wing, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.025, thickness=0.0052,
        taper_outline=0.0, root_outline_fade_t=0.14, suppress_edge_until_t=0.60,
        flush_crescent=True,
    )

    # 4B. 30% side (+X, viewer's right) — Forehead-to-temple framing sweep (bridges smoothly into sideburn!)
    side_l_front = [
        (( 0.028, -0.074, 1.752), 0.44,  0.0),
        (( 0.058, -0.092, 1.724), 0.96, -4.0),
        (( 0.088, -0.088, 1.686), 1.02, -5.0),
        (( 0.108, -0.068, 1.646), 0.90, -2.0),
        (( 0.116, -0.048, 1.614), 0.56,  4.0),
        (( 0.120, -0.038, 1.594), 0.05,  8.0),
    ]
    add_continuous_lock(
        "M01_L4_TempleSweep_L", side_l_front, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.023, thickness=0.0050,
        taper_outline=0.0, root_outline_fade_t=0.12, suppress_edge_until_t=0.52,
    )

    # 4C. 30% side (+X) — Sleek tapered inner sideburn hugging cheek/ear front (suppressed under crown!)
    sideburn_l = [
        (( 0.028, -0.034, 1.775), 0.42,  0.0),
        (( 0.070, -0.038, 1.750), 0.88, -3.0),
        (( 0.104, -0.040, 1.704), 0.90, -4.0),
        (( 0.115, -0.038, 1.654), 0.76, -2.0),
        (( 0.112, -0.036, 1.612), 0.44,  2.0),
        (( 0.107, -0.038, 1.584), 0.05,  5.0),
    ]
    add_continuous_lock(
        "M01_L4_Sideburn_L", sideburn_l, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.020, thickness=0.0044,
        taper_outline=0.0, root_outline_fade_t=0.18, suppress_outline_until_t=0.62,
        suppress_edge_outlines=True, flush_crescent=True,
    )

    # 4D. 70% side (-X, viewer's left) — Graceful upper silhouette flick (matches Side Part.png!)
    side_r_upper_flick = [
        (( 0.020, -0.030, 1.779), 0.46,  0.0),
        ((-0.028, -0.038, 1.773), 0.96,  3.0),
        ((-0.076, -0.044, 1.747), 1.04,  5.0),
        ((-0.110, -0.048, 1.708), 0.90,  2.0),
        ((-0.128, -0.044, 1.686), 0.44, -10.0),
        ((-0.141, -0.038, 1.685), 0.05, -16.0),
    ]
    add_continuous_lock(
        "M01_L4_UpperFlick_R", side_r_upper_flick, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.021, thickness=0.0048,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_edge_until_t=0.66,
        flush_crescent=True,
    )

    # 4E. 70% side (-X, viewer's left) — Sleek outer temple sweep framing right cheek
    side_r_temple = [
        (( 0.022, -0.042, 1.775), 0.48,  0.0),
        ((-0.026, -0.052, 1.767), 0.98,  3.0),
        ((-0.076, -0.062, 1.737), 1.08,  5.0),
        ((-0.112, -0.060, 1.688), 1.04,  5.0),
        ((-0.121, -0.050, 1.642), 0.84,  2.0),
        ((-0.117, -0.046, 1.608), 0.46, -4.0),
        ((-0.111, -0.044, 1.588), 0.05, -8.0),
    ]
    add_continuous_lock(
        "M01_L4_SideTemple_R", side_r_temple, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.025, thickness=0.0052,
        taper_outline=0.0, root_outline_fade_t=0.14, suppress_edge_until_t=0.64,
        flush_crescent=True,
    )

    # 4F. 70% side (-X) — Tapered inner sideburn hugging right cheek (suppressed under crown!)
    sideburn_r = [
        (( 0.016, -0.024, 1.779), 0.42,  0.0),
        ((-0.044, -0.030, 1.766), 0.88,  3.0),
        ((-0.096, -0.036, 1.718), 0.90,  4.0),
        ((-0.115, -0.036, 1.660), 0.74,  2.0),
        ((-0.112, -0.034, 1.614), 0.42, -2.0),
        ((-0.106, -0.036, 1.584), 0.05, -5.0),
    ]
    add_continuous_lock(
        "M01_L4_Sideburn_R", sideburn_r, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.020, thickness=0.0044,
        taper_outline=0.0, root_outline_fade_t=0.18, suppress_outline_until_t=0.62,
        suppress_edge_outlines=True, flush_crescent=True,
    )

    # ------------------------------------------------------------------
    # TIER 5 (L5) — CRISP 7:3 SIDE-SWEPT VARIED-WIDTH BANGS (CLEAN FOREHEAD EXPOSURE!)
    # Parting peak sits flush at (x=+0.026, y=-0.115, z=1.701) — completely covering
    # MannequinBody's upper dark scalp seam while opening a crisp, clean skin forehead
    # triangle with varied-width curved anime scallops matching Side Part.png!
    # ------------------------------------------------------------------

    # 5A. Broad Hero 70% Side-Swept Bang (lush S-curved sweep across upper brow to -X temple!)
    bang_hero_main = [
        (( 0.026, -0.056, 1.768), 0.48,  0.0),
        (( 0.002, -0.094, 1.742), 1.02,  3.0),
        ((-0.032, -0.115, 1.708), 1.14,  5.0),   # Flush ~4 mm outside forehead
        ((-0.066, -0.113, 1.666), 1.06,  6.0),   # Soft S-curve dip for organic anime scallop
        ((-0.096, -0.095, 1.634), 0.80,  4.0),
        ((-0.116, -0.075, 1.612), 0.36, -2.0),
        ((-0.134, -0.061, 1.610), 0.05, -6.0),
    ]
    add_continuous_lock(
        "M01_L5_BangHeroMain", bang_hero_main, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.028, thickness=0.0058,
        taper_outline=0.0, root_outline_fade_t=0.10, suppress_edge_until_t=0.38,
    )

    # 5B. Secondary Outer-Wide Swept Bang (layers gracefully behind/outside BangHeroMain)
    bang_outer_sweep = [
        (( 0.024, -0.048, 1.773), 0.46,  0.0),
        ((-0.014, -0.080, 1.756), 0.98,  3.0),
        ((-0.056, -0.096, 1.720), 1.08,  5.0),
        ((-0.094, -0.090, 1.676), 1.00,  6.0),
        ((-0.115, -0.074, 1.634), 0.74,  2.0),
        ((-0.123, -0.060, 1.608), 0.32, -4.0),
        ((-0.142, -0.048, 1.605), 0.05, -8.0),
    ]
    add_continuous_lock(
        "M01_L5_BangOuterSweep", bang_outer_sweep, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.026, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.12, suppress_edge_until_t=0.55,
    )

    # 5C. Inner Part-Edge Curved Feather Lock (seals 7:3 forehead peak cleanly at z~1.701 — zero dark
    # scalp sliver! — and sweeps down-left in a graceful curved anime step like Side Part.png!)
    bang_inner_feather = [
        (( 0.028, -0.078, 1.748), 0.46,  0.0),
        (( 0.023, -0.113, 1.706), 0.96,  2.0),   # Completely covers MannequinBody top scalp seam!
        ((-0.002, -0.122, 1.682), 0.94,  4.0),   # Curved step exposing clean skin forehead
        ((-0.030, -0.121, 1.656), 0.74,  5.0),
        ((-0.058, -0.112, 1.636), 0.38,  2.0),
        ((-0.082, -0.105, 1.619), 0.05, -2.0),
    ]
    add_continuous_lock(
        "M01_L5_BangInnerFeather", bang_inner_feather, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.022, thickness=0.0052,
        taper_outline=0.0, root_outline_fade_t=0.10, suppress_edge_until_t=0.26,
    )

    # 5D. Slim Curved Accent Lock (adds varied-width layered tip breakup across the 70% sweep)
    bang_accent_wisp = [
        (( 0.020, -0.072, 1.754), 0.30,  0.0),
        ((-0.008, -0.110, 1.720), 0.66,  4.0),
        ((-0.042, -0.121, 1.686), 0.72,  5.0),
        ((-0.074, -0.112, 1.654), 0.50,  4.0),
        ((-0.100, -0.095, 1.628), 0.22,  0.0),
        ((-0.112, -0.084, 1.618), 0.04, -4.0),
    ]
    add_continuous_lock(
        "M01_L5_BangAccentWisp", bang_accent_wisp, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.015, thickness=0.0044,
        taper_outline=0.0, root_outline_fade_t=0.12, suppress_edge_until_t=0.28,
    )

    # 5E. 30% Side (+X) Forehead Part Arch Lock (meets BangInnerFeather cleanly right at the 7:3 peak
    # z=1.706 -> crisp skin M-notch with ZERO dark MannequinBody scalp line!)
    bang_30_part = [
        (( 0.027, -0.078, 1.748), 0.46,  0.0),
        (( 0.036, -0.113, 1.706), 0.92, -2.0),   # Overlaps cleanly at the 7:3 part peak!
        (( 0.062, -0.109, 1.682), 0.88, -4.0),
        (( 0.088, -0.091, 1.648), 0.68, -3.0),
        (( 0.105, -0.070, 1.620), 0.32,  2.0),
        (( 0.133, -0.048, 1.615), 0.05,  6.0),
    ]
    add_continuous_lock(
        "M01_L5_BangPart30", bang_30_part, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.022, thickness=0.0050,
        taper_outline=0.0, root_outline_fade_t=0.10, suppress_edge_until_t=0.26,
    )

    # 5F. Seamless Crown Parting Bridges (fills the top-crown pocket at y=-0.01..-0.045 smoothly
    # onto the exact z_apex ~ 1.779 dome arc, zero V-gap, zero twin bumps, zero edge striping!)
    part_bridge_70 = [
        (( 0.024, -0.010, 1.779), 0.48,  0.0),
        ((-0.004, -0.026, 1.779), 0.94,  2.0),
        ((-0.040, -0.040, 1.770), 0.98,  4.0),
        ((-0.076, -0.048, 1.744), 0.78,  4.0),
        ((-0.100, -0.044, 1.710), 0.38,  2.0),
        ((-0.110, -0.038, 1.686), 0.06,  0.0),
    ]
    part_bridge_30 = [
        (( 0.024, -0.010, 1.779), 0.46,  0.0),
        (( 0.050, -0.022, 1.772), 0.90, -2.0),
        (( 0.080, -0.032, 1.748), 0.90, -4.0),
        (( 0.103, -0.034, 1.710), 0.64, -3.0),
        (( 0.112, -0.028, 1.674), 0.24,  0.0),
        (( 0.114, -0.022, 1.654), 0.05,  2.0),
    ]
    part_crest_front = [
        (( 0.024, -0.028, 1.778), 0.48,  0.0),
        ((-0.008, -0.046, 1.774), 0.96,  2.0),
        ((-0.046, -0.062, 1.758), 0.96,  4.0),
        ((-0.084, -0.066, 1.724), 0.72,  4.0),
        ((-0.106, -0.058, 1.688), 0.30,  2.0),
        ((-0.114, -0.050, 1.666), 0.05,  0.0),
    ]
    add_continuous_lock(
        "M01_L5_CrownBridge_70", part_bridge_70, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.026, thickness=0.0044,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_edge_outlines=True,
        flush_crescent=True,
    )
    add_continuous_lock(
        "M01_L5_CrownBridge_30", part_bridge_30, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.025, thickness=0.0044,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_edge_outlines=True,
        flush_crescent=True,
    )
    add_continuous_lock(
        "M01_L5_CrownCrestFront", part_crest_front, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.024, thickness=0.0044,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_edge_outlines=True,
        flush_crescent=True,
    )

    bpy.ops.wm.save_mainfile()

    total_verts = sum(len(o.data.vertices) for o in hair_col.objects if o.type == "MESH")
    total_tris = sum(sum(max(0, len(p.vertices) - 2) for p in o.data.polygons) for o in hair_col.objects if o.type == "MESH")
    max_z = max(max(v.co.z for v in o.data.vertices) for o in hair_col.objects if o.type == "MESH")
    min_z = min(min(v.co.z for v in o.data.vertices) for o in hair_col.objects if o.type == "MESH")
    print(
        f"M01_V3_BUILT objects={len(hair_col.objects)} verts={total_verts} tris={total_tris} "
        f"z=[{min_z:.4f}..{max_z:.4f}] atlas={atlas_path}"
    )


if __name__ == "__main__":
    build_m01()
