"""Author Phase 1 hairstyle F03 (High cascade — Boundless Resolve Long Hair, F01 v9.2 standard).

v2 Refinements:
- Full behind-ear & lower-occiput nape strand coverage down to z=1.420 (zero exposed dark scalp).
- Ponytail tie seated snugly at upper-back crown (TIE_POS z=1.622) with high crest peaking cleanly
  at z≈1.694 so the entire silhouette frames cleanly inside all 4 angles.
- Graceful V-tapered cascading ponytail silhouette (full upper/mid volume converging smoothly into
  soft layered anime points — zero rectangular broom / sawtooth hem, generous sweater clearance
  y >= 0.162 below z=1.38).
- Flush forehead-hugging sweeping bangs (zero side-profile sky slit) & softened feathered cheek locks.
- Tuned poly budget (~10,500-12,000 tris, 0 warnings) with explicit Head/Fringe/HairBack weights
  and strict underside/inner-layer outline suppression (uv1.y=1.0 / v_bl=0.0).

Run via:
  npm run blender:exec -- blender/anime-people/hair/F03.blend --script blender/anime-people/hair/build_f03.py
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "F03_hair_atlas.png"

# Canonical woman skull center and high ponytail tie anchor in Blender Z-up space
HEAD_CX = 0.0
HEAD_CY = 0.002
HEAD_CZ = 1.524
CROWN_Z = 1.644
TIE_POS = Vector((0.0, 0.088, 1.628))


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


def generate_f03_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas with staggered organic sheen & rich sub-strand texture.

    5 vertical UV bands (alpha = 0.5):
      - Band 0 [0.00..0.14]: Hidden InnerScalpCore (soft root-shaded base tone)
      - Band 1 [0.14..0.35]: Pulled-back crown & inner tail core (soft staggered sheen, longitudinal silk ribs)
      - Band 2 [0.35..0.57]: Mid cascade & hair-tie wrap (phase-shifted diagonal sheen, medium ink border)
      - Band 3 [0.57..0.79]: Outer hero strands Variant A (staggered diagonal sheen gleams, bold ink borders)
      - Band 4 [0.79..1.00]: Outer hero strands Variant B (opposite-slant staggered sheen, bold ink borders)
    """
    pixels = [0.0] * (size * size * 4)

    b0_end = int(size * 0.14)
    b1_end = int(size * 0.35)
    b2_end = int(size * 0.57)
    b3_end = int(size * 0.79)

    def eval_strand_pixel(
        u_local: float,
        v_top: float,
        base_tone: float,
        halo_amp: float,
        halo_vs: tuple[float, float, float],
        halo_slant: float,
        edge_ink_strength: float,
        border_width: float,
        inner_line_strength: float,
        curve_dir: float,
        rib_phase: float,
    ) -> float:
        # Smooth luminous cel base from root through tapered tips
        root_ao = (1.0 - smoothstep(0.0, 0.08, v_top)) * 0.11
        tip_grad = smoothstep(0.84, 1.0, v_top) * 0.055
        tone = base_tone - root_ao - tip_grad

        # Crisp multi-frequency longitudinal sub-strand silk ribbing (breaks up flat shading in light dyes!)
        u_wiggle = curve_dir * 0.028 * math.sin(v_top * math.pi * 1.8 + rib_phase)
        u_s = u_local + u_wiggle
        sub_rib_coarse = 0.038 * math.cos((u_s - 0.5) * math.pi * 6.0 + rib_phase)
        sub_rib_fine = 0.022 * math.sin((u_s - 0.5) * math.pi * 14.0 + v_top * 2.4 + rib_phase * 1.7)
        tone += sub_rib_coarse + sub_rib_fine

        # Staggered, diagonal, fiber-broken anime specular gleams (NEVER a solid horizontal plastic bar!)
        fiber_break = 0.36 + 0.64 * (0.5 + 0.5 * math.cos((u_s - 0.5) * math.pi * 8.0 + rib_phase * 0.9))
        u_mask = (1.0 - smoothstep(0.28, 0.46, abs(u_local - 0.50))) * fiber_break

        v_slant = halo_slant * (u_local - 0.50) + 0.020 * math.sin((u_local - 0.5) * math.pi * 3.0 + rib_phase)
        h1 = math.exp(-(((v_top - (halo_vs[0] + v_slant)) / 0.034) ** 2))
        h2 = math.exp(-(((v_top - (halo_vs[1] - v_slant * 0.80)) / 0.056) ** 2)) * 0.70
        h3 = math.exp(-(((v_top - (halo_vs[2] + v_slant * 0.65)) / 0.052) ** 2)) * 0.50
        tone += halo_amp * (h1 + h2 + h3) * u_mask

        # Crisp edge bevel framing the bold anime ink border
        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.024, 0.16, edge_dist)) * 0.074

        # Continuous anime ink border along strand edges
        root_ink_fade = smoothstep(0.015, 0.085, v_top)
        bw = border_width * (1.0 - 0.16 * smoothstep(0.86, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.48, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

        # Two delicate continuous flowing interior sub-strand lines
        ink = edge_ink
        for u0, amp, freq, phase, lw0, str_mult in (
            (0.35, 0.042, 1.45, 0.25 + rib_phase * 0.3, 0.0080, 1.00),
            (0.66, 0.038, 1.65, 1.40 + rib_phase * 0.5, 0.0070, 0.78),
        ):
            if 0.06 <= v_top <= 0.94:
                t_seg = (v_top - 0.06) / 0.88
                u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                d_line = abs(u_local - u_curve)
                lw = lw0 * (1.0 - 0.25 * smoothstep(0.75, 1.0, t_seg))
                taper = smoothstep(0.0, 0.10, t_seg) * (1.0 - smoothstep(0.86, 1.0, t_seg))
                halo_break = 1.0 - 0.55 * h1
                ink = max(
                    ink,
                    (1.0 - smoothstep(lw * 0.38, lw * 1.15, d_line))
                    * inner_line_strength
                    * str_mult
                    * taper
                    * halo_break,
                )

        # Clean anime tip ink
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
                subtle_rib = 0.016 * math.cos(u0 * math.pi * 8.0)
                final_tone = 0.58 - 0.06 * v_top + subtle_rib
            elif px < b1_end:
                u_l = (px - b0_end + 0.5) / max(1, b1_end - b0_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.66,
                    halo_amp=0.15,
                    halo_vs=(0.29, 0.63, 0.85),
                    halo_slant=0.065,
                    edge_ink_strength=0.62,
                    border_width=0.019,
                    inner_line_strength=0.40,
                    curve_dir=1.0,
                    rib_phase=0.4,
                )
            elif px < b2_end:
                u_l = (px - b1_end + 0.5) / max(1, b2_end - b1_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.69,
                    halo_amp=0.19,
                    halo_vs=(0.20, 0.50, 0.76),
                    halo_slant=-0.068,
                    edge_ink_strength=0.76,
                    border_width=0.021,
                    inner_line_strength=0.48,
                    curve_dir=-1.0,
                    rib_phase=1.5,
                )
            elif px < b3_end:
                u_l = (px - b2_end + 0.5) / max(1, b3_end - b2_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.72,
                    halo_amp=0.23,
                    halo_vs=(0.25, 0.58, 0.81),
                    halo_slant=0.082,
                    edge_ink_strength=0.88,
                    border_width=0.022,
                    inner_line_strength=0.56,
                    curve_dir=1.0,
                    rib_phase=2.4,
                )
            else:
                u_l = (px - b3_end + 0.5) / max(1, size - b3_end)
                final_tone = eval_strand_pixel(
                    u_l, v_top,
                    base_tone=0.71,
                    halo_amp=0.22,
                    halo_vs=(0.16, 0.45, 0.71),
                    halo_slant=-0.078,
                    edge_ink_strength=0.88,
                    border_width=0.022,
                    inner_line_strength=0.54,
                    curve_dir=-1.0,
                    rib_phase=3.8,
                )

            r, g, b, a = tone_to_srgb_hair(final_tone)
            idx = row_off + px * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

    old_img = bpy.data.images.get("F03_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("F03_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


# Measured canonical woman skull radial profile vs Z in Blender space:
# (z, r_front_az0, r_side_az90, r_back_az180) from MannequinBody vertex audit
SKULL_RADII_TABLE = [
    (1.415, 0.106, 0.082, 0.056),
    (1.425, 0.114, 0.088, 0.066),
    (1.440, 0.122, 0.096, 0.083),
    (1.460, 0.124, 0.110, 0.105),
    (1.490, 0.119, 0.113, 0.115),
    (1.520, 0.120, 0.114, 0.117),
    (1.560, 0.118, 0.113, 0.115),
    (1.590, 0.104, 0.099, 0.100),
    (1.620, 0.080, 0.076, 0.076),
    (1.638, 0.044, 0.042, 0.042),
    (1.645, 0.004, 0.004, 0.004),
]


def skull_radius_at(az_deg: float, z: float) -> float:
    """Interpolate exact measured canonical woman skull horizontal radius at (az_deg, z)."""
    zc = max(SKULL_RADII_TABLE[0][0], min(SKULL_RADII_TABLE[-1][0], z))
    for i in range(len(SKULL_RADII_TABLE) - 1):
        z0, rf0, rs0, rb0 = SKULL_RADII_TABLE[i]
        z1, rf1, rs1, rb1 = SKULL_RADII_TABLE[i + 1]
        if z0 <= zc <= z1:
            t = (zc - z0) / max(1e-6, z1 - z0)
            rf = rf0 * (1.0 - t) + rf1 * t
            rs = rs0 * (1.0 - t) + rs1 * t
            rb = rb0 * (1.0 - t) + rb1 * t
            break
    else:
        _, rf, rs, rb = SKULL_RADII_TABLE[-1]

    a = abs(((az_deg + 180.0) % 360.0) - 180.0)  # 0=front, 90=side, 180=back
    if a <= 90.0:
        w = smoothstep(0.0, 90.0, a)
        return rf * (1.0 - w) + rs * w
    w = smoothstep(90.0, 180.0, a)
    return rs * (1.0 - w) + rb * w


def skull_surface_point_z(az_deg: float, z: float, radial_offset: float = 0.0) -> Vector:
    """Evaluate a point strictly outside the measured canonical woman skull at (az_deg, z)."""
    az = math.radians(az_deg)
    r = max(0.002, skull_radius_at(az_deg, z) + radial_offset)
    z_lift = radial_offset * smoothstep(1.57, 1.645, z) * 0.85
    x = HEAD_CX + math.sin(az) * r
    y = HEAD_CY - math.cos(az) * r
    return Vector((x, y, z + z_lift))


def skull_surface_point(az_deg: float, elev_deg: float, radial_offset: float = 0.0) -> Vector:
    """Evaluate a point strictly outside the measured woman skull from spherical (az_deg, elev_deg)."""
    el = math.radians(elev_deg)
    z = HEAD_CZ + math.sin(el) * 0.1205
    return skull_surface_point_z(az_deg, z, radial_offset=radial_offset)


def assign_head_only_weights(obj: bpy.types.Object) -> None:
    vg_head = obj.vertex_groups.new(name="Head")
    all_idx = list(range(len(obj.data.vertices)))
    if all_idx:
        vg_head.add(all_idx, 1.0, "REPLACE")


def assign_strand_weights(
    obj: bpy.types.Object,
    ring_vert_counts: list[int],
    t_vals: list[float],
    mode: str = "head",
) -> None:
    """Assign exact 3-bone weights (Head, Fringe, HairBack) per cross-section ring."""
    vg_head = obj.vertex_groups.new(name="Head")
    vg_fringe = obj.vertex_groups.new(name="Fringe") if mode == "fringe" else None
    vg_back = obj.vertex_groups.new(name="HairBack") if mode == "hairback" else None

    v_cursor = 0
    for count, t in zip(ring_vert_counts, t_vals):
        idxs = list(range(v_cursor, v_cursor + count))
        v_cursor += count
        if mode == "head":
            vg_head.add(idxs, 1.0, "REPLACE")
        elif mode == "fringe":
            w_f = 0.40 * smoothstep(0.34, 0.96, t)
            vg_head.add(idxs, 1.0 - w_f, "REPLACE")
            if w_f > 1e-4 and vg_fringe is not None:
                vg_fringe.add(idxs, w_f, "REPLACE")
        elif mode == "hairback":
            # Lock rock-solid at tie knot (t <= 0.12), smoothly ramp to 0.80 HairBack along tail
            w_b = 0.80 * smoothstep(0.12, 0.66, t)
            vg_head.add(idxs, 1.0 - w_b, "REPLACE")
            if w_b > 1e-4 and vg_back is not None:
                vg_back.add(idxs, w_b, "REPLACE")


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact skull-hugging hidden inner scalp core (OutlineTaper=1.0, 100% Head weighted).

    Covers the entire mannequin painted scalp zone down behind the ears and along the curved nape
    (z ≈ 1.418) so zero dark painted scalp shows through in side/3-4 profiles.
    """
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
            az_deg = (u_c - 0.5) * 360.0  # -180..+180 (0 = front)
            abs_front = abs(az_deg)
            side_w = smoothstep(32.0, 74.0, abs_front)
            back_w = smoothstep(82.0, 128.0, abs_front)

            # High hairline on forehead (z=1.594), snugly down behind ears (z=1.448) & nape (z=1.420)
            z_min = 1.594 * (1.0 - side_w) + 1.448 * side_w * (1.0 - back_w) + 1.420 * back_w
            # Non-linear spacing gives denser coverage near top dome curvature
            z_cur = 1.644 * (1.0 - (t ** 1.15)) + z_min * (t ** 1.15)
            co = skull_surface_point_z(az_deg, z_cur, radial_offset=0.0022)
            row.append(bm.verts.new(co))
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
                # OutlineTaper = 1.0 -> v_blender = 0.0 (zero outline!)
                loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("F03_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("F03_InnerScalpCore", mesh)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)
    assign_head_only_weights(obj)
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
    uv_band: tuple[float, float] = (0.575, 0.785),
    samples_per_seg: int = 3,
    base_half_width: float = 0.026,
    thickness: float = 0.0054,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.14,
    suppress_outline_until_t: float = 0.0,
    suppress_tucked_edges: bool = False,
    weight_mode: str = "head",
    out_center: Vector | None = None,
    v_shift: float = 0.0,
) -> bpy.types.Object:
    """Build a solid, twist-free continuous anime hair strand with strict underside outline suppression."""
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
    ref_center = out_center if out_center is not None else Vector((HEAD_CX, HEAD_CY, HEAD_CZ))

    for i, (co, t_along) in enumerate(sampled):
        if i == 0:
            tang = sampled[1][0] - sampled[0][0]
        elif i == m - 1:
            tang = sampled[-1][0] - sampled[-2][0]
        else:
            tang = sampled[i + 1][0] - sampled[i - 1][0]
        tang = tang.normalized() if tang.length_squared > 1e-10 else Vector((0.0, 0.0, -1.0))

        if out_center is not None:
            out_dir = co - ref_center
            if out_dir.length_squared < 1e-6:
                out_dir = Vector((0.0, 1.0, 0.0))
            else:
                out_dir.normalize()
        else:
            radial_xy = Vector((co.x - HEAD_CX, co.y - HEAD_CY, 0.0))
            if radial_xy.length_squared < 1e-6:
                radial_xy = Vector((0.0, -1.0, 0.0))
            else:
                radial_xy.normalize()

            sph_dir = co - ref_center
            if sph_dir.length_squared > 1e-6:
                sph_dir.normalize()
            else:
                sph_dir = Vector((0.0, 0.0, 1.0))

            crown_w = smoothstep(1.46, 1.59, co.z)
            out_dir = radial_xy * (1.0 - crown_w) + sph_dir * crown_w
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
        th = thickness * (0.34 + 0.66 * min(1.12, r_val))

        ring = []
        for px, py, _ua in prof:
            v_co = co + x_ax * (px * w) + out_ax * (py * th)
            ring.append(bm.verts.new(v_co))
        rings.append(ring)
        t_vals.append(t_along)

    def calc_taper(t_v: float) -> float:
        if suppress_outline_until_t >= 1.0:
            return 1.0
        if suppress_outline_until_t > 0.0:
            if t_v <= suppress_outline_until_t:
                return 1.0
            ramp = smoothstep(suppress_outline_until_t, min(0.95, suppress_outline_until_t + 0.14), t_v)
            base_t = 1.0 * (1.0 - ramp) + taper_outline * ramp
        else:
            root_fade = (1.0 - smoothstep(0.0, root_outline_fade_t, t_v)) * 0.78 if root_outline_fade_t > 0.0 else 0.0
            base_t = taper_outline + (1.0 - taper_outline) * root_fade
        tip_fade = smoothstep(0.92, 1.0, t_v) * 0.40
        return min(1.0, base_t + (1.0 - base_t) * tip_fade)

    for i in range(m - 1):
        r0, r1 = rings[i], rings[i + 1]
        t0, t1 = t_vals[i], t_vals[i + 1]
        v0 = clamp01(1.0 - (0.02 + 0.96 * t0) + v_shift)
        v1 = clamp01(1.0 - (0.02 + 0.96 * t1) + v_shift)

        taper0 = calc_taper(t0)
        taper1 = calc_taper(t1)

        for k in range(n_prof):
            nk = (k + 1) % n_prof
            f = bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
            if k < 4:
                u_k = u_min + prof[k][2] * u_span
                u_nk = u_min + prof[nk][2] * u_span
                # On adjacent overlapping crown/upper-tail strands, suppress inverted-hull on recessed
                # tucked edge vertices (k=0 and k=4) so WebGL's 3mm hull never stabs through neighbors
                # in Honey blonde, while keeping full bold silhouette outlines on raised crests (k=1,2,3)!
                if suppress_tucked_edges and (k == 0 or nk == 4):
                    tk0 = 1.0 if k == 0 else taper0
                    tk1 = 1.0 if k == 0 else taper1
                    tnk0 = 1.0 if nk == 4 else taper0
                    tnk1 = 1.0 if nk == 4 else taper1
                else:
                    tk0, tk1, tnk0, tnk1 = taper0, taper1, taper0, taper1
            else:
                # Underside faces: disable inverted-hull outline completely (uv1.y = 1.0 -> v_bl = 0.0)
                u_k = u_min + 0.50 * u_span
                u_nk = u_min + 0.50 * u_span
                tk0 = tk1 = tnk0 = tnk1 = 1.0

            f.loops[0][uv_layer].uv = (u_k, v0)
            f.loops[1][uv_layer].uv = (u_nk, v0)
            f.loops[2][uv_layer].uv = (u_nk, v1)
            f.loops[3][uv_layer].uv = (u_k, v1)
            f.loops[0][taper_layer].uv = (1.0, 1.0 - tk0)
            f.loops[1][taper_layer].uv = (1.0, 1.0 - tnk0)
            f.loops[2][taper_layer].uv = (1.0, 1.0 - tnk1)
            f.loops[3][taper_layer].uv = (1.0, 1.0 - tk1)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)
    assign_strand_weights(obj, [n_prof] * m, t_vals, mode=weight_mode)
    return obj


def build_pulled_crown_strand(
    name: str,
    az_start_deg: float,
    elev_start_deg: float,
    radial_off: float,
    tie_offset: Vector,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float,
    thickness: float = 0.0052,
    is_outer: bool = True,
    v_shift: float = 0.0,
    n_ctrl: int = 5,
    samples_per_seg: int = 2,
) -> bpy.types.Object:
    """Build a continuous skull-hugging strand pulled smoothly from hairline into the high ponytail tie."""
    tie_target = TIE_POS + tie_offset
    rel_tie = tie_target - Vector((HEAD_CX, HEAD_CY, HEAD_CZ))
    tie_az_deg = 180.0 if az_start_deg >= 0.0 else -180.0

    w_prof = [0.54, 0.96, 1.04, 0.92, 0.42]
    pts = []
    if abs(az_start_deg) < 28.0:
        p_start = skull_surface_point(az_start_deg, elev_start_deg, radial_offset=radial_off * 0.72)
        d0 = (p_start - Vector((HEAD_CX, HEAD_CY, HEAD_CZ))).normalized()
        d1 = rel_tie.normalized()
        for idx in range(n_ctrl):
            s = idx / (n_ctrl - 1)
            d_mid = (d0 * (1.0 - s) + d1 * s + Vector((0.0, 0.0, 0.16 * math.sin(s * math.pi)))).normalized()
            az_cur = math.degrees(math.atan2(d_mid.x, -d_mid.y))
            el_cur = math.degrees(math.asin(max(-0.98, min(0.98, d_mid.z))))
            r_eff = radial_off * (0.72 + 0.28 * smoothstep(0.0, 0.35, s)) + 0.0018 * math.sin(s * math.pi)
            surf = skull_surface_point(az_cur, el_cur, radial_offset=r_eff)
            gather = smoothstep(0.72, 1.0, s)
            co = surf.lerp(tie_target, gather)
            pts.append(((co.x, co.y, co.z), interp_scalar(w_prof, s), 0.0))
    else:
        tie_elev_deg = math.degrees(math.asin(max(-0.98, min(0.98, rel_tie.normalized().z))))
        for idx in range(n_ctrl):
            s = idx / (n_ctrl - 1)
            az_cur = az_start_deg * (1.0 - smoothstep(0.0, 0.95, s)) + tie_az_deg * smoothstep(0.0, 0.95, s)
            el_base = elev_start_deg * (1.0 - s) + tie_elev_deg * s
            el_arch = 4.5 * math.sin(s * math.pi)
            r_puff = radial_off * (0.74 + 0.26 * smoothstep(0.0, 0.35, s)) + 0.0016 * math.sin(s * math.pi)
            surf = skull_surface_point(az_cur, min(86.0, el_base + el_arch), radial_offset=r_puff)
            gather = smoothstep(0.76, 1.0, s)
            co = surf.lerp(tie_target, gather)
            pts.append(((co.x, co.y, co.z), interp_scalar(w_prof, s), 0.0))

    return add_continuous_lock(
        name=name,
        ctrl_points=pts,
        hair_col=hair_col,
        hair_mat=hair_mat,
        uv_band=uv_band,
        samples_per_seg=samples_per_seg,
        base_half_width=half_width,
        thickness=thickness,
        taper_outline=0.0 if is_outer else 1.0,
        root_outline_fade_t=0.14,
        suppress_outline_until_t=0.0 if is_outer else 1.0,
        suppress_tucked_edges=is_outer,
        weight_mode="head",
        v_shift=v_shift,
    )


def build_hair_tie_wrap(
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    band_core: tuple[float, float],
    band_wrap: tuple[float, float],
) -> None:
    """Build sleek overlapping wrapped hair ribbons around the high ponytail tie base."""
    axis = Vector((0.0, 0.76, 0.65)).normalized()
    right = Vector((1.0, 0.0, 0.0))
    up_perp = axis.cross(right).normalized()

    # Compact hidden core inside wrap (zero pinhole gaps at tie junction, outline disabled)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")
    bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=7, radius=1.0)
    for v in bm.verts:
        local = right * (v.co.x * 0.036) + up_perp * (v.co.y * 0.036) + axis * (v.co.z * 0.042 + 0.008)
        v.co = TIE_POS + local + Vector((0.0, 0.0, 0.003))
    for f in bm.faces:
        for loop in f.loops:
            loop[uv_layer].uv = (0.07, 0.45)
            loop[taper_layer].uv = (1.0, 0.0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("F03_TieCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    core_obj = bpy.data.objects.new("F03_TieCore", mesh)
    core_obj.data.materials.append(hair_mat)
    hair_col.objects.link(core_obj)
    assign_head_only_weights(core_obj)

    # 3 overlapping sculpted hair-wrap ribbons spiraling around the tie
    wrap_specs = [
        ("F03_TieWrap_0", -0.011, 0.036, 0.034, 0.014,  0.00,  0.00),
        ("F03_TieWrap_1",  0.001, 0.038, 0.036, 0.015,  0.32,  0.04),
        ("F03_TieWrap_2",  0.013, 0.035, 0.033, 0.013, -0.24, -0.03),
    ]
    for wname, axial_off, rx, ry, hw, slant, v_sh in wrap_specs:
        ring_center = TIE_POS + axis * axial_off
        pts = []
        n_ang = 10
        for k in range(n_ang + 1):
            frac = k / n_ang
            ang = frac * 2.0 * math.pi + 0.3
            ax_spiral = axial_off + slant * 0.007 * math.sin(ang)
            co = TIE_POS + right * (math.cos(ang) * rx) + up_perp * (math.sin(ang) * ry) + axis * ax_spiral
            rad = 0.86 + 0.18 * math.sin(frac * math.pi)
            pts.append(((co.x, co.y, co.z), rad, 0.0))

        add_continuous_lock(
            name=wname,
            ctrl_points=pts,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=band_wrap,
            samples_per_seg=2,
            base_half_width=hw,
            thickness=0.0050,
            taper_outline=0.04,
            root_outline_fade_t=0.0,
            suppress_outline_until_t=0.0,
            weight_mode="head",
            out_center=ring_center,
            v_shift=v_sh,
        )


def build_ponytail_strand(
    name: str,
    side_frac: float,
    depth_offset: float,
    z_bottom: float,
    arch_height: float,
    arch_back: float,
    fan_x_mid: float,
    fan_x_tip: float,
    wave_x_amp: float,
    wave_y_amp: float,
    wave_phase: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float,
    thickness: float,
    is_outer: bool,
    suppress_until: float,
    v_shift: float = 0.0,
    samples_per_seg: int = 3,
) -> bpy.types.Object:
    """Build one continuous, V-tapered high cascading ponytail strand with clean sweater clearance."""
    s_stops = [0.00, 0.09, 0.22, 0.38, 0.56, 0.72, 0.86, 0.94, 1.00]
    w_prof  = [0.40, 0.94, 1.14, 1.12, 1.02, 0.82, 0.50, 0.21, 0.04]

    p_root = Vector((
        TIE_POS.x + side_frac * 0.013,
        TIE_POS.y - 0.010 + depth_offset * 0.20,
        TIE_POS.z - 0.003 + depth_offset * 0.20,
    ))
    z_peak = TIE_POS.z + arch_height + depth_offset * 0.42

    ctrl = []
    for s, w in zip(s_stops, w_prof):
        # Vertical trajectory: rises smoothly to z_peak at s=0.18, then flows gracefully to z_bottom
        if s <= 0.18:
            u_up = s / 0.18
            z = p_root.z + (z_peak - p_root.z) * math.sin(u_up * math.pi * 0.5)
        else:
            u_dn = (s - 0.18) / 0.82
            z = z_peak * (1.0 - (u_dn ** 1.24)) + (z_bottom + 0.016 * math.sin(3 * wave_phase)) * (u_dn ** 1.24)

        # Depth (+Y): emerges from tie, full rounded volume mid-upper, gently tapering & swaying toward tip
        y_arch = TIE_POS.y + arch_back * smoothstep(0.0, 0.32, s)
        # Taper depth profile smoothly toward the lower hem so Side silhouette looks silky, never boxy!
        depth_taper = (1.0 - 0.52 * smoothstep(0.42, 1.0, s))
        s_curve_y = 0.019 * math.sin(s * math.pi * 1.72 - 0.25) * smoothstep(0.22, 0.96, s)
        y_drape = (
            y_arch
            + depth_offset * (0.35 + 0.80 * smoothstep(0.08, 0.32, s)) * depth_taper
            + s_curve_y
            + wave_y_amp * math.sin(s * math.pi * 2.1 + wave_phase) * smoothstep(0.26, 0.96, s)
        )
        # Enforce clean clearance behind upper back & chunky sweater (y >= 0.162 below z=1.39)
        if z < 1.39:
            min_y = 0.162 + 0.012 * smoothstep(1.39, 1.22, z) + max(0.0, depth_offset * 0.28)
            if y_drape < min_y:
                y_drape = min_y

        # Lateral (X): lush teardrop-V cascade (full mid-waist tapering gracefully into curved anime tips)
        # Broad common bend above the shoulders, separate the last few cm into locks.
        shared_sway = 0.022 * math.sin(s * math.pi * 2.25 - 0.42) * smoothstep(0.22, 0.82, s)
        shared_sway += 0.012 * math.cos(wave_phase * 3.0) * smoothstep(0.72, 1.0, s)
        mid_bell = math.sin(smoothstep(0.03, 0.98, s) * math.pi)
        x_mid = fan_x_mid * (mid_bell ** 0.72)
        x_tip = 1.26 * fan_x_tip * smoothstep(0.55, 1.0, s)
        x_wave = wave_x_amp * math.sin(s * math.pi * 2.0 + wave_phase) * smoothstep(0.24, 0.96, s)
        x = p_root.x * (1.0 - smoothstep(0.0, 0.24, s)) + x_mid + x_tip + shared_sway + x_wave

        tilt = side_frac * 15.0 * smoothstep(0.14, 0.68, s)
        ctrl.append(((x, y_drape, z), w, tilt))

    tail_axis_ref = Vector((0.0, TIE_POS.y + arch_back * 0.55, 1.44))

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
        root_outline_fade_t=0.08 if is_outer else 0.18,
        suppress_outline_until_t=suppress_until,
        suppress_tucked_edges=is_outer,
        weight_mode="hairback",
        out_center=tail_axis_ref,
        v_shift=v_shift,
    )


def build_f03() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_f03_ink_atlas(ATLAS_PATH, size=2048)

    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_CORE    = (0.010, 0.135)
    BAND_CROWN   = (0.145, 0.345)
    BAND_MID     = (0.355, 0.565)
    BAND_OUTER_A = (0.575, 0.785)
    BAND_OUTER_B = (0.795, 0.995)

    # ------------------------------------------------------------------
    # 0. COMPACT HIDDEN INNER SCALP CORE (OutlineTaper=1.0, 100% Head)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # 1. PULLED-BACK CROWN, TEMPLE, BEHIND-EAR & NAPE STRANDS
    # Tier A: 10 wide seam-seal under-crown strands covering down to the nape (outlines suppressed!)
    # ------------------------------------------------------------------
    crown_inner_specs = [
        ("F03_CrownIn_TopL",     18.0,  42.0, 0.0028, Vector(( 0.008,  0.000,  0.006)), 0.046),
        ("F03_CrownIn_TopR",    -18.0,  42.0, 0.0028, Vector((-0.008,  0.000,  0.006)), 0.046),
        ("F03_CrownIn_SideUL",   56.0,  16.0, 0.0028, Vector(( 0.015, -0.002,  0.002)), 0.046),
        ("F03_CrownIn_SideUR",  -56.0,  16.0, 0.0028, Vector((-0.015, -0.002,  0.002)), 0.046),
        # Lower behind-ear & jaw-back hairline coverage (strictly outside measured skull radii!)
        ("F03_CrownIn_EarBackL", 86.0, -40.0, 0.0032, Vector(( 0.016,  0.000, -0.006)), 0.048),
        ("F03_CrownIn_EarBackR",-86.0, -40.0, 0.0032, Vector((-0.016,  0.000, -0.006)), 0.048),
        ("F03_CrownIn_NapeL1",  122.0, -52.0, 0.0032, Vector(( 0.012,  0.002, -0.010)), 0.048),
        ("F03_CrownIn_NapeR1", -122.0, -52.0, 0.0032, Vector((-0.012,  0.002, -0.010)), 0.048),
        ("F03_CrownIn_NapeC1",  158.0, -58.0, 0.0032, Vector(( 0.006,  0.003, -0.012)), 0.048),
        ("F03_CrownIn_NapeC2", -158.0, -58.0, 0.0032, Vector((-0.006,  0.003, -0.012)), 0.048),
    ]
    for cname, az0, el0, roff, toff, hw in crown_inner_specs:
        build_pulled_crown_strand(
            name=cname, az_start_deg=az0, elev_start_deg=el0, radial_off=roff,
            tie_offset=toff, hair_col=hair_col, hair_mat=hair_mat,
            uv_band=BAND_CROWN, half_width=hw, thickness=0.0046, is_outer=False,
            n_ctrl=5, samples_per_seg=2,
        )

    # Tier B: 14 outer sculpted pulled-back crown/temple/behind-ear/nape strands
    # Harmonized radial_off=0.0052 across all outer crown strands + suppressed tucked edges -> zero Honey-blonde zebra striping!
    crown_outer_specs = [
        ("F03_CrownOut_TopC",     -4.0,  46.0, 0.0052, Vector(( 0.000, -0.002,  0.010)), 0.030, BAND_OUTER_A,  0.02),
        ("F03_CrownOut_TopL1",    22.0,  44.0, 0.0052, Vector(( 0.010, -0.002,  0.008)), 0.028, BAND_OUTER_B, -0.03),
        ("F03_CrownOut_TopR1",   -26.0,  44.0, 0.0052, Vector((-0.010, -0.002,  0.008)), 0.028, BAND_OUTER_B,  0.03),
        ("F03_CrownOut_TopL2",    46.0,  28.0, 0.0052, Vector(( 0.018, -0.002,  0.004)), 0.029, BAND_MID,     -0.02),
        ("F03_CrownOut_TopR2",   -46.0,  28.0, 0.0052, Vector((-0.018, -0.002,  0.004)), 0.029, BAND_MID,      0.02),
        # Side-temple & behind-ear upward sweeps (flush coverage right behind side framing locks!)
        ("F03_CrownOut_SideL1",   68.0,  -8.0, 0.0052, Vector(( 0.020,  0.000, -0.002)), 0.032, BAND_OUTER_A, -0.01),
        ("F03_CrownOut_SideR1",  -68.0,  -8.0, 0.0052, Vector((-0.020,  0.000, -0.002)), 0.032, BAND_OUTER_A,  0.04),
        ("F03_CrownOut_EarBackL", 90.0, -38.0, 0.0052, Vector(( 0.018,  0.002, -0.008)), 0.034, BAND_OUTER_B,  0.02),
        ("F03_CrownOut_EarBackR",-90.0, -38.0, 0.0052, Vector((-0.018,  0.002, -0.008)), 0.034, BAND_OUTER_B, -0.02),
        # Lower occiput / nape sleek upward sweeps (flush all the way to nape neck transition z≈1.416!)
        ("F03_CrownOut_NapeL1",  120.0, -56.0, 0.0052, Vector(( 0.014,  0.003, -0.011)), 0.035, BAND_MID,     -0.03),
        ("F03_CrownOut_NapeR1", -120.0, -56.0, 0.0052, Vector((-0.014,  0.003, -0.011)), 0.035, BAND_MID,      0.03),
        ("F03_CrownOut_NapeL2",  152.0, -61.0, 0.0052, Vector(( 0.007,  0.004, -0.013)), 0.034, BAND_OUTER_A,  0.01),
        ("F03_CrownOut_NapeR2", -152.0, -61.0, 0.0052, Vector((-0.007,  0.004, -0.013)), 0.034, BAND_OUTER_B, -0.02),
        ("F03_CrownOut_NapeC",   180.0, -62.0, 0.0052, Vector(( 0.000,  0.005, -0.014)), 0.032, BAND_OUTER_A,  0.03),
    ]
    for cname, az0, el0, roff, toff, hw, band, vsh in crown_outer_specs:
        build_pulled_crown_strand(
            name=cname, az_start_deg=az0, elev_start_deg=el0, radial_off=roff,
            tie_offset=toff, hair_col=hair_col, hair_mat=hair_mat,
            uv_band=band, half_width=hw, thickness=0.0054, is_outer=True, v_shift=vsh,
            n_ctrl=5, samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # 2. WRAPPED HAIR-TIE BANDS (Sleek hair-wrapped base at TIE_POS)
    # ------------------------------------------------------------------
    build_hair_tie_wrap(hair_col, hair_mat, BAND_CORE, BAND_MID)

    # ------------------------------------------------------------------
    # 3. LUSH MULTI-LAYER V-TAPERED HIGH CASCADING PONYTAIL
    # Crest peaks cleanly at z≈1.694 (100% framed in all 4 angles!), full mid-cascade volume
    # converging smoothly into layered curved anime points (zero rectangular broom / sawtooth!).
    # ------------------------------------------------------------------
    # 3A. Inner Volume Core (4 wide strands — rounded cylindrical depth, outlines suppressed until hem)
    tail_inner_specs = [
        # (name, side_frac, depth_off, z_bot, arch_h, arch_b, fan_mid, fan_tip, wx, wy, ph, hw)
        ("F03_TailIn_C",    0.00, -0.010, 1.186, 0.052, 0.088,  0.000,  0.000, 0.004, 0.005, 0.3, 0.044),
        ("F03_TailIn_L1",   0.50, -0.008, 1.206, 0.048, 0.084,  0.036,  0.014, 0.005, 0.005, 0.9, 0.038),
        ("F03_TailIn_R1",  -0.50, -0.008, 1.208, 0.048, 0.084, -0.036, -0.014, 0.005, 0.005, 1.4, 0.038),
        ("F03_TailIn_Back", 0.00,  0.004, 1.178, 0.058, 0.096,  0.004, -0.004, 0.004, 0.005, 2.0, 0.042),
    ]
    for name, sf, doff, zb, ah, ab, fm, ft, wx, wy, ph, hw in tail_inner_specs:
        build_ponytail_strand(
            name=name, side_frac=sf, depth_offset=doff, z_bottom=zb,
            arch_height=ah, arch_back=ab, fan_x_mid=fm, fan_x_tip=ft,
            wave_x_amp=wx, wave_y_amp=wy, wave_phase=ph,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_CROWN,
            half_width=hw, thickness=0.0052, is_outer=False, suppress_until=0.80,
            samples_per_seg=2,
        )

    # 3B. Mid Sculpted Cascade Layer (6 strands — smooth V-taper convergence, upper hull suppressed)
    tail_mid_specs = [
        ("F03_TailMid_L1",  0.26,  0.008, 1.186, 0.060, 0.096,  0.024,  0.008, 0.006, 0.006, 0.6, 0.034),
        ("F03_TailMid_R1", -0.26,  0.008, 1.190, 0.060, 0.096, -0.024, -0.008, 0.006, 0.006, 1.1, 0.034),
        ("F03_TailMid_L2",  0.62,  0.002, 1.224, 0.054, 0.088,  0.052,  0.020, 0.006, 0.005, 1.7, 0.031),
        ("F03_TailMid_R2", -0.62,  0.002, 1.228, 0.054, 0.088, -0.052, -0.020, 0.006, 0.005, 2.2, 0.031),
        ("F03_TailMid_L3",  0.92, -0.006, 1.272, 0.046, 0.078,  0.064,  0.028, 0.005, 0.005, 0.4, 0.028),
        ("F03_TailMid_R3", -0.92, -0.006, 1.276, 0.046, 0.078, -0.064, -0.028, 0.005, 0.005, 2.8, 0.028),
    ]
    for name, sf, doff, zb, ah, ab, fm, ft, wx, wy, ph, hw in tail_mid_specs:
        build_ponytail_strand(
            name=name, side_frac=sf, depth_offset=doff, z_bottom=zb,
            arch_height=ah, arch_back=ab, fan_x_mid=fm, fan_x_tip=ft,
            wave_x_amp=wx, wave_y_amp=wy, wave_phase=ph,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_MID,
            half_width=hw, thickness=0.0054, is_outer=False, suppress_until=0.76,
            samples_per_seg=2,
        )

    # 3C. Outer Hero Cascading Strands (9 parallel sculpted strands — lush teardrop-V cascade!)
    tail_outer_specs = [
        ("F03_TailOut_C",    0.00,  0.018, 1.158, 0.067, 0.106,  0.004, -0.004, 0.007, 0.007, 0.5, 0.031, BAND_OUTER_A,  0.02),
        ("F03_TailOut_L1",   0.26,  0.016, 1.180, 0.065, 0.104,  0.030,  0.012, 0.007, 0.007, 1.0, 0.029, BAND_OUTER_B, -0.03),
        ("F03_TailOut_R1",  -0.26,  0.016, 1.184, 0.065, 0.104, -0.030, -0.014, 0.007, 0.007, 1.5, 0.029, BAND_OUTER_B,  0.03),
        ("F03_TailOut_L2",   0.54,  0.012, 1.210, 0.061, 0.098,  0.056,  0.024, 0.007, 0.006, 2.0, 0.028, BAND_OUTER_A, -0.02),
        ("F03_TailOut_R2",  -0.54,  0.012, 1.216, 0.061, 0.098, -0.056, -0.026, 0.007, 0.006, 2.5, 0.028, BAND_OUTER_A,  0.02),
        ("F03_TailOut_L3",   0.80,  0.006, 1.248, 0.055, 0.090,  0.070,  0.034, 0.006, 0.006, 0.8, 0.026, BAND_OUTER_B,  0.01),
        ("F03_TailOut_R3",  -0.80,  0.006, 1.254, 0.055, 0.090, -0.070, -0.036, 0.006, 0.006, 3.1, 0.026, BAND_OUTER_B, -0.01),
        # Soft neck-framing lateral cascade strands (visible symmetrically framing behind neck in Front/3-4!)
        ("F03_TailPeek_L",   0.98, -0.006, 1.278, 0.049, 0.076,  0.076,  0.042, 0.005, 0.005, 1.3, 0.026, BAND_OUTER_A, -0.03),
        ("F03_TailPeek_R",  -0.98, -0.006, 1.282, 0.049, 0.076, -0.076, -0.042, 0.005, 0.005, 2.7, 0.026, BAND_OUTER_A,  0.03),
    ]
    for name, sf, doff, zb, ah, ab, fm, ft, wx, wy, ph, hw, band, vsh in tail_outer_specs:
        build_ponytail_strand(
            name=name, side_frac=sf, depth_offset=doff, z_bottom=zb,
            arch_height=ah, arch_back=ab, fan_x_mid=fm, fan_x_tip=ft,
            wave_x_amp=wx, wave_y_amp=wy, wave_phase=ph,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=band,
            half_width=hw, thickness=0.0056, is_outer=True, suppress_until=0.0, v_shift=vsh,
            samples_per_seg=2,
        )

    # 3D. Signature Dynamic Accent Wisps (integrated smoothly into the ponytail silhouette!)
    # 1) High arching dynamic side-flick wisp (smooth continuous J-curve matching Boundless Resolve Long Hair.png!)
    arch_flick_l = [
        ((0.010, 0.094, 1.630), 0.36,  0.0),
        ((0.028, 0.144, 1.692), 0.80,  8.0),
        ((0.060, 0.186, 1.662), 0.86, 12.0),
        ((0.082, 0.194, 1.592), 0.74, 10.0),
        ((0.092, 0.186, 1.522), 0.52,  2.0),
        ((0.110, 0.182, 1.484), 0.24, -10.0),
        ((0.136, 0.182, 1.474), 0.04, -16.0),
    ]
    add_continuous_lock(
        "F03_TailAccent_ArchFlickL", arch_flick_l, hair_col, hair_mat,
        uv_band=BAND_OUTER_B, samples_per_seg=3, base_half_width=0.015, thickness=0.0044,
        taper_outline=0.0, root_outline_fade_t=0.08, weight_mode="hairback",
        out_center=Vector((0.0, 0.136, 1.55)), v_shift=0.02,
    )

    # 2) Slender integrated trailing side wisp softly hugging the left flank of the ponytail
    trail_wisp_l = [
        ((0.014, 0.086, 1.622), 0.34,  0.0),
        ((0.040, 0.136, 1.666), 0.78, 10.0),
        ((0.064, 0.166, 1.594), 0.82, 12.0),
        ((0.070, 0.170, 1.488), 0.72,  8.0),
        ((0.062, 0.168, 1.384), 0.56,  4.0),
        ((0.050, 0.166, 1.304), 0.32, -2.0),
        ((0.038, 0.164, 1.260), 0.05, -8.0),
    ]
    add_continuous_lock(
        "F03_TailAccent_TrailL", trail_wisp_l, hair_col, hair_mat,
        uv_band=BAND_OUTER_A, samples_per_seg=2, base_half_width=0.015, thickness=0.0046,
        taper_outline=0.0, root_outline_fade_t=0.10, weight_mode="hairback",
        out_center=Vector((0.0, 0.136, 1.44)), v_shift=-0.03,
    )

    # ------------------------------------------------------------------
    # 4. FLUSH FOREHEAD SWEEPING BANGS & FEATHERED SIDE FRAMING LOCKS
    # Grounded strictly to measured woman forehead/temple coordinates (ZERO sky slit in side view!):
    #   z=1.63: y=-0.059 | z=1.61: y=-0.091 | z=1.58: y=-0.109 | z=1.55: y=-0.116 | z=1.52: y=-0.118
    # ------------------------------------------------------------------

    # 4A. Flush Forehead Under-Seal Bangs (high smooth crown merge, zero abrupt dark hairline shelf)
    under_bang_l = [
        ((-0.014, -0.046, 1.640), 0.48,  0.0),
        (( 0.010, -0.084, 1.616), 0.96,  3.0),
        (( 0.040, -0.104, 1.582), 0.96,  4.0),
        (( 0.068, -0.100, 1.546), 0.74,  3.0),
        (( 0.088, -0.084, 1.512), 0.24, -2.0),
        (( 0.094, -0.076, 1.494), 0.05, -4.0),
    ]
    under_bang_r = [
        ((-0.014, -0.046, 1.640), 0.48,  0.0),
        ((-0.034, -0.082, 1.616), 0.96, -3.0),
        ((-0.060, -0.100, 1.582), 0.94, -4.0),
        ((-0.080, -0.094, 1.546), 0.70, -3.0),
        ((-0.094, -0.078, 1.510), 0.22,  2.0),
        ((-0.098, -0.070, 1.492), 0.05,  4.0),
    ]
    add_continuous_lock(
        "F03_BangUnder_L", under_bang_l, hair_col, hair_mat,
        uv_band=BAND_CROWN, samples_per_seg=2, base_half_width=0.030, thickness=0.0044,
        taper_outline=0.14, root_outline_fade_t=0.22, suppress_outline_until_t=0.66,
        weight_mode="fringe", v_shift=-0.02,
    )
    add_continuous_lock(
        "F03_BangUnder_R", under_bang_r, hair_col, hair_mat,
        uv_band=BAND_CROWN, samples_per_seg=2, base_half_width=0.033, thickness=0.0044,
        taper_outline=0.14, root_outline_fade_t=0.22, suppress_outline_until_t=0.66,
        weight_mode="fringe", v_shift=0.02,
    )

    # 4B. Sweeping Layered Hero Bangs (flush against brow — ZERO air tunnel!)
    bang_center_hero = [
        ((-0.015, -0.048, 1.641), 0.44,  0.0),
        ((-0.014, -0.088, 1.615), 0.98,  2.0),
        ((-0.010, -0.111, 1.578), 1.06,  4.0),
        ((-0.002, -0.119, 1.542), 0.94,  6.0),
        (( 0.010, -0.120, 1.508), 0.56,  8.0),
        (( 0.024, -0.118, 1.486), 0.06, 12.0),
    ]
    add_continuous_lock(
        "F03_Bang_CenterHero", bang_center_hero, hair_col, hair_mat,
        uv_band=BAND_OUTER_A, samples_per_seg=3, base_half_width=0.025, thickness=0.0056,
        taper_outline=0.0, root_outline_fade_t=0.10, weight_mode="fringe", v_shift=0.00,
    )

    bang_sweep_l1 = [
        ((-0.012, -0.046, 1.642), 0.46,  0.0),
        (( 0.012, -0.086, 1.616), 1.00,  4.0),
        (( 0.038, -0.110, 1.576), 1.08,  6.0),
        (( 0.066, -0.107, 1.540), 0.88,  8.0),
        (( 0.088, -0.094, 1.512), 0.44,  4.0),
        (( 0.104, -0.084, 1.500), 0.05, -4.0),
    ]
    add_continuous_lock(
        "F03_Bang_SweepL1", bang_sweep_l1, hair_col, hair_mat,
        uv_band=BAND_OUTER_B, samples_per_seg=3, base_half_width=0.028, thickness=0.0056,
        taper_outline=0.0, root_outline_fade_t=0.10, weight_mode="fringe", v_shift=-0.03,
    )

    bang_sweep_l2 = [
        (( 0.004, -0.040, 1.643), 0.44,  0.0),
        (( 0.036, -0.076, 1.617), 0.94,  4.0),
        (( 0.068, -0.094, 1.576), 1.00,  5.0),
        (( 0.092, -0.086, 1.536), 0.72,  2.0),
        (( 0.106, -0.074, 1.500), 0.30, -4.0),
        (( 0.112, -0.070, 1.482), 0.05, -8.0),
    ]
    add_continuous_lock(
        "F03_Bang_SweepL2", bang_sweep_l2, hair_col, hair_mat,
        uv_band=BAND_OUTER_A, samples_per_seg=3, base_half_width=0.024, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.12, weight_mode="fringe", v_shift=0.03,
    )

    bang_frame_r1 = [
        ((-0.018, -0.048, 1.641), 0.46,  0.0),
        ((-0.042, -0.084, 1.615), 0.98, -4.0),
        ((-0.066, -0.103, 1.576), 1.06, -5.0),
        ((-0.086, -0.095, 1.536), 0.80, -4.0),
        ((-0.092, -0.086, 1.498), 0.38,  2.0),
        ((-0.080, -0.090, 1.474), 0.05,  8.0),
    ]
    add_continuous_lock(
        "F03_Bang_FrameR1", bang_frame_r1, hair_col, hair_mat,
        uv_band=BAND_OUTER_B, samples_per_seg=3, base_half_width=0.026, thickness=0.0056,
        taper_outline=0.0, root_outline_fade_t=0.10, weight_mode="fringe", v_shift=0.02,
    )

    bang_wisp_c = [
        ((-0.016, -0.068, 1.625), 0.26,  0.0),
        ((-0.026, -0.104, 1.590), 0.56, -2.0),
        ((-0.030, -0.117, 1.552), 0.50,  2.0),
        ((-0.018, -0.120, 1.516), 0.26,  6.0),
        ((-0.004, -0.119, 1.496), 0.05, 10.0),
    ]
    add_continuous_lock(
        "F03_Bang_WispC", bang_wisp_c, hair_col, hair_mat,
        uv_band=BAND_OUTER_B, samples_per_seg=3, base_half_width=0.015, thickness=0.0044,
        taper_outline=0.04, root_outline_fade_t=0.14, weight_mode="fringe", v_shift=-0.02,
    )

    # 4C. Feathered Jaw-Length Side Framing Locks (3 per side: Main Cheek Curtain + Twin Soft Flicks!)
    # Explicit convex mid-crown points keep curves strictly outside InnerScalpCore (zero temple pinch!).
    side_main_l = [
        (( 0.006, -0.030, 1.644), 0.44,  0.0),
        (( 0.042, -0.040, 1.635), 0.94,  3.0),
        (( 0.074, -0.046, 1.611), 1.06,  4.0),
        (( 0.101, -0.050, 1.568), 1.08,  5.0),
        (( 0.114, -0.054, 1.512), 0.98,  4.0),
        (( 0.108, -0.064, 1.462), 0.72, -4.0),
        (( 0.096, -0.072, 1.430), 0.28, -10.0),
        (( 0.086, -0.074, 1.414), 0.05, -14.0),
    ]
    side_flick_upper_l = [
        (( 0.016, -0.016, 1.645), 0.42,  0.0),
        (( 0.054, -0.022, 1.631), 0.92,  3.0),
        (( 0.086, -0.026, 1.599), 1.02,  4.0),
        (( 0.112, -0.030, 1.548), 0.96,  4.0),
        (( 0.117, -0.036, 1.494), 0.74,  2.0),
        (( 0.120, -0.042, 1.458), 0.34,  8.0),
        (( 0.128, -0.044, 1.442), 0.05, 14.0),
    ]
    side_flick_lower_l = [
        (( 0.028, -0.006, 1.640), 0.40,  0.0),
        (( 0.066, -0.010, 1.618), 0.88,  3.0),
        (( 0.098, -0.012, 1.576), 0.98,  4.0),
        (( 0.115, -0.018, 1.522), 0.88,  3.0),
        (( 0.115, -0.026, 1.468), 0.60,  2.0),
        (( 0.118, -0.030, 1.436), 0.26,  8.0),
        (( 0.124, -0.030, 1.422), 0.05, 14.0),
    ]

    side_main_r = [
        ((-0.014, -0.030, 1.644), 0.44,  0.0),
        ((-0.046, -0.040, 1.635), 0.94, -3.0),
        ((-0.076, -0.046, 1.611), 1.06, -4.0),
        ((-0.102, -0.050, 1.568), 1.08, -5.0),
        ((-0.114, -0.054, 1.512), 0.98, -4.0),
        ((-0.108, -0.064, 1.462), 0.72,  4.0),
        ((-0.096, -0.072, 1.430), 0.28, 10.0),
        ((-0.086, -0.074, 1.416), 0.05, 14.0),
    ]
    side_flick_upper_r = [
        ((-0.020, -0.016, 1.645), 0.42,   0.0),
        ((-0.056, -0.022, 1.631), 0.92,  -3.0),
        ((-0.088, -0.026, 1.599), 1.02,  -4.0),
        ((-0.112, -0.030, 1.548), 0.96,  -4.0),
        ((-0.117, -0.036, 1.494), 0.74,  -2.0),
        ((-0.120, -0.042, 1.458), 0.34,  -8.0),
        ((-0.128, -0.044, 1.444), 0.05, -14.0),
    ]
    side_flick_lower_r = [
        ((-0.030, -0.006, 1.640), 0.40,   0.0),
        ((-0.068, -0.010, 1.618), 0.88,  -3.0),
        ((-0.098, -0.012, 1.576), 0.98,  -4.0),
        ((-0.115, -0.018, 1.522), 0.88,  -3.0),
        ((-0.115, -0.026, 1.468), 0.60,  -2.0),
        ((-0.118, -0.030, 1.436), 0.26,  -8.0),
        ((-0.124, -0.030, 1.424), 0.05, -14.0),
    ]

    for sname, spts, band, hw, vsh in (
        ("F03_SideMain_L",       side_main_l,        BAND_OUTER_A, 0.026, -0.02),
        ("F03_SideFlickUpper_L", side_flick_upper_l, BAND_OUTER_B, 0.023,  0.03),
        ("F03_SideFlickLower_L", side_flick_lower_l, BAND_MID,     0.022, -0.01),
        ("F03_SideMain_R",       side_main_r,        BAND_OUTER_A, 0.026,  0.02),
        ("F03_SideFlickUpper_R", side_flick_upper_r, BAND_OUTER_B, 0.023, -0.03),
        ("F03_SideFlickLower_R", side_flick_lower_r, BAND_MID,     0.022,  0.01),
    ):
        add_continuous_lock(
            sname, spts, hair_col, hair_mat,
            uv_band=band, samples_per_seg=3, base_half_width=hw, thickness=0.0056,
            taper_outline=0.0, root_outline_fade_t=0.12, weight_mode="fringe", v_shift=vsh,
        )

    # Tuck the tie under the rear sweatband. Keep the full arch and ease the
    # displacement to zero down the length instead of flattening it on the cap.
    for obj in hair_col.objects:
        if obj.name.startswith(("F03_Tie", "F03_Tail")):
            obj.shape_key_add(name="Basis")
            tuck = obj.shape_key_add(name="HatFit")
            for point in tuck.data:
                t = smoothstep(1.195, 1.640, point.co.z)
                point.co.z -= 0.166 * t
                point.co.y += 0.028 * t * (1.0 - smoothstep(0.10, 0.19, point.co.y))
            tuck.value = 0.0

    bpy.ops.wm.save_mainfile()
    total_verts = sum(len(o.data.vertices) for o in hair_col.objects if o.type == "MESH")
    total_polys = sum(len(o.data.polygons) for o in hair_col.objects if o.type == "MESH")
    print(f"F03_V5_BUILT objects={len(hair_col.objects)} verts={total_verts} polys={total_polys} atlas={atlas_path}")


if __name__ == "__main__":
    build_f03()
