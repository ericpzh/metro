"""Author Phase 1 hairstyle F02 (Tulip bob / Unfussed — F01 v9.2 continuous anime sculpt standard).

F02 v2 Refined Tulip Bob Architecture:
- Classic commuter chin-length rounded bob curving smoothly inward toward the jaw and nape like
  a tulip petal, paired with airy varied-width side-swept breathing bangs over clean forehead
  breathing gaps (modeled closely on Unfussed.png to the approved F01 v9.2 standard).
- ZERO monolithic outer dome slab: 3 flush radial depth tiers of continuous crown-to-tip sculpted
  strands stacked over a compact hidden F02_InnerScalpCore (stopping high at hairline & nape,
  OutlineTaper = 1.0).
- Unified top-to-bottom strand detail, silky multi-sub-strand ribbing, smooth anime angel-ring
  sheen, and bold stylized ink outlines (`taper_outline=0.0` on outer strands, `uv1.y=1.0`
  suppression on ALL ribbon undersides `k >= 4` and sandwiched inner layers above `s = 0.78` so
  zero dark zebra stripes poke through in light dyes).
- Physically grounded flush forehead/temple/cheek fit with explicit convex mid-crown control points
  on all front-side splines, seamless cheek-to-side-to-nape bridge (zero 3/4 slit or side notch),
  and clean upper-hairline coverage so breathing gaps reveal pure forehead skin.

Run via:
  npm run blender:exec -- blender/anime-people/hair/F02.blend --script blender/anime-people/hair/build_f02.py
"""

from __future__ import annotations

import math
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "F02_hair_atlas.png"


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


def generate_f02_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas tuned for a silky chin-length Tulip bob.

    Unified top-to-bottom strand detail:
    - Band 0 [0.00..0.18]: compact hidden InnerScalpCore base tone with soft crown parting crease.
    - Band 1 [0.18..0.45]: inner under-layer strands (softly shadowed inner tulip cup tips).
    - Band 2 [0.45..0.72]: mid-layer strands with consistent silky ribbing and clean ink borders.
    - Band 3 [0.72..1.00]: hero outer strands & airy bangs with bold stylized anime ink borders,
      two continuous gently curving interior strand dividers, and silky anime angel-ring sheen.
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
        # Consistent luminous cel tone from crown through curved-in tulip tips
        root_ao = (1.0 - smoothstep(0.0, 0.080, v_top)) * 0.105
        tip_grad = smoothstep(0.78, 1.0, v_top) * 0.075
        tone = base_tone - root_ao - tip_grad

        # Longitudinal silky sub-strand light/dark ribbing (unified crown-to-tip detail)
        sub_rib = 0.028 * math.cos(
            (u_local - 0.5) * math.pi * 6.0
            + curve_dir * 0.50 * math.sin(v_top * math.pi * 1.35)
        )
        tone += sub_rib

        # Silky anime bob angel-ring specular highlight (smooth crown/brow band + soft cheek gleam)
        halo_u_mask = 1.0 - smoothstep(0.28, 0.47, abs(u_local - 0.50))
        halo_wave = 0.011 * math.sin((u_local - 0.5) * math.pi * 2.0)
        halo_crown = math.exp(-(((v_top - (0.28 + halo_wave)) / 0.052) ** 2))
        halo_cheek = math.exp(-(((v_top - (0.62 + 0.012 * math.cos((u_local - 0.5) * math.pi * 2.0))) / 0.080) ** 2)) * 0.56
        # Hard, broken cel reflection inside the soft crown sheen.
        # Two tapered facets leave a narrow ink break on each swept lock.
        facet = max(0.0, 1.0 - abs(u_local - 0.36) / 0.19,
                    0.78 - abs(u_local - 0.63) / 0.14)
        glint = smoothstep(0.78 - 0.18 * facet, 0.90 - 0.18 * facet, halo_crown)
        tone += 0.105 * glint * smoothstep(0.02, 0.38, facet)
        tone += halo_amp * (halo_crown + halo_cheek) * halo_u_mask

        # Crisp edge bevel framing the bold ink border
        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.024, 0.155, edge_dist)) * 0.066

        # Continuous bold stylized anime ink border from right below parting to tip
        root_ink_fade = smoothstep(0.015, 0.08, v_top)
        bw = border_width * (1.0 - 0.14 * smoothstep(0.86, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.48, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

        # Two delicate continuous flowing interior sub-strand lines (v = 0.06..0.94)
        ink = edge_ink
        for u0, amp, freq, phase, lw0, str_mult in (
            (0.35, 0.040, 1.25, 0.25, 0.0080, 1.00),
            (0.66, 0.036, 1.40, 1.40, 0.0070, 0.78),
        ):
            if 0.06 <= v_top <= 0.94:
                t_seg = (v_top - 0.06) / 0.88
                u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                d_line = abs(u_local - u_curve)
                lw = lw0 * (1.0 - 0.24 * smoothstep(0.76, 1.0, t_seg))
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
                final_tone = 0.58 - 0.07 * v_top - part_crease
            elif px < b1_end:
                u_l = (px - b0_end + 0.5) / max(1, b1_end - b0_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.62,
                    halo_amp=0.13,
                    edge_ink_strength=0.68,
                    border_width=0.020,
                    inner_line_strength=0.38,
                    curve_dir=1.0,
                )
            elif px < b2_end:
                u_l = (px - b1_end + 0.5) / max(1, b2_end - b1_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.68,
                    halo_amp=0.19,
                    edge_ink_strength=0.78,
                    border_width=0.021,
                    inner_line_strength=0.46,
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
                    inner_line_strength=0.54,
                    curve_dir=1.0,
                )

            r, g, b, a = tone_to_srgb_hair(final_tone)
            idx = row_off + px * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

    old_img = bpy.data.images.get("F02_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("F02_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact skull-hugging inner core stopping high at hairline and nape (OutlineTaper = 1.0)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 28
    segs_v = 10
    cx, cy = 0.0, 0.001
    crown_z = 1.644

    grid = []
    for iv in range(segs_v + 1):
        t = iv / segs_v
        row = []
        for iu in range(segs_u + 1):
            u_c = iu / segs_u
            ang_front = (u_c - 0.5) * 2.0 * math.pi
            az = ang_front % (2.0 * math.pi)
            abs_front = abs(ang_front)
            back_w = smoothstep(math.radians(32.0), math.radians(88.0), abs_front)

            max_phi = math.radians(36.0) * (1.0 - back_w) + math.radians(94.0) * back_w
            phi = t * max_phi
            r_skull = 0.110 * math.sin(phi)
            z = crown_z - 0.109 * (1.0 - math.cos(phi)) - 0.026 * (t ** 2.1) * back_w

            x = cx + math.sin(az) * r_skull * 0.965
            y = cy - math.cos(az) * r_skull * 0.985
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
                # v_blender = 0.0 -> uv1.y = 1.0 -> zero inverted-hull outline
                loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("F02_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("F02_InnerScalpCore", mesh)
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
    head_center_xy: tuple[float, float] = (0.0, 0.001),
) -> bpy.types.Object:
    """Build a solid, twist-free continuous crown-to-tip anime hair strand.

    Ribbon undersides (k >= 4) ALWAYS receive `v_blender = 0.0` (`uv1.y = 1.0`) so inverted-hull
    outlines never stab through upper/outer hair surfaces in light dyes.
    """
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

        head_center = Vector((head_center_xy[0], head_center_xy[1], 1.525))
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

        crown_w = smoothstep(1.49, 1.62, co.z)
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
            tip_fade = smoothstep(0.92, 1.0, t_v) * 0.36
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
                # Undersides k >= 4 ALWAYS disable inverted-hull outline (uv1.y = 1.0 -> v_blender = 0.0)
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


def tulip_lock_point(
    az_deg: float,
    s: float,
    layer_idx: float,
    z_bottom: float,
    az_drift_deg: float = 0.0,
    inward_tuck: float = 0.032,
    belly_puff: float = 0.010,
    part_y_root: float = 0.010,
    tip_curl_fwd_deg: float = 0.0,
) -> Vector:
    """Evaluate a continuous crown-to-tip 3D spine for a sleek, inward-curving Tulip bob strand."""
    cx, cy = 0.0, 0.001
    crown_z = 1.651 + layer_idx * 0.00032

    # Tight physical radial tier spacing so outer strands sit cleanly proud of inner seam-seal
    # layers on the curved upper dome (zero inner-wing poke-through!) while staying flush at the bell
    layer_crown_off = layer_idx * 0.00095 if layer_idx < 5.5 else (5.5 * 0.00095 + (layer_idx - 5.5) * 0.00055)
    layer_bell_off = layer_idx * 0.00095
    layer_r = layer_crown_off * (1.0 - smoothstep(0.28, 0.72, s)) + layer_bell_off * smoothstep(0.28, 0.72, s)

    fall_k = smoothstep(0.30, 1.0, s)
    az_cur_deg = (
        az_deg
        + az_drift_deg * smoothstep(0.14, 0.94, s)
        + tip_curl_fwd_deg * (fall_k ** 1.55)
    )
    az = math.radians(az_cur_deg)

    # Balanced rounded bob dome: sleeker back profile (no mushroom bulge) with lush cheek framing
    back_w = smoothstep(math.radians(82.0), math.radians(150.0), abs(((az_cur_deg + 180.0) % 360.0) - 180.0))
    base_rx = 0.1180 + layer_r
    base_ry = 0.1168 + layer_r + 0.0015 * back_w

    s_join = 0.44
    phi_j = math.radians(84.0)

    if s <= s_join:
        u = s / s_join
        phi = u * phi_j
        z_dome = crown_z - 0.119 * (1.0 - math.cos(phi))
        arch_puff = 0.0032 * math.sin(u * math.pi) * smoothstep(0.0, 0.28, u)
        r_sin = math.sin(phi)
        x_dome = cx + math.sin(az) * base_rx * r_sin
        y_dome = cy - math.cos(az) * base_ry * r_sin

        root_blend = smoothstep(0.0, 0.34, u)
        x = x_dome * root_blend
        y = part_y_root * (1.0 - root_blend) + y_dome * root_blend
        z = (crown_z - 0.0012) * (1.0 - root_blend) + (z_dome + arch_puff) * root_blend
        return Vector((x, y, z))

    # Below crown join (s in (0.44, 1.0]): smooth rounded C-curve tulip drape!
    u_fall = (s - s_join) / (1.0 - s_join)
    z_join = crown_z - 0.119 * (1.0 - math.cos(phi_j))
    r_sin_j = math.sin(phi_j)

    z_t = u_fall ** 0.92
    z = z_join * (1.0 - z_t) + z_bottom * z_t

    belly = belly_puff * math.sin(min(1.0, u_fall * 1.15) * math.pi) * (1.0 - 0.48 * smoothstep(0.54, 1.0, u_fall))
    tuck = inward_tuck * (smoothstep(0.22, 1.0, u_fall) ** 1.32)

    rx = base_rx * r_sin_j + belly - tuck * 0.96
    ry = base_ry * r_sin_j + belly * (0.88 + 0.14 * back_w) - tuck * (1.02 + 0.10 * back_w)

    x = cx + math.sin(az) * rx
    y = cy - math.cos(az) * ry
    return Vector((x, y, z))


def build_tulip_lock(
    name: str,
    az_deg: float,
    layer_idx: float,
    z_bottom: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.031,
    thickness: float = 0.0056,
    az_drift_deg: float = 0.0,
    inward_tuck: float = 0.032,
    belly_puff: float = 0.010,
    part_y_root: float = 0.010,
    tip_curl_fwd_deg: float = 0.0,
    is_outer_trunk: bool = False,
    samples_per_seg: int = 3,
) -> bpy.types.Object:
    """Create one continuous crown-to-tip curved-in Tulip bob strand."""
    s_stops = [0.00, 0.08, 0.19, 0.31, 0.44, 0.58, 0.72, 0.85, 0.94, 1.00]
    if is_outer_trunk:
        # Seamless crown coverage + lush rounded bob width through s=0.78, tapering cleanly to tulip tips
        w_profile = [0.54, 0.86, 1.00, 1.05, 1.08, 1.06, 1.00, 0.89, 0.51, 0.09]
    else:
        # Inner seam-seal layers stay slender across the curved upper crown so flat ribbon edges
        # NEVER protrude through the outer crown dome (zero dark inner-layer stripes in back view!)
        w_profile = [0.22, 0.42, 0.64, 0.84, 0.98, 1.04, 1.00, 0.88, 0.48, 0.08]
    tilt_base = 2.0 if az_deg < 180.0 else (-2.0 if az_deg > 180.0 else 0.0)
    tilts = [
        0.0,
        tilt_base * 0.3,
        tilt_base * 0.7,
        tilt_base,
        tilt_base,
        tilt_base * 0.8,
        tilt_base * 0.5,
        tilt_base * 0.4,
        tilt_base * 0.5,
        tilt_base * 0.6,
    ]

    ctrl = []
    for s, w, tilt in zip(s_stops, w_profile, tilts):
        p = tulip_lock_point(
            az_deg=az_deg,
            s=s,
            layer_idx=layer_idx,
            z_bottom=z_bottom,
            az_drift_deg=az_drift_deg,
            inward_tuck=inward_tuck,
            belly_puff=belly_puff,
            part_y_root=part_y_root,
            tip_curl_fwd_deg=tip_curl_fwd_deg,
        )
        ctrl.append(((p.x, p.y, p.z), w, tilt))

    if is_outer_trunk:
        suppress_t = 0.0
        eff_taper = 0.0
        # Gentle crown root fade keeps the upper dome clean in light dyes while giving full bold
        # stylized outlines around the entire tulip silhouette and tips!
        root_fade = 0.22
    else:
        suppress_t = 0.78
        eff_taper = 0.04
        root_fade = 0.22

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


def build_f02() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_f02_ink_atlas(ATLAS_PATH, size=2048)

    import sys
    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_INNER = (0.185, 0.445)
    BAND_MID   = (0.455, 0.715)
    BAND_OUTER = (0.725, 0.995)

    # ------------------------------------------------------------------
    # 0. COMPACT HIDDEN INNER SKULL CORE (high hairline & nape stop, OutlineTaper=1.0)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # LAYERS 0..2 — FLUSH UNDER-TULIP SEAM-SEAL (9 wide continuous crown-to-hem locks)
    # Tightly seals all back & side-to-cheek seams (extending forward to az=82/278 so zero
    # 3/4 slit or side-profile notch appears between ear and cheek!).
    # ------------------------------------------------------------------
    inner_specs = [
        # (name, az_deg, layer_idx, z_bottom, half_w, drift, tuck, belly, py_root, fwd_curl)
        ("F02_L0_BackC",   180.0, 0.0, 1.384, 0.046,  0.0, 0.039, 0.007,  0.024,  0.0),
        ("F02_L1_BackL1",  156.0, 1.0, 1.383, 0.045, -1.0, 0.039, 0.007,  0.020, -1.5),
        ("F02_L1_BackR1",  204.0, 1.0, 1.383, 0.045,  1.0, 0.039, 0.007,  0.020,  1.5),
        ("F02_L2_BackL2",  132.0, 2.0, 1.380, 0.044, -1.5, 0.039, 0.008,  0.013, -3.5),
        ("F02_L2_BackR2",  228.0, 2.0, 1.380, 0.044,  1.5, 0.039, 0.008,  0.013,  3.5),
        ("F02_L2_SideL1",  108.0, 2.0, 1.376, 0.044, -2.5, 0.039, 0.009,  0.004, -5.5),
        ("F02_L2_SideR1",  252.0, 2.0, 1.376, 0.044,  2.5, 0.039, 0.009,  0.004,  5.5),
        ("F02_L2_SideL2",   84.0, 2.0, 1.373, 0.042, -4.0, 0.040, 0.009, -0.008, -9.0),
        ("F02_L2_SideR2",  276.0, 2.0, 1.373, 0.042,  4.0, 0.040, 0.009, -0.008,  9.0),
    ]
    for name, az, lyr, zb, hw, drift, tuck, belly, py_root, fwd in inner_specs:
        build_tulip_lock(
            name=name, az_deg=az, layer_idx=lyr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0050,
            az_drift_deg=drift, inward_tuck=tuck, belly_puff=belly,
            part_y_root=py_root, tip_curl_fwd_deg=fwd,
            is_outer_trunk=False, samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # LAYERS 3..5 — FLUSH MID-STRAND TULIP FILL (8 continuous parallel locks)
    # ------------------------------------------------------------------
    mid_specs = [
        ("F02_L3_MidL1",   168.0, 3.0, 1.384, 0.039, -0.5, 0.037, 0.008,  0.022, -1.0),
        ("F02_L3_MidR1",   192.0, 3.0, 1.384, 0.039,  0.5, 0.037, 0.008,  0.022,  1.0),
        ("F02_L4_MidL2",   144.0, 4.0, 1.381, 0.038, -1.2, 0.037, 0.009,  0.014, -2.5),
        ("F02_L4_MidR2",   216.0, 4.0, 1.381, 0.038,  1.2, 0.037, 0.009,  0.014,  2.5),
        ("F02_L5_SideL1",  118.0, 5.0, 1.378, 0.037, -2.2, 0.037, 0.010,  0.005, -5.0),
        ("F02_L5_SideR1",  242.0, 5.0, 1.378, 0.037,  2.2, 0.037, 0.010,  0.005,  5.0),
        ("F02_L5_SideL2",   94.0, 5.0, 1.375, 0.036, -3.5, 0.038, 0.011, -0.006, -8.5),
        ("F02_L5_SideR2",  266.0, 5.0, 1.375, 0.036,  3.5, 0.038, 0.011, -0.006,  8.5),
    ]
    for name, az, lyr, zb, hw, drift, tuck, belly, py_root, fwd in mid_specs:
        build_tulip_lock(
            name=name, az_deg=az, layer_idx=lyr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_MID,
            half_width=hw, thickness=0.0052,
            az_drift_deg=drift, inward_tuck=tuck, belly_puff=belly,
            part_y_root=py_root, tip_curl_fwd_deg=fwd,
            is_outer_trunk=False, samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # LAYERS 6..7 — SCULPTED OUTER PARALLEL TULIP BOB STRANDS (11 cohesive crown-to-tip strands)
    # Cohesive radial tiering (6.0..6.8) with harmonized nape-to-side tulip hem curve!
    # ------------------------------------------------------------------
    outer_specs = [
        ("F02_L6_StrandC",   180.0, 6.4, 1.383, 0.034,  0.0, 0.035, 0.009,  0.022,  0.0),
        ("F02_L6_StrandL1",  162.0, 6.2, 1.386, 0.033, -0.8, 0.035, 0.009,  0.019, -1.5),
        ("F02_L6_StrandR1",  198.0, 6.2, 1.382, 0.033,  0.8, 0.035, 0.009,  0.019,  1.5),
        ("F02_L6_StrandL2",  144.0, 6.5, 1.380, 0.033, -1.5, 0.036, 0.010,  0.013, -3.0),
        ("F02_L6_StrandR2",  216.0, 6.5, 1.384, 0.033,  1.5, 0.036, 0.010,  0.013,  3.0),
        ("F02_L7_StrandL3",  126.0, 6.3, 1.378, 0.033, -2.0, 0.037, 0.011,  0.006, -4.8),
        ("F02_L7_StrandR3",  234.0, 6.3, 1.374, 0.033,  2.0, 0.037, 0.011,  0.006,  4.8),
        ("F02_L7_SideL1",    106.0, 6.6, 1.376, 0.032, -3.0, 0.038, 0.012, -0.003, -7.2),
        ("F02_L7_SideR1",    254.0, 6.6, 1.376, 0.032,  3.0, 0.038, 0.012, -0.003,  7.2),
        ("F02_L7_SideL2",     86.0, 6.8, 1.374, 0.033, -4.0, 0.040, 0.012, -0.012, -10.5),
        ("F02_L7_SideR2",    274.0, 6.8, 1.374, 0.033,  4.0, 0.040, 0.012, -0.012,  10.5),
    ]
    for name, az, lyr, zb, hw, drift, tuck, belly, py_root, fwd in outer_specs:
        build_tulip_lock(
            name=name, az_deg=az, layer_idx=lyr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_OUTER,
            half_width=hw, thickness=0.0056,
            az_drift_deg=drift, inward_tuck=tuck, belly_puff=belly,
            part_y_root=py_root, tip_curl_fwd_deg=fwd,
            is_outer_trunk=True, samples_per_seg=4,
        )

    # ------------------------------------------------------------------
    # LAYER 8 — MULTI-STRAND CHEEK-FRAMING TULIP SIDE CURTAINS (6 strands, 3 per side)
    # Explicit convex mid-crown anchors (x ≈ ±0.072, z ≈ 1.622) guarantee zero crown-temple chord
    # dip; tight flush nesting from L7_Side2 -> SideRear -> CheekMain -> CheekInner closes all
    # 3/4 view sky slits and side-profile notches!
    # ------------------------------------------------------------------
    # 8A. Rear-side tulip cheek bridge (wide flush lock bridging L7_Side2 into CheekMain)
    side_rear_l = [
        ((0.003, -0.008, 1.653), 0.48,  0.0),
        ((0.042, -0.016, 1.644), 0.96,  3.0),
        ((0.077, -0.024, 1.622), 1.08,  4.0),   # Convex mid-crown anchor!
        ((0.109, -0.030, 1.576), 1.12,  4.0),
        ((0.127, -0.036, 1.510), 1.10,  3.0),   # Flush rounded side-cheek curve
        ((0.120, -0.044, 1.452), 1.00, -2.0),   # Continuous tulip hem transition (no side notch!)
        ((0.101, -0.054, 1.404), 0.76, -6.0),
        ((0.078, -0.062, 1.377), 0.36, -8.0),
        ((0.064, -0.066, 1.368), 0.05, -10.0),
    ]
    side_rear_r = [
        ((-0.003, -0.008, 1.653), 0.48,  0.0),
        ((-0.042, -0.016, 1.644), 0.96, -3.0),
        ((-0.077, -0.024, 1.622), 1.08, -4.0),
        ((-0.109, -0.030, 1.576), 1.12, -4.0),
        ((-0.127, -0.036, 1.510), 1.10, -3.0),
        ((-0.120, -0.044, 1.452), 1.00,  2.0),
        ((-0.101, -0.054, 1.404), 0.76,  6.0),
        ((-0.078, -0.062, 1.377), 0.36,  8.0),
        ((-0.064, -0.066, 1.368), 0.05,  10.0),
    ]
    add_continuous_lock(
        "F02_L8_SideRear_L", side_rear_l, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.034, thickness=0.0056,
        taper_outline=0.02, root_outline_fade_t=0.18, suppress_outline_until_t=0.72,
    )
    add_continuous_lock(
        "F02_L8_SideRear_R", side_rear_r, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.034, thickness=0.0056,
        taper_outline=0.02, root_outline_fade_t=0.18, suppress_outline_until_t=0.72,
    )

    # 8B. Main curved-in tulip cheek-framing lock (hero front silhouette matching Unfussed.png!)
    cheek_main_l = [
        ((0.003, -0.022, 1.653), 0.46,  0.0),
        ((0.040, -0.035, 1.643), 0.94,  3.0),
        ((0.073, -0.047, 1.620), 1.08,  4.0),   # Convex mid-crown anchor!
        ((0.105, -0.058, 1.572), 1.12,  5.0),
        ((0.123, -0.062, 1.506), 1.10,  3.0),   # Rounded outer cheek curve
        ((0.115, -0.069, 1.448), 0.98, -4.0),   # Smooth inward tulip sweep
        ((0.094, -0.078, 1.402), 0.70, -9.0),
        ((0.069, -0.084, 1.375), 0.32, -12.0),
        ((0.053, -0.085, 1.366), 0.05, -14.0),
    ]
    cheek_main_r = [
        ((-0.003, -0.022, 1.653), 0.46,  0.0),
        ((-0.040, -0.035, 1.643), 0.94, -3.0),
        ((-0.073, -0.047, 1.620), 1.08, -4.0),
        ((-0.105, -0.058, 1.572), 1.12, -5.0),
        ((-0.122, -0.062, 1.506), 1.10, -3.0),
        ((-0.114, -0.069, 1.448), 0.98,  4.0),
        ((-0.093, -0.078, 1.402), 0.70,  9.0),
        ((-0.069, -0.084, 1.375), 0.32,  12.0),
        ((-0.053, -0.085, 1.366), 0.05,  14.0),
    ]
    add_continuous_lock(
        "F02_L8_CheekMain_L", cheek_main_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.032, thickness=0.0062,
        taper_outline=0.0, root_outline_fade_t=0.16,
    )
    add_continuous_lock(
        "F02_L8_CheekMain_R", cheek_main_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.032, thickness=0.0062,
        taper_outline=0.0, root_outline_fade_t=0.16,
    )

    # 8C. Inner cheek-framing feathered tulip strand (tightly nested against CheekMain: zero 3/4 sky slit!)
    cheek_inner_l = [
        ((0.002, -0.035, 1.651), 0.42,  0.0),
        ((0.036, -0.054, 1.638), 0.90,  3.0),
        ((0.068, -0.068, 1.612), 1.02,  4.0),   # Convex mid-crown anchor!
        ((0.098, -0.076, 1.564), 1.02,  5.0),
        ((0.114, -0.073, 1.498), 0.96,  2.0),
        ((0.106, -0.077, 1.444), 0.78, -6.0),
        ((0.086, -0.083, 1.404), 0.44, -11.0),
        ((0.064, -0.085, 1.380), 0.05, -14.0),
    ]
    cheek_inner_r = [
        ((-0.002, -0.035, 1.651), 0.42,  0.0),
        ((-0.036, -0.054, 1.638), 0.90, -3.0),
        ((-0.068, -0.068, 1.612), 1.02, -4.0),
        ((-0.098, -0.076, 1.564), 1.02, -5.0),
        ((-0.113, -0.073, 1.498), 0.96, -2.0),
        ((-0.105, -0.077, 1.444), 0.78,  6.0),
        ((-0.085, -0.083, 1.404), 0.44,  11.0),
        ((-0.063, -0.085, 1.380), 0.05,  14.0),
    ]
    add_continuous_lock(
        "F02_L8_CheekInner_L", cheek_inner_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.026, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.16,
    )
    add_continuous_lock(
        "F02_L8_CheekInner_R", cheek_inner_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.026, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.16,
    )

    # ------------------------------------------------------------------
    # LAYER 9 — AIRY VARIED-WIDTH BREATHING BANGS (Unfussed.png style, FLUSH FOREHEAD CONTACT)
    # Clean unified crown fan origin + seamless upper-forehead coverage down to z≈1.555 so ZERO
    # dark painted hairline slivers peek through, opening into crisp varied-width side-swept tips
    # at brow height (z≈1.504..1.516) with clean forehead-skin breathing gaps between them!
    # ------------------------------------------------------------------

    # 9A. High hairline crown-cap seal (stops high at z=1.595, strictly above the breathing gaps)
    bang_base_l = [
        ((0.000, -0.038, 1.651), 0.56,  0.0),
        ((0.016, -0.072, 1.633), 0.98,  2.0),
        ((0.036, -0.097, 1.608), 0.78,  3.0),
        ((0.056, -0.100, 1.592), 0.14,  4.0),
    ]
    bang_base_r = [
        ((0.000, -0.038, 1.651), 0.56,  0.0),
        ((-0.016, -0.072, 1.633), 0.98, -2.0),
        ((-0.036, -0.097, 1.608), 0.78, -3.0),
        ((-0.056, -0.100, 1.592), 0.14, -4.0),
    ]
    add_continuous_lock(
        "F02_L9_BangRootSeal_L", bang_base_l, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.034, thickness=0.0044,
        taper_outline=0.15, root_outline_fade_t=0.25, suppress_outline_until_t=0.95,
    )
    add_continuous_lock(
        "F02_L9_BangRootSeal_R", bang_base_r, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.034, thickness=0.0044,
        taper_outline=0.15, root_outline_fade_t=0.25, suppress_outline_until_t=0.95,
    )

    # 9B. Hero varied-width side-swept breathing bangs (5 primary sculpted locks across forehead):
    # All originate cleanly from the crown center/parting without crossing (zero crown "X" notch!)
    # and seal the forehead hairline down to z≈1.555 before tapering into crisp skin breathing gaps.

    # 1) Far-right (-X, viewer's left) temple transition lock: closes upper-left hairline sliver cleanly
    bang_temple_r = [
        ((-0.004, -0.044, 1.652), 0.44,  0.0),
        ((-0.034, -0.070, 1.634), 1.00, -3.0),
        ((-0.062, -0.098, 1.596), 1.12, -4.0),
        ((-0.080, -0.101, 1.554), 0.90, -5.0),
        ((-0.088, -0.098, 1.522), 0.46, -6.0),
        ((-0.086, -0.098, 1.502), 0.05, -6.0),
    ]
    add_continuous_lock(
        "F02_L9_BangTemple_R", bang_temple_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.022, thickness=0.0052,
        taper_outline=0.0, root_outline_fade_t=0.16,
    )

    # 2) Outer-right (-X, viewer's left) medium tapered bang curving gently rightward (+X)
    bang_outer_r = [
        ((-0.003, -0.045, 1.652), 0.44,  0.0),
        ((-0.024, -0.078, 1.630), 1.02, -2.0),
        ((-0.046, -0.109, 1.593), 1.12, -1.0),
        ((-0.052, -0.117, 1.555), 0.86,  4.0),
        ((-0.049, -0.119, 1.531), 0.62,  8.0),
        ((-0.029, -0.119, 1.517), 0.09,  11.0),
    ]
    add_continuous_lock(
        "F02_L9_BangOuter_R", bang_outer_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.022, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.16,
    )

    # 3) Inner-right (-X) slender-medium airy bang curving gently rightward (breathing gaps on both sides!)
    bang_inner_r = [
        ((-0.001, -0.046, 1.652), 0.42,  0.0),
        ((-0.011, -0.082, 1.628), 1.00, -1.0),
        ((-0.020, -0.115, 1.590), 1.08,  1.0),
        ((-0.020, -0.123, 1.555), 0.80,  5.0),
        ((-0.010, -0.125, 1.530), 0.56,  8.0),
        (( 0.012, -0.124, 1.516), 0.05,  10.0),
    ]
    add_continuous_lock(
        "F02_L9_BangInner_R", bang_inner_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.018, thickness=0.0053,
        taper_outline=0.0, root_outline_fade_t=0.16,
    )

    # 4) Center-left (+X) signature wider sweeping bang lock (broad lush curve of Unfussed.png!)
    bang_main_c = [
        ((0.001, -0.046, 1.652), 0.46,  0.0),
        ((0.009, -0.082, 1.628), 1.06,  1.0),
        ((0.018, -0.115, 1.590), 1.16,  3.0),
        ((0.028, -0.122, 1.555), 1.00,  6.0),
        ((0.041, -0.119, 1.527), 0.84,  9.0),
        ((0.068, -0.106, 1.508), 0.12,  11.0),
    ]
    add_continuous_lock(
        "F02_L9_BangMain_C", bang_main_c, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.027, thickness=0.0058,
        taper_outline=0.0, root_outline_fade_t=0.16,
    )

    # 5) Outer-left (+X, viewer's right) sweeping brow-to-temple bang (closes upper-right hairline sliver!)
    bang_outer_l = [
        ((0.004, -0.044, 1.652), 0.46,  0.0),
        ((0.028, -0.075, 1.631), 1.04,  3.0),
        ((0.052, -0.106, 1.594), 1.14,  5.0),
        ((0.070, -0.108, 1.555), 0.96,  6.0),
        ((0.086, -0.100, 1.536), 0.56,  6.0),
        ((0.096, -0.092, 1.521), 0.06,  6.0),
    ]
    add_continuous_lock(
        "F02_L9_BangOuter_L", bang_outer_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.025, thickness=0.0056,
        taper_outline=0.0, root_outline_fade_t=0.16,
    )

    bpy.ops.wm.save_mainfile()
    print(f"F02_V4_BUILT objects={len(hair_col.objects)} atlas={atlas_path}")


if __name__ == "__main__":
    build_f02()
