"""Shared Blender 5.3 helpers, stock contracts, and studio preview utilities for metro-blender-trains."""

import json
import math
import os
import re
import sys
import bpy
from mathutils import Euler, Matrix, Vector

JSON_MARKER = "METRO_BLENDER_JSON:"

# Exact mirror of game/src/sim/stock.ts & unity/.../TrainConsist.cs
CAR_GAP = 0.25
DOOR_END_INSET = 2.8
CAB_END_EXTENSION = 1.8
DOOR_SILL_Z = 0.57
DOOR_HEAD_Z = 2.63
CABIN_FLOOR_Z = 0.62
CABIN_CEILING_Z = 2.99
PANTOGRAPH_MOUNT_Z = 2.85
PANTOGRAPH_CONTACT_Z = 3.57
PANTOGRAPH_WELL_HALF = 1.12
DOOR_PLUG_TRAVEL = 0.06
DOOR_PLUG_PHASE = 0.18
D_CREW_INSET = 4.10

STOCK_SPECS = {
    "A": {
        "width": 3.0, "length": 22.0, "height": 3.8, "doors_per_side": 5,
        "cab_extension": CAB_END_EXTENSION, "door_width": 1.4,
        "roof_shoulder": 2.73, "roof_crown": 3.15,
    },
    "B": {
        "width": 2.8, "length": 19.5, "height": 3.8, "doors_per_side": 4,
        "cab_extension": CAB_END_EXTENSION, "door_width": 1.3,
        "roof_shoulder": 2.73, "roof_crown": 3.15,
    },
    "C": {
        "width": 2.6, "length": 19.0, "height": 3.6, "doors_per_side": 4,
        "cab_extension": CAB_END_EXTENSION, "door_width": 1.2,
        "roof_shoulder": 2.73, "roof_crown": 3.15,
    },
    "D": {
        "width": 3.3, "length": 20.1, "height": 3.8, "doors_per_side": 4,
        "cab_doors_per_side": 4, "cab_length": 4.6, "cab_extension": 0.0,
        "door_width": 1.4, "single_end_door_width": 0.8,
        "roof_shoulder": 2.63, "roof_crown": 3.25,
    },
    "L": {
        "width": 2.8, "length": 16.8, "height": 3.6, "doors_per_side": 3,
        "cab_door_inset": 2.0, "cab_extension": CAB_END_EXTENSION, "door_width": 1.4,
        "roof_shoulder": 2.73, "roof_crown": 3.15,
    },
}

EXPORT_COLLECTIONS = [
    "TrainBody",
    "DriverCab",
    "PassengerInterior",
    "DoorsPlus",
    "DoorsMinus",
    "BogiesUnderframe",
    "RoofEquipment",
]

NON_EXPORT_COLLECTIONS = ["Hardpoints", "StudioRig"]

DOOR_NAME_RE = re.compile(r"Door(\d+)$")


def emit_json(payload):
    print(JSON_MARKER + json.dumps(payload, ensure_ascii=False))


def parse_script_args():
    if "--" in sys.argv:
        return sys.argv[sys.argv.index("--") + 1:]
    return []


def ensure_collection(name, parent=None):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        target = parent if parent is not None else bpy.context.scene.collection
        target.children.link(col)
    elif parent is not None and col.name not in parent.children:
        parent.children.link(col)
    return col


def move_to_collection(obj, target_col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    target_col.objects.link(obj)


def canonical_doorways(stock_cls, kind):
    """Return canonical car-local doorway list [(centre_x, width, is_single)] matching sim/stock.ts."""
    if stock_cls not in STOCK_SPECS or kind not in ("cab", "mid"):
        return []
    s = STOCK_SPECS[stock_cls]
    L = s["length"]
    cars = 2 if kind == "cab" else 6
    total = L * cars
    # Lead cab is car index (cars-1), trail cab is 0, mid is car 1 (or 2 for L, same local cadence).
    # For local car-centre symmetry, lead cab has cab on +X side, trail cab has cab on -X side.
    # For A/B/C/L doorways are symmetric within the car (cab extension is past ±L/2).
    # For D, cab_length=4.6 shifts the cab-side doorway inboard.
    out = []
    if kind == "mid":
        count = s["doors_per_side"]
        first = DOOR_END_INSET
        last = L - DOOR_END_INSET
        pitch = (last - first) / (count - 1) if count > 1 else 0.0
        for d in range(count):
            pos = first + d * pitch if count > 1 else L * 0.5
            off = pos - L * 0.5
            out.append((round(off, 4), s["door_width"], False))
        return out

    # Cab car (lead has nose at +X, i.e. car index = cars-1 in 2-car consist)
    count = s.get("cab_doors_per_side", s["doors_per_side"])
    if s.get("cab_length"):
        single_w = s.get("single_end_door_width", s["door_width"])
        cab_inset = s["cab_length"] + single_w * 0.5 + 0.3
        # In 2-car consist: car 1 (lead, nose at +X) has cabRight=True -> last = L - cab_inset
        first = DOOR_END_INSET
        last = L - cab_inset
        pitch = (last - first) / (count - 1) if count > 1 else 0.0
        for d in range(count):
            pos = first + d * pitch
            off = pos - L * 0.5
            is_single = (d == count - 1)
            if is_single:
                off = L/2 - D_CREW_INSET
            out.append((round(off, 4), single_w if is_single else s["door_width"], is_single))
    else:
        first = DOOR_END_INSET
        last = L - s.get("cab_door_inset", DOOR_END_INSET)
        pitch = (last - first) / (count - 1) if count > 1 else 0.0
        for d in range(count):
            pos = first + d * pitch if count > 1 else L * 0.5
            off = pos - L * 0.5
            out.append((round(off, 4), s["door_width"], False))
    return out


def classify_object_collection(obj):
    """Assign an imported train mesh to a clean logical Blender collection."""
    name = obj.name
    low = name.lower()
    if DOOR_NAME_RE.search(name):
        return "DoorsPlus" if obj.location.y >= 0.0 else "DoorsMinus"
    if any(k in low for k in ("bogie", "axle", "wheel", "coupler", "underframe", "inverter", "hv", "brake", "suspension", "damper", "spring", "motor", "gearbox", "antenna", "slipper", "skirt", "battery")):
        return "BogiesUnderframe"
    if any(k in low for k in ("pantograph", "roof-ac", "roof_ac", "hvac", "ac-unit", "collector", "insulator", "horn")):
        return "RoofEquipment"
    if any(k in low for k in ("driver-cab", "driver_cab", "console", "desk", "cab-seat", "cab-door", "crew-door", "cab-bulkhead", "wiper")):
        return "DriverCab"
    if any(k in low for k in ("cabin-", "cabin_", "seat", "stanchion", "handrail", "strap", "pole", "lcd", "route", "tv", "gangway-interior", "aisle", "ceiling", "floor", "lining", "grab", "divider", "partition", "door-jamb", "door-header", "door-sill")):
        return "PassengerInterior"
    return "TrainBody"


def world_bounds(objs):
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    count = 0
    for o in objs:
        if o.type != "MESH" or not o.data or len(o.data.vertices) == 0:
            continue
        count += 1
        for c in o.bound_box:
            p = o.matrix_world @ Vector(c)
            mn.x = min(mn.x, p.x); mn.y = min(mn.y, p.y); mn.z = min(mn.z, p.z)
            mx.x = max(mx.x, p.x); mx.y = max(mx.y, p.y); mx.z = max(mx.z, p.z)
    if count == 0:
        return [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]
    return [round(mn.x, 5), round(mn.y, 5), round(mn.z, 5)], [round(mx.x, 5), round(mx.y, 5), round(mx.z, 5)]


def triangle_count(objs):
    total = 0
    for o in objs:
        if o.type != "MESH" or not o.data:
            continue
        for poly in o.data.polygons:
            total += max(1, len(poly.vertices) - 2)
    return total


def add_empty(col, name, loc, display_type="PLAIN_AXES", size=0.35):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = display_type
    e.empty_display_size = size
    e.location = loc
    col.objects.link(e)
    return e


def build_hardpoint_guides(stock_cls, kind, lamp=None):
    """Create non-exported reference empties matching sim/stock.ts so artists can snap accurately."""
    hp_col = ensure_collection("Hardpoints")
    # Clear existing hardpoints
    for o in list(hp_col.objects):
        bpy.data.objects.remove(o, do_unlink=True)

    add_empty(hp_col, "Ref_Origin_TrackTop", (0.0, 0.0, 0.0), "ARROWS", 0.5)
    if stock_cls not in STOCK_SPECS:
        if kind == "pantograph":
            add_empty(hp_col, "Ref_Pantograph_MountZ", (0.0, 0.0, PANTOGRAPH_MOUNT_Z), "PLAIN_AXES", 0.4)
            add_empty(hp_col, "Ref_Pantograph_ContactZ", (0.0, 0.0, PANTOGRAPH_CONTACT_Z), "PLAIN_AXES", 0.6)
        return hp_col

    s = STOCK_SPECS[stock_cls]
    half_w = s["width"] * 0.5
    body_half = (s["length"] - CAR_GAP) * 0.5

    add_empty(hp_col, "Ref_CabinFloor_Z062", (0.0, 0.0, CABIN_FLOOR_Z), "SINGLE_ARROW", 0.4)
    add_empty(hp_col, "Ref_DoorSill_Z057", (0.0, half_w, DOOR_SILL_Z), "PLAIN_AXES", 0.3)
    add_empty(hp_col, "Ref_DoorHead_Z263", (0.0, half_w, DOOR_HEAD_Z), "PLAIN_AXES", 0.3)
    add_empty(hp_col, "Ref_CabinCeiling_Z299", (0.0, 0.0, CABIN_CEILING_Z), "PLAIN_AXES", 0.4)
    add_empty(hp_col, "Ref_PlatformEdge_PlusY", (0.0, half_w + 0.08, CABIN_FLOOR_Z), "CUBE", 0.15)
    add_empty(hp_col, "Ref_PlatformEdge_MinusY", (0.0, -(half_w + 0.08), CABIN_FLOOR_Z), "CUBE", 0.15)

    if kind in ("cab", "mid"):
        add_empty(hp_col, "Ref_BodyEnd_InboardMinusX", (-body_half, 0.0, CABIN_FLOOR_Z), "PLAIN_AXES", 0.5)
        add_empty(hp_col, "Ref_BodyEnd_PlusX", (body_half, 0.0, CABIN_FLOOR_Z), "PLAIN_AXES", 0.5)
        if kind == "cab" and s.get("cab_extension", 0.0) > 0:
            ext_sign = 1.0 if lamp != "tail" else -1.0
            add_empty(hp_col, "Ref_CabExtension_End", (ext_sign * (body_half + s["cab_extension"]), 0.0, CABIN_FLOOR_Z), "PLAIN_AXES", 0.5)
        pan_x = -(body_half - 2.0) if (kind == "mid" or lamp != "tail") else (body_half - 2.0)
        add_empty(hp_col, "Ref_RoofWell_Centre", (pan_x, 0.0, PANTOGRAPH_MOUNT_Z), "CUBE", 0.4)
        doorways = canonical_doorways(stock_cls, kind)
        # Trail cab mirrors X for asymmetric D stock
        flip_x = -1.0 if (kind == "cab" and lamp == "tail" and stock_cls == "D") else 1.0
        for idx, (cx, dw, is_single) in enumerate(doorways):
            x = flip_x * cx
            e_p = add_empty(hp_col, f"Ref_DoorCentre_{idx:02d}_Plus", (x, half_w, (DOOR_SILL_Z + DOOR_HEAD_Z) * 0.5), "PLAIN_AXES", 0.35)
            e_p["door_width"] = dw
            e_p["single_door"] = is_single
            e_m = add_empty(hp_col, f"Ref_DoorCentre_{idx:02d}_Minus", (x, -half_w, (DOOR_SILL_Z + DOOR_HEAD_Z) * 0.5), "PLAIN_AXES", 0.35)
            e_m["door_width"] = dw
            e_m["single_door"] = is_single
    elif kind in ("roof-plain", "roof-well"):
        z = PANTOGRAPH_MOUNT_Z if kind == "roof-well" else s["roof_crown"]
        add_empty(hp_col, "Ref_RoofCentreTop", (0.0, 0.0, z), "PLAIN_AXES", 0.4)
        add_empty(hp_col, "Ref_WellSpan_MinusX", (-PANTOGRAPH_WELL_HALF, 0.0, z), "PLAIN_AXES", 0.3)
        add_empty(hp_col, "Ref_WellSpan_PlusX", (PANTOGRAPH_WELL_HALF, 0.0, z), "PLAIN_AXES", 0.3)

    # Hide Hardpoints from render so Eevee previews stay clean
    hp_col.hide_render = True
    return hp_col


def setup_studio_rig(bounds_min, bounds_max):
    """Create a clean StudioRig collection with balanced Eevee 5.3 lighting and a camera."""
    rig = ensure_collection("StudioRig")
    for o in list(rig.objects):
        bpy.data.objects.remove(o, do_unlink=True)

    mn = Vector(bounds_min)
    mx = Vector(bounds_max)
    center = (mn + mx) * 0.5
    size = mx - mn
    span = max(size.x, size.y, size.z, 1.0)

    # World neutral light-grey studio background
    scene = bpy.context.scene
    if scene.world is None:
        scene.world = bpy.data.worlds.new("TrainStudioWorld")
    scene.world.use_nodes = True
    nt = scene.world.node_tree
    bg = next((n for n in nt.nodes if n.type == "BACKGROUND"), None)
    if bg:
        bg.inputs[0].default_value = (0.16, 0.18, 0.22, 1.0)
        bg.inputs[1].default_value = 0.75

    def add_sun(name, energy, rot_deg):
        ld = bpy.data.lights.new(name, type="SUN")
        ld.energy = energy
        lo = bpy.data.objects.new(name, ld)
        lo.rotation_euler = Euler([math.radians(a) for a in rot_deg], "XYZ")
        rig.objects.link(lo)
        return lo

    add_sun("StudioKeySun", 2.8, (52, 12, -38))
    add_sun("StudioFillSun", 1.1, (65, -15, 135))
    add_sun("StudioRimSun", 0.9, (35, 0, -145))

    cam_data = bpy.data.cameras.new("StudioCamera")
    cam_data.lens = 42.0
    cam_data.clip_start = 0.05
    cam_data.clip_end = 500.0
    cam_obj = bpy.data.objects.new("StudioCamera", cam_data)
    rig.objects.link(cam_obj)
    scene.camera = cam_obj

    # Default 3/4 view aimed at center
    eye = center + Vector((span * 0.85, span * 0.75, span * 0.35))
    aim_camera(cam_obj, eye, center)
    return rig, cam_obj


def aim_camera(cam_obj, eye, target, lens=42.0):
    cam_obj.location = Vector(eye)
    direction = Vector(target) - Vector(eye)
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam_obj.data.lens = lens


def configure_eevee_render(width=1024, height=640):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0


def render_train_views(out_dir, kind, stock_cls, lamp, bounds_min, bounds_max, width=1024, height=640):
    """Render standardized Eevee studio views (exterior 3/4, side, cab front/interior, doorway)."""
    os.makedirs(out_dir, exist_ok=True)
    _, cam = setup_studio_rig(bounds_min, bounds_max)
    configure_eevee_render(width, height)

    mn = Vector(bounds_min)
    mx = Vector(bounds_max)
    center = (mn + mx) * 0.5
    size = mx - mn
    span = max(size.x, size.y, size.z, 1.0)

    views = []
    if kind == "cab":
        nose_sign = 1.0 if lamp != "tail" else -1.0
        nose_x = mx.x if nose_sign > 0 else mn.x
        # 1. Hero 3/4 nose view
        views.append((
            "three-quarter",
            Vector((nose_x + nose_sign * 5.2, 4.6, 2.6)),
            Vector((nose_x - nose_sign * 3.5, 0.0, 1.65)),
            40.0,
        ))
        # 2. Full side profile
        views.append((
            "side",
            Vector((center.x, max(size.x * 1.15, 16.0), 1.9)),
            Vector((center.x, 0.0, 1.6)),
            45.0,
        ))
        # 3. Cab front + driver door close-up
        views.append((
            "cab-front",
            Vector((nose_x + nose_sign * 3.4, 2.2, 1.95)),
            Vector((nose_x - nose_sign * 1.1, 0.0, 1.75)),
            42.0,
        ))
        # 4. Passenger doorway close-up (outer doorway near cab)
        door_x = nose_x - nose_sign * 5.2
        views.append((
            "doorway",
            Vector((door_x, 3.6, 1.75)),
            Vector((door_x, 1.2, 1.65)),
            45.0,
        ))
    elif kind == "mid":
        views.append((
            "three-quarter",
            Vector((center.x + size.x * 0.65, size.x * 0.55, 3.2)),
            Vector((center.x, 0.0, 1.6)),
            42.0,
        ))
        views.append((
            "side",
            Vector((center.x, max(size.x * 1.15, 15.0), 1.9)),
            Vector((center.x, 0.0, 1.6)),
            45.0,
        ))
        views.append((
            "doorway",
            Vector((0.0, 3.6, 1.75)),
            Vector((0.0, 1.2, 1.65)),
            45.0,
        ))
    else:
        views.append((
            "three-quarter",
            center + Vector((span * 1.1, span * 1.0, span * 0.55)),
            center,
            45.0,
        ))
        views.append((
            "side",
            Vector((center.x, max(span * 1.8, 3.0), center.z + 0.15)),
            center,
            45.0,
        ))

    rendered = {}
    for name, eye, target, lens in views:
        aim_camera(cam, eye, target, lens)
        out_path = os.path.join(out_dir, f"{name}.png")
        bpy.context.scene.render.filepath = out_path
        bpy.ops.render.render(write_still=True)
        rendered[name] = out_path
    return rendered
