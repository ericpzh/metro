"""Author Phase 1 hairstyle M08 (Round crop — v5 F01 v9.2 continuous anime sculpt standard).

Target reference: `White Flash Short Hair.png`
- Clean everyday rounded straight-fringe bowl / two-block commuter crop for canonical Man
  (`baseHeight=1.7760`, `eyeHeight=1.64`, `headMax|X|=0.1152`):
  1. Airy varied-width layered straight-across bangs with delicate forehead breathing V-gaps
     (10 sculpted continuous crown-to-brow strands with a hero slightly-longer center-right
     pointed lock, slender overlapping cross-wisp, and a clear airy central V-gap), seated
     flush to the Man forehead (`~3–5 mm`, zero floating air tunnel, zero 3/4 temple sky-slit).
  2. Smooth rounded ear-skimming side curtains & one sleek behind-ear feathered wisp per side,
     built with explicit convex mid-crown arches (zero chord dips, zero spiky shredded hem).
  3. Single unified monotonic rounded crown dome (`z_apex ≈ 1.784`, zero twin root bumps)
     over a compact hidden `M08_InnerScalpCore` (`OutlineTaper=1.0`, stopping high above
     forehead bang gaps and tucked cleanly above the lower ear/nape hairline).
  4. Tidy rounded bowl back contour tapering smoothly inward to 5 compact feathered nape wisps
     (`z ≈ 1.518..1.534`), well above `burgundy-sand` collar (`z=1.46`) during `Medium walk`.
  5. Zero Honey-blonde back-crown vertical outline striping: harmonized outer crown radial
     surface + `OutlineTaper=1.0` (`v_blender=0.0`) on ALL undersides (`k>=4`), inner core,
     upper-forehead hairline under-seal, sandwiched inner layers (`L1..L2` above `s=0.82`),
     and tucked lateral overlap edges (`k=0,3`) of overlapping crown/back strands.

Run via:
  npm run blender:exec -- blender/anime-people/hair/M08.blend --script blender/anime-people/hair/build_m08.py
"""

from __future__ import annotations

import math
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "M08_hair_atlas.png"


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


def generate_m08_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas tailored for M08 Round crop.

    U-bands:
      [0.00, 0.16): Inner scalp core & forehead root under-seal (soft root shadow, zero lines)
      [0.16, 0.37): Inner under-cascade nape/back seam-seal strands
      [0.37, 0.58): Mid volume & tidy feathered nape strands
      [0.58, 0.80): Outer rounded crop crown-to-tip strands & side curtains
      [0.80, 1.00]: Airy layered straight-across fringe bangs (Genshin forehead highlight & crisp tips)
    """
    pixels = [0.0] * (size * size * 4)

    b0_end = int(size * 0.16)
    b1_end = int(size * 0.37)
    b2_end = int(size * 0.58)
    b3_end = int(size * 0.80)

    def eval_crop_strand(
        u_local: float,
        v_top: float,
        base_tone: float,
        halo_amp: float,
        edge_ink_strength: float,
        border_width: float,
        inner_line_strength: float,
        curve_dir: float,
        root_ink_start: float = 0.20,
    ) -> float:
        root_ao = (1.0 - smoothstep(0.0, 0.14, v_top)) * 0.10
        tip_grad = smoothstep(0.82, 1.0, v_top) * 0.060
        tone = base_tone - root_ao - tip_grad

        # Soft longitudinal sub-strand silk ribbing
        sub_rib = 0.025 * math.cos(
            (u_local - 0.5) * math.pi * 6.0 + curve_dir * 0.26 * math.sin(v_top * math.pi * 1.2)
        )
        tone += sub_rib

        # Genshin angel-ring sheen across upper-mid rounded crown + subtle lower bowl sheen
        halo_u_mask = 1.0 - smoothstep(0.24, 0.46, abs(u_local - 0.50))
        v_ring = 0.33 + 0.011 * math.sin((u_local - 0.5) * math.pi * 2.2)
        halo_crown = math.exp(-(((v_top - v_ring) / 0.056) ** 2))
        halo_core = smoothstep(0.45, 0.82, halo_crown) * 0.55 + halo_crown * 0.45
        halo_lower = math.exp(-(((v_top - 0.67) / 0.082) ** 2)) * 0.34
        tone += halo_amp * (halo_core + halo_lower) * halo_u_mask

        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.025, 0.16, edge_dist)) * 0.060

        # Fade edge ink cleanly near the crown whorl so the top crown never develops radial spokes
        root_ink_fade = smoothstep(root_ink_start, root_ink_start + 0.15, v_top)
        bw = border_width * (1.0 - 0.14 * smoothstep(0.85, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.46, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

        # Two delicate interior flow lines
        ink = edge_ink
        for u0, amp, freq, phase, lw0, str_mult in (
            (0.36, 0.016, 1.1, 0.25, 0.0074, 1.00),
            (0.66, 0.015, 1.2, 1.40, 0.0066, 0.78),
        ):
            if 0.24 <= v_top <= 0.93:
                t_seg = (v_top - 0.24) / 0.69
                u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                d_line = abs(u_local - u_curve)
                lw = lw0 * (1.0 - 0.22 * smoothstep(0.74, 1.0, t_seg))
                taper = smoothstep(0.0, 0.18, t_seg) * (1.0 - smoothstep(0.84, 1.0, t_seg))
                halo_break = 1.0 - 0.70 * halo_crown
                ink = max(
                    ink,
                    (1.0 - smoothstep(lw * 0.38, lw * 1.15, d_line))
                    * inner_line_strength
                    * str_mult
                    * taper
                    * halo_break,
                )

        if v_top > 0.946:
            ink = max(ink, smoothstep(0.946, 0.992, v_top) * 0.84)

        return tone * (1.0 - ink) + 0.048 * ink

    def eval_bang_strand(u_local: float, v_top: float) -> float:
        """Crisp cel-shaded layered bang with forehead specular band & sharp anime tip ink."""
        root_ao = (1.0 - smoothstep(0.0, 0.18, v_top)) * 0.095
        tip_ao = smoothstep(0.80, 1.0, v_top) * 0.046
        tone = 0.72 - root_ao - tip_ao

        sub_rib = 0.022 * math.cos((u_local - 0.5) * math.pi * 4.0)
        tone += sub_rib

        # Iconic horizontal anime forehead highlight band across mid-bangs
        halo_u = 1.0 - smoothstep(0.18, 0.45, abs(u_local - 0.50))
        v_wave = 0.52 + 0.012 * math.sin((u_local - 0.5) * math.pi * 2.2)
        halo_main = math.exp(-(((v_top - v_wave) / 0.056) ** 2))
        halo_core = smoothstep(0.42, 0.80, halo_main) * 0.16 + halo_main * 0.12
        halo_top = math.exp(-(((v_top - 0.28) / 0.068) ** 2)) * 0.050
        tone += (halo_core + halo_top) * halo_u

        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.03, 0.16, edge_dist)) * 0.058

        root_ink_fade = smoothstep(0.22, 0.36, v_top)
        bw = 0.025 * (1.0 - 0.10 * smoothstep(0.88, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.46, bw * 1.15, edge_dist)) * 0.88 * root_ink_fade

        ink = edge_ink
        for u0, lw0, str_m in ((0.38, 0.0070, 0.34), (0.64, 0.0064, 0.26)):
            if 0.34 <= v_top <= 0.93:
                t_seg = (v_top - 0.34) / 0.59
                u_line = u0 + 0.009 * math.sin(t_seg * math.pi)
                d_line = abs(u_local - u_line)
                lw = lw0 * (1.0 - 0.18 * smoothstep(0.75, 1.0, t_seg))
                taper = smoothstep(0.0, 0.18, t_seg) * (1.0 - smoothstep(0.86, 1.0, t_seg))
                halo_break = 1.0 - 0.80 * halo_main
                ink = max(ink, (1.0 - smoothstep(lw * 0.40, lw * 1.15, d_line)) * str_m * taper * halo_break)

        if v_top > 0.942:
            ink = max(ink, smoothstep(0.942, 0.992, v_top) * 0.88)

        return tone * (1.0 - ink) + 0.048 * ink

    for py in range(size):
        v_bl = (py + 0.5) / size
        v_top = 1.0 - v_bl
        row_off = py * size * 4

        for px in range(size):
            if px < b0_end:
                u0 = (px + 0.5) / max(1, b0_end)
                whorl_ao = 0.05 * math.exp(-(((u0 - 0.50) / 0.18) ** 2)) * (1.0 - smoothstep(0.15, 0.45, v_top))
                final_tone = 0.67 - 0.04 * v_top - whorl_ao
            elif px < b1_end:
                u_l = (px - b0_end + 0.5) / max(1, b1_end - b0_end)
                final_tone = eval_crop_strand(
                    u_l, v_top,
                    base_tone=0.63,
                    halo_amp=0.12,
                    edge_ink_strength=0.62,
                    border_width=0.019,
                    inner_line_strength=0.32,
                    curve_dir=1.0,
                    root_ink_start=0.24,
                )
            elif px < b2_end:
                u_l = (px - b1_end + 0.5) / max(1, b2_end - b1_end)
                final_tone = eval_crop_strand(
                    u_l, v_top,
                    base_tone=0.68,
                    halo_amp=0.18,
                    edge_ink_strength=0.76,
                    border_width=0.021,
                    inner_line_strength=0.42,
                    curve_dir=-1.0,
                    root_ink_start=0.22,
                )
            elif px < b3_end:
                u_l = (px - b2_end + 0.5) / max(1, b3_end - b2_end)
                final_tone = eval_crop_strand(
                    u_l, v_top,
                    base_tone=0.72,
                    halo_amp=0.22,
                    edge_ink_strength=0.88,
                    border_width=0.023,
                    inner_line_strength=0.48,
                    curve_dir=1.0,
                    root_ink_start=0.20,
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

    old_img = bpy.data.images.get("M08_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("M08_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


# Canonical Man crown ellipsoid dome parameters (measured Man apex = 1.7760, eyeHeight = 1.64)
DOME_CENTER = Vector((0.0, 0.000, 1.658))
DOME_RX = 0.1275
DOME_RY_FRONT = 0.1285
DOME_RY_BACK = 0.1315
DOME_RZ = 0.1270  # Outer dome apex = 1.658 + 0.127 = 1.7850


def crown_spine_z(x: float, y: float, thickness: float, r_val: float = 1.0, apex_offset: float = 0.0) -> float:
    """Place a strand spine cleanly inside the unified Man crown dome so its outer crest hits the dome."""
    ry = DOME_RY_FRONT if y < 0.0 else DOME_RY_BACK
    r2 = (x / DOME_RX) ** 2 + ((y - DOME_CENTER.y) / ry) ** 2
    cos_p = math.sqrt(max(0.02, 1.0 - min(0.96, r2)))
    eff_th = thickness * (0.28 + 0.72 * min(1.12, r_val))
    return DOME_CENTER.z + (DOME_RZ + apex_offset) * cos_p - eff_th * cos_p


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact skull-hugging inner scalp core (`OutlineTaper=1.0`), tucked above bang V-gaps & ear/nape rim."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 24
    segs_v = 9
    cx, cy = 0.0, 0.000
    # Recessed ~5-7 mm cleanly beneath outer crown dome (still +1.5 mm above Man skull apex 1.7760)
    crown_z = 1.7775

    grid = []
    for iv in range(segs_v + 1):
        t = iv / segs_v
        row = []
        for iu in range(segs_u + 1):
            u_c = iu / segs_u
            ang_front = (u_c - 0.5) * 2.0 * math.pi
            az = ang_front % (2.0 * math.pi)
            abs_front = abs(ang_front)
            side_w = smoothstep(math.radians(44.0), math.radians(82.0), abs_front)
            back_w = smoothstep(math.radians(108.0), math.radians(150.0), abs_front)

            # Stop HIGH at forehead (~44 deg -> z ~ 1.712), moderate at sides (~88 deg -> z ~ 1.62)
            # so ZERO dark scalp core peeks beneath ear-line or upper-front bang roots!
            max_phi = (
                math.radians(44.0) * (1.0 - side_w)
                + math.radians(88.0) * side_w * (1.0 - back_w)
                + math.radians(100.0) * back_w
            )
            phi = t * max_phi
            r_x = 0.1162 * math.sin(phi)
            r_y = (0.1172 if math.cos(az) >= 0.0 else 0.1215) * math.sin(phi)
            z = crown_z - 0.122 * (1.0 - math.cos(phi)) - 0.036 * (t ** 2.3) * back_w

            nape_tuck = smoothstep(0.65, 1.0, t) * back_w * 0.032
            x = cx + math.sin(az) * max(0.01, r_x - nape_tuck * 0.55)
            y = cy - math.cos(az) * max(0.01, r_y - nape_tuck)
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
                loop[taper_layer].uv = (1.0, 0.0)  # 100% outline-suppressed!

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("M08_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("M08_InnerScalpCore", mesh)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)
    return obj


def build_forehead_under_seal(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Flush, 100% outline-suppressed upper-forehead hairline seal tucked strictly ABOVE bang V-gaps."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 14
    segs_v = 4
    grid = []
    for iv in range(segs_v + 1):
        t = iv / segs_v
        row = []
        for iu in range(segs_u + 1):
            u_f = (iu / segs_u) * 2.0 - 1.0
            az_rad = u_f * math.radians(66.0)
            # Start lower down on forehead (phi_min=26 deg) and recessed ~5 mm below bang roots
            # so it NEVER intersects or pokes through the upper-front crown dome!
            phi_min = math.radians(26.0)
            phi_max = math.radians(60.0) + 0.12 * (u_f * u_f)
            phi = phi_min + t * (phi_max - phi_min)
            r_x = 0.1168 * math.sin(phi)
            r_y = 0.1178 * math.sin(phi)
            z = 1.7765 - 0.1240 * (1.0 - math.cos(phi))
            x = math.sin(az_rad) * r_x
            y = -math.cos(az_rad) * r_y
            row.append(bm.verts.new(Vector((x, y, z))))
        grid.append(row)

    for iv in range(segs_v):
        for iu in range(segs_u):
            f = bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            u0 = 0.02 + (iu / segs_u) * 0.12
            u1 = 0.02 + ((iu + 1) / segs_u) * 0.12
            v0 = 1.0 - (iv / segs_v)
            v1 = 1.0 - ((iv + 1) / segs_v)
            for loop, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 0.0)  # 100% outline-suppressed!

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("M08_ForeheadUnderSealMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("M08_ForeheadUnderSeal", mesh)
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
    samples_per_seg: int = 2,
    base_half_width: float = 0.026,
    thickness: float = 0.0050,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.18,
    suppress_outline_until_t: float = 0.0,
    suppress_side_edge_outline_until_t: float = 0.0,
    head_center_xy: tuple[float, float] = (0.0, 0.000),
    tip_thin_mult: float = 0.76,
    flat_profile: bool = False,
    crown_clamp_offset: float = 0.0,
) -> bpy.types.Object:
    """Build a solid, twist-free continuous crown-to-tip anime hair strand with Honey-blonde safe outlines."""
    pts_in = [Vector(p[0]) for p in ctrl_points]
    rads_in = [float(p[1]) for p in ctrl_points]
    tilts_in = [float(p[2]) for p in ctrl_points]

    sampled = eval_catmull_rom(pts_in, samples_per_seg)
    m = len(sampled)

    if flat_profile:
        prof = [
            (-1.00, -0.08, 0.00),
            (-0.54,  0.66, 0.23),
            ( 0.00,  0.90, 0.50),
            ( 0.54,  0.66, 0.77),
            ( 1.00, -0.08, 1.00),
            ( 0.00, -0.34, 0.50),
        ]
    else:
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

        head_center = Vector((head_center_xy[0], head_center_xy[1], 1.648))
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

        crown_w = smoothstep(1.635, 1.755, co.z)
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
        dome_wrap = smoothstep(1.64, 1.755, co.z)
        rx_c = DOME_RX + crown_clamp_offset
        ry_c_front = DOME_RY_FRONT + crown_clamp_offset
        ry_c_back = DOME_RY_BACK + crown_clamp_offset
        rz_c = DOME_RZ + crown_clamp_offset

        for px, py, _ua in prof:
            d_lat = px * w
            sag = (d_lat * d_lat) / (2.0 * 0.126) * dome_wrap
            v_co = co + x_ax * d_lat + out_ax * (py * th - sag)

            if v_co.z > 1.675:
                cw = smoothstep(1.675, 1.755, v_co.z)
                ry_c = ry_c_front if v_co.y < 0.0 else ry_c_back
                dx = (v_co.x - DOME_CENTER.x) / rx_c
                dy = (v_co.y - DOME_CENTER.y) / ry_c
                dz = (v_co.z - DOME_CENTER.z) / rz_c
                ell = math.sqrt(dx * dx + dy * dy + dz * dz)
                if ell > 1.0:
                    inv = 1.0 / ell
                    v_clamped = Vector((
                        DOME_CENTER.x + (v_co.x - DOME_CENTER.x) * inv,
                        DOME_CENTER.y + (v_co.y - DOME_CENTER.y) * inv,
                        DOME_CENTER.z + (v_co.z - DOME_CENTER.z) * inv,
                    ))
                    v_co = v_co * (1.0 - cw) + v_clamped * cw
            ring.append(bm.verts.new(v_co))
        rings.append(ring)
        t_vals.append(t_along)

    def calc_taper(t_v: float, suppress_until: float) -> float:
        if suppress_until > 0.0:
            if t_v <= suppress_until:
                return 1.0
            ramp = smoothstep(suppress_until, min(0.96, suppress_until + 0.13), t_v)
            base_t = 1.0 * (1.0 - ramp) + taper_outline * ramp
        else:
            root_fade = (1.0 - smoothstep(0.0, root_outline_fade_t, t_v)) * 0.88
            base_t = taper_outline + (1.0 - taper_outline) * root_fade
        tip_fade = smoothstep(0.92, 1.0, t_v) * 0.28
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


def crop_strand_point(
    az_deg: float,
    s: float,
    radial_offset: float,
    z_bottom: float,
    az_drift_deg: float = 0.0,
    tip_flare: float = 0.0,
    nape_tuck: float = 0.056,
    whorl_y: float = 0.008,
    thickness: float = 0.0050,
    r_width: float = 1.0,
) -> Vector:
    """Evaluate a smooth rounded bowl/crop crown-to-nape 3D spline point for canonical Man."""
    az_cur = math.radians(az_deg + az_drift_deg * smoothstep(0.18, 0.96, s))
    sin_a = math.sin(az_cur)
    cos_a = math.cos(az_cur)  # -1 at back (180 deg), 0 at sides (90/270), +1 at front (0)

    back_w = smoothstep(-0.10, -0.76, cos_a)
    eff_th = thickness * (0.28 + 0.72 * min(1.12, r_width))

    rx_base = DOME_RX + radial_offset - eff_th
    ry_base = (DOME_RY_FRONT if cos_a > 0.0 else DOME_RY_BACK) + radial_offset - eff_th
    rz_base = DOME_RZ + radial_offset - eff_th

    if s <= 0.52:
        u = s / 0.52
        phi = u * math.radians(88.0)
        root_blend = smoothstep(0.0, 0.28, u)
        x_dome = sin_a * rx_base * math.sin(phi)
        y_dome = DOME_CENTER.y - cos_a * ry_base * math.sin(phi)
        z_dome = DOME_CENTER.z + rz_base * math.cos(phi)

        x = x_dome * root_blend
        y = whorl_y * (1.0 - root_blend) + y_dome * root_blend
        z = (DOME_CENTER.z + rz_base - 0.0008) * (1.0 - root_blend) + z_dome * root_blend
        return Vector((x, y, z))

    # Lower rounded two-block/bowl taper curving smoothly inward along occiput & nape
    u_fall = (s - 0.52) / 0.48
    phi_j = math.radians(88.0)
    z_join = DOME_CENTER.z + rz_base * math.cos(phi_j)
    rx_join = rx_base * math.sin(phi_j)
    ry_join = ry_base * math.sin(phi_j)

    z = z_join * (1.0 - u_fall) + z_bottom * u_fall
    z += 0.012 * math.sin(az_cur * 5.0 + 0.6) * smoothstep(0.42, 1.0, u_fall)

    round_hold = 0.0040 * math.sin(u_fall * math.pi * 0.85) * (1.0 - 0.30 * back_w)
    inward_taper = (0.022 * (1.0 - back_w) + nape_tuck * back_w) * (u_fall ** 1.45)
    feather_flick = tip_flare * smoothstep(0.64, 1.0, u_fall)

    rx = max(0.026, rx_join + round_hold - inward_taper * 0.72 + feather_flick)
    ry = max(0.026, ry_join + round_hold - inward_taper + feather_flick * 0.75)

    x = sin_a * rx
    y = DOME_CENTER.y - cos_a * ry
    return Vector((x, y, z))


def build_crop_lock(
    name: str,
    az_deg: float,
    radial_offset: float,
    z_bottom: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.028,
    thickness: float = 0.0048,
    az_drift_deg: float = 0.0,
    tip_flare: float = 0.0,
    nape_tuck: float = 0.056,
    whorl_y: float = 0.008,
    is_outer: bool = False,
    suppress_until_t: float = 0.82,
    suppress_side_until_t: float = 0.84,
    crown_clamp_offset: float = 0.0,
    samples_per_seg: int = 2,
    soft_rounded_tip: bool = True,
) -> bpy.types.Object:
    """Create one continuous flush crown-to-tip rounded crop strand."""
    s_stops = [0.00, 0.10, 0.24, 0.38, 0.52, 0.66, 0.80, 0.91, 1.00]
    if soft_rounded_tip:
        # Stays plush and cohesive through s=0.80 so the bowl hem reads clean & rounded, not shredded!
        w_profile = [0.34, 0.76, 0.98, 1.04, 1.04, 1.00, 0.81, 0.38, 0.04]
    else:
        # Tapered feathered nape/wisp profile
        w_profile = [0.32, 0.72, 0.96, 1.02, 1.00, 0.92, 0.67, 0.30, 0.04]

    tilt_base = 1.4 if az_deg < 180.0 else (-1.4 if az_deg > 180.0 else 0.0)
    tilts = [0.0, tilt_base * 0.3, tilt_base * 0.7, tilt_base, tilt_base, tilt_base * 0.8, tilt_base * 0.5, 0.0, 0.0]

    ctrl = []
    for s, w, tilt in zip(s_stops, w_profile, tilts):
        p = crop_strand_point(
            az_deg=az_deg,
            s=s,
            radial_offset=radial_offset,
            z_bottom=z_bottom,
            az_drift_deg=az_drift_deg,
            tip_flare=tip_flare,
            nape_tuck=nape_tuck,
            whorl_y=whorl_y,
            thickness=thickness,
            r_width=w,
        )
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
        taper_outline=0.0 if is_outer else 0.05,
        root_outline_fade_t=0.22 if is_outer else 0.28,
        suppress_outline_until_t=0.0 if is_outer else suppress_until_t,
        suppress_side_edge_outline_until_t=suppress_side_until_t,
        tip_thin_mult=0.72,
        flat_profile=not is_outer,
        crown_clamp_offset=crown_clamp_offset,
    )


def build_bang_strand(
    name: str,
    x_mid: float,
    x_tip: float,
    z_tip: float,
    y_forehead_off: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.017,
    thickness: float = 0.0044,
    tip_flare_y: float = 0.0,
    whorl_y: float = -0.006,
    suppress_outline_until_t: float = 0.0,
    suppress_side_until_t: float = 0.52,
    taper_outline: float = 0.0,
) -> bpy.types.Object:
    """Build a continuous crown-to-brow forehead-hugging bang strand with ZERO floating air tunnel."""
    def forehead_y(x_val: float, z_val: float) -> float:
        rx_f = 0.116 if z_val >= 1.62 else 0.111
        x_norm = min(0.94, abs(x_val) / rx_f)
        arc = math.sqrt(max(0.08, 1.0 - x_norm * x_norm))
        if z_val >= 1.74:
            y0 = -0.094 - (1.74 - z_val) * 0.50
        elif z_val >= 1.70:
            t_z = (1.74 - z_val) / 0.04
            y0 = -0.094 * (1.0 - t_z) + (-0.115) * t_z
        elif z_val >= 1.65:
            t_z = (1.70 - z_val) / 0.05
            y0 = -0.115 * (1.0 - t_z) + (-0.121) * t_z
        else:
            y0 = -0.1205
        return y0 * arc

    x0 = x_mid * 0.06
    x1 = x_mid * 0.42
    x2 = x_mid * 0.78
    x3 = x_mid * 0.96
    x4 = x_mid * 0.65 + x_tip * 0.35
    x5 = x_mid * 0.25 + x_tip * 0.75
    x6 = x_tip

    # Exact convex front-crown arch at p0, p1, p2 — ALL bangs harmonized onto ONE identical radial
    # upper-front dome surface (`y_forehead_off` activates ONLY below z=1.71 on the forehead so
    # adjacent bangs NEVER overlap at different radii on the upper-front crown!)
    y0 = whorl_y
    y1 = -0.052 * math.sqrt(max(0.25, 1.0 - (x1 / DOME_RX) ** 2))
    y2 = -0.098 * math.sqrt(max(0.18, 1.0 - (x2 / DOME_RX) ** 2))

    z0 = crown_spine_z(x0, y0, thickness, 0.64)
    z1 = crown_spine_z(x1, y1, thickness, 1.04)
    z2_c = crown_spine_z(x2, y2, thickness, 1.12)

    z3 = 1.716 - 0.011 * (abs(x_mid) / 0.09)
    z4 = 1.676 - 0.008 * (abs(x_mid) / 0.09)
    z5 = z4 * 0.44 + z_tip * 0.56

    # Tightly flush to measured Man forehead (`~3.5-5.5 mm`, zero side-profile air gap!)
    y3 = forehead_y(x3, z3) - 0.0072 - y_forehead_off * 0.35
    y4 = forehead_y(x4, z4) - 0.0046 - y_forehead_off
    y5 = forehead_y(x5, z5) - 0.0040 - y_forehead_off + tip_flare_y * 0.35
    y6 = forehead_y(x6, z_tip) - 0.0038 - y_forehead_off + tip_flare_y

    tilt_s = 3.2 if x_mid > 0.01 else (-3.2 if x_mid < -0.01 else 0.0)
    # Fuller upper-crown overlap (`0.64 -> 1.04 -> 1.12`) seamlessly blankets the upper-front dome,
    # then tapers cleanly below `z=1.70` to preserve the crisp airy forehead V-gaps!
    ctrl = [
        ((x0, y0, z0),   0.64, 0.0),
        ((x1, y1, z1),   1.04, tilt_s * 0.35),
        ((x2, y2, z2_c), 1.12, tilt_s * 0.70),
        ((x3, y3, z3),   1.04, tilt_s),
        ((x4, y4, z4),   0.90, tilt_s * 0.70),
        ((x5, y5, z5),   0.56, tilt_s * 0.35),
        ((x6, y6, z_tip), 0.05, 0.0),
    ]

    return add_continuous_lock(
        name=name,
        ctrl_points=ctrl,
        hair_col=hair_col,
        hair_mat=hair_mat,
        uv_band=uv_band,
        samples_per_seg=3,
        base_half_width=half_width,
        thickness=thickness,
        taper_outline=taper_outline,
        root_outline_fade_t=0.34,
        suppress_outline_until_t=suppress_outline_until_t,
        suppress_side_edge_outline_until_t=suppress_side_until_t,
        tip_thin_mult=0.66,
        flat_profile=False,
        crown_clamp_offset=0.0,
    )


def build_m08() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_m08_ink_atlas(ATLAS_PATH, size=2048)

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
    # 0. COMPACT HIDDEN INNER SCALP CORE + UPPER FOREHEAD ROOT SEAL
    # Both 100% outline-suppressed (`OutlineTaper=1.0`, `v_blender=0.0`) and stop HIGH above bang V-gaps!
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)
    build_forehead_under_seal(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # LAYER 1 — FLUSH UNDER-CASCADE SEAM-SEAL (9 wide continuous crown-to-nape locks)
    # Tightly hugs the occiput & stops slightly above the outer bowl hem so zero extra jagged tips stick out!
    # 100% outline-suppressed above s=0.86.
    # ------------------------------------------------------------------
    inner_specs = [
        # (name, az_deg, z_bottom, hw, drift, tip_flare, nape_tuck)
        ("M08_L1_BackC",   180.0, 1.536, 0.058,  0.0, -0.004, 0.068),
        ("M08_L1_BackL1",  155.0, 1.538, 0.056, -1.0, -0.004, 0.065),
        ("M08_L1_BackR1",  205.0, 1.538, 0.056,  1.0, -0.004, 0.065),
        ("M08_L1_BackL2",  130.0, 1.546, 0.052,  1.0, -0.003, 0.056),
        ("M08_L1_BackR2",  230.0, 1.546, 0.052, -1.0, -0.003, 0.056),
        ("M08_L1_SideL1",  106.0, 1.560, 0.044,  2.0, -0.002, 0.042),
        ("M08_L1_SideR1",  254.0, 1.560, 0.044, -2.0, -0.002, 0.042),
        ("M08_L1_SideL2",   86.0, 1.570, 0.038,  2.5, -0.002, 0.032),
        ("M08_L1_SideR2",  274.0, 1.570, 0.038, -2.5, -0.002, 0.032),
    ]
    for name, az, zb, hw, drift, flare, tuck in inner_specs:
        build_crop_lock(
            name=name, az_deg=az, radial_offset=-0.0034, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0044,
            az_drift_deg=drift, tip_flare=flare, nape_tuck=tuck,
            whorl_y=0.010, is_outer=False, suppress_until_t=0.88,
            suppress_side_until_t=0.90, crown_clamp_offset=-0.0030,
            samples_per_seg=2, soft_rounded_tip=True,
        )

    # ------------------------------------------------------------------
    # LAYER 2 — TIDY TAPERED FEATHERED NAPE WISPS (5 compact neck-hugging locks)
    # Hugs the back of the neck cleanly (`z = 1.518..1.534`, well above burgundy-sand collar z=1.46)
    # matching the delicate nape tips peeking at the neck in `White Flash Short Hair.png`!
    # ------------------------------------------------------------------
    nape_specs = [
        ("M08_L2_NapeC",    180.0, 1.518, 0.028,  0.5,  0.001, 0.072),
        ("M08_L2_NapeL1",   162.0, 1.520, 0.028, -2.0,  0.002, 0.068),
        ("M08_L2_NapeR1",   198.0, 1.518, 0.028,  2.0,  0.002, 0.068),
        ("M08_L2_NapeL2",   142.0, 1.530, 0.028, -2.5,  0.003, 0.058),
        ("M08_L2_NapeR2",   218.0, 1.530, 0.028,  2.5,  0.003, 0.058),
    ]
    for name, az, zb, hw, drift, flare, tuck in nape_specs:
        build_crop_lock(
            name=name, az_deg=az, radial_offset=-0.0018, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_MID,
            half_width=hw, thickness=0.0046,
            az_drift_deg=drift, tip_flare=flare, nape_tuck=tuck,
            whorl_y=0.008, is_outer=False, suppress_until_t=0.78,
            suppress_side_until_t=0.82, crown_clamp_offset=-0.0014,
            samples_per_seg=2, soft_rounded_tip=False,
        )

    # ------------------------------------------------------------------
    # LAYER 3 — UNIFIED PARALLEL OUTER ROUND-CROP STRANDS (13 cohesive strands, sides & back)
    # Smooth, tidy rounded two-block bowl contour curving gently inward around the lower back & ears
    # (`tip_flare <= 0.001`, NO spiky splayed outer teeth!), harmonized onto ONE crown surface with
    # `suppress_side_edge_outline_until_t=0.84` -> ZERO Honey-blonde back-crown zebra striping!
    # ------------------------------------------------------------------
    outer_specs = [
        ("M08_L3_OutC",     180.0, 1.532, 0.031,  0.0, -0.002, 0.060),
        ("M08_L3_OutL1",    163.0, 1.534, 0.030, -0.8, -0.002, 0.058),
        ("M08_L3_OutR1",    197.0, 1.534, 0.030,  0.8, -0.002, 0.058),
        ("M08_L3_OutL2",    146.0, 1.538, 0.029, -1.0, -0.001, 0.053),
        ("M08_L3_OutR2",    214.0, 1.538, 0.029,  1.0, -0.001, 0.053),
        ("M08_L3_OutL3",    129.0, 1.545, 0.029,  0.8,  0.000, 0.046),
        ("M08_L3_OutR3",    231.0, 1.545, 0.029, -0.8,  0.000, 0.046),
        ("M08_L3_SideOutL1", 112.0, 1.554, 0.029,  2.0,  0.001, 0.038),  # Smooth ear-back curve
        ("M08_L3_SideOutR1", 248.0, 1.554, 0.029, -2.0,  0.001, 0.038),
        ("M08_L3_SideOutL2",  96.0, 1.562, 0.028,  3.0, -0.001, 0.030),  # Rounded ear-skimming curve
        ("M08_L3_SideOutR2", 264.0, 1.562, 0.028, -3.0, -0.001, 0.030),
        ("M08_L3_SideOutL3",  80.0, 1.568, 0.027,  4.0, -0.002, 0.024),  # Forward-curving ear cover
        ("M08_L3_SideOutR3", 280.0, 1.568, 0.027, -4.0, -0.002, 0.024),
    ]
    for name, az, zb, hw, drift, flare, tuck in outer_specs:
        build_crop_lock(
            name=name, az_deg=az, radial_offset=0.0, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_OUTER,
            half_width=hw, thickness=0.0048,
            az_drift_deg=drift, tip_flare=flare, nape_tuck=tuck,
            whorl_y=0.004, is_outer=True, suppress_until_t=0.0,
            suppress_side_until_t=0.84, crown_clamp_offset=0.0,
            samples_per_seg=2, soft_rounded_tip=True,
        )

    # ------------------------------------------------------------------
    # LAYER 4 — EAR-SKIMMING SIDE CURTAINS & FACE-FRAMING CHEEK LOCKS (6 strands, 3 per side)
    # Explicit convex mid-crown arches (`|x| ≈ 0.088`) so ZERO chord dips & ZERO 3/4 sky-slit!
    # ------------------------------------------------------------------
    def make_side_lock(side_sign: float) -> None:
        s = side_sign
        tag = "L" if s > 0 else "R"

        # 4A. Main rounded ear-skimming side curtain hugging flush inward along cheekbone/jaw (ZERO 3/4 sky-slit!)
        side_curtain = [
            ((s * 0.003, -0.002, crown_spine_z(s * 0.003, -0.002, 0.0050, 0.42)), 0.42,  0.0),
            ((s * 0.048, -0.012, crown_spine_z(s * 0.048, -0.012, 0.0050, 0.88)), 0.88,  s * 2.5),
            ((s * 0.088, -0.024, crown_spine_z(s * 0.088, -0.024, 0.0050, 1.02)), 1.02,  s * 4.0),
            ((s * 0.117, -0.036, 1.694), 1.04,  s * 4.5),
            ((s * 0.120, -0.048, 1.644), 0.98,  s * 3.5),
            ((s * 0.109, -0.064, 1.598), 0.78,  s * 1.5),
            ((s * 0.092, -0.078, 1.568), 0.38, -s * 4.0),
            ((s * 0.078, -0.085, 1.558), 0.05, -s * 7.0),
        ]
        add_continuous_lock(
            f"M08_L4_SideCurtain_{tag}", side_curtain, hair_col, hair_mat,
            uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.025, thickness=0.0050,
            taper_outline=0.0, root_outline_fade_t=0.20, suppress_side_edge_outline_until_t=0.56,
            tip_thin_mult=0.72, crown_clamp_offset=0.0005,
        )

        # 4B. Inner temple/cheekbone lock flush against cheek — seals 3/4 temple cleanly!
        temple_lock = [
            ((s * 0.004, -0.010, crown_spine_z(s * 0.004, -0.010, 0.0048, 0.42)), 0.42,  0.0),
            ((s * 0.042, -0.030, crown_spine_z(s * 0.042, -0.030, 0.0048, 0.86)), 0.86,  s * 3.0),
            ((s * 0.078, -0.050, crown_spine_z(s * 0.078, -0.050, 0.0048, 1.02)), 1.02,  s * 4.0),
            ((s * 0.106, -0.068, 1.690), 1.02,  s * 4.5),
            ((s * 0.109, -0.080, 1.640), 0.92,  s * 3.0),
            ((s * 0.097, -0.090, 1.600), 0.62, -s * 2.0),
            ((s * 0.082, -0.095, 1.578), 0.05, -s * 6.0),
        ]
        add_continuous_lock(
            f"M08_L4_TempleLock_{tag}", temple_lock, hair_col, hair_mat,
            uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.023, thickness=0.0048,
            taper_outline=0.0, root_outline_fade_t=0.20, suppress_side_edge_outline_until_t=0.50,
            tip_thin_mult=0.70, crown_clamp_offset=0.0007,
        )

        # 4C. One sleek, subtle behind-ear feather kick per side (like White Flash Short Hair.png)
        ear_flick = [
            ((s * 0.003,  0.008, crown_spine_z(s * 0.003,  0.008, 0.0046, 0.34)), 0.34,  0.0),
            ((s * 0.052,  0.012, crown_spine_z(s * 0.052,  0.012, 0.0046, 0.82)), 0.82,  s * 2.0),
            ((s * 0.094,  0.016, crown_spine_z(s * 0.094,  0.016, 0.0046, 0.96)), 0.96,  s * 3.0),
            ((s * 0.121,  0.018, 1.690), 0.98,  s * 3.0),
            ((s * 0.123,  0.018, 1.638), 0.92,  s * 2.5),
            ((s * 0.120,  0.020, 1.592), 0.70,  s * 4.0),
            ((s * 0.126,  0.026, 1.568), 0.34,  s * 8.0),
            ((s * 0.134,  0.032, 1.558), 0.05,  s * 11.0),
        ]
        add_continuous_lock(
            f"M08_L4_EarFlick_{tag}", ear_flick, hair_col, hair_mat,
            uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.021, thickness=0.0046,
            taper_outline=0.0, root_outline_fade_t=0.22, suppress_side_edge_outline_until_t=0.72,
            tip_thin_mult=0.68, crown_clamp_offset=-0.0004,
        )

    make_side_lock(+1.0)
    make_side_lock(-1.0)

    # ------------------------------------------------------------------
    # LAYER 5 — AIRY VARIED-WIDTH LAYERED STRAIGHT-ACROSS BANGS (10 sculpted strands)
    # Directly reproduces `White Flash Short Hair.png`:
    # - Slightly fuller, softer rounded fringe sweep (`z_tip = 1.612..1.640`)
    # - Prominent hero slightly-longer center-right pointed lock + slender overlapping cross-wisp
    # - Crisp airy forehead V-gap right of nose bridge (`x ≈ +0.006..+0.018`) + delicate side slits
    # - Flush forehead contact (zero side-profile air tunnel!)
    # ------------------------------------------------------------------
    bang_specs = [
        # (name, x_mid, x_tip, z_tip, y_off, hw, th, flare_y, sup_all, sup_side)
        ("M08_L5_BangHeroC",  -0.013, -0.008, 1.598, 0.0014, 0.0185, 0.0046, -0.0003, 0.00, 0.50),
        ("M08_L5_BangWispC",  -0.030, -0.004, 1.624, 0.0024, 0.0085, 0.0036, -0.0005, 0.48, 0.52),
        ("M08_L5_BangMidL1",   0.016,  0.005, 1.616, 0.0010, 0.0138, 0.0044, -0.0002, 0.00, 0.50),
        ("M08_L5_BangMidL2",   0.040,  0.029, 1.606, 0.0012, 0.0172, 0.0045, -0.0003, 0.00, 0.52),
        ("M08_L5_BangMidR1",  -0.039, -0.032, 1.616, 0.0011, 0.0158, 0.0045, -0.0002, 0.00, 0.52),
        ("M08_L5_BangSideL",   0.065,  0.070, 1.620, 0.0008, 0.0188, 0.0046,  0.0000, 0.00, 0.52),
        ("M08_L5_BangSideR",  -0.064, -0.069, 1.618, 0.0008, 0.0188, 0.0046,  0.0000, 0.00, 0.52),
        ("M08_L5_BangOuterL",  0.088,  0.093, 1.602, 0.0004, 0.0195, 0.0046,  0.0006, 0.00, 0.54),
        ("M08_L5_BangOuterR", -0.088, -0.093, 1.602, 0.0004, 0.0195, 0.0046,  0.0006, 0.00, 0.54),
        ("M08_L5_BangWispL",   0.027,  0.024, 1.642, 0.0020, 0.0074, 0.0035, -0.0004, 0.48, 0.52),
    ]
    for name, xm, xt, zt, yoff, hw, th, fy, sup_a, sup_s in bang_specs:
        build_bang_strand(
            name=name, x_mid=xm, x_tip=xt, z_tip=zt, y_forehead_off=yoff,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_BANG,
            half_width=hw, thickness=th, tip_flare_y=fy,
            whorl_y=-0.006, suppress_outline_until_t=sup_a,
            suppress_side_until_t=sup_s, taper_outline=0.0,
        )

    bpy.ops.wm.save_mainfile()
    print(f"M08_V5_BUILT objects={len(hair_col.objects)} atlas={atlas_path}")


if __name__ == "__main__":
    build_m08()
