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
     console desk, dark anti-glare brow, six angled instrument pods with packed high-res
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
import blf
import imbuf
import numpy as np
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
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


def _lettering(pixels, w, h, labels):
    """Render the instrument legends with Blender's bundled font in background mode."""
    layer = imbuf.new((w, h))
    with blf.bind_imbuf(0, layer):
        for x, y, size, text, color in labels:
            blf.size(0, size)
            blf.position(0, x, y, 0)
            blf.color(0, *color)
            blf.draw_buffer(0, text)
    with layer.with_buffer() as buf:
        ink = np.asarray(buf, dtype=np.float32) / 255
        base = np.asarray(pixels, dtype=np.float32).reshape(h, w, 4)
        base[:, :, :3] = base[:, :, :3] * (1 - ink[:, :, 3:]) + ink[:, :, :3]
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

    labels = []
    for i, title in enumerate(("TCMS   /   STATUS", "TRACTION", "ATP    /    SPEED", "SERVICE")):
        x = i * 256
        _fill_rect(buf,W,H,x+8,350,x+248,375,hdr)
        labels.extend([(x+14,355,17,title,white), (x+192,355,16,"AUTO",cyan)])
        for k in range(6):
            _fill_rect(buf,W,H,x+13+k*39,15,x+41+k*39,31,panel)
            labels.append((x+18+k*39,17,14,f"F{k+1}",white))
    for i, title in enumerate(("BRAKE", "AIR", "POWER", "HVAC", "LOAD")):
        y = 196 - i*28
        _fill_rect(buf,W,H,18,y,100,y+18,panel)
        labels.append((22,y+2,15,title,white))
    for i, title in enumerate(("LINE", "MOTOR", "TEMP", "AIR", "BATT", "AUX")):
        y = 208 - i*26
        _fill_rect(buf,W,H,270,y,498,y+18,panel)
        labels.extend([(276,y+2,15,title,white), (376,y+2,15,("1500 V","123 A","38 C","7.5 BAR","110 V","24 V")[i],cyan),
                       (460,y+2,14,"OK",green)])
    for t in range(0,13,2):
        a = math.radians(225-t*22.5)
        labels.append((cx+math.cos(a)*61-9,cy+math.sin(a)*61-5,13,str(t*10),white))
    _fill_rect(buf,W,H,cx-28,67,cx+28,91,panel)
    labels.extend([(cx-13,70,23,"76",white),(cx+42,71,15,"km/h",cyan)])
    _fill_rect(buf,W,H,785,295,1006,330,blue)
    labels.append((795,304,20,"NEXT   /   650 m",white))
    for i, title in enumerate(("River Park","Central","Museum","East Gate","University","Depot")):
        y = 262-i*38
        _fill_rect(buf,W,H,812,y-10,1008,y+11,panel)
        labels.extend([(816,y-6,17,title,white),(960,y-6,15,f"10:{24+i*2}",amber if i==1 else cyan)])
    mfd_img = _create_packed_image("MetroCabMFDAtlas", W, H, _lettering(buf,W,H,labels))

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
    labels = [(101,68,20,"BAR",white)]
    for i in range(8):
        a = math.radians(220-i*260/7)
        labels.append((gc+62*math.cos(a)-8,gc+62*math.sin(a)-7,16,str(i*2),white))
    gauge_img = _create_packed_image("MetroCabGaugeFace", GW, GW, _lettering(gbuf,GW,GW,labels))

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
    hazard_img = _create_packed_image("MetroCabHazardPlacard", HW, HW, _lettering(hbuf,HW,HW,
        [(58,61,35,"DANGER",blk),(42,29,24,"HIGH VOLTAGE",blk)]))

    # 4. Cab Laminated Operating Checklist Sheet (256 x 320)
    CW, CH = 256, 320
    cbuf = _new_canvas(CW, CH, (0.93, 0.94, 0.96, 1.0))
    _stroke_rect(cbuf, CW, CH, 4, 4, CW - 4, CH - 4, (0.65, 0.70, 0.78, 1.0), 3)
    _fill_rect(cbuf, CW, CH, 14, CH - 52, CW - 14, CH - 18, (0.08, 0.24, 0.46, 1.0))
    labels = [(23,278,22,"CAB   /   CHECKS",white)]
    # Mini train header graphic
    _fill_rect(cbuf, CW, CH, 18, CH - 108, CW - 18, CH - 64, (0.86, 0.89, 0.93, 1.0))
    for i in range(4):
        _fill_rect(cbuf, CW, CH, 26 + i * 50, CH - 96, 70 + i * 50, CH - 74, (0.14, 0.36, 0.62, 1.0))
    for r, title in enumerate(("Master key", "Train radio", "Air supply", "Brake test", "Door interlock",
                               "Cab lighting", "Wipers", "Headlights", "Service code")):
        ry = CH - 134 - r * 20
        _fill_rect(cbuf, CW, CH, 22, ry, 34, ry + 10, (0.15, 0.45, 0.78, 1.0))
        labels.append((44,ry,15,title,blk))
    check_img = _create_packed_image("MetroCabChecklist", CW, CH, _lettering(cbuf,CW,CH,labels))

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
        "cabinDoorDecals": bpy.data.materials["cabinDoorDecals"],
        "cabinLight": bpy.data.materials["cabinLight"],
        "doorSatin": ensure_pbr_mat("doorSatin", (.43, .49, .55, 1), .31, .46),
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


def passenger_end_fittings(stock, lamp, mats):
    """Trim both faces of the existing sealed cab partition and close rail ends."""
    col = ensure_collection("PassengerInterior")
    hardware = [mats[k] for k in ("doorSatin", "trainDark", "cabinLining", "cabConsoleSlate",
                                  "cabEmergencyRed", "cabinLight", "cabSafetyYellow")]
    bm = bmesh.new()
    end = -1 if lamp == "tail" else 1
    spec = STOCK_SPECS[stock]
    seam = spec["length"]/2 + spec["cab_extension"] - spec.get("cab_length", 2)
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
            add_cylinder_to_bm(bm,(x,end*.373,z-.048),(x,end*.373,z+.048),.012,0,12)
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
        # recessed louvred return, status lamps and a small no-entry pictogram.
        for s in (-1,1):
            box(s*.681,1.229,.414,.80,.007,.016,0,.007)
            box(s*.681,1.229,.404,.789,.016,.007,2,.003)
            box(s*.681,1.04,.296,.23,.021,.006,3)
            for i in range(9):
                box(s*.681,.94+i*.025,.29,.009,.027,.008,0)
            box(s*.538,1.508,.034,.057,.023,.012,1,.003)
            box(s*.538,1.508,.007,.031,.03,.005,0)
            # The longitudinal handrails end 150 mm short of the partition.
            add_cylinder_to_bm(bm,(end*(seam-.155),s*.52,2.49),(end*seam,s*.52,2.49),.024,0)
            add_cylinder_to_bm(bm,(end*(seam-.016),s*.52,2.49),(end*seam,s*.52,2.49),.045,3)
        box(0,2.19,.224,.244,.032,.009,3,.004)
        add_cylinder_to_bm(bm,(end*(seam-.036),0,2.204),(end*(seam-.041),0,2.204),.083,4,32)
        box(0,2.204,.118,.029,.043,.005,5)
        box(0,2.095,.182,.009,.038,.004,6)
    create_mesh_object("metro-cab-partition-fittings",bm,hardware,col,lod_min="balanced")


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

def sample_bodyside_profile(stock_cls):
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


# ---------------------------------------------------------------------------
# PILLAR 2: Sculpted Grooved & Recessed Passenger Door Leaves + Pockets
# ---------------------------------------------------------------------------

def door_bays(doors, stock_cls):
    """Use the rig's datums, never the last generation's chamfered mesh bounds."""
    scene = bpy.context.scene
    flip = -1 if scene.get("metro_train_lamp") == "tail" and stock_cls == "D" else 1
    for offset, width, single in canonical_doorways(stock_cls, scene["metro_train_kind"]):
        cx = flip * offset
        for side in (-1, 1):
            leaves = [o for o in doors if o["metro_side"] == side and abs(o.location.x - cx) < width / 2]
            if len(leaves) != (1 if single else 2) or (not single and {o["metro_open_sign"] for o in leaves} != {-1, 1}):
                raise ValueError(f"Invalid leaf pairing at {cx} on bank {side}")
            yield cx, width, single, side, leaves


def build_sculpted_door_leaf(obj, profile, stock, bay_x, width, single, side, mats):
    """A single moving mesh. Horizontal sections preserve all four corners at the skirt."""
    sign = int(obj["metro_open_sign"])
    half = width / (2 if single else 4)
    cx = bay_x if single else bay_x + sign * half
    drum = stock == "D"
    waist = STOCK_SPECS[stock]["width"] / 2
    # Imported animation tracks may have been evaluated one frame into the plug.
    obj.location = (bay_x, 0, 0) if drum else (cx, side * (waist - .025), 1.6)
    # DTrainShell and the Unity formation review pose use a longer stroke.
    obj["metro_plug_travel"] = .09 if drum else DOOR_PLUG_TRAVEL
    org = obj.location.copy()
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    mat_list = [mats[k] for k in ("trainBody", "cabinLining", "rubber", "glass",
                                  "cabinBrushedMetal", "trainDark", "doorSatin", "cabinDoorDecals")]

    def point(x, z, depth):
        # Set the D door 6 mm deeper so even its lip clears the platform edge.
        return Vector((x, side * (profile(z) - depth - (.006 if drum else 0)), z)) - org

    def vertex(x, z, depth):
        return bm.verts.new(point(x, z, depth))

    # Compressed edge seals at the meeting stiles and a continuous folded return.
    # Depths are measured inward from the exterior. Even the pull clears the skin
    # after plugging out, with room for the painted line band.
    x0 = cx - half + (.006 if single or sign < 0 else 0)
    x1 = cx + half - (.006 if single or sign > 0 else 0)
    bottom, top = DOOR_SILL_Z + .004, DOOR_HEAD_Z - .004
    a, b = x0 + .019, x1 - .019
    za, zb = 1.16, 2.49
    levels = [bottom, bottom + .012, .61, .65, .69, .72, .75, .81, .86, .91,
              1.05, za, 1.35, 1.6, 1.85, 2.3, 2.4, zb, 2.54, 2.58, top - .012, top]
    prev = None
    for z in levels:
        dz = min(z - bottom, top - z)
        outside, inside = (.019, .041) if dz < .01 else (.012, .048)
        row = [vertex(x, z, depth) for x, depth in (
            (x0, .021), (a, outside), (b, outside), (x1, .021),
            (x1, .040), (b, inside), (a, inside), (x0, .040))]
        if prev:
            for i, material in enumerate((0, 0, 0, 2, 1, 1, 1, 2)):
                if i in (1, 5) and za < z <= zb:
                    continue
                j = (i + 1) % 8
                bm.faces.new((prev[i], prev[j], row[j], row[i])).material_index = material
        else:
            bm.faces.new(row).material_index = 2
        prev = row
    bm.faces.new(prev).material_index = 2

    # The window's rectangular outer loop has matching corners on every ring.
    # Two lips and a narrow bright bead surround a single transparent pane.
    wx = (a + b) / 2
    wz = 1.85
    ww = min(.234, half - .125)
    wh = .488
    window_faces = []
    for interior in (False, True):
        depth = .048 if interior else .012
        step = -1 if interior else 1
        prev = None
        for w, h, radius, z, d, mat in (
            ((b-a)/2, (zb-za)/2, 0, (za+zb)/2, depth, 0),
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
                    points[5+i] = (b,height)
                    points[27-i] = (a,height)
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
    for z, h, d, mat in ((.675,.028,.052,6), (.716,.009,.051,5), (.75,.044,.053,6),
                         (.815,.006,.009,6), (2.503,.005,.009,5)):
        low, high = z - h/2, z + h/2
        base = .045 if d > .03 else .015
        moulding([(a+.012, base), (b-.012, base), (b-.012, d), (a+.012, d)],
                 [low, *(s for s in levels if low < s < high), high], mat)

    pull_x = cx - sign * (half - .063)
    lock_x = cx + sign * (half - .085)
    for x, z, w, h, d, mat in (
        (pull_x, 1.53, .044, .144, .051, 6), (pull_x, 1.53, .026, .117, .053, 5),
        (pull_x+sign*.009, 1.53, .006, .102, .055, 4),
        (lock_x, .977, .066, .078, .052, 6), (lock_x, .977, .012, .022, .054, 5)):
        moulding([(x-w/2,.046),(x+w/2,.046),(x+w/2,d),(x-w/2,d)], [z-h/2,z+h/2], mat)

    # Independent warning decal on each moving stile, facing the aisle.
    bmesh.ops.recalc_face_normals(bm, faces=[f for f in bm.faces if f.material_index != 3])
    bm.normal_update()
    for face, normal_y in window_faces:
        if face.is_valid and face.normal.y * normal_y < 0:
            face.normal_flip()
    u = .25 if sign == -side else .5
    corners = [point(pull_x + side*dx, z, .055) for dx,z in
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


def upgrade_passenger_doors(stock_cls, mats):
    """Rebuild all passenger door leaves and author grooved recessed doorway pockets, rain gutters & grab rails."""
    door_objs = [o for o in bpy.data.objects if o.type == "MESH" and DOOR_NAME_RE.search(o.name)]
    if not door_objs:
        return {"doors_rebuilt": 0, "doorways": 0}

    profile_fn = sample_bodyside_profile(stock_cls)

    bays = list(door_bays(door_objs, stock_cls))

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
    z0, z1 = DOOR_SILL_Z, DOOR_HEAD_Z
    for cx, dw, single, side, leaves in bays:
        for obj in leaves:
            build_sculpted_door_leaf(obj, profile_fn, stock_cls, cx, dw, single, side, mats)

        # One continuous return, stepped in section and curved down to the sill.
        for direction in (-1, 1):
            edge = cx + direction * dw / 2
            prev = None
            for z in (z0, .61, .65, .69, .72, .75, .81, .86, .91, 1.05, 1.35, 1.6,
                      1.85, 2.3, 2.4, 2.49, 2.54, 2.58, z1):
                yp = profile_fn(z)
                section = [(.014, -.002), (.002, -.002), (-.005, .012),
                           (-.005, .048), (-.014, .055), (-.014, .077),
                           (.001, .083), (.006, .083), (.006, .063), (.03, .063)]
                ring = [bm_pockets.verts.new((edge + direction*x, side*(yp-depth), z))
                        for x, depth in section]
                if prev:
                    for i, material in enumerate((1,1,2,2,2,2,4,4,4,1)):
                        j = (i+1) % len(ring)
                        bm_pockets.faces.new((prev[i], prev[j], ring[j], ring[i])).material_index = material
                else:
                    bm_pockets.faces.new(ring).material_index = 1
                prev = ring
            bm_pockets.faces.new(prev).material_index = 1

        # Recessed door operator cover and its diffuser below the route board.
        y = profile_fn(z1) - .113
        add_box_to_bm(bm_pockets, (cx, side*y, 2.654), (dw+.016, .155, .044), 4, bevel=.006)
        add_box_to_bm(bm_pockets, (cx, side*(y-.031), 2.633), (dw*.66, .054, .009), 1)
        add_box_to_bm(bm_pockets, (cx, side*(y-.031), 2.629), (dw*.64, .038, .006), 5)
        for end in (-1, 1):
            for i in range(3):
                add_box_to_bm(bm_pockets, (cx+end*dw*.415, side*(y-.053+i*.016), 2.631),
                              (dw*.085, .006, .004), 1)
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
    """Build recessed side access doors on the A, B and L cabs."""
    scene = bpy.context.scene
    spec = STOCK_SPECS.get(stock_cls)
    if not spec or stock_cls not in ("A", "B", "L"):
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
        for shell_name in ("cab-shell", "driver-cab-lining", "cab-face-paint", "cab-livery-paint"):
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
    bm_surr = bmesh.new()

    # Build Inset Sculpted Non-Flat Crew Door Panel with Real Pierced Window (DriverCab)
    leaf_mats = [mats["trainBody"], mats["cabinLining"], mats["rubber"], mats["glass"],
                 mats["doorSatin"], mats["trainDark"], mats["cabinBrushedMetal"], mats["cabSafetyYellow"]]
    bm_leaf = bmesh.new()

    for side in (-1, 1):
        flip_out = (side < 0)
        flip_in = (side > 0)

        # A pressed return folds all the way through the cut to the inside liner.
        # Profiled corners have matching stations on both lips, including the sill.
        prev = None
        for inset, radius, depth, material in (
                (-.019, .019, -.004, 0), (.004, .048, -.005, 0),
                (.023, .066, .028, 0), (.024, .066, .040, 1),
                (.042, .057, .045, 2), (.042, .057, .087, 2),
                (.025, .065, .092, 1), (.011, .071, .080, 0),
                (.011, .071, .026, 0), (-.019, .019, .019, 0)):
            ring = [bm_surr.verts.new((x, side * (profile_fn(z) - depth), z))
                    for x,z in rounded_rect_ring(cx, cz, hw-inset, hh-inset, radius, 5, 8)]
            if prev:
                add_bridged_rings(bm_surr, prev, ring, material)
            else:
                start = ring
            prev = ring
        add_bridged_rings(bm_surr, prev, start, 0)

        # Gutter with a folded edge, vertical grab irons and bolted standoffs.
        add_box_to_bm(bm_surr, (cx, side*(half_w+.012), crew_z1+.033),
                      (2*hw+.102, .038, .015), 0, bevel=.003)
        add_box_to_bm(bm_surr, (cx, side*(half_w+.024), crew_z1+.024),
                      (2*hw+.086, .014, .006), 1)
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

        CREW_RECESS = .046
        CREW_THICK = .038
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
        for z in (1.025,1.515,2.29):
            hx = cx - nose_sign*(door_hw-.017)
            add_cylinder_to_bm(bm_leaf,(hx,cy_out(z,-.009),z-.042),
                               (hx,cy_out(z,-.009),z+.042),.011,4,12)

        # Exterior recessed flush latch cup & paddle handle (forward side of crew door)
        latch_x = cx + nose_sign * (door_hw - 0.075)
        latch_z = 1.44
        yo_l = cy_out(latch_z, 0.0)
        add_box_to_bm(bm_leaf, (latch_x, yo_l + side * 0.002, latch_z), (0.068, 0.008, 0.145), 5, bevel=0.002)
        for dx in (-.032, .032):
            add_box_to_bm(bm_leaf,(latch_x+dx,yo_l+side*.007,latch_z),(.006,.012,.15),4,bevel=.002)
        add_box_to_bm(bm_leaf, (latch_x - nose_sign * 0.010, yo_l + side * 0.012, latch_z), (0.024, 0.014, 0.112), 4, bevel=0.004)
        for radius, depth, material in ((.019,.005,4),(.011,.008,5)):
            add_cylinder_to_bm(bm_leaf,(latch_x,yo_l,latch_z-.11),
                               (latch_x,yo_l+side*depth,latch_z-.11),radius,material,16)
        add_box_to_bm(bm_leaf,(latch_x,yo_l+side*.009,latch_z-.11),(.004,.004,.013),4)
        for dx in (-.19,.19):
            add_box_to_bm(bm_leaf,(cx+dx,cy_out(.935,-.002),.935),(.064,.005,.017),7)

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
    # C's front evacuation door occupies the left half of the cab.
    lateral = -.205 * spec["width"] if stock_cls == "C" else 0
    cab_xf = Matrix.Translation(Vector((anchor_x, nose_sign*lateral, floor_z))) @ (
        Matrix.Rotation(math.pi, 4, "Z") if nose_sign < 0 else Matrix.Identity(4)
    )
    desk_h = desk_z - floor_z  # ~0.71m above cab floor
    seat_lx = (seat_x - anchor_x) * nose_sign  # negative (behind console)
    w_scale = .55 if stock_cls == "C" else min(1.0, half_y / 1.16)  # gently scale width for narrower Type C / B cabs

    # Core driver desk, anti-glare brow and instrument pods stay in all tiers.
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
    core_mats.extend((mats["cabConsoleSlate"], mats["doorSatin"]))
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
            bm_core.verts.new((xf, yy, zt)),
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
        # House the footwell ventilators in the pedestals.
        add_box_to_bm(bm_core, (-.065, sy, desk_h*.48), (.27,.34*w_scale,desk_h*.86), 0, bevel=.016)
    # Front under-desk knee bulkhead
    add_box_to_bm(bm_core, (0.20, 0.0, desk_h * 0.44), (0.08, 1.32 * w_scale, desk_h * 0.88), 11, bevel=0.01)

    # Swept Dark Matte Anti-Glare Glare-Shield Brow above console under windscreen
    brow_rings = []
    brow_pts = [(xb, xf, yy*w_scale, desk_h+z+.045) for xb,xf,yy,z in (
        (-.138,.13,-1.04,.226), (.066,.26,-.55,.236), (.122,.325,-.35,.245),
        (.122,.325,.35,.245), (.066,.26,.55,.236), (-.138,.13,1.04,.226))]
    # The instrument binnacle rises directly out of the desktop. Its upper
    # flange overlaps the underside of the glare shield along the entire arc.
    last = None
    for xb, xf, yy, zb in brow_pts:
        shell = [bm_core.verts.new((x,yy,z)) for x,z in (
            (xb+.015,desk_h-.01), (xf-.015,desk_h-.01), (xf-.01,zb+.009), (xb+.05,zb+.002))]
        if last:
            add_bridged_rings(bm_core,last,shell,12)
        else:
            bm_core.faces.new(shell).material_index = 12
        last = shell
    bm_core.faces.new(last).material_index = 12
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
    def add_pod(center, width, height, depth, yaw_deg, tilt_deg, face_mat_idx=12, screen_uv=None, gauge=False):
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
            sw = (width - .034) * .5
            sh = (height - .062) * .5
            sx = -depth * 0.5 - 0.0135
            # Facing -X: driver's left is +Y, driver's right is -Y! So U=u0 is at +sw (left), U=u1 is at -sw (right)!
            p00 = pod_m @ Vector((sx,  sw, .009-sh))
            p10 = pod_m @ Vector((sx, -sw, .009-sh))
            p11 = pod_m @ Vector((sx, -sw, .009+sh))
            p01 = pod_m @ Vector((sx,  sw, .009+sh))
            screen_quads.append((p00, p10, p11, p01, u0, 0.02, u1, 0.98, 3))

        # Optional 3D circular Analog Air-Brake Pressure Gauge (on right brake/safety pod)
        if gauge:
            gr = min(.056, .077*w_scale)
            gx = -depth * 0.5 - 0.013
            gy = 0.048 * w_scale
            gz = .028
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

    pod_z = desk_h + .118
    def station(x, y, width, yaw, **kwargs):
        return add_pod((x,y*w_scale,pod_z), width*w_scale,.244,.086,
                       yaw_deg=yaw, tilt_deg=21, **kwargs)

    pm_fl = station(-.008, .837, .358, 24, screen_uv=(.005,.245))
    pm_il = station(.094, .506, .288, 12)
    pm_cl = station(.155, .236, .228, 3, screen_uv=(.255,.495))
    pm_cc = station(.164, 0, .235, 0, screen_uv=(.505,.745))
    pm_cr = station(.155, -.236, .228, -3, screen_uv=(.755,.995))
    pm_rt = station(.044, -.626, .512, -19, gauge=True)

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

    add_cylinder_to_bm(bm_core, estop_m @ Vector((0,0,-.027)), estop_m @ Vector((0,0,-.044)),
                       .033,8,24)

    # Master Traction / Brake Controller centered on desk in front of driver
    add_box_to_bm(bm_core, (0.01, 0.0, desk_h + 0.006), (0.14, 0.22*w_scale, 0.010), 12, bevel=0.002)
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

    # Pedal hinge blocks and boot connect the treadle to the floor.
        add_box_to_bm(bm_core, (.056, py, .031), (.058,.09,.046), 11)
    # Sculpted Ergonomic Driver Seat (Class 700/0 bolstered fabric seat + armrests + accordion boot)
    # Heavy base plate + corrugated rubber suspension accordion boot
    add_box_to_bm(bm_core, (seat_lx, 0.0, 0.018), (0.28, 0.28, 0.026), 11, bevel=0.005)
    add_box_to_bm(bm_core, (seat_lx,0,.18), (.147,.15,.31),11)
    for bi in range(4):
        bz = 0.065 + bi * 0.062
        add_box_to_bm(bm_core, (seat_lx, 0.0, bz), (0.19 - 0.02 * (bi % 2), 0.19 - 0.02 * (bi % 2), 0.052), 6, bevel=0.012)
    add_box_to_bm(bm_core, (seat_lx, 0.0, 0.345), (0.34, 0.36, 0.042), 11, bevel=0.008)
    # Contoured bolstered seat pan
    # Unity measures this cushion by name and subtracts .427 m to locate the driver.
    pan = bmesh.new()
    add_box_to_bm(pan, (seat_lx, 0, .427), (.44,.44,.095), 0,
                  rot_euler=(0,math.radians(-4),0), bevel=.032)
    bmesh.ops.transform(pan, matrix=cab_xf, verts=pan.verts)
    create_mesh_object("driver-cab-seat",pan,[mats["cabSeatFabric"]],cab_col)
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
    hi_mats.extend((mats["doorSatin"], mats["cabConsoleSlate"]))
    bm_hi = bmesh.new()
    uv_hi = bm_hi.loops.layers.uv.new("UVMap")

    def add_pod_button(pod_m, depth, ly, lz, rad, mat_idx, h=0.012):
        def post(start, end, r, mat):
            add_cylinder_to_bm(bm_hi, pod_m @ Vector((-depth/2-start,ly,lz)),
                               pod_m @ Vector((-depth/2-end,ly,lz)),r,mat,14)
        post(.009,.014,rad+.004,13)
        post(.014,.014+h,rad,mat_idx)
        if mat_idx == 0:
            add_cylinder_to_bm(bm_hi, pod_m @ Vector((-depth/2-.015-h,ly,lz)),
                               pod_m @ Vector((-depth/2-.015-h,ly+.003,lz+rad*.74)),.0015,5,6)

    # Physical F1-F6 softkeys under TCMS & Center MFDs
    for pm, w_pod, n_keys in ((pm_fl, 0.30 * w_scale, 6), (pm_cl, 0.19 * w_scale, 5), (pm_cc, 0.20 * w_scale, 5), (pm_cr, 0.19 * w_scale, 5)):
        for k in range(n_keys):
            ky = w_pod * 0.42 - k * (w_pod * 0.84 / max(1, n_keys - 1))
            m = pm @ Matrix.Translation(Vector((-.056,ky,-.09)))
            add_box_to_bm(bm_hi, m.translation, (.009,.025*w_scale,.016), 0, m.to_euler(), .001)
            add_box_to_bm(bm_hi, m @ Vector((-.005,0,0)), (.002,.011*w_scale,.002), 13, m.to_euler())

    # Inner-Left Aux Switch Pod: 2 rows of 5 switches/indicators (white/amber/red/blue/rotary)
    aux_colors_top = [0, 0, 0, 0, 0]
    aux_colors_bot = [5, 3, 5, 4, 0]
    for k in range(5):
        ky = (0.092 - k * 0.046) * w_scale
        add_pod_button(pm_il, 0.085, ky,  0.036, 0.009*w_scale, aux_colors_top[k], h=0.016)
        add_pod_button(pm_il, 0.085, ky, -0.036, 0.009*w_scale, aux_colors_bot[k], h=0.012)

    # Right Brake & Safety Pod: AWS yellow button, red/white indicator lamps, rotary wiper/horn knobs
    for ky, kz, rad, mi, hh in [
        ( 0.140 * w_scale,  0.032, 0.014, 4, 0.014),
        ( 0.140 * w_scale, -0.020, 0.012, 5, 0.012),
        ( 0.055 * w_scale, -0.052, 0.012, 0, 0.018),
        (-0.015 * w_scale, -0.052, 0.012, 0, 0.018),
        (-0.082 * w_scale, -0.055, 0.016, 3, 0.016),
        (-0.155 * w_scale, -0.055, 0.012, 0, 0.018),
    ]:
        add_pod_button(pm_rt, .086, ky, kz, rad*w_scale, mi, h=hh)

    for pod, width in ((pm_il,.288),(pm_rt,.512),(pm_cc,.235),(pm_cl,.228),(pm_cr,.228),(pm_fl,.358)):
        for end in (-1,1):
            for z in (-.099,.099):
                y = end*(width*w_scale/2-.018)
                add_cylinder_to_bm(bm_hi,pod @ Vector((-.052,y,z)),pod @ Vector((-.055,y,z)),.003,13,8)

    # Recessed switch plates, collars, controller detents and telltales.
    for x,y,w,d in ((-.094,.46,.228,.157),(-.164,-.55,.224,.134),(-.209,-.827,.136,.133)):
        add_box_to_bm(bm_hi,(x,y*w_scale,desk_h+.002),(d,w*w_scale,.005),14,bevel=.002)
        for i in (-1,1):
            for j in (-1,1):
                px,py = x+i*(d/2-.009), (y+j*(w/2-.01))*w_scale
                add_cylinder_to_bm(bm_hi,(px,py,desk_h+.004),(px,py,desk_h+.006),.003,13,8)
    for k in range(9):
        add_box_to_bm(bm_hi,(-.035+.011*k,.047*w_scale,desk_h+.012),
                      (.002,(.024 if k%4==0 else .012)*w_scale,.003),5 if k!=4 else 3)
    for x, ys in ((-.06,(.40,.46,.52)),(-.13,(-.46,-.54,-.62))):
        for y in ys:
            add_cylinder_to_bm(bm_hi,(x,y*w_scale,desk_h+.003),(x,y*w_scale,desk_h+.009),
                               .019*w_scale,13,16)

    # Left Desk Flat: 3 Blue Door Release/Close Pushbuttons + Headlight Rotary Switch
    for bi, by in enumerate((0.40 * w_scale, 0.46 * w_scale, 0.52 * w_scale)):
        add_cylinder_to_bm(bm_hi, (-0.06, by, desk_h + 0.002), (-0.06, by, desk_h + 0.018), 0.014*w_scale, 1, segments=12)
    add_cylinder_to_bm(bm_hi, (-0.11, 0.46 * w_scale, desk_h + 0.002), (-0.11, 0.46 * w_scale, desk_h + 0.022), 0.012, 0, segments=10)

    # Right Desk Flat: Yellow AWS Reset Plunger + Red/Amber/Blue Ack Buttons + Horn Lever (cleanly in front of right pod!)
    add_cylinder_to_bm(bm_hi, (-0.21, -0.56 * w_scale, desk_h + 0.002), (-0.21, -0.56 * w_scale, desk_h + 0.030), 0.022, 12, segments=14)
    for by, mi in ((-0.46 * w_scale, 1), (-0.54 * w_scale, 3), (-0.62 * w_scale, 4)):
        add_cylinder_to_bm(bm_hi, (-0.13, by, desk_h + 0.002), (-0.13, by, desk_h + 0.018), 0.014*w_scale, mi, segments=12)
    # Secondary reverser / horn stub lever on far right desk
    add_cylinder_to_bm(bm_hi, (-0.20, -0.82 * w_scale, desk_h + 0.004), (-0.23, -0.82 * w_scale, desk_h + 0.068), 0.009, 0, segments=10)
    add_cylinder_to_bm(bm_hi, (-0.23, -0.85 * w_scale, desk_h + 0.070), (-0.23, -0.79 * w_scale, desk_h + 0.070), 0.014, 0, segments=10)

    # Ribbed footwell tread strips (anti-slip raised ribs on top of brushed metal deck)
    for ri in range(8):
        rx = -0.42 + ri * 0.072
        add_box_to_bm(bm_hi, (rx, 0.0, 0.013), (0.014, 0.74 * w_scale, 0.005), 0)

    # Recess the louvres into the vertical pedestal fronts.
    for sy in (-.76*w_scale, .76*w_scale):
        add_box_to_bm(bm_hi,(-.202,sy,desk_h-.27),(.008,.254*w_scale,.169),13,bevel=.003)
        add_box_to_bm(bm_hi,(-.207,sy,desk_h-.27),(.005,.229*w_scale,.144),0)
        for k in range(7):
            add_box_to_bm(bm_hi,(-.211,sy,desk_h-.33+k*.02),(.009,.224*w_scale,.009),14)

    # Class 700/0 signature left cab cheek details: Recessed Green Emergency Grab Handle, Yellow HV Hazard Placard & Blue Crew Grab Rail
    cheek_y = 1.08 * w_scale
    add_box_to_bm(bm_hi, (-.11,cheek_y+.019,desk_h-.024),(.42,.038,1.082),5,bevel=.008)
    add_box_to_bm(bm_hi, (-0.20, cheek_y, desk_h + 0.30), (0.12, 0.024, 0.20), 8, bevel=0.008)
    add_box_to_bm(bm_hi, (-0.20, cheek_y - 0.013, desk_h + 0.30), (0.065, 0.012, 0.13), 0)
    for z in (.25,.35):
        add_cylinder_to_bm(bm_hi,(-.2,cheek_y-.018,desk_h+z),(-.2,cheek_y-.045,desk_h+z),.01,8)
    add_cylinder_to_bm(bm_hi,(-.2,cheek_y-.045,desk_h+.24),(-.2,cheek_y-.045,desk_h+.36),.012,8)
    # Diagonal Blue Crew Grab Bar descending along left cheek below the green handle
    add_cylinder_to_bm(bm_hi, (-0.32, cheek_y - 0.036, desk_h - 0.12), (-0.14, cheek_y - 0.036, desk_h + 0.12), 0.013, 9, segments=12)
    add_cylinder_to_bm(bm_hi, (-0.32, cheek_y - 0.036, desk_h - 0.12), (-0.32, cheek_y + 0.01, desk_h - 0.12), 0.011, 0, segments=8)
    add_cylinder_to_bm(bm_hi, (-0.14, cheek_y - 0.036, desk_h + 0.12), (-0.14, cheek_y + 0.01, desk_h + 0.12), 0.011, 0, segments=8)

    # Recalculate solid micro-control normals first, then append UV-mapped Checklist & HV Hazard Placard with guaranteed outward normals!
    bmesh.ops.recalc_face_normals(bm_hi, faces=bm_hi.faces)

    # Laminated Cab Operating Checklist Sheet resting on center-right desk (normal pointing +Z up!)
    ck_m = (Matrix.Translation(Vector((-.04,-.24*w_scale,desk_h+.002)))
            @ Matrix.Rotation(math.radians(-3),4,"Z") @ Matrix.Diagonal((1,w_scale,1,1)))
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
        passenger_end_fittings(stock_cls, lamp, mats)
        if stock_cls in ("A", "B"):
            end_bench_windows(stock_cls, lamp, mats)
        if stock_cls == "C":
            cab_side_lights(mats)
        crew_res = upgrade_crew_doors(stock_cls, lamp, mats)
        cab_res = upgrade_driver_cab(stock_cls, lamp, mats)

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
