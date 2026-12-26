"""Author Phase 1 hairstyle F05 (Half-up waves / Polyphonic Variations Long Hair — v4, F01 v9.2 standard).

v4 Refinements (addressing live WebGL light-dye verification):
- Replaces floating off-shoulder front chopsticks with Polyphonic Variations-faithful face/jaw
  framing + behind-ear transition bridges (`L9_BehindEarBridge`, `L9_SideNeckWave`, `L9_JawFrame`):
  zero mid-air spikes ahead of the chest/arms, zero bare side-view jaw/neck triangle gap, and
  lush A-line waves cascading smoothly behind the shoulders (`burgundy-sand` / `Medium walk` safe).
- Replaces stiff `/\\` tent bangs with soft arched M-curve center parting + rounded S-curved
  curtain bangs + inner brow-to-cheek curtain tendrils that cover the apex hairline bar cleanly.
- Adds 3 sculpted, visibly fanned layered temple wing feathers per side (`TempleWingUpper`,
  `TempleWingMid`, `TempleWingLow`) so the Polyphonic Variations feathered temple silhouette reads
  unmistakably in Front and Front-3/4 views.
- Preserves the verified-clean back half-up temple sweep, sculpted hair-wrap knot, 7-strand wavy
  half-up overlay tail, U-curved lower cascade, unified top-to-bottom sheen, and 0 crown striping.

Run via:
  npm run blender:exec -- blender/anime-people/hair/F05.blend --script blender/anime-people/hair/build_f05.py
"""

from __future__ import annotations

import math
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "F05_hair_atlas.png"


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


def generate_f05_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas with unified top-to-bottom silky wave detail."""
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
        root_ao = (1.0 - smoothstep(0.0, 0.075, v_top)) * 0.11
        tip_grad = smoothstep(0.82, 1.0, v_top) * 0.05
        tone = base_tone - root_ao - tip_grad

        # Subtle longitudinal sub-strand silky ribbing across entire strand height
        sub_rib = 0.032 * math.cos(
            (u_local - 0.5) * math.pi * 6.0
            + curve_dir * 0.65 * math.sin(v_top * math.pi * 1.6)
        )
        tone += sub_rib

        # Upper crown angel-ring highlight + silky mid and lower wave sheen bands
        halo_u_mask = 1.0 - smoothstep(0.28, 0.47, abs(u_local - 0.50))
        halo_crown = math.exp(
            -(((v_top - (0.21 + 0.012 * math.sin((u_local - 0.5) * math.pi * 2.0))) / 0.042) ** 2)
        )
        halo_mid = (
            math.exp(
                -(((v_top - (0.54 + 0.016 * math.cos((u_local - 0.5) * math.pi * 2.0))) / 0.068) ** 2)
            )
            * 0.74
        )
        halo_lower = (
            math.exp(
                -(((v_top - (0.78 + 0.014 * math.sin((u_local - 0.5) * math.pi * 2.0))) / 0.060) ** 2)
            )
            * 0.56
        )
        tone += halo_amp * (halo_crown + halo_mid + halo_lower) * halo_u_mask

        # Crisp edge bevel framing the bold stylized anime ink border
        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.025, 0.16, edge_dist)) * 0.072

        # Continuous bold stylized anime ink border from parting to tip
        root_ink_fade = smoothstep(0.015, 0.08, v_top)
        bw = border_width * (1.0 - 0.16 * smoothstep(0.86, 1.0, v_top))
        edge_ink = (
            (1.0 - smoothstep(bw * 0.48, bw * 1.15, edge_dist))
            * edge_ink_strength
            * root_ink_fade
        )

        # Two delicate continuous flowing sub-strand lines from upper head to lower tips
        ink = edge_ink
        for u0, amp, freq, phase, lw0, str_mult in (
            (0.35, 0.048, 1.45, 0.25, 0.0082, 1.00),
            (0.67, 0.042, 1.65, 1.40, 0.0072, 0.80),
        ):
            if 0.06 <= v_top <= 0.94:
                t_seg = (v_top - 0.06) / 0.88
                u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                d_line = abs(u_local - u_curve)
                lw = lw0 * (1.0 - 0.24 * smoothstep(0.75, 1.0, t_seg))
                taper = smoothstep(0.0, 0.10, t_seg) * (1.0 - smoothstep(0.86, 1.0, t_seg))
                halo_break = 1.0 - 0.55 * halo_crown
                ink = max(
                    ink,
                    (1.0 - smoothstep(lw * 0.38, lw * 1.15, d_line))
                    * inner_line_strength
                    * str_mult
                    * taper
                    * halo_break,
                )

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
                part_crease = (
                    0.14
                    * math.exp(-(((u0 - 0.50) / 0.08) ** 2))
                    * (1.0 - smoothstep(0.20, 0.55, v_top))
                )
                final_tone = 0.60 - 0.07 * v_top - part_crease
            elif px < b1_end:
                u_l = (px - b0_end + 0.5) / max(1, b1_end - b0_end)
                final_tone = eval_strand_pixel(
                    u_l,
                    v_top,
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
                    u_l,
                    v_top,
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
                    u_l,
                    v_top,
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

    old_img = bpy.data.images.get("F05_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new(
        "F05_HairAtlas", width=size, height=size, alpha=True, float_buffer=False
    )
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


def enforce_torso_shoulder_clearance(p: Vector, is_front_lock: bool = False) -> Vector:
    """Smooth, high-starting shoulder/sweater clearance (z=1.48->1.20) preventing burgundy-sand clipping."""
    out = p.copy()

    if not is_front_lock:
        if out.z >= 1.48:
            return out
        t_drop = smoothstep(1.48, 1.20, out.z)
        arm_zone = math.exp(-(((abs(out.x) - 0.155) / 0.074) ** 2)) * smoothstep(1.44, 1.24, out.z)
        center_back_y = 0.058 + 0.064 * t_drop
        shoulder_back_y = 0.050 + 0.066 * t_drop + 0.028 * arm_zone
        side_w = smoothstep(0.05, 0.14, abs(out.x))
        min_back_y = center_back_y * (1.0 - side_w) + shoulder_back_y * side_w

        if out.y > -0.02 and out.y < min_back_y:
            push = (min_back_y - out.y) * smoothstep(-0.02, 0.04, out.y)
            out.y += push
    else:
        if out.z < 1.38:
            t_drop = smoothstep(1.38, 1.20, out.z)
            max_front_y = -0.064 - 0.028 * t_drop
            if abs(out.x) < 0.160 and out.y > max_front_y:
                out.y = max_front_y
            if 1.18 <= out.z <= 1.36 and 0.105 <= abs(out.x) <= 0.180 and out.y > -0.072:
                out.y = min(out.y, -0.072)

    return out


def build_hidden_scalp_core(
    hair_col: bpy.types.Collection, hair_mat: bpy.types.Material
) -> bpy.types.Object:
    """Compact skull-hugging inner core (stops high at hairline & nape, OutlineTaper=1.0)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 24
    segs_v = 9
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

            # Stops slightly higher right at front hairline (37 deg) so no dark scalp band peeks under center part
            max_phi = math.radians(37.0) * (1.0 - back_w) + math.radians(100.0) * back_w
            phi = t * max_phi
            r_skull = 0.107 * math.sin(phi)
            z = crown_z - 0.103 * (1.0 - math.cos(phi)) - 0.040 * (t ** 2.2) * back_w

            x = cx + math.sin(az) * r_skull * 0.96
            y = cy - math.cos(az) * r_skull * 0.98
            row.append(bm.verts.new(Vector((x, y, z))))
        grid.append(row)

    for iv in range(segs_v):
        for iu in range(segs_u):
            f = bm.faces.new(
                (grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu])
            )
            u0 = 0.01 + (iu / segs_u) * 0.16
            u1 = 0.01 + ((iu + 1) / segs_u) * 0.16
            v0 = 1.0 - (iv / segs_v)
            v1 = 1.0 - ((iv + 1) / segs_v)
            for loop, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("F05_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("F05_InnerScalpCore", mesh)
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
    ref_out_override: Vector | None = None,
) -> bpy.types.Object:
    """Build a solid, twist-free continuous sculpted anime hair strand with clean outline taper."""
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

        if ref_out_override is not None:
            out_dir = ref_out_override.normalized()
        else:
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
                ramp = smoothstep(
                    suppress_outline_until_t, min(0.95, suppress_outline_until_t + 0.14), t_v
                )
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
                # Disable inverted-hull outlines on ALL ribbon undersides (k >= 4)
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
    """Evaluate a silky, gently waving crown-to-tip 3D spine point with clean clearance under the half-up sweep."""
    cx, cy = 0.0, 0.004
    crown_z = 1.639 + layer_idx * 0.00028

    # Tight flush radial tier spacing (0.60-0.95 mm)
    layer_crown_off = layer_idx * 0.00060
    layer_fall_off = layer_idx * 0.00095
    layer_r = (
        layer_crown_off * (1.0 - smoothstep(0.30, 0.78, s))
        + layer_fall_off * smoothstep(0.30, 0.78, s)
    )

    fall_k = smoothstep(0.24, 1.0, s)
    shared_sway = 3.2 * math.sin(fall_k * math.pi * 2.0 - 0.30) * smoothstep(0.28, 0.96, s)
    az_cur_deg = (
        az_deg
        + az_drift_deg * smoothstep(0.10, 0.92, s)
        + shared_sway
        + wave_az_deg * math.sin(fall_k * math.pi * 2.15 + wave_phase) * smoothstep(0.26, 0.96, s)
    )
    az = math.radians(az_cur_deg)

    # Flush rounded skull dome (s in [0, 0.36]), tucked gently tighter across the half-up
    # sweep band so the sleek swept-back upper-temple strands ride 100% cleanly OVER L6/L7!
    if s <= 0.36:
        u = s / 0.36
        phi = u * math.radians(80.0)
        z = crown_z - 0.112 * (1.0 - math.cos(phi))
        sweep_band = math.exp(-(((u - 0.90) / 0.25) ** 2))
        r_dome = (0.110 + layer_r - 0.0048 * sweep_band) * math.sin(phi)
        root_blend = smoothstep(0.0, 0.36, u)
        x_dome = cx + math.sin(az) * r_dome * 0.972
        y_dome = cy - math.cos(az) * r_dome * 0.990
        arch_puff = 0.0026 * math.sin(u * math.pi) * smoothstep(0.0, 0.28, u)
        x = x_dome * root_blend
        y = part_y_root * (1.0 - root_blend) + y_dome * root_blend
        z = (crown_z - 0.002) * (1.0 - root_blend) + (z + arch_puff) * root_blend
        return Vector((x, y, z))

    # Below crown join (s in (0.36, 1.0]): continuous smooth gravity drape + soft A-line wave flare
    u_fall = (s - 0.36) / 0.64
    phi_j = math.radians(80.0)
    z_join = crown_z - 0.112 * (1.0 - math.cos(phi_j))
    sweep_exit = 0.0040 * (1.0 - smoothstep(0.0, 0.16, u_fall))
    r_join = (0.110 + layer_r - sweep_exit) * math.sin(phi_j)

    z = z_join * (1.0 - u_fall) + z_bottom * u_fall

    shoulder_glide = 0.017 * smoothstep(0.04, 0.70, u_fall)
    s_wave_r = (
        wave_rad
        * math.sin(u_fall * math.pi * 2.15 + wave_phase * 0.4)
        * smoothstep(0.16, 0.94, u_fall)
    )
    soft_hem_bloom = (0.012 + extra_flare) * (u_fall ** 1.70)
    tip_tuck = -0.004 * smoothstep(0.84, 1.0, u_fall)

    # Let adjacent locks turn together at the shoulder, then fan out in groups.
    turn = smoothstep(0.30, 0.95, u_fall)
    r = r_join + shoulder_glide + s_wave_r + soft_hem_bloom + tip_tuck
    r += 0.009 * math.sin(2.5 * math.pi * u_fall + 0.4 * wave_phase) * turn
    z += 0.012 * math.sin(4.0 * az + 0.7 * wave_phase) * turn
    x = cx + math.sin(az) * r * (1.01 + 0.11 * (u_fall ** 1.35))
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
    half_width: float = 0.030,
    thickness: float = 0.0054,
    az_drift_deg: float = 0.0,
    wave_az_deg: float = 5.0,
    wave_rad: float = 0.006,
    wave_phase: float = 0.0,
    part_y_root: float = 0.015,
    extra_flare: float = 0.004,
    is_outer_trunk: bool = False,
    suppress_until_override: float | None = None,
) -> bpy.types.Object:
    """Create one continuous flush crown-to-tip wavy hair strand."""
    if is_outer_trunk:
        s_stops = [0.00, 0.06, 0.15, 0.26, 0.38, 0.54, 0.70, 0.84, 0.94, 1.00]
        w_profile = [0.40, 0.76, 0.98, 1.05, 1.06, 1.04, 0.96, 0.78, 0.44, 0.05]
        samples = 2
    else:
        s_stops = [0.00, 0.09, 0.22, 0.36, 0.54, 0.72, 0.88, 1.00]
        w_profile = [0.42, 0.82, 1.02, 1.06, 1.04, 0.96, 0.68, 0.06]
        samples = 2

    tilt_base = 2.0 if az_deg < 180.0 else (-2.0 if az_deg > 180.0 else 0.0)
    tilts = [tilt_base * (0.2 + 0.8 * math.sin(s * math.pi)) for s in s_stops]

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
        suppress_t = suppress_until_override if suppress_until_override is not None else 0.0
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
        samples_per_seg=samples,
        base_half_width=half_width,
        thickness=thickness,
        taper_outline=eff_taper,
        root_outline_fade_t=root_fade,
        suppress_outline_until_t=suppress_t,
    )


def clear_pts(
    pts: list[tuple[tuple[float, float, float], float, float]],
    is_front_lock: bool = False,
) -> list[tuple[tuple[float, float, float], float, float]]:
    out = []
    for (x, y, z), r, tilt in pts:
        p = enforce_torso_shoulder_clearance(Vector((x, y, z)), is_front_lock=is_front_lock)
        out.append(((p.x, p.y, p.z), r, tilt))
    return out


def mirror_x_pts(
    pts: list[tuple[tuple[float, float, float], float, float]],
    x_jitter: float = 0.0,
    z_jitter: float = 0.0,
) -> list[tuple[tuple[float, float, float], float, float]]:
    out = []
    n = len(pts)
    for idx, ((x, y, z), r, tilt) in enumerate(pts):
        t = idx / max(1, n - 1)
        out.append(((-x + x_jitter * t, y, z + z_jitter * t), r, -tilt))
    return out


def build_f05() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_f05_ink_atlas(ATLAS_PATH, size=2048)

    import sys

    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_INNER = (0.185, 0.445)
    BAND_MID = (0.455, 0.715)
    BAND_OUTER = (0.725, 0.995)

    # ------------------------------------------------------------------
    # 0. COMPACT HIDDEN INNER SKULL CORE (OutlineTaper = 1.0)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # LAYERS 0..2 — FLUSH UNDER-CASCADE SEAM-SEAL (7 wide continuous wavy locks)
    # Organic U-curved romantic hem (longest at center back, softly rising toward shoulders)
    # ------------------------------------------------------------------
    inner_specs = [
        ("F05_L0_BackC",   180.0, 0, 1.146, 0.066,  0.0,  4.2, 0.005, 0.3,  0.038),
        ("F05_L1_BackL1",  152.0, 1, 1.154, 0.062, -1.0, -4.6, 0.005, 0.7,  0.032),
        ("F05_L1_BackR1",  208.0, 1, 1.154, 0.062,  1.0,  4.6, 0.005, 1.1,  0.032),
        ("F05_L2_BackL2",  126.0, 2, 1.168, 0.058,  2.5, -4.8, 0.006, 1.4,  0.018),
        ("F05_L2_BackR2",  234.0, 2, 1.168, 0.058, -2.5,  4.8, 0.006, 1.8,  0.018),
        ("F05_L2_SideL",   104.0, 2, 1.184, 0.056,  4.5, -4.2, 0.006, 0.6,  0.002),
        ("F05_L2_SideR",   256.0, 2, 1.184, 0.056, -4.5,  4.2, 0.006, 1.0,  0.002),
    ]
    for name, az, lyr, zb, hw, drift, waz, wr, ph, py_root in inner_specs:
        build_cascade_lock(
            name=name,
            az_deg=az,
            layer_idx=lyr,
            z_bottom=zb,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=BAND_INNER,
            half_width=hw,
            thickness=0.0050,
            az_drift_deg=drift,
            wave_az_deg=waz,
            wave_rad=wr,
            wave_phase=ph,
            part_y_root=py_root,
            extra_flare=0.002,
            is_outer_trunk=False,
        )

    # ------------------------------------------------------------------
    # LAYERS 3..5 — FLUSH MID-STRAND FILL (6 continuous parallel wavy locks)
    # ------------------------------------------------------------------
    mid_specs = [
        ("F05_L3_MidL1",   166.0, 3, 1.152, 0.046, -0.5,  4.8, 0.006, 0.5,  0.034),
        ("F05_L3_MidR1",   194.0, 3, 1.152, 0.046,  0.5, -4.8, 0.006, 0.9,  0.034),
        ("F05_L4_MidL2",   138.0, 4, 1.166, 0.044,  1.5, -5.2, 0.006, 1.2,  0.020),
        ("F05_L4_MidR2",   222.0, 4, 1.166, 0.044, -1.5,  5.2, 0.006, 1.6,  0.020),
        ("F05_L5_SideL",   112.0, 5, 1.184, 0.040,  4.0, -4.6, 0.006, 0.8, -0.002),
        ("F05_L5_SideR",   248.0, 5, 1.184, 0.040, -4.0,  4.6, 0.006, 1.2, -0.002),
    ]
    for name, az, lyr, zb, hw, drift, waz, wr, ph, py_root in mid_specs:
        build_cascade_lock(
            name=name,
            az_deg=az,
            layer_idx=lyr,
            z_bottom=zb,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=BAND_MID,
            half_width=hw,
            thickness=0.0052,
            az_drift_deg=drift,
            wave_az_deg=waz,
            wave_rad=wr,
            wave_phase=ph,
            part_y_root=py_root,
            extra_flare=0.004,
            is_outer_trunk=False,
        )

    # ------------------------------------------------------------------
    # LAYERS 6..7 — UNIFIED PARALLEL OUTER LOWER WAVY STRANDS (11 crown-to-tip strands)
    # On the side-back strands crossed by the swept-back half-up gather (z ≈ 1.54),
    # outlines ramp in cleanly right below the sweep band (suppress_until_override=0.38)
    # so zero underlying dark vertical outline bars ever stab through the swept-back gather!
    # ------------------------------------------------------------------
    outer_specs = [
        ("F05_L6_StrandC",   180.0, 6, 1.142, 0.034,  0.5,  5.6, 0.006, 0.6,  0.034, 0.42),
        ("F05_L6_StrandL1",  162.0, 6, 1.152, 0.032, -0.5, -5.6, 0.006, 0.9,  0.028, 0.42),
        ("F05_L6_StrandR1",  198.0, 6, 1.152, 0.032,  0.5,  5.6, 0.006, 1.2,  0.028, 0.42),
        ("F05_L6_StrandL2",  144.0, 6, 1.164, 0.031,  0.5, -6.0, 0.007, 1.5,  0.020, 0.40),
        ("F05_L6_StrandR2",  216.0, 6, 1.164, 0.031, -0.5,  6.0, 0.007, 1.8,  0.020, 0.40),
        ("F05_L7_StrandL3",  126.0, 7, 1.176, 0.030,  2.0, -6.0, 0.007, 2.0,  0.008, 0.40),
        ("F05_L7_StrandR3",  234.0, 7, 1.176, 0.030, -2.0,  6.0, 0.007, 2.3,  0.008, 0.40),
        ("F05_L7_SideL1",    110.0, 7, 1.190, 0.029,  3.5, -5.4, 0.007, 0.4, -0.004, 0.38),
        ("F05_L7_SideR1",    250.0, 7, 1.190, 0.029, -3.5,  5.4, 0.007, 0.7, -0.004, 0.38),
        ("F05_L7_SideL2",     92.0, 7, 1.202, 0.031,  5.5, -4.8, 0.007, 1.0, -0.015, 0.34),
        ("F05_L7_SideR2",    268.0, 7, 1.202, 0.031, -5.5,  4.8, 0.007, 1.3, -0.015, 0.34),
    ]
    for name, az, lyr, zb, hw, drift, waz, wr, ph, py_root, sup_t in outer_specs:
        build_cascade_lock(
            name=name,
            az_deg=az,
            layer_idx=lyr,
            z_bottom=zb,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=BAND_OUTER,
            half_width=hw,
            thickness=0.0052,
            az_drift_deg=drift,
            wave_az_deg=waz,
            wave_rad=wr,
            wave_phase=ph,
            part_y_root=py_root,
            extra_flare=0.006,
            is_outer_trunk=True,
            suppress_until_override=sup_t,
        )

    # ------------------------------------------------------------------
    # LAYER 8 — HALF-UP GATHERED SYSTEM (Swept-Back Upper-Temple Strands +
    # Sculpted Gathered Knot Wrap + 7-Strand Sleek Wavy Half-Up Overlay Tail)
    # ------------------------------------------------------------------
    # 8A. Upper-temple strands sweeping cleanly OVER the recessed side-back crown
    # Sleek, flush temple contour (zero side shelf/bulge!) while staying cleanly outside L6/L7.
    sweep_upper_l = [
        ((0.003, -0.006, 1.644), 0.38,  0.0),
        ((0.045, -0.010, 1.637), 0.90,  4.0),
        ((0.082, -0.002, 1.615), 1.04,  8.0),
        ((0.111,  0.022, 1.584), 1.04, 10.0),
        ((0.102,  0.076, 1.564), 0.94,  6.0),
        ((0.060,  0.114, 1.554), 0.78,  2.0),
        ((0.012,  0.127, 1.548), 0.44,  0.0),
    ]
    sweep_mid_l = [
        ((0.003, -0.024, 1.644), 0.36,  0.0),
        ((0.043, -0.036, 1.635), 0.88,  6.0),
        ((0.080, -0.030, 1.608), 1.06, 12.0),
        ((0.113,  0.002, 1.572), 1.06, 14.0),
        ((0.112,  0.056, 1.548), 0.98, 10.0),
        ((0.076,  0.106, 1.544), 0.80,  4.0),
        ((0.014,  0.128, 1.545), 0.46,  0.0),
    ]
    sweep_low_l = [
        ((0.004, -0.034, 1.642), 0.34,  0.0),
        ((0.045, -0.044, 1.628), 0.84,  8.0),
        ((0.083, -0.036, 1.594), 1.00, 14.0),
        ((0.114,  0.000, 1.548), 1.00, 14.0),
        ((0.112,  0.054, 1.530), 0.90, 10.0),
        ((0.074,  0.105, 1.534), 0.74,  4.0),
        ((0.014,  0.126, 1.538), 0.40,  0.0),
    ]
    for tag, pts_l, hw, band, suppress in (
        ("SweepUpper", sweep_upper_l, 0.026, BAND_OUTER, 0.0),
        ("SweepMid",   sweep_mid_l,   0.027, BAND_OUTER, 0.0),
        ("SweepLow",   sweep_low_l,   0.024, BAND_OUTER, 0.0),
    ):
        pts_r = mirror_x_pts(pts_l)
        add_continuous_lock(
            f"F05_L8_{tag}_L", pts_l, hair_col, hair_mat,
            uv_band=band, samples_per_seg=3, base_half_width=hw, thickness=0.0060,
            taper_outline=0.0, root_outline_fade_t=0.14, suppress_outline_until_t=suppress,
        )
        add_continuous_lock(
            f"F05_L8_{tag}_R", pts_r, hair_col, hair_mat,
            uv_band=band, samples_per_seg=3, base_half_width=hw, thickness=0.0060,
            taper_outline=0.0, root_outline_fade_t=0.14, suppress_outline_until_t=suppress,
        )

    # 8B. Sculpted Half-Up Gathered Knot Wrap Band (sleek horizontal hair-wrap tie)
    knot_wrap_pts = [
        ((-0.036, 0.114, 1.543), 0.52, 0.0),
        ((-0.028, 0.132, 1.545), 0.98, 0.0),
        ((-0.012, 0.142, 1.546), 1.08, 0.0),
        (( 0.000, 0.145, 1.546), 1.10, 0.0),
        (( 0.012, 0.142, 1.546), 1.08, 0.0),
        (( 0.028, 0.132, 1.545), 0.98, 0.0),
        (( 0.036, 0.114, 1.543), 0.52, 0.0),
    ]
    add_continuous_lock(
        "F05_L8_HalfUpKnotWrap", knot_wrap_pts, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.014, thickness=0.0066,
        taper_outline=0.0, root_outline_fade_t=0.08,
        ref_out_override=Vector((0.0, 1.0, 0.16)),
    )
    knot_wrap_low = [
        ((-0.032, 0.114, 1.531), 0.46, 0.0),
        ((-0.022, 0.131, 1.533), 0.92, 0.0),
        (( 0.000, 0.141, 1.534), 1.02, 0.0),
        (( 0.022, 0.131, 1.533), 0.92, 0.0),
        (( 0.032, 0.114, 1.531), 0.46, 0.0),
    ]
    add_continuous_lock(
        "F05_L8_HalfUpKnotWrapLow", knot_wrap_low, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=2, base_half_width=0.011, thickness=0.0054,
        taper_outline=0.08, root_outline_fade_t=0.10,
        ref_out_override=Vector((0.0, 1.0, -0.10)),
    )

    # 8C. Multi-Strand Sleek Wavy Half-Up Overlay Tail (7 continuous strands in 2 depth tiers)
    # Flows smoothly out of the gathered knot with zero side-view sky gap behind the tie,
    # graceful organic S-waves (NOT a stiff triangular cone!), and staggered pointed tips.
    def make_halfup_tail_strand(
        x_fan: float,
        y_arch_add: float,
        z_tip: float,
        wave_x_amp: float,
        wave_y_amp: float,
        phase: float,
        is_inner_seal: bool = False,
        n_pts: int = 8,
    ) -> list[tuple[tuple[float, float, float], float, float]]:
        pts = []
        w_curve = [0.50, 0.92, 1.08, 1.06, 0.96, 0.78, 0.44, 0.05]
        for i in range(n_pts):
            t = i / (n_pts - 1)
            # Sleeker, closer arch so zero sky gap peeks between tail and lower hair in side view!
            arch_out = 0.020 * math.sin(min(1.0, t * 2.2) * math.pi * 0.5) * (1.0 - 0.15 * t)
            z = 1.545 + 0.005 * math.sin(min(1.0, t * 3.2) * math.pi) * (1.0 - t)
            z = z * (1.0 - t ** 1.04) + z_tip * (t ** 1.04)
            # Smooth S-curved gentle flare instead of abrupt triangle
            fan_k = smoothstep(0.15, 0.88, t) ** 1.22
            wave_k = smoothstep(0.14, 0.96, t)
            x = x_fan * fan_k + 0.012 * math.sin(2 * math.pi * t) * wave_k + wave_x_amp * math.sin(t * math.pi * 2.2 + phase) * wave_k
            y = (
                0.123
                + arch_out
                + y_arch_add * smoothstep(0.08, 0.45, t)
                + 0.024 * (t ** 1.30)
                + wave_y_amp * math.sin(t * math.pi * 2.2 + phase * 0.7) * wave_k
            )
            p = enforce_torso_shoulder_clearance(Vector((x, y, z)), is_front_lock=False)
            min_tail_y = (0.124 if is_inner_seal else 0.130) + 0.026 * smoothstep(0.15, 0.85, t)
            if t > 0.12 and p.y < min_tail_y:
                p.y = min_tail_y
            tilt = (5.0 if x_fan > 0 else (-5.0 if x_fan < 0 else 0.0)) * smoothstep(0.15, 0.85, t)
            pts.append(((p.x, p.y, p.z), w_curve[i], tilt))
        return pts

    # Inner seam-seal layer (closes any tiny side-view gap under the knot; outline suppressed above 0.72)
    for name, xf, ya, zt, wxa, wya, ph, hw in (
        ("F05_L8_HalfUpTail_InL",  0.022, -0.009, 1.242,  0.008, 0.004, 0.4, 0.036),
        ("F05_L8_HalfUpTail_InR", -0.022, -0.009, 1.242, -0.008, 0.004, 1.0, 0.036),
    ):
        add_continuous_lock(
            name,
            make_halfup_tail_strand(xf, ya, zt, wxa, wya, ph, is_inner_seal=True),
            hair_col, hair_mat,
            uv_band=BAND_MID, samples_per_seg=2, base_half_width=hw, thickness=0.0054,
            taper_outline=0.06, root_outline_fade_t=0.16, suppress_outline_until_t=0.72,
        )

    # Outer hero 5-strand wavy half-up overlay tail (sleek flowing S-waves + bold outlines!)
    for name, xf, ya, zt, wxa, wya, ph, hw in (
        ("F05_L8_HalfUpTail_C",    0.000,  0.006, 1.208,  0.012, 0.006, 0.2, 0.028),
        ("F05_L8_HalfUpTail_L1",   0.034,  0.003, 1.226, -0.012, 0.006, 0.9, 0.026),
        ("F05_L8_HalfUpTail_R1",  -0.034,  0.003, 1.226,  0.012, 0.006, 1.5, 0.026),
        ("F05_L8_HalfUpTail_L2",   0.058, -0.001, 1.256,  0.013, 0.005, 2.0, 0.023),
        ("F05_L8_HalfUpTail_R2",  -0.058, -0.001, 1.256, -0.013, 0.005, 2.6, 0.023),
    ):
        add_continuous_lock(
            name,
            make_halfup_tail_strand(xf, ya, zt, wxa, wya, ph, is_inner_seal=False),
            hair_col, hair_mat,
            uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=hw, thickness=0.0058,
            taper_outline=0.0, root_outline_fade_t=0.10,
        )

    # ------------------------------------------------------------------
    # LAYER 9 — SIDE-NECK / BEHIND-EAR TRANSITION & JAW-FRAMING CLUSTERS (6 strands, 3 per side)
    # Matches Polyphonic Variations Long Hair: closes the side-view bare jaw/neck triangle
    # completely and frames the jawline & neck cleanly while the long silky mass flows smoothly
    # BEHIND the shoulders (ZERO floating front chopstick spikes, ZERO burgundy-sand clipping!).
    # ------------------------------------------------------------------
    # 9A. Behind-ear transition bridge (seals jaw/neck side profile & glides seamlessly behind shoulder)
    behind_ear_l = clear_pts([
        ((0.002, -0.004, 1.641), 0.44,  0.0),
        ((0.044, -0.008, 1.634), 0.90,  3.0),
        ((0.078, -0.010, 1.610), 1.04,  4.0),
        ((0.104, -0.006, 1.564), 1.06,  5.0),
        ((0.112,  0.004, 1.498), 1.04,  4.0),
        ((0.110,  0.022, 1.430), 0.98,  2.0),
        ((0.122,  0.056, 1.358), 0.90,  0.0),
        ((0.140,  0.088, 1.288), 0.72,  4.0),
        ((0.156,  0.104, 1.226), 0.36,  8.0),
        ((0.162,  0.108, 1.188), 0.05, 10.0),
    ], is_front_lock=False)
    behind_ear_r = clear_pts(
        mirror_x_pts(behind_ear_l, x_jitter=0.006, z_jitter=0.004), is_front_lock=False
    )
    add_continuous_lock(
        "F05_L9_BehindEarBridge_L", behind_ear_l, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.028, thickness=0.0054,
        taper_outline=0.02, root_outline_fade_t=0.14, suppress_outline_until_t=0.45,
    )
    add_continuous_lock(
        "F05_L9_BehindEarBridge_R", behind_ear_r, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.028, thickness=0.0054,
        taper_outline=0.02, root_outline_fade_t=0.14, suppress_outline_until_t=0.45,
    )

    # 9B. Side-neck flowing A-line wave (emerges cleanly behind the jaw, frames both sides of the
    # neck in front view like Polyphonic Variations, and flows smoothly behind the outer shoulder!)
    side_neck_l = clear_pts([
        ((0.002, -0.018, 1.641), 0.40,  0.0),
        ((0.042, -0.026, 1.632), 0.88,  3.0),
        ((0.074, -0.030, 1.608), 1.02,  4.0),
        ((0.102, -0.024, 1.562), 1.04,  5.0),
        ((0.110, -0.014, 1.494), 1.02,  4.0),
        ((0.102,  0.006, 1.426), 0.96,  2.0),
        ((0.116,  0.044, 1.356), 0.88,  4.0),
        ((0.136,  0.078, 1.286), 0.68,  8.0),
        ((0.154,  0.098, 1.224), 0.34, 12.0),
        ((0.164,  0.104, 1.184), 0.05, 14.0),
    ], is_front_lock=False)
    side_neck_r = clear_pts(
        mirror_x_pts(side_neck_l, x_jitter=-0.006, z_jitter=0.006), is_front_lock=False
    )
    add_continuous_lock(
        "F05_L9_SideNeckWave_L", side_neck_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.027, thickness=0.0060,
        taper_outline=0.0, root_outline_fade_t=0.12, suppress_outline_until_t=0.38,
    )
    add_continuous_lock(
        "F05_L9_SideNeckWave_R", side_neck_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.027, thickness=0.0060,
        taper_outline=0.0, root_outline_fade_t=0.12, suppress_outline_until_t=0.38,
    )

    # 9C. Flush jaw/ear-front framing lock (tapers smoothly along jaw/cheek — zero mid-air float!)
    jaw_frame_l = [
        ((0.002, -0.032, 1.640), 0.36,  0.0),
        ((0.038, -0.046, 1.628), 0.84,  3.0),
        ((0.072, -0.052, 1.598), 0.96,  4.0),
        ((0.098, -0.042, 1.552), 0.96,  4.0),
        ((0.104, -0.034, 1.494), 0.82,  0.0),
        ((0.096, -0.046, 1.444), 0.48, -6.0),
        ((0.080, -0.062, 1.414), 0.05, -12.0),
    ]
    jaw_frame_r = [
        ((-0.002, -0.032, 1.640), 0.36,  0.0),
        ((-0.038, -0.048, 1.628), 0.86, -3.0),
        ((-0.072, -0.062, 1.594), 1.00, -4.0),
        ((-0.096, -0.054, 1.546), 1.00, -4.0),
        ((-0.102, -0.040, 1.494), 0.84,  0.0),
        ((-0.096, -0.050, 1.442), 0.48,  6.0),
        ((-0.082, -0.064, 1.412), 0.05, 12.0),
    ]
    add_continuous_lock(
        "F05_L9_JawFrame_L", jaw_frame_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.022, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.14,
    )
    add_continuous_lock(
        "F05_L9_JawFrame_R", jaw_frame_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.022, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.14,
    )

    # ------------------------------------------------------------------
    # LAYER 10 — POLYPHONIC VARIATIONS SOFT ARCHED M-CURVE PARTING,
    # S-CURVED CURTAIN BANGS, FANNED TEMPLE WING FEATHERS & JAW WISPS
    # Grounded flush to canonical woman forehead:
    #   z=1.63: y=-0.058, z=1.61: y=-0.077, z=1.57: y=-0.107, z=1.52@x=0.10: y=-0.052
    # ------------------------------------------------------------------
    # 10A. Inner M-curve arched curtain tendrils (round out the forehead apex so ZERO stiff
    # /\ tent or dark hairline bar shows, curving smoothly down then gently out near cheekbones!)
    inner_curtain_l = [
        ((0.001, -0.062, 1.631), 0.48,  0.0),
        ((0.006, -0.091, 1.606), 0.98,  2.0),
        ((0.018, -0.112, 1.578), 1.02,  4.0),
        ((0.034, -0.113, 1.545), 0.88,  2.0),
        ((0.054, -0.102, 1.514), 0.54, -4.0),
        ((0.074, -0.088, 1.494), 0.22, -8.0),
        ((0.086, -0.078, 1.488), 0.04, -10.0),
    ]
    inner_curtain_r = [
        ((-0.001, -0.062, 1.631), 0.48,  0.0),
        ((-0.006, -0.091, 1.606), 0.96, -2.0),
        ((-0.016, -0.112, 1.578), 0.98, -4.0),
        ((-0.028, -0.113, 1.544), 0.82, -2.0),
        ((-0.036, -0.110, 1.510), 0.46,  6.0),
        ((-0.044, -0.106, 1.490), 0.18, 10.0),
        ((-0.054, -0.100, 1.484), 0.04, 12.0),
    ]
    add_continuous_lock(
        "F05_L10_InnerCurtain_L", inner_curtain_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.024, thickness=0.0054,
        taper_outline=0.04, root_outline_fade_t=0.14,
    )
    add_continuous_lock(
        "F05_L10_InnerCurtain_R", inner_curtain_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.023, thickness=0.0054,
        taper_outline=0.04, root_outline_fade_t=0.14,
    )

    # 10B. Main Polyphonic Variations Rounded S-Curved Sweeping Curtain Bangs
    # Arches HIGH & ROUNDED near center parting (z=1.638->1.624->1.592), then sweeps smoothly
    # down across outer brow/temple and flicks softly outward/backward above the ear!
    bang_l = [
        ((0.003, -0.052, 1.638), 0.44,  0.0),
        ((0.028, -0.080, 1.622), 1.00,  4.0),
        ((0.058, -0.102, 1.588), 1.14,  8.0),
        ((0.088, -0.092, 1.540), 1.06, 10.0),
        ((0.110, -0.056, 1.496), 0.78, 10.0),
        ((0.122, -0.020, 1.474), 0.36,  8.0),
        ((0.124,  0.010, 1.466), 0.05,  4.0),
    ]
    bang_r = [
        ((-0.003, -0.052, 1.638), 0.44,  0.0),
        ((-0.026, -0.080, 1.622), 0.98, -4.0),
        ((-0.054, -0.101, 1.586), 1.12, -6.0),
        ((-0.082, -0.083, 1.534), 1.04, -6.0),
        ((-0.096, -0.060, 1.482), 0.76,  4.0),
        ((-0.100, -0.060, 1.448), 0.36, 12.0),
        ((-0.096, -0.064, 1.428), 0.05, 16.0),
    ]
    add_continuous_lock(
        "F05_L10_CurtainBang_L", bang_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.032, thickness=0.0064,
        taper_outline=0.0, root_outline_fade_t=0.10,
    )
    add_continuous_lock(
        "F05_L10_CurtainBang_R", bang_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.031, thickness=0.0064,
        taper_outline=0.0, root_outline_fade_t=0.10,
    )

    # 10C. Visibly Fanned Layered Temple Wing Feathers (3 per side: Upper, Mid, Low!)
    # Matches Polyphonic Variations Long Hair's iconic layered feathery wing silhouette in Front & 3/4!
    wing_up_l = [
        ((0.004, -0.034, 1.640), 0.34,  0.0),
        ((0.044, -0.048, 1.628), 0.84,  4.0),
        ((0.082, -0.050, 1.598), 0.96,  8.0),
        ((0.110, -0.030, 1.564), 0.82, 12.0),
        ((0.128, -0.006, 1.548), 0.44, 16.0),
        ((0.142,  0.014, 1.546), 0.05, 18.0),
    ]
    wing_up_r = [
        ((-0.004, -0.034, 1.640), 0.34,  0.0),
        ((-0.044, -0.048, 1.628), 0.82, -4.0),
        ((-0.080, -0.050, 1.596), 0.94, -8.0),
        ((-0.108, -0.034, 1.562), 0.78, -12.0),
        ((-0.126, -0.014, 1.544), 0.40, -16.0),
        ((-0.138,  0.004, 1.542), 0.05, -18.0),
    ]
    wing_mid_l = [
        ((0.004, -0.042, 1.638), 0.32,  0.0),
        ((0.044, -0.060, 1.622), 0.80,  4.0),
        ((0.082, -0.064, 1.584), 0.94,  8.0),
        ((0.112, -0.042, 1.540), 0.78, 12.0),
        ((0.128, -0.018, 1.514), 0.40, 16.0),
        ((0.140,  0.000, 1.508), 0.05, 18.0),
    ]
    wing_mid_r = [
        ((-0.004, -0.042, 1.638), 0.32,  0.0),
        ((-0.044, -0.060, 1.622), 0.78, -4.0),
        ((-0.080, -0.064, 1.582), 0.90, -8.0),
        ((-0.110, -0.046, 1.536), 0.74, -12.0),
        ((-0.126, -0.026, 1.506), 0.38, -16.0),
        ((-0.136, -0.012, 1.498), 0.05, -18.0),
    ]
    wing_low_l = [
        ((0.022, -0.062, 1.624), 0.26,  0.0),
        ((0.066, -0.074, 1.588), 0.66,  6.0),
        ((0.102, -0.058, 1.536), 0.76,  8.0),
        ((0.118, -0.036, 1.492), 0.48, 10.0),
        ((0.132, -0.020, 1.472), 0.05, 14.0),
    ]
    wing_low_r = [
        ((-0.022, -0.062, 1.624), 0.26,  0.0),
        ((-0.066, -0.074, 1.588), 0.66, -6.0),
        ((-0.100, -0.060, 1.534), 0.74, -8.0),
        ((-0.116, -0.042, 1.486), 0.46, -10.0),
        ((-0.128, -0.030, 1.464), 0.05, -14.0),
    ]
    for tag, pts, hw in (
        ("TempleWingUp_L",  wing_up_l,  0.023),
        ("TempleWingUp_R",  wing_up_r,  0.022),
        ("TempleWingMid_L", wing_mid_l, 0.022),
        ("TempleWingMid_R", wing_mid_r, 0.021),
        ("TempleWingLow_L", wing_low_l, 0.018),
        ("TempleWingLow_R", wing_low_r, 0.018),
    ):
        add_continuous_lock(
            f"F05_L10_{tag}", pts, hair_col, hair_mat,
            uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=hw, thickness=0.0054,
            taper_outline=0.0, root_outline_fade_t=0.14,
        )

    # 10D. Flush M-Curve Center-Parting Root Seal (completely eliminates flat dark apex bar!)
    part_root_l = [
        ((0.000, -0.084, 1.612), 0.48, 0.0),
        ((0.004, -0.110, 1.586), 0.76, 0.0),
        ((0.016, -0.116, 1.566), 0.50, 0.0),
        ((0.032, -0.113, 1.548), 0.05, 0.0),
    ]
    part_root_r = [
        ((0.000, -0.084, 1.612), 0.48, 0.0),
        ((-0.004, -0.110, 1.586), 0.74, 0.0),
        ((-0.016, -0.116, 1.566), 0.48, 0.0),
        ((-0.032, -0.112, 1.548), 0.05, 0.0),
    ]
    add_continuous_lock(
        "F05_L10_PartRoot_L", part_root_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=2, base_half_width=0.024, thickness=0.0044,
        taper_outline=0.65, root_outline_fade_t=0.25,
    )
    add_continuous_lock(
        "F05_L10_PartRoot_R", part_root_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=2, base_half_width=0.024, thickness=0.0044,
        taper_outline=0.65, root_outline_fade_t=0.25,
    )

    bpy.ops.wm.save_mainfile()
    print(f"F05_V4_BUILT objects={len(hair_col.objects)} atlas={atlas_path}")


if __name__ == "__main__":
    build_f05()
