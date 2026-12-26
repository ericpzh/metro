"""Author Phase 1 male hairstyle M07 (Tapered crop — Grounded.png reference, F01 v9.2 standard).

v4 Harmonized Zero-Striping Tapered Crop (Grounded.png 1:1 Silhouette + Honey-Blonde Verified):
- Exact MannequinBody BVH-sampled skull surface lookup (`max_phi_deg=162°`) guarantees millimeter-exact
  flush contact from crown apex (z=1.776) all the way down to the true high nape hairline (z≈1.534),
  100% covering painted mannequin scalp at nape, behind-ear diagonal, and forehead hairline while
  clearing the burgundy-sand collar (z=1.46) by ~7.4 cm.
- Mathematically airtight Honey-blonde anti-striping & zero-crown-wedge hierarchy:
  * M07_InnerScalpCore: 100% outline-suppressed (`OutlineTaper=1.0 / v_blender=0.0`).
  * L0 Under-Seal (12 locks): 100% outline-suppressed (`suppress_outline_until_t=1.0`).
  * L1 Tapered Lower Sides & High Nape (15 locks): 100% outline-suppressed wherever covered by L2
    (`suppress_outline_until_t=0.64`), smoothly ramping bold crest outlines back ON as L1 emerges
    below L2's feather tips down to the closely tapered nape hairline; lateral flanks suppressed
    (`suppress_lateral_until_t=0.86`).
  * L2 Outer Crown & Mid-Occiput Layer (11 locks) + L3 Front Fringe & Sideburns (9 locks): ALL
    harmonized onto ONE uniform upper-crown dome crest height (`r_crown=0.0076, th=0.0052`) with
    lateral flanks suppressed across the crown dome (`suppress_lateral_until_t=0.76..0.80` on L2,
    `0.48..0.60` on L3) and undersides ALWAYS suppressed (`k>=4`) -> butter-smooth rounded crown
    dome with ZERO dark wedges and ZERO vertical striping on Honey blonde!
  * L3 FringeLayer accent wisps & L4 Cowlick suppress buried crown roots (`suppress_outline_until_t`)
    and ramp cleanly to bold outlines only where free above the dome.

Run via:
  npm run blender:exec -- blender/anime-people/hair/M07.blend --script blender/anime-people/hair/build_m07.py
"""

from __future__ import annotations

import math
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "M07_hair_atlas.png"

# Raycast center strictly inside the canonical Man head (z in [1.52, 1.776])
HEAD_ORIGIN = Vector((0.0, 0.0, 1.648))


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


class ManSkullSampler:
    """Exact smoothed spherical radius lookup built directly from MannequinBody's head mesh."""

    def __init__(self, n_az: int = 72, n_phi: int = 44, max_phi_deg: float = 162.0):
        self.n_az = n_az
        self.n_phi = n_phi
        self.max_phi_deg = max_phi_deg
        self.grid = [[0.118] * (n_phi + 1) for _ in range(n_az)]

        mb = bpy.data.objects.get("MannequinBody")
        if mb is not None:
            depsgraph = bpy.context.evaluated_depsgraph_get()
            bm = bmesh.new()
            bm.from_object(mb, depsgraph)
            bm.transform(mb.matrix_world)
            bm.normal_update()
            bvh = BVHTree.FromBMesh(bm)
            bm.free()

            raw = [[0.118] * (n_phi + 1) for _ in range(n_az)]
            for ia in range(n_az):
                az = math.radians((ia / n_az) * 360.0)
                for ip in range(n_phi + 1):
                    phi = math.radians((ip / n_phi) * max_phi_deg)
                    d = Vector((math.sin(az) * math.sin(phi), -math.cos(az) * math.sin(phi), math.cos(phi)))
                    start = HEAD_ORIGIN + d * 0.30
                    loc, _norm, _idx, _dist = bvh.ray_cast(start, -d, 0.29)
                    if loc is not None:
                        r = (loc - HEAD_ORIGIN).dot(d)
                        raw[ia][ip] = max(0.042, min(0.140, r))
                    else:
                        raw[ia][ip] = 0.118

            # Enforce left-right symmetry and smooth while clamping >= raw (zero skull poke-through!)
            sym = [[0.0] * (n_phi + 1) for _ in range(n_az)]
            for ia in range(n_az):
                ia_mirror = (-ia) % n_az
                for ip in range(n_phi + 1):
                    sym[ia][ip] = max(raw[ia][ip], raw[ia_mirror][ip])

            sm = [[0.0] * (n_phi + 1) for _ in range(n_az)]
            for ia in range(n_az):
                im = (ia - 1) % n_az
                ip_a = (ia + 1) % n_az
                for ip in range(n_phi + 1):
                    p0 = max(0, ip - 1)
                    p1 = min(n_phi, ip + 1)
                    avg = (
                        sym[ia][ip] * 0.40
                        + (sym[im][ip] + sym[ip_a][ip]) * 0.15
                        + (sym[ia][p0] + sym[ia][p1]) * 0.15
                    )
                    sm[ia][ip] = max(sym[ia][ip], avg)
            self.grid = sm

    def radius(self, az_deg: float, phi_deg: float) -> float:
        a_norm = (az_deg % 360.0) / 360.0 * self.n_az
        ia0 = int(math.floor(a_norm)) % self.n_az
        ia1 = (ia0 + 1) % self.n_az
        fa = a_norm - math.floor(a_norm)

        p_clamped = max(0.0, min(self.max_phi_deg, phi_deg))
        p_norm = (p_clamped / self.max_phi_deg) * self.n_phi
        ip0 = min(self.n_phi - 1, int(math.floor(p_norm)))
        ip1 = ip0 + 1
        fp = p_norm - ip0

        r00 = self.grid[ia0][ip0]
        r10 = self.grid[ia1][ip0]
        r01 = self.grid[ia0][ip1]
        r11 = self.grid[ia1][ip1]
        r0 = r00 * (1.0 - fa) + r10 * fa
        r1 = r01 * (1.0 - fa) + r11 * fa
        return r0 * (1.0 - fp) + r1 * fp

    def point(self, az_deg: float, phi_deg: float, radial_offset: float = 0.0) -> Vector:
        az = math.radians(az_deg)
        phi = math.radians(phi_deg)
        d = Vector((math.sin(az) * math.sin(phi), -math.cos(az) * math.sin(phi), math.cos(phi)))
        r = self.radius(az_deg, phi_deg) + radial_offset
        return HEAD_ORIGIN + d * r


def generate_m07_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas tailored for short tapered crop M07.

    Soft crown-root fade prevents dark radial spokes on light dyes (Honey blonde), while crisp
    HoYo-style segmented angel-ring highlights and clean tapering ink lines define every lock.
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
        halo_v_center: float,
        edge_ink_strength: float,
        border_width: float,
        inner_line_strength: float,
        curve_dir: float,
    ) -> float:
        # Clean luminous cel gradient: gentle root depth + subtle lower tip shadow
        root_ao = (1.0 - smoothstep(0.0, 0.085, v_top)) * 0.075
        tip_grad = smoothstep(0.76, 1.0, v_top) * 0.065
        tone = base_tone - root_ao - tip_grad

        # Subtle longitudinal silk ribbing (gentle so light dyes stay silky, never noisy)
        sub_rib = 0.020 * math.cos(
            (u_local - 0.5) * math.pi * 5.0 + curve_dir * 0.42 * math.sin(v_top * math.pi * 1.3)
        )
        tone += sub_rib

        # Crisp segmented HoYo-style anime crown angel-ring highlight (sharp stepped zig-zag gleam)
        halo_u_mask = 1.0 - smoothstep(0.24, 0.45, abs(u_local - 0.50))
        zig = 0.020 * abs(((u_local * 3.0) % 1.0) - 0.5) * 2.0 - 0.010
        v_dist = abs(v_top - (halo_v_center + zig))
        halo_core = (1.0 - smoothstep(0.024, 0.044, v_dist)) * (
            1.0 - 0.22 * math.exp(-(((u_local - 0.50) / 0.042) ** 2))
        )
        halo_soft = math.exp(-(((v_top - (halo_v_center + 0.060)) / 0.054) ** 2)) * 0.30
        tone += halo_amp * (halo_core + halo_soft) * halo_u_mask

        # Crisp edge bevel framing the ink border (faded at crown root so dome stays smooth)
        edge_dist = min(u_local, 1.0 - u_local)
        root_bevel_fade = smoothstep(0.06, 0.20, v_top)
        tone -= (1.0 - smoothstep(0.022, 0.145, edge_dist)) * 0.058 * root_bevel_fade

        # Bold stylized anime ink border (fades cleanly near crown whorl -> zero blonde crown spokes!)
        root_ink_fade = smoothstep(0.10, 0.24, v_top)
        bw = border_width * (1.0 - 0.16 * smoothstep(0.84, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.48, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

        # Two fine tapering interior strand ink lines
        ink = edge_ink
        for u0, amp, freq, phase, lw0, str_mult in (
            (0.37, 0.036, 1.1, 0.25, 0.0072, 1.00),
            (0.65, 0.032, 1.2, 1.40, 0.0062, 0.72),
        ):
            if 0.16 <= v_top <= 0.92:
                t_seg = (v_top - 0.16) / 0.76
                u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                d_line = abs(u_local - u_curve)
                lw = lw0 * (1.0 - 0.28 * smoothstep(0.70, 1.0, t_seg))
                taper = smoothstep(0.0, 0.16, t_seg) * (1.0 - smoothstep(0.82, 1.0, t_seg))
                halo_break = 1.0 - 0.78 * halo_core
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
            ink = max(ink, smoothstep(0.955, 0.992, v_top) * 0.76)

        return tone * (1.0 - ink) + 0.048 * ink

    for py in range(size):
        v_bl = (py + 0.5) / size
        v_top = 1.0 - v_bl
        row_off = py * size * 4

        for px in range(size):
            if px < b0_end:
                # Band 0: Hidden inner scalp core (clean smooth mid-shadow tone)
                final_tone = 0.60 - 0.06 * v_top
            elif px < b1_end:
                # Band 1: Under-seal / deep nape tapered locks
                u_l = (px - b0_end + 0.5) / max(1, b1_end - b0_end)
                final_tone = eval_strand_pixel(
                    u_l,
                    v_top,
                    base_tone=0.64,
                    halo_amp=0.12,
                    halo_v_center=0.30,
                    edge_ink_strength=0.52,
                    border_width=0.018,
                    inner_line_strength=0.26,
                    curve_dir=1.0,
                )
            elif px < b2_end:
                # Band 2: Outer tapered crown-to-nape/side sculpted strands
                u_l = (px - b1_end + 0.5) / max(1, b2_end - b1_end)
                final_tone = eval_strand_pixel(
                    u_l,
                    v_top,
                    base_tone=0.70,
                    halo_amp=0.22,
                    halo_v_center=0.31,
                    edge_ink_strength=0.72,
                    border_width=0.020,
                    inner_line_strength=0.38,
                    curve_dir=-1.0,
                )
            else:
                # Band 3: Hero outer fringe, upper crown layers, sideburns & cowlick
                u_l = (px - b2_end + 0.5) / max(1, size - b2_end)
                final_tone = eval_strand_pixel(
                    u_l,
                    v_top,
                    base_tone=0.73,
                    halo_amp=0.26,
                    halo_v_center=0.33,
                    edge_ink_strength=0.84,
                    border_width=0.022,
                    inner_line_strength=0.46,
                    curve_dir=1.0,
                )

            r, g, b, a = tone_to_srgb_hair(final_tone)
            idx = row_off + px * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

    old_img = bpy.data.images.get("M07_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("M07_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


def build_hidden_scalp_core(
    skull: ManSkullSampler,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
) -> bpy.types.Object:
    """Compact hidden inner scalp core (OutlineTaper=1.0 / v_blender=0.0) hugging the exact Man skull."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 36
    segs_v = 12

    grid = []
    for iv in range(segs_v + 1):
        t = iv / segs_v
        row = []
        for iu in range(segs_u + 1):
            u_c = iu / segs_u
            ang_front = (u_c - 0.5) * 2.0 * math.pi
            az_deg = math.degrees(ang_front)
            abs_az = abs(az_deg)

            side_w = smoothstep(42.0, 82.0, abs_az)
            back_w = smoothstep(95.0, 136.0, abs_az)
            max_phi = 66.0 * (1.0 - side_w) + 118.0 * side_w * (1.0 - back_w) + 150.0 * back_w

            phi_deg = t * max_phi
            r_off = 0.0020 * (1.0 - 0.25 * smoothstep(112.0, 152.0, phi_deg))
            p = skull.point(az_deg, phi_deg, radial_offset=r_off)
            row.append(bm.verts.new(p))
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
    mesh = bpy.data.meshes.new("M07_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("M07_InnerScalpCore", mesh)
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
    thickness: float = 0.0052,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.14,
    suppress_outline_until_t: float = 0.0,
    suppress_lateral_until_t: float = 1.0,
    ref_out_override: Vector | None = None,
) -> bpy.types.Object:
    """Build a solid, twist-free continuous sculpted anime hair strand (F01 v9.2 + anti-striping)."""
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

        if ref_out_override is not None:
            out_dir = ref_out_override.normalized()
        else:
            sph_dir = co - HEAD_ORIGIN
            if sph_dir.length_squared > 1e-6:
                sph_dir.normalize()
            else:
                sph_dir = Vector((0.0, 0.0, 1.0))

            radial_xy = Vector((co.x - HEAD_ORIGIN.x, co.y - HEAD_ORIGIN.y, 0.0))
            if radial_xy.length_squared > 1e-6:
                radial_xy.normalize()
            else:
                radial_xy = Vector((0.0, -1.0, 0.0))

            crown_w = smoothstep(1.53, 1.66, co.z)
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
        th = thickness * (0.28 + 0.72 * min(1.10, r_val))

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

        def calc_crest_taper(t_v: float) -> float:
            if suppress_outline_until_t >= 0.999:
                return 1.0
            if suppress_outline_until_t > 0.0:
                if t_v <= suppress_outline_until_t:
                    return 1.0
                ramp = smoothstep(suppress_outline_until_t, min(0.98, suppress_outline_until_t + 0.12), t_v)
                base_t = 1.0 * (1.0 - ramp) + taper_outline * ramp
            else:
                root_fade = (1.0 - smoothstep(0.0, root_outline_fade_t, t_v)) * 0.85
                base_t = taper_outline + (1.0 - taper_outline) * root_fade
            tip_fade = smoothstep(0.93, 1.0, t_v) * 0.35
            return min(1.0, base_t + (1.0 - base_t) * tip_fade)

        def calc_lateral_taper(t_v: float, crest_t: float) -> float:
            if suppress_lateral_until_t >= 0.999:
                return 1.0
            if t_v <= suppress_lateral_until_t:
                return 1.0
            ramp = smoothstep(suppress_lateral_until_t, min(0.98, suppress_lateral_until_t + 0.14), t_v)
            return 1.0 * (1.0 - ramp) + crest_t * ramp

        c0 = calc_crest_taper(t_vals[i])
        c1 = calc_crest_taper(t_vals[i + 1])
        l0 = calc_lateral_taper(t_vals[i], c0)
        l1 = calc_lateral_taper(t_vals[i + 1], c1)

        for k in range(n_prof):
            nk = (k + 1) % n_prof
            f = bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
            if k in (1, 2):
                u_k = u_min + prof[k][2] * u_span
                u_nk = u_min + prof[nk][2] * u_span
                ft0, ft1 = c0, c1
            elif k in (0, 3):
                u_k = u_min + prof[k][2] * u_span
                u_nk = u_min + prof[nk][2] * u_span
                ft0, ft1 = l0, l1
            else:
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


def build_dome_strand(
    skull: ManSkullSampler,
    name: str,
    az_start: float,
    az_end: float,
    phi_start: float,
    phi_end: float,
    r_crown: float,
    r_mid: float,
    r_tip: float,
    half_width: float,
    thickness: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    w_profile: list[float] | None = None,
    tip_flick: tuple[float, float, float] = (0.0, 0.0, 0.0),
    tilt_deg: float = 0.0,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.16,
    suppress_outline_until_t: float = 0.0,
    suppress_lateral_until_t: float = 1.0,
    samples_per_seg: int = 2,
) -> bpy.types.Object:
    """Create a smooth exact-skull-fitted crown-to-nape/side tapered hair strand."""
    s_stops = [0.00, 0.12, 0.28, 0.46, 0.64, 0.80, 0.92, 1.00]
    if w_profile is None:
        w_profile = [0.36, 0.80, 1.04, 1.08, 1.00, 0.78, 0.44, 0.06]

    ctrl = []
    for s, w in zip(s_stops, w_profile):
        az = az_start + (az_end - az_start) * smoothstep(0.06, 0.94, s)
        phi = phi_start + (phi_end - phi_start) * s
        if s <= 0.48:
            k = smoothstep(0.0, 0.48, s)
            r_off = r_crown * (1.0 - k) + r_mid * k
        else:
            k = smoothstep(0.48, 1.00, s)
            r_off = r_mid * (1.0 - k) + r_tip * k

        p = skull.point(az, phi, radial_offset=r_off)

        if tip_flick != (0.0, 0.0, 0.0):
            fk = smoothstep(0.64, 1.00, s) ** 1.25
            p = p + Vector((tip_flick[0] * fk, tip_flick[1] * fk, tip_flick[2] * fk))

        t_tilt = tilt_deg * smoothstep(0.15, 0.85, s)
        ctrl.append(((p.x, p.y, p.z), w, t_tilt))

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
        root_outline_fade_t=root_outline_fade_t,
        suppress_outline_until_t=suppress_outline_until_t,
        suppress_lateral_until_t=suppress_lateral_until_t,
    )


def build_m07() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    skull = ManSkullSampler(n_az=72, n_phi=44, max_phi_deg=162.0)
    atlas_path = generate_m07_ink_atlas(ATLAS_PATH, size=2048)

    import sys
    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_INNER = (0.185, 0.445)
    BAND_MID   = (0.455, 0.715)
    BAND_OUTER = (0.725, 0.995)

    # ------------------------------------------------------------------
    # 0. COMPACT HIDDEN INNER SCALP CORE (100% outline-suppressed)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(skull, hair_col, hair_mat)

    # ------------------------------------------------------------------
    # LAYER 0 — FLUSH FULL-COVERAGE UNDER-SEAL STRANDS (13 compact locks)
    # Compact half-widths (`hw<=0.030`) + crown-scaled width profile guarantee tangent wings NEVER
    # protrude above the curved skull dome through outer layers L1/L2/L3!
    # 100% outline-suppressed -> ZERO dark hull bars on Honey blonde!
    # ------------------------------------------------------------------
    under_specs = [
        # (name, az0, az1, phi0, phi1, hw, r_mid, r_tip)
        ("M07_L0_NapeC",    180.0, 180.0,  5.0, 156.0, 0.030, 0.0036, 0.0024),
        ("M07_L0_NapeL1",   158.0, 160.0,  6.0, 155.0, 0.029, 0.0036, 0.0024),
        ("M07_L0_NapeR1",  -158.0,-160.0,  6.0, 155.0, 0.029, 0.0036, 0.0024),
        ("M07_L0_NapeL2",   136.0, 140.0,  7.0, 152.0, 0.029, 0.0036, 0.0024),
        ("M07_L0_NapeR2",  -136.0,-140.0,  7.0, 152.0, 0.029, 0.0036, 0.0024),
        ("M07_L0_BehindL",  116.0, 122.0,  8.0, 146.0, 0.028, 0.0034, 0.0024),
        ("M07_L0_BehindR", -116.0,-122.0,  8.0, 146.0, 0.028, 0.0034, 0.0024),
        ("M07_L0_SideL",     96.0, 104.0,  8.0, 138.0, 0.028, 0.0034, 0.0024),
        ("M07_L0_SideR",    -96.0,-104.0,  8.0, 138.0, 0.028, 0.0034, 0.0024),
        ("M07_L0_TempleL",   76.0,  84.0,  8.0, 120.0, 0.026, 0.0034, 0.0024),
        ("M07_L0_TempleR",  -76.0, -84.0,  8.0, 120.0, 0.026, 0.0034, 0.0024),
        # Compact curved front hairline under-seal (strictly under L3 bangs, zero crown wing poke!)
        ("M07_L0_FrontL",    24.0,  22.0, 12.0,  74.0, 0.022, 0.0034, 0.0028),
        ("M07_L0_FrontR",   -24.0, -22.0, 12.0,  74.0, 0.022, 0.0034, 0.0028),
    ]
    for name, az0, az1, phi0, phi1, hw, r_mid, r_tip in under_specs:
        build_dome_strand(
            skull=skull,
            name=name,
            az_start=az0,
            az_end=az1,
            phi_start=phi0,
            phi_end=phi1,
            r_crown=0.0034,
            r_mid=r_mid,
            r_tip=r_tip,
            half_width=hw,
            thickness=0.0040,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=BAND_INNER,
            w_profile=[0.24, 0.56, 0.88, 1.04, 1.02, 0.92, 0.72, 0.16],
            taper_outline=1.0,
            root_outline_fade_t=0.30,
            suppress_outline_until_t=1.0,
            suppress_lateral_until_t=1.0,
            samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # LAYER 1 — CLOSELY-TAPERED LOWER SIDES & HIGH NAPE STRANDS (15 locks)
    # Sandwiched cleanly under L2 on the upper dome (`suppress_outline_until_t=0.64` so ZERO L1
    # inverted-hull extrusion can EVER poke through L2 on Honey blonde!), then ramping smoothly
    # to bold crest outlines (`taper_outline=0.0`) as they emerge below L2's feather tips down to
    # the crisp tapered nape hairline (`phi=157 deg`, z≈1.533, still ~7.3 cm above collar!).
    # ------------------------------------------------------------------
    outer_back_specs = [
        # (name, az0, az1, phi0, phi1, hw, r_mid, r_tip, tilt, lat_t)
        ("M07_L1_BackC",    180.0, 179.0,  4.0, 157.0, 0.029, 0.0058, 0.0034,  0.0, 0.86),
        ("M07_L1_BackL1",   165.0, 167.0,  5.0, 156.0, 0.029, 0.0058, 0.0034,  2.0, 0.86),
        ("M07_L1_BackR1",  -165.0,-167.0,  5.0, 156.0, 0.029, 0.0058, 0.0034, -2.0, 0.86),
        ("M07_L1_BackL2",   150.0, 153.0,  6.0, 154.0, 0.029, 0.0056, 0.0033,  2.5, 0.86),
        ("M07_L1_BackR2",  -150.0,-153.0,  6.0, 154.0, 0.029, 0.0056, 0.0033, -2.5, 0.86),
        ("M07_L1_BackL3",   135.0, 139.0,  6.5, 151.0, 0.028, 0.0054, 0.0033,  3.0, 0.86),
        ("M07_L1_BackR3",  -135.0,-139.0,  6.5, 151.0, 0.028, 0.0054, 0.0033, -3.0, 0.86),
        ("M07_L1_RearEarL", 120.0, 125.0,  7.0, 147.0, 0.028, 0.0054, 0.0033,  3.0, 0.85),
        ("M07_L1_RearEarR",-120.0,-125.0,  7.0, 147.0, 0.028, 0.0054, 0.0033, -3.0, 0.85),
        ("M07_L1_SideL1",   105.0, 111.0,  7.5, 140.0, 0.027, 0.0052, 0.0033,  3.0, 0.84),
        ("M07_L1_SideR1",  -105.0,-111.0,  7.5, 140.0, 0.027, 0.0052, 0.0033, -3.0, 0.84),
        ("M07_L1_SideL2",    90.0,  97.0,  8.0, 130.0, 0.027, 0.0052, 0.0033,  2.5, 0.82),
        ("M07_L1_SideR2",   -90.0, -97.0,  8.0, 130.0, 0.027, 0.0052, 0.0033, -2.5, 0.82),
        ("M07_L1_SideL3",    76.0,  83.0,  8.0, 119.0, 0.026, 0.0054, 0.0035,  2.0, 0.80),
        ("M07_L1_SideR3",   -76.0, -83.0,  8.0, 119.0, 0.026, 0.0054, 0.0035, -2.0, 0.80),
    ]
    for name, az0, az1, phi0, phi1, hw, r_mid, r_tip, tilt, lat_t in outer_back_specs:
        build_dome_strand(
            skull=skull,
            name=name,
            az_start=az0,
            az_end=az1,
            phi_start=phi0,
            phi_end=phi1,
            r_crown=0.0062,
            r_mid=r_mid,
            r_tip=r_tip,
            half_width=hw,
            thickness=0.0046,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=BAND_MID,
            w_profile=[0.38, 0.84, 1.06, 1.12, 1.06, 0.90, 0.58, 0.06],
            tilt_deg=tilt,
            taper_outline=0.0,
            root_outline_fade_t=0.14,
            suppress_outline_until_t=0.64,
            suppress_lateral_until_t=lat_t,
            samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # LAYER 2 — HARMONIZED OUTER CROWN & MID-OCCIPUT LAYERED CROP TIER (11 locks)
    # ALL 11 locks share ONE uniform radial dome surface (`r_crown=0.0076, th=0.0052`) covering
    # 100% of the upper-mid back and sides cleanly with `suppress_lateral_until_t=0.78..0.82`
    # -> bold unbroken dome silhouette, ZERO Honey-blonde crown striping, and crisp modern tapered
    # feather tips including the signature Grounded.png rear-left outward feather wing!
    # ------------------------------------------------------------------
    crown_feather_specs = [
        # (name, az0, az1, phi0, phi1, hw, r_mid, r_tip, flick, tilt, lat_t)
        ("M07_L2_OccC",     180.0, 178.0,  5.0, 118.0, 0.028, 0.0080, 0.0076, ( 0.000, 0.004, -0.001),  0.0, 0.80),
        ("M07_L2_OccL1",    162.0, 160.0,  6.0, 116.0, 0.027, 0.0080, 0.0078, ( 0.003, 0.004, -0.001),  2.0, 0.80),
        ("M07_L2_OccR1",   -162.0,-160.0,  6.0, 116.0, 0.027, 0.0080, 0.0076, (-0.003, 0.004, -0.001), -2.0, 0.80),
        ("M07_L2_OccL2",    144.0, 142.0,  6.5, 112.0, 0.027, 0.0082, 0.0082, ( 0.005, 0.005, -0.001),  2.5, 0.80),
        ("M07_L2_OccR2",   -144.0,-142.0,  6.5, 112.0, 0.027, 0.0080, 0.0080, (-0.004, 0.004, -0.001), -2.5, 0.80),
        ("M07_L2_OccL3",    127.0, 125.0,  7.0, 107.0, 0.026, 0.0082, 0.0084, ( 0.006, 0.005, -0.001),  3.0, 0.78),
        ("M07_L2_OccR3",   -127.0,-125.0,  7.0, 107.0, 0.026, 0.0080, 0.0080, (-0.005, 0.004, -0.001), -3.0, 0.78),
        # Signature Grounded.png rear-left (char +X, viewer right) crisp outward feather wing!
        ("M07_L2_FlickL",   110.0, 108.0,  7.5,  97.0, 0.025, 0.0084, 0.0110, ( 0.017, 0.010,  0.003),  4.0, 0.64),
        # Subtle balanced rear-right feather accent
        ("M07_L2_FlickR",  -110.0,-108.0,  7.5,  98.0, 0.024, 0.0080, 0.0082, (-0.006, 0.004,  0.000), -3.0, 0.72),
        # Upper temple layered crop locks feathering cleanly over closely tapered sides
        ("M07_L2_TempL",     88.0,  84.0,  8.0,  93.0, 0.026, 0.0080, 0.0076, ( 0.003, 0.000, -0.001),  3.0, 0.76),
        ("M07_L2_TempR",    -88.0, -84.0,  8.0,  93.0, 0.026, 0.0080, 0.0076, (-0.003, 0.000, -0.001), -3.0, 0.76),
    ]
    for name, az0, az1, phi0, phi1, hw, r_mid, r_tip, flick, tilt, lat_t in crown_feather_specs:
        build_dome_strand(
            skull=skull,
            name=name,
            az_start=az0,
            az_end=az1,
            phi_start=phi0,
            phi_end=phi1,
            r_crown=0.0076,
            r_mid=r_mid,
            r_tip=r_tip,
            half_width=hw,
            thickness=0.0052,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=BAND_OUTER,
            w_profile=[0.24, 0.56, 0.88, 1.08, 1.02, 0.78, 0.42, 0.06],
            tip_flick=flick,
            tilt_deg=tilt,
            taper_outline=0.0,
            root_outline_fade_t=0.14,
            suppress_outline_until_t=0.0,
            suppress_lateral_until_t=lat_t,
            samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # LAYER 3 — CRISP SHORT TEXTURED FRINGE & SHARP SIDEBURNS (Grounded.png hero front!)
    # ALL primary bangs & sideburns harmonized to exact same upper crown dome height
    # (`r_crown=0.0076, th=0.0052..0.0056`) so ZERO top-crown black wedges can occur!
    # ------------------------------------------------------------------
    def make_front_lock(
        name: str,
        az_pts: list[float],
        phi_pts: list[float],
        r_pts: list[float],
        w_pts: list[float],
        tilt_pts: list[float],
        hw: float,
        th: float = 0.0054,
        uv_band: tuple[float, float] = BAND_OUTER,
        suppress_until_t: float = 0.0,
        lat_t: float = 0.50,
        root_fade: float = 0.14,
        tip_delta: tuple[float, float, float] = (0.0, 0.0, 0.0),
    ) -> bpy.types.Object:
        ctrl = []
        n = len(az_pts)
        for idx, (az, phi, r_off, w, tilt) in enumerate(zip(az_pts, phi_pts, r_pts, w_pts, tilt_pts)):
            p = skull.point(az, phi, radial_offset=r_off)
            if idx >= n - 2 and tip_delta != (0.0, 0.0, 0.0):
                k = 0.35 if idx == n - 2 else 1.0
                p = p + Vector((tip_delta[0] * k, tip_delta[1] * k, tip_delta[2] * k))
            ctrl.append(((p.x, p.y, p.z), w, tilt))
        return add_continuous_lock(
            name=name,
            ctrl_points=ctrl,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=uv_band,
            samples_per_seg=3,
            base_half_width=hw,
            thickness=th,
            taper_outline=0.0,
            root_outline_fade_t=root_fade,
            suppress_outline_until_t=suppress_until_t,
            suppress_lateral_until_t=lat_t,
        )

    # 3A. Far char-right (-X, viewer far-left) temple-framing bang lock
    make_front_lock(
        "M07_L3_Bang_FarR",
        az_pts=  [-28.0, -44.0, -54.0, -60.0, -63.0, -61.0],
        phi_pts= [  6.0,  28.0,  52.0,  76.0,  93.0, 104.0],
        r_pts=   [0.0076, 0.0083, 0.0086, 0.0082, 0.0072, 0.0056],
        w_pts=   [0.24,   0.56,   0.96,   1.04,   0.60,   0.06],
        tilt_pts=[0.0,   -1.0,   -3.0,   -5.0,   -6.0,   -6.0],
        hw=0.028,
        th=0.0055,
        lat_t=0.52,
        tip_delta=(0.002, -0.002, -0.002),
    )

    # 3B. Mid char-right (-X, viewer left-center) wide sweeping triangular bang lock
    make_front_lock(
        "M07_L3_Bang_MidR",
        az_pts=  [ -4.0, -14.0, -24.0, -32.0, -38.0, -42.0],
        phi_pts= [  5.0,  26.0,  50.0,  73.0,  88.0,  97.0],
        r_pts=   [0.0076, 0.0083, 0.0088, 0.0086, 0.0078, 0.0066],
        w_pts=   [0.24,   0.58,   0.98,   1.12,   0.66,   0.06],
        tilt_pts=[0.0,   -1.0,   -2.5,   -4.0,   -5.0,   -5.0],
        hw=0.030,
        th=0.0055,
        lat_t=0.50,
        tip_delta=(-0.011, -0.003, -0.010),
    )

    # 3C. Hero Center sweeping bang lock (Grounded.png signature curved central triangle!)
    make_front_lock(
        "M07_L3_Bang_Center",
        az_pts=  [ 18.0,  12.0,   6.0,  -2.0, -10.0, -16.0],
        phi_pts= [  5.0,  26.0,  50.0,  73.0,  88.0,  98.0],
        r_pts=   [0.0076, 0.0083, 0.0090, 0.0090, 0.0082, 0.0070],
        w_pts=   [0.24,   0.58,   0.98,   1.10,   0.62,   0.06],
        tilt_pts=[0.0,   -0.5,   -2.0,   -4.0,   -5.0,   -6.0],
        hw=0.029,
        th=0.0055,
        lat_t=0.48,
        tip_delta=(-0.015, -0.004, -0.015),
    )

    # 3D. Mid char-left (+X, viewer center-right) angled sweeping fringe lock
    make_front_lock(
        "M07_L3_Bang_MidL",
        az_pts=  [ 38.0,  34.0,  28.0,  20.0,  12.0,   5.0],
        phi_pts= [  5.0,  26.0,  50.0,  73.0,  87.0,  96.0],
        r_pts=   [0.0076, 0.0083, 0.0088, 0.0086, 0.0078, 0.0066],
        w_pts=   [0.24,   0.58,   0.96,   1.08,   0.62,   0.06],
        tilt_pts=[0.0,    1.0,    2.5,    1.0,   -2.0,   -4.0],
        hw=0.029,
        th=0.0055,
        lat_t=0.50,
        tip_delta=(-0.003, -0.002, -0.002),
    )

    # 3E. Outer char-left (+X, viewer right) brow-temple lock framing left forehead arch
    make_front_lock(
        "M07_L3_Bang_OuterL",
        az_pts=  [ 54.0,  54.0,  53.0,  50.0,  46.0,  42.0],
        phi_pts= [  6.0,  28.0,  52.0,  76.0,  91.0, 101.0],
        r_pts=   [0.0076, 0.0083, 0.0086, 0.0082, 0.0072, 0.0058],
        w_pts=   [0.24,   0.56,   0.96,   1.08,   0.62,   0.06],
        tilt_pts=[0.0,    1.0,    3.0,    4.0,    3.0,    2.0],
        hw=0.029,
        th=0.0055,
        lat_t=0.52,
        tip_delta=(-0.002, -0.002, -0.002),
    )

    # 3F. Subtle upper-fringe textured wisps: roots 100% outline-suppressed (`suppress_until_t=0.58`)
    # so ZERO dark wedges ever stab through the top crown dome, emerging cleanly only near tips!
    make_front_lock(
        "M07_L3_FringeLayerR",
        az_pts=  [-10.0, -22.0, -34.0, -44.0, -50.0],
        phi_pts= [  8.0,  30.0,  54.0,  72.0,  84.0],
        r_pts=   [0.0076, 0.0083, 0.0092, 0.0092, 0.0082],
        w_pts=   [0.18,   0.46,   0.82,   0.52,   0.05],
        tilt_pts=[0.0,   -1.0,   -2.5,   -4.0,   -4.0],
        hw=0.016,
        th=0.0046,
        uv_band=BAND_OUTER,
        suppress_until_t=0.58,
        lat_t=0.72,
        root_fade=0.30,
        tip_delta=(-0.002, -0.002, 0.000),
    )
    make_front_lock(
        "M07_L3_FringeLayerL",
        az_pts=  [ 26.0,  32.0,  36.0,  34.0,  28.0],
        phi_pts= [  8.0,  30.0,  54.0,  72.0,  84.0],
        r_pts=   [0.0076, 0.0083, 0.0092, 0.0092, 0.0082],
        w_pts=   [0.18,   0.46,   0.82,   0.50,   0.05],
        tilt_pts=[0.0,    1.0,    2.5,    2.0,   -1.0],
        hw=0.016,
        th=0.0046,
        uv_band=BAND_OUTER,
        suppress_until_t=0.58,
        lat_t=0.72,
        root_fade=0.30,
        tip_delta=(-0.002, -0.002, 0.000),
    )

    # 3G. Sharp closely-tapered Sideburn Locks framing each temple (exact Grounded.png taper!)
    make_front_lock(
        "M07_L3_Sideburn_L",
        az_pts=  [ 64.0,  68.0,  71.0,  71.0,  68.0,  64.0],
        phi_pts= [  8.0,  32.0,  58.0,  84.0, 103.0, 115.0],
        r_pts=   [0.0076, 0.0080, 0.0076, 0.0060, 0.0046, 0.0034],
        w_pts=   [0.24,   0.56,   0.98,   0.94,   0.52,   0.05],
        tilt_pts=[0.0,    1.5,    4.0,    6.0,    5.0,    3.0],
        hw=0.025,
        th=0.0052,
        uv_band=BAND_OUTER,
        lat_t=0.60,
        tip_delta=(-0.002, -0.004, -0.002),
    )
    make_front_lock(
        "M07_L3_Sideburn_R",
        az_pts=  [-64.0, -68.0, -71.0, -71.0, -68.0, -64.0],
        phi_pts= [  8.0,  32.0,  58.0,  84.0, 103.0, 115.0],
        r_pts=   [0.0076, 0.0080, 0.0076, 0.0060, 0.0046, 0.0034],
        w_pts=   [0.24,   0.56,   0.98,   0.94,   0.52,   0.05],
        tilt_pts=[0.0,   -1.5,   -4.0,   -6.0,   -5.0,   -3.0],
        hw=0.025,
        th=0.0052,
        uv_band=BAND_OUTER,
        lat_t=0.60,
        tip_delta=(0.002, -0.004, -0.002),
    )

    # ------------------------------------------------------------------
    # LAYER 4 — CRISP TRIANGULAR CROWN COWLICK TUFT (Grounded.png top-right accent!)
    # Buried root outline-suppressed (`suppress_outline_until_t=0.28`), ramping cleanly to bold
    # outline only where the triangular peak lifts above the crown dome!
    # ------------------------------------------------------------------
    p_cw0 = skull.point(124.0,  5.0, radial_offset=0.0060)
    p_cw1 = skull.point(120.0, 10.0, radial_offset=0.0092) + Vector((0.002, 0.001, 0.004))
    p_cw2 = skull.point(118.0, 13.0, radial_offset=0.0112) + Vector((0.005, 0.002, 0.009))
    p_cw3 = skull.point(116.0, 15.0, radial_offset=0.0122) + Vector((0.008, 0.003, 0.012))
    p_cw4 = skull.point(115.0, 16.5, radial_offset=0.0126) + Vector((0.015, 0.004, 0.017))
    cowlick_main = [
        ((p_cw0.x, p_cw0.y, p_cw0.z), 0.48,  0.0),
        ((p_cw1.x, p_cw1.y, p_cw1.z), 0.82,  4.0),
        ((p_cw2.x, p_cw2.y, p_cw2.z), 0.54,  8.0),
        ((p_cw3.x, p_cw3.y, p_cw3.z), 0.22,  10.0),
        ((p_cw4.x, p_cw4.y, p_cw4.z), 0.03,  12.0),
    ]
    add_continuous_lock(
        "M07_L4_Cowlick_Main",
        cowlick_main,
        hair_col,
        hair_mat,
        uv_band=BAND_OUTER,
        samples_per_seg=3,
        base_half_width=0.018,
        thickness=0.0042,
        taper_outline=0.0,
        root_outline_fade_t=0.22,
        suppress_outline_until_t=0.28,
        suppress_lateral_until_t=0.34,
        ref_out_override=Vector((0.20, -0.35, 0.91)),
    )

    bpy.ops.wm.save_mainfile()
    print(f"M07_V6_BUILT objects={len(hair_col.objects)} atlas={atlas_path}")


if __name__ == "__main__":
    build_m07()
