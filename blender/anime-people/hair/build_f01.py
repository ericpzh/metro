"""Author Phase 1 hairstyle F01 (Silk curtains — v9 unified top-to-bottom continuous anime sculpt).

v9 Unified Upper/Lower Detail & Smooth Transition:
- Eliminates the sharp mid-head split where wide featureless outer paddles previously swept across
  the detailed upper hair:
  1. Replaces single wide front/side paddles with cohesive multi-strand clusters (3 flush parallel
     strands per front collarbone drape + 11 parallel medium-width sculpted outer back/side strands)
     so the lower half has the EXACT SAME strand density, highlight sheen, and crisp anime ink
     detail as the upper crown!
  2. Smooth, unbroken parallel flow paths from crown parting (s=0) to tapered wavy tips (s=1):
     zero cross-over diagonal paddles, zero abrupt nape/shoulder kink (gentle shoulder clearance
     starts smoothly from upper-mid length z=1.52 down to 1.18).
  3. Flush skull-grounded fit across forehead, temples, cheeks, and back (zero floating air gaps,
     zero sweater/shoulder poke-through).
  4. Bold stylized anime trunk outlines (taper_outline=0.0 on outer strands, suppressed on
     sandwiched inner seam-seal layer & ribbon undersides so zero dark back-hull bars poke through).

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


def generate_f01_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas with UNIFIED top-to-bottom strand detail.

    Every strand keeps consistent silky sheen, rich multi-sub-strand ink flow lines, and bold
    stylized borders continuously from crown (v=0.05) all the way through the lower waves (v=0.98)
    — zero washed-out/muddy lower half!
    """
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
        # Consistent luminous cel tone from crown through lower waves (gentle root shadow + subtle tip depth)
        root_ao = (1.0 - smoothstep(0.0, 0.075, v_top)) * 0.11
        tip_grad = smoothstep(0.82, 1.0, v_top) * 0.05
        tone = base_tone - root_ao - tip_grad

        # Subtle longitudinal sub-strand light/dark ribbing (gives the lower half the SAME silk texture as the top!)
        sub_rib = 0.032 * math.cos((u_local - 0.5) * math.pi * 6.0 + curve_dir * 0.6 * math.sin(v_top * math.pi * 1.5))
        tone += sub_rib

        # Upper crown angel-ring highlight + matching silky mid/lower wave highlights!
        halo_u_mask = 1.0 - smoothstep(0.28, 0.47, abs(u_local - 0.50))
        halo_crown = math.exp(-(((v_top - (0.21 + 0.012 * math.sin((u_local - 0.5) * math.pi * 2.0))) / 0.042) ** 2))
        halo_mid   = math.exp(-(((v_top - (0.55 + 0.016 * math.cos((u_local - 0.5) * math.pi * 2.0))) / 0.070) ** 2)) * 0.72
        halo_lower = math.exp(-(((v_top - (0.78 + 0.014 * math.sin((u_local - 0.5) * math.pi * 2.0))) / 0.062) ** 2)) * 0.54
        tone += halo_amp * (halo_crown + halo_mid + halo_lower) * halo_u_mask

        # Crisp edge bevel framing the bold ink border
        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.025, 0.16, edge_dist)) * 0.070

        # Continuous bold stylized anime ink border from right below parting to tip (uniform top-to-bottom!)
        root_ink_fade = smoothstep(0.015, 0.08, v_top)
        bw = border_width * (1.0 - 0.16 * smoothstep(0.86, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.48, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

        # Two delicate continuous flowing sub-strand lines running ALL THE WAY from upper head to lower tips!
        ink = edge_ink
        for u0, amp, freq, phase, lw0, str_mult in (
            (0.36, 0.045, 1.4, 0.20, 0.0082, 1.00),
            (0.67, 0.040, 1.6, 1.35, 0.0072, 0.78),
        ):
            if 0.06 <= v_top <= 0.94:
                t_seg = (v_top - 0.06) / 0.88
                u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                d_line = abs(u_local - u_curve)
                lw = lw0 * (1.0 - 0.25 * smoothstep(0.75, 1.0, t_seg))
                taper = smoothstep(0.0, 0.10, t_seg) * (1.0 - smoothstep(0.86, 1.0, t_seg))
                # Soft gleam break across the bright crown halo
                halo_break = 1.0 - 0.55 * halo_crown
                ink = max(ink, (1.0 - smoothstep(lw * 0.38, lw * 1.15, d_line)) * inner_line_strength * str_mult * taper * halo_break)

        # Clean anime tip ink
        if v_top > 0.960:
            ink = max(ink, smoothstep(0.960, 0.994, v_top) * 0.78)

        return tone * (1.0 - ink) + 0.048 * ink

    for py in range(size):
        v_bl = (py + 0.5) / size
        v_top = 1.0 - v_bl
        row_off = py * size * 4

        for px in range(size):
            if px < b0_end:
                u0 = (px + 0.5) / max(1, b0_end)
                part_crease = 0.14 * math.exp(-(((u0 - 0.50) / 0.08) ** 2)) * (1.0 - smoothstep(0.20, 0.55, v_top))
                final_tone = 0.60 - 0.07 * v_top - part_crease
            elif px < b1_end:
                u_l = (px - b0_end + 0.5) / max(1, b1_end - b0_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.63,
                    halo_amp=0.14,
                    edge_ink_strength=0.68,
                    border_width=0.020,
                    inner_line_strength=0.38,
                    curve_dir=1.0,
                )
            elif px < b2_end:
                u_l = (px - b1_end + 0.5) / max(1, b2_end - b1_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.69,
                    halo_amp=0.19,
                    edge_ink_strength=0.76,
                    border_width=0.021,
                    inner_line_strength=0.48,
                    curve_dir=-1.0,
                )
            else:
                u_l = (px - b2_end + 0.5) / max(1, size - b2_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.72,
                    halo_amp=0.22,
                    edge_ink_strength=0.88,
                    border_width=0.023,
                    inner_line_strength=0.56,
                    curve_dir=1.0,
                )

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


def enforce_torso_shoulder_clearance(p: Vector, is_front_lock: bool = False) -> Vector:
    """Gentle, high-starting smooth envelope so hair glides around shoulders with ZERO sudden kink!"""
    out = p.copy()

    if not is_front_lock:
        if out.z >= 1.48:
            return out
        # Start transitioning gently from z=1.48 all the way to z=1.20 (no abrupt bend at z=1.40!)
        t_drop = smoothstep(1.48, 1.20, out.z)
        arm_zone = math.exp(-(((abs(out.x) - 0.155) / 0.072) ** 2)) * smoothstep(1.44, 1.24, out.z)
        center_back_y = 0.056 + 0.062 * t_drop
        shoulder_back_y = 0.048 + 0.064 * t_drop + 0.026 * arm_zone
        side_w = smoothstep(0.05, 0.14, abs(out.x))
        min_back_y = center_back_y * (1.0 - side_w) + shoulder_back_y * side_w

        if out.y > -0.02 and out.y < min_back_y:
            push = (min_back_y - out.y) * smoothstep(-0.02, 0.04, out.y)
            out.y += push
    else:
        if out.z < 1.38:
            t_drop = smoothstep(1.38, 1.20, out.z)
            max_front_y = -0.062 - 0.028 * t_drop
            if abs(out.x) < 0.155 and out.y > max_front_y:
                out.y = max_front_y
            if 1.18 <= out.z <= 1.35 and 0.105 <= abs(out.x) <= 0.175 and out.y > -0.070:
                out.y = min(out.y, -0.070)

    return out


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Tight skull-hugging inner core (eliminates any sky/scalp gap behind bangs or between strands)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 28
    segs_v = 10
    cx, cy = 0.0, 0.004
    crown_z = 1.636

    grid = []
    for iv in range(segs_v + 1):
        t = iv / segs_v
        row = []
        for iu in range(segs_u + 1):
            u_c = iu / segs_u
            ang_front = (u_c - 0.5) * 2.0 * math.pi
            az = ang_front % (2.0 * math.pi)
            abs_front = abs(ang_front)
            back_w = smoothstep(math.radians(28.0), math.radians(82.0), abs_front)

            max_phi = math.radians(40.0) * (1.0 - back_w) + math.radians(102.0) * back_w
            phi = t * max_phi
            r_skull = 0.108 * math.sin(phi)
            z = crown_z - 0.104 * (1.0 - math.cos(phi)) - 0.042 * (t ** 2.2) * back_w

            x = cx + math.sin(az) * r_skull * 0.96
            y = cy - math.cos(az) * r_skull * 0.98
            row.append(bm.verts.new(Vector((x, y, z))))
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
    mesh = bpy.data.meshes.new("F01_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("F01_InnerScalpCore", mesh)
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
    base_half_width: float = 0.028,
    thickness: float = 0.0056,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.14,
    suppress_outline_until_t: float = 0.0,
    head_center_xy: tuple[float, float] = (0.0, 0.004),
) -> bpy.types.Object:
    """Build a solid, finely detailed, twist-free continuous crown-to-tip anime hair strand."""
    pts_in = [Vector(p[0]) for p in ctrl_points]
    rads_in = [float(p[1]) for p in ctrl_points]
    tilts_in = [float(p[2]) for p in ctrl_points]

    sampled = eval_catmull_rom(pts_in, samples_per_seg)
    m = len(sampled)

    prof = [
        (-1.00, -0.16, 0.00),
        (-0.52,  0.74, 0.24),
        ( 0.00,  1.00, 0.50),
        ( 0.52,  0.74, 0.76),
        ( 1.00, -0.16, 1.00),
        ( 0.00, -0.48, 0.50),
    ]
    n_prof = len(prof)
    u_min, u_max = uv_band
    u_span = u_max - u_min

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

        head_center = Vector((head_center_xy[0], head_center_xy[1], 1.522))
        radial_xy = Vector((co.x - head_center_xy[0], co.y - head_center_xy[1], 0.0))
        if radial_xy.length_squared < 1e-6:
            radial_xy = Vector((0.0, -1.0, 0.0))
        else:
            radial_xy.normalize()

        sph_dir = co - head_center
        if sph_dir.length_squared > 1e-6:
            sph_dir.normalize()
        else:
            sph_dir = Vector((0.0, 0.0, 1.0))

        crown_w = smoothstep(1.50, 1.62, co.z)
        out_dir = (radial_xy * (1.0 - crown_w) + sph_dir * crown_w)
        if out_dir.length_squared > 1e-6:
            out_dir.normalize()
        else:
            out_dir = Vector((0.0, 0.0, 1.0))

        out_ax = out_dir - tang * out_dir.dot(tang)
        if out_ax.length_squared < 1e-8:
            out_ax = Vector((0.0, 0.0, 1.0)) - tang * tang.z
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
        th = thickness * (0.32 + 0.68 * min(1.12, r_val))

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

        def calc_taper(t_v: float) -> float:
            if suppress_outline_until_t > 0.0:
                if t_v <= suppress_outline_until_t:
                    return 1.0
                ramp = smoothstep(suppress_outline_until_t, min(0.95, suppress_outline_until_t + 0.14), t_v)
                base_t = 1.0 * (1.0 - ramp) + taper_outline * ramp
            else:
                root_fade = (1.0 - smoothstep(0.0, root_outline_fade_t, t_v)) * 0.80
                base_t = taper_outline + (1.0 - taper_outline) * root_fade
            tip_fade = smoothstep(0.92, 1.0, t_v) * 0.42
            return min(1.0, base_t + (1.0 - base_t) * tip_fade)

        taper0 = calc_taper(t_vals[i])
        taper1 = calc_taper(t_vals[i + 1])

        for k in range(n_prof):
            nk = (k + 1) % n_prof
            f = bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
            if k < 4:
                u_k = u_min + prof[k][2] * u_span
                u_nk = u_min + prof[nk][2] * u_span
                ft0, ft1 = taper0, taper1
            else:
                u_k = u_min + 0.50 * u_span
                u_nk = u_min + 0.50 * u_span
                ft0, ft1 = 1.0, 1.0

            f.loops[0][uv_layer].uv = (u_k, v0)
            f.loops[1][uv_layer].uv = (u_nk, v0)
            f.loops[2][uv_layer].uv = (u_nk, v1)
            f.loops[3][uv_layer].uv = (u_k, v1)
            f.loops[0][taper_layer].uv = (1.0, 1.0 - ft0)
            f.loops[1][taper_layer].uv = (1.0, 1.0 - ft0)
            f.loops[2][taper_layer].uv = (1.0, 1.0 - ft1)
            f.loops[3][taper_layer].uv = (1.0, 1.0 - ft1)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)
    return obj


def cascade_lock_point(
    az_deg: float,
    s: float,
    layer_idx: int,
    z_bottom: float,
    az_drift_deg: float = 0.0,
    wave_az_deg: float = 0.0,
    wave_rad: float = 0.0,
    wave_phase: float = 0.0,
    part_y_root: float = 0.015,
    extra_flare: float = 0.0,
) -> Vector:
    """Evaluate a silky, parallel-flowing, kink-free crown-to-tip 3D spine point."""
    cx, cy = 0.0, 0.004
    crown_z = 1.640 + layer_idx * 0.0003

    # Ultra-flush physical contact spacing so all layers move as ONE unified cohesive head of hair!
    layer_crown_off = layer_idx * 0.00065
    layer_fall_off = layer_idx * 0.00100
    layer_r = layer_crown_off * (1.0 - smoothstep(0.30, 0.78, s)) + layer_fall_off * smoothstep(0.30, 0.78, s)

    # Smooth parallel flow: gentle shared S-wave sway, NO cross-over diagonal paddles!
    fall_k = smoothstep(0.24, 1.0, s)
    shared_sway = 2.8 * math.sin(fall_k * math.pi * 1.85 - 0.35) * smoothstep(0.28, 0.95, s)
    az_cur_deg = (
        az_deg
        + az_drift_deg * smoothstep(0.10, 0.92, s)
        + shared_sway
        + wave_az_deg * math.sin(fall_k * math.pi * 2.0 + wave_phase) * smoothstep(0.26, 0.96, s)
    )
    az = math.radians(az_cur_deg)

    # Flush rounded skull dome (s in [0, 0.36])
    if s <= 0.36:
        u = s / 0.36
        phi = u * math.radians(80.0)
        z = crown_z - 0.112 * (1.0 - math.cos(phi))
        r_dome = (0.111 + layer_r) * math.sin(phi)
        root_blend = smoothstep(0.0, 0.36, u)
        x_dome = cx + math.sin(az) * r_dome * 0.975
        y_dome = cy - math.cos(az) * r_dome * 0.995
        arch_puff = 0.0030 * math.sin(u * math.pi) * smoothstep(0.0, 0.28, u)
        x = x_dome * root_blend
        y = part_y_root * (1.0 - root_blend) + y_dome * root_blend
        z = (crown_z - 0.002) * (1.0 - root_blend) + (z + arch_puff) * root_blend
        return Vector((x, y, z))

    # Below crown join (s in (0.36, 1.0]): ONE smooth, continuous, kink-free gravity drape!
    u_fall = (s - 0.36) / 0.64
    phi_j = math.radians(80.0)
    z_join = crown_z - 0.112 * (1.0 - math.cos(phi_j))
    r_join = (0.111 + layer_r) * math.sin(phi_j)

    z = z_join * (1.0 - u_fall) + z_bottom * u_fall

    # Gradual, continuous shoulder glide from top of fall (u_fall=0) to hem (u_fall=1) — ZERO sharp bend!
    shoulder_glide = 0.016 * smoothstep(0.02, 0.70, u_fall)
    s_wave_r = wave_rad * math.sin(u_fall * math.pi * 2.0 + wave_phase * 0.35) * smoothstep(0.18, 0.94, u_fall)
    soft_hem_bloom = (0.006 + extra_flare * 0.4) * (u_fall ** 1.85)
    tip_tuck = -0.005 * smoothstep(0.80, 1.0, u_fall)

    # Let adjacent locks turn together at the shoulder, then fan out in groups.
    turn = smoothstep(0.30, 0.95, u_fall)
    r = r_join + shoulder_glide + s_wave_r + soft_hem_bloom + tip_tuck
    r += 0.012 * math.sin(2.5 * math.pi * u_fall + 0.4 * wave_phase) * turn
    z += 0.019 * math.sin(4.0 * az + 0.7 * wave_phase) * turn
    x = cx + math.sin(az) * r * (1.01 + 0.07 * (u_fall ** 1.4))
    y = cy - math.cos(az) * r * 0.99

    p = Vector((x, y, z))
    return enforce_torso_shoulder_clearance(p, is_front_lock=False)


def build_cascade_lock(
    name: str,
    az_deg: float,
    layer_idx: int,
    z_bottom: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.032,
    thickness: float = 0.0056,
    az_drift_deg: float = 0.0,
    wave_az_deg: float = 4.5,
    wave_rad: float = 0.005,
    wave_phase: float = 0.0,
    part_y_root: float = 0.015,
    extra_flare: float = 0.0,
    is_outer_trunk: bool = False,
) -> bpy.types.Object:
    """Create one continuous flush crown-to-tip parallel hair strand."""
    s_stops = [0.00, 0.06, 0.15, 0.26, 0.38, 0.54, 0.70, 0.84, 0.94, 1.00]
    w_profile = [0.40, 0.76, 0.98, 1.05, 1.06, 1.04, 0.94, 0.74, 0.38, 0.05]
    tilt_base = 2.0 if az_deg < 180.0 else (-2.0 if az_deg > 180.0 else 0.0)
    tilts = [0.0, tilt_base * 0.3, tilt_base * 0.7, tilt_base, tilt_base, tilt_base * 0.8, tilt_base * 0.5, tilt_base * 0.6, tilt_base * 0.8, tilt_base]

    ctrl = []
    for s, w, tilt in zip(s_stops, w_profile, tilts):
        p = cascade_lock_point(
            az_deg=az_deg,
            s=s,
            layer_idx=layer_idx,
            z_bottom=z_bottom,
            az_drift_deg=az_drift_deg,
            wave_az_deg=wave_az_deg,
            wave_rad=wave_rad,
            wave_phase=wave_phase,
            part_y_root=part_y_root,
            extra_flare=extra_flare,
        )
        ctrl.append(((p.x, p.y, p.z), w, tilt))

    if is_outer_trunk:
        suppress_t = 0.0
        eff_taper = 0.0
        root_fade = 0.12
    else:
        suppress_t = 0.78
        eff_taper = 0.05
        root_fade = 0.20

    return add_continuous_lock(
        name=name,
        ctrl_points=ctrl,
        hair_col=hair_col,
        hair_mat=hair_mat,
        uv_band=uv_band,
        samples_per_seg=3,
        base_half_width=half_width,
        thickness=thickness,
        taper_outline=eff_taper,
        root_outline_fade_t=root_fade,
        suppress_outline_until_t=suppress_t,
    )


def build_f01() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_f01_ink_atlas(ATLAS_PATH, size=2048)

    import sys
    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_INNER = (0.185, 0.445)
    BAND_MID   = (0.455, 0.715)
    BAND_OUTER = (0.725, 0.995)

    # ------------------------------------------------------------------
    # 0. TIGHT INNER SKULL CORE
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # LAYERS 0..2 — FLUSH UNDER-CASCADE SEAM-SEAL (7 wide continuous crown-to-hem locks)
    # Tightly seals all seams behind the 11 sculpted outer back/side strands (zero gaps!).
    # ------------------------------------------------------------------
    inner_specs = [
        ("F01_L0_BackC",   180.0, 0, 1.158, 0.064,  0.0,  3.5, 0.005, 0.3,  0.038),
        ("F01_L1_BackL1",  152.0, 1, 1.162, 0.060, -1.0, -4.0, 0.005, 0.7,  0.032),
        ("F01_L1_BackR1",  208.0, 1, 1.162, 0.060,  1.0,  4.0, 0.005, 1.1,  0.032),
        ("F01_L2_BackL2",  126.0, 2, 1.170, 0.056,  2.5, -4.0, 0.005, 1.4,  0.018),
        ("F01_L2_BackR2",  234.0, 2, 1.170, 0.056, -2.5,  4.0, 0.005, 1.8,  0.018),
        ("F01_L2_SideL",   104.0, 2, 1.184, 0.048,  4.5, -3.5, 0.005, 0.6,  0.002),
        ("F01_L2_SideR",   256.0, 2, 1.184, 0.048, -4.5,  3.5, 0.005, 1.0,  0.002),
    ]
    for name, az, lyr, zb, hw, drift, waz, wr, ph, py_root in inner_specs:
        build_cascade_lock(
            name=name, az_deg=az, layer_idx=lyr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0052,
            az_drift_deg=drift, wave_az_deg=waz, wave_rad=wr, wave_phase=ph,
            part_y_root=py_root, extra_flare=0.0, is_outer_trunk=False,
        )

    # ------------------------------------------------------------------
    # LAYERS 3..5 — FLUSH MID-STRAND FILL (6 continuous parallel locks)
    # ------------------------------------------------------------------
    mid_specs = [
        ("F01_L3_MidL1",   166.0, 3, 1.162, 0.044, -0.5,  4.0, 0.005, 0.5,  0.034),
        ("F01_L3_MidR1",   194.0, 3, 1.162, 0.044,  0.5, -4.0, 0.005, 0.9,  0.034),
        ("F01_L4_MidL2",   138.0, 4, 1.172, 0.042,  1.5, -4.5, 0.005, 1.2,  0.020),
        ("F01_L4_MidR2",   222.0, 4, 1.172, 0.042, -1.5,  4.5, 0.005, 1.6,  0.020),
        ("F01_L5_SideL",   112.0, 5, 1.186, 0.038,  4.0, -4.0, 0.005, 0.8, -0.002),
        ("F01_L5_SideR",   248.0, 5, 1.186, 0.038, -4.0,  4.0, 0.005, 1.2, -0.002),
    ]
    for name, az, lyr, zb, hw, drift, waz, wr, ph, py_root in mid_specs:
        build_cascade_lock(
            name=name, az_deg=az, layer_idx=lyr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_MID,
            half_width=hw, thickness=0.0054,
            az_drift_deg=drift, wave_az_deg=waz, wave_rad=wr, wave_phase=ph,
            part_y_root=py_root, extra_flare=0.001, is_outer_trunk=False,
        )

    # ------------------------------------------------------------------
    # LAYERS 6..7 — UNIFIED PARALLEL OUTER ANIME HAIR STRANDS (11 cohesive crown-to-tip strands!)
    # Every strand is medium-sculpted (hw=0.027..0.033) and flows PARALLEL from crown to tip
    # (az_drift_deg <= 4 deg — ZERO diagonal cross-over paddle hiding the lower half!).
    # Consistent top-to-bottom strand detail, silk sheen, and bold anime outlines!
    # ------------------------------------------------------------------
    outer_specs = [
        ("F01_L6_StrandC",   180.0, 6, 1.154, 0.033,  0.5,  4.5, 0.005, 0.6,  0.034),
        ("F01_L6_StrandL1",  162.0, 6, 1.162, 0.031, -0.5, -4.5, 0.005, 0.9,  0.028),
        ("F01_L6_StrandR1",  198.0, 6, 1.162, 0.031,  0.5,  4.5, 0.005, 1.2,  0.028),
        ("F01_L6_StrandL2",  144.0, 6, 1.170, 0.030,  0.5, -5.0, 0.006, 1.5,  0.020),
        ("F01_L6_StrandR2",  216.0, 6, 1.170, 0.030, -0.5,  5.0, 0.006, 1.8,  0.020),
        ("F01_L7_StrandL3",  126.0, 7, 1.178, 0.029,  2.0, -5.0, 0.006, 2.0,  0.008),
        ("F01_L7_StrandR3",  234.0, 7, 1.178, 0.029, -2.0,  5.0, 0.006, 2.3,  0.008),
        ("F01_L7_SideL1",    110.0, 7, 1.190, 0.028,  3.5, -4.5, 0.006, 0.4, -0.004),
        ("F01_L7_SideR1",    250.0, 7, 1.190, 0.028, -3.5,  4.5, 0.006, 0.7, -0.004),
        ("F01_L7_SideL2",     91.0, 7, 1.204, 0.030,  6.0, -4.0, 0.006, 1.0, -0.016),
        ("F01_L7_SideR2",    269.0, 7, 1.204, 0.030, -6.0,  4.0, 0.006, 1.3, -0.016),
    ]
    for name, az, lyr, zb, hw, drift, waz, wr, ph, py_root in outer_specs:
        build_cascade_lock(
            name=name, az_deg=az, layer_idx=lyr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_OUTER,
            half_width=hw, thickness=0.0056,
            az_drift_deg=drift, wave_az_deg=waz, wave_rad=wr, wave_phase=ph,
            part_y_root=py_root, extra_flare=0.002, is_outer_trunk=True,
        )

    # ------------------------------------------------------------------
    # LAYER 8 — MULTI-STRAND FRONT COLLARBONE CLUSTERS (6 finely sculpted strands, 3 per side!)
    # Replaces the single blunt wide front paddle with 3 closely nestled parallel flowing strands
    # per side (rear-temple taper + main collarbone wave + inner cheek ribbon) so the side profile
    # matches the exact fine multi-strand detail of the upper head all the way to wispy pointed tips!
    # ------------------------------------------------------------------
    def clear_front(pts: list[tuple[tuple[float, float, float], float, float]]) -> list[tuple[tuple[float, float, float], float, float]]:
        out = []
        for (x, y, z), r, tilt in pts:
            p = enforce_torso_shoulder_clearance(Vector((x, y, z)), is_front_lock=True)
            out.append(((p.x, p.y, p.z), r, tilt))
        return out

    # 8A. Rear-side front-drape companion strand (hugs the convex crown dome with zero chord dip!)
    front_rear_l = clear_front([
        ((0.002, -0.008, 1.641), 0.46,  0.0),
        ((0.042, -0.015, 1.634), 0.94,  3.0),
        ((0.074, -0.022, 1.612), 1.06,  4.0),   # Convex crown arch — stays cleanly OUTSIDE InnerScalpCore!
        ((0.100, -0.028, 1.568), 1.08,  5.0),
        ((0.115, -0.034, 1.500), 1.02,  4.0),
        ((0.118, -0.048, 1.422), 0.90, -2.0),
        ((0.116, -0.068, 1.352), 0.72, -6.0),
        ((0.132, -0.076, 1.292), 0.44,  6.0),
        ((0.152, -0.070, 1.244), 0.16,  12.0),
        ((0.164, -0.064, 1.224), 0.04,  15.0),
    ])
    front_rear_r = clear_front([
        ((-0.002, -0.008, 1.641), 0.46,  0.0),
        ((-0.042, -0.015, 1.634), 0.94, -3.0),
        ((-0.074, -0.022, 1.612), 1.06, -4.0),
        ((-0.100, -0.028, 1.568), 1.08, -5.0),
        ((-0.117, -0.034, 1.498), 1.02, -4.0),
        ((-0.120, -0.048, 1.420), 0.90,  2.0),
        ((-0.120, -0.068, 1.348), 0.72,  6.0),
        ((-0.134, -0.074, 1.288), 0.44, -6.0),
        ((-0.126, -0.076, 1.242), 0.16, -12.0),
        ((-0.116, -0.076, 1.224), 0.04, -15.0),
    ])
    add_continuous_lock(
        "F01_L8_FrontRear_L", front_rear_l, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=4, base_half_width=0.026, thickness=0.0056,
        taper_outline=0.02, root_outline_fade_t=0.14,
    )
    add_continuous_lock(
        "F01_L8_FrontRear_R", front_rear_r, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=4, base_half_width=0.026, thickness=0.0056,
        taper_outline=0.02, root_outline_fade_t=0.14,
    )

    # 8B. Main graceful collarbone S-wave strand (convex crown arch + sleek finely tapered point!)
    front_drape_l = clear_front([
        ((0.002, -0.026, 1.641), 0.38,  0.0),
        ((0.038, -0.038, 1.633), 0.88,  3.0),
        ((0.068, -0.048, 1.610), 1.02,  4.0),
        ((0.094, -0.056, 1.568), 1.04,  5.0),
        ((0.111, -0.054, 1.500), 1.02,  4.0),
        ((0.112, -0.064, 1.422), 0.92, -4.0),
        ((0.093, -0.087, 1.354), 0.78, -10.0),
        ((0.114, -0.098, 1.288), 0.56,  8.0),
        ((0.154, -0.084, 1.230), 0.28,  15.0),
        ((0.142, -0.085, 1.183), 0.04,  18.0),
    ])
    front_drape_r = clear_front([
        ((-0.002, -0.026, 1.641), 0.38,  0.0),
        ((-0.038, -0.038, 1.633), 0.88, -3.0),
        ((-0.068, -0.048, 1.610), 1.02, -4.0),
        ((-0.094, -0.056, 1.568), 1.04, -5.0),
        ((-0.113, -0.054, 1.498), 1.02, -4.0),
        ((-0.114, -0.064, 1.418), 0.92,  2.0),
        ((-0.091, -0.092, 1.338), 0.78,  8.0),
        ((-0.128, -0.100, 1.266), 0.54, -8.0),
        ((-0.116, -0.092, 1.220), 0.26, -14.0),
        ((-0.098, -0.090, 1.196), 0.04, -18.0),
    ])
    add_continuous_lock(
        "F01_L8_FrontDrape_L", front_drape_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.024, thickness=0.0064,
        taper_outline=0.0, root_outline_fade_t=0.12,
    )
    add_continuous_lock(
        "F01_L8_FrontDrape_R", front_drape_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.024, thickness=0.0064,
        taper_outline=0.0, root_outline_fade_t=0.12,
    )

    # 8C. Inner cheek-framing layered strand nestled flush between Main Drape and CurtainBang
    cheek_mid_l = clear_front([
        ((0.002, -0.040, 1.640), 0.36,  0.0),
        ((0.034, -0.056, 1.628), 0.86,  3.0),
        ((0.062, -0.070, 1.602), 0.98,  4.0),
        ((0.084, -0.076, 1.562), 1.00,  5.0),
        ((0.104, -0.070, 1.494), 0.90,  4.0),
        ((0.104, -0.076, 1.426), 0.68, -5.0),
        ((0.094, -0.086, 1.368), 0.36, -10.0),
        ((0.108, -0.086, 1.334), 0.05,  6.0),
    ])
    cheek_mid_r = clear_front([
        ((-0.002, -0.040, 1.640), 0.36,  0.0),
        ((-0.034, -0.056, 1.628), 0.86, -3.0),
        ((-0.062, -0.070, 1.602), 0.98, -4.0),
        ((-0.086, -0.074, 1.562), 0.98, -5.0),
        ((-0.106, -0.068, 1.492), 0.88, -4.0),
        ((-0.106, -0.074, 1.424), 0.64,  4.0),
        ((-0.096, -0.082, 1.368), 0.34,  10.0),
        ((-0.088, -0.084, 1.338), 0.05,  14.0),
    ])
    add_continuous_lock(
        "F01_L8_CheekMid_L", cheek_mid_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.023, thickness=0.0056,
        taper_outline=0.0, root_outline_fade_t=0.14,
    )
    add_continuous_lock(
        "F01_L8_CheekMid_R", cheek_mid_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.023, thickness=0.0056,
        taper_outline=0.0, root_outline_fade_t=0.14,
    )

    # ------------------------------------------------------------------
    # LAYER 9 — FLUSH FOREHEAD-HUGGING CURTAIN BANGS & PARTING (ZERO FLOATING AIR GAP!)
    # ------------------------------------------------------------------
    part_arch_l = [
        ((0.002, -0.054, 1.634), 0.44,  0.0),
        ((0.012, -0.078, 1.612), 0.96,  2.0),
        ((0.024, -0.104, 1.584), 0.94,  4.0),
        ((0.056, -0.106, 1.548), 0.80,  4.0),
        ((0.082, -0.086, 1.500), 0.56,  2.0),
        ((0.088, -0.078, 1.456), 0.26, -4.0),
        ((0.076, -0.080, 1.430), 0.05, -8.0),
    ]
    part_arch_r = [
        ((-0.002, -0.054, 1.634), 0.44,  0.0),
        ((-0.012, -0.078, 1.612), 0.94, -2.0),
        ((-0.024, -0.104, 1.584), 0.92, -4.0),
        ((-0.056, -0.105, 1.548), 0.78, -4.0),
        ((-0.084, -0.084, 1.500), 0.54, -2.0),
        ((-0.088, -0.076, 1.456), 0.24,  4.0),
        ((-0.076, -0.078, 1.430), 0.05,  8.0),
    ]
    add_continuous_lock(
        "F01_L9_PartArch_L", part_arch_l, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=4, base_half_width=0.027, thickness=0.0052,
        taper_outline=0.10, root_outline_fade_t=0.20, suppress_outline_until_t=0.52,
    )
    add_continuous_lock(
        "F01_L9_PartArch_R", part_arch_r, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=4, base_half_width=0.027, thickness=0.0052,
        taper_outline=0.10, root_outline_fade_t=0.20, suppress_outline_until_t=0.52,
    )

    bang_l = [
        ((0.003, -0.052, 1.638), 0.40,  0.0),
        ((0.022, -0.080, 1.616), 0.96,  4.0),
        ((0.058, -0.109, 1.568), 1.10,  6.0),
        ((0.092, -0.092, 1.498), 0.96,  4.0),
        ((0.098, -0.082, 1.442), 0.66, -4.0),
        ((0.084, -0.084, 1.404), 0.30, -10.0),
        ((0.068, -0.088, 1.388), 0.05, -14.0),
    ]
    add_continuous_lock(
        "F01_L9_CurtainBang_L", bang_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.029, thickness=0.0062,
        taper_outline=0.0, root_outline_fade_t=0.10,
    )

    bang_r = [
        ((-0.003, -0.052, 1.638), 0.40,  0.0),
        ((-0.022, -0.080, 1.616), 0.94, -4.0),
        ((-0.060, -0.108, 1.566), 1.04, -6.0),
        ((-0.096, -0.088, 1.496), 0.86, -4.0),
        ((-0.100, -0.078, 1.438), 0.52,  4.0),
        ((-0.086, -0.080, 1.398), 0.10,  8.0),
    ]
    add_continuous_lock(
        "F01_L9_CurtainBang_R", bang_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.028, thickness=0.0062,
        taper_outline=0.0, root_outline_fade_t=0.10,
    )

    bang_wisp_r = [
        ((-0.008, -0.094, 1.600), 0.18,  0.0),
        ((-0.042, -0.114, 1.564), 0.42, -4.0),
        ((-0.074, -0.108, 1.514), 0.36, -4.0),
        ((-0.084, -0.098, 1.466), 0.22,  4.0),
        ((-0.068, -0.102, 1.442), 0.05,  10.0),
    ]
    add_continuous_lock(
        "F01_L9_CheekWisp_R", bang_wisp_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.017, thickness=0.0044,
        taper_outline=0.06, root_outline_fade_t=0.14,
    )

    part_root_l = [
        ((0.000, -0.094, 1.600), 0.24, 0.0),
        ((0.010, -0.111, 1.580), 0.44, 0.0),
        ((0.028, -0.114, 1.560), 0.22, 0.0),
        ((0.040, -0.113, 1.546), 0.05, 0.0),
    ]
    part_root_r = [
        ((0.000, -0.094, 1.600), 0.24, 0.0),
        ((-0.010, -0.111, 1.580), 0.42, 0.0),
        ((-0.028, -0.114, 1.560), 0.20, 0.0),
        ((-0.040, -0.112, 1.546), 0.05, 0.0),
    ]
    add_continuous_lock(
        "F01_L9_PartRoot_L", part_root_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.017, thickness=0.0040,
        taper_outline=0.45, root_outline_fade_t=0.25,
    )
    add_continuous_lock(
        "F01_L9_PartRoot_R", part_root_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.017, thickness=0.0040,
        taper_outline=0.45, root_outline_fade_t=0.25,
    )

    bpy.ops.wm.save_mainfile()
    print(f"F01_V9_1_BUILT objects={len(hair_col.objects)} atlas={atlas_path}")


if __name__ == "__main__":
    build_f01()
