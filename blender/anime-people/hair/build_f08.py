"""Author Phase 1 hairstyle F08 (Princess fringe — v6 F01 v9.2 continuous anime sculpt standard).

Target reference: `Long Hair With Bangs - Cerulean.png`
- Sleek, graceful hime-cut long straight hair with airy, wispy varied-width princess bangs
  (mixing sleek softly-chiseled horizontal princess fringe panels with delicate tapered wispy
  sub-strands, fine forehead slits, and an organic off-center airy V-gap), framed by layered
  cheek-to-collarbone hime side locks and parallel multi-strand long back hair.
- Single unified smooth rounded crown dome across front, 3/4, side, and back profiles (every
  crown spine point thickness-compensated onto one ellipsoid dome — zero twin root bumps or
  flat/creased crown dip).
- Zero Honey-blonde back-crown/mid-back vertical outline striping: all 11 outer back/side strands
  harmonized to one flush outer radial tier, with `OutlineTaper=1.0` (`v_blender=0.0`) on tucked
  side-bevel quads (`k=0,3`) above `s=0.78`, on all ribbon undersides (`k>=4`), on `InnerScalpCore`,
  on `CrownSeal`, and on sandwiched inner layers (`L0..L5` above `s=0.78`, `TempleBridge` above
  `s=0.72`). Non-overlapping outer crest faces (`k=1,2`), lower hem tips (`s>0.78`), hime locks,
  and bangs carry full bold `taper_outline=0.0` outlines.
- High-starting smooth analytic shoulder/sweater clearance (`z = 1.48 -> 1.20`) so long back hair
  and hime side locks clear `burgundy-sand` sleeves/shoulders cleanly during `Medium walk`.

Run via:
  npm run blender:exec -- blender/anime-people/hair/F08.blend --script blender/anime-people/hair/build_f08.py
"""

from __future__ import annotations

import math
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "F08_hair_atlas.png"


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


def generate_f08_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas tailored for sleek F08 Princess fringe.

    Bands (left to right in U):
      [0.00, 0.16): Inner scalp core (deep root shadow, subtle crown part shading)
      [0.16, 0.37): Inner under-cascade seam-seal strands (Layers 0..2)
      [0.37, 0.58): Mid fill & bridge strands (Layers 3..5)
      [0.58, 0.80): Outer long back & hime side strands (Layers 6..8) — unified top-to-bottom silk sheen
      [0.80, 1.00]: Princess fringe bangs (Layer 9) — crisp Genshin-style forehead highlight & ink hem
    """
    pixels = [0.0] * (size * size * 4)

    b0_end = int(size * 0.16)
    b1_end = int(size * 0.37)
    b2_end = int(size * 0.58)
    b3_end = int(size * 0.80)

    def eval_long_strand(
        u_local: float,
        v_top: float,
        base_tone: float,
        halo_amp: float,
        edge_ink_strength: float,
        border_width: float,
        inner_line_strength: float,
        curve_dir: float,
    ) -> float:
        root_ao = (1.0 - smoothstep(0.0, 0.08, v_top)) * 0.10
        tip_grad = smoothstep(0.84, 1.0, v_top) * 0.055
        tone = base_tone - root_ao - tip_grad

        # Sleek longitudinal sub-strand ribbing (consistent silk sheen top-to-bottom)
        sub_rib = 0.030 * math.cos((u_local - 0.5) * math.pi * 6.0 + curve_dir * 0.35 * math.sin(v_top * math.pi * 1.2))
        tone += sub_rib

        # Upper crown angel-ring + silky mid & lower sheen bands (no flat muddy lower half)
        halo_u_mask = 1.0 - smoothstep(0.28, 0.47, abs(u_local - 0.50))
        halo_crown = math.exp(-(((v_top - (0.20 + 0.010 * math.sin((u_local - 0.5) * math.pi * 2.0))) / 0.042) ** 2))
        halo_mid = math.exp(-(((v_top - (0.54 + 0.012 * math.cos((u_local - 0.5) * math.pi * 2.0))) / 0.068) ** 2)) * 0.68
        halo_lower = math.exp(-(((v_top - (0.78 + 0.010 * math.sin((u_local - 0.5) * math.pi * 2.0))) / 0.062) ** 2)) * 0.52
        tone += halo_amp * (halo_crown + halo_mid + halo_lower) * halo_u_mask

        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.025, 0.16, edge_dist)) * 0.068

        # Continuous anime ink border from below crown convergence to tip
        root_ink_fade = smoothstep(0.08, 0.18, v_top)
        bw = border_width * (1.0 - 0.14 * smoothstep(0.86, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.48, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

        # Two sleek gently curving interior flow lines running continuously top to bottom
        ink = edge_ink
        for u0, amp, freq, phase, lw0, str_mult in (
            (0.36, 0.024, 1.2, 0.25, 0.0080, 1.00),
            (0.66, 0.022, 1.3, 1.40, 0.0070, 0.78),
        ):
            if 0.08 <= v_top <= 0.94:
                t_seg = (v_top - 0.08) / 0.86
                u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                d_line = abs(u_local - u_curve)
                lw = lw0 * (1.0 - 0.25 * smoothstep(0.76, 1.0, t_seg))
                taper = smoothstep(0.0, 0.12, t_seg) * (1.0 - smoothstep(0.86, 1.0, t_seg))
                halo_break = 1.0 - 0.55 * halo_crown
                ink = max(
                    ink,
                    (1.0 - smoothstep(lw * 0.38, lw * 1.15, d_line))
                    * inner_line_strength
                    * str_mult
                    * taper
                    * halo_break,
                )

        if v_top > 0.958:
            ink = max(ink, smoothstep(0.958, 0.994, v_top) * 0.80)

        return tone * (1.0 - ink) + 0.048 * ink

    def eval_bang_strand(u_local: float, v_top: float) -> float:
        """Crisp cel-shaded princess fringe bang with signature Genshin forehead highlight & ink hem."""
        root_ao = (1.0 - smoothstep(0.0, 0.16, v_top)) * 0.085
        tip_ao = smoothstep(0.82, 1.0, v_top) * 0.038
        tone = 0.72 - root_ao - tip_ao

        sub_rib = 0.022 * math.cos((u_local - 0.5) * math.pi * 4.0)
        tone += sub_rib

        # Iconic anime horizontal specular gleam across mid-forehead (v_top ~ 0.50..0.60)
        halo_u = 1.0 - smoothstep(0.18, 0.44, abs(u_local - 0.50))
        v_wave = 0.55 + 0.012 * math.sin((u_local - 0.5) * math.pi * 2.4)
        halo_main = math.exp(-(((v_top - v_wave) / 0.052) ** 2))
        halo_core = smoothstep(0.42, 0.80, halo_main) * 0.16 + halo_main * 0.12
        halo_top = math.exp(-(((v_top - 0.24) / 0.065) ** 2)) * 0.055
        tone += (halo_core + halo_top) * halo_u

        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.03, 0.16, edge_dist)) * 0.058

        root_ink_fade = smoothstep(0.16, 0.30, v_top)
        bw = 0.025 * (1.0 - 0.10 * smoothstep(0.88, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.46, bw * 1.15, edge_dist)) * 0.88 * root_ink_fade

        ink = edge_ink
        for u0, lw0, str_m in ((0.38, 0.0072, 0.34), (0.64, 0.0068, 0.28)):
            if 0.30 <= v_top <= 0.94:
                t_seg = (v_top - 0.30) / 0.64
                u_line = u0 + 0.010 * math.sin(t_seg * math.pi * 1.0)
                d_line = abs(u_local - u_line)
                lw = lw0 * (1.0 - 0.18 * smoothstep(0.75, 1.0, t_seg))
                taper = smoothstep(0.0, 0.16, t_seg) * (1.0 - smoothstep(0.88, 1.0, t_seg))
                halo_break = 1.0 - 0.80 * halo_main
                ink = max(ink, (1.0 - smoothstep(lw * 0.40, lw * 1.15, d_line)) * str_m * taper * halo_break)

        if v_top > 0.948:
            ink = max(ink, smoothstep(0.948, 0.992, v_top) * 0.88)

        return tone * (1.0 - ink) + 0.048 * ink

    for py in range(size):
        v_bl = (py + 0.5) / size
        v_top = 1.0 - v_bl
        row_off = py * size * 4

        for px in range(size):
            if px < b0_end:
                u0 = (px + 0.5) / max(1, b0_end)
                part_crease = 0.13 * math.exp(-(((u0 - 0.50) / 0.09) ** 2)) * (1.0 - smoothstep(0.20, 0.55, v_top))
                final_tone = 0.60 - 0.07 * v_top - part_crease
            elif px < b1_end:
                u_l = (px - b0_end + 0.5) / max(1, b1_end - b0_end)
                final_tone = eval_long_strand(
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
                final_tone = eval_long_strand(
                    u_l, v_top,
                    base_tone=0.69,
                    halo_amp=0.19,
                    edge_ink_strength=0.76,
                    border_width=0.021,
                    inner_line_strength=0.46,
                    curve_dir=-1.0,
                )
            elif px < b3_end:
                u_l = (px - b2_end + 0.5) / max(1, b3_end - b2_end)
                final_tone = eval_long_strand(
                    u_l, v_top,
                    base_tone=0.72,
                    halo_amp=0.22,
                    edge_ink_strength=0.88,
                    border_width=0.023,
                    inner_line_strength=0.54,
                    curve_dir=1.0,
                )
            else:
                u_l = (px - b3_end + 0.5) / max(1, size - b3_end)
                final_tone = eval_bang_strand(u_l, v_top)

            r, g, b, a = tone_to_srgb_hair(final_tone)
            idx = row_off + px * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

    old_img = bpy.data.images.get("F08_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("F08_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


def enforce_torso_shoulder_clearance(p: Vector, is_front_lock: bool = False) -> Vector:
    """High-starting smooth shoulder/sweater clearance (z=1.48->1.20) for zero burgundy-sand clipping."""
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
            max_front_y = -0.068 - 0.032 * t_drop
            if abs(out.x) < 0.165 and out.y > max_front_y:
                out.y = max_front_y
            if 1.18 <= out.z <= 1.35 and 0.095 <= abs(out.x) <= 0.180 and out.y > -0.078:
                out.y = min(out.y, -0.078)

    return out


def crown_surface_z(x: float, y: float, apex_z: float = 1.6505) -> float:
    """Canonical smooth rounded anime crown ellipsoid outer surface height at (x, y).

    Sits ~5-6.5 mm cleanly above MannequinBody's measured scalp dome (apex 1.6440, x=0.06: 1.6307,
    x=0.08: 1.6173, x=0.10: 1.5906) so ZERO scalp poke-through or twin root bumps can occur.
    """
    r2 = (x / 0.119) ** 2 + ((y - 0.002) / 0.120) ** 2
    cos_p = math.sqrt(max(0.02, 1.0 - min(0.96, r2)))
    return (apex_z - 0.118) + 0.118 * cos_p


def crown_spine_z(x: float, y: float, thickness: float, r_val: float = 1.0, apex_z: float = 1.6505) -> float:
    """Spine z seated cleanly below `crown_surface_z` so the outer crest lies EXACTLY on one smooth dome."""
    r2 = (x / 0.119) ** 2 + ((y - 0.002) / 0.120) ** 2
    cos_p = math.sqrt(max(0.02, 1.0 - min(0.96, r2)))
    eff_th = thickness * (0.28 + 0.72 * min(1.12, r_val))
    return (apex_z - 0.118) + 0.118 * cos_p - eff_th * cos_p


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact skull-hugging inner core (`OutlineTaper = 1.0`, stopping high above forehead bang gaps)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 28
    segs_v = 10
    cx, cy = 0.0, 0.002
    crown_z = 1.6455

    grid = []
    for iv in range(segs_v + 1):
        t = iv / segs_v
        row = []
        for iu in range(segs_u + 1):
            u_c = iu / segs_u
            ang_front = (u_c - 0.5) * 2.0 * math.pi
            az = ang_front % (2.0 * math.pi)
            abs_front = abs(ang_front)
            back_w = smoothstep(math.radians(38.0), math.radians(86.0), abs_front)

            max_phi = math.radians(34.0) * (1.0 - back_w) + math.radians(102.0) * back_w
            phi = t * max_phi
            r_skull = 0.109 * math.sin(phi)
            z = crown_z - 0.109 * (1.0 - math.cos(phi)) - 0.042 * (t ** 2.2) * back_w

            x = cx + math.sin(az) * r_skull * 0.96
            y = cy - math.cos(az) * r_skull * 0.975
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
    mesh = bpy.data.meshes.new("F08_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("F08_InnerScalpCore", mesh)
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
    uv_band: tuple[float, float] = (0.585, 0.795),
    samples_per_seg: int = 3,
    base_half_width: float = 0.028,
    thickness: float = 0.0052,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.18,
    suppress_outline_until_t: float = 0.0,
    suppress_side_edge_outline_until_t: float = 0.0,
    head_center_xy: tuple[float, float] = (0.0, 0.004),
    tip_thin_mult: float = 1.0,
    flat_profile: bool = False,
    crown_clamp_offset: float = 0.0,
) -> bpy.types.Object:
    """Build a solid, finely detailed, twist-free continuous crown-to-tip anime hair strand.

    When `suppress_side_edge_outline_until_t > 0`, tucked outer-edge bevel faces (`k=0` and `k=3`)
    suppress inverted-hull extrusion (`uv1.y = 1.0` / `v_blender = 0.0`) above that `t`, preventing
    adjacent overlapping back/crown strands from stabbing dark vertical outline bars through their
    neighbors in light dyes (Honey blonde / Ash brown), while keeping full bold outlines on the
    non-overlapping outer crest (`k=1,2`) and separated lower tips!
    """
    pts_in = [Vector(p[0]) for p in ctrl_points]
    rads_in = [float(p[1]) for p in ctrl_points]
    tilts_in = [float(p[2]) for p in ctrl_points]

    sampled = eval_catmull_rom(pts_in, samples_per_seg)
    m = len(sampled)

    if flat_profile:
        prof = [
            (-1.00, -0.08, 0.00),
            (-0.55,  0.66, 0.22),
            ( 0.00,  0.90, 0.50),
            ( 0.55,  0.66, 0.78),
            ( 1.00, -0.08, 1.00),
            ( 0.00, -0.34, 0.50),
        ]
    else:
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
        tip_t = smoothstep(0.76, 1.0, t_along)
        th_scale = (1.0 - tip_t) + tip_thin_mult * tip_t
        th = thickness * (0.28 + 0.72 * min(1.12, r_val)) * th_scale

        ring = []
        dome_wrap = smoothstep(1.51, 1.62, co.z)
        dome_center = Vector((0.0, 0.002, 1.5325))
        rx_c = 0.1195 + crown_clamp_offset
        ry_c_back = 0.1215 + crown_clamp_offset
        ry_c_front = 0.1235 + crown_clamp_offset
        rz_c = 0.1180 + crown_clamp_offset
        for px, py, _ua in prof:
            d_lat = px * w
            sag = (d_lat * d_lat) / (2.0 * 0.118) * dome_wrap
            v_co = co + x_ax * d_lat + out_ax * (py * th - sag)
            # Smooth radial ellipsoid clamp across the upper crown (z > 1.545) so wide inner
            # sheets (BackC, CrownSeal, Mid) and root edges NEVER protrude above the smooth dome!
            if v_co.z > 1.545:
                cw = smoothstep(1.545, 1.625, v_co.z)
                ry_c = ry_c_front if v_co.y < 0.0 else ry_c_back
                dx = (v_co.x - dome_center.x) / rx_c
                dy = (v_co.y - dome_center.y) / ry_c
                dz = (v_co.z - dome_center.z) / rz_c
                ell = math.sqrt(dx * dx + dy * dy + dz * dz)
                if ell > 1.0:
                    inv = 1.0 / ell
                    v_clamped = Vector((
                        dome_center.x + (v_co.x - dome_center.x) * inv,
                        dome_center.y + (v_co.y - dome_center.y) * inv,
                        dome_center.z + (v_co.z - dome_center.z) * inv,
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
        tip_fade = smoothstep(0.92, 1.0, t_v) * 0.34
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


def cascade_lock_point(
    az_deg: float,
    s: float,
    layer_idx: float,
    z_bottom: float,
    thickness: float,
    r_val: float,
    az_drift_deg: float = 0.0,
    wave_az_deg: float = 0.0,
    wave_rad: float = 0.0,
    wave_phase: float = 0.0,
    part_y_root: float = 0.015,
    extra_flare: float = 0.0,
) -> Vector:
    """Evaluate a sleek, straight-graceful, kink-free crown-to-tip spine point seated on ONE smooth dome."""
    cx, cy = 0.0, 0.004

    # Harmonized flush radial offset: outer layer sits cleanly on ONE unified dome (no L6-under-L7 tucking!)
    layer_crown_off = layer_idx * 0.00055
    layer_fall_off = layer_idx * 0.00085
    layer_r = layer_crown_off * (1.0 - smoothstep(0.30, 0.78, s)) + layer_fall_off * smoothstep(0.30, 0.78, s)

    fall_k = smoothstep(0.24, 1.0, s)
    shared_sway = 0.9 * math.sin(fall_k * math.pi * 1.4 - 0.25) * smoothstep(0.30, 0.96, s)
    az_cur_deg = (
        az_deg
        + az_drift_deg * smoothstep(0.10, 0.92, s)
        + shared_sway
        + wave_az_deg * math.sin(fall_k * math.pi * 1.6 + wave_phase) * smoothstep(0.28, 0.96, s)
    )
    az = math.radians(az_cur_deg)

    # Outer dome target surface: smooth sphere-ellipsoid centered at (0, 0.002, 1.5325),
    # apex at 1.6505 for outer layer 6 (sits cleanly 5-6.5 mm above MannequinBody scalp!).
    apex_z = 1.6472 + layer_idx * 0.00055
    eff_th = thickness * (0.28 + 0.72 * min(1.12, r_val))

    if s <= 0.36:
        u = s / 0.36
        phi = u * math.radians(80.0)
        r_surf = (0.1155 + layer_r)
        r_spine = r_surf - eff_th
        z_dome = (apex_z - 0.118) + (0.118 - eff_th) * math.cos(phi)
        r_xy = r_spine * math.sin(phi)

        root_blend = smoothstep(0.0, 0.30, u)
        x_dome = cx + math.sin(az) * r_xy * 0.975
        y_dome = 0.002 - math.cos(az) * r_xy * 0.995

        x = x_dome * root_blend
        y = part_y_root * (1.0 - root_blend) + y_dome * root_blend
        # Seat root ON the curved dome at (0, part_y_root) so rear strands never create a flat shelf!
        z_root_spine = crown_spine_z(0.0, part_y_root, thickness=thickness, r_val=r_val, apex_z=apex_z)
        z = z_root_spine * (1.0 - root_blend) + z_dome * root_blend
        return Vector((x, y, z))

    u_fall = (s - 0.36) / 0.64
    phi_j = math.radians(80.0)
    r_surf = (0.1155 + layer_r)
    r_join = (r_surf - eff_th) * math.sin(phi_j)
    z_join = (apex_z - 0.118) + (0.118 - eff_th) * math.cos(phi_j)

    z = z_join * (1.0 - u_fall) + z_bottom * u_fall

    shoulder_glide = 0.016 * smoothstep(0.02, 0.72, u_fall)
    s_wave_r = wave_rad * math.sin(u_fall * math.pi * 1.6 + wave_phase * 0.35) * smoothstep(0.20, 0.94, u_fall)
    soft_hem_bloom = (0.005 + extra_flare * 0.35) * (u_fall ** 1.85)
    tip_tuck = -0.006 * smoothstep(0.78, 1.0, u_fall)

    # Let adjacent locks turn together at the shoulder, then fan out in groups.
    turn = smoothstep(0.30, 0.95, u_fall)
    r = r_join + shoulder_glide + s_wave_r + soft_hem_bloom + tip_tuck
    r += 0.004 * math.sin(2.5 * math.pi * u_fall + 0.4 * wave_phase) * turn
    z += 0.006 * math.sin(4.0 * az + 0.7 * wave_phase) * turn
    x = cx + math.sin(az) * r * (1.00 + 0.05 * (u_fall ** 1.5))
    y = cy - math.cos(az) * r * 0.99

    p = Vector((x, y, z))
    return enforce_torso_shoulder_clearance(p, is_front_lock=False)


def build_cascade_lock(
    name: str,
    az_deg: float,
    layer_idx: float,
    z_bottom: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.026,
    thickness: float = 0.0050,
    az_drift_deg: float = 0.0,
    wave_az_deg: float = 1.4,
    wave_rad: float = 0.0022,
    wave_phase: float = 0.0,
    part_y_root: float = 0.015,
    extra_flare: float = 0.0,
    is_outer_trunk: bool = False,
    samples_per_seg: int = 3,
) -> bpy.types.Object:
    """Create one continuous flush crown-to-tip parallel sleek hair strand."""
    s_stops = [0.00, 0.05, 0.13, 0.24, 0.36, 0.52, 0.68, 0.84, 0.94, 1.00]
    if is_outer_trunk:
        # Slimmer upper-crown root fan so adjacent outer crest faces (k=1,2) NEVER overlap neighbors!
        w_profile = [0.24, 0.44, 0.66, 0.86, 0.98, 1.02, 0.96, 0.82, 0.48, 0.08]
    else:
        w_profile = [0.24, 0.48, 0.74, 0.92, 1.02, 1.04, 0.96, 0.82, 0.48, 0.08]

    tilt_base = 1.2 if az_deg < 180.0 else (-1.2 if az_deg > 180.0 else 0.0)
    tilts = [0.0, tilt_base * 0.3, tilt_base * 0.7, tilt_base, tilt_base, tilt_base * 0.8, tilt_base * 0.5, tilt_base * 0.5, tilt_base * 0.6, tilt_base]

    ctrl = []
    for s, w, tilt in zip(s_stops, w_profile, tilts):
        p = cascade_lock_point(
            az_deg=az_deg,
            s=s,
            layer_idx=layer_idx,
            z_bottom=z_bottom,
            thickness=thickness,
            r_val=w,
            az_drift_deg=az_drift_deg,
            wave_az_deg=wave_az_deg,
            wave_rad=wave_rad,
            wave_phase=wave_phase,
            part_y_root=part_y_root,
            extra_flare=extra_flare,
        )
        ctrl.append(((p.x, p.y, p.z), w, tilt))

    if is_outer_trunk:
        # Central outward crest (k=1,2) draws clean silhouette outlines; tucked side bevels (k=0,3)
        # suppress inverted-hull extrusion above s=0.78 so ZERO dark vertical striping appears in
        # Honey blonde / Ash brown across the back cascade!
        suppress_t = 0.0
        side_edge_sup = 0.78
        eff_taper = 0.0
        root_fade = 0.22
    else:
        suppress_t = 0.78
        side_edge_sup = 0.78
        eff_taper = 0.05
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
        suppress_side_edge_outline_until_t=side_edge_sup,
        crown_clamp_offset=0.0 if is_outer_trunk else -0.0025,
    )


def forehead_flush_point(x: float, z: float, clearance: float = 0.0052) -> Vector:
    """Compute a physically grounded point sitting `clearance` meters outside the woman forehead dome.

    Fitted directly to canonical `MannequinBody` woman head measurements:
      z=1.630: y=-0.0591, z=1.610: y=-0.0912, z=1.590: y=-0.1013,
      z=1.570: y=-0.1123, z=1.550: y=-0.1160, z=1.530: y=-0.1180, z=1.510: y=-0.1165.
    """
    cos_phi = clamp01((z - 1.530) / 0.113)
    sin_phi = math.sqrt(max(0.0, 1.0 - cos_phi * cos_phi))
    brow_bump = 0.0042 * math.exp(-(((z - 1.608) / 0.020) ** 2))
    lower_tuck = -0.0020 * smoothstep(1.535, 1.495, z)
    ry = 0.1215 * sin_phi + brow_bump + lower_tuck + clearance
    rx = max(0.032, 0.106 * (0.28 + 0.72 * sin_phi) + clearance * 0.85)
    u = min(0.95, abs(x) / max(1e-4, rx))
    y = 0.004 - ry * math.sqrt(max(0.0, 1.0 - u * u))
    return Vector((x, y, z))


def build_bang_lock(
    name: str,
    x_root: float,
    x_mid: float,
    x_tip: float,
    z_tip: float,
    half_width: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    clearance: float = 0.0052,
    thickness: float = 0.0032,
    tip_flare_y: float = -0.0008,
    w_tip: float = 0.08,
    w_shoulder: float = 0.90,
    chiseled_tip: bool = False,
    tilt_deg: float = 0.0,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.28,
    suppress_outline_until_t: float = 0.0,
    suppress_side_edge_outline_until_t: float = 0.42,
    root_y: float = -0.014,
    samples_per_seg: int = 3,
) -> bpy.types.Object:
    """Build one sleek, feather-light continuous crown-to-brow princess bang strand on the smooth crown dome."""
    drop_fracs = [0.00, 0.08, 0.20, 0.36, 0.54, 0.72, 0.87, 0.96, 1.00]
    if chiseled_tip:
        w_stops = [0.22, 0.44, 0.68, 0.88, 0.98, 1.00, w_shoulder, max(w_tip + 0.08, w_shoulder * 0.88), w_tip]
        tip_thin = 0.24
    else:
        w_stops = [0.22, 0.44, 0.68, 0.90, 1.00, 0.96, w_shoulder, max(w_tip + 0.14, w_shoulder * 0.54), w_tip]
        tip_thin = 0.34

    z_root = crown_spine_z(x_root, root_y, thickness=thickness, r_val=w_stops[0])
    span = max(0.035, z_root - z_tip)

    ctrl = []
    for idx, (df, w_val) in enumerate(zip(drop_fracs, w_stops)):
        z_val = z_root - span * df
        if idx == 0:
            pt = Vector((x_root, root_y, z_root))
        else:
            a = df
            x_cur = ((1.0 - a) ** 2) * x_root + 2.0 * (1.0 - a) * a * x_mid + (a ** 2) * x_tip
            extra_c = clearance + 0.0010 * smoothstep(0.55, 0.98, df)
            pt = forehead_flush_point(x_cur, z_val, clearance=extra_c)
            if df < 0.30:
                k_top = smoothstep(0.0, 0.30, df)
                z_d = crown_spine_z(x_cur, pt.y, thickness=thickness, r_val=w_val)
                pt.z = z_d * (1.0 - k_top) + pt.z * k_top
            if df > 0.75:
                pt.y += tip_flare_y * smoothstep(0.75, 1.0, df)
        ctrl.append(((pt.x, pt.y, pt.z), w_val, tilt_deg * smoothstep(0.18, 0.85, df)))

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
        suppress_side_edge_outline_until_t=suppress_side_edge_outline_until_t,
        tip_thin_mult=tip_thin,
        flat_profile=True,
        crown_clamp_offset=-0.0030 if suppress_outline_until_t >= 0.99 else 0.0,
    )


def build_f08() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_f08_ink_atlas(ATLAS_PATH, size=2048)

    import sys
    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_INNER = (0.165, 0.365)
    BAND_MID   = (0.375, 0.575)
    BAND_OUTER = (0.585, 0.795)
    BAND_BANG  = (0.805, 0.995)

    # ------------------------------------------------------------------
    # 0. COMPACT HIDDEN INNER SCALP CORE (OutlineTaper = 1.0)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # LAYERS 0..2 — FLUSH UNDER-CASCADE SEAM-SEAL (7 wide continuous crown-to-hem locks)
    # ------------------------------------------------------------------
    inner_specs = [
        ("F08_L0_BackC",   180.0, 0.0, 1.158, 0.064,  0.0,  1.2, 0.0020, 0.3,  0.036),
        ("F08_L1_BackL1",  152.0, 1.0, 1.162, 0.060, -0.5, -1.4, 0.0020, 0.7,  0.030),
        ("F08_L1_BackR1",  208.0, 1.0, 1.162, 0.060,  0.5,  1.4, 0.0020, 1.1,  0.030),
        ("F08_L2_BackL2",  126.0, 2.0, 1.168, 0.056,  1.5, -1.5, 0.0022, 1.4,  0.018),
        ("F08_L2_BackR2",  234.0, 2.0, 1.168, 0.056, -1.5,  1.5, 0.0022, 1.8,  0.018),
        ("F08_L2_SideL",   104.0, 2.0, 1.182, 0.048,  3.5, -1.4, 0.0022, 0.6,  0.002),
        ("F08_L2_SideR",   256.0, 2.0, 1.182, 0.048, -3.5,  1.4, 0.0022, 1.0,  0.002),
    ]
    for name, az, lyr, zb, hw, drift, waz, wr, ph, py_root in inner_specs:
        build_cascade_lock(
            name=name, az_deg=az, layer_idx=lyr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0046,
            az_drift_deg=drift, wave_az_deg=waz, wave_rad=wr, wave_phase=ph,
            part_y_root=py_root, extra_flare=0.0, is_outer_trunk=False,
            samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # LAYERS 3..5 — FLUSH MID-STRAND FILL (6 continuous parallel locks)
    # ------------------------------------------------------------------
    mid_specs = [
        ("F08_L3_MidL1",   166.0, 3.0, 1.164, 0.044, -0.5,  1.4, 0.0022, 0.5,  0.032),
        ("F08_L3_MidR1",   194.0, 3.0, 1.164, 0.044,  0.5, -1.4, 0.0022, 0.9,  0.032),
        ("F08_L4_MidL2",   138.0, 4.0, 1.170, 0.042,  1.0, -1.5, 0.0024, 1.2,  0.018),
        ("F08_L4_MidR2",   222.0, 4.0, 1.170, 0.042, -1.0,  1.5, 0.0024, 1.6,  0.018),
        ("F08_L5_SideL",   112.0, 4.5, 1.184, 0.038,  3.0, -1.4, 0.0024, 0.8, -0.002),
        ("F08_L5_SideR",   248.0, 4.5, 1.184, 0.038, -3.0,  1.4, 0.0024, 1.2, -0.002),
    ]
    for name, az, lyr, zb, hw, drift, waz, wr, ph, py_root in mid_specs:
        build_cascade_lock(
            name=name, az_deg=az, layer_idx=lyr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_MID,
            half_width=hw, thickness=0.0048,
            az_drift_deg=drift, wave_az_deg=waz, wave_rad=wr, wave_phase=ph,
            part_y_root=py_root, extra_flare=0.001, is_outer_trunk=False,
            samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # LAYERS 6 — HARMONIZED PARALLEL OUTER SLEEK BACK/SIDE STRANDS (11 cohesive strands)
    # ALL 11 outer back/side strands share ONE unified radial tier (`layer_idx=6.0`) with
    # non-overlapping `k=1,2` outer crests and suppressed `k=0,3` side bevels above s=0.78
    # -> ZERO vertical dark outline striping in Honey blonde / Ash brown!
    # ------------------------------------------------------------------
    outer_specs = [
        ("F08_L6_StrandC",   180.0, 6.0, 1.160, 0.027,  0.2,  1.4, 0.0022, 0.6,  0.032),
        ("F08_L6_StrandL1",  162.0, 6.0, 1.163, 0.026, -0.3, -1.4, 0.0022, 0.9,  0.026),
        ("F08_L6_StrandR1",  198.0, 6.0, 1.163, 0.026,  0.3,  1.4, 0.0022, 1.2,  0.026),
        ("F08_L6_StrandL2",  144.0, 6.0, 1.168, 0.025,  0.5, -1.6, 0.0024, 1.5,  0.018),
        ("F08_L6_StrandR2",  216.0, 6.0, 1.168, 0.025, -0.5,  1.6, 0.0024, 1.8,  0.018),
        ("F08_L7_StrandL3",  126.0, 6.0, 1.175, 0.025,  1.5, -1.6, 0.0024, 2.0,  0.008),
        ("F08_L7_StrandR3",  234.0, 6.0, 1.175, 0.025, -1.5,  1.6, 0.0024, 2.3,  0.008),
        ("F08_L7_SideL1",    110.0, 6.0, 1.184, 0.024,  2.8, -1.5, 0.0024, 0.4, -0.004),
        ("F08_L7_SideR1",    250.0, 6.0, 1.184, 0.024, -2.8,  1.5, 0.0024, 0.7, -0.004),
        ("F08_L7_SideL2",     93.0, 6.0, 1.196, 0.026,  4.8, -1.4, 0.0024, 1.0, -0.014),
        ("F08_L7_SideR2",    267.0, 6.0, 1.196, 0.026, -4.8,  1.4, 0.0024, 1.3, -0.014),
    ]
    for name, az, lyr, zb, hw, drift, waz, wr, ph, py_root in outer_specs:
        build_cascade_lock(
            name=name, az_deg=az, layer_idx=lyr, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_OUTER,
            half_width=hw, thickness=0.0050,
            az_drift_deg=drift, wave_az_deg=waz, wave_rad=wr, wave_phase=ph,
            part_y_root=py_root, extra_flare=0.0015, is_outer_trunk=True,
            samples_per_seg=3,
        )

    # ------------------------------------------------------------------
    # LAYER 8 — SLEEK LAYERED HIME-CUT CHEEK & COLLARBONE SIDE LOCKS (6 strands, 3 per side)
    # Upper crown control points are seated EXACTLY on `crown_spine_z` so the top silhouette
    # forms ONE unbroken rounded anime dome arc with ZERO twin root bumps!
    # ------------------------------------------------------------------
    def clear_front(
        pts: list[tuple[tuple[float, float, float], float, float]]
    ) -> list[tuple[tuple[float, float, float], float, float]]:
        out = []
        for (x, y, z), r, tilt in pts:
            p = enforce_torso_shoulder_clearance(Vector((x, y, z)), is_front_lock=True)
            out.append(((p.x, p.y, p.z), r, tilt))
        return out

    # 8A. Outer sleek hime side lock — dome-seated roots + sleek collarbone-length taper
    th_ho = 0.0052
    hime_outer_l = clear_front([
        ((0.006, -0.012, crown_spine_z(0.006, -0.012, th_ho, 0.22)), 0.22,  0.0),
        ((0.040, -0.024, crown_spine_z(0.040, -0.024, th_ho, 0.78)), 0.78,  2.0),
        ((0.072, -0.036, crown_spine_z(0.072, -0.036, th_ho, 0.98)), 0.98,  3.0),
        ((0.097, -0.044, 1.565), 1.02,  3.0),
        ((0.109, -0.048, 1.498), 0.96,  2.0),
        ((0.108, -0.058, 1.424), 0.86, -2.0),
        ((0.100, -0.074, 1.356), 0.68, -5.0),
        ((0.090, -0.086, 1.306), 0.36, -6.0),
        ((0.082, -0.088, 1.280), 0.05, -8.0),
    ])
    hime_outer_r = clear_front([
        ((-0.006, -0.012, crown_spine_z(-0.006, -0.012, th_ho, 0.22)), 0.22,  0.0),
        ((-0.040, -0.024, crown_spine_z(-0.040, -0.024, th_ho, 0.78)), 0.78, -2.0),
        ((-0.072, -0.036, crown_spine_z(-0.072, -0.036, th_ho, 0.98)), 0.98, -3.0),
        ((-0.097, -0.044, 1.565), 1.02, -3.0),
        ((-0.109, -0.048, 1.498), 0.96, -2.0),
        ((-0.108, -0.058, 1.424), 0.86,  2.0),
        ((-0.100, -0.074, 1.356), 0.68,  5.0),
        ((-0.092, -0.086, 1.308), 0.38,  6.0),
        ((-0.084, -0.088, 1.284), 0.05,  8.0),
    ])
    add_continuous_lock(
        "F08_L8_HimeOuter_L", hime_outer_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.022, thickness=th_ho,
        taper_outline=0.0, root_outline_fade_t=0.24, suppress_side_edge_outline_until_t=0.38,
    )
    add_continuous_lock(
        "F08_L8_HimeOuter_R", hime_outer_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.022, thickness=th_ho,
        taper_outline=0.0, root_outline_fade_t=0.24, suppress_side_edge_outline_until_t=0.38,
    )

    # 8B. Signature inner cheek-length hime lock — dome-seated roots, seamless with outer temple bangs
    th_hc = 0.0048
    hime_cheek_l = clear_front([
        ((0.005, -0.024, crown_spine_z(0.005, -0.024, th_hc, 0.20)), 0.20,  0.0),
        ((0.034, -0.044, crown_spine_z(0.034, -0.044, th_hc, 0.76)), 0.76,  2.0),
        ((0.062, -0.064, crown_spine_z(0.062, -0.064, th_hc, 0.98)), 0.98,  3.0),
        ((0.085, -0.076, 1.562), 1.04,  3.0),
        ((0.099, -0.070, 1.494), 0.92,  2.0),
        ((0.096, -0.074, 1.424), 0.74, -4.0),
        ((0.084, -0.084, 1.366), 0.46, -8.0),
        ((0.070, -0.088, 1.324), 0.05, -10.0),
    ])
    hime_cheek_r = clear_front([
        ((-0.005, -0.024, crown_spine_z(-0.005, -0.024, th_hc, 0.20)), 0.20,  0.0),
        ((-0.034, -0.044, crown_spine_z(-0.034, -0.044, th_hc, 0.76)), 0.76, -2.0),
        ((-0.062, -0.064, crown_spine_z(-0.062, -0.064, th_hc, 0.98)), 0.98, -3.0),
        ((-0.085, -0.076, 1.562), 1.04, -3.0),
        ((-0.099, -0.070, 1.494), 0.92, -2.0),
        ((-0.096, -0.074, 1.424), 0.74,  4.0),
        ((-0.084, -0.084, 1.368), 0.46,  8.0),
        ((-0.074, -0.088, 1.330), 0.05,  10.0),
    ])
    add_continuous_lock(
        "F08_L8_HimeCheek_L", hime_cheek_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.022, thickness=th_hc,
        taper_outline=0.0, root_outline_fade_t=0.26, suppress_side_edge_outline_until_t=0.38,
    )
    add_continuous_lock(
        "F08_L8_HimeCheek_R", hime_cheek_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.022, thickness=th_hc,
        taper_outline=0.0, root_outline_fade_t=0.26, suppress_side_edge_outline_until_t=0.38,
    )

    # 8C. Rear-temple bridge strand sealing the side profile behind the hime locks (dome-seated!)
    th_tb = 0.0046
    temple_bridge_l = clear_front([
        ((0.004, -0.004, crown_spine_z(0.004, -0.004, th_tb, 0.24, apex_z=1.6495)), 0.24,  0.0),
        ((0.042, -0.012, crown_spine_z(0.042, -0.012, th_tb, 0.80, apex_z=1.6495)), 0.80,  2.0),
        ((0.076, -0.018, crown_spine_z(0.076, -0.018, th_tb, 0.98, apex_z=1.6495)), 0.98,  3.0),
        ((0.102, -0.024, 1.565), 1.00,  3.0),
        ((0.113, -0.030, 1.498), 0.94,  2.0),
        ((0.114, -0.042, 1.424), 0.78, -2.0),
        ((0.108, -0.066, 1.356), 0.52, -4.0),
        ((0.102, -0.078, 1.312), 0.22, -4.0),
        ((0.096, -0.082, 1.292), 0.05, -6.0),
    ])
    temple_bridge_r = clear_front([
        ((-0.004, -0.004, crown_spine_z(-0.004, -0.004, th_tb, 0.24, apex_z=1.6495)), 0.24,  0.0),
        ((-0.042, -0.012, crown_spine_z(-0.042, -0.012, th_tb, 0.80, apex_z=1.6495)), 0.80, -2.0),
        ((-0.076, -0.018, crown_spine_z(-0.076, -0.018, th_tb, 0.98, apex_z=1.6495)), 0.98, -3.0),
        ((-0.102, -0.024, 1.565), 1.00, -3.0),
        ((-0.113, -0.030, 1.498), 0.94, -2.0),
        ((-0.114, -0.042, 1.424), 0.78,  2.0),
        ((-0.108, -0.066, 1.356), 0.52,  4.0),
        ((-0.102, -0.078, 1.314), 0.22,  4.0),
        ((-0.096, -0.082, 1.294), 0.05,  6.0),
    ])
    add_continuous_lock(
        "F08_L8_TempleBridge_L", temple_bridge_l, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.022, thickness=th_tb,
        taper_outline=0.05, root_outline_fade_t=0.20, suppress_outline_until_t=0.76,
        suppress_side_edge_outline_until_t=0.76, crown_clamp_offset=-0.0018,
    )
    add_continuous_lock(
        "F08_L8_TempleBridge_R", temple_bridge_r, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.022, thickness=th_tb,
        taper_outline=0.05, root_outline_fade_t=0.20, suppress_outline_until_t=0.76,
        suppress_side_edge_outline_until_t=0.76, crown_clamp_offset=-0.0018,
    )

    # ------------------------------------------------------------------
    # LAYER 9 — AIRY, WISPY VARIED-WIDTH PRINCESS FRINGE BANGS (8 outer + 2 crown root sealers)
    # ------------------------------------------------------------------
    for side_tag, sx in (("L", 1.0), ("R", -1.0)):
        build_bang_lock(
            name=f"F08_L9_CrownSeal_{side_tag}",
            x_root=sx * 0.008,
            x_mid=sx * 0.036,
            x_tip=sx * 0.048,
            z_tip=1.584,
            half_width=0.038,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=BAND_INNER,
            clearance=0.0022,
            thickness=0.0024,
            tip_flare_y=0.0010,
            w_tip=0.40,
            w_shoulder=0.78,
            chiseled_tip=False,
            tilt_deg=sx * 1.0,
            taper_outline=1.0,
            root_outline_fade_t=0.35,
            suppress_outline_until_t=1.0,
            suppress_side_edge_outline_until_t=1.0,
            root_y=-0.016,
            samples_per_seg=2,
        )

    bang_specs = [
        # name,                  x_root,  x_mid,   x_tip,   z_tip,  hw,     clear,  w_sh,  w_tip, chisel, tilt
        ("F08_L9_Bang_R4_Tmpl", -0.014,  -0.061,  -0.080,  1.504,  0.0138, 0.0056, 0.88,  0.10,  False, -4.5),
        ("F08_L9_Bang_R3_Wisp", -0.010,  -0.045,  -0.060,  1.515,  0.0104, 0.0058, 0.86,  0.14,  False, -2.8),
        ("F08_L9_Bang_R2_Main", -0.006,  -0.025,  -0.034,  1.519,  0.0175, 0.0064, 0.96,  0.66,  True,  -1.0),
        ("F08_L9_Bang_C1_Main",  0.000,  -0.002,  -0.003,  1.520,  0.0138, 0.0056, 0.94,  0.60,  True,   0.0),
        ("F08_L9_Bang_L1_Wisp",  0.005,   0.013,   0.016,  1.519,  0.0096, 0.0064, 0.86,  0.14,  False,  1.0),
        # <-- Signature airy organic forehead V-gap right around x = +0.026..+0.036! -->
        ("F08_L9_Bang_L2_Panel", 0.009,   0.039,   0.049,  1.516,  0.0138, 0.0062, 0.94,  0.58,  True,   2.2),
        ("F08_L9_Bang_L3_Wisp",  0.012,   0.055,   0.066,  1.512,  0.0096, 0.0056, 0.84,  0.12,  False,  3.2),
        ("F08_L9_Bang_L4_Tmpl",  0.015,   0.065,   0.080,  1.504,  0.0138, 0.0056, 0.88,  0.10,  False,  4.5),
    ]
    for name, xr, xm, xt, zt, hw, clr, wsh, wt, chisel, tilt in bang_specs:
        build_bang_lock(
            name=name,
            x_root=xr,
            x_mid=xm,
            x_tip=xt,
            z_tip=zt,
            half_width=hw,
            hair_col=hair_col,
            hair_mat=hair_mat,
            uv_band=BAND_BANG,
            clearance=clr,
            thickness=0.0032,
            tip_flare_y=-0.0008,
            w_tip=wt,
            w_shoulder=wsh,
            chiseled_tip=chisel,
            tilt_deg=tilt,
            taper_outline=0.0,
            root_outline_fade_t=0.28,
            suppress_outline_until_t=0.0,
            suppress_side_edge_outline_until_t=0.42,
            root_y=-0.014,
            samples_per_seg=3,
        )

    # Diagnostic crown-dome smoothness check (verify monotonic rounded arc from x=0 to x=0.08!)
    all_verts = [v.co for obj in hair_col.objects for v in obj.data.vertices]
    crown_prof = []
    for x0 in (0.00, 0.02, 0.04, 0.06, 0.08):
        zmax = max((v.z for v in all_verts if abs(abs(v.x) - x0) < 0.010), default=0.0)
        crown_prof.append(f"x={x0:.2f}:{zmax:.4f}")

    bpy.ops.wm.save_mainfile()
    print(f"F08_V9_1_BUILT objects={len(hair_col.objects)} crown=({', '.join(crown_prof)}) atlas={atlas_path}")


if __name__ == "__main__":
    build_f08()
