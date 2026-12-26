"""Author Phase 1 male hairstyle M02 (Tousled crop — Everyday Short Hair - Cerulean, v3).

Built to the approved F01 v9.2 standard + Honey-blonde anti-striping rules for the canonical
MAN head (baseHeight=1.7760, eyeHeight=1.64, headMax|X|=0.1152):
- ZERO monolithic outer dome slab with straight painted lines.
- Continuous crown-to-tip multi-layer sculpted anime strands across flush radial tiers over a
  compact hidden M02_InnerScalpCore (OutlineTaper=1.0 / v_blender=0.0).
- Exact measured Man skull-clearance occiput/nape envelope so ZERO painted mannequin scalp ever
  pokes through at the back, sides, or forehead V-gaps!
- Smooth rounded crown dome (z_apex ~ 1.784, zero twin bumps, zero back bump, zero chord dips).
- Cohesive diagonally sweeping feathered bangs (-X -> +X) with varied widths and clean skin-level
  forehead V-gaps, flush temple bridges, cheek-hugging tapered sideburns, signature feathered
  ear-back flicks, and clean tightly-tapered layered nape above the burgundy-sand collar (z=1.46).
- Bold stylized anime outlines on outer crests, bangs, sideburns, and separated tips, with
  inverted-hull outlines suppressed on ALL undersides (k>=4), inner core, tucked forehead
  under-seal, sandwiched inner/mid layers (above s=0.78), AND tucked lateral overlap edges
  (k=0,3) of overlapping crown/back strands so zero dark vertical zebra bars poke through in
  light dyes (Honey blonde / Ash brown).

Run via:
  npm run blender:exec -- blender/anime-people/hair/M02.blend --script blender/anime-people/hair/build_m02.py
"""

from __future__ import annotations

import math
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "M02_hair_atlas.png"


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


def generate_m02_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas tailored for M02 Tousled crop.

    4 specialized U bands:
      - Band 0 [0.00..0.18]: Hidden inner scalp core / tucked forehead under-seal.
      - Band 1 [0.18..0.44]: Inner/Mid seam-seal & layered nape strands (luminous matching tone,
                             subtle tip ink, zero dark upper-crown borders).
      - Band 2 [0.44..0.72]: Outer crown/back sculpted strands (luminous cel base, Genshin-style
                             stepped angel-ring highlight gleam, edge ink fades in below crown so
                             Honey blonde has ZERO back-crown vertical striping!).
      - Band 3 [0.72..1.00]: Hero bangs, sideburns, ear flicks & upper swoosh strands (crisp bold
                             stylized anime ink borders + bright highlight sheen + fine flow lines).
    """
    pixels = [0.0] * (size * size * 4)

    b0_end = int(size * 0.18)
    b1_end = int(size * 0.44)
    b2_end = int(size * 0.72)

    def eval_strand_pixel(
        u_local: float,
        v_top: float,
        base_tone: float,
        halo_amp: float,
        edge_ink_strength: float,
        edge_ink_start_v: float,
        border_width: float,
        inner_line_strength: float,
        inner_line_start_v: float,
        curve_dir: float,
        tip_dark: float = 0.032,
    ) -> float:
        root_ao = (1.0 - smoothstep(0.0, 0.080, v_top)) * 0.09
        tip_grad = smoothstep(0.76, 1.0, v_top) * tip_dark
        tone = base_tone - root_ao - tip_grad

        sub_rib = 0.025 * math.cos(
            (u_local - 0.5) * math.pi * 5.0 + curve_dir * 0.45 * math.sin(v_top * math.pi * 1.4)
        )
        tone += sub_rib * smoothstep(0.08, 0.28, v_top)

        # Crisp HoYo/Genshin stepped angel-ring specular highlight band (Cerulean reference)
        halo_u_mask = 1.0 - smoothstep(0.22, 0.45, abs(u_local - 0.50))
        zig = 0.020 * math.sin((u_local - 0.5) * math.pi * 4.5 + curve_dir * 0.6)
        halo_main = math.exp(-(((v_top - (0.35 + zig)) / 0.042) ** 2))
        halo_soft = math.exp(-(((v_top - (0.62 - zig * 0.6)) / 0.072) ** 2)) * 0.34
        tone += halo_amp * (halo_main + halo_soft) * halo_u_mask

        edge_dist = min(u_local, 1.0 - u_local)
        bevel_mask = smoothstep(edge_ink_start_v * 0.6, edge_ink_start_v + 0.14, v_top)
        tone -= (1.0 - smoothstep(0.022, 0.14, edge_dist)) * 0.046 * (0.20 + 0.80 * bevel_mask)

        root_ink_fade = smoothstep(edge_ink_start_v, min(0.92, edge_ink_start_v + 0.14), v_top)
        bw = border_width * (1.0 - 0.18 * smoothstep(0.84, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.45, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

        ink = edge_ink
        if inner_line_strength > 0.001:
            for u0, amp, freq, phase, lw0, str_mult in (
                (0.36, 0.038, 1.25, 0.25, 0.0074, 1.00),
                (0.66, 0.034, 1.35, 1.30, 0.0066, 0.72),
            ):
                if inner_line_start_v <= v_top <= 0.94:
                    t_seg = (v_top - inner_line_start_v) / max(0.05, 0.94 - inner_line_start_v)
                    u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                    d_line = abs(u_local - u_curve)
                    lw = lw0 * (1.0 - 0.28 * smoothstep(0.72, 1.0, t_seg))
                    taper = smoothstep(0.0, 0.14, t_seg) * (1.0 - smoothstep(0.84, 1.0, t_seg))
                    halo_break = 1.0 - 0.65 * halo_main
                    ink = max(
                        ink,
                        (1.0 - smoothstep(lw * 0.36, lw * 1.12, d_line))
                        * inner_line_strength
                        * str_mult
                        * taper
                        * halo_break,
                    )

        if v_top > 0.952:
            ink = max(ink, smoothstep(0.952, 0.992, v_top) * 0.76)

        return tone * (1.0 - ink) + 0.048 * ink

    for py in range(size):
        v_bl = (py + 0.5) / size
        v_top = 1.0 - v_bl
        row_off = py * size * 4

        for px in range(size):
            if px < b0_end:
                u0 = (px + 0.5) / max(1, b0_end)
                whorl_ao = 0.07 * math.exp(-(((u0 - 0.50) / 0.16) ** 2)) * (1.0 - smoothstep(0.18, 0.50, v_top))
                final_tone = 0.64 - 0.04 * v_top - whorl_ao
            elif px < b1_end:
                u_l = (px - b0_end + 0.5) / max(1, b1_end - b0_end)
                final_tone = eval_strand_pixel(
                    u_l,
                    v_top,
                    base_tone=0.69,
                    halo_amp=0.16,
                    edge_ink_strength=0.40,
                    edge_ink_start_v=0.62,
                    border_width=0.018,
                    inner_line_strength=0.18,
                    inner_line_start_v=0.52,
                    curve_dir=1.0,
                    tip_dark=0.032,
                )
            elif px < b2_end:
                u_l = (px - b1_end + 0.5) / max(1, b2_end - b1_end)
                final_tone = eval_strand_pixel(
                    u_l,
                    v_top,
                    base_tone=0.72,
                    halo_amp=0.24,
                    edge_ink_strength=0.66,
                    edge_ink_start_v=0.52,
                    border_width=0.020,
                    inner_line_strength=0.28,
                    inner_line_start_v=0.40,
                    curve_dir=-1.0,
                    tip_dark=0.032,
                )
            else:
                u_l = (px - b2_end + 0.5) / max(1, size - b2_end)
                final_tone = eval_strand_pixel(
                    u_l,
                    v_top,
                    base_tone=0.74,
                    halo_amp=0.28,
                    edge_ink_strength=0.84,
                    edge_ink_start_v=0.18,
                    border_width=0.023,
                    inner_line_strength=0.38,
                    inner_line_start_v=0.20,
                    curve_dir=1.0,
                    tip_dark=0.032,
                )

            r, g, b, a = tone_to_srgb_hair(final_tone)
            idx = row_off + px * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

    old_img = bpy.data.images.get("M02_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("M02_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


MAN_HEAD_CENTER = Vector((0.0, 0.000, 1.655))

# Exact smooth outer-hair envelope fitted directly over measured canonical MAN skull bounds:
#   Man skull: z=1.76(0.058,0.061), 1.74(0.090,0.094), 1.72(0.099,0.104), 1.70(0.110,0.115),
#              1.68(0.113,0.119), 1.65(0.115,0.121), 1.62(0.114,0.118), 1.60(0.110,0.109),
#              1.58(0.107,0.098), 1.56(0.095,0.065), 1.54(0.082,0.043), 1.52(0.049,0.043).
# Every stop stays cleanly +5..12 mm OUTSIDE the Man skull (ZERO skull/scalp poke-through!),
# while curving smoothly and naturally into the tapered nape!
MAN_HAIR_ENVELOPE: list[tuple[float, float, float]] = [
    # (z,      r_x,    r_y_back)
    (1.7835, 0.000,  0.000),
    (1.7760, 0.044,  0.046),
    (1.7600, 0.075,  0.078),
    (1.7400, 0.101,  0.105),
    (1.7200, 0.113,  0.118),
    (1.7000, 0.120,  0.125),
    (1.6800, 0.1235, 0.1285),
    (1.6500, 0.1245, 0.1295),
    (1.6200, 0.1225, 0.1265),
    (1.6000, 0.1185, 0.1205),
    (1.5800, 0.1125, 0.1100),
    (1.5600, 0.0995, 0.0890),
    (1.5400, 0.0850, 0.0640),
    (1.5200, 0.0660, 0.0530),
    (1.5000, 0.0540, 0.0490),
]


def eval_man_hair_envelope(z: float) -> tuple[float, float]:
    """Smoothly interpolate (r_x, r_y_back) for canonical Man hair at height z."""
    if z >= MAN_HAIR_ENVELOPE[0][0]:
        return (0.0, 0.0)
    if z <= MAN_HAIR_ENVELOPE[-1][0]:
        return (MAN_HAIR_ENVELOPE[-1][1], MAN_HAIR_ENVELOPE[-1][2])
    for idx in range(len(MAN_HAIR_ENVELOPE) - 1):
        z0, rx0, ry0 = MAN_HAIR_ENVELOPE[idx]
        z1, rx1, ry1 = MAN_HAIR_ENVELOPE[idx + 1]
        if z0 >= z >= z1:
            t = (z0 - z) / max(1e-6, z0 - z1)
            # Gentle cubic Hermite blend near apex, linear-smooth elsewhere
            if idx == 0:
                t = math.sqrt(clamp01(t))
            return (rx0 * (1.0 - t) + rx1 * t, ry0 * (1.0 - t) + ry1 * t)
    return (0.066, 0.053)


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact skull-hugging inner core (OutlineTaper=1.0 / v_blender=0.0).

    Follows the exact Man skull-safe envelope at -3.5 mm inside the outer hair so it seals any
    micro-seam across the crown/occiput without ever poking through outer strands or below the nape.
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 28
    segs_v = 12
    z_top = 1.7795

    grid = []
    for iv in range(segs_v + 1):
        t = iv / segs_v
        row = []
        for iu in range(segs_u + 1):
            u_c = iu / segs_u
            ang_front = (u_c - 0.5) * 2.0 * math.pi  # 0 = front (-Y), +-pi = back (+Y)
            az = ang_front % (2.0 * math.pi)
            abs_front = abs(ang_front)
            side_w = smoothstep(math.radians(46.0), math.radians(88.0), abs_front)
            back_w = smoothstep(math.radians(102.0), math.radians(146.0), abs_front)

            # Stop high above forehead bang V-gaps (1.712), above ear notch (1.665), and snugly above nape (1.565)
            z_end = (
                1.712 * (1.0 - side_w)
                + 1.665 * side_w * (1.0 - back_w)
                + 1.565 * back_w
            )
            # Cosine-like vertical spacing so rings cluster nicely around crown apex
            t_z = 1.0 - math.cos(t * math.pi * 0.5)
            z = z_top * (1.0 - t_z) + z_end * t_z
            rx_env, ry_env = eval_man_hair_envelope(z)
            # Tuck 3.5 mm inside the hair envelope (still strictly outside MannequinBody!)
            inset = 0.0035 * smoothstep(0.0, 0.25, t)
            rx = max(0.0, rx_env - inset)
            ry = max(0.0, ry_env - inset)

            x = math.sin(az) * rx
            y = -math.cos(az) * ry
            row.append(bm.verts.new(Vector((x, y, z))))
        grid.append(row)

    for iv in range(segs_v):
        for iu in range(segs_u):
            f = bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            u0 = 0.01 + (iu / segs_u) * 0.15
            u1 = 0.01 + ((iu + 1) / segs_u) * 0.15
            v0 = 1.0 - (iv / segs_v)
            v1 = 1.0 - ((iv + 1) / segs_v)
            for loop, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                loop[uv_layer].uv = uv
                # v_blender=0.0 => uv1.y=1.0 in Three.js => 100% outline suppressed
                loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("M02_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("M02_InnerScalpCore", mesh)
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
    base_half_width: float = 0.024,
    thickness: float = 0.0046,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.16,
    suppress_outline_until_t: float = 0.0,
    suppress_side_edge_outline_until_t: float = 0.0,
    head_center: Vector = MAN_HEAD_CENTER,
    tip_thin_mult: float = 0.68,
    flat_profile: bool = False,
    crown_clamp_offset: float | None = 0.0,
    dome_sag_strength: float = 1.0,
) -> bpy.types.Object:
    """Build a solid, twist-free continuous crown-to-tip sculpted anime hair strand."""
    pts_in = [Vector(p[0]) for p in ctrl_points]
    rads_in = [float(p[1]) for p in ctrl_points]
    tilts_in = [float(p[2]) for p in ctrl_points]

    sampled = eval_catmull_rom(pts_in, samples_per_seg)
    m = len(sampled)

    if flat_profile:
        prof = [
            (-1.00, -0.06, 0.00),
            (-0.55,  0.66, 0.22),
            ( 0.00,  0.90, 0.50),
            ( 0.55,  0.66, 0.78),
            ( 1.00, -0.06, 1.00),
            ( 0.00, -0.32, 0.50),
        ]
    else:
        prof = [
            (-1.00, -0.12, 0.00),
            (-0.52,  0.74, 0.24),
            ( 0.00,  1.00, 0.50),
            ( 0.52,  0.74, 0.76),
            ( 1.00, -0.12, 1.00),
            ( 0.00, -0.40, 0.50),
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

    # Harmonized Man crown clamp ellipsoid (apex at z = 1.655 + 0.130 = 1.785)
    dome_center = Vector((0.0, 0.000, 1.655))
    off = 0.0 if crown_clamp_offset is None else crown_clamp_offset
    rx_c = 0.1275 + off
    ry_c_front = 0.1305 + off
    ry_c_back = 0.1320 + off
    rz_c = 0.1300 + off

    for i, (co, t_along) in enumerate(sampled):
        if i == 0:
            tang = sampled[1][0] - sampled[0][0]
        elif i == m - 1:
            tang = sampled[-1][0] - sampled[-2][0]
        else:
            tang = sampled[i + 1][0] - sampled[i - 1][0]
        tang = tang.normalized() if tang.length_squared > 1e-10 else Vector((0.0, 0.0, -1.0))

        radial_xy = Vector((co.x - head_center.x, co.y - head_center.y, 0.0))
        if radial_xy.length_squared < 1e-6:
            radial_xy = Vector((0.0, -1.0, 0.0))
        else:
            radial_xy.normalize()

        sph_dir = co - head_center
        if sph_dir.length_squared > 1e-6:
            sph_dir.normalize()
        else:
            sph_dir = Vector((0.0, 0.0, 1.0))

        # Use spherical normal smoothly on both upper dome and lower occiput!
        crown_w = max(smoothstep(1.630, 1.740, co.z), smoothstep(1.615, 1.545, co.z) * 0.65)
        out_dir = radial_xy * (1.0 - crown_w) + sph_dir * crown_w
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
        tip_t = smoothstep(0.74, 1.0, t_along)
        th_scale = (1.0 - tip_t) + tip_thin_mult * tip_t
        th = thickness * (0.28 + 0.72 * min(1.12, r_val)) * th_scale

        ring = []
        dome_wrap = smoothstep(1.595, 1.735, co.z) * dome_sag_strength
        for px, py, _ua in prof:
            d_lat = px * w
            sag = (d_lat * d_lat) / (2.0 * 0.126) * dome_wrap
            v_co = co + x_ax * d_lat + out_ax * (py * th - sag)

            if crown_clamp_offset is not None and v_co.z > 1.655:
                cw = smoothstep(1.655, 1.740, v_co.z)
                ry_c = ry_c_front if v_co.y < 0.0 else ry_c_back
                dx = (v_co.x - dome_center.x) / rx_c
                dy = (v_co.y - dome_center.y) / ry_c
                dz = (v_co.z - dome_center.z) / rz_c
                ell = math.sqrt(dx * dx + dy * dy + dz * dz)
                if ell > 1.0:
                    inv = 1.0 / ell
                    v_clamped = Vector((
                        dome_center.x + (v_co.x - dome_center.x) * inv,
                        dome_center.y + (v_co.y - dome_center.y) * inv,
                        dome_center.z + (v_co.z - dome_center.z) * inv,
                    ))
                    v_co = v_co * (1.0 - cw) + v_clamped * cw
            ring.append(bm.verts.new(v_co))
        rings.append(ring)
        t_vals.append(t_along)

    def calc_taper(t_v: float, suppress_until: float) -> float:
        if suppress_until >= 0.999:
            return 1.0
        if suppress_until > 0.0:
            if t_v <= suppress_until:
                return 1.0
            ramp = smoothstep(suppress_until, min(0.96, suppress_until + 0.14), t_v)
            base_t = 1.0 * (1.0 - ramp) + taper_outline * ramp
        else:
            root_fade = (1.0 - smoothstep(0.0, root_outline_fade_t, t_v)) * 0.88
            base_t = taper_outline + (1.0 - taper_outline) * root_fade
        tip_fade = smoothstep(0.93, 1.0, t_v) * 0.30
        return min(1.0, base_t + (1.0 - base_t) * tip_fade)

    for i in range(m - 1):
        r0, r1 = rings[i], rings[i + 1]
        v0 = 1.0 - t_vals[i]
        v1 = 1.0 - t_vals[i + 1]

        crest_t0 = calc_taper(t_vals[i], suppress_outline_until_t)
        crest_t1 = calc_taper(t_vals[i + 1], suppress_outline_until_t)

        edge_sup = max(suppress_outline_until_t, suppress_side_edge_outline_until_t)
        edge_t0 = calc_taper(t_vals[i], edge_sup)
        edge_t1 = calc_taper(t_vals[i + 1], edge_sup)

        for k in range(n_prof):
            nk = (k + 1) % n_prof
            f = bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
            if k in (1, 2):
                u_k = u_min + prof[k][2] * u_span
                u_nk = u_min + prof[nk][2] * u_span
                ft0, ft1 = crest_t0, crest_t1
            elif k in (0, 3):
                u_k = u_min + prof[k][2] * u_span
                u_nk = u_min + prof[nk][2] * u_span
                ft0, ft1 = edge_t0, edge_t1
            else:
                # Undersides (k >= 4) NEVER extrude inverted-hull outlines!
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


def crop_back_point(
    az_deg: float,
    s: float,
    layer_r: float,
    z_bottom: float,
    az_drift_deg: float = 0.0,
    wave_az_deg: float = 0.0,
    wave_phase: float = 0.0,
    tip_kick_r: float = 0.0,
    whorl_xy: tuple[float, float] = (-0.005, 0.012),
) -> Vector:
    """Evaluate a smooth, skull-safe crown-to-nape/side point directly from MAN_HAIR_ENVELOPE!

    Guaranteed strictly outside the MannequinBody occiput and painted scalp hairline across all z,
    with tight radial tier spacing and optional feathered ear-back tip flicks.
    """
    crown_z = 1.7830 + layer_r * 0.25

    az_cur = math.radians(
        az_deg
        + az_drift_deg * smoothstep(0.14, 0.94, s)
        + wave_az_deg * math.sin(smoothstep(0.20, 1.0, s) * math.pi * 1.4 + wave_phase)
    )

    # Smooth non-linear z progression from crown apex down to z_bottom
    # (gentle cosine curve near top so points space nicely over the rounded crown!)
    u_z = 0.52 * (1.0 - math.cos(s * math.pi * 0.5)) + 0.48 * s
    z = crown_z * (1.0 - u_z) + z_bottom * u_z

    rx_env, ry_env = eval_man_hair_envelope(z)

    # Optional crisp feathered outward flick ONLY at tips of designated ear-back flick locks
    kick = tip_kick_r * (smoothstep(0.68, 1.0, s) ** 1.40)

    r_x = rx_env + layer_r + kick
    r_y = ry_env + layer_r + kick * 0.65

    x_dome = math.sin(az_cur) * r_x
    y_dome = -math.cos(az_cur) * r_y

    # Smooth convergence into the natural crown whorl at s=0
    root_blend = smoothstep(0.0, 0.22, s)
    x = whorl_xy[0] * (1.0 - root_blend) + x_dome * root_blend
    y = whorl_xy[1] * (1.0 - root_blend) + y_dome * root_blend
    z_out = crown_z * (1.0 - root_blend) + z * root_blend

    return Vector((x, y, z_out))


def build_back_crop_lock(
    name: str,
    az_deg: float,
    layer_r: float,
    z_bottom: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.028,
    thickness: float = 0.0046,
    az_drift_deg: float = 0.0,
    wave_az_deg: float = 2.0,
    wave_phase: float = 0.0,
    tip_kick_r: float = 0.0,
    is_outer: bool = False,
    crown_clamp_offset: float | None = 0.0,
    samples_per_seg: int = 2,
    whorl_xy: tuple[float, float] = (-0.005, 0.012),
) -> bpy.types.Object:
    """Create one continuous crown-to-tip back/side short-crop lock."""
    s_stops = [0.00, 0.08, 0.20, 0.36, 0.54, 0.72, 0.88, 1.00]
    w_profile = [0.36, 0.82, 1.04, 1.06, 1.02, 0.88, 0.52, 0.05]
    tilt_dir = 2.0 if az_deg < 180.0 else (-2.0 if az_deg > 180.0 else 0.0)
    tilts = [0.0, tilt_dir * 0.4, tilt_dir * 0.8, tilt_dir, tilt_dir, tilt_dir * 0.8, tilt_dir * 0.5, 0.0]

    ctrl = []
    for s, w, tilt in zip(s_stops, w_profile, tilts):
        p = crop_back_point(
            az_deg=az_deg,
            s=s,
            layer_r=layer_r,
            z_bottom=z_bottom,
            az_drift_deg=az_drift_deg,
            wave_az_deg=wave_az_deg,
            wave_phase=wave_phase,
            tip_kick_r=tip_kick_r,
            whorl_xy=whorl_xy,
        )
        ctrl.append(((p.x, p.y, p.z), w, tilt))

    if is_outer:
        suppress_t = 0.0
        side_edge_sup = 0.74
        eff_taper = 0.0
        root_fade = 0.24
    else:
        suppress_t = 0.80
        side_edge_sup = 0.84
        eff_taper = 0.06
        root_fade = 0.26

    return add_continuous_lock(
        name=name,
        ctrl_points=ctrl,
        hair_col=hair_col,
        hair_mat=hair_mat,
        uv_band=uv_band,
        samples_per_seg=samples_per_seg,
        base_half_width=half_width,
        thickness=thickness,
        taper_outline=eff_taper,
        root_outline_fade_t=root_fade,
        suppress_outline_until_t=suppress_t,
        suppress_side_edge_outline_until_t=side_edge_sup,
        flat_profile=(not is_outer),
        crown_clamp_offset=crown_clamp_offset,
    )


def build_m02() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_m02_ink_atlas(ATLAS_PATH, size=2048)

    import sys
    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_CORE  = (0.010, 0.170)
    BAND_INNER = (0.185, 0.435)
    BAND_CROWN = (0.445, 0.715)
    BAND_FRONT = (0.725, 0.995)

    # ------------------------------------------------------------------
    # 0. COMPACT HIDDEN INNER SCALP CORE (OutlineTaper=1.0)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # TIER 1 (L0..L2) — FLUSH UNDER-CASCADE SEAM-SEAL & CLEAN NAPE TAPER (9 locks)
    # Completely covers MannequinBody's painted dark occiput hairline down to z=1.518..1.555
    # (still ~60 mm above burgundy-sand collar at z=1.46!). Outlines suppressed above s=0.80!
    # ------------------------------------------------------------------
    inner_specs = [
        # (name, az_deg, layer_r, z_bottom, hw, drift, waz, phase, kick)
        ("M02_L0_NapeC",    180.0, -0.0014, 1.518, 0.056,  0.0,  1.6, 0.2, 0.000),
        ("M02_L1_NapeL1",   154.0, -0.0012, 1.522, 0.054, -1.5, -1.6, 0.6, 0.000),
        ("M02_L1_NapeR1",   206.0, -0.0012, 1.522, 0.054,  1.5,  1.6, 1.0, 0.000),
        ("M02_L1_NapeL2",   128.0, -0.0010, 1.536, 0.052,  2.5, -1.8, 1.3, 0.000),
        ("M02_L1_NapeR2",   232.0, -0.0010, 1.536, 0.052, -2.5,  1.8, 1.7, 0.000),
        ("M02_L2_SideInL1", 108.0, -0.0008, 1.552, 0.046,  4.0, -1.6, 0.5, 0.000),
        ("M02_L2_SideInR1", 252.0, -0.0008, 1.552, 0.046, -4.0,  1.6, 0.9, 0.000),
        ("M02_L2_SideInL2",  90.0, -0.0008, 1.574, 0.042,  4.0, -1.4, 1.1, 0.000),
        ("M02_L2_SideInR2", 270.0, -0.0008, 1.574, 0.042, -4.0,  1.4, 1.5, 0.000),
    ]
    for name, az, lr, zb, hw, drift, waz, ph, kick in inner_specs:
        build_back_crop_lock(
            name=name, az_deg=az, layer_r=lr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0042,
            az_drift_deg=drift, wave_az_deg=waz, wave_phase=ph,
            tip_kick_r=kick, is_outer=False, crown_clamp_offset=-0.0018, samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # TIER 2 (L3..L5) — FLUSH MID-LAYER FILL (8 locks, tightly spaced ~1.4 mm above L0..L2)
    # ------------------------------------------------------------------
    mid_specs = [
        ("M02_L3_MidL1",    167.0,  0.0002, 1.528, 0.042, -1.0,  1.8, 0.4, 0.000),
        ("M02_L3_MidR1",    193.0,  0.0002, 1.528, 0.042,  1.0, -1.8, 0.8, 0.000),
        ("M02_L4_MidL2",    141.0,  0.0004, 1.540, 0.040,  1.8, -1.8, 1.1, 0.000),
        ("M02_L4_MidR2",    219.0,  0.0004, 1.540, 0.040, -1.8,  1.8, 1.5, 0.000),
        ("M02_L4_MidL3",    116.0,  0.0006, 1.556, 0.038,  3.5, -1.6, 0.7, 0.001),
        ("M02_L4_MidR3",    244.0,  0.0006, 1.556, 0.038, -3.5,  1.6, 1.1, 0.001),
        ("M02_L5_EarBackL",  98.0,  0.0006, 1.576, 0.035,  4.0, -1.4, 0.3, 0.002),
        ("M02_L5_EarBackR", 262.0,  0.0006, 1.576, 0.035, -4.0,  1.4, 0.7, 0.002),
    ]
    for name, az, lr, zb, hw, drift, waz, ph, kick in mid_specs:
        build_back_crop_lock(
            name=name, az_deg=az, layer_r=lr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0044,
            az_drift_deg=drift, wave_az_deg=waz, wave_phase=ph,
            tip_kick_r=kick, is_outer=False, crown_clamp_offset=-0.0008, samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # TIER 3 (L6) — HARMONIZED OUTER CROWN & LAYERED BACK/SIDE STRANDS (13 sculpted locks)
    # Harmonized onto ONE smooth crown dome (crown_clamp_offset=0.0), flush along the rounded
    # occiput down to feathered nape points (z=1.532..1.572), plus signature soft ear-back flicks!
    # ------------------------------------------------------------------
    outer_specs = [
        ("M02_L6_BackC",      180.0, 0.0018, 1.532, 0.032,  0.5,  2.2, 0.4, 0.001),
        ("M02_L6_BackL1",     162.0, 0.0018, 1.538, 0.030, -1.2, -2.2, 0.9, 0.001),
        ("M02_L6_BackR1",     198.0, 0.0018, 1.536, 0.030,  1.2,  2.2, 1.3, 0.001),
        ("M02_L6_BackL2",     144.0, 0.0018, 1.550, 0.029,  1.8, -2.5, 1.6, 0.002),
        ("M02_L6_BackR2",     216.0, 0.0018, 1.548, 0.029, -1.8,  2.5, 2.0, 0.002),
        ("M02_L6_BackL3",     126.0, 0.0018, 1.568, 0.028,  3.0, -2.2, 0.7, 0.003),
        ("M02_L6_BackR3",     234.0, 0.0018, 1.566, 0.028, -3.0,  2.2, 1.1, 0.003),
        # Signature feathered tousled side-back flicks right behind/above ears (matches Cerulean!)
        ("M02_L6_FlickL1",    108.0, 0.0020, 1.596, 0.025,  4.5, -1.8, 0.5, 0.011),
        ("M02_L6_FlickR1",    252.0, 0.0020, 1.598, 0.025, -4.5,  1.8, 0.9, 0.010),
        ("M02_L6_FlickL2",     94.0, 0.0020, 1.616, 0.023,  5.5, -1.6, 1.2, 0.013),
        ("M02_L6_FlickR2",    266.0, 0.0020, 1.618, 0.023, -5.5,  1.6, 1.6, 0.011),
        # Soft upper-back feathered layer (hugs occiput smoothly, zero sharp bump!)
        ("M02_L6_UpperBackL", 156.0, 0.0022, 1.588, 0.025, -1.8, -1.8, 0.3, 0.002),
        ("M02_L6_UpperBackR", 204.0, 0.0022, 1.584, 0.025,  1.8,  1.8, 0.8, 0.002),
    ]
    for name, az, lr, zb, hw, drift, waz, ph, kick in outer_specs:
        build_back_crop_lock(
            name=name, az_deg=az, layer_r=lr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_CROWN,
            half_width=hw, thickness=0.0046,
            az_drift_deg=drift, wave_az_deg=waz, wave_phase=ph,
            tip_kick_r=kick, is_outer=True, crown_clamp_offset=0.000, samples_per_seg=3,
        )

    # ------------------------------------------------------------------
    # TIER 4 (L7) — FLUSH CHEEK-HUGGING SIDEBURNS, TEMPLE BRIDGES & EAR FLICKS (6 locks)
    # ------------------------------------------------------------------
    # 4A. Cheek-hugging tapered sideburns (100% flush against Man cheek curve!)
    sideburn_l = [
        ((-0.004, -0.012, 1.782), 0.38,  0.0),
        (( 0.044, -0.020, 1.766), 0.88,  3.0),
        (( 0.086, -0.032, 1.730), 1.04,  5.0),
        (( 0.111, -0.044, 1.682), 1.00,  5.0),
        (( 0.112, -0.056, 1.634), 0.80,  2.0),
        (( 0.098, -0.068, 1.596), 0.42, -4.0),
        (( 0.084, -0.073, 1.572), 0.05, -8.0),
    ]
    sideburn_r = [
        ((-0.006, -0.012, 1.782), 0.38,  0.0),
        ((-0.046, -0.020, 1.766), 0.90, -3.0),
        ((-0.086, -0.032, 1.730), 1.06, -5.0),
        ((-0.111, -0.046, 1.682), 1.02, -5.0),
        ((-0.112, -0.058, 1.632), 0.84, -2.0),
        ((-0.097, -0.070, 1.594), 0.46,  4.0),
        ((-0.083, -0.075, 1.568), 0.05,  8.0),
    ]
    add_continuous_lock(
        "M02_L7_Sideburn_L", sideburn_l, hair_col, hair_mat,
        uv_band=BAND_FRONT, samples_per_seg=3, base_half_width=0.023, thickness=0.0048,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.48,
        crown_clamp_offset=0.0005,
    )
    add_continuous_lock(
        "M02_L7_Sideburn_R", sideburn_r, hair_col, hair_mat,
        uv_band=BAND_FRONT, samples_per_seg=3, base_half_width=0.024, thickness=0.0048,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.48,
        crown_clamp_offset=0.0005,
    )

    # 4B. Flush Temple Bridge locks (seals outer brow/temple cleanly!)
    temple_bridge_l = [
        ((-0.002, -0.016, 1.782), 0.38,  0.0),
        (( 0.044, -0.036, 1.764), 0.90,  3.0),
        (( 0.082, -0.062, 1.726), 1.04,  5.0),
        (( 0.104, -0.074, 1.678), 0.94,  4.0),
        (( 0.103, -0.078, 1.636), 0.56,  1.0),
        (( 0.094, -0.078, 1.608), 0.05, -4.0),
    ]
    temple_bridge_r = [
        ((-0.008, -0.016, 1.782), 0.38,  0.0),
        ((-0.046, -0.036, 1.764), 0.90, -3.0),
        ((-0.082, -0.062, 1.726), 1.04, -5.0),
        ((-0.104, -0.074, 1.678), 0.94, -4.0),
        ((-0.103, -0.078, 1.634), 0.58, -1.0),
        ((-0.094, -0.078, 1.604), 0.05,  4.0),
    ]
    add_continuous_lock(
        "M02_L7_TempleBridge_L", temple_bridge_l, hair_col, hair_mat,
        uv_band=BAND_FRONT, samples_per_seg=3, base_half_width=0.023, thickness=0.0048,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.45,
        crown_clamp_offset=0.0006,
    )
    add_continuous_lock(
        "M02_L7_TempleBridge_R", temple_bridge_r, hair_col, hair_mat,
        uv_band=BAND_FRONT, samples_per_seg=3, base_half_width=0.023, thickness=0.0048,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.45,
        crown_clamp_offset=0.0006,
    )

    # 4C. Short feathered ear-top tousled flicks (sit cleanly above/behind ears!)
    ear_flick_l = [
        ((-0.004, -0.002, 1.782), 0.38,  0.0),
        (( 0.048, -0.004, 1.766), 0.88,  4.0),
        (( 0.092, -0.004, 1.728), 1.02,  5.0),
        (( 0.118,  0.002, 1.678), 0.92,  4.0),
        (( 0.124,  0.012, 1.638), 0.58,  5.0),
        (( 0.130,  0.026, 1.616), 0.05,  9.0),
    ]
    ear_flick_r = [
        ((-0.006, -0.002, 1.782), 0.38,  0.0),
        ((-0.048, -0.004, 1.766), 0.88, -4.0),
        ((-0.092, -0.004, 1.728), 1.02, -5.0),
        ((-0.118,  0.002, 1.678), 0.92, -4.0),
        ((-0.123,  0.012, 1.638), 0.58, -5.0),
        ((-0.128,  0.026, 1.616), 0.05, -9.0),
    ]
    add_continuous_lock(
        "M02_L7_EarFlick_L", ear_flick_l, hair_col, hair_mat,
        uv_band=BAND_FRONT, samples_per_seg=3, base_half_width=0.022, thickness=0.0046,
        taper_outline=0.0, root_outline_fade_t=0.18, suppress_side_edge_outline_until_t=0.56,
        crown_clamp_offset=0.0008,
    )
    add_continuous_lock(
        "M02_L7_EarFlick_R", ear_flick_r, hair_col, hair_mat,
        uv_band=BAND_FRONT, samples_per_seg=3, base_half_width=0.022, thickness=0.0046,
        taper_outline=0.0, root_outline_fade_t=0.18, suppress_side_edge_outline_until_t=0.56,
        crown_clamp_offset=0.0008,
    )

    # ------------------------------------------------------------------
    # TIER 5 (L8) — TUCKED FOREHEAD UNDER-SEAL & COHESIVE SWEEPING FEATHERED BANGS
    # Upper forehead (z >= 1.685) is 100% sealed so MannequinBody's dark hairline never peeks
    # through, while delicate V-shaped forehead gaps open cleanly over skin at z = 1.63..1.68!
    # ------------------------------------------------------------------
    under_seal_l = [
        ((-0.004, -0.026, 1.778), 0.46,  0.0),
        (( 0.018, -0.072, 1.752), 0.94,  2.0),
        (( 0.036, -0.104, 1.720), 0.94,  2.0),
        (( 0.044, -0.111, 1.696), 0.12,  0.0),
    ]
    under_seal_r = [
        ((-0.006, -0.026, 1.778), 0.46,  0.0),
        ((-0.026, -0.072, 1.752), 0.94, -2.0),
        ((-0.044, -0.102, 1.720), 0.94, -2.0),
        ((-0.050, -0.110, 1.696), 0.12,  0.0),
    ]
    add_continuous_lock(
        "M02_L8_UnderSeal_L", under_seal_l, hair_col, hair_mat,
        uv_band=BAND_CORE, samples_per_seg=2, base_half_width=0.036, thickness=0.0034,
        taper_outline=1.0, suppress_outline_until_t=1.0, flat_profile=True,
        crown_clamp_offset=-0.0022,
    )
    add_continuous_lock(
        "M02_L8_UnderSeal_R", under_seal_r, hair_col, hair_mat,
        uv_band=BAND_CORE, samples_per_seg=2, base_half_width=0.036, thickness=0.0034,
        taper_outline=1.0, suppress_outline_until_t=1.0, flat_profile=True,
        crown_clamp_offset=-0.0022,
    )

    # 5B. 7 Cohesive Sweeping Varied-Width Feathered Bangs (flowing softly -X -> +X!)
    bang_1 = [
        ((-0.008, -0.018, 1.782), 0.36,  0.0),
        ((-0.044, -0.054, 1.760), 0.88, -3.0),
        ((-0.072, -0.086, 1.724), 1.02, -4.0),
        ((-0.086, -0.102, 1.680), 0.90, -2.0),
        ((-0.082, -0.108, 1.646), 0.52,  3.0),
        ((-0.063, -0.114, 1.610), 0.05,  6.0),
    ]
    bang_2 = [
        ((-0.008, -0.020, 1.782), 0.40,  0.0),
        ((-0.030, -0.068, 1.758), 0.94, -2.0),
        ((-0.050, -0.106, 1.720), 1.08, -2.0),
        ((-0.052, -0.123, 1.678), 0.96,  2.0),
        ((-0.038, -0.126, 1.648), 0.58,  6.0),
        ((-0.007, -0.127, 1.606), 0.05, 10.0),
    ]
    bang_3 = [
        ((-0.006, -0.022, 1.783), 0.38,  0.0),
        ((-0.014, -0.074, 1.758), 0.92,  0.0),
        ((-0.016, -0.114, 1.720), 1.04,  2.0),
        ((-0.010, -0.126, 1.678), 0.90,  5.0),
        (( 0.004, -0.129, 1.632), 0.52,  8.0),
        (( 0.027, -0.123, 1.595), 0.05, 11.0),
    ]
    # Center-gap upper hairline bridge wisp (seals dark scalp at z=1.685..1.72, tapers cleanly at z=1.662!)
    bang_3b = [
        ((-0.004, -0.022, 1.782), 0.34,  0.0),
        (( 0.002, -0.074, 1.758), 0.84,  1.0),
        (( 0.006, -0.112, 1.720), 0.92,  2.0),
        (( 0.010, -0.124, 1.686), 0.68,  4.0),
        (( 0.016, -0.125, 1.664), 0.05,  6.0),
    ]
    bang_4 = [
        ((-0.002, -0.022, 1.783), 0.34,  0.0),
        (( 0.012, -0.072, 1.758), 0.88,  2.0),
        (( 0.024, -0.110, 1.720), 0.98,  4.0),
        (( 0.032, -0.122, 1.680), 0.82,  6.0),
        (( 0.042, -0.120, 1.654), 0.44,  8.0),
        (( 0.065, -0.115, 1.612), 0.05, 10.0),
    ]
    bang_5 = [
        (( 0.000, -0.020, 1.782), 0.34,  0.0),
        (( 0.030, -0.066, 1.758), 0.84,  3.0),
        (( 0.052, -0.100, 1.720), 0.94,  5.0),
        (( 0.064, -0.112, 1.682), 0.78,  6.0),
        (( 0.072, -0.108, 1.658), 0.42,  7.0),
        (( 0.078, -0.102, 1.644), 0.05,  8.0),
    ]
    bang_6 = [
        (( 0.000, -0.018, 1.782), 0.36,  0.0),
        (( 0.040, -0.054, 1.760), 0.88,  4.0),
        (( 0.070, -0.086, 1.724), 1.00,  5.0),
        (( 0.086, -0.098, 1.682), 0.86,  5.0),
        (( 0.092, -0.094, 1.652), 0.46,  4.0),
        (( 0.094, -0.090, 1.634), 0.05,  2.0),
    ]

    bang_configs = [
        ("M02_L8_Bang1_FarR",     bang_1,  0.022, 0.0048),
        ("M02_L8_Bang2_MidR",     bang_2,  0.026, 0.0052),
        ("M02_L8_Bang3_CenterR",  bang_3,  0.026, 0.0052),
        ("M02_L8_Bang3b_WispC",   bang_3b, 0.015, 0.0042),
        ("M02_L8_Bang4_CenterL",  bang_4,  0.020, 0.0050),
        ("M02_L8_Bang5_MidL",     bang_5,  0.018, 0.0048),
        ("M02_L8_Bang6_OuterL",   bang_6,  0.021, 0.0048),
    ]
    for b_name, b_pts, b_hw, b_th in bang_configs:
        add_continuous_lock(
            b_name, b_pts, hair_col, hair_mat,
            uv_band=BAND_FRONT, samples_per_seg=3, base_half_width=b_hw, thickness=b_th,
            taper_outline=0.0, root_outline_fade_t=0.14, suppress_side_edge_outline_until_t=0.40,
            crown_clamp_offset=0.0010,
        )

    # ------------------------------------------------------------------
    # TIER 6 (L9) — SIGNATURE UPPER-CROWN TOUSLED SWOOSH ACCENTS (3 locks)
    # ------------------------------------------------------------------
    top_swoosh_main = [
        ((-0.008, -0.018, 1.784), 0.30,  0.0),
        ((-0.002, -0.064, 1.766), 0.82,  4.0),
        (( 0.018, -0.106, 1.734), 0.96,  8.0),
        (( 0.044, -0.120, 1.694), 0.74, 10.0),
        (( 0.064, -0.112, 1.670), 0.34, 12.0),
        (( 0.074, -0.104, 1.656), 0.05, 14.0),
    ]
    top_swoosh_r = [
        ((-0.010, -0.018, 1.784), 0.28,  0.0),
        ((-0.032, -0.058, 1.764), 0.76, -3.0),
        ((-0.056, -0.098, 1.728), 0.86, -4.0),
        ((-0.062, -0.116, 1.690), 0.54,  2.0),
        ((-0.050, -0.120, 1.664), 0.05,  6.0),
    ]
    top_swoosh_l = [
        ((-0.002, -0.012, 1.784), 0.28,  0.0),
        (( 0.036, -0.036, 1.768), 0.78,  4.0),
        (( 0.072, -0.066, 1.734), 0.86,  6.0),
        (( 0.096, -0.082, 1.690), 0.56,  4.0),
        (( 0.100, -0.084, 1.660), 0.05,  2.0),
    ]
    add_continuous_lock(
        "M02_L9_TopSwoosh_Main", top_swoosh_main, hair_col, hair_mat,
        uv_band=BAND_FRONT, samples_per_seg=3, base_half_width=0.018, thickness=0.0044,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.38,
        crown_clamp_offset=0.0018,
    )
    add_continuous_lock(
        "M02_L9_TopSwoosh_R", top_swoosh_r, hair_col, hair_mat,
        uv_band=BAND_FRONT, samples_per_seg=3, base_half_width=0.016, thickness=0.0042,
        taper_outline=0.0, root_outline_fade_t=0.18, suppress_side_edge_outline_until_t=0.42,
        crown_clamp_offset=0.0016,
    )
    add_continuous_lock(
        "M02_L9_TopSwoosh_L", top_swoosh_l, hair_col, hair_mat,
        uv_band=BAND_FRONT, samples_per_seg=3, base_half_width=0.016, thickness=0.0042,
        taper_outline=0.0, root_outline_fade_t=0.18, suppress_side_edge_outline_until_t=0.44,
        crown_clamp_offset=0.0016,
    )

    bpy.ops.wm.save_mainfile()
    print(f"M02_V3_BUILT objects={len(hair_col.objects)} atlas={atlas_path}")


if __name__ == "__main__":
    build_m02()
