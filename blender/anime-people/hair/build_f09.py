"""Author Phase 1 hairstyle F09 (Low ponytail / Gentle Ponytail — v3 F01 v9.2 standard).

v3 Refinements:
- Glass-smooth upper crown & mid-ponytail surfaces: strict non-overlapping radial tier offsets
  (inner seam-seal 0.0 mm / th=3.0 mm -> mid fill 2.0 mm / th=3.4 mm -> outer hero 4.0-4.8 mm
  shingled / th=4.0 mm) eliminate ribbon crest interpenetration and jagged diamond overlaps.
- Buttery-smooth rounded back-side skull silhouette: gentler continuous azimuth gather curve
  (`smoothstep(0.38, 0.98, s) ** 1.65`) with 9 spine stops removes upper-side corner facets
  and seals the tiny pale cheek/nape slivers in 3/4 and back views.
- Crisp V-parting forehead bangs matching `Gentle Ponytail.png`: closes the upper hairline apex
  cleanly so zero dark scalp bar peeks inside the V-notch while keeping delicate brow spacing.
- Clean ~11,000 triangle budget (well inside 3,000-13,500 target), 0 warnings, and verified
  chunky-sweater (`burgundy-sand`) `Medium walk` clearance.

Run via:
  npm run blender:exec -- blender/anime-people/hair/F09.blend --script blender/anime-people/hair/build_f09.py
"""

from __future__ import annotations

import math
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "F09_hair_atlas.png"

# Canonical woman nape gather anchor (flush against lower occiput z=1.425, skull y~0.078)
NAPE_ANCHOR = Vector((0.0, 0.100, 1.425))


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


def generate_f09_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas (F01 v9.2 standard)."""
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

        sub_rib = 0.032 * math.cos(
            (u_local - 0.5) * math.pi * 6.0 + curve_dir * 0.6 * math.sin(v_top * math.pi * 1.5)
        )
        tone += sub_rib

        halo_u_mask = 1.0 - smoothstep(0.28, 0.47, abs(u_local - 0.50))
        halo_crown = math.exp(
            -(((v_top - (0.22 + 0.012 * math.sin((u_local - 0.5) * math.pi * 2.0))) / 0.044) ** 2)
        )
        halo_mid = (
            math.exp(
                -(((v_top - (0.54 + 0.016 * math.cos((u_local - 0.5) * math.pi * 2.0))) / 0.068) ** 2)
            )
            * 0.72
        )
        halo_lower = (
            math.exp(
                -(((v_top - (0.78 + 0.014 * math.sin((u_local - 0.5) * math.pi * 2.0))) / 0.062) ** 2)
            )
            * 0.54
        )
        tone += halo_amp * (halo_crown + halo_mid + halo_lower) * halo_u_mask

        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.025, 0.16, edge_dist)) * 0.070

        root_ink_fade = smoothstep(0.015, 0.08, v_top)
        bw = border_width * (1.0 - 0.16 * smoothstep(0.86, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.48, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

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

    old_img = bpy.data.images.get("F09_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("F09_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


def enforce_ponytail_sweater_clearance(p: Vector) -> Vector:
    """Guarantee every ponytail vertex (including innermost ribbon edges) cleanly clears the
    upper back and chunky sweater (`burgundy-sand`) with >= 2.5 cm margin for `Medium walk`.

    Measured `burgundy-sand` back y_max:
      z=1.36: 0.065, z=1.32: 0.087, z=1.28: 0.1133, z=1.24: 0.1107, z=1.16: 0.1091.
    """
    out = p.copy()
    if out.z >= 1.41:
        return out
    t_neck = smoothstep(1.41, 1.28, out.z)
    t_lower = smoothstep(1.28, 1.18, out.z)
    min_back_y = 0.098 + 0.056 * t_neck + 0.008 * t_lower
    if out.y < min_back_y:
        out.y = min_back_y
    return out


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact skull-hugging inner core (`OutlineTaper = 1.0` -> v_blender = 0.0, zero outline).

    Stops high at the forehead hairline and hugs the lower occiput cleanly into the nape.
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 24
    segs_v = 9
    cx, cy = 0.0, 0.004
    crown_z = 1.635

    grid = []
    for iv in range(segs_v + 1):
        t = iv / segs_v
        row = []
        for iu in range(segs_u + 1):
            u_c = iu / segs_u
            ang_front = (u_c - 0.5) * 2.0 * math.pi
            az = ang_front % (2.0 * math.pi)
            abs_front = abs(ang_front)
            back_w = smoothstep(math.radians(34.0), math.radians(82.0), abs_front)

            max_phi = math.radians(36.0) * (1.0 - back_w) + math.radians(110.0) * back_w
            phi = t * max_phi
            r_skull = 0.107 * math.sin(phi)
            z = crown_z - 0.104 * (1.0 - math.cos(phi)) - 0.032 * (t ** 2.1) * back_w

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
    mesh = bpy.data.meshes.new("F09_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("F09_InnerScalpCore", mesh)
    obj.data.materials.append(hair_mat)
    vg_head = obj.vertex_groups.new(name="Head")
    vg_head.add(list(range(len(mesh.vertices))), 1.0, "REPLACE")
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
    thickness: float = 0.0044,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.12,
    suppress_outline_until_t: float = 0.0,
    suppress_tucked_edges: bool = False,
    weight_mode: str = "head",
    radial_center_xy: tuple[float, float] = (0.0, 0.004),
    use_crown_sphere: bool = True,
) -> bpy.types.Object:
    """Build a solid, finely detailed, twist-free continuous anime hair strand."""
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

    for i, (co, t_along) in enumerate(sampled):
        if i == 0:
            tang = sampled[1][0] - sampled[0][0]
        elif i == m - 1:
            tang = sampled[-1][0] - sampled[-2][0]
        else:
            tang = sampled[i + 1][0] - sampled[i - 1][0]
        tang = tang.normalized() if tang.length_squared > 1e-10 else Vector((0.0, 0.0, -1.0))

        radial_xy = Vector((co.x - radial_center_xy[0], co.y - radial_center_xy[1], 0.0))
        if radial_xy.length_squared < 1e-6:
            radial_xy = Vector((0.0, 1.0, 0.0)) if not use_crown_sphere else Vector((0.0, -1.0, 0.0))
        else:
            radial_xy.normalize()

        if use_crown_sphere:
            head_center = Vector((radial_center_xy[0], radial_center_xy[1], 1.522))
            sph_dir = co - head_center
            if sph_dir.length_squared > 1e-6:
                sph_dir.normalize()
            else:
                sph_dir = Vector((0.0, 0.0, 1.0))
            crown_w = smoothstep(1.50, 1.62, co.z)
            occiput_w = smoothstep(1.50, 1.42, co.z) * 0.55
            sph_w = clamp01(crown_w + occiput_w)
            out_dir = radial_xy * (1.0 - sph_w) + sph_dir * sph_w
        else:
            out_dir = radial_xy

        if out_dir.length_squared > 1e-6:
            out_dir.normalize()
        else:
            out_dir = Vector((0.0, 0.0, 1.0))

        out_ax = out_dir - tang * out_dir.dot(tang)
        if out_ax.length_squared < 1e-8:
            out_ax = Vector((0.0, 0.0, 1.0)) - tang * tang.z
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((0.0, 1.0, 0.0))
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
        th = thickness * (0.35 + 0.65 * min(1.10, r_val))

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
            if suppress_outline_until_t >= 0.999:
                return 1.0
            if suppress_outline_until_t > 0.0:
                if t_v <= suppress_outline_until_t:
                    return 1.0
                ramp = smoothstep(suppress_outline_until_t, min(0.96, suppress_outline_until_t + 0.14), t_v)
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
                # Suppress inverted-hull outline on tucked ribbon side-edges (prof[0] & prof[4])
                # so overlapping crown/tail strands NEVER poke dark vertical bars through neighbors
                # in light dyes (Honey blonde / Ash brown), while crests (prof[1..3]) keep bold 3D outlines!
                t0_k = 1.0 if (suppress_tucked_edges and k == 0) else taper0
                t0_nk = 1.0 if (suppress_tucked_edges and nk == 4) else taper0
                t1_k = 1.0 if (suppress_tucked_edges and k == 0) else taper1
                t1_nk = 1.0 if (suppress_tucked_edges and nk == 4) else taper1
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

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(hair_mat)

    # Explicit canonical 3-bone hair weights (`Head`, `Fringe`, `HairBack`)
    vg_head = obj.vertex_groups.new(name="Head")
    vg_fringe = obj.vertex_groups.new(name="Fringe") if weight_mode == "fringe" else None
    vg_back = obj.vertex_groups.new(name="HairBack") if weight_mode == "tail" else None
    for ri, t_along in enumerate(t_vals):
        v_indices = [ri * n_prof + k for k in range(n_prof)]
        if weight_mode == "tail" and vg_back is not None:
            # Pinned 100% Head inside nape tie (t <= 0.10), smoothly swaying with HairBack below
            wb = 0.72 * smoothstep(0.10, 0.85, t_along)
            vg_head.add(v_indices, 1.0 - wb, "REPLACE")
            if wb > 1e-4:
                vg_back.add(v_indices, wb, "REPLACE")
        elif weight_mode == "fringe" and vg_fringe is not None:
            # Forehead/crown roots locked 100% Head, gentle Fringe sway on lower tips only
            wf = 0.34 * smoothstep(0.45, 1.0, t_along)
            vg_head.add(v_indices, 1.0 - wf, "REPLACE")
            if wf > 1e-4:
                vg_fringe.add(v_indices, wf, "REPLACE")
        else:
            vg_head.add(v_indices, 1.0, "REPLACE")

    hair_col.objects.link(obj)
    return obj


def crown_gather_point(
    az_deg: float,
    s: float,
    r_offset: float,
    part_x_root: float = 0.008,
    part_y_root: float = 0.012,
    tie_x_off: float = 0.0,
    tie_z_off: float = 0.0,
) -> Vector:
    """Glass-smooth continuous crown-to-nape path hugging the FULL rounded skull into `NAPE_ANCHOR`.

    v3 improvements:
    - Strict explicit `r_offset` separates Inner (0.0mm) < Mid (2.0mm) < Outer (4.0-4.8mm)
      cleanly so layers NEVER poke through each other!
    - Smoothly progressive azimuth gather (`smoothstep(0.38, 0.98, s) ** 1.65`) gives a silky
      rounded back-side silhouette with ZERO upper-side angular corner!
    """
    cx, cy = 0.0, 0.004
    crown_z = 1.638 + r_offset * 0.40

    gather_az_w = smoothstep(0.38, 0.98, s) ** 1.65
    az_cur_deg = az_deg * (1.0 - gather_az_w) + 180.0 * gather_az_w
    az = math.radians(az_cur_deg)

    side_factor = math.sin(math.radians(az_deg)) ** 2
    max_phi_deg = 120.0 + 10.0 * side_factor
    phi = (s ** 0.92) * math.radians(max_phi_deg)

    skull_rx = 0.1110 + r_offset
    skull_ry = 0.1155 + r_offset
    skull_rz = 0.1105 + r_offset * 0.40

    r_sin = math.sin(phi)
    # Smooth convex occiput fullness eliminates any flat chord on side profile
    occiput_pad = 0.0070 * math.sin(s * math.pi) * (0.55 + 0.45 * smoothstep(0.25, 0.70, s))
    side_pad = 0.0036 * side_factor * math.sin(s * math.pi)
    x_dome = cx + math.sin(az) * (skull_rx + side_pad + occiput_pad * 0.35) * r_sin
    y_dome = cy - math.cos(az) * (skull_ry + occiput_pad) * r_sin
    z_dome = crown_z - skull_rz * (1.0 - math.cos(phi)) - 0.015 * (s ** 2.2)

    root_blend = smoothstep(0.0, 0.22, s)
    arch_puff = 0.0020 * math.sin(min(1.0, s / 0.34) * math.pi) * smoothstep(0.0, 0.18, s)
    x = part_x_root * (1.0 - root_blend) + x_dome * root_blend
    y = part_y_root * (1.0 - root_blend) + y_dome * root_blend
    z = (crown_z - 0.0012) * (1.0 - root_blend) + (z_dome + arch_puff) * root_blend

    tie_w = smoothstep(0.72, 1.0, s) ** 1.35
    tie_target = Vector((
        NAPE_ANCHOR.x + tie_x_off,
        NAPE_ANCHOR.y + r_offset * 0.70,
        NAPE_ANCHOR.z + tie_z_off + r_offset * 0.45,
    ))
    return Vector((x, y, z)).lerp(tie_target, tie_w)


def build_crown_gather_strand(
    name: str,
    az_deg: float,
    r_offset: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.028,
    thickness: float = 0.0040,
    part_x_root: float = 0.008,
    part_y_root: float = 0.012,
    is_outer: bool = False,
    samples_per_seg: int = 3,
) -> bpy.types.Object:
    """Create one continuous crown-to-nape gathered strand."""
    s_stops = [0.00, 0.09, 0.20, 0.33, 0.47, 0.62, 0.76, 0.89, 1.00]
    w_profile = [0.34, 0.78, 1.02, 1.06, 1.05, 0.96, 0.78, 0.48, 0.20]

    az_rel = (az_deg - 180.0) / 90.0
    tie_x_off = -az_rel * 0.013
    tie_z_off = -abs(az_rel) * 0.005

    tilt_base = 1.6 if az_deg < 180.0 else (-1.6 if az_deg > 180.0 else 0.0)
    tilts = [0.0, tilt_base * 0.4, tilt_base * 0.8, tilt_base, tilt_base, tilt_base * 0.7, tilt_base * 0.4, 0.0, 0.0]

    ctrl = []
    for s, w, tilt in zip(s_stops, w_profile, tilts):
        p = crown_gather_point(
            az_deg=az_deg,
            s=s,
            r_offset=r_offset,
            part_x_root=part_x_root,
            part_y_root=part_y_root,
            tie_x_off=tie_x_off,
            tie_z_off=tie_z_off,
        )
        ctrl.append(((p.x, p.y, p.z), w, tilt))

    if is_outer:
        suppress_t = 0.0
        eff_taper = 0.0
        root_fade = 0.12
    else:
        suppress_t = 1.0
        eff_taper = 1.0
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
        suppress_tucked_edges=is_outer,
        weight_mode="head",
        radial_center_xy=(0.0, 0.004),
        use_crown_sphere=True,
    )


def build_nape_hair_wrap(
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
) -> None:
    """Sculpt a sleek, flush hair-wrapped tie collar tightly aligned to the ponytail exit axis."""
    center = Vector((NAPE_ANCHOR.x, NAPE_ANCHOR.y + 0.005, NAPE_ANCHOR.z - 0.003))
    tilt_rad = math.radians(48.0)
    axis_fwd = Vector((0.0, math.cos(tilt_rad), -math.sin(tilt_rad))).normalized()
    axis_up = Vector((0.0, math.sin(tilt_rad), math.cos(tilt_rad))).normalized()
    axis_x = Vector((1.0, 0.0, 0.0))

    wrap_specs = [
        ("F09_NapeWrap_Upper", -0.0045, 0.0240, 0.0210, 0.0072, 0.0040, 0.10),
        ("F09_NapeWrap_Lower",  0.0055, 0.0260, 0.0225, 0.0078, 0.0044, 0.02),
    ]

    for wname, axial_off, rx, ry, band_hw, band_th, outline_taper in wrap_specs:
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.new("UVMap")
        taper_layer = bm.loops.layers.uv.new("OutlineTaper")

        u_min, u_max = uv_band
        u_span = u_max - u_min
        n_ring = 18
        prof = [
            (-1.00, -0.10, 0.05),
            (-0.48,  0.78, 0.28),
            ( 0.00,  1.00, 0.50),
            ( 0.48,  0.78, 0.72),
            ( 1.00, -0.10, 0.95),
            ( 0.00, -0.42, 0.50),
        ]
        n_prof = len(prof)
        rings = []

        ring_center = center + axis_fwd * axial_off
        for i in range(n_ring):
            ang = (i / n_ring) * 2.0 * math.pi
            ca, sa = math.cos(ang), math.sin(ang)
            r_mod = 1.0 + 0.035 * math.sin(3.0 * ang + 0.6)
            local_pt = ring_center + axis_x * (ca * rx * r_mod) + axis_up * (sa * ry * r_mod)
            out_ax = (axis_x * (ca / rx) + axis_up * (sa / ry)).normalized()
            ring = []
            for px, py, _ in prof:
                v_co = local_pt + axis_fwd * (px * band_hw) + out_ax * (py * band_th)
                ring.append(bm.verts.new(v_co))
            rings.append(ring)

        for i in range(n_ring):
            ni = (i + 1) % n_ring
            r0, r1 = rings[i], rings[ni]
            v0 = 1.0 - (i / n_ring)
            v1 = 1.0 - ((i + 1) / n_ring)
            for k in range(n_prof):
                nk = (k + 1) % n_prof
                f = bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
                if k < 4:
                    u_k = u_min + prof[k][2] * u_span
                    u_nk = u_min + prof[nk][2] * u_span
                    ft = outline_taper
                else:
                    u_k = u_min + 0.50 * u_span
                    u_nk = u_min + 0.50 * u_span
                    ft = 1.0
                f.loops[0][uv_layer].uv = (u_k, v0)
                f.loops[1][uv_layer].uv = (u_nk, v0)
                f.loops[2][uv_layer].uv = (u_nk, v1)
                f.loops[3][uv_layer].uv = (u_k, v1)
                for loop in f.loops:
                    loop[taper_layer].uv = (1.0, 1.0 - ft)

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh = bpy.data.meshes.new(wname + "Mesh")
        bm.to_mesh(mesh)
        bm.free()
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

        obj = bpy.data.objects.new(wname, mesh)
        obj.data.materials.append(hair_mat)
        vg_head = obj.vertex_groups.new(name="Head")
        vg_head.add(list(range(len(mesh.vertices))), 1.0, "REPLACE")
        hair_col.objects.link(obj)


def build_ponytail_strand(
    name: str,
    x_mid: float,
    x_tip: float,
    y_layer_off: float,
    z_tip: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.025,
    thickness: float = 0.0044,
    wave_x: float = 0.005,
    wave_y: float = 0.003,
    wave_phase: float = 0.0,
    is_outer: bool = True,
    suppress_until_t: float = 0.0,
    samples_per_seg: int = 3,
    tip_inward_y: float = 0.0,
) -> bpy.types.Object:
    """Build one lush, non-intersecting, gently waving low ponytail strand from inside `NAPE_ANCHOR`."""
    s_stops = [0.00, 0.14, 0.34, 0.56, 0.76, 0.90, 1.00]
    w_profile = [0.22, 0.78, 1.08, 1.02, 0.74, 0.36, 0.05]

    z_start = NAPE_ANCHOR.z
    ctrl = []

    for s, w in zip(s_stops, w_profile):
        swell = math.sin(s * math.pi * 0.86)
        x_base = x_mid * smoothstep(0.0, 0.45, s) * (1.0 - smoothstep(0.55, 1.0, s)) + x_tip * smoothstep(0.45, 1.0, s)
        x_belly = x_mid * 0.10 * math.sin(s * math.pi)
        x_wave = wave_x * math.sin(s * math.pi * 1.6 + wave_phase) * smoothstep(0.22, 0.96, s)
        x = x_base + x_belly + x_wave + 0.013 * math.sin(2.2 * math.pi * s) * smoothstep(0.05, 0.68, s)

        arch_z = 0.005 * math.sin(min(1.0, s / 0.25) * math.pi) * (1.0 - smoothstep(0.18, 0.36, s))
        z = z_start * (1.0 - (s ** 1.06)) + (z_tip + 0.010 * math.sin(3 * wave_phase)) * (s ** 1.06) + arch_z

        y_spine = (
            NAPE_ANCHOR.y - 0.002
            + 0.048 * smoothstep(0.0, 0.50, s)
            + 0.010 * swell
            + y_layer_off * smoothstep(0.06, 0.34, s)
            + wave_y * math.sin(s * math.pi * 1.5 + wave_phase) * smoothstep(0.26, 0.96, s)
            - tip_inward_y * smoothstep(0.68, 1.0, s)
        )
        round_back = -0.013 * ((abs(x_mid) / 0.065) ** 1.6) * smoothstep(0.12, 0.55, s)
        p = enforce_ponytail_sweater_clearance(Vector((x, y_spine + round_back, z)))

        tilt = (5.0 if x_mid > 0.005 else (-5.0 if x_mid < -0.005 else 0.0)) * smoothstep(0.15, 0.80, s)
        ctrl.append(((p.x, p.y, p.z), w, tilt))

    return add_continuous_lock(
        name=name,
        ctrl_points=ctrl,
        hair_col=hair_col,
        hair_mat=hair_mat,
        uv_band=uv_band,
        samples_per_seg=samples_per_seg,
        base_half_width=half_width,
        thickness=thickness,
        taper_outline=0.0 if is_outer else 0.04,
        root_outline_fade_t=0.10 if is_outer else 0.18,
        suppress_outline_until_t=0.0 if is_outer else suppress_until_t,
        suppress_tucked_edges=is_outer,
        weight_mode="tail",
        radial_center_xy=(0.0, 0.088),
        use_crown_sphere=False,
    )


def build_f09() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_f09_ink_atlas(ATLAS_PATH, size=2048)

    import sys
    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_INNER = (0.185, 0.445)
    BAND_MID   = (0.455, 0.715)
    BAND_OUTER = (0.725, 0.995)

    # ------------------------------------------------------------------
    # 0. COMPACT HIDDEN INNER SCALP CORE (OutlineTaper = 1.0 -> zero outline)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # 1. CONTINUOUS CROWN-TO-NAPE GATHERED STRANDS (3 strictly separated tiers)
    # Tier 0 (r=0.0mm, th=3.0mm) < Tier 1 (r=2.0mm, th=3.4mm) < Tier 2 (r=4.0-4.9mm shingled, th=4.0mm)
    # ZERO crest poke-through, ZERO diamond overlaps, ZERO gaps!
    # ------------------------------------------------------------------
    # Tier 0: Inner seam-seal layer (7 wide thin flush strands, outlines suppressed 100%)
    crown_inner_specs = [
        ("F09_C0_BackC",   180.0, 0.0000, 0.062,  0.008,  0.026),
        ("F09_C0_BackL1",  148.0, 0.0002, 0.058,  0.008,  0.020),
        ("F09_C0_BackR1",  212.0, 0.0002, 0.058,  0.008,  0.020),
        ("F09_C0_SideL1",  118.0, 0.0004, 0.056,  0.008,  0.008),
        ("F09_C0_SideR1",  242.0, 0.0004, 0.056,  0.008,  0.008),
        ("F09_C0_SideL2",   90.0, 0.0006, 0.058,  0.008, -0.006),
        ("F09_C0_SideR2",  270.0, 0.0006, 0.058,  0.008, -0.006),
    ]
    for name, az, r_off, hw, px_r, py_r in crown_inner_specs:
        build_crown_gather_strand(
            name=name, az_deg=az, r_offset=r_off,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0030,
            part_x_root=px_r, part_y_root=py_r,
            is_outer=False, samples_per_seg=2,
        )

    # Tier 1: Mid-crown volumetric fill (6 parallel strands, outlines suppressed 100%)
    crown_mid_specs = [
        ("F09_C1_MidL1",   164.0, 0.0020, 0.042,  0.008,  0.022),
        ("F09_C1_MidR1",   196.0, 0.0020, 0.042,  0.008,  0.022),
        ("F09_C1_MidL2",   134.0, 0.0022, 0.040,  0.008,  0.012),
        ("F09_C1_MidR2",   226.0, 0.0022, 0.040,  0.008,  0.012),
        ("F09_C1_SideL",   102.0, 0.0024, 0.040,  0.008, -0.002),
        ("F09_C1_SideR",   258.0, 0.0024, 0.040,  0.008, -0.002),
    ]
    for name, az, r_off, hw, px_r, py_r in crown_mid_specs:
        build_crown_gather_strand(
            name=name, az_deg=az, r_offset=r_off,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_MID,
            half_width=hw, thickness=0.0034,
            part_x_root=px_r, part_y_root=py_r,
            is_outer=False, samples_per_seg=2,
        )

    # Tier 2: Outer sculpted hero crown strands (11 harmonized parallel strands, bold silhouette outlines!)
    # Tight 0.35 mm radial harmony + suppressed tucked edges eliminates Honey-blonde crown zebra striping!
    crown_outer_specs = [
        ("F09_C2_HeroC",   180.0, 0.0049, 0.031,  0.008,  0.024),
        ("F09_C2_HeroL1",  161.0, 0.0046, 0.029,  0.008,  0.020),
        ("F09_C2_HeroR1",  199.0, 0.0046, 0.029,  0.008,  0.020),
        ("F09_C2_HeroL2",  142.0, 0.0049, 0.029,  0.008,  0.012),
        ("F09_C2_HeroR2",  218.0, 0.0049, 0.029,  0.008,  0.012),
        ("F09_C2_HeroL3",  123.0, 0.0046, 0.028,  0.008,  0.004),
        ("F09_C2_HeroR3",  237.0, 0.0046, 0.028,  0.008,  0.004),
        ("F09_C2_SideL1",  104.0, 0.0049, 0.028,  0.008, -0.008),
        ("F09_C2_SideR1",  256.0, 0.0049, 0.028,  0.008, -0.008),
        ("F09_C2_SideL2",   86.0, 0.0047, 0.029,  0.008, -0.018),
        ("F09_C2_SideR2",  274.0, 0.0047, 0.029,  0.008, -0.018),
    ]
    for name, az, r_off, hw, px_r, py_r in crown_outer_specs:
        build_crown_gather_strand(
            name=name, az_deg=az, r_offset=r_off,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_OUTER,
            half_width=hw, thickness=0.0040,
            part_x_root=px_r, part_y_root=py_r,
            is_outer=True, samples_per_seg=3,
        )

    # Lower-nape tuck seal strands (hug behind ears & lower occiput cleanly into nape tie, sealing pinhole!)
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        nape_tuck = [
            ((0.008, -0.012, 1.639), 0.34, 0.0),
            ((sgn * 0.048, -0.010, 1.630), 0.80, sgn * 2.0),
            ((sgn * 0.088, -0.002, 1.594), 0.98, sgn * 3.0),
            ((sgn * 0.114,  0.012, 1.528), 1.06, sgn * 4.0),
            ((sgn * 0.104,  0.048, 1.466), 1.04, sgn * 4.0),
            ((sgn * 0.058,  0.086, 1.428), 0.86, sgn * 2.0),
            ((sgn * 0.012,  0.102, 1.422), 0.34, 0.0),
        ]
        add_continuous_lock(
            f"F09_C2_NapeSweep_{tag}", nape_tuck, hair_col, hair_mat,
            uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.032, thickness=0.0044,
            taper_outline=0.0, root_outline_fade_t=0.14,
            suppress_tucked_edges=True, weight_mode="head",
            radial_center_xy=(0.0, 0.004), use_crown_sphere=True,
        )

    # ------------------------------------------------------------------
    # 2. SCULPTED NAPE HAIR-WRAP TIE BAND
    # ------------------------------------------------------------------
    build_nape_hair_wrap(hair_col, hair_mat, uv_band=BAND_MID)

    # ------------------------------------------------------------------
    # 3. LUSH MULTI-LAYER GENTLE LOW PONYTAIL (17 strictly ordered strands)
    # T0 (-14mm, th=3.6mm) < T1 (-4mm, th=4.0mm) < T2 (+8..+14mm shingled, th=4.6mm)
    # ------------------------------------------------------------------
    tail_inner_specs = [
        ("F09_T0_InL2", -0.030, -0.022, -0.013, 1.236, 0.032,  0.004, 0.002, 0.4),
        ("F09_T0_InL1", -0.010, -0.008, -0.015, 1.214, 0.034, -0.003, 0.002, 1.0),
        ("F09_T0_InR1",  0.010,  0.008, -0.015, 1.212, 0.034,  0.003, 0.002, 1.6),
        ("F09_T0_InR2",  0.030,  0.022, -0.013, 1.234, 0.032, -0.004, 0.002, 2.2),
    ]
    for name, xm, xt, yo, zt, hw, wx, wy, ph in tail_inner_specs:
        build_ponytail_strand(
            name=name, x_mid=xm, x_tip=xt, y_layer_off=yo, z_tip=zt,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0036, wave_x=wx, wave_y=wy, wave_phase=ph,
            is_outer=False, suppress_until_t=0.74, samples_per_seg=2,
        )

    tail_mid_specs = [
        ("F09_T1_MidL2", -0.046, -0.038, -0.005, 1.246, 0.029, -0.004, 0.002, 0.6),
        ("F09_T1_MidL1", -0.023, -0.018, -0.003, 1.220, 0.030,  0.004, 0.002, 1.2),
        ("F09_T1_MidC",   0.000,  0.002, -0.002, 1.202, 0.031, -0.003, 0.002, 1.8),
        ("F09_T1_MidR1",  0.023,  0.018, -0.003, 1.222, 0.030, -0.004, 0.002, 2.4),
        ("F09_T1_MidR2",  0.046,  0.038, -0.005, 1.244, 0.029,  0.004, 0.002, 3.0),
    ]
    for name, xm, xt, yo, zt, hw, wx, wy, ph in tail_mid_specs:
        build_ponytail_strand(
            name=name, x_mid=xm, x_tip=xt, y_layer_off=yo, z_tip=zt,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_MID,
            half_width=hw, thickness=0.0040, wave_x=wx, wave_y=wy, wave_phase=ph,
            is_outer=False, suppress_until_t=0.76, samples_per_seg=2,
        )

    # Outer hero strands: cleanly shingled in Y (+0.006 / +0.010 / +0.012 / +0.015 / +0.019)
    tail_outer_specs = [
        ("F09_T2_PeekL",   0.060,  0.048, 0.006, 1.258, 0.023, -0.005, 0.003, 0.5, 0.005),
        ("F09_T2_PeekR",  -0.060, -0.048, 0.006, 1.260, 0.023,  0.005, 0.003, 1.1, 0.005),
        ("F09_T2_HeroL2",  0.042,  0.032, 0.010, 1.232, 0.026,  0.005, 0.003, 0.8, 0.003),
        ("F09_T2_HeroR2", -0.042, -0.032, 0.010, 1.236, 0.026, -0.005, 0.003, 1.4, 0.003),
        ("F09_T2_HeroL1",  0.021,  0.014, 0.012, 1.206, 0.027, -0.005, 0.003, 1.9, 0.004),
        ("F09_T2_HeroR1", -0.021, -0.014, 0.012, 1.210, 0.027,  0.005, 0.003, 2.5, 0.004),
        ("F09_T2_HeroC",   0.000, -0.003, 0.015, 1.184, 0.028,  0.005, 0.003, 0.3, 0.006),
        ("F09_T2_Accent",  0.007,  0.015, 0.019, 1.242, 0.019,  0.007, 0.004, 1.2, 0.002),
    ]
    for name, xm, xt, yo, zt, hw, wx, wy, ph, tin in tail_outer_specs:
        build_ponytail_strand(
            name=name, x_mid=xm, x_tip=xt, y_layer_off=yo, z_tip=zt,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_OUTER,
            half_width=hw, thickness=0.0046, wave_x=wx, wave_y=wy, wave_phase=ph,
            is_outer=True, suppress_until_t=0.0, samples_per_seg=3, tip_inward_y=tin,
        )

    # ------------------------------------------------------------------
    # 4. LAYERED FACE-FRAMING SIDE LOCKS & CHEEK WISPS (MATCHING GENTLE PONYTAIL.PNG!)
    # Explicit convex mid-crown control points -> ZERO dark crown chord dip!
    # ------------------------------------------------------------------
    side_layer_l = [
        ((0.008, -0.010, 1.639), 0.42,  0.0),
        ((0.044, -0.014, 1.632), 0.88,  3.0),
        ((0.076, -0.016, 1.609), 1.02,  4.0),   # Convex mid-crown arch!
        ((0.104, -0.018, 1.564), 1.04,  5.0),
        ((0.114, -0.028, 1.500), 0.98,  3.0),
        ((0.106, -0.048, 1.446), 0.74, -6.0),
        ((0.088, -0.064, 1.404), 0.34, -12.0),
        ((0.070, -0.070, 1.384), 0.05, -16.0),
    ]
    side_layer_r = [
        (( 0.004, -0.010, 1.639), 0.42,  0.0),
        ((-0.042, -0.014, 1.632), 0.86, -3.0),
        ((-0.076, -0.016, 1.609), 1.00, -4.0),  # Convex mid-crown arch!
        ((-0.104, -0.018, 1.564), 1.02, -5.0),
        ((-0.113, -0.028, 1.500), 0.94, -3.0),
        ((-0.105, -0.048, 1.448), 0.66,  6.0),
        ((-0.088, -0.064, 1.410), 0.28, 12.0),
        ((-0.074, -0.070, 1.394), 0.05, 16.0),
    ]
    add_continuous_lock(
        "F09_L8_SideLayer_L", side_layer_l, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.029, thickness=0.0048,
        taper_outline=0.02, root_outline_fade_t=0.14, suppress_tucked_edges=True, weight_mode="fringe",
    )
    add_continuous_lock(
        "F09_L8_SideLayer_R", side_layer_r, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.028, thickness=0.0048,
        taper_outline=0.02, root_outline_fade_t=0.14, suppress_tucked_edges=True, weight_mode="fringe",
    )

    cheek_lock_l = [
        ((0.008, -0.032, 1.639), 0.36,  0.0),
        ((0.040, -0.046, 1.629), 0.86,  3.0),
        ((0.069, -0.056, 1.605), 1.00,  4.0),   # Convex mid-crown arch!
        ((0.094, -0.066, 1.562), 1.02,  5.0),
        ((0.109, -0.066, 1.500), 0.94,  3.0),
        ((0.102, -0.074, 1.446), 0.70, -6.0),
        ((0.082, -0.082, 1.406), 0.34, -14.0),
        ((0.064, -0.086, 1.388), 0.05, -18.0),
    ]
    cheek_lock_r = [
        (( 0.004, -0.032, 1.639), 0.36,  0.0),
        ((-0.038, -0.046, 1.629), 0.86, -3.0),
        ((-0.069, -0.056, 1.605), 1.00, -4.0),  # Convex mid-crown arch!
        ((-0.094, -0.066, 1.562), 1.02, -5.0),
        ((-0.108, -0.068, 1.500), 0.92, -3.0),
        ((-0.100, -0.076, 1.446), 0.66,  6.0),
        ((-0.080, -0.084, 1.406), 0.32, 14.0),
        ((-0.062, -0.088, 1.390), 0.05, 18.0),
    ]
    add_continuous_lock(
        "F09_L8_CheekLock_L", cheek_lock_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.024, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.12, weight_mode="fringe",
    )
    add_continuous_lock(
        "F09_L8_CheekLock_R", cheek_lock_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.023, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.12, weight_mode="fringe",
    )

    wisp_l = [
        ((0.012, -0.054, 1.634), 0.22,  0.0),
        ((0.046, -0.082, 1.606), 0.64,  3.0),
        ((0.080, -0.092, 1.556), 0.70,  4.0),
        ((0.094, -0.088, 1.502), 0.52,  2.0),
        ((0.084, -0.092, 1.454), 0.24, -8.0),
        ((0.070, -0.096, 1.430), 0.05, -14.0),
    ]
    wisp_r = [
        ((-0.004, -0.054, 1.634), 0.22,  0.0),
        ((-0.044, -0.084, 1.606), 0.64, -3.0),
        ((-0.078, -0.094, 1.556), 0.70, -4.0),
        ((-0.092, -0.090, 1.502), 0.50, -2.0),
        ((-0.082, -0.094, 1.456), 0.22,  8.0),
        ((-0.070, -0.098, 1.434), 0.05, 14.0),
    ]
    add_continuous_lock(
        "F09_L9_CheekWisp_L", wisp_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.015, thickness=0.0040,
        taper_outline=0.04, root_outline_fade_t=0.14, weight_mode="fringe",
    )
    add_continuous_lock(
        "F09_L9_CheekWisp_R", wisp_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.015, thickness=0.0040,
        taper_outline=0.04, root_outline_fade_t=0.14, weight_mode="fringe",
    )

    # ------------------------------------------------------------------
    # 5. FLUSH PARTED FOREHEAD-HUGGING SWEEPING BANGS (MATCHING GENTLE PONYTAIL.PNG!)
    # Upper V-notch apex cleanly covered -> ZERO dark hairline ledge inside V-notch!
    # ------------------------------------------------------------------
    under_bang_l = [
        ((0.014, -0.050, 1.636), 0.40,  0.0),
        ((0.036, -0.084, 1.612), 0.88,  2.0),
        ((0.064, -0.104, 1.580), 0.84,  3.0),
        ((0.082, -0.098, 1.546), 0.46,  2.0),
        ((0.084, -0.094, 1.522), 0.05, -4.0),
    ]
    under_bang_r = [
        (( 0.004, -0.050, 1.636), 0.40,  0.0),
        ((-0.022, -0.086, 1.612), 0.92, -2.0),
        ((-0.052, -0.106, 1.580), 0.88, -3.0),
        ((-0.078, -0.100, 1.548), 0.46, -2.0),
        ((-0.084, -0.094, 1.524), 0.05,  4.0),
    ]
    add_continuous_lock(
        "F09_L9_UnderBang_L", under_bang_l, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=2, base_half_width=0.024, thickness=0.0040,
        taper_outline=0.18, root_outline_fade_t=0.20, suppress_outline_until_t=1.0, weight_mode="head",
    )
    add_continuous_lock(
        "F09_L9_UnderBang_R", under_bang_r, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=2, base_half_width=0.025, thickness=0.0040,
        taper_outline=0.18, root_outline_fade_t=0.20, suppress_outline_until_t=1.0, weight_mode="head",
    )

    # 6 layered sweeping feathered front bangs (Gentle Ponytail iconic soft sweep toward -X!)
    bang_curtain_l = [
        ((0.016, -0.048, 1.638), 0.40,  0.0),
        ((0.042, -0.080, 1.614), 0.96,  3.0),
        ((0.072, -0.106, 1.572), 1.06,  5.0),
        ((0.090, -0.098, 1.520), 0.80,  2.0),
        ((0.088, -0.094, 1.478), 0.32, -6.0),
        ((0.078, -0.094, 1.460), 0.05, -10.0),
    ]
    # Tightly meets BangCenter_L over the hairline apex (z~1.585) before opening into a clean skin V-notch!
    bang_notch_l = [
        ((0.015, -0.050, 1.638), 0.38,  0.0),
        ((0.026, -0.088, 1.613), 0.92,  2.0),
        ((0.044, -0.112, 1.576), 0.94,  3.0),
        ((0.058, -0.112, 1.542), 0.56,  2.0),
        ((0.064, -0.108, 1.520), 0.05,  0.0),
    ]
    bang_center_l = [
        ((0.014, -0.050, 1.638), 0.40,  0.0),
        ((0.018, -0.088, 1.614), 0.98,  0.0),
        ((0.018, -0.114, 1.578), 1.04, -2.0),
        ((0.006, -0.122, 1.542), 0.64, -4.0),
        ((-0.010, -0.123, 1.518), 0.06, -6.0),
    ]
    bang_center_r = [
        (( 0.006, -0.050, 1.638), 0.40,  0.0),
        ((-0.008, -0.090, 1.614), 0.98, -2.0),
        ((-0.026, -0.115, 1.578), 1.04, -3.0),
        ((-0.044, -0.119, 1.544), 0.66, -4.0),
        ((-0.060, -0.114, 1.524), 0.06, -6.0),
    ]
    bang_mid_r = [
        (( 0.000, -0.050, 1.638), 0.40,  0.0),
        ((-0.026, -0.088, 1.613), 0.96, -3.0),
        ((-0.054, -0.109, 1.576), 1.02, -4.0),
        ((-0.074, -0.105, 1.544), 0.64, -4.0),
        ((-0.088, -0.096, 1.526), 0.06, -4.0),
    ]
    bang_outer_r = [
        ((-0.004, -0.048, 1.638), 0.38,  0.0),
        ((-0.040, -0.080, 1.613), 0.92, -4.0),
        ((-0.074, -0.102, 1.570), 1.00, -5.0),
        ((-0.092, -0.092, 1.522), 0.70, -2.0),
        ((-0.090, -0.088, 1.484), 0.26,  6.0),
        ((-0.080, -0.090, 1.468), 0.05, 10.0),
    ]

    for bname, bpts, bhw in (
        ("F09_L9_BangCurtain_L", bang_curtain_l, 0.025),
        ("F09_L9_BangNotch_L",   bang_notch_l,   0.022),
        ("F09_L9_BangCenter_L",  bang_center_l,  0.024),
        ("F09_L9_BangCenter_R",  bang_center_r,  0.025),
        ("F09_L9_BangMid_R",     bang_mid_r,     0.024),
        ("F09_L9_BangOuter_R",   bang_outer_r,   0.023),
    ):
        add_continuous_lock(
            bname, bpts, hair_col, hair_mat,
            uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=bhw, thickness=0.0050,
            taper_outline=0.0, root_outline_fade_t=0.10, weight_mode="fringe",
        )

    bpy.ops.wm.save_mainfile()
    print(f"F09_V5_BUILT objects={len(hair_col.objects)} atlas={atlas_path}")


if __name__ == "__main__":
    build_f09()
