"""Shared Blender 5.3 Phase 2 Staff Uniform Builder, 2048x2048 Atlas Engine & Audit Suite.

Built on `anime_body.py`, `anime_cloth.py`, `anime_garment_mesh.py`, `anime_face.py`,
`common.py`, and `staff_catalogue.py` so every role builder (`build_security.py`,
`build_ticketing.py`, `build_driver.py`, `build_store.py`, `build_office.py`,
`build_mechanic.py`, `build_cleaner.py`) satisfies ALL 8 Phase 2 Outfit Acceptance Criteria:

  1. Anatomical S-curve `AnimeBodyProfile` + strict arm-torso separation + smooth waist-to-hip flare.
  2. Continuous welded manifold tops+sleeves (`build_welded_top_with_sleeves`) and trousers
     (`build_welded_bottoms`) using C-backed bmesh int layers with mandatory `Left == Right > 0`.
  3. Concentric bone-wrapped sleeves (long cuffed & rolled short) with arc-length-linear UV V,
     snug Forearm-anchored cuffs, 3-ring rounded deltoid shoulders, seamless unbroken `BaseSkin`
     rolled-sleeve arms (zero overlapping skin tubes!), and -1.4 cm trouser/sock ankle tuck.
  4. Strict 5-layer stack (Skin L0 -> Trousers L1 -> Inner Shirt/Apron L2 -> Outer Blazer/Vest L3
     -> Collar/Tie/Scarf/Epaulettes/Harness/Lanyard/Belt/Buckle/Hat L4), smooth analytical 48-seg
     double-walled `DutyBelt` + 3D `DutyBuckle` (zero waist sawtooth!), single-color interiors
     (`OutlineTaper = 1.0`), connected 36-seg `NeckSkin` capped at `0.88 Head`.
  5. Contact-driven `ApronSkirt` weighted via `skirt_contact_weights` anchored at `hips_z`.
  6. Understated everyday station-staff styling (zero loud logos or commercial mascots).
  7. Crisp `2048x2048` sRGB 2-zone composite atlas with portrait `ZONE_SLEEVE` (`369x901 px`,
     `~1,476 x 1,733 px/m` matching `ZONE_TORSO`), portrait `ZONE_BOTTOM` (`369x696 px`),
     dedicated `SUBZONE_BUCKLE` (`82x90 px`) and `SUBZONE_HAT_EMBLEM` (`113x143 px`),
     preserving left-half `MannequinBody` face/ears/`alpha = 0.5`/hands.
  8. 40-seg spacious sculpted hats (`Peaked`, `Cap`, `HardHat`, `Visor`) calibrated to preserve
     forehead bangs and temple side locks across all 20 hairstyles + dedicated 3D `HatEmblem`.
  9. Built-in `audit_staff_blend(...)` enforcing all geometry, UV density, waist clearance,
     rolled-sleeve continuity, and hat silhouette invariants.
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
    paint_cel_fold,
    paint_gathered_drape_zone,
    paint_seam_line,
    smoothstep,
)
from anime_face import BODY_LANDMARKS
from anime_footwear import (
    assert_zero_shoe_bottoms_overlap,
    build_chelsea_boot,
    build_derby_loafer,
    build_lace_ankle_boot,
    make_ankle_weight_fn,
)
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
# Right half is 1024 px wide x 2048 px tall.
# -----------------------------------------------------------------------------
# Row 1 (v in [0.64, 1.00], 737 px tall)
ZONE_TORSO = ((0.00, 0.78), (0.64, 1.00))       # 799 x 737 px (~1,175 x 1,675 px/m)
ZONE_NECKWEAR = ((0.78, 0.89), (0.64, 1.00))    # 113 x 737 px (portrait for crisp ties/scarves)
ZONE_LANYARD = ((0.89, 1.00), (0.64, 1.00))     # 113 x 737 px (portrait for strap + ID badge)

# Row 2 (v in [0.20, 0.64], 901 px tall) — Criterion #7 portrait left column for sleeves!
ZONE_SLEEVE = ((0.00, 0.36), (0.20, 0.64))      # 369 x 901 px (~1,476 x 1,733 px/m, 1.17:1!)
ZONE_PELVIS = ((0.36, 0.72), (0.54, 0.64))      # 369 x 205 px (exact width match to ZONE_BOTTOM!)
ZONE_BOTTOM = ((0.36, 0.72), (0.20, 0.54))      # 369 x 696 px (~1,025 x 849 px/m, 1.21:1!)
ZONE_APRON_SKIRT = ((0.72, 1.00), (0.36, 0.64)) # 287 x 573 px (portrait for crisp apron pinstripes)
ZONE_APRON_BIB = ((0.72, 1.00), (0.20, 0.36))   # 287 x 328 px

# Row 3 (v in [0.00, 0.20], 410 px tall)
ZONE_HAT_CROWN = ((0.00, 0.36), (0.07, 0.20))   # 369 x 266 px
ZONE_HAT_BRIM = ((0.00, 0.25), (0.00, 0.07))    # 256 x 143 px
SUBZONE_HAT_EMBLEM = ((0.25, 0.36), (0.00, 0.07))  # 113 x 143 px (dedicated crisp 3D cap emblem!)
ZONE_BELT = ((0.36, 0.60), (0.12, 0.20))        # 246 x 164 px
ZONE_SHOE = ((0.36, 0.60), (0.00, 0.12))        # 246 x 246 px (1:1 square)
ZONE_COLLAR = ((0.60, 0.74), (0.10, 0.20))      # 143 x 205 px
ZONE_NECK_SKIN = ((0.60, 0.74), (0.00, 0.10))   # 143 x 205 px
ZONE_GEAR = ((0.74, 0.90), (0.08, 0.20))        # 164 x 246 px
ZONE_GLOVE = ((0.74, 0.90), (0.00, 0.08))       # 164 x 164 px (1:1 square)
ZONE_INNER_SHIRT = ((0.90, 1.00), (0.10, 0.20)) # 102 x 205 px
ZONE_SOCK = ((0.90, 1.00), (0.00, 0.10))        # 102 x 205 px

STAFF_ZONES: dict[str, tuple[tuple[float, float], tuple[float, float]]] = {
    "TORSO": ZONE_TORSO,
    "NECKWEAR": ZONE_NECKWEAR,
    "LANYARD": ZONE_LANYARD,
    "SLEEVE": ZONE_SLEEVE,
    "PELVIS": ZONE_PELVIS,
    "BOTTOM": ZONE_BOTTOM,
    "APRON_SKIRT": ZONE_APRON_SKIRT,
    "APRON_BIB": ZONE_APRON_BIB,
    "HAT_CROWN": ZONE_HAT_CROWN,
    "HAT_BRIM": ZONE_HAT_BRIM,
    "HAT_EMBLEM": SUBZONE_HAT_EMBLEM,
    "BELT": ZONE_BELT,
    "SHOE": ZONE_SHOE,
    "COLLAR": ZONE_COLLAR,
    "NECK_SKIN": ZONE_NECK_SKIN,
    "GEAR": ZONE_GEAR,
    "GLOVE": ZONE_GLOVE,
    "INNER_SHIRT": ZONE_INNER_SHIRT,
    "SOCK": ZONE_SOCK,
}

# Disjoint Sub-Zones for crisp 3D accessories & role builders
SUBZONE_LANYARD_STRAP = ((0.89, 0.935), (0.64, 1.00))
SUBZONE_LANYARD_CARD = ((0.935, 1.00), (0.64, 1.00))

SUBZONE_BELT_STRAP = ((0.36, 0.60), (0.120, 0.156))  # 246 x 74 px leather/webbing strap
SUBZONE_BUCKLE = ((0.36, 0.44), (0.156, 0.200))      # 82 x 90 px dedicated 3D belt buckle
SUBZONE_BELT_RADIO = ((0.44, 0.52), (0.156, 0.200))  # 82 x 90 px security radio
SUBZONE_BELT_POUCH = ((0.52, 0.60), (0.156, 0.200))  # 82 x 90 px utility tool/cleaner pouch

SUBZONE_COLLAR = ((0.60, 0.67), (0.10, 0.20))        # 72 x 205 px portrait collar
SUBZONE_LAPEL = ((0.67, 0.74), (0.10, 0.20))         # 72 x 205 px portrait blazer lapel

SUBZONE_EPAULETTE = ((0.74, 0.90), (0.080, 0.120))      # 164 x 82 px
SUBZONE_BADGE_SHIELD = ((0.74, 0.82), (0.120, 0.160))   # 82 x 82 px
SUBZONE_BADGE_BAR = ((0.82, 0.90), (0.120, 0.160))      # 82 x 82 px
SUBZONE_BUTTON = ((0.74, 0.79), (0.160, 0.200))         # 51 x 82 px
SUBZONE_HARNESS = ((0.79, 0.845), (0.160, 0.200))       # 56 x 82 px
SUBZONE_ARMBAND = ((0.845, 0.90), (0.160, 0.200))       # 56 x 82 px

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
    """Produce anime cel lit/mid/shd/ink variants keeping dark uniforms readable & light fabrics crisp."""
    lum = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]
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
    flip_normals: bool = False,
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
    if flip_normals:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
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
# 2048x2048 sRGB 2-Zone Composite Staff Atlas Painter (Portrait Sleeve & Leg Zones)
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
    skin_chin_shd = (skin_base[0] * 0.92, skin_base[1] * 0.85, skin_base[2] * 0.82)
    skin_nape_shd = (skin_base[0] * 0.94, skin_base[1] * 0.87, skin_base[2] * 0.84)

    # =========================================================================
    # 1. ZONE_TORSO (799 x 737 px) — All 8 cuts + crisp tailored cel folds & weave
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    j_pal = pal["jacket"]
    sub[..., :3] = j_pal["mid"]
    sub[..., 3] = 1.0

    chest_hi = smoothstep(0.28, 0.86, v) * (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50)))
    back_hi = smoothstep(0.32, 0.84, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_hi, back_hi * 0.72) * 0.55, j_pal["lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.014, 0.10, side_dist)) * smoothstep(0.10, 0.24, v)
    blend_rgb(sub, side_ao * 0.52, j_pal["shd"])

    if spec.cut == "TwoTone":
        yoke_v = 0.70 - 0.045 * np.abs(np.sin((u - 0.50) * math.pi * 2.0))
        in_yoke = smoothstep(yoke_v - 0.003, yoke_v + 0.003, v)
        blend_rgb(sub, in_yoke, pal["facing"]["mid"])
        blend_rgb(sub, in_yoke * chest_hi * 0.45, pal["facing"]["lit"])
        yoke_line = 1.0 - smoothstep(0.003, 0.007, np.abs(v - yoke_v))
        blend_rgb(sub, yoke_line, pal["trim"]["mid"] if spec.has_mark("Piping") else j_pal["ink"])
    elif spec.is_trades:
        yoke_v = 0.74 - 0.03 * np.abs(np.sin((u - 0.50) * math.pi * 2.0))
        yoke_line = 1.0 - smoothstep(0.0025, 0.006, np.abs(v - yoke_v))
        blend_rgb(sub, yoke_line * 0.72, pal["trim"]["mid"] if spec.has_mark("Piping") else j_pal["ink"])

    if spec.has_reflective or spec.cut == "HighVisibility":
        v_ref = 0.34 if spec.cut == "HighVisibility" else 0.38
        band_outer = 1.0 - smoothstep(0.038, 0.042, np.abs(v - v_ref))
        band_silver = 1.0 - smoothstep(0.018, 0.022, np.abs(v - v_ref))
        blend_rgb(sub, band_outer, pal["trim"]["mid"] if spec.cut == "HighVisibility" else pal["accent"]["mid"])
        blend_rgb(sub, band_silver, pal["silver"]["lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, np.abs(np.abs(v - v_ref) - 0.040))) * 0.78, j_pal["ink"])
        if spec.cut == "HighVisibility":
            v_ref2 = 0.18
            band2_o = 1.0 - smoothstep(0.034, 0.038, np.abs(v - v_ref2))
            band2_s = 1.0 - smoothstep(0.015, 0.019, np.abs(v - v_ref2))
            blend_rgb(sub, band2_o, pal["trim"]["mid"])
            blend_rgb(sub, band2_s, pal["silver"]["lit"])

    if spec.has_mark("ChestStripe"):
        cs_band = 1.0 - smoothstep(0.025, 0.029, np.abs(v - 0.68))
        blend_rgb(sub, cs_band, pal["trim"]["mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, np.abs(np.abs(v - 0.68) - 0.027))) * 0.75, j_pal["ink"])

    du_f = np.abs(u - 0.50)
    if spec.is_blazer or spec.is_vest:
        v_open_bot = 0.44 if spec.is_vest else 0.46
        v_slope = 0.24 if spec.is_double_breasted else 0.31
        open_hw = np.minimum(0.070 if spec.is_blazer else 0.085, np.maximum(0.0, (v - v_open_bot) * v_slope))
        in_v = (du_f < open_hw) & (v > v_open_bot)
        edge_d = np.abs(du_f - open_hw)
        v_edge = (1.0 - smoothstep(0.0025, 0.006, edge_d)) * smoothstep(v_open_bot - 0.01, v_open_bot + 0.02, v)
        blend_rgb(sub, in_v.astype(np.float32), pal["blouse"]["mid"])
        if spec.has_mark("Piping"):
            pipe_m = (1.0 - smoothstep(0.004, 0.008, np.abs(du_f - (open_hw + 0.008)))) * smoothstep(v_open_bot, v_open_bot + 0.02, v)
            blend_rgb(sub, pipe_m, pal["accent"]["lit"])
        blend_rgb(sub, v_edge * 0.85, j_pal["ink"])

        overlap_u = 0.50 + (0.042 if spec.is_double_breasted else 0.0)
        seam_m = (1.0 - smoothstep(0.002, 0.005, np.abs(u - overlap_u))) * (1.0 - smoothstep(v_open_bot - 0.01, v_open_bot + 0.01, v))
        blend_rgb(sub, seam_m * 0.78, j_pal["ink"])

        if spec.is_blazer:
            for sgn in (-1.0, 1.0):
                d_pk = _sd_box(u, v, 0.50 + sgn * 0.135, 0.20, 0.055, 0.010)
                blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.004, d_pk)) * 0.75, j_pal["shd"])
                blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, np.abs(d_pk))) * 0.82, j_pal["ink"])
            back_vent = (1.0 - smoothstep(0.002, 0.005, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.30, 0.34, v))
            blend_rgb(sub, back_vent * 0.80, j_pal["ink"])
    elif not spec.is_apron:
        if spec.is_trades:
            zip_bg = 1.0 - smoothstep(0.006, 0.009, du_f)
            blend_rgb(sub, zip_bg, pal["leather"]["mid"])
            zip_teeth = (1.0 - smoothstep(0.002, 0.004, du_f)) * (0.55 + 0.45 * np.sin(v * 240.0))
            blend_rgb(sub, zip_teeth * 0.65, pal["silver"]["mid"])
        else:
            placket_edge = 1.0 - smoothstep(0.002, 0.005, np.abs(du_f - 0.014))
            blend_rgb(sub, placket_edge * 0.75, j_pal["ink"])
            for vb in (0.28, 0.42, 0.56, 0.70, 0.84):
                db = np.sqrt(((u - 0.50) / 0.007) ** 2 + ((v - vb) / 0.008) ** 2)
                blend_rgb(sub, (1.0 - smoothstep(0.85, 1.15, db)) * 0.85, j_pal["ink"])
                blend_rgb(sub, (1.0 - smoothstep(0.45, 0.75, db)) * 0.90, pal["white"]["lit"])

        if spec.has_epaulettes or spec.is_trades:
            for sgn in (-1.0, 1.0):
                pcx = 0.50 + sgn * 0.112
                pcy = 0.625
                d_box = _sd_box(u, v, pcx, pcy, 0.048, 0.056)
                blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.004, d_box)) * 0.18, j_pal["shd"])
                blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, np.abs(d_box))) * 0.78, j_pal["ink"])
                d_flap = _sd_segment(u, v, pcx - 0.046, pcy + 0.022, pcx + 0.046, pcy + 0.022)
                blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, d_flap)) * 0.80, j_pal["ink"])

    paint_seam_line(sub, u, v, (0.004, 0.92), (0.004, 0.52), (0.004, 0.12),
                    width=0.0026, ink_rgb=j_pal["ink"], ink_strength=0.45)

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
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, v)) * 0.72, j_pal["ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.017, weave_freq_u=190.0, weave_freq_v=160.0, fleece_mottle=0.012, seed=13)

    # =========================================================================
    # 2. ZONE_NECKWEAR (113 x 737 px portrait) — Crisp Tie / StripedTie / Silk Scarf
    # =========================================================================
    sub, u, v = zone_slice(ZONE_NECKWEAR)
    nk_pal = pal["trim"] if spec.is_vest else pal["accent"]
    sub[..., :3] = nk_pal["mid"]
    sub[..., 3] = 1.0
    silk_hi = 1.0 - smoothstep(0.08, 0.36, np.abs(u - 0.44))
    blend_rgb(sub, silk_hi * 0.52, nk_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.16, np.minimum(u, 1.0 - u))) * 0.48, nk_pal["shd"])
    if spec.has_mark("StripedTie"):
        diag = (v * 9.5 + u * 0.75) % 1.0
        st_m = 1.0 - smoothstep(0.17, 0.20, np.abs(diag - 0.50))
        blend_rgb(sub, st_m, pal["hardware"]["lit"])
        st_edge = 1.0 - smoothstep(0.012, 0.028, np.abs(np.abs(diag - 0.50) - 0.185))
        blend_rgb(sub, st_edge * 0.45, nk_pal["ink"])
    elif spec.has_scarf:
        hem_bar = 1.0 - smoothstep(0.016, 0.022, np.abs(v - 0.11))
        blend_rgb(sub, hem_bar, pal["hardware"]["lit"])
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
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.075, v)), pal["hardware"]["mid"])

    sub, u, v = zone_slice(SUBZONE_LANYARD_CARD)
    sub[..., :3] = pal["facing"]["mid"]
    sub[..., 3] = 1.0
    in_card = (u > 0.10) & (u < 0.90) & (v > 0.08) & (v < 0.90)
    blend_rgb(sub, in_card.astype(np.float32), (0.96, 0.955, 0.935))
    in_hdr = in_card & (v > 0.74)
    blend_rgb(sub, in_hdr.astype(np.float32), pal["accent"]["mid"])
    in_photo = (u > 0.24) & (u < 0.76) & (v > 0.38) & (v < 0.68)
    blend_rgb(sub, in_photo.astype(np.float32), (0.56, 0.63, 0.70))
    for vy in (0.28, 0.18):
        d_ln = _sd_box(u, v, 0.50, vy, 0.28, 0.022)
        blend_rgb(sub, (1.0 - smoothstep(-0.005, 0.010, d_ln)) * 0.80, pal["leather"]["mid"])

    # =========================================================================
    # 4. ZONE_SLEEVE (369 x 901 px PORTRAIT — ~1,476 x 1,733 px/m matching ZONE_TORSO!)
    # u=0.50 outer arm, v=0.00 cuff -> v=1.00 shoulder cap
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sl_pal = pal["sleeve"]
    sub[..., :3] = sl_pal["mid"]
    sub[..., 3] = 1.0
    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.16, 0.84, v)
    blend_rgb(sub, outer_hi * 0.45, sl_pal["lit"])
    inner_ao = 1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_ao * 0.52, sl_pal["shd"])

    if spec.cut == "TwoTone":
        cap_m = smoothstep(0.755, 0.765, v)
        blend_rgb(sub, cap_m, pal["facing"]["mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, np.abs(v - 0.760))) * 0.85, pal["trim"]["mid"])
    if spec.has_mark("Piping"):
        pipe_m = 1.0 - smoothstep(0.010, 0.016, np.abs(u - 0.50))
        blend_rgb(sub, pipe_m, pal["trim"]["mid"])
    if spec.has_reflective:
        # Razor-sharp sleeve reflective band (~1.8 px AA at 901 px vertical resolution!)
        r_band = 1.0 - smoothstep(0.040, 0.044, np.abs(v - 0.64))
        r_core = 1.0 - smoothstep(0.019, 0.022, np.abs(v - 0.64))
        blend_rgb(sub, r_band, pal["accent"]["mid"])
        blend_rgb(sub, r_core, pal["silver"]["lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.0018, 0.0040, np.abs(np.abs(v - 0.64) - 0.042))) * 0.82, sl_pal["ink"])

    cuff_v = 0.14
    in_cuff = 1.0 - smoothstep(cuff_v - 0.0025, cuff_v + 0.0025, v)
    if spec.has_mark("CollarAndCuffs") or spec.has_rolled_sleeves:
        cuff_col = pal["accent"]["mid"] if spec.has_mark("CollarAndCuffs") else sl_pal["shd"]
        blend_rgb(sub, in_cuff, cuff_col)
    if spec.is_blazer and not spec.has_rolled_sleeves:
        shirt_peek = 1.0 - smoothstep(0.036, 0.040, v)
        blend_rgb(sub, shirt_peek, pal["blouse"]["lit"])
    if spec.has_cuff_bands and not spec.has_rolled_sleeves:
        for vb in (0.105, 0.165):
            cb_m = 1.0 - smoothstep(0.009, 0.012, np.abs(v - vb))
            blend_rgb(sub, cb_m, pal["hardware"]["lit"])
            blend_rgb(sub, (1.0 - smoothstep(0.0015, 0.0035, np.abs(np.abs(v - vb) - 0.0105))) * 0.72, sl_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.0045, np.abs(v - cuff_v))) * 0.84, sl_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, v)) * 0.84, sl_pal["ink"])

    # Clean, smooth cel elbow creases (no jagged staircasing at 901 px vertical density!)
    paint_cel_fold(sub, u, v, (0.12, 0.54), (0.25, 0.51), (0.37, 0.48),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.22, ink_strength=0.42,
                   ink_rgb=sl_pal["ink"])
    paint_cel_fold(sub, u, v, (0.88, 0.54), (0.75, 0.51), (0.63, 0.48),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0018,
                   shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.22, ink_strength=0.42,
                   ink_rgb=sl_pal["ink"])
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=cuff_v, v_top=0.30, num_pleats=6, phase_offset=0.2,
        shadow_strength=0.34, highlight_strength=0.20, ink_rgb=sl_pal["ink"], ink_strength=0.36,
    )
    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=95.0, weave_freq_v=220.0, fleece_mottle=0.011, seed=29)

    # =========================================================================
    # 5. ZONE_APRON_SKIRT (287 x 573 px) & ZONE_APRON_BIB (287 x 328 px)
    # =========================================================================
    ap_pal = pal["accent"]
    for z_ap, is_skirt_z in ((ZONE_APRON_SKIRT, True), (ZONE_APRON_BIB, False)):
        sub, u, v = zone_slice(z_ap)
        sub[..., :3] = ap_pal["mid"]
        sub[..., 3] = 1.0
        blend_rgb(sub, (1.0 - smoothstep(0.12, 0.44, np.abs(u - 0.50))) * 0.42, ap_pal["lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.16, np.minimum(u, 1.0 - u))) * 0.42, ap_pal["shd"])

        if spec.cut == "StripedApron":
            stripe_freq = 14.0 if is_skirt_z else 10.0
            phase = (u * stripe_freq) % 1.0
            ps_m = 1.0 - smoothstep(0.13, 0.17, np.abs(phase - 0.50))
            blend_rgb(sub, ps_m, pal["trim"]["lit"])

        if is_skirt_z:
            border = np.maximum(
                1.0 - smoothstep(0.028, 0.035, v),
                1.0 - smoothstep(0.025, 0.033, np.minimum(u, 1.0 - u)),
            )
            blend_rgb(sub, border, pal["trim"]["mid"])
            d_pk = _sd_box(u, v, 0.50, 0.62, 0.27, 0.17)
            in_pk = 1.0 - smoothstep(-0.003, 0.005, d_pk)
            blend_rgb(sub, in_pk * 0.14, ap_pal["shd"])
            pk_lip = (1.0 - smoothstep(0.010, 0.016, np.abs(v - 0.78))) * (1.0 - smoothstep(0.25, 0.28, np.abs(u - 0.50)))
            blend_rgb(sub, pk_lip, pal["trim"]["mid"])
            blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(d_pk))) * 0.82, ap_pal["ink"])
            div_m = (1.0 - smoothstep(0.003, 0.008, np.abs(u - 0.50))) * in_pk
            blend_rgb(sub, div_m * 0.75, ap_pal["ink"])
            paint_cel_fold(sub, u, v, (0.28, 0.88), (0.25, 0.50), (0.22, 0.10),
                           shadow_width=0.040, highlight_width=0.028, ink_width=0.0040,
                           shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.26, ink_strength=0.42,
                           ink_rgb=ap_pal["ink"])
            paint_cel_fold(sub, u, v, (0.72, 0.88), (0.75, 0.50), (0.78, 0.10),
                           shadow_width=0.040, highlight_width=0.028, ink_width=0.0040,
                           shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.26, ink_strength=0.42,
                           ink_rgb=ap_pal["ink"])
        else:
            top_trim = 1.0 - smoothstep(0.055, 0.068, 1.0 - v)
            blend_rgb(sub, top_trim, pal["trim"]["mid"])
            blend_rgb(sub, (1.0 - smoothstep(0.005, 0.012, np.abs(v - 0.93))) * 0.80, ap_pal["ink"])
            for gx in (0.18, 0.82):
                dg = np.sqrt(((u - gx) / 0.032) ** 2 + ((v - 0.87) / 0.018) ** 2)
                blend_rgb(sub, 1.0 - smoothstep(0.75, 1.10, dg), pal["hardware"]["lit"])
        apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=95.0, weave_freq_v=160.0, fleece_mottle=0.014, seed=37)

    # =========================================================================
    # 6. ZONE_PELVIS (369 x 205 px) & ZONE_BOTTOM (369 x 696 px PORTRAIT!)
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
            st_h = 1.0 - smoothstep(SEC_STRIPE_HW - 0.003, SEC_STRIPE_HW + 0.003, np.abs(u - u_hip))
            blend_rgb(sub, st_h, pal["trim"]["mid"])
    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=120.0, weave_freq_v=75.0, fleece_mottle=0.015, seed=41)

    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = tr_pal["mid"]
    sub[..., 3] = 1.0
    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.80, 0.98, v))
    blend_rgb(sub, inner_leg * 0.55, tr_pal["shd"])
    front_hi = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.08, 0.90, v)
    back_hi = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.12, 0.86, v)
    blend_rgb(sub, np.maximum(front_hi * 0.52, back_hi * 0.30), tr_pal["lit"])
    if not spec.is_trades:
        crease_m = (1.0 - smoothstep(0.004, 0.012, np.abs(u - 0.75))) * smoothstep(0.08, 0.92, v)
        blend_rgb(sub, crease_m * 0.28, tr_pal["lit"])
    if spec.role == "security":
        st_l = 1.0 - smoothstep(SEC_STRIPE_HW - 0.003, SEC_STRIPE_HW + 0.003, np.abs(u - 0.50))
        blend_rgb(sub, st_l, pal["trim"]["mid"])
    elif spec.role == "mechanic":
        d_knee = _sd_box(u, v, 0.75, 0.49, 0.14, 0.085)
        blend_rgb(sub, (1.0 - smoothstep(-0.004, 0.006, d_knee)) * 0.48, tr_pal["shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.007, np.abs(d_knee))) * 0.80, tr_pal["ink"])
        # Crisp lower-leg reflective safety band at 696 px vertical resolution!
        r_leg = 1.0 - smoothstep(0.032, 0.036, np.abs(v - 0.18))
        r_leg_s = 1.0 - smoothstep(0.014, 0.017, np.abs(v - 0.18))
        blend_rgb(sub, r_leg, pal["accent"]["mid"])
        blend_rgb(sub, r_leg_s, pal["silver"]["lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.0018, 0.004, np.abs(np.abs(v - 0.18) - 0.034))) * 0.80, tr_pal["ink"])
    elif spec.role == "cleaner":
        hem_b = 1.0 - smoothstep(0.020, 0.024, np.abs(v - 0.09))
        blend_rgb(sub, hem_b, pal["accent"]["mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.0018, 0.004, np.abs(np.abs(v - 0.09) - 0.022))) * 0.78, tr_pal["ink"])

    paint_cel_fold(sub, u, v, (0.92, 0.54), (0.78, 0.50), (0.64, 0.47),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.26, ink_strength=0.44,
                   ink_rgb=tr_pal["ink"])
    paint_cel_fold(sub, u, v, (0.08, 0.52), (0.24, 0.48), (0.42, 0.50),
                   shadow_width=0.034, highlight_width=0.022, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.26, ink_strength=0.46,
                   ink_rgb=tr_pal["ink"])
    paint_cel_fold(sub, u, v, (0.12, 0.14), (0.50, 0.11), (0.90, 0.14),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.24, ink_strength=0.42,
                   ink_rgb=tr_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.minimum(u, 1.0 - u))) * 0.65, tr_pal["ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=115.0, weave_freq_v=210.0, fleece_mottle=0.015, seed=43)

    # =========================================================================
    # 7. ZONE_HAT_CROWN, ZONE_HAT_BRIM & Dedicated Crisp SUBZONE_HAT_EMBLEM (113 x 143 px!)
    # =========================================================================
    hat_pal = pal["hat"]
    sub, u, v = zone_slice(ZONE_HAT_CROWN)
    sub[..., :3] = hat_pal["mid"]
    sub[..., 3] = 1.0
    out_m = 1.0 - smoothstep(0.835, 0.850, v)
    blend_rgb(sub, smoothstep(0.32, 0.80, v) * out_m * 0.48, hat_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.25, v)) * out_m * 0.42, hat_pal["shd"])

    if spec.hat == "Peaked":
        in_band = (1.0 - smoothstep(0.31, 0.33, v)) * out_m
        blend_rgb(sub, in_band, (0.11, 0.13, 0.19))
        cord = (1.0 - smoothstep(0.012, 0.018, np.abs(v - 0.11))) * out_m * (1.0 - smoothstep(0.24, 0.29, np.abs(u - 0.50)))
        blend_rgb(sub, cord, pal["hardware"]["lit"])
        top_piping = (1.0 - smoothstep(0.009, 0.015, np.abs(v - 0.56))) * out_m
        blend_rgb(sub, top_piping, pal["hardware"]["mid"])
    elif spec.hat == "HardHat":
        hh_ref = (1.0 - smoothstep(0.020, 0.028, np.abs(v - 0.22))) * out_m
        blend_rgb(sub, hh_ref, pal["silver"]["lit"])
        ridge_hi = (1.0 - smoothstep(0.025, 0.060, np.abs(u - 0.50))) * smoothstep(0.26, 0.80, v) * out_m
        blend_rgb(sub, ridge_hi * 0.55, hat_pal["lit"])
    elif spec.hat == "Visor":
        top_tr = (1.0 - smoothstep(0.026, 0.040, np.abs(v - 0.72))) * out_m
        blend_rgb(sub, top_tr, pal["trim"]["lit"])
    else:
        for su in (0.167, 0.333, 0.500, 0.667, 0.833):
            seam_c = (1.0 - smoothstep(0.0025, 0.006, np.abs(u - su))) * out_m
            blend_rgb(sub, seam_c * 0.52, hat_pal["ink"])
        apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=110.0, weave_freq_v=90.0, fleece_mottle=0.010, seed=53)
    blend_rgb(sub, smoothstep(0.840, 0.855, v), pal["dark_lining"])

    sub, u, v = zone_slice(ZONE_HAT_BRIM)
    brim_pal = cel_ramp((0.08, 0.09, 0.14)) if spec.hat == "Peaked" else hat_pal
    sub[..., :3] = brim_pal["mid"]
    sub[..., 3] = 1.0
    out_b = 1.0 - smoothstep(0.78, 0.80, v)
    blend_rgb(sub, smoothstep(0.15, 0.65, v) * out_b * 0.42, brim_pal["lit"])
    st_b = (1.0 - smoothstep(0.010, 0.018, np.abs(v - 0.68))) * out_b
    blend_rgb(sub, st_b * 0.55, brim_pal["ink"])
    blend_rgb(sub, smoothstep(0.79, 0.81, v), pal["dark_lining"])

    # Dedicated high-res 3D Hat Emblem (113 x 143 px — crisp geometric transit crest, ZERO smear!)
    sub, u, v = zone_slice(SUBZONE_HAT_EMBLEM)
    em_metal = pal["hardware"] if spec.hat == "Peaked" else pal["silver"]
    sub[..., :3] = hat_pal["shd"]
    sub[..., 3] = 1.0
    d_outer = np.abs(u - 0.50) * 1.15 + np.abs(v - 0.50) * 0.95
    d_inner = np.abs(u - 0.50) * 1.15 + np.abs(v - 0.50) * 0.95
    blend_rgb(sub, 1.0 - smoothstep(0.41, 0.44, d_outer), em_metal["lit"])
    blend_rgb(sub, 1.0 - smoothstep(0.28, 0.31, d_inner), hat_pal["mid"])
    blend_rgb(sub, 1.0 - smoothstep(0.14, 0.17, d_inner), em_metal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.018, 0.032, np.abs(d_outer - 0.425))) * 0.85, em_metal["ink"])

    # =========================================================================
    # 8. ZONE_COLLAR (split SUBZONE_COLLAR / SUBZONE_LAPEL), ZONE_NECK_SKIN, INNER_SHIRT, SOCK
    # =========================================================================
    col_pal = pal["accent"] if spec.has_mark("CollarAndCuffs") else (pal["blouse"] if spec.is_vest else pal["jacket"])
    for sub_z, c_p in ((SUBZONE_COLLAR, col_pal), (SUBZONE_LAPEL, pal["jacket"])):
        sub, u, v = zone_slice(sub_z)
        sub[..., :3] = c_p["mid"]
        sub[..., 3] = 1.0
        out_c = 1.0 - smoothstep(0.80, 0.82, v)
        blend_rgb(sub, smoothstep(0.25, 0.75, v) * out_c * 0.42, c_p["lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.012, 0.022, v)) * out_c * 0.75, c_p["ink"])
        if spec.has_mark("Piping"):
            blend_rgb(sub, (1.0 - smoothstep(0.022, 0.036, np.abs(v - 0.06))) * out_c, pal["trim"]["lit"])
        blend_rgb(sub, smoothstep(0.81, 0.83, v), c_p["shd"])
        apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=45.0, weave_freq_v=90.0, fleece_mottle=0.010, seed=59)

    sub, u, v = zone_slice(ZONE_NECK_SKIN)
    sub[..., :3] = skin_base
    sub[..., 3] = 1.0
    # Smooth under-chin front shadow + subtle nape tone matching anime_face.py rear head base
    chin_shd = smoothstep(0.66, 0.96, v) * (1.0 - smoothstep(0.10, 0.30, np.abs(u - 0.50)))
    nape_shd = smoothstep(0.55, 0.96, v) * (1.0 - smoothstep(0.16, 0.36, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, chin_shd * 0.60, skin_chin_shd)
    blend_rgb(sub, nape_shd * 0.48, skin_nape_shd)

    sub, u, v = zone_slice(ZONE_INNER_SHIRT)
    sub[..., :3] = pal["blouse"]["mid"]
    sub[..., 3] = 1.0
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=60.0, weave_freq_v=80.0, fleece_mottle=0.008, seed=61)

    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = tr_pal["shd"]
    sub[..., 3] = 1.0
    sk_wave = np.cos(u * 18.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.20, -0.85, sk_wave) * 0.30, tr_pal["ink"])

    # =========================================================================
    # 9. ZONE_SHOE (Phase 3 Sculpted Footwear UV-Aligned), ZONE_BELT (+ SUBZONE_BUCKLE), ZONE_GLOVE, ZONE_GEAR
    # =========================================================================
    sh_pal = pal["shoe_upper"]
    shoe_style = staff_shoe_style(spec)
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = sh_pal["mid"]
    sub[..., 3] = 1.0
    hw_lit = pal["hardware"]["lit"]
    hw_shd = pal["hardware"]["shd"]

    if shoe_style == "work_boot":
        # Rugged safety lace ankle boot (mechanic): chunky lug outsole (v < 0.25), welt stitch,
        # molded rubber toe bumper (v 0.26..0.40), oiled work-leather vamp, gusseted tongue +
        # crisp brass eyelet swatch tucked in hidden inner corner (0.05, 0.985) so Eyestay stays spotless!
        sole_v = 0.25
        blend_rgb(sub, 1.0 - smoothstep(sole_v - 0.008, sole_v + 0.006, v), pal["shoe_sole"])
        lug_t = (1.0 - smoothstep(0.09, 0.13, v)) * (0.5 + 0.5 * np.cos(u * 24.0 * math.pi * 2.0))
        blend_rgb(sub, lug_t * 0.55, (0.06, 0.065, 0.08))
        # Stitched Goodyear work welt rim
        welt_d = (np.sin(u * 40.0 * math.pi * 2.0) > 0.0).astype(np.float32)
        blend_rgb(sub, (1.0 - smoothstep(0.007, 0.016, np.abs(v - 0.255))) * 0.88, sh_pal["ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.262))) * welt_d * 0.65, hw_lit)
        # Subtle curved quarter stitch seams on both flanks
        in_up = smoothstep(0.27, 0.30, v) * (1.0 - smoothstep(0.76, 0.80, v))
        dq_r = _sd_segment(u, v, 0.20, 0.30, 0.34, 0.60)
        dq_l = _sd_segment(u, v, 0.80, 0.30, 0.66, 0.60)
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.009, np.minimum(dq_r, dq_l))) * in_up * 0.65, sh_pal["ink"])
        # Molded toe bumper subtle matte darkness + vamp highlight
        in_bumper = (1.0 - smoothstep(0.18, 0.22, np.abs(u - 0.50))) * smoothstep(0.255, 0.275, v) * (1.0 - smoothstep(0.38, 0.41, v))
        blend_rgb(sub, in_bumper * 0.42, sh_pal["shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.08, 0.26, np.abs(u - 0.50))) * smoothstep(0.38, 0.62, v) * (1.0 - smoothstep(0.62, 0.82, v)) * 0.52, sh_pal["lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.08, 0.22, np.minimum(u, 1.0 - u))) * 0.45, sh_pal["shd"])
        # Gusseted dark tongue strip (u ~ 0.50, v > 0.46) — 3D laces sample (0.50, 0.66) cleanly!
        tongue = (1.0 - smoothstep(0.075, 0.095, np.abs(u - 0.50))) * smoothstep(0.46, 0.50, v)
        blend_rgb(sub, tongue * 0.55, sh_pal["shd"])
        # Rolled dark padded collar cuff (v in [0.85..0.96]) + dark interior lining (>0.96)
        in_pcol = smoothstep(0.84, 0.86, v) * (1.0 - smoothstep(0.955, 0.97, v)) * (1.0 - tongue * 0.70)
        blend_rgb(sub, in_pcol * 0.72, sh_pal["shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.005, 0.012, np.abs(v - 0.85))) * (1.0 - tongue * 0.70) * 0.75, sh_pal["ink"])
        blend_rgb(sub, smoothstep(0.962, 0.978, v) * 0.85, sh_pal["ink"])
        # Dedicated hidden inner-corner swatches for 3D brass eyelets (0.05, 0.985) & 3D laces (0.95, 0.985)
        d_eye_sw = _sd_box(u, v, 0.05, 0.985, 0.032, 0.012)
        blend_rgb(sub, 1.0 - smoothstep(-0.002, 0.004, d_eye_sw), hw_lit)
        d_lace_sw = _sd_box(u, v, 0.95, 0.985, 0.038, 0.012)
        blend_rgb(sub, 1.0 - smoothstep(-0.002, 0.004, d_lace_sw), pal["leather"]["shd"])
        apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=68.0, weave_freq_v=68.0, fleece_mottle=0.012, seed=73)
    elif shoe_style == "service_boot":
        # Sleek tactical/service lace patrol boot (security): matte lug sole (v < 0.25), crisp welt,
        # polished toe dome highlight, quarter panel seam, clean dark laces & gunmetal eyelets.
        sole_v = 0.25
        blend_rgb(sub, 1.0 - smoothstep(sole_v - 0.008, sole_v + 0.006, v), pal["shoe_sole"])
        lug_t = (1.0 - smoothstep(0.09, 0.13, v)) * (0.5 + 0.5 * np.cos(u * 24.0 * math.pi * 2.0))
        blend_rgb(sub, lug_t * 0.45, (0.05, 0.055, 0.07))
        blend_rgb(sub, (1.0 - smoothstep(0.007, 0.015, np.abs(v - 0.255))) * 0.85, sh_pal["ink"])
        # Polished service toe highlight + subtle toe-cap seam
        toe_hi = (1.0 - smoothstep(0.07, 0.22, np.abs(u - 0.50))) * smoothstep(0.28, 0.52, v) * (1.0 - smoothstep(0.52, 0.70, v))
        blend_rgb(sub, toe_hi * 0.65, sh_pal["lit"])
        cap_s = (1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.43))) * (1.0 - smoothstep(0.16, 0.23, np.abs(u - 0.50)))
        blend_rgb(sub, cap_s * 0.65, sh_pal["ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.08, 0.22, np.minimum(u, 1.0 - u))) * 0.48, sh_pal["shd"])
        tongue = (1.0 - smoothstep(0.075, 0.095, np.abs(u - 0.50))) * smoothstep(0.46, 0.50, v)
        blend_rgb(sub, tongue * 0.50, sh_pal["shd"])
        blend_rgb(sub, smoothstep(0.962, 0.978, v) * 0.82, sh_pal["ink"])
        # Dedicated hidden inner-corner swatches for 3D gunmetal eyelets (0.05, 0.985) & dark laces (0.95, 0.985)
        d_eye_sw = _sd_box(u, v, 0.05, 0.985, 0.032, 0.012)
        blend_rgb(sub, 1.0 - smoothstep(-0.002, 0.004, d_eye_sw), pal["silver"]["mid"])
        d_lace_sw = _sd_box(u, v, 0.95, 0.985, 0.038, 0.012)
        blend_rgb(sub, 1.0 - smoothstep(-0.002, 0.004, d_lace_sw), sh_pal["ink"])
    elif shoe_style == "chelsea":
        # Non-slip waterproof Chelsea work boot (cleaner): lugged platform sole (v < 0.27),
        # polished wipe-clean vamp, ribbed elastic side gores strictly inside 3D U-shaped GoreRim,
        # and subtle accent rear pull-tab (u < 0.06 or u > 0.94, v > 0.76).
        sole_v = 0.27
        blend_rgb(sub, 1.0 - smoothstep(sole_v - 0.008, sole_v + 0.006, v), pal["shoe_sole"])
        lug_t = (1.0 - smoothstep(0.09, 0.13, v)) * (0.5 + 0.5 * np.cos(u * 24.0 * math.pi * 2.0))
        blend_rgb(sub, lug_t * 0.48, (0.05, 0.055, 0.07))
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.275))) * 0.88, sh_pal["ink"])
        toe_hi = (1.0 - smoothstep(0.08, 0.26, np.abs(u - 0.50))) * smoothstep(0.30, 0.68, v) * (1.0 - smoothstep(0.68, 0.84, v))
        blend_rgb(sub, toe_hi * 0.62, sh_pal["lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.08, 0.22, np.minimum(u, 1.0 - u))) * 0.44, sh_pal["shd"])
        # Signature ribbed dark elastic Chelsea side gores strictly inside 3D U-shaped GoreRim (u ~ 0.25 / 0.75)
        gore_base = (sh_pal["shd"][0] * 0.66, sh_pal["shd"][1] * 0.66, sh_pal["shd"][2] * 0.70)
        gore_rib_lit = (min(1.0, gore_base[0] + 0.10), min(1.0, gore_base[1] + 0.10), min(1.0, gore_base[2] + 0.11))
        for side_u in (0.25, 0.75):
            gm = (1.0 - smoothstep(0.040, 0.054, np.abs(u - side_u))) * smoothstep(0.50, 0.54, v) * (1.0 - smoothstep(0.91, 0.94, v))
            blend_rgb(sub, gm, gore_base)
            gr = np.cos((u - side_u) * 125.0 * math.pi * 2.0)
            blend_rgb(sub, gm * smoothstep(0.20, 0.80, gr) * 0.34, gore_rib_lit)
        pull_m = (1.0 - smoothstep(0.042, 0.062, np.minimum(u, 1.0 - u))) * smoothstep(0.76, 0.80, v)
        blend_rgb(sub, pull_m, pal["accent"]["shd"])
        # Crisp thin top leather rim (without dark collar band bleed)
        blend_rgb(sub, smoothstep(0.955, 0.972, v) * 0.82, sh_pal["ink"])
    else:
        # Formal Goodyear-welt Derby dress shoe (driver, office, ticketing, store):
        # stacked dark leather sole (v < 0.24), stitched welt overhang (v = 0.245..0.265),
        # polished calfskin toe sheen, U-shaped moc-toe apron seam, shaded tongue + 3 fine lace bars!
        sole_v = 0.25
        blend_rgb(sub, 1.0 - smoothstep(sole_v - 0.010, sole_v + 0.004, v), pal["shoe_sole"])
        welt_rgb = (
            min(1.0, sh_pal["shd"][0] * 1.12 + 0.04),
            min(1.0, sh_pal["shd"][1] * 1.05 + 0.02),
            min(1.0, sh_pal["shd"][2] * 0.96 + 0.01),
        )
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.020, np.abs(v - 0.250))) * 0.85, welt_rgb)
        blend_rgb(sub, (1.0 - smoothstep(0.006, 0.013, np.abs(v - 0.266))) * 0.72, sh_pal["ink"])
        # Subtle stacked block-heel separation line at rear sole
        heel_sep = (1.0 - smoothstep(0.005, 0.012, np.abs(v - 0.14))) * (1.0 - smoothstep(0.18, 0.25, np.minimum(u, 1.0 - u)))
        blend_rgb(sub, heel_sep * 0.55, sh_pal["ink"])
        # Polished calfskin vamp specular highlight + heel counter shading
        toe_hi = (1.0 - smoothstep(0.08, 0.28, np.abs(u - 0.50))) * smoothstep(0.28, 0.66, v) * (1.0 - smoothstep(0.66, 0.84, v))
        blend_rgb(sub, toe_hi * 0.64, sh_pal["lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.08, 0.22, np.minimum(u, 1.0 - u))) * 0.48, sh_pal["shd"])
        # Clean U-shaped moc-toe / Oxford vamp seam (exact casual-shirt.py recipe!)
        u_rel = (u - 0.50) / 0.22
        v_apron = 0.52 - 0.13 * np.clip(1.0 - u_rel * u_rel, 0.0, 1.0)
        apron_m = (1.0 - smoothstep(0.005, 0.012, np.abs(v - v_apron))) * (1.0 - smoothstep(0.20, 0.23, np.abs(u - 0.50)))
        blend_rgb(sub, apron_m * 0.72, sh_pal["ink"])
        # Subtle shaded Derby tongue & 3 fine crisp horizontal dress lace bars (NO stray mid-vamp dot!)
        tongue = (1.0 - smoothstep(0.075, 0.095, np.abs(u - 0.50))) * smoothstep(0.56, 0.60, v)
        blend_rgb(sub, tongue * 0.48, sh_pal["shd"])
        for lv in (0.64, 0.73, 0.82):
            dl = _sd_segment(u, v, 0.43, lv, 0.57, lv)
            blend_rgb(sub, (1.0 - smoothstep(0.007, 0.014, dl)) * tongue, sh_pal["ink"])
        # Crisp thin collar edge shading
        collar = smoothstep(0.90, 0.94, v) * (1.0 - tongue * 0.65)
        blend_rgb(sub, collar * 0.65, sh_pal["shd"])
        blend_rgb(sub, smoothstep(0.955, 0.975, v) * 0.82, sh_pal["ink"])

    # Belt strap (clean stitched leather/twill — buckle is a dedicated crisp 3D mesh!)
    belt_pal = pal["trousers"] if spec.is_trades else pal["leather"]
    sub, u, v = zone_slice(SUBZONE_BELT_STRAP)
    sub[..., :3] = belt_pal["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.18, 0.38, np.abs(v - 0.50))) * 0.25, belt_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.11, np.minimum(v, 1.0 - v))) * 0.72, belt_pal["ink"])
    # Subtle top & bottom topstitch lines
    for sv in (0.18, 0.82):
        blend_rgb(sub, (1.0 - smoothstep(0.018, 0.036, np.abs(v - sv))) * 0.38, belt_pal["lit"])

    # Dedicated crisp 3D metallic DutyBuckle (82 x 90 px!)
    sub, u, v = zone_slice(SUBZONE_BUCKLE)
    sub[..., :3] = belt_pal["shd"]
    sub[..., 3] = 1.0
    d_fr = _sd_box(u, v, 0.50, 0.50, 0.44, 0.40)
    d_in = _sd_box(u, v, 0.50, 0.50, 0.28, 0.22)
    in_frame = (1.0 - smoothstep(-0.015, 0.015, d_fr)) * smoothstep(-0.015, 0.015, d_in)
    blend_rgb(sub, in_frame, pal["hardware"]["mid"])
    # Diagonal brushed metallic sheen across buckle frame
    sheen_b = (1.0 - smoothstep(0.08, 0.28, np.abs((u - v) + 0.12))) * in_frame
    blend_rgb(sub, sheen_b * 0.70, pal["hardware"]["lit"])
    # Crisp center buckle prong bar
    d_prong = _sd_box(u, v, 0.36, 0.50, 0.14, 0.045)
    blend_rgb(sub, 1.0 - smoothstep(-0.012, 0.012, d_prong), pal["hardware"]["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.028, np.abs(d_fr))) * 0.85, pal["hardware"]["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.028, np.abs(d_in))) * 0.80, pal["hardware"]["ink"])

    sub, u, v = zone_slice(SUBZONE_BELT_RADIO)
    sub[..., :3] = pal["leather"]["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.16, np.minimum(u, 1.0 - u))) * 0.45, pal["leather"]["shd"])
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

    gl_pal = pal["accent"]
    sub, u, v = zone_slice(ZONE_GLOVE)
    sub[..., :3] = gl_pal["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.35, np.abs(u - 0.50))) * 0.38, gl_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.20, np.minimum(u, 1.0 - u))) * 0.42, gl_pal["shd"])
    in_gcuff = smoothstep(0.70, 0.74, v)
    blend_rgb(sub, in_gcuff, pal["trim"]["mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.024, np.abs(v - 0.72))) * 0.80, gl_pal["ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=80.0, weave_freq_v=80.0, fleece_mottle=0.010, seed=67)

    ep_pal = pal["trousers"] if spec.is_blazer else pal["accent"]
    sub, u, v = zone_slice(SUBZONE_EPAULETTE)
    sub[..., :3] = ep_pal["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.12, np.minimum(v, 1.0 - v))) * 0.55, ep_pal["ink"])
    for ru in (0.64, 0.74, 0.84):
        rb = 1.0 - smoothstep(0.018, 0.026, np.abs(u - ru))
        blend_rgb(sub, rb, pal["hardware"]["lit"])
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
    blend_rgb(sub, 1.0 - smoothstep(0.20, 0.25, np.abs(u - 0.50)), pal["silver"]["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.10, np.minimum(u, 1.0 - u))) * 0.60, pal["accent"]["ink"])

    sub, u, v = zone_slice(SUBZONE_ARMBAND)
    sub[..., :3] = pal["accent"]["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.14, np.minimum(v, 1.0 - v))) * 0.65, pal["accent"]["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.12, np.abs(v - 0.50))) * 0.75, pal["trim"]["lit"])

    if custom_atlas_hook is not None:
        custom_atlas_hook(canvas=canvas, zone_slice=zone_slice, pal=pal, spec=spec, is_male=is_male)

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
# Layer 0: Unbroken BaseSkin (Seamless Rolled-Sleeve Arms + 28-Bone Hands/Gloves) & NeckSkin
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
    """Copy MannequinBody keeping unbroken continuous arm skin on rolled sleeves & 28-bone hands.

    On `has_rolled_sleeves=True`, MannequinBody's `tee-shorts` bare skin starts ~3.2-3.8 cm
    ABOVE the rolled short sleeve cuff (`z_cuff + 0.026*s`), so keeping LeftArm/RightArm +
    LeftForearm/RightForearm + LeftWrist/RightWrist + fingers below `z_cuff + 0.026*s` yields
    ONE 100% seamless watertight skin mesh from inside the cuff to the fingertips (zero separate
    bridge tube, zero color seam, zero step!).
    """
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
    # For rolled sleeves, keep unbroken arm+elbow+forearm skin tucked +2.6 cm deep inside cuff!
    # (Safely below MannequinBody's tee-shorts sleeve hem at 1.14m woman / 1.24m man.)
    z_arm_keep = (z_sleeve_cuff_l + 0.026 * s) if spec.has_rolled_sleeves else (p_wr_l.z + 0.028 * s)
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
        if dom in ("Hips", "Chest", "LeftThigh", "RightThigh", "LeftLeg", "RightLeg", "LeftFoot", "RightFoot"):
            to_del.append(f)
        elif dom in ("LeftArm", "RightArm"):
            if not spec.has_rolled_sleeves or c.z > z_arm_keep:
                to_del.append(f)
        elif dom in ("LeftForearm", "RightForearm"):
            if c.z > z_arm_keep:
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
                along = (c - p_wr).dot(arm_dir)
                if dom in HAND_BONE_NAMES or (dom in ("LeftForearm", "RightForearm") and along > -0.036 * s):
                    for loop in f.loops:
                        v_co = loop.vert.co
                        a_v = (v_co - p_wr).dot(arm_dir)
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
            (1.00, -0.034 * s, 0.0230 * s * k_m),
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
        (sh_z - 0.055 * s, 0.058 * s, -0.054 * s, 0.052 * s, 0.00),
        (neck_z - 0.020 * s, 0.048 * s, -0.044 * s, 0.044 * s, 0.22),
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
# Layer 1: Welded Trousers (Smooth Closed Waistband Lip!) + Phase 3 Sculpted Footwear
# -----------------------------------------------------------------------------

def staff_shoe_style(spec: StaffUniformSpec) -> str:
    """Return canonical Phase 3 sculpted footwear style for a staff uniform spec.

      - `work_boot`:    Lugged safety lace ankle boot w/ toe bumper & padded collar (`mechanic`)
      - `service_boot`: Sleek lugged tactical/service lace patrol boot (`security`)
      - `chelsea`:      Non-slip lugged waterproof Chelsea work boot (`cleaner`)
      - `derby`:        Polished Goodyear-welt Derby dress shoe (`driver`, `office`, `ticketing`, `store`)
    """
    if spec.role == "mechanic":
        return "work_boot"
    if spec.role == "security":
        return "service_boot"
    if spec.role == "cleaner":
        return "chelsea"
    return "derby"


def _staff_boot_params(style: str, is_male: bool) -> tuple[float, float]:
    """Return `(k_sh, shaft_top_z)` proportionally scaled to slim anime legs (zero oversized look!)."""
    if style == "work_boot":
        return (0.95 if is_male else 0.90), 0.128
    if style == "service_boot":
        return (0.96 if is_male else 0.90), 0.124
    if style == "chelsea":
        return (0.95 if is_male else 0.90), 0.124
    return (0.92 if is_male else 0.86), 0.088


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
    """Build ONE continuous welded bifurcated trouser mesh with smooth level waistband top lip
    and Phase 3 lockstep ankle weights (`make_ankle_weight_fn`) clearing sculpted footwear cleanly."""
    s = body.s
    p_th_l = bone_pos(arm, "LeftThigh")
    p_kn_l = bone_pos(arm, "LeftLeg")
    p_ft_l = bone_pos(arm, "LeftFoot")
    hips_z = body.hips_z
    shoe_style = staff_shoe_style(spec)
    k_sh, shaft_top_z = _staff_boot_params(shoe_style, is_male)
    is_boot_tuck = shoe_style in ("work_boot", "service_boot", "chelsea")

    z_crotch = p_th_l.z - 0.088 * s
    z_waist_top = hips_z + 0.022 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    trades_pad = 0.0025 * s if spec.is_trades else 0.0
    top_leg_ease_x = 0.008 * s + trades_pad
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    # Smooth anatomical pelvis curving seamlessly from narrow waist -> hips -> outer thigh join!
    # At waist (`iv >= 3`), use sleek tailored trouser ease matching tucked TopWhole (+1.0 mm)
    # with ZERO artificial `x_outer_top_leg` shelf; only blend smoothly to outer thigh at `iv = 0, 1`!
    pelv_rings = []
    pelv_vs = [0.00, 0.22, 0.45, 0.66, 0.80, 0.94, 1.00]
    pelv_specs = [
        (z_crotch,                              0.0,       0.0080 * s, 0.0070 * s, 0.0115 * s),
        (z_crotch + (hips_z - z_crotch) * 0.34, 0.0,       0.0075 * s, 0.0068 * s, 0.0108 * s),
        (z_crotch + (hips_z - z_crotch) * 0.68, 0.0,       0.0068 * s, 0.0065 * s, 0.0095 * s),
        (hips_z - 0.016 * s,                    0.0,       0.0062 * s, 0.0064 * s, 0.0086 * s),
        (hips_z + 0.004 * s,                    0.0,       0.0060 * s, 0.0063 * s, 0.0083 * s),
        (z_waist_top,                           0.0,       0.0058 * s, 0.0062 * s, 0.0080 * s), # crisp waist top rim!
        (z_waist_top - 0.002 * s,               0.005 * s, 0.0058 * s, 0.0062 * s, 0.0080 * s), # inward waistband lip!
    ]
    n_pw = 24
    for iv, (z, inset, ex_p, ef_p, eb_p) in enumerate(pelv_specs):
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=ex_p + trades_pad - inset,
            ease_front=ef_p + trades_pad - inset,
            ease_back=eb_p + trades_pad - inset,
            waist_fill=0.03,
        )
        if iv == 0:
            rx = max(rx, x_outer_top_leg)
        elif iv == 1:
            # Gentle tangential transition from outer thigh into anatomical hip curve (never a square hip shelf!)
            rx = max(rx, 0.62 * x_outer_top_leg + 0.38 * rx)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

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

        if is_boot_tuck:
            # Layering: Pants -> Boot (trouser tucks smoothly strictly INSIDE sleek boot shaft,
            # hugging the collar snugly with zero gap so mechanic v=0.18 & cleaner v=0.090 bands shine!)
            z_btop = shaft_top_z * k_sh * s
            tuck_ease = 0.0014 * s if is_male else 0.0018 * s
            tr_levels = [
                ((shaft_top_z - 0.032) * k_sh * s, tuck_ease,               tuck_ease,               tuck_ease,               0.000),
                ((shaft_top_z - 0.013) * k_sh * s, tuck_ease + 0.0004 * s,  tuck_ease + 0.0004 * s,  tuck_ease + 0.0004 * s,  0.026),
                (z_btop + 0.003 * s,               0.0042 * s,              0.0035 * s,              0.0042 * s,              0.052),
                (z_btop + 0.020 * s,               0.0110 * s + trades_pad, 0.0095 * s + trades_pad, 0.0120 * s + trades_pad, 0.088),
                (z_btop + 0.056 * s,               0.0145 * s + trades_pad, 0.0120 * s + trades_pad, 0.0165 * s + trades_pad, 0.155),
                (p_kn.lerp(p_ft, 0.45).z,          0.014 * s + trades_pad,  0.010 * s + trades_pad,  0.016 * s + trades_pad,  0.295),
                (p_kn.z - 0.032 * s,               0.013 * s + trades_pad,  0.009 * s + trades_pad,  0.016 * s + trades_pad,  0.425),
                (p_kn.z + 0.004 * s,               0.014 * s + trades_pad,  0.009 * s + trades_pad,  0.017 * s + trades_pad,  0.485),
                (p_kn.z + 0.048 * s,               0.012 * s + trades_pad,  0.008 * s + trades_pad,  0.016 * s + trades_pad,  0.550),
                (p_th.lerp(p_kn, 0.58).z,          0.010 * s + trades_pad,  0.007 * s + trades_pad,  0.015 * s + trades_pad,  0.670),
                (p_th.lerp(p_kn, 0.36).z,          0.009 * s + trades_pad,  0.006 * s + trades_pad,  0.014 * s + trades_pad,  0.800),
                (z_crotch - 0.056 * s,             0.008 * s + trades_pad,  0.0055 * s + trades_pad, 0.014 * s + trades_pad,  0.885),
                (z_crotch - 0.036 * s,             0.008 * s + trades_pad,  0.0052 * s + trades_pad, 0.013 * s + trades_pad,  0.930),
                (z_crotch - 0.018 * s,             0.008 * s + trades_pad,  0.0050 * s + trades_pad, 0.013 * s + trades_pad,  0.968),
            ]
        else:
            # Tailored dress trousers over sleek Derby shoes: crisp hem drops right down to kiss
            # just +2.6 mm above the Derby front collar (`0.088 * k_sh * s`), framing the shoe
            # seamlessly with ZERO floating gap and ZERO BVH overlap over the anatomical instep sock!
            z_derby_top = 0.088 * k_sh * s
            z_hem_lo = z_derby_top + 0.0026 * s
            tr_levels = [
                (z_hem_lo,                0.0040 * s, 0.0040 * s, 0.0040 * s, 0.000),  # inner hem lip (OutlineTaper=1.0)
                (z_hem_lo + 0.002 * s,    0.0140 * s, 0.0145 * s, 0.0145 * s, 0.022),  # tailored hem kissing Derby collar!
                (z_hem_lo + 0.036 * s,    0.0145 * s, 0.0135 * s, 0.0155 * s, 0.075),
                (p_ft.z + 0.115 * s,      0.0150 * s, 0.0120 * s, 0.0170 * s, 0.165),
                (p_kn.lerp(p_ft, 0.45).z, 0.0140 * s, 0.0100 * s, 0.0160 * s, 0.295),
                (p_kn.z - 0.032 * s,      0.0130 * s, 0.0090 * s, 0.0160 * s, 0.425),
                (p_kn.z + 0.004 * s,      0.0140 * s, 0.0090 * s, 0.0170 * s, 0.485),
                (p_kn.z + 0.048 * s,      0.0120 * s, 0.0080 * s, 0.0160 * s, 0.550),
                (p_th.lerp(p_kn, 0.58).z, 0.0100 * s, 0.0070 * s, 0.0150 * s, 0.670),
                (p_th.lerp(p_kn, 0.36).z, 0.0090 * s, 0.0060 * s, 0.0140 * s, 0.800),
                (z_crotch - 0.056 * s,    0.0080 * s, 0.0055 * s, 0.0140 * s, 0.885),
                (z_crotch - 0.036 * s,    0.0080 * s, 0.0052 * s, 0.0130 * s, 0.930),
                (z_crotch - 0.018 * s,    0.0080 * s, 0.0050 * s, 0.0130 * s, 0.968),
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

    ankle_fns = {
        side: make_ankle_weight_fn(side, leg_bones_by_side[side][2].z, s)
        for side in ("Left", "Right")
    }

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
        if co.z > pft.z + 0.056 * s:
            return {f"{side_n}Leg": 1.0}
        return ankle_fns[side_n](co)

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
    # Suppress outline on the inward waistband lip return (v >= 0.95 in ZONE_PELVIS)
    # AND on the Derby inward trouser hem return lip (v <= 0.015 in ZONE_BOTTOM)
    uv0_b = bottoms_obj.data.uv_layers.get("UVMap")
    uv1_b = bottoms_obj.data.uv_layers.get("OutlineTaper")
    if uv0_b is not None and uv1_b is not None:
        (pu0, pu1), (pv0, pv1) = ZONE_PELVIS
        u_p_min, u_p_max = 0.5 + 0.5 * pu0, 0.5 + 0.5 * pu1
        v_p_cut = pv0 + (pv1 - pv0) * (0.008 + 0.984 * 0.945)
        (bu0, bu1), (bv0, bv1) = ZONE_BOTTOM
        u_b_min, u_b_max = 0.5 + 0.5 * bu0, 0.5 + 0.5 * bu1
        v_b_cut = bv0 + (bv1 - bv0) * (0.008 + 0.984 * 0.015)
        for poly in bottoms_obj.data.polygons:
            us_p = [uv0_b.data[li].uv.x for li in poly.loop_indices]
            vs_p = [uv0_b.data[li].uv.y for li in poly.loop_indices]
            if min(us_p) >= u_p_min - 1e-4 and max(us_p) <= u_p_max + 1e-4 and max(vs_p) >= v_p_cut:
                for li in poly.loop_indices:
                    uv1_b.data[li].uv = (1.0, 0.0)
            elif not is_boot_tuck and min(us_p) >= u_b_min - 1e-4 and max(us_p) <= u_b_max + 1e-4 and min(vs_p) <= v_b_cut:
                for li in poly.loop_indices:
                    uv1_b.data[li].uv = (1.0, 0.0)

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
    """Build Phase 3 sculpted 3D footwear from `anime_footwear.py` with lockstep `make_ankle_weight_fn`!

      - `mechanic` -> lugged safety lace ankle work boots (toe bumper + padded collar + brass eyelets)
      - `security` -> sleek lugged tactical/service lace patrol boots
      - `cleaner`  -> non-slip lugged waterproof Chelsea work boots (ribbed elastic side gores + pull-tab)
      - `driver` / `office` / `ticketing` / `store` -> polished Goodyear-welt Derby dress shoes + dark dress socks
    """
    s = body.s
    objs: list[bpy.types.Object] = []
    shoe_style = staff_shoe_style(spec)
    k_sh, shaft_top_z = _staff_boot_params(shoe_style, is_male)

    for side in ("Left", "Right"):
        p_ft = bone_pos(arm, f"{side}Foot")
        p_kn = bone_pos(arm, f"{side}Leg")
        w_ankle_shared = make_ankle_weight_fn(side, p_ft.z, s)

        if shoe_style == "work_boot":
            objs.extend(
                build_lace_ankle_boot(
                    f"{stem}_Shoe_{side}",
                    side,
                    p_ft,
                    s,
                    ZONE_SHOE,
                    outfit_col,
                    mat,
                    bone_names,
                    w_ankle_shared,
                    k_sh=k_sh,
                    shaft_top_z=shaft_top_z,
                    lug_depth=0.0042,
                    add_bow=False,
                    add_toe_bumper=True,
                    padded_collar=True,
                    lace_uv=(0.95, 0.985),
                    eyelet_uv=(0.05, 0.985),
                    collar_v_range=(0.85, 0.96),
                    p_kn=p_kn,
                )
            )
        elif shoe_style == "service_boot":
            objs.extend(
                build_lace_ankle_boot(
                    f"{stem}_Shoe_{side}",
                    side,
                    p_ft,
                    s,
                    ZONE_SHOE,
                    outfit_col,
                    mat,
                    bone_names,
                    w_ankle_shared,
                    k_sh=k_sh,
                    shaft_top_z=shaft_top_z,
                    lug_depth=0.0032,
                    add_bow=False,
                    add_toe_bumper=False,
                    padded_collar=False,
                    lace_uv=(0.95, 0.985),
                    eyelet_uv=(0.05, 0.985),
                    p_kn=p_kn,
                )
            )
        elif shoe_style == "chelsea":
            objs.extend(
                build_chelsea_boot(
                    f"{stem}_Shoe_{side}",
                    side,
                    p_ft,
                    s,
                    ZONE_SHOE,
                    outfit_col,
                    mat,
                    bone_names,
                    w_ankle_shared,
                    k_sh=k_sh,
                    shaft_top_z=shaft_top_z,
                    p_kn=p_kn,
                )
            )
        else:
            # Anatomical dark dress sock bridge: flares gently along the foot instep strictly INSIDE
            # the Derby collar opening (filling the cavity behind the Derby tongue so ZERO dark/sky
            # gap appears!), then rises smoothly into the tailored trouser hem with 0 BVH overlap!
            z_sock_bot = 0.036 * k_sh * s
            z_sock_top = 0.088 * k_sh * s + 0.048 * s
            sock_rings = []
            for iv in range(8):
                f = iv / 7.0
                z_s = z_sock_bot + (z_sock_top - z_sock_bot) * f
                pt_shin = p_ft.lerp(p_kn, _clamp01((z_s - p_ft.z) / max(0.05, p_kn.z - p_ft.z)))
                blend_c = _sstep(0.072 * k_sh * s, 0.112 * k_sh * s, z_s)
                pt_x = p_ft.x + (pt_shin.x - p_ft.x) * blend_c
                pt_y = p_ft.y + (pt_shin.y - p_ft.y) * blend_c
                yf_l, yb_l, rx_l = body.leg_bounds(z_s)
                # Gently fill the Derby instep opening (front -Y) below the collar while staying
                # strictly inboard of Derby inner arch waist (rx_in ~ 0.035*k_sh*s, ry_f_in ~ 0.056*k_sh*s)
                in_shoe = 1.0 - _sstep(0.058 * k_sh * s, 0.084 * k_sh * s, z_s)
                instep_t = 1.0 - _sstep(0.046 * k_sh * s, 0.074 * k_sh * s, z_s)
                rx_in = 0.0318 * k_sh * s
                yb_in = 0.0360 * k_sh * s
                yf_in = -0.046 * k_sh * s
                rx_ankle = rx_l + 0.0008 * s
                yb_ankle = yb_l + 0.0008 * s
                yf_ankle = yf_l - 0.0008 * s
                rx_s = rx_ankle * (1.0 - in_shoe) + min(rx_ankle, rx_in) * in_shoe
                yb_s = yb_ankle * (1.0 - in_shoe) + min(yb_ankle, yb_in) * in_shoe
                yf_s = yf_ankle * (1.0 - instep_t) + min(yf_ankle, yf_in) * instep_t
                yc = 0.5 * (yf_s + yb_s)
                ry_h = 0.5 * (yb_s - yf_s)
                sock_rings.append([
                    Vector((
                        pt_x + math.sin(-math.pi + 2.0 * math.pi * iu / 18.0) * rx_s,
                        pt_y + yc - math.cos(-math.pi + 2.0 * math.pi * iu / 18.0) * ry_h,
                        z_s,
                    ))
                    for iu in range(18)
                ])
            objs.append(
                build_loft_mesh(
                    f"{stem}_Sock_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
                    bone_names, w_ankle_shared, closed_u=True, taper_val=0.28,
                    cap_bottom=True,
                )
            )
            objs.extend(
                build_derby_loafer(
                    f"{stem}_Shoe_{side}",
                    side,
                    p_ft,
                    s,
                    ZONE_SHOE,
                    outfit_col,
                    mat,
                    bone_names,
                    w_ankle_shared,
                    k_sh=k_sh,
                )
            )
    return objs


# -----------------------------------------------------------------------------
# Layer 2 & Layer 3: Inner Shirt Bib + Welded Top/Blazer/Vest & Arc-Length Sleeves
# -----------------------------------------------------------------------------

def build_staff_inner_shirt(
    body: AnimeBodyProfile,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    stem: str,
    is_male: bool,
) -> bpy.types.Object:
    """Compact Layer 2 inner dress shirt strictly inside Vest/Blazer V-opening (zero armhole clip)."""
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
    """Build ONE continuous welded uniform top + arc-length-mapped sleeves.

    - Tucked shirts step smoothly INBOARD (-5 mm) strictly inside `BottomsWhole` waist above
      `z_belt_top` so ZERO shirt vertex ever pierces the trouser waistband or `DutyBelt`!
    - Untucked tops (`Blazer`/`DoubleBreasted`/`Vest`/`HighVisibility`/`Trades`) use a smooth
      monotonic waist-to-hip flare (`drx/dz <= 0.45`, zero angular waist pinch-cone!) clearing
      trousers by +6-8 mm with a clean inward bottom hem lip (`OutlineTaper=1.0`).
    """
    s = body.s
    hips_z = body.hips_z
    chest_z = body.chest_z
    sh_z = body.sh_z
    neck_z = body.neck_z
    p_el_l = bone_pos(arm, "LeftForearm")

    is_outer = spec.is_blazer or spec.is_vest
    is_untucked = is_outer or spec.is_trades
    ease_x_base = (0.0065 if not is_male else 0.0080) * s if is_outer else (0.0050 if not is_male else 0.0065) * s
    if spec.is_trades:
        ease_x_base = (0.0065 if not is_male else 0.0085) * s
    ease_f_base = (0.0105 if is_outer else 0.0065) * s + (0.0025 * s if spec.is_trades else 0.0)
    ease_b_base = (0.0115 if is_outer else 0.0075) * s + (0.0025 * s if spec.is_trades else 0.0)
    waist_fill_base = 0.24 if (spec.is_blazer or spec.is_trades) else (0.18 if spec.is_vest else 0.04)

    if spec.is_blazer:
        z_hem = hips_z - 0.105 * s
    elif spec.is_trades:
        z_hem = hips_z - 0.072 * s
    elif spec.is_vest:
        z_hem = hips_z - 0.052 * s
    else:
        # Tucked shirt ends cleanly inside trouser waist (below z_waist_top = hips_z + 0.022*s)
        z_hem = hips_z - 0.010 * s

    z_top_rim = neck_z - 0.002 * s
    # Anchor coat/jacket/vest skirt flexing strictly 3 mm below DutyBelt's bottom edge
    # (hips_z - 0.009*s) so belts, radios, pouches & harnesses remain 100% locked to Hips!
    z_flex_anchor = hips_z - 0.012 * s

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    def _canonical_v_for_z(z_q: float) -> float:
        # Preserve the exact canonical (t_z -> v_uv) torso mapping so all painted atlas bands
        # and role hooks (_torso_v_to_z) stay pixel-identical regardless of lower-skirt ring density!
        knots = (
            (0.00, 0.014), (0.12, 0.095), (0.24, 0.180), (0.36, 0.265),
            (0.48, 0.350), (0.60, 0.435), (0.72, 0.515), (0.84, 0.585),
            (0.92, 0.625), (1.00, 0.660),
        )
        t_q = _clamp01((z_q - z_hem) / max(1e-5, span_lo))
        for (t0, v0), (t1, v1) in zip(knots, knots[1:]):
            if t_q <= t1 + 1e-9:
                f = (t_q - t0) / max(1e-6, t1 - t0)
                return v0 + (v1 - v0) * f
        return 0.660

    span_lo = (sh_z - 0.088 * s) - z_hem
    if is_untucked:
        # Dense ~1.3-1.9 cm vertical rings below z_flex_anchor so flexing coat/jacket/vest hems
        # wrap smoothly over raised thighs/knees (WalkFast, StairsUp, Sit, Toilet) without chord slicing!
        n_flex_segs = 5 if spec.is_blazer else (4 if spec.is_trades else 3)
        v_levels: list[tuple[float, float, float, float]] = [
            (0.000, z_hem + 0.003 * s, -0.006 * s, waist_fill_base * 0.5),  # 0 inward hem lip
        ]
        for k_f in range(n_flex_segs + 1):
            ff = k_f / float(n_flex_segs)
            z_cur = z_hem + (z_flex_anchor - z_hem) * ff
            pad_cur = (0.002 * (1.0 - ff)) * s
            wf_cur = waist_fill_base * (0.70 + 0.28 * ff)
            v_levels.append((_canonical_v_for_z(z_cur), z_cur, pad_cur, wf_cur))
        # Upper torso rings strictly above z_flex_anchor up to armhole bottom
        upper_base = [
            (0.180, z_hem + span_lo * 0.24, 0.000 * s, waist_fill_base * 0.9),
            (0.265, z_hem + span_lo * 0.36, 0.000 * s, waist_fill_base),
            (0.350, z_hem + span_lo * 0.48, 0.000 * s, waist_fill_base),
            (0.435, z_hem + span_lo * 0.60, 0.000 * s, waist_fill_base * 0.9),
            (0.515, z_hem + span_lo * 0.72, 0.000 * s, waist_fill_base * 0.8),
            (0.585, z_hem + span_lo * 0.84, 0.000 * s, waist_fill_base * 0.7),
            (0.625, z_hem + span_lo * 0.92, 0.000 * s, waist_fill_base * 0.6),
        ]
        for row in upper_base:
            if row[1] > z_flex_anchor + 0.012 * s:
                v_levels.append(row)
        iv_arm_lo = len(v_levels)
        v_levels.extend([
            (0.660, sh_z - 0.088 * s,       0.000 * s, waist_fill_base * 0.5),  # armhole bottom
            (0.745, sh_z - 0.044 * s,       0.000 * s, waist_fill_base * 0.4),
            (0.825, sh_z - 0.006 * s,       0.000 * s, waist_fill_base * 0.25),
            (0.895, sh_z + 0.016 * s,      -0.001 * s, waist_fill_base * 0.12),
            (0.950, sh_z + 0.032 * s,      -0.002 * s, 0.00),                   # armhole top
            (0.985, z_top_rim,             -0.002 * s, 0.00),                   # collar neckline
            (1.000, z_top_rim - 0.005 * s, -0.006 * s, 0.00),                   # tucked inner collar edge
        ])
        iv_arm_hi = iv_arm_lo + 4
    else:
        v_levels = [
            (0.000, z_hem + 0.003 * s,          -0.006 * s, waist_fill_base * 0.5),   # 0 inward hem lip
            (0.014, z_hem,                       0.002 * s, waist_fill_base * 0.7),   # 1 hem bottom
            (0.095, z_hem + span_lo * 0.12,      0.001 * s, waist_fill_base * 0.8),   # 2
            (0.180, z_hem + span_lo * 0.24,      0.000 * s, waist_fill_base * 0.9),   # 3
            (0.265, z_hem + span_lo * 0.36,      0.000 * s, waist_fill_base),         # 4
            (0.350, z_hem + span_lo * 0.48,      0.000 * s, waist_fill_base),         # 5 waist S-curve
            (0.435, z_hem + span_lo * 0.60,      0.000 * s, waist_fill_base * 0.9),   # 6
            (0.515, z_hem + span_lo * 0.72,      0.000 * s, waist_fill_base * 0.8),   # 7
            (0.585, z_hem + span_lo * 0.84,      0.000 * s, waist_fill_base * 0.7),   # 8
            (0.625, z_hem + span_lo * 0.92,      0.000 * s, waist_fill_base * 0.6),   # 9
            (0.660, sh_z - 0.088 * s,            0.000 * s, waist_fill_base * 0.5),   # 10 <- armhole bottom
            (0.745, sh_z - 0.044 * s,            0.000 * s, waist_fill_base * 0.4),   # 11
            (0.825, sh_z - 0.006 * s,            0.000 * s, waist_fill_base * 0.25),  # 12
            (0.895, sh_z + 0.016 * s,           -0.001 * s, waist_fill_base * 0.12),  # 13
            (0.950, sh_z + 0.032 * s,           -0.002 * s, 0.00),                    # 14 <- armhole top
            (0.985, z_top_rim,                  -0.002 * s, 0.00),                    # 15 collar neckline
            (1.000, z_top_rim - 0.005 * s,      -0.006 * s, 0.00),                    # 16 tucked inner collar edge
        ]
        iv_arm_lo, iv_arm_hi = 10, 14

    n_u = 48
    max_rib_rx = (0.111 if not is_male else 0.139) * s
    z_waist_top = hips_z + 0.022 * s

    # Pre-compute smooth monotonic radial profiles so untucked jackets NEVER show a hip-flare kink!
    raw_bounds: list[tuple[float, float, float]] = []
    for iv, (v_uv, z_ring, extra_pad, wfill) in enumerate(v_levels):
        yf, yb, rx = body.torso_draped(
            z_ring,
            ease_x=ease_x_base + extra_pad,
            ease_front=ease_f_base + extra_pad,
            ease_back=ease_b_base + extra_pad,
            waist_fill=wfill,
        )
        if iv <= iv_arm_lo and v_uv >= 0.34:
            rx = min(rx, max_rib_rx)

        if is_untucked and iv >= 1 and v_uv <= 0.53:
            # Smooth C1 waist-to-hip drape from mid-waist (`v_uv <= 0.53`) down to hem (`iv=1`),
            # guaranteeing trouser clearance (+7 mm blazers / +5 mm trades/vests) WITHOUT any sharp cone kink!
            t_hem = _sstep(0.55, 0.014, v_uv)
            hem_clear_x = x_outer_top_leg + (0.0075 * s if spec.is_blazer else 0.0055 * s)
            # Smoothly interpolate rx toward hem_clear_x across the full lower torso (~18 cm, drx/dz <= 0.35!)
            rx_target = rx + (max(rx, hem_clear_x) - rx) * (t_hem ** 1.15)
            rx = min(max_rib_rx + (hem_clear_x - max_rib_rx) * t_hem, rx_target)
            yf_b, yb_b, _ = body.torso_bounds(z_ring)
            pad_f = (0.015 * s if spec.is_blazer else 0.013 * s)
            pad_b = (0.020 * s if spec.is_blazer else 0.017 * s)
            yf = min(yf, yf_b - pad_f * (0.45 + 0.55 * t_hem))
            yb = max(yb, yb_b + pad_b * (0.45 + 0.55 * t_hem))
        elif not is_untucked and z_ring < z_waist_top + 0.012 * s:
            # Tucked shirt: preserve full natural shirt waist right down to the belt top, then step
            # smoothly inboard (-3.5 mm inside BottomsWhole waistband) strictly behind the belt so
            # ZERO shirt vertex pierces the trouser rim or DutyBelt AND zero pinch appears above the belt!
            t_tuck = _sstep(z_waist_top + 0.012 * s, z_waist_top - 0.010 * s, z_ring)
            yf_w, yb_w, rx_w = body.torso_draped(
                z_ring, ease_x=0.0018 * s, ease_front=0.0018 * s, ease_back=0.0038 * s, waist_fill=0.0
            )
            rx = rx * (1.0 - t_tuck) + min(rx, rx_w) * t_tuck
            yf = yf * (1.0 - t_tuck) + max(yf, yf_w) * t_tuck
            yb = yb * (1.0 - t_tuck) + min(yb, yb_w) * t_tuck

        if iv == 0:
            # Inward tucked hem return lip (cleanly inside outer hem ring)
            rx -= 0.005 * s
            yf += 0.005 * s
            yb -= 0.005 * s

        if iv >= iv_arm_hi + 1:
            nk_r = (0.036 if not is_male else 0.041) * s
            rx = min(rx, nk_r * (1.28 if iv == iv_arm_hi + 1 else 1.05))
            yf = max(yf, -nk_r * (1.26 if iv == iv_arm_hi + 1 else 1.02))
            yb = min(yb, nk_r * (1.20 if iv == iv_arm_hi + 1 else 0.98))

        raw_bounds.append((yf, yb, rx))

    # 2-pass gentle smoothing on untucked lower-torso rx to guarantee C1 silhouette slope
    if is_untucked:
        iv_sm_hi = next((i for i, row in enumerate(v_levels) if row[0] > 0.53), iv_arm_lo)
        for _ in range(2):
            sm_rx = [b[2] for b in raw_bounds]
            for iv in range(2, min(iv_sm_hi, iv_arm_lo)):
                sm_rx[iv] = 0.25 * raw_bounds[iv - 1][2] + 0.50 * raw_bounds[iv][2] + 0.25 * raw_bounds[iv + 1][2]
                if v_levels[iv][0] >= 0.34:
                    sm_rx[iv] = min(sm_rx[iv], max_rib_rx)
            for iv in range(2, min(iv_sm_hi, iv_arm_lo)):
                raw_bounds[iv] = (raw_bounds[iv][0], raw_bounds[iv][1], sm_rx[iv])

    torso_rings = []
    torso_vs = []
    for iv, ((v_uv, z_ring, _ep, _wf), (yf, yb, rx)) in enumerate(zip(v_levels, raw_bounds)):
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            z_cur = z_ring
            if iv >= iv_arm_hi:
                front_scoop = max(0.0, math.cos(az)) ** 1.8
                z_cur -= 0.016 * s * front_scoop * _sstep(0.92, 1.00, v_uv)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Build 24-seg concentric sleeves with ARC-LENGTH-LINEAR UV V (eliminating upper-arm compression!)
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
            p_cuff_end = p_sh.lerp(p_el, 0.86)
            if side == "Left":
                z_sleeve_cuff_l = p_cuff_end.z
            raw_prof = [
                (p_sh.lerp(p_el, 0.84), 0.029 * s * k_m, None),  # tucked inner cuff return
                (p_sh.lerp(p_el, 0.86), 0.041 * s * k_m, None),  # rolled lip outer edge
                (p_sh.lerp(p_el, 0.79), 0.043 * s * k_m, None),  # rolled cuff bulk
                (p_sh.lerp(p_el, 0.74), 0.039 * s * k_m, None),  # cuff crease
                (p_sh.lerp(p_el, 0.62), 0.040 * s * k_m, None),
                (p_sh.lerp(p_el, 0.46), 0.042 * s * k_m, None),
                (p_sh.lerp(p_el, 0.28), 0.044 * s * k_m, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
                (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.034 * s)), 0.046 * s * k_m, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
                (p_sh + Vector((-sgn * 0.015 * s, 0.0, -0.022 * s)), 0.047 * s * k_m, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
            ]
        else:
            if side == "Left":
                z_sleeve_cuff_l = p_wr.z
            raw_prof = [
                (p_el.lerp(p_wr, 0.995), 0.021 * s * k_m, None),
                (p_el.lerp(p_wr, 0.985), 0.028 * s * k_m, None),
                (p_el.lerp(p_wr, 0.900), 0.030 * s * k_m, None),
                (p_el.lerp(p_wr, 0.820), 0.032 * s * k_m, None),
                (p_el.lerp(p_wr, 0.740), 0.036 * s * k_m, None),
                (p_el.lerp(p_wr, 0.560), 0.038 * s * k_m, None),
                (p_el.lerp(p_wr, 0.320), 0.040 * s * k_m, None),
                (p_el,                   0.041 * s * k_m, None),
                (p_sh.lerp(p_el, 0.720), 0.042 * s * k_m, None),
                (p_sh.lerp(p_el, 0.480), 0.043 * s * k_m, None),
                (p_sh.lerp(p_el, 0.280), 0.045 * s * k_m, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
                (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.034 * s)), 0.046 * s * k_m, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
                (p_sh + Vector((-sgn * 0.015 * s, 0.0, -0.022 * s)), 0.047 * s * k_m, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
            ]

        # Arc-length-linear v_uv from cuff (0.0) to deltoid join (0.945), preserving cuff seam at v=0.14!
        pts_only = [item[0] for item in raw_prof]
        cum_s = [0.0]
        for idx in range(1, len(pts_only)):
            cum_s.append(cum_s[-1] + (pts_only[idx] - pts_only[idx - 1]).length)
        total_s = max(1e-5, cum_s[-1])
        cuff_idx = 3
        s_cuff = max(1e-5, cum_s[cuff_idx])
        slv_vs: list[float] = []
        for idx, cs in enumerate(cum_s):
            if idx <= cuff_idx:
                slv_vs.append(0.14 * (cs / s_cuff))
            else:
                slv_vs.append(0.14 + 0.805 * ((cs - s_cuff) / max(1e-5, total_s - s_cuff)))

        slv_rings = []
        n_su = 24
        for i, ((pt, rad, custom_tang), v_uv) in enumerate(zip(raw_prof, slv_vs)):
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

        sleeve_rings_by_side[side] = slv_rings
        sleeve_vs_by_side[side] = slv_vs

    def w_top_whole(co: Vector, region: str) -> dict[str, float]:
        if region == "Torso":
            if is_untucked and co.z < z_flex_anchor:
                return skirt_contact_weights(
                    co,
                    hips_z=hips_z,
                    z_hem=z_hem,
                    s=s,
                    chest_z=chest_z,
                    z_waist_anchor=z_flex_anchor,
                    max_drop=0.92 if spec.is_blazer else (0.88 if spec.is_trades else 0.82),
                    fb_half_span=0.055,
                    ramp_len=max(0.036, (z_flex_anchor - z_hem) / s * 0.85),
                )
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
        armhole_iv_range=(iv_arm_lo, iv_arm_hi),
        armhole_iu_half_span=4,
        sleeve_rings_by_side=sleeve_rings_by_side,
        sleeve_vs_by_side=sleeve_vs_by_side,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_top_whole,
        taper_val=0.0,
    )
    # Suppress outlines on tucked inner neck & bottom hem returns
    uv0_tw = top_obj.data.uv_layers.get("UVMap")
    uv1_tw = top_obj.data.uv_layers.get("OutlineTaper")
    if uv0_tw is not None and uv1_tw is not None:
        (tu0, tu1), (tv0, tv1) = ZONE_TORSO
        u_t_min, u_t_max = 0.5 + 0.5 * tu0, 0.5 + 0.5 * tu1
        v_top_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.975)
        v_bot_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.012)
        for poly in top_obj.data.polygons:
            us_p = [uv0_tw.data[li].uv.x for li in poly.loop_indices]
            vs_p = [uv0_tw.data[li].uv.y for li in poly.loop_indices]
            if min(us_p) >= u_t_min - 1e-4 and max(us_p) <= u_t_max + 1e-4:
                if max(vs_p) >= v_top_cut or min(vs_p) <= v_bot_cut:
                    for li in poly.loop_indices:
                        uv1_tw.data[li].uv = (1.0, 0.0)

    return top_obj, z_hem, z_sleeve_cuff_l


# -----------------------------------------------------------------------------
# Layer 4: Collar, Lapels, Neckwear, Aprons, Epaulettes, Harness, Lanyard,
#          Analytical Double-Walled DutyBelt + 3D DutyBuckle, Spacious 40-seg Hats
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

    specs = [
        (0.00, neck_z - 0.020 * s, nk_r * 1.56, nk_r * 1.52, nk_r * 1.44, 0.022 * s),
        (0.28, neck_z - 0.004 * s, nk_r * 1.50, nk_r * 1.46, nk_r * 1.40, 0.015 * s),
        (0.62, neck_z + 0.014 * s, nk_r * 1.32, nk_r * 1.28, nk_r * 1.24, 0.008 * s),
        (0.80, neck_z + 0.020 * s, nk_r * 1.18, nk_r * 1.16, nk_r * 1.12, 0.005 * s),
        (0.90, neck_z + 0.012 * s, nk_r * 1.08, nk_r * 1.06, nk_r * 1.04, 0.004 * s),
        (1.00, neck_z - 0.014 * s, nk_r * 1.04, nk_r * 1.02, nk_r * 1.00, 0.004 * s),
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
            pt_dip = dip * (max(0.0, cf) ** 2.2)
            ring.append(Vector((x_p, y_p, z_c - pt_dip)))
        rings.append(ring)
        vs.append(v_uv)

    return build_loft_mesh(
        f"{stem}_Collar", rings, SUBZONE_COLLAR, outfit_col, mat,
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

    if spec.is_blazer:
        z_bot = sh_z - 0.145 * s
        z_top = neck_z - 0.006 * s
        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            rings = []
            vs = []
            for iv in range(7):
                t = iv / 6.0
                z_l = z_bot + (z_top - z_bot) * t
                w_in = (0.010 + 0.042 * t) * s
                w_lapel = (0.017 + 0.024 * math.sin(t * math.pi)) * s
                if 0.60 < t < 0.76:
                    w_lapel *= 0.72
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
                f"{stem}_BlazerLapel_{tag}", rings, SUBZONE_LAPEL, outfit_col, mat,
                bone_names, w_chest, closed_u=False, taper_val=0.18, v_coords=vs,
            )
            transfer_weights_from_mesh(lap, top_obj, bone_names)
            objs.append(lap)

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

        # Raycast exact front throat surface at (knot_x, knot_z) so ScarfKnot seats 100% flush (0 mm gap!)
        knot_x = -0.020 * s
        knot_z = neck_z - 0.016 * s
        knot_surf = raycast_front_surface([top_obj], knot_x, knot_z, offset=0.0012 * s)
        # Seat knot center slightly in front of surface so its back half embeds flush into ScarfWrap/TopWhole!
        knot_c = Vector((knot_x, knot_surf.y - 0.0022 * s, knot_z))
        knot_spine = [
            knot_c + Vector((0.0, 0.0028 * s, 0.012 * s)),
            knot_c + Vector((0.0, -0.0018 * s, 0.000)),
            knot_c + Vector((0.0, 0.0020 * s, -0.012 * s)),
        ]
        sk_obj = build_tube_along_spine(
            f"{stem}_ScarfKnot", knot_spine, [0.0082 * s, 0.0108 * s, 0.0078 * s],
            ZONE_NECKWEAR, outfit_col, mat, bone_names, w_chest, nu=10, flatten_y=0.52, taper_val=0.15,
        )
        transfer_weights_from_mesh(sk_obj, top_obj, bone_names)
        objs.append(sk_obj)

        for idx, (dir_x, tail_len) in enumerate(((1.0, 0.115 * s), (-0.7, 0.145 * s))):
            rings = []
            vs = []
            # Tight flush chest offset via exact +Y raycast: back tail +2.4 mm, overlapping front tail +4.0 mm
            tail_off = (0.0040 if idx == 0 else 0.0024) * s
            for iv in range(8):
                t = iv / 7.0
                z_t = (knot_z - 0.004 * s) - tail_len * t
                x_mid = knot_x + dir_x * (0.044 * s * (t ** 0.85))
                hw = (0.012 + 0.013 * t) * s
                ring = []
                for iu in range(6):
                    fu = iu / 5.0
                    x_p = x_mid + (fu - 0.5) * 2.0 * hw
                    p_hit = raycast_front_surface([top_obj], x_p, z_t, offset=tail_off)
                    p_hit.y -= 0.0010 * s * math.sin(fu * math.pi)
                    ring.append(p_hit)
                rings.append(ring)
                vs.append(1.0 - t)
            tail = build_loft_mesh(
                f"{stem}_ScarfTail_{idx}", rings, ZONE_NECKWEAR, outfit_col, mat,
                bone_names, w_chest, closed_u=False, taper_val=0.12, v_coords=vs,
            )
            transfer_weights_from_mesh(tail, top_obj, bone_names)
            objs.append(tail)
    else:
        # Raycast exact front throat surface at (0, knot_z) so TieKnot seats 100% flush (0 mm gap!)
        knot_z = neck_z - 0.018 * s
        knot_surf = raycast_front_surface([top_obj], 0.0, knot_z, offset=0.0012 * s)
        knot_c = Vector((0.0, knot_surf.y - 0.0022 * s, knot_z))
        knot_spine = [
            knot_c + Vector((0.0, 0.0025 * s, 0.011 * s)),
            knot_c + Vector((0.0, -0.0018 * s, 0.001 * s)),
            knot_c + Vector((0.0, 0.0018 * s, -0.010 * s)),
        ]
        tk_obj = build_tube_along_spine(
            f"{stem}_TieKnot", knot_spine, [0.0090 * s, 0.0105 * s, 0.0072 * s],
            ZONE_NECKWEAR, outfit_col, mat, bone_names, w_chest, nu=10, flatten_y=0.52, taper_val=0.15,
        )
        transfer_weights_from_mesh(tk_obj, top_obj, bone_names)
        objs.append(tk_obj)

        z_tie_top = knot_z - 0.004 * s
        z_tie_bot = (sh_z - 0.150 * s) if (spec.is_blazer or spec.is_vest) else (hips_z + 0.034 * s)
        rings = []
        vs = []
        n_v = 11
        for iv in range(n_v):
            t = iv / float(n_v - 1)
            z_cur = z_tie_bot + (z_tie_top - z_tie_bot) * t
            if t < 0.08:
                hw = 0.002 * s + 0.020 * s * (t / 0.08)
            else:
                hw = (0.022 - 0.012 * ((t - 0.08) / 0.92)) * s
            ring = []
            for iu in range(6):
                fu = iu / 5.0
                x_p = (fu - 0.5) * 2.0 * hw
                p_hit = raycast_front_surface([top_obj], x_p, z_cur, offset=0.0026 * s)
                p_hit.y -= 0.0010 * s * math.sin(fu * math.pi)
                ring.append(p_hit)
            rings.append(ring)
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
    """Build 3D Store Clerk Apron: surface-snapped bib + straps + smooth waistband + contact-physics ApronSkirt."""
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

    # Smooth 48-seg analytical wrap-around waist tie band tapering per-ring along the exact waist slope!
    wb_rings = []
    wb_vs = [0.0, 0.14, 0.50, 0.86, 1.0]
    wb_specs = [
        (hips_z - 0.011 * s, -0.0025 * s),
        (hips_z - 0.012 * s,  0.0030 * s),
        (hips_z + 0.006 * s,  0.0034 * s),
        (hips_z + 0.024 * s,  0.0030 * s),
        (hips_z + 0.022 * s, -0.0025 * s),
    ]
    for z_w, pad in wb_specs:
        yf_loc, yb_loc, rx_loc = measure_torso_cross_section_at_z(bottoms_obj, z_w, exclude_arm_verts=False)
        wb_rings.append([
            Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / 48.0, yf_loc - pad, yb_loc + pad, rx_loc + pad), z_w))
            for iu in range(48)
        ])
    wb_obj = build_loft_mesh(
        f"{stem}_ApronWaistBand", wb_rings, ZONE_APRON_BIB, outfit_col, mat,
        bone_names, w_hips, closed_u=True, taper_val=0.08, v_coords=wb_vs,
        inner_v_taper_cut=0.90,
    )
    objs.append(wb_obj)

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
        t = iv / float(apron_levels - 1)
        z_cur = z_apron_hem + (z_apron_top - z_apron_hem) * t
        drop_f = 1.0 - t
        # Blend smoothly from snug inside ApronWaistBand at t=1 (drop_f=0) to generous thigh clearance below
        drape_ramp = _sstep(0.0, 0.35, drop_f)
        yf_t, yb_t, rx_t = body.torso_draped(max(z_cur, body.z_pelv_bot), ease_x=0.011 * s, ease_front=0.011 * s, ease_back=0.012 * s, waist_fill=0.05)
        bc_x = abs(p_kn_l.lerp(p_th_l, _clamp01((z_cur - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))).x)
        yf_l, _, rx_l = body.leg_bounds(z_cur)
        rx_leg_env = bc_x + rx_l + 0.014 * s
        rx_env = (rx_t + 0.004 * s) * (1.0 - drape_ramp) + (max(rx_t, rx_leg_env) + (0.014 + 0.022 * drop_f) * s) * drape_ramp
        yf_env = (yf_t - 0.004 * s) * (1.0 - drape_ramp) + (min(yf_t, yf_l - 0.014 * s) - (0.014 + 0.020 * drop_f) * s) * drape_ramp

        ring = []
        for iu in range(n_au):
            fu = iu / float(n_au - 1)
            az = -az_span + 2.0 * az_span * fu
            wave = 0.0022 * s * drop_f * math.cos(5.0 * az)
            x_p = math.sin(az) * (rx_env + wave)
            y_p = math.cos(az) * (yf_env - wave)
            ring.append(Vector((x_p, y_p, z_cur)))
        skirt_outer_rings.append(ring)
        skirt_vs.append(t)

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
    """Build 3D reflective safety harness (twin shoulder-to-waist straps)."""
    if not spec.has_harness:
        return []

    s = body.s
    sh_z = body.sh_z
    hips_z = body.hips_z
    objs: list[bpy.types.Object] = []

    def w_chest(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        for is_front, ftag in ((True, "Front"), (False, "Back")):
            rings = []
            vs = []
            for iv in range(10):
                t = iv / 9.0
                z_p = (hips_z + 0.016 * s) + (sh_z + 0.030 * s - (hips_z + 0.016 * s)) * t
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
        for frac in (0.40, 0.48, 0.56):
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
        for frac in (0.24, 0.30, 0.36):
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


def raycast_front_surface(
    surface_objs: list[bpy.types.Object],
    x: float,
    z: float,
    offset: float = 0.0025,
) -> Vector:
    """Cast a horizontal `+Y` ray at exact `(x, z)` to hit the frontmost (-Y) chest/neck surface.

    Unlike `closest_point_on_mesh`, horizontal raycasting NEVER drifts vertically toward the bust
    apex when probing the collarbone or sloping chest, guaranteeing 0.0 mm Z-drift and flush neckwear!
    """
    origin = Vector((x, -0.45, z))
    ray_dir = Vector((0.0, 1.0, 0.0))
    best_pt: Vector | None = None
    best_y = 1e9
    for obj in surface_objs:
        if obj is None or obj.type != "MESH" or len(obj.data.polygons) == 0:
            continue
        ok, loc, nrm, _fi = obj.ray_cast(origin, ray_dir)
        if not ok:
            continue
        # Step strictly forward (-Y) by `offset` (or along front normal if steep)
        n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
        cand_y = loc.y - offset
        if cand_y < best_y:
            best_y = cand_y
            best_pt = Vector((x, cand_y, z))
    if best_pt is not None:
        return best_pt
    # Fallback: closest point on first mesh at z (clamping search near front)
    for obj in surface_objs:
        if obj is None or obj.type != "MESH" or len(obj.data.polygons) == 0:
            continue
        ok, loc, _nrm, _fi = obj.closest_point_on_mesh(Vector((x, -0.10, z)))
        if ok:
            return Vector((x, loc.y - offset, z))
    return Vector((x, -0.06 - offset, z))


def build_staff_lanyard(
    top_obj: bpy.types.Object,
    body: AnimeBodyProfile,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
    is_male: bool,
    surface_objs: list[bpy.types.Object] | None = None,
) -> list[bpy.types.Object]:
    """Build 3D Lanyard strap + chest-conformal tilted vertical ID card flush against chest/neckwear."""
    if not spec.has_lanyard:
        return []

    s = body.s
    neck_z = body.neck_z
    chest_z = body.chest_z
    objs: list[bpy.types.Object] = []
    surfs = [top_obj] + [o for o in (surface_objs or []) if o is not None and o != top_obj]

    def w_chest(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    z_top = neck_z - 0.004 * s
    z_clip = chest_z + 0.036 * s
    strap_off = 0.0026 * s

    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        snapped_spine = []
        rads = []
        for k in range(10):
            t = k / 9.0
            z_p = z_top + (z_clip - z_top) * t
            x_p = sgn * ((0.056 if not is_male else 0.064) * s * (1.0 - t) + 0.004 * s * t)
            pt = raycast_front_surface(surfs, x_p, z_p, offset=strap_off)
            snapped_spine.append(pt)
            rads.append(0.0036 * s)
        strap = build_tube_along_spine(
            f"{stem}_LanyardStrap_{tag}", snapped_spine, rads, SUBZONE_LANYARD_STRAP,
            outfit_col, mat, bone_names, w_chest, nu=8, flatten_y=0.45, taper_val=0.22,
        )
        transfer_weights_from_mesh(strap, top_obj, bone_names)
        objs.append(strap)

    # Chest-conformal tilted ID card: raycast BOTH bottom & top (and left/right edges) at exact Z
    # so the card tilts naturally along the chest slope with zero floating air gap in side view!
    card_w = 0.028 * s
    card_h = 0.044 * s
    card_off = 0.0030 * s
    z_c_bot = z_clip - card_h - 0.004 * s
    z_c_top = z_clip - 0.004 * s

    def _row_y(z_q: float) -> float:
        return min(
            raycast_front_surface(surfs, x_q, z_q, offset=card_off).y
            for x_q in (-card_w * 0.45, 0.0, card_w * 0.45)
        )

    y_bot = _row_y(z_c_bot)
    y_mid = _row_y(0.5 * (z_c_bot + z_c_top))
    y_top = _row_y(z_c_top)
    y_mid_line = 0.5 * (y_bot + y_top)
    if y_mid < y_mid_line:
        dy_push = y_mid - y_mid_line
        y_bot += dy_push
        y_top += dy_push

    front_rings = [
        [
            Vector((-card_w * 0.5, y_bot, z_c_bot)),
            Vector(( card_w * 0.5, y_bot, z_c_bot)),
        ],
        [
            Vector((-card_w * 0.5, y_top, z_c_top)),
            Vector(( card_w * 0.5, y_top, z_c_top)),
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


def measure_torso_cross_section_at_z(
    obj: bpy.types.Object,
    z_target: float,
    exclude_arm_verts: bool = True,
) -> tuple[float, float, float]:
    """Interpolate exact local torso cross-section `(y_front_min, y_back_max, max_abs_x)` at `z_target`.

    Groups torso vertices into 3 mm Z-rings and linearly interpolates between the two nearest
    bracketing rings (`z_lo <= z_target <= z_hi`) so sloped belts & waistbands hug the true
    anatomical hourglass & lumbar S-curve instead of forming a rigid constant-radius hoop!
    """
    arm_vgs: set[int] = set()
    if exclude_arm_verts:
        for bn in ("LeftArm", "RightArm", "LeftForearm", "RightForearm", "LeftWrist", "RightWrist"):
            vg = obj.vertex_groups.get(bn)
            if vg is not None:
                arm_vgs.add(vg.index)

    # Collect per-ring outer extents (quantized to 3 mm Z buckets)
    rings: dict[int, list[float]] = {}
    for v in obj.data.vertices:
        if arm_vgs and any(g.group in arm_vgs and g.weight > 0.05 for g in v.groups):
            continue
        bk = int(round(v.co.z / 0.003))
        rec = rings.get(bk)
        if rec is None:
            rings[bk] = [v.co.z, v.co.y, v.co.y, abs(v.co.x), 1.0]
        else:
            rec[0] += v.co.z
            if v.co.y < rec[1]:
                rec[1] = v.co.y
            if v.co.y > rec[2]:
                rec[2] = v.co.y
            if abs(v.co.x) > rec[3]:
                rec[3] = abs(v.co.x)
            rec[4] += 1.0

    # Keep genuine torso rings (>= 8 vertices so isolated stray verts don't skew bounds)
    ring_list = sorted(
        ((r[0] / r[4], r[1], r[2], r[3]) for r in rings.values() if r[4] >= 8.0),
        key=lambda x: x[0],
    )
    if not ring_list:
        return (-0.085, 0.085, 0.11)
    if z_target <= ring_list[0][0]:
        _, yf, yb, rx = ring_list[0]
        return (yf, yb, rx)
    if z_target >= ring_list[-1][0]:
        _, yf, yb, rx = ring_list[-1]
        return (yf, yb, rx)

    for i in range(len(ring_list) - 1):
        z0, yf0, yb0, rx0 = ring_list[i]
        z1, yf1, yb1, rx1 = ring_list[i + 1]
        if z0 <= z_target <= z1:
            t = (z_target - z0) / max(1e-6, z1 - z0)
            return (
                yf0 + (yf1 - yf0) * t,
                yb0 + (yb1 - yb0) * t,
                rx0 + (rx1 - rx0) * t,
            )
    _, yf, yb, rx = ring_list[-1]
    return (yf, yb, rx)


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
    """Build smooth sloped 48-seg closed beveled DutyBelt + crisp 3D DutyBuckle + Radio/Pouches.

    Evaluates the EXACT underlying waist cross-section per ring (`z_bot -> z_top`) with a slim
    realistic `+2.8 mm` leather thickness so the belt hugs the continuous torso -> hips -> thighs
    hourglass and lumbar S-curve with zero lateral hip shelves and zero rigid hoop overhang!
    """
    if not spec.has_duty_belt:
        return []

    s = body.s
    hips_z = body.hips_z
    objs: list[bpy.types.Object] = []
    w_hips = lambda _co: {"Hips": 1.0}

    is_untucked = spec.is_trades or spec.is_blazer or spec.is_vest
    anchor_mesh = top_obj if is_untucked else bottoms_obj

    z_belt = hips_z + 0.006 * s
    bh = 0.030 * s
    z_bot = z_belt - bh * 0.5
    z_top = z_belt + bh * 0.5

    def _belt_env_at(z_q: float) -> tuple[float, float, float]:
        yf_a, yb_a, rx_a = measure_torso_cross_section_at_z(anchor_mesh, z_q, exclude_arm_verts=True)
        if not is_untucked:
            # Ensure clearance over tucked shirt inside belt band without inflating above BottomsWhole
            yf_t, yb_t, rx_t = measure_torso_cross_section_at_z(top_obj, z_q, exclude_arm_verts=True)
            return (min(yf_a, yf_t), max(yb_a, yb_t), max(rx_a, rx_t))
        return (yf_a, yb_a, rx_a)

    # 5-ring closed sloped beveled belt following the exact local cross-section at every ring Z!
    belt_pad = 0.0028 * s
    belt_specs = [
        (0.00, z_bot + 0.0012 * s, -0.0024 * s),          # 0 bottom inner return (OutlineTaper=1.0)
        (0.12, z_bot,               belt_pad - 0.0002 * s),  # 1 bottom outer bevel
        (0.50, z_belt,              belt_pad + 0.0004 * s),  # 2 mid outer crown
        (0.88, z_top,               belt_pad - 0.0002 * s),  # 3 top outer bevel
        (1.00, z_top - 0.0012 * s, -0.0024 * s),          # 4 top inner return (OutlineTaper=1.0)
    ]
    n_bu = 48
    belt_rings = []
    belt_vs = []
    for v_uv, z_p, pad in belt_specs:
        yf_loc, yb_loc, rx_loc = _belt_env_at(z_p)
        yf_cur = yf_loc - pad
        yb_cur = yb_loc + pad
        rx_cur = rx_loc + pad
        belt_rings.append([
            Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / float(n_bu), yf_cur, yb_cur, rx_cur), z_p))
            for iu in range(n_bu)
        ])
        belt_vs.append(v_uv)

    belt_obj = build_loft_mesh(
        f"{stem}_DutyBelt", belt_rings, SUBZONE_BELT_STRAP, outfit_col, mat,
        bone_names, w_hips, closed_u=True, taper_val=0.08, v_coords=belt_vs,
        inner_v_taper_cut=0.90,
    )
    # Also suppress outline on bottom inward lip (v <= 0.10)
    uv0_blt = belt_obj.data.uv_layers.get("UVMap")
    uv1_blt = belt_obj.data.uv_layers.get("OutlineTaper")
    if uv0_blt is not None and uv1_blt is not None:
        v_z0, v_z1 = SUBZONE_BELT_STRAP[1]
        v_lo_cut = v_z0 + (v_z1 - v_z0) * (0.008 + 0.984 * 0.10)
        for poly in belt_obj.data.polygons:
            if min(uv0_blt.data[li].uv.y for li in poly.loop_indices) <= v_lo_cut:
                for li in poly.loop_indices:
                    uv1_blt.data[li].uv = (1.0, 0.0)
    objs.append(belt_obj)

    # Dedicated crisp 3D beveled metallic DutyBuckle centered at front (x=0) mapped to SUBZONE_BUCKLE!
    env_yf, env_yb, env_rx = _belt_env_at(z_belt)
    y_belt_front = env_yf - belt_pad - 0.0006 * s
    bk_w = 0.034 * s
    bk_h = 0.030 * s
    bk_d = 0.0036 * s
    # Closed 4-ring beveled front plate so the front face carries full crisp SUBZONE_BUCKLE UVs!
    bk_front_rings = [
        [
            Vector((-bk_w * 0.5, y_belt_front - bk_d, z_belt - bk_h * 0.5)),
            Vector(( bk_w * 0.5, y_belt_front - bk_d, z_belt - bk_h * 0.5)),
        ],
        [
            Vector((-bk_w * 0.5, y_belt_front - bk_d, z_belt + bk_h * 0.5)),
            Vector(( bk_w * 0.5, y_belt_front - bk_d, z_belt + bk_h * 0.5)),
        ],
    ]
    objs.append(build_loft_mesh(
        f"{stem}_DutyBuckle", bk_front_rings, SUBZONE_BUCKLE, outfit_col, mat,
        bone_names, w_hips, closed_u=False, taper_val=0.14, v_coords=[0.0, 1.0],
    ))
    # Subtle side return bezel for 3D buckle thickness
    bk_bezel_rings = [
        [
            Vector((-bk_w * 0.52, y_belt_front + 0.001 * s, z_belt - bk_h * 0.52)),
            Vector(( bk_w * 0.52, y_belt_front + 0.001 * s, z_belt - bk_h * 0.52)),
            Vector(( bk_w * 0.52, y_belt_front + 0.001 * s, z_belt + bk_h * 0.52)),
            Vector((-bk_w * 0.52, y_belt_front + 0.001 * s, z_belt + bk_h * 0.52)),
        ],
        [
            Vector((-bk_w * 0.50, y_belt_front - bk_d, z_belt - bk_h * 0.50)),
            Vector(( bk_w * 0.50, y_belt_front - bk_d, z_belt - bk_h * 0.50)),
            Vector(( bk_w * 0.50, y_belt_front - bk_d, z_belt + bk_h * 0.50)),
            Vector((-bk_w * 0.50, y_belt_front - bk_d, z_belt + bk_h * 0.50)),
        ],
    ]
    objs.append(build_loft_mesh(
        f"{stem}_DutyBuckleBezel", bk_bezel_rings, SUBZONE_BUTTON, outfit_col, mat,
        bone_names, w_hips, closed_u=True, taper_val=0.20,
    ))

    if not spec.is_utility:
        return objs

    for side_sgn, side_tag in ((1.0, "L"), (-1.0, "R")):
        if spec.role == "cleaner" and side_sgn > 0:
            continue
        is_radio = (spec.role == "security" and side_sgn > 0)
        az_c = side_sgn * math.radians(66.0)
        pw = (0.036 if is_radio else 0.056) * s
        ph = (0.072 if is_radio else 0.058) * s
        pd = (0.022 if is_radio else 0.024) * s
        z_mid = z_belt + (0.010 * s if is_radio else -0.014 * s)

        px, py = body.eval_torso_xy(az_c, env_yf - belt_pad, env_yb + belt_pad, env_rx + belt_pad)
        anchor = Vector((px, py, z_mid))
        out_dir = Vector((math.sin(az_c), -math.cos(az_c), 0.0)).normalized()
        tan_dir = Vector((math.cos(az_c), math.sin(az_c), 0.0)).normalized()

        p_rings = []
        p_vs = [0.0, 0.12, 0.88, 1.0]
        for z_f, sc in ((-0.5, 0.86), (-0.42, 1.0), (0.42, 1.0), (0.5, 0.86)):
            zc = anchor.z + z_f * ph
            p_rings.append([
                anchor + Vector((0, 0, zc - anchor.z)) - tan_dir * (pw * 0.5 * sc) - out_dir * (0.002 * s),
                anchor + Vector((0, 0, zc - anchor.z)) + tan_dir * (pw * 0.5 * sc) - out_dir * (0.002 * s),
                anchor + Vector((0, 0, zc - anchor.z)) + tan_dir * (pw * 0.46 * sc) + out_dir * (pd * sc),
                anchor + Vector((0, 0, zc - anchor.z)) - tan_dir * (pw * 0.46 * sc) + out_dir * (pd * sc),
            ])
        objs.append(build_loft_mesh(
            f"{stem}_{'Radio' if is_radio else 'BeltPouch'}_{side_tag}",
            p_rings, SUBZONE_BELT_RADIO if is_radio else SUBZONE_BELT_POUCH,
            outfit_col, mat, bone_names, w_hips, closed_u=True, taper_val=0.14,
            v_coords=p_vs, cap_bottom=True, cap_top=True,
        ))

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


def _build_beveled_curved_brim(
    name: str,
    z_rim: float,
    rx_rim: float,
    ry_f_rim: float,
    y_center: float,
    brim_reach: float,
    drop_z: float,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    w_head: Callable[[Vector], dict[str, float]],
) -> bpy.types.Object:
    """Build a thick 4.5 mm beveled curved visor brim with dark single-color underside (`OutlineTaper=1.0`)."""
    n_bu = 28
    az_max = math.radians(64.0)
    brim_profile = [
        (0.00, 0.00,  0.0036),  # top root tucked inside front band
        (0.24, 0.34,  0.0020),  # top inner
        (0.50, 0.68,  0.0004),  # top mid
        (0.70, 0.96, -0.0010),  # top front lip
        (0.76, 1.00, -0.0028),  # beveled front nose
        (0.83, 0.96, -0.0048),  # underside front lip
        (0.92, 0.50, -0.0034),  # underside mid
        (1.00, 0.00, -0.0020),  # underside root
    ]
    brim_rings = []
    brim_vs = []
    for v_uv, r_frac, z_off in brim_profile:
        ring = []
        for iu in range(n_bu):
            fu = iu / float(n_bu - 1)
            az = -az_max + 2.0 * az_max * fu
            cf = math.cos(az)
            sf = math.sin(az)
            p_root_x = sf * (rx_rim - 0.003)
            p_root_y = y_center - cf * (ry_f_rim - 0.003)
            side_env = math.sin(fu * math.pi) ** 0.58
            ext_y = (brim_reach - ry_f_rim) * side_env
            ext_x = 0.011 * side_env * sf
            x_cur = p_root_x + ext_x * r_frac
            y_cur = p_root_y - ext_y * r_frac * (0.86 + 0.14 * cf)
            z_arch = 0.0042 * (math.cos(az * 1.15) - 0.55) * r_frac
            z_cur = z_rim + 0.002 + z_off - drop_z * r_frac + z_arch
            ring.append(Vector((x_cur, y_cur, z_cur)))
        brim_rings.append(ring)
        brim_vs.append(v_uv)

    return build_loft_mesh(
        name, brim_rings, ZONE_HAT_BRIM, outfit_col, mat,
        bone_names, w_head, closed_u=False, taper_val=0.0, v_coords=brim_vs,
        inner_v_taper_cut=0.78,
    )


def _build_hat_emblem(
    name: str,
    center: Vector,
    w_em: float,
    h_em: float,
    tilt_rad: float,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    w_head: Callable[[Vector], dict[str, float]],
) -> bpy.types.Object:
    """Build a crisp 3D front transit cap badge mapped to dedicated `SUBZONE_HAT_EMBLEM` (113 x 143 px)."""
    ct, st = math.cos(tilt_rad), math.sin(tilt_rad)
    rings = []
    vs = [0.0, 0.5, 1.0]
    for iv, zv in enumerate((-h_em * 0.5, 0.0, h_em * 0.5)):
        ring = []
        for iu, xv in enumerate((-w_em * 0.5, 0.0, w_em * 0.5)):
            curve_y = 0.0018 * (xv / max(1e-5, w_em * 0.5)) ** 2
            dy = -st * zv + curve_y
            dz = ct * zv
            ring.append(Vector((center.x + xv, center.y + dy, center.z + dz)))
        rings.append(ring)
    return build_loft_mesh(
        name, rings, SUBZONE_HAT_EMBLEM, outfit_col, mat,
        bone_names, w_head, closed_u=False, taper_val=0.20, v_coords=vs,
    )


def build_staff_hat(
    body_key: str,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
    head_z: float | None = None,
) -> list[bpy.types.Object]:
    """Build smooth 40-seg spacious 100% Head-weighted hats respecting ALL 20 hairstyles!

    Calibrated directly to `build_street_bomber.py`'s proven generous dimensions
    (`rx_rim = 0.139 m` woman / `0.142 m` man, `inner_inset = 0.008 m` -> `innerRadius >= 0.127 m`)
    so forehead bangs and temple side locks stay 100% intact with zero bald forehead or side kink.
    """
    if not spec.has_hat:
        return []

    is_male = body_key == "man"
    lm = BODY_LANDMARKS[body_key]
    hz = head_z if head_z is not None else (lm["chin"] - (0.005 if not is_male else 0.005))
    w_head = lambda _co: {"Head": 1.0}
    objs: list[bpy.types.Object] = []

    if not is_male:
        z_rim = hz + 0.184      # ~1.556 m (just above anime brow)
        rx_rim = 0.139
        ry_f_rim = 0.141
        ry_b_rim = 0.145
        brim_reach = 0.222
    else:
        z_rim = hz + 0.187      # ~1.687 m
        rx_rim = 0.142
        ry_f_rim = 0.144
        ry_b_rim = 0.148
        brim_reach = 0.228

    y_center = 0.002
    n_u = 40  # Silky-smooth 40-seg circumference (zero boxy polygons!)

    def _add_inner_sweatband(h_band: float = 0.022, inset: float = 0.008) -> None:
        in_rings = []
        for dz, ins in ((0.0, 0.001), (0.003, inset * 0.75), (h_band, inset)):
            ring = []
            for iu in range(n_u):
                az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
                cf = math.cos(az)
                z_tilt = -0.006 * max(0.0, -cf) * (1.0 - dz / max(0.01, h_band))
                ring.append(Vector((
                    math.sin(az) * (rx_rim - ins),
                    y_center - cf * ((ry_f_rim if cf >= 0.0 else ry_b_rim) - ins),
                    z_rim + dz + z_tilt,
                )))
            in_rings.append(ring)
        objs.append(build_loft_mesh(
            f"{stem}_HatInner", in_rings, ZONE_HAT_CROWN, outfit_col, mat,
            bone_names, w_head, closed_u=True, taper_val=1.0,
            v_coords=[0.88, 0.93, 0.98], flip_normals=True,
        ))

    if spec.hat == "Peaked":
        # Classic metro officer peaked cap: crisp dark lower band + smoothly curved domed-top crown
        # (10 vertical rings x 40 circumferential segs -> zero boxy bucket!)
        h_dome = 0.128 if not is_male else 0.132
        crown_specs = [
            (0.00, 0.000, 1.000, 1.000, 1.000),  # bottom band rim
            (0.14, 0.135, 1.005, 1.004, 1.005),  # mid dark band
            (0.30, 0.285, 1.010, 1.008, 1.010),  # top of dark band
            (0.44, 0.440, 1.055, 1.060, 1.045),  # smooth outward officer flare
            (0.56, 0.590, 1.095, 1.105, 1.078),  # upper crown swell
            (0.66, 0.735, 1.100, 1.112, 1.080),  # crisp rounded crown shoulder
            (0.73, 0.855, 1.020, 1.030, 1.005),  # curving gently onto top deck
            (0.78, 0.940, 0.800, 0.810, 0.790),
            (0.81, 0.982, 0.460, 0.465, 0.455),
            (0.83, 1.000, 0.120, 0.120, 0.120),
        ]
        rings = []
        vs = []
        for v_uv, fh, sx, sf, sb in crown_specs:
            z_c = z_rim + h_dome * fh
            ring = []
            for iu in range(n_u):
                az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
                cf = math.cos(az)
                sa = math.sin(az)
                z_tilt = -0.006 * max(0.0, -cf) * (1.0 - fh)
                front_lift = 0.014 * (max(0.0, cf) ** 1.5) * _sstep(0.28, 0.72, fh)
                rx_c = rx_rim * sx
                ry_c = ry_f_rim * sf if cf >= 0.0 else ry_b_rim * sb
                ring.append(Vector((sa * rx_c, y_center - cf * ry_c, z_c + z_tilt + front_lift)))
            rings.append(ring)
            vs.append(v_uv)
        objs.append(build_loft_mesh(
            f"{stem}_HatCrown", rings, ZONE_HAT_CROWN, outfit_col, mat,
            bone_names, w_head, closed_u=True, taper_val=0.0, v_coords=vs, cap_top=True,
        ))
        _add_inner_sweatband(h_band=0.026, inset=0.008)
        objs.append(_build_beveled_curved_brim(
            f"{stem}_HatBrim", z_rim, rx_rim, ry_f_rim, y_center,
            brim_reach=brim_reach - 0.004, drop_z=0.020,
            outfit_col=outfit_col, mat=mat, bone_names=bone_names, w_head=w_head,
        ))
        objs.append(_build_hat_emblem(
            f"{stem}_HatEmblem",
            center=Vector((0.0, y_center - ry_f_rim * 1.055 - 0.003, z_rim + h_dome * 0.48)),
            w_em=0.030, h_em=0.030, tilt_rad=math.radians(-10.0),
            outfit_col=outfit_col, mat=mat, bone_names=bone_names, w_head=w_head,
        ))

    elif spec.hat == "HardHat":
        # Smooth 40-seg domed industrial safety helmet + sculpted center ridge + flared rain brim
        h_dome = 0.132 if not is_male else 0.136
        hh_specs = [
            (0.00, -0.015, 1.130, 1.155, 1.115),  # outer flared rain brim
            (0.08,  0.035, 1.045, 1.055, 1.040),  # brim-to-shell fillet
            (0.18,  0.145, 1.025, 1.032, 1.022),  # lower helmet band
            (0.30,  0.295, 1.012, 1.018, 1.010),
            (0.44,  0.460, 0.980, 0.985, 0.978),
            (0.56,  0.625, 0.905, 0.910, 0.905),
            (0.66,  0.765, 0.775, 0.780, 0.775),
            (0.74,  0.880, 0.580, 0.585, 0.580),
            (0.79,  0.955, 0.350, 0.355, 0.350),
            (0.83,  1.000, 0.115, 0.115, 0.115),
        ]
        rings = []
        vs = []
        for v_uv, fh, sx, sf, sb in hh_specs:
            z_c = z_rim + h_dome * fh
            ring = []
            for iu in range(n_u):
                az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
                cf = math.cos(az)
                sa = math.sin(az)
                rx_c = rx_rim * sx
                ry_c = ry_f_rim * sf if cf >= 0.0 else ry_b_rim * sb
                # Smooth top center reinforcement ridge
                ridge = 0.010 * math.exp(-((sa * rx_c) / 0.022) ** 2) * _sstep(0.24, 0.52, v_uv)
                # Extended front sun/drip peak along rain brim
                front_brim = 0.028 * (max(0.0, cf) ** 1.55) * (1.0 - _sstep(0.0, 0.14, v_uv))
                ring.append(Vector((sa * rx_c, y_center - cf * ry_c - front_brim, z_c + ridge)))
            rings.append(ring)
            vs.append(v_uv)
        objs.append(build_loft_mesh(
            f"{stem}_HatCrown", rings, ZONE_HAT_CROWN, outfit_col, mat,
            bone_names, w_head, closed_u=True, taper_val=0.0, v_coords=vs, cap_top=True,
        ))
        _add_inner_sweatband(h_band=0.030, inset=0.008)
        objs.append(_build_hat_emblem(
            f"{stem}_HatEmblem",
            center=Vector((0.0, y_center - ry_f_rim * 1.005 - 0.003, z_rim + h_dome * 0.40)),
            w_em=0.028, h_em=0.028, tilt_rad=math.radians(14.0),
            outfit_col=outfit_col, mat=mat, bone_names=bone_names, w_head=w_head,
        ))

    elif spec.hat == "Visor":
        # Open-top service visor: smooth 40-seg double-walled headband + curved visor bill
        h_band = 0.048
        vis_specs = [
            (0.00, 0.000, 1.000, 1.000, 1.000),
            (0.25, 0.300, 1.008, 1.006, 1.006),
            (0.55, 0.680, 0.996, 0.994, 0.996),
            (0.78, 1.000, 0.976, 0.974, 0.978),
            (0.86, 0.980, 0.942, 0.940, 0.944),  # dark inner return (OutlineTaper=1.0)
            (1.00, 0.040, 0.942, 0.940, 0.944),
        ]
        rings = []
        vs = []
        for v_uv, fh, sx, sf, sb in vis_specs:
            z_c = z_rim + h_band * fh
            ring = []
            for iu in range(n_u):
                az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
                cf = math.cos(az)
                z_tilt = -0.006 * max(0.0, -cf) * (1.0 - fh)
                h_front = 0.009 * max(0.0, cf) * _sstep(0.20, 0.78, v_uv) * (1.0 - _sstep(0.84, 0.98, v_uv))
                rx_c = rx_rim * sx
                ry_c = ry_f_rim * sf if cf >= 0.0 else ry_b_rim * sb
                ring.append(Vector((math.sin(az) * rx_c, y_center - cf * ry_c, z_c + z_tilt + h_front)))
            rings.append(ring)
            vs.append(v_uv)
        objs.append(build_loft_mesh(
            f"{stem}_HatCrown", rings, ZONE_HAT_CROWN, outfit_col, mat,
            bone_names, w_head, closed_u=True, taper_val=0.0, v_coords=vs,
            inner_v_taper_cut=0.84,
        ))
        objs.append(_build_beveled_curved_brim(
            f"{stem}_HatBrim", z_rim, rx_rim, ry_f_rim, y_center,
            brim_reach=brim_reach + 0.004, drop_z=0.014,
            outfit_col=outfit_col, mat=mat, bone_names=bone_names, w_head=w_head,
        ))

    else:
        # Smooth 40-seg 6-panel service baseball Cap (matching build_street_bomber.py silhouette!)
        h_dome = 0.114 if not is_male else 0.116
        cap_specs = [
            (0.00, 0.000, 1.000, 1.000, 1.000),
            (0.12, 0.145, 1.006, 1.004, 1.006),
            (0.25, 0.310, 1.002, 0.996, 1.000),
            (0.38, 0.480, 0.976, 0.968, 0.972),
            (0.51, 0.645, 0.908, 0.895, 0.904),
            (0.63, 0.785, 0.778, 0.765, 0.774),
            (0.72, 0.895, 0.578, 0.568, 0.574),
            (0.78, 0.960, 0.345, 0.340, 0.342),
            (0.83, 0.996, 0.118, 0.116, 0.118),
        ]
        rings = []
        vs = []
        for v_uv, fh, sx, sf, sb in cap_specs:
            z_c = z_rim + h_dome * fh
            ring = []
            for iu in range(n_u):
                az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
                cf = math.cos(az)
                sa = math.sin(az)
                z_tilt = -0.007 * max(0.0, -cf) * (1.0 - fh)
                panel_puff = 0.0014 * (1.0 - abs(math.cos(3.0 * az))) * math.sin(fh * math.pi)
                rx_c = rx_rim * sx + panel_puff
                ry_c = (ry_f_rim * sf if cf >= 0.0 else ry_b_rim * sb) + panel_puff
                ring.append(Vector((sa * rx_c, y_center - cf * ry_c, z_c + z_tilt)))
            rings.append(ring)
            vs.append(v_uv)
        objs.append(build_loft_mesh(
            f"{stem}_HatCrown", rings, ZONE_HAT_CROWN, outfit_col, mat,
            bone_names, w_head, closed_u=True, taper_val=0.0, v_coords=vs, cap_top=True,
        ))
        _add_inner_sweatband(h_band=0.022, inset=0.008)
        objs.append(_build_beveled_curved_brim(
            f"{stem}_HatBrim", z_rim, rx_rim, ry_f_rim, y_center,
            brim_reach=brim_reach, drop_z=0.015,
            outfit_col=outfit_col, mat=mat, bone_names=bone_names, w_head=w_head,
        ))
        # Top cap crown button
        btn_r = 0.0105
        btn_rings = [
            [
                Vector((math.sin(2.0 * math.pi * iu / 14.0) * btn_r * sr,
                        y_center - math.cos(2.0 * math.pi * iu / 14.0) * btn_r * sr,
                        z_rim + h_dome - 0.001 + 0.0055 * fh_b))
                for iu in range(14)
            ]
            for fh_b, sr in ((0.0, 0.96), (0.45, 1.00), (0.85, 0.72), (1.00, 0.25))
        ]
        objs.append(build_loft_mesh(
            f"{stem}_HatButton", btn_rings, ZONE_HAT_CROWN, outfit_col, mat,
            bone_names, w_head, closed_u=True, taper_val=0.25, cap_top=True,
        ))
        objs.append(_build_hat_emblem(
            f"{stem}_HatEmblem",
            center=Vector((0.0, y_center - ry_f_rim * 0.992 - 0.003, z_rim + h_dome * 0.36)),
            w_em=0.026, h_em=0.026, tilt_rad=math.radians(12.0),
            outfit_col=outfit_col, mat=mat, bone_names=bone_names, w_head=w_head,
        ))

    return objs


# -----------------------------------------------------------------------------
# Strengthened Built-in Phase 2 Staff Blend & Atlas Audit Helper
# -----------------------------------------------------------------------------

def audit_staff_blend(
    blend_path: Path | None = None,
    atlas_path: Path | None = None,
    expected_spec: StaffUniformSpec | None = None,
) -> dict[str, Any]:
    """Validate 50 bones, Left==Right>0, 2048x2048 atlas, alpha=0.5, sleeve density parity,
    zero rolled-sleeve overlap tubes, smooth waist/belt clearance, smooth hip flare, and spacious hats.
    """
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

    def _count_bone_verts(obj: bpy.types.Object, bone_name: str) -> int:
        vg = obj.vertex_groups.get(bone_name)
        if vg is None:
            return 0
        gi = vg.index
        return sum(1 for v in obj.data.vertices if any(g.group == gi and g.weight > 1e-4 for g in v.groups))

    # 3. Left == Right > 0 symmetry on TopWhole & BottomsWhole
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

    # 5. Hats weighted 100% to Head + smooth spacious bang-safe silhouette + crisp HatEmblem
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
    hat_crown = next((o for o in hat_objs if o.name.endswith("_HatCrown")), None)
    if hat_crown is not None:
        max_hat_rx = max(abs(v.co.x) for v in hat_crown.data.vertices)
        metrics["hatMaxRx"] = round(max_hat_rx, 4)
        metrics["hatCrownPolys"] = len(hat_crown.data.polygons)
        if max_hat_rx < 0.132:
            errors.append(f"HatCrown rx={max_hat_rx:.4f} < 0.132 m (too narrow; will crush bangs/temples)")
        if len(hat_crown.data.polygons) < 160:
            errors.append(f"HatCrown poly count {len(hat_crown.data.polygons)} < 160 (too low-res/boxy)")
        if expected_spec is not None and expected_spec.hat in ("Peaked", "Cap", "HardHat"):
            if not any(o.name.endswith("_HatEmblem") for o in hat_objs):
                errors.append(f"Missing crisp 3D '*_HatEmblem' mesh for {expected_spec.hat} hat")

    # 6. Rolled-sleeve arm continuity check (ZERO disconnected overlapping BareElbow bridge tubes!)
    if expected_spec is not None and expected_spec.has_rolled_sleeves:
        bad_bridges = [o.name for o in mesh_objs if "_BareElbow" in o.name]
        if bad_bridges:
            errors.append(f"Disconnected overlapping elbow bridge mesh found: {bad_bridges}")

    # Helper: identify arm/sleeve vertex group indices on TopWhole so torso checks exclude sleeves
    arm_vg_indices: set[int] = set()
    if top_obj is not None:
        for bn in ("LeftArm", "RightArm", "LeftForearm", "RightForearm", "LeftWrist", "RightWrist"):
            vg = top_obj.vertex_groups.get(bn)
            if vg is not None:
                arm_vg_indices.add(vg.index)

    def _is_torso_vert(v: bpy.types.MeshVertex) -> bool:
        return not any(g.group in arm_vg_indices and g.weight > 0.05 for g in v.groups)

    # 7. Waist / DutyBelt part-line clearance check (ZERO torso TopWhole vertices piercing outside DutyBelt!)
    belt_obj = next((o for o in mesh_objs if o.name.endswith("_DutyBelt")), None)
    if belt_obj is not None and top_obj is not None:
        bzs = [v.co.z for v in belt_obj.data.vertices]
        bz_lo, bz_hi = min(bzs) + 0.002, max(bzs) - 0.002
        # Compute belt outer radius in (x, y) by azimuth sector (16 sectors)
        belt_r_sec = [0.0] * 16
        for v in belt_obj.data.vertices:
            if bz_lo <= v.co.z <= bz_hi:
                ang = math.atan2(v.co.x, -v.co.y)
                sec = int(((ang + math.pi) / (2.0 * math.pi)) * 16.0) % 16
                r = math.hypot(v.co.x, v.co.y)
                if r > belt_r_sec[sec]:
                    belt_r_sec[sec] = r
        piercing = 0
        for v in top_obj.data.vertices:
            if bz_lo <= v.co.z <= bz_hi and _is_torso_vert(v):
                ang = math.atan2(v.co.x, -v.co.y)
                sec = int(((ang + math.pi) / (2.0 * math.pi)) * 16.0) % 16
                r = math.hypot(v.co.x, v.co.y)
                if belt_r_sec[sec] > 0.05 and r > belt_r_sec[sec] - 0.0005:
                    piercing += 1
        metrics["beltPiercingTopVerts"] = piercing
        belt_max_rx = max(abs(v.co.x) for v in belt_obj.data.vertices)
        metrics["beltMaxRx"] = round(belt_max_rx, 4)
        body_key_b = str(bpy.context.scene.get("metro_source_body", "woman"))
        belt_rx_cap = 0.165 if body_key_b == "woman" else 0.185
        if belt_max_rx > belt_rx_cap:
            errors.append(f"DutyBelt max |x|={belt_max_rx:.4f} > {belt_rx_cap:.4f} m (expanded into sleeves!)")
        if piercing > 0:
            errors.append(f"{piercing} TopWhole torso vertices pierce/sawtooth outside DutyBelt")

    # 8. Untucked hip-flare smoothness check (strictly torso vertices, no sharp waist pinch-cone!)
    if expected_spec is not None and top_obj is not None and (expected_spec.is_trades or expected_spec.is_blazer or expected_spec.is_vest) and arm is not None:
        hips_z = bone_pos(arm, "Hips").z
        # Bucket torso vertices by 2 cm Z bands between hips_z-0.06 and hips_z+0.12
        torso_rxs: dict[int, float] = {}
        for v in top_obj.data.vertices:
            if hips_z - 0.06 <= v.co.z <= hips_z + 0.12 and _is_torso_vert(v):
                bk = int(round(v.co.z / 0.02))
                torso_rxs[bk] = max(torso_rxs.get(bk, 0.0), abs(v.co.x))
        bkeys = sorted(torso_rxs.keys())
        max_slope = 0.0
        for a, b in zip(bkeys, bkeys[1:]):
            dz = (b - a) * 0.02
            if dz > 1e-4:
                max_slope = max(max_slope, abs(torso_rxs[b] - torso_rxs[a]) / dz)
        metrics["maxWaistHipDrxDz"] = round(max_slope, 3)
        if max_slope > 0.72:
            errors.append(f"Untucked TopWhole waist-to-hip slope drx/dz={max_slope:.2f} > 0.72 (abrupt pinch-cone)")

    # 9. Gloved hands 28-bone preservation check
    if expected_spec is not None and expected_spec.is_gloved:
        hand_counts = {bn: sum(_count_bone_verts(o, bn) for o in mesh_objs) for bn in ALL_28_HAND_BONES}
        zero_hand = [bn for bn, cnt in hand_counts.items() if cnt == 0]
        metrics["glovedHandBonesPresent"] = len(ALL_28_HAND_BONES) - len(zero_hand)
        if zero_hand:
            errors.append(f"Gloved staff missing hand bone weights: {zero_hand[:6]}")

    # 10. Store ApronSkirt contact physics check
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

    # 11. InnerShirt collar/armhole intrusion check
    inner_obj = next((o for o in mesh_objs if o.name.endswith("_InnerShirt")), None)
    if inner_obj is not None and top_obj is not None:
        max_inner_x = max(abs(v.co.x) for v in inner_obj.data.vertices)
        metrics["innerShirtMaxAbsX"] = round(max_inner_x, 4)
        body_key = str(bpy.context.scene.get("metro_source_body", "woman"))
        cap_x = 0.088 if body_key == "woman" else 0.104
        if max_inner_x > cap_x:
            errors.append(f"InnerShirt max |x|={max_inner_x:.4f} exceeds safe inboard cap {cap_x:.4f}")

    # 12. Sleeve vs Torso portrait UV texel-density parity check (Criterion #7!)
    slv_w_px = (ZONE_SLEEVE[0][1] - ZONE_SLEEVE[0][0]) * 1024.0
    slv_h_px = (ZONE_SLEEVE[1][1] - ZONE_SLEEVE[1][0]) * 2048.0
    tr_h_px = (ZONE_TORSO[1][1] - ZONE_TORSO[1][0]) * 2048.0
    slv_v_ppm = slv_h_px / 0.52
    slv_u_ppm = slv_w_px / 0.25
    tr_v_ppm = tr_h_px / 0.44
    slv_aspect = max(slv_u_ppm, slv_v_ppm) / max(1.0, min(slv_u_ppm, slv_v_ppm))
    metrics["sleeveTexelDensity"] = {
        "uPxPerM": round(slv_u_ppm, 1),
        "vPxPerM": round(slv_v_ppm, 1),
        "torsoVPxPerM": round(tr_v_ppm, 1),
        "uvAspect": round(slv_aspect, 2),
    }
    if slv_h_px < 750.0 or slv_v_ppm < 0.85 * tr_v_ppm or slv_aspect > 1.60:
        errors.append(
            f"ZONE_SLEEVE texel density mismatch: {slv_w_px:.0f}x{slv_h_px:.0f}px "
            f"(V={slv_v_ppm:.0f} px/m vs torso {tr_v_ppm:.0f} px/m, aspect={slv_aspect:.2f})"
        )

    # 12b. Phase 3 Sculpted Footwear Craft, Symmetry, BVH Non-Overlap & ZONE_SHOE UV Check
    shoe_objs = [
        o for o in mesh_objs
        if any(k in o.name for k in ("_Shoe_", "_Boot_", "_Loafer_", "_Sneaker_"))
    ]
    shoe_polys = sum(len(o.data.polygons) for o in shoe_objs)
    lf_cnt = sum(_count_bone_verts(o, "LeftFoot") for o in mesh_objs)
    rf_cnt = sum(_count_bone_verts(o, "RightFoot") for o in mesh_objs)
    metrics["shoePolys"] = shoe_polys
    metrics["footSymmetry"] = {"LeftFoot": lf_cnt, "RightFoot": rf_cnt}
    if shoe_polys < 600:
        errors.append(f"Footwear poly count {shoe_polys} < 600 (must use Phase 3 sculpted anime_footwear.py)")
    if lf_cnt == 0 or lf_cnt != rf_cnt:
        errors.append(f"Footwear/ankle LeftFoot==RightFoot symmetry failed: LeftFoot={lf_cnt}, RightFoot={rf_cnt}")
    # Verify all shoe UVs reside strictly inside ZONE_SHOE
    (su0, su1), (sv0, sv1) = ZONE_SHOE
    au0, au1 = 0.5 + 0.5 * su0 - 1e-3, 0.5 + 0.5 * su1 + 1e-3
    av0, av1 = sv0 - 1e-3, sv1 + 1e-3
    shoe_uv_bad = 0
    for so in shoe_objs:
        uvl = so.data.uv_layers.get("UVMap")
        if uvl is None:
            shoe_uv_bad += 1
            continue
        for item in uvl.data:
            if not (au0 <= item.uv.x <= au1 and av0 <= item.uv.y <= av1):
                shoe_uv_bad += 1
                break
    metrics["shoeUvOutOfZone"] = shoe_uv_bad
    if shoe_uv_bad > 0:
        errors.append(f"{shoe_uv_bad} shoe meshes have UVs outside ZONE_SHOE")
    # Zero BVH triangle overlap between sculpted footwear and trousers/socks
    try:
        ov_res = assert_zero_shoe_bottoms_overlap(outfit_col, str(bpy.context.scene.get("metro_asset_id", "staff")))
        metrics["shoeBottomsOverlap"] = ov_res["conflicts"]
    except RuntimeError as ov_err:
        metrics["shoeBottomsOverlap"] = -1
        errors.append(str(ov_err))

    # 14. Continuous Waist-to-Belt / Pants Silhouette Gate (no boxy hip shelf or lumbar overhang!)
    if belt_obj is not None and top_obj is not None and bot_obj is not None and arm is not None:
        s_a = bone_pos(arm, "Head").z / 1.3723
        bzs_all = [v.co.z for v in belt_obj.data.vertices]
        z_bt_lo, z_bt_hi = min(bzs_all), max(bzs_all)
        z_bt_mid = 0.5 * (z_bt_lo + z_bt_hi)
        # Measure DutyBelt top outer ring (near z_bt_hi) and bottom outer ring (near z_bt_lo)
        bt_top_vs = [v.co for v in belt_obj.data.vertices if v.co.z >= z_bt_hi - 0.003 * s_a]
        bt_bot_vs = [v.co for v in belt_obj.data.vertices if v.co.z <= z_bt_lo + 0.003 * s_a]
        if bt_top_vs and bt_bot_vs:
            bt_top_rx = max(abs(p.x) for p in bt_top_vs)
            bt_top_yf = min(p.y for p in bt_top_vs)
            bt_top_yb = max(p.y for p in bt_top_vs)
            bt_bot_rx = max(abs(p.x) for p in bt_bot_vs)
            # Measure underlying surface directly at z_bt_hi (and TopWhole 1.2 cm above belt top)
            is_untucked_a = bool(expected_spec and (expected_spec.is_trades or expected_spec.is_blazer or expected_spec.is_vest))
            under_obj = top_obj if is_untucked_a else bot_obj
            u_yf, u_yb, u_rx = measure_torso_cross_section_at_z(under_obj, z_bt_hi, exclude_arm_verts=True)
            t_yf, t_yb, t_rx = measure_torso_cross_section_at_z(top_obj, z_bt_hi + 0.012 * s_a, exclude_arm_verts=True)
            over_under_x_mm = (bt_top_rx - u_rx) * 1000.0
            over_under_f_mm = (u_yf - bt_top_yf) * 1000.0
            over_under_b_mm = (bt_top_yb - u_yb) * 1000.0
            over_top_x_mm = (bt_top_rx - t_rx) * 1000.0
            over_top_f_mm = (t_yf - bt_top_yf) * 1000.0
            over_top_b_mm = (bt_top_yb - t_yb) * 1000.0
            metrics["waistBeltOverhangMm"] = {
                "vsUnderX": round(over_under_x_mm, 1),
                "vsUnderFront": round(over_under_f_mm, 1),
                "vsUnderBack": round(over_under_b_mm, 1),
                "vsTopAboveX": round(over_top_x_mm, 1),
                "vsTopAboveFront": round(over_top_f_mm, 1),
                "vsTopAboveBack": round(over_top_b_mm, 1),
                "beltTopVsBotRxMm": round((bt_top_rx - bt_bot_rx) * 1000.0, 1),
            }
            if over_under_x_mm > 6.5 or over_under_f_mm > 6.5 or over_under_b_mm > 6.5:
                errors.append(
                    f"DutyBelt sticks out too far from underlying waist (X={over_under_x_mm:.1f}mm, "
                    f"F={over_under_f_mm:.1f}mm, B={over_under_b_mm:.1f}mm > 6.5mm)"
                )
            if not is_untucked_a and (over_top_x_mm > 10.5 or over_top_f_mm > 9.5 or over_top_b_mm > 12.5):
                errors.append(
                    f"Tucked waist-to-belt shelf too large vs TopWhole above belt "
                    f"(X={over_top_x_mm:.1f}mm, F={over_top_f_mm:.1f}mm, B={over_top_b_mm:.1f}mm)"
                )

    # 15. Neckwear Flushness Gate (ZERO floating scarf knots, ties, or lanyards in side profile!)
    from mathutils.bvhtree import BVHTree

    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    base_chest_objs = [
        o for o in mesh_objs
        if any(o.name.endswith(suf) for suf in ("_TopWhole", "_NeckSkin", "_Collar", "_InnerShirt", "_ScarfWrap"))
        or "_BlazerLapel_" in o.name
    ]
    neck_surface_objs = list(base_chest_objs) + [
        o for o in mesh_objs
        if any(k in o.name for k in ("_ScarfKnot", "_ScarfTail_", "_TieKnot", "_TieBlade"))
    ]

    def _min_and_p50_gap_mm(target: bpy.types.Object, surf_objs: list[bpy.types.Object]) -> tuple[float, float]:
        trees = [BVHTree.FromObject(so, deps) for so in surf_objs if so != target and len(so.data.polygons) > 0]
        if not trees or len(target.data.vertices) == 0:
            return (0.0, 0.0)
        dists: list[float] = []
        mw = target.matrix_world
        for v in target.data.vertices:
            co = mw @ v.co
            best = 1e9
            for tr in trees:
                _loc, _nrm, _idx, d = tr.find_nearest(co)
                if d is not None and d < best:
                    best = d
            dists.append(best * 1000.0)
        dists.sort()
        return (dists[0], dists[len(dists) // 2])

    neckwear_gaps: dict[str, dict[str, float]] = {}
    for o in mesh_objs:
        is_knot = o.name.endswith("_ScarfKnot") or o.name.endswith("_TieKnot")
        is_tail = "_ScarfTail_" in o.name or o.name.endswith("_TieBlade")
        is_lanyard = any(k in o.name for k in ("_LanyardStrap_", "_LanyardCard", "_LanyardHolder", "_LanyardClasp"))
        if not (is_knot or is_tail or is_lanyard):
            continue
        surfs_use = neck_surface_objs if is_lanyard else base_chest_objs
        mn_mm, p50_mm = _min_and_p50_gap_mm(o, surfs_use)
        neckwear_gaps[o.name.split("_", 1)[-1]] = {"minMm": round(mn_mm, 2), "p50Mm": round(p50_mm, 2)}
        if is_knot and (mn_mm > 2.5 or p50_mm > 9.5):
            errors.append(f"Floating neckwear knot {o.name}: min={mn_mm:.1f}mm, p50={p50_mm:.1f}mm (must seat flush <=2.5mm)")
        elif is_tail and (mn_mm > 5.5 or p50_mm > 8.5):
            errors.append(f"Floating neckwear tail/blade {o.name}: min={mn_mm:.1f}mm, p50={p50_mm:.1f}mm")
        elif is_lanyard and (mn_mm > 5.5 or p50_mm > 9.5):
            errors.append(f"Floating lanyard {o.name}: min={mn_mm:.1f}mm, p50={p50_mm:.1f}mm")
    if neckwear_gaps:
        metrics["neckwearGapsMm"] = neckwear_gaps

    # 16. Untucked Coat/Jacket/Vest Lower-Hem Flex Weight Gate (zero rigid thigh poke-through!)
    if expected_spec is not None and top_obj is not None:
        is_untucked_16 = expected_spec.is_blazer or expected_spec.is_trades or expected_spec.is_vest
        sf_top = _count_bone_verts(top_obj, "SkirtFront")
        sb_top = _count_bone_verts(top_obj, "SkirtBack")
        metrics["topSkirtFlexVerts"] = {"SkirtFront": sf_top, "SkirtBack": sb_top}
        if is_untucked_16:
            if sf_top < 48 or sb_top < 48:
                errors.append(
                    f"Untucked TopWhole ({expected_spec.cut}) missing lower-hem SkirtFront/SkirtBack flex weights "
                    f"(SkirtFront={sf_top}, SkirtBack={sb_top}, need >=48 each)"
                )
            if belt_obj is not None:
                z_belt_min = min(v.co.z for v in belt_obj.data.vertices)
                sf_vg = top_obj.vertex_groups.get("SkirtFront")
                sb_vg = top_obj.vertex_groups.get("SkirtBack")
                sk_ids = {vg.index for vg in (sf_vg, sb_vg) if vg is not None}
                belt_leak = sum(
                    1 for v in top_obj.data.vertices
                    if _is_torso_vert(v) and v.co.z >= z_belt_min - 0.0005
                    and any(g.group in sk_ids and g.weight > 0.01 for g in v.groups)
                )
                metrics["topSkirtBeltLeakVerts"] = belt_leak
                if belt_leak > 0:
                    errors.append(f"{belt_leak} TopWhole vertices inside DutyBelt band carry SkirtFront/SkirtBack weights")
        else:
            if sf_top > 0 or sb_top > 0:
                errors.append(f"Tucked TopWhole should not carry SkirtFront/SkirtBack weights (got {sf_top}/{sb_top})")

    # 13. Atlas 2048x2048, zero NaN, alpha=0.5 hairline mask check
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
    build_staff_shoes_and_socks(
        arm, body, outfit_col, mat, bone_names, spec, stem, is_male
    )

    # Layer 2 & 3: Inner Shirt Bib (for Vest/Blazer/HighVis) + Welded Top & Arc-Length Sleeves
    if spec.is_blazer or spec.is_vest:
        build_staff_inner_shirt(body, outfit_col, mat, bone_names, stem, is_male)

    top_obj, z_hem, z_sleeve_cuff_l = build_staff_top_and_sleeves(
        arm, body, outfit_col, mat, bone_names, spec, stem, is_male, x_outer_top_leg
    )

    # Layer 0: Unbroken BaseSkin (seamless rolled-sleeve arms + 28-bone hands/gloves) + NeckSkin
    base_skin_obj = build_base_skin(
        mannequin, arm, outfit_col, mat, spec, stem, body.s, z_sleeve_cuff_l
    )
    if spec.is_gloved:
        build_glove_cuffs(arm, outfit_col, mat, bone_names, stem, body.s, is_male)
    build_neck_skin(body, outfit_col, mat, bone_names, stem, is_male)

    bpy.context.view_layer.update()

    # Layer 4: Collar, Lapels/Buttons, Neckwear, Apron, Epaulettes, Harness, Armband, Lanyard, Badge, Belt+Buckle, Hat
    build_staff_collar(body, outfit_col, mat, bone_names, stem, is_male)
    lapel_objs = build_blazer_lapels_and_buttons(top_obj, body, outfit_col, mat, bone_names, spec, stem, is_male)
    neckwear_objs = build_staff_neckwear(top_obj, body, outfit_col, mat, bone_names, spec, stem, is_male)
    build_staff_apron(arm, top_obj, bottoms_obj, body, outfit_col, mat, bone_names, spec, stem, is_male)
    build_staff_epaulettes(arm, top_obj, outfit_col, mat, bone_names, spec, stem, is_male)
    build_staff_harness(top_obj, body, outfit_col, mat, bone_names, spec, stem)
    build_staff_armband_and_sleeve_badge(arm, top_obj, outfit_col, mat, bone_names, spec, stem, is_male)
    build_staff_lanyard(top_obj, body, outfit_col, mat, bone_names, spec, stem, is_male, surface_objs=lapel_objs + neckwear_objs)
    build_staff_badge(top_obj, body, outfit_col, mat, bone_names, spec, stem)
    build_staff_duty_belt(bottoms_obj, top_obj, body, outfit_col, mat, bone_names, spec, stem)
    build_staff_hat(body_key, outfit_col, mat, bone_names, spec, stem, head_z=p_head.z)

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
