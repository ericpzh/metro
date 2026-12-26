"""Author Phase 1 male hairstyle M06 (Wolf cut — v2 cohesive layered anime sculpt, F01 v9.2 standard).

Reference target:
  .preview/genshin-human-ref/hairstyles/manekin/Wildpeak Echoes Short Hair (Manekin).png

v2 Refinements:
- Eliminates InnerScalpCore rear-rim poke-through (tightly follows MAN skull occiput/nape curve).
- Replaces overly splayed/spindly lower tips with broad, cohesive, softly layered wolf-cut feathers:
  - Harmonized 3-tier back/side cascade (7 Tier 1 nape seam-seal + 6 Tier 2 mid wolf layers +
    9 Tier 3 harmonized outer crown/upper shag strands) with gentler, unified outward feather kicks.
  - Tapered shaggy mullet-lite nape ends cleanly at z=1.482..1.504 (clearing burgundy-sand collar
    at z=1.46 backMaxY=0.058 cleanly with ~22 mm margin during Medium walk).
  - Cohesive cheek-jaw face frame (sealing ear/cheek gap) + clean 2-step diagonal side wolf feathers
    (NO stiff protruding horizontal ear wings).
  - Sleeker signature Wildpeak sweeping bangs (all rooted cleanly on the smooth crown dome with zero
    root step and zero forehead air tunnel).
- Honey-blonde back-crown striping prevention:
  - Outer Tier 3 harmonized on ONE smooth crown dome with `suppress_side_edge_outline_until_t=0.72`.
  - Inner Tiers 1 & 2 fully outline-suppressed above `s=0.78` (matching F01 v9.2).
  - All ribbon undersides (`k>=4`) and `M06_InnerScalpCore` 100% outline-suppressed.
- Target poly budget: ~10,000-11,500 tris, 0 warnings.

Run via:
  npm run blender:exec -- blender/anime-people/hair/M06.blend --script blender/anime-people/hair/build_m06.py
"""

from __future__ import annotations

import math
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "M06_hair_atlas.png"

# Canonical MAN head dome center and harmonized outer hair dome radii (apex z = 1.7845)
MAN_DOME_CENTER = Vector((0.0, 0.0, 1.6620))
MAN_RX_HAIR = 0.1240
MAN_RY_HAIR_FRONT = 0.1275
MAN_RY_HAIR_BACK = 0.1295
MAN_RZ_HAIR = 0.1225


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


def generate_m06_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas tailored for M06 Wolf Cut.

    Five vertical bands:
      [0.00..0.14] Inner scalp core (soft root shading, zero harsh stripes)
      [0.14..0.38] Tier 1 inner/nape seam-seal strands
      [0.38..0.62] Tier 2 mid wolf-cut layered strands
      [0.62..0.84] Tier 3 outer sculpted wolf-cut strands (bold anime ink + wavy crown highlight)
      [0.84..1.00] Feathered bangs & face-framing cheek locks (luminous brow halo + sharp ink tips)
    """
    pixels = [0.0] * (size * size * 4)

    b0_end = int(size * 0.14)
    b1_end = int(size * 0.38)
    b2_end = int(size * 0.62)
    b3_end = int(size * 0.84)

    def eval_strand_pixel(
        u_local: float,
        v_top: float,
        base_tone: float,
        halo_amp: float,
        edge_ink_strength: float,
        border_width: float,
        inner_line_strength: float,
        curve_dir: float,
        halo_v_center: float = 0.32,
        mid_halo_v: float = 0.66,
    ) -> float:
        root_ao = (1.0 - smoothstep(0.0, 0.09, v_top)) * 0.10
        tip_grad = smoothstep(0.80, 1.0, v_top) * 0.055
        tone = base_tone - root_ao - tip_grad

        # Silky longitudinal sub-strand ribbing from crown through feathered tips
        sub_rib = 0.028 * math.cos(
            (u_local - 0.5) * math.pi * 6.0 + curve_dir * 0.50 * math.sin(v_top * math.pi * 1.4)
        )
        tone += sub_rib

        # Wavy anime angel-ring specular highlight band (matches Genshin soft zig-zag highlight)
        halo_u_mask = 1.0 - smoothstep(0.26, 0.46, abs(u_local - 0.50))
        wave_v = (
            0.018 * math.sin((u_local - 0.5) * math.pi * 3.0)
            + 0.010 * math.cos((u_local - 0.5) * math.pi * 5.0)
        )
        halo_crown = math.exp(-(((v_top - (halo_v_center + wave_v)) / 0.050) ** 2))
        halo_mid = math.exp(-(((v_top - (mid_halo_v + wave_v * 0.7)) / 0.072) ** 2)) * 0.52
        tone += halo_amp * (halo_crown + halo_mid) * halo_u_mask

        # Crisp edge bevel
        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.025, 0.16, edge_dist)) * 0.064

        # Stylized anime ink edge border (smoothly faded near crown apex so crown stays clean in Honey blonde)
        root_ink_fade = smoothstep(0.06, 0.22, v_top)
        bw = border_width * (1.0 - 0.16 * smoothstep(0.84, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.48, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

        # Two delicate interior strand dividers with soft break across the bright highlight ring
        ink = edge_ink
        for u0, amp, freq, phase, lw0, str_mult in (
            (0.36, 0.036, 1.3, 0.25, 0.0078, 1.00),
            (0.66, 0.033, 1.5, 1.40, 0.0068, 0.76),
        ):
            if 0.14 <= v_top <= 0.94:
                t_seg = (v_top - 0.14) / 0.80
                u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                d_line = abs(u_local - u_curve)
                lw = lw0 * (1.0 - 0.22 * smoothstep(0.75, 1.0, t_seg))
                taper = smoothstep(0.0, 0.14, t_seg) * (1.0 - smoothstep(0.86, 1.0, t_seg))
                halo_break = 1.0 - 0.68 * halo_crown
                ink = max(
                    ink,
                    (1.0 - smoothstep(lw * 0.40, lw * 1.15, d_line))
                    * inner_line_strength
                    * str_mult
                    * taper
                    * halo_break,
                )

        # Crisp anime ink point at feathered tips
        if v_top > 0.945:
            ink = max(ink, smoothstep(0.945, 0.992, v_top) * 0.82)

        return tone * (1.0 - ink) + 0.048 * ink

    for py in range(size):
        v_bl = (py + 0.5) / size
        v_top = 1.0 - v_bl
        row_off = py * size * 4

        for px in range(size):
            if px < b0_end:
                u0 = (px + 0.5) / max(1, b0_end)
                part_crease = 0.09 * math.exp(-(((u0 - 0.50) / 0.11) ** 2)) * (1.0 - smoothstep(0.18, 0.48, v_top))
                final_tone = 0.61 - 0.05 * v_top - part_crease
            elif px < b1_end:
                u_l = (px - b0_end + 0.5) / max(1, b1_end - b0_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.63,
                    halo_amp=0.14,
                    edge_ink_strength=0.64,
                    border_width=0.019,
                    inner_line_strength=0.34,
                    curve_dir=1.0,
                    halo_v_center=0.32,
                    mid_halo_v=0.68,
                )
            elif px < b2_end:
                u_l = (px - b1_end + 0.5) / max(1, b2_end - b1_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.69,
                    halo_amp=0.19,
                    edge_ink_strength=0.76,
                    border_width=0.021,
                    inner_line_strength=0.44,
                    curve_dir=-1.0,
                    halo_v_center=0.33,
                    mid_halo_v=0.66,
                )
            elif px < b3_end:
                u_l = (px - b2_end + 0.5) / max(1, b3_end - b2_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.72,
                    halo_amp=0.22,
                    edge_ink_strength=0.86,
                    border_width=0.022,
                    inner_line_strength=0.50,
                    curve_dir=1.0,
                    halo_v_center=0.34,
                    mid_halo_v=0.66,
                )
            else:
                u_l = (px - b3_end + 0.5) / max(1, size - b3_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.73,
                    halo_amp=0.23,
                    edge_ink_strength=0.88,
                    border_width=0.023,
                    inner_line_strength=0.48,
                    curve_dir=-1.0,
                    halo_v_center=0.40,
                    mid_halo_v=0.72,
                )

            r, g, b, a = tone_to_srgb_hair(final_tone)
            idx = row_off + px * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

    old_img = bpy.data.images.get("M06_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("M06_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


def enforce_man_collar_clearance(p: Vector, is_front_lock: bool = False) -> Vector:
    """Gentle smooth clearance around MAN neck & burgundy-sand collar (z=1.46 backMaxY=0.058)."""
    out = p.copy()

    if not is_front_lock:
        if out.z < 1.54:
            t_drop = smoothstep(1.54, 1.46, out.z)
            # Clear back collar cleanly (0.058 at z=1.46 -> keep nape hair >= 0.080..0.090)
            min_back_y = 0.058 + 0.030 * t_drop
            if out.y > 0.01 and out.y < min_back_y and abs(out.x) < 0.090:
                w = smoothstep(0.01, 0.04, out.y) * (1.0 - smoothstep(0.060, 0.090, abs(out.x)))
                out.y += (min_back_y - out.y) * w
            # Clear side neck/collar
            r_xy = math.hypot(out.x, out.y)
            min_r = 0.060 + 0.022 * t_drop
            if r_xy > 1e-4 and r_xy < min_r:
                scale = min_r / r_xy
                out.x *= scale
                out.y *= scale
    else:
        if out.z < 1.52:
            r_xy = math.hypot(out.x, out.y)
            min_r = 0.058 + 0.012 * smoothstep(1.52, 1.46, out.z)
            if r_xy > 1e-4 and r_xy < min_r:
                scale = min_r / r_xy
                out.x *= scale
                out.y *= scale

    return out


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact skull-hugging inner core for canonical MAN head (OutlineTaper=1.0, zero back/forehead poke)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 24
    segs_v = 9
    cx, cy, cz = MAN_DOME_CENTER.x, MAN_DOME_CENTER.y, MAN_DOME_CENTER.z
    # Tightly hugs MAN skull (~2 mm outside skull, safely INSIDE all hair strands!)
    rx_core = 0.1165
    ry_core = 0.1215
    rz_core = 0.1152  # apex = 1.7772

    grid = []
    for iv in range(segs_v + 1):
        t = iv / segs_v
        row = []
        for iu in range(segs_u + 1):
            u_c = iu / segs_u
            ang_front = (u_c - 0.5) * 2.0 * math.pi
            az = ang_front % (2.0 * math.pi)
            abs_front = abs(ang_front)
            side_w = smoothstep(math.radians(26.0), math.radians(78.0), abs_front)
            back_w = smoothstep(math.radians(78.0), math.radians(135.0), abs_front)

            # Stops cleanly high above forehead brow (phi=46 deg -> z≈1.742) and wraps cleanly around
            # upper occiput in back (phi=104 deg -> z≈1.634), tucked well inside Tier 1!
            max_phi = (
                math.radians(46.0) * (1.0 - side_w)
                + math.radians(84.0) * side_w * (1.0 - back_w)
                + math.radians(102.0) * back_w
            )
            phi = t * max_phi
            sin_p = math.sin(phi)
            cos_p = math.cos(phi)

            # Smooth inward radial taper near bottom rim of core so it NEVER peeks through back hair
            rim_tuck = 1.0 - 0.08 * smoothstep(0.68, 1.0, t)
            x = cx + math.sin(az) * rx_core * sin_p * rim_tuck
            y = cy - math.cos(az) * ry_core * sin_p * rim_tuck
            z = cz + rz_core * cos_p
            row.append(bm.verts.new(Vector((x, y, z))))
        grid.append(row)

    for iv in range(segs_v):
        for iu in range(segs_u):
            f = bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            u0 = 0.01 + (iu / segs_u) * 0.12
            u1 = 0.01 + ((iu + 1) / segs_u) * 0.12
            v0 = 1.0 - (iv / segs_v)
            v1 = 1.0 - ((iv + 1) / segs_v)
            for loop, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                loop[uv_layer].uv = uv
                # OutlineTaper = 1.0 -> v_blender = 0.0 (100% outline suppressed!)
                loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("M06_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("M06_InnerScalpCore", mesh)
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
    uv_band: tuple[float, float] = (0.625, 0.835),
    samples_per_seg: int = 3,
    base_half_width: float = 0.030,
    thickness: float = 0.0052,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.16,
    suppress_outline_until_t: float = 0.0,
    suppress_side_edge_outline_until_t: float = 0.0,
    head_center_xy: tuple[float, float] = (0.0, 0.0),
    tip_thin_mult: float = 0.72,
    crown_clamp_offset: float = 0.0,
) -> bpy.types.Object:
    """Build a solid, twist-free continuous crown-to-tip sculpted anime hair strand for canonical MAN."""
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

    dome_center = MAN_DOME_CENTER
    rx_c = MAN_RX_HAIR + crown_clamp_offset
    ry_c_front = MAN_RY_HAIR_FRONT + crown_clamp_offset
    ry_c_back = MAN_RY_HAIR_BACK + crown_clamp_offset
    rz_c = MAN_RZ_HAIR + crown_clamp_offset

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
        tip_t = smoothstep(0.74, 1.0, t_along)
        th_scale = (1.0 - tip_t) + tip_thin_mult * tip_t
        th = thickness * (0.30 + 0.70 * min(1.12, r_val)) * th_scale

        ring = []
        dome_wrap = smoothstep(1.64, 1.75, co.z)
        for px, py, _ua in prof:
            d_lat = px * w
            sag = (d_lat * d_lat) / (2.0 * 0.124) * dome_wrap
            v_co = co + x_ax * d_lat + out_ax * (py * th - sag)

            # Smooth radial ellipsoid clamp across upper crown (z > 1.675) so crown is ONE seamless dome
            if v_co.z > 1.675:
                cw = smoothstep(1.675, 1.755, v_co.z)
                ry_cur = ry_c_front if v_co.y < 0.0 else ry_c_back
                dx = (v_co.x - dome_center.x) / rx_c
                dy = (v_co.y - dome_center.y) / ry_cur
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
        if suppress_until > 0.0:
            if t_v <= suppress_until:
                return 1.0
            ramp = smoothstep(suppress_until, min(0.96, suppress_until + 0.14), t_v)
            base_t = 1.0 * (1.0 - ramp) + taper_outline * ramp
        else:
            root_fade = (1.0 - smoothstep(0.0, root_outline_fade_t, t_v)) * 0.88
            base_t = taper_outline + (1.0 - taper_outline) * root_fade
        tip_fade = smoothstep(0.92, 1.0, t_v) * 0.30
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


def wolf_cascade_point(
    az_deg: float,
    s: float,
    tier_idx: int,
    z_bottom: float,
    az_drift_deg: float = 0.0,
    wave_az_deg: float = 0.0,
    wave_phase: float = 0.0,
    whorl_x: float = 0.002,
    whorl_y: float = 0.014,
    tip_flare: float = 0.008,
    nape_tuck: float = 0.022,
    side_taper_in: float = 0.0,
) -> Vector:
    """Evaluate a continuous, cohesive crown-to-nape wolf-cut spine point for canonical MAN head."""
    cx, cy, cz = MAN_DOME_CENTER.x, MAN_DOME_CENTER.y, MAN_DOME_CENTER.z
    # Clean radial tier separation on upper crown so inner tiers NEVER poke through outer T3 seams!
    tier_crown_r = (tier_idx - 2) * 0.0024
    tier_fall_r = (tier_idx - 2) * 0.0028

    layer_r = tier_crown_r * (1.0 - smoothstep(0.45, 0.85, s)) + tier_fall_r * smoothstep(0.45, 0.85, s)

    fall_k = smoothstep(0.35, 1.0, s)
    az_cur_deg = (
        az_deg
        + az_drift_deg * smoothstep(0.14, 0.94, s)
        + wave_az_deg * math.sin(fall_k * math.pi * 1.3 + wave_phase) * smoothstep(0.32, 0.96, s)
    )
    az = math.radians(az_cur_deg)

    rx = MAN_RX_HAIR - 0.0045 + layer_r
    ry = MAN_RY_HAIR_BACK - 0.0045 + layer_r
    rz = MAN_RZ_HAIR - 0.0045 + tier_crown_r * 0.5

    if s <= 0.50:
        u = s / 0.50
        phi = u * math.radians(94.0)
        sin_p = math.sin(phi)
        cos_p = math.cos(phi)
        root_blend = smoothstep(0.0, 0.34, u)
        x_d = cx + math.sin(az) * rx * sin_p
        y_d = cy - math.cos(az) * ry * sin_p
        z_d = cz + rz * cos_p
        x = whorl_x * (1.0 - root_blend) + x_d * root_blend
        y = whorl_y * (1.0 - root_blend) + y_d * root_blend
        z = (cz + rz) * (1.0 - root_blend) + z_d * root_blend
        return Vector((x, y, z))

    u_fall = (s - 0.50) / 0.50
    phi_j = math.radians(94.0)
    z_join = cz + rz * math.cos(phi_j)
    rx_join = rx * math.sin(phi_j)
    ry_join = ry * math.sin(phi_j)

    z = z_join * (1.0 - u_fall) + z_bottom * u_fall

    # Gentle natural wolf-cut S-taper along occiput/nape + subtle cohesive feather kick at tips
    inward_hug = nape_tuck * math.sin(clamp01(u_fall * 1.10) * math.pi * 0.72)
    feather_kick = (tip_flare + 0.006 * abs(math.sin(az))) * (smoothstep(0.48, 1.0, u_fall) ** 1.65)
    taper_side = side_taper_in * smoothstep(0.18, 0.92, u_fall)

    rx_cur = rx_join - inward_hug * 0.72 - taper_side + feather_kick * 0.95
    ry_cur = ry_join - inward_hug * 1.02 + feather_kick * 0.85

    x = cx + math.sin(az) * rx_cur
    y = cy - math.cos(az) * ry_cur

    p = Vector((x, y, z))
    return enforce_man_collar_clearance(p, is_front_lock=False)


def build_wolf_cascade_lock(
    name: str,
    az_deg: float,
    tier_idx: int,
    z_bottom: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.032,
    thickness: float = 0.0052,
    az_drift_deg: float = 0.0,
    wave_az_deg: float = 2.5,
    wave_phase: float = 0.0,
    whorl_x: float = 0.002,
    whorl_y: float = 0.014,
    tip_flare: float = 0.008,
    nape_tuck: float = 0.022,
    side_taper_in: float = 0.0,
    is_outer: bool = False,
    fuller_lower: bool = False,
) -> bpy.types.Object:
    """Create one continuous crown-to-nape/shag wolf-cut strand."""
    s_stops = [0.00, 0.10, 0.22, 0.36, 0.50, 0.64, 0.78, 0.88, 0.95, 1.00]
    if fuller_lower:
        # Cohesive broad-feathered nape profile (stays lush & gap-free down to s=0.84, then soft V-point)
        w_profile = [0.40, 0.80, 1.00, 1.06, 1.06, 1.02, 0.86, 0.51, 0.19, 0.04]
    else:
        w_profile = [0.38, 0.78, 1.00, 1.06, 1.04, 0.97, 0.74, 0.40, 0.16, 0.04]
    # Offset the three feather tiers so the ends fall in irregular groups.
    z_bottom += 0.012 * math.sin(math.radians(az_deg * 5 + 43 * tier_idx))
    az_drift_deg += (3.5 - 1.2 * tier_idx) * math.sin(math.radians(az_deg * 3))
    tilt_base = 1.8 if az_deg < 180.0 else (-1.8 if az_deg > 180.0 else 0.0)
    tilts = [0.0, tilt_base * 0.3, tilt_base * 0.7, tilt_base, tilt_base, tilt_base * 0.8, tilt_base * 0.5, tilt_base * 0.3, 0.0, 0.0]

    ctrl = []
    for s, w, tilt in zip(s_stops, w_profile, tilts):
        p = wolf_cascade_point(
            az_deg=az_deg,
            s=s,
            tier_idx=tier_idx,
            z_bottom=z_bottom,
            az_drift_deg=az_drift_deg,
            wave_az_deg=wave_az_deg,
            wave_phase=wave_phase,
            whorl_x=whorl_x,
            whorl_y=whorl_y,
            tip_flare=tip_flare,
            nape_tuck=nape_tuck,
            side_taper_in=side_taper_in,
        )
        ctrl.append(((p.x, p.y, p.z), w, tilt))

    if is_outer:
        suppress_t = 0.0
        side_edge_sup = 0.74
        eff_taper = 0.0
        root_fade = 0.18
        clamp_off = 0.0
    elif tier_idx == 1:
        suppress_t = 0.78
        side_edge_sup = 0.84
        eff_taper = 0.04
        root_fade = 0.24
        clamp_off = -0.0024
    else:
        suppress_t = 0.78
        side_edge_sup = 0.84
        eff_taper = 0.04
        root_fade = 0.24
        clamp_off = -0.0046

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
        suppress_side_edge_outline_until_t=side_edge_sup,
        crown_clamp_offset=clamp_off,
    )


def build_m06() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_m06_ink_atlas(ATLAS_PATH, size=2048)

    import sys
    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_INNER = (0.145, 0.375)
    BAND_MID   = (0.385, 0.615)
    BAND_OUTER = (0.625, 0.835)
    BAND_BANG  = (0.845, 0.995)

    # ------------------------------------------------------------------
    # 0. COMPACT HIDDEN INNER SCALP CORE (OutlineTaper = 1.0, ZERO POKE-THROUGH)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # TIER 1 — COHESIVE SEAM-SEAL & TAPERED SHAGGY MULLET-LITE NAPE (7 broad strands)
    # Clears burgundy-sand collar cleanly (z=1.482..1.504 vs collar z=1.46) with soft,
    # cohesive wolf-cut nape feathers framing the neck (no spiky gaps!).
    # ------------------------------------------------------------------
    tier1_specs = [
        # (name, az, z_bot, hw, drift, waz, ph, flare, tuck, side_in)
        ("M06_T1_NapeC",    180.0, 1.482, 0.062,  0.0,  2.0, 0.2, 0.010, 0.026, 0.000),
        ("M06_T1_NapeL1",   156.0, 1.486, 0.056, -1.5, -2.5, 0.7, 0.012, 0.025, 0.006),
        ("M06_T1_NapeR1",   204.0, 1.488, 0.056,  1.5,  2.5, 1.1, 0.011, 0.025, 0.006),
        ("M06_T1_NapeL2",   132.0, 1.494, 0.050, -3.0, -2.5, 1.5, 0.014, 0.024, 0.014),
        ("M06_T1_NapeR2",   228.0, 1.496, 0.050,  3.0,  2.5, 1.9, 0.013, 0.024, 0.014),
        ("M06_T1_NeckL",    110.0, 1.500, 0.042, -4.0, -2.0, 0.5, 0.014, 0.024, 0.018),
        ("M06_T1_NeckR",    250.0, 1.502, 0.042,  4.0,  2.0, 0.9, 0.013, 0.024, 0.018),
    ]
    for name, az, zb, hw, drift, waz, ph, flare, tuck, s_in in tier1_specs:
        build_wolf_cascade_lock(
            name=name, az_deg=az, tier_idx=0, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0040,
            az_drift_deg=drift, wave_az_deg=waz, wave_phase=ph,
            whorl_x=0.002, whorl_y=0.016,
            tip_flare=flare, nape_tuck=tuck, side_taper_in=s_in,
            is_outer=False, fuller_lower=True,
        )

    # ------------------------------------------------------------------
    # TIER 2 — MID-LENGTH COHESIVE WOLF LAYERS (6 broad strands, z=1.514..1.538)
    # Softly stepped over Tier 1 with unified gentle feathering (no spiky tangles).
    # ------------------------------------------------------------------
    tier2_specs = [
        ("M06_T2_MidL1",    164.0, 1.514, 0.046, -1.0,  2.5, 0.4, 0.012, 0.018, 0.002),
        ("M06_T2_MidR1",    196.0, 1.518, 0.046,  1.0, -2.5, 0.8, 0.011, 0.018, 0.002),
        ("M06_T2_MidL2",    138.0, 1.522, 0.042, -2.0, -2.5, 1.2, 0.014, 0.016, 0.006),
        ("M06_T2_MidR2",    222.0, 1.524, 0.042,  2.0,  2.5, 1.6, 0.013, 0.016, 0.006),
        ("M06_T2_SideL",    112.0, 1.528, 0.038, -2.5, -2.0, 0.6, 0.016, 0.014, 0.006),
        ("M06_T2_SideR",    248.0, 1.532, 0.038,  2.5,  2.0, 1.0, 0.015, 0.014, 0.006),
    ]
    for name, az, zb, hw, drift, waz, ph, flare, tuck, s_in in tier2_specs:
        build_wolf_cascade_lock(
            name=name, az_deg=az, tier_idx=1, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_MID,
            half_width=hw, thickness=0.0043,
            az_drift_deg=drift, wave_az_deg=waz, wave_phase=ph,
            whorl_x=0.002, whorl_y=0.012,
            tip_flare=flare, nape_tuck=tuck, side_taper_in=s_in,
            is_outer=False, fuller_lower=True,
        )

    # ------------------------------------------------------------------
    # TIER 3 — HARMONIZED OUTER CROWN & UPPER FEATHERED WOLF SHAG (9 cohesive strands)
    # Harmonized on ONE smooth outer crown dome with side-edge outline suppression above s=0.72
    # so Honey-blonde back-crown stays 100% stripe-free while layered tips show bold ink!
    # ------------------------------------------------------------------
    tier3_specs = [
        ("M06_T3_CrownC",    180.0, 1.546, 0.040,  1.0,  2.5, 0.5, 0.013, 0.012, 0.000),
        ("M06_T3_CrownL1",   160.0, 1.552, 0.038, -1.0, -2.5, 0.9, 0.014, 0.012, 0.000),
        ("M06_T3_CrownR1",   200.0, 1.556, 0.038,  1.0,  2.5, 1.3, 0.013, 0.012, 0.000),
        ("M06_T3_CrownL2",   138.0, 1.558, 0.036, -2.0, -3.0, 1.7, 0.015, 0.010, 0.002),
        ("M06_T3_CrownR2",   222.0, 1.562, 0.036,  2.0,  3.0, 2.0, 0.014, 0.010, 0.002),
        ("M06_T3_SideL1",    116.0, 1.554, 0.034, -2.0, -2.5, 0.6, 0.016, 0.008, 0.000),
        ("M06_T3_SideR1",    244.0, 1.558, 0.034,  2.0,  2.5, 1.0, 0.015, 0.008, 0.000),
        ("M06_T3_SideL2",     96.0, 1.564, 0.031,  1.5, -2.0, 1.2, 0.015, 0.006, -0.002),
        ("M06_T3_SideR2",    264.0, 1.568, 0.031, -1.5,  2.0, 1.6, 0.014, 0.006, -0.002),
    ]
    for name, az, zb, hw, drift, waz, ph, flare, tuck, s_in in tier3_specs:
        build_wolf_cascade_lock(
            name=name, az_deg=az, tier_idx=2, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_OUTER,
            half_width=hw, thickness=0.0052,
            az_drift_deg=drift, wave_az_deg=waz, wave_phase=ph,
            whorl_x=0.002, whorl_y=0.008,
            tip_flare=flare, nape_tuck=tuck, side_taper_in=s_in,
            is_outer=True, fuller_lower=False,
        )

    # ------------------------------------------------------------------
    # LAYER 6 — COHESIVE CHEEK-JAW FRAME & SOFT 2-STEP SIDE WOLF FEATHERS
    # Explicit convex mid-crown arches (staying cleanly outside InnerScalpCore!).
    # Seals cheek/ear gap smoothly; ZERO stiff protruding horizontal wings!
    # ------------------------------------------------------------------
    def clear_front(
        pts: list[tuple[tuple[float, float, float], float, float]]
    ) -> list[tuple[tuple[float, float, float], float, float]]:
        out = []
        for (x, y, z), r, tilt in pts:
            p = enforce_man_collar_clearance(Vector((x, y, z)), is_front_lock=True)
            out.append(((p.x, p.y, p.z), r, tilt))
        return out

    # 6A. Inner cheek-to-jaw hugging locks (curve smoothly INWARD along jaw toward chin/neck, matching ref!)
    cheek_jaw_l = clear_front([
        (( 0.004, -0.014, 1.780), 0.38,  0.0),
        (( 0.048, -0.026, 1.766), 0.90,  3.0),
        (( 0.088, -0.036, 1.734), 1.04,  5.0),   # Convex mid-crown arch
        (( 0.114, -0.044, 1.682), 1.06,  6.0),
        (( 0.116, -0.054, 1.616), 0.98,  4.0),
        (( 0.100, -0.064, 1.556), 0.78, -4.0),
        (( 0.074, -0.062, 1.514), 0.40, -10.0),
        (( 0.052, -0.056, 1.494), 0.05, -14.0),
    ])
    cheek_jaw_r = clear_front([
        ((-0.004, -0.014, 1.780), 0.38,  0.0),
        ((-0.048, -0.026, 1.766), 0.90, -3.0),
        ((-0.088, -0.036, 1.734), 1.04, -5.0),
        ((-0.114, -0.044, 1.682), 1.06, -6.0),
        ((-0.116, -0.054, 1.616), 0.98, -4.0),
        ((-0.098, -0.064, 1.554), 0.78,  4.0),
        ((-0.072, -0.062, 1.512), 0.40,  10.0),
        ((-0.050, -0.056, 1.492), 0.05,  14.0),
    ])
    add_continuous_lock(
        "M06_L6_CheekJaw_L", cheek_jaw_l, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=3, base_half_width=0.028, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.56,
    )
    add_continuous_lock(
        "M06_L6_CheekJaw_R", cheek_jaw_r, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=3, base_half_width=0.028, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.56,
    )

    # 6B. Mid-side cohesive cascading wolf feather locks (seals ear/cheek, gentle diagonal outward flip!)
    side_feather_l = clear_front([
        (( 0.004, -0.002, 1.780), 0.38,  0.0),
        (( 0.052, -0.008, 1.766), 0.92,  3.0),
        (( 0.094, -0.016, 1.732), 1.06,  4.0),
        (( 0.119, -0.022, 1.676), 1.06,  4.0),
        (( 0.123, -0.028, 1.612), 0.96,  2.0),
        (( 0.121, -0.024, 1.558), 0.72,  4.0),
        (( 0.128, -0.018, 1.528), 0.36,  10.0),
        (( 0.138, -0.012, 1.512), 0.05,  14.0),
    ])
    side_feather_r = clear_front([
        ((-0.004, -0.002, 1.780), 0.38,  0.0),
        ((-0.052, -0.008, 1.766), 0.92, -3.0),
        ((-0.094, -0.016, 1.732), 1.06, -4.0),
        ((-0.119, -0.022, 1.676), 1.06, -4.0),
        ((-0.123, -0.028, 1.612), 0.96, -2.0),
        ((-0.121, -0.024, 1.560), 0.72, -4.0),
        ((-0.127, -0.018, 1.530), 0.36, -10.0),
        ((-0.135, -0.012, 1.514), 0.05, -14.0),
    ])
    add_continuous_lock(
        "M06_L6_SideFeather_L", side_feather_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.029, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.60,
    )
    add_continuous_lock(
        "M06_L6_SideFeather_R", side_feather_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.029, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.60,
    )

    # 6C. Upper staggered side wolf-cut layer (subtle stepped feather mid-cheek, matching ref!)
    side_step_l = clear_front([
        (( 0.005,  0.004, 1.780), 0.36,  0.0),
        (( 0.056,  0.004, 1.764), 0.88,  2.0),
        (( 0.098,  0.002, 1.728), 1.02,  3.0),
        (( 0.122,  0.000, 1.672), 1.00,  3.0),
        (( 0.126,  0.002, 1.612), 0.86,  4.0),
        (( 0.134,  0.006, 1.566), 0.48,  8.0),
        (( 0.142,  0.012, 1.544), 0.05,  12.0),
    ])
    side_step_r = clear_front([
        ((-0.005,  0.004, 1.780), 0.36,  0.0),
        ((-0.056,  0.004, 1.764), 0.88, -2.0),
        ((-0.098,  0.002, 1.728), 1.02, -3.0),
        ((-0.122,  0.000, 1.672), 1.00, -3.0),
        ((-0.125,  0.002, 1.616), 0.84, -4.0),
        ((-0.132,  0.006, 1.572), 0.46, -8.0),
        ((-0.138,  0.012, 1.550), 0.05, -12.0),
    ])
    add_continuous_lock(
        "M06_L6_SideStep_L", side_step_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.026, thickness=0.0050,
        taper_outline=0.0, root_outline_fade_t=0.18, suppress_side_edge_outline_until_t=0.62,
    )
    add_continuous_lock(
        "M06_L6_SideStep_R", side_step_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.026, thickness=0.0050,
        taper_outline=0.0, root_outline_fade_t=0.18, suppress_side_edge_outline_until_t=0.62,
    )

    # ------------------------------------------------------------------
    # LAYER 7 — FLUSH FOREHEAD UNDER-BANGS (SEALS FOREHEAD WITH ZERO AIR TUNNEL!)
    # Recessed 2-3 mm behind outer bangs, terminating cleanly higher (z=1.634..1.640)
    # so they seal the upper forehead without cluttering the lower bang V-tips.
    # ------------------------------------------------------------------
    under_bang_c = [
        (( 0.000, -0.024, 1.777), 0.42,  0.0),
        (( 0.000, -0.069, 1.755), 0.94,  0.0),
        ((-0.002, -0.105, 1.720), 1.02,  0.0),
        ((-0.004, -0.120, 1.678), 0.86,  0.0),
        (( 0.000, -0.122, 1.648), 0.36,  0.0),
        (( 0.004, -0.121, 1.634), 0.04,  0.0),
    ]
    under_bang_l = [
        (( 0.004, -0.022, 1.777), 0.40,  0.0),
        (( 0.026, -0.065, 1.755), 0.92,  2.0),
        (( 0.048, -0.095, 1.720), 0.96,  3.0),
        (( 0.054, -0.108, 1.678), 0.82,  2.0),
        (( 0.044, -0.111, 1.648), 0.34, -2.0),
        (( 0.036, -0.112, 1.636), 0.04, -4.0),
    ]
    under_bang_r = [
        ((-0.004, -0.022, 1.777), 0.40,  0.0),
        ((-0.026, -0.065, 1.755), 0.92, -2.0),
        ((-0.048, -0.095, 1.720), 0.96, -3.0),
        ((-0.054, -0.108, 1.678), 0.82, -2.0),
        ((-0.044, -0.111, 1.648), 0.34,  2.0),
        ((-0.036, -0.112, 1.636), 0.04,  4.0),
    ]
    for bname, bpts, bhw in (
        ("M06_L7_UnderBangC", under_bang_c, 0.032),
        ("M06_L7_UnderBangL", under_bang_l, 0.028),
        ("M06_L7_UnderBangR", under_bang_r, 0.028),
    ):
        add_continuous_lock(
            bname, bpts, hair_col, hair_mat,
            uv_band=BAND_MID, samples_per_seg=3, base_half_width=bhw, thickness=0.0040,
            taper_outline=0.08, root_outline_fade_t=0.24, suppress_outline_until_t=0.72,
            crown_clamp_offset=-0.0024,
        )

    # ------------------------------------------------------------------
    # LAYER 8 — SIGNATURE FEATHERED WOLF-CUT CURTAIN / WISPY BANGS
    # All locks originate smoothly on the crown dome (zero root step!) and cascade flush over
    # MAN forehead into Wildpeak Echoes' iconic diagonal-swept + V-feathered brow silhouette!
    # ------------------------------------------------------------------

    # 8A. Hero diagonal sweeping wolf bang (-X -> center/+X across brow, signature lock in ref!)
    bang_hero = [
        ((-0.004, -0.020, 1.781), 0.36,  0.0),
        ((-0.024, -0.070, 1.758), 0.92, -3.0),
        ((-0.030, -0.109, 1.720), 1.06, -4.0),
        ((-0.018, -0.126, 1.674), 1.00, -2.0),
        (( 0.002, -0.128, 1.632), 0.56,  3.0),
        (( 0.020, -0.127, 1.610), 0.04,  6.0),
    ]
    add_continuous_lock(
        "M06_L8_BangHero", bang_hero, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=3, base_half_width=0.027, thickness=0.0056,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.48,
    )

    # 8B. Central-left feathered counter-bang (+X sweeping softly inward toward center brow)
    bang_center_l = [
        (( 0.004, -0.020, 1.781), 0.36,  0.0),
        (( 0.026, -0.068, 1.758), 0.90,  3.0),
        (( 0.038, -0.104, 1.720), 1.02,  4.0),
        (( 0.030, -0.122, 1.672), 0.92,  2.0),
        (( 0.010, -0.126, 1.632), 0.50, -3.0),
        ((-0.008, -0.126, 1.612), 0.04, -6.0),
    ]
    add_continuous_lock(
        "M06_L8_BangCenter_L", bang_center_l, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=3, base_half_width=0.025, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.48,
    )

    # 8C. Mid-brow feathered wolf bangs (L & R, framing eyes with clean tapered points)
    bang_mid_l = [
        (( 0.005, -0.020, 1.781), 0.36,  0.0),
        (( 0.038, -0.060, 1.758), 0.90,  3.0),
        (( 0.066, -0.094, 1.720), 1.02,  5.0),
        (( 0.072, -0.109, 1.670), 0.94,  4.0),
        (( 0.056, -0.115, 1.628), 0.50, -2.0),
        (( 0.040, -0.116, 1.608), 0.04, -6.0),
    ]
    bang_mid_r = [
        ((-0.005, -0.020, 1.781), 0.36,  0.0),
        ((-0.038, -0.060, 1.758), 0.90, -3.0),
        ((-0.066, -0.094, 1.720), 1.02, -5.0),
        ((-0.072, -0.109, 1.670), 0.94, -4.0),
        ((-0.056, -0.115, 1.628), 0.50,  2.0),
        ((-0.040, -0.116, 1.610), 0.04,  6.0),
    ]
    add_continuous_lock(
        "M06_L8_BangMid_L", bang_mid_l, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=3, base_half_width=0.025, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.50,
    )
    add_continuous_lock(
        "M06_L8_BangMid_R", bang_mid_r, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=3, base_half_width=0.025, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.50,
    )

    # 8D. Outer temple curtain bangs (bridge forehead bangs seamlessly into cheek-jaw locks!)
    bang_temple_l = [
        (( 0.005, -0.016, 1.781), 0.36,  0.0),
        (( 0.046, -0.046, 1.760), 0.90,  3.0),
        (( 0.082, -0.072, 1.724), 1.04,  5.0),
        (( 0.102, -0.084, 1.672), 1.00,  5.0),
        (( 0.104, -0.086, 1.620), 0.74,  2.0),
        (( 0.086, -0.090, 1.582), 0.34, -4.0),
        (( 0.070, -0.090, 1.564), 0.04, -8.0),
    ]
    bang_temple_r = [
        ((-0.005, -0.016, 1.781), 0.36,  0.0),
        ((-0.046, -0.046, 1.760), 0.90, -3.0),
        ((-0.082, -0.072, 1.724), 1.04, -5.0),
        ((-0.102, -0.084, 1.672), 1.00, -5.0),
        ((-0.104, -0.086, 1.620), 0.74, -2.0),
        ((-0.086, -0.090, 1.582), 0.34,  4.0),
        ((-0.070, -0.090, 1.564), 0.04,  8.0),
    ]
    add_continuous_lock(
        "M06_L8_BangTemple_L", bang_temple_l, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=3, base_half_width=0.026, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.52,
    )
    add_continuous_lock(
        "M06_L8_BangTemple_R", bang_temple_r, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=3, base_half_width=0.026, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.52,
    )

    # 8E. Root-grounded upper surface sweep accent (strictly outside BangHero, zero interpenetration!)
    wisp_sweep = [
        ((-0.002, -0.024, 1.782), 0.28,  0.0),
        ((-0.018, -0.070, 1.760), 0.62, -2.0),
        ((-0.032, -0.109, 1.724), 0.74, -3.0),
        ((-0.022, -0.129, 1.682), 0.64, -1.0),
        ((-0.002, -0.132, 1.648), 0.34,  4.0),
        (( 0.016, -0.131, 1.632), 0.04,  8.0),
    ]
    add_continuous_lock(
        "M06_L8_FrontSweepWisp", wisp_sweep, hair_col, hair_mat,
        uv_band=BAND_BANG, samples_per_seg=3, base_half_width=0.018, thickness=0.0044,
        taper_outline=0.02, root_outline_fade_t=0.22, suppress_side_edge_outline_until_t=0.52,
        crown_clamp_offset=0.0008,
    )

    bpy.ops.wm.save_mainfile()
    print(f"M06_V3_BUILT objects={len(hair_col.objects)} atlas={atlas_path}")


if __name__ == "__main__":
    build_m06()
