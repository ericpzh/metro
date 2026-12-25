"""Author Phase 1 male hairstyle M10 (Comma part — Sun-Veiled Stealth Short Hair, v2).

Sculpted to the approved F01 v9.2 standard + Honey-blonde anti-striping rules:
- Continuous multi-layer crown-to-tip sculpted strands over a compact hidden InnerScalpCore
  (ZERO monolithic outer dome slab with straight painted lines).
- Matches `Sun-Veiled Stealth Short Hair (Manekin).png`:
  * Sleek modern near-center asymmetric comma part with a clean rounded inverted-U forehead window.
  * Bold unified inward-sweeping C-curved comma bang on character's right (-X) + cohesive,
    softly serrated multi-strand opposing fringe sweep on character's left (+X).
  * Sleek temple-hugging feathered ear-level wings (stronger asymmetric flare on +X, balanced on -X)
    with flush behind-sideburn coverage (zero dark hollow ear cavity in side profile) and refined
    inward-curving cheek sideburns.
  * Smooth, kink-free occiput curve tapering into a clean feathered nape (`z >= 1.508`), well clear
    of the `burgundy-sand` collar (`z=1.46`) during `Medium walk`.
- Flush skull/forehead fit (`z_apex ≈ 1.784`, smooth rounded crown dome, zero twin bumps, zero
  floating bang air tunnel, 100% outline-suppressed recessed hairline under-seal tucked 14 mm above brow).
- Bold stylized anime outlines (`taper_outline=0.0` on outer crests/bangs/comma/tips, 1024x1024
  dye-compatible `M10_hair_atlas.png` with `alpha=0.5`, `metro_hair_normal_smooth=0.85`).
- Zero Honey-blonde crown striping: harmonized outer crown ellipsoid surface; inverted-hull outlines
  disabled (`uv1.y=1.0` / `v_blender=0.0`) on ALL undersides (`k >= 4`), inner scalp core,
  sandwiched inner/mid layers (`L1..L4` above `s=0.76`), AND tucked lateral overlap edges (`k=0, 3`)
  of overlapping outer crown strands.

Run via:
  npm run blender:exec -- blender/anime-people/hair/M10.blend --script blender/anime-people/hair/build_m10.py
"""

from __future__ import annotations

import math
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ATLAS_PATH = HERE / "M10_hair_atlas.png"

# Canonical Man skull/crown ellipsoid parameters (Blender Z-up: baseHeight=1.7760, eyeHeight=1.64)
CROWN_CENTER_X = 0.0
CROWN_CENTER_Y = 0.002
CROWN_CENTER_Z = 1.6570
CROWN_RX = 0.1265
CROWN_RY_FRONT = 0.1300
CROWN_RY_BACK = 0.1318
CROWN_RZ = 0.1270  # apex_z = 1.6570 + 0.1270 = 1.7840
PART_X = -0.0055   # subtle asymmetric comma-part offset (viewer's left / character's right)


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


def generate_m10_ink_atlas(out_path: Path, size: int = 1024) -> Path:
    """Paint a 1024x1024 dye-compatible anime hair atlas for M10 (Comma part)."""
    pixels = [0.0] * (size * size * 4)

    b0_end = int(size * 0.15)
    b1_end = int(size * 0.42)
    b2_end = int(size * 0.70)

    def eval_strand_pixel(
        u_local: float,
        v_top: float,
        base_tone: float,
        halo_amp: float,
        edge_ink_strength: float,
        border_width: float,
        inner_line_strength: float,
        curve_dir: float,
        halo_v: float = 0.26,
    ) -> float:
        # Clean luminous anime cel tone with subtle root depth and gentle tip gradient
        root_ao = (1.0 - smoothstep(0.0, 0.085, v_top)) * 0.11
        tip_grad = smoothstep(0.76, 1.0, v_top) * 0.06
        tone = base_tone - root_ao - tip_grad

        # Silky longitudinal sub-strand ribbing (consistent top-to-bottom texture in light dyes)
        sub_rib = 0.028 * math.cos(
            (u_local - 0.5) * math.pi * 6.0 + curve_dir * 0.5 * math.sin(v_top * math.pi * 1.3)
        )
        tone += sub_rib

        # Crisp anime crown angel-ring highlight + secondary mid-length sheen
        halo_u_mask = 1.0 - smoothstep(0.28, 0.47, abs(u_local - 0.50))
        halo_crown = math.exp(
            -(((v_top - (halo_v + 0.014 * math.sin((u_local - 0.5) * math.pi * 2.0))) / 0.052) ** 2)
        )
        halo_mid = (
            math.exp(
                -(((v_top - (0.60 + 0.014 * math.cos((u_local - 0.5) * math.pi * 2.0))) / 0.075) ** 2)
            )
            * 0.58
        )
        tone += halo_amp * (halo_crown + halo_mid) * halo_u_mask

        # Crisp edge bevel framing bold anime ink borders
        edge_dist = min(u_local, 1.0 - u_local)
        tone -= (1.0 - smoothstep(0.024, 0.16, edge_dist)) * 0.064

        # Bold stylized anime ink border (fades softly at crown parting root, crisp down to tips)
        root_ink_fade = smoothstep(0.03, 0.12, v_top)
        bw = border_width * (1.0 - 0.14 * smoothstep(0.85, 1.0, v_top))
        edge_ink = (1.0 - smoothstep(bw * 0.46, bw * 1.15, edge_dist)) * edge_ink_strength * root_ink_fade

        # Two delicate continuous flowing interior sub-strand lines
        ink = edge_ink
        for u0, amp, freq, phase, lw0, str_mult in (
            (0.36, 0.034, 1.25, 0.20, 0.0080, 1.00),
            (0.66, 0.030, 1.35, 1.40, 0.0070, 0.74),
        ):
            if 0.09 <= v_top <= 0.93:
                t_seg = (v_top - 0.09) / 0.84
                u_curve = u0 + curve_dir * amp * math.sin(t_seg * math.pi * freq + phase)
                d_line = abs(u_local - u_curve)
                lw = lw0 * (1.0 - 0.22 * smoothstep(0.75, 1.0, t_seg))
                taper = smoothstep(0.0, 0.12, t_seg) * (1.0 - smoothstep(0.84, 1.0, t_seg))
                halo_break = 1.0 - 0.65 * halo_crown
                ink = max(
                    ink,
                    (1.0 - smoothstep(lw * 0.38, lw * 1.15, d_line))
                    * inner_line_strength
                    * str_mult
                    * taper
                    * halo_break,
                )

        # Clean anime tip ink accent
        if v_top > 0.955:
            ink = max(ink, smoothstep(0.955, 0.992, v_top) * 0.82)

        return tone * (1.0 - ink) + 0.048 * ink

    for py in range(size):
        v_bl = (py + 0.5) / size
        v_top = 1.0 - v_bl
        row_off = py * size * 4

        for px in range(size):
            if px < b0_end:
                u0 = (px + 0.5) / max(1, b0_end)
                part_crease = (
                    0.14
                    * math.exp(-(((u0 - 0.50) / 0.085) ** 2))
                    * (1.0 - smoothstep(0.22, 0.56, v_top))
                )
                final_tone = 0.60 - 0.07 * v_top - part_crease
            elif px < b1_end:
                u_l = (px - b0_end + 0.5) / max(1, b1_end - b0_end)
                final_tone = eval_strand_pixel(
                    u_l,
                    v_top,
                    base_tone=0.64,
                    halo_amp=0.14,
                    edge_ink_strength=0.62,
                    border_width=0.019,
                    inner_line_strength=0.34,
                    curve_dir=1.0,
                    halo_v=0.25,
                )
            elif px < b2_end:
                u_l = (px - b1_end + 0.5) / max(1, b2_end - b1_end)
                final_tone = eval_strand_pixel(
                    u_l,
                    v_top,
                    base_tone=0.70,
                    halo_amp=0.20,
                    edge_ink_strength=0.74,
                    border_width=0.020,
                    inner_line_strength=0.42,
                    curve_dir=-1.0,
                    halo_v=0.27,
                )
            else:
                u_l = (px - b2_end + 0.5) / max(1, size - b2_end)
                final_tone = eval_strand_pixel(
                    u_l,
                    v_top,
                    base_tone=0.74,
                    halo_amp=0.24,
                    edge_ink_strength=0.86,
                    border_width=0.022,
                    inner_line_strength=0.48,
                    curve_dir=1.0,
                    halo_v=0.28,
                )

            r, g, b, a = tone_to_srgb_hair(final_tone)
            idx = row_off + px * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

    old_img = bpy.data.images.get("M10_HairAtlas")
    if old_img:
        bpy.data.images.remove(old_img)

    img = bpy.data.images.new("M10_HairAtlas", width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


def build_hidden_scalp_core(hair_col: bpy.types.Collection, hair_mat: bpy.types.Material) -> bpy.types.Object:
    """Compact skull-hugging inner core (`OutlineTaper = 1.0` -> `v_blender = 0.0`).

    Sits ~2.5-3.5 mm outside MannequinBody skull and ~5 mm inside outer strands.
    Stops high above the forehead comma-part window (`z >= 1.702` in front) and wraps cleanly
    around the occiput down to nape `z ≈ 1.545` so zero gaps or sky slits ever appear.
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    segs_u = 24
    segs_v = 9
    cx, cy = 0.0, 0.001
    crown_z = 1.7795

    grid = []
    for iv in range(segs_v + 1):
        t = iv / segs_v
        row = []
        for iu in range(segs_u + 1):
            u_c = iu / segs_u
            ang_front = (u_c - 0.5) * 2.0 * math.pi
            az = ang_front % (2.0 * math.pi)
            abs_front = abs(ang_front)
            side_w = smoothstep(math.radians(32.0), math.radians(78.0), abs_front)
            back_w = smoothstep(math.radians(75.0), math.radians(130.0), abs_front)

            # Front stops high at ~38 deg (z ≈ 1.722) so forehead arch stays crisp & uncluttered;
            # sides reach ~88 deg; back wraps cleanly inside occiput down to nape (~112 deg).
            max_phi = (
                math.radians(38.0) * (1.0 - side_w)
                + math.radians(88.0) * side_w * (1.0 - back_w)
                + math.radians(112.0) * back_w
            )
            phi = t * max_phi
            r_x = 0.1168 * math.sin(phi)
            r_y = (0.1205 if abs_front < math.pi * 0.5 else 0.1185) * math.sin(phi)
            z = crown_z - 0.121 * (1.0 - math.cos(phi)) - 0.028 * (t ** 2.4) * back_w

            # Start occiput taper high (z < 1.665) so InnerScalpCore NEVER pokes through back layers!
            if back_w > 0.05 and z < 1.665:
                nape_t = smoothstep(1.665, 1.540, z)
                r_x *= 1.0 - 0.28 * nape_t * back_w
                r_y *= 1.0 - 0.48 * nape_t * back_w

            x = cx + math.sin(az) * r_x
            y = cy - math.cos(az) * r_y
            row.append(bm.verts.new(Vector((x, y, z))))
        grid.append(row)

    for iv in range(segs_v):
        for iu in range(segs_u):
            f = bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            u0 = 0.01 + (iu / segs_u) * 0.13
            u1 = 0.01 + ((iu + 1) / segs_u) * 0.13
            v0 = 1.0 - (iv / segs_v)
            v1 = 1.0 - ((iv + 1) / segs_v)
            for loop, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("M10_InnerScalpCoreMesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new("M10_InnerScalpCore", mesh)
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
    uv_band: tuple[float, float] = (0.705, 0.995),
    samples_per_seg: int = 3,
    base_half_width: float = 0.025,
    thickness: float = 0.0052,
    taper_outline: float = 0.0,
    root_outline_fade_t: float = 0.14,
    suppress_outline_until_t: float = 0.0,
    suppress_side_edge_outline_until_t: float = 0.0,
    crown_clamp_offset: float = 0.0,
    enable_crown_clamp: bool = True,
    flat_profile: bool = False,
    tip_thin_mult: float = 0.70,
) -> bpy.types.Object:
    """Build a solid, twist-free continuous crown-to-tip anime hair strand."""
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

    head_center = Vector((CROWN_CENTER_X, CROWN_CENTER_Y, 1.648))
    dome_center = Vector((CROWN_CENTER_X, CROWN_CENTER_Y, CROWN_CENTER_Z))
    rx_c = CROWN_RX + crown_clamp_offset
    ry_c_front = CROWN_RY_FRONT + crown_clamp_offset
    ry_c_back = CROWN_RY_BACK + crown_clamp_offset
    rz_c = CROWN_RZ + crown_clamp_offset

    for i, (co, t_along) in enumerate(sampled):
        if i == 0:
            tang = sampled[1][0] - sampled[0][0]
        elif i == m - 1:
            tang = sampled[-1][0] - sampled[-2][0]
        else:
            tang = sampled[i + 1][0] - sampled[i - 1][0]
        tang = tang.normalized() if tang.length_squared > 1e-10 else Vector((0.0, 0.0, -1.0))

        radial_xy = Vector((co.x - CROWN_CENTER_X, co.y - CROWN_CENTER_Y, 0.0))
        if radial_xy.length_squared < 1e-6:
            radial_xy = Vector((0.0, -1.0, 0.0))
        else:
            radial_xy.normalize()

        sph_dir = co - head_center
        if sph_dir.length_squared > 1e-6:
            sph_dir.normalize()
        else:
            sph_dir = Vector((0.0, 0.0, 1.0))

        crown_w = smoothstep(1.635, 1.745, co.z)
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
        tip_t = smoothstep(0.75, 1.0, t_along)
        th_scale = (1.0 - tip_t) + tip_thin_mult * tip_t
        th = thickness * (0.28 + 0.72 * min(1.12, r_val)) * th_scale

        dome_wrap = smoothstep(1.645, 1.755, co.z)
        ring = []
        for px, py, _ua in prof:
            d_lat = px * w
            sag = (d_lat * d_lat) / (2.0 * 0.125) * dome_wrap
            v_co = co + x_ax * d_lat + out_ax * (py * th - sag)
            if enable_crown_clamp and v_co.z > 1.672:
                cw = smoothstep(1.672, 1.748, v_co.z)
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
        if suppress_until >= 0.999:
            return 1.0
        if suppress_until > 0.0:
            if t_v <= suppress_until:
                return 1.0
            ramp = smoothstep(suppress_until, min(0.96, suppress_until + 0.14), t_v)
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


def back_cascade_point(
    az_deg: float,
    s: float,
    radial_offset: float,
    z_bottom: float,
    az_drift_deg: float = 0.0,
    part_y_root: float = 0.015,
    nape_tuck: float = 1.0,
    tip_flick: float = 0.0,
    side_flare: float = 0.0,
) -> Vector:
    """Evaluate a sleek short-medium male anime back/side strand from crown parting to feathered nape."""
    cx, cy = CROWN_CENTER_X, CROWN_CENTER_Y
    crown_z = CROWN_CENTER_Z + CROWN_RZ - 0.0046 + radial_offset * 0.55

    az_cur_deg = az_deg + az_drift_deg * smoothstep(0.18, 0.96, s)
    az = math.radians(az_cur_deg)

    rx_base = CROWN_RX - 0.0044 + radial_offset
    ry_base = CROWN_RY_BACK - 0.0044 + radial_offset
    rz_base = CROWN_RZ - 0.0044 + radial_offset * 0.5

    if s <= 0.46:
        u = s / 0.46
        phi = u * math.radians(82.0)
        z_dome = crown_z - rz_base * (1.0 - math.cos(phi))
        x_dome = cx + math.sin(az) * rx_base * math.sin(phi)
        y_dome = cy - math.cos(az) * ry_base * math.sin(phi)

        # Smooth crown-part convergence with zero apex bump
        root_blend = smoothstep(0.0, 0.36, u)
        x = PART_X * (1.0 - root_blend) + x_dome * root_blend
        y = part_y_root * (1.0 - root_blend) + y_dome * root_blend
        z = (crown_z - 0.0022) * (1.0 - root_blend) + z_dome * root_blend
        return Vector((x, y, z))

    # Lower occiput -> sleek feathered nape (s in (0.46, 1.0])
    u_fall = (s - 0.46) / 0.54
    phi_j = math.radians(82.0)
    z_join = crown_z - rz_base * (1.0 - math.cos(phi_j))
    rx_join = rx_base * math.sin(phi_j)
    ry_join = ry_base * math.sin(phi_j)

    z = z_join * (1.0 - u_fall) + z_bottom * u_fall

    # Clean, smooth, kink-free occiput taper into the neck (fuller upper occiput, sleek nape!)
    occiput_tuck = smoothstep(0.14, 0.96, u_fall) ** 1.15
    tuck_y = 0.056 * occiput_tuck * nape_tuck
    tuck_x = 0.030 * occiput_tuck * nape_tuck

    flick_out = tip_flick * (smoothstep(0.65, 1.0, u_fall) ** 1.6)
    wing_out = side_flare * (smoothstep(0.45, 0.98, u_fall) ** 1.5)

    rx = max(0.048, rx_join - tuck_x + wing_out + flick_out * 0.35)
    ry = max(0.056, ry_join - tuck_y + flick_out)

    x = cx + math.sin(az) * rx
    y = cy - math.cos(az) * ry

    # Safety clamp: keep back hair comfortably outside the skull/neck
    if y > 0.02:
        min_neck_y = 0.055 + 0.050 * smoothstep(1.54, 1.60, z)
        if y < min_neck_y and abs(x) < 0.068:
            y = min_neck_y

    return Vector((x, y, z))


def build_back_lock(
    name: str,
    az_deg: float,
    radial_offset: float,
    z_bottom: float,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
    uv_band: tuple[float, float],
    half_width: float = 0.028,
    thickness: float = 0.0052,
    az_drift_deg: float = 0.0,
    part_y_root: float = 0.015,
    nape_tuck: float = 1.0,
    tip_flick: float = 0.0,
    side_flare: float = 0.0,
    is_outer: bool = False,
    suppress_until: float = 0.78,
    suppress_side_until: float = 0.72,
    crown_clamp_offset: float = 0.0,
    samples_per_seg: int = 2,
) -> bpy.types.Object:
    """Create one continuous crown-to-nape hair strand."""
    s_stops = [0.00, 0.09, 0.20, 0.32, 0.46, 0.60, 0.74, 0.87, 0.95, 1.00]
    w_profile = [0.36, 0.76, 0.98, 1.05, 1.06, 0.98, 0.84, 0.56, 0.24, 0.05]
    tilt_base = 1.8 if az_deg < 180.0 else (-1.8 if az_deg > 180.0 else 0.0)
    tilts = [0.0, tilt_base * 0.4, tilt_base * 0.8, tilt_base, tilt_base, tilt_base * 0.8, tilt_base * 0.6, tilt_base * 0.4, tilt_base * 0.3, 0.0]

    ctrl = []
    for s, w, tilt in zip(s_stops, w_profile, tilts):
        p = back_cascade_point(
            az_deg=az_deg,
            s=s,
            radial_offset=radial_offset,
            z_bottom=z_bottom,
            az_drift_deg=az_drift_deg,
            part_y_root=part_y_root,
            nape_tuck=nape_tuck,
            tip_flick=tip_flick,
            side_flare=side_flare,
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
        taper_outline=0.0 if is_outer else 0.04,
        root_outline_fade_t=0.14 if is_outer else 0.20,
        suppress_outline_until_t=0.0 if is_outer else suppress_until,
        suppress_side_edge_outline_until_t=suppress_side_until if is_outer else suppress_until,
        crown_clamp_offset=crown_clamp_offset,
        flat_profile=(not is_outer),
    )


def build_m10() -> None:
    hair_col = ensure_collection("Hair")
    clear_collection_objects(hair_col)

    atlas_path = generate_m10_ink_atlas(ATLAS_PATH, size=1024)

    import sys
    sys.path.insert(0, str(HERE.parents[2] / "tools" / "blender-anime" / "py"))
    from common import create_anime_material

    hair_mat = create_anime_material("AnimeHairMat", image_path=atlas_path, cel_shaded=True)
    bpy.context.scene["metro_hair_normal_smooth"] = 0.85

    BAND_INNER = (0.155, 0.415)
    BAND_MID   = (0.425, 0.695)
    BAND_OUTER = (0.705, 0.995)

    # ------------------------------------------------------------------
    # 0. COMPACT HIDDEN INNER SCALP CORE (`OutlineTaper = 1.0`, zero outline)
    # ------------------------------------------------------------------
    build_hidden_scalp_core(hair_col, hair_mat)

    # ------------------------------------------------------------------
    # LAYER 1..2 — UNDER-CASCADE SEAM-SEAL (9 wide continuous crown-to-nape locks)
    # Tightly seals center-back and behind-ear zones; 100% outline-suppressed above s=0.78!
    # ------------------------------------------------------------------
    inner_specs = [
        # (name, az_deg, radial_off, z_bot, hw, drift, py_root, nape_tuck, flick)
        ("M10_L1_BackC",   180.0, -0.0026, 1.508, 0.058,  0.0,  0.036, 1.05, 0.003),
        ("M10_L1_BackL1",  155.0, -0.0024, 1.514, 0.052, -1.5,  0.030, 1.04, 0.004),
        ("M10_L1_BackR1",  205.0, -0.0024, 1.514, 0.052,  1.5,  0.030, 1.04, 0.004),
        ("M10_L2_BackL2",  130.0, -0.0022, 1.524, 0.048,  1.0,  0.018, 1.02, 0.005),
        ("M10_L2_BackR2",  230.0, -0.0022, 1.524, 0.048, -1.0,  0.018, 1.02, 0.005),
        ("M10_L2_EarBackL",106.0, -0.0020, 1.544, 0.044,  3.0,  0.002, 0.94, 0.005),
        ("M10_L2_EarBackR",254.0, -0.0020, 1.544, 0.044, -3.0,  0.002, 0.94, 0.005),
        ("M10_L2_SideSealL",86.0, -0.0020, 1.580, 0.040,  4.0, -0.016, 0.80, 0.002),
        ("M10_L2_SideSealR",274.0,-0.0020, 1.580, 0.040, -4.0, -0.016, 0.80, 0.002),
    ]
    for name, az, roff, zb, hw, drift, py_root, ntuck, flick in inner_specs:
        build_back_lock(
            name=name, az_deg=az, radial_offset=roff, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_INNER,
            half_width=hw, thickness=0.0046, az_drift_deg=drift,
            part_y_root=py_root, nape_tuck=ntuck, tip_flick=flick,
            is_outer=False, suppress_until=0.78, crown_clamp_offset=-0.0026,
            samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # LAYER 3..4 — MID-LAYER FEATHERED BACK & EAR-SEAL TIER (8 continuous locks)
    # Outlines suppressed above s=0.76 (zero crown striping); layered tips peek out cleanly!
    # ------------------------------------------------------------------
    mid_specs = [
        ("M10_L3_MidL1",   168.0, -0.0014, 1.522, 0.040, -1.0,  0.032, 0.98, 0.006, 0.000),
        ("M10_L3_MidR1",   192.0, -0.0014, 1.520, 0.040,  1.0,  0.032, 0.98, 0.006, 0.000),
        ("M10_L3_MidL2",   143.0, -0.0013, 1.534, 0.038,  1.0,  0.020, 0.94, 0.007, 0.003),
        ("M10_L3_MidR2",   217.0, -0.0013, 1.534, 0.038, -1.0,  0.020, 0.94, 0.007, 0.003),
        ("M10_L4_RearEarL",118.0, -0.0012, 1.550, 0.036,  2.5,  0.006, 0.90, 0.007, 0.005),
        ("M10_L4_RearEarR",242.0, -0.0012, 1.550, 0.036, -2.5,  0.006, 0.90, 0.007, 0.005),
        ("M10_L4_SideMidL", 95.0, -0.0012, 1.584, 0.034,  3.5, -0.012, 0.78, 0.004, 0.006),
        ("M10_L4_SideMidR",265.0, -0.0012, 1.584, 0.034, -3.5, -0.012, 0.78, 0.004, 0.006),
    ]
    for name, az, roff, zb, hw, drift, py_root, ntuck, flick, sflare in mid_specs:
        build_back_lock(
            name=name, az_deg=az, radial_offset=roff, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_MID,
            half_width=hw, thickness=0.0048, az_drift_deg=drift,
            part_y_root=py_root, nape_tuck=ntuck, tip_flick=flick, side_flare=sflare,
            is_outer=False, suppress_until=0.76, crown_clamp_offset=-0.0014,
            samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # LAYER 5 — HARMONIZED OUTER CROWN-TO-BACK PARALLEL STRANDS (9 sleek cohesive outer strands)
    # ALL 9 share ONE smooth radial crown surface (`radial_offset=0.0`, `crown_clamp_offset=0.0`),
    # smooth occiput taper (zero mid-back lumpiness!), AND suppress tucked lateral overlap edges
    # (`suppress_side_until=0.72`) for spotless Honey-blonde rendering!
    # ------------------------------------------------------------------
    outer_back_specs = [
        # (name, az_deg, z_bot, hw, drift, py_root, nape_tuck, flick, sflare)
        ("M10_L5_BackC",     180.0, 1.524, 0.032,  0.5,  0.034, 0.96, 0.007, 0.000),
        ("M10_L5_BackL1",    163.0, 1.534, 0.030, -1.0,  0.028, 0.94, 0.008, 0.002),
        ("M10_L5_BackR1",    197.0, 1.532, 0.030,  1.0,  0.028, 0.94, 0.008, 0.002),
        ("M10_L5_BackL2",    143.0, 1.546, 0.029,  0.5,  0.018, 0.90, 0.008, 0.004),
        ("M10_L5_BackR2",    217.0, 1.546, 0.029, -0.5,  0.018, 0.90, 0.008, 0.004),
        ("M10_L5_BackL3",    124.0, 1.558, 0.028,  2.0,  0.006, 0.86, 0.008, 0.007),
        ("M10_L5_BackR3",    236.0, 1.558, 0.028, -2.0,  0.006, 0.86, 0.008, 0.007),
        ("M10_L5_SideBackL", 104.0, 1.582, 0.028,  3.0, -0.006, 0.78, 0.006, 0.010),
        ("M10_L5_SideBackR", 256.0, 1.582, 0.028, -3.0, -0.006, 0.78, 0.006, 0.009),
    ]
    for name, az, zb, hw, drift, py_root, ntuck, flick, sflare in outer_back_specs:
        build_back_lock(
            name=name, az_deg=az, radial_offset=0.0, z_bottom=zb,
            hair_col=hair_col, hair_mat=hair_mat, uv_band=BAND_OUTER,
            half_width=hw, thickness=0.0052, az_drift_deg=drift,
            part_y_root=py_root, nape_tuck=ntuck, tip_flick=flick, side_flare=sflare,
            is_outer=True, suppress_side_until=0.72, crown_clamp_offset=0.0,
            samples_per_seg=2,
        )

    # ------------------------------------------------------------------
    # LAYER 6 — SLEEK TEMPLE-HUGGING FEATHERED EAR WINGS & REFINED SIDEBURNS
    # Hugs the side of the head smoothly down to ear level (zero hollow side cavity!), then flicks
    # crisply outward at the outer wing tip to match `Sun-Veiled Stealth Short Hair (Manekin).png`!
    # ------------------------------------------------------------------

    # 6A. Prominent feathered stealth ear-wing on character's LEFT (+X, viewer's right in ref!)
    side_wing_l = [
        ((PART_X + 0.004, -0.018, 1.779), 0.36,  0.0),
        (( 0.048, -0.022, 1.771), 0.88,  2.0),
        (( 0.090, -0.022, 1.744), 1.04,  4.0),   # Convex mid-crown arch
        (( 0.116, -0.018, 1.700), 1.04,  4.0),
        (( 0.123, -0.008, 1.656), 0.86,  2.0),   # Flush temple-ear contact (zero dark gap!)
        (( 0.132,  0.004, 1.630), 0.46, -5.0),
        (( 0.144,  0.014, 1.618), 0.06, -10.0),  # Crisp outward-sweeping stealth wing tip!
    ]
    add_continuous_lock(
        "M10_L6_SideWing_L", side_wing_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.025, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.14, suppress_side_edge_outline_until_t=0.60,
    )

    # Flush lower ear-cover lock bridging cleanly between Sideburn_L and rear-ear (eliminates dark band!)
    side_cover_l = [
        ((PART_X + 0.004, -0.010, 1.779), 0.36,  0.0),
        (( 0.050, -0.014, 1.770), 0.88,  2.0),
        (( 0.092, -0.014, 1.742), 1.02,  4.0),
        (( 0.117, -0.010, 1.696), 1.00,  3.0),
        (( 0.121, -0.006, 1.646), 0.92,  0.0),
        (( 0.117,  0.004, 1.604), 0.56, -3.0),
        (( 0.112,  0.016, 1.580), 0.06, -6.0),
    ]
    add_continuous_lock(
        "M10_L6_SideCover_L", side_cover_l, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.027, thickness=0.0050,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.68,
        crown_clamp_offset=-0.0005,
    )

    # Flush ear-tuck strand sealing MannequinBody's diagonal painted hairline behind Sideburn_L!
    ear_tuck_l = [
        ((PART_X + 0.004, -0.024, 1.778), 0.36,  0.0),
        (( 0.046, -0.032, 1.768), 0.86,  2.0),
        (( 0.088, -0.036, 1.740), 0.98,  4.0),
        (( 0.115, -0.030, 1.694), 0.96,  3.0),
        (( 0.120, -0.018, 1.642), 0.84,  0.0),
        (( 0.114, -0.014, 1.600), 0.46, -4.0),
        (( 0.104, -0.012, 1.578), 0.06, -6.0),
    ]
    add_continuous_lock(
        "M10_L6_EarTuck_L", ear_tuck_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.022, thickness=0.0050,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.64,
        crown_clamp_offset=-0.0003,
    )

    # 6B. Balanced asymmetric feathered temple wing on character's RIGHT (-X, viewer's left in ref!)
    side_wing_r = [
        ((PART_X - 0.004, -0.018, 1.779), 0.36,  0.0),
        ((-0.054, -0.022, 1.770), 0.88, -2.0),
        ((-0.094, -0.022, 1.742), 1.02, -4.0),
        ((-0.117, -0.018, 1.698), 1.00, -4.0),
        ((-0.123, -0.010, 1.656), 0.80, -2.0),   # Flush temple-ear contact
        ((-0.129, -0.002, 1.632), 0.40,  5.0),
        ((-0.137,  0.004, 1.622), 0.06,  9.0),
    ]
    add_continuous_lock(
        "M10_L6_SideWing_R", side_wing_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.024, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.14, suppress_side_edge_outline_until_t=0.60,
    )

    side_cover_r = [
        ((PART_X - 0.004, -0.010, 1.779), 0.36,  0.0),
        ((-0.054, -0.014, 1.770), 0.88, -2.0),
        ((-0.094, -0.014, 1.742), 1.02, -4.0),
        ((-0.118, -0.010, 1.696), 1.00, -3.0),
        ((-0.121, -0.006, 1.646), 0.92,  0.0),
        ((-0.117,  0.004, 1.604), 0.56,  3.0),
        ((-0.112,  0.016, 1.580), 0.06,  6.0),
    ]
    add_continuous_lock(
        "M10_L6_SideCover_R", side_cover_r, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=3, base_half_width=0.027, thickness=0.0050,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.68,
        crown_clamp_offset=-0.0005,
    )

    # Flush ear-tuck strand sealing MannequinBody's diagonal painted hairline behind Sideburn_R!
    ear_tuck_r = [
        ((PART_X - 0.004, -0.024, 1.778), 0.36,  0.0),
        ((-0.050, -0.032, 1.768), 0.86, -2.0),
        ((-0.090, -0.036, 1.740), 0.98, -4.0),
        ((-0.115, -0.030, 1.694), 0.96, -3.0),
        ((-0.120, -0.018, 1.642), 0.84,  0.0),
        ((-0.114, -0.014, 1.600), 0.46,  4.0),
        ((-0.104, -0.012, 1.578), 0.06,  6.0),
    ]
    add_continuous_lock(
        "M10_L6_EarTuck_R", ear_tuck_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.022, thickness=0.0050,
        taper_outline=0.0, root_outline_fade_t=0.16, suppress_side_edge_outline_until_t=0.64,
        crown_clamp_offset=-0.0003,
    )

    # 6C. Refined inward-curving cheek sideburns (in front of ears, tapering cleanly down to mid-jaw!)
    sideburn_l = [
        ((PART_X + 0.004, -0.036, 1.776), 0.38,  0.0),
        (( 0.044, -0.046, 1.766), 0.88,  3.0),
        (( 0.084, -0.052, 1.736), 1.00,  4.0),
        (( 0.112, -0.046, 1.692), 0.96,  4.0),
        (( 0.120, -0.034, 1.644), 0.84,  2.0),
        (( 0.113, -0.040, 1.602), 0.56, -4.0),
        (( 0.095, -0.054, 1.574), 0.24, -8.0),
        (( 0.082, -0.062, 1.564), 0.05, -10.0),
    ]
    sideburn_r = [
        ((PART_X - 0.004, -0.036, 1.776), 0.38,  0.0),
        ((-0.050, -0.046, 1.765), 0.88, -3.0),
        ((-0.088, -0.052, 1.734), 1.00, -4.0),
        ((-0.114, -0.046, 1.690), 0.94, -4.0),
        ((-0.120, -0.036, 1.644), 0.80, -2.0),
        ((-0.113, -0.042, 1.604), 0.52,  4.0),
        ((-0.097, -0.054, 1.578), 0.22,  8.0),
        ((-0.086, -0.062, 1.568), 0.05,  10.0),
    ]
    add_continuous_lock(
        "M10_L6_Sideburn_L", sideburn_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.023, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.14, suppress_side_edge_outline_until_t=0.58,
    )
    add_continuous_lock(
        "M10_L6_Sideburn_R", sideburn_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.023, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.14, suppress_side_edge_outline_until_t=0.58,
    )

    # 6D. Sleek temple-cheek companion locks framing the outer brow and sealing the temple zone
    temple_l = [
        ((PART_X + 0.005, -0.050, 1.772), 0.38,  0.0),
        (( 0.040, -0.066, 1.758), 0.88,  3.0),
        (( 0.078, -0.074, 1.726), 0.98,  4.0),
        (( 0.104, -0.074, 1.684), 0.90,  3.0),
        (( 0.111, -0.068, 1.638), 0.64,  0.0),
        (( 0.103, -0.070, 1.604), 0.28, -5.0),
        (( 0.091, -0.074, 1.588), 0.05, -8.0),
    ]
    temple_r = [
        ((PART_X - 0.005, -0.050, 1.772), 0.38,  0.0),
        ((-0.044, -0.066, 1.758), 0.88, -3.0),
        ((-0.080, -0.074, 1.726), 0.98, -4.0),
        ((-0.105, -0.074, 1.684), 0.88, -3.0),
        ((-0.111, -0.068, 1.640), 0.62,  0.0),
        ((-0.103, -0.070, 1.608), 0.26,  5.0),
        ((-0.093, -0.074, 1.594), 0.05,  8.0),
    ]
    add_continuous_lock(
        "M10_L6_TempleFrame_L", temple_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.022, thickness=0.0052,
        taper_outline=0.0, root_outline_fade_t=0.14, suppress_side_edge_outline_until_t=0.60,
    )
    add_continuous_lock(
        "M10_L6_TempleFrame_R", temple_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.022, thickness=0.0052,
        taper_outline=0.0, root_outline_fade_t=0.14, suppress_side_edge_outline_until_t=0.60,
    )

    # ------------------------------------------------------------------
    # LAYER 7 — SIGNATURE ASYMMETRIC COMMA PART FRINGE & COHESIVE OPPOSING SWEEP
    # Grounded flush to Man forehead (`z=1.74: f0=-0.094`, `z=1.70: f0=-0.115`, `z=1.68: f0=-0.119`,
    # `z=1.65: f0=-0.121`) with ~4-5 mm contact — ZERO floating bang air tunnel in side profile!
    # ------------------------------------------------------------------

    # 7.0 Clean high-tucked hairline root under-seal (`z >= 1.705`, ~16 mm above brow, 100% outline-suppressed)
    # Keeps the inverted-U forehead window super clean with zero dangling dark tongue or boxy shadow ledge!
    part_seal_r = [
        ((PART_X - 0.002, -0.066, 1.762), 0.34,  0.0),
        ((-0.020, -0.095, 1.740), 0.72, -2.0),
        ((-0.048, -0.106, 1.716), 0.56, -2.0),
        ((-0.070, -0.098, 1.702), 0.06,  0.0),
    ]
    part_seal_l = [
        ((PART_X + 0.002, -0.066, 1.762), 0.34,  0.0),
        (( 0.014, -0.095, 1.740), 0.74,  2.0),
        (( 0.046, -0.106, 1.716), 0.58,  2.0),
        (( 0.070, -0.098, 1.702), 0.06,  0.0),
    ]
    add_continuous_lock(
        "M10_L7_PartSeal_R", part_seal_r, hair_col, hair_mat,
        uv_band=BAND_INNER, samples_per_seg=2, base_half_width=0.022, thickness=0.0036,
        taper_outline=1.0, suppress_outline_until_t=1.0, suppress_side_edge_outline_until_t=1.0,
        crown_clamp_offset=-0.0024, flat_profile=True,
    )
    add_continuous_lock(
        "M10_L7_PartSeal_L", part_seal_l, hair_col, hair_mat,
        uv_band=BAND_INNER, samples_per_seg=2, base_half_width=0.022, thickness=0.0036,
        taper_outline=1.0, suppress_outline_until_t=1.0, suppress_side_edge_outline_until_t=1.0,
        crown_clamp_offset=-0.0024, flat_profile=True,
    )

    # 7A. SIGNATURE BOLD INWARD-SWEEPING C-CURVED COMMA BANG (Character's Right / -X, viewer's left!)
    # ONE clean, lush, iconic inward-hooking C-curve over the right brow — zero double-fork tip!
    comma_main_r = [
        ((PART_X - 0.002, -0.056, 1.771), 0.42,  0.0),
        ((-0.024, -0.088, 1.750), 0.96, -3.0),
        ((-0.046, -0.114, 1.718), 1.12, -5.0),
        ((-0.054, -0.123, 1.684), 1.06, -4.0),   # Full smooth outer C-arch
        ((-0.044, -0.125, 1.656), 0.80,  4.0),   # Bold inward comma curve
        ((-0.023, -0.125, 1.640), 0.40,  10.0),  # Crisp comma hook
        ((-0.010, -0.123, 1.644), 0.05,  14.0),  # Razor-clean pointed comma tip!
    ]
    add_continuous_lock(
        "M10_L7_CommaMain_R", comma_main_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.027, thickness=0.0060,
        taper_outline=0.0, root_outline_fade_t=0.10, suppress_side_edge_outline_until_t=0.40,
        enable_crown_clamp=True,
    )

    # 7B. Comma inner-arch root reinforcement (frames a smooth rounded parting arch, tucks into CommaMain_R!)
    comma_inner_r = [
        ((PART_X - 0.001, -0.060, 1.768), 0.38,  0.0),
        ((-0.013, -0.094, 1.744), 0.80, -2.0),
        ((-0.026, -0.118, 1.708), 0.80, -2.0),
        ((-0.030, -0.123, 1.676), 0.48,  3.0),
        ((-0.024, -0.124, 1.654), 0.06,  8.0),   # Merges cleanly into CommaMain_R!
    ]
    add_continuous_lock(
        "M10_L7_CommaInner_R", comma_inner_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.018, thickness=0.0052,
        taper_outline=0.0, root_outline_fade_t=0.12, suppress_side_edge_outline_until_t=0.52,
        enable_crown_clamp=True,
    )

    # 7C. Mid-right brow-framing bang (layered flush outside the comma curve)
    bang_mid_r = [
        ((PART_X - 0.004, -0.054, 1.772), 0.38,  0.0),
        ((-0.034, -0.084, 1.752), 0.92, -3.0),
        ((-0.066, -0.104, 1.720), 1.02, -4.0),
        ((-0.078, -0.109, 1.682), 0.90, -2.0),
        ((-0.074, -0.110, 1.646), 0.52,  4.0),
        ((-0.062, -0.111, 1.630), 0.06,  8.0),
    ]
    add_continuous_lock(
        "M10_L7_BangMid_R", bang_mid_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.024, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.12, suppress_side_edge_outline_until_t=0.54,
        enable_crown_clamp=True,
    )

    # 7D. Outer-right brow/temple sweeping bang
    bang_outer_r = [
        ((PART_X - 0.005, -0.048, 1.774), 0.38,  0.0),
        ((-0.040, -0.074, 1.756), 0.88, -3.0),
        ((-0.076, -0.090, 1.724), 0.98, -4.0),
        ((-0.096, -0.090, 1.682), 0.88, -3.0),
        ((-0.096, -0.088, 1.640), 0.56,  2.0),
        ((-0.086, -0.092, 1.616), 0.06,  6.0),
    ]
    add_continuous_lock(
        "M10_L7_BangOuter_R", bang_outer_r, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.022, thickness=0.0052,
        taper_outline=0.0, root_outline_fade_t=0.14, suppress_side_edge_outline_until_t=0.56,
        enable_crown_clamp=True,
    )

    # 7E. COHESIVE OPPOSING SIDE SWEEP (Character's Left / +X, viewer's right in ref!)
    # Tighter, flush side-by-side layered sweep across the left brow with refined serrated tips
    # (no wide gapped teeth!), framing the clean inverted-U forehead arch!

    # Inner parting lock (crisp clean right border of the forehead arch)
    opp_inner_l = [
        ((PART_X + 0.001, -0.056, 1.771), 0.42,  0.0),
        (( 0.008, -0.090, 1.748), 0.92,  2.0),
        (( 0.018, -0.118, 1.714), 0.96,  3.0),
        (( 0.020, -0.124, 1.680), 0.78,  0.0),
        (( 0.015, -0.125, 1.656), 0.36, -4.0),
        (( 0.009, -0.124, 1.644), 0.05, -6.0),
    ]
    add_continuous_lock(
        "M10_L7_OppInner_L", opp_inner_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.022, thickness=0.0056,
        taper_outline=0.0, root_outline_fade_t=0.10, suppress_side_edge_outline_until_t=0.44,
        enable_crown_clamp=True,
    )

    # Main opposing sweeping bang (cohesive sleek sweep over inner-mid left brow!)
    opp_main_l = [
        ((PART_X + 0.003, -0.054, 1.772), 0.42,  0.0),
        (( 0.022, -0.086, 1.752), 0.96,  3.0),
        (( 0.043, -0.113, 1.718), 1.10,  4.0),
        (( 0.046, -0.122, 1.682), 1.04,  2.0),
        (( 0.040, -0.124, 1.650), 0.64, -3.0),
        (( 0.030, -0.123, 1.632), 0.06, -7.0),
    ]
    add_continuous_lock(
        "M10_L7_OppMain_L", opp_main_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=4, base_half_width=0.026, thickness=0.0058,
        taper_outline=0.0, root_outline_fade_t=0.10, suppress_side_edge_outline_until_t=0.48,
        enable_crown_clamp=True,
    )

    # Mid opposing sweep strand (nestled tightly flush beside OppMain_L — smooth cohesive curtain!)
    opp_mid_l = [
        ((PART_X + 0.004, -0.052, 1.773), 0.40,  0.0),
        (( 0.032, -0.082, 1.754), 0.94,  3.0),
        (( 0.063, -0.105, 1.720), 1.06,  4.0),
        (( 0.072, -0.110, 1.682), 0.98,  3.0),
        (( 0.068, -0.111, 1.650), 0.58, -2.0),
        (( 0.058, -0.112, 1.636), 0.06, -6.0),
    ]
    add_continuous_lock(
        "M10_L7_OppMid_L", opp_mid_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.025, thickness=0.0056,
        taper_outline=0.0, root_outline_fade_t=0.12, suppress_side_edge_outline_until_t=0.52,
        enable_crown_clamp=True,
    )

    # Outer opposing sweep bang (bridges cleanly into left temple frame & sideburn)
    opp_outer_l = [
        ((PART_X + 0.005, -0.046, 1.774), 0.38,  0.0),
        (( 0.042, -0.072, 1.756), 0.90,  3.0),
        (( 0.078, -0.088, 1.724), 1.00,  4.0),
        (( 0.097, -0.088, 1.682), 0.90,  3.0),
        (( 0.096, -0.086, 1.640), 0.58, -2.0),
        (( 0.086, -0.088, 1.616), 0.06, -6.0),
    ]
    add_continuous_lock(
        "M10_L7_OppOuter_L", opp_outer_l, hair_col, hair_mat,
        uv_band=BAND_OUTER, samples_per_seg=3, base_half_width=0.023, thickness=0.0054,
        taper_outline=0.0, root_outline_fade_t=0.14, suppress_side_edge_outline_until_t=0.56,
        enable_crown_clamp=True,
    )

    # 7F. High-tucked parting apex bridge (seals the dark hairline apex smoothly at z=1.715, 100% outline-suppressed!)
    part_apex_bridge = [
        ((PART_X, -0.028, 1.778), 0.36, 0.0),
        ((PART_X, -0.062, 1.766), 0.76, 0.0),
        ((PART_X, -0.094, 1.742), 0.68, 0.0),
        ((PART_X, -0.110, 1.716), 0.06, 0.0),
    ]
    add_continuous_lock(
        "M10_L7_PartApexBridge", part_apex_bridge, hair_col, hair_mat,
        uv_band=BAND_MID, samples_per_seg=2, base_half_width=0.022, thickness=0.0038,
        taper_outline=1.0, suppress_outline_until_t=1.0, suppress_side_edge_outline_until_t=1.0,
        crown_clamp_offset=-0.0018, flat_profile=True,
    )

    bpy.ops.wm.save_mainfile()
    print(f"M10_V3_BUILT objects={len(hair_col.objects)} atlas={atlas_path}")


if __name__ == "__main__":
    build_m10()
