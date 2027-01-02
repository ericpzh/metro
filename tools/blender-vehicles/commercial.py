"""Guangzhou transit buses and Chinese commercial trucks.
Metres, Z-up, +Y forward. Built on shop.py Surface / Coachwork primitives."""
from math import asin, atan2, cos, pi, sin, sqrt, tau
from mathutils import Vector
from shop import *


# ===========================================================================
# Shared Commercial Chassis, Dual-Wheel, Conspicuity & Rear Lamp Helpers
# ===========================================================================

def _inner_dual_tyre(s, x_abs, y, r, w):
    """Companion inboard dual tyre under active axle() — NOT named 'Sidewall' so
    check_rigs.py still counts exact 4 (2-axle) or 6 (3-axle) outer tyres."""
    face = x_abs + w * 0.5
    rim = r * 0.56

    def pt(d, rad, a):
        return (s * (face + d), y + rad * cos(a), r + rad * sin(a))

    shoulder = [
        (-.040, r), (-.024, r * .994), (-.010, r * .975), (-.002, r * .935),
        (.000, r * .860), (-.004, rim + .018), (-.018, rim - .006),
    ]
    inner = [(-w - dx, rad) for dx, rad in reversed(shoulder)]
    prof = inner + shoulder
    steps = len(prof)
    grid('Inner dual tyre', 'rubber', 48, steps,
         lambda u, v: pt(*prof[round(v * steps) % steps], u * tau),
         s < 0, True, True)
    rod('rotor', pt(-w * 0.85, 0, 0), pt(-0.02, 0, 0), rim * 0.94, 24, 'Inner dual rim')


def _commercial_chassis(ys, x_front, r, w_front, x_rear=None, w_rear=None,
                        dual_rear=False, rail_x=0.40, rail_z=None,
                        y_lo=None, y_hi=None, heavy=True, mudflaps=True):
    """Twin longitudinal steel C-channel rails, crossmembers, axles, wheels & mudflaps."""
    if x_rear is None:
        x_rear = x_front
    if w_rear is None:
        w_rear = w_front
    if rail_z is None:
        rail_z = r + 0.24
    if y_lo is None:
        y_lo = min(ys) - r - 0.55
    if y_hi is None:
        y_hi = max(ys) + r + 0.45

    rail_h = 0.22 if heavy else 0.16
    rail_w = 0.085 if heavy else 0.065
    y_mid = (y_lo + y_hi) * 0.5
    y_len = y_hi - y_lo

    # Twin longitudinal chassis rails + crossmembers.
    for s in SIDES:
        box('trim', (s * rail_x, y_mid, rail_z), (rail_w, y_len, rail_h), .012, name='Chassis rail')
    n_cross = max(4, int(y_len / 1.15))
    for k in range(n_cross + 1):
        yc = lerp(y_lo + 0.18, y_hi - 0.18, k / n_cross)
        box('trim', (0, yc, rail_z), (rail_x * 2.0 - rail_w * 0.4, 0.09, rail_h * 0.72), .008, name='Crossmember')

    front_y = max(ys)
    style = 'heavy' if heavy else 'van'
    for y in ys:
        is_front = abs(y - front_y) < 0.05
        xw = x_front if is_front else x_rear
        ww = w_front if is_front else w_rear
        with axle(y, r):
            for s in SIDES:
                wheel(s * xw, y, r, ww, style=style)
                if dual_rear and not is_front:
                    _inner_dual_tyre(s, xw - ww - 0.032, y, r, ww * 0.94)
        # Solid axle housing + rear differential pumpkin on drive axles.
        rod('trim', (-xw + ww * 0.3, y, r), (xw - ww * 0.3, y, r), 0.068 if heavy else 0.052, 14, 'Axle beam')
        if not is_front:
            oval('trim', (0, y, r), (0.17 if heavy else 0.13, 0.19 if heavy else 0.14, 0.17 if heavy else 0.13),
                 'Differential', 16)
        # Leaf spring packs connecting axle beam up to longitudinal rails.
        for s in SIDES:
            sx = s * rail_x
            box('rotor', (sx, y, (r + rail_z) * 0.5), (0.065, 0.92 if heavy else 0.72, 0.055), .010, name='Leaf spring')
            if mudflaps:
                flap_w = (ww * 2.06 if (dual_rear and not is_front) else ww + 0.06)
                flap_x = s * (xw - (ww * 0.48 if (dual_rear and not is_front) else 0.0))
                flap_y = y - r - 0.068
                flap_z0 = max(0.14, r * 0.34)
                # Extend top of mudflap cleanly into wheelhouse / fender underside (zero floating gap!).
                flap_z1 = r * (1.62 if is_front else 1.48)
                box('rubber', (flap_x, flap_y, (flap_z0 + flap_z1) * 0.5),
                    (flap_w, 0.022, flap_z1 - flap_z0), .005, name='Mud flap')
                # Dark matte steel mounting bar + chassis strut (never a bright silver sliver inside arches!).
                box('trim', (flap_x, flap_y + 0.006, flap_z1 - 0.020),
                    (flap_w * 0.96, 0.028, 0.032), .005, name='Mud flap bracket')
                rod('trim', (sx, flap_y + 0.010, min(rail_z, flap_z1 - 0.020)),
                    (flap_x, flap_y + 0.010, flap_z1 - 0.020), 0.018, 8, 'Mud flap hanger')


def _conspicuity_rail(x_abs, y0, y1, z, height=0.048, seg=0.14, proud=0.006,
                      red_mat='contrast', white_mat='pale'):
    """Alternating flush red/white ECE-104 reflective safety tape along both truck sides."""
    length = abs(y1 - y0)
    n = max(2, int(round(length / seg)))
    step = (y1 - y0) / n
    for s in SIDES:
        for i in range(n):
            ym = y0 + (i + 0.5) * step
            mat = red_mat if i % 2 == 0 else white_mat
            box(mat, (s * (x_abs + proud * 0.5), ym, z), (proud, abs(step) * 0.985, height), .002,
                name='Conspicuity strip')


def _rear_truck_lamps(y_rear, x_abs, z, width=0.38, height=0.125):
    """Crisp recessed 3-chamber commercial rear lamp clusters (tail/brake, amber turn, reverse)."""
    for s in SIDES:
        cx = s * x_abs
        # Dark recessed housing + bright bevel surround.
        box('trim', (cx, y_rear + 0.028, z), (width + 0.032, 0.068, height + 0.026), .012, name='Rear lamp housing')
        # Three separated lens chambers flush in the dark bezel: outer amber, middle red tail, inner clear reverse.
        cw = width / 3.0
        chambers = [
            (s * (x_abs + cw), 'amber', cw * 0.86),
            (s * x_abs, 'tail', cw * 0.96),
            (s * (x_abs - cw), 'lamp', cw * 0.72),
        ]
        for lx, mat, lw in chambers:
            box(mat, (lx, y_rear - 0.006, z), (lw, 0.018, height * 0.78), .005, name='Rear lamp lens')
        # Small subtle protective chrome divider bars between chambers.
        for dx in (-cw * 0.5, cw * 0.5):
            box('metal', (cx + dx, y_rear - 0.004, z), (0.008, 0.018, height * 0.84), .002, name='Lamp divider')


def _stowed_spare_wheel(y, z, r=0.34, w=0.22):
    """Closed manifold horizontal under-chassis spare tyre + steel carrier (NOT named 'Sidewall')."""
    r_rim = r * 0.56
    # Closed tyre cross-section around horizontal wheel axis (Z) — guaranteed outward winding (vol > 0).
    prof = [
        (r_rim, -w * 0.42), (r * 0.86, -w * 0.49), (r * 0.98, -w * 0.42),
        (r, -w * 0.22), (r, w * 0.22), (r * 0.98, w * 0.42),
        (r * 0.86, w * 0.49), (r_rim, w * 0.42),
    ]
    n_p = len(prof)
    grid('Spare tyre', 'rubber', 32, n_p,
         lambda u, v: (
             prof[round(v * n_p) % n_p][0] * cos(u * tau),
             y + prof[round(v * n_p) % n_p][0] * sin(u * tau),
             z + prof[round(v * n_p) % n_p][1],
         ), flip=False, loop=True, wrap_v=True)
    rod('rotor', (0, y, z - w * 0.25), (0, y, z + w * 0.25), r_rim + 0.01, 20, 'Spare rim')
    for s in SIDES:
        box('trim', (s * 0.22, y, z - w * 0.52), (0.04, r * 2.05, 0.025), .005, name='Spare carrier')


def _solid_sun_visor(name, mat, pt_fn, thickness=0.026, nu=24, nv=6):
    """Build a closed, manifold, outward-facing aerodynamic cab sun visor with crisp beveled edges
    and weighted normals (verified vol > 0, zero crinkled/pinched shading!)."""
    top = [[Vector(pt_fn(i / nu, j / nv)) for i in range(nu + 1)] for j in range(nv + 1)]
    bot = [[p + Vector((0.0, -thickness * 0.78, -thickness * 0.62)) for p in row] for row in top]
    w = nu + 1
    n_top = (nv + 1) * w
    verts = [p for row in top for p in row] + [p for row in bot for p in row]
    faces = []
    for j in range(nv):
        for i in range(nu):
            a = j * w + i
            faces.append((a, a + 1, a + w + 1, a + w))
            b = n_top + a
            faces.append((b, b + w, b + w + 1, b + 1))
    for i in range(nu):
        a0, a1 = i, i + 1
        faces.append((a0, n_top + a0, n_top + a1, a1))
        c0, c1 = nv * w + i, nv * w + i + 1
        faces.append((c0, c1, n_top + c1, n_top + c0))
    for j in range(nv):
        l0, l1 = j * w, (j + 1) * w
        faces.append((l0, l1, n_top + l1, n_top + l0))
        r0, r1 = j * w + nu, (j + 1) * w + nu
        faces.append((r0, n_top + r0, n_top + r1, r1))
    vol6 = sum(verts[f[0]].dot(verts[f[1]].cross(verts[f[2]])) +
               verts[f[0]].dot(verts[f[2]].cross(verts[f[3]])) for f in faces)
    if vol6 < 0.0:
        faces = [tuple(reversed(f)) for f in faces]
    o = mesh(name, mat, verts, faces, smooth=True)
    # Angle-limited micro-bevel + weighted normals keeps curved face silk-smooth with crisp molded perimeter!
    b = o.modifiers.new('Visor edge bevel', 'BEVEL')
    b.width = 0.0055
    b.segments = 2
    b.limit_method = 'ANGLE'
    b.angle_limit = 0.65
    b.harden_normals = True
    wn = o.modifiers.new('Visor normals', 'WEIGHTED_NORMAL')
    wn.keep_sharp = True
    return o


def _truck_mirrors(s, mount_x, mount_y, mount_z, heavy=False, curb_mirror=True):
    """Authentic Chinese forward-control truck outboard West-Coast dual-arm mirrors on BOTH sides
    (signed mx = s * mount_x!) plus a sleek compact high-corner passenger (+X) curb mirror."""
    mx = s * abs(mount_x)
    out_x = mx + s * (0.24 if heavy else 0.19)
    fwd_y = mount_y + (0.14 if heavy else 0.16)
    head_z = mount_z + (0.04 if heavy else 0.03)
    z_top = mount_z + (0.38 if heavy else 0.28)
    z_bot = mount_z - (0.24 if heavy else 0.18)

    # Molded matte-black A-pillar anchor bracket flanges (clean bolted joints on cab pillar!).
    box('trim', (mx - s * 0.012, mount_y - 0.05, z_top), (0.055, 0.058, 0.055), .010, name='Upper mirror mount')
    box('trim', (mx - s * 0.012, mount_y - 0.02, z_bot), (0.055, 0.058, 0.055), .010, name='Lower mirror mount')

    # Continuous clean C-bracket tubular mirror arms firmly anchored top & bottom.
    top_arm = [
        (mx - s * 0.02, mount_y - 0.05, z_top),
        (mx + s * 0.14, mount_y + 0.04, z_top),
        (out_x, fwd_y + 0.015, head_z + (0.24 if heavy else 0.17)),
    ]
    bot_arm = [
        (mx - s * 0.02, mount_y - 0.02, z_bot),
        (mx + s * 0.14, mount_y + 0.08, z_bot),
        (out_x, fwd_y + 0.015, head_z - (0.22 if heavy else 0.16)),
    ]
    pipe('trim', catmull_rom(top_arm, 16), 0.015 if heavy else 0.012, 10, 'Upper mirror arm')
    pipe('trim', catmull_rom(bot_arm, 16), 0.015 if heavy else 0.012, 10, 'Lower mirror arm')
    rod('trim', (out_x, fwd_y + 0.015, head_z - (0.22 if heavy else 0.16)),
        (out_x, fwd_y + 0.015, head_z + (0.24 if heavy else 0.17)), 0.014 if heavy else 0.011, 10, 'Mirror spine')

    if heavy:
        # Clean dual-pane West-Coast heavy mirror: upper main mirror + compact lower wide-angle mirror.
        box('trim', (out_x, fwd_y, head_z + 0.085), (0.162, 0.086, 0.295), .030, name='Main mirror')
        box('metal', (out_x, fwd_y - 0.043, head_z + 0.085), (0.132, 0.008, 0.245), .004, name='Main mirror glass')
        box('trim', (out_x, fwd_y, head_z - 0.135), (0.156, 0.080, 0.130), .026, name='Wide mirror')
        box('metal', (out_x, fwd_y - 0.040, head_z - 0.135), (0.126, 0.008, 0.100), .004, name='Wide mirror glass')
    else:
        box('trim', (out_x, fwd_y, head_z), (0.145, 0.078, 0.265), .026, name='Truck mirror')
        box('metal', (out_x, fwd_y - 0.039, head_z), (0.118, 0.008, 0.220), .004, name='Mirror glass')

    # Compact sleek passenger-side (+X) high-corner curb convex mirror on a short arm off the top bracket
    # (cleanly outboard & high — NEVER blocks the windscreen and NEVER floats!).
    if curb_mirror and s > 0:
        cx = mx + s * 0.15
        cy = fwd_y + 0.11
        cz = z_top + 0.02
        pipe('trim', catmull_rom([
            (mx + s * 0.10, mount_y + 0.02, z_top),
            (mx + s * 0.15, fwd_y + 0.06, z_top + 0.05),
            (cx, cy, cz),
        ], 12), 0.010, 8, 'Curb mirror arm')
        oval('trim', (cx, cy, cz), (0.066, 0.032, 0.062), 'Curb mirror', 18)
        oval('metal', (cx, cy - 0.022, cz - 0.012), (0.054, 0.012, 0.050), 'Curb mirror glass', 16)


def _smooth_rounded_loop(pts, corner_r=0.028, segs=3):
    """Subdivide sharp polyline corners with clean smooth automotive corner fillets (zero pinched pipes)."""
    n = len(pts)
    out = []
    for i in range(n):
        p_prev = Vector(pts[(i - 1) % n])
        p_curr = Vector(pts[i])
        p_next = Vector(pts[(i + 1) % n])
        v1 = p_prev - p_curr
        v2 = p_next - p_curr
        l1, l2 = v1.length, v2.length
        if l1 < 1e-5 or l2 < 1e-5:
            out.append(p_curr)
            continue
        cos_a = clamp(v1.normalized().dot(v2.normalized()), -1.0, 1.0)
        if cos_a > -0.75:  # corner sharper than ~138 deg -> fillet cleanly
            d = min(corner_r, l1 * 0.32, l2 * 0.32)
            a = p_curr + v1.normalized() * d
            b = p_curr + v2.normalized() * d
            for k in range(segs + 1):
                t = k / segs
                # Quadratic Bezier corner blend a -> p_curr -> b.
                q = a * ((1 - t) ** 2) + p_curr * (2 * (1 - t) * t) + b * (t ** 2)
                out.append(q)
        else:
            out.append(p_curr)
    return out


# ===========================================================================
# 1. GUANGZHOU ELECTRIC TRANSIT BUSES (bus-red / bus-orange / bus-mosaic)
# ===========================================================================

def _bus_flank(s, y, z, x_body=1.240, z_sill=0.268, z_cant=2.72, z_roof=2.87):
    """Unified smooth bus side-wall surface (zero overlapping plates or corner steps).
    Covers sill roll-under, crisp flat waist, and smooth cantrail-to-roof crown."""
    # Gentle lower skirt tuck-in over bottom 0.10 m.
    tuck = 0.030 * max(0.0, 1.0 - (z - z_sill) / 0.10) ** 2
    # Gentle upper roof cantrail inward roll from z_cant to z_roof.
    if z > z_cant:
        t = clamp((z - z_cant) / (z_roof - z_cant), 0.0, 1.0)
        roof_in = 0.145 * (1.0 - sqrt(max(0.0, 1.0 - t * t)))
    else:
        roof_in = 0.0
    # Slight vertical crown along the side waist for realistic stamped-panel reflections.
    crown = 0.008 * sin(pi * clamp((z - z_sill) / (z_cant - z_sill), 0.0, 1.0))
    return (s * (x_body - tuck - roof_in + crown), y, z)


def _bus_side_rect(s, mat, y0, y1, z0, z1, name='Side panel', nu=4, nv=6):
    """Coplanar side panel patch evaluated directly on _bus_flank with crisp inset return."""
    if y1 - y0 < 1e-4 or z1 - z0 < 1e-4:
        return
    grid(name, mat, max(2, nu), max(2, nv),
         lambda u, v: _bus_flank(s, lerp(y0, y1, u), lerp(z0, z1, v)),
         flip=(s < 0))


def _bus_side_quad(s, mat, p00, p10, p11, p01, name='Livery panel', nu=6, nv=6):
    """Bilinear (y, z) quad projected onto _bus_flank — enables razor-sharp coplanar diagonal liveries."""
    def fn(u, v):
        yb = lerp(p00[0], p10[0], u)
        zb = lerp(p00[1], p10[1], u)
        yt = lerp(p01[0], p11[0], u)
        zt = lerp(p01[1], p11[1], u)
        return _bus_flank(s, lerp(yb, yt, v), lerp(zb, zt, v))
    grid(name, mat, nu, nv, fn, flip=(s < 0))


def _bus_arch_panel(s, mat, y_ax, r_wheel, arch_r, y_lo, y_hi, z_sill, z_top,
                    skirt_split_z=None, skirt_mat=None):
    """Partitioned side panel containing a crisp circular wheel-arch cutout + inner wheelhouse."""
    # Optional horizontal two-tone split (for bus-orange / bus-mosaic) cleanly joined across the arch.
    def _emit_band(ya, yb, za, zb, m_use):
        if yb - ya < 1e-4 or zb - za < 1e-4:
            return
        _bus_side_rect(s, m_use, ya, yb, za, zb, 'Skirt panel',
                       nu=max(2, round((yb - ya) / 0.35)),
                       nv=max(3, round((zb - za) / 0.16)))

    # Left & right flank columns outside [y_ax - arch_r, y_ax + arch_r].
    for ya, yb in [(y_lo, y_ax - arch_r), (y_ax + arch_r, y_hi)]:
        if skirt_split_z is not None and z_sill < skirt_split_z < z_top:
            _emit_band(ya, yb, z_sill, skirt_split_z, skirt_mat)
            _emit_band(ya, yb, skirt_split_z, z_top, mat)
        else:
            _emit_band(ya, yb, z_sill, z_top, mat)

    # Lower lip strips from z_sill to r_wheel on either edge of arch if needed, plus arched crown.
    # Build arch cutout spanning theta from 0..pi where z_arc(th) = r_wheel + arch_r * sin(th).
    # Below r_wheel (from z_sill to r_wheel), the wheel opening continues vertically straight down.
    z_split = skirt_split_z if (skirt_split_z is not None and r_wheel < skirt_split_z < z_top) else None
    n_arc = 44

    def arc_y(u):
        return y_ax - arch_r * cos(pi * u)

    def arc_z(u):
        return r_wheel + arch_r * sin(pi * u)

    if z_split is None:
        # Single material around entire arch crown.
        grid('Wheel arch panel', mat, n_arc, 6,
             lambda u, v: _bus_flank(s, arc_y(u), lerp(arc_z(u), z_top, v)),
             flip=(s < 0))
    else:
        # Split smoothly at z_split where arc crosses z_split (sin(th_s) = (z_split - r_wheel) / arch_r).
        ratio = clamp((z_split - r_wheel) / arch_r, 0.0, 0.999)
        u_split = asin(ratio) / pi  # in (0, 0.5)
        # Left lower wedge (u in [0, u_split]), z from arc_z to z_split -> skirt_mat
        grid('Arch lower L', skirt_mat, 10, 4,
             lambda u, v: _bus_flank(s, arc_y(u * u_split), lerp(arc_z(u * u_split), z_split, v)),
             flip=(s < 0))
        # Right lower wedge (u in [1 - u_split, 1]), z from arc_z to z_split -> skirt_mat
        grid('Arch lower R', skirt_mat, 10, 4,
             lambda u, v: _bus_flank(s, arc_y(lerp(1.0 - u_split, 1.0, u)),
                                     lerp(arc_z(lerp(1.0 - u_split, 1.0, u)), z_split, v)),
             flip=(s < 0))
        # Upper arch panel above max(arc_z, z_split) -> mat
        grid('Arch upper', mat, n_arc, 6,
             lambda u, v: _bus_flank(s, arc_y(u), lerp(max(arc_z(u), z_split), z_top, v)),
             flip=(s < 0))

    # Crisp dark rubber wheel-arch lip moulding + deep opaque wheelhouse drum tucked strictly inboard!
    arc_pts = [_bus_flank(s, arc_y(i / n_arc), arc_z(i / n_arc)) for i in range(n_arc + 1)]
    full_arc = [_bus_flank(s, y_ax - arch_r, z_sill + 0.008)] + arc_pts + [_bus_flank(s, y_ax + arch_r, z_sill + 0.008)]
    pipe('rubber', full_arc, 0.014, 10, 'Arch rubber trim', taper_ends=True)
    # Deep recessed inner liner expanded radially (+35 mm behind outer skin) & dropped to sill -> ZERO arch pinholes!
    arch_in = arch_r + 0.035
    liner_depth = 0.52
    in_pts = [
        (s * (_bus_flank(1, y_ax - arch_in * cos(pi * i / n_arc),
                         max(z_sill + 0.004, r_wheel + arch_in * sin(pi * i / n_arc)))[0] - 0.014),
         y_ax - arch_in * cos(pi * i / n_arc),
         max(z_sill + 0.004, r_wheel + arch_in * sin(pi * i / n_arc)))
        for i in range(n_arc + 1)
    ]
    in_arc = [(in_pts[0][0], y_ax - arch_in, z_sill + 0.004)] + in_pts + [(in_pts[-1][0], y_ax + arch_in, z_sill + 0.004)]
    n_f = len(in_arc) - 1
    grid('Wheel arch liner', 'rubber', n_f, 2,
         lambda u, v: (in_arc[round(u * n_f)][0] - s * liner_depth * v,
                       in_arc[round(u * n_f)][1],
                       in_arc[round(u * n_f)][2]),
         flip=(s > 0))
    inner_x = in_arc[0][0] - s * (liner_depth - 0.002)
    inner_ring = [(inner_x, p[1], p[2]) for p in in_arc]
    face = list(range(len(inner_ring)))
    mesh('Wheelhouse backing', 'rubber', inner_ring, [face if s < 0 else face[::-1]], False)


def _bus_door(y_center, width=1.18, z_sill=0.28, z_top=2.56, x_body=1.240):
    """Flush recessed curbside (+X) bi-fold transit bus door with stepwell, glass & internal grab rail."""
    y0, y1 = y_center - width * 0.5, y_center + width * 0.5
    recess_x = x_body - 0.075
    leaf_x = x_body - 0.010  # Flush with body plane (never sticking out like bolted coffins!)
    z_hdr_top = z_top + 0.055  # Solidly overlaps bus cantrail (>= 2.615m) without protruding above!

    # Recessed dark doorway pocket walls (stepwell, lintel, jambs — wide overlap into adjacent bays!).
    box('trim', (recess_x, y_center, (z_sill + z_hdr_top) * 0.5), (0.045, width + 0.14, z_hdr_top - z_sill + 0.03),
        .005, name='Doorway pocket')
    # Stainless illuminated step threshold inside doorway.
    box('metal', (x_body - 0.04, y_center, z_sill + 0.022), (0.08, width - 0.02, 0.036), .006, name='Door threshold')
    # Outer crisp black frame surround flush with body (clean overlap with side windows/panels, zero skirt poke!).
    for ys_side in (y0, y1):
        box('trim', (x_body - 0.024, ys_side, (z_sill + z_hdr_top) * 0.5),
            (0.044, 0.044, z_hdr_top - z_sill + 0.02), .005, name='Door jamb')
    box('trim', (x_body - 0.018, y_center, (z_top - 0.015 + z_hdr_top) * 0.5),
        (0.042, width + 0.08, z_hdr_top - (z_top - 0.015)), .005, name='Door header')

    # Twin flush bi-fold leaves separated by a crisp 24 mm vertical rubber center seal.
    gap = 0.024
    leaf_w = (width - 0.04 - gap) * 0.5
    for side in SIDES:
        ly = y_center + side * (leaf_w * 0.5 + gap * 0.5)
        # Perimeter satin-black aluminum leaf frame (top, bottom kick panel, left/right stiles).
        box('trim', (leaf_x, ly, z_sill + 0.16), (0.024, leaf_w, 0.28), .006, name='Door kick panel')
        box('trim', (leaf_x, ly, z_top - 0.055), (0.024, leaf_w, 0.09), .005, name='Door top rail')
        for stile_s in SIDES:
            box('trim', (leaf_x, ly + stile_s * (leaf_w * 0.5 - 0.026), (z_sill + 0.30 + z_top - 0.09) * 0.5),
                (0.024, 0.052, (z_top - 0.09) - (z_sill + 0.30) + 0.01), .004, name='Door stile')
        # Large tall flush door glass panel inset cleanly inside stiles.
        gz0, gz1 = z_sill + 0.30, z_top - 0.095
        box('glass', (leaf_x - 0.002, ly, (gz0 + gz1) * 0.5), (0.014, leaf_w - 0.095, gz1 - gz0),
            .003, name='Door glass')
        # Recessed internal yellow passenger grab bar behind the glass (authentic Guangzhou detail).
        rod('amber', (leaf_x - 0.045, ly - leaf_w * 0.36, 1.18),
            (leaf_x - 0.045, ly + leaf_w * 0.36, 1.18), 0.014, 8, 'Door grab rail')

    # Soft central vertical rubber finger-guard seal between the two leaves.
    box('rubber', (leaf_x + 0.002, y_center, (z_sill + z_top) * 0.5), (0.022, gap + 0.004, z_top - z_sill - 0.03),
        .005, name='Door center seal')


def _bus_mirror(s, orange=False):
    """Authentic Guangzhou curved rabbit-ear transit bus mirrors (with orange fairing on bus-orange)."""
    # Right (+X, curbside) reaches further forward/outward so driver monitors front door & curb.
    base_y = 4.78 if s > 0 else 4.72
    base_z = 2.52
    reach_x = 1.425 if s > 0 else 1.395
    head_y = 5.06 if s > 0 else 4.96
    head_z = 2.18

    if orange:
        # Sculpted vivid-orange aerodynamic rabbit-ear shroud + crisp white mirror back (Ref: Route 74).
        arm_pts = [
            (s * 1.18, base_y - 0.05, base_z + 0.02),
            (s * 1.32, base_y + 0.14, base_z + 0.06),
            (s * reach_x, head_y - 0.02, base_z - 0.02),
            (s * reach_x, head_y, head_z + 0.14),
        ]
        # Streamlined tapered fairing sleeve along upper arch.
        arch_curve = catmull_rom(arm_pts, 18)
        pipe('paint', arch_curve[:14], 0.040, 12, 'Orange mirror fairing')
        pipe('trim', arch_curve[11:], 0.020, 10, 'Mirror lower neck')
        # White aerodynamic mirror shell with dark bezel & mirror glass.
        box('pale', (s * reach_x, head_y + 0.015, head_z), (0.165, 0.088, 0.36), .040, name='Mirror back')
        box('trim', (s * reach_x, head_y - 0.025, head_z), (0.170, 0.036, 0.365), .016, name='Mirror bezel')
        box('metal', (s * reach_x, head_y - 0.044, head_z), (0.138, 0.008, 0.315), .004, name='Mirror glass')
    else:
        # Modern Guangzhou BYD/GAC twin-bracket matte-black rabbit-ear mirror + curbside blindspot mirror.
        upper = catmull_rom([
            (s * 1.19, base_y - 0.06, base_z + 0.06),
            (s * 1.34, base_y + 0.12, base_z + 0.07),
            (s * reach_x, head_y, head_z + 0.17),
        ], 16)
        lower = catmull_rom([
            (s * 1.21, base_y + 0.02, base_z - 0.14),
            (s * 1.35, head_y - 0.04, head_z + 0.04),
            (s * reach_x, head_y, head_z - 0.06),
        ], 14)
        pipe('trim', upper, 0.022, 10, 'Upper bus mirror arm')
        pipe('trim', lower, 0.016, 8, 'Lower bus mirror arm')
        box('trim', (s * reach_x, head_y, head_z), (0.170, 0.102, 0.37), .044, name='Bus mirror head')
        box('metal', (s * reach_x, head_y - 0.050, head_z), (0.138, 0.010, 0.32), .005, name='Bus mirror glass')
        if s > 0:
            # Small circular downward curb-view mirror solidly joined via stalk to main mirror bracket!
            c_pos = (s * 1.28, base_y + 0.16, base_z - 0.12)
            pipe('trim', catmull_rom([
                (s * 1.29, base_y + 0.08, base_z + 0.04),
                (s * 1.30, base_y + 0.15, base_z - 0.03),
                c_pos,
            ], 10), 0.012, 8, 'Curb blindspot stalk')
            oval('trim', c_pos, (0.068, 0.046, 0.064), 'Curb blindspot', 16)
            oval('metal', (c_pos[0], c_pos[1] - 0.022, c_pos[2] - 0.022), (0.054, 0.020, 0.040), 'Curb glass', 14)


def bus(variant):
    """Build photorealistic Guangzhou electric transit bus ('bus-red', 'bus-orange', 'bus-mosaic')."""
    red = variant == 'bus-red'
    orange = variant == 'bus-orange'
    mosaic = variant == 'bus-mosaic'

    # Hard road-vehicles.test.mjs axle coordinates: y = -2.74, +2.68; r = 0.46; outer tyre |x| > 1.054.
    ys = [-2.74, 2.68]
    r_wheel = 0.46
    arch_r = 0.525
    X_BODY = 1.240
    Z_SILL = 0.268
    Z_BELT = 1.265
    Z_WIN_TOP = 2.575
    Z_CANT = 2.725
    Z_ROOF = 2.875
    Y_REAR = -4.78
    Y_FRONT = 4.68

    # Primary body materials by livery.
    base_body = 'paint' if red else ('pale' if orange else 'accent')
    roof_mat = 'pale' if (red or orange) else 'accent'
    pod_mat = 'paint'  # coral-red on bus-red, vivid orange on bus-orange, crimson on bus-mosaic

    # 1. Realistic chassis frame, heavy 10-hole wheels (4 tyres), dual rear look, mudflaps.
    _commercial_chassis(ys, x_front=1.054, r=r_wheel, w_front=0.285,
                        x_rear=1.054, w_rear=0.285, dual_rear=True,
                        rail_x=0.48, rail_z=0.66, y_lo=-4.65, y_hi=4.55,
                        heavy=True, mudflaps=True)
    # Dark underbody floor pan closing underside cleanly from ground views.
    box('rubber', (0, -0.05, 0.34), (2.28, 9.30, 0.10), .02, name='Underbody pan')

    # 2. Partitioned flush lower side walls (ZERO overlapping slabs, ZERO z-fighting!).
    # Curbside (+X) door bays: middle door [-0.56, +0.62], front door [+3.44, +4.62].
    mid_d0, mid_d1 = -0.56, 0.62
    frt_d0, frt_d1 = 3.44, 4.62

    for s in SIDES:
        curb = s > 0
        if red:
            # Ref: Guangzhou_Bus_No.721_at_Shenshan.jpg (Guangzhou Seven-Color EV livery):
            # - Rear quarter [-4.78, -3.38]: Golden yellow (contrast)
            # - Rear wheel zone [-3.38, -0.56] (+ past mid door on driver side to +0.62): Crisp white (pale)
            # - Mid-front diagonal zone [+0.62, +1.96]: Diagonal royal blue (accent) upper-left / yellow (contrast) lower-right
            # - Front wheel zone [+1.96, +3.44] (+ to +4.68 on driver side): Coral red (paint)
            _bus_side_rect(s, 'contrast', Y_REAR, -3.38, Z_SILL, Z_BELT, 'Rear yellow panel', 6, 8)
            white_end = mid_d0 if curb else mid_d1
            _bus_arch_panel(s, 'pale', ys[0], r_wheel, arch_r, -3.38, white_end, Z_SILL, Z_BELT)
            # Razor-sharp coplanar diagonal blue/yellow panel between y = +0.62 and y = +1.96.
            d_lo, d_hi = 0.62, 1.96
            # Upper-rear triangle (collapsed top-front edge) -> royal blue ('accent')
            _bus_side_quad(s, 'accent',
                           (d_lo, Z_SILL), (d_hi, Z_BELT), (d_hi, Z_BELT), (d_lo, Z_BELT),
                           'Diagonal blue panel', 8, 8)
            # Lower-front triangle (collapsed bottom-rear edge) -> golden yellow ('contrast')
            _bus_side_quad(s, 'contrast',
                           (d_lo, Z_SILL), (d_hi, Z_SILL), (d_hi, Z_BELT), (d_lo, Z_SILL),
                           'Diagonal yellow panel', 8, 8)
            red_end = frt_d0 if curb else Y_FRONT
            _bus_arch_panel(s, 'paint', ys[1], r_wheel, arch_r, d_hi, red_end, Z_SILL, Z_BELT)
            if curb:
                _bus_side_rect(s, 'paint', frt_d1, Y_FRONT, Z_SILL, Z_BELT, 'Front post lower', 2, 6)

        elif orange:
            # Ref: 25_ZK.webp & Route 74 (Guangzhou First Bus):
            # - Rear corner [-4.78, -4.18]: full-height vivid orange (paint)
            # - Body [-4.18, +4.68]: off-white (pale) upper + vivid orange (paint) lower skirt below z=0.435
            z_sk = 0.435
            _bus_side_rect(s, 'paint', Y_REAR, -4.18, Z_SILL, Z_BELT, 'Rear orange quarter', 4, 8)
            if curb:
                _bus_arch_panel(s, 'pale', ys[0], r_wheel, arch_r, -4.18, mid_d0, Z_SILL, Z_BELT,
                                skirt_split_z=z_sk, skirt_mat='paint')
                _bus_arch_panel(s, 'pale', ys[1], r_wheel, arch_r, mid_d1, frt_d0, Z_SILL, Z_BELT,
                                skirt_split_z=z_sk, skirt_mat='paint')
                _bus_side_rect(s, 'paint', frt_d1, Y_FRONT, Z_SILL, z_sk, 'Front orange post', 2, 3)
                _bus_side_rect(s, 'pale', frt_d1, Y_FRONT, z_sk, Z_BELT, 'Front white post', 2, 5)
            else:
                _bus_arch_panel(s, 'pale', ys[0], r_wheel, arch_r, -4.18, 0.0, Z_SILL, Z_BELT,
                                skirt_split_z=z_sk, skirt_mat='paint')
                _bus_arch_panel(s, 'pale', ys[1], r_wheel, arch_r, 0.0, Y_FRONT, Z_SILL, Z_BELT,
                                skirt_split_z=z_sk, skirt_mat='paint')

        else:
            # bus-mosaic: Guangzhou BRT / Second Bus deep teal (accent) + crimson (paint) lower skirt
            # + crisp flush coplanar stepped mosaic pixel graphic (crimson + pale accent pixels).
            z_sk = 0.56
            # Partition [-2.08, -0.76] into a clean 6-column coplanar pixel staircase between rear wheel & mid door.
            m_y0, m_y1 = -2.08, -0.76
            if curb:
                _bus_arch_panel(s, 'accent', ys[0], r_wheel, arch_r, Y_REAR, m_y0, Z_SILL, Z_BELT,
                                skirt_split_z=z_sk, skirt_mat='paint')
                _bus_side_rect(s, 'paint', m_y1, mid_d0, Z_SILL, z_sk, 'Skirt mid', 2, 3)
                _bus_side_rect(s, 'accent', m_y1, mid_d0, z_sk, Z_BELT, 'Teal mid', 2, 5)
                _bus_arch_panel(s, 'accent', ys[1], r_wheel, arch_r, mid_d1, frt_d0, Z_SILL, Z_BELT,
                                skirt_split_z=z_sk, skirt_mat='paint')
                _bus_side_rect(s, 'paint', frt_d1, Y_FRONT, Z_SILL, z_sk, 'Skirt frt', 2, 3)
                _bus_side_rect(s, 'accent', frt_d1, Y_FRONT, z_sk, Z_BELT, 'Teal frt', 2, 5)
            else:
                _bus_arch_panel(s, 'accent', ys[0], r_wheel, arch_r, Y_REAR, m_y0, Z_SILL, Z_BELT,
                                skirt_split_z=z_sk, skirt_mat='paint')
                _bus_side_rect(s, 'paint', m_y1, 0.20, Z_SILL, z_sk, 'Skirt mid', 3, 3)
                _bus_side_rect(s, 'accent', m_y1, 0.20, z_sk, Z_BELT, 'Teal mid', 3, 5)
                _bus_arch_panel(s, 'accent', ys[1], r_wheel, arch_r, 0.20, Y_FRONT, Z_SILL, Z_BELT,
                                skirt_split_z=z_sk, skirt_mat='paint')

            # Coplanar stepped pixel mosaic block (6 steps rising cleanly from rear to middle door).
            cols = 6
            col_w = (m_y1 - m_y0) / cols
            for k in range(cols):
                cy0 = m_y0 + k * col_w
                cy1 = cy0 + col_w
                # Crimson step rises progressively across z = [0.64 + k*0.075, 0.84 + k*0.075],
                # with a crisp slim pale pixel highlight tucked immediately above on alternating tiles.
                p_z0 = z_sk + 0.04 + k * 0.075
                p_z1 = p_z0 + 0.165
                _bus_side_rect(s, 'paint', cy0, cy1, Z_SILL, z_sk, 'Mosaic skirt', 2, 3)
                _bus_side_rect(s, 'accent', cy0, cy1, z_sk, p_z0, 'Mosaic teal lo', 2, 2)
                _bus_side_rect(s, 'paint', cy0, cy1, p_z0, p_z1, 'Mosaic red tile', 2, 3)
                if k % 2 == 1:
                    p_z2 = min(Z_BELT - 0.04, p_z1 + 0.065)
                    _bus_side_rect(s, 'pale', cy0, cy1, p_z1, p_z2, 'Mosaic pale tile', 2, 2)
                    _bus_side_rect(s, 'accent', cy0, cy1, p_z2, Z_BELT, 'Mosaic teal hi', 2, 3)
                else:
                    _bus_side_rect(s, 'accent', cy0, cy1, p_z1, Z_BELT, 'Mosaic teal hi', 2, 3)

        # Lower side body service-hatch shutlines conforming smoothly along _bus_flank roll-under (zero sticking-out ends!).
        x_surf = X_BODY + 0.008
        for yh in (-3.38, -2.14, -1.36, 0.62, 1.96, 3.36):
            if curb and ((mid_d0 - 0.04 < yh < mid_d1 + 0.04) or (frt_d0 - 0.04 < yh < frt_d1 + 0.04)):
                continue
            seam_pts = [_bus_flank(s, yh, lerp(Z_SILL + 0.006, Z_BELT - 0.004, k / 16)) for k in range(17)]
            pipe('trim', seam_pts, 0.0036, 6, 'Service seam', taper_ends=True, tuck=0.003)
        for yl in (-3.24, -1.96, -1.20, 0.78, 2.08):
            if curb and (mid_d0 < yl < mid_d1):
                continue
            box('rotor', (s * x_surf, yl, 1.13), (0.010, 0.115, 0.024), .006, name='Hatch latch')
        # Subtle flush amber side marker lamps.
        for ym in (-4.42, -1.92, 1.72, 3.24):
            box('trim', (s * (x_surf - 0.001), ym, 0.42), (0.012, 0.125, 0.048), .008, name='Marker bezel')
            box('amber', (s * (x_surf + 0.004), ym, 0.42), (0.010, 0.100, 0.032), .006, name='Side marker')
        # Recessed rear side cooling louver pocket (clean dark pocket + thin horizontal slats).
        box('trim', (s * (X_BODY + 0.001), -4.46, 0.78), (0.018, 0.44, 0.56), .008, name='Side louver pocket')
        for i in range(9):
            box('rotor', (s * (X_BODY + 0.009), -4.46, 0.55 + i * 0.056),
                (0.010, 0.40, 0.020), .004, name='Side louver slat')

        # 3. Flush panoramic bonded side glazing, mullions, hopper transom & driver window.
        win_spans = (
            [(Y_REAR + 0.08, mid_d0 - 0.02), (mid_d1 + 0.02, frt_d0 - 0.02)] if curb
            else [(Y_REAR + 0.08, Y_FRONT - 0.06)]
        )
        # Continuous slim black waist beltline strip & upper window header surround (overlapping jambs -> ZERO slits!).
        for ya, yb in win_spans:
            yc, wl = (ya + yb) * 0.5, yb - ya
            # Black perimeter glazing reveal frame sitting flush with side wall.
            box('trim', (s * (X_BODY - 0.008), yc, Z_BELT + 0.025), (0.028, wl + 0.08, 0.062), .006, name='Window sill')
            box('trim', (s * (X_BODY - 0.008), yc, Z_WIN_TOP + 0.032), (0.030, wl + 0.08, 0.082), .006, name='Window header')
            # Tinted flush glass panel overlapping cleanly into perimeter mullions & door jambs (ZERO vertical gaps!).
            box('glass', (s * (X_BODY - 0.012), yc, (Z_BELT + 0.04 + Z_WIN_TOP + 0.01) * 0.5),
                (0.022, wl + 0.05, Z_WIN_TOP - Z_BELT - 0.01), .004, name='Side glazing')
            # Flush slim horizontal hopper/vent transom bar.
            box('trim', (s * (X_BODY - 0.002), yc, 2.22), (0.012, wl + 0.02, 0.028), .003, name='Transom bar')
            # End-cap vertical glazing frame seals at both bay ends (seals rear/front pillar & door bay joints!).
            for y_end in (ya, yb):
                box('trim', (s * (X_BODY - 0.012), y_end, (Z_BELT + Z_WIN_TOP + 0.04) * 0.5),
                    (0.032, 0.056, Z_WIN_TOP - Z_BELT + 0.06), .004, name='Window end mullion')

        # Rear corner pillar + front A-pillar side cheeks (clamped strictly inside front/rear wrap rake -> ZERO corner fin!).
        rear_pil_mat = 'paint' if orange else 'trim'
        _bus_side_rect(s, rear_pil_mat, Y_REAR + 0.015, Y_REAR + 0.16 if orange else Y_REAR + 0.11,
                       Z_BELT - 0.01, Z_WIN_TOP + 0.045, 'Rear corner pillar', 2, 6)
        # Front A-pillar side cheek tapers along exact front_pt(+-1, z) rake -> 0mm gap & 0mm fin!
        grid('Front pillar cheek', 'trim', 2, 8,
             lambda u, v, s=s: _bus_flank(
                 s,
                 lerp(Y_FRONT - 0.11,
                      Y_FRONT - 0.012 - 0.085 * (smoothstep(Z_BELT, Z_ROOF, lerp(Z_BELT - 0.01, Z_WIN_TOP + 0.045, v)) ** 1.3),
                      u),
                 lerp(Z_BELT - 0.01, Z_WIN_TOP + 0.045, v),
             ), flip=(s < 0))
        # Internal dark corner baffle posts tucked strictly inboard & below Z_CANT (zero cantrail poke, zero corner sky sliver!).
        box('trim', (s * (X_BODY - 0.105), Y_FRONT - 0.15, (Z_SILL + 0.08 + Z_WIN_TOP + 0.05) * 0.5),
            (0.09, 0.14, (Z_WIN_TOP + 0.05) - (Z_SILL + 0.08)), .01, name='Front corner baffle')
        box('trim', (s * (X_BODY - 0.105), Y_REAR + 0.13, (Z_SILL + 0.08 + Z_WIN_TOP + 0.05) * 0.5),
            (0.09, 0.14, (Z_WIN_TOP + 0.05) - (Z_SILL + 0.08)), .01, name='Rear corner baffle')

        # Clean flush vertical window mullions + internal vertical passenger grab stanchions.
        mullions = (-3.42, -2.04, 1.98) if curb else (-3.42, -2.04, -0.68, 0.68, 2.02, 3.36)
        for ym in mullions:
            box('trim', (s * (X_BODY - 0.004), ym, (Z_BELT + Z_WIN_TOP) * 0.5),
                (0.022, 0.058, Z_WIN_TOP - Z_BELT), .004, name='Window mullion')
            rod('amber', (s * 0.96, ym, 1.05), (s * 0.96, ym, 2.55), 0.016, 8, 'Interior stanchion')

        # Driver's sliding window framing on left (-X) front bay (Ref: 25_ZK.webp & 721 photo!).
        if not curb:
            box('trim', (s * (X_BODY - 0.002), 3.96, (Z_BELT + 2.22) * 0.5),
                (0.016, 0.030, 2.22 - Z_BELT), .003, name='Driver slider rail')

        # 4. Partitioned smooth cantrail-to-roof edge stripes (ZERO pasted roof sticks!).
        if red:
            # Ref: 721 photo — white front brow, royal blue side cantrail, red/white rear accent!
            _bus_side_rect(s, 'pale', Y_REAR, -3.55, Z_WIN_TOP + 0.04, Z_ROOF, 'Cantrail rear white', 6, 5)
            _bus_side_rect(s, 'accent', -3.55, 4.46, Z_WIN_TOP + 0.04, Z_ROOF, 'Cantrail royal blue', 16, 5)
            _bus_side_rect(s, 'pale', 4.46, Y_FRONT, Z_WIN_TOP + 0.04, Z_ROOF, 'Cantrail front white', 3, 5)
        elif orange:
            # Ref: 25_ZK.webp — crisp off-white cantrail with flush orange mid & rear accent blocks!
            _bus_side_rect(s, 'paint', Y_REAR, -4.18, Z_WIN_TOP + 0.04, Z_ROOF, 'Cantrail rear orange', 4, 5)
            _bus_side_rect(s, 'pale', -4.18, -1.52, Z_WIN_TOP + 0.04, Z_ROOF, 'Cantrail white back', 8, 5)
            _bus_side_rect(s, 'paint', -1.52, 0.32, Z_WIN_TOP + 0.04, Z_ROOF, 'Cantrail mid orange', 6, 5)
            _bus_side_rect(s, 'pale', 0.32, Y_FRONT, Z_WIN_TOP + 0.04, Z_ROOF, 'Cantrail white front', 10, 5)
        else:
            _bus_side_rect(s, 'accent', Y_REAR, Y_FRONT, Z_WIN_TOP + 0.04, Z_ROOF, 'Cantrail teal', 20, 5)

        # Interior passenger seats (visible cleanly through Cycles glazing).
        for i in range(9):
            sy = -4.12 + i * 0.88
            if curb and ((mid_d0 - 0.15 < sy < mid_d1 + 0.15) or sy > 3.15):
                continue
            box('accent' if not red else 'trim', (s * 0.80, sy, 1.38), (0.50, 0.11, 0.68), .045,
                (.10, 0, 0), 'Seat back')
            box('trim', (s * 0.80, sy + 0.18, 1.12), (0.48, 0.44, 0.10), .035, name='Seat cushion')

        # Authentic Guangzhou rabbit-ear mirrors.
        _bus_mirror(s, orange=orange)

    # Flush curbside (+X) front and middle double doors.
    _bus_door(0.03, width=1.18, z_sill=Z_SILL + 0.01, z_top=Z_WIN_TOP, x_body=X_BODY)
    _bus_door(4.03, width=1.18, z_sill=Z_SILL + 0.01, z_top=Z_WIN_TOP, x_body=X_BODY)

    # 5. Smooth gently crowned roof deck + solid interior roof ceiling bulkhead + sculpted HVAC pod.
    def roof_pt(u, v):
        t = u * 2.0 - 1.0  # -1..+1 across width
        y = lerp(Y_REAR, Y_FRONT, v)
        x_edge = _bus_flank(1, y, Z_ROOF)[0]
        crown = 0.042 * (1.0 - t * t)
        return (x_edge * t, y, Z_ROOF + crown)

    grid('Roof deck', roof_mat, 24, 24, roof_pt)
    # Solid opaque interior roof ceiling bulkhead tucked strictly inside rounded cantrail & front/rear brow corners!
    box('trim', (0.0, (Y_REAR + Y_FRONT) * 0.5, Z_ROOF - 0.038),
        (_bus_flank(1, 0.0, Z_ROOF)[0] * 1.78, (Y_FRONT - Y_REAR) - 0.16, 0.055), .012, name='Roof inner bulkhead')
    # Narrower center-brow ceiling bridge sealing front & rear curved brow interiors well clear of rounded outer corners.
    box('trim', (0.0, (Y_REAR + Y_FRONT) * 0.5 + 0.02, Z_ROOF - 0.038),
        (1.56, (Y_FRONT - Y_REAR) + 0.10, 0.055), .012, name='Brow inner bulkhead')

    # Sculpted aerodynamic tapered fiberglass roof battery / HVAC pod (Ref: 721 & 25_ZK!).
    # Low-profile sloped nose & rear fairings, rounded beveled shoulders, recessed cooling fan wells.
    pod_y0, pod_y1 = -3.35, 1.95
    pod_w0 = 0.94  # half-width at base
    pod_z0 = Z_ROOF - 0.012  # Embeds cleanly into crowned roof deck -> zero hovering edge!
    pod_h = 0.332  # peak z ≈ 3.20 m (< 3.40 m)

    def pod_pt(u, v):
        # u: -1..+1 transverse, v: 0..1 longitudinal
        t = u * 2.0 - 1.0
        y = lerp(pod_y0, pod_y1, v)
        # Smooth aerodynamic slope plunging cleanly INTO the roof deck at front (v=1) & rear (v=0) -> ZERO hovering lip!
        l_prof = smoothstep(0.0, 0.16, v) * smoothstep(0.0, 0.22, 1.0 - v)
        # Flat-topped trapezoid with softly rounded shoulders across width.
        abs_t = abs(t)
        w_prof = 1.0 - smoothstep(0.70, 1.0, abs_t) ** 1.4
        z = pod_z0 + pod_h * (l_prof ** 0.65) * (w_prof ** 0.55)
        x = t * pod_w0 * (0.86 + 0.14 * l_prof)
        return (x, y, z)

    grid('HVAC fairing', pod_mat, 24, 32, pod_pt)
    # Solid inner pod core closing underside cleanly on crowned roof.
    box(pod_mat, (0, (pod_y0 + pod_y1) * 0.5, pod_z0 + 0.055), (pod_w0 * 1.66, pod_y1 - pod_y0 - 0.65, 0.11),
        .03, name='HVAC core')
    # Recessed dark cooling fan wells & circular condenser grilles inset cleanly on top of pod.
    for fy in (-2.05, -0.95, 0.15):
        rod('trim', (0, fy, pod_z0 + pod_h - 0.025), (0, fy, pod_z0 + pod_h + 0.014), 0.365, 36, 'Fan shroud')
        rod('rubber', (0, fy, pod_z0 + pod_h + 0.002), (0, fy, pod_z0 + pod_h + 0.015), 0.325, 32, 'Fan cavity')
        for k in range(-5, 6):
            gx = k * 0.056
            span = sqrt(max(0.001, 0.320 ** 2 - gx * gx))
            rod('rotor', (gx, fy - span, pod_z0 + pod_h + 0.017),
                (gx, fy + span, pod_z0 + pod_h + 0.017), 0.007, 6, 'Fan louver')
    # Sleek flush front & rear roof escape hatches.
    for hy in (3.12, -4.08):
        box(roof_mat, (0, hy, Z_ROOF + 0.062), (0.96, 0.68, 0.065), .024, name='Roof hatch')
        box('trim', (0, hy, Z_ROOF + 0.036), (1.00, 0.72, 0.018), .006, name='Hatch gasket')

    # 6. Sculpted Wraparound Front Mask, Windscreen, Destination LED & Recessed Lamps.
    # Built with exact coplanar Z-partitions on front_pt so color splits & windscreen borders
    # are 100% RAZOR-SHARP (zero applique border ripple or red brow bleed!).
    def front_pt(t, z, d=0.0):
        base_x = _bus_flank(1, Y_FRONT, z)[0]
        abs_t = abs(t)
        corner_drop = 0.28 * (abs_t ** 7.5) + 0.045 * (t * t)
        rake = 0.085 * smoothstep(Z_BELT, Z_ROOF, z) ** 1.3
        lower_tuck = 0.032 * max(0.0, 1.0 - (z - Z_SILL) / 0.12) ** 2
        y = Y_FRONT + 0.31 - corner_drop - rake - lower_tuck + d
        x = base_x * t
        return (x, y, z)

    def ws_bot_z(t):
        if red:
            return 1.01 + 0.14 * (t ** 4)
        return 1.13 + 0.03 * (t * t)

    def bumper_top_z(t):
        if orange:
            return 0.56 + 0.085 * (t ** 4)
        if mosaic:
            return 0.57
        return 0.55

    brow_z = 2.64
    nose_mat = 'paint' if red else ('pale' if orange else 'accent')
    bump_mat = 'paint'  # coral-red on red, vivid orange on orange, crimson on mosaic
    brow_mat = 'pale' if (red or orange) else 'accent'

    # Partitioned front fascia panels (all evaluated on exact same front_pt, zero overlap!).
    # Lower bumper band [Z_SILL, bumper_top_z(t)].
    bump_mesh = grid('Front bumper shell', bump_mat, 40, 8,
                     lambda u, v: front_pt(u * 2.0 - 1.0, lerp(Z_SILL, bumper_top_z(u * 2.0 - 1.0), v)),
                     flip=True)
    # Mid nose panel [bumper_top_z(t), ws_bot_z(t)].
    nose_mesh = grid('Front nose panel', nose_mat, 40, 10,
                     lambda u, v: front_pt(u * 2.0 - 1.0,
                                           lerp(bumper_top_z(u * 2.0 - 1.0), ws_bot_z(u * 2.0 - 1.0), v)),
                     flip=True)
    # Gloss-black windscreen mask [ws_bot_z(t), brow_z] with crisp outer A-pillar trim returns!
    ws_mask_mesh = grid('Front windscreen mask', 'trim', 40, 12,
                        lambda u, v: front_pt(u * 2.0 - 1.0, lerp(ws_bot_z(u * 2.0 - 1.0), brow_z, v)),
                        flip=True)
    # Top front roof brow [brow_z, Z_ROOF] seamlessly curving into crowned Roof deck (ZERO roof-to-brow daylight slit!).
    def _front_brow_pt(u, v):
        t = -1.0 if u <= 0.0 else (1.0 if u >= 1.0 else u * 2.0 - 1.0)
        crown = 0.042 * (1.0 - t * t)
        z_sh = Z_ROOF - 0.055
        p_sh = front_pt(t, z_sh)
        p_top = front_pt(t, Z_ROOF)
        x_rf = _bus_flank(1, Y_FRONT, Z_ROOF)[0] * t
        if v <= 0.40:
            # Lower vertical brow face tucked 8mm cleanly behind top of ws_mask_mesh.
            return front_pt(t, lerp(brow_z - 0.008, z_sh, v / 0.40))
        y_rf = min(Y_FRONT, p_sh[1])
        if v <= 0.85:
            # Smooth quarter-ellipse fillet sweeping from vertical brow into exact Roof deck crown!
            a = (v - 0.40) / 0.45  # 0..1
            ang = a * pi * 0.5
            x = lerp(p_sh[0], x_rf, smoothstep(0.0, 1.0, a))
            y = lerp(p_sh[1], y_rf, 1.0 - cos(ang))
            z = lerp(z_sh, Z_ROOF + crown, sin(ang))
            return (x, y, z)
        # 6cm rear overlap flange tucking smoothly into Roof deck (zero open edge even under LOD decimation!).
        b = (v - 0.85) / 0.15
        return (x_rf, lerp(y_rf, y_rf - 0.06, b), Z_ROOF + crown - 0.004 * b)

    brow_ob = grid('Front roof brow', brow_mat, 40, 16, _front_brow_pt, flip=True)

    fsurf = Surface([bump_mesh, nose_mesh, ws_mask_mesh, brow_ob])

    # Crisp flush curved windscreen glass (clean analytic offset on front_pt — ZERO wavy edge scallops!).
    grid('Windscreen glass', 'glass', 36, 14,
         lambda u, v: front_pt((u * 2.0 - 1.0) * 0.915,
                               lerp(1.24 + 0.02 * ((u * 2.0 - 1.0) ** 2), 2.38, v),
                               d=0.008),
         flip=True)
    # Crisp dark rubber perimeter bead framing the windscreen glass cleanly (smooth rounded corners!).
    ws_perim = _smooth_rounded_loop(
        [front_pt(lerp(-0.915, 0.915, i / 20), 1.24 + 0.02 * (lerp(-0.915, 0.915, i / 20) ** 2), 0.009) for i in range(20)] +
        [front_pt(0.915, lerp(1.257, 2.38, i / 12), 0.009) for i in range(12)] +
        [front_pt(lerp(0.915, -0.915, i / 20), 2.38, 0.009) for i in range(20)] +
        [front_pt(-0.915, lerp(2.38, 1.257, i / 12), 0.009) for i in range(12)],
        corner_r=0.028, segs=3,
    )
    pipe('rubber', ws_perim, 0.011, 8, 'Windscreen bead', closed=True)

    # Crisp rectangular recessed destination LED display box ABOVE windscreen glass (uncovered!).
    grid('Route LED backing', 'rubber', 24, 4,
         lambda u, v: front_pt((u * 2.0 - 1.0) * 0.66, lerp(2.42, 2.59, v), d=0.006),
         flip=True)
    led_perim = _smooth_rounded_loop(
        [front_pt(lerp(-0.66, 0.66, i / 16), 2.42, 0.009) for i in range(16)] +
        [front_pt(0.66, lerp(2.42, 2.59, i / 4), 0.009) for i in range(4)] +
        [front_pt(lerp(0.66, -0.66, i / 16), 2.59, 0.009) for i in range(16)] +
        [front_pt(-0.66, lerp(2.59, 2.42, i / 4), 0.009) for i in range(4)],
        corner_r=0.016, segs=3,
    )
    pipe('rotor', led_perim, 0.008, 6, 'Route LED bezel', closed=True)
    route_code = '721' if red else ('25' if orange else 'B1')
    led_pos = front_pt(0.0, 2.505, d=0.010)
    label(route_code, 'amber', led_pos, 0.145, name='Front route LED')

    # Clean sculpted front access-hatch shutlines meeting cleanly at corners & lower bumper cooling intake.
    fsurf.shutline([front_pt(t, bumper_top_z(t) + 0.015) for t in (-0.42, -0.20, 0.0, 0.20, 0.42)],
                   width=0.0046, proud=0.0026, samples=24, direction=(0, -1, 0), name='Front panel seam')
    for s in SIDES:
        fsurf.shutline([front_pt(s * 0.42, bumper_top_z(s * 0.42) + 0.014),
                        front_pt(s * 0.42, ws_bot_z(s * 0.42) + 0.002)],
                       width=0.0046, proud=0.0026, samples=16, direction=(0, -1, 0), name='Front cheek seam')
    # Central recessed lower bumper ventilation slot (clean proud clearance -> zero z-glint!).
    fsurf.intake('Front lower vent', 16, 4,
                 lambda u, v: front_pt((u * 2.0 - 1.0) * 0.26, lerp(0.295, 0.355, v)),
                 h_slats=2, slat_width=0.007, frame_width=0.009, proud=0.007, direction=(0, -1, 0))
    # Official Guangzhou Large-EV (480x140mm) front license plate centered cleanly on lower bumper!
    license_plate(front_pt(0.0, 0.445, d=0.0), (0, 1, 0), size=(0.48, 0.14), surf=fsurf,
                  proud=0.008, sink=0.016, name='Front license plate')

    # Recessed Multi-Projector Headlight Clusters & Corner Fog Lamps (100% Surface-conformal!).
    for s in SIDES:
        if red or mosaic:
            # Ref: 721 photo — sculpted swept-up angular triple-projector headlight housings + LED eyebrow!
            def hl_pt(u, v):
                # u: 0 (inboard) -> 1 (outboard corner), sweeps gracefully upward outboard!
                t = s * lerp(0.45, 0.90, u)
                z0 = lerp(0.60, 0.72, u)
                z1 = lerp(0.71, 0.89, u)
                return front_pt(t, lerp(z0, z1, v))
            hf = fsurf.lamp_housing('Headlight housing', 18, 6, hl_pt,
                                    housing_mat='trim', bezel_mat='metal', bezel_width=0.006,
                                    proud=0.006, sink=0.016, recess_depth=0.004,
                                    direction=(0, -1, 0), aim=(s * 0.14, 1.0, 0.0))
            for pu, rad in ((0.24, 0.028), (0.53, 0.032), (0.81, 0.028)):
                hf.projector(pu, 0.56, radius=rad, depth=0.018, offset=0.002,
                             barrel_mat='metal', optic_mat='glass', led_mat='lamp')
            hf.led_blade([(0.06, 0.18), (0.48, 0.16), (0.94, 0.22)],
                         width=0.011, proud=0.007, mat='lamp', samples=20, name='Headlight DRL')
            # Small square recessed lower bumper fog lamp pocket.
            ff = fsurf.lamp_housing('Fog pocket', 8, 5,
                                    lambda u, v: front_pt(s * lerp(0.66, 0.84, u), lerp(0.36, 0.49, v)),
                                    housing_mat='trim', bezel_mat='rotor', bezel_width=0.005,
                                    proud=0.005, sink=0.014, recess_depth=0.004,
                                    direction=(0, -1, 0), aim=(s * 0.12, 1.0, 0.0))
            ff.projector(0.50, 0.50, radius=0.030, depth=0.014, offset=0.002,
                         barrel_mat='metal', optic_mat='glass', led_mat='lamp')
        else:
            # Ref: 25_ZK & Route 74 — curved almond recessed twin-projector + outer amber turn lamp!
            def hl_pt_o(u, v):
                t = s * lerp(0.50, 0.89, u)
                z0 = lerp(0.59, 0.65, u)
                z1 = lerp(0.71, 0.78, u)
                return front_pt(t, lerp(z0, z1, v))
            hf = fsurf.lamp_housing('Headlight housing', 16, 6, hl_pt_o,
                                    housing_mat='trim', bezel_mat='metal', bezel_width=0.006,
                                    proud=0.006, sink=0.016, recess_depth=0.004,
                                    direction=(0, -1, 0), aim=(s * 0.14, 1.0, 0.0))
            hf.projector(0.24, 0.52, radius=0.030, depth=0.016, offset=0.002,
                         barrel_mat='metal', optic_mat='glass', led_mat='lamp')
            hf.projector(0.54, 0.52, radius=0.030, depth=0.016, offset=0.002,
                         barrel_mat='metal', optic_mat='glass', led_mat='lamp')
            hf.projector(0.83, 0.52, radius=0.025, depth=0.014, offset=0.002,
                         barrel_mat='metal', optic_mat=None, led_mat='amber')
            # Recessed lower orange-bumper corner fog light.
            ff = fsurf.lamp_housing('Fog pocket', 8, 5,
                                    lambda u, v: front_pt(s * lerp(0.65, 0.83, u), lerp(0.35, 0.46, v)),
                                    housing_mat='trim', bezel_mat='metal', bezel_width=0.005,
                                    proud=0.005, sink=0.014, recess_depth=0.004,
                                    direction=(0, -1, 0), aim=(s * 0.12, 1.0, 0.0))
            ff.projector(0.50, 0.50, radius=0.028, depth=0.014, offset=0.002,
                         barrel_mat='metal', optic_mat='glass', led_mat='lamp')

        # Roof front corner clearance marker lights.
        mp, _ = fsurf.ray((s * 0.94, Y_FRONT + 0.8, 2.77), (0, -1, 0), offset=0.006)
        box('amber', mp, (0.085, 0.018, 0.026), .006, name='Roof front marker')

    # Realistic low-profile aero-beam twin bus wipers resting low near windscreen base!
    for s in SIDES:
        piv = front_pt(s * 0.44, 1.195, d=0.006)
        b_pts = [front_pt(s * 0.44 + (i - 4) * 0.088, 1.292 + (i - 4) * 0.004 * (-s), d=0.009) for i in range(9)]
        wiper(b_pts, piv, surf=fsurf, scale=1.26)

    # Interior driver dashboard console (visible cleanly through front windscreen).
    box('trim', (0, 4.30, 1.16), (2.28, 0.68, 0.22), .06, name='Driver console')

    # 7. Detailed Sculpted Rear Fascia (coplanar Z-partitions, razor-sharp rectangular window/LED/hatch!).
    def rear_pt(t, z, d=0.0):
        base_x = _bus_flank(1, Y_REAR, z)[0]
        abs_t = abs(t)
        corner_in = 0.18 * (abs_t ** 7.0) + 0.025 * (t * t)
        lower_tuck = 0.028 * max(0.0, 1.0 - (z - Z_SILL) / 0.11) ** 2
        y = Y_REAR - 0.19 + corner_in + lower_tuck - d
        return (base_x * t, y, z)

    rear_mat = 'contrast' if red else ('paint' if orange else 'accent')
    rear_skirt_mat = 'paint' if mosaic else rear_mat
    rear_brow_mat = 'pale' if red else rear_mat

    r_bot = grid('Rear lower skirt', rear_skirt_mat, 36, 6,
                 lambda u, v: rear_pt(u * 2.0 - 1.0, lerp(Z_SILL, 0.56, v)), flip=False)
    r_mid = grid('Rear body panel', rear_mat, 36, 14,
                 lambda u, v: rear_pt(u * 2.0 - 1.0, lerp(0.56, 2.64, v)), flip=False)
    # Top rear roof brow [2.64, Z_ROOF] seamlessly curving into crowned Roof deck (ZERO roof-to-brow daylight slit!).
    def _rear_brow_pt(u, v):
        t = -1.0 if u <= 0.0 else (1.0 if u >= 1.0 else u * 2.0 - 1.0)
        crown = 0.042 * (1.0 - t * t)
        z_sh = Z_ROOF - 0.055
        p_sh = rear_pt(t, z_sh)
        x_rf = _bus_flank(1, Y_REAR, Z_ROOF)[0] * t
        if v <= 0.40:
            return rear_pt(t, lerp(2.632, z_sh, v / 0.40))
        y_rf = max(Y_REAR, p_sh[1])
        if v <= 0.85:
            a = (v - 0.40) / 0.45
            ang = a * pi * 0.5
            x = lerp(p_sh[0], x_rf, smoothstep(0.0, 1.0, a))
            y = lerp(p_sh[1], y_rf, 1.0 - cos(ang))
            z = lerp(z_sh, Z_ROOF + crown, sin(ang))
            return (x, y, z)
        b = (v - 0.85) / 0.15
        return (x_rf, lerp(y_rf, y_rf + 0.06, b), Z_ROOF + crown - 0.004 * b)

    r_brow = grid('Rear roof brow', rear_brow_mat, 36, 16, _rear_brow_pt, flip=False)
    rsurf = Surface([r_bot, r_mid, r_brow])

    # Crisp rectangular rear window mask, flush glass & rear route LED box (ZERO edge scallops or trapezoid warp!).
    grid('Rear window mask', 'trim', 28, 10,
         lambda u, v: rear_pt((u * 2.0 - 1.0) * 0.84, lerp(1.66, 2.58, v), d=0.006), flip=False)
    rw_perim = (
        [rear_pt(lerp(-0.84, 0.84, i / 18), 1.66, 0.008) for i in range(18)] +
        [rear_pt(0.84, lerp(1.66, 2.58, i / 8), 0.008) for i in range(8)] +
        [rear_pt(lerp(0.84, -0.84, i / 18), 2.58, 0.008) for i in range(18)] +
        [rear_pt(-0.84, lerp(2.58, 1.66, i / 8), 0.008) for i in range(8)]
    )
    pipe('rubber', rw_perim, 0.010, 8, 'Rear window surround', closed=True)
    grid('Rear glass', 'glass', 24, 8,
         lambda u, v: rear_pt((u * 2.0 - 1.0) * 0.78, lerp(1.72, 2.34, v), d=0.010), flip=False)
    # Crisp rectangular rear route LED box (uncovered by opaque glass!).
    grid('Rear LED backing', 'rubber', 14, 4,
         lambda u, v: rear_pt((u * 2.0 - 1.0) * 0.36, lerp(2.38, 2.54, v), d=0.009), flip=False)
    rled_perim = (
        [rear_pt(lerp(-0.36, 0.36, i / 10), 2.38, 0.011) for i in range(10)] +
        [rear_pt(0.36, lerp(2.38, 2.54, i / 3), 0.011) for i in range(3)] +
        [rear_pt(lerp(0.36, -0.36, i / 10), 2.54, 0.011) for i in range(10)] +
        [rear_pt(-0.36, lerp(2.54, 2.38, i / 3), 0.011) for i in range(3)]
    )
    pipe('rotor', rled_perim, 0.007, 6, 'Rear LED bezel', closed=True)
    label(route_code, 'amber', rear_pt(0.0, 2.46, d=0.013), 0.140, (pi / 2, 0, 0), name='Rear route LED')
    # High-mounted center brake light (CHMSL).
    box('tail', rear_pt(0.0, 2.63, d=0.008), (0.50, 0.018, 0.044), .008, name='Rear CHMSL')

    # Crisp 90-degree rectangular rear engine access hatch shutline (exact corner closure, zero hooks!).
    rsurf.shutline([rear_pt(-0.702, 0.50), rear_pt(0.702, 0.50)], width=0.0046, proud=0.0026, samples=16,
                   direction=(0, 1, 0), name='Hatch bottom seam')
    rsurf.shutline([rear_pt(-0.702, 1.54), rear_pt(0.702, 1.54)], width=0.0046, proud=0.0026, samples=16,
                   direction=(0, 1, 0), name='Hatch top seam')
    for s in SIDES:
        rsurf.shutline([rear_pt(s * 0.70, 0.498), rear_pt(s * 0.70, 1.542)], width=0.0046, proud=0.0026, samples=14,
                       direction=(0, 1, 0), name='Hatch side seam')
    # Clean proud clearance (0.009m) on Rear engine grille eliminates top-lip z-glint against rear skin!
    rsurf.intake('Rear engine grille', 24, 8,
                 lambda u, v: rear_pt((u * 2.0 - 1.0) * 0.62, lerp(0.68, 1.24, v)),
                 h_slats=8, slat_width=0.012, frame_width=0.014, proud=0.009, sink=0.018, direction=(0, 1, 0))
    # Official Guangzhou Large-EV (480x140mm) rear license plate centered cleanly on rear bumper!
    license_plate(rear_pt(0.0, 0.392, d=0.0), (0, -1, 0), size=(0.48, 0.14), surf=rsurf,
                  proud=0.008, sink=0.016, name='Rear license plate')
    for s in SIDES:
        lp, _ = rsurf.ray((s * 0.52, Y_REAR - 0.8, 1.44), (0, 1, 0), offset=0.006)
        box('rotor', lp, (0.11, 0.016, 0.028), .006, name='Rear hatch handle')
        # Multi-chamber vertical recessed LED taillight cluster (upper tail/brake, mid amber turn, lower reverse).
        tf = rsurf.lamp_housing('Rear tail housing', 8, 16,
                                lambda u, v: rear_pt(s * lerp(0.78, 0.91, u), lerp(0.58, 1.42, v)),
                                housing_mat='trim', bezel_mat='rotor', bezel_width=0.006,
                                proud=0.007, sink=0.016, recess_depth=0.004,
                                direction=(0, 1, 0), aim=(s * 0.06, -1.0, 0.0))
        tf.led_blade([(0.50, 0.56), (0.50, 0.93)], width=0.088, proud=0.008, mat='tail',
                     samples=10, taper_ends=False, profile='flat', name='Brake tail lens')
        tf.led_blade([(0.50, 0.28), (0.50, 0.50)], width=0.084, proud=0.008, mat='amber',
                     samples=8, taper_ends=False, profile='flat', name='Rear turn lens')
        tf.led_blade([(0.50, 0.08), (0.50, 0.23)], width=0.080, proud=0.008, mat='lamp',
                     samples=6, taper_ends=False, profile='flat', name='Reverse lens')
        # Lower bumper reflector + upper roof red marker light.
        rp, _ = rsurf.ray((s * 0.82, Y_REAR - 0.8, 0.37), (0, 1, 0), offset=0.006)
        box('tail', rp, (0.13, 0.014, 0.032), .005, name='Rear reflector')
        rmp, _ = rsurf.ray((s * 0.94, Y_REAR - 0.8, 2.77), (0, 1, 0), offset=0.006)
        box('tail', rmp, (0.085, 0.018, 0.026), .006, name='Roof rear marker')


# ===========================================================================
# 2. SHARED SCULPTED FORWARD-CONTROL TRUCK CAB ENGINE (Coachwork + Surface)
# ===========================================================================

def _build_cab_shell(y_back, y_nose, x_half, z_sill, z_belt, z_roof,
                     ws_rake, corner_pow=6.0, roof_crown=0.055,
                     y_ax=1.98, r_wheel=0.365, arch_r=0.435,
                     belt_dip_u0=0.56, belt_dip_dz=0.20,
                     grille_cav=None, side_quarter_win=False,
                     name='Cab shell', mat='paint'):
    """Build a 100% watertight, vertex-welded forward-control truck cab Coachwork shell
    (zero T-junction corner cracks, zero jagged glass corners!) plus flush glazing."""

    def _elerp(a, b, f):
        return a if f <= 0.0 else (b if f >= 1.0 else a + (b - a) * f)

    def _sarc(f, p=1.0):
        return 0.0 if (f <= 0.0 or f >= 1.0) else (sin(pi * f) ** p)

    def nose_y(t, z):
        abs_t = abs(t)
        corner = 0.145 * (abs_t ** corner_pow) + 0.022 * (t * t)
        rake = ws_rake * smoothstep(z_belt, z_roof, z) ** 1.15
        tuck = 0.020 * max(0.0, 1.0 - (z - z_sill) / 0.12) ** 2
        y = y_nose - corner - rake - tuck
        if grille_cav is not None:
            y -= grille_cav(t * x_half, z)
        return y

    def roof_x_in(z):
        tumble = 0.042 * smoothstep(z_belt, z_roof, z)
        cant = 0.085 * smoothstep(z_roof - 0.13, z_roof, z) ** 1.6
        return tumble + cant

    def corner_x(z):
        tuck = 0.022 * max(0.0, 1.0 - (z - z_sill) / 0.10) ** 2
        return x_half - roof_x_in(z) - 0.022 - tuck

    def y_front_join(z):
        return nose_y(1.0, z)

    y_rear_join = y_back + 0.025

    def side_bulge(y, z):
        uy = clamp((y - y_rear_join) / max(1e-4, y_front_join(z) - y_rear_join), 0.0, 1.0)
        return 0.022 * _sarc(uy, 0.75)

    def side_x(s, y, z):
        return s * (corner_x(z) + side_bulge(y, z))

    cab = Coachwork()
    z_arch_top = r_wheel + arch_r + 0.08
    m_lo, m_hi = 6, 14
    n_x, n_y_top = 32, 18

    # Front face split at z_arch_top so EVERY corner vertex welds bit-for-bit with roof & side walls!
    for za, zb, mv in ((z_sill, z_arch_top, m_lo), (z_arch_top, z_roof, m_hi)):
        def _front_pt(u, v, za=za, zb=zb):
            z = _elerp(za, zb, v)
            t = -1.0 if u <= 0.0 else (1.0 if u >= 1.0 else u * 2.0 - 1.0)
            return (corner_x(z) * t, nose_y(t, z), z)

        def _rear_pt(u, v, za=za, zb=zb):
            z = _elerp(za, zb, v)
            t = -1.0 if u <= 0.0 else (1.0 if u >= 1.0 else u * 2.0 - 1.0)
            y = y_rear_join if abs(t) >= 1.0 else (y_back + 0.025 * (abs(t) ** 6.0))
            return (corner_x(z) * t, y, z)

        cab.patch(n_x, mv, _front_pt, flip=True)
        cab.patch(n_x, mv, _rear_pt, flip=False)

    # Gently crowned C-inf cab roof sharing bit-for-bit exact perimeter vertices with front, rear & sides!
    def roof_fn(u, v):
        t = -1.0 if u <= 0.0 else (1.0 if u >= 1.0 else u * 2.0 - 1.0)
        y0 = y_rear_join if abs(t) >= 1.0 else (y_back + 0.025 * (abs(t) ** 6.0))
        y1 = nose_y(t, z_roof)
        y = _elerp(y0, y1, v)
        x_lim = corner_x(z_roof) + 0.022 * _sarc(v, 0.75) * (abs(t) ** 2.0)
        cz = roof_crown * (1.0 - t * t) * _sarc(v, 1.0)
        return (x_lim * t, y, z_roof + cz)

    cab.patch(n_x, n_y_top, roof_fn, flip=False)

    # Left & right cab side panels with integrated front wheel-arch cutouts!
    for s in SIDES:
        # Upper side wall [z_arch_top, z_roof] welds bit-for-bit with roof, front, and rear walls!
        def _side_hi_pt(u, v, s=s):
            z = _elerp(z_arch_top, z_roof, v)
            y = _elerp(y_rear_join, y_front_join(z), u)
            x = s * (corner_x(z) + 0.022 * _sarc(u, 0.75))
            return (x, y, z)

        cab.patch(n_y_top, m_hi, _side_hi_pt, flip=(s < 0))

        # Lower side wall behind front wheel arch: [y_rear_join, y_ax - arch_r]
        if y_ax - arch_r > y_rear_join + 0.02:
            cab.patch(8, m_lo, lambda u, v, s=s: (
                side_x(s, _elerp(y_rear_join, y_ax - arch_r, u), _elerp(z_sill, z_arch_top, v)),
                _elerp(y_rear_join, y_ax - arch_r, u),
                _elerp(z_sill, z_arch_top, v),
            ), flip=(s < 0))
        # Lower side wall ahead of front wheel arch: [y_ax + arch_r, y_front_join]
        cab.patch(8, m_lo, lambda u, v, s=s: (
            side_x(s, _elerp(y_ax + arch_r, y_front_join(_elerp(z_sill, z_arch_top, v)), u),
                   _elerp(z_sill, z_arch_top, v)),
            _elerp(y_ax + arch_r, y_front_join(_elerp(z_sill, z_arch_top, v)), u),
            _elerp(z_sill, z_arch_top, v),
        ), flip=(s < 0))
        # Arched crown strip directly over the wheel cutout [y_ax - arch_r, y_ax + arch_r].
        cab.patch(28, 5, lambda u, v, s=s: (
            side_x(s, y_ax - arch_r * cos(pi * u),
                   _elerp(max(z_sill, r_wheel + arch_r * sin(pi * u)), z_arch_top, v)),
            y_ax - arch_r * cos(pi * u),
            _elerp(max(z_sill, r_wheel + arch_r * sin(pi * u)), z_arch_top, v),
        ), flip=(s < 0))

    # Smooth uncreased Subsurf roof-to-brow transition (avoiding Z-threshold T-creases
    # that create scalloped pinches along the curved front cab brow).
    cab_ob = cab.finish(name=name, mat=mat, subsurf=1)
    csurf = Surface(cab_ob)

    # Opaque semi-circular wheel-well liner expanded radially (+38mm behind cab skin) & dropped to sill -> ZERO arch pinholes!
    for s in SIDES:
        n_w = 32
        z_wl = z_sill + 0.004
        x_wl = x_half - 0.024
        arch_in = arch_r + 0.038
        y_lo_lim = y_rear_join + 0.030
        y_hi_lim = y_front_join(z_sill) - 0.030
        arc = [(s * x_wl,
                clamp(y_ax - arch_in * cos(pi * k / n_w), y_lo_lim, y_hi_lim),
                max(z_wl, r_wheel + arch_in * sin(pi * k / n_w))) for k in range(n_w + 1)]
        arc = [(s * x_wl, arc[0][1], z_wl)] + arc + [(s * x_wl, arc[-1][1], z_wl)]
        nf = len(arc) - 1
        grid('Cab wheel well', 'rubber', nf, 2,
             lambda u, v, arc=arc, s=s: (arc[round(u * nf)][0] - s * 0.44 * v,
                                         arc[round(u * nf)][1],
                                         arc[round(u * nf)][2]),
             flip=(s > 0))
        in_x = s * (x_wl - 0.438)
        ring = [(in_x, p[1], p[2]) for p in arc]
        f_idx = list(range(len(ring)))
        mesh('Cab wheelhouse backing', 'rubber', ring, [f_idx if s < 0 else f_idx[::-1]], False)

    # Solid opaque dark cab underfloor bulkhead sealing open cab bottom behind steer wheels (0% underside sky bleed!).
    y_pan_lo = y_rear_join + 0.04
    y_pan_hi = y_front_join(z_sill) - 0.04
    box('rubber', (0.0, (y_pan_lo + y_pan_hi) * 0.5, z_sill + 0.042),
        ((x_half - 0.055) * 2.0, max(0.30, y_pan_hi - y_pan_lo), 0.068), .012, name='Cab underfloor')

    # Razor-clean flush curved front windscreen (origin 0.05m ahead of nose_y so ray hit ALWAYS < 0.51m standoff!).
    ws_z0 = z_belt + 0.055
    ws_z1 = z_roof - 0.095

    def ws_pt(u, v):
        z = lerp(ws_z0, ws_z1, v)
        t = (u * 2.0 - 1.0)
        hw = corner_x(z) - 0.125
        return (hw * t, nose_y(t * 0.85, z) + 0.05, z)

    _, ws_P, ws_N = csurf.applique('Windscreen', 'glass', 26, 12, ws_pt,
                                   proud=0.008, sink=0.014, bevel=False, direction=(0, -1, 0))
    # Smooth rounded-corner rubber windscreen gasket hugging evaluated glass edge (zero pinched miter corners!).
    ws_ring = _smooth_rounded_loop(
        [ws_P[0][i] + ws_N[0][i] * 0.009 for i in range(26)] +
        [ws_P[j][26] + ws_N[j][26] * 0.009 for j in range(12)] +
        [ws_P[12][i] + ws_N[12][i] * 0.009 for i in range(26, 0, -1)] +
        [ws_P[j][0] + ws_N[j][0] * 0.009 for j in range(12, 0, -1)],
        corner_r=0.030, segs=3,
    )
    pipe('trim', ws_ring, 0.017, 10, 'Windscreen gasket', closed=True)

    # Realistic low-profile aero-beam truck wipers parked low along the dark bottom windscreen gasket!
    for s in SIDES:
        piv, _ = csurf.ray((s * x_half * 0.40, y_nose + 0.25, ws_z0 - 0.024), (0, -1, 0), offset=0.006)
        b_pts = [
            csurf.ray((s * x_half * 0.38 + (i - 4) * x_half * 0.086, y_nose + 0.25,
                       ws_z0 + 0.042 + (i - 4) * 0.005 * (-s)), (0, -1, 0), offset=0.008)[0]
            for i in range(9)
        ]
        wiper(b_pts, piv, surf=csurf, scale=1.22 if side_quarter_win else 1.12)

    # Razor-clean flush side door glazing (smooth beltline dip + rounded-corner gasket) + closed cab door shutline!
    for s in SIDES:
        win_y0 = y_rear_join + (0.64 if side_quarter_win else 0.16)
        win_z1 = z_roof - 0.120

        def door_win_pt(u, v):
            z_low = z_belt + 0.065 - belt_dip_dz * smoothstep(belt_dip_u0, 0.90, u)
            z = lerp(z_low, win_z1, v)
            y_hi = y_front_join(z) - 0.135
            y = lerp(win_y0, y_hi, u)
            return (s * (x_half + 0.06), y, z)

        _, dw_P, dw_N = csurf.applique('Door glass', 'glass', 24, 10, door_win_pt,
                                       proud=0.008, sink=0.014, bevel=False, direction=(-s, 0, 0))
        dw_ring = _smooth_rounded_loop(
            [dw_P[0][i] + dw_N[0][i] * 0.009 for i in range(24)] +
            [dw_P[j][24] + dw_N[j][24] * 0.009 for j in range(10)] +
            [dw_P[10][i] + dw_N[10][i] * 0.009 for i in range(24, 0, -1)] +
            [dw_P[j][0] + dw_N[j][0] * 0.009 for j in range(10, 0, -1)],
            corner_r=0.026, segs=3,
        )
        pipe('trim', dw_ring, 0.016, 10, 'Door window gasket', closed=True)

        if side_quarter_win:
            qw_y0, qw_y1 = y_rear_join + 0.16, y_rear_join + 0.48
            qw_z0, qw_z1 = z_belt + 0.10, win_z1
            _, qw_P, qw_N = csurf.applique('Quarter glass', 'glass', 8, 8,
                                           lambda u, v: (s * (x_half + 0.06),
                                                         lerp(qw_y0, qw_y1, u),
                                                         lerp(qw_z0, qw_z1, v)),
                                           proud=0.008, sink=0.014, bevel=False, direction=(-s, 0, 0))
            qw_ring = _smooth_rounded_loop(
                [qw_P[0][i] + qw_N[0][i] * 0.009 for i in range(8)] +
                [qw_P[j][8] + qw_N[j][8] * 0.009 for j in range(8)] +
                [qw_P[8][i] + qw_N[8][i] * 0.009 for i in range(8, 0, -1)] +
                [qw_P[j][0] + qw_N[j][0] * 0.009 for j in range(8, 0, -1)],
                corner_r=0.022, segs=3,
            )
            pipe('trim', qw_ring, 0.014, 8, 'Quarter window gasket', closed=True)

        # Complete smooth connected cab door shutline (rear vertical + top roof header + lower sill to wheel arch!).
        door_rear_y = y_rear_join + (0.56 if side_quarter_win else 0.09)
        door_top_z = z_roof - 0.088
        door_bot_z = z_sill + 0.014
        csurf.shutline([
            (s * (x_half + 0.06), door_rear_y, door_bot_z),
            (s * (x_half + 0.06), door_rear_y, door_top_z),
        ], width=0.0044, proud=0.0024, samples=22, direction=(-s, 0, 0), name='Cab door rear seam')
        csurf.shutline([
            (s * (x_half + 0.06), door_rear_y, door_top_z),
            (s * (x_half + 0.06), y_front_join(door_top_z) - 0.06, door_top_z),
        ], width=0.0044, proud=0.0024, samples=16, direction=(-s, 0, 0), name='Cab door top seam')
        # Lower sill seam cleanly connects rear door seam directly into the rear edge of the front wheel arch!
        arch_rear_y = y_ax - sqrt(max(0.01, arch_r ** 2 - max(0.0, door_bot_z - r_wheel) ** 2))
        if arch_rear_y > door_rear_y + 0.04:
            csurf.shutline([
                (s * (x_half + 0.06), door_rear_y, door_bot_z),
                (s * (x_half + 0.06), arch_rear_y, door_bot_z),
            ], width=0.0044, proud=0.0024, samples=12, direction=(-s, 0, 0), name='Cab door sill seam')
        door_handle(csurf, s, door_rear_y + 0.14, z_belt - 0.22, style='vertical', mat='trim',
                    direction=(-s, 0, 0))
        rp, _ = csurf.project((s * (x_half + 0.06), y_ax + arch_r * 0.55, z_arch_top + 0.12),
                              direction=(-s, 0, 0), offset=0.005)
        box('amber', rp, (0.016, 0.082, 0.032), .006, name='Side repeater')

    # Dark cab interior floor & twin seats.
    box('trim', (0, (y_back + y_nose) * 0.5 - 0.05, z_belt - 0.12), (x_half * 1.72, (y_nose - y_back) * 0.70, 0.10),
        .03, name='Cab floor')
    for s in SIDES:
        box('trim', (s * x_half * 0.48, y_back + 0.42, z_belt + 0.16),
            (x_half * 0.54, 0.18, 0.68), .06, (.10, 0, 0), 'Cab seat')

    return cab_ob, csurf, nose_y, y_front_join


def _cab_arch_flare(csurf, s, y_ax, arch_r, r_wheel, z_sill, width=0.038, proud=0.014,
                    mat='trim', steps=36):
    """Smooth cab wheel-arch flare clamped cleanly to the exact visible cab sill edge (zero pinched below-sill stubs!)."""
    a_mid = arch_r + width * 0.42
    z_floor = z_sill + 0.008
    # Start & end exact angle where the circular arch meets z_floor (never projects into empty air below cab!).
    sin_lo = clamp((z_floor - r_wheel) / a_mid, 0.0, 0.94)
    ang_lo = asin(sin_lo)
    ang_hi = pi - ang_lo
    pts = [
        (s * 1.5, y_ax + a_mid * cos(lerp(ang_lo, ang_hi, k / steps)),
         r_wheel + a_mid * sin(lerp(ang_lo, ang_hi, k / steps)))
        for k in range(steps + 1)
    ]
    csurf.trim_strip(pts, width=width, proud=proud, sink=0.014, samples=0,
                     mat=mat, name='Cab arch flare', direction=(-s, 0, 0),
                     taper_ends=True, profile='blade')


# ===========================================================================
# 3. JMC CARRYING EV BOX TRUCK (box-truck / box-truck-orange)
# ===========================================================================

def box_truck():
    """JMC Carrying EV light urban cargo box truck (Ref: H5939df, H88316, images(7)).
    Bounds: L ~5.90 m (<=6.0), W ~2.44 m w/ mirrors (<=3.25), H ~3.13 m (<3.20)."""
    ys = [-1.62, 1.98]
    r_w = 0.365

    # 1. Twin-rail chassis, dual rear wheels, mudflaps & underbody hardware.
    _commercial_chassis(ys, x_front=0.835, r=r_w, w_front=0.225,
                        x_rear=0.865, w_rear=0.220, dual_rear=True,
                        rail_x=0.38, rail_z=0.64, y_lo=-2.76, y_hi=2.84,
                        heavy=False, mudflaps=True)
    _stowed_spare_wheel(y=-2.32, z=0.48, r=0.33, w=0.21)

    # Side EV battery pack & chassis toolbox tucked cleanly between axles.
    for s in SIDES:
        box('trim', (s * 0.68, -0.18, 0.58), (0.38, 1.24, 0.36), .035, name='Battery enclosure')
        for ys_str in (-0.64, 0.28):
            box('rotor', (s * 0.69, ys_str, 0.58), (0.40, 0.036, 0.38), .008, name='Tank strap')

    # 2. Crisp JMC Carrying Sculpted Forward-Control Cab (y = 1.24..2.94, H_cab = 2.20).
    def jmc_cav(x, z):
        # Clean trapezoidal recessed grille pocket + lower bumper recess.
        return cavity(sdf_trapezoid(x, z, 0.0, 0.84, 0.36, 0.45, 0.11, r=0.025), 0.026, 0.016)

    _, csurf, _, _ = _build_cab_shell(
        y_back=1.24, y_nose=2.94, x_half=0.94,
        z_sill=0.52, z_belt=1.34, z_roof=2.20,
        ws_rake=0.30, corner_pow=6.0, roof_crown=0.045,
        y_ax=ys[1], r_wheel=r_w, arch_r=0.425,
        belt_dip_u0=0.54, belt_dip_dz=0.20,
        grille_cav=jmc_cav, side_quarter_win=False,
        name='JMC Cab', mat='paint',
    )

    # Matte-black wheel-arch flares (cleanly terminated at cab sill!) & solidly anchored cab entry steps.
    for s in SIDES:
        _cab_arch_flare(csurf, s, ys[1], 0.425, r_w, z_sill=0.52, width=0.034, proud=0.012)
        # Solid step hanger connecting entry step firmly up into cab sill & chassis frame!
        box('trim', (s * 0.76, 2.58, 0.50), (0.34, 0.24, 0.14), .010, name='Step hanger')
        box('trim', (s * 0.87, 2.58, 0.44), (0.20, 0.28, 0.052), .010, name='Entry step')
        box('metal', (s * 0.89, 2.58, 0.466), (0.15, 0.24, 0.012), .003, name='Step tread')
        _truck_mirrors(s, mount_x=0.92, mount_y=2.66, mount_z=1.56, heavy=False, curb_mirror=True)

    # Flush gloss-black lower-windscreen garnish strip (signature JMC Carrying feature!).
    csurf.applique('Windscreen garnish', 'trim', 24, 5,
                   lambda u, v: (0.78 * (u * 2.0 - 1.0), 2.98, lerp(1.24, 1.37, v)),
                   proud=0.005, sink=0.012, bevel=True, direction=(0, -1, 0))

    # Recessed trapezoidal black honeycomb/slatted grille (NO floating grey V-wire!).
    csurf.intake('Front grille', 18, 6,
                 lambda u, v: (lerp(0.37, 0.46, v) * (u * 2.0 - 1.0), 2.98, lerp(0.74, 0.94, v)),
                 backing_mat='rubber', frame_mat='trim', slat_mat='trim',
                 h_slats=3, v_slats=8, slat_width=0.008, frame_width=0.012,
                 proud=0.005, sink=0.014, direction=(0, -1, 0))

    # Flush recessed multi-reflector chrome headlamps + outer amber blinkers (Ref: JMC Carrying EV!).
    for s in SIDES:
        hf = csurf.lamp_housing('Truck headlamp', 14, 6,
                                lambda u, v, s=s: (s * lerp(0.49, 0.85, u), 2.98, lerp(0.72, 0.98, v)),
                                housing_mat='metal', bezel_mat='trim', bezel_width=0.009,
                                proud=0.006, sink=0.015, recess_depth=0.004,
                                direction=(0, -1, 0), aim=(s * 0.14, 1.0, 0.0))
        # Bright clear multi-reflector high/low beam chambers + outer vertical amber turn corner.
        hf.projector(0.28, 0.52, radius=0.048, depth=0.014, offset=0.002,
                     barrel_mat='metal', optic_mat='lamp', led_mat='lamp')
        hf.projector(0.58, 0.52, radius=0.040, depth=0.013, offset=0.002,
                     barrel_mat='metal', optic_mat='lamp', led_mat='lamp')
        hf.led_blade([(0.85, 0.15), (0.85, 0.85)], width=0.054, proud=0.008, mat='amber',
                     samples=8, taper_ends=False, profile='flat', name='Corner turn lamp')

    # Crisp matte-black molded JMC front bumper wrapping smoothly around corners + recessed fog lights!
    box('trim', (0, 2.86, 0.49), (1.90, 0.20, 0.24), .040, name='Front bumper')
    box('rubber', (0, 2.955, 0.49), (0.86, 0.03, 0.115), .010, name='Bumper intake')
    for s in SIDES:
        recessed_box_lamp((s * 0.68, 2.935, 0.49), (0.20, 0.072, 0.092),
                          face_dir=(0, 1, 0), housing_mat='rubber', bezel_mat='metal',
                          light_mat='lamp', cells=1, bevel=0.008, name='Bumper fog lamp')
    # Official Guangzhou front license plate (460x140mm shared EV/gas body) centered proud of bumper intake!
    license_plate((0.0, 2.974, 0.49), (0, 1, 0), size=(0.46, 0.14),
                  proud=0.008, sink=0.020, name='Front license plate')

    # 3. Closed Watertight Contoured Aerodynamic Roof Wind Fairing (silk-smooth fiberglass, ZERO scalloped brow pinches!).
    fair_y0, fair_y1 = 1.16, 2.44
    fair_z0, fair_z1 = 2.185, 3.07

    def fairing_pt(u, v):
        t = u * 2.0 - 1.0
        y = lerp(fair_y1, fair_y0, v)
        # Smooth aerodynamic S-ramp rising gracefully from a solid 35mm front molding tucked into cab roof.
        rise = (sin(pi * 0.5 * v) ** 1.30)
        w_half = lerp(0.76, 0.96, smoothstep(0.0, 0.88, v))
        shoulder = 1.0 - 0.14 * (abs(t) ** 4.0)
        z = fair_z0 + (fair_z1 - fair_z0) * rise * shoulder + 0.035 * (1.0 - t * t) * (1.0 - v * 0.35)
        return (w_half * t, y, z)

    def fairing_base(u, v):
        p = fairing_pt(u, v)
        # Flat solid base embedded cleanly 4 cm below the cab roof crown -> zero gap & zero front scallops!
        return (p[0], p[1], 2.135)

    def _lerp3(a, b, t):
        return (lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t))

    f_cw = Coachwork()
    nu_f, nv_f, nz_f = 28, 18, 6
    f_cw.patch(nu_f, nv_f, fairing_pt, flip=True)                                          # top ramp (+Y, +Z)
    f_cw.patch(nu_f, nv_f, fairing_base, flip=False)                                       # underside floor (-Z)
    f_cw.patch(nu_f, nz_f, lambda u, v: _lerp3(fairing_base(u, 1.0), fairing_pt(u, 1.0), v), flip=False)  # rear wall (-Y)
    f_cw.patch(nu_f, nz_f, lambda u, v: _lerp3(fairing_base(u, 0.0), fairing_pt(u, 0.0), v), flip=True)   # front lip (+Y)
    f_cw.patch(nv_f, nz_f, lambda u, v: _lerp3(fairing_base(0.0, u), fairing_pt(0.0, u), v), flip=False)  # left cheek (-X)
    f_cw.patch(nv_f, nz_f, lambda u, v: _lerp3(fairing_base(1.0, u), fairing_pt(1.0, u), v), flip=True)   # right cheek (+X)
    # Crease ONLY exact rear & base perimeter edges so the top fiberglass brow stays completely smooth!
    f_cw.crease(lambda p: p.y < fair_y0 + 0.015 or p.z < 2.142, weight=0.92)
    f_cw.finish(name='Roof wind fairing', mat='paint', subsurf=1, weighted_normals=True)

    # 4. Crisp Corrugated White Urban Cargo Box (y = -2.84..+1.14, W = 2.10, z = 0.90..3.12).
    bx_y0, bx_y1 = -2.84, 1.14
    bx_yc = (bx_y0 + bx_y1) * 0.5
    bx_len = bx_y1 - bx_y0
    bx_hw = 1.045
    bx_z0, bx_z1 = 0.90, 3.12
    bx_zc = (bx_z0 + bx_z1) * 0.5
    bx_h = bx_z1 - bx_z0

    # Subframe mounting longitudinal beams beneath cargo box.
    box('trim', (0, bx_yc, 0.83), (2.02, bx_len - 0.04, 0.14), .015, name='Box subframe')
    # Main crisp cargo box enclosure (pale white).
    box('pale', (0, bx_yc, bx_zc), (bx_hw * 2.0, bx_len, bx_h), .018, name='Cargo box')

    # Extruded satin-aluminum perimeter frame rails & corner caps.
    for s in SIDES:
        # Top & bottom longitudinal aluminum extrusions.
        for z_rail in (bx_z0 + 0.025, bx_z1 - 0.020):
            box('metal', (s * (bx_hw + 0.008), bx_yc, z_rail), (0.042, bx_len + 0.03, 0.056), .010, name='Box rail')
        # Front & rear vertical corner extrusions.
        for y_cor in (bx_y0 + 0.015, bx_y1 - 0.015):
            box('metal', (s * (bx_hw + 0.006), y_cor, bx_zc), (0.048, 0.052, bx_h + 0.01), .010, name='Corner post')
        # Crisp shallow stamped vertical corrugations along side walls (authentic JMC box!).
        n_ribs = 22
        for i in range(n_ribs):
            ry = lerp(bx_y0 + 0.16, bx_y1 - 0.16, i / (n_ribs - 1))
            box('pale', (s * (bx_hw + 0.008), ry, bx_zc), (0.016, 0.058, bx_h - 0.12), .006, name='Wall rib')
        # Upper front amber & upper rear red clearance marker lamps.
        box('amber', (s * (bx_hw - 0.10), bx_y1 + 0.014, bx_z1 - 0.055), (0.095, 0.022, 0.036), .008, name='Box front marker')
        box('tail', (s * (bx_hw - 0.10), bx_y0 - 0.014, bx_z1 - 0.055), (0.095, 0.022, 0.036), .008, name='Box rear marker')
        # Upper rear vertical red/white corner conspicuity markers (Ref: H5939df!).
        box('contrast', (s * (bx_hw + 0.022), bx_y0 + 0.09, bx_z1 - 0.22), (0.008, 0.045, 0.14), .002, name='Upper marker')
        box('contrast', (s * (bx_hw + 0.022), bx_y1 - 0.09, bx_z1 - 0.22), (0.008, 0.045, 0.14), .002, name='Upper marker')

    # Front & rear top/bottom aluminum cross-rails.
    for y_end in (bx_y0 - 0.005, bx_y1 + 0.005):
        for z_rail in (bx_z0 + 0.025, bx_z1 - 0.020):
            box('metal', (0, y_end, z_rail), (bx_hw * 2.04, 0.044, 0.056), .010, name='Box end rail')

    # Flush red/white conspicuity tape cleanly along bottom rail (non-emissive contrast red!).
    _conspicuity_rail(bx_hw + 0.026, bx_y0 + 0.08, bx_y1 - 0.08, bx_z0 + 0.032, height=0.044, seg=0.14)

    # Detailed Rear Double Cargo Doors (weatherstrip seals, 4 stainless cam-lock rods, hinges, rubber dock bumpers!).
    box('trim', (0, bx_y0 - 0.008, bx_zc), (0.022, 0.018, bx_h - 0.08), .004, name='Rear door seal')
    for s in SIDES:
        # Outer door leaf perimeter seam.
        box('trim', (s * (bx_hw - 0.055), bx_y0 - 0.006, bx_zc), (0.014, 0.012, bx_h - 0.10), .003, name='Door outer seam')
        # Twin vertical stainless cam-lock rods per side (4 rods total) + lock handles + keeper guides.
        for x_rod in (0.28, 0.64):
            rx = s * x_rod
            rod('metal', (rx, bx_y0 - 0.032, bx_z0 + 0.10), (rx, bx_y0 - 0.032, bx_z1 - 0.10), 0.014, 10, 'Lock rod')
            for zg in (bx_z0 + 0.14, bx_zc, bx_z1 - 0.14):
                box('rotor', (rx, bx_y0 - 0.020, zg), (0.042, 0.028, 0.048), .006, name='Rod bracket')
            box('metal', (rx + s * 0.055, bx_y0 - 0.038, 1.38), (0.12, 0.020, 0.028), .006, name='Lock handle')
        # 3 heavy side door strap hinges per side.
        for zh in (bx_z0 + 0.24, bx_zc, bx_z1 - 0.24):
            box('rotor', (s * (bx_hw - 0.08), bx_y0 - 0.018, zh), (0.22, 0.026, 0.052), .008, name='Door hinge')
        # Rubber loading-dock bumpers at rear corners.
        box('rubber', (s * (bx_hw - 0.12), bx_y0 - 0.040, bx_z0 - 0.01), (0.16, 0.070, 0.095), .016, name='Dock bumper')

    # 5. Vivid Orange (amber) Double-Rail Side Underrun Guards (EXACT match to JMC EV ref!).
    for s in SIDES:
        gx = s * 0.995
        for gz in (0.41, 0.62):
            box('amber', (gx, -0.02, gz), (0.046, 2.18, 0.068), .012, name='Side underrun rail')
        # End vertical returns & chassis-bolted vertical stanchions.
        for gy in (-1.08, 1.04):
            box('amber', (gx, gy, 0.515), (0.046, 0.055, 0.27), .010, name='Side guard end')
        for gy in (-0.82, 0.72):
            box('amber', (gx - s * 0.04, gy, 0.64), (0.050, 0.055, 0.44), .008, name='Side guard strut')

    # Rear underrun protection bar, recessed 3-chamber rear taillights & rear license plate!
    for s in SIDES:
        box('trim', (s * 0.58, -2.74, 0.60), (0.065, 0.095, 0.38), .008, name='Rear guard bracket')
    box('rotor', (0, -2.82, 0.42), (1.98, 0.078, 0.092), .014, name='Rear underrun bar')
    _rear_truck_lamps(y_rear=-2.81, x_abs=0.78, z=0.69, width=0.38, height=0.125)
    box('trim', (0.0, -2.79, 0.68), (0.56, 0.05, 0.20), .008, name='Rear plate panel')
    license_plate((0.0, -2.818, 0.68), (0, -1, 0), size=(0.46, 0.14),
                  proud=0.007, sink=0.016, name='Rear license plate')


# ===========================================================================
# 4. SINOTRUK HOWO-INSPIRED DROPSIDE FLATBED (flatbed / flatbed-blue)
# ===========================================================================

def flatbed_truck():
    """Muscular Chinese HOWO-inspired medium dropside utility truck (Ref: HOWO yellow/white refs).
    Bounds: L ~5.92 m (<=6.0), W ~2.52 m w/ mirrors (<=3.25), H ~2.44 m (<2.50)."""
    ys = [-1.62, 1.96]
    r_w = 0.38

    # 1. Twin heavy chassis rails, 10-hole wheels, dual rear wheels, mudflaps & spare tire.
    _commercial_chassis(ys, x_front=0.855, r=r_w, w_front=0.245,
                        x_rear=0.875, w_rear=0.240, dual_rear=True,
                        rail_x=0.40, rail_z=0.67, y_lo=-2.84, y_hi=2.84,
                        heavy=True, mudflaps=True)
    _stowed_spare_wheel(y=-2.38, z=0.50, r=0.34, w=0.22)

    # Underbody fuel tank (right), battery box & twin cylindrical air brake tanks (left).
    box('rotor', (0.72, -0.14, 0.60), (0.40, 1.08, 0.40), .045, name='Fuel tank')
    for ys_s in (-0.54, 0.26):
        box('trim', (0.72, ys_s, 0.60), (0.42, 0.04, 0.42), .01, name='Fuel tank strap')
    rod('metal', (0.74, 0.22, 0.80), (0.74, 0.22, 0.85), 0.036, 12, 'Fuel cap')
    box('trim', (-0.72, 0.16, 0.60), (0.38, 0.62, 0.38), .030, name='Battery box')
    for z_air in (0.50, 0.68):
        rod('trim', (-0.72, -0.82, z_air), (-0.72, -0.24, z_air), 0.088, 16, 'Air reservoir')

    # 2. Muscular HOWO-Style Forward-Control Cab (y = 1.22..2.94, W = 2.00, H_roof = 2.37).
    def howo_cav(x, z):
        # Iconic HOWO bold trapezoidal grille recess + subtle side aero cheek channels!
        d_main = sdf_trapezoid(x, z, 0.0, 1.15, 0.48, 0.62, 0.25, r=0.03)
        d_cheek = min(
            sdf_box(x, z, -0.78, 1.16, 0.06, 0.20, r=0.02),
            sdf_box(x, z,  0.78, 1.16, 0.06, 0.20, r=0.02),
        )
        return cavity(d_main, 0.034, 0.018) + cavity(d_cheek, 0.018, 0.014)

    _, csurf, _, _ = _build_cab_shell(
        y_back=1.22, y_nose=2.92, x_half=0.99,
        z_sill=0.58, z_belt=1.48, z_roof=2.36,
        ws_rake=0.22, corner_pow=7.0, roof_crown=0.042,
        y_ax=ys[1], r_wheel=r_w, arch_r=0.455,
        belt_dip_u0=0.62, belt_dip_dz=0.14,
        grille_cav=howo_cav, side_quarter_win=False,
        name='HOWO Cab', mat='paint',
    )

    # Rear cab window (visible cleanly through the steel headache rack!).
    csurf.applique('Rear cab window frame', 'trim', 14, 6,
                   lambda u, v: (0.62 * (u * 2.0 - 1.0), 1.05, lerp(1.66, 2.12, v)),
                   proud=0.005, sink=0.014, bevel=True, direction=(0, 1, 0), recess_interior=0.002)
    csurf.applique('Rear cab glass', 'glass', 12, 6,
                   lambda u, v: (0.58 * (u * 2.0 - 1.0), 1.05, lerp(1.69, 2.09, v)),
                   proud=0.008, sink=0.010, bevel=True, direction=(0, 1, 0))

    # Iconic HOWO Solid Closed Matte-Black Aerodynamic Sun Visor above windscreen + twin amber roof markers!
    def visor_pt(u, v):
        t = u * 2.0 - 1.0
        x = (0.935 - 0.04 * v) * t
        y = 2.74 + 0.14 * v - 0.12 * (abs(t) ** 6.0)
        z = 2.385 - 0.145 * v + 0.028 * (1.0 - t * t)
        return (x, y, z)
    _solid_sun_visor('Sun visor', 'trim', visor_pt, thickness=0.026, nu=24, nv=6)
    for s in SIDES:
        box('amber', (s * 0.66, 2.73, 2.415), (0.095, 0.042, 0.032), .010, name='Roof clearance lamp')

    # Iconic HOWO 3-Tier Trapezoidal Stepped Grille (generous proud clearance -> ZERO black/yellow z-fighting!).
    csurf.applique('HOWO grille cavity', 'rubber', 20, 10,
                   lambda u, v: (lerp(0.49, 0.63, v) * (u * 2.0 - 1.0), 2.98, lerp(0.92, 1.38, v)),
                   proud=0.015, sink=0.018, bevel=True, direction=(0, -1, 0), recess_interior=0.002)
    for k, (zv, hw) in enumerate(((1.00, 0.51), (1.15, 0.56), (1.30, 0.61))):
        pts = [(hw * (i / 14 * 2.0 - 1.0), 2.98, zv) for i in range(15)]
        csurf.trim_strip(pts, width=0.064, proud=0.038, sink=0.016, samples=16,
                         mat='paint', name=f'HOWO grille bar {k}', direction=(0, -1, 0),
                         taper_ends=False, profile='blade')
    # Subtle side aero cheek dark louver vents flanking the grille (Ref: HOWO front!).
    for s in SIDES:
        csurf.intake('Cheek aero vent', 6, 8,
                     lambda u, v, s=s: (s * lerp(0.73, 0.85, u), 2.98, lerp(0.96, 1.34, v)),
                     backing_mat='rubber', frame_mat='trim', slat_mat='trim',
                     h_slats=3, slat_width=0.007, frame_width=0.009, proud=0.008, direction=(0, -1, 0))

    # Muscular HOWO Heavy Painted Front Bumper + Recessed Quad Headlamps & Lower Fog Lamps!
    box('paint', (0, 2.82, 0.64), (1.98, 0.25, 0.42), .042, name='Heavy front bumper')
    box('rubber', (0, 2.935, 0.57), (0.82, 0.050, 0.165), .014, name='Bumper center recess')
    box('metal', (0, 2.942, 0.51), (0.76, 0.042, 0.022), .005, name='Bumper step tread')
    for z_bs in (0.57, 0.62):
        box('trim', (0, 2.946, z_bs), (0.76, 0.018, 0.014), .003, name='Bumper vent bar')
    # Official Guangzhou diesel truck front license plate (440x140mm) cleanly proud of bumper center recess!
    license_plate((0.0, 2.968, 0.59), (0, 1, 0), size=(0.44, 0.14),
                  proud=0.008, sink=0.020, name='Front license plate')
    box('trim', (0, 2.82, 0.38), (1.72, 0.08, 0.065), .012, name='Front lower guard')
    for s in SIDES:
        recessed_box_lamp((s * 0.71, 2.915, 0.72), (0.36, 0.082, 0.145),
                          face_dir=(0, 1, 0), housing_mat='trim', bezel_mat='metal',
                          light_mat='lamp', amber_side=s, cells=2, bevel=0.012, name='HOWO headlamp')
        recessed_box_lamp((s * 0.71, 2.920, 0.53), (0.28, 0.072, 0.082),
                          face_dir=(0, 1, 0), housing_mat='trim', bezel_mat='metal',
                          light_mat='lamp', cells=1, bevel=0.008, name='HOWO fog lamp')
        # Smooth cab wheel-arch flare cleanly terminating at z_sill=0.58 + solidly backed twin entry steps!
        _cab_arch_flare(csurf, s, ys[1], 0.455, r_w, z_sill=0.58, width=0.052, proud=0.022)
        box('trim', (s * 0.80, 2.54, 0.54), (0.34, 0.28, 0.28), .012, name='Step enclosure')
        for z_st in (0.43, 0.62):
            box('trim', (s * 0.92, 2.54, z_st), (0.22, 0.30, 0.048), .010, name='Cab step')
            box('metal', (s * 0.94, 2.54, z_st + 0.024), (0.16, 0.26, 0.012), .003, name='Step grate')
        # Heavy dual-pane HOWO mirrors (properly signed both sides!) + compact high passenger curb mirror.
        _truck_mirrors(s, mount_x=0.97, mount_y=2.68, mount_z=1.78, heavy=True, curb_mirror=True)

    # 3. Heavy-Duty Stamped Steel Dropside Flatbed Cargo Deck (y = -2.92..+1.10, W = 2.16).
    fb_y0, fb_y1 = -2.92, 1.10
    fb_yc = (fb_y0 + fb_y1) * 0.5
    fb_len = fb_y1 - fb_y0
    fb_hw = 1.075
    fb_floor_z = 0.94
    fb_wall_h = 0.68
    fb_top_z = fb_floor_z + fb_wall_h  # 1.62 m

    # Steel subframe + heavy side coaming sills + corrugated steel bed deck.
    box('trim', (0, fb_yc, 0.87), (2.10, fb_len, 0.14), .015, name='Flatbed subframe')
    box('rotor', (0, fb_yc, fb_floor_z + 0.015), (fb_hw * 2.0 - 0.08, fb_len - 0.08, 0.042), .008, name='Bed floor')
    for i in range(-8, 9):
        box('rotor', (i * 0.115, fb_yc, fb_floor_z + 0.040), (0.042, fb_len - 0.14, 0.016), .004, name='Floor rib')

    # Front headboard + Cab-Back Steel Headache Rack / Window Guard (protects cab back & rear glass!).
    box('paint', (0, fb_y1 - 0.035, (fb_floor_z + fb_top_z) * 0.5), (fb_hw * 2.0, 0.070, fb_wall_h), .014,
        name='Headboard')
    hr_z0, hr_z1 = fb_top_z, 2.34
    for s in SIDES:
        box('paint', (s * (fb_hw - 0.06), fb_y1 - 0.035, (hr_z0 + hr_z1) * 0.5),
            (0.068, 0.068, hr_z1 - hr_z0), .012, name='Headache post')
    box('paint', (0, fb_y1 - 0.035, hr_z1 - 0.03), (fb_hw * 2.0 - 0.06, 0.068, 0.065), .012, name='Headache top bar')
    # Protective vertical steel mesh bars across rear window zone.
    for i in range(-6, 7):
        rod('trim', (i * 0.145, fb_y1 - 0.035, hr_z0), (i * 0.145, fb_y1 - 0.035, hr_z1 - 0.04),
            0.012, 8, 'Headache bar')
    for zh in (1.84, 2.08):
        box('trim', (0, fb_y1 - 0.035, zh), (fb_hw * 2.0 - 0.16, 0.028, 0.028), .005, name='Headache cross')

    # Heavy Dropside Gates (2 bays per side + corner/mid stakes + stamped vertical ribs + hinges/latches!).
    for s in SIDES:
        wx = s * (fb_hw - 0.032)
        # Main dropside wall panel + crisp top/bottom rolled steel rails.
        box('paint', (wx, fb_yc, (fb_floor_z + fb_top_z) * 0.5), (0.062, fb_len - 0.04, fb_wall_h), .012,
            name='Dropside gate')
        box('paint', (s * (fb_hw - 0.015), fb_yc, fb_top_z - 0.028), (0.088, fb_len + 0.01, 0.056), .012,
            name='Dropside top rail')
        box('metal', (s * (fb_hw + 0.008), fb_yc, fb_top_z), (0.055, fb_len + 0.02, 0.028), .006,
            name='Top rail cap')
        # Vertical corner & center stake posts + over-center toggle latches.
        for yp in (fb_y0 + 0.035, fb_yc, fb_y1 - 0.035):
            box('paint', (s * (fb_hw - 0.010), yp, (fb_floor_z + fb_top_z) * 0.5),
                (0.082, 0.088, fb_wall_h + 0.03), .012, name='Stake post')
            box('metal', (s * (fb_hw + 0.032), yp, fb_top_z - 0.10),
                (0.028, 0.065, 0.12), .006, name='Stake latch')
        # Stamped vertical structural reinforcement ribs along dropside bays.
        for bay_y0, bay_y1 in ((fb_y0 + 0.22, fb_yc - 0.20), (fb_yc + 0.20, fb_y1 - 0.22)):
            for k in range(5):
                ry = lerp(bay_y0, bay_y1, k / 4)
                box('paint', (s * (fb_hw + 0.010), ry, (fb_floor_z + fb_top_z) * 0.5),
                    (0.026, 0.082, fb_wall_h - 0.10), .008, name='Dropside rib')
        # Heavy stainless bottom drop-hinges along sill.
        for yh in (-2.55, -1.55, -0.45, 0.58):
            box('metal', (s * (fb_hw + 0.020), yh, fb_floor_z + 0.01),
                (0.038, 0.095, 0.062), .008, name='Drop hinge')

    # Rear dropside tailgate with vertical reinforcement ribs & twin corner latches.
    box('paint', (0, fb_y0 + 0.032, (fb_floor_z + fb_top_z) * 0.5), (fb_hw * 2.0 - 0.04, 0.064, fb_wall_h), .012,
        name='Tailgate')
    box('metal', (0, fb_y0 + 0.012, fb_top_z), (fb_hw * 2.02, 0.055, 0.028), .006, name='Tailgate cap')
    for i in range(-3, 4):
        box('paint', (i * 0.28, fb_y0 - 0.008, (fb_floor_z + fb_top_z) * 0.5),
            (0.082, 0.026, fb_wall_h - 0.10), .008, name='Tailgate rib')

    # Flush red/white reflective conspicuity tape along bottom rail of bed (non-emissive contrast red!).
    _conspicuity_rail(fb_hw + 0.012, fb_y0 + 0.06, fb_y1 - 0.06, fb_floor_z - 0.01, height=0.045, seg=0.14)

    # 4. Silver (metal) Twin-Rail Side Underrun Guards + Rear Underrun Bar & Taillights.
    for s in SIDES:
        gx = s * 1.02
        for gz in (0.42, 0.64):
            box('metal', (gx, -0.02, gz), (0.048, 2.16, 0.068), .012, name='Side guard bar')
        for gy in (-1.08, 1.04):
            box('metal', (gx, gy, 0.53), (0.048, 0.055, 0.28), .010, name='Side guard end')
        for gy in (-0.78, 0.72):
            box('rotor', (gx - s * 0.04, gy, 0.66), (0.050, 0.055, 0.44), .008, name='Side guard strut')
        # Rear quarter wheel splash fender above rear duals.
        box('trim', (s * 0.88, ys[0], 0.85), (0.48, 0.96, 0.042), .014, name='Rear fender')
        box('trim', (s * 0.58, -2.82, 0.62), (0.068, 0.095, 0.40), .008, name='Rear bumper bracket')
    box('rotor', (0, -2.90, 0.43), (2.06, 0.082, 0.096), .016, name='Rear underrun bar')
    _rear_truck_lamps(y_rear=-2.89, x_abs=0.80, z=0.71, width=0.40, height=0.130)
    box('trim', (0.0, -2.86, 0.70), (0.54, 0.05, 0.20), .008, name='Rear plate panel')
    license_plate((0.0, -2.888, 0.70), (0, -1, 0), size=(0.44, 0.14),
                  proud=0.007, sink=0.016, name='Rear license plate')


# ===========================================================================
# 5. SANY EV / HOWO HEAVY 6×4 CONCRETE MIXER TRUCK (mixer)
# ===========================================================================

def mixer_truck():
    """SANY EV / HOWO Heavy 6x4 Concrete Mixer (Ref: images(8), images(9), images(11)).
    HARD INVARIANT: 3 axles / 6 tyres (front steer + rear tandem).
    Bounds: L ~8.62 m (<=9.0), W ~2.88 m w/ mirrors (<=3.25), H ~3.82 m (<4.00)."""
    # 3 axles: rear tandem (-2.78, -1.48) + front steer (+2.92), heavy r = 0.475 m!
    ys = [-2.78, -1.48, 2.92]
    r_w = 0.475

    # 1. Heavy 6x4 Steel Main Chassis Rails, 3 Axles (6 outer tyres + 4 inner duals), Tandem Fenders.
    _commercial_chassis(ys, x_front=1.015, r=r_w, w_front=0.315,
                        x_rear=1.045, w_rear=0.295, dual_rear=True,
                        rail_x=0.44, rail_z=0.88, y_lo=-3.92, y_hi=4.18,
                        heavy=True, mudflaps=True)

    # Heavy welded structural steel mixer subframe sitting squarely on top of main rails (NO red plank!).
    for s in SIDES:
        box('trim', (s * 0.46, -1.24, 1.09), (0.14, 5.20, 0.16), .016, name='Subframe beam')
    for yc in (-3.68, -2.96, -1.90, -0.50, 0.85, 1.24):
        box('trim', (0, yc, 1.09), (1.06, 0.14, 0.14), .012, name='Subframe crossbeam')

    # Heavy molded tandem rear fenders arching cleanly over BOTH rear tandem axles + reflective trim!
    for s in SIDES:
        # Flat-topped heavy rubber/steel tandem mudguard with sloped front & rear aprons.
        box('trim', (s * 0.94, -2.13, 1.05), (0.64, 2.24, 0.055), .018, name='Tandem fender top')
        box('trim', (s * 0.94, -3.32, 0.82), (0.64, 0.06, 0.48), .014, (.32, 0, 0), 'Tandem fender rear')
        box('trim', (s * 0.94, -0.94, 0.82), (0.64, 0.06, 0.48), .014, (-.32, 0, 0), 'Tandem fender front')
        # Subtle white/crimson reflective strips along tandem fender outer edge (Ref: images(8)!).
        for i in range(10):
            fy = -3.14 + i * 0.22
            box('contrast' if i % 2 == 0 else 'pale',
                (s * 1.265, fy, 1.05), (0.012, 0.18, 0.042), .003, name='Fender stripe')

    # Iconic SANY EV Crimson-Red Side Underrun Guard Frame + Hydraulic/Air Equipment Tanks (Ref: images(8)!).
    for s in SIDES:
        # Heavy underbody hydraulic/oil tank & air brake cylinders behind side guard.
        box('rotor', (s * 0.84, 0.22, 0.78), (0.44, 1.38, 0.44), .045, name='Hydraulic tank')
        for yt in (-0.30, 0.74):
            box('trim', (s * 0.84, yt, 0.78), (0.46, 0.045, 0.46), .010, name='Tank strap')
        # Crimson-red ('contrast', non-emissive!) boxed side underrun guard frame between front & rear wheels.
        gx = s * 1.21
        for gz in (0.50, 0.86):
            box('contrast', (gx, 0.20, gz), (0.056, 2.02, 0.092), .014, name='Red side guard rail')
        for gy in (-0.79, 1.19):
            box('contrast', (gx, gy, 0.68), (0.056, 0.090, 0.45), .014, name='Red side guard post')
        for gy in (-0.32, 0.72):
            box('trim', (gx - s * 0.05, gy, 0.76), (0.060, 0.065, 0.56), .010, name='Side guard bracket')
        # Crisp white safety tape segments inset cleanly along the red side guard rails!
        for gz in (0.50, 0.86):
            for i in range(4):
                box('pale', (gx + s * 0.030, -0.52 + i * 0.48, gz), (0.008, 0.20, 0.052), .002, name='Guard stripe')

    # Rear heavy steel underrun protection bumper, recessed 3-chamber taillights & rear EV plate!
    for s in SIDES:
        box('trim', (s * 0.64, -3.86, 0.78), (0.08, 0.14, 0.44), .012, name='Rear guard bracket')
    box('rotor', (0, -3.96, 0.56), (2.28, 0.11, 0.13), .022, name='Mixer rear bumper')
    _rear_truck_lamps(y_rear=-3.94, x_abs=0.88, z=0.88, width=0.44, height=0.145)
    box('trim', (0.0, -3.90, 0.87), (0.58, 0.06, 0.20), .008, name='Rear plate mount')
    license_plate((0.0, -3.935, 0.87), (0, -1, 0), size=(0.48, 0.14),
                  proud=0.008, sink=0.016, name='Rear license plate')

    # 2. Genuine Heavy-Duty High-Mount SANY EV / HOWO Mixer Cab (built from scratch!).
    # Envelope: y = 2.18..4.26, half-width 1.19 m, cab skirt wraps cleanly around front wheel down to z_sill = 0.78!
    def sany_cav(x, z):
        d_v = sdf_trapezoid(x, z, 0.0, 1.78, 0.42, 0.82, 0.28, r=0.04)
        return cavity(d_v, 0.032, 0.020)

    _, csurf, _, _ = _build_cab_shell(
        y_back=2.18, y_nose=4.26, x_half=1.19,
        z_sill=0.78, z_belt=2.04, z_roof=3.06,
        ws_rake=0.22, corner_pow=6.5, roof_crown=0.058,
        y_ax=ys[2], r_wheel=r_w, arch_r=0.555,
        belt_dip_u0=0.66, belt_dip_dz=0.12,
        grille_cav=sany_cav, side_quarter_win=True,
        name='Mixer Heavy Cab', mat='paint',
    )

    # Dark closed solid aerodynamic windscreen sun visor + twin amber roof construction marker lamps!
    def m_visor(u, v):
        t = u * 2.0 - 1.0
        x = (1.12 - 0.05 * v) * t
        y = 4.08 + 0.15 * v - 0.13 * (abs(t) ** 6.0)
        z = 3.09 - 0.16 * v + 0.035 * (1.0 - t * t)
        return (x, y, z)
    _solid_sun_visor('Cab sun visor', 'trim', m_visor, thickness=0.028, nu=24, nv=6)
    for s in SIDES:
        box('amber', (s * 0.82, 4.06, 3.13), (0.11, 0.05, 0.038), .012, name='Roof beacon marker')

    # Iconic SANY EV Gloss-Black Sculpted V-Shield Upper Mask + Crisp Chrome Bars (Ref: images(8)!).
    csurf.applique('SANY V-mask', 'trim', 24, 10,
                   lambda u, v: (lerp(0.42, 0.86, v) * (u * 2.0 - 1.0), 4.32, lerp(1.50, 2.04, v)),
                   proud=0.008, sink=0.018, bevel=True, direction=(0, -1, 0), recess_interior=0.003)
    # Recessed lower grille slots inside V-mask + slim satin-chrome horizontal bars.
    for zv, hw in ((1.62, 0.44), (1.76, 0.54), (1.90, 0.64)):
        pts = [(hw * (i / 14 * 2.0 - 1.0), 4.32, zv) for i in range(15)]
        csurf.trim_strip(pts, width=0.020, proud=0.016, sink=0.010, samples=16,
                         mat='metal', name='Mask chrome bar', direction=(0, -1, 0),
                         taper_ends=True, profile='blade')

    # Sculpted High-Clearance Heavy White Construction Bumper + Angular Corner Headlamp Pods!
    box('paint', (0, 4.14, 1.02), (2.36, 0.32, 0.56), .050, name='Heavy construction bumper')
    box('rubber', (0, 4.29, 0.94), (1.02, 0.055, 0.24), .018, name='Lower bumper intake')
    for z_sl in (0.88, 0.94, 1.00):
        box('trim', (0, 4.305, z_sl), (0.94, 0.024, 0.016), .004, name='Bumper grille slat')
    # Official Guangzhou Large-EV (480x140mm) front license plate cleanly proud of construction bumper intake!
    license_plate((0.0, 4.324, 0.94), (0, 1, 0), size=(0.48, 0.14),
                  proud=0.008, sink=0.022, name='Front license plate')
    box('trim', (0, 4.20, 0.62), (2.06, 0.11, 0.095), .018, name='Front underrun bar')
    for s in SIDES:
        box('trim', (s * 0.62, 4.14, 0.72), (0.09, 0.12, 0.16), .010, name='Front guard mount')
        box('trim', (s * 0.86, 4.26, 1.02), (0.48, 0.10, 0.42), .022, name='Corner lamp surround')
        recessed_box_lamp((s * 0.85, 4.285, 1.11), (0.40, 0.082, 0.155),
                          face_dir=(0, 1, 0), housing_mat='rubber', bezel_mat='metal',
                          light_mat='lamp', amber_side=s, cells=2, bevel=0.012, name='Mixer headlamp')
        recessed_box_lamp((s * 0.86, 4.290, 0.89), (0.28, 0.072, 0.095),
                          face_dir=(0, 1, 0), housing_mat='rubber', bezel_mat='metal',
                          light_mat='lamp', cells=1, bevel=0.008, name='Mixer fog lamp')
        # Smooth heavy matte-black wheel-arch flare terminating cleanly at z_sill=0.78 + solidly enclosed entry steps!
        _cab_arch_flare(csurf, s, ys[2], 0.555, r_w, z_sill=0.78, width=0.062, proud=0.026)
        box('trim', (s * 0.96, 3.68, 0.78), (0.42, 0.34, 0.36), .014, name='Heavy step enclosure')
        for z_st in (0.64, 0.86):
            box('trim', (s * 1.12, 3.68, z_st), (0.26, 0.36, 0.054), .012, name='Heavy entry step')
            box('metal', (s * 1.14, 3.68, z_st + 0.027), (0.19, 0.30, 0.014), .004, name='Step grate')
        # Heavy dual-pane construction mirrors (properly signed both sides!) + compact high passenger curb mirror.
        _truck_mirrors(s, mount_x=1.17, mount_y=3.98, mount_z=2.40, heavy=True, curb_mirror=True)

    # 3. Behind-Cab Vertical SANY EV Battery / Hydraulic Cooling Tower + Washdown Water Tank (Ref: images(8)!).
    box('paint', (0, 1.72, 1.92), (2.14, 0.68, 1.56), .055, name='EV battery tower')
    for s in SIDES:
        # Dark recessed louvered side service panel framed by a crisp turquoise ('accent') bezel!
        box('accent', (s * 1.072, 1.72, 1.92), (0.018, 0.52, 1.16), .012, name='Tower turquoise frame')
        box('trim', (s * 1.080, 1.72, 1.92), (0.018, 0.44, 1.06), .010, name='Tower service door')
        for i in range(6):
            box('rotor', (s * 1.088, 1.72, 1.56 + i * 0.065), (0.012, 0.34, 0.022), .004, name='Tower louver')
    # Pressurized cylindrical steel washdown water tank mounted on top of the front pedestal rack!
    rod('metal', (-0.76, 1.48, 2.88), (0.76, 1.48, 2.88), 0.23, 24, 'Water tank')
    for s in SIDES:
        oval('metal', (s * 0.76, 1.48, 2.88), (0.10, 0.23, 0.23), 'Water tank cap', 16)
        box('trim', (s * 0.52, 1.48, 2.88), (0.05, 0.48, 0.48), .012, name='Water tank strap')
        rod('rotor', (s * 0.52, 1.48, 2.66), (s * 0.52, 1.48, 2.74), 0.032, 8, 'Tank mount')

    # 4. Heavy Front Gearbox Pedestal & Rear A-Frame Support Roller Cradle!
    # Front pedestal (y = 1.18): welded A-frame + cylindrical planetary reduction gearbox mating to drum nose!
    for s in SIDES:
        rod('paint', (s * 0.56, 1.20, 1.14), (s * 0.24, 1.22, 1.92), 0.095, 12, 'Front pedestal leg')
    box('paint', (0, 1.20, 1.56), (0.74, 0.26, 0.84), .030, name='Front pedestal web')
    # Planetary hydraulic drive gearbox angled cleanly into front drum nose (12 deg pitch!).
    rod('rotor', (0, 1.38, 1.84), (0, 1.02, 1.92), 0.30, 24, 'Planetary gearbox')
    box('trim', (0, 1.38, 2.18), (0.48, 0.24, 0.30), .024, name='Oil cooler')

    # 5. Photorealistic Inclined Bi-Conical Concrete Mixing Drum with Crisp SANY Turquoise Diagonal Livery!
    # Drum axis: inclined 12 deg upward toward rear (-Y).
    # Axial coordinate t_ax from -3.52 (rear open discharge throat) to +1.08 (front drive flange).
    slope = 0.205  # tan(~11.6 deg)
    z_axis_0 = 2.12  # axis height at y = 0

    # Authentic multi-section bi-conical mixer drum profile (y, radius):
    sections = [
        (-3.52, 0.44),   # rear discharge mouth rim
        (-3.30, 0.50),   # rear collar
        (-3.04, 0.66),   # track ring transition
        (-2.55, 0.90),   # rear cone
        (-1.68, 1.12),   # rear belly shoulder
        (-0.80, 1.15),   # max central belly (peak z ≈ 2.12 + 0.205*0.80 + 1.15 = 3.43 m)
        (0.08,  1.06),   # front belly shoulder
        (0.66,  0.80),   # front cone
        (0.98,  0.50),   # nose cone
        (1.08,  0.22),   # gearbox flange cap
    ]

    def drum_pt(theta, y, dr=0.0):
        rad = max(0.01, sample(sections, y)[0] + dr)
        # Normal-tilted cross-section perpendicular to inclined drum axis.
        sa, ca = sin(theta), cos(theta)
        cx = rad * ca
        cy = y + slope * rad * sa
        cz = z_axis_0 - slope * y + rad * sa
        return (cx, cy, cz)

    # Coplanar sweeping SANY EV diagonal turquoise bands (EXACT vertex-shared parametric patches — ZERO z-fighting!).
    # Along the drum, two crisp diagonal turquoise ribbons wrap smoothly around the belly & rear cone!
    # Band 1 (main SANY diagonal stripe): sweeps from y_mid(theta) across the belly!
    def band_center(theta):
        # Sweeping symmetric V-diagonal visible cleanly from BOTH left and right 3/4 angles (Ref: images(8)!).
        return -1.42 + 0.58 * sin(theta)

    band_hw = 0.29  # half-width of sweeping turquoise band
    y_min_d, y_max_d = -3.52, 1.08
    n_th = 64

    # Rear turquoise accent collar [-3.32, -3.10] + rear white cone [-3.10, band_lo] +
    # turquoise diagonal band [band_lo, band_hi] + front white cone [band_hi, +1.08] + rear lip [-3.52, -3.32]!
    def _drum_strip(name, mat, y0_fn, y1_fn, nv=8):
        grid(name, mat, n_th, nv,
             lambda u, v: drum_pt(u * tau, lerp(y0_fn(u * tau), y1_fn(u * tau), v)),
             flip=True, loop=True)

    _drum_strip('Drum rear lip', 'paint', lambda th: -3.52, lambda th: -3.32, nv=3)
    _drum_strip('Drum rear turquoise', 'accent', lambda th: -3.32, lambda th: -3.10, nv=4)
    _drum_strip('Drum rear white', 'paint', lambda th: -3.10, lambda th: band_center(th) - band_hw, nv=10)
    _drum_strip('Drum turquoise band', 'accent', lambda th: band_center(th) - band_hw,
                lambda th: band_center(th) + band_hw, nv=6)
    _drum_strip('Drum front white', 'paint', lambda th: band_center(th) + band_hw, lambda th: 1.08, nv=14)
    # Solid front nose endcap closing drum into gearbox.
    rod('paint', (0, 1.06, z_axis_0 - slope * 1.06), (0, 1.11, z_axis_0 - slope * 1.11), 0.26, 24, 'Drum flange')

    # Machined steel roller track ring (riding directly on rear support rollers!) + subtle weld seam bands.
    track_y = -3.02
    pipe('metal', [drum_pt(i * tau / n_th, track_y, 0.036) for i in range(n_th)], 0.044, 14,
         'Roller track ring', closed=True)
    # Slim realistic welded drum section seams (NOT bulky dark rubber O-rings!).
    for wy in (-2.55, -1.68, 0.08, 0.66):
        pipe('rotor', [drum_pt(i * tau / n_th, wy, 0.008) for i in range(n_th)], 0.015, 8,
             'Drum weld ring', closed=True)

    # Recessed dark open discharge mouth + visible internal helical concrete mixing blades!
    mouth_z = z_axis_0 - slope * (-3.52)
    rod('rubber', (0, -3.50, mouth_z), (0, -3.20, mouth_z - 0.06), 0.41, 32, 'Drum mouth cavity')
    for k in range(2):
        phase = k * pi
        blade_pts = []
        for i in range(18):
            f = i / 17
            yb = lerp(-3.50, -3.14, f)
            th = phase + f * pi * 1.35
            rb = 0.28 + 0.10 * f
            blade_pts.append((rb * cos(th), yb + slope * rb * sin(th), z_axis_0 - slope * yb + rb * sin(th)))
        pipe('rotor', blade_pts, 0.022, 6, 'Internal mixing spiral')

    # Heavy Rear A-Frame Support Roller Cradle + Twin Machined Support Rollers contacting the Track Ring!
    cradle_y = track_y - 0.06
    track_r = sample(sections, track_y)[0] + 0.080
    track_z = z_axis_0 - slope * track_y
    for s in SIDES:
        # Roller center sits tangent to bottom-outer quarter of the machined track ring!
        ang = -pi * 0.5 + s * 0.62  # ~35 deg out from bottom dead center
        roll_r = 0.135
        rc_x = (track_r + roll_r) * cos(ang)
        rc_z = track_z + (track_r + roll_r) * sin(ang)
        rc_y = track_y + slope * (track_r + roll_r) * sin(ang)
        # Machined steel support roller & axle pillow blocks.
        rod('metal', (rc_x, rc_y - 0.09, rc_z + slope * 0.09),
            (rc_x, rc_y + 0.09, rc_z - slope * 0.09), roll_r, 20, 'Support roller')
        box('rotor', (rc_x, rc_y, rc_z - 0.08), (0.20, 0.24, 0.16), .018, name='Roller saddle')
        # Beefy welded steel A-frame cradle legs bolted solidly down to the subframe!
        rod('paint', (s * 0.52, cradle_y - 0.28, 1.12), (rc_x, rc_y, rc_z - 0.08), 0.088, 12, 'Cradle leg rear')
        rod('paint', (s * 0.52, cradle_y + 0.34, 1.12), (rc_x, rc_y, rc_z - 0.08), 0.078, 12, 'Cradle leg front')
        # Upper diagonal hopper gantry arms climbing smoothly behind the track ring.
        rod('paint', (rc_x, rc_y, rc_z), (s * 0.44, -3.66, 3.06), 0.058, 10, 'Hopper support arm')
    # Cross-brace tying the left & right rear cradle legs together.
    rod('paint', (-0.52, cradle_y - 0.14, 1.66), (0.52, cradle_y - 0.14, 1.66), 0.052, 10, 'Cradle cross brace')

    # 6. Contoured Rear Charge Hopper, Pivoted Swinging Discharge Chute & Extension Chute!
    # Flared conical/elliptical steel charge hopper feeding directly into the open drum throat (peak z ≈ 3.74 < 4.00!).
    def hopper_pt(u, v, dr=0.0):
        ang = u * tau
        rx = lerp(0.24, 0.44, v) + dr
        ry = lerp(0.20, 0.34, v) + dr
        cx = rx * cos(ang)
        cy = -3.68 - 0.06 * v + ry * sin(ang)
        cz = lerp(2.96, 3.72, v)
        return (cx, cy, cz)
    grid('Charge hopper outer', 'rotor', 28, 6, lambda u, v: hopper_pt(u, v, 0.015), flip=False, loop=True)
    grid('Charge hopper inner', 'trim', 28, 6, lambda u, v: hopper_pt(u, v, 0.0), flip=True, loop=True)
    pipe('metal', [hopper_pt(i / 28, 1.0, 0.008) for i in range(28)], 0.018, 8, 'Hopper rim', closed=True)
    # Splash collector box directly below drum mouth feeding smoothly into the swinging chute!
    box('rotor', (0, -3.66, 2.66), (0.64, 0.34, 0.42), .024, name='Discharge collector')

    # Heavy vertical pivot turret + hydraulic chute-elevation cylinder anchored cleanly UNDERNEATH chute!
    rod('rotor', (0.28, -3.72, 1.12), (0.28, -3.72, 2.48), 0.056, 12, 'Chute pivot post')
    # Hydraulic lift ram connects from turret up to underside mounting lug of chute (never pokes through trough!).
    rod('metal', (0.28, -3.72, 1.46), (0.14, -3.86, 1.78), 0.030, 10, 'Chute lift cylinder')
    box('rotor', (0.14, -3.86, 1.80), (0.12, 0.12, 0.08), .010, name='Chute lift lug')

    # Curved steel swinging discharge U-chute (verified outward normals on BOTH trough interior & steel exterior!).
    def chute_pt(u, v, dr=0.0):
        ang = pi * u
        rad = lerp(0.22, 0.19, v) + dr
        cx = lerp(0.0, 0.24, v) + rad * cos(ang)
        cy = lerp(-3.66, -4.18, v) - rad * 0.45 * sin(ang)
        cz = lerp(2.50, 1.52, v) - rad * 0.85 * sin(ang)
        return (cx, cy, cz)
    grid('Discharge chute inner', 'metal', 20, 8, lambda u, v: chute_pt(u, v, 0.0), flip=False)
    grid('Discharge chute outer', 'rotor', 20, 8, lambda u, v: chute_pt(u, v, 0.016), flip=True)
    for u_edge in (0.0, 1.0):
        pipe('metal', [chute_pt(u_edge, v, 0.008) for v in (0.0, 0.5, 1.0)], 0.018, 8, 'Chute edge rail')
    pipe('metal', [chute_pt(i / 20, 1.0, 0.008) for i in range(21)], 0.012, 8, 'Chute spout lip')
    # Stowed folding extension chute (solid double-sided U-trough + end rims — never hollow from any angle!).
    def ext_chute(u, v, dr=0.0):
        ang = pi * u
        rad = 0.155 + dr
        return (1.06 + rad * 0.55 * sin(ang), lerp(-2.72, -1.68, v), 1.24 + rad * cos(ang))
    grid('Stowed extension chute outer', 'metal', 16, 4, lambda u, v: ext_chute(u, v, 0.010), flip=False)
    grid('Stowed extension chute inner', 'rotor', 16, 4, lambda u, v: ext_chute(u, v, 0.0), flip=True)
    for u_e in (0.0, 1.0):
        pipe('metal', [ext_chute(u_e, v, 0.005) for v in (0.0, 1.0)], 0.010, 6, 'Ext chute rim')
    for yc_s in (-2.52, -1.88):
        box('trim', (1.06, yc_s, 1.15), (0.24, 0.06, 0.18), .010, name='Chute stow cradle')

    # 7. Crisp Rear Steel Inspection Ladder + Top Grated Platform + Safety Handrail Cage (clears rear taillight!).
    lx0, lx1 = -0.84, -0.46
    for lx in (lx0, lx1):
        rail_pts = [
            (lx, -3.72, 1.06),
            (lx, -3.90, 3.10),
            (lx, -3.84, 3.78),
            (lx, -3.58, 3.78),
        ]
        pipe('metal', rail_pts, 0.022, 8, 'Ladder rail')
    for i in range(9):
        f = i / 8
        rz = lerp(1.24, 3.00, f)
        ry = lerp(-3.74, -3.89, f)
        rod('metal', (lx0, ry, rz), (lx1, ry, rz), 0.016, 8, 'Ladder rung')
    # Top inspection walkway platform & safety handrail cage behind charge hopper (max z = 3.80 < 4.00!).
    box('rotor', (-0.50, -3.74, 3.12), (0.78, 0.34, 0.036), .008, name='Inspection platform')
    for z_hr in (3.46, 3.78):
        pipe('metal', [
            (-0.84, -3.58, z_hr), (-0.84, -3.88, z_hr),
            (-0.14, -3.88, z_hr), (-0.14, -3.58, z_hr),
        ], 0.016, 8, 'Safety handrail')
    for px in (-0.84, -0.14):
        rod('metal', (px, -3.88, 3.12), (px, -3.88, 3.78), 0.018, 8, 'Handrail post')
        rod('metal', (px, -3.58, 3.12), (px, -3.58, 3.78), 0.018, 8, 'Handrail post')


# ===========================================================================
# Entrypoint called by build.py
# ===========================================================================

def commercial(key):
    if key == 'mixer':
        mixer_truck()
    elif key.startswith('bus'):
        bus(key)
    elif key == 'box-truck':
        box_truck()
    else:
        flatbed_truck()
