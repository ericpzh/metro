"""Reference-matched Genshin/anime head, jawline, chin, nose, and sculpted ears for Blender staging.

Replaces the coarse round balloon head of `MannequinBody` with a smooth, high-resolution
48x36 anime head + sculpted left/right anime ears tailored per canonical body:
  - woman (Manekina ref): soft slimmed anime cheeks, graceful smooth V-chin, delicate ears
  - man   (Manekin ref):  leaner/longer lower face, crisp mandibular jaw angle, firm narrow chin,
                          clearly sculpted anime ears visible behind short sideburns
  - girl:                 youthful Manekina (slightly softer cheeks, delicate pointed chin, small ears)
  - boy:                  youthful Manekin (clean tapered jaw, gentler corner, neat ears)

Crucial compatibility invariants:
  1. Upper cranium, forehead, temples, and upper occiput (y_px <= 112) match TurnaroundPassenger.cs
     exactly to 0.0 mm so all 20 Phase 1 hairstyles (F01..F10, M01..M10) remain 100% flush.
  2. Preserves the exact head UV rectangle and `alpha = 0.5` scalp/hairline mask so 7-color hair
     dye works identically without dark scalp rings.
  3. Places the sculpted ear UV patch in the guaranteed-empty upper-left atlas zone
     `u in [0.06, 0.22], v_bl in [0.52, 0.66]` (which survives Phase 2's `u *= 0.5` composite remap).
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

PIXEL = 0.00236

# Exact body landmark specs from unity/Assets/StationDesigner/Editor/PassengerBases.cs
BODY_LANDMARKS: dict[str, dict[str, float]] = {
    "woman": {
        "knee": 0.531,
        "hip": 0.972,
        "shoulder": 1.303,
        "chin": 1.377,
        "crown": 1.644,
        "breadth": 1.000,
        "depth": 1.000,
        "head_breadth": 1.000,
    },
    "man": {
        "knee": 0.554,
        "hip": 1.017,
        "shoulder": 1.420,
        "chin": 1.505,
        "crown": 1.776,
        "breadth": 1.170,
        "depth": 1.120,
        "head_breadth": 1.025,
    },
    "boy": {
        "knee": 0.372,
        "hip": 0.677,
        "shoulder": 0.983,
        "chin": 1.047,
        "crown": 1.294,
        "breadth": 0.860,
        "depth": 0.840,
        "head_breadth": 0.964,
    },
    "girl": {
        "knee": 0.353,
        "hip": 0.642,
        "shoulder": 0.937,
        "chin": 1.002,
        "crown": 1.246,
        "breadth": 0.810,
        "depth": 0.840,
        "head_breadth": 0.945,
    },
}

# Exact upper cranium rings from TurnaroundPassenger.Head() (y_px, x_left, x_right, depth, z_off)
CRANIUM_RINGS: list[tuple[float, float, float, float, float]] = [
    (51.0, 156.0, 157.0, 0.5, 0.0),
    (53.0, 141.0, 172.0, 15.0, 0.0),
    (57.0, 132.0, 182.0, 26.0, 0.0),
    (67.0, 120.0, 193.0, 38.0, 0.0),
    (79.0, 113.0, 199.0, 46.0, 0.0),
    (97.0, 109.0, 204.0, 50.0, 0.0),
    (112.0, 109.5, 204.5, 49.0, 0.0),
    (164.0, 157.0, 157.0, 0.0, 29.0),
]

# Guaranteed-empty atlas UV box (Blender bottom-up V) for sculpted anime ears
EAR_UV_U0 = 0.06
EAR_UV_U1 = 0.22
EAR_UV_V0 = 0.52
EAR_UV_V1 = 0.66


def _clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def _smoothstep(e0: float, e1: float, x: float) -> float:
    if abs(e1 - e0) < 1e-8:
        return 0.0
    t = _clamp01((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def _lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def _interp_curve(t: float, pts: list[tuple[float, float]]) -> float:
    """Smooth monotone-ish cubic Hermite interpolation over sorted (t, val) control points."""
    if t <= pts[0][0]:
        return pts[0][1]
    if t >= pts[-1][0]:
        return pts[-1][1]
    i = 0
    while i < len(pts) - 2 and t > pts[i + 1][0]:
        i += 1
    t0, y0 = pts[i]
    t1, y1 = pts[i + 1]
    u = (t - t0) / max(1e-8, t1 - t0)
    # Catmull-Rom / monotone slopes
    if i > 0:
        tp, yp = pts[i - 1]
        m0 = 0.5 * ((y1 - y0) / max(1e-8, t1 - t0) + (y0 - yp) / max(1e-8, t0 - tp))
    else:
        m0 = (y1 - y0) / max(1e-8, t1 - t0)
    if i + 2 < len(pts):
        tn, yn = pts[i + 2]
        m1 = 0.5 * ((yn - y1) / max(1e-8, tn - t1) + (y1 - y0) / max(1e-8, t1 - t0))
    else:
        m1 = (y1 - y0) / max(1e-8, t1 - t0)
    # Clamp slopes for monotonicity (prevents overshoot / bulges)
    d = (y1 - y0) / max(1e-8, t1 - t0)
    if abs(d) < 1e-8:
        m0 = m1 = 0.0
    else:
        if m0 * d <= 0.0:
            m0 = 0.0
        elif abs(m0) > 2.2 * abs(d):
            m0 = math.copysign(2.2 * abs(d), d)
        if m1 * d <= 0.0:
            m1 = 0.0
        elif abs(m1) > 2.2 * abs(d):
            m1 = math.copysign(2.2 * abs(d), d)
    dt = t1 - t0
    u2 = u * u
    u3 = u2 * u
    h00 = 2 * u3 - 3 * u2 + 1
    h10 = u3 - 2 * u2 + u
    h01 = -2 * u3 + 3 * u2
    h11 = u3 - u2
    return h00 * y0 + h10 * dt * m0 + h01 * y1 + h11 * dt * m1


def _interp_cranium_ring(y_px: float) -> tuple[float, float, float, float]:
    """Exact port of TurnaroundPassenger.SectionSurface.Interpolate for cranium rings.
    Returns (center_x, half_w, depth, z_off).
    """
    shapes = [
        (0.5 * (r[1] + r[2]), 0.5 * (r[2] - r[1]), r[3], r[4])
        for r in CRANIUM_RINGS
    ]
    ys = [r[0] for r in CRANIUM_RINGS]
    i = 0
    while i < len(ys) - 2 and y_px > ys[i + 1]:
        i += 1
    t = _clamp01((y_px - ys[i]) / max(1e-6, ys[i + 1] - ys[i]))
    a = shapes[i]
    b = shapes[i + 1]
    prev_s = shapes[max(0, i - 1)]
    next_s = shapes[min(len(shapes) - 1, i + 2)]
    k = t * (1.0 - t)
    out = []
    for j in range(4):
        q = _lerp(a[j], b[j], t)
        d = b[j] - a[j]
        da = a[j] - prev_s[j]
        db = next_s[j] - b[j]
        m = 0.0 if da * d <= 0.0 else math.copysign(min(abs(da), abs(d)), d)
        n = 0.0 if db * d <= 0.0 else math.copysign(min(abs(db), abs(d)), d)
        q += k * ((1.0 - t) * (m - d) - t * (n - d))
        out.append(q)
    return (out[0], out[1], out[2], out[3])


# Reference-matched face profiles (normalized against temple half-width 47.5 px at t=0, y_px=112 -> 164)
FACE_PROFILES: dict[str, dict[str, Any]] = {
    "woman": {
        # Manekina (A Study in Bloom / Unfussed / Fervent Fighter / Autumn Veins):
        # Soft slimmed anime cheeks curving smoothly into a delicate rounded-V chin (zero pinch/spike).
        "chin_drop_m": 0.0010,
        "width_curve": [
            (0.00, 1.000),
            (0.20, 0.960),
            (0.40, 0.874),
            (0.60, 0.728),
            (0.76, 0.548),
            (0.88, 0.345),
            (0.955, 0.175),
            (1.00, 0.000),
        ],
        "front_z_curve": [
            (0.00, 49.0),
            (0.25, 48.0),
            (0.52, 45.2),
            (0.76, 40.6),
            (0.89, 36.2),
            (0.95, 32.8),
            (0.985, 29.0),
            (1.00, 24.5),
        ],
        "back_z_curve": [
            (0.00, -49.0),
            (0.25, -44.0),
            (0.50, -30.0),
            (0.72, -9.0),
            (0.88, 9.5),
            (0.95, 17.0),
            (0.985, 21.0),
            (1.00, 24.5),
        ],
        "jaw_corner_strength": 0.00,   # Smooth unbroken female anime cheek-to-chin arc
        "jaw_corner_t": 0.56,
        "cheek_squareness": 0.08,      # Soft gently rounded female cheeks
        "chin_forward_pinch": 0.08,
        "nose_bridge": 1.4,
        "nose_tip": 2.2,
        "nose_y": 134.5,
        # Delicate anime ears (tucked cleanly inside long F01/F08 curtains, peeking nicely on F06/F10)
        "ear_z_frac": (0.225, 0.400),
        "ear_root_x": 0.094,
        "ear_out": 0.0115,
        "ear_y_back": 0.013,
        "ear_height_scale": 0.96,
        "ear_flare_deg": 15.5,
    },
    "man": {
        # Manekin (Side Part / Hedgehog / Spikey Hair / Grounded):
        # Leaner, slightly longer oval-V male anime face with sleek cheeks and firm rounded-V chin.
        "chin_drop_m": 0.0055,
        "width_curve": [
            (0.00, 1.000),
            (0.20, 0.918),
            (0.40, 0.808),
            (0.58, 0.678),
            (0.75, 0.512),
            (0.88, 0.325),
            (0.955, 0.168),
            (1.00, 0.000),
        ],
        "front_z_curve": [
            (0.00, 49.0),
            (0.25, 48.2),
            (0.52, 46.2),
            (0.76, 42.2),
            (0.89, 38.0),
            (0.95, 34.4),
            (0.985, 30.2),
            (1.00, 25.5),
        ],
        "back_z_curve": [
            (0.00, -49.0),
            (0.25, -44.5),
            (0.50, -31.0),
            (0.72, -10.0),
            (0.88, 9.5),
            (0.95, 17.5),
            (0.985, 22.0),
            (1.00, 25.5),
        ],
        "jaw_corner_strength": 0.025,  # Subtle smooth masculine jaw definition (no diamond spike)
        "jaw_corner_t": 0.58,
        "cheek_squareness": 0.14,      # Slightly leaner flat cheek plane like Manekin ref
        "chin_forward_pinch": 0.05,
        "nose_bridge": 1.9,
        "nose_tip": 2.7,
        "nose_y": 135.0,
        # Clearly sculpted anime ears peeking cleanly below/beside short male sideburns (sleek in front view)
        "ear_z_frac": (0.215, 0.405),
        "ear_root_x": 0.096,
        "ear_out": 0.0148,
        "ear_y_back": 0.015,
        "ear_height_scale": 1.02,
        "ear_flare_deg": 17.5,
    },
    "girl": {
        # Youthful Manekina: gently fuller soft cheeks, cute rounded-V chin, small neat ears
        "chin_drop_m": 0.0000,
        "width_curve": [
            (0.00, 1.000),
            (0.20, 0.968),
            (0.40, 0.892),
            (0.60, 0.748),
            (0.76, 0.565),
            (0.88, 0.365),
            (0.955, 0.190),
            (1.00, 0.000),
        ],
        "front_z_curve": [
            (0.00, 49.0),
            (0.25, 48.0),
            (0.52, 45.0),
            (0.76, 40.4),
            (0.89, 36.0),
            (0.95, 32.5),
            (0.985, 28.6),
            (1.00, 24.2),
        ],
        "back_z_curve": [
            (0.00, -49.0),
            (0.25, -44.0),
            (0.50, -30.0),
            (0.72, -9.0),
            (0.88, 9.5),
            (0.95, 16.8),
            (0.985, 20.8),
            (1.00, 24.2),
        ],
        "jaw_corner_strength": 0.00,
        "jaw_corner_t": 0.56,
        "cheek_squareness": 0.05,
        "chin_forward_pinch": 0.06,
        "nose_bridge": 1.2,
        "nose_tip": 1.9,
        "nose_y": 135.0,
        "ear_z_frac": (0.225, 0.398),
        "ear_root_x": 0.093,
        "ear_out": 0.0110,
        "ear_y_back": 0.012,
        "ear_height_scale": 0.94,
        "ear_flare_deg": 15.0,
    },
    "boy": {
        # Youthful Manekin: leaner jaw than girl, clean smooth chin, neat ears
        "chin_drop_m": 0.0025,
        "width_curve": [
            (0.00, 1.000),
            (0.20, 0.935),
            (0.40, 0.835),
            (0.58, 0.705),
            (0.75, 0.532),
            (0.88, 0.340),
            (0.955, 0.178),
            (1.00, 0.000),
        ],
        "front_z_curve": [
            (0.00, 49.0),
            (0.25, 48.1),
            (0.52, 45.8),
            (0.76, 41.6),
            (0.89, 37.2),
            (0.95, 33.6),
            (0.985, 29.6),
            (1.00, 25.0),
        ],
        "back_z_curve": [
            (0.00, -49.0),
            (0.25, -44.2),
            (0.50, -30.5),
            (0.72, -9.5),
            (0.88, 9.5),
            (0.95, 17.2),
            (0.985, 21.5),
            (1.00, 25.0),
        ],
        "jaw_corner_strength": 0.015,
        "jaw_corner_t": 0.58,
        "cheek_squareness": 0.10,
        "chin_forward_pinch": 0.05,
        "nose_bridge": 1.5,
        "nose_tip": 2.3,
        "nose_y": 135.0,
        "ear_z_frac": (0.215, 0.402),
        "ear_root_x": 0.095,
        "ear_out": 0.0135,
        "ear_y_back": 0.014,
        "ear_height_scale": 0.98,
        "ear_flare_deg": 17.0,
    },
}


def eval_anime_head_point_blender(
    body_key: str,
    u_param: float,
    v_param: float,
) -> Vector:
    """Evaluate a point on the reference-matched anime head surface in Blender Z-up metres.

    u_param in [0, 1]: 0 and 1 are front face centerline (nose/chin); 0.5 is back center.
    v_param in [0, 1]: 0 is crown top; 1 is chin bottom pole.
    Upper cranium (y_px <= 112) matches TurnaroundPassenger.cs exactly so all 20 hairstyles stay flush.
    """
    lm = BODY_LANDMARKS[body_key]
    prof = FACE_PROFILES[body_key]
    hb = lm["head_breadth"]
    crown_z = lm["crown"]
    chin_z_base = lm["chin"]
    chin_z = chin_z_base - prof["chin_drop_m"]

    y_px = _lerp(51.0, 164.0, v_param)
    a = 2.0 * math.pi * u_param
    # Match TurnaroundPassenger vertex concentration along front bridge/chin
    a_warp = a - 0.75 * math.sin(a)
    sin_a = math.sin(a_warp)
    cos_a = math.cos(a_warp)

    cx, hw, depth, z_off = _interp_cranium_ring(y_px)

    if y_px <= 112.0:
        x_px = cx + hw * sin_a
        z_px = z_off + depth * cos_a
        z_m = _lerp(crown_z, chin_z_base, (y_px - 51.0) / (164.0 - 51.0))
    else:
        t = _clamp01((y_px - 112.0) / (164.0 - 112.0))
        # C1-smooth elliptical chin bottom cap for t > 0.955 so the chin is a crisp rounded anime V (no spike, no flat shelf!)
        t_cap = 0.955
        z_at_112 = _lerp(crown_z, chin_z_base, (112.0 - 51.0) / (164.0 - 51.0))
        if t <= t_cap:
            w_rel = _interp_curve(t, prof["width_curve"])
            z_front = _interp_curve(t, prof["front_z_curve"])
            z_back = _interp_curve(t, prof["back_z_curve"])
            z_m = _lerp(z_at_112, chin_z, t)
        else:
            s = (t - t_cap) / (1.0 - t_cap)  # 0 at chin shoulder -> 1 at chin pole
            ang_c = s * (0.5 * math.pi)
            w_edge = _interp_curve(t_cap, prof["width_curve"])
            zf_edge = _interp_curve(t_cap, prof["front_z_curve"])
            zb_edge = _interp_curve(t_cap, prof["back_z_curve"])
            z_pole_y = 0.5 * (zf_edge + zb_edge) - 1.5
            w_rel = w_edge * math.cos(ang_c)
            z_front = _lerp(z_pole_y, zf_edge, math.cos(ang_c))
            z_back = _lerp(z_pole_y, zb_edge, math.cos(ang_c))
            # Smooth horizontal tangent at the bottom chin pole (dz/ds -> 0 at s=1)
            z_edge = _lerp(z_at_112, chin_z, t_cap)
            z_m = _lerp(z_edge, chin_z, math.sin(ang_c))

        # Base half-width matched cleanly to cranium at t=0 (hw at y=112 is 47.5 px)
        half_w = 47.5 * w_rel

        # Subtle mandibular jaw angle (side-back cheek contour around ear-to-chin corner)
        jaw_bump = prof["jaw_corner_strength"] * math.exp(-((t - prof["jaw_corner_t"]) / 0.16) ** 2)
        side_w = abs(sin_a)
        back_side_bias = _smoothstep(-0.55, 0.15, -cos_a) * _smoothstep(0.35, 0.95, side_w)
        half_w *= (1.0 + jaw_bump * back_side_bias)

        # Gentle anime V-chin taper: pull front-side cheek contour cleanly inward near chin
        chin_taper = _smoothstep(0.42, 0.92, t)
        front_bias = _smoothstep(-0.1, 0.85, cos_a)
        sq = prof["cheek_squareness"] * _smoothstep(0.05, 0.55, t) * (1.0 - 0.65 * _smoothstep(0.70, 0.95, t))

        # Shape horizontal cross-section: gently fuller at upper cheekbone, smooth rounded chin bottom
        x_shape = math.copysign(abs(sin_a) ** (1.0 - 0.14 * sq), sin_a)
        x_pinch = 1.0 - prof["chin_forward_pinch"] * chin_taper * (1.0 - side_w) * front_bias * 0.35
        x_px = 157.0 + half_w * x_shape * x_pinch

        # Smooth front/back depth interpolation around z_mid (zero sharp chin hook/beak!)
        z_mid = 0.5 * (z_front + z_back)
        z_rad = 0.5 * (z_front - z_back)
        if cos_a >= 0.0:
            cos_shaped = cos_a ** (1.0 - 0.08 * chin_taper)
            z_px = z_mid + z_rad * cos_shaped
        else:
            z_px = z_mid - z_rad * (abs(cos_a) ** 1.04)

    # Subtle, crisp anime nose ridge + petite tip (front center only, zero snout)
    if z_px > 32.0 and 106.0 < y_px < 152.0:
        dx = x_px - 157.0
        ny = prof["nose_y"]
        ridge = _smoothstep(109.0, ny, y_px) * _smoothstep(ny + 5.5, ny, y_px)
        sigma_y = 4.6 if y_px < ny else 2.6
        tip = math.exp(-((y_px - ny) / sigma_y) ** 2)
        z_px += prof["nose_bridge"] * ridge * math.exp(-(dx * dx) / 26.0)
        z_px += prof["nose_tip"] * tip * math.exp(-(dx * dx) / 14.0)
        # Very soft upper-lip/mouth contour (subtle flat anime plane)
        z_px += 0.55 * math.exp(-((y_px - (ny + 7.5)) / 6.5) ** 2 - (dx * dx) / 110.0)

    # Convert TurnaroundPassenger pixel coords -> Three.js Y-up -> Blender Z-up
    # Turnaround ShapePoint: x_three = (157 - x_px) * Pixel * hb, z_three = z_px * Pixel * hb
    # Blender: x_bl = x_three, y_bl = -z_three, z_bl = y_three
    x_bl = (157.0 - x_px) * PIXEL * hb
    y_bl = -z_px * PIXEL * hb
    return Vector((x_bl, y_bl, z_m))


def _build_anime_ear_verts_and_faces(
    body_key: str,
    side: int,
    uv_u_scale: float = 1.0,
) -> tuple[list[Vector], list[Vector], list[tuple[float, float]], list[float], list[tuple[int, int, int]]]:
    """Build a crisp stylized Genshin anime ear for `side` (+1 = char left/+X, -1 = char right/-X).

    Returns (positions_bl, normals_bl, uv0_bl, outline_taper, triangles).
    """
    lm = BODY_LANDMARKS[body_key]
    prof = FACE_PROFILES[body_key]
    hb = lm["head_breadth"]
    chin_z = lm["chin"] - prof["chin_drop_m"]
    crown_z = lm["crown"]
    head_h = crown_z - chin_z

    z_bot = chin_z + head_h * prof["ear_z_frac"][0]
    z_top = chin_z + head_h * prof["ear_z_frac"][1]
    z_mid = 0.5 * (z_bot + z_top)
    ear_half_h = 0.5 * (z_top - z_bot) * prof["ear_height_scale"]
    ear_depth = ear_half_h * 0.66
    ear_out = prof["ear_out"]

    # Sample actual skull side surface at ear height so the ear root embeds ~4 mm cleanly with zero gap
    root_x = side * (prof.get("ear_root_x", 0.098) * hb)
    root_y = prof["ear_y_back"] * hb

    # Parametric closed ear shell:
    # u_ang around perimeter (0 = top helix, pi/2 = back rim, pi = lobe, 3pi/2 = front root)
    # r_ring from inner concha center (0) -> rim (1) -> back shell (2) -> embedded root (3)
    n_ang = 16
    # Profile rings: (radial_scale, out_offset_frac, depth_shift, is_concha, taper_val)
    ring_specs = [
        (0.00, 0.14, 0.00, True, 0.85),    # 0: center of concha cup (recessed)
        (0.46, 0.24, -0.04, True, 0.72),   # 1: inner concha wall
        (0.76, 0.72, 0.00, False, 0.25),   # 2: antihelix / inner helix lip
        (1.00, 1.00, 0.04, False, 0.00),   # 3: outer helix rim (crisp anime outline!)
        (0.96, 0.58, 0.18, False, 0.00),   # 4: back helix bevel
        (0.55, 0.02, 0.22, False, 0.60),   # 5: back ear-to-skull fold
        (0.22, -0.42, 0.10, False, 1.00),  # 6: embedded inside skull (clean watertight join)
    ]

    tilt_rad = math.radians(13.0)       # tilt top of ear gently backward
    flare_rad = math.radians(prof["ear_flare_deg"])

    u0 = EAR_UV_U0 * uv_u_scale
    u1 = EAR_UV_U1 * uv_u_scale
    v0 = EAR_UV_V0
    v1 = EAR_UV_V1

    verts: list[Vector] = []
    uvs: list[tuple[float, float]] = []
    tapers: list[float] = []

    def ear_outline_shape(ang: float) -> tuple[float, float]:
        """Stylized anime ear teardrop outline in local (y_back, z_up) normalized [-1, 1]."""
        # ang=0 -> top, ang=pi/2 -> back outer rim, ang=pi -> lobe bottom, ang=3pi/2 -> front tragus
        cy = math.sin(ang)   # +1 = back, -1 = front
        cz = math.cos(ang)   # +1 = top, -1 = bottom
        # Wider at upper helix, slimmer tapering gracefully to cute rounded earlobe
        width_mod = 1.0 + 0.18 * cz - 0.14 * max(0.0, -cz)
        # Gently flatten front edge where ear attaches to cheek/sideburn
        if cy < 0.0:
            cy *= 0.58
        else:
            cy *= width_mod
        # Slight upward/backward anime tip grace
        cz = cz * 1.02 + 0.06 * max(0.0, cy)
        return (cy, cz)

    for r_idx, (r_sc, out_f, back_shift, is_concha, taper_val) in enumerate(ring_specs):
        for k in range(n_ang):
            ang = 2.0 * math.pi * (k / float(n_ang))
            ey, ez = ear_outline_shape(ang)
            ly = ey * r_sc * ear_depth + back_shift * ear_depth
            lz = ez * r_sc * ear_half_h

            # Helix curls gently outward more toward the back rim than at the front attachment
            front_attach = _smoothstep(-0.55, 0.35, ey)
            lx = out_f * ear_out * (0.28 + 0.72 * front_attach)
            if r_idx == 6:
                lx = -0.005

            # Apply gentle backward tilt (rotate in Y-Z plane) and outward flare (rotate in X-Y plane)
            ry = ly * math.cos(tilt_rad) + lz * math.sin(tilt_rad)
            rz = -ly * math.sin(tilt_rad) + lz * math.cos(tilt_rad)
            fx = lx * math.cos(flare_rad) + max(0.0, ry) * math.sin(flare_rad) * 0.55
            fy = -lx * math.sin(flare_rad) * 0.25 + ry

            pos = Vector((root_x + side * fx, root_y + fy, z_mid + rz))
            verts.append(pos)

            # Map front ear cup (rings 0..3) onto left 65% of ear UV patch, back (rings 4..6) onto right 35%
            if r_idx <= 3:
                nu = 0.34 + 0.28 * (ey * r_sc)
                nv = 0.50 + 0.44 * (ez * r_sc)
            else:
                nu = 0.82 + 0.14 * (ey * r_sc)
                nv = 0.50 + 0.42 * (ez * r_sc)
            uvs.append((_lerp(u0, u1, _clamp01(nu)), _lerp(v0, v1, _clamp01(nv))))
            tapers.append(taper_val)

    tris: list[tuple[int, int, int]] = []
    for r_idx in range(len(ring_specs) - 1):
        b0 = r_idx * n_ang
        b1 = (r_idx + 1) * n_ang
        for k in range(n_ang):
            kn = (k + 1) % n_ang
            v00, v01 = b0 + k, b0 + kn
            v10, v11 = b1 + k, b1 + kn
            if side > 0:
                tris.append((v00, v01, v11))
                tris.append((v00, v11, v10))
            else:
                tris.append((v00, v10, v11))
                tris.append((v00, v11, v01))

    # Compute smooth vertex normals for the ear shell
    norms = [Vector((0.0, 0.0, 0.0)) for _ in verts]
    for i0, i1, i2 in tris:
        e1 = verts[i1] - verts[i0]
        e2 = verts[i2] - verts[i0]
        fn = e1.cross(e2)
        if fn.length_squared > 1e-12:
            norms[i0] += fn
            norms[i1] += fn
            norms[i2] += fn
    out_norms: list[Vector] = []
    for n in norms:
        if n.length_squared > 1e-12:
            n.normalize()
        else:
            n = Vector((side, 0.0, 0.0))
        out_norms.append(n)
    return verts, out_norms, uvs, tapers, tris


def paint_anime_face_and_ear_atlas(
    atlas_in_path: Path,
    atlas_out_path: Path,
    body_key: str,
    head_uv_bounds: tuple[float, float, float, float],
    uv_u_scale: float = 1.0,
) -> Path:
    """Enhance the mannequin atlas with clean Genshin anime face shading, subtle nose tick, and ear art.

    Uses native Blender `bpy.data.images` + `numpy` (no external PIL required).
    Note: Blender image pixel arrays are bottom-up (`row 0` = `v_bl = 0.0`, `row h-1` = `v_bl = 1.0`).
    Strictly preserves all `alpha = 0.5` scalp/hairline mask pixels so 7-color hair dye works identically!
    """
    src_img = bpy.data.images.load(str(atlas_in_path), check_existing=False)
    w, h = int(src_img.size[0]), int(src_img.size[1])
    arr = np.empty(w * h * 4, dtype=np.float32)
    src_img.pixels.foreach_get(arr)
    arr = arr.reshape((h, w, 4))
    bpy.data.images.remove(src_img)

    u_min, u_max, v_min_bl, v_max_bl = head_uv_bounds
    # Bottom-up row indices directly match Blender v_bl
    y_bot = max(0, int(v_min_bl * h) - 2)
    y_top = min(h, int(v_max_bl * h) + 2)
    x_left = max(0, int(u_min * w) - 2)
    x_right = min(w, int(u_max * w) + 2)

    # Sample canonical base skin tone from the clean forehead/cheek region of the existing atlas
    # so face, ears, and neck match with zero color seam!
    sample_y = int(_lerp(v_min_bl, v_max_bl, 0.65) * h)
    sample_x = int(_lerp(u_min, u_max, 0.14) * w)
    sample_px = arr[max(0, min(h - 1, sample_y)), max(0, min(w - 1, sample_x))]
    if sample_px[3] > 0.90 and sample_px[0] > 0.70:
        skin_light = np.array([
            min(0.975, float(sample_px[0]) * 1.025),
            min(0.910, float(sample_px[1]) * 1.025),
            min(0.885, float(sample_px[2]) * 1.015),
        ], dtype=np.float32)
    else:
        skin_light = np.array([0.955, 0.880, 0.855], dtype=np.float32)

    skin_cheek = skin_light * np.array([0.972, 0.942, 0.928], dtype=np.float32)
    skin_shadow = skin_light * np.array([0.925, 0.845, 0.815], dtype=np.float32)
    nose_ink = skin_light * np.array([0.845, 0.675, 0.615], dtype=np.float32)
    ear_line = skin_light * np.array([0.785, 0.595, 0.535], dtype=np.float32)
    ear_cup = skin_light * np.array([0.925, 0.810, 0.775], dtype=np.float32)

    # 1. Clean up face skin zone (ONLY where alpha > 0.92, leaving alpha=0.5 hairline 100% intact!)
    roi = arr[y_bot:y_top, x_left:x_right]
    rh, rw = roi.shape[:2]
    yy, xx = np.mgrid[0:rh, 0:rw]
    u_img = (x_left + xx + 0.5) / float(w)
    v_bl = (y_bot + yy + 0.5) / float(h)

    # Normalized head patch coords: u_norm in [0, 1] (0 and 1 = front centerline, 0.5 = back)
    u_norm = np.clip((u_img - u_min) / max(1e-6, u_max - u_min), 0.0, 1.0)
    # v_norm = 0 at crown (v_min_bl = 0.252), 1 at chin (v_max_bl = 0.412)
    v_norm = np.clip((v_bl - v_min_bl) / max(1e-6, v_max_bl - v_min_bl), 0.0, 1.0)

    # Angular distance from front centerline (0 at center front, 0.5 at back)
    d_front = np.minimum(u_norm, 1.0 - u_norm)
    # Signed front offset (+ on left side u_norm small, - on right side u_norm near 1)
    s_front = np.where(u_norm <= 0.5, u_norm, u_norm - 1.0)

    # Only repaint opaque skin pixels (alpha > 0.92) — NEVER touch alpha=0.5 scalp/hairline!
    skin_mask = roi[:, :, 3] > 0.92

    # Smooth luminous anime face gradient (clean bright front, soft warm side-cheek contour)
    side_t = np.clip((d_front - 0.055) / 0.14, 0.0, 1.0)
    side_t = side_t * side_t * (3.0 - 2.0 * side_t)
    # Very gentle under-chin shading at the very bottom (v_norm > 0.90)
    under_chin = np.clip((v_norm - 0.90) / 0.10, 0.0, 1.0)
    under_chin = under_chin * under_chin * (3.0 - 2.0 * under_chin)

    face_rgb = (
        skin_light[None, None, :] * (1.0 - 0.55 * side_t[:, :, None])
        + skin_cheek[None, None, :] * (0.55 * side_t[:, :, None])
    )
    face_rgb = (
        face_rgb * (1.0 - 0.45 * under_chin[:, :, None])
        + skin_shadow[None, None, :] * (0.45 * under_chin[:, :, None])
    )

    # Delicate Genshin anime nose-shadow tick (replaces the old blurry pink oval blotch!)
    nv_c = (FACE_PROFILES[body_key]["nose_y"] - 51.0) / 113.0
    du_n = (s_front - 0.0042) / 0.0036
    dv_n = (v_norm - (nv_c + 0.004)) / 0.0175
    du_tilt = du_n - 0.28 * dv_n
    nose_tick = np.exp(-(du_tilt * du_tilt + dv_n * dv_n))
    face_rgb = face_rgb * (1.0 - 0.62 * nose_tick[:, :, None]) + nose_ink[None, None, :] * (0.62 * nose_tick[:, :, None])

    # Preserve hairline edge shadow smooth above brow (v_norm < 0.38)
    orig_lum = 0.3 * roi[:, :, 0] + 0.59 * roi[:, :, 1] + 0.11 * roi[:, :, 2]
    preserve_hairline = (v_norm < 0.38) & (orig_lum < 0.82)
    paint_mask = skin_mask & (~preserve_hairline)
    roi[:, :, :3] = np.where(paint_mask[:, :, None], face_rgb, roi[:, :, :3])
    arr[y_bot:y_top, x_left:x_right] = roi

    # 2. Paint dedicated sculpted anime ear texture patch in the guaranteed-empty upper-left zone
    eu0 = int(EAR_UV_U0 * uv_u_scale * w)
    eu1 = int(EAR_UV_U1 * uv_u_scale * w)
    ev0 = int(EAR_UV_V0 * h)
    ev1 = int(EAR_UV_V1 * h)
    pad = 6
    py0, py1 = max(0, ev0 - pad), min(h, ev1 + pad)
    px0, px1 = max(0, eu0 - pad), min(w, eu1 + pad)
    ew = max(1, eu1 - eu0)
    eh = max(1, ev1 - ev0)

    eyy, exx = np.mgrid[py0:py1, px0:px1]
    nu = (exx - eu0) / float(ew)
    nv = (eyy - ev0) / float(eh)  # 0 = lobe bottom, 1 = helix top

    ear_rgba = np.ones((py1 - py0, px1 - px0, 4), dtype=np.float32)
    ear_rgba[:, :, :3] = skin_light[None, None, :]

    # Back-of-ear zone (nu > 0.62): slightly warmer shadow skin
    back_m = np.clip((nu - 0.62) / 0.08, 0.0, 1.0)
    ear_rgba[:, :, :3] = (
        ear_rgba[:, :, :3] * (1.0 - back_m[:, :, None])
        + skin_shadow[None, None, :] * back_m[:, :, None]
    )

    # Front ear cup (centered around nu=0.34, nv=0.50): soft recessed concha + anime inner helix line
    du_e = (nu - 0.34) / 0.24
    dv_e = (nv - 0.50) / 0.38
    r_e = np.sqrt(du_e * du_e + dv_e * dv_e)

    concha = np.exp(-(((nu - 0.33) / 0.12) ** 2 + ((nv - 0.45) / 0.17) ** 2))
    ear_rgba[:, :, :3] = (
        ear_rgba[:, :, :3] * (1.0 - 0.72 * concha[:, :, None])
        + ear_cup[None, None, :] * (0.72 * concha[:, :, None])
    )

    helix_arc = (
        np.exp(-((r_e - 0.64) / 0.065) ** 2)
        * np.clip((nv - 0.30) / 0.18, 0.0, 1.0)
        * np.clip((nu - 0.18) / 0.10, 0.0, 1.0)
    )
    fold_arc = (
        np.exp(-(((nu - 0.35 - 0.05 * np.sin((nv - 0.46) * 5.0)) / 0.022) ** 2))
        * np.clip(1.0 - np.abs(nv - 0.48) / 0.20, 0.0, 1.0)
    )
    line_w = np.clip(helix_arc * 0.68 + fold_arc * 0.58, 0.0, 0.85) * (1.0 - back_m)
    ear_rgba[:, :, :3] = (
        ear_rgba[:, :, :3] * (1.0 - line_w[:, :, None])
        + ear_line[None, None, :] * line_w[:, :, None]
    )

    arr[py0:py1, px0:px1] = ear_rgba

    atlas_out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_name = f"__metro_face_atlas_{body_key}"
    old = bpy.data.images.get(tmp_name)
    if old:
        bpy.data.images.remove(old)
    out_img = bpy.data.images.new(tmp_name, width=w, height=h, alpha=True, float_buffer=False)
    out_img.colorspace_settings.name = "sRGB"
    out_img.pixels.foreach_set(np.clip(arr, 0.0, 1.0).ravel())
    out_img.filepath_raw = str(atlas_out_path)
    out_img.file_format = "PNG"
    out_img.save()
    bpy.data.images.remove(out_img)
    return atlas_out_path


def _detect_head_uv_bounds_and_dir(
    obj: bpy.types.Object,
    uv_u_scale: float = 1.0,
) -> tuple[tuple[float, float, float, float], float]:
    """Read exact head UV rectangle (u_min, u_max, v_min_bl, v_max_bl) and u-direction sign from existing mesh."""
    me = obj.data
    head_vg = obj.vertex_groups.get("Head")
    default_bounds = (0.00390625 * uv_u_scale, 0.47265625 * uv_u_scale, 0.251953125, 0.412109375)
    if head_vg is None:
        return (default_bounds, 1.0)
    hidx = head_vg.index
    hvset = {v.index for v in me.vertices if any(g.group == hidx and g.weight > 0.5 for g in v.groups)}
    uv_layer = me.uv_layers[0].data
    u_head_cutoff = 0.50 if uv_u_scale < 0.75 else 1.01
    us: list[float] = []
    vs: list[float] = []
    left_us: list[float] = []
    right_us: list[float] = []
    for poly in me.polygons:
        if all(vi in hvset for vi in poly.vertices):
            # Ignore sculpted ear polygons (placed in the upper-left v_bl in [0.52, 0.66] zone)
            # and right-half outfit headwear/neck polygons (u > 0.50 in 2-zone composite atlases)
            # so re-running replace_head_mesh_with_anime_face on refitted outfits never stretches face UVs!
            poly_us = [float(uv_layer[li].uv.x) for li in poly.loop_indices]
            poly_vs = [float(uv_layer[li].uv.y) for li in poly.loop_indices]
            if (poly_us and max(poly_us) > u_head_cutoff) or (poly_vs and max(poly_vs) > 0.46):
                continue
            for vi, li in zip(poly.vertices, poly.loop_indices):
                u_val = float(uv_layer[li].uv.x)
                v_val = float(uv_layer[li].uv.y)
                us.append(u_val)
                vs.append(v_val)
                co = me.vertices[vi].co
                if co.x > 0.04 and abs(co.y) < 0.05:
                    left_us.append(u_val)
                elif co.x < -0.04 and abs(co.y) < 0.05:
                    right_us.append(u_val)
    if not us:
        return (default_bounds, 1.0)
    bounds = (min(us), max(us), min(vs), max(vs))
    # Verify whether +X (char left) maps to smaller u (< mid) or larger u (> mid)
    u_mid = 0.5 * (bounds[0] + bounds[1])
    left_avg = sum(left_us) / len(left_us) if left_us else bounds[0]
    u_dir = 1.0 if left_avg < u_mid else -1.0
    return bounds, u_dir


def replace_head_mesh_with_anime_face(
    obj: bpy.types.Object,
    body_key: str,
    uv_u_scale: float = 1.0,
    nu: int = 48,
    nv: int = 36,
) -> tuple[float, float, float, float]:
    """Replace the Head-weighted vertices/faces of `obj` with a smooth 48x36 anime head + sculpted ears.

    Preserves all non-head geometry (neck, torso, limbs, hands, clothes) and all 50 vertex groups.
    Returns the detected head UV bounds `(u_min, u_max, v_min_bl, v_max_bl)` for atlas painting.
    """
    me = obj.data
    head_vg = obj.vertex_groups.get("Head")
    if head_vg is None:
        raise ValueError(f"Object '{obj.name}' has no 'Head' vertex group")
    head_idx = head_vg.index

    head_uv_bounds, u_dir = _detect_head_uv_bounds_and_dir(obj, uv_u_scale=uv_u_scale)
    u_min, u_max, v_min_bl, v_max_bl = head_uv_bounds

    # Ensure OutlineTaper UV layer exists
    while len(me.uv_layers) < 2:
        me.uv_layers.new(name="OutlineTaper" if len(me.uv_layers) == 1 else "UVMap")

    # Preserve existing custom normals on non-head loops before editing
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    dvert_layer = bm.verts.layers.deform.verify()
    uv0_layer = bm.loops.layers.uv[0]
    uv1_layer = bm.loops.layers.uv[1]

    # Identify and delete ONLY old Head/Ear faces (never NeckSkin faces that live in the outfit
    # right-half atlas or carry Chest/Neck blend weights!).
    old_head_verts = {
        v for v in bm.verts
        if v[dvert_layer].get(head_idx, 0.0) > 0.92
    }
    u_head_cutoff = 0.50 if uv_u_scale < 0.75 else 1.01
    old_head_faces = [
        f for f in bm.faces
        if all(v in old_head_verts for v in f.verts)
        and max(loop[uv0_layer].uv.x for loop in f.loops) <= u_head_cutoff
    ]
    bmesh.ops.delete(bm, geom=old_head_faces, context="FACES")
    orphan_verts = [v for v in bm.verts if len(v.link_faces) == 0]
    if orphan_verts:
        bmesh.ops.delete(bm, geom=orphan_verts, context="VERTS")

    # Build dense non-uniform v_param distribution (extra rings along cheek, jaw, and chin!)
    v_samples: list[float] = []
    for j in range(nv + 1):
        s = j / float(nv)
        # Allocate 40% of rings to upper cranium (v in [0, 0.54]), 60% to lower face/jaw/chin ([0.54, 1.0])
        if s <= 0.40:
            v_p = (s / 0.40) * 0.54
        else:
            t_low = (s - 0.40) / 0.60
            # Slightly concentrate near the chin curve for buttery-smooth V-chin silhouette
            v_p = 0.54 + 0.46 * (0.86 * t_low + 0.14 * (t_low ** 1.35))
        v_samples.append(v_p)

    # Create 48x36 head grid vertices (nu+1 columns so UV wraps cleanly at front centerline seam)
    grid: list[list[bmesh.types.BMVert]] = []
    grid_pos: list[list[Vector]] = []
    for j, v_p in enumerate(v_samples):
        row_v: list[bmesh.types.BMVert] = []
        row_p: list[Vector] = []
        for i in range(nu + 1):
            u_p = i / float(nu)
            # Match UV wrap direction (u_dir=+1 -> small u is +X left; invert u_p if needed)
            u_eval = (1.0 - u_p) if u_dir > 0.0 else u_p
            pos = eval_anime_head_point_blender(body_key, u_eval, v_p)
            v = bm.verts.new(pos)
            v[dvert_layer][head_idx] = 1.0
            row_v.append(v)
            row_p.append(pos)
        grid.append(row_v)
        grid_pos.append(row_p)

    # Create head faces with exact canonical UV parameterization (preserving hairline/scalp alignment!)
    head_faces: list[bmesh.types.BMFace] = []
    for j in range(nv):
        v0_p = v_samples[j]
        v1_p = v_samples[j + 1]
        for i in range(nu):
            u0_p = i / float(nu)
            u1_p = (i + 1) / float(nu)
            # Note: TurnaroundPassenger warps texture u slightly to undo the vertex concentration
            def atlas_uv(up: float, vp: float) -> tuple[float, float]:
                up_tex = up - 0.75 * math.sin(2.0 * math.pi * up) / (2.0 * math.pi)
                u_a = _lerp(u_min, u_max, _clamp01(up_tex))
                v_a = _lerp(v_min_bl, v_max_bl, _clamp01(vp))
                return (u_a, v_a)

            # Winding: outward normals (+Z at crown, -Y at front face)
            v00 = grid[j][i]
            v10 = grid[j][i + 1]
            v11 = grid[j + 1][i + 1]
            v01 = grid[j + 1][i]

            if u_dir > 0.0:
                quad = (v00, v01, v11, v10)
                uvs_q = (atlas_uv(u0_p, v0_p), atlas_uv(u0_p, v1_p), atlas_uv(u1_p, v1_p), atlas_uv(u1_p, v0_p))
            else:
                quad = (v00, v10, v11, v01)
                uvs_q = (atlas_uv(u0_p, v0_p), atlas_uv(u1_p, v0_p), atlas_uv(u1_p, v1_p), atlas_uv(u0_p, v1_p))

            # Handle top/bottom degenerate pole cleanly as triangles
            try:
                f = bm.faces.new(quad)
                f.smooth = True
                for loop, uv_pt in zip(f.loops, uvs_q):
                    loop[uv0_layer].uv = uv_pt
                    # Slight outline soften right at front chin pole prevents pinhole dot artifact
                    taper_y = 0.25 if (j >= nv - 1) else 0.0
                    loop[uv1_layer].uv = (0.0, 1.0 - taper_y)  # Blender V = 1 - three_v
                head_faces.append(f)
            except ValueError:
                pass

    # Add sculpted left (+1) and right (-1) anime ears weighted 100% to Head
    ear_vert_normals: dict[int, Vector] = {}
    for side in (-1, 1):
        e_verts, e_norms, e_uvs, e_tapers, e_tris = _build_anime_ear_verts_and_faces(
            body_key, side=side, uv_u_scale=uv_u_scale
        )
        bm_ev = []
        for p in e_verts:
            v = bm.verts.new(p)
            v[dvert_layer][head_idx] = 1.0
            bm_ev.append(v)
        for i0, i1, i2 in e_tris:
            try:
                f = bm.faces.new((bm_ev[i0], bm_ev[i1], bm_ev[i2]))
                f.smooth = True
                for loop, idx_local in zip(f.loops, (i0, i1, i2)):
                    loop[uv0_layer].uv = e_uvs[idx_local]
                    loop[uv1_layer].uv = (0.0, 1.0 - e_tapers[idx_local])
            except ValueError:
                pass

    # Explicit outward winding is already exact on both head grid and sculpted ear shells
    bm.to_mesh(me)
    bm.free()

    # Apply smooth front-face ellipsoid normal transfer on Head vertices + weld centerline seam!
    lm = BODY_LANDMARKS[body_key]
    prof = FACE_PROFILES[body_key]
    chin_z = lm["chin"] - prof["chin_drop_m"]
    crown_z = lm["crown"]
    head_center = Vector((0.0, 0.004, 0.5 * (chin_z + crown_z) + 0.012))

    # Build clean per-loop custom normals (preserving non-head normals untouched)
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    # Trigger Blender 5.3 corner normal evaluation
    _ = me.corner_normals

    uv0_data = me.uv_layers[0].data
    head_vset = {
        v.index for v in me.vertices
        if any(g.group == head_idx and g.weight > 0.92 for g in v.groups)
    }

    # Weld normals along the front centerline seam (x ~= 0, y < 0) and apply soft anime face normal smoothing
    loop_normals: list[tuple[float, float, float]] = []
    for poly in me.polygons:
        is_head_poly = (
            all(vi in head_vset for vi in poly.vertices)
            and max(float(uv0_data[li].uv.x) for li in poly.loop_indices) <= u_head_cutoff
        )
        for vi, li in zip(poly.vertices, poly.loop_indices):
            n = Vector(me.corner_normals[li].vector)
            if is_head_poly:
                co = me.vertices[vi].co
                # Keep ear normals crisp (ears sit outside |x| > 0.095*hb near y >= 0.0)
                is_ear = (abs(co.x) > 0.094 * lm["head_breadth"] and co.y > -0.004 and co.z < crown_z - 0.115)
                if not is_ear:
                    # Smooth ellipsoid normal centered in the head
                    sph = Vector((
                        (co.x - head_center.x) * 1.05,
                        (co.y - head_center.y) * 1.00,
                        (co.z - head_center.z) * 0.78,
                    ))
                    if sph.length_squared > 1e-8:
                        sph.normalize()
                    else:
                        sph = Vector((0.0, -1.0, 0.0))
                    # Strongest anime normal smoothing across front face (eliminates harsh nose/jaw triangles)
                    front_w = _smoothstep(-0.02, -0.08, co.y)
                    blend = 0.35 + 0.42 * front_w
                    n = n * (1.0 - blend) + sph * blend
                    # Force exact symmetry on front centerline seam so there's ZERO vertical line down the face
                    if abs(co.x) < 0.0008 and co.y < 0.0:
                        n.x = 0.0
                    if n.length_squared > 1e-8:
                        n.normalize()
            loop_normals.append((float(n.x), float(n.y), float(n.z)))

    me.normals_split_custom_set(loop_normals)
    me.update()
    return head_uv_bounds


def fit_body_position_landmark(
    p_three: tuple[float, float, float],
    src_body: str,
    dst_body: str,
) -> tuple[float, float, float]:
    """Piecewise landmark body fitting (0 -> knee -> hip -> shoulder -> chin -> crown).

    Fixes the uniform-height drift bug where woman -> man refitting placed the man's crown at
    1.760 m instead of exact canonical 1.776 m!
    """
    if src_body == dst_body:
        return p_three
    s = BODY_LANDMARKS[src_body]
    d = BODY_LANDMARKS[dst_body]
    x, y, z = p_three

    # Exact piecewise vertical landmark mapping
    s_knots = (0.0, s["knee"], s["hip"], s["shoulder"], s["chin"], s["crown"])
    d_knots = (0.0, d["knee"], d["hip"], d["shoulder"], d["chin"], d["crown"])

    if y <= s_knots[0]:
        ny = y * (d_knots[1] / max(1e-6, s_knots[1]))
    elif y >= s_knots[-1]:
        ny = d_knots[-1] + (y - s_knots[-1]) * ((d_knots[-1] - d_knots[-2]) / max(1e-6, s_knots[-1] - s_knots[-2]))
    else:
        ny = y
        for i in range(len(s_knots) - 1):
            if s_knots[i] <= y <= s_knots[i + 1]:
                t = (y - s_knots[i]) / max(1e-6, s_knots[i + 1] - s_knots[i])
                ny = _lerp(d_knots[i], d_knots[i + 1], t)
                break

    # Smooth horizontal breadth/depth blend from body -> head above shoulder
    head_blend = _smoothstep(s["shoulder"] - 0.02, s["chin"] + 0.03, y)
    sx = _lerp(d["breadth"] / s["breadth"], d["head_breadth"] / s["head_breadth"], head_blend)
    sz = _lerp(d["depth"] / s["depth"], d["head_breadth"] / s["head_breadth"], head_blend)
    return (x * sx, ny, z * sz)


def apply_anime_face_to_mannequin(
    mannequin_obj: bpy.types.Object,
    atlas_in_path: Path,
    atlas_out_path: Path,
    body_key: str,
    uv_u_scale: float = 1.0,
) -> Path:
    """One-stop helper: replace MannequinBody's head with the reference anime face + ears and update its atlas."""
    head_uv_bounds = replace_head_mesh_with_anime_face(
        mannequin_obj,
        body_key=body_key,
        uv_u_scale=uv_u_scale,
    )
    paint_anime_face_and_ear_atlas(
        atlas_in_path=atlas_in_path,
        atlas_out_path=atlas_out_path,
        body_key=body_key,
        head_uv_bounds=head_uv_bounds,
        uv_u_scale=uv_u_scale,
    )
    return atlas_out_path
