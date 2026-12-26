"""Upgrade Blender 5.3 train .blend models to match real metro & Class 700/0 reference quality:
  1. Non-flat deeply recessed driver crew doors (real cut opening in cab-shell & lining,
     stepped rounded pocket, recessed drop-window, recessed aft grab-handle cavity,
     recessed latch cup, and twin recessed under-door boarding stirrup steps).
  2. Grooved recessed passenger doorways & sculpted multi-material plug-door leaves
     (rebuilds Train*DoorNN in place with exact curved bodyside profile, chamfered perimeter
     reveal grooves, true pierced rounded-corner window + stepped rubber gaskets, central
     meeting-edge rubber nosing, interior finger-pull pocket, grooved double kick-plate,
     service lock plate, exterior top rain-gutter drip rails, grooved threshold sills, and
     interior door-post brushed-metal grab handles — while cleaning up orphaned sub-meshes).
  3. High-detail Class 700/0-inspired wrap-around driver cab interior (sculpted horseshoe
     console desk, dark anti-glare brow, 5 angled instrument pods with packed high-res
     procedural MFD display atlas, analog air-brake gauge, red mushroom emergency stop
     with yellow safety collar, master power/brake controller, illuminated pushbuttons &
     rotary switches in DetailHighOnly, treadplate footwell + deadman pedals, contoured
     bolstered driver seat with armrests, green recessed grab handle, yellow HV placard,
     blue crew rail, and louvered HVAC vents).

Idempotent: safe to re-run on already upgraded .blend files.
"""

import argparse
import math
import os
import sys
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    CABIN_FLOOR_Z,
    DOOR_NAME_RE,
    STOCK_SPECS,
    emit_json,
    ensure_collection,
    move_to_collection,
    parse_script_args,
    triangle_count,
    world_bounds,
)


# ---------------------------------------------------------------------------
# Procedural Packed Cockpit Textures (zero external dependencies)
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


def _set_px(buf, w, h, x, y, rgba):
    if 0 <= x < w and 0 <= y < h:
        idx = (y * w + x) * 4
        buf[idx] = rgba[0]
        buf[idx + 1] = rgba[1]
        buf[idx + 2] = rgba[2]
        buf[idx + 3] = rgba[3]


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


def _stroke_rect(buf, w, h, x0, y0, x1, y1, rgba, t=2):
    _fill_rect(buf, w, h, x0, y0, x1, y0 + t, rgba)
    _fill_rect(buf, w, h, x0, y1 - t, x1, y1, rgba)
    _fill_rect(buf, w, h, x0, y0, x0 + t, y1, rgba)
    _fill_rect(buf, w, h, x1 - t, y0, x1, y1, rgba)


def _draw_line(buf, w, h, x0, y0, x1, y1, rgba, thickness=2):
    dx = x1 - x0
    dy = y1 - y0
    steps = max(1, int(max(abs(dx), abs(dy)) * 1.5))
    r = max(0, thickness // 2)
    for i in range(steps + 1):
        t = i / steps
        cx = int(round(x0 + dx * t))
        cy = int(round(y0 + dy * t))
        for oy in range(-r, r + 1):
            for ox in range(-r, r + 1):
                _set_px(buf, w, h, cx + ox, cy + oy, rgba)


def _draw_circle(buf, w, h, cx, cy, rad, rgba, fill=True, thickness=2):
    r_out = rad + thickness * 0.5
    r_in = max(0.0, rad - thickness * 0.5)
    for y in range(max(0, int(cy - r_out - 1)), min(h, int(cy + r_out + 2))):
        dy = y - cy
        for x in range(max(0, int(cx - r_out - 1)), min(w, int(cx + r_out + 2))):
            dx = x - cx
            d = math.hypot(dx, dy)
            if fill:
                if d <= rad:
                    _set_px(buf, w, h, x, y, rgba)
            else:
                if r_in <= d <= r_out:
                    _set_px(buf, w, h, x, y, rgba)


def _draw_arc(buf, w, h, cx, cy, rad, a0_deg, a1_deg, rgba, thickness=4):
    steps = max(32, int(abs(a1_deg - a0_deg) * 1.5))
    r_half = max(1, thickness // 2)
    for i in range(steps + 1):
        ang = math.radians(a0_deg + (a1_deg - a0_deg) * (i / steps))
        px = int(round(cx + math.cos(ang) * rad))
        py = int(round(cy + math.sin(ang) * rad))
        for oy in range(-r_half, r_half + 1):
            for ox in range(-r_half, r_half + 1):
                if ox * ox + oy * oy <= r_half * r_half + 1:
                    _set_px(buf, w, h, px + ox, py + oy, rgba)


def _create_packed_image(name, w, h, pixels):
    old = bpy.data.images.get(name)
    if old is not None:
        bpy.data.images.remove(old)
    img = bpy.data.images.new(name, width=w, height=h, alpha=False, float_buffer=False)
    img.pixels.foreach_set(pixels)
    img.update()
    img.pack()
    return img


def build_cockpit_textures():
    """Synthesize and pack crisp Class 700/0-inspired MFD atlas, air-brake gauge, HV placard, and checklist."""
    # 1. MFD 4-Screen Atlas (1024 x 384, UV.x in [0..0.25], [0.25..0.5], [0.5..0.75], [0.75..1.0])
    W, H = 1024, 384
    bg = (0.025, 0.055, 0.11, 1.0)
    hdr = (0.06, 0.16, 0.30, 1.0)
    panel = (0.04, 0.095, 0.18, 1.0)
    cyan = (0.18, 0.78, 0.96, 1.0)
    blue = (0.12, 0.45, 0.85, 1.0)
    green = (0.15, 0.82, 0.42, 1.0)
    amber = (0.95, 0.72, 0.10, 1.0)
    red = (0.92, 0.20, 0.18, 1.0)
    white = (0.92, 0.95, 0.99, 1.0)
    dim = (0.18, 0.28, 0.42, 1.0)

    buf = _new_canvas(W, H, bg)

    # Panel dividers + common headers & bottom F-key bars
    for q in range(4):
        qx = q * 256
        _fill_rect(buf, W, H, qx + 6, H - 36, qx + 250, H - 8, hdr)
        _stroke_rect(buf, W, H, qx + 4, 6, qx + 252, H - 6, dim, 2)
        # Softkey legend cells at bottom (y in [12..38])
        for k in range(6):
            kx = qx + 10 + k * 39
            _fill_rect(buf, W, H, kx, 12, kx + 34, 34, (0.08, 0.15, 0.25, 1.0))
            _stroke_rect(buf, W, H, kx, 12, kx + 34, 34, blue, 1)
            _fill_rect(buf, W, H, kx + 7, 21, kx + 27, 25, cyan)
        # Header title bar graphics
        _fill_rect(buf, W, H, qx + 14, H - 25, qx + 95, H - 17, white)
        _fill_rect(buf, W, H, qx + 195, H - 25, qx + 240, H - 17, cyan)

    # --- Quadrant 0: TCMS Train Consist Status ---
    qx = 0
    _fill_rect(buf, W, H, qx + 12, 222, qx + 244, 336, panel)
    _stroke_rect(buf, W, H, qx + 12, 222, qx + 244, 336, blue, 2)
    # 6-car train consist diagram
    for c in range(6):
        cx0 = qx + 20 + c * 36
        _fill_rect(buf, W, H, cx0, 268, cx0 + 31, 304, (0.09, 0.24, 0.44, 1.0))
        _stroke_rect(buf, W, H, cx0, 268, cx0 + 31, 304, cyan, 2)
        # Windows
        for wi in range(3):
            _fill_rect(buf, W, H, cx0 + 4 + wi * 8, 286, cx0 + 10 + wi * 8, 297, white)
        # Green door closed status dots
        _fill_rect(buf, W, H, cx0 + 6, 256, cx0 + 14, 263, green)
        _fill_rect(buf, W, H, cx0 + 18, 256, cx0 + 26, 263, green)
    # System health telemetry rows below consist
    for row in range(5):
        ry = 196 - row * 28
        _fill_rect(buf, W, H, qx + 16, ry, qx + 240, ry + 18, panel)
        _fill_rect(buf, W, H, qx + 22, ry + 6, qx + 90, ry + 12, white)
        bar_w = 55 + ((row * 29) % 75)
        col = green if row < 3 else (cyan if row == 3 else amber)
        _fill_rect(buf, W, H, qx + 110, ry + 5, qx + 110 + bar_w, ry + 13, col)

    # --- Quadrant 1: Traction / Brake / HVAC Telemetry ---
    qx = 256
    _fill_rect(buf, W, H, qx + 14, 240, qx + 242, 334, panel)
    for c in range(6):
        bx = qx + 26 + c * 34
        # Vertical power bar
        bar_h = 34 + ((c * 19 + 25) % 48)
        _fill_rect(buf, W, H, bx, 252, bx + 18, 322, (0.03, 0.07, 0.13, 1.0))
        _fill_rect(buf, W, H, bx + 2, 254, bx + 16, 254 + bar_h, cyan if c % 2 == 0 else green)
    # Diagnostic table
    for r in range(6):
        ry = 208 - r * 26
        _fill_rect(buf, W, H, qx + 14, ry, qx + 122, ry + 18, panel)
        _fill_rect(buf, W, H, qx + 130, ry, qx + 242, ry + 18, panel)
        _fill_rect(buf, W, H, qx + 20, ry + 6, qx + 76, ry + 12, white)
        _fill_rect(buf, W, H, qx + 86, ry + 6, qx + 114, ry + 12, green if r != 4 else amber)
        _fill_rect(buf, W, H, qx + 136, ry + 6, qx + 196, ry + 12, white)
        _fill_rect(buf, W, H, qx + 206, ry + 6, qx + 234, ry + 12, cyan)

    # --- Quadrant 2: ETCS Speedometer Dial (Hero Center Screen!) ---
    qx = 512
    cx, cy = qx + 136, 200
    # Target distance vertical bar on left
    _fill_rect(buf, W, H, qx + 16, 68, qx + 36, 326, panel)
    _stroke_rect(buf, W, H, qx + 16, 68, qx + 36, 326, dim, 2)
    _fill_rect(buf, W, H, qx + 19, 72, qx + 33, 254, green)
    # Speedometer dial background
    _draw_circle(buf, W, H, cx, cy, 102, (0.03, 0.07, 0.14, 1.0), fill=True)
    _draw_arc(buf, W, H, cx, cy, 92, -45, 225, dim, thickness=10)
    # Active cyan speed arc & yellow ceiling arc
    _draw_arc(buf, W, H, cx, cy, 92, 55, 225, cyan, thickness=9)
    _draw_arc(buf, W, H, cx, cy, 92, 15, 55, amber, thickness=9)
    _draw_arc(buf, W, H, cx, cy, 92, -45, 15, red, thickness=7)
    # Radial tick marks around 270° sweep
    for t in range(13):
        ang = math.radians(225 - t * 22.5)
        r0 = 74 if t % 2 == 0 else 80
        r1 = 96
        _draw_line(
            buf, W, H,
            cx + math.cos(ang) * r0, cy + math.sin(ang) * r0,
            cx + math.cos(ang) * r1, cy + math.sin(ang) * r1,
            white, 3 if t % 2 == 0 else 2,
        )
    # Crisp glowing white speedometer needle pointing at ~78 km/h (angle 55 deg)
    n_ang = math.radians(55)
    _draw_line(buf, W, H, cx, cy, cx + math.cos(n_ang) * 76, cy + math.sin(n_ang) * 76, white, 4)
    _draw_circle(buf, W, H, cx, cy, 18, (0.09, 0.18, 0.30, 1.0), fill=True)
    _draw_circle(buf, W, H, cx, cy, 18, cyan, fill=False, thickness=2)
    # Digital speed readout box at bottom of dial
    _fill_rect(buf, W, H, cx - 34, 62, cx + 34, 96, (0.05, 0.14, 0.26, 1.0))
    _stroke_rect(buf, W, H, cx - 34, 62, cx + 34, 96, cyan, 2)
    _fill_rect(buf, W, H, cx - 20, 74, cx + 20, 84, white)

    # --- Quadrant 3: DAS Route & Station Timetable ---
    qx = 768
    _fill_rect(buf, W, H, qx + 14, 290, qx + 242, 336, blue)
    _fill_rect(buf, W, H, qx + 24, 308, qx + 145, 320, white)
    _fill_rect(buf, W, H, qx + 185, 308, qx + 232, 320, amber)
    # Vertical route line + 6 station rows
    _fill_rect(buf, W, H, qx + 30, 62, qx + 34, 276, cyan)
    for st in range(6):
        sy = 262 - st * 38
        if st == 1:
            _fill_rect(buf, W, H, qx + 14, sy - 12, qx + 242, sy + 14, (0.08, 0.24, 0.44, 1.0))
        _draw_circle(buf, W, H, qx + 32, sy, 6, green if st == 0 else (cyan if st == 1 else white), fill=True)
        _fill_rect(buf, W, H, qx + 48, sy - 3, qx + 150 + (st * 11) % 30, sy + 4, white if st <= 2 else dim)
        _fill_rect(buf, W, H, qx + 200, sy - 3, qx + 234, sy + 4, amber if st == 1 else cyan)

    mfd_img = _create_packed_image("MetroCabMFDAtlas", W, H, buf)

    # 2. Analog Duplex Air-Brake Pressure Gauge (256 x 256)
    GW = 256
    gbuf = _new_canvas(GW, GW, (0.05, 0.06, 0.08, 1.0))
    gc = GW // 2
    _draw_circle(gbuf, GW, GW, gc, gc, 118, (0.08, 0.09, 0.11, 1.0), fill=True)
    _draw_circle(gbuf, GW, GW, gc, gc, 114, (0.85, 0.87, 0.90, 1.0), fill=False, thickness=3)
    _draw_arc(gbuf, GW, GW, gc, gc, 96, -40, 20, red, thickness=8)
    _draw_arc(gbuf, GW, GW, gc, gc, 96, 20, 220, (0.85, 0.88, 0.92, 1.0), thickness=4)
    for t in range(15):
        ang = math.radians(220 - t * (260.0 / 14.0))
        r0 = 76 if t % 2 == 0 else 84
        _draw_line(
            gbuf, GW, GW,
            gc + math.cos(ang) * r0, gc + math.sin(ang) * r0,
            gc + math.cos(ang) * 102, gc + math.sin(ang) * 102,
            white, 3 if t % 2 == 0 else 2,
        )
    # Red main reservoir needle + yellow brake cylinder needle
    a_red = math.radians(35)
    a_yel = math.radians(118)
    _draw_line(gbuf, GW, GW, gc - math.cos(a_red) * 18, gc - math.sin(a_red) * 18,
               gc + math.cos(a_red) * 84, gc + math.sin(a_red) * 84, red, 4)
    _draw_line(gbuf, GW, GW, gc - math.cos(a_yel) * 16, gc - math.sin(a_yel) * 16,
               gc + math.cos(a_yel) * 76, gc + math.sin(a_yel) * 76, amber, 4)
    _draw_circle(gbuf, GW, GW, gc, gc, 12, (0.72, 0.74, 0.78, 1.0), fill=True)
    gauge_img = _create_packed_image("MetroCabGaugeFace", GW, GW, gbuf)

    # 3. High-Voltage Yellow Hazard Placard (256 x 256)
    HW = 256
    y_col = (0.95, 0.76, 0.04, 1.0)
    blk = (0.04, 0.04, 0.05, 1.0)
    hbuf = _new_canvas(HW, HW, y_col)
    _stroke_rect(hbuf, HW, HW, 8, 8, HW - 8, HW - 8, blk, 5)
    # Equilateral triangle (top vertex at 128, 224; base at y=104)
    _draw_line(hbuf, HW, HW, 128, 224, 52, 104, blk, 8)
    _draw_line(hbuf, HW, HW, 52, 104, 204, 104, blk, 8)
    _draw_line(hbuf, HW, HW, 204, 104, 128, 224, blk, 8)
    # Lightning bolt inside triangle
    _draw_line(hbuf, HW, HW, 134, 196, 114, 156, blk, 6)
    _draw_line(hbuf, HW, HW, 114, 156, 140, 156, blk, 6)
    _draw_line(hbuf, HW, HW, 140, 156, 120, 118, blk, 6)
    # Warning text bars below triangle
    _fill_rect(hbuf, HW, HW, 56, 68, 200, 82, blk)
    _fill_rect(hbuf, HW, HW, 42, 46, 214, 56, blk)
    _fill_rect(hbuf, HW, HW, 68, 28, 188, 38, blk)
    hazard_img = _create_packed_image("MetroCabHazardPlacard", HW, HW, hbuf)

    # 4. Cab Laminated Operating Checklist Sheet (256 x 320)
    CW, CH = 256, 320
    cbuf = _new_canvas(CW, CH, (0.93, 0.94, 0.96, 1.0))
    _stroke_rect(cbuf, CW, CH, 4, 4, CW - 4, CH - 4, (0.65, 0.70, 0.78, 1.0), 3)
    _fill_rect(cbuf, CW, CH, 14, CH - 52, CW - 14, CH - 18, (0.08, 0.24, 0.46, 1.0))
    _fill_rect(cbuf, CW, CH, 24, CH - 40, 156, CH - 30, white)
    # Mini train header graphic
    _fill_rect(cbuf, CW, CH, 18, CH - 108, CW - 18, CH - 64, (0.86, 0.89, 0.93, 1.0))
    for i in range(4):
        _fill_rect(cbuf, CW, CH, 26 + i * 50, CH - 96, 70 + i * 50, CH - 74, (0.14, 0.36, 0.62, 1.0))
    for r in range(9):
        ry = CH - 134 - r * 20
        _fill_rect(cbuf, CW, CH, 22, ry, 34, ry + 10, (0.15, 0.45, 0.78, 1.0))
        _fill_rect(cbuf, CW, CH, 44, ry + 2, 170 + (r * 17) % 55, ry + 8, (0.28, 0.32, 0.38, 1.0))
    check_img = _create_packed_image("MetroCabChecklist", CW, CH, cbuf)

    return mfd_img, gauge_img, hazard_img, check_img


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


def ensure_upgrade_materials():
    """Ensure all cockpit/door PBR materials exist without clobbering runtime-bound material names."""
    mfd_img, gauge_img, hazard_img, check_img = build_cockpit_textures()

    # Upgrade driverCabDisplay in-place with our crisp packed 4-screen MFD atlas!
    ensure_pbr_mat(
        "driverCabDisplay",
        (0.05, 0.12, 0.22, 1.0),
        roughness=0.18,
        metallic=0.05,
        emission_strength=1.25,
        image=mfd_img,
    )

    mats = {
        "trainBody": bpy.data.materials.get("trainBody") or ensure_pbr_mat("trainBody", (0.93, 0.947, 0.973, 1.0), 0.45, 0.05),
        "cabinLining": bpy.data.materials.get("cabinLining") or ensure_pbr_mat("cabinLining", (0.888, 0.888, 0.847, 1.0), 0.65, 0.0),
        "cabinBrushedMetal": bpy.data.materials.get("cabinBrushedMetal") or ensure_pbr_mat("cabinBrushedMetal", (0.45, 0.50, 0.55, 1.0), 0.25, 0.90),
        "rubber": bpy.data.materials.get("rubber") or ensure_pbr_mat("rubber", (0.012, 0.014, 0.018, 1.0), 0.78, 0.04),
        "trainDark": bpy.data.materials.get("trainDark") or ensure_pbr_mat("trainDark", (0.025, 0.030, 0.038, 1.0), 0.45, 0.25),
        "darkSteel": bpy.data.materials.get("darkSteel") or ensure_pbr_mat("darkSteel", (0.055, 0.068, 0.085, 1.0), 0.50, 0.55),
        "steel": bpy.data.materials.get("steel") or ensure_pbr_mat("steel", (0.52, 0.56, 0.60, 1.0), 0.22, 0.92),
        "glass": bpy.data.materials.get("glass") or ensure_pbr_mat("glass", (0.39, 0.68, 0.79, 1.0), 0.06, 0.0),
        "driverCabDisplay": bpy.data.materials["driverCabDisplay"],
        # Dedicated Class 700/0 cockpit materials
        "cabConsoleWhite": ensure_pbr_mat("cabConsoleWhite", (0.86, 0.88, 0.90, 1.0), 0.34, 0.04),
        "cabConsoleSlate": ensure_pbr_mat("cabConsoleSlate", (0.11, 0.13, 0.16, 1.0), 0.42, 0.15),
        "cabSafetyYellow": ensure_pbr_mat("cabSafetyYellow", (0.94, 0.74, 0.04, 1.0), 0.32, 0.05),
        "cabEmergencyRed": ensure_pbr_mat("cabEmergencyRed", (0.82, 0.05, 0.04, 1.0), 0.28, 0.05, (0.9, 0.08, 0.05, 1.0), 0.15),
        "cabButtonBlue": ensure_pbr_mat("cabButtonBlue", (0.08, 0.40, 0.88, 1.0), 0.26, 0.05, (0.12, 0.50, 1.0, 1.0), 0.35),
        "cabButtonGreen": ensure_pbr_mat("cabButtonGreen", (0.08, 0.65, 0.22, 1.0), 0.28, 0.05, (0.12, 0.80, 0.28, 1.0), 0.30),
        "cabButtonAmber": ensure_pbr_mat("cabButtonAmber", (0.96, 0.68, 0.05, 1.0), 0.26, 0.05, (1.0, 0.72, 0.08, 1.0), 0.35),
        "cabGrabGreen": ensure_pbr_mat("cabGrabGreen", (0.04, 0.50, 0.22, 1.0), 0.38, 0.05),
        "cabGrabBlue": ensure_pbr_mat("cabGrabBlue", (0.08, 0.34, 0.72, 1.0), 0.30, 0.25),
        "cabSeatFabric": ensure_pbr_mat("cabSeatFabric", (0.16, 0.19, 0.26, 1.0), 0.84, 0.0),
        "cabGaugeFace": ensure_pbr_mat("cabGaugeFace", (0.9, 0.9, 0.9, 1.0), 0.20, 0.05, emission_strength=0.45, image=gauge_img),
        "cabHazardPlacard": ensure_pbr_mat("cabHazardPlacard", (0.95, 0.85, 0.2, 1.0), 0.42, 0.0, image=hazard_img),
        "cabChecklist": ensure_pbr_mat("cabChecklist", (0.95, 0.95, 0.95, 1.0), 0.55, 0.0, image=check_img),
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


def add_box_to_bm(bm, center, size, mat_idx, rot_euler=(0.0, 0.0, 0.0), bevel=0.0):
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
        res = bmesh.ops.bevel(bm, geom=edges, offset=bevel, offset_type="OFFSET", segments=2, profile=0.5, affect="EDGES", clamp_overlap=True)
        for f in res.get("faces", []):
            f.material_index = mat_idx


def add_cylinder_to_bm(bm, p0, p1, radius, mat_idx, segments=14, cap_ends=True):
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


def project_to_rect(x, z, cx, cz, half_w, half_h):
    """Project direction from (cx, cz) through (x, z) onto outer rectangle boundary."""
    dx = x - cx
    dz = z - cz
    if abs(dx) < 1e-9 and abs(dz) < 1e-9:
        return cx + half_w, cz
    tx = half_w / abs(dx) if abs(dx) > 1e-9 else 1e9
    tz = half_h / abs(dz) if abs(dz) > 1e-9 else 1e9
    t = min(tx, tz)
    return cx + dx * t, cz + dz * t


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

def sample_bodyside_profile(door_objs, stock_cls):
    """Return exact canonical |Y|(z) outer bodyside profile for each stock class (100% deterministic & idempotent)."""
    spec = STOCK_SPECS.get(stock_cls, STOCK_SPECS["A"])
    half_w = spec["width"] * 0.5

    if stock_cls == "D":
        # Exact Type D curved drum bodyside profile (measured from original d-cab-shell & TrainDMidDoor00)
        samples = [
            (0.56, 1.3320),
            (0.59, 1.3642),
            (0.62, 1.4059),
            (0.66, 1.4430),
            (0.70, 1.4816),
            (0.75, 1.5200),
            (0.81, 1.5587),
            (0.92, 1.6026),
            (1.05, 1.6200),
            (1.25, 1.6249),
            (1.45, 1.6350),
            (1.65, 1.6452),
            (1.85, 1.6500),
            (2.30, 1.6500),
            (2.40, 1.6434),
            (2.50, 1.6252),
            (2.58, 1.6001),
            (2.62, 1.5849),
            (2.68, 1.5620),
        ]
    else:
        # Exact A/B/C/L lower tumblehome curve + vertical flat waist (measured from original car-side-skin)
        samples = [
            (0.55, half_w - 0.1950),
            (0.57, half_w - 0.1749),
            (0.61, half_w - 0.1230),
            (0.65, half_w - 0.0920),
            (0.69, half_w - 0.0599),
            (0.75, half_w - 0.0300),
            (0.81, half_w - 0.0124),
            (0.86, half_w - 0.0042),
            (0.91, half_w),
            (2.70, half_w),
        ]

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


# ---------------------------------------------------------------------------
# PILLAR 2: Sculpted Grooved & Recessed Passenger Door Leaves + Pockets
# ---------------------------------------------------------------------------

def build_sculpted_door_leaf(door_obj, profile_fn, is_single, mats):
    """Rebuild Train*DoorNN mesh in-place with curved profile, beveled perimeter groove,
    true pierced rounded-corner window + stepped rubber gaskets, central rubber nosing,
    interior finger-pull recess, grooved double kick-plate, and service lock plate."""
    # Read existing world bounds BEFORE replacing mesh
    pts = [door_obj.matrix_world @ Vector(c) for c in door_obj.bound_box]
    x0 = min(p.x for p in pts)
    x1 = max(p.x for p in pts)
    z0 = min(p.z for p in pts)
    z1 = max(p.z for p in pts)

    side = int(door_obj.get("metro_side", 1 if door_obj.location.y >= 0 else -1))
    open_sign = float(door_obj.get("metro_open_sign", 1.0))
    loc = door_obj.location.copy()

    # Leaf dimensions in world space
    leaf_w = x1 - x0
    cx = (x0 + x1) * 0.5
    cz = (z0 + z1) * 0.5

    # Small clearance gap around the leaf so perimeter groove reads cleanly
    gap_outer = 0.004
    gap_meet = 0.002 if not is_single else 0.004
    # Meeting edge is opposite to open_sign (leaf slides in open_sign direction)
    meet_is_plus_x = (open_sign < 0.0) and (not is_single)
    meet_is_minus_x = (open_sign > 0.0) and (not is_single)

    lx0 = x0 + (gap_meet if meet_is_minus_x else gap_outer)
    lx1 = x1 - (gap_meet if meet_is_plus_x else gap_outer)
    lz0 = z0 + 0.006
    lz1 = z1 - 0.006
    l_cx = (lx0 + lx1) * 0.5
    l_cz = (lz0 + lz1) * 0.5
    l_hw = (lx1 - lx0) * 0.5
    l_hh = (lz1 - lz0) * 0.5

    # Window aperture geometry (tall modern Guangzhou A8 rounded-corner door window)
    win_hw = min(l_hw * 0.64, 0.245)
    win_z0 = max(lz0 + 0.74, 1.34)
    win_z1 = min(lz1 - 0.22, 2.36)
    win_cz = (win_z0 + win_z1) * 0.5
    win_hh = (win_z1 - win_z0) * 0.5
    # Slight bias away from trailing edge so window sits balanced visually
    win_cx = l_cx + (0.012 if meet_is_plus_x else (-0.012 if meet_is_minus_x else 0.0))
    win_rad = min(0.085, win_hw * 0.42)

    # Outer face recessed 12mm inside car bodyside skin (creates unmistakable door groove!)
    RECESS = 0.012
    THICK = 0.044
    BEVEL_INSET = 0.014
    BEVEL_DEPTH = 0.007

    def to_local(wx, wy, wz):
        return Vector((wx - loc.x, wy - loc.y, wz - loc.z))

    waist_y = profile_fn(1.50)

    def y_outer(z, extra_in=0.0):
        return side * (profile_fn(z) - RECESS - extra_in)

    def y_inner(z, extra_out=0.0):
        # Keep the interior door skin cleanly vertical (flat Guangzhou A8 interior plane!) while tapering only if
        # the curved lower exterior skirt gets closer than 18mm to the inner face.
        target_in = waist_y - RECESS - THICK
        max_safe_in = profile_fn(z) - RECESS - 0.018
        return side * (min(target_in, max_safe_in) + extra_out)

    # Material palette for multi-material door leaf
    mat_list = [
        mats["trainBody"],          # 0: outer curved skin
        mats["cabinLining"],        # 1: interior white/cream skin
        mats["rubber"],             # 2: perimeter seal, meeting nosing, stepped window gasket
        mats["glass"],              # 3: recessed transparent door window
        mats["cabinBrushedMetal"],  # 4: interior grooved kick-plate, pull rim, lock plate
        mats["trainDark"],          # 5: dark shadow grooves, pull cavity
    ]

    bm = bmesh.new()

    # Build concentric rings around the window cutout -> beveled perimeter -> outer edge!
    # Use 3 smooth intermediate contour rings between gasket and bevel so curved bodyside profiles
    # (lower tumblehome curve on A/B/C/L and full drum curve on Type D) interpolate smoothly with ZERO chord-cutting!
    ring_glass_xz = rounded_rect_ring(win_cx, win_cz, win_hw - 0.018, win_hh - 0.018, max(0.03, win_rad - 0.018), corner_segs=5)
    ring_gask_out_xz = rounded_rect_ring(win_cx, win_cz, win_hw + 0.016, win_hh + 0.016, win_rad + 0.010, corner_segs=5)
    ring_bevel_xz = [project_to_rect(x, z, l_cx, l_cz, l_hw - BEVEL_INSET, l_hh - BEVEL_INSET) for (x, z) in ring_gask_out_xz]
    ring_edge_xz = [project_to_rect(x, z, l_cx, l_cz, l_hw, l_hh) for (x, z) in ring_gask_out_xz]

    def lerp_ring(ra, rb, t):
        return [(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for a, b in zip(ra, rb)]

    ring_m1_xz = lerp_ring(ring_gask_out_xz, ring_bevel_xz, 0.25)
    ring_m2_xz = lerp_ring(ring_gask_out_xz, ring_bevel_xz, 0.52)
    ring_m3_xz = lerp_ring(ring_gask_out_xz, ring_bevel_xz, 0.78)

    flip_out = (side < 0)
    flip_in = (side > 0)

    # Outer skin rings (outer edge -> chamfer bevel -> 3 smooth curved contour rings -> gasket -> glass seat)
    v_out_edge = [bm.verts.new(to_local(x, y_outer(z, BEVEL_DEPTH), z)) for (x, z) in ring_edge_xz]
    v_out_bev = [bm.verts.new(to_local(x, y_outer(z, 0.0), z)) for (x, z) in ring_bevel_xz]
    v_out_m3 = [bm.verts.new(to_local(x, y_outer(z, 0.0), z)) for (x, z) in ring_m3_xz]
    v_out_m2 = [bm.verts.new(to_local(x, y_outer(z, 0.0), z)) for (x, z) in ring_m2_xz]
    v_out_m1 = [bm.verts.new(to_local(x, y_outer(z, 0.0), z)) for (x, z) in ring_m1_xz]
    v_out_gask_outer = [bm.verts.new(to_local(x, y_outer(z, -0.002), z)) for (x, z) in ring_gask_out_xz]
    v_out_gask_step = [bm.verts.new(to_local(x, y_outer(z, 0.012), z)) for (x, z) in ring_glass_xz]
    v_glass_out = [bm.verts.new(to_local(x, y_outer(z, 0.017), z)) for (x, z) in ring_glass_xz]

    # Inner skin rings
    v_in_edge = [bm.verts.new(to_local(x, y_inner(z, 0.004), z)) for (x, z) in ring_edge_xz]
    v_in_bev = [bm.verts.new(to_local(x, y_inner(z, 0.0), z)) for (x, z) in ring_bevel_xz]
    v_in_m3 = [bm.verts.new(to_local(x, y_inner(z, 0.0), z)) for (x, z) in ring_m3_xz]
    v_in_m2 = [bm.verts.new(to_local(x, y_inner(z, 0.0), z)) for (x, z) in ring_m2_xz]
    v_in_m1 = [bm.verts.new(to_local(x, y_inner(z, 0.0), z)) for (x, z) in ring_m1_xz]
    v_in_gask_outer = [bm.verts.new(to_local(x, y_inner(z, -0.002), z)) for (x, z) in ring_gask_out_xz]
    v_in_gask_step = [bm.verts.new(to_local(x, y_inner(z, 0.014), z)) for (x, z) in ring_glass_xz]
    v_glass_in = [bm.verts.new(to_local(x, y_inner(z, 0.019), z)) for (x, z) in ring_glass_xz]

    # Bridge outer face (trainBody)
    add_bridged_rings(bm, v_out_edge, v_out_bev, 0, flip=flip_out)
    add_bridged_rings(bm, v_out_bev, v_out_m3, 0, flip=flip_out)
    add_bridged_rings(bm, v_out_m3, v_out_m2, 0, flip=flip_out)
    add_bridged_rings(bm, v_out_m2, v_out_m1, 0, flip=flip_out)
    add_bridged_rings(bm, v_out_m1, v_out_gask_outer, 0, flip=flip_out)
    # Outer rubber window gasket (rubber)
    add_bridged_rings(bm, v_out_gask_outer, v_out_gask_step, 2, flip=flip_out)
    add_bridged_rings(bm, v_out_gask_step, v_glass_out, 2, flip=flip_out)

    # Bridge inner face (cabinLining)
    add_bridged_rings(bm, v_in_edge, v_in_bev, 1, flip=flip_in)
    add_bridged_rings(bm, v_in_bev, v_in_m3, 1, flip=flip_in)
    add_bridged_rings(bm, v_in_m3, v_in_m2, 1, flip=flip_in)
    add_bridged_rings(bm, v_in_m2, v_in_m1, 1, flip=flip_in)
    add_bridged_rings(bm, v_in_m1, v_in_gask_outer, 1, flip=flip_in)
    # Inner rubber window gasket (rubber)
    add_bridged_rings(bm, v_in_gask_outer, v_in_gask_step, 2, flip=flip_in)
    add_bridged_rings(bm, v_in_gask_step, v_glass_in, 2, flip=flip_in)

    # Connect outer edge to inner edge around the full perimeter (rubber weatherstrip!)
    add_bridged_rings(bm, v_in_edge, v_out_edge, 2, flip=flip_out)
    # Connect inner & outer glass edge loop (rubber window channel)
    add_bridged_rings(bm, v_glass_out, v_glass_in, 2, flip=flip_out)

    # Fill double-sided recessed glass pane (glass)
    try:
        fg_out = bm.faces.new(v_glass_out if not flip_out else list(reversed(v_glass_out)))
        fg_out.material_index = 3
        fg_in = bm.faces.new(v_glass_in if not flip_in else list(reversed(v_glass_in)))
        fg_in.material_index = 3
    except ValueError:
        pass

    # --- Sculpted Central Meeting-Edge Rubber Nosing (double doors) ---
    if not is_single:
        meet_x = lx1 if meet_is_plus_x else lx0
        nose_dir = 1.0 if meet_is_plus_x else -1.0
        # Multi-segment curved strip following bodyside profile_fn(z)
        z_steps = 12
        nose_w = 0.022
        nose_prof = []
        for s in range(z_steps + 1):
            zt = lz0 + (lz1 - lz0) * (s / z_steps)
            yo = y_outer(zt, 0.002)
            yi = y_inner(zt, 0.002)
            ym = 0.5 * (yo + yi)
            # 6-point rounded rubber nosing section around meeting edge
            ring = [
                bm.verts.new(to_local(meet_x - nose_dir * nose_w, yo + side * 0.002, zt)),
                bm.verts.new(to_local(meet_x + nose_dir * 0.001, yo, zt)),
                bm.verts.new(to_local(meet_x + nose_dir * 0.004, ym, zt)),
                bm.verts.new(to_local(meet_x + nose_dir * 0.001, yi, zt)),
                bm.verts.new(to_local(meet_x - nose_dir * nose_w, yi - side * 0.002, zt)),
            ]
            nose_prof.append(ring)
        for s in range(z_steps):
            r0 = nose_prof[s]
            r1 = nose_prof[s + 1]
            for k in range(len(r0) - 1):
                q = (r0[k], r0[k + 1], r1[k + 1], r1[k])
                if (side < 0) ^ (nose_dir < 0):
                    q = tuple(reversed(q))
                try:
                    f = bm.faces.new(q)
                    f.material_index = 2
                except ValueError:
                    pass

    # --- Interior Door Details (Guangzhou A8 Door Reference) ---
    # 1. Recessed finger-pull grab pocket near meeting edge (z in [1.38, 1.50])
    pull_x = (lx1 - 0.082) if meet_is_plus_x else ((lx0 + 0.082) if meet_is_minus_x else (l_cx - 0.14))
    pull_z = 1.44
    py_in = y_inner(pull_z, 0.0)
    # Brushed metal outer bezel
    add_box_to_bm(bm, to_local(pull_x, py_in - side * 0.003, pull_z), (0.044, 0.008, 0.132), 4, bevel=0.002)
    # Dark recessed finger slot
    add_box_to_bm(bm, to_local(pull_x, py_in - side * 0.0055, pull_z), (0.026, 0.005, 0.106), 5)

    # 2. Grooved double horizontal lower kick-plate & recessed guide rail (z in [0.64, 0.80])
    kick_w = (lx1 - lx0) - 0.045
    for kz, kh, mat_i, dep in [
        (0.670, 0.044, 4, 0.006),
        (0.702, 0.011, 5, 0.007),
        (0.738, 0.042, 4, 0.006),
        (0.770, 0.009, 5, 0.007),
    ]:
        ky = y_inner(kz, 0.0)
        add_box_to_bm(bm, to_local(l_cx, ky - side * dep * 0.5, kz), (kick_w, dep, kh), mat_i)

    # 3. Trailing-corner metallic service lock square plate (just like A8 photo bottom-right, cleanly above lower skirt curve)
    lock_x = (lx0 + 0.085) if meet_is_plus_x else (lx1 - 0.085)
    lock_z = 0.92
    ly_in = y_inner(lock_z, 0.0)
    add_box_to_bm(bm, to_local(lock_x, ly_in - side * 0.004, lock_z), (0.072, 0.008, 0.072), 4, bevel=0.0015)
    add_box_to_bm(bm, to_local(lock_x, ly_in - side * 0.008, lock_z), (0.014, 0.004, 0.022), 5)

    # 4. Subtle exterior lower-waist horizontal trim groove & upper header reveal accent
    for gz in (0.92, 2.48):
        gy = y_outer(gz, 0.0)
        add_box_to_bm(bm, to_local(l_cx, gy + side * 0.001, gz), (kick_w, 0.004, 0.006), 5)

    # Write directly into existing door_obj.data so name, location, and metro_* props remain 100% intact!
    new_mesh = bpy.data.meshes.new(door_obj.name + "_Mesh")
    for m in mat_list:
        new_mesh.materials.append(m)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(new_mesh)
    bm.free()
    set_smooth_by_angle(new_mesh, 38.0)

    old_mesh = door_obj.data
    door_obj.data = new_mesh
    door_obj["metro_upgrade_v1"] = True
    if old_mesh and old_mesh.users == 0:
        bpy.data.meshes.remove(old_mesh)


def upgrade_passenger_doors(stock_cls, mats):
    """Rebuild all passenger door leaves and author grooved recessed doorway pockets, rain gutters & grab rails."""
    door_objs = [o for o in bpy.data.objects if o.type == "MESH" and DOOR_NAME_RE.search(o.name)]
    if not door_objs:
        return {"doors_rebuilt": 0, "doorways": 0}

    profile_fn = sample_bodyside_profile(door_objs, stock_cls)

    # Snapshot all leaf bounds first (before any modifications)
    leaf_meta = []
    for o in door_objs:
        pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
        leaf_meta.append({
            "obj": o,
            "x0": min(p.x for p in pts),
            "x1": max(p.x for p in pts),
            "z0": min(p.z for p in pts),
            "z1": max(p.z for p in pts),
            "side": int(o.get("metro_side", 1 if o.location.y >= 0 else -1)),
        })

    # Group leaves into doorway bays (same side, touching/adjacent in X within 0.08m)
    bays = []
    used = set()
    for i, a in enumerate(leaf_meta):
        if i in used:
            continue
        partner = None
        for j, b in enumerate(leaf_meta):
            if j <= i or j in used or b["side"] != a["side"]:
                continue
            if abs(a["x1"] - b["x0"]) < 0.08 or abs(b["x1"] - a["x0"]) < 0.08:
                partner = j
                break
        if partner is not None:
            b = leaf_meta[partner]
            used.add(i)
            used.add(partner)
            bays.append({
                "leaves": [a["obj"], b["obj"]],
                "is_single": False,
                "side": a["side"],
                "x0": min(a["x0"], b["x0"]),
                "x1": max(a["x1"], b["x1"]),
                "z0": min(a["z0"], b["z0"]),
                "z1": max(a["z1"], b["z1"]),
            })
        else:
            used.add(i)
            bays.append({
                "leaves": [a["obj"]],
                "is_single": True,
                "side": a["side"],
                "x0": a["x0"],
                "x1": a["x1"],
                "z0": a["z0"],
                "z1": a["z1"],
            })

    # Remove orphaned legacy door-leaf sub-meshes detached during initial import
    orphan_prefixes = (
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
        "d-passenger-door-handle",
    )
    removed_orphans = 0
    for o in list(bpy.data.objects):
        if o.type != "MESH" or o.get("metro_upgrade_v1"):
            continue
        low = o.name.lower()
        if any(low.startswith(p) for p in orphan_prefixes):
            bpy.data.objects.remove(o, do_unlink=True)
            removed_orphans += 1

    # Rebuild every Train*DoorNN leaf in place
    for bay in bays:
        for leaf_obj in bay["leaves"]:
            build_sculpted_door_leaf(leaf_obj, profile_fn, bay["is_single"], mats)

    # Build grooved recessed doorway pockets, extruded top rain gutters, and tucked metallic threshold sills
    # (Existing cars already carry interior door-post grab handles & hazard stripes, so we keep those intact!)
    body_col = ensure_collection("TrainBody")

    pocket_mats = [mats["trainBody"], mats["darkSteel"], mats["rubber"], mats["steel"]]
    bm_pockets = bmesh.new()

    for bay in bays:
        side = bay["side"]
        x0, x1 = bay["x0"], bay["x1"]
        z0, z1 = bay["z0"], bay["z1"]
        cx = (x0 + x1) * 0.5
        dw = x1 - x0

        # 1. Stepped curved jamb pocket rails along left & right doorway edges
        z_segs = 10
        for edge_x, dir_x in ((x0, -1.0), (x1, 1.0)):
            for s in range(z_segs):
                za = z0 + (z1 - z0) * (s / z_segs)
                zb = z0 + (z1 - z0) * ((s + 1) / z_segs)
                zm = 0.5 * (za + zb)
                dh = (zb - za) + 0.002
                yp = profile_fn(zm)
                # Stepped outer frame molding (darkSteel) recessed cleanly into doorway jamb
                add_box_to_bm(bm_pockets, (edge_x + dir_x * 0.012, side * (yp - 0.016), zm), (0.026, 0.032, dh), 1)
                # Deep inner pocket rubber gasket behind door leaf
                add_box_to_bm(bm_pockets, (edge_x - dir_x * 0.006, side * (yp - 0.036), zm), (0.018, 0.024, dh), 2)

        # 2. Stepped top header pocket & extruded rain-gutter drip rail (z = z1..z1+0.038)
        yp_top = profile_fn(z1)
        add_box_to_bm(bm_pockets, (cx, side * (yp_top - 0.018), z1 + 0.010), (dw + 0.048, 0.044, 0.022), 1)
        add_box_to_bm(bm_pockets, (cx, side * (yp_top - 0.036), z1 + 0.002), (dw + 0.016, 0.022, 0.014), 2)
        # Extruded rain-gutter drip eyebrow rail (trainBody + dark underside)
        add_box_to_bm(
            bm_pockets,
            (cx, side * (yp_top + 0.008), z1 + 0.032),
            (dw + 0.14, 0.026, 0.018),
            0,
            rot_euler=(side * math.radians(-14.0), 0.0, 0.0),
            bevel=0.003,
        )
        add_box_to_bm(bm_pockets, (cx, side * (yp_top + 0.004), z1 + 0.021), (dw + 0.13, 0.016, 0.007), 1)

        # 3. Grooved metallic threshold sill plate tucked strictly inside lower bodyside curve (never protrudes!)
        yp_bot = profile_fn(z0)
        # Outer edge stays at yp_bot - 0.016; spans inward 90mm to meet CABIN_FLOOR_Z cleanly
        add_box_to_bm(bm_pockets, (cx, side * (yp_bot - 0.061), z0 + 0.026), (dw - 0.01, 0.090, 0.044), 3)
        # Twin recessed dark guide-track grooves along threshold top
        for off_y in (0.030, 0.052):
            add_box_to_bm(bm_pockets, (cx, side * (yp_bot - off_y), z0 + 0.049), (dw - 0.03, 0.008, 0.004), 1)

    create_mesh_object("metro-doorway-pockets-grooved", bm_pockets, pocket_mats, body_col, smooth_angle=35.0)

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


def upgrade_crew_doors(stock_cls, lamp, mats):
    """Replace flat protruding crew-door pancakes on A/B/C/L cabs with true recessed grooved 3D crew doors."""
    scene = bpy.context.scene
    spec = STOCK_SPECS.get(stock_cls)
    if not spec or stock_cls == "D":
        return {"crew_doors": 0}

    half_w = spec["width"] * 0.5
    nose_sign = -1.0 if lamp == "tail" else 1.0

    # Find crew door X/Z bounds from existing crew-door-frame (or cached on scene if re-running!)
    crew_x0 = scene.get("metro_crew_x0")
    crew_x1 = scene.get("metro_crew_x1")
    crew_z0 = scene.get("metro_crew_z0", 0.76)
    crew_z1 = scene.get("metro_crew_z1", 2.56)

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

    # Remove old flat protruding crew door pancakes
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
        for shell_name in ("cab-shell", "driver-cab-lining", "cab-face-paint", "cab-livery-paint"):
            so = bpy.data.objects.get(shell_name)
            if so and so.type == "MESH":
                cut_faces += cut_rectangular_side_opening(so, crew_x0, crew_x1, crew_z0, crew_z1, half_w - 0.22)
        scene["metro_crew_cut_v1"] = True

    # Sample bodyside curve from existing door leaves so lower-skirt curve matches cab-shell
    door_objs = [o for o in bpy.data.objects if o.type == "MESH" and DOOR_NAME_RE.search(o.name)]
    profile_fn = sample_bodyside_profile(door_objs, stock_cls)

    body_col = ensure_collection("TrainBody")
    cab_col = ensure_collection("DriverCab")

    cx = (crew_x0 + crew_x1) * 0.5
    cz = (crew_z0 + crew_z1) * 0.5
    hw = (crew_x1 - crew_x0) * 0.5
    hh = (crew_z1 - crew_z0) * 0.5

    # Build Recessed Crew Door Surround & Boarding Stirrups (TrainBody)
    surr_mats = [mats["trainBody"], mats["darkSteel"], mats["rubber"], mats["steel"], mats["trainDark"]]
    bm_surr = bmesh.new()

    # Build Inset Sculpted Non-Flat Crew Door Panel with Real Pierced Window (DriverCab)
    leaf_mats = [mats["trainBody"], mats["cabinLining"], mats["rubber"], mats["glass"], mats["steel"], mats["trainDark"], mats["cabinBrushedMetal"]]
    bm_leaf = bmesh.new()

    for side in (-1, 1):
        flip_out = (side < 0)
        flip_in = (side > 0)

        # 1. Stepped Outer Surround Pocket bridging outer cab-shell cut -> rounded 48mm deep recessed jamb
        ring_pock_xz = rounded_rect_ring(cx, cz, hw - 0.010, hh - 0.010, 0.068, corner_segs=5)
        ring_collar_xz = [project_to_rect(x, z, cx, cz, hw + 0.032, hh + 0.032) for (x, z) in ring_pock_xz]

        v_col_out = [bm_surr.verts.new((x, side * (profile_fn(z) + 0.003), z)) for (x, z) in ring_collar_xz]
        v_col_lip = [bm_surr.verts.new((x, side * (profile_fn(z) + 0.004), z)) for (x, z) in ring_pock_xz]
        v_pock_mid = [bm_surr.verts.new((x, side * (profile_fn(z) - 0.024), z)) for (x, z) in ring_pock_xz]
        v_pock_deep = [bm_surr.verts.new((x, side * (profile_fn(z) - 0.058), z)) for (x, z) in ring_pock_xz]

        # Outer smooth collar flange (trainBody) sealing cab-shell cut 100% watertight
        add_bridged_rings(bm_surr, v_col_out, v_col_lip, 0, flip=flip_out)
        # Stepped outer reveal wall (darkSteel shadow step)
        add_bridged_rings(bm_surr, v_col_lip, v_pock_mid, 1, flip=flip_out)
        # Deep rubber weatherstrip channel (rubber)
        add_bridged_rings(bm_surr, v_pock_mid, v_pock_deep, 2, flip=flip_out)

        # Top rain-gutter eyebrow above crew door
        yp_top = profile_fn(crew_z1)
        add_box_to_bm(
            bm_surr,
            (cx, side * (yp_top + 0.008), crew_z1 + 0.028),
            (hw * 2.0 + 0.09, 0.024, 0.016),
            0,
            rot_euler=(side * math.radians(-14.0), 0.0, 0.0),
            bevel=0.0025,
        )

        # Recessed aft vertical boarding grab-handle bezel & curved stainless handrail (Guangzhou A8 signature detail!)
        aft_x = cx - nose_sign * (hw + 0.068)
        grab_z0, grab_z1 = 1.12, 1.82
        grab_cz = (grab_z0 + grab_z1) * 0.5
        yp_grab = profile_fn(grab_cz)
        # Proud chamfered dark surround plate + recessed dark slot backing cleanly visible on exterior
        add_box_to_bm(bm_surr, (aft_x, side * (yp_grab + 0.003), grab_cz), (0.058, 0.012, 0.72), 1, bevel=0.003)
        add_box_to_bm(bm_surr, (aft_x, side * (yp_grab + 0.008), grab_cz), (0.036, 0.005, 0.67), 4)
        # Curved stainless tubular handrail standing cleanly proud of the recessed slot
        add_cylinder_to_bm(bm_surr, (aft_x, side * (yp_grab + 0.028), grab_z0 + 0.05), (aft_x, side * (yp_grab + 0.028), grab_z1 - 0.05), 0.011, 3, segments=12)
        add_cylinder_to_bm(bm_surr, (aft_x, side * (yp_grab + 0.028), grab_z0 + 0.05), (aft_x, side * (yp_grab + 0.006), grab_z0 + 0.025), 0.010, 3, segments=10)
        add_cylinder_to_bm(bm_surr, (aft_x, side * (yp_grab + 0.028), grab_z1 - 0.05), (aft_x, side * (yp_grab + 0.006), grab_z1 - 0.025), 0.010, 3, segments=10)

        # Twin recessed under-door boarding footstep stirrups tucked cleanly into lower curved skirt (Guangzhou A8 ref!)
        for st_z in (0.565, 0.665):
            ys = profile_fn(max(st_z, 0.57))
            add_box_to_bm(bm_surr, (cx, side * (ys - 0.018), st_z), (0.34, 0.036, 0.058), 4, bevel=0.003)
            add_box_to_bm(bm_surr, (cx, side * (ys - 0.006), st_z - 0.022), (0.32, 0.024, 0.012), 3, bevel=0.002)

        # 2. Inset Sculpted Non-Flat Crew Door Panel (recessed 18mm inside bodyside!)
        CREW_RECESS = 0.018
        CREW_THICK = 0.038
        door_hw = hw - 0.016
        door_hh = hh - 0.016

        win_hw = min(door_hw * 0.72, 0.175)
        win_z0, win_z1 = 1.66, 2.42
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

        # Double-sided clear glass pane (see right into driver cab!)
        try:
            f1 = bm_leaf.faces.new(vo_gl if not flip_out else list(reversed(vo_gl)))
            f1.material_index = 3
            f2 = bm_leaf.faces.new(vi_gl if not flip_in else list(reversed(vi_gl)))
            f2.material_index = 3
        except ValueError:
            pass

        # Exterior recessed flush latch cup & paddle handle (forward side of crew door)
        latch_x = cx + nose_sign * (door_hw - 0.075)
        latch_z = 1.44
        yo_l = cy_out(latch_z, 0.0)
        add_box_to_bm(bm_leaf, (latch_x, yo_l + side * 0.002, latch_z), (0.068, 0.008, 0.145), 5, bevel=0.002)
        add_box_to_bm(bm_leaf, (latch_x - nose_sign * 0.010, yo_l + side * 0.009, latch_z), (0.024, 0.010, 0.112), 4, bevel=0.0025)

        # Interior crew-door horizontal grab handle + brushed metal kickplate
        yi_l = cy_in(1.36, 0.0)
        add_cylinder_to_bm(bm_leaf, (cx - 0.14, yi_l - side * 0.036, 1.36), (cx + 0.14, yi_l - side * 0.036, 1.36), 0.012, 6, segments=10)
        add_cylinder_to_bm(bm_leaf, (cx - 0.14, yi_l - side * 0.036, 1.36), (cx - 0.14, yi_l, 1.36), 0.011, 6, segments=8)
        add_cylinder_to_bm(bm_leaf, (cx + 0.14, yi_l - side * 0.036, 1.36), (cx + 0.14, yi_l, 1.36), 0.011, 6, segments=8)
        yi_k = cy_in(0.86, 0.0)
        add_box_to_bm(bm_leaf, (cx, yi_k - side * 0.003, 0.86), (door_hw * 1.78, 0.006, 0.13), 6, bevel=0.0015)

    create_mesh_object("metro-crew-door-recessed-surround", bm_surr, surr_mats, body_col, smooth_angle=35.0)
    create_mesh_object("metro-crew-door-recessed-panel", bm_leaf, leaf_mats, cab_col, smooth_angle=35.0)

    return {"crew_doors": 2, "removed_old": removed_old, "cut_faces": cut_faces}


# ---------------------------------------------------------------------------
# PILLAR 3: High-Detail Class 700/0-Inspired Wrap-Around Driver Cab Interior
# ---------------------------------------------------------------------------

def upgrade_driver_cab(stock_cls, lamp, mats):
    """Replace primitive console & seat with a sculpted Class 700/0-grade wrap-around driver cab.
    Hero micro-controls (pushbuttons, rotary knobs, louvers, hazard placard, checklist) go into
    DetailHighOnly (metro_lod_min='high') so Balanced/Low stay lightweight."""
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
    cab_xf = Matrix.Translation(Vector((anchor_x, 0.0, floor_z))) @ (
        Matrix.Rotation(math.pi, 4, "Z") if nose_sign < 0 else Matrix.Identity(4)
    )
    desk_h = desk_z - floor_z  # ~0.71m above cab floor
    seat_lx = (seat_x - anchor_x) * nose_sign  # negative (behind console)
    w_scale = min(1.0, half_y / 1.16)  # gently scale width for narrower Type C / B cabs

    # --- 1. Core Driver Console Desk, Anti-Glare Brow & 5 Instrument Pods (DriverCab - kept in all tiers) ---
    core_mats = [
        mats["cabConsoleWhite"],    # 0
        mats["trainDark"],          # 1
        mats["cabinLining"],        # 2
        mats["driverCabDisplay"],   # 3
        mats["cabGaugeFace"],       # 4
        mats["cabinBrushedMetal"],  # 5
        mats["rubber"],             # 6
        mats["steel"],              # 7
        mats["cabEmergencyRed"],    # 8
        mats["cabSafetyYellow"],    # 9
        mats["cabSeatFabric"],      # 10
        mats["darkSteel"],          # 11
    ]
    bm_core = bmesh.new()
    uv_core = bm_core.loops.layers.uv.new("UVMap")

    # Sculpted curved horseshoe console desk (7-segment wrap-around arc with ergonomic driver knee cutout!)
    # Each station i across Y defines (x_back_driver, x_front_nose, y_coord, z_top_extra)
    desk_pts = [
        (-0.34, 0.14, -1.08 * w_scale, 0.00),  # Far right wing
        (-0.26, 0.24, -0.78 * w_scale, 0.00),  # Right angled wing
        (-0.18, 0.30, -0.44 * w_scale, 0.00),  # Center-right knee transition
        (-0.13, 0.33,  0.00,           0.00),  # Center driver knee well
        (-0.18, 0.30,  0.44 * w_scale, 0.00),  # Center-left knee transition
        (-0.26, 0.24,  0.78 * w_scale, 0.00),  # Left angled wing
        (-0.34, 0.14,  1.08 * w_scale, 0.00),  # Far left wing
    ]
    desk_thick = 0.105
    desk_rings = []
    for xb, xf, yy, ze in desk_pts:
        zt = desk_h + ze
        zb = zt - desk_thick
        # 6-point rounded front-lip profile in XZ
        ring = [
            bm_core.verts.new((xb, yy, zt - 0.015)),
            bm_core.verts.new((xb + 0.018, yy, zt)),
            bm_core.verts.new((xf, yy, zt + 0.025)),
            bm_core.verts.new((xf + 0.02, yy, zb + 0.015)),
            bm_core.verts.new((xb + 0.022, yy, zb)),
            bm_core.verts.new((xb, yy, zb + 0.018)),
        ]
        desk_rings.append(ring)

    for i in range(len(desk_rings) - 1):
        add_bridged_rings(bm_core, desk_rings[i], desk_rings[i + 1], 0, flip=True)
    # Cap both wing ends cleanly
    try:
        f_r = bm_core.faces.new(desk_rings[0])
        f_r.material_index = 0
        f_l = bm_core.faces.new(list(reversed(desk_rings[-1])))
        f_l.material_index = 0
    except ValueError:
        pass

    # Twin sculpted under-desk pedestals + curved lower fascia recess
    for sy in (-0.76 * w_scale, 0.76 * w_scale):
        add_box_to_bm(bm_core, (0.04, sy, desk_h * 0.46), (0.36, 0.26 * w_scale, desk_h * 0.92), 2, bevel=0.018)
    # Front under-desk knee bulkhead
    add_box_to_bm(bm_core, (0.20, 0.0, desk_h * 0.44), (0.08, 1.32 * w_scale, desk_h * 0.88), 11, bevel=0.01)

    # Swept Dark Matte Anti-Glare Glare-Shield Brow above console under windscreen
    brow_rings = []
    brow_pts = [
        (0.08, 0.30, -1.02 * w_scale, desk_h + 0.275),
        (0.16, 0.36, -0.68 * w_scale, desk_h + 0.295),
        (0.20, 0.40,  0.00,           desk_h + 0.305),
        (0.16, 0.36,  0.68 * w_scale, desk_h + 0.295),
        (0.08, 0.30,  1.02 * w_scale, desk_h + 0.275),
    ]
    for xb, xf, yy, zb in brow_pts:
        ring = [
            bm_core.verts.new((xb, yy, zb)),
            bm_core.verts.new((xf, yy, zb + 0.032)),
            bm_core.verts.new((xf, yy, zb + 0.004)),
            bm_core.verts.new((xb + 0.02, yy, zb - 0.024)),
        ]
        brow_rings.append(ring)
    for i in range(len(brow_rings) - 1):
        add_bridged_rings(bm_core, brow_rings[i], brow_rings[i + 1], 1, flip=True)
    try:
        bm_core.faces.new(brow_rings[0]).material_index = 1
        bm_core.faces.new(list(reversed(brow_rings[-1]))).material_index = 1
    except ValueError:
        pass

    # Helper to place an angled instrument pod facing back toward the driver (-X, tilted upward)
    def add_pod(center, width, height, depth, yaw_deg, tilt_deg, face_mat_idx=1, screen_uv=None, gauge=False):
        pod_m = (
            Matrix.Translation(Vector(center))
            @ Matrix.Rotation(math.radians(yaw_deg), 4, "Z")
            @ Matrix.Rotation(math.radians(tilt_deg), 4, "Y")
        )
        # Outer white composite shroud
        ret = bmesh.ops.create_cube(bm_core, size=1.0, matrix=pod_m @ Matrix.Diagonal((depth, width, height, 1.0)))
        vset = set(ret["verts"])
        faces = [f for f in bm_core.faces if all(v in vset for v in f.verts)]
        for f in faces:
            f.material_index = 0
        edges = list({e for f in faces for e in f.edges})
        res = bmesh.ops.bevel(bm_core, geom=edges, offset=0.010, segments=2, profile=0.5, affect="EDGES", clamp_overlap=True)
        for f in res.get("faces", []):
            f.material_index = 0

        # Recessed dark inner bezel facing driver (-X in pod local)
        ret2 = bmesh.ops.create_cube(
            bm_core, size=1.0,
            matrix=pod_m @ Matrix.Translation(Vector((-depth * 0.5 - 0.004, 0.0, 0.0))) @ Matrix.Diagonal((0.012, width - 0.024, height - 0.024, 1.0)),
        )
        vset2 = set(ret2["verts"])
        for f in bm_core.faces:
            if all(v in vset2 for v in f.verts):
                f.material_index = face_mat_idx

        # Optional glowing MFD screen quad (UV-mapped to specific quadrant of MetroCabMFDAtlas!)
        # Record for post-recalc creation (or keep in separate list) so recalc_face_normals NEVER flips single-sided screen normals!
        if screen_uv is not None:
            u0, u1 = screen_uv
            sw = (width - 0.048) * 0.5
            sh = (height - 0.046) * 0.5
            sx = -depth * 0.5 - 0.0135
            # Facing -X: driver's left is +Y, driver's right is -Y! So U=u0 is at +sw (left), U=u1 is at -sw (right)!
            p00 = pod_m @ Vector((sx,  sw, -sh))
            p10 = pod_m @ Vector((sx, -sw, -sh))
            p11 = pod_m @ Vector((sx, -sw,  sh))
            p01 = pod_m @ Vector((sx,  sw,  sh))
            screen_quads.append((p00, p10, p11, p01, u0, 0.02, u1, 0.98, 3))

        # Optional 3D circular Analog Air-Brake Pressure Gauge (on right brake/safety pod)
        if gauge:
            gr = min(height * 0.30, 0.056)
            gx = -depth * 0.5 - 0.013
            gy = 0.048 * w_scale
            gz = 0.022
            # Chrome bezel ring
            g_ring_m = pod_m @ Matrix.Translation(Vector((gx, gy, gz))) @ Matrix.Rotation(math.pi * 0.5, 4, "Y")
            ret_g = bmesh.ops.create_cone(bm_core, cap_ends=True, segments=20, radius1=gr + 0.008, radius2=gr + 0.006, depth=0.012, matrix=g_ring_m)
            vs_g = set(ret_g["verts"])
            for f in bm_core.faces:
                if all(v in vs_g for v in f.verts):
                    f.material_index = 5
            # Record circular UV-mapped dial face for post-recalc addition so normal always faces driver (-X)
            gauge_discs.append((pod_m, gx - 0.0075, gy, gz, gr))

        return pod_m

    screen_quads = []
    gauge_discs = []

    pod_z = desk_h + 0.118
    tilt = 26.0  # tilted smoothly toward driver's eye level and seated flush into curved desk!

    # Pod 1: Far-Left TCMS MFD (UV [0.00..0.25])
    pm_fl = add_pod((0.02,  0.84 * w_scale, pod_z), 0.34 * w_scale, 0.225, 0.085, yaw_deg=-26.0, tilt_deg=tilt, screen_uv=(0.005, 0.245))
    # Pod 2: Inner-Left Auxiliary Switch Panel
    pm_il = add_pod((0.12,  0.48 * w_scale, pod_z), 0.26 * w_scale, 0.220, 0.085, yaw_deg=-13.0, tilt_deg=tilt)
    # Pod 3: Center Triple MFD Cluster (Traction, Speedometer, Route/DAS)
    pm_cl = add_pod((0.17,  0.205 * w_scale, pod_z + 0.006), 0.225 * w_scale, 0.225, 0.088, yaw_deg=-3.0, tilt_deg=tilt, screen_uv=(0.255, 0.495))
    pm_cc = add_pod((0.18,  0.000,           pod_z + 0.008), 0.235 * w_scale, 0.225, 0.088, yaw_deg=0.0,  tilt_deg=tilt, screen_uv=(0.505, 0.745))
    pm_cr = add_pod((0.17, -0.205 * w_scale, pod_z + 0.006), 0.225 * w_scale, 0.225, 0.088, yaw_deg=3.0,  tilt_deg=tilt, screen_uv=(0.755, 0.995))
    # Pod 4: Right Brake & Safety Panel (Analog Air-Brake Gauge + Red Mushroom E-Stop!)
    pm_rt = add_pod((0.06, -0.66 * w_scale, pod_z), 0.44 * w_scale, 0.230, 0.090, yaw_deg=22.0, tilt_deg=tilt, gauge=True)

    # Prominent Red Mushroom EMERGENCY STOP Button + Yellow Safety Collar on Right Pod (kept in all tiers — iconic!)
    estop_m = pm_rt @ Matrix.Translation(Vector((-0.052, -0.105 * w_scale, 0.015))) @ Matrix.Rotation(math.pi * 0.5, 4, "Y")
    # Yellow circular safety collar
    ret_yc = bmesh.ops.create_cone(bm_core, cap_ends=True, segments=18, radius1=0.044, radius2=0.044, depth=0.012, matrix=estop_m)
    vs_yc = set(ret_yc["verts"])
    for f in bm_core.faces:
        if all(v in vs_yc for v in f.verts):
            f.material_index = 9
    # Red mushroom stem + domed cap
    ret_es = bmesh.ops.create_cone(bm_core, cap_ends=True, segments=16, radius1=0.016, radius2=0.028, depth=0.028, matrix=estop_m @ Matrix.Translation(Vector((0.0, 0.0, -0.018))))
    vs_es = set(ret_es["verts"])
    for f in bm_core.faces:
        if all(v in vs_es for v in f.verts):
            f.material_index = 8

    # Master Traction / Brake Controller centered on desk in front of driver
    add_box_to_bm(bm_core, (0.01, 0.0, desk_h + 0.006), (0.14, 0.22, 0.010), 5, bevel=0.002)
    add_box_to_bm(bm_core, (0.01, 0.0, desk_h + 0.012), (0.10, 0.032, 0.008), 6)
    add_cylinder_to_bm(bm_core, (0.01, 0.0, desk_h + 0.012), (-0.015, 0.0, desk_h + 0.105), 0.010, 7, segments=12)
    # Ergonomic sculpted T-handle / ball grip
    add_cylinder_to_bm(bm_core, (-0.015, -0.048, desk_h + 0.108), (-0.015, 0.048, desk_h + 0.108), 0.019, 1, segments=14)

    # Ribbed Metallic Driver Footwell Plate + Twin Deadman Foot Pedals
    add_box_to_bm(bm_core, (-0.18, 0.0, 0.006), (0.64, 0.84 * w_scale, 0.010), 5, bevel=0.002)
    # Twin deadman foot pedals under console
    for py in (-0.14, 0.12):
        add_box_to_bm(bm_core, (0.06, py, 0.062), (0.11, 0.13, 0.020), 6, rot_euler=(0.0, math.radians(-22.0), 0.0), bevel=0.004)
        add_box_to_bm(bm_core, (0.01, py, 0.052), (0.022, 0.12, 0.014), 9, rot_euler=(0.0, math.radians(-22.0), 0.0))

    # Sculpted Ergonomic Driver Seat (Class 700/0 bolstered fabric seat + armrests + accordion boot)
    # Heavy base plate + corrugated rubber suspension accordion boot
    add_box_to_bm(bm_core, (seat_lx, 0.0, 0.018), (0.28, 0.28, 0.026), 11, bevel=0.005)
    for bi in range(4):
        bz = 0.065 + bi * 0.062
        add_box_to_bm(bm_core, (seat_lx, 0.0, bz), (0.19 - 0.02 * (bi % 2), 0.19 - 0.02 * (bi % 2), 0.052), 6, bevel=0.012)
    add_box_to_bm(bm_core, (seat_lx, 0.0, 0.345), (0.34, 0.36, 0.042), 11, bevel=0.008)
    # Contoured bolstered seat pan
    add_box_to_bm(bm_core, (seat_lx + 0.02, 0.0, 0.410), (0.44, 0.44, 0.095), 10, rot_euler=(0.0, math.radians(-4.0), 0.0), bevel=0.032)
    for by in (-0.215, 0.215):
        add_box_to_bm(bm_core, (seat_lx + 0.01, by, 0.442), (0.42, 0.095, 0.085), 10, bevel=0.028)
    # Ergonomic curved lumbar backrest + composite rear shell
    add_box_to_bm(bm_core, (seat_lx - 0.20, 0.0, 0.74), (0.11, 0.43, 0.56), 10, rot_euler=(0.0, math.radians(-11.0), 0.0), bevel=0.035)
    add_box_to_bm(bm_core, (seat_lx - 0.25, 0.0, 0.73), (0.04, 0.41, 0.52), 1, rot_euler=(0.0, math.radians(-11.0), 0.0), bevel=0.016)
    for by in (-0.205, 0.205):
        add_box_to_bm(bm_core, (seat_lx - 0.165, by, 0.72), (0.10, 0.085, 0.48), 10, rot_euler=(0.0, math.radians(-11.0), 0.0), bevel=0.028)
    # Contoured headrest on twin chrome stalks
    for hy in (-0.065, 0.065):
        add_cylinder_to_bm(bm_core, (seat_lx - 0.24, hy, 0.99), (seat_lx - 0.255, hy, 1.07), 0.008, 7, segments=8)
    add_box_to_bm(bm_core, (seat_lx - 0.245, 0.0, 1.13), (0.095, 0.27, 0.165), 10, rot_euler=(0.0, math.radians(-6.0), 0.0), bevel=0.032)
    # Twin folding padded armrests
    for ay in (-0.265, 0.265):
        add_box_to_bm(bm_core, (seat_lx - 0.12, ay, 0.49), (0.045, 0.032, 0.17), 11, bevel=0.006)
        add_box_to_bm(bm_core, (seat_lx + 0.02, ay, 0.59), (0.31, 0.078, 0.056), 10, bevel=0.020)

    # Recalculate normals on solid console & seat geometry FIRST, then append explicitly driver-facing MFD screens & gauge dial!
    bmesh.ops.recalc_face_normals(bm_core, faces=bm_core.faces)
    for (p00, p10, p11, p01, u0, v0, u1, v1, mi) in screen_quads:
        f = add_uv_quad_to_bm(bm_core, uv_core, p00, p10, p11, p01, u0, v0, u1, v1, mi)
        # Ensure normal faces driver (-X in cab local frame)
        if f.normal.x > 0.0:
            f.normal_flip()
    for (pod_m, gx, gy, gz, gr) in gauge_discs:
        segs = 20
        dial_verts = []
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            pt = pod_m @ Vector((gx, gy + math.cos(a) * gr, gz + math.sin(a) * gr))
            dial_verts.append(bm_core.verts.new(pt))
        df = bm_core.faces.new(list(reversed(dial_verts)))
        df.material_index = 4
        for k, loop in enumerate(df.loops):
            a = 2.0 * math.pi * ((segs - 1 - k) / segs)
            loop[uv_core].uv = (0.5 - 0.48 * math.cos(a), 0.5 + 0.48 * math.sin(a))
        if df.normal.x > 0.0:
            df.normal_flip()

    bmesh.ops.transform(bm_core, matrix=cab_xf, verts=bm_core.verts)
    create_mesh_object("metro-driver-cab-console-hero", bm_core, core_mats, cab_col, smooth_angle=38.0, recalc_normals=False)

    # --- 2. High-Tier Micro-Controls & Cab Wall Accents (DetailHighOnly -> metro_lod_min='high') ---
    hi_mats = [
        mats["trainDark"],          # 0
        mats["cabButtonBlue"],      # 1
        mats["cabButtonGreen"],     # 2
        mats["cabButtonAmber"],     # 3
        mats["cabEmergencyRed"],    # 4
        mats["cabConsoleWhite"],    # 5
        mats["steel"],              # 6
        mats["cabinBrushedMetal"],  # 7
        mats["cabGrabGreen"],       # 8
        mats["cabGrabBlue"],        # 9
        mats["cabHazardPlacard"],   # 10
        mats["cabChecklist"],       # 11
        mats["cabSafetyYellow"],    # 12
    ]
    bm_hi = bmesh.new()
    uv_hi = bm_hi.loops.layers.uv.new("UVMap")

    def add_pod_button(pod_m, depth, ly, lz, rad, mat_idx, h=0.012):
        bm_m = pod_m @ Matrix.Translation(Vector((-depth * 0.5 - 0.011, ly, lz))) @ Matrix.Rotation(math.pi * 0.5, 4, "Y")
        ret = bmesh.ops.create_cone(bm_hi, cap_ends=True, segments=12, radius1=rad, radius2=rad * 0.88, depth=h, matrix=bm_m)
        vs = set(ret["verts"])
        for f in bm_hi.faces:
            if all(v in vs for v in f.verts):
                f.material_index = mat_idx

    # Physical F1-F6 softkeys under TCMS & Center MFDs
    for pm, w_pod, n_keys in ((pm_fl, 0.30 * w_scale, 6), (pm_cl, 0.19 * w_scale, 5), (pm_cc, 0.20 * w_scale, 5), (pm_cr, 0.19 * w_scale, 5)):
        for k in range(n_keys):
            ky = w_pod * 0.42 - k * (w_pod * 0.84 / max(1, n_keys - 1))
            add_pod_button(pm, 0.086, ky, -0.095, 0.0085, 0, h=0.008)

    # Inner-Left Aux Switch Pod: 2 rows of 5 switches/indicators (white/amber/red/blue/rotary)
    aux_colors_top = [0, 0, 0, 0, 0]
    aux_colors_bot = [5, 3, 5, 4, 0]
    for k in range(5):
        ky = (0.092 - k * 0.046) * w_scale
        add_pod_button(pm_il, 0.085, ky,  0.036, 0.011, aux_colors_top[k], h=0.016)
        add_pod_button(pm_il, 0.085, ky, -0.036, 0.011, aux_colors_bot[k], h=0.012)

    # Right Brake & Safety Pod: AWS yellow button, red/white indicator lamps, rotary wiper/horn knobs
    for ky, kz, rad, mi, hh in [
        ( 0.140 * w_scale,  0.032, 0.014, 4, 0.014),
        ( 0.140 * w_scale, -0.020, 0.012, 5, 0.012),
        ( 0.055 * w_scale, -0.052, 0.012, 0, 0.018),
        (-0.015 * w_scale, -0.052, 0.012, 0, 0.018),
        (-0.082 * w_scale, -0.055, 0.016, 3, 0.016),
        (-0.155 * w_scale, -0.055, 0.012, 0, 0.018),
    ]:
        add_pod_button(pm_rt, 0.090, ky, kz, rad, mi, h=hh)

    # Left Desk Flat: 3 Blue Door Release/Close Pushbuttons + Headlight Rotary Switch
    for bi, by in enumerate((0.40 * w_scale, 0.46 * w_scale, 0.52 * w_scale)):
        add_cylinder_to_bm(bm_hi, (-0.04, by, desk_h + 0.002), (-0.04, by, desk_h + 0.018), 0.016, 1, segments=12)
    add_cylinder_to_bm(bm_hi, (-0.11, 0.46 * w_scale, desk_h + 0.002), (-0.11, 0.46 * w_scale, desk_h + 0.022), 0.012, 0, segments=10)

    # Right Desk Flat: Yellow AWS Reset Plunger + Red/Amber/Blue Ack Buttons + Horn Lever (cleanly in front of right pod!)
    add_cylinder_to_bm(bm_hi, (-0.21, -0.56 * w_scale, desk_h + 0.002), (-0.21, -0.56 * w_scale, desk_h + 0.030), 0.022, 12, segments=14)
    for by, mi in ((-0.46 * w_scale, 1), (-0.54 * w_scale, 3), (-0.62 * w_scale, 4)):
        add_cylinder_to_bm(bm_hi, (-0.13, by, desk_h + 0.002), (-0.13, by, desk_h + 0.018), 0.015, mi, segments=12)
    # Secondary reverser / horn stub lever on far right desk
    add_cylinder_to_bm(bm_hi, (-0.20, -0.82 * w_scale, desk_h + 0.004), (-0.23, -0.82 * w_scale, desk_h + 0.068), 0.009, 0, segments=10)
    add_cylinder_to_bm(bm_hi, (-0.23, -0.85 * w_scale, desk_h + 0.070), (-0.23, -0.79 * w_scale, desk_h + 0.070), 0.014, 0, segments=10)

    # Ribbed footwell tread strips (anti-slip raised ribs on top of brushed metal deck)
    for ri in range(8):
        rx = -0.42 + ri * 0.072
        add_box_to_bm(bm_hi, (rx, 0.0, 0.013), (0.014, 0.74 * w_scale, 0.005), 0)

    # Louvered side HVAC vent grilles under both console wings
    for sy in (-0.98 * w_scale, 0.98 * w_scale):
        add_box_to_bm(bm_hi, (-0.18, sy, desk_h - 0.24), (0.20, 0.014, 0.15), 7, bevel=0.002)
        for li in range(5):
            add_box_to_bm(bm_hi, (-0.18, sy - (0.008 if sy > 0 else -0.008), desk_h - 0.295 + li * 0.028), (0.17, 0.008, 0.010), 0)

    # Class 700/0 signature left cab cheek details: Recessed Green Emergency Grab Handle, Yellow HV Hazard Placard & Blue Crew Grab Rail
    cheek_y = 1.08 * w_scale
    add_box_to_bm(bm_hi, (-0.08, cheek_y + 0.02, desk_h + 0.24), (0.48, 0.026, 0.52), 5, bevel=0.006)
    add_box_to_bm(bm_hi, (-0.20, cheek_y, desk_h + 0.30), (0.12, 0.024, 0.20), 8, bevel=0.008)
    add_box_to_bm(bm_hi, (-0.20, cheek_y - 0.013, desk_h + 0.30), (0.065, 0.012, 0.13), 0)
    # Diagonal Blue Crew Grab Bar descending along left cheek below the green handle
    add_cylinder_to_bm(bm_hi, (-0.32, cheek_y - 0.036, desk_h - 0.12), (-0.14, cheek_y - 0.036, desk_h + 0.12), 0.013, 9, segments=12)
    add_cylinder_to_bm(bm_hi, (-0.32, cheek_y - 0.036, desk_h - 0.12), (-0.32, cheek_y + 0.01, desk_h - 0.12), 0.011, 0, segments=8)
    add_cylinder_to_bm(bm_hi, (-0.14, cheek_y - 0.036, desk_h + 0.12), (-0.14, cheek_y + 0.01, desk_h + 0.12), 0.011, 0, segments=8)

    # Recalculate solid micro-control normals first, then append UV-mapped Checklist & HV Hazard Placard with guaranteed outward normals!
    bmesh.ops.recalc_face_normals(bm_hi, faces=bm_hi.faces)

    # Laminated Cab Operating Checklist Sheet resting on center-right desk (normal pointing +Z up!)
    ck_m = Matrix.Translation(Vector((-0.02, -0.22 * w_scale, desk_h + 0.009))) @ Matrix.Rotation(math.radians(-6.0), 4, "Z") @ Matrix.Rotation(math.radians(4.0), 4, "Y")
    f_ck = add_uv_quad_to_bm(
        bm_hi, uv_hi,
        ck_m @ Vector((-0.085,  0.072, 0.0)),
        ck_m @ Vector((-0.085, -0.072, 0.0)),
        ck_m @ Vector(( 0.085, -0.072, 0.0)),
        ck_m @ Vector(( 0.085,  0.072, 0.0)),
        0.0, 0.0, 1.0, 1.0, 11,
    )
    if f_ck.normal.z < 0.0:
        f_ck.normal_flip()

    # Yellow High-Voltage Hazard Placard right next to green handle (normal pointing -Y inward toward driver!)
    hz_m = Matrix.Translation(Vector((-0.02, cheek_y - 0.002, desk_h + 0.31)))
    f_hz = add_uv_quad_to_bm(
        bm_hi, uv_hi,
        hz_m @ Vector((-0.064, 0.0, -0.064)),
        hz_m @ Vector(( 0.064, 0.0, -0.064)),
        hz_m @ Vector(( 0.064, 0.0,  0.064)),
        hz_m @ Vector((-0.064, 0.0,  0.064)),
        0.0, 0.0, 1.0, 1.0, 10,
    )
    if f_hz.normal.y > 0.0:
        f_hz.normal_flip()

    bmesh.ops.transform(bm_hi, matrix=cab_xf, verts=bm_hi.verts)
    create_mesh_object("metro-driver-cab-micro-controls", bm_hi, hi_mats, hi_col, lod_min="high", smooth_angle=35.0, recalc_normals=False)

    return {"driver_cab": True, "removed_old": removed_cab}


# ---------------------------------------------------------------------------
# Entry Point
# ---------------------------------------------------------------------------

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
    parser.add_argument("--save", action="store_true")
    args = parser.parse_args(parse_script_args())

    scene = bpy.context.scene
    slug = str(scene.get("metro_train_slug", ""))
    kind = str(scene.get("metro_train_kind", ""))
    stock_cls = str(scene.get("metro_train_stock", ""))
    lamp = str(scene.get("metro_train_lamp", "")) or None

    if kind not in ("cab", "mid"):
        emit_json({"ok": True, "slug": slug, "skipped": True, "reason": f"kind={kind}"})
        return

    cleaned = cleanup_previous_upgrades()
    mats = ensure_upgrade_materials()

    door_res = upgrade_passenger_doors(stock_cls, mats)
    crew_res = {"crew_doors": 0}
    cab_res = {"driver_cab": False}
    if kind == "cab":
        crew_res = upgrade_crew_doors(stock_cls, lamp, mats)
        cab_res = upgrade_driver_cab(stock_cls, lamp, mats)

    # Pack all generated textures into the .blend so it remains 100% self-contained
    try:
        bpy.ops.file.pack_all()
    except Exception:
        pass

    scene["metro_hero_upgrade_v1"] = True

    if args.save:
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
