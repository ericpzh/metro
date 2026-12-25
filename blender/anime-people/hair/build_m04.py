"""Author Phase 1 male hairstyle M04 (Long sweep — v2 F01 v9.2 + Honey-blonde proven standard).

Target reference: Boundless Resolve Short Hair.png
- Relaxed medium-short layered anime sweep with:
  1. Seamless smooth rounded Man crown dome (z_apex ~ 1.784, zero top-center notch, zero twin bumps,
     strict monotonic radial tier ordering so zero inner-core or mid-back poke-through can occur).
  2. Sweeping asymmetric curtain/side fringe matching Boundless Resolve Short Hair:
     - Natural tight upper-crown part descending cleanly into an open inverted-V forehead peek
       (zero dark core rectangle showing inside the V!).
     - Soft, gracefully curved central-right leaf-shaped forelock (char -X / viewer left of center)
       tapering to eye/nose-bridge level with a delicate companion split wisp.
     - Broad sweeping curtain bangs fanning smoothly across both temples/cheeks into crisp
       layered anime side-wings around cheek/ear level (z ~ 1.56-1.60), showing a natural ear peek
       underneath the left sweep.
  3. Sleek, cohesive, non-spiky layered back & longer feathered nape (z ~ 1.488-1.515 at center
     nape, rising smoothly to 1.540-1.565 behind the ears), tucked naturally behind the neck/jaw
     and clearing burgundy-sand collar (z=1.46) with generous margin during Medium walk.
  4. Harmonized outer crown dome + Honey-blonde anti-striping outline rules (`uv1.y=1.0` /
     `v_blender=0.0` on InnerScalpCore, all undersides `k>=4`, sandwiched inner layers `L0..L5`
     above `s=0.80`, and tucked lateral overlap edges `k=0,3` on overlapping crown strands).

Run via:
  npm run blender:exec -- blender/anime-people/hair/M04.blend --script blender/anime-people/hair/build_m04.py
"""

from __future__ import annotations

import math
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "M04_hair_atlas.png"

# Canonical Man head crown ellipsoid (measured apex=1.7760, headMax|X|=0.1152, eyeHeight=1.64)
# Hair outer dome apex = 1.662 + 0.1225 = 1.7845 (+8.5 mm above skull apex; smooth rounded dome).
DOME_CENTER = Vector((0.0, 0.000, 1.662))
DOME_RX = 0.1245
DOME_RY_FRONT = 0.1285
DOME_RY_BACK = 0.1300
DOME_RZ = 0.1225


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


def generate_m04_ink_atlas(out_path: Path, size: int = 1024) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas for M04 Long sweep.

    Smooth crown-to-tip cel tone with calm upper crown (prevents back-crown vertical striping),
    crisp Genshin-style staggered specular highlight across the mid-upper sweep, delicate flowing
    sub-strand lines, and bold stylized anime ink borders on separated sweeps and bangs.
    """
    pixels = [0.0] * (size * size * 4)

    b0_end = int(size * 0.16)
    b1_end = int(size * 0.44)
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
        root_ink_start: float = 0.08,
        root_ink_end: float = 0.24,
    ) -> float:
        # Luminous cel tone with gentle parting shadow and unified top-to-bottom brightness
        root_ao = (1.0 - smoothstep(0.0, 0.085, v_top)) * 0.09
        tip_grad = smoothstep(0.84, 1.0, v_top) * 0.028
        tone = base_tone - root_ao - tip_grad

        # Subtle longitudinal sub-strand texture (faded gently near very top crown for smooth dome)
        rib_mask = smoothstep(0.06, 0.24, v_top)
        sub_rib = 0.024 * rib_mask * math.cos(
            (u_local - 0.5) * math.pi * 6.0
            + curve_dir * 0.50 * math.sin(v_top * math.pi * 1.4)
        )
        tone += sub_rib

        # Crisp Genshin-style staggered anime highlight band across upper-mid + matching lower sheen
        halo_u_mask = 1.0 - smoothstep(0.28, 0.46, abs(u_local - 0.50))
        zig = 0.024 * math.sin((u_local - 0.5) * math.pi * 4.5 + curve_dir * 0.5)
        halo_upper = math.exp(-(((v_top - (0.36 + zig)) / 0.044) ** 2))
        halo_crown = math.exp(-(((v_top - (0.19 + 0.008 * math.cos((u_local - 0.5) * math.pi * 2.0))) / 0.042) ** 2)) * 0.45
        halo_lower = math.exp(-(((v_top - (0.72 - 0.5 * zig)) / 0.075) ** 2)) * 0.58
        tone += halo_amp * (halo_upper + halo_crown + halo_lower) * halo_u_mask

        # Soft bevel darkening near edges (calmer near upper crown)
        edge_dist = min(u_local, 1.0 - u_local)
        bevel_mask = smoothstep(0.05, 0.22, v_top)
        tone -= (1.0 - smoothstep(0.024, 0.145, edge_dist)) * 0.058 * bevel_mask

        # Stylized anime ink border (fades cleanly across upper crown so overlapping back strands
        # read as one smooth anime head instead of zebra stripes!)
        root_ink_fade = smoothstep(root_ink_start, root_ink_end, v_top)
        bw = border_width * (1.0 - 0.16 * smoothstep(0.84, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.46, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

        # Two delicate continuous flowing interior strand lines
        ink = edge_ink
        for u0, amp, freq, phase, lw0, str_mult in (
            (0.35, 0.038, 1.3, 0.25, 0.0076, 1.00),
            (0.66, 0.034, 1.5, 1.40, 0.0066, 0.74),
        ):
            if 0.12 <= v_top <= 0.93:
                t_seg = (v_top - 0.12) / 0.81
                u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                d_line = abs(u_local - u_curve)
                lw = lw0 * (1.0 - 0.28 * smoothstep(0.74, 1.0, t_seg))
                taper = smoothstep(0.0, 0.14, t_seg) * (1.0 - smoothstep(0.84, 1.0, t_seg))
                halo_break = 1.0 - 0.60 * halo_upper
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
            ink = max(ink, smoothstep(0.955, 0.994, v_top) * 0.80)

        return tone * (1.0 - ink) + 0.048 * ink

    for py in range(size):
        v_bl = (py + 0.5) / size
        v_top = 1.0 - v_bl
        row_off = py * size * 4

        for px in range(size):
            if px < b0_end:
                u0 = (px + 0.5) / max(1, b0_end)
                part_crease = 0.14 * math.exp(-(((u0 - 0.50) / 0.08) ** 2)) * (1.0 - smoothstep(0.18, 0.52, v_top))
                final_tone = 0.59 - 0.07 * v_top - part_crease
            elif px < b1_end:
                # Inner/nape strands — matched luminous tone to prevent any lower-back shadow band!
                u_l = (px - b0_end + 0.5) / max(1, b1_end - b0_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.69,
                    halo_amp=0.18,
                    edge_ink_strength=0.64,
                    border_width=0.019,
                    inner_line_strength=0.34,
                    curve_dir=1.0,
                    root_ink_start=0.20,
                    root_ink_end=0.42,
                )
            elif px < b2_end:
                # Outer back/mid harmonious crown strands (calm upper crown -> zero Honey-blonde striping,
                # crisp stylized anime strand ink from mid-head down through feathered tips!)
                u_l = (px - b1_end + 0.5) / max(1, b2_end - b1_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.71,
                    halo_amp=0.20,
                    edge_ink_strength=0.72,
                    border_width=0.019,
                    inner_line_strength=0.40,
                    curve_dir=-1.0,
                    root_ink_start=0.22,
                    root_ink_end=0.44,
                )
            else:
                # Hero front curtain bangs & sweeping cheek wings (crisp bold stylized anime ink!)
                u_l = (px - b2_end + 0.5) / max(1, size - b2_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.72,
                    halo_amp=0.23,
                    edge_ink_strength=0.88,
                    border_width=0.023,
                    inner_line_strength=0.52,
                    curve_dir=1.0,
                    root_ink_start=0.04,
                    root_ink_end=0.14,
                )

            r, g, b, a = tone_to_srgb_hair(final_tone)
            idx = row_off + px * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

    old_img = bpy.data.images.get("M04_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("M04_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


def enforce_neck_collar_clearance(p: Vector) -> Vector:
    """Keep feathered nape locks cleanly clear of the Man neck & burgundy-sand collar (z=1.46)."""
    out = p.copy()
    if out.z < 1.482:
        out.z = 1.482

    if out.z < 1.565 and out.y > 0.01:
        t_low = smoothstep(1.565, 1.484, out.z)
        # Neck back is y=0.043..0.047, collar starts at z=1.46 y=0.058 -> clear cleanly!
        min_r_neck = 0.064 + 0.012 * t_low
        r_xy = math.hypot(out.x, out.y)
        if r_xy < min_r_neck and r_xy > 1e-5:
            scale = min_r_neck / r_xy
            out.x *= scale
            out.y *= scale

    return out


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact skull-hugging inner core (OutlineTaper=1.0), strictly recessed >=5mm below all strands.

    Stops VERY high in front (max_phi=22 deg) so it NEVER creates a dark bar inside the forehead V-part,
    and tucks tightly along the occiput so it NEVER pokes through back strands!
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 28
    segs_v = 10
    cx, cy = 0.0, 0.000
    center_z = 1.662
    # Tightly hugs the Man skull (rx_head=0.115, ry_head=0.121) while staying >=5-8mm below outer strands!
    rx = 0.1165
    ry = 0.1215
    rz = 0.1160  # Apex = 1.7780 (+2 mm above skull apex 1.7760, 6.5 mm below outer dome 1.7845)

    grid = []
    for iv in range(segs_v + 1):
        t = iv / segs_v
        row = []
        for iu in range(segs_u + 1):
            u_c = iu / segs_u
            ang_front = (u_c - 0.5) * 2.0 * math.pi
            az = ang_front % (2.0 * math.pi)
            abs_front = abs(ang_front)
            back_w = smoothstep(math.radians(42.0), math.radians(88.0), abs_front)

            # High front cutoff (22 deg -> z~1.769, y~-0.045) keeps forehead V-peek 100% skin-clean!
            max_phi = math.radians(22.0) * (1.0 - back_w) + math.radians(96.0) * back_w
            phi = t * max_phi
            sin_p = math.sin(phi)
            cos_p = math.cos(phi)

            # Tuck smoothly inward along lower occiput (matching actual skull curve!)
            occ_tuck = 1.0 - 0.14 * smoothstep(math.radians(72.0), math.radians(98.0), phi) * back_w
            x = cx + math.sin(az) * rx * sin_p * occ_tuck
            y = cy - math.cos(az) * ry * sin_p * occ_tuck
            z = center_z + rz * cos_p - 0.016 * (t ** 2.2) * back_w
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
                loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("M04_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("M04_InnerScalpCore", mesh)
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
    base_half_width: float = 0.026,
    thickness: float = 0.0052,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.16,
    suppress_outline_until_t: float = 0.0,
    suppress_side_edge_outline_until_t: float = 0.0,
    head_center_xy: tuple[float, float] = (0.0, 0.000),
    tip_thin_mult: float = 0.28,
    flat_profile: bool = False,
    crown_clamp_offset: float = 0.0,
    apply_crown_clamp: bool = True,
) -> bpy.types.Object:
    """Build a solid, twist-free continuous crown-to-tip anime hair strand."""
    pts_in = [Vector(p[0]) for p in ctrl_points]
    rads_in = [float(p[1]) for p in ctrl_points]
    tilts_in = [float(p[2]) for p in ctrl_points]

    sampled = eval_catmull_rom(pts_in, samples_per_seg)
    m = len(sampled)

    if flat_profile:
        prof = [
            (-1.00, -0.06, 0.00),
            (-0.54,  0.68, 0.23),
            ( 0.00,  0.90, 0.50),
            ( 0.54,  0.68, 0.77),
            ( 1.00, -0.06, 1.00),
            ( 0.00, -0.32, 0.50),
        ]
    else:
        prof = [
            (-1.00, -0.14, 0.00),
            (-0.52,  0.74, 0.24),
            ( 0.00,  1.00, 0.50),
            ( 0.52,  0.74, 0.76),
            ( 1.00, -0.14, 1.00),
            ( 0.00, -0.42, 0.50),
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

    head_center = Vector((head_center_xy[0], head_center_xy[1], 1.652))
    rx_c = DOME_RX + 0.0012 + crown_clamp_offset
    ry_c_front = DOME_RY_FRONT + 0.0012 + crown_clamp_offset
    ry_c_back = DOME_RY_BACK + 0.0012 + crown_clamp_offset
    rz_c = DOME_RZ + crown_clamp_offset

    for i, (co, t_along) in enumerate(sampled):
        if i == 0:
            tang = sampled[1][0] - sampled[0][0]
        elif i == m - 1:
            tang = sampled[-1][0] - sampled[-2][0]
        else:
            tang = sampled[i + 1][0] - sampled[i - 1][0]
        tang = tang.normalized() if tang.length_squared > 1e-10 else Vector((0.0, 0.0, -1.0))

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

        crown_w = smoothstep(1.635, 1.750, co.z)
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
        th = thickness * (0.30 + 0.70 * min(1.12, r_val)) * th_scale

        dome_wrap = smoothstep(1.645, 1.750, co.z)
        ring = []
        for px, py, _ua in prof:
            d_lat = px * w
            sag = (d_lat * d_lat) / (2.0 * 0.125) * dome_wrap
            v_co = co + x_ax * d_lat + out_ax * (py * th - sag)

            if apply_crown_clamp and v_co.z > 1.675:
                cw = smoothstep(1.675, 1.755, v_co.z)
                ry_c = ry_c_front if v_co.y < 0.0 else ry_c_back
                dx = (v_co.x - DOME_CENTER.x) / rx_c
                dy = (v_co.y - DOME_CENTER.y) / ry_c
                dz = (v_co.z - DOME_CENTER.z) / rz_c
                ell = math.sqrt(dx * dx + dy * dy + dz * dz)
                if ell > 1.0:
                    inv = 1.0 / ell
                    v_clamped = Vector((
                        DOME_CENTER.x + (v_co.x - DOME_CENTER.x) * inv,
                        DOME_CENTER.y + (v_co.y - DOME_CENTER.y) * inv,
                        DOME_CENTER.z + (v_co.z - DOME_CENTER.z) * inv,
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


def sweep_back_point(
    az_deg: float,
    s: float,
    tier_radial_off: float,
    z_bottom: float,
    az_drift_deg: float = 0.0,
    wave_az_deg: float = 0.0,
    wave_phase: float = 0.0,
    part_x_root: float = 0.0,
    part_y_root: float = 0.012,
    tip_flare: float = 0.008,
    nape_tuck: float = 0.032,
) -> Vector:
    """Evaluate a continuous crown-to-feathered-tip spline with strict monotonic radial ordering.

    The upper dome (s in [0, 0.46]) flows down past the head equator (phi = 94 deg, z ~ 1.653)
    before gently following the occiput inward toward the nape, guaranteeing ZERO mid-back
    poke-through against the skull or InnerScalpCore!
    """
    cx, cy = 0.0, 0.000
    center_z = DOME_CENTER.z
    rx_base = DOME_RX - 0.0036 + tier_radial_off
    ry_base = DOME_RY_BACK - 0.0036 + tier_radial_off
    rz_base = DOME_RZ - 0.0036 + tier_radial_off * 0.30

    fall_k = smoothstep(0.32, 1.0, s)
    az_cur_deg = (
        az_deg
        + az_drift_deg * smoothstep(0.16, 0.94, s)
        + wave_az_deg * math.sin(fall_k * math.pi * 1.2 + wave_phase) * smoothstep(0.38, 0.96, s)
    )
    az = math.radians(az_cur_deg)

    # Upper rounded crown dome down to just below head equator (phi = 94 deg -> z ~ 1.654)
    if s <= 0.46:
        u = s / 0.46
        phi = u * math.radians(94.0)
        sin_p = math.sin(phi)
        cos_p = math.cos(phi)
        x_dome = cx + math.sin(az) * rx_base * sin_p
        y_dome = cy - math.cos(az) * ry_base * sin_p
        z_dome = center_z + rz_base * cos_p

        root_blend = smoothstep(0.0, 0.30, u)
        x = part_x_root * (1.0 - root_blend) + x_dome * root_blend
        y = part_y_root * (1.0 - root_blend) + y_dome * root_blend
        z = (center_z + rz_base - 0.0012) * (1.0 - root_blend) + z_dome * root_blend
        return Vector((x, y, z))

    # Below equator (s in (0.46, 1.0]): smooth occiput embrace -> soft tapered nape feather!
    u_fall = (s - 0.46) / 0.54
    phi_j = math.radians(94.0)
    z_join = center_z + rz_base * math.cos(phi_j)
    rx_join = rx_base * math.sin(phi_j)
    ry_join = ry_base * math.sin(phi_j)

    z = z_join * (1.0 - u_fall) + z_bottom * u_fall

    # Smooth, gradual occiput glide (zero sharp downward bend into cel shadow!)
    occiput_curve = -nape_tuck * smoothstep(0.04, 0.94, u_fall)
    # Soft natural anime feather flick near the tapered tip
    feather_out = tip_flare * (smoothstep(0.54, 1.0, u_fall) ** 1.6)

    rx = rx_join + occiput_curve * 0.88 + feather_out
    ry = ry_join + occiput_curve + feather_out * 0.90

    x = cx + math.sin(az) * rx
    y = cy - math.cos(az) * ry

    return enforce_neck_collar_clearance(Vector((x, y, z)))


def build_sweep_lock(
    name: str,
    az_deg: float,
    tier_radial_off: float,
    z_bottom: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.036,
    thickness: float = 0.0052,
    az_drift_deg: float = 0.0,
    wave_az_deg: float = 2.2,
    wave_phase: float = 0.0,
    part_x_root: float = 0.0,
    part_y_root: float = 0.012,
    tip_flare: float = 0.008,
    nape_tuck: float = 0.032,
    is_outer_trunk: bool = False,
    samples_per_seg: int = 2,
    flat_profile: bool = True,
    crown_clamp_offset: float = 0.0,
    suppress_side_edge_t: float = 0.74,
) -> bpy.types.Object:
    """Create one continuous flush crown-to-feathered-tip back/side strand."""
    s_stops = [0.00, 0.08, 0.19, 0.32, 0.46, 0.60, 0.74, 0.86, 0.94, 1.00]
    # Fuller root (0.48) eliminates any top-center notch; soft tapered anime point at tip!
    w_profile = [0.48, 0.82, 1.00, 1.05, 1.04, 0.98, 0.84, 0.62, 0.32, 0.05]
    tilt_base = 1.8 if az_deg < 180.0 else (-1.8 if az_deg > 180.0 else 0.0)
    tilts = [
        0.0,
        tilt_base * 0.3,
        tilt_base * 0.7,
        tilt_base,
        tilt_base,
        tilt_base * 0.8,
        tilt_base * 0.6,
        tilt_base * 0.7,
        tilt_base * 0.9,
        tilt_base * 1.0,
    ]

    ctrl = []
    for s, w, tilt in zip(s_stops, w_profile, tilts):
        p = sweep_back_point(
            az_deg=az_deg,
            s=s,
            tier_radial_off=tier_radial_off,
            z_bottom=z_bottom,
            az_drift_deg=az_drift_deg,
            wave_az_deg=wave_az_deg,
            wave_phase=wave_phase,
            part_x_root=part_x_root,
            part_y_root=part_y_root,
            tip_flare=tip_flare,
            nape_tuck=nape_tuck,
        )
        ctrl.append(((p.x, p.y, p.z), w, tilt))

    if is_outer_trunk:
        suppress_t = 0.0
        suppress_edge_t = suppress_side_edge_t
        eff_taper = 0.0
        root_fade = 0.18
    else:
        # Delay inner/mid tier outline ramp until the very bottom peeking tips (s > 0.91)
        # so sandwiched inner layers NEVER extrude a dark horizontal belt across the lower back!
        suppress_t = 0.91
        suppress_edge_t = 0.93
        eff_taper = 0.04
        root_fade = 0.24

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
        suppress_side_edge_outline_until_t=suppress_edge_t,
        flat_profile=flat_profile,
        crown_clamp_offset=crown_clamp_offset,
    )


def build_m04() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_m04_ink_atlas(ATLAS_PATH, size=1024)

    import sys
    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_INNER = (0.165, 0.435)
    BAND_MID   = (0.445, 0.715)
    BAND_OUTER = (0.725, 0.995)

    # ------------------------------------------------------------------
    # 0. COMPACT HIDDEN INNER SCALP CORE (OutlineTaper = 1.0)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # TIER 1 (L0..L2) — SLEEK TUCKED NAPE CASCADE (7 wide cohesive locks)
    # Smoothly backs the staggered outer nape (z_bot=1.486..1.528, clearing collar at z=1.46).
    # ------------------------------------------------------------------
    inner_specs = [
        # name, az, rad_off, z_bot, hw, drift, waz, phase, py_root, flare, tuck
        ("M04_L0_NapeC",     180.0, -0.0028, 1.486, 0.048,  0.5,  1.6, 0.3,  0.028, 0.009, 0.036),
        ("M04_L1_NapeL1",    156.0, -0.0024, 1.492, 0.045,  3.5, -1.8, 0.7,  0.024, 0.009, 0.034),
        ("M04_L1_NapeR1",    204.0, -0.0024, 1.492, 0.045, -3.5,  1.8, 1.1,  0.024, 0.009, 0.034),
        ("M04_L1_NapeL2",    134.0, -0.0020, 1.506, 0.042,  5.0, -1.8, 1.4,  0.016, 0.009, 0.031),
        ("M04_L1_NapeR2",    226.0, -0.0020, 1.506, 0.042, -5.0,  1.8, 1.8,  0.016, 0.009, 0.031),
        ("M04_L2_BackSideL", 110.0, -0.0016, 1.528, 0.038,  2.0, -1.5, 0.6,  0.004, 0.006, 0.026),
        ("M04_L2_BackSideR", 250.0, -0.0016, 1.528, 0.038, -2.0,  1.5, 1.0,  0.004, 0.006, 0.026),
    ]
    for name, az, roff, zb, hw, drift, waz, ph, py_root, flare, tuck in inner_specs:
        build_sweep_lock(
            name=name, az_deg=az, tier_radial_off=roff, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0046,
            az_drift_deg=drift, wave_az_deg=waz, wave_phase=ph,
            part_y_root=py_root, tip_flare=flare, nape_tuck=tuck,
            is_outer_trunk=False, samples_per_seg=2, flat_profile=True,
            crown_clamp_offset=-0.0016,
        )

    # ------------------------------------------------------------------
    # TIER 2 (L3..L5) — COHESIVE MID-LAYER OCCIPUT SWEEP (6 smooth locks)
    # Interleaved smoothly with Tier 1 & Tier 3 (zero horizontal shelf, smooth gentle tuck!).
    # ------------------------------------------------------------------
    mid_specs = [
        ("M04_L3_MidBackL1", 168.0, -0.0008, 1.498, 0.042,  1.5,  1.8, 0.5,  0.024, 0.009, 0.030),
        ("M04_L3_MidBackR1", 192.0, -0.0008, 1.498, 0.042, -1.5, -1.8, 0.9,  0.024, 0.009, 0.030),
        ("M04_L4_MidBackL2", 142.0, -0.0006, 1.514, 0.040,  3.5, -2.0, 1.2,  0.014, 0.010, 0.027),
        ("M04_L4_MidBackR2", 218.0, -0.0006, 1.514, 0.040, -3.5,  2.0, 1.6,  0.014, 0.010, 0.027),
        ("M04_L5_MidSideL",  116.0, -0.0004, 1.540, 0.036,  4.0, -1.8, 0.8,  0.000, 0.010, 0.020),
        ("M04_L5_MidSideR",  244.0, -0.0004, 1.540, 0.036, -4.0,  1.8, 1.2,  0.000, 0.010, 0.020),
    ]
    for name, az, roff, zb, hw, drift, waz, ph, py_root, flare, tuck in mid_specs:
        build_sweep_lock(
            name=name, az_deg=az, tier_radial_off=roff, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0048,
            az_drift_deg=drift, wave_az_deg=waz, wave_phase=ph,
            part_y_root=py_root, tip_flare=flare, nape_tuck=tuck,
            is_outer_trunk=False, samples_per_seg=2, flat_profile=True,
            crown_clamp_offset=-0.0006,
        )

    # ------------------------------------------------------------------
    # TIER 3 (L6..L7) — HARMONIZED OUTER CROWN-TO-NAPE BACK & SIDE STRANDS (9 broad ribbons)
    # Staggered organically all the way down into the feathered nape (z_bot=1.494..1.564) so
    # there is ZERO flat horizontal shelf or dark lower-back band in Honey blonde!
    # Suppressed lateral overlap edges up to s=0.84 -> zero back-crown or mid-back outline bars.
    # ------------------------------------------------------------------
    outer_specs = [
        ("M04_L6_OuterC",     180.0, 0.0012, 1.494, 0.041,  0.5,  1.8, 0.4,  0.022, 0.009, 0.024),
        ("M04_L6_OuterL1",    158.0, 0.0012, 1.504, 0.039,  1.5, -2.0, 0.8,  0.018, 0.010, 0.023),
        ("M04_L6_OuterR1",    202.0, 0.0012, 1.504, 0.039, -1.5,  2.0, 1.2,  0.018, 0.010, 0.023),
        ("M04_L6_OuterL2",    136.0, 0.0012, 1.520, 0.037,  2.5, -2.0, 1.5,  0.010, 0.011, 0.020),
        ("M04_L6_OuterR2",    224.0, 0.0012, 1.520, 0.037, -2.5,  2.0, 1.9,  0.010, 0.011, 0.020),
        ("M04_L7_OuterL3",    118.0, 0.0012, 1.544, 0.037,  2.5, -1.8, 2.1, -0.002, 0.012, 0.015),
        ("M04_L7_OuterR3",    242.0, 0.0012, 1.544, 0.037, -2.5,  1.8, 2.4, -0.002, 0.012, 0.015),
        ("M04_L7_SideWingL1", 104.0, 0.0012, 1.564, 0.035,  3.0, -1.5, 0.6, -0.010, 0.007, 0.012),
        ("M04_L7_SideWingR1", 256.0, 0.0012, 1.564, 0.035, -3.0,  1.5, 0.9, -0.010, 0.007, 0.012),
    ]
    for name, az, roff, zb, hw, drift, waz, ph, py_root, flare, tuck in outer_specs:
        build_sweep_lock(
            name=name, az_deg=az, tier_radial_off=roff, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_MID,
            half_width=hw, thickness=0.0052,
            az_drift_deg=drift, wave_az_deg=waz, wave_phase=ph,
            part_y_root=py_root, tip_flare=flare, nape_tuck=tuck,
            is_outer_trunk=True, samples_per_seg=3, flat_profile=True,
            crown_clamp_offset=0.0008, suppress_side_edge_t=0.84,
        )

    # ------------------------------------------------------------------
    # LAYER 8 — ICONIC FEATHERED CHEEK WINGS & EAR-SKIMMING SWEEPS (6 sculpted strands)
    # Directly reproduces Boundless Resolve Short Hair's breezy outward-flaring cheek wings!
    # Every strand starts at x=0.0 on the smooth crown dome (zero top-center notch!) with an
    # explicit convex mid-crown arch (|x|~0.080, z~1.748).
    # ------------------------------------------------------------------
    # 8A. Upper Side Wing (clean cohesive upper wing flick just above ear/cheekbone height)
    temple_wing_l = [
        (( 0.000, -0.008, 1.783), 0.50,  0.0),
        (( 0.044, -0.016, 1.774), 0.94,  3.0),
        (( 0.082, -0.022, 1.748), 1.06,  4.0),   # Convex crown arch
        (( 0.112, -0.024, 1.702), 1.06,  5.0),
        (( 0.125, -0.020, 1.656), 0.94,  5.0),
        (( 0.134, -0.014, 1.624), 0.68,  7.0),
        (( 0.145, -0.006, 1.604), 0.34,  9.0),
        (( 0.154, -0.001, 1.598), 0.02, 10.0),
    ]
    temple_wing_r = [
        (( 0.000, -0.008, 1.783), 0.50,  0.0),
        ((-0.044, -0.016, 1.774), 0.94, -3.0),
        ((-0.082, -0.022, 1.748), 1.06, -4.0),
        ((-0.112, -0.024, 1.702), 1.06, -5.0),
        ((-0.125, -0.022, 1.656), 0.94, -5.0),
        ((-0.134, -0.018, 1.622), 0.68, -7.0),
        ((-0.144, -0.010, 1.602), 0.34, -9.0),
        ((-0.152, -0.005, 1.596), 0.02, -10.0),
    ]
    add_continuous_lock(
        "M04_L8_TempleWing_L", temple_wing_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.032, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.56,
        crown_clamp_offset=0.0010,
    )
    add_continuous_lock(
        "M04_L8_TempleWing_R", temple_wing_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.032, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.56,
        crown_clamp_offset=0.0010,
    )

    # 8B. Main Sweeping Cheek Wing (broad cohesive hero wing flaring out cleanly at cheek/ear level!)
    cheek_sweep_l = [
        (( 0.000, -0.024, 1.782), 0.50,  0.0),
        (( 0.042, -0.036, 1.772), 0.94,  3.0),
        (( 0.078, -0.046, 1.744), 1.08,  4.0),   # Convex crown arch
        (( 0.108, -0.048, 1.698), 1.10,  5.0),
        (( 0.123, -0.040, 1.648), 1.02,  6.0),
        (( 0.134, -0.028, 1.606), 0.80,  8.0),
        (( 0.148, -0.016, 1.578), 0.40, 10.0),
        (( 0.158, -0.008, 1.572), 0.02, 12.0),
    ]
    cheek_sweep_r = [
        (( 0.000, -0.024, 1.782), 0.50,  0.0),
        ((-0.042, -0.036, 1.772), 0.94, -3.0),
        ((-0.078, -0.046, 1.744), 1.08, -4.0),
        ((-0.108, -0.050, 1.698), 1.10, -5.0),
        ((-0.123, -0.046, 1.646), 1.02, -5.0),
        ((-0.134, -0.036, 1.604), 0.80, -7.0),
        ((-0.146, -0.026, 1.576), 0.40, -9.0),
        ((-0.156, -0.018, 1.570), 0.02, -11.0),
    ]
    add_continuous_lock(
        "M04_L8_CheekSweep_L", cheek_sweep_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.032, thickness=0.0058,
        taper_outline=0.0, root_outline_fade_t=0.14, suppress_side_edge_outline_until_t=0.50,
        crown_clamp_offset=0.0012,
    )
    add_continuous_lock(
        "M04_L8_CheekSweep_R", cheek_sweep_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.032, thickness=0.0058,
        taper_outline=0.0, root_outline_fade_t=0.14, suppress_side_edge_outline_until_t=0.50,
        crown_clamp_offset=0.0012,
    )

    # 8C. Lower Cheek / Ear-Skimming Backing Lock (nestles cleanly inside main sweep, zero splayed needle!)
    cheek_under_l = [
        (( 0.000, -0.034, 1.780), 0.44,  0.0),
        (( 0.038, -0.050, 1.768), 0.88,  3.0),
        (( 0.072, -0.064, 1.740), 0.98,  4.0),
        (( 0.102, -0.068, 1.694), 0.98,  4.0),
        (( 0.116, -0.058, 1.644), 0.86,  4.0),
        (( 0.122, -0.042, 1.602), 0.58,  6.0),
        (( 0.126, -0.028, 1.576), 0.24,  8.0),
        (( 0.128, -0.020, 1.568), 0.04, 10.0),
    ]
    cheek_under_r = [
        (( 0.000, -0.034, 1.780), 0.44,  0.0),
        ((-0.038, -0.050, 1.768), 0.88, -3.0),
        ((-0.072, -0.064, 1.740), 0.98, -4.0),
        ((-0.102, -0.070, 1.694), 0.98, -4.0),
        ((-0.116, -0.062, 1.642), 0.86, -4.0),
        ((-0.120, -0.050, 1.600), 0.58, -6.0),
        ((-0.124, -0.038, 1.574), 0.24, -8.0),
        ((-0.126, -0.030, 1.566), 0.04, -10.0),
    ]
    add_continuous_lock(
        "M04_L8_CheekUnder_L", cheek_under_l, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.024, thickness=0.0050,
        taper_outline=0.02, root_outline_fade_t=0.18, suppress_side_edge_outline_until_t=0.52,
        crown_clamp_offset=0.0008,
    )
    add_continuous_lock(
        "M04_L8_CheekUnder_R", cheek_under_r, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.024, thickness=0.0050,
        taper_outline=0.02, root_outline_fade_t=0.18, suppress_side_edge_outline_until_t=0.52,
        crown_clamp_offset=0.0008,
    )

    # ------------------------------------------------------------------
    # LAYER 9 — FLUSH FOREHEAD-HUGGING ASYMMETRIC CURTAIN FRINGE (ZERO DARK PART GAP!)
    # Parting roots meet seamlessly along x=0 down to z~1.730, then split cleanly into:
    # - Central-right leaf-shaped hanging forelock (char -X, viewer left of center) + soft wisp
    # - Clean upside-down-V forehead peek right at center-left
    # - Graceful diagonal curtain sweeps framing both brows/cheeks!
    # ------------------------------------------------------------------

    # 9A. Flush Upper Parting Seam-Seal Arches (closes upper part tightly down to z=1.730!)
    part_arch_l = [
        (( 0.000, -0.042, 1.778), 0.52,  0.0),
        (( 0.014, -0.076, 1.756), 0.96,  2.0),
        (( 0.040, -0.104, 1.720), 0.94,  4.0),
        (( 0.074, -0.106, 1.682), 0.80,  4.0),
        (( 0.098, -0.094, 1.642), 0.56,  2.0),
        (( 0.106, -0.080, 1.608), 0.24, -2.0),
        (( 0.100, -0.076, 1.592), 0.04, -4.0),
    ]
    part_arch_r = [
        (( 0.000, -0.042, 1.778), 0.52,  0.0),
        ((-0.014, -0.076, 1.756), 0.96, -2.0),
        ((-0.040, -0.104, 1.720), 0.94, -4.0),
        ((-0.074, -0.106, 1.682), 0.80, -4.0),
        ((-0.098, -0.094, 1.642), 0.56, -2.0),
        ((-0.106, -0.080, 1.608), 0.24,  2.0),
        ((-0.100, -0.076, 1.592), 0.04,  4.0),
    ]
    add_continuous_lock(
        "M04_L9_PartArch_L", part_arch_l, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.027, thickness=0.0048,
        taper_outline=0.08, root_outline_fade_t=0.22, suppress_outline_until_t=0.56,
        crown_clamp_offset=0.0004,
    )
    add_continuous_lock(
        "M04_L9_PartArch_R", part_arch_r, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.027, thickness=0.0048,
        taper_outline=0.08, root_outline_fade_t=0.22, suppress_outline_until_t=0.56,
        crown_clamp_offset=0.0004,
    )

    # 9B. Hero Center-Right Leaf Forelock (char -X = viewer's left of center!)
    # Matches Boundless Resolve Short Hair: broad soft leaf curving slightly outward at tip (z~1.604)!
    center_bang_r = [
        (( 0.000, -0.046, 1.777), 0.48,  0.0),
        ((-0.010, -0.088, 1.748), 0.94, -2.0),
        ((-0.020, -0.114, 1.712), 1.06, -3.0),
        ((-0.024, -0.125, 1.674), 0.96, -2.0),
        ((-0.024, -0.127, 1.638), 0.64, -2.0),
        ((-0.028, -0.124, 1.612), 0.26, -4.0),
        ((-0.032, -0.121, 1.602), 0.04, -6.0),
    ]
    add_continuous_lock(
        "M04_L9_CenterBang_R", center_bang_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.024, thickness=0.0056,
        taper_outline=0.0, root_outline_fade_t=0.12, suppress_side_edge_outline_until_t=0.24,
        apply_crown_clamp=False,
    )

    # 9C. Companion Center Split Wisp (delicate shorter inner feather right beside the hero forelock)
    center_wisp_r = [
        (( 0.000, -0.056, 1.772), 0.34,  0.0),
        ((-0.004, -0.096, 1.742), 0.70, -1.0),
        ((-0.008, -0.118, 1.706), 0.72, -1.0),
        ((-0.010, -0.125, 1.670), 0.50,  1.0),
        ((-0.012, -0.124, 1.640), 0.22,  2.0),
        ((-0.015, -0.122, 1.624), 0.04,  3.0),
    ]
    add_continuous_lock(
        "M04_L9_CenterWisp_R", center_wisp_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.016, thickness=0.0046,
        taper_outline=0.0, root_outline_fade_t=0.14, suppress_side_edge_outline_until_t=0.30,
        apply_crown_clamp=False,
    )

    # 9D. Right Sweeping Curtain Bang (char -X = viewer's left: cohesive graceful cheek sweep)
    curtain_bang_r = [
        (( 0.000, -0.040, 1.780), 0.48,  0.0),
        ((-0.026, -0.080, 1.754), 0.96, -4.0),
        ((-0.058, -0.106, 1.712), 1.10, -6.0),
        ((-0.088, -0.106, 1.666), 1.04, -6.0),
        ((-0.112, -0.088, 1.622), 0.80, -6.0),
        ((-0.128, -0.066, 1.588), 0.36, -10.0),
        ((-0.138, -0.054, 1.576), 0.04, -12.0),
    ]
    add_continuous_lock(
        "M04_L9_CurtainBang_R", curtain_bang_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.029, thickness=0.0058,
        taper_outline=0.0, root_outline_fade_t=0.12, suppress_side_edge_outline_until_t=0.34,
        crown_clamp_offset=0.0014,
    )

    # 9E. Left Sweeping Curtain Bang (char +X = viewer's right: meets part tightly over forehead
    # painted scalp hairline down to z~1.71, then sweeps diagonally across brow/cheek!)
    curtain_bang_l = [
        (( 0.000, -0.044, 1.778), 0.52,  0.0),
        (( 0.012, -0.088, 1.748), 1.00,  4.0),
        (( 0.036, -0.114, 1.708), 1.08,  5.0),
        (( 0.064, -0.115, 1.664), 0.94,  6.0),
        (( 0.084, -0.102, 1.626), 0.62,  6.0),
        (( 0.096, -0.090, 1.600), 0.24,  6.0),
        (( 0.102, -0.084, 1.590), 0.04,  6.0),
    ]
    add_continuous_lock(
        "M04_L9_CurtainBang_L", curtain_bang_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.029, thickness=0.0058,
        taper_outline=0.0, root_outline_fade_t=0.12, suppress_side_edge_outline_until_t=0.30,
        crown_clamp_offset=0.0014,
    )

    # 9F. Left Outer Sweeping Fringe (nests smoothly into cheek sweep without extra needle prong!)
    outer_bang_l = [
        (( 0.000, -0.036, 1.781), 0.48,  0.0),
        (( 0.032, -0.072, 1.756), 0.94,  4.0),
        (( 0.068, -0.096, 1.716), 1.08,  6.0),
        (( 0.098, -0.094, 1.668), 1.02,  6.0),
        (( 0.116, -0.076, 1.624), 0.76,  8.0),
        (( 0.130, -0.056, 1.592), 0.34, 10.0),
        (( 0.138, -0.046, 1.582), 0.04, 12.0),
    ]
    add_continuous_lock(
        "M04_L9_OuterBang_L", outer_bang_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.029, thickness=0.0058,
        taper_outline=0.0, root_outline_fade_t=0.12, suppress_side_edge_outline_until_t=0.36,
        crown_clamp_offset=0.0014,
    )

    # 9G. Clean Rounded M-Parting Crown-V Arches (softly arch 5-6 mm lower right over the
    # MannequinBody forehead hairline at z~1.69 so ZERO flat horizontal dark ledge appears!)
    part_root_l = [
        (( 0.000, -0.054, 1.774), 0.56, 0.0),
        (( 0.005, -0.098, 1.740), 0.98, 2.0),
        (( 0.010, -0.120, 1.702), 0.94, 3.0),
        (( 0.020, -0.124, 1.682), 0.58, 3.0),
        (( 0.030, -0.123, 1.672), 0.18, 2.0),
        (( 0.038, -0.121, 1.666), 0.03, 0.0),
    ]
    part_root_r = [
        (( 0.000, -0.054, 1.774), 0.52, 0.0),
        ((-0.005, -0.098, 1.740), 0.90, -2.0),
        ((-0.010, -0.120, 1.702), 0.86, -3.0),
        ((-0.020, -0.124, 1.682), 0.54, -3.0),
        ((-0.029, -0.123, 1.672), 0.16, -2.0),
        ((-0.036, -0.121, 1.666), 0.03, 0.0),
    ]
    # Small soft central M-parting tuft right at the apex of the V-part (matches Boundless Resolve!)
    part_center = [
        (( 0.000, -0.068, 1.762), 0.44, 0.0),
        (( 0.002, -0.106, 1.728), 0.82, 0.0),
        (( 0.003, -0.121, 1.696), 0.56, 0.0),
        (( 0.004, -0.123, 1.682), 0.04, 0.0),
    ]
    add_continuous_lock(
        "M04_L9_PartRoot_L", part_root_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.024, thickness=0.0046,
        taper_outline=0.14, root_outline_fade_t=0.22, suppress_side_edge_outline_until_t=0.52,
        apply_crown_clamp=False,
    )
    add_continuous_lock(
        "M04_L9_PartRoot_R", part_root_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.022, thickness=0.0046,
        taper_outline=0.14, root_outline_fade_t=0.22, suppress_side_edge_outline_until_t=0.52,
        apply_crown_clamp=False,
    )
    add_continuous_lock(
        "M04_L9_PartCenter", part_center, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.016, thickness=0.0042,
        taper_outline=0.18, root_outline_fade_t=0.30, suppress_side_edge_outline_until_t=0.58,
        apply_crown_clamp=False,
    )

    bpy.ops.wm.save_mainfile()
    print(f"M04_V5_BUILT objects={len(hair_col.objects)} atlas={atlas_path}")


if __name__ == "__main__":
    build_m04()
