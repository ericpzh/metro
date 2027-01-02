"""Guangzhou passenger cars: fastback sedan (BYD Qin), crossover SUV (BYD Tang DM-i),
and EV saloon taxi (Guangzhou GAC Aion S / Sylphy).

Metres, Z up, +Y forward. Built on a C2-continuous wraparound Coachwork hull
paired with a Coons-blended top deck so front and rear corners flow smoothly
with zero vertical seams, then dressed via evaluated-surface projection (`Surface`).
"""
from shop import *
from math import exp, sin, cos, pi, tau, sqrt


# ---------------------------------------------------------------------------
# Continuous C2 wraparound perimeter & Coachwork hull builder
# ---------------------------------------------------------------------------

def _bezier2(p0, p1, p2, p3, t):
    u = 1.0 - t
    return (
        u*u*u*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t*t*t*p3[0],
        u*u*u*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t*t*t*p3[1],
    )


def _bezier2_tan(p0, p1, p2, p3, t):
    u = 1.0 - t
    dx = 3*u*u*(p1[0]-p0[0]) + 6*u*t*(p2[0]-p1[0]) + 3*t*t*(p3[0]-p2[0])
    dy = 3*u*u*(p1[1]-p0[1]) + 6*u*t*(p2[1]-p1[1]) + 3*t*t*(p3[1]-p2[1])
    L = max(1e-9, sqrt(dx*dx + dy*dy))
    return dx / L, dy / L


def _hex_width(v, hw_bot, hw_mid, hw_top, v_knee=0.38):
    """Crisp modern wide-top hexagonal grille half-width profile (BYD Dragon-Face / Tang)."""
    # Smoothly blended piecewise-linear profile: narrow bottom -> crisp outer knee -> wide flat top!
    if v < v_knee:
        base = lerp(hw_bot, hw_mid, v / max(1e-4, v_knee))
    else:
        base = lerp(hw_mid, hw_top, (v - v_knee) / max(1e-4, 1.0 - v_knee))
    # Subtle 8mm corner softening right at the hexagonal knee so reflections stay smooth.
    soft = 0.008 * exp(-((v - v_knee) / 0.065) ** 2)
    return base - soft


def _sealed_wheel_well(s, y, r, a, floor, floor_at, x_outer, depth=0.34, mat='rubber', steps=44, surf=None):
    """100% daylight-proof recessed wheel-well drum + vertical front/rear wheelhouse walls
    tucked strictly inboard of evaluated Coachwork (>= 20 mm) and overlapping radially
    (a + 0.022) behind the rolled 68 mm fender flange -> ZERO sky crescent AND ZERO protrusion!
    """
    a_well = a + 0.024
    z_base_f = max(floor_at(y + a) + 0.015, floor + 0.015, 0.03)
    z_base_r = max(floor_at(y - a) + 0.015, floor + 0.015, 0.03)
    z_base = min(z_base_f, z_base_r)

    def _safe_x(py, pz, margin=0.020):
        xo = x_outer - margin
        if surf is not None:
            loc, _, ok = surf._project_raw((s * 1.4, py, pz), direction=(-s, 0.0, 0.0))
            if ok:
                xo = min(xo, abs(loc.x) - margin)
        return max(x_outer - depth + 0.04, xo)

    # Semicircular drum + downward front/rear leg extensions behind the vertical rocker return flanges.
    arc = []
    # Front leg bottom -> z = r
    for k in range(5):
        pz = lerp(z_base_f, r, k / 5)
        py = y + a_well
        arc.append((s * _safe_x(py, pz, 0.022), py, pz))
    # Upper arch ang in [0, pi]
    for k in range(steps + 1):
        ang = pi * k / steps
        py = y + a_well * cos(ang)
        pz = max(z_base, r + a_well * sin(ang))
        arc.append((s * _safe_x(py, pz, 0.018), py, pz))
    # Rear leg z = r -> bottom
    for k in range(1, 6):
        pz = lerp(r, z_base_r, k / 5)
        py = y - a_well
        arc.append((s * _safe_x(py, pz, 0.022), py, pz))

    inner_x = x_outer - depth
    n_arc = len(arc) - 1
    grid('Wheel well', mat, n_arc, 2,
         lambda u, v: (lerp(arc[round(u * n_arc)][0], s * inner_x, v), *arc[round(u * n_arc)][1:]), s < 0)

    # Flat inner backing bulkhead closing the wheelhouse inboard (strictly >= z_base).
    wall_verts = [(s * inner_x, p[1], p[2]) for p in arc] + [
        (s * inner_x, y, z_base + (r + a_well - z_base) * 0.45),
    ]
    c_idx = len(arc)
    wall_faces = [
        (c_idx, k, (k + 1) % len(arc)) if s > 0 else (c_idx, (k + 1) % len(arc), k)
        for k in range(len(arc))
    ]
    mesh('Inner arch', mat, wall_verts, wall_faces, False)

    # Solid recessed front/rear lower mud-shield boxes strictly inboard of tucked rocker and above z_base.
    for sign, zb in ((1, z_base_f), (-1, z_base_r)):
        py_g = y + sign * (a + 0.018)
        g_outer = min(_safe_x(py_g, zb + 0.03, 0.026), _safe_x(py_g, r - 0.02, 0.026))
        g_w = max(0.08, g_outer - inner_x)
        g_cx = inner_x + g_w * 0.5
        g_h = max(0.04, r + 0.015 - zb)
        box(mat, (s * g_cx, py_g, zb + g_h * 0.5), (g_w, 0.020, g_h), 0.004, name='Splash guard')


def _door_shutlines(surf, s, z_sill, front_pts, mid_pts, rear_pts,
                    width=0.0044, proud=0.0024, sink=0.0080, name='Door shutline'):
    """Build ONE continuous, closed-bottom door outline (over-shoulder belt wrap ->
    front cut -> rounded corner -> continuous lower door-bottom sill -> rounded corner ->
    rear wheel-arch cut -> over-shoulder belt wrap) plus ONE continuous B-pillar cut
    (sill T-junction -> over-shoulder belt wrap).

    Each vertical seam merges smoothly over the top beltline shoulder in a single ribbon:
    zero separate stubs, zero fork/double-line, zero dangling ends, zero hooks.
    """
    from shop import _build_ribbon

    def _shoulder_tail(p_end, p_prev, steps=8):
        """Walk monotonically up and inward around the convex rounded beltline shoulder
        into the black lower window seal (zero foldback, zero chord burial, zero gap).
        """
        dz = max(1e-4, p_end.z - p_prev.z)
        dy_dz = clamp((p_end.y - p_prev.y) / dz, -1.6, 1.6)
        out = []
        r_arc = 0.028
        for k in range(1, steps + 1):
            ang = (pi * 0.5) * (k / steps)
            qx = p_end.x - s * r_arc * (1.0 - cos(ang))
            qz = p_end.z + r_arc * sin(ang)
            qy = p_end.y + dy_dz * (r_arc * sin(ang) * 0.75)
            loc, n = surf.closest((qx, qy, qz), 0.0)
            prev_p = out[-1][0] if out else p_end
            if (loc - prev_p).length > 5e-4 and abs(loc.x) <= abs(prev_p.x) + 0.002 and loc.z >= prev_p.z - 0.002:
                out.append((loc, n))
        last_p = out[-1][0] if out else p_end
        for k in range(1, 5):
            qx = last_p.x - s * (0.012 * k)
            qy = last_p.y + dy_dz * (0.002 * k)
            loc, n, ok = surf._project_raw((qx, qy, last_p.z + 0.12), direction=(0.0, 0.0, -1.0))
            prev_p = out[-1][0] if out else p_end
            if ok and (loc - prev_p).length > 5e-4:
                out.append((loc, n))
        return out

    def _smooth_normals(pn, iters=3):
        if len(pn) < 3:
            return pn
        norms = [n.copy() for _, n in pn]
        for _ in range(iters):
            nxt = list(norms)
            for i in range(1, len(pn) - 1):
                acc = norms[i] * 0.5 + (norms[i - 1] + norms[i + 1]) * 0.25
                nxt[i] = acc.normalized() if acc.length_squared > 1e-12 else norms[i]
            norms = nxt
        return [(pn[i][0], norms[i]) for i in range(len(pn))]

    r_c = 0.030
    f_dense = catmull_rom([(0.0, y, z) for y, z in front_pts], 18)
    r_dense = catmull_rom([(0.0, y, z) for y, z in rear_pts], 18)

    y_fb = f_dense[-1][1]
    y_rb = r_dense[0][1]

    f_leg = [(y, z) for _, y, z in f_dense if z >= z_sill + r_c]
    if not f_leg or f_leg[-1][1] > z_sill + r_c + 0.005:
        f_leg.append((y_fb, z_sill + r_c))

    r_leg = [(y, z) for _, y, z in r_dense if z >= z_sill + r_c]
    if not r_leg or r_leg[0][1] > z_sill + r_c + 0.005:
        r_leg.insert(0, (y_rb, z_sill + r_c))

    f_fillet = [
        (y_fb - r_c * (1.0 - cos(pi * 0.5 * k / 6)), z_sill + r_c * (1.0 - sin(pi * 0.5 * k / 6)))
        for k in range(1, 7)
    ]
    y_s0 = y_fb - r_c
    y_s1 = y_rb + r_c
    n_sill = 24
    sill_seg = [(lerp(y_s0, y_s1, k / n_sill), z_sill) for k in range(1, n_sill)]
    r_fillet = [
        (y_rb + r_c * (1.0 - sin(pi * 0.5 * k / 6)), z_sill + r_c * (1.0 - cos(pi * 0.5 * k / 6)))
        for k in range(0, 6)
    ]

    outer_yz = f_leg + f_fillet + sill_seg + r_fillet + r_leg
    outer_pn = surf.curve([(s * 1.4, py, pz) for py, pz in outer_yz],
                          samples=0, offset=0.0, direction=(-s, 0.0, 0.0),
                          smooth_iters=3, closed=False, normal_smooth=3)
    # Prepend front over-shoulder wrap & append rear over-shoulder wrap into ONE seamless ribbon!
    front_wrap = list(reversed(_shoulder_tail(outer_pn[0][0], outer_pn[2][0])))
    rear_wrap = _shoulder_tail(outer_pn[-1][0], outer_pn[-3][0])
    outer_merged = _smooth_normals(front_wrap + outer_pn + rear_wrap, iters=3)
    _build_ribbon(name, 'trim', outer_merged, width=width, proud=proud, sink=sink,
                  taper_ends=False, closed=False, profile='shutline')

    # B-pillar vertical cut: ONE seamless ribbon from sill T-junction straight over beltline shoulder!
    mid_full = [(mid_pts[0][0], z_sill - 0.002)] + list(mid_pts[1:])
    mid_pn = surf.curve([(s * 1.4, py, pz) for py, pz in mid_full],
                        samples=28, offset=0.0, direction=(-s, 0.0, 0.0),
                        smooth_iters=3, closed=False, normal_smooth=3)
    mid_wrap = _shoulder_tail(mid_pn[-1][0], mid_pn[-3][0])
    mid_merged = _smooth_normals(mid_pn + mid_wrap, iters=3)
    _build_ribbon(name + ' B', 'trim', mid_merged, width=width, proud=proud, sink=sink,
                  taper_ends=False, closed=False, profile='shutline')


def _car_mirror(s, mount_pt, suv=False, cap_mat='paint', trim_mat='trim', signal_mat='lamp'):
    """Realistic full-proportion sculpted aerodynamic saloon/SUV wing mirror (W safely <= 2.20m)."""
    mx, my, mz = mount_pt
    sx, sy, sz = (0.118, 0.088, 0.068) if suv else (0.112, 0.084, 0.060)
    reach_x = 0.132 if suv else 0.125
    reach_y = -0.048
    reach_z = 0.050

    base_p = Vector((mx - s * 0.025, my + 0.012, mz - 0.012))
    neck_p = Vector((mx + s * (reach_x * 0.68), my + reach_y * 0.65, mz + reach_z * 0.55))
    head_p = Vector((mx + s * reach_x, my + reach_y, mz + reach_z))
    pipe(trim_mat, [base_p, (base_p + neck_p) * 0.5 + Vector((0, 0, .008)), neck_p,
                    head_p - Vector((s * 0.018, 0, sz * 0.45))], 0.023, 10, 'Mirror stalk')

    def dome_pt(u, v, z_sign):
        phi = u * tau
        theta = v * (pi * 0.495)
        cx = cos(phi) * cos(theta)
        cy = sin(phi) * cos(theta)
        cz = sin(theta) * z_sign
        taper = 1.0 - 0.20 * max(0.0, cx)
        y_scale = sy * (1.14 if cy > 0 else 0.70)
        return head_p + Vector((s * cx * sx, cy * y_scale * taper - 0.020 * max(0.0, cx), cz * sz * taper))

    grid('Mirror cap', cap_mat, 24, 8, lambda u, v: dome_pt(u, v, 1.0), s < 0, loop=True)
    grid('Mirror base', trim_mat, 24, 8, lambda u, v: dome_pt(u, v, -1.0), s > 0, loop=True)
    oval('metal', head_p + Vector((0, -sy * 0.64, 0)), (sx * 0.80, 0.012, sz * 0.76), 'Mirror glass', 18)
    if signal_mat:
        pts = [dome_pt(0.04 + 0.34 * i / 12, 0.05, 1.0) + Vector((0, 0.003, 0)) for i in range(13)]
        pipe(signal_mat, pts, 0.0045, 6, 'Mirror signal')


def _build_body_shell(spec):
    """Build a watertight, C2-corner-wrapped Coachwork hull and return (skin, ctx)."""
    y_rear = spec['y_rear']
    y_front = spec['y_front']
    r_rear = spec['r_rear']
    r_front = spec['r_front']
    y_rc = y_rear + r_rear
    y_fc = y_front - r_front
    axles = spec['axles']
    r = spec['r']
    a = spec['a']
    floor = spec['floor']
    sections = spec['sections']
    k1_f, k2_f = spec.get('nose_bezier', (0.62, 0.56))
    k1_r, k2_r = spec.get('tail_bezier', (0.64, 0.54))
    u_split_f = spec.get('u_split_f', 0.66)
    u_split_r = spec.get('u_split_r', 0.66)
    n_corner = 6
    n_end_half = 22
    n_upper = 14
    n_lower = 5

    eps = 0.02
    w_rc = sample(sections, y_rc)[0]
    dw_rc = (sample(sections, y_rc + eps)[0] - sample(sections, y_rc - eps)[0]) / (2 * eps)
    w_fc = sample(sections, y_fc)[0]
    dw_fc = (sample(sections, y_fc + eps)[0] - sample(sections, y_fc - eps)[0]) / (2 * eps)

    fp0 = (0.0, y_front)
    fp1 = (k1_f * w_fc, y_front)
    fp2 = (w_fc + k2_f * r_front * dw_fc, y_fc + k2_f * r_front)
    fp3 = (w_fc, y_fc)

    rp0 = (0.0, y_rear)
    rp1 = (k1_r * w_rc, y_rear)
    rp2 = (w_rc - k2_r * r_rear * dw_rc, y_rc - k2_r * r_rear)
    rp3 = (w_rc, y_rc)

    def front_plan(t):
        px, py = _bezier2(fp0, fp1, fp2, fp3, t)
        tx, ty = _bezier2_tan(fp0, fp1, fp2, fp3, t)
        return px, py, -ty, tx

    def rear_plan(t):
        px, py = _bezier2(rp0, rp1, rp2, rp3, t)
        tx, ty = _bezier2_tan(rp0, rp1, rp2, rp3, t)
        return px, py, ty, -tx

    def flank_plan(y):
        w = sample(sections, y)[0]
        y_hi, y_lo = min(y_fc, y + eps), max(y_rc, y - eps)
        dw = (sample(sections, y_hi)[0] - sample(sections, y_lo)[0]) / max(1e-4, y_hi - y_lo)
        L = sqrt(1.0 + dw * dw)
        return w, y, 1.0 / L, -dw / L

    ys_mid, _ = wheel_stations(y_rc, y_fc, axles, a)

    def top_z_at(x_abs, y):
        w, z_c, z_s, _ = sample(sections, y)
        t_lat = clamp(x_abs / max(0.25, w), 0.0, 1.0)
        z_base = lerp(z_c, z_s, t_lat * t_lat)
        if 'hood_detail' in spec:
            z_base += spec['hood_detail'](x_abs, y, t_lat)
        return z_base

    def sculpt_at(y):
        return sample(sections, y)[3]

    flank_pts = []
    for k in range(n_corner):
        t = lerp(u_split_r, 1.0, k / n_corner)
        px, py, nx, ny = rear_plan(t)
        flank_pts.append((px, py, nx, ny, top_z_at(px, py), 0.0, py))
    for y in ys_mid:
        px, py, nx, ny = flank_plan(y)
        flank_pts.append((px, py, nx, ny, top_z_at(px, py), sculpt_at(y), y))
    for k in range(1, n_corner + 1):
        t = lerp(1.0, u_split_f, k / n_corner)
        px, py, nx, ny = front_plan(t)
        flank_pts.append((px, py, nx, ny, top_z_at(px, py), 0.0, py))

    n_across = 2 * n_end_half
    front_pts = []
    rear_pts = []
    for i in range(n_across + 1):
        u_signed = (i / n_end_half) - 1.0
        s = -1.0 if u_signed < 0 else 1.0
        tf = abs(u_signed) * u_split_f
        px, py, nx, ny = front_plan(tf)
        front_pts.append((s * px, py, s * nx, ny, top_z_at(px, py), 0.0))

        tr = abs(u_signed) * u_split_r
        pxr, pyr, nxr, nyr = rear_plan(tr)
        rear_pts.append((s * pxr, pyr, s * nxr, nyr, top_z_at(pxr, pyr), 0.0))

    nose_tuck_top = spec.get('nose_tuck_top', 0.055)
    nose_tuck_bot = spec.get('nose_tuck_bot', 0.085)
    tail_tuck_top = spec.get('tail_tuck_top', 0.032)
    tail_tuck_bot = spec.get('tail_tuck_bot', 0.092)
    belly_bow = spec.get('belly_bow', 0.038)
    sill_tuck = spec.get('sill_tuck', 0.048)
    rear_sweep = spec.get('rear_sweep', 0.082)
    front_sweep = spec.get('front_sweep', 0.022)
    cavity_fn = spec.get('cavity_fn', None)

    # Smooth automotive departure & approach sweeps behind rear wheel arch / ahead of front wheel arch
    # (eliminates sharp rectangular hanging corners behind the rear tyre!).
    y_dep0 = axles[0] - a
    y_app0 = axles[1] + a

    def floor_at(y):
        z_lo = floor
        if y < y_dep0:
            t_d = smoothstep(y_dep0, y_rear, y)
            z_lo += rear_sweep * (t_d ** 1.25)
        elif y > y_app0:
            t_a = smoothstep(y_app0, y_front, y)
            z_lo += front_sweep * (t_a ** 1.45)
        return z_lo

    def wall_pt(px, py, nx, ny, z_top, sculpt, z, mirror_x=1.0):
        x0 = px * mirror_x
        nx0 = nx * mirror_x
        z_lo = floor_at(py)
        h = clamp((z - z_lo) / max(0.08, z_top - z_lo), 0.0, 1.0)

        side_w = abs(nx0)
        front_w = max(0.0, ny)
        rear_w = max(0.0, -ny)

        tuck_lo = (sill_tuck * side_w + nose_tuck_bot * front_w + tail_tuck_bot * rear_w) * ((1.0 - smoothstep(0.0, 0.32, h)) ** 1.6)
        tuck_hi = (0.016 * side_w + nose_tuck_top * front_w + tail_tuck_top * rear_w) * (smoothstep(0.68, 1.0, h) ** 1.7)
        bow = belly_bow * sin(pi * h) * (0.85 + 0.15 * side_w)

        cut = 0.0
        if sculpt > 0.0:
            cut = sculpt * side_w * (
                0.82 * exp(-((h - 0.30) / 0.19) ** 2)
                - 0.16 * exp(-((h - 0.78) / 0.09) ** 2)
            )

        bumper_lip = 0.0
        if front_w > 0.05:
            bumper_lip += front_w * (0.016 * exp(-((h - 0.56) / 0.22) ** 2) - 0.014 * smoothstep(0.84, 1.0, h))
        if rear_w > 0.05:
            bumper_lip += rear_w * (0.020 * exp(-((h - 0.42) / 0.18) ** 2) - 0.012 * exp(-((h - 0.80) / 0.09) ** 2))

        rec = 0.0
        if cavity_fn is not None:
            rec = cavity_fn(x0, py, z, nx0, ny, h)

        disp = bow - tuck_lo - tuck_hi - cut + bumper_lip - rec
        return (x0 + nx0 * disp, py + ny * disp, z)

    M = len(flank_pts) - 1
    arch_intervals = []
    for ay in axles:
        i0 = min(range(len(flank_pts)), key=lambda idx: abs(flank_pts[idx][6] - (ay - a)))
        i1 = min(range(len(flank_pts)), key=lambda idx: abs(flank_pts[idx][6] - (ay + a)))
        arch_intervals.append((i0, i1, ay))

    rocker_idx_ranges = [
        (0, arch_intervals[0][0]),
        (arch_intervals[0][1], arch_intervals[1][0]),
        (arch_intervals[1][1], M),
    ]

    def flank_z_bot(idx):
        y = flank_pts[idx][6]
        for i0, i1, ay in arch_intervals:
            if i0 <= idx <= i1:
                dy = abs(y - ay)
                return r + sqrt(max(0.0, a * a - dy * dy))
        return r

    skin = Coachwork()

    R_top = [wall_pt(*flank_pts[j][:6], flank_pts[j][4], mirror_x=1.0) for j in range(M + 1)]
    L_top = [wall_pt(*flank_pts[j][:6], flank_pts[j][4], mirror_x=-1.0) for j in range(M + 1)]
    F_top = [wall_pt(*front_pts[i][:6], front_pts[i][4], mirror_x=1.0) for i in range(n_across + 1)]
    B_top = [wall_pt(*rear_pts[i][:6], rear_pts[i][4], mirror_x=1.0) for i in range(n_across + 1)]
    F_top[0], F_top[n_across] = L_top[M], R_top[M]
    B_top[0], B_top[n_across] = L_top[0], R_top[0]

    for s in SIDES:
        def f_upper(u, v, s=s):
            j = round(u * M)
            zb = flank_z_bot(j)
            zt = flank_pts[j][4]
            return wall_pt(*flank_pts[j][:6], lerp(zb, zt, v), mirror_x=s)
        skin.patch(M, n_upper, f_upper, flip=(s < 0))

        for j0, j1 in rocker_idx_ranges:
            nj = j1 - j0
            def f_rocker(u, v, j0=j0, nj=nj, s=s):
                j = j0 + round(u * nj)
                z_lo = floor_at(flank_pts[j][1])
                return wall_pt(*flank_pts[j][:6], lerp(z_lo, r, v), mirror_x=s)
            skin.patch(nj, n_lower, f_rocker, flip=(s < 0))

        # Rolled 6.8 cm inward wheel-opening return flange welded watertight to upper & rocker panels:
        # eliminates Subsurf rocker notches AND overlaps 4.6 cm behind the recessed wheel-well drum (0 sky crescent!).
        flange_in = 0.068
        for i0, i1, ay in arch_intervals:
            def f_leg_rear(u, v, i0=i0, s=s):
                z_lo = floor_at(flank_pts[i0][1])
                px, py, pz = wall_pt(*flank_pts[i0][:6], lerp(z_lo, r, u), mirror_x=s)
                return (px - s * flange_in * v, py, max(z_lo + 0.004 * v, pz))
            skin.patch(n_lower, 1, f_leg_rear, flip=(s > 0))

            n_arc = i1 - i0
            def f_arch_hem(u, v, i0=i0, n_arc=n_arc, s=s):
                j = i0 + round(u * n_arc)
                zb = flank_z_bot(j)
                px, py, pz = wall_pt(*flank_pts[j][:6], zb, mirror_x=s)
                return (px - s * flange_in * v, py, pz)
            skin.patch(n_arc, 1, f_arch_hem, flip=(s > 0))

            def f_leg_front(u, v, i1=i1, s=s):
                z_lo = floor_at(flank_pts[i1][1])
                px, py, pz = wall_pt(*flank_pts[i1][:6], lerp(r, z_lo, u), mirror_x=s)
                return (px - s * flange_in * v, py, max(z_lo + 0.004 * v, pz))
            skin.patch(n_lower, 1, f_leg_front, flip=(s > 0))

    # Crease outer wheel-opening hem & vertical rocker-to-arch corners so Subsurf stays crisp with zero notch.
    for i0, i1, ay in arch_intervals:
        y_lo_a = flank_pts[i0][1]
        y_hi_a = flank_pts[i1][1]
        skin.crease(
            lambda mid, y0=y_lo_a, y1=y_hi_a, ay=ay: (
                abs(mid.x) > 0.72 and (
                    ((abs(mid.y - y0) < 0.014 or abs(mid.y - y1) < 0.014) and mid.z <= r + 0.015)
                    or (y0 - 0.01 <= mid.y <= y1 + 0.01 and abs(sqrt((mid.y - ay) ** 2 + max(0.0, mid.z - r) ** 2) - a) < 0.018 and mid.z >= r - 0.01)
                )
            ),
            weight=0.78,
        )

    for is_front, pts_arr in ((True, front_pts), (False, rear_pts)):
        def end_lo(u, v, pts_arr=pts_arr):
            i = round(u * n_across)
            z_lo = floor_at(pts_arr[i][1])
            return wall_pt(*pts_arr[i][:6], lerp(z_lo, r, v), mirror_x=1.0)

        def end_hi(u, v, pts_arr=pts_arr):
            i = round(u * n_across)
            return wall_pt(*pts_arr[i][:6], lerp(r, pts_arr[i][4], v), mirror_x=1.0)

        skin.patch(n_across, n_lower, end_lo, flip=is_front)
        skin.patch(n_across, n_upper, end_hi, flip=is_front)

    hood_interior = spec.get('hood_interior', None)

    def deck_pt(u, v):
        i = round(u * n_across)
        j = round(v * M)
        fu, fv = i / n_across, j / M
        x = ((1 - fv) * B_top[i][0] + fv * F_top[i][0]
             + (1 - fu) * L_top[j][0] + fu * R_top[j][0]
             - (1 - fu) * (1 - fv) * L_top[0][0] - fu * (1 - fv) * R_top[0][0]
             - (1 - fu) * fv * L_top[M][0] - fu * fv * R_top[M][0])
        y = ((1 - fv) * B_top[i][1] + fv * F_top[i][1]
             + (1 - fu) * L_top[j][1] + fu * R_top[j][1]
             - (1 - fu) * (1 - fv) * L_top[0][1] - fu * (1 - fv) * R_top[0][1]
             - (1 - fu) * fv * L_top[M][1] - fu * fv * R_top[M][1])
        z = ((1 - fv) * B_top[i][2] + fv * F_top[i][2]
             + (1 - fu) * L_top[j][2] + fu * R_top[j][2]
             - (1 - fu) * (1 - fv) * L_top[0][2] - fu * (1 - fv) * R_top[0][2]
             - (1 - fu) * fv * L_top[M][2] - fu * fv * R_top[M][2])
        if 0 < i < n_across and 0 < j < M:
            edge_fade = sin(pi * fu) * sin(pi * fv)
            z_target = top_z_at(abs(x), y)
            z = lerp(z, z_target, clamp(edge_fade * 1.45, 0.0, 1.0))
            if hood_interior is not None:
                z += hood_interior(x, y) * edge_fade
        return (x, y, z)

    skin.patch(n_across, M, deck_pt, flip=False)
    for pred, weight in spec.get('creases', []):
        skin.crease(pred, weight)

    body = skin.finish(name='Coachwork', mat='paint', subsurf=1)
    ctx = {'y_rc': y_rc, 'y_fc': y_fc, 'flank_pts': flank_pts, 'front_pts': front_pts,
           'rear_pts': rear_pts, 'wall_pt': wall_pt, 'top_z_at': top_z_at, 'floor_at': floor_at,
           'arch_intervals': arch_intervals, 'rocker_idx_ranges': rocker_idx_ranges,
           'M': M, 'n_across': n_across}
    return body, ctx


# ---------------------------------------------------------------------------
# Shared sculptural greenhouse / cabin & interior builder
# ---------------------------------------------------------------------------

def _build_cabin(spec, surf):
    """Build flush watertight greenhouse glass, pillars, roof skin, chrome belt trim,
    wipers, mirrors, shark fin, roof rails, spoiler, and interior."""
    rows = spec['cabin_rows']
    tumble = spec.get('tumble', (0.20, 0.11))
    y_back, y_fwd = rows[0][0], rows[-1][0]
    y_span = y_fwd - y_back
    roof_y0, roof_y1 = spec['roof_span']
    has_pano = spec.get('panoramic', False)

    def section(y):
        return sample(rows, y)

    def glass_side(y, t):
        w, zb, zr = section(y)
        zb_tuck = zb - 0.028 * (1.0 - smoothstep(0.0, 0.25, t))
        h = max(0.0, zr - zb)
        x = w - h * (tumble[0] * t + tumble[1] * t * t)
        z = zb_tuck + (zr - 0.055 * h - zb_tuck) * t
        return x, y, z

    def glass_top(y, t_signed):
        x_edge, _, z_edge = glass_side(y, 1.0)
        zr = section(y)[2]
        end_dip = 0.0
        if y < y_back + 0.10:
            end_dip = 0.028 * smoothstep(y_back + 0.10, y_back, y)
        elif y > y_fwd - 0.08:
            end_dip = 0.024 * smoothstep(y_fwd - 0.08, y_fwd, y)
        return (x_edge * t_signed, y, zr - (zr - z_edge) * (t_signed * t_signed) - end_dip)

    top_glass = grid('Greenhouse glass', 'glass', 44, 72,
                     lambda u, v: glass_top(y_back + y_span * v, 2 * u - 1))

    for s in SIDES:
        def rim(y, t, off=0.0):
            x, yy, z = glass_side(y, t)
            return (s * (x + off), yy, z)

        grid('Side glazing', 'glass', 68, 16, lambda u, v: rim(y_back + y_span * u, v), s < 0)

        ay_lo0, ay_lo1 = spec['a_pillar_lo']
        ay_hi0, ay_hi1 = spec['a_pillar_hi']
        def a_pil(u, v):
            # Bottom edge (v=0): t=0 buried inside painted fender from ay_lo0 to y_fwd (ZERO dark arch gap!).
            # Top/front edge (v=1): t=1 along windshield outer rim from ay_hi0 to y_fwd (exact seam with Roof cantrail!).
            # Rear edge (u=0): front edge of door glass from ay_lo0 to ay_hi0.
            y = lerp(lerp(ay_lo0, y_fwd - 0.004, u), lerp(ay_hi0, y_fwd - 0.004, u), v)
            t = v
            x_e, _, z_e = glass_side(y, t)
            thick = lerp(0.010, 0.009, u) + 0.0024 * sin(pi * u)
            z_lift = 0.0105 * (v ** 1.35)
            return (s * (x_e + thick), y, z_e + z_lift)
        grid('A pillar', 'paint', 12, 18, a_pil, s < 0)

        gy0, gy1 = spec['mirror_gusset']
        def gusset(u, v):
            y_lo = lerp(gy0, gy1, u)
            y_hi = lerp(gy0 + (gy1 - gy0) * 0.42, gy1 - 0.22, u)
            y = lerp(y_lo, y_hi, v)
            x, _, z = glass_side(y, v * 0.48)
            return (s * (x + 0.0075), y, z)
        grid('Mirror gusset', 'trim', 6, 8, gusset, s < 0)

        cy0, cy1 = spec['c_pillar']
        c_mat = spec.get('c_pillar_mat', 'paint')
        c_lean = spec.get('c_lean', 0.24)
        def c_pil(u, v):
            y_lo = lerp(min(cy0, y_back - 0.012), cy1, u)
            y_hi = lerp(min(cy0, y_back - 0.012) + c_lean * 0.50, cy1 + c_lean, u)
            y = lerp(y_lo, y_hi, v)
            x, _, z = glass_side(clamp(y, y_back, y_fwd), v)
            thick = 0.012 * (0.55 + 0.45 * sin(pi * u))
            return (s * (x + thick), y, z + 0.012 * v)
        grid('C pillar', c_mat, 12, 14, c_pil, s < 0)

        if spec.get('suv_floating_d'):
            dy0, dy1 = spec['suv_floating_d']
            def d_mask(u, v):
                y = lerp(dy0, dy1, u) + 0.08 * v
                x, _, z = glass_side(y, v)
                return (s * (x + 0.008), y, z + 0.004 * v)
            grid('Floating D pillar', 'trim', 8, 12, d_mask, s < 0)

        rail_y0, rail_y1 = spec['cantrail_span']
        rail_w = spec.get('cantrail_w', 0.084)
        rail_y0_ext = rail_y0 if spec.get('roof_spoiler') else min(rail_y0, y_back + 0.005)
        rail_y1_ext = max(rail_y1, y_fwd + 0.010)
        def cantrail_w_at(y):
            t_ap = smoothstep(roof_y1 - 0.05, y_fwd - 0.05, y)
            return lerp(rail_w, rail_w * 0.84, t_ap)

        def cantrail(u, v):
            y = lerp(rail_y0_ext, rail_y1_ext, u)
            y_samp = clamp(y, y_back, y_fwd)
            x_e, _, z_e = glass_side(y_samp, 1.0)
            zr = section(y_samp)[2]
            rw = cantrail_w_at(y_samp)
            v_lat = clamp(v / 0.88, 0.0, 1.0)
            t_in = clamp(1.0 - (rw * v_lat) / max(0.3, x_e), 0.1, 1.0)
            # Undipped greenhouse contour + strict positive crown so A-pillar/cantrail
            # NEVER clips or Z-fights with Greenhouse glass at the lower windshield corners!
            z_base = zr - (zr - z_e) * (t_in * t_in)
            if v <= 0.86:
                f_c = v / 0.86
                crown = 0.0105 + 0.0058 * sin(pi * f_c)
                x_out = 0.009 * (1.0 - smoothstep(0.0, 0.45, f_c))
            else:
                f_r = (v - 0.86) / 0.14
                crown = lerp(0.0105, 0.0048, f_r * f_r)
                x_out = -0.003 * f_r
            # Smooth flush settle right at the front tip into the painted fender (where glass is dipped -24mm!)
            # and at the rear tip into the rear quarter deck (seamless fuse with C-pillar, zero glass slit!).
            front_settle = 0.020 * (smoothstep(y_fwd - 0.050, rail_y1_ext, y) ** 1.35)
            if spec.get('roof_spoiler'):
                rear_settle = 0.003 * (smoothstep(rail_y0_ext + 0.08, rail_y0_ext, y) ** 1.5)
            else:
                t_rear = smoothstep(roof_y0 + 0.05, y_back, y)
                x_out += 0.020 * t_rear * (1.0 - smoothstep(0.0, 0.65, v))
                rear_settle = 0.012 * (smoothstep(y_back + 0.055, rail_y0_ext, y) ** 1.5)
            return (s * (x_e * t_in + x_out), y, z_base + crown - front_settle - rear_settle)
        grid('Roof cantrail', 'paint', 68, 12, cantrail, s < 0)

        # Crisp matte-rubber windshield side edge seal hugging the inner edge of the painted A-pillar (0 glass overlap!).
        ws_side_pts = []
        for i in range(30):
            y = lerp(roof_y1 - 0.02, y_fwd - 0.048, i / 29)
            x_e, _, _ = glass_side(y, 1.0)
            rw = cantrail_w_at(y)
            t_in = clamp(1.0 - (rw + 0.003) / max(0.3, x_e), 0.1, 1.0)
            p_g = glass_top(y, t_in)
            ws_side_pts.append((s * abs(p_g[0]), y, p_g[2] + 0.0056))
        pipe('rubber', ws_side_pts, 0.0036, 8, 'Windshield side seal',
             taper_ends=True, tuck=0.010, tuck_dir=(0.0, 0.0, -1.0))

        for my, mw, m_lean in spec['mullions']:
            def mul(u, v, my=my, mw=mw, m_lean=m_lean):
                y = my + u * mw + m_lean * v
                x, _, z = glass_side(y, v)
                return (s * (x + 0.006), y, z)
            grid('Window mullion', 'trim', 4, 10, mul, s < 0)

        # Closed, smooth, rounded DLO (daylight-opening) side-window surround tracing the EXACT glass perimeter:
        # strictly terminates along the actual C/D-pillar front edge & A-pillar rear edge (ZERO overshoot!).
        t_lo, t_hi = 0.055, 0.962
        if spec.get('suv_floating_d'):
            dy0_d, dy1_d = spec['suv_floating_d']
            def _y_back(t): return dy1_d + 0.08 * t + 0.005
        else:
            def _y_back(t): return cy1 + c_lean * t + 0.005
        def _y_front(t): return lerp(ay_lo0, ay_hi0, t) - 0.004

        def _dlo_corner(p_in, p_c, p_out, n_arc=6):
            return [
                (
                    (1 - u) * (1 - u) * p_in[0] + 2 * (1 - u) * u * p_c[0] + u * u * p_out[0],
                    (1 - u) * (1 - u) * p_in[1] + 2 * (1 - u) * u * p_c[1] + u * u * p_out[1],
                )
                for u in (k / n_arc for k in range(n_arc + 1))
            ]

        c_bl = (_y_back(t_lo), t_lo)
        c_tl = (_y_back(t_hi), t_hi)
        c_tf = (_y_front(t_hi), t_hi)
        c_bf = (_y_front(t_lo), t_lo)

        # Corner pull-back fractions so all 4 window corners round smoothly into the pillar lines.
        def _lerp2(a, b, f): return (lerp(a[0], b[0], f), lerp(a[1], b[1], f))
        dlo_yt = []
        # Bottom edge (rear -> front)
        p_b0, p_b1 = _lerp2(c_bl, c_bf, 0.03), _lerp2(c_bl, c_bf, 0.96)
        dlo_yt.extend(_lerp2(p_b0, p_b1, k / 32) for k in range(32))
        # Front-bottom corner -> A-pillar edge
        p_f0, p_f1 = _lerp2(c_bf, c_tf, 0.07), _lerp2(c_bf, c_tf, 0.90)
        dlo_yt.extend(_dlo_corner(p_b1, c_bf, p_f0, 6))
        dlo_yt.extend(_lerp2(p_f0, p_f1, k / 14) for k in range(1, 14))
        # Front-top corner -> Upper roofline arch (front -> rear)
        p_t0, p_t1 = _lerp2(c_tf, c_tl, 0.06), _lerp2(c_tf, c_tl, 0.93)
        dlo_yt.extend(_dlo_corner(p_f1, c_tf, p_t0, 6))
        dlo_yt.extend(_lerp2(p_t0, p_t1, k / 30) for k in range(1, 30))
        # Rear-top corner -> C/D-pillar edge (top -> bottom)
        p_r0, p_r1 = _lerp2(c_tl, c_bl, 0.11), _lerp2(c_tl, c_bl, 0.92)
        dlo_yt.extend(_dlo_corner(p_t1, c_tl, p_r0, 7))
        dlo_yt.extend(_lerp2(p_r0, p_r1, k / 12) for k in range(1, 12))
        # Rear-bottom corner closing back into bottom edge
        dlo_yt.extend(_dlo_corner(p_r1, c_bl, p_b0, 6)[:-1])

        dlo_pts = [rim(yy, tt, 0.0052) for yy, tt in dlo_yt]
        pipe('trim', dlo_pts, 0.0085, 10, 'Window surround', closed=True)

        if spec.get('belt_chrome', True):
            if spec.get('upper_chrome'):
                # Continuous sleek chrome beltline + Hofmeister rear wrap + upper arch, tapered & tucked flush!
                chr_yt = []
                cb0 = (_y_front(t_lo) - 0.07, t_lo + 0.025)
                cb1 = (_y_back(t_lo) + 0.04, t_lo + 0.025)
                c_rb = (_y_back(t_lo) + 0.008, t_lo + 0.025)
                c_rt = (_y_back(t_hi) + 0.008, t_hi + 0.015)
                cr0 = _lerp2(c_rb, c_rt, 0.09)
                cr1 = _lerp2(c_rb, c_rt, 0.89)
                ct0 = (_y_back(t_hi) + 0.07, t_hi + 0.015)
                ct1 = (_y_front(t_hi) - 0.04, t_hi + 0.015)
                chr_yt.extend(_lerp2(cb0, cb1, k / 32) for k in range(32))
                chr_yt.extend(_dlo_corner(cb1, c_rb, cr0, 6))
                chr_yt.extend(_lerp2(cr0, cr1, k / 12) for k in range(1, 12))
                chr_yt.extend(_dlo_corner(cr1, c_rt, ct0, 7))
                chr_yt.extend(_lerp2(ct0, ct1, k / 30) for k in range(1, 31))
                chr_pts = [rim(yy, tt, 0.0088) for yy, tt in chr_yt]
                pipe('metal', chr_pts, 0.0048, 8, 'Chrome window trim',
                     taper_ends=True, tuck=0.011, tuck_dir=(-s, 0.0, 0.0))
            else:
                # Sleek tapered chrome lower beltline tucked smoothly into the black DLO corners (zero blunt block!).
                y_c0 = _y_back(t_lo) + 0.025
                y_c1 = _y_front(t_lo) - 0.07
                chr_lo = [rim(lerp(y_c0, y_c1, i / 44), t_lo + 0.025, 0.0088) for i in range(45)]
                pipe('metal', chr_lo, 0.0048, 8, 'Chrome beltline',
                     taper_ends=True, tuck=0.011, tuck_dir=(-s, 0.0, 0.0))

    def _sealed_roof_sheet(name, mat, n, m, pt_fn, drop=0.017):
        """Build a roof sheet with watertight downturned front/rear/side hems plunging
        below Greenhouse glass so grazing front/rear/side views never see an open slit.
        """
        P = [[Vector(pt_fn(i / n, j / m)) for i in range(n + 1)] for j in range(m + 1)]
        w = n + 1
        verts = [p for row in P for p in row]
        faces = [(j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i)
                 for j in range(m) for i in range(n)]
        # Verify top face points +Z.
        mf = faces[(m // 2) * n + (n // 2)]
        if (verts[mf[1]] - verts[mf[0]]).cross(verts[mf[2]] - verts[mf[0]]).z < 0.0:
            faces = [tuple(reversed(f)) for f in faces]
        # Downturned front (j=m) & rear (j=0) hems plunging -drop cleanly inside Greenhouse glass.
        def _hem(edge_indices, flip_hem):
            start = len(verts)
            for idx in edge_indices:
                p = verts[idx]
                verts.append(Vector((p.x, p.y, p.z - drop)))
            for k in range(len(edge_indices) - 1):
                a0, b0 = edge_indices[k], edge_indices[k + 1]
                a1, b1 = start + k, start + k + 1
                faces.append((a0, a1, b1, b0) if flip_hem else (a0, b0, b1, a1))
        # Rear edge (j=0, i=0..n): outward normal is -Y -> (a0, b0, b1, a1) has (+X)x(-Z)=+Y, so flip=True -> -Y!
        _hem([i for i in range(n + 1)], flip_hem=True)
        # Front edge (j=m, i=0..n): outward normal is +Y -> flip=False!
        _hem([m * w + i for i in range(n + 1)], flip_hem=False)
        # Left edge (i=0, j=0..m): outward normal is -X -> (+Y)x(-Z)=-X -> flip=False!
        _hem([j * w for j in range(m + 1)], flip_hem=False)
        # Right edge (i=n, j=0..m): outward normal is +X -> flip=True!
        _hem([j * w + n for j in range(m + 1)], flip_hem=True)
        return mesh(name, mat, verts, faces, smooth=True)

    def roof_pt(u, v):
        t = 2.0 * u - 1.0
        y0 = roof_y0 + 0.05 * t * t
        y1 = roof_y1 - 0.07 * t * t
        y = lerp(y0, y1, v)
        x, _, z = glass_top(y, t * 1.005)
        return (x, y, z + 0.009)

    if has_pano:
        _sealed_roof_sheet('Roof header front', 'paint', 28, 6, lambda u, v: roof_pt(u, lerp(0.84, 1.0, v)))
        _sealed_roof_sheet('Roof header rear', 'paint', 28, 6, lambda u, v: roof_pt(u, lerp(0.0, 0.16, v)))
        def pano_pt(u, v):
            t = (2.0 * u - 1.0) * 0.80
            y = lerp(roof_y0 + 0.16, roof_y1 - 0.16, v)
            x, _, z = glass_top(y, t)
            return (x, y, z + 0.007)
        _sealed_roof_sheet('Panoramic roof', 'glass', 24, 20, pano_pt, drop=0.014)
    else:
        _sealed_roof_sheet('Roof skin', 'paint', 36, 32, roof_pt)

    # Flush, low-profile tapered roof ditch channels tucked seamlessly into the roof skin (zero floating rods!).
    for s in SIDES:
        ditch = []
        for i in range(36):
            v = i / 35
            y = lerp(roof_y0 + 0.06, roof_y1 - 0.08, v)
            x, _, z = glass_top(y, s * 0.86)
            ditch.append((x, y, z + 0.0094))
        pipe('trim', ditch, 0.0032, 8, 'Roof ditch',
             taper_ends=True, tuck=0.012, tuck_dir=(0.0, 0.0, -1.0))

    # Flush matte-rubber upper windscreen & rear header seals seated cleanly along roof hems.
    pts_top_g = [glass_top(roof_y1 - 0.07 * ((i / 24.0) * 0.90) ** 2, (i / 24.0) * 0.90) for i in range(-24, 25)]
    pipe('rubber', [(p[0], p[1] + 0.004, p[2] + 0.0036) for p in pts_top_g], 0.0046, 8, 'Glass gasket',
         taper_ends=True, tuck=0.010, tuck_dir=(0.0, 0.0, -1.0))
    if not spec.get('roof_spoiler'):
        pts_rear_hdr = [glass_top(roof_y0 + 0.05 * ((i / 24.0) * 0.90) ** 2, (i / 24.0) * 0.90) for i in range(-24, 25)]
        pipe('rubber', [(p[0], p[1] - 0.004, p[2] + 0.0036) for p in pts_rear_hdr], 0.0044, 8, 'Rear roof gasket',
             taper_ends=True, tuck=0.010, tuck_dir=(0.0, 0.0, -1.0))
    rear_seal_pts = []
    y_rs = y_back + 0.035
    for i in range(-24, 25):
        t = (i / 24.0) * 0.94
        p_g = glass_top(y_rs, t)
        p_s, _ = surf.project((p_g[0], y_rs, p_g[2] + 0.08), direction=(0.0, 0.0, -1.0), offset=0.0022)
        rear_seal_pts.append((p_g[0], p_s.y, p_s.z))
    pipe('rubber', rear_seal_pts, 0.0040, 8, 'Rear glass seal',
         taper_ends=True, tuck=0.010, tuck_dir=(0.0, 0.0, -1.0))

    glass_surf = Surface(top_glass)

    # Sculpted curved matte-rubber recessed windscreen cowl tucked cleanly beneath the bonnet trailing edge
    # and reaching under both A-pillars (strictly >= +5.5mm above Greenhouse glass -> ZERO Z-fighting!).
    cowl_y0 = y_fwd - 0.086
    cowl_y1 = y_fwd + 0.012
    n_cu, n_cv = 32, 7
    cowl_top = []
    cowl_bot = []
    for j in range(n_cv + 1):
        vf = j / n_cv
        cy = lerp(cowl_y0, cowl_y1, vf)
        row_t, row_b = [], []
        for i in range(n_cu + 1):
            t_s = (2.0 * (i / n_cu) - 1.0) * 0.96
            p_g = glass_top(min(cy, y_fwd - 0.002), t_s)
            p_h, _ = surf.project((p_g[0], cy, p_g[2] + 0.14), direction=(0.0, 0.0, -1.0), offset=0.0)
            # Stay strictly proud (+5.5..8.5mm) above Greenhouse glass across the visible matte cowl tray,
            # then tuck cleanly under the painted bonnet lip where Greenhouse glass has already dipped -24mm!
            z_over_glass = p_g[2] + lerp(0.0055, 0.0085, sin(pi * clamp(vf * 1.1, 0.0, 1.0)))
            z_under_hood = p_h.z - 0.010 * smoothstep(0.55, 1.0, vf)
            z_top = max(z_over_glass, min(z_over_glass + 0.003, z_under_hood))
            if vf > 0.72:
                # Forward of y_fwd - 0.015, glass is already dipped -20..-24mm below hood, so cowl stays above glass AND under hood!
                z_top = max(p_g[2] + 0.0055, min(z_top, p_h.z - 0.012))
            thick_c = 0.0036 if vf < 0.86 else 0.0060
            row_t.append(Vector((p_g[0], cy, z_top)))
            row_b.append(Vector((p_g[0], cy, z_top - thick_c)))
        cowl_top.append(row_t)
        cowl_bot.append(row_b)

    w_c = n_cu + 1
    c_verts = [p for row in cowl_top for p in row] + [p for row in cowl_bot for p in row]
    bot_off = (n_cv + 1) * w_c
    c_faces = []
    for j in range(n_cv):
        for i in range(n_cu):
            a0, b0, c0, d0 = j * w_c + i, j * w_c + i + 1, (j + 1) * w_c + i + 1, (j + 1) * w_c + i
            c_faces.append((a0, b0, c0, d0))
            c_faces.append((bot_off + d0, bot_off + c0, bot_off + b0, bot_off + a0))
    for i in range(n_cu):
        c_faces.append((i, bot_off + i, bot_off + i + 1, i + 1))
        r0 = n_cv * w_c + i
        c_faces.append((r0 + 1, bot_off + r0 + 1, bot_off + r0, r0))
    for j in range(n_cv):
        l0, l1 = j * w_c, (j + 1) * w_c
        c_faces.append((l1, bot_off + l1, bot_off + l0, l0))
        rr0, rr1 = j * w_c + n_cu, (j + 1) * w_c + n_cu
        c_faces.append((rr0, bot_off + rr0, bot_off + rr1, rr1))
    vol6 = sum(c_verts[f[0]].dot(c_verts[f[1]].cross(c_verts[f[2]]))
               + c_verts[f[0]].dot(c_verts[f[2]].cross(c_verts[f[3]])) for f in c_faces)
    if vol6 < 0.0:
        c_faces = [tuple(reversed(f)) for f in c_faces]
    mesh('Windscreen cowl', 'rubber', c_verts, c_faces, smooth=True)

    # Low-profile tandem LHD aero-beam wipers: pivots seated cleanly inside the dark matte cowl plenum,
    # blades resting low (~3-4 cm above cowl) parallel to the bottom edge of the windshield glass!
    def _ws_pt(x_val, y_val, z_off=0.0):
        x_e = max(0.3, glass_side(y_val, 1.0)[0])
        p = glass_top(y_val, clamp(x_val / x_e, -0.90, 0.90))
        return (p[0], p[1], p[2] + z_off)

    piv_L = _ws_pt(-0.52, y_fwd - 0.058, z_off=0.008)
    blade_L = [
        _ws_pt(-0.60, y_fwd - 0.114),
        _ws_pt(-0.32, y_fwd - 0.132),
        _ws_pt(-0.04, y_fwd - 0.126),
    ]
    wiper(blade_L, piv_L, mat='trim', blade_mat='rubber', surf=glass_surf, scale=1.0)

    piv_R = _ws_pt(0.04, y_fwd - 0.058, z_off=0.008)
    blade_R = [
        _ws_pt(0.07, y_fwd - 0.122),
        _ws_pt(0.32, y_fwd - 0.124),
        _ws_pt(0.55, y_fwd - 0.104),
    ]
    wiper(blade_R, piv_R, mat='trim', blade_mat='rubber', surf=glass_surf, scale=1.0)

    # Integrated contoured SUV rear roof spoiler (closed solid manifold fused into roof/cantrail, ZERO daylight gap!).
    if spec.get('roof_spoiler'):
        sp_y0, sp_y1 = spec['roof_spoiler']
        sp_y1_ext = sp_y1 + 0.040
        nu_s, nv_s = 26, 8

        def sp_top(u, v):
            t = 2.0 * u - 1.0
            y = lerp(sp_y0, sp_y1_ext, v)
            x_e, _, z_e = glass_side(sp_y1, 1.0)
            zr = section(sp_y1)[2]
            w_sp = x_e * lerp(0.955, 1.008, v)
            z_crown = zr + 0.010 - (zr - z_e) * (t * t) * 0.84 - 0.018 * (1.0 - v) ** 1.35
            return (w_sp * t, y, z_crown)

        def sp_bot(u, v):
            x, y, z = sp_top(u, v)
            thick = 0.036 * (0.55 + 0.45 * smoothstep(0.0, 0.65, v))
            z_drop = thick + 0.022 * smoothstep(0.70, 1.0, v)
            return (x * lerp(0.975, 0.996, v), y - 0.003 * (1.0 - v), z - z_drop)

        # Single closed manifold spoiler body (top + bottom + rear lip + front bulkhead + left/right endcaps -> vol6 > 0!).
        w_s = nu_s + 1
        st_verts = [Vector(sp_top(i / nu_s, j / nv_s)) for j in range(nv_s + 1) for i in range(w_s)]
        sb_verts = [Vector(sp_bot(i / nu_s, j / nv_s)) for j in range(nv_s + 1) for i in range(w_s)]
        b_off = len(st_verts)
        sp_verts = st_verts + sb_verts
        sp_faces = []
        for j in range(nv_s):
            for i in range(nu_s):
                a0, b0, c0, d0 = j * w_s + i, j * w_s + i + 1, (j + 1) * w_s + i + 1, (j + 1) * w_s + i
                sp_faces.append((a0, b0, c0, d0))
                sp_faces.append((b_off + d0, b_off + c0, b_off + b0, b_off + a0))
        for i in range(nu_s):
            sp_faces.append((i, b_off + i, b_off + i + 1, i + 1))
            r0 = nv_s * w_s + i
            sp_faces.append((r0 + 1, b_off + r0 + 1, b_off + r0, r0))
        for j in range(nv_s):
            l0, l1 = j * w_s, (j + 1) * w_s
            sp_faces.append((l1, b_off + l1, b_off + l0, l0))
            rr0, rr1 = j * w_s + nu_s, (j + 1) * w_s + nu_s
            sp_faces.append((rr0, b_off + rr0, b_off + rr1, rr1))
        sp_vol6 = sum(sp_verts[f[0]].dot(sp_verts[f[1]].cross(sp_verts[f[2]]))
                      + sp_verts[f[0]].dot(sp_verts[f[2]].cross(sp_verts[f[3]])) for f in sp_faces)
        if sp_vol6 < 0.0:
            sp_faces = [tuple(reversed(f)) for f in sp_faces]
        mesh('Roof spoiler', 'paint', sp_verts, sp_faces, smooth=True)

        # Solid closed dark aero side-blades sealing the overhanging spoiler corners down into the D-pillar glass edge!
        for s in SIDES:
            u_s = 1.0 if s > 0 else 0.0
            na_b, nb_b = 8, 3
            w_b = na_b + 1
            out_b, in_b = [], []
            for j in range(nb_b + 1):
                vf = j / nb_b
                for i in range(w_b):
                    uf = i / na_b
                    p_sp = Vector(sp_bot(u_s, uf))
                    y_f = lerp(sp_y0 + 0.02, sp_y1_ext, uf)
                    x_g, _, z_g = glass_side(clamp(y_f, y_back, y_fwd), lerp(0.62, 0.98, uf))
                    p_gl = Vector((s * (x_g - 0.004), y_f, z_g - 0.010))
                    pt = p_gl.lerp(p_sp, vf)
                    out_b.append(pt)
                    in_b.append(Vector((pt.x - s * 0.024, pt.y, pt.z)))
            bo_b = len(out_b)
            bv = out_b + in_b
            bf = []
            for j in range(nb_b):
                for i in range(na_b):
                    a0, b0, c0, d0 = j * w_b + i, j * w_b + i + 1, (j + 1) * w_b + i + 1, (j + 1) * w_b + i
                    bf.append((a0, b0, c0, d0))
                    bf.append((bo_b + d0, bo_b + c0, bo_b + b0, bo_b + a0))
            for i in range(na_b):
                bf.append((i, bo_b + i, bo_b + i + 1, i + 1))
                r0 = nb_b * w_b + i
                bf.append((r0 + 1, bo_b + r0 + 1, bo_b + r0, r0))
            for j in range(nb_b):
                l0, l1 = j * w_b, (j + 1) * w_b
                bf.append((l1, bo_b + l1, bo_b + l0, l0))
                rr0, rr1 = j * w_b + na_b, (j + 1) * w_b + na_b
                bf.append((rr0, bo_b + rr0, bo_b + rr1, rr1))
            bvol = sum(bv[f[0]].dot(bv[f[1]].cross(bv[f[2]]))
                       + bv[f[0]].dot(bv[f[2]].cross(bv[f[3]])) for f in bf)
            if bvol < 0.0:
                bf = [tuple(reversed(f)) for f in bf]
            mesh('Spoiler side blade', 'trim', bv, bf, smooth=True)

        chmsl_pts = [tuple(Vector(sp_bot(0.36 + 0.28 * i / 12, 0.08)) + Vector((0, -0.008, 0.012))) for i in range(13)]
        pipe('tail', chmsl_pts, 0.0075, 8, 'High brake lamp')

        # Low-parked SUV rear wiper resting neatly along the bottom edge of the rear tailgate glass!
        ry_w = y_back + 0.025
        def _rw_pt(x_val, y_val, z_off=0.0):
            x_e = max(0.3, glass_side(y_val, 1.0)[0])
            p = glass_top(y_val, clamp(x_val / x_e, -0.88, 0.88))
            return (p[0], p[1], p[2] + z_off)
        wiper([_rw_pt(0.04, ry_w + 0.022), _rw_pt(0.18, ry_w + 0.030), _rw_pt(0.32, ry_w + 0.032)],
              _rw_pt(0.0, ry_w - 0.004, z_off=0.002),
              mat='trim', blade_mat='rubber', surf=glass_surf, scale=0.80)

    if spec.get('roof_rails'):
        ry0, ry1, rx_frac, rh = spec['roof_rails']
        rx_abs = section((ry0 + ry1) * 0.5)[0] * rx_frac
        roof_rails(ry0, ry1, rx_abs,
                   lambda x, y: glass_top(y, clamp(x / max(0.3, glass_side(y, 1.0)[0]), -0.95, 0.95))[2] + 0.006,
                   height=rh, mat='trim', foot_mat='trim', style='flush', steps=28)

    if spec.get('shark_fin_y') is not None:
        sf_y, sf_h = spec['shark_fin_y']
        sf_z = section(sf_y)[2] + 0.004
        shark_fin((0.0, sf_y, sf_z), mat='paint', base_mat='trim', length=0.16, width=0.060, height=sf_h)

    # Full-proportion sculpted aerodynamic mirrors (total W ~2.12-2.18m <= 2.25m!).
    mir_y, mir_x_off, mir_z_off, mir_suv = spec['mirror']
    for s in SIDES:
        mx, _, mz = glass_side(mir_y, 0.02)
        _car_mirror(s, (s * (mx + mir_x_off), mir_y, mz + mir_z_off), suv=mir_suv)

    # Interior seats, dashboard, steering wheel, headliner, parcel shelf, cabin tub.
    lift = spec.get('interior_z_off', 0.0)
    z_floor_cab = spec['floor'] + 0.16
    box('rubber', (0.0, -0.25, z_floor_cab + 0.30), (1.42, 2.25, 0.55), 0.03, name='Cabin tub')
    y_shelf = y_back + 0.38
    box('rubber', (0.0, y_shelf, section(y_shelf)[1] - 0.03), (1.36, 0.58, 0.05), 0.02, name='Parcel shelf')
    for s in SIDES:
        for sy in (0.02, -0.84):
            box('leather', (0.37 * s, sy, 0.87 + lift), (0.47, 0.19, 0.45), 0.085, (0.18, 0, 0), 'Seat')
            box('leather', (0.37 * s, sy - 0.05, 1.14 + lift), (0.24, 0.13, 0.17), 0.06, (0.11, 0, 0), 'Head restraint')
    box('trim', (0.0, -0.30, section(-0.30)[2] - 0.08), (1.10, 1.10, 0.028), 0.012, name='Headliner')
    box('rubber', (0.0, 0.78, 0.90 + lift), (1.46, 0.38, 0.15), 0.055, name='Dashboard')
    pipe('trim', [
        (-0.38 + 0.145 * cos(tau * i / 36), 0.50 - 0.04 * sin(tau * i / 36), 0.99 + lift + 0.135 * sin(tau * i / 36))
        for i in range(36)
    ], 0.015, 8, 'Steering wheel', closed=True)


# ---------------------------------------------------------------------------
# Vehicle 1: SEDAN (BYD Qin EV / Qin Plus DM-i — sleek 3-box fastback saloon)
# Hard bounds: 4.985 <= L <= 5.000, 1.431 <= H <= 1.449, W <= 2.25
# ---------------------------------------------------------------------------

def _build_sedan():
    r, w_tyre = 0.355, 0.245
    axles = [-1.48, 1.46]
    a = 0.398
    floor = 0.152
    x_wheel = 0.805

    for ay in axles:
        with axle(ay, r):
            for s in SIDES:
                wheel(s * x_wheel, ay, r, w_tyre, style='sport')
        for s in SIDES:
            brake_caliper(s, x_wheel, ay, r, w_tyre, mat='amber', front=(ay > 0))
    box('rubber', (0.0, 0.0, floor + 0.070), (1.24, 4.10, 0.12), 0.040, name='Undertray')
    box('rubber', (0.0, -0.01, floor + 0.062), (1.66, (axles[1] - a) - (axles[0] + a) - 0.04, 0.09), 0.020, name='Sill floorpan')

    sections = [
        (-2.473, 0.868, 0.930, 0.918, 0.000),
        (-2.334, 0.900, 0.956, 0.942, 0.000),
        (-2.100, 0.932, 0.985, 0.972, 0.006),
        (-1.810, 0.948, 0.994, 0.986, 0.014),
        (-1.480, 0.952, 0.990, 0.986, 0.020),
        (-0.980, 0.932, 0.974, 0.968, 0.036),
        (-0.320, 0.924, 0.958, 0.950, 0.044),
        ( 0.440, 0.924, 0.940, 0.934, 0.040),
        ( 1.020, 0.936, 0.926, 0.924, 0.022),
        ( 1.460, 0.946, 0.904, 0.906, 0.006),
        ( 1.830, 0.930, 0.866, 0.858, 0.000),
        ( 2.100, 0.900, 0.818, 0.804, 0.000),
        ( 2.314, 0.866, 0.758, 0.742, 0.000),
        ( 2.473, 0.838, 0.694, 0.678, 0.000),
    ]

    def hood_detail(x_abs, y, t_lat):
        f_hood = smoothstep(1.12, 1.48, y) * smoothstep(2.40, 2.04, y)
        rib = 0.013 * f_hood * exp(-((t_lat - 0.56) / 0.14) ** 2)
        f_tail = smoothstep(-2.15, -2.40, y)
        lip = 0.015 * f_tail * (1.0 - 0.45 * t_lat * t_lat)
        return rib + lip

    def cavity_fn(x, y, z, nx, ny, h):
        rec = 0.0
        if ny > 0.35:
            # Sleek hexagonal BYD Qin Dragon-Face grille (deepened recess keeps front plate strictly inside L<=5.000!).
            d_grille = sdf_poly(x, z, [
                (-0.36, 0.24), (0.36, 0.24),
                (0.55, 0.42), (0.48, 0.60),
                (-0.48, 0.60), (-0.55, 0.42),
            ], r=0.022)
            rec += ny * cavity(d_grille, 0.044, border=0.022)
            # Clean outboard lower corner horizontal air curtains (|x| in [0.60, 0.80]).
            d_side = sdf_box(abs(x), z, 0.70, 0.285, 0.095, 0.046, r=0.018)
            rec += ny * cavity(d_side, 0.022, border=0.018)
        elif ny < -0.35:
            d_diff = sdf_trapezoid(x, z, 0.0, 0.29, 0.64, 0.56, 0.075, r=0.024)
            rec += (-ny) * cavity(d_diff, 0.022, border=0.022)
            d_bay = sdf_trapezoid(x, z, 0.0, 0.56, 0.30, 0.35, 0.102, r=0.020)
            rec += (-ny) * cavity(d_bay, 0.040, border=0.018)
        return rec

    spec = {
        'y_rear': -2.473, 'y_front': 2.473,
        'r_rear': 0.37, 'r_front': 0.43,
        'axles': axles, 'r': r, 'a': a, 'floor': floor,
        'sections': sections,
        'nose_bezier': (0.62, 0.58), 'tail_bezier': (0.64, 0.56),
        'u_split_f': 0.66, 'u_split_r': 0.66,
        'nose_tuck_top': 0.048, 'nose_tuck_bot': 0.080,
        'tail_tuck_top': 0.034, 'tail_tuck_bot': 0.086,
        'belly_bow': 0.036, 'sill_tuck': 0.044,
        'rear_sweep': 0.082, 'front_sweep': 0.022,
        'hood_detail': hood_detail,
        'cavity_fn': cavity_fn,
    }
    body, ctx = _build_body_shell(spec)
    surf = Surface(body)
    floor_at = ctx['floor_at']

    for s in SIDES:
        for ay in axles:
            _sealed_wheel_well(s, ay, r, a, floor, floor_at, x_outer=0.922, depth=0.33, surf=surf)
            arch_flare(surf, s, ay, a, r, width=0.024, proud=0.0075, sink=0.012,
                       mat='paint', name='Arch lip', floor=floor_at, taper_ends=True)

    # --- FRONT FASCIA: Sleek hexagonal BYD Qin Dragon-Face grille + bold chrome brow + flush LEDs ---
    def grille_pt(u, v):
        t = 2.0 * u - 1.0
        # Wider shoulders (0.55) tapering sharply down to narrower chin (0.36) above clean painted lower lip!
        hw = _hex_width(v, hw_bot=0.36, hw_mid=0.55, hw_top=0.48, v_knee=0.46)
        z = lerp(0.240, 0.600, v)
        return (t * hw, 2.72, z)

    surf.intake('Dragon grille', 30, 16, grille_pt,
                backing_mat='rubber', frame_mat='trim', slat_mat='metal',
                h_slats=6, slat_width=0.008, frame_width=0.013,
                proud=0.0045, sink=0.016, direction=(0.0, -1.0, 0.0))

    brow_pts = [(lerp(-0.56, 0.56, i / 32), 2.72, 0.620 + 0.008 * (1.0 - (2 * i / 32 - 1.0) ** 2)) for i in range(33)]
    surf.trim_strip(brow_pts, width=0.030, proud=0.0115, sink=0.010, samples=0,
                    mat='metal', name='Upper grille brow', direction=(0.0, -1.0, 0.0),
                    taper_ends=True, profile='blade')

    for s in SIDES:
        def hl_pt(u, v, s=s):
            ang = lerp(0.25, 1.18, u)
            rx = s * (0.44 + 0.55 * sin(ang))
            ry = 2.48 - 0.52 * (1.0 - cos(ang))
            z_lo = lerp(0.578, 0.700, u ** 1.15) - 0.014 * sin(pi * u)
            z_hi = lerp(0.665, 0.746, u ** 0.90) + 0.014 * sin(pi * u)
            return (rx, ry, lerp(z_lo, z_hi, v))

        hl = surf.lamp_housing('Headlamp', 20, 8, hl_pt,
                               housing_mat='trim', bezel_mat='metal', bezel_width=0.007,
                               proud=0.005, sink=0.016, recess_depth=0.003,
                               direction=(-s * 0.42, -0.90, 0.0), aim=(s * 0.14, 1.0, 0.0))
        for pu in (0.22, 0.43, 0.64):
            hl.projector(pu, 0.56, radius=0.021, depth=0.014,
                         barrel_mat='metal', optic_mat='glass', led_mat='lamp')
        hl.led_blade([(0.05, 0.22), (0.38, 0.19), (0.72, 0.24), (0.94, 0.54)],
                     width=0.010, proud=0.008, mat='lamp', samples=24, name='Headlamp DRL')

        # Clean flush outboard lower corner intake with strictly bounded internal chrome bar (ZERO protruding wire!).
        def fog_pt(u, v, s=s):
            x_in, x_out = 0.60 + 0.02 * v, 0.79 - 0.015 * v
            x = s * lerp(x_in, x_out, u)
            z = lerp(0.242, 0.322, v) + 0.010 * u
            return (x, 2.72, z)

        fog_f = surf.intake('Corner air curtain', 12, 6, fog_pt,
                            backing_mat='rubber', frame_mat='trim', slat_mat='rotor',
                            h_slats=1, slat_width=0.007, frame_width=0.009,
                            proud=0.005, sink=0.014, direction=(-s * 0.36, -0.93, 0.0))
        # Bounded satin-chrome accent bar strictly INSIDE top edge of vent frame (cannot poke into paint!).
        fog_f.slat(0.84, u0=0.05, u1=0.95, width=0.0085, proud=0.0075, sink=0.006,
                   mat='metal', samples=14, name='Vent chrome accent')

    lip_pts = [(0.82 * sin(lerp(-1.04, 1.04, i / 36)), 2.48 - 0.35 * (1.0 - cos(lerp(-1.04, 1.04, i / 36))),
                floor_at(2.48 - 0.35 * (1.0 - cos(lerp(-1.04, 1.04, i / 36)))) + 0.016)
               for i in range(37)]
    surf.trim_strip(lip_pts, width=0.022, proud=0.009, sink=0.012, samples=0,
                    mat='trim', name='Front chin splitter', taper_ends=True, profile='blade')

    # Front & rear Guangzhou (粤A) license plates (shared EV/Gas -> 460x140mm; tucked strictly inside L<=5.000!).
    license_plate((0.0, 2.50, 0.385), (0.0, 1.0, 0.0), size=(0.46, 0.14), surf=surf,
                  frame_border=0.006, proud=0.011, sink=0.016, name='Front license plate')
    license_plate((0.0, -2.50, 0.560), (0.0, -1.0, 0.0), size=(0.46, 0.14), surf=surf,
                  frame_border=0.006, proud=0.006, sink=0.016, name='Rear license plate')

    # --- REAR FASCIA: Continuous flush wraparound taillight + sculpted trunk cove + clean diffuser ---
    def tail_wrap_pt(u, v):
        ang = lerp(-1.26, 1.26, u)
        x = 0.94 * sin(ang)
        y = -2.48 + 0.42 * (1.0 - cos(ang))
        wing = smoothstep(0.45, 0.95, abs(ang))
        z_lo = 0.778 - 0.020 * wing + 0.016 * (abs(ang) ** 1.8)
        z_hi = 0.848 + 0.026 * wing + 0.012 * (abs(ang) ** 1.6)
        return (x, y, lerp(z_lo, z_hi, v))

    tail_frame = surf.lamp_housing('Full-width taillight', 44, 8, tail_wrap_pt,
                                   housing_mat='trim', bezel_mat=None,
                                   proud=0.0055, sink=0.016, recess_depth=0.003)
    tail_frame.led_blade([(0.04 + 0.92 * i / 40, 0.62) for i in range(41)],
                         width=0.014, proud=0.0085, mat='tail', samples=0, name='Tail light bar')
    for u0, u1 in ((0.05, 0.28), (0.72, 0.95)):
        tail_frame.led_blade([(u0, 0.28), (lerp(u0, u1, 0.5), 0.26), (u1, 0.34)],
                             width=0.013, proud=0.0085, mat='tail', samples=16, name='Tail wing blade')
    tail_frame.led_blade([(0.16 + 0.68 * i / 28, 0.86) for i in range(29)],
                         width=0.008, proud=0.0075, mat='metal', samples=0, name='Trunk chrome strip')

    def diff_pt(u, v):
        ang = lerp(-1.04, 1.04, u)
        x = 0.89 * sin(ang)
        y = -2.48 + 0.33 * (1.0 - cos(ang))
        z_lo = floor_at(y) + 0.008
        z_hi = lerp(0.320, 0.365, 1.0 - 0.5 * (abs(ang) / 1.04) ** 2)
        return (x, y, lerp(z_lo, z_hi, v))

    surf.applique('Rear diffuser', 'trim', 30, 8, diff_pt, proud=0.009, sink=0.016, bevel=True)
    for s in SIDES:
        surf.applique('Rear reflector', 'tail', 10, 4,
                      lambda u, v, s=s: (s * lerp(0.56, 0.76, u), -2.65, lerp(0.388, 0.414, v)),
                      proud=0.0055, sink=0.012, bevel=True, direction=(-s * 0.28, 0.96, 0.0))
        for xt in (0.18, 0.42):
            p_fin, _ = surf.project((s * xt, -2.62, 0.295), direction=(0.0, 1.0, 0.0), offset=0.007)
            box('trim', p_fin + Vector((0.0, 0.014, 0.0)), (0.014, 0.040, 0.068), 0.004, name='Diffuser strake')

    # --- CRISP PANEL SHUTLINES, DOOR HANDLES & FENDER GARNISH ---
    sedan_sill = floor + 0.075
    for s in SIDES:
        surf.shutline([(s * 0.74, 1.18, 0.92), (s * 0.71, 1.56, 0.89), (s * 0.62, 2.00, 0.82), (s * 0.50, 2.34, 0.71)],
                      width=0.0042, proud=0.0022, sink=0.008, samples=32, direction=(0.0, 0.0, -1.0), name='Bonnet shutline')
        _door_shutlines(
            surf, s, sedan_sill,
            front_pts=[(0.90, 0.922), (0.95, 0.80), (0.97, 0.52), (0.95, sedan_sill)],
            mid_pts=[(-0.20, sedan_sill), (-0.19, 0.56), (-0.23, 0.946)],
            rear_pts=[(-0.90, sedan_sill), (-1.03, 0.45), (-1.22, 0.76), (-1.30, 0.974)],
            width=0.0042, proud=0.0024, sink=0.008, name='Door shutline',
        )
        door_handle(surf, s,  0.02, 0.820, style='pull', mat='paint')
        door_handle(surf, s, -0.96, 0.848, style='pull', mat='paint')
        surf.trim_strip([(s * 1.4, 1.02, 0.78), (s * 1.4, 1.15, 0.77)],
                        width=0.015, proud=0.006, sink=0.006, samples=10,
                        mat='metal', name='Fender trim', direction=(-s, 0.0, 0.0))

    for s in SIDES:
        surf.shutline([(s * 0.66, -2.02, 0.975), (s * 0.64, -2.28, 0.956), (s * 0.60, -2.43, 0.845)],
                      width=0.0040, proud=0.0022, sink=0.008, samples=22,
                      direction=(0.0, 0.35, -0.94), name='Trunk shutline')

    # --- GREENHOUSE & CABIN (exact H = 1.443m) ---
    cabin_spec = {
        'cabin_rows': [
            (-2.10, 0.715, 0.960, 0.972),
            (-1.92, 0.758, 0.984, 1.055),
            (-1.66, 0.798, 0.988, 1.162),
            (-1.38, 0.830, 0.986, 1.264),
            (-1.02, 0.852, 0.976, 1.360),
            (-0.64, 0.862, 0.966, 1.416),
            (-0.26, 0.866, 0.958, 1.433),
            ( 0.08, 0.868, 0.952, 1.425),
            ( 0.38, 0.866, 0.942, 1.368),
            ( 0.74, 0.862, 0.932, 1.186),
            ( 1.04, 0.852, 0.926, 1.022),
            ( 1.26, 0.822, 0.905, 0.908),
        ],
        'tumble': (0.20, 0.10),
        'roof_span': (-1.12, 0.32),
        'cantrail_span': (-2.04, 1.22),
        'cantrail_w': 0.082,
        'a_pillar_lo': (1.02, 1.18),
        'a_pillar_hi': (0.30, 0.42),
        'mirror_gusset': (0.72, 1.08),
        'c_pillar': (-2.08, -1.46),
        'c_lean': 0.30,
        'mullions': [(-0.28, 0.105, -0.06), (-1.16, 0.030, -0.05)],
        'window_span': (-1.42, 0.94),
        'upper_window_span': (-1.34, 0.32),
        'upper_chrome': True,
        'belt_chrome': True,
        'mirror': (0.76, 0.015, 0.025, False),  # Fuller wing mirrors -> W ~2.16m <= 2.25m!
        'shark_fin_y': (-0.98, 0.050),
        'floor': floor,
        'interior_z_off': -0.01,
    }
    _build_cabin(cabin_spec, surf)


# ---------------------------------------------------------------------------
# Vehicle 2: SUV (BYD Tang DM-i / Sealion 08 — sporty 5-door crossover SUV)
# Hard bounds: 4.985 <= L <= 5.000, 1.606 <= H <= 1.644, W <= 2.25
# ---------------------------------------------------------------------------

def _build_suv():
    r, w_tyre = 0.388, 0.260
    axles = [-1.48, 1.47]
    a = 0.436
    floor = 0.205
    x_wheel = 0.818

    for ay in axles:
        with axle(ay, r):
            for s in SIDES:
                wheel(s * x_wheel, ay, r, w_tyre, style='suv')
        for s in SIDES:
            brake_caliper(s, x_wheel, ay, r, w_tyre, mat='amber', front=(ay > 0))
    box('rubber', (0.0, 0.0, floor + 0.078), (1.28, 4.10, 0.13), 0.044, name='Undertray')
    box('rubber', (0.0, 0.0, floor + 0.068), (1.68, (axles[1] - a) - (axles[0] + a) - 0.04, 0.09), 0.020, name='Sill floorpan')

    sections = [
        (-2.473, 0.884, 1.075, 1.062, 0.000),
        (-2.316, 0.916, 1.102, 1.090, 0.000),
        (-2.060, 0.946, 1.124, 1.114, 0.006),
        (-1.750, 0.958, 1.128, 1.120, 0.016),
        (-1.480, 0.962, 1.122, 1.116, 0.022),
        (-0.960, 0.942, 1.100, 1.092, 0.036),
        (-0.300, 0.934, 1.080, 1.072, 0.044),
        ( 0.440, 0.934, 1.060, 1.052, 0.040),
        ( 1.020, 0.944, 1.044, 1.040, 0.022),
        ( 1.470, 0.954, 1.022, 1.022, 0.006),
        ( 1.840, 0.938, 0.984, 0.976, 0.000),
        ( 2.110, 0.908, 0.936, 0.922, 0.000),
        ( 2.326, 0.872, 0.878, 0.862, 0.000),
        ( 2.473, 0.844, 0.822, 0.806, 0.000),
    ]

    def hood_detail(x_abs, y, t_lat):
        f_hood = smoothstep(1.10, 1.45, y) * smoothstep(2.40, 2.04, y)
        return 0.016 * f_hood * exp(-((t_lat - 0.58) / 0.14) ** 2)

    def cavity_fn(x, y, z, nx, ny, h):
        rec = 0.0
        if ny > 0.35:
            # Bold wider-shouldered hexagonal BYD Tang DM-i grille (deep recess keeps front plate inside L<=5.000!).
            d_grille = sdf_poly(x, z, [
                (-0.37, 0.30), (0.37, 0.30),
                (0.57, 0.49), (0.50, 0.71),
                (-0.50, 0.71), (-0.57, 0.49),
            ], r=0.026)
            rec += ny * cavity(d_grille, 0.046, border=0.024)
            # Clean outboard vertical cheek air curtains (|x| in [0.68, 0.82]).
            d_cheek = sdf_box(abs(x), z, 0.75, 0.46, 0.068, 0.125, r=0.024)
            rec += ny * cavity(d_cheek, 0.024, border=0.020)
        elif ny < -0.35:
            d_diff = sdf_trapezoid(x, z, 0.0, 0.39, 0.68, 0.58, 0.090, r=0.028)
            rec += (-ny) * cavity(d_diff, 0.024, border=0.024)
            d_bay = sdf_trapezoid(x, z, 0.0, 0.69, 0.31, 0.36, 0.108, r=0.020)
            rec += (-ny) * cavity(d_bay, 0.044, border=0.018)
        return rec

    spec = {
        'y_rear': -2.473, 'y_front': 2.473,
        'r_rear': 0.35, 'r_front': 0.41,
        'axles': axles, 'r': r, 'a': a, 'floor': floor,
        'sections': sections,
        'nose_bezier': (0.64, 0.56), 'tail_bezier': (0.66, 0.54),
        'u_split_f': 0.66, 'u_split_r': 0.66,
        'nose_tuck_top': 0.044, 'nose_tuck_bot': 0.092,
        'tail_tuck_top': 0.030, 'tail_tuck_bot': 0.102,
        'belly_bow': 0.038, 'sill_tuck': 0.050,
        'rear_sweep': 0.105, 'front_sweep': 0.028,
        'hood_detail': hood_detail,
        'cavity_fn': cavity_fn,
    }
    body, ctx = _build_body_shell(spec)
    surf = Surface(body)
    floor_at = ctx['floor_at']

    # Wheel wells + matte-black arch flares extending seamlessly into continuous rocker cladding (zero paint gap!).
    suv_ext_objs = []
    for s in SIDES:
        for ay in axles:
            _sealed_wheel_well(s, ay, r, a, floor, floor_at, x_outer=0.930, depth=0.34, surf=surf)
            arch_flare(surf, s, ay, a, r, width=0.044, proud=0.0135, sink=0.014,
                       mat='trim', squared=False, name='SUV arch cladding', floor=floor_at, taper_ends=True)
        y0_sk, y1_sk = axles[0] + a - 0.010, axles[1] - a + 0.010
        rocker_ob, _, _ = surf.applique('SUV rocker cladding', 'trim', 34, 12,
                      lambda u, v, s=s: (s * 0.98, lerp(y0_sk, y1_sk, u), lerp(floor - 0.008, floor + 0.128, v)),
                      proud=0.012, sink=0.014, bevel=False, direction=None)
        suv_ext_objs.append(rocker_ob)
        surf.trim_strip([(s * 1.4, y0_sk + 0.08, floor + 0.088), (s * 1.4, y1_sk - 0.08, floor + 0.088)],
                        width=0.016, proud=0.0165, sink=0.006, samples=28,
                        mat='metal', name='SUV sill trim', direction=(-s, 0.0, 0.0),
                        taper_ends=True, profile='blade')
    surf_suv_ext = Surface([body] + suv_ext_objs)

    # --- FRONT FASCIA: BYD Tang DM-i wider-shouldered hexagonal grille + clean flush cheek ducts ---
    def suv_grille_pt(u, v):
        t = 2.0 * u - 1.0
        hw = _hex_width(v, hw_bot=0.37, hw_mid=0.57, hw_top=0.50, v_knee=0.46)
        z = lerp(0.300, 0.715, v)
        return (t * hw, 2.72, z)

    surf.intake('Tang grille', 32, 16, suv_grille_pt,
                backing_mat='rubber', frame_mat='trim', slat_mat='rotor',
                h_slats=6, slat_width=0.0105, frame_width=0.014,
                proud=0.0045, sink=0.016, direction=(0.0, -1.0, 0.0))

    brow_pts = [(lerp(-0.56, 0.56, i / 32), 2.72, 0.742 + 0.008 * (1.0 - (2 * i / 32 - 1.0) ** 2)) for i in range(33)]
    surf.trim_strip(brow_pts, width=0.038, proud=0.0105, sink=0.012, samples=0,
                    mat='trim', name='SUV nose brow', direction=(0.0, -1.0, 0.0),
                    taper_ends=True, profile='blade')
    brow_hi = [(p[0], p[1], p[2] + 0.016) for p in brow_pts]
    surf.trim_strip(brow_hi, width=0.010, proud=0.0125, sink=0.008, samples=0,
                    mat='metal', name='SUV brow accent', direction=(0.0, -1.0, 0.0),
                    taper_ends=True, profile='blade')

    for s in SIDES:
        def suv_hl_pt(u, v, s=s):
            ang = lerp(0.24, 1.22, u)
            rx = s * (0.45 + 0.54 * sin(ang))
            ry = 2.48 - 0.52 * (1.0 - cos(ang))
            z_lo = lerp(0.706, 0.818, u ** 1.15) - 0.012 * sin(pi * u)
            z_hi = lerp(0.785, 0.858, u ** 0.90) + 0.012 * sin(pi * u)
            return (rx, ry, lerp(z_lo, z_hi, v))

        hl = surf.lamp_housing('SUV headlamp', 20, 8, suv_hl_pt,
                               housing_mat='trim', bezel_mat='metal', bezel_width=0.007,
                               proud=0.0055, sink=0.016, recess_depth=0.003,
                               direction=(-s * 0.44, -0.90, 0.0), aim=(s * 0.14, 1.0, 0.0))
        for pu in (0.22, 0.43, 0.64):
            hl.projector(pu, 0.58, radius=0.021, depth=0.014,
                         barrel_mat='metal', optic_mat='glass', led_mat='lamp')
        hl.led_blade([(0.05, 0.24), (0.36, 0.20), (0.72, 0.25), (0.94, 0.56)],
                     width=0.011, proud=0.0085, mat='lamp', samples=24, name='SUV DRL')

        # Clean flush vertical outboard cheek ducts — clear green pillar from hexagonal Tang grille, ZERO pins!
        def cheek_pt(u, v, s=s):
            x_in = 0.705 + 0.020 * (1.0 - v)
            x_out = 0.830 - 0.012 * (1.0 - v)
            x = s * lerp(x_in, x_out, u)
            z = lerp(0.335, 0.575, v) + 0.014 * u * (2.0 * v - 1.0)
            return (x, 2.72, z)

        cheek_f = surf.intake('SUV side intake', 10, 10, cheek_pt,
                              backing_mat='rubber', frame_mat='trim', slat_mat='rotor',
                              h_slats=0, frame_width=0.011, proud=0.005, sink=0.015,
                              direction=(-s * 0.44, -0.90, 0.0))
        # Subtle dark-gunmetal internal vane strictly clamped INSIDE the intake cavity (cannot poke out!).
        cheek_f.slat(0.55, u0=0.10, u1=0.90, width=0.008, proud=0.0065, sink=0.006,
                     mat='rotor', samples=10, name='Cheek inner vane')

    chin_pts = [(0.86 * sin(lerp(-1.10, 1.10, i / 38)), 2.48 - 0.37 * (1.0 - cos(lerp(-1.10, 1.10, i / 38))),
                 floor_at(2.48 - 0.37 * (1.0 - cos(lerp(-1.10, 1.10, i / 38)))) + 0.024)
                for i in range(39)]
    surf.trim_strip(chin_pts, width=0.044, proud=0.010, sink=0.014, samples=0,
                    mat='trim', name='SUV lower valance', taper_ends=True, profile='blade')
    skid_pts = [(lerp(-0.42, 0.42, i / 20), 2.72, floor_at(2.46) + 0.032) for i in range(21)]
    surf.trim_strip(skid_pts, width=0.028, proud=0.013, sink=0.010, samples=0,
                    mat='metal', name='Front skid trim', direction=(0.0, -1.0, 0.0),
                    taper_ends=True, profile='blade')

    # Front & rear Guangzhou (粤A) license plates (shared PHEV/Gas -> 460x140mm; tucked strictly inside L<=5.000!).
    license_plate((0.0, 2.50, 0.465), (0.0, 1.0, 0.0), size=(0.46, 0.14), surf=surf,
                  frame_border=0.006, proud=0.011, sink=0.016, name='Front license plate')
    license_plate((0.0, -2.50, 0.690), (0.0, -1.0, 0.0), size=(0.46, 0.14), surf=surf,
                  frame_border=0.006, proud=0.006, sink=0.016, name='Rear license plate')

    # --- REAR FASCIA ---
    def suv_tail_pt(u, v):
        ang = lerp(-1.26, 1.26, u)
        x = 0.95 * sin(ang)
        y = -2.48 + 0.40 * (1.0 - cos(ang))
        wing = smoothstep(0.45, 0.95, abs(ang))
        z_lo = 0.905 - 0.024 * wing + 0.016 * (abs(ang) ** 1.8)
        z_hi = 0.982 + 0.030 * wing + 0.012 * (abs(ang) ** 1.6)
        return (x, y, lerp(z_lo, z_hi, v))

    stf = surf.lamp_housing('SUV full taillight', 44, 8, suv_tail_pt,
                            housing_mat='trim', bezel_mat=None,
                            proud=0.0055, sink=0.016, recess_depth=0.003)
    stf.led_blade([(0.04 + 0.92 * i / 40, 0.65) for i in range(41)],
                  width=0.016, proud=0.009, mat='tail', samples=0, name='SUV tail upper bar')
    stf.led_blade([(0.05 + 0.90 * i / 36, 0.30) for i in range(37)],
                  width=0.011, proud=0.0085, mat='tail', samples=0, name='SUV tail lower bar')

    def suv_diff_pt(u, v):
        ang = lerp(-1.12, 1.12, u)
        x = 0.92 * sin(ang)
        y = -2.48 + 0.35 * (1.0 - cos(ang))
        z_lo = floor_at(y) + 0.008
        z_hi = lerp(0.420, 0.475, 1.0 - 0.45 * (abs(ang) / 1.12) ** 2)
        return (x, y, lerp(z_lo, z_hi, v))

    surf.applique('SUV rear cladding', 'trim', 30, 8, suv_diff_pt, proud=0.010, sink=0.016, bevel=True)
    rskid = [(lerp(-0.44, 0.44, i / 20), -2.68, floor_at(-2.46) + 0.048) for i in range(21)]
    surf.trim_strip(rskid, width=0.042, proud=0.014, sink=0.010, samples=0,
                    mat='metal', name='Rear skid trim', direction=(0.0, 1.0, 0.0),
                    taper_ends=True, profile='blade')
    for s in SIDES:
        surf.applique('SUV rear reflector', 'tail', 10, 4,
                      lambda u, v, s=s: (s * lerp(0.64, 0.80, u), -2.68, lerp(0.495, 0.522, v)),
                      proud=0.0055, sink=0.012, bevel=True, direction=(-s * 0.30, 0.95, 0.0))

    suv_sill = floor + 0.130
    for s in SIDES:
        surf.shutline([(s * 0.74, 1.18, 1.035), (s * 0.72, 1.56, 1.00), (s * 0.64, 2.02, 0.93), (s * 0.52, 2.34, 0.84)],
                      width=0.0044, proud=0.0022, sink=0.008, samples=32, direction=(0.0, 0.0, -1.0), name='SUV bonnet gap')
        _door_shutlines(
            surf_suv_ext, s, suv_sill,
            front_pts=[(0.90, 1.038), (0.95, 0.90), (0.97, 0.60), (0.95, suv_sill)],
            mid_pts=[(-0.20, suv_sill), (-0.19, 0.64), (-0.22, 1.066)],
            rear_pts=[(-0.90, suv_sill), (-1.01, 0.54), (-1.18, 0.86), (-1.26, 1.098)],
            width=0.0044, proud=0.0024, sink=0.008, name='SUV door gap',
        )
        door_handle(surf, s,  0.04, 0.945, style='pull', mat='paint')
        door_handle(surf, s, -0.94, 0.972, style='pull', mat='paint')

    # Clean rounded U-shaped tailgate cut landing seamlessly above SUV rear cladding & into taillight wings.
    tg_pts = (
        [(-0.62, -2.40, lerp(0.91, 0.56, k / 10)) for k in range(11)]
        + [(-0.62 + 0.04 * (1.0 - cos(pi * 0.5 * k / 5)), -2.42, 0.56 - 0.04 * sin(pi * 0.5 * k / 5)) for k in range(1, 6)]
        + [(lerp(-0.58, 0.58, k / 20), -2.42, 0.52) for k in range(1, 20)]
        + [(0.58 + 0.04 * sin(pi * 0.5 * k / 5), -2.42, 0.52 + 0.04 * (1.0 - cos(pi * 0.5 * k / 5))) for k in range(0, 6)]
        + [(0.62, -2.40, lerp(0.56, 0.91, k / 10)) for k in range(1, 11)]
    )
    surf.shutline(tg_pts, width=0.0044, proud=0.0022, sink=0.008, samples=0,
                  direction=(0.0, 1.0, 0.0), name='Tailgate shutline')

    # --- GREENHOUSE & CABIN (exact H = 1.632m, softened spoiler overhang, fuller mirrors!) ---
    cabin_spec = {
        'cabin_rows': [
            (-2.16, 0.808, 1.075, 1.095),
            (-2.06, 0.830, 1.105, 1.245),
            (-1.90, 0.854, 1.120, 1.435),
            (-1.68, 0.868, 1.122, 1.552),
            (-1.36, 0.878, 1.112, 1.588),
            (-0.92, 0.882, 1.094, 1.602),
            (-0.46, 0.882, 1.078, 1.605),
            (-0.04, 0.880, 1.066, 1.594),
            ( 0.36, 0.876, 1.054, 1.525),
            ( 0.76, 0.870, 1.044, 1.320),
            ( 1.06, 0.860, 1.038, 1.148),
            ( 1.28, 0.832, 1.015, 1.018),
        ],
        'tumble': (0.19, 0.09),
        'roof_span': (-1.70, 0.36),
        'panoramic': True,
        'cantrail_span': (-1.78, 1.24),
        'cantrail_w': 0.086,
        'a_pillar_lo': (1.02, 1.18),
        'a_pillar_hi': (0.32, 0.44),
        'mirror_gusset': (0.72, 1.08),
        'c_pillar': (-2.12, -1.78),
        'c_pillar_mat': 'trim',
        'c_lean': 0.16,
        'suv_floating_d': (-1.96, -1.68),
        'mullions': [(-0.26, 0.108, -0.05), (-1.18, 0.052, -0.04)],
        'window_span': (-1.72, 0.94),
        'upper_window_span': (-1.66, 0.34),
        'upper_chrome': True,
        'belt_chrome': True,
        'roof_spoiler': (-1.97, -1.64),  # Sleek contoured overhang (5cm tighter than Round 1!)
        'roof_rails': (-1.52, 0.24, 0.76, 0.028),
        'shark_fin_y': (-1.42, 0.044),
        'mirror': (0.78, -0.008, 0.030, True),  # Fuller SUV mirrors -> W ~2.22m <= 2.25m!
        'floor': floor,
        'interior_z_off': 0.135,
    }
    _build_cabin(cabin_spec, surf)


# ---------------------------------------------------------------------------
# Vehicle 3: TAXI (Guangzhou EV Saloon — GAC Aion S yellow / green-silver two-tone)
# Hard bounds: L <= 5.00, W <= 2.25, H < 1.70; MUST have `paint` + `contrast`!
# ---------------------------------------------------------------------------

def _build_taxi():
    r, w_tyre = 0.345, 0.235
    axles = [-1.42, 1.42]
    a = 0.388
    floor = 0.152
    x_wheel = 0.795

    for ay in axles:
        with axle(ay, r):
            for s in SIDES:
                wheel(s * x_wheel, ay, r, w_tyre, style='sport')
        for s in SIDES:
            brake_caliper(s, x_wheel, ay, r, w_tyre, mat='rotor', front=(ay > 0))
    box('rubber', (0.0, 0.0, floor + 0.068), (1.22, 3.94, 0.12), 0.038, name='Undertray')
    box('rubber', (0.0, 0.0, floor + 0.060), (1.64, (axles[1] - a) - (axles[0] + a) - 0.04, 0.09), 0.020, name='Sill floorpan')

    sections = [
        (-2.405, 0.860, 0.945, 0.934, 0.000),
        (-2.265, 0.890, 0.972, 0.960, 0.000),
        (-2.040, 0.920, 0.996, 0.986, 0.006),
        (-1.750, 0.934, 1.004, 0.996, 0.012),
        (-1.420, 0.938, 1.000, 0.994, 0.018),
        (-0.920, 0.920, 0.986, 0.980, 0.030),
        (-0.280, 0.914, 0.972, 0.964, 0.036),
        ( 0.440, 0.914, 0.956, 0.950, 0.032),
        ( 1.000, 0.926, 0.942, 0.940, 0.018),
        ( 1.420, 0.936, 0.918, 0.920, 0.005),
        ( 1.770, 0.922, 0.878, 0.870, 0.000),
        ( 2.040, 0.892, 0.828, 0.814, 0.000),
        ( 2.255, 0.856, 0.768, 0.752, 0.000),
        ( 2.405, 0.828, 0.706, 0.690, 0.000),
    ]

    def hood_detail(x_abs, y, t_lat):
        f_hood = smoothstep(1.06, 1.42, y) * smoothstep(2.35, 1.98, y)
        return 0.010 * f_hood * exp(-((t_lat - 0.62) / 0.16) ** 2)

    def cavity_fn(x, y, z, nx, ny, h):
        # Smooth undented GAC Aion S bumper contours + gentle recessed lower EV intake & softly sculpted fog pocket!
        rec = 0.0
        if ny > 0.35:
            d_dam = sdf_trapezoid(x, z, 0.0, 0.250, 0.47, 0.36, 0.072, r=0.024)
            rec += ny * cavity(d_dam, 0.028, border=0.024)
            # Soft, smooth, un-pinched shallow pocket for the GAC Aion S rounded matte-black corner fog/air duct!
            d_fog = sdf_box(abs(x), z, 0.67, 0.305, 0.070, 0.048, r=0.036)
            rec += ny * cavity(d_fog, 0.015, border=0.038)
        elif ny < -0.35:
            d_diff = sdf_trapezoid(x, z, 0.0, 0.29, 0.60, 0.52, 0.075, r=0.026)
            rec += (-ny) * cavity(d_diff, 0.020, border=0.026)
            d_bay = sdf_trapezoid(x, z, 0.0, 0.58, 0.30, 0.34, 0.088, r=0.020)
            rec += (-ny) * cavity(d_bay, 0.026, border=0.020)
        return rec

    spec = {
        'y_rear': -2.405, 'y_front': 2.405,
        'r_rear': 0.36, 'r_front': 0.42,
        'axles': axles, 'r': r, 'a': a, 'floor': floor,
        'sections': sections,
        'nose_bezier': (0.62, 0.58), 'tail_bezier': (0.64, 0.56),
        'u_split_f': 0.66, 'u_split_r': 0.66,
        'nose_tuck_top': 0.050, 'nose_tuck_bot': 0.080,
        'tail_tuck_top': 0.032, 'tail_tuck_bot': 0.084,
        'belly_bow': 0.032, 'sill_tuck': 0.042,
        'rear_sweep': 0.082, 'front_sweep': 0.022,
        'hood_detail': hood_detail,
        'cavity_fn': cavity_fn,
    }
    body, ctx = _build_body_shell(spec)
    surf = Surface(body)
    floor_at = ctx['floor_at']

    # --- RAZOR-FLUSH TWO-TONE LOWER BODY SKIRT (`contrast`) — ZERO CHIN BLEED, ZERO ARCH SLIVER, ZERO KINK! ---
    def _split_z_at(y):
        return 0.535 - 0.010 * clamp(y / 2.4, -1.0, 1.0)

    def _build_conformal_skirt(name, n, m, pt_fn, direction=None, off_lo=0.0032, off_hi=0.0018,
                               under_return=0.042, flip_check=True):
        """High-res surface-hugging two-tone panel tapering to 1.8mm at top seam & wrapping cleanly under chin!"""
        P = [[None] * (n + 1) for _ in range(m + 1)]
        N = [[None] * (n + 1) for _ in range(m + 1)]
        for j in range(m + 1):
            v = j / m
            for i in range(n + 1):
                u = i / n
                p, norm = surf.project(pt_fn(u, v), direction=direction, offset=0.0)
                P[j][i], N[j][i] = p, norm

        rows_out = []
        if under_return > 0.0:
            row_under = []
            for i in range(n + 1):
                p0, n0 = P[0][i], N[0][i]
                h_n = Vector((n0.x, n0.y, 0.0))
                if h_n.length_squared > 1e-6:
                    h_n.normalize()
                z_u = (floor - 0.006) if p0.y > 0.0 else (floor_at(p0.y) - 0.005)
                row_under.append(Vector((p0.x - h_n.x * under_return, p0.y - h_n.y * under_return, z_u)))
            rows_out.append(row_under)

        for j in range(m + 1):
            v = j / m
            off = lerp(off_lo, off_hi, v ** 1.5)
            rows_out.append([P[j][i] + N[j][i] * off for i in range(n + 1)])

        rows_out.append([P[m][i] - N[m][i] * 0.003 for i in range(n + 1)])

        R = len(rows_out)
        w = n + 1
        verts = [p for row in rows_out for p in row]
        faces = [(j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i)
                 for j in range(R - 1) for i in range(n)]

        if flip_check:
            mid_j = (1 if under_return > 0 else 0) + m // 2
            mid_f = faces[mid_j * n + n // 2]
            fn = (verts[mid_f[1]] - verts[mid_f[0]]).cross(verts[mid_f[2]] - verts[mid_f[0]])
            if fn.dot(N[m // 2][n // 2]) < 0.0:
                faces = [tuple(reversed(f)) for f in faces]

        return mesh(name, 'contrast', verts, faces, smooth=True)

    # 1) Front bumper + front overhang continuous wraparound lower skirt (smooth transition -> ZERO kink ahead of wheel!).
    def front_skirt_pt(u, v):
        s_u = 2.0 * u - 1.0
        s = -1.0 if s_u < 0 else 1.0
        if abs(s_u) < 0.72:
            t_f = abs(s_u) / 0.72
            ang_f = t_f * 1.28
            px = s * 0.93 * sin(ang_f)
            # Taper under-chin pullback smoothly to 0 as t_f -> 1 so front-to-side junction is 100% C1 smooth!
            pull = 0.065 * ((1.0 - v) ** 1.8) * smoothstep(1.0, 0.35, t_f)
            py = 2.43 - 0.42 * (1.0 - cos(ang_f)) - pull
        else:
            t_ov = (abs(s_u) - 0.72) / 0.28
            px = s * 0.95
            py = lerp(2.125, axles[1] + a - 0.006, t_ov)
        return (px, py, lerp(floor - 0.032, _split_z_at(py), v))

    taxi_ext_objs = []
    taxi_ext_objs.append(_build_conformal_skirt('Lower front skirt', 80, 20, front_skirt_pt, off_lo=0.0048, off_hi=0.0036, under_return=0.095))

    # 2) Rear bumper + rear overhang continuous wraparound lower skirt (follows swept departure line cleanly!).
    def rear_skirt_pt(u, v):
        s_u = 2.0 * u - 1.0
        s = -1.0 if s_u < 0 else 1.0
        if abs(s_u) < 0.72:
            t_r = abs(s_u) / 0.72
            ang_r = t_r * 1.28
            px = s * 0.93 * sin(ang_r)
            pull = 0.065 * ((1.0 - v) ** 1.8) * smoothstep(1.0, 0.35, t_r)
            py = -2.43 + 0.40 * (1.0 - cos(ang_r)) + pull
        else:
            t_ov = (abs(s_u) - 0.72) / 0.28
            px = s * 0.95
            py = lerp(-2.135, axles[0] - a + 0.006, t_ov)
        return (px, py, lerp(floor_at(py) - 0.018, _split_z_at(py), v))

    taxi_ext_objs.append(_build_conformal_skirt('Lower rear skirt', 80, 20, rear_skirt_pt, off_lo=0.0046, off_hi=0.0036, under_return=0.065))

    # 3) Lower door panels + seamless wheel-arch lower spats extending right to the arch opening!
    for s in SIDES:
        y0_door, y1_door = axles[0] + a - 0.008, axles[1] - a + 0.008
        taxi_ext_objs.append(_build_conformal_skirt('Lower door skirt', 42, 16,
                               lambda u, v, s=s: (s * 0.96, lerp(y0_door, y1_door, u),
                                                  lerp(floor - 0.015, _split_z_at(lerp(y0_door, y1_door, u)), v)),
                               direction=None, off_lo=0.0028, off_hi=0.0018, under_return=0.042))
        for ay in axles:
            for d_sign in SIDES:
                def spat_pt(u, v, ay=ay, d_sign=d_sign, s=s):
                    z_hi = _split_z_at(ay + d_sign * a)
                    z = lerp(r - 0.006, z_hi, v)
                    dy_arc = sqrt(max(0.0, a * a - max(0.0, z - r) ** 2))
                    # Reach right to the arch lip (dy_arc - 0.006) -> ZERO green sliver along arch edge!
                    y = ay + d_sign * lerp(max(0.0, dy_arc - 0.006), a + 0.012, u)
                    return (s * 1.4, y, z)
                taxi_ext_objs.append(_build_conformal_skirt('Arch lower spat', 8, 12, spat_pt,
                                       direction=(-s, 0.0, 0.0), off_lo=0.0028, off_hi=0.0018, under_return=0.0))

    # Wheel wells + split-color wheel-arch lips (`paint` above split, `contrast` extending ALL THE WAY DOWN to floor_at!).
    surf_taxi_skirts = Surface([body] + taxi_ext_objs)
    for s in SIDES:
        for ay in axles:
            _sealed_wheel_well(s, ay, r, a, floor, floor_at, x_outer=0.912, depth=0.33, surf=surf)
            z_sp = _split_z_at(ay)
            a_mid = a + 0.010
            sin_sp = clamp((z_sp - r) / a_mid, 0.0, 0.99)
            ang_sp = atan2(sin_sp, sqrt(max(0.0, 1.0 - sin_sp * sin_sp)))
            # Upper painted lip (between ang_sp and pi - ang_sp).
            pts_up = [(s * 1.4, ay + a_mid * cos(lerp(ang_sp, pi - ang_sp, k / 28)),
                       r + a_mid * sin(lerp(ang_sp, pi - ang_sp, k / 28))) for k in range(29)]
            surf.trim_strip(pts_up, width=0.022, proud=0.0072, sink=0.012, samples=0,
                            mat='paint', name='Taxi arch lip upper', direction=(-s, 0.0, 0.0),
                            taper_ends=False, profile='blade')
            # Front lower arch lip (`contrast`): extends smoothly from floor_at(y_front_leg) -> z = r -> ang_sp!
            y_f_leg = ay + a_mid
            z_f_bot = floor_at(y_f_leg) + 0.008
            pts_lo_f = [(s * 1.4, y_f_leg, lerp(z_f_bot, r, k / 8)) for k in range(8)] + [
                (s * 1.4, ay + a_mid * cos(lerp(0.0, ang_sp + 0.03, k / 10)),
                 r + a_mid * sin(lerp(0.0, ang_sp + 0.03, k / 10))) for k in range(11)
            ]
            surf_taxi_skirts.trim_strip(pts_lo_f, width=0.022, proud=0.0054, sink=0.012, samples=0,
                                        mat='contrast', name='Taxi arch lip lower F', direction=(-s, 0.0, 0.0),
                                        taper_ends=False, profile='blade')
            # Rear lower arch lip (`contrast`): extends smoothly from pi - ang_sp -> z = r -> floor_at(y_rear_leg)!
            y_r_leg = ay - a_mid
            z_r_bot = floor_at(y_r_leg) + 0.008
            pts_lo_r = [
                (s * 1.4, ay + a_mid * cos(lerp(pi - ang_sp - 0.03, pi, k / 10)),
                 r + a_mid * sin(lerp(pi - ang_sp - 0.03, pi, k / 10))) for k in range(11)
            ] + [(s * 1.4, y_r_leg, lerp(r, z_r_bot, k / 8)) for k in range(1, 9)]
            surf_taxi_skirts.trim_strip(pts_lo_r, width=0.022, proud=0.0054, sink=0.012, samples=0,
                                        mat='contrast', name='Taxi arch lip lower R', direction=(-s, 0.0, 0.0),
                                        taper_ends=False, profile='blade')

    # --- AUTHENTIC GUANGZHOU TAXI SHOULDER STRIPE + RAZOR-FLUSH PAINT CHECKERED FADE (`pale`) ---
    def belt_stripe_z(y):
        return 0.858 - 0.022 * y

    for s in SIDES:
        stripe_ob, _, _ = surf.applique('Taxi shoulder stripe', 'pale', 36, 6,
                      lambda u, v, s=s: (s * 1.4, lerp(-1.08, 0.94, u),
                                         belt_stripe_z(lerp(-1.08, 0.94, u)) + (v - 0.5) * 0.066),
                      proud=0.0008, sink=0.0014, bevel=False, direction=(-s, 0.0, 0.0))
        taxi_ext_objs.append(stripe_ob)
        for y_start, count, step in ((0.96, 6, 0.088), (-1.10, 6, -0.088)):
            for k in range(count):
                ya = y_start + k * step
                yb = ya + step * 0.82
                y_lo, y_hi = min(ya, yb), max(ya, yb)
                rows_to_draw = (0, 1) if k < count - 1 else (1,)
                for row in rows_to_draw:
                    if (k + row) % 2 != 0:
                        continue
                    z0 = belt_stripe_z((y_lo + y_hi) * 0.5) + (row - 0.5) * 0.034
                    chk_ob, _, _ = surf.applique('Taxi check', 'pale', 8, 4,
                                  lambda u, v, s=s, y_lo=y_lo, y_hi=y_hi, z0=z0: (
                                      s * 1.4, lerp(y_lo, y_hi, u), z0 + (v - 0.5) * 0.030),
                                  proud=0.0008, sink=0.0014, bevel=False, direction=(-s, 0.0, 0.0))
                    taxi_ext_objs.append(chk_ob)
    surf_taxi_ext = Surface([body] + taxi_ext_objs)

    # --- FRONT FASCIA: GAC Aion S smooth EV nose + recessed lower intake & softly rounded matte fog pockets ---
    def dam_pt(u, v):
        t = 2.0 * u - 1.0
        hw = lerp(0.47, 0.36, v)
        z = lerp(0.195, 0.315, v)
        return (t * hw, 2.68, z)

    surf.intake('EV lower intake', 26, 8, dam_pt,
                backing_mat='rubber', frame_mat='trim', slat_mat='rotor',
                h_slats=3, slat_width=0.0085, frame_width=0.011,
                proud=0.0145, sink=0.018, direction=(0.0, -1.0, 0.0))

    for s in SIDES:
        def ev_hl_pt(u, v, s=s):
            ang = lerp(0.28, 1.24, u)
            rx = s * (0.43 + 0.54 * sin(ang))
            ry = 2.43 - 0.52 * (1.0 - cos(ang))
            z_lo = lerp(0.568, 0.720, u ** 1.08) - 0.014 * sin(pi * u)
            z_hi = lerp(0.658, 0.772, u ** 0.88) + 0.016 * sin(pi * u)
            return (rx, ry, lerp(z_lo, z_hi, v))

        hl = surf.lamp_housing('EV headlamp', 20, 8, ev_hl_pt,
                               housing_mat='trim', bezel_mat='metal', bezel_width=0.0065,
                               proud=0.0055, sink=0.016, recess_depth=0.003,
                               direction=(-s * 0.42, -0.91, 0.0), aim=(s * 0.14, 1.0, 0.0))
        for pu in (0.28, 0.55):
            hl.projector(pu, 0.56, radius=0.022, depth=0.014,
                         barrel_mat='metal', optic_mat='glass', led_mat='lamp')
        hl.led_blade([(0.05, 0.24), (0.38, 0.20), (0.74, 0.26), (0.94, 0.62)],
                     width=0.011, proud=0.0085, mat='lamp', samples=24, name='EV DRL')

        # Softly rounded matte-black GAC Aion S corner fog/air pocket — flush & cleanly recessed (ZERO dorito!).
        # Built as a smooth polar rounded-triangular dome tucked gently into the smooth bumper recess!
        def fog_pocket_pt(u, v, s=s):
            # u in [0, 1] around softly rounded triangular contour, v in [0, 1] rim -> center!
            ang = u * tau
            # Rounded soft triangular teardrop: gentle top-inner corner, rounded outer wing, flat lower base.
            rad = (1.0 - v) * (1.0 + 0.14 * cos(3.0 * ang - 0.55))
            dx = 0.072 * rad * cos(ang)
            dz = 0.048 * rad * sin(ang) + 0.010 * dx / 0.072
            return (s * (0.675 + dx), 2.68, 0.305 + dz)

        # Build watertight flush-recessed rounded pocket conforming directly onto smooth bumper!
        # Use v_r = j / (m_rad + 1) so inner ring stays strictly non-degenerate, and check total outward normal!
        n_ring, m_rad = 28, 5
        verts_f, faces_f = [], []
        for j in range(m_rad + 1):
            v_r = j / (m_rad + 1)
            for i in range(n_ring):
                p_s, n_s = surf.project(fog_pocket_pt(i / n_ring, v_r), direction=(-s * 0.36, -0.93, 0.0), offset=0.0)
                off = -0.008 if j == 0 else (0.0054 if j == 1 else lerp(0.0056, 0.0050, (j - 1) / max(1, m_rad - 1)))
                verts_f.append(p_s + n_s * off)
        p_c, n_c = surf.project((s * 0.675, 2.68, 0.305), direction=(-s * 0.36, -0.93, 0.0), offset=0.0049)
        c_idx = len(verts_f)
        verts_f.append(p_c)
        for j in range(m_rad):
            for i in range(n_ring):
                i2 = (i + 1) % n_ring
                a0, b0 = j * n_ring + i, j * n_ring + i2
                a1, b1 = (j + 1) * n_ring + i, (j + 1) * n_ring + i2
                faces_f.append((a0, b0, b1, a1))
        for i in range(n_ring):
            i2 = (i + 1) % n_ring
            faces_f.append((m_rad * n_ring + i, m_rad * n_ring + i2, c_idx))
        # Orient strictly outward along n_c using the non-degenerate inner cap fan (single-sided WebGL safe!).
        cap_n = Vector((0.0, 0.0, 0.0))
        for f in faces_f[-n_ring:]:
            cap_n += (verts_f[f[1]] - verts_f[f[0]]).cross(verts_f[f[2]] - verts_f[f[0]])
        if cap_n.dot(n_c) < 0.0:
            faces_f = [tuple(reversed(f)) for f in faces_f]
        mesh('EV corner fog pocket', 'rubber', verts_f, faces_f, smooth=True)

    # Front & rear Guangzhou EV (粤A·D) license plates (pure EV -> 480x140mm; proud of Lower skirt with zero Z-fighting!).
    license_plate((0.0, 2.46, 0.395), (0.0, 1.0, 0.0), size=(0.48, 0.14), surf=surf,
                  proud=0.011, sink=0.018, name='Front license plate')
    license_plate((0.0, -2.46, 0.585), (0.0, -1.0, 0.0), size=(0.48, 0.14), surf=surf,
                  proud=0.010, sink=0.018, name='Rear license plate')

    # --- REAR FASCIA ---
    for s in SIDES:
        def taxi_tl_pt(u, v, s=s):
            ang = s * lerp(0.46, 1.24, u)
            x = 0.92 * sin(ang)
            y = -2.42 + 0.40 * (1.0 - cos(ang))
            z_lo = lerp(0.770, 0.805, u) - 0.010 * sin(pi * u)
            z_hi = lerp(0.875, 0.895, u) + 0.014 * sin(pi * u)
            return (x, y, lerp(z_lo, z_hi, v))

        tl = surf.lamp_housing('Taxi taillight', 18, 8, taxi_tl_pt,
                               housing_mat='trim', bezel_mat=None,
                               proud=0.0055, sink=0.016, recess_depth=0.003)
        tl.led_blade([(0.06, 0.72), (0.50, 0.70), (0.94, 0.74)],
                     width=0.016, proud=0.0085, mat='tail', samples=16, name='Tail upper LED')
        tl.led_blade([(0.08, 0.28), (0.52, 0.26), (0.92, 0.34)],
                     width=0.015, proud=0.0085, mat='tail', samples=16, name='Tail lower LED')
        tl.led_blade([(0.08, 0.50), (0.44, 0.49)],
                     width=0.012, proud=0.008, mat='pale', samples=10, name='Reverse lens')

    tbar = [(lerp(-0.42, 0.42, i / 24), -2.65, 0.835) for i in range(25)]
    surf.trim_strip(tbar, width=0.016, proud=0.008, sink=0.008, samples=0,
                    mat='metal', name='Trunk chrome garnish', direction=(0.0, 1.0, 0.0),
                    taper_ends=True, profile='blade')

    def taxi_diff_pt(u, v):
        ang = lerp(-1.02, 1.02, u)
        x = 0.87 * sin(ang)
        y = -2.42 + 0.32 * (1.0 - cos(ang))
        z_lo = floor_at(y) + 0.006
        z_hi = lerp(0.315, 0.360, 1.0 - 0.5 * (abs(ang) / 1.02) ** 2)
        return (x, y, lerp(z_lo, z_hi, v))

    surf.applique('Taxi rear diffuser', 'trim', 30, 8, taxi_diff_pt, proud=0.0095, sink=0.016, bevel=True)
    for s in SIDES:
        surf.applique('Taxi rear reflector', 'tail', 10, 4,
                      lambda u, v, s=s: (s * lerp(0.56, 0.74, u), -2.62, lerp(0.425, 0.451, v)),
                      proud=0.0080, sink=0.014, bevel=True, direction=(-s * 0.28, 0.96, 0.0))

    # --- CRISP PANEL SHUTLINES & DOOR HANDLES (projected onto composite body + skirts + white stripe!) ---
    taxi_sill = floor + 0.075
    for s in SIDES:
        surf.shutline([(s * 0.72, 1.14, 0.935), (s * 0.70, 1.50, 0.90), (s * 0.62, 1.94, 0.83), (s * 0.48, 2.28, 0.72)],
                      width=0.0042, proud=0.0022, sink=0.008, samples=30, direction=(0.0, 0.0, -1.0), name='Taxi bonnet gap')
        _door_shutlines(
            surf_taxi_ext, s, taxi_sill,
            front_pts=[(0.89, 0.938), (0.94, 0.82), (0.96, 0.54), (0.94, taxi_sill)],
            mid_pts=[(-0.20, taxi_sill), (-0.19, 0.56), (-0.22, 0.962)],
            rear_pts=[(-0.86, taxi_sill), (-1.00, 0.46), (-1.18, 0.78), (-1.24, 0.986)],
            width=0.0042, proud=0.0026, sink=0.0085, name='Taxi door gap',
        )
        door_handle(surf_taxi_ext, s,  0.02, 0.822, style='pull', mat='paint')
        door_handle(surf_taxi_ext, s, -0.92, 0.846, style='pull', mat='paint')

    for s in SIDES:
        surf.shutline([(s * 0.62, -1.96, 0.988), (s * 0.60, -2.22, 0.968), (s * 0.56, -2.36, 0.865)],
                      width=0.0040, proud=0.0022, sink=0.008, samples=20,
                      direction=(0.0, 0.35, -0.94), name='Taxi trunk gap')

    # --- GREENHOUSE & CABIN ---
    cabin_spec = {
        'cabin_rows': [
            (-2.02, 0.715, 0.975, 0.988),
            (-1.86, 0.758, 0.998, 1.088),
            (-1.62, 0.802, 1.000, 1.214),
            (-1.34, 0.836, 0.998, 1.338),
            (-1.00, 0.858, 0.986, 1.430),
            (-0.62, 0.866, 0.976, 1.462),
            (-0.24, 0.870, 0.968, 1.466),
            ( 0.10, 0.870, 0.960, 1.448),
            ( 0.42, 0.868, 0.950, 1.372),
            ( 0.76, 0.862, 0.942, 1.192),
            ( 1.04, 0.850, 0.936, 1.030),
            ( 1.24, 0.820, 0.916, 0.918),
        ],
        'tumble': (0.19, 0.09),
        'roof_span': (-1.04, 0.34),
        'cantrail_span': (-1.96, 1.20),
        'cantrail_w': 0.084,
        'a_pillar_lo': (1.00, 1.16),
        'a_pillar_hi': (0.32, 0.44),
        'mirror_gusset': (0.70, 1.06),
        'c_pillar': (-2.00, -1.36),
        'c_lean': 0.22,
        'mullions': [(-0.26, 0.102, -0.05), (-1.12, 0.032, -0.04)],
        'window_span': (-1.34, 0.92),
        'upper_window_span': (-1.28, 0.34),
        'upper_chrome': False,
        'belt_chrome': True,
        'mirror': (0.74, 0.014, 0.025, False),  # Fuller wing mirrors -> W ~2.16m <= 2.25m!
        'shark_fin_y': (-1.00, 0.048),
        'floor': floor,
        'interior_z_off': 0.005,
    }
    _build_cabin(cabin_spec, surf)

    # --- ICONIC GUANGZHOU DORSAL SHARK-FIN TAXI ROOF LIGHTBOX ---
    y_mount = -0.14
    z_roof = 1.474

    bar_pts = [(lerp(-0.44, 0.44, i / 20), y_mount, z_roof - 0.004 - 0.048 * (lerp(-0.44, 0.44, i / 20) / 0.50) ** 2 + 0.022)
               for i in range(21)]
    pipe('trim', bar_pts, 0.014, 10, 'Taxi roof crossbar')
    for s in SIDES:
        box('trim', (s * 0.43, y_mount, z_roof - 0.026), (0.075, 0.14, 0.034), 0.012, name='Roof rack foot')

    box('trim', (0.0, y_mount, z_roof + 0.018), (0.60, 0.25, 0.022), 0.009, name='Plinth gasket')
    box('paint', (0.0, y_mount, z_roof + 0.036), (0.56, 0.22, 0.042), 0.018, name='Status plinth')
    for sign_y in SIDES:
        box('lamp' if sign_y > 0 else 'pale',
            (0.0, y_mount + sign_y * 0.106, z_roof + 0.036), (0.42, 0.016, 0.020), 0.006, name='Status light bar')

    y_fin0, y_fin1 = y_mount - 0.31, y_mount + 0.27
    z_fin_base = z_roof + 0.048
    h_fin_max = 0.142

    def fin_profile(u):
        y = lerp(y_fin0, y_fin1, u)
        arch = sin(pi * (u ** 0.58)) ** 0.72
        return y, z_fin_base + h_fin_max * arch

    def fin_shell(u, v):
        y, z_top = fin_profile(u)
        end_w = 0.72 + 0.28 * sin(pi * u) ** 0.4
        z_frac = cos(v * pi * 0.5)
        half_w = lerp(0.056, 0.021, z_frac ** 0.85) * end_w
        return (sin(v * pi * 0.5) * half_w, y, lerp(z_fin_base, z_top, z_frac))

    grid('Taxi dorsal fin', 'paint', 32, 18, lambda u, v: fin_shell(u, 2.0 * v - 1.0), flip=True)
    grid('Taxi fin base', 'trim', 32, 2,
         lambda u, v: (lerp(-0.056, 0.056, v) * (0.72 + 0.28 * sin(pi * u) ** 0.4), lerp(y_fin0, y_fin1, u), z_fin_base),
         flip=False)

    for s in SIDES:
        def side_panel(u, v, s=s):
            uu = lerp(0.09, 0.86, u)
            y, z_top = fin_profile(uu)
            z_lo = z_fin_base + 0.012
            z_hi = z_fin_base + max(0.016, (z_top - z_fin_base) * 0.84)
            z = lerp(z_lo, z_hi, v)
            z_frac = clamp((z - z_fin_base) / max(0.01, z_top - z_fin_base), 0.0, 1.0)
            end_w = 0.72 + 0.28 * sin(pi * uu) ** 0.4
            half_w = lerp(0.056, 0.021, z_frac ** 0.85) * end_w
            bevel_in = 1.0 if (0 < u < 1 and 0 < v < 1) else 0.4
            return (s * (half_w + 0.0035 * bevel_in), y, z)

        grid('Taxi lightbox face', 'pale', 24, 6, side_panel, flip=(s < 0))
        y_lbl = lerp(y_fin0, y_fin1, 0.36)
        _, z_top_lbl = fin_profile(0.36)
        z_lbl = lerp(z_fin_base, z_top_lbl, 0.42)
        end_w_lbl = 0.72 + 0.28 * sin(pi * 0.36) ** 0.4
        x_lbl = lerp(0.056, 0.021, 0.42 ** 0.85) * end_w_lbl + 0.0055
        label('TAXI', 'trim', (s * x_lbl, y_lbl, z_lbl), 0.052,
              (pi / 2 + 0.18, 0.0, s * pi / 2), name='Taxi fin label')


def car(suv, taxi=False):
    if taxi:
        _build_taxi()
    elif suv:
        _build_suv()
    else:
        _build_sedan()
