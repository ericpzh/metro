"""Author Phase 1 male hairstyle M05 (Textured quiff — Hedgehog.png, F01 v9.2 standard).

v5 Final Sculpt Polish:
- Smoothed forehead-to-quiff lift curve (pulled front bed & quiff root point back ~4 mm) so side
  and 3/4 profiles sweep cleanly upward out of the forehead hairline with zero visor lip.
- Chunkier, cohesive Hedgehog.png wedge-shaped peaks (wider sub-tip profile, tighter crown seating)
  eliminating thin wire slivers in side view and small sickle gaps in back view.
- Seamless luminous forehead hairline blend (HairlineTrim on BAND_QUIFF + balanced root AO).
- Full Honey-blonde anti-striping: InnerScalpCore, L0 undercut base, and L3 crown bed 100% outline-
  suppressed; L1 back strands suppressed under occiput overlap (t <= 0.60) and L1 side strands
  suppressed under temple-sweep root (t <= 0.24); all ribbon undersides (k >= 4) and tucked lateral
  edges (prof[0], prof[4]) suppressed while outer quiff crests, tips, and nape silhouette keep crisp
  bold anime outlines (taper_outline=0.0).

Run via:
  npm run blender:exec -- blender/anime-people/hair/M05.blend --script blender/anime-people/hair/build_m05.py
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "M05_hair_atlas.png"


# Exact measured canonical MAN MannequinBody head contour (Blender Z-up, baseHeight=1.7760)
# Entries: (z, rx_side, ry_front, ry_back)
MAN_SKULL_TABLE = [
    (1.535, 0.080, 0.105, 0.036),
    (1.540, 0.083, 0.108, 0.043),
    (1.560, 0.095, 0.112, 0.065),
    (1.580, 0.107, 0.124, 0.098),
    (1.600, 0.110, 0.121, 0.109),
    (1.620, 0.114, 0.120, 0.118),
    (1.640, 0.114, 0.119, 0.119),
    (1.655, 0.115, 0.121, 0.121),
    (1.680, 0.1135, 0.119, 0.119),
    (1.700, 0.110, 0.115, 0.115),
    (1.720, 0.099, 0.104, 0.104),
    (1.740, 0.090, 0.094, 0.094),
    (1.760, 0.058, 0.061, 0.061),
    (1.770, 0.035, 0.037, 0.037),
    (1.776, 0.000, 0.000, 0.000),
]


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


def man_skull_radii(z: float) -> tuple[float, float, float]:
    """Interpolate canonical Man skull (rx, ry_front, ry_back) at world height z."""
    if z <= MAN_SKULL_TABLE[0][0]:
        _, rx, ryf, ryb = MAN_SKULL_TABLE[0]
        return (rx, ryf, ryb)
    if z >= MAN_SKULL_TABLE[-1][0]:
        return (0.0, 0.0, 0.0)
    for i in range(len(MAN_SKULL_TABLE) - 1):
        z0, rx0, ryf0, ryb0 = MAN_SKULL_TABLE[i]
        z1, rx1, ryf1, ryb1 = MAN_SKULL_TABLE[i + 1]
        if z0 <= z <= z1:
            a = (z - z0) / max(1e-6, z1 - z0)
            return (
                rx0 + a * (rx1 - rx0),
                ryf0 + a * (ryf1 - ryf0),
                ryb0 + a * (ryb1 - ryb0),
            )
    return (0.0, 0.0, 0.0)


def man_skull_point(az_deg: float, z: float, radial_offset: float = 0.0) -> Vector:
    """Return a point on/outside the canonical Man skull at azimuth az_deg (0=front -Y, +90=+X left, 180=back +Y)."""
    az = math.radians(az_deg)
    rx, ryf, ryb = man_skull_radii(z)
    cos_a = math.cos(az)
    sin_a = math.sin(az)
    ry = ryf if cos_a >= 0.0 else ryb
    if rx < 1e-4 and ry < 1e-4:
        return Vector((0.0, 0.0, z + radial_offset))
    x = sin_a * (rx + radial_offset)
    y = -cos_a * (ry + radial_offset)
    return Vector((x, y, z))


def front_skull_point(x: float, z: float, radial_offset: float = 0.0) -> Vector:
    """Return a point anchored on the front half (-Y) of the canonical Man skull at (x, z)."""
    rx, ryf, _ = man_skull_radii(z)
    rx_eff = max(0.015, rx + radial_offset)
    ry_eff = max(0.015, ryf + radial_offset)
    nx = max(-0.96, min(0.96, x / rx_eff))
    ny = -math.sqrt(max(0.04, 1.0 - nx * nx))
    return Vector((x, ny * ry_eff, z))


def back_skull_point(x: float, z: float, radial_offset: float = 0.0) -> Vector:
    """Return a point anchored on the rear half (+Y) of the canonical Man skull at (x, z)."""
    rx, _, ryb = man_skull_radii(z)
    rx_eff = max(0.015, rx + radial_offset)
    ry_eff = max(0.015, ryb + radial_offset)
    nx = max(-0.96, min(0.96, x / rx_eff))
    ny = math.sqrt(max(0.04, 1.0 - nx * nx))
    return Vector((x, ny * ry_eff, z))


def painted_scalp_min_z(az_deg: float) -> float:
    """Measured lower z-boundary of MannequinBody's painted dark scalp by azimuth (0=front, 180=back)."""
    a = abs(((az_deg + 180.0) % 360.0) - 180.0)
    table = [
        (0.0, 1.694),
        (20.0, 1.694),
        (40.0, 1.678),
        (60.0, 1.652),
        (80.0, 1.624),
        (100.0, 1.584),
        (120.0, 1.556),
        (140.0, 1.544),
        (180.0, 1.544),
    ]
    for i in range(len(table) - 1):
        a0, z0 = table[i]
        a1, z1 = table[i + 1]
        if a0 <= a <= a1:
            t = (a - a0) / max(1e-6, a1 - a0)
            return z0 + t * (z1 - z0)
    return 1.544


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


def generate_m05_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible M05 Textured Quiff atlas (alpha=0.5).

    4 horizontal bands:
      - Band 0 [0.00..0.18]: InnerScalpCore (quiet shadowed root tone)
      - Band 1 [0.18..0.44]: Undercut / Tapered sides & nape (deeper short-crop tone, soft overhang shadow, fine comb grain)
      - Band 2 [0.44..0.72]: Mid-crown / Rear-crown layered tufts (luminous cel tone, crisp ink dividers)
      - Band 3 [0.72..1.00]: Hero brushed-up quiff & crown crests (balanced forehead root crease, bright cel body + anime sheen, bold ink borders)
    """
    pixels = [0.0] * (size * size * 4)

    b0_end = int(size * 0.18)
    b1_end = int(size * 0.44)
    b2_end = int(size * 0.72)

    def eval_undercut_pixel(u_local: float, v_top: float) -> float:
        ledge_ao = (1.0 - smoothstep(0.0, 0.24, v_top)) * 0.12
        nape_fade = smoothstep(0.76, 1.0, v_top) * 0.05
        tone = 0.62 - ledge_ao - nape_fade

        comb_grain = 0.023 * math.cos((u_local - 0.5) * math.pi * 8.0)
        soft_sheen = 0.072 * math.exp(-(((v_top - 0.41) / 0.20) ** 2))
        tone += comb_grain + soft_sheen

        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.02, 0.11, edge_dist)) * 0.022
        tip_ink = smoothstep(0.955, 0.996, v_top) * 0.56
        edge_ink = (1.0 - smoothstep(0.006, 0.018, edge_dist)) * 0.16 * smoothstep(0.30, 0.85, v_top)
        ink = max(edge_ink, tip_ink)
        return tone * (1.0 - ink) + 0.052 * ink

    def eval_quiff_strand_pixel(
        u_local: float,
        v_top: float,
        base_tone: float,
        root_ao_amp: float,
        halo_amp: float,
        edge_ink_strength: float,
        border_width: float,
        inner_line_strength: float,
        curve_dir: float,
    ) -> float:
        root_ao = (1.0 - smoothstep(0.0, 0.15, v_top)) * root_ao_amp
        tip_depth = smoothstep(0.84, 1.0, v_top) * 0.040
        tone = base_tone - root_ao - tip_depth

        sub_rib = 0.028 * math.cos((u_local - 0.5) * math.pi * 6.0 + curve_dir * 0.45 * math.sin(v_top * math.pi * 1.4))
        tone += sub_rib

        halo_u_mask = 1.0 - smoothstep(0.26, 0.46, abs(u_local - 0.50))
        halo_main = math.exp(-(((v_top - (0.44 + 0.014 * math.sin((u_local - 0.5) * math.pi * 2.0))) / 0.085) ** 2))
        halo_upper = math.exp(-(((v_top - (0.70 + 0.012 * math.cos((u_local - 0.5) * math.pi * 2.0))) / 0.060) ** 2)) * 0.56
        tone += halo_amp * (halo_main + halo_upper) * halo_u_mask

        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.025, 0.16, edge_dist)) * 0.058

        root_ink_fade = smoothstep(0.02, 0.10, v_top)
        bw = border_width * (1.0 - 0.15 * smoothstep(0.86, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.46, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

        ink = edge_ink
        for u0, amp, freq, phase, lw0, str_mult in (
            (0.35, 0.038, 1.2, 0.15, 0.0084, 1.00),
            (0.67, 0.034, 1.3, 1.25, 0.0074, 0.78),
        ):
            if 0.05 <= v_top <= 0.90:
                t_seg = (v_top - 0.05) / 0.85
                u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                d_line = abs(u_local - u_curve)
                lw = lw0 * (1.0 - 0.30 * smoothstep(0.68, 1.0, t_seg))
                taper = smoothstep(0.0, 0.10, t_seg) * (1.0 - smoothstep(0.82, 1.0, t_seg))
                halo_break = 1.0 - 0.48 * halo_main
                ink = max(
                    ink,
                    (1.0 - smoothstep(lw * 0.38, lw * 1.15, d_line))
                    * inner_line_strength
                    * str_mult
                    * taper
                    * halo_break,
                )

        if v_top > 0.942 and curve_dir > 0:
            ink = max(ink, smoothstep(0.942, 0.992, v_top) * 0.86)

        return tone * (1.0 - ink) + 0.048 * ink

    for py in range(size):
        v_bl = (py + 0.5) / size
        v_top = 1.0 - v_bl
        row_off = py * size * 4

        for px in range(size):
            if px < b0_end:
                final_tone = 0.55 - 0.06 * v_top
            elif px < b1_end:
                u_l = (px - b0_end + 0.5) / max(1, b1_end - b0_end)
                final_tone = eval_undercut_pixel(u_l, v_top)
            elif px < b2_end:
                u_l = (px - b1_end + 0.5) / max(1, b2_end - b1_end)
                final_tone = eval_quiff_strand_pixel(
                    u_l,
                    v_top,
                    base_tone=0.70,
                    root_ao_amp=0.11,
                    halo_amp=0.17,
                    edge_ink_strength=0.68,
                    border_width=0.020,
                    inner_line_strength=0.40,
                    curve_dir=-1.0,
                )
            else:
                u_l = (px - b2_end + 0.5) / max(1, size - b2_end)
                final_tone = eval_quiff_strand_pixel(
                    u_l,
                    v_top,
                    base_tone=0.75,
                    root_ao_amp=0.14,
                    halo_amp=0.22,
                    edge_ink_strength=0.88,
                    border_width=0.023,
                    inner_line_strength=0.52,
                    curve_dir=1.0,
                )

            r, g, b, a = tone_to_srgb_hair(final_tone)
            idx = row_off + px * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

    old_img = bpy.data.images.get("M05_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("M05_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact skull-hugging inner core fitted to Man bounds (OutlineTaper=1.0 / v_blender=0.0)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 28
    segs_v = 10
    z_top = 1.7755

    grid = []
    for iv in range(segs_v + 1):
        t = iv / segs_v
        row = []
        for iu in range(segs_u + 1):
            u_c = iu / segs_u
            az_deg = u_c * 360.0
            abs_front = abs(((az_deg + 180.0) % 360.0) - 180.0)
            z_bot = painted_scalp_min_z(az_deg) + (0.002 if abs_front < 48.0 else -0.001)
            z = z_top - (z_top - z_bot) * (1.0 - math.cos(t * math.pi * 0.5))
            if iv == 0:
                co = Vector((0.0, 0.0, z_top + 0.0022))
            else:
                co = man_skull_point(az_deg, z, radial_offset=0.0024)
            row.append(bm.verts.new(co))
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
    mesh = bpy.data.meshes.new("M05_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("M05_InnerScalpCore", mesh)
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
    thickness: float = 0.0056,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.14,
    suppress_outline_until_t: float = 0.0,
    suppress_all_outline: bool = False,
    suppress_lateral_edges: bool = False,
    cap_tip: bool = True,
    head_center: tuple[float, float, float] = (0.0, 0.0, 1.655),
    custom_out_hint: Vector | None = None,
) -> bpy.types.Object:
    """Build a solid, twist-free sculpted anime hair lock with Honey-blonde anti-striping controls."""
    pts_in = [Vector(p[0]) for p in ctrl_points]
    rads_in = [float(p[1]) for p in ctrl_points]
    tilts_in = [float(p[2]) for p in ctrl_points]

    sampled = eval_catmull_rom(pts_in, samples_per_seg)
    m = len(sampled)

    prof = [
        (-1.00, -0.18, 0.00),
        (-0.52,  0.74, 0.24),
        ( 0.00,  1.00, 0.50),
        ( 0.52,  0.74, 0.76),
        ( 1.00, -0.18, 1.00),
        ( 0.00, -0.50, 0.50),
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
    hc = Vector(head_center)

    for i, (co, t_along) in enumerate(sampled):
        if i == 0:
            tang = sampled[1][0] - sampled[0][0]
        elif i == m - 1:
            tang = sampled[-1][0] - sampled[-2][0]
        else:
            tang = sampled[i + 1][0] - sampled[i - 1][0]
        tang = tang.normalized() if tang.length_squared > 1e-10 else Vector((0.0, 0.0, 1.0))

        if custom_out_hint is not None:
            out_dir = custom_out_hint.normalized()
        else:
            radial_xy = Vector((co.x - hc.x, co.y - hc.y, 0.0))
            if radial_xy.length_squared < 1e-6:
                radial_xy = Vector((0.0, -1.0, 0.0))
            else:
                radial_xy.normalize()

            sph_dir = co - hc
            if sph_dir.length_squared > 1e-6:
                sph_dir.normalize()
            else:
                sph_dir = Vector((0.0, 0.0, 1.0))

            crown_w = smoothstep(1.63, 1.74, co.z)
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
        th = thickness * (0.30 + 0.70 * min(1.15, r_val))

        ring = []
        for px, py, _ua in prof:
            v_co = co + x_ax * (px * w) + out_ax * (py * th)
            ring.append(bm.verts.new(v_co))
        rings.append(ring)
        t_vals.append(t_along)

    def calc_taper(t_v: float) -> float:
        if suppress_all_outline:
            return 1.0
        if suppress_outline_until_t > 0.0:
            if t_v <= suppress_outline_until_t:
                return 1.0
            ramp = smoothstep(suppress_outline_until_t, min(0.95, suppress_outline_until_t + 0.14), t_v)
            base_t = 1.0 * (1.0 - ramp) + taper_outline * ramp
        else:
            root_fade = (1.0 - smoothstep(0.0, root_outline_fade_t, t_v)) * 0.85
            base_t = taper_outline + (1.0 - taper_outline) * root_fade
        tip_fade = smoothstep(0.92, 1.0, t_v) * (0.10 if cap_tip else 0.36)
        return min(1.0, base_t + (1.0 - base_t) * tip_fade)

    for i in range(m - 1):
        r0, r1 = rings[i], rings[i + 1]
        v0 = 1.0 - t_vals[i]
        v1 = 1.0 - t_vals[i + 1]
        taper0 = calc_taper(t_vals[i])
        taper1 = calc_taper(t_vals[i + 1])

        for k in range(n_prof):
            nk = (k + 1) % n_prof
            f = bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
            if k < 4:
                u_k = u_min + prof[k][2] * u_span
                u_nk = u_min + prof[nk][2] * u_span
                if suppress_lateral_edges:
                    t0_k = 1.0 if k == 0 else taper0
                    t0_nk = 1.0 if nk == 4 else taper0
                    t1_k = 1.0 if k == 0 else taper1
                    t1_nk = 1.0 if nk == 4 else taper1
                else:
                    t0_k = t0_nk = taper0
                    t1_k = t1_nk = taper1
            else:
                u_k = u_min + 0.50 * u_span
                u_nk = u_min + 0.50 * u_span
                t0_k = t0_nk = t1_k = t1_nk = 1.0

            f.loops[0][uv_layer].uv = (u_k, v0)
            f.loops[1][uv_layer].uv = (u_nk, v0)
            f.loops[2][uv_layer].uv = (u_nk, v1)
            f.loops[3][uv_layer].uv = (u_k, v1)
            f.loops[0][taper_layer].uv = (1.0, 1.0 - t0_k)
            f.loops[1][taper_layer].uv = (1.0, 1.0 - t0_nk)
            f.loops[2][taper_layer].uv = (1.0, 1.0 - t1_nk)
            f.loops[3][taper_layer].uv = (1.0, 1.0 - t1_k)

    if cap_tip and len(rings) > 0:
        end_ring = rings[-1]
        f_cap = bm.faces.new(end_ring)
        t_end = calc_taper(1.0)
        for loop in f_cap.loops:
            loop[uv_layer].uv = (u_min + 0.50 * u_span, 0.01)
            loop[taper_layer].uv = (1.0, 1.0 - t_end)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)
    return obj


def build_undercut_strand(
    name: str,
    az_top: float,
    az_bot: float,
    z_top: float,
    z_bot: float,
    radial_top: float,
    radial_bot: float,
    half_width: float,
    thickness: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    suppress_all_outline: bool = False,
    suppress_outline_until_t: float = 0.0,
    suppress_lateral_edges: bool = True,
    taper_outline: float = 0.04,
) -> bpy.types.Object:
    """Build one flush skull-hugging undercut/tapered side-or-nape strand."""
    s_stops = [0.00, 0.20, 0.46, 0.72, 0.90, 1.00]
    w_stops = [0.78, 1.02, 1.04, 0.92, 0.62, 0.14]
    ctrl = []
    for s, w in zip(s_stops, w_stops):
        # Comb the upper undercut backward into the quiff, then relax into the nape.
        sweep = 10.0 * math.sin(math.radians(az_top)) * (1.0 - smoothstep(0.0, 0.86, s))
        az = az_top + (az_bot - az_top) * s + sweep
        z = z_top + (z_bot - z_top) * s
        rad = radial_top * (1.0 - smoothstep(0.15, 1.0, s)) + radial_bot * smoothstep(0.15, 1.0, s)
        p = man_skull_point(az, z, radial_offset=rad)
        ctrl.append(((p.x, p.y, p.z), w, 0.0))

    return add_continuous_lock(
        name=name,
        ctrl_points=ctrl,
        hair_col=hair_col,
        hair_mat=hair_mat,
        uv_band=uv_band,
        samples_per_seg=3,
        base_half_width=half_width,
        thickness=thickness,
        taper_outline=taper_outline,
        root_outline_fade_t=0.22,
        suppress_outline_until_t=suppress_outline_until_t,
        suppress_all_outline=suppress_all_outline,
        suppress_lateral_edges=suppress_lateral_edges,
        cap_tip=True,
    )


def build_m05() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_m05_ink_atlas(ATLAS_PATH, size=2048)

    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_UNDERCUT = (0.185, 0.435)
    BAND_MID = (0.445, 0.715)
    BAND_QUIFF = (0.725, 0.995)

    # ------------------------------------------------------------------
    # 0. COMPACT HIDDEN INNER SKULL CORE (OutlineTaper=1.0, zero outline)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # 1. LAYER 0 — FLUSH UNDERCUT SEAM-SEAL (9 wide continuous strands, 100% outline-suppressed)
    # ------------------------------------------------------------------
    l0_specs = [
        ("M05_L0_Under_L1",  56.0,  58.0, 1.718, 1.622, 0.036),
        ("M05_L0_Under_L2",  82.0,  84.0, 1.724, 1.594, 0.042),
        ("M05_L0_Under_L3", 112.0, 114.0, 1.730, 1.556, 0.044),
        ("M05_L0_Under_L4", 144.0, 144.0, 1.734, 1.538, 0.046),
        ("M05_L0_Under_C",  180.0, 180.0, 1.736, 1.537, 0.052),
        ("M05_L0_Under_R4", 216.0, 216.0, 1.734, 1.538, 0.046),
        ("M05_L0_Under_R3", 248.0, 246.0, 1.730, 1.556, 0.044),
        ("M05_L0_Under_R2", 278.0, 276.0, 1.724, 1.594, 0.042),
        ("M05_L0_Under_R1", 304.0, 302.0, 1.718, 1.622, 0.036),
    ]
    for name, az_t, az_b, z_t, z_b, hw in l0_specs:
        build_undercut_strand(
            name=name,
            az_top=az_t,
            az_bot=az_b,
            z_top=z_t,
            z_bot=z_b,
            radial_top=0.0038,
            radial_bot=0.0025,
            half_width=hw,
            thickness=0.0032,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=BAND_UNDERCUT,
            suppress_all_outline=True,
            suppress_lateral_edges=True,
        )

    # ------------------------------------------------------------------
    # 2. LAYER 1 — HARMONIZED SLEEK OUTER UNDERCUT & TAPERED NAPE (13 flush strands on ONE surface!)
    #    Back strands suppress outlines under occiput overlap (t <= 0.56); side strands suppress
    #    under temple-sweep root (t <= 0.24), with suppress_lateral_edges=True everywhere!
    # ------------------------------------------------------------------
    l1_specs = [
        # (name, az_top, az_bot, z_top, z_bot, hw, suppress_until)
        ("M05_L1_Side_L1",  60.0,  62.0, 1.712, 1.616, 0.025, 0.24),
        ("M05_L1_Side_L2",  78.0,  80.0, 1.718, 1.600, 0.026, 0.24),
        ("M05_L1_Side_L3",  98.0, 100.0, 1.722, 1.576, 0.027, 0.34),
        ("M05_L1_Back_L3", 118.0, 120.0, 1.726, 1.554, 0.028, 0.54),
        ("M05_L1_Back_L2", 140.0, 140.0, 1.730, 1.540, 0.029, 0.56),
        ("M05_L1_Back_L1", 160.0, 160.0, 1.732, 1.538, 0.029, 0.56),
        ("M05_L1_Back_C",  180.0, 180.0, 1.732, 1.537, 0.030, 0.56),
        ("M05_L1_Back_R1", 200.0, 200.0, 1.732, 1.538, 0.029, 0.56),
        ("M05_L1_Back_R2", 220.0, 220.0, 1.730, 1.540, 0.029, 0.56),
        ("M05_L1_Back_R3", 242.0, 240.0, 1.726, 1.554, 0.028, 0.54),
        ("M05_L1_Side_R3", 262.0, 260.0, 1.722, 1.576, 0.027, 0.34),
        ("M05_L1_Side_R2", 282.0, 280.0, 1.718, 1.600, 0.026, 0.24),
        ("M05_L1_Side_R1", 300.0, 298.0, 1.712, 1.616, 0.025, 0.24),
    ]
    for name, az_t, az_b, z_t, z_b, hw, sup_t in l1_specs:
        build_undercut_strand(
            name=name,
            az_top=az_t,
            az_bot=az_b,
            z_top=z_t,
            z_bot=z_b,
            radial_top=0.0052,
            radial_bot=0.0032,
            half_width=hw,
            thickness=0.0034,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=BAND_UNDERCUT,
            suppress_all_outline=False,
            suppress_outline_until_t=sup_t,
            suppress_lateral_edges=True,
            taper_outline=0.04,
        )

    # Smooth crisp barber-tapered sideburns sealing the temple corner cleanly down to mid-cheek
    for side_sign, tag in ((1.0, "L"), (-1.0, "R")):
        sb_pts = [
            (man_skull_point(side_sign * 44.0, 1.694, 0.0044), 0.78, 0.0),
            (man_skull_point(side_sign * 52.0, 1.672, 0.0046), 0.94, 0.0),
            (man_skull_point(side_sign * 58.0, 1.648, 0.0042), 0.80, 0.0),
            (man_skull_point(side_sign * 61.0, 1.622, 0.0034), 0.44, 0.0),
            (man_skull_point(side_sign * 59.0, 1.602, 0.0025), 0.06, 0.0),
        ]
        add_continuous_lock(
            f"M05_L1_Sideburn_{tag}",
            [((p.x, p.y, p.z), r, t) for p, r, t in sb_pts],
            hair_col,
            hair_mat,
            uv_band=BAND_UNDERCUT,
            samples_per_seg=3,
            base_half_width=0.016,
            thickness=0.0034,
            taper_outline=0.0,
            root_outline_fade_t=0.18,
            suppress_lateral_edges=True,
            cap_tip=True,
        )

    # ------------------------------------------------------------------
    # 3. LAYER 3 — SOLID CROWN-TO-OCCIPUT VOLUME BED (9 flush locks, 100% outline-suppressed)
    #    Smooth flush rise from forehead hairline (no visor shelf!) filling the crown mass solidly
    #    so ZERO sky slivers ever peek under hero spikes from side or back views!
    # ------------------------------------------------------------------
    bed_specs = [
        ("M05_L3_Bed_L4",  0.078,  0.088,  0.078, 1.674, 1.744, 1.656, 0.026),
        ("M05_L3_Bed_L3",  0.058,  0.066,  0.058, 1.685, 1.766, 1.652, 0.028),
        ("M05_L3_Bed_L2",  0.039,  0.044,  0.039, 1.689, 1.778, 1.648, 0.030),
        ("M05_L3_Bed_L1",  0.019,  0.022,  0.019, 1.689, 1.786, 1.646, 0.031),
        ("M05_L3_Bed_C",   0.000,  0.000,  0.000, 1.684, 1.790, 1.644, 0.032),
        ("M05_L3_Bed_R1", -0.019, -0.022, -0.019, 1.689, 1.786, 1.646, 0.031),
        ("M05_L3_Bed_R2", -0.039, -0.044, -0.039, 1.689, 1.778, 1.648, 0.030),
        ("M05_L3_Bed_R3", -0.058, -0.066, -0.058, 1.685, 1.766, 1.652, 0.028),
        ("M05_L3_Bed_R4", -0.078, -0.088, -0.078, 1.674, 1.744, 1.656, 0.026),
    ]
    for name, xr, xm, xb, zr, zp, zrear, hw in bed_specs:
        p_root = front_skull_point(xr, zr, radial_offset=0.0024)
        # Smooth upward arch flush to upper forehead (zero visor lip!) rising into full crown mass
        p_fore = front_skull_point(xr * 1.02, zr + 0.032, radial_offset=0.0068)
        p_top_f = Vector((xm, -0.076 + abs(xm) * 0.36, zp - 0.014))
        p_top_c = Vector((xm * 0.96, -0.006 + abs(xm) * 0.18, zp))
        p_top_b = back_skull_point(xb * 0.96, (zp + zrear) * 0.50 + 0.014, radial_offset=0.009)
        p_rear = back_skull_point(xb, zrear, radial_offset=0.001)

        ctrl = [
            ((p_root.x, p_root.y, p_root.z), 0.72, 0.0),
            ((p_fore.x, p_fore.y, p_fore.z), 0.98, 0.0),
            ((p_top_f.x, p_top_f.y, p_top_f.z), 1.04, 0.0),
            ((p_top_c.x, p_top_c.y, p_top_c.z), 1.04, 0.0),
            ((p_top_b.x, p_top_b.y, p_top_b.z), 0.90, 0.0),
            ((p_rear.x, p_rear.y, p_rear.z), 0.28, 0.0),
        ]
        add_continuous_lock(
            name=name,
            ctrl_points=ctrl,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=BAND_MID,
            samples_per_seg=3,
            base_half_width=hw,
            thickness=0.0056,
            suppress_all_outline=True,
            suppress_lateral_edges=True,
            cap_tip=True,
            custom_out_hint=Vector((xm * 2.5, 0.0, 1.0)).normalized(),
        )

    # ------------------------------------------------------------------
    # 4. LAYER 4 — ICONIC HEDGEHOG.PNG CHUNKY WEDGE HERO QUIFF PEAKS
    #    Smooth flush forehead lift (zero visor lip!), chunky stylized anime triangles (wider sub-tip
    #    profile tapering to razor-crisp tips), seated snugly onto crown bed (zero sky slits!).
    # ------------------------------------------------------------------
    def make_quiff_lock(
        name: str,
        pts: list[tuple[tuple[float, float, float], float, float]],
        hw: float,
        th: float = 0.0060,
        uv_band: tuple[float, float] = BAND_QUIFF,
        out_hint: Vector | None = None,
        suppress_lat: bool = False,
        taper_ol: float = 0.0,
    ) -> None:
        add_continuous_lock(
            name=name,
            ctrl_points=pts,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=uv_band,
            samples_per_seg=4,
            base_half_width=hw,
            thickness=th,
            taper_outline=taper_ol,
            root_outline_fade_t=0.14,
            suppress_lateral_edges=suppress_lat,
            cap_tip=True,
            custom_out_hint=out_hint,
        )

    # 4A. Central Hero Flame Peak (z_tip = 1.807, smooth forehead curve + chunky Hedgehog wedge peak!)
    r_c = front_skull_point(0.000, 1.684, 0.0026)
    make_quiff_lock(
        "M05_L4_Quiff_CenterHero",
        [
            ((r_c.x, r_c.y, r_c.z), 0.44,  0.0),
            ((-0.002, -0.114, 1.718), 0.96, -2.0),
            ((-0.004, -0.095, 1.754), 1.02, -3.0),
            ((-0.007, -0.062, 1.789), 0.72, -2.0),
            ((-0.004, -0.032, 1.809), 0.34,  0.0),
            (( 0.005, -0.009, 1.819), 0.04,  0.0),
        ],
        hw=0.028,
        th=0.0066,
        out_hint=Vector((0.0, -0.72, 0.69)),
    )

    # 4B. Inner-Left Hero Wedge Peak (z_tip = 1.799, crisp V-notch separation from center peak!)
    r_il = front_skull_point(0.027, 1.690, 0.0026)
    make_quiff_lock(
        "M05_L4_Quiff_InnerL",
        [
            ((r_il.x, r_il.y, r_il.z), 0.44,  2.0),
            (( 0.036, -0.108, 1.720), 0.94,  4.0),
            (( 0.047, -0.088, 1.752), 0.96,  5.0),
            (( 0.046, -0.056, 1.780), 0.66,  4.0),
            (( 0.042, -0.032, 1.794), 0.32,  2.0),
            (( 0.038, -0.018, 1.799), 0.04,  0.0),
        ],
        hw=0.025,
        th=0.0062,
        out_hint=Vector((0.30, -0.68, 0.67)),
    )

    # 4C. Inner-Right Hero Wedge Peak (z_tip = 1.796, subtle natural asymmetry!)
    r_ir = front_skull_point(-0.027, 1.690, 0.0026)
    make_quiff_lock(
        "M05_L4_Quiff_InnerR",
        [
            ((r_ir.x, r_ir.y, r_ir.z), 0.44, -2.0),
            ((-0.037, -0.108, 1.720), 0.94, -4.0),
            ((-0.050, -0.086, 1.750), 0.94, -5.0),
            ((-0.048, -0.054, 1.778), 0.64, -4.0),
            ((-0.043, -0.030, 1.792), 0.30, -2.0),
            ((-0.038, -0.016, 1.796), 0.04,  0.0),
        ],
        hw=0.025,
        th=0.0062,
        out_hint=Vector((-0.30, -0.68, 0.67)),
    )

    # 4D. Upper-Left Angled Shoulder Wedge (z_tip = 1.786, chunky seated profile!)
    r_ml = front_skull_point(0.054, 1.688, 0.0026)
    make_quiff_lock(
        "M05_L4_Quiff_MidL",
        [
            ((r_ml.x, r_ml.y, r_ml.z), 0.46,  4.0),
            (( 0.070, -0.092, 1.716), 0.92,  6.0),
            (( 0.084, -0.066, 1.746), 0.92,  7.0),
            (( 0.082, -0.038, 1.770), 0.62,  5.0),
            (( 0.076, -0.016, 1.782), 0.30,  3.0),
            (( 0.070, -0.004, 1.786), 0.04,  0.0),
        ],
        hw=0.023,
        th=0.0058,
        out_hint=Vector((0.58, -0.52, 0.62)),
    )

    # 4E. Upper-Right Angled Shoulder Wedge (z_tip = 1.783)
    r_mr = front_skull_point(-0.054, 1.688, 0.0026)
    make_quiff_lock(
        "M05_L4_Quiff_MidR",
        [
            ((r_mr.x, r_mr.y, r_mr.z), 0.46, -4.0),
            ((-0.072, -0.092, 1.716), 0.92, -6.0),
            ((-0.086, -0.064, 1.744), 0.90, -7.0),
            ((-0.084, -0.036, 1.768), 0.60, -5.0),
            ((-0.078, -0.014, 1.780), 0.28, -3.0),
            ((-0.072, -0.002, 1.783), 0.04,  0.0),
        ],
        hw=0.023,
        th=0.0058,
        out_hint=Vector((-0.58, -0.52, 0.62)),
    )

    # 4F. Outer-Left Sleek Undercut-Overhang Crest (tightly seated on side crown — zero back sickle gap!)
    r_ol = front_skull_point(0.076, 1.678, 0.0028)
    make_quiff_lock(
        "M05_L4_Quiff_OuterL",
        [
            ((r_ol.x, r_ol.y, r_ol.z), 0.46,  4.0),
            (( 0.096, -0.062, 1.706), 0.90,  7.0),
            (( 0.109, -0.034, 1.732), 0.90,  8.0),
            (( 0.102, -0.008, 1.752), 0.60,  5.0),
            (( 0.090,  0.014, 1.762), 0.28,  2.0),
            (( 0.080,  0.026, 1.764), 0.04,  0.0),
        ],
        hw=0.022,
        th=0.0054,
        out_hint=Vector((0.80, -0.26, 0.54)),
    )

    # 4G. Outer-Right Sleek Undercut-Overhang Crest (tightly seated — zero back sickle gap!)
    r_or = front_skull_point(-0.076, 1.678, 0.0028)
    make_quiff_lock(
        "M05_L4_Quiff_OuterR",
        [
            ((r_or.x, r_or.y, r_or.z), 0.46, -4.0),
            ((-0.097, -0.062, 1.705), 0.90, -7.0),
            ((-0.110, -0.032, 1.730), 0.88, -8.0),
            ((-0.103, -0.006, 1.750), 0.58, -5.0),
            ((-0.091,  0.016, 1.760), 0.26, -2.0),
            ((-0.082,  0.028, 1.761), 0.04,  0.0),
        ],
        hw=0.022,
        th=0.0054,
        out_hint=Vector((-0.80, -0.26, 0.54)),
    )

    # ------------------------------------------------------------------
    # 5. LAYER 5 — FLUSH SIGNATURE FRONT ACCENT TUFT, TEMPLE BRIDGES & SEAMLESS HAIRLINE
    # ------------------------------------------------------------------
    # 5A. Iconic front-center sharp upward V-tuft seated FLUSH on CenterHero (matches Hedgehog.png!)
    make_quiff_lock(
        "M05_L5_FrontAccentTuft",
        [
            ((-0.004, -0.109, 1.716), 0.46,  0.0),
            ((-0.005, -0.106, 1.738), 0.86, -2.0),
            ((-0.004, -0.092, 1.762), 0.62, -2.0),
            ((-0.002, -0.074, 1.778), 0.28,  0.0),
            (( 0.000, -0.064, 1.786), 0.04,  0.0),
        ],
        hw=0.014,
        th=0.0044,
        out_hint=Vector((0.0, -0.78, 0.62)),
    )

    # 5B. Sleek temple-to-occiput sweep bridging the front quiff into the rear crown right above the undercut
    for side_sign, tag in ((1.0, "L"), (-1.0, "R")):
        make_quiff_lock(
            f"M05_L5_TempleSweep_{tag}",
            [
                (man_skull_point(side_sign * 48.0, 1.692, 0.0048), 0.56, side_sign * 4.0),
                (man_skull_point(side_sign * 68.0, 1.708, 0.0092), 0.92, side_sign * 5.0),
                (man_skull_point(side_sign * 90.0, 1.715, 0.0106), 0.92, side_sign * 5.0),
                (man_skull_point(side_sign * 112.0, 1.708, 0.0096), 0.66, side_sign * 3.0),
                (man_skull_point(side_sign * 132.0, 1.692, 0.0076), 0.28, side_sign * 2.0),
                (man_skull_point(side_sign * 144.0, 1.678, 0.0056), 0.04, 0.0),
            ],
            hw=0.020,
            th=0.0048,
            uv_band=BAND_QUIFF,
            suppress_lat=True,
        )

        # Overlap the horizontal boundary with a second, lower swept temple lock.
        make_quiff_lock(
            f"M05_L5_TempleBlend_{tag}",
            [(man_skull_point(side_sign * a, z, radius), w, side_sign * 3.0)
             for a, z, radius, w in [
                 (51, 1.675, 0.005, 0.32), (72, 1.685, 0.008, 0.93),
                 (94, 1.688, 0.009, 1.00), (117, 1.680, 0.009, 0.85),
                 (137, 1.662, 0.007, 0.45), (153, 1.636, 0.005, 0.04)]],
            hw=0.018, th=0.0038, uv_band=BAND_MID, suppress_lat=True,
        )

    # 5C. Seamless forehead hairline trim (uses BAND_QUIFF for clean light-dye tonal match!)
    for side_sign, tag in ((1.0, "L"), (-1.0, "R")):
        p0 = front_skull_point(side_sign * 0.002, 1.685, 0.0032)
        p1 = front_skull_point(side_sign * 0.026, 1.692, 0.0034)
        p2 = front_skull_point(side_sign * 0.054, 1.691, 0.0034)
        p3 = front_skull_point(side_sign * 0.077, 1.678, 0.0036)
        p4 = front_skull_point(side_sign * 0.088, 1.662, 0.0034)
        add_continuous_lock(
            f"M05_L5_HairlineTrim_{tag}",
            [
                ((p0.x, p0.y, p0.z), 0.44, 0.0),
                ((p1.x, p1.y, p1.z), 0.72, 0.0),
                ((p2.x, p2.y, p2.z), 0.76, 0.0),
                ((p3.x, p3.y, p3.z), 0.68, 0.0),
                ((p4.x, p4.y, p4.z), 0.16, 0.0),
            ],
            hair_col,
            hair_mat,
            uv_band=BAND_QUIFF,
            samples_per_seg=3,
            base_half_width=0.011,
            thickness=0.0030,
            taper_outline=0.28,
            root_outline_fade_t=0.15,
            suppress_lateral_edges=True,
            cap_tip=True,
            custom_out_hint=Vector((side_sign * 0.30, -0.92, 0.22)),
        )

    # Subtle center widow's-peak feather point
    p_vc0 = front_skull_point(0.0, 1.698, 0.0030)
    p_vc1 = front_skull_point(0.0, 1.688, 0.0036)
    p_vc2 = front_skull_point(0.0, 1.678, 0.0030)
    add_continuous_lock(
        "M05_L5_WidowPeak",
        [
            ((p_vc0.x, p_vc0.y, p_vc0.z), 0.64, 0.0),
            ((p_vc1.x, p_vc1.y, p_vc1.z), 0.56, 0.0),
            ((p_vc2.x, p_vc2.y, p_vc2.z), 0.06, 0.0),
        ],
        hair_col,
        hair_mat,
        uv_band=BAND_QUIFF,
        samples_per_seg=2,
        base_half_width=0.012,
        thickness=0.0030,
        taper_outline=0.25,
        root_outline_fade_t=0.20,
        suppress_lateral_edges=True,
        cap_tip=True,
    )

    # ------------------------------------------------------------------
    # 6. LAYER 6 — SWEPT-BACK CROWN CRESTS & SLEEK OCCIPUT LAYERING
    # ------------------------------------------------------------------
    # 6A. Upper-Crown Swept Back Peaks (cohesive textured rear-crown flow into occiput)
    upper_rear_specs = [
        ("M05_L6_CrownPeak_L2",  0.054,  0.072, 1.754, 1.774, 1.734, 0.040, 0.086, 0.022),
        ("M05_L6_CrownPeak_L1",  0.027,  0.036, 1.768, 1.790, 1.744, 0.044, 0.096, 0.024),
        ("M05_L6_CrownPeak_C",   0.000,  0.000, 1.774, 1.796, 1.748, 0.048, 0.102, 0.026),
        ("M05_L6_CrownPeak_R1", -0.027, -0.036, 1.768, 1.790, 1.744, 0.044, 0.096, 0.024),
        ("M05_L6_CrownPeak_R2", -0.054, -0.072, 1.754, 1.774, 1.734, 0.040, 0.086, 0.022),
    ]
    for name, xs, xt, zs, zp, zt, yp, yt, hw in upper_rear_specs:
        z_mid = (zp + zt) * 0.50 + 0.006
        y_mid = (yp + yt) * 0.50
        ctrl = [
            ((xs * 0.85, -0.034, zs), 0.68, 0.0),
            ((xs, 0.002, zp - 0.002), 1.02, 0.0),
            (((xs + xt) * 0.50, yp, zp), 0.96, 0.0),
            ((xt * 0.92, y_mid, z_mid), 0.58, 0.0),
            ((xt, yt, zt), 0.05, 0.0),
        ]
        out_h = Vector((xs * 3.0, 0.42, 0.90)).normalized()
        make_quiff_lock(
            name,
            ctrl,
            hw=hw,
            th=0.0052,
            uv_band=BAND_QUIFF,
            out_hint=out_h,
            suppress_lat=True,
            taper_ol=0.0,
        )

    # 6B. Sleek Harmonized Rear-Occiput Layering (blends crown smoothly into undercut nape!)
    occiput_specs = [
        ("M05_L6_Occiput_L3", 108.0, 1.732, 1.650, 0.022),
        ("M05_L6_Occiput_L2", 132.0, 1.744, 1.640, 0.024),
        ("M05_L6_Occiput_L1", 156.0, 1.752, 1.632, 0.025),
        ("M05_L6_Occiput_C",  180.0, 1.754, 1.628, 0.026),
        ("M05_L6_Occiput_R1", 204.0, 1.752, 1.632, 0.025),
        ("M05_L6_Occiput_R2", 228.0, 1.744, 1.640, 0.024),
        ("M05_L6_Occiput_R3", 252.0, 1.732, 1.650, 0.022),
    ]
    for name, az, z_start, z_tip, hw in occiput_specs:
        s_stops = [0.00, 0.25, 0.55, 0.82, 1.00]
        w_stops = [0.76, 1.02, 0.94, 0.52, 0.06]
        r_stops = [0.0092, 0.0104, 0.0085, 0.0040, 0.0015]
        ctrl = []
        for s, w, rad in zip(s_stops, w_stops, r_stops):
            z = z_start + (z_tip - z_start) * s
            p = man_skull_point(az, z, radial_offset=rad)
            ctrl.append(((p.x, p.y, p.z), w, 0.0))
        add_continuous_lock(
            name=name,
            ctrl_points=ctrl,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=BAND_MID,
            samples_per_seg=3,
            base_half_width=hw,
            thickness=0.0040,
            taper_outline=0.85,
            root_outline_fade_t=0.25,
            suppress_lateral_edges=True,
            cap_tip=True,
        )

    bpy.ops.wm.save_mainfile()
    print(f"M05_V5_BUILT objects={len(hair_col.objects)} atlas={atlas_path}")


if __name__ == "__main__":
    build_m05()
