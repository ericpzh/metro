"""Reusable Anatomical S-Curve Anime Body Profile for Phase 2 Blender Garment Draping.

Replaces symmetric `y = 0` straight cylinders with a genuine anime turnaround body contour
(chest projecting forward, lumbar/waist S-curve hollowing inward, seat curving backward,
quads curving forward, knees tucked cleanly, and calves swelling gracefully backward into
slim ankles) while preserving 100% compatibility with Station Designer's 50-bone skeleton.

Every height query returns asymmetric `(y_front, y_back, rx)` in Blender Z-up space
(`+X` = char left, `-Y` = forward, `+Y` = backward, `+Z` = up) so both tight base layers
(bare legs, inner tees, shorts waist) and relaxed outer garments (hoodies, jackets, joggers)
naturally retain an authentic human S-curve profile from Side, 3/4, Front, and Back views.
"""

from __future__ import annotations

import math
from typing import Iterable


def _clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def _catmull_eval(t: float, pts: list[tuple[float, float]]) -> float:
    """Monotone-clamped cubic Hermite interpolation over sorted (t, value) knots."""
    if t <= pts[0][0]:
        return pts[0][1]
    if t >= pts[-1][0]:
        return pts[-1][1]
    i = 0
    while i < len(pts) - 2 and t > pts[i + 1][0]:
        i += 1
    t0, y0 = pts[i]
    t1, y1 = pts[i + 1]
    dt = max(1e-8, t1 - t0)
    u = (t - t0) / dt
    d = (y1 - y0) / dt

    if i > 0:
        tp, yp = pts[i - 1]
        m0 = 0.5 * (d + (y0 - yp) / max(1e-8, t0 - tp))
    else:
        m0 = d
    if i + 2 < len(pts):
        tn, yn = pts[i + 2]
        m1 = 0.5 * ((yn - y1) / max(1e-8, tn - t1) + d)
    else:
        m1 = d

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

    u2 = u * u
    u3 = u2 * u
    h00 = 2.0 * u3 - 3.0 * u2 + 1.0
    h10 = u3 - 2.0 * u2 + u
    h01 = -2.0 * u3 + 3.0 * u2
    h11 = u3 - u2
    return h00 * y0 + h10 * dt * m0 + h01 * y1 + h11 * dt * m1


class AnimeBodyProfile:
    """Piecewise anatomical S-curve contour evaluator anchored to canonical Armature landmarks."""

    def __init__(
        self,
        is_male: bool,
        hips_z: float,
        chest_z: float,
        sh_z: float,
        neck_z: float,
        head_z: float,
        sh_half_x: float,
        th_z: float,
        kn_z: float,
        ft_z: float,
    ) -> None:
        self.is_male = is_male
        self.hips_z = hips_z
        self.chest_z = chest_z
        self.sh_z = sh_z
        self.neck_z = neck_z
        self.head_z = head_z
        self.sh_half_x = sh_half_x
        self.th_z = th_z
        self.kn_z = kn_z
        self.ft_z = ft_z
        self.s = head_z / 1.3723

        # ------------------------------------------------------------------
        # TORSO & PELVIS ANATOMICAL S-CURVE (normalized t_torso from glute base=0 -> neck=1)
        # Note: y_front < 0 is FORWARD (-Y), y_back > 0 is BACKWARD (+Y).
        # ------------------------------------------------------------------
        self.z_pelv_bot = hips_z - 0.115 * self.s
        self.z_neck_top = neck_z + 0.014 * self.s

        if not is_male:
            # Anime female (Manekina / turnaround sheet): clear bust forward, slim lumbar waist cinch,
            # curved glute/pelvis contour, graceful sloping collarbone!
            self._torso_y_front = [
                (0.00, -0.074 * self.s),  # lower hip/crotch front
                (0.18, -0.088 * self.s),  # lower belly / pelvis front
                (0.38, -0.074 * self.s),  # slim waist cinch (curves inward!)
                (0.56, -0.094 * self.s),  # lower ribcage / underbust
                (0.73, -0.120 * self.s),  # bust / chest apex forward!
                (0.87, -0.088 * self.s),  # upper chest / clavicle slope
                (1.00, -0.044 * self.s),  # neck front base
            ]
            self._torso_y_back = [
                (0.00, 0.086 * self.s),   # lower glute curve
                (0.16, 0.112 * self.s),   # full anime seat/glute apex backward!
                (0.42, 0.062 * self.s),   # lumbar small-of-back S-curve hollow!
                (0.66, 0.096 * self.s),   # mid-upper thoracic back
                (0.82, 0.104 * self.s),   # shoulder blade apex backward!
                (0.93, 0.078 * self.s),   # upper trapezius slope
                (1.00, 0.046 * self.s),   # nape of neck
            ]
            self._torso_rx = [
                (0.00, 0.120 * self.s),   # lower hip (matches outer thigh 0.064 + 0.066)
                (0.18, 0.124 * self.s),   # outer hip curve
                (0.42, 0.094 * self.s),   # graceful slim anime waist taper!
                (0.66, 0.104 * self.s),   # ribcage (cleanly inside LeftArm.x=0.118 -> zero arm clip!)
                (0.84, sh_half_x * 0.94), # deltoid/shoulder breadth entering armhole
                (0.94, 0.082 * self.s),   # trapezius slope
                (1.00, 0.044 * self.s),   # neck base
            ]
        else:
            # Anime male (Manekin + user's red side-profile sketch!):
            # Clear forward chest, athletic lumbar S-curve waist tuck, sculpted seat curve,
            # broader upper back & V-tapered athletic torso!
            self._torso_y_front = [
                (0.00, -0.082 * self.s),  # lower pelvis front
                (0.18, -0.094 * self.s),  # hip front
                (0.40, -0.080 * self.s),  # athletic waist tuck inward!
                (0.60, -0.108 * self.s),  # lower pecs
                (0.76, -0.124 * self.s),  # forward chest / pec apex!
                (0.89, -0.094 * self.s),  # upper chest / clavicle slope
                (1.00, -0.050 * self.s),  # neck front base
            ]
            self._torso_y_back = [
                (0.00, 0.088 * self.s),   # lower glute
                (0.16, 0.108 * self.s),   # glute / seat curve backward!
                (0.42, 0.068 * self.s),   # distinct lumbar hollow S-curve!
                (0.66, 0.106 * self.s),   # mid thoracic back
                (0.82, 0.116 * self.s),   # shoulder blade / upper back curve!
                (0.93, 0.088 * self.s),   # upper trapezius
                (1.00, 0.052 * self.s),   # nape of neck
            ]
            self._torso_rx = [
                (0.00, 0.134 * self.s),   # lower hip (matches outer thigh 0.075 + 0.087)
                (0.18, 0.138 * self.s),   # outer hip
                (0.42, 0.116 * self.s),   # slim athletic waist taper!
                (0.68, 0.130 * self.s),   # ribcage (cleanly inside LeftArm.x=0.152*s -> zero arm clip!)
                (0.84, sh_half_x * 0.95), # athletic shoulder breadth entering armhole
                (0.94, 0.096 * self.s),   # trapezius slope
                (1.00, 0.050 * self.s),   # neck base
            ]

        # ------------------------------------------------------------------
        # LEG ANATOMICAL S-CURVE (normalized t_leg from ankle=0 -> hip/thigh top=1)
        # Captures forward quad curve, sleek tucked knee, backward calf curve, slim Achilles ankle!
        # ------------------------------------------------------------------
        self.z_leg_bot = ft_z
        self.z_leg_top = th_z + 0.015 * self.s
        # Relative y offsets from the straight thigh->ankle bone line:
        #   y_front < 0 (forward), y_back > 0 (backward), rx = half-width
        if not is_male:
            self._leg_y_front = [
                (0.00, -0.030 * self.s),  # slim ankle front
                (0.16, -0.033 * self.s),  # lower shin
                (0.34, -0.040 * self.s),  # mid shin (sleek straight line)
                (0.50, -0.044 * self.s),  # kneecap (slightly neat/recessed vs quad)
                (0.68, -0.060 * self.s),  # mid-lower quad curving forward!
                (0.86, -0.070 * self.s),  # upper quad fullness
                (1.00, -0.072 * self.s),  # hip join front
            ]
            self._leg_y_back = [
                (0.00, 0.032 * self.s),   # slim Achilles tendon!
                (0.14, 0.035 * self.s),   # lower calf taper
                (0.32, 0.054 * self.s),   # GRACEFUL CALF SWELL BACKWARD!
                (0.46, 0.043 * self.s),   # back-of-knee hollow tuck!
                (0.54, 0.046 * self.s),   # just above knee
                (0.74, 0.068 * self.s),   # hamstring swell
                (0.92, 0.088 * self.s),   # under-glute fullness
                (1.00, 0.095 * self.s),   # glute transition
            ]
            self._leg_rx = [
                (0.00, 0.029 * self.s),   # slim ankle
                (0.14, 0.033 * self.s),
                (0.32, 0.045 * self.s),   # calf width
                (0.48, 0.043 * self.s),   # sleek knee
                (0.72, 0.058 * self.s),   # mid thigh
                (0.90, 0.068 * self.s),   # upper thigh
                (1.00, 0.072 * self.s),   # hip join
            ]
        else:
            self._leg_y_front = [
                (0.00, -0.034 * self.s),  # ankle front
                (0.16, -0.038 * self.s),
                (0.34, -0.046 * self.s),  # shin
                (0.50, -0.050 * self.s),  # kneecap
                (0.68, -0.068 * self.s),  # quad curving forward!
                (0.86, -0.078 * self.s),  # upper thigh front
                (1.00, -0.080 * self.s),
            ]
            self._leg_y_back = [
                (0.00, 0.035 * self.s),   # Achilles ankle
                (0.14, 0.039 * self.s),
                (0.32, 0.060 * self.s),   # athletic calf curve backward!
                (0.46, 0.048 * self.s),   # back-of-knee tuck!
                (0.54, 0.052 * self.s),
                (0.74, 0.074 * self.s),   # hamstring
                (0.92, 0.092 * self.s),   # seat transition
                (1.00, 0.096 * self.s),
            ]
            self._leg_rx = [
                (0.00, 0.033 * self.s),
                (0.14, 0.038 * self.s),
                (0.32, 0.050 * self.s),
                (0.48, 0.049 * self.s),
                (0.72, 0.066 * self.s),
                (0.90, 0.076 * self.s),
                (1.00, 0.080 * self.s),
            ]

    def torso_bounds(self, z: float) -> tuple[float, float, float]:
        """Return raw anatomical `(y_front, y_back, rx)` at height `z`."""
        t = _clamp01((z - self.z_pelv_bot) / max(0.05, self.z_neck_top - self.z_pelv_bot))
        return (
            _catmull_eval(t, self._torso_y_front),
            _catmull_eval(t, self._torso_y_back),
            _catmull_eval(t, self._torso_rx),
        )

    def torso_draped(
        self,
        z: float,
        ease_x: float = 0.0,
        ease_front: float = 0.0,
        ease_back: float = 0.0,
        waist_fill: float = 0.0,
    ) -> tuple[float, float, float]:
        """Return cloth-draped `(y_front, y_back, rx)` preserving the S-curve silhouette!

        `waist_fill` in [0, 1] softly bridges the deep waist hollow for loose garments (like a
        relaxed hoodie: `waist_fill ~ 0.32` retains 68% of the human S-curve while adding cozy drape!).
        """
        yf, yb, rx = self.torso_bounds(z)
        if waist_fill > 1e-4:
            # Reference chord between hip apex and chest/shoulder apex so loose fabric bridges slightly
            # without turning into a straight trunk!
            t = _clamp01((z - self.z_pelv_bot) / max(0.05, self.z_neck_top - self.z_pelv_bot))
            # Waist region peaks smoothly around t = 0.40
            w_env = math.exp(-((t - 0.40) / 0.20) ** 2)
            yf_bridge = -0.104 * self.s if not self.is_male else -0.109 * self.s
            yb_bridge = 0.098 * self.s if not self.is_male else 0.106 * self.s
            rx_bridge = 0.114 * self.s if not self.is_male else 0.132 * self.s
            f = waist_fill * w_env
            yf = yf * (1.0 - f) + min(yf, yf_bridge) * f
            yb = yb * (1.0 - f) + max(yb, yb_bridge) * f
            rx = rx * (1.0 - f) + max(rx, rx_bridge) * f
        return (yf - ease_front, yb + ease_back, rx + ease_x)

    def eval_torso_xy(
        self,
        az: float,
        y_front: float,
        y_back: float,
        rx: float,
    ) -> tuple[float, float]:
        """Evaluate asymmetric `(x, y)` on the torso cross-section for azimuth `az` (`0` = front `-Y`)."""
        cf = math.cos(az)
        sf = math.sin(az)
        # Smooth asymmetric ellipse: front half uses |y_front|, back half uses y_back,
        # with subtle anatomical chest/back flatness (superellipse n ~ 2.15)
        y_center = 0.5 * (y_front + y_back)
        ry_half = 0.5 * (y_back - y_front)
        # Shift center slightly forward/back smoothly so front apex hits exact y_front and back hits y_back!
        y = y_center - cf * ry_half
        x = sf * rx
        return (x, y)

    def leg_bounds(self, z: float) -> tuple[float, float, float]:
        """Return anatomical bare-leg `(y_front, y_back, rx)` relative to the leg centerline at height `z`."""
        t = _clamp01((z - self.z_leg_bot) / max(0.05, self.z_leg_top - self.z_leg_bot))
        return (
            _catmull_eval(t, self._leg_y_front),
            _catmull_eval(t, self._leg_y_back),
            _catmull_eval(t, self._leg_rx),
        )
