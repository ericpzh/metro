"""Author Phase 1 male hairstyle M09 (Spiky crop — v3 crisp athletic anime sculpt, F01 v9.2 standard).

Reference target: Spikey Hair - Cerulean.png
- Crisp athletic short spiky commuter crop:
  * Smooth, sleek frontal hair mass rising cleanly from a flush open-forehead athletic hairline
    with refined short triangular hairline notches (completely covering MannequinBody's painted
    scalp cap at front/temples/nape, ZERO air tunnel, ZERO bumpy artichoke rows).
  * Compact, broad-based, sharp-pointed triangular directional anime spikes anchored deeply into
    the upper crown and upper-rear crown: pointed tips form the crisp jagged mountain-ridge top
    silhouette from Front, 3/4, Side, and Back (ZERO foreshortened rounded humps, ZERO cat ears,
    ZERO sky-gap floating whiskers, ZERO sticking-out side wings or floating ahoge).
  * Closely tapered sleek athletic sides, crisp short sideburns, and clean short feathered nape
    (`z ~ 1.530`, >7 cm above the burgundy-sand collar at `z = 1.46` during Medium walk).
- ZERO monolithic outer dome slab with painted straight lines; ZERO floating disconnected spikes.
- Honey-blonde anti-striping: harmonized outer back/side base strands onto ONE uniform radial
  surface, with inverted-hull outlines disabled (`uv1.y=1.0` / `v_blender=0.0`) on ALL undersides
  (`k>=4`), `M09_InnerScalpCore`, inner under-base (`L1` above `s=0.80`), AND tucked lateral overlap
  edges (`k=0,3`) of overlapping back/side base strands.

Run via:
  npm run blender:exec -- blender/anime-people/hair/M09.blend --script blender/anime-people/hair/build_m09.py
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "M09_hair_atlas.png"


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


# ---------------------------------------------------------------------------
# EXACT MEASURED CANONICAL MAN HEAD SURFACE (Blender Z-up, baseHeight=1.7760)
# Table columns: (z, r_az0, r_az30, r_az60, r_az90, r_az120, r_az150, r_az180)
# ---------------------------------------------------------------------------
_MAN_HEAD_TABLE: list[tuple[float, float, float, float, float, float, float, float]] = [
    (1.776, 0.0040, 0.0040, 0.0040, 0.0040, 0.0040, 0.0040, 0.0040),
    (1.770, 0.0610, 0.0608, 0.0598, 0.0590, 0.0598, 0.0606, 0.0610),
    (1.760, 0.0796, 0.0790, 0.0776, 0.0764, 0.0775, 0.0789, 0.0796),
    (1.740, 0.0940, 0.0928, 0.0908, 0.0890, 0.0905, 0.0926, 0.0940),
    (1.720, 0.1118, 0.1098, 0.1062, 0.1026, 0.1056, 0.1094, 0.1116),
    (1.700, 0.1156, 0.1138, 0.1104, 0.1072, 0.1098, 0.1134, 0.1156),
    (1.680, 0.1194, 0.1178, 0.1148, 0.1118, 0.1142, 0.1174, 0.1192),
    (1.660, 0.1214, 0.1200, 0.1174, 0.1150, 0.1170, 0.1196, 0.1212),
    (1.640, 0.1200, 0.1192, 0.1174, 0.1154, 0.1168, 0.1188, 0.1198),
    (1.620, 0.1204, 0.1188, 0.1170, 0.1154, 0.1166, 0.1182, 0.1188),
    (1.600, 0.1210, 0.1168, 0.1150, 0.1122, 0.1098, 0.1094, 0.1092),
    (1.580, 0.1248, 0.1152, 0.1136, 0.1096, 0.1028, 0.0998, 0.0986),
    (1.560, 0.1124, 0.1104, 0.1054, 0.0926, 0.0815, 0.0704, 0.0654),
    (1.540, 0.1080, 0.1064, 0.0998, 0.0828, 0.0560, 0.0470, 0.0445),
    (1.525, 0.0980, 0.0960, 0.0780, 0.0640, 0.0460, 0.0425, 0.0415),
]
_AZ_STOPS = (0.0, 30.0, 60.0, 90.0, 120.0, 150.0, 180.0)


def man_skull_radius(z: float, az_deg: float) -> float:
    """Return smooth measured radial distance from (0, 0) to MannequinBody skull at (z, az_deg).

    az_deg = 0 is straight front (-Y), +90 is char left (+X), 180 is straight back (+Y).
    """
    a = abs(((az_deg + 180.0) % 360.0) - 180.0)

    def row_r(row: tuple[float, ...]) -> float:
        vals = row[1:]
        for idx in range(len(_AZ_STOPS) - 1):
            a0, a1 = _AZ_STOPS[idx], _AZ_STOPS[idx + 1]
            if a <= a1:
                t = (a - a0) / (a1 - a0)
                return vals[idx] * (1.0 - t) + vals[idx + 1] * t
        return vals[-1]

    if z >= _MAN_HEAD_TABLE[0][0]:
        return row_r(_MAN_HEAD_TABLE[0])
    if z <= _MAN_HEAD_TABLE[-1][0]:
        return row_r(_MAN_HEAD_TABLE[-1])

    for i in range(len(_MAN_HEAD_TABLE) - 1):
        z_hi = _MAN_HEAD_TABLE[i][0]
        z_lo = _MAN_HEAD_TABLE[i + 1][0]
        if z_lo <= z <= z_hi:
            t = (z_hi - z) / max(1e-6, z_hi - z_lo)
            r_hi = row_r(_MAN_HEAD_TABLE[i])
            r_lo = row_r(_MAN_HEAD_TABLE[i + 1])
            return r_hi * (1.0 - t) + r_lo * t
    return row_r(_MAN_HEAD_TABLE[-1])


def skull_point(z: float, az_deg: float, radial_offset: float = 0.0, z_offset: float = 0.0) -> Vector:
    """Evaluate a 3D point on/offset from the canonical Man skull at (z, az_deg)."""
    r = man_skull_radius(z, az_deg) + radial_offset
    az = math.radians(az_deg)
    return Vector((math.sin(az) * r, -math.cos(az) * r, z + z_offset))


def generate_m09_ink_atlas(out_path: Path, size: int = 2048) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas tailored for M09 Spiky crop.

    4 horizontal UV bands:
      - Band 0 [0.00..0.16]: Scalp core seal (luminous base, zero stripes).
      - Band 1 [0.16..0.42]: Flush under-base & closely tapered athletic side/nape fade.
      - Band 2 [0.42..0.72]: Harmonized outer base crown/side/nape strands (luminous base + silky
                             crown highlight + subtle lower athletic fade; ZERO vertical striping!).
      - Band 3 [0.72..1.00]: Hero sculpted triangular spikes & hairline tufts (crisp dark anime ink
                             borders framing each spike silhouette, silky crest gleam, seamless root).
    """
    pixels = [0.0] * (size * size * 4)

    b0_end = int(size * 0.16)
    b1_end = int(size * 0.42)
    b2_end = int(size * 0.72)

    def eval_base_strand(
        u_local: float,
        v_top: float,
        base_tone: float,
        halo_amp: float,
        edge_ink_str: float,
        border_w: float,
        taper_fade_str: float,
    ) -> float:
        root_ao = (1.0 - smoothstep(0.0, 0.09, v_top)) * 0.05
        lower_fade = smoothstep(0.70, 0.98, v_top) * taper_fade_str
        tone = base_tone - root_ao - lower_fade

        # Very soft silky sheen texture (zero harsh vertical lines in Honey blonde!)
        sub_rib = 0.014 * math.cos((u_local - 0.5) * math.pi * 6.0)
        tone += sub_rib

        # Luminous anime upper-crown highlight sheen band + gentle secondary sheen
        halo_u = 1.0 - smoothstep(0.26, 0.48, abs(u_local - 0.50))
        halo_crown = math.exp(-(((v_top - (0.26 + 0.008 * math.sin((u_local - 0.5) * math.pi * 2.0))) / 0.072) ** 2))
        halo_mid = math.exp(-(((v_top - 0.58) / 0.090) ** 2)) * 0.34
        tone += halo_amp * (halo_crown + halo_mid) * halo_u

        # Subtle athletic twin-line razor taper accent on lower sides (echoes Cerulean ref!)
        if taper_fade_str > 0.06 and 0.76 <= v_top <= 0.91:
            band_a = math.exp(-(((v_top - 0.805) / 0.011) ** 2))
            band_b = math.exp(-(((v_top - 0.855) / 0.010) ** 2))
            tone -= (band_a + band_b) * 0.050

        # Minimal bevel on upper/mid overlapping crown; crisp tip border at hem
        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.02, 0.14, edge_dist)) * 0.028 * smoothstep(0.45, 0.80, v_top)

        tip_ink_ramp = smoothstep(0.68, 0.90, v_top)
        edge_ink = (1.0 - smoothstep(border_w * 0.45, border_w * 1.15, edge_dist)) * edge_ink_str * tip_ink_ramp
        ink = edge_ink
        if v_top > 0.950:
            ink = max(ink, smoothstep(0.950, 0.992, v_top) * 0.62)

        return tone * (1.0 - ink) + 0.050 * ink

    def eval_spike_strand(u_local: float, v_top: float) -> float:
        # Seamless luminous cel match at base -> bright sculpted crest -> crisp dark tip border
        root_blend = (1.0 - smoothstep(0.0, 0.16, v_top)) * 0.03
        tip_depth = smoothstep(0.80, 1.0, v_top) * 0.05
        tone = 0.72 - root_blend - tip_depth

        # Smooth anime cel ridge highlight along triangular spike face
        ridge = math.exp(-(((u_local - 0.50) / 0.28) ** 2))
        spike_halo = math.exp(-(((v_top - 0.40) / 0.16) ** 2))
        tone += 0.050 * ridge * smoothstep(0.12, 0.34, v_top) * (1.0 - smoothstep(0.80, 1.0, v_top))
        tone += 0.19 * spike_halo * (0.45 + 0.55 * ridge)

        # Clean bevel framing the bold anime ink silhouette border
        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.03, 0.20, edge_dist)) * 0.068 * smoothstep(0.14, 0.36, v_top)

        # Crisp bold anime ink borders along spike flanks (faded out at buried root!)
        root_ink_fade = smoothstep(0.16, 0.36, v_top)
        bw = 0.024 * (1.0 - 0.14 * smoothstep(0.84, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.48, bw * 1.18, edge_dist)) * 0.86 * root_ink_fade

        ink = edge_ink
        if v_top > 0.920:
            ink = max(ink, smoothstep(0.920, 0.988, v_top) * 0.82)

        return tone * (1.0 - ink) + 0.046 * ink

    for py in range(size):
        v_bl = (py + 0.5) / size
        v_top = 1.0 - v_bl
        row_off = py * size * 4

        for px in range(size):
            if px < b0_end:
                final_tone = 0.64 - 0.06 * v_top
            elif px < b1_end:
                u_l = (px - b0_end + 0.5) / max(1, b1_end - b0_end)
                final_tone = eval_base_strand(
                    u_l, v_top,
                    base_tone=0.67,
                    halo_amp=0.14,
                    edge_ink_str=0.28,
                    border_w=0.017,
                    taper_fade_str=0.09,
                )
            elif px < b2_end:
                u_l = (px - b1_end + 0.5) / max(1, b2_end - b1_end)
                final_tone = eval_base_strand(
                    u_l, v_top,
                    base_tone=0.71,
                    halo_amp=0.20,
                    edge_ink_str=0.40,
                    border_w=0.018,
                    taper_fade_str=0.07,
                )
            else:
                u_l = (px - b2_end + 0.5) / max(1, size - b2_end)
                final_tone = eval_spike_strand(u_l, v_top)

            r, g, b, a = tone_to_srgb_hair(final_tone)
            idx = row_off + px * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

    old_img = bpy.data.images.get("M09_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("M09_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


def hairline_z_at_az(az_deg: float) -> float:
    """Exact hairline Z around canonical Man head — completely covers MannequinBody's painted scalp."""
    a = abs(((az_deg + 180.0) % 360.0) - 180.0)
    stops = [
        (0.0,   1.678),
        (22.0,  1.679),
        (38.0,  1.676),
        (50.0,  1.658),
        (62.0,  1.628),
        (74.0,  1.594),
        (88.0,  1.568),
        (106.0, 1.546),
        (128.0, 1.536),
        (154.0, 1.533),
        (180.0, 1.531),
    ]
    for i in range(len(stops) - 1):
        a0, z0 = stops[i]
        a1, z1 = stops[i + 1]
        if a <= a1:
            t = smoothstep(a0, a1, a)
            return z0 * (1.0 - t) + z1 * t
    return stops[-1][1]


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact skull-hugging inner scalp core (`OutlineTaper=1.0`, `v_blender=0.0` everywhere)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 30
    segs_v = 9
    apex_z = 1.7788

    grid: list[list[bmesh.types.BMVert]] = []
    for iv in range(segs_v + 1):
        t = iv / segs_v
        row = []
        for iu in range(segs_u + 1):
            az_deg = (iu / segs_u) * 360.0
            a_abs = abs(((az_deg + 180.0) % 360.0) - 180.0)
            inset = 0.0055 * (1.0 - smoothstep(35.0, 80.0, a_abs)) + 0.0045 * smoothstep(35.0, 80.0, a_abs)
            z_bot = hairline_z_at_az(az_deg) + inset
            t_cur = 1.0 - math.cos(t * math.pi * 0.5)
            z = apex_z * (1.0 - t_cur) + z_bot * t_cur
            off = 0.0026 * (1.0 - 0.35 * t)
            if iv == 0:
                p = Vector((0.0, 0.003, apex_z))
            else:
                p = skull_point(z, az_deg, radial_offset=off)
            row.append(bm.verts.new(p))
        grid.append(row)

    for iv in range(segs_v):
        for iu in range(segs_u):
            v00 = grid[iv][iu]
            v01 = grid[iv][iu + 1]
            v11 = grid[iv + 1][iu + 1]
            v10 = grid[iv + 1][iu]
            u0 = 0.01 + (iu / segs_u) * 0.14
            u1 = 0.01 + ((iu + 1) / segs_u) * 0.14
            v_hi = 1.0 - (iv / segs_v)
            v_lo = 1.0 - ((iv + 1) / segs_v)
            if iv == 0:
                f = bm.faces.new((v00, v11, v10))
                uvs = ((0.5 * (u0 + u1), 1.0), (u1, v_lo), (u0, v_lo))
            else:
                f = bm.faces.new((v00, v01, v11, v10))
                uvs = ((u0, v_hi), (u1, v_hi), (u1, v_lo), (u0, v_lo))
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("M09_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("M09_InnerScalpCore", mesh)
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
    uv_band: tuple[float, float] = (0.425, 0.715),
    samples_per_seg: int = 2,
    base_half_width: float = 0.026,
    thickness: float = 0.0044,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.22,
    suppress_outline_until_t: float = 0.0,
    suppress_side_edge_outline_until_t: float = 0.0,
    head_center: tuple[float, float, float] = (0.0, 0.002, 1.652),
    profile_mode: str = "base",
    dome_sag_strength: float = 1.0,
    cap_tip: bool = False,
    custom_out_hint: Vector | None = None,
) -> bpy.types.Object:
    """Build a solid, twist-free continuous anime hair strand or crisp pyramidal spike."""
    pts_in = [Vector(p[0]) for p in ctrl_points]
    rads_in = [float(p[1]) for p in ctrl_points]
    tilts_in = [float(p[2]) for p in ctrl_points]

    sampled = eval_catmull_rom(pts_in, samples_per_seg)
    m = len(sampled)

    if profile_mode == "spike":
        # Crisp pyramidal anime spike: sharp faceted crest + clean triangular flanks
        prof = [
            (-1.00, -0.14, 0.00),
            (-0.48,  0.54, 0.25),
            ( 0.00,  1.00, 0.50),
            ( 0.48,  0.54, 0.75),
            ( 1.00, -0.14, 1.00),
            ( 0.00, -0.34, 0.50),
        ]
    elif profile_mode == "flat":
        prof = [
            (-1.00, -0.08, 0.00),
            (-0.55,  0.64, 0.23),
            ( 0.00,  0.88, 0.50),
            ( 0.55,  0.64, 0.77),
            ( 1.00, -0.08, 1.00),
            ( 0.00, -0.30, 0.50),
        ]
    else:
        prof = [
            (-1.00, -0.12, 0.00),
            (-0.52,  0.72, 0.24),
            ( 0.00,  1.00, 0.50),
            ( 0.52,  0.72, 0.76),
            ( 1.00, -0.12, 1.00),
            ( 0.00, -0.36, 0.50),
        ]

    n_prof = len(prof)
    u_min, u_max = uv_band
    u_span = u_max - u_min

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    hc = Vector(head_center)
    rings: list[list[bmesh.types.BMVert]] = []
    t_vals: list[float] = []
    prev_x_axis: Vector | None = None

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
            sph_dir = co - hc
            if sph_dir.length_squared > 1e-6:
                sph_dir.normalize()
            else:
                sph_dir = Vector((0.0, 0.0, 1.0))

            radial_xy = Vector((co.x - hc.x, co.y - hc.y, 0.0))
            if radial_xy.length_squared > 1e-6:
                radial_xy.normalize()
            else:
                radial_xy = Vector((0.0, -1.0, 0.0))

            crown_w = smoothstep(1.62, 1.75, co.z)
            out_dir = radial_xy * (1.0 - crown_w) + sph_dir * crown_w
            if out_dir.length_squared > 1e-6:
                out_dir.normalize()
            else:
                out_dir = Vector((0.0, 0.0, 1.0))

        out_ax = out_dir - tang * out_dir.dot(tang)
        if out_ax.length_squared < 1e-7:
            ref_up = Vector((0.0, -1.0, 0.0)) if abs(tang.y) < 0.85 else Vector((0.0, 0.0, 1.0))
            out_ax = ref_up - tang * ref_up.dot(tang)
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
        if profile_mode == "spike":
            th = thickness * (0.12 + 0.88 * min(1.12, r_val))
        else:
            th = thickness * (0.28 + 0.72 * min(1.12, r_val))

        ring = []
        sag_k = dome_sag_strength * smoothstep(1.58, 1.74, co.z)
        for px, py, _ua in prof:
            d_lat = px * w
            sag = (d_lat * d_lat) / (2.0 * 0.118) * sag_k
            v_co = co + x_ax * d_lat + out_ax * (py * th - sag)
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
            root_fade = (1.0 - smoothstep(0.0, root_outline_fade_t, t_v)) * 0.92
            base_t = taper_outline + (1.0 - taper_outline) * root_fade
        tip_fade = smoothstep(0.92, 1.0, t_v) * 0.22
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

    if cap_tip and m >= 2:
        last_co = sampled[-1][0]
        tang_end = (sampled[-1][0] - sampled[-2][0]).normalized()
        apex_v = bm.verts.new(last_co + tang_end * 0.0024)
        r_last = rings[-1]
        for k in range(n_prof):
            nk = (k + 1) % n_prof
            f = bm.faces.new((r_last[k], r_last[nk], apex_v))
            ft = 1.0 if k >= 4 else calc_taper(1.0, suppress_outline_until_t)
            u_k = u_min + (prof[k][2] if k < 4 else 0.5) * u_span
            u_nk = u_min + (prof[nk][2] if k < 4 else 0.5) * u_span
            f.loops[0][uv_layer].uv = (u_k, 0.02)
            f.loops[1][uv_layer].uv = (u_nk, 0.02)
            f.loops[2][uv_layer].uv = (u_min + 0.5 * u_span, 0.00)
            for lp in f.loops:
                lp[taper_layer].uv = (1.0, 1.0 - ft)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)
    return obj


def build_base_crop_strand(
    name: str,
    az_deg: float,
    z_bottom: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float,
    thickness: float,
    crown_offset: float,
    taper_offset: float,
    az_drift_deg: float = 0.0,
    root_xy: tuple[float, float] = (0.0, 0.010),
    is_outer: bool = True,
) -> bpy.types.Object:
    """Build one continuous flush crown-to-hairline sculpted base strand hugging the Man skull."""
    s_stops = [0.00, 0.14, 0.32, 0.54, 0.74, 0.88, 0.96, 1.00]
    w_prof  = [0.46, 0.88, 1.06, 1.06, 1.00, 0.84, 0.52, 0.14]

    apex_z = 1.7760 + crown_offset
    ctrl: list[tuple[tuple[float, float, float], float, float]] = []

    for s, w in zip(s_stops, w_prof):
        az_cur = az_deg + az_drift_deg * smoothstep(0.20, 0.95, s)
        t_arc = 1.0 - math.cos(s * math.pi * 0.5)
        z = apex_z * (1.0 - t_arc) + z_bottom * t_arc

        rad_off = crown_offset * (1.0 - smoothstep(0.22, 0.92, s)) + taper_offset * smoothstep(0.22, 0.92, s)
        p_surf = skull_point(z, az_cur, radial_offset=rad_off)

        root_b = smoothstep(0.0, 0.24, s)
        p = Vector((
            root_xy[0] * (1.0 - root_b) + p_surf.x * root_b,
            root_xy[1] * (1.0 - root_b) + p_surf.y * root_b,
            apex_z * (1.0 - root_b) + p_surf.z * root_b,
        ))
        ctrl.append(((p.x, p.y, p.z), w, 0.0))

    if is_outer:
        suppress_t = 0.0
        suppress_side_t = 0.86
        eff_taper = 0.02
        root_fade = 0.22
    else:
        suppress_t = 0.82
        suppress_side_t = 1.0
        eff_taper = 0.08
        root_fade = 0.26

    return add_continuous_lock(
        name=name,
        ctrl_points=ctrl,
        hair_col=hair_col,
        hair_mat=hair_mat,
        uv_band=uv_band,
        samples_per_seg=2,
        base_half_width=half_width,
        thickness=thickness,
        taper_outline=eff_taper,
        root_outline_fade_t=root_fade,
        suppress_outline_until_t=suppress_t,
        suppress_side_edge_outline_until_t=suppress_side_t,
        profile_mode="flat",
        dome_sag_strength=1.0,
    )


def build_triangular_crown_spike(
    name: str,
    base_pt: tuple[float, float, float],
    tip_pt: tuple[float, float, float],
    half_width: float,
    thickness: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    bow_vec: tuple[float, float, float] = (0.0, 0.0, 0.0),
    out_hint: tuple[float, float, float] | None = None,
    tilt_deg: float = 0.0,
    root_outline_fade_t: float = 0.30,
) -> bpy.types.Object:
    """Build a crisp, broad-based, straight-to-gently-swept triangular anime crown spike.

    Crucially, the pointed `tip_pt` IS the true outer apex of the spike (NO curving back down
    behind its own spine!), so from Front, 3/4, Side, AND Back every spike reads as a razor-sharp
    triangular anime peak matching Spikey Hair - Cerulean.png — zero rounded humps, zero air gaps!
    """
    p0 = Vector(base_pt)
    p1 = Vector(tip_pt)
    bv = Vector(bow_vec)

    # 4 clean points from broad deeply-rooted base tapering straight & crisply to sharp triangular tip
    stops = [
        (0.00, 1.00, 0.0),
        (0.32, 0.90, tilt_deg * 0.35),
        (0.68, 0.48, tilt_deg * 0.75),
        (1.00, 0.05, tilt_deg),
    ]
    ctrl = []
    for s, w, tlt in stops:
        co = p0 * (1.0 - s) + p1 * s + bv * math.sin(s * math.pi)
        ctrl.append(((co.x, co.y, co.z), w, tlt))

    hint_v = Vector(out_hint) if out_hint is not None else None
    return add_continuous_lock(
        name=name,
        ctrl_points=ctrl,
        hair_col=hair_col,
        hair_mat=hair_mat,
        uv_band=uv_band,
        samples_per_seg=2,
        base_half_width=half_width,
        thickness=thickness,
        taper_outline=0.0,
        root_outline_fade_t=root_outline_fade_t,
        suppress_outline_until_t=0.0,
        suppress_side_edge_outline_until_t=0.22,
        profile_mode="spike",
        dome_sag_strength=0.12,
        cap_tip=True,
        custom_out_hint=hint_v,
    )


def build_hairline_tuft(
    name: str,
    az_root_deg: float,
    z_root: float,
    az_tip_deg: float,
    z_tip: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.0155,
    thickness: float = 0.0032,
    radial_clear: float = 0.0046,
    tilt_deg: float = 0.0,
) -> bpy.types.Object:
    """Build a seamless flush forehead/temple hairline notch tuft (clean open athletic brow!).

    Roots embed flush inside the L2 frontal mass (`suppress_outline_until_t=0.62`) so zero
    horizontal petal/seam step appears across the forehead while tips carve crisp hairline notches.
    """
    s_stops = [0.00, 0.34, 0.68, 0.90, 1.00]
    w_prof  = [0.82, 1.00, 0.78, 0.36, 0.05]
    ctrl = []
    for s, w in zip(s_stops, w_prof):
        az = az_root_deg * (1.0 - s) + az_tip_deg * s
        z = z_root * (1.0 - s) + z_tip * s
        # Buried slightly behind L2 front mass at root, emerging smoothly to flush hairline tip!
        r_off = (radial_clear - 0.0012) * (1.0 - smoothstep(0.0, 0.55, s)) + (radial_clear * 0.96) * smoothstep(0.0, 0.55, s)
        p = skull_point(z, az, radial_offset=r_off)
        ctrl.append(((p.x, p.y, p.z), w, tilt_deg * s))

    return add_continuous_lock(
        name=name,
        ctrl_points=ctrl,
        hair_col=hair_col,
        hair_mat=hair_mat,
        uv_band=uv_band,
        samples_per_seg=2,
        base_half_width=half_width,
        thickness=thickness,
        taper_outline=0.04,
        root_outline_fade_t=0.42,
        suppress_outline_until_t=0.62,
        suppress_side_edge_outline_until_t=0.72,
        profile_mode="flat",
        dome_sag_strength=0.95,
        cap_tip=True,
    )


def build_feathered_back_strand(
    name: str,
    az_deg: float,
    z_root: float,
    z_tip: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.023,
    thickness: float = 0.0046,
    tip_lift: float = 0.005,
    az_drift: float = 0.0,
) -> bpy.types.Object:
    """Sleek layered mid-back feathered strand hugging the occipital curve cleanly (Honey-blonde safe!)."""
    s_stops = [0.00, 0.30, 0.62, 0.86, 1.00]
    w_prof  = [0.76, 1.02, 0.88, 0.48, 0.06]
    ctrl = []
    for s, w in zip(s_stops, w_prof):
        az = az_deg + az_drift * s
        z = z_root * (1.0 - s) + z_tip * s
        r_off = 0.0046 * (1.0 - s) + (0.0054 + tip_lift * (s ** 1.8)) * s
        p = skull_point(z, az, radial_offset=r_off)
        ctrl.append(((p.x, p.y, p.z), w, 0.0))

    return add_continuous_lock(
        name=name,
        ctrl_points=ctrl,
        hair_col=hair_col,
        hair_mat=hair_mat,
        uv_band=uv_band,
        samples_per_seg=2,
        base_half_width=half_width,
        thickness=thickness,
        taper_outline=0.04,
        root_outline_fade_t=0.40,
        suppress_outline_until_t=0.64,
        suppress_side_edge_outline_until_t=0.78,
        profile_mode="flat",
        dome_sag_strength=0.88,
        cap_tip=True,
    )


def build_m09() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_m09_ink_atlas(ATLAS_PATH, size=2048)

    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_INNER = (0.165, 0.415)
    BAND_OUTER = (0.425, 0.715)
    BAND_SPIKE = (0.725, 0.995)

    # ------------------------------------------------------------------
    # LAYER 0 — COMPACT HIDDEN INNER SCALP CORE (OutlineTaper=1.0)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # LAYER 1 — FLUSH UNDER-BASE SEAM-SEAL STRANDS (12 continuous strands)
    # ------------------------------------------------------------------
    l1_specs = [
        ("M09_L1_BackC",   180.0, 1.531, 0.048,  0.0),
        ("M09_L1_BackL1",  150.0, 1.534, 0.046, -1.0),
        ("M09_L1_BackR1",  210.0, 1.534, 0.046,  1.0),
        ("M09_L1_BackL2",  120.0, 1.540, 0.045,  1.5),
        ("M09_L1_BackR2",  240.0, 1.540, 0.045, -1.5),
        ("M09_L1_SideL",    92.0, 1.564, 0.042,  2.0),
        ("M09_L1_SideR",   268.0, 1.564, 0.042, -2.0),
        ("M09_L1_TempleL",  66.0, 1.608, 0.036,  2.5),
        ("M09_L1_TempleR", 294.0, 1.608, 0.036, -2.5),
        ("M09_L1_FrontL",   28.0, 1.680, 0.044,  0.5),
        ("M09_L1_FrontR",  332.0, 1.680, 0.044, -0.5),
        ("M09_L1_FrontC",    0.0, 1.680, 0.046,  0.0),
    ]
    for name, az, zb, hw, drift in l1_specs:
        build_base_crop_strand(
            name=name, az_deg=az, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0038,
            crown_offset=0.0050, taper_offset=0.0028,
            az_drift_deg=drift, is_outer=False,
        )

    # ------------------------------------------------------------------
    # LAYER 2 — HARMONIZED OUTER BASE CROP STRANDS (18 continuous flush strands)
    # Sleek, unified, closely tapered athletic head contour with smooth frontal sweep,
    # crisp close-cropped sides, and clean short nape (z=1.530, >7 cm above collar!).
    # ------------------------------------------------------------------
    l2_specs = [
        ("M09_L2_BackC",    180.0, 1.530, 0.032,  0.0),
        ("M09_L2_BackL1",   160.0, 1.532, 0.031, -0.5),
        ("M09_L2_BackR1",   200.0, 1.532, 0.031,  0.5),
        ("M09_L2_BackL2",   140.0, 1.536, 0.031,  0.5),
        ("M09_L2_BackR2",   220.0, 1.536, 0.031, -0.5),
        ("M09_L2_BackL3",   120.0, 1.542, 0.030,  1.0),
        ("M09_L2_BackR3",   240.0, 1.542, 0.030, -1.0),
        ("M09_L2_SideL1",   100.0, 1.554, 0.029,  1.5),
        ("M09_L2_SideR1",   260.0, 1.554, 0.029, -1.5),
        ("M09_L2_SideL2",    82.0, 1.576, 0.028,  2.0),
        ("M09_L2_SideR2",   278.0, 1.576, 0.028, -2.0),
        ("M09_L2_TempleL",   68.0, 1.602, 0.025,  2.0),
        ("M09_L2_TempleR",  292.0, 1.602, 0.025, -2.0),
        ("M09_L2_CornerL",   52.0, 1.652, 0.026,  3.0),
        ("M09_L2_CornerR",  308.0, 1.652, 0.026, -3.0),
        ("M09_L2_FrontL",    26.0, 1.680, 0.038,  1.0),
        ("M09_L2_FrontR",   334.0, 1.680, 0.038, -1.0),
        ("M09_L2_FrontC",     0.0, 1.680, 0.038,  0.0),
    ]
    for name, az, zb, hw, drift in l2_specs:
        build_base_crop_strand(
            name=name, az_deg=az, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_OUTER,
            half_width=hw, thickness=0.0044,
            crown_offset=0.0074, taper_offset=0.0038,
            az_drift_deg=drift, is_outer=True,
        )

    # ------------------------------------------------------------------
    # LAYER 3 — SEAMLESS FLUSH FOREHEAD HAIRLINE NOTCHES & SIDEBURNS (11 tufts)
    # Uses BAND_OUTER and buried upper roots so ZERO horizontal petal seam shows across
    # the forehead, while the lower tips carve the crisp athletic hairline of Cerulean ref!
    # ------------------------------------------------------------------
    hairline_specs = [
        ("M09_L3_HL_Center",    -2.0, 1.738,   1.5, 1.674, 0.0160, 0.0032,  1.5),
        ("M09_L3_HL_L1",        14.0, 1.740,  15.0, 1.678, 0.0160, 0.0032,  2.5),
        ("M09_L3_HL_R1",       -15.0, 1.740, -16.0, 1.677, 0.0160, 0.0032, -2.5),
        ("M09_L3_HL_L2",        29.0, 1.736,  30.0, 1.676, 0.0155, 0.0032,  3.5),
        ("M09_L3_HL_R2",       -30.0, 1.736, -31.0, 1.677, 0.0155, 0.0032, -3.5),
        ("M09_L3_HL_L3",        43.0, 1.726,  45.0, 1.666, 0.0150, 0.0032,  3.5),
        ("M09_L3_HL_R3",       -43.0, 1.726, -45.0, 1.666, 0.0150, 0.0032, -3.5),
        ("M09_L3_HL_TempL",     55.0, 1.696,  60.0, 1.628, 0.0150, 0.0032,  2.5),
        ("M09_L3_HL_TempR",    -55.0, 1.696, -60.0, 1.628, 0.0150, 0.0032, -2.5),
        ("M09_L3_SideburnL",    68.0, 1.648,  74.0, 1.588, 0.0140, 0.0032,  1.5),
        ("M09_L3_SideburnR",   -68.0, 1.648, -74.0, 1.588, 0.0140, 0.0032, -1.5),
    ]
    for name, az_r, z_r, az_t, z_t, hw, th, tlt in hairline_specs:
        build_hairline_tuft(
            name=name, az_root_deg=az_r, z_root=z_r, az_tip_deg=az_t, z_tip=z_t,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_OUTER,
            half_width=hw, thickness=th, radial_clear=0.0046, tilt_deg=tlt,
        )

    # ------------------------------------------------------------------
    # LAYER 4 — CRISP 3D PYRAMIDAL ANIME CROWN SPIKES (19 cohesive peaks!)
    # Sculpted with full 3D pyramidal thickness (0.014-0.0175) and angled facets so every
    # spike reads as a bold, solid, crisp triangular anime peak from Front, 3/4, Side, AND
    # Back — ZERO thin needle blades in side.png, ZERO corner horns in front.png!
    # ------------------------------------------------------------------
    crown_spikes = [
        # (name, base_pt, tip_pt, hw, th, bow_vec, out_hint, tilt_deg)

        # --- TIER 1: Subtle Crisp Interior Front-Crown V-Ridges (2 sleek angular creases like ref!) ---
        ("M09_L4_FrontV_L",
         ( 0.032, -0.092, 1.730), ( 0.044, -0.070, 1.771),
         0.023, 0.0085, ( 0.002, -0.006, 0.003), ( 0.25, -0.92, 0.28),  4.0),
        ("M09_L4_FrontV_R",
         (-0.044, -0.088, 1.730), (-0.054, -0.064, 1.768),
         0.022, 0.0082, (-0.002, -0.005, 0.003), (-0.30, -0.90, 0.28), -4.0),

        # --- TIER 2: Main Crown Mountain-Ridge Silhouette Peaks (full 3D sculpted anime pyramids!) ---
        # Center-apex hero peak (broad sculptural pyramid — crisp bold triangle from Front AND Side!)
        ("M09_L4_Peak_Apex",
         (-0.002, -0.024, 1.758), ( 0.014,  0.008, 1.798),
         0.029, 0.0175, ( 0.000, -0.004, 0.003), ( 0.35, -0.88, 0.30),  2.0),
        # Center-front jagged peak
        ("M09_L4_Peak_FrontC",
         (-0.012, -0.068, 1.744), (-0.026, -0.036, 1.786),
         0.027, 0.0160, (-0.002, -0.004, 0.003), (-0.36, -0.88, 0.28), -3.0),
        # Left-upper silhouette peak
        ("M09_L4_Peak_TopL",
         ( 0.036, -0.046, 1.750), ( 0.054, -0.008, 1.791),
         0.027, 0.0155, ( 0.002, -0.003, 0.003), ( 0.42, -0.85, 0.30),  6.0),
        # Right-upper silhouette peak
        ("M09_L4_Peak_TopR",
         (-0.040, -0.042, 1.750), (-0.064, -0.003, 1.785),
         0.027, 0.0155, (-0.002, -0.003, 0.003), (-0.42, -0.85, 0.30), -6.0),
        # Left upper-corner athletic peak (tucked cleanly — crisp squared corner, NO side horn!)
        ("M09_L4_Peak_CornerL",
         ( 0.066, -0.036, 1.736), ( 0.088, -0.006, 1.778),
         0.024, 0.0125, ( 0.003, -0.002, 0.002), ( 0.52, -0.78, 0.34),  6.0),
        # Right upper-corner athletic peak
        ("M09_L4_Peak_CornerR",
         (-0.066, -0.036, 1.736), (-0.086, -0.008, 1.776),
         0.024, 0.0125, (-0.003, -0.002, 0.002), (-0.52, -0.78, 0.34), -6.0),

        # --- TIER 3: Mid-Back Crown Upper Silhouette Peaks (broad 3D pyramids in Side & Back!) ---
        ("M09_L4_Peak_BackApex",
         ( 0.002,  0.020, 1.758), (-0.014,  0.064, 1.791),
         0.028, 0.0168, ( 0.000,  0.002, 0.003), ( 0.25,  0.52, 0.82), -2.0),
        ("M09_L4_Peak_BackUL",
         ( 0.042,  0.016, 1.752), ( 0.060,  0.048, 1.790),
         0.026, 0.0142, ( 0.002,  0.002, 0.003), ( 0.42,  0.52, 0.74),  5.0),
        ("M09_L4_Peak_BackUR",
         (-0.042,  0.016, 1.752), (-0.058,  0.048, 1.788),
         0.026, 0.0142, (-0.002,  0.002, 0.003), (-0.42,  0.52, 0.74), -5.0),
        # Side-rear corner blend peaks (sleek athletic contour, NO protruding ears!)
        ("M09_L4_Peak_SideBackL",
         ( 0.074,  0.014, 1.730), ( 0.095,  0.044, 1.762),
         0.022, 0.0110, ( 0.002,  0.002, 0.002), ( 0.65,  0.52, 0.55),  5.0),
        ("M09_L4_Peak_SideBackR",
         (-0.074,  0.014, 1.730), (-0.094,  0.044, 1.760),
         0.022, 0.0110, (-0.002,  0.002, 0.002), (-0.65,  0.52, 0.55), -5.0),

        # --- TIER 4: Crisp Stepped Upper-Rear Backward Spikes (broad sculptural rear teeth!) ---
        ("M09_L4_RearStep_C1",
         (-0.002,  0.064, 1.744), ( 0.002,  0.112, 1.776),
         0.027, 0.0145, ( 0.000,  0.003, 0.003), ( 0.20,  0.74, 0.64),  2.0),
        ("M09_L4_RearStep_L1",
         ( 0.044,  0.054, 1.738), ( 0.068,  0.098, 1.764),
         0.024, 0.0120, ( 0.002,  0.002, 0.002), ( 0.44,  0.70, 0.56),  5.0),
        ("M09_L4_RearStep_R1",
         (-0.044,  0.054, 1.738), (-0.066,  0.098, 1.762),
         0.024, 0.0120, (-0.002,  0.002, 0.002), (-0.44,  0.70, 0.56), -5.0),
        # Lower-step occipital short backward peak
        ("M09_L4_RearStep_C2",
         ( 0.002,  0.092, 1.714), (-0.002,  0.134, 1.734),
         0.025, 0.0122, ( 0.000,  0.003, 0.002), ( 0.16,  0.85, 0.50), -2.0),
        ("M09_L4_RearStep_L2",
         ( 0.052,  0.080, 1.708), ( 0.074,  0.118, 1.724),
         0.022, 0.0102, ( 0.002,  0.002, 0.002), ( 0.48,  0.80, 0.36),  5.0),
        ("M09_L4_RearStep_R2",
         (-0.052,  0.080, 1.708), (-0.072,  0.118, 1.722),
         0.022, 0.0102, (-0.002,  0.002, 0.002), (-0.48,  0.80, 0.36), -5.0),
    ]
    for name, bpt, tpt, hw, th, bv, oh, tlt in crown_spikes:
        build_triangular_crown_spike(
            name=name, base_pt=bpt, tip_pt=tpt,
            half_width=hw, thickness=th,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_SPIKE,
            bow_vec=bv, out_hint=oh, tilt_deg=tlt,
        )

    # --- TIER 5: Mid-Back Sleek Feathered Layer Strands (5 flush tapered rear layers!) ---
    back_feather = [
        ("M09_L4_BackFeather_C",  180.0, 1.718, 1.608, 0.024, 0.0048, 0.005,  0.0),
        ("M09_L4_BackFeather_L1", 154.0, 1.714, 1.612, 0.023, 0.0046, 0.004, -2.0),
        ("M09_L4_BackFeather_R1", 206.0, 1.714, 1.612, 0.023, 0.0046, 0.004,  2.0),
        ("M09_L4_BackFeather_L2", 128.0, 1.710, 1.618, 0.021, 0.0044, 0.004, -3.0),
        ("M09_L4_BackFeather_R2", 232.0, 1.710, 1.618, 0.021, 0.0044, 0.004,  3.0),
    ]
    for name, az, zr, zt, hw, th, lift, dr in back_feather:
        build_feathered_back_strand(
            name=name, az_deg=az, z_root=zr, z_tip=zt,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_OUTER,
            half_width=hw, thickness=th, tip_lift=lift, az_drift=dr,
        )

    bpy.ops.wm.save_mainfile()
    print(f"M09_V4_BUILT objects={len(hair_col.objects)} atlas={atlas_path}")


if __name__ == "__main__":
    build_m09()
