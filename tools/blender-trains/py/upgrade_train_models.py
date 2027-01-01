"""Upgrade Blender 5.3 train .blend models to match real metro & Chinese cab references:
  1. Non-flat deeply recessed driver crew doors (real cut opening in cab-shell & lining,
     stepped rounded pocket, recessed drop-window, recessed aft grab-handle cavity,
     recessed latch cup, and twin recessed under-door boarding stirrup steps).
  2. Grooved recessed passenger doorways & sculpted multi-material plug-door leaves
     (rebuilds Train*DoorNN in place with exact curved bodyside profile, chamfered perimeter
     reveal grooves, true pierced rounded-corner window + stepped rubber gaskets, central
     meeting-edge rubber nosing, interior finger-pull pocket, grooved double kick-plate,
     service lock plate, exterior top rain-gutter drip rails, grooved threshold sills, and
     interior door-post brushed-metal grab handles — while cleaning up orphaned sub-meshes).
  3. Chinese metro driving desks, instruments, service cabinet and driver seat.

Idempotent: safe to re-run on already upgraded .blend files.
"""

import argparse
import math
import os
import sys
import bpy
import bmesh
import blf
import imbuf
import numpy as np
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    CAR_GAP,
    DOOR_PLUG_TRAVEL,
    DOOR_HEAD_Z,
    DOOR_SILL_Z,
    canonical_doorways,
    DOOR_NAME_RE,
    STOCK_SPECS,
    emit_json,
    ensure_collection,
    parse_script_args,
    triangle_count,
    world_bounds,
)


# ---------------------------------------------------------------------------
# Passenger screen fallback drawing
# ---------------------------------------------------------------------------

def _new_canvas(w, h, rgba=(0.04, 0.08, 0.14, 1.0)):
    buf = [0.0] * (w * h * 4)
    r, g, b, a = rgba
    for i in range(0, len(buf), 4):
        buf[i] = r
        buf[i + 1] = g
        buf[i + 2] = b
        buf[i + 3] = a
    return buf


def _fill_rect(buf, w, h, x0, y0, x1, y1, rgba):
    xa = max(0, int(min(x0, x1)))
    xb = min(w, int(max(x0, x1)))
    ya = max(0, int(min(y0, y1)))
    yb = min(h, int(max(y0, y1)))
    r, g, b, a = rgba
    for y in range(ya, yb):
        row = y * w * 4
        for x in range(xa, xb):
            idx = row + x * 4
            buf[idx] = r
            buf[idx + 1] = g
            buf[idx + 2] = b
            buf[idx + 3] = a


def _lettering(pixels, w, h, labels, scale=1, font=0):
    """Draw type at final resolution, independently of the diagram grid."""
    base = np.asarray(pixels, dtype=np.float32).reshape(h,w,4)
    if scale>1:
        base = base.repeat(scale,axis=0).repeat(scale,axis=1)
    layer = imbuf.new((w*scale,h*scale))
    with blf.bind_imbuf(font,layer):
        for x, y, size, text, color in labels:
            blf.size(font,size*scale)
            blf.position(font,x*scale,y*scale,0)
            blf.color(font,*color)
            blf.draw_buffer(font,text)
    with layer.with_buffer() as buf:
        ink = np.asarray(buf,dtype=np.float32)/255
        base[:,:,:3] = base[:,:,:3]*(1-ink[:,:,3:])+ink[:,:,:3]
    return base.ravel()


def _create_packed_image(name, w, h, pixels):
    old = bpy.data.images.get(name)
    if old is not None:
        bpy.data.images.remove(old)
    img = bpy.data.images.new(name, width=w, height=h, alpha=False, float_buffer=False)
    img.pixels.foreach_set(pixels)
    img.update()
    img.pack()
    return img


def _ensure_clear_panel_glass():
    """Ultra-clear low-opacity inspection glass so internal circuit breakers and gauges stay razor sharp."""
    mat = bpy.data.materials.get("cabPanelGlass")
    if mat is None:
        mat = bpy.data.materials.new("cabPanelGlass")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.48, 0.62, 0.70, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.04
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Alpha"].default_value = 0.12
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    if hasattr(mat, "blend_method"):
        mat.blend_method = "BLEND"
    mat.use_backface_culling = False
    return mat


def ensure_pbr_mat(name, base_color, roughness=0.45, metallic=0.0, emission=None, emission_strength=0.0, image=None):
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        if emission_strength > 0.0:
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    elif emission is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


STATIONS = ("River Park","Central","Museum","East Gate","University","Depot")


def _load_or_pack_screen_image(name, png_path, fallback_builder):
    """Load pre-rendered city-adaptive PNG (from render-default-screens.mjs) and pack into .blend."""
    old = bpy.data.images.get(name)
    if old is not None:
        bpy.data.images.remove(old)
    if png_path and os.path.isfile(png_path):
        img = bpy.data.images.load(png_path, check_existing=False)
        img.name = name
        img.pack()
        return img
    return fallback_builder()


def build_passenger_displays():
    # Prefer the exact Guangzhou Metro PNGs rendered by tools/blender-trains/render-default-screens.mjs
    # from game/src/render/trainScreenArt.ts so Blender, Train Studio, Web, and Unity share one source.
    repo_root = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
    screens_dir = os.path.join(repo_root, ".preview", "blender-trains", "screens")

    fonts = ("C:/Windows/Fonts/msyh.ttc","/System/Library/Fonts/PingFang.ttc",
             "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc")
    font = next((blf.load(f) for f in fonts if os.path.isfile(f)),0)
    cyan, white, amber = (.15,.89,.86,1),(.96,.99,1,1),(1,.75,.19,1)
    navy, dim = (.018,.076,.145,1),(.47,.62,.73,1)

    def fallback_route():
        w,h = 1536,224
        img = _new_canvas(w,h,navy)
        _fill_rect(img,w,h,0,0,340,h,(.018,.185,.285,1))
        _fill_rect(img,w,h,0,h-8,340,h,cyan)
        labels = [(32,156,29,"下一站   NEXT" if font else "NEXT STATION",cyan),
                  (29,44 if font else 79,44,"Gangding",white)]
        if font:
            labels.append((29,92,53,"岗顶",white))
        return _create_packed_image("MetroPassengerRoute",w,h,_lettering(img,w,h,labels,font=font))

    def fallback_tv():
        w,h = 640,384
        img = _new_canvas(w,h,navy)
        _fill_rect(img,w,h,0,0,w,56,(.07,.77,.92,1))
        labels = [(40,14,24,"Guangzhou Metro" if not font else "广州地铁",white)]
        return _create_packed_image("MetroPassengerSafety",w,h,_lettering(img,w,h,labels,font=font))

    def fallback_gangway():
        w,h = 1024,200
        img = _new_canvas(w,h,(.04,.05,.07,1))
        labels = [(280,92,46,"下一站：彩虹桥" if font else "Next station: Caihongqiao",amber)]
        return _create_packed_image("MetroPassengerGangway",w,h,_lettering(img,w,h,labels,font=font))

    route = _load_or_pack_screen_image(
        "MetroPassengerRoute",
        os.path.join(screens_dir, "MetroPassengerRoute.png"),
        fallback_route,
    )
    tv = _load_or_pack_screen_image(
        "MetroPassengerSafety",
        os.path.join(screens_dir, "MetroPassengerSafety.png"),
        fallback_tv,
    )
    gangway = _load_or_pack_screen_image(
        "MetroPassengerGangway",
        os.path.join(screens_dir, "MetroPassengerGangway.png"),
        fallback_gangway,
    )
    def fallback_map():
        w,h = 448,560
        img = _new_canvas(w,h,(.96,.97,.98,1))
        _fill_rect(img,w,h,0,h-64,w,h,(.90,.92,.94,1))
        labels = [(68,h-44,24,"广州地铁线网示意图" if font else "Metro Network Map",(.1,.12,.15,1))]
        return _create_packed_image("MetroPassengerNetworkMap",w,h,_lettering(img,w,h,labels,font=font))
    netmap = _load_or_pack_screen_image(
        "MetroPassengerNetworkMap",
        os.path.join(screens_dir, "MetroPassengerNetworkMap.png"),
        fallback_map,
    )
    ensure_pbr_mat("cabinRouteArtwork", white, .34, emission_strength=.52, image=route)
    ensure_pbr_mat("cabinTvArtwork", white, .34, emission_strength=.55, image=tv)
    ensure_pbr_mat("cabinGangwayArtwork", white, .22, emission_strength=.72, image=gangway)
    ensure_pbr_mat("cabinNetworkMap", white, .46, emission_strength=.12, image=netmap)


def build_floor_finishes():
    # Fine, repeatable flecks in matte non-slip vinyl. Use the original colour
    # separation between the centre aisle and outer bays.
    rng = np.random.default_rng(347)
    flecks = rng.normal(0,.016,(256,256,1))
    flecks += rng.choice([-.082,0,.11],(128,128,1),p=[.03,.94,.03]).repeat(2,0).repeat(2,1)
    for name, tint in (("cabinAisle",(.29,.345,.401)),("cabinFloor",(.345,.407,.475))):
        pixels = np.ones((256,256,4),dtype=np.float32)
        pixels[:,:,:3] = tint+flecks
        image = _create_packed_image("MetroVinyl_"+name,256,256,pixels.ravel())
        ensure_pbr_mat(name,(*tint,1),.72,image=image)


def ensure_upgrade_materials():
    """Ensure all cockpit/door PBR materials exist without clobbering runtime-bound material names."""
    from cab_art import ROOT

    def artwork(name, file):
        old = bpy.data.images.get(name)
        if old:
            bpy.data.images.remove(old)
        image = bpy.data.images.load(str(ROOT/file), check_existing=False)
        image.name = name
        image.pack()
        return image

    mfd_img = artwork("MetroCabMFDAtlas", "cab-displays.png")
    print_img = artwork("MetroCabPrint", "cab-print.png")
    ensure_pbr_mat(
        "driverCabDisplay",
        (0.05, 0.12, 0.22, 1.0),
        roughness=0.18,
        metallic=0.05,
        emission_strength=1.25,
        image=mfd_img,
    )

    mats = {
        "cabinDoorDecals": bpy.data.materials["cabinDoorDecals"],
        "cabinLight": ensure_pbr_mat("cabinLight",(.94,.97,1,1),.31,
                                     emission=(.92,.96,1,1),emission_strength=.85),
        "doorSatin": ensure_pbr_mat("doorSatin", (.49, .53, .56, 1), .32, .70),
        "trainBody": bpy.data.materials.get("trainBody") or ensure_pbr_mat("trainBody", (0.93, 0.947, 0.973, 1.0), 0.45, 0.05),
        "cabinLining": bpy.data.materials.get("cabinLining") or ensure_pbr_mat("cabinLining", (0.888, 0.888, 0.847, 1.0), 0.65, 0.0),
        "cabinBrushedMetal": ensure_pbr_mat("cabinBrushedMetal", (.55,.59,.62,1), .27, .80),
        "rubber": bpy.data.materials.get("rubber") or ensure_pbr_mat("rubber", (0.012, 0.014, 0.018, 1.0), 0.78, 0.04),
        "trainDark": bpy.data.materials.get("trainDark") or ensure_pbr_mat("trainDark", (0.025, 0.030, 0.038, 1.0), 0.45, 0.25),
        "darkSteel": bpy.data.materials.get("darkSteel") or ensure_pbr_mat("darkSteel", (0.055, 0.068, 0.085, 1.0), 0.50, 0.55),
        "steel": bpy.data.materials.get("steel") or ensure_pbr_mat("steel", (0.52, 0.56, 0.60, 1.0), 0.22, 0.92),
        "glass": bpy.data.materials.get("glass") or ensure_pbr_mat("glass", (0.39, 0.68, 0.79, 1.0), 0.06, 0.0),
        "cabPanelGlass": _ensure_clear_panel_glass(),
        "driverCabDisplay": bpy.data.materials["driverCabDisplay"],
        "dLowerWallGrey": ensure_pbr_mat("dLowerWallGrey", (0.20, 0.22, 0.245, 1.0), 0.52, 0.06),
        # Dedicated metro cockpit materials
        "cabConsoleWhite": ensure_pbr_mat("cabConsoleWhite", (0.86, 0.88, 0.90, 1.0), 0.34, 0.04),
        "cabConsoleSlate": ensure_pbr_mat("cabConsoleSlate", (0.11, 0.13, 0.16, 1.0), 0.42, 0.15),
        "cabSafetyYellow": ensure_pbr_mat("cabSafetyYellow", (0.94, 0.74, 0.04, 1.0), 0.32, 0.05),
        "cabEmergencyRed": ensure_pbr_mat("cabEmergencyRed", (0.82, 0.05, 0.04, 1.0), 0.28, 0.05, (0.9, 0.08, 0.05, 1.0), 0.15),
        "cabBreakerRed": ensure_pbr_mat("cabBreakerRed", (0.74, 0.08, 0.07, 1.0), 0.30, 0.05),
        "cabButtonBlue": ensure_pbr_mat("cabButtonBlue", (0.08, 0.40, 0.88, 1.0), 0.26, 0.05, (0.12, 0.50, 1.0, 1.0), 0.35),
        "cabButtonGreen": ensure_pbr_mat("cabButtonGreen", (0.08, 0.65, 0.22, 1.0), 0.28, 0.05, (0.12, 0.80, 0.28, 1.0), 0.30),
        "cabButtonAmber": ensure_pbr_mat("cabButtonAmber", (0.96, 0.68, 0.05, 1.0), 0.26, 0.05, (1.0, 0.72, 0.08, 1.0), 0.35),
        "cabGrabGreen": ensure_pbr_mat("cabGrabGreen", (0.04, 0.50, 0.22, 1.0), 0.38, 0.05),
        "cabGrabBlue": ensure_pbr_mat("cabGrabBlue", (0.08, 0.34, 0.72, 1.0), 0.30, 0.25),
        "cabSeatFabric": ensure_pbr_mat("cabSeatFabric", (0.16, 0.19, 0.26, 1.0), 0.84, 0.0),
        "cabPrint": ensure_pbr_mat("cabPrint", (1,1,1,1), .48, image=print_img),
    }
    return mats


# ---------------------------------------------------------------------------
# Geometry & BMesh Helpers
# ---------------------------------------------------------------------------

def set_smooth_by_angle(mesh, angle_deg=35.0):
    """Assign smooth shading on faces while marking sharp edges cleanly for Blender 5.3 / glTF."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.normal_update()
    thresh = math.radians(angle_deg)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) == 2:
            ang = e.calc_face_angle(0.0)
            e.smooth = ang < thresh
        else:
            e.smooth = False
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def add_box_to_bm(bm, center, size, mat_idx, rot_euler=(0.0, 0.0, 0.0), bevel=0.0, bevel_segs=None):
    """Add an oriented box (optionally beveled) directly into a BMesh with material index."""
    sx, sy, sz = size
    mat = Matrix.Translation(Vector(center)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((sx, sy, sz, 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    verts = ret["verts"]
    vset = set(verts)
    faces = [f for f in bm.faces if all(v in vset for v in f.verts)]
    for f in faces:
        f.material_index = mat_idx
    if bevel > 0.0:
        edges = list({e for f in faces for e in f.edges})
        segs = bevel_segs if bevel_segs is not None else (4 if bevel >= .006 else 2)
        res = bmesh.ops.bevel(bm, geom=edges, offset=bevel, offset_type="OFFSET", segments=segs, profile=0.5, affect="EDGES", clamp_overlap=True)
        for f in res.get("faces", []):
            f.material_index = mat_idx


def turned_part(bm, origin, axis, profile, material, steps=36):
    """Sweep a lathe profile of (axial distance, radius) around a local shaft."""
    origin = Vector(origin)
    rotation = Vector((0, 0, 1)).rotation_difference(Vector(axis).normalized())
    angles = [math.tau*i/steps for i in range(steps)]
    prev = None
    for height, radius in profile:
        ring = [bm.verts.new(origin + rotation @ Vector((radius*math.cos(a), radius*math.sin(a), height)))
                for a in angles]
        if prev:
            add_bridged_rings(bm, prev, ring, material)
        else:
            bm.faces.new(ring[::-1]).material_index = material
        prev = ring
    bm.faces.new(prev).material_index = material


def add_cylinder_to_bm(bm, p0, p1, radius, mat_idx, segments=32, cap_ends=True):
    """Add a cylinder spanning from p0 to p1 into BMesh."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    diff = v1 - v0
    length = diff.length
    if length < 1e-5:
        return
    mid = (v0 + v1) * 0.5
    q = Vector((0.0, 0.0, 1.0)).rotation_difference(diff.normalized())
    mat = Matrix.Translation(mid) @ q.to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=cap_ends,
        cap_tris=False,
        segments=segments,
        radius1=radius,
        radius2=radius,
        depth=length,
        matrix=mat,
    )
    vset = set(ret["verts"])
    for f in bm.faces:
        if all(v in vset for v in f.verts):
            f.material_index = mat_idx


def add_uv_quad_to_bm(bm, uv_layer, p00, p10, p11, p01, u0, v0, u1, v1, mat_idx):
    """Add a single UV-mapped quad face (counter-clockwise outward normal)."""
    verts = [bm.verts.new(Vector(p)) for p in (p00, p10, p11, p01)]
    face = bm.faces.new(verts)
    face.material_index = mat_idx
    uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
    for loop, uv in zip(face.loops, uvs):
        loop[uv_layer].uv = uv
    return face


def create_mesh_object(name, bm, mat_list, col, lod_min=None, smooth_angle=35.0, recalc_normals=True):
    mesh = bpy.data.meshes.new(name)
    for m in mat_list:
        mesh.materials.append(m)
    if recalc_normals:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth_by_angle(mesh, smooth_angle)
    obj = bpy.data.objects.new(name, mesh)
    obj["metro_upgrade_v1"] = True
    if lod_min:
        obj["metro_lod_min"] = lod_min
    col.objects.link(obj)
    return obj


def rounded_rect_ring(cx, cz, half_w, half_h, radius, corner_segs=4, edge_segs=4):
    """Return an ordered CCW list of (x, z) points around a rounded rectangle in XZ plane,
    including evenly subdivided points along all 4 straight edges so curved bodyside profiles stay silky-smooth."""
    r = min(radius, half_w * 0.9, half_h * 0.9)
    pts = []
    # Corners: BR, TR, TL, BL (CCW when viewing from -Y)
    corners = [
        (cx + half_w - r, cz - half_h + r, -math.pi * 0.5, 0.0),
        (cx + half_w - r, cz + half_h - r, 0.0, math.pi * 0.5),
        (cx - half_w + r, cz + half_h - r, math.pi * 0.5, math.pi),
        (cx - half_w + r, cz - half_h + r, math.pi, math.pi * 1.5),
    ]
    corner_arcs = []
    for ccx, ccz, a0, a1 in corners:
        arc = []
        for i in range(corner_segs + 1):
            a = a0 + (a1 - a0) * (i / corner_segs)
            arc.append((ccx + math.cos(a) * r, ccz + math.sin(a) * r))
        corner_arcs.append(arc)

    for ci in range(4):
        arc = corner_arcs[ci]
        nxt = corner_arcs[(ci + 1) % 4]
        pts.extend(arc)
        # Subdivide the straight segment connecting end of this corner arc to start of next corner arc
        p_start = arc[-1]
        p_end = nxt[0]
        for s in range(1, edge_segs):
            t = s / edge_segs
            pts.append((p_start[0] + (p_end[0] - p_start[0]) * t, p_start[1] + (p_end[1] - p_start[1]) * t))
    return pts


def passenger_end_fittings(stock, lamp, mats):
    """Trim both faces of the existing sealed cab partition and close rail ends."""
    col = ensure_collection("PassengerInterior")
    hardware = [mats[k] for k in ("doorSatin", "trainDark", "cabinLining", "cabConsoleSlate")]
    bm = bmesh.new()
    end = -1 if lamp == "tail" else 1
    spec = STOCK_SPECS[stock]
    seam = D_CAB_WALL if stock == "D" else spec["length"]/2 + spec["cab_extension"] - spec.get("cab_length", 2)
    for face, wall in ((-1,seam),(1,seam+.08)):
        def box(y,z,width,height,d,depth,mat,bevel=0):
            add_box_to_bm(bm, (end*(wall+face*d),end*y,z), (depth,width,height),mat,bevel=bevel)
        # Satin surround, three barrel hinges, lock rose and a returned lever.
        for s in (-1,1):
            box(s*.405,1.75,.02,2.24,.016,.028,0,.004)
            box(s*.356,1.76,.005,2.11,.030,.003,0)
        box(0,2.877,.83,.022,.016,.029,0,.004)
        for z in (.868,1.71,2.64):
            x = end*(wall+face*.034)
            add_cylinder_to_bm(bm,(x,end*.373,z-.048),(x,end*.373,z+.048),.012,0,24)
        box(-.284,1.57,.057,.166,.035,.033,0,.006)
        box(-.284,1.57,.037,.138,.052,.006,1,.002)
        box(-.284,1.605,.026,.026,.068,.033,0,.004)
        box(-.224,1.605,.143,.023,.086,.026,0,.008)
        box(0,1.034,.39,.192,.032,.008,0,.004)
        for i in range(7):
            box(0,.968+i*.022,.354,.011,.037,.005,3)
        if face > 0:
            continue
        # Keyed equipment hatches beside the passenger-facing door, with a
        # recessed louvred return.
        for s in (-1,1):
            box(s*.681,1.229,.414,.80,.007,.016,0,.007)
            box(s*.681,1.229,.404,.789,.016,.007,2,.003)
            box(s*.681,1.04,.296,.23,.021,.006,3)
            for i in range(9):
                box(s*.681,.94+i*.025,.29,.009,.027,.008,0)
            box(s*.538,1.508,.034,.057,.023,.012,1,.003)
            box(s*.538,1.508,.007,.031,.03,.005,0)
            # The longitudinal handrails end 150 mm short of the partition.
            if stock != "D":
                add_cylinder_to_bm(bm,(end*(seam-.155),s*.52,2.49),(end*seam,s*.52,2.49),.024,0,36)
            turned_part(bm,(end*seam,s*.52,2.49),(-end,0,0),
                        [(0,.045),(.013,.045),(.016,.041),(.016,.025)],3,48)
    create_mesh_object("metro-cab-partition-fittings",bm,hardware,col,lod_min="balanced")


def _whiten_d_driver_bulkhead(lamp, mats):
    """Keep Type D's passenger-facing bulkhead warm hardwood, while making the driver-facing cab wall white."""
    end = -1 if lamp == "tail" else 1
    lining = mats["cabinLining"]

    def ensure_slot(mesh, mat):
        for i, m in enumerate(mesh.materials):
            if m == mat or (m is not None and m.name == mat.name):
                return i
        mesh.materials.append(mat)
        return len(mesh.materials) - 1

    part = bpy.data.objects.get("d-driver-cab-partition")
    if part and part.type == "MESH":
        mesh = part.data
        mw = part.matrix_world
        rot = mw.to_3x3()
        l_idx = ensure_slot(mesh, lining)
        for p in mesh.polygons:
            n = (rot @ p.normal).normalized()
            c = mw @ p.center
            if end * n.x > 0.5 or end * c.x > D_CAB_WALL + 0.065:
                p.material_index = l_idx

    for obj in bpy.data.objects:
        if obj.type != "MESH" or not obj.name.startswith("driver-cab-crew-door"):
            continue
        mw = obj.matrix_world
        cx = sum((mw @ Vector(c)).x for c in obj.bound_box) / 8.0
        if end * cx > D_CAB_WALL + 0.04:
            mesh = obj.data
            if mesh.materials:
                for i in range(len(mesh.materials)):
                    mesh.materials[i] = lining
            else:
                mesh.materials.append(lining)


def cab_rear_bulkhead_panels(stock, lamp, mats):
    """Build driver-facing rear bulkhead circuit-breaker cabinets (clear glazed) and equipment panel doors.

    Reuses the driver console's high-detail gauge dials, rotary selector switches, collared
    illuminated pushbuttons, and packed Chinese labels (`cabPrint`) alongside sculpted 3D
    tilted-lever DIN-rail miniature circuit breakers across all 5 stocks (A, B, C, D, L).
    """
    for old_name in ("metro-cab-rear-panels", "metro-cab-rear-panel-details"):
        old = bpy.data.objects.get(old_name)
        if old is not None:
            bpy.data.objects.remove(old, do_unlink=True)

    if stock == "D":
        _whiten_d_driver_bulkhead(lamp, mats)

    from cab_art import LABELS

    col = ensure_collection("DriverCab")
    end = -1 if lamp == "tail" else 1
    spec = STOCK_SPECS[stock]
    seam = D_CAB_WALL if stock == "D" else spec["length"] / 2 + spec["cab_extension"] - spec.get("cab_length", 2)
    wall = seam + 0.08

    # Lateral clear span on each side of the center saloon door (door surround ends at |y|=0.415).
    y_in = 0.455
    y_out = {"A": 1.27, "B": 1.18, "C": 1.09, "D": 1.33, "L": 1.18}[stock]
    z_bot, z_top = 0.74, 2.48

    panel_mat_keys = (
        "cabConsoleWhite",   # 0: powder-coated cabinet frame & flush panel doors
        "trainDark",         # 1: crisp recessed shadow seams & dark breaker bodies
        "darkSteel",         # 2: deep recessed electrical cabinet backplate
        "cabConsoleSlate",   # 3: slate instrument / relay housing & louver recesses
        "doorSatin",         # 4: hinges, locks, DIN rails, collars, louver slats
        "cabinBrushedMetal", # 5: chrome cam-lock cylinders, terminals & escutcheons
        "rubber",            # 6: glazing gaskets & gauge collars
        "cabPanelGlass",     # 7: ultra-clear transparent inspection window glass
        "cabinLining",       # 8: recessed instrument fascia plate & pointer tips
        "cabGrabBlue",       # 9: blue circuit-breaker index bar & blue toggles
        "cabSafetyYellow",   # 10: yellow toggles / accents
        "cabBreakerRed",     # 11: static red breaker toggles & red switch caps
        "cabGrabGreen",      # 12: green switch/breaker caps
        "cabButtonGreen",    # 13: bright green illuminated switch caps
        "cabButtonBlue",     # 14: bright blue illuminated switch caps
        "cabPrint",          # 15: packed high-res gauges, Chinese labels & warning strips
    )
    panel_mats = [mats[k] for k in panel_mat_keys]
    bm_main = bmesh.new()
    bm_det = bmesh.new()
    prints = {bm_main: [], bm_det: []}

    # Wall-local coordinate helpers:
    # u = viewer's left-to-right when facing the rear bulkhead from inside the cab (+end * Y)
    # v = height (Z)
    # d = outward from bulkhead face into cab (+end * X)
    def pt(u, v, d):
        return Vector((end * (wall + d), end * u, v))

    def bx(bm, uc, vc, du, dv, d0, d1, mat_idx, bevel=0.0, rot_u=0.0, rot_v=0.0):
        rot = (
            Euler((rot_u, end * rot_v, 0.0), "XYZ")
            if (rot_u or rot_v) else (0.0, 0.0, 0.0)
        )
        add_box_to_bm(
            bm,
            pt(uc, vc, 0.5 * (d0 + d1)),
            (d1 - d0, du, dv),
            mat_idx,
            rot_euler=rot,
            bevel=bevel,
            bevel_segs=1 if bevel > 0 else None,
        )

    def add_glass_pane(bm, uc, vc, du, dv, d_plane, mat_idx):
        x = end * (wall + d_plane)
        y0, y1 = end * (uc - 0.5 * du), end * (uc + 0.5 * du)
        z0, z1 = vc - 0.5 * dv, vc + 0.5 * dv
        f = bm.faces.new([bm.verts.new(p) for p in ((x, y0, z0), (x, y1, z0), (x, y1, z1), (x, y0, z1))])
        f.material_index = mat_idx

    def stamp(bm, u, v, d, w, h, rect, disc=False):
        prints[bm].append((u, v, d, w, h, rect, 15, disc))

    def cn_label(bm, u, v, d, text, w=0.036):
        idx = LABELS.index(text)
        stamp(bm, u, v, d, w, w * 0.3125, (idx % 8 * 128, idx // 8 * 40, 128, 40))

    def cn_strip(bm, u, v, d, w, index):
        stamp(bm, u, v, d, w, w / 8.0, (index % 2 * 512, 240 + index // 2 * 64, 512, 64))

    def round_wall(bm, u, v, d_base, profile, mat_idx, steps=20):
        turned_part(bm, pt(u, v, d_base), (end, 0.0, 0.0), profile, mat_idx, steps)

    def frame_rect(bm, u0, u1, v0, v1, border, d0, d1, mat_idx, bevel=0.0):
        lo_u, hi_u = min(u0, u1), max(u0, u1)
        w, h = hi_u - lo_u, v1 - v0
        uc, vc = 0.5 * (lo_u + hi_u), 0.5 * (v0 + v1)
        bx(bm, uc, v1 - 0.5 * border, w, border, d0, d1, mat_idx, bevel=bevel)
        bx(bm, uc, v0 + 0.5 * border, w, border, d0, d1, mat_idx, bevel=bevel)
        ih = h - 2.0 * border
        if ih > 0.004:
            bx(bm, lo_u + 0.5 * border, vc, border, ih, d0, d1, mat_idx, bevel=bevel)
            bx(bm, hi_u - 0.5 * border, vc, border, ih, d0, d1, mat_idx, bevel=bevel)

    def add_hinges(bm, u_hinge, v_list, d_center=0.032):
        for vh in v_list:
            add_cylinder_to_bm(bm, pt(u_hinge, vh - 0.022, d_center), pt(u_hinge, vh + 0.022, d_center), 0.0045, 4, 10)

    def add_flush_lock(bm, u_lock, v_lock, d_face=0.033, chrome=True):
        """Sleek recessed metro cabinet quarter-turn cam lock (flush escutcheon + turned stud)."""
        round_wall(bm, u_lock, v_lock, d_face - 0.0005, [(0.0, 0.011), (0.0022, 0.0105), (0.003, 0.0085)], 5 if chrome else 4, 16)
        round_wall(bm, u_lock, v_lock, d_face + 0.0022, [(0.0, 0.0065), (0.0025, 0.006)], 1, 12)
        bx(bm, u_lock, v_lock, 0.0026, 0.0075, d_face + 0.0035, d_face + 0.0052, 5)

    def add_console_gauge(bm, u, v, d_base, r=0.044, white=False, with_label=True):
        """Exact driver-console turned dial gauge with high-res UV-mapped cabPrint dial face."""
        round_wall(bm, u, v, d_base, [(0.0, r), (0.009, r), (0.013, r * 0.94)], 6, 28)
        round_wall(bm, u, v, d_base, [(0.013, r * 0.91), (0.0145, r * 0.86)], 4, 28)
        stamp(bm, u, v, d_base + 0.015, r * 1.72, r * 1.72, (0 if white else 256, 368, 256, 256), disc=True)
        if with_label:
            cn_label(bm, u, v - r - 0.011, d_base + 0.0008, "电压表" if white else "压力表", w=0.046)

    def add_console_switch(bm, u, v, d_base, name=None, cap_mat=13, angle=None, scale=0.72):
        """Scaled-down driver-console rotary selector switch or collared illuminated pushbutton."""
        s = scale
        if angle is not None:
            # Brushed escutcheon + printed 关/开/自动 dial + turned collar + angled wing knob + white tip
            bx(bm, u, v, 0.042 * s, 0.036 * s, d_base, d_base + 0.004 * s, 5, bevel=0.0008)
            stamp(bm, u, v, d_base + 0.0044 * s, 0.040 * s, 0.034 * s, (768, 864, 256, 160))
            round_wall(bm, u, v, d_base + 0.004 * s, [(0.0, 0.0125 * s), (0.008 * s, 0.0115 * s)], 6, 16)
            bx(bm, u, v, 0.0095 * s, 0.031 * s, d_base + 0.011 * s, d_base + 0.025 * s, 1, bevel=0.0012, rot_u=end * angle)
            # Pointer tip along rotated vertical axis
            tip_u = u - math.sin(angle) * (0.010 * s)
            tip_v = v + math.cos(angle) * (0.010 * s)
            bx(bm, tip_u, tip_v, 0.0038 * s, 0.005 * s, d_base + 0.0248 * s, d_base + 0.0262 * s, 8, rot_u=end * angle)
        else:
            # Turned satin collar + colored illuminated plunger cap
            round_wall(bm, u, v, d_base, [(0.0, 0.0165 * s), (0.0035 * s, 0.0165 * s), (0.0055 * s, 0.0145 * s)], 4, 18)
            round_wall(bm, u, v, d_base, [(0.0055 * s, 0.0125 * s), (0.009 * s, 0.0112 * s)], cap_mat, 18)
            if cap_mat in (13, 14):
                round_wall(bm, u, v, d_base, [(0.009 * s, 0.008 * s), (0.0098 * s, 0.007 * s)], 8, 14)
        if name:
            cn_label(bm, u, v - 0.026 * s, d_base + 0.0008, name, w=0.044 * s)

    def add_sculpted_mcb_row(u0, u1, v_rail, d_back, count, pattern, label_names=None):
        """Sculpted 3D DIN-rail miniature circuit breakers with stepped housings, terminals & tilted toggle levers."""
        lo_u, hi_u = min(u0, u1), max(u0, u1)
        span = hi_u - lo_u - 0.036
        if span <= 0.06 or count < 2:
            return
        uc = 0.5 * (lo_u + hi_u)
        # Brushed-metal DIN rail + dark mounting shadow bar
        bx(bm_det, uc, v_rail, span + 0.024, 0.026, d_back, d_back + 0.0035, 4)
        pitch = span / count
        bw = min(0.030, pitch * 0.84)
        bh = 0.072
        for i in range(count):
            bu = lo_u + 0.018 + (i + 0.5) * pitch
            tmat, is_on = pattern[i % len(pattern)]
            # Lower molded casing + stepped front escutcheon shoulder
            bx(bm_det, bu, v_rail, bw, bh, d_back + 0.002, d_back + 0.0115, 1 if i % 2 == 0 else 3, bevel=0.0008)
            bx(bm_det, bu, v_rail, bw * 0.94, bh * 0.54, d_back + 0.011, d_back + 0.016, 3 if i % 2 == 0 else 1, bevel=0.0008)
            # Upper & lower brass/chrome terminal screw recesses
            for tv in (v_rail + bh * 0.38, v_rail - bh * 0.38):
                bx(bm_det, bu, tv, bw * 0.48, 0.008, d_back + 0.0105, d_back + 0.0125, 5)
            # Status trip-flag window (green=ON, red=OFF/tripped)
            bx(bm_det, bu, v_rail + 0.013, bw * 0.44, 0.006, d_back + 0.0155, d_back + 0.017, 13 if is_on else 11)
            # Real 3D angled MCB toggle lever arm + flared finger lip (tilted up=+28 deg ON, down=-28 deg OFF)
            tilt = math.radians(-26.0 if is_on else 26.0)
            lv_v = v_rail - 0.003 + (0.004 if is_on else -0.004)
            bx(bm_det, bu, lv_v, bw * 0.58, 0.007, d_back + 0.014, d_back + 0.0235, tmat, bevel=0.0008, rot_v=tilt)
            bx(bm_det, bu, lv_v + (0.0035 if is_on else -0.0035), bw * 0.64, 0.0085, d_back + 0.0215, d_back + 0.0245, tmat, bevel=0.0008)
        if label_names:
            # Crisp printed Chinese circuit legend strip directly under the DIN rail
            n_lbl = min(len(label_names), max(3, int(span / 0.088)))
            for k in range(n_lbl):
                lu = lo_u + 0.018 + (k + 0.5) * (span / n_lbl)
                cn_label(bm_det, lu, v_rail - bh * 0.5 - 0.011, d_back + 0.003, label_names[k % len(label_names)], w=0.056)

    def add_glazed_door(u0, u1, v0, v1, side_sign):
        """Recessed cabinet cavity + hinged steel bezel + rubber gasket + ultra-clear glass + cam lock."""
        lo_u, hi_u = min(u0, u1), max(u0, u1)
        w, h = hi_u - lo_u, v1 - v0
        uc, vc = 0.5 * (lo_u + hi_u), 0.5 * (v0 + v1)
        # Deep recessed slate-dark equipment backplate
        bx(bm_main, uc, vc, w - 0.004, h - 0.004, 0.003, 0.008, 2)
        # Recessed perimeter dark shadow reveal
        frame_rect(bm_main, lo_u, hi_u, v0, v1, 0.0045, 0.022, 0.031, 1)
        # Hinged off-white steel window door frame
        du0, du1 = lo_u + 0.004, hi_u - 0.004
        dv0, dv1 = v0 + 0.004, v1 - 0.004
        frame_w = 0.022
        frame_rect(bm_main, du0, du1, dv0, dv1, frame_w, 0.027, 0.0355, 0, bevel=0.0014)
        # Thin black rubber glazing gasket
        gu0, gu1 = du0 + frame_w - 0.001, du1 - frame_w + 0.001
        gv0, gv1 = dv0 + frame_w - 0.001, dv1 - frame_w + 0.001
        gasket = 0.007
        frame_rect(bm_main, gu0, gu1, gv0, gv1, gasket, 0.0285, 0.0345, 6)
        # Ultra-clear single-layer glass cover
        gw = max(0.02, (gu1 - gu0) - 2.0 * gasket + 0.004)
        gh = max(0.02, (gv1 - gv0) - 2.0 * gasket + 0.004)
        add_glass_pane(bm_main, uc, vc, gw, gh, 0.032, 7)
        u_outer = hi_u - 0.009 if side_sign > 0 else lo_u + 0.009
        u_inner = lo_u + 0.015 if side_sign > 0 else hi_u - 0.015
        add_hinges(bm_main, u_outer, (v0 + 0.075, v1 - 0.075), d_center=0.033)
        add_flush_lock(bm_main, u_inner, vc, d_face=0.0355, chrome=True)
        return (gu0 + gasket, gu1 - gasket, gv0 + gasket, gv1 - gasket)

    def add_access_panel_door(u0, u1, v0, v1, side_sign, title=None, with_vent=False, with_pull=False, strip_idx=None):
        """Sleek flush powder-coated steel equipment door (Type A cabinet style) with flush locks & labels."""
        lo_u, hi_u = min(u0, u1), max(u0, u1)
        w, h = hi_u - lo_u, v1 - v0
        uc, vc = 0.5 * (lo_u + hi_u), 0.5 * (v0 + v1)
        bx(bm_main, uc, vc, w - 0.002, h - 0.002, 0.005, 0.025, 1)
        gap = 0.0045
        dw, dh = w - 2.0 * gap, h - 2.0 * gap
        bx(bm_main, uc, vc, dw, dh, 0.024, 0.0335, 0, bevel=0.002)
        u_outer = hi_u - 0.010 if side_sign > 0 else lo_u + 0.010
        u_inner = lo_u + 0.030 if side_sign > 0 else hi_u - 0.030
        add_hinges(bm_main, u_outer, (v0 + 0.10, v1 - 0.10), d_center=0.033)
        if h > 0.56:
            add_flush_lock(bm_main, u_inner, v1 - 0.11, d_face=0.0335, chrome=False)
            add_flush_lock(bm_main, u_inner, v0 + 0.14, d_face=0.0335, chrome=False)
        else:
            add_flush_lock(bm_main, u_inner, vc, d_face=0.0335, chrome=False)
        if title:
            cn_label(bm_det, uc, v1 - 0.068, 0.0342, title, w=0.105)
        if strip_idx is not None:
            cn_strip(bm_det, uc, v1 - 0.125, 0.0342, min(dw - 0.12, 0.24), strip_idx)
        if with_pull:
            # Type-A equipment-cabinet style recessed rubber pull pocket + satin bar
            pull_u = u_inner + (0.045 if side_sign > 0 else -0.045)
            bx(bm_main, pull_u, vc, 0.036, 0.098, 0.031, 0.035, 6, bevel=0.002)
            bx(bm_main, pull_u, vc, 0.012, 0.072, 0.0335, 0.039, 4, bevel=0.002)
        if with_vent:
            # Clean recessed fine louver slots (matching Type A equipment cabinet aesthetic)
            vw = min(dw - 0.14, 0.36)
            for j in range(9):
                bx(bm_det, uc, v0 + 0.085 + j * 0.013, vw, 0.0055, 0.033, 0.036, 1)

    # ------------------------------------------------------------------
    # LEFT FLANK (u < 0): Primary Glazed Circuit Breaker & Gauge Cabinet
    # ------------------------------------------------------------------
    lu0, lu1 = -y_out, -y_in
    lw, luc = lu1 - lu0, 0.5 * (lu0 + lu1)
    bx(bm_main, luc, 0.5 * (z_bot + z_top), lw + 0.006, (z_top - z_bot) + 0.006, 0.001, 0.006, 1)
    frame_rect(bm_main, lu0, lu1, z_bot, z_top, 0.020, 0.005, 0.032, 0, bevel=0.0018)
    bx(bm_main, luc, 1.98, lw - 0.040, 0.020, 0.005, 0.032, 0, bevel=0.0014)
    bx(bm_main, luc, 1.49, lw - 0.040, 0.020, 0.005, 0.032, 0, bevel=0.0014)

    # Top bay (z = 1.990..2.460): Glazed Sculpted MCB Circuit Breaker Cabinet
    iu0, iu1, iv0, iv1 = add_glazed_door(lu0 + 0.020, lu1 - 0.020, 1.990, z_top - 0.020, side_sign=-1)
    n_mcb = max(8, min(12, int(round((iu1 - iu0) / 0.052))))
    add_sculpted_mcb_row(
        iu0, iu1, iv1 - 0.072, 0.008, n_mcb,
        ((0, True), (0, True), (11, True), (0, True), (9, True), (9, True), (0, False), (10, True), (0, True), (12, True)),
        ("主断合", "高速合", "受电弓升", "空调开", "客室照明", "门模式"),
    )
    add_sculpted_mcb_row(
        iu0, iu1, iv0 + 0.145, 0.008, n_mcb,
        ((9, True), (0, True), (0, True), (12, True), (0, True), (0, False), (11, True), (11, True), (0, True), (9, True)),
        ("停放制动", "制动缓解", "强迫缓解", "窗加热", "电加热", "蜂鸣器"),
    )
    # Blue index header bar + yellow safety strip at bottom of upper glazed cabinet (matching Image 2)
    sw = max(0.12, (iu1 - iu0) - 0.024)
    bx(bm_det, 0.5 * (iu0 + iu1), iv0 + 0.028, sw, 0.028, 0.0085, 0.0115, 9)
    cn_strip(bm_det, 0.5 * (iu0 + iu1), iv0 + 0.028, 0.0122, min(sw * 0.48, 0.22), 3)

    # Middle bay (z = 1.500..1.970): Split Glazed Switch/Relay Cabinet (outer) + Console Gauges & Switches (inner)
    m_in = lu1 - 0.020
    m_out = lu0 + 0.020
    m_split = m_in - 0.46 * (m_in - m_out)
    bx(bm_main, m_split, 1.735, 0.016, 1.970 - 1.500, 0.005, 0.032, 0, bevel=0.001)
    # Inner sub-bay: light instrument panel with 2 real driver-console gauges + scaled console rotary/pushbutton column
    sub_u0, sub_u1 = m_split + 0.008, m_in
    sub_w = sub_u1 - sub_u0
    sub_uc = 0.5 * (sub_u0 + sub_u1)
    bx(bm_main, sub_uc, 1.735, sub_w, 1.970 - 1.500, 0.006, 0.014, 8)
    g_u = sub_u1 - min(0.072, sub_w * 0.32)
    g_r = min(0.044, sub_w * 0.19)
    add_console_gauge(bm_det, g_u, 1.855, 0.014, r=g_r, white=True, with_label=True)
    add_console_gauge(bm_det, g_u, 1.650, 0.014, r=g_r, white=False, with_label=True)
    # Scaled-down driver-console rotary switches & illuminated pushbuttons beside the gauges
    sw_u = sub_u0 + min(0.062, sub_w * 0.27)
    add_console_switch(bm_det, sw_u, 1.895, 0.014, "门模式", angle=0.65, scale=0.68)
    add_console_switch(bm_det, sw_u, 1.805, 0.014, "客室照明", angle=0.0, scale=0.68)
    add_console_switch(bm_det, sw_u, 1.715, 0.014, "灯测试", cap_mat=13, scale=0.72)
    add_console_switch(bm_det, sw_u, 1.625, 0.014, "复位", cap_mat=11, scale=0.72)
    add_console_switch(bm_det, sw_u, 1.545, 0.014, "备用", cap_mat=14, scale=0.72)

    # Outer sub-bay: square glazed relay & auxiliary switch inspection window
    gu_0, gu_1, gv_0, gv_1 = add_glazed_door(m_out, m_split - 0.008, 1.500, 1.970, side_sign=-1)
    gc_u = 0.5 * (gu_0 + gu_1)
    gw_in = max(0.08, gu_1 - gu_0)
    # Borrowed scaled console rotary switches + pushbuttons + relay rail inside glazed box
    bx(bm_det, gc_u, 1.735, gw_in - 0.012, (gv_1 - gv_0) - 0.016, 0.008, 0.012, 3)
    n_mid_sw = 3 if gw_in >= 0.22 else 2
    mid_labels = ("高速合", "高速分", "受电弓降")
    mid_angles = (0.55, -0.55, 0.0)
    for k in range(n_mid_sw):
        su = gu_0 + (k + 0.5) * (gw_in / n_mid_sw)
        add_console_switch(bm_det, su, 1.845, 0.012, mid_labels[k], angle=mid_angles[k], scale=0.62)
        add_console_switch(bm_det, su, 1.735, 0.012, ("空调开", "空调关", "强迫缓解")[k], cap_mat=(13, 11, 14)[k], scale=0.64)
    # Compact lower DIN terminal block + printed label
    bx(bm_det, gc_u, 1.620, gw_in - 0.028, 0.044, 0.012, 0.020, 1, bevel=0.001)
    bx(bm_det, gc_u, 1.620, gw_in - 0.036, 0.012, 0.0195, 0.0215, 4)
    cn_label(bm_det, gc_u, 1.568, 0.0126, "辅助设备", w=0.072)

    # Lower bay (z = 0.760..1.480): Flush Equipment Access Panel Door
    add_access_panel_door(
        lu0 + 0.020, lu1 - 0.020, z_bot + 0.020, 1.480,
        side_sign=-1, title="电气柜", with_vent=True, with_pull=True, strip_idx=3,
    )

    # ------------------------------------------------------------------
    # RIGHT FLANK (u > 0): Glazed Auxiliary Switch/Breaker Bay + Twin Panel Doors
    # ------------------------------------------------------------------
    ru0, ru1 = y_in, y_out
    rw, ruc = ru1 - ru0, 0.5 * (ru0 + ru1)
    bx(bm_main, ruc, 0.5 * (z_bot + z_top), rw + 0.006, (z_top - z_bot) + 0.006, 0.001, 0.006, 1)
    frame_rect(bm_main, ru0, ru1, z_bot, z_top, 0.020, 0.005, 0.032, 0, bevel=0.0018)
    bx(bm_main, ruc, 1.92, rw - 0.040, 0.020, 0.005, 0.032, 0, bevel=0.0014)
    bx(bm_main, ruc, 1.36, rw - 0.040, 0.020, 0.005, 0.032, 0, bevel=0.0014)

    # Upper bay (z = 1.930..2.460): Glazed Auxiliary Breaker & Switch Panel
    au0, au1, av0, av1 = add_glazed_door(ru0 + 0.020, ru1 - 0.020, 1.930, z_top - 0.020, side_sign=1)
    n_aux = max(7, min(11, int(round((au1 - au0) / 0.056))))
    add_sculpted_mcb_row(
        au0, au1, av1 - 0.075, 0.008, n_aux,
        ((0, True), (9, True), (0, True), (0, True), (11, True), (0, False), (12, True), (0, True), (9, True)),
        ("广播", "对讲", "调度", "监听", "司机室通风"),
    )
    # Row of 4 scaled driver-console switches (rotary + illuminated pushbuttons) below the DIN rail
    aux_span = max(0.14, (au1 - au0) - 0.03)
    n_aux_sw = 5 if aux_span >= 0.48 else 4
    aux_sw_defs = (
        ("司机室通风", 0.65, None),
        ("雨刮器", -0.60, None),
        ("钥匙", 0.0, None),
        ("广播", None, 13),
        ("对讲", None, 14),
    )
    for k in range(n_aux_sw):
        su = au0 + 0.015 + (k + 0.5) * (aux_span / n_aux_sw)
        sname, sang, scap = aux_sw_defs[k]
        add_console_switch(bm_det, su, av0 + 0.138, 0.0085, sname, cap_mat=scap or 13, angle=sang, scale=0.68)
    # Yellow Chinese safety strip at the bottom inside the glazed door
    cn_strip(bm_det, 0.5 * (au0 + au1), av0 + 0.036, 0.0095, min(aux_span * 0.66, 0.28), 2)

    # Middle bay (z = 1.370..1.910): Upper Flush Service Access Door
    add_access_panel_door(
        ru0 + 0.020, ru1 - 0.020, 1.370, 1.910,
        side_sign=1, title="检修盖板", with_pull=True,
    )

    # Lower bay (z = 0.760..1.350): Lower Equipment Locker Door
    add_access_panel_door(
        ru0 + 0.020, ru1 - 0.020, z_bot + 0.020, 1.350,
        side_sign=1, title="应急用品", with_vent=True, with_pull=True,
    )

    # Finalize UV-mapped printed faces (dials, labels, warning strips) on both BMs
    # Note: recalc_face_normals BEFORE adding planar UV faces so they keep exact outward normal +end * X
    bmesh.ops.recalc_face_normals(bm_det, faces=bm_det.faces)
    for bm in (bm_main, bm_det):
        if not prints[bm]:
            continue
        uv_layer = bm.loops.layers.uv.new("UVMap")
        iw, ih = panel_mats[15].node_tree.nodes.get("Image Texture").image.size
        for u, v, d, w, h, (px0, py0, pw, ph), mi, disc in prints[bm]:
            corners = (
                [(math.cos(i * math.tau / 32), math.sin(i * math.tau / 32)) for i in range(32)]
                if disc else [(-1, -1), (1, -1), (1, 1), (-1, 1)]
            )
            verts = [bm.verts.new(pt(u + a * w * 0.5, v + b * h * 0.5, d)) for a, b in corners]
            face = bm.faces.new(verts)
            face.material_index = mi
            for loop, (a, b) in zip(face.loops, corners):
                loop[uv_layer].uv = (
                    (px0 + pw * 0.5 + a * (pw * 0.5 - 2)) / iw,
                    1.0 - (py0 + ph * 0.5 - b * (ph * 0.5 - 2)) / ih,
                )

    obj_main = create_mesh_object("metro-cab-rear-panels", bm_main, panel_mats, col, recalc_normals=False)
    obj_det = create_mesh_object("metro-cab-rear-panel-details", bm_det, panel_mats, col, lod_min="balanced", recalc_normals=False)
    return {
        "rear_panels_tris": triangle_count([obj_main]),
        "rear_details_tris": triangle_count([obj_det]),
    }


def fix_interior_livery_materials(stock, mats):
    """Ensure exterior trainBody material (which receives city livery stripes/bands) never
    appears on interior cabin walls, cab linings, or interior display housings.

    Reassigns strictly interior surfaces from trainBody -> cabinLining while leaving all
    exterior skin faces 100% untouched:
      1. driver-cab-lining (all cab cars): entire mesh is an inward-facing interior shell.
      2. *-car-window-panel* / Mesh_10 / Mesh_33 / Mesh_38: inward saloon faces only.
      3. cabin-tv-housing*, cabin-route-display-housing*, metro-gangway-display-housing*:
         interior passenger display enclosures.
      4. metro-crew-door-recessed-surround: strictly inward-facing cab pocket trim only.
    """
    half_w = STOCK_SPECS[stock]["width"] * 0.5
    lining_mat = mats["cabinLining"]

    def ensure_mat_slot(mesh, mat):
        for i, m in enumerate(mesh.materials):
            if m == mat or (m is not None and m.name == mat.name):
                return i
        mesh.materials.append(mat)
        return len(mesh.materials) - 1

    def replace_all_trainbody(obj):
        mesh = obj.data
        changed = 0
        for i, m in enumerate(mesh.materials):
            if m is not None and m.name == "trainBody":
                mesh.materials[i] = lining_mat
                changed += 1
        return changed

    stats = {"whole_objs": 0, "reassigned_faces": 0}
    for obj in bpy.data.objects:
        if obj.type != "MESH" or not obj.data.materials:
            continue
        base = obj.name.split(".")[0]
        has_tb = any(m is not None and m.name == "trainBody" for m in obj.data.materials)
        if not has_tb:
            continue

        # 1 & 3: Whole interior objects that must never carry exterior livery paint
        if base in (
            "driver-cab-lining",
            "cabin-tv-housing",
            "cabin-route-display-housing",
            "metro-gangway-display-housing",
        ):
            if replace_all_trainbody(obj):
                stats["whole_objs"] += 1
            continue

        # 2: Car window panels (6 cm wall between exterior skin and interior saloon)
        if base.endswith("-car-window-panel") or base in ("Mesh_10", "Mesh_33", "Mesh_38"):
            mesh = obj.data
            mw = obj.matrix_world
            rot = mw.to_3x3()
            tb_idxs = {i for i, m in enumerate(mesh.materials) if m is not None and m.name == "trainBody"}
            inward_polys = []
            for p in mesh.polygons:
                if p.material_index not in tb_idxs:
                    continue
                c = mw @ p.center
                n = (rot @ p.normal).normalized()
                ay = abs(c.y)
                s_dot = (1.0 if c.y >= 0.0 else -1.0) * n.y
                # Interior wall face (|y| ~ half_w - 0.06, facing inward) or strictly inner edge
                if ay < half_w - 0.032 and (s_dot < -0.25 or ay < half_w - 0.045):
                    inward_polys.append(p)
            if inward_polys:
                l_idx = ensure_mat_slot(mesh, lining_mat)
                for p in inward_polys:
                    p.material_index = l_idx
                stats["reassigned_faces"] += len(inward_polys)
            continue

        # 4: Recessed crew door surround — inward interior pocket faces inside the cab
        if base == "metro-crew-door-recessed-surround":
            mesh = obj.data
            mw = obj.matrix_world
            rot = mw.to_3x3()
            tb_idxs = {i for i, m in enumerate(mesh.materials) if m is not None and m.name == "trainBody"}
            inward_polys = []
            for p in mesh.polygons:
                if p.material_index not in tb_idxs:
                    continue
                c = mw @ p.center
                n = (rot @ p.normal).normalized()
                ay = abs(c.y)
                s_dot = (1.0 if c.y >= 0.0 else -1.0) * n.y
                if (s_dot < -0.45 and ay < half_w - 0.020) or (ay < half_w - 0.045 and s_dot < 0.20):
                    inward_polys.append(p)
            if inward_polys:
                l_idx = ensure_mat_slot(mesh, lining_mat)
                for p in inward_polys:
                    p.material_index = l_idx
                stats["reassigned_faces"] += len(inward_polys)

    return stats


def end_bench_windows(stock, lamp, mats):
    """Glaze the blank short bays beside the A/B cab, like the C/L end seats."""
    spec = STOCK_SPECS[stock]
    edge = spec["length"]/2 + spec["cab_extension"] - 2
    bay = max(c[0] + c[1]/2 for c in canonical_doorways(stock, "cab"))
    cx = (edge + bay)/2 * (-1 if lamp == "tail" else 1)
    skin = spec["width"]/2
    # Only remove the two solid wall inserts. Never cut into the seat or cab.
    for obj in list(bpy.data.objects):
        if obj.type != "MESH" or obj.active_material != mats["trainBody"]:
            continue
        centre = obj.matrix_world @ (sum((Vector(v) for v in obj.bound_box), Vector())/8)
        if (abs(centre.x-cx) < .002 and abs(abs(centre.y)-skin+.03) < .002
                and abs(centre.z-2.115) < .002 and abs(obj.dimensions.x-(edge-bay)) < .002):
            bpy.data.objects.remove(obj, do_unlink=True)

    bm = bmesh.new()
    for side in (-1, 1):
        prev = None
        for w, h, radius, depth, mat in (
            ((edge-bay)/2, .515, 0, 0, 0),
            (.578, .426, .095, 0, 0), (.563, .411, .08, -.006, 1),
            (.543, .391, .06, -.006, 1), (.531, .379, .048, .018, 1),
            (.531, .379, .048, .042, 1), (.554, .402, .071, .064, 1),
            (.571, .419, .088, .064, 2), (.578, .426, .095, .06, 2),
            ((edge-bay)/2, .515, 0, .06, 3)):
            ring = [bm.verts.new((x,side*(skin-depth),z))
                    for x,z in rounded_rect_ring(cx,2.115,w,h,radius,6,1)]
            if prev:
                add_bridged_rings(bm, prev, ring, mat)
            else:
                start = ring
            prev = ring
        add_bridged_rings(bm, prev, start, 0)
        bm.faces.new([bm.verts.new((x,side*(skin-.028),z))
                      for x,z in rounded_rect_ring(cx,2.115,.535,.383,.052,6,1)]).material_index = 4
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=.00001)
    create_mesh_object("metro-end-bench-window", bm,
                       [mats[k] for k in ("trainBody","rubber","doorSatin","cabinLining","glass")],
                       ensure_collection("TrainBody"))


def cab_side_lights(mats):
    """Replace Type C's opaque side-window blocks with sealed drop lights."""
    scene = bpy.context.scene
    end = -1 if scene["metro_train_lamp"] == "tail" else 1
    cx = end * (STOCK_SPECS["C"]["length"]/2 + STOCK_SPECS["C"]["cab_extension"] - 1.48)
    if not scene.get("metro_c_side_cut"):
        for obj in list(bpy.data.objects):
            if obj.name.startswith("c-cab-side-window"):
                bpy.data.objects.remove(obj,do_unlink=True)
            elif obj.name in ("cab-shell","driver-cab-lining","cab-face-paint","c-cab-cheek-paint"):
                cut_rectangular_side_opening(obj,cx-.296,cx+.296,1.734,2.466,1.1)
        scene["metro_c_side_cut"] = True
    bm = bmesh.new()
    for side in (-1,1):
        prev = None
        for w,h,r,y,mat in ((.338,.411,.052,1.291,0),(.338,.411,.052,1.309,0),
                            (.306,.379,.068,1.309,0),(.277,.35,.055,1.293,1),
                            (.277,.35,.055,1.268,1),(.335,.408,.055,1.268,1),
                            (.335,.408,.055,1.291,0)):
            ring = [bm.verts.new((x,side*y,z)) for x,z in rounded_rect_ring(cx,2.1,w,h,r,6,1)]
            if prev:
                add_bridged_rings(bm,prev,ring,mat)
            else:
                start = ring
            prev = ring
        add_bridged_rings(bm,prev,start,0)
        bm.faces.new([bm.verts.new((x,side*1.281,z)) for x,z in rounded_rect_ring(cx,2.1,.28,.353,.055,6,1)]).material_index = 2
        add_box_to_bm(bm,(cx,side*1.285,2.064),(.574,.036,.027),1)
        add_box_to_bm(bm,(cx,side*1.283,2.074),(.574,.038,.008),0)
    create_mesh_object("metro-cab-drop-light",bm,[mats["doorSatin"],mats["rubber"],mats["glass"]],
                       ensure_collection("DriverCab"))


def add_bridged_rings(bm, ring_a, ring_b, mat_idx, flip=False):
    """Create quad strip bridging two equal-length closed vertex loops."""
    n = len(ring_a)
    for i in range(n):
        j = (i + 1) % n
        quad = (ring_a[i], ring_a[j], ring_b[j], ring_b[i])
        if flip:
            quad = (ring_a[i], ring_b[i], ring_b[j], ring_a[j])
        try:
            f = bm.faces.new(quad)
            f.material_index = mat_idx
        except ValueError:
            pass


# ---------------------------------------------------------------------------
# Bodyside Profile Sampler (exact match for A, B, C, D, L)
# ---------------------------------------------------------------------------

def imported_bodyside_profile(stock_cls):
    """Return the outer |Y|(z) curve independently of the previously inset doors."""
    spec = STOCK_SPECS.get(stock_cls, STOCK_SPECS["A"])
    half_w = spec["width"] * 0.5

    if stock_cls == "D":
        # Match DTrainShell.dHalfWidth including the reverse curve at the crown.
        def drum(z):
            if z >= 2.30:
                return .5 + 1.15 * math.sqrt(max(0, 1 - ((z - 2.30)/.95)**2))
            if z <= 1.05:
                return .9 + .72 * math.sqrt(max(0, 1 - ((1.05-z)/.6)**2))
            t = min(1, (z - 1.05) / .8)
            return 1.62 + .03 * t*t*(3-2*t)
        return drum

    samples = [(z, half_w - inset) for z, inset in (
        (.57,.17494), (.58204,.15763), (.61302,.12302), (.64763,.09203),
        (.69391,.05985), (.75402,.03004), (.82763,.00816), (.91,0), (2.7,0))]

    def eval_profile(z):
        if z <= samples[0][0]:
            return samples[0][1]
        if z >= samples[-1][0]:
            return samples[-1][1]
        for i in range(len(samples) - 1):
            z0, y0 = samples[i]
            z1, y1 = samples[i + 1]
            if z0 <= z <= z1:
                t = (z - z0) / max(1e-6, z1 - z0)
                return y0 + (y1 - y0) * t
        return half_w

    return eval_profile


def base_extension(stock, original, z):
    # Recover floor width from the lower tumblehome, leaving the waist,
    # platform envelope and the roof unchanged. Retain the rolled bottom edge.
    if stock == "D":
        return .59*(1.62-original(max(.57,z))) if z < 1.05 else 0
    return .46*(STOCK_SPECS[stock]["width"]/2-original(max(.57,z)))


def sample_bodyside_profile(stock):
    original = imported_bodyside_profile(stock)
    return lambda z: original(z) + base_extension(stock,original,z)


def widen_base(stock, kind, lamp):
    # Imported shells are persistent. Generated door skins, skirts, paint
    # and bellows are rebuilt from the same extended section on every pass.
    scene = bpy.context.scene
    if scene.get("metro_wide_sill_v1"):
        return
    original = imported_bodyside_profile(stock)
    sign = -1 if lamp == "tail" else 1
    start = 5.45 if stock=="D" else STOCK_SPECS[stock]["length"]/2+.95
    def expand(p):
        reach = base_extension(stock,original,p.z)
        if reach <= 0:
            return
        # Ease the added width away at the nose and at the centre tunnel.
        t = max(0,min(1,(sign*p.x-start)/.82)) if kind=="cab" else 0
        w = min(1,abs(p.y)/.85)
        p.y += math.copysign(w*reach*(1-t*t*(3-2*t)),p.y)

    for obj in list(scene.objects):
        if obj.type != "MESH":
            continue
        name = obj.name.split(".")[0]
        if name in ("car-side-skin","car-end-bulkhead","cab-shell","cab-face-paint",
                    "cab-livery-paint","d-car-lower-skin","d-car-livery","d-car-gold-line",
                    "d-cab-shell","d-cab-livery","d-cab-gold-trim","driver-cab-lining",
                    "cabin-wall-lining","d-door-interior-jamb","d-door-interior-sill"):
            edit_world_vertices(obj,expand)
        elif name in ("cabin-floor","cabin-door-threshold"):
            # Keep the horizontal floor level and extend only the outer edge.
            extension = base_extension(stock,original,.62)
            def apron(p):
                if abs(p.y) > original(.62)-.094:
                    p.y += math.copysign(extension,p.y)
            edit_world_vertices(obj,apron)
        elif name=="seat-end-panel" and stock=="D":
            def fit_panel(p):
                p.y = math.copysign(min(abs(p.y),sample_bodyside_profile(stock)(p.z)-.024),p.y)
            edit_world_vertices(obj,fit_panel)
    scene["metro_wide_sill_v1"] = True


# ---------------------------------------------------------------------------
# PILLAR 2: Sculpted Grooved & Recessed Passenger Door Leaves + Pockets
# ---------------------------------------------------------------------------

def door_bays(doors, stock_cls):
    """Use the rig's datums, never the last generation's chamfered mesh bounds."""
    scene = bpy.context.scene
    flip = -1 if scene.get("metro_train_lamp") == "tail" and stock_cls in ("D", "L") else 1
    for offset, width, single in canonical_doorways(stock_cls, scene["metro_train_kind"]):
        cx = flip * offset
        for side in (-1, 1):
            leaves = [o for o in doors if o["metro_side"] == side and abs(o.location.x - cx) < width / 2]
            if len(leaves) != (1 if single else 2) or (not single and {o["metro_open_sign"] for o in leaves} != {-1, 1}):
                raise ValueError(f"Invalid leaf pairing at {cx} on bank {side}")
            yield cx, width, single, side, leaves


def ribbon_bounds(t, top, bottom, length, radius):
    hi = top-(top-.572)*(t/length)**1.83
    lo = bottom-(bottom-.572)*min(1,t/radius)**1.57
    return lo, hi


def express_stripes(bm, side, sign, start, stop, surface, blue, gold):
    """Two diverging ribbons, shared by the moving leaf and the fixed nose."""
    for i, (top, bottom, length, radius) in enumerate((
            (1.16,1.05,2.44,2.34), (1.045,1.01,1.19,1.00))):
        end = min(stop, 4.35+length)
        if start >= end:
            continue
        n = max(1,math.ceil((end-start)/.028))
        prev = None
        for k in range(n+1):
            x = start+(end-start)*k/n
            t = max(0,x-4.35)
            lo, hi = ribbon_bounds(t,top,bottom,length,radius)
            # A continuous boundary tapers the pinstripe into the second sweep.
            gilt = i and start < 5.15
            frac = max(.002, 1-t/.775) if gilt else 0
            cuts = [0] + [frac+(1-frac)*j/6 for j in range(7)] if gilt else [j/6 for j in range(7)]
            row = [bm.verts.new(surface(sign*x,lo+(hi-lo)*u)) for u in cuts]
            if prev:
                for j in range(len(row)-1):
                    q = (prev[j],row[j],row[j+1],prev[j+1])
                    bm.faces.new(q if side*sign<0 else q[::-1]).material_index = gold if gilt and j==0 else blue
            prev = row

# The carriage pivots follow the same L path as the animation. Both guides
# are built in positive transverse coordinates and mirrored at the last step.
def guide_axis(profile, upper):
    if upper:
        return profile(2.62) - .028
    return profile(.635) - .030


def door_followers(bm, point, profile, x):
    # Coordinates local to the moving door.
    for upper in (False, True):
        axis = guide_axis(profile, upper)
        def pos(dx, dy, z):
            return point(x+dx, z, profile(z)-axis-dy)

        z = 2.567 if upper else .655
        # Cast clevis with a rolled edge, two hex heads and a vertical journal.
        lip = -.019 if upper else -.013
        add_box_to_bm(bm,pos(0,lip+.012,z),(.096,.024,.032 if upper else .028),6,bevel=.004)
        for dx in (-.031,.031):
            add_cylinder_to_bm(bm,pos(dx,lip+.001,z),pos(dx,lip-.004,z),.008,5,10)
            add_cylinder_to_bm(bm,pos(dx,lip-.003,z),pos(dx,lip-.008,z),.006,4,6)
        turned_part(bm,pos(0,0,z),(0,0,1 if upper else -1),
                    [(.012,.011),(.017,.011),(.019,.006),(.054 if upper else .029,.006)],4,12)


# The plug stroke draws the shoe towards the mouth of the channel. After
# plugging out, the tip still reaches 30 mm inside the channel.
# (channel floor, ceiling, door attachment height)
SLIDE_WAYS = ((.622, .634, .651), (2.594, 2.611, 2.577))
SHOE_OFFSET = .065
SHOE_WIDTH = .074
SHOE_CAPTURE = .030


def way_extent(leaves):
    # Travel plus the distance to the far edge of the shoe and the end stop.
    return leaves[0]["metro_travel"] + SHOE_OFFSET + SHOE_WIDTH/2 + .008


def concealed_hangers(bm, org, cx, side, profile, stroke, lining):
    for floor, roof, anchor in SLIDE_WAYS:
        wall = profile((floor + roof)/2)
        upper = anchor < floor
        def block(d0, d1, z0, z1, mat):
            center = Vector((cx, side*(wall-(d0+d1)/2), (z0+z1)/2)) - org
            add_box_to_bm(bm, center, (SHOE_WIDTH, d1-d0, z1-z0), mat)
        # Bent clevis buried in the door's end cap. The long arm slides
        # transversely in the receiver before running along the car.
        block(.011, .018, min(anchor,floor+.002), max(anchor,roof-.002), 6)
        reach = stroke + SHOE_CAPTURE
        block(.015, reach-.008, floor+.002, roof-.002, 6)
        block(reach-.012, reach, floor+.0003, roof-.0003, 4)
        # Wrap the concealed stem onto the inboard face with a small
        # two-bolt mounting plate that follows the curve of the leaf.
        z = anchor + (-.006 if upper else .006)
        def mount(x, h, inset):
            return Vector((cx+x, side*(profile(h)-inset), h)) - org
        rings = [[bm.verts.new(mount(x,h,d)) for x,d in (
            (-.045,.017),(.045,.017),(.045,lining+.003),(-.045,lining+.003))]
            for h in (z-.014,z+.014)]
        add_bridged_rings(bm, *rings, 6)
        for ring in rings:
            bm.faces.new(ring).material_index = 6
        for x in (-.031,.031):
            add_cylinder_to_bm(bm,mount(x,z,lining+.001),mount(x,z,lining+.005),.006,5,8)


def recessed_ways(bm, cx, width, profile, side, leaves):
    # A shallow extension behind each jamb receives the open door. Only
    # the centre of the channel needs the full depth of the plug stroke.
    stroke = leaves[0]["metro_plug_travel"]
    length = 2*way_extent(leaves)
    for floor, roof, anchor in SLIDE_WAYS:
        wall = profile((floor+roof)/2)
        depth = stroke + SHOE_CAPTURE + .004
        def strip(x, w, d0, d1, z0, z1, mat):
            add_box_to_bm(bm, (x,side*(wall-(d0+d1)/2),(z0+z1)/2),
                          (w,d1-d0,z1-z0),mat)
        # Continuous inner web, bearing surfaces and stops. No sill rail
        # or rain lip projects through the painted bodyside.
        strip(cx,width,depth,depth+.012,floor-.002,roof+.003,1)
        # Continue the two bearing faces behind the jamb, across the
        # notched end of the shell. Cap the slot against daylight.
        for sign in (-1,1):
            w = (length-width)/2
            end = cx+sign*(width+w)/2
            strip(end,w,.037,.045,floor,roof,2)
            strip(end,w,.008,.037,floor-.002,floor,1)
            strip(end,w,.008,.037,roof,roof+.002,1)
            strip(cx+sign*(length/2-.002),.004,.006,.038,floor,roof,1)
        if anchor < floor:
            strip(cx,width,.020,depth,2.5915,floor,1)
            strip(cx,width,wall-profile(2.63)+.001,depth,roof,2.630,0)
            strip(cx,width,.058,depth,2.586,2.5915,2)
        else:
            strip(cx,width,.005,depth,.620,floor,1)
            strip(cx,width,.020,depth,roof,.6365,1)
            strip(cx,width,.059,depth,.6365,.642,2)


def cut_way_ends(stock, bays, profile):
    # Notch just the outer shell at each travel stop, leaving the cabin
    # lining and the service posts intact. Each cut spans both banks.
    scene = bpy.context.scene
    if scene.get("metro_passenger_stops_v1"):
        return
    names = ("d-car-lower-skin", "d-car-window-surround") if stock == "D" else ("car-side-skin", "l-car-window-panel")
    for obj in list(scene.objects):
        if obj.type != "MESH" or obj.name.split(".")[0] not in names:
            continue
        corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
        for floor, roof, _ in SLIDE_WAYS:
            if max(p.z for p in corners) < floor or min(p.z for p in corners) > roof:
                continue
            for cx, width, single, side, leaves in bays:
                if single or side < 0:
                    continue
                extent = way_extent(leaves)
                if max(p.x for p in corners) < cx-extent or min(p.x for p in corners) > cx+extent:
                    continue
                cut_rectangular_side_opening(obj, cx-extent, cx+extent, floor, roof, profile((floor+roof)/2)-.046)
    scene["metro_passenger_stops_v1"] = True


def operator_tracks(bm, cx, dw, profile, stock, side, leaves):
    """Real slots between separate rail faces. The plug pockets open into
    one longitudinal way, with short extensions beyond the jambs at full slide."""
    if stock in ("D", "L"):
        return
    for upper in (False, True):
        axis = guide_axis(profile, upper)
        stroke = leaves[0]["metro_plug_travel"]
        run = axis + stroke
        stops = []
        for obj in leaves:
            sign = obj["metro_open_sign"]
            start = cx + sign*(.085 if len(leaves)==2 else .085-dw/2)
            stops.append((start,start+sign*obj["metro_travel"]))
        left = min(cx-dw/2, *(x-.025 for _,x in stops))
        right = max(cx+dw/2, *(x+.025 for _,x in stops))
        z = 2.617 if upper else .628
        def strip(x0,x1,y0,y1,h,t,mat):
            add_box_to_bm(bm,((x0+x1)/2,side*(y0+y1)/2,h),(x1-x0,y1-y0,t),mat)

        # Mill the cross slots into a single rail. Adjacent top faces share
        # edges, with side walls only where a cut exposes the channel.
        inner = axis-.040
        aft, fore = cx-dw/2, cx+dw/2
        aft_in, fore_in = (aft+.0005, fore-.0005) if upper else (aft, fore)
        left_in, right_in = (left+.0005, right-.0005) if upper else (left, right)
        xs = sorted({aft_in,fore_in,*(x+d for x,_ in stops for d in (-.010,.010))})
        verts = {}
        def corner(x,y,h):
            key = (x,y,h)
            if key not in verts:
                verts[key] = bm.verts.new((x,side*y,h))
            return verts[key]
        def cell(x0,x1,y0,y1,edges):
            rings = [[corner(x,y,h) for x,y in ((x0,y0),(x1,y0),(x1,y1),(x0,y1))]
                     for h in (z-.005,z+.005)]
            for ring in rings:
                bm.faces.new(ring).material_index = 3
            for i in edges:
                k = (i+1)%4
                bm.faces.new((rings[0][i],rings[0][k],rings[1][k],rings[1][i])).material_index = 3
        for i,(a,b) in enumerate(zip(xs,xs[1:])):
            ends = ([3] if i==0 else []) + ([1] if b==fore_in else [])
            cell(a,b,inner,axis-.011,[0,*ends]+([2] if i%2 else []))
            if not i%2:
                cell(a,b,axis-.011,run-.009,[1,2,3])

        # Stop the black bed short of the painted cover and offset clear of
        # double-sided doorSatin (2.622 m) and the trainBody rain lip (2.628 m).
        if upper:
            strip(aft_in,fore_in,inner+.004,run-.0125,2.625,.004,2)
            strip(left_in,right_in,run-.0115,run+.0185,2.625,.004,2)
            strip(left_in,right_in,run+.009,run+.019,z,.010,3)
            if left < aft:
                strip(left_in,aft-.0005,run-.014,run-.0095,z,.010,1)
            if right > fore:
                strip(fore+.0005,right_in,run-.014,run-.0095,z,.010,1)
            for x in (left+.006,right-.006):
                strip(x-.0055,x+.0055,run-.0085,run+.0085,z,.009,2)
        else:
            # Offset the lower black bed strictly clear of doorSatin outer/end faces
            # (left/right, aft/fore, run+.020, inner+.004) and the curved skirt (z=.620)
            # while tucking 1 mm under doorSatin (z=.623) so no horizontal slit appears.
            bed = .6218
            strip(aft+.001,fore-.001,inner+.0035,run-.0125,bed,.0044,2)
            strip(left+.001,right-.001,run-.0115,run+.0190,bed,.0044,2)
            strip(left,right,run+.009,run+.020,z,.010,3)
            if left < aft:
                strip(left+.0005,aft-.0005,run-.014,run-.0095,z,.010,1)
            if right > fore:
                strip(fore+.0005,right-.0005,run-.014,run-.0095,z,.010,1)
            for x in (left+.006,right-.006):
                strip(x-.0055,x+.0055,run-.0085,run+.0085,z,.009,2)
        if upper:
            # One folded rain lip with a solid end return beyond each stop.
            section = [(profile(2.63)-.006,2.628),(run+.020,2.628),
                       (run+.020,2.612),(run+.024,2.612),(run+.024,2.645),
                       (run+.021,2.648),(profile(2.63)-.006,2.648)]
            rings = [[bm.verts.new((x,side*y,h)) for y,h in section] for x in (left,right)]
            add_bridged_rings(bm,*rings,0)
            for ring in rings:
                bm.faces.new(ring).material_index = 0
            for x in (left-.003,right+.003):
                strip(x-.003,x+.003,profile(2.63)-.006,run+.024,2.630,.036,0)
            strip(aft_in,fore_in,inner,axis-.022,2.6005,.021,2)
        else:
            # Bevel the transition from the approach plate to the guide.
            nose = [(inner-.009,.621),(inner-.009,.624),(inner,.633),
                    (inner,.623),(inner+.004,.623),(inner+.004,.621)]
            rings = [[bm.verts.new((x,side*y,h)) for y,h in nose] for x in (aft,fore)]
            add_bridged_rings(bm,*rings,3)
            for ring in rings:
                bm.faces.new(ring).material_index = 3
            # Ribbed approach tread, inboard of the slot bed.
            for i in range(4):
                y = inner-.014-i*.029
                strip(cx-dw/2+.023,cx+dw/2-.023,y-.002,y+.002,.6225,.002,1)
            for x,_ in stops:
                for dx in (-.027,.027):
                    turned_part(bm,(x+dx,side*(axis-.025),.633),(0,0,1),
                                [(-.002,.006),(.001,.006)],1,8)


def jamb_face(stock):
    return STOCK_SPECS[stock]["width"]/2 - (.215 if stock=="D" else .172)


def operator_fascia(bm, stock, bays):
    """Continuous sloping access covers join the jambs to the ceiling.
    The LCD, its bezel and its mounting flange share the same face datum."""
    foot = jamb_face(stock)-.079
    slope = .76 if stock=="D" else .585
    def surface(z):
        return foot-slope*(z-2.65)

    # One closed section from the top of the columns to the ceiling lining.
    # The upper return follows the roof, especially on the round D car.
    back = sample_bodyside_profile(stock)(2.63)-.046
    section = [(back,2.632),(foot+.019,2.632),(foot+.006,2.638),
               (foot,2.650),(surface(2.915),2.915),(surface(2.915)-.004,2.927),
               (surface(2.915)-.004,2.947),(surface(2.915)+.115,2.947),
               (back-.014,2.675)]
    for side in (-1,1):
        edges = sorted(x+sign*(dw/2+.215) for x,dw,_,bank,_ in bays
                       if bank==side for sign in (-1,1))
        # Finish the passenger valance against the new bulkhead.
        for x,_,single,bank,_ in bays:
            if single and bank == side:
                edges = [e for e in edges if abs(e-x) > .62]
                edges.append(math.copysign(D_CAB_WALL+.01,x))
                edges.sort()
        def span(a,b,outline,material):
            rings = [[bm.verts.new((x,side*y,z)) for y,z in outline] for x in (a,b)]
            add_bridged_rings(bm,*rings,material)
            for ring in rings:
                bm.faces.new(ring).material_index = material
        span(edges[0],edges[-1],section,4)
        # Slim service joints and a dark return just under the ceiling.
        for x in edges[1:-1]:
            span(x-.0017,x+.0017,[(surface(z)+d,z) for z,d in
                 ((2.65,-.0015),(2.915,-.0015),(2.915,.002),(2.65,.002))],1)
        add_box_to_bm(bm,((edges[0]+edges[-1])/2,side*(surface(2.915)-.004),2.935),
                      (edges[-1]-edges[0],.005,.008),1)

    for obj in bpy.context.scene.objects:
        base = obj.name.split(".")[0]
        if not base.startswith("cabin-route-display-"):
            continue
        lo,hi = world_bounds([obj])
        side = math.copysign(1,lo[1]+hi[1])
        # Re-seat the three original parts without changing artwork or UVs.
        if base.endswith("screen"):
            def project(p):
                p.y = side*(surface(p.z)-.017)
            edit_world_vertices(obj,project)
        else:
            bezel = base.endswith("bezel")
            part = bmesh.new()
            add_box_to_bm(part,((lo[0]+hi[0])/2,0,(lo[2]+hi[2])/2),
                          (hi[0]-lo[0],.009 if bezel else .014,hi[2]-lo[2]),0,bevel=.002)
            for v in part.verts:
                v.co.y = side*(surface(v.co.z)-(.010 if bezel else .002)+v.co.y)
            _replace_world_mesh(obj,part)


def door_portal(bm, cx, dw, profile, stock, side):
    """Service columns with a hand well and removable lower access panel."""
    face = jamb_face(stock)
    back = profile(2.63)-.054
    spec_half = STOCK_SPECS[stock]["width"] / 2
    plinth_cap = spec_half - (.132 if stock == "D" else .082)

    def wall_back(z, keep_upper=False):
        # Bury the outer edge inside the curved black rubber pocket jamb
        # (profile(z) - 0.048..0.077) while keeping z < 0.75 inside plinth_cap.
        y = profile(z) - (.058 if z < .75 else .056)
        if z < .75:
            y = min(y, plinth_cap)
        elif keep_upper:
            y = max(y, back)
        return max(face + .026, y)

    def loft_back_panel(u0, u1, d0, z_list, mat, sign_x, edge_x, keep_upper=False):
        """Prism whose inner face sits at face+d0 and whose outer face hugs profile(z)."""
        xa, xb = sorted((edge_x + sign_x * u0, edge_x + sign_x * u1))
        prev = None
        for z in z_list:
            y_in = side * (face + d0)
            y_out = side * wall_back(z, keep_upper=keep_upper)
            ring = [bm.verts.new(p) for p in (
                (xa, y_in, z), (xb, y_in, z), (xb, y_out, z), (xa, y_out, z),
            )]
            if side < 0:
                ring = ring[::-1]
            if prev:
                add_bridged_rings(bm, prev, ring, mat)
            else:
                bm.faces.new(ring[::-1]).material_index = mat
            prev = ring
        bm.faces.new(prev).material_index = mat

    # Span the operator from the door seal to the lower edge of the LCD.
    add_box_to_bm(bm,(cx,side*(back+face)/2,2.638),(dw+.415,back-face,.018),4,bevel=.008)
    add_box_to_bm(bm,(cx,side*(face+.012),2.634),(dw+.382,.017,.014),1,bevel=.003)
    for sign in (-1,1):
        edge = cx+sign*dw/2
        def at(u,d,z):
            return (edge+sign*u,side*(face+d),z)
        def panel(u0,u1,d0,d1,b,t,mat,r=.004):
            add_box_to_bm(bm,at((u0+u1)/2,(d0+d1)/2,(b+t)/2),
                          (u1-u0,d1-d0,t-b),mat,bevel=r)
        # Upper service column + curved-back lower panel & dark rubber toe plinth
        # lofted flush into the curved doorway pocket jamb with zero gap.
        depth = back-face
        panel(.004,.209,0,depth,1.003,2.64,4,.012)
        if stock == "D":
            # Seal the doorway-facing reveal of the upper column against D's outward drum curve.
            loft_back_panel(.004, .062, .010,
                            (1.003, 1.15, 1.35, 1.60, 1.85, 2.10, 2.35, 2.52, 2.636),
                            4, sign, edge, keep_upper=True)
        if stock in ("D","L"):
            # Wider outer cheek and an uninterrupted white return in place of the grille.
            panel(.199,.247,-.062,depth,1.001,2.626,4,.007)
            loft_back_panel(.109,.247,.016,(.619,.690,.750,.810,.910,1.006),4,sign,edge)
            loft_back_panel(.005,.112,.016,(.785,.810,.910,1.006),4,sign,edge)
        else:
            panel(.005,.208,-.002,.059,.704,1.008,4,.009)
            loft_back_panel(.005, .208, .016,
                            (.706, .735, .749, .752, .79, .84, .90, .96, 1.006),
                            4, sign, edge, keep_upper=(stock == "D"))
            panel(.004,.205,.002,.031,.618,.708,1,.005)
            loft_back_panel(.004, .205, .010,
                            (.619, .640, .665, .690, .707),
                            1, sign, edge, keep_upper=False)
            panel(.012,.201,-.005,.029,.711,.743,3)
        # Recess the grab into the panel between two moulded cheeks.
        panel(.003,.078,-.063,.012,1.004,2.626,4,.010)
        panel(.195,.213,-.062,.013,1.004,2.626,4,.006)
        panel(.067,.205,-.062,.012,1.005,1.091,4,.009)
        panel(.067,.205,-.062,.012,1.848,2.625,4,.009)
        turned_part(bm,at(.137,-.035,1.078),(0,0,1),
                    [(0,.024),(.024,.024),(.030,.017),(.758,.017),
                     (.764,.024),(.782,.024)],3,36)
        if stock in ("D","L"):
            lower_guide_housing(bm,edge,sign,side,face,profile,stock)
            continue
        # Bearing access cover on the door-facing reveal.
        panel(-.002,.015,-.003,.028,.766,.936,3,.003)
        for z in (.788,.914):
            turned_part(bm,at(.001,.013,z),(-sign,0,0),[(0,.009),(.006,.009)],1,24)


def build_sculpted_door_leaf(obj, profile, stock, bay_x, width, single, side, mats):
    """A single moving mesh. Horizontal sections preserve all four corners at the skirt."""
    sign = int(obj["metro_open_sign"])
    half = width / (2 if single else 4)
    cx = bay_x if single else bay_x + sign * half
    drum = stock == "D"
    flush = stock in ("D", "L")
    waist = STOCK_SPECS[stock]["width"] / 2
    # Imported animation tracks may have been evaluated one frame into the plug.
    obj.location = (bay_x, 0, 0) if drum else (cx, side * (waist - .025), 1.6)
    # Keep the open D door inside the same platform envelope after bringing
    # its skin out to the body. The crew rig uses its own inward stroke.
    obj["metro_plug_travel"] = (.09 if single else .077) if drum else DOOR_PLUG_TRAVEL
    org = obj.location.copy()
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    mat_list = [mats[k] for k in ("trainBody", "cabinLining", "rubber", "glass",
                                  "cabinBrushedMetal", "trainDark", "doorSatin", "cabinDoorDecals")]

    def point(x, z, depth):
        if stock == "L" and depth < .048:
            depth = .0015 + (depth - .012) * (.22 if depth < .012 else .0465 / .036)
        elif drum:
            # Keep the inner lining datum and set the outer surface just
            # behind the wall, with rubber and grips recessed into the skin.
            if depth < .012:
                depth = .0015 + (depth - .012) * .22
            elif depth < .048:
                depth = .0015 + (depth - .012) * (.0525 / .036)
            else:
                depth += .006
        return Vector((x, side * (profile(z) - depth), z)) - org

    def vertex(x, z, depth):
        return bm.verts.new(point(x, z, depth))

    # Compressed edge seals at the meeting stiles and a continuous folded return.
    # Depths are measured inward from the exterior. Even the pull clears the skin
    # after plugging out, with room for the painted line band.
    x0 = cx - half + (.006 if single or sign < 0 else 0)
    x1 = cx + half - (.006 if single or sign > 0 else 0)
    bottom, top = .637, 2.591
    a, b = x0 + .019, x1 - .019
    # Terminate the metal return inside the meeting seal. Its end face
    # must never share the exposed rubber plane once the leaves separate.
    if not single:
        if sign > 0:
            x0 += .008
        else:
            x1 -= .008
    za, zb = 1.16, 2.49
    levels = [bottom, bottom + .012, .662, .69, .72, .75, .81, .86, .91,
              1.05, za, 1.35, 1.6, 1.85, 2.3, 2.4, zb, 2.54, top - .012, top]
    if drum:
        levels = sorted(set(levels + [.6859, .7678, .8601, .9618, 1.0722, 2.51]))
    prev = None
    for z in levels:
        dz = min(z - bottom, top - z)
        outside, inside = (.019, .041) if dz < .01 else (.012, .048)
        row = [vertex(x, z, depth) for x, depth in (
            (x0, .021), (a, outside), (b, outside), (x1, .021),
            (x1, .040), (b, inside), (a, inside), (x0, .040))]
        if prev:
            for i, material in enumerate((0, 0, 0, 2, 1, 1, 1, 2)):
                if (single and i == 1 and z <= za) or (i in (1, 5) and za < z <= zb):
                    continue
                if flush and ((i == 0 and (single or sign < 0)) or (i == 2 and (single or sign > 0))):
                    material = 2  # Exposed edge seal follows the moving bevel.
                j = (i + 1) % 8
                bm.faces.new((prev[i], prev[j], row[j], row[i])).material_index = material
        else:
            bm.faces.new(row).material_index = 2
        prev = row
    bm.faces.new(prev).material_index = 2

    # The window's rectangular outer loop has matching corners on every ring.
    # Two lips and a narrow bright bead surround a single transparent pane.
    wx = (a + b) / 2
    wz = 1.966 if single else 1.85
    ww = .135 if single else min(.234, half - .125)
    wh = .416 if single else .488
    window_faces = []
    for interior in (False, True):
        depth = .048 if interior else .012
        step = -1 if interior else 1
        # Leave a continuous strip for the two flush recessed crew pulls.
        jamb = .14 if single and not interior else 0
        prev = None
        for w, h, radius, z, d, mat in (
            ((b-a)/2-jamb, (zb-za)/2, 0, (za+zb)/2, depth, 0),
            (ww+.023, wh+.023, .097, wz, depth, int(interior)),
            (ww+.012, wh+.012, .086, wz, depth + step*.006, int(interior)),
            (ww+.007, wh+.007, .081, wz, depth + step*.006, 6),
            (ww, wh, .074, wz, depth - step*.003, 2),
            (ww-.019, wh-.019, .055, wz, depth + step*.001, 2),
            (ww-.026, wh-.026, .048, wz, .030, 2)):
            points = rounded_rect_ring(wx, z, w, h, radius, corner_segs=5, edge_segs=4)
            if not radius:
                # Match the five changes of slope in the full-height side strips.
                for i, height in enumerate((1.35,1.6,1.85,2.3,2.4)):
                    points[5+i] = (b-jamb,height)
                    points[27-i] = (a+jamb,height)
            row = glass if interior and d == .030 else [vertex(x, zt, d) for x, zt in points]
            if prev:
                for i in range(len(row)):
                    j = (i+1) % len(row)
                    f = bm.faces.new((prev[i],prev[j],row[j],row[i]))
                    f.material_index = mat
                    window_faces.append((f, -side if interior else side))
            prev = row
        if not interior:
            glass = row
    # Weld the repeated sharp corners before orienting the solid.
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=.00001)
    bm.faces.new(glass).material_index = 3

    # Constant-section weatherstrip and metalwork swept along the same stations
    # as the panel. Profiled sections avoid stair steps, overlaps and black spikes.
    def moulding(coords, heights, material):
        prev = None
        for z in heights:
            ring = [vertex(x, z, depth) for x, depth in coords]
            if prev:
                add_bridged_rings(bm, prev, ring, material)
            else:
                bm.faces.new(ring).material_index = material
            prev = ring
        bm.faces.new(prev).material_index = material

    if not single:
        seam = bay_x
        moulding([(seam + sign * dx, d) for dx, d in (
            (0, .016), (.004, .009), (.022, .009), (.025, .014),
            (.025, .046), (.021, .051), (.004, .051), (0, .044))], levels, 2)
    for z, h, d, mat in ((.684,.022,.052,6), (.716,.009,.051,5), (.75,.044,.053,6),
                         (.815,.006,.009,6), (2.503,.005,.009,5)):
        if flush and d < .01:
            continue  # Keep the cab-side sweep clear of the horizontal bead.
        low, high = z - h/2, z + h/2
        base = .045 if d > .03 else .015
        left, right = a+.012, b-.012
        if flush and not single and z == .716:
            # The roller crosses the end seal before the slide starts.
            # Continue the same recessed track through the jamb pocket.
            if sign < 0:
                left = bay_x - width/2 - .081
            else:
                right = bay_x + width/2 + .081
        moulding([(left, base), (right, base), (right, d), (left, d)],
                 [low, *(s for s in levels if low < s < high), high], mat)

    pull_x = cx + (math.copysign(1, cx) if single else -sign) * (half - .063)
    lock_x = cx + sign * (half - .085)
    for x, z, w, h, d, mat in (
        (pull_x, 1.53, .044, .144, .051, 6), (pull_x, 1.53, .026, .117, .053, 5),
        (pull_x+sign*.009, 1.53, .006, .102, .055, 4),
        (lock_x, .977, .066, .078, .052, 6), (lock_x, .977, .012, .022, .054, 5)):
        moulding([(x-w/2,.046),(x+w/2,.046),(x+w/2,d),(x-w/2,d)], [z-h/2,z+h/2], mat)

    if single:
        # Fold the skin into each pull, with a rolled paddle below the
        # exterior plane. Use the same stations as the surrounding sheet.
        for direction in (-1,1):
            edge = b if direction > 0 else a
            prev = None
            for z in [za,1.35,1.6,1.85,2.3,2.4,zb]:
                row = [vertex(edge-direction*u,z,d) for u,d in
                       ((0,.012),(.046,.012),(.050,.022),(.090,.022),(.094,.012),(.14,.012))]
                if prev:
                    pocket = 1.35 < z <= 1.85
                    pairs = [(0,1),(4,5)] + ([(1,2),(2,3),(3,4)] if pocket else [(1,4)])
                    for i,j in pairs:
                        f = bm.faces.new((prev[i],prev[j],row[j],row[i]))
                        f.material_index = 5 if pocket and 1 <= i <= 3 else 0
                        window_faces.append((f,side))
                if z in (1.35,1.85):
                    bm.faces.new(row[1:5]).material_index = 5
                prev = row
            x = edge-direction*.07
            moulding([(x+.012*math.cos(k*math.pi/8),.0175+.0045*math.sin(k*math.pi/8))
                      for k in range(16)], [1.36,1.6,1.84],4)
        bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=.00001)

    if flush and not single:
        concealed_hangers(bm, org, bay_x + sign*SHOE_OFFSET, side, profile, obj["metro_plug_travel"], .054 if drum else .048)
    elif not flush:
        door_followers(bm, point, profile, pull_x + sign*.022)

    # Independent warning decal on each moving stile, facing the aisle.
    bmesh.ops.recalc_face_normals(bm, faces=[f for f in bm.faces if f.material_index != 3])
    bm.normal_update()
    for face, normal_y in window_faces:
        if face.is_valid and face.normal.y * normal_y < 0:
            face.normal_flip()
    if drum:
        mat_list.extend([bpy.data.materials["lineLivery"],bpy.data.materials["trainTrim"]])
        def face_point(x,z):
            for low,high in zip(levels,levels[1:]):
                if low<=z<=high:
                    p = point(x, low, .012).lerp(point(x, high, .012), (z-low)/(high-low))
                    p.y += side * .0014
                    return p
            raise ValueError("Stripe extends beyond door")
        if single:
            # Paint the moving nose ribbon directly into the curved skin.
            # A separate decal can sink through the tapered bow between chords.
            prev = None
            for k in range(29):
                x = a+(b-a)*k/28
                lo, hi = ribbon_bounds(abs(x)-4.35,1.16,1.05,2.44,2.34)
                row = []
                for z0,z1 in zip(levels,levels[1:]):
                    if z1 > za:
                        break
                    if not row:
                        row.append(vertex(x,z0,.019))
                    for z in (max(z0,min(lo,z1)),max(z0,min(hi,z1)),z1):
                        row.append(row[-1] if abs(row[-1].co.z-z)<1e-6 else vertex(x,z,.012))
                if prev:
                    for j in range(len(row)-1):
                        q = list(dict.fromkeys((prev[j],row[j],row[j+1],prev[j+1])))
                        if len(q)>=3:
                            bm.faces.new(q if side<0 else q[::-1]).material_index = 8 if j%3==1 else 0
                prev = row
        else:
            for low,high,material in ((1.05,1.16,8),(1.01,1.045,9)):
                row = [bm.verts.new(face_point(x,z)) for x,z in ((a,low),(b,low),(b,high),(a,high))]
                bm.faces.new(row if side<0 else row[::-1]).material_index = material
    elif stock == "L":
        # Continuous lineLivery band across every Type L sliding passenger door leaf (z = 0.88..1.22).
        mat_list.append(bpy.data.materials["lineLivery"])
        liv_idx = len(mat_list) - 1
        z_cuts = [0.88, 0.91, 1.22]
        prev_r = None
        for z in z_cuts:
            row = [bm.verts.new(point(a, z, .006)), bm.verts.new(point(b, z, .006))]
            if prev_r is not None:
                q = (prev_r[0], prev_r[1], row[1], row[0])
                bm.faces.new(q if side < 0 else q[::-1]).material_index = liv_idx
            prev_r = row
    if not single:
        u = .25 if sign == -side else .5
        # Seat 0.8 mm proud of the 0.048 m interior cabinLining face so the sticker
        # sits flush against the door panel with zero floating gap or z-fighting.
        corners = [point(pull_x + side*dx, z, .0488) for dx,z in
                   ((-.036,2.027),(.036,2.027),(.036,2.277),(-.036,2.277))]
        add_uv_quad_to_bm(bm, uv, *corners, u, .5, u+.25, 0, 7)
    mesh = bpy.data.meshes.new(obj.name + "_Mesh")
    for m in mat_list:
        mesh.materials.append(m)
    bm.to_mesh(mesh)
    bm.free()
    set_smooth_by_angle(mesh, 32)
    old = obj.data
    obj.data = mesh
    obj["metro_upgrade_v1"] = True
    if not old.users:
        bpy.data.meshes.remove(old)


def finish_operator_tracks(tracks, mats, col):
    if tracks.faces:
        create_mesh_object("metro-door-guides", tracks, mats, col)
    else:
        tracks.free()


def d_door_profile():
    # Fit the actual chords of the polished shell, including the tapered sill.
    from polish_surfaces import profile_width
    stations = set()
    for name in ("d-car-lower-skin", "d-car-window-surround", "d-car-window-pillar",
                 "d-car-window-surround.001"):
        obj = bpy.data.objects[name]
        for v in obj.data.vertices:
            p = obj.matrix_world @ v.co
            stations.add((round(p.z, 5), round(abs(p.y), 5)))
    section = sorted(stations)
    return lambda z: profile_width(section, min(z, DOOR_HEAD_Z))


def d_door_returns(bm, cx, width, profile, side):
    # Short folded header and sill instead of a rail sticking out through the skin.
    for heights, inner in (((.620, .628, .634), 1.474), ((2.594, 2.601, 2.630), 1.515)):
        prev = None
        for z in heights:
            y = profile(z) - .001
            row = [bm.verts.new((cx + dx, side*d, z)) for dx, d in
                   ((-width/2,y), (width/2,y), (width/2,inner), (-width/2,inner))]
            if prev:
                add_bridged_rings(bm, prev, row, 2 if z in (.634, 2.601) else 0)
            else:
                bm.faces.new(row).material_index = 2
            prev = row
        bm.faces.new(prev).material_index = 2


def hinge_bays(bottom, top):
    # Pocket heights shared by D and L, allowing 1 mm above and below the
    # housings in crewHinges.ts and TrainConsistView.HingeMesh.
    return [(bottom,.976,.007), (.976,1.074,.042), (1.074,1.466,.007),
            (1.466,1.564,.042), (1.564,2.241,.007), (2.241,2.470,.089),
            (2.470,top,.007)]


def d_crew_portal(bm, cx, width, profile, side):
    # The white returns continue all the way to the curved seal. Only the
    # latch side carries a grab. The other jamb receives three hinge cassettes.
    nose = math.copysign(1, cx)
    for direction in (-nose, nose):
        edge = cx + direction * width/2
        hinge = direction == -nose
        inner = 1.322 if hinge else 1.430
        # Leave the cassette faces exposed, with a solid backing behind them.
        spans = hinge_bays(.620, 2.605) if hinge else [(.620, 2.605, .007)]
        for bottom, top, inset in spans:
            prev = None
            for z in [bottom, *(h for h in (.65,.69,.75,.81,.86,.96,1.05,1.35,1.6,1.85,2.3,2.4,2.51,2.58)
                                if bottom < h < top), top]:
                back = profile(z) - .057
                # Extend the edge of the lining into the seal even beside a slot.
                outline = [(inset,inner+.009), (inset+.009,inner), (.137,inner),
                           (.137,back), (.004,back), (.004,min(1.526,back-.008)),
                           (inset,min(1.526,back-.008))]
                row = [bm.verts.new((edge+direction*x, side*y, z)) for x,y in outline]
                if prev:
                    add_bridged_rings(bm, prev, row, 4)
                else:
                    bm.faces.new(row).material_index = 4
                prev = row
            bm.faces.new(prev).material_index = 4
        if not hinge:
            x = edge + direction*.072
            for z in (1.02,1.93):
                add_cylinder_to_bm(bm,(x,side*1.44,z),(x,side*1.363,z),.019,3,32)
            add_cylinder_to_bm(bm,(x,side*1.363,1.0),(x,side*1.363,1.95),.016,3,32)
    add_box_to_bm(bm,(cx,side*1.424,2.645),(width+.28,.214,.088),4,bevel=.01)


def paint_d_shoulder(sign):
    """Split the existing shell faces so no second skin can flicker over the roof."""
    scene = bpy.context.scene
    if scene.get("metro_d_shoulder_v1"):
        return
    for obj in list(scene.objects):
        name = obj.name.split(".")[0]
        if name not in ("d-car-shoulder", "d-car-roof", "d-cab-shell", "d-cab-gold-trim"):
            continue
        mesh = obj.data
        bm = bmesh.new()
        bm.from_mesh(mesh)
        wm = obj.matrix_world
        bmesh.ops.transform(bm, matrix=wm, verts=list(bm.verts))
        nose = name.startswith("d-cab")
        # The grey shoulder narrows to the lower edge of the nose ribbon.
        if name == "d-cab-gold-trim":
            bmesh.ops.bisect_plane(bm, geom=list(bm.verts)+list(bm.edges)+list(bm.faces),
                                   plane_co=(sign*6.86,0,0),plane_no=(sign,0,0),clear_inner=True)
        else:
            bands = [(2.690,.055), (2.865,-.069)]
            for height,slope in bands:
                if name == "d-car-roof":
                    break
                geom = list(bm.verts)+list(bm.edges)+list(bm.faces)
                bmesh.ops.bisect_plane(bm,geom=geom,plane_co=(sign*5.45,0,height),
                                       plane_no=(-sign*slope if nose else 0,0,1),dist=.00001)
            slot = len(mesh.materials)
            for key in ("doorSatin","lineLivery"):
                mesh.materials.append(bpy.data.materials[key])
            for f in bm.faces:
                p = f.calc_center_median()
                dx = sign*p.x-5.45 if nose else 0
                if dx > 1.41:
                    continue
                if p.z >= bands[0][0]+dx*bands[0][1]:
                    f.material_index = slot + int(p.z >= bands[1][0]+dx*bands[1][1])
        bmesh.ops.transform(bm, matrix=wm.inverted(), verts=list(bm.verts))
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
    scene["metro_d_shoulder_v1"] = True


def forward_d_entry(sign, profile):
    """Keep a non-exported copy of the uncut hull for repeatable surface sampling."""
    from mathutils.bvhtree import BVHTree
    scene = bpy.context.scene
    shell = bpy.data.objects["d-cab-shell"]
    source = bpy.data.meshes.get("D entry mould")
    if source is None:
        source = shell.data.copy()
        source.name = "D entry mould"
        source.use_fake_user = True
    tree = BVHTree.FromPolygons([shell.matrix_world @ v.co for v in source.vertices],
                               [f.vertices[:] for f in source.polygons])
    def radius(x,z):
        if abs(x) <= 5.45:
            return profile(z)
        hit = tree.ray_cast((x,2,z),(0,-1,0),2)[0]
        if hit is None:
            raise ValueError(f"No D hull at {x}, {z}")
        return hit.y

    center, width, _ = canonical_doorways("D","cab")[-1]
    rear, front = center-width/2, center+width/2
    if not scene.get("metro_d_entry_v1"):
        # Close the old bay with the adjacent, matching courses of the drum.
        for obj in list(scene.objects):
            name = obj.name.split(".")[0]
            if name == "Ref_DoorCentre_03_Plus" or name == "Ref_DoorCentre_03_Minus":
                obj.location.x = sign*center
            if obj.type != "MESH":
                continue
            if name in ("d-car-lower-skin","cabin-wall-lining","cabin-wall-header"):
                def extend(p):
                    if abs(sign*p.x-5.15)<.0001:
                        p.x = sign*4.35
                edit_world_vertices(obj,extend)
            if name == "cabin-door-threshold" and sign*obj.location.x > 4.3:
                obj.location.x = sign*center
                bpy.context.view_layer.update()
                def tread(p):
                    p.y = math.copysign(min(abs(p.y),radius(p.x,.62)-.047),p.y)
                edit_world_vertices(obj,tread)
            if name == "d-nanjing-side-mark":
                def relocate(p):
                    p.x -= sign*.76
                    p.y = math.copysign(profile(p.z)+.004,p.y)
                edit_world_vertices(obj,relocate)
        for obj in (shell,bpy.data.objects["driver-cab-lining"]):
            a,b = sorted([sign*rear,sign*front])
            cut_rectangular_side_opening(obj,a,b,.57,2.63,1.10)
        scene["metro_d_entry_v1"] = True

    old = bpy.data.objects.get("metro-d-flank")
    if old:
        bpy.data.objects.remove(old,do_unlink=True)
    bm = bmesh.new()
    for side in (-1,1):
        def skin(x,z):
            return (x,side*(radius(x,z)+.005),z)
        express_stripes(bm,side,sign,4.35,rear,skin,0,1)
        express_stripes(bm,side,sign,front,6.79,skin,0,1)
        # The black band terminates in a swept point behind the new jamb.
        prev = None
        for i in range(49):
            t = (i-24)/24
            z = 2.075+.555*t
            tip = 4.10+.63*math.sqrt(1-abs(t))
            row = [bm.verts.new((sign*x,side*profile(z),z)) for x in (4.015,tip,5.15)]
            if prev:
                for j in (0,1):
                    q = (prev[j],prev[j+1],row[j+1],row[j])
                    bm.faces.new(q if side*sign<0 else q[::-1]).material_index = 2+j
            prev = row
    create_mesh_object("metro-d-flank",bm,[bpy.data.materials[k] for k in
                       ("lineLivery","trainTrim","trainDark","trainBody")],
                       ensure_collection("TrainBody"),recalc_normals=False)
    return radius


# One rigid crank, with its roller running in the existing kickplate groove.
# The roller ends 68 mm behind the jamb so even the last 20 mm of overtravel
# leaves it inside the track. Its transverse displacement follows the plug.
BOX_RADIUS = .190
BOX_PIN = .081
BOX_STOP = math.radians(86)


def lower_pivot(profile, stock):
    plug = .077 if stock == "D" else .060
    groove = profile(.716) - (.057 if stock == "D" else .051)
    reach = BOX_RADIUS * math.sin(BOX_STOP) - plug
    return groove - .010 - reach, math.asin(reach / BOX_RADIUS)


def clear_box_sweep(bays, profile):
    """Recess the crank into the jamb. Only the roller needs a narrow outer slot."""
    scene = bpy.context.scene
    if scene.get("metro_box_pockets_v1"):
        return
    for obj in list(scene.objects):
        name = obj.name.split(".")[0]
        if obj.type != "MESH" or name not in ("cabin-wall-lining","d-car-lower-skin","car-side-skin"):
            continue
        lo,hi = world_bounds([obj])
        if lo[2] > .763 or hi[2] < .669:
            continue
        lining = name == "cabin-wall-lining"
        for cx,dw,single,side,_ in bays:
            if single or side < 0:
                continue
            for direction in (-1,1):
                edge = cx + direction*dw/2
                a,b = sorted((edge-direction*.004,edge+direction*(.104 if lining else .083)))
                if hi[0] < a or lo[0] > b:
                    continue
                z0,z1 = (.669,.763) if lining else (.701,.731)
                cut_rectangular_side_opening(obj,a,b,z0,z1,profile(.716)-.16)
    scene["metro_box_pockets_v1"] = True


def lower_guide_housing(bm, edge, sign, side, face, profile, stock):
    # The white cheek is continuous down to the floor. Leave a swept
    # pocket between the two bearing blocks for the rotating box.
    pin, _ = lower_pivot(profile, stock)
    def block(a,b,c,d,lo,hi,mat=4,r=.004):
        add_box_to_bm(bm,(edge+sign*(a+b)/2,side*(c+d)/2,(lo+hi)/2),
                      (b-a,d-c,hi-lo),mat,bevel=r,bevel_segs=2)
    block(.004,.247,face-.062,face+.028,.783,1.012,r=.008)
    block(.106,.247,face-.062,face+.026,.618,.791,r=.008)
    block(.004,.112,face-.062,face+.022,.618,.651,r=.006)
    block(.100,.111,face-.058,face+.022,.650,.784,1,.002)
    for z in (.656,.776):
        block(.048,.120,pin-.024,pin+.022,z-.010,z+.010,r=.005)
    # Return the exposed edge of the cut lining into the dark pocket.
    for z in (.666,.766):
        block(.004,.105,face+.014,profile(z)-.068,z-.003,z+.003,1,.001)
    x, y = edge+sign*BOX_PIN, side*pin
    add_cylinder_to_bm(bm,(x,y,.647),(x,y,.785),.011,3,24)
    for z in (.672,.760):
        add_cylinder_to_bm(bm,(x,y,z-.006),(x,y,z+.006),.017,1,24)


def lower_door_runner(leaf, edge, side, profile, stock, mats):
    bm = bmesh.new()
    sign = int(leaf["metro_open_sign"])
    pin, closed = lower_pivot(profile, stock)
    def case(a,b,w,h,mat,r):
        add_box_to_bm(bm,(-sign*(a+b)/2,0,0),(b-a,w,h),mat,bevel=r,bevel_segs=3)
    # Folded steel enclosure, recessed end cap and small track roller.
    case(-.012,.147,.032,.082,0,.005)
    case(.144,.150,.027,.074,1,.002)
    case(.147,.187,.015,.021,0,.003)
    x = -sign*BOX_RADIUS
    add_cylinder_to_bm(bm,(x,0,-.012),(x,0,.012),.0105,1,24)
    for a in (.014,.129):
        for z in (-.026,.026):
            add_cylinder_to_bm(bm,(-sign*a,-.017,z),(-sign*a,.017,z),.003,1,12)
    bmesh.ops.rotate(bm,cent=Vector((0,0,0)),matrix=Matrix.Rotation(-sign*side*closed,3,"Z"),
                     verts=list(bm.verts))
    runner = create_mesh_object("metro-runner-"+leaf.name[-2:],bm,[mats["doorSatin"],mats["darkSteel"]],
                                ensure_collection("TrainBody"))
    runner.location = (edge+sign*BOX_PIN,side*pin,.716)
    runner["metro_side"] = int(side)
    runner["metro_open_sign"] = sign
    runner["metro_plug_travel"] = leaf["metro_plug_travel"]
    runner["metro_radius"] = BOX_RADIUS
    runner["metro_stop"] = BOX_STOP


def d_flat_led(bm, cx, side):
    # Flat amber diffuser flush with the underside of the operator cover.
    prev = None
    for w,h,r,z,mat in ((.166,.032,.029,2.633,0),(.166,.032,.029,2.630,0),
                         (.158,.024,.023,2.629,3),(.154,.020,.019,2.6285,1)):
        row = [bm.verts.new((cx+x,side*(1.401+y),z))
               for x,y in rounded_rect_ring(0,0,w,h,r,corner_segs=6)]
        if prev:
            add_bridged_rings(bm,prev,row,mat)
        prev = row
    bm.faces.new(prev).material_index = 1


def upgrade_passenger_doors(stock_cls, mats, *, doors_only=False):
    """Rebuild passenger door leaves, fixed jambs and sliding gear for both banks."""
    door_objs = [o for o in bpy.data.objects if o.type == "MESH" and DOOR_NAME_RE.search(o.name)]
    if not door_objs:
        return {"doors_rebuilt": 0, "doorways": 0}

    profile_fn = d_door_profile() if stock_cls == "D" else sample_bodyside_profile(stock_cls)

    if stock_cls == "D":
        scene = bpy.context.scene
        nose = -1 if scene.get("metro_train_lamp") == "tail" else 1
        if scene["metro_train_kind"] == "cab":
            center = canonical_doorways("D","cab")[-1][0]
            for obj in door_objs:
                if obj.get("metro_crew_only") or nose*obj.location.x > 4.3:
                    obj.location.x = nose*center
            hull = forward_d_entry(nose, profile_fn)
        paint_d_shoulder(nose)

    for old in list(bpy.data.objects):
        if old.name.startswith("metro-runner-"):
            bpy.data.objects.remove(old, do_unlink=True)
    bays = list(door_bays(door_objs, stock_cls))

    if stock_cls in ("D", "L"):
        cut_way_ends(stock_cls, bays, profile_fn)
        clear_box_sweep(bays, profile_fn)
        # Strip only the original low grilles on partial upgrades, leaving
        # the cant-rail reveals in the same mesh intact.
        pillar = bpy.data.objects.get("metro-pillar-fittings")
        if pillar:
            bm = bmesh.new()
            bm.from_mesh(pillar.data)
            bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < 1], context="VERTS")
            bm.to_mesh(pillar.data)
            bm.free()

    # Remove orphaned legacy door-leaf sub-meshes detached during initial import
    orphan_prefixes = (
        "d-door-interior-jamb", "d-door-interior-sill", "d-door-interior-header",
        "cabin-door-jamb-handle", "cabin-door-threshold-groove",
        "train-door-perimeter-seal",
        "train-door-meeting-seal",
        "train-door-window",
        "cabin-door-kick-rail",
        "cabin-door-leaf-warnings",
        "cabin-door-meeting-seal",
        "cabin-door-pull-recess",
        "cabin-door-pull-rim",
        "cabin-door-window-gasket",
        "d-door-window-exterior-gasket",
        "d-door-window-reveal-edge",
        "d-passenger-door-handle", "d-passenger-door-seal", "d-door-interior-panel",
        "d-door-interior-seal", "d-door-interior-lower-corner", "d-door-lower-corner-infill",
        "d-door-interior-upper-corner", "d-door-upper-corner-infill",
    )
    removed_orphans = 0
    for o in list(bpy.data.objects):
        if o.type != "MESH" or o.get("metro_upgrade_v1"):
            continue
        low = o.name.lower()
        # Legacy fixed rubber blocks straddle the plug path and pierce the new stiles.
        old_jamb = (low.startswith("mesh_") and o.active_material == mats["rubber"]
                    and abs(o.dimensions.x - .06) < .001 and abs(o.dimensions.z - 2.06) < .001)
        if old_jamb or low.startswith(orphan_prefixes):
            bpy.data.objects.remove(o, do_unlink=True)
            removed_orphans += 1

    body_col = ensure_collection("TrainBody")
    pocket_mats = [mats[k] for k in ("trainBody", "darkSteel", "rubber", "doorSatin", "cabinLining", "cabinLight")]
    bm_pockets = bmesh.new()
    tracks = bmesh.new()
    portal = bmesh.new()
    indicators = bmesh.new()
    z0, z1 = DOOR_SILL_Z, DOOR_HEAD_Z
    for cx, dw, single, side, leaves in bays:
        for obj in leaves:
            if single:
                obj["metro_crew_only"] = True
            build_sculpted_door_leaf(obj, profile_fn, stock_cls, cx, dw, single, side, mats)

        operator_tracks(tracks,cx,dw,profile_fn,stock_cls,side,leaves)
        concealed = stock_cls in ("D", "L") and not single
        if concealed:
            recessed_ways(bm_pockets, cx, dw, profile_fn, side, leaves)
            for obj in leaves:
                lower_door_runner(obj, cx+obj["metro_open_sign"]*dw/2, side, profile_fn, stock_cls, mats)
        elif single:
            d_door_returns(bm_pockets, cx, dw, profile_fn, side)
        if single:
            d_crew_portal(portal, cx, dw, profile_fn, side)
        else:
            door_portal(portal,cx,dw,profile_fn,stock_cls,side)

        # One continuous return, stepped in section and curved down to the sill.
        for direction in (-1, 1):
            edge = cx + direction * dw / 2
            prev = None
            heights = [.632, .65, .69, .72, .75, .81, .86, .91, 1.05, 1.35, 1.6,
                       1.85, 2.3, 2.4, 2.49, 2.54, 2.58, 2.6115]
            if stock_cls == "D":
                heights = sorted(heights + [.6859,.7678,.8601,.9618,1.0722,1.19,1.3142,
                                            1.4436,1.52,1.5769,1.7128,2.2564,2.35,2.3858,2.51])
            if concealed:
                heights[0], heights[-1] = .634, 2.594
                heights = sorted(heights + [.669,.701,.731,.763])
            for z in heights:
                yp = profile_fn(z)
                # Carry the dark lip past the very end of the window panel.
                # Otherwise its square corner cuts through the angled return.
                section = [(.014, -.002), (-.003, -.002), (-.005, .012),
                           (-.005, .048), (-.014, .055), (-.014, .077),
                           (.001, .083), (.006, .083), (.006, .063), (.03, .063)]
                if concealed:
                    section = [(.001,.001), (-.003,.001), (-.004,.012), (-.004,.048),
                               (-.014,.056), (-.014,.077), (.001,.083), (.006,.083),
                               (.006,.063), (.030,.063)]
                elif stock_cls == "D":
                    section = [(.001,.001), (-.003,.001), (-.004,.012), (-.004,.048),
                               (-.004,.055), (-.004,.077), (.001,.083), (.006,.083),
                               (.006,.063), (.030,.063)]
                ring = [bm_pockets.verts.new((edge + direction*x, side*(yp-depth), z))
                        for x, depth in section]
                if prev:
                    for i, material in enumerate((1,1,2,2,2,2,4,4,4,1)):
                        if concealed and .669 < z <= .763:
                            # Cut back the lining for the swing, and the outer
                            # edge seal only through the narrow roller throat.
                            if i >= 2 or .701 < z <= .731:
                                continue
                        j = (i+1) % len(ring)
                        bm_pockets.faces.new((prev[i], prev[j], ring[j], ring[i])).material_index = material
                else:
                    bm_pockets.faces.new(ring).material_index = 1
                prev = ring
            bm_pockets.faces.new(prev).material_index = 1

        if stock_cls == "D" and not single:
            d_flat_led(indicators,cx,side)
        elif not single:
            # Twin status lenses and the sounder recessed into the operator soffit.
            py = side*(jamb_face(stock_cls)+.063)
            for offset,mi in ((-.063,1),(.063,2)):
                origin = (cx+offset,py,2.632)
                turned_part(indicators,origin,(0,0,-1),[(-.006,.029),(.003,.029),(.006,.026)],0,36)
                turned_part(indicators,origin,(0,0,-1),[(.004,.023),(.01,.021),(.018,.016),(.021,.01)],mi,36)
            speaker = (cx+.223,py,2.632)
            turned_part(indicators,speaker,(0,0,-1),[(-.005,.041),(.002,.041),(.004,.037)],0,36)
            for j in range(-2,3):
                add_box_to_bm(indicators,(speaker[0],py+j*.01,2.628),(.06-.008*abs(j),.004,.002),3)

        # Fixed curved skirt closes the old door tail below the guide bed.
        prev = None
        for z in (z0,.582,.603,.620):
            y = profile_fn(z)
            ring = [bm_pockets.verts.new((cx+x,side*d,z))
                    for x,d in ((-dw/2,y),(dw/2,y),(dw/2,y-.055),(-dw/2,y-.055))]
            if prev:
                add_bridged_rings(bm_pockets,prev,ring,0)
            else:
                bm_pockets.faces.new(ring).material_index = 0
            prev = ring
        bm_pockets.faces.new(prev).material_index = 1

    if stock_cls == "D" and bpy.context.scene["metro_train_kind"] == "cab":
        # Form the leaf, jamb, header and sill on the very same nose section.
        # Keep the hinge axis straight by leaving its inner post plumb.
        def wrap(p):
            if nose*p.x > 5.40:
                delta = hull(p.x,p.z) - profile_fn(p.z)
                p.y += math.copysign(1,p.y)*delta
        for obj in door_objs:
            if obj.get("metro_crew_only"):
                bpy.context.view_layer.update()
                edit_world_vertices(obj,wrap)
                set_smooth_by_angle(obj.data,32)
        for bm in (bm_pockets,portal):
            for v in bm.verts:
                wrap(v.co)

    if not doors_only:
        fascia = bmesh.new()
        operator_fascia(fascia,stock_cls,bays)
        create_mesh_object("metro-operator-fascia",fascia,pocket_mats,ensure_collection("PassengerInterior"))
    finish_operator_tracks(tracks, pocket_mats, body_col)
    create_mesh_object("metro-door-portal",portal,pocket_mats,ensure_collection("PassengerInterior"))
    create_mesh_object("metro-doorway-pockets-grooved", bm_pockets, pocket_mats, body_col, smooth_angle=35.0)
    create_mesh_object("metro-d-door-led" if stock_cls == "D" else "metro-door-indicators",indicators,[mats["doorSatin"],mats["cabButtonAmber"],
                       mats["cabEmergencyRed"],mats["trainDark"]],ensure_collection("PassengerInterior"))

    return {"doors_rebuilt": len(door_objs), "doorways": len(bays), "removed_orphans": removed_orphans}


# ---------------------------------------------------------------------------
# PILLAR 1: Non-Flat Recessed Driver Crew Doors (A, B, C, L cabs)
# ---------------------------------------------------------------------------

def cut_rectangular_side_opening(obj, x0, x1, z0, z1, y_min_abs):
    """Cleanly bisect a thin side-shell mesh along X=x0/x1 and Z=z0/z1 and delete faces inside the opening on BOTH ±Y sides."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    wm = obj.matrix_world
    wmi = wm.inverted()

    # Transform to world space for exact cutting, then back to local
    bmesh.ops.transform(bm, matrix=wm, verts=bm.verts)

    def select_side_geom():
        # Include any face intersecting the expanded crew door X/Z zone on |Y| > y_min_abs - 0.15
        g_faces = [
            f for f in bm.faces
            if any(abs(v.co.y) >= y_min_abs - 0.15 for v in f.verts)
            and max(v.co.x for v in f.verts) >= x0 - 0.6
            and min(v.co.x for v in f.verts) <= x1 + 0.6
            and max(v.co.z for v in f.verts) >= z0 - 0.5
            and min(v.co.z for v in f.verts) <= z1 + 0.5
        ]
        g_edges = list({e for f in g_faces for e in f.edges})
        g_verts = list({v for f in g_faces for v in f.verts})
        return g_faces + g_edges + g_verts

    for co, no in [
        (Vector((x0, 0.0, 0.0)), Vector((1.0, 0.0, 0.0))),
        (Vector((x1, 0.0, 0.0)), Vector((1.0, 0.0, 0.0))),
        (Vector((0.0, 0.0, z0)), Vector((0.0, 0.0, 1.0))),
        (Vector((0.0, 0.0, z1)), Vector((0.0, 0.0, 1.0))),
    ]:
        geom = select_side_geom()
        if geom:
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, clear_inner=False, clear_outer=False)

    # Delete faces strictly inside [x0, x1] x [z0, z1] on |Y| >= y_min_abs
    del_faces = []
    for f in bm.faces:
        c = f.calc_center_median()
        if abs(c.y) >= y_min_abs and (x0 + 0.002) < c.x < (x1 - 0.002) and (z0 + 0.002) < c.z < (z1 - 0.002):
            del_faces.append(f)

    if del_faces:
        bmesh.ops.delete(bm, geom=del_faces, context="FACES")

    bmesh.ops.transform(bm, matrix=wmi, verts=bm.verts)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return len(del_faces)


def crew_exterior_fittings(bm_surr, stock_cls, cx, hw, half_w, side, crew_z1, profile_fn):
    # Gutter with a folded edge, vertical grab irons and bolted standoffs.
    gutter = 2*hw + (.048 if stock_cls == "A" else .102)
    add_box_to_bm(bm_surr, (cx, side*(half_w+.012), crew_z1+.033),
                  (gutter, .038, .015), 0, bevel=.003)
    add_box_to_bm(bm_surr, (cx, side*(half_w+.024), crew_z1+.024),
                  (gutter-.016, .014, .006), 1)
    for direction in (-1, 1):
        rx = cx + direction * (hw + .065)
        for rz in (.937, 1.826):
            add_box_to_bm(bm_surr, (rx, side*(half_w+.005), rz), (.062,.014,.074), 3, bevel=.005)
            for dx in (-.018, .018):
                add_cylinder_to_bm(bm_surr, (rx+dx,side*(half_w+.011),rz+.021),
                                   (rx+dx,side*(half_w+.015),rz+.021), .005, 1, 8)
        # Bent tubular returns, tangent to the long vertical span.
        path = [(0, .937)]
        for h, sense in ((.968, -1), (1.795, 1)):
            for i in range(6):
                t = math.pi/2 * (i/5 if sense < 0 else 1-i/5)
                path.append((.016+.031*math.sin(t), h+sense*.031*math.cos(t)))
        path.append((0, 1.826))
        prev = None
        for i, (dy,z) in enumerate(path):
            tangent = (Vector(path[min(i+1,len(path)-1)]) - Vector(path[max(i-1,0)])).normalized()
            ring = []
            for k in range(12):
                t = k * math.tau / 12
                r = .012 * math.sin(t)
                ring.append(bm_surr.verts.new((rx+.012*math.cos(t),
                            side*(half_w+dy+r*tangent.y), z-r*tangent.x)))
            if prev:
                add_bridged_rings(bm_surr, prev, ring, 3)
            prev = ring

    sill_y = profile_fn(.79)
    add_box_to_bm(bm_surr, (cx, side*(sill_y-.036), .783), (.51,.105,.026), 3, bevel=.004)
    for off in (.005,.023,.041):
        add_box_to_bm(bm_surr, (cx,side*(sill_y-off),.797), (.47,.006,.003), 1)
    for st_z in (.568,.67):
        ys = profile_fn(st_z)
        add_box_to_bm(bm_surr, (cx,side*(ys+.012),st_z), (.37,.051,.054), 4, bevel=.006)
        add_box_to_bm(bm_surr, (cx,side*(ys+.031),st_z-.018), (.34,.035,.012), 3, bevel=.002)
        for k in range(-6,7):
            add_box_to_bm(bm_surr, (cx+k*.024,side*(ys+.044),st_z-.010), (.011,.012,.005), 3)

def l_crew_post(bm, edge, nose, side):
    # The partition is only 98 mm behind the moving edge on L. Leave the
    # upper drive bay open right back to it and recess both lower slides.
    for bottom, top, inset in hinge_bays(.762, 2.558):
        if inset >= .089:
            continue
        front = edge - nose*inset
        rear = edge - nose*.099
        add_box_to_bm(bm, ((front+rear)/2, side*1.234, (bottom+top)/2),
                      (abs(front-rear), .242, top-bottom), 5, bevel=.004)
    # Bridge the three bays to the fixed seal, following the tapered wall.
    add_box_to_bm(bm, (edge-nose*.045, side*1.361, 1.66), (.086,.020,1.79), 5, bevel=.003)


def upgrade_crew_doors(stock_cls, lamp, mats, *, convert_drop_light=False):
    """Build recessed side access doors, optionally converting C's leading cab at export."""
    scene = bpy.context.scene
    spec = STOCK_SPECS.get(stock_cls)
    if not spec or (stock_cls not in ("A", "B", "L") and not (stock_cls == "C" and convert_drop_light)):
        return {"crew_doors": 0}

    half_w = spec["width"] * 0.5
    nose_sign = -1.0 if lamp == "tail" else 1.0

    # Find crew door X/Z bounds from existing crew-door-frame (or cached on scene if re-running!)
    crew_x0 = scene.get("metro_crew_x0")
    crew_x1 = scene.get("metro_crew_x1")
    crew_z0 = scene.get("metro_crew_z0", 0.76)
    crew_z1 = scene.get("metro_crew_z1", 2.56)
    if stock_cls == "C":
        # Extend the existing drop-light opening down to a boarding sill.
        cx = nose_sign * (spec["length"]/2 + spec["cab_extension"] - 1.48)
        crew_x0, crew_x1 = cx - .31, cx + .31
        window = bpy.data.objects.get("metro-cab-drop-light")
        if window:
            bpy.data.objects.remove(window, do_unlink=True)

    if crew_x0 is None or crew_x1 is None:
        frame_obj = next(
            (o for o in bpy.data.objects if o.type == "MESH" and "crew-door-frame" in o.name.lower() and not o.get("metro_upgrade_v1")),
            None,
        )
        if frame_obj is None:
            return {"crew_doors": 0}
        pts = [frame_obj.matrix_world @ Vector(c) for c in frame_obj.bound_box]
        crew_x0 = round(min(p.x for p in pts), 4)
        crew_x1 = round(max(p.x for p in pts), 4)
        crew_z0 = round(min(p.z for p in pts), 4)
        crew_z1 = round(max(p.z for p in pts), 4)
        scene["metro_crew_x0"] = crew_x0
        scene["metro_crew_x1"] = crew_x1
        scene["metro_crew_z0"] = crew_z0
        scene["metro_crew_z1"] = crew_z1

    # Move the access pocket away from the tapered nose paint. Remap
    # the pre-cut side sheet too, keeping the shell ends fixed.
    # On an eight-car A the end PSD leaves only a small margin behind the
    # rear handrail. Shorten the gutter instead of shifting past that limit.
    target = {"A":.055, "B":.105}.get(stock_cls,0)
    if abs(target-scene.get("metro_crew_setback",0))>.0001:
        setback = target-scene.get("metro_crew_setback",0)
        rear,front = sorted((crew_x0*nose_sign,crew_x1*nose_sign))
        if scene.get("metro_crew_cut_v1"):
            for name in ("cab-shell","driver-cab-lining"):
                def aft(p):
                    if (abs(p.y)>half_w-.17 and crew_z0-.001<=p.z<=crew_z1+.001
                            and rear-.001 <= nose_sign*p.x <= front+.001):
                        p.x -= nose_sign*setback
                edit_world_vertices(bpy.data.objects[name],aft)
        crew_x0 -= nose_sign*setback
        crew_x1 -= nose_sign*setback
        scene["metro_crew_x0"],scene["metro_crew_x1"] = crew_x0,crew_x1
        scene["metro_crew_setback"] = target

    # Remove the original crew door panels.
    removed_old = 0
    for o in list(bpy.data.objects):
        if o.type != "MESH" or o.get("metro_upgrade_v1"):
            continue
        low = o.name.lower()
        if any(k in low for k in ("-crew-door", "-crew-window-seal", "-cab-side-window")):
            if not low.startswith("driver-cab-"):  # keep rear cab bulkhead door!
                bpy.data.objects.remove(o, do_unlink=True)
                removed_old += 1

    # Cut real crew-door openings into cab-shell, driver-cab-lining, and any overlapping cab paint layers (once only!)
    cut_faces = 0
    if not scene.get("metro_crew_cut_v1"):
        for shell_name in ("cab-shell", "driver-cab-lining", "cab-face-paint", "cab-livery-paint", "c-cab-cheek-paint"):
            so = bpy.data.objects.get(shell_name)
            if so and so.type == "MESH":
                cut_faces += cut_rectangular_side_opening(so, crew_x0, crew_x1, crew_z0, crew_z1, half_w - 0.22)
        scene["metro_crew_cut_v1"] = True

    profile_fn = sample_bodyside_profile(stock_cls)

    body_col = ensure_collection("TrainBody")
    cab_col = ensure_collection("DriverCab")

    cx = (crew_x0 + crew_x1) * 0.5
    cz = (crew_z0 + crew_z1) * 0.5
    hw = (crew_x1 - crew_x0) * 0.5
    hh = (crew_z1 - crew_z0) * 0.5

    # Build Recessed Crew Door Surround & Boarding Stirrups (TrainBody)
    surr_mats = [mats["trainBody"], mats["darkSteel"], mats["rubber"], mats["doorSatin"], mats["trainDark"]]
    flush = stock_cls == "L"
    if flush:
        surr_mats.append(mats["cabinLining"])
    bm_surr = bmesh.new()

    # Build Inset Sculpted Non-Flat Crew Door Panel with Real Pierced Window (DriverCab)
    leaf_mats = [mats["trainBody"], mats["cabinLining"], mats["rubber"], mats["glass"],
                 mats["doorSatin"], mats["trainDark"], mats["cabinBrushedMetal"], mats["cabSafetyYellow"]]
    if stock_cls == "L":
        leaf_mats.append(bpy.data.materials["lineLivery"])
    bm_leaf = bmesh.new()

    for side in (-1, 1):
        flip_out = (side < 0)
        flip_in = (side > 0)

        # A pressed return folds all the way through the cut to the inside liner.
        # Profiled corners have matching stations on both lips, including the sill.
        prev = None
        reveal = (
                (-.019, .019, -.004, 0), (.004, .048, -.005, 0),
                (.023, .066, .028, 0), (.024, .066, .040, 1),
                (.042, .057, .045, 2), (.042, .057, .087, 2),
                (.025, .065, .092, 1), (.011, .071, .080, 0),
                (.011, .071, .026, 0), (-.019, .019, .019, 0))
        if flush:
            # Thin outer rim and an unobstructed inward path all the way
            # through the seal. The first ring closes the square shell cut.
            reveal = ((-.001,.001,.001,0), (.025,.058,.001,0),
                      (.031,.060,.004,2), (.034,.060,.008,2),
                      (.034,.060,.060,2), (.026,.064,.066,5),
                      (-.002,.002,.040,5))
        for inset, radius, depth, material in reveal:
            ring = [bm_surr.verts.new((x, side * (profile_fn(z) - depth), z))
                    for x,z in rounded_rect_ring(cx, cz, hw-inset, hh-inset, radius, 5, 8)]
            if prev:
                add_bridged_rings(bm_surr, prev, ring, material)
            else:
                start = ring
            prev = ring
        add_bridged_rings(bm_surr, prev, start, 0)

        if flush:
            l_crew_post(bm_surr, cx - nose_sign*(hw-.038), nose_sign, side)
        else:
            crew_exterior_fittings(bm_surr, stock_cls, cx, hw, half_w, side, crew_z1, profile_fn)

        CREW_RECESS = .002 if flush else .046
        CREW_THICK = .052 if flush else .038
        door_hw = hw - .038
        door_hh = hh - .038

        win_hw = min(door_hw * .72, .175)
        win_z0, win_z1 = 1.598, 2.407
        win_cz = (win_z0 + win_z1) * 0.5
        win_hh = (win_z1 - win_z0) * 0.5
        win_rad = 0.062

        r_glass = rounded_rect_ring(cx, win_cz, win_hw - 0.018, win_hh - 0.018, win_rad - 0.016, corner_segs=5)
        r_gask = rounded_rect_ring(cx, win_cz, win_hw + 0.018, win_hh + 0.018, win_rad + 0.012, corner_segs=5)
        r_bev = rounded_rect_ring(cx, cz, door_hw - 0.012, door_hh - 0.012, 0.056, corner_segs=5)
        r_edge = rounded_rect_ring(cx, cz, door_hw, door_hh, 0.060, corner_segs=5)
        r_cm1 = [(a[0] + (b[0] - a[0]) * 0.33, a[1] + (b[1] - a[1]) * 0.33) for a, b in zip(r_gask, r_bev)]
        r_cm2 = [(a[0] + (b[0] - a[0]) * 0.67, a[1] + (b[1] - a[1]) * 0.67) for a, b in zip(r_gask, r_bev)]

        def cy_out(z, extra=0.0):
            return side * (profile_fn(z) - CREW_RECESS - extra)

        def cy_in(z, extra=0.0):
            return side * (profile_fn(z) - CREW_RECESS - CREW_THICK + extra)

        vo_edge = [bm_leaf.verts.new((x, cy_out(z, 0.007), z)) for (x, z) in r_edge]
        vo_bev = [bm_leaf.verts.new((x, cy_out(z, 0.0), z)) for (x, z) in r_bev]
        vo_cm2 = [bm_leaf.verts.new((x, cy_out(z, 0.0), z)) for (x, z) in r_cm2]
        vo_cm1 = [bm_leaf.verts.new((x, cy_out(z, 0.0), z)) for (x, z) in r_cm1]
        vo_gask = [bm_leaf.verts.new((x, cy_out(z, -0.002), z)) for (x, z) in r_gask]
        vo_gstep = [bm_leaf.verts.new((x, cy_out(z, 0.011), z)) for (x, z) in r_glass]
        vo_gl = [bm_leaf.verts.new((x, cy_out(z, 0.016), z)) for (x, z) in r_glass]

        vi_edge = [bm_leaf.verts.new((x, cy_in(z, 0.004), z)) for (x, z) in r_edge]
        vi_bev = [bm_leaf.verts.new((x, cy_in(z, 0.0), z)) for (x, z) in r_bev]
        vi_cm2 = [bm_leaf.verts.new((x, cy_in(z, 0.0), z)) for (x, z) in r_cm2]
        vi_cm1 = [bm_leaf.verts.new((x, cy_in(z, 0.0), z)) for (x, z) in r_cm1]
        vi_gask = [bm_leaf.verts.new((x, cy_in(z, -0.002), z)) for (x, z) in r_gask]
        vi_gstep = [bm_leaf.verts.new((x, cy_in(z, 0.012), z)) for (x, z) in r_glass]
        vi_gl = [bm_leaf.verts.new((x, cy_in(z, 0.018), z)) for (x, z) in r_glass]

        # Outer curved door panel (trainBody) + stepped rubber window gasket (rubber)
        add_bridged_rings(bm_leaf, vo_edge, vo_bev, 0, flip=flip_out)
        add_bridged_rings(bm_leaf, vo_bev, vo_cm2, 0, flip=flip_out)
        add_bridged_rings(bm_leaf, vo_cm2, vo_cm1, 0, flip=flip_out)
        add_bridged_rings(bm_leaf, vo_cm1, vo_gask, 0, flip=flip_out)
        add_bridged_rings(bm_leaf, vo_gask, vo_gstep, 2, flip=flip_out)
        add_bridged_rings(bm_leaf, vo_gstep, vo_gl, 2, flip=flip_out)

        # Inner curved door panel (cabinLining) + inner rubber window gasket
        add_bridged_rings(bm_leaf, vi_edge, vi_bev, 1, flip=flip_in)
        add_bridged_rings(bm_leaf, vi_bev, vi_cm2, 1, flip=flip_in)
        add_bridged_rings(bm_leaf, vi_cm2, vi_cm1, 1, flip=flip_in)
        add_bridged_rings(bm_leaf, vi_cm1, vi_gask, 1, flip=flip_in)
        add_bridged_rings(bm_leaf, vi_gask, vi_gstep, 2, flip=flip_in)
        add_bridged_rings(bm_leaf, vi_gstep, vi_gl, 2, flip=flip_in)

        # Perimeter rubber weatherstrip & inner glass channel
        add_bridged_rings(bm_leaf, vi_edge, vo_edge, 2, flip=flip_out)
        add_bridged_rings(bm_leaf, vo_gl, vi_gl, 2, flip=flip_out)

        # The glazing material is already double sided. One pane avoids compounded tint.
        bm_leaf.faces.new(vo_gl).material_index = 3
        for z, h, depth, material in ((1.934,.032,.020,2),(1.942,.008,.013,4),(1.594,.009,.006,4)):
            add_box_to_bm(bm_leaf,(cx,cy_out(z,depth),z), (win_hw*2,.009,h),material)
        for x in (cx-.115,cx+.115):
            add_box_to_bm(bm_leaf,(x,cy_in(1.93,-.006),1.93),(.042,.018,.022),4,bevel=.003)
        if not flush:
            hx = cx - nose_sign*(door_hw-.017)
            for z in (1.025,1.515,2.29):
                add_cylinder_to_bm(bm_leaf,(hx,cy_out(z,-.009),z-.042),
                                   (hx,cy_out(z,-.009),z+.042),.011,4,12)

        # Exterior recessed flush latch cup & paddle handle (forward side of crew door)
        latch_x = cx + nose_sign * (door_hw - 0.075)
        latch_z = 1.44
        # On L the paddle and lock sit behind the outer sheet in a cut cup.
        yo_l = cy_out(latch_z, .023 if flush else 0.0)
        if flush:
            add_box_to_bm(bm_leaf, (latch_x, yo_l-side*.003, 1.39), (.080,.009,.254), 5)
            for dx in (-.039,.039):
                add_box_to_bm(bm_leaf,(latch_x+dx,yo_l+side*.012,1.39),(.004,.024,.254),2)
            for z in (1.265,1.515):
                add_box_to_bm(bm_leaf,(latch_x,yo_l+side*.012,z),(.074,.024,.004),2)
        add_box_to_bm(bm_leaf, (latch_x, yo_l + side * 0.002, latch_z), (0.068, 0.008, 0.145), 5, bevel=0.002)
        for dx in (-.032, .032):
            add_box_to_bm(bm_leaf,(latch_x+dx,yo_l+side*.007,latch_z),(.006,.012,.15),4,bevel=.002)
        add_box_to_bm(bm_leaf, (latch_x - nose_sign * 0.010, yo_l + side * 0.012, latch_z), (0.024, 0.014, 0.112), 4, bevel=0.004)
        for radius, depth, material in ((.019,.005,4),(.011,.008,5)):
            add_cylinder_to_bm(bm_leaf,(latch_x,yo_l,latch_z-.11),
                               (latch_x,yo_l+side*depth,latch_z-.11),radius,material,16)
        add_box_to_bm(bm_leaf,(latch_x,yo_l+side*.009,latch_z-.11),(.004,.004,.013),4)
        if not flush:
            safety_z = .935
            for dx in (-.19,.19):
                add_box_to_bm(bm_leaf,(cx+dx,cy_out(safety_z,-.002),safety_z),(.064,.005,.017),7)
        else:
            # Keep the moving stripe just below the exterior plane.
            lx0, lx1 = cx - door_hw + .016, cx + door_hw - .016
            z_cuts = (0.88, 0.91, 1.22)
            out_r = [[bm_leaf.verts.new((lx0, cy_out(lz, -.0015), lz)),
                      bm_leaf.verts.new((lx1, cy_out(lz, -.0015), lz))] for lz in z_cuts]
            in_r = [[bm_leaf.verts.new((lx0, cy_out(lz, .0008), lz)),
                     bm_leaf.verts.new((lx1, cy_out(lz, .0008), lz))] for lz in z_cuts]
            for iz in range(len(z_cuts) - 1):
                bm_leaf.faces.new((out_r[iz][0], out_r[iz][1], out_r[iz + 1][1], out_r[iz + 1][0])).material_index = 8
                bm_leaf.faces.new((in_r[iz][0], in_r[iz + 1][0], in_r[iz + 1][1], in_r[iz][1])).material_index = 8
                bm_leaf.faces.new((in_r[iz][0], out_r[iz][0], out_r[iz + 1][0], in_r[iz + 1][0])).material_index = 8
                bm_leaf.faces.new((out_r[iz][1], in_r[iz][1], in_r[iz + 1][1], out_r[iz + 1][1])).material_index = 8
            bm_leaf.faces.new((in_r[0][0], in_r[0][1], out_r[0][1], out_r[0][0])).material_index = 8
            bm_leaf.faces.new((out_r[-1][0], out_r[-1][1], in_r[-1][1], in_r[-1][0])).material_index = 8

        # Interior crew-door horizontal grab handle + brushed metal kickplate
        yi_l = cy_in(1.36, 0.0)
        add_cylinder_to_bm(bm_leaf, (cx - 0.14, yi_l - side * 0.036, 1.36), (cx + 0.14, yi_l - side * 0.036, 1.36), 0.012, 6, segments=10)
        add_cylinder_to_bm(bm_leaf, (cx - 0.14, yi_l - side * 0.036, 1.36), (cx - 0.14, yi_l, 1.36), 0.011, 6, segments=8)
        add_cylinder_to_bm(bm_leaf, (cx + 0.14, yi_l - side * 0.036, 1.36), (cx + 0.14, yi_l, 1.36), 0.011, 6, segments=8)
        yi_k = cy_in(0.86, 0.0)
        add_box_to_bm(bm_leaf, (cx, yi_k - side * 0.003, 0.86), (door_hw * 1.78, 0.006, 0.13), 6, bevel=0.0015)

    create_mesh_object("metro-crew-door-recessed-surround", bm_surr, surr_mats, body_col, smooth_angle=35.0)
    panel = create_mesh_object("metro-crew-door-recessed-panel", bm_leaf, leaf_mats, cab_col, smooth_angle=35.0)
    if flush:
        cut_rectangular_side_opening(panel, latch_x-.037, latch_x+.037, 1.267, 1.513, half_w-.0025)

    return {"crew_doors": 2, "removed_old": removed_old, "cut_faces": cut_faces}


# ---------------------------------------------------------------------------
# PILLAR 3: High-Detail Class 700/0-Inspired Wrap-Around Driver Cab Interior
# ---------------------------------------------------------------------------

def upgrade_driver_cab(stock_cls, lamp, mats):
    """Rebuild the driving position and stock-specific desk around the saved anchors."""
    scene = bpy.context.scene
    spec = STOCK_SPECS.get(stock_cls)
    if not spec:
        return {"driver_cab": False}

    nose_sign = -1.0 if lamp == "tail" else 1.0

    # Read authoritative anchor metrics from existing console/seat (or cached on scene for idempotency)
    if scene.get("metro_cab_anchor_x") is None:
        cons_o = bpy.data.objects.get("driver-cab-console")
        seat_o = bpy.data.objects.get("driver-cab-seat")
        ped_o = bpy.data.objects.get("driver-cab-seat-pedestal")
        if cons_o is None or seat_o is None:
            return {"driver_cab": False}
        c_pts = [cons_o.matrix_world @ Vector(c) for c in cons_o.bound_box]
        s_pts = [seat_o.matrix_world @ Vector(c) for c in seat_o.bound_box]
        p_pts = [ped_o.matrix_world @ Vector(c) for c in ped_o.bound_box] if ped_o else s_pts

        cx_mid = (min(p.x for p in c_pts) + max(p.x for p in c_pts)) * 0.5
        c_half_y = max(abs(p.y) for p in c_pts)
        c_z_bot = min(p.z for p in c_pts)
        c_z_top = max(p.z for p in c_pts)
        floor_z = min(p.z for p in p_pts)
        seat_x = (min(p.x for p in s_pts) + max(p.x for p in s_pts)) * 0.5

        scene["metro_cab_anchor_x"] = round(cx_mid, 4)
        scene["metro_cab_half_y"] = round(c_half_y, 4)
        scene["metro_cab_desk_z"] = round(c_z_bot + (c_z_top - c_z_bot) * 0.42, 4)
        scene["metro_cab_floor_z"] = round(floor_z, 4)
        scene["metro_cab_seat_x"] = round(seat_x, 4)

    anchor_x = float(scene["metro_cab_anchor_x"])
    half_y = float(scene["metro_cab_half_y"])
    desk_z = float(scene["metro_cab_desk_z"])
    floor_z = float(scene["metro_cab_floor_z"])
    seat_x = float(scene["metro_cab_seat_x"])

    # Remove old primitive console, buttons, instrument bezels, controller, and seat meshes
    old_prefixes = (
        "driver-cab-console",
        "driver-cab-controller",
        "driver-cab-instrument",
        "driver-cab-seat",
    )
    removed_cab = 0
    for o in list(bpy.data.objects):
        if o.type != "MESH" or o.get("metro_upgrade_v1"):
            continue
        low = o.name.lower()
        if any(low.startswith(p) for p in old_prefixes):
            bpy.data.objects.remove(o, do_unlink=True)
            removed_cab += 1

    cab_col = ensure_collection("DriverCab")
    hi_col = ensure_collection("DetailHighOnly", parent=cab_col)

    # Local cab frame -> world transform:
    # Local +X = forward toward nose, Local +Y = driver's left, Local +Z = up from floor_z
    # Origin at (anchor_x, 0, floor_z); rotated 180 deg around Z for trail cab!
    # Align the chair, pedals and desk with the wiper-side windscreen.
    # A and C both have a front evacuation door.
    lateral = {"A": -0.745, "C": -0.533}.get(stock_cls, 0)
    cab_xf = Matrix.Translation(Vector((anchor_x, nose_sign * lateral, floor_z))) @ (
        Matrix.Rotation(math.pi, 4, "Z") if nose_sign < 0 else Matrix.Identity(4)
    )
    desk_h = desk_z - floor_z  # ~0.71m above cab floor
    seat_lx = (seat_x - anchor_x) * nose_sign  # negative (behind console)
    w_scale = {"A": 0.49, "C": 0.55}.get(stock_cls, min(1.0, half_y / 1.16))

    # Core driver desk, anti-glare brow and instrument pods stay in all tiers.
    core_mats = [
        mats["cabConsoleWhite"],  # 0
        mats["trainDark"],  # 1
        mats["cabinLining"],  # 2
        mats["driverCabDisplay"],  # 3
        mats["cabPrint"],  # 4
        mats["cabinBrushedMetal"],  # 5
        mats["rubber"],  # 6
        mats["steel"],  # 7
        mats["cabEmergencyRed"],  # 8
        mats["cabSafetyYellow"],  # 9
        mats["cabSeatFabric"],  # 10
        mats["darkSteel"],  # 11
    ]
    core_mats.extend((mats["cabConsoleSlate"], mats["doorSatin"]))
    bm_core = bmesh.new()

    # The seat frame stays fixed. Only the C and A consoles are offset to clear the exit.
    from cab_art import LABELS

    compact = stock_cls in ("A", "C")
    center = 0.045 if stock_cls == "A" else 0.095 if compact else 0
    half = 0.47 if stock_cls == "A" else 0.41 if compact else 1.04
    # Bring the D desk back to the same reach from the cushion as the urban cars.
    reach = seat_lx + 0.633
    hi = bmesh.new()
    panel = bmesh.new()
    core_mats.extend([mats["cabButtonGreen"], mats["cabGrabGreen"], mats["cabButtonAmber"]])
    prints = {bm: [] for bm in (panel, hi)}

    def frame(x, right, height, tilt=0, yaw=0):
        return (
            Matrix.Translation((x + reach, -right, height))
            @ Matrix.Rotation(yaw, 4, "Z")
            @ Matrix.Rotation(tilt, 4, "Y")
        )

    def point(m, u, v, n=0):
        return m @ Vector((-n, -u, v))

    def box(bm, m, u, v, n, w, h, t, material, r=0, angle=0):
        rot = (m.to_3x3() @ Matrix.Rotation(angle, 3, "X")).to_euler()
        add_box_to_bm(bm, point(m, u, v, n), (t, w, h), material, rot, r)

    def stamp(bm, m, u, v, n, w, h, rect, mi=4):
        prints[bm].append((m, u, v, n, w, h, rect, mi))

    def strip(m, u, v, n, w, index):
        x, y = index % 2 * 512, 240 + index // 2 * 64
        stamp(hi, m, u, v, n, w, w / 8, (x, y, 512, 64))

    def label(m, u, v, n, index, w=0.043):
        x, y = LABELS.index(index) % 8 * 128, LABELS.index(index) // 8 * 40
        stamp(hi, m, u, v, n, w, w * 0.3125, (x, y, 128, 40))

    def round_part(bm, m, u, v, profile, mi, steps=16):
        turned_part(bm, point(m, u, v), m.to_3x3() @ Vector((-1, 0, 0)), profile, mi, steps)

    def button(m, u, v, name, mi=15, angle=None):
        if angle is not None:
            box(hi, m, u, v, 0.002, 0.044, 0.038, 0.005, 5, 0.001)
            stamp(hi, m, u, v, 0.0049, 0.042, 0.036, (768, 864, 256, 160))
            round_part(hi, m, u, v, [(0.005, 0.013), (0.014, 0.012)], 6)
            box(hi, m, u, v, 0.021, 0.010, 0.033, 0.018, 1, 0.002, angle)
            box(
                hi,
                m,
                u + 0.011 * math.sin(angle),
                v + 0.011 * math.cos(angle),
                0.0303,
                0.004,
                0.005,
                0.001,
                2,
                0,
                angle,
            )
        else:
            round_part(hi, m, u, v, [(0, 0.017), (0.004, 0.017), (0.006, 0.015)], 13, 20)
            round_part(hi, m, u, v, [(0.006, 0.013), (0.009, 0.012)], mi, 20)
            if mi == 14:
                round_part(hi, m, u, v, [(0.009, 0.009), (0.010, 0.008)], 2)
        label(m, u, v - 0.030, 0.00065, name, 0.049)

    def gauge(m, u, v, r, white=False):
        round_part(panel, m, u, v, [(0, r), (0.011, r), (0.015, r * 0.94)], 6, 32)
        round_part(panel, m, u, v, [(0.015, r * 0.91), (0.016, r * 0.87)], 13, 32)
        # Clip the square artwork to the inner circular lip.
        prints[panel].append((m, u, v, 0.0165, r * 1.7, r * 1.7, (0 if white else 256, 368, 256, 256), 4, True))
        label(m, u, v - r - 0.014, 0.0006, "电压表" if white else "压力表", 0.060)

    def screen(m, u, v, w, kind):
        h = w * 0.75
        box(panel, m, u, v, 0.009, w + 0.049, h + 0.048, 0.020, 1, 0.007)
        box(panel, m, u, v, 0.020, w + 0.014, h + 0.014, 0.006, 6, 0.002)
        stamp(panel, m, u, v, 0.0235, w, h, (768 * kind, 0, 768, 576), 3)
        for side in (-1, 1):
            for end in (-1, 1):
                round_part(
                    hi,
                    m,
                    u + side * (w / 2 + 0.016),
                    v + end * h * 0.46,
                    [(0.019, 0.004), (0.020, 0.003)],
                    11,
                    8,
                )
            for j in range(10):
                box(hi, m, u + side * (w / 2 + 0.016), v + 0.005 * (j - 4.5), 0.0194, 0.007, 0.002, 0.001, 6)

    # Sculpted pedestal bases and continuous worktop with a rolled front edge.
    base = frame(0, center, 0)
    desk = frame(0, center, desk_h, math.pi / 2)
    for side in (-1, 1):
        width = half - 0.301
        u = side * (half - width / 2 - 0.012)
        box(bm_core, base, u, 0.335, 0.008, width, 0.622, 0.428, 12, 0.023)
        box(bm_core, base, u, 0.044, 0.002, width - 0.020, 0.088, 0.396, 6, 0.009)
        box(bm_core, base, u, 0.355, 0.223, width - 0.035, 0.50, 0.012, 11, 0.004)
        for j in range(8):
            box(hi, base, u, 0.195 + j * 0.012, 0.230, width - 0.063, 0.005, 0.003, 6)
    box(bm_core, desk, 0, 0.018, -0.053, half * 2, 0.565, 0.104, 12, 0.020)
    box(bm_core, desk, 0, -0.257, -0.048, half * 2 - 0.012, 0.030, 0.029, 6, 0.009)
    box(panel, desk, 0, -0.052, -0.003, half * 2 - 0.046, 0.370, 0.007, 1 if compact else 11, 0.003)

    # Panel-local coordinates run right, up and out of the inclined surface.
    def fascia(m, w):
        box(panel, m, 0, 0.155, -0.057, w, 0.324, 0.111, 12, 0.009)
        box(panel, m, 0, 0.155, -0.004, w - 0.009, 0.309, 0.008, 11, 0.003)
        box(panel, m, 0, 0.317, -0.036, w + 0.002, 0.018, 0.184, 1, 0.007)
        for u in (-w / 2 + 0.016, w / 2 - 0.016):
            for v in (0.019, 0.291):
                round_part(hi, m, u, v, [(0, 0.004), (0.001, 0.003)], 6, 8)

    tilt = 0.54 if compact else 0.38
    main = frame(0.105, center, desk_h - 0.002, tilt)
    fascia(main, half * 2 if compact else 0.92)
    if compact:
        w = 0.296 if stock_cls == "A" else 0.260
        screen(main, -0.069 - (w + 0.060) / 2, 0.170, w, 1)
        screen(main, -0.069 + (w + 0.060) / 2, 0.170, w, 0)
        gauge(main, half - 0.075, 0.207, 0.048)
        round_part(
            panel,
            main,
            half - 0.075,
            0.083,
            [(0, 0.017), (0.022, 0.017), (0.025, 0.027), (0.040, 0.027), (0.043, 0.023)],
            8,
            24,
        )
        label(main, half - 0.075, 0.046, 0.0007, "紧急停车", 0.062)
        # Molded side cheeks follow the inclined binnacle down to the worktop.
        for side in (-1, 1):
            rings = []
            for u in (side * (half - 0.013), side * (half + 0.008)):
                rings.append(
                    [
                        panel.verts.new(point(desk, u, v, z))
                        for v, z in [
                            (-0.228, -0.009),
                            (-0.228, 0.012),
                            (-0.217, 0.035),
                            (-0.190, 0.052),
                            (0.041, 0.104),
                            (0.214, 0.266),
                            (0.235, 0.274),
                            (0.288, 0.256),
                            (0.288, -0.009),
                        ]
                    ]
                )
            for ring in rings:
                panel.faces.new(ring).material_index = 12
            add_bridged_rings(panel, *rings, 12)
        strip(main, -0.07, 0.018, 0.0007, 0.176, 0)
        stamp(hi, desk, -half + 0.132, 0.029, 0.001, 0.164, 0.099, (512, 864, 256, 160))
        for j, name in enumerate(("客室照明", "门模式", "头灯", "雨刮器")):
            button(desk, -half + 0.056 + j * 0.061, -0.083, name, angle=(0, 0.68, 0, -0.68)[j])
        for j, name in enumerate(("左开门", "左关门", "广播", "鸣笛")):
            button(desk, -half + 0.056 + j * 0.061, -0.169, name, [14, 8, 16, 15][j])
        for i, name in enumerate(("受电弓升", "受电弓降", "高速合", "高速分", "停放制动", "制动缓解")):
            button(desk, -0.095 + i * 0.056, 0.055, name, [14, 8, 14, 8, 8, 15][i])
        for j, name in enumerate(("右开门", "右关门", "自动启动", "确认")):
            button(desk, half - 0.117 + j % 2 * 0.061, 0.021 - j // 2 * 0.092, name, [14, 8, 14, 15][j])
        button(desk, -0.062, -0.093, "方向选择", angle=0.63)
        button(desk, 0.006, -0.093, "驾驶模式", angle=0)
    else:
        screen(main, -0.198, 0.170, 0.296, 0)
        screen(main, 0.198, 0.170, 0.296, 1)
        strip(main, -0.198, 0.017, 0.0007, 0.207, 0)
        strip(main, 0.198, 0.017, 0.0007, 0.195, 2)
        # Splayed side banks share their inner edge with the instrument binnacle.
        for side in (-1, 1):
            wing = frame(
                0.105 - 0.29 * math.sin(0.29),
                side * (0.424 + 0.29 * math.cos(0.29)),
                desk_h - 0.002,
                tilt,
                -side * 0.29,
            )
            fascia(wing, 0.58)
            if side < 0:
                left_wing = wing
                gauge(wing, 0.211, 0.238, 0.055, True)
                gauge(wing, 0.211, 0.097, 0.056)
                stamp(hi, wing, -0.20, 0.177, 0.001, 0.144, 0.090, (512, 864, 256, 160))
                strip(wing, -0.20, 0.088, 0.001, 0.13, 3)
            else:
                # Perforated radio speaker insert on the outboard end.
                box(panel, wing, 0.159, 0.161, 0.002, 0.166, 0.224, 0.006, 1, 0.002)
                for j in range(17):
                    box(hi, wing, 0.159, 0.080 + 0.010 * j, 0.0055, 0.112, 0.004, 0.002, 6)
                for u in (0.094, 0.224):
                    for v in (0.067, 0.255):
                        round_part(hi, wing, u, v, [(0.005, 0.004), (0.006, 0.003)], 13, 8)
            for j, name in enumerate(LABELS[0:16] if side < 0 else LABELS[16:32]):
                u = (-0.095 if side < 0 else -0.182) + (j % 4) * 0.069
                v = 0.269 - 0.070 * (j // 4)
                if name == "紧急停车":
                    round_part(
                        panel,
                        wing,
                        u,
                        v,
                        [(0, 0.017), (0.021, 0.017), (0.024, 0.027), (0.038, 0.027), (0.041, 0.024)],
                        8,
                        24,
                    )
                    label(wing, u, v - 0.034, 0.001, name, 0.058)
                else:
                    angle = {
                        "客室照明": 0,
                        "门模式": 0.7,
                        "头灯": 0,
                        "司机室通风": 1.5,
                        "雨刮器": 0.7,
                        "方向选择": 0,
                        "驾驶模式": -0.7,
                        "钥匙": 0,
                    }.get(name)
                    button(wing, u, v, name, [14, 8, 15, 8][j % 4] if j != 1 or side > 0 else 14, angle)
        # Docked handset with raised keypad and antenna.
        box(hi, main, 0, 0.086, 0.029, 0.061, 0.157, 0.055, 6, 0.008)
        box(hi, main, 0.020, 0.180, 0.027, 0.011, 0.096, 0.011, 1, 0.003)
        stamp(hi, main, 0, 0.117, 0.057, 0.050, 0.050, (512, 864, 256, 160))
        for j in range(12):
            box(hi, main, (j % 3 - 1) * 0.015, 0.075 - j // 3 * 0.015, 0.058, 0.012, 0.010, 0.005, 12, 0.001)
        strip(desk, 0, 0.061, 0.001, 0.19, 1)
        box(hi, desk, 0, -0.104, 0.004, 0.295, 0.23, 0.007, 6, 0.003)
        stamp(hi, desk, 0, -0.104, 0.008, 0.238, 0.137, (512, 624, 512, 240))
        for j, name in enumerate(LABELS[32:38]):
            button(desk, -0.605 + j % 3 * 0.082, -0.065 - j // 3 * 0.094, name, 14 if j == 1 else 15)
        box(hi, desk, -0.301, 0.015, 0.023, 0.122, 0.067, 0.046, 6, 0.014)
        for j in range(7):
            box(hi, desk, -0.336 + 0.012 * j, 0.015, 0.046, 0.005, 0.042, 0.003, 1)
        cable = [
            (-0.36, 0.015, 0.023),
            (-0.425, 0.046, 0.010),
            (-0.563, 0.022, 0.010),
            (-0.697, -0.055, 0.012),
            (-0.870, -0.055, 0.014),
            (-0.919, -0.067, 0.025),
            (-0.919, -0.061, 0.056),
        ]
        for i in range(22):
            x = -0.695 - i * 0.007
            add_cylinder_to_bm(
                hi, point(desk, x, -0.055, 0.013), point(desk, x - 0.005, -0.055, 0.013), 0.011, 6, 10
            )
        round_part(hi, left_wing, -0.20, 0.053, [(0, 0.012), (0.015, 0.012)], 5)
        add_cylinder_to_bm(hi, point(desk, *cable[-1]), point(left_wing, -0.20, 0.053, 0.012), 0.005, 6, 10)
        for a, b in zip(cable, cable[1:]):
            add_cylinder_to_bm(hi, point(desk, *a), point(desk, *b), 0.005, 6, 10)

    # Parallel slotted master controller and direction lever.
    u = (0.166 if stock_cls == "C" else 0.186) if compact else 0.37
    for offset, h in ((0, 0.123), (-0.095, 0.075)):
        x = u + offset
        box(panel, desk, x, -0.106, 0.006, 0.082, 0.190, 0.011, 11, 0.005)
        box(panel, desk, x, -0.106, 0.012, 0.022, 0.133, 0.005, 6, 0.002)
        for i in range(7):
            box(hi, desk, x + 0.021, -0.162 + i * 0.019, 0.012, 0.012, 0.002, 0.001, 2)
        round_part(panel, desk, x, -0.100, [(0.012, 0.011), (h, 0.009)], 5)
        if offset:
            round_part(
                panel,
                desk,
                x,
                -0.100,
                [(h, 0.013), (h + 0.035, 0.021), (h + 0.043, 0.016), (h + 0.047, 0.008)],
                6,
            )
        else:
            box(panel, desk, x, -0.10, h, 0.12, 0.041, 0.040, 6, 0.016)
            label(desk, x, -0.026, 0.0123, "牵引")
            label(desk, x, -0.188, 0.0123, "制动")

    if stock_cls == "A":
        # Service side opposite the driver, set back from the central ladder and crew doors.
        equipment = frame(-0.172, -0.812 + lateral, 0)
        box(panel, equipment, 0, 0.485, -0.222, 0.923, 0.960, 0.444, 12, 0.025)
        box(panel, equipment, 0, 0.964, -0.221, 0.936, 0.037, 0.460, 11, 0.012)
        box(panel, equipment, 0, 0.037, -0.209, 0.891, 0.074, 0.397, 6, 0.009)
        for side in (-1, 1):
            u = side * 0.22
            box(panel, equipment, u, 0.477, 0.003, 0.431, 0.828, 0.016, 1, 0.006)
            box(panel, equipment, u, 0.477, 0.012, 0.421, 0.819, 0.013, 12, 0.006)
            box(panel, equipment, u - side * 0.161, 0.690, 0.021, 0.041, 0.112, 0.009, 6, 0.004)
            box(panel, equipment, u - side * 0.161, 0.690, 0.029, 0.013, 0.083, 0.014, 13, 0.004)
            label(equipment, u, 0.780, 0.0193, "电气柜" if side < 0 else "应急用品", 0.122)
            for j in range(12):
                box(hi, equipment, u, 0.169 + j * 0.013, 0.020, 0.297, 0.006, 0.004, 1)
            for v in (0.163, 0.745):
                box(hi, equipment, u + side * 0.21, v, 0.021, 0.020, 0.067, 0.015, 13, 0.003)
        strip(equipment, -0.22, 0.629, 0.0194, 0.258, 3)
        # Auxiliary sloped cover, recessed pull and retaining rail.
        lid = frame(-0.104, -0.812 + lateral, 0.979, 0.99)
        box(panel, equipment, 0, 1.046, -0.327, 0.88, 0.169, 0.17, 12, 0.012)
        box(panel, lid, 0, 0.124, -0.050, 0.91, 0.28, 0.101, 12, 0.011)
        box(panel, equipment, 0, 1.046, -0.327, 0.88, 0.169, 0.17, 12, 0.012)
        box(panel, lid, 0, 0.124, 0.002, 0.836, 0.215, 0.009, 11, 0.004)
        box(panel, lid, 0, 0.133, 0.008, 0.177, 0.035, 0.006, 6, 0.002)
        box(panel, lid, 0, 0.133, 0.016, 0.144, 0.016, 0.019, 13, 0.005)
        label(lid, 0, 0.076, 0.007, "检修盖板", 0.129)
        for u in (-0.347, 0.347):
            box(panel, equipment, u, 0.932, 0.032, 0.026, 0.028, 0.080, 5, 0.005)
        add_cylinder_to_bm(
            panel, point(equipment, -0.35, 0.932, 0.063), point(equipment, 0.35, 0.932, 0.063), 0.013, 5, 20
        )
        # Inner emergency door reveal tracks the rake of the central glass.
        reveal = frame(0.383, lateral, 1.028, -0.18)
        for side in (-1, 1):
            box(panel, reveal, side * 0.342, 0.584, 0, 0.098, 1.260, 0.084, 0, 0.012)
            box(panel, reveal, side * 0.289, 0.620, 0.021, 0.027, 1.023, 0.039, 6, 0.006)
            box(panel, reveal, side * 0.392, 0.587, 0.006, 0.006, 1.225, 0.023, 11)
            for height in (0.36, 0.846):
                box(hi, reveal, side * 0.343, height, 0.049, 0.040, 0.084, 0.019, 13, 0.005)
                for off in (-0.024, 0.024):
                    round_part(hi, reveal, side * 0.343, height + off, [(0.058, 0.005), (0.060, 0.004)], 6, 10)
        box(panel, reveal, 0, 0.058, 0, 0.626, 0.160, 0.087, 0, 0.009)
        for height in (0.127, 1.124):
            box(panel, reveal, 0, height, 0.022, 0.578, 0.030, 0.042, 6, 0.006)
        box(panel, reveal, 0, 1.167, 0, 0.612, 0.068, 0.074, 0, 0.009)
        box(panel, reveal, 0, 0.010, 0.129, 0.587, 0.046, 0.250, 0, 0.009)
        ladder = frame(0.067, lateral, 0.331)
        box(panel, ladder, 0, 0.345, -0.119, 0.593, 0.706, 0.239, 0, 0.019)
        box(panel, ladder, 0, 0.353, 0.005, 0.551, 0.637, 0.013, 6, 0.005)
        box(panel, ladder, 0, 0.353, 0.014, 0.54, 0.627, 0.018, 2, 0.008)
        box(panel, ladder, 0.163, 0.591, 0.024, 0.152, 0.052, 0.009, 5, 0.004)
        box(panel, ladder, 0.163, 0.591, 0.029, 0.125, 0.031, 0.005, 6, 0.002)
        stamp(panel, ladder, -0.073, 0.552, 0.024, 0.296, 0.148, (512, 368, 512, 256))
        stamp(panel, ladder, 0, 0.255, 0.024, 0.444, 0.347, (0, 624, 512, 400))
        for side in (-1, 1):
            box(panel, ladder, 0.24 * side, 0.019, 0.018, 0.023, 0.112, 0.033, 9, 0.005)

    for bm, name, col in [
        (panel, "metro-cab-instruments", cab_col),
        (hi, "metro-driver-cab-micro-controls", hi_col),
    ]:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        uv = bm.loops.layers.uv.new("UVMap")
        for m, u, v, n, w, h, (x, y, px, py), mi, *disc in prints[bm]:
            iw, ih = core_mats[mi].node_tree.nodes.get("Image Texture").image.size
            corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
            if disc:
                corners = [(math.cos(i * math.tau / 32), math.sin(i * math.tau / 32)) for i in range(32)]
            face = bm.faces.new([bm.verts.new(point(m, u + a * w / 2, v + b * h / 2, n)) for a, b in corners])
            face.material_index = mi
            for loop, (a, b) in zip(face.loops, corners):
                loop[uv].uv = ((x + px / 2 + a * (px / 2 - 2)) / iw, 1 - (y + py / 2 - b * (py / 2 - 2)) / ih)
        bmesh.ops.transform(bm, matrix=cab_xf, verts=bm.verts)
        create_mesh_object(name, bm, core_mats, col, lod_min="high" if bm is hi else None, recalc_normals=False)

    # Ribbed Metallic Driver Footwell Plate + Twin Deadman Foot Pedals
    add_box_to_bm(bm_core, (-0.18, 0.0, 0.006), (0.64, 0.84 * w_scale, 0.014), 5, bevel=0.002)
    # Twin deadman foot pedals under console
    for py in (-0.14, 0.12):
        add_box_to_bm(
            bm_core,
            (0.06, py, 0.062),
            (0.11, 0.13, 0.020),
            6,
            rot_euler=(0.0, math.radians(-22.0), 0.0),
            bevel=0.004,
        )
        add_box_to_bm(
            bm_core, (0.01, py, 0.052), (0.022, 0.12, 0.014), 9, rot_euler=(0.0, math.radians(-22.0), 0.0)
        )

        # Pedal hinge blocks and boot connect the treadle to the floor.
        add_box_to_bm(bm_core, (0.056, py, 0.031), (0.058, 0.09, 0.046), 11)
    # Sculpted Ergonomic Driver Seat (Class 700/0 bolstered fabric seat + armrests + accordion boot)
    # Heavy base plate + corrugated rubber suspension accordion boot
    add_box_to_bm(bm_core, (seat_lx, 0.0, 0.018), (0.28, 0.28, 0.038), 11, bevel=0.005)
    add_box_to_bm(bm_core, (seat_lx, 0, 0.18), (0.147, 0.15, 0.31), 11)
    for bi in range(4):
        bz = 0.065 + bi * 0.062
        add_box_to_bm(
            bm_core, (seat_lx, 0.0, bz), (0.19 - 0.02 * (bi % 2), 0.19 - 0.02 * (bi % 2), 0.052), 6, bevel=0.012
        )
    add_box_to_bm(bm_core, (seat_lx, 0.0, 0.345), (0.34, 0.36, 0.042), 11, bevel=0.008)
    # Contoured bolstered seat pan
    # Unity measures this cushion by name and subtracts .427 m to locate the driver.
    pan = bmesh.new()
    add_box_to_bm(
        pan, (seat_lx, 0, 0.427), (0.44, 0.44, 0.095), 0, rot_euler=(0, math.radians(-4), 0), bevel=0.032
    )
    bmesh.ops.transform(pan, matrix=cab_xf, verts=pan.verts)
    create_mesh_object("driver-cab-seat", pan, [mats["cabSeatFabric"]], cab_col)
    for by in (-0.215, 0.215):
        add_box_to_bm(bm_core, (seat_lx + 0.01, by, 0.442), (0.42, 0.095, 0.085), 10, bevel=0.028)
    # Ergonomic curved lumbar backrest + composite rear shell
    add_box_to_bm(
        bm_core,
        (seat_lx - 0.20, 0.0, 0.74),
        (0.11, 0.43, 0.56),
        10,
        rot_euler=(0.0, math.radians(-11.0), 0.0),
        bevel=0.035,
    )
    add_box_to_bm(
        bm_core,
        (seat_lx - 0.25, 0.0, 0.73),
        (0.04, 0.41, 0.52),
        1,
        rot_euler=(0.0, math.radians(-11.0), 0.0),
        bevel=0.016,
    )
    for by in (-0.205, 0.205):
        add_box_to_bm(
            bm_core,
            (seat_lx - 0.165, by, 0.72),
            (0.10, 0.085, 0.48),
            10,
            rot_euler=(0.0, math.radians(-11.0), 0.0),
            bevel=0.028,
        )
    # Contoured headrest on twin chrome stalks
    for hy in (-0.065, 0.065):
        add_cylinder_to_bm(
            bm_core, (seat_lx - 0.24, hy, 0.99), (seat_lx - 0.255, hy, 1.07), 0.008, 7, segments=8
        )
    add_box_to_bm(
        bm_core,
        (seat_lx - 0.245, 0.0, 1.13),
        (0.095, 0.27, 0.165),
        10,
        rot_euler=(0.0, math.radians(-6.0), 0.0),
        bevel=0.032,
    )
    # Twin folding padded armrests
    for ay in (-0.265, 0.265):
        add_box_to_bm(bm_core, (seat_lx - 0.12, ay, 0.49), (0.045, 0.032, 0.17), 11, bevel=0.006)
        add_box_to_bm(bm_core, (seat_lx + 0.02, ay, 0.59), (0.31, 0.078, 0.056), 10, bevel=0.020)

    bmesh.ops.transform(bm_core, matrix=cab_xf, verts=bm_core.verts)
    create_mesh_object("metro-driver-cab-console-hero", bm_core, core_mats, cab_col, smooth_angle=38.0)
    return {"driver_cab": True, "removed_old": removed_cab}


# ---------------------------------------------------------------------------
# Entry Point
# ---------------------------------------------------------------------------

def replace_surface(obj, bm):
    """Retain names, collection membership, material and local object origin."""
    if obj.data.users > 1:
        obj.data = obj.data.copy()
    bm.transform(obj.matrix_world.inverted())
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    set_smooth_by_angle(obj.data)


def form_bench(obj, lo, hi, side):
    # Constant tooling profile across stock widths. Rolled leading edge, shallow
    # seat pan, radiused lumbar transition and turned-over backrest lip.
    x0, x1 = lo.x, hi.x
    inner = min(abs(lo.y),abs(hi.y))
    section = []
    def arc(y, z, r, start, stop, count):
        for i in range(count+1):
            a = math.radians(start+(stop-start)*i/count)
            section.append((y+r*math.cos(a),z+r*math.sin(a)))
    arc(.024,1.064,.024,-90,-270,8)
    section.extend([(.105,1.088),(.198,1.081),(.30,1.075),(.37,1.076)])
    arc(.379,1.171,.095,-90,-9,8)
    section.extend([(.487,1.245),(.504,1.335),(.526,1.45)])
    arc(.557,1.547,.013,168,0,7)
    section.extend([(.552,1.405),(.51,1.19),(.494,1.04)])
    bm = bmesh.new()
    places = max(1,round((x1-x0)/.46))
    last = None
    for i in range(places*10+1):
        x = x0+(x1-x0)*i/(places*10)
        depth = .011*math.sin(math.pi*i/10)**2
        ring = []
        for y,z in section:
            # Pressed seat hollows fade out before reaching the rolled edges.
            dy = depth*max(0,1-((z-1.32)/.215)**2)
            dz = depth*max(0,1-((y-.26)/.22)**2) if z>1.041 else 0
            ring.append(bm.verts.new((x,side*(inner+y+dy),z-dz)))
        if last:
            add_bridged_rings(bm,last,ring,0)
        else:
            bm.faces.new(ring)
        last = ring
    bm.faces.new(last)
    replace_surface(obj,bm)


def form_d_armrest(obj, objects):
    """Return both ends of the aisle rail into the pair's support frame."""
    lo, hi = map(Vector, world_bounds([obj]))
    centre = (lo + hi) / 2
    frames = (tuple(map(Vector, world_bounds([o]))) for o in objects
              if o.name.split(".")[0] == "d-seat-pair-base")
    lo, hi = min(frames, key=lambda box: ((box[0] + box[1]) / 2 - centre).length)
    cx = (lo.x + hi.x) / 2
    y = lo.y + .022 if centre.y > 0 else hi.y - .022
    foot = hi.z - .01
    bm = bmesh.new()
    rings = []
    # Two tangent quarter bends and a level grip between them.
    for side in (-1, 1):
        path = [(cx + side * .166, foot, 0)]
        for i in range(17):
            a = math.pi * i / 32
            path.append((cx + side * (.060 + .106 * math.cos(a)),
                         1.169 + .106 * math.sin(a), a))
        for x, z, a in (path if side < 0 else reversed(path)):
            ring = []
            for j in range(24):
                t = math.tau * j / 24
                r = .017 * math.cos(t)
                ring.append(bm.verts.new((x + side * r * math.cos(a),
                                          y + .017 * math.sin(t), z + r * math.sin(a))))
            rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        add_bridged_rings(bm, a, b, 0)
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1])
    replace_surface(obj, bm)


def form_d_seat(obj):
    """Loft the D seat and close each side along the bent shell section."""
    vs = [obj.matrix_world @ v.co for v in obj.data.vertices]
    if not vs:
        return
    min_x, max_x = min(v.x for v in vs), max(v.x for v in vs)
    min_y, max_y = min(v.y for v in vs), max(v.y for v in vs)
    front_xs = [v.x for v in vs if v.z < 1.12]
    back_xs = [v.x for v in vs if v.z > 1.58]
    facing = 1.0 if (sum(front_xs) / max(1, len(front_xs))) > (sum(back_xs) / max(1, len(back_xs))) else -1.0
    cx = obj.get("metro_seat_centre", (max_x - 0.267) if facing > 0 else (min_x + 0.267))
    obj["metro_seat_centre"] = cx
    cy = (min_y + max_y) * 0.5

    # Exact canonical DTrainInterior.ts 2D profile sampled smoothly (12 steps per quadratic Bezier).
    pts = []
    def add_pt(p):
        if not pts or (p[0] - pts[-1][0]) ** 2 + (p[1] - pts[-1][1]) ** 2 > 1e-10:
            pts.append(p)
    def quad_to(cp, p1, steps=12):
        p0 = pts[-1]
        for k in range(1, steps + 1):
            t = k / steps
            u = 1.0 - t
            add_pt((u * u * p0[0] + 2 * u * t * cp[0] + t * t * p1[0],
                    u * u * p0[1] + 2 * u * t * cp[1] + t * t * p1[1]))
    def line_to(p1, steps=6):
        p0 = pts[-1]
        for k in range(1, steps + 1):
            t = k / steps
            add_pt((p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t))

    add_pt((0.23, 0.438))
    quad_to((0.03, 0.423), (-0.14, 0.443), 12)
    quad_to((-0.235, 0.451), (-0.254, 0.566), 12)
    line_to((-0.327, 1.027), 8)
    quad_to((-0.329, 1.052), (-0.301, 1.060), 10)
    line_to((-0.277, 1.060), 2)
    quad_to((-0.256, 1.057), (-0.250, 1.027), 10)
    line_to((-0.182, 0.572), 8)
    quad_to((-0.166, 0.501), (-0.114, 0.496), 12)
    quad_to((0.06, 0.463), (0.231, 0.483), 12)
    quad_to((0.254, 0.479), (0.255, 0.458), 10)
    quad_to((0.255, 0.440), (0.23, 0.438), 8)
    if (pts[-1][0] - pts[0][0]) ** 2 + (pts[-1][1] - pts[0][1]) ** 2 < 1e-10:
        pts.pop()

    # Compute outward unit 2D normal at every contour vertex (CCW winding -> outward normal = (dz, -dx)).
    area = sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))
    n = len(pts)
    normals = []
    for i in range(n):
        p_prev = pts[(i - 1) % n]
        p_next = pts[(i + 1) % n]
        tx, tz = p_next[0] - p_prev[0], p_next[1] - p_prev[1]
        ln = math.hypot(tx, tz) or 1.0
        outward = 1 if area > 0 else -1
        normals.append((outward * tz / ln, -outward * tx / ln))

    # Loft smooth 6-segment rounded perimeter bevel across half-width 0.223 m (total outer width 0.470 m).
    half_w = 0.223
    bev = 0.012
    bevel_segs = 5
    slices = []
    for k in range(bevel_segs + 1):
        a = -math.pi * 0.5 * (1.0 - k / bevel_segs)  # -pi/2 .. 0
        slices.append((-half_w + bev * math.sin(a), bev * math.cos(a)))
    for k in range(bevel_segs + 1):
        a = math.pi * 0.5 * (k / bevel_segs)  # 0 .. +pi/2
        slices.append((half_w + bev * math.sin(a), bev * math.cos(a)))

    bm = bmesh.new()
    rings = []
    for dy, expand in slices:
        ring = [
            bm.verts.new((cx + facing * (px + nx * expand), cy + dy, 0.62 + pz + nz * expand))
            for (px, pz), (nx, nz) in zip(pts, normals)
        ]
        rings.append(ring)
    for r0, r1 in zip(rings, rings[1:]):
        add_bridged_rings(bm, r0, r1, 0, flip=(facing < 0))
    # Corresponding points run in opposite directions on the outside and
    # inside of the shell. Only the two small convex end radii need fans.
    crown = pts.index((-0.327, 1.027))
    pan = pts.index((0.231, 0.483))
    assert pts[pan-crown] == (-0.250, 1.027)
    for ring in (rings[0], rings[-1]):
        for i in range(crown):
            bm.faces.new((ring[i], ring[i+1], ring[pan-i-1], ring[pan-i]))
        for arc in (ring[crown:pan-crown+1], ring[pan:] + ring[:1]):
            centre = bm.verts.new(sum((v.co for v in arc), Vector()) / len(arc))
            for a, b in zip(arc, arc[1:] + arc[:1]):
                bm.faces.new((centre, a, b))
    replace_surface(obj, bm)
    set_smooth_by_angle(obj.data, 50.0)


def edit_world_vertices(obj, change):
    if obj.data.users>1:
        obj.data = obj.data.copy()
    inv = obj.matrix_world.inverted()
    for v in obj.data.vertices:
        p = obj.matrix_world @ v.co
        change(p)
        v.co = inv @ p
    obj.data.update()


def form_strap(obj, x, y):
    # Moulded loop with a flatter grip. The paired tangents meet at the crown.
    bm = bmesh.new()
    rings = []
    curves = [
        ((0,.166),(.034,.166),(.079,.092),(.079,.049)),
        ((.079,.049),(.079,.02),(.068,.014),(.041,.014)),
        ((.041,.014),(.016,.014),(-.016,.014),(-.041,.014)),
        ((-.041,.014),(-.068,.014),(-.079,.02),(-.079,.049)),
        ((-.079,.049),(-.079,.092),(-.034,.166),(0,.166))]
    for curve in curves:
        a,b,c,d = map(Vector,curve)
        for j in range(8):
            t = j/8
            p = a.lerp(b,t).lerp(b.lerp(c,t),t)
            q = b.lerp(c,t).lerp(c.lerp(d,t),t)
            u,z = p.lerp(q,t)
            dx,dz = (q-p).normalized()
            ring = []
            for k in range(12):
                angle = math.tau*k/12
                r = .014*math.cos(angle)
                ring.append(bm.verts.new((x+u-r*dz,y+.014*math.sin(angle),2.225+z+r*dx)))
            rings.append(ring)
    for i,ring in enumerate(rings):
        add_bridged_rings(bm,rings[i-1],ring,0)
    replace_surface(obj,bm)


def fit_roof_cassette(stock,objects):
    """Enclose the 2.85 m equipment bed above a dropped, removable ceiling."""
    half = (STOCK_SPECS[stock]["length"]-CAR_GAP)/2
    sign = 1 if bpy.context.scene.get("metro_train_lamp")=="tail" else -1
    cx = sign*(half-2)
    for name,x in (("Ref_BodyEnd_InboardMinusX",-half),("Ref_BodyEnd_PlusX",half),
                   ("Ref_RoofWell_Centre",cx)):
        if name in bpy.data.objects:
            bpy.data.objects[name].location.x = x
    ceiling = bpy.data.objects["cabin-ceiling"]
    lo,hi = map(Vector,world_bounds([ceiling]))
    bm = bmesh.new()
    # Leave a real cutout so neither the cabin liner nor a mounting shoe
    # is visible through the roof well. The same liner fits the plain roof.
    for x0,x1,y0,y1 in ((lo.x,cx-1.14,lo.y,hi.y),(cx+1.14,hi.x,lo.y,hi.y),
                        (cx-1.14,cx+1.14,lo.y,-.57),(cx-1.14,cx+1.14,.57,hi.y)):
        add_box_to_bm(bm,((x0+x1)/2,(y0+y1)/2,2.965),(x1-x0,y1-y0,.05),0)
    last = None
    for dx,dy,z in ((1.26,.606,2.954),(1.25,.605,2.934),(1.19,.585,2.823),
                    (1.16,.576,2.804),(1.14,.571,2.80),(1.12,.55,2.80)):
        ring = [bm.verts.new((cx+sx*dx,sy*dy,z)) for sx,sy in ((1,1),(1,-1),(-1,-1),(-1,1))]
        if last:
            add_bridged_rings(bm,last,ring,0)
        last = ring
    bm.faces.new(last)
    replace_surface(ceiling,bm)
    for obj in objects:
        if not obj.name.startswith(("cabin-centre-pole","cabin-rail-hanger","cabin-ring-light")):
            continue
        a,b = map(Vector,world_bounds([obj]))
        if abs((a.x+b.x)*.5-cx)>1.12:
            continue
        if obj.name.startswith("cabin-ring-light"):
            obj.location.z += 2.775-(a.z+b.z)*.5
        else:
            top = 2.778 if obj.name.startswith("cabin-centre-pole") else 2.80
            def shorten(p):
                # Preserve the penultimate course of the tubular pole when
                # dropping its cap below the previous 2.803 m station.
                if abs(p.z-2.8031)<.001 and obj.name.startswith("cabin-centre-pole"):
                    p.z = top-.115
                elif p.z > b.z-.002:
                    p.z = top
            edit_world_vertices(obj,shorten)
    bpy.context.view_layer.update()


def _replace_world_mesh(obj, bm, recalc_normals=True):
    """Replace obj's mesh geometry from a world-space bmesh without changing its object name or transform."""
    if obj.data.users > 1:
        obj.data = obj.data.copy()
    bm.transform(obj.matrix_world.inverted())
    if recalc_normals:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    set_smooth_by_angle(obj.data)


def _doorway_centres(stock, kind, lamp):
    sign = -1.0 if lamp == "tail" else 1.0
    return [(sign * cx, dw) for cx, dw, single in canonical_doorways(stock, kind) if not single]


def _upgrade_sidewall_tvs(stock, kind, lamp, objects, mats):
    """Enlarge and sculpt sidewall PIS LCD TVs in place so they match real metro 19-22 inch monitors."""
    profile = sample_bodyside_profile(stock)
    half_w_stock = STOCK_SPECS[stock]["width"] * 0.5
    doorways = _doorway_centres(stock, kind, lamp)

    # The original A bay had only 212 mm free once the service column was
    # fitted. Move just the TV-side edge, keeping the radiused corners and
    # both seals registered to the glazing and the pierced body panel.
    scene = bpy.context.scene
    if stock=="A" and not scene.get("metro_a_tv_bay_v1"):
        tvs = []
        for o in objects:
            if o.name.startswith("cabin-tv-screen"):
                lo,hi = world_bounds([o])
                tvs.append(((lo[0]+hi[0])/2,math.copysign(1,hi[1])))
        for o in objects:
            if o.name.split(".")[0] not in ("a-car-window-panel","a-car-window-seal","a-car-window"):
                continue
            lo,hi = world_bounds([o])
            mid = (lo[0]+hi[0])/2
            for tx,side in tvs:
                if side*hi[1]<0 or abs(tx-mid)>1.31:
                    continue
                direction = math.copysign(1,tx-mid)
                def resize(p):
                    d = direction*(p.x-mid)
                    if .15 < d < 1.18:
                        p.x -= direction*.16*min(1,(d-.15)/.51)
                edit_world_vertices(o,resize)
                break
        scene["metro_a_tv_bay_v1"] = True
        bpy.context.view_layer.update()

    # Collect window-seal X spans per side so TVs center cleanly between doorway & window seal.
    win_spans = {-1: [], 1: []}
    for o in objects:
        if "window-seal" in o.name or o.name.startswith("d-car-window.") or o.name == "d-car-window":
            lo, hi = world_bounds([o])
            if abs((lo[1] + hi[1]) * 0.5) < 0.8:
                continue
            s = 1 if (lo[1] + hi[1]) > 0 else -1
            win_spans[s].append((lo[0], hi[0]))

    housings = [o for o in objects if o.name.split(".")[0] == "cabin-tv-housing"]
    bezels = [o for o in objects if o.name.split(".")[0] == "cabin-tv-bezel"]
    screens = [o for o in objects if o.name.split(".")[0] == "cabin-tv-screen"]

    def center_of(o):
        lo, hi = world_bounds([o])
        return Vector(((lo[0] + hi[0]) * 0.5, (lo[1] + hi[1]) * 0.5, (lo[2] + hi[2]) * 0.5))

    def nearest_obj(cands, target):
        best, best_d = None, 1e9
        for c in cands:
            d = (center_of(c) - target).length
            if d < best_d:
                best, best_d = c, d
        return best if best_d < 0.35 else None

    for scr in screens:
        sc = center_of(scr)
        side = 1 if sc.y > 0 else -1
        h_obj = nearest_obj(housings, sc)
        b_obj = nearest_obj(bezels, sc)

        dx,dw = min(doorways,key=lambda d: abs(d[0]-sc.x))
        direction = math.copysign(1,sc.x-dx)
        edge = dx+direction*(dw/2+.230)
        if stock=="D":
            # Mount flat and vertical onto the flat D upper interior wall (|Y| = 1.524 m).
            cx = edge+direction*.31
            tv_w,tv_h,cz = .346,.206,2.478
            wall_y = 1.524
        else:
            edges = [(w0 if direction>0 else w1) for w0,w1 in win_spans[side]]
            span = min((direction*(w-edge) for w in edges if direction*(w-edge)>.05),default=0)
            if not .294 < span < 1.2:
                raise ValueError(f"No solid LCD bay on {stock} at {edge}: {span}")
            tv_w = min(.480,span-.020)
            tv_h = .038+(tv_w-.040)*9/16
            cz = 2.355
            cx = edge+direction*span/2
            wall_y = half_w_stock-.058

        if h_obj is not None:
            bm_h = bmesh.new()
            add_box_to_bm(bm_h, (cx, side * (wall_y-.010), cz), (tv_w, .020, tv_h), 0, bevel=0.006)
            _replace_world_mesh(h_obj, bm_h)

        # Recessed slim dark inner screen bezel
        bez_w, bez_h = tv_w - 0.026, tv_h - 0.024
        if b_obj is not None:
            bm_b = bmesh.new()
            add_box_to_bm(bm_b, (cx, side * (wall_y - 0.019), cz), (bez_w, 0.008, bez_h), 0, bevel=0.0015)
            _replace_world_mesh(b_obj, bm_b)

        # Single-sided aisle-facing upright screen quad (1.5 mm proud of bezel)
        scr_w, scr_h = bez_w - 0.014, bez_h - 0.014
        bm_s = bmesh.new()
        uv_layer = bm_s.loops.layers.uv.new("UVMap")
        sy_face = side * (wall_y - 0.0245)
        x_left = cx - side * (scr_w * 0.5)
        x_right = cx + side * (scr_w * 0.5)
        z_bot = cz - scr_h * 0.5
        z_top = cz + scr_h * 0.5
        v_bl = bm_s.verts.new((x_left, sy_face, z_bot))
        v_br = bm_s.verts.new((x_right, sy_face, z_bot))
        v_tr = bm_s.verts.new((x_right, sy_face, z_top))
        v_tl = bm_s.verts.new((x_left, sy_face, z_top))
        f = bm_s.faces.new((v_bl, v_br, v_tr, v_tl))
        f.material_index = 0
        for loop, uv_co in zip(f.loops, ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))):
            loop[uv_layer].uv = uv_co
        _replace_world_mesh(scr, bm_s, recalc_normals=False)


def form_windscreens(stock, objects, mats, col):
    """Full-aperture tempered glass windscreen filling wall-to-rail & panel rim, with rail-hugging clamps."""
    from mathutils.bvhtree import BVHTree
    rails = {}
    for obj in objects:
        if obj.name.split(".")[0] == "seat-end-handrail":
            lo, hi = world_bounds([obj])
            rails[((lo[0]+hi[0])/2, 1 if hi[1]>0 else -1)] = obj
    glass_bm = bmesh.new()
    for obj in objects:
        if obj.name.split(".")[0] != "seat-end-panel":
            continue
        lo, hi = map(Vector, world_bounds([obj]))
        x = (lo.x + hi.x) * 0.5
        side = 1 if (lo.y + hi.y) > 0 else -1
        key = min((k for k in rails if k[1] == side), key=lambda k: abs(k[0]-x))
        assert abs(key[0]-x) < .01
        rail = rails[key]

        # Extract the actual curved handrail centerline and the seat-end-panel upper rim in (|y|, z).
        rail_pts = [rail.matrix_world @ v.co for v in rail.data.vertices]
        panel_pts = [obj.matrix_world @ v.co for v in obj.data.vertices]
        inner = min(abs(lo.y), abs(hi.y))
        wall = 1.524 if stock == "D" else STOCK_SPECS[stock]["width"]/2 - .060
        y_wall = wall - .016

        # Build monotonic panel top envelope z_panel(y) from inner to y_wall.
        p_bins = {}
        for v in panel_pts:
            by = round(abs(v.y), 2)
            if by not in p_bins or v.z > p_bins[by]:
                p_bins[by] = v.z
        p_keys = sorted(k for k in p_bins if inner - 0.005 <= k <= y_wall + 0.05)

        def panel_top_z(yq):
            if not p_keys:
                return 1.45
            if yq <= p_keys[0]:
                return p_bins[p_keys[0]]
            if yq >= p_keys[-1]:
                return p_bins[p_keys[-1]]
            for a, b in zip(p_keys, p_keys[1:]):
                if a <= yq <= b:
                    t = (yq - a) / max(1e-6, b - a)
                    return p_bins[a] * (1.0 - t) + p_bins[b] * t
            return p_bins[p_keys[-1]]

        # Trace handrail centerline around the bend using polar angle from an interior pivot.
        # Pivot sits well inside the seat-end-panel so every angle crosses the curved rail once.
        piv_y = y_wall + 0.08
        piv_z = 1.12
        ang_bins = {}
        for v in rail_pts:
            ay = abs(v.y)
            if v.z < 1.08 or ay > y_wall + 0.01:
                continue
            ang = math.atan2(v.z - piv_z, piv_y - ay)
            ba = round(ang, 2)
            ang_bins.setdefault(ba, []).append((ay, v.z))
        # Sort from wall (largest angle, top-right) around bend down to aisle grip (smallest angle).
        raw_curve = []
        for ba in sorted(ang_bins.keys(), reverse=True):
            pts_b = ang_bins[ba]
            cy = sum(p[0] for p in pts_b) / len(pts_b)
            cz = sum(p[1] for p in pts_b) / len(pts_b)
            if cz >= panel_top_z(cy) + 0.020:
                raw_curve.append((cy, cz))

        # Resample the rail centerline smoothly to 14 stations and offset inward by 22 mm
        # (tube radius ~16 mm + 6 mm clean shadow reveal -> fills the entire gap up to the railing!).
        if len(raw_curve) < 4:
            continue
        # Light 3-tap smoothing so bin quantization never creates kinks
        smooth_c = [raw_curve[0]]
        for i in range(1, len(raw_curve) - 1):
            smooth_c.append((
                0.25 * raw_curve[i-1][0] + 0.5 * raw_curve[i][0] + 0.25 * raw_curve[i+1][0],
                0.25 * raw_curve[i-1][1] + 0.5 * raw_curve[i][1] + 0.25 * raw_curve[i+1][1],
            ))
        smooth_c.append(raw_curve[-1])

        # Arc-length resample to 14 evenly spaced stations along the handrail centerline.
        dists = [0.0]
        for a, b in zip(smooth_c, smooth_c[1:]):
            dists.append(dists[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
        total_len = dists[-1]
        if total_len < 0.15:
            continue

        def sample_rail(u):
            target = u * total_len
            for i in range(len(dists) - 1):
                if dists[i] <= target <= dists[i + 1]:
                    t = (target - dists[i]) / max(1e-6, dists[i + 1] - dists[i])
                    a, b = smooth_c[i], smooth_c[i + 1]
                    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
            return smooth_c[-1]

        rail_samples = [sample_rail(i / 27.0) for i in range(28)]
        rail_samples[0] = (y_wall, rail_samples[0][1])

        # Tuck the glass outer edge 3-4 mm INTO the inner surface of the curved handrail tube
        # (tube radius ~18 mm -> 14 mm offset from centerline) so there is zero air gap anywhere
        # along the curved railing.
        glass_top = []
        for i, (ry, rz) in enumerate(rail_samples):
            p_prev = rail_samples[max(0, i - 1)]
            p_next = rail_samples[min(len(rail_samples) - 1, i + 1)]
            ty, tz = p_next[0] - p_prev[0], p_next[1] - p_prev[1]
            tlen = math.hypot(ty, tz) or 1.0
            ty, tz = ty / tlen, tz / tlen
            # As we walk from wall (large y, high z) to aisle (small y, low z), inward normal is (-tz, +ty)
            ny, nz = -tz, ty
            if ny * (y_wall - ry) + nz * (1.20 - rz) < 0:
                ny, nz = -ny, -nz
            gy = ry + ny * 0.014 if i > 0 else y_wall
            gz = rz + nz * 0.014
            z_floor = panel_top_z(gy) - 0.005
            if gz < z_floor + 0.012:
                gz = z_floor + 0.012
            glass_top.append((gy, gz))

        # Bottom contour hugs the curved seat-end-panel upper rim cleanly (tucked 6 mm into panel/trim).
        y_start_bot = glass_top[-1][0]
        glass_bot = []
        for i in range(1, 13):
            t = i / 12.0
            by = y_start_bot + (y_wall - y_start_bot) * t
            bz = panel_top_z(by) - 0.006
            glass_bot.append((by, bz))

        # Assemble clean simple CCW polygon in (y, z): top rail curve (wall->aisle) + bottom rim (aisle->wall).
        profile = glass_top + glass_bot
        # Remove any near-duplicate consecutive vertices
        clean_prof = [profile[0]]
        for p in profile[1:]:
            if math.hypot(p[0] - clean_prof[-1][0], p[1] - clean_prof[-1][1]) > 0.004:
                clean_prof.append(p)
        if math.hypot(clean_prof[0][0] - clean_prof[-1][0], clean_prof[0][1] - clean_prof[-1][1]) <= 0.004:
            clean_prof.pop()

        rings = [[glass_bm.verts.new((x + dx, side * y, z)) for y, z in clean_prof] for dx in (-.0038, .0038)]
        for ring in rings:
            glass_bm.faces.new(ring)
        add_bridged_rings(glass_bm, *rings, 0)

        # Wall U-channel retainer along the full wall edge height of the glass.
        z_wall_bot = glass_bot[-1][1]
        z_wall_top = glass_top[0][1]
        add_box_to_bm(glass_bm, (x, side * (wall - .011), (z_wall_bot + z_wall_top) * 0.5),
                      (.022, .030, max(0.20, z_wall_top - z_wall_bot + 0.016)), 1, bevel=.002)

        # Two machined stainless glass clamps seated DIRECTLY ON the curved handrail tube
        # (collar hugging the tube + tight pinch jaw gripping the glass edge with zero gap!).
        for u_clamp in (0.28, 0.62):
            ry, rz = sample_rail(u_clamp)
            ra = sample_rail(max(0.0, u_clamp - 0.04))
            rb = sample_rail(min(1.0, u_clamp + 0.04))
            tang = Vector((0.0, side * (rb[0] - ra[0]), rb[1] - ra[1])).normalized()
            # Inward normal in YZ plane pointing from rail centerline into the glass edge
            inw = Vector((0.0, -side * tang.z, side * tang.y)).normalized()
            if inw.dot(Vector((0.0, side * (y_wall - ry), 1.25 - rz))) < 0:
                inw = -inw
            p_rail = Vector((x, side * ry, rz))
            # Wrap-around 28-segment circular collar touching/hugging the railing directly
            turned_part(glass_bm, p_rail - tang * 0.017, tang,
                        [(0.0, 0.023), (0.004, 0.025), (0.030, 0.025), (0.034, 0.023)], 1, 28)
            # Short cylindrical bridge stem directly from collar into the pinch pad (no floating gap!)
            p_pad = p_rail + inw * 0.026
            turned_part(glass_bm, p_rail + inw * 0.010, inw,
                        [(0.0, 0.012), (0.016, 0.011)], 1, 24)
            # Rounded glass pinch clamp block straddling the glass edge + circular cap bolts
            add_box_to_bm(glass_bm, p_pad, (0.024, 0.034, 0.030), 1, bevel=0.004)
            add_cylinder_to_bm(glass_bm, p_pad - Vector((0.0135, 0, 0)),
                               p_pad + Vector((0.0135, 0, 0)), 0.006, 1, 20)
    if glass_bm.verts:
        create_mesh_object("metro-seat-windscreen", glass_bm, [mats["glass"], mats["cabinBrushedMetal"]],
                           col, lod_min="balanced")
    else:
        glass_bm.free()


def _add_cabin_architectural_details(stock, kind, lamp, objects, ends, mats, col):
    """Add reference-photo cabin features:
      - Clear tempered glass seat-end windscreens + brushed stainless clamps
      - Framed city-adaptive Metro Network Map posters on wide bay/end pillars
      - Lower pillar air-return louver grilles, stainless kick plinths, recessed grab-handle coves
      - Continuous horizontal dark cant-rail shadow reveal at Z=2.625 m
    """
    profile = sample_bodyside_profile(stock)
    half_w_stock = STOCK_SPECS[stock]["width"] * 0.5
    doorways = _doorway_centres(stock, kind, lamp)

    form_windscreens(stock, objects, mats, col)

    # 2. Framed vertical City Metro Network Map posters (`cabinNetworkMap`)
    map_mat = bpy.data.materials.get("cabinNetworkMap")
    if map_mat is not None:
        win_spans = {-1: [], 1: []}
        rail_xs = {-1: [], 1: []}
        tv_xs = {-1: [], 1: []}
        for o in objects:
            base = o.name.split(".")[0]
            if "window-seal" in o.name:
                lo, hi = world_bounds([o])
                if abs((lo[1] + hi[1]) * 0.5) > 0.8:
                    win_spans[1 if (lo[1] + hi[1]) > 0 else -1].append((lo[0], hi[0]))
            elif base == "seat-end-handrail":
                lo, hi = world_bounds([o])
                rail_xs[1 if (lo[1] + hi[1]) > 0 else -1].append((lo[0] + hi[0]) * 0.5)
            elif base == "cabin-tv-screen":
                lo, hi = world_bounds([o])
                tv_xs[1 if (lo[1] + hi[1]) > 0 else -1].append((lo[0] + hi[0]) * 0.5)

        map_placements = []  # (cx, side, map_w, map_h, cz)
        # (a) Inter-door wide bay pillars opposite the TV (B/C/L have 370-440 mm between handrail and window!)
        if stock in ("B", "C", "L"):
            for side in (-1, 1):
                for w0, w1 in win_spans[side]:
                    for edge_x, dir_out in ((w0, -1.0), (w1, 1.0)):
                        # Skip side that already carries a TV
                        if any(abs(tx - (edge_x + dir_out * 0.35)) < 0.55 for tx in tv_xs[side]):
                            continue
                        # Find nearest seat-end-handrail outward from this window edge
                        cand_rails = [rx for rx in rail_xs[side] if 0.25 < (rx - edge_x) * dir_out < 0.65]
                        if not cand_rails:
                            continue
                        rx = min(cand_rails, key=lambda r: abs(r - edge_x))
                        gap = abs(rx - edge_x)
                        if gap >= 0.33:
                            cx = (edge_x + rx) * 0.5
                            mw = min(0.320, gap - 0.055)
                            mh = round(mw * 1.25, 4)
                            map_placements.append((cx, side, mw, mh, 2.22))

        # (b) Wide solid gangway-end sidewalls (gives Type A/D/B/C/L prominent network maps at car ends!)
        for end in ends:
            s_end = math.copysign(1.0, end)
            end_x = end - s_end * 0.92
            for side in (-1, 1):
                # Ensure no window overlaps this gangway-end wall position
                if any(w0 - 0.22 <= end_x <= w1 + 0.22 for w0, w1 in win_spans[side]):
                    continue
                # Ensure no doorway overlaps
                if any(abs(dx - end_x) < dw * 0.5 + 0.25 for dx, dw in doorways):
                    continue
                map_placements.append((end_x, side, 0.360, 0.450, 2.22))

        if map_placements:
            bm_frame = bmesh.new()
            bm_poster = bmesh.new()
            uv_p = bm_poster.loops.layers.uv.new("UVMap")
            for cx, side, mw, mh, cz in map_placements:
                wall_y = (profile(cz) - 0.058) if stock == "D" else (half_w_stock - 0.058)
                # Sleek brushed-aluminum outer frame (12 mm proud of wall)
                add_box_to_bm(bm_frame, (cx, side * (wall_y - 0.006), cz), (mw + 0.022, 0.012, mh + 0.022), 0, bevel=0.002)
                # Upright aisle-facing poster quad (1.5 mm proud of frame face)
                py_face = side * (wall_y - 0.0135)
                xl = cx - side * (mw * 0.5)
                xr = cx + side * (mw * 0.5)
                zb = cz - mh * 0.5
                zt = cz + mh * 0.5
                v_bl = bm_poster.verts.new((xl, py_face, zb))
                v_br = bm_poster.verts.new((xr, py_face, zb))
                v_tr = bm_poster.verts.new((xr, py_face, zt))
                v_tl = bm_poster.verts.new((xl, py_face, zt))
                f = bm_poster.faces.new((v_bl, v_br, v_tr, v_tl))
                f.material_index = 0
                for loop, uv_co in zip(f.loops, ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))):
                    loop[uv_p].uv = uv_co
            create_mesh_object("metro-network-map-frame", bm_frame, [mats["cabinBrushedMetal"]], col)
            create_mesh_object("metro-network-map-screen", bm_poster, [map_mat], col, recalc_normals=False)

    _build_pillar_fittings(stock, kind, lamp, objects, ends, mats, col)

    if stock == "D":
        _add_d_sidewall_finishes(kind, lamp, objects, doorways, ends, mats, col)


def _build_pillar_fittings(stock, kind, lamp, objects, ends, mats, col):
    """Pillar architectural details: stainless floor kick plinths, lower
    ventilation louver grilles, and window-bay upper cant-rail shadow reveal
    grooves seated strictly inboard of the wall lining and clear of doorway
    portals/guides."""
    half_w_stock = STOCK_SPECS[stock]["width"] * 0.5
    doorways = _doorway_centres(stock, kind, lamp)
    pillar_bm = bmesh.new()
    # Materials: 0=cabinBrushedMetal, 1=darkSteel, 2=trainDark
    for dx, dw in doorways:
        if stock in ("D", "L"):
            continue
        for side in (-1, 1):
            for sign in (-1, 1):
                px = dx + sign * (dw / 2 + .108)
                wall = jamb_face(stock)
                add_box_to_bm(pillar_bm, (px, side * (wall - .004), .863), (.142, .007, .164), 0, bevel=.003)
                for i in range(6):
                    add_box_to_bm(pillar_bm, (px, side * (wall - .008), .806 + i * .023), (.116, .005, .009), 1)

    # Window-bay horizontal cant-rail dark shadow-gap reveal at Z = 2.624 m.
    # Split around every doorway portal [dx - dw/2 - 0.215, dx + dw/2 + 0.215]
    # and keep strictly inboard of the window-wall inner face so it never
    # coplanar-fights metro-door-portal (half_w - 0.054) or cuts metro-door-guides.
    cabin_lo_x = min(ends) + 0.12 if ends else -8.0
    cabin_hi_x = max(ends) - 0.12 if len(ends) >= 2 else (
        max((dx + dw * 0.5 + 0.65 for dx, dw in doorways), default=8.0)
        if (ends and ends[0] < 0)
        else -min((dx - dw * 0.5 - 0.65 for dx, dw in doorways), default=-8.0)
    )
    if len(ends) == 1:
        part_objs = [o for o in objects if "driver-cab-partition" in o.name]
        if part_objs:
            plo, phi = world_bounds(part_objs)
            if ends[0] < 0:
                cabin_lo_x, cabin_hi_x = ends[0] + 0.10, plo[0] - 0.02
            else:
                cabin_lo_x, cabin_hi_x = phi[0] + 0.02, ends[0] - 0.10
    spans = [(cabin_lo_x, cabin_hi_x)]
    for dx, dw in sorted(doorways):
        cut_a, cut_b = dx - dw * 0.5 - 0.218, dx + dw * 0.5 + 0.218
        next_spans = []
        for s0, s1 in spans:
            if cut_b <= s0 or cut_a >= s1:
                next_spans.append((s0, s1))
            else:
                if s0 < cut_a:
                    next_spans.append((s0, cut_a))
                if cut_b < s1:
                    next_spans.append((cut_b, s1))
        spans = next_spans
    wall_y_in = 1.518 if stock == "D" else (half_w_stock - 0.064)
    for s0, s1 in spans:
        if s1 - s0 < 0.08:
            continue
        cx_span = (s0 + s1) * 0.5
        for side in (-1, 1):
            add_box_to_bm(pillar_bm, (cx_span, side * wall_y_in, 2.624), (s1 - s0, 0.006, 0.014), 2)

    if pillar_bm.verts:
        create_mesh_object(
            "metro-pillar-fittings",
            pillar_bm,
            [mats["cabinBrushedMetal"], mats["darkSteel"], mats["trainDark"]],
            col,
            lod_min="balanced",
        )
    else:
        pillar_bm.free()


def _rounded_rect_ring(cx, cz, hw, hh, radius, segs=4):
    """CCW 2D points along a rounded rectangle centered at (cx, cz)."""
    r = min(radius, hw - 1e-4, hh - 1e-4)
    pts = []
    corners = (
        (cx + hw - r, cz + hh - r, 0.0, math.pi * 0.5),
        (cx - hw + r, cz + hh - r, math.pi * 0.5, math.pi),
        (cx - hw + r, cz - hh + r, math.pi, math.pi * 1.5),
        (cx + hw - r, cz - hh + r, math.pi * 1.5, math.pi * 2.0),
    )
    for ox, oz, a0, a1 in corners:
        for k in range(segs + 1):
            a = a0 + (a1 - a0) * (k / segs)
            pts.append((ox + r * math.cos(a), oz + r * math.sin(a)))
    return pts


def _add_d_sidewall_finishes(kind, lamp, objects, doorways, ends, mats, col):
    """Author Guangzhou Line 18/22 Type D interior sidewall architecture:
    - Flat vertical white FRP upper interior wall at |Y| = 1.524 m (flush with
      doorway service portals, eliminating the curved drum cavity gap behind portals)
    - Deep sculpted rounded white window reveals + bold watertight black rubber seals
    - Molded white windowsill ledge + continuous horizontal brushed-metal separation bar
    - Straight cool medium-grey lower dado panels on transverse/end bays
    - Dead-straight vertical panel seam between paired windows
    - Continuous floor-level dark slotted heater/air-return vent grilles
    """
    profile = sample_bodyside_profile("D")
    WALL_Y = 1.524  # Flush with metro-door-portal back (profile(2.63) - 0.054 = 1.5242 m)
    WALL_TOP = 2.632
    WALL_BOT = 1.560
    sign = -1 if lamp == "tail" else 1
    if kind == "cab":
        if sign > 0:
            x_min, x_max = -9.845, D_CAB_WALL
        else:
            x_min, x_max = -D_CAB_WALL, 9.845
    else:
        x_min, x_max = -9.845, 9.845

    # Compute clear sidewall bay intervals between passenger door portals.
    blocked = sorted((dx - dw * 0.5 - 0.206, dx + dw * 0.5 + 0.206) for dx, dw in doorways)
    bays = []
    cur = x_min
    for b0, b1 in blocked:
        if b0 > cur + 0.25:
            bays.append((cur, min(b0, x_max)))
        cur = max(cur, b1)
    if x_max > cur + 0.25:
        bays.append((cur, x_max))

    # Detect bays occupied by longitudinal stainless benches so lower dado stays clear of backrests.
    bench_spans = {-1: [], 1: []}
    for o in objects:
        if o.name.split(".")[0] != "cabin-bench":
            continue
        lo, hi = world_bounds([o])
        side = 1 if (lo[1] + hi[1]) > 0 else -1
        bench_spans[side].append((lo[0], hi[0]))

    # Collect passenger window spans per side strictly inside the passenger cabin.
    win_by_side = {-1: [], 1: []}
    for o in objects:
        if o.name.split(".")[0] != "d-car-window":
            continue
        lo, hi = world_bounds([o])
        wcx = (lo[0] + hi[0]) * 0.5
        if not (x_min + 0.05 < wcx < x_max - 0.05):
            continue
        side = 1 if (lo[1] + hi[1]) > 0 else -1
        win_by_side[side].append((lo[0], hi[0], lo[2], hi[2]))
    for side in (-1, 1):
        win_by_side[side].sort()

    # Materials: 0=cabinLining, 1=rubber, 2=dLowerWallGrey, 3=cabinBrushedMetal, 4=trainDark, 5=darkSteel, 6=doorSatin
    bm = bmesh.new()
    bm_vents = bmesh.new()
    fin_mats = [
        mats["cabinLining"],
        mats["rubber"],
        mats["dLowerWallGrey"],
        mats["cabinBrushedMetal"],
        mats["trainDark"],
        mats["darkSteel"],
        mats["doorSatin"],
    ]

    def add_band_yz(target_bm, a, b, section_yz, side, mat_idx):
        """Extrude a closed (abs_y, z) cross-section along X in [a, b]."""
        rings = [
            [target_bm.verts.new((x, side * y, z)) for y, z in section_yz]
            for x in (a, b)
        ]
        add_bridged_rings(target_bm, rings[0], rings[1], mat_idx, flip=(side < 0))
        for ring, flp in ((rings[0], side > 0), (rings[1], side < 0)):
            try:
                target_bm.faces.new(ring[::-1] if flp else ring).material_index = mat_idx
            except ValueError:
                pass

    def add_flat_panel(x0, x1, z0, z1, side, mat_idx=0):
        """Solid flat vertical upper wall panel at |Y| = WALL_Y sealed back to outer lining."""
        if x1 - x0 < 0.002 or z1 - z0 < 0.002:
            return
        back0 = max(WALL_Y + 0.012, profile(z0) - 0.052)
        back1 = max(WALL_Y + 0.012, profile(z1) - 0.052)
        add_band_yz(bm, x0, x1, [(back0, z0), (WALL_Y, z0), (WALL_Y, z1), (back1, z1)], side, mat_idx)

    def add_window_collar(wx0, wx1, wz0, wz1, box_x0, box_x1, box_z0, box_z1, side):
        """Flat-fronted white FRP panel [box_x0..box_x1]x[box_z0..box_z1] at |Y|=WALL_Y
        with a smooth rounded window opening, deep reveal tunnel back to the glass,
        and a bold watertight black rubber window gasket."""
        wcx = (wx0 + wx1) * 0.5
        wcz = (wz0 + wz1) * 0.5
        hw = (wx1 - wx0) * 0.5 - 0.012
        hh = (wz1 - wz0) * 0.5

        # Rounded inner loop (4 corners x 5 points, CCW around window center)
        r = min(0.072, hw - 0.006 - 1e-4, hh - 0.006 - 1e-4)
        inner_2d = _rounded_rect_ring(wcx, wcz, hw - 0.006, hh - 0.006, r, segs=4)
        # Exact outer rectangle boundary [box_x0..box_x1]x[box_z0..box_z1] with every
        # 45-deg corner vertex snapped directly to the rectangle corner (zero corner notches).
        ax0, ax1 = wcx - (hw - 0.006 - r), wcx + (hw - 0.006 - r)
        az0, az1 = wcz - (hh - 0.006 - r), wcz + (hh - 0.006 - r)
        outer_2d = [
            # Top-right corner (right edge -> exact TR corner -> top edge)
            (box_x1, az1), (box_x1, (az1 + box_z1) * 0.5), (box_x1, box_z1), ((ax1 + box_x1) * 0.5, box_z1), (ax1, box_z1),
            # Top-left corner (top edge -> exact TL corner -> left edge)
            (ax0, box_z1), ((ax0 + box_x0) * 0.5, box_z1), (box_x0, box_z1), (box_x0, (az1 + box_z1) * 0.5), (box_x0, az1),
            # Bottom-left corner (left edge -> exact BL corner -> bottom edge)
            (box_x0, az0), (box_x0, (az0 + box_z0) * 0.5), (box_x0, box_z0), ((ax0 + box_x0) * 0.5, box_z0), (ax0, box_z0),
            # Bottom-right corner (bottom edge -> exact BR corner -> right edge)
            (ax1, box_z0), ((ax1 + box_x1) * 0.5, box_z0), (box_x1, box_z0), (box_x1, (az0 + box_z0) * 0.5), (box_x1, az0),
        ]

        # Watertight white FRP reveal collar: outer rect on WALL_Y -> rounded lip on WALL_Y ->
        # deep reveal back near glass -> outer back edge tucked behind WALL_Y
        r_outer_front = [bm.verts.new((x, side * WALL_Y, z)) for x, z in outer_2d]
        r_inner_front = [bm.verts.new((x, side * WALL_Y, z)) for x, z in inner_2d]
        r_inner_deep = [
            bm.verts.new((x, side * (profile(z) - 0.024), z))
            for x, z in _rounded_rect_ring(wcx, wcz, hw - 0.009, hh - 0.009, 0.068, segs=4)
        ]
        r_outer_back = [bm.verts.new((x, side * max(WALL_Y + 0.014, profile(z) - 0.050), z)) for x, z in outer_2d]
        w_loops = (r_outer_front, r_inner_front, r_inner_deep, r_outer_back)
        for i in range(len(w_loops)):
            add_bridged_rings(bm, w_loops[i], w_loops[(i + 1) % len(w_loops)], 0, flip=(side < 0))

        # Bold watertight 4-ring black rubber window gasket nestled inside the deep reveal
        s_specs = (
            (hw - 0.007, hh - 0.007, 0.069, 0.022),
            (hw - 0.010, hh - 0.010, 0.066, 0.042),
            (hw - 0.036, hh - 0.036, 0.048, 0.041),
            (hw - 0.037, hh - 0.037, 0.047, 0.004),
        )
        s_loops = [
            [bm.verts.new((x, side * (profile(z) - d), z))
             for x, z in _rounded_rect_ring(wcx, wcz, rhw, rhh, rr, segs=4)]
            for rhw, rhh, rr, d in s_specs
        ]
        for i in range(len(s_loops)):
            add_bridged_rings(bm, s_loops[i], s_loops[(i + 1) % len(s_loops)], 1, flip=(side < 0))

    for side in (-1, 1):
        for a, b in bays:
            if b - a < 0.25:
                continue
            bay_wins = [w for w in win_by_side[side] if a < (w[0] + w[1]) * 0.5 < b]
            has_bench = any(
                min(b, bx1) - max(a, bx0) > 0.35 for bx0, bx1 in bench_spans[side]
            )

            # 1. Flat vertical white FRP upper wall [a..b] x [WALL_BOT..WALL_TOP] at |Y| = WALL_Y
            if not bay_wins:
                add_flat_panel(a, b, WALL_BOT, WALL_TOP, side, 0)
            else:
                wz_lo = min(w[2] for w in bay_wins) - 0.024
                wz_hi = max(w[3] for w in bay_wins) + 0.020
                add_flat_panel(a, b, WALL_BOT, wz_lo, side, 0)
                add_flat_panel(a, b, wz_hi, WALL_TOP, side, 0)
                cur_x = a
                for idx, (wx0, wx1, wz0, wz1) in enumerate(bay_wins):
                    bx0 = max(cur_x, wx0 - 0.022)
                    next_x = bay_wins[idx + 1][0] - 0.022 if idx + 1 < len(bay_wins) else b
                    bx1 = min(b, next_x, wx1 + 0.022)
                    if bx0 > cur_x + 0.002:
                        add_flat_panel(cur_x, bx0, wz_lo, wz_hi, side, 0)
                    add_window_collar(wx0, wx1, wz0, wz1, bx0, bx1, wz_lo, wz_hi, side)
                    cur_x = bx1
                if b > cur_x + 0.002:
                    add_flat_panel(cur_x, b, wz_lo, wz_hi, side, 0)

            # 2. Molded white windowsill ledge + horizontal brushed-metal separation bar
            #    (sits flush on the flat WALL_Y = 1.524 m plane, clearing longitudinal bench tops)
            sill_sec = [
                (WALL_Y + 0.010, 1.556), (WALL_Y - 0.012, 1.556),
                (WALL_Y - 0.014, 1.564), (WALL_Y - 0.008, 1.578), (WALL_Y, 1.586),
            ]
            add_band_yz(bm, a, b, sill_sec, side, 0)

            bar_sec = [
                (WALL_Y + 0.010, 1.526), (WALL_Y - 0.014, 1.528),
                (WALL_Y - 0.016, 1.534), (WALL_Y - 0.016, 1.548),
                (WALL_Y - 0.014, 1.554), (WALL_Y + 0.010, 1.556),
            ]
            add_band_yz(bm, a, b, bar_sec, side, 3)

            # Crisp dark shadow reveal grooves flanking the horizontal metal bar
            add_band_yz(bm, a, b, [(WALL_Y + 0.006, 1.520), (WALL_Y - 0.007, 1.520),
                                   (WALL_Y - 0.007, 1.526), (WALL_Y + 0.006, 1.526)], side, 4)
            add_band_yz(bm, a, b, [(WALL_Y + 0.006, 1.554), (WALL_Y - 0.009, 1.554),
                                   (WALL_Y - 0.009, 1.558), (WALL_Y + 0.006, 1.558)], side, 4)

            # 3. Lower cool medium-grey dado panel + continuous floor-level slotted vent grille
            if not has_bench:
                # Straight planar grey lower dado from sill bar (|Y|=1.524, z=1.522) down to vent top (|Y|=1.482, z=0.725)
                dado_y_top = WALL_Y
                dado_y_bot = 1.482
                dado_sec = [
                    (profile(0.725) - 0.052, 0.725),
                    (dado_y_bot, 0.725),
                    (dado_y_top, 1.522),
                    (profile(1.522) - 0.052, 1.522),
                ]
                add_band_yz(bm, a, b, dado_sec, side, 2)

                # Continuous floor-level heater / air-return vent housing (z = 0.622..0.725)
                va, vb = a + 0.014, b - 0.014
                if vb - va > 0.20:
                    vy_top, vy_bot = 1.482, 1.474
                    # Dark recessed vent plenum backing (visible on all tiers including Low)
                    add_band_yz(bm, va, vb, [
                        (vy_bot + 0.010, 0.632), (vy_bot - 0.002, 0.632),
                        (vy_top - 0.002, 0.716), (vy_top + 0.010, 0.716),
                    ], side, 4)
                    # Top & bottom metallic vent frame rails
                    add_band_yz(bm, va, vb, [
                        (vy_top + 0.010, 0.716), (vy_top - 0.010, 0.716),
                        (vy_top - 0.010, 0.726), (vy_top + 0.010, 0.726),
                    ], side, 5)
                    add_band_yz(bm, va, vb, [
                        (vy_bot + 0.010, 0.622), (vy_bot - 0.010, 0.622),
                        (vy_bot - 0.010, 0.632), (vy_bot + 0.010, 0.632),
                    ], side, 5)
                    # Left & right end caps of vent frame
                    for ex in (va, vb - 0.012):
                        add_band_yz(bm, ex, ex + 0.012, [
                            (vy_bot + 0.010, 0.632), (vy_bot - 0.010, 0.632),
                            (vy_top - 0.010, 0.716), (vy_top + 0.010, 0.716),
                        ], side, 5)
                    # Slotted vertical louver blades (High & Balanced tiers)
                    span_v = (vb - 0.022) - (va + 0.022)
                    n_slats = max(3, int(round(span_v / 0.036)))
                    pitch_v = span_v / n_slats
                    for i in range(n_slats + 1):
                        sx = va + 0.022 + i * pitch_v
                        add_band_yz(bm_vents, sx - 0.0035, sx + 0.0035, [
                            (vy_bot + 0.004, 0.633), (vy_bot - 0.008, 0.633),
                            (vy_top - 0.008, 0.715), (vy_top + 0.004, 0.715),
                        ], side, 0)
            else:
                # Longitudinal bench bay: return underside of WALL_Y sill neatly behind bench backrest
                # and keep grey lower wall tucked cleanly behind the stainless bench without clipping it.
                add_band_yz(bm, a, b, [
                    (profile(1.522) - 0.052, 1.522),
                    (WALL_Y, 1.522),
                    (WALL_Y, 1.556),
                    (profile(1.556) - 0.052, 1.556),
                ], side, 2)

            # 4. Dead-straight vertical center panel seam between paired windows on flat WALL_Y
            if len(bay_wins) == 2:
                mid_x = ((bay_wins[0][0] + bay_wins[0][1]) + (bay_wins[1][0] + bay_wins[1][1])) * 0.25
                add_band_yz(bm, mid_x - 0.0014, mid_x + 0.0014, [
                    (WALL_Y + 0.002, 1.586), (WALL_Y - 0.0018, 1.586),
                    (WALL_Y - 0.0018, 2.618), (WALL_Y + 0.002, 2.618),
                ], side, 5)

    if bm.verts:
        create_mesh_object("metro-d-sidewall-finishes", bm, fin_mats, col, smooth_angle=35.0)
    else:
        bm.free()
    if bm_vents.verts:
        create_mesh_object("metro-d-sidewall-vents", bm_vents, [mats["darkSteel"]], col, lod_min="balanced")
    else:
        bm_vents.free()


def upgrade_interior(stock, kind, lamp, mats):
    objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    hardware = [mats[k] for k in ("cabinBrushedMetal","darkSteel","doorSatin","rubber")]
    col = ensure_collection("PassengerInterior")
    bm = bmesh.new()
    fit_roof_cassette(stock,objects)
    _upgrade_sidewall_tvs(stock, kind, lamp, objects, mats)
    bpy.context.view_layer.update()
    grips = bmesh.new()
    light_mounts = bmesh.new()
    ends = []
    for wall in objects:
        if wall.name.startswith("car-end-bulkhead"):
            lo, hi = world_bounds([wall])
            ends.append(lo[0] if lo[0]<0 else hi[0])
    for obj in objects:
        name = obj.name.split('.')[0]
        if name.startswith("Mesh_") and obj.active_material == mats["rubber"] and (
                obj.dimensions-Vector((.035,.035,.20))).length < .001:
            bpy.data.objects.remove(obj,do_unlink=True)
            continue
        if name.startswith("Mesh_") and obj.dimensions.x > 10 and abs(obj.dimensions.y-1.25)<.001 and abs(obj.dimensions.z-.22)<.001:
            # The end cap of the underframe was coplanar with the bulkhead.
            if obj.data.users > 1:
                obj.data = obj.data.copy()
            inv = obj.matrix_world.inverted()
            for vertex in obj.data.vertices:
                p = obj.matrix_world @ vertex.co
                if stock=="D" and len(ends)==1 and p.x*ends[0]<0 and abs(p.x)>7.1:
                    p.x = math.copysign(7.1,p.x)
                    vertex.co = inv @ p
                if any(abs(p.x-end)<.001 for end in ends):
                    p.x -= math.copysign(.03,p.x)
                    vertex.co = inv @ p
            obj.data.update()
        if not name.startswith(("cabin-","seat-end-","hanging-strap","overhead-handrail","d-driver-cab-monitor-screen","d-transverse-seat","d-seatback-grab-handle","d-seat-armrest-trim")):
            continue
        lo, hi = map(Vector,world_bounds([obj]))
        x,y,z = (lo+hi)*.5
        side = 1 if y>0 else -1
        if name in ("cabin-door-jamb-stripe","cabin-door-emergency-cover","cabin-door-emergency-label"):
            # Seat jamb stripes and emergency stickers flush on their exact host faces:
            # - metro-door-portal door-side cheek flat face: |Y| = jamb_face - 0.063, u in [0.013, 0.068]
            # - metro-door-portal upper panel flat face:     |Y| = jamb_face - 0.062, u in [0.076, 0.196]
            # - cabin-door-emergency-cover (22 mm box):      |Y| in [jamb_face - 0.084, jamb_face - 0.062]
            dx, dw = min(_doorway_centres(stock, kind, lamp), key=lambda bay: abs(bay[0] - x))
            if name == "cabin-door-jamb-stripe":
                target = jamb_face(stock) - .063 - .0008
                cx_stripe = dx + math.copysign(dw / 2 + .0405, x - dx)
                if obj.data.users > 1:
                    obj.data = obj.data.copy()
                inv = obj.matrix_world.inverted()
                for v in obj.data.vertices:
                    p = obj.matrix_world @ v.co
                    p.x += cx_stripe - x
                    p.y = side * target
                    p.z = 1.04 + 1.5 * (p.z - lo.z) / (hi.z - lo.z)
                    v.co = inv @ p
                obj.data.update()
            elif name == "cabin-door-emergency-cover":
                target = jamb_face(stock) - .062 - .011
                cx_em = dx + math.copysign(dw / 2 + .137, x - dx)
                if obj.data.users > 1:
                    obj.data = obj.data.copy()
                inv = obj.matrix_world.inverted()
                for v in obj.data.vertices:
                    p = obj.matrix_world @ v.co
                    p.y += side * target - y
                    p.x += cx_em - x
                    v.co = inv @ p
                obj.data.update()
            else:
                # Split cabin-door-emergency-label into two flush quads inside the same object:
                # upper red intercom faceplate flush on the red box front (jamb_face - 0.084),
                # and lower yellow "Emergency use" sticker flush on the white wall below (jamb_face - 0.062).
                cx_em = dx + math.copysign(dw / 2 + .137, x - dx)
                half_w = .055
                x_l = cx_em - side * half_w
                x_r = cx_em + side * half_w
                y_box_face = side * (jamb_face(stock) - .084 - .0008)
                y_wall_face = side * (jamb_face(stock) - .062 - .0008)
                u0, u1 = 390.0 / 512.0, 506.0 / 512.0
                ebm = bmesh.new()
                euv = ebm.loops.layers.uv.new("UVMap")
                add_uv_quad_to_bm(
                    ebm, euv,
                    (x_l, y_box_face, 2.167), (x_r, y_box_face, 2.167),
                    (x_r, y_box_face, 2.373), (x_l, y_box_face, 2.373),
                    u0, 208.0 / 512.0, u1, 4.0 / 512.0, 0,
                )
                add_uv_quad_to_bm(
                    ebm, euv,
                    (x_l, y_wall_face, 2.092), (x_r, y_wall_face, 2.092),
                    (x_r, y_wall_face, 2.158), (x_l, y_wall_face, 2.158),
                    u0, 281.0 / 512.0, u1, 215.0 / 512.0, 0,
                )
                if obj.matrix_world.to_3x3().determinant() < 0:
                    bmesh.ops.reverse_faces(ebm, faces=ebm.faces)
                _replace_world_mesh(obj, ebm, recalc_normals=False)
        elif name in ("cabin-floor","cabin-aisle-floor"):
            uv = obj.data.uv_layers.active.data
            for loop in obj.data.loops:
                p = obj.matrix_world @ obj.data.vertices[loop.vertex_index].co
                uv[loop.index].uv = (p.x*1.5,p.y*1.5)
        elif name == "cabin-ring-light":
            # Recessed annular light housing engages the ceiling and diffuser.
            last = None
            for i in range(64):
                a = math.tau*i/64
                ring = [light_mounts.verts.new((x+r*math.cos(a),y+r*math.sin(a),z+dz))
                        for r,dz in ((.298,.002),(.342,.002),(.342,.032),(.298,.032))]
                if last:
                    add_bridged_rings(light_mounts,last,ring,2)
                else:
                    first = ring
                last = ring
            add_bridged_rings(light_mounts,last,first,2)
        elif name == "cabin-bench":
            form_bench(obj,lo,hi,side)
            # Recessed seat support with a dark kick at floor level.
            width = hi.x-lo.x-.194
            depth = min(abs(lo.y),abs(hi.y))
            add_box_to_bm(bm,(x,side*(depth+.275),1.031),(width,.324,.031),1)
            add_box_to_bm(bm,(x,side*(depth+.275),.647),(width,.269,.069),1)
            for i in range(4):
                add_box_to_bm(bm,(x,side*(depth+.118),.723+i*.016),(width*.85,.009,.006),1)
        elif name == "seat-end-panel":
            # Weld Three.js ExtrudeGeometry split vertices so curved panel rim shades smoothly.
            if obj.data.users > 1:
                obj.data = obj.data.copy()
            sbm = bmesh.new()
            sbm.from_mesh(obj.data)
            bmesh.ops.remove_doubles(sbm, verts=sbm.verts, dist=1e-4)
            sbm.to_mesh(obj.data)
            sbm.free()
            set_smooth_by_angle(obj.data, 35.0)
        elif name == "d-transverse-seat":
            form_d_seat(obj)
        elif name == "d-seat-armrest-trim":
            form_d_armrest(obj, objects)
        elif name == "d-seatback-grab-handle":
            # Smooth 16-segment Three.js TubeGeometry handles into silky 32x28 curves (idempotent guard).
            if len(obj.data.polygons) < 900:
                if obj.data.users > 1:
                    obj.data = obj.data.copy()
                mod = obj.modifiers.new("SmoothTube", "SUBSURF")
                mod.levels = 1
                mod.render_levels = 1
                deps = bpy.context.evaluated_depsgraph_get()
                eo = obj.evaluated_get(deps)
                em = bpy.data.meshes.new_from_object(eo)
                old_mats = list(obj.data.materials)
                obj.modifiers.remove(mod)
                old_mesh = obj.data
                obj.data = em
                obj.data.materials.clear()
                for m in old_mats:
                    obj.data.materials.append(m)
                if old_mesh.users == 0:
                    bpy.data.meshes.remove(old_mesh)
                set_smooth_by_angle(obj.data, 60.0)
        elif name == "seat-end-handrail":
            outer = max(abs(lo.y),abs(hi.y))
            inner = min(abs(lo.y),abs(hi.y))
            if stock == "D":
                # Upper wall flange seats flush against flat D upper wall (|Y| = 1.524 m).
                up_pos = outer - .036
                up_len = max(.028, 1.526 - up_pos)
            else:
                up_pos = outer - .028
                up_len = .095 - .025
            turned_part(bm,(x,side*up_pos,2.068),(0,side,0),
                        [(0,.022),(.008,.026),(up_len-.015,.026),
                         (up_len-.012,.036),(up_len,.036)],2,36)
            # Lower seat-panel boss: 36-segment true circle, max flange radius 0.025 m
            # (50 mm diameter < 60 mm seat-end-panel thickness so it never pokes through panel sides!).
            bot_pos = inner + .002
            bot_len = max(.042, .988 - bot_pos)
            turned_part(bm,(x,side*bot_pos,1.066),(0,side,0),
                        [(0,.019),(.004,.025),(bot_len,.025)],2,36)
        elif name == "hanging-strap":
            form_strap(obj,x,y)
            # Short folded red tabs, stainless ferrule and transverse hinge pin.
            turned_part(grips,(x,y,2.49),(1,0,0),
                        [(-.024,.028),(-.021,.032),(.021,.032),(.024,.028)],2,36)
            for s in (-1,1):
                add_box_to_bm(grips,(x,y+s*.016,2.438),(.036,.007,.098),4,
                              rot_euler=(s*-.075,0,0),bevel=.003)
            add_box_to_bm(grips,(x,y,2.432),(.042,.048,.023),2,bevel=.004)
            add_cylinder_to_bm(grips,(x,y-.024,2.396),(x,y+.024,2.396),.009,2,24)
        elif name == "cabin-centre-pole":
            turned_part(bm,(x,y,hi.z),(0,0,1),[(-.041,.03),(.003,.03),(.016,.056),(.035,.056)],0,48)
        elif name == "cabin-pole-foot":
            # Replace low-segment imported floor flange with a 48-segment smooth turned bell collar.
            foot = bmesh.new()
            h_foot = hi.z - lo.z
            turned_part(foot,(x,y,lo.z),(0,0,1),[
                (0,.066),(.014,.066),(.022,.061),(.045,.046),(.072,.034),(h_foot,.030),
            ],0,48)
            replace_surface(obj,foot)
            set_smooth_by_angle(obj.data, 45.0)
        elif name == "overhead-handrail":
            for end in ends:
                s = math.copysign(1,end)
                add_cylinder_to_bm(bm,(end-s*.167,y,z),(end-s*.074,y,z),.031,2,36)
        elif name == "cabin-rail-hanger":
            # Replace flat 12-sided imported rod with a smooth 32-segment circular tube.
            rod = bmesh.new()
            add_cylinder_to_bm(rod,(x,y,lo.z),(x,y,hi.z),.0145,0,32)
            replace_surface(obj,rod)
            set_smooth_by_angle(obj.data, 45.0)
            add_cylinder_to_bm(bm,(x-.034,y,lo.z),(x+.034,y,lo.z),.034,2,36)
            add_box_to_bm(bm,(x,y,hi.z),(.086,.07,.019),2,bevel=.003)
        elif name in ("cabin-route-display-screen","d-driver-cab-monitor-screen"):
            # Source artwork was top-down. Map each face upright from the aisle.
            uv = obj.data.uv_layers.active.data
            for loop in obj.data.loops:
                p = obj.matrix_world @ obj.data.vertices[loop.vertex_index].co
                if hi.x-lo.x > .001:
                    u = side*(p.x-x)/(hi.x-lo.x)
                else:
                    u = -math.copysign(1,x)*(p.y-y)/(hi.y-lo.y)
                uv[loop.index].uv = (.5+u,(p.z-lo.z)/(hi.z-lo.z))
    create_mesh_object("metro-interior-mounts",bm,hardware,col)
    if grips.verts:
        create_mesh_object("metro-handle-pivots",grips,hardware+[bpy.data.materials["cabinRedTrim"]],col)
    else:
        grips.free()
    if light_mounts.verts:
        create_mesh_object("metro-light-housings",light_mounts,hardware,col,lod_min="balanced")
    else:
        light_mounts.free()
    threshold = bmesh.new()
    gw_housing = bmesh.new()
    gw_screen = bmesh.new()
    gw_uv = gw_screen.loops.layers.uv.new("UVMap")
    gw_mats = [mats["trainBody"], mats["trainDark"]]
    gw_screen_mat = bpy.data.materials.get("cabinGangwayArtwork")
    tilt = math.radians(12.0)
    cos_t, sin_t = math.cos(tilt), math.sin(tilt)
    for end in ends:
        s = math.copysign(1,end)
        add_box_to_bm(threshold,(end-s*.093,0,.583),(.18,1.425,.065),1)
        add_box_to_bm(threshold,(end-s*.095,0,.617),(.189,1.435,.016),2,bevel=.003)
        for offset in (.024,.042,.06,.132,.15,.168):
            add_box_to_bm(threshold,(end-s*offset,0,.625),(.005,1.418,.002),1)
        # Overhead inter-car gangway LED/LCD display mounted cleanly above the 2.76 m
        # portal frame and below the 2.94 m ceiling soffit, tilted 12 deg toward passengers.
        inboard_x = end - s * 0.08
        cx_h = inboard_x - s * 0.044
        cz = 2.852
        add_box_to_bm(
            gw_housing,
            (cx_h, 0.0, cz),
            (0.056, 0.94, 0.172),
            0,
            rot_euler=(0.0, -s * tilt, 0.0),
            bevel=0.004,
        )
        add_box_to_bm(
            gw_housing,
            (cx_h - s * 0.028, 0.0, cz - 0.004),
            (0.016, 0.88, 0.160),
            1,
            rot_euler=(0.0, -s * tilt, 0.0),
        )
        # Single-sided upright aisle-facing screen quad (0.84 m x 0.150 m)
        half_w = 0.42
        half_h = 0.075
        face_x = cx_h - s * 0.038
        face_z = cz - 0.004
        # Top tilts slightly further inward (-s) so normal faces inward and slightly downward
        top_x = face_x - s * half_h * sin_t
        bot_x = face_x + s * half_h * sin_t
        top_z = face_z + half_h * cos_t
        bot_z = face_z - half_h * cos_t
        y_left = s * half_w
        y_right = -s * half_w
        v_bl = gw_screen.verts.new((bot_x, y_left, bot_z))
        v_br = gw_screen.verts.new((bot_x, y_right, bot_z))
        v_tr = gw_screen.verts.new((top_x, y_right, top_z))
        v_tl = gw_screen.verts.new((top_x, y_left, top_z))
        f = gw_screen.faces.new((v_bl, v_br, v_tr, v_tl))
        f.material_index = 0
        for loop, uv_co in zip(f.loops, ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))):
            loop[gw_uv].uv = uv_co
    create_mesh_object("metro-gangway-threshold",threshold,hardware,col)
    if gw_housing.verts:
        create_mesh_object("metro-gangway-display-housing",gw_housing,gw_mats,col)
    else:
        gw_housing.free()
    if gw_screen.verts and gw_screen_mat is not None:
        create_mesh_object("metro-gangway-display-screen",gw_screen,[gw_screen_mat],col,recalc_normals=False)
    else:
        gw_screen.free()
    _add_cabin_architectural_details(stock, kind, lamp, objects, ends, mats, col)


def form_gangway(stock):
    """Full-section bellows with six folds and rolled end clamps at the car joint."""
    obj = bpy.data.objects["d-intercar-gangway" if stock=="D" else "car-intercar-gangway"]
    spec = STOCK_SPECS[stock]
    profile = sample_bodyside_profile(stock)
    half = spec["width"]/2
    if stock=="D":
        heights = [.45+.60*(1-math.cos(i*math.pi/32)) for i in range(17)]
        heights.extend([1.3,1.6,1.85,2.3])
        heights.extend(2.30+.95*math.sin(i*math.pi/40) for i in range(1,21))
        flank = [(profile(z),z) for z in heights]
    else:
        flank = [(1.08-(1.5-half)+base_extension(stock,imported_bodyside_profile(stock),.49),.49),(profile(.57),.57)]
        flank.extend((profile(z),z) for z in (.61,.65,.69,.75,.82763,.91,2.73))
        flank.extend((half-.42+.42*math.cos(i*math.pi/32),2.73+.42*math.sin(i*math.pi/32))
                     for i in range(1,17))
    contour = flank+[(-y,z) for y,z in reversed(flank)]
    mid = (spec["roof_crown"]+flank[0][1])/2
    # Coated fabric stays inside the running envelope. The rounded clamp
    # overlaps the body edge like a weatherstrip.
    clamp = [(.101,-.043),(.108,-.019),(.114,.002),(.124,.010),
             (.15,.012),(.154,.006),(.165,.006),(.169,.012),(.193,.012),
             (.201,.009),(.206,.003),(.206,-.015)]
    stations = [(-x,d) for x,d in reversed(clamp)]
    stations.extend((-.1+.2*i/48,-.029-.018*math.cos(math.tau*i/8)) for i in range(49))
    stations.extend(clamp)
    bm = bmesh.new()
    last = None
    for x,d in stations:
        # Clear the applied livery and window band around the clamp.
        if abs(x)>=.114:
            d += .015
        ring = [bm.verts.new((x,y*(1+d/half),z+d*(z-mid)/half)) for y,z in contour]
        if last:
            add_bridged_rings(bm,last,ring,0)
        last = ring
    replace_surface(obj,bm)
    obj.data.materials[0] = ensure_pbr_mat("bellowsRubber",(.032,.036,.043,1),.52)
    # Open-ended skin. Orient the outside using the top of the accordion.
    crown = max(obj.data.polygons,key=lambda f: (obj.matrix_world @ f.center).z)
    if (obj.matrix_world.to_3x3() @ crown.normal).z<0:
        obj.data.flip_normals()


# Local distance from the car centre. The streamlined shell still starts
# at 5.45 m, but the 4.35–5.15 m crew opening belongs inside the cab.
D_CAB_WALL = 4.10


def _ensure_station_finish_mat(finish_id, roughness, metallic):
    """Load an in-game StationFinishes albedo PNG directly and pack it into the .blend."""
    repo_root = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
    png_path = os.path.join(repo_root, "unity", "Assets", "StationDesigner", "Resources", "StationFinishes", f"{finish_id}.png")
    if not os.path.isfile(png_path):
        raise FileNotFoundError(f"Missing in-game station finish texture: {png_path}")
    img_name = f"MetroFinish_{finish_id}"
    old = bpy.data.images.get(img_name)
    if old is not None:
        bpy.data.images.remove(old)
    img = bpy.data.images.load(png_path, check_existing=False)
    img.name = img_name
    img.pack()
    return ensure_pbr_mat(finish_id, (1.0, 1.0, 1.0, 1.0), roughness=roughness, metallic=metallic, image=img)


def _apply_world_metre_box_uvs(obj):
    """Project continuous 1 m/tile box UVs so vertical wood grain aligns across bulkhead and crew door."""
    if obj.data.users > 1:
        obj.data = obj.data.copy()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    uv_layer = bm.loops.layers.uv.verify()
    wm = obj.matrix_world
    rot = wm.to_3x3()
    for f in bm.faces:
        n = (rot @ f.normal).normalized()
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            p = wm @ loop.vert.co
            if ax >= ay and ax >= az:
                loop[uv_layer].uv = (p.y, p.z)
            elif ay >= az:
                loop[uv_layer].uv = (p.x, p.z)
            else:
                loop[uv_layer].uv = (p.x, p.y)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def fit_d_bulkhead(lamp):
    sign = -1 if lamp == "tail" else 1
    wall = bpy.data.objects["d-driver-cab-partition"]
    delta = D_CAB_WALL - min(sign*p[0] for p in world_bounds([wall]))
    wood_mat = _ensure_station_finish_mat("floor.hardwood", roughness=0.78, metallic=0.02)
    wood_targets = []
    for obj in list(bpy.context.scene.objects):
        if obj.type != "MESH":
            continue
        name = obj.name
        if name.startswith(("d-driver-cab-partition", "d-driver-cab-monitor-", "driver-cab-crew-door",
                            "driver-cab-door-", "driver-cab-wall-kickplate")):
            if abs(delta) > .0001:
                obj.matrix_world.translation.x += sign*delta
            if name.startswith(("d-driver-cab-partition", "driver-cab-crew-door")):
                wood_targets.append(obj)
        elif name.startswith(("cabin-centre-", "cabin-pole-foot", "cabin-rail-hanger", "hanging-strap",
                              "cabin-route-display-", "cabin-door-emergency-", "cabin-door-jamb-stripe")):
            lo,hi = world_bounds([obj])
            if sign*(lo[0]+hi[0])/2 > D_CAB_WALL:
                bpy.data.objects.remove(obj,do_unlink=True)
        elif name.startswith("overhead-handrail"):
            # Moving only the end ring folds the last two spans back over
            # each other. Turn one continuous tube up to the wall socket.
            lo,hi = world_bounds([obj])
            back = min(sign*lo[0],sign*hi[0])
            length = D_CAB_WALL-back
            rail = bmesh.new()
            turned_part(rail,(sign*back,(lo[1]+hi[1])/2,2.49),(sign,0,0),
                        [(0,.025),(length-.055,.025),(length-.052,.031),
                         (length-.020,.031),(length-.017,.036),(length-.009,.036)],0,36)
            replace_surface(obj,rail)
        elif name.startswith(("cabin-air-return", "cabin-light-strip", "cabin-light-cove")):
            back, front = sorted(sign*p[0] for p in world_bounds([obj]))
            target = D_CAB_WALL-.15
            if front > target+.0001:
                def shorten(p):
                    p.x = sign*(back+(sign*p.x-back)*(target-back)/(front-back))
                edit_world_vertices(obj,shorten)
    bpy.context.view_layer.update()
    for obj in wood_targets:
        if obj.data.users > 1:
            obj.data = obj.data.copy()
        obj.data.materials.clear()
        obj.data.materials.append(wood_mat)
        _apply_world_metre_box_uvs(obj)
    bpy.context.view_layer.update()


def _smoothstep(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def drop_d_nose(lamp):
    """Sculpt the Type D nose & windscreen lower into the CRRC Guangzhou Line 18/22 aerodynamic profile.

    Applies one continuous C2 deformation across the entire nose assembly (shell, lining, windscreen,
    black mask, blue livery, gold brow, headlights, wiper, city emblems, and coupler cover seams)
    starting smoothly at x = 5.85 m so all features stay glued to the hull while lowering both the
    windscreen/face and the lower chin onto the slim dark snowplow fairing. Also lowers Type D's
    raised cab platform & console anchor by 0.22 m so the driver sightline matches the lowered
    windscreen with zero interior poke-through.
    """
    scene = bpy.context.scene
    if scene.get("metro_d_nose_drop_v2"):
        return
    sign = -1 if lamp == "tail" else 1

    def deform(p):
        xa = sign * p.x
        if xa <= 5.85:
            return
        wx = _smoothstep((xa - 5.85) / (9.65 - 5.85))
        # Lower the entire upper front face (windscreen, headlights, blue mask, gold brow, emblems)
        # smoothly toward the front tip (-0.56 m at nose prow), with an extra -0.18 m drop on the
        # lower chin (z < 1.35 m) so the white coupler cover stays compact right above the slim chin.
        wz_low = _smoothstep((1.35 - p.z) / (1.35 - 0.55))
        dz = -(0.56 * wx + 0.18 * wx * wz_low)
        p.z += dz
        # Keep the lowered nose prow plump and sculpted rather than pinched.
        p.y *= 1.0 + 0.12 * wx * wz_low * (1.0 - 0.35 * _smoothstep((xa - 9.45) / 0.60))

    nose_prefixes = (
        "d-cab-shell", "driver-cab-lining",
        "d-cab-livery", "d-cab-gold-trim", "d-cab-mask",
        "d-cab-windscreen", "d-windscreen-seal",
        "d-cab-quarter-window-", "d-cab-roof-hatch-seam",
        "d-cab-upper-marker-light", "d-cab-upper-projector",
        "d-cab-lower-",
        "d-cab-lamp-", "d-cab-accent-band", "d-headlight", "d-taillight",
        "cab-wiper-",
        "d-metro-mark", "d-beijing-cab-mark", "d-chengdu-cab-mark", "d-chongqing-cab-mark",
        "d-nanjing-side-mark",
        "d-cab-coupler-cover-",
    )
    for obj in list(bpy.data.objects):
        if obj.type != "MESH":
            continue
        if obj.name.startswith(nose_prefixes):
            edit_world_vertices(obj, deform)
            if obj.name in ("d-cab-shell", "driver-cab-lining", "d-cab-livery", "d-cab-gold-trim", "d-cab-mask"):
                set_smooth_by_angle(obj.data, 45.0)

    # Lower Type D's raised cab platform, step, and cached console/seat Z anchors by 0.22 m so
    # the driver sightline stays centred in the lowered windscreen and the console clears the shell.
    cab_drop = 0.22
    for name in ("driver-cab-raised-platform", "driver-cab-platform-step", "driver-cab-step-nosing"):
        obj = bpy.data.objects.get(name)
        if obj is not None:
            def _drop_plat(p):
                if p.z > 0.63:
                    p.z = max(0.62, p.z - cab_drop)
            edit_world_vertices(obj, _drop_plat)
    if scene.get("metro_cab_floor_z") is not None:
        scene["metro_cab_floor_z"] = round(float(scene["metro_cab_floor_z"]) - cab_drop, 4)
    if scene.get("metro_cab_desk_z") is not None:
        scene["metro_cab_desk_z"] = round(float(scene["metro_cab_desk_z"]) - cab_drop, 4)
    scene["metro_d_nose_drop_v2"] = True


def refine_d_cab(lamp,mats):
    """Stop the window band aft of the end door, then wrap paint onto the drum."""
    from mathutils.bvhtree import BVHTree
    sign = -1 if lamp=="tail" else 1
    profile = sample_bodyside_profile("D")
    tint = ensure_pbr_mat("quarterLightTint",(.013,.043,.063,1),.19,.27)
    for obj in list(bpy.context.scene.objects):
        name = obj.name
        if name.startswith(("d-cab-side-black-taper","d-cab-side-gold-sweep","d-cab-side-livery-sweep")):
            bpy.data.objects.remove(obj,do_unlink=True)
        elif name.startswith("d-cab-quarter-window-glass"):
            obj.data.materials[0] = tint
        elif name.startswith(("d-car-gold-line","d-car-livery","d-car-window-pillar","d-car-window-surround")):
            lo,hi = world_bounds([obj])
            rear,front = sorted((sign*lo[0],sign*hi[0]))
            if rear>5.149:
                if "window" in name:
                    obj.data.materials[0] = mats["trainBody"]
                else:
                    bpy.data.objects.remove(obj,do_unlink=True)
            elif abs(front-4.35)<.001 and "window" in name:
                if "pillar" in name:
                    bpy.data.objects.remove(obj,do_unlink=True)
                else:
                    def trim(p):
                        if sign*p.x>4.014:
                            p.x = sign*4.015
                    edit_world_vertices(obj,trim)

    shell = bpy.data.objects["d-cab-shell"]
    tree = BVHTree.FromPolygons([shell.matrix_world @ v.co for v in shell.data.vertices],
                               [p.vertices[:] for p in shell.data.polygons])

    # The square front corners of the driver's raised floor break through
    # the narrowing chine. Trim both layers against the actual hull.
    def inside_hull(p):
        hit = tree.ray_cast((p.x,2,p.z),(0,-1,0),2)[0]
        if hit and abs(p.y)>hit.y-.012:
            p.y = math.copysign(max(0,hit.y-.012),p.y)
    for name in ("driver-cab-floor","driver-cab-raised-platform"):
        edit_world_vertices(bpy.data.objects[name],inside_hull)
    bm = bmesh.new()
    for side in (-1,1):
        def skin(x,z):
            y = profile(z)
            if abs(x)>5.45:
                hit = tree.ray_cast((x,side*2,z),(0,-side,0),2)[0]
                if hit is None:
                    raise ValueError(f"D nose not found at {x}, {z}")
                y = abs(hit.y)
            return (x,side*(y+.011),z)
        express_stripes(bm,side,sign,5.15,6.79,skin,0,1)
        # Each horizontal course is partitioned at a single curved paint edge.
        prev = None
        for i in range(49):
            t = (i-24)/24
            z = 2.075+.555*t
            tip = 4.025+.245*math.sqrt(1-abs(t))
            row = [bm.verts.new((sign*x,side*(profile(z)+.008),z)) for x in (4.015,tip,4.35)]
            if prev:
                for j in (0,1):
                    q = (prev[j],prev[j+1],row[j+1],row[j])
                    bm.faces.new(q if side*sign<0 else q[::-1]).material_index = 2+j
            prev = row
    bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=.00001)
    create_mesh_object("metro-d-flank",bm,[bpy.data.materials["lineLivery"],bpy.data.materials["trainTrim"],
                       mats["trainDark"],mats["trainBody"]],ensure_collection("TrainBody"),recalc_normals=False)

    # Upgrade Type D headlight/taillight clusters, gold brow swoosh, aligned triangular quarter windows & livery.
    upgrade_d_headlights(lamp, mats)
    _rebuild_d_quarter_seals(lamp, mats)


def _ensure_unlit_mat(name, linear_rgba):
    """Create or update a glTF KHR_materials_unlit compatible emissive material."""
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    mix = nt.nodes.new("ShaderNodeMixShader")
    lp = nt.nodes.new("ShaderNodeLightPath")
    trans = nt.nodes.new("ShaderNodeBsdfTransparent")
    emit = nt.nodes.new("ShaderNodeEmission")
    emit.inputs["Color"].default_value = linear_rgba
    emit.inputs["Strength"].default_value = 1.0
    nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs["Fac"])
    nt.links.new(trans.outputs["BSDF"], mix.inputs[1])
    nt.links.new(emit.outputs["Emission"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
    return mat


def _rebuild_d_quarter_seals(lamp, mats):
    """Seal the perimeter return walls of both Type D cab quarter-window gaskets into d-cab-livery & d-cab-shell."""
    sign = -1 if lamp == "tail" else 1
    for o in list(bpy.data.objects):
        if o.type == "MESH" and o.name == "metro-d-quarter-seals":
            bpy.data.objects.remove(o, do_unlink=True)

    bm_seal = bmesh.new()
    rubber_mat = bpy.data.materials.get("rubber") or mats["trainDark"]

    def _ordered_boundary_loop(mesh_obj):
        bm_tmp = bmesh.new()
        bm_tmp.from_mesh(mesh_obj.data)
        b_edges = [e for e in bm_tmp.edges if e.is_boundary]
        if not b_edges:
            bm_tmp.free()
            return []
        adj = {}
        for e in b_edges:
            v0, v1 = e.verts[0], e.verts[1]
            adj.setdefault(v0, []).append(v1)
            adj.setdefault(v1, []).append(v0)
        start = b_edges[0].verts[0]
        loop_v = [start]
        prev_v, cur_v = None, start
        while True:
            nxts = [v for v in adj.get(cur_v, []) if v != prev_v]
            if not nxts or nxts[0] == start:
                break
            prev_v, cur_v = cur_v, nxts[0]
            loop_v.append(cur_v)
        M = mesh_obj.matrix_world
        pts = [M @ v.co for v in loop_v]
        bm_tmp.free()
        return pts

    def _extrude_inward_skirt(loop_pts, n_out, top_offset, depth, mat_idx, close_back=False):
        n_pts = len(loop_pts)
        if n_pts < 3:
            return
        ctr = sum(loop_pts, Vector((0, 0, 0))) / n_pts
        top_v = [bm_seal.verts.new(p + n_out * top_offset) for p in loop_pts]
        bot_v = [bm_seal.verts.new(p + n_out * (top_offset - depth)) for p in loop_pts]
        for i in range(n_pts):
            j = (i + 1) % n_pts
            q = (top_v[i], top_v[j], bot_v[j], bot_v[i])
            mid = (top_v[i].co + top_v[j].co) * 0.5
            out_dir = mid - ctr
            fn = (q[1].co - q[0].co).cross(q[3].co - q[0].co)
            if fn.dot(out_dir) < 0:
                q = q[::-1]
            bm_seal.faces.new(q).material_index = mat_idx
        if close_back:
            c_bot = bm_seal.verts.new(ctr + n_out * (top_offset - depth))
            for i in range(n_pts):
                j = (i + 1) % n_pts
                tri = (c_bot, bot_v[i], bot_v[j])
                fn = (tri[1].co - tri[0].co).cross(tri[2].co - tri[0].co)
                if fn.dot(n_out) < 0:
                    tri = (tri[0], tri[2], tri[1])
                bm_seal.faces.new(tri).material_index = 1

    for side in (-1, 1):
        n_approx = Vector((sign * 0.45, side * 0.58, 0.67)).normalized()
        glass_obj = next((o for o in bpy.data.objects if o.type == "MESH"
                          and o.name.startswith("d-cab-quarter-window-glass")
                          and any((o.matrix_world @ v.co).y * side > 0.5 for v in o.data.vertices)), None)
        seal_obj = next((o for o in bpy.data.objects if o.type == "MESH"
                         and o.name.startswith("d-cab-quarter-window-seal")
                         and any((o.matrix_world @ v.co).y * side > 0.5 for v in o.data.vertices)), None)

        if glass_obj is not None and seal_obj is not None:
            g_loop = _ordered_boundary_loop(glass_obj)
            if len(g_loop) >= 4:
                # Match the exact interior backing depth (-37.6 mm) and perimeter return wall of the
                # quarter-window recess using the lean glass boundary loop (~108 tris total vs 400 tris).
                s_ws = [seal_obj.matrix_world @ v.co for v in seal_obj.data.vertices]
                ctr = sum(g_loop, Vector((0, 0, 0))) / len(g_loop)
                n_g = len(g_loop)
                outer_loop = []
                for i, p in enumerate(g_loop):
                    t_prev = (p - g_loop[(i - 1) % n_g]).normalized()
                    t_next = (g_loop[(i + 1) % n_g] - p).normalized()
                    tang = (t_prev + t_next).normalized()
                    out_t = tang.cross(n_approx).normalized()
                    if out_t.dot(p - ctr) < 0:
                        out_t = -out_t
                    n_prev = t_prev.cross(n_approx).normalized()
                    if n_prev.dot(out_t) < 0:
                        n_prev = -n_prev
                    miter = 1.0 / max(0.62, out_t.dot(n_prev))
                    near = [v for v in s_ws if abs((v - p).dot(tang)) < 0.028 and (v - p).dot(out_t) > 0.002]
                    ov = max((v - p).dot(out_t) for v in near) if near else 0.016
                    ov = max(0.014 * miter, min(0.026 * miter, ov))
                    outer_loop.append(p + out_t * ov)
                _extrude_inward_skirt(outer_loop, n_approx, top_offset=-0.0036, depth=0.034, mat_idx=0, close_back=True)

    if len(bm_seal.verts) > 0:
        bmesh.ops.remove_doubles(bm_seal, verts=list(bm_seal.verts), dist=0.0001)
        create_mesh_object("metro-d-quarter-seals", bm_seal, [rubber_mat, mats["trainDark"]],
                           ensure_collection("TrainBody"), recalc_normals=False)
    else:
        bm_seal.free()


def upgrade_d_headlights(lamp, mats):
    """Rebuild Type D headlight/taillight clusters, gold brow swoosh, aligned triangular quarter windows & livery.

    Matches Guangzhou Metro Line 18/22 photos:
      - Single continuous inner contour (`INS_IN = 0.288`) with a uniform slim blue strip (`gap` -> `cont`)
        separating the black windscreen mask (`0.330`) from the gold brow, headlight, and quarter window
      - Sleek tapered gold brow swoosh (`d-cab-accent-band`)
      - Sharp swept-wedge dark bezel with dead-horizontal top brow and acute outer wingtip (`d-cab-lamp-housing`)
      - Single continuous lower white LED headlight (`d-headlight` on lead / unlit dark optic on trail)
        inside a continuous faceted chrome reflector surround — zero black strips dividing the lower light
      - Three bold nested 3D chevron LED light blades bending around the INNER-TOP corner (open toward
        bottom-outer), switching cleanly with train direction: WHITE (`headlight`) on front lead cab,
        RED (`taillight`) on rear trail cab
      - Compact sharp triangular quarter window (`d-cab-quarter-window-seal` + `d-cab-quarter-window-glass`)
        sitting horizontally right above the headlight brow along the exact same continuous inner line (`cont`),
        with `d-cab-livery` smoothly re-lofted around the new triangular openings (Euler characteristic = -2)
    """
    from mathutils.bvhtree import BVHTree

    head = (lamp != "tail")
    sign = 1 if head else -1
    shell = bpy.data.objects["d-cab-shell"]
    M_shell = shell.matrix_world
    shell_tree = BVHTree.FromPolygons(
        [M_shell @ v.co for v in shell.data.vertices],
        [p.vertices[:] for p in shell.data.polygons],
    )

    # Remove legacy / previous Type D headlight, accent band, and quarter-window meshes before rebuilding cleanly.
    remove_prefixes = (
        "d-cab-lamp-housing",
        "d-cab-lamp-insert",
        "d-cab-lamp-chevron",
        "d-cab-lamp-reflectors",
        "d-taillight-chevron",
        "d-headlight",
        "d-cab-lower-projector-unlit",
        "d-cab-accent-band",
        "d-cab-quarter-window-seal",
        "d-cab-quarter-window-glass",
    )
    for o in list(bpy.data.objects):
        if o.type == "MESH" and o.name.startswith(remove_prefixes):
            bpy.data.objects.remove(o, do_unlink=True)

    col = ensure_collection("TrainBody")
    rubber_mat = bpy.data.materials.get("rubber") or mats["trainDark"]
    dark_mat = bpy.data.materials.get("trainDark") or mats["trainDark"]
    steel_mat = bpy.data.materials.get("steel") or mats["cabinBrushedMetal"]
    trim_mat = bpy.data.materials.get("trainTrim") or mats["cabinBrushedMetal"]
    tint_mat = bpy.data.materials.get("quarterLightTint") or ensure_pbr_mat(
        "quarterLightTint", (0.013, 0.043, 0.063, 1.0), 0.19, 0.27
    )
    head_mat = bpy.data.materials.get("headlight")
    tail_mat = bpy.data.materials.get("taillight")

    # Nose ellipse parameterization matching DTrainCabFace / polish_surfaces.py.
    length, width = 2.205, 1.175

    def _plan_xy(angle, inset):
        c, s = math.cos(angle), math.sin(angle)
        nx, ny = c / length, s / width
        sc = inset / math.hypot(nx, ny)
        return (-2.35 + length * c - nx * sc, width * s - ny * sc)

    arc_n = 512
    arc = [0.0]
    p0 = Vector(_plan_xy(0.0, 0.0))
    for k in range(1, arc_n + 1):
        p1 = Vector(_plan_xy(k * math.pi / arc_n, 0.0))
        arc.append(arc[-1] + (p1 - p0).length)
        p0 = p1

    def _angle_at(dist):
        d_clamped = max(0.0, min(arc[-1] - 1e-6, dist))
        lo, hi = 0, arc_n
        while lo + 1 < hi:
            mid = (lo + hi) >> 1
            if arc[mid] <= d_clamped:
                lo = mid
            else:
                hi = mid
        frac = (d_clamped - arc[lo]) / max(1e-9, arc[lo + 1] - arc[lo])
        return (lo + frac) * math.pi / arc_n

    def _ray_shell_z(wx, wy):
        hit = shell_tree.ray_cast(Vector((wx, wy, 4.0)), Vector((0.0, 0.0, -1.0)))[0]
        if hit is not None and hit.z > 0.65:
            return hit.z
        return None

    def _raw_shell_pt(dist, inset, side):
        ang = _angle_at(dist)
        ex, ey = _plan_xy(ang, inset)
        wx = sign * (10.05 + ex)
        wy = side * ey
        z = _ray_shell_z(wx, wy)
        if z is None:
            # Smoothly bridge across the legacy quarter-window cutout in d-cab-shell along constant `dist`.
            ins_lo, z_lo = inset - 0.015, None
            while ins_lo >= -0.05 and z_lo is None:
                ex0, ey0 = _plan_xy(ang, ins_lo)
                z_lo = _ray_shell_z(sign * (10.05 + ex0), side * ey0)
                if z_lo is None:
                    ins_lo -= 0.015
            ins_hi, z_hi = inset + 0.015, None
            while ins_hi <= 0.45 and z_hi is None:
                ex1, ey1 = _plan_xy(ang, ins_hi)
                z_hi = _ray_shell_z(sign * (10.05 + ex1), side * ey1)
                if z_hi is None:
                    ins_hi += 0.015
            if z_lo is None or z_hi is None:
                raise ValueError(f"D shell ray miss at d={dist:.3f}, ins={inset:.3f}, side={side}")
            t = (inset - ins_lo) / max(1e-6, ins_hi - ins_lo)
            # Subtle convex drum arch matching the nose curvature across the ~10 cm span.
            z = z_lo + (z_hi - z_lo) * t + 0.0025 * 4.0 * t * (1.0 - t)
        # d-cab-livery and d-cab-mask sit at shell.z + 0.010 m.
        return Vector((wx, wy, z + 0.010))

    def _surface_pt_and_normal(dist, inset, side):
        p = _raw_shell_pt(dist, inset, side)
        eps_d, eps_i = 0.018, 0.012
        pd = _raw_shell_pt(dist + eps_d, inset, side) - _raw_shell_pt(max(0.02, dist - eps_d), inset, side)
        pi = _raw_shell_pt(dist, inset + eps_i, side) - _raw_shell_pt(dist, max(-0.02, inset - eps_i), side)
        n = pd.cross(pi)
        if n.z < 0.0:
            n = -n
        return p, n.normalized()

    # Shared continuous inner line (`INS_IN = 0.288`) leaving a uniform ~4.2 cm blue strip (`gap` -> `cont`)
    # between d-cab-mask (0.330) and the gold brow -> headlight -> triangular quarter window.
    INS_IN = 0.288
    D_START = 0.82
    D_INNER_TOP = 1.92
    D_OUTER_TOP = 2.30
    INS_TIP_OUT = 0.230
    INS_WING_OUT = 0.088

    def _lamp_di(u, v):
        d_out = D_START + (D_OUTER_TOP - D_START) * u
        d_in = D_START + (D_INNER_TOP - D_START) * u
        i_out = INS_TIP_OUT + (INS_WING_OUT - INS_TIP_OUT) * (max(0.0, u) ** 0.88)
        d = d_out + (d_in - d_out) * v
        ins = i_out + (INS_IN - i_out) * v
        return d, ins

    def _lamp_pt(u, v, side, h):
        d, ins = _lamp_di(u, v)
        p, n = _surface_pt_and_normal(d, ins, side)
        return p + n * h, n

    # Compact 4-sided swept-trapezoid quarter window aligned on the exact same continuous inner line (`INS_IN = 0.288`)
    # with a dead-horizontal bottom edge (~5.5 cm above the headlight brow), an outer-rear edge running cleanly along
    # the outer blue shoulder, and a raked top edge from the upper-outer corner up to the upper-inner corner.
    QW_D_IN_BOT = 2.04
    QW_D_OUT_BOT = 2.42
    QW_D_TOP_OUT = 2.86
    QW_D_TOP_IN = 3.06
    QW_INS_OUT_BOT = 0.088
    QW_INS_OUT_TOP = 0.094

    def _qw_di(s, t):
        # s in [0, 1]: bottom horizontal edge -> top raked edge
        # t in [0, 1]: outer-rear edge (parallel to outer gold border) -> continuous inner line (`INS_IN`)
        d_out = QW_D_OUT_BOT + (QW_D_TOP_OUT - QW_D_OUT_BOT) * s
        d_in = QW_D_IN_BOT + (QW_D_TOP_IN - QW_D_IN_BOT) * s
        i_out = QW_INS_OUT_BOT + (QW_INS_OUT_TOP - QW_INS_OUT_BOT) * s
        d = d_out + (d_in - d_out) * t
        ins = i_out + (INS_IN - i_out) * t
        return d, ins

    def _qw_pt(s, t, side, h):
        d, ins = _qw_di(s, t)
        p, n = _surface_pt_and_normal(d, ins, side)
        return p + n * h, n

    def _add_quad(bm, v0, v1, v2, v3, hint_n, mat_idx=0):
        fn = (v1.co - v0.co).cross(v3.co - v0.co)
        q = (v0, v1, v2, v3) if fn.dot(hint_n) >= 0.0 else (v0, v3, v2, v1)
        try:
            f = bm.faces.new(q)
            f.material_index = mat_idx
            return f
        except ValueError:
            return None

    def _add_prism_patch(bm, uv_grid, side, h_bot, h_top, top_mat=0, side_mat=0, close_walls=True, bevel_inset=0.0):
        """Build a 3D surface-conforming patch from a 2D grid of (u, v) pairs with optional top bevel."""
        rows = len(uv_grid)
        cols = len(uv_grid[0])
        bot_v = [[None] * cols for _ in range(rows)]
        top_v = [[None] * cols for _ in range(rows)]
        nrm_g = [[None] * cols for _ in range(rows)]
        for r in range(rows):
            for c in range(cols):
                u, v = uv_grid[r][c]
                pb, n = _lamp_pt(u, v, side, h_bot)
                pt, _ = _lamp_pt(u, v, side, h_top)
                bot_v[r][c] = bm.verts.new(pb)
                top_v[r][c] = bm.verts.new(pt)
                nrm_g[r][c] = n

        if bevel_inset > 0.0 and rows >= 2 and cols >= 2:
            ctr_u = sum(uv_grid[r][c][0] for r in range(rows) for c in range(cols)) / (rows * cols)
            ctr_v = sum(uv_grid[r][c][1] for r in range(rows) for c in range(cols)) / (rows * cols)
            for r in range(rows):
                for c in range(cols):
                    if r in (0, rows - 1) or c in (0, cols - 1):
                        u, v = uv_grid[r][c]
                        u2 = u + (ctr_u - u) * bevel_inset
                        v2 = v + (ctr_v - v) * bevel_inset
                        pt2, _ = _lamp_pt(u2, v2, side, h_top)
                        top_v[r][c].co = pt2

        for r in range(rows - 1):
            for c in range(cols - 1):
                n_avg = (nrm_g[r][c] + nrm_g[r + 1][c] + nrm_g[r + 1][c + 1] + nrm_g[r][c + 1]).normalized()
                _add_quad(bm, top_v[r][c], top_v[r + 1][c], top_v[r + 1][c + 1], top_v[r][c + 1], n_avg, top_mat)

        if close_walls:
            ring_b, ring_t, ring_n = [], [], []
            for c in range(cols):
                ring_b.append(bot_v[0][c]); ring_t.append(top_v[0][c]); ring_n.append(nrm_g[0][c])
            for r in range(1, rows):
                ring_b.append(bot_v[r][cols - 1]); ring_t.append(top_v[r][cols - 1]); ring_n.append(nrm_g[r][cols - 1])
            for c in range(cols - 2, -1, -1):
                ring_b.append(bot_v[rows - 1][c]); ring_t.append(top_v[rows - 1][c]); ring_n.append(nrm_g[rows - 1][c])
            for r in range(rows - 2, 0, -1):
                ring_b.append(bot_v[r][0]); ring_t.append(top_v[r][0]); ring_n.append(nrm_g[r][0])
            ctr = sum((v.co for v in ring_t), Vector((0, 0, 0))) / len(ring_t)
            m = len(ring_t)
            for k in range(m):
                k2 = (k + 1) % m
                mid = (ring_t[k].co + ring_t[k2].co) * 0.5
                out_hint = (mid - ctr)
                out_hint -= ring_n[k] * out_hint.dot(ring_n[k])
                if out_hint.length < 1e-6:
                    out_hint = ring_n[k]
                _add_quad(bm, ring_t[k], ring_t[k2], ring_b[k2], ring_b[k], out_hint.normalized(), side_mat)

    def _uv_rect_grid(u0, u1, v0, v1, nu, nv):
        return [
            [(u0 + (u1 - u0) * r / nu, v0 + (v1 - v0) * c / nv) for c in range(nv + 1)]
            for r in range(nu + 1)
        ]

    def _add_chevron_bar(bm, u_ctr, v_ctr, hu, hv, v_outer_end, u_lower_end, side, h_bot, h_top, top_mat, side_mat):
        """Build one crisp 3D nested L/chevron light blade bending around the INNER-TOP corner (u=1, v=1)."""
        u_hi = u_ctr + hu
        u_lo = u_ctr - hu
        v_lo = v_ctr - hv
        v_hi = v_ctr + hv

        n_top = 4
        n_low = 4
        outer_uv = []
        inner_uv = []
        for k in range(n_top):
            t = k / n_top
            outer_uv.append((u_hi, v_outer_end + (v_hi - v_outer_end) * t))
            inner_uv.append((u_lo, v_outer_end + (v_lo - v_outer_end) * t))
        outer_uv.append((u_hi, v_hi))
        inner_uv.append((u_lo, v_lo))
        for k in range(1, n_low + 1):
            t = k / n_low
            outer_uv.append((u_hi + (u_lower_end - u_hi) * t, v_hi))
            inner_uv.append((u_lo + (u_lower_end - u_lo) * t, v_lo))

        n_pts = len(outer_uv)
        b_out, b_in, t_out, t_in, nrms = [], [], [], [], []
        for k in range(n_pts):
            ou, ov = outer_uv[k]
            iu, iv = inner_uv[k]
            cu, cv = 0.5 * (ou + iu), 0.5 * (ov + iv)
            pou, n = _lamp_pt(ou, ov, side, h_bot)
            piu, _ = _lamp_pt(iu, iv, side, h_bot)
            tou, _ = _lamp_pt(ou + (cu - ou) * 0.14, ov + (cv - ov) * 0.14, side, h_top)
            tiu, _ = _lamp_pt(iu + (cu - iu) * 0.14, iv + (cv - iv) * 0.14, side, h_top)
            b_out.append(bm.verts.new(pou))
            b_in.append(bm.verts.new(piu))
            t_out.append(bm.verts.new(tou))
            t_in.append(bm.verts.new(tiu))
            nrms.append(n)

        for k in range(n_pts - 1):
            n_avg = (nrms[k] + nrms[k + 1]).normalized()
            _add_quad(bm, t_out[k], t_out[k + 1], t_in[k + 1], t_in[k], n_avg, top_mat)
            out_dir = ((b_out[k].co + b_out[k + 1].co) - (b_in[k].co + b_in[k + 1].co)).normalized()
            _add_quad(bm, t_out[k], t_out[k + 1], b_out[k + 1], b_out[k], (out_dir + n_avg * 0.35).normalized(), side_mat)
            _add_quad(bm, t_in[k], t_in[k + 1], b_in[k + 1], b_in[k], (-out_dir + n_avg * 0.35).normalized(), side_mat)

        start_dir = (t_out[0].co - t_out[1].co).normalized()
        _add_quad(bm, t_out[0], t_in[0], b_in[0], b_out[0], start_dir, side_mat)
        end_dir = (t_out[-1].co - t_out[-2].co).normalized()
        _add_quad(bm, t_out[-1], t_in[-1], b_in[-1], b_out[-1], end_dir, side_mat)

    def _build_bezel_frame(bm, side):
        """Build the hollow 3D perimeter bezel with airtight hull skirt (-8 mm -> +11.5 mm) and recessed inner lip."""
        mu_lo, mu_hi = 0.022, 0.020
        mv_lo, mv_hi = 0.058, 0.058
        n_long, n_short = 10, 4

        def _perimeter(u0, u1, v0, v1):
            pts = []
            for k in range(n_short):
                pts.append((u0, v0 + (v1 - v0) * k / n_short))
            for k in range(n_long):
                pts.append((u0 + (u1 - u0) * k / n_long, v1))
            for k in range(n_short):
                pts.append((u1, v1 + (v0 - v1) * k / n_short))
            for k in range(n_long):
                pts.append((u1 + (u0 - u1) * k / n_long, v0))
            return pts

        outer_uv = _perimeter(0.0, 1.0, 0.0, 1.0)
        mid_uv = _perimeter(mu_lo * 0.45, 1.0 - mu_hi * 0.45, mv_lo * 0.45, 1.0 - mv_hi * 0.45)
        inner_uv = _perimeter(mu_lo, 1.0 - mu_hi, mv_lo, 1.0 - mv_hi)

        m = len(outer_uv)
        v_skirt, v_outer, v_lip, v_in_top, v_in_bot, nrms = [], [], [], [], [], []
        for k in range(m):
            ou, ov = outer_uv[k]
            mu_, mv_ = mid_uv[k]
            iu, iv = inner_uv[k]
            p_sk, n = _lamp_pt(ou, ov, side, -0.008)
            p_ou, _ = _lamp_pt(ou, ov, side, 0.0065)
            p_lp, _ = _lamp_pt(mu_, mv_, side, 0.0115)
            p_it, _ = _lamp_pt(iu, iv, side, 0.0110)
            p_ib, _ = _lamp_pt(iu, iv, side, 0.0035)
            v_skirt.append(bm.verts.new(p_sk))
            v_outer.append(bm.verts.new(p_ou))
            v_lip.append(bm.verts.new(p_lp))
            v_in_top.append(bm.verts.new(p_it))
            v_in_bot.append(bm.verts.new(p_ib))
            nrms.append(n)

        ctr = sum((v.co for v in v_lip), Vector((0, 0, 0))) / m
        for k in range(m):
            k2 = (k + 1) % m
            n_avg = (nrms[k] + nrms[k2]).normalized()
            mid_p = (v_lip[k].co + v_lip[k2].co) * 0.5
            out_dir = mid_p - ctr
            out_dir -= n_avg * out_dir.dot(n_avg)
            out_dir = out_dir.normalized() if out_dir.length > 1e-6 else n_avg
            _add_quad(bm, v_outer[k], v_outer[k2], v_skirt[k2], v_skirt[k], out_dir, 0)
            _add_quad(bm, v_lip[k], v_lip[k2], v_outer[k2], v_outer[k], (out_dir + n_avg).normalized(), 0)
            _add_quad(bm, v_lip[k], v_lip[k2], v_in_top[k2], v_in_top[k], n_avg, 0)
            _add_quad(bm, v_in_top[k], v_in_top[k2], v_in_bot[k2], v_in_bot[k], -out_dir, 0)

    def _build_gold_accent(bm, side):
        """Build the sleek tapered gold/trim brow swoosh aligned on the shared continuous inner line (`INS_IN`)."""
        n_u, n_v = 10, 1
        d0, d1 = 0.145, D_START + 0.006
        rows_b, rows_t, rows_n = [], [], []
        for r in range(n_u + 1):
            t = r / n_u
            d = d0 + (d1 - d0) * t
            w_t = t ** 0.78
            i_out = INS_IN - (0.010 + (INS_IN - INS_TIP_OUT - 0.010) * w_t)
            rb, rt, rn = [], [], []
            for c in range(n_v + 1):
                fv = c / n_v
                ins = i_out + (INS_IN - i_out) * fv
                p, n = _surface_pt_and_normal(d, ins, side)
                rb.append(bm.verts.new(p - n * 0.004))
                rt.append(bm.verts.new(p + n * 0.0035))
                rn.append(n)
            rows_b.append(rb); rows_t.append(rt); rows_n.append(rn)
        for r in range(n_u):
            for c in range(n_v):
                n_avg = (rows_n[r][c] + rows_n[r + 1][c] + rows_n[r + 1][c + 1] + rows_n[r][c + 1]).normalized()
                _add_quad(bm, rows_t[r][c], rows_t[r + 1][c], rows_t[r + 1][c + 1], rows_t[r][c + 1], n_avg, 0)
        for r in range(n_u):
            out_h = (rows_t[r][0].co - rows_t[r][n_v].co).normalized()
            _add_quad(bm, rows_t[r][0], rows_t[r + 1][0], rows_b[r + 1][0], rows_b[r][0], out_h, 0)
            _add_quad(bm, rows_t[r][n_v], rows_t[r + 1][n_v], rows_b[r + 1][n_v], rows_b[r][n_v], -out_h, 0)

    def _build_quarter_window(side, sfx):
        """Build the compact 4-sided swept-trapezoid quarter window aligned cleanly along `INS_IN` (`cont`)."""
        ms_lo, ms_hi = 0.032, 0.034
        mt_lo, mt_hi = 0.062, 0.062
        n_side, n_end = 7, 4

        def _qw_perim(s0, s1, t0, t1):
            pts = []
            # Bottom horizontal edge (s=s0, t: t0 -> t1)
            for k in range(n_end):
                pts.append((s0, t0 + (t1 - t0) * k / n_end))
            # Inner continuous line edge (t=t1, s: s0 -> s1)
            for k in range(n_side):
                pts.append((s0 + (s1 - s0) * k / n_side, t1))
            # Top raked edge (s=s1, t: t1 -> t0)
            for k in range(n_end):
                pts.append((s1, t1 + (t0 - t1) * k / n_end))
            # Outer-rear edge parallel to gold shoulder (t=t0, s: s1 -> s0)
            for k in range(n_side):
                pts.append((s1 + (s0 - s1) * k / n_side, t0))
            return pts

        outer_st = _qw_perim(0.0, 1.0, 0.0, 1.0)
        inner_st = _qw_perim(ms_lo, 1.0 - ms_hi, mt_lo, 1.0 - mt_hi)

        # 1) Rubber perimeter seal with watertight skirt down into hull + dark backing
        bm_s = bmesh.new()
        m = len(outer_st)
        v_sk, v_ou, v_in, v_ib, nrms = [], [], [], [], []
        for k in range(m):
            os_, ot = outer_st[k]
            is_, it = inner_st[k]
            psk, n = _qw_pt(os_, ot, side, -0.012)
            pou, _ = _qw_pt(os_, ot, side, 0.0105)
            pin, _ = _qw_pt(is_, it, side, 0.0100)
            pib, _ = _qw_pt(is_, it, side, 0.0035)
            v_sk.append(bm_s.verts.new(psk))
            v_ou.append(bm_s.verts.new(pou))
            v_in.append(bm_s.verts.new(pin))
            v_ib.append(bm_s.verts.new(pib))
            nrms.append(n)
        ctr = sum((v.co for v in v_ou), Vector((0, 0, 0))) / m
        for k in range(m):
            k2 = (k + 1) % m
            n_avg = (nrms[k] + nrms[k2]).normalized()
            mid_p = (v_ou[k].co + v_ou[k2].co) * 0.5
            out_dir = mid_p - ctr
            out_dir -= n_avg * out_dir.dot(n_avg)
            out_dir = out_dir.normalized() if out_dir.length > 1e-6 else n_avg
            _add_quad(bm_s, v_ou[k], v_ou[k2], v_sk[k2], v_sk[k], out_dir, 0)
            _add_quad(bm_s, v_ou[k], v_ou[k2], v_in[k2], v_in[k], n_avg, 0)
            _add_quad(bm_s, v_in[k], v_in[k2], v_ib[k2], v_ib[k], -out_dir, 0)
        bmesh.ops.remove_doubles(bm_s, verts=list(bm_s.verts), dist=1e-5)
        obj_s = create_mesh_object("d-cab-quarter-window-seal" + sfx, bm_s, [rubber_mat], col, recalc_normals=False)
        set_smooth_by_angle(obj_s.data, 35.0)

        # 2) Dark glossy triangular quarter glass (`quarterLightTint`)
        bm_g = bmesh.new()
        ns_g, nt_g = 5, 4
        g_verts = [[None] * (nt_g + 1) for _ in range(ns_g + 1)]
        g_nrms = [[None] * (nt_g + 1) for _ in range(ns_g + 1)]
        for r in range(ns_g + 1):
            s_val = ms_lo * 0.85 + (1.0 - ms_hi * 0.85 - ms_lo * 0.85) * r / ns_g
            for c in range(nt_g + 1):
                t_val = mt_lo * 0.85 + (1.0 - mt_hi * 0.85 - mt_lo * 0.85) * c / nt_g
                pg, n = _qw_pt(s_val, t_val, side, 0.0068)
                g_verts[r][c] = bm_g.verts.new(pg)
                g_nrms[r][c] = n
        for r in range(ns_g):
            for c in range(nt_g):
                n_avg = (g_nrms[r][c] + g_nrms[r + 1][c] + g_nrms[r + 1][c + 1] + g_nrms[r][c + 1]).normalized()
                _add_quad(bm_g, g_verts[r][c], g_verts[r + 1][c], g_verts[r + 1][c + 1], g_verts[r][c + 1], n_avg, 0)
        bmesh.ops.remove_doubles(bm_g, verts=list(bm_g.verts), dist=1e-5)
        obj_g = create_mesh_object("d-cab-quarter-window-glass" + sfx, bm_g, [tint_mat], col, recalc_normals=False)
        set_smooth_by_angle(obj_g.data, 45.0)

    def _rebuild_d_livery_for_quarter_windows():
        """Re-loft `d-cab-livery` cleanly so its two quarter-window openings sit strictly inside the new triangles.

        Preserves the exact continuous annulus + 2 pierced holes topology (Euler characteristic V - E + F = -2)
        required by check-walkthrough.mjs while seamlessly covering any unused portion of the legacy shell cutout.
        """
        liv_obj = bpy.data.objects.get("d-cab-livery")
        if liv_obj is None:
            return
        inv_liv = liv_obj.matrix_world.inverted()
        # Courses spanning inset 0.0 -> 0.33, with interior hole strictly in (0.176, 0.246) x d in [2.30, 2.66].
        courses = [0.0, 0.035, 0.070, 0.105, 0.140, 0.176, 0.211, 0.246, 0.274, 0.302, 0.330]
        start_a = _angle_at(2.30)
        end_a = _angle_at(2.66)

        def _ring_pts(inset):
            row = []
            for j in range(128):
                k = min(j, 128 - j)
                if k <= 28:
                    a = start_a * k / 28
                elif k <= 40:
                    a = start_a + (end_a - start_a) * (k - 28) / 12
                else:
                    a = end_a + (math.pi - end_a) * (k - 40) / 24
                if 0.176 < inset < 0.246 and 28 < k < 40:
                    row.append(None)
                    continue
                side_j = 1 if j <= 64 else -1
                # Map angle back to arc distance for _raw_shell_pt
                frac_a = a / math.pi * arc_n
                idx_a = min(arc_n - 1, max(0, int(frac_a)))
                d_val = arc[idx_a] + (arc[idx_a + 1] - arc[idx_a]) * (frac_a - idx_a)
                p = _raw_shell_pt(d_val, inset, side_j)
                row.append(inv_liv @ p)
            return row

        bm_l = bmesh.new()
        prev = None
        for inset in courses:
            pts = _ring_pts(inset)
            row = [bm_l.verts.new(p) if p is not None else None for p in pts]
            if prev is not None:
                for j in range(128):
                    j2 = (j + 1) % 128
                    quad = (prev[j], prev[j2], row[j2], row[j])
                    if all(quad):
                        v0, v1, v2, v3 = quad
                        fn = (v1.co - v0.co).cross(v3.co - v0.co)
                        if fn.z < 0.0:
                            quad = (v0, v3, v2, v1)
                        try:
                            bm_l.faces.new(quad)
                        except ValueError:
                            pass
            prev = row
        bmesh.ops.remove_doubles(bm_l, verts=list(bm_l.verts), dist=1e-5)
        bm_l.to_mesh(liv_obj.data)
        bm_l.free()
        set_smooth_by_angle(liv_obj.data, 45.0)

    # Rebuild d-cab-livery first so its paint matches the new compact triangular quarter windows.
    _rebuild_d_livery_for_quarter_windows()

    for idx, side in enumerate((-1, 1)):
        sfx = "" if idx == 0 else ".001"

        # 0. Compact triangular quarter window aligned on `INS_IN` (`cont`)
        _build_quarter_window(side, sfx)

        # 1. Sleek tapered gold accent swoosh (`d-cab-accent-band`)
        bm_acc = bmesh.new()
        _build_gold_accent(bm_acc, side)
        bmesh.ops.remove_doubles(bm_acc, verts=list(bm_acc.verts), dist=1e-5)
        obj_acc = create_mesh_object("d-cab-accent-band" + sfx, bm_acc, [trim_mat], col, recalc_normals=False)
        set_smooth_by_angle(obj_acc.data, 45.0)

        # 2. Outer 3D bezel housing (`d-cab-lamp-housing`, city-tintable "lamp" slot)
        bm_bez = bmesh.new()
        _build_bezel_frame(bm_bez, side)
        bmesh.ops.remove_doubles(bm_bez, verts=list(bm_bez.verts), dist=1e-5)
        obj_bez = create_mesh_object("d-cab-lamp-housing" + sfx, bm_bez, [rubber_mat], col, recalc_normals=False)
        set_smooth_by_angle(obj_bez.data, 35.0)

        # 3. Recessed dark optical cavity + single angled compartment divider (`d-cab-lamp-insert`).
        #    Lean 6x2 floor seals behind both bays without blue paint leaks; no black strips inside the lower light bay.
        bm_ins = bmesh.new()
        _add_prism_patch(bm_ins, _uv_rect_grid(0.018, 0.982, 0.048, 0.952, 6, 2), side,
                         h_bot=0.0020, h_top=0.0042, top_mat=0, side_mat=0, close_walls=False)
        _add_prism_patch(bm_ins, _uv_rect_grid(0.492, 0.522, 0.052, 0.948, 1, 4), side,
                         h_bot=0.0040, h_top=0.0098, top_mat=0, side_mat=0, close_walls=True)
        bmesh.ops.remove_doubles(bm_ins, verts=list(bm_ins.verts), dist=1e-5)
        obj_ins = create_mesh_object("d-cab-lamp-insert" + sfx, bm_ins, [dark_mat], col, recalc_normals=False)
        set_smooth_by_angle(obj_ins.data, 35.0)

        # 4. Continuous faceted chrome reflector surround around the lower headlight + chrome divider rib
        bm_ref = bmesh.new()
        # Sleek chrome highlight bar crowning the compartment divider
        _add_prism_patch(bm_ref, _uv_rect_grid(0.500, 0.514, 0.075, 0.925, 1, 4), side,
                         h_bot=0.0095, h_top=0.0110, top_mat=0, side_mat=0, close_walls=True)
        # Continuous angled chrome reflector bowl framing the entire lower white light bay (no cross-strips)
        u0, u1, v0, v1 = 0.032, 0.484, 0.072, 0.922
        du_m, dv_m = 0.022, 0.078
        outer_ring = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
        inner_ring = [(u0 + du_m, v0 + dv_m), (u1 - du_m, v0 + dv_m), (u1 - du_m, v1 - dv_m), (u0 + du_m, v1 - dv_m)]
        o_verts, i_verts, ns = [], [], []
        for edge_i in range(4):
            a_o, b_o = outer_ring[edge_i], outer_ring[(edge_i + 1) % 4]
            a_i, b_i = inner_ring[edge_i], inner_ring[(edge_i + 1) % 4]
            segs = 6 if edge_i in (0, 2) else 2
            for s_i in range(segs):
                t = s_i / segs
                uo = a_o[0] + (b_o[0] - a_o[0]) * t
                vo = a_o[1] + (b_o[1] - a_o[1]) * t
                ui = a_i[0] + (b_i[0] - a_i[0]) * t
                vi = a_i[1] + (b_i[1] - a_i[1]) * t
                po, n = _lamp_pt(uo, vo, side, 0.0098)
                pi_, _ = _lamp_pt(ui, vi, side, 0.0052)
                o_verts.append(bm_ref.verts.new(po))
                i_verts.append(bm_ref.verts.new(pi_))
                ns.append(n)
        m_r = len(o_verts)
        for k in range(m_r):
            k2 = (k + 1) % m_r
            n_avg = (ns[k] + ns[k2]).normalized()
            _add_quad(bm_ref, o_verts[k], o_verts[k2], i_verts[k2], i_verts[k], n_avg, 0)
        bmesh.ops.remove_doubles(bm_ref, verts=list(bm_ref.verts), dist=1e-5)
        obj_ref = create_mesh_object("d-cab-lamp-reflectors" + sfx, bm_ref, [steel_mat], col, recalc_normals=False)
        set_smooth_by_angle(obj_ref.data, 30.0)

        # 5. Single continuous lower LED headlight lens (`d-headlight` white on lead / unlit dark optic on trail)
        bm_led = bmesh.new()
        _add_prism_patch(
            bm_led,
            _uv_rect_grid(u0 + du_m * 0.85, u1 - du_m * 0.85, v0 + dv_m * 0.85, v1 - dv_m * 0.85, 7, 2),
            side,
            h_bot=0.0054, h_top=0.0104, top_mat=0, side_mat=0, close_walls=True, bevel_inset=0.06,
        )
        bmesh.ops.remove_doubles(bm_led, verts=list(bm_led.verts), dist=1e-5)
        led_name = ("d-headlight" if head else "d-cab-lower-projector-unlit") + sfx
        led_mat = head_mat if (head and head_mat is not None) else tint_mat
        obj_led = create_mesh_object(led_name, bm_led, [led_mat], col, recalc_normals=False)
        set_smooth_by_angle(obj_led.data, 35.0)

        # 6. Upper-outer 2 nested 3D chevron LED light blades + 1 solid filled inner luminous block
        #    (bending around the INNER-TOP corner, direction-aware: WHITE `headlight` on lead, RED `taillight` on trail).
        bm_chv = bmesh.new()
        chevron_specs = (
            # (u_ctr, v_ctr, hu, hv, v_outer_end, u_lower_end)
            (0.922, 0.870, 0.027, 0.054, 0.088, 0.542),
            (0.808, 0.665, 0.027, 0.054, 0.088, 0.542),
        )
        for u_c, v_c, hu, hv, v_out_e, u_lo_e in chevron_specs:
            _add_chevron_bar(
                bm_chv, u_c, v_c, hu, hv, v_out_e, u_lo_e, side,
                h_bot=0.0044, h_top=0.0112,
                top_mat=0, side_mat=0,
            )
        # Solid filled inner luminous block occupying the entire pocket inside the 2nd chevron
        # with the exact same uniform dark groove spacing (du=0.060, dv=0.097) as between bars 1 & 2.
        _add_prism_patch(
            bm_chv,
            _uv_rect_grid(0.542, 0.721, 0.088, 0.514, 3, 3),
            side,
            h_bot=0.0044, h_top=0.0112, top_mat=0, side_mat=0, close_walls=True, bevel_inset=0.06,
        )
        bmesh.ops.remove_doubles(bm_chv, verts=list(bm_chv.verts), dist=1e-5)
        chv_name = ("d-cab-lamp-chevron" if head else "d-taillight-chevron") + sfx
        chv_mat = head_mat if (head and head_mat is not None) else tail_mat
        obj_chv = create_mesh_object(chv_name, bm_chv, [chv_mat], col, recalc_normals=False)
        set_smooth_by_angle(obj_chv.data, 30.0)

def soften_underframe(obj, radius):
    """Imported plates have split triangle corners. Weld before cutting the perimeter."""
    if obj.get("metro_edge_radius"):
        return
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=.00001)
    bmesh.ops.dissolve_limit(bm, angle_limit=.001, verts=list(bm.verts), edges=list(bm.edges))
    edges = [e for e in bm.edges if e.is_manifold and e.calc_face_angle() > .35]
    bmesh.ops.bevel(bm, geom=edges, offset=radius, segments=2, affect="EDGES", clamp_overlap=True)
    bm.to_mesh(obj.data)
    bm.free()
    set_smooth_by_angle(obj.data, 32)
    obj["metro_edge_radius"] = radius


def harness(bm, points, radius, material, round_bends=False, segs=16):
    """Continuous jacket through control stations with no exposed segment caps."""
    pts = list(map(Vector, points))
    # Round the changes of direction while retaining both socket locations.
    if round_bends:
        pts = [pts[0]] + [a.lerp(b,t) for a,b in zip(pts,pts[1:]) for t in (.25,.75)] + [pts[-1]]
    normal = Vector((0, 0, 1))
    prev = None
    for i, p in enumerate(pts):
        axis = (pts[min(i+1,len(pts)-1)] - pts[max(i-1,0)]).normalized()
        if abs(axis.dot(normal)) > 0.98:
            normal = Vector((1, 0, 0))
        tangent = axis.cross(normal).normalized()
        normal = tangent.cross(axis).normalized()
        row = [bm.verts.new(p + radius*(math.cos(a)*normal + math.sin(a)*tangent))
               for a in (math.tau*j/segs for j in range(segs))]
        if prev:
            add_bridged_rings(bm, prev, row, material)
        else:
            bm.faces.new(row[::-1]).material_index = material
        prev = row
    bm.faces.new(prev).material_index = material


def _rebuild_axis_cylinder(obj, axis_idx, steps=36, chamfer=0.0):
    """Replace a low-segment world-axis-aligned cylinder mesh with a true smooth circle."""
    if obj.get("metro_circle_v2"):
        return
    lo, hi = world_bounds([obj])
    cx, cy, cz = (lo[0]+hi[0])/2, (lo[1]+hi[1])/2, (lo[2]+hi[2])/2
    sx, sy, sz = hi[0]-lo[0], hi[1]-lo[1], hi[2]-lo[2]
    dims = [sx, sy, sz]
    length = dims[axis_idx]
    other = [dims[i] for i in range(3) if i != axis_idx]
    rad = sum(other) / 4.0
    if length < 1e-4 or rad < 1e-4:
        return
    bm = bmesh.new()
    axis_vec = [0.0, 0.0, 0.0]
    axis_vec[axis_idx] = 1.0
    origin = [cx, cy, cz]
    origin[axis_idx] = (lo[axis_idx])
    ch = min(chamfer, length * 0.22, rad * 0.18) if chamfer > 0 else 0.0
    if ch > 1e-4:
        profile = [
            (0.0, rad - ch), (ch, rad),
            (length - ch, rad), (length, rad - ch),
        ]
    else:
        profile = [(0.0, rad), (length, rad)]
    turned_part(bm, tuple(origin), tuple(axis_vec), profile, 0, steps)
    _replace_world_mesh(obj, bm, recalc_normals=True)
    set_smooth_by_angle(obj.data, 35.0)
    obj["metro_circle_v2"] = True


def _fit_tank_hangers(parts):
    """Seat underframe-tank-hanger posts 10 mm into the underside of underframe-equipment-rail,
    inset 5 mm clear of both rail Y faces so they never z-fight (even under TrainSection shear)."""
    rails = [o for o in parts if o.type == "MESH" and o.name.startswith("underframe-equipment-rail")]
    if not rails:
        return 0
    rail_info = []
    for r in rails:
        rlo, rhi = world_bounds([r])
        rail_info.append(((rlo[1] + rhi[1]) / 2.0, rhi[1] - rlo[1], rlo[2]))
    updated = 0
    for obj in parts:
        if obj.type != "MESH" or not obj.name.startswith("underframe-tank-hanger"):
            continue
        lo, hi = world_bounds([obj])
        cx, cy = (lo[0] + hi[0]) / 2.0, (lo[1] + hi[1]) / 2.0
        wx = hi[0] - lo[0]
        ry, rwy, rz0 = min(rail_info, key=lambda ri: abs(cy - ri[0]))
        z0 = lo[2]
        z1 = rz0 + 0.010
        wy = max(0.02, rwy - 0.010)
        bm = bmesh.new()
        add_box_to_bm(bm, (cx, ry, (z0 + z1) / 2.0), (wx, wy, z1 - z0), 0, bevel=0.005)
        _replace_world_mesh(obj, bm, recalc_normals=True)
        set_smooth_by_angle(obj.data, 32.0)
        obj["metro_edge_radius"] = 0.005
        updated += 1
    return updated


def _strip_floating_jacking_pads():
    """Remove the 4 floating solebar jacking point pads (dark + yellow boxes) from metro-underframe-piping
    in-place, preserving prior hidden-face culling on the remaining piping geometry."""
    obj = bpy.data.objects.get("metro-underframe-piping")
    if not obj or obj.type != "MESH":
        return 0
    rails = [o for o in bpy.data.objects if o.type == "MESH" and o.name.startswith("underframe-equipment-rail")]
    if not rails:
        return 0
    r_lo, r_hi = world_bounds(rails)
    pad_xs = (r_lo[0] + 0.12 - 0.28, r_hi[0] - 0.12 + 0.28)
    rail_ys = [(world_bounds([r])[0][1] + world_bounds([r])[1][1]) / 2.0 for r in rails]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    mw = obj.matrix_world
    visited = set()
    to_delete = []
    removed_islands = 0
    for v in bm.verts:
        if v in visited:
            continue
        comp = []
        stack = [v]
        visited.add(v)
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for e in cur.link_edges:
                ov = e.other_vert(cur)
                if ov not in visited:
                    visited.add(ov)
                    stack.append(ov)
        pts = [mw @ cv.co for cv in comp]
        cx = (min(p.x for p in pts) + max(p.x for p in pts)) / 2.0
        cy = (min(p.y for p in pts) + max(p.y for p in pts)) / 2.0
        cz = (min(p.z for p in pts) + max(p.z for p in pts)) / 2.0
        near_x = any(abs(cx - jx) < 0.05 for jx in pad_xs)
        near_y = any(abs(cy - (ry + (1 if ry > 0 else -1) * 0.225)) < 0.06 for ry in rail_ys)
        near_z = abs(cz - 0.445) < 0.03
        if near_x and near_y and near_z:
            to_delete.extend(comp)
            removed_islands += 1
    if to_delete:
        bmesh.ops.delete(bm, geom=to_delete, context="VERTS")
        # Drop cabSafetyYellow material slot if no surviving faces use it
        yellow_idx = next((i for i, m in enumerate(obj.data.materials) if m and m.name == "cabSafetyYellow"), None)
        if yellow_idx is not None and not any(f.material_index == yellow_idx for f in bm.faces):
            for f in bm.faces:
                if f.material_index > yellow_idx:
                    f.material_index -= 1
            bm.to_mesh(obj.data)
            obj.data.materials.pop(index=yellow_idx)
        else:
            bm.to_mesh(obj.data)
        obj.data.update()
    bm.free()
    return removed_islands


def _rebuild_air_reservoir_and_straps(parts):
    """Rebuild underframe air reservoir as a 48-seg domed vessel with contoured circular straps."""
    reservoirs = [o for o in parts if o.type == "MESH" and o.name.startswith("underframe-air-reservoir")]
    if not reservoirs:
        return
    res_info = []
    for obj in reservoirs:
        lo, hi = world_bounds([obj])
        cx, cy, cz = (lo[0]+hi[0])/2, (lo[1]+hi[1])/2, (lo[2]+hi[2])/2
        length = hi[0] - lo[0]
        rad = ((hi[1] - lo[1]) + (hi[2] - lo[2])) / 4.0
        res_info.append((lo[0], hi[0], cy, cz, rad))
        if obj.get("metro_circle_v2"):
            continue
        dome = min(rad * 0.52, length * 0.16)
        bm = bmesh.new()
        profile = []
        # Smooth ellipsoidal dished left end cap
        for i in range(1, 10):
            ang = (math.pi * 0.5) * (i / 10.0)
            profile.append((dome * (1.0 - math.cos(ang)), rad * math.sin(ang)))
        # Left girth weld seam bead
        profile.extend([
            (dome, rad), (dome + 0.004, rad + 0.003), (dome + 0.012, rad + 0.003), (dome + 0.016, rad),
            (length - dome - 0.016, rad), (length - dome - 0.012, rad + 0.003),
            (length - dome - 0.004, rad + 0.003), (length - dome, rad),
        ])
        # Smooth ellipsoidal dished right end cap
        for i in range(1, 10):
            ang = (math.pi * 0.5) * (1.0 - i / 10.0)
            profile.append((length - dome + dome * math.cos(ang), rad * math.sin(ang)))
        turned_part(bm, (lo[0], cy, cz), (1, 0, 0), profile, 0, steps=48)
        _replace_world_mesh(obj, bm, recalc_normals=True)
        set_smooth_by_angle(obj.data, 45.0)
        obj["metro_circle_v2"] = True

    # Rebuild clunky flat square underframe-tank-strap boxes into 48-seg circular steel saddle bands.
    for obj in parts:
        if obj.type != "MESH" or not obj.name.startswith("underframe-tank-strap") or obj.get("metro_circle_v2"):
            continue
        lo, hi = world_bounds([obj])
        sx = (lo[0] + hi[0]) / 2.0
        # Match owning reservoir
        match = min(res_info, key=lambda r: abs(sx - (r[0] + r[1]) / 2.0))
        _, _, cy, cz, rad = match
        band_w = max(0.036, hi[0] - lo[0])
        x0, x1 = sx - band_w / 2.0, sx + band_w / 2.0
        r_in = rad + 0.001
        r_out = rad + 0.015
        segs = 48
        bm = bmesh.new()
        r0_in = [bm.verts.new((x0, cy + r_in * math.cos(a), cz + r_in * math.sin(a)))
                 for a in (math.tau * i / segs for i in range(segs))]
        r1_in = [bm.verts.new((x1, cy + r_in * math.cos(a), cz + r_in * math.sin(a)))
                 for a in (math.tau * i / segs for i in range(segs))]
        r0_out = [bm.verts.new((x0, cy + r_out * math.cos(a), cz + r_out * math.sin(a)))
                  for a in (math.tau * i / segs for i in range(segs))]
        r1_out = [bm.verts.new((x1, cy + r_out * math.cos(a), cz + r_out * math.sin(a)))
                  for a in (math.tau * i / segs for i in range(segs))]
        add_bridged_rings(bm, r0_out, r1_out, 0)
        add_bridged_rings(bm, r1_in, r0_in, 0)
        add_bridged_rings(bm, r0_in, r0_out, 0)
        add_bridged_rings(bm, r1_out, r1_in, 0)
        # Top mounting cradle saddle meeting the vertical tank hanger + bottom tension lug
        add_box_to_bm(bm, (sx, cy, cz + rad + 0.024), (band_w * 1.15, 0.115, 0.032), 0, bevel=0.004)
        add_box_to_bm(bm, (sx, cy, cz - rad - 0.018), (band_w * 0.92, 0.056, 0.026), 0, bevel=0.003)
        _replace_world_mesh(obj, bm, recalc_normals=True)
        set_smooth_by_angle(obj.data, 40.0)
        obj["metro_circle_v2"] = True

    _fit_tank_hangers(parts)


def smooth_underframe_circles(parts, stock):
    """Upgrade low-segment underframe, bogie & coupler cylinders to true smooth circles."""
    if stock != "D":
        _rebuild_air_reservoir_and_straps(parts)
    for obj in parts:
        if obj.type != "MESH" or obj.get("metro_circle_v2"):
            continue
        name = obj.name
        if name.startswith("underframe-cable-conduit"):
            _rebuild_axis_cylinder(obj, 0, steps=32)
        elif name.startswith("bogie-bearing-cap"):
            _rebuild_axis_cylinder(obj, 1, steps=40, chamfer=0.004)
        elif name.startswith("bogie-bearing-centre"):
            _rebuild_axis_cylinder(obj, 1, steps=36, chamfer=0.003)
        elif name.startswith("bogie-brake-disc"):
            _rebuild_axis_cylinder(obj, 1, steps=48, chamfer=0.002)
        elif name.startswith("bogie-axle") and not name.startswith("bogie-axle-box"):
            _rebuild_axis_cylinder(obj, 1, steps=36)
        elif name.startswith("bogie-traction-motor"):
            _rebuild_axis_cylinder(obj, 1, steps=36, chamfer=0.006)
        elif name.startswith("bogie-trailing-arm-pivot"):
            _rebuild_axis_cylinder(obj, 1, steps=36, chamfer=0.003)
        elif name.startswith("bogie-wheel-face-bolt"):
            _rebuild_axis_cylinder(obj, 1, steps=24, chamfer=0.002)
        elif name.startswith(("bogie-spring-seat", "bogie-air-spring-top-plate")) and "bracket" not in name:
            _rebuild_axis_cylinder(obj, 2, steps=36, chamfer=0.003)
        elif name.startswith("bogie-brake-pipe"):
            _rebuild_axis_cylinder(obj, 0, steps=28)
        elif name.startswith("bogie-motor-coupling"):
            _rebuild_axis_cylinder(obj, 0, steps=32, chamfer=0.003)
        elif name.startswith(("bogie-damper-body", "bogie-damper-rod")):
            # Angled dampers: keep exact tilt by subdividing/smoothing cleanly along local cylinder axis.
            if len(obj.data.polygons) < 120:
                mod = obj.modifiers.new(name="SmoothCircle", type="SUBSURF")
                mod.levels = 1
                mod.render_levels = 1
                bm = bmesh.new()
                deps = bpy.context.evaluated_depsgraph_get()
                bm.from_object(obj, deps)
                obj.modifiers.remove(mod)
                bm.to_mesh(obj.data)
                bm.free()
                set_smooth_by_angle(obj.data, 45.0)
                obj["metro_circle_v2"] = True
        elif name.startswith("Mesh_") and len(obj.data.vertices) == 98 and len(obj.data.polygons) == 48:
            # 16-sided Scharfenberg front coupler centering cone -> smooth 36-segment machined cone.
            lo, hi = world_bounds([obj])
            if 0.15 < (hi[0] - lo[0]) < 0.25 and 0.18 < (hi[1] - lo[1]) < 0.26 and max(abs(lo[0]), abs(hi[0])) > 8.0:
                sign = 1 if (lo[0] + hi[0]) > 0 else -1
                cy, cz = (lo[1] + hi[1]) / 2.0, (lo[2] + hi[2]) / 2.0
                r_base = ((hi[1] - lo[1]) + (hi[2] - lo[2])) / 4.0
                L = hi[0] - lo[0]
                x_base = lo[0] if sign > 0 else hi[0]
                bm = bmesh.new()
                turned_part(bm, (x_base, cy, cz), (sign, 0, 0),
                            [(0.0, r_base), (L * 0.14, r_base), (L * 0.88, r_base * 0.26), (L, 0.008)],
                            0, steps=36)
                _replace_world_mesh(obj, bm, recalc_normals=True)
                set_smooth_by_angle(obj.data, 45.0)
                obj["metro_circle_v2"] = True


def frame_hardware(parts, metals, mats, soften=True):
    bm = bmesh.new()
    steel, dark, black, silver, red = range(5)
    for obj in parts:
        if soften and obj.name.startswith(("bogie-axle-box", "bogie-upper-cheek-frame", "bogie-upper-frame-flange",
                                           "bogie-upper-frame-axle-bracket", "bogie-upper-frame-inspection-cover",
                                           "underframe-inverter", "underframe-battery-cabinet", "underframe-access-lid")):
            soften_underframe(obj, .004 if "cover" in obj.name or "lid" in obj.name else .012)
        if obj.name.startswith("bogie-brake-caliper"):
            # Machined 32-segment pneumatic brake cylinder actuator + pushrod boot on each caliper.
            lo, hi = world_bounds([obj])
            cx, cy, cz = (lo[0]+hi[0])/2, (lo[1]+hi[1])/2, (lo[2]+hi[2])/2
            s = 1 if cy > 0 else -1
            turned_part(bm, (cx, cy - s * 0.015, cz + 0.045), (0, s, 0),
                        [(0.0, 0.056), (0.014, 0.062), (0.095, 0.062),
                         (0.105, 0.044), (0.125, 0.044), (0.132, 0.024)], dark, 32)
            turned_part(bm, (cx, cy + s * 0.117, cz + 0.045), (0, s, 0),
                        [(0.0, 0.018), (0.014, 0.018)], silver, 24)
            add_box_to_bm(bm, (cx, cy + s * 0.025, cz - 0.018), (0.145, 0.082, 0.032), steel, bevel=0.004)
            continue
        if not obj.name.startswith("bogie-upper-cheek-frame"):
            continue
        lo, hi = world_bounds([obj])
        x = (lo[0]+hi[0])/2
        s = 1 if lo[1] > 0 else -1

        def pt(u, depth, z):
            return (x+u, s*depth, z)

        def stud(u, depth, z, r):
            turned_part(bm, pt(u,depth,z), (0,s,0), [(-.003,r*1.35),(.006,r*1.35)], dark, 24)
            turned_part(bm, pt(u,depth,z), (0,s,0), [(.005,r),(.018,r),(.021,r*.82)], silver, 6)

        # Lateral bump-stop rubber snubber + bolted housing at bogie centreline.
        turned_part(bm, pt(0.0, 1.080, 0.085), (0, s, 0),
                    [(0.0, 0.048), (0.016, 0.048), (0.020, 0.036), (0.054, 0.036), (0.060, 0.028)],
                    black, 32)

        for sign in (-1,1):
            axle = sign*.72
            for i in range(6):
                a = math.tau*i/6
                stud(axle+.112*math.cos(a), 1.0925, -.27+.112*math.sin(a), .014)
            for dx in (-.113,.113):
                for z in (.075,.235):
                    stud(sign*.4+dx, 1.1025, z, .012)
            # Outboard hydraulic damper with two clevis eyes and a non-overlapping painted band.
            # Split the dark cylinder cleanly below/above the red band (z=0.181..0.203) so the red band
            # can never interpenetrate the dark body under High-tier simplification or Draco quantization.
            u = sign*.207
            turned_part(bm, pt(u,1.146,-.119), (0,0,1),
                        [(0,.036),(.03,.046),(.052,.046),(.06,.023),(.196,.023)], steel, 32)
            turned_part(bm, pt(u,1.146,.055), (0,0,1),
                        [(0,.037),(.014,.053),(.126,.053)], dark, 36)
            turned_part(bm, pt(u,1.146,.181), (0,0,1),
                        [(0,.0535),(.022,.0535)], red, 36)
            turned_part(bm, pt(u,1.146,.203), (0,0,1),
                        [(0,.053),(.050,.053),(.065,.042),(.087,.042)], dark, 36)
            for z in (-.112,.295):
                turned_part(bm, pt(u,1.015,z), (0,s,0), [(0,.043),(.167,.043)], dark, 32)
                stud(u,1.182,z,.024)
            for dx in (-.072,.072):
                stud(dx,1.08,.07 if sign<0 else .206,.019)
            # Wheel-flange lubricator / sand-pipe nozzle tucked inboard of axlebox.
            harness(bm, [pt(sign * 0.98, 0.90, 0.04), pt(sign * 1.04, 0.84, -0.18),
                         pt(sign * 1.02, 0.78, -0.44)], 0.011, steel, round_bends=True, segs=16)
            # Axle pickup cable, clipped to the frame above the primary spring.
            harness(bm, [pt(sign*a,d,h) for a,d,h in (
                (.72,1.099,-.27),(.72,1.16,-.27),(.77,1.185,-.29),(.90,1.19,-.32),
                (1.012,1.182,-.289),(1.066,1.17,-.19),(1.063,1.15,-.025),
                (1.01,1.135,.084),(.93,1.132,.123),(.74,1.136,.14),(.64,1.13,.17),
                (.60,1.114,.235),(.60,1.07,.26))], .013, black, round_bends=True, segs=16)
            for a,h in ((1.045,.039),(.75,.14)):
                add_box_to_bm(bm,pt(sign*a,1.113,h),(.044,.08,.054),silver)
                stud(sign*a,1.153,h,.011)
    create_mesh_object("metro-bogie-hardware", bm, metals+[mats["cabBreakerRed"]],
                       ensure_collection("BogiesUnderframe"), lod_min="high")


def d_undertray(parts, metals):
    """Segmented belly pan, bogie openings and a hull-conforming tapered pilot below the D cab."""
    from mathutils.bvhtree import BVHTree
    col = ensure_collection("BogiesUnderframe")
    shell, detail = bmesh.new(), bmesh.new()
    steel, dark, black, silver = range(4)
    from remodel_undercarriage import D_BOGIE_OPENING_HALF, canonical_bogie_centres
    scene = bpy.context.scene
    kind = str(scene.get("metro_train_kind", "mid"))
    lamp = str(scene.get("metro_train_lamp", "")) or None
    bogies = canonical_bogie_centres("D", kind, lamp)
    left = bogies[0] + D_BOGIE_OPENING_HALF
    right = bogies[1] - D_BOGIE_OPENING_HALF
    # Keep the stock equipment editable but omit concealed meshes from every export.
    for obj in parts:
        if obj.name.startswith("underframe-"):
            obj.hide_render = obj.hide_viewport = True

    cab_shell = bpy.data.objects.get("d-cab-shell")
    cab_tree = None
    if cab_shell is not None:
        cab_tree = BVHTree.FromPolygons(
            [cab_shell.matrix_world @ v.co for v in cab_shell.data.vertices],
            [p.vertices[:] for p in cab_shell.data.polygons],
        )

    def section(x, width, bottom, inset=0, top=0.482):
        # Rolled shoulders meet a broad, nearly flat underside.
        sh_top = min(top - 0.036, max(0.305, top - 0.045))
        profile = [(width-.008, top), (width, sh_top), (width, min(0.305, sh_top - 0.02))]
        z_curve_top = profile[-1][1]
        for i in range(1,9):
            a = math.pi*i/16
            profile.append((width*(.72+.28*math.cos(a)), z_curve_top+(bottom-z_curve_top)*math.sin(a)))
        return [shell.verts.new((x, s*(y-inset), z+inset)) for s, seq in
                ((1,profile),(-1,reversed(profile))) for y,z in seq]

    def loft(stations):
        prev = None
        for station in stations:
            row = section(*station)
            if prev:
                add_bridged_rings(shell, prev, row, dark)
            else:
                shell.faces.new(row[::-1]).material_index = dark
            prev = row
        shell.faces.new(prev).material_index = dark

    def nose_hull_contact(x_world, width_low, z_bot):
        """Sample the dropped d-cab-shell so the slim dark chin spoiler hugs the white nose with zero gap."""
        if cab_tree is None:
            return (width_low, 0.25, 0.30)
        hit_c = cab_tree.ray_cast((x_world, 0.0, -1.0), (0.0, 0.0, 1.0), 3.0)[0]
        z_center = hit_c.z if hit_c else 0.0
        # Find the tight hull contact slightly above z_center so the dark fairing rises cleanly
        # into the curved white nose without ever rising high up the cheek.
        z_seam = max(z_center + 0.040, z_bot + 0.08)
        y_seam = width_low
        for dz in (0.04, 0.07, 0.10, 0.14, 0.18):
            zt = z_center + dz
            h = cab_tree.ray_cast((x_world, 2.0, zt), (0.0, -1.0, 0.0), 2.0)[0]
            if h is not None and h.y > 0.05:
                y_seam = min(width_low, h.y - 0.008)
                z_seam = zt
                if h.y >= width_low - 0.025:
                    break
        # Tuck top crest cleanly inside the white nose belly so zero daylight passes from any angle.
        return (max(0.05, y_seam), z_seam, max(z_seam + 0.040, z_center + 0.070))

    def loft_cab_pilot(end_sign):
        """Sleek, slim dark aerodynamic chin spoiler dropping along the white Type D nose to x = 9.82 m."""
        # At the bogie (x=6.18) the skirt meets the tall undertray (-0.38..+0.45); forward of x=6.5 it
        # follows the lowered white nose down into a slim ~18 cm aerodynamic snowplow lip.
        raw = [
            (6.18, 1.320, -0.380),
            (6.48, 1.210, -0.378),
            (6.75, 1.150, -0.375),
            (7.15, 1.100, -0.372),
            (7.55, 1.050, -0.368),
            (7.95, 0.985, -0.362),
            (8.35, 0.900, -0.354),
            (8.75, 0.790, -0.342),
            (9.10, 0.665, -0.328),
            (9.40, 0.525, -0.308),
            (9.62, 0.365, -0.278),
            (9.75, 0.220, -0.235),
            (9.82, 0.100, -0.175),
        ]
        prev = None
        for x_abs, w_low, z_bot in raw:
            xw = end_sign * x_abs
            y_top, z_seam, z_crest = nose_hull_contact(xw, w_low, z_bot)
            w_side = min(w_low, y_top + 0.010 if x_abs > 6.5 else w_low)
            z_bot_clamped = min(z_bot, z_seam - 0.025)
            z_sh = z_bot_clamped + (z_seam - z_bot_clamped) * 0.58
            prof = [
                (max(0.015, y_top * 0.65), z_crest),
                (y_top, z_seam),
                (w_side, z_sh),
            ]
            for i in range(1, 9):
                a = math.pi * i / 16.0
                prof.append((w_side * (0.76 + 0.24 * math.cos(a)),
                             z_sh + (z_bot_clamped - z_sh) * math.sin(a)))
            ring = [shell.verts.new((xw, s * y, z)) for s, seq in
                    ((1, prof), (-1, reversed(prof))) for y, z in seq]
            if prev:
                add_bridged_rings(shell, prev, ring, dark)
            else:
                shell.faces.new(ring[::-1]).material_index = dark
            prev = ring
        shell.faces.new(prev).material_index = dark

    count = round((right-left)/1.35)
    pitch = (right-left)/count
    for i in range(count):
        a, b = left+i*pitch, left+(i+1)*pitch
        loft([(a+.003,1.49,-.38,.009),(a+.014,1.49,-.38),
              (b-.014,1.49,-.38),(b-.003,1.49,-.38,.009)])
        for s in (-1,1):
            for j in range(6):
                turned_part(detail,(a+pitch*(j+.5)/6,s*1.488,.392),(0,s,0),
                            [(0,.014),(.009,.014)],silver,6)
            if i in (0,count-3,count-1):
                x = (a+b)/2
                add_box_to_bm(detail,(x,s*1.482,.201),(.51,.027,.266),black,(-s*.107,0,0))
                add_box_to_bm(detail,(x,s*1.49,.201),(.49,.023,.245),dark,(-s*.107,0,0))
                for dx in (-.197,.197):
                    for z in (.123,.28):
                        turned_part(detail,(x+dx,s*(1.497+.107*(z-.201)),z),(0,s,0),
                                    [(0,.013),(.011,.013)],steel,24)
                add_box_to_bm(detail,(x,s*1.51,.264),(.117,.012,.027),black)
            elif i in (1,2,count-2):
                # Each louvre follows the rolled skin down to the return.
                x = (a+b)/2
                for j in range(14):
                    angle = .065+j*.073
                    y = 1.49*(.72+.28*math.cos(angle))
                    z = .305-.685*math.sin(angle)
                    tilt = -s*math.atan2(.417*math.sin(angle),.685*math.cos(angle))
                    add_box_to_bm(detail,(x,s*y,z),(.445,.029,.054),black,(tilt,0,0))
                    add_box_to_bm(detail,(x,s*(y+.014),z),(.409,.021,.009),steel,(tilt,0,0))
    for end, edge in ((-1,left),(1,right)):
        cab = abs(edge)<4
        centre = edge+end*D_BOGIE_OPENING_HALF
        for s in (-1,1):
            add_box_to_bm(shell,(centre,s*1.414,.372),(D_BOGIE_OPENING_HALF*2+.02,.15,.225),dark)
            for j in range(16):
                turned_part(detail,(centre+(j-7.5)*.21,s*1.488,.392),(0,s,0),
                            [(0,.014),(.009,.014)],silver,6)
        # Sweep the two lips back from the wheel faces (clears 2.20 m wheelbase + 840 mm wheels).
        for sign in (-1,1):
            lip = centre+sign*D_BOGIE_OPENING_HALF
            taper = 1.320 if cab and sign==end else 1.49
            loft([(lip-sign*.002,taper-.003,-.38),(lip-sign*.11,taper-.012,-.20),
                  (lip-sign*.21,taper-.026,.09),(lip-sign*.265,taper-.042,.228)])
        if cab:
            loft_cab_pilot(end)
        else:
            loft([(end*(7.0+D_BOGIE_OPENING_HALF),1.49,-.38),(end*9.65,1.49,-.38),(end*9.83,1.42,-.31)])
    create_mesh_object("metro-d-undertray",shell,metals,col)
    create_mesh_object("metro-d-undertray-fittings",detail,metals,col,lod_min="high")


def detail_air_brake_and_piping(parts, metals, mats):
    """Rich pneumatic fittings on A/B/C/L air reservoir, twin-tower air dryer & brake pipes."""
    col = ensure_collection("BogiesUnderframe")
    steel, dark, black, silver, red = range(5)
    bm = bmesh.new()

    rails = [o for o in parts if o.type == "MESH" and o.name.startswith("underframe-equipment-rail")]
    if rails:
        r_lo, r_hi = world_bounds(rails)
        x_min, x_max = r_lo[0] + 0.12, r_hi[0] - 0.12
        # Continuous longitudinal main-reservoir & brake-pipe runs on both sides + periodic U-clamps.
        for rail in rails:
            lo, hi = world_bounds([rail])
            ry = (lo[1] + hi[1]) / 2.0
            s = 1 if ry > 0 else -1
            py_main = ry - s * 0.085
            py_aux = ry - s * 0.135
            z_pipe = lo[2] - 0.025
            add_cylinder_to_bm(bm, (x_min, py_main, z_pipe), (x_max, py_main, z_pipe), 0.018, steel, 24)
            add_cylinder_to_bm(bm, (x_min, py_aux, z_pipe + 0.012), (x_max, py_aux, z_pipe + 0.012), 0.013, dark, 20)
            n_clamps = max(4, int((x_max - x_min) / 1.45))
            for i in range(n_clamps + 1):
                cx = x_min + (x_max - x_min) * (i / n_clamps)
                add_box_to_bm(bm, (cx, ry - s * 0.105, z_pipe + 0.024), (0.036, 0.125, 0.044), dark, bevel=0.003)
                turned_part(bm, (cx, py_main, z_pipe), (1, 0, 0), [(-0.014, 0.024), (0.014, 0.024)], silver, 24)
            # Flexible armored bogie brake jumper hoses at both ends of the rail.
            for end_x, d_x in ((x_min, -1), (x_max, 1)):
                harness(bm, [
                    (end_x, py_main, z_pipe),
                    (end_x + d_x * 0.18, py_main - s * 0.03, z_pipe - 0.12),
                    (end_x + d_x * 0.42, py_main - s * 0.06, z_pipe - 0.18),
                    (end_x + d_x * 0.65, py_main - s * 0.02, z_pipe - 0.08),
                ], 0.015, black, round_bends=True, segs=16)

    # Air reservoir valves, domed end manifolds, drain cock, nameplate & twin-tower air dryer.
    for obj in parts:
        if obj.type != "MESH" or not obj.name.startswith("underframe-air-reservoir"):
            continue
        lo, hi = world_bounds([obj])
        cx, cy, cz = (lo[0]+hi[0])/2.0, (lo[1]+hi[1])/2.0, (lo[2]+hi[2])/2.0
        rad = ((hi[1] - lo[1]) + (hi[2] - lo[2])) / 4.0
        s = 1 if cy > 0 else -1
        # Machined end-cap flange bosses & hex union fittings at both domed ends.
        for ex, d_x in ((lo[0], -1), (hi[0], 1)):
            turned_part(bm, (ex - d_x * 0.015, cy, cz), (d_x, 0, 0),
                        [(0.0, 0.048), (0.022, 0.048), (0.026, 0.032), (0.048, 0.032), (0.056, 0.022)],
                        steel, 32)
            # Smoothly curved pneumatic feed pipe sweeping cleanly inboard & up to the longitudinal brake pipe.
            ctrl = [
                Vector((ex + d_x * 0.036, cy, cz)),
                Vector((ex + d_x * 0.068, cy - s * 0.02, cz + 0.02)),
                Vector((ex + d_x * 0.078, cy - s * 0.06, cz + 0.14)),
                Vector((ex + d_x * 0.052, cy - s * 0.08, cz + 0.28)),
                Vector((ex - d_x * 0.020, cy - s * 0.085, 0.395)),
            ]
            # Smooth cubic-like subdivision along the bend so the pipe silhouette is silky curved
            pts = [ctrl[0]]
            for a, b in zip(ctrl, ctrl[1:]):
                pts.append(a.lerp(b, 0.33))
                pts.append(a.lerp(b, 0.67))
            pts.append(ctrl[-1])
            harness(bm, pts, 0.014, silver, round_bends=True, segs=16)
        # Bottom condensate drain cock valve + drain nozzle + manual pull-ring loop.
        turned_part(bm, (cx, cy, cz - rad + 0.006), (0, 0, -1),
                    [(0.0, 0.026), (0.018, 0.026), (0.022, 0.015), (0.046, 0.015), (0.058, 0.010)],
                    silver, 24)
        add_box_to_bm(bm, (cx, cy + s * 0.024, cz - rad - 0.024), (0.014, 0.048, 0.010), red, bevel=0.002)
        # Safety pressure-relief valve & inspection gauge tee on outboard upper shoulder.
        turned_part(bm, (cx - 0.22, cy + s * (rad * 0.70), cz + rad * 0.70), (0, s * 0.707, 0.707),
                    [(0.0, 0.022), (0.016, 0.022), (0.020, 0.014), (0.044, 0.014)], silver, 24)
        # Riveted stainless spec nameplate on outboard barrel face.
        add_box_to_bm(bm, (cx, cy + s * (rad + 0.004), cz + 0.015), (0.24, 0.006, 0.085), silver, bevel=0.001)
        for dx in (-0.105, 0.105):
            for dz in (-0.030, 0.030):
                turned_part(bm, (cx + dx, cy + s * (rad + 0.006), cz + 0.015 + dz), (0, s, 0),
                            [(0.0, 0.005), (0.004, 0.005)], dark, 16)
        # Twin-tower finned pneumatic air dryer & manifold block mounted inboard behind reservoir.
        dy_in = cy - s * (rad + 0.175)
        add_box_to_bm(bm, (cx, dy_in, cz + 0.155), (0.36, 0.155, 0.075), dark, bevel=0.006)
        for dx in (-0.095, 0.095):
            turned_part(bm, (cx + dx, dy_in, cz - 0.135), (0, 0, 1),
                        [(0.0, 0.064), (0.014, 0.070), (0.245, 0.070), (0.265, 0.056), (0.275, 0.044)],
                        steel, 32)
            # Cooling fins on each desiccant tower
            for kz in range(5):
                zf = cz - 0.09 + kz * 0.045
                turned_part(bm, (cx + dx, dy_in, zf), (0, 0, 1), [(0.0, 0.077), (0.008, 0.077)], silver, 32)
        # Isolation ball-valve with bright red handle on manifold face.
        turned_part(bm, (cx, dy_in + s * 0.075, cz + 0.155), (0, s, 0), [(0.0, 0.022), (0.024, 0.022)], silver, 24)
        add_box_to_bm(bm, (cx + 0.032, dy_in + s * 0.098, cz + 0.155), (0.072, 0.012, 0.014), red, bevel=0.002)

    if len(bm.verts) > 0:
        create_mesh_object("metro-underframe-piping", bm,
                           metals + [mats["cabEmergencyRed"]],
                           col, lod_min="high")
    else:
        bm.free()


def _ray_rounded_rect(ox, oy, hw, hh, r, theta):
    """Distance from (ox, oy) along ray (cos(theta), sin(theta)) to rounded-rect boundary."""
    dx, dy = math.cos(theta), math.sin(theta)
    lo, hi = 0.0, 2.0 * (hw + hh)
    for _ in range(28):
        mid = 0.5 * (lo + hi)
        px = ox + mid * dx
        py = oy + mid * dy
        qx = max(abs(px) - (hw - r), 0.0)
        qy = max(abs(py) - (hh - r), 0.0)
        if qx * qx + qy * qy <= r * r:
            lo = mid
        else:
            hi = mid
    return lo


def _ray_d_aperture(ox, oy, y_left, y_right, hh, r, theta):
    """Distance from (ox, oy) along ray (cos(theta), sin(theta)) to rounded D-shaped funnel aperture."""
    cx = 0.5 * (y_left + y_right)
    hw = 0.5 * (y_right - y_left)
    dx, dy = math.cos(theta), math.sin(theta)
    lo, hi = 0.0, 2.0 * (hw + hh)
    for _ in range(28):
        mid = 0.5 * (lo + hi)
        px = ox + mid * dx
        py = oy + mid * dy
        # Slightly flatter left wall (near the horn) and fuller rounded right wall.
        r_loc = r * (0.45 if px < cx else 1.0)
        qx = max(abs(px - cx) - (hw - r_loc), 0.0)
        qy = max(abs(py) - (hh - r_loc), 0.0)
        if qx * qx + qy * qy <= r_loc * r_loc:
            lo = mid
        else:
            hi = mid
    return lo


def detail_cab_coupler(parts, metals, mats):
    """Build authentic Scharfenberg automatic coupler (blunt slotted centering horn with crack opening,
    pierced receiving funnel cavity, cast faceplate, cylindrical draft barrel & electrical coupler box)
    on A/B/C/L cabs."""
    scene = bpy.context.scene
    body_col = ensure_collection("TrainBody")
    col = ensure_collection("BogiesUnderframe")
    steel, dark, black, silver = range(4)
    slate = 4
    yellow, red = 5, 6
    head_mats = [mats["steel"], mats["darkSteel"], mats["trainDark"], mats["doorSatin"], mats["cabConsoleSlate"]]
    detail_mats = head_mats + [mats["cabSafetyYellow"], mats["cabEmergencyRed"]]

    # Remove previous generated coupler meshes before rebuilding.
    for o in list(bpy.data.objects):
        if o.type == "MESH" and o.name in ("metro-coupler-head", "metro-coupler-details"):
            bpy.data.objects.remove(o, do_unlink=True)

    # Locate coupler anchor either from legacy Mesh_* head box or saved scene anchors.
    head = None
    for obj in list(bpy.data.objects):
        if obj.type != "MESH" or not obj.name.startswith("Mesh_"):
            continue
        if len(obj.data.vertices) < 1000:
            continue
        lo, hi = world_bounds([obj])
        if 0.45 < (hi[1] - lo[1]) < 0.65 and 0.25 < (hi[2] - lo[2]) < 0.42 and max(abs(lo[0]), abs(hi[0])) > 8.0:
            head = (obj, lo, hi)
            break

    if head is not None:
        _, h_lo, h_hi = head
        hx = (h_lo[0] + h_hi[0]) / 2.0
        sign = 1.0 if hx > 0 else -1.0
        hz = (h_lo[2] + h_hi[2]) / 2.0
        x_back = h_lo[0] if sign > 0 else h_hi[0]
        x_front = h_hi[0] if sign > 0 else h_lo[0]
        scene["metro_coupler_xback"] = float(x_back)
        scene["metro_coupler_xfront"] = float(x_front)
        scene["metro_coupler_hz"] = float(hz)
        scene["metro_coupler_sign"] = float(sign)
    elif "metro_coupler_xfront" in scene:
        x_back = float(scene["metro_coupler_xback"])
        x_front = float(scene["metro_coupler_xfront"])
        hz = float(scene["metro_coupler_hz"])
        sign = float(scene["metro_coupler_sign"])
    else:
        return

    # Remove legacy primitive coupler meshes (shaft, fat rounded box, flat plate, pointy cone,
    # black disc, floating torus, plain black under-box) while keeping rubber flex hoses & rear bracket.
    for obj in list(bpy.data.objects):
        if obj.type != "MESH" or not obj.name.startswith("Mesh_"):
            continue
        lo, hi = world_bounds([obj])
        dx, dy, dz = hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]
        cx = 0.5 * (lo[0] + hi[0])
        cy = 0.5 * (lo[1] + hi[1])
        cz = 0.5 * (lo[2] + hi[2])
        if sign * cx < sign * (x_back - sign * 0.65):
            continue
        if abs(cy) > 0.26 or abs(cz - hz) > 0.30:
            continue
        mat_names = {m.name for m in obj.data.materials if m}
        if "rubber" in mat_names:
            continue
        if dx < 0.60 and dy < 0.65 and dz < 0.42:
            bpy.data.objects.remove(obj, do_unlink=True)

    # Right-handed coupler-local frame (det = +1 for both lead sign=+1 and trail sign=-1):
    #   +lx = forward past coupler head, -ly = viewer's LEFT (blunt horn), +ly = viewer's RIGHT (funnel), +lz = up
    def pt(lx, ly, lz):
        return (x_front + sign * lx, sign * ly, hz + lz)

    def cbox(bm_t, lx, ly, lz, sx, sy, sz, mat, bevel=0.0, rot=(0.0, 0.0, 0.0)):
        r = (rot[0], sign * rot[1], rot[2])
        add_box_to_bm(bm_t, pt(lx, ly, lz), (sx, sy, sz), mat, r, bevel=bevel, bevel_segs=1 if bevel > 0 else None)

    # ------------------------------------------------------------------
    # 1. HERO COUPLER HEAD + DRAFT BARREL (all LOD tiers, protected)
    # ------------------------------------------------------------------
    bm = bmesh.new()

    # Compact cast coupler body housing behind the faceplate (matches CRRC Scharfenberg proportions).
    cbox(bm, -0.145, 0.0, -0.005, 0.22, 0.37, 0.285, dark, bevel=0.012)
    # Side cast mounting cheeks / ribs on housing.
    for sy in (-1.0, 1.0):
        cbox(bm, -0.13, sy * 0.195, -0.005, 0.17, 0.028, 0.22, slate, bevel=0.005)
    # Heavy tubular cylindrical shock-absorber draft barrel running back into the coupler arch.
    turned_part(bm, pt(-0.88, 0.0, 0.0), (sign, 0.0, 0.0),
                [(0.0, 0.098), (0.14, 0.098), (0.16, 0.114), (0.21, 0.114), (0.225, 0.096),
                 (0.60, 0.096), (0.615, 0.122), (0.66, 0.122), (0.675, 0.104)],
                slate, 24)
    # Bolted transition yoke connecting tubular barrel to coupler housing.
    cbox(bm, -0.255, 0.0, 0.0, 0.07, 0.27, 0.23, dark, bevel=0.008)

    # Cast-steel Scharfenberg front faceplate (doorSatin) with true pierced D-shaped receiving funnel on +ly.
    n_seg = 32
    ay_c, az_c = 0.108, 0.0
    thetas = [math.tau * i / n_seg for i in range(n_seg)]
    outer_2d = []
    inner_2d = []
    for th in thetas:
        ro = _ray_rounded_rect(ay_c, az_c, 0.218, 0.172, 0.042, th)
        ri = _ray_d_aperture(ay_c, az_c, 0.042, 0.178, 0.104, 0.046, th)
        outer_2d.append((ay_c + ro * math.cos(th), az_c + ro * math.sin(th)))
        inner_2d.append((ay_c + ri * math.cos(th), az_c + ri * math.sin(th)))

    def make_ring(pts_2d, lx, scale_from=None, s=1.0):
        verts = []
        for y, z in pts_2d:
            if scale_from is not None:
                y = scale_from[0] + (y - scale_from[0]) * s
                z = scale_from[1] + (z - scale_from[1]) * s
            verts.append(bm.verts.new(pt(lx, y, z)))
        return verts

    r_out_back = make_ring(outer_2d, -0.026)
    r_out_mid = make_ring(outer_2d, 0.018)
    r_out_front = make_ring(outer_2d, 0.026, (0.0, 0.0), 0.968)
    r_in_lip = make_ring(inner_2d, 0.026)
    r_in_bevel = make_ring(inner_2d, 0.002, (ay_c, az_c), 0.87)
    r_in_throat = make_ring(inner_2d, -0.036, (ay_c, az_c), 0.78)
    r_in_deep = make_ring(inner_2d, -0.084, (ay_c, az_c), 0.72)

    add_bridged_rings(bm, r_out_back, r_out_mid, silver)
    add_bridged_rings(bm, r_out_mid, r_out_front, silver)
    add_bridged_rings(bm, r_out_front, r_in_lip, silver)
    add_bridged_rings(bm, r_in_lip, r_in_bevel, silver)
    add_bridged_rings(bm, r_in_bevel, r_in_throat, dark)
    add_bridged_rings(bm, r_in_throat, r_in_deep, black)
    bm.faces.new(list(reversed(r_in_deep))).material_index = black
    bm.faces.new(r_out_back).material_index = dark

    # Top flat cast cover lip overhanging faceplate top (prominent feature on CRRC Scharfenberg couplers).
    cbox(bm, -0.010, 0.0, 0.174, 0.072, 0.305, 0.016, silver, bevel=0.003)
    # Internal cast locking lug / eye bar visible inside the deep dark right receiving funnel.
    cbox(bm, -0.048, 0.102, 0.0, 0.048, 0.034, 0.095, dark, bevel=0.004)
    cbox(bm, -0.024, 0.068, 0.0, 0.034, 0.028, 0.056, steel, bevel=0.003)

    # ------------------------------------------------------------------
    # BLUNT, FLAT-NOSED CENTERING HORN WITH CRACK OPENING (viewer's LEFT, -ly)
    # ------------------------------------------------------------------
    # Base centered at (-0.082, 0.0); never pointy — broad truncated dome with a deep dark
    # vertical/keyhole crack opening on its inner (+ly) side and a forged coupling hook inside!
    hy, hz_loc = -0.082, 0.0
    n_h = 28
    # Use angles ordered CCW around (hy, hz_loc); theta=0 points +ly (right, where crack opening sits).
    h_thetas = [math.tau * i / n_h for i in range(n_h)]

    def horn_ring(lx, ry, rz, crack_depth=0.0, crack_half_ang=0.58):
        verts = []
        for th in h_thetas:
            # Wrap angle to [-pi, pi]
            a = ((th + math.pi) % math.tau) - math.pi
            # Slightly flatter inner (+ly) shoulder, fuller outer (-ly) dome
            y_dir = math.cos(a)
            z_dir = math.sin(a)
            y_off = ry * y_dir * (0.90 if y_dir > 0 else 1.0)
            z_off = rz * z_dir
            if crack_depth > 0.0 and abs(a) < crack_half_ang:
                # Carve crisp deep crack opening into the +ly side of the blunt horn!
                # Sharp stepped lip transitioning into flat-walled recessed dark slot.
                t_edge = abs(a) / crack_half_ang
                indent = crack_depth * (1.0 if t_edge < 0.78 else max(0.0, (1.0 - t_edge) / 0.22))
                y_off -= indent
            verts.append(bm.verts.new(pt(lx, hy + y_off, hz_loc + z_off)))
        return verts

    # Stepped cast base collar + smooth blunt bullet dome with a crisp vertical-walled
    # crack opening on its inner (+ly) side from lx=0.072 to the blunt nose at lx=0.164!
    hr0 = horn_ring(0.022, 0.108, 0.114, 0.0)
    hr1 = horn_ring(0.038, 0.106, 0.112, 0.0)
    hr2 = horn_ring(0.044, 0.098, 0.104, 0.0)
    hr3 = horn_ring(0.074, 0.090, 0.096, 0.0)
    hr4 = horn_ring(0.078, 0.088, 0.094, 0.050, 0.50)
    hr5 = horn_ring(0.116, 0.077, 0.082, 0.050, 0.52)
    hr6 = horn_ring(0.146, 0.062, 0.067, 0.044, 0.55)
    hr7 = horn_ring(0.159, 0.050, 0.055, 0.036, 0.58)
    hr8 = horn_ring(0.165, 0.041, 0.046, 0.030, 0.60)

    # Identify indices inside the crack opening so the slot walls get deep dark shadow material!
    slot_faces_idx = set()
    for i in range(n_h):
        a0 = ((h_thetas[i] + math.pi) % math.tau) - math.pi
        a1 = ((h_thetas[(i + 1) % n_h] + math.pi) % math.tau) - math.pi
        if min(abs(a0), abs(a1)) < 0.55:
            slot_faces_idx.add(i)

    def bridge_horn(ra, rb, is_slotted=False):
        n = len(ra)
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new((ra[i], ra[j], rb[j], rb[i]))
            f.material_index = black if (is_slotted and i in slot_faces_idx) else silver

    bridge_horn(hr0, hr1, False)
    bridge_horn(hr1, hr2, False)
    bridge_horn(hr2, hr3, False)
    bridge_horn(hr3, hr4, True)
    bridge_horn(hr4, hr5, True)
    bridge_horn(hr5, hr6, True)
    bridge_horn(hr6, hr7, True)
    bridge_horn(hr7, hr8, True)
    # Wide blunt flat-domed front face (zero pointy needle tip!)
    bm.faces.new(hr8).material_index = silver

    # Forged steel coupling hook / latch tongue nestled cleanly inside the dark right-side crack opening!
    cbox(bm, 0.116, hy + 0.044, 0.0, 0.052, 0.026, 0.030, dark, bevel=0.004)
    cbox(bm, 0.138, hy + 0.056, -0.004, 0.024, 0.020, 0.024, steel, bevel=0.003)
    # Subtle top & bottom cast centering spine ribs along the blunt horn (visible in CRRC photos).
    for sz in (-1.0, 1.0):
        cbox(bm, 0.088, hy - 0.010, sz * 0.084, 0.078, 0.014, 0.012, silver, bevel=0.002)

    # Under-head electrical coupler housing (kept on all tiers so the silhouette matches Image 1/2).
    cbox(bm, -0.095, 0.0, -0.228, 0.24, 0.27, 0.105, dark, bevel=0.006)
    # Protective beveled front cover flap + crisp upper hinge seam on electrical coupler.
    cbox(bm, 0.024, 0.0, -0.226, 0.022, 0.255, 0.094, slate, bevel=0.004)
    cbox(bm, 0.034, 0.0, -0.194, 0.005, 0.238, 0.007, black)
    # Upper electrical coupler mount neck connecting to main coupler body.
    cbox(bm, -0.105, 0.0, -0.162, 0.17, 0.21, 0.042, slate, bevel=0.003)

    create_mesh_object("metro-coupler-head", bm, head_mats, body_col, smooth_angle=35.0)

    # ------------------------------------------------------------------
    # 2. HIGH-TIER COUPLER HARDWARE DETAILS (valves, bellows, HV warning, guide rods)
    # ------------------------------------------------------------------
    bm = bmesh.new()
    # Ribbed circular rubber draft-gear gaiter bellows behind the cylindrical barrel.
    for i in range(4):
        bx = -0.68 - i * 0.052
        turned_part(bm, pt(bx, 0.0, 0.0), (-sign, 0.0, 0.0),
                    [(0.0, 0.098), (0.015, 0.120), (0.030, 0.120), (0.045, 0.098)], black, 20)
    # Bolted circular draft-gear exit flange collar at the coupler arch back.
    turned_part(bm, pt(-0.88, 0.0, 0.0), (sign, 0.0, 0.0),
                [(0.0, 0.155), (0.024, 0.155), (0.030, 0.130)], dark, 24)
    for i in range(8):
        a = math.tau * i / 8.0
        turned_part(bm, pt(-0.858, 0.134 * math.cos(a), 0.134 * math.sin(a)),
                    (sign, 0.0, 0.0), [(0.0, 0.011), (0.014, 0.011)], silver, 6)
    # Twin pneumatic air-hose manifold couplings & shut-off angle-cock valves (red + yellow handles)
    # connecting cleanly to the existing rubber flex hoses at y = ±0.28!
    for sy, h_mat in ((-1.0, red), (1.0, yellow)):
        cbox(bm, -0.13, sy * 0.220, 0.005, 0.075, 0.135, 0.048, dark, bevel=0.004)
        turned_part(bm, pt(-0.13, sy * 0.280, 0.005), (0.0, 0.0, -1.0),
                    [(0.0, 0.030), (0.036, 0.030), (0.044, 0.025)], silver, 14)
        cbox(bm, -0.16, sy * 0.280, 0.036, 0.022, 0.052, 0.016, h_mat, bevel=0.003)
    # Under-head electrical coupler side actuation brackets, stainless guide pins & bottom latches.
    for sy in (-1.0, 1.0):
        cbox(bm, -0.085, sy * 0.145, -0.220, 0.22, 0.018, 0.068, slate, bevel=0.003)
        add_cylinder_to_bm(bm, pt(-0.20, sy * 0.115, -0.178), pt(0.055, sy * 0.115, -0.178), 0.009, steel, 10)
        cbox(bm, -0.015, sy * 0.148, -0.268, 0.042, 0.024, 0.026, silver, bevel=0.003)
    # Yellow high-voltage warning triangle cleanly centered below the hinge seam (Image 1/2).
    for sy in (-1.0, 1.0):
        for depth, sz, mat in ((0.155, 0.022, black), (0.157, 0.017, yellow)):
            verts = [bm.verts.new(pt(-0.035 + u * sz, sy * depth, -0.236 + v * sz))
                     for u, v in ((-1.0, -0.65), (1.0, -0.65), (0.0, 1.05))]
            bm.faces.new(verts if sy * sign < 0 else verts[::-1]).material_index = mat
    for depth, sz, mat in ((0.036, 0.019, black), (0.038, 0.014, yellow)):
        verts = [bm.verts.new(pt(depth, -0.055 + u * sz, -0.238 + v * sz))
                 for u, v in ((-1.0, -0.65), (1.0, -0.65), (0.0, 1.05))]
        bm.faces.new(verts).material_index = mat

    create_mesh_object("metro-coupler-details", bm, detail_mats, col, lod_min="high")


def merge_overlapping_underframe_beams():
    """Merge duplicate coplanar cab + car center underframe beams (y=[-0.625,0.625], z=[0.28,0.50])
    into one continuous beam to eliminate under-cab Z-fighting across A/B/C/L cabs."""
    beams = []
    for o in list(bpy.data.objects):
        if o.type != "MESH" or not o.name.startswith("Mesh_"):
            continue
        lo, hi = world_bounds([o])
        if abs((hi[1] - lo[1]) - 1.25) < 0.05 and abs((hi[2] - lo[2]) - 0.22) < 0.05 and abs(lo[2] - 0.28) < 0.05:
            beams.append((hi[0] - lo[0], o, lo, hi))
    if len(beams) < 2:
        return 0
    beams.sort(key=lambda item: item[0], reverse=True)
    _, main_obj, main_lo, main_hi = beams[0]
    union_min_x = min(lo[0] for _, _, lo, _ in beams)
    union_max_x = max(hi[0] for _, _, _, hi in beams)
    if main_obj.data.users > 1:
        main_obj.data = main_obj.data.copy()
    inv = main_obj.matrix_world.inverted()
    for v in main_obj.data.vertices:
        p = main_obj.matrix_world @ v.co
        if abs(p.x - main_lo[0]) < 1e-3 and union_min_x < main_lo[0] - 1e-3:
            p.x = union_min_x
            v.co = inv @ p
        elif abs(p.x - main_hi[0]) < 1e-3 and union_max_x > main_hi[0] + 1e-3:
            p.x = union_max_x
            v.co = inv @ p
    main_obj.data.update()
    removed = 0
    for _, dup_obj, _, _ in beams[1:]:
        bpy.data.objects.remove(dup_obj, do_unlink=True)
        removed += 1
    return removed


def detail_exterior_equipment(mats):
    """Fit the Guanhu A7 roof screens and A8-style service hardware to each imported shell."""
    parts = list(bpy.context.scene.objects)
    stock = bpy.context.scene.get("metro_train_stock")
    kind = bpy.context.scene.get("metro_train_kind")
    lamp = str(bpy.context.scene.get("metro_train_lamp", "")) or None
    steel, dark, black, silver, yellow = range(5)
    metals = [mats[name] for name in ("steel", "darkSteel", "trainDark", "doorSatin")]

    if kind == "cab" and stock != "D":
        merge_overlapping_underframe_beams()
        parts = list(bpy.context.scene.objects)
    smooth_underframe_circles(parts, stock)

    def box(center, size, material, tilt=0):
        add_box_to_bm(bm, center, size, material, (tilt, 0, 0))

    def ring(x, z, radius, width, height, material):
        # Hollow rolled lip, keeping the original crossbars visible through the centre.
        loops = []
        for r, h in ((radius, 0), (radius, height), (radius-width, height), (radius-width, 0)):
            loops.append([bm.verts.new((x+r*math.cos(a), r*math.sin(a), z+h))
                          for a in (math.tau*i/40 for i in range(40))])
        for a, b in zip(loops, loops[1:] + loops[:1]):
            add_bridged_rings(bm, a, b, material)

    if stock == "L" and kind in ("cab", "mid"):
        from remodel_l_cab import build_l_cab_hvac
        build_l_cab_hvac(lamp, mats)
        parts = list(bpy.context.scene.objects)
        bm = bmesh.new()
    elif stock in ("A", "B", "C", "D") and kind in ("cab", "mid"):
        from remodel_ab_hvac import build_ab_hvac
        build_ab_hvac(stock, lamp, mats, kind=kind)
        parts = list(bpy.context.scene.objects)
        bm = bmesh.new()
    else:
        bm = bmesh.new()
        for obj in parts:
            if not obj.name.startswith("train-roof-ac-housing"):
                continue
            lo, hi = world_bounds([obj])
            x, z = (lo[0]+hi[0])/2, hi[2]
            for sign in (-1, 1):
                fan = x + sign*.43
                ring(fan, z-.001, .277, .031, .018, dark)
                ring(fan, z+.014, .265, .014, .009, silver)
                ring(fan, z+.012, .157, .009, .007, steel)
                turned_part(bm, (fan, 0, z+.007), (0, 0, 1),
                            [(0,.067), (.014,.067), (.021,.054), (.023,.028)], silver, 36)
                for i in range(4):
                    a = math.pi*(i+.5)/4
                    add_box_to_bm(bm, (fan,0,z+.016), (.51,.009,.007), steel, (0,0,a))
                # Paired longitudinal intake banks, broken into removable filter panels.
                y = sign*.51
                box((x,y,z+.005), (2.12,.38,.012), dark)
                for i in range(-13,14):
                    box((x+i*.076,y,z+.016), (.037,.348,.014), steel)
                for i in (-1,1):
                    box((x,y+i*.188,z+.014), (2.14,.024,.027), silver)
                    box((x+i*.494,y,z+.017), (.029,.36,.024), silver)
                    for end in (-1,1):
                        turned_part(bm, (x+end*1.035,y+i*.188,z+.026), (0,0,1),
                                    [(0,.012),(.007,.012)], dark, 6)
                for i in (-1,0,1):
                    sx = x+i*.696
                    box((sx,sign*.759,z-.085), (.649,.012,.107), black)
                    for row in (-1,0,1):
                        box((sx,sign*.769,z-.085+row*.029), (.626,.025,.009), steel, sign*.38)
        create_mesh_object("metro-hvac-screens", bm, metals, ensure_collection("RoofEquipment"), lod_min="high")
        bm = bmesh.new()
    bm.free()

    from remodel_undercarriage import rebuild_realistic_bogies, shift_underframe_inward
    rebuild_realistic_bogies(stock, kind, lamp, mats)
    if stock == "D":
        d_undertray(list(bpy.context.scene.objects), metals)
        return

    detail_cab_coupler(parts, metals, mats)
    shift_underframe_inward(stock, mats)
    return

    parts = list(bpy.context.scene.objects)
    bm = bmesh.new()
    sockets = {}
    for obj in parts:
        if not obj.name.startswith(("underframe-inverter", "underframe-battery-cabinet")):
            continue
        lo, hi = world_bounds([obj])
        x, z = (lo[0]+hi[0])/2, (lo[2]+hi[2])/2
        w = hi[0]-lo[0]
        side = 1 if lo[1] > 0 else -1
        face = (hi[1] if side > 0 else lo[1]) + side*.012

        def panel(u, depth, v, size, mat, tilt=0):
            box((x+u, face+side*depth, z+v), size, mat, side*tilt)

        # Folded lid edges, hinges and over-centre catches around the original locks.
        for sign in (-1,1):
            panel(0,.01,sign*.334,(w-.07,.023,.023),dark)
            for dx in (-.43,-.22,.22,.43):
                mount = (x+w*dx,face,z+sign*.284)
                turned_part(bm,mount,(0,side,0),[(-.002,.021),(.006,.021)],dark,24)
                turned_part(bm,mount,(0,side,0),[(.006,.014),(.016,.014)],silver,6)
            panel(sign*(w/2-.048),.009,0,(.023,.021,.65),dark)
            u = sign*w*.38
            panel(u,.012,-.041,(.068,.028,.028),silver)
            panel(u,.019,.009,(.026,.019,.093),dark)
            turned_part(bm,(x+u,face+side*.027,z+.04),(0,side,0),
                        [(0,.017),(.009,.017)],silver,24)
            panel(u,.012,-.295,(.095,.025,.056),dark)
            add_cylinder_to_bm(bm,(x+u-.06,face+side*.026,z-.314),
                               (x+u+.06,face+side*.026,z-.314),.013,silver,20)
        if obj.name.startswith("underframe-inverter"):
            for sign in (-1,1):
                panel(sign*(w*.285+.012),.025,0,(.024,.04,.437),silver)
                panel(0,.025,sign*.213,(w*.57,.04,.021),silver)
            for j in range(-11,12):
                panel(w*.024*j,.038,0,(.009,.009,.406),steel)
            for row in range(-5,6):
                panel(0,.018,row*.038+.008,(w*.57,.034,.009),dark,-.37)
        else:
            panel(0,.004,0,(.014,.01,.65),black)
            for sign in (-1,1):
                panel(sign*.17,.006,.155,(.135,.014,.075),silver)
                for j in range(3):
                    panel(sign*.17,.014,.139+j*.016,(.099,.004,.005),dark)
            for sign in (-1,1):
                u = sign*w*.19
                panel(u,.005,.016,(.21,.012,.097),dark)
                for end in (-1,1):
                    panel(u+end*.079,.024,.016,(.023,.043,.023),silver)
                panel(u,.044,.016,(.18,.023,.023),silver)
            # Bolted circular inspection/drain port on battery cabinet lower face.
            turned_part(bm, (x, face + side * 0.008, z - 0.21), (0, side, 0),
                        [(0.0, 0.036), (0.010, 0.036), (0.014, 0.024)], steel, 28)
        # Small electrical warning plate above the vents.
        for depth,size,mat in ((.019,.064,black),(.022,.051,yellow)):
            vertices = [bm.verts.new((x+u*size,face+side*depth,z+.269+v*size))
                        for u,v in ((-1,-.65),(1,-.65),(0,1.05))]
            bm.faces.new(vertices if side<0 else vertices[::-1]).material_index = mat
        bolt = [( .005,.025),(-.018,-.003),(-.003,-.003),
                (-.008,-.025),(.018,.004),(.003,.004)]
        verts = [bm.verts.new((x+u,face+side*.024,z+.268+v)) for u,v in bolt]
        bm.faces.new(verts if side < 0 else verts[::-1]).material_index = black
        sockets.setdefault(side, []).append((x,w,face,z))

    # Bridge adjacent boxes with slack jumper cables. Leave the air reservoir clear.
    for side, row in sockets.items():
        row.sort()
        for (x,w,y,z), (next_x,next_w,_,_) in zip(row,row[1:]):
            a, b = x+.39*w, next_x-.39*next_w
            if b-a > .55:
                continue
            for u in (a,b):
                box((u,y+side*.009,z+.176),(.107,.02,.164),dark)
            for j in range(3):
                h = z+.224-j*.048
                for u in (a,b):
                    turned_part(bm,(u,y,h),(0,side,0),
                                [(.018,.021),(.038,.021),(.04,.016),(.053,.016)],silver,24)
                points = [(a+(b-a)*(.5-.5*math.cos(math.pi*t)),
                           y+side*(.049+.033*math.sin(math.pi*t)),
                           h-(.103+j*.014)*math.sin(math.pi*t)**2) for t in (i/12 for i in range(13))]
                harness(bm,points,.013,black,segs=16)
    create_mesh_object("metro-cabinet-hardware", bm, metals + [mats["cabSafetyYellow"]],
                       ensure_collection("BogiesUnderframe"), lod_min="high")


def build_bumper_anti_climbers(stock, lamp, mats):
    """Replace legacy Type A/B front bumper grille slats with authentic CRRC protruding
    anti-climber crash energy-absorbers (stiffened crush box beam + 4-ribbed strike head)."""
    s = stock.lower()
    end = -1.0 if lamp == "tail" else 1.0

    # Remove old grille slats and any prior anti-climber mesh.
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            continue
        base = o.name.split(".")[0]
        if base == f"{s}-cab-bumper-grille-slat" or o.name == "metro-cab-anti-climbers":
            bpy.data.objects.remove(o, do_unlink=True)

    recess_objs = [o for o in bpy.data.objects if o.type == "MESH" and o.name.split(".")[0] == f"{s}-cab-bumper-grille-recess"]
    bevel_objs = [o for o in bpy.data.objects if o.type == "MESH" and o.name.split(".")[0] == f"{s}-cab-bumper-grille-bevel"]
    if not recess_objs:
        return

    body_col = ensure_collection("TrainBody")
    ac_mats = [mats["cabConsoleSlate"], mats["darkSteel"], mats["trainDark"]]
    slate, dark, black = 0, 1, 2
    bm = bmesh.new()

    for rec in recess_objs:
        r_pts = [rec.matrix_world @ v.co for v in rec.data.vertices]
        r_min_y, r_max_y = min(p.y for p in r_pts), max(p.y for p in r_pts)
        r_min_z, r_max_z = min(p.z for p in r_pts), max(p.z for p in r_pts)
        cy = 0.5 * (r_min_y + r_max_y)
        cz = 0.5 * (r_min_z + r_max_z)
        side = 1 if cy > 0 else -1
        pocket_w = r_max_y - r_min_y
        pocket_h = r_max_z - r_min_z
        x_back = min(p.x for p in r_pts) if end > 0 else max(p.x for p in r_pts)

        # Find the matching bevel on this side to place the toothed strike plate cleanly
        # proud of the curved inner bumper rim while exposing the crush tube on the outer side.
        x_bevel_front = max(p.x for p in r_pts) if end > 0 else min(p.x for p in r_pts)
        for bev in bevel_objs:
            b_pts = [bev.matrix_world @ v.co for v in bev.data.vertices]
            b_cy = 0.5 * (min(p.y for p in b_pts) + max(p.y for p in b_pts))
            if (1 if b_cy > 0 else -1) == side:
                x_bevel_front = max(p.x for p in b_pts) if end > 0 else min(p.x for p in b_pts)
                break

        x_plate_back = x_bevel_front + end * 0.024
        tube_len = abs(x_plate_back - x_back) + 0.025
        tube_w = min(pocket_w * 0.66, 0.210)
        tube_h = min(pocket_h * 0.72, 0.172)
        plate_w = min(pocket_w * 0.88, 0.268)
        plate_h = pocket_h + 0.020

        # Right-handed local frame centered at (x_plate_back, cy, cz): +lx = forward, +ly = side, +lz = up
        def pt(lx, ly, lz):
            return (x_plate_back + end * lx, cy + end * ly, cz + lz)

        # 1. Corrugated rectangular crush energy-absorber box beam emerging from the dark pocket.
        #    Cross-section has 2 horizontal stiffening grooves along both vertical sidewalls (Image 1).
        hw, hh = 0.5 * tube_w, 0.5 * tube_h
        g_in = 0.009
        g_z1, g_z2 = hh * 0.42, hh * 0.16
        c_bev = 0.007
        tube_prof = [
            # Top & right wall with 2 recessed stiffening flutes
            (-hw + c_bev, hh), (hw - c_bev, hh), (hw, hh - c_bev),
            (hw, g_z1), (hw - g_in, g_z1 - 0.005), (hw - g_in, g_z2 + 0.005), (hw, g_z2),
            (hw, -g_z2), (hw - g_in, -g_z2 - 0.005), (hw - g_in, -g_z1 + 0.005), (hw, -g_z1),
            (hw, -hh + c_bev), (hw - c_bev, -hh), (-hw + c_bev, -hh), (-hw, -hh + c_bev),
            # Left wall with 2 recessed stiffening flutes
            (-hw, -g_z1), (-hw + g_in, -g_z1 + 0.005), (-hw + g_in, -g_z2 - 0.005), (-hw, -g_z2),
            (-hw, g_z2), (-hw + g_in, g_z2 + 0.005), (-hw + g_in, g_z1 - 0.005), (-hw, g_z1),
            (-hw, hh - c_bev),
        ]
        # Rear-to-front extrusion of the crush tube (embedded 2 cm into rear pocket wall to strike plate).
        r_rear = [bm.verts.new(pt(-tube_len, y, z)) for y, z in tube_prof]
        r_front = [bm.verts.new(pt(0.004, y, z)) for y, z in tube_prof]
        n_tp = len(tube_prof)
        for i in range(n_tp):
            j = (i + 1) % n_tp
            # Darken the recessed stiffening grooves for crisp definition
            in_groove = abs(tube_prof[i][0]) < hw - 0.004 and abs(tube_prof[j][0]) < hw - 0.004 and abs(tube_prof[i][1]) < hh - 0.005
            f = bm.faces.new((r_rear[i], r_rear[j], r_front[j], r_front[i]))
            f.material_index = dark if in_groove else slate
        bm.faces.new(list(reversed(r_rear))).material_index = dark

        # Rear mounting collar flange inside the dark pocket.
        add_box_to_bm(bm, pt(-tube_len + 0.04, 0.0, 0.0), (0.028, tube_w + 0.028, tube_h + 0.028), dark, bevel=0.003, bevel_segs=1)

        # 2. Heavy 4-ribbed horizontal interlocking anti-climber strike plate (防爬齿板).
        #    Build as one clean watertight XZ sawtooth-comb profile extruded across [-plate_w/2, +plate_w/2]!
        back_t = 0.022
        tooth_d = 0.044
        n_teeth = 4
        # Profile starts at bottom-back (0, -ph/2), climbs up the 4 horizontal trapezoidal teeth,
        # and returns to top-back (0, +ph/2).
        ph = plate_h
        z_bot = -0.5 * ph
        z_top = 0.5 * ph
        # Compute 4 evenly-spaced horizontal ribs spanning [z_bot, z_top] with flat top/bottom edges
        # and 3 deep trapezoidal channels between them (exact match to CRRC A8/A10 anti-climbers!).
        tooth_root_h = ph * 0.165
        tooth_tip_h = ph * 0.060
        valley_h = (ph - n_teeth * tooth_root_h) / (n_teeth - 1)
        xz_prof = [(0.0, z_bot)]
        for k in range(n_teeth):
            zb = z_bot + k * (tooth_root_h + valley_h)
            zt = zb + tooth_root_h
            zm = 0.5 * (zb + zt)
            # Bottom face of bottom tooth stays flat horizontal; others slope out from valley
            if k == 0:
                xz_prof.append((back_t + tooth_d, zb))
                xz_prof.append((back_t + tooth_d, zb + tooth_tip_h))
            elif k == n_teeth - 1:
                xz_prof.append((back_t, zb))
                xz_prof.append((back_t + tooth_d, zt - tooth_tip_h))
                xz_prof.append((back_t + tooth_d, zt))
            else:
                xz_prof.append((back_t, zb))
                xz_prof.append((back_t + tooth_d, zm - 0.5 * tooth_tip_h))
                xz_prof.append((back_t + tooth_d, zm + 0.5 * tooth_tip_h))
                xz_prof.append((back_t, zt))
            if k == 0:
                xz_prof.append((back_t, zt))
        xz_prof.append((0.0, z_top))

        # Extrude across Y with crisp chamfered vertical end cheeks!
        pw2 = 0.5 * plate_w
        y_bev = 0.005
        # Slight X inset on the outer chamfered cap for crisp specular edges
        def comb_ring(y_val, x_inset=0.0):
            return [bm.verts.new(pt(max(0.0, x - x_inset), y_val, z)) for x, z in xz_prof]

        c_l0 = comb_ring(-pw2, y_bev)
        c_l1 = comb_ring(-pw2 + y_bev, 0.0)
        c_r1 = comb_ring(pw2 - y_bev, 0.0)
        c_r0 = comb_ring(pw2, y_bev)
        n_cp = len(xz_prof)

        def bridge_comb(ra, rb, shade_valleys=False):
            for i in range(n_cp):
                j = (i + 1) % n_cp
                f = bm.faces.new((ra[i], rb[i], rb[j], ra[j]))
                if shade_valleys and xz_prof[i][0] <= back_t + 0.002 and xz_prof[j][0] <= back_t + 0.002 and i > 0 and j > 0:
                    f.material_index = dark
                else:
                    f.material_index = slate

        bridge_comb(c_l0, c_l1, False)
        bridge_comb(c_l1, c_r1, True)
        bridge_comb(c_r1, c_r0, False)
        bm.faces.new(list(reversed(c_l0))).material_index = dark
        bm.faces.new(c_r0).material_index = dark

        # Welded rear stiffening gusset brackets connecting crush beam sides to strike plate back.
        for sy in (-1.0, 1.0):
            add_box_to_bm(bm, pt(-0.022, sy * (hw + 0.010), 0.0), (0.044, 0.014, tube_h * 0.84), dark, bevel=0.002, bevel_segs=1)

    create_mesh_object("metro-cab-anti-climbers", bm, ac_mats, body_col, smooth_angle=32.0)


def cleanup_previous_upgrades():
    """Remove any previously generated metro_upgrade_v1 auxiliary objects (preserving Train*DoorNN objects)."""
    removed = 0
    for o in list(bpy.data.objects):
        if o.get("metro_upgrade_v1") and not DOOR_NAME_RE.search(o.name):
            bpy.data.objects.remove(o, do_unlink=True)
            removed += 1
    return removed


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cab-only", action="store_true")
    parser.add_argument("--l-crew-only", action="store_true")
    parser.add_argument("--d-doors-only", action="store_true")
    parser.add_argument("--l-passenger-only", action="store_true")
    parser.add_argument("--door-header-only", action="store_true")
    parser.add_argument("--door-guides-and-piping-only", action="store_true")
    parser.add_argument("--d-headlights-only", action="store_true")
    parser.add_argument("--partition-fittings-only", action="store_true")
    parser.add_argument("--cab-rear-and-lining-only", action="store_true")
    parser.add_argument("--front-bumper-coupler-only", action="store_true")
    parser.add_argument("--hvac-only", action="store_true")
    parser.add_argument("--bogie-hardware-only", action="store_true")
    parser.add_argument("--undercarriage-only", action="store_true")
    parser.add_argument("--save", action="store_true")
    args = parser.parse_args(parse_script_args())

    scene = bpy.context.scene
    slug = str(scene.get("metro_train_slug", ""))
    stock_cls = str(scene.get("metro_train_stock", "A"))
    kind = str(scene.get("metro_train_kind", "mid"))
    lamp = str(scene.get("metro_train_lamp", "")) or None

    if args.l_crew_only:
        if stock_cls != "L" or kind != "cab":
            raise ValueError("Expected a Type L cab")
        for name in ("metro-crew-door-recessed-surround", "metro-crew-door-recessed-panel"):
            obj = bpy.data.objects.get(name)
            if obj:
                bpy.data.objects.remove(obj, do_unlink=True)
        result = upgrade_crew_doors(stock_cls, lamp, bpy.data.materials)
        if args.save:
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_mainfile(compress=True)
        emit_json({"ok": True, "slug": slug, **result})
        return

    if args.d_doors_only or args.l_passenger_only:
        expected = "D" if args.d_doors_only else "L"
        if stock_cls != expected or kind not in ("cab", "mid"):
            raise ValueError(f"Expected a Type {expected} car")
        for name in ("metro-door-guides", "metro-door-portal", "metro-doorway-pockets-grooved",
                     "metro-door-indicators", "metro-d-door-led"):
            obj = bpy.data.objects.get(name)
            if obj:
                bpy.data.objects.remove(obj, do_unlink=True)
        result = upgrade_passenger_doors(stock_cls, bpy.data.materials, doors_only=True)
        if args.save:
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_mainfile(compress=True)
        emit_json({"ok": True, "slug": slug, **result})
        return

    if args.undercarriage_only:
        if kind not in ("cab", "mid"):
            emit_json({"ok": True, "slug": slug, "skipped": True, "reason": f"kind={kind}"})
            return
        from remodel_undercarriage import upgrade_undercarriage
        mats = ensure_upgrade_materials()
        res = upgrade_undercarriage(stock_cls, kind, lamp, mats)
        if args.save:
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_mainfile(compress=True)
        emit_json({"ok": True, "slug": slug, **res})
        return

    if args.bogie_hardware_only:
        if kind not in ("cab", "mid"):
            emit_json({"ok": True, "slug": slug, "skipped": True, "reason": f"kind={kind}"})
            return
        mats = ensure_upgrade_materials()
        for o in list(bpy.data.objects):
            if o.type == "MESH" and o.name == "metro-bogie-hardware":
                bpy.data.objects.remove(o, do_unlink=True)
        metals = [mats[name] for name in ("steel", "darkSteel", "trainDark", "doorSatin")]
        frame_hardware(list(bpy.context.scene.objects), metals, mats, soften=False)
        if args.save:
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_mainfile(compress=True)
        bh = bpy.data.objects.get("metro-bogie-hardware")
        emit_json({"ok": True, "slug": slug, "bogie_hardware_tris": triangle_count([bh]) if bh else 0})
        return

    if args.hvac_only:
        if kind not in ("cab", "mid") or stock_cls not in ("A", "B", "C", "D", "L"):
            emit_json({"ok": True, "slug": slug, "skipped": True, "reason": f"stock={stock_cls},kind={kind}"})
            return
        mats = ensure_upgrade_materials()
        if stock_cls == "L":
            from remodel_l_cab import build_l_cab_hvac
            build_l_cab_hvac(lamp, mats)
        else:
            from remodel_ab_hvac import build_ab_hvac
            build_ab_hvac(stock_cls, lamp, mats, kind=kind)
        if args.save:
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_mainfile(compress=True)
        all_meshes = [o for o in bpy.data.objects if o.type == "MESH"]
        emit_json({"ok": True, "slug": slug, "stock": stock_cls, "kind": kind,
                   "meshes": len(all_meshes), "triangles": triangle_count(all_meshes)})
        return

    if args.front_bumper_coupler_only:
        if kind != "cab" or stock_cls == "D":
            emit_json({"ok": True, "slug": slug, "skipped": True, "reason": f"stock={stock_cls},kind={kind}"})
            return
        mats = ensure_upgrade_materials()
        metals = [mats[name] for name in ("steel", "darkSteel", "trainDark", "doorSatin")]
        merged_beams = merge_overlapping_underframe_beams()
        if stock_cls in ("A", "B"):
            build_bumper_anti_climbers(stock_cls, lamp, mats)
        detail_cab_coupler(list(bpy.context.scene.objects), metals, mats)
        if args.save:
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_mainfile(compress=True)
        all_meshes = [o for o in bpy.data.objects if o.type == "MESH"]
        emit_json({"ok": True, "slug": slug, "stock": stock_cls, "lamp": lamp,
                   "merged_beams": merged_beams, "meshes": len(all_meshes), "triangles": triangle_count(all_meshes)})
        return

    if args.partition_fittings_only:
        if kind != "cab":
            emit_json({"ok": True, "slug": slug, "skipped": True, "reason": f"kind={kind}"})
            return
        for o in list(bpy.data.objects):
            if o.type == "MESH" and o.name == "metro-cab-partition-fittings":
                bpy.data.objects.remove(o, do_unlink=True)
        mats = ensure_upgrade_materials()
        passenger_end_fittings(stock_cls, lamp, mats)
        cab_rear_bulkhead_panels(stock_cls, lamp, mats)
        if args.save:
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_mainfile(compress=True)
        all_meshes = [o for o in bpy.data.objects if o.type == "MESH"]
        emit_json({"ok": True, "slug": slug, "stock": stock_cls, "lamp": lamp,
                   "meshes": len(all_meshes), "triangles": triangle_count(all_meshes)})
        return

    if args.cab_rear_and_lining_only:
        if kind not in ("cab", "mid"):
            emit_json({"ok": True, "slug": slug, "skipped": True, "reason": f"kind={kind}"})
            return
        mats = ensure_upgrade_materials()
        lining_stats = fix_interior_livery_materials(stock_cls, mats)
        rear_stats = {}
        if kind == "cab":
            rear_stats = cab_rear_bulkhead_panels(stock_cls, lamp, mats)
        if args.save:
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_mainfile(compress=True)
        all_meshes = [o for o in bpy.data.objects if o.type == "MESH"]
        emit_json({"ok": True, "slug": slug, "stock": stock_cls, "kind": kind, "lamp": lamp,
                   **lining_stats, **rear_stats,
                   "meshes": len(all_meshes), "triangles": triangle_count(all_meshes)})
        return

    if args.d_headlights_only:
        if stock_cls != "D" or kind != "cab":
            emit_json({"ok": True, "slug": slug, "skipped": True})
            return
        mats = ensure_upgrade_materials()
        upgrade_d_headlights(lamp, mats)
        _rebuild_d_quarter_seals(lamp, mats)
        if args.save:
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_mainfile(compress=True)
        all_meshes = [o for o in bpy.data.objects if o.type == "MESH"]
        emit_json({"ok": True, "slug": slug, "lamp": lamp, "meshes": len(all_meshes), "triangles": triangle_count(all_meshes)})
        return

    if args.door_guides_and_piping_only:
        if kind not in ("cab", "mid"):
            emit_json({"ok": True, "slug": slug, "skipped": True, "reason": f"kind={kind}"})
            return
        mats = ensure_upgrade_materials()
        profile_fn = sample_bodyside_profile(stock_cls)
        door_objs = [o for o in bpy.data.objects if o.type == "MESH" and DOOR_NAME_RE.search(o.name)]
        bays = list(door_bays(door_objs, stock_cls))

        for o in list(bpy.data.objects):
            if o.type == "MESH" and o.name == "metro-door-guides":
                bpy.data.objects.remove(o, do_unlink=True)
        body_col = ensure_collection("TrainBody")
        pocket_mats = [mats[k] for k in ("trainBody", "darkSteel", "rubber", "doorSatin", "cabinLining", "cabinLight")]
        tracks = bmesh.new()
        for cx, dw, single, side, leaves in bays:
            operator_tracks(tracks, cx, dw, profile_fn, stock_cls, side, leaves)
        finish_operator_tracks(tracks, pocket_mats, body_col)

        removed_pads = 0
        fitted_hangers = 0
        if stock_cls != "D":
            removed_pads = _strip_floating_jacking_pads()
            fitted_hangers = _fit_tank_hangers(list(bpy.context.scene.objects))

        if args.save:
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_mainfile(compress=True)
        all_meshes = [o for o in bpy.data.objects if o.type == "MESH"]
        emit_json({"ok": True, "slug": slug, "removed_pad_islands": removed_pads,
                   "fitted_hangers": fitted_hangers,
                   "meshes": len(all_meshes), "triangles": triangle_count(all_meshes)})
        return

    if args.door_header_only:
        if kind not in ("cab", "mid"):
            emit_json({"ok": True, "slug": slug, "skipped": True, "reason": f"kind={kind}"})
            return
        mats = ensure_upgrade_materials()
        profile_fn = sample_bodyside_profile(stock_cls)
        door_objs = [o for o in bpy.data.objects if o.type == "MESH" and DOOR_NAME_RE.search(o.name)]
        bays = list(door_bays(door_objs, stock_cls))

        # 1. Rebuild metro-door-guides with coplanar-free offsets
        for o in list(bpy.data.objects):
            if o.type == "MESH" and o.name == "metro-door-guides":
                bpy.data.objects.remove(o, do_unlink=True)
        body_col = ensure_collection("TrainBody")
        pocket_mats = [mats[k] for k in ("trainBody", "darkSteel", "rubber", "doorSatin", "cabinLining", "cabinLight")]
        tracks = bmesh.new()
        for cx, dw, single, side, leaves in bays:
            operator_tracks(tracks, cx, dw, profile_fn, stock_cls, side, leaves)
        finish_operator_tracks(tracks, pocket_mats, body_col)

        # 2. Lift top ring of metro-doorway-pockets-grooved (2.598 -> 2.6115 m) in-place
        pocket = bpy.data.objects.get("metro-doorway-pockets-grooved")
        lifted = 0
        if pocket and pocket.type == "MESH":
            dy_top = profile_fn(2.6115) - profile_fn(2.598)
            for v in pocket.data.vertices:
                if abs(v.co.z - 2.598) < 2e-4:
                    v.co.z = 2.6115
                    if abs(dy_top) > 1e-6:
                        v.co.y += math.copysign(dy_top, v.co.y)
                    lifted += 1
            pocket.data.update()

        # 3. Rebuild metro-pillar-fittings (window-bay cant-rail reveal, strictly inboard)
        for o in list(bpy.data.objects):
            if o.type == "MESH" and o.name == "metro-pillar-fittings":
                bpy.data.objects.remove(o, do_unlink=True)
        objects = [o for o in bpy.data.objects if o.type == "MESH"]
        ends = []
        for wall in objects:
            if wall.name.startswith("car-end-bulkhead"):
                lo, hi = world_bounds([wall])
                ends.append(lo[0] if lo[0] < 0 else hi[0])
        col = ensure_collection("PassengerInterior")
        _build_pillar_fittings(stock_cls, kind, lamp, objects, ends, mats, col)

        if args.save:
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_mainfile(compress=True)
        emit_json({"ok": True, "slug": slug, "lifted_pocket_verts": lifted})
        return

    if args.cab_only:
        if kind != "cab" or "metro_cab_anchor_x" not in scene:
            raise ValueError("Cab-only refresh requires an upgraded cab")
        for obj in list(bpy.data.objects):
            if obj.get("metro_upgrade_v1") and obj.name in {
                "driver-cab-seat", "metro-driver-cab-console-hero",
                "metro-cab-instruments", "metro-driver-cab-micro-controls",
            }:
                bpy.data.objects.remove(obj, do_unlink=True)
        result = upgrade_driver_cab(stock_cls, lamp, ensure_upgrade_materials())
        if not result["driver_cab"]:
            raise ValueError("Missing driver cab anchors")
        if args.save:
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_mainfile(compress=True)
        emit_json(result)
        return

    if kind == "gangway":
        form_gangway(stock_cls)
        if args.save:
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_mainfile(compress=True)
        emit_json({"ok":True,"slug":slug,"kind":kind})
        return
    if kind not in ("cab", "mid"):
        emit_json({"ok": True, "slug": slug, "skipped": True, "reason": f"kind={kind}"})
        return

    cleaned = cleanup_previous_upgrades()
    widen_base(stock_cls,kind,lamp)
    if stock_cls == "D" and kind == "cab":
        drop_d_nose(lamp)
    mats = ensure_upgrade_materials()
    if stock_cls == "L" and kind == "cab":
        from remodel_l_cab import remodel_l_cab_layout
        remodel_l_cab_layout(lamp, mats, sample_bodyside_profile(stock_cls))
    detail_exterior_equipment(mats)
    build_passenger_displays()
    build_floor_finishes()

    if stock_cls == "D" and kind == "cab":
        fit_d_bulkhead(lamp)
    upgrade_interior(stock_cls, kind, lamp, mats)
    door_res = upgrade_passenger_doors(stock_cls, mats)
    crew_res = {"crew_doors": 0}
    cab_res = {"driver_cab": False}
    if kind == "cab":
        if stock_cls == "A":
            for o in list(bpy.data.objects):
                if o.type == "MESH" and o.name.split(".")[0] == "a-cab-bumper-panel-seam":
                    bpy.data.objects.remove(o, do_unlink=True)
        if stock_cls in ("A", "B"):
            build_bumper_anti_climbers(stock_cls, lamp, mats)
        passenger_end_fittings(stock_cls, lamp, mats)
        cab_rear_bulkhead_panels(stock_cls, lamp, mats)
        if stock_cls in ("A", "B"):
            end_bench_windows(stock_cls, lamp, mats)
        if stock_cls == "C":
            cab_side_lights(mats)
        crew_res = upgrade_crew_doors(stock_cls, lamp, mats)
        cab_res = upgrade_driver_cab(stock_cls, lamp, mats)
        if stock_cls=="D" and not scene.get("metro_d_entry_v1"):
            refine_d_cab(lamp,mats)

    if stock_cls == "D" and scene.get("metro_surfaces_v1") and not scene.get("metro_d_entry_v1"):
        # Re-seat the regenerated door skirts and window band on the polished shell.
        from polish_surfaces import fit_d_inserts
        fit_d_inserts()

    fix_interior_livery_materials(stock_cls, mats)

    # Pack all generated textures into the .blend so it remains 100% self-contained
    try:
        bpy.ops.file.pack_all()
    except Exception:
        pass

    scene["metro_hero_upgrade_v1"] = True

    if args.save:
        bpy.context.preferences.filepaths.save_version = 0
        bpy.ops.wm.save_mainfile(compress=True)

    all_meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    mn, mx = world_bounds(all_meshes)

    emit_json({
        "ok": True,
        "slug": slug,
        "stock": stock_cls,
        "kind": kind,
        "cleaned_prev": cleaned,
        "doors": door_res,
        "crew": crew_res,
        "cab": cab_res,
        "meshes": len(all_meshes),
        "triangles": triangle_count(all_meshes),
        "boundsMin": mn,
        "boundsMax": mx,
    })


if __name__ == "__main__":
    main()
