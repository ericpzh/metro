"""Author Phase 1 hairstyle F06 (Side pixie — Fervent Fighter Short Hair, F01 v9.2 standard).

Continuous crown-to-nape multi-layer sculpted anime pixie cut:
- ZERO monolithic outer dome/mantle slab with straight painted lines.
- Compact hidden F06_InnerScalpCore (OutlineTaper=1.0) hugging the skull and stopping high at the
  forehead hairline and occipital nape so zero scalp core ever protrudes.
- 3 flush radial depth tiers of continuous crown-to-nape feathered strands:
    * Layers 0..2: Wide flush seam-seal under-cascade tapering snugly into the nape curve
    * Layers 3..5: Mid-layer staggered feathered pixie strands with gentle outward tip flicks
    * Layers 6..7: Parallel outer hero strands (lower nape taper + upper-back shag layer)
- Layer 8: Asymmetric temple/cheek/sideburn clusters + jaunty rear-ear pixie wing, all originating
  continuously from the off-center crown part over convex mid-crown control points (zero chord dip,
  zero disconnected floating ear splinters).
- Layer 9: Side-swept varied-width feathered bangs grounded flush to measured MannequinBody forehead
  coordinates (~3.5 mm contact, zero floating air tunnel) + signature curved crown ahoge.
- 1024x1024 dye-compatible F06_hair_atlas.png (alpha=0.5, bold ink borders, unified top-to-tip
  sub-strand detail & anime sheen) + metro_hair_normal_smooth=0.85.
- Bold stylized 3D outlines on outer strands (taper_outline=0.0) with inverted-hull outlines
  strictly disabled (uv1.y=1.0 / v_blender=0.0) on all ribbon undersides (k>=4) and sandwiched
  inner layers above s=0.78.

Run via:
  npm run blender:exec -- blender/anime-people/hair/F06.blend --script blender/anime-people/hair/build_f06.py
"""

from __future__ import annotations

import math
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "F06_hair_atlas.png"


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


def generate_f06_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas tailored for short feathered pixie strands.

    4 UV bands:
      - [0.00..0.18]: Hidden InnerScalpCore subtle root shading
      - [0.18..0.45]: Inner seam-seal strands
      - [0.45..0.72]: Mid feathered strands
      - [0.72..1.00]: Outer hero strands, bangs, sideburns, ear wings & ahoge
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
        # Luminous anime cel base with soft root AO and subtle feathered tip depth
        root_ao = (1.0 - smoothstep(0.0, 0.085, v_top)) * 0.11
        tip_grad = smoothstep(0.80, 1.0, v_top) * 0.06
        tone = base_tone - root_ao - tip_grad

        # Longitudinal sub-strand silk ribbing from crown to feathered tips
        sub_rib = 0.030 * math.cos(
            (u_local - 0.5) * math.pi * 6.0 + curve_dir * 0.55 * math.sin(v_top * math.pi * 1.4)
        )
        tone += sub_rib

        # Crisp Genshin-style upper-mid angel-ring sheen + soft secondary lower feather gleam
        halo_u_mask = 1.0 - smoothstep(0.26, 0.46, abs(u_local - 0.50))
        halo_crown = math.exp(
            -(((v_top - (0.32 + 0.015 * math.sin((u_local - 0.5) * math.pi * 2.0))) / 0.050) ** 2)
        )
        halo_lower = (
            math.exp(
                -(((v_top - (0.68 + 0.014 * math.cos((u_local - 0.5) * math.pi * 2.0))) / 0.068) ** 2)
            )
            * 0.56
        )
        tone += halo_amp * (halo_crown + halo_lower) * halo_u_mask

        # Crisp dark bevel framing the bold stylized ink border
        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.025, 0.16, edge_dist)) * 0.072

        # Continuous bold anime ink border from right below crown whorl to pointed tip
        root_ink_fade = smoothstep(0.018, 0.085, v_top)
        bw = border_width * (1.0 - 0.16 * smoothstep(0.86, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.48, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

        # Two gently curving continuous interior strand lines (v=0.06..0.94)
        ink = edge_ink
        for u0, amp, freq, phase, lw0, str_mult in (
            (0.36, 0.040, 1.3, 0.25, 0.0080, 1.00),
            (0.67, 0.036, 1.5, 1.40, 0.0070, 0.78),
        ):
            if 0.06 <= v_top <= 0.94:
                t_seg = (v_top - 0.06) / 0.88
                u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                d_line = abs(u_local - u_curve)
                lw = lw0 * (1.0 - 0.24 * smoothstep(0.74, 1.0, t_seg))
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

        # Clean crisp anime tip ink
        if v_top > 0.955:
            ink = max(ink, smoothstep(0.955, 0.992, v_top) * 0.80)

        return tone * (1.0 - ink) + 0.048 * ink

    for py in range(size):
        v_bl = (py + 0.5) / size
        v_top = 1.0 - v_bl
        row_off = py * size * 4

        for px in range(size):
            if px < b0_end:
                u0 = (px + 0.5) / max(1, b0_end)
                part_crease = (
                    0.13 * math.exp(-(((u0 - 0.54) / 0.09) ** 2)) * (1.0 - smoothstep(0.22, 0.55, v_top))
                )
                final_tone = 0.59 - 0.08 * v_top - part_crease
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
                    halo_amp=0.23,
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

    old_img = bpy.data.images.get("F06_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("F06_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact hidden inner scalp core (OutlineTaper=1.0) hugging the skull and stopping cleanly above the nape."""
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
            back_w = smoothstep(math.radians(32.0), math.radians(88.0), abs_front)

            # Stop high at forehead hairline (38 deg) and curve snugly around occiput (108 deg) without dipping below nape
            max_phi = math.radians(38.0) * (1.0 - back_w) + math.radians(108.0) * back_w
            phi = t * max_phi
            # Taper radius smoothly into occiput below equator so it never pokes through nape strands
            nape_tuck = 1.0 - 0.16 * smoothstep(math.radians(82.0), math.radians(112.0), phi) * back_w
            r_skull = 0.109 * math.sin(phi) * nape_tuck
            z = crown_z - 0.106 * (1.0 - math.cos(phi)) - 0.018 * (t ** 2.4) * back_w

            x = cx + math.sin(az) * r_skull * 0.96
            y = cy - math.cos(az) * r_skull * 0.99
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
                # v_blender=0.0 => uv1.y=1.0 in Three.js => NO inverted-hull outline
                loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("F06_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("F06_InnerScalpCore", mesh)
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
    thickness: float = 0.0054,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.12,
    suppress_outline_until_t: float = 0.0,
    head_center_xy: tuple[float, float] = (0.0, 0.004),
    ref_out_override: Vector | None = None,
) -> bpy.types.Object:
    """Build a solid, twist-free continuous crown-to-tip crescent anime hair strand (F01 v9.2 spec)."""
    pts_in = [Vector(p[0]) for p in ctrl_points]
    rads_in = [float(p[1]) for p in ctrl_points]
    tilts_in = [float(p[2]) for p in ctrl_points]

    sampled = eval_catmull_rom(pts_in, samples_per_seg)
    m = len(sampled)

    # 6-vertex crescent ribbon cross-section: k < 4 outward sculpted face, k >= 4 flat underside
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
                ramp = smoothstep(suppress_outline_until_t, min(0.96, suppress_outline_until_t + 0.14), t_v)
                base_t = 1.0 * (1.0 - ramp) + taper_outline * ramp
            else:
                root_fade = (1.0 - smoothstep(0.0, root_outline_fade_t, t_v)) * 0.80
                base_t = taper_outline + (1.0 - taper_outline) * root_fade
            tip_fade = smoothstep(0.92, 1.0, t_v) * 0.40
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
                # Underside faces: ALWAYS disable inverted-hull outline (ft=1.0 -> v_blender=0.0 -> uv1.y=1.0)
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


def pixie_crown_nape_point(
    az_deg: float,
    s: float,
    layer_idx: int,
    z_bottom: float,
    az_drift_deg: float = 0.0,
    tip_flick_rad: float = 0.0,
    nape_tuck_strength: float = 0.024,
    part_x_root: float = 0.012,
    part_y_root: float = 0.018,
) -> Vector:
    """Evaluate a sleek skull-hugging crown-to-nape pixie strand with smooth occipital taper & optional feather flick."""
    cx, cy = 0.0, 0.004
    crown_z = 1.641 + layer_idx * 0.00035

    # Tight radial tier spacing (0.70..1.05 mm) so all tiers sit flush as one sculpted head of hair
    layer_r = layer_idx * (0.00072 * (1.0 - smoothstep(0.35, 0.85, s)) + 0.00105 * smoothstep(0.35, 0.85, s))

    az_cur_deg = az_deg + az_drift_deg * smoothstep(0.12, 0.94, s)
    az = math.radians(az_cur_deg)

    # Smooth rounded crown dome (s in [0, 0.50]): follows measured MannequinBody skull (r_max ~0.114 at z=1.52)
    phi_join = math.radians(84.0)
    z_join = crown_z - 0.114 * (1.0 - math.cos(phi_join))
    r_join = (0.1145 + layer_r) * math.sin(phi_join)

    if s <= 0.50:
        u = s / 0.50
        phi = u * phi_join
        z_dome = crown_z - 0.114 * (1.0 - math.cos(phi))
        r_dome = (0.1145 + layer_r) * math.sin(phi)
        root_blend = smoothstep(0.0, 0.34, u)
        # Subtle pixie crown volume lift right across the upper parietal curve
        arch_puff = 0.0042 * math.sin(u * math.pi) * smoothstep(0.0, 0.30, u)
        x_dome = cx + math.sin(az) * (r_dome + arch_puff) * 0.985
        y_dome = cy - math.cos(az) * (r_dome + arch_puff) * 1.010

        x = part_x_root * (1.0 - root_blend) + x_dome * root_blend
        y = part_y_root * (1.0 - root_blend) + y_dome * root_blend
        z = (crown_z - 0.002) * (1.0 - root_blend) + (z_dome + arch_puff * 0.55) * root_blend
        return Vector((x, y, z))

    # Lower occipital taper (s in (0.50, 1.0]): hugs the inward curve of the back of the skull
    # cleanly down to the tapered nape, with optional crisp outward feather flick near the tip!
    u_fall = (s - 0.50) / 0.50
    z = z_join * (1.0 - u_fall) + z_bottom * u_fall

    # Back-of-head tapers much deeper toward the neck than behind-ear sides
    back_factor = 0.55 + 0.45 * max(0.0, -math.cos(az))
    tuck = -nape_tuck_strength * (u_fall ** 1.45) * back_factor
    # Lively anime pixie feathered tip flick (kicks gently outward right in the last 30% of length)
    flick = tip_flick_rad * (smoothstep(0.55, 1.0, u_fall) ** 1.35)

    r = r_join + tuck + flick
    x = cx + math.sin(az) * r * 0.990
    y = cy - math.cos(az) * r * 1.010
    return Vector((x, y, z))


def build_pixie_cascade_lock(
    name: str,
    az_deg: float,
    layer_idx: int,
    z_bottom: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.026,
    thickness: float = 0.0054,
    az_drift_deg: float = 0.0,
    tip_flick_rad: float = 0.0,
    nape_tuck_strength: float = 0.024,
    part_x_root: float = 0.012,
    part_y_root: float = 0.018,
    is_outer_trunk: bool = False,
    samples_per_seg: int = 3,
) -> bpy.types.Object:
    """Create one continuous crown-to-nape pixie hair strand."""
    s_stops = [0.00, 0.09, 0.22, 0.36, 0.50, 0.66, 0.80, 0.92, 1.00]
    w_profile = [0.42, 0.82, 1.02, 1.06, 1.04, 0.96, 0.80, 0.46, 0.06]
    tilt_base = 2.0 if az_deg < 180.0 else (-2.0 if az_deg > 180.0 else 0.0)
    tilts = [0.0, tilt_base * 0.4, tilt_base * 0.8, tilt_base, tilt_base, tilt_base * 0.8, tilt_base * 0.6, tilt_base * 0.8, tilt_base]

    ctrl = []
    for s, w, tilt in zip(s_stops, w_profile, tilts):
        p = pixie_crown_nape_point(
            az_deg=az_deg,
            s=s,
            layer_idx=layer_idx,
            z_bottom=z_bottom,
            az_drift_deg=az_drift_deg,
            tip_flick_rad=tip_flick_rad,
            nape_tuck_strength=nape_tuck_strength,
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
        eff_taper = 0.05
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


def build_f06() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_f06_ink_atlas(ATLAS_PATH, size=2048)

    import sys
    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_INNER = (0.185, 0.445)
    BAND_MID   = (0.455, 0.715)
    BAND_OUTER = (0.725, 0.995)

    # ------------------------------------------------------------------
    # 0. COMPACT HIDDEN SKULL CORE (OutlineTaper = 1.0)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # LAYERS 0..2 — FLUSH SEAM-SEAL UNDER-CASCADE (7 crown-to-nape locks)
    # Hugs the occiput cleanly down to a tapered feathered nape & covers behind-ear hairline!
    # Outlines suppressed above s=0.78 so zero inner-hull zebra bars poke through crown.
    # ------------------------------------------------------------------
    inner_specs = [
        # (name, az_deg, layer_idx, z_bottom, hw, az_drift, tip_flick, tuck, py_root)
        ("F06_L0_NapeC",    180.0, 0, 1.404, 0.058,  0.0, 0.001, 0.038, 0.024),
        ("F06_L1_NapeL1",   154.0, 1, 1.408, 0.054,  2.0, 0.002, 0.036, 0.020),
        ("F06_L1_NapeR1",   206.0, 1, 1.408, 0.054, -2.0, 0.002, 0.036, 0.020),
        ("F06_L2_BackL2",   128.0, 2, 1.416, 0.050,  3.0, 0.002, 0.030, 0.012),
        ("F06_L2_BackR2",   232.0, 2, 1.416, 0.050, -3.0, 0.002, 0.030, 0.012),
        ("F06_L2_EarBackL", 108.0, 2, 1.414, 0.046,  3.0, 0.001, 0.030, 0.002),
        ("F06_L2_EarBackR", 252.0, 2, 1.414, 0.046, -3.0, 0.001, 0.030, 0.002),
    ]
    for name, az, lyr, zb, hw, drift, flick, tuck, py_root in inner_specs:
        build_pixie_cascade_lock(
            name=name, az_deg=az, layer_idx=lyr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0050,
            az_drift_deg=drift, tip_flick_rad=flick, nape_tuck_strength=tuck,
            part_x_root=0.012, part_y_root=py_root, is_outer_trunk=False,
            samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # LAYERS 3..5 — MID-LAYER FEATHERED PIXIE STRANDS (8 continuous strands)
    # Creates staggered feathered depth across back and behind-ear zones (snug nape coverage!).
    # ------------------------------------------------------------------
    mid_specs = [
        ("F06_L3_MidL1",    166.0, 3, 1.410, 0.040,  1.5, 0.003, 0.035, 0.022),
        ("F06_L3_MidR1",    194.0, 3, 1.410, 0.040, -1.5, 0.003, 0.035, 0.022),
        ("F06_L4_MidL2",    140.0, 4, 1.418, 0.038,  2.5, 0.004, 0.029, 0.014),
        ("F06_L4_MidR2",    220.0, 4, 1.418, 0.038, -2.5, 0.004, 0.029, 0.014),
        ("F06_L5_EarMidL",  116.0, 5, 1.414, 0.038,  3.0, 0.003, 0.028, 0.004),
        ("F06_L5_EarMidR",  244.0, 5, 1.414, 0.038, -3.0, 0.003, 0.028, 0.004),
        ("F06_L5_SideMidL",  98.0, 5, 1.422, 0.034,  2.5, 0.003, 0.024, -0.004),
        ("F06_L5_SideMidR", 262.0, 5, 1.422, 0.034, -2.5, 0.004, 0.022, -0.004),
    ]
    for name, az, lyr, zb, hw, drift, flick, tuck, py_root in mid_specs:
        build_pixie_cascade_lock(
            name=name, az_deg=az, layer_idx=lyr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_MID,
            half_width=hw, thickness=0.0052,
            az_drift_deg=drift, tip_flick_rad=flick, nape_tuck_strength=tuck,
            part_x_root=0.012, part_y_root=py_root, is_outer_trunk=False,
            samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # LAYERS 6..7 — OUTER HERO FEATHERED PIXIE STRANDS (13 sculpted strands)
    # Bold stylized anime outlines (taper_outline=0.0), sleek cohesive leaf-tapered tips!
    # ------------------------------------------------------------------
    outer_lower_specs = [
        ("F06_L6_HeroC",     180.0, 6, 1.404, 0.028,  0.5, 0.003, 0.035, 0.022),
        ("F06_L6_HeroL1",    162.0, 6, 1.412, 0.027,  1.5, 0.005, 0.032, 0.018),
        ("F06_L6_HeroR1",    198.0, 6, 1.412, 0.027, -1.5, 0.005, 0.032, 0.018),
        ("F06_L6_HeroL2",    144.0, 6, 1.420, 0.026,  2.5, 0.006, 0.028, 0.012),
        ("F06_L6_HeroR2",    216.0, 6, 1.420, 0.026, -2.5, 0.006, 0.028, 0.012),
        ("F06_L6_HeroL3",    124.0, 6, 1.426, 0.026,  3.0, 0.007, 0.024, 0.004),
        ("F06_L6_HeroR3",    236.0, 6, 1.426, 0.026, -3.0, 0.007, 0.024, 0.004),
        # Character's left (+X) tucked lower-nape feather nestled cleanly under EarWing_L!
        ("F06_L7_RearWingL", 112.0, 7, 1.418, 0.026,  3.0, 0.006, 0.028, -0.004),
        # Character's right (-X) layered cheek-back feather curving smoothly into jaw silhouette!
        ("F06_L7_RearWingR", 252.0, 7, 1.434, 0.026, -3.0, 0.011, 0.016, -0.004),
    ]
    for name, az, lyr, zb, hw, drift, flick, tuck, py_root in outer_lower_specs:
        build_pixie_cascade_lock(
            name=name, az_deg=az, layer_idx=lyr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_OUTER,
            half_width=hw, thickness=0.0056,
            az_drift_deg=drift, tip_flick_rad=flick, nape_tuck_strength=tuck,
            part_x_root=0.013, part_y_root=py_root, is_outer_trunk=True,
            samples_per_seg=3,
        )

    # Upper-back shorter feathered shag layer (sleek sculpted anime pixie tiers, zero stray spikes!)
    outer_upper_specs = [
        ("F06_L7_ShagL1", 168.0, 7, 1.460, 0.025,  2.0, 0.006, 0.016, 0.018),
        ("F06_L7_ShagR1", 192.0, 7, 1.462, 0.025, -2.0, 0.006, 0.016, 0.018),
        ("F06_L7_ShagL2", 136.0, 7, 1.468, 0.024,  2.5, 0.008, 0.014, 0.008),
        ("F06_L7_ShagR2", 224.0, 7, 1.468, 0.024, -2.5, 0.008, 0.014, 0.008),
    ]
    for name, az, lyr, zb, hw, drift, flick, tuck, py_root in outer_upper_specs:
        build_pixie_cascade_lock(
            name=name, az_deg=az, layer_idx=lyr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_OUTER,
            half_width=hw, thickness=0.0054,
            az_drift_deg=drift, tip_flick_rad=flick, nape_tuck_strength=tuck,
            part_x_root=0.013, part_y_root=py_root, is_outer_trunk=True,
            samples_per_seg=3,
        )

    # ------------------------------------------------------------------
    # LAYER 8 — ASYMMETRIC SIDE-SWEPT TEMPLE, CHEEK & SIDEBURN CLUSTERS (6 continuous strands)
    # Every strand originates at the off-center crown part (x=+0.014) with an explicit convex
    # mid-crown control point (|x| ~ 0.075..0.090, z ~ 1.600..1.610) so zero chord dip or skull poke!
    # ------------------------------------------------------------------

    # 8A. Character's RIGHT (-X, viewer's LEFT): fuller cohesive cheek sweep curving cleanly around jaw
    side_sweep_r1 = [
        (( 0.012, -0.014, 1.643), 0.44,  0.0),
        ((-0.036, -0.022, 1.635), 0.92, -3.0),
        ((-0.078, -0.032, 1.610), 1.06, -4.0),   # Convex mid-crown arch
        ((-0.112, -0.038, 1.560), 1.06, -5.0),
        ((-0.121, -0.040, 1.500), 0.98, -3.0),
        ((-0.120, -0.046, 1.456), 0.74,  3.0),
        ((-0.106, -0.056, 1.428), 0.06, 10.0),
    ]
    add_continuous_lock(
        "F06_L8_SideSweep_R1", side_sweep_r1, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.026, thickness=0.0058,
        taper_outline=0.0, root_outline_fade_t=0.12,
    )

    # 8B. Character's RIGHT (-X) subtle layered cheek-back flick (cohesive sculptural leaf, not a stray spike!)
    side_step_r = [
        (( 0.012, -0.006, 1.643), 0.42,  0.0),
        ((-0.040, -0.010, 1.634), 0.90, -3.0),
        ((-0.084, -0.014, 1.606), 1.04, -4.0),
        ((-0.117, -0.018, 1.554), 1.02, -4.0),
        ((-0.126, -0.018, 1.500), 0.84, -5.0),
        ((-0.132, -0.016, 1.462), 0.06, -10.0),
    ]
    add_continuous_lock(
        "F06_L8_SideStep_R", side_step_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.025, thickness=0.0056,
        taper_outline=0.0, root_outline_fade_t=0.14,
    )

    # 8C. Character's RIGHT (-X) inner cheek-framing feathered lock curving flush along jaw
    cheek_tuck_r = [
        (( 0.010, -0.032, 1.641), 0.40,  0.0),
        ((-0.034, -0.052, 1.629), 0.88, -3.0),
        ((-0.072, -0.068, 1.600), 1.00, -5.0),
        ((-0.104, -0.072, 1.548), 0.98, -5.0),
        ((-0.107, -0.068, 1.488), 0.82, -2.0),
        ((-0.094, -0.076, 1.446), 0.48,  6.0),
        ((-0.078, -0.082, 1.430), 0.06, 10.0),
    ]
    add_continuous_lock(
        "F06_L8_CheekTuck_R", cheek_tuck_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.024, thickness=0.0056,
        taper_outline=0.0, root_outline_fade_t=0.12,
    )

    # 8D. Character's LEFT (+X, viewer's RIGHT): signature forward-curving feathered sideburn in front of ear
    sideburn_l = [
        (( 0.016, -0.028, 1.642), 0.42,  0.0),
        (( 0.054, -0.044, 1.629), 0.90,  3.0),
        (( 0.086, -0.056, 1.598), 1.04,  5.0),   # Convex mid-crown arch
        (( 0.114, -0.058, 1.546), 1.02,  5.0),
        (( 0.113, -0.064, 1.490), 0.84,  2.0),
        (( 0.098, -0.074, 1.458), 0.50, -6.0),
        (( 0.078, -0.082, 1.444), 0.06, -10.0),
    ]
    add_continuous_lock(
        "F06_L8_Sideburn_L", sideburn_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.025, thickness=0.0058,
        taper_outline=0.0, root_outline_fade_t=0.12,
    )

    # 8E. Character's LEFT (+X) flush temple-to-nape seal strand (hugs behind-ear curve down to z=1.416 so zero dark nape gap!)
    temple_fill_l = [
        (( 0.016, -0.014, 1.642), 0.46,  0.0),
        (( 0.056, -0.022, 1.630), 0.94,  3.0),
        (( 0.090, -0.026, 1.600), 1.06,  4.0),
        (( 0.117, -0.024, 1.548), 1.04,  4.0),
        (( 0.118, -0.008, 1.492), 0.94,  2.0),
        (( 0.104,  0.014, 1.446), 0.72, -4.0),
        (( 0.080,  0.034, 1.416), 0.06, -8.0),
    ]
    add_continuous_lock(
        "F06_L8_TempleFill_L", temple_fill_l, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.032, thickness=0.0054,
        taper_outline=0.04, root_outline_fade_t=0.16, suppress_outline_until_t=0.78,
    )

    # 8F. Character's LEFT (+X) ONE bold sculptural jaunty rear-ear wing (matches Fervent Fighter right wing!)
    ear_wing_l = [
        (( 0.016, -0.002, 1.643), 0.44,  0.0),
        (( 0.058, -0.004, 1.632), 0.92,  3.0),
        (( 0.094, -0.006, 1.602), 1.04,  4.0),
        (( 0.119, -0.004, 1.548), 1.04,  5.0),
        (( 0.128,  0.004, 1.498), 0.90,  8.0),
        (( 0.150,  0.012, 1.480), 0.06, 14.0),
    ]
    add_continuous_lock(
        "F06_L8_EarWing_L", ear_wing_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.027, thickness=0.0060,
        taper_outline=0.0, root_outline_fade_t=0.12,
    )

    # ------------------------------------------------------------------
    # LAYER 9 — SIDE-SWEPT VARIED-WIDTH FEATHERED BANGS + CROWN AHOGE (9 strands)
    # Grounded ~4.0 mm flush to measured MannequinBody forehead:
    #   z=1.63: y=-0.072, z=1.61: y=-0.095, z=1.58: y=-0.115, z=1.54: y=-0.123
    # Upper halves overlap seamlessly above z=1.568 (ZERO dark painted scalp rectangle in gaps!),
    # separating cleanly below z=1.565 into crisp skin-only inverted-V forehead windows!
    # ------------------------------------------------------------------

    # 9A. Prominent central feathered bang sweeping gently right-to-left (-X)
    bang_center_main = [
        (( 0.016, -0.044, 1.640), 0.44,  0.0),
        (( 0.006, -0.084, 1.618), 0.98, -2.0),
        ((-0.006, -0.116, 1.580), 1.10, -3.0),
        ((-0.015, -0.125, 1.540), 0.92, -3.0),
        ((-0.030, -0.120, 1.474), 0.08, -4.0),
    ]
    add_continuous_lock(
        "F06_L9_BangCenterMain", bang_center_main, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.023, thickness=0.0056,
        taper_outline=0.0, root_outline_fade_t=0.10,
    )

    # 9B. Companion split-V central bang lock creating the iconic twin-notched center bang!
    bang_center_sub = [
        (( 0.018, -0.045, 1.640), 0.44,  0.0),
        (( 0.019, -0.084, 1.617), 0.96,  1.0),
        (( 0.016, -0.115, 1.578), 1.04,  0.0),
        (( 0.006, -0.123, 1.542), 0.78, -2.0),
        ((-0.003, -0.122, 1.512), 0.07, -4.0),
    ]
    add_continuous_lock(
        "F06_L9_BangCenterSub", bang_center_sub, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.020, thickness=0.0052,
        taper_outline=0.0, root_outline_fade_t=0.12,
    )

    # 9C. Character's LEFT (+X, viewer's RIGHT) layered side-swept bang (overlaps CenterSub cleanly past z=1.558!)
    bang_left_wide = [
        (( 0.020, -0.044, 1.640), 0.46,  0.0),
        (( 0.030, -0.082, 1.617), 1.00,  3.0),
        (( 0.040, -0.112, 1.576), 1.12,  4.0),
        (( 0.056, -0.115, 1.538), 0.94,  3.0),
        (( 0.043, -0.117, 1.490), 0.08, -4.0),
    ]
    add_continuous_lock(
        "F06_L9_BangLeftWide", bang_left_wide, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.025, thickness=0.0056,
        taper_outline=0.0, root_outline_fade_t=0.10,
    )

    # 9D. Character's LEFT (+X) outer temple bang seamlessly bridging BangLeftWide into Sideburn_L
    bang_left_outer = [
        (( 0.022, -0.036, 1.641), 0.44,  0.0),
        (( 0.050, -0.068, 1.620), 0.96,  4.0),
        (( 0.078, -0.088, 1.580), 1.06,  5.0),
        (( 0.094, -0.090, 1.536), 0.88,  4.0),
        (( 0.086, -0.092, 1.496), 0.07, -4.0),
    ]
    add_continuous_lock(
        "F06_L9_BangLeftOuter", bang_left_outer, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.024, thickness=0.0056,
        taper_outline=0.0, root_outline_fade_t=0.10,
    )

    # 9E. Character's RIGHT (-X, viewer's LEFT) sweeping diagonal side bang
    bang_right_sweep = [
        (( 0.012, -0.042, 1.640), 0.44,  0.0),
        ((-0.018, -0.080, 1.618), 0.98, -4.0),
        ((-0.048, -0.106, 1.578), 1.08, -5.0),
        ((-0.074, -0.102, 1.536), 0.92, -4.0),
        ((-0.084, -0.096, 1.494), 0.07,  4.0),
    ]
    add_continuous_lock(
        "F06_L9_BangRightSweep", bang_right_sweep, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.025, thickness=0.0056,
        taper_outline=0.0, root_outline_fade_t=0.10,
    )

    # 9F. Feathered inner forehead wisp bridging upper hairline between CenterMain and RightSweep
    bang_right_wisp = [
        (( 0.012, -0.046, 1.639), 0.38,  0.0),
        ((-0.010, -0.084, 1.616), 0.90, -3.0),
        ((-0.030, -0.114, 1.578), 0.96, -3.0),
        ((-0.044, -0.118, 1.546), 0.62, -2.0),
        ((-0.048, -0.117, 1.526), 0.06,  0.0),
    ]
    add_continuous_lock(
        "F06_L9_BangRightWisp", bang_right_wisp, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.017, thickness=0.0048,
        taper_outline=0.04, root_outline_fade_t=0.14,
    )

    # 9G. High tucked forehead-hairline root-seal bridges (sit safely behind bang roots above z=1.568)
    part_seal_l = [
        (( 0.016, -0.045, 1.638), 0.50, 0.0),
        (( 0.028, -0.076, 1.617), 0.98, 2.0),
        (( 0.042, -0.105, 1.584), 0.90, 3.0),
        (( 0.050, -0.110, 1.562), 0.08, 3.0),
    ]
    part_seal_r = [
        (( 0.012, -0.045, 1.638), 0.50,  0.0),
        ((-0.016, -0.078, 1.616), 0.98, -2.0),
        ((-0.042, -0.104, 1.584), 0.90, -3.0),
        ((-0.058, -0.106, 1.562), 0.08, -3.0),
    ]
    add_continuous_lock(
        "F06_L9_PartSeal_L", part_seal_l, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.028, thickness=0.0046,
        taper_outline=0.12, root_outline_fade_t=0.20, suppress_outline_until_t=0.82,
    )
    add_continuous_lock(
        "F06_L9_PartSeal_R", part_seal_r, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.028, thickness=0.0046,
        taper_outline=0.12, root_outline_fade_t=0.20, suppress_outline_until_t=0.82,
    )

    # 9H. Signature energetic curved top ahoge / cowlick from Fervent Fighter Short Hair (Manekina).png!
    # Compactly arched (peak z ~ 1.660, z_max ~ 1.670) so 100% stays cleanly inside the studio frame with top margin!
    crown_ahoge = [
        (( 0.014, -0.006, 1.635), 0.34, 0.0),
        (( 0.008, -0.008, 1.650), 0.88, 0.0),
        ((-0.012, -0.010, 1.660), 1.00, 0.0),
        ((-0.042, -0.012, 1.667), 0.72, 0.0),
        ((-0.074, -0.010, 1.656), 0.05, 0.0),
    ]
    add_continuous_lock(
        "F06_L9_CrownAhoge", crown_ahoge, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.0105, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.18,
        ref_out_override=Vector((0.0, -1.0, 0.25)),
    )

    bpy.ops.wm.save_mainfile()
    print(f"F06_V3_BUILT objects={len(hair_col.objects)} atlas={atlas_path}")


if __name__ == "__main__":
    build_f06()
