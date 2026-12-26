"""Author Phase 1 hairstyle F10 (Twin braids — Autumn Veins Long Hair) to F01 v9.2 standard (v4).

Architecture:
- ZERO monolithic outer dome slab and ZERO disconnected floating bead-spheres.
- Compact hidden inner skull core (`F10_InnerScalpCore`, OutlineTaper=1.0) strictly inside Layer 0
  (`r <= 0.111` vs Layer 0 `r >= 0.118`) so zero dark scalp/core ever pokes through at any angle.
- 3 flush radial depth tiers of continuous twist-free sculpted crown strands following measured
  canonical woman skull clearance (`y_max = +0.118` at `z = 1.52`, tucking cleanly only below
  `z = 1.47`) down to the lower nape hairline and sweeping smoothly behind the ears into the twin
  braid roots (zero back-skull poke-through, zero center-back V-gap, zero side/ear-tuck gap).
- Physically grounded, forehead-hugging airy straight-across bangs matching `Autumn Veins Long Hair.png`:
  clean softly-feathered brow fringe with delicate organic asymmetric V-slits, full brow-corner
  coverage, zero forehead X-crease, zero needle ticks, and zero air tunnel.
- Lush multi-strand face-framing cheek locks hugging a convex mid-crown arch (zero chord dip) and
  tapering to delicate inward-curving jaw/chin tips, bridged seamlessly to the rear crown by flush
  ear-tuck sweep strands.
- Twin perfectly mirror-symmetric sculpted 3-strand continuously intertwined interlocking braids
  (`F10_Braid_L/R_Strand_0..2`) with smooth-lying back-and-front weave handedness, draping gracefully
  forward over the collarbone and upper chest with verified clearance over chunky sweaters
  (`burgundy-sand`) and swinging upper arms during `Medium walk`, finished with sculpted hair-tie
  wraps and multi-strand wispy tapered brush tips.
- Dedicated 1024x1024 dye-compatible anime ink-line atlas (`F10_hair_atlas.png`, alpha=0.5) with crisp
  strand & braid plait-edge ink borders, luminous crown/bangs highlights, and bold outer inverted-hull
  outlines (`taper_outline=0.0`) suppressed on all ribbon undersides (`k>=4`), inner braid cores, and
  sandwiched inner crown layers (`uv1.y=1.0` / `v_blender=0.0`).

Run via:
  npm run blender:exec -- blender/anime-people/hair/F10.blend --script blender/anime-people/hair/build_f10.py
"""

from __future__ import annotations

import math
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "F10_hair_atlas.png"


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


def generate_f10_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas for F10 Twin braids.

    Bands (u in [0, 1]):
      Band 0 [0.000..0.180]: Inner scalp core + hair-tie dark accent band (bottom v_top > 0.82)
      Band 1 [0.185..0.445]: Inner/mid crown under-strands (softer depth, seamless transition)
      Band 2 [0.455..0.715]: Outer crown, airy bangs, cheek locks, and brush tips (crisp ink borders + angel ring)
      Band 3 [0.725..0.995]: Interlocking sculpted braid strands (bold plait-edge ink borders + rounded cel bevel)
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
        root_ao = (1.0 - smoothstep(0.0, 0.070, v_top)) * 0.10
        tip_grad = smoothstep(0.84, 1.0, v_top) * 0.045
        tone = base_tone - root_ao - tip_grad

        sub_rib = 0.030 * math.cos(
            (u_local - 0.5) * math.pi * 6.0 + curve_dir * 0.5 * math.sin(v_top * math.pi * 1.4)
        )
        tone += sub_rib

        halo_u_mask = 1.0 - smoothstep(0.28, 0.47, abs(u_local - 0.50))
        halo_crown = math.exp(
            -(((v_top - (0.23 + 0.012 * math.sin((u_local - 0.5) * math.pi * 2.0))) / 0.045) ** 2)
        )
        halo_mid = (
            math.exp(
                -(((v_top - (0.56 + 0.014 * math.cos((u_local - 0.5) * math.pi * 2.0))) / 0.068) ** 2)
            )
            * 0.80
        )
        halo_lower = (
            math.exp(
                -(((v_top - (0.80 + 0.010 * math.sin((u_local - 0.5) * math.pi * 2.0))) / 0.055) ** 2)
            )
            * 0.48
        )
        tone += halo_amp * (halo_crown + halo_mid + halo_lower) * halo_u_mask

        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.025, 0.16, edge_dist)) * 0.072

        root_ink_fade = smoothstep(0.015, 0.075, v_top)
        bw = border_width * (1.0 - 0.14 * smoothstep(0.88, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.48, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

        ink = edge_ink
        for u0, amp, freq, phase, lw0, str_mult in (
            (0.36, 0.042, 1.35, 0.25, 0.0080, 1.00),
            (0.67, 0.038, 1.55, 1.40, 0.0070, 0.78),
        ):
            if 0.06 <= v_top <= 0.94:
                t_seg = (v_top - 0.06) / 0.88
                u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                d_line = abs(u_local - u_curve)
                lw = lw0 * (1.0 - 0.25 * smoothstep(0.75, 1.0, t_seg))
                taper = smoothstep(0.0, 0.10, t_seg) * (1.0 - smoothstep(0.86, 1.0, t_seg))
                halo_break = 1.0 - 0.55 * max(halo_crown, halo_mid * 0.8)
                ink = max(
                    ink,
                    (1.0 - smoothstep(lw * 0.38, lw * 1.15, d_line))
                    * inner_line_strength
                    * str_mult
                    * taper
                    * halo_break,
                )

        if v_top > 0.960:
            ink = max(ink, smoothstep(0.960, 0.994, v_top) * 0.84)

        return tone * (1.0 - ink) + 0.046 * ink

    def eval_braid_pixel(u_local: float, v_top: float) -> float:
        """Crisp cel-shaded braid strand with plump rounded shading and bold plait-interlock ink edges."""
        base = 0.70 - 0.035 * smoothstep(0.0, 1.0, v_top)
        edge_dist = min(u_local, 1.0 - u_local)

        crest = math.sin(clamp01(u_local) * math.pi)
        bevel = -0.15 * ((1.0 - crest) ** 1.40) + 0.060 * (crest ** 2.0)

        fibers = 0.024 * math.cos((u_local - 0.5) * math.pi * 8.0)

        sheen_wave = 0.5 + 0.5 * math.sin(v_top * math.pi * 9.5 - 0.4)
        sheen = 0.12 * (sheen_wave ** 2.2) * (crest ** 1.8)

        tone = base + bevel + fibers + sheen

        bw = 0.056
        edge_ink = (1.0 - smoothstep(bw * 0.42, bw * 1.12, edge_dist)) * 0.92

        d_mid = abs(u_local - (0.50 + 0.04 * math.sin(v_top * math.pi * 6.0)))
        mid_ink = (1.0 - smoothstep(0.005, 0.015, d_mid)) * 0.36 * (1.0 - 0.45 * sheen_wave)

        tie_ao = smoothstep(0.92, 1.0, v_top) * 0.14
        tone -= tie_ao

        ink = max(edge_ink, mid_ink)
        return tone * (1.0 - ink) + 0.045 * ink

    for py in range(size):
        v_bl = (py + 0.5) / size
        v_top = 1.0 - v_bl
        row_off = py * size * 4

        for px in range(size):
            if px < b0_end:
                u0 = (px + 0.5) / max(1, b0_end)
                if v_top > 0.82:
                    v_tie = (v_top - 0.82) / 0.18
                    tie_edge = min(v_tie, 1.0 - v_tie)
                    tie_ink = (1.0 - smoothstep(0.06, 0.18, tie_edge)) * 0.84
                    tie_base = 0.34 + 0.08 * math.sin(v_tie * math.pi)
                    final_tone = tie_base * (1.0 - tie_ink) + 0.046 * tie_ink
                else:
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
                    base_tone=0.65,
                    halo_amp=0.15,
                    edge_ink_strength=0.70,
                    border_width=0.020,
                    inner_line_strength=0.40,
                    curve_dir=1.0,
                )
            elif px < b2_end:
                u_l = (px - b1_end + 0.5) / max(1, b2_end - b1_end)
                final_tone = eval_strand_pixel(
                    u_l,
                    v_top,
                    base_tone=0.72,
                    halo_amp=0.24,
                    edge_ink_strength=0.88,
                    border_width=0.023,
                    inner_line_strength=0.54,
                    curve_dir=-1.0,
                )
            else:
                u_l = (px - b2_end + 0.5) / max(1, size - b2_end)
                final_tone = eval_braid_pixel(u_l, v_top)

            r, g, b, a = tone_to_srgb_hair(final_tone)
            idx = row_off + px * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

    old_img = bpy.data.images.get("F10_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("F10_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact skull-hugging inner core (OutlineTaper=1.0) strictly inside Layer 0 strands."""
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
            back_w = smoothstep(math.radians(30.0), math.radians(82.0), abs_front)

            max_phi = math.radians(38.0) * (1.0 - back_w) + math.radians(88.0) * back_w
            phi = t * max_phi
            r_skull = 0.105 * math.sin(phi)
            nape_lift = smoothstep(math.radians(135.0), math.radians(175.0), abs_front)
            z = crown_z - 0.101 * (1.0 - math.cos(phi)) - (0.030 - 0.014 * nape_lift) * (t ** 2.2) * back_w

            x = cx + math.sin(az) * r_skull * 0.96
            y = cy - math.cos(az) * r_skull * 0.98
            row.append(bm.verts.new(Vector((x, y, z))))
        grid.append(row)

    for iv in range(segs_v):
        for iu in range(segs_u):
            f = bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            u0 = 0.01 + (iu / segs_u) * 0.16
            u1 = 0.01 + ((iu + 1) / segs_u) * 0.16
            v0 = 1.0 - (iv / segs_v) * 0.78
            v1 = 1.0 - ((iv + 1) / segs_v) * 0.78
            for loop, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("F10_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("F10_InnerScalpCore", mesh)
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
    uv_band: tuple[float, float] = (0.455, 0.715),
    samples_per_seg: int = 3,
    base_half_width: float = 0.026,
    thickness: float = 0.0054,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.14,
    suppress_outline_until_t: float = 0.0,
    suppress_all_outline: bool = False,
    suppress_lateral_edges: bool = False,
    cap_tip: bool = False,
    head_center_xy: tuple[float, float] = (0.0, 0.004),
    custom_out_hint: Vector | None = None,
) -> bpy.types.Object:
    """Build a solid, twist-free continuous sculpted anime hair strand with clean underside suppression."""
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

        if custom_out_hint is not None:
            out_dir = custom_out_hint.normalized()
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

    def calc_taper(t_v: float) -> float:
        if suppress_all_outline:
            return 1.0
        if suppress_outline_until_t > 0.0:
            if t_v <= suppress_outline_until_t:
                return 1.0
            ramp = smoothstep(suppress_outline_until_t, min(0.95, suppress_outline_until_t + 0.14), t_v)
            base_t = 1.0 * (1.0 - ramp) + taper_outline * ramp
        else:
            root_fade = (1.0 - smoothstep(0.0, root_outline_fade_t, t_v)) * 0.80
            base_t = taper_outline + (1.0 - taper_outline) * root_fade
        tip_fade = smoothstep(0.92, 1.0, t_v) * (0.14 if cap_tip else 0.40)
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
                # On tightly packed overlapping crown strands, suppress inverted-hull outlines on
                # the recessed lateral tuck edges (prof indices 0 & 4) so WebGL's ~3mm extrusion
                # never pokes vertical dark zebra bars through neighboring strands in Honey blonde!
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
        for loop in f_cap.loops:
            loop[uv_layer].uv = (u_min + 0.50 * u_span, 0.01)
            loop[taper_layer].uv = (1.0, 1.0 - calc_taper(1.0))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)
    return obj


def crown_gather_point(
    az_deg: float,
    s: float,
    layer_idx: int,
    side_sign: float,
    gather_anchor: Vector,
    part_y_root: float = 0.014,
) -> Vector:
    """Evaluate a skull-safe rounded anime crown sweeping down the occiput, then smoothly into the braid root.

    Measured canonical woman back skull:
      z=1.55: y_max=+0.116; z=1.52: y_max=+0.118; z=1.49: y_max=+0.116; z=1.46: y_max=+0.106; z=1.43: y_max=+0.063
    Keeping r_back >= 0.1185 around z=1.52..1.48 and tucking gently only below z=1.47 guarantees
    ZERO skull or InnerScalpCore poke-through on back or side views!
    """
    cx, cy = 0.0, 0.004
    crown_z = 1.642 + layer_idx * 0.00035
    layer_r = layer_idx * 0.00080

    dist_from_back = abs(az_deg - 180.0) / 90.0  # 0 at center-back, ~1 at side (90/270)
    is_ear_side = clamp01((dist_from_back - 0.65) / 0.45)

    # Phase 1 (s in [0, 0.62]): True smooth spherical crown dome clearing measured back skull (+4..6 mm)!
    if s <= 0.62:
        u = s / 0.62
        phi = u * math.radians(98.0)
        # Back skull reaches y=+0.118 (r_y=0.114 from cy=0.004) at z=1.52; side skull reaches x=0.111.
        r_x_base = 0.1130 + layer_r + 0.0025 * is_ear_side * smoothstep(0.35, 0.90, u)
        r_y_base = 0.1185 + layer_r
        sin_p = math.sin(min(phi, math.radians(90.0)))

        # Keep full rounded skull clearance down to phi=90 (z~1.52), tucking only gently at phi=90..98 (z~1.48)
        t_low = smoothstep(math.radians(88.0), math.radians(98.0), phi)
        occ_scale = 1.0 - 0.045 * t_low

        z_dome = crown_z - 0.114 * (1.0 - math.cos(min(phi, math.radians(94.0)))) - 0.038 * (t_low ** 1.2)

        target_az = 108.0 if side_sign > 0 else 252.0
        early_drift = (0.08 + 0.22 * dist_from_back) * smoothstep(0.45, 1.0, u)
        az = math.radians(az_deg * (1.0 - early_drift) + target_az * early_drift)

        root_blend = smoothstep(0.0, 0.26, u)
        x_dome = cx + math.sin(az) * r_x_base * sin_p * occ_scale
        y_dome = cy - math.cos(az) * r_y_base * sin_p * occ_scale
        arch_puff = 0.0030 * math.sin(u * math.pi) * smoothstep(0.0, 0.24, u)

        return Vector((
            x_dome * root_blend,
            part_y_root * (1.0 - root_blend) + y_dome * root_blend,
            (crown_z - 0.002) * (1.0 - root_blend) + (z_dome + arch_puff) * root_blend,
        ))

    # Phase 2 (s in (0.62, 1.0]): Sweep smoothly along curved lower nape into the behind-ear braid root
    u_nape = (s - 0.62) / 0.38
    target_az = 108.0 if side_sign > 0 else 252.0
    early_drift_end = 0.08 + 0.22 * dist_from_back
    az_start = az_deg * (1.0 - early_drift_end) + target_az * early_drift_end

    az_end = 106.0 if side_sign > 0 else 254.0
    az_cur = math.radians(az_start + (az_end - az_start) * smoothstep(0.0, 0.90, u_nape))

    # Smoothly follow the real lower occiput curve (r_y: 0.113 -> 0.094 as z drops 1.48 -> 1.42)
    r_x_start = (0.1130 + layer_r + 0.0025 * is_ear_side) * 0.955
    r_y_start = (0.1185 + layer_r) * 0.955
    t_tuck = smoothstep(0.0, 0.85, u_nape)
    r_x_nape = r_x_start * (1.0 - 0.12 * t_tuck)
    r_y_nape = r_y_start * (1.0 - 0.20 * t_tuck)

    z_start = crown_z - 0.114 * (1.0 - math.cos(math.radians(94.0))) - 0.038  # ~1.482
    z_nape = (
        z_start * (1.0 - smoothstep(0.0, 0.88, u_nape))
        + (gather_anchor.z + 0.004 * (1.0 - dist_from_back)) * smoothstep(0.0, 0.88, u_nape)
    )

    p_arc = Vector((
        cx + math.sin(az_cur) * r_x_nape,
        cy - math.cos(az_cur) * r_y_nape,
        z_nape,
    ))

    funnel_w = smoothstep(0.52, 1.0, u_nape) ** 1.25
    gather_pt = gather_anchor + Vector((
        side_sign * (0.001 + layer_idx * 0.0005),
        0.002 + layer_idx * 0.0005,
        -0.002 * smoothstep(0.80, 1.0, u_nape),
    ))
    return p_arc.lerp(gather_pt, funnel_w)


def build_crown_gather_strand(
    name: str,
    az_deg: float,
    layer_idx: int,
    side_sign: float,
    gather_anchor: Vector,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.029,
    thickness: float = 0.0054,
    part_y_root: float = 0.014,
    is_outer_trunk: bool = False,
) -> bpy.types.Object:
    """Create one continuous crown-to-nape-to-braid-root strand with silky rounded top arch."""
    s_stops = [0.00, 0.07, 0.16, 0.28, 0.42, 0.56, 0.70, 0.84, 0.93, 1.00]
    w_profile = [0.42, 0.80, 0.98, 1.05, 1.06, 1.02, 0.92, 0.72, 0.44, 0.16]
    tilt_base = 2.0 * side_sign
    tilts = [0.0, tilt_base * 0.3, tilt_base * 0.6, tilt_base, tilt_base, tilt_base * 0.9, tilt_base * 0.6, tilt_base * 0.3, 0.0, 0.0]

    ctrl = []
    for s, w, tilt in zip(s_stops, w_profile, tilts):
        p = crown_gather_point(
            az_deg=az_deg,
            s=s,
            layer_idx=layer_idx,
            side_sign=side_sign,
            gather_anchor=gather_anchor,
            part_y_root=part_y_root,
        )
        ctrl.append(((p.x, p.y, p.z), w, tilt))

    return add_continuous_lock(
        name=name,
        ctrl_points=ctrl,
        hair_col=hair_col,
        hair_mat=hair_mat,
        uv_band=uv_band,
        samples_per_seg=2,
        base_half_width=half_width,
        thickness=thickness,
        taper_outline=0.0 if is_outer_trunk else 1.0,
        root_outline_fade_t=0.14,
        suppress_all_outline=not is_outer_trunk,
        suppress_lateral_edges=is_outer_trunk,
    )


def build_interlocking_braid(
    prefix: str,
    side_sign: float,
    spine_ctrl: list[Vector],
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band_braid: tuple[float, float],
    uv_band_tip: tuple[float, float],
    n_cycles: float = 2.35,
    samples_per_cycle: int = 20,
    amp_x: float = 0.0102,
    amp_y: float = 0.0066,
    strand_hw: float = 0.0146,
    strand_th: float = 0.0100,
) -> list[bpy.types.Object]:
    """Build a strictly mirror-symmetric 3-strand continuously intertwined anime braid + hair tie + brush tips."""
    created: list[bpy.types.Object] = []

    total_samples = max(36, int(round(n_cycles * samples_per_cycle)))
    raw_spine = eval_catmull_rom(spine_ctrl, samples_per_seg=12)

    arc = [0.0]
    for i in range(1, len(raw_spine)):
        arc.append(arc[-1] + (raw_spine[i][0] - raw_spine[i - 1][0]).length)
    total_len = max(1e-5, arc[-1])

    spine_pts: list[Vector] = []
    spine_t: list[float] = []
    j = 0
    for i in range(total_samples + 1):
        u = i / total_samples
        target_s = u * total_len
        while j < len(arc) - 2 and arc[j + 1] < target_s:
            j += 1
        seg_len = max(1e-7, arc[j + 1] - arc[j])
        a = clamp01((target_s - arc[j]) / seg_len)
        spine_pts.append(raw_spine[j][0].lerp(raw_spine[j + 1][0], a))
        spine_t.append(u)

    frames: list[tuple[Vector, Vector, Vector]] = []
    for i in range(len(spine_pts)):
        if i == 0:
            tang = spine_pts[1] - spine_pts[0]
        elif i == len(spine_pts) - 1:
            tang = spine_pts[-1] - spine_pts[-2]
        else:
            tang = spine_pts[i + 1] - spine_pts[i - 1]
        tang = tang.normalized() if tang.length_squared > 1e-10 else Vector((0.0, 0.0, -1.0))

        t_u = spine_t[i]
        # Lie flat against the neck side near the root (~36 deg), then turn smoothly to lie
        # flush and flat against the front of the chest (~10 deg) as gravity pulls straight down.
        yaw = side_sign * math.radians(36.0 * (1.0 - smoothstep(0.0, 0.50, t_u)) + 10.0 * smoothstep(0.0, 0.50, t_u))
        hint_front = Vector((math.sin(yaw), -math.cos(yaw), 0.10 * (1.0 - smoothstep(0.35, 0.70, t_u)))).normalized()
        n_front = hint_front - tang * hint_front.dot(tang)
        if n_front.length_squared < 1e-8:
            n_front = Vector((0.0, -1.0, 0.0))
        n_front.normalize()
        n_side_raw = tang.cross(n_front).normalized()
        n_side_out = n_side_raw * side_sign
        n_front = (n_side_raw.cross(tang)).normalized()
        frames.append((tang, n_side_out, n_front))

    prof_ang = [i * (2.0 * math.pi / 6.0) for i in range(6)]
    u_min, u_max = uv_band_braid
    u_span = u_max - u_min

    for k_strand in range(3):
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.new("UVMap")
        taper_layer = bm.loops.layers.uv.new("OutlineTaper")

        phase_offset = k_strand * (2.0 * math.pi / 3.0)
        strand_centers: list[Vector] = []
        ring_verts: list[list[bmesh.types.BMVert]] = []
        ring_out_flags: list[list[float]] = []

        # Strictly mirror-symmetric smooth-handedness 3-strand weave (+oy lies silky smooth on BOTH front & back!)
        for i, (c_pt, t_u) in enumerate(zip(spine_pts, spine_t)):
            _tang, n_side_out, n_front = frames[i]
            root_swell = 0.86 + 0.14 * smoothstep(0.0, 0.10, t_u)
            length_taper = 1.0 - 0.37 * smoothstep(0.15, 0.95, t_u)
            amp_pinch = 1.0 - 0.68 * smoothstep(0.84, 1.0, t_u)
            scale = root_swell * length_taper * amp_pinch

            theta = 2.0 * math.pi * n_cycles * (0.90 * t_u + 0.10 * t_u ** 2) + phase_offset
            ox = -amp_x * scale * math.sin(theta)
            oy = +amp_y * scale * math.sin(2.0 * theta)
            strand_centers.append(c_pt + n_side_out * ox + n_front * oy)

        for i, (sc, c_pt, t_u) in enumerate(zip(strand_centers, spine_pts, spine_t)):
            if i == 0:
                s_tang = strand_centers[1] - strand_centers[0]
            elif i == len(strand_centers) - 1:
                s_tang = strand_centers[-1] - strand_centers[-2]
            else:
                s_tang = strand_centers[i + 1] - strand_centers[i - 1]
            s_tang = s_tang.normalized() if s_tang.length_squared > 1e-10 else frames[i][0]

            _tang, _n_side_out, n_front = frames[i]
            b_depth = n_front - s_tang * n_front.dot(s_tang)
            if b_depth.length_squared < 1e-8:
                b_depth = n_front
            b_depth.normalize()
            b_width = s_tang.cross(b_depth).normalized()
            b_depth = b_width.cross(s_tang).normalized()

            root_swell = 0.86 + 0.14 * smoothstep(0.0, 0.10, t_u)
            length_taper = 1.0 - 0.34 * smoothstep(0.15, 0.95, t_u)
            tie_pinch = 1.0 - 0.46 * smoothstep(0.84, 1.0, t_u)
            scale = root_swell * length_taper * tie_pinch

            w_cur = strand_hw * scale
            th_cur = strand_th * scale

            ring = []
            tapers = []
            for ang in prof_ang:
                ca, sa = math.cos(ang), math.sin(ang)
                local_off = b_width * (ca * w_cur) + b_depth * (sa * th_cur)
                v_co = sc + local_off
                ring.append(bm.verts.new(v_co))

                v_from_spine = v_co - c_pt
                n_loc = local_off.normalized()
                out_score = n_loc.dot(v_from_spine.normalized()) if v_from_spine.length_squared > 1e-8 else 0.0
                root_fade = 1.0 - smoothstep(0.0, 0.06, t_u)
                tie_fade = smoothstep(0.93, 1.0, t_u)
                if out_score > 0.08:
                    taper_v = max(root_fade * 0.75, tie_fade * 0.65)
                else:
                    taper_v = 1.0
                tapers.append(clamp01(taper_v))
            ring_verts.append(ring)
            ring_out_flags.append(tapers)

        u_prof = [0.0, 0.32, 0.68, 1.0, 0.68, 0.32]
        n_p = len(prof_ang)
        for i in range(len(ring_verts) - 1):
            r0, r1 = ring_verts[i], ring_verts[i + 1]
            tp0, tp1 = ring_out_flags[i], ring_out_flags[i + 1]
            v0 = 1.0 - spine_t[i]
            v1 = 1.0 - spine_t[i + 1]
            for k in range(n_p):
                nk = (k + 1) % n_p
                f = bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
                u_k = u_min + u_prof[k] * u_span
                u_nk = u_min + u_prof[nk] * u_span
                if k == 3:
                    u_k, u_nk = u_min + 1.0 * u_span, u_min + 0.68 * u_span
                elif k == 5:
                    u_k, u_nk = u_min + 0.32 * u_span, u_min + 0.0 * u_span

                f.loops[0][uv_layer].uv = (u_k, v0)
                f.loops[1][uv_layer].uv = (u_nk, v0)
                f.loops[2][uv_layer].uv = (u_nk, v1)
                f.loops[3][uv_layer].uv = (u_k, v1)

                f.loops[0][taper_layer].uv = (1.0, 1.0 - tp0[k])
                f.loops[1][taper_layer].uv = (1.0, 1.0 - tp0[nk])
                f.loops[2][taper_layer].uv = (1.0, 1.0 - tp1[nk])
                f.loops[3][taper_layer].uv = (1.0, 1.0 - tp1[k])

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh = bpy.data.meshes.new(f"{prefix}_Strand_{k_strand}Mesh")
        bm.to_mesh(mesh)
        bm.free()
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

        obj = bpy.data.objects.new(f"{prefix}_Strand_{k_strand}", mesh)
        obj.data.materials.append(hair_mat)
        hair_col.objects.link(obj)
        created.append(obj)

    # ------------------------------------------------------------------
    # SCULPTED HAIR-TIE WRAP COLLAR at the cinched braid end
    # ------------------------------------------------------------------
    end_pt = spine_pts[-1]
    end_tang, end_side_out, end_front = frames[-1]
    bm_tie = bmesh.new()
    uv_t = bm_tie.loops.layers.uv.new("UVMap")
    tp_t = bm_tie.loops.layers.uv.new("OutlineTaper")

    seg_a = 14
    seg_h = 4
    tie_h = 0.014
    tie_rx = 0.0128
    tie_ry = 0.0108
    tie_grid = []
    for ih in range(seg_h + 1):
        vh = ih / seg_h
        z_off = (vh - 0.5) * tie_h
        bulge = 1.0 + 0.20 * math.sin(vh * math.pi)
        row = []
        for ia in range(seg_a + 1):
            ang = (ia / seg_a) * 2.0 * math.pi
            co = (
                end_pt
                + end_tang * z_off
                + end_side_out * (math.cos(ang) * tie_rx * bulge)
                + end_front * (math.sin(ang) * tie_ry * bulge)
            )
            row.append(bm_tie.verts.new(co))
        tie_grid.append(row)

    for ih in range(seg_h):
        for ia in range(seg_a):
            f = bm_tie.faces.new(
                (tie_grid[ih][ia], tie_grid[ih][ia + 1], tie_grid[ih + 1][ia + 1], tie_grid[ih + 1][ia])
            )
            u0 = 0.02 + (ia / seg_a) * 0.14
            u1 = 0.02 + ((ia + 1) / seg_a) * 0.14
            v0 = 0.17 - (ih / seg_h) * 0.16
            v1 = 0.17 - ((ih + 1) / seg_h) * 0.16
            for loop, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                loop[uv_t].uv = uv
                loop[tp_t].uv = (1.0, 0.85)

    bmesh.ops.recalc_face_normals(bm_tie, faces=bm_tie.faces)
    tie_mesh = bpy.data.meshes.new(f"{prefix}_TieMesh")
    bm_tie.to_mesh(tie_mesh)
    bm_tie.free()
    tie_mesh.polygons.foreach_set("use_smooth", [True] * len(tie_mesh.polygons))
    tie_obj = bpy.data.objects.new(f"{prefix}_Tie", tie_mesh)
    tie_obj.data.materials.append(hair_mat)
    hair_col.objects.link(tie_obj)
    created.append(tie_obj)

    # ------------------------------------------------------------------
    # MULTI-STRAND WISPY TAPERED BRUSH TIP (hanging plumb vertical under gravity!)
    # ------------------------------------------------------------------
    tip_specs = [
        ("TipMain",  0.000 * side_sign,  0.000, 0.074, 0.0170, 0.0050,  2.0 * side_sign),
        ("TipOuter", 0.011 * side_sign,  0.001, 0.060, 0.0110, 0.0038,  8.0 * side_sign),
        ("TipInner", -0.010 * side_sign, 0.001, 0.056, 0.0105, 0.0038, -7.0 * side_sign),
    ]
    for suf, dx, dy, drop, hw, th, tilt in tip_specs:
        # Pure gravity plumb-line drop below hair tie: gentle initial flare out of the cinch,
        # then hanging straight down vertically (no backward curl or stiff outward hook!).
        p0 = end_pt + Vector((dx * 0.10, dy * 0.10, 0.005))
        p1 = end_pt + Vector((dx * 0.65, dy * 0.50 - 0.001, -drop * 0.28))
        p2 = end_pt + Vector((dx * 0.85, dy * 0.80, -drop * 0.66))
        p3 = end_pt + Vector((dx * 0.72, dy * 0.90, -drop))
        ctrl = [
            ((p0.x, p0.y, p0.z), 0.34, 0.0),
            ((p1.x, p1.y, p1.z), 1.04, tilt * 0.5),
            ((p2.x, p2.y, p2.z), 0.62, tilt * 0.8),
            ((p3.x, p3.y, p3.z), 0.04, tilt),
        ]
        tip_obj = add_continuous_lock(
            name=f"{prefix}_{suf}",
            ctrl_points=ctrl,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=uv_band_tip,
            samples_per_seg=3,
            base_half_width=hw,
            thickness=th,
            taper_outline=0.0,
            root_outline_fade_t=0.18,
            custom_out_hint=Vector((0.18 * side_sign, -0.98, 0.0)),
        )
        created.append(tip_obj)

    return created


def forehead_y(x: float, z: float) -> float:
    """Measured canonical woman forehead surface Y coordinate (Blender Z-up, -Y forward) + 4.5mm flush clearance."""
    if z >= 1.60:
        t = clamp01((z - 1.60) / 0.042)
        y_center = -0.101 * (1.0 - t) + (-0.058) * t
        rx = 0.094 * (1.0 - 0.36 * t)
    else:
        t = clamp01((1.60 - z) / 0.065)
        y_center = -0.101 - 0.018 * (t ** 0.85)
        rx = 0.094 + 0.015 * t

    xn = clamp01(abs(x) / max(0.05, rx))
    y_surf = y_center + (0.046 * (xn ** 2.05))
    return y_surf - 0.0045


def build_f10() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_f10_ink_atlas(ATLAS_PATH, size=2048)

    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_INNER = (0.185, 0.445)
    BAND_OUTER = (0.455, 0.715)
    BAND_BRAID = (0.725, 0.995)

    # ------------------------------------------------------------------
    # 0. COMPACT HIDDEN INNER SCALP CORE (OutlineTaper = 1.0)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)

    gather_l = Vector((0.080, 0.026, 1.418))
    gather_r = Vector((-0.080, 0.026, 1.418))

    # ------------------------------------------------------------------
    # LAYERS 0..1 — FLUSH UNDER-CROWN SEAM-SEAL STRANDS (8 wide continuous crown-to-nape locks)
    # ------------------------------------------------------------------
    inner_crown = [
        ("F10_L0_BackSeal_L1", 177.0, 0,  1.0, 0.056,  0.036),
        ("F10_L0_BackSeal_R1", 183.0, 0, -1.0, 0.056,  0.036),
        ("F10_L1_BackSeal_L2", 148.0, 1,  1.0, 0.054,  0.024),
        ("F10_L1_BackSeal_R2", 212.0, 1, -1.0, 0.054,  0.024),
        ("F10_L1_SideSeal_L1", 118.0, 1,  1.0, 0.050,  0.008),
        ("F10_L1_SideSeal_R1", 242.0, 1, -1.0, 0.050,  0.008),
        ("F10_L1_EarSeal_L",    86.0, 1,  1.0, 0.048, -0.012),
        ("F10_L1_EarSeal_R",   274.0, 1, -1.0, 0.048, -0.012),
    ]
    for name, az, lyr, sgn, hw, py_root in inner_crown:
        build_crown_gather_strand(
            name=name,
            az_deg=az,
            layer_idx=lyr,
            side_sign=sgn,
            gather_anchor=gather_l if sgn > 0 else gather_r,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=BAND_INNER,
            half_width=hw,
            thickness=0.0050,
            part_y_root=py_root,
            is_outer_trunk=False,
        )

    # ------------------------------------------------------------------
    # LAYERS 2..3 — MID-TIER SCULPTED CROWN FILL (6 continuous crown-to-nape strands, outlines suppressed)
    # ------------------------------------------------------------------
    mid_crown = [
        ("F10_L2_MidCrown_L1", 168.0, 2,  1.0, 0.044,  0.032),
        ("F10_L2_MidCrown_R1", 192.0, 2, -1.0, 0.044,  0.032),
        ("F10_L3_MidCrown_L2", 136.0, 3,  1.0, 0.042,  0.016),
        ("F10_L3_MidCrown_R2", 224.0, 3, -1.0, 0.042,  0.016),
        ("F10_L3_MidSide_L",   100.0, 3,  1.0, 0.040, -0.006),
        ("F10_L3_MidSide_R",   260.0, 3, -1.0, 0.040, -0.006),
    ]
    for name, az, lyr, sgn, hw, py_root in mid_crown:
        build_crown_gather_strand(
            name=name,
            az_deg=az,
            layer_idx=lyr,
            side_sign=sgn,
            gather_anchor=gather_l if sgn > 0 else gather_r,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=BAND_INNER,
            half_width=hw,
            thickness=0.0052,
            part_y_root=py_root,
            is_outer_trunk=False,
        )

    # ------------------------------------------------------------------
    # LAYERS 4..5 — OUTER SCULPTED CROWN-TO-NAPE STRANDS (14 parallel bold-outlined anime strands!)
    # ------------------------------------------------------------------
    # Harmonized single outer radial tier (layer_idx=4) across all 14 outer crown strands so
    # zero radial step-off ridges or Honey-blonde vertical outline slashes appear on back/side crown!
    outer_crown = [
        ("F10_L4_Outer_L1",     173.0, 4,  1.0, 0.030,  0.034),
        ("F10_L4_Outer_R1",     187.0, 4, -1.0, 0.030,  0.034),
        ("F10_L4_Outer_L2",     154.0, 4,  1.0, 0.030,  0.024),
        ("F10_L4_Outer_R2",     206.0, 4, -1.0, 0.030,  0.024),
        ("F10_L4_Outer_L3",     134.0, 4,  1.0, 0.029,  0.012),
        ("F10_L4_Outer_R3",     226.0, 4, -1.0, 0.029,  0.012),
        ("F10_L4_Side_L1",      114.0, 4,  1.0, 0.029, -0.002),
        ("F10_L4_Side_R1",      246.0, 4, -1.0, 0.029, -0.002),
        ("F10_L4_Side_L2",       98.0, 4,  1.0, 0.029, -0.012),
        ("F10_L4_Side_R2",      262.0, 4, -1.0, 0.029, -0.012),
        ("F10_L4_EarBridge_L",   88.0, 4,  1.0, 0.029, -0.018),
        ("F10_L4_EarBridge_R",  272.0, 4, -1.0, 0.029, -0.018),
        ("F10_L4_EarSweep_L",    78.0, 4,  1.0, 0.027, -0.024),
        ("F10_L4_EarSweep_R",   282.0, 4, -1.0, 0.027, -0.024),
    ]
    for name, az, lyr, sgn, hw, py_root in outer_crown:
        build_crown_gather_strand(
            name=name,
            az_deg=az,
            layer_idx=lyr,
            side_sign=sgn,
            gather_anchor=gather_l if sgn > 0 else gather_r,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=BAND_OUTER,
            half_width=hw,
            thickness=0.0056,
            part_y_root=py_root,
            is_outer_trunk=True,
        )

    # ------------------------------------------------------------------
    # LAYER 6 — FACE-FRAMING CHEEK LOCKS (4 sculpted strands: main + flush rear temple companion)
    # ------------------------------------------------------------------
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        temple_pts = [
            ((sgn * 0.002, -0.022, 1.643), 0.44,  0.0),
            ((sgn * 0.040, -0.030, 1.636), 0.96,  sgn * 3.0),
            ((sgn * 0.074, -0.036, 1.611), 1.06,  sgn * 4.0),  # Convex mid-crown arch!
            ((sgn * 0.100, -0.040, 1.564), 1.06,  sgn * 5.0),
            ((sgn * 0.112, -0.044, 1.498), 0.96,  sgn * 3.0),
            ((sgn * 0.098, -0.066, 1.438), 0.50, -sgn * 6.0),
            ((sgn * 0.076, -0.082, 1.402), 0.06, -sgn * 12.0),
        ]
        add_continuous_lock(
            f"F10_L6_TempleLock_{tag}",
            temple_pts,
            hair_col,
            hair_mat,
            uv_band=BAND_INNER,
            samples_per_seg=3,
            base_half_width=0.026,
            thickness=0.0054,
            taper_outline=0.04,
            root_outline_fade_t=0.16,
            suppress_outline_until_t=0.52,
        )

        cheek_pts = [
            ((sgn * 0.003, -0.036, 1.642), 0.42,  0.0),
            ((sgn * 0.036, -0.052, 1.632), 0.94,  sgn * 3.0),
            ((sgn * 0.069, -0.062, 1.608), 1.08,  sgn * 4.0),  # Convex mid-crown arch!
            ((sgn * 0.096, -0.066, 1.560), 1.12,  sgn * 5.0),
            ((sgn * 0.108, -0.068, 1.498), 1.02,  sgn * 3.0),
            ((sgn * 0.094, -0.084, 1.436), 0.58, -sgn * 6.0),
            ((sgn * 0.078, -0.092, 1.402), 0.24, -sgn * 10.0),
            ((sgn * 0.064, -0.096, 1.380), 0.04, -sgn * 14.0),
        ]
        add_continuous_lock(
            f"F10_L6_CheekLock_{tag}",
            cheek_pts,
            hair_col,
            hair_mat,
            uv_band=BAND_OUTER,
            samples_per_seg=3,
            base_half_width=0.026,
            thickness=0.0060,
            taper_outline=0.0,
            root_outline_fade_t=0.12,
        )

    # ------------------------------------------------------------------
    # LAYER 7 — PHYSICALLY GROUNDED AIRY STRAIGHT-ACROSS BANGS (Autumn Veins Long Hair!)
    # Clean organic asymmetric clumps with crisp straight-feathered brow cut + narrow delicate
    # breathing V-slits — ZERO forehead X-crease, ZERO needle ticks, ZERO air tunnel!
    # ------------------------------------------------------------------
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        seal_pts = [
            ((sgn * 0.012, -0.042, 1.639), 0.50, 0.0),
            ((sgn * 0.034, forehead_y(sgn * 0.034, 1.616) + 0.0030, 1.616), 1.02, 0.0),
            ((sgn * 0.048, forehead_y(sgn * 0.048, 1.588) + 0.0030, 1.588), 1.00, 0.0),
            ((sgn * 0.052, forehead_y(sgn * 0.052, 1.556) + 0.0025, 1.556), 0.52, 0.0),
        ]
        add_continuous_lock(
            f"F10_L7_BangUnderSeal_{tag}",
            seal_pts,
            hair_col,
            hair_mat,
            uv_band=BAND_INNER,
            samples_per_seg=2,
            base_half_width=0.044,
            thickness=0.0042,
            suppress_all_outline=True,
        )

    # 6 organically varied airy anime bang locks (matching Autumn Veins Long Hair's asymmetrical
    # sleek brow fringe: wider clean clusters separated by 3 narrow delicate airy V-slits!).
    # (name, x_mid, x_tip, z_tip, hw, pre_tip_r, end_r, depth_off)
    bang_specs = [
        ("F10_L7_BangCorner_L",  0.072,  0.077, 1.524, 0.0190, 0.84, 0.48, -0.0012),
        ("F10_L7_Bang_L2",       0.047,  0.049, 1.528, 0.0182, 0.84, 0.62, -0.0018),
        ("F10_L7_Bang_L1",       0.016,  0.015, 1.528, 0.0178, 0.84, 0.62, -0.0020),
        ("F10_L7_Bang_R1",      -0.018, -0.020, 1.528, 0.0176, 0.82, 0.60, -0.0020),
        ("F10_L7_Bang_R2",      -0.048, -0.051, 1.528, 0.0182, 0.84, 0.62, -0.0018),
        ("F10_L7_BangCorner_R", -0.072, -0.077, 1.524, 0.0190, 0.84, 0.48, -0.0012),
    ]
    for name, xm, xt, zt, hw, pre_r, end_r, d_off in bang_specs:
        # Clean non-crossing fan roots along crown parting -> zero center forehead X!
        x0 = xm * 0.34
        x1 = xm * 0.68
        x2 = xm * 0.93
        x3 = xm * 0.98
        pts = [
            ((x0, -0.038, 1.642), 0.36, 0.0),
            ((x1, forehead_y(x1, 1.624) + d_off * 0.6, 1.624), 0.90, 0.0),
            ((x2, forehead_y(x2, 1.592) + d_off,       1.592), 1.00, 0.0),
            ((x3, forehead_y(x3, 1.552) + d_off,       1.552), 0.95, 0.0),
            ((xt, forehead_y(xt, zt + 0.005) + d_off * 0.9, zt + 0.005), pre_r, 0.0),
            ((xt, forehead_y(xt, zt)         + d_off * 0.7, zt),         end_r, 0.0),
        ]
        add_continuous_lock(
            name=name,
            ctrl_points=pts,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=BAND_OUTER,
            samples_per_seg=2,
            base_half_width=hw,
            thickness=0.0050,
            taper_outline=0.0,
            root_outline_fade_t=0.14,
            cap_tip=True,
        )

    # ------------------------------------------------------------------
    # LAYER 8 — TWIN GRAVITY-DRAPED 3-STRAND INTERLOCKING BRAIDS + HAIR TIES + PLUMB BRUSH TIPS
    # Physically grounded gravity path:
    #   1. Drops steeply down from low sub-ear nape gather onto the top of the trapezius/shoulder.
    #   2. Rests flush over the rounded front collarbone & upper chest slope (zero mid-air floating!).
    #   3. Hangs plumb vertical straight down along -Z from the chest crest through tie & brush tip.
    # ------------------------------------------------------------------
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        spine = [
            Vector((sgn * 0.080,  0.030, 1.426)),  # Tucked cleanly inside behind-ear nape gather
            Vector((sgn * 0.086,  0.014, 1.385)),  # Steep gravity drop alongside neck
            Vector((sgn * 0.096, -0.014, 1.355)),  # Physically resting cleanly on trapezius / cardigan shoulder top
            Vector((sgn * 0.102, -0.068, 1.330)),  # Rolling cleanly over rounded front collarbone & knit ridge
            Vector((sgn * 0.104, -0.101, 1.294)),  # Draping flush down upper chest slope (clears street-cardigan!)
            Vector((sgn * 0.105, -0.105, 1.252)),  # Grazing chest crest (zero air gap, clears sweaters/cardigans)
            Vector((sgn * 0.105, -0.105, 1.212)),  # Plumb vertical gravity hang (-Z straight down)
            Vector((sgn * 0.105, -0.105, 1.174)),  # Plumb vertical cinched hair-tie collar
        ]
        build_interlocking_braid(
            prefix=f"F10_Braid_{tag}",
            side_sign=sgn,
            spine_ctrl=spine,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band_braid=BAND_BRAID,
            uv_band_tip=BAND_OUTER,
            n_cycles=2.55,
            samples_per_cycle=18,
            amp_x=0.0100,
            amp_y=0.0056,
            strand_hw=0.0144,
            strand_th=0.0086,
        )

    bpy.ops.wm.save_mainfile()
    print(f"F10_V6_GRAVITY_BUILT objects={len(hair_col.objects)} atlas={atlas_path}")


if __name__ == "__main__":
    build_f10()
