"""Shared Blender 5.3 Phase 2 Staff Uniform Builder, 2048x2048 Atlas Engine & Audit Suite.

Built on `anime_body.py`, `anime_cloth.py`, `anime_garment_mesh.py`, `anime_face.py`,
`common.py`, and `staff_catalogue.py` so every role builder (`build_security.py`,
`build_ticketing.py`, `build_driver.py`, `build_store.py`, `build_office.py`,
`build_mechanic.py`, `build_cleaner.py`) satisfies ALL 8 Phase 2 Outfit Acceptance Criteria:

  1. Anatomical S-curve `AnimeBodyProfile` + strict arm-torso separation + tangential hip-to-thigh.
  2. Continuous welded manifold tops+sleeves (`build_welded_top_with_sleeves`) and trousers
     (`build_welded_bottoms`) using C-backed bmesh int layers with mandatory `Left == Right > 0`.
  3. Concentric bone-wrapped sleeves (long cuffed & rolled short), snug Forearm-anchored cuffs,
     3-ring rounded deltoid shoulders, 2.8 cm forearm tuck, -1.4 cm trouser/sock ankle tuck.
  4. Strict 5-layer stack (Skin L0 -> Trousers L1 -> Inner Shirt/Apron L2 -> Outer Blazer/Vest L3
     -> Collar/Tie/Scarf/Epaulettes/Harness/Lanyard/Belt/Hat L4), single-color interiors
     (`OutlineTaper = 1.0`), connected 36-seg `NeckSkin` capped at `0.88 Head`.
  5. Contact-driven `ApronSkirt` weighted via `skirt_contact_weights` anchored at `hips_z` for
     natural walking drape without premature kickout or trouser poke-through.
  6. Understated everyday station-staff styling (zero loud logos or commercial mascots).
  7. Crisp `2048x2048` sRGB 2-zone composite atlas (left half preserves `MannequinBody` face,
     ears, `alpha = 0.5` scalp mask, hands; right half uses aspect-matched UV zones so ties,
     stripes, lapels, lanyards, and reflective bands stay razor-sharp).
  8. Built-in `audit_staff_blend(...)` verifying 50 bones, `Left == Right > 0`, `2048x2048` atlas,
     `alpha = 0.5` hairline mask preservation, hat `100% Head`, cleaner 28-bone gloved hands,
     store `SkirtFront` contact weights, and zero layer intrusion.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any, Callable

import bmesh
import bpy
import numpy as np
from mathutils import Vector

from anime_body import AnimeBodyProfile
from anime_cloth import (
    apply_soft_fabric_weave,
    blend_rgb,
    modulate_lighting,
    paint_cel_fold,
    paint_gathered_drape_zone,
    paint_seam_line,
    smoothstep,
)
from anime_face import BODY_LANDMARKS
from anime_garment_mesh import (
    build_welded_bottoms,
    build_welded_top_with_sleeves,
    skirt_contact_weights,
)
from common import (
    MODEL_PUBLIC_ROOT,
    REPO_ROOT,
    TEMPLATES_DIR,
    create_anime_material,
    ensure_collection,
    import_anpm_as_mesh_object,
    load_game_manifest,
)
from staff_catalogue import (
    ADULT_BODIES,
    BLOUSE_WHITE_HEX,
    CITIES,
    LEATHER_HEX,
    SILVER_HEX,
    StaffUniformSpec,
    get_staff_spec,
    int_to_rgb,
    staff_atlas_path,
    staff_blend_path,
)

# -----------------------------------------------------------------------------
# Non-overlapping, Aspect-Matched Right-Half UV Layout (u_local in [0, 1] -> atlas u in [0.5, 1.0])
# -----------------------------------------------------------------------------
ZONE_TORSO = ((0.00, 0.78), (0.64, 1.00))       # 799 x 737 px
ZONE_NECKWEAR = ((0.78, 0.89), (0.64, 1.00))    # 113 x 737 px (portrait for razor-sharp ties/scarves)
ZONE_LANYARD = ((0.89, 1.00), (0.64, 1.00))     # 113 x 737 px (portrait for strap + ID badge)
ZONE_SLEEVE = ((0.00, 0.64), (0.44, 0.64))      # 655 x 410 px
ZONE_APRON_SKIRT = ((0.64, 0.86), (0.44, 0.64)) # 225 x 410 px (portrait for crisp apron pinstripes)
ZONE_APRON_BIB = ((0.86, 1.00), (0.44, 0.64))   # 143 x 410 px
ZONE_PELVIS = ((0.00, 0.50), (0.35, 0.44))      # 512 x 184 px (exact width match to ZONE_BOTTOM)
ZONE_BOTTOM = ((0.00, 0.50), (0.16, 0.35))      # 512 x 389 px
ZONE_HAT_CROWN = ((0.50, 0.86), (0.29, 0.44))   # 369 x 307 px
ZONE_HAT_BRIM = ((0.50, 0.86), (0.16, 0.29))    # 369 x 266 px
ZONE_COLLAR = ((0.86, 1.00), (0.29, 0.44))      # 143 x 307 px
ZONE_NECK_SKIN = ((0.86, 1.00), (0.16, 0.29))   # 143 x 266 px
ZONE_SHOE = ((0.00, 0.36), (0.00, 0.16))        # 369 x 328 px
ZONE_BELT = ((0.36, 0.60), (0.08, 0.16))        # 246 x 164 px
ZONE_GLOVE = ((0.36, 0.60), (0.00, 0.08))       # 246 x 164 px
ZONE_GEAR = ((0.60, 0.86), (0.08, 0.16))        # 266 x 164 px (epaulettes, badges, studs, harness, armband)
ZONE_INNER_SHIRT = ((0.60, 0.86), (0.00, 0.08)) # 266 x 164 px
ZONE_SOCK = ((0.86, 1.00), (0.00, 0.16))        # 143 x 328 px

STAFF_ZONES: dict[str, tuple[tuple[float, float], tuple[float, float]]] = {
    "TORSO": ZONE_TORSO,
    "NECKWEAR": ZONE_NECKWEAR,
    "LANYARD": ZONE_LANYARD,
    "SLEEVE": ZONE_SLEEVE,
    "APRON_SKIRT": ZONE_APRON_SKIRT,
    "APRON_BIB": ZONE_APRON_BIB,
    "PELVIS": ZONE_PELVIS,
    "BOTTOM": ZONE_BOTTOM,
    "HAT_CROWN": ZONE_HAT_CROWN,
    "HAT_BRIM": ZONE_HAT_BRIM,
    "COLLAR": ZONE_COLLAR,
    "NECK_SKIN": ZONE_NECK_SKIN,
    "SHOE": ZONE_SHOE,
    "BELT": ZONE_BELT,
    "GLOVE": ZONE_GLOVE,
    "GEAR": ZONE_GEAR,
    "INNER_SHIRT": ZONE_INNER_SHIRT,
    "SOCK": ZONE_SOCK,
}

# Sub-zones inside ZONE_GEAR / ZONE_LANYARD / ZONE_BELT for razor-sharp dedicated accessories
SUBZONE_EPAULETTE = ((0.60, 0.86), (0.080, 0.106))
SUBZONE_BADGE_SHIELD = ((0.60, 0.73), (0.106, 0.133))
SUBZONE_BADGE_BAR = ((0.73, 0.86), (0.106, 0.133))
SUBZONE_BUTTON = ((0.60, 0.69), (0.133, 0.160))
SUBZONE_HARNESS = ((0.69, 0.78), (0.133, 0.160))
SUBZONE_ARMBAND = ((0.78, 0.86), (0.133, 0.160))

SUBZONE_LANYARD_STRAP = ((0.89, 0.935), (0.64, 1.00))
SUBZONE_LANYARD_CARD = ((0.935, 1.00), (0.64, 1.00))

SUBZONE_BELT_STRAP = ((0.36, 0.60), (0.080, 0.116))
SUBZONE_BELT_RADIO = ((0.36, 0.48), (0.116, 0.160))
SUBZONE_BELT_POUCH = ((0.48, 0.60), (0.116, 0.160))

HAND_BONE_NAMES: frozenset[str] = frozenset({
    "LeftWrist", "LeftCarry",
    "LeftThumb", "LeftThumbEnd",
    "LeftIndex", "LeftIndexMid", "LeftIndexEnd",
    "LeftMiddle", "LeftMiddleMid", "LeftMiddleEnd",
    "LeftRing", "LeftRingMid", "LeftRingEnd",
    "LeftLittle", "LeftLittleMid", "LeftLittleEnd",
    "RightWrist", "RightCarry",
    "RightThumb", "RightThumbEnd",
    "RightIndex", "RightIndexMid", "RightIndexEnd",
    "RightMiddle", "RightMiddleMid", "RightMiddleEnd",
    "RightRing", "RightRingMid", "RightRingEnd",
    "RightLittle", "RightLittleMid", "RightLittleEnd",
})

ALL_28_HAND_BONES: tuple[str, ...] = (
    "LeftWrist", "RightWrist",
    "LeftThumb", "LeftThumbEnd",
    "LeftIndex", "LeftIndexMid", "LeftIndexEnd",
    "LeftMiddle", "LeftMiddleMid", "LeftMiddleEnd",
    "LeftRing", "LeftRingMid", "LeftRingEnd",
    "LeftLittle", "LeftLittleMid", "LeftLittleEnd",
    "RightThumb", "RightThumbEnd",
    "RightIndex", "RightIndexMid", "RightIndexEnd",
    "RightMiddle", "RightMiddleMid", "RightMiddleEnd",
    "RightRing", "RightRingMid", "RightRingEnd",
    "RightLittle", "RightLittleMid", "RightLittleEnd",
)


# -----------------------------------------------------------------------------
# Math, Color & SDF Helpers
# -----------------------------------------------------------------------------

def _clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def _sstep(e0: float, e1: float, x: float) -> float:
    if abs(e1 - e0) < 1e-8:
        return 0.0
    t = _clamp01((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def tint_rgb(rgb: tuple[float, float, float], factor: float, lift: float = 0.0) -> tuple[float, float, float]:
    return (
        _clamp01(rgb[0] * factor + lift),
        _clamp01(rgb[1] * factor + lift),
        _clamp01(rgb[2] * factor + lift),
    )


def cel_ramp(rgb: tuple[float, float, float]) -> dict[str, tuple[float, float, float]]:
    """Produce anime cel lit/mid/shd/ink variants that keep dark uniforms readable & light fabrics crisp."""
    lum = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]
    # Lift very dark fabrics slightly so cel folds & matte weave read crisply instead of crushing black
    if lum < 0.22:
        mid = (min(1.0, rgb[0] + 0.045), min(1.0, rgb[1] + 0.048), min(1.0, rgb[2] + 0.058))
        lit = (min(1.0, mid[0] * 1.32 + 0.04), min(1.0, mid[1] * 1.32 + 0.045), min(1.0, mid[2] * 1.34 + 0.055))
        shd = (max(0.06, mid[0] * 0.66), max(0.06, mid[1] * 0.66), max(0.08, mid[2] * 0.72))
        ink = (max(0.035, mid[0] * 0.42), max(0.035, mid[1] * 0.42), max(0.05, mid[2] * 0.48))
    elif lum > 0.78:
        mid = rgb
        lit = (min(1.0, rgb[0] * 1.04 + 0.02), min(1.0, rgb[1] * 1.04 + 0.02), min(1.0, rgb[2] * 1.04 + 0.02))
        shd = (rgb[0] * 0.80, rgb[1] * 0.81, min(1.0, rgb[2] * 0.86))
        ink = (rgb[0] * 0.44, rgb[1] * 0.46, rgb[2] * 0.54)
    else:
        mid = rgb
        lit = (min(1.0, rgb[0] * 1.15 + 0.025), min(1.0, rgb[1] * 1.15 + 0.025), min(1.0, rgb[2] * 1.15 + 0.03))
        shd = (rgb[0] * 0.72, rgb[1] * 0.73, min(1.0, rgb[2] * 0.79))
        ink = (rgb[0] * 0.40, rgb[1] * 0.41, rgb[2] * 0.49)
    return {"lit": lit, "mid": mid, "shd": shd, "ink": ink}


def build_staff_palette(spec: StaffUniformSpec) -> dict[str, Any]:
    return {
        "shirt": cel_ramp(int_to_rgb(spec.shirt)),
        "jacket": cel_ramp(int_to_rgb(spec.jacket_hex)),
        "sleeve": cel_ramp(int_to_rgb(spec.sleeve_hex)),
        "blouse": cel_ramp(int_to_rgb(spec.blouse_hex)),
        "trousers": cel_ramp(int_to_rgb(spec.trousers)),
        "accent": cel_ramp(int_to_rgb(spec.accent)),
        "trim": cel_ramp(int_to_rgb(spec.trim)),
        "facing": cel_ramp(int_to_rgb(spec.facing_hex)),
        "hat": cel_ramp(int_to_rgb(spec.hat_color)),
        "hardware": cel_ramp(int_to_rgb(spec.hardware_hex)),
        "leather": cel_ramp(int_to_rgb(LEATHER_HEX)),
        "silver": cel_ramp(int_to_rgb(SILVER_HEX)),
        "white": cel_ramp(int_to_rgb(BLOUSE_WHITE_HEX)),
        "dark_lining": (0.11, 0.12, 0.16),
        "shoe_sole": (0.12, 0.13, 0.16),
        "shoe_upper": cel_ramp((0.14, 0.15, 0.19) if not spec.is_trades else (0.18, 0.17, 0.19)),
    }


def _sd_segment(px: np.ndarray, py: np.ndarray, ax: float, ay: float, bx: float, by: float) -> np.ndarray:
    pax = px - ax
    pay = py - ay
    bax = bx - ax
    bay = by - ay
    denom = max(1e-8, bax * bax + bay * bay)
    h = np.clip((pax * bax + pay * bay) / denom, 0.0, 1.0)
    dx = pax - bax * h
    dy = pay - bay * h
    return np.sqrt(dx * dx + dy * dy)


def _sd_box(px: np.ndarray, py: np.ndarray, cx: float, cy: float, hx: float, hy: float) -> np.ndarray:
    dx = np.abs(px - cx) - hx
    dy = np.abs(py - cy) - hy
    out = np.sqrt(np.maximum(dx, 0.0) ** 2 + np.maximum(dy, 0.0) ** 2)
    return out + np.minimum(np.maximum(dx, dy), 0.0)


def zone_uv(u01: float, v01: float, zone: tuple[tuple[float, float], tuple[float, float]]) -> tuple[float, float]:
    (u_min, u_max), (v_min, v_max) = zone
    u_local = u_min + (u_max - u_min) * (0.008 + 0.984 * _clamp01(u01))
    v_local = v_min + (v_max - v_min) * (0.008 + 0.984 * _clamp01(v01))
    return (0.5 + 0.5 * u_local, v_local)


def bone_pos(arm: bpy.types.Object, name: str) -> Vector:
    b = arm.data.bones.get(name)
    return (arm.matrix_world @ b.head_local) if b is not None else Vector((0.0, 0.0, 1.0))


def assign_weights(
    obj: bpy.types.Object,
    bone_names: list[str],
    weight_fn: Callable[[Vector], dict[str, float]],
) -> None:
    vgs: dict[str, bpy.types.VertexGroup] = {}
    for bn in bone_names:
        vgs[bn] = obj.vertex_groups.get(bn) or obj.vertex_groups.new(name=bn)
    for v in obj.data.vertices:
        wdict = weight_fn(v.co)
        total = sum(max(0.0, w) for w in wdict.values())
        if total <= 1e-6:
            vgs["Hips"].add([v.index], 1.0, "REPLACE")
            continue
        for bn, w in wdict.items():
            if w > 1e-5 and bn in vgs:
                vgs[bn].add([v.index], w / total, "REPLACE")


def build_loft_mesh(
    name: str,
    rings_pts: list[list[Vector]],
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn: Callable[[Vector], dict[str, float]],
    closed_u: bool = True,
    taper_val: float = 0.0,
    v_coords: list[float] | None = None,
    cap_bottom: bool = False,
    cap_top: bool = False,
    inner_v_taper_cut: float | None = None,
) -> bpy.types.Object:
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    nv = len(rings_pts)
    nu = len(rings_pts[0])
    verts = [[bm.verts.new(p) for p in ring] for ring in rings_pts]

    if v_coords is None:
        v_coords = [iv / float(max(1, nv - 1)) for iv in range(nv)]

    for iv in range(nv - 1):
        v0 = v_coords[iv]
        v1 = v_coords[iv + 1]
        face_taper = 1.0 if (inner_v_taper_cut is not None and max(v0, v1) >= inner_v_taper_cut) else taper_val
        u_steps = nu if closed_u else (nu - 1)
        for iu in range(u_steps):
            niu = (iu + 1) % nu
            u0 = iu / float(u_steps)
            u1 = (iu + 1) / float(u_steps)
            f = bm.faces.new((verts[iv][iu], verts[iv][niu], verts[iv + 1][niu], verts[iv + 1][iu]))
            uvs = (
                zone_uv(u0, v0, zone),
                zone_uv(u1, v0, zone),
                zone_uv(u1, v1, zone),
                zone_uv(u0, v1, zone),
            )
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - face_taper)

    if cap_bottom and closed_u:
        c_pos = sum(rings_pts[0], Vector((0.0, 0.0, 0.0))) / float(nu)
        vc = bm.verts.new(c_pos)
        for iu in range(nu):
            niu = (iu + 1) % nu
            f = bm.faces.new((verts[0][niu], verts[0][iu], vc))
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(0.5, 0.02, zone)
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    if cap_top and closed_u:
        c_pos = sum(rings_pts[-1], Vector((0.0, 0.0, 0.0))) / float(nu)
        vc = bm.verts.new(c_pos)
        cap_taper = 1.0 if (inner_v_taper_cut is not None and v_coords[-1] >= inner_v_taper_cut) else taper_val
        for iu in range(nu):
            niu = (iu + 1) % nu
            f = bm.faces.new((verts[-1][iu], verts[-1][niu], vc))
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(0.5, 0.98, zone)
                loop[taper_layer].uv = (1.0, 1.0 - cap_taper)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    outfit_col.objects.link(obj)
    assign_weights(obj, bone_names, weight_fn)
    return obj


def build_tube_along_spine(
    name: str,
    spine: list[Vector],
    rads: list[float],
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn: Callable[[Vector], dict[str, float]],
    nu: int = 10,
    flatten_y: float = 1.0,
    taper_val: float = 0.15,
) -> bpy.types.Object:
    rings = []
    n = len(spine)
    for i, (pt, rad) in enumerate(zip(spine, rads)):
        tang = spine[min(n - 1, i + 1)] - spine[max(0, i - 1)]
        if tang.length_squared < 1e-10:
            tang = Vector((0.0, 0.0, -1.0))
        else:
            tang.normalize()
        ref = Vector((0.0, 1.0, 0.0))
        if abs(tang.dot(ref)) > 0.92:
            ref = Vector((1.0, 0.0, 0.0))
        u_ax = tang.cross(ref).normalized()
        v_ax = u_ax.cross(tang).normalized()
        ring = []
        for iu in range(nu):
            a = 2.0 * math.pi * iu / float(nu)
            ring.append(pt + u_ax * (math.cos(a) * rad) + v_ax * (math.sin(a) * rad * flatten_y))
        rings.append(ring)
    return build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names, weight_fn,
        closed_u=True, taper_val=taper_val, cap_bottom=True, cap_top=True,
    )


def snap_points_to_mesh(
    target_obj: bpy.types.Object,
    pts: list[Vector],
    offset: float,
    default_normal: Vector = Vector((0.0, -1.0, 0.0)),
    prefer_front: bool = False,
) -> list[Vector]:
    """Snap a list of 3D points cleanly onto `target_obj`'s surface + outward normal offset."""
    snapped: list[Vector] = []
    for p in pts:
        ok, loc, nrm, _fidx = target_obj.closest_point_on_mesh(p)
        if ok:
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else default_normal.normalized()
            if prefer_front and n_out.y > 0.2:
                n_out = Vector((n_out.x, -abs(n_out.y), n_out.z)).normalized()
            snapped.append(loc + n_out * offset)
        else:
            snapped.append(p)
    return snapped


def transfer_weights_from_mesh(
    obj: bpy.types.Object,
    source_obj: bpy.types.Object,
    bone_names: list[str],
) -> None:
    """Copy exact interpolated vertex weights from `source_obj` onto `obj` via DATA_TRANSFER."""
    obj.vertex_groups.clear()
    for bn in bone_names:
        obj.vertex_groups.new(name=bn)
    mod = obj.modifiers.new(name="CopySurfaceWeights", type="DATA_TRANSFER")
    mod.object = source_obj
    mod.use_vert_data = True
    mod.data_types_verts = {"VGROUP_WEIGHTS"}
    mod.vert_mapping = "POLYINTERP_NEAREST"
    mod.layers_vgroup_select_src = "ALL"
    mod.layers_vgroup_select_dst = "NAME"
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


# -----------------------------------------------------------------------------
# 2048x2048 sRGB 2-Zone Composite Staff Atlas Painter
# -----------------------------------------------------------------------------

def build_staff_atlas(
    base_atlas_path: Path,
    out_path: Path,
    spec: StaffUniformSpec,
    is_male: bool,
    size: int = 2048,
    custom_atlas_hook: Callable[..., None] | None = None,
) -> Path:
    """Paint crisp 2048x2048 sRGB 2-zone composite atlas preserving left-half mannequin + alpha=0.5."""
    half = size // 2
    pal = build_staff_palette(spec)

    src_img = bpy.data.images.load(str(base_atlas_path), check_existing=False)
    sw, sh = int(src_img.size[0]), int(src_img.size[1])
    src_arr = np.empty(sw * sh * 4, dtype=np.float32)
    src_img.pixels.foreach_get(src_arr)
    src_arr = src_arr.reshape((sh, sw, 4))
    bpy.data.images.remove(src_img)

    canvas = np.ones((size, size, 4), dtype=np.float32)
    ys = (np.arange(size) * sh) // size
    xs = (np.arange(half) * sw) // half
    canvas[:, :half, :] = src_arr[np.ix_(ys, xs)]

    def zone_slice(zone: tuple[tuple[float, float], tuple[float, float]]):
        (u0, u1), (v0, v1) = zone
        x0, x1 = half + int(round(u0 * half)), half + int(round(u1 * half))
        y0, y1 = int(round(v0 * size)), int(round(v1 * size))
        sub = canvas[y0:y1, x0:x1]
        h_s, w_s = sub.shape[0], sub.shape[1]
        vv, uu = np.mgrid[0:h_s, 0:w_s]
        u_l = (uu + 0.5) / float(max(1, w_s))
        v_l = (vv + 0.5) / float(max(1, h_s))
        return sub, u_l.astype(np.float32), v_l.astype(np.float32)

    # Sample canonical median mannequin skin tone from cheek zone (alpha > 0.95)
    cheek_patch = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid_skin = (cheek_patch[..., 3] > 0.95) & (cheek_patch[..., 0] > 0.72) & (cheek_patch[..., 1] > 0.62)
    if np.any(valid_skin):
        med_rgb = np.median(cheek_patch[valid_skin, :3], axis=0)
        skin_base = (float(med_rgb[0]), float(med_rgb[1]), float(med_rgb[2]))
    else:
        skin_base = (0.976, 0.878, 0.835)
    skin_chin_shd = (skin_base[0] * 0.90, skin_base[1] * 0.83, skin_base[2] * 0.80)

    # =========================================================================
    # 1. ZONE_TORSO (799 x 737 px) — All 8 cuts + crisp tailored cel folds & weave
    # u=0.50 front center, u=0.25 char-R, u=0.75 char-L, u=0/1 back center
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    j_pal = pal["jacket"]
    sub[..., :3] = j_pal["mid"]
    sub[..., 3] = 1.0

    # Broad form shading (upper chest lift, side arm-crease shadow, back blade sheen)
    chest_hi = smoothstep(0.28, 0.86, v) * (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50)))
    back_hi = smoothstep(0.32, 0.84, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_hi, back_hi * 0.72) * 0.55, j_pal["lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.014, 0.10, side_dist)) * smoothstep(0.10, 0.24, v)
    blend_rgb(sub, side_ao * 0.52, j_pal["shd"])

    # TwoTone upper shoulder yoke (cuts across upper chest & back)
    if spec.cut == "TwoTone":
        yoke_v = 0.70 - 0.045 * np.abs(np.sin((u - 0.50) * math.pi * 2.0))
        in_yoke = smoothstep(yoke_v - 0.008, yoke_v + 0.008, v)
        blend_rgb(sub, in_yoke, pal["facing"]["mid"])
        blend_rgb(sub, in_yoke * chest_hi * 0.45, pal["facing"]["lit"])
        yoke_line = 1.0 - smoothstep(0.005, 0.011, np.abs(v - yoke_v))
        blend_rgb(sub, yoke_line, pal["trim"]["mid"] if spec.has_mark("Piping") else j_pal["ink"])
    elif spec.is_trades:
        # Subtle tailored trades yoke seam
        yoke_v = 0.74 - 0.03 * np.abs(np.sin((u - 0.50) * math.pi * 2.0))
        yoke_line = 1.0 - smoothstep(0.003, 0.007, np.abs(v - yoke_v))
        blend_rgb(sub, yoke_line * 0.72, pal["trim"]["mid"] if spec.has_mark("Piping") else j_pal["ink"])

    # Horizontal reflective band across lower chest/waist (Reflective mark or Mechanic or HighVisibility)
    if spec.has_reflective or spec.cut == "HighVisibility":
        v_ref = 0.34 if spec.cut == "HighVisibility" else 0.38
        band_outer = 1.0 - smoothstep(0.036, 0.044, np.abs(v - v_ref))
        band_silver = 1.0 - smoothstep(0.017, 0.023, np.abs(v - v_ref))
        blend_rgb(sub, band_outer, pal["trim"]["mid"] if spec.cut == "HighVisibility" else pal["accent"]["mid"])
        blend_rgb(sub, band_silver, pal["silver"]["lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.007, np.abs(np.abs(v - v_ref) - 0.040))) * 0.75, j_pal["ink"])
        if spec.cut == "HighVisibility":
            v_ref2 = 0.18
            band2_o = 1.0 - smoothstep(0.032, 0.040, np.abs(v - v_ref2))
            band2_s = 1.0 - smoothstep(0.014, 0.020, np.abs(v - v_ref2))
            blend_rgb(sub, band2_o, pal["trim"]["mid"])
            blend_rgb(sub, band2_s, pal["silver"]["lit"])

    # Crisp ChestStripe
    if spec.has_mark("ChestStripe"):
        cs_band = 1.0 - smoothstep(0.024, 0.030, np.abs(v - 0.68))
        blend_rgb(sub, cs_band, pal["trim"]["mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.006, np.abs(np.abs(v - 0.68) - 0.028))) * 0.72, j_pal["ink"])

    # Front tailoring: Vest / Blazer V-opening, lapels, placket, pockets
    du_f = np.abs(u - 0.50)
    if spec.is_blazer or spec.is_vest:
        v_open_bot = 0.44 if spec.is_vest else 0.46
        v_slope = 0.24 if spec.is_double_breasted else 0.31
        open_hw = np.maximum(0.0, (v - v_open_bot) * v_slope)
        in_v = (du_f < open_hw) & (v > v_open_bot)
        # Crisp V-opening edge (dark interior shadow just inside V + piping if Piping mark)
        edge_d = np.abs(du_f - open_hw)
        v_edge = (1.0 - smoothstep(0.003, 0.008, edge_d)) * smoothstep(v_open_bot - 0.01, v_open_bot + 0.02, v)
        blend_rgb(sub, in_v.astype(np.float32), pal["blouse"]["mid"])
        if spec.has_mark("Piping"):
            pipe_m = (1.0 - smoothstep(0.005, 0.011, np.abs(du_f - (open_hw + 0.008)))) * smoothstep(v_open_bot, v_open_bot + 0.02, v)
            blend_rgb(sub, pipe_m, pal["accent"]["lit"])
        blend_rgb(sub, v_edge * 0.85, j_pal["ink"])

        # Center front overlap seam below V-apex
        overlap_u = 0.50 + (0.042 if spec.is_double_breasted else 0.0)
        seam_m = (1.0 - smoothstep(0.0025, 0.006, np.abs(u - overlap_u))) * (1.0 - smoothstep(v_open_bot - 0.01, v_open_bot + 0.01, v))
        blend_rgb(sub, seam_m * 0.78, j_pal["ink"])

        # Tailored blazer welt hip pockets
        if spec.is_blazer:
            for sgn in (-1.0, 1.0):
                d_pk = _sd_box(u, v, 0.50 + sgn * 0.135, 0.20, 0.055, 0.010)
                blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.004, d_pk)) * 0.75, j_pal["shd"])
                blend_rgb(sub, (1.0 - smoothstep(0.002, 0.006, np.abs(d_pk))) * 0.82, j_pal["ink"])
            # Back center vent seam
            back_vent = (1.0 - smoothstep(0.0025, 0.006, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.30, 0.34, v))
            blend_rgb(sub, back_vent * 0.80, j_pal["ink"])
    elif not spec.is_apron:
        # Button-down shirt placket or trades center zipper
        if spec.is_trades:
            zip_bg = 1.0 - smoothstep(0.007, 0.011, du_f)
            blend_rgb(sub, zip_bg, pal["leather"]["mid"])
            zip_teeth = (1.0 - smoothstep(0.0025, 0.0045, du_f)) * (0.55 + 0.45 * np.sin(v * 240.0))
            blend_rgb(sub, zip_teeth * 0.65, pal["silver"]["mid"])
        else:
            placket_edge = 1.0 - smoothstep(0.0025, 0.006, np.abs(du_f - 0.014))
            blend_rgb(sub, placket_edge * 0.75, j_pal["ink"])
            # Crisp subtle shirt buttons along center placket
            for vb in (0.28, 0.42, 0.56, 0.70, 0.84):
                db = np.sqrt(((u - 0.50) / 0.007) ** 2 + ((v - vb) / 0.008) ** 2)
                blend_rgb(sub, (1.0 - smoothstep(0.85, 1.15, db)) * 0.85, j_pal["ink"])
                blend_rgb(sub, (1.0 - smoothstep(0.45, 0.75, db)) * 0.90, pal["white"]["lit"])

        # Tailored twin chest pockets on dress uniform shirts & trades jackets
        if spec.has_epaulettes or spec.is_trades:
            for sgn in (-1.0, 1.0):
                pcx = 0.50 + sgn * 0.112
                pcy = 0.625
                d_box = _sd_box(u, v, pcx, pcy, 0.048, 0.056)
                blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.004, d_box)) * 0.18, j_pal["shd"])
                blend_rgb(sub, (1.0 - smoothstep(0.002, 0.006, np.abs(d_box))) * 0.78, j_pal["ink"])
                # Pocket flap line
                d_flap = _sd_segment(u, v, pcx - 0.046, pcy + 0.022, pcx + 0.046, pcy + 0.022)
                blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.006, d_flap)) * 0.80, j_pal["ink"])

    # Back center seam & subtle trades back badge block
    paint_seam_line(sub, u, v, (0.004, 0.92), (0.004, 0.52), (0.004, 0.12),
                    width=0.0026, ink_rgb=j_pal["ink"], ink_strength=0.45)

    # Soft anime cel cloth folds (applied OVER patterns via luminance modulation!)
    paint_cel_fold(sub, u, v, (0.285, 0.70), (0.335, 0.61), (0.390, 0.52),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.28, ink_strength=0.52,
                   ink_rgb=j_pal["ink"])
    paint_cel_fold(sub, u, v, (0.715, 0.70), (0.665, 0.61), (0.610, 0.52),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.44, highlight_strength=0.28, ink_strength=0.52,
                   ink_rgb=j_pal["ink"])
    paint_cel_fold(sub, u, v, (0.215, 0.66), (0.165, 0.55), (0.115, 0.42),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.24, ink_strength=0.48,
                   ink_rgb=j_pal["ink"])
    paint_cel_fold(sub, u, v, (0.785, 0.66), (0.835, 0.55), (0.885, 0.42),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.24, ink_strength=0.48,
                   ink_rgb=j_pal["ink"])
    # Subtle hem & waist seam shading
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, v)) * 0.72, j_pal["ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.017, weave_freq_u=190.0, weave_freq_v=160.0, fleece_mottle=0.012, seed=13)

    # =========================================================================
    # 2. ZONE_NECKWEAR (113 x 737 px portrait) — Crisp Tie / StripedTie / Silk Scarf
    # =========================================================================
    sub, u, v = zone_slice(ZONE_NECKWEAR)
    nk_pal = pal["trim"] if spec.is_vest else pal["accent"]
    sub[..., :3] = nk_pal["mid"]
    sub[..., 3] = 1.0
    # Silky lengthwise sheen + edge shadow
    silk_hi = 1.0 - smoothstep(0.08, 0.36, np.abs(u - 0.44))
    blend_rgb(sub, silk_hi * 0.52, nk_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.16, np.minimum(u, 1.0 - u))) * 0.48, nk_pal["shd"])
    if spec.has_mark("StripedTie"):
        # Razor-sharp diagonal regimental tie stripes
        diag = (v * 9.5 + u * 0.75) % 1.0
        st_m = (1.0 - smoothstep(0.16, 0.21, np.abs(diag - 0.50)))
        blend_rgb(sub, st_m, pal["hardware"]["lit"])
        st_edge = 1.0 - smoothstep(0.015, 0.035, np.abs(np.abs(diag - 0.50) - 0.185))
        blend_rgb(sub, st_edge * 0.45, nk_pal["ink"])
    elif spec.has_scarf:
        # Elegant fine metallic/contrast trim stripe near scarf tail tips (v < 0.18)
        hem_bar = 1.0 - smoothstep(0.018, 0.026, np.abs(v - 0.11))
        blend_rgb(sub, hem_bar, pal["hardware"]["lit"])
    # Subtle knot shadow at top
    blend_rgb(sub, smoothstep(0.84, 0.96, v) * 0.35, nk_pal["shd"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=45.0, weave_freq_v=180.0, fleece_mottle=0.008, seed=19)

    # =========================================================================
    # 3. ZONE_LANYARD (113 x 737 px portrait) — Strap + Understated Staff ID Card
    # =========================================================================
    sub, u, v = zone_slice(SUBZONE_LANYARD_STRAP)
    sub[..., :3] = pal["trim"]["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.18, np.abs(u - 0.50))) * 0.35, pal["trim"]["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.18, np.minimum(u, 1.0 - u))) * 0.50, pal["trim"]["shd"])
    # Metallic clasp at bottom of strap
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.08, v)), pal["hardware"]["mid"])

    sub, u, v = zone_slice(SUBZONE_LANYARD_CARD)
    sub[..., :3] = pal["facing"]["mid"]
    sub[..., 3] = 1.0
    # Crisp inner white card inside facing frame border
    in_card = (u > 0.10) & (u < 0.90) & (v > 0.08) & (v < 0.90)
    blend_rgb(sub, in_card.astype(np.float32), (0.96, 0.955, 0.935))
    # Header bar in accent color
    in_hdr = in_card & (v > 0.74)
    blend_rgb(sub, in_hdr.astype(np.float32), pal["accent"]["mid"])
    # Subtle neutral ID photo silhouette box (no commercial branding)
    in_photo = (u > 0.24) & (u < 0.76) & (v > 0.38) & (v < 0.68)
    blend_rgb(sub, in_photo.astype(np.float32), (0.56, 0.63, 0.70))
    # Two clean abstract text bars below photo
    for vy in (0.28, 0.18):
        d_ln = _sd_box(u, v, 0.50, vy, 0.28, 0.022)
        blend_rgb(sub, (1.0 - smoothstep(-0.005, 0.010, d_ln)) * 0.80, pal["leather"]["mid"])

    # =========================================================================
    # 4. ZONE_SLEEVE (655 x 410 px) — Long cuffed or Rolled short sleeves
    # u=0.50 outer arm, v=0.00 cuff -> v=1.00 shoulder cap
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sl_pal = pal["sleeve"]
    sub[..., :3] = sl_pal["mid"]
    sub[..., 3] = 1.0
    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.18, 0.82, v)
    blend_rgb(sub, outer_hi * 0.45, sl_pal["lit"])
    inner_ao = 1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_ao * 0.52, sl_pal["shd"])

    if spec.cut == "TwoTone":
        cap_m = smoothstep(0.76, 0.80, v)
        blend_rgb(sub, cap_m, pal["facing"]["mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.78))) * 0.80, pal["trim"]["mid"])
    if spec.has_mark("Piping"):
        pipe_m = 1.0 - smoothstep(0.012, 0.020, np.abs(u - 0.50))
        blend_rgb(sub, pipe_m, pal["trim"]["mid"])
    if spec.has_reflective:
        r_band = 1.0 - smoothstep(0.042, 0.052, np.abs(v - 0.64))
        r_core = 1.0 - smoothstep(0.020, 0.028, np.abs(v - 0.64))
        blend_rgb(sub, r_band, pal["accent"]["mid"])
        blend_rgb(sub, r_core, pal["silver"]["lit"])

    # Cuff zone (v in [0.00, 0.16])
    cuff_v = 0.16
    in_cuff = 1.0 - smoothstep(cuff_v - 0.006, cuff_v + 0.006, v)
    if spec.has_mark("CollarAndCuffs") or spec.has_rolled_sleeves:
        cuff_col = pal["accent"]["mid"] if spec.has_mark("CollarAndCuffs") else sl_pal["shd"]
        blend_rgb(sub, in_cuff, cuff_col)
    if spec.is_blazer and not spec.has_rolled_sleeves:
        # Crisp white dress shirt cuff peeking at very bottom (v < 0.045)
        shirt_peek = 1.0 - smoothstep(0.040, 0.048, v)
        blend_rgb(sub, shirt_peek, pal["blouse"]["lit"])
    if spec.has_cuff_bands and not spec.has_rolled_sleeves:
        for vb in (0.125, 0.185):
            cb_m = 1.0 - smoothstep(0.012, 0.018, np.abs(v - vb))
            blend_rgb(sub, cb_m, pal["hardware"]["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - cuff_v))) * 0.82, sl_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, v)) * 0.82, sl_pal["ink"])

    # Soft elbow cel creases & cuff gather folds
    paint_cel_fold(sub, u, v, (0.10, 0.56), (0.24, 0.52), (0.38, 0.47),
                   shadow_width=0.032, highlight_width=0.022, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.26, ink_strength=0.52,
                   ink_rgb=sl_pal["ink"])
    paint_cel_fold(sub, u, v, (0.90, 0.56), (0.76, 0.52), (0.62, 0.47),
                   shadow_width=0.032, highlight_width=0.022, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.45, highlight_strength=0.26, ink_strength=0.52,
                   ink_rgb=sl_pal["ink"])
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=cuff_v, v_top=0.33, num_pleats=6, phase_offset=0.2,
        shadow_strength=0.36, highlight_strength=0.22, ink_rgb=sl_pal["ink"], ink_strength=0.40,
    )
    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=140.0, weave_freq_v=110.0, fleece_mottle=0.011, seed=29)

    # =========================================================================
    # 5. ZONE_APRON_SKIRT (225 x 410 px) & ZONE_APRON_BIB (143 x 410 px)
    # Crisp tailored canvas/pinstripe apron — understated, zero loud logos/mascots!
    # =========================================================================
    ap_pal = pal["accent"]
    for z_ap, is_skirt_z in ((ZONE_APRON_SKIRT, True), (ZONE_APRON_BIB, False)):
        sub, u, v = zone_slice(z_ap)
        sub[..., :3] = ap_pal["mid"]
        sub[..., 3] = 1.0
        # Soft form highlight down center, subtle depth at outer sides
        blend_rgb(sub, (1.0 - smoothstep(0.12, 0.44, np.abs(u - 0.50))) * 0.42, ap_pal["lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.16, np.minimum(u, 1.0 - u))) * 0.42, ap_pal["shd"])

        if spec.cut == "StripedApron":
            # Razor-sharp vertical pinstripes matching portrait UV resolution
            stripe_freq = 14.0 if is_skirt_z else 9.0
            phase = (u * stripe_freq) % 1.0
            ps_m = 1.0 - smoothstep(0.12, 0.18, np.abs(phase - 0.50))
            blend_rgb(sub, ps_m, pal["trim"]["lit"])

        if is_skirt_z:
            # Crisp trim hem border along bottom & outer sides
            border = np.maximum(
                1.0 - smoothstep(0.032, 0.042, v),
                1.0 - smoothstep(0.028, 0.038, np.minimum(u, 1.0 - u)),
            )
            blend_rgb(sub, border, pal["trim"]["mid"])
            # Tailored double-compartment front utility pocket
            d_pk = _sd_box(u, v, 0.50, 0.62, 0.27, 0.17)
            in_pk = 1.0 - smoothstep(-0.004, 0.006, d_pk)
            blend_rgb(sub, in_pk * 0.14, ap_pal["shd"])
            # Trim welt along top lip of pocket
            pk_lip = (1.0 - smoothstep(0.012, 0.020, np.abs(v - 0.78))) * (1.0 - smoothstep(0.25, 0.28, np.abs(u - 0.50)))
            blend_rgb(sub, pk_lip, pal["trim"]["mid"])
            blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(d_pk))) * 0.82, ap_pal["ink"])
            # Center pocket divider stitch
            div_m = (1.0 - smoothstep(0.004, 0.010, np.abs(u - 0.50))) * in_pk
            blend_rgb(sub, div_m * 0.75, ap_pal["ink"])
            # Gentle vertical drape folds
            paint_cel_fold(sub, u, v, (0.28, 0.88), (0.25, 0.50), (0.22, 0.10),
                           shadow_width=0.042, highlight_width=0.030, ink_width=0.0045,
                           shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.26, ink_strength=0.42,
                           ink_rgb=ap_pal["ink"])
            paint_cel_fold(sub, u, v, (0.72, 0.88), (0.75, 0.50), (0.78, 0.10),
                           shadow_width=0.042, highlight_width=0.030, ink_width=0.0045,
                           shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.26, ink_strength=0.42,
                           ink_rgb=ap_pal["ink"])
        else:
            # Bib top contrast trim hem + subtle corner brass grommet dots
            top_trim = 1.0 - smoothstep(0.055, 0.070, 1.0 - v)
            blend_rgb(sub, top_trim, pal["trim"]["mid"])
            blend_rgb(sub, (1.0 - smoothstep(0.006, 0.014, np.abs(v - 0.93))) * 0.80, ap_pal["ink"])
            for gx in (0.18, 0.82):
                dg = np.sqrt(((u - gx) / 0.035) ** 2 + ((v - 0.87) / 0.016) ** 2)
                blend_rgb(sub, 1.0 - smoothstep(0.75, 1.10, dg), pal["hardware"]["lit"])
        apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=95.0, weave_freq_v=145.0, fleece_mottle=0.014, seed=37)

    # =========================================================================
    # 6. ZONE_PELVIS (512 x 184 px) & ZONE_BOTTOM (512 x 389 px)
    # Exact matching width so Security side trim stripe aligns 1:1 across hip-to-leg weld!
    # =========================================================================
    tr_pal = pal["trousers"]
    SEC_STRIPE_HW = 0.034

    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = tr_pal["mid"]
    sub[..., 3] = 1.0
    hip_hi = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37))) + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.48, tr_pal["lit"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.42, tr_pal["shd"])
    paint_seam_line(sub, u, v, (0.50, 0.92), (0.50, 0.52), (0.50, 0.12),
                    width=0.0030, ink_rgb=tr_pal["ink"], ink_strength=0.72)
    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.43, 0.36), (0.35, 0.54),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.30, ink_strength=0.48,
                   ink_rgb=tr_pal["ink"])
    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.57, 0.36), (0.65, 0.54),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.45, highlight_strength=0.30, ink_strength=0.48,
                   ink_rgb=tr_pal["ink"])
    if spec.role == "security":
        for u_hip in (0.25, 0.75):
            st_h = 1.0 - smoothstep(SEC_STRIPE_HW - 0.004, SEC_STRIPE_HW + 0.004, np.abs(u - u_hip))
            blend_rgb(sub, st_h, pal["trim"]["mid"])
    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=150.0, weave_freq_v=75.0, fleece_mottle=0.015, seed=41)

    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = tr_pal["mid"]
    sub[..., 3] = 1.0
    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.80, 0.98, v))
    blend_rgb(sub, inner_leg * 0.55, tr_pal["shd"])
    front_hi = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.08, 0.90, v)
    back_hi = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.12, 0.86, v)
    blend_rgb(sub, np.maximum(front_hi * 0.52, back_hi * 0.30), tr_pal["lit"])
    # Pressed trouser front crease line on formal uniform roles
    if not spec.is_trades:
        crease_m = (1.0 - smoothstep(0.004, 0.012, np.abs(u - 0.75))) * smoothstep(0.08, 0.92, v)
        blend_rgb(sub, crease_m * 0.28, tr_pal["lit"])
    if spec.role == "security":
        st_l = 1.0 - smoothstep(SEC_STRIPE_HW - 0.004, SEC_STRIPE_HW + 0.004, np.abs(u - 0.50))
        blend_rgb(sub, st_l, pal["trim"]["mid"])
    elif spec.role == "mechanic":
        # Reinforced work-trouser front knee panel (u around 0.75, v around 0.48)
        d_knee = _sd_box(u, v, 0.75, 0.49, 0.14, 0.085)
        blend_rgb(sub, (1.0 - smoothstep(-0.006, 0.008, d_knee)) * 0.48, tr_pal["shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(d_knee))) * 0.78, tr_pal["ink"])
        # Lower-leg reflective safety band
        r_leg = 1.0 - smoothstep(0.032, 0.040, np.abs(v - 0.18))
        r_leg_s = 1.0 - smoothstep(0.014, 0.020, np.abs(v - 0.18))
        blend_rgb(sub, r_leg, pal["accent"]["mid"])
        blend_rgb(sub, r_leg_s, pal["silver"]["lit"])
    elif spec.role == "cleaner":
        hem_b = 1.0 - smoothstep(0.022, 0.030, np.abs(v - 0.09))
        blend_rgb(sub, hem_b, pal["accent"]["mid"])

    # Soft knee & ankle drape cel folds (applied over stripes/panels!)
    paint_cel_fold(sub, u, v, (0.92, 0.54), (0.78, 0.50), (0.64, 0.47),
                   shadow_width=0.034, highlight_width=0.026, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.28, ink_strength=0.45,
                   ink_rgb=tr_pal["ink"])
    paint_cel_fold(sub, u, v, (0.08, 0.52), (0.24, 0.48), (0.42, 0.50),
                   shadow_width=0.036, highlight_width=0.024, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.28, ink_strength=0.48,
                   ink_rgb=tr_pal["ink"])
    paint_cel_fold(sub, u, v, (0.12, 0.14), (0.50, 0.11), (0.90, 0.14),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.26, ink_strength=0.45,
                   ink_rgb=tr_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.65, tr_pal["ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=145.0, weave_freq_v=175.0, fleece_mottle=0.016, seed=43)

    # =========================================================================
    # 7. ZONE_HAT_CROWN & ZONE_HAT_BRIM (Single-color dark inner lining at v >= 0.84)
    # u=0.50 FRONT CENTER, v=0.00 base rim -> v=0.82 outer top -> v=0.84..1.00 inner lining
    # =========================================================================
    hat_pal = pal["hat"]
    sub, u, v = zone_slice(ZONE_HAT_CROWN)
    sub[..., :3] = hat_pal["mid"]
    sub[..., 3] = 1.0
    out_m = 1.0 - smoothstep(0.825, 0.840, v)
    blend_rgb(sub, smoothstep(0.35, 0.80, v) * out_m * 0.45, hat_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.25, v)) * out_m * 0.40, hat_pal["shd"])

    if spec.hat == "Peaked":
        # Dark lower hatband (v in [0.00, 0.34]) + metallic chinstrap cord + subtle cap badge
        in_band = (1.0 - smoothstep(0.33, 0.35, v)) * out_m
        blend_rgb(sub, in_band, (0.11, 0.13, 0.19))
        cord = (1.0 - smoothstep(0.014, 0.022, np.abs(v - 0.10))) * out_m * (1.0 - smoothstep(0.24, 0.30, np.abs(u - 0.50)))
        blend_rgb(sub, cord, pal["hardware"]["lit"])
        top_piping = (1.0 - smoothstep(0.010, 0.018, np.abs(v - 0.56))) * out_m
        blend_rgb(sub, top_piping, pal["hardware"]["mid"])
        # Understated metallic diamond station cap badge on front crown
        d_em = np.abs(u - 0.50) * 2.2 + np.abs(v - 0.45) * 1.4
        blend_rgb(sub, (1.0 - smoothstep(0.070, 0.085, d_em)) * out_m, pal["hardware"]["lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.032, 0.042, d_em)) * out_m, hat_pal["mid"])
    elif spec.hat == "HardHat":
        # Crisp reflective stripe along lower safety helmet band + glossy top highlight
        hh_ref = (1.0 - smoothstep(0.022, 0.032, np.abs(v - 0.22))) * out_m
        blend_rgb(sub, hh_ref, pal["silver"]["lit"])
        ridge_hi = (1.0 - smoothstep(0.03, 0.07, np.abs(u - 0.50))) * smoothstep(0.26, 0.80, v) * out_m
        blend_rgb(sub, ridge_hi * 0.55, hat_pal["lit"])
        # Subtle understated front shield emblem
        d_em = np.abs(u - 0.50) * 2.4 + np.abs(v - 0.42) * 1.6
        blend_rgb(sub, (1.0 - smoothstep(0.055, 0.070, d_em)) * out_m, pal["silver"]["lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.025, 0.035, d_em)) * out_m, hat_pal["mid"])
    elif spec.hat == "Visor":
        # Crisp top trim piping on open visor headband
        top_tr = (1.0 - smoothstep(0.03, 0.05, np.abs(v - 0.72))) * out_m
        blend_rgb(sub, top_tr, pal["trim"]["lit"])
    else:
        # 6-panel service Cap seams + subtle front emblem
        for su in (0.17, 0.33, 0.50, 0.67, 0.83):
            seam_c = (1.0 - smoothstep(0.003, 0.007, np.abs(u - su))) * out_m
            blend_rgb(sub, seam_c * 0.55, hat_pal["ink"])
        d_em = np.abs(u - 0.50) * 2.4 + np.abs(v - 0.34) * 1.6
        blend_rgb(sub, (1.0 - smoothstep(0.050, 0.065, d_em)) * out_m, pal["silver"]["lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.022, 0.032, d_em)) * out_m, hat_pal["mid"])
        apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=110.0, weave_freq_v=90.0, fleece_mottle=0.010, seed=53)
    # Single-color dark inner hat shell (v >= 0.84)
    blend_rgb(sub, smoothstep(0.830, 0.845, v), pal["dark_lining"])

    sub, u, v = zone_slice(ZONE_HAT_BRIM)
    brim_pal = cel_ramp((0.08, 0.09, 0.14)) if spec.hat == "Peaked" else hat_pal
    sub[..., :3] = brim_pal["mid"]
    sub[..., 3] = 1.0
    out_b = 1.0 - smoothstep(0.80, 0.82, v)
    blend_rgb(sub, smoothstep(0.15, 0.65, v) * out_b * 0.40, brim_pal["lit"])
    # Subtle front brim edge topstitching
    st_b = (1.0 - smoothstep(0.012, 0.022, np.abs(v - 0.70))) * out_b
    blend_rgb(sub, st_b * 0.55, brim_pal["ink"])
    # Underside of brim (v >= 0.82) dark matte single-color
    blend_rgb(sub, smoothstep(0.81, 0.83, v), pal["dark_lining"])

    # =========================================================================
    # 8. ZONE_COLLAR, ZONE_NECK_SKIN, ZONE_INNER_SHIRT, ZONE_SOCK
    # =========================================================================
    col_pal = pal["accent"] if spec.has_mark("CollarAndCuffs") else (pal["blouse"] if spec.is_vest else pal["jacket"])
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., :3] = col_pal["mid"]
    sub[..., 3] = 1.0
    out_c = 1.0 - smoothstep(0.80, 0.82, v)
    blend_rgb(sub, smoothstep(0.25, 0.75, v) * out_c * 0.42, col_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.026, v)) * out_c * 0.75, col_pal["ink"])
    if spec.has_mark("Piping"):
        blend_rgb(sub, (1.0 - smoothstep(0.025, 0.040, np.abs(v - 0.06))) * out_c, pal["trim"]["lit"])
    # Clean single-color inner collar wall (v >= 0.82)
    blend_rgb(sub, smoothstep(0.81, 0.83, v), col_pal["shd"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=65.0, weave_freq_v=85.0, fleece_mottle=0.010, seed=59)

    sub, u, v = zone_slice(ZONE_NECK_SKIN)
    sub[..., :3] = skin_base
    sub[..., 3] = 1.0
    chin_shd = smoothstep(0.68, 0.96, v) * (1.0 - smoothstep(0.10, 0.30, np.abs(u - 0.50)))
    blend_rgb(sub, chin_shd * 0.62, skin_chin_shd)

    sub, u, v = zone_slice(ZONE_INNER_SHIRT)
    sub[..., :3] = pal["blouse"]["mid"]
    sub[..., 3] = 1.0
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=80.0, weave_freq_v=60.0, fleece_mottle=0.008, seed=61)

    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = tr_pal["shd"]
    sub[..., 3] = 1.0
    sk_wave = np.cos(u * 20.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.20, -0.85, sk_wave) * 0.30, tr_pal["ink"])

    # =========================================================================
    # 9. ZONE_SHOE, ZONE_BELT, ZONE_GLOVE, ZONE_GEAR
    # =========================================================================
    sh_pal = pal["shoe_upper"]
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = sh_pal["mid"]
    sub[..., 3] = 1.0
    # Sole & heel welt
    sole_v = 0.24 if spec.is_trades else 0.18
    blend_rgb(sub, 1.0 - smoothstep(sole_v - 0.012, sole_v + 0.012, v), pal["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.010, 0.022, np.abs(v - sole_v)), sh_pal["ink"])
    # Subtle polished toe-cap highlight & lacing lines
    toe_hi = (1.0 - smoothstep(0.08, 0.22, np.abs(u - 0.50))) * smoothstep(sole_v + 0.04, 0.54, v) * (1.0 - smoothstep(0.54, 0.68, v))
    blend_rgb(sub, toe_hi * 0.55, sh_pal["lit"])
    for lv in (0.60, 0.68, 0.76):
        dl = _sd_segment(u, v, 0.42, lv, 0.58, lv)
        blend_rgb(sub, 1.0 - smoothstep(0.010, 0.020, dl), sh_pal["ink"])
    # Collar rim
    blend_rgb(sub, smoothstep(0.84, 0.90, v) * 0.55, sh_pal["shd"])

    # Belt strap + Radio + Pouch
    belt_pal = pal["trousers"] if spec.is_trades else pal["leather"]
    sub, u, v = zone_slice(SUBZONE_BELT_STRAP)
    sub[..., :3] = belt_pal["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.12, np.minimum(v, 1.0 - v))) * 0.65, belt_pal["ink"])
    # Metallic buckle centered at u=0.50
    d_bkl = _sd_box(u, v, 0.50, 0.50, 0.048, 0.40)
    d_bkl_in = _sd_box(u, v, 0.50, 0.50, 0.028, 0.22)
    blend_rgb(sub, (1.0 - smoothstep(-0.004, 0.006, d_bkl)), pal["hardware"]["lit"])
    blend_rgb(sub, (1.0 - smoothstep(-0.004, 0.006, d_bkl_in)), (0.28, 0.30, 0.35))

    sub, u, v = zone_slice(SUBZONE_BELT_RADIO)
    sub[..., :3] = pal["leather"]["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.16, np.minimum(u, 1.0 - u))) * 0.45, pal["leather"]["shd"])
    # Radio speaker grille slats + small red power LED
    for sv in (0.52, 0.60, 0.68, 0.76):
        dg = _sd_segment(u, v, 0.24, sv, 0.76, sv)
        blend_rgb(sub, 1.0 - smoothstep(0.016, 0.028, dg), (0.36, 0.40, 0.48))
    d_led = np.sqrt(((u - 0.26) / 0.065) ** 2 + ((v - 0.86) / 0.055) ** 2)
    blend_rgb(sub, 1.0 - smoothstep(0.80, 1.15, d_led), (0.86, 0.36, 0.30))

    sub, u, v = zone_slice(SUBZONE_BELT_POUCH)
    pch_pal = pal["accent"] if spec.role == "cleaner" else pal["leather"]
    sub[..., :3] = pch_pal["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.55, 0.90, v) * 0.35, pch_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.032, np.abs(v - 0.56))) * 0.85, pch_pal["ink"])
    d_snap = np.sqrt(((u - 0.50) / 0.07) ** 2 + ((v - 0.68) / 0.07) ** 2)
    blend_rgb(sub, 1.0 - smoothstep(0.75, 1.10, d_snap), pal["hardware"]["lit"])

    # Work / Cleaning Glove (ZONE_GLOVE)
    gl_pal = pal["accent"]
    sub, u, v = zone_slice(ZONE_GLOVE)
    sub[..., :3] = gl_pal["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.35, np.abs(u - 0.50))) * 0.38, gl_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.20, np.minimum(u, 1.0 - u))) * 0.42, gl_pal["shd"])
    # Reinforced glove cuff band (v >= 0.72) in trim color
    in_gcuff = smoothstep(0.70, 0.74, v)
    blend_rgb(sub, in_gcuff, pal["trim"]["mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.026, np.abs(v - 0.72))) * 0.80, gl_pal["ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=90.0, weave_freq_v=70.0, fleece_mottle=0.010, seed=67)

    # Gear Sub-Zones: Epaulettes, Shield & Bar Badges, Stud Button, Harness Strap, Armband
    ep_pal = pal["trousers"] if spec.is_blazer else pal["accent"]
    sub, u, v = zone_slice(SUBZONE_EPAULETTE)
    sub[..., :3] = ep_pal["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.12, np.minimum(v, 1.0 - v))) * 0.55, ep_pal["ink"])
    # Metallic rank stripes near outer shoulder end (u in [0.58, 0.88])
    for ru in (0.64, 0.74, 0.84):
        rb = 1.0 - smoothstep(0.018, 0.028, np.abs(u - ru))
        blend_rgb(sub, rb, pal["hardware"]["lit"])
    # Small metallic shoulder button near collar end (u = 0.18)
    d_eb = np.sqrt(((u - 0.18) / 0.045) ** 2 + ((v - 0.50) / 0.16) ** 2)
    blend_rgb(sub, 1.0 - smoothstep(0.75, 1.10, d_eb), pal["hardware"]["lit"])

    sub, u, v = zone_slice(SUBZONE_BADGE_SHIELD)
    sub[..., :3] = pal["leather"]["mid"]
    sub[..., 3] = 1.0
    rim_s = np.maximum(1.0 - smoothstep(0.08, 0.12, np.minimum(u, 1.0 - u)),
                       1.0 - smoothstep(0.08, 0.12, np.minimum(v, 1.0 - v)))
    blend_rgb(sub, rim_s, pal["hardware"]["lit"])
    d_star = np.abs(u - 0.50) * 1.1 + np.abs(v - 0.52) * 1.1
    blend_rgb(sub, 1.0 - smoothstep(0.18, 0.24, d_star), pal["hardware"]["lit"])

    sub, u, v = zone_slice(SUBZONE_BADGE_BAR)
    sub[..., :3] = pal["leather"]["mid"]
    sub[..., 3] = 1.0
    rim_b = np.maximum(1.0 - smoothstep(0.06, 0.10, np.minimum(u, 1.0 - u)),
                       1.0 - smoothstep(0.08, 0.12, np.minimum(v, 1.0 - v)))
    blend_rgb(sub, rim_b, pal["hardware"]["lit"])
    # Clean understated staff namebar silver accent line
    bar_l = (1.0 - smoothstep(0.06, 0.10, np.abs(v - 0.50))) * (1.0 - smoothstep(0.28, 0.34, np.abs(u - 0.54)))
    blend_rgb(sub, bar_l, pal["silver"]["lit"])
    dot_l = (u > 0.14) & (u < 0.24) & (v > 0.26) & (v < 0.74)
    blend_rgb(sub, dot_l.astype(np.float32), pal["accent"]["lit"])

    sub, u, v = zone_slice(SUBZONE_BUTTON)
    sub[..., :3] = pal["hardware"]["mid"]
    sub[..., 3] = 1.0
    d_btn = np.sqrt(((u - 0.50) / 0.42) ** 2 + ((v - 0.50) / 0.42) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.20, 0.70, d_btn)) * 0.55, pal["hardware"]["lit"])
    blend_rgb(sub, smoothstep(0.75, 0.96, d_btn) * 0.75, pal["hardware"]["ink"])

    sub, u, v = zone_slice(SUBZONE_HARNESS)
    sub[..., :3] = pal["accent"]["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, 1.0 - smoothstep(0.20, 0.26, np.abs(u - 0.50)), pal["silver"]["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.10, np.minimum(u, 1.0 - u))) * 0.60, pal["accent"]["ink"])

    sub, u, v = zone_slice(SUBZONE_ARMBAND)
    sub[..., :3] = pal["accent"]["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.14, np.minimum(v, 1.0 - v))) * 0.65, pal["accent"]["ink"])
    # Subtle crisp horizontal bar on armband
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.13, np.abs(v - 0.50))) * 0.75, pal["trim"]["lit"])

    if custom_atlas_hook is not None:
        custom_atlas_hook(canvas=canvas, zone_slice=zone_slice, pal=pal, spec=spec, is_male=is_male)

    # Guard against any NaN/Inf before writing PNG
    canvas = np.nan_to_num(canvas, nan=0.0, posinf=1.0, neginf=0.0)
    canvas = np.clip(canvas, 0.0, 1.0)

    out_path = Path(out_path).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_name = f"__staff_atlas_{spec.staff_id}_{'man' if is_male else 'woman'}"
    old = bpy.data.images.get(tmp_name)
    if old:
        bpy.data.images.remove(old)
    img = bpy.data.images.new(tmp_name, width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(canvas.ravel())
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


# -----------------------------------------------------------------------------
# Layer 0: BaseSkin (Mannequin Head/Hands/Gloves/Forearms) & Connected 36-seg NeckSkin
# -----------------------------------------------------------------------------

def build_base_skin(
    mannequin: bpy.types.Object,
    arm: bpy.types.Object,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    spec: StaffUniformSpec,
    stem: str,
    s: float,
    z_sleeve_cuff_l: float,
) -> bpy.types.Object:
    """Copy MannequinBody, cull covered cloth/limbs, keep 2.8 cm forearm tuck & 28-bone hands/gloves."""
    base_copy = mannequin.copy()
    base_copy.data = mannequin.data.copy()
    base_copy.name = f"{stem}_BaseSkin"

    uv0 = base_copy.data.uv_layers.get("UVMap")
    if uv0 is not None:
        for item in uv0.data:
            item.uv.x = item.uv.x * 0.5
    base_copy.data.materials.clear()
    base_copy.data.materials.append(mat)

    vg_names = {vg.index: vg.name for vg in base_copy.vertex_groups}
    vert_dom: list[str] = []
    for v in base_copy.data.vertices:
        bn, bw = "", -1.0
        for g in v.groups:
            if g.weight > bw:
                bw, bn = g.weight, vg_names.get(g.group, "")
        vert_dom.append(bn)

    p_wr_l = bone_pos(arm, "LeftWrist")
    p_el_l = bone_pos(arm, "LeftForearm")
    z_forearm_keep = (z_sleeve_cuff_l + 0.028 * s) if spec.has_rolled_sleeves else (p_wr_l.z + 0.028 * s)
    z_shoe_cut = 0.088 * s

    bm = bmesh.new()
    bm.from_mesh(base_copy.data)
    bm.verts.ensure_lookup_table()
    to_del = []
    for f in bm.faces:
        c = f.calc_center_median()
        bones = [vert_dom[v.index] for v in f.verts]
        dom = max(set(bones), key=bones.count)
        if dom == "Head":
            continue
        if dom in HAND_BONE_NAMES:
            continue
        if dom in ("Hips", "Chest", "LeftArm", "RightArm", "LeftThigh", "RightThigh", "LeftLeg", "RightLeg", "LeftFoot", "RightFoot"):
            to_del.append(f)
        elif dom in ("LeftForearm", "RightForearm"):
            if c.z > z_forearm_keep:
                to_del.append(f)
        elif c.z < z_shoe_cut:
            to_del.append(f)
    bmesh.ops.delete(bm, geom=to_del, context="FACES")

    # If gloved (Cleaner or Mark.Gloves), remap ONLY hand/finger/distal-wrist UVs into ZONE_GLOVE
    # while keeping 100% of the exact 28-bone vertex weights untouched!
    if spec.is_gloved:
        uv_layer = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.active
        deform_layer = bm.verts.layers.deform.active
        p_wr_r = bone_pos(arm, "RightWrist")
        p_el_r = bone_pos(arm, "RightForearm")
        arm_dir_l = (p_wr_l - p_el_l).normalized()
        arm_dir_r = (p_wr_r - p_el_r).normalized()
        if uv_layer is not None and deform_layer is not None:
            for f in bm.faces:
                # Check if face belongs to hand/glove (dominant bone in HAND_BONE_NAMES or distal wrist)
                c = f.calc_center_median()
                dom_bones = []
                for v in f.verts:
                    d = v[deform_layer]
                    if len(d) > 0:
                        best_g = max(d.items(), key=lambda kv: kv[1])[0]
                        dom_bones.append(vg_names.get(best_g, ""))
                dom = max(set(dom_bones), key=dom_bones.count) if dom_bones else ""
                is_left = c.x >= 0.0
                p_wr = p_wr_l if is_left else p_wr_r
                arm_dir = arm_dir_l if is_left else arm_dir_r
                along = (c - p_wr).dot(arm_dir)  # >0 toward fingertips, <0 up forearm
                if dom in HAND_BONE_NAMES or (dom in ("LeftForearm", "RightForearm") and along > -0.036 * s):
                    for loop in f.loops:
                        v_co = loop.vert.co
                        a_v = (v_co - p_wr).dot(arm_dir)
                        # v01: 0.05 at fingertips (~+0.13*s) -> 0.70 at wrist (0) -> 0.96 at cuff (-0.036*s)
                        v01 = _clamp01(0.70 - (a_v / (0.145 * s)) * 0.65)
                        rel = v_co - p_wr
                        u01 = 0.5 + 0.45 * math.atan2(rel.y, rel.x * (1.0 if is_left else -1.0)) / math.pi
                        loop[uv_layer].uv = zone_uv(u01, v01, ZONE_GLOVE)

    bm.to_mesh(base_copy.data)
    bm.free()
    base_copy.data.update()
    outfit_col.objects.link(base_copy)
    mannequin.hide_viewport = True
    return base_copy


def build_glove_cuffs(
    arm: bpy.types.Object,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    stem: str,
    s: float,
    is_male: bool,
) -> list[bpy.types.Object]:
    """Add crisp 3D work/cleaning glove cuff collars anchored around distal forearm/wrist."""
    objs: list[bpy.types.Object] = []
    k_m = 1.06 if is_male else 1.00
    for side in ("Left", "Right"):
        p_el = bone_pos(arm, f"{side}Forearm")
        p_wr = bone_pos(arm, f"{side}Wrist")
        sgn = 1.0 if side == "Left" else -1.0
        tang = (p_wr - p_el).normalized()
        out_ax = (Vector((sgn, 0.0, 0.0)) - tang * (sgn * tang.x)).normalized()
        fwd_ax = tang.cross(out_ax).normalized()
        if fwd_ax.y > 0.0:
            fwd_ax = -fwd_ax

        cuff_specs = [
            (0.00, 0.004 * s, 0.0235 * s * k_m),
            (0.35, -0.012 * s, 0.0255 * s * k_m),
            (0.72, -0.028 * s, 0.0285 * s * k_m),
            (0.92, -0.036 * s, 0.0300 * s * k_m),
            (1.00, -0.034 * s, 0.0230 * s * k_m),  # tucked clean return inside cuff
        ]
        rings = []
        vs = []
        for v_uv, off, rad in cuff_specs:
            pt = p_wr + tang * off
            rings.append([
                pt + out_ax * (math.cos(2.0 * math.pi * iu / 16.0) * rad)
                + fwd_ax * (math.sin(2.0 * math.pi * iu / 16.0) * rad * 0.88)
                for iu in range(16)
            ])
            vs.append(0.74 + 0.24 * v_uv)

        def make_w(sn=side, pel=p_el, pwr=p_wr):
            df = pwr - pel
            lf = max(0.05, df.length)
            dfn = df / lf
            def w_fn(co: Vector) -> dict[str, float]:
                tf = (co - pel).dot(dfn) / lf
                t_wr = 0.45 * _sstep(0.84, 1.02, tf)
                return {f"{sn}Forearm": 1.0 - t_wr, f"{sn}Wrist": t_wr}
            return w_fn

        objs.append(build_loft_mesh(
            f"{stem}_GloveCuff_{side}", rings, ZONE_GLOVE, outfit_col, mat,
            bone_names, make_w(), closed_u=True, taper_val=0.10, v_coords=vs,
            inner_v_taper_cut=0.95,
        ))
    return objs


def build_bare_elbow_bridges(
    arm: bpy.types.Object,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    stem: str,
    s: float,
    is_male: bool,
) -> list[bpy.types.Object]:
    """Bridge rolled short sleeve cuffs seamlessly into BaseSkin bare forearms (zero elbow gap)."""
    objs: list[bpy.types.Object] = []
    k_m = 1.08 if is_male else 1.00
    for side in ("Left", "Right"):
        p_sh = bone_pos(arm, f"{side}Arm")
        p_el = bone_pos(arm, f"{side}Forearm")
        p_wr = bone_pos(arm, f"{side}Wrist")
        sgn = 1.0 if side == "Left" else -1.0

        du = p_el - p_sh
        lu = max(0.05, du.length)
        du_n = du / lu
        df = p_wr - p_el
        lf = max(0.05, df.length)
        df_n = df / lf

        # Overlap deep inside rolled cuff (0.70 of upper arm) down past BaseSkin forearm top (0.35 of forearm)
        profile = [
            (p_el.lerp(p_wr, 0.35), 0.0265 * s * k_m, 0.00),
            (p_el.lerp(p_wr, 0.18), 0.0285 * s * k_m, 0.22),
            (p_el,                  0.0305 * s * k_m, 0.45),
            (p_sh.lerp(p_el, 0.88), 0.0320 * s * k_m, 0.68),
            (p_sh.lerp(p_el, 0.72), 0.0330 * s * k_m, 1.00),
        ]
        pts_only = [p[0] for p in profile]
        rings = []
        vs = []
        for i, (pt, rad, v_uv) in enumerate(profile):
            tang = (pts_only[min(len(pts_only) - 1, i + 1)] - pts_only[max(0, i - 1)]).normalized()
            out_ax = Vector((sgn, 0.0, 0.18)).normalized()
            out_ax = (out_ax - tang * out_ax.dot(tang))
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((sgn, 0.0, 0.0))
            out_ax.normalize()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax
            rings.append([
                pt + out_ax * (math.cos(2.0 * math.pi * iu / 18.0) * rad)
                + fwd_ax * (math.sin(2.0 * math.pi * iu / 18.0) * rad * 0.94)
                for iu in range(18)
            ])
            vs.append(0.10 + 0.40 * v_uv)

        def make_w(sn=side, pel=p_el, dfn=df_n, lfv=lf):
            def w_fn(co: Vector) -> dict[str, float]:
                tf = (co - pel).dot(dfn) / lfv
                if tf < -0.18:
                    return {f"{sn}Arm": 1.0}
                if tf < 0.18:
                    t_el = _sstep(-0.18, 0.18, tf)
                    return {f"{sn}Arm": 1.0 - t_el, f"{sn}Forearm": t_el}
                return {f"{sn}Forearm": 1.0}
            return w_fn

        objs.append(build_loft_mesh(
            f"{stem}_BareElbow_{side}", rings, ZONE_NECK_SKIN, outfit_col, mat,
            bone_names, make_w(), closed_u=True, taper_val=0.05, v_coords=vs,
        ))
    return objs


def build_neck_skin(
    body: AnimeBodyProfile,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    stem: str,
    is_male: bool,
) -> bpy.types.Object:
    """Connected 36-seg anatomical neck rising deep into the jaw, capped strictly at 0.88 Head."""
    s = body.s
    sh_z = body.sh_z
    neck_z = body.neck_z
    head_z = body.head_z
    nk_r = (0.036 if not is_male else 0.041) * s

    def w_neck(co: Vector) -> dict[str, float]:
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    neck_levels = [
        (sh_z - 0.065 * s, 0.070 * s, -0.066 * s, 0.064 * s, 0.00),
        (neck_z - 0.020 * s, 0.052 * s, -0.046 * s, 0.046 * s, 0.22),
        (neck_z + 0.006 * s, nk_r * 1.03, -nk_r * 1.00, nk_r * 0.95, 0.44),
        (head_z - 0.012 * s, nk_r * 0.98, -nk_r * 1.00, nk_r * 0.92, 0.66),
        (head_z + 0.016 * s, nk_r * 0.95, -nk_r * 0.94, nk_r * 0.90, 0.84),
        (head_z + 0.046 * s, nk_r * 0.86, -nk_r * 0.82, nk_r * 0.82, 1.00),
    ]
    nk_rings = [[
        Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / 36.0, yf_n, yb_n, rx_n), z_n))
        for iu in range(36)
    ] for z_n, rx_n, yf_n, yb_n, _ in neck_levels]
    return build_loft_mesh(
        f"{stem}_NeckSkin", nk_rings, ZONE_NECK_SKIN, outfit_col, mat,
        bone_names, w_neck, closed_u=True, taper_val=0.35, v_coords=[x[4] for x in neck_levels],
    )


# -----------------------------------------------------------------------------
# Layer 1: Welded Trousers + Crew Socks + Dress Oxfords / Work Boots
# -----------------------------------------------------------------------------

def build_staff_bottoms(
    arm: bpy.types.Object,
    body: AnimeBodyProfile,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
    is_male: bool,
) -> tuple[bpy.types.Object, float]:
    """Build ONE continuous welded bifurcated trouser mesh (exact Left == Right > 0 symmetry)."""
    s = body.s
    p_th_l = bone_pos(arm, "LeftThigh")
    p_kn_l = bone_pos(arm, "LeftLeg")
    p_ft_l = bone_pos(arm, "LeftFoot")
    hips_z = body.hips_z

    z_crotch = p_th_l.z - 0.088 * s
    z_waist_top = hips_z + 0.022 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    trades_pad = 0.0025 * s if spec.is_trades else 0.0
    top_leg_ease_x = (0.008 if not is_male else 0.008) * s + trades_pad
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    pelv_rings = []
    pelv_vs = [0.00, 0.25, 0.50, 0.75, 1.00]
    pelv_zs = [
        z_crotch,
        z_crotch + (hips_z - z_crotch) * 0.34,
        z_crotch + (hips_z - z_crotch) * 0.68,
        hips_z - 0.002 * s,
        z_waist_top,
    ]
    n_pw = 24
    for iv, z in enumerate(pelv_zs):
        top_tuck = 0.006 * s if iv == len(pelv_zs) - 1 else 0.0
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.007 * s + trades_pad - top_tuck,
            ease_front=0.006 * s + trades_pad - top_tuck,
            ease_back=0.012 * s + trades_pad - top_tuck,
            waist_fill=0.04,
        )
        if iv < len(pelv_zs) - 1:
            t_up = pelv_vs[iv] / 0.75
            rx_smooth = x_outer_top_leg - (0.006 * s) * (t_up ** 1.30)
            rx = max(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

    # K = 11 interior crotch saddle points -> exact 24-vert left/right leg loops
    p_crotch_front = pelv_rings[0][n_pw // 2]
    p_crotch_back = pelv_rings[0][0]
    crotch_bridge_pts = []
    for k in range(1, 12):
        t_c = k / 12.0
        pt_c = p_crotch_front.lerp(p_crotch_back, t_c)
        pt_c.z -= 0.015 * s * math.sin(t_c * math.pi)
        crotch_bridge_pts.append(pt_c)

    leg_rings_by_side: dict[str, list[list[Vector]]] = {}
    leg_vs_by_side: dict[str, list[float]] = {}
    leg_bones_by_side: dict[str, tuple[Vector, Vector, Vector]] = {}

    for side in ("Left", "Right"):
        p_th = bone_pos(arm, f"{side}Thigh")
        p_kn = bone_pos(arm, f"{side}Leg")
        p_ft = bone_pos(arm, f"{side}Foot")
        sgn = 1.0 if p_th.x >= 0.0 else -1.0
        leg_bones_by_side[side] = (p_th, p_kn, p_ft)

        def leg_bone_center(z_q: float, pth=p_th, pkn=p_kn, pft=p_ft) -> Vector:
            if z_q >= pkn.z:
                t = _clamp01((z_q - pkn.z) / max(0.05, pth.z - pkn.z))
                return pkn.lerp(pth, t)
            t = _clamp01((z_q - pft.z) / max(0.05, pkn.z - pft.z))
            return pft.lerp(pkn, t)

        # Tailored straight-leg uniform trousers (tucked -1.4 cm cleanly inside shoe collar!)
        tr_levels = [
            (p_ft.z - 0.014 * s,      0.004 * s,              0.004 * s,              0.004 * s,              0.000),
            (p_ft.z + 0.008 * s,      0.011 * s + trades_pad, 0.010 * s + trades_pad, 0.012 * s + trades_pad, 0.025),
            (p_ft.z + 0.042 * s,      0.014 * s + trades_pad, 0.012 * s + trades_pad, 0.015 * s + trades_pad, 0.075),
            (p_ft.z + 0.110 * s,      0.015 * s + trades_pad, 0.012 * s + trades_pad, 0.017 * s + trades_pad, 0.165),
            (p_kn.lerp(p_ft, 0.45).z, 0.014 * s + trades_pad, 0.010 * s + trades_pad, 0.016 * s + trades_pad, 0.295),
            (p_kn.z - 0.032 * s,      0.013 * s + trades_pad, 0.009 * s + trades_pad, 0.016 * s + trades_pad, 0.425),
            (p_kn.z + 0.004 * s,      0.014 * s + trades_pad, 0.009 * s + trades_pad, 0.017 * s + trades_pad, 0.485),
            (p_kn.z + 0.048 * s,      0.012 * s + trades_pad, 0.008 * s + trades_pad, 0.016 * s + trades_pad, 0.550),
            (p_th.lerp(p_kn, 0.58).z, 0.010 * s + trades_pad, 0.007 * s + trades_pad, 0.015 * s + trades_pad, 0.670),
            (p_th.lerp(p_kn, 0.36).z, 0.009 * s + trades_pad, 0.006 * s + trades_pad, 0.014 * s + trades_pad, 0.800),
            (z_crotch - 0.056 * s,    0.008 * s + trades_pad, 0.0055 * s + trades_pad, 0.014 * s + trades_pad, 0.885),
            (z_crotch - 0.036 * s,    0.008 * s + trades_pad, 0.0052 * s + trades_pad, 0.013 * s + trades_pad, 0.930),
            (z_crotch - 0.018 * s,    0.008 * s + trades_pad, 0.0050 * s + trades_pad, 0.013 * s + trades_pad, 0.968),
        ]
        leg_rings = []
        leg_vs = []
        n_lu = 24
        for z_l, ex, ef, eb, v_uv in tr_levels:
            bc = leg_bone_center(z_l)
            yf_l, yb_l, rx_l = body.leg_bounds(z_l)
            yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
            yc = 0.5 * (yf_d + yb_d)
            ry_h = 0.5 * (yb_d - yf_d)
            ring = []
            for iu in range(n_lu):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_lu)
                dx = sgn * math.cos(a) * rx_d
                dy = yc - math.sin(a) * ry_h
                ring.append(Vector((bc.x + dx, bc.y + dy, z_l)))
            leg_rings.append(ring)
            leg_vs.append(v_uv)

        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_bottoms_whole(co: Vector, region: str) -> dict[str, float]:
        z_hip_hi = hips_z + 0.008 * s
        z_hip_lo = z_crotch - 0.125 * s
        crotch_prox = _sstep(z_crotch - 0.045 * s, z_crotch + 0.005 * s, co.z)
        lat_core = _sstep(0.008 * s, 0.042 * s, abs(co.x))
        lat_eff = 1.0 - crotch_prox * (1.0 - lat_core)
        if region == "Pelvis":
            if co.z >= z_hip_hi or abs(co.x) < 0.004 * s:
                return {"Hips": 1.0}
            side_n = "Left" if co.x > 0.0 else "Right"
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_eff
            return {"Hips": 1.0 - t_th, f"{side_n}Thigh": t_th}
        side_n = region
        _pth, pkn, pft = leg_bones_by_side[side_n]
        if co.z > z_hip_lo:
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_eff
            return {"Hips": 1.0 - t_th, f"{side_n}Thigh": t_th}
        if co.z > pkn.z + 0.055 * s:
            return {f"{side_n}Thigh": 1.0}
        if co.z > pkn.z - 0.055 * s:
            t_kn = _sstep(pkn.z + 0.055 * s, pkn.z - 0.055 * s, co.z)
            return {f"{side_n}Thigh": 1.0 - t_kn, f"{side_n}Leg": t_kn}
        if co.z > pft.z + 0.045 * s:
            return {f"{side_n}Leg": 1.0}
        t_ft = _sstep(pft.z + 0.045 * s, pft.z + 0.002 * s, co.z)
        return {f"{side_n}Leg": 1.0 - t_ft, f"{side_n}Foot": t_ft}

    bottoms_obj = build_welded_bottoms(
        f"{stem}_BottomsWhole",
        waist_rings=pelv_rings,
        waist_vs=pelv_vs,
        crotch_bridge_pts=crotch_bridge_pts,
        leg_rings_by_side=leg_rings_by_side,
        leg_vs_by_side=leg_vs_by_side,
        pelvis_zone=ZONE_PELVIS,
        leg_zone=ZONE_BOTTOM,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_bottoms_whole,
        taper_val=0.0,
    )
    return bottoms_obj, x_outer_top_leg


def build_staff_shoes_and_socks(
    arm: bpy.types.Object,
    body: AnimeBodyProfile,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
    is_male: bool,
) -> list[bpy.types.Object]:
    """Build sleek uniform dress Oxfords (or rugged work boots for trades) + tucked dark socks."""
    s = body.s
    objs: list[bpy.types.Object] = []
    k_sh = (1.06 if is_male else 1.00) * (1.04 if spec.is_trades else 0.98)

    for side in ("Left", "Right"):
        p_ft = bone_pos(arm, f"{side}Foot")
        p_kn = bone_pos(arm, f"{side}Leg")

        # Tucked dark ankle sock (-1.4 cm inside shoe collar)
        sock_rings = []
        for iv in range(5):
            f = iv / 4.0
            z_s = (p_ft.z - 0.014 * s) + (0.068 * s) * f
            pt = p_ft.lerp(p_kn, _clamp01((z_s - p_ft.z) / max(0.05, p_kn.z - p_ft.z)))
            yf_l, yb_l, rx_l = body.leg_bounds(z_s)
            yf_s, yb_s, rx_s = yf_l - 0.002 * s, yb_l + 0.002 * s, rx_l + 0.002 * s
            yc = 0.5 * (yf_s + yb_s)
            ry_h = 0.5 * (yb_s - yf_s)
            sock_rings.append([
                Vector((pt.x + math.sin(2.0 * math.pi * iu / 16.0) * rx_s,
                        pt.y + yc - math.cos(2.0 * math.pi * iu / 16.0) * ry_h, z_s))
                for iu in range(16)
            ])

        def make_sock_w(sn=side, pft=p_ft):
            def w_fn(co: Vector) -> dict[str, float]:
                if co.z < pft.z + 0.015 * s:
                    return {f"{sn}Foot": 1.0}
                t_lg = _sstep(pft.z + 0.010 * s, pft.z + 0.055 * s, co.z)
                return {f"{sn}Foot": 1.0 - t_lg, f"{sn}Leg": t_lg}
            return w_fn

        objs.append(build_loft_mesh(
            f"{stem}_Sock_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
            bone_names, make_sock_w(), closed_u=True, taper_val=0.35,
        ))

        top_z = (0.104 if spec.is_trades else 0.088) * s
        shoe_levels = [
            (0.000 * s, 0.040 * s * k_sh, 0.130 * s * k_sh, 0.045 * s * k_sh, 0.00),
            (0.012 * s, 0.049 * s * k_sh, 0.148 * s * k_sh, 0.052 * s * k_sh, 0.12),
            (0.026 * s, 0.051 * s * k_sh, 0.150 * s * k_sh, 0.053 * s * k_sh, 0.28),
            (0.042 * s, 0.048 * s * k_sh, 0.132 * s * k_sh, 0.051 * s * k_sh, 0.48),
            (0.060 * s, 0.045 * s * k_sh, 0.098 * s * k_sh, 0.048 * s * k_sh, 0.70),
            (0.076 * s, 0.043 * s * k_sh, 0.068 * s * k_sh, 0.046 * s * k_sh, 0.88),
            (top_z,     0.040 * s * k_sh, 0.052 * s * k_sh, 0.042 * s * k_sh, 1.00),
        ]
        shoe_rings = []
        shoe_vs = []
        for z_l, rx, ry_f, ry_b, v_uv in shoe_levels:
            ring = []
            for iu in range(20):
                az = -math.pi + (2.0 * math.pi * iu) / 20.0
                cf = math.cos(az)
                ry = ry_f if cf >= 0.0 else ry_b
                z_cur = z_l
                if v_uv < 0.28 and cf > 0.65:
                    z_cur += 0.004 * s * ((cf - 0.65) / 0.35) ** 1.5
                if v_uv > 0.80 and cf > 0.50:
                    z_cur += 0.009 * s * ((cf - 0.50) / 0.50)
                ring.append(Vector((p_ft.x + math.sin(az) * rx, p_ft.y - cf * ry, z_cur)))
            shoe_rings.append(ring)
            shoe_vs.append(v_uv)

        def make_shoe_w(sn=side):
            return lambda _co: {f"{sn}Foot": 1.0}

        objs.append(build_loft_mesh(
            f"{stem}_Shoe_{side}", shoe_rings, ZONE_SHOE, outfit_col, mat,
            bone_names, make_shoe_w(), closed_u=True, taper_val=0.0,
            v_coords=shoe_vs, cap_bottom=True,
        ))
    return objs


# -----------------------------------------------------------------------------
# Layer 2 & Layer 3: Inner Shirt Bib + Welded Top/Blazer/Vest & Concentric Sleeves
# -----------------------------------------------------------------------------

def build_staff_inner_shirt(
    body: AnimeBodyProfile,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    stem: str,
    is_male: bool,
) -> bpy.types.Object:
    """Compact Layer 2 inner dress shirt strictly inside Vest/Blazer V-opening (zero armhole clip!)."""
    s = body.s
    chest_z = body.chest_z
    neck_z = body.neck_z
    sh_z = body.sh_z
    nk_r = (0.036 if not is_male else 0.041) * s

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    z_v_bot = sh_z - 0.145 * s
    z_top = neck_z + 0.006 * s
    rx_cap_max = (0.068 if not is_male else 0.080) * s
    yb_cap_max = (0.056 if not is_male else 0.064) * s
    y_chest_v = abs(body.torso_bounds(z_v_bot + 0.04 * s)[0])

    specs = [
        (0.00, z_v_bot,           0.036 * s,       y_chest_v - 0.004 * s, 0.044 * s, False),
        (0.30, z_v_bot + 0.045 * s, 0.054 * s,     y_chest_v + 0.003 * s, 0.052 * s, False),
        (0.62, sh_z - 0.045 * s,  rx_cap_max,      y_chest_v + 0.002 * s, yb_cap_max, False),
        (0.84, neck_z - 0.014 * s, nk_r * 1.32,    nk_r * 1.24,           nk_r * 1.18, False),
        (0.95, z_top,             nk_r * 1.13,     nk_r * 1.10,           nk_r * 1.04, True),
        (1.00, z_top - 0.004 * s, nk_r * 0.90,     nk_r * 0.88,           nk_r * 0.84, True),
    ]
    rings = []
    vs = []
    n_u = 36
    for f, z, rx_cap, yf_cap, yb_cap, is_rim in specs:
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            if is_rim:
                rx, yf, yb = rx_cap, -yf_cap, yb_cap
            else:
                yf_b, yb_b, rx_b = body.torso_draped(z, ease_x=0.002 * s, ease_front=0.004 * s, ease_back=0.002 * s, waist_fill=0.0)
                rx = min(rx_b, rx_cap)
                yf = max(yf_b, -yf_cap)
                yb = min(yb_b, yb_cap)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            ring.append(Vector((x_p, y_p, z)))
        rings.append(ring)
        vs.append(f)

    return build_loft_mesh(
        f"{stem}_InnerShirt", rings, ZONE_INNER_SHIRT, outfit_col, mat,
        bone_names, w_torso, closed_u=True, taper_val=1.0, v_coords=vs,
    )


def build_staff_top_and_sleeves(
    arm: bpy.types.Object,
    body: AnimeBodyProfile,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
    is_male: bool,
    x_outer_top_leg: float,
) -> tuple[bpy.types.Object, float, float]:
    """Build ONE continuous welded uniform top + sleeves (long cuffed or rolled short).

    Returns `(top_obj, z_hem, z_sleeve_cuff_l)`.
    """
    s = body.s
    hips_z = body.hips_z
    chest_z = body.chest_z
    sh_z = body.sh_z
    neck_z = body.neck_z
    p_sh_l = bone_pos(arm, "LeftArm")
    p_el_l = bone_pos(arm, "LeftForearm")

    # Strict arm-torso clearance: keep ribcage rx strictly inboard of LeftArm.x!
    # Woman LeftArm.x = 0.118*s, body ribcage = 0.104*s -> ease_x <= 0.007*s -> rx <= 0.111*s.
    # Man   LeftArm.x = 0.152*s, body ribcage = 0.130*s -> ease_x <= 0.009*s -> rx <= 0.139*s.
    is_outer = spec.is_blazer or spec.is_vest
    ease_x_base = (0.0065 if not is_male else 0.0080) * s if is_outer else (0.0050 if not is_male else 0.0065) * s
    if spec.is_trades:
        ease_x_base = (0.0065 if not is_male else 0.0085) * s
    ease_f_base = (0.0095 if is_outer else 0.0065) * s + (0.0020 * s if spec.is_trades else 0.0)
    ease_b_base = (0.0105 if is_outer else 0.0075) * s + (0.0020 * s if spec.is_trades else 0.0)
    waist_fill_base = 0.16 if (spec.is_blazer or spec.is_trades) else (0.10 if spec.is_vest else 0.04)

    if spec.is_blazer:
        z_hem = hips_z - 0.105 * s
    elif spec.is_trades:
        z_hem = hips_z - 0.072 * s
    elif spec.is_vest:
        z_hem = hips_z - 0.045 * s
    else:
        # Tucked shirt hem neatly seated inside trouser waistband
        z_hem = hips_z - 0.022 * s

    z_mid = 0.5 * (z_hem + sh_z - 0.088 * s)
    z_top_rim = neck_z - 0.002 * s

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    # 17 vertical torso rings: iv=10..14 (4 steps) x 8 cols -> exact 24-vert armhole perimeter!
    span_lo = (sh_z - 0.088 * s) - z_hem
    v_levels = [
        (0.000, z_hem + 0.003 * s,          -0.004 * s, waist_fill_base * 0.5),   # 0 tucked return
        (0.012, z_hem,                       0.003 * s, waist_fill_base * 0.6),   # 1 hem bottom
        (0.085, z_hem + span_lo * 0.12,      0.002 * s, waist_fill_base * 0.7),   # 2
        (0.165, z_hem + span_lo * 0.24,      0.001 * s, waist_fill_base * 0.8),   # 3
        (0.245, z_hem + span_lo * 0.36,      0.000 * s, waist_fill_base * 0.9),   # 4
        (0.325, z_hem + span_lo * 0.48,      0.000 * s, waist_fill_base),         # 5 waist S-curve
        (0.405, z_hem + span_lo * 0.60,      0.000 * s, waist_fill_base),         # 6
        (0.485, z_hem + span_lo * 0.72,      0.000 * s, waist_fill_base * 0.9),   # 7
        (0.560, z_hem + span_lo * 0.84,      0.000 * s, waist_fill_base * 0.8),   # 8
        (0.610, z_hem + span_lo * 0.92,      0.000 * s, waist_fill_base * 0.7),   # 9
        (0.660, sh_z - 0.088 * s,            0.000 * s, waist_fill_base * 0.6),   # 10 <- armhole bottom
        (0.745, sh_z - 0.044 * s,            0.000 * s, waist_fill_base * 0.5),   # 11
        (0.825, sh_z - 0.006 * s,            0.000 * s, waist_fill_base * 0.3),   # 12
        (0.895, sh_z + 0.016 * s,           -0.001 * s, waist_fill_base * 0.15),  # 13
        (0.950, sh_z + 0.032 * s,           -0.002 * s, 0.00),                    # 14 <- armhole top
        (0.985, z_top_rim,                  -0.002 * s, 0.00),                    # 15 collar neckline
        (1.000, z_top_rim - 0.005 * s,      -0.006 * s, 0.00),                    # 16 tucked inner collar edge
    ]

    n_u = 48
    max_rib_rx = (0.111 if not is_male else 0.139) * s
    torso_rings = []
    torso_vs = []
    for iv, (v_uv, z_ring, extra_pad, wfill) in enumerate(v_levels):
        yf, yb, rx = body.torso_draped(
            z_ring,
            ease_x=ease_x_base + extra_pad,
            ease_front=ease_f_base + extra_pad,
            ease_back=ease_b_base + extra_pad,
            waist_fill=wfill,
        )
        # Strictly protect arm-torso crease in ribcage band (iv in 5..10)
        if 5 <= iv <= 10:
            rx = min(rx, max_rib_rx)
        # Keep untucked Blazer / Trades / Vest hems cleanly +5 mm outside trousers over hips!
        if (spec.is_blazer or spec.is_trades or spec.is_vest) and 1 <= iv <= 4:
            hem_w = 1.0 - _sstep(0.012, 0.26, v_uv)
            rx = max(rx, x_outer_top_leg + (0.0055 * s if spec.is_blazer else 0.0040 * s) * hem_w)
            yf = min(yf, body.torso_bounds(z_ring)[0] - (0.013 * s if spec.is_blazer else 0.011 * s))
            yb = max(yb, body.torso_bounds(z_ring)[1] + (0.018 * s if spec.is_blazer else 0.016 * s))
        elif not is_outer and not spec.is_trades and iv == 0:
            # Tucked shirt bottom ring tucks neatly inside trouser waistband
            rx = min(rx, x_outer_top_leg - 0.006 * s)
            yf += 0.004 * s
            yb -= 0.004 * s

        # Narrow top neck opening cleanly to meet 3D Collar without overlapping shoulders
        if iv >= 15:
            nk_r = (0.036 if not is_male else 0.041) * s
            rx = min(rx, nk_r * (1.28 if iv == 15 else 1.05))
            yf = max(yf, -nk_r * (1.26 if iv == 15 else 1.02))
            yb = min(yb, nk_r * (1.20 if iv == 15 else 0.98))

        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            z_cur = z_ring
            if iv >= 14:
                # Subtle front throat scoop so Collar & Tie/Scarf seat cleanly
                front_scoop = max(0.0, math.cos(az)) ** 1.8
                z_cur -= 0.016 * s * front_scoop * _sstep(0.92, 1.00, v_uv)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Build 24-seg concentric sleeves (rolled short OR long cuffed!)
    sleeve_rings_by_side: dict[str, list[list[Vector]]] = {}
    sleeve_vs_by_side: dict[str, list[float]] = {}
    arm_axes: dict[str, tuple[Vector, Vector, Vector, Vector, float, Vector, float]] = {}
    z_sleeve_cuff_l = p_el_l.z

    for side in ("Left", "Right"):
        p_sh = bone_pos(arm, f"{side}Arm")
        p_el = bone_pos(arm, f"{side}Forearm")
        p_wr = bone_pos(arm, f"{side}Wrist")
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0

        arm_dir_u = p_el - p_sh
        arm_len_u = max(0.05, arm_dir_u.length)
        arm_dir_u_n = arm_dir_u / arm_len_u
        arm_dir_f = p_wr - p_el
        arm_len_f = max(0.05, arm_dir_f.length)
        arm_dir_f_n = arm_dir_f / arm_len_f
        arm_axes[side] = (p_sh, p_el, p_wr, arm_dir_u_n, arm_len_u, arm_dir_f_n, arm_len_f)

        k_m = (1.06 if is_male else 1.00) * (1.04 if (spec.is_blazer or spec.is_trades) else 0.98)

        if spec.has_rolled_sleeves:
            # Rolled short sleeve ending neatly just above elbow with crisp 3D upturned rolled cuff lip!
            p_cuff_end = p_sh.lerp(p_el, 0.86)
            if side == "Left":
                z_sleeve_cuff_l = p_cuff_end.z
            slv_profile = [
                (p_sh.lerp(p_el, 0.84), 0.030 * s * k_m, 0.000, None),  # tucked inner cuff return
                (p_sh.lerp(p_el, 0.86), 0.041 * s * k_m, 0.025, None),  # rolled lip outer edge
                (p_sh.lerp(p_el, 0.79), 0.043 * s * k_m, 0.100, None),  # rolled cuff bulk
                (p_sh.lerp(p_el, 0.74), 0.039 * s * k_m, 0.165, None),  # cuff crease
                (p_sh.lerp(p_el, 0.62), 0.040 * s * k_m, 0.340, None),
                (p_sh.lerp(p_el, 0.46), 0.042 * s * k_m, 0.560, None),
                # 3-ring rounded anime deltoid dome
                (p_sh.lerp(p_el, 0.28), 0.044 * s * k_m, 0.760, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
                (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.034 * s)), 0.046 * s * k_m, 0.865, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
                (p_sh + Vector((-sgn * 0.015 * s, 0.0, -0.022 * s)), 0.047 * s * k_m, 0.945, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
            ]
        else:
            # Tailored long cuffed sleeve (concentric, snug Forearm-anchored cuff ~0.028-0.032 m)
            if side == "Left":
                z_sleeve_cuff_l = p_wr.z
            slv_profile = [
                (p_el.lerp(p_wr, 0.995), 0.021 * s * k_m, 0.000, None),  # tucked inner cuff return
                (p_el.lerp(p_wr, 0.985), 0.028 * s * k_m, 0.015, None),  # snug wrist cuff rim
                (p_el.lerp(p_wr, 0.900), 0.030 * s * k_m, 0.090, None),
                (p_el.lerp(p_wr, 0.820), 0.032 * s * k_m, 0.160, None),  # top of cuff
                (p_el.lerp(p_wr, 0.740), 0.036 * s * k_m, 0.230, None),
                (p_el.lerp(p_wr, 0.560), 0.038 * s * k_m, 0.340, None),
                (p_el.lerp(p_wr, 0.320), 0.040 * s * k_m, 0.460, None),
                (p_el,                   0.041 * s * k_m, 0.570, None),
                (p_sh.lerp(p_el, 0.720), 0.042 * s * k_m, 0.665, None),
                (p_sh.lerp(p_el, 0.480), 0.043 * s * k_m, 0.745, None),
                # 3-ring rounded anime deltoid dome
                (p_sh.lerp(p_el, 0.280), 0.045 * s * k_m, 0.820, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
                (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.034 * s)), 0.046 * s * k_m, 0.885, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
                (p_sh + Vector((-sgn * 0.015 * s, 0.0, -0.022 * s)), 0.047 * s * k_m, 0.945, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
            ]

        slv_rings = []
        slv_vs = []
        n_su = 24
        pts_only = [item[0] for item in slv_profile]
        for i, (pt, rad, v_uv, custom_tang) in enumerate(slv_profile):
            if custom_tang is not None:
                tang = custom_tang
            else:
                tang = (pts_only[min(len(pts_only) - 1, i + 1)] - pts_only[max(0, i - 1)]).normalized()
            out_pref = Vector((sgn * 0.75, 0.0, 0.66)).normalized() if custom_tang is not None else Vector((sgn, 0.0, 0.18)).normalized()
            out_ax = out_pref - tang * out_pref.dot(tang)
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((sgn, 0.0, 0.0))
            out_ax.normalize()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax

            upper_inner_ease = _sstep(0.54, 0.68, v_uv) * (1.0 - _sstep(0.78, 0.88, v_uv))
            ring = []
            for iu in range(n_su):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_su)
                ca = math.cos(a)
                sa = math.sin(a)
                r_lat = rad * (1.0 - 0.16 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else rad
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * rad * 0.96))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side] = slv_rings
        sleeve_vs_by_side[side] = slv_vs

    def w_top_whole(co: Vector, region: str) -> dict[str, float]:
        if region == "Torso":
            return w_torso(co)
        if region.startswith("Seam_"):
            side_name = region.split("_", 1)[1]
            return {"Chest": 0.82, f"{side_name}Arm": 0.18}
        side_name = region
        psh, pel, _pwr, du, lu, df, lf = arm_axes[side_name]
        tu = (co - psh).dot(du) / lu
        tf = (co - pel).dot(df) / lf
        if tu < 0.34:
            sgn_s = 1.0 if side_name == "Left" else -1.0
            inward = _sstep(0.025 * s, -0.035 * s, (co.x - psh.x) * sgn_s)
            t_arm = _sstep(-0.08, 0.34, tu) * (1.0 - 0.28 * inward * (1.0 - _sstep(0.0, 0.34, tu)))
            return {"Chest": 1.0 - t_arm, f"{side_name}Arm": t_arm}
        if tf < -0.18:
            return {f"{side_name}Arm": 1.0}
        if tf < 0.18:
            t_el = _sstep(-0.18, 0.18, tf)
            return {f"{side_name}Arm": 1.0 - t_el, f"{side_name}Forearm": t_el}
        if tf < 0.86:
            return {f"{side_name}Forearm": 1.0}
        t_wr = 0.35 * _sstep(0.86, 1.00, tf)
        return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}

    top_obj = build_welded_top_with_sleeves(
        f"{stem}_TopWhole",
        torso_rings=torso_rings,
        torso_vs=torso_vs,
        torso_zone=ZONE_TORSO,
        sleeve_zone=ZONE_SLEEVE,
        armhole_iv_range=(10, 14),
        armhole_iu_half_span=4,
        sleeve_rings_by_side=sleeve_rings_by_side,
        sleeve_vs_by_side=sleeve_vs_by_side,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_top_whole,
        taper_val=0.0,
    )
    # Suppress outlines on tucked inner neck/hem returns
    uv0_tw = top_obj.data.uv_layers.get("UVMap")
    uv1_tw = top_obj.data.uv_layers.get("OutlineTaper")
    if uv0_tw is not None and uv1_tw is not None:
        (tu0, tu1), (tv0, tv1) = ZONE_TORSO
        u_t_min = 0.5 + 0.5 * tu0
        u_t_max = 0.5 + 0.5 * tu1
        v_top_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.975)
        for poly in top_obj.data.polygons:
            us_p = [uv0_tw.data[li].uv.x for li in poly.loop_indices]
            vs_p = [uv0_tw.data[li].uv.y for li in poly.loop_indices]
            if min(us_p) >= u_t_min - 1e-4 and max(us_p) <= u_t_max + 1e-4 and max(vs_p) >= v_top_cut:
                for li in poly.loop_indices:
                    uv1_tw.data[li].uv = (1.0, 0.0)

    return top_obj, z_hem, z_sleeve_cuff_l


# -----------------------------------------------------------------------------
# Layer 4: Collar, Blazer Lapels & Buttons, Ties/Scarves, Aprons, Epaulettes,
#          Harness, Armband, Lanyard, Insignia, DutyBelt+Radio+Pouches, 4 Hats
# -----------------------------------------------------------------------------

def build_staff_collar(
    body: AnimeBodyProfile,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    stem: str,
    is_male: bool,
) -> bpy.types.Object:
    """Compact double-walled uniform collar cleanly inboard of shoulders (zero arm-crease clip)."""
    s = body.s
    neck_z = body.neck_z
    nk_r = (0.036 if not is_male else 0.041) * s

    def w_collar(co: Vector) -> dict[str, float]:
        t_hd = 0.12 * _sstep(neck_z + 0.008 * s, neck_z + 0.045 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    # Closed double-walled turn-down shirt/jacket collar: outer fold (v=[0..0.78]) -> inner wall (v=[0.84..1.00], OutlineTaper=1.0)
    specs = [
        (0.00, neck_z - 0.020 * s, nk_r * 1.56, nk_r * 1.52, nk_r * 1.44, 0.022 * s),  # outer folded collar tip
        (0.28, neck_z - 0.004 * s, nk_r * 1.50, nk_r * 1.46, nk_r * 1.40, 0.015 * s),
        (0.62, neck_z + 0.014 * s, nk_r * 1.32, nk_r * 1.28, nk_r * 1.24, 0.008 * s),
        (0.80, neck_z + 0.020 * s, nk_r * 1.18, nk_r * 1.16, nk_r * 1.12, 0.005 * s),  # top collar fold crest
        (0.90, neck_z + 0.012 * s, nk_r * 1.08, nk_r * 1.06, nk_r * 1.04, 0.004 * s),  # inner wall
        (1.00, neck_z - 0.014 * s, nk_r * 1.04, nk_r * 1.02, nk_r * 1.00, 0.004 * s),  # inner base
    ]
    rings = []
    vs = []
    n_u = 32
    for v_uv, z_c, rx, ry_f, ry_b, dip in specs:
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            cf = math.cos(az)
            x_p, y_p = body.eval_torso_xy(az, -ry_f, ry_b, rx)
            # Crisp subtle front collar-point notch
            pt_dip = dip * (max(0.0, cf) ** 2.2)
            ring.append(Vector((x_p, y_p, z_c - pt_dip)))
        rings.append(ring)
        vs.append(v_uv)

    return build_loft_mesh(
        f"{stem}_Collar", rings, ZONE_COLLAR, outfit_col, mat,
        bone_names, w_collar, closed_u=True, taper_val=0.05, v_coords=vs,
        inner_v_taper_cut=0.82,
    )


def build_blazer_lapels_and_buttons(
    top_obj: bpy.types.Object,
    body: AnimeBodyProfile,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
    is_male: bool,
) -> list[bpy.types.Object]:
    """Build 3D notched blazer lapels & metallic uniform buttons surface-snapped to TopWhole."""
    s = body.s
    sh_z = body.sh_z
    neck_z = body.neck_z
    hips_z = body.hips_z
    objs: list[bpy.types.Object] = []

    def w_chest(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # 3D tailored notched lapels along V-opening for Blazer / DoubleBreasted
    if spec.is_blazer:
        z_bot = sh_z - 0.145 * s
        z_top = neck_z - 0.006 * s
        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            rings = []
            vs = []
            for iv in range(7):
                t = iv / 6.0
                z_l = z_bot + (z_top - z_bot) * t
                # Lapel inner edge follows the V-opening; outer edge flares smoothly at chest
                w_in = (0.012 + 0.044 * t) * s
                w_lapel = (0.016 + 0.024 * math.sin(t * math.pi)) * s
                if 0.60 < t < 0.76:
                    w_lapel *= 0.72  # crisp blazer lapel notch!
                yf, yb, rx = body.torso_draped(z_l, ease_x=0.010 * s, ease_front=0.013 * s, ease_back=0.010 * s, waist_fill=0.14)
                raw_pts = []
                for iu in range(5):
                    fu = iu / 4.0
                    x_c = sgn * (w_in + w_lapel * fu)
                    az = math.asin(_clamp01(abs(x_c) / max(0.05, rx))) * sgn
                    _, y_s = body.eval_torso_xy(az, yf, yb, rx)
                    raw_pts.append(Vector((x_c, y_s - 0.005 * s, z_l)))
                snapped = snap_points_to_mesh(top_obj, raw_pts, offset=0.0038 * s, prefer_front=True)
                rings.append(snapped)
                vs.append(t)
            lap = build_loft_mesh(
                f"{stem}_BlazerLapel_{tag}", rings, ZONE_COLLAR, outfit_col, mat,
                bone_names, w_chest, closed_u=False, taper_val=0.18, v_coords=vs,
            )
            transfer_weights_from_mesh(lap, top_obj, bone_names)
            objs.append(lap)

    # 3D metallic buttons (single row on Blazer/Vest, twin columns on DoubleBreasted)
    if spec.has_buttons:
        z_start = sh_z - 0.165 * s
        btn_zs = [z_start - i * 0.054 * s for i in range(3)]
        x_cols = [-0.036 * s, 0.036 * s] if spec.is_double_breasted else [0.0]
        btn_r = 0.0072 * s
        for r_idx, zb in enumerate(btn_zs):
            if zb < hips_z - 0.075 * s:
                continue
            for c_idx, xb in enumerate(x_cols):
                yf, yb, rx = body.torso_draped(zb, ease_x=0.009 * s, ease_front=0.012 * s, ease_back=0.010 * s, waist_fill=0.14)
                az = math.asin(_clamp01(abs(xb) / max(0.05, rx))) * (1.0 if xb >= 0 else -1.0)
                _, y_s = body.eval_torso_xy(az, yf, yb, rx)
                center = snap_points_to_mesh(top_obj, [Vector((xb, y_s - 0.005 * s, zb))], offset=0.0032 * s, prefer_front=True)[0]
                rings = []
                for layer_r, layer_y in ((btn_r, 0.0), (btn_r * 0.72, -0.0028 * s), (btn_r * 0.15, -0.0034 * s)):
                    rings.append([
                        Vector((center.x + math.cos(2.0 * math.pi * k / 10.0) * layer_r,
                                center.y + layer_y,
                                center.z + math.sin(2.0 * math.pi * k / 10.0) * layer_r))
                        for k in range(10)
                    ])
                btn = build_loft_mesh(
                    f"{stem}_Button_{r_idx}_{c_idx}", rings, SUBZONE_BUTTON, outfit_col, mat,
                    bone_names, w_chest, closed_u=True, taper_val=0.30,
                )
                transfer_weights_from_mesh(btn, top_obj, bone_names)
                objs.append(btn)
    return objs


def build_staff_neckwear(
    top_obj: bpy.types.Object,
    body: AnimeBodyProfile,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
    is_male: bool,
) -> list[bpy.types.Object]:
    """Build 3D silk Scarf (wrap + knot + 2 flowing tails) OR 3D Necktie / StripedTie."""
    if not spec.has_scarf and not spec.has_tie:
        return []

    s = body.s
    neck_z = body.neck_z
    sh_z = body.sh_z
    hips_z = body.hips_z
    nk_r = (0.036 if not is_male else 0.041) * s
    objs: list[bpy.types.Object] = []

    def w_chest(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    if spec.has_scarf:
        # 1. Closed double-walled silk scarf neck wrap (OutlineTaper=1.0 on inner wall)
        wrap_specs = [
            (0.00, neck_z - 0.018 * s, nk_r * 1.48, nk_r * 1.44, nk_r * 1.38),
            (0.40, neck_z + 0.000 * s, nk_r * 1.54, nk_r * 1.52, nk_r * 1.44),
            (0.76, neck_z + 0.016 * s, nk_r * 1.40, nk_r * 1.38, nk_r * 1.32),
            (0.88, neck_z + 0.014 * s, nk_r * 1.18, nk_r * 1.16, nk_r * 1.12),
            (1.00, neck_z - 0.012 * s, nk_r * 1.12, nk_r * 1.10, nk_r * 1.06),
        ]
        wrap_rings = []
        wrap_vs = []
        for v_uv, z_w, rx, ry_f, ry_b in wrap_specs:
            wrap_rings.append([
                Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / 28.0, -ry_f, ry_b, rx), z_w))
                for iu in range(28)
            ])
            wrap_vs.append(v_uv)
        objs.append(build_loft_mesh(
            f"{stem}_ScarfWrap", wrap_rings, ZONE_NECKWEAR, outfit_col, mat,
            bone_names, w_chest, closed_u=True, taper_val=0.08, v_coords=wrap_vs,
            inner_v_taper_cut=0.84,
        ))

        # 2. Sculpted silk knot on front-right throat
        knot_c = Vector((-0.022 * s, -nk_r * 1.54, neck_z - 0.012 * s))
        knot_spine = [
            knot_c + Vector((0.0, 0.003 * s, 0.016 * s)),
            knot_c + Vector((0.0, -0.005 * s, 0.000)),
            knot_c + Vector((0.0, 0.002 * s, -0.016 * s)),
        ]
        objs.append(build_tube_along_spine(
            f"{stem}_ScarfKnot", knot_spine, [0.011 * s, 0.016 * s, 0.010 * s],
            ZONE_NECKWEAR, outfit_col, mat, bone_names, w_chest, nu=10, flatten_y=0.72, taper_val=0.15,
        ))

        # 3. Two graceful tapered silk scarf tails draped cleanly proud (+5.5 mm) of chest!
        for idx, (dir_x, tail_len) in enumerate(((1.0, 0.115 * s), (-0.7, 0.145 * s))):
            rings = []
            vs = []
            for iv in range(8):
                t = iv / 7.0
                z_t = (neck_z - 0.018 * s) - tail_len * t
                x_mid = -0.020 * s + dir_x * (0.044 * s * (t ** 0.85))
                hw = (0.013 + 0.014 * t) * s
                yf, yb, rx = body.torso_draped(z_t, ease_x=0.010 * s, ease_front=0.014 * s, ease_back=0.010 * s, waist_fill=0.12)
                raw = []
                for iu in range(6):
                    fu = iu / 5.0
                    x_p = x_mid + (fu - 0.5) * 2.0 * hw
                    az = math.asin(_clamp01(abs(x_p) / max(0.05, rx))) * (1.0 if x_p >= 0 else -1.0)
                    _, y_s = body.eval_torso_xy(az, yf, yb, rx)
                    arch = -0.0035 * s * math.sin(fu * math.pi)
                    raw.append(Vector((x_p, y_s - 0.006 * s + arch, z_t)))
                snapped = snap_points_to_mesh(top_obj, raw, offset=0.0065 * s + (0.002 * s if idx == 0 else 0.0), prefer_front=True)
                rings.append(snapped)
                vs.append(1.0 - t)  # v=0 at tip so scarf hem stripe sits at the bottom tip!
            tail = build_loft_mesh(
                f"{stem}_ScarfTail_{idx}", rings, ZONE_NECKWEAR, outfit_col, mat,
                bone_names, w_chest, closed_u=False, taper_val=0.12, v_coords=vs,
            )
            transfer_weights_from_mesh(tail, top_obj, bone_names)
            objs.append(tail)
    else:
        # 1. Crisp 3D Tie Knot tucked inside front collar V
        knot_c = Vector((0.0, -nk_r * 1.38, neck_z - 0.018 * s))
        knot_spine = [
            knot_c + Vector((0.0, 0.002 * s, 0.014 * s)),
            knot_c + Vector((0.0, -0.005 * s, 0.002 * s)),
            knot_c + Vector((0.0, 0.000 * s, -0.012 * s)),
        ]
        objs.append(build_tube_along_spine(
            f"{stem}_TieKnot", knot_spine, [0.012 * s, 0.0135 * s, 0.009 * s],
            ZONE_NECKWEAR, outfit_col, mat, bone_names, w_chest, nu=10, flatten_y=0.65, taper_val=0.15,
        ))

        # 2. Tapered 3D Tie Blade (+4.8 mm proud of shirt/blouse; stops cleanly inside Blazer/Vest V-opening!)
        z_tie_top = neck_z - 0.024 * s
        z_tie_bot = (sh_z - 0.150 * s) if (spec.is_blazer or spec.is_vest) else (hips_z + 0.032 * s)
        rings = []
        vs = []
        n_v = 11
        for iv in range(n_v):
            t = iv / float(n_v - 1)  # 0 at bottom point -> 1 at knot
            z_cur = z_tie_bot + (z_tie_top - z_tie_bot) * t
            if t < 0.08:
                hw = 0.002 * s + 0.021 * s * (t / 0.08)
            else:
                hw = (0.023 - 0.013 * ((t - 0.08) / 0.92)) * s
            yf, yb, rx = body.torso_draped(z_cur, ease_x=0.008 * s, ease_front=0.010 * s, ease_back=0.008 * s, waist_fill=0.08)
            raw = []
            for iu in range(6):
                fu = iu / 5.0
                x_p = (fu - 0.5) * 2.0 * hw
                az = math.asin(_clamp01(abs(x_p) / max(0.05, rx))) * (1.0 if x_p >= 0 else -1.0)
                _, y_s = body.eval_torso_xy(az, yf, yb, rx)
                bevel = -0.0025 * s * math.sin(fu * math.pi)
                raw.append(Vector((x_p, y_s - 0.006 * s + bevel, z_cur)))
            snapped = snap_points_to_mesh(top_obj, raw, offset=0.0048 * s, prefer_front=True)
            rings.append(snapped)
            vs.append(t)
        tie_obj = build_loft_mesh(
            f"{stem}_TieBlade", rings, ZONE_NECKWEAR, outfit_col, mat,
            bone_names, w_chest, closed_u=False, taper_val=0.14, v_coords=vs,
        )
        transfer_weights_from_mesh(tie_obj, top_obj, bone_names)
        objs.append(tie_obj)

    return objs


def build_staff_apron(
    arm: bpy.types.Object,
    top_obj: bpy.types.Object,
    bottoms_obj: bpy.types.Object,
    body: AnimeBodyProfile,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
    is_male: bool,
) -> list[bpy.types.Object]:
    """Build 3D Store Clerk Apron: surface-snapped bib + straps + waistband + contact-physics ApronSkirt!

    CRITERION 5: `ApronSkirt` is weighted strictly with `skirt_contact_weights(z_waist_anchor=hips_z)`
    and generous A-line clearance over trousers so Walk/WalkFast has ZERO premature kickout and
    ZERO thigh/trouser poke-through!
    """
    if not spec.is_apron:
        return []

    s = body.s
    hips_z = body.hips_z
    sh_z = body.sh_z
    p_th_l = bone_pos(arm, "LeftThigh")
    p_kn_l = bone_pos(arm, "LeftLeg")
    objs: list[bpy.types.Object] = []

    def w_hips(_co: Vector) -> dict[str, float]:
        return {"Hips": 1.0}

    def w_chest(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # 1. Bib Straps looping from bib upper corners over shoulders (snapped to TopWhole!)
    z_bib_top = sh_z - 0.068 * s
    z_bib_bot = hips_z + 0.008 * s
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        strap_rings = []
        vs = []
        n_sv = 9
        for iv in range(n_sv):
            t = iv / float(n_sv - 1)
            z_p = z_bib_top + (sh_z + 0.036 * s - z_bib_top) * math.sin(t * math.pi * 0.5)
            yf, yb, rx = body.torso_draped(min(z_p, sh_z + 0.02 * s), ease_x=0.008 * s, ease_front=0.010 * s, ease_back=0.010 * s, waist_fill=0.06)
            az_mid = sgn * math.radians(30.0 + 18.0 * t)
            if t > 0.72:
                # Curve gently over the top of the trapezius toward the back collar
                az_mid = sgn * math.radians(48.0 + 72.0 * ((t - 0.72) / 0.28))
                z_p = sh_z + 0.032 * s - 0.018 * s * ((t - 0.72) / 0.28)
            hw_rad = math.radians(6.5)
            raw = []
            for iu in range(4):
                fu = iu / 3.0
                az = az_mid + (fu - 0.5) * 2.0 * hw_rad
                x_p, y_p = body.eval_torso_xy(az, yf - 0.003 * s, yb + 0.003 * s, rx + 0.003 * s)
                raw.append(Vector((x_p, y_p, z_p)))
            snapped = snap_points_to_mesh(top_obj, raw, offset=0.0042 * s, prefer_front=(t < 0.72))
            strap_rings.append(snapped)
            vs.append(t)
        st_obj = build_loft_mesh(
            f"{stem}_ApronStrap_{tag}", strap_rings, ZONE_APRON_BIB, outfit_col, mat,
            bone_names, w_chest, closed_u=False, taper_val=0.14, v_coords=vs,
        )
        transfer_weights_from_mesh(st_obj, top_obj, bone_names)
        objs.append(st_obj)

    # 2. Sculpted Front Apron Bib (snapped cleanly +5 mm proud of shirt torso!)
    bib_rings = []
    bib_vs = []
    for iv in range(8):
        t = iv / 7.0
        z_p = z_bib_bot + (z_bib_top - z_bib_bot) * t
        az_half = math.radians(46.0 - 15.0 * (t ** 0.9))
        yf, yb, rx = body.torso_draped(z_p, ease_x=0.009 * s, ease_front=0.011 * s, ease_back=0.009 * s, waist_fill=0.06)
        raw = []
        for iu in range(14):
            fu = iu / 13.0
            az = -az_half + 2.0 * az_half * fu
            x_p, y_p = body.eval_torso_xy(az, yf - 0.004 * s, yb, rx + 0.004 * s)
            raw.append(Vector((x_p, y_p, z_p)))
        snapped = snap_points_to_mesh(top_obj, raw, offset=0.0052 * s, prefer_front=True)
        bib_rings.append(snapped)
        bib_vs.append(t)
    bib_obj = build_loft_mesh(
        f"{stem}_ApronBib", bib_rings, ZONE_APRON_BIB, outfit_col, mat,
        bone_names, w_chest, closed_u=False, taper_val=0.10, v_coords=bib_vs,
    )
    transfer_weights_from_mesh(bib_obj, top_obj, bone_names)
    objs.append(bib_obj)

    # 3. Wrap-around Waist Tie Band (+6 mm proud around waist)
    wb_rings = []
    for iv, dz in enumerate((-0.016 * s, 0.0, 0.016 * s)):
        z_w = hips_z + dz
        yf, yb, rx = body.torso_draped(z_w, ease_x=0.014 * s, ease_front=0.015 * s, ease_back=0.016 * s, waist_fill=0.05)
        raw = [
            Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / 32.0, yf, yb, rx), z_w))
            for iu in range(32)
        ]
        wb_rings.append(snap_points_to_mesh(top_obj, raw, offset=0.0058 * s))
    wb_obj = build_loft_mesh(
        f"{stem}_ApronWaistBand", wb_rings, ZONE_APRON_BIB, outfit_col, mat,
        bone_names, w_hips, closed_u=True, taper_val=0.10,
    )
    objs.append(wb_obj)

    # 4. Lower Front Apron Skirt Panel — Contact-Physics Driven (`skirt_contact_weights` anchored at `hips_z`!)
    # Hangs cleanly from hips_z down to mid-thigh/above-knee with generous A-line front/lateral flare
    # (`+17 mm` at waist -> `+28 mm` at hem outside trousers!) so Walk/WalkFast has zero poke-through!
    z_apron_hem = p_th_l.lerp(p_kn_l, 0.72).z
    z_apron_top = hips_z + 0.004 * s
    apron_levels = 11
    n_au = 24
    az_span = math.radians(78.0)

    def w_apron_skirt(co: Vector) -> dict[str, float]:
        return skirt_contact_weights(
            co,
            hips_z=hips_z,
            z_hem=z_apron_hem,
            s=s,
            z_waist_anchor=hips_z,
            max_drop=0.95,
            fb_half_span=0.048,
            ramp_len=0.13,
        )

    skirt_outer_rings = []
    skirt_vs = []
    for iv in range(apron_levels):
        t = iv / float(apron_levels - 1)  # 0 at hem -> 1 at waist
        z_cur = z_apron_hem + (z_apron_top - z_apron_hem) * t
        drop_f = 1.0 - t
        # Measure leg/hip envelope at z_cur so ApronSkirt clears BOTH trousers and advancing quads cleanly!
        yf_t, yb_t, rx_t = body.torso_draped(max(z_cur, body.z_pelv_bot), ease_x=0.012 * s, ease_front=0.012 * s, ease_back=0.012 * s, waist_fill=0.04)
        bc_x = abs(p_kn_l.lerp(p_th_l, _clamp01((z_cur - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))).x)
        yf_l, _, rx_l = body.leg_bounds(z_cur)
        rx_env = max(rx_t, bc_x + rx_l + 0.014 * s) + (0.018 + 0.022 * drop_f) * s
        yf_env = min(yf_t, yf_l - 0.014 * s) - (0.016 + 0.020 * drop_f) * s

        ring = []
        for iu in range(n_au):
            fu = iu / float(n_au - 1)
            az = -az_span + 2.0 * az_span * fu
            # Subtle organic soft canvas drape wave near hem
            wave = 0.0022 * s * drop_f * math.cos(5.0 * az)
            x_p = math.sin(az) * (rx_env + wave)
            y_p = math.cos(az) * (yf_env - wave)
            ring.append(Vector((x_p, y_p, z_cur)))
        skirt_outer_rings.append(ring)
        skirt_vs.append(t)

    # Outer front face (bold anime outline) + thin tucked inner backing face (OutlineTaper = 1.0)
    objs.append(build_loft_mesh(
        f"{stem}_ApronSkirt", skirt_outer_rings, ZONE_APRON_SKIRT, outfit_col, mat,
        bone_names, w_apron_skirt, closed_u=False, taper_val=0.0, v_coords=skirt_vs,
    ))
    skirt_inner_rings = [
        [Vector((p.x * 0.985, p.y + 0.0025 * s, p.z)) for p in reversed(ring)]
        for ring in skirt_outer_rings
    ]
    objs.append(build_loft_mesh(
        f"{stem}_ApronSkirtInner", skirt_inner_rings, ZONE_APRON_BIB, outfit_col, mat,
        bone_names, w_apron_skirt, closed_u=False, taper_val=1.0, v_coords=skirt_vs,
    ))

    return objs


def build_staff_epaulettes(
    arm: bpy.types.Object,
    top_obj: bpy.types.Object,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
    is_male: bool,
) -> list[bpy.types.Object]:
    """Build 3D shoulder epaulette boards surface-snapped & weight-transferred from TopWhole."""
    if not spec.has_epaulettes:
        return []

    s = (bone_pos(arm, "Head").z) / 1.3723
    p_sh_l = bone_pos(arm, "LeftArm")
    sh_z = p_sh_l.z
    objs: list[bpy.types.Object] = []

    def w_chest(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    for side, sgn in (("Left", 1.0), ("Right", -1.0)):
        p_sh = bone_pos(arm, f"{side}Arm")
        x_in = sgn * (0.056 if not is_male else 0.066) * s
        x_out = p_sh.x + sgn * 0.012 * s
        rings = []
        vs = []
        # u runs from collar (0) -> outer shoulder edge (1); v runs front -> back across strap width
        for iv in range(5):
            fv = iv / 4.0
            y_off = (-0.018 + 0.036 * fv) * s
            raw = []
            for iu in range(7):
                fu = iu / 6.0
                x_c = x_in + (x_out - x_in) * fu
                z_probe = sh_z + (0.056 - 0.022 * fu) * s
                raw.append(Vector((x_c, y_off, z_probe)))
            snapped = snap_points_to_mesh(top_obj, raw, offset=0.0038 * s, default_normal=Vector((0.0, 0.0, 1.0)))
            rings.append(snapped)
            vs.append(fv)
        ep = build_loft_mesh(
            f"{stem}_Epaulette_{side}", rings, SUBZONE_EPAULETTE, outfit_col, mat,
            bone_names, w_chest, closed_u=False, taper_val=0.14, v_coords=vs,
        )
        transfer_weights_from_mesh(ep, top_obj, bone_names)
        objs.append(ep)
    return objs


def build_staff_harness(
    top_obj: bpy.types.Object,
    body: AnimeBodyProfile,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
) -> list[bpy.types.Object]:
    """Build 3D reflective safety harness (twin shoulder-to-waist straps + waist strap)."""
    if not spec.has_harness:
        return []

    s = body.s
    sh_z = body.sh_z
    hips_z = body.hips_z
    objs: list[bpy.types.Object] = []

    def w_chest(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        # Front strap + back strap connected cleanly over shoulder
        for is_front, ftag in ((True, "Front"), (False, "Back")):
            rings = []
            vs = []
            for iv in range(10):
                t = iv / 9.0
                z_p = (hips_z + 0.010 * s) + (sh_z + 0.030 * s - (hips_z + 0.010 * s)) * t
                yf, yb, rx = body.torso_draped(z_p, ease_x=0.010 * s, ease_front=0.012 * s, ease_back=0.012 * s, waist_fill=0.12)
                az_base = sgn * math.radians(24.0 + 18.0 * t)
                az_mid = az_base if is_front else (sgn * math.pi - az_base)
                hw_rad = math.radians(8.0)
                raw = []
                for iu in range(4):
                    fu = iu / 3.0
                    az = az_mid + (fu - 0.5) * 2.0 * hw_rad
                    x_p, y_p = body.eval_torso_xy(az, yf - 0.004 * s, yb + 0.004 * s, rx + 0.004 * s)
                    raw.append(Vector((x_p, y_p, z_p)))
                snapped = snap_points_to_mesh(top_obj, raw, offset=0.0045 * s, prefer_front=is_front)
                rings.append(snapped)
                vs.append(t)
            st = build_loft_mesh(
                f"{stem}_Harness_{tag}_{ftag}", rings, SUBZONE_HARNESS, outfit_col, mat,
                bone_names, w_chest, closed_u=False, taper_val=0.14, v_coords=vs,
            )
            transfer_weights_from_mesh(st, top_obj, bone_names)
            objs.append(st)
    return objs


def build_staff_armband_and_sleeve_badge(
    arm: bpy.types.Object,
    top_obj: bpy.types.Object,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
    is_male: bool,
) -> list[bpy.types.Object]:
    """Build crisp 3D Left-arm Armband and/or Left-sleeve Patch Badge weighted cleanly to LeftArm."""
    if not spec.has_mark("Armband") and not spec.has_sleeve_badge:
        return []

    s = bone_pos(arm, "Head").z / 1.3723
    p_sh = bone_pos(arm, "LeftArm")
    p_el = bone_pos(arm, "LeftForearm")
    tang = (p_el - p_sh).normalized()
    out_ax = (Vector((1.0, 0.0, 0.0)) - tang * tang.x).normalized()
    fwd_ax = tang.cross(out_ax).normalized()
    if fwd_ax.y > 0.0:
        fwd_ax = -fwd_ax

    objs: list[bpy.types.Object] = []
    w_larm = lambda _co: {"LeftArm": 1.0}
    k_m = (1.06 if is_male else 1.00) * (1.04 if (spec.is_blazer or spec.is_trades) else 0.98)

    if spec.has_mark("Armband"):
        rad = 0.045 * s * k_m
        ab_rings = []
        for iv, frac in enumerate((0.40, 0.48, 0.56)):
            pt = p_sh.lerp(p_el, frac)
            raw = [
                pt + out_ax * (math.cos(2.0 * math.pi * iu / 20.0) * rad)
                + fwd_ax * (math.sin(2.0 * math.pi * iu / 20.0) * rad * 0.96)
                for iu in range(20)
            ]
            ab_rings.append(snap_points_to_mesh(top_obj, raw, offset=0.0032 * s))
        ab = build_loft_mesh(
            f"{stem}_Armband_L", ab_rings, SUBZONE_ARMBAND, outfit_col, mat,
            bone_names, w_larm, closed_u=True, taper_val=0.14,
        )
        transfer_weights_from_mesh(ab, top_obj, bone_names)
        objs.append(ab)

    if spec.has_sleeve_badge:
        rad = 0.046 * s * k_m
        sb_rings = []
        for iv, frac in enumerate((0.24, 0.30, 0.36)):
            pt = p_sh.lerp(p_el, frac)
            raw = []
            for iu in range(6):
                a = math.radians(-28.0 + 56.0 * (iu / 5.0))
                raw.append(pt + out_ax * (math.cos(a) * rad) + fwd_ax * (math.sin(a) * rad))
            sb_rings.append(snap_points_to_mesh(top_obj, raw, offset=0.0030 * s))
        sb = build_loft_mesh(
            f"{stem}_SleeveBadge_L", sb_rings, SUBZONE_BADGE_SHIELD, outfit_col, mat,
            bone_names, w_larm, closed_u=False, taper_val=0.22,
        )
        transfer_weights_from_mesh(sb, top_obj, bone_names)
        objs.append(sb)

    return objs


def build_staff_lanyard(
    top_obj: bpy.types.Object,
    body: AnimeBodyProfile,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
    is_male: bool,
) -> list[bpy.types.Object]:
    """Build 3D Lanyard strap + framed vertical ID card cleanly proud (+7.5 mm) of Ties/Scarves/Blazers!"""
    if not spec.has_lanyard:
        return []

    s = body.s
    neck_z = body.neck_z
    sh_z = body.sh_z
    chest_z = body.chest_z
    objs: list[bpy.types.Object] = []

    def w_chest(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    z_top = neck_z - 0.004 * s
    z_clip = chest_z + 0.036 * s
    # Extra lift when wearing tie or scarf so lanyard sits cleanly in Layer 4 above neckwear!
    proud = 0.0085 * s if (spec.has_tie or spec.has_scarf) else 0.0062 * s

    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        spine = []
        rads = []
        for k in range(8):
            t = k / 7.0
            z_p = z_top + (z_clip - z_top) * t
            x_p = sgn * ((0.062 if not is_male else 0.070) * s * (1.0 - t) + 0.004 * s * t)
            yf, yb, rx = body.torso_draped(z_p, ease_x=0.011 * s, ease_front=0.014 * s, ease_back=0.010 * s, waist_fill=0.14)
            az = math.asin(_clamp01(abs(x_p) / max(0.05, rx))) * sgn
            _, y_s = body.eval_torso_xy(az, yf, yb, rx)
            spine.append(Vector((x_p, y_s - 0.006 * s, z_p)))
            rads.append(0.0042 * s)
        snapped_spine = snap_points_to_mesh(top_obj, spine, offset=proud, prefer_front=True)
        strap = build_tube_along_spine(
            f"{stem}_LanyardStrap_{tag}", snapped_spine, rads, SUBZONE_LANYARD_STRAP,
            outfit_col, mat, bone_names, w_chest, nu=8, flatten_y=0.45, taper_val=0.22,
        )
        transfer_weights_from_mesh(strap, top_obj, bone_names)
        objs.append(strap)

    # Framed rectangular vertical ID card hanging below clip
    card_w = 0.028 * s
    card_h = 0.044 * s
    card_t = 0.0030 * s
    z_card_mid = z_clip - card_h * 0.5 - 0.006 * s
    yf_c, _, _ = body.torso_draped(z_card_mid, ease_x=0.011 * s, ease_front=0.014 * s, ease_back=0.010 * s, waist_fill=0.14)
    c_anchor = snap_points_to_mesh(
        top_obj, [Vector((0.0, yf_c - 0.008 * s, z_card_mid))], offset=proud + 0.003 * s, prefer_front=True
    )[0]

    # Build slim closed rectangular prism card (front face shows ID badge cleanly!)
    card_rings = []
    card_vs = [0.0, 0.5, 1.0]
    for z_v in (c_anchor.z - card_h * 0.5, c_anchor.z, c_anchor.z + card_h * 0.5):
        card_rings.append([
            Vector((c_anchor.x - card_w * 0.5, c_anchor.y - card_t, z_v)),
            Vector((c_anchor.x + card_w * 0.5, c_anchor.y - card_t, z_v)),
            Vector((c_anchor.x + card_w * 0.5, c_anchor.y + card_t, z_v)),
            Vector((c_anchor.x - card_w * 0.5, c_anchor.y + card_t, z_v)),
        ])
    # Front face clean UV mapping (use non-closed front quad for razor-sharp card art + thin back slab)
    front_rings = [
        [
            Vector((c_anchor.x - card_w * 0.5, c_anchor.y - card_t, c_anchor.z - card_h * 0.5)),
            Vector((c_anchor.x + card_w * 0.5, c_anchor.y - card_t, c_anchor.z - card_h * 0.5)),
        ],
        [
            Vector((c_anchor.x - card_w * 0.5, c_anchor.y - card_t, c_anchor.z + card_h * 0.5)),
            Vector((c_anchor.x + card_w * 0.5, c_anchor.y - card_t, c_anchor.z + card_h * 0.5)),
        ],
    ]
    card_front = build_loft_mesh(
        f"{stem}_LanyardCard", front_rings, SUBZONE_LANYARD_CARD, outfit_col, mat,
        bone_names, w_chest, closed_u=False, taper_val=0.18, v_coords=[0.0, 1.0],
    )
    transfer_weights_from_mesh(card_front, top_obj, bone_names)
    objs.append(card_front)
    return objs


def build_staff_badge(
    top_obj: bpy.types.Object,
    body: AnimeBodyProfile,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
) -> bpy.types.Object | None:
    """Build 3D chest shield emblem (Security) or staff nameplate bar surface-snapped to chest."""
    if not spec.has_insignia:
        return None

    s = body.s
    sh_z = body.sh_z
    is_shield = spec.role == "security"
    # Place on opposite chest side when wearing right-knotted scarf
    sgn = -1.0 if (spec.has_scarf or spec.role == "ticketing") else 1.0
    z_mid = sh_z - 0.095 * s
    bw = (0.022 if is_shield else 0.030) * s
    bh = (0.026 if is_shield else 0.013) * s
    x_c = sgn * 0.068 * s

    yf, yb, rx = body.torso_draped(z_mid, ease_x=0.010 * s, ease_front=0.013 * s, ease_back=0.010 * s, waist_fill=0.10)
    rings = []
    vs = []
    for iv in range(4):
        fv = iv / 3.0
        z_p = z_mid - bh * 0.5 + bh * fv
        w_scale = (0.55 + 0.45 * math.sin(fv * math.pi * 0.7 + 0.3)) if (is_shield and fv < 0.45) else 1.0
        raw = []
        for iu in range(4):
            fu = iu / 3.0
            xp = x_c + (fu - 0.5) * bw * w_scale
            az = math.asin(_clamp01(abs(xp) / max(0.05, rx))) * (1.0 if xp >= 0 else -1.0)
            _, y_s = body.eval_torso_xy(az, yf, yb, rx)
            raw.append(Vector((xp, y_s - 0.005 * s, z_p)))
        rings.append(snap_points_to_mesh(top_obj, raw, offset=0.0040 * s, prefer_front=True))
        vs.append(fv)

    badge = build_loft_mesh(
        f"{stem}_ChestBadge", rings, SUBZONE_BADGE_SHIELD if is_shield else SUBZONE_BADGE_BAR,
        outfit_col, mat, bone_names, lambda _co: {"Chest": 1.0},
        closed_u=False, taper_val=0.22, v_coords=vs,
    )
    transfer_weights_from_mesh(badge, top_obj, bone_names)
    return badge


def build_staff_duty_belt(
    bottoms_obj: bpy.types.Object,
    top_obj: bpy.types.Object,
    body: AnimeBodyProfile,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
) -> list[bpy.types.Object]:
    """Build 3D Duty Belt + Security Radio/Antenna + Utility Pouches surface-snapped to waist/hips."""
    if not spec.has_duty_belt:
        return []

    s = body.s
    hips_z = body.hips_z
    objs: list[bpy.types.Object] = []
    w_hips = lambda _co: {"Hips": 1.0}

    # Snap belt to outer surface of TopWhole whenever TopWhole is untucked (Trades/Blazer/Vest/HighVis)
    anchor_mesh = top_obj if (spec.is_trades or spec.is_blazer or spec.is_vest) else bottoms_obj
    z_belt = hips_z + 0.006 * s
    bh = 0.032 * s
    belt_rings = []
    for iv, dz in enumerate((-bh * 0.5, 0.0, bh * 0.5)):
        z_p = z_belt + dz
        yf, yb, rx = body.torso_draped(z_p, ease_x=0.012 * s, ease_front=0.012 * s, ease_back=0.014 * s, waist_fill=0.06)
        raw = [
            Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / 36.0, yf, yb, rx), z_p))
            for iu in range(36)
        ]
        belt_rings.append(snap_points_to_mesh(anchor_mesh, raw, offset=0.0042 * s))
    belt_obj = build_loft_mesh(
        f"{stem}_DutyBelt", belt_rings, SUBZONE_BELT_STRAP, outfit_col, mat,
        bone_names, w_hips, closed_u=True, taper_val=0.14,
    )
    objs.append(belt_obj)

    if not spec.is_utility:
        return objs

    # Utility hip gear: Security (Left radio+antenna, Right pouch), Mechanic (twin tool pouches), Cleaner (Right pouch)
    for side_sgn, side_tag in ((1.0, "L"), (-1.0, "R")):
        if spec.role == "cleaner" and side_sgn > 0:
            continue
        is_radio = (spec.role == "security" and side_sgn > 0)
        az_c = side_sgn * math.radians(66.0)
        pw = (0.036 if is_radio else 0.056) * s
        ph = (0.072 if is_radio else 0.058) * s
        pd = (0.022 if is_radio else 0.024) * s
        z_mid = z_belt + (0.010 * s if is_radio else -0.014 * s)

        yf, yb, rx = body.torso_draped(z_mid, ease_x=0.012 * s, ease_front=0.012 * s, ease_back=0.014 * s, waist_fill=0.06)
        px, py = body.eval_torso_xy(az_c, yf, yb, rx)
        anchor = snap_points_to_mesh(anchor_mesh, [Vector((px, py, z_mid))], offset=0.003 * s)[0]
        # Outward radial direction at hip
        out_dir = Vector((math.sin(az_c), -math.cos(az_c), 0.0)).normalized()
        tan_dir = Vector((math.cos(az_c), math.sin(az_c), 0.0)).normalized()

        # Closed beveled box loft for Radio or Utility Pouch
        p_rings = []
        p_vs = [0.0, 0.12, 0.88, 1.0]
        for z_f, sc in ((-0.5, 0.86), (-0.42, 1.0), (0.42, 1.0), (0.5, 0.86)):
            zc = anchor.z + z_f * ph
            p_rings.append([
                anchor + Vector((0, 0, zc - anchor.z)) - tan_dir * (pw * 0.5 * sc) + out_dir * (0.001 * s),
                anchor + Vector((0, 0, zc - anchor.z)) + tan_dir * (pw * 0.5 * sc) + out_dir * (0.001 * s),
                anchor + Vector((0, 0, zc - anchor.z)) + tan_dir * (pw * 0.46 * sc) + out_dir * (pd * sc),
                anchor + Vector((0, 0, zc - anchor.z)) - tan_dir * (pw * 0.46 * sc) + out_dir * (pd * sc),
            ])
        p_obj = build_loft_mesh(
            f"{stem}_{'Radio' if is_radio else 'BeltPouch'}_{side_tag}",
            p_rings, SUBZONE_BELT_RADIO if is_radio else SUBZONE_BELT_POUCH,
            outfit_col, mat, bone_names, w_hips, closed_u=True, taper_val=0.14,
            v_coords=p_vs, cap_bottom=True, cap_top=True,
        )
        objs.append(p_obj)

        if is_radio:
            ant_base = anchor + out_dir * (pd * 0.55) + tan_dir * (pw * 0.22) + Vector((0.0, 0.0, ph * 0.48))
            ant_spine = [
                ant_base,
                ant_base + Vector((0.0, 0.0, 0.040 * s)),
                ant_base + Vector((0.0, 0.0, 0.082 * s)),
            ]
            objs.append(build_tube_along_spine(
                f"{stem}_RadioAntenna", ant_spine, [0.0036 * s, 0.0028 * s, 0.0018 * s],
                SUBZONE_BELT_RADIO, outfit_col, mat, bone_names, w_hips, nu=8, taper_val=0.25,
            ))

    return objs


def build_staff_hat(
    body_key: str,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
) -> list[bpy.types.Object]:
    """Build 100% Head-weighted 3D staff hats (Peaked, Cap, HardHat, Visor) flush over -hat hair."""
    if not spec.has_hat:
        return []

    lm = BODY_LANDMARKS[body_key]
    crown_z = lm["crown"]
    hb = lm["head_breadth"]
    w_head = lambda _co: {"Head": 1.0}
    objs: list[bpy.types.Object] = []

    # Calibrated to exact anime_face.py cranium + -hat compressed hair clearance (~+10 mm outside skull)
    rx0 = 0.114 * hb
    ry0 = 0.120 * hb
    y_shift = 0.004 * hb  # slightly back-centered so front rim clears bangs cleanly
    n_u = 36

    if spec.hat == "Peaked":
        # Structured metro officer peaked cap: crisp dark band -> flared flat-topped octagonal crown -> dark inner shell
        z_rim = crown_z - 0.072 * hb
        crown_specs = [
            (0.00, z_rim,                 rx0 * 1.00, ry0 * 1.00, y_shift),
            (0.28, z_rim + 0.032 * hb,    rx0 * 1.02, ry0 * 1.02, y_shift),
            (0.56, z_rim + 0.076 * hb,    rx0 * 1.15, ry0 * 1.17, y_shift - 0.008 * hb),
            (0.72, z_rim + 0.098 * hb,    rx0 * 1.16, ry0 * 1.18, y_shift - 0.010 * hb),
            (0.80, z_rim + 0.104 * hb,    rx0 * 0.72, ry0 * 0.74, y_shift - 0.006 * hb),
            (0.82, z_rim + 0.105 * hb,    rx0 * 0.05, ry0 * 0.05, y_shift),
        ]
        rings = []
        vs = []
        for v_uv, z_h, rx, ry, ys in crown_specs:
            ring = []
            for iu in range(n_u):
                az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
                # Slight forward peak lift at front center
                front_lift = 0.014 * hb * max(0.0, math.cos(az)) ** 1.5 * _sstep(0.30, 0.76, v_uv)
                ring.append(Vector((math.sin(az) * rx, -math.cos(az) * ry + ys, z_h + front_lift)))
            rings.append(ring)
            vs.append(v_uv)
        objs.append(build_loft_mesh(
            f"{stem}_HatCrown", rings, ZONE_HAT_CROWN, outfit_col, mat,
            bone_names, w_head, closed_u=True, taper_val=0.0, v_coords=vs, cap_top=True,
        ))
        # Dark single-color inner shell (OutlineTaper = 1.0)
        in_rings = [
            [Vector((math.sin(-math.pi + 2.0 * math.pi * iu / n_u) * rx0 * 0.96,
                     -math.cos(-math.pi + 2.0 * math.pi * iu / n_u) * ry0 * 0.96 + y_shift,
                     z_rim + dz))
             for iu in range(n_u)]
            for dz in (0.002 * hb, 0.036 * hb)
        ]
        objs.append(build_loft_mesh(
            f"{stem}_HatInner", [list(reversed(r)) for r in in_rings], ZONE_HAT_CROWN, outfit_col, mat,
            bone_names, w_head, closed_u=True, taper_val=1.0, v_coords=[0.88, 0.96],
        ))
        # Glossy angled Peaked visor bill (-Y forward)
        brim_rings = []
        brim_vs = []
        for iv in range(6):
            t = iv / 5.0
            ring = []
            for iu in range(20):
                fu = iu / 19.0
                ang = math.radians(-62.0 + 124.0 * fu)
                ca = math.cos(ang)
                sa = math.sin(ang)
                ext = (0.068 * hb) * (ca ** 0.72) * t
                x_p = sa * (rx0 * (0.98 + 0.06 * t))
                y_p = -ca * ry0 + y_shift - ext
                z_p = z_rim + 0.004 * hb - 0.024 * hb * t - 0.006 * hb * (1.0 - ca)
                ring.append(Vector((x_p, y_p, z_p)))
            brim_rings.append(ring)
            brim_vs.append(0.76 * t)
        objs.append(build_loft_mesh(
            f"{stem}_HatBrim", brim_rings, ZONE_HAT_BRIM, outfit_col, mat,
            bone_names, w_head, closed_u=False, taper_val=0.0, v_coords=brim_vs,
        ))
        # Dark underside of visor brim (OutlineTaper = 1.0)
        under_rings = [
            [Vector((p.x, p.y, p.z - 0.0028 * hb)) for p in reversed(r)]
            for r in brim_rings
        ]
        objs.append(build_loft_mesh(
            f"{stem}_HatBrimUnder", under_rings, ZONE_HAT_BRIM, outfit_col, mat,
            bone_names, w_head, closed_u=False, taper_val=1.0, v_coords=[0.86 + 0.12 * (i / 5.0) for i in range(6)],
        ))

    elif spec.hat == "HardHat":
        # Industrial safety helmet: domed shell + center top ridge + flared wrap-around rain brim!
        z_rim = crown_z - 0.078 * hb
        hh_specs = [
            (0.00, z_rim - 0.004 * hb, rx0 * 1.15, ry0 * 1.19, y_shift - 0.008 * hb),  # outer flared rain brim
            (0.10, z_rim + 0.006 * hb, rx0 * 1.05, ry0 * 1.08, y_shift),               # brim-to-dome fillet
            (0.26, z_rim + 0.032 * hb, rx0 * 1.04, ry0 * 1.06, y_shift),
            (0.48, z_rim + 0.068 * hb, rx0 * 0.96, ry0 * 0.98, y_shift),
            (0.66, z_rim + 0.096 * hb, rx0 * 0.72, ry0 * 0.75, y_shift),
            (0.78, z_rim + 0.112 * hb, rx0 * 0.36, ry0 * 0.38, y_shift),
            (0.82, z_rim + 0.116 * hb, rx0 * 0.05, ry0 * 0.05, y_shift),
        ]
        rings = []
        vs = []
        for v_uv, z_h, rx, ry, ys in hh_specs:
            ring = []
            for iu in range(n_u):
                az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
                ca = math.cos(az)
                sa = math.sin(az)
                # Signature raised HardHat center crown ridge running front-to-back!
                ridge = 0.011 * hb * math.exp(-((sa * rx) / (0.020 * hb)) ** 2) * _sstep(0.24, 0.56, v_uv)
                # Extended front sun/drip peak along brim
                front_brim = 0.022 * hb * (max(0.0, ca) ** 1.6) * (1.0 - _sstep(0.0, 0.18, v_uv))
                ring.append(Vector((sa * rx, -ca * ry + ys - front_brim, z_h + ridge)))
            rings.append(ring)
            vs.append(v_uv)
        objs.append(build_loft_mesh(
            f"{stem}_HatCrown", rings, ZONE_HAT_CROWN, outfit_col, mat,
            bone_names, w_head, closed_u=True, taper_val=0.0, v_coords=vs, cap_top=True,
        ))
        in_rings = [
            [Vector((math.sin(-math.pi + 2.0 * math.pi * iu / n_u) * rx0 * 0.98,
                     -math.cos(-math.pi + 2.0 * math.pi * iu / n_u) * ry0 * 1.00 + y_shift,
                     z_rim + dz))
             for iu in range(n_u)]
            for dz in (-0.002 * hb, 0.040 * hb)
        ]
        objs.append(build_loft_mesh(
            f"{stem}_HatInner", [list(reversed(r)) for r in in_rings], ZONE_HAT_CROWN, outfit_col, mat,
            bone_names, w_head, closed_u=True, taper_val=1.0, v_coords=[0.88, 0.96],
        ))

    elif spec.hat == "Visor":
        # Open-top service visor: curved headband ring + forward curved bill (top crown stays open!)
        z_rim = crown_z - 0.076 * hb
        vis_specs = [
            (0.00, z_rim,              rx0 * 1.01, ry0 * 1.02),
            (0.35, z_rim + 0.020 * hb, rx0 * 1.02, ry0 * 1.03),
            (0.76, z_rim + 0.044 * hb, rx0 * 0.98, ry0 * 0.99),
            (0.86, z_rim + 0.043 * hb, rx0 * 0.94, ry0 * 0.95),  # dark inner return
            (1.00, z_rim + 0.002 * hb, rx0 * 0.94, ry0 * 0.95),
        ]
        rings = []
        vs = []
        for v_uv, z_h, rx, ry in vis_specs:
            ring = []
            for iu in range(n_u):
                az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
                # Slightly taller at front forehead panel, sleeker at back band
                h_mod = 0.008 * hb * max(0.0, math.cos(az)) * _sstep(0.20, 0.76, v_uv) * (1.0 - _sstep(0.84, 0.98, v_uv))
                ring.append(Vector((math.sin(az) * rx, -math.cos(az) * ry + y_shift, z_h + h_mod)))
            rings.append(ring)
            vs.append(v_uv)
        objs.append(build_loft_mesh(
            f"{stem}_HatCrown", rings, ZONE_HAT_CROWN, outfit_col, mat,
            bone_names, w_head, closed_u=True, taper_val=0.0, v_coords=vs,
            inner_v_taper_cut=0.84,
        ))
        brim_rings = []
        brim_vs = []
        for iv in range(6):
            t = iv / 5.0
            ring = []
            for iu in range(20):
                fu = iu / 19.0
                ang = math.radians(-64.0 + 128.0 * fu)
                ca = math.cos(ang)
                sa = math.sin(ang)
                ext = (0.072 * hb) * (ca ** 0.68) * t
                x_p = sa * (rx0 * (1.00 + 0.05 * t))
                y_p = -ca * ry0 + y_shift - ext
                z_p = z_rim + 0.006 * hb - 0.018 * hb * t - 0.008 * hb * (1.0 - ca)
                ring.append(Vector((x_p, y_p, z_p)))
            brim_rings.append(ring)
            brim_vs.append(0.76 * t)
        objs.append(build_loft_mesh(
            f"{stem}_HatBrim", brim_rings, ZONE_HAT_BRIM, outfit_col, mat,
            bone_names, w_head, closed_u=False, taper_val=0.0, v_coords=brim_vs,
        ))
        under_rings = [
            [Vector((p.x, p.y, p.z - 0.0028 * hb)) for p in reversed(r)]
            for r in brim_rings
        ]
        objs.append(build_loft_mesh(
            f"{stem}_HatBrimUnder", under_rings, ZONE_HAT_BRIM, outfit_col, mat,
            bone_names, w_head, closed_u=False, taper_val=1.0, v_coords=[0.86 + 0.12 * (i / 5.0) for i in range(6)],
        ))

    else:
        # 6-panel service baseball Cap: snug dome + curved forward brim + dark inner lining
        z_rim = crown_z - 0.074 * hb
        cap_specs = [
            (0.00, z_rim,              rx0 * 1.01, ry0 * 1.02),
            (0.24, z_rim + 0.028 * hb, rx0 * 1.02, ry0 * 1.03),
            (0.48, z_rim + 0.062 * hb, rx0 * 0.92, ry0 * 0.94),
            (0.68, z_rim + 0.088 * hb, rx0 * 0.64, ry0 * 0.66),
            (0.79, z_rim + 0.100 * hb, rx0 * 0.28, ry0 * 0.30),
            (0.82, z_rim + 0.103 * hb, rx0 * 0.04, ry0 * 0.04),
        ]
        rings = []
        vs = []
        for v_uv, z_h, rx, ry in cap_specs:
            rings.append([
                Vector((math.sin(-math.pi + 2.0 * math.pi * iu / n_u) * rx,
                        -math.cos(-math.pi + 2.0 * math.pi * iu / n_u) * ry + y_shift,
                        z_h))
                for iu in range(n_u)
            ])
            vs.append(v_uv)
        objs.append(build_loft_mesh(
            f"{stem}_HatCrown", rings, ZONE_HAT_CROWN, outfit_col, mat,
            bone_names, w_head, closed_u=True, taper_val=0.0, v_coords=vs, cap_top=True,
        ))
        in_rings = [
            [Vector((math.sin(-math.pi + 2.0 * math.pi * iu / n_u) * rx0 * 0.96,
                     -math.cos(-math.pi + 2.0 * math.pi * iu / n_u) * ry0 * 0.97 + y_shift,
                     z_rim + dz))
             for iu in range(n_u)]
            for dz in (0.002 * hb, 0.036 * hb)
        ]
        objs.append(build_loft_mesh(
            f"{stem}_HatInner", [list(reversed(r)) for r in in_rings], ZONE_HAT_CROWN, outfit_col, mat,
            bone_names, w_head, closed_u=True, taper_val=1.0, v_coords=[0.88, 0.96],
        ))
        brim_rings = []
        brim_vs = []
        for iv in range(6):
            t = iv / 5.0
            ring = []
            for iu in range(20):
                fu = iu / 19.0
                ang = math.radians(-62.0 + 124.0 * fu)
                ca = math.cos(ang)
                sa = math.sin(ang)
                ext = (0.074 * hb) * (ca ** 0.70) * t
                x_p = sa * (rx0 * (0.98 + 0.05 * t))
                y_p = -ca * ry0 + y_shift - ext
                z_p = z_rim + 0.005 * hb - 0.017 * hb * t - 0.009 * hb * (1.0 - ca)
                ring.append(Vector((x_p, y_p, z_p)))
            brim_rings.append(ring)
            brim_vs.append(0.76 * t)
        objs.append(build_loft_mesh(
            f"{stem}_HatBrim", brim_rings, ZONE_HAT_BRIM, outfit_col, mat,
            bone_names, w_head, closed_u=False, taper_val=0.0, v_coords=brim_vs,
        ))
        under_rings = [
            [Vector((p.x, p.y, p.z - 0.0028 * hb)) for p in reversed(r)]
            for r in brim_rings
        ]
        objs.append(build_loft_mesh(
            f"{stem}_HatBrimUnder", under_rings, ZONE_HAT_BRIM, outfit_col, mat,
            bone_names, w_head, closed_u=False, taper_val=1.0, v_coords=[0.86 + 0.12 * (i / 5.0) for i in range(6)],
        ))

    return objs


# -----------------------------------------------------------------------------
# Built-in Phase 2 Staff Blend & Atlas Audit Helper
# -----------------------------------------------------------------------------

def audit_staff_blend(
    blend_path: Path | None = None,
    atlas_path: Path | None = None,
    expected_spec: StaffUniformSpec | None = None,
) -> dict[str, Any]:
    """Validate 50 bones, Left==Right>0 symmetry, 2048x2048 atlas, alpha=0.5 mask, hats, gloves, aprons."""
    if blend_path is not None:
        bpy.ops.wm.open_mainfile(filepath=str(blend_path))

    manifest = load_game_manifest()
    canonical_bones = manifest["boneNames"]
    errors: list[str] = []
    warnings: list[str] = []
    metrics: dict[str, Any] = {}

    # 1. Armature 50-bone completeness
    arm = bpy.data.objects.get("Armature")
    if arm is None or arm.type != "ARMATURE":
        errors.append("Missing canonical 'Armature'")
    else:
        present = {b.name for b in arm.data.bones}
        missing = [b for b in canonical_bones if b not in present]
        metrics["boneCount"] = len(arm.data.bones)
        if missing:
            errors.append(f"Missing canonical bones: {missing}")

    # 2. Outfit collection & geometry checks
    outfit_col = bpy.data.collections.get("Outfit")
    if outfit_col is None:
        errors.append("Missing 'Outfit' collection")
        return {"ok": False, "errors": errors, "warnings": warnings, "metrics": metrics}

    mesh_objs = [o for o in outfit_col.all_objects if o.type == "MESH" and not o.hide_render]
    metrics["meshObjects"] = len(mesh_objs)
    metrics["vertices"] = sum(len(o.data.vertices) for o in mesh_objs)
    metrics["polygons"] = sum(len(o.data.polygons) for o in mesh_objs)
    if not mesh_objs:
        errors.append("'Outfit' collection has no renderable meshes")

    # 3. Left == Right > 0 symmetry on TopWhole & BottomsWhole
    def _count_bone_verts(obj: bpy.types.Object, bone_name: str) -> int:
        vg = obj.vertex_groups.get(bone_name)
        if vg is None:
            return 0
        gi = vg.index
        return sum(1 for v in obj.data.vertices if any(g.group == gi and g.weight > 1e-4 for g in v.groups))

    top_obj = next((o for o in mesh_objs if o.name.endswith("_TopWhole")), None)
    bot_obj = next((o for o in mesh_objs if o.name.endswith("_BottomsWhole")), None)
    if top_obj is None:
        errors.append("Missing welded '*_TopWhole' object")
    else:
        la, ra = _count_bone_verts(top_obj, "LeftArm"), _count_bone_verts(top_obj, "RightArm")
        metrics["topArmVerts"] = {"LeftArm": la, "RightArm": ra}
        if la == 0 or la != ra:
            errors.append(f"TopWhole arm symmetry failed: LeftArm={la}, RightArm={ra}")
    if bot_obj is None:
        errors.append("Missing welded '*_BottomsWhole' object")
    else:
        lt, rt = _count_bone_verts(bot_obj, "LeftThigh"), _count_bone_verts(bot_obj, "RightThigh")
        ll, rl = _count_bone_verts(bot_obj, "LeftLeg"), _count_bone_verts(bot_obj, "RightLeg")
        metrics["bottomLegVerts"] = {"LeftThigh": lt, "RightThigh": rt, "LeftLeg": ll, "RightLeg": rl}
        if lt == 0 or lt != rt or ll == 0 or ll != rl:
            errors.append(f"BottomsWhole symmetry failed: Thigh=({lt},{rt}), Leg=({ll},{rl})")

    # 4. NeckSkin Head-weight <= 0.90 cap (0.88 spec)
    neck_obj = next((o for o in mesh_objs if o.name.endswith("_NeckSkin")), None)
    if neck_obj is None:
        errors.append("Missing '*_NeckSkin' object")
    else:
        hvg = neck_obj.vertex_groups.get("Head")
        max_hw = 0.0
        if hvg is not None:
            hi = hvg.index
            for v in neck_obj.data.vertices:
                for g in v.groups:
                    if g.group == hi and g.weight > max_hw:
                        max_hw = g.weight
        metrics["neckMaxHeadWeight"] = round(max_hw, 4)
        if max_hw > 0.905:
            errors.append(f"NeckSkin max Head weight {max_hw:.3f} > 0.90 (must be capped at 0.88)")

    # 5. Hats weighted 100% to Head
    hat_objs = [o for o in mesh_objs if "_Hat" in o.name]
    if expected_spec is not None and expected_spec.has_hat and not hat_objs:
        errors.append(f"Expected hat '{expected_spec.hat}' but no '*_Hat*' mesh found")
    for ho in hat_objs:
        hvg = ho.vertex_groups.get("Head")
        if hvg is None:
            errors.append(f"{ho.name}: missing 'Head' vertex group")
        else:
            hi = hvg.index
            bad = sum(
                1 for v in ho.data.vertices
                if not any(g.group == hi and g.weight >= 0.99 for g in v.groups)
            )
            if bad > 0:
                errors.append(f"{ho.name}: {bad} vertices not 100% weighted to Head")

    # 6. Gloved hands 28-bone preservation check
    if expected_spec is not None and expected_spec.is_gloved:
        hand_counts = {bn: sum(_count_bone_verts(o, bn) for o in mesh_objs) for bn in ALL_28_HAND_BONES}
        zero_hand = [bn for bn, cnt in hand_counts.items() if cnt == 0]
        metrics["glovedHandBonesPresent"] = len(ALL_28_HAND_BONES) - len(zero_hand)
        if zero_hand:
            errors.append(f"Gloved staff missing hand bone weights: {zero_hand[:6]}")

    # 7. Store ApronSkirt contact physics check (SkirtFront > 24, zero LeftThigh/RightThigh)
    if expected_spec is not None and expected_spec.is_apron:
        ap_obj = next((o for o in mesh_objs if o.name.endswith("_ApronSkirt")), None)
        if ap_obj is None:
            errors.append("Expected '*_ApronSkirt' object for Apron/StripedApron cut")
        else:
            sf_cnt = _count_bone_verts(ap_obj, "SkirtFront")
            lt_cnt = _count_bone_verts(ap_obj, "LeftThigh")
            rt_cnt = _count_bone_verts(ap_obj, "RightThigh")
            metrics["apronSkirtWeights"] = {"SkirtFront": sf_cnt, "LeftThigh": lt_cnt, "RightThigh": rt_cnt}
            if sf_cnt < 24:
                errors.append(f"ApronSkirt has too few SkirtFront vertices ({sf_cnt} < 24)")
            if lt_cnt > 0 or rt_cnt > 0:
                errors.append(f"ApronSkirt must NOT weight to Thigh bones (got L={lt_cnt}, R={rt_cnt})")

    # 8. InnerShirt collar/armhole intrusion check
    inner_obj = next((o for o in mesh_objs if o.name.endswith("_InnerShirt")), None)
    if inner_obj is not None and top_obj is not None:
        max_inner_x = max(abs(v.co.x) for v in inner_obj.data.vertices)
        metrics["innerShirtMaxAbsX"] = round(max_inner_x, 4)
        body_key = str(bpy.context.scene.get("metro_source_body", "woman"))
        cap_x = 0.088 if body_key == "woman" else 0.104
        if max_inner_x > cap_x:
            errors.append(f"InnerShirt max |x|={max_inner_x:.4f} exceeds safe inboard cap {cap_x:.4f}")

    # 9. Atlas 2048x2048, zero NaN, alpha=0.5 hairline mask check
    if atlas_path is None and blend_path is not None:
        cand = blend_path.parent / f"{blend_path.stem}_atlas.png"
        if cand.exists():
            atlas_path = cand
    if atlas_path is not None and atlas_path.exists():
        img = bpy.data.images.load(str(atlas_path), check_existing=False)
        w, h = int(img.size[0]), int(img.size[1])
        arr = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(arr)
        arr = arr.reshape((h, w, 4))
        bpy.data.images.remove(img)
        metrics["atlasSize"] = [w, h]
        if w != 2048 or h != 2048:
            errors.append(f"Atlas resolution is {w}x{h}, expected 2048x2048")
        if not np.all(np.isfinite(arr)):
            errors.append("Atlas contains NaN/Inf pixel values")
        left_alpha = arr[:, : w // 2, 3]
        hairline_px = int(np.sum((left_alpha >= 0.40) & (left_alpha <= 0.60)))
        metrics["hairlineMaskPixels"] = hairline_px
        if hairline_px < 4000:
            errors.append(f"Left-half alpha=0.5 hairline mask degraded ({hairline_px} px < 4000)")
    elif atlas_path is not None:
        errors.append(f"Atlas file not found: {atlas_path}")

    return {
        "ok": len(errors) == 0,
        "errors": errors,
        "warnings": warnings,
        "metrics": metrics,
    }


# -----------------------------------------------------------------------------
# High-Level Orchestrator for Role Builders
# -----------------------------------------------------------------------------

def build_staff_uniform(
    city: str,
    role: str,
    body_key: str,
    *,
    custom_atlas_hook: Callable[..., None] | None = None,
    custom_mesh_hook: Callable[..., None] | None = None,
    run_audit: bool = True,
) -> dict[str, Any]:
    """Build ONE canonical `<city>-<role>-<body>.blend` + `2048x2048` `_atlas.png` file pair."""
    if body_key not in ADULT_BODIES:
        raise ValueError(f"Staff body must be in {ADULT_BODIES}, got '{body_key}'")

    spec = get_staff_spec(city, role)
    is_male = body_key == "man"
    stem = f"{spec.city}-{spec.role}-{body_key}"

    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "staff"
    scene["metro_asset_id"] = spec.staff_id
    scene["metro_staff_city"] = spec.city
    scene["metro_staff_role"] = spec.role
    scene["metro_staff_has_hat"] = int(spec.has_hat)
    scene["metro_staff_hat"] = spec.hat
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    out_blend = Path(staff_blend_path(spec.city, spec.role, body_key)).resolve()
    out_atlas = Path(staff_atlas_path(spec.city, spec.role, body_key)).resolve()
    out_blend.parent.mkdir(parents=True, exist_ok=True)

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    build_staff_atlas(
        template_atlas,
        out_atlas,
        spec=spec,
        is_male=is_male,
        size=2048,
        custom_atlas_hook=custom_atlas_hook,
    )
    mat = create_anime_material(f"StaffMat_{stem}", image_path=out_atlas, cel_shaded=True)

    # Import CurrentReference (hidden) from existing procedural staff catalog for direct comparison
    cur_city = manifest.get("staffCities", {}).get(spec.city, {}).get(spec.role, {})
    cur_var = cur_city.get(body_key)
    if cur_var is not None:
        cur_mesh_rel = manifest["staffMeshes"][cur_var["meshIndex"]]
        cur_col = ensure_collection("CurrentReference")
        cur_mat = create_anime_material(
            f"CurStaffMat_{stem}", MODEL_PUBLIC_ROOT / cur_var["atlas"], cel_shaded=True
        )
        cur_obj = import_anpm_as_mesh_object(
            MODEL_PUBLIC_ROOT / cur_mesh_rel,
            name=f"Current_{stem}",
            bone_names=bone_names,
            armature_obj=arm,
            material=cur_mat,
            collection=cur_col,
        )
        cur_obj.hide_render = True
        cur_obj.hide_viewport = True

    outfit_col = ensure_collection("Outfit")

    p_hips = bone_pos(arm, "Hips")
    p_chest = bone_pos(arm, "Chest")
    p_head = bone_pos(arm, "Head")
    p_sh_l = bone_pos(arm, "LeftArm")
    p_th_l = bone_pos(arm, "LeftThigh")
    p_kn_l = bone_pos(arm, "LeftLeg")
    p_ft_l = bone_pos(arm, "LeftFoot")

    neck_z = p_head.z - (0.044 if not is_male else 0.048)
    sh_half_x = abs(p_sh_l.x) + (0.012 if not is_male else 0.008)
    body = AnimeBodyProfile(
        is_male=is_male,
        hips_z=p_hips.z,
        chest_z=p_chest.z,
        sh_z=p_sh_l.z,
        neck_z=neck_z,
        head_z=p_head.z,
        sh_half_x=sh_half_x,
        th_z=p_th_l.z,
        kn_z=p_kn_l.z,
        ft_z=p_ft_l.z,
    )

    # Layer 1: Trousers, Socks & Shoes
    bottoms_obj, x_outer_top_leg = build_staff_bottoms(
        arm, body, outfit_col, mat, bone_names, spec, stem, is_male
    )
    shoe_objs = build_staff_shoes_and_socks(
        arm, body, outfit_col, mat, bone_names, spec, stem, is_male
    )

    # Layer 2 & 3: Inner Shirt Bib (for Vest/Blazer/HighVis) + Welded Top & Concentric Sleeves
    inner_shirt_obj = None
    if spec.is_blazer or spec.is_vest:
        inner_shirt_obj = build_staff_inner_shirt(body, outfit_col, mat, bone_names, stem, is_male)

    top_obj, z_hem, z_sleeve_cuff_l = build_staff_top_and_sleeves(
        arm, body, outfit_col, mat, bone_names, spec, stem, is_male, x_outer_top_leg
    )

    # Layer 0: BaseSkin (Mannequin head/ears/hands/gloves/bare forearms) + BareElbowBridge + Connected 36-seg NeckSkin
    base_skin_obj = build_base_skin(
        mannequin, arm, outfit_col, mat, spec, stem, body.s, z_sleeve_cuff_l
    )
    elbow_bridge_objs = (
        build_bare_elbow_bridges(arm, outfit_col, mat, bone_names, stem, body.s, is_male)
        if spec.has_rolled_sleeves else []
    )
    glove_cuff_objs = (
        build_glove_cuffs(arm, outfit_col, mat, bone_names, stem, body.s, is_male)
        if spec.is_gloved else []
    )
    neck_skin_obj = build_neck_skin(body, outfit_col, mat, bone_names, stem, is_male)

    # Refresh depsgraph/mesh BVHs before surface-snapping Layer 4 accessories!
    bpy.context.view_layer.update()

    # Layer 4: Collar, Blazer Lapels & Buttons, Neckwear, Apron, Epaulettes, Harness, Armband, Lanyard, Badge, Belt, Hat
    collar_obj = build_staff_collar(body, outfit_col, mat, bone_names, stem, is_male)
    lapel_objs = build_blazer_lapels_and_buttons(
        top_obj, body, outfit_col, mat, bone_names, spec, stem, is_male
    )
    neckwear_objs = build_staff_neckwear(
        top_obj, body, outfit_col, mat, bone_names, spec, stem, is_male
    )
    apron_objs = build_staff_apron(
        arm, top_obj, bottoms_obj, body, outfit_col, mat, bone_names, spec, stem, is_male
    )
    epaulette_objs = build_staff_epaulettes(
        arm, top_obj, outfit_col, mat, bone_names, spec, stem, is_male
    )
    harness_objs = build_staff_harness(
        top_obj, body, outfit_col, mat, bone_names, spec, stem
    )
    armband_objs = build_staff_armband_and_sleeve_badge(
        arm, top_obj, outfit_col, mat, bone_names, spec, stem, is_male
    )
    lanyard_objs = build_staff_lanyard(
        top_obj, body, outfit_col, mat, bone_names, spec, stem, is_male
    )
    badge_obj = build_staff_badge(
        top_obj, body, outfit_col, mat, bone_names, spec, stem
    )
    belt_objs = build_staff_duty_belt(
        bottoms_obj, top_obj, body, outfit_col, mat, bone_names, spec, stem
    )
    hat_objs = build_staff_hat(
        body_key, outfit_col, mat, bone_names, spec, stem
    )

    # Optional role-specific mesh customization hook
    if custom_mesh_hook is not None:
        custom_mesh_hook(
            arm=arm,
            body=body,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            spec=spec,
            stem=stem,
            body_key=body_key,
            is_male=is_male,
            top_obj=top_obj,
            bottoms_obj=bottoms_obj,
            base_skin_obj=base_skin_obj,
            z_hem=z_hem,
        )

    bpy.ops.wm.save_as_mainfile(filepath=str(out_blend))

    audit_res = (
        audit_staff_blend(blend_path=None, atlas_path=out_atlas, expected_spec=spec)
        if run_audit else None
    )
    if audit_res is not None and not audit_res["ok"]:
        raise RuntimeError(f"Audit failed for {stem}: {audit_res['errors']}")

    mesh_objs = [o for o in outfit_col.all_objects if o.type == "MESH"]
    return {
        "id": spec.staff_id,
        "city": spec.city,
        "role": spec.role,
        "body": body_key,
        "stem": stem,
        "cut": spec.cut,
        "hat": spec.hat,
        "blend": out_blend.relative_to(REPO_ROOT).as_posix(),
        "atlas": out_atlas.relative_to(REPO_ROOT).as_posix(),
        "objects": len(mesh_objs),
        "vertices": sum(len(o.data.vertices) for o in mesh_objs),
        "polygons": sum(len(o.data.polygons) for o in mesh_objs),
        "audit": audit_res,
    }


def build_role_uniforms(
    role: str,
    cities: list[str] | tuple[str, ...] | None = None,
    bodies: list[str] | tuple[str, ...] = ADULT_BODIES,
    *,
    custom_atlas_hook: Callable[..., None] | None = None,
    custom_mesh_hook: Callable[..., None] | None = None,
    run_audit: bool = True,
) -> list[dict[str, Any]]:
    """Build all requested city x adult-body variants for a given staff role."""
    target_cities = list(cities) if cities else list(CITIES)
    results: list[dict[str, Any]] = []
    for city in target_cities:
        for body_key in bodies:
            results.append(
                build_staff_uniform(
                    city=city,
                    role=role,
                    body_key=body_key,
                    custom_atlas_hook=custom_atlas_hook,
                    custom_mesh_hook=custom_mesh_hook,
                    run_audit=run_audit,
                )
            )
    return results
