"""Author Phase 1 male hairstyle M03 (Centre wings — v3 F01 v9.2 continuous anime sculpt standard).

Target reference: `Offbeat District Short Hair.png`
- Modern Korean/anime centre-parted comma/curtain bangs with a soft rounded M-arch forehead
  parting (zero dark scalp triangle, zero flat hairline bar, zero stiff /\\ tent), graceful
  asymmetric downward-curving comma/curtain wings framing the brows & cheekbones, playful
  outward left-side behind-ear wing flick, and neat feathered short nape clearing the
  `burgundy-sand` collar (`z >= 1.515` vs collar `z = 1.46`) during `Medium walk`.
- Single unified smooth rounded crown dome (`z_apex ~ 1.7845`, zero twin root bumps) + exact
  analytic Man skull clearance envelope (`man_skull_radius_at(z, az)`) from crown (`z=1.776`)
  through full lower occiput (`z=1.62: back=+0.118, side=0.114`) down to nape (`z=1.54: back=+0.043`)
  so ZERO scalp poke-through ever appears on the lower back or behind the ears.
- Zero Honey-blonde back-crown vertical outline striping: all 11 outer back/side strands sit on
  ONE harmonized outer radial tier with `OutlineTaper = 1.0` (`v_blender = 0.0`) on:
    1) `M03_InnerScalpCore`,
    2) all ribbon undersides (`k >= 4`),
    3) sandwiched inner layers (`L0..L5` above `s = 0.80`),
    4) tucked lateral overlap bevel edges (`k = 0, 3`) of overlapping crown/back/temple strands.
  Non-overlapping outer crests (`k = 1, 2`), feathered lower tips, comma/curtain bangs, and
  winged cheek drapes carry full bold `taper_outline = 0.0` anime ink outlines.

Run via:
  npm run blender:exec -- blender/anime-people/hair/M03.blend --script blender/anime-people/hair/build_m03.py
"""

from __future__ import annotations

import math
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "M03_hair_atlas.png"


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


def generate_m03_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas tailored for M03 Centre wings.

    Bands (left to right in U):
      [0.00, 0.16): Inner scalp core (clean luminous root depth + subtle part shadow)
      [0.16, 0.37): Inner under-cascade seam-seal strands (Layers 0..2)
      [0.37, 0.58): Mid back & behind-ear fill strands (Layers 3..5)
      [0.58, 0.80): Outer sculpted back/side/nape strands (Layers 6..7)
      [0.80, 1.00]: Centre-parted comma/curtain bangs & winged cheek drapes (Layers 8..9)
    """
    pixels = [0.0] * (size * size * 4)

    b0_end = int(size * 0.16)
    b1_end = int(size * 0.37)
    b2_end = int(size * 0.58)
    b3_end = int(size * 0.80)

    def eval_strand(
        u_local: float,
        v_top: float,
        base_tone: float,
        halo_amp: float,
        edge_ink_strength: float,
        border_width: float,
        inner_line_strength: float,
        curve_dir: float,
        is_bang: bool = False,
    ) -> float:
        root_ao = (1.0 - smoothstep(0.0, 0.10, v_top)) * (0.088 if is_bang else 0.098)
        tip_grad = smoothstep(0.80, 1.0, v_top) * (0.048 if is_bang else 0.055)
        tone = base_tone - root_ao - tip_grad

        # Silky longitudinal sub-strand ribbing (consistent top-to-bottom anime cel grain)
        rib_freq = 5.0 if is_bang else 6.0
        sub_rib = (0.024 if is_bang else 0.028) * math.cos(
            (u_local - 0.5) * math.pi * rib_freq + curve_dir * 0.38 * math.sin(v_top * math.pi * 1.25)
        )
        tone += sub_rib

        # Crisp Genshin-style upper angel-ring specular highlight + soft lower sheen
        halo_u_mask = 1.0 - smoothstep(0.24, 0.46, abs(u_local - 0.50))
        if is_bang:
            v_wave = 0.34 + 0.015 * math.sin((u_local - 0.5) * math.pi * 2.8)
            halo_main = math.exp(-(((v_top - v_wave) / 0.046) ** 2))
            halo_core = smoothstep(0.42, 0.82, halo_main) * 0.14 + halo_main * 0.12
            halo_low = math.exp(-(((v_top - 0.68) / 0.075) ** 2)) * 0.075
            tone += (halo_core + halo_low) * halo_u_mask
        else:
            v_wave = 0.27 + 0.014 * math.sin((u_local - 0.5) * math.pi * 2.4)
            halo_crown = math.exp(-(((v_top - v_wave) / 0.048) ** 2))
            halo_mid = math.exp(-(((v_top - 0.62) / 0.075) ** 2)) * 0.58
            tone += halo_amp * (halo_crown + halo_mid) * halo_u_mask

        # Subtle edge bevel shading framing the crisp ink border
        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.025, 0.16, edge_dist)) * 0.060

        # Continuous stylized ink border (fades out near crown convergence so root looks clean)
        root_ink_fade = smoothstep(0.11 if is_bang else 0.10, 0.23 if is_bang else 0.21, v_top)
        bw = border_width * (1.0 - 0.14 * smoothstep(0.86, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.46, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

        # Two delicate continuous interior flow lines
        ink = edge_ink
        for u0, amp, freq, phase, lw0, str_mult in (
            (0.36, 0.028, 1.25, 0.20, 0.0076, 1.00),
            (0.66, 0.024, 1.35, 1.35, 0.0066, 0.76),
        ):
            v_start = 0.16 if is_bang else 0.11
            if v_start <= v_top <= 0.94:
                t_seg = (v_top - v_start) / (0.94 - v_start)
                u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                d_line = abs(u_local - u_curve)
                lw = lw0 * (1.0 - 0.24 * smoothstep(0.75, 1.0, t_seg))
                taper = smoothstep(0.0, 0.14, t_seg) * (1.0 - smoothstep(0.86, 1.0, t_seg))
                gleam = math.exp(-(((v_top - (0.34 if is_bang else 0.27)) / 0.055) ** 2))
                halo_break = 1.0 - 0.70 * gleam
                ink = max(
                    ink,
                    (1.0 - smoothstep(lw * 0.38, lw * 1.15, d_line))
                    * inner_line_strength
                    * str_mult
                    * taper
                    * halo_break,
                )

        # Clean anime tip ink accent
        if v_top > 0.952:
            ink = max(ink, smoothstep(0.952, 0.994, v_top) * 0.84)

        return tone * (1.0 - ink) + 0.048 * ink

    for py in range(size):
        v_bl = (py + 0.5) / size
        v_top = 1.0 - v_bl
        row_off = py * size * 4

        for px in range(size):
            if px < b0_end:
                u0 = (px + 0.5) / max(1, b0_end)
                part_crease = 0.11 * math.exp(-(((u0 - 0.50) / 0.09) ** 2)) * (1.0 - smoothstep(0.18, 0.52, v_top))
                final_tone = 0.62 - 0.05 * v_top - part_crease
            elif px < b1_end:
                u_l = (px - b0_end + 0.5) / max(1, b1_end - b0_end)
                final_tone = eval_strand(
                    u_l, v_top,
                    base_tone=0.68,
                    halo_amp=0.16,
                    edge_ink_strength=0.66,
                    border_width=0.020,
                    inner_line_strength=0.35,
                    curve_dir=1.0,
                )
            elif px < b2_end:
                u_l = (px - b1_end + 0.5) / max(1, b2_end - b1_end)
                final_tone = eval_strand(
                    u_l, v_top,
                    base_tone=0.71,
                    halo_amp=0.19,
                    edge_ink_strength=0.76,
                    border_width=0.021,
                    inner_line_strength=0.44,
                    curve_dir=-1.0,
                )
            elif px < b3_end:
                u_l = (px - b2_end + 0.5) / max(1, b3_end - b2_end)
                final_tone = eval_strand(
                    u_l, v_top,
                    base_tone=0.72,
                    halo_amp=0.22,
                    edge_ink_strength=0.86,
                    border_width=0.023,
                    inner_line_strength=0.50,
                    curve_dir=1.0,
                )
            else:
                u_l = (px - b3_end + 0.5) / max(1, size - b3_end)
                final_tone = eval_strand(
                    u_l, v_top,
                    base_tone=0.73,
                    halo_amp=0.22,
                    edge_ink_strength=0.88,
                    border_width=0.024,
                    inner_line_strength=0.44,
                    curve_dir=1.0,
                    is_bang=True,
                )

            r, g, b, a = tone_to_srgb_hair(final_tone)
            idx = row_off + px * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

    old_img = bpy.data.images.get("M03_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("M03_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


# Canonical Man head crown ellipsoid (Blender Z-up; MannequinBody top = 1.7760, eye = 1.64)
MAN_CROWN_CENTER = Vector((0.0, 0.000, 1.6565))
MAN_CROWN_RX = 0.1260
MAN_CROWN_RY_FRONT = 0.1285
MAN_CROWN_RY_BACK = 0.1268
MAN_CROWN_RZ = 0.1280  # apex_z = 1.6565 + 0.1280 = 1.7845 (flush smooth rounded dome!)


def man_skull_radius_at(z: float, az_rad: float) -> float:
    """Exact piecewise-linear horizontal radius of canonical MannequinBody back/side skull at (z, az).

    Measured Man slices:
      z=1.76: side=0.058, back=0.061
      z=1.74: side=0.090, back=0.094
      z=1.72: side=0.099, back=0.104
      z=1.70: side=0.110, back=0.115
      z=1.68: side=0.113, back=0.119
      z=1.65: side=0.115, back=0.121
      z=1.62: side=0.114, back=0.118
      z=1.60: side=0.110, back=0.109
      z=1.58: side=0.107, back=0.098
      z=1.56: side=0.095, back=0.065
      z=1.54: side=0.084, back=0.043
      z=1.50: side=0.039, back=0.043
    """
    slices = [
        (1.776, 0.000, 0.000),
        (1.760, 0.058, 0.061),
        (1.740, 0.090, 0.094),
        (1.720, 0.099, 0.104),
        (1.700, 0.110, 0.115),
        (1.680, 0.113, 0.119),
        (1.650, 0.115, 0.121),
        (1.620, 0.114, 0.118),
        (1.600, 0.110, 0.109),
        (1.580, 0.107, 0.098),
        (1.560, 0.095, 0.065),
        (1.540, 0.084, 0.043),
        (1.500, 0.040, 0.043),
    ]
    if z >= slices[0][0]:
        rx, ry = slices[0][1], slices[0][2]
    elif z <= slices[-1][0]:
        rx, ry = slices[-1][1], slices[-1][2]
    else:
        rx, ry = slices[-1][1], slices[-1][2]
        for idx in range(len(slices) - 1):
            z0, sx0, sy0 = slices[idx]
            z1, sx1, sy1 = slices[idx + 1]
            if z0 >= z >= z1:
                a = (z0 - z) / max(1e-6, z0 - z1)
                rx = sx0 * (1.0 - a) + sx1 * a
                ry = sy0 * (1.0 - a) + sy1 * a
                break
    s = math.sin(az_rad)
    c = math.cos(az_rad)
    return math.sqrt((rx * s) ** 2 + (ry * c) ** 2)


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact skull-hugging inner core (`OutlineTaper = 1.0`, stopping high above forehead opening)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 28
    segs_v = 10
    cx, cy = 0.0, 0.000
    crown_z = 1.7772  # ~1.2 mm above Man scalp apex 1.7760, cleanly tucked beneath outer crown strands!

    grid = []
    for iv in range(segs_v + 1):
        t = iv / segs_v
        row = []
        for iu in range(segs_u + 1):
            u_c = iu / segs_u
            ang_front = (u_c - 0.5) * 2.0 * math.pi
            az = ang_front % (2.0 * math.pi)
            abs_front = abs(ang_front)
            back_w = smoothstep(math.radians(38.0), math.radians(84.0), abs_front)

            max_phi = math.radians(40.0) * (1.0 - back_w) + math.radians(102.0) * back_w
            phi = t * max_phi
            z = crown_z - 0.120 * (1.0 - math.cos(phi)) - 0.022 * (t ** 2.2) * back_w
            r_base = 0.1155 * math.sin(phi) * (1.0 - 0.24 * (t ** 2.6) * back_w)
            # Keep inner core snugly OUTSIDE Man skull (+2.2 mm) in the back/sides so dark scalp never peeks!
            if back_w > 0.35 and z < 1.73:
                r_min_back = man_skull_radius_at(z, az) + 0.0022
                r_base = max(r_base, r_min_back * back_w + r_base * (1.0 - back_w))

            x = cx + math.sin(az) * r_base
            y = cy - math.cos(az) * r_base
            row.append(bm.verts.new(Vector((x, y, z))))
        grid.append(row)

    for iv in range(segs_v):
        for iu in range(segs_u):
            f = bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            u0 = 0.01 + (iu / segs_u) * 0.14
            u1 = 0.01 + ((iu + 1) / segs_u) * 0.14
            v0 = 1.0 - (iv / segs_v)
            v1 = 1.0 - ((iv + 1) / segs_v)
            for loop, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                loop[uv_layer].uv = uv
                # v_blender = 0.0 -> uv1.y = 1.0 -> 100% outline suppressed
                loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("M03_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("M03_InnerScalpCore", mesh)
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
    uv_band: tuple[float, float] = (0.585, 0.795),
    samples_per_seg: int = 3,
    base_half_width: float = 0.026,
    thickness: float = 0.0052,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.16,
    suppress_outline_until_t: float = 0.0,
    suppress_side_edge_outline_until_t: float = 0.0,
    head_center_xy: tuple[float, float] = (0.0, 0.000),
    crown_clamp_offset: float = 0.0,
    enable_crown_clamp: bool = True,
    tip_thin_mult: float = 0.85,
) -> bpy.types.Object:
    """Build a solid, twist-free continuous crown-to-tip anime hair strand.

    Honey-blonde anti-striping guarantee:
    - All undersides (`k >= 4`) get `uv1.y = 1.0` (`v_blender = 0.0`).
    - When `suppress_side_edge_outline_until_t > 0`, tucked lateral overlap bevel faces (`k = 0, 3`)
      suppress outlines above that `t`, while non-overlapping outer crest faces (`k = 1, 2`) and
      lower separated tips keep full bold anime ink outlines (`taper_outline = 0.0`).
    """
    pts_in = [Vector(p[0]) for p in ctrl_points]
    rads_in = [float(p[1]) for p in ctrl_points]
    tilts_in = [float(p[2]) for p in ctrl_points]

    sampled = eval_catmull_rom(pts_in, samples_per_seg)
    m = len(sampled)

    prof = [
        (-1.00, -0.14, 0.00),
        (-0.52,  0.74, 0.24),
        ( 0.00,  1.00, 0.50),
        ( 0.52,  0.74, 0.76),
        ( 1.00, -0.14, 1.00),
        ( 0.00, -0.44, 0.50),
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

    rx_c = MAN_CROWN_RX + crown_clamp_offset
    ry_c_front = MAN_CROWN_RY_FRONT + crown_clamp_offset
    ry_c_back = MAN_CROWN_RY_BACK + crown_clamp_offset
    rz_c = MAN_CROWN_RZ + crown_clamp_offset

    for i, (co, t_along) in enumerate(sampled):
        if i == 0:
            tang = sampled[1][0] - sampled[0][0]
        elif i == m - 1:
            tang = sampled[-1][0] - sampled[-2][0]
        else:
            tang = sampled[i + 1][0] - sampled[i - 1][0]
        tang = tang.normalized() if tang.length_squared > 1e-10 else Vector((0.0, 0.0, -1.0))

        head_center = Vector((head_center_xy[0], head_center_xy[1], 1.652))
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

        crown_w = smoothstep(1.63, 1.75, co.z)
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
        tip_t = smoothstep(0.76, 1.0, t_along)
        th_scale = (1.0 - tip_t) + tip_thin_mult * tip_t
        th = thickness * (0.28 + 0.72 * min(1.12, r_val)) * th_scale

        dome_wrap = smoothstep(1.64, 1.75, co.z)
        ring = []
        for px, py, _ua in prof:
            d_lat = px * w
            sag = (d_lat * d_lat) / (2.0 * 0.125) * dome_wrap
            v_co = co + x_ax * d_lat + out_ax * (py * th - sag)

            if enable_crown_clamp and v_co.z > 1.675:
                cw = smoothstep(1.675, 1.748, v_co.z)
                ry_c = ry_c_front if v_co.y < 0.0 else ry_c_back
                dx = (v_co.x - MAN_CROWN_CENTER.x) / rx_c
                dy = (v_co.y - MAN_CROWN_CENTER.y) / ry_c
                dz = (v_co.z - MAN_CROWN_CENTER.z) / rz_c
                ell = math.sqrt(dx * dx + dy * dy + dz * dz)
                if ell > 1.0:
                    inv = 1.0 / ell
                    v_clamped = Vector((
                        MAN_CROWN_CENTER.x + (v_co.x - MAN_CROWN_CENTER.x) * inv,
                        MAN_CROWN_CENTER.y + (v_co.y - MAN_CROWN_CENTER.y) * inv,
                        MAN_CROWN_CENTER.z + (v_co.z - MAN_CROWN_CENTER.z) * inv,
                    ))
                    v_co = v_co * (1.0 - cw) + v_clamped * cw

            ring.append(bm.verts.new(v_co))
        rings.append(ring)
        t_vals.append(t_along)

    def calc_taper(t_v: float, suppress_until: float) -> float:
        if suppress_until > 0.0:
            if t_v <= suppress_until:
                return 1.0
            ramp = smoothstep(suppress_until, min(0.96, suppress_until + 0.13), t_v)
            base_t = 1.0 * (1.0 - ramp) + taper_outline * ramp
        else:
            root_fade = (1.0 - smoothstep(0.0, root_outline_fade_t, t_v)) * 0.86
            base_t = taper_outline + (1.0 - taper_outline) * root_fade
        tip_fade = smoothstep(0.92, 1.0, t_v) * 0.32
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


def short_back_lock_point(
    az_deg: float,
    s: float,
    radial_offset: float,
    z_bottom: float,
    az_drift_deg: float = 0.0,
    wave_az_deg: float = 0.0,
    wave_rad: float = 0.0,
    wave_phase: float = 0.0,
    part_y_root: float = 0.012,
    nape_tuck: float = 0.048,
    tip_flare_r: float = 0.0,
) -> Vector:
    """Evaluate a sleek, skull-clearing crown-to-nape 3D spine point fitted to canonical Man head."""
    cx, cy = 0.0, 0.000
    crown_z = 1.7796 + radial_offset * 0.48

    fall_k = smoothstep(0.32, 1.0, s)
    az_cur_deg = (
        az_deg
        + az_drift_deg * smoothstep(0.18, 0.96, s)
        + wave_az_deg * math.sin(fall_k * math.pi * 1.4 + wave_phase) * smoothstep(0.35, 0.96, s)
    )
    az = math.radians(az_cur_deg)

    # Upper dome (s in [0, 0.50]): smooth rounded crown & occiput (phi 0 -> 84 deg, z ~ 1.779 -> 1.668)
    if s <= 0.50:
        u = s / 0.50
        phi = u * math.radians(84.0)
        z = crown_z - 0.123 * (1.0 - math.cos(phi))
        r_dome = (0.1195 + radial_offset) * math.sin(phi)
        # Keep comfortably clear of Man skull at every upper slice
        if u > 0.25:
            r_dome = max(r_dome, man_skull_radius_at(z, az) + 0.0042 + radial_offset)
        root_blend = smoothstep(0.0, 0.34, u)
        x_dome = cx + math.sin(az) * r_dome
        y_dome = cy - math.cos(az) * r_dome
        x = x_dome * root_blend
        y = part_y_root * (1.0 - root_blend) + y_dome * root_blend
        z = (crown_z - 0.0010) * (1.0 - root_blend) + z * root_blend
        return Vector((x, y, z))

    # Lower occiput -> feathered short nape (s in (0.50, 1.0])
    u_fall = (s - 0.50) / 0.50
    phi_j = math.radians(84.0)
    z_join = crown_z - 0.123 * (1.0 - math.cos(phi_j))
    r_join = max((0.1195 + radial_offset) * math.sin(phi_j), man_skull_radius_at(z_join, az) + 0.0042 + radial_offset)

    z = z_join * (1.0 - u_fall) + z_bottom * u_fall

    # Follow Man skull naturally: stays full down to z=1.62, then tapers smoothly into the nape (1.62 -> 1.53)!
    nape_curve = smoothstep(1.625, 1.525, z)
    soft_wave = wave_rad * math.sin(u_fall * math.pi * 1.25 + wave_phase * 0.4) * smoothstep(0.10, 0.95, u_fall)
    wing_flick = tip_flare_r * (smoothstep(0.56, 1.0, u_fall) ** 1.55)

    r_target = r_join - nape_tuck * (nape_curve ** 1.15) + soft_wave + wing_flick
    # HARD ANALYTIC SKULL CLEARANCE: never dip inside MannequinBody's lower occiput or ear-back!
    r_skull_min = man_skull_radius_at(z, az) + 0.0052 + radial_offset
    r = max(r_target, r_skull_min, 0.056)

    x = cx + math.sin(az) * r
    y = cy - math.cos(az) * r
    return Vector((x, y, z))


def build_short_back_lock(
    name: str,
    az_deg: float,
    radial_offset: float,
    z_bottom: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.029,
    thickness: float = 0.0050,
    az_drift_deg: float = 0.0,
    wave_az_deg: float = 2.0,
    wave_rad: float = 0.0025,
    wave_phase: float = 0.0,
    part_y_root: float = 0.012,
    nape_tuck: float = 0.052,
    tip_flare_r: float = 0.0,
    is_outer_trunk: bool = False,
    crown_clamp_offset: float = 0.0,
) -> bpy.types.Object:
    """Create one continuous flush crown-to-nape hair strand."""
    s_stops = [0.00, 0.08, 0.18, 0.30, 0.44, 0.58, 0.72, 0.85, 0.94, 1.00]
    w_profile = [0.42, 0.78, 0.98, 1.05, 1.04, 0.98, 0.86, 0.64, 0.32, 0.05]
    tilt_base = 1.5 if az_deg < 180.0 else (-1.5 if az_deg > 180.0 else 0.0)
    tilts = [0.0, tilt_base * 0.3, tilt_base * 0.6, tilt_base, tilt_base, tilt_base * 0.8, tilt_base * 0.6, tilt_base * 0.4, tilt_base * 0.4, tilt_base * 0.3]

    ctrl = []
    for s, w, tilt in zip(s_stops, w_profile, tilts):
        p = short_back_lock_point(
            az_deg=az_deg,
            s=s,
            radial_offset=radial_offset,
            z_bottom=z_bottom,
            az_drift_deg=az_drift_deg,
            wave_az_deg=wave_az_deg,
            wave_rad=wave_rad,
            wave_phase=wave_phase,
            part_y_root=part_y_root,
            nape_tuck=nape_tuck,
            tip_flare_r=tip_flare_r,
        )
        ctrl.append(((p.x, p.y, p.z), w, tilt))

    if is_outer_trunk:
        suppress_t = 0.0
        suppress_side_t = 0.84
        eff_taper = 0.0
        root_fade = 0.16
    else:
        suppress_t = 0.90
        suppress_side_t = 0.92
        eff_taper = 0.04
        root_fade = 0.22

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
        suppress_side_edge_outline_until_t=suppress_side_t,
        crown_clamp_offset=crown_clamp_offset,
    )


def build_m03() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_m03_ink_atlas(ATLAS_PATH, size=2048)

    import sys
    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_INNER = (0.165, 0.365)
    BAND_MID   = (0.375, 0.575)
    BAND_OUTER = (0.585, 0.795)
    BAND_BANG  = (0.805, 0.995)

    # ------------------------------------------------------------------
    # 0. COMPACT HIDDEN INNER SKULL CORE (OutlineTaper=1.0)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # LAYERS 0..2 — FLUSH UNDER-CASCADE SEAM-SEAL (7 wide continuous crown-to-nape strands)
    # ------------------------------------------------------------------
    inner_specs = [
        # (name, az_deg, rad_off, z_bot, hw, drift, waz, wr, ph, py_root, nape_tuck, flare)
        ("M03_L0_BackC",   180.0, 0.0000, 1.522, 0.056,  0.0,  1.2, 0.002, 0.2,  0.022, 0.062, 0.002),
        ("M03_L1_BackL1",  152.0, 0.0006, 1.524, 0.052, -1.5, -1.5, 0.002, 0.6,  0.018, 0.058, 0.003),
        ("M03_L1_BackR1",  208.0, 0.0006, 1.524, 0.052,  1.5,  1.5, 0.002, 1.0,  0.018, 0.058, 0.003),
        ("M03_L2_BackL2",  126.0, 0.0012, 1.536, 0.048,  2.0, -1.5, 0.002, 1.4,  0.008, 0.050, 0.004),
        ("M03_L2_BackR2",  234.0, 0.0012, 1.536, 0.048, -2.0,  1.5, 0.002, 1.8,  0.008, 0.050, 0.004),
        ("M03_L2_SideL",   100.0, 0.0014, 1.558, 0.046,  4.0, -1.5, 0.002, 0.5, -0.006, 0.036, 0.004),
        ("M03_L2_SideR",   260.0, 0.0014, 1.558, 0.046, -4.0,  1.5, 0.002, 0.9, -0.006, 0.036, 0.004),
    ]
    for name, az, roff, zb, hw, drift, waz, wr, ph, py_root, ntuck, flare in inner_specs:
        build_short_back_lock(
            name=name, az_deg=az, radial_offset=roff, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0046,
            az_drift_deg=drift, wave_az_deg=waz, wave_rad=wr, wave_phase=ph,
            part_y_root=py_root, nape_tuck=ntuck, tip_flare_r=flare,
            is_outer_trunk=False, crown_clamp_offset=-0.0014,
        )

    # ------------------------------------------------------------------
    # LAYERS 3..5 — LAYERED MID-BACK & BEHIND-EAR FILL (6 continuous parallel locks)
    # ------------------------------------------------------------------
    mid_specs = [
        ("M03_L3_MidL1",   166.0, 0.0020, 1.528, 0.042, -1.0,  1.8, 0.0025, 0.4,  0.018, 0.056, 0.003),
        ("M03_L3_MidR1",   194.0, 0.0020, 1.528, 0.042,  1.0, -1.8, 0.0025, 0.8,  0.018, 0.056, 0.003),
        ("M03_L4_MidL2",   138.0, 0.0025, 1.538, 0.040,  2.0, -2.0, 0.0025, 1.2,  0.008, 0.048, 0.005),
        ("M03_L4_MidR2",   222.0, 0.0025, 1.538, 0.040, -2.0,  2.0, 0.0025, 1.6,  0.008, 0.048, 0.005),
        ("M03_L5_EarBkL",  108.0, 0.0028, 1.560, 0.038,  4.0, -1.8, 0.0025, 0.7, -0.008, 0.034, 0.006),
        ("M03_L5_EarBkR",  252.0, 0.0028, 1.560, 0.038, -4.0,  1.8, 0.0025, 1.1, -0.008, 0.034, 0.006),
    ]
    for name, az, roff, zb, hw, drift, waz, wr, ph, py_root, ntuck, flare in mid_specs:
        build_short_back_lock(
            name=name, az_deg=az, radial_offset=roff, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_MID,
            half_width=hw, thickness=0.0048,
            az_drift_deg=drift, wave_az_deg=waz, wave_rad=wr, wave_phase=ph,
            part_y_root=py_root, nape_tuck=ntuck, tip_flare_r=flare,
            is_outer_trunk=False, crown_clamp_offset=-0.0006,
        )

    # ------------------------------------------------------------------
    # LAYERS 6..7 — HARMONIZED OUTER BACK & SIDE LAYERED STRANDS (11 parallel strands on ONE surface!)
    # Uniform radial_offset = 0.0038 + crown_clamp_offset = 0.0 + suppressed lateral bevel edges (k=0,3)
    # above s=0.78 -> ZERO Honey-blonde crown striping, silky smooth rounded crown dome!
    # ------------------------------------------------------------------
    OUTER_R = 0.0038
    outer_specs = [
        # (name, az_deg, z_bot, hw, drift, waz, wr, ph, py_root, nape_tuck, flare)
        ("M03_L6_BackC",    180.0, 1.526, 0.033,  0.5,  2.0, 0.0025, 0.5,  0.020, 0.052, 0.004),
        ("M03_L6_BackL1",   162.0, 1.534, 0.031, -1.0, -2.0, 0.0025, 0.9,  0.016, 0.050, 0.005),
        ("M03_L6_BackR1",   198.0, 1.534, 0.031,  1.0,  2.0, 0.0025, 1.3,  0.016, 0.050, 0.005),
        ("M03_L6_BackL2",   144.0, 1.544, 0.030,  1.0, -2.5, 0.0030, 1.6,  0.010, 0.044, 0.007),
        ("M03_L6_BackR2",   216.0, 1.544, 0.030, -1.0,  2.5, 0.0030, 2.0,  0.010, 0.044, 0.007),
        ("M03_L7_BackL3",   126.0, 1.556, 0.029,  2.0, -2.5, 0.0030, 2.2,  0.000, 0.036, 0.009),
        ("M03_L7_BackR3",   234.0, 1.556, 0.029, -2.0,  2.5, 0.0030, 2.5,  0.000, 0.036, 0.009),
        ("M03_L7_SideL1",   106.0, 1.572, 0.029,  3.5, -2.0, 0.0030, 0.4, -0.008, 0.028, 0.013),
        ("M03_L7_SideR1",   254.0, 1.572, 0.029, -3.5,  2.0, 0.0030, 0.8, -0.008, 0.028, 0.010),
        # Upper ear-framing side wing strands (iconic outward flick on char left +X, subtle wing on -X)
        ("M03_L7_WingSideL", 88.0, 1.592, 0.028,  5.5, -1.8, 0.0035, 1.0, -0.018, 0.018, 0.020),
        ("M03_L7_WingSideR",272.0, 1.590, 0.028, -4.5,  1.8, 0.0035, 1.4, -0.018, 0.020, 0.010),
    ]
    for name, az, zb, hw, drift, waz, wr, ph, py_root, ntuck, flare in outer_specs:
        build_short_back_lock(
            name=name, az_deg=az, radial_offset=OUTER_R, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_OUTER,
            half_width=hw, thickness=0.0050,
            az_drift_deg=drift, wave_az_deg=waz, wave_rad=wr, wave_phase=ph,
            part_y_root=py_root, nape_tuck=ntuck, tip_flare_r=flare,
            is_outer_trunk=True, crown_clamp_offset=0.0,
        )

    # ------------------------------------------------------------------
    # LAYER 7B — NEAT FEATHERED NAPE SIDE WISPS (softly hugging neck, peeking gracefully in front view)
    # Ends cleanly at z=1.518 (well above burgundy-sand collar z=1.46 during Medium walk!).
    # ------------------------------------------------------------------
    nape_wisp_l = [
        (( 0.044,  0.090, 1.602), 0.36,  0.0),
        (( 0.060,  0.074, 1.576), 0.78,  4.0),
        (( 0.056,  0.056, 1.548), 0.66,  5.0),
        (( 0.048,  0.046, 1.528), 0.36,  4.0),
        (( 0.052,  0.042, 1.512), 0.05,  6.0),
    ]
    nape_wisp_r = [
        ((-0.044,  0.090, 1.602), 0.36,  0.0),
        ((-0.060,  0.074, 1.576), 0.78, -4.0),
        ((-0.056,  0.056, 1.548), 0.66, -5.0),
        ((-0.048,  0.046, 1.528), 0.36, -4.0),
        ((-0.052,  0.042, 1.512), 0.05, -6.0),
    ]
    add_continuous_lock(
        "M03_L7_NapeWisp_L", nape_wisp_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.019, thickness=0.0042,
        taper_outline=0.0, root_outline_fade_t=0.35, suppress_outline_until_t=0.35,
        enable_crown_clamp=False,
    )
    add_continuous_lock(
        "M03_L7_NapeWisp_R", nape_wisp_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.019, thickness=0.0042,
        taper_outline=0.0, root_outline_fade_t=0.35, suppress_outline_until_t=0.35,
        enable_crown_clamp=False,
    )

    # ------------------------------------------------------------------
    # LAYER 8 — WINGED TEMPLE & CHEEK-FRAMING DRAPES + FULL SIDEBURNS (6 sculpted strands)
    # Explicit convex mid-crown arches (|x| ~ 0.074..0.078, z ~ 1.744..1.748) keep every curve
    # cleanly outside M03_InnerScalpCore with zero chord dip!
    # ------------------------------------------------------------------
    # 8A. Temple outer wing strands (gives airy medium-short volume + signature left wing flick)
    temple_wing_r = [
        ((-0.003, -0.022, 1.780), 0.44,  0.0),
        ((-0.044, -0.032, 1.771), 0.90, -3.0),
        ((-0.078, -0.040, 1.746), 1.06, -4.0),  # Convex mid-crown arch
        ((-0.110, -0.044, 1.702), 1.08, -5.0),
        ((-0.124, -0.042, 1.652), 0.96, -4.0),
        ((-0.122, -0.048, 1.610), 0.58,  2.0),
        ((-0.114, -0.058, 1.584), 0.06,  8.0),
    ]
    temple_wing_l = [
        (( 0.003, -0.022, 1.780), 0.44,  0.0),
        (( 0.044, -0.032, 1.771), 0.90,  3.0),
        (( 0.078, -0.040, 1.746), 1.06,  4.0),  # Convex mid-crown arch
        (( 0.110, -0.042, 1.702), 1.06,  5.0),
        (( 0.124, -0.036, 1.656), 0.94,  6.0),
        (( 0.132, -0.026, 1.622), 0.58, 10.0),
        (( 0.154, -0.012, 1.621), 0.06, 14.0),  # Iconic playful outward wing flick on viewer's right!
    ]
    add_continuous_lock(
        "M03_L8_TempleWing_R", temple_wing_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.027, thickness=0.0052,
        taper_outline=0.0, root_outline_fade_t=0.18, suppress_side_edge_outline_until_t=0.65,
        crown_clamp_offset=0.0,
    )
    add_continuous_lock(
        "M03_L8_TempleWing_L", temple_wing_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.027, thickness=0.0052,
        taper_outline=0.0, root_outline_fade_t=0.18, suppress_side_edge_outline_until_t=0.65,
        crown_clamp_offset=0.0,
    )

    # 8B. Main cheek-framing curtain drapes
    cheek_drape_r = [
        ((-0.003, -0.040, 1.779), 0.42,  0.0),
        ((-0.038, -0.056, 1.768), 0.92, -3.0),
        ((-0.072, -0.070, 1.740), 1.08, -5.0),  # Convex mid-crown arch
        ((-0.104, -0.076, 1.694), 1.08, -6.0),
        ((-0.118, -0.082, 1.644), 0.96, -4.0),
        ((-0.114, -0.092, 1.602), 0.56,  4.0),
        ((-0.100, -0.098, 1.576), 0.06, 10.0),  # Longer cascading right wing tip (viewer's left!)
    ]
    cheek_drape_l = [
        (( 0.003, -0.040, 1.779), 0.42,  0.0),
        (( 0.038, -0.056, 1.768), 0.90,  3.0),
        (( 0.072, -0.070, 1.740), 1.06,  5.0),  # Convex mid-crown arch
        (( 0.104, -0.074, 1.694), 1.04,  6.0),
        (( 0.118, -0.070, 1.646), 0.86,  6.0),
        (( 0.116, -0.064, 1.610), 0.46,  4.0),
        (( 0.106, -0.058, 1.592), 0.06,  2.0),  # Airier shorter left sweep revealing lower ear peek
    ]
    add_continuous_lock(
        "M03_L8_CheekDrape_R", cheek_drape_r, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=4, base_half_width=0.026, thickness=0.0052,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.56,
        crown_clamp_offset=0.0,
    )
    add_continuous_lock(
        "M03_L8_CheekDrape_L", cheek_drape_l, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=4, base_half_width=0.025, thickness=0.0052,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.56,
        crown_clamp_offset=0.0,
    )

    # 8C. Seamless ear-front sideburn & lower-temple seal (clears Man skull cleanly at z=1.60: |X|=0.110!)
    sideburn_r = [
        ((-0.100, -0.012, 1.700), 0.46,  0.0),
        ((-0.119, -0.014, 1.664), 0.90, -3.0),
        ((-0.120, -0.018, 1.624), 0.82, -4.0),
        ((-0.115, -0.024, 1.590), 0.50, -4.0),
        ((-0.104, -0.032, 1.570), 0.06, -2.0),
    ]
    sideburn_l = [
        (( 0.100, -0.012, 1.700), 0.46,  0.0),
        (( 0.119, -0.014, 1.664), 0.90,  3.0),
        (( 0.120, -0.018, 1.624), 0.82,  4.0),
        (( 0.115, -0.024, 1.590), 0.50,  4.0),
        (( 0.104, -0.032, 1.570), 0.06,  2.0),
    ]
    add_continuous_lock(
        "M03_L8_Sideburn_R", sideburn_r, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.025, thickness=0.0044,
        taper_outline=0.04, root_outline_fade_t=0.35, suppress_outline_until_t=0.58,
        enable_crown_clamp=False,
    )
    add_continuous_lock(
        "M03_L8_Sideburn_L", sideburn_l, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.025, thickness=0.0044,
        taper_outline=0.04, root_outline_fade_t=0.35, suppress_outline_until_t=0.58,
        enable_crown_clamp=False,
    )

    # ------------------------------------------------------------------
    # LAYER 9 — SIGNATURE CENTRE-PARTED ROUNDED M-ARCH COMMA / CURTAIN BANGS
    # Seals MannequinBody's dark scalp hairline cleanly down to the rounded M-arch cleft
    # (z ~ 1.696 at x = 0, arching smoothly up-and-out to z ~ 1.708 at x = +/-0.024 before
    # sweeping gracefully down around the brows and cheekbones).
    # Zero dark forehead triangle, zero flat hairline bar, zero stiff /\ tent!
    # ------------------------------------------------------------------

    # 9A. M-Arch Forehead Parting Lobes (flush sculpted roots sealing hairline cleanly with soft M-curve)
    part_lobe_r = [
        ((-0.001, -0.062, 1.772), 0.48,  0.0),
        ((-0.005, -0.098, 1.744), 0.96, -2.0),
        ((-0.014, -0.116, 1.716), 1.04, -3.0),
        ((-0.036, -0.122, 1.696), 0.86, -4.0),
        ((-0.064, -0.116, 1.662), 0.48, -2.0),
        ((-0.072, -0.114, 1.632), 0.06,  4.0),
    ]
    part_lobe_l = [
        (( 0.001, -0.062, 1.772), 0.48,  0.0),
        (( 0.005, -0.098, 1.744), 0.96,  2.0),
        (( 0.014, -0.116, 1.716), 1.04,  3.0),
        (( 0.036, -0.122, 1.696), 0.86,  4.0),
        (( 0.064, -0.116, 1.662), 0.48,  2.0),
        (( 0.072, -0.114, 1.632), 0.06, -4.0),
    ]
    add_continuous_lock(
        "M03_L9_PartLobe_R", part_lobe_r, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=4, base_half_width=0.027, thickness=0.0048,
        taper_outline=0.14, root_outline_fade_t=0.25, suppress_outline_until_t=0.85,
        enable_crown_clamp=False,
    )
    add_continuous_lock(
        "M03_L9_PartLobe_L", part_lobe_l, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=4, base_half_width=0.027, thickness=0.0048,
        taper_outline=0.14, root_outline_fade_t=0.25, suppress_outline_until_t=0.85,
        enable_crown_clamp=False,
    )

    # 9B. Primary Lush Curtain-Comma Wings (smooth rounded M-arch crest -> flowing cheek sweep!)
    # Right (-X, viewer's left): fuller graceful S-curved curtain wing framing brow & cheek
    comma_main_r = [
        ((-0.002, -0.056, 1.775), 0.48,  0.0),
        ((-0.018, -0.094, 1.748), 1.02, -4.0),
        ((-0.052, -0.115, 1.712), 1.18, -6.0),
        ((-0.088, -0.114, 1.666), 1.08, -5.0),
        ((-0.094, -0.114, 1.622), 0.74,  2.0),
        ((-0.080, -0.118, 1.592), 0.30,  6.0),
        ((-0.077, -0.115, 1.570), 0.05,  8.0),
    ]
    # Left (+X, viewer's right): open, airy curved curtain wing framing left brow & temple
    comma_main_l = [
        (( 0.002, -0.056, 1.775), 0.48,  0.0),
        (( 0.020, -0.094, 1.748), 1.02,  4.0),
        (( 0.056, -0.112, 1.712), 1.16,  6.0),
        (( 0.090, -0.108, 1.668), 1.02,  5.0),
        (( 0.096, -0.106, 1.630), 0.64,  0.0),
        (( 0.086, -0.110, 1.608), 0.26, -4.0),
        (( 0.078, -0.112, 1.598), 0.05, -6.0),
    ]
    add_continuous_lock(
        "M03_L9_CommaMain_R", comma_main_r, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=4, base_half_width=0.029, thickness=0.0060,
        taper_outline=0.0, root_outline_fade_t=0.14, suppress_side_edge_outline_until_t=0.44,
        enable_crown_clamp=False,
    )
    add_continuous_lock(
        "M03_L9_CommaMain_L", comma_main_l, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=4, base_half_width=0.028, thickness=0.0060,
        taper_outline=0.0, root_outline_fade_t=0.14, suppress_side_edge_outline_until_t=0.44,
        enable_crown_clamp=False,
    )

    # 9C. Inner Soft Rounded M-Arch Comma Bangs (lush Korean comma sweep — graceful curved arch, zero tent!)
    # Right inner comma (-X, viewer's left): arches softly from center cleft & sweeps down-inward past brow
    comma_inner_r = [
        ((-0.002, -0.070, 1.766), 0.42,  0.0),
        ((-0.012, -0.106, 1.734), 0.90, -3.0),
        ((-0.034, -0.123, 1.702), 0.98, -4.0),  # Soft rounded M-arch curve
        ((-0.050, -0.127, 1.664), 0.72,  1.0),
        ((-0.042, -0.129, 1.632), 0.32,  5.0),
        ((-0.044, -0.128, 1.604), 0.05,  8.0),
    ]
    # Left inner comma (+X, viewer's right): matching soft rounded M-arch framing open right brow
    comma_inner_l = [
        (( 0.002, -0.070, 1.766), 0.42,  0.0),
        (( 0.014, -0.106, 1.734), 0.88,  3.0),
        (( 0.038, -0.122, 1.702), 0.94,  4.0),  # Soft rounded M-arch curve
        (( 0.056, -0.122, 1.664), 0.66,  0.0),
        (( 0.054, -0.124, 1.634), 0.28, -4.0),
        (( 0.057, -0.121, 1.612), 0.05, -6.0),
    ]
    add_continuous_lock(
        "M03_L9_CommaInner_R", comma_inner_r, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=4, base_half_width=0.025, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.44,
        enable_crown_clamp=False,
    )
    add_continuous_lock(
        "M03_L9_CommaInner_L", comma_inner_l, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=4, base_half_width=0.024, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.44,
        enable_crown_clamp=False,
    )

    # 9D. Layered Secondary Winged Bang Wisps (feathery multi-tip anime layering matching ref!)
    comma_layer_r = [
        ((-0.010, -0.090, 1.748), 0.32,  0.0),
        ((-0.042, -0.118, 1.708), 0.74, -4.0),
        ((-0.070, -0.122, 1.664), 0.76, -2.0),
        ((-0.070, -0.124, 1.622), 0.42,  4.0),
        ((-0.056, -0.125, 1.598), 0.05,  8.0),
    ]
    comma_layer_l = [
        (( 0.012, -0.088, 1.750), 0.32,  0.0),
        (( 0.048, -0.110, 1.710), 0.70,  4.0),
        (( 0.082, -0.106, 1.666), 0.68,  5.0),
        (( 0.098, -0.098, 1.628), 0.38,  4.0),
        (( 0.096, -0.094, 1.606), 0.05,  2.0),
    ]
    add_continuous_lock(
        "M03_L9_CommaLayer_R", comma_layer_r, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=4, base_half_width=0.021, thickness=0.0048,
        taper_outline=0.0, root_outline_fade_t=0.18, enable_crown_clamp=False,
    )
    add_continuous_lock(
        "M03_L9_CommaLayer_L", comma_layer_l, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=4, base_half_width=0.020, thickness=0.0048,
        taper_outline=0.0, root_outline_fade_t=0.18, enable_crown_clamp=False,
    )

    # 9E. Center-Part Rounded M-Cleft Seal Wisps (completely covers MannequinBody dark hairline peak
    # down to z ~ 1.694 at x = 0 with soft natural parted fibers — zero dark triangle, zero flat bar!)
    part_cleft_r = [
        ((-0.001, -0.074, 1.766), 0.42,  0.0),
        ((-0.002, -0.106, 1.736), 0.78, -1.0),
        ((-0.006, -0.120, 1.710), 0.76, -2.0),
        ((-0.018, -0.124, 1.694), 0.34, -2.0),
        ((-0.028, -0.125, 1.682), 0.04,  0.0),
    ]
    part_cleft_l = [
        (( 0.001, -0.074, 1.766), 0.42,  0.0),
        (( 0.002, -0.106, 1.736), 0.76,  1.0),
        (( 0.006, -0.120, 1.710), 0.74,  2.0),
        (( 0.018, -0.124, 1.694), 0.32,  2.0),
        (( 0.028, -0.125, 1.682), 0.04,  0.0),
    ]
    add_continuous_lock(
        "M03_L9_PartCleft_R", part_cleft_r, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=3, base_half_width=0.020, thickness=0.0042,
        taper_outline=1.0, root_outline_fade_t=0.25, suppress_outline_until_t=1.0,
        enable_crown_clamp=False,
    )
    add_continuous_lock(
        "M03_L9_PartCleft_L", part_cleft_l, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=3, base_half_width=0.020, thickness=0.0042,
        taper_outline=1.0, root_outline_fade_t=0.25, suppress_outline_until_t=1.0,
        enable_crown_clamp=False,
    )

    bpy.ops.wm.save_mainfile()
    print(f"M03_V6_BUILT objects={len(hair_col.objects)} atlas={atlas_path}")


if __name__ == "__main__":
    build_m03()
