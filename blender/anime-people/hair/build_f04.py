"""Author Phase 1 hairstyle F04 (Flipped layers — Orange Passion Mid-length Hair, F01 v9.2 standard).

v2 Sculpt Refinement:
- Smooth rounded anime crown dome (eliminates flat top plateau / boxy upper-side corners).
- Cohesive, soft outward-flipped layered lob silhouette matching Orange Passion Mid-length Hair.png:
  sleek head-hugging upper drape, gentle jaw/nape contour, refined layered outward flick at the
  collarbone/shoulder hem (z ≈ 1.316..1.346) with feathered tips — zero splayed spiky wings.
- Continuous side-to-back coverage closing the side jaw/neck gap (side strands drape naturally
  around the ear/side-neck and flip laterally outward rather than getting yanked backward).
- Smooth analytic shoulder/sweater clearance (zero discontinuous front-lock hook; clears chunky
  burgundy-sand shoulders & sleeves cleanly during Medium walk).
- Sweeping diagonal asymmetric bangs from off-center right part (x ≈ -0.024) curving gracefully
  across the forehead toward character's left (+X), flush against forehead (zero air tunnel).
- Full F01 v9.2 compliance: 3 flush radial depth tiers over compact hidden F04_InnerScalpCore,
  unified top-to-bottom strand detail, bold outer anime outlines (taper_outline=0.0), suppressed
  outlines on all undersides (k>=4) & sandwiched inner layers above s=0.78, 1024x1024 atlas
  (alpha=0.5, metro_hair_normal_smooth=0.85).

Run via:
  npm run blender:exec -- blender/anime-people/hair/F04.blend --script blender/anime-people/hair/build_f04.py
"""

from __future__ import annotations

import math
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "F04_hair_atlas.png"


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


def generate_f04_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas with unified top-to-bottom strand detail."""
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
        # Luminous cel tone from crown through outward-flipped tips
        root_ao = (1.0 - smoothstep(0.0, 0.08, v_top)) * 0.10
        tip_grad = smoothstep(0.84, 1.0, v_top) * 0.05
        tone = base_tone - root_ao - tip_grad

        # Longitudinal silk sub-strand ribbing continuous from top to bottom
        sub_rib = 0.032 * math.cos(
            (u_local - 0.5) * math.pi * 6.0
            + curve_dir * 0.50 * math.sin(v_top * math.pi * 1.4)
        )
        tone += sub_rib

        # Stylized scalloped anime angel-ring crown highlight + soft mid/flip sheen
        halo_u_mask = 1.0 - smoothstep(0.27, 0.47, abs(u_local - 0.50))
        scallop = (
            0.016 * math.sin((u_local - 0.5) * math.pi * 4.0)
            + 0.008 * math.cos((u_local - 0.5) * math.pi * 8.0)
        )
        halo_crown = math.exp(-(((v_top - (0.26 + scallop)) / 0.044) ** 2))
        halo_mid = math.exp(-(((v_top - (0.58 + 0.014 * math.cos((u_local - 0.5) * math.pi * 2.0))) / 0.070) ** 2)) * 0.62
        halo_flip = math.exp(-(((v_top - (0.81 + 0.012 * math.sin((u_local - 0.5) * math.pi * 2.0))) / 0.058) ** 2)) * 0.56
        # Hard, broken cel reflection inside the soft crown sheen.
        # Two tapered facets leave a narrow ink break on each swept lock.
        facet = max(0.0, 1.0 - abs(u_local - 0.36) / 0.19,
                    0.78 - abs(u_local - 0.63) / 0.14)
        glint = smoothstep(0.78 - 0.18 * facet, 0.90 - 0.18 * facet, halo_crown)
        tone += 0.105 * glint * smoothstep(0.02, 0.38, facet)
        tone += halo_amp * (halo_crown + halo_mid + halo_flip) * halo_u_mask

        # Crisp edge bevel framing the bold ink border
        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.025, 0.16, edge_dist)) * 0.070

        # Bold stylized anime ink border continuous from parting to tip
        root_ink_fade = smoothstep(0.015, 0.08, v_top)
        bw = border_width * (1.0 - 0.16 * smoothstep(0.86, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.48, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

        # Two delicate continuous flowing interior strand lines running top-to-bottom
        ink = edge_ink
        for u0, amp, freq, phase, lw0, str_mult in (
            (0.36, 0.040, 1.35, 0.25, 0.0082, 1.00),
            (0.67, 0.036, 1.55, 1.40, 0.0072, 0.78),
        ):
            if 0.06 <= v_top <= 0.94:
                t_seg = (v_top - 0.06) / 0.88
                u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                d_line = abs(u_local - u_curve)
                lw = lw0 * (1.0 - 0.24 * smoothstep(0.76, 1.0, t_seg))
                taper = smoothstep(0.0, 0.10, t_seg) * (1.0 - smoothstep(0.86, 1.0, t_seg))
                halo_break = 1.0 - 0.58 * halo_crown
                ink = max(
                    ink,
                    (1.0 - smoothstep(lw * 0.38, lw * 1.15, d_line))
                    * inner_line_strength
                    * str_mult
                    * taper
                    * halo_break,
                )

        # Clean anime tip ink
        if v_top > 0.958:
            ink = max(ink, smoothstep(0.958, 0.994, v_top) * 0.80)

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
                    halo_amp=0.16,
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
                    halo_amp=0.21,
                    edge_ink_strength=0.78,
                    border_width=0.021,
                    inner_line_strength=0.48,
                    curve_dir=-1.0,
                )
            else:
                u_l = (px - b2_end + 0.5) / max(1, size - b2_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.73,
                    halo_amp=0.26,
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

    old_img = bpy.data.images.get("F04_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("F04_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


def enforce_torso_shoulder_clearance(p: Vector, is_front_lock: bool = False) -> Vector:
    """Smooth analytic shoulder/sweater clearance (burgundy-sand) with ZERO sudden bend or cliff."""
    out = p.copy()

    if not is_front_lock:
        if out.z >= 1.46:
            return out
        # Smooth glide only for strands behind the neck/upper back (y > 0.015), leaving side-draping
        # ear/cheek-transition strands free to hang naturally and flare laterally outward!
        t_drop = smoothstep(1.46, 1.29, out.z)
        back_w = smoothstep(0.010, 0.065, out.y)
        arm_zone = math.exp(-(((abs(out.x) - 0.145) / 0.070) ** 2)) * smoothstep(1.41, 1.30, out.z)
        center_back_y = 0.062 + 0.056 * t_drop
        shoulder_back_y = 0.056 + 0.058 * t_drop + 0.022 * arm_zone
        side_w = smoothstep(0.045, 0.135, abs(out.x))
        min_back_y = center_back_y * (1.0 - side_w) + shoulder_back_y * side_w

        if out.y < min_back_y and back_w > 0.0:
            out.y += (min_back_y - out.y) * back_w

        # Gentle lateral clearance around upper trapezius / burgundy-sand sleeve caps
        if out.z < 1.37 and abs(out.x) > 0.080 and -0.05 <= out.y <= 0.080:
            t_sh = smoothstep(1.37, 1.30, out.z)
            min_abs_x = 0.114 + 0.028 * t_sh
            if abs(out.x) < min_abs_x:
                out.x = math.copysign(min_abs_x, out.x)
    else:
        # Smooth, continuous collar/clavicle clearance for front cheek locks (no hard |x| cliff!)
        if out.z < 1.39:
            t_drop = smoothstep(1.39, 1.30, out.z)
            # Only push forward smoothly if the lock is actually in the front-chest zone (y < -0.035)
            front_w = smoothstep(-0.025, -0.065, out.y) * (1.0 - smoothstep(0.115, 0.155, abs(out.x)))
            target_front_y = -0.072 - 0.018 * t_drop
            if out.y > target_front_y and front_w > 0.0:
                out.y = out.y * (1.0 - front_w) + target_front_y * front_w

    return out


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact skull-hugging inner scalp core (OutlineTaper=1.0, stops high at hairline & nape)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 28
    segs_v = 10
    cx, cy = 0.0, 0.004
    crown_z = 1.637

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

            max_phi = math.radians(39.0) * (1.0 - back_w) + math.radians(100.0) * back_w
            phi = t * max_phi
            r_skull = 0.106 * math.sin(phi)
            z = crown_z - 0.105 * (1.0 - math.cos(phi)) - 0.038 * (t ** 2.2) * back_w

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
    mesh = bpy.data.meshes.new("F04_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("F04_InnerScalpCore", mesh)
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
    root_outline_fade_t: float = 0.12,
    suppress_outline_until_t: float = 0.0,
    head_center_xy: tuple[float, float] = (0.0, 0.004),
) -> bpy.types.Object:
    """Build a solid, twist-free continuous crown-to-tip anime hair strand (F01 v9.2 contract)."""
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
            tip_fade = smoothstep(0.93, 1.0, t_v) * 0.36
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
                # Underside faces: disable inverted-hull outline completely (v_blender=0.0 -> uv1.y=1.0)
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


def flipped_lob_point(
    az_deg: float,
    s: float,
    layer_idx: float,
    z_bottom: float,
    az_drift_deg: float = 0.0,
    flip_out: float = 0.020,
    nape_tuck: float = 0.005,
    wave_az_deg: float = 2.0,
    wave_phase: float = 0.0,
    part_x_root: float = -0.010,
    part_y_root: float = 0.012,
) -> Vector:
    """Evaluate a sleek rounded-crown to soft-outward-flipped-tip spine for F04 layered lob."""
    cx, cy = 0.0, 0.004
    crown_z = 1.646 + layer_idx * 0.00030

    # Ultra-flush radial tier spacing (0.65mm crown -> 0.90mm fall)
    layer_crown_off = layer_idx * 0.00065
    layer_fall_off = layer_idx * 0.00090
    layer_r = layer_crown_off * (1.0 - smoothstep(0.32, 0.78, s)) + layer_fall_off * smoothstep(0.32, 0.78, s)

    # Parallel low-drift flow with subtle organic movement
    fall_k = smoothstep(0.32, 1.0, s)
    az_cur_deg = (
        az_deg
        + az_drift_deg * smoothstep(0.15, 0.95, s)
        + wave_az_deg * math.sin(fall_k * math.pi * 1.35 + wave_phase) * smoothstep(0.32, 0.98, s)
    )
    az = math.radians(az_cur_deg)

    # Smooth rounded elliptical skull dome (s in [0, 0.44]): true rounded apex, zero flat plateau!
    if s <= 0.44:
        u = s / 0.44
        phi = u * math.radians(88.0)
        # Smooth oval dome (slightly taller vertical radius 0.118 vs horizontal 0.110 -> sleek anime egg!)
        z_dome = crown_z - 0.118 * (1.0 - math.cos(phi))
        r_dome = (0.1095 + layer_r) * math.sin(phi)
        root_blend = smoothstep(0.0, 0.24, u)
        x_dome = cx + math.sin(az) * r_dome * 0.985
        y_dome = cy - math.cos(az) * r_dome * 0.995
        x = part_x_root * (1.0 - root_blend) + x_dome * root_blend
        y = part_y_root * (1.0 - root_blend) + y_dome * root_blend
        z = crown_z * (1.0 - root_blend) + z_dome * root_blend
        return Vector((x, y, z))

    # Below equator (s in (0.44, 1.0]): C1-smooth vertical drape -> subtle waist -> refined outward flip!
    u_fall = (s - 0.44) / 0.56
    phi_j = math.radians(88.0)
    z_join = crown_z - 0.118 * (1.0 - math.cos(phi_j))
    r_join = (0.1095 + layer_r) * math.sin(phi_j)

    # Smooth vertical drop with subtle curl deceleration at tip
    z_curve = u_fall - 0.032 * (u_fall ** 3.0) * smoothstep(0.65, 1.0, u_fall)
    z = z_join * (1.0 - z_curve) + z_bottom * z_curve

    # Gentle waist hug near ear/nape level, then cohesive soft outward flip in bottom third!
    waist_tuck = -nape_tuck * math.sin(clamp01(u_fall / 0.62) * math.pi) * (1.0 - smoothstep(0.48, 0.76, u_fall))
    outward_flip = flip_out * (smoothstep(0.36, 1.0, u_fall) ** 1.75)
    tip_kick = (0.004 + 0.12 * flip_out) * (smoothstep(0.76, 1.0, u_fall) ** 2.0)

    r = r_join + waist_tuck + outward_flip + tip_kick
    x_scale = 1.005 + 0.055 * smoothstep(0.40, 1.0, u_fall)
    y_scale = 0.995 + 0.025 * smoothstep(0.45, 1.0, u_fall)
    x = cx + math.sin(az) * r * x_scale
    y = cy - math.cos(az) * r * y_scale

    p = Vector((x, y, z))
    return enforce_torso_shoulder_clearance(p, is_front_lock=False)


def build_lob_lock(
    name: str,
    az_deg: float,
    layer_idx: float,
    z_bottom: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.030,
    thickness: float = 0.0056,
    az_drift_deg: float = 0.0,
    flip_out: float = 0.020,
    nape_tuck: float = 0.005,
    wave_az_deg: float = 2.0,
    wave_phase: float = 0.0,
    part_x_root: float = -0.010,
    part_y_root: float = 0.012,
    is_outer_trunk: bool = False,
    samples_per_seg: int = 3,
) -> bpy.types.Object:
    """Create one continuous flush crown-to-flipped-tip lob strand."""
    s_stops = [0.00, 0.08, 0.19, 0.31, 0.44, 0.58, 0.72, 0.84, 0.93, 1.00]
    # Cohesive plush lob body with clean crown-whorl root convergence (zero coplanar apex overlap)
    # A rounded underlayer supports the flipped ends. Reserve fine points
    # for the visible outer locks rather than stacking three rows of teeth.
    w_profile = [0.28, 0.74, 0.98, 1.05, 1.05, 1.03, 0.95, 0.72, 0.36, 0.05]
    if layer_idx < 6:
        w_profile[-3:] = [0.94, 0.76, 0.47]
        z_bottom += 0.006 * math.sin(math.radians(az_deg * 3.0))
    tilt_base = 1.8 if az_deg < 180.0 else (-1.8 if az_deg > 180.0 else 0.0)
    tilts = [
        0.0,
        tilt_base * 0.3,
        tilt_base * 0.7,
        tilt_base,
        tilt_base,
        tilt_base * 0.7,
        tilt_base * 0.5,
        tilt_base * 0.6,
        tilt_base * 0.8,
        tilt_base,
    ]

    ctrl = []
    for s, w, tilt in zip(s_stops, w_profile, tilts):
        p = flipped_lob_point(
            az_deg=az_deg,
            s=s,
            layer_idx=layer_idx,
            z_bottom=z_bottom,
            az_drift_deg=az_drift_deg,
            flip_out=flip_out,
            nape_tuck=nape_tuck,
            wave_az_deg=wave_az_deg,
            wave_phase=wave_phase,
            part_x_root=part_x_root,
            part_y_root=part_y_root,
        )
        ctrl.append(((p.x, p.y, p.z), w, tilt))

    if is_outer_trunk:
        suppress_t = 0.0
        eff_taper = 0.0
        root_fade = 0.12
    else:
        suppress_t = 0.78
        eff_taper = 0.04
        root_fade = 0.20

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
    )


def build_f04() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_f04_ink_atlas(ATLAS_PATH, size=2048)

    import sys
    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_INNER = (0.185, 0.445)
    BAND_MID   = (0.455, 0.715)
    BAND_OUTER = (0.725, 0.995)

    # ------------------------------------------------------------------
    # 0. COMPACT HIDDEN INNER SKULL CORE (OutlineTaper = 1.0)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # LAYERS 0..2 — FLUSH UNDER-CASCADE SEAM-SEAL (9 wide continuous crown-to-hem locks)
    # Wraps all the way around to the side ear/jawline (az=86..274) so side.png has ZERO V-gap!
    # ------------------------------------------------------------------
    inner_specs = [
        # (name, az, lyr, zb, hw, drift, flip, tuck, waz, ph, px_root, py_root)
        ("F04_L0_BackC",   180.0, 0, 1.318, 0.062,  0.0, 0.015, 0.005,  1.2, 0.2, -0.004,  0.032),
        ("F04_L1_BackL1",  152.0, 1, 1.320, 0.058, -0.8, 0.016, 0.005, -1.4, 0.6, -0.006,  0.026),
        ("F04_L1_BackR1",  208.0, 1, 1.320, 0.058,  0.8, 0.016, 0.005,  1.4, 1.0, -0.008,  0.026),
        ("F04_L2_BackL2",  126.0, 2, 1.324, 0.054,  1.5, 0.018, 0.005, -1.5, 1.3, -0.008,  0.016),
        ("F04_L2_BackR2",  234.0, 2, 1.324, 0.054, -1.5, 0.018, 0.005,  1.5, 1.7, -0.012,  0.016),
        ("F04_L2_SideL1",  104.0, 2, 1.328, 0.048,  2.0, 0.017, 0.004, -1.2, 0.5, -0.010,  0.002),
        ("F04_L2_SideR1",  256.0, 2, 1.328, 0.048, -2.0, 0.017, 0.004,  1.2, 0.9, -0.014,  0.002),
        ("F04_L2_SideL2",   86.0, 2, 1.334, 0.040,  1.5, 0.012, 0.003, -1.0, 0.8, -0.012, -0.012),
        ("F04_L2_SideR2",  274.0, 2, 1.334, 0.040, -1.5, 0.012, 0.003,  1.0, 1.2, -0.018, -0.012),
    ]
    for name, az, lyr, zb, hw, drift, flip, tuck, waz, ph, px_r, py_r in inner_specs:
        build_lob_lock(
            name=name, az_deg=az, layer_idx=lyr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0052,
            az_drift_deg=drift, flip_out=flip, nape_tuck=tuck,
            wave_az_deg=waz, wave_phase=ph,
            part_x_root=px_r, part_y_root=py_r,
            is_outer_trunk=False, samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # LAYERS 3..5 — FLUSH MID-STRAND FILL (8 continuous parallel locks)
    # ------------------------------------------------------------------
    mid_specs = [
        ("F04_L3_MidL1",   166.0, 3, 1.322, 0.044, -0.5, 0.018, 0.005,  1.4, 0.4, -0.005,  0.028),
        ("F04_L3_MidR1",   194.0, 3, 1.322, 0.044,  0.5, 0.018, 0.005, -1.4, 0.8, -0.008,  0.028),
        ("F04_L4_MidL2",   140.0, 4, 1.326, 0.042,  0.8, 0.020, 0.005, -1.6, 1.1, -0.008,  0.018),
        ("F04_L4_MidR2",   220.0, 4, 1.326, 0.042, -0.8, 0.020, 0.005,  1.6, 1.5, -0.012,  0.018),
        ("F04_L5_MidL3",   116.0, 5, 1.330, 0.040,  1.5, 0.022, 0.004, -1.5, 0.7, -0.010,  0.004),
        ("F04_L5_MidR3",   244.0, 5, 1.330, 0.040, -1.5, 0.022, 0.004,  1.5, 1.1, -0.015,  0.004),
        ("F04_L5_SideL",    94.0, 5, 1.336, 0.036,  1.5, 0.017, 0.003, -1.2, 1.4, -0.012, -0.010),
        ("F04_L5_SideR",   266.0, 5, 1.336, 0.036, -1.5, 0.017, 0.003,  1.2, 1.8, -0.018, -0.010),
    ]
    for name, az, lyr, zb, hw, drift, flip, tuck, waz, ph, px_r, py_r in mid_specs:
        build_lob_lock(
            name=name, az_deg=az, layer_idx=lyr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_MID,
            half_width=hw, thickness=0.0054,
            az_drift_deg=drift, flip_out=flip, nape_tuck=tuck,
            wave_az_deg=waz, wave_phase=ph,
            part_x_root=px_r, part_y_root=py_r,
            is_outer_trunk=False, samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # LAYERS 6..7 — PARALLEL SCULPTED OUTER LAYERED FLIPPED STRANDS (13 cohesive strands!)
    # Refined soft outward flip (flip_out=0.018..0.028) — sleek cohesive lob silhouette with
    # layered outer feathered tips matching Orange Passion Mid-length Hair.png!
    # ------------------------------------------------------------------
    outer_specs = [
        ("F04_L6_StrandC",   180.0, 6.4, 1.333, 0.032,  0.4, 0.020, 0.005,  1.6, 0.5, -0.005,  0.024),
        ("F04_L6_StrandL1",  164.0, 6.2, 1.328, 0.030, -0.4, 0.022, 0.005, -1.7, 0.9, -0.007,  0.022),
        ("F04_L6_StrandR1",  196.0, 6.2, 1.319, 0.030,  0.4, 0.022, 0.005,  1.7, 1.2, -0.010,  0.022),
        ("F04_L6_StrandL2",  148.0, 6.0, 1.342, 0.029,  0.4, 0.024, 0.005, -1.8, 1.5, -0.009,  0.016),
        ("F04_L6_StrandR2",  212.0, 6.0, 1.331, 0.029, -0.4, 0.024, 0.005,  1.8, 1.8, -0.012,  0.016),
        ("F04_L7_StrandL3",  132.0, 7.0, 1.334, 0.029,  1.0, 0.026, 0.005, -1.8, 2.0, -0.010,  0.008),
        ("F04_L7_StrandR3",  228.0, 7.0, 1.346, 0.029, -1.0, 0.026, 0.005,  1.8, 2.3, -0.014,  0.008),
        ("F04_L7_SideL1",    115.0, 7.2, 1.321, 0.028,  1.5, 0.028, 0.004, -1.6, 0.4, -0.011, -0.002),
        ("F04_L7_SideR1",    245.0, 7.2, 1.330, 0.028, -1.5, 0.028, 0.004,  1.6, 0.7, -0.017, -0.002),
        ("F04_L7_SideL2",     99.0, 7.3, 1.347, 0.027,  1.8, 0.024, 0.004, -1.4, 1.0, -0.013, -0.012),
        ("F04_L7_SideR2",    261.0, 7.3, 1.340, 0.027, -1.8, 0.024, 0.004,  1.4, 1.3, -0.019, -0.012),
        ("F04_L7_SideL3",     84.0, 7.4, 1.344, 0.026,  1.5, 0.017, 0.003, -1.0, 1.6, -0.014, -0.022),
        ("F04_L7_SideR3",    276.0, 7.4, 1.332, 0.026, -1.5, 0.017, 0.003,  1.0, 1.9, -0.020, -0.022),
    ]
    for name, az, lyr, zb, hw, drift, flip, tuck, waz, ph, px_r, py_r in outer_specs:
        build_lob_lock(
            name=name, az_deg=az, layer_idx=lyr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_OUTER,
            half_width=hw, thickness=0.0058,
            az_drift_deg=drift, flip_out=flip, nape_tuck=tuck,
            wave_az_deg=waz, wave_phase=ph,
            part_x_root=px_r, part_y_root=py_r,
            is_outer_trunk=True, samples_per_seg=3,
        )

    # ------------------------------------------------------------------
    # LAYER 8 — MULTI-STRAND FRONT CHEEK / JAW CLUSTERS (6 sculpted strands, 3 per side!)
    # Smooth, continuous, hook-free side-to-cheek curtain flow matching Orange Passion!
    # ------------------------------------------------------------------
    def clear_front(pts: list[tuple[tuple[float, float, float], float, float]]) -> list[tuple[tuple[float, float, float], float, float]]:
        out = []
        for (x, y, z), r, tilt in pts:
            p = enforce_torso_shoulder_clearance(Vector((x, y, z)), is_front_lock=True)
            out.append(((p.x, p.y, p.z), r, tilt))
        return out

    # 8A. Side-ear bridge strands (sit cleanly at y ≈ -0.028..-0.020 bridging CheekBack to SideL3/R3!)
    side_bridge_l = [
        ((-0.014, -0.016, 1.644), 0.44,  0.0),
        (( 0.032, -0.022, 1.637), 0.92,  3.0),
        (( 0.070, -0.026, 1.613), 1.04,  4.0),   # Convex mid-crown arch
        (( 0.098, -0.028, 1.568), 1.05,  5.0),
        (( 0.111, -0.030, 1.500), 1.02,  4.0),
        (( 0.110, -0.030, 1.434), 0.94,  0.0),
        (( 0.115, -0.028, 1.378), 0.72,  5.0),
        (( 0.128, -0.024, 1.346), 0.34,  9.0),
        (( 0.136, -0.020, 1.334), 0.07,  12.0),
    ]
    side_bridge_r = [
        ((-0.022, -0.016, 1.644), 0.44,  0.0),
        ((-0.050, -0.022, 1.633), 0.92, -3.0),
        ((-0.076, -0.026, 1.610), 1.04, -4.0),
        ((-0.100, -0.028, 1.566), 1.05, -5.0),
        ((-0.112, -0.030, 1.498), 1.02, -4.0),
        ((-0.111, -0.030, 1.432), 0.94,  0.0),
        ((-0.116, -0.028, 1.376), 0.72, -5.0),
        ((-0.128, -0.024, 1.344), 0.34, -9.0),
        ((-0.136, -0.020, 1.332), 0.07, -12.0),
    ]
    add_continuous_lock(
        "F04_L8_SideBridge_L", side_bridge_l, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.026, thickness=0.0056,
        taper_outline=0.02, root_outline_fade_t=0.14,
    )
    add_continuous_lock(
        "F04_L8_SideBridge_R", side_bridge_r, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.026, thickness=0.0056,
        taper_outline=0.02, root_outline_fade_t=0.14,
    )

    # 8B. Secondary cheek-layer strands nestled flush behind front cheek locks (gentle outward lob flick)
    cheek_back_l = clear_front([
        ((-0.016, -0.030, 1.644), 0.40,  0.0),
        (( 0.028, -0.042, 1.636), 0.90,  3.0),
        (( 0.064, -0.050, 1.612), 1.02,  4.0),
        (( 0.094, -0.054, 1.568), 1.04,  5.0),
        (( 0.109, -0.052, 1.500), 1.00,  4.0),
        (( 0.107, -0.054, 1.434), 0.90,  0.0),
        (( 0.110, -0.054, 1.380), 0.68,  4.0),
        (( 0.120, -0.052, 1.348), 0.32,  9.0),
        (( 0.128, -0.050, 1.336), 0.06,  12.0),
    ])
    cheek_back_r = clear_front([
        ((-0.024, -0.030, 1.644), 0.40,  0.0),
        ((-0.052, -0.042, 1.631), 0.90, -3.0),
        ((-0.076, -0.050, 1.608), 1.02, -4.0),
        ((-0.098, -0.054, 1.564), 1.04, -5.0),
        ((-0.110, -0.052, 1.498), 1.00, -4.0),
        ((-0.108, -0.054, 1.432), 0.90,  0.0),
        ((-0.111, -0.054, 1.378), 0.68, -4.0),
        ((-0.120, -0.052, 1.346), 0.32, -9.0),
        ((-0.128, -0.050, 1.334), 0.06, -12.0),
    ])
    add_continuous_lock(
        "F04_L8_CheekBack_L", cheek_back_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.025, thickness=0.0058,
        taper_outline=0.0, root_outline_fade_t=0.12,
    )
    add_continuous_lock(
        "F04_L8_CheekBack_R", cheek_back_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.025, thickness=0.0058,
        taper_outline=0.0, root_outline_fade_t=0.12,
    )

    # 8C. Primary cheek/jaw-framing front locks (sleek Orange Passion face-frame!)
    # Character's left (+X, viewer's right): hangs sleekly past cheek/jaw with subtle gentle outward tip
    cheek_front_l = clear_front([
        ((-0.018, -0.044, 1.643), 0.38,  0.0),
        (( 0.022, -0.060, 1.633), 0.88,  3.0),
        (( 0.058, -0.072, 1.606), 1.02,  5.0),
        (( 0.088, -0.076, 1.562), 1.04,  5.0),
        (( 0.104, -0.072, 1.496), 0.98,  4.0),
        (( 0.101, -0.074, 1.432), 0.86, -2.0),
        (( 0.098, -0.076, 1.380), 0.60, -2.0),
        (( 0.102, -0.076, 1.350), 0.26,  4.0),
        (( 0.108, -0.074, 1.338), 0.06,  8.0),
    ])
    # Character's right (-X, viewer's left): curves softly around jaw then subtly flips out at tip
    cheek_front_r = clear_front([
        ((-0.026, -0.044, 1.643), 0.38,  0.0),
        ((-0.050, -0.060, 1.629), 0.86, -3.0),
        ((-0.074, -0.072, 1.602), 1.00, -5.0),
        ((-0.095, -0.074, 1.560), 1.02, -5.0),
        ((-0.105, -0.070, 1.496), 0.96, -4.0),
        ((-0.101, -0.074, 1.432), 0.84,  3.0),
        ((-0.096, -0.078, 1.382), 0.60,  4.0),
        ((-0.104, -0.076, 1.352), 0.26, -5.0),
        ((-0.112, -0.074, 1.342), 0.06, -9.0),
    ])
    add_continuous_lock(
        "F04_L8_CheekFront_L", cheek_front_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.025, thickness=0.0062,
        taper_outline=0.0, root_outline_fade_t=0.12,
    )
    add_continuous_lock(
        "F04_L8_CheekFront_R", cheek_front_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.025, thickness=0.0062,
        taper_outline=0.0, root_outline_fade_t=0.12,
    )

    # ------------------------------------------------------------------
    # LAYER 9 — FLUSH ASYMMETRIC SWEEPING BANGS (ORANGE PASSION SIGNATURE DIAGONAL SWOOP!)
    # Sweeps gracefully from off-center right part (x ≈ -0.026) diagonally across the forehead
    # toward character's left (+X) with soft curved feathered tips (no vertical sawteeth!).
    # ------------------------------------------------------------------
    # 9A. Flush inner forehead parting arches (seal hairline behind bangs; outline suppressed upper half)
    part_arch_l = [
        ((-0.024, -0.052, 1.639), 0.48,  0.0),
        (( 0.008, -0.078, 1.616), 0.98,  2.0),
        (( 0.042, -0.104, 1.582), 0.94,  4.0),
        (( 0.074, -0.098, 1.538), 0.76,  4.0),
        (( 0.092, -0.082, 1.490), 0.46,  2.0),
        (( 0.090, -0.080, 1.454), 0.10, -4.0),
    ]
    part_arch_r = [
        ((-0.028, -0.052, 1.639), 0.46,  0.0),
        ((-0.046, -0.078, 1.614), 0.94, -2.0),
        ((-0.066, -0.102, 1.576), 0.88, -4.0),
        ((-0.085, -0.092, 1.534), 0.68, -4.0),
        ((-0.094, -0.080, 1.486), 0.38, -2.0),
        ((-0.090, -0.078, 1.452), 0.08,  4.0),
    ]
    add_continuous_lock(
        "F04_L9_PartArch_L", part_arch_l, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.027, thickness=0.0050,
        taper_outline=0.10, root_outline_fade_t=0.20, suppress_outline_until_t=0.56,
    )
    add_continuous_lock(
        "F04_L9_PartArch_R", part_arch_r, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.026, thickness=0.0050,
        taper_outline=0.10, root_outline_fade_t=0.20, suppress_outline_until_t=0.56,
    )

    # 9B. Signature curved sweeping diagonal main bang (swoops gracefully from right part across center!)
    sweep_bang_main = [
        ((-0.026, -0.054, 1.640), 0.46,  0.0),
        ((-0.026, -0.086, 1.612), 1.04,  4.0),
        ((-0.022, -0.114, 1.574), 1.12,  6.0),
        ((-0.004, -0.123, 1.532), 0.92,  6.0),
        (( 0.020, -0.123, 1.500), 0.48,  4.0),
        (( 0.042, -0.119, 1.484), 0.05,  2.0),
    ]
    add_continuous_lock(
        "F04_L9_SweepBangMain", sweep_bang_main, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.030, thickness=0.0062,
        taper_outline=0.0, root_outline_fade_t=0.10,
    )

    # 9C. Delicate right-edge curved wisp hugging beside the main sweep (viewer's left brow)
    sweep_bang_r = [
        ((-0.032, -0.054, 1.639), 0.36,  0.0),
        ((-0.046, -0.084, 1.610), 0.80, -3.0),
        ((-0.056, -0.108, 1.572), 0.78, -3.0),
        ((-0.050, -0.116, 1.538), 0.42,  2.0),
        ((-0.036, -0.118, 1.518), 0.05,  5.0),
    ]
    add_continuous_lock(
        "F04_L9_SweepBangR", sweep_bang_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.020, thickness=0.0050,
        taper_outline=0.0, root_outline_fade_t=0.12,
    )

    # 9D. Layered upper-left diagonal sweep bang (nestles above/right of main sweep, twin-feather arc!)
    sweep_bang_l1 = [
        ((-0.016, -0.054, 1.640), 0.42,  0.0),
        (( 0.004, -0.086, 1.614), 0.96,  4.0),
        (( 0.026, -0.114, 1.576), 1.00,  6.0),
        (( 0.048, -0.118, 1.536), 0.72,  5.0),
        (( 0.062, -0.115, 1.508), 0.28,  3.0),
        (( 0.070, -0.111, 1.494), 0.05,  1.0),
    ]
    add_continuous_lock(
        "F04_L9_SweepBangL1", sweep_bang_l1, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.026, thickness=0.0058,
        taper_outline=0.0, root_outline_fade_t=0.10,
    )

    # 9E. Outer-left sweeping curtain transition bang (flows smoothly into left cheek-frame)
    sweep_bang_l2 = [
        ((-0.008, -0.050, 1.641), 0.42,  0.0),
        (( 0.026, -0.080, 1.616), 0.98,  4.0),
        (( 0.060, -0.105, 1.574), 1.04,  6.0),
        (( 0.086, -0.095, 1.516), 0.82,  4.0),
        (( 0.094, -0.085, 1.462), 0.46, -2.0),
        (( 0.088, -0.084, 1.424), 0.05, -6.0),
    ]
    add_continuous_lock(
        "F04_L9_SweepBangL2", sweep_bang_l2, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.026, thickness=0.0058,
        taper_outline=0.0, root_outline_fade_t=0.10,
    )

    # 9F. Right temple curtain sweep (grounds viewer's left temple flush into right cheek lock)
    curtain_r = [
        ((-0.030, -0.050, 1.640), 0.40,  0.0),
        ((-0.054, -0.076, 1.614), 0.94, -4.0),
        ((-0.080, -0.096, 1.568), 0.96, -5.0),
        ((-0.098, -0.084, 1.504), 0.78, -4.0),
        ((-0.100, -0.078, 1.448), 0.44,  2.0),
        ((-0.092, -0.080, 1.412), 0.05,  6.0),
    ]
    add_continuous_lock(
        "F04_L9_CurtainR", curtain_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.025, thickness=0.0058,
        taper_outline=0.0, root_outline_fade_t=0.10,
    )

    # 9G. Tiny hairline parting wisps (soften the off-center part vertex seamlessly)
    part_root_l = [
        ((-0.024, -0.084, 1.610), 0.24, 0.0),
        ((-0.008, -0.106, 1.586), 0.42, 0.0),
        (( 0.012, -0.114, 1.564), 0.22, 0.0),
        (( 0.024, -0.116, 1.548), 0.05, 0.0),
    ]
    part_root_r = [
        ((-0.028, -0.084, 1.610), 0.22, 0.0),
        ((-0.038, -0.105, 1.586), 0.38, 0.0),
        ((-0.050, -0.110, 1.564), 0.18, 0.0),
        ((-0.056, -0.109, 1.550), 0.05, 0.0),
    ]
    add_continuous_lock(
        "F04_L9_PartRoot_L", part_root_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=2, base_half_width=0.016, thickness=0.0040,
        taper_outline=0.45, root_outline_fade_t=0.25,
    )
    add_continuous_lock(
        "F04_L9_PartRoot_R", part_root_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=2, base_half_width=0.016, thickness=0.0040,
        taper_outline=0.45, root_outline_fade_t=0.25,
    )

    bpy.ops.wm.save_mainfile()
    print(f"F04_V3_BUILT objects={len(hair_col.objects)} atlas={atlas_path}")


if __name__ == "__main__":
    build_f04()
