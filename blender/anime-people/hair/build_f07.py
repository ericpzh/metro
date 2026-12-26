"""Author Phase 1 hairstyle F07 (Low chignon — Fireflies of Hope Long Hair, F01 v9.2 standard).

v4 Polish (fixes all 3 live WebGL Honey-blonde verification findings):
1. Zero back-crown dark vertical outline striping (Crit 4):
   - Harmonized all 15 parallel outer swept crown strands (`F07_L1_Outer*`) onto ONE smooth uniform
     radial surface (`layer_off = 0.0024`, flush crescent edges `py = +0.10`) so neighboring strands
     never dive under one another.
   - Added `suppress_edge_outlines=True` on adjacent crown dome strands so tucked side faces
     (`k=0, k=3`) set `uv1.y=1.0` (`v_blender=0.0`), while central outward crest faces (`k=1, k=2`)
     keep full `taper_outline=0.0` for a bold silhouette outline from every angle — zero 3 mm hull
     slashes ever stab through the back crown in Honey blonde or Ash brown!
2. Zero stepped/lumpy diagonal ridge on side crown (Crit 2 & 3):
   - Removed oblique cross-cutting `L2_SideGather*` slabs; unified the side-to-nape sweep directly
     into the 15 parallel `F07_L1_Outer*` strands (`az = 66..294 deg`) over flush Layer-0 behind-ear
     nape seal ribbons (`F07_L0_NapeSeal_L/R`, 100% outline-suppressed).
   - Grounded `L4` cheek/temple framing clusters onto the exact crown ellipsoid in the upper crown
     (`z >= 1.53`, `samples_per_seg = 4`) for a buttery-smooth rounded temple-to-nape contour.
3. Clean, graceful soft side-swept feathery bangs (Crit 5):
   - Raised & tucked `F07_L5_InBang_*` hairline-seal strands `12–16 mm` above the brow line
     (`z_tip = 1.526..1.534`, 100% outline-suppressed) so zero inner micro-teeth peek out at the hem.
   - Sculpted 6 cohesive, gracefully curved asymmetric hero bangs (`samples_per_seg = 4`, crisp
     tapered anime tips `0.05`) matching `Fireflies of Hope Long Hair.png`.
4. Preserves the approved plump multi-coil sculpted low nape chignon (`z >= 1.375`, zero neck or
   `burgundy-sand` collar clipping in `Medium walk`) and compact hidden cores (`OutlineTaper=1.0`).

Run via:
  npm run blender:exec -- blender/anime-people/hair/F07.blend --script blender/anime-people/hair/build_f07.py
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "F07_hair_atlas.png"

# Canonical woman head measurements (from MannequinBody in F07.blend):
HEAD_CX = 0.0
HEAD_CY = 0.002
CROWN_Z = 1.645
HEAD_CZ = 1.528
NAPE_GATHER = Vector((0.0, 0.108, 1.434))
CHIGNON_CENTER = Vector((0.0, 0.124, 1.434))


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


def generate_f07_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas (F01 v9.2 ink & sheen standard)."""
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
        root_ao = (1.0 - smoothstep(0.0, 0.075, v_top)) * 0.10
        tip_grad = smoothstep(0.84, 1.0, v_top) * 0.055
        tone = base_tone - root_ao - tip_grad

        sub_rib = 0.030 * math.cos(
            (u_local - 0.5) * math.pi * 6.0 + curve_dir * 0.55 * math.sin(v_top * math.pi * 1.5)
        )
        tone += sub_rib

        halo_u_mask = 1.0 - smoothstep(0.28, 0.47, abs(u_local - 0.50))
        halo_crown = math.exp(
            -(((v_top - (0.25 + 0.012 * math.sin((u_local - 0.5) * math.pi * 2.0))) / 0.048) ** 2)
        )
        halo_mid = (
            math.exp(
                -(((v_top - (0.54 + 0.014 * math.cos((u_local - 0.5) * math.pi * 2.0))) / 0.070) ** 2)
            )
            * 0.70
        )
        halo_lower = (
            math.exp(
                -(((v_top - (0.78 + 0.012 * math.sin((u_local - 0.5) * math.pi * 2.0))) / 0.058) ** 2)
            )
            * 0.46
        )
        # Hard, broken cel reflection inside the soft crown sheen.
        # Two tapered facets leave a narrow ink break on each swept lock.
        facet = max(0.0, 1.0 - abs(u_local - 0.36) / 0.19,
                    0.78 - abs(u_local - 0.63) / 0.14)
        glint = smoothstep(0.78 - 0.18 * facet, 0.90 - 0.18 * facet, halo_crown)
        tone += 0.105 * glint * smoothstep(0.02, 0.38, facet)
        tone += halo_amp * (halo_crown + halo_mid + halo_lower) * halo_u_mask

        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.024, 0.155, edge_dist)) * 0.072

        root_ink_fade = smoothstep(0.018, 0.09, v_top)
        bw = border_width * (1.0 - 0.16 * smoothstep(0.86, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.48, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

        ink = edge_ink
        for u0, amp, freq, phase, lw0, str_mult in (
            (0.35, 0.042, 1.4, 0.25, 0.0082, 1.00),
            (0.67, 0.038, 1.5, 1.40, 0.0072, 0.80),
        ):
            if 0.06 <= v_top <= 0.94:
                t_seg = (v_top - 0.06) / 0.88
                u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                d_line = abs(u_local - u_curve)
                lw = lw0 * (1.0 - 0.25 * smoothstep(0.75, 1.0, t_seg))
                taper = smoothstep(0.0, 0.10, t_seg) * (1.0 - smoothstep(0.86, 1.0, t_seg))
                halo_break = 1.0 - 0.52 * halo_crown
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
                part_crease = 0.12 * math.exp(-(((u0 - 0.50) / 0.09) ** 2)) * (1.0 - smoothstep(0.20, 0.55, v_top))
                final_tone = 0.58 - 0.07 * v_top - part_crease
            elif px < b1_end:
                u_l = (px - b0_end + 0.5) / max(1, b1_end - b0_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.64, halo_amp=0.14,
                    edge_ink_strength=0.66, border_width=0.020,
                    inner_line_strength=0.38, curve_dir=1.0,
                )
            elif px < b2_end:
                u_l = (px - b1_end + 0.5) / max(1, b2_end - b1_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.69, halo_amp=0.19,
                    edge_ink_strength=0.78, border_width=0.021,
                    inner_line_strength=0.48, curve_dir=-1.0,
                )
            else:
                u_l = (px - b2_end + 0.5) / max(1, size - b2_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.72, halo_amp=0.22,
                    edge_ink_strength=0.88, border_width=0.023,
                    inner_line_strength=0.56, curve_dir=1.0,
                )

            r, g, b, a = tone_to_srgb_hair(final_tone)
            idx = row_off + px * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

    old_img = bpy.data.images.get("F07_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("F07_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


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


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact skull-hugging inner core (`OutlineTaper = 1.0`, zero hull outline!)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 24
    segs_v = 9
    grid = []
    for iv in range(segs_v + 1):
        t = iv / segs_v
        row = []
        for iu in range(segs_u + 1):
            u_c = iu / segs_u
            ang_front = (u_c - 0.5) * 2.0 * math.pi
            az = ang_front % (2.0 * math.pi)
            abs_front = abs(ang_front)
            side_w = smoothstep(math.radians(32.0), math.radians(74.0), abs_front)
            back_w = smoothstep(math.radians(78.0), math.radians(138.0), abs_front)

            max_phi = (
                math.radians(44.0) * (1.0 - side_w)
                + (math.radians(102.0) * (1.0 - back_w) + math.radians(126.0) * back_w) * side_w
            )
            phi = t * max_phi
            rx = 0.1110
            ry = 0.1165
            rz = 0.1125
            sin_p = math.sin(phi)
            cos_p = math.cos(phi)
            nape_tuck = 1.0 - 0.12 * smoothstep(math.radians(92.0), math.radians(126.0), phi)
            x = HEAD_CX + math.sin(az) * rx * sin_p * nape_tuck
            y = HEAD_CY - math.cos(az) * ry * sin_p * nape_tuck
            z = (CROWN_Z - 0.008) - rz * (1.0 - cos_p)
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
    mesh = bpy.data.meshes.new("F07_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("F07_InnerScalpCore", mesh)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)
    return obj


def build_hidden_chignon_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact hidden inner bun core (`OutlineTaper = 1.0`) tucked strictly INSIDE the sculpted coils."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=8, radius=1.0)
    # Fill the diagonal sightline through the side wraps without lifting the silhouette.
    rx, ry, rz = 0.047, 0.032, 0.038
    for v in bm.verts:
        # Keep the center recessed so the overlapping woven strands stay visible.
        side = smoothstep(0.30, 0.72, abs(v.co.x))
        v.co = Vector((
            CHIGNON_CENTER.x + v.co.x * (rx + 0.012 * side),
            CHIGNON_CENTER.y + 0.002 + 0.008 * side + v.co.y * (ry + 0.011 * side),
            CHIGNON_CENTER.z + v.co.z * rz,
        ))

    for f in bm.faces:
        for loop in f.loops:
            p = loop.vert.co - CHIGNON_CENTER
            u = 0.02 + 0.14 * clamp01(0.5 + math.atan2(p.x, p.y) / (2.0 * math.pi))
            vv = clamp01(0.5 + p.z / (2.2 * rz))
            loop[uv_layer].uv = (u, vv)
            loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("F07_ChignonCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("F07_ChignonCore", mesh)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)
    return obj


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
    root_outline_fade_t: float = 0.12,
    tip_outline_fade_t: float = 0.92,
    suppress_outline_until_t: float = 0.0,
    suppress_edge_outlines: bool = False,
    suppress_edge_until_t: float = 0.0,
    flush_crescent: bool = False,
    radial_center: Vector | None = None,
    use_spherical_out: bool = False,
) -> bpy.types.Object:
    """Build a solid, twist-free continuous crescent-section anime hair strand or chignon coil.

    - All ribbon undersides (`k >= 4`) strictly receive `uv1.y = 1.0` (`v_blender = 0.0`).
    - When `suppress_edge_outlines=True` (for tightly tiled crown strands), the tucked outer edges
      (`k = 0` and `k = 3`) also receive `uv1.y = 1.0` while central crest faces (`k = 1, 2`) keep
      bold `taper_outline` — preserving a crisp head silhouette outline from every angle while
      guaranteeing ZERO vertical inverted-hull slashes ever poke through adjacent crown strands!
    """
    pts_in = [Vector(p[0]) for p in ctrl_points]
    rads_in = [float(p[1]) for p in ctrl_points]
    tilts_in = [float(p[2]) for p in ctrl_points]

    sampled = eval_catmull_rom(pts_in, samples_per_seg)
    m = len(sampled)

    if flush_crescent:
        # Gentler edge tuck so adjacent crown strands tile cleanly side-by-side without diving under neighbors
        prof = [
            (-1.00,  0.10, 0.00, 1.00),
            (-0.52,  0.80, 0.24, 0.45),
            ( 0.00,  1.00, 0.50, 0.00),
            ( 0.52,  0.80, 0.76, 0.45),
            ( 1.00,  0.10, 1.00, 1.00),
            ( 0.00, -0.35, 0.50, 1.00),
        ]
    else:
        prof = [
            (-1.00, -0.16, 0.00, 1.00),
            (-0.52,  0.74, 0.24, 0.45),
            ( 0.00,  1.00, 0.50, 0.00),
            ( 0.52,  0.74, 0.76, 0.45),
            ( 1.00, -0.16, 1.00, 1.00),
            ( 0.00, -0.48, 0.50, 1.00),
        ]
    n_prof = len(prof)
    u_min, u_max = uv_band
    u_span = u_max - u_min

    center_ref = radial_center if radial_center is not None else Vector((HEAD_CX, HEAD_CY, HEAD_CZ))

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

        sph_dir = co - center_ref
        if sph_dir.length_squared > 1e-8:
            sph_dir.normalize()
        else:
            sph_dir = Vector((0.0, 1.0, 0.0))

        if use_spherical_out:
            out_dir = sph_dir
        else:
            radial_xy = Vector((co.x - center_ref.x, co.y - center_ref.y, 0.0))
            if radial_xy.length_squared < 1e-6:
                radial_xy = Vector((0.0, -1.0, 0.0))
            else:
                radial_xy.normalize()
            crown_w = smoothstep(1.48, 1.62, co.z)
            nape_w = smoothstep(1.48, 1.42, co.z) * smoothstep(0.02, 0.09, co.y)
            sph_w = max(crown_w, nape_w * 0.85)
            out_dir = radial_xy * (1.0 - sph_w) + sph_dir * sph_w
            if out_dir.length_squared > 1e-6:
                out_dir.normalize()
            else:
                out_dir = Vector((0.0, 0.0, 1.0))

        out_ax = out_dir - tang * out_dir.dot(tang)
        if out_ax.length_squared < 1e-8:
            fallback = Vector((0.0, 1.0, 0.0)) if abs(tang.y) < 0.85 else Vector((0.0, 0.0, 1.0))
            out_ax = fallback - tang * fallback.dot(tang)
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
        th = thickness * (0.34 + 0.66 * min(1.15, r_val))

        ring = []
        for px, py, _ua, _ct in prof:
            v_co = co + x_ax * (px * w) + out_ax * (py * th)
            ring.append(bm.verts.new(v_co))
        rings.append(ring)
        t_vals.append(t_along)

    for i in range(m - 1):
        r0, r1 = rings[i], rings[i + 1]
        v0 = 1.0 - t_vals[i]
        v1 = 1.0 - t_vals[i + 1]

        def calc_vertex_taper(t_v: float, prof_idx: int) -> float:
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
            if tip_outline_fade_t < 1.0:
                tip_fade = smoothstep(tip_outline_fade_t, 1.0, t_v) * 0.48
                base_t = min(1.0, base_t + (1.0 - base_t) * tip_fade)
            # Smooth continuous cross-section vertex taper (zero cliff at edge!) when requested
            cross_w = 0.0
            if suppress_edge_outlines:
                cross_w = 1.0
            elif suppress_edge_until_t > 0.0:
                cross_w = 1.0 - smoothstep(suppress_edge_until_t * 0.75, suppress_edge_until_t, t_v)
            if cross_w > 0.0:
                ct = prof[prof_idx][3] * cross_w
                base_t = max(base_t, ct)
            return min(1.0, base_t)

        for k in range(n_prof):
            nk = (k + 1) % n_prof
            f = bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
            if k < 4:
                u_k = u_min + prof[k][2] * u_span
                u_nk = u_min + prof[nk][2] * u_span
                ft0_k = calc_vertex_taper(t_vals[i], k)
                ft0_nk = calc_vertex_taper(t_vals[i], nk)
                ft1_nk = calc_vertex_taper(t_vals[i + 1], nk)
                ft1_k = calc_vertex_taper(t_vals[i + 1], k)
            else:
                # Underside of every ribbon: outline strictly disabled!
                u_k = u_min + 0.50 * u_span
                u_nk = u_min + 0.50 * u_span
                ft0_k = ft0_nk = ft1_nk = ft1_k = 1.0

            f.loops[0][uv_layer].uv = (u_k, v0)
            f.loops[1][uv_layer].uv = (u_nk, v0)
            f.loops[2][uv_layer].uv = (u_nk, v1)
            f.loops[3][uv_layer].uv = (u_k, v1)
            f.loops[0][taper_layer].uv = (1.0, 1.0 - ft0_k)
            f.loops[1][taper_layer].uv = (1.0, 1.0 - ft0_nk)
            f.loops[2][taper_layer].uv = (1.0, 1.0 - ft1_nk)
            f.loops[3][taper_layer].uv = (1.0, 1.0 - ft1_k)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)
    return obj


def swept_crown_point(
    az_start_deg: float,
    s: float,
    layer_off: float,
    part_y_root: float = 0.008,
    gather_x_spread: float = 0.026,
    gather_z_off: float = 0.0,
    pull_power: float = 1.35,
    pull_strength: float = 0.84,
) -> Vector:
    """Evaluate a unified, silky-smooth crown strand sweeping from top crown into low nape gather."""
    delta_from_back = az_start_deg - 180.0
    pull_k = smoothstep(0.36, 0.98, s)
    az_cur_deg = 180.0 + delta_from_back * (1.0 - pull_strength * (pull_k ** pull_power))
    az = math.radians(az_cur_deg)

    phi_max = math.radians(125.0)
    phi = s * phi_max

    rx = 0.1160 + layer_off
    ry = 0.1215 + layer_off
    rz = 0.1155 + layer_off * 0.45

    crown_puff = 0.0028 * math.sin(smoothstep(0.0, 0.62, s) * math.pi)
    occiput_tuck = 1.0 - 0.05 * smoothstep(0.58, 0.92, s)

    sin_p = math.sin(phi)
    cos_p = math.cos(phi)

    x_dome = HEAD_CX + math.sin(az) * (rx + crown_puff) * sin_p * occiput_tuck
    y_dome = HEAD_CY - math.cos(az) * (ry + crown_puff) * sin_p * occiput_tuck
    z_dome = (CROWN_Z + layer_off * 0.35) - rz * (1.0 - cos_p)

    root_blend = smoothstep(0.0, 0.22, s)
    x = x_dome * root_blend
    y = part_y_root * (1.0 - root_blend) + y_dome * root_blend
    z = (CROWN_Z - 0.0008 + layer_off * 0.25) * (1.0 - root_blend) + z_dome * root_blend

    gather_blend = smoothstep(0.72, 1.00, s)
    frac_side = max(-1.0, min(1.0, -delta_from_back / 118.0))
    target = Vector((
        frac_side * gather_x_spread,
        NAPE_GATHER.y + layer_off * 0.65 + (1.0 - abs(frac_side)) * 0.006,
        NAPE_GATHER.z + gather_z_off + abs(frac_side) * 0.004,
    ))
    return Vector((x, y, z)).lerp(target, gather_blend)


def build_swept_crown_strand(
    name: str,
    az_start_deg: float,
    layer_off: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float,
    thickness: float,
    part_y_root: float,
    is_outer: bool,
    gather_x_spread: float = 0.026,
    gather_z_off: float = 0.0,
    pull_strength: float = 0.84,
) -> bpy.types.Object:
    s_stops = [0.00, 0.10, 0.22, 0.36, 0.52, 0.68, 0.84, 0.94, 1.00]
    w_prof  = [0.24, 0.62, 0.84, 0.98, 1.02, 0.92, 0.72, 0.46, 0.24]
    # Zero tilt on outer crown strands so they tile cleanly tangent to the smooth dome!
    tilts = [0.0] * len(s_stops)

    ctrl = []
    for s, w, tilt in zip(s_stops, w_prof, tilts):
        p = swept_crown_point(
            az_start_deg=az_start_deg,
            s=s,
            layer_off=layer_off,
            part_y_root=part_y_root,
            gather_x_spread=gather_x_spread,
            gather_z_off=gather_z_off,
            pull_strength=pull_strength,
        )
        ctrl.append(((p.x, p.y, p.z), w, tilt))

    return add_continuous_lock(
        name=name,
        ctrl_points=ctrl,
        hair_col=hair_col,
        hair_mat=hair_mat,
        uv_band=uv_band,
        samples_per_seg=3 if is_outer else 2,
        base_half_width=half_width,
        thickness=thickness,
        taper_outline=0.0 if is_outer else 1.0,
        root_outline_fade_t=0.18,
        tip_outline_fade_t=0.88,
        suppress_outline_until_t=0.0 if is_outer else 1.0,
        suppress_edge_outlines=is_outer,  # Prevents adjacent crown strands from stabbing dark 3mm hull bars!
        flush_crescent=is_outer,
    )


def build_chignon_coil(
    name: str,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    theta_start_deg: float,
    theta_end_deg: float,
    rx: float,
    ry: float,
    rz: float,
    tilt_x_deg: float = 0.0,
    tilt_y_deg: float = 0.0,
    tilt_z_deg: float = 0.0,
    center_offset: tuple[float, float, float] = (0.0, 0.0, 0.0),
    y_bulge: float = 0.0,
    half_width: float = 0.021,
    thickness: float = 0.0080,
    ribbon_tilt_deg: float = 0.0,
    steps: int = 8,
    samples_per_seg: int = 3,
    taper_outline: float = 0.0,
) -> bpy.types.Object:
    """Sculpt a plump, organic curved 3D ribbon coil wrapping smoothly around the low nape chignon."""
    tx = math.radians(tilt_x_deg)
    ty = math.radians(tilt_y_deg)
    tz = math.radians(tilt_z_deg)
    cx_t, sx_t = math.cos(tx), math.sin(tx)
    cy_t, sy_t = math.cos(ty), math.sin(ty)
    cz_t, sz_t = math.cos(tz), math.sin(tz)

    c_off = Vector(center_offset)
    ctrl = []

    for i in range(steps):
        u = i / max(1, steps - 1)
        th = math.radians(theta_start_deg + (theta_end_deg - theta_start_deg) * u)
        lx = rx * math.cos(th)
        lz = rz * math.sin(th)
        ly = ry * (0.20 + 0.80 * math.sin(u * math.pi)) + y_bulge * math.sin(u * math.pi)

        y1 = ly * cx_t - lz * sx_t
        z1 = ly * sx_t + lz * cx_t
        x1 = lx
        x2 = x1 * cy_t + z1 * sy_t
        z2 = -x1 * sy_t + z1 * cy_t
        y2 = y1
        x3 = x2 * cz_t - y2 * sz_t
        y3 = x2 * sz_t + y2 * cz_t
        z3 = z2

        pos = CHIGNON_CENTER + c_off + Vector((x3, y3, z3))
        if pos.y < 0.088:
            pos.y = 0.088
        if pos.z < 1.384:
            pos.z = 1.384

        end_taper = smoothstep(0.0, 0.22, u) * (1.0 - smoothstep(0.78, 1.0, u))
        rad = 0.34 + 0.72 * end_taper
        ctrl.append(((pos.x, pos.y, pos.z), rad, ribbon_tilt_deg))

    return add_continuous_lock(
        name=name,
        ctrl_points=ctrl,
        hair_col=hair_col,
        hair_mat=hair_mat,
        uv_band=uv_band,
        samples_per_seg=samples_per_seg,
        base_half_width=half_width,
        thickness=thickness,
        taper_outline=taper_outline,
        root_outline_fade_t=0.14,
        tip_outline_fade_t=0.86,
        radial_center=CHIGNON_CENTER + Vector((0.0, -0.014, 0.0)),
        use_spherical_out=True,
    )


def crown_ellipsoid_pt(az_deg: float, z: float, rad_add: float = 0.0024) -> tuple[float, float, float]:
    """Compute a point strictly seated on the unified outer crown ellipsoid (`rx=0.116+rad, ry=0.1215+rad`)."""
    az = math.radians(az_deg)
    rx = 0.1160 + rad_add
    ry = 0.1215 + rad_add
    rz = 0.1155 + rad_add * 0.45
    cz_top = CROWN_Z + rad_add * 0.35
    cos_p = max(-0.85, min(1.0, 1.0 - (cz_top - z) / rz))
    sin_p = math.sqrt(max(0.001, 1.0 - cos_p * cos_p))
    puff = 0.0028 * math.sin(clamp01(math.acos(cos_p) / math.radians(78.0)) * math.pi)
    x = HEAD_CX + math.sin(az) * (rx + puff) * sin_p
    y = HEAD_CY - math.cos(az) * (ry + puff) * sin_p
    return (x, y, z)


def build_f07() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_f07_ink_atlas(ATLAS_PATH, size=2048)

    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_INNER = (0.185, 0.445)
    BAND_MID   = (0.455, 0.715)
    BAND_OUTER = (0.725, 0.995)

    # ------------------------------------------------------------------
    # 0. COMPACT HIDDEN INNER CORES (OutlineTaper = 1.0 -> ZERO outline poke-through!)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)
    build_hidden_chignon_core(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # LAYER 0 — FLUSH INNER SEAM-SEAL SWEPT CROWN + BEHIND-EAR NAPE SEAL (100% outline-suppressed!)
    # Thin profile (th=0.0026) seated cleanly underneath Layer 1 (loff=0.0024) => ZERO poke-through!
    # ------------------------------------------------------------------
    inner_crown_specs = [
        ("F07_L0_CrownC",     180.0, 0.0000, 0.050,  0.024,  0.000),
        ("F07_L0_CrownL1",    154.0, 0.0000, 0.048,  0.020,  0.001),
        ("F07_L0_CrownR1",    206.0, 0.0000, 0.048,  0.020,  0.001),
        ("F07_L0_CrownL2",    128.0, 0.0000, 0.046,  0.012,  0.002),
        ("F07_L0_CrownR2",    232.0, 0.0000, 0.046,  0.012,  0.002),
        ("F07_L0_CrownL3",    102.0, 0.0000, 0.046,  0.000,  0.003),
        ("F07_L0_CrownR3",    258.0, 0.0000, 0.046,  0.000,  0.003),
        ("F07_L0_CrownSideL",  76.0, 0.0000, 0.044, -0.012,  0.004),
        ("F07_L0_CrownSideR", 284.0, 0.0000, 0.044, -0.012,  0.004),
    ]
    for name, az, loff, hw, py_root, gz in inner_crown_specs:
        build_swept_crown_strand(
            name=name, az_start_deg=az, layer_off=loff,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0026, part_y_root=py_root,
            is_outer=False, gather_x_spread=0.026, gather_z_off=gz, pull_strength=0.80,
        )

    # Flush behind-ear lower nape seal (covers the lower jaw-back dark scalp wedge cleanly with zero lumps!)
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        nape_seal = [
            # Follow the convex temple above the ear. The previous straight chord
            # sank inside the 113 mm scalp between the fringe and the gather.
            ((sgn * 0.090, -0.026, 1.590), 0.44, 0.0),
            ((sgn * 0.113, -0.014, 1.553), 0.92, 0.0),
            ((sgn * 0.115,  0.002, 1.518), 1.00, 0.0),
            ((sgn * 0.111,  0.025, 1.484), 1.00, 0.0),
            # Roll behind the ear before descending, overlapping the rear
            # crown locks on both sides of the bun.
            ((sgn * 0.098,  0.056, 1.463), 1.10, 0.0),
            ((sgn * 0.082,  0.078, 1.449), 1.08, 0.0),
            ((sgn * 0.068,  0.088, 1.428), 0.90, 0.0),
            ((sgn * 0.028,  0.108, 1.426), 0.48, 0.0),
        ]
        add_continuous_lock(
            f"F07_L0_NapeSeal_{tag}", nape_seal, hair_col, hair_mat,
            uv_band=BAND_MID, samples_per_seg=2, base_half_width=0.034, thickness=0.0032,
            taper_outline=1.0, suppress_outline_until_t=1.0,
        )

    # ------------------------------------------------------------------
    # LAYER 1 — UNIFIED PARALLEL SWEPT CROWN STRANDS (15 continuous crown-to-nape strands!)
    # ALL share IDENTICAL radial surface (`layer_off = 0.0024`) + `flush_crescent=True` +
    # `suppress_edge_outlines=True`: ZERO back-crown vertical outline slashes in Honey blonde &
    # ZERO diagonal side-crown ridge lumps!
    # ------------------------------------------------------------------
    outer_crown_specs = [
        ("F07_L1_OuterC",    180.0, 0.029,  0.026, BAND_OUTER,  0.000, 0.84),
        ("F07_L1_OuterL1",   164.0, 0.028,  0.022, BAND_MID,    0.000, 0.84),
        ("F07_L1_OuterR1",   196.0, 0.028,  0.022, BAND_MID,    0.000, 0.84),
        ("F07_L1_OuterL2",   148.0, 0.028,  0.016, BAND_OUTER,  0.001, 0.84),
        ("F07_L1_OuterR2",   212.0, 0.028,  0.016, BAND_OUTER,  0.001, 0.84),
        ("F07_L1_OuterL3",   132.0, 0.028,  0.010, BAND_MID,    0.001, 0.82),
        ("F07_L1_OuterR3",   228.0, 0.028,  0.010, BAND_MID,    0.001, 0.82),
        ("F07_L1_OuterL4",   115.0, 0.028,  0.002, BAND_OUTER,  0.000, 0.80),
        ("F07_L1_OuterR4",   245.0, 0.028,  0.002, BAND_OUTER,  0.000, 0.80),
        ("F07_L1_OuterL5",    98.0, 0.029, -0.006, BAND_MID,   -0.001, 0.76),
        ("F07_L1_OuterR5",   262.0, 0.029, -0.006, BAND_MID,   -0.001, 0.76),
        ("F07_L1_OuterL6",    82.0, 0.031, -0.014, BAND_OUTER, -0.003, 0.72),
        ("F07_L1_OuterR6",   278.0, 0.031, -0.014, BAND_OUTER, -0.003, 0.72),
        ("F07_L1_OuterL7",    66.0, 0.032, -0.020, BAND_MID,   -0.005, 0.68),
        ("F07_L1_OuterR7",   294.0, 0.032, -0.020, BAND_MID,   -0.005, 0.68),
    ]
    for name, az, hw, py_root, band, gz, pstr in outer_crown_specs:
        build_swept_crown_strand(
            name=name, az_start_deg=az, layer_off=0.0024,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=band,
            half_width=hw, thickness=0.0040, part_y_root=py_root,
            is_outer=True, gather_x_spread=0.032, gather_z_off=gz, pull_strength=pstr,
        )

    # ------------------------------------------------------------------
    # LAYER 3 — PLUMP, INTRICATE MULTI-STRAND SCULPTED LOW NAPE CHIGNON
    # Nestled snugly at `CHIGNON_CENTER = (0.0, 0.124, 1.434)` (bottom z >= 1.384 — zero collar clip!).
    # ------------------------------------------------------------------
    collar_top = [
        ((-0.056, 0.096, 1.438), 0.40,  0.0),
        ((-0.040, 0.112, 1.464), 0.94,  4.0),
        (( 0.000, 0.122, 1.474), 1.08,  0.0),
        (( 0.040, 0.112, 1.464), 0.94, -4.0),
        (( 0.056, 0.096, 1.438), 0.40,  0.0),
    ]
    collar_bot = [
        ((-0.054, 0.096, 1.430), 0.40,  0.0),
        ((-0.038, 0.112, 1.402), 0.92, -4.0),
        (( 0.000, 0.122, 1.392), 1.06,  0.0),
        (( 0.038, 0.112, 1.402), 0.92,  4.0),
        (( 0.054, 0.096, 1.430), 0.40,  0.0),
    ]
    add_continuous_lock(
        "F07_L3_BunCollarTop", collar_top, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.022, thickness=0.0072,
        taper_outline=0.0, root_outline_fade_t=0.14, tip_outline_fade_t=0.86,
        radial_center=CHIGNON_CENTER + Vector((0.0, -0.022, 0.0)), use_spherical_out=True,
    )
    add_continuous_lock(
        "F07_L3_BunCollarBot", collar_bot, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.021, thickness=0.0070,
        taper_outline=0.0, root_outline_fade_t=0.14, tip_outline_fade_t=0.86,
        radial_center=CHIGNON_CENTER + Vector((0.0, -0.022, 0.0)), use_spherical_out=True,
    )

    build_chignon_coil(
        "F07_L3_CoilOuter_UL_LR", hair_col, hair_mat, uv_band=BAND_OUTER,
        theta_start_deg=185.0, theta_end_deg=-25.0,
        rx=0.060, ry=0.036, rz=0.040,
        tilt_x_deg=4.0, tilt_y_deg=8.0, tilt_z_deg=-4.0,
        center_offset=(-0.003, 0.004, 0.000), y_bulge=0.005,
        half_width=0.022, thickness=0.0076, ribbon_tilt_deg=4.0,
        steps=8, samples_per_seg=3, taper_outline=0.0,
    )
    build_chignon_coil(
        "F07_L3_CoilOuter_UR_LL", hair_col, hair_mat, uv_band=BAND_OUTER,
        theta_start_deg=-5.0, theta_end_deg=205.0,
        rx=0.060, ry=0.038, rz=0.039,
        tilt_x_deg=-4.0, tilt_y_deg=-8.0, tilt_z_deg=4.0,
        center_offset=(0.003, 0.005, -0.001), y_bulge=0.006,
        half_width=0.022, thickness=0.0076, ribbon_tilt_deg=-4.0,
        steps=8, samples_per_seg=3, taper_outline=0.0,
    )
    build_chignon_coil(
        "F07_L3_CoilOuter_LowerL", hair_col, hair_mat, uv_band=BAND_OUTER,
        theta_start_deg=250.0, theta_end_deg=410.0,
        rx=0.060, ry=0.032, rz=0.042,
        tilt_x_deg=-10.0, tilt_y_deg=-10.0, tilt_z_deg=6.0,
        center_offset=(0.004, 0.002, -0.002), y_bulge=0.006,
        half_width=0.022, thickness=0.0078, ribbon_tilt_deg=-4.0,
        steps=8, samples_per_seg=3, taper_outline=0.0,
    )
    build_chignon_coil(
        "F07_L3_CoilOuter_LowerR", hair_col, hair_mat, uv_band=BAND_OUTER,
        theta_start_deg=290.0, theta_end_deg=130.0,
        rx=0.060, ry=0.032, rz=0.042,
        tilt_x_deg=10.0, tilt_y_deg=10.0, tilt_z_deg=-6.0,
        center_offset=(-0.004, 0.002, -0.002), y_bulge=0.006,
        half_width=0.022, thickness=0.0078, ribbon_tilt_deg=4.0,
        steps=8, samples_per_seg=3, taper_outline=0.0,
    )
    build_chignon_coil(
        "F07_L3_CoilKnot_A", hair_col, hair_mat, uv_band=BAND_OUTER,
        theta_start_deg=15.0, theta_end_deg=205.0,
        rx=0.044, ry=0.032, rz=0.034,
        tilt_x_deg=14.0, tilt_y_deg=8.0, tilt_z_deg=8.0,
        center_offset=(0.002, 0.012, 0.005), y_bulge=0.008,
        half_width=0.021, thickness=0.0076, ribbon_tilt_deg=6.0,
        steps=7, samples_per_seg=2, taper_outline=0.0,
    )
    build_chignon_coil(
        "F07_L3_CoilKnot_B", hair_col, hair_mat, uv_band=BAND_MID,
        theta_start_deg=195.0, theta_end_deg=385.0,
        rx=0.044, ry=0.032, rz=0.033,
        tilt_x_deg=-14.0, tilt_y_deg=-8.0, tilt_z_deg=-8.0,
        center_offset=(-0.002, 0.012, -0.004), y_bulge=0.008,
        half_width=0.021, thickness=0.0076, ribbon_tilt_deg=-6.0,
        steps=7, samples_per_seg=2, taper_outline=0.0,
    )
    knot_bridge_1 = [
        ((-0.048, 0.128, 1.452), 0.38,  8.0),
        ((-0.022, 0.158, 1.454), 0.98,  6.0),
        (( 0.006, 0.168, 1.436), 1.08,  0.0),
        (( 0.030, 0.156, 1.414), 0.94, -6.0),
        (( 0.048, 0.126, 1.410), 0.36, -8.0),
    ]
    knot_bridge_2 = [
        (( 0.048, 0.128, 1.450), 0.38, -8.0),
        (( 0.024, 0.156, 1.446), 0.94, -6.0),
        ((-0.006, 0.163, 1.428), 1.06,  0.0),
        ((-0.030, 0.154, 1.412), 0.92,  6.0),
        ((-0.048, 0.126, 1.412), 0.36,  8.0),
    ]
    add_continuous_lock(
        "F07_L3_CoilBridge_1", knot_bridge_1, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.020, thickness=0.0078,
        taper_outline=0.0, root_outline_fade_t=0.14, tip_outline_fade_t=0.86,
        radial_center=CHIGNON_CENTER + Vector((0.0, -0.012, 0.0)), use_spherical_out=True,
    )
    add_continuous_lock(
        "F07_L3_CoilBridge_2", knot_bridge_2, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.019, thickness=0.0076,
        taper_outline=0.0, root_outline_fade_t=0.14, tip_outline_fade_t=0.86,
        radial_center=CHIGNON_CENTER + Vector((0.0, -0.012, 0.0)), use_spherical_out=True,
    )

    # ------------------------------------------------------------------
    # LAYER 4 — FLUSH LAYERED FACE-FRAMING CHEEK & TEMPLE CLUSTERS (6 strands, 3 per side!)
    # Upper crown anchors (`z >= 1.54`) sit STRICTLY on the unified crown ellipsoid (+0.6..1.0mm
    # over L1) with `suppress_edge_until_t = 0.48` => ZERO temple step-off or side-crown lumps!
    # ------------------------------------------------------------------
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        az_tf = 70.0 if sgn > 0 else 290.0
        az_cl = 56.0 if sgn > 0 else 304.0
        az_ci = 44.0 if sgn > 0 else 316.0

        # 4A. Soft layered outer temple sweep (seated flush on crown ellipsoid above z=1.53!)
        temple_flare = [
            ((sgn * 0.003, -0.022, 1.644), 0.30,  0.0),
            (crown_ellipsoid_pt(az_tf, 1.632, 0.0026), 0.80, 0.0),
            (crown_ellipsoid_pt(az_tf, 1.606, 0.0028), 0.96, 0.0),  # Exact convex crown ellipsoid!
            (crown_ellipsoid_pt(az_tf, 1.564, 0.0030), 1.00, 0.0),
            ((sgn * 0.114, -0.032, 1.504), 0.94,  sgn * 2.0),
            ((sgn * 0.116, -0.020, 1.454), 0.66,  sgn * 4.0),
            ((sgn * 0.122, -0.006, 1.424), 0.28,  sgn * 8.0),
            ((sgn * 0.126,  0.006, 1.410), 0.05,  sgn * 10.0),
        ]
        add_continuous_lock(
            f"F07_L4_TempleFlare_{tag}", temple_flare, hair_col, hair_mat,
            uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.022, thickness=0.0046,
            taper_outline=0.0, root_outline_fade_t=0.16, suppress_edge_until_t=0.50, flush_crescent=True,
        )

        # 4B. Longer tapered chin-level framing lock hugging the outer jawline
        cheek_long = [
            ((sgn * 0.003, -0.034, 1.643), 0.30,  0.0),
            (crown_ellipsoid_pt(az_cl, 1.630, 0.0028), 0.82, 0.0),
            (crown_ellipsoid_pt(az_cl, 1.604, 0.0030), 0.96, 0.0),
            (crown_ellipsoid_pt(az_cl, 1.560, 0.0032), 0.98, 0.0),
            ((sgn * 0.106, -0.058, 1.498), 0.90,  sgn * 2.0),
            ((sgn * 0.101, -0.058, 1.440), 0.66, -sgn * 4.0),
            ((sgn * 0.088, -0.064, 1.402), 0.34, -sgn * 10.0),
            ((sgn * 0.074, -0.068, 1.384), 0.05, -sgn * 14.0),
        ]
        add_continuous_lock(
            f"F07_L4_CheekLong_{tag}", cheek_long, hair_col, hair_mat,
            uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.021, thickness=0.0048,
            taper_outline=0.0, root_outline_fade_t=0.16, suppress_edge_until_t=0.50,
        )

        # 4C. Inner soft cheek-hugging lock curving gracefully inward toward lower cheek/chin
        cheek_inner = [
            ((sgn * 0.003, -0.046, 1.641), 0.30,  0.0),
            (crown_ellipsoid_pt(az_ci, 1.624, 0.0030), 0.80, 0.0),
            (crown_ellipsoid_pt(az_ci, 1.594, 0.0032), 0.92, 0.0),
            ((sgn * 0.082, -0.084, 1.552), 0.92,  sgn * 3.0),
            ((sgn * 0.094, -0.076, 1.494), 0.78,  sgn * 2.0),
            ((sgn * 0.088, -0.078, 1.446), 0.46, -sgn * 6.0),
            ((sgn * 0.066, -0.088, 1.422), 0.05, -sgn * 12.0),
        ]
        add_continuous_lock(
            f"F07_L4_CheekInner_{tag}", cheek_inner, hair_col, hair_mat,
            uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.019, thickness=0.0046,
            taper_outline=0.0, root_outline_fade_t=0.16, suppress_edge_until_t=0.50,
        )

    # ------------------------------------------------------------------
    # LAYER 5 — GRACEFUL SOFT SIDE-SWEPT FEATHERY BANGS (Matching `Fireflies of Hope Long Hair.png`!)
    # - 5A. Inner hairline-seal bangs raised 12–16 mm above brow (`z_tip = 1.526..1.534`, 100% outline-
    #       suppressed) so they seal the upper forehead cleanly with ZERO micro-teeth poking out!
    # - 5B. 6 cohesive, smoothly curved hero bangs with crisp organic anime tips (zero chopped teeth!).
    # ------------------------------------------------------------------
    def forehead_y(x: float, z: float, offset: float = 0.0045) -> float:
        dz = max(-0.08, min(0.115, z - 1.528))
        if dz >= 0.0:
            kz = min(0.985, dz / 0.116)
            r_h = math.sqrt(max(0.01, 1.0 - kz * kz))
            rx_z = 0.1125 * r_h
            ry_z = 0.1185 * r_h
        else:
            rx_z = 0.1125 * (1.0 - 0.08 * (-dz / 0.08))
            ry_z = 0.1185
        kx = min(0.96, abs(x) / max(0.02, rx_z))
        y_surf = -ry_z * math.sqrt(max(0.04, 1.0 - kx * kx))
        return y_surf - offset

    def make_bang(
        name: str,
        x_root: float,
        x_mid: float,
        x_tip: float,
        z_tip: float,
        hw: float,
        th: float,
        rad_off: float,
        uv_band: tuple[float, float],
        is_outer: bool,
        tilt_deg: float = 0.0,
        tip_softness: float = 0.05,
    ) -> None:
        z_stops = [1.644, 1.624, 1.594, 1.556, (1.556 + z_tip) * 0.5, z_tip]
        x_stops = [
            x_root * 0.20,
            x_root * 0.72 + x_mid * 0.18,
            x_root * 0.30 + x_mid * 0.70,
            x_mid * 0.76 + x_tip * 0.24,
            x_mid * 0.45 + x_tip * 0.55,
            x_tip,
        ]
        r_stops = [0.34, 0.88, 1.04, 1.02, 0.85, tip_softness]
        offs = [rad_off - 0.0008, rad_off, rad_off + 0.0008, rad_off + 0.0016, rad_off + 0.0024, rad_off + 0.0030]
        ctrl = []
        for idx, (xv, zv, rv, ov) in enumerate(zip(x_stops, z_stops, r_stops, offs)):
            if idx == 0:
                yv = -0.024 - abs(x_root) * 0.18
            else:
                yv = forehead_y(xv, zv, offset=ov)
            ctrl.append(((xv, yv, zv), rv, tilt_deg * (idx / 5.0)))

        add_continuous_lock(
            name=name,
            ctrl_points=ctrl,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=uv_band,
            samples_per_seg=4 if is_outer else 2,
            base_half_width=hw,
            thickness=th,
            taper_outline=0.0 if is_outer else 1.0,
            root_outline_fade_t=0.18,
            tip_outline_fade_t=0.95,
            suppress_outline_until_t=0.0 if is_outer else 1.0,
            suppress_edge_until_t=0.58 if is_outer else 0.0,
        )

    # 5A. Raised & tucked inner upper-forehead hairline seal (NEVER peeks below hero bang hem!)
    inner_bang_specs = [
        ("F07_L5_InBang_L2",  0.048,  0.058,  0.062, 1.526, 0.024),
        ("F07_L5_InBang_L1",  0.020,  0.028,  0.032, 1.532, 0.025),
        ("F07_L5_InBang_C",  -0.004,  0.002,  0.008, 1.534, 0.026),
        ("F07_L5_InBang_R1", -0.026, -0.022, -0.016, 1.532, 0.025),
        ("F07_L5_InBang_R2", -0.048, -0.056, -0.060, 1.526, 0.024),
    ]
    for name, xr, xm, xt, zt, hw in inner_bang_specs:
        make_bang(name, xr, xm, xt, zt, hw=hw, th=0.0030, rad_off=0.0030, uv_band=BAND_INNER, is_outer=False, tip_softness=0.14)

    # 5B. 6 Cohesive Graceful Soft Side-Swept Hero Bangs (matching `Fireflies of Hope Long Hair.png`!)
    # Smooth curved swoop across center brow + organic overlapping brow-hugging tips (no regular sawtooth!)
    hero_bang_specs = [
        ("F07_L5_Bang_L2",    0.052,  0.064,  0.072, 1.498, 0.024,  4.0, BAND_OUTER, 0.0056, 0.06),
        ("F07_L5_Bang_L1",    0.026,  0.042,  0.064, 1.515, 0.024,  5.0, BAND_MID,   0.0058, 0.08),
        ("F07_L5_Bang_Swoop",-0.018,  0.008,  0.050, 1.508, 0.033,  7.0, BAND_OUTER, 0.0070, 0.07),
        ("F07_L5_Bang_CSub", -0.028, -0.014,  0.027, 1.512, 0.028,  5.0, BAND_MID,   0.0062, 0.08),
        ("F07_L5_Bang_R1",   -0.042, -0.038, 0.001, 1.505, 0.031,  3.0, BAND_OUTER, 0.0058, 0.08),
        ("F07_L5_Bang_R2",   -0.054, -0.064, -0.045, 1.501, 0.028, -4.0, BAND_OUTER, 0.0056, 0.06),
    ]
    for name, xr, xm, xt, zt, hw, tilt, band, roff, tsoft in hero_bang_specs:
        make_bang(name, xr, xm, xt, zt, hw=hw, th=0.0048, rad_off=roff, uv_band=band, is_outer=True, tilt_deg=tilt, tip_softness=tsoft)

    # 5C. Flush Crown Parting Arch (zero V-notch at top center, edge-outline suppressed!)
    crown_cap = [
        ((0.000,  0.028, 1.644), 0.45, 0.0),
        ((0.000,  0.000, 1.646), 0.86, 0.0),
        ((0.000, -0.030, 1.644), 0.68, 0.0),
        ((0.000, -0.062, 1.630), 0.28, 0.0),
    ]
    add_continuous_lock(
        "F07_L5_CrownPartArch", crown_cap, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=2, base_half_width=0.018, thickness=0.0034,
        taper_outline=0.0, root_outline_fade_t=0.22, tip_outline_fade_t=0.78,
        suppress_edge_outlines=True, flush_crescent=True,
    )

    bpy.ops.wm.save_mainfile()
    total_verts = sum(len(o.data.vertices) for o in hair_col.objects if o.type == "MESH")
    total_polys = sum(len(o.data.polygons) for o in hair_col.objects if o.type == "MESH")
    print(f"F07_V4_BUILT objects={len(hair_col.objects)} verts={total_verts} polys={total_polys} atlas={atlas_path}")


if __name__ == "__main__":
    build_f07()
